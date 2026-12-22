// Reports person type-ahead: ordering / matching (suggestPeople), the exact employee-id filter (pass), active-filter count, and the combobox in the real screen.
import { describe, it, expect } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { boot } from './helpers'
import { suggestPeople, pass, activeCount, applyView, viewOn, DEFAULT_FILTERS, findReport, type Person, type Filters } from '@/logic/reports'

const P = (id: string, name: string, dept = 'Cutting', grade: number | null = 2): Person => ({ id, name, dept, grade, basic: 0, joined: '', tracked: true, emp: {} })
const PEOPLE = [P('E1', 'Abbas Tanveer'), P('E2', 'Abdullah Farooq', 'Stitching', 3), P('E3', 'Danish Abid'), P('E4', 'Hira Abbasi'), P('E5', 'Sajid Ali'), P('E6', 'Ali Raza'), P('E7', 'Zubair Ali Khan'), P('E8', 'Bilal Ahmed')]
const names = (t: string) => suggestPeople(PEOPLE, t).map((s) => s.person.name)
const settle = async () => { for (let i = 0; i < 6; i++) await flushPromises(); await new Promise((r) => setTimeout(r, 200)); for (let i = 0; i < 4; i++) await flushPromises() }
const q = (s: string) => document.querySelector<HTMLElement>(s)
const typeInto = async (el: HTMLInputElement, v: string) => { el.focus(); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); await settle() }
const key = async (el: HTMLElement, k: string) => { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); await settle() }

describe('suggestPeople', () => {
  it('"A" lists names starting with A first (A to Z), then names with a word starting with A', () => {
    expect(names('A')).toEqual(['Abbas Tanveer', 'Abdullah Farooq', 'Ali Raza', 'Bilal Ahmed', 'Danish Abid', 'Hira Abbasi', 'Sajid Ali', 'Zubair Ali Khan'].filter((n) => n.toLowerCase().startsWith('a')).concat(['Bilal Ahmed', 'Danish Abid', 'Hira Abbasi', 'Sajid Ali', 'Zubair Ali Khan']))
  })
  it('"Ab" narrows to Abbas, Abdullah, then Danish Abid and Hira Abbasi (word start)', () => {
    expect(names('Ab')).toEqual(['Abbas Tanveer', 'Abdullah Farooq', 'Danish Abid', 'Hira Abbasi'])
  })
  it('is case-insensitive, trims, and an empty text lists nobody', () => {
    expect(names('  aB ')).toEqual(names('Ab'))
    expect(names('')).toEqual([])
    expect(names('   ')).toEqual([])
  })
  it('does not match the middle of a word', () => {
    expect(names('bb')).toEqual([])
    expect(names('li')).toEqual([])
  })
  it('gives the matched letters to bold: start and length', () => {
    const s = suggestPeople(PEOPLE, 'Ab')
    expect(s.map((x) => [x.start, x.len])).toEqual([[0, 2], [0, 2], [7, 2], [5, 2]])
  })
  it('an employee id prefix also finds the person (nothing to bold)', () => {
    const s = suggestPeople(PEOPLE, 'e5')
    expect(s).toHaveLength(1)
    expect(s[0]).toMatchObject({ rank: 2, len: 0 })
    expect(s[0].person.name).toBe('Sajid Ali')
  })
  it('no match gives an empty list; the list is capped', () => {
    expect(names('Qx')).toEqual([])
    const many = Array.from({ length: 80 }, (_, i) => P('X' + i, 'Ali ' + String(i).padStart(2, '0')))
    expect(suggestPeople(many, 'a')).toHaveLength(40)
    expect(suggestPeople(many, 'a', 5)).toHaveLength(5)
  })
})

describe('pid filter', () => {
  const two = [P('A1', 'Ali Raza'), P('A2', 'Ali Khan'), P('A3', 'Sara Ali')]
  it('pid keeps exactly that employee, even when two people share the first name', () => {
    expect(two.filter((p) => pass(p, { dept: '', grade: '', q: 'Ali', pid: 'A1' })).map((p) => p.name)).toEqual(['Ali Raza'])
    expect(two.filter((p) => pass(p, { dept: '', grade: '', q: 'Ali Raza', pid: 'A2' })).map((p) => p.name)).toEqual(['Ali Khan'])
  })
  it('without pid the text is still the old name / id substring search', () => {
    expect(two.filter((p) => pass(p, { dept: '', grade: '', q: 'Ali' })).map((p) => p.name)).toEqual(['Ali Raza', 'Ali Khan', 'Sara Ali'])
    expect(two.filter((p) => pass(p, { dept: '', grade: '', q: 'a2' })).map((p) => p.name)).toEqual(['Ali Khan'])
    expect(two.filter((p) => pass(p, { dept: '', grade: '', q: 'Ali', pid: '' })).length).toBe(3)
  })
  it('pid still obeys department and grade', () => {
    expect(pass(two[0], { dept: 'Stitching', grade: '', q: '', pid: 'A1' })).toBe(false)
  })
  it('counts as ONE active filter (with or without the text), is reset by Reset, and is not part of a saved view', () => {
    const def = findReport('att')!
    const f: Filters = { ...DEFAULT_FILTERS }
    expect(activeCount(def, f)).toBe(0)
    f.q = 'Ali Raza'; f.pid = 'A1'
    expect(activeCount(def, f)).toBe(1)
    f.q = ''
    expect(activeCount(def, f)).toBe(1)
    expect(viewOn(f, { label: 'x', f: {} } as any)).toBe(false)
    applyView(f, { f: {} })
    expect(f.pid).toBe('')
    expect(f.q).toBe('')
    expect(activeCount(def, f)).toBe(0)
    expect(viewOn(f, { label: 'x', f: {} } as any)).toBe(true)
  })
})

describe('Reports person combobox', () => {
  const open = async () => {
    await boot({ role: 'owner', path: '/reports?r=att&range=this' })
    for (let i = 0; i < 20 && document.querySelectorAll('[data-testid=report-table] tbody tr').length < 3; i++) await settle()
    expect(document.querySelectorAll('[data-testid=report-table] tbody tr').length).toBeGreaterThan(3)
  }
  const input = () => q('[data-rf=q]') as HTMLInputElement
  const rows = () => document.querySelectorAll('[data-testid=report-table] tbody tr').length
  it('has combobox / listbox roles and opens on typing', async () => {
    await open()
    expect(input().getAttribute('role')).toBe('combobox')
    expect(input().getAttribute('aria-expanded')).toBe('false')
    await typeInto(input(), 'S')
    expect(input().getAttribute('aria-expanded')).toBe('true')
    const lb = q('[role=listbox]')!
    expect(lb).toBeTruthy()
    expect(input().getAttribute('aria-controls')).toBe(lb.id)
    const opts = [...document.querySelectorAll<HTMLElement>('[data-testid=person-opt]')]
    expect(opts.length).toBeGreaterThan(0)
    expect(opts[0].getAttribute('role')).toBe('option')
    expect(input().getAttribute('aria-activedescendant')).toBe(opts[0].id)
    expect(opts[0].querySelector('mark')!.textContent!.toLowerCase()).toBe('s')
    expect(opts[0].querySelector('[data-testid=grade-badge]')).toBeTruthy()
  })
  it('arrow down + Enter picks: field shows the name, one row, filter counted, still This month', async () => {
    await open()
    const before = rows()
    await typeInto(input(), 'S')
    const opts = () => [...document.querySelectorAll<HTMLElement>('[data-testid=person-opt]')]
    expect(opts().length).toBeGreaterThan(1)
    await key(input(), 'ArrowDown')
    expect(input().getAttribute('aria-activedescendant')).toBe(opts()[1].id)
    const want = opts()[1].querySelector('.pc-n')!.textContent!
    await key(input(), 'Enter')
    expect(input().value).toBe(want)
    expect(input().getAttribute('aria-expanded')).toBe('false')
    expect(rows()).toBe(1)
    expect(before).toBeGreaterThan(1)
    expect(q('[data-rpre=this]')!.className).toContain('on')
  })
  it('a click picks; the clear button empties text and restores every row', async () => {
    await open()
    const before = rows()
    await typeInto(input(), 'S')
    ;(document.querySelector('[data-testid=person-opt]') as HTMLElement).click()
    await settle()
    expect(rows()).toBe(1)
    ;(q('[data-testid=person-clear]') as HTMLElement).click()
    await settle()
    expect(input().value).toBe('')
    expect(rows()).toBe(before)
  })
  it('typing after a pick drops the pick and goes back to the text search', async () => {
    await open()
    await typeInto(input(), 'Sara')
    ;(document.querySelector('[data-testid=person-opt]') as HTMLElement).click()
    await settle()
    expect(rows()).toBe(1)
    await typeInto(input(), 'Sa')
    expect(rows()).toBeGreaterThanOrEqual(1)
    expect(q('[data-testid=person-list]')!.getAttribute('style') || '').not.toContain('display: none')
  })
  it('shows "No one matches" for a text nobody has, and the table says so too', async () => {
    await open()
    await typeInto(input(), 'Qzx')
    expect(q('[data-testid=person-empty]')!.textContent).toContain('No one matches')
    expect(document.body.textContent).toContain('No one matches these filters')
  })
  it('Escape closes the list first, then clears the field', async () => {
    await open()
    await typeInto(input(), 'S')
    await key(input(), 'Escape')
    expect(input().getAttribute('aria-expanded')).toBe('false')
    expect(input().value).toBe('S')
    await key(input(), 'Escape')
    expect(input().value).toBe('')
  })
})
