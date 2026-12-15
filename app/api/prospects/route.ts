import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"
import { PROSPECT_COLUMNS, ignorePhones, prospectFields } from "@/lib/prospects"

// Dashboard view of the CRM de prospecção (Painel → Prospecção). Protected by the owner session (proxy.ts).
// GET   /api/prospects?userId=                 → all leads of the account
// GET   /api/prospects?userId=&id=             → message history of one lead
// PATCH /api/prospects?userId=  { id, etapa?, notas?, proximo_followup?, reuniao_em? } → saves the changes
// DELETE /api/prospects?userId=&id=            → "Não é lead": ignores the number from now on and erases the card and its messages

const EDITABLE = ["etapa", "notas", "proximo_followup", "reuniao_em"]

export async function GET(request: NextRequest) {
  const userId = request.nextUrl.searchParams.get("userId")
  const id = request.nextUrl.searchParams.get("id")
  if (!userId) return NextResponse.json({ error: "userId ausente" }, { status: 400 })
  const db = await getSupabaseServerClient()

  if (id) {
    const { data, error } = await db.from("prospect_messages").select("id, direcao, texto, created_at")
      .eq("user_id", userId).eq("prospect_id", id).order("created_at", { ascending: true }).limit(500)
    if (error) return NextResponse.json({ error: "Não foi possível carregar as mensagens" }, { status: 500 })
    return NextResponse.json({ messages: data || [] })
  }

  const { data, error } = await db.from("prospects").select(PROSPECT_COLUMNS)
    .eq("user_id", userId).order("updated_at", { ascending: false }).limit(2000)
  // Before the migration runs the table does not exist: say so plainly.
  if (error) {
    const missing = /prospects/.test(error.message) && /(does not exist|schema cache)/i.test(error.message)
    return NextResponse.json({ error: missing ? "A tabela de prospecção ainda não foi criada (rode migrations/011_crm_prospeccao.sql no Supabase)." : "Não foi possível carregar os leads" }, { status: 500 })
  }
  return NextResponse.json({ prospects: data || [] })
}

export async function PATCH(request: NextRequest) {
  const userId = request.nextUrl.searchParams.get("userId")
  const body = await request.json().catch(() => ({}))
  if (!userId || !body.id) return NextResponse.json({ error: "Dados inválidos" }, { status: 400 })
  let fields: Record<string, unknown>
  try {
    fields = prospectFields(Object.fromEntries(Object.entries(body).filter(([k]) => EDITABLE.includes(k))))
  } catch (e: any) {
    return NextResponse.json({ error: e?.message }, { status: 400 })
  }
  if (!Object.keys(fields).length) return NextResponse.json({ error: "Nada para salvar" }, { status: 400 })

  const db = await getSupabaseServerClient()
  if (fields.etapa === "enviado") {
    const { data: current } = await db.from("prospects").select("enviado_em").eq("user_id", userId).eq("id", body.id).maybeSingle()
    if (current && !current.enviado_em) fields.enviado_em = new Date().toISOString()
  }
  const { data, error } = await db.from("prospects").update({ ...fields, updated_at: new Date().toISOString() })
    .eq("user_id", userId).eq("id", body.id).select(PROSPECT_COLUMNS)
  if (error) return NextResponse.json({ error: "Não foi possível salvar" }, { status: 500 })
  if (!data?.length) return NextResponse.json({ error: "Lead não encontrado" }, { status: 404 })
  return NextResponse.json({ prospect: data[0] })
}

export async function DELETE(request: NextRequest) {
  const userId = request.nextUrl.searchParams.get("userId")
  const id = request.nextUrl.searchParams.get("id")
  if (!userId || !id) return NextResponse.json({ error: "Dados inválidos" }, { status: 400 })
  const db = await getSupabaseServerClient()
  const { data: prospect, error: readError } = await db.from("prospects").select("id, telefone, enviado_em, mensagem_inicial")
    .eq("user_id", userId).eq("id", id).maybeSingle()
  if (readError) return NextResponse.json({ error: "Não foi possível ler o lead" }, { status: 500 })
  if (!prospect) return NextResponse.json({ error: "Lead não encontrado" }, { status: 404 })
  // Companies we approached keep their history: those go to "Perdido".
  if (prospect.enviado_em || prospect.mensagem_inicial) {
    return NextResponse.json({ error: "Este lead é da lista de prospecção. Mova para Perdido." }, { status: 409 })
  }
  // Ignore first: if the deletion fails, the button can simply be used again.
  try {
    await ignorePhones(db, userId, [prospect.telefone], "painel")
  } catch (e: any) {
    return NextResponse.json({ error: e?.message }, { status: 500 })
  }
  const { error } = await db.from("prospects").delete().eq("user_id", userId).eq("id", id)
  if (error) return NextResponse.json({ error: "Não foi possível apagar o cartão" }, { status: 500 })
  return NextResponse.json({ ok: true })
}
