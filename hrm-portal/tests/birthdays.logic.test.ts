// Birthdays: the date-of-birth check, the worker-readable copy (day and month only, never the year) and the upcoming list. Invented people only.
import { describe, it, expect } from 'vitest'
import { buildItems, cleanItems, dobError, itemsKey, nextOccurrence, upcoming } from '@/logic/birthdays'

describe('dobError', () => {
  const today = '2026-12-20'
  it('an empty value is fine (the field is optional)', () => {
    expect(dobError('', today)).toBe('')
    expect(dobError(undefined, today)).toBe('')
  })
  it('a real date in range is fine', () => {
    expect(dobError('1991-07-14', today)).toBe('')
    expect(dobError('2012-12-20', today)).toBe('') // exactly 14 today
  })
  it('refuses a made-up date, the future, an old year and someone under 14', () => {
    expect(dobError('1991-02-30', today)).toMatch(/not a real date/)
    expect(dobError('14/07/1991', today)).toMatch(/not a real date/)
    expect(dobError('2027-01-01', today)).toMatch(/future/)
    expect(dobError('1899-01-01', today)).toMatch(/before 1930/)
    expect(dobError('2012-12-21', today)).toMatch(/younger than 14/)
  })
})
describe('the copy workers read', () => {
  const emps = [
    { name: 'Sana Malik', department: 'Stitching', dateOfBirth: '1990-12-20', status: 'active' },
    { name: 'Bilal Ahmed', department: 'Packing', dateOfBirth: '1988-01-05' },
    { name: 'Gone Person', department: 'Packing', dateOfBirth: '1985-03-03', status: 'inactive' },
    { name: 'No Date', department: 'Packing' },
    { name: 'Bad Date', department: 'Packing', dateOfBirth: '1990-13-45' },
  ]
  it('holds active people with a valid date only, as name, day, month, department', () => {
    const items = buildItems(emps)
    expect(items).toEqual([
      { name: 'Bilal Ahmed', day: 5, month: 1, department: 'Packing' },
      { name: 'Sana Malik', day: 20, month: 12, department: 'Stitching' },
    ])
  })
  it('never carries the year or the full date', () => {
    const json = JSON.stringify(buildItems(emps))
    for (const y of ['1990', '1988', '1985']) expect(json).not.toContain(y)
    expect(json).not.toMatch(/\d{4}-\d{2}-\d{2}/)
    for (const i of buildItems(emps)) expect(Object.keys(i).sort()).toEqual(['day', 'department', 'month', 'name'])
  })
  it('itemsKey tells equal lists from different ones; cleanItems drops a malformed row', () => {
    expect(itemsKey(buildItems(emps))).toBe(itemsKey(cleanItems(buildItems(emps))))
    expect(itemsKey([])).not.toBe(itemsKey(buildItems(emps)))
    expect(cleanItems([{ name: 'A', day: 3, month: 4, department: 'X' }, { name: '', day: 1, month: 1 }, { name: 'B', day: 40, month: 1 }, null, 'x'])).toEqual([{ name: 'A', day: 3, month: 4, department: 'X' }])
    expect(cleanItems('nope')).toEqual([])
  })
})
describe('upcoming', () => {
  const items = [
    { name: 'Sana Malik', day: 20, month: 12, department: 'A' },
    { name: 'Bilal Ahmed', day: 23, month: 12, department: 'A' },
    { name: 'Hira Noor', day: 29, month: 12, department: 'A' },
    { name: 'Omar Farooq', day: 4, month: 1, department: 'A' },
    { name: 'Zainab Ali', day: 12, month: 1, department: 'A' },
    { name: 'Late Person', day: 19, month: 1, department: 'A' },
    { name: 'Far Person', day: 1, month: 6, department: 'A' },
    { name: 'Yesterday Person', day: 19, month: 12, department: 'A' },
  ]
  it('soonest first, Today for today, labelled "12 Jan", five at most, within 30 days', () => {
    const out = upcoming(items, '2026-12-20')
    expect(out.map((b) => b.name)).toEqual(['Sana Malik', 'Bilal Ahmed', 'Hira Noor', 'Omar Farooq', 'Zainab Ali'])
    expect(out.map((b) => b.label)).toEqual(['Today', '23 Dec', '29 Dec', '4 Jan', '12 Jan'])
    expect(out[0].today).toBe(true)
    expect(out[1].today).toBe(false)
    expect(out[0].initials).toBe('SM')
  })
  it('the 30 day window is inclusive (19 Jan is day 30), 20 Jan is out, and a birthday just gone by is next year, not shown', () => {
    const all = upcoming([...items, { name: 'Edge Person', day: 20, month: 1, department: 'A' }], '2026-12-20', 20)
    expect(all.map((b) => b.name)).toContain('Late Person')
    expect(all.map((b) => b.name)).not.toContain('Edge Person')
    expect(all.map((b) => b.name)).not.toContain('Yesterday Person')
    expect(all.map((b) => b.name)).not.toContain('Far Person')
    expect(upcoming(items, '2026-12-20', 20, 31).map((b) => b.name)).not.toContain('Yesterday Person')
  })
  it('a birthday that is empty shows nothing; 29 Feb in a common year is 28 Feb', () => {
    expect(upcoming([], '2026-12-20')).toEqual([])
    expect(nextOccurrence(29, 2, '2027-02-01')).toBe('2027-02-28')
    expect(nextOccurrence(29, 2, '2028-02-01')).toBe('2028-02-29')
    expect(nextOccurrence(1, 1, '2026-12-31')).toBe('2027-01-01')
  })
})
