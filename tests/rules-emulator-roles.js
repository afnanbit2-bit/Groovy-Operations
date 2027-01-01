/* ─────────────────────────────────────────────────────────────────────────
   tests/rules-emulator-roles.js: logins that carry ROLE CODES (claim `r`, a short list of codes) instead of, or beside, the
   old email claims. Every other emulator suite signs in with email claims only. Names and ids below are invented; the
   one email the rules themselves name (an owner address, a manager address, the cutting login) is READ from the rules file
   being tested, so this file holds no staff name.

   What it proves, for BOTH rule files (default database rules and the named-database HRM rules):
     - for each role code in the role table (every row, labels included) plus an unknown code: what a login holding ONLY that
       code can read / write across pay (payroll_runs, payslips, pay_rates, piece_paid), loans (loans, loan_requests,
       loan_limits, advance_requests), people (employees, user_profiles, user_accounts, staff_directory), the role records
       (role_assignments, role_log), and gate pass, store, QC, fulfilment, cutting / production, accounts and board rows;
     - a login with no `r`, r:[], an unknown code, and malformed `r` values (string, null, object, nested list, 200 codes,
       a comma-joined code, wrong case, numbers) grants nothing and never errors open;
     - two codes at once give exactly the UNION of the two and nothing more (no separation of duties in the rules);
     - an old email-only login behaves as before; a role token WITHOUT an email claim still works;
     - nobody, owner included, can write the role records or user_accounts from a client (only the server can).
   Every probe states its allowed codes from reading the rule; a token is expected to be allowed exactly when it holds one
   of them. A mismatch is a FAIL, printed with the probe and token.

   Not a *.test.js (emulator, Java). Run by hand (from the repo root):
     EMU_DEPS=/tmp/emu/node_modules /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-roles "node tests/rules-emulator-roles.js"
   RULES_FILE=<path> tests another default-database ruleset, HRM_RULES_FILE=<path> another HRM ruleset (both default to the
   repo's firestore.rules / firestore.hrm.rules). MATRIX_OUT=<file.json> writes every result (probe x token) for a report.
   T_ONLY=<regex> limits the probes (by id). Checks the rules FILES only.
   ───────────────────────────────────────────────────────────────────────── */
const fs = require('fs');
const path = require('path');
const REPO = path.join(__dirname, '..');
const dep = p => require(require.resolve(p, { paths: [process.env.EMU_DEPS, process.cwd()].filter(Boolean) }));
const { initializeTestEnvironment } = dep('@firebase/rules-unit-testing');
const { doc, setDoc, getDoc, updateDoc, deleteDoc } = dep('firebase/firestore');
try { dep('firebase/firestore').setLogLevel('silent'); } catch (e) {}

const T_ONLY = process.env.T_ONLY ? new RegExp(process.env.T_ONLY, 'i') : null;
let pass = 0, fail = 0;
const failures = [];
const hostOpt = () => ({ host: process.env.FIRESTORE_EMULATOR_HOST ? process.env.FIRESTORE_EMULATOR_HOST.split(':')[0] : '127.0.0.1', port: process.env.FIRESTORE_EMULATOR_HOST ? Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1]) : 8080 });
const MAIN_RULES = fs.readFileSync(process.env.RULES_FILE || path.join(REPO, 'firestore.rules'), 'utf8');
const HRM_RULES = fs.readFileSync(process.env.HRM_RULES_FILE || path.join(REPO, 'firestore.hrm.rules'), 'utf8');

// Rules from before role codes (no hasRole) have nothing to test here: say so and pass, so the suite can sit in the
// run-everything glob of the CI workflow on any branch.
if (!/function hasRole\(/.test(MAIN_RULES) || !/function hasRole\(/.test(HRM_RULES)) {
  console.log('skipped: these rules have no hasRole() (role codes are not in them yet)');
  console.log('0 passed, 0 failed');
  process.exit(0);
}

// The three addresses the old rules name, read from the text (the first address inside the named function).
function emailIn(src, fn) {
  const i = src.indexOf('function ' + fn + '(');
  if (i < 0) throw new Error('rules have no ' + fn + '()');
  const m = /'([^']+@groovy\.op)'/.exec(src.slice(i, i + 400));
  if (!m) throw new Error('no address in ' + fn + '()');
  return m[1];
}
const OWNER_EMAIL = emailIn(MAIN_RULES, 'isOwner');
const MGR_EMAIL = emailIn(MAIN_RULES, 'isManager');
const CUT_EMAIL = emailIn(MAIN_RULES, 'pofKashif');
const local = e => e.split('@')[0];

// ── the logins ────────────────────────────────────────────────────────────
// Every code in the role table (two are labels that open nothing: bnd, fac), plus one that does not exist.
const CODES = ['own', 'opm', 'mgr', 'acl', 'acc', 'hra', 'ppr', 'pck', 'pcl', 'qcm', 'qcc', 'pkg', 'stk', 'bnd', 'ctl', 'stl', 'str', 'ffl', 'ffo', 'csl', 'csa', 'fac', 'col', 'dsg', 'ppv', 'dnm', 'dna', 'dnr', 'qat', 'xpr', 'xsc', 'zzz'];
const many = n => Array.from({ length: n }, (_, i) => 'z' + String(i).padStart(3, '0'));
const TOKENS = [];       // {label, group, claims, codes (the codes that COUNT), kind}
const tok = (label, group, claims, codes, extra) => TOKENS.push(Object.assign({ label, group, claims, codes: codes || [], uid: 'u-' + label.replace(/[^a-z0-9]/gi, '-') }, extra || {}));
for (const c of CODES) tok('r:' + c, 'single', { email: 'rt-' + c + '@groovy.op', r: [c] }, [c]);
for (const c of ['own', 'opm', 'mgr', 'ppr', 'pck', 'pcl', 'hra', 'ffl', 'ctl', 'str', 'qcm', 'acl']) tok('r:' + c + ' (no email)', 'noemail', { r: [c] }, [c]);
for (const combo of [['ppr', 'pcl'], ['ppr', 'pck'], ['hra', 'ffl'], ['pck', 'ffl'], ['str', 'ctl'], ['qcm', 'qcc', 'pkg'], ['own', 'zzz'], ['opm', 'hra'], ['mgr', 'ppr']])
  tok('r:' + combo.join('+'), 'combo', { email: 'rt-' + combo.join('-') + '@groovy.op', r: combo }, combo);
tok('no r, unknown email', 'none', { email: 'rt-nobody@groovy.op' });
tok('no claims at all', 'none', {});
tok('r:[]', 'none', { email: 'rt-empty@groovy.op', r: [] });
tok('r:"own" (string)', 'malformed', { email: 'rt-m1@groovy.op', r: 'own' });
tok('r:null', 'malformed', { email: 'rt-m2@groovy.op', r: null });
tok('r:{a:"own"} (map)', 'malformed', { email: 'rt-m3@groovy.op', r: { a: 'own' } });
tok('r:[["own"]] (nested)', 'malformed', { email: 'rt-m4@groovy.op', r: [['own']] });
tok('r:200 unknown codes', 'malformed', { email: 'rt-m5@groovy.op', r: many(200) });
tok('r:["own,opm"] (comma-joined)', 'malformed', { email: 'rt-m6@groovy.op', r: ['own,opm'] });
tok('r:["OWN"] (case)', 'malformed', { email: 'rt-m7@groovy.op', r: ['OWN'] });
tok('r:[1,true,null]', 'malformed', { email: 'rt-m8@groovy.op', r: [1, true, null] });
tok('r:[" own"] (space)', 'malformed', { email: 'rt-m9@groovy.op', r: [' own'] });
tok('r:199 unknown + own', 'long', { email: 'rt-m10@groovy.op', r: many(199).concat(['own']) }, ['own']);
tok('email only: owner address', 'email', { email: OWNER_EMAIL }, [], { emailKind: 'own' });
tok('email only: manager address', 'email', { email: MGR_EMAIL }, [], { emailKind: 'mgr' });

// ── the probes ────────────────────────────────────────────────────────────
// allow: list of codes that open it ('all' = any signed-in login). kind: read | write. emailOwner / emailMgr: what the old
// address logins get (default: as the codes 'own' / 'mgr' or 'opm').
const OM = ['own', 'mgr', 'opm'], OWN = ['own'], OPM = ['own', 'opm'], PP = ['own', 'opm', 'ppr', 'pcl'], PSR = OM.concat(['ppr', 'pck', 'pcl']);
const PROBES = [];
const P = (db, id, kind, allow, seed, op, more) => PROBES.push(Object.assign({ db, id: db + ':' + id, kind, allow, seed, op }, more || {}));
const emp = () => [['employees/e-1', { name: 'Test One', username: 'rt-target', basicSalary: 30000, status: 'active' }]];
const slip = () => [['payslips/ps1', { employeeId: 'e-1', status: 'draft', netPayable: 100 }]];
const byUser = w => local(w.email || 'rt-none@groovy.op');

for (const db of ['main', 'hrm']) {
  // people
  P(db, 'employees read', 'read', OM, emp, f => getDoc(f.D('employees/e-1')));
  P(db, 'employees update (note)', 'write', OM, emp, f => updateDoc(f.D('employees/e-1'), { note: 'x' }));
  P(db, 'employees update (basicSalary)', 'write', OM, emp, f => updateDoc(f.D('employees/e-1'), { basicSalary: 31000 }), { needsEmail: 'unlessOwner' });
  P(db, 'employees create', 'write', OM, emp, f => setDoc(f.D('employees/e-new'), { name: 'New One', basicSalary: 1 }), { needsEmail: 'unlessOwner' });
  P(db, 'employees delete', 'write', OWN, emp, f => deleteDoc(f.D('employees/e-1')));
  // pay
  P(db, 'payroll_runs read', 'read', OM, () => [['payroll_runs/r1', { month: '2026-11' }]], f => getDoc(f.D('payroll_runs/r1')));
  P(db, 'payroll_runs update', 'write', OWN, () => [['payroll_runs/r1', { month: '2026-11' }]], f => updateDoc(f.D('payroll_runs/r1'), { month: '2026-12' }));
  P(db, 'payslips read', 'read', PSR, slip, f => getDoc(f.D('payslips/ps1')));
  P(db, 'payslips create (draft)', 'write', PP, slip, f => setDoc(f.D('payslips/ps2'), { employeeId: 'e-1', status: 'draft' }));
  P(db, 'payslips update (note)', 'write', PP, slip, f => updateDoc(f.D('payslips/ps1'), { note: 'x' }));
  P(db, 'payslips update (mark paid)', 'write', PP, slip, f => updateDoc(f.D('payslips/ps1'), { status: 'paid' }));
  P(db, 'payslips delete (draft)', 'write', PP, slip, f => deleteDoc(f.D('payslips/ps1')));
  P(db, 'pay_rates read', 'read', PP, () => [['pay_rates/pr1', { operation: 'x', ratePaisa: 1 }]], f => getDoc(f.D('pay_rates/pr1')));
  P(db, 'pay_rates delete', 'write', [], () => [['pay_rates/pr1', { operation: 'x', ratePaisa: 1 }]], f => deleteDoc(f.D('pay_rates/pr1')), db === 'main' ? {} : { note: 'hrm rules have no delete rule for pay_rates: default deny' });
  // loans and advances
  P(db, 'advance_requests read', 'read', OM, () => [['advance_requests/a1', { employeeId: 'e-1', amount: 1000, status: 'pending' }]], f => getDoc(f.D('advance_requests/a1')));
  P(db, 'advance_requests update (approve)', 'write', OM, () => [['advance_requests/a1', { employeeId: 'e-1', amount: 1000, status: 'pending' }]], f => updateDoc(f.D('advance_requests/a1'), { status: 'approved' }));
  P(db, 'advance_requests create', 'write', OM, () => [], f => setDoc(f.D('advance_requests/a2'), { employeeId: 'e-1', amount: 5, status: 'pending' }));
  const loan = () => [['loans/l1', { employeeId: 'e-1', status: 'active', principal: 1000, remainingBalance: 1000 }]];
  P(db, 'loans read', 'read', OM, loan, f => getDoc(f.D('loans/l1')));
  P(db, 'loans update (pause)', 'write', OPM, loan, f => updateDoc(f.D('loans/l1'), { status: 'paused' }));
  P(db, 'loans delete', 'write', OWN, loan, f => deleteDoc(f.D('loans/l1')));
  // user records
  const prof = () => [['user_profiles/u-target', { uid: 'u-target', username: 'rt-target' }]];
  P(db, 'user_profiles read', 'read', 'all', prof, f => getDoc(f.D('user_profiles/u-target')), { only: 'main' });
  P(db, 'user_profiles update (other person)', 'write', OPM, prof, f => updateDoc(f.D('user_profiles/u-target'), { displayName: 'x' }), { only: 'main' });
  P(db, 'user_profiles delete', 'write', OWN, prof, f => deleteDoc(f.D('user_profiles/u-target')), { only: 'main' });
  const acct = () => [['user_accounts/u-target', { username: 'rt-target', role: 'worker', employeeId: 'e-1', status: 'active' }]];
  P(db, 'user_accounts read (other login)', 'read', [], acct, f => getDoc(f.D('user_accounts/u-target')), { only: 'main' });
  P(db, 'user_accounts update (role)', 'write', [], acct, f => updateDoc(f.D('user_accounts/u-target'), { role: 'owner' }), { only: 'main' });
  P(db, 'user_accounts create (own uid)', 'write', [], () => [], f => setDoc(f.D('user_accounts/' + f.who.uid), { username: 'x', role: 'owner' }), { only: 'main' });
  P(db, 'user_accounts read (own doc)', 'read', 'all', w => [['user_accounts/' + w.uid, { username: 'x', role: 'worker' }]], f => getDoc(f.D('user_accounts/' + f.who.uid)), { only: 'main', seedPerWho: true });
  P(db, 'signup_requests write', 'write', [], () => [['signup_requests/s1', { status: 'pending' }]], f => updateDoc(f.D('signup_requests/s1'), { status: 'approved' }), { only: 'main' });
  // the role records: no client has a rule for them
  const ra = () => [['role_assignments/ra1', { role: 'owner', code: 'own', uid: 'u-target', employeeId: 'e-1', endedAt: null }], ['role_log/ra1-grant', { action: 'grant', code: 'own' }]];
  P(db, 'role_assignments read', 'read', [], ra, f => getDoc(f.D('role_assignments/ra1')));
  P(db, 'role_assignments create', 'write', [], ra, f => setDoc(f.D('role_assignments/ra2'), { role: 'owner', code: 'own', uid: f.who.uid, employeeId: 'e-1', endedAt: null }));
  P(db, 'role_assignments update (end it)', 'write', [], ra, f => updateDoc(f.D('role_assignments/ra1'), { endedAt: 1 }));
  P(db, 'role_assignments delete', 'write', [], ra, f => deleteDoc(f.D('role_assignments/ra1')));
  P(db, 'role_log read', 'read', [], ra, f => getDoc(f.D('role_log/ra1-grant')));
  P(db, 'role_log create', 'write', [], ra, f => setDoc(f.D('role_log/x-grant'), { action: 'grant' }));
  P(db, 'role_log delete', 'write', [], ra, f => deleteDoc(f.D('role_log/ra1-grant')));
}
// hrm-only
const lr = () => [['loan_requests/lr1', { employeeId: 'e-1', status: 'pending' }]];
P('hrm', 'loan_requests read', 'read', OM, lr, f => getDoc(f.D('loan_requests/lr1')));
P('hrm', 'loan_requests update (reject)', 'write', OPM, lr, f => updateDoc(f.D('loan_requests/lr1'), { status: 'rejected', rejectedBy: f.who.user, rejectedAt: Date.now(), rejectReason: 'no' }), { needsEmail: true });
P('hrm', 'loan_requests delete', 'write', OPM, lr, f => deleteDoc(f.D('loan_requests/lr1')));
const ll = () => [['loan_limits/e-1', { employeeId: 'e-1', grade: 'P1', ok: true, maxAmount: 1, maxMonths: 1, cap: 1, interestPct: 0, basisAmount: 1, basisKind: 'x', updatedAt: 1, updatedBy: 'x' }]];
const llNew = f => ({ employeeId: 'e-1', grade: 'P2', ok: true, maxAmount: 5, maxMonths: 2, cap: 5, interestPct: 0, basisAmount: 1, basisKind: 'x', updatedAt: Date.now(), updatedBy: f.who.user });
P('hrm', 'loan_limits read', 'read', OM, ll, f => getDoc(f.D('loan_limits/e-1')));
P('hrm', 'loan_limits update', 'write', OPM, ll, f => setDoc(f.D('loan_limits/e-1'), llNew(f)), { needsEmail: true });
P('hrm', 'loan_limits delete', 'write', OWN, ll, f => deleteDoc(f.D('loan_limits/e-1')));
P('hrm', 'staff_directory read', 'read', ['own', 'opm', 'ffl'], () => [['staff_directory/e-1', { employeeId: 'e-1', name: 'Test One' }]], f => getDoc(f.D('staff_directory/e-1')));
P('hrm', 'employee_purchases read', 'read', ['own', 'opm', 'ffl'], () => [['employee_purchases/p1', { employeeId: 'e-1', status: 'recorded' }]], f => getDoc(f.D('employee_purchases/p1')));
P('hrm', 'piece_paid read', 'read', PP, () => [['piece_paid/g1', { x: 1 }]], f => getDoc(f.D('piece_paid/g1')));
P('hrm', 'attendance_excuses read', 'read', OM.concat(['hra']), () => [['attendance_excuses/x1', { employeeId: 'e-1' }]], f => getDoc(f.D('attendance_excuses/x1')));
P('hrm', 'employee_exits read', 'read', OM.concat(['hra']), () => [['employee_exits/x1', { employeeId: 'e-1' }]], f => getDoc(f.D('employee_exits/x1')));
P('hrm', 'leave_requests read', 'read', OM.concat(['hra']), () => [['leave_requests/x1', { employeeId: 'e-1' }]], f => getDoc(f.D('leave_requests/x1')));
P('hrm', 'hrm_public write', 'write', OM, () => [['hrm_public/x1', { a: 1 }]], f => updateDoc(f.D('hrm_public/x1'), { a: 2 }));

// main-only: other departments
const exId = 'e-1_2026-11-01_early';
const exData = f => ({ employeeId: 'e-1', employeeName: 'Test One', date: '2026-11-01', kind: 'early', reason: 'machine_fault', by: f.who.user, byName: 'x', at: Date.now() });
for (const db of ['main', 'hrm']) {
  if (db === 'main') P(db, 'attendance_excuses read', 'read', OM.concat(['hra']), () => [['attendance_excuses/x1', { employeeId: 'e-1' }]], f => getDoc(f.D('attendance_excuses/x1')));
  if (db === 'main') P(db, 'attendance_excuses create', 'write', ['own', 'opm', 'hra'], () => [], f => setDoc(f.D('attendance_excuses/' + exId), exData(f)), { needsEmail: true });
  if (db === 'hrm') P(db, 'attendance_excuses create', 'write', ['own', 'opm', 'hra'], () => [], f => setDoc(f.D('attendance_excuses/' + exId), exData(f)), { needsEmail: true });
}
const M = (id, kind, allow, seed, op, more) => P('main', id, kind, allow, seed, op, more);
M('gatepasses read', 'read', 'all', () => [['gatepasses/g1', { id: 'g1', gpType: 'fabric' }]], f => getDoc(f.D('gatepasses/g1')));
M('gatepasses delete', 'write', OPM, () => [['gatepasses/g1', { id: 'g1', gpType: 'fabric' }]], f => deleteDoc(f.D('gatepasses/g1')));
const STORE = ['own', 'mgr', 'opm', 'str'];
M('store_items update', 'write', STORE, () => [['store_items/i1', { name: 'x' }]], f => updateDoc(f.D('store_items/i1'), { name: 'y' }));
M('store_items delete', 'write', STORE, () => [['store_items/i1', { name: 'x' }]], f => deleteDoc(f.D('store_items/i1')));
M('store_cash_ledger read', 'read', 'all', () => [['store_cash_ledger/c1', { a: 1 }]], f => getDoc(f.D('store_cash_ledger/c1')));
M('store_cash_ledger update', 'write', OWN, () => [['store_cash_ledger/c1', { a: 1 }]], f => updateDoc(f.D('store_cash_ledger/c1'), { a: 2 }));
M('qc_reports update', 'write', OM.concat(['qcm', 'qcc']), () => [['qc_reports/q1', { a: 1 }]], f => updateDoc(f.D('qc_reports/q1'), { a: 2 }));
M('qc_reports delete', 'write', OWN, () => [['qc_reports/q1', { a: 1 }]], f => deleteDoc(f.D('qc_reports/q1')));
M('fulfillment_reports update', 'write', OM.concat(['ffl']), () => [['fulfillment_reports/f1', { a: 1 }]], f => updateDoc(f.D('fulfillment_reports/f1'), { a: 2 }));
M('fulfillment_settings write', 'write', OPM, () => [['fulfillment_settings/rows', { rows: [] }]], f => setDoc(f.D('fulfillment_settings/rows'), { rows: [1] }));
M('bridge_parcels read', 'read', ['own', 'opm', 'ffl', 'csl'], () => [['bridge_parcels/b1', { a: 1 }]], f => getDoc(f.D('bridge_parcels/b1')));
M('bridge_parcels write', 'write', [], () => [['bridge_parcels/b1', { a: 1 }]], f => updateDoc(f.D('bridge_parcels/b1'), { a: 2 }));
M('pattern_notices acknowledge', 'write', ['own', 'opm', 'ctl'], () => [['pattern_notices/n1', { status: 'open' }]], f => updateDoc(f.D('pattern_notices/n1'), { status: 'acknowledged', ackBy: 'x', ackAt: 1, ackNote: 'n' }));
M('pos delete', 'write', OPM, () => [['pos/PO-1', { id: 'PO-1' }]], f => deleteDoc(f.D('pos/PO-1')));
const draftPo = () => [['pos/PO-1', { id: 'PO-1', flow: 2, poStatus: 'in_production', currentStage: 'cutting', entryStartedAt: 1, entryStartedBy: 'x', cutEntry: { rev: 1, updatedBy: 'x' } }]];
// The one place the two candidate rule files differ (cutting entry by a role holder): see ENTRY_EXPECT below.
M('pos cut entry save (updatedBy = own login)', 'write', 'ENTRY', draftPo, f => updateDoc(f.D('pos/PO-1'), { cutEntry: { rev: 2, updatedBy: f.who.user } }), { needsEmail: true });
M('pos cut entry save (updatedBy = another login)', 'write', [], draftPo, f => updateDoc(f.D('pos/PO-1'), { cutEntry: { rev: 2, updatedBy: 'someone-else' } }));
const hist = (type) => f => setDoc(f.D('pos/PO-1/history/1700000000000-abcd'), { at: Date.now(), by: f.who.user, byName: 'x', type, from: '', to: '', reason: '', data: {} });
M('pos history row (general type)', 'write', ['own', 'opm', 'ctl'], () => [['pos/PO-1', { id: 'PO-1' }]], hist('note_added'), { needsEmail: true });
M('pos history row (qc type)', 'write', ['own', 'opm', 'ctl', 'qcm', 'qcc', 'pkg'], () => [['pos/PO-1', { id: 'PO-1' }]], hist('qc_lot_added'), { needsEmail: true });
M('ma_accounts read', 'read', ['own', 'acl'], () => [['ma_accounts/m1', { a: 1 }]], f => getDoc(f.D('ma_accounts/m1')));
M('ma_accounts update', 'write', ['own', 'acl'], () => [['ma_accounts/m1', { a: 1 }]], f => updateDoc(f.D('ma_accounts/m1'), { a: 2 }));
M('board_config read', 'read', ['own', 'opm', 'col', 'dsg'], () => [['board_config/c1', { a: 1 }]], f => getDoc(f.D('board_config/c1')));
M('board_config write', 'write', OWN, () => [['board_config/c1', { a: 1 }]], f => updateDoc(f.D('board_config/c1'), { a: 2 }));

// ── running ───────────────────────────────────────────────────────────────
const matrix = {};
// needsEmail: true, or 'unlessOwner' (the owner test comes first and needs no address). The rule compares the login's address (the author must equal the caller), so a token with no email claim cannot
// satisfy it whatever it holds. Real logins always carry an address; the variant is here to show the rules fail closed.
function expectedAllowed(probe, t) {
  const a = probe.allow;
  if (probe.needsEmail && !t.claims.email && !(probe.needsEmail === 'unlessOwner' && t.codes.includes('own'))) return false;
  if (t.group === 'email') {
    if (a === 'all') return true;
    if (a === 'ENTRY') return false;
    return t.emailKind === 'own' ? a.includes('own') : (a.includes('opm') || a.includes('mgr'));
  }
  if (a === 'all') return true;
  if (a === 'ENTRY') return (t.codes.includes('ctl') && ENTRY_ROLE_OK);
  return t.codes.some(c => a.includes(c));
}
let ENTRY_ROLE_OK = false;   // does the ruleset under test let a cutting-lead code save a cut entry? ENTRY_ROLE_OK=0|1 states it, else it is read from the text

(async () => {
  const mkEnv = async (rules, pid) => initializeTestEnvironment({ projectId: pid, firestore: Object.assign({ rules }, hostOpt()) });
  const envs = { main: await mkEnv(MAIN_RULES, 'demo-roles-main'), hrm: await mkEnv(HRM_RULES, 'demo-roles-hrm') };
  // Which candidate is this? The cut-entry save by a cutting-lead code is the only difference between the two; decide it
  // from the rules text, so the expectation is stated once: allowed iff the text lets hasRole('ctl') into the entry rule.
  ENTRY_ROLE_OK = process.env.ENTRY_ROLE_OK ? process.env.ENTRY_ROLE_OK === '1' : /pofKashif\(\)\s*\|\|\s*hasRole\('ctl'\)/.test(MAIN_RULES) && /phBy\(request\.resource\.data\.cutEntry/.test(MAIN_RULES);
  console.log('rules under test: default = ' + (process.env.RULES_FILE || 'firestore.rules') + ', hrm = ' + (process.env.HRM_RULES_FILE || 'firestore.hrm.rules') + ', cut-entry by role code expected ' + (ENTRY_ROLE_OK ? 'ALLOWED' : 'DENIED'));

  for (const probe of PROBES) {
    if (probe.only && probe.only !== probe.db) continue;
    if (T_ONLY && !T_ONLY.test(probe.id)) continue;
    const env = envs[probe.db];
    let bad = 0, n = 0;
    for (const t of TOKENS) {
      const claims = Object.assign({}, t.claims);
      const email = claims.email;
      const who = { uid: t.uid, email, user: email ? local(email) : 'rt-none' };
      // the cut-entry probes are written for the cutting login: the address login is the cutting address itself
      let ctxClaims = claims, whoUse = who;
      if (probe.kind === 'write' || probe.seedPerWho || n === 0) {
        await env.clearFirestore();
        await env.withSecurityRulesDisabled(async c => {
          const dbx = c.firestore();
          for (const [p, data] of probe.seed(who)) await setDoc(doc(dbx, ...p.split('/')), data);
        });
      }
      const fs_ = env.authenticatedContext(t.uid, ctxClaims).firestore();
      const f = { D: p => doc(fs_, ...p.split('/')), who: whoUse };
      let allowed, err = null;
      try { await probe.op(f); allowed = true; } catch (e) {
        const msg = String(e && e.message || e);
        if (e && (e.code === 'permission-denied' || /PERMISSION_DENIED|permission-denied/.test(msg))) allowed = false;
        else { err = msg.split('\n')[0]; allowed = null; }
      }
      const exp = expectedAllowed(probe, t);
      (matrix[probe.id] = matrix[probe.id] || {})[t.label] = allowed === null ? 'ERR' : (allowed ? 'A' : 'D');
      n++;
      if (allowed === exp) pass++;
      else { fail++; bad++; const line = '  FAIL ' + probe.id + ' | ' + t.label + ': expected ' + (exp ? 'ALLOWED' : 'DENIED') + ', got ' + (allowed === null ? 'ERROR ' + err : (allowed ? 'ALLOWED' : 'DENIED')); failures.push(line); console.log(line); }
    }
    console.log((bad ? '  xx   ' : '  ok   ') + probe.id + ' (' + probe.kind + '; ' + (probe.allow === 'all' ? 'any login' : probe.allow === 'ENTRY' ? 'cut entry' : (probe.allow.join(',') || 'nobody')) + '): ' + (n - bad) + '/' + n + ' logins as expected');
  }

  // ── own-record reads by the `empId` claim, with and without a role code ──
  console.log('== own record by the empId claim (no role needed), and nothing beside it ==');
  const SELF = { email: 'rt-self@groovy.op', empId: 'e-self', r: ['zzz'] };
  for (const db of ['main', 'hrm']) {
    const env = envs[db];
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async c => {
      const dbx = c.firestore();
      await setDoc(doc(dbx, 'employees/e-self'), { name: 'Self', username: 'rt-self-x' });
      await setDoc(doc(dbx, 'employees/e-other'), { name: 'Other' });
      await setDoc(doc(dbx, 'payslips/ps-self'), { employeeId: 'e-self', status: 'paid' });
      await setDoc(doc(dbx, 'payslips/ps-other'), { employeeId: 'e-other', status: 'paid' });
    });
    const s = env.authenticatedContext('u-self', SELF).firestore();
    const chk = async (label, p, want) => {
      let got; try { await getDoc(doc(s, ...p.split('/'))); got = true; } catch (e) { got = false; }
      if (got === want) { pass++; console.log('  ok   ' + db + ': ' + label); } else { fail++; const l = '  FAIL ' + db + ': ' + label + ' (got ' + (got ? 'ALLOWED' : 'DENIED') + ')'; failures.push(l); console.log(l); }
      (matrix['self:' + db + ':' + label] = { 'empId login with an unknown code': got ? 'A' : 'D' });
    };
    await chk('own employee record is readable', 'employees/e-self', true);
    await chk("another person's employee record is not", 'employees/e-other', false);
    await chk('own payslip is readable', 'payslips/ps-self', true);
    await chk("another person's payslip is not", 'payslips/ps-other', false);
  }

  // ── the cutting address itself (old email-only claims) still saves a cut entry ──
  console.log('== regression: the old cutting login (email claim only) still saves its cut entry ==');
  {
    const env = envs.main; await env.clearFirestore();
    await env.withSecurityRulesDisabled(async c => { for (const [p, d] of draftPo()) await setDoc(doc(c.firestore(), ...p.split('/')), d); });
    const s = env.authenticatedContext('u-cut-old', { email: CUT_EMAIL }).firestore();
    let ok = true; try { await updateDoc(doc(s, 'pos/PO-1'), { cutEntry: { rev: 2, updatedBy: local(CUT_EMAIL) } }); } catch (e) { ok = false; }
    if (ok) { pass++; console.log('  ok   cutting address saves a cut entry'); } else { fail++; const l = '  FAIL cutting address (email only) can no longer save a cut entry'; failures.push(l); console.log(l); }
    matrix['regression:cutting address saves entry'] = { 'email only: cutting address': ok ? 'A' : 'D' };
    // the cutting address with a stray role code beside it: union, still allowed
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async c => { for (const [p, d] of draftPo()) await setDoc(doc(c.firestore(), ...p.split('/')), d); });
    const s2 = env.authenticatedContext('u-cut-old2', { email: CUT_EMAIL, r: ['zzz'] }).firestore();
    let ok2 = true; try { await updateDoc(doc(s2, 'pos/PO-1'), { cutEntry: { rev: 2, updatedBy: local(CUT_EMAIL) } }); } catch (e) { ok2 = false; }
    if (ok2) { pass++; console.log('  ok   cutting address plus an unknown code still saves'); } else { fail++; const l = '  FAIL cutting address plus unknown code cannot save'; failures.push(l); console.log(l); }
  }

  if (process.env.MATRIX_OUT) fs.writeFileSync(process.env.MATRIX_OUT, JSON.stringify({ tokens: TOKENS.map(t => ({ label: t.label, group: t.group, codes: t.codes })), probes: PROBES.filter(p => !p.only || true).map(p => ({ id: p.id, db: p.db, kind: p.kind, allow: p.allow, note: p.note || '' })), matrix, entryRoleOk: ENTRY_ROLE_OK }, null, 1));
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  for (const e of Object.values(envs)) await e.cleanup();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
