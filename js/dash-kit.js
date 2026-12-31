/* dash-kit: the flagged mount of the new-look role Dashboard (ui-kit/src/screens/Dashboard.tsx) in the `dashboard` page.
   OFF for everyone: DASHK_PILOT_USERS is an explicit list of sign-in names and an empty list means nobody; the kit's own switch
   (KIT_PILOT_USERS in js/kit-mount.js, also empty) must be on too. With the flag off, dashKitShow() returns false before it does anything:
   no fetch, no kit load, today's renderDashboard() page is drawn exactly as before.
   With the flag on it asks /.netlify/functions/dash-summary (identity comes from the ID token only; nothing the page sends can widen scope)
   and hands the response to the kit screen as `model`. Any failure (no token, network, non-200, kit does not load, render error) draws the
   old dashboard. The look-only test login (qaCanLook) opens it too, with a full read view and no Approve. Every button is view-only (dashKitAction does nothing) EXCEPT the loan Approve: DASHK_LOAN_APPROVE (below, OFF) lets the screen
   show Approve on a loan row that carries `approve`, and dashKitSendApprove() posts to /.netlify/functions/cmd-loan-approve with the signed-in
   person's own ID token. With the constant off, the screen is told nothing about it and every loan row shows the Review button.
   Docs: docs/claude/dashboard-scope.md */

const DASHK_PILOT_USERS = [];   // sign-in names (session.u). Empty = off. Add a name only with the owners' yes.
// The loan Approve button. OFF. Turn on only after: the command PR is merged, the owners set CMD_LOAN_APPROVE=live, and the role assignment records exist
// (until then the command answers "not switched on" or refuses everyone, and the screen says so and shows Review).
const DASHK_LOAN_APPROVE = false;
const DASHK_APPROVE_URL = '/.netlify/functions/cmd-loan-approve';

// The look-only test login: THE shared check (qaCanLook, js/shared.js). It opens this screen with the pilot list empty, as it opens every kit screen
// (kitEnabled lets it in); the function then answers it with a full read view. Never add its name to DASHK_PILOT_USERS.
function dashKitLook() { try { return typeof qaCanLook === 'function' && qaCanLook() === true; } catch (e) { return false; } }

function dashKitOn() {
  const s = typeof session !== 'undefined' && session ? session : null;
  return !!(s && s.u && (DASHK_PILOT_USERS.indexOf(s.u) > -1 || dashKitLook()) && typeof kitEnabled === 'function' && kitEnabled());
}

async function dashKitFetch() {
  const u = typeof auth !== 'undefined' && auth ? auth.currentUser : null;
  if (!u) throw new Error('not signed in');
  const token = await u.getIdToken(false);
  const r = await fetch('/.netlify/functions/dash-summary', { headers: { Authorization: 'Bearer ' + token } });
  if (!r.ok) throw new Error('dash-summary ' + r.status);
  const model = await r.json();
  if (!model || !model.scope) throw new Error('dash-summary: unexpected response');
  return model;
}

// The screen reports what was pressed, the page does nothing with it (Review and the rest are not wired yet).
function dashKitAction() { /* not wired */ }

// Posts the loan.approve request the screen built. The token is the real signed-in person's (an act-as token is refused by the server).
// Returns {status, body}; status is null when no answer came (offline, timeout), so the screen keeps the same request id for the retry.
async function dashKitSendApprove(body) {
  try {
    const u = typeof auth !== 'undefined' && auth ? auth.currentUser : null;
    if (!u) return { status: null, body: null };
    const token = await u.getIdToken(false);
    const r = await fetch(DASHK_APPROVE_URL, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    let b = null;
    try { b = await r.json(); } catch (_) { b = null; }
    return { status: r.status, body: b };
  } catch (_) { return { status: null, body: null }; }
}

// The screen's options: the switch constant decides whether the loan Approve parts are handed over at all.
function dashKitProps(model, refresh) {
  const p = { model, onAction: dashKitAction };
  if (DASHK_LOAN_APPROVE === true && !dashKitLook()) { p.loanApprove = true; p.sendApprove = dashKitSendApprove; p.onRefresh = refresh; }
  return p;
}

/** Returns true when it took over `m` (the kit path), false when the caller must draw the old page. drawOld() draws it. */
function dashKitShow(m, drawOld) {
  if (!dashKitOn() || typeof kitMount !== 'function') return false;
  m.innerHTML = '<div id="dash-kit-host"></div>';
  const host = m.firstElementChild;
  const stillHere = () => host.isConnected !== false && typeof currentPage !== 'undefined' && currentPage === 'dashboard';
  const old = () => { if (stillHere()) drawOld(); };
  // After an approval the screen asks for the list again: a fresh read, drawn into the same host (a failure here keeps what is on screen).
  const refresh = () => { dashKitFetch().then(model => { if (stillHere()) return kitMount(host, 'Dashboard', dashKitProps(model, refresh), old); }).catch(e => console.warn('[dashboard kit] refresh: ' + (e && e.message ? e.message : e))); };
  dashKitFetch().then(model => {
    if (!stillHere()) return;
    return kitMount(host, 'Dashboard', dashKitProps(model, refresh), old);
  }).catch(e => { console.warn('[dashboard kit] ' + (e && e.message ? e.message : e) + '; showing the old dashboard'); old(); });
  return true;
}

if (typeof module !== 'undefined' && module.exports) module.exports = { DASHK_PILOT_USERS, DASHK_LOAN_APPROVE, dashKitLook, dashKitOn, dashKitShow, dashKitFetch, dashKitSendApprove, dashKitProps };
