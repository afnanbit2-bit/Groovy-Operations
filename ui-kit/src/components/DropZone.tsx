import { useEffect, useRef, useState } from 'react'
import { Camera, CircleAlert, FileText, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { accepts, distance, fileSize } from '@/lib/files'
import { useCoarsePointer, useReducedMotion } from '@/lib/use-reduced-motion'
import { cn } from '@/lib/utils'

const NEAR_PX = 180, PULL_PX = 10, SPRING = { stiffness: 280, damping: 24, mass: 0.65 }
const TEXT = { idle: 'Drop a file here', near: 'Bring it closer', over: 'Let go to add it', choose: 'Choose file', photo: 'Take photo', replace: 'Replace', remove: 'Remove', type: 'This kind of file is not accepted', size: 'Too big. The limit is', one: 'One file only' }
type Phase = 'idle' | 'near' | 'over'
const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')

/** File picker with a drop area on a desk. On a phone or tablet only the buttons show. The picked files are handed up; uploading them is the screen's job.
 *  `accept` is checked on dropped files too. A refused file changes nothing that was already chosen. */
export function DropZone({ accept, maxSize, multiple, onFilesChange, text = TEXT, disabled, className }: {
  accept?: string; maxSize?: number; multiple?: boolean; onFilesChange: (files: File[]) => void; text?: typeof TEXT; disabled?: boolean; className?: string
}) {
  const coarse = useCoarsePointer(), reduced = useReducedMotion()
  const [files, setFiles] = useState<File[]>([])
  const [problem, setError] = useState('')
  const [phase, setPhase] = useState<Phase>('idle')
  const zone = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null), camera = useRef<HTMLInputElement>(null), choose = useRef<HTMLButtonElement>(null)
  const error = phase === 'idle' ? problem : ''   // a new file on its way: the old complaint is over
  const photos = !accept || /image\//.test(accept)

  const take = (list: File[]) => {
    if (!list.length || disabled) return
    const bad = !multiple && list.length > 1 ? text.one : list.some(f => !accepts(f, accept)) ? text.type : maxSize && list.some(f => f.size > maxSize) ? `${text.size} ${fileSize(maxSize)}` : ''
    setError(bad)
    if (bad) return
    setFiles(list); onFilesChange(list)
  }
  const latest = useRef(take)
  useEffect(() => { latest.current = take })

  // The drag is followed on the whole page: the area answers before the file is over it, and a file let go beside it never replaces the page.
  useEffect(() => {
    const el = zone.current
    if (coarse || disabled || !el) return
    const pos = { x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0, s: 1, vs: 0, ts: 1 }
    let raf = 0, last = 0, now: Phase = 'idle'
    const step = (t: number) => {
      const dt = Math.min(0.032, (t - last) / 1000 || 0.016); last = t
      const pull = (x: number, v: number, to: number) => { const a = (SPRING.stiffness * (to - x) - SPRING.damping * v) / SPRING.mass; const nv = v + a * dt; return [x + nv * dt, nv] }
      ;[pos.x, pos.vx] = pull(pos.x, pos.vx, pos.tx); [pos.y, pos.vy] = pull(pos.y, pos.vy, pos.ty); [pos.s, pos.vs] = pull(pos.s, pos.vs, pos.ts)
      const still = Math.abs(pos.tx - pos.x) + Math.abs(pos.ty - pos.y) < 0.05 && Math.abs(pos.ts - pos.s) < 0.0005 && Math.abs(pos.vx) + Math.abs(pos.vy) < 0.5
      el.style.transform = still && pos.ts === 1 ? '' : `translate(${pos.x.toFixed(2)}px, ${pos.y.toFixed(2)}px) scale(${pos.s.toFixed(4)})`
      raf = still ? 0 : requestAnimationFrame(step)
    }
    const go = (p: Phase, x = 0, y = 0) => {
      if (p !== now) { now = p; setPhase(p) }
      if (reduced) return
      const r = el.getBoundingClientRect(), dx = x - (r.left + r.width / 2), dy = y - (r.top + r.height / 2), len = Math.hypot(dx, dy) || 1, k = p === 'idle' ? 0 : Math.min(PULL_PX, len / 8)
      pos.tx = (dx / len) * k; pos.ty = (dy / len) * k; pos.ts = p === 'over' ? 1.02 : p === 'near' ? 1.01 : 1
      el.style.setProperty('--gx', x - r.left + 'px'); el.style.setProperty('--gy', y - r.top + 'px')
      if (!raf) { last = performance.now(); raf = requestAnimationFrame(step) }
    }
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      const d = distance(e.clientX, e.clientY, el.getBoundingClientRect())
      e.dataTransfer!.dropEffect = d === 0 ? 'copy' : 'none'
      go(d === 0 ? 'over' : d <= NEAR_PX ? 'near' : 'idle', e.clientX, e.clientY)
    }
    const leave = (e: DragEvent) => { if (!e.relatedTarget) go('idle') }   // the file left the window
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      const hit = distance(e.clientX, e.clientY, el.getBoundingClientRect()) === 0
      go('idle')
      if (hit) latest.current(Array.from(e.dataTransfer!.files))
    }
    const end = () => go('idle')
    document.addEventListener('dragover', over); document.addEventListener('dragleave', leave); document.addEventListener('drop', drop); document.addEventListener('dragend', end)
    return () => { cancelAnimationFrame(raf); el.style.transform = ''; document.removeEventListener('dragover', over); document.removeEventListener('dragleave', leave); document.removeEventListener('drop', drop); document.removeEventListener('dragend', end) }
  }, [coarse, reduced, disabled])

  const picked = (el: HTMLInputElement) => { const l = Array.from(el.files || []); el.value = ''; take(l) }   // cleared, so the same file can be picked again
  const btn = 'h-[40px] pointer-coarse:h-[48px]'
  return (
    <div data-slot="drop-zone" data-state={error ? 'error' : phase !== 'idle' ? phase : files.length ? 'selected' : 'idle'} className={cn('flex flex-col gap-2', className)}>
      <input ref={input} type="file" tabIndex={-1} aria-hidden className="hidden" accept={accept} multiple={multiple} onChange={e => picked(e.currentTarget)} />
      <input ref={camera} type="file" tabIndex={-1} aria-hidden className="hidden" accept="image/*" capture="environment" onChange={e => picked(e.currentTarget)} />
      <div ref={zone} className={cn('relative flex flex-wrap items-center gap-3', !coarse && 'min-h-24 justify-center overflow-hidden rounded-xl border border-dashed border-input bg-card p-4 will-change-transform', !coarse && phase === 'over' && 'border-solid border-foreground bg-muted', !coarse && error && 'border-destructive')}>
        {!coarse && !reduced && phase !== 'idle' ? <span aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(180px_circle_at_var(--gx)_var(--gy),color-mix(in_oklch,var(--foreground)_14%,transparent),transparent)]" /> : null}
        {files.length && phase === 'idle' ? (
          <ul className="relative min-w-0 flex-1">{files.map(f => (
            <li key={f.name + f.size} className="flex items-center gap-2 text-sm"><FileText aria-hidden className="size-5 shrink-0 text-muted-foreground" /><span className="min-w-0"><span className="block font-medium [overflow-wrap:anywhere]">{f.name}</span><span className="text-muted-foreground">{fileSize(f.size)}</span></span></li>))}</ul>
        ) : !coarse ? <span className="relative flex items-center gap-2 text-sm text-muted-foreground"><Upload aria-hidden className="size-5" />{text[phase]}</span> : null}
        <div className={cn('relative flex flex-wrap gap-2', coarse && 'w-full')}>
          {coarse && photos && !files.length ? <Button type="button" className={cn(btn, 'flex-1')} disabled={disabled} onClick={() => camera.current?.click()}><Camera aria-hidden />{text.photo}</Button> : null}
          <Button ref={choose} type="button" variant="outline" className={cn(btn, coarse && 'flex-1')} disabled={disabled} data-act="choose" onClick={() => input.current?.click()}>{files.length ? text.replace : text.choose}</Button>
          {files.length ? <Button type="button" variant="ghost" className={btn} disabled={disabled} data-act="remove" onClick={() => { setFiles([]); setError(''); onFilesChange([]); choose.current?.focus() }}>{text.remove}</Button> : null}
        </div>
      </div>
      <p aria-live="polite" data-slot="drop-error" className={cn('flex items-center gap-1.5 text-sm font-medium text-destructive-soft-foreground', !error && 'sr-only')}>{error ? <><CircleAlert aria-hidden className="size-4 shrink-0" />{error}</> : null}</p>
    </div>
  )
}
