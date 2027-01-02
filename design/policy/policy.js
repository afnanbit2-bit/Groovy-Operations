/* design/policy/policy.js: the permission table (master plan C2) for the rebuilt server checks.
   Plain CommonJS with JSDoc types, so the node test runner and the Netlify functions load it with require().
   ROLES ARE DATA: who holds which role is read from the live user document (resolveRoles), never from a typed email or
   username. This directory must hold no email address at all (tests/policy-roles.test.js fails if one appears).
   Not the company role table: that is js/roles-core.js (docs/claude/roles.md), whose codes travel in the token. This list stays
   separate because loan approval reads the LIVE user document. tests/roles-copies.test.js ties each name here to its codes there.

   Today only `loans` is real. Its approval rules copy what the app does now (firestore.hrm.rules loans, hrm-portal stores/loans.ts):
     - an owner or an HR approver may approve a PENDING loan;
     - an HR approver may not approve the loan of their own employee record (told by EMPLOYEE ID on their assignment), nor a request they edited themselves (editedBy is a username in old data);
     - a request whose stored eligibility says "not eligible" needs an owner AND a written override reason.
   Owners keep today's rights: no own-loan block for them (the rules never had one). */
'use strict';

/** @typedef {'owner'|'manager'|'hr_approver'|'store'|'qc'|'floor'|'worker'} Role */
/** @typedef {{status?: string, disabled?: boolean, role?: string, roles?: string[], employeeIds?: string[], username?: string, displayName?: string}} LiveUserDoc */
/** @typedef {{ok: true} | {ok: false, code: 'NOT_ALLOWED'|'SELF_APPROVAL', reason: string}} Verdict */

/** @type {readonly Role[]} */
const ROLES = Object.freeze(['owner', 'manager', 'hr_approver', 'store', 'qc', 'floor', 'worker']);

/** Highest first: resolveRole() returns the first of these a person holds. */
const ROLE_RANK = ROLES;

/** The only document that may name a person's roles: `status` must be 'active' and not disabled; `role` is one name,
    `roles` any extra ones (a manager who is also an HR approver). Unknown names are ignored (a typo grants nothing). */
const USER_DOC_ACTIVE = 'active';

/** Which policy name each code of the role assignment table (js/roles-core.js) means. Operations Manager (opm) is NOT here: it never
    implies loan approval. Labels and every other code mean nothing here. tests/roles-copies.test.js ties this to the table. */
const CODE_TO_ROLE = Object.freeze({ own: 'owner', mgr: 'manager', hra: 'hr_approver', str: 'store', qcm: 'qc', qcc: 'qc' });

/** The live user document, made from what netlify/lib/roles-server.js liveRolesOf reads from the assignment table on every call:
    {disabled, codes, employeeIds, username, displayName}. @returns {LiveUserDoc} */
function fromAssignments(live) {
  if (!live || typeof live !== 'object' || live.disabled !== false) return { status: 'disabled', roles: [] };
  const roles = [];
  for (const c of Array.isArray(live.codes) ? live.codes : []) if (Object.prototype.hasOwnProperty.call(CODE_TO_ROLE, c)) roles.push(CODE_TO_ROLE[c]);
  return { status: USER_DOC_ACTIVE, roles, employeeIds: Array.isArray(live.employeeIds) ? live.employeeIds.slice() : [], username: live.username || '', displayName: live.displayName || '' };
}

const policy = Object.freeze({
  loans: Object.freeze({
    owner: 'hrm', module: 'hrm',
    read: Object.freeze({ worker: 'own', hr_approver: 'all', owner: 'all' }),
    create: Object.freeze({ worker: 'own' }),
    write: 'command',
    fields: Object.freeze({ salary: Object.freeze(['owner']), approved: Object.freeze(['command']) }),
    approval: Object.freeze({
      by: Object.freeze(['hr_approver', 'owner']),
      not: 'self',
      notExempt: Object.freeze(['owner']),          // today the rules never stopped an owner approving their own loan
      ownerOnlyWhen: 'override',                    // a not-eligible request: owner + written reason (today's rule)
      second: null,                                 // today there is no second approver
      overrideReasonMax: 300
    }),
    audit: true
  })
});

/** All roles a live user document grants. A missing, inactive or disabled document grants none. @param {LiveUserDoc|null|undefined} userDoc @returns {Role[]} */
function resolveRoles(userDoc) {
  if (!userDoc || typeof userDoc !== 'object') return [];
  if (userDoc.status !== USER_DOC_ACTIVE || userDoc.disabled === true) return [];
  const names = [];
  if (typeof userDoc.role === 'string') names.push(userDoc.role);
  if (Array.isArray(userDoc.roles)) for (const r of userDoc.roles) if (typeof r === 'string') names.push(r);
  const out = [];
  for (const r of ROLE_RANK) if (names.indexOf(r) >= 0) out.push(r);
  return out;
}

/** The single highest role, or null. @param {LiveUserDoc|null|undefined} userDoc @returns {Role|null} */
function resolveRole(userDoc) {
  const r = resolveRoles(userDoc);
  return r.length ? r[0] : null;
}

const norm = (v) => String(v == null ? '' : v).trim().toLowerCase();

/** May this person approve loans at all (before looking at a particular loan)? @param {LiveUserDoc|null|undefined} actor */
function mayApproveLoans(actor) {
  const by = policy.loans.approval.by;
  return resolveRoles(actor).some((r) => by.indexOf(r) >= 0);
}

/** Pure decision for one loan. `employee` = the borrower's employee record (its `_id`, or loan.employeeId, is how "self" is told);
    `opts.override` = the written override reason the approver supplied ('' / absent = none).
    @param {LiveUserDoc|null|undefined} actor the LIVE user document, never token claims
    @param {{status?: string, editedBy?: string, eligibility?: {ok?: boolean}}} loan
    @param {{_id?: string}|null|undefined} employee the borrower's employee record (its id is how "self" is told)
    @param {{override?: string}} [opts]
    @returns {Verdict} */
function canApprove(actor, loan, employee, opts) {
  const a = policy.loans.approval;
  const roles = resolveRoles(actor);
  if (!roles.some((r) => a.by.indexOf(r) >= 0)) return { ok: false, code: 'NOT_ALLOWED', reason: 'This account is not an approver.' };
  const exempt = roles.some((r) => a.notExempt.indexOf(r) >= 0);
  const me = norm(actor && actor.username);
  if (!exempt) {
    const borrower = String((employee && employee._id) || (loan && loan.employeeId) || '');
    const mine = Array.isArray(actor && actor.employeeIds) ? actor.employeeIds : [];
    if (borrower && mine.indexOf(borrower) >= 0) return { ok: false, code: 'SELF_APPROVAL', reason: 'An approver cannot approve their own loan.' };
    if (me && loan && norm(loan.editedBy) === me) return { ok: false, code: 'SELF_APPROVAL', reason: 'You changed this request, so another approver must approve it.' };
  }
  const notEligible = !!(loan && loan.eligibility && loan.eligibility.ok === false);
  const wantsOverride = !!(opts && opts.override);
  if ((notEligible || wantsOverride) && roles.indexOf('owner') < 0) return { ok: false, code: 'NOT_ALLOWED', reason: 'Approving a request that is not eligible, or with an override, is for an owner.' };
  return { ok: true };
}

module.exports = { ROLES, CODE_TO_ROLE, fromAssignments, policy, resolveRoles, resolveRole, mayApproveLoans, canApprove };
