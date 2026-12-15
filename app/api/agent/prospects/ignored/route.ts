import { type NextRequest, NextResponse } from "next/server"
import { agentUser, isAgentAuthorized, unauthorized } from "@/lib/agent"
import { ignorePhones } from "@/lib/prospects"

// Numbers that are not leads (scripts/prospects-ignorar.mjs). Account: X-Account header.
// POST { telefones: ["5511912345678", ...] } → the WhatsApp webhook stops logging them (a number already on the board still is).
// GET → how many numbers are ignored.

const MAX_ITEMS = 1000

export async function POST(request: NextRequest) {
  if (!isAgentAuthorized(request)) return unauthorized()
  const body = await request.json().catch(() => ({}))
  const list = Array.isArray(body.telefones) ? body.telefones : null
  if (!list?.length || list.length > MAX_ITEMS) return NextResponse.json({ error: `Envie de 1 a ${MAX_ITEMS} números em "telefones"` }, { status: 400 })
  const { db, user } = await agentUser(request)
  if (!user) return NextResponse.json({ error: "Conta não encontrada" }, { status: 400 })
  try {
    return NextResponse.json({ ok: true, ...(await ignorePhones(db, user.id, list, "contatos")) })
  } catch (e: any) {
    return NextResponse.json({ error: e?.message }, { status: 500 })
  }
}

export async function GET(request: NextRequest) {
  if (!isAgentAuthorized(request)) return unauthorized()
  const { db, user } = await agentUser(request)
  if (!user) return NextResponse.json({ error: "Conta não encontrada" }, { status: 400 })
  const { count, error } = await db.from("prospect_ignored").select("chave", { count: "exact", head: true }).eq("user_id", user.id)
  if (error) return NextResponse.json({ error: "Não foi possível ler a lista (rode migrations/012_prospeccao_ignorados.sql no Supabase)" }, { status: 500 })
  return NextResponse.json({ ok: true, total: count || 0 })
}
