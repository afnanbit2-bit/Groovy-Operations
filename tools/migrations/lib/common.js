/* Shared helpers for tools/migrations/*.js. Plain Node, no dependencies except firebase-admin (loaded lazily, only
   when a script really talks to Firestore). Nothing here touches the network by itself.

   Store interface (implemented by lib/admin-store.js for Firestore and by tests/migrations-fake-store.js in memory):
     listRootCollections()            -> [name]
     listDocs(collPath)               -> [{ id, path, data }]         (one level, ordered by id)
     getDoc(path)                     -> data | null
     listSubcollections(docPath)      -> [name]
     write(ops)                       -> ops = [{ op:'set'|'update'|'delete', path, data?, merge? }], ALL OR NONE
     encode(value) / decode(json)     -> JSON-safe form of Firestore types (timestamps etc.) and back
*/
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ── arguments ──────────────────────────────────────────────────────────────
// --flag, --flag=value, --flag value. A boolean flag is true when present; --dry-run=false is the only way to turn the
// dry run off (together with --apply, see guard()).
function parseArgs(argv, spec) {
  const out = { _: [] };
  const bools = new Set((spec && spec.bool) || []);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { out._.push(a); continue; }
    let k = a.slice(2), v;
    const eq = k.indexOf('=');
    if (eq >= 0) { v = k.slice(eq + 1); k = k.slice(0, eq); }
    else if (bools.has(k)) v = true;
    else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) v = argv[++i];
    else v = true;
    if (v === 'true') v = true; else if (v === 'false') v = false;
    out[k] = v;
  }
  return out;
}

// The write guard. Returns { apply, dryRun, project } or throws a plain Error. Reads are always allowed; a write needs
// --apply AND --confirm-project=<id> equal to --project. --dry-run defaults to true; --apply turns it off.
function guard(args) {
  const project = typeof args.project === 'string' ? args.project : '';
  if (!project) throw new Error('--project <firestore project id> is required.');
  if (!/^[a-z0-9][a-z0-9-]{2,62}$/.test(project)) throw new Error('--project "' + project + '" is not a valid project id.');
  const wantApply = args.apply === true;
  if (args['dry-run'] === true && wantApply) throw new Error('--apply and --dry-run cannot be used together.');
  if (!wantApply) return { apply: false, dryRun: true, project };
  if (args['dry-run'] === false || args['dry-run'] === undefined) {
    if (args['confirm-project'] !== project) {
      throw new Error('Refusing --apply: pass --confirm-project=' + project + ' (it must equal --project exactly).');
    }
    return { apply: true, dryRun: false, project };
  }
  throw new Error('Unclear dry-run setting.');
}

// A real project (not the emulator, not a demo- id) needs credentials from the environment; never from a flag.
function credentialsNote(project) {
  if (process.env.FIRESTORE_EMULATOR_HOST) return 'emulator at ' + process.env.FIRESTORE_EMULATOR_HOST;
  if (/^demo-/.test(project)) return 'demo project, expecting FIRESTORE_EMULATOR_HOST';
  if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    throw new Error('No credentials: set GOOGLE_APPLICATION_CREDENTIALS to a service account file path (never paste the key into chat or a flag), or FIRESTORE_EMULATOR_HOST for the emulator.');
  }
  return 'GOOGLE_APPLICATION_CREDENTIALS (file path set, content never read here)';
}

// ── time, hashing, files ───────────────────────────────────────────────────
const utcStamp = (d) => (d || new Date()).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
const sha256 = (bufOrStr) => crypto.createHash('sha256').update(bufOrStr).digest('hex');
const sha256File = (p) => sha256(fs.readFileSync(p));
function mkdirp(p) { fs.mkdirSync(p, { recursive: true }); return p; }
function writeText(p, s) { mkdirp(path.dirname(p)); fs.writeFileSync(p, s); return p; }

// Stable stringify: keys sorted, so hashes do not depend on property order.
function stable(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
}
const valueHash = (v) => sha256(stable(v));

// ── CSV (with spreadsheet formula protection) ──────────────────────────────
function csvCell(v) {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
const csvLine = (arr) => arr.map(csvCell).join(',');

// ── logs: every write intended or made ─────────────────────────────────────
// A write log is JSON-lines: {ts, mode:'intended'|'done', op, path, summary}. `summary` never carries field values
// (only field NAMES and ids), so the log itself holds no salary, CNIC or bank data.
function makeWriteLog(file, clock) {
  mkdirp(path.dirname(file));
  fs.writeFileSync(file, '');
  const now = clock || (() => new Date());
  return {
    file,
    add(mode, op, extra) {
      const rec = Object.assign({ ts: now().toISOString(), mode, op: op.op, path: op.path }, extra || {});
      if (op.data && typeof op.data === 'object') rec.fields = Object.keys(op.data).sort();
      fs.appendFileSync(file, JSON.stringify(rec) + '\n');
    }
  };
}

// Apply ops in chunks of <= 400 (Firestore's batch limit is 500). A chunk is atomic; `groups` lets a caller keep the ops
// of one logical change together (an array of ops that must land in the same chunk).
async function applyGroups(store, groups, log, opts) {
  const max = (opts && opts.chunk) || 400;
  let chunk = [], done = 0;
  const flush = async () => {
    if (!chunk.length) return;
    await store.write(chunk);
    chunk.forEach((o) => log && log.add('done', o));
    done += chunk.length; chunk = [];
  };
  for (const g of groups) {
    if (chunk.length + g.length > max) await flush();
    chunk.push(...g);
  }
  await flush();
  return done;
}

// ── masking, for reports ───────────────────────────────────────────────────
const digits = (x) => String(x == null ? '' : x).replace(/\D/g, '');
const last4 = (x) => { const d = digits(x); return d ? (d.length > 4 ? '****' + d.slice(-4) : '****') : ''; };

// ── tagged JSON for Firestore value types ──────────────────────────────────
// Used by backup/restore so a Timestamp survives a round trip. Duck-typed on purpose (no import of firebase-admin).
function encodeValue(v) {
  if (v === null || typeof v !== 'object') {
    if (typeof v === 'number' && !isFinite(v)) return { __t: 'number', v: String(v) };
    return v;
  }
  if (Array.isArray(v)) return v.map(encodeValue);
  if (typeof v.toDate === 'function' && typeof v._seconds === 'number') return { __t: 'timestamp', s: v._seconds, n: v._nanoseconds || 0 };
  if (typeof v._latitude === 'number' && typeof v._longitude === 'number') return { __t: 'geopoint', lat: v._latitude, lng: v._longitude };
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return { __t: 'bytes', b64: Buffer.from(v).toString('base64') };
  if (typeof v.path === 'string' && v.firestore) return { __t: 'ref', path: v.path };
  const o = {};
  Object.keys(v).forEach((k) => { o[k] = encodeValue(v[k]); });
  return o;
}
// decodeValue takes the adapter's constructors so that the fake and Firestore each get their own types back.
function decodeValue(v, mk) {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map((x) => decodeValue(x, mk));
  if (v.__t) {
    const f = mk && mk[v.__t];
    if (v.__t === 'number') return Number(v.v);
    if (f) return f(v);
    return v;
  }
  const o = {};
  Object.keys(v).forEach((k) => { o[k] = decodeValue(v[k], mk); });
  return o;
}

// A value that means "remove this field" in an update op. admin-store.js turns it into FieldValue.delete().
const DELETE_FIELD = Object.freeze({ __delete: true });
const isDeleteField = (v) => !!v && typeof v === 'object' && v.__delete === true && Object.keys(v).length === 1;

module.exports = {
  DELETE_FIELD, isDeleteField, parseArgs, guard, credentialsNote, utcStamp, sha256, sha256File, mkdirp, writeText, stable, valueHash,
  csvCell, csvLine, makeWriteLog, applyGroups, digits, last4, encodeValue, decodeValue
};
