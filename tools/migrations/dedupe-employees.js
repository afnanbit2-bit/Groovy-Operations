#!/usr/bin/env node
/* tools/migrations/dedupe-employees.js: find employee docs that are the same real person and ARCHIVE the extras.
   Nothing is deleted. A dry run is the default and writes nothing to Firestore.

   Dry run:  node tools/migrations/dedupe-employees.js --project <id> [--out <report folder>]
   Apply:    node tools/migrations/dedupe-employees.js --project <id> --apply --confirm-project=<id>
   Options:  --min-confidence high|medium   (default high: only duplicates sharing a username, machine id or CNIC with
                                              the kept record are archived; "medium" also accepts a name-only match)
             --repoint            also rewrite employeeId on referencing docs (payslips, loans, ...). OFF by default.
             --release-username   archived docs get username "" (old value kept in usernameWas), so a lookup by username
                                  can never land on an archived copy. OFF by default.
             --delete-originals   after the archive copy exists, delete the original employees/{id} doc. OFF by default.
             --by <label>         recorded as archivedBy (default tools/migrations/dedupe-employees)
   Field names read (all from js/hrm.js, see README): name, username, k40UserId, cnic, phone, status, department,
   designation, joinDate, updatedAt, createdAt, archived. The report prints only non-sensitive fields; CNIC and phone
   appear as the last 4 digits only; salary, bank and full CNIC/phone are never printed. */
'use strict';
const fs = require('fs');
const path = require('path');
const C = require('./lib/common');
const { REPOINT_FIELD_COLLECTIONS, ID_KEYED_COLLECTIONS } = require('./lib/collections');

// ── normalisers ────────────────────────────────────────────────────────────
const normName = (s) => String(s == null ? '' : s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ').trim().replace(/\s+/g, ' ');
const normUser = (s) => String(s == null ? '' : s).trim().toLowerCase();
const normMachine = (s) => { const t = String(s == null ? '' : s).trim(); return t === '' || /^0+$/.test(t) ? '' : t; };
const normCnic = (s) => { const d = C.digits(s); return d.length === 13 ? d : ''; };
function normPhone(s) {
  let d = C.digits(s);
  if (d.startsWith('0092')) d = '0' + d.slice(4); else if (d.startsWith('92') && d.length >= 12) d = '0' + d.slice(2);
  return d.length >= 10 ? d : '';
}
const tsMs = (v) => {
  if (v == null) return 0;
  if (typeof v === 'number') return v;
  if (typeof v === 'string') { const t = Date.parse(v); return isNaN(t) ? 0 : t; }
  if (typeof v._seconds === 'number') return v._seconds * 1000;
  if (typeof v.s === 'number') return v.s * 1000;
  if (typeof v.toMillis === 'function') return v.toMillis();
  return 0;
};
// The app's own meaning of "active": status !== 'inactive' (js/hrm.js:530, :582). An archived doc is never active.
const isActive = (e) => e.archived !== true && e.status !== 'inactive';

// ── history: how many documents point at each employee id (read-only) ──────
async function loadHistory(store) {
  const existing = new Set(await store.listRootCollections());
  const byId = {}, perColl = {};
  const bump = (id, coll) => { if (!id) return; byId[id] = (byId[id] || 0) + 1; ((perColl[id] = perColl[id] || {})[coll] = (perColl[id][coll] || 0) + 1); };
  for (const c of REPOINT_FIELD_COLLECTIONS) {
    if (!existing.has(c)) continue;
    for (const d of await store.listDocs(c)) bump(typeof d.data.employeeId === 'string' ? d.data.employeeId : '', c);
  }
  for (const c of ID_KEYED_COLLECTIONS) {
    if (!existing.has(c.name)) continue;
    for (const d of await store.listDocs(c.name)) bump(typeof d.data.employeeId === 'string' ? d.data.employeeId : (c.prefix ? d.id.split('_')[0] : d.id), c.name);
  }
  return { byId, perColl };
}

// ── the plan (pure) ────────────────────────────────────────────────────────
function evidence(e, hist) {
  return {
    id: e._id, name: e.name || '', username: e.username || '', department: e.department || '', designation: e.designation || '',
    status: e.archived === true ? 'archived' : (e.status || '(none = active)'), joinDate: e.joinDate || '', machineId: normMachine(e.k40UserId),
    cnicLast4: C.last4(e.cnic), phoneLast4: C.last4(e.phone), updatedAt: tsMs(e.updatedAt || e.createdAt) ? new Date(tsMs(e.updatedAt || e.createdAt)).toISOString().slice(0, 10) : '',
    historyDocs: (hist.byId || {})[e._id] || 0
  };
}

function buildPlan(employees, hist, opts) {
  opts = opts || {};
  const minConf = opts.minConfidence === 'medium' ? 'medium' : 'high';
  const all = employees.slice().sort((a, b) => (a._id < b._id ? -1 : 1));
  const pool = all.filter((e) => e.archived !== true);
  const alreadyArchived = all.length - pool.length;
  const n = pool.length;
  const parent = pool.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[Math.max(a, b)] = Math.min(a, b); };
  const keyFns = { machine: (e) => normMachine(e.k40UserId), cnic: (e) => normCnic(e.cnic), username: (e) => normUser(e.username), name: (e) => { const t = normName(e.name); return t.length >= 3 ? t : ''; } };
  Object.keys(keyFns).forEach((k) => {
    const m = new Map();
    pool.forEach((e, i) => { const v = keyFns[k](e); if (v) (m.get(v) || m.set(v, []).get(v)).push(i); });
    m.forEach((ix) => { for (let j = 1; j < ix.length; j++) union(ix[0], ix[j]); });
  });
  const comps = new Map();
  pool.forEach((e, i) => { const r = find(i); (comps.get(r) || comps.set(r, []).get(r)).push(e); });

  const rank = (a, b) => (isActive(b) - isActive(a)) || ((hist.byId[b._id] || 0) - (hist.byId[a._id] || 0))
    || ((normMachine(b.k40UserId) ? 1 : 0) - (normMachine(a.k40UserId) ? 1 : 0)) || (tsMs(b.updatedAt || b.createdAt) - tsMs(a.updatedAt || a.createdAt)) || (a._id < b._id ? -1 : 1);

  const archive = [], ambiguous = [], keep = [];
  let people = 0, singles = 0;
  const sharedKeys = (a, b) => ['machine', 'cnic', 'username', 'name'].filter((k) => { const x = keyFns[k](a); return x && x === keyFns[k](b); });
  const list = [...comps.values()].map((g) => g.slice().sort(rank)).sort((a, b) => (a[0]._id < b[0]._id ? -1 : 1));
  for (const g of list) {
    people++;
    if (g.length === 1) { singles++; keep.push(g[0]._id); continue; }
    const canon = g[0], rest = g.slice(1);
    const reasons = [];
    const actives = g.filter(isActive);
    if (actives.length > 1) reasons.push('two or more ACTIVE records (' + actives.length + '); never merged automatically');
    const ms = new Set(g.map((e) => normMachine(e.k40UserId)).filter(Boolean));
    if (ms.size > 1) reasons.push('different machine (K40) ids in one group');
    const cs = new Set(g.map((e) => normCnic(e.cnic)).filter(Boolean));
    if (cs.size > 1) reasons.push('different CNICs in one group');
    const groupBlocked = reasons.length > 0;
    const toArchive = [], held = [];
    for (const d of rest) {
      const shared = sharedKeys(canon, d);
      const strong = shared.filter((k) => k !== 'name');
      const conf = strong.length ? 'high' : (shared.length ? 'medium' : 'medium');
      const why = strong.length ? 'same ' + strong.join(' + ') + (shared.includes('name') ? ' + name' : '') + ' as the kept record'
        : shared.length ? 'same name only (no shared username, machine id or CNIC)' : 'linked through another record in the group (no key shared directly with the kept record)';
      const item = { oldId: d._id, newId: canon._id, reason: why + '; kept record ' + (isActive(canon) ? 'is the active one' : 'chosen by most history, then recency'), confidence: conf };
      if (groupBlocked) held.push(Object.assign(item, { holdReason: reasons.join('; ') }));
      else if (conf === 'high' || minConf === 'medium') toArchive.push(item);
      else held.push(Object.assign(item, { holdReason: 'medium confidence (' + why + '); re-run with --min-confidence medium to accept' }));
    }
    toArchive.forEach((x) => archive.push(x));
    if (held.length) {
      const holdWhy = [...new Set(held.map((h) => h.holdReason))];
      ambiguous.push({ kind: groupBlocked ? 'conflict' : 'confidence', reasons: holdWhy, proposedKeep: canon._id, members: g.map((e) => evidence(e, hist)), held: held.map((h) => h.oldId) });
    }
    // fields the kept record lacks that an archived copy has (non-sensitive names only)
    toArchive.forEach((x) => {
      const d = pool.find((e) => e._id === x.oldId);
      const gaps = ['k40UserId', 'joinDate', 'department', 'designation'].filter((f) => !String(canon[f] == null ? '' : canon[f]).trim() && String(d[f] == null ? '' : d[f]).trim());
      if (gaps.length) x.keptRecordLacks = gaps;
    });
    keep.push(canon._id);
  }
  // phone-only links across different groups: reported, never acted on
  const phoneMap = new Map();
  pool.forEach((e) => { const p = normPhone(e.phone); if (p) (phoneMap.get(p) || phoneMap.set(p, []).get(p)).push(e); });
  const rootOf = new Map(); pool.forEach((e, i) => rootOf.set(e._id, find(i)));
  phoneMap.forEach((ms) => {
    const roots = new Set(ms.map((e) => rootOf.get(e._id)));
    if (roots.size > 1) ambiguous.push({ kind: 'phone-only', reasons: ['same phone number on records that share no username, machine id, CNIC or name; may be two people in one household. Not acted on.'], proposedKeep: '', members: ms.map((e) => evidence(e, hist)), held: ms.map((e) => e._id) });
  });
  ambiguous.forEach((a, i) => { a.groupId = 'G' + String(i + 1).padStart(3, '0'); });
  const stats = {
    totalDocs: all.length, alreadyArchived, considered: pool.length, people, singles, duplicateGroups: people - singles,
    duplicatesToArchive: archive.length, ambiguousGroups: ambiguous.length, docsInAmbiguousGroups: new Set(ambiguous.flatMap((a) => a.members.map((m) => m.id))).size,
    activeKept: pool.filter((e) => keep.includes(e._id) && isActive(e)).length, minConfidence: minConf
  };
  const idMap = {}; archive.forEach((x) => { idMap[x.oldId] = x.newId; });
  return { stats, archive, ambiguous, idMap, keep };
}

// ── reports ────────────────────────────────────────────────────────────────
function renderReports(plan, ctx) {
  const s = plan.stats;
  const mapping = [C.csvLine(['oldId', 'newId', 'reason', 'confidence'])].concat(plan.archive.map((x) => C.csvLine([x.oldId, x.newId, x.reason, x.confidence]))).join('\n') + '\n';
  const cols = ['groupId', 'kind', 'proposedKeep', 'docId', 'name', 'username', 'department', 'designation', 'status', 'joinDate', 'machineId', 'cnicLast4', 'phoneLast4', 'updatedAt', 'historyDocs', 'reason'];
  const rows = [C.csvLine(cols)];
  plan.ambiguous.forEach((a) => a.members.forEach((m) => rows.push(C.csvLine([a.groupId, a.kind, a.proposedKeep, m.id, m.name, m.username, m.department, m.designation, m.status, m.joinDate, m.machineId, m.cnicLast4, m.phoneLast4, m.updatedAt, m.historyDocs, a.reasons.join(' | ')]))));
  const md = ['# Ambiguous groups for Ammar to decide', '', 'Nothing in these groups is archived by the tool. Fields shown are non-sensitive only (CNIC and phone as last 4 digits; no salary, bank or full numbers).', ''];
  if (!plan.ambiguous.length) md.push('None.');
  plan.ambiguous.forEach((a) => {
    md.push('## ' + a.groupId + '  (' + a.kind + ')', '', 'Why: ' + a.reasons.join('; '), a.proposedKeep ? 'Proposed record to keep: `' + a.proposedKeep + '`' : '', '',
      '| doc id | name | username | department | designation | status | joined | machine id | CNIC | phone | updated | linked docs |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
    a.members.forEach((m) => md.push('| ' + [m.id, m.name, m.username, m.department, m.designation, m.status, m.joinDate, m.machineId, m.cnicLast4, m.phoneLast4, m.updatedAt, m.historyDocs].map((x) => String(x).replace(/\|/g, '/')).join(' | ') + ' |'));
    md.push('');
  });
  const summary = [
    '# Employee dedupe report', '',
    'Project: `' + ctx.project + '`   Generated: ' + ctx.generatedAt + '   Mode: ' + ctx.mode, '',
    '| what | count |', '|---|---|',
    '| employee docs read | ' + s.totalDocs + ' |', '| already archived (skipped) | ' + s.alreadyArchived + ' |',
    '| people (groups, including single-record people) | ' + s.people + ' |', '| people with one record only | ' + s.singles + ' |',
    '| people with duplicates | ' + s.duplicateGroups + ' |', '| duplicate docs to ARCHIVE | ' + s.duplicatesToArchive + ' |',
    '| ambiguous groups (Ammar decides) | ' + s.ambiguousGroups + ' |', '| docs inside ambiguous groups | ' + s.docsInAmbiguousGroups + ' |',
    '| active records kept | ' + s.activeKept + ' |', '| confidence floor | ' + s.minConfidence + ' |', '',
    '## What apply does', '',
    '1. Copies each duplicate to `employees_archive/{oldId}` (all its fields, plus archivedAt, archivedBy, mergedInto, reason).',
    '2. Writes `employee_id_map/{oldId}` = {newId}.',
    '3. Marks the original in place: `archived:true`, `mergedInto`, `active:false`, `status:"inactive"`. Nothing is deleted unless `--delete-originals` is passed.',
    '4. History documents (payslips, loans, ...) are NOT rewritten unless `--repoint` is passed. Counts of what a repoint would touch: see archive-plan.json `repoint`.', '',
    '## Where the app still sees archived copies (read from the code, 17 Dec 2026)', '',
    '- No file in js/ reads an `archived` field (grep found none), so the flag by itself hides nothing. What hides a record is `status:"inactive"`: the employees list filters `status!=="inactive"` (js/hrm.js:530).',
    '- js/hrm.js:76 still loads EVERY employee doc, archived or not, into `allEmployees`. Lookups by id (old payslips, exits, history) therefore still find the archived copy, which is wanted.',
    '- js/hrm.js:90 picks the session employee with `allEmployees.find(x => x.username === session.u)`. An archived copy that keeps the same username can be returned instead of the kept record. The 557 inactive duplicates already have this exposure today. `--release-username` removes it on the archived docs.',
    '- staff_directory/{oldId} entries stay (active:false). Attendance in the Realtime DB is keyed by machine id, not employee doc id, so it is not affected.', ''
  ];
  if (ctx.repoint) {
    summary.push('## Documents that point at an archived id', '', '| collection | docs | handled by --repoint |', '|---|---|---|');
    Object.keys(ctx.repoint).forEach((c) => summary.push('| ' + c + ' | ' + ctx.repoint[c].docs + ' | ' + (ctx.repoint[c].idKeyed ? 'no (doc id embeds the employee id)' : 'yes, only if the flag is passed') + ' |'));
    summary.push('');
  }
  return { 'mapping.csv': mapping, 'ambiguous.csv': rows.join('\n') + '\n', 'ambiguous.md': md.join('\n') + '\n', 'summary.md': summary.join('\n') };
}

// ── apply ──────────────────────────────────────────────────────────────────
// Resolves old -> final id through the map (an id that was later itself archived); stops on a cycle.
function resolveId(map, id) { const seen = new Set(); let cur = id; while (map[cur] && !seen.has(cur)) { seen.add(cur); cur = map[cur]; } return seen.has(cur) ? id : cur; }

async function runDedupe(store, opts) {
  const clock = opts.clock || (() => new Date());
  const nowIso = clock().toISOString();
  const by = opts.by || 'tools/migrations/dedupe-employees';
  const outDir = opts.out;
  const docs = (await store.listDocs('employees')).map((d) => Object.assign({}, d.data, { _id: d.id }));
  const hist = await loadHistory(store);
  const plan = buildPlan(docs, hist, { minConfidence: opts.minConfidence });
  const existingMap = {};
  (await store.listRootCollections()).includes('employee_id_map') && (await store.listDocs('employee_id_map')).forEach((d) => { if (d.data && d.data.newId) existingMap[d.id] = d.data.newId; });
  const fullMap = Object.assign({}, existingMap, plan.idMap);

  const groups = [];
  for (const x of plan.archive) {
    const orig = docs.find((e) => e._id === x.oldId);
    const { _id, ...origData } = orig;
    const arch = await store.getDoc('employees_archive/' + x.oldId);
    const mapDoc = await store.getDoc('employee_id_map/' + x.oldId);
    const g = [];
    if (!arch || arch.mergedInto !== x.newId) {
      g.push({ op: 'set', path: 'employees_archive/' + x.oldId, data: Object.assign({}, origData, { archivedAt: arch && arch.archivedAt ? arch.archivedAt : nowIso, archivedBy: by, mergedInto: x.newId, reason: x.reason, originalId: x.oldId }) });
    }
    if (!mapDoc || mapDoc.newId !== x.newId) g.push({ op: 'set', path: 'employee_id_map/' + x.oldId, data: { oldId: x.oldId, newId: x.newId, reason: x.reason, confidence: x.confidence, mappedAt: nowIso, mappedBy: by } });
    if (opts.deleteOriginals) g.push({ op: 'delete', path: 'employees/' + x.oldId });
    else {
      const upd = { archived: true, mergedInto: x.newId, active: false, status: 'inactive', archivedAt: nowIso, archivedBy: by };
      if (opts.releaseUsername && String(origData.username || '').trim()) { upd.usernameWas = origData.username; upd.username = ''; }
      g.push({ op: 'update', path: 'employees/' + x.oldId, data: upd });
    }
    groups.push(g);
  }

  // references: counted always (read-only), rewritten only with --repoint
  const existing = new Set(await store.listRootCollections());
  const repointInfo = {};
  const repointOps = [];
  const archivedIds = new Set(Object.keys(fullMap));
  for (const c of REPOINT_FIELD_COLLECTIONS) {
    if (!existing.has(c)) continue;
    for (const d of await store.listDocs(c)) {
      const eid = d.data.employeeId;
      if (typeof eid === 'string' && archivedIds.has(eid)) {
        (repointInfo[c] = repointInfo[c] || { docs: 0, idKeyed: false }).docs++;
        if (opts.repoint) repointOps.push([{ op: 'update', path: d.path, data: Object.assign({ employeeId: resolveId(fullMap, eid), repointedAt: nowIso }, d.data.employeeIdWas ? {} : { employeeIdWas: eid }) }]);
      }
    }
  }
  for (const c of ID_KEYED_COLLECTIONS) {
    if (!existing.has(c.name)) continue;
    for (const d of await store.listDocs(c.name)) {
      const eid = typeof d.data.employeeId === 'string' ? d.data.employeeId : (c.prefix ? d.id.split('_')[0] : d.id);
      if (archivedIds.has(eid)) (repointInfo[c.name] = repointInfo[c.name] || { docs: 0, idKeyed: true }).docs++;
    }
  }
  plan.repoint = repointInfo;

  const mode = opts.write ? 'APPLY' : 'DRY RUN';
  const files = renderReports(plan, { project: opts.project, generatedAt: nowIso, mode, repoint: repointInfo });
  C.mkdirp(outDir);
  Object.keys(files).forEach((f) => C.writeText(path.join(outDir, f), files[f]));
  C.writeText(path.join(outDir, 'archive-plan.json'), JSON.stringify({ project: opts.project, generatedAt: nowIso, options: { minConfidence: plan.stats.minConfidence, repoint: !!opts.repoint, deleteOriginals: !!opts.deleteOriginals, releaseUsername: !!opts.releaseUsername }, stats: plan.stats, archive: plan.archive, ambiguousGroups: plan.ambiguous.map((a) => ({ groupId: a.groupId, kind: a.kind, proposedKeep: a.proposedKeep, docIds: a.members.map((m) => m.id) })), repoint: repointInfo }, null, 2) + '\n');
  const log = C.makeWriteLog(path.join(outDir, 'writes.log.jsonl'), clock);
  const all = groups.concat(repointOps);
  all.forEach((g) => g.forEach((o) => log.add('intended', o)));
  let written = 0;
  if (opts.write) written = await C.applyGroups(store, all, log);
  return { plan, files: Object.keys(files).concat(['archive-plan.json', 'writes.log.jsonl']), intendedWrites: all.reduce((n, g) => n + g.length, 0), written, outDir };
}

async function main(argv) {
  const args = C.parseArgs(argv, { bool: ['apply', 'dry-run', 'repoint', 'release-username', 'delete-originals'] });
  const g = C.guard(args);
  const cred = C.credentialsNote(g.project);
  const store = require('./lib/admin-store').openStore(g.project);
  const out = path.resolve(typeof args.out === 'string' ? args.out : path.join('migration-reports', 'dedupe-' + g.project + '-' + C.utcStamp()));
  console.log((g.apply ? 'DEDUPE APPLY' : 'DEDUPE DRY RUN (no Firestore writes)') + '  project=' + g.project + '  credentials: ' + cred);
  const r = await runDedupe(store, { project: g.project, write: g.apply, out, minConfidence: args['min-confidence'], repoint: args.repoint === true, releaseUsername: args['release-username'] === true, deleteOriginals: args['delete-originals'] === true, by: typeof args.by === 'string' ? args.by : undefined });
  const s = r.plan.stats;
  console.log('  docs ' + s.totalDocs + ' | people ' + s.people + ' | duplicates to archive ' + s.duplicatesToArchive + ' | ambiguous groups ' + s.ambiguousGroups);
  console.log('  writes ' + (g.apply ? 'made: ' + r.written : 'intended (NOT made): ' + r.intendedWrites));
  console.log('  report folder: ' + r.outDir + '  (summary.md, mapping.csv, ambiguous.csv, ambiguous.md, archive-plan.json, writes.log.jsonl)');
  if (!g.apply) console.log('Review the report, then add --apply --confirm-project=' + g.project + '.');
}

module.exports = { buildPlan, runDedupe, renderReports, loadHistory, normName, normPhone, normCnic, normMachine, isActive, resolveId };
if (require.main === module) main(process.argv.slice(2)).catch((e) => { console.error('ERROR: ' + e.message); process.exit(1); });
