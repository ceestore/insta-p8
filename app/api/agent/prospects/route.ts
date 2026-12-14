import { type NextRequest, NextResponse } from "next/server"
import { agentUser, isAgentAuthorized, unauthorized } from "@/lib/agent"
import { ETAPAS, PROSPECT_COLUMNS, findProspectByPhone, isEtapa, normalizePhone, prospectFields } from "@/lib/prospects"

// CRM de prospecção for automation agents (scripts/prospects-import.mjs). Account: X-Account header.
// POST  { prospects: [{ empresa, nicho, telefone, site?, cidade?, angulo?, problema?, mensagem?, etapa?, enviado_em?, ... }] }
//       → adds new leads and updates existing ones (matched by telefone); fields not sent are kept.
// PATCH { telefone, etapa?, notas?, proximo_followup?, reuniao_em?, ... }  or  { items: [ ...same ] }
//       → updates leads found by telefone (also with/without the 9th digit).
// GET   ?etapa=enviado&nicho=advocacia → list (newest first, up to 1000).

const MAX_ITEMS = 500

export async function POST(request: NextRequest) {
  if (!isAgentAuthorized(request)) return unauthorized()
  const body = await request.json().catch(() => ({}))
  const list = Array.isArray(body.prospects) ? body.prospects : Array.isArray(body.items) ? body.items : null
  if (!list?.length || list.length > MAX_ITEMS) return NextResponse.json({ error: `Envie de 1 a ${MAX_ITEMS} leads em "prospects"` }, { status: 400 })
  const { db, user } = await agentUser(request)
  if (!user) return NextResponse.json({ error: "Conta não encontrada" }, { status: 400 })

  // Validate everything first, so a bad line does not leave the import half done.
  const rows = new Map<string, Record<string, unknown>>()
  const errors: string[] = []
  list.forEach((item: any, i: number) => {
    const telefone = normalizePhone(item?.telefone)
    if (!telefone) return errors.push(`Linha ${i + 1}: telefone inválido (${String(item?.telefone ?? "")})`)
    try {
      const fields = prospectFields(item || {})
      rows.set(telefone, { ...(rows.get(telefone) || {}), ...fields, telefone })
    } catch (e: any) {
      errors.push(`Linha ${i + 1}: ${e?.message}`)
    }
  })
  if (errors.length) return NextResponse.json({ error: errors.slice(0, 20).join("; ") }, { status: 400 })

  const phones = [...rows.keys()]
  const { data: existing, error: readError } = await db.from("prospects").select("id, telefone").eq("user_id", user.id).in("telefone", phones)
  if (readError) return NextResponse.json({ error: `Não foi possível ler os leads: ${readError.message}` }, { status: 500 })
  const idOf = new Map<string, string>((existing || []).map((p: any) => [p.telefone, p.id]))

  const now = new Date().toISOString()
  // A new lead imported as already "enviado" without a date counts from today.
  const fresh = phones.filter((p) => !idOf.has(p)).map((p) => {
    const row = rows.get(p) || {}
    const enviado_em = row.enviado_em ?? (row.etapa === "enviado" ? now : undefined)
    return { ...row, ...(enviado_em ? { enviado_em } : {}), user_id: user.id, created_at: now, updated_at: now }
  })
  if (fresh.length) {
    // defaultToNull: false → a column missing in some rows gets its default (etapa "encontrado"), not NULL.
    const { error } = await db.from("prospects").insert(fresh, { defaultToNull: false })
    if (error) return NextResponse.json({ error: `Não foi possível salvar os leads novos: ${error.message}` }, { status: 500 })
  }
  let updated = 0
  for (const [phone, id] of idOf) {
    const { telefone: _t, ...fields } = rows.get(phone) || {}
    const { error } = await db.from("prospects").update({ ...fields, updated_at: now }).eq("id", id).eq("user_id", user.id)
    if (error) return NextResponse.json({ error: `Não foi possível atualizar ${phone}: ${error.message}`, created: fresh.length, updated }, { status: 500 })
    updated++
  }
  return NextResponse.json({ ok: true, created: fresh.length, updated })
}

export async function PATCH(request: NextRequest) {
  if (!isAgentAuthorized(request)) return unauthorized()
  const body = await request.json().catch(() => ({}))
  const list: any[] = Array.isArray(body.items) ? body.items : [body]
  if (!list.length || list.length > MAX_ITEMS) return NextResponse.json({ error: `Envie de 1 a ${MAX_ITEMS} itens` }, { status: 400 })
  const { db, user } = await agentUser(request)
  if (!user) return NextResponse.json({ error: "Conta não encontrada" }, { status: 400 })

  const results: { telefone: string; ok: boolean; etapa?: string; error?: string }[] = []
  for (const item of list) {
    const telefone = String(item?.telefone ?? "")
    try {
      const fields = prospectFields(item || {})
      if (!Object.keys(fields).length) throw new Error("Nada para atualizar")
      const prospect = await findProspectByPhone(db, user.id, telefone)
      if (!prospect) throw new Error("Lead não encontrado")
      if (fields.etapa === "enviado" && !prospect.enviado_em && !fields.enviado_em) fields.enviado_em = new Date().toISOString()
      const { error } = await db.from("prospects").update({ ...fields, updated_at: new Date().toISOString() }).eq("id", prospect.id).eq("user_id", user.id)
      if (error) throw new Error(error.message)
      results.push({ telefone: prospect.telefone, ok: true, etapa: String(fields.etapa || prospect.etapa) })
    } catch (e: any) {
      results.push({ telefone, ok: false, error: e?.message || "erro" })
    }
  }
  const failed = results.filter((r) => !r.ok).length
  if (list.length === 1 && failed) {
    const status = results[0].error === "Lead não encontrado" ? 404 : 400
    return NextResponse.json({ error: results[0].error, results }, { status })
  }
  return NextResponse.json({ ok: failed === 0, updated: results.length - failed, failed, results })
}

export async function GET(request: NextRequest) {
  if (!isAgentAuthorized(request)) return unauthorized()
  const { db, user } = await agentUser(request)
  if (!user) return NextResponse.json({ error: "Conta não encontrada" }, { status: 400 })
  const params = request.nextUrl.searchParams
  const etapa = params.get("etapa")
  const nicho = params.get("nicho")
  if (etapa && !isEtapa(etapa)) return NextResponse.json({ error: `Etapa inválida (use ${ETAPAS.join(", ")})` }, { status: 400 })
  let query = db.from("prospects").select(PROSPECT_COLUMNS).eq("user_id", user.id)
  if (etapa) query = query.eq("etapa", etapa)
  if (nicho) query = query.eq("nicho", nicho)
  const { data, error } = await query.order("created_at", { ascending: false }).limit(1000)
  if (error) return NextResponse.json({ error: `Não foi possível ler os leads: ${error.message}` }, { status: 500 })
  return NextResponse.json({ ok: true, prospects: data || [] })
}
