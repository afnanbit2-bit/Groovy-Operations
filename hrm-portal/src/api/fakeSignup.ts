// In-memory SignupApi for tests, screenshots and the localhost-only `?devsignup=fake`. Behaves like the server must: owner only,
// username rules and uniqueness repeated, code HR-dddd-cc from the no-look-alike alphabet (digits 2-9, letters minus I L O), 48 hours,
// shown once, locked after 5 wrong tries (the lock is set by the test through `__setWrongTries`; the real count lives on the server).
// Fake people only: none of this is real data.
import { checkUsername } from '@/logic/username'
import {
  SignupApiError, CODE_VALID_HOURS, MAX_WRONG_TRIES,
  type AddRequestInput, type ApprovalResult, type MatchRecord, type SignupApi, type SignupFlag, type SignupRequest, type SignupRole, type SignupStatus,
} from './signup'

const ALNUM = '23456789ABCDEFGHJKMNPQRSTUVWXYZ' // 31 symbols: digits 2-9 plus A-Z without I, L, O
const DIGITS = '23456789'

export function makeCode(rand: () => number = Math.random): string {
  const d = (set: string) => set[Math.floor(rand() * set.length)]
  return `HR-${d(DIGITS)}${d(DIGITS)}${d(DIGITS)}${d(DIGITS)}-${d(ALNUM)}${d(ALNUM)}`
}

const DIR: MatchRecord[] = [
  { employeeId: 'EMP-0231', name: 'Worker A', machineId: '0412', cnicLast6: '123456', mobileOnFile: '0300 0000000', department: 'Stitching', grade: 2, hasLogin: false },
  { employeeId: 'EMP-0240', name: 'Worker A', machineId: '0412', cnicLast6: '654321', mobileOnFile: '0311 1111111', department: 'Cutting', grade: 1, hasLogin: false },
  { employeeId: 'EMP-0232', name: 'Worker B', machineId: '0388', cnicLast6: '245781', mobileOnFile: '0301 2000001', department: 'Cutting', grade: 1, hasLogin: true },
  { employeeId: 'EMP-0233', name: 'Worker C Ali', machineId: '0457', cnicLast6: '318842', mobileOnFile: '0302 3000002', department: 'Fulfilment', grade: 2, hasLogin: false },
  { employeeId: 'EMP-0234', name: 'Worker D', machineId: '0301', cnicLast6: '402913', mobileOnFile: '0303 4000003', department: 'Stitching', grade: 3, hasLogin: false },
  { employeeId: 'EMP-0235', name: 'Worker E', machineId: '0299', cnicLast6: '517264', mobileOnFile: '0304 5000004', department: 'Quality Check', grade: 4, hasLogin: false },
  { employeeId: 'EMP-0242', name: 'Worker K', machineId: '0451', cnicLast6: '273820', mobileOnFile: '', department: 'Cutting', grade: 2, hasLogin: false },
  { employeeId: 'EMP-0244', name: 'Worker N', machineId: '0366', cnicLast6: '495042', mobileOnFile: '0313 4400012', department: 'Quality Check', grade: 3, hasLogin: false },
]
const TAKEN = ['ammar', 'afnan', 'mustafa', 'admin', 'test.worker']

const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase()
const fits = (r: MatchRecord, t: { machineId: string; cnicLast6: string }) => r.machineId === t.machineId && r.cnicLast6 === t.cnicLast6

function build(id: string, t: AddRequestInput, status: SignupStatus, requested: string, x: Partial<SignupRequest> = {}): SignupRequest {
  const candidates = DIR.filter((d) => d.machineId === t.machineId || d.cnicLast6 === t.cnicLast6)
  const flags: SignupFlag[] = []
  if (candidates.length > 1) flags.push('Ambiguous match')
  if (candidates.some((r) => r.hasLogin)) flags.push('Already has a login')
  if (candidates.length && norm(candidates[0].name) !== norm(t.name)) flags.push('Name differs')
  let pick = -1
  if (status === 'Approved' || status === 'Activated' || status === 'Expired') pick = 0
  else if (status === 'Pending' && candidates.length === 1 && fits(candidates[0], t)) pick = 0
  return { id, ...t, status, requested, candidates, flags, pick, role: '', username: '', decidedBy: '', decidedOn: '', rejectReason: '', wrongTries: 0, ...x }
}

export class FakeSignupApi implements SignupApi {
  private list_: SignupRequest[]
  private seq = 14
  readonly calls: string[] = []

  constructor(private readonly role: 'owner' | 'manager' | 'worker' = 'owner', private readonly rand: () => number = Math.random) {
    const O = { decidedBy: 'Ammar Shah' }
    const T = (name: string, machineId: string, cnicLast6: string, mobile: string): AddRequestInput => ({ name, machineId, cnicLast6, mobile })
    this.list_ = [
      build('SR-001', T('Worker A', '0412', '123456', '0300 0000000'), 'Pending', '17-12-2026'),
      build('SR-002', T('Worker B', '0388', '245781', '0301 2000001'), 'Pending', '17-12-2026'),
      build('SR-003', T('Worker C', '0457', '318842', '0302 3000002'), 'Pending', '16-12-2026'),
      build('SR-004', T('Worker E', '0299', '517264', '0304 5000004'), 'Pending', '16-12-2026'),
      build('SR-005', T('Worker D', '0301', '402913', '0303 4999999'), 'Approved', '15-12-2026', { ...O, decidedOn: '16-12-2026', username: 'worker.d', role: 'Supervisor' }),
      build('SR-008', T('Worker H', '0420', '999999', '0307 8000007'), 'Rejected', '11-12-2026', { ...O, decidedOn: '11-12-2026', rejectReason: 'CNIC digits do not match the record.' }),
      build('SR-011', T('Worker K', '0451', '273820', '0310 2200010'), 'Pending', '14-12-2026'),
      build('SR-014', T('Worker N', '0366', '495042', '0313 4400012'), 'Approved', '16-12-2026', { ...O, decidedOn: '16-12-2026', username: 'worker.n', role: 'Supervisor', wrongTries: MAX_WRONG_TRIES }),
    ]
  }

  private owner() {
    if (this.role !== 'owner') throw new SignupApiError('Only the owner can do that.', 403, 'forbidden')
  }
  private find(id: string) {
    const r = this.list_.find((x) => x.id === id)
    if (!r) throw new SignupApiError('Request not found.', 404, 'rejected')
    return r
  }
  private issue(r: SignupRequest): ApprovalResult {
    const rec = r.pick >= 0 ? r.candidates[r.pick] : null
    return {
      request: { ...r },
      code: makeCode(this.rand),
      username: r.username,
      expiresAt: new Date(Date.parse('2026-12-17T10:00:00Z') + CODE_VALID_HOURS * 3600e3).toISOString(),
      numberOnFile: rec?.mobileOnFile || '',
    }
  }

  async list() {
    this.calls.push('list')
    if (this.role === 'worker') throw new SignupApiError('Only owners and managers can see this.', 403, 'forbidden')
    return this.list_.map((r) => ({ ...r }))
  }
  async add(input: AddRequestInput) {
    this.calls.push('add')
    if (this.role === 'worker') throw new SignupApiError('Only owners and managers can do that.', 403, 'forbidden')
    this.seq++
    const r = build('SR-' + String(this.seq).padStart(3, '0'), input, 'Pending', '17-12-2026')
    this.list_.unshift(r)
    return { ...r }
  }
  async usernameAvailable(username: string, forId?: string) {
    this.calls.push('username-available')
    const used = [...TAKEN, ...this.list_.filter((r) => r.id !== forId && r.username).map((r) => r.username)]
    return checkUsername(username, used).ok
  }
  async approve(input: { id: string; employeeId: string; role: SignupRole; username: string }) {
    this.calls.push('approve')
    this.owner()
    const r = this.find(input.id)
    if (r.status !== 'Pending') throw new SignupApiError('Only a pending request can be approved.', 409)
    const idx = r.candidates.findIndex((c) => c.employeeId === input.employeeId)
    if (idx < 0) throw new SignupApiError('That employee record does not fit this request.', 409)
    if (r.candidates[idx].hasLogin) throw new SignupApiError('This employee already has an account.', 409)
    if (!(await this.usernameAvailable(input.username, r.id))) throw new SignupApiError('That username is not available.', 409)
    Object.assign(r, { status: 'Approved', pick: idx, role: input.role, username: input.username, decidedBy: 'Ammar Shah', decidedOn: '17-12-2026', wrongTries: 0 })
    return this.issue(r)
  }
  async reject(input: { id: string; reason: string }) {
    this.calls.push('reject')
    this.owner()
    const r = this.find(input.id)
    if (!input.reason.trim()) throw new SignupApiError('A reason is required.', 400)
    Object.assign(r, { status: 'Rejected', pick: -1, decidedBy: 'Ammar Shah', decidedOn: '17-12-2026', rejectReason: input.reason.trim() })
    return { ...r }
  }
  async regenerate(input: { id: string }) {
    this.calls.push('regenerate')
    this.owner()
    const r = this.find(input.id)
    if (r.status !== 'Approved' && r.status !== 'Expired') throw new SignupApiError('Nothing to regenerate.', 409)
    Object.assign(r, { status: 'Approved', wrongTries: 0, decidedOn: '17-12-2026' })
    return this.issue(r)
  }
}
