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
export type SignupRole = 'Worker' | 'Supervisor' | 'Manager'

export const SIGNUP_STATUSES: SignupStatus[] = ['Pending', 'Approved', 'Rejected', 'Activated', 'Expired']
export const SIGNUP_FLAGS: SignupFlag[] = ['Ambiguous match', 'Already has a login', 'Name differs']
export const SIGNUP_ROLES: SignupRole[] = ['Worker', 'Supervisor', 'Manager']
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
  approve(input: { id: string; employeeId: string; role: SignupRole; username: string }): Promise<ApprovalResult>
  reject(input: { id: string; reason: string }): Promise<SignupRequest>
  regenerate(input: { id: string }): Promise<ApprovalResult>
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
    return (await this.call<{ requests: SignupRequest[] }>('list')).requests
  }
  async add(input: AddRequestInput) {
    return (await this.call<{ request: SignupRequest }>('add', { ...input })).request
  }
  async usernameAvailable(username: string, forRequestId?: string) {
    return (await this.call<{ available: boolean }>('username-available', { username, id: forRequestId })).available === true
  }
  approve(input: { id: string; employeeId: string; role: SignupRole; username: string }) {
    return this.call<ApprovalResult>('approve', input)
  }
  async reject(input: { id: string; reason: string }) {
    return (await this.call<{ request: SignupRequest }>('reject', input)).request
  }
  regenerate(input: { id: string }) {
    return this.call<ApprovalResult>('regenerate', input)
  }
}
