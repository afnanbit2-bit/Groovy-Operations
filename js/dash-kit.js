/* dash-kit: the flagged mount of the new-look role Dashboard (ui-kit/src/screens/Dashboard.tsx) in the `dashboard` page.
   OFF for everyone: DASHK_PILOT_USERS is an explicit list of sign-in names and an empty list means nobody; the kit's own switch
   (KIT_PILOT_USERS in js/kit-mount.js, also empty) must be on too. With the flag off, dashKitShow() returns false before it does anything:
   no fetch, no kit load, today's renderDashboard() page is drawn exactly as before.
   With the flag on it asks /.netlify/functions/dash-summary (identity comes from the ID token only; nothing the page sends can widen scope)
   and hands the response to the kit screen as `model`. Any failure (no token, network, non-200, kit does not load, render error) draws the
   old dashboard. This file only READS: every button of the screen is view-only in this phase (dashKitAction does nothing).
   Docs: docs/claude/dashboard-scope.md */

const DASHK_PILOT_USERS = [];   // sign-in names (session.u). Empty = off. Add a name only with the owners' yes.

function dashKitOn() {
  const s = typeof session !== 'undefined' && session ? session : null;
  return !!(s && s.u && DASHK_PILOT_USERS.indexOf(s.u) > -1 && typeof kitEnabled === 'function' && kitEnabled());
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

// View only in phase 2: the screen reports what was pressed, the page does nothing with it yet.
function dashKitAction() { /* not wired */ }

/** Returns true when it took over `m` (the kit path), false when the caller must draw the old page. drawOld() draws it. */
function dashKitShow(m, drawOld) {
  if (!dashKitOn() || typeof kitMount !== 'function') return false;
  m.innerHTML = '<div id="dash-kit-host"></div>';
  const host = m.firstElementChild;
  const stillHere = () => host.isConnected !== false && typeof currentPage !== 'undefined' && currentPage === 'dashboard';
  const old = () => { if (stillHere()) drawOld(); };
  dashKitFetch().then(model => {
    if (!stillHere()) return;
    return kitMount(host, 'Dashboard', { model, onAction: dashKitAction }, old);
  }).catch(e => { console.warn('[dashboard kit] ' + (e && e.message ? e.message : e) + '; showing the old dashboard'); old(); });
  return true;
}

if (typeof module !== 'undefined' && module.exports) module.exports = { DASHK_PILOT_USERS, dashKitOn, dashKitShow, dashKitFetch };
