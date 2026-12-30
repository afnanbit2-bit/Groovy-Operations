/* netlify/lib/cmd-core.js: the generic server-command pipeline (master plan C3 / C8), shared by every money command.
   authenticate (the caller: an ID token already verified into a uid)
   -> authorize (the LIVE user document is read now; token claims are never used for rights)
   -> replay check (same actor + command + input + request id returns the stored result)
   -> ONE transaction: precondition (expectedVersion), validation, the business write, the audit row and the request record together
   -> respond.
   A refusal writes an audit-only row and never touches an existing request record, so a stored OK survives any later refusal.
   No Firebase import here: `db` is the Admin SDK Firestore the caller hands in (the HRM database, as netlify/lib/hrm-firestore.js picks it).

   A command definition: { name, authorize(user) -> null | {code, reason}, validateInput(input) -> null | reason,
                           execute(tx, ctx) -> {result, before, after}  (reads first, then writes; throws CmdRefusal to refuse) }.
   deps: { db, loadUser(uid) -> doc|null, now() -> ms, auditCollection, requestCollection, beforeAuditWrite?(tx) }.
   beforeAuditWrite runs inside the transaction after the business writes and before the audit write: tests throw from it to prove a
   real rollback; production never sets it. */
'use strict';
const crypto = require('crypto');

class CmdRefusal extends Error {
  constructor(code, reason) { super(reason); this.code = code; this.reason = reason; }
}

const REQUEST_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

/** Canonical JSON: object keys sorted, so the same input hashes the same whatever order the client sent it. */
function canon(v) {
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}
const hashOf = (obj) => crypto.createHash('sha256').update(canon(obj)).digest('hex');

/** Firestore gave up on a contended transaction (ABORTED, or on the emulator INVALID_ARGUMENT "Transaction is invalid or closed" after its own
    retries): nothing was committed, so running the whole pipeline step again is safe, and if a commit did land, the replay check answers it. */
const isContention = (e) => !!e && (e.code === 10 || e.code === 'aborted' || (e.code === 3 && /invalid or closed/i.test(String(e.message))));
const MAX_ATTEMPTS = 4;

const refusal = (outcome, reason) => ({ ok: false, outcome, reason });

/** What a stored request record means for a new call by `actor` with `inputHash`. */
function judgeStored(stored, actor, command, inputHash) {
  if (stored.actor !== actor) return refusal('CONFLICT', 'This request id belongs to another request.');
  if (stored.command !== command || stored.inputHash !== inputHash) return refusal('ID_REUSED', 'This request id was already used for different input. Use a new request id.');
  return { ok: true, outcome: 'OK', replay: true, result: stored.result };
}

async function writeRefusalAudit(deps, row) {
  try {
    await deps.db.collection(deps.auditCollection).doc().create(row);
  } catch (e) {
    console.error('[cmd-core] audit-only write failed:', (e && e.message) || e); // the refusal itself still goes back to the caller
  }
}

/** @returns {Promise<{ok:true,outcome:'OK',replay:boolean,result:object}|{ok:false,outcome:string,reason:string}>} */
async function runCommand(def, envelope, actorUid, deps) {
  const at = deps.now();
  const env = envelope && typeof envelope === 'object' ? envelope : {};
  const requestId = typeof env.requestId === 'string' ? env.requestId : null;
  const base = { requestId, actor: String(actorUid || ''), command: def.name, at };
  const refuse = async (outcome, reason, extra) => {
    await writeRefusalAudit(deps, Object.assign({}, base, { outcome, before: null, after: null, reason }, extra || {}));
    return refusal(outcome, reason);
  };

  if (!actorUid) return refuse('NOT_ALLOWED', 'No signed-in user.');
  // authorize: the live document, read now
  let user = null;
  try { user = await deps.loadUser(actorUid); } catch (e) { console.error('[cmd-core] loadUser failed:', (e && e.message) || e); return refuse('NOT_ALLOWED', 'The account could not be checked.'); }
  const denied = def.authorize(user);
  if (denied) return refuse(denied.code || 'NOT_ALLOWED', denied.reason || 'Not allowed.');

  if (env.command !== def.name) return refuse('INVALID', 'Wrong command.');
  if (!requestId || !REQUEST_ID_RE.test(requestId)) return refuse('INVALID', 'requestId must be 8 to 64 letters, digits, - or _.');
  if (typeof env.expectedVersion !== 'string' || !env.expectedVersion) return refuse('INVALID', 'expectedVersion is required.');
  if (!env.input || typeof env.input !== 'object' || Array.isArray(env.input)) return refuse('INVALID', 'input must be an object.');
  const bad = def.validateInput(env.input);
  if (bad) return refuse('INVALID', bad);

  const inputHash = hashOf({ command: def.name, input: env.input, expectedVersion: env.expectedVersion });
  const reqRef = deps.db.collection(deps.requestCollection).doc(requestId);

  // replay check, before any precondition: a retry must get its first answer even though the loan has moved on since
  const first = await reqRef.get();
  if (first.exists) {
    const j = judgeStored(first.data(), base.actor, def.name, inputHash);
    if (j.ok) return j;
    return refuse(j.outcome, j.reason);
  }

  const body = async (tx) => {
    // The record is read INSIDE the transaction too: a second submit of the same request id racing this one is serialised by Firestore
    // (one of the two retries), and the loser finds the winner's record here instead of writing a second time.
    const again = await tx.get(reqRef);
    if (again.exists) return judgeStored(again.data(), base.actor, def.name, inputHash);
    const ctx = { db: deps.db, user, uid: base.actor, input: env.input, expectedVersion: env.expectedVersion, now: at, requestId };
    // A refusal is RETURNED, not thrown: a transaction the server already aborted (contention) and then rolls back for a thrown error
    // comes out of the SDK as "Transaction is invalid or closed" (seen on the emulator under concurrent submits), hiding the refusal.
    // Returned, it ends as an empty commit, and an aborted one is simply retried. execute() must refuse BEFORE it writes.
    let done;
    try { done = await def.execute(tx, ctx); } catch (e) { if (e instanceof CmdRefusal) return refusal(e.code, e.reason); throw e; }
    if (deps.beforeAuditWrite) await deps.beforeAuditWrite(tx);
    tx.create(deps.db.collection(deps.auditCollection).doc('ok_' + requestId), Object.assign({}, base, { outcome: 'OK', before: done.before, after: done.after, reason: '' }));
    tx.create(reqRef, { requestId, actor: base.actor, command: def.name, inputHash, result: done.result, at });
    return { ok: true, outcome: 'OK', replay: false, result: done.result };
  };
  // Any other thrown error is a real failure (including an injected fault): nothing was written, the caller sees an error and may retry.
  let outcome;
  for (let attempt = 1; !outcome; attempt++) {
    try { outcome = await deps.db.runTransaction(body); }
    catch (e) {
      if (!isContention(e) || attempt >= MAX_ATTEMPTS) throw e;
      if (deps.onRetry) deps.onRetry(attempt, e);
      await new Promise((r) => setTimeout(r, 20 * attempt + Math.floor(Math.random() * 30)));
    }
  }
  if (!outcome.ok) return refuse(outcome.outcome, outcome.reason);
  return outcome;
}

module.exports = { runCommand, CmdRefusal, hashOf, canon, REQUEST_ID_RE };
