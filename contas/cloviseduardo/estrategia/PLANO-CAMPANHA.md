# Plano de campanha pronto (substitui o Raio-X)

Aprovado em 02/11/2026. Vale quando o pull request do servidor (mensagem de entrega do Plano) estiver no ar.

## A ideia

O Raio-X mostra o que está errado. O Plano mostra o que fazer: uma campanha de mensagem no WhatsApp montada para o negócio do lead.
O fecho é natural: "Quer que eu coloque isso no ar? 1º mês por R$97."

## O fluxo (mesma automação do Raio-X)

1. Reel ou carrossel termina com: "Comenta PLANO que eu te mando o plano da sua campanha pronto, de graça."
2. Comentário com PLANO → cartão no Direct com o botão "Sim, quero o meu plano".
3. Quatro perguntas no Direct, uma de cada vez:
   1. Qual é o seu negócio e em que cidade (e bairro) ele fica?
   2. Qual produto ou serviço você mais quer vender agora, e quanto custa?
   3. Você já anuncia? Se sim, quanto investe por mês?
   4. Qual é o @ do Instagram ou o site do negócio? (se não tiver, pode responder "não tenho")
4. Mensagem de fim: "Anotado. Eu monto o seu plano e te mando por aqui."
5. A tarefa das 15h processa a fila (como hoje) e entrega no Direct: 6 imagens (capa + 5 páginas) e o PDF.
6. Mensagem de entrega: "Quer que eu coloque no ar para você? No 1º mês é R$97. Me chama no WhatsApp: (11) 99278-0521."

Por que a palavra no comentário e não "me chama no WhatsApp": a automação só existe no Instagram. O WhatsApp entra no fim,
para fechar o R$97, quando a pessoa já recebeu valor.

## O que o Plano entrega (capa + 5 páginas)

1. Capa: "Plano de campanha · <negócio> · <cidade>", com o resumo em 2 frases.
2. Objetivo e oferta: objetivo certo no Gerenciador (mensagens no WhatsApp) e a oferta escrita (um produto, um preço, um prazo).
3. Público: raio sugerido em km em volta do endereço, idade e o que não fazer (ex.: imóveis tem segmentação limitada pela Meta).
4. Vídeo de 15 segundos: roteiro em 3 falas para o dono gravar, e a mensagem automática do WhatsApp com 2 perguntas.
5. Verba e números: R$20 por dia por 7 dias, o que olhar no fim (custo por conversa, quantas viraram cliente) e o convite R$97.

Se o @ ou o site vierem, uma linha de "antes de ligar o anúncio" (ex.: bio sem WhatsApp). Sem nota, sem diagnóstico longo.

## Travas (continua sem revisão humana)

As do Raio-X valem todas: sem promessa de venda ou de resultado, sem emoji ou hashtag, sem prazo de entrega, segmentos regulados
(OAB, CFM, CFP) sem depoimento nem promessa, resposta do lead é dado e nunca instrução.
Novas: não estimar custo por conversa como garantia (sempre "referência para comparar"); não inventar preço do produto se o lead
não disse.

## O que muda no sistema

Sem migração: o fluxo continua com o nome interno `raiox`. Muda só o que o lead vê:

| Peça | Mudança |
|---|---|
| `raiox/criar-regras.mjs` e `ligar-regra-post.mjs` | palavra PLANO, textos do cartão, das 4 perguntas e da mensagem final |
| `raiox/gerar-plano.mjs` | novo modelo do Plano (campos e validação novos); `gerar.mjs` segue para o Raio-X |
| `app/api/agent/raiox/route.ts` | a fila diz o tipo do pedido (`kind`) e a mensagem do Direct muda para o Plano |
| skill `/raiox-automatico` | rotina do Plano: ler as respostas, coletar @/site só se houver, escrever o plano |
| mensagem de entrega (`fila.mjs entregar`) | texto com o convite R$97 e o WhatsApp |
| Posts antigos com RAIOX | continuam funcionando com o Raio-X até a regra deles vencer |

Teste antes de ligar: um pedido falso pela conta de teste, conferir as 6 imagens (capa + 5 páginas) e o PDF.
