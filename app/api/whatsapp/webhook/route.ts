import crypto from "crypto"
import { type NextRequest, NextResponse } from "next/server"
import { getSupabaseServerClient } from "@/lib/supabase-server"
import { findProspectByPhone, isIgnoredPhone, logProspectMessage, normalizePhone } from "@/lib/prospects"

// WhatsApp Cloud API webhook (CRM de prospecção). It only RECEIVES messages: nothing is ever sent from here.
//   GET  → Meta's verification handshake (hub.verify_token = WHATSAPP_VERIFY_TOKEN)
//   POST → checks X-Hub-Signature-256 with WHATSAPP_APP_SECRET; each incoming message is logged as "entrada" in the
//          account WHATSAPP_ACCOUNT_USER_ID (users.id) or WHATSAPP_ACCOUNT (@username). The lead is found by phone
//          (with or without the Brazilian 9th digit) and moves to "respondeu". Unknown numbers become a new lead in
//          "respondeu", except the ones in prospect_ignored (phone contacts): nothing is stored for them. Without the env vars the route answers 503.

const env = (name: string) => process.env[name]?.trim() || ""

function validSignature(rawBody: string, header: string | null, secret: string): boolean {
  if (!header?.startsWith("sha256=")) return false
  const received = Buffer.from(header.slice(7), "utf8")
  const expected = Buffer.from(crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex"), "utf8")
  return received.length === expected.length && crypto.timingSafeEqual(received, expected)
}

export async function GET(request: NextRequest) {
  const verifyToken = env("WHATSAPP_VERIFY_TOKEN")
  if (!verifyToken) return NextResponse.json({ error: "WhatsApp não configurado" }, { status: 503 })
  const params = request.nextUrl.searchParams
  const challenge = params.get("hub.challenge")
  if (params.get("hub.mode") === "subscribe" && params.get("hub.verify_token") === verifyToken && challenge) {
    return new NextResponse(challenge, { status: 200 })
  }
  return NextResponse.json({ error: "Token inválido" }, { status: 403 })
}

/** Text shown in the history for each message type (only text has a body). */
function messageText(m: any): string {
  switch (m?.type) {
    case "text": return String(m.text?.body ?? "")
    case "button": return String(m.button?.text ?? "[botão]")
    case "interactive": return String(m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? "[resposta]")
    case "image": return `[imagem]${m.image?.caption ? ` ${m.image.caption}` : ""}`
    case "video": return `[vídeo]${m.video?.caption ? ` ${m.video.caption}` : ""}`
    case "document": return `[documento]${m.document?.filename ? ` ${m.document.filename}` : ""}`
    case "audio": return "[áudio]"
    case "sticker": return "[figurinha]"
    case "location": return "[localização]"
    case "contacts": return "[contato]"
    case "reaction": return ""
    default: return `[mensagem: ${String(m?.type || "desconhecida")}]`
  }
}

async function accountId(db: any): Promise<string | null> {
  const id = env("WHATSAPP_ACCOUNT_USER_ID")
  if (id) {
    const { data } = await db.from("users").select("id").eq("id", id).maybeSingle()
    return data ? String(data.id) : null
  }
  const name = env("WHATSAPP_ACCOUNT").replace(/^@/, "").toLowerCase()
  if (!name) return null
  const { data } = await db.from("users").select("id, username")
  const found = (data || []).find((u: any) => String(u.username).toLowerCase() === name)
  return found ? String(found.id) : null
}

export async function POST(request: NextRequest) {
  const secret = env("WHATSAPP_APP_SECRET")
  if (!secret || !env("WHATSAPP_VERIFY_TOKEN") || (!env("WHATSAPP_ACCOUNT_USER_ID") && !env("WHATSAPP_ACCOUNT"))) {
    return NextResponse.json({ error: "WhatsApp não configurado" }, { status: 503 })
  }
  const rawBody = await request.text()
  if (!validSignature(rawBody, request.headers.get("x-hub-signature-256"), secret)) {
    console.error("[whatsapp] 401: assinatura ausente ou inválida")
    return NextResponse.json({ error: "Assinatura inválida" }, { status: 401 })
  }
  let body: any
  try {
    body = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ ok: true })
  }

  let logged = 0
  try {
    const db = await getSupabaseServerClient()
    const userId = await accountId(db)
    if (!userId) {
      console.error("[whatsapp] conta de WHATSAPP_ACCOUNT_USER_ID / WHATSAPP_ACCOUNT não encontrada")
      return NextResponse.json({ error: "Conta do WhatsApp não encontrada" }, { status: 503 })
    }
    for (const entry of body?.entry || []) {
      for (const change of entry?.changes || []) {
        const value = change?.value
        if (change?.field !== "messages" || !Array.isArray(value?.messages)) continue // status updates etc.
        const names = new Map<string, string>((value.contacts || []).map((c: any) => [String(c.wa_id), String(c.profile?.name || "")]))
        for (const m of value.messages) {
          const texto = messageText(m).trim()
          const from = normalizePhone(m?.from)
          if (!texto || !from) continue
          const at = m.timestamp ? new Date(Number(m.timestamp) * 1000).toISOString() : new Date().toISOString()

          let prospect: any = await findProspectByPhone(db, userId, from)
          if (!prospect && (await isIgnoredPhone(db, userId, from))) continue
          if (!prospect) {
            // Unknown number: becomes a new lead in "respondeu" so it shows up on the board.
            const now = new Date().toISOString()
            const { data: created } = await db.from("prospects")
              .upsert({ user_id: userId, telefone: from, empresa: names.get(String(m.from)) || "Contato do WhatsApp", etapa: "respondeu", ultima_resposta_em: at, notas: "Chegou pelo WhatsApp sem estar na lista.", created_at: now, updated_at: now },
                { onConflict: "user_id,telefone", ignoreDuplicates: true })
              .select("id, etapa, enviado_em")
            prospect = created?.[0] || (await findProspectByPhone(db, userId, from))
          }
          const result = await logProspectMessage(db, userId, prospect, { direcao: "entrada", texto, at, waMessageId: m.id ? String(m.id) : null, telefone: from })
          if (!result.duplicate) logged++
        }
      }
    }
  } catch (error: any) {
    console.error("[whatsapp] erro ao registrar:", error?.message)
    // 500 makes Meta retry later; the same wa_message_id is never logged twice.
    return NextResponse.json({ error: "Falha ao registrar" }, { status: 500 })
  }
  return NextResponse.json({ ok: true, logged })
}
