#!/usr/bin/env node
/* tools/migrations/restore.js: put documents from a backup folder (made by backup.js) back into Firestore.

   Dry run (default):  node tools/migrations/restore.js --project <id> --from <backup folder> [--collection a,b]
       says how many docs would be CREATED (missing now), OVERWRITTEN (different now) or left alone (identical).
   Real run:           ... --apply --confirm-project=<id>
   Never deletes anything: a doc that exists now but is not in the backup is left exactly as it is.
   --only-missing      create missing docs only; never overwrite an existing doc.
   --collection a,b    restore only these top-level collections (default: every collection in the manifest).
   --only-ids-from <archive-plan.json>
                       restore only employees/{oldId} docs named in a dedupe plan: the way to undo a dedupe apply without
                       touching any other edit made since the backup (use with --collection employees).
   Safety: the backup's sha256 per file is checked first; a mismatch stops the run.
   A backup made from another project restores only into a demo- project / emulator, unless --allow-other-project. */
'use strict';
const fs = require('fs');
const path = require('path');
const C = require('./lib/common');
const { verifyBackup } = require('./backup');

// Returns { perCollection:{name:{create,overwrite,same,skipped}}, ops, problems }. Does not write.
async function planRestore(store, dir, opts) {
  const v = verifyBackup(dir);
  if (v.problems.length) return { problems: v.problems, perCollection: {}, ops: [] };
  const only = opts.collections && opts.collections.length ? new Set(opts.collections) : null;
  const unknown = only ? [...only].filter((n) => !v.manifest.collections.some((c) => c.name === n)) : [];
  if (unknown.length) return { problems: ['not in this backup: ' + unknown.join(', ')], perCollection: {}, ops: [] };
  const perCollection = {}, ops = [];
  for (const c of v.manifest.collections) {
    if (only && !only.has(c.name)) continue;
    const stat = (perCollection[c.name] = { create: 0, overwrite: 0, same: 0, skipped: 0 });
    const body = fs.readFileSync(path.join(dir, c.file), 'utf8');
    for (const line of body.split('\n').filter(Boolean)) {
      const rec = JSON.parse(line);
      if (opts.onlyPaths && !opts.onlyPaths.has(rec.path)) continue;
      const current = await store.getDoc(rec.path);
      if (current === null) { stat.create++; ops.push({ op: 'set', path: rec.path, data: store.decode(rec.data) }); continue; }
      if (C.valueHash(store.encode(current)) === C.valueHash(rec.data)) { stat.same++; continue; }
      if (opts.onlyMissing) { stat.skipped++; continue; }
      stat.overwrite++; ops.push({ op: 'set', path: rec.path, data: store.decode(rec.data) });
    }
  }
  return { problems: [], perCollection, ops, manifest: v.manifest };
}

async function runRestore(store, dir, opts) {
  const plan = await planRestore(store, dir, opts);
  if (plan.problems.length) return plan;
  if (opts.manifestProjectCheck) {
    const p = plan.manifest.project;
    if (p !== opts.project && !/^demo-/.test(opts.project) && !opts.allowOtherProject) {
      plan.problems.push('this backup is from project "' + p + '", not "' + opts.project + '" (pass --allow-other-project to override)');
      return plan;
    }
  }
  const log = opts.logFile ? C.makeWriteLog(opts.logFile, opts.clock) : null;
  plan.ops.forEach((o) => log && log.add('intended', o));
  if (opts.write) await C.applyGroups(store, plan.ops.map((o) => [o]), log);
  return plan;
}

async function main(argv) {
  const args = C.parseArgs(argv, { bool: ['apply', 'dry-run', 'only-missing', 'allow-other-project'] });
  let onlyPaths = null;
  if (typeof args['only-ids-from'] === 'string') {
    const plan = JSON.parse(fs.readFileSync(path.resolve(args['only-ids-from']), 'utf8'));
    onlyPaths = new Set((plan.archive || []).map((x) => 'employees/' + x.oldId));
  }
  const g = C.guard(args);
  if (typeof args.from !== 'string') throw new Error('--from <backup folder> is required.');
  const cred = C.credentialsNote(g.project);
  const store = require('./lib/admin-store').openStore(g.project);
  const dir = path.resolve(args.from);
  const logFile = path.join(dir, 'restore-' + C.utcStamp() + '.log.jsonl');
  console.log((g.apply ? 'RESTORE (writing)' : 'RESTORE DRY RUN (no writes)') + '  project=' + g.project + '  from=' + dir + '  credentials: ' + cred);
  const plan = await runRestore(store, dir, {
    project: g.project, write: g.apply, onlyMissing: args['only-missing'] === true, allowOtherProject: args['allow-other-project'] === true,
    collections: typeof args.collection === 'string' ? args.collection.split(',').map((s) => s.trim()).filter(Boolean) : null,
    logFile: g.apply ? logFile : null, manifestProjectCheck: true, onlyPaths
  });
  if (plan.problems.length) { console.error('STOPPED: ' + plan.problems.join('; ')); process.exit(1); }
  Object.keys(plan.perCollection).forEach((n) => { const s = plan.perCollection[n]; console.log('  ' + n.padEnd(24) + 'create ' + s.create + '  overwrite ' + s.overwrite + '  identical ' + s.same + (s.skipped ? '  skipped ' + s.skipped : '')); });
  console.log(g.apply ? 'Wrote ' + plan.ops.length + ' docs. Log: ' + logFile : 'Nothing written. Add --apply --confirm-project=' + g.project + ' to restore.');
}

module.exports = { planRestore, runRestore };
if (require.main === module) main(process.argv.slice(2)).catch((e) => { console.error('ERROR: ' + e.message); process.exit(1); });
