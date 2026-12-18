// Suggestion generation from the real `date-holidays` package (Pakistan), the moon-dependent flags, confirm / shift, and the save plan.
import { describe, it, expect } from 'vitest'
import * as H from '@/logic/holidays'

const START = '2026-01-01' // the whole year is still ahead
const get = async (y: number) => H.suggestHolidays(y, START)
const byName = (rows: H.DraftRow[], re: RegExp) => rows.filter((r) => re.test(r.name))

describe('suggestions from date-holidays (Pakistan)', () => {
  it('2026: fixed-date days are on their fixed date and are not flagged', async () => {
    const rows = await get(2026)
    const fixed = (re: RegExp) => byName(rows, re)[0]
    expect(fixed(/Kashmir/).date).toBe('2026-02-05')
    expect(fixed(/Pakistan Day/).date).toBe('2026-03-23')
    expect(fixed(/Labour/).date).toBe('2026-05-01')
    expect(fixed(/Takbeer/).date).toBe('2026-05-28')
    expect(fixed(/Independence/).date).toBe('2026-08-14')
    expect(fixed(/Iqbal/).date).toBe('2026-11-09')
    expect(fixed(/Quaid/).date).toBe('2026-12-25')
    for (const re of [/Kashmir/, /Pakistan Day/, /Labour/, /Takbeer/, /Independence/, /Iqbal/, /Quaid/]) {
      expect(fixed(re).moon).toBe(false)
      expect(fixed(re).confirmed).toBe(true)
      expect(fixed(re).source).toBe('suggested')
    }
    expect(rows.every((r) => r.date.startsWith('2026-'))).toBe(true)
  })
  it('2026: Eid ul Fitr, Eid ul Adha, Ashura and Mawlid are moon dates, unconfirmed, with the usual date kept', async () => {
    const rows = await get(2026)
    for (const re of [/Eid al-Fitr/, /Eid al-Adha/, /Ashura/, /Mawlid/]) {
      const r = byName(rows, re)
      expect(r).toHaveLength(1)
      expect(r[0].moon).toBe(true)
      expect(r[0].confirmed).toBe(false)
      expect(r[0].suggestedDate).toBe(r[0].date)
    }
    // single day each (the package gives day one only; day two is added by hand)
    expect(byName(rows, /Eid al-Fitr/)).toHaveLength(1)
    expect(rows.filter((r) => r.moon).map((r) => r.name).sort()).toEqual(['Ashura', 'Eid al-Adha', 'Eid al-Fitr', 'Mawlid (Eid Milad un Nabi)'])
  })
  it('2027: same fixed dates, moon days move with the calendar', async () => {
    const r26 = await get(2026)
    const r27 = await get(2027)
    expect(byName(r27, /Pakistan Day/)[0].date).toBe('2027-03-23')
    expect(byName(r27, /Independence/)[0].date).toBe('2027-08-14')
    expect(byName(r27, /Quaid/)[0].date).toBe('2027-12-25')
    expect(byName(r27, /Eid al-Fitr/)[0].date).not.toBe('2026' + byName(r26, /Eid al-Fitr/)[0].date.slice(4))
    expect(byName(r27, /Eid al-Fitr/)[0].moon).toBe(true)
  })
  it('names are short, English and fit the stored limit; every row is a public holiday', async () => {
    for (const y of [2026, 2027]) {
      const rows = await get(y)
      expect(rows.length).toBeGreaterThanOrEqual(10)
      for (const r of rows) {
        expect(r.name.length).toBeGreaterThan(0)
        expect(r.name.length).toBeLessThanOrEqual(H.HOLIDAY_NAME_MAX)
        expect(/[\u0600-\u06FF]/.test(r.name)).toBe(false)
      }
    }
  })
  it('2027: Mawlid falls on 14 Aug with Independence Day; the clash blocks the save until HR moves one', async () => {
    const rows = await get(2027)
    const d = H.startDraft(2027, [], rows)
    const mawlid = d.rows.find((r) => /Mawlid/.test(r.name))!
    // still unconfirmed: blocked for that reason first
    expect(H.planSave([], d).ok).toBe(false)
    // confirming without moving leaves two rows on 14 Aug: the save check names it
    const both = { ...d, rows: d.rows.map((r) => (r.moon ? H.confirmRow(r) : r)) }
    const p = H.planSave([], both)
    expect(p.ok).toBe(false)
    if (!p.ok) expect(p.errors.join(' ')).toContain('14 Aug 2027 is already on the list')
    // moving Mawlid a day (the moon was seen a day later) fixes it
    const moved = { ...d, rows: d.rows.map((r) => (r.id === mawlid.id ? H.shiftRow(r, 1) : H.confirmRow(r))) }
    expect(H.planSave([], moved).ok).toBe(true)
  })
})

describe('confirm / shift', () => {
  const r: H.DraftRow = { id: 'a', name: 'Eid al-Fitr', date: '2026-03-20', source: 'suggested', moon: true, confirmed: false, suggestedDate: '2026-03-20' }
  it('shift is one day either way and counts as the confirmation', () => {
    expect(H.shiftRow(r, 1)).toMatchObject({ date: '2026-03-21', confirmed: true, source: 'confirmed' })
    expect(H.shiftRow(r, -1)).toMatchObject({ date: '2026-03-19', confirmed: true })
    expect(H.shiftRow({ ...r, date: '2026-12-31' }, 1).date).toBe('2027-01-01')
    expect(H.shiftRow({ ...r, date: '2026-03-01' }, -1).date).toBe('2026-02-28')
  })
  it('confirm keeps the date; a hand-added row stays "by hand"', () => {
    expect(H.confirmRow(r)).toMatchObject({ date: '2026-03-20', confirmed: true, source: 'confirmed' })
    expect(H.confirmRow({ ...r, source: 'manual' }).source).toBe('manual')
  })
  it('typing a date on a moon row is HR confirming it; on a fixed row it changes nothing else', () => {
    expect(H.setRowDate(r, '2026-03-22')).toMatchObject({ confirmed: true, date: '2026-03-22' })
    const fixed: H.DraftRow = { ...r, name: 'Pakistan Day', moon: false, confirmed: true }
    expect(H.setRowDate(fixed, '2026-03-24')).toMatchObject({ confirmed: true, source: 'suggested' })
  })
  it('save is blocked while any moon date is unconfirmed, and names it', () => {
    const d: H.Draft = { year: '2026', rows: [r, { ...r, id: 'b', name: 'Ashura', date: '2026-06-24' }], err: '' }
    const p = H.planSave([], d)
    expect(p.ok).toBe(false)
    if (!p.ok) expect(p.errors[0]).toMatch(/2 dates depend on the moon sighting: confirm Eid al-Fitr, Ashura/)
    expect(H.unconfirmed(d)).toHaveLength(2)
  })
  it('moon names: Eid, Ashura, Mawlid / Milad, Chaand Raat are flagged; Pakistan Day and Eidgah Road are not', () => {
    for (const n of ['Eid al-Fitr', 'Eid ul Adha', 'Ashura', 'Eid Milad un Nabi', 'Mawlid', 'Chaand Raat', 'Chand Raat', 'Eid al-Fitr, day 2']) expect(H.isMoonName(n)).toBe(true)
    for (const n of ['Pakistan Day', 'Labour Day', 'Independence Day', 'Quaid-e-Azam Day', 'Eidgah Road Opening']) expect(H.isMoonName(n)).toBe(false)
  })
})

describe('draft and save plan', () => {
  const stored = [{ date: '2025-12-25', name: 'Quaid-e-Azam Day' }, { date: '2026-03-21', name: 'Eid al-Fitr' }, { date: '2026-03-23', name: 'Pakistan Day' }]
  it('a draft keeps the saved rows of the year as confirmed and adds only what is not already there', () => {
    const sug = H.suggestFor(2026, [
      { date: '2026-03-20 00:00:00', name: 'End of Ramadan (Eid al-Fitr)', type: 'public', rule: '1 Shawwal P3D' },
      { date: '2026-03-23 00:00:00', name: 'Pakistan Day', type: 'public', rule: '03-23' },
      { date: '2026-05-01 00:00:00', name: 'Labour Day', type: 'public', rule: '05-01' },
    ], START)
    const d = H.startDraft(2026, stored, sug)
    expect(d.rows.map((r) => [r.date, r.name, r.source])).toEqual([['2026-03-21', 'Eid al-Fitr', 'confirmed'], ['2026-03-23', 'Pakistan Day', 'confirmed'], ['2026-05-01', 'Labour Day', 'suggested']])
    expect(H.unconfirmed(d)).toEqual([]) // the saved Eid was already confirmed; the suggested one (20 Mar) was NOT added on top of it
  })
  it('other years stay exactly as they are; this year is replaced by the draft; blank rows are dropped', () => {
    const d: H.Draft = { year: '2026', rows: [{ id: '1', name: 'Labour Day', date: '2026-05-01', source: 'manual', moon: false, confirmed: true, suggestedDate: '' }, H.blankRow()], err: '' }
    expect(H.mergeForSave(stored, d)).toEqual([{ date: '2025-12-25', name: 'Quaid-e-Azam Day' }, { date: '2026-05-01', name: 'Labour Day' }])
  })
  it('plan: summary text, no-change detection, and the 60-day limit across years', () => {
    const d = H.startDraft(2026, stored, [])
    const same = H.planSave(stored, d)
    expect(same.ok && same.changed).toBe(false)
    const d2: H.Draft = { ...d, rows: [...d.rows, { ...H.blankRow(), name: 'Labour Day', date: '2026-05-01' }] }
    const p = H.planSave(stored, d2)
    expect(p.ok && p.changed).toBe(true)
    if (p.ok) expect(p.summary).toBe('Public holidays changed: added 1 May 2026 Labour Day')
    const lots = Array.from({ length: 60 }, (_, i) => ({ ...H.blankRow(), name: 'D' + i, date: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10) }))
    expect(H.planSave(stored, { year: '2026', rows: lots, err: '' }).ok).toBe(false)
  })
  it('display helpers: next holiday, when label', () => {
    expect(H.nextHoliday(stored, '2026-03-22')).toEqual({ date: '2026-03-23', name: 'Pakistan Day' })
    expect(H.nextHoliday(stored, '2027-01-01')).toBeNull()
    expect(H.whenLabel('2026-03-23', '2026-03-22')).toBe('In 1 day')
    expect(H.whenLabel('2026-03-23', '2026-03-23')).toBe('Today')
    expect(H.whenLabel('2026-03-20', '2026-03-23')).toBe('3 days ago')
    expect(H.isSunday('2026-03-22')).toBe(true)
  })
})

describe('suggestions are only for today and the days left of the year (Ammar, 18 Dec 2026)', () => {
  const lib = [
    { date: '2026-03-23 00:00:00', name: 'Pakistan Day', type: 'public', rule: '03-23' },
    { date: '2026-08-14 00:00:00', name: 'Independence Day', type: 'public', rule: '08-14' },
    { date: '2026-12-17 00:00:00', name: 'Day before', type: 'public', rule: '12-17' },
    { date: '2026-12-18 00:00:00', name: 'Today Day', type: 'public', rule: '12-18' },
    { date: '2026-12-25 00:00:00', name: 'Quaid-e-Azam Day', type: 'public', rule: '12-25' },
  ]
  it('on 18 Dec 2026 only 18 Dec and later are suggested, never a passed holiday', () => {
    expect(H.suggestFor(2026, lib, '2026-12-18').map((r) => r.date)).toEqual(['2026-12-18', '2026-12-25'])
    expect(H.suggestFor(2026, lib, '2026-12-19').map((r) => r.date)).toEqual(['2026-12-25'])
    expect(H.suggestFor(2026, lib, '2026-12-26')).toEqual([])
  })
  it('a later year is whole (every date is ahead of today)', () => {
    expect(H.suggestFor(2027, [{ date: '2027-01-01 00:00:00', name: 'New', type: 'public', rule: '01-01' }], '2026-12-18')).toHaveLength(1)
  })
  it('the real package for 2026 gives nothing before today', async () => {
    const rows = await H.suggestHolidays(2026, '2026-12-18')
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every((r) => r.date >= '2026-12-18')).toBe(true)
    expect(rows.some((r) => /Quaid/.test(r.name) && r.date === '2026-12-25')).toBe(true)
  })
  it('the save check refuses a suggested row in the past, but not a saved or hand-added one', () => {
    const past = { year: '2026', err: '', rows: [{ id: 'a', name: 'Old', date: '2026-03-23', source: 'suggested' as const, moon: false, confirmed: true, suggestedDate: '' }] }
    const p = H.planSave([], past, '2026-12-18')
    expect(p.ok).toBe(false)
    expect(p.ok === false && p.errors[0]).toMatch(/in the past/)
    expect(H.planSave([], past).ok).toBe(true) // no today given: the original rule only
    const kept = { year: '2026', err: '', rows: [{ id: 'a', name: 'Old', date: '2026-03-23', source: 'confirmed' as const, moon: false, confirmed: true, suggestedDate: '' }, { id: 'b', name: 'Hand', date: '2026-04-01', source: 'manual' as const, moon: false, confirmed: true, suggestedDate: '' }] }
    expect(H.planSave([], kept, '2026-12-18').ok).toBe(true)
  })
})
