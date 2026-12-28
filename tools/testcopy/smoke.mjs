#!/usr/bin/env node
// tools/testcopy/smoke.mjs: boots the whole test copy and checks it. Exit 0 = all good, 1 = a check failed, 2 = could not start.
//   node tools/testcopy/smoke.mjs [--browser] [--keep]
// Checks: refuses to start next to a live credential; seed counts in both databases + auth + rtdb; sign-in (owner, worker);
// one rules DENY per database and for the realtime database (and an ALLOW, so a deny is not just "everything is closed");
// functions: signup-status, act-as, hrm-session, and a stub answers "disabled in test copy"; the app page is served in emulator mode.
// --browser adds a real-Chromium sign-in (needs Playwright; skipped, and said so, when it is not installed); with --portal the HRM
// portal is built too (tools/testcopy/portal.mjs, needs `npm ci` of hrm-portal once) and opened as the owner.
// CI-ready: no secrets, no network beyond 127.0.0.1 (plus the one-time install of firebase-tools), nothing outside tools/testcopy/.run.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { md5, HERE, HOST, PORTS, PROJECT, HRM_DB, TEST_PASSWORD, ownerHdr, fsRest, refuseIfLive, waitForPort } from './lib.mjs';
import { startTestCopy } from './start.mjs';

const args = new Set(process.argv.slice(2));
let failed = 0, passed = 0;
const check = (name, ok, detail) => { if (ok) { passed++; console.log('  ok   ' + name); } else { failed++; console.log('  FAIL ' + name + (detail !== undefined ? '   -> ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 240) : '')); } };

const idToken = async email => { const r = await fetch(`http://${HOST}:${PORTS.auth}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=x`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: TEST_PASSWORD, returnSecureToken: true }) }); const j = await r.json(); return j.idToken || null; };
const list = async (db, col, hdr) => { const r = await fetch(fsRest(db, col) + '?pageSize=500', { headers: hdr }); const j = await r.json(); return { status: r.status, n: (j.documents || []).length }; };
const FN = n => `http://${HOST}:${PORTS.web}/.netlify/functions/${n}`;

async function main() {
  console.log('smoke: the guard');
  const g = spawnSync(process.execPath, [path.join(HERE, 'start.mjs'), '--no-seed'], { env: { PATH: process.env.PATH, FIREBASE_TOKEN: 'not-a-real-token' }, encoding: 'utf8', timeout: 20000 });
  check('start.mjs refuses to start when a live-looking credential is set (exit 2)', g.status === 2 && /refusing to start/.test(g.stderr || ''), { status: g.status, err: (g.stderr || '').slice(0, 120) });
  const g2 = spawnSync(process.execPath, [path.join(HERE, 'start.mjs'), '--no-seed'], { env: { PATH: process.env.PATH, GCLOUD_PROJECT: 'groovy-gatepass' }, encoding: 'utf8', timeout: 20000 });
  check('...and when a project id that is not demo-* is set', g2.status === 2, g2.status);
  refuseIfLive();

  let h;
  try { h = await startTestCopy({ quiet: true, portal: args.has('--portal') }); } catch (e) { console.error('smoke: could not start the test copy:', e.message || e); return 2; }
  try {
    console.log('smoke: rules');
    const man = JSON.parse(fs.readFileSync(path.join(HERE, 'rules-live', 'MANIFEST.json'), 'utf8')), rl = h.rulesLoaded || {};
    for (const db of ['(default)', 'hrm-db']) {
      const onDisk = md5(fs.readFileSync(path.join(HERE, 'rules-live', man[db].file), 'utf8'));
      check(`${db}: the loaded ruleset is the LIVE text (md5 ${man[db].md5}, from the live ledger) and it is what was sent to the emulator`, rl.mode === 'live' && rl[db] && rl[db].md5 === man[db].md5 && onDisk === man[db].md5, { mode: rl.mode, loaded: rl[db] && rl[db].md5, manifest: man[db].md5, onDisk });
    }
    console.log('smoke: seed');
    const nPos = await list('(default)', 'pos', ownerHdr), nGp = await list('(default)', 'gatepasses', ownerHdr), nStore = await list('(default)', 'store_items', ownerHdr);
    const nEmpD = await list('(default)', 'employees', ownerHdr), nEmpH = await list(HRM_DB, 'employees', ownerHdr), nSlipH = await list(HRM_DB, 'payslips', ownerHdr);
    check('(default): 8 POs (5 classic + 3 at QC), 3 gate passes, 6 store items', nPos.n === 8 && nGp.n === 3 && nStore.n === 6, [nPos, nGp, nStore]);
    check('26 employees in (default) and in hrm-db (10 invented staff + one record per other sign-in), 52 payslips in hrm-db (10 draft, 7 paid, 3 unpaid November, 2 paid for each of the 16 sign-in records)', nEmpD.n === 26 && nEmpH.n === 26 && nSlipH.n === 52, [nEmpD, nEmpH, nSlipH]);
    // depth: every collection the new screens read, counted in the database the app reads it from (rows: [db, collection, expected count])
    const depth = [['(default)', 'ma_journal', 20], ['(default)', 'ma_transfer', 2], ['(default)', 'ma_counts', 1], ['(default)', 'ma_cpr', 1], ['(default)', 'ma_collection', 1], ['(default)', 'ma_parties', 8], ['(default)', 'ma_items', 4], ['(default)', 'ma_commitments', 3], ['(default)', 'ma_audit', 25],
      ['(default)', 'po_qc_recon', 2], ['(default)', 'po_qc_lots', 4], ['(default)', 'bstock_items', 2], ['(default)', 'bstock_cartons', 1], ['(default)', 'po_qc_entries', 4], ['(default)', 'scoring_config', 1], ['(default)', 'store_transactions', 16], ['(default)', 'fulfillment_reports', 30],
      ['(default)', 'creators', 5], ['(default)', 'dispatches', 4], ['(default)', 'paid_pr_requests', 3], ['(default)', 'discount_codes', 1], ['(default)', 'signup_requests', 3],
      [HRM_DB, 'leave_requests', 5], [HRM_DB, 'announcements', 4], [HRM_DB, 'job_openings', 7], [HRM_DB, 'job_applicants', 8], [HRM_DB, 'interviews', 7], [HRM_DB, 'onboarding_tasks', 4], [HRM_DB, 'employee_exits', 2], [HRM_DB, 'kiosk_requests', 2], [HRM_DB, 'shift_requests', 4],
      [HRM_DB, 'attendance_requests', 3], [HRM_DB, 'overtime_approvals', 4], [HRM_DB, 'pay_rates', 3], [HRM_DB, 'loans', 4], [HRM_DB, 'loan_limits', 10], [HRM_DB, 'policy_change_log', 3]];
    const got = [];
    for (const [db, c, n] of depth) { const r = await list(db, c, ownerHdr); if (r.n !== n) got.push(`${db}/${c}: ${r.n} (want ${n})`); }
    check(`seed depth: ${depth.length} collections for Master Accounts, QC, marketing, sign-ups and the HRM portal hold the expected counts`, got.length === 0, got);
    const pol = await (await fetch(fsRest(HRM_DB, 'hrm_policies/main'), { headers: ownerHdr })).json();
    const on = ['leaveActive', 'exitActive', 'overtimeActive', 'shiftTemplatesActive'].filter(k => pol.fields && pol.fields[k] && pol.fields[k].booleanValue === true);
    check('HRM policy switches are ON in the seed (leave, exit, overtime, shift templates)', on.length === 4, on);
    const att = await (await fetch(`http://${HOST}:${PORTS.database}/attendance/live.json?ns=${PROJECT}`, { headers: ownerHdr })).json();
    check('rtdb: 22 people on attendance/live (10 staff + 12 sign-ins with a device id)', att && Object.keys(att).length === 22, att && Object.keys(att).length);
    const owner = await idToken('afnan@groovy.op'), worker = await idToken('abbas@groovy.op');
    check('auth: afnan (owner) and abbas (worker) sign in with the test password', !!owner && !!worker);
    const wrong = await fetch(`http://${HOST}:${PORTS.auth}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=x`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'afnan@groovy.op', password: 'wrong-password-123!', returnSecureToken: true }) });
    check('auth: a wrong password is refused', wrong.status === 400, wrong.status);

    console.log('smoke: rules (one deny per database, and the matching allow)');
    const bearer = t => ({ Authorization: 'Bearer ' + t });
    const u1 = await fetch(fsRest('(default)', 'pos/PO-121')), u2 = await fetch(fsRest(HRM_DB, 'employees/emp001'));
    check('(default): an unauthenticated read of pos/PO-121 is refused (403)', u1.status === 403, u1.status);
    check('hrm-db: an unauthenticated read of employees/emp001 is refused (403)', u2.status === 403, u2.status);
    const o1 = await fetch(fsRest('(default)', 'pos/PO-121'), { headers: bearer(owner) }), o2 = await fetch(fsRest(HRM_DB, 'employees/emp001'), { headers: bearer(owner) });
    check('(default) and hrm-db: the owner reads the same documents (200)', o1.status === 200 && o2.status === 200, [o1.status, o2.status]);
    const patch = (db, doc, field, tok) => fetch(fsRest(db, doc) + '?updateMask.fieldPaths=' + field, { method: 'PATCH', headers: Object.assign({ 'content-type': 'application/json' }, bearer(tok)), body: JSON.stringify({ fields: { [field]: { stringValue: 'smoke' } } }) });
    const w1 = await patch('(default)', 'employees/emp001', 'department', worker), w2 = await patch(HRM_DB, 'employees/emp001', 'department', worker);
    check('(default): a worker may not change an employee record (403)', w1.status === 403, w1.status);
    check('hrm-db: a worker may not change an employee record (403)', w2.status === 403, w2.status);
    const r1 = await fetch(`http://${HOST}:${PORTS.database}/attendance/live.json?ns=${PROJECT}`), r2 = await fetch(`http://${HOST}:${PORTS.database}/attendance/live.json?ns=${PROJECT}&auth=${owner}`);
    check('rtdb: attendance is refused without sign-in and read with it', r1.status === 401 && r2.status === 200, [r1.status, r2.status]);

    console.log('smoke: app and functions');
    const page = await (await fetch(`http://${HOST}:${PORTS.web}/`)).text();
    check('the app page is served with the emulator switch on, and the live config untouched in the file', /gv-env','emulator'/.test(page) && /js\/env\.js/.test(page));
    const ss = await fetch(FN('signup-status')); const ssj = await ss.json();
    check('function signup-status answers {open:true}', ss.status === 200 && ssj.open === true, ssj);
    const ao = await fetch(FN('act-as'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'list', idToken: owner }) }); const aoj = await ao.json();
    check('function act-as (owner, action list) returns the 26 employees', ao.status === 200 && aoj.ok === true && (aoj.employees || []).length === 26, { s: ao.status, n: (aoj.employees || []).length });
    const aw = await fetch(FN('act-as'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'list', idToken: worker }) });
    check('function act-as refuses a worker (403)', aw.status === 403, aw.status);
    const hs = await fetch(FN('hrm-session'), { method: 'POST', headers: bearer(owner) }); const hsj = await hs.json();
    check('function hrm-session gives the owner a cookie (200, role owner)', hs.status === 200 && hsj.role === 'owner' && /hrm_gate=/.test(hs.headers.get('set-cookie') || ''), { s: hs.status, hsj });
    const st = await fetch(FN('shopify-catalog-sync')); const stj = await st.json();
    check('a Shopify function is stubbed: 503 "disabled in test copy"', st.status === 503 && /disabled in test copy/.test(stj.error), stj);
    const sr = await fetch(FN('signup-request'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Imran Test', machineId: '501', cnicLast6: '000000', mobile: '03000001000' }) });
    const sreq = await list('(default)', 'signup_requests', ownerHdr);
    check('function signup-request stores one more pending request in the emulator (3 seeded + 1)', sr.status === 200 && sreq.n === 4, { s: sr.status, n: sreq.n });

    if (args.has('--browser')) {
      console.log('smoke: browser');
      let chromium = null;
      try { chromium = createRequire(import.meta.url)('playwright').chromium; } catch (_) { try { chromium = createRequire('/opt/node22/lib/node_modules/')('playwright').chromium; } catch (__) { /* none */ } }
      if (!chromium) console.log('  skip browser sign-in: Playwright is not installed here');
      else {
        const b = await chromium.launch();
        for (const [u, role] of [['afnan', 'owner'], ['abbas', 'worker']]) {
          const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } }), p = await ctx.newPage();
          await p.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, r => r.abort());
          await p.goto(`http://localhost:${PORTS.web}/`);
          await p.waitForSelector('#l-user', { timeout: 30000 });
          await p.fill('#l-user', u); await p.fill('#l-pass', TEST_PASSWORD); await p.click('#login-btn');
          const ok = await p.waitForFunction(() => typeof session !== 'undefined' && session && session.u, null, { timeout: 30000 }).then(() => p.evaluate(() => session.u + '/' + session.role)).catch(() => null);
          check(`browser: ${u} signs in to the app (${role})`, ok === u + '/' + role, ok);
          if (args.has('--portal') && u === 'afnan') {
            await p.goto(`http://localhost:${PORTS.web}/hrm/`);
            const txt = await p.waitForFunction(() => /People\s*26\s*Employees on file/.test(document.body.innerText) ? document.body.innerText : null, null, { timeout: 40000 }).then(h => h.jsonValue()).catch(() => null);
            check('browser: the HRM portal opens for the owner (cookie via hrm-session) and counts 26 employees', !!txt && /People\s*26\s*Employees on file/.test(txt), (txt || '').slice(0, 120));
            // the thin spots of Dec 2026: overtime days waiting, the owner's own payslips
            await p.goto(`http://localhost:${PORTS.web}/hrm/overtime`);
            const ot = await p.waitForFunction(() => /Waiting for approval[\s\S]{0,40}?([1-9]\d*) days?/.test(document.body.innerText) ? document.body.innerText : null, null, { timeout: 40000 }).then(h => h.jsonValue()).catch(() => null);
            check('browser: the portal Overtime queue shows days waiting for approval', !!ot, (ot || '').slice(0, 160));
            await p.goto(`http://localhost:${PORTS.web}/hrm/payslips`);
            const ps = await p.waitForFunction(() => /Payslip History[\s\S]*PKR 150,000/.test(document.body.innerText) ? document.body.innerText : null, null, { timeout: 40000 }).then(h => h.jsonValue()).catch(() => null);
            check("browser: the owner's own Payslips page lists their payslips (login linked to an employee record)", !!ps, (ps || '').slice(0, 160));
          }
          await ctx.close();
        }
        await b.close();
      }
    }
  } finally { await h.stop(); }
  console.log(`\nsmoke: ${passed} passed, ${failed} failed`);
  return failed ? 1 : 0;
}
main().then(c => { setTimeout(() => process.exit(c), 500); }, e => { console.error('smoke crashed:', e); process.exit(2); });
