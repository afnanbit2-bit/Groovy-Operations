// Keeps the PROPOSED rules (rules/recruitment.rules.txt) and the code in step: the key lists the rules demand must be exactly the keys the
// builders write and the registry maps. The rules themselves are proven against the emulator (tests/rules-emulator-hrm-portal.js).
import { openingRuleCheck } from '@/data/openingRules'
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import * as R from '@/logic/recruitment'
import { REGISTRY } from '@/data/registry'

const rules = readFileSync(resolve(__dirname, '../rules/recruitment.rules.txt'), 'utf8')
const ctx: R.Ctx = { now: 1_800_000_000_000, today: '2026-12-18', by: 'afnan', byName: 'Afnan' }

function keysOf(fn: string): string[] {
  const m = new RegExp(`function ${fn}\\(\\) \\{\\s*return \\[([^\\]]*)\\]`).exec(rules)
  if (!m) throw new Error('rules list not found: ' + fn)
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1])
}
const sorted = (a: string[]) => [...a].sort()

describe('proposed recruitment rules match the code', () => {
  const opening = R.buildOpening({ ...R.newForm(), title: 'Packer', dept: 'Fulfilment', vac: '2', salMin: '28000', salMax: '32000' }, 'Open', ctx, 'OP-001')
  const cand = R.buildCandidate({ name: 'Hassan Raza', opening: 'op1', phone: '03124455012', source: 'Walk-in', expected: '38000', cnicLast6: '482913' }, ctx, 'CA-001')
  const iv = R.buildInterview({ applicant: 'c1', round: 'Round 1', mode: 'In person', interviewer: 'Sana', date: '2026-12-19', time: '15:00' } as R.ScheduleInput, cand, ctx, 'IV-001')
  const hire = R.buildChecklist({ id: 'EMP-1', name: 'Hira', designation: 'Packer', joined: '2026-12-01' }, R.DEFAULT_TEMPLATE, ctx)

  it('job opening keys', () => {
    // the rules list every key (the old-wizard ones are optional now and `channels` is new); the registry maps the same list, so an old document is rewritten whole without losing a key
    expect(sorted(keysOf('joKeys'))).toEqual(sorted(Object.keys(REGISTRY['Job Opening'].fields)))
    for (const k of Object.keys(opening)) expect(keysOf('joKeys'), k).toContain(k)
    for (const k of ['sources', 'rounds', 'questions', 'autoReject', 'reviewer', 'channels']) expect(Object.keys(opening), k).not.toContain(k)
    expect(rules).toContain("d.status in ['Draft','Open','On hold','Closed','Filled']")
    expect(rules).toContain('Draft>Open|Open>(On hold|Closed|Filled)|On hold>(Open|Closed|Filled)|Closed>(Open|Filled)|Filled>Open')
  })
  it('a request that is not a draft needs a department and a posted date, not a salary; the repo rules and openingRuleCheck agree', () => {
    expect(rules).toContain("(d.status == 'Draft' || (d.dept.size() >= 1 && d.posted != ''))")
    expect(rules).not.toContain('d.salaryMin >= 1')
    // a create is always a Draft waiting for approval now, so the salary bounds are checked on that
    const base = { ...opening, status: 'Draft', posted: '', rev: 1, channels: [], apprState: 'pending', appr: {}, apprHist: [] } as Record<string, unknown>
    for (const [lo, hi] of [[0, 0], [0, 40000], [10000000, 10000000]]) expect(openingRuleCheck(null, { ...base, salaryMin: lo, salaryMax: hi }), `${lo}-${hi}`).toBe('')
    expect(openingRuleCheck(null, { ...base, salaryMin: 50000, salaryMax: 40000 })).toBe('salary')
    expect(openingRuleCheck(null, { ...base, salaryMin: 0, salaryMax: 10000001 })).toBe('salary')
    expect(openingRuleCheck(null, { ...base, salaryMin: -1, salaryMax: 5 })).toBe('salary')
  })
  it('applicant keys', () => {
    expect(sorted(keysOf('jaKeys'))).toEqual(sorted(Object.keys(cand)))
    expect(sorted(Object.keys(REGISTRY['Job Applicant'].fields))).toEqual(sorted(Object.keys(cand)))
  })
  it('interview keys', () => {
    expect(sorted(keysOf('ivKeys'))).toEqual(sorted(Object.keys(iv)))
    expect(sorted(Object.keys(REGISTRY.Interview.fields))).toEqual(sorted(Object.keys(iv)))
  })
  it('onboarding hire and template keys are all mapped by the registry and named in the rules', () => {
    const tpl = R.buildTemplate(R.DEFAULT_TEMPLATE, ctx)
    const reg = Object.keys(REGISTRY['Onboarding Task'].fields)
    for (const k of [...Object.keys(hire), ...Object.keys(tpl)]) {
      expect(reg).toContain(k)
      expect(rules).toContain(`'${k}'`)
    }
  })
})

describe('openingRuleCheck: grade, notes, neededBy (mirrors the repo rules)', () => {
  const base = (o: Record<string, unknown> = {}): Record<string, unknown> => ({ ...R.buildOpening(R.newForm(), 'Draft', { now: 1, today: '2026-12-20', by: 'afnan', byName: 'Afnan' }, 'OP-001'), title: 'T', apprState: 'pending', appr: {}, apprHist: [], ...o })
  const ok = (o: Record<string, unknown>) => openingRuleCheck(null, base(o))
  it('absent is fine (old documents); the rules text names the three keys and bounds', () => {
    const d = base()
    for (const k of ['grade', 'notes', 'neededBy']) delete d[k]
    expect(openingRuleCheck(null, d)).toBe('')
    for (const t of ["'grade','notes','neededBy'", "d.get('grade',1) <= 5", "d.get('notes','').size() <= 1000", "rcDate(d.get('neededBy',''))"]) expect(rules, t).toContain(t)
  })
  it('grade: integers 1..5 only', () => {
    for (const g of [1, 2, 3, 4, 5]) expect(ok({ grade: g }), String(g)).toBe('')
    for (const g of [0, 6, -1, 3.5, '3', null, true, [3]]) expect(ok({ grade: g }), String(g)).toBe('grade')
  })
  it('notes: up to 1000 characters, a string', () => {
    expect(ok({ notes: '' })).toBe('')
    expect(ok({ notes: 'x'.repeat(1000) })).toBe('')
    expect(ok({ notes: 'x'.repeat(1001) })).toBe('notes')
    expect(ok({ notes: 5 })).toBe('notes')
  })
  it('neededBy: empty or a real YYYY-MM-DD, not before issueDate', () => {
    for (const v of ['', '2027-01-05']) expect(ok({ neededBy: v }), v).toBe('')
    for (const v of ['5-1-2027', '2027/01/05', 'soon', 20270105, null]) expect(ok({ neededBy: v }), String(v)).toBe('neededBy')
    expect(ok({ issueDate: '2026-12-20', neededBy: '2026-12-19' })).toBe('neededBy')
    expect(ok({ issueDate: '2026-12-20', neededBy: '2026-12-20' })).toBe('')
  })
  it('an unknown key is still refused; a published request cannot change the three fields', () => {
    expect(ok({ gradeLevel: 3 })).toMatch(/unknown key/)
    // a request that is open and has no approval step (an old one): only status, posted, channels and the stamps may change
    const pub = base({ status: 'Open', dept: 'Packing', posted: '2026-12-20', grade: 3, notes: 'a', neededBy: '2027-01-01' })
    for (const k of ['apprState', 'appr', 'apprHist']) delete pub[k]
    const next = (o: Record<string, unknown>) => ({ ...pub, rev: 2, updatedAt: 5, ...o })
    expect(openingRuleCheck(pub, next({ status: 'On hold' }))).toBe('')
    for (const o of [{ grade: 4 }, { notes: 'b' }, { neededBy: '2027-02-02' }]) expect(openingRuleCheck(pub, next(o)), JSON.stringify(o)).not.toBe('')
  })
  it('a draft can change them', () => {
    const d = base({ grade: 2 })
    expect(openingRuleCheck(d, { ...d, rev: 2, grade: 4, notes: 'x', neededBy: '2027-03-01' })).toBe('')
  })
})

describe('the approval rules text (hiring-approval patch) and the code agree', () => {
  const hrm = readFileSync(resolve(__dirname, '../../firestore.hrm.rules'), 'utf8')
  const list = (src: string, fn: string): string[] => {
    const m = new RegExp(`function ${fn}\\(\\) \\{\\s*return[^\\[]*\\[([^\\]]*)\\]`).exec(src)
    if (!m) throw new Error('not found: ' + fn)
    return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1])
  }
  it('the approving owners in the code are the two owner logins of the rules, and the joOM() list is isOwner() plus isManager()', () => {
    const owners = list(hrm, 'isOwner').map((e) => e.split('@')[0]).sort()
    expect(R.APPR_LOGINS.slice().sort()).toEqual(owners)
    const om = /function joOM\(\) \{ return userEmail\(\) in \[([^\]]*)\]/.exec(hrm)
    expect(om).toBeTruthy()
    const joOM = [...om![1].matchAll(/'([^']+)'/g)].map((x) => x[1]).sort()
    expect(joOM).toEqual([...list(hrm, 'isOwner'), ...list(hrm, 'isManager')].sort())
    // the same two logins are the only ones the rules let write an answer slot
    expect(hrm).toMatch(/u in \['(ammar|afnan)','(ammar|afnan)'\]/)
    for (const l of R.APPR_LOGINS) expect(/u in \[([^\]]*)\]/.exec(hrm)![1]).toContain(`'${l}'`)
  })
  it('both rule files carry the three new keys, in the order the registry maps them', () => {
    for (const src of [rules, hrm]) {
      expect(src).toContain("'neededBy','apprState','appr','apprHist']")
      expect(src).toContain("d.status == 'Draft'&&d.apprState == 'pending'".replace(/&&/g, src === rules ? ' && ' : '&&'))
    }
    expect(sorted(Object.keys(REGISTRY['Job Opening'].fields))).toContain('apprHist')
  })
})
