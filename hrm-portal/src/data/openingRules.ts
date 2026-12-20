// The live Firestore rules for job_openings (published 20 Dec 2026: joKeys, joChOk, joChsOk, joShapeOk, joCreateOk, joMoveOk, joUpdateOk), as a function. The in-memory simulation (localhost
// ?devrole and the tests) runs every opening write through it, so a screen cannot pass here and then be refused by the real rules. Returns '' when the write is allowed, otherwise why not.
type Doc = Record<string, unknown>

const KEYS = ['ref', 'title', 'dept', 'desig', 'reportsTo', 'location', 'employmentType', 'workplaceType', 'vacancies', 'shift', 'issueDate', 'closeDate', 'urgent', 'description', 'responsibilities', 'education', 'expMin', 'expMax', 'mustSkills', 'niceSkills', 'languages', 'machines', 'physical', 'docsNeeded', 'questions', 'salaryMin', 'salaryMax', 'payType', 'overtime', 'benefits', 'probationMonths', 'sources', 'reviewer', 'rounds', 'autoReject', 'status', 'posted', 'createdBy', 'createdByName', 'createdAt', 'updatedAt', 'rev', 'channels', 'grade', 'notes', 'neededBy']
const CH_KEYS = ['channel', 'name', 'postedOn', 'link', 'responses', 'postedBy', 'status', 'note']
const DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/
const str = (v: unknown, lo: number, hi: number) => typeof v === 'string' && v.length >= lo && v.length <= hi
const int = (v: unknown, lo: number, hi = Infinity) => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi
const list = (v: unknown, n: number) => Array.isArray(v) && v.length <= n
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

function channelOk(c: unknown): string {
  if (!c || typeof c !== 'object') return 'channel is not a map'
  const x = c as Doc
  if (Object.keys(x).some((k) => !CH_KEYS.includes(k))) return 'channel has an unknown key'
  if (!/^(LinkedIn|Rozee|Facebook group|HR group|Other)$/.test(String(x.channel))) return 'channel kind'
  if (typeof x.postedOn !== 'string' || !DAY.test(x.postedOn)) return 'channel postedOn'
  if (!int(x.responses, 0)) return 'channel responses'
  if (!/^(Live|Not posted yet|Closed)$/.test(String(x.status))) return 'channel status'
  if (!str(x.link, 0, 300) || !str(x.postedBy, 0, 60)) return 'channel link or postedBy'
  if (x.name !== undefined && !str(x.name, 0, 60)) return 'channel name'
  if (x.note !== undefined && !str(x.note, 0, 200)) return 'channel note'
  return ''
}
function shapeOk(d: Doc): string {
  if (Object.keys(d).some((k) => !KEYS.includes(k))) return 'unknown key ' + Object.keys(d).find((k) => !KEYS.includes(k))
  if (!eq(d.channels ?? [], [])) return 'channels must be empty on a create or a draft'
  if (!str(d.ref, 4, 12) || !str(d.title, 1, 120) || !str(d.dept, 0, 60) || !str(d.desig, 0, 120) || !str(d.reportsTo, 0, 80)) return 'text field'
  if (!['Karachi factory', 'Office', 'Remote'].includes(String(d.location)) || !['Full time', 'Part time', 'Contract', 'Piece rate'].includes(String(d.employmentType)) || d.workplaceType !== 'On site') return 'location, type or workplace'
  if (!int(d.vacancies, 1, 999) || !str(d.shift, 0, 60)) return 'vacancies or shift'
  const day = (s: unknown) => typeof s === 'string' && (s === '' || DAY.test(s))
  if (!day(d.issueDate) || !day(d.closeDate) || !day(d.posted)) return 'a date'
  if (d.issueDate && d.closeDate && String(d.closeDate) < String(d.issueDate)) return 'closeDate before issueDate'
  if (typeof d.urgent !== 'boolean' || !str(d.description, 0, 4000)) return 'urgent or description'
  if (!list(d.responsibilities, 8) || !list(d.mustSkills, 20) || !list(d.niceSkills, 20) || !list(d.languages, 8) || !list(d.machines, 8) || !list(d.docsNeeded, 8) || !list(d.benefits, 10) || !list(d.sources ?? [], 8) || !list(d.rounds ?? [], 5)) return 'a list is too long'
  if (!Array.isArray(d.questions ?? []) || (d.questions as unknown[] | undefined ?? []).length > 5) return 'questions'
  if (!['No formal education', 'Primary', 'Matric', 'Intermediate', 'Bachelor', 'Master'].includes(String(d.education))) return 'education'
  if (!int(d.expMin, 0) || !int(d.expMax, 0) || (d.expMax as number) < (d.expMin as number) || !str(d.physical, 0, 200)) return 'experience or physical'
  const sMin = d.salaryMin ?? null, sMax = d.salaryMax ?? null
  if ((sMin !== null && !int(sMin, 0, 10000000)) || (sMax !== null && (!int(sMax, 0, 10000000) || (sMin !== null && sMax !== 0 && (sMax as number) < (sMin as number))))) return 'salary'
  if (d.grade !== undefined && !int(d.grade, 1, 5)) return 'grade'
  if (d.notes !== undefined && !str(d.notes, 0, 1000)) return 'notes'
  const nb = d.neededBy === undefined ? '' : d.neededBy
  if (!day(nb) || (nb !== '' && d.issueDate && String(nb) < String(d.issueDate))) return 'neededBy'
  if (!['Fixed salary', 'Piece rate'].includes(String(d.payType)) || typeof d.overtime !== 'boolean' || ![0, 1, 2, 3, 6].includes(d.probationMonths as number)) return 'pay type, overtime or probation'
  if (!str(d.reviewer ?? '', 0, 80) || typeof (d.autoReject ?? false) !== 'boolean') return 'reviewer or autoReject'
  if (!['Draft', 'Open', 'On hold', 'Closed', 'Filled'].includes(String(d.status))) return 'status'
  if (!str(d.createdBy, 0, 64) || !str(d.createdByName, 0, 80) || !int(d.createdAt, -Infinity) || !int(d.updatedAt, -Infinity) || !int(d.rev, -Infinity)) return 'stamps'
  if (d.status !== 'Draft' && !(String(d.dept).length >= 1 && d.posted !== '')) return 'a request that is not a draft needs a department and a posted date'
  return ''
}
const MOVES = /^(Draft>Open|Open>(On hold|Closed|Filled)|On hold>(Open|Closed|Filled)|Closed>(Open|Filled)|Filled>Open)$/

/** `existing` is the stored document (null for a create). */
export function openingRuleCheck(existing: Doc | null, next: Doc): string {
  if (!existing) {
    if (!['Draft', 'Open'].includes(String(next.status))) return 'a new request starts Draft or Open'
    if (next.rev !== 1) return 'rev must be 1 on create'
    return shapeOk(next)
  }
  if (next.rev !== (existing.rev as number) + 1) return 'rev must go up by one'
  const changed = [...new Set([...Object.keys(existing), ...Object.keys(next)])].filter((k) => !eq(existing[k], next[k]))
  if (changed.some((k) => ['ref', 'createdBy', 'createdByName', 'createdAt'].includes(k))) return 'ref and creator cannot change'
  if (existing.status !== next.status && !MOVES.test(existing.status + '>' + next.status)) return `status cannot go from ${existing.status} to ${next.status}`
  if (existing.status === 'Draft') return shapeOk(next)
  if (changed.some((k) => !['status', 'posted', 'updatedAt', 'rev', 'channels'].includes(k))) return 'only status, posted, updatedAt, rev and channels may change on a request that is not a draft (changed: ' + changed.join(', ') + ')'
  if (typeof next.posted !== 'string' || !DAY.test(next.posted) || !int(next.updatedAt, -Infinity)) return 'posted or updatedAt'
  const ch = next.channels ?? []
  if (!Array.isArray(ch) || ch.length > 10) return 'up to 10 channels'
  for (const c of ch) {
    const why = channelOk(c)
    if (why) return why
  }
  return ''
}
