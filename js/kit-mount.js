/* kit-mount: how the old pages show a screen of the new kit (ui-kit/, React + shadcn, built into /kit/ at deploy).
   The kit is OFF for everyone: KIT_PILOT_USERS is an explicit list of sign-in names, like OLK_PILOT_USERS in js/order-lookup.js,
   and an empty list means nobody. Nothing here runs, loads or fetches anything until a page asks to mount a kit screen, and a page
   only asks when kitEnabled() is true, so with the list empty this file costs one parse and nothing else.

     kitMount(hostEl, 'ScreenName', props, fallback)  -> Promise<boolean>   true = the kit screen is showing in hostEl.
         If the flag is off, the kit cannot be loaded (offline, no build, slow network) or the screen throws, the fallback()
         is called once (the caller draws the OLD screen) and the promise resolves false. It never rejects.
     kitUnmount(hostEl)                               call from EVERY path that replaces or leaves the screen. Safe to call
         when nothing is mounted, and safe while the kit is still loading (the pending mount is cancelled).

   Loading: /kit/manifest.json (never cached) names the one hashed script and the one hashed stylesheet; they are added to the page
   the first time a screen is mounted, with the same single-flight, time-out and retry rules as gvLib in js/shared.js. sw.js does not
   cache /kit/ (like /hrm/): offline, the kit does not load and the old screen shows. Roll back = empty KIT_PILOT_USERS and deploy.

   The kit's CSS is scoped to .grvy-kit (the host element), so it cannot restyle the old page. The host gets data-theme from
   <html data-theme> and follows it while mounted. One React root per host; no state is shared between screens. */

const KIT_PILOT_USERS = [];   // sign-in names (session.u). Empty = off for everyone. Add a name only with the owners' yes.
const KIT_LOAD_MS = 11000;

const kitSess = () => { try { return typeof session !== 'undefined' && session ? session : null; } catch (e) { return null; } };
function kitEnabled() {
  const s = kitSess();
  return !!(s && s.u && KIT_PILOT_USERS.indexOf(s.u) > -1);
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

function kitLoad() {
  if (_kitLoading) return _kitLoading;
  if (typeof window !== 'undefined' && window.GRVYKit && typeof window.GRVYKit.mount === 'function') return (_kitLoading = Promise.resolve(window.GRVYKit));
  const p = fetch('/kit/manifest.json', { cache: 'no-store' })
    .then(r => { if (!r.ok) throw new Error('kit manifest ' + r.status); return r.json(); })
    .then(m => {
      if (!kitManifestOk(m)) throw new Error('kit manifest has an unexpected shape');
      return new Promise((resolve, reject) => {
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
      });
    });
  _kitLoading = p;
  p.catch(() => { if (_kitLoading === p) _kitLoading = null; });   // a failed load is tried again next time
  return p;
}

function kitMount(hostEl, screenName, props, fallback) {
  let used = false;
  const fall = why => {
    if (why) console.warn('[kit] ' + screenName + ': ' + why + '; showing the old screen');
    if (used) return false;
    used = true;
    try { if (typeof fallback === 'function') fallback(); } catch (e) { console.error('[kit] fallback failed', e); }
    return false;
  };
  if (!hostEl || !kitEnabled()) { fall(); return Promise.resolve(false); }
  _kitSweep();
  const token = {};
  _kitPending.set(hostEl, token);
  return kitLoad().then(kit => {
    if (_kitPending.get(hostEl) !== token || !hostEl.isConnected) return false;   // left or replaced while loading: draw nothing
    hostEl.setAttribute('data-theme', kitThemeOf());
    kit.mount(hostEl, screenName, props || {}, err => {                              // a render error after mount
      console.error('[kit] ' + screenName + ' failed', err);
      setTimeout(() => { kitUnmount(hostEl); fall('render error'); }, 0);   // not inside React's own commit
    });
    _kitPending.delete(hostEl);
    _kitHosts.add(hostEl);
    _kitWatchTheme();
    return true;
  }).catch(err => {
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

if (typeof module !== 'undefined' && module.exports) module.exports = { KIT_PILOT_USERS, kitEnabled, kitManifestOk, kitMount, kitUnmount, kitLoad };
