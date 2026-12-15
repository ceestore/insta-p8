// CRM de prospecção (tabelas prospects e prospect_messages, migrations/011_crm_prospeccao.sql).
// Shared by the dashboard (/api/prospects), the agent API (/api/agent/prospects) and the WhatsApp webhook.

type Db = any

export const ETAPAS = ["encontrado", "enviado", "respondeu", "reuniao", "proposta", "fechado", "perdido"] as const
export type Etapa = (typeof ETAPAS)[number]
export const isEtapa = (v: unknown): v is Etapa => typeof v === "string" && (ETAPAS as readonly string[]).includes(v)

export const PROSPECT_COLUMNS =
  "id, empresa, nicho, telefone, site, cidade, angulo, problema, mensagem_inicial, etapa, proximo_followup, reuniao_em, notas, enviado_em, ultima_resposta_em, created_at, updated_at"

/**
 * Phone as digits only, with the country code. Brazilian numbers typed without it (10 or 11 digits, DDD first)
 * get "55" in front. Returns "" when it does not look like a phone number.
 */
export function normalizePhone(raw: unknown): string {
  let d = String(raw ?? "").replace(/\D/g, "").replace(/^0+/, "")
  if (d.length === 10 || d.length === 11) d = `55${d}`
  return d.length >= 8 && d.length <= 15 ? d : ""
}

/**
 * Key that ignores the Brazilian 9th digit: DDD + the last 8 digits. WhatsApp may send "5511912345678" or
 * "551112345678" for the same person. Numbers from other countries just use the last 9 digits.
 */
export function phoneKey(phone: string): string {
  const d = phone.replace(/\D/g, "")
  if (d.startsWith("55") && (d.length === 12 || d.length === 13)) return d.slice(2, 4) + d.slice(-8)
  return d.slice(-9)
}

/** Finds the prospect of a phone number in one account: exact match first, then with/without the 9th digit. */
export async function findProspectByPhone(db: Db, userId: string | number, raw: string) {
  const phone = normalizePhone(raw)
  if (!phone) return null
  const { data: exact } = await db.from("prospects").select(PROSPECT_COLUMNS).eq("user_id", userId).eq("telefone", phone).maybeSingle()
  if (exact) return exact
  const { data: similar } = await db.from("prospects").select(PROSPECT_COLUMNS).eq("user_id", userId).like("telefone", `%${phone.slice(-8)}`).limit(20)
  const key = phoneKey(phone)
  return (similar || []).find((p: any) => phoneKey(p.telefone) === key) || null
}

/** Marks numbers as "not a lead" (table prospect_ignored, migrations/012). Returns how many were new. */
export async function ignorePhones(db: Db, userId: string | number, phones: unknown[], origem: "contatos" | "painel") {
  const chaves = [...new Set(phones.map(normalizePhone).filter(Boolean).map(phoneKey))]
  if (!chaves.length) return { added: 0, valid: 0 }
  const { data, error } = await db.from("prospect_ignored")
    .upsert(chaves.map((chave) => ({ user_id: userId, chave, origem })), { onConflict: "user_id,chave", ignoreDuplicates: true })
    .select("chave")
  if (error) throw new Error(`Não foi possível salvar a lista de não leads (rode migrations/012_prospeccao_ignorados.sql no Supabase): ${error.message}`)
  return { added: data?.length || 0, valid: chaves.length }
}

/** True when the number was marked as "not a lead". Before migration 012 runs, nobody is ignored. */
export async function isIgnoredPhone(db: Db, userId: string | number, phone: string): Promise<boolean> {
  const { data, error } = await db.from("prospect_ignored").select("chave").eq("user_id", userId).eq("chave", phoneKey(phone)).maybeSingle()
  if (!error) return Boolean(data)
  if (/prospect_ignored/.test(error.message) && /(does not exist|schema cache)/i.test(error.message)) return false
  throw new Error(error.message)
}

const text = (v: unknown, max: number) => {
  if (v === undefined) return undefined
  if (v === null) return null
  const s = String(v).trim().slice(0, max)
  return s || null
}
const dateOnly = (v: unknown) => {
  if (v === undefined) return undefined
  if (v === null || v === "") return null
  const s = String(v).slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new Error(`Data inválida: ${String(v)} (use AAAA-MM-DD)`)
  return s
}
const timestamp = (v: unknown) => {
  if (v === undefined) return undefined
  if (v === null || v === "") return null
  const t = Date.parse(String(v))
  if (Number.isNaN(t)) throw new Error(`Data e hora inválida: ${String(v)}`)
  return new Date(t).toISOString()
}

/**
 * Editable fields from a request body, keeping only the ones that were sent (so an update never erases the rest).
 * Accepts "mensagem" as a synonym of "mensagem_inicial". Throws with a message in Portuguese on invalid values.
 */
export function prospectFields(body: any) {
  const out: Record<string, unknown> = {
    empresa: text(body.empresa, 200),
    nicho: text(body.nicho, 80),
    site: text(body.site, 300),
    cidade: text(body.cidade, 80),
    angulo: text(body.angulo, 40),
    problema: text(body.problema, 1000),
    mensagem_inicial: text(body.mensagem_inicial ?? body.mensagem, 4000),
    notas: text(body.notas, 8000),
    proximo_followup: dateOnly(body.proximo_followup),
    reuniao_em: timestamp(body.reuniao_em),
    enviado_em: timestamp(body.enviado_em),
    ultima_resposta_em: timestamp(body.ultima_resposta_em),
  }
  if (body.etapa !== undefined) {
    if (!isEtapa(body.etapa)) throw new Error(`Etapa inválida: ${String(body.etapa)} (use ${ETAPAS.join(", ")})`)
    out.etapa = body.etapa
  }
  if (out.empresa === null) out.empresa = ""
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k]
  return out
}

/**
 * Logs one message and moves the prospect forward:
 *  - "saida" on a prospect still "encontrado" → "enviado" (and enviado_em when empty)
 *  - "entrada" on "encontrado" or "enviado" → "respondeu"; always updates ultima_resposta_em
 * The same wa_message_id is never logged twice (returns duplicate: true).
 */
export async function logProspectMessage(
  db: Db,
  userId: string | number,
  prospect: { id: string; etapa: string; enviado_em: string | null } | null,
  msg: { direcao: "saida" | "entrada"; texto: string; waMessageId?: string | null; at?: string; telefone?: string | null },
) {
  const at = msg.at || new Date().toISOString()
  const row = {
    user_id: userId,
    prospect_id: prospect?.id || null,
    direcao: msg.direcao,
    texto: msg.texto.slice(0, 8000),
    telefone: msg.telefone || null,
    wa_message_id: msg.waMessageId || null,
    created_at: at,
  }
  const { data, error } = msg.waMessageId
    ? await db.from("prospect_messages").upsert(row, { onConflict: "wa_message_id", ignoreDuplicates: true }).select("id")
    : await db.from("prospect_messages").insert(row).select("id")
  if (error) throw new Error(`Não foi possível registrar a mensagem: ${error.message}`)
  if (!data?.length) return { duplicate: true, etapa: prospect?.etapa || null }
  if (!prospect) return { duplicate: false, etapa: null }

  const update: Record<string, unknown> = { updated_at: new Date().toISOString() }
  let etapa = prospect.etapa
  if (msg.direcao === "saida") {
    if (etapa === "encontrado") etapa = "enviado"
    if (!prospect.enviado_em) update.enviado_em = at
  } else {
    if (etapa === "encontrado" || etapa === "enviado") etapa = "respondeu"
    update.ultima_resposta_em = at
  }
  update.etapa = etapa
  const { error: upError } = await db.from("prospects").update(update).eq("id", prospect.id).eq("user_id", userId)
  if (upError) throw new Error(`Mensagem registrada, mas o lead não foi atualizado: ${upError.message}`)
  return { duplicate: false, etapa }
}
