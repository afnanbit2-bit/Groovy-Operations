/* Role dashboard scope rules (Dec 2026): netlify/lib/dash-scope.js. Pure logic, no Firebase. */
'use strict';
const fs = require('fs');
const path = require('path');
const { suite } = require('./harness');
const D = require('../netlify/lib/dash-scope.js');
const ROL = require('../js/roles-core.js');
const CODES = ROL.ROL_TABLE.map((x) => x.code);

module.exports = async function () {
  const s = suite('dash-scope');

  s.section('tiers: every HRM title in hrm/hierarchy/people-table.md');
  // [HRM title, tier the table gives]. 'Ecom Manager' = Operations Manager; Co-Founder = Co-founder.
  const TABLE = [
    ['Co-Founder', 'cofounder'], ['Ecom Manager', 'om'], ['Cutting Incharge', 'lead'], ['Master Cutting', 'senior'], ['Cutting', 'staff'],
    ['Loader', 'helper'], ['Stitching Manager', 'head'], ['Stitching QC', 'staff'], ['Machine Operator', 'staff'], ['Stitching Ops', 'staff'],
    ['Printing Manager', 'head'], ['Pressman', 'staff'], ['Washing/Rider', 'staff'], ['QC Ops', 'staff'], ['QC Manager', 'head'],
    ['QC Final Packing', 'staff'], ['Fulfillment Manager', 'lead'], ['Fulfillment Ops', 'staff'], ['Store Manager', 'head'],
    ['Outdoor Rider', 'staff'], ['Rider', 'staff'], ['Marketing Ops', 'staff'], ['Jr. Designer', 'staff'], ['Chef', 'staff'],
    ['Security Guard', 'staff'], ['Office Boy', 'helper'], ['Mechanic', 'staff']
  ];
  TABLE.forEach(([t, tier]) => s.eq(t + ' -> ' + tier, D.tierFromDesignation(t), tier));
  s.eq('CSR alone is staff (a title cannot tell the lead from the rest: fails small)', D.tierFromDesignation('CSR'), 'staff');
  s.eq('a CSR stays at self scope: both the current title and a "CSR Lead" title are staff', [D.tierFromDesignation('CSR'), D.tierFromDesignation('CSR Lead'), D.tierFromDesignation('Support Lead')].join(), 'staff,staff,staff');
  s.eq('an Account Manager stays at self scope', D.tierFromDesignation('Account Manager'), 'staff');
  s.eq('Account Manager (undecided) is staff, a generic manager is not a head', D.tierFromDesignation('Account Manager'), 'staff');
  const ladder = [['Co-founder', 'cofounder'], ['Operations Manager', 'om'], ['Department Manager', 'head'], ['Team Lead', 'lead'], ['Senior Staff / Master', 'senior'], ['Staff / Operator', 'staff'], ['Helper / Trainee', 'helper']];
  ladder.forEach(([t, tier]) => s.eq('ladder ' + t, D.tierFromDesignation(t), tier));
  s.eq('case-insensitive', D.tierFromDesignation('  sTiTcHiNg   MANAGER '), 'head');
  s.ok('unknown, empty and odd input are staff', ['', null, undefined, 42, {}, 'wizard', 'Chief Happiness Officer'].every((x) => D.tierFromDesignation(x) === 'staff'));

  s.section('the one role table (ROLE_ROWS) and the owner list');
  s.eq('rows', JSON.stringify(D.ROLE_ROWS), JSON.stringify({ all: ['own'], ops: ['opm'], payroll: ['own', 'ppr', 'pck', 'pcl'], loans: ['own', 'opm', 'hra'] }));
  s.ok('every code in it is a real, non-label code of js/roles-core.js', Object.keys(D.ROLE_ROWS).every((r) => D.ROLE_ROWS[r].every((c) => ROL.rolByCode(c) && ROL.rolByCode(c).kind !== 'label')));
  s.eq('role labels come from the table', [D.roleLabel('own'), D.roleLabel('opm'), D.roleLabel('zzz')].join('|'), 'Owner|Operations Manager|');
  s.ok('the owner list check is case-insensitive and exact', D.isOwnerEmail(D.OWNER_EMAILS[0].toUpperCase()) && !D.isOwnerEmail('someone@groovy.op') && !D.isOwnerEmail(D.OWNER_EMAILS[0] + '.evil') && !D.isOwnerEmail(null));
  s.ok('no login or address is typed in the module (only the shared owner list is used)', !/@groovy\.op/.test(fs.readFileSync(path.join(__dirname, '..', 'netlify', 'lib', 'dash-scope.js'), 'utf8').replace(/\/\/[^\n]*/g, '')));
  ['rowHas', 'ROLE_ROWS'].forEach((k) => s.ok(k + ' exported', D[k] !== undefined));
  s.ok('OM_EMAILS, PAY_EMAILS, isOmEmail, isPayEmail are gone', D.OM_EMAILS === undefined && D.PAY_EMAILS === undefined && D.isOmEmail === undefined && D.isPayEmail === undefined);

  let sc0;
  s.section('branch from reportsTo');
  const E = {
    A: { department: 'Cutting', username: 'kashif' }, B: { reportsTo: 'A' }, C: { reportsTo: 'B' }, D: { reportsTo: 'kashif' },
    X: { reportsTo: 'Y' }, Y: { reportsTo: 'X' }, Z: { reportsTo: 'GHOST' }, S: { reportsTo: 'S' }
  };
  s.eq('a head sees self and everyone below, by id or username', JSON.stringify(D.branchOf('A', E).sort()), JSON.stringify(['A', 'B', 'C', 'D']));
  s.eq('a leaf sees only self', JSON.stringify(D.branchOf('C', E)), JSON.stringify(['C']));
  s.eq('a cycle is cut, each id once', JSON.stringify(D.branchOf('X', E).sort()), JSON.stringify(['X', 'Y']));
  s.eq('self-reporting adds nothing', JSON.stringify(D.branchOf('S', E)), JSON.stringify(['S']));
  s.eq('unknown caller: empty', D.branchOf('NOPE', E).length, 0);
  s.eq('missing map: empty', D.branchOf('A', null).length, 0);
  s.ok('an unknown reportsTo id is ignored', !D.branchOf('A', E).includes('Z'));
  const chain = {}; for (let i = 0; i < 30; i++) chain['n' + i] = { reportsTo: i ? 'n' + (i - 1) : '' };
  s.eq('depth is capped: 8 levels, the top is level 1', D.branchOf('n0', chain).length, D.MAX_DEPTH);
  s.eq('a person deeper than 8 levels is off the tree: self only', JSON.stringify(D.branchOf('n9', chain)), JSON.stringify(['n9']));
  s.eq('a loop drops the lowest-id member\'s link: X tops it, Y sees only itself', JSON.stringify(D.branchOf('Y', E)), JSON.stringify(['Y']));
  s.eq('an employee id beats a username that spells the same', JSON.stringify(D.branchOf('dual', { boss: {}, first: { username: 'dual' }, dual: {}, w: { reportsTo: 'dual' } }).sort()), JSON.stringify(['dual', 'w']));
  s.eq('inactive and active:false people are dropped', JSON.stringify(D.branchOf('A', { A: {}, B: { reportsTo: 'A', status: 'inactive' }, C: { reportsTo: 'B' }, D2: { reportsTo: 'A', active: false } })), JSON.stringify(['A']));
  s.ok('branchInfo: a loop member is flagged, a healthy caller is ok', D.branchInfo('X', E).chain === 'loop' && D.branchInfo('A', E).chain === 'ok');
  sc0 = D.decideScope({ tier: 'head', department: 'Cutting', empId: 'X', employees: E });
  s.ok('decideScope fails closed for a loop member: department, not branch', sc0.basis === 'department' && sc0.empIds.join() === 'X');

  s.section('decideScope');
  const emps = { H: { department: 'Quality Check' }, Q: { department: 'Quality Check', reportsTo: 'H' }, F: { department: 'Fulfilment' } };
  let sc = D.decideScope({ ownerList: true });
  s.ok('owner list: all, pay and loans', sc.kind === 'all' && sc.canSeePayroll && sc.canSeeLoans && sc.template === 'owner');
  sc = D.decideScope({ codes: ['own'] });
  s.ok('Owner role (no employee record needed): all, pay and loans', sc.kind === 'all' && sc.canSeePayroll && sc.canSeeLoans && sc.template === 'owner');
  sc = D.decideScope({ codes: ['opm'], tier: 'om', department: 'E-Commerce', empId: 'M' });
  s.ok('Operations Manager role: ops, no Management, loans but NOT payroll', sc.kind === 'ops' && sc.excludeDepartments[0] === 'management' && !sc.canSeePayroll && sc.canSeeLoans && sc.template === 'ops');
  sc = D.decideScope({ codes: ['opm'], tier: 'staff', department: 'Cutting', empId: 'M' });
  s.ok('the role decides, not the title: opm on a staff title is ops', sc.kind === 'ops' && sc.canSeeLoans);
  sc = D.decideScope({ codes: ['opm'], tier: 'om', department: 'Cutting' });
  s.ok('opm with no employee record: self scope; the loans block is the role\'s, not the template\'s', sc.kind === 'self' && sc.canSeeLoans && !sc.canSeePayroll);
  sc = D.decideScope({ codes: [], tier: 'om', department: 'Cutting', empId: 'M' });
  s.ok('an OM title with no role is lowered to a department head, no pay, no loans', sc.kind === 'dept' && !sc.canSeePayroll && !sc.canSeeLoans && sc.template === 'head');
  sc = D.decideScope({ codes: [], tier: 'cofounder', department: 'Cutting', empId: 'M' });
  s.ok('a Co-founder title with no role is lowered, no pay', sc.kind === 'dept' && !sc.canSeePayroll && sc.template === 'head');
  sc = D.decideScope({ tier: 'head', department: 'Quality Check', empId: 'X1', employees: emps });
  s.ok('head with nobody below: own department only', sc.kind === 'dept' && sc.departments[0] === 'quality check' && sc.basis === 'department' && !sc.canSeePayroll && !sc.canSeeLoans);
  sc = D.decideScope({ tier: 'head', department: 'Quality Check', empId: 'H', employees: emps });
  s.ok('head with reportsTo below: that branch', sc.kind === 'dept' && sc.basis === 'branch' && JSON.stringify(sc.empIds.sort()) === JSON.stringify(['H', 'Q']) && sc.departments.length === 0);
  s.ok('branch scope keeps other departments out', D.inScope(sc, { id: 'Q', department: 'x' }) && !D.inScope(sc, { id: 'F', department: 'Quality Check' }));
  sc = D.decideScope({ tier: 'lead', department: 'Cutting', empId: 'K', employees: emps });
  s.ok('team lead: department; sees own dept, not others', D.inScope(sc, { id: 'z', department: ' CUTTING ' }) && !D.inScope(sc, { id: 'z', department: 'Store Room' }));
  sc = D.decideScope({ tier: 'staff', department: 'Cutting', empId: 'S1' });
  s.ok('staff: self only', sc.kind === 'self' && sc.empIds.join() === 'S1' && D.inScope(sc, { id: 'S1' }) && !D.inScope(sc, { id: 'S2', department: 'Cutting' }));
  sc = D.decideScope({ tier: 'senior', department: 'Cutting', empId: 'S1' });
  s.ok('senior is self scope, staff template', sc.kind === 'self' && sc.template === 'staff');
  sc = D.decideScope({ tier: 'helper', department: 'Cutting', empId: 'S1' });
  s.eq('helper template', sc.template, 'helper');

  s.section('fails closed');
  [undefined, null, 'x', 5, [], {}, { tier: 'head' }, { empId: 'A', tier: 'bogus' }, { empId: 7, tier: 'head', department: 'X' },
    { empId: 'A', tier: 'head' }, { empId: 'A', tier: 'head', department: '   ' }, { empId: 'A', tier: 'om', codes: 'opm' }, { empId: 'A', tier: 'cofounder', ownerList: 'yes' }, { empId: 'A', tier: 'head', codes: 'own' }]
    .forEach((inp, i) => {
      const r = D.decideScope(inp);
      s.ok('input #' + i + ' -> not wider than self/department, no pay', (r.kind === 'self' || (r.kind === 'dept' && inp && inp.tier !== 'x')) && !r.canSeePayroll && !r.canSeeLoans && r.kind !== 'all' && r.kind !== 'ops');
    });
  s.ok('no empId and no department: self with nothing in it', D.decideScope({ tier: 'head' }).empIds.length === 0);
  s.eq('a truthy non-true ownerList is not an owner', D.decideScope({ empId: 'A', tier: 'staff', ownerList: 1 }).kind, 'self');
  s.ok('inScope on junk is false', !D.inScope(null, {}) && !D.inScope({ kind: 'all' }, null));

  s.section('role mapping: every code of the table, one at a time, with and without the role');
  const asked = (codes, tier, extra) => D.decideScope(Object.assign({ codes, tier: tier || 'staff', department: 'Cutting', empId: 'P1', employees: { P1: { department: 'Cutting' } } }, extra || {}));
  CODES.forEach((c) => {
    const r = asked([c]);
    const ISALL = c === 'own', ISOPS = c === 'opm';
    const kind = ISALL ? 'all' : ISOPS ? 'ops' : 'self';
    s.eq(c + ': scope ' + kind, r.kind, kind);
    s.eq(c + ': payroll block ' + D.ROLE_ROWS.payroll.includes(c) + ' (by role, whatever the scope)', r.canSeePayroll, D.ROLE_ROWS.payroll.includes(c));
    s.eq(c + ': loans block ' + D.ROLE_ROWS.loans.includes(c) + ' (by role, whatever the scope)', r.canSeeLoans, D.ROLE_ROWS.loans.includes(c));
  });
  s.ok('without any role: the tier\'s own scope, no money, whatever the tier', ['cofounder', 'om', 'head', 'lead', 'senior', 'staff', 'helper'].every((t) => { const r = asked([], t); return r.kind !== 'all' && r.kind !== 'ops' && !r.canSeePayroll && !r.canSeeLoans; }));
  // every role combination x every tier: the scope never moves (only own and opm widen it), the money caps follow the roles alone
  const SETS = [[], ['hra'], ['ppr'], ['pck'], ['pcl'], ['hra', 'ppr'], ['ppr', 'pck', 'pcl'], ['hra', 'pck'], ['opm'], ['own'], ['own', 'hra'], ['bnd', 'hra'], ['zzz', 'ppr']];
  const TIERS_ = ['cofounder', 'om', 'head', 'lead', 'senior', 'staff', 'helper'];
  SETS.forEach((codes) => TIERS_.forEach((t) => {
    const r = asked(codes, t);
    const wantPay = codes.some((c) => D.ROLE_ROWS.payroll.includes(c)), wantLoans = codes.some((c) => D.ROLE_ROWS.loans.includes(c));
    const kind = codes.includes('own') ? 'all' : codes.includes('opm') ? 'ops' : r.kind;
    s.ok('roles [' + codes.join() + '] on a ' + t + ' title: payroll ' + wantPay + ', loans ' + wantLoans + ', scope ' + kind, r.canSeePayroll === wantPay && r.canSeeLoans === wantLoans && r.kind === kind && (kind === 'all' || kind === 'ops' || r.kind !== 'ops'));
  }));
  s.ok('a head or lead with a payroll or HR role keeps the department scope AND gets the block', ['ppr', 'pck', 'pcl', 'hra'].every((c) => ['head', 'lead'].every((t) => { const r = asked([c], t); return r.kind === 'dept' && r.canSeePayroll === D.ROLE_ROWS.payroll.includes(c) && r.canSeeLoans === D.ROLE_ROWS.loans.includes(c); })));
  s.ok('a staff, helper or no-record caller keeps self scope with the block', ['staff', 'helper'].every((t) => { const r = asked(['hra', 'ppr'], t); return r.kind === 'self' && r.canSeeLoans && r.canSeePayroll; }) && (() => { const r = D.decideScope({ codes: ['hra'], tier: 'x', empId: '' }); return r.kind === 'self' && r.canSeeLoans && !r.canSeePayroll; })());
  s.ok('moneyCodes (the live records\' answer) decides the caps, the token\'s codes still decide the scope', (() => {
    const a = asked(['own', 'hra'], 'staff', { moneyCodes: [] }), b = asked(['opm'], 'staff', { moneyCodes: ['opm'] }), c = asked(['hra', 'ppr'], 'head', { moneyCodes: ['ppr'] });
    return a.kind === 'all' && !a.canSeeLoans && !a.canSeePayroll && b.kind === 'ops' && b.canSeeLoans && c.kind === 'dept' && c.canSeePayroll && !c.canSeeLoans;
  })());
  s.ok('moneyCodes that is not a list falls back to the token codes; the owner list ignores it', asked(['hra'], 'staff', { moneyCodes: 'hra' }).canSeeLoans === true && asked([], 'staff', { ownerList: true, moneyCodes: [] }).canSeeLoans === true);
  s.ok('a label, a made-up code and a non-list open nothing', [['bnd'], ['fac'], ['zzz'], ['bnd', 'fac', 'zzz'], 'own', { 0: 'own' }, null, undefined].every((c) => { const r = asked(c); return r.kind === 'self' && !r.canSeeLoans && !r.canSeePayroll; }));
  s.ok('the owner list alone opens everything, with no code', (() => { const r = asked([], 'staff', { ownerList: true }); return r.kind === 'all' && r.canSeePayroll && r.canSeeLoans; })());
  s.ok('rowHas: a label never counts, even named in a row', !D.rowHas(['bnd'], 'nothing') && D.rowHas(['pck'], 'payroll') && !D.rowHas(['hra'], 'payroll') && !D.rowHas('own', 'all'));

  s.section('allow-list shaping');
  const raw = {
    scope: { kind: 'dept', template: 'head', department: 'QC', tier: 'head', secret: 'x' }, generatedAt: 'now', basicSalary: 9, cnic: '1',
    me: { id: 'a', name: 'n', department: 'd', designation: 'x', cnic: '42101', phone: '03' },
    attendance: { day: '2026-12-27', total: 1, in: 1, out: 0, notIn: 0, people: [{ id: 'a', name: 'n', state: 'in', salary: 5, bankAccount: 'PK' }], extra: { deep: 1 } },
    requests: { attendance: { count: 2, secret: 1 }, shift: { count: 0 }, leave: { count: 1 } }, announcements: [{ id: '1', title: 't', body: 'b', author: 'x' }],
    payroll: { unavailable: true }, loans: { advances: { count: 3 } }, hiring: { open: 1 }, tiles: { orderHolds: { count: 1 } }, __proto__x: 1
  };
  const walk = (o, fn) => { if (o && typeof o === 'object') Object.keys(o).forEach((k) => { fn(k); walk(o[k], fn); }); };
  const keysOf = (o) => { const a = []; walk(o, (k) => a.push(k)); return a; };
  ['owner', 'ops', 'head', 'lead', 'staff', 'helper', 'self', 'nonsense', undefined].forEach((tpl) => {
    [{}, { canSeePayroll: true }, { canSeeLoans: true }, { canSeePayroll: true, canSeeLoans: true }, undefined].forEach((caps, ci) => {
      const out = D.shape(tpl, raw, caps);
      const ks = keysOf(out);
      const bad = ['secret', 'basicSalary', 'cnic', 'phone', 'salary', 'bankAccount', 'author', 'extra', 'deep', '__proto__x'].filter((k) => ks.includes(k));
      s.ok('template ' + tpl + ' caps#' + ci + ': no unlisted field survives', bad.length === 0, bad.join());
      const wantPay = !!(caps && caps.canSeePayroll === true);
      const wantLoan = !!(caps && caps.canSeeLoans === true);
      s.ok('template ' + tpl + ' caps#' + ci + ': payroll/loans exactly when the cap is true, on any template', ('payroll' in out) === wantPay && ('loans' in out) === wantLoan);
    });
  });
  s.ok('staff shape has no colleague people list or hiring', !('people' in (D.shape('staff', raw, {}).attendance || {})) && !('hiring' in D.shape('staff', raw, {})) && !('tiles' in D.shape('staff', raw, {})));
  s.ok('head shape has no hiring or tiles even with caps; the caps add only the two money blocks', !['hiring', 'tiles'].some((k) => k in D.shape('head', raw, { canSeePayroll: true, canSeeLoans: true })) && ['loans', 'payroll'].every((k) => k in D.shape('head', raw, { canSeePayroll: true, canSeeLoans: true })));
  s.ok('a cap that is not exactly true adds nothing (fail closed)', ['true', 1, {}, [], null, undefined].every((v) => { const o = D.shape('staff', raw, { canSeePayroll: v, canSeeLoans: v }); return !('loans' in o) && !('payroll' in o); }));
  s.ok('with the money caps the block\'s own fields are still allow-listed (no extra key)', (() => { const o = D.shape('staff', Object.assign({}, raw, { loans: { advances: { count: 1, secret: 2 }, bank: 'x' }, payroll: { unavailable: true, total: 5 } }), { canSeePayroll: true, canSeeLoans: true }); return JSON.stringify(o.loans) === JSON.stringify({ advances: { count: 1 } }) && JSON.stringify(o.payroll) === JSON.stringify({ unavailable: true }); })());
  s.ok('nested objects where a leaf is expected are dropped', D.shape('head', { scope: { kind: { a: 1 }, tier: 'head' } }).scope.kind === undefined);
  s.ok('shape of junk is {}', JSON.stringify(D.shape('head', null)) === '{}' && JSON.stringify(D.shape('head', 'x')) === '{}');

  s.section('ext: exactly these keys per template, exactly these fields per key');
  const extRaw = {
    scope: { kind: 'x', template: 'x' },
    ext: {
      attendance14: [{ d: '1 Dec', in: 3, exp: 4, secret: 1 }], late14: [{ d: '1 Dec', total: 2, split: { Cutting: 1, QC: 1 }, ids: ['E-1'] }],
      stock: [{ n: 'Rib', left: 1, of: 50, u: 'kg', tone: 'bad', cost: 9 }],
      requestItems: [{ id: 'leave:a', type: 'leave', who: 'N', dept: 'D', text: 't', when: '1h ago', approver: 'Approver: X', employeeId: 'E-1', amount: 5000 }],
      unavailable: { qcRate: 'why' }, qcRate: { target: 1 }, cutting: { today: {} }, myRequests: [{ title: 'x' }], payrollTotals: [1], __secret: 1
    }
  };
  const EXT_WANT = { owner: 'attendance14,late14,requestItems,unavailable', ops: 'attendance14,late14,requestItems,unavailable', head: 'requestItems,unavailable', lead: 'requestItems,unavailable', staff: 'requestItems', helper: 'requestItems', self: 'requestItems', nonsense: 'requestItems' };
  Object.keys(EXT_WANT).forEach((tpl) => {
    const out = D.shape(tpl, extRaw, {});
    s.ok(tpl + ': ext keys are exactly ' + EXT_WANT[tpl], Object.keys(out.ext || {}).sort().join() === EXT_WANT[tpl].split(',').sort().join(), Object.keys(out.ext || {}).join());
    const j = JSON.stringify(out.ext);
    s.ok(tpl + ': no field outside the allow-list (employee id, amount, cost, ids) survives', !/secret|E-1|5000|cost|"ids"|target|myRequests|payrollTotals/.test(j), j.slice(0, 200));
  });
  s.ok('late14 keeps its department split map', JSON.stringify(D.shape('owner', extRaw, {}).ext.late14[0].split) === '{"Cutting":1,"QC":1}');
  s.ok('a split map with objects as values drops them; more than 12 keys are cut', JSON.stringify(D.shape('owner', { ext: { late14: [{ d: 'x', total: 1, split: { a: { b: 1 }, c: 2 } }] } }, {}).ext.late14[0].split) === '{"c":2}'
    && Object.keys(D.shape('owner', { ext: { late14: [{ d: 'x', total: 1, split: Object.fromEntries(Array.from({ length: 30 }, (_, i) => ['k' + i, i])) }] } }, {}).ext.late14[0].split).length === 12);
  ['head', 'lead'].forEach((tpl) => {
    s.ok(tpl + ' of Store: stock allowed', Object.keys(D.shape(tpl, extRaw, { department: 'Store' }).ext).includes('stock'));
    s.ok(tpl + ' of Cutting, of Quality Check and with no department: no stock', ['Cutting', 'Quality Check', '', undefined, 'Restoration'].every((d) => !Object.keys(D.shape(tpl, extRaw, { department: d }).ext).includes('stock')));
  });
  ['owner', 'ops', 'staff', 'helper', 'self'].forEach((tpl) => s.ok(tpl + ': stock is never allowed, whatever department the caller names', !Object.keys(D.shape(tpl, extRaw, { department: 'Store' }).ext).includes('stock')));
  s.ok('a caller flag cannot add ext keys (only the template and department decide)', !('attendance14' in D.shape('staff', extRaw, { canSeePayroll: true, canSeeLoans: true, template: 'owner', kind: 'all' }).ext));
  // loan Approve: the `approve` key of a request item passes only for a caller who may see loans AND is not previewing or acting (caps.canApproveLoans)
  const apRaw = { ext: { requestItems: [{ id: 'loan:h1', type: 'loan', who: 'A', dept: 'B', text: 'C', when: 'D', approver: 'E', approve: { loanId: 'ln_1', amount: 90000, version: 'v', secret: 'x' }, email: 'x@y' }] } };
  const apOf = (tpl, caps) => { const it = ((D.shape(tpl, apRaw, caps).ext || {}).requestItems || [])[0] || {}; return it.approve; };
  s.ok('approve passes for owner and ops callers who may see loans and may approve, with only loanId, amount, version', ['owner', 'ops'].every((t) => JSON.stringify(apOf(t, { canSeeLoans: true, canApproveLoans: true })) === JSON.stringify({ loanId: 'ln_1', amount: 90000, version: 'v' })));
  s.ok('approve is dropped when canApproveLoans is missing or not exactly true (preview, act-as, no flag)', [undefined, false, 'true', 1, null].every((f) => apOf('owner', { canSeeLoans: true, canApproveLoans: f }) === undefined) && apOf('owner', { canSeeLoans: true }) === undefined && apOf('owner', undefined) === undefined);
  s.ok('approve is dropped without canSeeLoans even if canApproveLoans is set', apOf('owner', { canApproveLoans: true }) === undefined && apOf('ops', { canSeeLoans: false, canApproveLoans: true }) === undefined);
  s.ok('approve also passes on any template whose caller holds the loans role (the HR Approver alone) and is dropped when either cap is missing', ['head', 'lead', 'staff', 'helper', 'self'].every((t) => JSON.stringify(apOf(t, { canSeeLoans: true, canApproveLoans: true })) === JSON.stringify({ loanId: 'ln_1', amount: 90000, version: 'v' }) && apOf(t, { canApproveLoans: true }) === undefined && apOf(t, { canSeeLoans: true }) === undefined));
  // two loan queues: a count for each, and the request row type passes; only the server decides who gets `approve`
  const lqRaw = { loans: { advances: { count: 1 }, loans: { count: 2 }, loanRequests: { count: 3, truncated: true }, extra: { count: 9 } }, ext: { requestItems: [{ id: 'loanRequest:h1', type: 'loanRequest', who: 'A', dept: 'B', text: 'C', when: 'D', approver: 'E' }] } };
  ['owner', 'ops'].forEach((t) => {
    const o = D.shape(t, lqRaw, { canSeeLoans: true });
    s.ok(t + ': loans carries three separate counts (advances, loans, loanRequests), nothing else; the request row type is kept', JSON.stringify(o.loans) === JSON.stringify({ advances: { count: 1 }, loans: { count: 2 }, loanRequests: { count: 3, truncated: true } }) && o.ext.requestItems[0].type === 'loanRequest', JSON.stringify(o.loans));
  });
  s.ok('no loan counts without canSeeLoans, for any template; with it every template carries the same three counts', ['owner', 'ops', 'head', 'lead', 'staff', 'helper', 'self'].every((t) => !('loans' in D.shape(t, lqRaw, { canSeeLoans: false }))) && ['head', 'lead', 'staff', 'helper', 'self'].every((t) => JSON.stringify(D.shape(t, lqRaw, { canSeeLoans: true }).loans) === JSON.stringify({ advances: { count: 1 }, loans: { count: 2 }, loanRequests: { count: 3, truncated: true } })));
  s.ok('the other item fields are kept and unknown ones dropped', (() => { const it = D.shape('owner', apRaw, { canSeeLoans: true, canApproveLoans: true }).ext.requestItems[0]; return Object.keys(it).sort().join() === 'approve,approver,dept,id,text,type,when,who'; })());
  return s;
};
