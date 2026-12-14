import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"
import { PROSPECT_COLUMNS, prospectFields } from "@/lib/prospects"

// Dashboard view of the CRM de prospecção (Painel → Prospecção). Protected by the owner session (proxy.ts).
// GET   /api/prospects?userId=                 → all leads of the account
// GET   /api/prospects?userId=&id=             → message history of one lead
// PATCH /api/prospects?userId=  { id, etapa?, notas?, proximo_followup?, reuniao_em? } → saves the changes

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
