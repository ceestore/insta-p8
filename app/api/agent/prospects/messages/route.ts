import { type NextRequest, NextResponse } from "next/server"
import { agentUser, isAgentAuthorized, unauthorized } from "@/lib/agent"
import { findProspectByPhone, logProspectMessage } from "@/lib/prospects"

// Logs a WhatsApp message of a lead (CRM de prospecção). Account: X-Account header.
// POST { telefone, direcao: "saida" | "entrada", texto, wa_message_id?, em? (data e hora ISO) }
//   "saida" moves "encontrado" → "enviado"; "entrada" moves "encontrado"/"enviado" → "respondeu" and sets ultima_resposta_em.
export async function POST(request: NextRequest) {
  if (!isAgentAuthorized(request)) return unauthorized()
  const body = await request.json().catch(() => ({}))
  const direcao = body.direcao
  if (direcao !== "saida" && direcao !== "entrada") return NextResponse.json({ error: 'direcao deve ser "saida" ou "entrada"' }, { status: 400 })
  const texto = String(body.texto ?? "").trim()
  if (!texto) return NextResponse.json({ error: "texto vazio" }, { status: 400 })
  let at: string | undefined
  if (body.em) {
    const t = Date.parse(String(body.em))
    if (Number.isNaN(t)) return NextResponse.json({ error: "em: data e hora inválida" }, { status: 400 })
    at = new Date(t).toISOString()
  }

  const { db, user } = await agentUser(request)
  if (!user) return NextResponse.json({ error: "Conta não encontrada" }, { status: 400 })
  const prospect = await findProspectByPhone(db, user.id, String(body.telefone ?? ""))
  if (!prospect) return NextResponse.json({ error: "Lead não encontrado (cadastre antes com POST /api/agent/prospects)" }, { status: 404 })

  try {
    const result = await logProspectMessage(db, user.id, prospect, {
      direcao,
      texto,
      at,
      waMessageId: body.wa_message_id ? String(body.wa_message_id).slice(0, 200) : null,
    })
    return NextResponse.json({ ok: true, telefone: prospect.telefone, ...result })
  } catch (e: any) {
    return NextResponse.json({ error: e?.message }, { status: 500 })
  }
}
