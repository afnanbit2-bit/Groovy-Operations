#!/usr/bin/env node
/* tools/migrations/backup.js: full export of the HRM / payroll collections (with subcollections) to JSON-lines files.

   Dry run (default):  node tools/migrations/backup.js --project <id>
       reads and COUNTS every collection, writes nothing anywhere.
   Real run:           node tools/migrations/backup.js --project <id> --apply --confirm-project=<id> [--out <dir>]
       writes <out>/<collection>.jsonl and <out>/manifest.json (counts, bytes, sha256 per file).
   Default <out>: ./backups/<project>-<UTC timestamp>/  (git-ignored: the files hold salary, CNIC and bank data).
   --collections a,b   export only these. Collections that do not exist are listed under "missing", never an error.
   READS Firestore only. Credentials: GOOGLE_APPLICATION_CREDENTIALS (file path) or FIRESTORE_EMULATOR_HOST. */
'use strict';
const fs = require('fs');
const path = require('path');
const C = require('./lib/common');
const { BACKUP_COLLECTIONS } = require('./lib/collections');

const MAX_DEPTH = 5;

async function* walk(store, collPath, depth) {
  const docs = await store.listDocs(collPath);
  for (const d of docs) {
    yield d;
    if (depth < MAX_DEPTH) {
      for (const sub of await store.listSubcollections(d.path)) yield* walk(store, d.path + '/' + sub, depth + 1);
    }
  }
}

// Returns the manifest (and writes files when opts.write). opts: { out, write, collections, clock }.
async function runBackup(store, opts) {
  const wanted = opts.collections && opts.collections.length ? opts.collections : BACKUP_COLLECTIONS;
  const existing = new Set(await store.listRootCollections());
  const manifest = {
    tool: 'tools/migrations/backup.js', version: 1, project: store.project || opts.project,
    createdAt: (opts.clock ? opts.clock() : new Date()).toISOString(), format: 'jsonl: {"path","data"} per line; types tagged {"__t":...}',
    collections: [], missing: [], totalDocs: 0
  };
  if (opts.write) C.mkdirp(opts.out);
  for (const name of wanted) {
    if (!existing.has(name)) { manifest.missing.push(name); continue; }
    const file = name + '.jsonl';
    const lines = [];
    let docs = 0, subDocs = 0;
    for await (const d of walk(store, name, 0)) {
      lines.push(JSON.stringify({ path: d.path, data: store.encode(d.data) }));
      docs++; if (d.path.split('/').length > 2) subDocs++;
    }
    const body = lines.length ? lines.join('\n') + '\n' : '';
    const entry = { name, file, docs, subcollectionDocs: subDocs, bytes: Buffer.byteLength(body), sha256: C.sha256(body) };
    if (opts.write) C.writeText(path.join(opts.out, file), body);
    manifest.collections.push(entry);
    manifest.totalDocs += docs;
  }
  if (opts.write) C.writeText(path.join(opts.out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  return manifest;
}

// Reads a backup folder and checks every file against the manifest. Returns {manifest, problems}.
function verifyBackup(dir) {
  const problems = [];
  let manifest = null;
  try { manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')); }
  catch (e) { return { manifest: null, problems: ['manifest.json missing or unreadable in ' + dir] }; }
  for (const c of manifest.collections) {
    const p = path.join(dir, c.file);
    if (!fs.existsSync(p)) { problems.push(c.file + ' is missing'); continue; }
    const buf = fs.readFileSync(p);
    if (C.sha256(buf) !== c.sha256) problems.push(c.file + ': sha256 does not match the manifest');
    const n = buf.toString('utf8').split('\n').filter(Boolean).length;
    if (n !== c.docs) problems.push(c.file + ': ' + n + ' lines, manifest says ' + c.docs);
  }
  return { manifest, problems };
}

async function main(argv) {
  const args = C.parseArgs(argv, { bool: ['apply', 'dry-run'] });
  const g = C.guard(args);
  const cred = C.credentialsNote(g.project);
  const { openStore } = require('./lib/admin-store');
  const store = openStore(g.project);
  const out = path.resolve(typeof args.out === 'string' ? args.out : path.join('backups', g.project + '-' + C.utcStamp()));
  if (g.apply && fs.existsSync(out) && fs.readdirSync(out).length) throw new Error('Output folder is not empty: ' + out);
  console.log((g.apply ? 'BACKUP (writing files)' : 'BACKUP DRY RUN (reads only, no files written)') + '  project=' + g.project + '  credentials: ' + cred);
  const m = await runBackup(store, { out, write: g.apply, project: g.project, collections: typeof args.collections === 'string' ? args.collections.split(',').map((s) => s.trim()).filter(Boolean) : null });
  m.collections.forEach((c) => console.log('  ' + c.name.padEnd(24) + String(c.docs).padStart(7) + ' docs' + (c.subcollectionDocs ? ' (' + c.subcollectionDocs + ' in subcollections)' : '')));
  if (m.missing.length) console.log('  not present in this project: ' + m.missing.join(', '));
  console.log('  total ' + m.totalDocs + ' docs');
  if (g.apply) {
    const v = verifyBackup(out);
    if (v.problems.length) { console.error('VERIFY FAILED: ' + v.problems.join('; ')); process.exit(1); }
    console.log('Written and verified: ' + out);
  } else console.log('Nothing written. Add --apply --confirm-project=' + g.project + ' to write the files.');
}

module.exports = { runBackup, verifyBackup, walk };
if (require.main === module) main(process.argv.slice(2)).catch((e) => { console.error('ERROR: ' + e.message); process.exit(1); });
