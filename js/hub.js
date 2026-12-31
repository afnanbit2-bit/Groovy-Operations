/* Hub (phase 1, emulator only): the team chat in the new look, full height under the top bar. ui-kit/src/screens/Hub.tsx draws it. On the real site it shows
   made-up sample messages and reads or writes nothing; in emulator mode (and only there) js/hub-data.js gives it live groups and messages from the named
   database hub-db, so there is no rule to publish and no live data involved yet.
   OFF for everyone: HUB_PILOT_USERS is an explicit list of sign-in names (empty = nobody), ON TOP of the kit's own flag (KIT_PILOT_USERS in
   js/kit-mount.js): a person sees the page only when they are on both lists. The test login is the exception: it looks, and cannot write (hubQa below). Neither list is edited by the emulator test; it pushes a name in
   from the page console, the same way the other kit screens are tested (dev/emulator/hub-screen.js).
   Layout: css/main.css (hub-shell block) makes #main-content fill the window under the top bar while #hub-host is in it; the thread hides the
   phone bottom bar through the host's data-thread attribute. Nothing here adds a class to the body, so leaving the page needs no clean-up. */
const HUB_PILOT_USERS = [];   // sign-in names (session.u). Empty = off for everyone. Add a name only with the owners' yes.
const HUB_PAGE = 'hub';

const hubSess = () => { try { return typeof session !== 'undefined' && session ? session : null; } catch (e) { return null; } };
/* Roles that may open Hub: INTERNAL office roles only (an allow-list, so a role added later is out until someone adds it here). `owner` also
   covers the QA harness, which is owner-styled with qa:true. creator_content_ops_lead (Daniyal, internal) is in since the owner's yes.
   Left OUT on purpose: denim_partner (external) and any external or creator-outside role. The pilot list below still decides WHO of these roles sees it. */
const HUB_ROLES = ['owner', 'manager', 'store', 'worker', 'viewer', 'packing', 'fulfillment', 'csr_lead', 'designer', 'creator_content_ops_lead'];
function hubRoleOk() {
  const s = hubSess();
  return !!(s && HUB_ROLES.indexOf(s.role) > -1);
}
/* The test login opens Hub through the app's ONE shared look-only check (qaCanLook, js/shared.js), never by a name in the list. Absent function = no. */
function hubQa() { try { return typeof qaCanLook === 'function' && qaCanLook() === true; } catch (e) { return false; } }
function hubEnabled() {
  const s = hubSess();
  return !!(s && s.u && hubRoleOk() && (hubQa() || HUB_PILOT_USERS.indexOf(s.u) > -1));
}
/* The QA login (claude@groovy.op, role 'qa', owner-styled with qa:true) may OPEN hub but never WRITE to it: the screen disables the composer, reactions,
   forward and card actions and says "Read only for this login."; the hub-db rules refuse its writes as well (rules-candidates/hub-db). Pure on purpose. */
function hubReadOnly(s) { return !!(s && (s.qa === true || s.role === 'qa')); }
const hubLookOnly = s => hubReadOnly(s) || hubQa();   // what the page uses: either check is enough to stop writing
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

/* On-screen keyboard (iPhone Safari, Android Chrome): the keyboard covers the bottom of the LAYOUT viewport and the fixed shell keeps its old size, so the
   composer ends up under it. While the composer textarea has focus, the VISUAL viewport (window.visualViewport) is followed: --hub-kb is the strip at the
   bottom that the keyboard hides, --hub-vtop is how far the visual viewport is scrolled down; css/main.css (hub-shell) lifts the shell's bottom edge by
   --hub-kb and keeps its top inside the visible part. On blur, on leaving the page or when there is no visualViewport, nothing is set and the normal
   sizing applies. The visualViewport listeners exist only between focus and blur (or until the page is gone); no listener outlives that. */
let _hubKbVv = null;
function hubKbClear() {
  try { const st = document.documentElement.style; st.removeProperty('--hub-kb'); st.removeProperty('--hub-vtop'); } catch (e) { /* nothing set */ }
}
function hubKbFit() {
  if (!document.getElementById('hub-host')) { hubKbOff(); return; }   // the page was left while the composer had focus
  const vv = window.visualViewport;
  if (!vv) return;
  const kb = Math.max(0, Math.round(window.innerHeight - (vv.offsetTop + vv.height)));
  const st = document.documentElement.style;
  const sc = document.querySelector('#hub-host [data-testid="hub-scroll"]');
  const atEnd = !!sc && sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 8;   // reading the newest message: keep reading it when the area shrinks
  st.setProperty('--hub-kb', kb + 'px');
  st.setProperty('--hub-vtop', Math.max(0, Math.round(vv.offsetTop)) + 'px');
  if (atEnd) sc.scrollTop = sc.scrollHeight;
}
function hubKbOn() {
  const vv = typeof window !== 'undefined' && window.visualViewport;
  if (!vv || _hubKbVv) return;
  _hubKbVv = vv;
  vv.addEventListener('resize', hubKbFit);
  vv.addEventListener('scroll', hubKbFit);
  hubKbFit();
}
function hubKbOff() {
  if (_hubKbVv) { _hubKbVv.removeEventListener('resize', hubKbFit); _hubKbVv.removeEventListener('scroll', hubKbFit); _hubKbVv = null; }
  hubKbClear();
}
const hubIsComposer = (t) => !!(t && t.tagName === 'TEXTAREA' && t.closest && t.closest('#hub-host'));
let _hubKbBound = false;
function hubKbBind() {
  if (_hubKbBound || typeof document === 'undefined') return;
  _hubKbBound = true;
  document.addEventListener('focusin', (e) => { if (hubIsComposer(e.target)) hubKbOn(); });
  document.addEventListener('focusout', (e) => { if (hubIsComposer(e.target)) hubKbOff(); });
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
  hubKbBind();
  hubKbOff();   // a stale value from an earlier visit must never size a fresh page
  hubFit();
  const me = hubSess();
  /* Live groups and messages only where hub-db may be used (the emulator, js/hub-data.js hubdbForPage); everywhere else backend is null and the screen shows its
     sample data, as in phase 0. uploadFile is the one upload door (js/hub-data.js hubdbUploadFile). */
  const backend = me && me.u && typeof hubdbForPage === 'function' ? hubdbForPage(me.u) : null;
  /* Private photos (js/hub-media.js, js/hub-data.js hubdbResolveMedia) and phone alerts (js/hub-push.js, off while its public key is empty): both are handed in, the screen holds no Firebase. */
  const push = !hubLookOnly(me) && typeof hubpushForPage === 'function' && me && me.u ? hubpushForPage(me.u, backend) : null;
  if (push) push.start();
  const alerts = push ? { getState: push.getState, subscribe: push.subscribe, enable: () => { push.enable(); }, disable: () => { push.disable(); }, dismiss: push.dismiss } : null;
  /* Today's orders (js/hub-orders-data.js): the app's main database read through the app's own handle, ONLY where hub-db may be used (the emulator); null = the labelled sample orders. */
  const orders = backend && typeof hubordersForPage === 'function' && me && me.u ? hubordersForPage(me.u, hubLookOnly(me)) : null;
  kitMount(host, 'Hub', { me: me && me.u, role: me && me.role, orders, readOnly: hubLookOnly(me), backend, alerts, resolveMedia: typeof hubdbResolveMedia === 'function' ? hubdbResolveMedia : null, uploadFile: typeof hubdbUploadFile === 'function' ? hubdbUploadFile : null }, () => {
    if (host.isConnected !== false) host.textContent = 'Hub could not load. Open another page and come back.';
  });
}

if (typeof module !== 'undefined' && module.exports) module.exports = { HUB_PILOT_USERS, HUB_PAGE, HUB_ROLES, hubRoleOk, hubReadOnly, hubLookOnly, hubQa, hubEnabled, hubCanSee, hubRenderPage, hubFit, hubKbFit, hubKbOn, hubKbOff };
