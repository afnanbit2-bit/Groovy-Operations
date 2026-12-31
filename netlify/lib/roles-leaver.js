// ── Roles, not names: somebody has left ──────────────────────────────────
// Ends every open role of an INACTIVE employee the same day, tells the owners, and leaves them one task: disable the login by
// hand. Nothing here, or anywhere in the app, disables a login. Asked by role-grant (action leaver) when an exit is closed,
// and by role-expiry for whatever way a person was made inactive. Safe to run again: it finishes what is left and writes
// nothing twice. A person who comes back gets nothing back by itself: ended records stay ended.
//
// role_tasks/{id} (default database, written ONLY here; closed to every client by default deny):
//   {kind:'disable-login', employeeId, name, username, steps:[bool x4], createdAt, leftAt, doneAt, doneBy, doneByEmployeeId}
'use strict';
const GIVE = require('../../js/roles-give.js');
const core = require('./roles-server-core.js');
const store = require('./roles-server.js');
const people = require('./roles-people.js');
const { isActiveEmployee } = require('./signup-core.js');
const { isLegacyLoginUsername } = require('./legacy-logins.js');

const TASKS = 'role_tasks';
const RECENT_DAYS = 7;                  // how long the clock looks again at somebody who left without holding a role
const no = (status, error) => ({ ok: false, status, error });
const leftAt = emp => (typeof emp.deactivatedAt === 'number' ? emp.deactivatedAt : 0);
const rows = snap => snap.docs.map(d => Object.assign({}, d.data(), { id: d.id }));

// The usernames that still sign in for this person. A login that is disabled already needs no task.
async function workingLogins(admin, db, employeeId, emp) {
  const look = async f => { try { return await f(); } catch (e) { if (people.notFound(e)) return null; throw e; } };
  const accts = await people.accountsOf(db, employeeId), name = people.lower(emp.username);
  const users = await Promise.all(accts.map(a => look(() => admin.auth().getUser(a.uid))));
  if (isLegacyLoginUsername(name)) users.push(await look(() => admin.auth().getUserByEmail(name + '@groovy.op')));
  return Array.from(new Set(users.filter(u => u && !u.disabled && !people.isQa(u)).map(u => people.localPart(people.lower(u.email))).filter(Boolean)));
}

// One open task a person. A second one only when they came back and left again after the first was done.
async function ensureTask(db, employeeId, emp, logins, ended) {
  return db.runTransaction(async tx => {
    const all = rows(await tx.get(db.collection(TASKS).where('employeeId', '==', employeeId)));
    const open = all.find(t => t.doneAt === null);
    if (open) return open;
    const again = t => leftAt(emp) > t.leftAt || ended.some(a => a.from > t.createdAt);
    if (!logins.length || !all.every(again)) return null;
    const ref = db.collection(TASKS).doc();
    const t = { kind: 'disable-login', employeeId, name: people.text(emp.name), username: logins.join(', '), steps: GIVE.rogLeaverSteps.map(() => false), createdAt: Date.now(), leftAt: leftAt(emp), doneAt: null, doneBy: null, doneByEmployeeId: '' };
    tx.set(ref, t);
    return Object.assign({}, t, { id: ref.id });
  });
}

// by: {uid, employeeIds} or null for the clock. → a refusal, or {ok, ended:[role ids], kept:[role ids], vacant:[role ids], task}
async function runLeaver(admin, db, hdb, employeeId, by) {
  if (!people.goodId(employeeId)) return no(400, 'Choose an employee.');
  const snap = await people.employees(hdb).doc(employeeId).get();
  if (!snap.exists) return no(404, 'No employee with that id.');
  const emp = snap.data();
  if (isActiveEmployee(emp)) return no(409, 'This person is still active. Close the exit first.');
  // A duplicate record that was put away is not a person who left: the other record carries the same username.
  if (people.text(emp.username)) {
    const twins = (await people.employees(hdb).where('username', '==', emp.username).get()).docs.filter(d => d.id !== employeeId && isActiveEmployee(d.data()));
    if (twins.length) return no(409, 'Another active employee record has the same username. Move the roles by hand.');
  }
  const uids = (await people.accountsOf(db, employeeId)).map(a => a.uid);
  const b = await store.beginEnd(db, a => a.employeeId === employeeId || (!!a.uid && uids.includes(a.uid)),
    { by: by ? by.uid : 'system', byEmployeeId: (by && by.employeeIds[0]) || '', reason: 'Left the company', how: 'exit' });
  const ended = await store.completeEnds(admin, db, b.going);
  const task = await ensureTask(db, employeeId, emp, await workingLogins(admin, db, employeeId, emp), ended);
  const vacant = await people.tellVacant(admin, db, ended);
  // A bell says what happened and where the task is; the details stay in the task.
  await people.quietly('leaver bells', async () => {
    if (!task && !b.kept.length) return;
    const owners = await people.ownerLogins(admin, db), name = people.text(emp.name) || 'Somebody';
    const list = ended.map(a => people.label(a.role) + (a.cover ? ' (cover)' : '')).join(', ');
    if (task) await people.tell(db, 'leaver-' + task.id, owners, { title: name + ' has left', message: (list ? 'Roles ended: ' + list + '. ' : '') + 'A task for the owners is waiting: Roles, Leaver.', priority: 'high', actionRequired: true, relatedTo: task.id });
    for (const a of b.kept) await people.tell(db, 'last-owner-' + a.id, owners, { title: 'The Owner role needs a look', message: 'The only recorded Owner is not an active employee. Record another Owner, then remove this one.', priority: 'high', actionRequired: true, relatedTo: a.id });
  });
  const ids = l => l.map(a => a.role);
  return { ok: true, ended: ids(ended), kept: ids(b.kept), vacant, task: task && view(task) };
}

// The clock: every inactive employee who still holds a role, and whoever left in the last days.
async function sweep(admin, db, hdb, until) {
  const out = { leavers: 0, failed: 0, left: 0 };
  const [gone, open, tasks] = await Promise.all([people.employees(hdb).where('status', '==', 'inactive').get(), store.readOpen(db), db.collection(TASKS).get()]);
  const since = Date.now() - RECENT_DAYS * core.DAY_MS, holds = new Set(open.map(a => a.employeeId)), done = rows(tasks).filter(t => t.doneAt !== null);
  for (const d of gone.docs) {
    const at = leftAt(d.data());
    if (!holds.has(d.id) && (at < since || done.some(t => t.employeeId === d.id && t.leftAt >= at))) continue;
    if (Date.now() > until) { out.left++; continue; }
    try { const r = await runLeaver(admin, db, hdb, d.id, null); if (r.ok && r.ended.length) out.leavers++; }
    catch (e) { out.failed++; console.error('roles leaver failed', e && e.code ? e.code : 'error'); }
  }
  return out;
}

const view = t => ({ id: t.id, kind: t.kind, employeeId: t.employeeId, name: t.name, username: t.username, steps: t.steps, createdAt: t.createdAt, doneAt: t.doneAt, doneBy: t.doneBy });

// Newest first, open ones before done ones. returned: the person is active again, so the login may be in use.
async function listTasks(db, hdb) {
  const all = rows(await db.collection(TASKS).get()).sort((a, b) => (a.doneAt !== null) - (b.doneAt !== null) || b.createdAt - a.createdAt);
  const names = await people.namesOf(hdb, all.map(t => t.doneByEmployeeId));
  return Promise.all(all.map(async t => {
    const e = t.doneAt === null ? await people.employees(hdb).doc(t.employeeId).get() : null;
    return Object.assign(view(t), { doneBy: t.doneAt === null ? null : names.get(t.doneByEmployeeId) || 'An owner', returned: !!e && e.exists && isActiveEmployee(e.data()) });
  }));
}

// step 0 to 3: tick or untick. step 'done': the task is finished, only when all four are ticked. Asking twice changes nothing.
async function tickTask(db, caller, id, step, done) {
  if (!people.goodId(id)) return no(400, 'Choose a task.');
  const finish = step === 'done';
  if (!finish && !(Number.isInteger(step) && step >= 0 && step < GIVE.rogLeaverSteps.length)) return no(400, 'Unknown step.');
  if (typeof done !== 'boolean' || (finish && !done)) return no(400, 'Say whether the step is done.');
  const ref = db.collection(TASKS).doc(id);
  return db.runTransaction(async tx => {
    const s = await tx.get(ref), now = Date.now();
    if (!s.exists) return no(404, 'This task does not exist.');
    const t = Object.assign({}, s.data(), { id });
    if (t.doneAt !== null) return finish || t.steps[step] === done ? { ok: true, task: view(t) } : no(409, 'This task is finished.');
    const f = finish ? { doneAt: now, doneBy: caller.uid, doneByEmployeeId: caller.employeeIds[0] || '' } : { steps: t.steps.map((v, i) => (i === step ? done : v)) };
    if (finish && !t.steps.every(Boolean)) return no(409, 'Tick all four steps first.');
    tx.update(ref, f);
    if (finish) store.logTaskDone(tx, db, id, t.employeeId, now, caller);
    return { ok: true, task: view(Object.assign(t, f)) };
  });
}

module.exports = { runLeaver, sweep, listTasks, tickTask, RECENT_DAYS };
