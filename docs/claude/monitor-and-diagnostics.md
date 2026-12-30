# Monitor And Diagnostics (moved verbatim from CLAUDE.md)

## Monitor page — owner-only oversight dashboard

`js/activity.js` — page id `monitor`, nav item next to Activity Log and
Users (`js/shared.js`: `renderPage` dispatch, desktop `mainItems`, mobile
`groups` map, mobile More-sheet, `BUG_PAGE_NAMES` — same four touchpoints
every owner-only page needs, see "Shared touchpoints"). Rebuilt Sept 2026
per a 10-question spec round with Afnan; the brief version (flat per-person
list, no filters) shipped first and was replaced same week — this is the
real one. Reads the same `activity` collection Activity Log reads, fetched
once per `loadMonitor()` call: `orderBy('ts','desc'), limit(_MONITOR_FETCH_LIMIT)`
(1000) — deliberately a single-field query with no `where()`, so it can
never hit a missing-composite-index error; ALL filtering (date range,
search, person) happens client-side on that fetched set. If a selected
range's start predates the oldest fetched item, the filter bar shows an
honest "may be incomplete" note rather than silently under-counting.

**Two views, one state machine** (`_monitorPerson` null = overview, a
display name = drilldown into that person; `_renderMonitorPage()` picks
based on it — every `window.monitorX()` handler mutates state then calls
this, same full-innerHTML-rerender pattern as the rest of the app):

- **Overview** — stat tiles (actions in range / active accounts / watched
  count), a pinned "⚠ Recent watched activity" panel pulling flagged rows
  out of the noise regardless of whose card they'd otherwise be buried in,
  then every person as a clickable summary card (category chips, watched
  count if any) grouped into three role tiers — Owners / Managers /
  Everyone else (`_monitorRoleTier`, reads `USER_DEFS` from `js/auth.js`,
  loaded before `activity.js` — matches by the activity doc's `a.user`
  display name, not username, since that's the only identity `logActivity`
  writes).
- **Drilldown** — one person's log, still honoring the active date filter,
  grouped into category sections. Logins collapse into a single "N
  sign-ins · last …" row (`window.monitorToggleAuth`) instead of one block
  per login — the exact problem that made the first version unusable
  (Uzaib alone had 99 rows, nearly all logins). Every other entry starts
  collapsed to one line, click (`window.monitorToggleEntry`, tracked by
  Firestore doc `_id`) expands it to show the detail + timestamp.

**Date filter:** `_monitorFilter={preset,from,to}` — Today / This Week /
This Month / All Time / Custom. Custom uses two native `<input type=date>`
(no calendar-picker library — consistent with this app's zero-new-deps
policy) applied via `window.monitorApplyCustom()`.

**Search:** debounced 180ms + refocus-after-rerender
(`window.monitorSearchInput`) — the exact pattern already used by
`fabInvSetSearch` etc. in `js/fabric.js`; copy that pattern for any future
search input in this codebase, not a fresh one. Searches person names in
overview, action/detail text in drilldown.

**Categories** (`_MONITOR_CATEGORIES`, ordered — order matters, first
match wins): Sign-in, Delete, Approve/Money, Edit, Create, Process
(fallback). Each has a color + emoji icon used for the chips on overview
cards and the section headers in drilldown, so the page scans visually
without reading every line. The exact regexes were validated against every
real `logActivity()` action string in the codebase with a throwaway node
script before shipping (not guessed) — "Approve/Money" is checked BEFORE
"Edit" specifically so `Edit request approved`/`rejected` land with the
other approvals, not misfiled as a plain edit. If a new `logActivity()`
call is added anywhere with a genuinely new verb, sanity-check which
bucket it falls into (`_monitorCategorize`) rather than assuming.

**Red-marker flagging:** `_MONITOR_WATCH_ACTIONS` is the exact set of
`logActivity()` action strings tied to Mustafa's Sept 2026 grants — fabric
delete/edit/correct, loan create/pause/resume, payslip override/mark-paid.
A row/card gets flagged only when `a.user===_MONITOR_WATCH_USER` ('Mustafa')
AND the action is in that set — deliberately not "every owner-level action
by anyone." If another grant like this happens later, add its action
string(s) here and widen `_MONITOR_WATCH_USER` to an array if watching more
than one person (it's currently a single string, several places assume
that).

**Dashboard widget:** `renderMonitorDashboardWidget()` — a compact card
(today's watched count + active-account count, click-through to Monitor),
injected into the owner's home Dashboard. Follows the exact existing
`renderHRMDashboardWidget` pattern: a synchronous placeholder returned by
`renderDashboard()` in `js/embellishments.js` (guarded with
`typeof===...==='function'`, since embellishments.js loads before
activity.js — same reason the HRM one is guarded too), populated
asynchronously by `_monitorPopulateDashboard()`, hooked into the
`id==='dashboard'` dispatch in `js/shared.js` via `setTimeout(...,0)`
alongside `_hrmPopulateDashboard` / `_fulfillDashboardInject`. There are
four such widgets now — HRM, Monitor, Marketing and Master
Accounts (Pattern Hub's went on 26 Dec 2026; the dispatch line also carries
`_fulfillDashboardInject`). Adding a fifth means a fifth `typeof` guard in
`renderDashboard()` and its own `setTimeout` in that same dispatch line —
do not skip either half, or the placeholder renders and never populates
(or worse, never renders and the populate function's `getElementById`
silently no-ops).

**Fetch timeout (Sept 2026):** both `loadMonitor()` and
`_monitorPopulateDashboard()` race their `getDocs()` call against
`_monitorWithTimeout(promise, 12000)` — 12s, then a real error state (a
Retry button on the full page; a "Taking too long — Retry" link on the
dashboard widget) instead of an indefinite "Loading…". Added after Afnan
reported Monitor stuck on "Loading…" with a stuck "Saving…" overlay
elsewhere on the same dashboard at the same time.

Investigated and ruled out before writing this fix — recorded so a future
session doesn't re-walk the same dead ends: `sw.js`'s `BYPASS_HOSTS` is
correct (the generic `googleapis.com` entry's `endsWith('.' + host)` check
already covers every Google API subdomain — `firestore.`, `identitytoolkit.`,
`securetoken.`, not just `firestore.googleapis.com` itself — so the SW was
not intercepting Firestore traffic); the `__bootApp()` write/read wrapper
around `setDoc`/`getDocs`/etc. (`js/shared.js`, "Auto-wire the global
loaders") correctly calls `stop()` on both the success and failure branch
of every wrapped call. **Neither of those had a bug.** The most likely
real cause is `persistentMultipleTabManager`'s IndexedDB lock getting
stuck if a previous tab/window of the app didn't close cleanly — a known
failure mode of Firestore's persistent local cache, not something we can
fix on the client side beyond "close other tabs and reload," which is now
literally what the timeout message tells the user to try.

**Deliberately not touched:** the shared `showLoader`/`_gvWriteStart`/
`_gvWriteStop` write-buffer system (the "Saving…" overlay) that raised the
second symptom. It already has its own 25s failsafe
(`_gvBufTimer` in `showLoader`, `js/shared.js`), so a single stuck promise
should self-clear on its own — a still-stuck state past that would need
something re-triggering `showLoader` repeatedly (a retry loop), which
wasn't reproducible from code alone. This is pre-existing, heavily-shared
infrastructure that every save operation in the app depends on; patching
it from a hypothesis risks breaking real saves everywhere. If it recurs,
get the browser console output from the moment it happens before touching
this code.

**New-look Monitor (Dec 2026, behind the per-user flag, off for everyone).**
`loadMonitor()` still does the fetch, the timeout and the error + Retry. With `kitEnabled()` it then
mounts the kit screen (`ui-kit/src/screens/Monitor.tsx`) into `#monitor-kit-host`, handing it
`_monitorKitModel()` (the same fetched rows, each with category / watched flag / role tier decided by this file's
own `_monitorCategorize` / `_monitorIsWatched` / `_monitorRoleTier`). Range, grouping and counts are
`ui-kit/src/logic/monitor.js` (plain JS, node-tested). Read-only: no new write path. Flag off, or the kit
fails: `_renderMonitorPage()` draws today's page, unchanged, and the `window.monitor*` handlers stay for it.
`tests/kit-monitor.test.js` pins that the kit's numbers equal the old page's (every preset, overview and every
drilldown); `dev/emulator/monitor-screen.js` is the browser test.

## Diagnostics — never a blank screen (Sept 2026)

**Written after a real incident.** Profiles shipped with
`await profileBootstrap()` on the critical path in `startApp`, before
`buildNav()` and `showPage()`. A Firestore `getDoc` that never **settles** —
not one that rejects; a rejection was handled and rendered fine — parked
`startApp` forever, so neither ever ran. The topbar painted and everything
below it stayed white. It reached production and blocked the business.

Two rules came out of it, and both are enforced by tests now:

1. **Nothing on the path to the first render may wait on the network.**
   `tests/smoke-startapp.js` runs the real `startApp` in a browser with
   reads that resolve, reads that are denied, and reads that never settle,
   and requires the app to render in all three. Put an `await` back in front
   of `buildNav()` and the third case fails.
2. **A person looking at a broken app must be told what broke.** On a phone
   there is no console without a cable and a laptop, so a white page is
   unfixable by the person in front of it.

`js/diagnostics.js` is that second rule:

- **Errors are captured from the very first byte.** A tiny inline snippet in
  `index.html`'s `<head>` seeds `window.__gvErrors` *before any script tag*,
  so a script that fails to **load** is recorded too — including
  `diagnostics.js` itself. It listens in the capture phase, because a failed
  `<script>`/`<img>` fires on the element and never reaches `window`.
- **A watchdog** checks at 12s and 30s: if `#scr-app` is visible but
  `#main-content` is still empty (and no `.board-canvas-wrap` has taken the
  viewport), it shows a panel naming what happened, with the recorded
  errors, build id, service-worker state and online status.
- **"Clear the app cache and reload"** deletes every Cache Storage entry and
  unregisters the service worker. A phone stuck on a bad cached build cannot
  be fixed by reloading — the worker keeps serving the old precache — and
  this is the only self-service escape. It deliberately does **not** touch
  Firestore's IndexedDB, so queued offline writes survive.
- **"Copy details"** puts the whole report on the clipboard to paste into a
  session, with a `document.execCommand` fallback where the async clipboard
  is refused.
- The panel is **plain HTML with inline styles** and its details are written
  in with `textContent` — it has to work when `css/main.css` is itself the
  thing that failed, and an error message can contain anything.
- `window.__gvDiagnostics()` opens it on demand; `window.__gvResetApp()` is
  the reset on its own.

**If a blank screen is ever reported again, ask for the panel's "Copy
details" output first.** That is what it is for — it beats reproducing the
failure somewhere else, which is what this incident cost.
