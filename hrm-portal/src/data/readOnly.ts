// The QA test account (claude@groovy.op, role 'qa') sees every portal page and may change NOTHING. This is the data-layer half of that
// promise: a wrapper that lets reads through and refuses every write BEFORE it reaches the inner adapter (so before any network call),
// whatever the VITE_*_WRITE switches say. ScopedStore refuses first (its own write methods check Actor.readOnly), the screens hide the
// buttons, and firestore.rules refuse the same writes (isQa() is excluded from signedIn(); only isQaRead() lets QA read).
// ONE narrow exception (1 Jan 2027): a transaction that updates ONE employees/<id> record (detail fields only) and creates the activity row whose id it
// carries as `qaEditLog`. Nothing else: see `qaEditTxOk`. firestore.rules (qaEmpEdit) enforce the same shape on the server.
import { USER_DEFS } from '@/auth/userDefs'
import { DeniedError, type DataAdapter, type QueryOpts, type RawDoc, type Tx, type Where } from './types'

export const READ_ONLY_TEXT = 'This is the read-only test account. You can look at every page, but nothing can be saved or changed.'

/** The test account's own login name (the `u` its audit row must carry, as the rules require). */
export const QA_LOGIN = USER_DEFS.find((d) => d.role === 'qa')?.u ?? ''

/** The employee fields the test account may change (the same list as qaEmpEdit in firestore.rules). `qaEditLog` is the pointer to its audit row. */
export const QA_EMPLOYEE_EDIT_KEYS = [
  'name', 'designation', 'department', 'basicSalary', 'joinDate', 'phone', 'address', 'notes', 'k40UserId', 'shiftStart', 'shiftEnd', 'updatedAt', 'dateOfBirth', 'reportsTo',
  'office', 'paygrade', 'paygradeBasis', 'paygradeFrom', 'paygradeSetAt', 'paygradeSetBy',
] as const

type Staged = { op: 'set' | 'update'; collection: string; id: string; data: Record<string, unknown> }

/** true only for exactly [one employees update of allowed keys carrying a fresh log id] + [one activity row with that id, written under its own login name]. */
export function qaEditTxOk(staged: Staged[]): boolean {
  if (staged.length !== 2) return false
  const emp = staged.find((w) => w.op === 'update' && w.collection === 'employees')
  const log = staged.find((w) => w.op === 'set' && w.collection === 'activity')
  if (!emp || !log) return false
  const id = emp.data.qaEditLog
  if (typeof id !== 'string' || id.length < 10 || id.length > 40 || log.id !== id || !QA_LOGIN || log.data.u !== QA_LOGIN) return false
  return Object.keys(emp.data).every((k) => k === 'qaEditLog' || (QA_EMPLOYEE_EDIT_KEYS as readonly string[]).includes(k))
}

export class ReadOnlyError extends DeniedError {
  constructor(what = 'This change') {
    super(`${what} was not made. ${READ_ONLY_TEXT}`)
    this.name = 'ReadOnlyError'
  }
}

export function readOnlyAdapter(inner: DataAdapter): DataAdapter {
  const refuse = (op: string): never => {
    throw new ReadOnlyError(`The ${op}`)
  }
  return {
    get kind() {
      return inner.kind
    },
    get: (c: string, id: string): Promise<RawDoc | null> => inner.get(c, id),
    query: (c: string, w: Where[], o?: QueryOpts): Promise<RawDoc[]> => inner.query(c, w, o),
    async set(): Promise<void> {
      return refuse('save')
    },
    async add(): Promise<string> {
      return refuse('new record')
    },
    async update(): Promise<void> {
      return refuse('update')
    },
    // A transaction may only be the logged employee edit (qaEditTxOk). Its writes are held back until the body is done and checked, so a body that
    // stages anything else reaches the inner adapter with no write at all (it may have read, inside the inner transaction, and nothing more).
    async transact<T>(body: (tx: Tx) => Promise<T>, opts?: { collection?: string }): Promise<T> {
      return inner.transact(async (tx) => {
        const staged: Staged[] = []
        const r = await body({
          get: (c, id) => tx.get(c, id),
          set: (collection, id, data) => void staged.push({ op: 'set', collection, id, data }),
          update: (collection, id, data) => void staged.push({ op: 'update', collection, id, data }),
        })
        if (!qaEditTxOk(staged)) refuse('transaction')
        for (const w of staged) w.op === 'set' ? tx.set(w.collection, w.id, w.data) : tx.update(w.collection, w.id, w.data)
        return r
      }, opts)
    },
  }
}
