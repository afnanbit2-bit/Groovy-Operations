// ── Roles, not names: who is asking, about whom, and who is told ─────────
// The people side of the role functions: the caller's login, the employee and their login, the staff list a screen may
// see, and the bells. Employees are read through hrmFirestore (they can live in the second HR database); logins, records and
// bells stay in the default one. Rules: js/roles-give.js. Records: roles-server.js. Details: docs/claude/roles.md.
'use strict';
const ROL = require('../../js/roles-core.js');
const GIVE = require('../../js/roles-give.js');
const actas = require('./actas-core.js');
const core = require('./roles-server-core.js');
const store = require('./roles-server.js');
const { OWNER_EMAILS, isActiveEmployee, employeeHasLogin } = require('./signup-core.js');
const { isLegacyLoginUsername } = require('./legacy-logins.js');
const { QA_EMAIL, QA_UID } = require('./bridge-core.js');

const DOMAIN = '@groovy.op';
const no = (status, error) => ({ refuse: { status, error } });
const goodId = v => typeof v === 'string' && /^[^/]{1,128}$/.test(v) && v !== '.' && v !== '..';
const lower = v => String(v == null ? '' : v).trim().toLowerCase();
const text = v => (typeof v === 'string' ? v.trim() : '');
const isQa = u => u.uid === QA_UID || lower(u.email) === QA_EMAIL;
const localPart = email => (email.endsWith(DOMAIN) ? email.slice(0, -DOMAIN.length) : '');
const notFound = e => !!e && e.code === 'auth/user-not-found';
const employees = hdb => hdb.collection('employees');
const accountsOf = async (db, employeeId) => (await db.collection('user_accounts').where('employeeId', '==', employeeId).get()).docs.map(d => Object.assign({}, d.data(), { uid: d.id }));

// The login as the rules know it: {uid, email, username, employeeIds}. rec: a fresh Admin SDK user record.
async function callerOf(db, hdb, rec, account) {
  const held = store.rows(await store.openQuery(db).where('uid', '==', rec.uid).get());
  const email = lower(rec.email), username = localPart(email);
  // A built-in login has no account document: the employee record that carries its username is the link.
  const own = isLegacyLoginUsername(username) ? (await employees(hdb).where('username', '==', username).get()).docs.map(d => d.id) : [];
  const ids = [account && account.employeeId, rec.customClaims && rec.customClaims.empId].concat(held.map(x => x.employeeId), own).filter(x => typeof x === 'string' && x);
  return { uid: rec.uid, email, username, employeeIds: Array.from(new Set(ids)) };
}

// → {caller}, {look:true} for the test login (it may look and nothing else), or {refuse}. The login's own record is asked for the
// address: a passkey session's token carries none.
async function verifyCaller(admin, db, hdb, idToken) {
  const out = no(401, 'Sign in again and retry.');
  if (!idToken || typeof idToken !== 'string') return out;
  let t, rec;
  try { t = await admin.auth().verifyIdToken(idToken, true); rec = await admin.auth().getUser(t.uid); } catch (_) { return out; }
  if (actas.isActing(t)) return no(403, actas.BLOCKED_MSG);
  if (rec.disabled) return no(403, 'Not allowed.');
  if (isQa(rec) || isQa(t)) return { look: true };
  const acct = await db.collection('user_accounts').doc(t.uid).get();
  const a = acct.exists ? acct.data() : null;
  if (a && a.status !== 'active') return no(403, 'Not allowed.');
  return { caller: await callerOf(db, hdb, rec, a) };
}

// The person and their login, checked against each other. → {target, employee} or {refuse}. target.uid is null for a label, which the
// employee holds alone, and for somebody who has no login yet: the role then waits for their sign-up.
async function resolveTarget(admin, db, hdb, body, isLabel) {
  if (!goodId(body.employeeId)) return no(400, 'Choose an employee.');
  const es = await employees(hdb).doc(body.employeeId).get();
  const emp = es.exists ? es.data() : null;
  if (!emp || !isActiveEmployee(emp)) return no(404, 'No active employee with that id.');
  const empUser = lower(emp.username), wait = { target: { uid: null, employeeId: body.employeeId, username: empUser }, employee: emp };
  if (isLabel) return wait;
  const none = no(404, 'This person has no working login.');
  let uid = '', name = '', mayWait = false;
  if (body.uid !== undefined) { if (!goodId(body.uid)) return none; uid = body.uid; }
  else if (body.username !== undefined) { name = lower(body.username); if (!actas.USERNAME_RE.test(name)) return none; }
  else {
    const accts = await accountsOf(db, body.employeeId), live = accts.filter(a => a.status === 'active');
    if (accts.length) {
      if (!live.length) return none;
      const mine = live.find(a => lower(a.username) === empUser) || (live.length === 1 ? live[0] : null);
      if (!mine) return no(409, 'This person has more than one login. Say which one.');
      uid = mine.uid;
    } else if (!actas.USERNAME_RE.test(empUser)) return wait;
    else { name = empUser; mayWait = !isLegacyLoginUsername(empUser); }      // a username on the record is not yet a login
  }
  let user;
  try { user = uid ? await admin.auth().getUser(uid) : await admin.auth().getUserByEmail(name + DOMAIN); }
  catch (e) { if (notFound(e)) return mayWait ? wait : none; throw e; }
  if (user.disabled) return none;
  const username = localPart(lower(user.email));
  if (!username || isQa(user)) return no(403, 'This login cannot hold a role.');
  // A sign-up login names its employee in user_accounts. A built-in login has no such document: there the employee
  // record must carry its username.
  const acct = await db.collection('user_accounts').doc(user.uid).get();
  const linked = acct.exists ? acct.data().status === 'active' && acct.data().employeeId === body.employeeId
    : isLegacyLoginUsername(username) && empUser === username;
  if (!linked) return no(409, 'That login does not belong to that employee.');
  return { target: { uid: user.uid, employeeId: body.employeeId, username, claims: user.customClaims }, employee: emp };
}

// id → name, for a few people.
async function namesOf(hdb, ids) {
  const list = Array.from(new Set(ids)).filter(goodId), m = new Map();
  (await Promise.all(list.map(id => employees(hdb).doc(id).get()))).forEach((s, i) => { if (s.exists) m.set(list[i], text(s.data().name)); });
  return m;
}
// The names a refusal may have to say: who holds the one-holder seats asked for. Read before the transaction.
async function holderNames(db, hdb, roleIds) {
  const codes = roleIds.map(ROL.rolById).filter(r => r && r.one).map(r => r.code);
  const m = codes.length ? await namesOf(hdb, (await store.readOpen(db)).filter(a => codes.includes(a.code)).map(a => a.employeeId)) : new Map();
  return id => m.get(id) || '';
}

// The staff list of the screens. ONLY these fields leave the server: no phone, CNIC, pay, bank or address.
async function directory(db, hdb) {
  const [emps, accts] = await Promise.all([employees(hdb).get(), db.collection('user_accounts').get()]);
  const have = new Set(accts.docs.map(d => d.data()).filter(a => a.status === 'active').map(a => a.employeeId));
  return emps.docs.map(d => {
    const e = d.data();
    return { employeeId: d.id, name: text(e.name), title: text(e.designation), department: text(e.department), login: employeeHasLogin(d.id, e, have), active: isActiveEmployee(e) };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

// ── Bells: rows of hrm_notifications in the shape of every other writer (netlify/lib/postex-health.js) ──
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const day = ms => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Karachi' });
const label = id => (ROL.rolById(id) || {}).label || id;

async function usernameOf(admin, db, uid) {
  if (!uid) return '';
  const a = await db.collection('user_accounts').doc(uid).get();
  if (a.exists) return lower(a.data().username);
  try { return localPart(lower((await admin.auth().getUser(uid)).email)); } catch (e) { if (notFound(e)) return ''; throw e; }
}
// The built-in owner logins and everybody who holds the Owner role now.
async function ownerLogins(admin, db) {
  const uids = (await store.readOpen(db)).filter(a => a.code === 'own' && core.isActive(a, Date.now())).map(a => a.uid);
  return Array.from(new Set(OWNER_EMAILS.map(localPart).concat(await Promise.all(uids.map(u => usernameOf(admin, db, u)))))).filter(Boolean);
}
// key says what happened, so the same news is written once: a bell that is there, read or not, is left alone. A bell that fails
// never undoes what it tells about. → did all of them get there?
async function tell(db, key, users, b) {
  try {
    for (const user of users.filter(Boolean)) {
      const id = 'role-' + key + '-' + user, ref = db.collection('hrm_notifications').doc(id);
      if ((await ref.get()).exists) continue;
      await ref.set({
        id, type: 'roles', title: esc(b.title), message: esc(b.message), forUser: user, forRole: '', relatedTo: b.relatedTo || 'roles', createdAt: Date.now(), readBy: [],
        priority: b.priority || 'normal', actionRequired: !!b.actionRequired, actionUrl: ''
      });
    }
    return true;
  } catch (e) { console.error('roles bell failed', e && e.code ? e.code : 'error'); return false; }
}
const quietly = async (what, f) => { try { return await f(); } catch (e) { console.error('roles ' + what + ' failed', e && e.code ? e.code : 'error'); return null; } };

// Records that were just ended: a one-holder seat left without a holder is told to the owners. → the ids of those seats
async function tellVacant(admin, db, ended) {
  return (await quietly('vacancy', async () => {
    const left = ended.filter(a => !a.cover && (ROL.rolByCode(a.code) || {}).one);
    if (!left.length) return [];
    const empty = new Set(GIVE.rogSeats(await store.readOpen(db), Date.now()).filter(s => s.state === 'vacant').map(s => s.role));
    const out = left.filter(a => empty.has(a.role) && core.isActive(Object.assign({}, a, { endedAt: null, closing: null, to: null }), Date.now()));      // one that never started leaves nothing vacant
    if (out.length) {
      const owners = await ownerLogins(admin, db);
      for (const a of out) await tell(db, 'vacant-' + a.id, owners, { title: 'Seat vacant: ' + label(a.role), message: 'Nobody holds ' + label(a.role) + ' now. Give the role to somebody.', priority: 'high', actionRequired: true, relatedTo: a.id });
    }
    return Array.from(new Set(out.map(a => a.role)));
  })) || [];
}
// Both people hear about a cover: the one who stands in and the one who holds the seat.
async function tellCover(admin, db, hdb, a) {
  return quietly('cover bell', async () => {
    const names = await namesOf(hdb, [a.employeeId, a.cover.forEmployeeId]), seat = label(a.role);
    const when = (a.from > a.givenAt ? 'from ' + day(a.from) + ' ' : '') + 'until ' + day(a.to), who = id => names.get(id) || 'a colleague';
    const holder = (await store.readOpen(db)).find(x => x.code === a.code && !x.cover && x.employeeId === a.cover.forEmployeeId);
    await tell(db, 'cover-' + a.id, [await usernameOf(admin, db, a.uid)], { title: 'You cover ' + seat, message: 'Covering for ' + who(a.cover.forEmployeeId) + ' ' + when + '. It ends by itself.', relatedTo: a.id });
    await tell(db, 'covered-' + a.id, [holder ? await usernameOf(admin, db, holder.uid) : ''], { title: 'Your seat is covered: ' + seat, message: who(a.employeeId) + ' covers for you ' + when + '. Your own role does not change.', relatedTo: a.id });
  });
}
// The clock's second look: bells of the last day that did not get out. Those that did are found and left alone.
async function catchUp(admin, db, hdb) {
  const since = Date.now() - core.DAY_MS;
  await quietly('bells', async () => {
    await tellVacant(admin, db, await store.endedSince(db, since));
    for (const a of await store.readOpen(db)) if (a.cover && !a.closing && a.givenAt >= since) await tellCover(admin, db, hdb, a);
  });
}

module.exports = { goodId, lower, text, isQa, localPart, notFound, employees, accountsOf, callerOf, verifyCaller, resolveTarget, namesOf, holderNames, directory, ownerLogins, label, tell, quietly, tellVacant, tellCover, catchUp };
