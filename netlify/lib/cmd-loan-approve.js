/* netlify/lib/cmd-loan-approve.js: the `loan.approve` command (master plan C3, simulation D1). It does what the portal's approval does today
   (hrm-portal/src/stores/loans.ts approveOne, a PENDING loan): the loan becomes `active` with the approval fields, and the person's
   employee record gets loanBalance += total and loanMonthlyDeduction = installment, all in ONE transaction together with the audit row.
   The judgement and the approval patch are the portal's own pure functions (plnJudge, plnApprovalPatch in hrm-portal/src/logic/loans.ts),
   passed in as `rules`, so the server and the screen cannot disagree about figures, limits or eligibility.
   NOT done here (the client does them best-effort after the write): the bell notices and the activity-log row. The audit row replaces the log.
   Input: { loanId, amount, override? }.  amount = the principal the approver saw; it is judged exactly as the screen judges `principal`.
   expectedVersion = loanVersion(loan) of the loan the approver was looking at. */
'use strict';
const { CmdRefusal } = require('./cmd-core.js');
const { mayApproveLoans, canApprove, policy, fromAssignments } = require('../../design/policy/policy.js');
const roles = require('./roles-server.js');

const COMMAND = 'loan.approve';
const KARACHI_MS = 5 * 3600000;

/** A version token anyone holding the loan document can compute (the loan has no version field, and none is added to old data). */
function loanVersion(loan) {
  const l = loan || {};
  return [l.status, l.principal, l.calcMonths, l.calcInstallment, l.totalAmount, l.editedAt || 0, l.requestedAt || 0].map((v) => String(v === undefined || v === null ? '' : v)).join('|');
}

/** Same test as ppolIsLegacy: none of the calculated fields holds a value. */
const LEGACY_FIELDS = ['calcInstallment', 'calcMonths', 'gradeAtApproval'];
const isLegacy = (l) => !LEGACY_FIELDS.some((f) => l[f] !== undefined && l[f] !== null && l[f] !== '');

function validateInput(input) {
  if (typeof input.loanId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(input.loanId)) return 'loanId is not a valid id.';
  if (!Number.isSafeInteger(input.amount) || input.amount < 1) return 'amount must be a whole number of rupees, 1 or more.';
  if (input.override !== undefined && (typeof input.override !== 'string' || input.override.length > policy.loans.approval.overrideReasonMax)) return 'override must be text of at most ' + policy.loans.approval.overrideReasonMax + ' characters.';
  return null;
}

/** The live user document this command decides by: what the login holds RIGHT NOW in the assignment records, read on every call, never the token.
    The one place that turns a uid into the user the command's authorize() and canApprove() take (the function and the role dashboard both ask it). */
async function liveApprover(admin, uid, now) {
  return fromAssignments(await roles.liveRolesOf(admin, admin.firestore(), uid, now));
}

/** @param {{judge: Function, approvalPatch: Function}} rules the portal's plnJudge / plnApprovalPatch */
function loanApproveCommand(rules) {
  return {
    name: COMMAND,
    authorize: (user) => (mayApproveLoans(user) ? null : { code: 'NOT_ALLOWED', reason: 'This account may not approve loans.' }),
    validateInput,
    async execute(tx, ctx) {
      const { db: hdb, input, user } = ctx; // hdb: the HRM database handle (hrmFirestore), the name tests/hrm-db-netlify.test.js scans for
      const loanRef = hdb.collection('loans').doc(input.loanId);
      const loanSnap = await tx.get(loanRef);
      if (!loanSnap.exists) throw new CmdRefusal('NOT_FOUND', 'This loan does not exist.');
      const loan = Object.assign({}, loanSnap.data(), { _id: loanRef.id });
      // Decided already beats a stale version: a double click after success is ALREADY_DECIDED, an edited pending request is CONFLICT.
      if (loan.status !== 'pending') throw new CmdRefusal('ALREADY_DECIDED', 'This loan is ' + (loan.status || 'no longer pending') + ', not pending.');
      if (loanVersion(loan) !== ctx.expectedVersion) throw new CmdRefusal('CONFLICT', 'The loan changed since it was shown. Reload and look again.');
      if (isLegacy(loan) || typeof loan.principal !== 'number' || typeof loan.calcMonths !== 'number') throw new CmdRefusal('INVALID', 'This request has no calculated figures, so it cannot be approved.');

      const empRef = hdb.collection('employees').doc(String(loan.employeeId || '_none'));
      const empSnap = await tx.get(empRef);
      const polSnap = await tx.get(hdb.collection('hrm_policies').doc('main'));
      const othersSnap = await tx.get(hdb.collection('loans').where('employeeId', '==', empRef.id));
      if (!empSnap.exists) throw new CmdRefusal('INVALID', 'This employee no longer exists.');
      const emp = Object.assign({}, empSnap.data(), { _id: empRef.id });
      if (emp.status === 'inactive') throw new CmdRefusal('INVALID', 'This person is not an active employee.');

      const verdict = canApprove(user, loan, emp, { override: input.override });
      if (!verdict.ok) throw new CmdRefusal(verdict.code, verdict.reason);

      const actor = { u: String(user.username || ''), name: String(user.displayName || user.username || '') };
      const today = new Date(ctx.now + KARACHI_MS).toISOString().slice(0, 10);
      const others = othersSnap.docs.filter((d) => d.id !== loanRef.id).map((d) => Object.assign({}, d.data(), { _id: d.id }));
      const decision = rules.judge({
        emp, loans: others, policy: polSnap.exists ? polSnap.data() : null,
        principal: input.amount, months: loan.calcMonths, today, selfId: loanRef.id, direct: false,
        expect: { installment: loan.calcInstallment, total: loan.totalAmount, months: loan.calcMonths, grade: loan.gradeAtApproval },
        override: input.override ? { reason: input.override } : null, actor, provisional: false
      });
      if (!decision.ok) throw new CmdRefusal('INVALID', decision.message || 'The figures were refused.');

      const { approval, empPatch } = rules.approvalPatch(decision, emp, today, actor, ctx.now);
      tx.update(loanRef, approval);
      tx.update(empRef, empPatch);
      return {
        result: { loanId: loanRef.id, status: 'active', principal: decision.plan.principal, total: decision.plan.total, installment: decision.plan.installment, months: decision.plan.months },
        before: { loanStatus: 'pending', loanBalance: Number(emp.loanBalance) || 0, loanMonthlyDeduction: Number(emp.loanMonthlyDeduction) || 0 },
        after: { loanStatus: 'active', loanBalance: empPatch.loanBalance, loanMonthlyDeduction: empPatch.loanMonthlyDeduction }
      };
    }
  };
}

module.exports = { loanApproveCommand, liveApprover, loanVersion, validateInput, COMMAND };
