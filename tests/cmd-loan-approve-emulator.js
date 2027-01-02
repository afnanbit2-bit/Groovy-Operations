/* tests/cmd-loan-approve-emulator.js: the `loan.approve` server command against the REAL Firestore emulator (Admin SDK, real transactions).
   Master plan D1: the 13 scenarios, plus the two things the in-memory model never proved: two truly concurrent approvals, and a real rollback.
   Run by hand (needs Java and firebase-tools 13; same as the other tests/rules-emulator-*.js; CI has no emulator job):
     npm install --prefix /tmp/emu firebase-tools@13        (once)
     /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore --project demo-groovy-ops "node tests/cmd-loan-approve-emulator.js"
   With no emulator (FIRESTORE_EMULATOR_HOST unset) it prints SKIP and exits 0: it never touches a real project.
   Optional: with `esbuild` resolvable (EMU_DEPS=<dir>/node_modules) the last block runs the PORTAL's own plnJudge/plnApprovalPatch; the 13 scenarios use
   a small stand-in judge so their numbers are exact and easy to read. All people and money here are invented. */
'use strict';
const path = require('path');
const host = process.env.FIRESTORE_EMULATOR_HOST;
if (!host) { console.log('SKIP cmd-loan-approve-emulator: FIRESTORE_EMULATOR_HOST is not set (no emulator). Nothing was run.'); process.exit(0); }

const admin = require('firebase-admin');
const { runCommand } = require('../netlify/lib/cmd-core.js');
const { loanApproveCommand, loanVersion } = require('../netlify/lib/cmd-loan-approve.js');

const PROJECT = process.env.GCLOUD_PROJECT || 'demo-groovy-ops';
admin.initializeApp({ projectId: PROJECT });
const db = admin.firestore();

let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + String((e && e.message) || e).split('\n')[0]); }
}
const eq = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((what || 'value') + ': got ' + JSON.stringify(a) + ', wanted ' + JSON.stringify(b)); };

// A stand-in for the portal's plnJudge / plnApprovalPatch: limit = 3 x basic, figures must equal what was requested.
const standIn = {
  judge(a) {
    const max = (Number(a.emp.basicSalary) || 0) * 3;
    if (a.principal > max) return { ok: false, code: 'not-allowed', message: 'over-limit: the most this person can borrow is ' + max };
    if (a.expect.total !== a.principal) return { ok: false, code: 'moved', message: 'The figures changed since this loan was requested.' };
    return { ok: true, plan: { principal: a.principal, total: a.principal, installment: a.expect.installment, months: a.months, grade: a.expect.grade }, pol: {}, override: a.override ? { by: a.actor.u, reason: a.override.reason, at: 0, byName: a.actor.name } : null };
  },
  approvalPatch(d, emp, today, actor, now) {
    return {
      approval: { status: 'active', approvedBy: actor.name, approvedByU: actor.u, approvedAt: now, startMonth: today.slice(0, 7), override: d.override },
      empPatch: { loanBalance: (Number(emp.loanBalance) || 0) + d.plan.total, loanMonthlyDeduction: d.plan.installment, updatedAt: now }
    };
  }
};

// Roles come from the assignment table (role_assignments), read live on every call. The emulator run has no Auth emulator, so the logins
// are a small in-memory stand-in for admin.auth().getUser; the assignments live in the real Firestore emulator.
const roles = require('../netlify/lib/roles-server.js');
const { fromAssignments } = require('../design/policy/policy.js');
const LOGINS = {
  'uid-hr': { email: 'hr-one@example.test', displayName: 'HR One', disabled: false },
  'uid-hr2': { email: 'hr-two@example.test', displayName: 'HR Two', disabled: false },
  'uid-owner': { email: 'owner-one@example.test', displayName: 'Owner One', disabled: false },
  'uid-worker': { email: 'emp-a@example.test', displayName: 'Employee A', disabled: false },
  'uid-opm': { email: 'ops-one@example.test', displayName: 'Ops One', disabled: false }
};
const fakeAdmin = { auth: () => ({ getUser: async (uid) => { if (!LOGINS[uid]) throw Object.assign(new Error('x'), { code: 'auth/user-not-found' }); return LOGINS[uid]; } }) };
const ASSIGNMENTS = {
  'a-hr': { role: 'hr_approver', code: 'hra', employeeId: 'e-hr', uid: 'uid-hr' },
  'a-hr2': { role: 'hr_approver', code: 'hra', employeeId: 'e-hr2', uid: 'uid-hr2' },
  'a-owner': { role: 'owner', code: 'own', employeeId: 'e-own', uid: 'uid-owner' },
  'a-opm': { role: 'operations_manager', code: 'opm', employeeId: 'e-opm', uid: 'uid-opm' }
};
const rec = (o) => Object.assign({ from: 1700000000000, to: null, closing: null, endedAt: null, endedBy: null, endReason: null }, o);
const END = { endedAt: 1790000000500, endedBy: 'x', endReason: 'test' }, OPEN = { endedAt: null };
let clock = 1790000000000, fault = null, rules = standIn, retries = [];

const LOAN = { id: 'l1', employeeId: 'e1', status: 'pending', principal: 30000, calcMonths: 6, calcInstallment: 5000, totalAmount: 30000, gradeAtApproval: 'P2', remainingBalance: 30000, eligibility: { ok: true, reasons: [] }, requestedBy: 'emp-a', requestedAt: 1790000000000, createdVia: 'policy' };

const deps = () => ({
  db, now: () => (clock += 1000), auditCollection: 'audit', requestCollection: 'cmd_requests',
  loadUser: async (uid) => fromAssignments(await roles.liveRolesOf(fakeAdmin, db, uid, clock)),
  onRetry: (n, e) => retries.push(String(e.code) + ' ' + String(e.message).slice(0, 60)),
  beforeAuditWrite: fault ? async () => { throw new Error(fault); } : undefined
});
const call = (uid, env) => runCommand(loanApproveCommand(rules), env, uid, deps());
const envFor = (requestId, over, loanDoc) => Object.assign({ command: 'loan.approve', requestId, expectedVersion: loanVersion(loanDoc || LOAN), input: { loanId: 'l1', amount: 30000 } }, over || {});

async function wipe() {
  const r = await fetch('http://' + host + '/emulator/v1/projects/' + PROJECT + '/databases/(default)/documents', { method: 'DELETE' });
  if (!r.ok) throw new Error('could not clear the emulator: ' + r.status);
}
async function seed(extra) {
  await wipe();
  const w = db.batch();
  for (const k of Object.keys(ASSIGNMENTS)) w.set(db.collection('role_assignments').doc(k), rec(ASSIGNMENTS[k]));
  w.set(db.collection('employees').doc('e1'), { name: 'Employee A', username: 'emp-a', status: 'active', joinDate: '2024-01-01', basicSalary: 60000, loanBalance: 0, loanMonthlyDeduction: 0 });
  w.set(db.collection('employees').doc('e-hr'), { name: 'HR One', username: 'hr-one', status: 'active', basicSalary: 60000, loanBalance: 0, loanMonthlyDeduction: 0 });
  w.set(db.collection('loans').doc('l1'), LOAN);
  w.set(db.collection('loans').doc('l-self'), Object.assign({}, LOAN, { id: 'l-self', employeeId: 'e-hr', requestedBy: 'hr-one' }));
  await w.commit();
  if (extra) await extra();
}
const data = async (p) => { const s = await db.doc(p).get(); return s.exists ? s.data() : null; };
const auditRows = async () => (await db.collection('audit').get()).docs.map((d) => d.data());
const okRows = async () => (await auditRows()).filter((r) => r.outcome === 'OK');
const emp = () => data('employees/e1');
const loanStatus = async (id) => (await data('loans/' + (id || 'l1'))).status;
const RID = (n) => 'req-' + n + '-aaaaaaaa';

(async () => {
  console.log('emulator at ' + host + ', project ' + PROJECT);

  await t('1 happy path: OK, loan active, deduction booked once, one audit row with before/after', async () => {
    await seed();
    const r = await call('uid-hr', envFor(RID(1)));
    eq([r.ok, r.outcome, r.replay], [true, 'OK', false], 'result');
    eq(await loanStatus(), 'active');
    const e = await emp(); eq([e.loanBalance, e.loanMonthlyDeduction], [30000, 5000], 'employee figures');
    const a = await auditRows(); eq(a.length, 1, 'audit rows');
    eq([a[0].requestId, a[0].actor, a[0].command, a[0].outcome, a[0].before.loanBalance, a[0].after.loanBalance], [RID(1), 'uid-hr', 'loan.approve', 'OK', 0, 30000], 'audit row');
    eq((await data('loans/l1')).approvedByU, 'hr-one', 'approvedByU');
    eq((await db.collection('cmd_requests').get()).size, 1, 'request records');
  });

  await t('2 same request id retried: replay, still ONE audit row, deduction booked once', async () => {
    await seed();
    const first = await call('uid-hr', envFor(RID(2)));
    const again = await call('uid-hr', envFor(RID(2)));
    eq([again.ok, again.replay], [true, true], 'second call');
    eq(again.result, first.result, 'same stored result');
    eq((await auditRows()).length, 1, 'audit rows');
    eq((await emp()).loanBalance, 30000, 'balance');
  });

  await t('3 stale expectedVersion on a still-pending loan (edited meanwhile): CONFLICT, nothing changes', async () => {
    await seed();
    await db.doc('loans/l1').update({ calcInstallment: 5001, editedAt: 1790000500000 });
    const r = await call('uid-hr', envFor(RID(3)));
    eq([r.ok, r.outcome], [false, 'CONFLICT']);
    eq(await loanStatus(), 'pending'); eq((await emp()).loanBalance, 0);
    const a = await auditRows(); eq(a.map((x) => x.outcome), ['CONFLICT'], 'audit-only row');
  });

  await t('4 approver on their own loan: SELF_APPROVAL', async () => {
    await seed();
    const own = Object.assign({}, LOAN, { employeeId: 'e-hr' });
    const r = await call('uid-hr', envFor(RID(4), { input: { loanId: 'l-self', amount: 30000 } }, own));
    eq([r.ok, r.outcome], [false, 'SELF_APPROVAL']);
    eq(await loanStatus('l-self'), 'pending'); eq((await data('employees/e-hr')).loanBalance, 0);
  });

  await t('5 amount tampered above the limit: INVALID, nothing changes', async () => {
    await seed();
    const r = await call('uid-hr', envFor(RID(5), { input: { loanId: 'l1', amount: 500000 } }));
    eq([r.ok, r.outcome], [false, 'INVALID']);
    eq(await loanStatus(), 'pending'); eq((await emp()).loanBalance, 0);
  });

  await t('5b amount below the limit but not the requested figure: INVALID (moved)', async () => {
    await seed();
    const r = await call('uid-hr', envFor(RID('5b'), { input: { loanId: 'l1', amount: 29000 } }));
    eq([r.ok, r.outcome], [false, 'INVALID']);
    eq(await loanStatus(), 'pending');
  });

  await t('6d Operations Manager alone, and a disabled login, are refused', async () => {
    await seed();
    eq((await call('uid-opm', envFor(RID('6d')))).outcome, 'NOT_ALLOWED', 'Operations Manager alone');
    LOGINS['uid-hr'].disabled = true;
    try { eq((await call('uid-hr', envFor(RID('6e')))).outcome, 'NOT_ALLOWED', 'disabled login'); } finally { LOGINS['uid-hr'].disabled = false; }
    eq(await loanStatus(), 'pending');
  });

  await t('6 leaver: assignment ended = NOT_ALLOWED (the command never reads token claims)', async () => {
    await seed(() => db.doc('role_assignments/a-hr').update(END));
    const r = await call('uid-hr', envFor(RID(6)));
    eq([r.ok, r.outcome], [false, 'NOT_ALLOWED']);
    eq(await loanStatus(), 'pending');
    const noDoc = await call('uid-nobody', envFor(RID('6b')));
    eq(noDoc.outcome, 'NOT_ALLOWED', 'no live document at all');
    const worker = await call('uid-worker', envFor(RID('6c')));
    eq(worker.outcome, 'NOT_ALLOWED', 'a worker');
  });

  await t('7 REAL ROLLBACK: a fault between the business write and the audit write leaves loan pending, no deduction, no audit row, no request record', async () => {
    await seed();
    fault = 'injected crash before the audit write';
    let threw = null;
    try { await call('uid-hr', envFor(RID(7))); } catch (e) { threw = e; }
    fault = null;
    if (!threw || !/injected crash/.test(threw.message)) throw new Error('the fault did not surface: ' + (threw && threw.message));
    eq(await loanStatus(), 'pending'); eq((await emp()).loanBalance, 0);
    eq((await auditRows()).length, 0, 'audit rows'); eq((await db.collection('cmd_requests').get()).size, 0, 'request records');
    const retry = await call('uid-hr', envFor(RID(7)));
    eq([retry.ok, retry.replay], [true, false], 'the same request id then works');
    eq((await emp()).loanBalance, 30000);
  });

  await t('8 double click, NEW request id after success: ALREADY_DECIDED, deduction still once', async () => {
    await seed();
    await call('uid-hr', envFor(RID(8)));
    const r = await call('uid-hr', envFor('req-8-second-bbbb'));
    eq([r.ok, r.outcome], [false, 'ALREADY_DECIDED']);
    eq((await emp()).loanBalance, 30000); eq((await okRows()).length, 1, 'OK audit rows');
  });

  await t('9 unknown loan: NOT_FOUND', async () => {
    await seed();
    const r = await call('uid-hr', envFor(RID(9), { input: { loanId: 'nope', amount: 30000 } }));
    eq([r.ok, r.outcome], [false, 'NOT_FOUND']);
  });

  await t('10 same request id by a DIFFERENT user: CONFLICT, the first user\'s stored OK is intact', async () => {
    await seed();
    const first = await call('uid-hr', envFor(RID(10)));
    const r = await call('uid-owner', envFor(RID(10)));
    eq([r.ok, r.outcome], [false, 'CONFLICT']);
    eq((await data('cmd_requests/' + RID(10))).result, first.result, 'stored result');
    eq((await emp()).loanBalance, 30000);
  });

  await t('11 same request id, same user, different amount: ID_REUSED (no silent OK for the old request)', async () => {
    await seed();
    await call('uid-hr', envFor(RID(11)));
    const r = await call('uid-hr', envFor(RID(11), { input: { loanId: 'l1', amount: 29000 } }));
    eq([r.ok, r.outcome], [false, 'ID_REUSED']);
    eq((await data('cmd_requests/' + RID(11))).result.total, 30000, 'stored result untouched');
  });

  await t('12 a denied request, cause fixed, a NEW request id succeeds', async () => {
    await seed(() => db.doc('role_assignments/a-hr').update(END));
    const denied = await call('uid-hr', envFor(RID(12)));
    eq(denied.outcome, 'NOT_ALLOWED');
    await db.doc('role_assignments/a-hr').update(OPEN);
    const r = await call('uid-hr', envFor('req-12-fixed-cccc'));
    eq([r.ok, r.replay], [true, false]);
    eq((await emp()).loanBalance, 30000);
    eq((await db.collection('cmd_requests').get()).size, 1, 'the denied id stored nothing');
  });

  await t('13 approved, user disabled, retry refused (audit only, stored OK intact), user re-enabled, retry = stored OK as replay', async () => {
    await seed();
    const first = await call('uid-hr', envFor(RID(13)));
    await db.doc('role_assignments/a-hr').update(END);
    const blocked = await call('uid-hr', envFor(RID(13)));
    eq([blocked.ok, blocked.outcome], [false, 'NOT_ALLOWED']);
    eq((await data('cmd_requests/' + RID(13))).result, first.result, 'stored OK untouched while disabled');
    eq((await okRows()).length, 1, 'still one OK row'); eq((await auditRows()).length, 2, 'plus one audit-only refusal');
    await db.doc('role_assignments/a-hr').update(OPEN);
    const back = await call('uid-hr', envFor(RID(13)));
    eq([back.ok, back.replay], [true, true]); eq(back.result, first.result, 'same result');
    eq((await emp()).loanBalance, 30000, 'balance once');
  });

  await t('override: a not-eligible request needs an owner AND a reason', async () => {
    const ne = Object.assign({}, LOAN, { eligibility: { ok: false, reasons: [{ code: 'service', text: 'x' }] } });
    await seed(() => db.doc('loans/l1').set(ne));
    const r1 = await call('uid-hr', envFor(RID('o1'), { input: { loanId: 'l1', amount: 30000, override: 'Approved by me' } }, ne));
    eq(r1.outcome, 'NOT_ALLOWED', 'hr_approver cannot');
    const r2 = await call('uid-owner', envFor(RID('o2'), { input: { loanId: 'l1', amount: 30000, override: 'Approved by me' } }, ne));
    eq(r2.ok, true, 'owner with a reason');
    eq((await data('loans/l1')).override.reason, 'Approved by me', 'the override is stored on the loan');
  });

  // ── (a) truly concurrent
  await t('(a) two approvers at the same moment, different request ids: exactly ONE succeeds, deduction once, one OK audit row (x10 rounds)', async () => {
    const losers = {};
    for (let i = 0; i < 10; i++) {
      await seed();
      const [x, y] = await Promise.all([call('uid-hr', envFor('req-ca-' + i + '-hhhhhh')), call('uid-owner', envFor('req-cb-' + i + '-oooooo'))]);
      const oks = [x, y].filter((r) => r.ok);
      eq(oks.length, 1, 'round ' + i + ' successes (' + JSON.stringify([x.outcome, y.outcome]) + ')');
      const loser = [x, y].find((r) => !r.ok);
      losers[loser.outcome] = (losers[loser.outcome] || 0) + 1;
      if (['CONFLICT', 'ALREADY_DECIDED'].indexOf(loser.outcome) < 0) throw new Error('round ' + i + ' loser got ' + loser.outcome);
      eq((await emp()).loanBalance, 30000, 'round ' + i + ' balance');
      eq((await okRows()).length, 1, 'round ' + i + ' OK rows');
    }
    console.log('       loser outcomes over 10 rounds: ' + JSON.stringify(losers));
  });

  await t('(a) the SAME request id submitted twice at once: both answers OK, one real write, one replay, one audit row (x10 rounds)', async () => {
    for (let i = 0; i < 10; i++) {
      await seed();
      const rid = 'req-same-' + i + '-xxxxxx';
      const [x, y] = await Promise.all([call('uid-hr', envFor(rid)), call('uid-hr', envFor(rid))]);
      eq([x.ok, y.ok], [true, true], 'round ' + i + ' both OK');
      eq([x.replay, y.replay].sort(), [false, true], 'round ' + i + ' one write, one replay');
      eq((await emp()).loanBalance, 30000, 'round ' + i + ' balance once');
      eq((await auditRows()).length, 1, 'round ' + i + ' audit rows');
    }
  });

  // ── the portal's own rules, when esbuild is around
  let bundled = null;
  try {
    const paths = [process.env.EMU_DEPS, process.cwd()].filter(Boolean);
    const esbuild = require(require.resolve('esbuild', { paths }));
    const out = path.join(require('os').tmpdir(), 'cmd-loan-rules-' + process.pid + '.cjs');
    esbuild.buildSync({ entryPoints: [path.join(__dirname, '..', 'hrm-portal', 'src', 'logic', 'loans.ts')], bundle: true, platform: 'node', format: 'cjs', outfile: out, logLevel: 'silent' });
    bundled = require(out);
  } catch (e) { console.log('  SKIP portal-rules block: esbuild not resolvable (' + String(e.message).split('\n')[0] + ')'); }
  if (bundled) {
    rules = { judge: bundled.plnJudge, approvalPatch: bundled.plnApprovalPatch };
    const REAL = Object.assign({}, LOAN, { gradeAtApproval: 'P3' }); // basic 60000 is grade P3 in the engine's default table
    await t('portal rules: an amount over the real grade limit is refused with the engine\'s own text', async () => {
      await seed(() => db.doc('loans/l1').set(REAL));
      const r = await call('uid-owner', envFor(RID('r1'), { input: { loanId: 'l1', amount: 9000000 } }, REAL));
      eq([r.ok, r.outcome], [false, 'INVALID']); console.log('       engine said: ' + r.reason);
      eq(await loanStatus(), 'pending');
    });
    await t('portal rules: the real engine approves the request and writes the figures the portal writes', async () => {
      await seed(() => db.doc('loans/l1').set(REAL));
      const r = await call('uid-owner', envFor(RID('r2'), {}, REAL));
      if (!r.ok) throw new Error(r.outcome + ': ' + r.reason);
      const e = await emp(); eq([e.loanBalance, e.loanMonthlyDeduction], [30000, 5000], 'employee figures');
      const l = await data('loans/l1'); eq([l.status, l.approvedByU, l.gradeAtApproval, typeof l.policySnapshot], ['active', 'owner-one', 'P3', 'object'], 'loan fields');
    });
  }

  console.log('       command-level retries after contention: ' + retries.length + (retries.length ? ' (' + retries[0] + ')' : ''));
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('suite crashed:', e); process.exit(1); });
