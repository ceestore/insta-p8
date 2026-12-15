"use client"

import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react"
import { ExternalLink, Loader2, MessageCircle } from "lucide-react"
import { useInstagramSession } from "@/hooks/use-instagram-session"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"

type Etapa = "encontrado" | "enviado" | "respondeu" | "reuniao" | "proposta" | "fechado" | "perdido"
type Prospect = {
  id: string
  empresa: string
  nicho: string | null
  telefone: string
  site: string | null
  cidade: string | null
  angulo: string | null
  problema: string | null
  mensagem_inicial: string | null
  etapa: Etapa
  proximo_followup: string | null
  reuniao_em: string | null
  notas: string | null
  enviado_em: string | null
  ultima_resposta_em: string | null
  created_at: string
  updated_at: string
}
type Message = { id: string; direcao: "saida" | "entrada"; texto: string; created_at: string }

const COLUNAS: { etapa: Etapa; label: string; tone: string }[] = [
  { etapa: "encontrado", label: "Encontrado", tone: "bg-muted-foreground/40" },
  { etapa: "enviado", label: "Mensagem enviada", tone: "bg-sky-500" },
  { etapa: "respondeu", label: "Respondeu", tone: "bg-violet-500" },
  { etapa: "reuniao", label: "Reunião marcada", tone: "bg-amber-500" },
  { etapa: "proposta", label: "Proposta", tone: "bg-orange-500" },
  { etapa: "fechado", label: "Fechado", tone: "bg-emerald-500" },
  { etapa: "perdido", label: "Perdido", tone: "bg-destructive" },
]
const LABEL = Object.fromEntries(COLUNAS.map(c => [c.etapa, c.label])) as Record<Etapa, string>
const ABERTAS: Etapa[] = ["encontrado", "enviado", "respondeu", "reuniao", "proposta"]

const TZ = "America/Sao_Paulo"
const hoje = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ })
const diasDesde = (iso: string | null) => (iso ? Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)) : null)
const dataCurta = (ymd: string) => { const [y, m, d] = ymd.split("-"); return `${d}/${m}${y !== String(new Date().getFullYear()) ? `/${y}` : ""}` }
const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
const telefoneBonito = (t: string) => {
  const m = t.match(/^55(\d{2})(\d{4,5})(\d{4})$/)
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : `+${t}`
}
// <input type="datetime-local"> works in the browser's time zone.
const paraInputLocal = (iso: string | null) => {
  if (!iso) return ""
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

/** "atrasado" | "hoje" | null, only for leads still open. */
function situacaoFollowup(p: Prospect): "atrasado" | "hoje" | null {
  if (!p.proximo_followup || !ABERTAS.includes(p.etapa)) return null
  const h = hoje()
  return p.proximo_followup < h ? "atrasado" : p.proximo_followup === h ? "hoje" : null
}

const selectClass = "h-8 rounded-md border border-input bg-background px-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"

function Cartao({ p, onOpen, onMove, onDragStart }: { p: Prospect; onOpen: () => void; onMove: (e: Etapa) => void; onDragStart: () => void }) {
  const dias = diasDesde(p.enviado_em)
  const fu = situacaoFollowup(p)
  return <li
    draggable
    onDragStart={e => { e.dataTransfer.setData("text/plain", p.id); e.dataTransfer.effectAllowed = "move"; onDragStart() }}
    className={cn("group rounded-lg border bg-card p-3 shadow-xs transition-colors hover:border-foreground/25", fu === "atrasado" ? "border-destructive/60" : "border-border")}
  >
    <button onClick={onOpen} className="block w-full text-left focus-visible:outline-none">
      <p className="text-sm font-medium leading-snug">{p.empresa || "Sem nome"}</p>
      {p.nicho && <p className="mt-0.5 text-xs text-muted-foreground">{p.nicho}{p.cidade ? ` · ${p.cidade}` : ""}</p>}
      {p.problema && <p className="mt-2 line-clamp-2 text-xs text-foreground/80">{p.problema}</p>}
    </button>
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      <a href={`https://wa.me/${p.telefone}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-emerald-700 hover:underline dark:text-emerald-400">
        <MessageCircle className="size-3" />{telefoneBonito(p.telefone)}
      </a>
      {dias !== null && <span className="text-muted-foreground">{dias === 0 ? "enviado hoje" : dias === 1 ? "enviado há 1 dia" : `enviado há ${dias} dias`}</span>}
    </div>
    {p.proximo_followup && <p className={cn("mt-1.5 inline-block rounded px-1.5 py-0.5 text-xs",
      fu === "atrasado" ? "bg-destructive/15 font-medium text-destructive" : fu === "hoje" ? "bg-amber-500/15 font-medium text-amber-700 dark:text-amber-300" : "bg-muted text-muted-foreground")}>
      Retomar {fu === "hoje" ? "hoje" : `em ${dataCurta(p.proximo_followup)}`}{fu === "atrasado" ? " (atrasado)" : ""}
    </p>}
    <label className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
      <span className="sr-only">Mover para</span>
      <select value={p.etapa} onChange={e => onMove(e.target.value as Etapa)} className={cn(selectClass, "w-full")} aria-label={`Etapa de ${p.empresa}`}>
        {COLUNAS.map(c => <option key={c.etapa} value={c.etapa}>{c.label}</option>)}
      </select>
    </label>
  </li>
}

function Painel({ p, userId, onSaved, onIgnored }: { p: Prospect; userId: string; onSaved: (p: Prospect) => void; onIgnored: () => void }) {
  const [messages, setMessages] = useState<Message[] | null>(null)
  const [notas, setNotas] = useState(p.notas || "")
  const [followup, setFollowup] = useState(p.proximo_followup || "")
  const [reuniao, setReuniao] = useState(paraInputLocal(p.reuniao_em))
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState("")
  const [confirmar, setConfirmar] = useState(false)

  useEffect(() => {
    let alive = true
    setMessages(null)
    fetch(`/api/prospects?userId=${userId}&id=${p.id}`).then(r => r.json()).then(j => { if (alive) setMessages(j.messages || []) }).catch(() => alive && setMessages([]))
    return () => { alive = false }
  }, [p.id, userId])

  const changed = notas !== (p.notas || "") || followup !== (p.proximo_followup || "") || reuniao !== paraInputLocal(p.reuniao_em)

  async function save() {
    setSaving(true)
    setStatus("")
    const res = await fetch(`/api/prospects?userId=${userId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: p.id, notas, proximo_followup: followup || null, reuniao_em: reuniao ? new Date(reuniao).toISOString() : null }),
    })
    const json = await res.json().catch(() => ({}))
    if (res.ok) { onSaved(json.prospect); setStatus("Salvo.") } else setStatus(json.error || "Não foi possível salvar.")
    setSaving(false)
  }

  async function ignorar() {
    setSaving(true)
    setStatus("")
    const res = await fetch(`/api/prospects?userId=${userId}&id=${p.id}`, { method: "DELETE" })
    const json = await res.json().catch(() => ({}))
    if (res.ok) return onIgnored()
    setStatus(json.error || "Não foi possível remover.")
    setSaving(false)
  }

  const linha = (rotulo: string, valor: ReactNode) => valor ? <div className="grid grid-cols-[110px_1fr] gap-2 py-1.5 text-sm"><dt className="text-muted-foreground">{rotulo}</dt><dd className="min-w-0 break-words">{valor}</dd></div> : null

  return <div className="flex flex-col gap-6 overflow-y-auto px-4 pb-8">
    <dl className="divide-y divide-border rounded-lg border border-border px-3">
      {linha("Etapa", LABEL[p.etapa])}
      {linha("WhatsApp", <a href={`https://wa.me/${p.telefone}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-emerald-700 hover:underline dark:text-emerald-400">{telefoneBonito(p.telefone)}<ExternalLink className="size-3" /></a>)}
      {linha("Nicho", p.nicho)}
      {linha("Cidade", p.cidade)}
      {linha("Site", p.site && <a href={/^https?:\/\//.test(p.site) ? p.site : `https://${p.site}`} target="_blank" rel="noreferrer" className="hover:underline">{p.site}</a>)}
      {linha("Problema", p.problema && <>{p.problema}{p.angulo && <span className="ml-1 text-xs text-muted-foreground">({p.angulo})</span>}</>)}
      {linha("Enviado em", p.enviado_em && dataHora(p.enviado_em))}
      {linha("Última resposta", p.ultima_resposta_em && dataHora(p.ultima_resposta_em))}
    </dl>

    <section className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <label className="space-y-1 text-sm"><span className="text-muted-foreground">Próximo retorno</span>
          <input type="date" value={followup} onChange={e => setFollowup(e.target.value)} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" />
        </label>
        <label className="space-y-1 text-sm"><span className="text-muted-foreground">Reunião</span>
          <input type="datetime-local" value={reuniao} onChange={e => setReuniao(e.target.value)} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" />
        </label>
      </div>
      <label className="block space-y-1 text-sm"><span className="text-muted-foreground">Anotações</span>
        <Textarea value={notas} onChange={e => setNotas(e.target.value)} rows={4} placeholder="O que foi conversado, objeções, valores..." />
      </label>
      <div className="flex items-center gap-3">
        <Button size="sm" onClick={save} disabled={!changed || saving}>{saving && <Loader2 className="size-4 animate-spin" />}Salvar</Button>
        {status && <span role="status" className="text-xs text-muted-foreground">{status}</span>}
      </div>
      {!p.enviado_em && !p.mensagem_inicial && <div className="rounded-lg border border-border p-3 text-sm">
        {confirmar ? <>
          <p>Apagar este cartão e a conversa registrada aqui? As próximas mensagens deste número não entram mais no painel. Seu WhatsApp não muda.</p>
          <div className="mt-2 flex gap-2">
            <Button size="sm" variant="destructive" onClick={ignorar} disabled={saving}>Apagar e ignorar</Button>
            <Button size="sm" variant="outline" onClick={() => setConfirmar(false)} disabled={saving}>Cancelar</Button>
          </div>
        </> : <div className="flex items-center justify-between gap-3">
          <span className="text-muted-foreground">É cliente, amigo ou fornecedor?</span>
          <Button size="sm" variant="outline" onClick={() => setConfirmar(true)}>Não é lead</Button>
        </div>}
      </div>}
    </section>

    <section>
      <h3 className="mb-2 text-sm font-semibold">Conversa</h3>
      {p.mensagem_inicial && !messages?.some(m => m.direcao === "saida") && <p className="mb-2 text-xs text-muted-foreground">Mensagem preparada (ainda não registrada como enviada):</p>}
      {messages === null ? <Loader2 className="size-4 animate-spin text-muted-foreground" /> : <div className="space-y-2">
        {p.mensagem_inicial && !messages.some(m => m.direcao === "saida") && <p className="whitespace-pre-wrap rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">{p.mensagem_inicial}</p>}
        {messages.length === 0 && !p.mensagem_inicial && <p className="text-sm text-muted-foreground">Nenhuma mensagem registrada ainda.</p>}
        {messages.map(m => <div key={m.id} className={cn("max-w-[85%] rounded-lg px-3 py-2 text-sm", m.direcao === "saida" ? "ml-auto bg-emerald-500/15" : "bg-muted")}>
          <p className="whitespace-pre-wrap break-words">{m.texto}</p>
          <p className="mt-1 text-right text-[11px] text-muted-foreground">{m.direcao === "saida" ? "Você" : "Lead"} · {dataHora(m.created_at)}</p>
        </div>)}
      </div>}
    </section>
  </div>
}

export default function ProspeccaoPage() {
  const { userId, isLoading: sessionLoading } = useInstagramSession()
  const [items, setItems] = useState<Prospect[] | null>(null)
  const [error, setError] = useState("")
  const [nicho, setNicho] = useState("")
  const [openId, setOpenId] = useState<string | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const [over, setOver] = useState<Etapa | null>(null)

  const load = useCallback(async () => {
    if (!userId) return
    try {
      const res = await fetch(`/api/prospects?userId=${userId}`)
      const json = await res.json()
      if (!res.ok) throw new Error(json.error)
      setItems(json.prospects)
      setError("")
    } catch (e: any) {
      setError(e?.message || "Não foi possível carregar os leads.")
      setItems([])
    }
  }, [userId])
  useEffect(() => { void load() }, [load])

  async function move(id: string, etapa: Etapa) {
    const before = items
    const current = items?.find(i => i.id === id)
    if (!current || current.etapa === etapa) return
    setItems(list => (list || []).map(i => (i.id === id ? { ...i, etapa } : i)))
    const res = await fetch(`/api/prospects?userId=${userId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, etapa }) })
    const json = await res.json().catch(() => ({}))
    if (res.ok) setItems(list => (list || []).map(i => (i.id === id ? json.prospect : i)))
    else { setItems(before); setError(json.error || "Não foi possível mover o lead.") }
  }

  const nichos = useMemo(() => [...new Set((items || []).map(i => i.nicho).filter((n): n is string => Boolean(n)))].sort(), [items])
  const visiveis = useMemo(() => (items || []).filter(i => !nicho || i.nicho === nicho), [items, nicho])
  const aberto = items?.find(i => i.id === openId) || null

  if (sessionLoading) return <div className="p-8"><Loader2 className="size-5 animate-spin" /></div>
  if (!userId) return null

  const conta = (e: Etapa[]) => visiveis.filter(i => e.includes(i.etapa)).length
  const atrasados = visiveis.filter(i => situacaoFollowup(i) === "atrasado").length
  const contatados = conta(["enviado", "respondeu", "reuniao", "proposta", "fechado", "perdido"])
  const responderam = conta(["respondeu", "reuniao", "proposta", "fechado"])
  const resumo = [
    { rotulo: "Leads", valor: visiveis.length },
    { rotulo: "Contatados", valor: contatados },
    { rotulo: "Responderam", valor: responderam, extra: contatados ? `${Math.round((responderam / contatados) * 100)}%` : "" },
    { rotulo: "Reuniões", valor: conta(["reuniao"]) },
    { rotulo: "Fechados", valor: conta(["fechado"]) },
    { rotulo: "Retornos atrasados", valor: atrasados, alerta: atrasados > 0 },
  ]

  return <div className="px-5 py-8 sm:px-8 sm:py-10">
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Prospecção</h1>
        <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
          Empresas abordadas pelo WhatsApp e em que etapa cada uma está. Arraste um cartão para outra coluna ou troque a etapa
          no próprio cartão. Toque no nome para ver a conversa e anotar.
        </p>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <span className="text-muted-foreground">Nicho</span>
        <select value={nicho} onChange={e => setNicho(e.target.value)} className={cn(selectClass, "h-9 min-w-40 text-sm")}>
          <option value="">Todos</option>
          {nichos.map(n => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
    </header>

    <dl className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {resumo.map(r => <div key={r.rotulo} className={cn("rounded-lg border px-3 py-2.5", r.alerta ? "border-destructive/50 bg-destructive/5" : "border-border")}>
        <dt className="text-xs text-muted-foreground">{r.rotulo}</dt>
        <dd className={cn("mt-0.5 text-xl font-semibold tabular-nums", r.alerta && "text-destructive")}>{r.valor}{r.extra && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{r.extra}</span>}</dd>
      </div>)}
    </dl>

    {error && <p role="alert" className="mb-4 text-sm text-destructive">{error}</p>}

    {items === null ? <Loader2 className="size-5 animate-spin text-muted-foreground" /> : items.length === 0 && !error ? (
      <div className="rounded-xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
        Nenhum lead ainda. Importe a lista com <code className="font-mono text-xs">node scripts/prospects-import.mjs leads.json --conta @cloviseduardo</code>.
      </div>
    ) : (
      <div className="-mx-5 overflow-x-auto px-5 pb-4 sm:-mx-8 sm:px-8">
        <div className="flex min-w-max gap-3">
          {COLUNAS.map(col => {
            const cards = visiveis.filter(i => i.etapa === col.etapa)
            return <section
              key={col.etapa}
              aria-label={col.label}
              onDragOver={e => { if (dragId) { e.preventDefault(); setOver(col.etapa) } }}
              onDragLeave={() => setOver(o => (o === col.etapa ? null : o))}
              onDrop={e => { e.preventDefault(); const id = e.dataTransfer.getData("text/plain") || dragId; setOver(null); setDragId(null); if (id) void move(id, col.etapa) }}
              className={cn("flex w-72 shrink-0 flex-col rounded-xl border bg-muted/40 transition-colors", over === col.etapa ? "border-foreground/40 bg-muted" : "border-border")}
            >
              <h2 className="flex items-center gap-2 px-3 py-2.5 text-sm font-semibold">
                <span className={cn("size-2 rounded-full", col.tone)} />
                {col.label}
                <span className="ml-auto rounded-full bg-background px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">{cards.length}</span>
              </h2>
              <ul className="flex min-h-24 flex-col gap-2 px-2 pb-2">
                {cards.map(p => <Cartao key={p.id} p={p} onOpen={() => setOpenId(p.id)} onMove={e => void move(p.id, e)} onDragStart={() => setDragId(p.id)} />)}
                {cards.length === 0 && <li className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">Vazio</li>}
              </ul>
            </section>
          })}
        </div>
      </div>
    )}

    <Sheet open={Boolean(aberto)} onOpenChange={o => { if (!o) setOpenId(null) }}>
      <SheetContent side="right" className="w-full gap-0 sm:max-w-md">
        {aberto && <>
          <SheetHeader>
            <SheetTitle>{aberto.empresa || "Sem nome"}</SheetTitle>
            <SheetDescription>{[aberto.nicho, aberto.cidade].filter(Boolean).join(" · ") || "Lead"}</SheetDescription>
          </SheetHeader>
          <Painel key={aberto.id} p={aberto} userId={userId} onSaved={p => setItems(list => (list || []).map(i => (i.id === p.id ? p : i)))}
            onIgnored={() => { setOpenId(null); setItems(list => (list || []).filter(i => i.id !== aberto.id)) }} />
        </>}
      </SheetContent>
    </Sheet>
  </div>
}
