/* js/roles-give.js: may this role be given, for how long, who holds the one-holder seats (Roles, not names: step 4).
   Pure rules, no server: tests/roles-server.test.js proves that the server asks this same file. The people are made up. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { suite, ROOT } = require('./harness');
const G = require('../js/roles-give.js');
const R = require('../js/roles-core.js');
const J = JSON.stringify, DAY = G.ROG_DAY_MS;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const T0 = Date.UTC(2027, 0, 4, 6);                      // 4 Jan 2027, 11:00 in Pakistan
const NAMES = { E1: 'Test One', E2: 'Test Two', E3: 'Test Three' };
const a = (role, employeeId, o) => Object.assign({ id: role + employeeId, role, employeeId, from: T0 - DAY, to: null, cover: null }, o);
const ask = (role, employeeId, o) => G.rogCheck(Object.assign({ codes: ['own'], role, target: { employeeId, login: true }, assignments: [], now: T0, nameOf: id => NAMES[id] }, o));

module.exports = function () {
  const s = suite('roles-give');

  s.section('rogState');
  const st = (o, r) => G.rogState(a(r || 'qc_checker', 'E1', o), T0);
  s.eq('works, not started, over, being removed', J([st({}), st({ from: T0 + 1 }), st({ to: T0 }), st({ endedAt: 5 }), st({ closing: { by: 'x' } }), st({ to: T0 + 1 })]), J(['active', 'scheduled', 'expired', 'expired', 'ending', 'active']));
  s.eq('no login behind it: pending, unless it is a label', J([st({ uid: null }), st({ uid: null }, 'bundling_worker'), st({ uid: null }, 'facilities_staff'), st({ uid: 'U' })]), J(['pending', 'active', 'active', 'active']));
  s.eq('the server\'s own word for pending and ending is taken', J([st({ state: 'pending' }), st({ state: 'ending' })]), J(['pending', 'ending']));
  s.eq('a pending one runs out like any other', st({ uid: null, to: T0 - 1 }), 'expired');
  s.ok('anything unreadable is not held', [null, undefined, {}, a('nothing', 'E1'), a('qc_checker', 'E1', { from: null }), a('qc_checker', 'E1', { to: 'soon' })].every(x => G.rogState(x, T0) === 'expired'));

  s.section('the end of a day in Pakistan');
  s.eq('23:59:59.999 there', new Date(G.rogDayEnd(T0)).toISOString(), '2027-01-04T18:59:59.999Z');
  s.eq('20:00 UTC is already the next day there', new Date(G.rogDayEnd(Date.UTC(2027, 0, 4, 20))).toISOString(), '2027-01-05T18:59:59.999Z');
  s.eq('days between', J([G.rogDays(T0, G.rogDayEnd(T0)), G.rogDays(T0, G.rogDayEnd(T0) + 1), G.rogDays(T0, T0 + 14 * DAY)]), '[0,1,14]');

  s.section('rogCover');
  const cv = (days, isOwner, reason) => G.rogCover({ days, isOwner, reason, now: T0 });
  s.ok('14 days for anybody, to the end of that day', cv(14).ok && cv(14).end === G.rogDayEnd(T0 + 14 * DAY) && !cv(14).over);
  s.ok('15 is refused without an Owner, whatever is written', !cv(15).ok && cv(15).over && !cv(15, false, 'a good reason').ok);
  s.ok('an Owner must write why', !cv(15, true).ok && !cv(15, true, '  ').ok && cv(15, true, 'long leave').ok && cv(15, true, 'long leave').over);
  s.ok('no days, half a day, text, less than one', [undefined, null, NaN, Infinity, 1.5, '5', 0, -1].every(d => !cv(d, true, 'reason').ok));

  s.section('rogCheck: in the order of the screens');
  s.eq('a free role', J(ask('qc_checker', 'E1')), J({ ok: true, reason: '', why: '', has: false, useCover: false, from: T0, to: null }));
  let x = ask('qc_checker', 'E1', { assignments: [a('qc_checker', 'E1')] });
  s.ok('already held', !x.ok && x.has && x.reason === 'Already holds this role');
  s.ok('...also when it waits or starts later', [{ from: T0 + DAY }, { uid: null }, { state: 'pending' }].every(o => ask('qc_checker', 'E1', { assignments: [a('qc_checker', 'E1', o)] }).has));
  s.ok('...but not when it is over or being removed', [{ to: T0 }, { endedAt: 1 }, { closing: {} }].every(o => ask('qc_checker', 'E1', { assignments: [a('qc_checker', 'E1', o)] }).ok));
  s.ok('...and by login where the employee id differs', ask('qc_checker', 'E9', { target: { employeeId: 'E9', uid: 'U1' }, assignments: [a('qc_checker', 'E1', { uid: 'U1' })] }).has);
  s.eq('an Owner\'s role, for the Operations Manager', ask('payroll_checker', 'E1', { codes: ['opm'] }).reason, 'Only an owner can give this role');
  s.eq('a role of the Operations Manager, for the QC Manager', ask('stock_receiver', 'E1', { codes: ['qcm'] }).reason, 'You may not give this role');
  s.eq('to oneself', J([ask('hr_approver', 'E1', { codes: ['opm'], self: true }).reason, ask('hr_approver', 'E1', { self: true }).ok]), J(['You cannot give a role to yourself', true]));
  s.eq('unknown, not open yet', J([ask('boss', 'E1').why, ask('qa_test', 'E1').why, ask(undefined, 'E1').why]), J(['unknown', 'closed', 'unknown']));
  s.ok('no codes at all give nothing', R.ROL_TABLE.every(r => [undefined, null, [], ['bnd', 'fac'], 'own'].every(codes => !ask(r.id, 'E1', { codes }).ok)));
  for (const r of R.ROL_TABLE) for (const c of ['own', 'opm', 'qcm', 'hra']) if (ask(r.id, 'E1', { codes: [c] }).ok !== R.rolCanGrant([c], r.code)) s.ok('the table decides: ' + c + ' gives ' + r.id, false);

  s.section('the built-in Owner, before one is recorded');
  s.eq('counts as Owner, and records oneself first', J([ask('qc_checker', 'E1', { codes: [], bootstrapOwner: true }).ok, ask('owner', 'E1', { codes: [], bootstrapOwner: true }).why, ask('owner', 'E1', { codes: [], bootstrapOwner: true, self: true }).ok]), J([true, 'first', true]));

  s.section('preparer and checker');
  const clash = 'One person cannot be both Payroll Preparer and Payroll Checker';
  s.eq('both ways round, for an Owner too', J([ask('payroll_checker', 'E1', { assignments: [a('payroll_preparer', 'E1')] }).reason, ask('payroll_preparer', 'E1', { assignments: [a('payroll_checker', 'E1')] }).reason]), J([clash, clash]));
  s.ok('one that starts later or waits for a login counts', [{ from: T0 + DAY }, { uid: null }].every(o => ask('payroll_checker', 'E1', { assignments: [a('payroll_preparer', 'E1', o)] }).why === 'conflict'));
  s.eq('ticked together at a sign-up', J([ask('payroll_checker', 'E1', { extra: ['payroll_preparer'] }).why, ask('qc_checker', 'E1', { extra: ['payroll_preparer', 'payroll_checker'] }).ok, ask('payroll_checker', 'E1', { assignments: [a('payroll_preparer', 'E2')] }).ok]), J(['conflict', true, true]));

  s.section('one holder at a time');
  const seat = [a('cutting_lead', 'E1')];
  x = ask('cutting_lead', 'E2', { assignments: seat });
  s.ok('says who, and offers Cover', !x.ok && x.useCover && x.reason === 'Held by Test One. One holder at a time: remove it first, or use Cover');
  s.ok('without a name when none is known', /^Held by another person\./.test(ask('cutting_lead', 'E2', { assignments: seat, nameOf: undefined }).reason));
  s.ok('one who starts later or has no login yet blocks it too, and cannot be covered', [{ from: T0 + DAY }, { uid: null }].every(o => { const y = ask('cutting_lead', 'E2', { assignments: [a('cutting_lead', 'E1', o)] }); return y.why === 'held' && !y.useCover && /not started yet/.test(y.reason); }));
  s.ok('a cover alone does not block the seat', ask('cutting_lead', 'E2', { assignments: [a('cutting_lead', 'E2', { cover: { forEmployeeId: 'E1' }, to: T0 + DAY })] }).ok);
  s.ok('every other role has as many holders as it needs', R.ROL_TABLE.filter(r => r.grantable && !r.one).every(r => ask(r.id, 'E2', { assignments: [a(r.id, 'E1')] }).ok));

  s.section('a cover');
  const cover = (o, more) => ask('cutting_lead', 'E2', Object.assign({ codes: ['opm'], assignments: seat, cover: Object.assign({ forEmployeeId: 'E1', days: 5 }, o) }, more));
  s.eq('five days', J([cover().ok, cover().to]), J([true, G.rogDayEnd(T0 + 5 * DAY)]));
  s.eq('counted from its start', cover({}, { from: T0 + 3 * DAY }).to, G.rogDayEnd(T0 + 8 * DAY));
  s.eq('longer: an Owner with a reason', J([cover({ days: 20, reason: 'long leave' }).ok, cover({ days: 20 }, { codes: ['own'] }).ok, cover({ days: 20, reason: 'long leave' }, { codes: ['own'] }).ok]), '[false,false,true]');
  s.eq('a seat nobody holds, one held by somebody else', J([cover({}, { assignments: [] }).reason, cover({ forEmployeeId: 'E3' }).reason]), J(['Nobody holds this seat. Give the role instead of a cover', 'The person to be covered does not hold this seat']));
  s.eq('a holder who has not started cannot be covered', cover({}, { assignments: [a('cutting_lead', 'E1', { from: T0 + DAY })] }).why, 'cover');
  s.eq('nobody covers themselves', cover({}, { target: { employeeId: 'E1' } }).reason, 'The holder cannot cover their own seat');
  s.eq('one cover at a time, a later one counts', J([{}, { from: T0 + DAY }].map(o => cover({}, { assignments: seat.concat(a('cutting_lead', 'E3', Object.assign({ cover: { forEmployeeId: 'E1' }, to: T0 + 3 * DAY }, o))) }).reason)), J(Array(2).fill('Test Three already covers this seat')));
  s.eq('only one-holder seats', ask('qc_checker', 'E2', { assignments: [a('qc_checker', 'E1')], cover: { forEmployeeId: 'E1', days: 2 } }).reason, 'Only a one-holder seat can be covered');
  s.eq('the giver\'s own limits stay', J([cover({}, { self: true }).why, cover({}, { codes: ['qcm'] }).why]), J(['self', 'right']));

  s.section('dates');
  const d = (o, codes) => ask('stitching_lead', 'E1', Object.assign({ codes: [codes || 'opm'] }, o));
  s.eq('this morning is now, yesterday is refused, text too', J([d({ from: T0 - 6 * 3600e3 }).from, d({ from: T0 - DAY }).why, d({ from: 'x' }).why]), J([T0, 'date', 'date']));
  s.eq('a later start is kept', d({ from: T0 + DAY }).from, T0 + DAY);
  s.eq('the end: after the start, a number', J([d({ to: T0 }).why, d({ from: T0 + 2 * DAY, to: T0 + DAY }).why, d({ to: 'x' }).why, d({ to: Infinity }).why]), J(Array(4).fill('date')));
  const last = G.rogDayEnd(T0 + 14 * DAY);
  s.eq('14 days after the start at most, unless an Owner', J([d({ to: last }).ok, d({ to: last + 1 }).ok, d({ to: last + 1 }, 'own').ok, d({ from: T0 + DAY, to: last + DAY }).ok]), '[true,false,true,true]');
  s.eq('an Owner role has none', ask('owner', 'E1', { to: T0 + DAY }).reason, 'An Owner role has no end date');

  s.section('rogSeats');
  const seats = G.rogSeats([a('cutting_lead', 'E1'), a('cutting_lead', 'E2', { cover: { forEmployeeId: 'E1' }, to: T0 + DAY }), a('store_manager', 'E3', { uid: null }), a('qc_manager', 'E3', { endedAt: 1 }), a('qc_checker', 'E3')], T0);
  s.eq('one row for each such seat, in table order', J(seats.map(r => r.role)), J(R.ROL_TABLE.filter(r => r.one).map(r => r.id)));
  const row = id => seats.find(r => r.role === id);
  s.eq('held, with its cover', J(row('cutting_lead')), J({ role: 'cutting_lead', holders: ['E1'], covers: [{ employeeId: 'E2', forEmployeeId: 'E1', to: T0 + DAY }], next: [], state: 'held' }));
  s.eq('waiting for a login: vacant, and it says who comes', J(row('store_manager')), J({ role: 'store_manager', holders: [], covers: [], next: [{ employeeId: 'E3', forEmployeeId: null, from: T0 - DAY, state: 'pending' }], state: 'vacant' }));
  s.eq('ended', J([row('qc_manager').state, G.rogSeats(undefined, T0).every(r => r.state === 'vacant')]), J(['vacant', true]));

  s.section('rogSuggest');
  s.eq('from the title', J(['QC Ops', 'QC Head', 'Cutting Incharge', 'Store Manager', 'Packing', 'Office boy', 'Bundling helper'].map(t => G.rogSuggest(t, '')[0])), J(['qc_checker', 'qc_manager', 'cutting_lead', 'store_manager', 'packing', 'facilities_staff', 'bundling_worker']));
  s.eq('the department only when the title says nothing', J([G.rogSuggest('Helper', 'Quality Check'), G.rogSuggest('Store keeper', 'Quality Check')]), J([['qc_checker'], ['store_manager']]));
  s.ok('nothing for nothing, and never a manager from a department', J([G.rogSuggest(), G.rogSuggest(null, null), G.rogSuggest('Helper', 'Cutting')]) === '[[],[],[]]');
  s.ok('only roles that exist and may be given', [...read('js/roles-give.js').matchAll(/\/,'(\w+)'\]/g)].every(m => R.rolById(m[1]) && R.rolById(m[1]).grantable));

  s.section('reasons and the leaver steps');
  s.eq('tidied, 3 to 300', J([G.rogReason('  a  good\nreason '), G.rogReason('ab'), G.rogReason('x'.repeat(301)), G.rogReason(5), G.rogReason('   ')]), J(['a good reason', null, null, null, null]));
  s.ok('four steps, frozen, disable and never delete', G.rogLeaverSteps.length === 4 && Object.isFrozen(G.rogLeaverSteps) && /never Delete/.test(G.rogLeaverSteps[2]));

  s.section('as a classic script');
  const src = read('js/roles-give.js'), html = read('index.html');
  const names = [...src.matchAll(/^(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/gm)].map(m => m[1]);
  s.ok('every top-level name carries the prefix', names.length > 10 && names.every(n => /^_?(rog|ROG)/.test(n)), names.join());
  const ctx = vm.createContext({});
  vm.runInContext(read('js/roles-core.js') + src, ctx);
  s.eq('it runs on the page with no module, document or session', vm.runInContext('rogCheck({codes:["own"],role:"qc_checker",target:{employeeId:"E1"},now:1}).ok', ctx), true);
  s.ok('index.html loads it after the table, sw.js keeps it', html.indexOf('src="/js/roles-give.js') > html.indexOf('src="/js/roles-core.js') && /'\/js\/roles-give\.js'/.test(read('sw.js')));
  s.ok('no address in it', !/@[a-z]/i.test(src));
  return s;
};
