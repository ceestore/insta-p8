// Gera o Plano de campanha pronto (PDF + capa + 5 páginas PNG; o Direct aceita até 6 imagens) na marca do Clóvis Eduardo a partir de um JSON.
// Mesma saída do gerar.mjs (o fila.mjs escolhe pelo campo "tipo": "plano").
// Uso: node contas/cloviseduardo/raiox/gerar-plano.mjs dados.json [pasta_de_saida]
//
// Campos do JSON:
//   tipo: "plano", negocio, handle (opcional), segmento, cidade, data (DD/MM/AAAA), resumo
//   objetivo: {campanha, oferta, porque}            objetivo no Gerenciador e a oferta em uma linha (um produto, um preço, um prazo)
//   publico:  {raio, idade, detalhe, cuidado}       cuidado = o que evitar (ex.: imóveis tem segmentação limitada)
//   video:    {falas: [3 frases], dica}             roteiro de 15 s para o dono gravar
//   whatsapp: {boas_vindas, perguntas: [2]}          a mensagem automática da campanha
//   verba:    {diaria, dias, olhar}                  olhar = o que conferir no fim dos dias
//   antes:    [texto]  (opcional, até 3) o que arrumar antes de ligar, visto no @ ou no site
//   nao_verificado: [texto] (opcional) o que não foi possível ler
//
// Sem revisão humana: validar() barra emoji, hashtag, promessa de venda ou de resultado, custo por conversa como garantia.
import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { CHROME_CANDIDATES, esc, fontesCss, slug, svg } from "./gerar.mjs"

const require = createRequire(import.meta.url)
const puppeteer = require("puppeteer-core")
const WHATSAPP = "wa.me/5511992780521"

export function validarPlano(d) {
  const erros = []
  const texto = (v, nome, min, max) => {
    const s = String(v ?? "").trim()
    if (s.length < min) erros.push(`${nome}: vazio ou curto demais`)
    if (s.length > max) erros.push(`${nome}: passa de ${max} caracteres`)
    return s
  }
  if (d.tipo !== "plano") erros.push('tipo deve ser "plano"')
  texto(d.negocio, "negocio", 2, 70)
  texto(d.cidade, "cidade", 2, 60)
  texto(d.resumo, "resumo", 30, 200)
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(String(d.data || ""))) erros.push("data deve ser DD/MM/AAAA")
  const o = d.objetivo || {}
  texto(o.campanha, "objetivo.campanha", 10, 120); texto(o.oferta, "objetivo.oferta", 10, 140); texto(o.porque, "objetivo.porque", 20, 260)
  const p = d.publico || {}
  texto(p.raio, "publico.raio", 3, 80); texto(p.idade, "publico.idade", 3, 60); texto(p.detalhe, "publico.detalhe", 20, 240); texto(p.cuidado, "publico.cuidado", 20, 240)
  const v = d.video || {}
  if (!Array.isArray(v.falas) || v.falas.length !== 3) erros.push("video.falas deve ter exatamente 3 frases")
  else v.falas.forEach((f, i) => texto(f, `video.falas[${i}]`, 8, 140))
  texto(v.dica, "video.dica", 20, 200)
  const w = d.whatsapp || {}
  texto(w.boas_vindas, "whatsapp.boas_vindas", 15, 200)
  if (!Array.isArray(w.perguntas) || w.perguntas.length !== 2) erros.push("whatsapp.perguntas deve ter exatamente 2")
  else w.perguntas.forEach((q, i) => texto(q, `whatsapp.perguntas[${i}]`, 8, 120))
  const b = d.verba || {}
  texto(b.diaria, "verba.diaria", 3, 40); texto(b.dias, "verba.dias", 3, 40); texto(b.olhar, "verba.olhar", 20, 260)
  if (d.antes && (!Array.isArray(d.antes) || d.antes.length > 3)) erros.push("antes: lista de até 3 itens")
  ;(d.antes || []).forEach((a, i) => texto(a, `antes[${i}]`, 15, 180))

  const tudo = JSON.stringify(d)
  if (/\p{Extended_Pictographic}/u.test(tudo)) erros.push("emoji não é permitido em peças da marca")
  if (/#\w{3,}/.test(tudo)) erros.push("hashtag não é permitida")
  if (/(garanto|garantimos|garantid|vai vender|vai dobrar|aumentar suas vendas em|com certeza (vai|você))/i.test(tudo)) {
    erros.push("promessa de venda ou de resultado não é permitida")
  }
  if (/(custa(rá)?|vai custar|sai) (no máximo|só) R\$/i.test(tudo)) erros.push("custo por conversa é referência para comparar, nunca promessa")
  if (/(vagas? limitadas?|últimas vagas|ultimas vagas)/i.test(tudo)) erros.push("não use 'vagas limitadas'")
  return erros
}

const CSS_PLANO = `
.passo { padding: 36px 40px 40px; margin-top: 22px; }
.passo .label { margin-bottom: 8px; }
.passo .grande { font-family: 'Fraunces', serif; font-weight: 500; font-size: 40px; line-height: 1.2; color: var(--verde); text-wrap: balance; }
.passo p { margin-top: 14px; font-size: 26px; color: var(--muted); text-wrap: pretty; }
.duas { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-top: 22px; }
.duas .card { padding: 30px 34px; }
.duas .grande { font-size: 58px; }
.aviso { margin-top: 22px; padding: 28px 34px; border-radius: 22px; background: #F6E1DA; color: #7A2E1E; font-size: 25px; text-wrap: pretty; }
.aviso b { display: block; font-size: 17px; letter-spacing: .16em; text-transform: uppercase; margin-bottom: 6px; }
.fala { display: grid; grid-template-columns: 120px 1fr; gap: 20px; padding: 26px 0; border-bottom: 1px solid var(--line); }
.fala:last-child { border-bottom: 0; }
.fala .t { font-weight: 700; font-size: 21px; color: var(--marrom); padding-top: 8px; }
.fala q { font-family: 'Fraunces', serif; font-style: italic; font-size: 33px; line-height: 1.25; color: var(--verde); quotes: '“' '”'; }
.zap { margin-top: 22px; padding: 30px 34px; border-radius: 22px; background: #E4EDE6; }
.zap .msg { background: #fff; border-radius: 18px 18px 18px 4px; padding: 18px 24px; font-size: 25px; margin-top: 14px; max-width: 88%; box-shadow: 0 1px 0 rgba(0,0,0,.06); }
.antes { margin-top: 22px; padding: 26px 34px; }
.antes li { font-size: 24px; color: var(--tinta); margin: 10px 0 0 28px; }
.capa .passos { margin-top: 30px; display: grid; gap: 12px; }
.capa .passos div { background: var(--verde); border: 1px solid #2D5547; border-radius: 18px; padding: 18px 24px; display: flex; gap: 18px; align-items: baseline; }
.capa .passos b { font-family: 'Fraunces', serif; font-style: italic; font-weight: 500; font-size: 32px; color: #E3876A; width: 28px; }
.capa .passos span { font-size: 25px; color: var(--creme); }
`

function blocos(d) {
  const o = d.objetivo, p = d.publico, v = d.video, w = d.whatsapp, b = d.verba
  const objetivo = `<h2>1. Objetivo e oferta</h2>
<div class="card passo"><div class="label">No Gerenciador de Anúncios</div><div class="grande">${esc(o.campanha)}</div><p>${esc(o.porque)}</p></div>
<div class="card passo"><div class="label">A oferta do anúncio</div><div class="grande">${esc(o.oferta)}</div><p>Um produto, um preço, um prazo. Quem vê o anúncio precisa entender em 3 segundos o que é e como pedir.</p></div>`
  const publico = `<h2>2. Para quem aparece</h2>
<div class="duas"><div class="card"><div class="label">Raio</div><div class="grande">${esc(p.raio)}</div></div><div class="card"><div class="label">Idade</div><div class="grande">${esc(p.idade)}</div></div></div>
<div class="card passo"><div class="label">Como configurar</div><p style="margin-top:0;color:var(--tinta)">${esc(p.detalhe)}</p></div>
<div class="aviso"><b>Cuidado</b>${esc(p.cuidado)}</div>`
  const video = `<h2>3. O vídeo de 15 segundos</h2>
<div class="card acoes">${v.falas.map((f, i) => `<div class="fala"><div class="t">${["0 a 5 s", "5 a 10 s", "10 a 15 s"][i]}</div><q>${esc(f)}</q></div>`).join("")}</div>
<p class="foot" style="margin-top:18px">${esc(v.dica)}</p>
<div class="zap"><div class="label">Mensagem automática no WhatsApp</div><div class="msg">${esc(w.boas_vindas)}</div>${w.perguntas.map((q) => `<div class="msg">${esc(q)}</div>`).join("")}</div>`
  const antes = (d.antes || []).length
    ? `<div class="card antes"><div class="label">Antes de ligar o anúncio</div><ul>${d.antes.map((a) => `<li>${esc(a)}</li>`).join("")}</ul></div>`
    : ""
  const verba = `<h2>4. Verba e o número que importa</h2>
<div class="duas"><div class="card"><div class="label">Por dia</div><div class="grande">${esc(b.diaria)}</div></div><div class="card"><div class="label">Sem mexer</div><div class="grande">${esc(b.dias)}</div></div></div>
<div class="card passo"><div class="label">No fim, olhe só isto</div><p style="margin-top:0;color:var(--tinta)">${esc(b.olhar)}</p></div>${antes}`
  const nv = (d.nao_verificado || []).length
    ? `<p class="foot"><b>O que eu não consegui ver:</b> ${d.nao_verificado.map(esc).join(" ")} Se você me mandar, eu ajusto o plano.</p>`
    : ""
  const cta = `<div class="cta"><div class="label">Próximo passo</div><h2>Quer esse plano <em>no ar?</em></h2>
<div class="offer"><span class="price">R$97</span><span class="what">no 1º mês, eu monto tudo</span></div>
<ul><li>Conta, público, campanha e mensagem automática configurados por mim.</li><li>Se a estrutura e as campanhas não estiverem no ar em 7 dias, devolvo os R$97.</li><li>Você fala direto comigo pelo WhatsApp.</li></ul>
<a class="btn" href="https://${WHATSAPP}">Me chama no WhatsApp</a><div class="site">(11) 99278-0521 · ou responda esta conversa</div></div>`
  const foot = `<p class="foot">Plano feito em ${esc(d.data)} com as respostas que você me mandou${d.handle ? " e o que está público no seu perfil" : ""}. Os números são referência para comparar, não promessa de resultado. Verba de anúncio é paga direto à plataforma, separada do valor acima.</p>`
  return { objetivo, publico, video, verba, nv, cta, foot }
}

const meta = (d) => [d.handle ? `<b>${esc(d.handle)}</b>` : "", esc(d.segmento || ""), esc(d.cidade || "")].filter(Boolean).join(" · ")
const estilo = () => `<style>${fontesCss()}${CSS_PLANO}</style>`

function pdfHtml(d) {
  const x = blocos(d)
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Plano de campanha - ${esc(d.negocio)}</title>${estilo()}</head><body><div class="page">
<div class="logo">${svg("logo-horizontal-positivo.svg")}</div>
<div class="head"><div class="label">Plano de campanha<span>${esc(d.data)}</span></div><h1>${esc(d.negocio)}</h1><div class="meta">${meta(d)}</div></div>
<div class="resumo"><div class="label">Em uma frase</div><p>${esc(d.resumo)}</p></div>
${x.objetivo}${x.publico}${x.video}${x.verba}${x.cta}${x.nv}${x.foot}</div></body></html>`
}

function slidesHtml(d) {
  const x = blocos(d)
  const moldura = (n, corpo) => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">${estilo()}</head><body class="slide"><div class="page">
<div class="slidehead"><div class="logo">${svg("logo-horizontal-positivo.svg")}</div><div class="pag">${esc(d.negocio)} · ${n} de 6</div></div>
${corpo}</div></body></html>`
  return [
    moldura(2, x.objetivo),
    moldura(3, x.publico),
    moldura(4, x.video),
    moldura(5, `${x.verba}${x.nv}`),
    moldura(6, `${x.cta}${x.foot}`),
  ]
}

function capaHtml(d) {
  const passos = ["Objetivo e oferta", "Para quem aparece", "O vídeo e a mensagem do WhatsApp", "Verba e o número que importa"]
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">${estilo()}</head><body class="capa"><div class="page">
<div class="logo">${svg("logo-horizontal-negativo.svg")}</div>
<div class="head"><div class="label">Plano de campanha<span>${esc(d.data)}</span></div><h1>${esc(d.negocio)}</h1><div class="meta">${meta(d)}</div></div>
<div class="resumo"><div class="label">Em uma frase</div><p>${esc(d.resumo)}</p></div>
<div class="passos">${passos.map((t, i) => `<div><b>${i + 1}</b><span>${t}</span></div>`).join("")}</div>
<div class="strip">O plano completo está nas páginas a seguir<span>4 passos</span></div>
</div></body></html>`
}

async function main() {
  const [arq, saidaArg] = process.argv.slice(2)
  if (!arq) throw new Error("Uso: node contas/cloviseduardo/raiox/gerar-plano.mjs dados.json [pasta_de_saida]")
  const d = JSON.parse(readFileSync(arq, "utf8"))
  const erros = validarPlano(d)
  if (erros.length) {
    console.error("PLANO REPROVADO NA VALIDAÇÃO:\n- " + erros.join("\n- "))
    process.exit(2)
  }
  const chrome = CHROME_CANDIDATES.find((p) => existsSync(p))
  if (!chrome) throw new Error("Chrome/Edge não encontrado. Defina CHROME_PATH.")
  const saida = path.resolve(saidaArg || path.join(path.dirname(arq), "saida"))
  mkdirSync(saida, { recursive: true })
  const base = path.join(saida, `plano-${slug(d.negocio)}`)

  const paginas = []
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox"] })
  try {
    const page = await browser.newPage()
    await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 2 })
    await page.setContent(pdfHtml(d), { waitUntil: "load" })
    await page.evaluate("document.fonts.ready")
    const altura = await page.evaluate("document.documentElement.scrollHeight")
    await page.pdf({ path: `${base}.pdf`, width: "1080px", height: `${altura}px`, printBackground: true, pageRanges: "1" })

    const capa = await browser.newPage()
    await capa.setViewport({ width: 1080, height: 1350, deviceScaleFactor: 2 })
    await capa.setContent(capaHtml(d), { waitUntil: "load" })
    await capa.evaluate("document.fonts.ready")
    const folga = await capa.evaluate("document.querySelector('.strip').getBoundingClientRect().top - document.querySelector('.passos').getBoundingClientRect().bottom")
    await capa.screenshot({ path: `${base}-capa.png`, clip: { x: 0, y: 0, width: 1080, height: 1350 } })
    if (folga < 16) {
      console.error(`CAPA ESTOUROU em ${Math.round(16 - folga)}px: encurte o resumo ou o nome do negócio.`)
      process.exit(3)
    }
    const htmls = slidesHtml(d)
    for (let i = 0; i < htmls.length; i++) {
      const pg = await browser.newPage()
      await pg.setViewport({ width: 1080, height: 1350, deviceScaleFactor: 1 })
      await pg.setContent(htmls[i], { waitUntil: "load" })
      await pg.evaluate("document.fonts.ready")
      const arquivo = `${base}-p${i + 2}.png`
      await pg.screenshot({ path: arquivo, fullPage: true })
      paginas.push(arquivo)
    }
  } finally {
    await browser.close()
  }
  console.log(JSON.stringify({ pdf: `${base}.pdf`, capa: `${base}-capa.png`, paginas }))
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e.message)
    process.exit(1)
  })
}
