// ── Role dashboard: who sees what (Dec 2026) ─────────────────────────────
// Pure rules for netlify/functions/dash-summary.js: no Firebase, no I/O, so node tests cover every case.
// Scope = f(role codes of the VERIFIED token, designation tier, department, reportsTo branch). Never decided by a name typed here
// and never by anything the request says. Every doubt falls to the SMALLER scope ("self").
// Roles, not names: the codes come from the roles build (js/roles-core.js), read from the token by the function (netlify/lib/role-access.js
// tokenCodes: no act-as, no look-only login, no outside address, no label). The one list of addresses left is the repo's owner list (OWNER_EMAILS).
// Docs: docs/claude/dashboard-scope.md.
'use strict';
const ROL = require('../../js/roles-core.js');
const { OWNER_EMAILS } = require('./signup-core.js');   // the repo's one owner list; "on the old list OR holds the role", as every step 3 check

// THE ONE TABLE: which role codes open what. Names confirmed against the role table in js/roles-core.js
// (own Owner, opm Operations Manager, hra HR Approver, ppr Payroll Preparer, pck Payroll Checker, pcl Payroll Clearer).
//   all      everything: every person, the money blocks, the owner's preview
//   ops      all operations (every department but Management) and, with `loans`, the loans block
//   payroll  the payroll block
//   loans    the loans block (advances, loans, loan requests)
// The money rows are independent of the scope: a caller who holds one of their codes gets the block on top of whatever template the tier gives them
// (shape() adds it through caps, and the function counts it company-wide). Anyone else: department or branch scope from the designation tier
// (TIER_PHRASES) and the reportsTo chain, no money blocks.
const ROLE_ROWS = {
  all: ['own'],
  ops: ['opm'],
  payroll: ['own', 'ppr', 'pck', 'pcl'],
  loans: ['own', 'opm', 'hra']
};
// Row -> yes or no for a list of role codes (the token's). A label, a made-up code or anything that is not a list answers no.
const rowHas = (codes, row) => ROL.rolHas(codes, ...(ROLE_ROWS[row] || []));
// The label of a role, for text a person reads (approver lines). From the role table, never typed here.
const roleLabel = (code) => { const r = ROL.rolByCode(code); return r ? r.label : ''; };

const lc = (v) => String(v == null ? '' : v).trim().toLowerCase();
const isOwnerEmail = (email) => OWNER_EMAILS.indexOf(lc(email)) >= 0;

// ── designation text -> tier ─────────────────────────────────────────────
// The approved ladder (17 Dec 2026). Tier keys: cofounder, om, head, lead, senior, staff, helper.
// Phrases are matched on whole words, first hit in this order wins. The HRM titles come from hrm/hierarchy/people-table.md.
// Unknown text, and any generic "manager" not listed here, is STAFF (smallest scope).
const TIER_PHRASES = [
  ['cofounder', ['co founder', 'cofounder', 'co-founder']],
  ['om', ['operations manager', 'operation manager', 'ecom manager', 'ecommerce manager', 'e commerce manager']],
  ['head', ['department manager', 'dept manager', 'department head', 'dept head', 'stitching manager', 'printing manager',
    'qc manager', 'quality manager', 'quality check manager', 'store manager']],
  ['lead', ['team lead', 'team leader', 'cutting incharge', 'cutting in charge', 'incharge', 'in charge',
    'fulfillment manager', 'fulfilment manager', 'fulfillment lead', 'fulfilment lead']],
  ['senior', ['senior staff', 'master cutting', 'cutting master', 'master']],
  ['helper', ['helper', 'trainee', 'loader', 'office boy', 'apprentice', 'intern']]
];
const TIERS = ['cofounder', 'om', 'head', 'lead', 'senior', 'staff', 'helper'];

function normText(s) {
  return ' ' + String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
}
function tierFromDesignation(text) {
  const t = normText(text);
  if (t.trim() === '') return 'staff';
  for (const [tier, phrases] of TIER_PHRASES) {
    for (const p of phrases) if (t.indexOf(normText(p)) >= 0) return tier;
  }
  return 'staff';
}

// ── reportsTo branch ─────────────────────────────────────────────────────
// employees: {id: {department, reportsTo, username, status?, active?, ...}}. A faithful port of the HRM portal's rules
// (hrm-portal/src/logic/orgchart.ts resolveParents + hierarchy.ts descendantsOf, commit b4b895f; tests/dash-scope-parity.test.js holds a
// copy and compares the two on shared fixtures):
//  - active people only (status 'inactive' or active:false drops a person, a blank status is active);
//  - a reportsTo is an employee id (exact), else a username, compared case-insensitively. On a clash an employee id always wins; two non-id
//    aliases that clash go to the lowest person id, so the list order never decides. (Employee docs carry no separate empId: ids are doc ids.)
//  - a missing parent or a self-parent is dropped; per loop exactly ONE link is dropped, the loop member with the lowest id; people below
//    a loop are never cut;
//  - depth: the top of a chain is level 1; anyone deeper than MAX_DEPTH (8) has their link dropped and is left off the tree; a person sees
//    at most MAX_DEPTH levels counted from the top, so a viewer's branch never reaches level 9.
// ONE intentional difference (documented in the parity test): decideScope will not use the branch of a caller whose own chain is broken
// (see branchInfo), it falls to their department/self. The portal has no such caller concept: it just draws what is left.
const MAX_DEPTH = 8;

function linkIndex(employees) {
  const byId = new Map();
  if (employees && typeof employees === 'object') {
    for (const id of Object.keys(employees)) {
      const e = employees[id];
      if (!id || !e || typeof e !== 'object' || Array.isArray(e)) continue;
      if (lc(e.status) === 'inactive' || e.active === false) continue;
      byId.set(id, e);
    }
  }
  const alias = new Map();
  for (const id of byId.keys()) alias.set(id, id);
  for (const id of Array.from(byId.keys()).sort()) {
    const u = lc(byId.get(id).username);
    if (u && !alias.has(u)) alias.set(u, id);
  }
  const resolve = (r) => (typeof r === 'string' && r ? (alias.has(r) ? alias.get(r) : alias.get(r.toLowerCase())) : undefined);
  const raw = new Map();   // parent links before any loop or depth cut
  for (const [id, e] of byId) {
    const par = resolve(e.reportsTo);
    if (par && par !== id) raw.set(id, par);
  }
  const parentOf = new Map(raw);
  // Loops: each person has one parent, so every loop is found once. Drop the link of its lowest-id member.
  const state = new Map();   // 1 = on the current walk, 2 = finished
  const looped = [];
  for (const start of byId.keys()) {
    if (state.has(start)) continue;
    const walk = [];
    let cur = start;
    while (cur !== undefined && !state.has(cur)) { state.set(cur, 1); walk.push(cur); cur = parentOf.get(cur); }
    if (cur !== undefined && state.get(cur) === 1) {
      const loop = walk.slice(walk.indexOf(cur));
      looped.push(loop.reduce((m, id) => (id < m ? id : m)));
    }
    for (const id of walk) state.set(id, 2);
  }
  for (const id of looped) parentOf.delete(id);
  // Depth: top of a chain is level 1; deeper than MAX_DEPTH is not followed.
  const depthOf = (id) => { let d = 1; for (let c = parentOf.get(id); c !== undefined; c = parentOf.get(c)) d++; return d; };
  const tooDeep = new Set();
  for (const id of Array.from(parentOf.keys())) if (depthOf(id) > MAX_DEPTH) tooDeep.add(id);
  for (const id of tooDeep) parentOf.delete(id);
  return { byId, parentOf, raw, tooDeep, resolve };
}

// The person plus everyone below them (at most MAX_DEPTH levels from the top). [] when empId is unknown. Order: breadth first, the person first.
function branchInfo(empId, employees) {
  const ix = linkIndex(employees);
  const root = ix.resolve(empId);
  if (!root) return { ids: [], chain: 'unknown' };
  const kids = new Map();
  for (const [c, p] of ix.parentOf) { if (!kids.has(p)) kids.set(p, []); kids.get(p).push(c); }
  const seen = new Set([root]);
  const ids = [root];
  let level = [root];
  for (let depth = 1; depth < MAX_DEPTH && level.length; depth++) {
    const next = [];
    for (const p of level) for (const c of (kids.get(p) || [])) {
      if (seen.has(c)) continue;
      seen.add(c); ids.push(c); next.push(c);
    }
    level = next;
  }
  // The caller's own chain: walking UP over the raw links must end at a top person without meeting a loop, and the caller must not be too deep.
  let chain = ix.tooDeep.has(root) ? 'too-deep' : 'ok';
  const up = new Set([root]);
  for (let c = ix.raw.get(root); c !== undefined; c = ix.raw.get(c)) {
    if (up.has(c)) { chain = 'loop'; break; }
    up.add(c);
  }
  return { ids, chain };
}
const branchOf = (empId, employees) => branchInfo(empId, employees).ids;

// ── scope ────────────────────────────────────────────────────────────────
const SELF = (empId, why, money) => ({
  kind: 'self', departments: [], excludeDepartments: [], empIds: empId ? [String(empId)] : [],
  canSeePayroll: !!(money && money.pay), canSeeLoans: !!(money && money.loans), template: 'self', tier: 'staff', basis: why || 'self'
});
const deptKey = (d) => lc(d).replace(/\s+/g, ' ');
const MANAGEMENT_DEPT = 'management';

// {codes, moneyCodes, ownerList, tier, department, empId, employees}: `codes` are the caller's role codes from the verified token (already without act-as,
// the look-only login, an outside address and labels); `ownerList` is true only for a verified address on the owner list who is not acting.
// `moneyCodes` (optional) are the codes that may open the money blocks: the function passes the token's codes that the live assignment records
// confirm (a role that just ended, or records that cannot be read, leave them out). Absent = the token's codes. The owner list needs no record.
// The tier comes from the employee record. An Operations Manager or Co-founder TITLE without the role lowers the person to a department head,
// never raises them. The money blocks are decided by the roles alone (ROLE_ROWS), whatever the template: every scope can carry them (shape() adds
// them through the caps). No codes and not on the owner list: the scope the tier gives and no money block (fail closed).
function decideScope(input) {
  const i = input && typeof input === 'object' ? input : {};
  const empId = typeof i.empId === 'string' && i.empId ? i.empId : '';
  const codes = Array.isArray(i.codes) ? i.codes : [];
  const listed = i.ownerList === true;
  const money = Array.isArray(i.moneyCodes) ? i.moneyCodes : codes;
  const canSeePayroll = listed || rowHas(money, 'payroll');
  const canSeeLoans = listed || rowHas(money, 'loans');
  try {
    if (listed || rowHas(codes, 'all')) {
      return { kind: 'all', departments: [], excludeDepartments: [], empIds: [], canSeePayroll, canSeeLoans, template: 'owner', tier: 'cofounder', basis: 'owner' };
    }
    if (!empId || !TIERS.includes(i.tier)) return SELF(empId, 'no-record', { pay: canSeePayroll, loans: canSeeLoans });
    let tier = i.tier;
    if (tier === 'cofounder') tier = 'head';
    if (rowHas(codes, 'ops')) tier = 'om';
    else if (tier === 'om') tier = 'head';
    const department = deptKey(i.department);
    if (tier === 'om') {
      return { kind: 'ops', departments: [], excludeDepartments: [MANAGEMENT_DEPT], empIds: [empId], canSeePayroll, canSeeLoans, template: 'ops', tier: 'om', basis: 'ops' };
    }
    if (tier === 'head' || tier === 'lead') {
      const template = tier === 'head' ? 'head' : 'lead';
      const info = branchInfo(empId, i.employees);
      // Fail closed: a caller whose own chain is broken (in or below a reportsTo loop, or deeper than MAX_DEPTH) gets no branch, only the department/self below.
      const branch = info.chain === 'ok' ? info.ids : [];
      if (branch.length > 1) {   // someone reports to them: the branch, nothing wider
        return { kind: 'dept', departments: [], excludeDepartments: [], empIds: branch, canSeePayroll, canSeeLoans, template, tier, basis: 'branch' };
      }
      if (!department) return SELF(empId, 'no-department', { pay: canSeePayroll, loans: canSeeLoans });
      return { kind: 'dept', departments: [department], excludeDepartments: [], empIds: [empId], canSeePayroll, canSeeLoans, template, tier, basis: 'department' };
    }
    const s = SELF(empId, 'self', { pay: canSeePayroll, loans: canSeeLoans });
    s.template = tier === 'helper' ? 'helper' : 'staff';
    s.tier = tier;
    return s;
  } catch (_) {
    return SELF(empId, 'error');   // fail closed: nothing, money blocks included
  }
}

// Is this employee inside the scope? (employee: {id, department}). Self-scope sees only itself.
function inScope(scope, emp) {
  if (!scope || !emp || typeof emp !== 'object') return false;
  const id = String(emp.id == null ? '' : emp.id);
  const dept = deptKey(emp.department);
  if (scope.kind === 'all') return true;
  if (scope.kind === 'ops') return dept !== MANAGEMENT_DEPT || scope.empIds.includes(id);
  if (scope.kind === 'dept') return scope.empIds.includes(id) || (!!dept && scope.departments.includes(dept));
  return scope.empIds.includes(id);
}

// ── allow-lists: only these keys can ever be returned ─────────────────────
// A spec is `true` (a primitive or null), an object {key: spec}, or [spec] (an array of that shape). Everything else is dropped.
const P = true;
const SCOPE = { kind: P, template: P, department: P, tier: P, lookOnly: P };
const ME = { id: P, name: P, department: P, designation: P };
const ANN = [{ id: P, title: P, body: P, important: P, pinned: P, createdAt: P, expiresOn: P }];
const PERSON = { id: P, name: P, department: P, designation: P, state: P, firstIn: P, lastPunch: P, late: P };
const COUNT = { count: P, truncated: P, unavailable: P };
const UNAVAIL = { unavailable: P, why: P };
const TEAM_ATT = { unavailable: P, day: P, total: P, in: P, out: P, notIn: P, late: P, lateUnavailable: P, people: [PERSON] };
const MY_ATT = { unavailable: P, day: P, mine: { state: P, firstIn: P, lastPunch: P } };
const TEAM_REQ = { unavailable: P, attendance: COUNT, shift: COUNT, leave: COUNT };
const MY_REQ = { unavailable: P, attendance: COUNT, shift: COUNT, leave: COUNT };
const HOLDS = { unavailable: P, count: P, latest: [{ order: P, reason: P, expectedDate: P }] };
const PO_STAGES = { unavailable: P, why: P, cutting: P, embellishments: P, embellishmentQc: P, bundling: P, stitching: P, washing: P, finalQc: P };
const COURIER = { unavailable: P, why: P, date: P, dispatched: P, returnRatePct: P, missedDate: P, missed: P };
const TILES = { orderHolds: HOLDS, ordersLate: UNAVAIL, poStages: PO_STAGES, qc: UNAVAIL, courier: COURIER };
const HIRING = { unavailable: P, open: P, openings: [{ id: P, title: P, dept: P, vacancies: P }] };
// loans = pending `loans` documents; loanRequests = workers' own `loan_requests` (already without any a pending loan stands for): two counts, never added.
const LOANS = { unavailable: P, advances: COUNT, loans: COUNT, loanRequests: COUNT };
const PAYROLL = UNAVAIL;
// `ext`: the extra cards of the screen (docs/claude/dashboard-scope.md, "Phase 2b"). EXT_SPEC says what each key looks like; EXT_KEYS says which
// keys a template may carry at all. A key '*' in a spec is a map with any (short) text keys and plain values. A department decides one more key.
const REQ_ITEM = { id: P, type: P, who: P, dept: P, text: P, when: P, approver: P };
// `approve` (loan rows only): what the command `loan.approve` needs. It passes ONLY for a caller who may see loans AND is not previewing, acting as
// someone or the look-only login (caps.canApproveLoans); every other caller gets REQ_ITEM, so the key is dropped (fail closed).
const REQ_ITEM_APPROVE = Object.assign({}, REQ_ITEM, { approve: { loanId: P, amount: P, version: P } });
const EXT_SPEC = {
  attendance14: [{ d: P, in: P, exp: P }],
  late14: [{ d: P, total: P, split: { '*': P } }],
  stock: [{ n: P, left: P, of: P, u: P, tone: P }],
  requestItems: [REQ_ITEM],
  unavailable: { '*': P }
};
const EXT_KEYS = {
  owner: ['attendance14', 'late14', 'requestItems', 'unavailable'],
  ops: ['attendance14', 'late14', 'requestItems', 'unavailable'],
  head: ['requestItems', 'unavailable'],
  lead: ['requestItems', 'unavailable'],
  staff: ['requestItems'],
  helper: ['requestItems'],
  self: ['requestItems']
};
const STORE_DEPT = /(^|\W)store(\W|$)/;   // the same test the screen's viewFor uses for the Store view
// The ext keys one caller may carry. Stock alerts: Store heads and leads (the Store view draws them) and nobody else below the wide templates.
function extKeys(template, department) {
  const base = (EXT_KEYS[template] || EXT_KEYS.self).slice();
  if ((template === 'head' || template === 'lead') && STORE_DEPT.test(lc(department))) base.push('stock');
  return base;
}
const SELF_SHAPE = { scope: SCOPE, generatedAt: P, me: ME, attendance: MY_ATT, requests: MY_REQ, announcements: ANN };
const TEAM_SHAPE = { scope: SCOPE, generatedAt: P, me: ME, attendance: TEAM_ATT, requests: TEAM_REQ, announcements: ANN };
const WIDE_SHAPE = Object.assign({}, TEAM_SHAPE, { hiring: HIRING, tiles: TILES });
const MONEY_SHAPE = { loans: LOANS, payroll: PAYROLL };   // added to ANY template by its cap (below), never by the template

const ALLOW = {
  owner: WIDE_SHAPE,
  ops: WIDE_SHAPE,
  head: TEAM_SHAPE,
  lead: TEAM_SHAPE,
  staff: SELF_SHAPE,
  helper: SELF_SHAPE,
  self: SELF_SHAPE
};
const GATED = { payroll: 'canSeePayroll', loans: 'canSeeLoans' };

function pick(spec, v) {
  if (spec === true) return v !== null && typeof v === 'object' ? undefined : v;
  if (Array.isArray(spec)) return Array.isArray(v) ? v.map((x) => pick(spec[0], x)).filter((x) => x !== undefined) : undefined;
  if (spec && typeof spec === 'object') {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
    if (Object.prototype.hasOwnProperty.call(spec, '*')) {   // a map: up to 12 short keys, plain values only
      const m = {};
      Object.keys(v).slice(0, 12).forEach((k) => { const x = pick(spec['*'], v[k]); if (x !== undefined && k.length <= 60) m[k] = x; });
      return m;
    }
    const out = {};
    for (const k of Object.keys(spec)) {
      if (!Object.prototype.hasOwnProperty.call(v, k)) continue;
      const x = pick(spec[k], v[k]);
      if (x !== undefined) out[k] = x;
    }
    return out;
  }
  return undefined;
}

// shape(template, raw, caps): the response, built key by key from the template's allow-list. An unknown template is the self shape.
// payroll and loans are granted by role, not by template: each is added to ANY template exactly when caps.canSeePayroll / caps.canSeeLoans is
// the boolean true (a template alone can never show them, and a cap alone never shows more than the two blocks).
function shape(template, raw, caps) {
  const spec = Object.assign({}, ALLOW[template] || ALLOW.self);
  const c = caps && typeof caps === 'object' ? caps : {};
  for (const k of Object.keys(GATED)) if (c[GATED[k]] === true) spec[k] = MONEY_SHAPE[k];
  const ext = {};
  extKeys(ALLOW[template] ? template : 'self', c.department).forEach((k) => { ext[k] = EXT_SPEC[k]; });
  if (ext.requestItems && c.canApproveLoans === true && c.canSeeLoans === true) ext.requestItems = [REQ_ITEM_APPROVE];
  spec.ext = ext;
  return pick(spec, raw) || {};
}

// The preview roles an owner may ask for: a tier template, never a person.
const PREVIEW_ROLES = ['owner', 'ops', 'head', 'lead', 'staff', 'helper'];

module.exports = {
  OWNER_EMAILS, ROLE_ROWS, rowHas, roleLabel, TIERS, PREVIEW_ROLES, MAX_DEPTH,
  isOwnerEmail, tierFromDesignation, branchOf, branchInfo, decideScope, inScope, deptKey, shape, extKeys, EXT_SPEC
};
