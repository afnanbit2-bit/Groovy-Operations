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
    const base = { ...opening, status: 'Open', rev: 1, channels: [] } as Record<string, unknown>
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
