/* kit-mount: how the old pages show a screen of the new kit (ui-kit/, React + shadcn, built into /kit/ at deploy).
   The kit is OFF for everyone: KIT_PILOT_USERS (all screens) and KIT_PILOT_SCREENS (one screen or 'Screen:view' at a time) are explicit lists of
   sign-in names, like OLK_PILOT_USERS in js/order-lookup.js, and empty means nobody. Nothing here runs, loads or fetches anything until a page asks to mount a kit screen, and a page
   only asks when kitEnabled() is true, so with the list empty this file costs one parse and nothing else.

     kitMount(hostEl, 'ScreenName', props, fallback)  -> Promise<boolean>   true = the kit screen is showing in hostEl.
         If the flag is off, the kit cannot be loaded (offline, no build, slow network) or the screen throws, the fallback()
         is called once (the caller draws the OLD screen) and the promise resolves false. It never rejects.
     kitUnmount(hostEl)                               call from EVERY path that replaces or leaves the screen. Safe to call
         when nothing is mounted, and safe while the kit is still loading (the pending mount is cancelled).

   Loading: /kit/manifest.json (never cached) names the one hashed script and the one hashed stylesheet; they are added to the page
   the first time a screen is mounted, with the same single-flight, time-out and retry rules as gvLib in js/shared.js. sw.js does not
   cache /kit/ (like /hrm/): offline, the kit does not load and the old screen shows. Roll back, no deploy: set settings/kit_pilot {off:true} (owners, Firebase Console) = every
   kit screen draws the old screen on its next mount; or localStorage grvy_kit_off='1' on one device. Roll back with a deploy: empty the lists.

   Before a screen opens (listed people only): at sign-in (the page looks every 500 ms) the one-document off-switch is read, so a screen opened in the first seconds finds the answer;
   and a page that is about to read the data of a kit screen calls kitPrepare(), so the manifest and the script load and run while the data is on its way.

   Early boot (listed people only, a few seconds after sign-in; kitWarm / kitBoot below): the two hashed files are fetched into the browser cache, then the
   off-switch is read, and ONLY if it says "on" the stylesheet and script are added to the page (nothing is mounted or drawn) and the kit draws one made-up
   screen off the page (GRVYKit.warm) so the real first draw is not the first run of that code. The switch answer is re-read every 15 s while the page is
   visible, so a screen never waits for the network at the moment it opens; "off" still reaches a screen within about 20 s plus the next navigation, and an
   "off" answer means the script is never added. Everyone not on a list: nothing runs, loads or fetches.

   The kit's CSS is scoped to .grvy-kit (the host element), so it cannot restyle the old page. The host gets data-theme from
   <html data-theme> and follows it while mounted. One React root per host; no state is shared between screens. */

const KIT_PILOT_USERS = [];   // sign-in names for EVERY kit screen. Empty = off for everyone. Keep it empty for a one-screen pilot: use KIT_PILOT_SCREENS.
/* One screen at a time: key = a screen name or 'Screen:view' (e.g. 'Courier:analytics'), value = the sign-in names it is on for. Empty = off for everyone.
   Only a call site that passes its key to kitEnabled(key) consults this map; a call site that passes nothing sees KIT_PILOT_USERS only. */
const KIT_PILOT_SCREENS = {'Courier:analytics': ['afnan', 'ammar', 'mustafa'],
  'Roles:people': [], 'Roles:cover': [], 'Roles:leaver': [], 'Roles:log': [], 'Roles:signup': []};   // the role-giving screens (js/roles-page.js), one flag each, off
const KIT_LOAD_MS = 11000;      // how long the script may keep loading in the background (a retry is allowed after that)
/* How long a screen waits for the kit before today's screen is drawn. If the kit arrives AFTER this, it is ignored for that mount: today's screen stays
   (no swap, no second render) and the arrival is counted as 'late'. The next mount finds the kit already in memory and uses it. */
const KIT_FALLBACK_MS = 3000;
const KIT_SWITCH_MS = 2500;     // how long the remote off-switch may take to answer before the old screen is drawn (inside KIT_FALLBACK_MS, so it is counted on its own)
const KIT_SWITCH_TTL = 20000;   // an answer is reused this long, so the switch is felt within ~20 s even without navigating
const KIT_OFF_KEY = 'grvy_kit_off';       // localStorage '1' = kit off on THIS device
const KIT_STATS_KEY = 'grvy_kit_stats';   // localStorage: counters kept on THIS device only, never sent anywhere

const kitSess = () => { try { return typeof session !== 'undefined' && session ? session : null; } catch (e) { return null; } };
function kitDeviceOff() { try { return typeof localStorage !== 'undefined' && localStorage.getItem(KIT_OFF_KEY) === '1'; } catch (e) { return false; } }
/* The QA look-only login (claude@groovy.op, qaCanLook() in js/shared.js, the branch claude/qa-look-everywhere) sees every kit screen, for ITSELF only. Absent function = false,
   so until qaCanLook exists this changes nothing. It is only a "who": the device switch and settings/kit_pilot {off:true} still win (kitDeviceOff here, the remote read in kitMount),
   the fallback to today's screen is unchanged, and every kit button calls today's own function, whose guards (and the QA write guard + the rules) refuse a save. */
function kitQa() { try { return typeof qaCanLook === 'function' && qaCanLook() === true; } catch (e) { return false; } }
function kitEnabled(key) {
  const s = kitSess();
  if (!(s && s.u) || kitDeviceOff()) return false;
  if (kitQa()) return true;
  if (KIT_PILOT_USERS.indexOf(s.u) > -1) return true;
  if (!key) return false;
  const base = String(key).split(':')[0];
  return [key, base].some(k => Array.isArray(KIT_PILOT_SCREENS[k]) && KIT_PILOT_SCREENS[k].indexOf(s.u) > -1);
}

/* Counters for the pilot (this device only): how many screens mounted, how many fell back and why, the last load time. Read with kitStats(). */
let _kitLastFall = { k: '', at: 0 };
function kitCount(field, extra) {
  try {
    if (typeof localStorage === 'undefined') return;
    if (field === 'fallbacks' || field === 'slowFallbacks') {   // a page that repaints while its data loads asks again and again: the same failure inside 3 s is one
      const k = String(extra && extra.lastFallback || ''), now = Date.now();
      if (k && _kitLastFall.k === k && now - _kitLastFall.at < 3000) return;
      _kitLastFall = { k, at: now };
    }
    const o = JSON.parse(localStorage.getItem(KIT_STATS_KEY) || '{}') || {};
    o[field] = (o[field] || 0) + 1;
    if (extra) Object.keys(extra).forEach(k => { o[k] = extra[k]; });
    localStorage.setItem(KIT_STATS_KEY, JSON.stringify(o));
  } catch (e) { /* counting never breaks a screen */ }
}
function kitStats() { try { return JSON.parse(localStorage.getItem(KIT_STATS_KEY) || '{}') || {}; } catch (e) { return {}; } }

/* The remote off-switch: the document settings/kit_pilot ({off:true}). The settings collection is readable by every signed-in user and writable by owners
   only (the rules file, unchanged), so this adds NO write path and no rule. Absent document = on; {off:true} = every kit screen draws the old screen on its
   next mount. Only a signed-in user already on a pilot list reaches this read (kitMount asks only when kitEnabled() was true). If the answer cannot be read
   in KIT_SWITCH_MS (offline, denied, slow) the old screen is drawn: unknown means off. Answers: false = on, true = switched off, 'unknown'. */
let _kitSwitch = null;   // { at, off } the last answer
let _kitSwitchFlight = null;   // the read in flight, so kitPrepare and the mount that follows it share ONE read
function kitSwitchOff(force) {
  if (!force && _kitSwitch && Date.now() - _kitSwitch.at < KIT_SWITCH_TTL) return Promise.resolve(_kitSwitch.off);
  if (!force && _kitSwitchFlight) return _kitSwitchFlight;
  const p = _kitSwitchRead(force);
  _kitSwitchFlight = p;
  const done = () => { if (_kitSwitchFlight === p) _kitSwitchFlight = null; };
  p.then(done, done);
  return p;
}
function _kitSwitchRead(force) {
  if (typeof getDoc !== 'function' || typeof doc !== 'function' || typeof db === 'undefined') return Promise.resolve('unknown');
  const read = Promise.resolve().then(() => getDoc(doc(db, 'settings', 'kit_pilot'))).then(snap => {
    const d = snap && snap.exists && snap.exists() ? snap.data() : null;
    return !!(d && d.off === true);
  });
  const limit = new Promise(res => setTimeout(() => res('unknown'), KIT_SWITCH_MS));
  return Promise.race([read, limit]).catch(() => 'unknown').then(off => { if (!(force && off === 'unknown')) _kitSwitch = { at: Date.now(), off }; return off; });   // a failed re-read never replaces a good answer
}

let _kitLoading = null;      // the one load in flight, or the finished one
const _kitPending = new WeakMap();   // host -> token of the mount that may still land
const _kitHosts = new Set();         // hosts with a mounted screen (for the theme follower)
let _kitThemeObs = null;

function kitThemeOf() {
  try { return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'; } catch (e) { return 'light'; }
}
/* A page that is replaced by innerHTML (every old page does this) cannot call kitUnmount, so its host is simply gone from the document.
   Hosts that are no longer connected are unmounted here, on the next kitMount and on every theme change. */
function _kitSweep() { _kitHosts.forEach(h => { if (!h.isConnected) kitUnmount(h); }); }
function _kitSyncThemes() { _kitSweep(); const t = kitThemeOf(); _kitHosts.forEach(h => h.setAttribute('data-theme', t)); }
function _kitWatchTheme() {
  if (_kitThemeObs || typeof MutationObserver === 'undefined') return;
  _kitThemeObs = new MutationObserver(_kitSyncThemes);
  _kitThemeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
}
function _kitUnwatchTheme() {
  if (_kitThemeObs && !_kitHosts.size) { _kitThemeObs.disconnect(); _kitThemeObs = null; }
}

/* A manifest is trusted only for the shape of its names, so a bad file cannot point the page anywhere else. */
function kitManifestOk(m) {
  return !!m && /^kit-[A-Za-z0-9_-]+\.js$/.test(m.js || '') && /^kit-[A-Za-z0-9_-]+\.css$/.test(m.css || '') && m.global === 'GRVYKit';
}

function kitLoad(gate, manifest) {   // gate (optional): a promise the script and stylesheet wait for; if it rejects nothing is added to the page. manifest (optional): one just read by the warm-up
  if (_kitLoading) return _kitLoading;
  if (typeof window !== 'undefined' && window.GRVYKit && typeof window.GRVYKit.mount === 'function') return (_kitLoading = Promise.resolve(window.GRVYKit));
  const p = (manifest ? Promise.resolve(manifest) : fetch('/kit/manifest.json', { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error('kit manifest ' + r.status); return r.json(); }))
    .then(m => {
      if (!kitManifestOk(m)) throw new Error('kit manifest has an unexpected shape');
      return Promise.resolve(gate).then(() => new Promise((resolve, reject) => {
        let done = false;
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = '/kit/' + m.css;
        link.setAttribute('data-kit', '1');
        document.head.appendChild(link);
        const s = document.createElement('script');
        s.src = '/kit/' + m.js;
        s.setAttribute('data-kit', '1');
        const end = ok => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          if (ok && window.GRVYKit && typeof window.GRVYKit.mount === 'function') resolve(window.GRVYKit);
          else { s.remove(); link.remove(); reject(new Error('kit did not load')); }
        };
        const timer = setTimeout(() => end(false), KIT_LOAD_MS);
        s.onload = () => end(true);
        s.onerror = () => end(false);
        document.head.appendChild(s);
      }));
    });
  _kitLoading = p;
  p.catch(() => { if (_kitLoading === p) _kitLoading = null; });   // a failed load is tried again next time
  return p;
}

function _kitGate() {
  return kitSwitchOff().then(off => {
    if (off === true) throw new Error('switched off');
    if (off) throw new Error('off-switch unreadable');
  });
}
/* kitPrepare(screenKey): a page calls this the moment it starts reading the data a kit screen will show, so the off-switch read, the manifest and the script
   (cached or not) travel and run WHILE the data is on its way, instead of after it. Same gate as a mount (a switched-off kit is never added to the page);
   nothing is mounted or drawn, nothing is written, and a person the flag is not on costs one kitEnabled() check. It never throws and never rejects; if it
   fails, the mount that follows does everything again exactly as before. */
function kitPrepare(screenKey) {
  try {
    if (!kitEnabled(screenKey) || _kitLoading) return;
    const gate = _kitGate();
    gate.catch(() => {});
    kitLoad(gate).catch(() => {});
  } catch (e) { /* preparing never breaks a screen */ }
}

function kitMount(hostEl, screenName, props, fallback, screenKey) {
  let used = false;
  const fall = why => {
    if (why) { console.warn('[kit] ' + screenName + ': ' + why + '; showing the old screen'); if (why === 'switched off') kitCount('switchedOff'); else if (why === 'kit slow') kitCount('slowFallbacks', { lastFallback: screenName + ': ' + why }); else if (why === 'off-switch unreadable') kitCount('switchUnreadable', { lastFallback: screenName + ': ' + why }); else kitCount('fallbacks', { lastFallback: screenName + ': ' + why }); }
    if (used) return false;
    used = true;
    try { if (typeof fallback === 'function') fallback(); } catch (e) { console.error('[kit] fallback failed', e); }
    return false;
  };
  if (!hostEl || !kitEnabled(screenKey || screenName)) { fall(); return Promise.resolve(false); }
  _kitSweep();
  const token = {};
  _kitPending.set(hostEl, token);
  const t0 = Date.now();
  let gaveUp = false;   // true once the old screen was drawn because the kit was too slow: a kit that arrives later is ignored for this mount
  const slowTimer = setTimeout(() => {
    if (_kitPending.get(hostEl) !== token || !hostEl.isConnected) return;   // already mounted, failed, left or replaced
    gaveUp = true;
    _kitPending.delete(hostEl);
    fall('kit slow');
  }, KIT_FALLBACK_MS);
  // The off-switch and the manifest are asked at the same time (one round trip, not two); the script and stylesheet are added only once the
  // switch has answered "on", so a switched-off kit is never downloaded and never runs.
  const gate = _kitGate();
  return Promise.all([gate, kitLoad(gate)]).then(r => r[1]).then(kit => {
    clearTimeout(slowTimer);
    if (gaveUp) { kitCount('late', { lastLateMs: Date.now() - t0 }); return false; }   // too late: today's screen stays, nothing is replaced
    if (_kitPending.get(hostEl) !== token || !hostEl.isConnected) return false;   // left or replaced while loading: draw nothing
    hostEl.setAttribute('data-theme', kitThemeOf());
    kit.mount(hostEl, screenName, props || {}, err => {                              // a render error after mount
      console.error('[kit] ' + screenName + ' failed', err);
      setTimeout(() => { kitUnmount(hostEl); fall('render error'); }, 0);   // not inside React's own commit
    });
    _kitPending.delete(hostEl);
    _kitHosts.add(hostEl);
    _kitWatchTheme();
    kitCount('mounts', { lastLoadMs: Date.now() - t0 });
    return true;
  }).catch(err => {
    clearTimeout(slowTimer);
    if (gaveUp) return false;   // the old screen is already drawn and counted; the load giving up later changes nothing
    if (_kitPending.get(hostEl) === token) _kitPending.delete(hostEl);
    try { if (window.GRVYKit) window.GRVYKit.unmount(hostEl); } catch (e) { /* nothing mounted */ }
    return fall(err && err.message ? err.message : 'load failed');
  });
}

function kitUnmount(hostEl) {
  if (!hostEl) return;
  _kitPending.delete(hostEl);
  _kitHosts.delete(hostEl);
  try { if (typeof window !== 'undefined' && window.GRVYKit) window.GRVYKit.unmount(hostEl); } catch (e) { console.error('[kit] unmount failed', e); }
  _kitUnwatchTheme();
}

/* Warm-up, for the people on a pilot list only: a few seconds after sign-in the two hashed files are fetched at low priority into the browser's
   own cache (they are immutable), so the first screen does not wait for the download. Nothing is added to the page and nothing runs. With both
   lists empty (everyone today) no timer is even started. */
let _kitWarmed = false;
function kitListed() {
  const s = kitSess();
  if (!(s && s.u) || kitDeviceOff()) return false;
  return kitQa() || KIT_PILOT_USERS.indexOf(s.u) > -1 || Object.keys(KIT_PILOT_SCREENS).some(k => Array.isArray(KIT_PILOT_SCREENS[k]) && KIT_PILOT_SCREENS[k].indexOf(s.u) > -1);
}
function kitWarm() {
  if (_kitWarmed || !kitListed()) return Promise.resolve(false);
  _kitWarmed = true;
  return fetch('/kit/manifest.json', { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).then(m => {
    if (!kitManifestOk(m)) return false;
    return Promise.all(['/kit/' + m.js, '/kit/' + m.css].map(u => fetch(u, { priority: 'low' }).then(r => r.arrayBuffer()))).then(() => kitBoot(m)).then(() => true);
  }).catch(() => false);
}
/* Early boot (listed people only): once the files are in the cache AND the off-switch says "on", the script and stylesheet are added now, while the phone
   is idle, so the first screen only has to mount (no script to run in the open's critical path). Nothing is mounted or drawn here. The switch answer is
   re-read every KIT_REFRESH_MS while the page is visible, so it is never older than KIT_SWITCH_TTL when a screen asks and a mount does not wait for the network;
   switching off still reaches a screen within about 20 s plus the next navigation. If anything fails, nothing changes: the screen loads the kit as before. */
const KIT_REFRESH_MS = 15000;
const KIT_SESSION_POLL_MS = 500;   // how often the page looks for a sign-in (a clock check, nothing is fetched)
const KIT_SESSION_POLLS = 160;     // x 500 ms = 80 s, as before
let _kitRefresh = null;
function kitKeepFresh() {
  if (_kitRefresh || typeof setInterval !== 'function') return;
  _kitRefresh = setInterval(() => {
    if (!kitListed() || kitDeviceOff()) { clearInterval(_kitRefresh); _kitRefresh = null; return; }
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    kitSwitchOff(true).catch(() => {});
  }, KIT_REFRESH_MS);
}
function kitBoot(m) {
  return kitSwitchOff().then(off => {
    if (off !== false) return false;
    kitKeepFresh();
    return kitLoad(null, m).then(kit => {
      // a dry run of the screen off the page, when the browser is idle: the first real draw is then not the first run of that code
      const run = () => { try { if (kit && typeof kit.warm === 'function') kit.warm(); } catch (e) { /* a warm-up never breaks anything */ } };
      const ric = typeof window !== 'undefined' ? window['requestIdleCallback'] : null;
      if (typeof ric === 'function') ric.call(window, run, { timeout: 2000 }); else setTimeout(run, 300);
      return true;
    }, () => false);
  }).catch(() => false);
}
if ((KIT_PILOT_USERS.length || Object.keys(KIT_PILOT_SCREENS).length) && typeof setInterval === 'function') {
  let _kitWarmTries = 0;
  const _kitWarmTimer = setInterval(() => {
    if (kitSess() || ++_kitWarmTries > KIT_SESSION_POLLS) {
      clearInterval(_kitWarmTimer);
      if (kitSess()) {
        if (kitListed()) kitSwitchOff().catch(() => {});   // listed people only: the one-document switch read starts at sign-in, so a screen opened in the first seconds finds the answer
        setTimeout(kitWarm, 3000);
      }
    }
  }, KIT_SESSION_POLL_MS);
}

if (typeof module !== 'undefined' && module.exports) module.exports = { kitPrepare, kitWarm, KIT_PILOT_USERS, KIT_PILOT_SCREENS, kitStats, kitSwitchOff, kitEnabled, kitManifestOk, kitMount, kitUnmount, kitLoad };
