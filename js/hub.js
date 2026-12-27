/* Hub (phase 0, view only): the team chat in the new look, full height under the top bar. ui-kit/src/screens/Hub.tsx draws it with made-up sample
   messages; nothing is read from or written to Firestore, so there is no rule to publish and no live data involved.
   OFF for everyone: HUB_PILOT_USERS is an explicit list of sign-in names (empty = nobody), ON TOP of the kit's own flag (KIT_PILOT_USERS in
   js/kit-mount.js): a person sees the page only when they are on both lists. Neither list is edited by the emulator test; it pushes a name in
   from the page console, the same way the other kit screens are tested (dev/emulator/hub-screen.js).
   Layout: css/main.css (hub-shell block) makes #main-content fill the window under the top bar while #hub-host is in it; the thread hides the
   phone bottom bar through the host's data-thread attribute. Nothing here adds a class to the body, so leaving the page needs no clean-up. */
const HUB_PILOT_USERS = [];   // sign-in names (session.u). Empty = off for everyone. Add a name only with the owners' yes.
const HUB_PAGE = 'hub';

const hubSess = () => { try { return typeof session !== 'undefined' && session ? session : null; } catch (e) { return null; } };
function hubEnabled() {
  const s = hubSess();
  return !!(s && s.u && HUB_PILOT_USERS.indexOf(s.u) > -1);
}
const hubCanSee = () => hubEnabled() && typeof kitEnabled === 'function' && kitEnabled();   // the navigation predicate (js/shared.js, typeof-guarded)

/* The real heights of the old shell, measured, not assumed: the top bar's bottom edge (52px, 48px on a phone, +30px under the admin banner)
   and, on a phone, the top of the bottom bar. css/main.css reads them as --hub-top and --hub-bottom. */
function hubFit() {
  try {
    const de = document.documentElement;
    const bar = document.querySelector('#scr-app .topbar');
    const nav = document.getElementById('mob-nav');
    const top = bar ? Math.max(0, Math.round(bar.getBoundingClientRect().bottom)) : 52;
    const navShown = nav && getComputedStyle(nav).display !== 'none';
    const bottom = navShown ? Math.max(0, Math.round(window.innerHeight - nav.getBoundingClientRect().top)) : 0;
    de.style.setProperty('--hub-top', top + 'px');
    de.style.setProperty('--hub-bottom', bottom + 'px');
  } catch (e) { /* the css fallbacks (52px, 0) apply */ }
}
let _hubFitBound = false;
function hubBindFit() {
  if (_hubFitBound || typeof window === 'undefined') return;
  _hubFitBound = true;
  window.addEventListener('resize', () => { if (document.getElementById('hub-host')) hubFit(); });
  window.addEventListener('orientationchange', () => setTimeout(() => { if (document.getElementById('hub-host')) hubFit(); }, 200));
}

function hubRenderPage(m) {
  if (!m) return;
  while (m.firstChild) m.removeChild(m.firstChild);
  if (!hubCanSee()) {
    const d = document.createElement('div');
    d.className = 'card'; d.textContent = 'This page is not available for your account.';
    m.appendChild(d);
    return;
  }
  const host = document.createElement('div');
  host.id = 'hub-host';
  m.appendChild(host);
  hubBindFit();
  hubFit();
  const me = hubSess();
  kitMount(host, 'Hub', { me: me && me.u }, () => {
    if (host.isConnected !== false) host.textContent = 'Hub could not load. Open another page and come back.';
  });
}

if (typeof module !== 'undefined' && module.exports) module.exports = { HUB_PILOT_USERS, HUB_PAGE, hubEnabled, hubCanSee, hubRenderPage, hubFit };
