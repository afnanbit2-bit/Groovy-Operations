#!/usr/bin/env node
'use strict';
/* dev/emulator/isolation-proof.js: PROOF that the isolated run reaches nothing live.
     node dev/emulator/isolation-proof.js              normal app load + sign-in as the fake owner; PASSES only if no request
                                                       to a live Firebase / Google / Cloudinary / Netlify address was attempted
     node dev/emulator/isolation-proof.js --inject-live the same page, then DELIBERATELY calls 4 live addresses: this MUST FAIL
                                                       (exit 1, PROOF FAILED), showing the detector catches them (all still blocked)
   Needs: the emulators running (node dev/emulator/start.js) and seeded (node dev/emulator/seed.js --small),
   and the SDK cache (node dev/emulator/fetch-sdk.js). Exit 0 = pass, 1 = fail. */
const { launch } = require('./isolation');
const { start } = require('./serve');
const SELF = process.argv.includes('--inject-live');
const PASSWORD = 'Zq7!Kv3#Lm9$Local';
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const srv = await start(0);
  const base = 'http://localhost:' + srv.address().port;
  const iso = await launch();
  const page = await iso.context.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e.message).slice(0, 120)));
  let signedIn = false, envMode = null, emuBar = false;
  try {
    await page.goto(base + '/?env=emulator', { waitUntil: 'domcontentloaded' });
    envMode = await page.evaluate(() => window.__GV_ENV && window.__GV_ENV.mode);
    await page.waitForSelector('#l-user', { timeout: 20000 });
    await page.waitForFunction(() => typeof window.signInWithEmailAndPassword === 'function' || typeof signInWithEmailAndPassword === 'function', null, { timeout: 20000 }).catch(() => {});
    await page.fill('#l-user', 'afnan');
    await page.fill('#l-pass', PASSWORD);
    await page.click('#login-btn');
    await page.waitForFunction(() => typeof session !== 'undefined' && session && session.u === 'afnan', null, { timeout: 25000 }).then(() => { signedIn = true; }).catch(() => {});
    await sleep(2500);
    emuBar = await page.evaluate(() => !!document.getElementById('gv-env-bar'));
    if (SELF) {   // deliberate live calls, from inside the page: every one must be caught
      await page.evaluate(() => Promise.all([
        fetch('https://firestore.googleapis.com/v1/projects/groovy-gatepass/databases/(default)/documents/pos').catch(() => 0),
        fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=x', { method: 'POST' }).catch(() => 0),
        fetch('https://groovy-gatepass-default-rtdb.firebaseio.com/.json').catch(() => 0),
        fetch('https://res.cloudinary.com/x/image/upload/a.jpg').catch(() => 0)
      ]));
      await sleep(500);
    }
  } finally { await iso.close(); srv.close(); }
  const live = iso.report.liveAttempts, other = iso.report.attempts.filter(a => !a.live);
  console.log('app mode: ' + envMode + ' | emulator bar shown: ' + emuBar + ' | signed in as fake owner: ' + signedIn);
  console.log('Firebase SDK files served from local cache: ' + iso.report.servedFromCache.length);
  console.log('outside requests attempted and BLOCKED: ' + iso.report.attempts.length + ' (live Firebase/Google/Cloudinary/Netlify: ' + live.length + ')');
  live.forEach(a => console.log('  LIVE  ' + a.host + '  [' + a.how + ']  ' + a.url.slice(0, 90)));
  other.forEach(a => console.log('  other ' + a.host + '  [' + a.how + ']'));
  if (errs.length) console.log('page errors (info): ' + errs.slice(0, 3).join(' | '));
  const ok = live.length === 0 && envMode === 'emulator' && emuBar && signedIn;
  console.log(ok ? 'PROOF PASSED: normal load + sign-in made no request to any live address' : 'PROOF FAILED' + (live.length ? ': live address attempted' + (SELF ? ' (expected: --inject-live)' : '') : (!signedIn ? ': could not sign in (not an isolation failure; check emulators/seed)' : ': app not in emulator mode')));
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error('ERROR', e.message); process.exit(1); });
