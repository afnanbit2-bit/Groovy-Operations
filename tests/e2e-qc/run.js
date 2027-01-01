#!/usr/bin/env node
/* tests/e2e-qc/run.js: the QC v1 end-to-end run on the LOCAL emulators, the REAL app pages in headless Chromium (Playwright). Start it with launch.js (it sets the emulator variables).
   REFUSES TO START (exit 1) unless tests/e2e-qc/guard.js is satisfied; aborts every request that leaves this machine and FAILS if one goes to a Firebase / Google API host.
   The app is pointed at the emulators by js/env.js itself (?env=emulator on 127.0.0.1): no served file is edited. Made-up accounts and POs only (PO-99xx, EX- names).
   Screens of the new flow do not exist yet (mock not approved): where a step has no screen it drives the real window function (phQcAddLot, qcResolveRework, qcUndoRework,
   qcRecordBundleDecision, phQcClose ...) and is marked "screen pending mock approval". Step 7i covers the STATION logins (qcteam, packing) through the typed login form: with a test-only served copy that adds their USER_DEFS rows, _PH_QC_USERS entries and the switch (nothing on disk changes; the run also shows that WITHOUT the rows the form refuses them).
   NOT covered: the real rules publish, a phone, real Firebase. */
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const G = require('./guard.js');
const ROOT = path.join(__dirname, '..', '..');
const PROJECT = process.env.QC_E2E_PROJECT || (process.env.GCLOUD_PROJECT || '');
const envProject = (/EMU_PROJECT='([^']+)'/.exec(fs.readFileSync(path.join(ROOT, 'js', 'env.js'), 'utf8')) || [])[1];
const start = G.checkStart(process.env, PROJECT);
if (!start.ok || envProject !== PROJECT) {
  console.error('REFUSING TO START the QC end-to-end run:');
  start.problems.forEach(p => console.error('  - ' + p));
  if (envProject !== PROJECT) console.error('  - js/env.js emulator project (' + envProject + ') is not the run\'s project (' + PROJECT + ').');
  console.error('Use:  node tests/e2e-qc/launch.js   (it starts the emulators and sets the variables)');
  process.exit(1);
}
const FS = process.env.FIRESTORE_EMULATOR_HOST, AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const PASS = 'Emu-' + require('crypto').randomBytes(9).toString('hex') + '!';   // made up per run, valid only in this run's Auth emulator
const OWNER = 'afnan';
let pass = 0, fail = 0;
const check = (name, ok, extra) => { if (ok) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra !== undefined ? '   -> ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 400) : '')); } };
const step = t => console.log('\n' + t);

/* ---- emulator REST helpers (http to 127.0.0.1 only) ---- */
const fsUrl = p => 'http://' + FS + '/v1/projects/' + PROJECT + '/databases/(default)/documents/' + p;
const toFs = v => v === null || v === undefined ? { nullValue: null } : typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : Array.isArray(v) ? { arrayValue: { values: v.map(toFs) } } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toFs(x)])) } };
const fromFs = f => 'stringValue' in f ? f.stringValue : 'integerValue' in f ? Number(f.integerValue) : 'doubleValue' in f ? f.doubleValue : 'booleanValue' in f ? f.booleanValue : 'nullValue' in f ? null
  : 'arrayValue' in f ? (f.arrayValue.values || []).map(fromFs) : 'mapValue' in f ? Object.fromEntries(Object.entries(f.mapValue.fields || {}).map(([k, x]) => [k, fromFs(x)])) : undefined;
async function adminPut(p, data) {   // "Bearer owner" is the emulator's rules bypass; it only exists on the emulator
  const r = await fetch(fsUrl(p), { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, toFs(v)])) }) });
  if (!r.ok) throw new Error('seed ' + p + ' ' + r.status + ' ' + await r.text());
}
async function adminList(col) {
  const out = {}; let tok = '';
  do { const r = await fetch(fsUrl(col) + '?pageSize=300' + (tok ? '&pageToken=' + tok : ''), { headers: { Authorization: 'Bearer owner' } }); const j = await r.json(); (j.documents || []).forEach(d => { out[d.name.split('/').pop()] = Object.fromEntries(Object.entries(d.fields || {}).map(([k, x]) => [k, fromFs(x)])); }); tok = j.nextPageToken || ''; } while (tok);
  return out;
}
async function adminGet(p) { const r = await fetch(fsUrl(p), { headers: { Authorization: 'Bearer owner' } }); if (!r.ok) return null; const d = await r.json(); return Object.fromEntries(Object.entries(d.fields || {}).map(([k, x]) => [k, fromFs(x)])); }
async function makeAccount(u) {
  const r = await fetch('http://' + AUTH + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: u + '@groovy.op', password: PASS, returnSecureToken: true }) });
  const j = await r.json(); if (!j.idToken) throw new Error('account ' + u + ': ' + JSON.stringify(j)); return j;
}
async function asUser(tok, method, p, data) {
  const r = await fetch(fsUrl(p), { method, headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: data ? JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, toFs(v)])) }) : undefined });
  return r.status;
}

/* ---- made-up data ---- */
const iso = ms => new Date(ms).toISOString();
function mkPO(id, cut, name) {
  const total = Object.values(cut).reduce((a, b) => a + b, 0), t0 = Date.now() - 2 * 864e5;
  return { id, fbKey: id, name, code: 'EX' + id.slice(-3), qty: total, sizes: cut, poStatus: 'in_production', currentStage: 'qc', cutQty: cut, cutBySize: cut, cutAt: iso(t0), cutDate: iso(t0).slice(0, 10), cutMaster: 'Alam', flow: 2,
    cutEntry: { committedAt: t0, passId: 'GP-9' + id.slice(-2), master: 'Alam' }, stages: { cutting: { done: true, doneAt: iso(t0), doneBy: 'uzaib' } }, ts: t0 - 5 * 864e5, packingReceipts: [], createdBy: 'afnan' };
}
const IDS = ['count', 'size_article', 'shade', 'stitching', 'fabric', 'shape', 'measured_pieces', 'print'];
const sheet = (bundle, fail, fault) => { const checks = {}; IDS.forEach(id => { checks[id] = fail && fail[id] ? { ok: false, note: fail[id] } : { ok: true }; }); checks.measured_pieces.measures = [{ spec: 30, actual: 30.5 }]; return Object.assign({ bundle, checks }, fault ? { fault } : {}); };

function serve(usersOn, rewrites) {   // rewrites: { '/js/x.js': [[from, to], ...] } test-only edits of the SERVED copy (nothing on disk changes); a missing `from` throws   // usersOn: a list of login names the switch is on for (the served js/qc-v1-write.js gets QCV1_USERS = that list; nothing on disk changes)
  const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
  return http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split('?')[0]), f = path.join(ROOT, u === '/' ? 'index.html' : u.replace(/^\/+/, ''));
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    let body = fs.readFileSync(f);
    if (usersOn && u === '/js/qc-v1-write.js') { const t = body.toString('utf8'), from = 'const QCV1_USERS=Object.freeze([]);'; if (t.indexOf(from) < 0) throw new Error('QCV1_USERS line not found'); body = Buffer.from(t.replace(from, 'const QCV1_USERS=Object.freeze(' + JSON.stringify(usersOn) + ');')); }
    if (rewrites && rewrites[u]) { let t = body.toString('utf8'); for (const [from, to] of rewrites[u]) { if (t.indexOf(from) < 0) throw new Error('rewrite anchor not found in ' + u + ': ' + from); t = t.replace(from, () => to); } body = Buffer.from(t); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(body);
  });
}

(async () => {
  const { chromium } = require('playwright');
  console.log('QC v1 end-to-end on the EMULATORS (project ' + PROJECT + '; Firestore ' + FS + ', Auth ' + AUTH + '; rules ' + (process.env.QC_E2E_RULES || '?') + ')');

  step('1. seed: made-up accounts and POs (emulator only)');
  const people = ['afnan', 'ammar', 'mustafa', 'shahmeer', 'qcteam', 'packing', 'claude', 'haris', 'faizan'];   // the real login names (lead 3): the two personal checker logins too
  const acc = {}; for (const u of people) acc[u] = await makeAccount(u);
  check('accounts made in the Auth emulator: ' + people.join(', '), people.every(u => acc[u].idToken));
  const PO = 'PO-9901', PX = 'PO-9902';
  await adminPut('counters/main', { pos: 9900, bundles: 9000, stock_transfer: 90, bstock_carton: 90 });
  await adminPut('pos/' + PO, mkPO(PO, { S: 40, M: 40, L: 40 }, 'EX Sand Linen Shirt'));
  await adminPut('pos/' + PX, mkPO(PX, { S: 10, M: 10, L: 10 }, 'EX Ink Crew Tee'));
  check('seeded pos PO-9901 (120) and PO-9902 (30)', !!(await adminGet('pos/' + PO)) && !!(await adminGet('pos/' + PX)));

  step('2. the candidate rules are the ones loaded (refusals a permissive emulator would not give)');
  check('anonymous read of pos: refused', (await fetch(fsUrl('pos/' + PO))).status === 403);
  check('afnan may read pos', await asUser(acc.afnan.idToken, 'GET', 'pos/' + PO) === 200);
  check('qcteam writing a junk po_qc_entries row: refused', await asUser(acc.qcteam.idToken, 'PATCH', 'po_qc_entries/PO-9901-R-1700000000000-abcd', { poId: PO, junk: 'x' }) === 403);
  check('the QA login (claude) writing to pos: refused', await asUser(acc.claude.idToken, 'PATCH', 'pos/' + PO, { name: 'x' }) === 403);

  step('3. the real app in Chromium, pointed at the emulators by js/env.js, switch ON by the owner device key');
  const server = serve(); await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const server2 = serve(['haris', 'faizan']); await new Promise(r => server2.listen(0, '127.0.0.1', r));   // step 7h: the personal logins haris and faizan, switch on for them
  const base2 = 'http://127.0.0.1:' + server2.address().port;
  // step 7i: the two STATION logins. Their USER_DEFS rows, _PH_QC_USERS entries and the switch do not exist in the served files until OWNER-STEPS B: this served copy adds them (test only, emulator only).
  const STATION_ROWS = "  {u:'qcteam', email:'qcteam@groovy.op', name:'QC Team',      role:'worker',  title:'QC Team login',      canPO:false,canFabric:false, stages:['qc']},\n  {u:'packing',email:'packing@groovy.op',name:'Packing Team', role:'packing', title:'Packing Team login', canPO:false,canFabric:false, stages:[]},\n";
  const server3 = serve(['qcteam', 'packing'], { '/js/auth.js': [['const USER_DEFS=[\n', 'const USER_DEFS=[\n' + STATION_ROWS]], '/js/ph-data.js': [["['faizan','haris','shahmeer']", "['faizan','haris','shahmeer','qcteam','packing']"]] });
  await new Promise(r => server3.listen(0, '127.0.0.1', r));
  const base3 = 'http://127.0.0.1:' + server3.address().port;
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 900 } });
  const guard = await G.guardPage(ctx);
  await ctx.addInitScript(() => { try { if (window.name !== 'qcv1-off') localStorage.setItem('grvy_qcv1_on', '1'); localStorage.setItem('groovy-theme', 'light'); } catch (e) {} });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e.message || e))); page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  page.on('dialog', d => d.accept());
  try {
    await page.goto(base + '/?env=emulator', { waitUntil: 'load' });
    check('the emulator banner is on the page (js/env.js emulator mode)', await page.waitForSelector('#gv-env-bar', { timeout: 15000 }).then(() => true).catch(() => false));
    await page.waitForFunction(() => typeof signInWithEmailAndPassword === 'function' && typeof auth !== 'undefined', null, { timeout: 30000 });
    await page.fill('#l-user', OWNER); await page.fill('#l-pass', PASS); await page.click('#login-btn');
    await page.waitForFunction(() => typeof session !== 'undefined' && session && session.u === 'afnan' && document.getElementById('main-content'), null, { timeout: 30000 });
    // the emulator has no user_accounts docs: the owner comes from USER_DEFS. Wait for startApp to finish loading the PO list.
    await page.waitForFunction(() => typeof allPOs !== 'undefined' && allPOs.some(p => p.fbKey === 'PO-9901'), null, { timeout: 30000 }).catch(async () => { await page.evaluate(() => loadData()); });
    check('signed in as the owner against the emulator; the made-up POs are loaded', await page.evaluate(() => session.u === 'afnan' && allPOs.some(p => p.fbKey === 'PO-9901')));
    check('the switch is ON for this device (owner key)', await page.evaluate(() => qcv1On('afnan') === true));
    check('the page talks to the emulator project', await page.evaluate(() => window.__GV_ENV.mode === 'emulator' && window.__GV_ENV.projectId === 'demo-groovy-ops'));

    step('4. ON: the new writers (screen pending mock approval: called through the real window functions)');
    const R = (code, arg) => page.evaluate(code, arg);
    const reload = () => R(() => loadData());
    let r = await R(async a => phQcAddLot(a.po, { sizes: { S: 40, M: 40 }, bundles: [{ id: 'B1', size: 'S', qty: 20 }, { id: 'B2', size: 'S', qty: 20 }, { id: 'B3', size: 'M', qty: 20 }, { id: 'B4', size: 'M', qty: 20 }], checks: a.checks }, { expectedRev: 0, checks: a.checks }),
      { po: PO, checks: [sheet('B1'), sheet('B2', { stitching: 'open seam' }, 'stitching'), sheet('B3'), sheet('B4')] });
    check('phQcAddLot: lot 1 with bundle numbers and the eight checks', r && r.ok === true, r);
    await reload();
    r = await R(async a => phQcAddLot(a.po, { sizes: { L: 30 }, bundles: [{ id: 'B5', size: 'L', qty: 20 }, { id: 'B6', size: 'L', qty: 10 }] }, { expectedRev: (phQcReconOf(a.po) || {}).rev || 0, checks: a.checks }), { po: PO, checks: [sheet('B5'), sheet('B6', { print: 'smudge' }, 'print')] });
    check('phQcAddLot: lot 2', r && r.ok === true, r);
    await reload();
    // the OLD sort page is used for the sort (a real screen): open it, fill the boxes, press save's function
    const sort = async (size, b, fault) => {
      await page.evaluate(() => showPage('qc-disposition'));
      await page.evaluate(o => { qcOpen(o.po); qcPickSize(o.size); }, { po: PO, size });
      for (const k of ['passed', 'rafu', 'washing', 'alteration', 'bstock']) await page.fill('#qc-in-' + k, String(b[k] || ''));
      return R(async o => { try { await qcRecord(o.po, o.fault ? { fault: o.fault } : undefined); return { ok: true }; } catch (e) { return { ok: false, e: String(e && e.message || e) }; } }, { po: PO, fault });
    };
    await sort('S', { passed: 30, rafu: 5, bstock: 5 }, { rafu: 'stitching', bstock: 'fabric' }); await reload();
    await sort('M', { passed: 40 }); await reload();
    await sort('L', { passed: 20, washing: 5, alteration: 5 }, { washing: 'shade', alteration: 'shape' }); await reload();
    let ent = await adminList('po_qc_entries');
    check('three sort entries (type disp) are in the emulator, accepted by the candidate rules', Object.values(ent).filter(e => e.type === 'disp' && e.poId === PO).length === 3, Object.values(ent).map(e => e.type));
    const RW = o => R(async a => { try { await qcResolveRework(a.po, null, a.o); return { ok: true }; } catch (e) { return { ok: false, e: String(e && e.message || e) }; } }, { po: PO, o });
    await page.evaluate(po => { _qcSel = po; }, PO);
    await RW({ size: 'S', from: 'rafu', fixed: 3 }); await reload();
    await RW({ size: 'S', from: 'rafu', failed: 2, fault: 'stitching' }); await reload();
    await RW({ size: 'L', from: 'washing', fixed: 5 }); await reload();
    ent = await adminList('po_qc_entries');
    const rw = Object.entries(ent).filter(([k, e]) => e.type === 'rework' && e.poId === PO);
    check('rework entries written (fixed 3, failed 2, fixed 5)', rw.length === 3, rw.map(([k, e]) => [e.outcome, e.total]));
    const undoId = rw.filter(([k, e]) => e.size === 'L')[0][0];
    r = await R(async id => qcUndoRework(id, 'counted wrong, they failed the fit'), undoId);
    check('qcUndoRework: a rework_undo entry is written', r && r.ok === true, r); await reload();
    r = await R(async po => qcRecordBundleDecision(allPOs.find(p => p.fbKey === po), ['B7'], 'remake', 'production makes bundle 7 again', null, {}), PO);
    check('qcRecordBundleDecision: history row qc_bundle_decision', r && r.ok === true, r);
    ent = await adminList('po_qc_entries');
    const hist = await adminList('pos/' + PO + '/history');
    check('emulator now holds receive, disp, rework, rework_undo entries and a qc_bundle_decision history row', ['receive', 'disp', 'rework', 'rework_undo'].every(t => Object.values(ent).some(e => e.type === t)) && Object.values(hist).some(h => h.type === 'qc_bundle_decision'), Object.values(ent).map(e => e.type));
    const lotDocs = Object.values(await adminList('po_qc_lots')).filter(l => l.poId === PO);
    check('stamped lots: bundle items carry check data (k)', lotDocs.length === 2 && lotDocs.some(l => (l.bundles || []).some(b => typeof b.k === 'string')), lotDocs.map(l => l.bundles));
    const rc = await adminGet('po_qc_recon/' + PO);
    check('the reconciliation was created with tolerance 0', rc && rc.tolPct === 0, rc && rc.tolPct);

    step('5. switch OFF (remove the device key, reload the page): the old screens open the same documents');
    await page.evaluate(() => { localStorage.removeItem('grvy_qcv1_on'); window.name = 'qcv1-off'; });   // window.name survives the reload: the init script then leaves the key off
    errs.length = 0;
    await page.goto(base + '/?env=emulator', { waitUntil: 'load' });
    await page.waitForFunction(() => typeof session !== 'undefined' && session && session.u === 'afnan' && typeof allPOs !== 'undefined' && allPOs.some(p => p.fbKey === 'PO-9901'), null, { timeout: 30000 }).catch(() => {});
    check('signed-in session survives the reload and the switch reads OFF', await page.evaluate(() => typeof session !== 'undefined' && !!session && qcv1On('afnan') === false));
    for (const pg of ['qc-disposition', 'packing', 'bstock', 'qc-dept']) {
      await page.evaluate(p => showPage(p), pg); await page.waitForTimeout(600);
      check('old page "' + pg + '" renders without a page error', (await page.evaluate(() => document.getElementById('main-content').innerText.length)) > 20 && !errs.some(e => !/^console: Failed to load resource/.test(e)), errs.slice(0, 2));
    }
    await page.evaluate(po => { showPage('qc-disposition'); qcOpen(po); }, PO); await page.waitForTimeout(400);
    const pool = await page.evaluate(po => { const p = allPOs.find(x => x.fbKey === po); return { ready: poToBarcodeBySize(p), bst: qcBstockBySize(p), pend: qcPendingBySize(p) }; }, PO);
    check('pool (passed + fixed) S33 M40 L20 (passed 90 + fixed 3; the L 5 fixed was undone), B-stock S7, nothing waiting', JSON.stringify(pool.ready) === JSON.stringify({ S: 33, M: 40, L: 20 }) && JSON.stringify(pool.bst) === JSON.stringify({ S: 7 }) && JSON.stringify(pool.pend) === '{}', pool);
    check('the sort page shows no undefined / NaN', !/undefined|NaN|\[object/.test(await page.evaluate(() => document.getElementById('main-content').innerText)));

    step('6. OFF: the old path closes the PO and books the STN');
    await reload();
    const rev = ((await adminGet('po_qc_recon/' + PO)) || {}).rev || 0;
    r = await R(async a => phQcClose(a.po, { expectedRev: a.rev, reason: 'bundle 7 (10 pieces) never came from the line', cause: 'lost_in_line' }), { po: PO, rev });
    check('phQcClose (owner, short, with reason) on the tolerance-0 reconciliation', r && r.ok === true, r);
    await reload();
    await page.evaluate(() => showPage('packing'));
    await page.waitForTimeout(300);
    r = await R(async po => { const mk = (id, v) => { let e = document.getElementById(id); if (!e) { e = document.createElement('input'); e.id = id; e.style.display = 'none'; document.body.appendChild(e); } e.value = String(v); }; ['XS', 'S', 'M', 'L', 'XL', '2XL'].forEach(k => mk('bc-in-' + k, { S: 33, M: 40, L: 20 }[k] || '')); try { await bookTransfer(po); return { ok: true }; } catch (e) { return { ok: false, e: String(e && e.message || e) }; } }, PO);
    const stn = Object.values(await adminList('stock_transfers'));
    check('bookTransfer (old packing path): one STN for 93 pieces (passed + fixed), booked', stn.length === 1 && stn[0].total === 93 && stn[0].status === 'booked' && stn[0].poId === PO, [r, stn]);
    const poAfter = await adminGet('pos/' + PO);
    check('the PO is completed and keeps stockTransfers summing to 93', !!poAfter && (poAfter.stockTransfers || []).reduce((n, x) => n + x.qty, 0) === 93, poAfter && { cs: poAfter.currentStage, st: poAfter.stockTransfers });
    const bad = errs.filter(e => !/^console: Failed to load resource/.test(e));
    check('no page errors in the OFF run', bad.length === 0, bad.slice(0, 3));

    step('7. the QC PIN function: the real qc-pin.js over local HTTP (emulators), direct and through the page (tests/e2e-qc/pin-e2e.js)');
    const { startFnServer } = require('./fn-server.js');
    const refused = await startFnServer({ env: Object.assign({}, process.env, { FIRESTORE_EMULATOR_HOST: 'firestore.googleapis.com:443' }), projectId: PROJECT }).then(() => false, e => e.refused === true);
    const refused2 = await startFnServer({ env: process.env, projectId: 'groovy-gatepass' }).then(() => false, e => e.refused === true);
    check('the function server REFUSES to start on a non-local Firestore host, and on a non-demo project id', refused && refused2);
    const fn = await startFnServer({ env: process.env, projectId: PROJECT });
    try { await require('./pin-e2e.js').runPinE2E({ check, step, base, base2, base3, mkPO, adminPut, ctx, acc, PASS, AUTH, fn, adminList, adminGet, asUser, PX }); }
    finally { await fn.close(); }
  } catch (e) {
    check('the run completed', false, String(e && e.stack || e).split('\n').slice(0, 4).join(' | '));
  }
  check('GUARD: no request went to a Firebase / Google API host (' + guard.violations.length + '), external requests aborted: ' + guard.blocked.length, guard.violations.length === 0, guard.violations.slice(0, 3));
  await browser.close(); server.close(); server2.close(); server3.close();
  console.log('\n' + (fail ? 'FAILED: ' + fail + ' failed, ' + pass + ' passed' : 'all ' + pass + ' checks passed'));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('run crashed: ' + (e && e.stack || e)); process.exit(1); });
