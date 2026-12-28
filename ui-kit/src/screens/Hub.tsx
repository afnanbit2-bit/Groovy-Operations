import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createHubStore } from '@/logic/hub-data.js'
import Groups from '@/hubui/Groups'
import { makeDemo } from '@/hubui/demo'
import { REPLIES } from '@/hubui/data'
import Today from '@/hubui/Today'
import AlertsBar, { type Alerts } from '@/hubui/Alerts'
import type { OrdersSource } from '@/hubui/orders-types'
import type { Resolve } from '@/hubui/Media'
import '@/hubui/hub.css'

// Hub (phase 1): the office team's home. It opens on Today; Groups is the team chat. Cards and Objectives come in later phases.
// This file is only the frame: a quiet switch at the top, the toast line and the confetti. The frame is exactly as tall as the host (h-full); only the
// content area under the switch scrolls (Today scrolls inside it, Groups scrolls its own message list), never the page.
// readOnly (the QA login, see js/hub.js hubReadOnly): Groups disables the composer, reactions, forward and card actions and says so in one line.
// The ONE data store lives here, not in Groups: Groups stays mounted (hidden) on the Today tab, so the open group, the draft, the scroll position and the live
// subscriptions survive a switch, and the unread total shows as a small badge on the Groups tab. backend = js/hub-data.js (emulator only in this phase);
// without one the screen runs the made-up sample conversation through the same store. uploadFile = the one upload door (a fake one in the tests).

type View = 'today' | 'groups'
const TABS: { v: View; n: string }[] = [{ v: 'today', n: 'Today' }, { v: 'groups', n: 'Groups' }]
const reduced = () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches

function Confetti({ run }: { run: number }) {
  const n = 18
  return (
    <div aria-hidden data-testid="hub-confetti" className="pointer-events-none absolute inset-x-0 bottom-0 z-40 h-0">
      {Array.from({ length: n }, (_, i) => (
        <i key={`${run}-${i}`} className="hub-confetti" style={{ left: `${(i / n) * 100 + ((i * 37) % 7) - 3}%`, ['--dx' as string]: `${((i * 53) % 120) - 60}px`, ['--dy' as string]: `${-(180 + ((i * 41) % 260))}px`, ['--r' as string]: `${(i * 97) % 360}deg`, animationDelay: `${(i % 6) * 30}ms`, background: i % 3 === 2 ? 'var(--foreground)' : 'var(--hub-accent)', width: 6, height: 6, borderRadius: 99 }} />
      ))}
    </div>
  )
}

type Backend = Parameters<typeof createHubStore>[0]['backend']
type Upload = (file: File, ctx?: { gid: string }) => Promise<{ url: string; name: string; size: number; type: string }>
const sampleUpload: Upload = async (f) => ({ url: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="120"><rect width="160" height="120" fill="#cfd4dc"/></svg>')}`, name: f.name, size: f.size, type: f.type })

export default function Hub({ me = 'afnan', role, orders, demoReplies = true, readOnly = false, backend, uploadFile, onThread, resolveMedia, alerts }: { role?: string; orders?: OrdersSource | null; resolveMedia?: Resolve; alerts?: Alerts | null; me?: string; demoReplies?: boolean; readOnly?: boolean; backend?: Backend | null; uploadFile?: Upload | null; onThread?: (open: boolean) => void }) {
  const [view, setView] = useState<View>('today')
  const [phoneThread, setPhoneThread] = useState(false)   // a phone thread covers the screen: the switch steps aside, like the old bottom bar does
  const [toast, setToast] = useState('')
  const [burst, setBurst] = useState(0)
  const timer = useRef<number>(0)
  const say = useCallback((msg: string) => { setToast(msg); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setToast(''), 2800) }, [])
  const celebrate = useCallback(() => { if (!reduced()) { setBurst((b) => b + 1) } }, [])
  useEffect(() => { if (!burst) return; const t = window.setTimeout(() => setBurst(0), 1700); return () => clearTimeout(t) }, [burst])
  useEffect(() => () => window.clearTimeout(timer.current), [])
  useEffect(() => { const on = () => setView('groups'); window.addEventListener('hub-open-group', on); if ((window as unknown as { __hubFocusGid?: string }).__hubFocusGid) setView('groups'); return () => window.removeEventListener('hub-open-group', on) }, [])
  const thread = useCallback((open: boolean) => { setPhoneThread(open); onThread?.(open) }, [onThread])

  // the store: live (a backend was handed in) or the sample conversation. One per person; it is stopped when the page goes.
  const timers = useRef<number[]>([])
  const made = useMemo(() => {
    if (backend) return { store: createHubStore({ backend, me, readOnly, uploadFile: uploadFile ?? undefined }), demo: false }
    const d = makeDemo(me)
    const holder: { s?: ReturnType<typeof createHubStore> } = {}
    // the sample's pretend replies (phase 0): a typing line, then one short reply from another member
    const onSend = (gid: string) => {
      if (!demoReplies) return
      const pool = (REPLIES[gid] ?? []).filter(([k]) => k !== me); if (!pool.length) return
      const [who, line] = pool[Math.floor(Math.random() * pool.length)]
      timers.current.push(window.setTimeout(() => holder.s?.demoTyping(gid, who), 1500))
      timers.current.push(window.setTimeout(() => { holder.s?.demoTyping(gid, null); void d.hub.backendFor(who).send(gid, `r${Date.now()}`, { author: who, text: line, kind: 'text', attachments: [] }) }, 3500))
    }
    holder.s = createHubStore({ backend: d.backend, me, readOnly, uploadFile: sampleUpload, onSend })
    timers.current.push(window.setTimeout(() => holder.s?.demoTyping('ops', 'haris'), 0), window.setTimeout(() => holder.s?.demoTyping('ops', null), 9000))
    return { store: holder.s, demo: true }
  }, [backend, me, readOnly, uploadFile, demoReplies])
  const store = made.store
  useEffect(() => { store.start(); return () => { store.stop(); timers.current.forEach(clearTimeout); timers.current = [] } }, [store])
  const S = useSyncExternalStore(store.subscribe, store.getState)
  const unread = S.totalUnread

  return (
    <div data-hub-shell data-view={view} className="relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-background text-foreground">
      {!(view === 'groups' && phoneThread) ? (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b bg-card px-3 py-1.5 lg:px-4">
          <div role="tablist" aria-label="Hub view" className="inline-flex rounded-full bg-muted p-0.5">
            {TABS.map((t) => (
              <button key={t.v} type="button" role="tab" id={`hub-tab-${t.v}`} data-testid={`hub-tab-${t.v}`} aria-selected={view === t.v} onClick={() => setView(t.v)}
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-4 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${view === t.v ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'}`}>{t.n}{t.v === 'groups' && view === 'today' && unread > 0 ? <span data-testid="hub-tab-badge" aria-label={`${unread} unread`} className="grid h-4 min-w-4 place-items-center rounded-full bg-foreground px-1 text-[10px] font-semibold text-background">{unread}</span> : null}</button>))}
          </div>
          <span className="text-xs text-muted-foreground max-sm:hidden">Office team only</span>
        </div>) : null}
      {alerts && !(view === 'groups' && phoneThread) ? <AlertsBar alerts={alerts} /> : null}
      <div role="tabpanel" aria-labelledby={`hub-tab-${view}`} data-testid="hub-content" className="relative min-h-0 flex-1">
        {/* both layers stay mounted: the hidden one keeps its size (so its scroll position and its width are kept) but cannot be seen, focused or clicked */}
        <div data-testid="hub-layer-today" aria-hidden={view !== 'today'} inert={view !== 'today'} className={`absolute inset-0 ${view === 'today' ? '' : 'pointer-events-none invisible'}`}><Today me={me} role={role} readOnly={readOnly} orders={orders} say={say} celebrate={celebrate} /></div>
        <div data-testid="hub-layer-groups" aria-hidden={view !== 'groups'} inert={view !== 'groups'} className={`absolute inset-0 ${view === 'groups' ? '' : 'pointer-events-none invisible'}`}><Groups store={store} me={me} readOnly={readOnly} demo={made.demo} active={view === 'groups'} onThread={thread} resolveMedia={resolveMedia} /></div>
      </div>
      {toast ? <div role="status" data-testid="hub-toast" className="pointer-events-none absolute inset-x-0 bottom-4 z-50 flex justify-center px-3"><span className="rounded-full bg-foreground px-4 py-2 text-sm text-background shadow-lg">{toast}</span></div> : null}
      {burst ? <Confetti run={burst} /> : null}
    </div>
  )
}
