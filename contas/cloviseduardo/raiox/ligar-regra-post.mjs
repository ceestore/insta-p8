// Acha no Instagram o post que já foi ao ar (pelo começo da legenda) e liga a regra PLANO só nele (--raiox: a regra antiga).
// Feito para rodar logo depois de um post agendado no Metricool sair.
// Uso: node contas/cloviseduardo/raiox/ligar-regra-post.mjs @cloviseduardo "<começo da legenda>" [--testar] [--raiox]
//   --testar: só mostra qual post encontrou, sem criar a regra.
// Saída: 0 = regra ligada (ou encontrada no teste) · 2 = post ainda não apareceu no Instagram · 1 = erro.
import { execFileSync } from "node:child_process"
import { createRequire } from "node:module"
import path from "node:path"
import { readEnv, ROOT } from "../../../conteudo/kit/common.mjs"

const require = createRequire(import.meta.url)
const { createClient } = require("@supabase/supabase-js")

const [conta, trecho] = process.argv.slice(2)
const TESTAR = process.argv.includes("--testar")
if (!conta?.startsWith("@") || !trecho) throw new Error('Uso: node ligar-regra-post.mjs @cloviseduardo "<começo da legenda>" [--testar]')

const env = readEnv()
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
const { data: user } = await db.from("users").select("id, username, access_token").eq("username", conta.slice(1)).maybeSingle()
if (!user) throw new Error(`Conta ${conta} não está conectada`)

const res = await fetch("https://graph.instagram.com/v24.0/me/media?fields=id,caption,media_type,permalink,timestamp&limit=25", {
  headers: { Authorization: `Bearer ${user.access_token}` },
})
const json = await res.json()
if (json.error) throw new Error(`Instagram recusou a leitura dos posts: ${json.error.message}`)

const normal = (s = "") => s.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase()
const alvo = normal(trecho)
const post = (json.data || []).find((m) => normal(m.caption).startsWith(alvo))
if (!post) {
  console.log(`Ainda não encontrei no Instagram um post começando com: "${trecho}"`)
  process.exit(2)
}
console.log(`Post encontrado: ${post.id} · ${post.media_type} · ${post.timestamp} · ${post.permalink}`)
if (TESTAR) process.exit(0)

const { data: ja } = await db.from("automations").select("id").eq("user_id", user.id).eq("specific_media_id", post.id).eq("is_active", true).limit(1)
if (ja?.length) {
  console.log("Já existe uma regra ligada nesse post. Nada a fazer.")
  process.exit(0)
}

const out = execFileSync(process.execPath, [path.join(ROOT, "contas/cloviseduardo/raiox/criar-regras.mjs"), conta, post.id, ...(process.argv.includes("--raiox") ? ["--raiox"] : [])], { cwd: ROOT, encoding: "utf8" })
process.stdout.write(out)
