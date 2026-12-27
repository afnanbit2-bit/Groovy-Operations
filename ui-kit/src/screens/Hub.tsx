import { useCallback, useEffect, useRef, useState } from 'react'
import Groups from './hub/Groups'
import Today from './hub/Today'
import './hub/hub.css'

// Hub (phase 0, view only, made-up data): the office team's home. It opens on Today; Groups is the team chat. Cards and Objectives come in later phases.
// This file is only the frame: a quiet switch at the top, the toast line and the confetti. The frame is exactly as tall as the host (h-full); only the
// content area under the switch scrolls (Today scrolls inside it, Groups scrolls its own message list), never the page.
// readOnly (the QA login, see js/hub.js hubReadOnly): Groups disables the composer, reactions, forward and card actions and says so in one line.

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

export default function Hub({ me = 'afnan', demoReplies = true, readOnly = false, onThread }: { me?: string; demoReplies?: boolean; readOnly?: boolean; onThread?: (open: boolean) => void }) {
  const [view, setView] = useState<View>('today')
  const [phoneThread, setPhoneThread] = useState(false)   // a phone thread covers the screen: the switch steps aside, like the old bottom bar does
  const [toast, setToast] = useState('')
  const [burst, setBurst] = useState(0)
  const timer = useRef<number>(0)
  const say = useCallback((msg: string) => { setToast(msg); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setToast(''), 2800) }, [])
  const celebrate = useCallback(() => { if (!reduced()) { setBurst((b) => b + 1) } }, [])
  useEffect(() => { if (!burst) return; const t = window.setTimeout(() => setBurst(0), 1700); return () => clearTimeout(t) }, [burst])
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const thread = useCallback((open: boolean) => { setPhoneThread(open); onThread?.(open) }, [onThread])

  return (
    <div data-hub-shell data-view={view} className="relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-background text-foreground">
      {!(view === 'groups' && phoneThread) ? (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b bg-card px-3 py-1.5 lg:px-4">
          <div role="tablist" aria-label="Hub view" className="inline-flex rounded-full bg-muted p-0.5">
            {TABS.map((t) => (
              <button key={t.v} type="button" role="tab" id={`hub-tab-${t.v}`} data-testid={`hub-tab-${t.v}`} aria-selected={view === t.v} onClick={() => setView(t.v)}
                className={`min-h-9 rounded-full px-4 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${view === t.v ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'}`}>{t.n}</button>))}
          </div>
          <span className="text-xs text-muted-foreground max-sm:hidden">Office team only</span>
        </div>) : null}
      <div role="tabpanel" aria-labelledby={`hub-tab-${view}`} data-testid="hub-content" className="relative min-h-0 flex-1">
        {view === 'today' ? <Today me={me} say={say} celebrate={celebrate} /> : <Groups me={me} demoReplies={demoReplies} readOnly={readOnly} onThread={thread} />}
      </div>
      {toast ? <div role="status" data-testid="hub-toast" className="pointer-events-none absolute inset-x-0 bottom-4 z-50 flex justify-center px-3"><span className="rounded-full bg-foreground px-4 py-2 text-sm text-background shadow-lg">{toast}</span></div> : null}
      {burst ? <Confetti run={burst} /> : null}
    </div>
  )
}
