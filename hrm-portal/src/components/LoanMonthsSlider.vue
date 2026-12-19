<script setup lang="ts">
// Months picker for New Loan: a snap slider of whole months (1 to 12). Green = the months the grade limits allow, hatched red = blocked
// (below the fewest, above the grade's longest). A blocked stop stays selectable and shows red; the plan's own message and the disabled
// Approve button do the refusing. `months` stays the stored text: '' = untouched = the fewest the limits allow (ppolLoanPlan decides).
import { computed, ref } from 'vue'
import { pkr } from '@/logic/payslip'
import { LM_TRACK_MAX, loanMonthsView, loanMonthsText } from '@/logic/loanMonths'

const props = defineProps<{ months: string; plan: { months: number | null; installment: number | null; minMonths: number | null; suggestedMonths: number | null; limits?: { ok?: boolean; maxMonths?: number } } | null }>()
const emit = defineEmits<{ 'update:months': [v: string] }>()

const v = computed(() => loanMonthsView(props.months, props.plan))
const text = computed(() => loanMonthsText(v.value.value, props.plan?.installment ?? null, pkr))
const spoken = computed(() => text.value.replace('PKR ', '') .replace(' a month', ' rupees a month') + (v.value.blocked ? ', blocked by the grade limits' : ''))
const ticks = Array.from({ length: LM_TRACK_MAX }, (_, i) => i + 1)
const set = (n: number) => emit('update:months', String(Math.min(LM_TRACK_MAX, Math.max(1, n))))
const range$ = ref<HTMLInputElement | null>(null)
// Touch guard. A native range input applies its value on touch-down, so a vertical swipe that starts on the track would change the month
// (a money risk). While a touch is down, the native `input` event is ignored and the shown value restored; our own pointer tracking decides:
// moved 8px+ vertically = page scroll, nothing changes; moved 8px+ horizontally = a drag, the value follows the finger; barely moved = a tap, selects on release.
// Mouse, pen and keyboard keep the native behaviour untouched.
const LM_SLOP = 8
const LM_THUMB_HALF = 14
let touch: { id: number; x: number; y: number; mode: 'pending' | 'drag' | 'scroll' } | null = null
const fromX = (x: number) => {
  const r = range$.value!.getBoundingClientRect()
  const f = Math.min(1, Math.max(0, (x - r.left - LM_THUMB_HALF) / Math.max(1, r.width - 2 * LM_THUMB_HALF)))
  return Math.round(f * (LM_TRACK_MAX - 1)) + 1
}
const restore = () => { if (range$.value) range$.value.value = String(v.value.value) }
const onInput = (e: Event) => {
  if (touch) return restore()
  set(Number((e.target as HTMLInputElement).value))
}
const onDown = (e: PointerEvent) => {
  if (e.pointerType !== 'touch') return
  touch = { id: e.pointerId, x: e.clientX, y: e.clientY, mode: 'pending' }
  restore()
}
const onMove = (e: PointerEvent) => {
  if (!touch || e.pointerId !== touch.id || touch.mode === 'scroll') return
  if (touch.mode === 'pending') {
    const dx = Math.abs(e.clientX - touch.x), dy = Math.abs(e.clientY - touch.y)
    if (Math.max(dx, dy) < LM_SLOP) return restore()
    if (dy > dx) { touch.mode = 'scroll'; return restore() }
    touch.mode = 'drag'
  }
  set(fromX(e.clientX))
}
const onUp = (e: PointerEvent) => {
  if (!touch || e.pointerId !== touch.id) return
  const t = touch
  touch = null
  if (t.mode === 'pending') set(fromX(e.clientX))
  else if (t.mode === 'scroll') restore()
}
const onCancel = (e: PointerEvent) => {
  if (!touch || e.pointerId !== touch.id) return
  touch = null
  restore()
}
// Swallow the mouse events a browser synthesizes after a touch (they would hit the native input again).
const onTouchEnd = (e: TouchEvent) => { if (e.cancelable) e.preventDefault() }
const range = computed(() => (!v.value.allowed ? 'No month count fits these limits. Lower the amount.' : v.value.lo === v.value.hi ? `Only ${v.value.lo} months is allowed.` : `Allowed: ${v.value.lo} to ${v.value.hi} months (hatched = blocked by grade limits). Fewest allowed: ${v.value.lo}.`))
</script>

<template>
  <div class="kf lms" data-testid="loan-months">
    <label for="nl-mo">Months to repay</label>
    <div class="lms-big" :class="{ bad: v.blocked }" data-testid="loan-months-readout" aria-live="polite"><b>{{ v.value }}</b> {{ v.value === 1 ? 'month' : 'months' }}<template v-if="plan?.installment != null">, {{ pkr(plan.installment) }} a month</template></div>
    <div class="lms-sl">
      <div class="lms-zone" aria-hidden="true">
        <i class="zb" :style="{ width: v.pct.blockedLow + '%' }" data-zone="blocked-low" />
        <i class="zo" :style="{ width: v.pct.ok + '%' }" data-zone="allowed" />
        <i class="zb" :style="{ width: v.pct.blockedHigh + '%' }" data-zone="blocked-high" />
      </div>
      <input id="nl-mo" ref="range$" type="range" min="1" :max="LM_TRACK_MAX" step="1" :value="v.value" :aria-valuetext="spoken" data-testid="loan-months-range" @input="onInput" @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @pointercancel="onCancel" @touchend="onTouchEnd" />
    </div>
    <div class="lms-ticks" aria-hidden="true"><span v-for="t in ticks" :key="t" :class="{ x: !v.allowed || t < v.lo || t > v.hi }">{{ t }}</span></div>
    <div class="lms-hint" data-testid="loan-months-hint">{{ range }}</div>
    <div class="lms-row">
      <button class="btn out" type="button" data-testid="loan-months-fewest" :disabled="!v.allowed || v.fewest == null" @click="emit('update:months', '')">Use fewest<template v-if="v.fewest != null"> ({{ v.fewest }})</template></button>
      <button class="lms-step" type="button" aria-label="One month less" data-testid="loan-months-minus" :disabled="v.value <= 1" @click="set(v.value - 1)">-</button>
      <button class="lms-step" type="button" aria-label="One month more" data-testid="loan-months-plus" :disabled="v.value >= LM_TRACK_MAX" @click="set(v.value + 1)">+</button>
    </div>
  </div>
</template>

<style scoped>
.lms { grid-column: 1 / -1 }
.lms-big { font-size: 13px; color: var(--muted) }
.lms-big b { font-size: 22px; font-weight: 650; color: var(--text); letter-spacing: -0.01em }
.lms-big.bad, .lms-big.bad b { color: var(--r-fg) }
.lms-sl { position: relative; padding: 14px 0 0 }
.lms-zone { position: absolute; left: 14px; right: 14px; top: 28px; height: 8px; border-radius: 4px; display: flex; overflow: hidden; pointer-events: none }
.lms-zone i { display: block; height: 100% }
.lms-zone .zb { background: repeating-linear-gradient(45deg, color-mix(in srgb, var(--r-fg) 38%, var(--surface2)) 0 4px, color-mix(in srgb, var(--r-fg) 16%, var(--surface2)) 4px 8px) }
.lms-zone .zo { background: color-mix(in srgb, var(--g-fg) 45%, var(--surface2)) }
.lms-sl input[type='range'] { -webkit-appearance: none; appearance: none; width: 100%; height: 36px; background: transparent; position: relative; margin: 0; touch-action: pan-y }
.lms-sl input[type='range']::-webkit-slider-runnable-track { height: 8px; background: transparent }
.lms-sl input[type='range']::-moz-range-track { height: 8px; background: transparent }
.lms-sl input[type='range']::-webkit-slider-thumb { -webkit-appearance: none; width: 28px; height: 28px; border-radius: 50%; background: var(--text); border: 3px solid var(--surface); margin-top: -10px; box-shadow: 0 0 0 1px var(--border) }
.lms-sl input[type='range']::-moz-range-thumb { width: 22px; height: 22px; border-radius: 50%; background: var(--text); border: 3px solid var(--surface); box-shadow: 0 0 0 1px var(--border) }
.lms-sl input[type='range']:focus-visible { outline: 2px solid var(--g-fg); outline-offset: 2px; border-radius: 6px }
.lms-ticks { display: flex; justify-content: space-between; font-size: 11px; color: var(--muted); padding: 0 11px }
.lms-ticks .x { color: var(--r-fg); opacity: 0.8 }
.lms-hint { font-size: 12px; color: var(--muted); margin-top: 6px }
.lms-row { display: flex; gap: 8px; align-items: center; margin-top: 8px; flex-wrap: wrap }
.lms-step { width: 44px; height: 44px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface); color: var(--text); font-size: 20px; cursor: pointer }
.lms-step:disabled { opacity: 0.4; cursor: not-allowed }
</style>
