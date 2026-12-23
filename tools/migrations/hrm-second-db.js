#!/usr/bin/env node
/* tools/migrations/hrm-second-db.js: copy the HRM collections from one Firestore database to another (second-database plan,
   groovy-project-files/hrm/second-db/PLAN.md and RUNBOOK.md). Run by a HUMAN; nothing in the repo runs it.

     node tools/migrations/hrm-second-db.js --project <id> [--source-db '(default)'] [--target-db hrm-db] MODE

   MODE (exactly one; the default is --dry-run):
     --dry-run   counts per collection on the source (and on the target, when it exists). Writes nothing.
     --copy      source -> target. Same doc ids, set (create or overwrite), batches of <= 400 (also capped by size), each batch retried,
                 resumable: a checkpoint file (outside the repo) records the last doc id of every collection. Needs --project and --yes.
     --verify    reads both sides: per collection the counts, plus the doc IDS that are missing on the target, differ (SHA-256 of the
                 canonicalised data) or exist only on the target. Prints counts and ids ONLY, never a field value. Exit 2 on any difference.
     --reverse   target -> source (rollback: put what was written to the new database back). Needs --project, --yes AND --yes-reverse.
                 Overwrites docs with the same id in the source; never deletes a source doc that has no counterpart.
   Other options: --collections a,b (a subset of HRM_MOVED_COLLECTIONS), --batch-size N (1..400), --checkpoint FILE (default under
   ~/.groovy-migrations/), --restart (ignore an existing checkpoint), --help.

   Safety (each has a test in tests/hrm-db-migration.test.js):
     · refuses a target database equal to the source; --copy also refuses the (default) database as target (that is --reverse's job);
     · never deletes anything, on either side (the store interface has no delete method);
     · --copy / --reverse refuse without an explicit --project and --yes; --reverse also needs --yes-reverse;
     · the checkpoint must live outside the repository and must belong to the same project / source / target / direction;
     · output holds collection names, counts, doc ids and error CODES only. No field value is ever printed, logged or checkpointed.
   Notes: a reference field is rebuilt against the database it is written to. The Admin SDK cannot tell an integer from a whole-number
   double, so such a double is stored back as an integer (the app and the rules already treat them alike: `is number`). Sub-collections
   are not copied; firestore.rules has none under these collections (checked 22 Dec 2026).
   Exit codes: 0 fine, 1 stopped with a message (nothing half-done: every batch is atomic and the checkpoint says where it stopped),
   2 --verify found a difference. */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseArgs, credentialsNote, sha256, stable, mkdirp } = require('./lib/common');

const REPO = path.resolve(__dirname, '..', '..');

// The 22 collections that already exist and move. The NEW collections (announcements, kiosk_requests, loan_requests, loan_limits,
// purchase_prices ...) start life in the HRM database and are never migrated.
const HRM_MOVED_COLLECTIONS = Object.freeze([
  'employees', 'payslips', 'payroll_runs', 'hrm_policies', 'hrm_policy_public', 'hrm_public', 'leave_adjustments',
  'hrm_discounts', 'increment_logs', 'staff_directory', 'employee_purchases', 'pay_rates', 'piece_paid',
  'advance_requests', 'loans', 'policy_change_log', 'attendance_excuses', 'overtime_approvals',
  'attendance_corrections', 'leave_requests', 'employee_exits', 'attendance_requests'
]);

const DEFAULT_DB = '(default)';
const MAX_BATCH_DOCS = 400;            // Firestore allows 500 writes per batch
const MAX_BATCH_BYTES = 8 * 1024 * 1024; // the request limit is 10 MiB; leave room
const MAX_ATTEMPTS = 5;
const LIST_CAP = 200;                  // ids printed per category in --verify
const NON_RETRYABLE = new Set([3, 5, 6, 7, 9, 11, 12, 16, 'invalid-argument', 'permission-denied', 'failed-precondition', 'unauthenticated', 'not-found', 'already-exists', 'out-of-range', 'unimplemented']);

// An error whose message WE wrote (no data in it). Any other error is reported by its code only.
const fail = (m) => Object.assign(new Error(m), { safe: true });

const normDb = (s) => (s === 'default' ? DEFAULT_DB : s);
// Shape check only. Firestore itself decides the real rules (its docs say 4-63 characters, hypothesis unverified from here: 'hrm' has 3).
const isDbId = (s) => s === DEFAULT_DB || /^[a-z][a-z0-9-]{1,61}[a-z0-9]$/.test(s);

// ── canonical hash ───────────────────────────────────────────────────────────
// SHA-256 of the tagged JSON form (types kept: a Timestamp is not a string), keys sorted, so the hash does not depend on property
// order or on which database a reference was read from. `portable` is the store's toPortable().
const canonicalHash = (portable) => sha256(stable(portable));

// ── errors and output: codes only ─────────────────────────────────────────────
// Firestore error messages can quote paths or field names; only the numeric/string CODE is ever shown.
function errCode(e) { return e && e.code !== undefined && e.code !== null ? String(e.code) : (e && e.name) || 'error'; }
const retryable = (e) => !(e && e.code !== undefined && NON_RETRYABLE.has(e.code));

async function withRetry(fn, deps, what, out) {
  let last;
  for (let i = 1; i <= MAX_ATTEMPTS; i++) {
    try { return await fn(); }
    catch (e) {
      last = e;
      if (!retryable(e) || i === MAX_ATTEMPTS) break;
      out('  retry ' + i + '/' + (MAX_ATTEMPTS - 1) + ' after ' + what + ' failed (code ' + errCode(e) + ')');
      await deps.sleep(Math.min(8000, 250 * Math.pow(2, i)));
    }
  }
  const err = fail(what + ' failed (code ' + errCode(last) + ')');
  err.code = last && last.code;
  throw err;
}

// ── arguments and guards ──────────────────────────────────────────────────────
const BOOLS = ['dry-run', 'copy', 'verify', 'reverse', 'yes', 'yes-reverse', 'restart', 'help'];
const KNOWN = new Set(BOOLS.concat(['project', 'source-db', 'target-db', 'collections', 'batch-size', 'checkpoint', '_']));

function plan(argv) {
  const a = parseArgs(argv, { bool: BOOLS });
  const unknown = Object.keys(a).filter((k) => !KNOWN.has(k));
  if (unknown.length) throw fail('unknown option(s): ' + unknown.map((k) => '--' + k).join(' ') + '. Try --help.');
  if (a._.length) throw fail('unexpected argument "' + a._[0] + '". Try --help.');
  if (a.help) return { help: true };

  const modes = ['dry-run', 'copy', 'verify', 'reverse'].filter((m) => a[m] === true);
  if (a['dry-run'] === false) throw fail('--dry-run=false is not a mode. Choose --copy, --verify or --reverse.');
  if (modes.length > 1) throw fail('choose ONE mode, got: ' + modes.map((m) => '--' + m).join(' '));
  const mode = modes[0] || 'dry-run';

  const project = typeof a.project === 'string' ? a.project : '';
  if (!project) throw fail('--project <firestore project id> is required (it is never guessed).');
  if (!/^[a-z0-9][a-z0-9-]{2,62}$/.test(project)) throw fail('--project "' + project + '" is not a valid project id.');

  const sourceDb = normDb(a['source-db'] === undefined ? DEFAULT_DB : a['source-db']);
  const targetDb = normDb(a['target-db'] === undefined ? 'hrm-db' : a['target-db']);
  if (typeof sourceDb !== 'string' || !isDbId(sourceDb)) throw fail('--source-db is not a valid database id.');
  if (typeof targetDb !== 'string' || !isDbId(targetDb)) throw fail('--target-db is not a valid database id.');
  if (sourceDb === targetDb) throw fail('Refusing: the source and target database are the same ("' + sourceDb + '").');

  if (mode === 'copy' && targetDb === DEFAULT_DB) {
    throw fail('Refusing --copy into the (default) database. Copy goes into a named database; --reverse is the way back.');
  }
  if (mode === 'copy' || mode === 'reverse') {
    if (a.yes !== true) throw fail('--' + mode + ' writes to Firestore: add --yes (and check --project, --source-db, --target-db first).');
  }
  if (mode === 'reverse' && a['yes-reverse'] !== true) {
    throw fail('--reverse overwrites documents in "' + sourceDb + '" with the ones in "' + targetDb + '": add --yes-reverse to confirm.');
  }
  if (mode !== 'reverse' && a['yes-reverse'] === true) throw fail('--yes-reverse only goes with --reverse.');

  let collections = HRM_MOVED_COLLECTIONS.slice();
  if (a.collections !== undefined) {
    if (typeof a.collections !== 'string') throw fail('--collections needs a comma-separated list.');
    collections = a.collections.split(',').map((s) => s.trim()).filter(Boolean);
    const bad = collections.filter((c) => HRM_MOVED_COLLECTIONS.indexOf(c) < 0);
    if (!collections.length || bad.length) throw fail('--collections may only name moved collections' + (bad.length ? ' (not: ' + bad.join(', ') + ')' : '') + '.');
  }
  let batchSize = MAX_BATCH_DOCS;
  if (a['batch-size'] !== undefined) {
    batchSize = Number(a['batch-size']);
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > MAX_BATCH_DOCS) throw fail('--batch-size must be a whole number from 1 to ' + MAX_BATCH_DOCS + '.');
  }
  return { mode, project, sourceDb, targetDb, collections, batchSize, checkpoint: typeof a.checkpoint === 'string' ? a.checkpoint : '', restart: a.restart === true };
}

// ── checkpoint ────────────────────────────────────────────────────────────────
function insideRepo(p) {
  const rel = path.relative(REPO, path.resolve(p));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}
function checkpointPath(p, deps) {
  if (p.checkpoint) return path.resolve(p.checkpoint);
  const dir = path.join(deps.homedir, '.groovy-migrations');
  const dirTag = p.mode === 'reverse' ? 'reverse' : 'copy';
  return path.join(dir, 'hrm-second-db-' + p.project + '-' + p.sourceDb.replace(/[()]/g, '') + '-to-' + p.targetDb.replace(/[()]/g, '') + '-' + dirTag + '.json');
}
function loadCheckpoint(file, meta) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (e) { return null; }
  let cp;
  try { cp = JSON.parse(raw); } catch (e) { throw fail('The checkpoint file is not valid JSON: ' + file + ' (move it away or pass --restart).'); }
  if (!cp || cp.version !== 1 || cp.project !== meta.project || cp.source !== meta.source || cp.target !== meta.target || cp.direction !== meta.direction) {
    throw fail('The checkpoint ' + file + ' belongs to another run (project / databases / direction differ). Use another --checkpoint file or pass --restart.');
  }
  return cp;
}
function saveCheckpoint(file, cp) {
  mkdirp(path.dirname(file));
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cp, null, 1), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

// ── the work ──────────────────────────────────────────────────────────────────
async function doDryRun(p, src, tgt, out, deps) {
  out('Dry run: counts only. Nothing is written.');
  out('  collection'.padEnd(34) + ('source ' + p.sourceDb).padEnd(24) + 'target ' + p.targetDb);
  let st = 0, tt = 0;
  for (const c of p.collections) {
    const n = await withRetry(() => src.countDocs(c), deps, 'counting ' + c + ' on the source', out);
    let m = '?';
    try { m = await withRetry(() => tgt.countDocs(c), deps, 'counting ' + c + ' on the target', out); } catch (e) { m = 'unreadable'; }
    st += n; if (typeof m === 'number') tt += m;
    out('  ' + c.padEnd(32) + String(n).padEnd(24) + m);
  }
  out('  ' + 'TOTAL'.padEnd(32) + String(st).padEnd(24) + tt);
  return 0;
}

// Splits one page into batches of <= batchSize docs and <= MAX_BATCH_BYTES (an oversize single doc still goes alone).
function splitBatches(items, batchSize, maxBytes) {
  const batches = [];
  let cur = [], bytes = 0;
  for (const it of items) {
    if (cur.length && (cur.length >= batchSize || bytes + it.bytes > maxBytes)) { batches.push(cur); cur = []; bytes = 0; }
    cur.push(it); bytes += it.bytes;
  }
  if (cur.length) batches.push(cur);
  return batches;
}

async function doCopy(p, from, to, out, deps) {
  const direction = p.mode === 'reverse' ? 'reverse' : 'forward';
  const cpFile = checkpointPath(p, deps);
  if (insideRepo(cpFile)) throw fail('The checkpoint file must be OUTSIDE the repository (it would be published with the site): ' + cpFile);
  const meta = { project: p.project, source: p.sourceDb, target: p.targetDb, direction };
  let cp = p.restart ? null : loadCheckpoint(cpFile, meta);
  if (!cp) cp = Object.assign({ version: 1, startedAt: deps.now().toISOString(), collections: {} }, meta);
  out((direction === 'reverse' ? 'REVERSE copy: ' : 'Copy: ') + from.id + ' -> ' + to.id + ' in project ' + p.project + ', ' + p.collections.length + ' collection(s), batches of <= ' + p.batchSize + '.');
  out('  checkpoint: ' + cpFile + (Object.keys(cp.collections).length ? ' (resuming)' : ''));
  out('  Nothing is deleted on either side. Docs with the same id are overwritten in "' + to.id + '".');

  let total = 0;
  for (const c of p.collections) {
    const st = cp.collections[c] || (cp.collections[c] = { lastId: null, copied: 0, done: false });
    if (st.done) { out('  ' + c.padEnd(30) + 'already done (' + st.copied + ' docs, from the checkpoint)'); total += st.copied; continue; }
    for (;;) {
      const page = await withRetry(() => from.listPage(c, st.lastId, p.batchSize), deps, 'reading ' + c + ' from "' + from.id + '"', out);
      if (!page.length) { st.done = true; saveCheckpoint(cpFile, cp); break; }
      const items = page.map((d) => {
        const portable = from.toPortable(d.data);
        return { id: d.id, portable, bytes: JSON.stringify(portable).length + d.id.length + 32 };
      });
      for (const b of splitBatches(items, p.batchSize, deps.maxBatchBytes || MAX_BATCH_BYTES)) {
        const docs = b.map((it) => ({ id: it.id, data: to.fromPortable(it.portable) }));
        await withRetry(() => to.writeBatch(c, docs), deps, 'writing ' + b.length + ' doc(s) of ' + c + ' to "' + to.id + '"', out);
        st.lastId = b[b.length - 1].id; st.copied += b.length;
        saveCheckpoint(cpFile, cp);
      }
      if (page.length < p.batchSize) { st.done = true; saveCheckpoint(cpFile, cp); break; }
    }
    out('  ' + c.padEnd(30) + 'copied ' + st.copied);
    total += st.copied;
  }
  cp.finishedAt = deps.now().toISOString();
  saveCheckpoint(cpFile, cp);
  out('Done: ' + total + ' document(s). Now run --verify (' + (direction === 'reverse' ? 'with --source-db ' + p.targetDb + ' --target-db ' + p.sourceDb : 'same flags') + ').');
  return 0;
}

async function doVerify(p, src, tgt, out, deps) {
  out('Verify: ' + src.id + ' vs ' + tgt.id + ' in project ' + p.project + '. Counts and doc ids only, no values.');
  let bad = 0;
  const PAGE = 300;
  for (const c of p.collections) {
    const srcIds = new Set();
    const missing = [], differ = [];
    let after = null;
    for (;;) {
      const page = await withRetry(() => src.listPage(c, after, PAGE), deps, 'reading ' + c + ' from "' + src.id + '"', out);
      if (!page.length) break;
      const got = await withRetry(() => tgt.getMany(c, page.map((d) => d.id)), deps, 'reading ' + c + ' from "' + tgt.id + '"', out);
      for (const d of page) {
        srcIds.add(d.id);
        if (!got.has(d.id)) { missing.push(d.id); continue; }
        if (canonicalHash(src.toPortable(d.data)) !== canonicalHash(tgt.toPortable(got.get(d.id)))) differ.push(d.id);
      }
      after = page[page.length - 1].id;
      if (page.length < PAGE) break;
    }
    const extra = [];
    let tcount = 0;
    after = null;
    for (;;) {
      const page = await withRetry(() => tgt.listPage(c, after, PAGE), deps, 'listing ' + c + ' on "' + tgt.id + '"', out);
      if (!page.length) break;
      for (const d of page) { tcount++; if (!srcIds.has(d.id)) extra.push(d.id); }
      after = page[page.length - 1].id;
      if (page.length < PAGE) break;
    }
    const n = missing.length + differ.length + extra.length;
    bad += n;
    out('  ' + c.padEnd(30) + 'source ' + String(srcIds.size).padStart(6) + '  target ' + String(tcount).padStart(6) + '  ' + (n ? 'MISMATCH' : 'ok'));
    const list = (label, ids) => { if (ids.length) out('      ' + label + ' (' + ids.length + '): ' + ids.slice(0, LIST_CAP).join(', ') + (ids.length > LIST_CAP ? ' ... +' + (ids.length - LIST_CAP) + ' more' : '')); };
    list('missing on target', missing); list('different', differ); list('only on target', extra);
  }
  out(bad ? 'VERIFY FAILED: ' + bad + ' difference(s).' : 'VERIFY OK: every document matches.');
  return bad ? 2 : 0;
}

// deps: { openDb(project, id), out(line), err(line), sleep(ms), now(), homedir, env, maxBatchBytes }
async function run(argv, deps) {
  const d = Object.assign({
    openDb: (project, id) => require('./lib/hrm-db-store').openHrmDb(project, id),
    out: (s) => console.log(s), err: (s) => console.error(s),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)), now: () => new Date(), homedir: os.homedir(), env: process.env
  }, deps || {});
  const out = d.out;
  let resumable = false;
  try {
    const p = plan(argv);
    if (p.help) { out(fs.readFileSync(__filename, 'utf8').split('*/')[0].replace(/^#!.*\n\/\*/, '')); return 0; }
    if (!deps || !deps.openDb) { try { out('credentials: ' + credentialsNote(p.project)); } catch (e) { throw fail(e.message); } }
    const a = d.openDb(p.project, p.sourceDb), b = d.openDb(p.project, p.targetDb);
    out('project ' + p.project + ' | source "' + p.sourceDb + '" | target "' + p.targetDb + '" | mode ' + p.mode);
    if (p.mode === 'dry-run') return await doDryRun(p, a, b, out, d);
    if (p.mode === 'verify') return await doVerify(p, a, b, out, d);
    resumable = true;
    if (p.mode === 'copy') return await doCopy(p, a, b, out, d);
    return await doCopy(p, b, a, out, d);   // reverse: target -> source
  } catch (e) {
    d.err('STOPPED: ' + (e && e.safe ? String(e.message).split('\n')[0] : 'unexpected error (code ' + errCode(e) + ').') + ' Nothing was deleted.' + (resumable ? ' Re-run the same command to resume (the checkpoint keeps the place).' : ''));
    return 1;
  }
}

if (require.main === module) {
  run(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
module.exports = { run, plan, HRM_MOVED_COLLECTIONS, canonicalHash, splitBatches, withRetry, checkpointPath, insideRepo, MAX_BATCH_DOCS };
