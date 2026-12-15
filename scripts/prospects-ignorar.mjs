// Marca os contatos do telefone como "não lead": o CRM de prospecção não guarda nada do que chega desses números.
//   node scripts/prospects-ignorar.mjs contacts.csv --conta @cloviseduardo [--ddd 11] [--testar]
//
// Aceita o arquivo exportado do Google Contatos (Google CSV) ou um vCard (.vcf, iCloud).
// Só os números saem do computador: nomes, e-mails e fotos não são enviados nem mostrados.
// Números salvos sem DDD (8 ou 9 dígitos) recebem o DDD de --ddd (padrão 11). --testar só conta, não envia.
// Lê AUTOMATION_API_KEY (e AGENT_BASE_URL, opcional) do .env.local ou do ambiente. Nunca mostra a chave.
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const LOTE = 500
const args = process.argv.slice(2)
const flag = (name) => {
  const i = args.indexOf(name)
  return i < 0 ? "" : args.splice(i, 2)[1] || ""
}
const testar = args.includes("--testar") ? (args.splice(args.indexOf("--testar"), 1), true) : false
const ddd = flag("--ddd") || "11"
const conta = flag("--conta") || process.env.AGENT_ACCOUNT || ""
const arquivo = args[0]

function sair(msg) {
  console.error(msg)
  process.exit(1)
}

if (!arquivo) sair("Uso: node scripts/prospects-ignorar.mjs <contacts.csv ou .vcf> --conta @cloviseduardo [--ddd 11] [--testar]")
if (!conta) sair("Informe a conta com --conta @cloviseduardo (ou defina AGENT_ACCOUNT).")
if (!/^[1-9]\d$/.test(ddd)) sair("--ddd deve ter 2 dígitos, por exemplo 11.")
if (!existsSync(arquivo)) sair(`Arquivo não encontrado: ${arquivo}`)

/** CSV with quoted fields (a field may contain commas and line breaks). */
function lerCsv(texto) {
  const linhas = [[]]
  let campo = ""
  let aspas = false
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') campo += texto[++i]
      else if (c === '"') aspas = false
      else campo += c
    } else if (c === '"') aspas = true
    else if (c === "," || c === "\n") {
      linhas.at(-1).push(campo.replace(/\r$/, ""))
      campo = ""
      if (c === "\n") linhas.push([])
    } else campo += c
  }
  linhas.at(-1).push(campo.replace(/\r$/, ""))
  return linhas
}

const texto = readFileSync(arquivo, "utf8").replace(/^﻿/, "")
let brutos
if (/^BEGIN:VCARD/im.test(texto)) {
  brutos = [...texto.matchAll(/^(?:[\w-]+\.)?TEL[^:\r\n]*:(?:tel:)?(.+)$/gim)].map((m) => m[1])
} else {
  const [cabecalho, ...linhas] = lerCsv(texto)
  const colunas = cabecalho.flatMap((c, i) => (/^(phone|telefone)\s*\d+\s*-\s*(value|valor)$/i.test(c.trim()) ? [i] : []))
  if (!colunas.length) sair("Não achei as colunas de telefone. No Google Contatos, exporte como \"Google CSV\".")
  // Google joins several numbers of the same type with ":::".
  brutos = linhas.flatMap((l) => colunas.flatMap((i) => (l[i] || "").split(":::")))
}

function numero(bruto) {
  const internacional = /^\s*(\+|00)/.test(bruto)
  const d = bruto.replace(/\D/g, "")
  if (internacional) return d.replace(/^00/, "")
  // 0 + operadora (2 dígitos) + DDD + número
  if (/^0\d{2}[1-9]\d\d{8,9}$/.test(d)) return `55${d.slice(3)}`
  const s = d.replace(/^0+/, "")
  return s.length === 8 || s.length === 9 ? `55${ddd}${s}` : s
}

const preenchidos = brutos.filter((b) => /\d/.test(b))
const telefones = [...new Set(preenchidos.map(numero).filter((n) => n.length >= 10 && n.length <= 15))]
const curtos = preenchidos.filter((b) => { const n = numero(b); return n.length < 10 || n.length > 15 }).length
console.log(`${telefones.length} números diferentes no arquivo${curtos ? ` (${curtos} deixados de fora: serviços como 190 ou números incompletos)` : ""}.`)
if (!telefones.length) sair("Nenhum telefone válido no arquivo.")
if (testar) {
  console.log("Modo --testar: nada foi enviado.")
  process.exit(0)
}

const env = {}
const envFile = path.join(ROOT, ".env.local")
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z_]+)=(.*)$/)
    if (m) env[m[1]] = m[2].trim()
  }
}
Object.assign(env, process.env)
if (!env.AUTOMATION_API_KEY) sair("AUTOMATION_API_KEY não encontrada no .env.local")
const base = (env.AGENT_BASE_URL || "https://cee-automacao.vercel.app").replace(/\/$/, "")

let novos = 0
for (let i = 0; i < telefones.length; i += LOTE) {
  const res = await fetch(`${base}/api/agent/prospects/ignored`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.AUTOMATION_API_KEY}`, "Content-Type": "application/json", "X-Account": conta },
    body: JSON.stringify({ telefones: telefones.slice(i, i + LOTE) }),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) sair(`Falhou: ${json.error || `HTTP ${res.status}`} (já marcados: ${novos}). Pode rodar de novo sem duplicar.`)
  novos += json.added || 0
}
console.log(`Pronto: ${novos} números novos marcados como "não lead" em ${conta}.`)
