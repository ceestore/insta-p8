// Cria (ou atualiza) as regras de pedido da conta @cloviseduardo. Desde 02/11/2026 o padrão é o PLANO (Plano de campanha
// pronto); --raiox cria a regra antiga do Raio-X. Os dois usam a mesma fila (fluxo "raiox"); flow.kind diz qual entregar.
// Rode DEPOIS da migração 010 (tabela lead_flows):
//   node contas/cloviseduardo/raiox/criar-regras.mjs <@conta> <id_do_post> [--raiox]   → regra só nos comentários desse post (uso normal)
//   node contas/cloviseduardo/raiox/criar-regras.mjs <@conta> --dm [--raiox]           → regra de Direct (palavra enviada por mensagem, vale para a conta toda)
// Sem id de post e sem --dm, não cria nada: a regra nunca vira global sem o dono pedir.
import { createRequire } from "node:module"
import { readEnv } from "../../../conteudo/kit/common.mjs"

const require = createRequire(import.meta.url)
const { createClient } = require("@supabase/supabase-js")
const env = readEnv()
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

const USERNAME = (process.argv[2] || "cloviseduardo").replace(/^@/, "")
const RAIOX = process.argv.includes("--raiox")
const ARG = process.argv.slice(3).find((a) => a !== "--raiox") || ""
const DM = ARG === "--dm"
const MEDIA_ID = DM ? "" : ARG.replace(/\D/g, "")
if (!DM && !MEDIA_ID) throw new Error("Informe o id do post (ex.: node contas/cloviseduardo/raiox/criar-regras.mjs @cloviseduardo 1789...) ou --dm")
const { data: user } = await db.from("users").select("id, username").eq("username", USERNAME).maybeSingle()
if (!user) throw new Error(`Conta @${USERNAME} não está conectada`)

const { error: probe } = await db.from("lead_flows").select("id").limit(1)
if (probe) throw new Error(`A tabela lead_flows não existe: rode a migração 010 no Supabase antes. (${probe.message})`)

const contentRaiox = {
  // Comentário: a pessoa recebe um cartão com o botão e só depois de tocar a conversa começa (abre a janela de resposta).
  // Direct (--dm): a pessoa já escreveu, então a primeira pergunta sai direto.
  direct_send: false,
  check_follow: false,
  reply_mode: "both",
  optin_title: "Quer receber o seu Raio-X gratuito?",
  optin_subtitle: "Eu analiso o Instagram e o site do seu negócio e te mando o resultado aqui.",
  optin_button: "Sim, quero o Raio-X",
  message: "Perfeito. Qual é o @ do Instagram do seu negócio?",
  public_replies: ["Te mandei no direct.", "Já te chamei no direct.", "Olha o direct, te mandei uma mensagem."],
  add_tags: ["raiox"],
  flow: {
    id: "raiox",
    kind: "raiox",
    followups: [
      "Obrigado. E qual é o site do seu negócio? Se não tiver, responda: não tenho.",
      "Você já anuncia hoje? Se sim, quanto investe por mês, mais ou menos?",
      "Por último: qual é o seu maior objetivo agora? Mais clientes, mais pedidos de orçamento ou vender um produto específico?",
    ],
    validate_first: "contact",
    retry_message: "Não consegui identificar o @. Me manda o @ do Instagram do seu negócio, por exemplo @minhaloja.",
    done_message:
      "Recebi tudo. Vou analisar o perfil e o site e te mando o seu Raio-X por aqui. Se algum ponto eu não conseguir ler, eu te aviso qual foi.",
    done_tag: "raiox-pedido",
    notify: true,
    notify_title: "Novo pedido de Raio-X",
    labels: ["@ do Instagram", "Site", "Anuncia e investimento", "Objetivo"],
  },
}

const contentPlano = {
  // Mesmo formato do Raio-X: cartão com botão no comentário, depois 4 perguntas, uma de cada vez.
  direct_send: false,
  check_follow: false,
  reply_mode: "both",
  optin_title: "Quer o plano da sua campanha pronto?",
  optin_subtitle: "Eu monto o plano para o seu negócio, de graça, e te mando aqui no Direct.",
  optin_button: "Sim, quero o meu plano",
  message: "Perfeito. Qual é o seu negócio e em que cidade e bairro ele fica?",
  public_replies: ["Te mandei no direct.", "Já te chamei no direct.", "Olha o direct, te mandei uma mensagem."],
  add_tags: ["plano"],
  flow: {
    id: "raiox",
    kind: "plano",
    followups: [
      "Anotado. Qual produto ou serviço você mais quer vender agora, e quanto ele custa?",
      "Você já anuncia hoje? Se sim, quanto investe por mês, mais ou menos?",
      "Por último: qual é o @ do Instagram ou o site do negócio? Se não tiver, responda: não tenho.",
    ],
    done_message: "Recebi tudo. Vou montar o plano da sua campanha e te mando por aqui.",
    done_tag: "plano-pedido",
    notify: true,
    notify_title: "Novo pedido de Plano de campanha",
    labels: ["Negócio e cidade", "Produto e preço", "Anuncia e investimento", "@ ou site"],
  },
}

const content = RAIOX ? contentRaiox : contentPlano
const PREFIXO = RAIOX ? "RAIOX" : "PLANO"
const PALAVRAS = RAIOX ? "raiox, raio-x, raio x" : "plano"

const rules = DM
  ? [{ name: `${PREFIXO}: Direct`, trigger_source: "dm", trigger_type: "keyword", media: null }]
  : [{ name: `${PREFIXO}: post ${MEDIA_ID}`, trigger_source: "comment", trigger_type: "keyword", media: MEDIA_ID }]
for (const { media, ...r } of rules) {
  const row = { user_id: user.id, ...r, trigger_value: PALAVRAS, response_type: "pro", response_content: content, is_active: true, specific_media_id: media }
  const { data: existing } = await db.from("automations").select("id").eq("user_id", user.id).eq("name", r.name).maybeSingle()
  const { error } = existing
    ? await db.from("automations").update({ ...row, updated_at: new Date().toISOString() }).eq("id", existing.id)
    : await db.from("automations").insert(row)
  if (error) throw new Error(`${r.name}: ${error.message}`)
  console.log(`${existing ? "atualizada" : "criada"}: ${r.name}`)
}
