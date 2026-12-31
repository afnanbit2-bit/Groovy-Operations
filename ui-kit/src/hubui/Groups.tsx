import { Fragment, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ComponentType, type MutableRefObject } from 'react'
import { ArrowLeftIcon, BellOffIcon, ClockIcon, EllipsisVerticalIcon, FileTextIcon, ForwardIcon, HeadsetIcon, ImageIcon, MegaphoneIcon, MicIcon, PackageIcon, PanelRightIcon, PaperclipIcon, PencilIcon, ReplyIcon, SearchIcon, SendIcon, SparklesIcon, StarIcon, Trash2Icon, UsersIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Bubble, BubbleContent, BubbleReactions } from '@/components/ui/bubble'
import { Message, MessageAvatar, MessageContent, MessageHeader } from '@/components/ui/message'
import { MessageScroller, MessageScrollerButton, MessageScrollerContent, MessageScrollerItem, MessageScrollerProvider, MessageScrollerViewport, useMessageScroller } from '@/components/ui/message-scroller'
import { useKitContainer } from '@/lib/container'
import { composerKey, groupRuns, isPersonMsg, lastPersonMsg, looksLikePhoneNumber, PHONE_WARNING, previewOf, unreadDivider } from '@/logic/hub-chat.js'
import { canDeleteMsg, canEditMsg, HUB_ATTACH_MAX, HUB_FILE_MAX, HUB_SEND_FAILED, HUB_TEXT_MAX, type createHubStore } from '@/logic/hub-data.js'
import { ABOUT, HERE, firstOf, isAgentKey, nm, personOf, type Att, type CM, type Grp } from './data'
import { Face, gv, hue } from './art'
import { CardPrev, OrderPrev, PhotoGrid, VoiceNote } from './parts'
import { FileRow, MediaImg, type Resolve } from './Media'

// Hub, Groups view: the team chat, full height under the old app's top bar. No direct messages, no "seen" state, no typing line for real data.
// The messages come from ONE store (logic/hub-data.js createHubStore) that Hub.tsx owns, so the open group, the draft, the scroll position and the live
// subscription survive a switch to Today (this component stays mounted, hidden). Real data = the emulator's hub-db in this phase; with no backend it is
// the made-up sample conversation, through the same store. Layout: the host element is sized by css/main.css (#hub-host); this screen fills it (h-full).

type Store = ReturnType<typeof createHubStore>
const ICON: Record<string, ComponentType<{ className?: string }>> = { csr: HeadsetIcon, perf: MegaphoneIcon, ops: PackageIcon, own: StarIcon }
const EMO = ['👍', '🙌', '🔥', '👌', '👏', '🙏']
const WIDE_PX = 720   // list and thread side by side from this width of the Hub itself (not of the window: the old app's side menu takes 220px)
const FOCUS = 'focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none'
const TOP_PX = 120    // scrolled this close to the top: fetch the older page
const END_PX = 140    // this close to the bottom counts as reading the newest message

type Scroller = ReturnType<typeof useMessageScroller>
const SEEN = new WeakMap<HTMLElement, number>()

function GAvatar({ g, size = 44 }: { g: Grp; size?: number }) {
  const I = ICON[g.id] ?? UsersIcon
  return <span className="gstrong grid shrink-0 place-items-center rounded-full" style={{ ...gv(g.id), width: size, height: size }}><I className="size-[46%]" /></span>
}

function Info({ g, demo }: { g: Grp; demo: boolean }) {
  return (
    <div className="flex flex-col gap-5 overflow-y-auto p-4 text-sm">
      <div className="flex items-center gap-3"><GAvatar g={g} size={48} /><div><div className="font-semibold">{g.n}</div><div className="text-xs text-muted-foreground">{g.about}</div></div></div>
      <section><div className="mb-2 text-xs font-medium text-muted-foreground">{g.m.length} members</div>
        <div className="flex flex-col gap-2">{g.m.map((k) => <div key={k} className="flex items-center gap-2.5"><Face k={k} size={32} here={demo && HERE.includes(k)} /><div className="min-w-0"><div className="truncate font-medium">{nm(k)}</div><div className="truncate text-xs text-muted-foreground">{personOf(k).r}</div></div></div>)}</div>
        <p className="mt-2 text-xs text-muted-foreground">Owner agents can read this group and say so when they post.</p></section>
      {demo ? <section><div className="mb-2 text-xs font-medium text-muted-foreground">Pinned</div>
        <div className="flex items-start gap-2 rounded-lg border p-2 text-xs"><FileTextIcon className="mt-0.5 size-4 shrink-0" />Size chart story is pinned on Instagram. Highlight updated today.</div></section> : null}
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

const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`)

function Attachments({ at, gid, mid, resolve }: { at: Att[]; gid: string; mid: string; resolve?: Resolve }) {
  const imgs = at.filter((a) => /^image\//.test(a.type || '') && a.url)
  const rest = at.filter((a) => !imgs.includes(a))
  return (
    <>
      {imgs.length ? <div data-testid="hub-att-images" className={`grid gap-1 ${imgs.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>{imgs.map((a, i) => <MediaImg key={i} a={a} gid={gid} mid={mid} resolve={resolve} />)}</div> : null}
      {rest.map((a, i) => <FileRow key={i} a={a} gid={gid} mid={mid} resolve={resolve} kb={kb} />)}
    </>
  )
}

export default function Groups({ store, me = 'afnan', readOnly = false, demo = false, active = true, onThread, resolveMedia }: { resolveMedia?: Resolve; store: Store; me?: string; readOnly?: boolean; demo?: boolean; active?: boolean; onThread?: (open: boolean) => void }) {
  const host = useKitContainer()
  const S = useSyncExternalStore(store.subscribe, store.getState)
  const rootRef = useRef<HTMLDivElement>(null)
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.innerWidth - 220 >= WIDE_PX)
  const [gid, setGid] = useState(''); const [open, setOpen] = useState(false)
  const [anchors, setAnchors] = useState<Record<string, string | null>>({})   // per open group: the last message read when it was opened (the "new messages" line); dropped when the group is left
  const [lq, setLq] = useState(''); const [tq, setTq] = useState(''); const [ts, setTs] = useState(false)
  const [info, setInfo] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, string>>({})   // one draft per group: it survives a tab switch and a switch of group
  const [replyTo, setReplyTo] = useState<string | null>(null); const [editing, setEditing] = useState<string | null>(null); const [delAsk, setDelAsk] = useState<string | null>(null)
  const [sel, setSel] = useState<string | null>(null); const [rec, setRec] = useState<number | null>(null)
  const [note, setNote] = useState('')
  const [picked, setPicked] = useState<File[]>([])
  const api = useRef<Scroller | null>(null)
  const taRef = useRef<HTMLTextAreaElement>(null)
  const photoRef = useRef<HTMLInputElement>(null); const fileRef = useRef<HTMLInputElement>(null)
  const timers = useRef<number[]>([])
  const groups: Grp[] = S.groups.map((x: { id: string; name: string; members: string[] }) => ({ id: x.id, n: x.name, m: x.members, about: ABOUT[x.id] ?? '', lastRead: null }))
  const g = groups.find((x) => x.id === gid)
  const list: CM[] = (g && S.msgs[gid]) || []
  const text = drafts[gid] ?? ''
  const setText = (v: string) => setDrafts((d) => ({ ...d, [gid]: v }))
  const threadShown = wide || open
  const viewing = (id: string) => active && id === gid && threadShown
  const ready = !!g && !!S.ready[gid]

  // the first group is the open one on a wide screen; a group that goes away (the person was taken out of it) is dropped
  useEffect(() => {
    if (!groups.length) { if (gid) setGid(''); return }
    if (!groups.some((x) => x.id === gid)) { setGid(groups[0].id); setOpen(false) }
  }, [S.groups]) // eslint-disable-line react-hooks/exhaustive-deps

  // the Hub's own width decides one pane or two (a media query would look at the window, which includes the old app's side menu)
  useLayoutEffect(() => {
    const el = rootRef.current; if (!el) return
    const measure = () => { const w = el.getBoundingClientRect().width; if (w > 0) setWide(w >= WIDE_PX) }   // hidden = 0 wide: keep the last answer
    measure()
    const ro = new ResizeObserver(measure); ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // tell the old page when a thread covers the phone (it hides its bottom bar then): an attribute on the host, read by css/main.css
  useEffect(() => {
    const full = active && !wide && open
    host?.setAttribute('data-thread', full ? 'open' : 'list')
    onThread?.(full)
  }, [host, wide, open, active, onThread])
  useEffect(() => () => { host?.setAttribute('data-thread', 'list'); onThread?.(false) }, [host, onThread])   // leaving Groups for good must give the phone bottom bar back
  useEffect(() => { if (rec === null) return; const i = setInterval(() => setRec((r) => (r === null ? r : r + 1)), 1000); return () => clearInterval(i) }, [rec === null])  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { timers.current.forEach(clearTimeout) }, [])
  useEffect(() => { if (!note) return; const t = window.setTimeout(() => setNote(''), 2500); return () => clearTimeout(t) }, [note])
  useEffect(() => { if (S.error) { setNote('That did not go through. Please try again.'); store.clearError() } }, [S.error, store])
  // an inactive Groups (the Today tab) gives up the keyboard
  useEffect(() => { if (!active && document.activeElement instanceof HTMLElement && rootRef.current?.contains(document.activeElement)) document.activeElement.blur() }, [active])

  // opening a group on screen (or coming back to it from Today): remember where the reading stopped (frozen for the "new messages" line), then read it up to
  // the newest message. Coming back from Today moves the line without remounting the scroller, so the scroll position stays.
  const wasViewing = useRef(false)
  useEffect(() => {
    if (!viewing(gid) || !ready) { wasViewing.current = false; return }
    if (!wasViewing.current || !(gid in anchors)) setAnchors((a) => ({ ...a, [gid]: S.lastRead[gid] ?? null }))
    wasViewing.current = true
    store.markRead(gid)
  }, [gid, active, threadShown, ready]) // eslint-disable-line react-hooks/exhaustive-deps
  // a new message while the newest end is on screen is read at once; one that arrives while reading further up waits until the end is reached
  const lastId = list.length ? list[list.length - 1].id : ''
  const atEndRef = useRef(true)
  useEffect(() => { if (viewing(gid) && ready && atEndRef.current) store.markRead(gid) }, [lastId]) // eslint-disable-line react-hooks/exhaustive-deps
  const leaveGroup = (id: string) => setAnchors((a) => { const n = { ...a }; delete n[id]; return n })

  // the scroll area: watch the top (older page) and the bottom (reading the newest)
  const prevTop = useRef<{ id: string; h: number; top: number } | null>(null)
  const firstId = list.find((m) => !m.day)?.id ?? ''
  const sv = () => rootRef.current?.querySelector<HTMLElement>('[data-testid=hub-scroll]') ?? null
  useEffect(() => {
    if (!viewing(gid) || !ready) return
    const el = sv(); if (!el) return
    let lastTop = el.scrollTop; const t0 = SEEN.get(el) ?? Date.now(); SEEN.set(el, t0)   // when this scroll area first appeared (not when this effect last ran)
    const on = () => {
      const up = el.scrollTop < lastTop && Date.now() - t0 > 1200; lastTop = el.scrollTop   // older messages load only when the person scrolls UP to the top, never from the first positioning
      atEndRef.current = el.scrollTop + el.clientHeight >= el.scrollHeight - END_PX
      if (atEndRef.current) store.markRead(gid)
      if (up && el.scrollTop < TOP_PX && S.hasMore[gid] && !store.isLoadingOlder(gid)) { prevTop.current = { id: firstId, h: el.scrollHeight, top: el.scrollTop }; void store.loadOlder(gid) }
    }
    el.addEventListener('scroll', on, { passive: true })
    return () => el.removeEventListener('scroll', on)
  }, [gid, active, threadShown, ready, gid in anchors, S.hasMore[gid], firstId]) // eslint-disable-line react-hooks/exhaustive-deps
  // an older page was added above: keep the message that was at the top where it was
  useLayoutEffect(() => {
    const p = prevTop.current; const el = sv()
    if (p && el && firstId !== p.id) { el.scrollTop = p.top + (el.scrollHeight - p.h); prevTop.current = null }
  }, [firstId])

  const openGroup = (id: string) => {
    if (id !== gid) leaveGroup(gid)       // leaving a group reads it (the marker moved while it was open)
    setGid(id); setOpen(true); setReplyTo(null); setEditing(null); setDelAsk(null); setTs(false); setTq(''); setSel(null); setRec(null); setPicked([])
    leaveGroup(id); atEndRef.current = true
  }
  const back = () => { leaveGroup(gid); setOpen(false); setReplyTo(null); setEditing(null); setDelAsk(null); setSel(null) }
  const toEnd = () => requestAnimationFrame(() => api.current?.scrollToEnd({ behavior: 'smooth' }))

  const sendNow = (o: { text?: string; files?: File[]; attachments?: Att[]; fwd?: string; to?: string }) => {
    if (readOnly) return null
    const id = store.send(o.to ?? gid, { text: o.text ?? '', replyTo: o.to ? null : replyTo, files: o.files, attachments: o.attachments, fwd: o.fwd })
    if (id && !o.to) { setReplyTo(null); atEndRef.current = true; toEnd() }
    return id
  }
  const submit = () => {
    const t = text.trim(); if (readOnly) return
    if (editing) { if (t) { void store.edit(gid, editing, t); setEditing(null); setText(''); if (taRef.current) taRef.current.style.height = 'auto' } return }
    if (!t && !picked.length) return
    if (t.length > HUB_TEXT_MAX) { setNote(`That message is too long (${HUB_TEXT_MAX} characters at most).`); return }
    if (!sendNow({ text: t, files: picked.length ? picked : undefined })) return
    setText(''); setPicked([])
    if (taRef.current) taRef.current.style.height = 'auto'
  }
  const react = (m: CM, e: string) => { if (readOnly) return; const mine = m.r?.find(([x, w]) => w.includes(me) && x === e); void store.react(gid, m.id, mine ? null : e) }
  const forward = (m: CM, to: string) => {
    if (readOnly) return
    if (!m.x && !m.at?.length) { setNote('Only text and files can be forwarded.'); return }
    sendNow({ to, text: m.x ?? '', attachments: m.at, fwd: `Forwarded from ${g?.n ?? ''}`.slice(0, 80) }); setNote(`Forwarded to ${groups.find((x) => x.id === to)?.n}`)
  }
  // A tap on a phone alert (js/hub-push.js) asks for one group: window event `hub-open-group` {detail: gid}, or window.__hubFocusGid left before this screen mounted.
  const wantGid = useRef<string>(typeof window !== 'undefined' ? ((window as unknown as { __hubFocusGid?: string }).__hubFocusGid ?? '') : '')
  const openRef = useRef(openGroup); openRef.current = openGroup
  useEffect(() => {
    const on = (e: Event) => { wantGid.current = String((e as CustomEvent).detail ?? '') }
    window.addEventListener('hub-open-group', on); return () => window.removeEventListener('hub-open-group', on)
  })
  useEffect(() => {
    const id = wantGid.current
    if (id && groups.some((x) => x.id === id)) { wantGid.current = ''; (window as unknown as { __hubFocusGid?: string }).__hubFocusGid = ''; openRef.current(id) }
  })
  const pick = (files: FileList | null, kind: 'photo' | 'file') => {
    if (!files || !files.length) return
    const all = [...picked, ...Array.from(files)].slice(0, HUB_ATTACH_MAX)
    const big = all.find((f) => f.size > HUB_FILE_MAX)
    if (big) { setNote(`${big.name} is over ${HUB_FILE_MAX / 1048576} MB. Send a smaller file.`); return }
    if (kind === 'photo' && all.some((f) => !/^image\//.test(f.type))) { setNote('Choose a picture for Photo.'); return }
    setPicked(all)
  }
  const startEdit = (m: CM) => { setEditing(m.id); setReplyTo(null); setSel(null); setText(m.x ?? ''); taRef.current?.focus() }

  const rows = ts && tq ? list.filter((m) => isPersonMsg(m) && JSON.stringify([m.x, m.at?.map((a) => a.name), m.file, m.order, m.voice?.tr]).toLowerCase().includes(tq.toLowerCase())) : list
  const typer = S.typing[gid] ?? null
  const dv = tq || !(gid in anchors) ? null : unreadDivider(list, anchors[gid], me)
  const divider = dv ? dv.id : null
  const runs = groupRuns(rows, divider)
  const here = demo ? (g?.m ?? []).filter((k) => HERE.includes(k)).length : 0
  const phone = looksLikePhoneNumber(text)
  const names = Object.fromEntries((g?.m ?? []).map((k) => [k, firstOf(k)]))
  const nowMs = Date.now()
  const quoteOf = (o: CM) => (o.a === me ? 'You' : isAgentKey(o.a) ? (o.agent ?? 'Agent') : nm(o.a))

  const meta = (m: CM) => (
    <span className="inline-flex items-center gap-1 text-[11px] leading-none text-muted-foreground">
      {m.ed ? <span data-testid="hub-edited">edited</span> : null}
      {m.st === 'sending' ? <><ClockIcon aria-hidden className="size-3" /><span data-testid="hub-sending">Sending</span></> : m.t}
    </span>)

  const renderMsg = (m: CM, i: number) => {
    if (m.day) return <MessageScrollerItem key={m.id} messageId={m.id} className="flex justify-center py-3"><span className="rounded-full bg-background/90 px-3 py-1 text-xs font-medium text-muted-foreground shadow-xs ring-1 ring-foreground/10">{m.day}</span></MessageScrollerItem>
    const unreadLine = divider === m.id && dv ? <MessageScrollerItem key={`dv-${m.id}`} messageId={`dv-${m.id}`} className="py-2"><div data-testid="hub-unread" className="flex items-center gap-3"><span className="h-px flex-1 hub-a-line" /><span className="rounded-full hub-a-wash px-3 py-0.5 text-xs font-medium hub-a-text">{dv.count} new message{dv.count === 1 ? '' : 's'}</span><span className="h-px flex-1 hub-a-line" /></div></MessageScrollerItem> : null
    if (m.sys) return <Fragment key={m.id}>{unreadLine}<MessageScrollerItem messageId={m.id} className="flex flex-col items-center gap-1.5 py-2"><span className="inline-flex items-center gap-1.5 rounded-full bg-background/80 px-2.5 py-1 text-xs text-muted-foreground ring-1 ring-foreground/10"><SparklesIcon className="size-3 hub-a-text" />GRVY Ops raised a card · {m.t}</span><div className="w-full max-w-xs"><CardPrev id={m.card!} /></div></MessageScrollerItem></Fragment>
    const { first, last } = runs[i]
    const mine = m.a === me; const ag = isAgentKey(m.a); const o = m.q ? list.find((x) => x.id === m.q) : null
    const failed = m.st === 'failed'
    const chip = mine ? 'hub-a-soft! text-foreground!' : 'bg-card! text-card-foreground! ring-1 ring-foreground/10'
    const rad = mine ? `${first ? '' : 'rounded-ee-md!'} ${last ? '' : 'rounded-se-md!'}` : `${first ? '' : 'rounded-ss-md!'} ${last ? '' : 'rounded-es-md!'}`
    const myEmo = m.r?.find(([, w]) => w.includes(me))?.[0]
    const sent = !m.st
    return (
      <Fragment key={m.id}>
        {unreadLine}
        <MessageScrollerItem messageId={m.id} id={`m-${m.id}`} data-first={first} data-last={last} data-mine={mine} data-status={m.st ?? 'sent'} className={`${first ? 'mt-2.5' : 'mt-0.5'} ${m.r?.length ? 'pb-4' : ''} scroll-mt-4 rounded-lg transition-colors hub-flash`}>
          <Message align={mine ? 'end' : 'start'} className="gap-1.5">
            {!mine ? <MessageAvatar className="bg-transparent">{last ? <Face k={m.a} size={30} /> : <span className="block size-[30px]" />}</MessageAvatar> : null}
            <MessageContent className="max-w-[94%] gap-0 md:max-w-[82%]">
              {first && !mine ? <MessageHeader className="px-1 pb-0.5 text-xs font-semibold"><span className="pname" style={{ ['--ph' as string]: hue(m.a) }}>{ag ? (m.agent ?? 'Agent') : nm(m.a)}</span></MessageHeader> : null}
              {m.fwd ? <div className="px-1 pb-0.5 text-[11px] italic text-muted-foreground">{m.fwd}</div> : null}
              <div className={`relative flex flex-col ${mine ? 'items-end' : 'items-start'}`} onClick={(e) => { if (sent && !(e.target as HTMLElement).closest('button,a,input')) setSel((s) => (s === m.id ? null : m.id)) }}>
                {sent ? <div className={`absolute -top-5 z-20 items-center gap-0.5 rounded-full border bg-popover p-0.5 shadow-md ${mine ? 'end-1' : 'start-1'} ${sel === m.id ? 'flex' : 'hidden group-hover/message:flex group-focus-within/message:flex'}`}>
                  {EMO.map((e) => <button key={e} type="button" aria-label={`React ${e}`} aria-pressed={myEmo === e} disabled={readOnly} onClick={() => { react(m, e); setSel(null) }} className={`grid size-7 place-items-center rounded-full text-base hover:bg-accent disabled:opacity-40 ${FOCUS}`}>{e}</button>)}
                  <Button size="icon-xs" variant="ghost" aria-label="Reply" disabled={readOnly} onClick={() => { setReplyTo(m.id); setEditing(null); setSel(null); taRef.current?.focus() }}><ReplyIcon /></Button>
                  <DropdownMenu><DropdownMenuTrigger disabled={readOnly} render={<Button size="icon-xs" variant="ghost" aria-label="Forward" disabled={readOnly} />}><ForwardIcon /></DropdownMenuTrigger>
                    <DropdownMenuContent align="end">{groups.filter((x) => x.id !== gid).map((x) => <DropdownMenuItem key={x.id} onClick={() => forward(m, x.id)}>Forward to {x.n}</DropdownMenuItem>)}</DropdownMenuContent></DropdownMenu>
                  {canEditMsg(m, me) ? <Button size="icon-xs" variant="ghost" aria-label="Edit message" disabled={readOnly} onClick={() => startEdit(m)}><PencilIcon /></Button> : null}
                  {canDeleteMsg(m, me, nowMs) ? <Button size="icon-xs" variant="ghost" aria-label="Delete message" disabled={readOnly} onClick={() => { setDelAsk(m.id); setSel(null) }}><Trash2Icon /></Button> : null}
                </div> : null}
                <Bubble variant="secondary" align={mine ? 'end' : 'start'}>
                  <BubbleContent className={`flex flex-col gap-1.5 px-3 py-2 ${chip} ${rad} ${m.st ? 'opacity-80' : ''}`}>
                    {o ? <button type="button" onClick={() => { const el = rootRef.current?.querySelector(`#m-${o.id}`); el?.scrollIntoView({ block: 'center', behavior: 'smooth' }); el?.setAttribute('data-flash', 'true'); window.setTimeout(() => el?.removeAttribute('data-flash'), 1400) }} className={`rounded-md border-s-4 hub-a-border bg-black/5 px-2 py-1 text-start text-xs dark:bg-white/10 ${FOCUS}`}><span className="pname block font-semibold" style={{ ['--ph' as string]: hue(o.a) }}>{quoteOf(o)}</span><span className="line-clamp-2 text-muted-foreground">{previewOf(o, '', names).replace(/^[^:]*: /, '')}</span></button> : null}
                    {m.ph ? <PhotoGrid ph={m.ph} /> : null}
                    {m.at?.length ? <Attachments at={m.at} gid={gid} mid={m.id} resolve={resolveMedia} /> : null}
                    {m.voice ? <VoiceNote id={m.id} v={m.voice} /> : null}
                    {m.file ? <div className="flex items-center gap-2.5 rounded-md bg-background/70 p-2"><span className="grid size-9 place-items-center rounded-md bg-muted"><FileTextIcon className="size-4" /></span><span className="min-w-0"><span className="block truncate text-sm font-medium">{m.file[0]}</span><span className="block text-xs text-muted-foreground">{m.file[1]}</span></span></div> : null}
                    {m.x ? <p className="whitespace-pre-wrap leading-snug [overflow-wrap:anywhere]">{m.x}<span className="float-end ms-3 mt-2">{meta(m)}</span></p> : null}
                    {m.order ? <OrderPrev id={m.order} /> : null}
                    {m.card ? <CardPrev id={m.card} /> : null}
                    {!m.x ? <div className="flex justify-end">{meta(m)}</div> : null}
                  </BubbleContent>
                  {m.r?.length ? <BubbleReactions align={mine ? 'end' : 'start'} className="flex gap-1">{m.r.map(([e, w]) => <button key={e} type="button" aria-label={`${e} from ${w.map(nm).join(', ')}`} disabled={readOnly} onClick={() => react(m, e)} className={`flex items-center gap-1 rounded-full border bg-card px-1.5 py-0.5 text-xs shadow-xs ${FOCUS} ${w.includes(me) ? 'hub-a-border hub-a-wash' : ''}`}>{e}{w.length > 1 ? <span className="tabular-nums">{w.length}</span> : null}</button>)}</BubbleReactions> : null}
                </Bubble>
                {failed ? <div className="mt-1 flex items-center gap-2 text-xs"><button type="button" data-testid="hub-retry" onClick={() => store.retry(gid, m.id)} className={`rounded-md px-1 py-0.5 font-medium text-foreground underline underline-offset-2 ${FOCUS}`}>{HUB_SEND_FAILED}</button><button type="button" data-testid="hub-discard" aria-label="Discard this message" onClick={() => store.discard(gid, m.id)} className={`rounded-md px-1 py-0.5 text-muted-foreground hover:text-foreground ${FOCUS}`}>Discard</button></div> : null}
              </div>
            </MessageContent>
          </Message>
        </MessageScrollerItem>
      </Fragment>
    )
  }

  const edited = editing ? list.find((x) => x.id === editing) : null
  const toDelete = delAsk ? list.find((x) => x.id === delAsk) : null

  return (
    <div ref={rootRef} data-hub data-wide={wide} data-live={demo ? 'false' : 'true'} className="flex h-full min-h-0 w-full overflow-hidden bg-background text-foreground">
      {/* the list of groups */}
      <aside aria-label="Groups" className={`flex min-h-0 flex-col border-e bg-card ${wide ? 'w-[21rem] shrink-0' : 'w-full'} ${!wide && open ? 'hidden' : ''}`}>
        <div className="flex flex-col gap-3 p-3 lg:p-4">
          <div className="flex items-baseline justify-between"><h2 className="text-xl font-semibold tracking-tight">Groups</h2><span className="text-xs text-muted-foreground">{demo ? 'Sample messages' : 'Office team only'}</span></div>
          <div className="relative"><SearchIcon className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><input value={lq} onChange={(e) => setLq(e.target.value)} placeholder="Search groups" aria-label="Search groups" className="h-10 w-full rounded-full bg-muted ps-9 pe-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" /></div>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {groups.filter((x) => !lq || (x.n + previewOf(lastPersonMsg(S.msgs[x.id] ?? []), me, names)).toLowerCase().includes(lq.toLowerCase())).map((x) => {
            const ml = S.msgs[x.id] ?? []
            const lm = lastPersonMsg(ml); const un = viewing(x.id) ? { n: 0, more: false } : (S.unread[x.id] ?? { n: 0, more: false }); const u = un.n; const on = viewing(x.id) || (x.id === gid && wide); const ty = S.typing[x.id]
            const nameOf = Object.fromEntries(x.m.map((k) => [k, firstOf(k)]))
            return (
              <li key={x.id}><button type="button" data-group={x.id} onClick={() => openGroup(x.id)} aria-current={on} className={`flex min-h-16 w-full items-center gap-3 px-3 py-3 text-start transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset lg:px-4 ${on && wide ? 'bg-accent' : ''}`}>
                <GAvatar g={x} size={48} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2"><span className="flex min-w-0 items-center gap-1.5"><span className="truncate font-semibold">{x.n}</span>{S.muted?.[x.id] ? <BellOffIcon data-testid="hub-muted-icon" aria-label="Alerts are off for this group" role="img" className="size-3.5 shrink-0 text-muted-foreground" /> : null}</span><span className={`shrink-0 text-xs ${u ? 'font-medium hub-a-text' : 'text-muted-foreground'}`}>{lm?.t}</span></span>
                  <span className="mt-0.5 flex items-center justify-between gap-2"><span className={`line-clamp-1 text-sm ${ty ? 'hub-a-text' : 'text-muted-foreground'}`}>{ty ? `${nm(ty)} is typing…` : previewOf(lm, me, nameOf)}</span>{u ? <span data-testid="hub-badge" aria-label={`${u}${un.more ? ' or more' : ''} unread`} className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-foreground px-1.5 text-[11px] font-semibold text-background">{u}{un.more ? '+' : ''}</span> : null}</span>
                </span>
              </button></li>)
          })}
          {!groups.length ? <li data-testid="hub-no-groups" className="p-4 text-sm text-muted-foreground">{S.groupsReady ? 'You are not in a group yet. An owner adds people to groups.' : 'Loading your groups…'}</li> : null}
        </ul>
        <p className="border-t p-3 text-xs text-muted-foreground">No direct messages. Talk in a group, or on the thread of an order or card.</p>
      </aside>

      {/* the thread */}
      {g ? (
        <section aria-label={`${g.n} thread`} style={gv(gid)} className={`flex min-h-0 min-w-0 flex-1 flex-col bg-background ${threadShown ? '' : 'hidden'}`}>
          <header className="flex shrink-0 items-center gap-2.5 border-b bg-card px-2.5 py-2 lg:px-4">
            {!wide ? <Button size="icon" variant="ghost" className="size-10" aria-label="Back to groups" onClick={back}><ArrowLeftIcon /></Button> : null}
            <GAvatar g={g} size={40} />
            <div className="min-w-0 flex-1"><div className="flex min-w-0 items-center gap-1.5"><span className="truncate font-semibold leading-tight">{g.n}</span>{S.muted?.[gid] ? <BellOffIcon data-testid="hub-muted-icon-head" aria-label="Alerts are off for this group" role="img" className="size-3.5 shrink-0 text-muted-foreground" /> : null}</div>
              <div className={`truncate text-xs ${typer ? 'hub-a-text' : 'text-muted-foreground'}`}>{typer ? `${nm(typer)} is typing…` : `${g.m.map(firstOf).join(', ')}${demo ? ` · ${here} here` : ''}`}</div></div>
            <Button size="icon" variant="ghost" className="size-10 sm:size-8" aria-label="Search in this group" onClick={() => { setTs((x) => !x); setTq('') }}><SearchIcon /></Button>
            <Button size="icon" variant="ghost" className="size-10 sm:size-8" aria-label="Group info" onClick={() => setInfo(true)}><PanelRightIcon /></Button>
            <DropdownMenu><DropdownMenuTrigger render={<Button size="icon" variant="ghost" className="size-10 sm:size-8" aria-label="Group menu" data-testid="hub-group-menu" />}><EllipsisVerticalIcon /></DropdownMenuTrigger>
              <DropdownMenuContent align="end"><DropdownMenuItem data-testid="hub-mute-toggle" disabled={readOnly} onClick={() => { void store.setMuted(gid, !S.muted?.[gid]) }}><BellOffIcon />{S.muted?.[gid] ? 'Turn alerts back on' : 'Mute alerts for this group'}</DropdownMenuItem></DropdownMenuContent></DropdownMenu>
          </header>
          {ts ? <div className="flex shrink-0 items-center gap-2 border-b bg-card px-3 py-2"><input autoFocus value={tq} onChange={(e) => setTq(e.target.value)} placeholder={`Search in ${g.n}`} aria-label="Search messages" className="h-9 min-w-0 flex-1 rounded-full bg-muted px-4 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" /><span className="text-xs text-muted-foreground">{tq ? `${rows.length} found` : ''}</span><Button size="sm" variant="ghost" onClick={() => { setTs(false); setTq('') }}>Done</Button></div> : null}
          {!S.online ? <div role="status" data-testid="hub-offline" className="shrink-0 bg-muted px-3 py-1 text-center text-xs text-muted-foreground">You are offline. Messages wait here and send when you are back.</div> : null}
          {note ? <div role="status" className="shrink-0 bg-success-soft px-3 py-1 text-center text-xs text-success-soft-foreground">{note}</div> : null}
          <div className="hub-wall relative min-h-0 flex-1" data-testid="hub-wall">
            {threadShown ? (
              <MessageScrollerProvider key={`${gid}-${wide || open}-${ready && gid in anchors}`}>
                <Scroll apiRef={api} anchor={divider ? `dv-${divider}` : null} />
                <MessageScroller className="h-full">
                  <MessageScrollerViewport data-testid="hub-scroll"><MessageScrollerContent className="mx-auto w-full max-w-4xl gap-0 px-2.5 py-3 lg:px-4">
                    {S.hasMore[gid] && ready ? <div data-testid="hub-older" className="py-2 text-center text-xs text-muted-foreground">Older messages load as you scroll up</div> : null}
                    {!ready ? <div data-testid="hub-loading" className="py-16 text-center text-sm text-muted-foreground">Loading messages…</div>
                      : rows.length ? rows.map(renderMsg) : <div className="py-16 text-center text-sm text-muted-foreground">{tq ? <>No message matches &ldquo;{tq}&rdquo;</> : 'No messages yet. Say hello.'}</div>}
                    {typer ? <MessageScrollerItem className="mt-2.5"><Message className="gap-1.5"><MessageAvatar className="bg-transparent"><Face k={typer} size={30} /></MessageAvatar><Bubble variant="secondary"><BubbleContent className="bg-card! px-3.5 py-3 ring-1 ring-foreground/10" aria-label={`${nm(typer)} is typing`}><span className="flex gap-1">{[0, 1, 2].map((d) => <i key={d} className="hub-dot size-1.5 rounded-full bg-muted-foreground" style={{ animationDelay: `${d * 160}ms` }} />)}</span></BubbleContent></Bubble></Message></MessageScrollerItem> : null}
                  </MessageScrollerContent></MessageScrollerViewport>
                  <MessageScrollerButton data-testid="hub-jump" className="size-10 inset-s-3 translate-x-0 rtl:translate-x-0 sm:size-8" aria-label="Jump to latest message"><ArrowDownGlyph /><span className="sr-only">Jump to latest</span></MessageScrollerButton>
                </MessageScroller>
              </MessageScrollerProvider>
            ) : null}
          </div>
          {/* the composer: never scrolls away, it is the last row of this column */}
          <div data-testid="hub-composer" className="shrink-0 border-t bg-card px-2.5 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] lg:px-4">
            {readOnly ? <p data-testid="hub-readonly" className="mb-2 text-xs text-muted-foreground">Read only for this login.</p> : null}
            {phone ? <p role="status" data-testid="hub-phone-warning" className="mb-2 rounded-lg bg-warning-soft px-3 py-1.5 text-xs text-warning-soft-foreground">{PHONE_WARNING}</p> : null}
            {replyTo ? (() => { const o = list.find((x) => x.id === replyTo); if (!o) return null; return <div className="mb-2 flex items-center gap-2 rounded-lg border-s-4 hub-a-border bg-muted px-3 py-1.5 text-xs"><div className="min-w-0 flex-1"><div className="pname font-semibold" style={{ ['--ph' as string]: hue(o.a) }}>{quoteOf(o)}</div><div className="truncate text-muted-foreground">{previewOf(o, '', names).replace(/^[^:]*: /, '')}</div></div><Button size="icon-xs" variant="ghost" aria-label="Cancel reply" onClick={() => setReplyTo(null)}><XIcon /></Button></div> })() : null}
            {edited ? <div data-testid="hub-editing" className="mb-2 flex items-center gap-2 rounded-lg border-s-4 hub-a-border bg-muted px-3 py-1.5 text-xs"><div className="min-w-0 flex-1"><div className="font-semibold">Editing your message</div><div className="truncate text-muted-foreground">{edited.x}</div></div><Button size="icon-xs" variant="ghost" aria-label="Cancel edit" onClick={() => { setEditing(null); setText('') }}><XIcon /></Button></div> : null}
            {toDelete ? <div data-testid="hub-delete-ask" className="mb-2 flex items-center gap-2 rounded-lg bg-muted px-3 py-1.5 text-xs"><span className="min-w-0 flex-1 truncate">Delete this message for everyone?</span><Button size="sm" variant="outline" onClick={() => { void store.remove(gid, toDelete.id); setDelAsk(null) }}>Delete</Button><Button size="sm" variant="ghost" onClick={() => setDelAsk(null)}>Keep</Button></div> : null}
            {picked.length ? <div data-testid="hub-picked" className="mb-2 flex flex-wrap gap-1.5">{picked.map((f, i) => <span key={i} className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-muted py-0.5 ps-2.5 pe-1 text-xs"><span className="truncate">{f.name}</span><Button size="icon-xs" variant="ghost" aria-label={`Remove ${f.name}`} onClick={() => setPicked((p) => p.filter((_, j) => j !== i))}><XIcon /></Button></span>)}</div> : null}
            {rec !== null ? (
              <div className="flex items-center gap-3 py-1"><Button size="icon" variant="ghost" aria-label="Cancel recording" onClick={() => setRec(null)}><Trash2Icon /></Button><span className="hub-dot size-2.5 rounded-full hub-a-fill" /><span className="text-sm tabular-nums">0:{String(rec).padStart(2, '0')}</span><span className="text-xs text-muted-foreground">Recording</span>
                <Button size="icon" className="ms-auto rounded-full hub-a-solid" aria-label="Send voice note" onClick={() => { const s = Math.max(rec, 1); store.send(gid, { text: '', demo: { voice: { len: `0:${String(s).padStart(2, '0')}`, secs: s, tr: 'Transcript on request.' } } }); atEndRef.current = true; toEnd(); setRec(null) }}><SendIcon /></Button></div>
            ) : (
              <form className="flex items-end gap-1.5" onSubmit={(e) => { e.preventDefault(); submit() }}>
                <input ref={photoRef} type="file" accept="image/*" multiple hidden data-testid="hub-photo-input" onChange={(e) => { pick(e.target.files, 'photo'); e.target.value = '' }} />
                <input ref={fileRef} type="file" multiple hidden data-testid="hub-file-input" onChange={(e) => { pick(e.target.files, 'file'); e.target.value = '' }} />
                <DropdownMenu><DropdownMenuTrigger disabled={readOnly || !!editing} render={<Button type="button" size="icon" variant="ghost" aria-label="Attach" disabled={readOnly || !!editing} className="size-10 shrink-0" />}><PaperclipIcon /></DropdownMenuTrigger>
                  <DropdownMenuContent align="start" side="top">
                    <DropdownMenuItem onClick={() => photoRef.current?.click()}><ImageIcon />Photo</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => fileRef.current?.click()}><FileTextIcon />File</DropdownMenuItem></DropdownMenuContent></DropdownMenu>
                <textarea ref={taRef} value={text} rows={1} disabled={readOnly} maxLength={HUB_TEXT_MAX} placeholder={`Message ${g.n}`} aria-label={`Message ${g.n}`} enterKeyHint="send"
                  onChange={(e) => { setText(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px` }}
                  onKeyDown={(e) => { const k = composerKey(e.key, e.shiftKey, text); if (k === 'send') { e.preventDefault(); submit() } else if (e.key === 'Enter' && !e.shiftKey && picked.length) { e.preventDefault(); submit() } }}
                  className="max-h-[120px] min-h-10 min-w-0 flex-1 resize-none rounded-3xl bg-muted px-4 py-2.5 text-base leading-5 outline-none placeholder:text-muted-foreground disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-ring sm:text-sm" />
                {text.trim() || picked.length ? <Button type="submit" size="icon" className="size-10 shrink-0 rounded-full hub-a-solid" aria-label={editing ? 'Save edit' : 'Send'}><SendIcon /></Button>
                  : demo ? <Button type="button" size="icon" variant="ghost" className="size-10 shrink-0" aria-label="Record a voice note" disabled={readOnly} onClick={() => setRec(0)}><MicIcon /></Button> : null}
              </form>)}
          </div>
        </section>
      ) : <section className={`flex min-h-0 min-w-0 flex-1 items-center justify-center bg-background p-6 text-sm text-muted-foreground ${wide ? '' : 'hidden'}`}>{S.groupsReady ? 'Pick a group to start.' : ''}</section>}

      {g ? <Sheet open={info} onOpenChange={setInfo}><SheetContent side="right" className="w-80 p-0"><SheetHeader className="sr-only"><SheetTitle>{g.n}</SheetTitle><SheetDescription>Group info</SheetDescription></SheetHeader><Info g={g} demo={demo} /></SheetContent></Sheet> : null}
    </div>
  )
}

function ArrowDownGlyph() {
  return <svg aria-hidden viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14" /><path d="m19 12-7 7-7-7" /></svg>
}
