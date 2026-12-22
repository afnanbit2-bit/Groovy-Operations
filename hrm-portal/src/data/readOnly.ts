// The QA test account (claude@groovy.op, role 'qa') sees every portal page and may change NOTHING. This is the data-layer half of that
// promise: a wrapper that lets reads through and refuses every write BEFORE it reaches the inner adapter (so before any network call),
// whatever the VITE_*_WRITE switches say. ScopedStore refuses first (its own write methods check Actor.readOnly), the screens hide the
// buttons, and firestore.rules refuse the same writes (isQa() is excluded from signedIn(); only isQaRead() lets QA read).
import { DeniedError, type DataAdapter, type QueryOpts, type RawDoc, type Tx, type Where } from './types'

export const READ_ONLY_TEXT = 'This is the read-only test account. You can look at every page, but nothing can be saved or changed.'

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
    async remove(): Promise<void> {
      return refuse('delete')
    },
    // A transaction is refused outright, before it starts: even one that only reads is not needed by a read-only person.
    async transact<T>(_body: (tx: Tx) => Promise<T>): Promise<T> {
      return refuse('transaction')
    },
  }
}
