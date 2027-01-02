// ── role-grant: the role screens' one door (Roles, not names: steps 2 and 4) ──
// POST {action, idToken, ...}. OFF unless ROLES_ENABLED=1 (netlify/lib/roles-server-core.js). Details: docs/claude/roles.md.
// Dates are epoch ms, roles are ids of js/roles-core.js. A refusal is {ok:false, error} in plain words.
//
//   board   {}                                                  the staff list and every open role, for the screens
//   log     {before?, limit?}                                   who, to whom, which role, when, why; newest first
//   mine    {}                                                  the caller's own roles (the banner of somebody who covers)
//   list                                                        the open roles the caller may manage
//   grant   {role, employeeId, username?|uid?, reason, from?, to?, cover?:{forEmployeeId}, extendReason?}
//                                                               a label needs no login; for anybody else without one the role waits
//   remove  {id, reason, handTo?}                               id: the assignment. handTo: an employee, kept in the log only
//   resync  {uid?}                                              Owner only: claims recomputed from the records
//   leaver  {employeeId}                                        ends the roles of somebody who IS inactive already (roles-leaver.js)
//   tasks   {}  /  task {id, step, done}                        Owner only: the task to disable a leaver's login by hand
//
// WHO: the caller's OWN verified ID token says which login this is, and nothing more. What that login may do is read from
// the live assignment records, never from the token's `r`. Refused: an act-as session, a disabled or revoked login. The
// look-only test login reads board, log, tasks and mine, and is refused everything else. A change reaches the person when
// their token refreshes, up to about an hour later.
'use strict';
const ROL = require('../../js/roles-core.js');
const GIVE = require('../../js/roles-give.js');
const srv = require('../lib/signup-server.js');
const core = require('../lib/roles-server-core.js');
const store = require('../lib/roles-server.js');
const people = require('../lib/roles-people.js');
const leaver = require('../lib/roles-leaver.js');
const { isActiveEmployee } = require('../lib/signup-core.js');
const { hrmFirestore } = require('../lib/hrm-firestore.js');

const LOOK = ['board', 'log', 'tasks', 'mine'];
const fail = (code, error, extra) => srv.json(code, Object.assign({ ok: false, error }, extra));
const LATER = 'It is tried again within 15 minutes.';

// c: {admin, db, hdb, caller, look, body}. The caller's rights now, and the roles they may manage.
async function standing(c) {
  const open = await store.readOpen(c.db), now = Date.now();
  if (c.look) return { open, now, codes: [], bootstrap: false, mine: [], reads: true };
  const me = core.callerStanding(c.caller, open, now);
  const mine = ROL.ROL_TABLE.filter(r => ROL.rolHas(me.codes, ...r.grantedBy)).map(r => r.code);
  return { open, now, codes: me.codes, bootstrap: me.bootstrap, mine, reads: mine.length > 0 };
}
const NOT = () => fail(403, 'Not allowed.');
const coverOf = a => (a.cover ? { forEmployeeId: a.cover.forEmployeeId } : null);

async function doBoard(c) {
  const s = await standing(c);
  if (!s.reads) return NOT();
  const list = await people.directory(c.db, c.hdb), names = new Map(list.map(p => [p.employeeId, p.name]));
  return srv.json(200, {
    ok: true, now: s.now, look: !!c.look,
    me: { employeeIds: c.look ? [] : c.caller.employeeIds, codes: s.codes, bootstrap: s.bootstrap, isOwner: ROL.rolHas(s.codes, 'own') },
    people: list,
    assignments: s.open.sort((a, b) => a.from - b.from).map(a => ({
      id: a.id, role: a.role, employeeId: a.employeeId, from: a.from, to: a.to, cover: coverOf(a), state: GIVE.rogState(a, s.now), reason: a.reason || '',
      givenByName: names.get(a.givenByEmployeeId) || ''
    }))
  });
}

// What a stored log line is called on the screen.
function whatOf(r) {
  if (r.action === 'grant') return r.cover ? 'cover' : 'given';
  if (r.action === 'signup' || r.action === 'exit') return r.action;
  return r.cover ? 'cover-ended' : (r.action === 'expiry' ? 'expired' : 'removed');
}
async function doLog(c) {
  const b = c.body, before = b.before === undefined || b.before === null ? null : b.before, limit = b.limit === undefined ? 50 : b.limit;
  if ((before !== null && !Number.isFinite(before)) || !Number.isInteger(limit) || limit < 1 || limit > 200) return fail(400, 'Unknown page.');
  if (!(await standing(c)).reads) return NOT();
  const page = await store.readLog(c.db, before, limit);
  const names = await people.namesOf(c.hdb, page.rows.flatMap(r => [r.employeeId, r.byEmployeeId, r.handTo, r.cover && r.cover.forEmployeeId]));
  const name = id => names.get(id) || '';
  return srv.json(200, {
    ok: true, more: page.more, rows: page.rows.map(r => ({
      at: r.at, what: whatOf(r), role: r.role, employeeId: r.employeeId, name: name(r.employeeId), byName: name(r.byEmployeeId) || (r.by === 'expiry' || r.by === 'system' ? 'Automatic' : ''),
      reason: r.reason, to: r.to, forName: r.cover ? name(r.cover.forEmployeeId) : '', handToName: name(r.handTo)
    }))
  });
}

async function doMine(c) {
  if (c.look) return srv.json(200, { ok: true, now: Date.now(), assignments: [] });
  const s = await standing(c), own = s.open.filter(a => a.uid === c.caller.uid || c.caller.employeeIds.includes(a.employeeId));
  const names = await people.namesOf(c.hdb, own.map(a => a.cover && a.cover.forEmployeeId));
  return srv.json(200, { ok: true, now: s.now, assignments: own.map(a => ({
    id: a.id, role: a.role, from: a.from, to: a.to, state: GIVE.rogState(a, s.now), cover: a.cover ? { forEmployeeId: a.cover.forEmployeeId, forName: names.get(a.cover.forEmployeeId) || '' } : null
  })) });
}

async function doList(c) {
  const s = await standing(c);
  if (!s.reads) return NOT();
  return srv.json(200, {
    ok: true, bootstrap: s.bootstrap, grantable: s.mine.filter(x => ROL.rolCanGrant(s.codes, x, { self: false })),
    assignments: s.open.filter(a => s.mine.indexOf(a.code) >= 0).sort((a, b) => a.from - b.from).map(a => ({
      id: a.id, role: a.role, code: a.code, employeeId: a.employeeId, uid: a.uid, from: a.from, to: a.to, cover: coverOf(a), givenBy: a.givenBy, reason: a.reason, state: GIVE.rogState(a, s.now)
    }))
  });
}

async function doGrant(c) {
  const b = c.body, row = ROL.rolById(b.role) || ROL.rolByCode(b.role), cover = b.cover === undefined ? null : b.cover;
  if (!row) return fail(400, 'Unknown role.');
  if (cover !== null && (typeof cover !== 'object' || !people.goodId(cover.forEmployeeId))) return fail(400, 'Choose who is covered.');
  const t = await people.resolveTarget(c.admin, c.db, c.hdb, b, ROL.rolIsLabel(row.code));
  if (t.refuse) return fail(t.refuse.status, t.refuse.error);
  const d = await store.recordGrant(c.db, {
    caller: c.caller, target: t.target, role: row.id, from: b.from, to: b.to, cover, reason: b.reason, extendReason: b.extendReason, nameOf: await people.holderNames(c.db, c.hdb, [row.id])
  });
  if (!d.ok) return fail(d.status, d.error, { useCover: !!d.useCover });
  const a = d.record, state = GIVE.rogState(a, Date.now());
  if (a.cover) await people.tellCover(c.admin, c.db, c.hdb, a);
  if (a.uid === null) return srv.json(200, { ok: true, id: a.id, codes: [], state });
  try {
    const s = await store.syncClaims(c.admin, c.db, a.uid);
    if (s.missing) throw Object.assign(new Error('gone'), { code: 'auth/user-not-found' });
    return srv.json(200, { ok: true, id: a.id, codes: s.codes, state });
  } catch (e) {
    console.error('role-grant claims failed', e && e.code ? e.code : 'error');
    return fail(502, 'The role is recorded but does not work yet. ' + LATER, { recorded: true, id: a.id });
  }
}

async function doRemove(c) {
  const b = c.body, handTo = b.handTo === undefined || b.handTo === null || b.handTo === '' ? null : b.handTo;
  if (!people.goodId(b.id)) return fail(400, 'Choose a role to end.');
  const rec = await store.readOne(c.db, b.id);
  if (!rec) return fail(404, 'This role is not held any more.');
  if (handTo !== null) {
    if (!people.goodId(handTo) || handTo === rec.employeeId) return fail(400, 'Choose another person for the open work.');
    const h = await people.employees(c.hdb).doc(handTo).get();
    if (!h.exists || !isActiveEmployee(h.data())) return fail(400, 'The person who takes the open work is not an active employee.');
  }
  const es = await people.employees(c.hdb).doc(rec.employeeId).get();
  const d = await store.beginRemove(c.db, c.caller, b.id, es.exists ? people.lower(es.data().username) : '', b.reason, handTo);
  if (!d.ok) return fail(d.status, d.error);
  try {
    // A deleted login has nothing left to take away; a label, or a role that waited for a login (no uid), never put anything there.
    const s = d.uid ? await store.syncClaims(c.admin, c.db, d.uid) : { codes: [] };
    const ended = await store.finishEnd(c.db, b.id);
    const vacant = ended ? await people.tellVacant(c.admin, c.db, [ended]) : [];
    return srv.json(200, { ok: true, id: b.id, codes: s.codes, vacant: vacant.length > 0 });
  } catch (e) {
    console.error('role-grant removal unfinished', e && e.code ? e.code : 'error');
    return fail(502, 'The removal has begun but is not finished. ' + LATER, { recorded: true, id: b.id });
  }
}

async function doResync(c) {
  if (!ROL.rolHas((await standing(c)).codes, 'own')) return NOT();
  if (c.body.uid !== undefined && !people.goodId(c.body.uid)) return fail(400, 'Unknown login.');
  const report = await store.maintain(c.admin, c.db, { uid: c.body.uid, until: Date.now() + 40000 });
  return srv.json(report.failed ? 502 : 200, { ok: !report.failed, report });
}

// Anybody of the staff who closed an exit may ask: the employee record decides, not the caller, and the clock would do the same
// within 15 minutes. What was ended is told only to those who may see the board.
async function doLeaver(c) {
  if (!c.caller.username) return NOT();
  const sees = (await standing(c)).reads;
  let r;
  try { r = await leaver.runLeaver(c.admin, c.db, c.hdb, c.body.employeeId, c.caller); }
  catch (e) {
    console.error('role-grant leaver unfinished', e && e.code ? e.code : 'error');
    return fail(502, 'The roles of this person are not all ended yet. ' + LATER);
  }
  if (!r.ok) return fail(r.status, r.error);
  return srv.json(200, sees ? r : { ok: true });
}

async function doTasks(c) {
  if (!c.look && !ROL.rolHas((await standing(c)).codes, 'own')) return NOT();
  return srv.json(200, { ok: true, tasks: await leaver.listTasks(c.db, c.hdb) });
}
async function doTask(c) {
  if (!ROL.rolHas((await standing(c)).codes, 'own')) return NOT();
  const r = await leaver.tickTask(c.db, c.caller, c.body.id, c.body.step, c.body.done);
  if (!r.ok) return fail(r.status, r.error);
  const task = (await leaver.listTasks(c.db, c.hdb)).find(t => t.id === r.task.id);
  return srv.json(200, { ok: true, task });
}

const ACTIONS = new Map(Object.entries({ board: doBoard, log: doLog, mine: doMine, list: doList, grant: doGrant, remove: doRemove, resync: doResync, leaver: doLeaver, tasks: doTasks, task: doTask }));

const handler = async function (event) {
  if (event.httpMethod !== 'POST') return fail(405, 'POST only');
  if (!core.rolesEnabled()) return fail(503, 'Roles are not switched on yet.');
  const body = srv.parseBody(event);
  if (!body) return fail(400, 'Invalid request.');
  try {
    const admin = srv.getAdmin(), db = admin.firestore(), hdb = hrmFirestore(admin);
    const v = await people.verifyCaller(admin, db, hdb, body.idToken);
    if (v.refuse) return fail(v.refuse.status, v.refuse.error);
    if (v.look && !LOOK.includes(body.action)) return NOT();
    const act = ACTIONS.get(body.action);
    return act ? await act({ admin, db, hdb, caller: v.caller, look: v.look, body }) : fail(400, 'Unknown action.');
  } catch (e) {
    console.error('role-grant failed', e && e.code ? e.code : 'error');
    return fail(500, 'Something went wrong. Try again.');
  }
};

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
