// Org chart (components/OrgChart.vue): fills its container, pan and zoom, layout from d3-hierarchy done in logic/orgchart.ts. Custom component: HTML cards over an SVG of lines,
// pan by dragging, zoom with the wheel or the + and - buttons (no pan/zoom library). A tap (not a drag) on a card opens that person's public profile.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Minus, Plus } from 'lucide-react'
import { NODE_H, NODE_W, linkPath, type OrgLayout } from '@hrm/logic/orgchart'
import { cn } from '@kit/lib/utils'
import { GradeBadge, PAvatar } from '~/ui/people'

const PAD = 30
const MIN = 0.3, MAX = 2.5
interface T { x: number; y: number; k: number }

export function OrgChart({ layout, meId, onOpen }: { layout: OrgLayout; meId: string[]; onOpen?: (id: string) => void }) {
  const navigate = useNavigate()
  const vp = useRef<HTMLDivElement>(null)
  const [t, setT] = useState<T>({ x: 0, y: 0, k: 1 })
  const tRef = useRef(t); tRef.current = t
  const drag = useRef<{ x: number; y: number; ox: number; oy: number; moved: boolean; id: number } | null>(null)
  const pinch = useRef<{ d: number; k: number } | null>(null)
  const pts = useRef(new Map<number, { x: number; y: number }>())
  const cw = layout.width + PAD * 2, ch = layout.height + PAD * 2
  const isMe = (id: string, emp: string, user: string) => meId.some((m) => m && (m === id || m === emp || m === user))
  const open = (id: string) => (onOpen ? onOpen(id) : navigate('/public-profile/' + encodeURIComponent(id)))

  const fit = useCallback(() => {
    const el = vp.current
    if (!el) return
    const W = el.clientWidth || 800, H = el.clientHeight || 500
    const k = Math.max(0.5, Math.min(1.35, Math.min((W - 32) / cw, (H - 32) / ch)))
    setT({ k, x: W / 2 - (cw / 2) * k, y: H / 2 - (ch / 2) * k })
  }, [cw, ch])
  useLayoutEffect(() => { fit() }, [fit])
  const zoomAt = useCallback((cx: number, cy: number, f: number) => {
    setT((o) => { const k = Math.max(MIN, Math.min(MAX, o.k * f)); const r = k / o.k; return { k, x: cx - (cx - o.x) * r, y: cy - (cy - o.y) * r } })
  }, [])
  const zoomBtn = (f: number) => { const el = vp.current; if (el) zoomAt(el.clientWidth / 2, el.clientHeight / 2, f) }
  useEffect(() => {
    const el = vp.current
    if (!el) return
    const onWheel = (e: WheelEvent) => { e.preventDefault(); const r = el.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? 1.1 : 1 / 1.1) }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [zoomAt])

  function onDown(e: React.PointerEvent) {
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pts.current.size === 2) { const [a, b] = [...pts.current.values()]; pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), k: tRef.current.k }; drag.current = null; return }
    drag.current = { x: e.clientX, y: e.clientY, ox: tRef.current.x, oy: tRef.current.y, moved: false, id: e.pointerId }
  }
  function onMove(e: React.PointerEvent) {
    if (pts.current.has(e.pointerId)) pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pinch.current && pts.current.size === 2) {
      const [a, b] = [...pts.current.values()]
      const r = vp.current!.getBoundingClientRect()
      const want = pinch.current.k * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.d)
      zoomAt((a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top, want / tRef.current.k)
      return
    }
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const dx = e.clientX - d.x, dy = e.clientY - d.y
    if (!d.moved && Math.abs(dx) + Math.abs(dy) > 6) { d.moved = true; try { vp.current?.setPointerCapture(e.pointerId) } catch { /* not capturable */ } }
    if (d.moved) setT((o) => ({ ...o, x: d.ox + dx, y: d.oy + dy }))
  }
  function onUp(e: React.PointerEvent) { pts.current.delete(e.pointerId); if (pts.current.size < 2) pinch.current = null; if (drag.current?.id === e.pointerId) setTimeout(() => { drag.current = null }, 0) }
  // A drag ends in a click on whatever is under the pointer; only a real tap opens the profile.
  const onClickNode = (id: string) => { if (drag.current?.moved) return; open(id) }

  return (
    <div ref={vp} aria-label="Org chart" data-testid="orgchart" className="relative h-full min-h-[420px] w-full touch-none overflow-hidden rounded-lg border bg-muted/30" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <div data-testid="orgcanvas" className="absolute left-0 top-0 origin-top-left" style={{ width: cw, height: ch, transform: `translate(${t.x}px, ${t.y}px) scale(${t.k})` }}>
        <svg className="absolute inset-0 text-border" width={cw} height={ch} viewBox={`0 0 ${cw} ${ch}`} aria-hidden="true">
          <g transform={`translate(${PAD} ${PAD})`} fill="none" stroke="currentColor" strokeWidth="1.5">{layout.links.map((l) => <path key={l.from + l.to} d={linkPath(l)} />)}</g>
        </svg>
        {layout.nodes.map((n) => (
          <div key={n.person.id} role="link" tabIndex={0} data-p={n.person.id} aria-label={`${n.person.name}, ${n.person.title}. Open public profile`}
            className={cn('absolute flex cursor-pointer items-center gap-2 rounded-lg border bg-card px-2 text-card-foreground shadow-xs hover:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none', isMe(n.person.id, n.person.empId, n.person.username) && 'border-primary ring-2 ring-primary/40')}
            style={{ left: n.x + PAD, top: n.y + PAD, width: NODE_W, height: NODE_H }}
            onClick={() => onClickNode(n.person.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(n.person.id) } }}>
            <PAvatar name={n.person.name} size={30} photo={n.person.photoUrl} />
            <span className="flex min-w-0 flex-1 flex-col leading-tight"><b className="truncate text-xs">{n.person.name}</b><small className="truncate text-[11px] text-muted-foreground">{n.person.title}</small></span>
            <GradeBadge grade={n.person.grade} size={24} />
          </div>
        ))}
      </div>
      <div role="group" aria-label="Zoom" className="absolute bottom-3 right-3 flex flex-col overflow-hidden rounded-lg border bg-card shadow-sm" onPointerDown={(e) => e.stopPropagation()}>
        <button type="button" aria-label="Zoom in" className="inline-flex size-9 items-center justify-center hover:bg-muted" onClick={() => zoomBtn(1.25)}><Plus className="size-4" /></button>
        <button type="button" aria-label="Zoom out" className="inline-flex size-9 items-center justify-center border-t hover:bg-muted" onClick={() => zoomBtn(0.8)}><Minus className="size-4" /></button>
        <button type="button" aria-label="Fit to screen" className="inline-flex h-9 items-center justify-center border-t px-2 text-xs hover:bg-muted" onClick={fit}>Fit</button>
      </div>
    </div>
  )
}
