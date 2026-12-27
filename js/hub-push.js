/* Hub phone alerts, client half (Firebase Cloud Messaging web push). BUILT BUT OFF.
   OFF means: HUB_VAPID_PUBLIC_KEY below is empty, so this file shows nothing, asks nothing, stores nothing and calls nothing. The owners turn it on at go-live
   (NOTES.md "Hub phase 2", live steps), together with the hub-db rules, the Hub flag and the server's permission to send.

   What it does once on:
     - Hub shows a quiet line "Turn on alerts on this phone". The browser's own permission question appears ONLY after the person taps "Turn on"
       (never on page load). On an iPhone not yet added to the Home Screen it shows the hint instead (iOS web push works only for a Home Screen app).
     - After the tap it gets this phone's FCM token (with the one public key below, through the app's own service worker /sw.js) and stores it in
       hub-db: hub_devices/<person>/tokens/<device id>. The device id is made here once per phone and kept on it. Nobody else can read that document
       (rules candidate), the server (hub-notify) reads it with the Admin SDK.
     - Tokens can change: every time Hub opens on an alerts-on phone the token is asked for again (the SDK answers from its cache) and, if it changed, stored again.
     - SIGN OUT (js/auth.js doLogout -> hubpushOffDevice): this device's token document is deleted and the FCM token is deleted, both before the session
       ends, each bounded to a few seconds so a bad network never blocks signing out. If the document delete is refused or lost, deleting the FCM token still makes the
       phone unreachable: FCM reports that token as not registered on the next send and hub-notify deletes the leftover document.
     - Sending: after a message is written (js/hub-data.js backend.send) hubpushNotify asks the server function hub-notify to push to the other members.
       The push carries NO message text, only "New message in <group>", so a locked screen never shows what was said.
   Everything outside is handed in (hubpushController(deps)), so the tests run it with fakes. FCM itself cannot run in the emulator or the sandbox.

   PASTE HERE (Ammar, at go-live): the PUBLIC web push key, Firebase Console > Project settings > Cloud Messaging > Web configuration > Web Push certificates
   > Generate key pair > copy the "Key pair" value (the public half). NEVER paste the private key anywhere in this repository. */
const HUB_VAPID_PUBLIC_KEY = '';
const HUBPUSH_FN = '/.netlify/functions/hub-notify';
/* TEST SEAM, emulator only: dev/emulator/hub-live.js puts {messaging, perm, notify} in window.__hubpushFake so the browser test can run the whole flow with a fake
   messaging layer (FCM cannot run in the emulator). It is read ONLY when js/env.js says mode 'emulator' (a local host); on the real site hubpushKey() is the constant. */
function hubpushFake() {
  try { return typeof window !== 'undefined' && window.__GV_ENV && window.__GV_ENV.mode === 'emulator' && window.__hubpushFake ? window.__hubpushFake : null; } catch (e) { return null; }
}
function hubpushKey() { return hubpushFake() ? 'fake-key-for-the-emulator-test' : HUB_VAPID_PUBLIC_KEY; }
const HUBPUSH_BOUND_MS = 4000;
const HUBPUSH_LATER_MS = 14 * 24 * 3600 * 1000;

function hubpushDeviceIdOk(s) { return typeof s === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(s); }
function hubpushIsIos(nav) {
  const n = nav || {};
  const ua = String(n.userAgent || '');
  return /iPad|iPhone|iPod/.test(ua) || (n.platform === 'MacIntel' && Number(n.maxTouchPoints) > 1);
}
const hubpushBound = (p, ms) => Promise.race([Promise.resolve(p).then(() => true, () => false), new Promise((r) => setTimeout(() => r(false), ms || HUBPUSH_BOUND_MS))]);

/* deps = { vapidKey, me, store:{putDevice(id, token, platform), deleteDevice(id)}|null,
            messaging:{ supported():Promise<bool>, getToken():Promise<string>, deleteToken():Promise<any> }|null,
            perm:{ get():'default'|'granted'|'denied'|'unsupported', request():Promise<string> },
            storage:{ get(k), set(k,v), remove(k) }, ios:bool, standalone:bool, deviceId():string, now():number, platform:'ios'|'android'|'web' } */
function hubpushController(deps) {
  const me = deps.me;
  const kOn = 'hubpush:on:' + me, kLater = 'hubpush:later:' + me;
  const now = deps.now || (() => Date.now());
  const subs = new Set();
  let st = { status: 'hidden' };
  const set = (status) => { st = { status }; subs.forEach((f) => { try { f(); } catch (e) { /* a listener must not break the rest */ } }); };
  const live = () => !!(deps.vapidKey && deps.me && deps.store && deps.messaging && deps.perm);   // anything missing = the feature is simply not there
  const later = () => { const t = Number(deps.storage.get(kLater)); return t > 0 && now() - t < HUBPUSH_LATER_MS; };
  async function savedToken() {
    let tok = '';
    try { tok = await deps.messaging.getToken(); } catch (e) { return ''; }
    return typeof tok === 'string' ? tok : '';
  }
  async function start() {
    if (!live()) return set('hidden');
    let ok = false;
    try { ok = await deps.messaging.supported(); } catch (e) { ok = false; }
    if (deps.ios && !deps.standalone) return set(later() ? 'hidden' : 'ios');   // iPhone Safari tab: alerts need Hub on the Home Screen
    if (!ok) return set('hidden');
    const perm = deps.perm.get();
    if (deps.storage.get(kOn) && perm === 'granted') {
      // already on: ask again for the token (a rotated one is stored), never prompts
      const tok = await savedToken();
      if (tok) { try { await deps.store.putDevice(deps.deviceId(), tok, deps.platform || 'web'); } catch (e) { /* tried again next time Hub opens */ } return set('on'); }
      deps.storage.remove(kOn);
    }
    if (perm === 'denied' || perm === 'unsupported') return set('hidden');
    return set(later() ? 'hidden' : 'ask');
  }
  async function enable() {                       // only ever called from the person's tap
    if (!live()) return;
    if (deps.ios && !deps.standalone) return set('ios');   // never ask the browser from an iPhone Safari tab
    set('busy');
    try {
      const p = await deps.perm.request();
      if (p !== 'granted') return set(p === 'denied' ? 'blocked' : 'ask');
      const tok = await savedToken();
      if (!tok) return set('error');
      await deps.store.putDevice(deps.deviceId(), tok, deps.platform || 'web');
      deps.storage.set(kOn, '1'); deps.storage.remove(kLater);
      set('on');
    } catch (e) { set('error'); }
  }
  /* Turn alerts off on THIS phone: the document, then the FCM token. Bounded; never throws. Used by "Turn off" and by sign out. */
  async function off() {
    if (!deps.store || !deps.messaging) { deps.storage && deps.storage.remove(kOn); return { doc: true, token: true }; }
    const doc = await hubpushBound(deps.store.deleteDevice(deps.deviceId()), deps.boundMs);
    const token = await hubpushBound(deps.messaging.deleteToken(), deps.boundMs);
    deps.storage.remove(kOn);
    return { doc, token };
  }
  return {
    start, enable, off,
    async disable() { await off(); await start(); },
    dismiss() { deps.storage.set(kLater, String(now())); set('hidden'); },
    getState: () => st,
    subscribe(f) { subs.add(f); return () => { subs.delete(f); }; },
  };
}

/* ---- the real page ---- */
function hubpushStorage() {
  return {
    get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
    remove: (k) => { try { localStorage.removeItem(k); } catch (e) { /* nothing */ } },
  };
}
function hubpushPageDeviceId(storage) {
  let id = storage.get('hub-device-id');
  if (!hubpushDeviceIdOk(id)) {
    const a = new Uint8Array(12); crypto.getRandomValues(a);
    id = 'd' + Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
    storage.set('hub-device-id', id);
  }
  return id;
}
async function hubpushRealMessaging(vapidKey) {
  const mod = await import('/assets/vendor/firebase-messaging-10.12.2.js');
  const app = window.hubdbSdk && window.hubdbSdk.app;
  let messaging = null;
  const get = () => { if (!messaging) messaging = mod.getMessaging(app); return messaging; };
  return {
    supported: async () => !!app && typeof Notification !== 'undefined' && 'serviceWorker' in navigator && (await mod.isSupported()),
    // the app's own service worker (sw.js) receives the push, so no second worker (firebase-messaging-sw.js) is needed
    getToken: async () => mod.getToken(get(), { vapidKey, serviceWorkerRegistration: await navigator.serviceWorker.ready }),
    deleteToken: async () => mod.deleteToken(get()),
  };
}
/* backend = the hub-db backend (js/hub-data.js), or null where hub-db may not be used (then the feature is simply not there). */
function hubpushForPage(me, backend) {
  if (!hubpushKey() || !me || !backend || typeof navigator === 'undefined') return null;
  const storage = hubpushStorage();
  let lazy = null;
  const messaging = {
    supported: async () => { lazy = lazy || hubpushRealMessaging(HUB_VAPID_PUBLIC_KEY); try { return await (await lazy).supported(); } catch (e) { return false; } },
    getToken: async () => (await (lazy = lazy || hubpushRealMessaging(HUB_VAPID_PUBLIC_KEY))).getToken(),
    deleteToken: async () => (await (lazy = lazy || hubpushRealMessaging(HUB_VAPID_PUBLIC_KEY))).deleteToken(),
  };
  const ios = hubpushIsIos(navigator);
  const fake = hubpushFake();
  if (fake) return hubpushController({ vapidKey: hubpushKey(), me, store: backend, messaging: fake.messaging, storage, ios: false, standalone: true, perm: fake.perm, deviceId: () => hubpushPageDeviceId(storage), platform: 'web', boundMs: 1500 });
  return hubpushController({
    vapidKey: HUB_VAPID_PUBLIC_KEY, me, store: backend, messaging, storage, ios,
    standalone: !!(navigator.standalone || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)),
    perm: { get: () => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission), request: () => Notification.requestPermission() },
    deviceId: () => hubpushPageDeviceId(storage),
    platform: ios ? 'ios' : /Android/.test(navigator.userAgent || '') ? 'android' : 'web',
  });
}
/* js/auth.js doLogout calls this BEFORE signOut: this phone stops getting alerts for this person. Never throws, bounded. */
async function hubpushOffDevice() {
  try {
    const s = typeof session !== 'undefined' && session ? session : null;
    if (!hubpushKey() || !s || !s.u) return null;
    const storage = hubpushStorage();
    if (!storage.get('hubpush:on:' + s.u)) return null;           // alerts were never turned on here: nothing to remove
    const backend = typeof hubdbForPage === 'function' ? hubdbForPage(s.u) : null;
    const c = hubpushForPage(s.u, backend);
    const r = c ? await c.off() : null;
    if (backend && backend.close) backend.close();
    return r;
  } catch (e) { return null; }
}
if (typeof window !== 'undefined') window.hubpushOffDevice = hubpushOffDevice;
/* After a message is written: ask the server to push to the others. Fire and forget; the server sends once per message whatever happens here. */
async function hubpushNotify(gid, mid) {
  if (!hubpushKey()) return;
  const fake = hubpushFake();
  if (fake && fake.notify) { try { fake.notify(gid, mid); } catch (e) { /* test hook */ } return; }
  try {
    const u = typeof auth !== 'undefined' && auth ? auth.currentUser : null;
    if (!u) return;
    const token = await u.getIdToken();
    await fetch(HUBPUSH_FN, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ gid, mid, deviceId: hubpushPageDeviceId(hubpushStorage()) }) });
  } catch (e) { /* alerts are best effort; the message itself is already saved */ }
}

/* A tap on an alert asks for one group. The service worker posts {type:'hub-open', gid} to a window that is open, or opens /?hub=<gid>. */
function hubpushOpenGroup(gid) {
  if (typeof gid !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(gid)) return;
  window.__hubFocusGid = gid;
  try { if (typeof hubCanSee === 'function' && hubCanSee() && typeof showPage === 'function') showPage('hub'); } catch (e) { /* not signed in yet */ }
  window.dispatchEvent(new CustomEvent('hub-open-group', { detail: gid }));
}
if (typeof window !== 'undefined' && typeof navigator !== 'undefined' && navigator.serviceWorker && HUB_VAPID_PUBLIC_KEY) {
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.type === 'hub-open') hubpushOpenGroup(e.data.gid); });
  try {
    const g = new URLSearchParams(location.search).get('hub');
    if (g) { let n = 0; const t = setInterval(() => { n++; if ((typeof session !== 'undefined' && session && typeof hubCanSee === 'function' && hubCanSee()) || n > 40) { clearInterval(t); if (n <= 40) hubpushOpenGroup(g); } }, 500); }
  } catch (e) { /* no query */ }
}

if (typeof module !== 'undefined' && module.exports) module.exports = { HUB_VAPID_PUBLIC_KEY, hubpushController, hubpushIsIos, hubpushDeviceIdOk, HUBPUSH_BOUND_MS };
