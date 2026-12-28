#!/usr/bin/env node
// tools/testcopy/pages.mjs: open the test copy's pages in real Chromium as the owner and say which render content, which are empty or erroring.
//   node tools/testcopy/pages.mjs [--shots=/some/dir/] [--only=app|portal] [--user=abbas --nav] [--pages=a,b] [--routes=a,b]      (the test copy must already be running: npm run testcopy)
// Needs Playwright (preinstalled in the cloud sandbox; skipped otherwise). Outbound requests to anything but localhost are aborted.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { PORTS, TEST_PASSWORD } from './lib.mjs';

const arg = k => (process.argv.find(a => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=');
const shots = arg('shots'), only = arg('only'), user = arg('user') || 'afnan';
let chromium; try { chromium = createRequire(import.meta.url)('playwright').chromium; } catch (_) { chromium = createRequire('/opt/node22/lib/node_modules/')('playwright').chromium; }
const BASE = `http://localhost:${PORTS.web}`;
let APP = (arg('pages') ? arg('pages').split(",") : ['dashboard', 'po-registry', 'store-dashboard', 'gatepass', 'ma-overview', 'ma-money', 'ma-out', 'ma-parties', 'ma-ledger', 'ma-close', 'qc-dept', 'qc-disposition', 'bstock', 'packing',
  'mkt-creators', 'mkt-dispatches', 'mkt-paid-pr', 'mkt-reports', 'hrm-employees', 'attendance', 'hrm-payroll', 'hrm-leave', 'hrm-exits', 'hrm-advances', 'hrm-loans', 'hrm-policy']);
let PORTAL = (arg('routes') ? arg('routes').split(',') : ['home', 'my-profile', 'my-team', 'signup-requests', 'leave', 'leave-self', 'att-requests', 'shift-requests', 'payslips', 'advances', 'kiosk-requests', 'announcements', 'notifications', 'attendance', 'checkins',
  'shift-timings', 'holidays', 'overtime', 'reports', 'openings', 'candidates', 'interviews', 'onboarding', 'employees', 'departments', 'exits', 'loans', 'piece-rates', 'policy', 'policy-log', 'payroll']);
const BAD = /No [a-z ]{3,30} (yet|here)|Nothing (here|to show|yet|in this tab)|Nobody|not switched on|Missing or insufficient|needs rules|could not be read|did not load|is for Afnan and Ammar|nothing to show|No data|Not found|denied|went wrong/i;

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, r => r.abort());
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e.message).slice(0, 120)));
if (shots) fs.mkdirSync(shots, { recursive: true });
await p.goto(BASE + '/'); await p.waitForSelector('#l-user', { timeout: 30000 });
await p.fill('#l-user', user); await p.fill('#l-pass', TEST_PASSWORD); await p.click('#login-btn');
await p.waitForFunction(() => typeof session !== 'undefined' && session && session.u, null, { timeout: 30000 });
await p.waitForTimeout(2500);
const rows = [];
// --nav: visit what THIS login can see instead of the owner's fixed list (app pages from the showPage links on screen; portal routes from its sidebar links)
if (process.argv.includes('--nav')) {
  APP = (await p.evaluate(() => { const s = new Set(); document.querySelectorAll('[onclick]').forEach(e => { const m = /showPage\('([^']+)'/.exec(e.getAttribute('onclick') || ''); if (m) s.add(m[1]); }); return [...s]; })).filter(x => x !== 'profile');
}
const report = async (kind, name, shotName) => {
  await p.waitForTimeout(3500);
  const lock = await p.$('#ma-lock-pw'); if (lock) { await lock.fill(TEST_PASSWORD); await p.keyboard.press('Enter'); await p.waitForTimeout(3500); }
  const t = await p.evaluate(() => (document.querySelector('#main-content') || document.querySelector('main') || document.querySelector('.pgw') || document.body).innerText.replace(/\s+/g, ' ').trim());
  const bad = (t.match(BAD) || [])[0] || '';
  rows.push({ kind, name, chars: t.length, flag: bad, head: t.slice(0, 90) });
  if (shots) await p.screenshot({ path: `${shots}${shotName}.png` });
};
if (only !== 'portal' && !arg('routes')) for (const id of APP) { errs.length = 0; await p.evaluate(i => window.showPage(i), id); await report('app', id, 'app-' + id); if (errs.length) rows[rows.length - 1].err = errs[0]; }
if (only !== 'app') {
  await p.goto(BASE + '/hrm/'); await p.waitForTimeout(5000);
  if (process.argv.includes('--nav')) {
    PORTAL = await p.evaluate(() => { const s = new Set(['home']); document.querySelectorAll('a[href]').forEach(a => { const m = /^\/hrm\/([a-z0-9-]+)\/?$/.exec(a.getAttribute('href') || ''); if (m) s.add(m[1]); }); return [...s]; });
  }
  for (const r of PORTAL) { errs.length = 0; await p.goto(`${BASE}/hrm/${r}`); await report('portal', r, 'hrm-' + r); if (errs.length) rows[rows.length - 1].err = errs[0]; }
}
for (const r of rows) console.log(`${r.kind.padEnd(6)} ${r.name.padEnd(16)} ${String(r.chars).padStart(5)} ${r.flag ? 'FLAG(' + r.flag + ') ' : ''}${r.err ? 'ERR(' + r.err + ') ' : ''}| ${r.head}`);
await b.close();
