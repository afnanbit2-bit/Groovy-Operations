// tools/testcopy/seed.mjs: made-up, deterministic data for the test copy. Every name, number and id is invented here;
// nothing is copied from the live project. Safe to run again: it clears the emulators first.
//   node tools/testcopy/seed.mjs            (needs the emulators up: node tools/testcopy/start.mjs --no-seed, or start.mjs itself)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildMa } from './seed-ma.mjs';
import { buildQc } from './seed-qc.mjs';
import { buildHrm } from './seed-hrm.mjs';
import { buildMkt } from './seed-mkt.mjs';
import { REPO, PROJECT, HRM_DB, HOST, PORTS, TEST_PASSWORD, emulatorEnv, ensureDeps, depsRequire, ownerHdr, refuseIfLive } from './lib.mjs';

// ── the clock of the seed: 12:00 in Pakistan on TESTCOPY_SEED_DATE (YYYY-MM-DD), else on today's date. Every date below is
// relative to it, so the same day gives the same data and "recent" stays recent. ──
const _d = /^\d{4}-\d{2}-\d{2}$/.test(process.env.TESTCOPY_SEED_DATE || '') ? process.env.TESTCOPY_SEED_DATE : new Date().toISOString().slice(0, 10);
export const SEED_NOW = Date.parse(_d + 'T07:00:00Z');
const DAY = 864e5;
export const dayStr = n => new Date(SEED_NOW + n * DAY).toISOString().slice(0, 10);
const iso = n => new Date(SEED_NOW + n * DAY).toISOString();
const ms = n => SEED_NOW + n * DAY;

// ── people: the sign-in names are the repo's own USER_DEFS (js/auth.js), read from the file so they cannot drift ──
export function userDefs() {
  const src = fs.readFileSync(path.join(REPO, 'js', 'auth.js'), 'utf8');
  const out = [], re = /\{u:'([a-z0-9_]+)',\s*email:'([^']+@groovy\.op)',\s*name:'([^']+)',\s*role:'([^']+)'/g;
  let m; while ((m = re.exec(src))) out.push({ u: m[1], email: m[2], name: m[3], role: m[4] });
  return out; // only @groovy.op addresses: the external (Denim) ones are real addresses and are never created here
}
const uidOf = u => 'tc-' + u;

// Ten invented employees with round numbers. Names come from a small made-up list; no real person.
const EMP = [
  ['Imran Test', 'imran.t', 'Stitching Operator', 'Stitching', 30000, '501'],
  ['Bilal Demo', 'bilal.d', 'Cutting Operator', 'Cutting', 32000, '502'],
  ['Kamran Sample', 'kamran.s', 'Printing Operator', 'Printing', 35000, '503'],
  ['Danish Mock', 'danish.m', 'Packer', 'Fulfilment', 28000, '504'],
  ['Faraz Fake', 'faraz.f', 'Store Assistant', 'Store Room', 30000, '505'],
  ['Hamza Trial', 'hamza.t', 'QC Checker', 'Quality Check', 34000, '506'],
  ['Salman Sample', 'salman.s', 'Stitching Incharge', 'Stitching', 45000, '507'],
  ['Tariq Demo', 'tariq.d', 'Bundling Operator', 'Cutting', 30000, '508'],
  ['Usman Mock', 'usman.m', 'Washing Assistant', 'Washing', 28000, '509'],
  ['Waleed Test', 'waleed.t', 'Loader', 'Fulfilment', 26000, '510'],
];
const empId = i => 'emp' + String(i + 1).padStart(3, '0');

function hrmCollections() {
  const c = { employees: {}, staff_directory: {}, payslips: {}, payroll_runs: {}, loans: {}, advance_requests: {}, loan_requests: {}, hrm_policies: {}, hrm_policy_public: {}, hrm_public: {}, leave_requests: {}, announcements: {}, increment_logs: {}, attendance_excuses: {}, employee_purchases: {} };
  EMP.forEach(([name, username, designation, department, salary, k40], i) => {
    const id = empId(i);
    c.employees[id] = { name, username, designation, department, status: 'active', joinDate: dayStr(-700 + i * 40), k40UserId: k40, phone: '0300000' + String(1000 + i), cnic: '00000-000000' + i + '-0',
      basicSalary: salary, paygrade: 'P' + (1 + (i % 4)), advanceBalance: i === 2 ? 5000 : 0, loanBalance: i === 4 ? 20000 : 0, loanMonthlyDeduction: i === 4 ? 5000 : 0,
      shiftStart: '09:00', createdAt: ms(-700), updatedAt: ms(-30) };
    c.staff_directory[id] = { name, designation, department, status: 'active', k40UserId: k40, updatedAt: ms(-30) };
    // one draft payslip per person for the cycle that is open on the seed day, one paid slip for the cycle before
    const draftId = `${id}_${dayStr(-12).slice(0, 7)}-16_${dayStr(0).slice(0, 7)}-15`;
    c.payslips[draftId] = { employeeId: id, employeeName: name, month: dayStr(0).slice(0, 7), periodStart: dayStr(-12).slice(0, 7) + '-16', periodEnd: dayStr(0).slice(0, 7) + '-15', status: 'draft',
      basicSalary: salary, presentDays: 24, absentDays: i % 3, lateDays: i % 4, grossPay: salary, deductions: 0, netPay: salary, createdAt: ms(-2), updatedAt: ms(-2) };
    const paidId = `${id}_${dayStr(-42).slice(0, 7)}`;
    c.payslips[paidId] = { employeeId: id, employeeName: name, month: dayStr(-42).slice(0, 7), status: 'paid', basicSalary: salary, presentDays: 26, absentDays: 0, grossPay: salary, deductions: 0, netPay: salary, paidOn: dayStr(-30), paidBy: 'afnan', createdAt: ms(-45), updatedAt: ms(-30) };
  });
  c.payroll_runs['run-' + dayStr(-42).slice(0, 7)] = { month: dayStr(-42).slice(0, 7), status: 'paid', employeeCount: EMP.length, totalNet: EMP.reduce((s, e) => s + e[4], 0), createdAt: ms(-45), updatedAt: ms(-30) };
  c.loans['loan001'] = { employeeId: empId(4), employeeName: EMP[4][0], amount: 40000, remaining: 20000, monthlyDeduction: 5000, status: 'active', startDate: dayStr(-120), createdAt: ms(-120), createdBy: 'mustafa' };
  c.advance_requests['adv001'] = { employeeId: empId(2), employeeName: EMP[2][0], username: EMP[2][1], amount: 5000, status: 'pending', reason: 'Test advance request', requestedAt: ms(-1), createdAt: ms(-1) };
  c.advance_requests['adv002'] = { employeeId: empId(0), employeeName: EMP[0][0], username: EMP[0][1], amount: 10000, status: 'approved', reason: 'Test, approved', requestedAt: ms(-20), decidedBy: 'mustafa', decidedAt: ms(-19), createdAt: ms(-20) };
  c.loan_requests[empId(5)] = { employeeId: empId(5), employeeName: EMP[5][0], requestedBy: EMP[5][1], amount: 30000, months: 6, status: 'pending', createdAt: ms(-2) };
  c.leave_requests['lv001'] = { employeeId: empId(1), employeeName: EMP[1][0], type: 'casual', from: dayStr(3), to: dayStr(4), days: 2, status: 'pending', reason: 'Test leave', createdAt: ms(-1) };
  c.hrm_policies['main'] = { workingDaysPerMonth: 26, lateAfter: '09:15', updatedAt: ms(-60), updatedBy: 'afnan' };
  c.hrm_policy_public['main'] = { workingDaysPerMonth: 26, lateAfter: '09:15', updatedAt: ms(-60) };
  c.announcements['an001'] = { title: 'Test copy notice', body: 'This is the made-up test copy. Nothing here is real.', createdAt: ms(-1), createdBy: 'afnan' };
  return c;
}

const sizesOf = (o) => o; // readable alias
function poStages(done) {
  const k = ['cutting', 'bundling', 'printing', 'washing', 'stitching', 'qc'];
  return Object.fromEntries(k.map(s => [s, done[s] ? { done: true, doneAt: done[s], doneBy: 'tc', dueDate: '', notes: '' } : { done: false, doneAt: null, doneBy: null, dueDate: '', notes: '' }]));
}
function mainCollections() {
  const c = {};
  const prods = [['GH901', 'Night Orbit Hoodie', 'Coal Black', 'Hoodies'], ['GH902', 'Meadow Zip Hoodie', 'Olive', 'Hoodies'], ['GT910', 'Kinder Tee', 'White', 'T-Shirts'], ['GJ920', 'Harbour Jogger', 'Navy', 'Joggers']];
  c.articles = {}; c.shopify_products = {}; c.shopify_articles = {};
  prods.forEach(([code, name, colour, group]) => {
    c.articles[code] = { code, name, colour, active: true, images: [], fabricTypes: ['French Terry 320'], work: {}, sizes: ['S', 'M', 'L', 'XL'], seasons: ['winter'], group, approved: { by: 'afnan', at: iso(-30) }, tags: { design: ['Printed'] }, updatedAt: iso(-30) };
    ['S', 'M', 'L', 'XL'].forEach(z => { c.shopify_products[code + z] = { sku: code + '-' + z, product_title: name, product_type: group, size: z, color: colour, price: '3000', status: 'active', published_at: iso(-200) }; });
  });
  c.counters = { main: { pos: 124, gatepasses: 3, bundles: 0 } };
  const base = (n, x) => Object.assign({ id: 'PO-' + n, code: 'GH901', name: 'Night Orbit Hoodie', qty: 120, sizes: { S: 20, M: 50, L: 30, XL: 20 }, ratio: '', fabric: 'French Terry 320', fabrics: [], jobCopies: { printing: true, embroidery: false, washing: true }, embellishment: { required: false }, notes: '', createdBy: 'mustafa', createdAt: ms(-40), ts: ms(-40) }, x);
  const pos = [
    base(120, { poStatus: 'complete', currentStage: 'completed', releasedAt: ms(-38), stages: poStages({ cutting: ms(-36), bundling: ms(-35), printing: ms(-30), washing: ms(-27), stitching: ms(-20), qc: ms(-18) }) }),
    base(121, { code: 'GH902', name: 'Meadow Zip Hoodie', qty: 200, sizes: { S: 40, M: 80, L: 50, XL: 30 }, poStatus: 'in_production', currentStage: 'stitching', releasedAt: ms(-12), ts: ms(-12), stages: poStages({ cutting: ms(-9), bundling: ms(-8), printing: ms(-6), washing: ms(-4) }) }),
    base(122, { code: 'GT910', name: 'Kinder Tee', qty: 300, sizes: { S: 60, M: 120, L: 80, XL: 40 }, poStatus: 'in_production', currentStage: 'printing', releasedAt: ms(-5), ts: ms(-5), stages: poStages({ cutting: ms(-3), bundling: ms(-2) }) }),
    base(123, { code: 'GJ920', name: 'Harbour Jogger', qty: 150, sizes: { S: 30, M: 60, L: 40, XL: 20 }, poStatus: 'in_production', currentStage: 'cutting', releasedAt: ms(-1), ts: ms(-1), stages: poStages({}) }),
    base(124, { poStatus: 'in_production', currentStage: 'qc', qty: 100, sizes: { S: 20, M: 40, L: 25, XL: 15 }, releasedAt: ms(-25), ts: ms(-25), stages: poStages({ cutting: ms(-23), bundling: ms(-22), printing: ms(-19), washing: ms(-16), stitching: ms(-10) }) }),
  ];
  c.pos = Object.fromEntries(pos.map(p => [p.id, p]));
  const item = (code, name, category, unit, balance, low) => ({ code, name, category, unit, sizeSpecific: false, balance, lowStockThreshold: low, createdAt: ms(-100), updatedAt: ms(-3) });
  c.store_items = {};
  [item('NL1', 'Test Neck Label Black', 'neck_labels', 'pcs', 1200, 500), item('NL2', 'Test Neck Label Cream', 'neck_labels', 'pcs', 300, 500), item('TG1', 'Test Hang Tag', 'tags', 'pcs', 2500, 500), item('PB1', 'Test Poly Bag S', 'packaging', 'pcs', 4000, 1000), item('ZP1', 'Test Zipper 20in', 'zippers', 'pcs', 80, 100), item('TH1', 'Test Thread Black', 'thread', 'cones', 24, 10)]
    .forEach(i => { c.store_items[i.code] = i; });
  c.trim_templates = { T1: { productCode: 'GH901', productName: 'Night Orbit Hoodie', items: [{ itemCode: 'NL1', itemName: 'Test Neck Label Black', qtyPerPiece: 1, pricePerUnit: 5 }] } };
  const roll = (code, w) => ({ rollCode: code, weight: w, unit: 'kg', receivedAt: ms(-20) });
  c.fabricin = { 'FIN-001': { fabType: 'French Terry', gsm: 320, color: 'Coal Black', unit: 'kg', vendor: 'Test Mills', rolls: [roll('R-0001', 24), roll('R-0002', 26), roll('R-0003', 25)], totalWeight: 75, rollsCount: 3, createdAt: ms(-20), createdBy: 'raees' } };
  c.fabric_inventory = { 'french-terry__320__coal-black__kg': { fabType: 'French Terry', gsm: 320, color: 'Coal Black', unit: 'kg', rolls: [roll('R-0001', 24), roll('R-0002', 26), roll('R-0003', 25)], rollsCount: 3, totalWeight: 75, updatedAt: ms(-20) } };
  const gp = (n, x) => Object.assign({ id: 'GP-' + String(n).padStart(3, '0'), ts: ms(-n), name: 'Mustafa', issuer: 'Mustafa', article: 'Night Orbit Hoodie', spec: 'GH901 · Black', dest: 'Test Print House', date: dayStr(-n), time: '11:00', purpose: 'Printing', gpType: 'garments', boras: '0', totalUnits: 120, totalBundles: 4, totalWeight: 0, items: [{ size: 'M', bundles: [30, 30, 30, 30], bundleCount: 4, units: 120 }], expectReturn: true, qtyUnit: 'pcs' }, x);
  c.gatepasses = { 'GP-001': gp(1, {}), 'GP-002': gp(2, { dest: 'Test Wash House', purpose: 'Washing', expectReturn: false }), 'GP-003': gp(3, { gpType: 'item', article: 'Test Fabric Samples', dest: 'Test Customer', items: [], assetItems: [{ name: 'Sample box', qty: 2, returnable: false }], totalUnits: 2, expectReturn: false }) };
  c.returns = {};
  // Shopify-like data, invented
  c.shopify_orders = {}; c.shopify_line_items = {};
  for (let i = 1; i <= 12; i++) {
    const code = prods[i % prods.length][0], z = ['S', 'M', 'L', 'XL'][i % 4];
    c.shopify_orders['O' + (9000 + i)] = { order_id: 9000 + i, name: '#' + (9000 + i), created_at: iso(-(i % 9)), financial_status: i % 3 ? 'paid' : 'pending', fulfillment_status: i % 2 ? 'fulfilled' : null, total_price: '3000', customer_name: 'Test Customer ' + i, city: 'Karachi' };
    c.shopify_line_items['l' + i] = { order_id: 9000 + i, line_item_id: 1000 + i, sku: `${code}-${z}`, quantity: 1 + (i % 2), price: 3000, order_created_at: iso(-(i % 9)), financial_status: 'paid', status_synced_at: iso(-1) };
  }
  c.shopify_sync_meta = { articles_rollup: { last_success_at: iso(-1) }, catalog: { last_success_at: iso(-1) } };
  c.shopify_inventory_snapshots = {}; for (let n = 0; n <= 7; n++) c.shopify_inventory_snapshots[dayStr(-n)] = { date: dayStr(-n), snapshot_at: iso(-n), items: { 1: { sku: 'GH901-M', available: 40 - n }, 2: { sku: 'GH902-L', available: 25 + n } } };
  c.hrm_notifications = { n001: { forRole: 'owner', title: 'Test copy is running', body: 'Made-up notice.', createdAt: ms(0), readBy: [] } };
  c.settings = {}; c.tac_categories = {};
  c.bug_reports = {};
  // user_profiles: one per sign-in person
  c.user_profiles = {};
  for (const d of userDefs()) c.user_profiles[uidOf(d.u)] = { uid: uidOf(d.u), username: d.u, name: d.name, updatedAt: ms(0) };
  // the signed-up employee (what signup-activate.js writes): the app builds the session from this document
  c.user_accounts = { ['tc-' + EMP[0][1]]: { status: 'active', role: 'worker', username: EMP[0][1], displayName: EMP[0][0], employeeId: empId(0), k40Id: EMP[0][5], createdAt: ms(-100) } };
  return c;
}

// RTDB: attendance/<date>/<k40>/<punchId> = {timestamp,type}; attendance/live/<k40>; attendance/_meta
function rtdbData() {
  const out = { attendance: { live: {}, _meta: { lastSyncAt: new Date(SEED_NOW).toISOString(), source: 'test-copy (made up)' } } };
  for (let d = -10; d <= 0; d++) {
    const date = dayStr(d), dow = new Date(date + 'T00:00:00Z').getUTCDay();
    if (dow === 0) continue;
    out.attendance[date] = {};
    EMP.forEach(([, , , , , k40], i) => {
      if ((d + i) % 11 === 0 && d !== 0) return; // a made-up absence
      const late = (i + d) % 4 === 0 ? 25 : 0;
      const inT = new Date(Date.parse(date + 'T04:00:00Z') + late * 60000).toISOString(); // 09:00 PKT
      out.attendance[date][k40] = { p1: { timestamp: inT, type: 'in' }, ...(d < 0 ? { p2: { timestamp: date + (i % 3 === 0 ? 'T13:40:00.000Z' : 'T12:30:00.000Z'), type: 'out' } } : {}) };
    });
  }
  EMP.forEach(([name, , , , , k40], i) => { out.attendance.live[k40] = { status: i < 8 ? 'in' : 'out', name, timestamp: new Date(SEED_NOW).toISOString() }; });
  return out;
}

// Depth (added Dec 2026): Master Accounts, QC, the HRM portal's switched-on features and marketing. Each builder returns plain collections.
const ONLY_DEFAULT = new Set(['hrm_notifications', 'settings', 'signup_requests']);   // the portal keeps these in the (default) database even with the HRM database on
function addDepth(main, hrm) {
  const h = { SEED_NOW, ms, iso, dayStr, EMP, empId };
  const put = (target, col, docs) => { target[col] = Object.assign(target[col] || {}, docs); };
  for (const [col, docs] of Object.entries(buildMa(h))) if (!col.startsWith('_')) put(main, col, docs);
  const qc = buildQc(h);
  for (const col of ['pos', 'po_qc_recon', 'po_qc_lots', 'po_qc_entries', 'bstock_items', 'bstock_cartons']) put(main, col, qc[col]);
  for (const [id, patch] of Object.entries(qc.posPatch)) Object.assign(main.pos[id], patch);
  main.counters.main.pos = qc.counters.posTo;
  for (const [col, docs] of Object.entries(buildMkt(h))) put(main, col, docs);
  const x = buildHrm(h);
  for (const [col, docs] of Object.entries(x)) {
    if (col.startsWith('_')) continue;
    if (col === 'hrm_policies') { hrm.hrm_policies.main = Object.assign({}, hrm.hrm_policies.main, docs.main); continue; }
    put(ONLY_DEFAULT.has(col) ? main : hrm, col, docs);
  }
  put(main, 'settings', x._settings);
  for (const k of x._dropSlips) { for (const id of Object.keys(hrm.payslips)) if (id.startsWith(k)) delete hrm.payslips[id]; }
  for (const [i, boss] of Object.entries(x._reportsTo)) hrm.employees[empId(+i)].reportsTo = empId(boss);
  for (const [i, e] of Object.entries(hrm.employees)) { e.paygrade = e.paygrade || 'P1'; }
}
export function buildSeed() {
  const hrm = hrmCollections();
  const main = mainCollections();
  addDepth(main, hrm);
  // The HRM collections are written to BOTH databases: `(default)` serves the app while its flag is off (as live today),
  // `hrm-db` serves it with the flag on (node tools/testcopy/start.mjs --hrm-db).
  const both = Object.assign({}, main, hrm);
  return { default: both, hrm, rtdb: rtdbData(), users: userDefs() };
}
export function countsOf(seed) {
  const n = o => Object.values(o).reduce((s, c) => s + Object.keys(c).length, 0);
  return { default: n(seed.default), hrm: n(seed.hrm), users: seed.users.length, rtdbDays: Object.keys(seed.rtdb.attendance).length };
}

// ── writing it ──────────────────────────────────────────────────────────────
export async function resetAll() {
  const del = async u => { const r = await fetch(u, { method: 'DELETE', headers: ownerHdr }); if (!r.ok) throw new Error('reset ' + u + ' -> ' + r.status); };
  await del(`http://${HOST}:${PORTS.firestore}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`);
  await del(`http://${HOST}:${PORTS.firestore}/emulator/v1/projects/${PROJECT}/databases/${HRM_DB}/documents`);
  await del(`http://${HOST}:${PORTS.auth}/emulator/v1/projects/${PROJECT}/accounts`);
  const r = await fetch(`http://${HOST}:${PORTS.database}/.json?ns=${PROJECT}`, { method: 'DELETE', headers: ownerHdr });
  if (!r.ok) throw new Error('reset rtdb -> ' + r.status);
}

export async function runSeed({ quiet } = {}) {
  Object.assign(process.env, emulatorEnv());
  ensureDeps();
  const admin = depsRequire('firebase-admin');
  const { getFirestore } = depsRequire('firebase-admin/firestore');
  const app = admin.initializeApp({ projectId: PROJECT, databaseURL: `http://${HOST}:${PORTS.database}?ns=${PROJECT}` }, 'seed-' + Date.now());
  await resetAll();
  const seed = buildSeed();
  const write = async (fs_, cols) => {
    let batch = fs_.batch(), n = 0;
    for (const [col, docs] of Object.entries(cols)) for (const [id, data] of Object.entries(docs)) {
      batch.set(fs_.collection(col).doc(id), data);
      if (++n % 400 === 0) { await batch.commit(); batch = fs_.batch(); }
    }
    await batch.commit();
  };
  await write(getFirestore(app), seed.default);
  await write(getFirestore(app, HRM_DB), seed.hrm);
  await admin.database(app).ref('/').set(seed.rtdb);
  const auth = admin.auth(app);
  for (const d of seed.users) {
    await auth.createUser({ uid: uidOf(d.u), email: d.email, password: TEST_PASSWORD, displayName: d.name, emailVerified: true });
    await auth.setCustomUserClaims(uidOf(d.u), { role: d.role });
  }
  // people with an employee record also get the claims a signed-up employee has (role + empId), for the HRM portal
  const emps = hrmCollections().employees;
  await auth.createUser({ uid: 'tc-' + EMP[0][1], email: EMP[0][1] + '@groovy.op', password: TEST_PASSWORD, displayName: EMP[0][0], emailVerified: true });
  await auth.setCustomUserClaims('tc-' + EMP[0][1], { role: 'worker', empId: empId(0), k40: EMP[0][5] });
  await app.delete();
  const counts = countsOf(seed); counts.users += 1; counts.employees = Object.keys(emps).length;
  if (!quiet) console.log('testcopy: seeded', JSON.stringify(counts));
  return counts;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  refuseIfLive();
  runSeed().catch(e => { console.error('seed failed:', e.message || e); process.exit(1); });
}
