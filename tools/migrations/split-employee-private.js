#!/usr/bin/env node
/* tools/migrations/split-employee-private.js: move salary, CNIC, bank and loan figures out of employees/{id} into
   employee_private/{id}.  Design, phases and the client changes: docs/auth/split-design.md.

   node tools/migrations/split-employee-private.js <copy|verify|remove-old|rollback> --project <id> [options]
   Every subcommand is a DRY RUN unless --apply --confirm-project=<id> is given.

   copy        Phase A. Copies the private fields into employee_private/{id}. Keeps the originals. Creates missing docs;
               an existing private doc that DIFFERS is reported and left alone unless --refresh (employees wins).
   verify      Phase C. Field by field, per doc: match / differs / missing in private / missing in employees. Compares
               HMAC hashes only (a random per-run salt, so the short hashes in the report cannot be dictionary-attacked).
               Writes nothing to Firestore. Exit code 2 when anything is not a match.
   remove-old  Phase D. Deletes the private fields from employees/{id}, doc by doc, ONLY where the private doc holds the
               same value. Needs ALL of: --apply --confirm-project, --confirm-remove-old, and --backup-dir <folder> of a
               verified backup.js export (same project, made in the last --max-backup-age-hours, default 24, containing
               employees and employee_private).
   rollback    Phase E. Puts the fields back on employees/{id}: from employee_private (default) or --from-backup <dir>.
               Restores only where the field is missing; --overwrite-differing also replaces a different value.
               --drop-private afterwards deletes the employee_private docs it restored from (off by default).
   Reports go to ./migration-reports/split-<cmd>-<project>-<UTC>/ (override --out): summary.md, details.json (ids and
   field NAMES, never values), writes.log.jsonl. Idempotent: every command can be run again. */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('./lib/common');
const { PRIVATE_FIELDS } = require('./lib/private-fields');
const { verifyBackup } = require('./backup');

const SCHEMA = 1;
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const pick = (data) => { const o = {}; PRIVATE_FIELDS.forEach((f) => { if (has(data, f)) o[f] = data[f]; }); return o; };
const salted = (salt) => (v) => crypto.createHmac('sha256', salt).update(C.stable(v)).digest('hex').slice(0, 10);

async function readBoth(store) {
  const emps = await store.listDocs('employees');
  const priv = new Map();
  if ((await store.listRootCollections()).includes('employee_private')) (await store.listDocs('employee_private')).forEach((d) => priv.set(d.id, d.data));
  return { emps, priv };
}

// Per-field comparison of one employee doc against its private doc. Pure.
function compareDoc(empData, privData, h) {
  const out = { fields: {}, status: 'match' };
  for (const f of PRIVATE_FIELDS) {
    const inE = has(empData, f), inP = !!privData && has(privData, f);
    let st;
    if (!inE && !inP) continue;
    if (inE && inP) st = C.stable(empData[f]) === C.stable(privData[f]) ? 'match' : 'differs';
    else if (inE) st = 'missing-in-private';
    else st = 'missing-in-employees';
    out.fields[f] = st === 'match' ? { status: st } : { status: st, employeesHash: inE ? h(empData[f]) : null, privateHash: inP ? h(privData[f]) : null };
    if (st !== 'match') out.status = st === 'differs' ? 'differs' : (out.status === 'differs' ? 'differs' : st);
  }
  return out;
}

function countBy(list, key) { const o = {}; list.forEach((x) => { o[x[key]] = (o[x[key]] || 0) + 1; }); return o; }

// ── copy ───────────────────────────────────────────────────────────────────
async function planCopy(store, opts) {
  const { emps, priv } = await readBoth(store);
  const nowIso = (opts.clock ? opts.clock() : new Date()).toISOString();
  const groups = [], rows = [];
  for (const d of emps) {
    const fields = pick(d.data);
    if (!Object.keys(fields).length) { rows.push({ id: d.id, action: 'skip-no-private-fields' }); continue; }
    const cur = priv.get(d.id);
    if (!cur) {
      groups.push([{ op: 'set', path: 'employee_private/' + d.id, data: Object.assign({}, fields, { migration: { from: 'employees', schema: SCHEMA, copiedAt: nowIso, copiedBy: opts.by } }) }]);
      rows.push({ id: d.id, action: 'create', fields: Object.keys(fields).sort() });
      continue;
    }
    const diff = Object.keys(fields).filter((f) => !has(cur, f) || C.stable(cur[f]) !== C.stable(fields[f]));
    if (!diff.length) { rows.push({ id: d.id, action: 'already-copied' }); continue; }
    if (opts.refresh) {
      const upd = {}; diff.forEach((f) => { upd[f] = fields[f]; }); upd.migration = Object.assign({}, cur.migration || {}, { refreshedAt: nowIso, refreshedBy: opts.by, schema: SCHEMA });
      groups.push([{ op: 'update', path: 'employee_private/' + d.id, data: upd }]);
      rows.push({ id: d.id, action: 'refresh', fields: diff.sort() });
    } else rows.push({ id: d.id, action: 'differs-left-alone', fields: diff.sort() });
  }
  return { groups, rows };
}

// ── remove-old ─────────────────────────────────────────────────────────────
async function planRemove(store, opts) {
  const { emps, priv } = await readBoth(store);
  const h = salted(opts.salt || crypto.randomBytes(16));
  const groups = [], rows = [];
  for (const d of emps) {
    const present = PRIVATE_FIELDS.filter((f) => has(d.data, f));
    if (!present.length) { rows.push({ id: d.id, action: 'nothing-to-remove' }); continue; }
    const cmp = compareDoc(d.data, priv.get(d.id) || null, h);
    const bad = present.filter((f) => !cmp.fields[f] || cmp.fields[f].status !== 'match');
    if (bad.length) { rows.push({ id: d.id, action: 'blocked', fields: bad.sort(), why: priv.has(d.id) ? 'private doc differs or lacks the field' : 'no private doc' }); continue; }
    const upd = {}; present.forEach((f) => { upd[f] = C.DELETE_FIELD; });
    groups.push([{ op: 'update', path: 'employees/' + d.id, data: upd }]);
    rows.push({ id: d.id, action: 'remove', fields: present.sort() });
  }
  return { groups, rows };
}

// ── rollback ───────────────────────────────────────────────────────────────
async function planRollback(store, opts) {
  const { emps, priv } = await readBoth(store);
  const empById = new Map(emps.map((d) => [d.id, d.data]));
  let source = new Map();
  if (opts.fromBackup) {
    const v = verifyBackup(opts.fromBackup);
    if (v.problems.length) return { problems: v.problems, groups: [], rows: [] };
    if (!v.manifest.collections.some((c) => c.name === 'employees')) return { problems: ['that backup has no employees collection'], groups: [], rows: [] };
    const file = path.join(opts.fromBackup, 'employees.jsonl');
    fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).forEach((l) => { const r = JSON.parse(l); const p = r.path.split('/'); if (p.length === 2) source.set(p[1], store.decode(r.data)); });
  } else source = priv;
  const groups = [], rows = [], dropGroups = [];
  for (const [id, src] of source) {
    const cur = empById.get(id);
    if (!cur) { rows.push({ id, action: 'skip-employee-doc-missing' }); continue; }
    const want = pick(src), upd = {};
    Object.keys(want).forEach((f) => { if (!has(cur, f) || (opts.overwriteDiffering && C.stable(cur[f]) !== C.stable(want[f]))) upd[f] = want[f]; });
    if (!Object.keys(upd).length) rows.push({ id, action: 'nothing-to-restore' });
    else { groups.push([{ op: 'update', path: 'employees/' + id, data: upd }]); rows.push({ id, action: 'restore', fields: Object.keys(upd).sort() }); }
    if (opts.dropPrivate && !opts.fromBackup && priv.has(id)) dropGroups.push([{ op: 'delete', path: 'employee_private/' + id }]);
  }
  // a private doc is dropped only AFTER every restore group is applied (applyGroups keeps order)
  return { groups: groups.concat(dropGroups), rows, problems: [] };
}

function summarise(cmd, ctx, rows, extra) {
  const c = countBy(rows, 'action');
  const lines = ['# employee_private split: ' + cmd, '', 'Project `' + ctx.project + '`, ' + ctx.generatedAt + ', mode ' + ctx.mode, '', '| result | docs |', '|---|---|'];
  Object.keys(c).sort().forEach((k) => lines.push('| ' + k + ' | ' + c[k] + ' |'));
  (extra || []).forEach((l) => lines.push(l));
  lines.push('', 'Field values are never written to this report; only doc ids, field names and (verify) salted short hashes.');
  return lines.join('\n') + '\n';
}

async function runSplit(store, cmd, opts) {
  const clock = opts.clock || (() => new Date());
  const generatedAt = clock().toISOString();
  const by = opts.by || 'tools/migrations/split-employee-private';
  const mode = opts.write ? 'APPLY' : (cmd === 'verify' ? 'READ ONLY' : 'DRY RUN');
  let rows = [], groups = [], extra = [], exitCode = 0, problems = [];
  if (cmd === 'copy') ({ groups, rows } = await planCopy(store, { refresh: opts.refresh, clock, by }));
  else if (cmd === 'verify') {
    const { emps, priv } = await readBoth(store);
    const h = salted(opts.salt || crypto.randomBytes(16));
    const seen = new Set();
    for (const d of emps) {
      seen.add(d.id);
      const hasAny = PRIVATE_FIELDS.some((f) => has(d.data, f));
      const p = priv.get(d.id) || null;
      if (!hasAny && !p) { rows.push({ id: d.id, action: 'no-private-data' }); continue; }
      const r = compareDoc(d.data, p, h);
      const nonMatch = Object.keys(r.fields).filter((f) => r.fields[f].status !== 'match');
      rows.push({ id: d.id, action: nonMatch.length ? r.status : 'match', fields: nonMatch.length ? r.fields : undefined });
    }
    for (const id of priv.keys()) if (!seen.has(id)) rows.push({ id, action: 'orphan-private-doc' });
    const bad = rows.filter((r) => !['match', 'no-private-data'].includes(r.action));
    if (bad.length) { exitCode = 2; extra.push('', '**' + bad.length + ' doc(s) are not a match. Do not run remove-old.** See details.json.'); }
    else extra.push('', 'Every doc matches field by field. (This is a statement about the data at ' + generatedAt + ' only.)');
  } else if (cmd === 'remove-old') {
    if (opts.write) {
      if (!opts.confirmRemoveOld) problems.push('remove-old needs --confirm-remove-old (Ammar\'s go).');
      if (!opts.backupDir) problems.push('remove-old needs --backup-dir <folder> of a verified backup.js export.');
      else {
        const v = verifyBackup(opts.backupDir);
        if (v.problems.length) problems.push('backup is not valid: ' + v.problems.join('; '));
        else {
          const m = v.manifest;
          if (m.project !== opts.project) problems.push('backup is from project "' + m.project + '", not "' + opts.project + '".');
          const ageH = (clock() - new Date(m.createdAt)) / 3600000;
          if (!(ageH >= 0 && ageH <= (opts.maxBackupAgeHours || 24))) problems.push('backup is ' + Math.round(ageH) + ' h old (limit ' + (opts.maxBackupAgeHours || 24) + ' h). Take a fresh one.');
          ['employees', 'employee_private'].forEach((n) => { if (!m.collections.some((c) => c.name === n)) problems.push('backup does not contain ' + n); });
        }
      }
    }
    if (!problems.length) ({ groups, rows } = await planRemove(store, {}));
  } else if (cmd === 'rollback') {
    const r = await planRollback(store, { fromBackup: opts.fromBackup, overwriteDiffering: opts.overwriteDiffering, dropPrivate: opts.dropPrivate });
    problems = r.problems; groups = r.groups; rows = r.rows;
  } else throw new Error('unknown subcommand "' + cmd + '" (copy | verify | remove-old | rollback)');

  const outDir = opts.out;
  C.mkdirp(outDir);
  const log = C.makeWriteLog(path.join(outDir, 'writes.log.jsonl'), clock);
  groups.forEach((g) => g.forEach((o) => log.add('intended', o)));
  let written = 0;
  if (opts.write && !problems.length) written = await C.applyGroups(store, groups, log);
  C.writeText(path.join(outDir, 'summary.md'), summarise(cmd, { project: opts.project, generatedAt, mode }, rows, extra.concat(problems.length ? ['', ...problems.map((p) => 'STOPPED: ' + p)] : [])));
  C.writeText(path.join(outDir, 'details.json'), JSON.stringify({ cmd, project: opts.project, generatedAt, mode, rows: rows.filter((r) => r.action !== 'no-private-data' && r.action !== 'skip-no-private-fields' && r.action !== 'nothing-to-remove') }, null, 2) + '\n');
  return { rows, intendedWrites: groups.reduce((n, g) => n + g.length, 0), written, outDir, exitCode, problems };
}

async function main(argv) {
  const args = C.parseArgs(argv, { bool: ['apply', 'dry-run', 'refresh', 'confirm-remove-old', 'overwrite-differing', 'drop-private'] });
  const cmd = args._[0];
  const g = C.guard(args);
  const cred = C.credentialsNote(g.project);
  const store = require('./lib/admin-store').openStore(g.project);
  const out = path.resolve(typeof args.out === 'string' ? args.out : path.join('migration-reports', 'split-' + cmd + '-' + g.project + '-' + C.utcStamp()));
  console.log('SPLIT ' + cmd + ' ' + (g.apply ? '(APPLY)' : '(no Firestore writes)') + '  project=' + g.project + '  credentials: ' + cred);
  const r = await runSplit(store, cmd, {
    project: g.project, write: g.apply, out, refresh: args.refresh === true, confirmRemoveOld: args['confirm-remove-old'] === true,
    backupDir: typeof args['backup-dir'] === 'string' ? path.resolve(args['backup-dir']) : '', maxBackupAgeHours: Number(args['max-backup-age-hours']) || 24,
    fromBackup: typeof args['from-backup'] === 'string' ? path.resolve(args['from-backup']) : '', overwriteDiffering: args['overwrite-differing'] === true, dropPrivate: args['drop-private'] === true
  });
  const c = countBy(r.rows, 'action');
  Object.keys(c).sort().forEach((k) => console.log('  ' + k.padEnd(28) + c[k]));
  if (r.problems.length) { console.error('STOPPED: ' + r.problems.join('; ')); process.exit(1); }
  console.log('  writes ' + (g.apply ? 'made: ' + r.written : 'intended (NOT made): ' + r.intendedWrites) + '   report: ' + r.outDir);
  if (r.exitCode) process.exit(r.exitCode);
}

module.exports = { runSplit, compareDoc, planCopy, planRemove, planRollback, PRIVATE_FIELDS };
if (require.main === module) main(process.argv.slice(2)).catch((e) => { console.error('ERROR: ' + e.message); process.exit(1); });
