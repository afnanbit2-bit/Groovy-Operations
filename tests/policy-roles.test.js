/* design/policy/policy.js: role resolution from a live user document and the loan approval rules (master plan C2, today's rights).
   Pure, zero dependencies. All people are invented. Also a guard: no email address may appear anywhere inside design/policy/. */
'use strict';
const fs = require('fs');
const path = require('path');
const { suite } = require('./harness');
const P = require('../design/policy/policy.js');

const ACTIVE = (extra) => Object.assign({ status: 'active', username: 'user-x', displayName: 'User X', employeeIds: [] }, extra);

module.exports = function () {
  const s = suite('policy-roles');

  // ── role resolution is data
  s.eq('an active owner resolves to owner', P.resolveRole(ACTIVE({ role: 'owner' })), 'owner');
  s.ok('a manager who also carries hr_approver holds both', JSON.stringify(P.resolveRoles(ACTIVE({ role: 'manager', roles: ['hr_approver'] }))) === '["manager","hr_approver"]');
  s.eq('the highest role wins in resolveRole', P.resolveRole(ACTIVE({ role: 'worker', roles: ['hr_approver'] })), 'hr_approver');
  s.eq('a disabled status grants nothing', P.resolveRole(ACTIVE({ role: 'owner', status: 'disabled' })), null);
  s.eq('disabled:true grants nothing', P.resolveRole(ACTIVE({ role: 'owner', disabled: true })), null);
  s.eq('a missing document grants nothing', P.resolveRole(null), null);
  s.eq('an unknown role name grants nothing (a typo is not a promotion)', P.resolveRole(ACTIVE({ role: 'Owner ' })), null);
  s.ok('roles must be an array of strings; junk is ignored', P.resolveRoles(ACTIVE({ roles: 'owner' })).length === 0 && P.resolveRoles(ACTIVE({ roles: [1, {}, 'qc'] })).join() === 'qc');
  s.ok('the roles list is the master plan list', P.ROLES.join() === 'owner,manager,hr_approver,store,qc,floor,worker');
  s.ok('the table is frozen', Object.isFrozen(P.policy) && Object.isFrozen(P.policy.loans) && Object.isFrozen(P.policy.loans.approval));

  // ── who may approve loans at all
  s.ok('owner may', P.mayApproveLoans(ACTIVE({ role: 'owner' })));
  s.ok('hr_approver may', P.mayApproveLoans(ACTIVE({ role: 'manager', roles: ['hr_approver'] })));
  s.ok('a plain manager may not', !P.mayApproveLoans(ACTIVE({ role: 'manager' })));
  s.ok('a worker may not', !P.mayApproveLoans(ACTIVE({ role: 'worker' })));
  s.ok('a leaver (disabled live doc) may not, whatever the token said', !P.mayApproveLoans(ACTIVE({ role: 'owner', status: 'disabled' })));

  // ── canApprove, today's rules
  const loan = { status: 'pending', eligibility: { ok: true } };
  const emp = { _id: 'e-other' };
  const hr = ACTIVE({ username: 'hr-one', employeeIds: ['e-hr'], role: 'manager', roles: ['hr_approver'] });
  const owner = ACTIVE({ username: 'owner-one', employeeIds: ['e-own'], role: 'owner' });
  s.ok('hr_approver approves an eligible pending loan', P.canApprove(hr, loan, emp).ok);
  s.ok('owner approves it too', P.canApprove(owner, loan, emp).ok);
  s.eq('hr_approver refused on their own loan', P.canApprove(hr, loan, { _id: 'e-hr' }).code, 'SELF_APPROVAL');
  s.ok('an owner keeps today\'s right (no own-loan block for owners)', P.canApprove(owner, loan, { _id: 'e-own' }).ok);
  s.ok('the own-loan block ignores usernames: a borrower record that only shares the username is not "self"', P.canApprove(hr, loan, { _id: 'e-other', username: 'hr-one' }).ok);
  s.eq('the own-loan block falls back to loan.employeeId', P.canApprove(hr, Object.assign({ employeeId: 'e-hr' }, loan), null).code, 'SELF_APPROVAL');
  s.eq('hr_approver refused on a request they edited themselves', P.canApprove(hr, Object.assign({ editedBy: 'hr-one' }, loan), emp).code, 'SELF_APPROVAL');
  s.ok('another approver may approve a request someone else edited', P.canApprove(hr, Object.assign({ editedBy: 'owner-one' }, loan), emp).ok);
  const notElig = { status: 'pending', eligibility: { ok: false } };
  s.eq('hr_approver cannot approve a not-eligible request', P.canApprove(hr, notElig, emp, { override: 'reason' }).code, 'NOT_ALLOWED');
  s.ok('owner can, with an override', P.canApprove(owner, notElig, emp, { override: 'reason' }).ok);
  s.eq('hr_approver cannot pass an override on an eligible loan either', P.canApprove(hr, loan, emp, { override: 'x' }).code, 'NOT_ALLOWED');
  s.eq('a worker is refused', P.canApprove(ACTIVE({ role: 'worker' }), loan, emp).code, 'NOT_ALLOWED');
  s.eq('a disabled owner is refused', P.canApprove(ACTIVE({ role: 'owner', status: 'disabled' }), loan, emp).code, 'NOT_ALLOWED');
  s.eq('no document is refused', P.canApprove(null, loan, emp).code, 'NOT_ALLOWED');

  // ── from the assignment table (codes of js/roles-core.js)
  const live = (codes, extra) => P.fromAssignments(Object.assign({ disabled: false, codes, employeeIds: ['e-hr'], username: 'x', displayName: 'X' }, extra));
  s.ok('own is owner, hra is hr_approver, mgr manager, str store, qcm and qcc qc', P.resolveRoles(live(['own', 'hra', 'mgr', 'str', 'qcm', 'qcc'])).join() === 'owner,manager,hr_approver,store,qc');
  s.ok('HR Approver may approve loans', P.mayApproveLoans(live(['hra'])));
  s.ok('Owner may approve loans', P.mayApproveLoans(live(['own'])));
  s.ok('Operations Manager alone may not', !P.mayApproveLoans(live(['opm'])));
  s.ok('Manager (legacy), Store Manager, QC and every other code alone may not', ['mgr', 'str', 'qcm', 'qcc', 'ppr', 'pck', 'acl', 'bnd'].every((c) => !P.mayApproveLoans(live([c]))));
  s.ok('a disabled login holds nothing', !P.mayApproveLoans(P.fromAssignments({ disabled: true, codes: ['own'], employeeIds: [], username: '', displayName: '' })));
  s.ok('nothing or junk holds nothing', !P.mayApproveLoans(P.fromAssignments(null)) && !P.mayApproveLoans(P.fromAssignments({ codes: ['own'] })));
  s.eq('own-loan block by employee id on the assignment', P.canApprove(live(['hra']), loan, { _id: 'e-hr' }).code, 'SELF_APPROVAL');
  s.ok('the same HR Approver may approve somebody else\'s loan', P.canApprove(live(['hra']), loan, { _id: 'e-2' }).ok);

  // ── the table copies today's loan shape
  const L = P.policy.loans;
  s.ok('loans: write is a command, audit on, approval by hr_approver or owner, not self', L.write === 'command' && L.audit === true && L.approval.by.join() === 'hr_approver,owner' && L.approval.not === 'self');

  // ── guard: no email address inside design/policy/
  const dir = path.join(__dirname, '..', 'design', 'policy');
  const hits = [];
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
    const f = path.join(d, e.name);
    if (e.isDirectory()) return walk(f);
    const m = fs.readFileSync(f, 'utf8').match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/g);
    if (m) hits.push(path.relative(dir, f) + ': ' + m.join(', '));
  });
  walk(dir);
  s.ok('no email address appears anywhere in design/policy/', hits.length === 0, hits.join(' | '));
  return s;
};
