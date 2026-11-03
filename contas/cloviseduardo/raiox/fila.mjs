// Fila de pedidos do Raio-X e do Plano de campanha (API /api/agent/raiox). Usado pela skill /raiox-automatico.
// O pedido traz "kind" (raiox | plano); o dados.json com "tipo": "plano" vai para gerar-plano.mjs, o resto para gerar.mjs.
//   node contas/cloviseduardo/raiox/fila.mjs proximo --conta @cloviseduardo            → pega o pedido mais antigo (ou {"request":null})
//   node contas/cloviseduardo/raiox/fila.mjs entregar <id> <dados.json> <pasta_saida> --conta @cloviseduardo
//        gera o PDF (contas/cloviseduardo/raiox/gerar.mjs), envia ao armazenamento e manda o link no Direct do lead
//   node contas/cloviseduardo/raiox/fila.mjs falhou <id> "motivo" --conta @cloviseduardo
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { agentApi, CONTA } from "../../../conteudo/kit/common.mjs"

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const flag = (name) => {
  const i = args.indexOf(name)
  if (i < 0) return ""
  const [, v] = args.splice(i, 2)
  return v || ""
}
const conta = flag("--conta") || CONTA || "@cloviseduardo"
const [cmd, id, a, b] = args
const api0 = agentApi(conta)
const api = (route, init = {}) => api0(route, { ...init, headers: { "X-Account": conta, ...(init.headers || {}) } })
const post = (body) => api("raiox", { method: "POST", body: JSON.stringify(body) })

async function enviar(signedUrl, file, type) {
  const res = await fetch(signedUrl, { method: "PUT", headers: { "Content-Type": type }, body: readFileSync(file) })
  if (!res.ok) throw new Error(`upload falhou: HTTP ${res.status}`)
}

if (cmd === "proximo") {
  console.log(JSON.stringify(await api("raiox")))
} else if (cmd === "falhou") {
  await post({ action: "fail", id, error: a || "sem motivo" })
  console.log("ok")
} else if (cmd === "entregar") {
  const dados = JSON.parse(readFileSync(a, "utf8"))
  // o gerador sai com erro se a validação reprovar o texto
  const gerador = dados.tipo === "plano" ? "gerar-plano.mjs" : "gerar.mjs"
  const out = execFileSync("node", [path.join(AQUI, gerador), a, b], { encoding: "utf8" })
  const { pdf, capa, paginas = [] } = JSON.parse(out.trim().split("\n").pop())
  const up = await post({ action: "upload-url", id, kind: "pdf" })
  await enviar(up.signedUrl, pdf, "application/pdf")
  const imagePaths = []
  for (const img of [capa, ...paginas]) {
    const upi = await post({ action: "upload-url", id, kind: "image" })
    await enviar(upi.signedUrl, img, "image/png")
    imagePaths.push(upi.path)
  }
  const naoVerificado = [...(dados.nao_verificado || []), ...(dados.checks || []).filter((c) => c.status === "nv").map((c) => c.area)]
  const r = await post({
    action: "deliver",
    id,
    pdf_path: up.path,
    image_paths: imagePaths,
    business: dados.negocio,
    summary: dados.resumo,
    not_verified: [...new Set(naoVerificado)],
  })
  console.log(JSON.stringify(r))
} else {
  console.error("Uso: proximo | entregar <id> <dados.json> <saida> | falhou <id> <motivo>   (--conta @nome)")
  process.exit(1)
}
