// ── Daily backup of the Realtime Database path `attendance` (K40 punches) ───
// PITR and the Firestore export do not cover the Realtime Database (BACKUP.md
// §5). This copies `attendance` to gs://<MA_BACKUP_BUCKET>/rtdb-attendance/
// <UTC day>/ — one gzipped JSON file per child of `attendance` (each date,
// plus `live` and `_meta`) and a manifest.json (counts, sizes, sha256).
//
// READ ONLY on the Realtime Database: only GET requests (a shallow key list,
// then one GET per child, so memory stays at one date). Nothing is ever
// written to `attendance`; the K40 sync (iclock.js, attendance-sync/) is not
// touched. Auth: the service account's OAuth token, as ma-backup does.
//
// WHEN: netlify.toml wakes it hourly at :45. The first wake at or after
// 03:45 UTC claims the day in a transaction; a scheduled function gets only
// seconds, so a run works through as many dates as fit in WORK_MS and the
// next hourly wake carries on (a lease in the row stops two wakes working the
// same run). A date that cannot be read or uploaded is retried on the next
// wake; MAX_ATTEMPTS failed wakes in a row, or 20 hours without finishing,
// ends the run as failed.
//
// WHERE THE RESULT IS RECORDED: ma_runs/rtdb-attendance (one row, replaced by
// each day's run; the client only reads ma_runs/rollup from that collection,
// and the rules already cover ma_runs: no rules change), plus one ma_audit
// row when a run ends (done or failed), so yesterday's failure is not lost
// when today's run replaces the row. State discipline as ma-backup:
// not_configured / starting / running / done / failed.
//
// UNVERIFIED from the sandbox: that the service account's token is accepted
// by the RTDB REST API, its write access on the bucket, and the real timings.
'use strict';
const zlib = require('zlib');
const crypto = require('crypto');
const lib = require('../lib/ma-server.js');
const bk = require('./ma-backup.js')._test;

const RTDB_URL = 'https://groovy-gatepass-default-rtdb.firebaseio.com';
const ROW = 'rtdb-attendance';
const START_UTC_MINUTES = 3 * 60 + 45;
const WORK_MS = 18000;                  // stop starting new dates after this
const FETCH_MS = 12000;
const LEASE_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 3;
const GIVE_UP_MS = 20 * 3600 * 1000;
const KEY = /^[A-Za-z0-9_-]{1,64}$/;

async function fetchRaw(fetchImpl, url, init) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_MS);
  try {
    const r = await fetchImpl(url, Object.assign({}, init, { signal: ctrl.signal }));
    let body = null;
    try { body = await r.json(); } catch (e) { body = null; }
    return { ok: !!r.ok, status: r.status, body };
  } catch (e) {
    return { ok: false, status: 0, body: null, error: e && e.name === 'AbortError' ? 'no answer within ' + (FETCH_MS / 1000) + ' s' : bk.clip((e && e.message) || e, 200) };
  } finally { clearTimeout(timer); }
}
const rtdbError = r => bk.clip((r.body && (r.body.error || (r.body.error && r.body.error.message))) || r.error || ('HTTP ' + r.status), 200);

// attendance/{date}/{userId}/{safeTs} → the punches; other children → their keys.
function countRecords(v) {
  if (!v || typeof v !== 'object') return v === null || v === undefined ? 0 : 1;
  let n = 0;
  for (const k of Object.keys(v)) { const c = v[k]; n += c && typeof c === 'object' ? Math.max(1, Object.keys(c).length) : 1; }
  return n;
}

async function backupOne(o, token, prefix, date) {
  const g = await fetchRaw(o.fetch, RTDB_URL + '/attendance/' + date + '.json', { method: 'GET', headers: { Authorization: 'Bearer ' + token } });
  if (!g.ok) throw new Error('reading attendance/' + date + ': ' + rtdbError(g));
  const raw = Buffer.from(JSON.stringify(g.body === undefined ? null : g.body), 'utf8');
  const gz = zlib.gzipSync(raw);
  const sha256 = crypto.createHash('sha256').update(raw).digest('hex');
  const object = prefix + date + '.json.gz';
  await upload(o, token, object, gz, 'application/gzip');
  return { date, object, records: countRecords(g.body), bytes: raw.length, gzBytes: gz.length, sha256 };
}

async function upload(o, token, object, buf, type) {
  const url = 'https://storage.googleapis.com/upload/storage/v1/b/' + encodeURIComponent(o.bucket) + '/o?uploadType=media&name=' + encodeURIComponent(object);
  const r = await fetchRaw(o.fetch, url, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': type }, body: buf });
  if (!r.ok) throw new Error('uploading ' + object + ': ' + bk.googleError(r));
  if (r.body && r.body.size !== undefined && Number(r.body.size) !== buf.length) throw new Error('uploading ' + object + ': stored size ' + r.body.size + ' differs from ' + buf.length);
}

const unstop = e => String(e).replace(/[\s.]+$/, '');
async function end(db, ref, row, patch, nowMs) {
  const out = Object.assign({ endedAt: nowMs, checkedAt: nowMs, leaseUntil: 0 }, patch);
  if (typeof out.error === 'string') out.error = unstop(out.error);
  const detail = out.ok ? 'Done — ' + (out.fileCount || 0) + ' files · ' + (out.records || 0).toLocaleString('en-US') + ' records · ' + (out.gzBytes || 0) + ' B gzipped' : 'Failed — ' + out.error;
  const b = db.batch();
  b.update(ref, out);
  b.set(db.collection('ma_audit').doc(lib.auditId(nowMs, 'rtdb-attendance-backup')),
    lib.auditRow('backup', { dt: 'backup', id: ROW + '-' + row.day, no: ROW + '-' + row.day }, { detail: 'Attendance (RTDB) ' + detail, by: 'rtdb-attendance-backup', byName: 'Attendance backup', at: nowMs }));
  await b.commit();
}

// → {mode:'new'|'resume', row} or null (nothing to do this wake).
async function acquire(db, ref, base, nowMs) {
  return db.runTransaction(async tx => {
    const s = await tx.get(ref);
    const d = s.exists ? (s.data() || {}) : null;
    if (d && d.day === base.day && d.state !== 'not_configured') {
      if (d.state !== 'starting' && d.state !== 'running') return null;
      if ((d.leaseUntil || 0) > nowMs) return null;
      tx.update(ref, { leaseUntil: nowMs + LEASE_MS, checkedAt: nowMs });
      return { mode: 'resume', row: d };
    }
    const row = Object.assign({}, base, { state: 'starting', ok: null, configured: true, missing: [], error: null, leaseUntil: nowMs + LEASE_MS });
    tx.set(ref, row);
    return { mode: 'new', row };
  });
}

async function runAttendanceBackup(o) {
  const { db, env, nowMs } = o;
  const report = { at: nowMs, state: null, processed: 0, errors: [] };
  if (bk.utcMinutes(nowMs) < START_UTC_MINUTES) { report.state = 'before 03:45 UTC'; return report; }
  const day = bk.utcDay(nowMs);
  const ref = db.collection('ma_runs').doc(ROW);
  const cfg = bk.backupConfig(env);
  const base = { id: ROW, kind: 'rtdb-attendance', day, at: nowMs, checkedAt: nowMs, by: 'rtdb-attendance-backup',
    bucket: null, prefix: null, dates: [], next: 0, files: [], attempts: 0, lastError: null, fileCount: null, records: null, bytes: null, gzBytes: null, endedAt: null, leaseUntil: 0 };
  if (!cfg.ok) {
    const wrote = await db.runTransaction(async tx => {
      const s = await tx.get(ref);
      const d = s.exists ? s.data() : null;
      if (d && d.day === day) return false;
      tx.set(ref, Object.assign({}, base, { state: 'not_configured', ok: false, configured: false, missing: cfg.missing, error: 'Attendance backup is not set up yet — ' + cfg.reason }));
      return true;
    });
    report.state = wrote ? 'not configured: ' + cfg.reason : 'already recorded today';
    return report;
  }
  const got = await acquire(db, ref, base, nowMs);
  if (!got) { report.state = 'nothing to do (finished, or another wake holds the run)'; return report; }
  const row = got.row;
  const prefix = 'rtdb-attendance/' + day + '/';
  const oo = { fetch: o.fetch, bucket: cfg.bucket };
  let token;
  try { token = await o.getToken(); }
  catch (e) {
    const msg = 'Could not get a Google access token for the service account: ' + bk.clip((e && e.message) || e, 200);
    await end(db, ref, row, { state: 'failed', ok: false, error: msg }, nowMs);
    report.state = 'failed: access token'; return report;
  }
  const giveUp = async msg => { await end(db, ref, row, { state: 'failed', ok: false, lastError: msg, error: msg }, nowMs); report.state = 'failed'; return report; };
  if (nowMs - (row.at || nowMs) > GIVE_UP_MS) return giveUp('The attendance backup did not finish within 20 hours (' + (row.next || 0) + ' of ' + (row.dates || []).length + ' dates)');
  let dates = Array.isArray(row.dates) ? row.dates.slice() : [];
  let files = Array.isArray(row.files) ? row.files.slice() : [];
  let next = row.next || 0;
  try {
    if (!dates.length) {   // a new run, or one whose listing failed on an earlier wake
      const l = await fetchRaw(o.fetch, RTDB_URL + '/attendance.json?shallow=true', { method: 'GET', headers: { Authorization: 'Bearer ' + token } });
      if (!l.ok) throw new Error('listing attendance: ' + rtdbError(l));
      dates = l.body && typeof l.body === 'object' ? Object.keys(l.body).filter(k => KEY.test(k)).sort() : [];
      if (!dates.length) return giveUp('The attendance path is empty or unreadable, so there is nothing to back up');
      await ref.update({ state: 'running', bucket: cfg.bucket, prefix, dates, next: 0, checkedAt: nowMs });
    }
    const t0 = Date.now();
    while (next < dates.length && Date.now() - t0 < WORK_MS) {
      files.push(await backupOne(oo, token, prefix, dates[next]));
      next++; report.processed++;
    }
    if (next < dates.length) {
      await ref.update({ state: 'running', next, files, attempts: 0, lastError: null, leaseUntil: 0, checkedAt: nowMs });
      report.state = 'running ' + next + '/' + dates.length; return report;
    }
    const tot = files.reduce((a, f) => ({ records: a.records + f.records, bytes: a.bytes + f.bytes, gzBytes: a.gzBytes + f.gzBytes }), { records: 0, bytes: 0, gzBytes: 0 });
    const manifest = Buffer.from(JSON.stringify({ day, generatedAt: new Date(nowMs).toISOString(), bucket: cfg.bucket, prefix, source: 'rtdb:/attendance', fileCount: files.length, totals: tot, files }, null, 1), 'utf8');
    await upload(oo, token, prefix + 'manifest.json', manifest, 'application/json');
    await end(db, ref, row, Object.assign({ state: 'done', ok: true, error: null, lastError: null, next, files, fileCount: files.length }, tot), nowMs);
    report.state = 'done'; return report;
  } catch (e) {
    const msg = bk.clip((e && e.message) || e, 300);
    const attempts = (row.attempts || 0) + 1;
    report.errors.push(msg);
    if (attempts >= MAX_ATTEMPTS) return giveUp('Failed after ' + attempts + ' tries: ' + msg);
    await ref.update({ state: 'running', next, files, attempts, lastError: msg, leaseUntil: 0, checkedAt: nowMs });
    report.state = 'retry ' + attempts; return report;
  }
}

const handler = async function () {
  if (!lib.serviceAccount(process.env)) {
    console.error('[rtdb-attendance-backup] FIREBASE_SERVICE_ACCOUNT is missing or unreadable — nothing was backed up.');
    return { statusCode: 503, body: JSON.stringify({ error: 'not configured' }) };
  }
  try {
    const app = lib.getAdmin();
    const report = await runAttendanceBackup({ db: app.firestore(), env: process.env, nowMs: Date.now(), fetch: global.fetch, getToken: () => lib.accessToken(app) });
    console.log('[rtdb-attendance-backup]', JSON.stringify(report));
    return { statusCode: 200, body: JSON.stringify({ ok: true, report }) };
  } catch (e) {
    console.error('[rtdb-attendance-backup] failed', (e && e.stack) || e);
    return { statusCode: 500, body: JSON.stringify({ error: String((e && e.message) || e) }) };
  }
};
exports._test = { runAttendanceBackup, countRecords, START_UTC_MINUTES, MAX_ATTEMPTS, WORK_MS, ROW };

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
