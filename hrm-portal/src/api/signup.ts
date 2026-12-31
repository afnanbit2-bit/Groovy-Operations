// Sign-up Requests API: the typed client interface the HR screens use. APPROVAL IS NEVER DONE IN THE BROWSER. Every write below is a
// request to a server function that must (a) verify the caller's Firebase ID token, (b) check the caller is the OWNER (Ammar, per the
// auth plan: "he approves sign-ups himself"), (c) repeat every validation (username rules, uniqueness, one active record per machine
// ID and CNIC), and (d) own `signup_requests`, `user_accounts` and the activation code (stored hashed only). The UI hides buttons
// from non-owners for clarity, and that is all it does.
//
// STATUS: the server side does not exist in this branch (see config/flags.ts). The ENDPOINT below is a PROPOSAL following the
// repo's existing pattern (one function, `action` in a POST body, bearer ID token, like netlify/functions/passkey.js). The sign-up
// thread owns the final path and shapes; change SIGNUP_ENDPOINT and the mappers here when they land. Shapes follow the approved
// mock (portal-mock/screens-e.js), whose field names are shared with the sign-in thread.

export const SIGNUP_ENDPOINT = '/.netlify/functions/signup-admin'

export type SignupStatus = 'Pending' | 'Approved' | 'Rejected' | 'Activated' | 'Expired'
export type SignupFlag = 'Ambiguous match' | 'Already has a login' | 'Name differs'
// Lowercase = the value the server accepts (netlify/lib/signup-core.js ROLE_TEMPLATES). Keep the two lists identical.
export type SignupRole = 'worker' | 'viewer' | 'store' | 'packing' | 'fulfillment'

export const SIGNUP_STATUSES: SignupStatus[] = ['Pending', 'Approved', 'Rejected', 'Activated', 'Expired']
export const SIGNUP_FLAGS: SignupFlag[] = ['Ambiguous match', 'Already has a login', 'Name differs']
export const SIGNUP_ROLES: SignupRole[] = ['worker', 'viewer', 'store', 'packing', 'fulfillment']
export const SIGNUP_ROLE_LABELS: Record<SignupRole, string> = { worker: 'Worker', viewer: 'Viewer', store: 'Store', packing: 'Packing', fulfillment: 'Fulfilment' }
export const DEFAULT_SIGNUP_ROLE: SignupRole = 'worker'
export const CODE_VALID_HOURS = 48
export const MAX_WRONG_TRIES = 5
/** Complete activation code, canonical form (auth-plan.md section 20): HR-dddd-cc. */
export const CODE_RE = /^HR-[0-9]{4}-[A-Z0-9]{2}$/

/** One active employee record that fits a request on machine ID or CNIC (server-side match; only the last 6 CNIC digits travel). */
export interface MatchRecord {
  employeeId: string
  name: string
  machineId: string
  cnicLast6: string
  mobileOnFile: string
  department: string
  grade: number
  hasLogin: boolean
  /** Why hasLogin is true: a sign-up account (with its created date) or a built-in login. Null when there is no login. */
  login?: LoginReason | null
  /** A username sits on the employee record but it is not a login. */
  usernamePrefilled?: boolean
}

export interface LoginReason {
  source: 'signup' | 'builtin'
  username: string
  /** Epoch ms; sign-up accounts only. */
  createdAt: number | null
}

/** One row of the read-only Logins list (netlify/functions/signup-admin.js `logins`). No password data, no personal fields. */
export interface LoginRow {
  source: 'signup' | 'builtin'
  username: string
  name: string
  employeeId: string
  machineId: string
  department: string
  role: string
  createdAt: number | null
  /** Only what user_accounts really carries ('active'); empty for built-in logins. */
  status: string
}
export interface NoLoginRow {
  employeeId: string
  name: string
  machineId: string
  department: string
  joinDate: string
  usernamePrefilled: boolean
}
export interface LoginsData {
  logins: LoginRow[]
  noLogin: NoLoginRow[]
}

export interface SignupRequest {
  id: string
  name: string
  machineId: string
  cnicLast6: string
  mobile: string
  status: SignupStatus
  /** dd-mm-yyyy, as the mock shows it. */
  requested: string
  candidates: MatchRecord[]
  flags: SignupFlag[]
  /** Index into `candidates` the server linked, or -1. */
  pick: number
  role: SignupRole | ''
  username: string
  decidedBy: string
  decidedOn: string
  rejectReason: string
  wrongTries: number
}

export interface AddRequestInput {
  name: string
  machineId: string
  cnicLast6: string
  mobile: string
}

/** `roles` (ids of js/roles-core.js) is left out altogether when none is ticked or the roles area is off: the request is then exactly the older one. */
export interface ApproveInput {
  id: string
  employeeId: string
  role: SignupRole
  username: string
  roles?: string[]
}

export interface ApprovalResult {
  request: SignupRequest
  /** The ONLY time the code is returned. The server keeps a hash. */
  code: string
  username: string
  expiresAt: string
  /** Number from the employee record, never the number the worker typed. Empty when none is on file. */
  numberOnFile: string
}

export interface SignupApi {
  list(): Promise<SignupRequest[]>
  add(input: AddRequestInput): Promise<SignupRequest>
  /** Server-side availability: unique ignoring case against accounts, employees.username and other requests. */
  usernameAvailable(username: string, forRequestId?: string): Promise<boolean>
  approve(input: ApproveInput): Promise<ApprovalResult>
  reject(input: { id: string; reason: string }): Promise<SignupRequest>
  regenerate(input: { id: string }): Promise<ApprovalResult>
  /** Owner only, read only: who already has a login and where it came from. */
  logins(): Promise<LoginsData>
}

const SERVER_STATUS: Record<string, SignupStatus> = { pending: 'Pending', approved: 'Approved', activating: 'Approved', activated: 'Activated', rejected: 'Rejected', expired: 'Expired' }
const pad2 = (n: number) => String(n).padStart(2, '0')
function dmy(v: unknown): string {
  if (typeof v === 'string') return v
  if (typeof v !== 'number' || !isFinite(v)) return ''
  const d = new Date(v)
  return `${pad2(d.getDate())}-${pad2(d.getMonth() + 1)}-${d.getFullYear()}`
}
const str = (v: unknown) => (v == null ? '' : String(v))

function normLogin(v: unknown): LoginReason | null {
  if (!v || typeof v !== 'object') return null
  const x = v as Record<string, unknown>
  if (x.source !== 'signup' && x.source !== 'builtin') return null
  return { source: x.source, username: str(x.username), createdAt: typeof x.createdAt === 'number' && isFinite(x.createdAt) ? x.createdAt : null }
}

/** The server reply of the `logins` action, cleaned so a half-filled row cannot blank the screen. Only the known fields are kept. */
export function normalizeLogins(raw: unknown): LoginsData {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const arr = (a: unknown) => (Array.isArray(a) ? a.filter((r) => r && typeof r === 'object') as Array<Record<string, unknown>> : [])
  return {
    logins: arr(v.logins).map((r) => ({
      source: r.source === 'builtin' ? 'builtin' : 'signup', username: str(r.username), name: str(r.name), employeeId: str(r.employeeId), machineId: str(r.machineId),
      department: str(r.department), role: str(r.role), createdAt: typeof r.createdAt === 'number' && isFinite(r.createdAt) ? r.createdAt : null, status: str(r.status),
    })),
    noLogin: arr(v.noLogin).map((r) => ({ employeeId: str(r.employeeId), name: str(r.name), machineId: str(r.machineId), department: str(r.department), joinDate: str(r.joinDate), usernamePrefilled: r.usernamePrefilled === true })),
  }
}

/**
 * One request as the screens need it, from EITHER shape: the portal shape (fake API, mock) or the real server view
 * (netlify/functions/signup-admin.js `view()`: lowercase status, `flags` an OBJECT, `matchedEmployees` instead of `candidates`,
 * ms timestamps, null username/role). Never throws and never returns a missing array, so a half-filled record cannot blank the screen.
 */
export function normalizeRequest(raw: unknown): SignupRequest {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const fl = v.flags
  const flagObj = fl && typeof fl === 'object' && !Array.isArray(fl) ? (fl as Record<string, unknown>) : {}
  let candidates: MatchRecord[]
  if (Array.isArray(v.candidates)) candidates = v.candidates.filter((c) => c && typeof c === 'object').map((c) => {
    const x = c as Partial<MatchRecord>
    return { employeeId: str(x.employeeId), name: str(x.name), machineId: str(x.machineId), cnicLast6: str(x.cnicLast6), mobileOnFile: str(x.mobileOnFile), department: str(x.department), grade: Number(x.grade) || 0, hasLogin: !!x.hasLogin, login: normLogin(x.login), usernamePrefilled: x.usernamePrefilled === true }
  })
  else candidates = (Array.isArray(v.matchedEmployees) ? v.matchedEmployees : []).filter((m) => m && typeof m === 'object').map((m) => {
    const x = m as Record<string, unknown>
    // The server matched on machine ID + CNIC last 6 before listing this employee and says whether the CNIC tail still agrees
    // (`cnicMatches`; the CNIC itself never leaves the server). When it does, show the request's own typed digits so the row reads as a match.
    return { employeeId: str(x.id), name: str(x.name), machineId: str(x.k40UserId), cnicLast6: x.cnicMatches === true ? str(v.cnicLast6) : '', mobileOnFile: str(x.sendTo), department: str(x.department), grade: 0, hasLogin: typeof x.hasLogin === 'boolean' ? x.hasLogin : !!flagObj.alreadyHasLogin, login: normLogin(x.login), usernamePrefilled: x.usernamePrefilled === true }
  })
  let flags: SignupFlag[]
  if (Array.isArray(fl)) flags = fl.filter((f): f is SignupFlag => SIGNUP_FLAGS.includes(f as SignupFlag))
  else {
    flags = []
    if (flagObj.ambiguous) flags.push('Ambiguous match')
    if (flagObj.alreadyHasLogin) flags.push('Already has a login')
    if (flagObj.nameDiffers) flags.push('Name differs')
  }
  const raws = str(v.status)
  let status: SignupStatus = SIGNUP_STATUSES.includes(raws as SignupStatus) ? (raws as SignupStatus) : SERVER_STATUS[raws.toLowerCase()] || 'Pending'
  if (status === 'Approved' && v.expired === true && v.used !== true) status = 'Expired'
  const empId = str(v.employeeId)
  let pick = typeof v.pick === 'number' ? v.pick : -1
  if (typeof v.pick !== 'number' && empId) pick = candidates.findIndex((c) => c.employeeId === empId)
  // A pending request with exactly one candidate starts with that candidate chosen; HR can still see and change it. Zero candidates stays -1.
  else if (typeof v.pick !== 'number' && candidates.length === 1 && status === 'Pending') pick = 0
  const role = str(v.role)
  return {
    id: str(v.id), name: str(v.name), machineId: str(v.machineId), cnicLast6: str(v.cnicLast6), mobile: str(v.mobile),
    status, requested: dmy(v.requested ?? v.createdAt), candidates, flags, pick: pick < candidates.length ? pick : -1,
    role: SIGNUP_ROLES.find((x) => x === role.toLowerCase()) ?? '',
    username: str(v.username), decidedBy: str(v.decidedBy), decidedOn: dmy(v.decidedOn ?? v.decidedAt), rejectReason: str(v.rejectReason),
    wrongTries: Number(v.wrongTries) || (v.locked === true ? MAX_WRONG_TRIES : 0),
  }
}

export class SignupApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** 'not-deployed' when the endpoint does not exist (404/405/network), so the UI can say so plainly. */
    readonly kind: 'not-deployed' | 'forbidden' | 'rejected' | 'network' = 'rejected',
  ) {
    super(message)
    this.name = 'SignupApiError'
  }
}

/** The real client. Used only when the flag is `live`. */
export class HttpSignupApi implements SignupApi {
  constructor(
    private readonly getToken: () => Promise<string | null>,
    private readonly fetchFn: typeof fetch = (...a) => fetch(...a),
    private readonly endpoint = SIGNUP_ENDPOINT,
  ) {}

  private async call<T>(action: string, body: Record<string, unknown> = {}): Promise<T> {
    const token = await this.getToken()
    if (!token) throw new SignupApiError('Not signed in.', 401, 'forbidden')
    let res: Response
    try {
      res = await this.fetchFn(this.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action, ...body }),
        credentials: 'same-origin',
      })
    } catch {
      throw new SignupApiError('Could not reach the server.', 0, 'network')
    }
    if (res.status === 404 || res.status === 405) throw new SignupApiError('The sign-up service is not deployed yet.', res.status, 'not-deployed')
    if (res.status === 401 || res.status === 403) throw new SignupApiError('Only the owner can do that.', res.status, 'forbidden')
    let data: unknown = null
    try {
      data = await res.json()
    } catch {
      /* non-JSON body */
    }
    if (!res.ok) {
      const msg = data && typeof data === 'object' && 'error' in data ? String((data as { error: unknown }).error) : `Request failed (${res.status}).`
      throw new SignupApiError(msg, res.status, 'rejected')
    }
    return data as T
  }

  async list() {
    const res = await this.call<{ requests?: unknown }>('list')
    return (Array.isArray(res?.requests) ? res.requests : []).map(normalizeRequest)
  }
  async logins() {
    return normalizeLogins(await this.call<unknown>('logins'))
  }
  async add(input: AddRequestInput) {
    return normalizeRequest((await this.call<{ request: unknown }>('add', { ...input })).request)
  }
  async usernameAvailable(username: string, forRequestId?: string) {
    return (await this.call<{ available: boolean }>('username-available', { username, id: forRequestId })).available === true
  }
  async approve(input: ApproveInput) {
    return this.issued(await this.call<Record<string, unknown>>('approve', { requestId: input.id, ...input }), input.id)
  }
  async reject(input: { id: string; reason: string }) {
    return normalizeRequest((await this.call<{ request: unknown }>('reject', { requestId: input.id, ...input })).request ?? { id: input.id, status: 'rejected', rejectReason: input.reason })
  }
  async regenerate(input: { id: string }) {
    return this.issued(await this.call<Record<string, unknown>>('regenerate', { requestId: input.id, ...input }), input.id)
  }

  /** approve/regenerate reply with {code, username, expiresAt, sendTo}; the request itself is read back with a list call. */
  private async issued(res: Record<string, unknown>, id: string): Promise<ApprovalResult> {
    if (res && typeof res.code === 'string' && res.request) return { ...(res as unknown as ApprovalResult), request: normalizeRequest(res.request) }
    const request = (await this.list()).find((r) => r.id === id) ?? normalizeRequest({ id, status: 'approved', username: res?.username })
    return { request, code: str(res?.code), username: str(res?.username) || request.username, expiresAt: str(res?.expiresAt), numberOnFile: str(res?.sendTo) }
  }
}
