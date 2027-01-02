/* tests/e2e-qc/pin-e2e.js: the QC PIN and stations, end to end on the LOCAL emulators (called by run.js, step 7). Emulator only; the guards of run.js / fn-server.js apply.
   The REAL netlify/functions/qc-pin.js runs in a child process behind a local HTTP server (tests/e2e-qc/fn-server.js): real firebase-admin on the Auth + Firestore
   emulators, throwaway service account and stamp secret, made-up logins. Requests go two ways:
     DIRECT   node fetch -> the local server (Authorization: Bearer + JSON body, POST);
     BROWSER  the real js/qc-v1-pin.js client (qcv1GetPin, qcv1PinAdmin) running in Chromium; a Playwright route fulfils /.netlify/functions/qc-pin by proxying to the server.
   Step 7i types the station logins (qcteam, packing) into the real login form. In 7a-7e (not 7h/7i) what is NOT real: the station logins are not typed into the login form: the page's `session.u` is set by the test and the ID token (a real emulator token for that
   account) is passed through the client's `idToken` test seam; the keypad (askPin) is a fake that returns the PIN the test chose. Stamps are verified in node with
   core.verifyStamp (no endpoint verifies a stamp yet); the browser writers' check (qcv1Who) is exercised in Chromium.
   Exported: runPinE2E(h). h = {check, step, base, ctx, acc, PASS, AUTH, fn, adminList, asUser}. */
'use strict';
const crypto = require('crypto'), path = require('path');
const core = require(path.join(__dirname, '..', '..', 'netlify', 'lib', 'qc-pin-core.js'));

const E = { haris: 'zCuTdnXxgp0LfQbWZ2d8', rida: 'rYUYvHOW5d99nCQUTFYI', usman: '1ATslTw0wPhTANjZXrRo', shahmeer: 'qtfh2MUMV0n0L8elTr4f', faizan: 'EgngetnoSn4o5lX0o6sa', basit: '23emq8kecqo1G7P7eO68' };
const b64u = o => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function runPinE2E(h) {
  const { check, step, base, ctx, acc, AUTH, fn, adminList, asUser } = h;
  const rnd = () => String(crypto.randomInt(100000, 999999));
  const used = new Set(), uniq = () => { let p; do { p = rnd(); } while (used.has(p) || core.obviousPin(p)); used.add(p); return p; };
  const PIN = { faizan: uniq(), basit: uniq(), haris: uniq(), rida: uniq(), shahmeer: uniq(), newFaizan: uniq(), wrong: uniq(), wrong2: uniq() };
  const tok = u => acc[u].idToken;
  const call = (u, body) => fn.post(Object.assign({ idToken: tok(u) }, body));
  const consoleLines = [];

  step('7a. the function server (real qc-pin.js, child process, emulators) and DIRECT requests');
  check('the server answers POST on /.netlify/functions/qc-pin and refuses other paths', (await fetch(fn.url.replace('/qc-pin', '/other'), { method: 'POST', body: '{}' })).status === 404);
  let r = await fetch(fn.url, { method: 'GET' });
  check('GET is 405', r.status === 405);
  check('no token: 401', (await fn.post({ action: 'status' })).status === 401);
  check('a junk token: 401', (await fn.post({ idToken: 'not.a.token', action: 'status' })).status === 401);
  check('people: the QC manager gets exactly {employeeId, displayName, role, station} for the 6 roster people', await (async () => {
    const x = await call('shahmeer', { action: 'people' });
    return x.status === 200 && x.body.people.length === 6 && x.body.people.every(p => Object.keys(p).sort().join() === 'displayName,employeeId,role,station') && JSON.stringify(x.body.people) === JSON.stringify(core.peopleRows());
  })());
  check('people: ops manager and owner may read it too', (await call('mustafa', { action: 'people' })).status === 200 && (await call('afnan', { action: 'people' })).status === 200);
  for (const a of ['people', 'status']) check('the Packing station cannot ' + a + ' (403)', (await call('packing', { action: a })).status === 403);
  check('the Packing station cannot set a PIN (403)', (await call('packing', { action: 'set', employeeId: E.faizan, pin: PIN.faizan })).status === 403);
  check('the Packing station cannot reset a PIN (403)', (await call('packing', { action: 'reset', employeeId: E.faizan })).status === 403);
  check('the QC Team station cannot people / status / set / reset (403)', (await Promise.all([{ action: 'people' }, { action: 'status' }, { action: 'set', employeeId: E.haris, pin: PIN.haris }, { action: 'reset', employeeId: E.haris }].map(b => call('qcteam', b)))).every(x => x.status === 403));
  check('a checker (haris) cannot set, reset or list (403)', (await Promise.all([{ action: 'people' }, { action: 'status' }, { action: 'set', employeeId: E.rida, pin: PIN.rida }, { action: 'reset', employeeId: E.rida }].map(b => call('haris', b)))).every(x => x.status === 403));
  check('the view-only QA login is refused (403)', (await call('claude', { action: 'people' })).status === 403);

  step('7b. set, verify, wrong tries, lock, reset (DIRECT)');
  check('QC manager sets faizan (packer), basit (packer), haris and rida (checkers)', (await Promise.all([['faizan', PIN.faizan], ['basit', PIN.basit], ['haris', PIN.haris], ['rida', PIN.rida]].map(([k, p]) => call('shahmeer', { action: 'set', employeeId: E[k], pin: p })))).every(x => x.status === 200));
  check('the QC manager cannot set or reset their OWN PIN (403)', (await call('shahmeer', { action: 'set', employeeId: E.shahmeer, pin: PIN.shahmeer })).status === 403 && (await call('shahmeer', { action: 'reset', employeeId: E.shahmeer })).status === 403);
  check('the Operations Manager sets the QC manager PIN; an owner sets it again; a PIN is 4 to 6 digits', (await call('mustafa', { action: 'set', employeeId: E.shahmeer, pin: PIN.shahmeer })).status === 200 && (await call('afnan', { action: 'set', employeeId: E.shahmeer, pin: PIN.shahmeer })).status === 200 && (await call('afnan', { action: 'set', employeeId: E.shahmeer, pin: '12' })).status === 400);
  r = await call('packing', { action: 'verify', employeeId: E.faizan, pin: PIN.faizan });
  let stamp = r.body && r.body.stamp, sp = stamp && core.verifyStamp(stamp, fn.secret, Date.now());
  check('verify OK: 200 and a stamp that verifies with the test secret ({employeeId, name, role, station, iat, exp}, 5 minutes)', r.status === 200 && !!sp && sp.employeeId === E.faizan && sp.name === 'Faizan' && sp.role === 'packing' && sp.station === 'packing' && sp.exp - sp.iat === 300000, r.body);
  const pinsNow = () => adminList('qc_pins');
  r = await call('packing', { action: 'verify', employeeId: E.faizan, pin: PIN.wrong });
  check('wrong PIN: 401 code wrong, and the stored count goes to 1', r.status === 401 && r.body.code === 'wrong' && (await pinsNow())[E.faizan].fails === 1, r.body);
  r = await call('packing', { action: 'verify', employeeId: E.faizan, pin: PIN.faizan });
  check('the right PIN does NOT clear the count of wrong tries (review 3, finding 8)', r.status === 200 && (await pinsNow())[E.faizan].fails === 1);
  const codes = []; for (let i = 0; i < 5; i++) codes.push((await call('packing', { action: 'verify', employeeId: E.faizan, pin: PIN.wrong })).status);
  check('five more wrong tries: the count was 1 (kept across the right PIN), so 401 x4 then 423 (locked for 15 minutes) at the 6th wrong try overall', codes.join() === '401,401,401,401,423', codes);
  r = await call('packing', { action: 'verify', employeeId: E.faizan, pin: PIN.faizan });
  const rec = (await pinsNow())[E.faizan];
  check('locked: the RIGHT PIN is refused (423), no stamp, lockedAt is stored', r.status === 423 && r.body.code === 'locked' && !r.body.stamp && typeof rec.lockedAt === 'number');
  check('a checker cannot unlock (403); the Packing station cannot (403)', (await call('haris', { action: 'reset', employeeId: E.faizan })).status === 403 && (await call('packing', { action: 'reset', employeeId: E.faizan })).status === 403);
  check('the QC manager resets: lock and count cleared, PIN blanked', (await call('shahmeer', { action: 'reset', employeeId: E.faizan })).status === 200 && await (async () => { const d = (await pinsNow())[E.faizan]; return d.lockedAt === null && d.lockUntil === null && d.fails === 0 && d.tries.length === 0 && d.hash === ''; })());
  check('after the reset there is no PIN (409 no_pin), then the manager sets a new one and it works', (await call('packing', { action: 'verify', employeeId: E.faizan, pin: PIN.faizan })).status === 409 && (await call('shahmeer', { action: 'set', employeeId: E.faizan, pin: PIN.newFaizan })).status === 200 && (await call('packing', { action: 'verify', employeeId: E.faizan, pin: PIN.newFaizan })).status === 200 && (await call('packing', { action: 'verify', employeeId: E.faizan, pin: PIN.faizan })).status === 401);

  step('7c. wrong role, acting token, stamps (DIRECT)');
  check('the Packing login cannot verify a QC checker (haris does not work under it): 403', (await call('packing', { action: 'verify', employeeId: E.haris, pin: PIN.haris })).status === 403);
  check('the QC Team login cannot verify a packer (faizan does not work under it): 403', (await call('qcteam', { action: 'verify', employeeId: E.faizan, pin: PIN.newFaizan })).status === 403);
  check('TRANSITION (personal logins): haris on his own login verifies HIMSELF (200) and nobody else (Rida, Faizan: 403); faizan on his own login verifies himself only (Haris, Basit: 403)', await (async () => {
    const x = [await call('haris', { action: 'verify', employeeId: E.haris, pin: PIN.haris }), await call('haris', { action: 'verify', employeeId: E.rida, pin: PIN.rida }), await call('haris', { action: 'verify', employeeId: E.faizan, pin: PIN.newFaizan }),
      await call('faizan', { action: 'verify', employeeId: E.faizan, pin: PIN.newFaizan }), await call('faizan', { action: 'verify', employeeId: E.haris, pin: PIN.haris }), await call('faizan', { action: 'verify', employeeId: E.basit, pin: PIN.basit })].map(y => y.status);
    return x.join() === '200,403,403,200,403,403';
  })());
  check('a person off the roster: 400', (await call('qcteam', { action: 'verify', employeeId: 'EMP-NOT-ON-LIST', pin: PIN.haris })).status === 400);
  // an "act as" token: a custom token carrying actAs / actAsExp / actId (the Auth emulator accepts an unsigned custom token)
  const custom = b64u({ alg: 'none', typ: 'JWT' }) + '.' + b64u({ aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit', iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3000, iss: 'firebase-auth-emulator@example.com', sub: 'firebase-auth-emulator@example.com', uid: acc.qcteam.localId, claims: { actAs: acc.afnan.localId, actAsExp: Date.now() + 600000, actId: 'E2E' } }) + '.';
  const sw = await (await fetch('http://' + AUTH + '/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: custom, returnSecureToken: true }) })).json();
  const claims = sw.idToken ? JSON.parse(Buffer.from(sw.idToken.split('.')[1], 'base64').toString('utf8')) : {};
  if (claims.actAs) {
    const x = await fn.post({ idToken: sw.idToken, action: 'verify', employeeId: E.haris, pin: PIN.haris });
    check('an ACT-AS token (real emulator ID token with actAs claims) is refused: 403, no stamp', x.status === 403 && !x.body.stamp, x.body);
    check('... for people / set / reset too', (await Promise.all(['people', 'status', 'reset'].map(a => fn.post({ idToken: sw.idToken, action: a, employeeId: E.haris })))).every(y => y.status === 403));
  } else check('act-as token: the emulator did NOT carry the claims (NOT COVERED)', false, claims);
  const T0 = Date.now();
  const fresh = core.signStamp({ employeeId: E.faizan, name: 'Faizan', role: 'packing', station: 'packing', iat: T0, exp: T0 + 300000 }, fn.secret);
  const old = core.signStamp({ employeeId: E.faizan, name: 'Faizan', role: 'packing', station: 'packing', iat: T0 - 600000, exp: T0 - 300000 }, fn.secret);
  const [pt, sg] = fresh.split('.');
  const forgedPart = b64u({ employeeId: E.shahmeer, name: 'Shahmeer', role: 'qc_manager', station: 'packing', iat: T0, exp: T0 + 300000 });
  check('server-side stamp check (core.verifyStamp, the function the server uses): a fresh stamp verifies', core.verifyStamp(fresh, fn.secret, T0) !== null);
  check('an EXPIRED stamp (crafted with the test secret) is refused', core.verifyStamp(old, fn.secret, T0) === null);
  check('a TAMPERED payload (same signature) is refused', core.verifyStamp(forgedPart + '.' + sg, fn.secret, T0) === null);
  check('a flipped signature is refused; a stamp signed with another secret is refused', core.verifyStamp(pt + '.' + sg.slice(0, -2) + (sg.slice(-2) === 'AA' ? 'BB' : 'AA'), fn.secret, T0) === null && core.verifyStamp(core.signStamp({ employeeId: E.faizan, name: 'Faizan', role: 'packing', station: 'packing', iat: T0, exp: T0 + 300000 }, crypto.randomBytes(24).toString('hex')), fn.secret, T0) === null);

  step('7d. the REAL client helper in Chromium (js/qc-v1-pin.js), its requests proxied by a Playwright route to the local function server');
  const pp = await ctx.newPage();
  let proxied = 0; const sentBodies = [];
  pp.on('console', m => consoleLines.push(m.text())); pp.on('pageerror', e => consoleLines.push(String(e.message || e)));
  await pp.route('**/.netlify/functions/qc-pin', async route => {
    const q = route.request(); proxied++;
    const x = await fetch(fn.url, { method: q.method(), headers: { 'Content-Type': 'application/json' }, body: q.postData() || undefined });
    const text = await x.text();
    await route.fulfill({ status: x.status, contentType: 'application/json', body: text });
  });
  await pp.goto(base + '/?env=emulator', { waitUntil: 'load' });
  await pp.waitForFunction(() => typeof qcv1GetPin === 'function' && typeof qcv1PinAdmin === 'object' && typeof qcv1Who === 'function', null, { timeout: 30000 });
  const asLogin = async u => { await pp.evaluate(x => { session = { u: x, name: x, uid: 'e2e-' + x }; qcv1ForgetPins(); }, u); };
  const get = (u, employeeId, pin, opts) => pp.evaluate(async a => qcv1GetPin({ employeeId: a.employeeId, idToken: a.token, askPin: async () => ({ employeeId: a.employeeId, pin: a.pin }), now: a.now }), Object.assign({ employeeId, pin, token: tok(u), now: undefined }, opts || {}));
  const adm = (u, code) => pp.evaluate(async a => { const o = { idToken: a.token }; return eval(a.code.replace('OPTS', 'o')); }, { token: tok(u), code });
  await asLogin('packing');
  const n0 = proxied;
  let g = await get('packing', E.faizan, PIN.newFaizan);
  const hStamp = g.pin && g.pin.stamp;
  check('Chromium: qcv1GetPin (packing login, right PIN) -> {ok, stamp}; the request went through the proxy to the real function', g.ok === true && !!hStamp && proxied === n0 + 1 && core.verifyStamp(hStamp, fn.secret, Date.now()) !== null, g);
  g = await get('packing', E.faizan, PIN.newFaizan);
  check('... a second call for the same person goes to the server again (nothing is cached)', g.ok === true && g.cached === undefined && proxied === n0 + 2);
  await asLogin('packing');
  g = await get('packing', E.basit, PIN.wrong);
  check('Chromium: a wrong PIN -> code wrong, plain sentence', g.ok === false && g.code === 'wrong' && /Wrong PIN/.test(g.error), g);
  const codes2 = []; for (let i = 0; i < 5; i++) { const y = await get('packing', E.basit, PIN.wrong2); codes2.push(y.code); }
  check('Chromium: wrong tries 2-5 are wrong, the 6th wrong try (counted from the first, inside 15 minutes) locks for 15 minutes', codes2.join() === 'wrong,wrong,wrong,wrong,locked', codes2);
  g = await get('packing', E.basit, PIN.basit);
  check('Chromium: locked -> the RIGHT PIN is refused with code locked', g.ok === false && g.code === 'locked', g);
  await asLogin('shahmeer');
  let a2 = await adm('shahmeer', 'qcv1PinAdmin.reset("' + E.basit + '",OPTS)');
  check('Chromium: the QC manager resets it (qcv1PinAdmin.reset) -> ok', a2.ok === true, a2);
  await asLogin('packing');
  g = await get('packing', E.basit, PIN.basit);
  check('Chromium: after the reset there is no PIN -> code no_pin', g.ok === false && g.code === 'no_pin', g);
  await asLogin('shahmeer');
  a2 = await adm('shahmeer', 'qcv1PinAdmin.set("' + E.basit + '","' + PIN.basit + '",OPTS)');
  check('Chromium: qcv1PinAdmin.set -> ok and the reply does not contain the PIN', a2.ok === true && JSON.stringify(a2).indexOf(PIN.basit) < 0, a2);
  await asLogin('packing');
  g = await get('packing', E.basit, PIN.basit);
  check('Chromium: the new PIN verifies', g.ok === true && !!g.pin.stamp, g);
  await asLogin('shahmeer');
  a2 = await adm('shahmeer', 'qcv1PinAdmin.people(OPTS)');
  check('Chromium: qcv1PinAdmin.people() -> 6 people by name {name, role, station, employeeId}, sorted', a2.ok === true && a2.people.length === 6 && a2.people.every(p => Object.keys(p).sort().join() === 'employeeId,name,role,station') && a2.people.map(p => p.name).join() === 'Basit,Faizan,Haris,Rida,Shahmeer,Usman', a2);
  a2 = await adm('shahmeer', 'qcv1PinAdmin.set("' + E.shahmeer + '","' + PIN.wrong + '",OPTS)');
  check('Chromium: the QC manager setting their own PIN is refused by the client before any request', a2.ok === false && a2.code === 'forbidden');
  a2 = await adm('shahmeer', 'qcv1PinAdmin.status(OPTS)');
  check('Chromium: qcv1PinAdmin.status -> hasPin / locked rows, no hash', a2.ok === true && a2.people.length === 6 && !/hash|salt|fails/.test(JSON.stringify(a2)) && a2.people.find(p => p.employeeId === E.basit).hasPin === true);
  await asLogin('packing');
  a2 = await adm('packing', 'qcv1PinAdmin.people(OPTS)');
  check('Chromium: the Packing login calling people() is refused by the client', a2.ok === false && a2.code === 'forbidden');
  // the client's own role check is a convenience: the SERVER must refuse too. Call the internal transport straight.
  const raw = (u, action, fields) => pp.evaluate(async a => { const x = await _qcv1PinPost(a.action, a.fields, { idToken: a.token }); return { ok: x.ok, code: x.code, status: x.status }; }, { action, fields, token: tok(u) });
  const wr = await Promise.all([raw('packing', 'set', { employeeId: E.faizan, pin: PIN.faizan }), raw('packing', 'reset', { employeeId: E.faizan }), raw('packing', 'status', {}), raw('packing', 'people', {})]);
  check('Chromium, client check bypassed: the server still refuses the Packing login for set / reset / status / people (403 forbidden)', wr.every(x => x.ok === false && x.status === 403 && x.code === 'forbidden'), wr);
  const ac = await pp.evaluate(async a => { const x = await _qcv1PinPost('verify', { employeeId: a.e, pin: a.p }, { idToken: a.t }); return { ok: x.ok, code: x.code, status: x.status }; }, { e: E.haris, p: PIN.haris, t: sw.idToken });
  check('Chromium: an act-as token sent through the client transport is refused by the server (403)', ac.ok === false && ac.status === 403, ac);

  step('7e. who a stamp is good for: the writers\' check (qcv1Who, in Chromium) with real server stamps');
  await asLogin('qcteam');
  g = await get('qcteam', E.haris, PIN.haris);
  const checkerStamp = g.pin && g.pin.stamp;
  check('a checker (haris) verifies under the QC Team login and gets a stamp', g.ok === true && !!checkerStamp, g);
  const who = (u, pin, now) => pp.evaluate(a => { const x = qcv1Who(a.u, a.pin, a.now); return { ok: !x.error, error: x.error || '', employeeId: x.employeeId || '', byName: x.byName || '' }; }, { u, pin, now: now || Date.now() });
  let w = await who('qcteam', { employeeId: E.haris, stamp: checkerStamp });
  check('qcv1Who: the checker\'s stamp is good on the QC Team login (recorded as "Haris (QC Team)")', w.ok && w.employeeId === E.haris && /^Haris/.test(w.byName), w);
  w = await who('packing', { employeeId: E.haris, stamp: checkerStamp });
  check('WRONG ROLE: a checker\'s stamp used on the PACKING login is refused', !w.ok && /another login|does not work/.test(w.error), w);
  w = await who('qcteam', { employeeId: E.faizan, stamp: hStamp });
  check('WRONG ROLE: a packer\'s stamp used on the QC TEAM login is refused', !w.ok && /another login|does not work/.test(w.error), w);
  w = await who('packing', { employeeId: E.faizan, stamp: hStamp });
  check('the packer\'s stamp is good on the Packing login', w.ok && w.employeeId === E.faizan, w);
  w = await who('packing', { employeeId: E.faizan, stamp: old });
  check('EXPIRED stamp (crafted with the test secret, valid signature, 5 minutes gone) is refused by the writer check', !w.ok && /run out|does not fit/.test(w.error), w);
  w = await who('packing', { employeeId: E.faizan, stamp: hStamp }, Date.now() + 6 * 60000);
  check('a real stamp is refused once the 5 minutes have passed (clock 6 minutes on)', !w.ok && /run out|does not fit/.test(w.error), w);
  const [hp, hs] = hStamp.split('.');
  const swap = (o) => b64u(Object.assign(JSON.parse(Buffer.from(hp.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')), o)) + '.' + hs;
  w = await who('packing', { employeeId: E.faizan, stamp: swap({ employeeId: E.haris }) });
  check('TAMPERED (employee swapped to a QC checker, same signature) is refused by the writer check (person / login do not fit)', !w.ok, w);
  w = await who('packing', { employeeId: E.faizan, stamp: swap({ name: 'Somebody' }) });
  check('TAMPERED (name changed) is refused by the writer check', !w.ok, w);
  w = await who('packing', { employeeId: E.basit, stamp: swap({ employeeId: E.basit, name: 'Basit' }) });
  check('KNOWN GAP (documented in js/qc-v1-write.js): a hand-made stamp for ANOTHER person of the same login passes the browser check: the signature is checked only by core.verifyStamp, which no endpoint calls yet', w.ok === true && w.employeeId === E.basit && core.verifyStamp(swap({ employeeId: E.basit, name: 'Basit' }), fn.secret, Date.now()) === null, w);
  await pp.close();

  step('7h. the real personal logins (lead 3): haris and faizan sign in through the login form, get a stamp from the real function, and save a lot through the candidate rules');
  {
    const { base2, PX, adminGet } = h;
    const p2 = await ctx.newPage(); const errs2 = [];
    p2.on('pageerror', e => errs2.push(String(e.message || e)));
    await p2.route('**/.netlify/functions/qc-pin', async route => { const q = route.request(); const x = await fetch(fn.url, { method: q.method(), headers: { 'Content-Type': 'application/json' }, body: q.postData() || undefined }); await route.fulfill({ status: x.status, contentType: 'application/json', body: await x.text() }); });
    const loginAs = async (u) => {
      if (p2.url() !== 'about:blank') await p2.evaluate(() => new Promise(r => { try { localStorage.clear(); sessionStorage.clear(); const q = indexedDB.deleteDatabase('firebaseLocalStorageDb'); q.onsuccess = q.onerror = q.onblocked = () => r(); } catch (e) { r(); } }));   // the previous login must not come back
      await p2.goto(base2 + '/?env=emulator', { waitUntil: 'load' });
      await p2.waitForFunction(() => typeof signInWithEmailAndPassword === 'function' && typeof auth !== 'undefined', null, { timeout: 30000 });
      await p2.evaluate(() => { try { localStorage.removeItem('grvy_qcv1_on'); } catch (e) {} });
      await p2.fill('#l-user', u); await p2.fill('#l-pass', h.PASS); await p2.click('#login-btn');
      return p2.waitForFunction(x => typeof session !== 'undefined' && session && session.u === x, u, { timeout: 30000 }).then(() => true, () => false);
    };
    let n = 0;
    for (const [u, emp, pin, size, bundle] of [['haris', E.haris, PIN.haris, 'S', '901'], ['faizan', E.faizan, PIN.newFaizan, 'M', '902']]) {
      const ok = await loginAs(u);
      check('signed in through the login form as the real login "' + u + '"', ok);
      if (!ok) continue;
      await p2.waitForFunction(() => typeof allPOs !== 'undefined' && allPOs.some(p => p.fbKey === 'PO-9902'), null, { timeout: 30000 }).catch(() => p2.evaluate(() => loadData()));
      check('the switch is ON for "' + u + '" (QCV1_USERS in the served copy; the owner device key is ignored for a non-owner)', await p2.evaluate(() => qcv1On(session.u) === true));
      const refusedNoPin = await p2.evaluate(async a => phQcAddLot(a.po, { sizes: { [a.size]: 5 }, bundles: [{ id: a.bundle, size: a.size, qty: 5 }] }, { expectedRev: (phQcReconOf(a.po) || {}).rev || 0 }), { po: PX, size, bundle });
      check('"' + u + '": a save with no PIN stamp is refused (PIN needed)', refusedNoPin && refusedNoPin.ok === false && /PIN/.test(refusedNoPin.error || ''), refusedNoPin);
      const g2 = await p2.evaluate(async a => qcv1GetPin({ employeeId: a.emp, askPin: async () => ({ employeeId: a.emp, pin: a.pin }) }), { emp, pin });
      check('"' + u + '": the real function gives their own person a stamp on their OWN login (transition: personal logins)', g2 && g2.ok === true && !!g2.pin.stamp, g2 && { ok: g2.ok, code: g2.code, error: g2.error });
      await p2.evaluate(() => loadData());
      const sv = await p2.evaluate(async a => phQcAddLot(a.po, { sizes: { [a.size]: 5 }, bundles: [{ id: a.bundle, size: a.size, qty: 5 }] }, { expectedRev: (phQcReconOf(a.po) || {}).rev || 0, pin: a.pin }), { po: PX, size, bundle, pin: g2.pin });
      const dbg = sv && sv.ok === true ? null : await p2.evaluate(a => { const pl = JSON.parse(atob(a.stamp.split('.')[0].replace(/-/g, '+').replace(/_/g, '/'))); return { pc: Date.now(), synced: qcv1Now(session.u), offset: _hrmClockOffset, iat: pl.iat, exp: pl.exp, station: pl.station, u: session.u, who: qcv1Who(session.u, a.pin, qcv1Now(session.u)) }; }, { stamp: g2.pin.stamp, pin: g2.pin });
      check('"' + u + '": the lot with their stamp SAVES through the candidate rules', sv && sv.ok === true, dbg ? { sv, dbg } : sv);
      n++;
    }
    const lots = Object.values(await adminList('po_qc_lots')).filter(l => l.poId === PX), ents = Object.values(await adminList('po_qc_entries')).filter(e => e.poId === PX);
    check('PO-9902 holds both lots by their own logins: by haris / faizan, byName the person, employee tag in the entry note', n === 2 && lots.length === 2 && lots.some(l => l.by === 'haris' && /^Haris/.test(l.byName)) && lots.some(l => l.by === 'faizan' && /^Faizan/.test(l.byName)) && ents.every(e => /\[emp (zCuTdnXxgp0LfQbWZ2d8|EgngetnoSn4o5lX0o6sa)\]/.test(e.note || '')), { lots: lots.map(l => [l.by, l.byName]), ents: ents.map(e => e.note) });
    const bad2 = errs2.filter(e => !/Failed to load resource/.test(e));
    check('no page error on the personal-login page', bad2.length === 0, bad2.slice(0, 3));
    await p2.close();
  }


  step('7i. the two STATION logins through the real login form: qcteam (QC Team) and packing (Packing Team), against the Auth emulator and the candidate rules');
  {
    const { base2, base3, mkPO, adminPut, adminGet } = h;
    const PZ = 'PO-9903', stPin = { rida: uniq(), basit: uniq() };
    const PS = 'PO-9904';   // a SHORT one (20 cut, 15 received): the only kind a close-short can be tried on
    await adminPut('pos/' + PZ, mkPO(PZ, { S: 20, M: 10 }, 'EX Slate Polo')); await adminPut('pos/' + PS, mkPO(PS, { S: 20 }, 'EX Rust Tee'));
    check('the QC manager sets the PIN of Rida (QC checker, on qcteam) and Basit (packer, on packing): made-up PINs', (await Promise.all([['rida', stPin.rida], ['basit', stPin.basit]].map(([k, p]) => call('shahmeer', { action: 'set', employeeId: E[k], pin: p })))).every(x => x.status === 200));
    const p3 = await ctx.newPage(); const errs3 = [];
    p3.on('pageerror', e => errs3.push(String(e.message || e)));
    await p3.route('**/.netlify/functions/qc-pin', async route => { const q = route.request(); const x = await fetch(fn.url, { method: q.method(), headers: { 'Content-Type': 'application/json' }, body: q.postData() || undefined }); await route.fulfill({ status: x.status, contentType: 'application/json', body: await x.text() }); });
    const clean = () => p3.evaluate(() => new Promise(r => { try { localStorage.clear(); sessionStorage.clear(); const q = indexedDB.deleteDatabase('firebaseLocalStorageDb'); q.onsuccess = q.onerror = q.onblocked = () => r(); } catch (e) { r(); } }));
    const loginAs = async (b, u) => {
      await p3.goto(b + '/?env=emulator', { waitUntil: 'load' }); await clean();   // an earlier sign-in on this origin must not come back
      await p3.goto(b + '/?env=emulator', { waitUntil: 'load' });
      await p3.waitForFunction(() => typeof signInWithEmailAndPassword === 'function' && typeof auth !== 'undefined', null, { timeout: 30000 });
      await p3.evaluate(() => { try { localStorage.removeItem('grvy_qcv1_on'); } catch (e) {} });
      await p3.evaluate(() => { window.__toasts = []; const o = window.showToast; window.showToast = function (m) { window.__toasts.push(String(m)); return o.apply(this, arguments); }; });   // a toast is gone after a few seconds: keep what the form said
      await p3.fill('#l-user', u); await p3.fill('#l-pass', h.PASS); await p3.click('#login-btn');
      return p3.waitForFunction(x => typeof session !== 'undefined' && session && session.u === x, u, { timeout: 15000 }).then(() => true, () => false);
    };
    // the real nav and pages: click the sidebar entry, read what the page painted
    const nav = label => p3.evaluate(l => { const e = [...document.querySelectorAll('#sidebar .nav-item, #mob-more-sheet *')].find(x => x.children.length === 0 && (x.textContent || '').trim() === l); return !!e; }, label);
    const clickNav = label => p3.evaluate(l => { const e = [...document.querySelectorAll('#sidebar .nav-item')].find(x => (x.textContent || '').trim() === l); if (e) e.click(); return !!e; }, label);
    const deptState = () => p3.evaluate(() => ({ page: currentPage, denied: !!document.querySelector('.qcd-denied'), notAuth: /Not authorized/.test(document.getElementById('main-content').innerText || ''), tabs: [...document.querySelectorAll('#qcd-tabs [data-qcd-tab]')].map(b => b.getAttribute('data-qcd-tab')), screens: !!document.getElementById('qcs-host'), title: (document.querySelector('#main-content .qcd-title, #main-content .page-title') || {}).textContent || '' }));
    const openDept = async who => {
      const had = await nav('QC Department'); const clicked = await clickNav('QC Department'); await p3.waitForTimeout(600); await p3.waitForFunction(() => document.getElementById('qcs-host') || document.querySelector('#qcd-tabs [data-qcd-tab]'), null, { timeout: 15000 }).catch(() => {});   // with the switch on the page is the v1 screens shell (#qcs-host, js/qc-v1-ui.js): the five old tabs exist only with it off
      let st = await deptState();
      check(who + ': the sidebar has the QC Department entry, the click opens the page (currentPage qc-dept), it is not the "not for your account" box, and the page is drawn: the v1 screens shell (switch on) or the five tabs (Live POs, Ready to Barcode, B-Stock, Disposition, Older POs)', had && clicked && st.page === 'qc-dept' && !st.denied && !st.notAuth && (st.screens || st.tabs.join() === 'live,barcode,bstock,disposition,older'), { had, clicked, st });
      const seen = [];
      if (st.screens) return;   // the screens shell has its own walks (tests/e2e-qc/screens-walk-*.js)
      for (const t of ['barcode', 'bstock', 'disposition', 'older', 'live']) { await p3.click('#qcd-tabs [data-qcd-tab="' + t + '"]'); await p3.waitForTimeout(400); const x = await p3.evaluate(t2 => ({ sel: document.querySelector('#qcd-tabs [data-qcd-tab="' + t2 + '"]').getAttribute('aria-selected'), denied: !!document.querySelector('.qcd-denied'), notAuth: /Not authorized|not for your account/.test(document.getElementById('main-content').innerText || ''), host: !!document.getElementById('qcd-host') || document.getElementById('main-content').innerText.length > 40 }), t); seen.push([t, x.sel === 'true' && !x.denied && !x.notAuth && x.host]); }
      check(who + ': each tab opens and paints (Ready to Barcode, B-Stock, Disposition, Older POs, Live POs): ' + J(seen), seen.every(x => x[1]), seen);
    };
    const J = JSON.stringify;
    // A. the SERVED files with the switch on for the personal logins only (haris, faizan): the station rows are in the served files, but the stations are OFF, so the form refuses them (nothing injected)
    for (const u of ['qcteam', 'packing']) {
      const ok = await loginAs(base2, u);
      const toast = await p3.evaluate(() => (window.__toasts || []).join(' | ')).catch(() => '');
      const sess = await p3.evaluate(() => (typeof session !== 'undefined' && session) ? session.u : null);
      const st = await p3.evaluate(x => ({ row: USER_DEFS.some(d => d.u === x), off: authStationOff(x), on: qcv1On(x) }), u);
      console.log('       [observed] served files, switch ON for haris and faizan only, login "' + u + '": signed in=' + ok + ', session=' + sess + ', message="' + String(toast).slice(0, 80) + '", ' + JSON.stringify(st));
      check('switch OFF for "' + u + '" (the served files carry its USER_DEFS row): the real login form does NOT sign it in, and says it is not switched on', ok === false && !sess && st.row === true && st.off === true && st.on === false && /not switched on/i.test(toast), { ok, sess, toast, st });
    }
    // B. the SERVED files with the switch on for qcteam and packing by QCV1_USERS (the same single line the owner changes): nothing else is injected, the rows and lists are the committed ones
    let ok = await loginAs(base3, 'qcteam');
    check('signed in through the login form as "qcteam" (station login, committed USER_DEFS row, nothing injected)', ok);
    await p3.waitForFunction(() => typeof allPOs !== 'undefined' && allPOs.some(p => p.fbKey === 'PO-9903'), null, { timeout: 30000 }).catch(() => p3.evaluate(() => loadData()));
    check('the switch is ON for qcteam and the station needs a PIN stamp', await p3.evaluate(() => qcv1On(session.u) === true && qcfStampRequired(session.u) === true));
    await openDept('qcteam');
    // the printing QC report: the Embellishment Jobs entry is in the sidebar, the list opens, and the report page itself is NOT "Not authorized" for a job of the made-up list
    check('qcteam: the sidebar shows Embellishment Jobs (the printing QC jobs)', await p3.evaluate(() => [...document.querySelectorAll('#sidebar .nav-item')].some(x => (x.textContent || '').trim() === 'Embellishment Jobs')) || await p3.evaluate(() => typeof isQCWorker === 'function' && isQCWorker() === true));
    const rep = await p3.evaluate(() => { printingDataLoaded = true; allPrintingJobs.push({ _id: 'J-E2E', poNumber: 'PO-9903', articleCode: 'EX', articleName: 'E2E job', printedQty: 10, totalQty: 10, currentStage: 'final_qc', status: 'active' }); viewingPrintJob = 'J-E2E'; showPage('qc-report-page'); const t = document.getElementById('main-content').innerText || ''; return { can: canViewQCReport(), worker: isQCWorker(), page: currentPage, notAuth: /Not authorized/.test(t), head: /QC Report/.test(t) }; });
    check('qcteam: the printing QC report page opens (canViewQCReport, heading "QC Report", not "Not authorized")', rep.can === true && rep.worker === true && rep.head === true && !rep.notAuth, rep);
    const lot = a => p3.evaluate(async a => phQcAddLot(a.po, { sizes: { S: 20, M: 10 }, bundles: [{ id: 'B1', size: 'S', qty: 20 }, { id: 'B2', size: 'M', qty: 10 }] }, { expectedRev: 0, pin: a.pin }), a);
    const getPin = (emp, pin) => p3.evaluate(async a => qcv1GetPin({ employeeId: a.emp, askPin: async () => ({ employeeId: a.emp, pin: a.pin }) }), { emp, pin });
    let r3 = await lot({ po: PZ });
    check('qcteam: a lot save with NO PIN stamp is refused, nothing written', r3 && r3.ok === false && /PIN/.test(r3.error || '') && Object.values(await adminList('po_qc_lots')).filter(l => l.poId === PZ).length === 0, r3);
    const gq = await getPin(E.rida, stPin.rida);
    check('qcteam: Rida (on the roster for qcteam) gets a 5-minute stamp from the real function with her PIN', gq && gq.ok === true && !!gq.pin.stamp, gq && { ok: gq.ok, code: gq.code, error: gq.error });
    const gwrong = await getPin(E.basit, stPin.basit);
    check('qcteam: a PACKER (Basit, not on the roster for qcteam) gets no stamp on this login', gwrong && gwrong.ok === false, gwrong && { ok: gwrong.ok, code: gwrong.code });
    await p3.evaluate(() => loadData());
    r3 = await lot({ po: PZ, pin: gq.pin });
    check('qcteam: the lot WITH her stamp saves through the candidate rules', r3 && r3.ok === true, r3);
    await p3.evaluate(() => loadData());
    const gs2 = await getPin(E.rida, stPin.rida);
    const lotS = await p3.evaluate(async a => phQcAddLot(a.po, { sizes: { S: 15 }, bundles: [{ id: 'B3', size: 'S', qty: 15 }] }, { expectedRev: 0, pin: a.pin }), { po: PS, pin: gs2.pin });
    check('qcteam: a second lot (PO-9904: 15 of 20 cut) saves: this PO is SHORT, for the close-short attempts below', lotS && lotS.ok === true, lotS);
    await p3.evaluate(() => loadData());
    await p3.evaluate(() => showPage('qc-disposition'));
    await p3.evaluate(o => { qcOpen(o.po); qcPickSize(o.size); }, { po: PZ, size: 'S' });
    for (const [k, v] of [['passed', '18'], ['rafu', '2']]) await p3.fill('#qc-in-' + k, v);
    const gs = await getPin(E.rida, stPin.rida);
    const sortR = await p3.evaluate(async a => { try { await qcRecord(a.po, { fault: { rafu: 'stitching' }, pin: a.pin }); return { ok: true }; } catch (e) { return { ok: false, e: String(e && e.message || e) }; } }, { po: PZ, pin: gs.pin });
    const ents = Object.values(await adminList('po_qc_entries')).filter(e => e.poId === PZ);
    check('qcteam: a stamped sort (18 passed, 2 to rework) is written as a disp entry by qcteam, tagged with Rida', sortR.ok && ents.some(e => e.type === 'disp' && e.by === 'qcteam' && /\[emp rYUYvHOW5d99nCQUTFYI\]/.test(e.note || '')), { sortR, ents: ents.map(e => [e.type, e.by, e.note]) });
    const lotsZ = Object.values(await adminList('po_qc_lots')).filter(l => l.poId === PZ);
    check('qcteam: the lot is stored by qcteam and named after the person (byName Rida)', lotsZ.length === 1 && lotsZ[0].by === 'qcteam' && /^Rida/.test(lotsZ[0].byName), lotsZ.map(l => [l.by, l.byName]));
    const rcBefore = await adminGet('po_qc_recon/' + PZ);
    check('qcteam: a raw write that closes the reconciliation is refused by the rules (403) and the recon stays open', await asUser(tok('qcteam'), 'PATCH', 'po_qc_recon/' + PZ, { status: 'closed', closedBy: 'qcteam' }) === 403 && (await adminGet('po_qc_recon/' + PZ)).status === (rcBefore || {}).status, rcBefore && rcBefore.status);
    ok = await loginAs(base3, 'packing');
    check('signed in through the login form as "packing" (station login, committed USER_DEFS row)', ok);
    await p3.waitForFunction(() => typeof allPOs !== 'undefined' && allPOs.some(p => p.fbKey === 'PO-9903'), null, { timeout: 30000 }).catch(() => p3.evaluate(() => loadData()));
    await openDept('packing');
    const rep2 = await p3.evaluate(() => { printingDataLoaded = true; allPrintingJobs.push({ _id: 'J-E2E2', poNumber: 'PO-9903', articleCode: 'EX', articleName: 'E2E job', printedQty: 10, totalQty: 10, currentStage: 'final_qc', status: 'active' }); viewingPrintJob = 'J-E2E2'; try { showPage('qc-report-page'); } catch (e) {} const t = document.getElementById('main-content').innerText || ''; return { can: !!canViewQCReport(), worker: isQCWorker(), head: /QC Report —/.test(t), embNav: [...document.querySelectorAll('#sidebar .nav-item')].some(x => /Embellishment/.test(x.textContent || '')) }; });
    check('packing: NO printing QC report (canViewQCReport false, not a QC worker, no "QC Report" heading, no Embellishment Jobs entry)', rep2.can === false && rep2.worker === false && rep2.head === false && rep2.embNav === false, rep2);
    await p3.waitForFunction(() => typeof allPOs !== 'undefined' && allPOs.some(p => p.fbKey === 'PO-9903'), null, { timeout: 30000 }).catch(() => p3.evaluate(() => loadData()));
    await p3.evaluate(() => showPage('packing')); await p3.waitForTimeout(300);
    const book = a => p3.evaluate(async a => { const mk = (id, v) => { let e = document.getElementById(id); if (!e) { e = document.createElement('input'); e.id = id; e.style.display = 'none'; document.body.appendChild(e); } e.value = String(v); }; ['XS', 'S', 'M', 'L', 'XL', '2XL'].forEach(k => mk('bc-in-' + k, { S: 18 }[k] || '')); try { await bookTransfer(a.po, a.pin ? { pin: a.pin } : undefined); return { ok: true }; } catch (e) { return { ok: false, e: String(e && e.message || e) }; } }, a);
    await book({ po: PZ });
    check('packing: an STN booking with NO PIN stamp is refused, no stock_transfers document', Object.values(await adminList('stock_transfers')).filter(t => t.poId === PZ).length === 0);
    const gp = await getPin(E.basit, stPin.basit);
    check('packing: Basit (packer on the roster) gets a stamp on the packing login', gp && gp.ok === true && !!gp.pin.stamp, gp && { code: gp.code, error: gp.error });
    const gpc = await getPin(E.rida, stPin.rida);
    check('packing: a QC checker (Rida) gets no stamp on the packing login', gpc && gpc.ok === false, gpc && { code: gpc.code });
    await p3.evaluate(() => loadData());
    await book({ po: PZ, pin: gp.pin });
    const stnZ = Object.values(await adminList('stock_transfers')).filter(t => t.poId === PZ);
    const poZ = await adminGet('pos/' + PZ);
    check('packing: the STN with Basit\'s stamp is booked through the rules: 18 pieces, by Basit, employee tag on the PO rows', stnZ.length === 1 && stnZ[0].total === 18 && stnZ[0].status === 'booked' && /^Basit/.test(stnZ[0].by || '') && stnZ[0].emp === E.basit && (poZ.stockTransfers || []).length === 1 && poZ.stockTransfers[0].emp === E.basit, { stnZ: stnZ.map(t => [t.total, t.by, t.emp]), st: poZ && poZ.stockTransfers });
    await p3.evaluate(() => loadData());
    const revS = ((await adminGet('po_qc_recon/' + PS)) || {}).rev || 0;
    const closeArgs = { po: PS, rev: revS, pin: gp.pin };
    const closeA = await p3.evaluate(async a => phQcClose(a.po, { expectedRev: a.rev, reason: 'pieces never came from the line', cause: 'lost_in_line', pin: a.pin }), closeArgs);
    const rcA = await adminGet('po_qc_recon/' + PS);
    check('packing: phQcClose (close short, PO-9904 15 of 20) is refused by the writer, the recon stays open', closeA && closeA.ok === false && /./.test(closeA.error || '') && rcA && rcA.status !== 'closed', closeA);
    const forced = await p3.evaluate(async a => { window.qcv1CloseDecide = function () { return { action: 'close_short', kind: 'short' }; }; try { return await phQcClose(a.po, { expectedRev: a.rev, reason: 'pieces never came from the line', cause: 'lost_in_line', pin: a.pin }); } catch (e) { return { ok: false, e: String(e && e.message || e) }; } }, closeArgs);
    const rcB = await adminGet('po_qc_recon/' + PS), poB = await adminGet('pos/' + PS);
    console.log('       [observed] forced close_short as packing: ' + JSON.stringify(forced).slice(0, 300));
    check('packing: with the client guard forced open, the close-short write is still REFUSED BY THE RULES (recon not closed, PO not completed, no verdict refusal)', forced && forced.ok === false && !/inside the tolerance/.test(forced.error || '') && rcB && rcB.status !== 'closed' && !(poB && poB.qcReconClosedAt), { forced, rc: rcB && rcB.status });
    check('packing: a raw REST write that closes the recon is refused (403)', await asUser(tok('packing'), 'PATCH', 'po_qc_recon/' + PS, { status: 'closed', closedBy: 'packing' }) === 403);
    // control: the SAME forced write, same page code, from the owner login, is accepted: so the packing refusal is about WHO, not the shape or the clock
    ok = await loginAs(base3, 'afnan');
    await p3.evaluate(() => { try { localStorage.setItem('grvy_qcv1_on', '1'); } catch (e) {} });
    await p3.waitForFunction(() => typeof allPOs !== 'undefined' && allPOs.some(p => p.fbKey === 'PO-9904'), null, { timeout: 30000 }).catch(() => p3.evaluate(() => loadData()));
    await p3.evaluate(() => loadData());
    const revO = ((await adminGet('po_qc_recon/' + PS)) || {}).rev || 0;
    const ctlR = await p3.evaluate(async a => { window.qcv1CloseDecide = function () { return { action: 'close_short', kind: 'short' }; }; try { return await phQcClose(a.po, { expectedRev: a.rev, reason: 'pieces never came from the line', cause: 'lost_in_line' }); } catch (e) { return { ok: false, e: String(e && e.message || e) }; } }, { po: PS, rev: revO });
    console.log('       [observed] control, same forced close_short as the owner: ' + JSON.stringify(ctlR).slice(0, 200));
    check('control: the same close-short from the owner login IS accepted by the rules (so the packing refusal is about who, not the shape)', ctlR && ctlR.ok === true && ((await adminGet('po_qc_recon/' + PS)) || {}).status === 'closed', ctlR);
    const bad3 = errs3.filter(e => !/Failed to load resource/.test(e));
    check('no page error on the station-login page', bad3.length === 0, bad3.slice(0, 3));
    await p3.close();
  }

  step('7f. throttle (60 verify tries a minute per login), then the storage and log checks');
  const tCodes = []; let first429 = -1;
  for (let i = 0; i < 70; i++) { const x = await call('shahmeer', { action: 'verify', employeeId: E.shahmeer, pin: PIN.wrong }); tCodes.push(x.status); if (x.status === 429) { first429 = i; break; } }
  check('throttle: the shahmeer login is answered 429 (Too many tries) after its 60th try in a minute', first429 === 60 && tCodes.slice(0, 60).every(c => c === 401 || c === 423 || c === 409), { first429, sample: tCodes.slice(-3) });
  check('... and another login (packing) is not throttled by it', (await call('packing', { action: 'verify', employeeId: E.faizan, pin: PIN.newFaizan })).status === 200);

  step('7g. the PIN is nowhere: emulator Firestore, server output, browser console');
  const pins = await adminList('qc_pins'), logs = await adminList('qc_pin_log'), thr = await adminList('signup_throttle');
  const all = Object.values(PIN);
  const hits = [];
  const walk = (where, v, skipSub) => {
    if (v === null || v === undefined) return;
    if (typeof v === 'object') { Object.entries(v).forEach(([k, x]) => walk(where + '.' + k, x, skipSub || k === 'hash' || k === 'salt')); return; }
    all.forEach(p => { if (String(v) === p || (typeof v === 'string' && !skipSub && v.indexOf(p) > -1)) hits.push(where + ' holds ' + p.slice(0, 2) + '****'); });
  };
  walk('qc_pins', pins); walk('qc_pin_log', logs); walk('signup_throttle', thr);
  check('no PIN value in qc_pins (' + Object.keys(pins).length + ' docs), qc_pin_log (' + Object.keys(logs).length + ' docs) or the throttle docs', hits.length === 0, hits);
  check('qc_pins hold only {employeeId, salt, hash, iter, fails, failAt, lockedAt, lockUntil, tries, updatedAt, updatedBy}; the log only {employeeId, at, result, fails, by, ip}', Object.values(pins).every(d => Object.keys(d).every(k => ['employeeId', 'salt', 'hash', 'iter', 'fails', 'failAt', 'lockedAt', 'lockUntil', 'tries', 'updatedAt', 'updatedBy'].indexOf(k) > -1)) && Object.values(logs).every(d => Object.keys(d).sort().join() === 'at,by,employeeId,fails,ip,result'));
  check('the log saw ok, wrong, locked, no_pin, set and reset', ['ok', 'wrong', 'locked', 'no_pin', 'set', 'reset'].every(k => Object.values(logs).some(d => d.result === k)), [...new Set(Object.values(logs).map(d => d.result))]);
  check('stored hashes are salted PBKDF2 (64 hex, 100000 iterations), never the PIN', Object.values(pins).filter(d => d.hash).every(d => /^[0-9a-f]{64}$/.test(d.hash) && d.iter === 100000 && d.salt.length >= 16));
  const srvOut = fn.logs.join('\n');
  check('no PIN in the function server\'s captured output (' + fn.logs.length + ' lines)', all.every(p => srvOut.indexOf(p) < 0));
  check('no PIN in the browser console / page errors (' + consoleLines.length + ' lines)', all.every(p => consoleLines.join('\n').indexOf(p) < 0));
  check('the function server made no connection to a non-local host (' + fn.blocked.length + ')', fn.blocked.length === 0, fn.blocked);
  check('no client can read qc_pins or qc_pin_log (no rule: default deny), even the owner and the QC manager', (await Promise.all(['afnan', 'shahmeer', 'mustafa'].map(async u => (await asUser(tok(u), 'GET', 'qc_pins/' + E.faizan)) === 403 && (await asUser(tok(u), 'GET', 'qc_pin_log') === 403)))).every(Boolean));
}
module.exports = { runPinE2E, E };
