import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type MutableRefObject } from 'react'
import { ArrowLeftIcon, ClipboardListIcon, FileTextIcon, ForwardIcon, HeadsetIcon, ImageIcon, MegaphoneIcon, MicIcon, PackageIcon, PanelRightIcon, PaperclipIcon, ReplyIcon, SearchIcon, SendIcon, SparklesIcon, StarIcon, Trash2Icon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Bubble, BubbleContent, BubbleReactions } from '@/components/ui/bubble'
import { Message, MessageAvatar, MessageContent, MessageHeader } from '@/components/ui/message'
import { MessageScroller, MessageScrollerButton, MessageScrollerContent, MessageScrollerItem, MessageScrollerProvider, MessageScrollerViewport, useMessageScroller } from '@/components/ui/message-scroller'
import { useKitContainer } from '@/lib/container'
import { composerKey, groupRuns, isPersonMsg, lastPersonMsg, looksLikePhoneNumber, minutesOf, PHONE_WARNING, previewOf, unreadCount, unreadDivider } from '@/logic/hub-chat.js'
import { CONV, FIRST, GROUPS, HERE, PEOPLE, REPLIES, nm, type CM, type Grp } from './data'
import { Face, gv, hue } from './art'
import { CardPrev, OrderPrev, PhotoGrid, VoiceNote } from './parts'

// Hub, Groups view (phase 0, view only): the team chat, full height under the old app's top bar. Four groups, no direct messages, no "seen" state.
// The sample data is made up (./hub/data.ts). Nothing is sent anywhere: a sent message lives in this component's state and is gone on reload.
// Layout: the host element is sized by css/main.css (#hub-host); this screen fills it (h-full) and only the message area scrolls.

const ICON: Record<string, ComponentType<{ className?: string }>> = { csr: HeadsetIcon, perf: MegaphoneIcon, ops: PackageIcon, own: StarIcon }
const EMO = ['👍', '🙌', '🔥', '👌', '👏', '🙏']
const WIDE_PX = 720   // list and thread side by side from this width of the Hub itself (not of the window: the old app's side menu takes 220px)
const FOCUS = 'focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none'
const clock = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

type Scroller = ReturnType<typeof useMessageScroller>

function GAvatar({ g, size = 44 }: { g: Grp; size?: number }) {
  const I = ICON[g.id]
  return <span className="gstrong grid shrink-0 place-items-center rounded-full" style={{ ...gv(g.id), width: size, height: size }}><I className="size-[46%]" /></span>
}

function Info({ g }: { g: Grp }) {
  return (
    <div className="flex flex-col gap-5 overflow-y-auto p-4 text-sm">
      <div className="flex items-center gap-3"><GAvatar g={g} size={48} /><div><div className="font-semibold">{g.n}</div><div className="text-xs text-muted-foreground">{g.about}</div></div></div>
      <section><div className="mb-2 text-xs font-medium text-muted-foreground">{g.m.length} members</div>
        <div className="flex flex-col gap-2">{g.m.map((k) => <div key={k} className="flex items-center gap-2.5"><Face k={k} size={32} here={HERE.includes(k)} /><div className="min-w-0"><div className="truncate font-medium">{PEOPLE[k].n}</div><div className="truncate text-xs text-muted-foreground">{PEOPLE[k].r}</div></div></div>)}</div>
        <p className="mt-2 text-xs text-muted-foreground">Owner agents can read this group and say so when they post.</p></section>
      <section><div className="mb-2 text-xs font-medium text-muted-foreground">Pinned</div>
        <div className="flex items-start gap-2 rounded-lg border p-2 text-xs"><FileTextIcon className="mt-0.5 size-4 shrink-0" />Size chart story is pinned on Instagram. Highlight updated today.</div></section>
    </div>
  )
}

// Puts the message area at the "new messages" line (or the end) when a thread opens, and hands the scroller's controls to the screen.
function Scroll({ apiRef, anchor }: { apiRef: MutableRefObject<Scroller | null>; anchor: string | null }) {
  const s = useMessageScroller()
  useEffect(() => { apiRef.current = s })   // the screen reads the controls from event handlers only, never while rendering
  useEffect(() => {
    const r = requestAnimationFrame(() => { if (anchor) s.scrollToMessage(anchor, { align: 'center', behavior: 'auto' }); else s.scrollToEnd({ behavior: 'auto' }) })
    return () => cancelAnimationFrame(r)
  }, [])  // eslint-disable-line react-hooks/exhaustive-deps
  return null
}

export default function Groups({ me = 'afnan', demoReplies = true, readOnly = false, onThread }: { me?: string; demoReplies?: boolean; readOnly?: boolean; onThread?: (open: boolean) => void }) {
  const host = useKitContainer()
  const rootRef = useRef<HTMLDivElement>(null)
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.innerWidth - 220 >= WIDE_PX)
  const [gid, setGid] = useState('csr'); const [open, setOpen] = useState(false)
  const [msgs, setMsgs] = useState(CONV)
  const [readUpTo, setReadUpTo] = useState<Record<string, string | null>>(() => Object.fromEntries(GROUPS.map((g) => [g.id, g.lastRead])))
  const [typing, setTyping] = useState<Record<string, string | null>>({ ops: 'haris' })
  const [lq, setLq] = useState(''); const [tq, setTq] = useState(''); const [ts, setTs] = useState(false)
  const [info, setInfo] = useState(false)
  const [text, setText] = useState(''); const [replyTo, setReplyTo] = useState<string | null>(null)
  const [sel, setSel] = useState<string | null>(null); const [rec, setRec] = useState<number | null>(null)
  const [note, setNote] = useState('')
  const api = useRef<Scroller | null>(null)
  const timers = useRef<number[]>([])
  const taRef = useRef<HTMLTextAreaElement>(null)
  const g = GROUPS.find((x) => x.id === gid)!; const list = msgs[gid]
  const threadShown = wide || open

  // the Hub's own width decides one pane or two (a media query would look at the window, which includes the old app's side menu)
  useLayoutEffect(() => {
    const el = rootRef.current; if (!el) return
    const measure = () => setWide(el.getBoundingClientRect().width >= WIDE_PX)
    measure()
    const ro = new ResizeObserver(measure); ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // tell the old page when a thread covers the phone (it hides its bottom bar then): an attribute on the host, read by css/main.css
  useEffect(() => {
    const full = !wide && open
    host?.setAttribute('data-thread', full ? 'open' : 'list')
    onThread?.(full)
  }, [host, wide, open, onThread])
  useEffect(() => () => { host?.setAttribute('data-thread', 'list'); onThread?.(false) }, [host, onThread])   // leaving Groups (the Today tab) must give the phone bottom bar back
  useEffect(() => { const t = window.setTimeout(() => setTyping((x) => ({ ...x, ops: null })), 9000); return () => clearTimeout(t) }, [])
  useEffect(() => { if (rec === null) return; const i = setInterval(() => setRec((r) => (r === null ? r : r + 1)), 1000); return () => clearInterval(i) }, [rec === null])  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { timers.current.forEach(clearTimeout) }, [])
  useEffect(() => { if (!note) return; const t = window.setTimeout(() => setNote(''), 2500); return () => clearTimeout(t) }, [note])
  const later = (fn: () => void, ms: number) => { timers.current.push(window.setTimeout(fn, ms)) }

  const markRead = useCallback((id: string) => { const last = lastPersonMsg(msgs[id]); if (last) setReadUpTo((r) => ({ ...r, [id]: last.id })) }, [msgs])
  const openGroup = (id: string) => {
    if (id !== gid) markRead(gid)       // leaving a group reads it
    setGid(id); setOpen(true); setReplyTo(null); setTs(false); setTq(''); setSel(null); setRec(null); setText('')
  }
  const back = () => { markRead(gid); setOpen(false); setReplyTo(null); setSel(null) }
  const add = (id: string, m: CM) => setMsgs((s) => ({ ...s, [id]: [...s[id], m] }))
  const toEnd = () => requestAnimationFrame(() => api.current?.scrollToEnd({ behavior: 'smooth' }))
  const nextTime = (id: string) => { const l = lastPersonMsg(msgs[id]); const t = l ? minutesOf(l.t) : 9 * 60; return clock((Number.isFinite(t) ? t : 9 * 60) + 1) }

  const send = (p: Partial<CM>) => {
    if (readOnly) return   // the QA login never writes (the rules refuse it too); the controls are disabled as well
    const group = gid
    add(group, { id: `u${Date.now()}${Math.floor(Math.random() * 1000)}`, a: me, t: nextTime(group), q: replyTo ?? undefined, ...p }); setReplyTo(null)
    toEnd()
    if (!demoReplies) return
    const pool = REPLIES[group].filter(([k]) => k !== me); const [who, say] = pool[Math.floor(Math.random() * pool.length)]
    later(() => setTyping((x) => ({ ...x, [group]: who })), 1500)
    later(() => { setTyping((x) => ({ ...x, [group]: null })); setMsgs((s) => { const l = lastPersonMsg(s[group]); return { ...s, [group]: [...s[group], { id: `r${Date.now()}`, a: who, t: clock((l ? minutesOf(l.t) : 9 * 60) + 1), x: say }] } }); toEnd() }, 3500)
  }
  const submit = () => {
    const t = text.trim(); if (!t || readOnly) return
    send({ x: t }); setText('')
    if (taRef.current) taRef.current.style.height = 'auto'
  }
  const react = (mid: string, e: string) => readOnly ? undefined : setMsgs((s) => ({ ...s, [gid]: s[gid].map((m) => {
    if (m.id !== mid) return m
    const r = (m.r ?? []).map(([x, w]) => [x, w.filter((k) => k !== me)] as [string, string[]])   // one reaction per person
    const had = (m.r ?? []).find(([x]) => x === e)?.[1].includes(me)
    const out = had ? r : r.map(([x, w]) => (x === e ? [x, [...w, me]] as [string, string[]] : [x, w] as [string, string[]]))
    if (!had && !out.some(([x]) => x === e)) out.push([e, [me]])
    return { ...m, r: out.filter(([, w]) => w.length) }
  }) }))
  const forward = (m: CM, to: string) => { if (readOnly) return; add(to, { ...m, id: `f${Date.now()}`, a: me, t: nextTime(to), q: undefined, r: undefined, fwd: 'Forwarded' }); setNote(`Forwarded to ${GROUPS.find((x) => x.id === to)!.n}`) }

  const rows = ts && tq ? list.filter((m) => isPersonMsg(m) && JSON.stringify([m.x, m.file, m.order, m.voice?.tr]).toLowerCase().includes(tq.toLowerCase())) : list
  const typer = typing[gid]
  const dv = tq ? null : unreadDivider(list, readUpTo[gid], me)
  const divider = dv ? dv.id : null
  const runs = groupRuns(rows, divider)
  const here = g.m.filter((k) => HERE.includes(k)).length
  const phone = looksLikePhoneNumber(text)
  const viewing = (id: string) => id === gid && threadShown

  const meta = (m: CM) => <span className="inline-flex items-center text-[11px] leading-none text-muted-foreground">{m.t}</span>

  const renderMsg = (m: CM, i: number) => {
    if (m.day) return <MessageScrollerItem key={m.id} messageId={m.id} className="flex justify-center py-3"><span className="rounded-full bg-background/90 px-3 py-1 text-xs font-medium text-muted-foreground shadow-xs ring-1 ring-foreground/10">{m.day}</span></MessageScrollerItem>
    const unreadLine = divider === m.id && dv ? <MessageScrollerItem key={`dv-${m.id}`} messageId={`dv-${m.id}`} className="py-2"><div data-testid="hub-unread" className="flex items-center gap-3"><span className="h-px flex-1 hub-a-line" /><span className="rounded-full hub-a-wash px-3 py-0.5 text-xs font-medium hub-a-text">{dv.count} new messages</span><span className="h-px flex-1 hub-a-line" /></div></MessageScrollerItem> : null
    if (m.sys) return <Fragment key={m.id}>{unreadLine}<MessageScrollerItem messageId={m.id} className="flex flex-col items-center gap-1.5 py-2"><span className="inline-flex items-center gap-1.5 rounded-full bg-background/80 px-2.5 py-1 text-xs text-muted-foreground ring-1 ring-foreground/10"><SparklesIcon className="size-3 hub-a-text" />GRVY Ops raised a card · {m.t}</span><div className="w-full max-w-xs"><CardPrev id={m.card!} /></div></MessageScrollerItem></Fragment>
    const { first, last } = runs[i]
    const mine = m.a === me; const ag = m.a.startsWith('ag'); const o = m.q ? list.find((x) => x.id === m.q) : null
    const chip = mine ? 'hub-a-soft! text-foreground!' : 'bg-card! text-card-foreground! ring-1 ring-foreground/10'
    const rad = mine ? `${first ? '' : 'rounded-ee-md!'} ${last ? '' : 'rounded-se-md!'}` : `${first ? '' : 'rounded-ss-md!'} ${last ? '' : 'rounded-es-md!'}`
    return (
      <Fragment key={m.id}>
        {unreadLine}
        <MessageScrollerItem messageId={m.id} id={`m-${m.id}`} data-first={first} data-last={last} data-mine={mine} className={`${first ? 'mt-2.5' : 'mt-0.5'} ${m.r?.length ? 'pb-4' : ''} scroll-mt-4 rounded-lg transition-colors hub-flash`}>
          <Message align={mine ? 'end' : 'start'} className="gap-1.5">
            {!mine ? <MessageAvatar className="bg-transparent">{last ? <Face k={m.a} size={30} /> : <span className="block size-[30px]" />}</MessageAvatar> : null}
            <MessageContent className="max-w-[94%] gap-0 md:max-w-[82%]">
              {first && !mine ? <MessageHeader className="px-1 pb-0.5 text-xs font-semibold"><span className="pname" style={{ ['--ph' as string]: hue(m.a) }}>{ag ? (m.agent ?? 'Agent') : PEOPLE[m.a]?.n}</span></MessageHeader> : null}
              {m.fwd ? <div className="px-1 pb-0.5 text-[11px] italic text-muted-foreground">{m.fwd}</div> : null}
              <div className={`relative flex flex-col ${mine ? 'items-end' : 'items-start'}`} onClick={(e) => { if (!(e.target as HTMLElement).closest('button,a,input')) setSel((s) => (s === m.id ? null : m.id)) }}>
                <div className={`absolute -top-5 z-20 items-center gap-0.5 rounded-full border bg-popover p-0.5 shadow-md ${mine ? 'end-1' : 'start-1'} ${sel === m.id ? 'flex' : 'hidden group-hover/message:flex group-focus-within/message:flex'}`}>
                  {EMO.map((e) => <button key={e} type="button" aria-label={`React ${e}`} disabled={readOnly} onClick={() => { react(m.id, e); setSel(null) }} className={`grid size-7 place-items-center rounded-full text-base hover:bg-accent disabled:opacity-40 ${FOCUS}`}>{e}</button>)}
                  <Button size="icon-xs" variant="ghost" aria-label="Reply" disabled={readOnly} onClick={() => { setReplyTo(m.id); setSel(null); taRef.current?.focus() }}><ReplyIcon /></Button>
                  <DropdownMenu><DropdownMenuTrigger disabled={readOnly} render={<Button size="icon-xs" variant="ghost" aria-label="Forward" disabled={readOnly} />}><ForwardIcon /></DropdownMenuTrigger>
                    <DropdownMenuContent align="end">{GROUPS.filter((x) => x.id !== gid).map((x) => <DropdownMenuItem key={x.id} onClick={() => forward(m, x.id)}>Forward to {x.n}</DropdownMenuItem>)}</DropdownMenuContent></DropdownMenu>
                </div>
                <Bubble variant="secondary" align={mine ? 'end' : 'start'}>
                  <BubbleContent className={`flex flex-col gap-1.5 px-3 py-2 ${chip} ${rad}`}>
                    {o ? <button type="button" onClick={() => { const el = rootRef.current?.querySelector(`#m-${o.id}`); el?.scrollIntoView({ block: 'center', behavior: 'smooth' }); el?.setAttribute('data-flash', 'true'); window.setTimeout(() => el?.removeAttribute('data-flash'), 1400) }} className={`rounded-md border-s-4 hub-a-border bg-black/5 px-2 py-1 text-start text-xs dark:bg-white/10 ${FOCUS}`}><span className="pname block font-semibold" style={{ ['--ph' as string]: hue(o.a) }}>{o.a === me ? 'You' : PEOPLE[o.a]?.n ?? o.agent}</span><span className="line-clamp-2 text-muted-foreground">{previewOf(o, '', FIRST).replace(/^[^:]*: /, '')}</span></button> : null}
                    {m.ph ? <PhotoGrid ph={m.ph} /> : null}
                    {m.voice ? <VoiceNote id={m.id} v={m.voice} /> : null}
                    {m.file ? <div className="flex items-center gap-2.5 rounded-md bg-background/70 p-2"><span className="grid size-9 place-items-center rounded-md bg-muted"><FileTextIcon className="size-4" /></span><span className="min-w-0"><span className="block truncate text-sm font-medium">{m.file[0]}</span><span className="block text-xs text-muted-foreground">{m.file[1]}</span></span></div> : null}
                    {m.x ? <p className="whitespace-pre-wrap leading-snug">{m.x}<span className="float-end ms-3 mt-2">{meta(m)}</span></p> : null}
                    {m.order ? <OrderPrev id={m.order} /> : null}
                    {m.card ? <CardPrev id={m.card} /> : null}
                    {!m.x ? <div className="flex justify-end">{meta(m)}</div> : null}
                  </BubbleContent>
                  {m.r?.length ? <BubbleReactions align={mine ? 'end' : 'start'} className="flex gap-1">{m.r.map(([e, w]) => <button key={e} type="button" aria-label={`${e} from ${w.map(nm).join(', ')}`} disabled={readOnly} onClick={() => react(m.id, e)} className={`flex items-center gap-1 rounded-full border bg-card px-1.5 py-0.5 text-xs shadow-xs ${FOCUS} ${w.includes(me) ? 'hub-a-border hub-a-wash' : ''}`}>{e}{w.length > 1 ? <span className="tabular-nums">{w.length}</span> : null}</button>)}</BubbleReactions> : null}
                </Bubble>
              </div>
            </MessageContent>
          </Message>
        </MessageScrollerItem>
      </Fragment>
    )
  }

  return (
    <div ref={rootRef} data-hub data-wide={wide} className="flex h-full min-h-0 w-full overflow-hidden bg-background text-foreground">
      {/* the list of groups */}
      <aside aria-label="Groups" className={`flex min-h-0 flex-col border-e bg-card ${wide ? 'w-[21rem] shrink-0' : 'w-full'} ${!wide && open ? 'hidden' : ''}`}>
        <div className="flex flex-col gap-3 p-3 lg:p-4">
          <div className="flex items-baseline justify-between"><h2 className="text-xl font-semibold tracking-tight">Groups</h2><span className="text-xs text-muted-foreground">Office team only</span></div>
          <div className="relative"><SearchIcon className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><input value={lq} onChange={(e) => setLq(e.target.value)} placeholder="Search groups" aria-label="Search groups" className="h-10 w-full rounded-full bg-muted ps-9 pe-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" /></div>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {GROUPS.filter((x) => !lq || (x.n + previewOf(lastPersonMsg(msgs[x.id]), me, FIRST)).toLowerCase().includes(lq.toLowerCase())).map((x) => {
            const lm = lastPersonMsg(msgs[x.id]); const u = viewing(x.id) ? 0 : unreadCount(msgs[x.id], readUpTo[x.id], me); const on = viewing(x.id); const ty = typing[x.id]
            return (
              <li key={x.id}><button type="button" data-group={x.id} onClick={() => openGroup(x.id)} aria-current={on} className={`flex min-h-16 w-full items-center gap-3 px-3 py-3 text-start transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset lg:px-4 ${on && wide ? 'bg-accent' : ''}`}>
                <GAvatar g={x} size={48} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2"><span className="truncate font-semibold">{x.n}</span><span className={`shrink-0 text-xs ${u ? 'font-medium hub-a-text' : 'text-muted-foreground'}`}>{lm?.t}</span></span>
                  <span className="mt-0.5 flex items-center justify-between gap-2"><span className={`line-clamp-1 text-sm ${ty ? 'hub-a-text' : 'text-muted-foreground'}`}>{ty ? `${nm(ty)} is typing…` : previewOf(lm, me, FIRST)}</span>{u ? <span data-testid="hub-badge" aria-label={`${u} unread`} className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-foreground px-1.5 text-[11px] font-semibold text-background">{u}</span> : null}</span>
                </span>
              </button></li>)
          })}
        </ul>
        <p className="border-t p-3 text-xs text-muted-foreground">No direct messages. Talk in a group, or on the thread of an order or card.</p>
      </aside>

      {/* the thread */}
      <section aria-label={`${g.n} thread`} style={gv(gid)} className={`flex min-h-0 min-w-0 flex-1 flex-col bg-background ${threadShown ? '' : 'hidden'}`}>
        <header className="flex shrink-0 items-center gap-2.5 border-b bg-card px-2.5 py-2 lg:px-4">
          {!wide ? <Button size="icon" variant="ghost" className="size-10" aria-label="Back to groups" onClick={back}><ArrowLeftIcon /></Button> : null}
          <GAvatar g={g} size={40} />
          <div className="min-w-0 flex-1"><div className="truncate font-semibold leading-tight">{g.n}</div>
            <div className={`truncate text-xs ${typer ? 'hub-a-text' : 'text-muted-foreground'}`}>{typer ? `${nm(typer)} is typing…` : `${g.m.map((k) => FIRST[k]).join(', ')} · ${here} here`}</div></div>
          <Button size="icon" variant="ghost" className="size-10 sm:size-8" aria-label="Search in this group" onClick={() => { setTs((x) => !x); setTq('') }}><SearchIcon /></Button>
          <Button size="icon" variant="ghost" className="size-10 sm:size-8" aria-label="Group info" onClick={() => setInfo(true)}><PanelRightIcon /></Button>
        </header>
        {ts ? <div className="flex shrink-0 items-center gap-2 border-b bg-card px-3 py-2"><input autoFocus value={tq} onChange={(e) => setTq(e.target.value)} placeholder={`Search in ${g.n}`} aria-label="Search messages" className="h-9 min-w-0 flex-1 rounded-full bg-muted px-4 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" /><span className="text-xs text-muted-foreground">{tq ? `${rows.length} found` : ''}</span><Button size="sm" variant="ghost" onClick={() => { setTs(false); setTq('') }}>Done</Button></div> : null}
        {note ? <div role="status" className="shrink-0 bg-success-soft px-3 py-1 text-center text-xs text-success-soft-foreground">{note}</div> : null}
        <div className="hub-wall relative min-h-0 flex-1" data-testid="hub-wall">
          {threadShown ? (
            <MessageScrollerProvider key={`${gid}-${wide || open}`}>
              <Scroll apiRef={api} anchor={divider ? `dv-${divider}` : null} />
              <MessageScroller className="h-full">
                <MessageScrollerViewport data-testid="hub-scroll"><MessageScrollerContent className="mx-auto w-full max-w-4xl gap-0 px-2.5 py-3 lg:px-4">
                  {rows.length ? rows.map(renderMsg) : <div className="py-16 text-center text-sm text-muted-foreground">No message matches &ldquo;{tq}&rdquo;</div>}
                  {typer ? <MessageScrollerItem className="mt-2.5"><Message className="gap-1.5"><MessageAvatar className="bg-transparent"><Face k={typer} size={30} /></MessageAvatar><Bubble variant="secondary"><BubbleContent className="bg-card! px-3.5 py-3 ring-1 ring-foreground/10" aria-label={`${nm(typer)} is typing`}><span className="flex gap-1">{[0, 1, 2].map((d) => <i key={d} className="hub-dot size-1.5 rounded-full bg-muted-foreground" style={{ animationDelay: `${d * 160}ms` }} />)}</span></BubbleContent></Bubble></Message></MessageScrollerItem> : null}
                </MessageScrollerContent></MessageScrollerViewport>
                <MessageScrollerButton data-testid="hub-jump" className="size-10 sm:size-8" aria-label="Jump to latest message"><ArrowDownGlyph /><span className="sr-only">Jump to latest</span></MessageScrollerButton>
              </MessageScroller>
            </MessageScrollerProvider>
          ) : null}
        </div>
        {/* the composer: never scrolls away, it is the last row of this column */}
        <div data-testid="hub-composer" className="shrink-0 border-t bg-card px-2.5 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] lg:px-4">
          {readOnly ? <p data-testid="hub-readonly" className="mb-2 text-xs text-muted-foreground">Read only for this login.</p> : null}
          {phone ? <p role="status" data-testid="hub-phone-warning" className="mb-2 rounded-lg bg-warning-soft px-3 py-1.5 text-xs text-warning-soft-foreground">{PHONE_WARNING}</p> : null}
          {replyTo ? (() => { const o = list.find((x) => x.id === replyTo); if (!o) return null; return <div className="mb-2 flex items-center gap-2 rounded-lg border-s-4 hub-a-border bg-muted px-3 py-1.5 text-xs"><div className="min-w-0 flex-1"><div className="pname font-semibold" style={{ ['--ph' as string]: hue(o.a) }}>{o.a === me ? 'You' : PEOPLE[o.a]?.n ?? o.agent}</div><div className="truncate text-muted-foreground">{previewOf(o, '', FIRST).replace(/^[^:]*: /, '')}</div></div><Button size="icon-xs" variant="ghost" aria-label="Cancel reply" onClick={() => setReplyTo(null)}><XIcon /></Button></div> })() : null}
          {rec !== null ? (
            <div className="flex items-center gap-3 py-1"><Button size="icon" variant="ghost" aria-label="Cancel recording" onClick={() => setRec(null)}><Trash2Icon /></Button><span className="hub-dot size-2.5 rounded-full hub-a-fill" /><span className="text-sm tabular-nums">0:{String(rec).padStart(2, '0')}</span><span className="text-xs text-muted-foreground">Recording</span>
              <Button size="icon" className="ms-auto rounded-full hub-a-solid" aria-label="Send voice note" onClick={() => { const s = Math.max(rec, 1); send({ voice: { len: `0:${String(s).padStart(2, '0')}`, secs: s, tr: 'Transcript on request.' } }); setRec(null) }}><SendIcon /></Button></div>
          ) : (
            <form className="flex items-end gap-1.5" onSubmit={(e) => { e.preventDefault(); submit() }}>
              <DropdownMenu><DropdownMenuTrigger disabled={readOnly} render={<Button type="button" size="icon" variant="ghost" aria-label="Attach" disabled={readOnly} className="size-10 shrink-0" />}><PaperclipIcon /></DropdownMenuTrigger>
                <DropdownMenuContent align="start" side="top">
                  <DropdownMenuItem onClick={() => send({ ph: [{ kind: 'tee', tone: 'white' }], x: 'Photo from the floor' })}><ImageIcon />Photo</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => send({ file: ['packing-checklist.pdf', 'PDF, 52 KB'] })}><FileTextIcon />File</DropdownMenuItem><DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => send({ order: '48213' })}><PackageIcon />Order #48213</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => send({ order: '48177' })}><PackageIcon />Order #48177</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => send({ card: 'c1' })}><ClipboardListIcon />Card: call back #48177</DropdownMenuItem></DropdownMenuContent></DropdownMenu>
              <textarea ref={taRef} value={text} rows={1} disabled={readOnly} placeholder={`Message ${g.n}`} aria-label={`Message ${g.n}`} enterKeyHint="send"
                onChange={(e) => { setText(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px` }}
                onKeyDown={(e) => { const k = composerKey(e.key, e.shiftKey, text); if (k === 'send') { e.preventDefault(); submit() } }}
                className="max-h-[120px] min-h-10 min-w-0 flex-1 resize-none rounded-3xl bg-muted px-4 py-2.5 text-base leading-5 outline-none placeholder:text-muted-foreground disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-ring sm:text-sm" />
              {text.trim() ? <Button type="submit" size="icon" className="size-10 shrink-0 rounded-full hub-a-solid" aria-label="Send"><SendIcon /></Button>
                : <Button type="button" size="icon" variant="ghost" className="size-10 shrink-0" aria-label="Record a voice note" disabled={readOnly} onClick={() => setRec(0)}><MicIcon /></Button>}
            </form>)}
        </div>
      </section>

      <Sheet open={info} onOpenChange={setInfo}><SheetContent side="right" className="w-80 p-0"><SheetHeader className="sr-only"><SheetTitle>{g.n}</SheetTitle><SheetDescription>Group info</SheetDescription></SheetHeader><Info g={g} /></SheetContent></Sheet>
    </div>
  )
}

function ArrowDownGlyph() {
  return <svg aria-hidden viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14" /><path d="m19 12-7 7-7-7" /></svg>
}
