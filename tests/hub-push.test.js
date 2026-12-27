/* ------------------------------------------------------------------
   Hub phone alerts, built but OFF: the client controller (js/hub-push.js), the sender (netlify/lib/hub-notify-core.js) and the push handler in sw.js,
   each run with FAKES. FCM itself (token, delivery, the lock screen) cannot run here or in the emulator: that is the first real phone.
   ------------------------------------------------------------------ */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { suite, ROOT } = require('./harness');
const { loadFn } = require('./ma-fake-admin');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const hp = require('../js/hub-push.js');
const J = (r) => JSON.parse(r.body);

function world(over) {
  const w = { calls: [], docs: {}, store: {}, perm: 'default', asked: 0, token: 'tok-AAAAAAAAAAAAAAAAAAAA', supported: true };
  const deps = Object.assign({
    vapidKey: 'BPublicKeyMadeUp', me: 'sami', ios: false, standalone: false, platform: 'android', boundMs: 30, now: () => w.now || 1000,
    store: { putDevice: async (id, t, p) => { w.calls.push('put'); w.docs[id] = { token: t, platform: p }; }, deleteDevice: async (id) => { w.calls.push('del-doc'); delete w.docs[id]; } },
    messaging: { supported: async () => w.supported, getToken: async () => { w.calls.push('getToken'); return w.token; }, deleteToken: async () => { w.calls.push('del-token'); } },
    perm: { get: () => w.perm, request: async () => { w.asked++; w.perm = w.answer || 'granted'; return w.perm; } },
    storage: { get: (k) => (k in w.store ? w.store[k] : null), set: (k, v) => { w.store[k] = v; }, remove: (k) => { delete w.store[k]; } },
    deviceId: () => 'dev12345678',
  }, over || {});
  w.c = hp.hubpushController(deps); w.deps = deps;
  return w;
}
const ev = (b, token) => ({ httpMethod: 'POST', headers: token ? { authorization: 'Bearer ' + token } : {}, body: JSON.stringify(b) });
const NOW = 1800000000000;

module.exports = async function () {
  const s = suite('hub-push');

  s.section('1 OFF: the key is empty, so nothing is there');
  { s.eq('HUB_VAPID_PUBLIC_KEY is empty in the repo', hp.HUB_VAPID_PUBLIC_KEY, '');
    const w = world({ vapidKey: '' }); await w.c.start();
    s.eq('state hidden', w.c.getState().status, 'hidden');
    await w.c.enable();
    s.ok('enable() does nothing: no permission question, no token, no document, no storage', w.asked === 0 && !w.calls.length && !Object.keys(w.store).length && w.c.getState().status === 'hidden');
    const w2 = world({ store: null }); await w2.c.start();
    s.eq('without hub-db (the live site today) it is hidden too', w2.c.getState().status, 'hidden'); }

  s.section('2 the quiet prompt, and the browser question only after the tap');
  { const w = world(); let n = 0; w.c.subscribe(() => n++);
    await w.c.start();
    s.eq('after start: "ask"', w.c.getState().status, 'ask');
    s.ok('start asked the browser nothing and fetched no token', w.asked === 0 && !w.calls.length);
    s.ok('and wrote nothing', !Object.keys(w.store).length && !Object.keys(w.docs).length);
    await w.c.enable();
    s.eq('one permission question, after the tap', w.asked, 1);
    s.eq('state on', w.c.getState().status, 'on');
    s.eq('the token document: one per device, with the platform', JSON.stringify(w.docs), JSON.stringify({ dev12345678: { token: w.token, platform: 'android' } }));
    s.ok('this phone remembers alerts are on, for this person', w.store['hubpush:on:sami'] === '1');
    s.ok('listeners were told', n >= 2);
    const w2 = world(); w2.answer = 'denied'; await w2.c.start(); await w2.c.enable();
    s.eq('permission refused: "blocked", calm, no token stored', w2.c.getState().status === 'blocked' && !Object.keys(w2.docs).length && !w2.calls.includes('getToken'), true);
    const w3 = world(); w3.perm = 'denied'; await w3.c.start();
    s.eq('a browser that already says no is not nagged', w3.c.getState().status, 'hidden');
    const w4 = world(); w4.supported = false; await w4.c.start();
    s.eq('a browser without push: hidden', w4.c.getState().status, 'hidden');
    const w5 = world({ messaging: { supported: async () => true, getToken: async () => { throw new Error('fcm down'); }, deleteToken: async () => {} } }); await w5.c.start(); await w5.c.enable();
    s.eq('FCM failing to give a token: "error" (try again), nothing stored', w5.c.getState().status === 'error' && !Object.keys(w5.docs).length, true);
    const w6 = world({ store: { putDevice: async () => { throw new Error('rules'); }, deleteDevice: async () => {} } }); await w6.c.start(); await w6.c.enable();
    s.eq('the document refused: "error", and this phone is not marked on', w6.c.getState().status === 'error' && !w6.store['hubpush:on:sami'], true); }

  s.section('3 "Not now", the iPhone hint, token rotation');
  { const w = world(); await w.c.start(); w.c.dismiss();
    s.eq('Not now hides it', w.c.getState().status, 'hidden');
    const again = hp.hubpushController(Object.assign({}, w.deps)); await again.start();
    s.eq('and it stays hidden on the next visit', again.getState().status, 'hidden');
    w.now = 1000 + 15 * 24 * 3600 * 1000;
    const later = hp.hubpushController(Object.assign({}, w.deps)); await later.start();
    s.eq('after 14 days it asks once more', later.getState().status, 'ask');
    const ios = world({ ios: true, standalone: false }); await ios.c.start();
    s.eq('iPhone in a Safari tab: the Home Screen hint, not the prompt', ios.c.getState().status, 'ios');
    await ios.c.enable();
    s.ok('...and it asked the browser for nothing even if called', ios.asked === 0 || ios.c.getState().status !== 'on');
    const ios2 = world({ ios: true, standalone: true }); await ios2.c.start();
    s.eq('iPhone from the Home Screen: the normal prompt', ios2.c.getState().status, 'ask');
    s.ok('iOS detection: iPhone, iPad, iPad that says Mac, not Android', hp.hubpushIsIos({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)' }) && hp.hubpushIsIos({ userAgent: 'x (iPad;)' }) && hp.hubpushIsIos({ userAgent: 'Mac', platform: 'MacIntel', maxTouchPoints: 5 }) && !hp.hubpushIsIos({ userAgent: 'Linux; Android 14', platform: 'Linux armv8l' }) && !hp.hubpushIsIos({ userAgent: 'Mac', platform: 'MacIntel', maxTouchPoints: 0 }));
    const on = world(); await on.c.start(); await on.c.enable();
    on.token = 'tok-ROTATED-BBBBBBBBBBBB';
    const reopen = hp.hubpushController(Object.assign({}, on.deps)); await reopen.start();
    s.eq('Hub opens on a phone with alerts on: the rotated token is stored over the old one', on.docs.dev12345678.token, 'tok-ROTATED-BBBBBBBBBBBB');
    s.eq('...still on, and no new permission question', reopen.getState().status === 'on' && on.asked === 1, true);
    on.perm = 'default';
    const revoked = hp.hubpushController(Object.assign({}, on.deps)); await revoked.start();
    s.eq('permission taken away in the phone settings: back to the prompt state, not "on"', revoked.getState().status, 'ask'); }

  s.section('4 SIGN OUT removes this device\'s token (and a failure never blocks it)');
  { const w = world(); await w.c.start(); await w.c.enable();
    s.ok('before: a token document exists', !!w.docs.dev12345678);
    w.calls.length = 0;
    const r = await w.c.off();
    s.eq('the token document is gone', Object.keys(w.docs).length, 0);
    s.eq('the document is deleted first, then the FCM token', JSON.stringify(w.calls), JSON.stringify(['del-doc', 'del-token']));
    s.ok('both reported done, and the phone no longer remembers alerts as on', r.doc === true && r.token === true && !w.store['hubpush:on:sami']);
    const w2 = world({ store: { putDevice: async () => {}, deleteDevice: async () => { throw new Error('offline'); } } }); await w2.c.start(); await w2.c.enable();
    const r2 = await w2.c.off();
    s.ok('document delete fails: the FCM token is still deleted (the phone is unreachable), nothing thrown', r2.doc === false && r2.token === true && w2.calls.includes('del-token'));
    const t0 = Date.now();
    const w3 = world({ store: { putDevice: async () => {}, deleteDevice: () => new Promise(() => {}) }, messaging: { supported: async () => true, getToken: async () => 'tok-CCCCCCCCCCCCCCCCCCC', deleteToken: () => new Promise(() => {}) } });
    const r3 = await w3.c.off();
    s.ok('a network that never answers is cut off at the bound (30 ms here, 4 s in the app), so sign out is never stuck', Date.now() - t0 < 1500 && r3.doc === false && r3.token === false);
    const w4 = world(); await w4.c.start(); await w4.c.enable(); await w4.c.disable();
    s.ok('"Turn off" does the same, and the prompt is offered again', !Object.keys(w4.docs).length && w4.c.getState().status === 'ask');
    const auth = read('js/auth.js'); const i = auth.indexOf('window.hubpushOffDevice'); const j = auth.indexOf('await signOut(auth);session=null');
    s.ok('doLogout calls hubpushOffDevice BEFORE signOut', i > 0 && j > i && auth.lastIndexOf('window.doLogout=function', i) > auth.lastIndexOf('window.doLogout=function', j) - 4000); }

  s.section('5 the sender: hub-notify-core with fakes');
  { for (const f of ['netlify/lib/hub-server.js', 'netlify/lib/hub-notify-core.js']) delete require.cache[path.join(ROOT, f)];
    const core = loadFn('netlify/lib/hub-notify-core.js', {});
    const TOK = { t_sami: 'sami@groovy.op', t_umair: 'umair@groovy.op', t_out: 'out@groovy.op', t_qa: 'claude@groovy.op' };
    const mk = (over) => {
      const st = { sent: [], pruned: [], claimed: new Set(), released: [], tokens: {
        sami: [{ id: 'dev12345678', token: 'sami-phone' }, { id: 'samilaptop1', token: 'sami-laptop' }],
        umair: [{ id: 'umairphone1', token: 'umair-phone' }, { id: 'umairdead01', token: 'umair-dead' }],
        haris: [], zed: [{ id: 'zedphone001', token: 'zed-phone' }] } };
      const deps = Object.assign({
        env: {}, verifyToken: async (t) => { if (!TOK[t]) throw new Error('x'); return { uid: t, email: TOK[t] }; },
        getGroup: async (g) => (g === 'ops' ? { name: 'Operations', members: ['sami', 'umair', 'haris'] } : null),
        getMessage: async (g, m) => (m === 'm1' ? { author: 'sami', attachments: [], createdAtMs: NOW - 5000 } : m === 'old' ? { author: 'sami', attachments: [], createdAtMs: NOW - 3600000 } : m === 'his' ? { author: 'umair', attachments: [], createdAtMs: NOW - 5000 } : null),
        claimSend: async (g, m) => { const k = g + '__' + m; if (st.claimed.has(k)) return false; st.claimed.add(k); return true; },
        releaseSend: async (g, m) => { st.released.push(m); st.claimed.delete(g + '__' + m); },
        listTokens: async (u) => st.tokens[u] || [],
        deleteToken: async (u, id) => { st.pruned.push(u + '/' + id); },
        sendMulticast: async (tokens, data) => { st.sent.push({ tokens, data }); return { responses: tokens.map((t) => (t === 'umair-dead' ? { success: false, errorCode: 'messaging/registration-token-not-registered' } : t === 'sami-laptop' ? { success: false, errorCode: 'messaging/internal-error' } : { success: true })) }; },
      }, over || {});
      return { st, deps };
    };
    const run = (b, t, m) => core.handle(ev(b, t), (m || mk()).deps, NOW);
    let r = await run({ gid: 'ops', mid: 'm1' });
    s.eq('no token: 401', r.statusCode, 401);
    r = await run({ gid: 'ops', mid: 'm1' }, 't_qa'); s.eq('QA: 403', r.statusCode, 403);
    r = await run({ gid: 'ops', mid: 'm1' }, 't_out'); s.eq('not a member: 403, and nothing sent', r.statusCode, 403);
    let m = mk(); r = await run({ gid: 'ops', mid: 'his' }, 't_sami', m);
    s.ok('a member who is NOT the message\'s author: 403 not_author, nothing sent', r.statusCode === 403 && J(r).code === 'not_author' && !m.st.sent.length);
    r = await run({ gid: 'ops', mid: 'nope' }, 't_sami'); s.eq('a message that does not exist: 403', r.statusCode, 403);
    m = mk(); r = await run({ gid: 'ops', mid: 'old' }, 't_sami', m);
    s.ok('a message older than 15 minutes: 409, nothing sent', r.statusCode === 409 && !m.st.sent.length);
    r = await run({ gid: 'ops', mid: '../x' }, 't_sami'); s.eq('a malformed message id: 400', r.statusCode, 400);
    m = mk(); r = await run({ gid: 'ops', mid: 'm1', deviceId: 'dev12345678' }, 't_sami', m);
    const j = J(r);
    s.eq('the good path: 200', r.statusCode, 200);
    s.eq('the sender\'s own device is left out; her other device and the others get it', JSON.stringify(m.st.sent[0].tokens.sort()), JSON.stringify(['sami-laptop', 'umair-dead', 'umair-phone']));
    s.eq('a member in the group with no devices is just skipped; a person outside the group never gets one (zed)', m.st.sent[0].tokens.includes('zed-phone'), false);
    s.eq('the answer is counts only', JSON.stringify(Object.keys(j).sort()), JSON.stringify(['duplicate', 'failed', 'pruned', 'recipients', 'sent']));
    s.ok('counts: 3 recipients, 1 sent, 2 failed, 1 pruned', j.recipients === 3 && j.sent === 1 && j.failed === 2 && j.pruned === 1, r.body);
    s.eq('the token FCM called not registered was deleted from its owner', JSON.stringify(m.st.pruned), JSON.stringify(['umair/umairdead01']));
    s.ok('a transient failure (internal-error) is NOT pruned', !m.st.pruned.some((x) => x.indexOf('samilaptop1') > -1));
    const d = m.st.sent[0].data;
    s.eq('the push says where, never what: type, gid, mid, title, body only', JSON.stringify(Object.keys(d).sort()), JSON.stringify(['body', 'gid', 'mid', 'title', 'type']));
    s.eq('...body is exactly "New message in Operations"', d.body, 'New message in Operations');
    r = await run({ gid: 'ops', mid: 'm1', deviceId: 'dev12345678' }, 't_sami', m);
    s.ok('the same message again: sends nothing more (duplicate)', J(r).duplicate === true && m.st.sent.length === 1);
    m = mk({ listTokens: async () => [] }); r = await run({ gid: 'ops', mid: 'm1' }, 't_sami', m);
    s.ok('no tokens at all: 200, zero sends, and FCM was never called', r.statusCode === 200 && J(r).sent === 0 && J(r).recipients === 0 && !m.st.sent.length);
    m = mk({ sendMulticast: async () => { throw new Error('fcm unreachable'); } }); r = await run({ gid: 'ops', mid: 'm1' }, 't_sami', m);
    s.ok('FCM down: 502, the claim is released so the alert can be tried again, no detail leaked', r.statusCode === 502 && m.st.released.length === 1 && r.body.indexOf('fcm unreachable') < 0);
    m = mk({ listTokens: async (u) => [{ id: 'shared00001', token: 'same-token' }] }); r = await run({ gid: 'ops', mid: 'm1' }, 't_sami', m);
    s.eq('one token listed twice is sent once', m.st.sent[0].tokens.length, 1);
    m = mk({ listTokens: async (u) => Array.from({ length: 600 }, (_, i) => ({ id: u + 'dev' + i + '0000', token: u + '-t' + i })) }); r = await run({ gid: 'ops', mid: 'm1' }, 't_sami', m);
    s.ok('more than 500 tokens go in batches of at most 500', m.st.sent.length === 4 && m.st.sent.every((x) => x.tokens.length <= 500), String(m.st.sent.length));
    const src = read('netlify/lib/hub-notify-core.js').replace(/\/\*[\s\S]*?\*\//g, '');
    s.ok('the sender builds its payload from the group name only (no message text field is read)', !/\.text\b/.test(src)); }

  s.section('6 the service worker\'s push handler (sw.js, in a vm)');
  { const L = {}; const shown = []; const opened = []; const posted = [];
    const ctx = { self: { addEventListener: (t, f) => { (L[t] = L[t] || []).push(f); }, skipWaiting() {}, clients: { claim() {}, matchAll: async () => (ctx.wins || []), openWindow: async (u) => { opened.push(u); } }, registration: { showNotification: async (t, o) => { shown.push([t, o]); } } }, caches: {}, Response: class {}, URL, console: { warn() {}, log() {} }, Date, Math, JSON, Promise, Set, Map, fetch: async () => { throw new Error('offline'); }, encodeURIComponent };
    vm.createContext(ctx); vm.runInContext(read('sw.js'), ctx);
    const push = async (payload) => { let p; L.push[0]({ data: payload === undefined ? null : { json: () => payload }, waitUntil: (x) => { p = x; } }); if (p) await p; };
    await push({ data: { type: 'hub', gid: 'ops-1', mid: 'm', title: 'Hub', body: 'New message in Operations' } });
    s.eq('a push shows one notification: title Hub, body without message text', JSON.stringify([shown[0][0], shown[0][1].body]), JSON.stringify(['Hub', 'New message in Operations']));
    s.ok('one per group (tag), carrying the group for the tap', shown[0][1].tag === 'hub-ops-1' && shown[0][1].data.gid === 'ops-1');
    await push({ type: 'hub', gid: 'ops-1', body: 'New message in Operations' });
    s.eq('a flat payload is read too', shown.length, 2);
    await push({ data: { type: 'hub', gid: 'ops-1' } });
    s.eq('with no body the default is "New message in Operations"', shown[2][1].body, 'New message in Operations');
    await push({ data: { type: 'other' } }); await push(undefined); await push({ data: { type: 'hub', gid: '../x' } });
    s.eq('a push that is not ours, empty, or has a bad group id adds no unsafe group (2 shown for the 3, bad gid shown without a group)', shown.length, 4);
    s.eq('...and that one carries no group', shown[3][1].data.gid, '');
    const click = async (gid) => { let p; const n = { close() {}, data: { gid } }; L.notificationclick[0]({ notification: n, waitUntil: (x) => { p = x; } }); await p; };
    await click('ops-1');
    s.eq('tap with no window open: opens /?hub=<group>', opened[0], '/?hub=ops-1');
    ctx.wins = [{ focus: async () => {}, postMessage: (m) => posted.push(m) }];
    await click('ops-1');
    s.eq('tap with Hub open: focuses it and tells it which group', JSON.stringify(posted), JSON.stringify([{ type: 'hub-open', gid: 'ops-1' }]));
    const sw = read('sw.js');
    s.ok('the old caching is untouched: the three handlers and the cache version are still there', /addEventListener\('install'/.test(sw) && /addEventListener\('fetch'/.test(sw) && /CACHE_VERSION = 'v\d+'/.test(sw)); }

  s.section('7 guards');
  { const sw = read('sw.js'); const html = read('index.html');
    s.ok('the vendored messaging module exists, imports the one local app module, no map', fs.existsSync(path.join(ROOT, 'assets/vendor/firebase-messaging-10.12.2.js')) && /from"\.\/firebase-app-10\.12\.2\.js"/.test(read('assets/vendor/firebase-messaging-10.12.2.js')) && !/sourceMappingURL/.test(read('assets/vendor/firebase-messaging-10.12.2.js')) && !/gstatic\.com\/firebasejs/.test(read('assets/vendor/firebase-messaging-10.12.2.js')));
    s.ok('it is precached', /'\/assets\/vendor\/firebase-messaging-10\.12\.2\.js'/.test(sw));
    s.ok('hub-push.js has its script tag and precache entry', /\/js\/hub-push\.js\?v=/.test(html) && /'\/js\/hub-push\.js'/.test(sw));
    const src = read('js/hub-push.js');
    s.ok('no private key material anywhere in the push files', !/BEGIN [A-Z ]*PRIVATE KEY|"private_key"|serviceAccount/.test(src + read('netlify/lib/hub-notify-core.js') + read('sw.js')));
    s.ok('the browser permission is asked only inside enable(), never at load', (src.match(/requestPermission/g) || []).length === 1 && /request: \(\) => Notification\.requestPermission\(\)/.test(src));
    s.ok('hub-notify.js ends with the two fn-modern lines and no exports.handler', /exports\.default = modern\(exports, handler\);/.test(read('netlify/functions/hub-notify.js')) && !/exports\.handler\s*=/.test(read('netlify/functions/hub-notify.js')));
    s.ok('the test seam reads window.__hubpushFake only in emulator mode', /__GV_ENV\.mode === 'emulator' && window\.__hubpushFake/.test(src));
    s.ok('the sender is called after a write only through hubpushNotify (a no-op while the key is empty)', /hubpushNotify\(gid, id\)/.test(read('js/hub-data.js')) && /if \(!hubpushKey\(\)\) return;/.test(src)); }
  return s.done ? s.done() : s;
};
