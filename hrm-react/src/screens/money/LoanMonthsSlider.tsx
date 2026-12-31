// Months picker for New Loan (components/LoanMonthsSlider.vue): a snap slider of whole months (1 to 12). Green = months the grade limits allow, hatched red = blocked. A blocked stop stays
// selectable and shows red; the plan's own message and the disabled Approve button do the refusing. `months` stays the stored text: '' = untouched = the fewest the limits allow.
// The range maths is the portal's logic/loanMonths.ts. Touch guard as in Vue: a vertical swipe that starts on the track must not change the month (a money risk).
import { useRef } from 'react'
import { pkr } from '@hrm/logic/payslip'
import { LM_TRACK_MAX, loanMonthsText, loanMonthsView } from '@hrm/logic/loanMonths'
import { Button } from '@kit/components/ui/button'
import { Field } from '~/ui/Field'
import { cn } from '@kit/lib/utils'

export type MonthsPlan = { months: number | null; installment: number | null; minMonths: number | null; suggestedMonths: number | null; limits?: { ok?: boolean; maxMonths?: number } } | null
const LM_SLOP = 8
const LM_THUMB_HALF = 14

export function LoanMonthsSlider({ months, plan, onChange }: { months: string; plan: MonthsPlan; onChange: (v: string) => void }) {
  const v = loanMonthsView(months, plan)
  const text = loanMonthsText(v.value, plan?.installment ?? null, pkr)
  const spoken = text.replace('PKR ', '').replace(' a month', ' rupees a month') + (v.blocked ? ', blocked by the grade limits' : '')
  const set = (n: number) => onChange(String(Math.min(LM_TRACK_MAX, Math.max(1, n))))
  const range = useRef<HTMLInputElement>(null)
  const touch = useRef<{ id: number; x: number; y: number; mode: 'pending' | 'drag' | 'scroll' } | null>(null)
  const fromX = (x: number) => {
    const r = range.current!.getBoundingClientRect()
    const f = Math.min(1, Math.max(0, (x - r.left - LM_THUMB_HALF) / Math.max(1, r.width - 2 * LM_THUMB_HALF)))
    return Math.round(f * (LM_TRACK_MAX - 1)) + 1
  }
  const restore = () => { if (range.current) range.current.value = String(v.value) }
  const onInput = (e: React.FormEvent<HTMLInputElement>) => { if (touch.current) return restore(); set(Number(e.currentTarget.value)) }
  const onDown = (e: React.PointerEvent) => { if (e.pointerType !== 'touch') return; touch.current = { id: e.pointerId, x: e.clientX, y: e.clientY, mode: 'pending' }; restore() }
  const onMove = (e: React.PointerEvent) => {
    const t = touch.current
    if (!t || e.pointerId !== t.id || t.mode === 'scroll') return
    if (t.mode === 'pending') {
      const dx = Math.abs(e.clientX - t.x), dy = Math.abs(e.clientY - t.y)
      if (Math.max(dx, dy) < LM_SLOP) return restore()
      if (dy > dx) { t.mode = 'scroll'; return restore() }
      t.mode = 'drag'
    }
    set(fromX(e.clientX))
  }
  const onUp = (e: React.PointerEvent) => {
    const t = touch.current
    if (!t || e.pointerId !== t.id) return
    touch.current = null
    if (t.mode === 'pending') set(fromX(e.clientX))
    else if (t.mode === 'scroll') restore()
  }
  const onCancel = (e: React.PointerEvent) => { const t = touch.current; if (!t || e.pointerId !== t.id) return; touch.current = null; restore() }
  const hint = !v.allowed ? 'No month count fits these limits. Lower the amount.' : v.lo === v.hi ? `Only ${v.lo} months is allowed.` : `Allowed: ${v.lo} to ${v.hi} months (hatched = blocked by grade limits). Fewest allowed: ${v.lo}.`
  const ticks = Array.from({ length: LM_TRACK_MAX }, (_, i) => i + 1)
  return (
    <Field id="nl-mo" label="Months to repay" className="sm:col-span-2" >
      <div data-testid="loan-months" className="flex flex-col gap-1">
        <div className={cn('text-sm text-muted-foreground', v.blocked && 'text-destructive')} data-testid="loan-months-readout" aria-live="polite"><b className={cn('text-xl font-semibold text-foreground', v.blocked && 'text-destructive')}>{v.value}</b> {v.value === 1 ? 'month' : 'months'}{plan?.installment != null ? `, ${pkr(plan.installment)} a month` : ''}</div>
        <div className="relative pt-3.5">
          <div className="pointer-events-none absolute top-7 right-3.5 left-3.5 flex h-2 overflow-hidden rounded" aria-hidden="true">
            <i style={{ width: v.pct.blockedLow + '%' }} data-zone="blocked-low" className="block h-full bg-[repeating-linear-gradient(45deg,color-mix(in_srgb,var(--destructive)_40%,var(--muted))_0_4px,color-mix(in_srgb,var(--destructive)_16%,var(--muted))_4px_8px)]" />
            <i style={{ width: v.pct.ok + '%' }} data-zone="allowed" className="block h-full bg-[color-mix(in_srgb,var(--success)_50%,var(--muted))]" />
            <i style={{ width: v.pct.blockedHigh + '%' }} data-zone="blocked-high" className="block h-full bg-[repeating-linear-gradient(45deg,color-mix(in_srgb,var(--destructive)_40%,var(--muted))_0_4px,color-mix(in_srgb,var(--destructive)_16%,var(--muted))_4px_8px)]" />
          </div>
          <input id="nl-mo" ref={range} type="range" min={1} max={LM_TRACK_MAX} step={1} value={v.value} aria-valuetext={spoken} data-testid="loan-months-range" className="lms-range relative m-0 h-9 w-full cursor-pointer appearance-none bg-transparent [touch-action:pan-y]" onInput={onInput} onChange={() => {}} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancel} onTouchEnd={(e) => { if (e.cancelable) e.preventDefault() }} />
        </div>
        <div className="flex justify-between px-[11px] text-[11px] text-muted-foreground" aria-hidden="true">{ticks.map((t) => <span key={t} className={cn(!v.allowed || t < v.lo || t > v.hi ? 'text-destructive opacity-80' : '')}>{t}</span>)}</div>
        <div className="mt-1 text-xs text-muted-foreground" data-testid="loan-months-hint">{hint}</div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button variant="outline" data-testid="loan-months-fewest" disabled={!v.allowed || v.fewest == null} onClick={() => onChange('')}>Use fewest{v.fewest != null ? ` (${v.fewest})` : ''}</Button>
          <Button variant="outline" size="icon-lg" className="size-11 text-xl" aria-label="One month less" data-testid="loan-months-minus" disabled={v.value <= 1} onClick={() => set(v.value - 1)}>-</Button>
          <Button variant="outline" size="icon-lg" className="size-11 text-xl" aria-label="One month more" data-testid="loan-months-plus" disabled={v.value >= LM_TRACK_MAX} onClick={() => set(v.value + 1)}>+</Button>
        </div>
      </div>
    </Field>
  )
}
