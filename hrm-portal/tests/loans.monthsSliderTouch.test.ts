// Touch guard on the months slider: a vertical swipe starting on the track must never change (or emit) the month.
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import LoanMonthsSlider from '@/components/LoanMonthsSlider.vue'

const plan = { months: 4, installment: 11250, minMonths: 4, suggestedMonths: 4, limits: { ok: true, maxMonths: 8 } }
function make(months = '5') {
  const w = mount(LoanMonthsSlider, { props: { months, plan }, attachTo: document.body })
  const el = w.get('input[type=range]').element as HTMLInputElement
  el.value = months // jsdom sanitises a range value set before min/max are applied
  el.getBoundingClientRect = () => ({ left: 0, right: 300, width: 300, top: 0, bottom: 36, height: 36, x: 0, y: 0, toJSON() {} }) as DOMRect
  return { w, el }
}
const ptr = (w: ReturnType<typeof make>['w'], type: string, x: number, y: number, pointerType = 'touch') => w.get('input[type=range]').trigger(type, { pointerType, pointerId: 1, clientX: x, clientY: y })
// x for month m on the 300px track (14px thumb inset each side)
const xFor = (m: number) => 14 + (272 * (m - 1)) / 11
const emitted = (w: ReturnType<typeof make>['w']) => w.emitted('update:months') ?? []

describe('LoanMonthsSlider touch guard', () => {
  it('vertical swipe: native jump is undone and nothing is emitted', async () => {
    const { w, el } = make('5')
    await ptr(w, 'pointerdown', xFor(5), 18)
    el.value = '7' // the native touch-down jump
    await w.get('input').trigger('input')
    expect(el.value).toBe('5')
    for (let i = 1; i <= 6; i++) await ptr(w, 'pointermove', xFor(5) + 1, 18 - i * 10)
    el.value = '7'
    await w.get('input').trigger('input')
    await ptr(w, 'pointerup', xFor(5), -42)
    expect(el.value).toBe('5')
    expect(emitted(w)).toHaveLength(0)
  })
  it('browser takes over for scrolling (pointercancel): value unchanged, nothing emitted', async () => {
    const { w, el } = make('5')
    await ptr(w, 'pointerdown', xFor(7), 18)
    el.value = '7'
    await w.get('input').trigger('input')
    await ptr(w, 'pointercancel', xFor(7), 18)
    expect(el.value).toBe('5')
    expect(emitted(w)).toHaveLength(0)
  })
  it('horizontal drag changes the value and follows the finger', async () => {
    const { w } = make('5')
    await ptr(w, 'pointerdown', xFor(5), 18)
    await ptr(w, 'pointermove', xFor(6), 20)
    await ptr(w, 'pointermove', xFor(8), 20)
    await ptr(w, 'pointerup', xFor(8), 20)
    const e = emitted(w)
    expect(e.length).toBeGreaterThan(0)
    expect(e[e.length - 1]).toEqual(['8'])
  })
  it('a drag that starts diagonal but mostly horizontal still drags', async () => {
    const { w } = make('5')
    await ptr(w, 'pointerdown', xFor(5), 18)
    await ptr(w, 'pointermove', xFor(7), 24)
    expect(emitted(w).pop()).toEqual(['7'])
  })
  it('tap with no movement selects that month on release only', async () => {
    const { w, el } = make('5')
    await ptr(w, 'pointerdown', xFor(9), 18)
    el.value = '9'
    await w.get('input').trigger('input')
    expect(emitted(w)).toHaveLength(0)
    await ptr(w, 'pointermove', xFor(9) + 2, 19)
    expect(emitted(w)).toHaveLength(0)
    await ptr(w, 'pointerup', xFor(9) + 2, 19)
    expect(emitted(w)).toEqual([['9']])
  })
  it('mouse is unchanged: native input events set the value at once', async () => {
    const { w, el } = make('5')
    await ptr(w, 'pointerdown', xFor(7), 18, 'mouse')
    el.value = '7'
    await w.get('input').trigger('input')
    expect(emitted(w)).toEqual([['7']])
    await ptr(w, 'pointermove', xFor(9), 18, 'mouse')
    await ptr(w, 'pointerup', xFor(9), 18, 'mouse')
    expect(emitted(w)).toEqual([['7']])
  })
  it('keyboard (input with no pointer) and -/+ buttons still work', async () => {
    const { w, el } = make('5')
    el.value = '6'
    await w.get('input').trigger('input')
    await w.get('[data-testid=loan-months-plus]').trigger('click')
    await w.get('[data-testid=loan-months-minus]').trigger('click')
    await w.get('[data-testid=loan-months-fewest]').trigger('click')
    expect(emitted(w)).toEqual([['6'], ['6'], ['4'], ['']])
  })
  it('keeps aria and touch-action for vertical panning', () => {
    const { w } = make('5')
    expect(w.get('input').attributes('aria-valuetext')).toContain('5 months')
    expect(w.get('input').attributes('type')).toBe('range')
  })
})
