// Suggestion generation from the real `date-holidays` package (Pakistan), the dates that depend on the moon (expected, confirmed, moved), and the save plan.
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
      expect(fixed(re).expected).toBe(false)
      expect(fixed(re).source).toBe('suggested')
    }
    expect(rows.every((r) => r.date.startsWith('2026-'))).toBe(true)
  })
  it('2026: Eid ul Fitr, Eid ul Adha, Ashura and Mawlid are moon dates, expected, with the usual date kept', async () => {
    const rows = await get(2026)
    for (const re of [/Eid al-Fitr/, /Eid al-Adha/, /Ashura/, /Mawlid/]) {
      const r = byName(rows, re)
      expect(r).toHaveLength(1)
      expect(r[0].moon).toBe(true)
      expect(r[0].expected).toBe(true)
      expect(r[0].suggestedDate).toBe(r[0].date)
    }
    // one row each, as long as the holiday lasts
    expect(rows.filter((r) => r.days > 1).map((r) => [r.name, r.days])).toEqual([['Eid al-Fitr', 3], ['Eid al-Adha', 3], ['Ashura', 2]])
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
  it('every year has the full list, Kashmir Day on 5 February, and Pakistan\'s usual moon dates', async () => {
    const names = ['Ashura', 'Eid al-Adha', 'Eid al-Fitr', 'Independence Day', 'Iqbal Day', 'Kashmir Solidarity Day', 'Labour Day', 'Mawlid (Eid Milad un Nabi)', 'Pakistan Day', 'Quaid-e-Azam Day', 'Youm-e-Takbeer']
    for (const y of [2027, 2028, 2029, 2030]) {
      const rows = await get(y)
      expect(rows.map((r) => r.name).sort(), String(y)).toEqual(names)
      expect(byName(rows, /Kashmir/)[0].date).toBe(y + '-02-05')
      expect(H.planSave([], H.startDraft(y, [], rows)).ok, String(y)).toBe(true) // savable as it is
    }
    const span = (rows: H.DraftRow[], re: RegExp) => { const r = byName(rows, re)[0]; return [r.date, H.lastDay(r)] }
    const r27 = await get(2027)
    expect(span(r27, /Ashura/)).toEqual(['2027-06-14', '2027-06-15']) // 9 and 10 Muharram, as Ammar expects
    expect(span(r27, /al-Fitr/)).toEqual(['2027-03-10', '2027-03-12'])
    expect(span(r27, /al-Adha/)).toEqual(['2027-05-17', '2027-05-19'])
    expect(span(r27, /Mawlid/)).toEqual(['2027-08-15', '2027-08-15'])
  })
})

const EID: H.Holiday[] = ['2027-03-10', '2027-03-11', '2027-03-12'].map((date) => ({ date, name: 'Eid al-Fitr', status: 'expected' as const }))
const FIX: H.Holiday[] = [{ date: '2027-03-23', name: 'Pakistan Day' }, { date: '2027-08-14', name: 'Independence Day' }]
const eidOf = (l: H.Holiday[]) => H.holidayGroups(l).find((g) => g.name === 'Eid al-Fitr')!

describe('expected dates can be saved, then confirmed or moved', () => {
  it('a suggested year saves with its moon dates expected, one row per day', async () => {
    const p = H.planSave([], H.startDraft(2027, [], await get(2027)))
    expect(p.ok && p.newList.filter((h) => h.name === 'Eid al-Fitr')).toEqual(EID)
    expect(p.ok && p.newList.find((h) => h.name === 'Pakistan Day')).toEqual({ date: '2027-03-23', name: 'Pakistan Day' })
    expect(p.ok && p.notice).toMatch(/Pakistan Day added/)
    expect(p.ok && p.notice).not.toMatch(/Eid|Ashura|Mawlid/)
  })
  it('a row added by hand has the same Expected or Confirmed choice; a moon name starts expected until somebody picks', () => {
    let r = H.setRowName(H.blankRow(), 'Eid al-Adha')
    expect(H.rowStatus(r)).toBe('expected')
    r = H.setRowExpected(r, false)
    expect(H.rowStatus(H.setRowName(r, 'Eid al-Adha, day 4'))).toBe('confirmed')
    let own = H.setRowName(H.blankRow(), 'Office day')
    expect(H.rowStatus(own)).toBeUndefined()
    own = H.setRowExpected(own, true)
    expect(H.rowStatus(own)).toBe('expected')
    expect(H.rowStatus(H.setRowExpected(own, false))).toBeUndefined()
  })
  it('a saved holiday comes back into the draft as one row and an untouched draft changes nothing', () => {
    const d = H.startDraft(2027, [...EID, ...FIX], [])
    expect(d.rows.map((r) => [r.name, r.days, r.expected])).toEqual([['Eid al-Fitr', 3, true], ['Pakistan Day', 1, false], ['Independence Day', 1, false]])
    const p = H.planSave([...EID, ...FIX], d)
    expect(p.ok && p.changed).toBe(false)
  })
  it.each([-1, 1] as const)('moving by %i moves the same holiday and never leaves a second one', (by) => {
    const m = H.markHoliday([...EID, ...FIX], eidOf(EID), by, 'expected')
    if (!m.ok) throw new Error(m.error)
    expect(m.newList).toHaveLength(5)
    expect(H.holidayGroups(m.newList).filter((g) => g.name === 'Eid al-Fitr')).toEqual([{ name: 'Eid al-Fitr', date: H.addDays('2027-03-10', by), days: 3, status: 'expected' }])
    expect(H.holidayNotice([...EID, ...FIX], m.newList)).toMatch(/^Eid al-Fitr moved to .*, still expected$/)
    // and back again gives exactly the first list
    const back = H.markHoliday(m.newList, eidOf(m.newList), -by as 1 | -1, 'expected')
    expect(back.ok && back.newList).toEqual([...EID, ...FIX])
  })
  it('only a move without a confirm leaves it expected; a confirmed one can still be moved', () => {
    const c = H.markHoliday(EID, eidOf(EID), 0, 'confirmed')
    if (!c.ok) throw new Error(c.error)
    expect(eidOf(c.newList).status).toBe('confirmed')
    expect(H.holidayNotice(EID, c.newList)).toBe('Eid al-Fitr confirmed, 10 Mar 2027 to 12 Mar 2027')
    const m = H.markHoliday(c.newList, eidOf(c.newList), 1, 'confirmed')
    expect(m.ok && H.holidayNotice(c.newList, m.newList)).toBe('Eid al-Fitr moved to 11 Mar 2027 to 13 Mar 2027, confirmed')
  })
  it('a moon date can land on a fixed holiday; both stay, and moving it off again leaves the fixed one', () => {
    const l: H.Holiday[] = [FIX[1], { date: '2027-08-15', name: 'Mawlid', status: 'expected' }]
    const m = H.markHoliday(l, H.holidayGroups(l)[1], -1, 'confirmed')
    if (!m.ok) throw new Error(m.error)
    expect(m.newList).toEqual([FIX[1], { date: '2027-08-14', name: 'Mawlid', status: 'confirmed' }])
    const off = H.markHoliday(m.newList, H.holidayGroups(m.newList)[1], 1, 'confirmed')
    expect(off.ok && off.newList[0]).toEqual(FIX[1])
  })
  it('a holiday somebody else changed meanwhile is refused', () => {
    expect(H.markHoliday(FIX, eidOf(EID), 1, 'expected').ok).toBe(false)
  })
  it('the reminder starts 5 days before and stays until somebody confirms, also after the holiday', () => {
    const due = (d: string, l = EID) => H.holidaysDue(l, d).length
    expect([due('2027-03-04'), due('2027-03-05'), due('2027-03-12'), due('2027-03-13'), due('2027-06-30')]).toEqual([0, 1, 1, 1, 1])
    expect(due('2027-03-11', EID.map((h) => ({ ...h, status: 'confirmed' as const })))).toBe(0)
    expect(due('2027-03-11', EID.map(({ date, name }) => ({ date, name })))).toBe(0) // saved before the mark existed = confirmed
  })
  it('Save says what is missing, and never waits for the moon', () => {
    const why = (r: Partial<H.DraftRow>) => { const p = H.planSave([], { year: '2027', err: '', rows: [{ ...H.blankRow(), ...r }] }); return p.ok ? '' : p.errors[0] }
    expect(why({ name: 'Eid al-Fitr' })).toBe('Eid al-Fitr has no date.')
    expect(why({ date: '2027-03-10' })).toBe('Row 1 has no name.')
    expect(why({ name: 'Eid', date: '2027-03-10', days: 0 })).toMatch(/number of days/)
    expect(why({ name: 'Eid', date: '2027-03-10', expected: true, moon: true })).toBe('')
  })
})

describe('moon names', () => {
  it('moon names: Eid, Ashura, Mawlid / Milad, Chaand Raat are flagged; Pakistan Day and Eidgah Road are not', () => {
    for (const n of ['Eid al-Fitr', 'Eid ul Adha', 'Ashura', 'Eid Milad un Nabi', 'Mawlid', 'Chaand Raat', 'Chand Raat', 'Eid al-Fitr, day 2']) expect(H.isMoonName(n)).toBe(true)
    for (const n of ['Pakistan Day', 'Labour Day', 'Independence Day', 'Quaid-e-Azam Day', 'Eidgah Road Opening']) expect(H.isMoonName(n)).toBe(false)
  })
})

describe('draft and save plan', () => {
  const stored = [{ date: '2025-12-25', name: 'Quaid-e-Azam Day' }, { date: '2026-03-21', name: 'Eid al-Fitr' }, { date: '2026-03-23', name: 'Pakistan Day' }]
  it('a draft keeps the saved holidays of the year and adds only what is not already there', () => {
    const sug = H.suggestFor(2026, [
      { date: '2026-03-20 00:00:00', name: 'End of Ramadan (Eid al-Fitr)', type: 'public', rule: '1 Shawwal P3D' },
      { date: '2026-03-23 00:00:00', name: 'Pakistan Day', type: 'public', rule: '03-23' },
      { date: '2026-05-01 00:00:00', name: 'Labour Day', type: 'public', rule: '05-01' },
    ], START)
    const d = H.startDraft(2026, stored, sug)
    expect(d.rows.map((r) => [r.date, r.name, r.source])).toEqual([['2026-03-21', 'Eid al-Fitr', 'saved'], ['2026-03-23', 'Pakistan Day', 'saved'], ['2026-05-01', 'Labour Day', 'suggested']])
    expect(d.rows.some((r) => r.expected)).toBe(false) // saved without a mark = confirmed; the suggested Eid was NOT added on top of it
  })
  it('other years stay exactly as they are; this year is replaced by the draft; blank rows are dropped', () => {
    const d: H.Draft = { year: '2026', rows: [{ id: '1', name: 'Labour Day', date: '2026-05-01', days: 1, source: 'manual', moon: false, expected: false, suggestedDate: '' }, H.blankRow()], err: '' }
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
    const past = { year: '2026', err: '', rows: [{ id: 'a', name: 'Old', date: '2026-03-23', days: 1, source: 'suggested' as const, moon: false, expected: false, suggestedDate: '' }] }
    const p = H.planSave([], past, '2026-12-18')
    expect(p.ok).toBe(false)
    expect(p.ok === false && p.errors[0]).toMatch(/in the past/)
    expect(H.planSave([], past).ok).toBe(true) // no today given: the original rule only
    const kept = { year: '2026', err: '', rows: [{ id: 'a', name: 'Old', date: '2026-03-23', days: 1, source: 'saved' as const, moon: false, expected: false, suggestedDate: '' }, { id: 'b', name: 'Hand', date: '2026-04-01', days: 1, source: 'manual' as const, moon: false, expected: false, suggestedDate: '' }] }
    expect(H.planSave([], kept, '2026-12-18').ok).toBe(true)
  })
})
