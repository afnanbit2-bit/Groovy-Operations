# Ui Profiles Theme (moved verbatim from CLAUDE.md)

## Profiles (Sept 2026)

Afnan asked for "a general Profile for each login where people can add their
picture, change name, add document info such as CNIC number, emergency
number, full address, as everyone I want to assign Groovy Ops to should have
this basic respect for data entry."

**The second half was raised as a problem and dropped by agreement.**
`user_profiles` is readable by every signed-in user, so a CNIC, a home
address or a next-of-kin number put there would be readable by every worker
with an account — a directory, not a record. Identity documents belong in
the HRM `employees` records, behind the owner/manager gates that already
exist. **Do not add those fields here later without moving the collection
behind a per-person read rule first.** The edit form says so on screen, in
the box, because a free-form "About" field is exactly where someone will
type their CNIC if nothing tells them not to.

What a profile holds: `photoUrl`, `displayName`, `jobTitle`, `department`,
`about` — plus `uid`, `username`, `updatedAt`.

- **Keyed by Firebase uid, never by username.** A username is a display-layer
  thing in `USER_DEFS`; the uid is the only stable identity, and it is what
  the rule checks. `firestore.rules`: read `if signedIn()`, create/update
  only when **the document id IS the caller's uid AND the payload's `uid`
  agrees with it** (so nobody can write a profile for someone else, or claim
  another uid inside their own), delete `if isOwner()` for moderation —
  the fabricin/loans pattern.
- **A stored photo URL is never trusted.** `_profPhotoUrl` accepts only an
  `https://res.cloudinary.com/…` URL and nothing else, because that string
  goes into an `<img src>`. Note the host test is anchored — a lookalike
  like `res.cloudinary.com.evil.test` is refused. Avatars request a sized
  `c_fill,g_face` derivative (`_profAvatarUrl`), the same trick
  `_boardsDisplayUrl` uses; the stored URL is never rewritten.
- **User text is hydrated with `textContent`** (`_profileHydrate`) after the
  structure renders — same stored-XSS boundary as Notes' blocks, board cards
  and board comments. A display name and an "about" line are written by one
  person and read by every other one.
- **`loadProfiles()` cannot reject**, per the rule under "Loading must never
  hang" — `renderPage` dispatches it with no `.catch`. A denied read renders
  an honest error card with Retry that names `firestore.rules`.
- **The directory lists every `USER_DEFS` account**, not only those who made
  a profile. A directory that lists only the keen is not a directory.
- **Reached from a topbar avatar**, not a nav item — it is for everyone
  regardless of role, and the topbar is the one surface every role sees.
  **That is exactly what a role-scoped redirect broke.** `showPage`
  (`js/shared.js`) scopes the `fulfillment` account to one page by
  REWRITING every id, so `showPage('profile')` silently became
  `showPage('fulfillment')`: the page did not change, nothing was logged,
  no request was made, and there was no way for the person in front of it
  to tell "blocked" from "broken". `_CHROME_PAGES` now exempts the pages
  reached from the app CHROME rather than the sidebar — `profile` and
  `bug-tracker` (the notification panel's "View →"). **Anything new that
  is reachable from the chrome belongs in that list**, and
  `tests/invariants.test.js` checks both halves: the exempt pages get
  through, everything else is still scoped away, and every page named in
  `_CHROME_PAGES` is actually dispatchable by `renderPage` (or the
  exemption just swaps one silent no-op for another).
  `_profilePaintAvatar` repaints it; `profileBootstrap()` is called from
  `startApp` (js/auth.js) and **never awaited** — see "Diagnostics" for the
  white screen that cost.

### Admin profile editing (Sept 2026)

Afnan asked for himself, Ammar and Mustafa to edit other people's profiles
and set their passwords, with **Mustafa explicitly unable to touch his or
Ammar's**. `_PROFILE_ADMINS` / `_PROFILE_PROTECTED` in `js/profile.js`, and
by USERNAME — Arfat holds Mustafa's `manager` role and gets none of it,
same as every other Sept 2026 grant.

- **Three layers have to agree, and only two of them are boundaries.**
  `js/profile.js` decides what the UI offers (not a boundary);
  `firestore.rules` decides whether the profile write lands; and
  `netlify/functions/admin-reset-password.js` decides whether the password
  actually changes, on the caller's own verified ID token. Change one,
  change all three — `tests/invariants.test.js` now fails if they disagree.
- **The uid problem, and the seed that solves it.** Profiles are keyed by
  Firebase uid and nothing client-side maps a username to one. So
  `profileBootstrap()` now **seeds `user_profiles/{uid}` with
  `{uid, username}`** the first time someone signs in with no profile doc —
  written by that person, under the unchanged self-create rule. That seed is
  the only thing that makes "edit someone's profile" possible at all. It
  fires **only on a snapshot that really came back and really doesn't
  exist**: a read that timed out or was denied must never trigger it, or a
  bare row lands on top of a real profile. Someone who has not signed in
  since this shipped has no row, and the directory says "Not signed in yet"
  rather than offering a button that cannot work — their *password* can
  still be reset, since that path goes by email.
- **`create` in `firestore.rules` stays self-only.** An admin cannot mint a
  profile for someone else; allowing it would only add a way to write a doc
  at a guessed id. `update` carries the admin clause, and an admin update
  **may not change `username`** (`request.resource.data.username ==
  resource.data.get('username','')`) so a profile can't be relabelled as
  somebody else's. **This changed `firestore.rules` — it needs a republish.**
- **The login ID is shown read-only.** Changing it means a Firebase Auth
  account plus a `USER_DEFS` entry — a code change and a Console change, not
  something a form can fake. The edit card says so rather than offering a
  field that silently does nothing.
- **"Sync accounts" is the way out of the chicken-and-egg.** A profile row
  is keyed by Firebase uid, so an admin cannot edit anyone who has not
  signed in since profiles shipped — there is no row to write to.
  `netlify/functions/admin-seed-profiles.js` (owners + Mustafa, verified
  server-side on the caller's own ID token, same gate as the password
  reset) resolves each `USER_DEFS` email to a uid with the Admin SDK and
  writes `{uid, username}` **with `{merge:true}` always** — it seeds, it
  never resets, and an existing profile is untouched. It reports per
  account: created / already had one / **no Firebase Auth account** (that
  person is in `USER_DEFS` but cannot sign in at all — worth knowing) /
  failed. Reached from the Team card on the Profile page, admins only.
  `tests/invariants.test.js` checks its gate and that every write merges.
- **The profile picture is a BUTTON.** Afnan reported "nothing happens when
  I click the profile picture to edit" — and nothing did: in view mode it
  was a plain `<img>` with no handler, so the most obvious control on the
  page was inert. It now opens the editor **and** goes straight to the file
  chooser in the same gesture (the rerender is synchronous on purpose — a
  browser refuses a file dialog outside a user gesture, so it cannot be
  deferred). Directory avatars are clickable too, for the same reason.
  `window.profileStartEdit` / `profileEditUser` / `profileChangePhoto` all
  route through `_profileGuard`, because a throw inside an inline `onclick`
  goes to `window.onerror` and the button just looks dead.
  **Verified in a real browser, not only the harness**: the Edit button and
  the photo button were both hit-tested with `elementFromPoint` and clicked
  as Umair's account — both reach their handler with no errors. The report
  that "Edit profile" itself does nothing could not be reproduced anywhere;
  the screenshot showed the "Refresh now" update banner still on screen, so
  the most likely explanation is an old cached build.
- **`_profileRerender` can never fail silently.** A throw inside
  `renderProfilePage` used to leave the page exactly as it was, so a button
  appeared to do nothing at all — no error, no clue, nothing the person in
  front of it could report. It now catches, logs, and renders the message
  on screen (built with `createElement` + `textContent`, since an error can
  contain anything) with a Reload button. Same principle as the diagnostics
  panel. **Any page whose repaint goes through one function should do
  this** — it is five lines and it converts the least reportable class of
  bug into a readable one.
- **A directory tile is a COLUMN, and the name never shares a row with a
  button.** The first cut put identity and actions in one flex row inside a
  `minmax(220px,1fr)` tile; the actions are `flex-shrink:0` and the name is
  `flex:1;min-width:0`, so the name collapsed to **zero width** on every row
  that had buttons — only the signed-in person's own row, which has none,
  read correctly. Every row showed an initial and "Not signed in yet" and
  nothing else. Measured: 0px before, 177px after, same window. Each tile
  now stacks identity → role line → actions, carries `@username` **in the
  markup** (not only in the hydrated name) so a row is identifiable even if
  hydration never runs, and marks your own row. `tests/smoke-layout.js`
  fails if it regresses. **Anything added to a tile goes BELOW the identity
  block, not beside it.**
- **Name colours** (`p.nameColor`) are a validated `#RRGGBB` on the profile,
  rendered on the directory, the profile card and the topbar, and exposed as
  `window.profileNameColor(username)` for the activity log / board presence /
  comments to pick up later. Validation **reuses `_boardsValidHex` /
  `_boardsInkOn`** from `js/boards.js` (loaded immediately before
  `profile.js`; classic scripts share one lexical scope) rather than
  carrying a second copy of the same rule — guarded with `typeof` so that if
  boards.js ever fails to parse the colour is **dropped**, never passed
  through unvalidated into a `style` attribute. Fail closed.

**A chosen display name has one knock-on, and it is handled.** `session.name`
is what `logActivity`, board presence and board comments all write, so a
rename follows the person everywhere — including into the `activity`
collection, where **Monitor tiers people by matching `a.user` against
`USER_DEFS` names**. A renamed owner would have silently dropped into
"Everyone else". So `logActivity` (`js/shared.js`, a **cross-track file** —
this was a one-field additive change) now also writes `u: session.u`, and
`_monitorRoleTier(name, username)` prefers the username when the row carries
one, falling back to name-matching for every row written before this.

## Type scale — "Comfortable" (Sept 2026)

Afnan, after the Pattern Hub screenshot: *"the texts are too small dont you
think you have to focus to read."* Counted before touching anything —
`grep -ohE 'font-size:[0-9.]+px' css/main.css js/*.js` — and the base body
size (14px) turned out to be almost never used: **11px and 12px alone were
1,258 of the app's font-size declarations**, with 323 more at 10px or
below. A specimen page (three scales, the app's own font stack, the real
measurement-grid and dashboard markup, switchable live) was published for
Afnan to judge at real size before anything shipped; he picked
**Comfortable**.

**The rule, applied mechanically everywhere:** `f(x) = x<11 ? 11 : x+1`.
Every size below 11px floors at 11 (the two smallest steps merge — nothing
below 11 was worth keeping, so this is a simplification, not a loss);
every other size moves up exactly one pixel. `12px→13px`, `14px→15px`,
`18px→19px`, `24px→25px`, and so on including every half-step
(`12.5px→13.5px`). Applied by script across **css/main.css and every
`js/*.js`**, matching only a literal `font-size:<number>px` — **2,431
sites in one deterministic sweep**, verified both by `node --check` on
every file and by re-running the entire test suite (still 2,485/2,485 —
these are pure numeric bumps, not structural changes) plus
`tests/smoke-layout.js` across all fragments, all three widths, both
themes (114/114 — the check that would have caught a bigger size clipping
a tight badge or table header).

- **This is a literal value sweep, not a token layer.** The plan floated
  to Afnan before building was nine CSS custom properties
  (`--t-micro`…`--t-num`) with every site swapped to reference them — the
  dark-mode shape. That was **not** what shipped: classifying ~2,400
  untyped inline `style="…"` sites into the correct semantic step
  reliably, in one pass, with no way to verify a wrong classification
  automatically, was the riskier and less honest option. A deterministic
  numeric function needs no per-site judgment call and is trivially
  reversible (subtract the same function). **If a token layer is wanted
  later, this sweep is the version to build it FROM** — the sizes are
  already right, only the indirection is missing.
- **What the sweep did NOT touch, and why, each confirmed from the code
  first:**
  - **`clamp(...)` sizes** — the Mood Boards Presentation-mode slide text
    (`.bp-kicker`/`.bp-title`/`.bp-sub`/`.bp-body`/`.bp-cap`/`.bp-list`/
    `.bp-table` in `css/main.css`) is already responsive and already large
    (up to 76px); the regex requires a literal `<number>px` immediately
    after the colon, so a `clamp(11px,1.4vw,14px)` value never matched —
    confirmed by grepping for `clamp(` separately before running the
    sweep, not by trusting the regex.
  - **`pt` sizes** — the two `win.document.write` print windows
    (`js/boards.js`'s Word-export slide CSS, `js/fabric.js`'s gate-pass/
    label print CSS) size physical output in points on a fixed physical
    tag or page, not screen chrome; the regex matches `px` only, so these
    were never candidates. Same standing exclusion as the dark-mode sweep,
    for the same reason: these documents never load `css/main.css` and
    aren't screen reading at all.
  - **Computed avatar-initial sizes** — `js/activity.js`'s and
    `js/boards.js`'s `font-size:${Math.round(size*0.38)}px` scale with
    their own tile size already (a ratio, not a fixed value), so the
    regex — which requires a literal digit right after the colon — never
    matched the `${…}` in between. Confirmed deliberately, not accidental:
    these already read correctly at every tile size, and bumping the ratio
    would just change the ratio, not fix anything.
  - **`js/print-engine.js`'s PDF-drawing sizes** (`PRINT_SIZES`, the
    `_render*` component functions) are jsPDF point values with no `px`
    unit at all — never candidates. Its two `win.document.write` preview/
    error tabs (`_previewLoading`, `_previewError`) **are** real on-screen
    HTML pages with no `css/main.css` (self-styled, like
    `js/diagnostics.js`), so — unlike the dark-mode sweep, which excludes
    this whole file — their **4** literal px sizes were bumped like any
    other screen text; nothing about them depends on CSS custom
    properties, only on being readable.
  - **`js/diagnostics.js`** was swept too (4 sites) — excluded from the
    dark-mode CSS-token sweep because it must render when
    `css/main.css` itself is what failed and can't depend on a custom
    property, but a plain literal pixel number has no such dependency, and
    the panel it draws is exactly the kind of "someone is squinting at
    this on a phone" screen this whole change is for.
- **`CACHE_VERSION` bumped once for the whole sweep** (not once per file)
  — 20 `/js/*.js` files plus `css/main.css` all changed in the same
  commit, so one version bump past whatever `origin/main` held covers all
  of them; every touched file's `?v=` query string in `index.html` was
  bumped alongside it to the same tag, though (per "How the fetch handler
  routes" above) the service worker itself only cares about
  `CACHE_VERSION` — the `?v=` bump is belt-and-braces for plain HTTP
  caching outside the SW, not load-bearing for the offline cache.
- **Not verified from here, same as dark mode:** nobody has looked at the
  new sizes on a real phone or in a real browser — the sandbox still
  cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"]. The specimen artifact was published specifically so
  Afnan could judge the actual sizes before this shipped, rather than
  trusting a description of pixel counts; the app itself still needs a
  human pass.

## Dark mode (Sept 2026)

Asked for on the Profile page; applies to the whole app. `Profile →
Appearance` offers **Light / Dark / System**, persisted per device in
`localStorage['groovy-theme']` — never on the profile document, since a
theme is about the screen you are looking at, not who you are.

- **`index.html`'s `<head>` stamps `data-theme` on `<html>` BEFORE the
  stylesheet link**, so there is no flash of the wrong theme. Tiny, inline
  and dependency-free, the same shape as the diagnostics error seed.
  `js/profile.js` owns the toggle and keeps following the OS while the
  preference is `system`.
- **It is a TOKEN swap, and deliberately NOT a `filter: invert()` trick.**
  A non-`none` `filter` on `html`/`body` makes that element the containing
  block for every `position:fixed` descendant — it would break the board
  canvas takeover, `#bug-report-fab`, the toasts and every modal in the app.
  Verified reasoning, not a preference; `tests/invariants.test.js` asserts
  no such filter exists.
- **`--dark` and `--red` invert.** They are the app's "strong contrast
  chip", so in dark mode they become light and `--on-dark` becomes dark —
  every rule using the pair keeps working untouched. New tokens:
  `--surface-2` (inputs / striped rows), `--on-dark`, `--hover`, `--line`.
- **The sweep was property-qualified, never bare-hex.** `css/main.css` and
  ~434 inline `style="…"` attributes across `js/*.js` had
  `background:#fff` → `var(--surface)`, `color:#111` → `var(--text)` etc.
  A bare-hex sweep would have turned a white foreground on a hard `#dc2626`
  button into dark-on-red, so **`color:#fff` is only converted when nothing
  in the same style string paints a fixed background** (a literal, a
  `${…}`, a gradient). Reuse that guard if you sweep more.
- **`js/diagnostics.js` and `js/print-engine.js` are deliberately
  excluded** and must stay that way. Diagnostics has to render when
  `css/main.css` is itself what failed, so it cannot depend on a custom
  property; print-engine draws into a PDF, where there is no CSS at all.
  Both are asserted in `tests/invariants.test.js`.
- **The wordmark is inverted with a CSS `filter` on the `<img>`** — it is
  black artwork on transparency and would vanish on a dark bar. Safe there:
  an `<img>` has no fixed descendants.
- **What is verified and what is not.** A headless-Chromium probe confirmed
  every token resolves and the computed colours flip correctly in both
  themes (body, topbar, cards, buttons, the red QC button keeping white
  text). **Nobody has LOOKED at the app in dark mode** — ~~the sandbox still
  cannot sign in (gstatic is blocked)~~ *(SUPERSEDED 29 Sept 2026: gstatic answers, and a
  headless QA session has signed in and rendered the Board page — but it made no screenshots
  and did not walk the other pages; see "Sandbox limits")*, so page-by-page visual confirmation
  needs the human. Expect leftover light patches in the corners the
  property-qualified sweep could not reach (gradients, `el.style.x='#fff'`
  assignments, chart and badge colours); they are a follow-up pass, best
  done one file at a time so each can be eyeballed.

### Dark mode — the embellishments track (Sept 2026)

`js/embellishments.js` was left out of the original property-qualified sweep
because it is **Ammar's file** per the domain map. Afnan asked for it to be
done anyway; tell Ammar it changed. Three distinct failure shapes were in
there, and only the first is the one the earlier sweep looked for:

- **A fixed light background behind a foreground that follows the theme.**
  Every SLA panel did this (`{ok:'#EFEFEF',near:'#f0f0f0',over:'#fee2e2',
  critical:'#fecaca'}` behind `var(--green)`/`var(--amber)`/`var(--muted)`),
  as did the PP-attempt rows, the recipe hover rows and the placement
  panels. In dark mode these render **light-on-light** — measured at 1.03:1.
  Fixed by tokenising the BACKGROUND, so both halves move together.
- **A fixed dark foreground on a background that follows the theme.** The
  priority chip built its own background by appending an alpha suffix to a
  near-black literal (`'#111111'+'22'`) and used the same literal raw as the
  text, so it was black-on-black. `PRIORITY_COLORS` holds tokens now and
  **`_embPriorityChipStyle()` is the single definition** the four call sites
  share. The Observer Tower's per-stage `border-bottom:2px solid #111111`
  and the dashboard's `color:'#111'` stat numbers were the same shape.
- **White text on `var(--dark)`.** The worker card's "CURRENT STEP" hero
  paints on `var(--dark)` — which **inverts**, so in dark mode it is a
  *light* panel — while its three inner lines hardcoded
  `rgba(255,255,255,.5/.85/.8)`. They use `var(--on-dark)` with an `opacity`
  now. **Anything painted on `--dark` must take its ink from `--on-dark`;
  a literal white is only correct where the background is also literal.**

**Chips whose background AND text are both literal were still converted**,
though they are readable in both themes — a white `#f0f0f0` chip on a dark
page is what Afnan reported as "not in the right color tone". That is the
one place this sweep went further than the first one.

**Deliberately untouched:** `#dc2626` and friends sitting straight on a
token surface (readable in both, ~3.2:1) and the Pantone hex data in
`COLOR_IMPORT_PANTONE_HEX` / `hexApprox` fallbacks — those are **ink
colours, i.e. content**, not chrome. And, critically, **the two
`win.document.write` print windows** (`renderBlankPlacementSheet`,
`generateJobSheetPDF`'s job card): those documents never load
`css/main.css`, so a `var()` in them resolves to nothing at all. The sweep
script hard-excluded their line ranges. Same rule as `js/print-engine.js`
and `js/diagnostics.js`.

**The notification bell was missed by both sweeps (fixed 17 Sept 2026).**
`_ensureNotifBell` painted `#notif-panel` with a literal `#fff`, and
`_hrmNotifCardHTML` gave normal/low cards `#fff`/`#fafafa` backgrounds and a
`#1A1A2E` title, while the message text used `var(--text)` — light text on
a white card in dark mode, reported from Daniyal's screen. All tokens now;
`smoke-layout` has an `hrm — notification cards` fragment, verified to fail
in dark on the old code. (The advance/loan notices he saw were genuinely
his: `js/hrm.js` seeds an employee `daniyal`, and this was his first
sign-in, so nothing had dismissed them.)

`tests/smoke-layout.js` gained the fragment that proves it — the real
`printWorkerCardHTML`, `renderPPAttemptsCard` and `renderTowerSwimlane`
output at ok/near/over/critical. **Verified both ways:** reverting the
`slaColors` map alone fails it at 1.03:1 and 1.4:1, naming the exact text.

**It also found a gap in the probe itself.** `display:none` on an ANCESTOR
does not appear in a descendant's own computed style — the child keeps
whatever `display` it specified — so every collapsible form in this app
(the delay-reason textarea, the QC defect rows) reported as zero-size
invisible text. `hiddenEl()` walks up to `#main-content` instead, and all
four checks use it.

### Dark mode — the app-wide sweep (Sept 2026)

Afnan, with a screenshot of Inventory Intel: *"look at the color of dark
mode, i cant read the table."* He was right, and the cause was one rule.
The round that followed swept the whole app for the same shapes. **Every
claim below was MEASURED in headless Chromium in both themes, never read
off the source**, and each fix was verified by reverting it.

**The reported bug: `.cut-table th` — measured 1.1:1.**
`background:var(--dark);color:rgba(255,255,255,.6)`. `--dark` is the app's
"strong contrast chip" and **inverts**, so in dark mode that is near-white
ink on a near-white bar. It had been invisible since dark mode shipped, on
**every `.cut-table` in the app** — Inventory Intel just happens to be the
page that puts the most numbers on screen. The rule that "anything painted
on `--dark` must take its ink from `--on-dark`" was already written down
for the embellishments sweep; this rule predated it and was never revisited.
An alpha becomes an `opacity` so the muted label look survives both themes.

**The four shapes, and only the first is the one earlier sweeps looked for:**

1. **White-alpha ink on a `--dark` panel** (1.03–1.10:1). The *value* beside
   it already used `--on-dark` and read perfectly, which is exactly why
   nobody noticed the *label* had gone. 13 sites in `gatepass.js` and
   `fabric.js`, plus `.cut-table th`, the board heading placeholder, and the
   Users-page avatar initial.
2. **A fixed light panel with token ink** (1.04–1.14:1). `#fffbeb`,
   `#fef2f2`, `#f0fdf4`, `#f7f7f8` … carrying an inherited `var(--text)`.
   The accent `*-soft` tokens already invert and their LIGHT values are
   these very colours, so mapping the background is a no-op in light mode
   and fixes both halves in dark.
3. **A fixed dark ink on a token surface** (1.02–1.74:1). `#111`, `#1A1A2E`
   (the brand navy), `#333`, `#374151`, `#1e3a8a`. The worst was the SKU
   table's own on-hand total.
4. **Bright patches that are readable but wrong in tone** — self-consistent
   literal chip pairs (`#f0f0f0`/`#111`, `#dcfce7`/`#166534`, `#e0e7ff`/
   `#3730a3`) glaring off a dark page. Converted, for the same reason the
   embellishments sweep converted its chips.

Also swept: seven `border-bottom:1px solid #f5f5f5` hairlines in
`css/main.css` (a bright line straight across a dark card — the leftover the
Store log's pager had), `.cash-action-bar`'s fixed white bar, the board
drop-zone, the white skeleton shimmers, and `fabric.js`'s busy overlay,
which flashed a white scrim over the whole app.

**Two of the sweep's own replacements were wrong, and the measurement is
what caught them — not review:**

- **`#ccc`/`#ddd` ink → `var(--border)` is too faint** (1.33:1). Those sites
  are remove-**×** buttons and empty-state glyphs: faint on purpose, but
  they still have to be seen. `--muted` is the token that means "faint but
  legible". **`--border` is a line colour; it is never ink.**
- **A `.btn-sm` background → `var(--soft)` broke it in LIGHT mode** (1.15:1).
  The class already sets `color:var(--on-dark)`, which only reads on a solid
  chip. A grey button wants `--muted`, not a pale surface. **Before changing
  any element's background, check what its CLASS sets for `color`.**

**What the sweep deliberately did NOT touch**, all confirmed by reading the
call site rather than assumed:

- `win.document.write` print windows (`embellishments.js` ~3849) — those
  documents never load `css/main.css`, so a `var()` resolves to nothing.
  Same standing rule as `js/print-engine.js` and `js/diagnostics.js`.
- `.hrm-greeting` and the bug-report modal header — fixed dark **gradients**
  with white ink, self-consistent in both themes.
- Solid saturated buttons (`#dc2626`/`#fff`, `#1A1A2E`/`white`) — readable
  on a dark page and semantic.
- `rgba(0,0,0,.5)` modal backdrops and shadows, and the Pantone hex data,
  which is **content** (ink colours), not chrome.

**The probe technique, worth reusing.** Extracting every `style="…"` string
in `js/*.js` and measuring each one in isolation is tempting and produces a
**flood of false positives**: a child whose ink is `var(--on-dark)` gets
rendered without the `background:var(--dark)` parent that justifies it, and
a `.btn-primary` loses the `color` its class supplies. **The filter that
makes it usable: keep only what fails in DARK and passes in LIGHT.** A
self-contained style broken in both themes is almost always a missing
parent, not a bug. That cut 53 raw hits to 9 real ones, and the final sweep
reports **0 dark-only failures** across 860 style strings.

`tests/smoke-layout.js` gained two fragments. **`inventory intel — SKU
table` needs one non-obvious row to be worth anything:** a variant with
**no `onHand` at all**. `totColor`'s three branches are `allInStock ? … :
anySoldOut ? … : '#111'`, and for numeric stock those first two are exact
complements — the third is unreachable. Only a variant Shopify has not
reported inventory for (both `>0` and `<=0` false) reaches it. The first cut
of the fragment used ordinary rows, **passed with the bug restored, and
proved nothing.** `gate pass — dark summary panels` covers shape 1. Both
verified by reverting: 3 dark checks fail each time, naming the elements.

## The new menu (kit screen `Shell`, off for everyone)
- `js/app-shell.js` (host), `ui-kit/src/logic/shell.js` (grouping, search, phone bar), `ui-kit/src/screens/shell/Shell.tsx` (view). Flag key `Shell`; startApp calls `shellStart()` right after `buildNav()`.
- **`buildNav()` stays the only place that decides who sees what.** The host hands `#sidebar`'s and `#mob-nav`'s HTML to the kit; every new entry presses the old element (`#nav-<id>`, `#mobnav-<id>`), which is hidden by `body.kshell`, never removed. Adding a page: add it to buildNav as before, then give its id a group in `GROUPS` (`tests/kit-shell.test.js` fails until you do; the app would still show it, under Work).
- A new detail page that should show a path ("PO Registry > PO Detail") goes in `PARENTS` in the same file.
- The top bar is 52px like the old one, because pages stick things at 52px. `--sidebar` on `body.kshell` follows the menu's width.
- A new full-screen mode must be added to the `body:is(.si-fullscreen,...) #kit-shell` rules at the end of css/main.css.
- "Switch to today's menu" is kept per device (`grvy_shell_today`); narrow or wide too (`grvy_shell_rail`).
- The look-only test login passes `kitEnabled()` for every kit screen, so it sees the new menu as soon as this is live.
