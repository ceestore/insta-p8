// Importa uma lista de leads (JSON) para o CRM de prospecção (Painel → Prospecção), pela API de agente.
//   node scripts/prospects-import.mjs leads.json --conta @cloviseduardo
//   node scripts/prospects-import.mjs leads.json --conta @cloviseduardo --testar     (só confere o arquivo, não envia)
//
// O arquivo é uma lista (ou { "leads": [...] }) com:
//   empresa, nicho, telefone, site, angulo, mensagem       (obrigatórios: empresa e telefone)
//   cidade, problema, etapa, enviado_em, proximo_followup, notas   (opcionais)
// etapa: encontrado | enviado | respondeu | reuniao | proposta | fechado | perdido (padrão: encontrado)
// Leads que já existem (mesmo telefone) são atualizados só nos campos enviados; a etapa não volta se não vier no arquivo.
// Lê AUTOMATION_API_KEY (e AGENT_BASE_URL, opcional) do .env.local ou do ambiente. Nunca mostra a chave.
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const ETAPAS = ["encontrado", "enviado", "respondeu", "reuniao", "proposta", "fechado", "perdido"]
const LOTE = 200

const args = process.argv.slice(2)
const flag = (name) => {
  const i = args.indexOf(name)
  if (i < 0) return ""
  const [, v] = args.splice(i, 2)
  return v || ""
}
const testar = args.includes("--testar") ? (args.splice(args.indexOf("--testar"), 1), true) : false
const conta = flag("--conta") || process.env.AGENT_ACCOUNT || ""
const arquivo = args[0]

function sair(msg) {
  console.error(msg)
  process.exit(1)
}

if (!arquivo) sair("Uso: node scripts/prospects-import.mjs <leads.json> --conta @cloviseduardo [--testar]")
if (!conta) sair("Informe a conta com --conta @cloviseduardo (ou defina AGENT_ACCOUNT). Sem conta, o script não roda, para não gravar na conta errada.")
if (!existsSync(arquivo)) sair(`Arquivo não encontrado: ${arquivo}`)

function lerEnv() {
  const env = {}
  const file = path.join(ROOT, ".env.local")
  if (existsSync(file)) {
    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      const m = line.match(/^([A-Z_]+)=(.*)$/)
      if (m) env[m[1]] = m[2].trim()
    }
  }
  return { ...env, ...process.env }
}

let dados
try {
  dados = JSON.parse(readFileSync(arquivo, "utf8").replace(/^﻿/, ""))
} catch (e) {
  sair(`O arquivo não é um JSON válido: ${e.message}`)
}
const lista = Array.isArray(dados) ? dados : Array.isArray(dados?.leads) ? dados.leads : null
if (!lista?.length) sair('O arquivo precisa ser uma lista de leads (ou { "leads": [...] }).')

const problemas = []
const leads = lista.map((l, i) => {
  const linha = `Lead ${i + 1}${l?.empresa ? ` (${l.empresa})` : ""}`
  const digitos = String(l?.telefone ?? "").replace(/\D/g, "")
  if (!l?.empresa) problemas.push(`${linha}: falta "empresa"`)
  if (digitos.length < 10) problemas.push(`${linha}: telefone inválido "${l?.telefone ?? ""}"`)
  if (l?.etapa && !ETAPAS.includes(l.etapa)) problemas.push(`${linha}: etapa "${l.etapa}" não existe (use ${ETAPAS.join(", ")})`)
  const out = {}
  for (const k of ["empresa", "nicho", "telefone", "site", "cidade", "angulo", "problema", "mensagem", "etapa", "enviado_em", "proximo_followup", "notas"]) {
    if (l?.[k] !== undefined && l[k] !== "") out[k] = l[k]
  }
  return out
})
if (problemas.length) sair(`Corrija o arquivo antes de importar:\n- ${problemas.join("\n- ")}`)

const porEtapa = leads.reduce((acc, l) => ({ ...acc, [l.etapa || "encontrado"]: (acc[l.etapa || "encontrado"] || 0) + 1 }), {})
console.log(`${leads.length} leads no arquivo para ${conta}: ${Object.entries(porEtapa).map(([e, n]) => `${n} ${e}`).join(", ")}`)
if (testar) {
  console.log("Modo --testar: nada foi enviado.")
  process.exit(0)
}

const env = lerEnv()
const key = env.AUTOMATION_API_KEY
if (!key) sair("AUTOMATION_API_KEY não encontrada no .env.local")
const base = (env.AGENT_BASE_URL || "https://cee-automacao.vercel.app").replace(/\/$/, "")

let criados = 0
let atualizados = 0
for (let i = 0; i < leads.length; i += LOTE) {
  const lote = leads.slice(i, i + LOTE)
  const res = await fetch(`${base}/api/agent/prospects`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "X-Account": conta },
    body: JSON.stringify({ prospects: lote }),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) sair(`Falhou no lote ${i / LOTE + 1}: ${json.error || `HTTP ${res.status}`} (já importados: ${criados} novos, ${atualizados} atualizados)`)
  criados += json.created || 0
  atualizados += json.updated || 0
}
console.log(`Pronto: ${criados} novos e ${atualizados} atualizados. Veja em ${base}/dashboard/prospeccao`)
