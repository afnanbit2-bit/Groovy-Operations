/* Roles, not names, step 4: what the role screens ask of the server. Part of tests/roles-server.test.js, which hands in its made-up world
   (not a *.test.js, so run.js does not pick it up). The people are invented; nothing here ran against live Firebase. */
'use strict';
const G = require('../js/roles-give.js');
const R = require('../js/roles-core.js');
const { OWNER_EMAILS } = require('../netlify/lib/signup-core.js');
const { LEGACY_LOGIN_USERNAMES } = require('../netlify/lib/legacy-logins.js');
const { QA_EMAIL, QA_UID } = require('../netlify/lib/bridge-core.js');
const J = JSON.stringify, DAY = G.ROG_DAY_MS;

module.exports = async function ({ s, world, H, setClock, realNow }) {
  const ONE = OWNER_EMAILS[0].split('@')[0], TWO = OWNER_EMAILS[1].split('@')[0];
  const bells = w => w.env.cols.hrm_notifications || {}, tasks = w => w.env.cols.role_tasks || {};
  const to = (w, re) => Object.values(bells(w)).filter(b => re.test(b.title)).map(b => b.forUser).sort().join();
  const base = () => { const w = world(); w.owners(); for (const n of ['testa', 'testb', 'testc', 'testd']) Object.assign(w.env.cols.employees['E-' + n], { name: 'Name ' + n, designation: 'Title ' + n, department: 'Dept', phone: '03001112222', cnic: '1-2-3', basicSalary: 55555, address: 'Street 9' }); return w; };
  const report = async () => JSON.parse((await H.expiry()).body).report;
  const rowOf = (x, id) => x.assignments.find(a => a.id === id);
  let w, x, y;

  s.section('board');
  w = base(); w.hold('opm', 'U-testa'); w.hold('qcm', 'U-testb'); w.login(QA_UID, QA_EMAIL);
  w.env.seed('employees', 'E-new', { name: 'Name new', status: 'active' }); w.env.seed('employees', 'E-left', { name: 'Name left', status: 'inactive' });
  await w.grant('U-O1', 'stk', 'testc');
  x = await w.call('U-O1', { action: 'board' });
  s.eq('the shape', J([Object.keys(x), Object.keys(x.me), Object.keys(x.people[0]), Object.keys(x.assignments[0])]), J([['http', 'ok', 'now', 'look', 'me', 'people', 'assignments'], ['employeeIds', 'codes', 'bootstrap', 'isOwner'], ['employeeId', 'name', 'title', 'department', 'login', 'active'], ['id', 'role', 'employeeId', 'from', 'to', 'cover', 'state', 'reason', 'givenByName']]));
  s.ok('no phone, CNIC, pay, address, username or uid', !/0300|1-2-3|55555|Street|username|uid|U-|groovy/.test(J(x).replace(/"id":"[^"]*"/g, "")));
  const p = id => x.people.find(q => q.employeeId === id);
  s.eq('login and active', J([p('E-testa'), p('E-new'), p('E-left')].map(q => [q.login, q.active])), '[[true,true],[false,true],[false,false]]');
  s.eq('an Owner', J([x.me.isOwner, x.me.employeeIds, x.look]), J([true, ['E-O1'], false]));
  x = await w.call('U-testa', { action: 'board' });
  s.eq('the Operations Manager', J([x.http, x.me.isOwner, x.me.codes]), J([200, false, ['opm']]));
  s.eq('somebody who may give nothing', J([(await w.call('U-testc', { action: 'board' })).http, (await w.call('U-testc', { action: 'log' })).http, (await w.call('U-testa', { action: 'tasks' })).http]), '[403,403,403]');

  s.section('the test login looks and saves nothing');
  let n = w.env.writes.length;
  x = await Promise.all(['board', 'log', 'tasks', 'mine'].map(action => w.call(QA_UID, { action })));
  s.ok('board, log, tasks and mine open, marked look', x.every(q => q.http === 200) && x[0].look === true && x[0].people.length > 4 && !x[0].me.isOwner && !x[0].me.codes.length);
  const a1 = Object.keys(w.A())[0];
  y = await Promise.all([{ action: 'grant', role: 'qcc', employeeId: 'E-testc', reason: 'abc' }, { action: 'remove', id: a1, reason: 'abc' }, { action: 'leaver', employeeId: 'E-left' }, { action: 'task', id: 'x', step: 0, done: true }, { action: 'resync' }, { action: 'list' }, { action: 'toString' }].map(b => w.call(QA_UID, b)));
  s.ok('every other action is refused', y.every(q => q.http === 403) && w.env.writes.length === n, J(y.map(q => q.http)));
  w.T.acting = { uid: 'U-O1', email: OWNER_EMAILS[0], actAs: 'U-O2', actAsExp: Date.now() + 60000, actId: 'L' };
  s.ok('an act-as session reads nothing either', (await Promise.all(['board', 'log', 'mine', 'tasks', 'leaver', 'task'].map(action => w.call('acting', { action })))).every(q => q.http === 403));

  s.section('a later start');
  w = base(); setClock(realNow());
  const soon = Date.now() + 2 * DAY;
  x = await w.grant('U-O1', 'ctl', 'testa', { from: soon });
  s.ok('recorded, not working', x.http === 200 && x.state === 'scheduled' && w.r('U-testa') === '' && w.A()[x.id].from === soon);
  await H.expiry();
  s.eq('nor after a clock run before the day', w.r('U-testa'), '');
  y = await w.grant('U-O2', 'ctl', 'testb');
  s.ok('the seat is taken already', y.http === 409 && /not started yet/.test(y.error) && y.useCover === false, y.error);
  await w.grant('U-O1', 'ppr', 'testc', { from: soon });
  s.eq('and a forbidden pair counts it', (await w.grant('U-O1', 'pck', 'testc')).http, 409);
  s.eq('yesterday is refused', (await w.grant('U-O1', 'stk', 'testd', { from: Date.now() - DAY })).http, 400);
  setClock(soon + 1000); y = await report();
  s.ok('the clock switches it on', w.r('U-testa') === 'ctl' && w.r('U-testc') === 'ppr' && y.repaired >= 2);
  x = await w.grant('U-O1', 'own', 'testd', { from: Date.now() + DAY });
  s.eq('an Owner who starts later gives nothing yet', (await w.grant('U-testd', 'stk', 'testb')).http, 403);
  setClock(null);

  s.section('no login yet: pending');
  w = base(); w.env.seed('employees', 'E-new', { name: 'Name new', status: 'active', username: 'newbie', k40UserId: '5' });
  x = await w.grant('U-O1', 'str', 'new');
  s.ok('recorded without a login, and nothing in any token', x.http === 200 && x.state === 'pending' && w.A()[x.id].uid === null && J(x.codes) === '[]');
  s.ok('it holds the seat and counts for the pair', (await w.grant('U-O1', 'str', 'testa')).http === 409 && (await w.grant('U-O1', 'ppr', 'new')).http === 200 && (await w.grant('U-O1', 'pck', 'new')).http === 409);
  await H.expiry();
  s.eq('the clock leaves it waiting', rowOf(await w.call('U-O1', { action: 'board' }), x.id).state, 'pending');
  w.login('U-new', 'newbie@groovy.op', { role: 'worker', empId: 'E-new', k40: '5' }); w.env.seed('user_accounts', 'U-new', { username: 'newbie', employeeId: 'E-new', status: 'active' });
  y = await report();
  s.ok('once the person has a login the clock attaches it', y.attached === 1 && w.A()[x.id].uid === 'U-new' && w.r('U-new') === 'ppr,str', J(y));
  w.env.seed('employees', 'E-new2', { status: 'active' });
  y = await w.grant('U-O1', 'stk', 'new2');
  s.ok('a pending role can be removed again', (await w.remove('U-O1', y.id)).http === 200 && w.A()[y.id].endedAt > 0);
  w = world();
  w.env.seed('employees', 'E-new', { status: 'active' });
  await w.grant('U-O1', 'own', 'O1');
  await w.grant('U-O1', 'own', 'new');
  s.eq('an Owner without a login does not count as another Owner', (await w.remove('U-O1', Object.keys(w.A())[0])).http, 403);
  w.hold('own', 'U-ghost', { uid: null }); w.A();
  for (const k of Object.keys(w.A())) if (w.A()[k].uid) w.env.cols.role_assignments[k].endedAt = 1;
  s.eq('nor does one end the built-in standing', (await w.call('U-O2', { action: 'list' })).bootstrap, true);

  s.section('one holder at a time');
  w = base();
  x = await Promise.all([w.grant('U-O1', 'qcm', 'testa'), w.grant('U-O2', 'qcm', 'testb')]);
  s.ok('two approvers at once: one of them gets it', J(x.map(q => q.http).sort()) === '[200,409]' && Object.keys(w.A()).filter(k => w.A()[k].code === 'qcm').length === 1);
  w = base(); await w.grant('U-O1', 'qcm', 'testa');
  x = await w.grant('U-O1', 'qcm', 'testb');
  s.ok('refused in the words of the screens, with the way out', x.http === 409 && x.error === 'Held by Name testa. One holder at a time: remove it first, or use Cover.' && x.useCover === true, x.error);

  s.section('cover');
  const day14 = G.rogDayEnd(Date.now() + 14 * DAY);
  const cover = (tok, role, who, forWho, end, o) => w.grant(tok, role, who, Object.assign({ to: end, cover: { forEmployeeId: 'E-' + forWho } }, o));
  w = base(); w.hold('opm', 'U-testd');
  s.eq('an empty seat, no end, a role many hold', J([(await cover('U-O1', 'ctl', 'testb', 'testa', day14)).http, (await cover('U-O1', 'ctl', 'testb', 'testa', undefined)).http, (await cover('U-O1', 'qcc', 'testb', 'testa', day14)).http, (await w.grant('U-O1', 'ctl', 'testb', { cover: 'E-testa', to: day14 })).http]), '[409,400,409,400]');
  await w.grant('U-O1', 'ctl', 'testa');
  s.eq('longer than 14 days: not the Operations Manager, an Owner only with a reason', J([(await cover('U-testd', 'ctl', 'testb', 'testa', day14 + 1, { extendReason: 'long leave' })).http, (await cover('U-O1', 'ctl', 'testb', 'testa', day14 + 1)).http]), '[403,400]');
  x = await cover('U-testd', 'ctl', 'testb', 'testa', Date.now() + 3 * DAY);
  s.ok('it works and ends with that day in Pakistan', x.http === 200 && w.r('U-testb') === 'ctl' && w.A()[x.id].to === G.rogDayEnd(Date.now() + 3 * DAY) && J(w.A()[x.id].cover) === '{"forEmployeeId":"E-testa"}');
  s.eq('the holder keeps the role', w.r('U-testa'), 'ctl');
  s.eq('a bell to each of the two', J([to(w, /^You cover/), to(w, /^Your seat is covered/)]), J(['testb', 'testa']));
  const b1 = Object.values(bells(w))[0];
  s.eq('in the shape every other bell has', J(Object.keys(b1)), J(['id', 'type', 'title', 'message', 'forUser', 'forRole', 'relatedTo', 'createdAt', 'readBy', 'priority', 'actionRequired', 'actionUrl']));
  s.eq('a second cover', (await cover('U-O1', 'ctl', 'testc', 'testa', day14)).http, 409);
  y = await w.call('U-testb', { action: 'mine' });
  s.ok('the one who covers can read it for the banner', y.http === 200 && y.assignments.length === 1 && y.assignments[0].cover.forName === 'Name testa' && y.assignments[0].state === 'active');
  n = w.env.writes.length; await H.expiry(); await H.expiry();
  s.eq('the clock writes no bell twice', w.env.writes.filter((q, i) => i >= n && q[0] === 'hrm_notifications').length, 0);
  y = await w.remove('U-O1', Object.keys(w.A()).find(k => w.A()[k].code === 'ctl' && !w.A()[k].cover));
  s.ok('the holder\'s own role ends: the cover runs on, the seat is vacant and the owners hear it', y.vacant === true && w.r('U-testa') === '' && w.r('U-testb') === 'ctl' && to(w, /^Seat vacant/) === [ONE, TWO].sort().join());
  s.eq('and the seat can be given', (await w.grant('U-O1', 'ctl', 'testc')).http, 200);
  setClock(realNow() + 5 * DAY); await H.expiry(); setClock(null);
  s.ok('it ends by itself; no vacancy for a cover', w.r('U-testb') === '' && w.A()[x.id].endedBy === 'expiry' && !bells(w)['role-vacant-' + x.id + '-' + ONE]);
  y = await w.call('U-O1', { action: 'log' });
  s.eq('the log calls it a cover and its end', J([y.rows.filter(r => r.what === 'cover').length, y.rows.filter(r => r.what === 'cover-ended').map(r => r.byName)]), J([1, ['Automatic']]));
  w = base(); await w.grant('U-O1', 'ctl', 'testa');
  x = await cover('U-O1', 'ctl', 'testb', 'testa', G.rogDayEnd(Date.now() + 30 * DAY), { extendReason: 'long leave' });
  s.ok('an Owner\'s longer cover keeps its reason', x.http === 200 && w.A()[x.id].extendReason === 'long leave' && /longer cover: long leave/.test(w.L()[x.id + '-grant'].reason));
  w = base(); await w.grant('U-O1', 'ctl', 'testa');
  { const c = w.env.db.collection; w.env.db.collection = q => { if (q === 'hrm_notifications') throw new Error('net'); return c(q); };
    x = await cover('U-O1', 'ctl', 'testb', 'testa', day14); w.env.db.collection = c; }
  s.ok('a bell that fails does not undo the cover', x.http === 200 && w.r('U-testb') === 'ctl' && !to(w, /cover/));
  await H.expiry();
  s.eq('the clock sends it later', J([to(w, /^You cover/), to(w, /^Your seat is covered/)]), J(['testb', 'testa']));

  s.section('a removal with a hand-over');
  w = base(); x = await w.grant('U-O1', 'str', 'testa'); w.env.seed('employees', 'E-left', { status: 'inactive' });
  s.eq('to the same person, to nobody, to one who left', J([(await w.remove('U-O1', x.id, { handTo: 'E-testa' })).http, (await w.remove('U-O1', x.id, { handTo: 'E-none' })).http, (await w.remove('U-O1', x.id, { handTo: 'E-left' })).http]), '[400,400,400]');
  y = await w.remove('U-O1', x.id, { handTo: 'E-testb' });
  s.ok('kept on the record and in the log', y.http === 200 && y.vacant && w.A()[x.id].handTo === 'E-testb' && w.L()[x.id + '-end'].handTo === 'E-testb');
  s.ok('and nothing else is rewritten', w.env.writes.every(q => ['role_assignments', 'role_log', 'hrm_notifications'].includes(q[0])));
  s.eq('a role with many holders leaves nothing vacant', (await w.remove('U-O1', (await w.grant('U-O1', 'qcc', 'testa')).id)).vacant, false);

  s.section('log');
  y = await w.call('U-O1', { action: 'log' });
  s.ok('newest first: who, to whom, which, when, why', y.http === 200 && !y.more && y.rows.length === 4 && y.rows.every((r, i, l) => !i || l[i - 1].at >= r.at));
  const gone = y.rows.find(r => r.what === 'removed' && r.role === 'store_manager');
  s.ok('with the names', gone.name === 'Name testa' && gone.handToName === 'Name testb' && gone.reason === 'Test reason' && gone.employeeId === 'E-testa', J(gone));
  s.ok('no uid leaves', !/U-|uid/.test(J(y)));
  w = base();
  for (let i = 0; i < 9; i++) w.env.seed('role_log', 'L' + i, { action: 'grant', at: 1000 + (i > 2 && i < 7 ? 5 : i + (i > 6 ? 9 : 0)), by: 'U-O1', role: 'packing', employeeId: 'E-testa', reason: 'r' + i });
  const seen = []; let before, pages = 0;
  do { y = await w.call('U-O1', { action: 'log', limit: 3, before }); seen.push(...y.rows.map(r => r.reason)); before = y.rows[y.rows.length - 1].at; } while (y.more && ++pages < 9);
  s.eq('page by page nothing is lost or shown twice, though four rows have one moment', seen.slice().sort().join(), 'r0,r1,r2,r3,r4,r5,r6,r7,r8');
  s.eq('a bad page', J([(await w.call('U-O1', { action: 'log', limit: 0 })).http, (await w.call('U-O1', { action: 'log', before: 'x' })).http]), '[400,400]');

  s.section('a leaver');
  const leave = (who, o) => Object.assign(w.env.cols.employees['E-' + who], { status: 'inactive', deactivatedAt: Date.now() }, o);
  w = base(); w.hold('opm', 'U-testd');
  await w.grant('U-O1', 'str', 'testa'); await w.grant('U-O1', 'fac', 'testa'); await w.grant('U-O1', 'ctl', 'testb'); await cover('U-O1', 'ctl', 'testa', 'testb', day14);
  s.eq('still active', (await w.call('U-O1', { action: 'leaver', employeeId: 'E-testa' })).http, 409);
  s.eq('unknown, no id', J([(await w.call('U-O1', { action: 'leaver', employeeId: 'E-none' })).http, (await w.call('U-O1', { action: 'leaver' })).http]), '[404,400]');
  leave('testa');
  x = await w.call('U-testd', { action: 'leaver', employeeId: 'E-testa' });
  s.ok('every role ends today, the cover and the label too', x.http === 200 && J(x.ended.slice().sort()) === J(['cutting_lead', 'facilities_staff', 'store_manager']) && w.r('U-testa') === '' && Object.values(w.A()).filter(a => a.employeeId === 'E-testa').every(a => a.endedAt > 0), J(x));
  s.eq('the seat held is vacant, the one covered is not', J(x.vacant), J(['store_manager']));
  s.ok('the one who was covered keeps the seat', w.r('U-testb') === 'ctl');
  s.ok('one task, four open steps', J([x.task.kind, x.task.username, x.task.steps, x.task.doneAt]) === J(['disable-login', 'testa', [false, false, false, false], null]) && Object.keys(tasks(w)).length === 1);
  s.eq('bells to the owners', J([to(w, /^Seat vacant/), to(w, /has left/)]), J(Array(2).fill([ONE, TWO].sort().join())));
  s.ok('and the bells say what happened, the details stay in the task', !/login|disable|password/i.test(J(Object.values(bells(w)).map(b => [b.title, b.message]))));
  s.ok('no login was disabled', w.byUid['U-testa'].disabled === false);
  n = w.env.writes.length;
  y = await w.call('U-O1', { action: 'leaver', employeeId: 'E-testa' }); await H.expiry();
  s.ok('asked again: nothing is written twice', y.http === 200 && !y.ended.length && y.task.id === x.task.id && w.env.writes.length === n, w.env.writes.slice(n).map(q => q[0] + '/' + q[1]).join());
  s.eq('the log says it was the exit', (await w.call('U-O1', { action: 'log' })).rows.filter(r => r.what === 'exit').length, 3);
  leave('testc');
  s.eq('anybody of the staff may ask, and is told nothing', J(await w.call('U-testb', { action: 'leaver', employeeId: 'E-testc' })), J({ http: 200, ok: true }));
  s.ok('...a leaver without a role still gives the task', Object.values(tasks(w)).some(t => t.employeeId === 'E-testc'));

  s.section('the task');
  const tick = (step, done, tok) => w.call(tok || 'U-O1', { action: 'task', id: x.task.id, step, done });
  s.eq('owners only', J([(await tick(0, true, 'U-testd')).http, (await w.call('U-testd', { action: 'tasks' })).http, (await w.call('U-O2', { action: 'tasks' })).tasks.length]), '[403,403,2]');
  s.eq('a bad step, a bad value, an unknown task', J([(await tick(4, true)).http, (await tick(0, 'yes')).http, (await tick('0', true)).http, (await w.call('U-O1', { action: 'task', id: 'none', step: 0, done: true })).http]), '[400,400,400,404]');
  s.eq('not finished before all four', (await tick('done', true)).http, 409);
  await Promise.all([0, 1, 2, 3].map(i => tick(i, true)));
  s.eq('four ticks at once are all kept', J(tasks(w)[x.task.id].steps), '[true,true,true,true]');
  s.eq('a tick can be taken back', J((await tick(1, false)).task.steps), '[true,false,true,true]');
  await tick(1, true); y = await tick('done', true);
  s.ok('finished, by whom and when', y.task.doneAt > 0 && y.task.doneBy === 'An owner' && w.byUid['U-testa'].disabled === false, J(y.task));
  s.eq('twice is no harm, a change after it is refused', J([(await tick('done', true)).http, (await tick(0, false)).http]), '[200,409]');
  s.ok('one log line', w.L()[x.task.id + '-done'].action === 'exit' && (await w.call('U-O1', { action: 'log' })).rows[0].role === '');

  s.section('a leaver who comes back');
  Object.assign(w.env.cols.employees['E-testa'], { status: 'active' }); Object.assign(w.env.cols.employees['E-testc'], { status: 'active' });
  await H.expiry();
  s.ok('gets nothing back by itself', w.r('U-testa') === '' && !Object.values(w.A()).some(a => a.employeeId === 'E-testa' && a.endedAt === null));
  s.eq('an open task says that the person is back', J((await w.call('U-O1', { action: 'tasks' })).tasks.map(t => [t.employeeId, t.returned])), J([['E-testc', true], ['E-testa', false]]));
  s.eq('a new grant works', (await w.grant('U-O1', 'stk', 'testa')).http, 200);
  setClock(realNow() + DAY); leave('testa'); await H.expiry(); setClock(null);
  s.ok('leaving again gives a second task, by the clock alone', w.r('U-testa') === '' && Object.values(tasks(w)).filter(t => t.employeeId === 'E-testa').length === 2);

  s.section('a leaver: the edges');
  w = base(); w.hold('own', 'U-testa'); for (const k of ['own-U-O1', 'own-U-O2']) w.env.cols.role_assignments[k].endedAt = 1;
  w.hold('stk', 'U-testa'); w.env.claims['U-testa'].r = ['own', 'stk']; leave('testa');
  await H.expiry(); n = w.env.writes.length; await H.expiry();
  s.ok('the last Owner keeps that role and it is reported once', w.r('U-testa') === 'own' && to(w, /^The Owner role/).split(',').length === 3 && w.env.writes.length === n, to(w, /^The Owner role/));
  w = base(); w.hold('own', 'U-testa'); w.env.claims['U-testa'].r = ['own']; leave('testa');
  s.ok('one Owner of three simply leaves', (await report()).leavers === 1 && w.r('U-testa') === '');
  w = base(); await w.grant('U-O1', 'str', 'testa'); leave('testa'); w.env.authFail = 'claims';
  x = await w.call('U-O1', { action: 'leaver', employeeId: 'E-testa' });
  s.ok('claims that cannot be written: says so, the record is still open and counts as not held', x.http === 502 && w.r('U-testa') === 'str' && Object.values(w.A()).some(a => a.code === 'str' && a.endedAt === null && a.closing));
  w.env.authFail = null; await H.expiry();
  s.ok('the clock finishes all of it', w.r('U-testa') === '' && Object.keys(tasks(w)).length === 1 && to(w, /^Seat vacant/) !== '');
  w = base(); w.env.seed('employees', 'E-twin', { username: 'testa', status: 'inactive', deactivatedAt: Date.now() }); w.hold('stk', 'U-testa');
  s.eq('a duplicate record that was put away is nobody leaving', J([(await w.call('U-O1', { action: 'leaver', employeeId: 'E-twin' })).http, (await report()).leavers, Object.keys(tasks(w)).length]), '[409,0,0]');
  w.env.seed('employees', 'E-long', { username: 'longgone', status: 'inactive', deactivatedAt: Date.now() - 60 * DAY }); w.login('U-long', 'longgone@groovy.op'); w.env.seed('user_accounts', 'U-long', { username: 'longgone', employeeId: 'E-long', status: 'active' });
  await H.expiry();
  s.eq('switching roles on does not raise a task for everybody who ever left', Object.keys(tasks(w)).length, 0);
  w.env.seed('employees', 'E-off', { status: 'inactive', deactivatedAt: Date.now() }); w.login('U-off', 'offline@groovy.op', null, { disabled: true }); w.env.seed('user_accounts', 'U-off', { username: 'offline', employeeId: 'E-off', status: 'active' });
  x = await w.call('U-O1', { action: 'leaver', employeeId: 'E-off' });
  s.ok('a login that is disabled already needs no task', x.ok && x.task === null);
  { const hdb = w.env.db.collection; w.env.db.collection = q => { if (q === 'employees') throw new Error('net'); return hdb(q); };
    w.env.claims['U-testb'].r = ['own']; w.hold('stk', 'U-testb');
    const r = await H.expiry(); w.env.db.collection = hdb;
    s.ok('staff records that cannot be read do not stop the clock on the roles, and it says so', r.statusCode === 500 && w.r('U-testb') === 'stk'); }
  w = base(); w.env.seed('employees', 'E-html', { name: '<b>x</b>', status: 'inactive', username: LEGACY_LOGIN_USERNAMES[6], deactivatedAt: Date.now() }); w.login('U-html', LEGACY_LOGIN_USERNAMES[6] + '@groovy.op');
  await H.expiry();
  s.ok('a built-in login gets a task too; a name is escaped in the bell, which prints it raw', Object.keys(tasks(w)).length === 1 && Object.values(bells(w)).length === 2 && !/<b>/.test(J(bells(w))));

  await signup({ s, base, H, setClock, realNow, bells, report });
};

async function signup({ s, base, H, setClock, realNow, report }) {
  const keep = process.env.SIGNUP_ENABLED; process.env.SIGNUP_ENABLED = '1';
  const say = console.error; console.error = () => {};
  const post = async (f, b) => { const r = await require('../netlify/functions/' + f + '.js').handler({ httpMethod: 'POST', headers: {}, body: J(b) }); return Object.assign({ http: r.statusCode }, JSON.parse(r.body)); };
  const PASS = 'blue-train-ladder-42';
  let w, x, y;
  const fresh = () => {
    w = base(); w.env.seed('employees', 'E-new', { name: 'Name new', status: 'active', k40UserId: '5' });
    w.env.seed('signup_requests', 'R1', { name: 'Name new', status: 'pending', createdAt: 1, flags: {} });
    const make = w.env.auth.createUser;
    w.env.auth.createUser = async p => { const u = await make(p); w.byUid[u.uid] = u; return u; };
    const del = w.env.auth.deleteUser; w.env.auth.deleteUser = async u => { delete w.byUid[u]; return del(u); };
    return w;
  };
  const approve = (roles, o) => post('signup-admin', Object.assign({ idToken: 'U-O1', action: 'approve', requestId: 'R1', employeeId: 'E-new', username: 'newbie', roles }, o));
  const activate = code => post('signup-activate', { code, password: PASS });
  const mine = () => Object.values(w.A()).filter(a => a.employeeId === 'E-new');
  const uidOf = () => (w.env.users['newbie@groovy.op'] || {}).uid;
  try {
    s.section('sign-up: roles at the approval');
    fresh(); x = await approve(['qc_checker', 'store_manager', 'facilities_staff', 'qc_checker']);
    s.ok('approved, one record and one log row for each role', x.http === 200 && !!x.code && J(x.roles) === J(['qc_checker', 'store_manager', 'facilities_staff']) && mine().length === 3 && Object.values(w.L()).filter(l => l.action === 'signup').length === 3, J(x));
    s.ok('they wait for the login; the label does not need one', mine().every(a => a.uid === null && a.requestId === 'R1' && a.givenBy === 'U-O1'));
    { let k = 0; const set = w.env.auth.setCustomUserClaims; w.env.auth.setCustomUserClaims = async (u, c) => { k++; return set(u, c); };
      y = await activate(x.code);
      s.ok('activation puts them into the claims in one write', y.http === 200 && k === 1 && J(w.env.claims[uidOf()]) === J({ role: 'worker', empId: 'E-new', k40: '5', r: ['qcc', 'str'] }), J(w.env.claims[uidOf()])); }
    s.ok('and on the records, not on the label', mine().filter(a => a.uid === uidOf()).length === 2 && mine().find(a => a.code === 'fac').uid === null);
    const n = w.env.writes.length; await H.expiry();
    s.eq('nothing is left for the clock', w.env.writes.length, n);

    s.section('sign-up: all or nothing');
    fresh(); w.hold('str', 'U-testa');
    x = await approve(['qc_checker', 'store_manager']);
    s.ok('one refused role stops the approval, with nothing saved', x.http === 409 && /^Store Manager: Held by Name testa/.test(x.error) && !w.env.writes.length && w.env.cols.signup_requests.R1.status === 'pending', x.error);
    s.eq('the forbidden pair, an unknown role, not a list', J([(await approve(['payroll_preparer', 'payroll_checker'])).http, (await approve(['boss'])).http, (await approve('qc_checker')).http, (await approve([5])).http]), '[409,400,400,400]');
    w.env.cols.role_assignments['own-U-O1'].endedAt = 1;
    s.eq('an owner login that is no recorded Owner gives nothing', (await approve(['qc_checker'])).http, 403);
    s.ok('still nothing saved', !w.env.writes.length);
    s.eq('a sign-up without roles goes on as ever', J([(await approve(undefined)).http, mine().length]), '[200,0]');
    fresh(); w.env.seed('signup_requests', 'R2', { name: 'Other', status: 'pending', createdAt: 1, flags: {} }); w.env.seed('employees', 'E-new2', { name: 'Other', status: 'active', k40UserId: '6' });
    y = await Promise.all([approve(['qc_manager']), post('signup-admin', { idToken: 'U-O2', action: 'approve', requestId: 'R2', employeeId: 'E-new2', username: 'other.one', roles: ['qc_manager'] })]);
    s.ok('two approvals at once for a one-holder seat: one', J(y.map(q => q.http).sort()) === '[200,409]' && Object.values(w.A()).filter(a => a.code === 'qcm').length === 1);

    s.section('sign-up: roles switched off');
    fresh(); process.env.ROLES_ENABLED = '';
    s.eq('a role is refused, and nothing is saved', J([(await approve(['qc_checker'])).http, w.env.writes.length]), '[503,0]');
    x = await approve([]);
    s.ok('without one the approval and the activation work as today', x.http === 200 && !('roles' in x) && (await activate(x.code)).http === 200 && J(w.env.claims[uidOf()]) === J({ role: 'worker', empId: 'E-new', k40: '5' }) && !mine().length);
    process.env.ROLES_ENABLED = '1';

    s.section('sign-up: what goes wrong at the activation');
    fresh(); x = await approve(['qc_checker']);
    { const run = w.env.db.runTransaction, col = w.env.db.collection; let armed = false;
      const make = w.env.auth.createUser; w.env.auth.createUser = async p => { const u = await make(p); armed = true; return u; };
      w.env.db.runTransaction = async f => { if (armed) { armed = false; throw new Error('net'); } return run(f); };
      y = await activate(x.code); w.env.db.runTransaction = run; w.env.db.collection = col; }
    s.ok('roles that cannot be attached do not stop the account', y.http === 200 && w.r(uidOf()) === '' && mine()[0].uid === null);
    await H.expiry();
    s.eq('the clock adds them', w.r(uidOf()), 'qcc');
    fresh(); x = await approve(['qc_checker']); w.env.authFail = 'claims';
    y = await activate(x.code);
    s.ok('a failure after the account was made: login gone, the role waits again', y.http === 500 && !uidOf() && mine()[0].uid === null && mine()[0].endedAt === null);
    w.env.authFail = null;
    s.ok('the same code works at the next try, role and all', (await activate(x.code)).http === 200 && w.r(uidOf()) === 'qcc');
    fresh(); x = await approve(['qc_checker']); w.env.authFail = 'claims';
    { const run = w.env.db.runTransaction; let k = 0; const make = w.env.auth.createUser; w.env.auth.createUser = async p => { k = 1; return make(p); };
      w.env.db.runTransaction = async f => { if (k && k++ > 1) throw new Error('net'); return run(f); };
      await activate(x.code); w.env.db.runTransaction = run; w.env.auth.createUser = make; w.env.authFail = null; }
    s.ok('even when the way back failed as well', !!mine()[0].uid && (await activate(x.code)).http === 200 && mine()[0].uid === uidOf() && w.r(uidOf()) === 'qcc');

    s.section('sign-up: it comes to nothing');
    fresh(); await approve(['store_manager', 'facilities_staff']);
    y = await post('signup-admin', { idToken: 'U-O1', action: 'reject', requestId: 'R1', reason: 'no' });
    s.ok('rejected: its roles end and the seat is free', y.http === 200 && mine().every(a => a.endedAt > 0 && a.endReason === 'Sign-up rejected') && (await w.grant('U-O1', 'str', 'testa')).http === 200);
    s.ok('a seat that never started is not called vacant', !Object.values(w.env.cols.hrm_notifications || {}).length);
    fresh(); await approve(['store_manager']); Object.assign(w.env.cols.signup_requests.R1, { status: 'rejected' });
    await H.expiry();
    s.ok('a rejection that could not end them: the clock does', mine()[0].endedAt > 0);
    fresh(); await approve(['store_manager']);
    setClock(realNow() + 10 * DAY); await H.expiry();
    s.ok('a code that ran out: they wait, a new code can still be given', mine()[0].endedAt === null);
    setClock(realNow() + 17 * DAY); await H.expiry(); setClock(null);
    s.ok('two weeks later they end', mine()[0].endedAt > 0 && mine()[0].endReason === 'Sign-up was never activated');
    fresh(); x = await approve(['store_manager']); Object.assign(w.env.cols.employees['E-new'], { status: 'inactive', deactivatedAt: Date.now() });
    y = await report();
    s.ok('somebody who leaves before the first sign-in', y.leavers === 1 && mine()[0].endedAt > 0 && !Object.keys(w.env.cols.role_tasks || {}).length);
  } finally { console.error = say; if (keep === undefined) delete process.env.SIGNUP_ENABLED; else process.env.SIGNUP_ENABLED = keep; }
}
