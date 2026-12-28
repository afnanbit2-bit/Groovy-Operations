# Testing And Ci (moved verbatim from CLAUDE.md)

## Tests and CI (Sept 2026)

```bash
node tests/run.js            # everything
node tests/run.js boards     # one suite
```

`tests/` holds plain-node suites — no dependencies, same zero-new-deps
policy as the app — and `.github/workflows/tests.yml` runs them on every
push and pull request, for both tracks. 261 assertions at the time of
writing. `tests/README.md` explains how to add one.

**Read this before trusting a green run.** Most of these tests prove the LOGIC
still holds: validators, sanitisers, maths, what a menu offers, what gets
written to Firestore, whether a loader can reject. `smoke-layout.js` (Sept
2026) adds one narrow kind of visual proof — it measures rendered geometry
and fails on text with nowhere to go — but it only covers the fragments
listed in its `FRAGMENTS` map, and it cannot tell you whether a page looks
GOOD, only that its content has room to exist. Nothing here would have
caught the board's entire top bar being invisible for weeks behind a wrong
`z-index`. Real UI verification still needs a human, a phone, or Claude in
Chrome.

- **`tests/harness.js`** — one shared stub of the handful of browser APIs
  the modules actually touch, plus the window-bridged Firebase globals.
  `loadApp({files, session, phone, currentPage, globals})` loads classic
  scripts into a `vm` context and hands back `run()`, `el()` and the
  recorded writes/toasts/vibrations. `globals` overrides anything, which is
  how a test makes `getDocs` throw to exercise a failure path. **Its
  `DOMParser` is a tag-soup stub** — it is good enough to exercise an
  allow-list walk, but an assertion about parsing itself is testing the
  harness, not the app.
- **`tests/invariants.test.js`** — the documented footguns, encoded. Every
  `js/*.js` has a `<script>` tag in `index.html` AND an entry in `sw.js`
  `PRECACHE_URLS` (the "three places or it breaks offline" rule); nothing
  precached is missing from disk; `USER_DEFS` carries no `pass:` and no
  service-account key or Shopify secret is in a served file; everything
  parses and `css/main.css` / `firestore.rules` balance; the browser still
  imports no RTDB write function and `database.rules.json` still denies
  client writes; **every collection any `js/*.js` queries has a
  `firestore.rules` match block** (the Stage 6 failure mode that left the
  gallery stuck on a skeleton); and the staged-rollout gate is
  all-or-nothing.
- **`tests/smoke-browser.js`** — loads every classic script from
  `index.html`, in the real load order, in real headless Chromium, and checks
  they execute and define what the rest of the app expects; then makes jsPDF
  write a PDF, SheetJS write a workbook and JsBarcode draw a barcode. It
  catches what `node --check` cannot: a load-order break, a top-level `const`
  declared twice across two classic scripts (they share one lexical scope), a
  global that quietly stopped being defined. **Only possible because the
  libraries are vendored.** ~~It still cannot sign in — gstatic is blocked, so
  `__bootApp()` never runs~~ *(SUPERSEDED 29 Sept 2026: the gstatic premise is false. This
  suite still does not sign in, and that is by design: it serves a synthetic `/__probe` page that
  lists the classic scripts — not `index.html`, so no Firebase module is imported and
  `__bootApp()` never runs — and launches Chrome with `--no-proxy-server`, so it reaches
  127.0.0.1 only (read from `tests/smoke-browser.js`). Signing in is `tests/e2e/board.e2e.js`'s
  job, outside `tests/run.js` and CI — see "Sandbox limits")*. Skips cleanly with no browser. Note it runs the
  browser **asynchronously on purpose**: this process is also the web server,
  and a synchronous spawn deadlocks the event loop that has to answer the
  browser's requests — which looks exactly like a browser problem and is not.
- **`tests/smoke-startapp.js`** — runs the real `startApp` in a browser
  against a stubbed Firebase bridge under four conditions: reads resolve,
  reads are denied, **reads never settle**, and the app stalls. The first
  three must render; the fourth must raise the diagnostics panel. This is
  the regression test for the white-screen incident — see "Diagnostics"
  above. Verified both ways: green with the fix, and failing the `hang` case
  with the `await` restored.
- **`tests/smoke-layout.js`** — the only thing in `tests/` that can SEE a
  page. Since Sept 2026 it also **measures contrast**: every element
  carrying text, against its effective background, in both themes, failing
  below **2.2:1**. Deliberately low — this is not a WCAG audit, and a
  stricter bar would flag every piece of muted helper text and drown the
  finding; 2.2 is "a human cannot read this at all". It caught the dark-mode
  toggle chips AND a bug nobody was looking for (a profile name colour at
  1.76:1 in dark). **Two traps when editing the PROBE, which is a template
  literal: a backtick in a comment CLOSES it, and `\d` collapses to `d` —
  the regex then matched nothing and the check silently passed everything.
  Verify a new check by raising its threshold until it fails, or you are
  testing nothing.** It renders real markup from the real modules, serves it with the
  real stylesheet in headless Chromium, and **measures** it at 1900/1280/420
  px in both themes, failing on any element that carries text but occupies
  **zero width**, any box that overflows itself, any page that scrolls
  sideways, and — since Sept 2026 — any **clickable element that the browser
  could not actually reach**: zero-sized, `pointer-events:none`, or covered
  by something else when `elementFromPoint` hit-tests its centre. That last
  check is the one that matches nearly every UI bug this app has had (the
  board's top bar behind a wrong `z-index`, the delete ✕ retargeted by a
  pointer capture, the profile photo with no handler). **A hit is only OK
  when it IS the control or a descendant of it** — an ANCESTOR counts as
  covering, which is how an `::after` overlay swallows its own children; the
  first version exempted ancestors and therefore caught nothing, found by
  deliberately covering a button. It exists because the Profile directory shipped with the
  person's name and the action buttons in one flex row inside a 220px grid
  tile: the buttons are `flex-shrink:0` and the name is `flex:1;min-width:0`,
  so **every name rendered at exactly 0px** and no row said whose profile it
  was — while every logic suite stayed green, because the name was in the
  DOM the whole time. Verified both ways: it fails on the pre-fix code
  naming the exact elements, and passes on the fix. **Add a fragment to
  `FRAGMENTS` when a page grows a layout worth protecting** — it is cheap,
  and this class of bug (see also the board's z-index) has cost this app
  more than any logic error.

  **A fragment that declares `heights` is measured inside an IFRAME of
  exactly that viewport (Sept 2026), and it took a CI failure to learn
  why.** `--window-size` sets the WINDOW; how much of it the browser keeps
  is per-build. At a 768px window this sandbox left `100vh` at 681 and the
  GitHub runner left 647, so the tool rail measured `client:631` here and
  `client:575` there — and the rail check, which says the rail must never
  need vertical scrolling, **failed only on CI, on every push, while
  passing locally.** It was measuring the runner's chrome. Framed, the
  stage is exactly `h - 50` (950 and 718) on every machine. `tests/
  smoke-phone.js` had already solved this the same way and said so in its
  header; `smoke-layout`'s `heights` feature simply never adopted it.
  Verified both ways by forcing a 620px window: the pre-fix code fails all
  eight rail jobs at `scroll:623, client:483`, the fixed one passes all
  eight. **Cost, stated rather than buried:** the old 631 was smaller than
  the truth, so the check used to fire at 13 tools (673 compact) and now
  fires at 14 — still a real guard, just no longer accidentally strict.
  **And it was red for a while before anyone looked** — `410af08` failed
  "4 of 206" before that day's five pushes, each of which went onto an
  already-red CI. **Check the check-runs on a push, not just the local
  run; "green here" is not the claim CI makes.**

  **A job whose probe NEVER RAN is retried once, with double the
  virtual-time budget (27 Sept 2026).** CI on `main` failed "the board —
  item drawer @ 1280px light — the probe never ran" with no error text
  (Chrome exited normally, no result), while the same commit passed on the
  branch run and the fragment passed 5/5 locally; the session could not
  re-run the job (GitHub 403). Only a MISSING answer is retried — a probe
  that ran and reported a finding never is. Verified both ways: a dropped
  first answer recovers on the retry, and a probe that never answers still
  fails all six jobs.

  **OPEN, and deliberately not decided by picking a number:** what a
  768px-tall LAPTOP really leaves. This file puts a 900px screen at ~790px
  of viewport, i.e. ~110px of OS and browser chrome; the same subtraction
  makes a 768px screen ~658px of viewport and a ~608px stage, which the
  623px compact rail would NOT fit. If that subtraction is right, the rail
  overflows the shortest screen we claim to support. That is a product
  question about the shortest supported screen, so it is flagged here
  rather than answered in a probe setting.
- **`tests/smoke-app-phone.js`** (27 Sept 2026) — the WHOLE app on a
  390px phone: the real `index.html` shell and scripts, signed in through
  the in-memory Firestore (`STUB`/`CLOCK` are read out of
  `tests/smoke-board.js`, not copied), inside an iframe of the real width
  (the `--window-size` clamp). Owner in both themes on 46 pages, plus a
  worker, viewer, store, fulfilment, Marketing and CSR account. Fails on:
  the page scrolling sideways, anything laid out past the right edge
  (outside a strip that scrolls on purpose), text under 2.2:1 (text over a
  gradient is skipped — the probe cannot read one), a `.btn-sm` /
  `.btn-outline` / `.filter-chip` / `.dest-chip` under 34px, the toast
  resting on the bottom nav, and anything thrown. **What it does NOT hold,
  checked:** a label that breaks mid-word (the Dashboard's stage tiles —
  the text is still visible) and the Users row pushing its button off the
  screen (the card clips it rather than letting it overflow the page).
  Verified by undoing the toast, the dark KPI tiles and the tap-target
  rule one at a time: each fails by name.
- **`tests/check-cache-version.js`** — a CI guard rather than a suite,
  because it needs git history. If a precached file changed between the base
  ref and HEAD, `CACHE_VERSION` must have changed too. Forgetting it fails
  *silently* in production — nothing looks wrong, the change simply never
  reaches anyone who already opened the app — which is exactly why it is
  worth a hard failure in CI. It abstains rather than inventing a failure
  when there is no comparable history (a shallow clone, a first commit).

**These suites were promoted from throwaway session scripts, and they have
already earned it:** they caught the `window.session` bug that would have
made board reactions silently record nothing, a duplicated menu entry, and
the wrong gate count in this very file. **Earlier stage-specific harnesses
(Stages 4-6: the save merge, the comment XSS boundary, the allSettled
loaders) have NOT been ported yet** — porting the ones worth keeping is
open work, not something already done.

- **`tests/netlify-modern.test.js`** (Dec 2026): fails if any file in `netlify/functions` would ship in Netlify's old Lambda mode, and
  tests the Request/event adapter and the attendance clock's exact answers. See architecture.md, "Netlify functions".

## Branch / merge workflow

- Each task is on a `claude/<task>` branch, then fast-forward into `main`
  and pushed. Sandbox cannot delete remote branches (HTTP 403), so feature
  branches accumulate on GitHub. Clean up at:
  https://github.com/afnanbit2-bit/Groovy-Operations/branches
- Ammar's track uses GitHub PRs (#9 through #16, #23 so far) merged to main.
- Both tracks push to the same `main`; Netlify deploys main automatically.

## Running locally

The app is now multi-file (`index.html` shell + `/css/main.css` + the
`/js/*.js` scripts), but there is still **no build step** — locally the files are
served as-is (only Netlify shrinks whitespace at deploy, `scripts/minify-site.mjs`). `python -m http.server` from the repo root still works
exactly as before; open `http://localhost:8000/` (serving from the repo
root is required so the absolute `/css/...` and `/js/...` paths resolve).
The Firebase config in `index.html` points at the live `groovy-gatepass`
project, so any local writes hit the same Firestore as production. Read-only smoke tests are safe; destructive
flows (process payroll, mark paid, approve advances, mark bug fixed)
are NOT — they mutate live data.

- **Returns banner removed (1 Oct 2026, v286, branch `claude/affectionate-volta-1dtjzy`):** at Afnan's request ("this is not required") the amber returns-gap banner on the Article Explorer and the Needs Attention amber "Returns are not synced" item are gone. Detection, the Medium confidence cap and all figures are unchanged; a quiet grey "Returns not yet synced" note sits in Data quality / Data checks. The figures are still upper limits until the returns refresh has run. Stale-snapshot and other trust banners are untouched.

### Inventory Intel ▸ four sections and role landing (Oct 2026, branch `claude/ii-four-sections`)

`js/shopify.js` block "ONE section list". The page has four top-level sections, **Today** (the old Overview), **Needs Attention**, **Articles** (the Article Explorer with its Overview / Portfolio / Search / Compare sub-tabs, unchanged) and **SKU Table**.

- **One constant, `_SI_SECTIONS`** = `[{id,label,render,badge?}]`; the tab bar, `_siRenderSection` and `_siSecResolve` all read it, so a side bar or freshness line plugs in there. Ids changed: `overview`->`today`, `explorer`->`articles`; `attention` and `skutable` are unchanged.
- (v531: the sub-views Advanced and Type & season are gone; only Weekly Close and Ignored are left.)
- **Weekly Close, Ignored and Advanced are kept, not dropped**: they are sub-views of Today (`_SI_SUBVIEWS`, `_siSub`), reached from a small button bar under the tabs (the Ignored count sits on its button). Pressing the active one returns to Today. This placement is a call, not an instruction: change it if Afnan wants them elsewhere.
- **Old ids still resolve** (`_siSecResolve`, one function; `_siSecId` is its section half): `overview`/`explorer` via `_SI_LEGACY_IDS`, `weekly`/`ignored`/`advanced` -> Today + that sub-view, anything unknown or empty -> Today. Used by both `renderShopifyDashboard` and `_siSwitchTab`.
- **Landing, not a gate**: `_SI_LANDING` (one place): raees -> Needs Attention, afnan and mustafa -> Today, daniyal and sami -> Articles, everyone else -> Today. Applied once per page load in `renderShopifyDashboard` (`_siLandDone`), and skipped if a tab or deep link was already used (`_siSecTouched`, set by `_siSwitchTab` and the Ignored -> Explorer jump). The last-used section is kept by `_siSection` itself. Lookup is `hasOwnProperty`, so `constructor` is not a username.
- **Who can reach the page at all (read from `js/shared.js`, nav gates untouched, nobody widened):** owners and mustafa (nav lines 865 and 1247), raees (store sidebar, line 791), daniyal (Marketing-lead sidebar line 781 and showPage scope line 1333), sami (CSR More sheet line 1165 and `CSR_LEAD_PAGES`). All five usernames exist in `USER_DEFS`. Nobody in the landing list is locked out.
- **Tests:** new `tests/shopify-sections.test.js` (32, 8 reverts each caught by name). Changed expectations that only encoded the old ids: `shopify-explorer-calendar` (SKU click lands on `articles`), `shopify-explorer-compare-flow` and `shopify-na-reasons` (section id in the "/" and Escape guards and their break strings), `shopify-ignore` (four tabs, Ignored in the sub-bar), `shopify-needs-attention` (four tabs, unknown id lands on Today, break strings). No assertion was weakened.
- **Verified:** node tests, `SMOKE_LAYOUT_ONLY="inventory intel"`, the tab bar and sub-bar rendered in headless Chromium (light/dark, desktop/phone) and looked at. **NOT verified:** a real signed-in session, a phone, whether the sub-view placement is what Afnan wants. The cache version was not bumped here (an integrator does it once); `check-cache-version` will complain.
### Inventory Intel ▸ freshness: "Data as of", Refresh, 10-minute auto-refresh (branch `claude/ii-freshness`)

`js/shopify.js` block "Freshness" (`_siFr*`, `siRefresh`), CSS `.si-fr-*`, tests `tests/shopify-freshness.test.js`. **No `sw.js` bump on this branch** (the integrator bumps once; `check-cache-version` will complain, expected). No server function, `firestore.rules` or lead-time change.

- **The line.** `#si-fr` under the page title: "Data as of <PKT time> — oldest source: <name>, <age> ago", a Refresh button, an expandable "Each source" list (also a hover title). Sources and their schedules were read from `netlify.toml` and the functions: catalog (`shopify_sync_meta/catalog_sync`, daily), orders + line items (`order_sync`, 4 h), order status refresh (`order_refresh`, and the owners' `order_refresh_now`, 4 h at :20), stock snapshot (`inventory_sync`, 12 h; the snapshot's own `snapshot_at` is used too). Every doc's stamp is `last_success_at` (verified in each function). Weekly closes have no sync doc: shown as "read at", re-read when 24 h old.
- **Stale = older than twice the schedule interval, said in words** ("Orders and line items are 9 hours old — more than twice the 4-hour schedule, so the sync may have stopped."), a failed last run is said too (`last_status:'error'`), a missing stamp reads "age unknown" and is never fresh. Exactly twice is not stale (8 h for orders).
- **Gating.** The stamp stored for a collection is the one read BEFORE its read began (`_siFrStampsPre`, shared and bounded to 8 s; null on failure), so a sync landing mid-read can only make the page under-claim (one extra read later). Refresh = read the five small meta docs, `_siFrMoved` (pure) picks the collections whose source stamp is newer than the filed one (products ← catalog; orders, lines ← order_sync or order_refresh; snapshot ← inventory_sync; closes ← 24 h age), re-read exactly those through the loader's own `_siRunners`. Nothing moved = five meta reads, zero big reads (counted in the tests). A failed read keeps the old data AND the old stamp (the line keeps stating the true age), is shown in a `role="alert"` line, and only the failed stage is retried next time. A failed meta check reads nothing big.
- **Progress** reuses `siProgress` / `siProgressNext` over the moved stages (check 3 + each stage's loader weight, capped at 99 until done) and the `_siRetryCtl` (`running`, `gen`, and the new `auto` timer). It deliberately does NOT use `siMark`, which writes `_siLoad` (the loader's own state). The Refresh button stays in the DOM (`aria-disabled`) while busy, so focus is not lost; a second press is skipped.
- **Auto-refresh.** One 60 s interval in `_siRetryCtl.auto` (cleared by `siRetryClearTimers`, so the existing leave path clears it with every other timer; never two — `_siFrStart` clears first). A tick does nothing while `document.hidden`; at 10 minutes since the last check it runs the same meta-gated refresh. `visibilitychange` (registered once) and re-entering the page (showPage wrap) run a catch-up tick. Leaving mid-refresh cancels it (generation check) and nothing repaints.
- **No destructive repaint.** New data goes in through `_siIgRepaint` (tab bar + the section's own repaint) with window and `#main-content` scroll restored, only when idle. While an input/select/textarea/contenteditable has focus, a situation drawer is open (`_siNaSel`, `_siAxOvSit`) or a lead-time editor is open (`_siAxLtEdit`) the data is still read but the repaint waits behind a "Show new data" button. The strip repaints only its own element. Stock history, when already loaded, is refreshed with `_siAxReadFolds(false)` (warm cache: only the newer days) without touching the shared "loading" state, so nothing blanks.
- **Cost, stated.** A moved order sync means a full re-read of `shopify_orders` and `shopify_line_items` (about 51k line items on the 30 Sept dump). The order sync runs 4-hourly and the refresh at :20, so an open, visible tab can pay that read about twice per four hours. There is no incremental read (the sync functions write no per-document change marker I verified). If that is too much, the lever is `_SI_FR_AUTO_MS` or gating auto-refresh on orders only.
- **Existing tests changed:** `tests/shopify-progress.test.js` "no timer is left running" now expects exactly the one 60 s freshness interval, and its loader-source scans stop at the Freshness block.
- **Verified:** `tests/shopify-freshness.test.js` (fake clock, counted reads, 27 reverts each failing its named check); `SMOKE_LAYOUT_ONLY="inventory intel"` with the new fragment `inventory intel — freshness strip` (five states, both themes, three widths); headless Chromium renders, light and dark. **NOT verified:** a real screen or phone; real Firestore Timestamp shapes on the live meta docs (handled: `seconds`/`toDate`/ISO via `_siAxSnapMs`, but not read live); that `order_refresh_now` carries `last_success_at` on a live run (read from the shared lib, not seen); behaviour of the sticky-free strip on an installed PWA; real read counts against the Firebase usage page.
- **Returns refresh runbook and owner button (6 Oct 2026, branch `claude/ii-returns-runbook`):** `docs/RETURNS_REFRESH_RUNBOOK.md` describes, from the code only (nothing run live), what `shopify-order-refresh*` writes, the owner gate (`afnan@`/`ammar@groovy.op`, POST `{idToken,days<=365}`), budget/resume, and what changes in the UI. **The "synced" switch (95% of the last 60 days' lines carry `status_synced_at`, `js/shopify.js` ~1889) may not be reachable: only the refresh writes the stamp, and only when a value differs, so lines the order sync wrote after the status fields existed stay unstamped (hypothesis, in the runbook).** A small owner-only "Run returns refresh" button (`_siRrHtml`/`_siRrRun`, Data checks area, shown only while unsynced) calls the existing endpoint with `days:365`; `tests/shopify-returns-refresh-button.test.js` uses a stubbed fetch. Nobody has pressed it on a real screen.

### Inventory Intel ▸ integration of the six branches (6 Oct 2026, branch `claude/ii-integration`)

Merged in order: four sections, takeover and rail, freshness, load stage 2, returns runbook, `fix-clock-test`, onto the type/season queue (`8c3f570`). `CACHE_VERSION` v299 (main was v297, the branch v298); `index.html` `?v=` for `css/main.css` (v13) and `js/shopify.js` (v14). Decisions where two branches met (each held by a test):

- **Type & season is a SUB-VIEW of Articles** (`_SI_SUBVIEWS` entry `{id:'typeseason',parent:'articles'}`). Sub-views now carry a `parent` (Weekly Close, Ignored and Advanced are `today`'s); `_siSecResolve` returns the parent as the section and the sub-view id as `_siSub`, so `_siSwitchTab('typeseason')`, the old `#inventory/typeseason` link and a saved id all resolve. The sub-bar under the tabs lists the sub-views of whichever section is open. The type/season repaint, the Ignore repaint and the gate all key on `_siSection==='articles'&&_siSub==='typeseason'`.
- **The rail and the tab bar both read `_siNavItems()`, which is derived from `_SI_SECTIONS`** (four items; the old 7-item list is gone). The rail has no Ignored count any more (the sub-bar carries it). The address bar names the sub-view when one is open (`_siSecKey()`: `#inventory/weekly`, `#inventory/typeseason`), a cold deep link now marks the section as touched so the role landing does not override it, and the parse keeps the sub-view. **A real collision found in the render and fixed:** the takeover CSS hid the whole `#si-tab-bar`, which also holds the sub-bar, so Weekly Close, Ignored, Advanced and Type & season were unreachable in the takeover; it now hides only `#si-tab-bar>.gp-tabs`.
- **Stage 2's full-history trigger list uses the new ids** (`_SI_FULL_SECTIONS=['attention','articles','ignored']`; `_siFullKey()` picks the open sub-view first, else the section), so Articles gates its Explorer AND its Type & season sub-view (its queue ranks by units sold). Weekly Close, Advanced, Today and SKU Table are not gated.
- **Freshness x two-phase read.** The `lines` runner takes `fresh` (the refresh passes true): it re-reads the 90-day WINDOW only, with the SAME cut the page loaded with (so window and phase 2 stay disjoint, also after midnight), files its freshness stamp, and if the whole history was loaded (scope `full` or phase 2 `done`, checked AFTER the await) goes back to scope `window` with phase 2 `idle` and its token moved. Cost, stated: after a moved order sync the older rows are dropped and a gated view re-reads them once (the older rows are not changed by the order sync, so keeping them would have been cheaper, but the brief was explicit that full history be marked as needing a reload). A phase-2 read still in flight is left alone and lands on the fresh window; a refresh never starts a second one; nothing moved = zero line-item reads. `tests/shopify-fresh-stage2.test.js` (31, 9 reverts each caught by name). The initial load's lines read had lost its freshness stamp in the merge (the stage 2 runner replaced the stamped one); it is filed again.
- **Test expectations changed to the merged truth, not weakened:** `shopify-takeover` (4 rail items, `today`/`articles` ids, legacy `explorer` hash resolves to Articles, a sub-view deep link, the sub-bar CSS rule), `shopify-load-stage2` (section ids), `shopify-typeseason` (sub-view instead of a tab), `shopify-sections` (sub-view parents), `smoke-app-phone` (the legacy hash is rewritten to `#inventory/articles`), and a missing `},` between two `smoke-layout` fragments that the textual merge dropped.
- **Not changed:** `firestore.rules`, lead-time logic. "Open in Article Explorer" (the situation view's button) still uses the old name.
- **Already on order (6 Oct 2026, cache v302, branch `claude/ii-on-order`, owner-approved pick #1):** `js/shopify.js` block `_SI_PO` reads `pos` once per page load (`where('ts','>=',now-120d)`, `limit(400)`, never rejects; failed = 'unavailable', never an empty list or a downgrade) and `_siPoOpenFor(code,now)` answers the open pieces. ARRIVAL IS INFERRED (PO stages are never completed): a PO is open from its createdAt until a stock jump after that day of at least max(5, 50% of the PO qty) (the Explorer's residual: stock change + sold; one jump can explain several POs), or until **45 days** after it was raised; both are named constants and ASSUMPTIONS for the owner. `_siNaOnOrder` (called at the end of `_siNaDetect`, the single place) reduces the reorder guide by the on-order pieces (rounded up to 12, never below 0) and, when covered, drops the band one step with the reason and expiry in the playbook; the row is never hidden. Chip `On order: N pcs (PO date)` on Needs Attention rows, Overview rows and the Explorer verdict. `_siNaState`'s memo includes `_siPoSig()`, so the counts, pill and tiles agree. No `firestore.rules` change, no new collection. On the 30 Sept dump (files only): 12 of 71 Reorder-now rows have open pieces on order, 4 issues drop a band, 3 get a smaller guide. **Not verified:** a real signed-in session, live PO data, the 45-day and 50% numbers, and PO `code` matching beyond the dump. `tests/shopify-on-order.test.js`; `docs/UNITS_METRICS.md` has the rules.


## Hub data tests (emulator)
- `node tests/run.js kit-hub-data` (no emulator). `tests/hub-data-emulator.js` and `dev/emulator/hub-live.js` need the Auth + Firestore emulators (`firebase emulators:start --only auth,firestore --project demo-groovy-ops --config dev/emulator/firebase.json`; the config sets the hub and logging hosts to 127.0.0.1 because there is no IPv6 here). The emulator enforces rules on the DEFAULT database only, so the rules test uses its own demo project (`dev/emulator/hub-rules.js`); `EMU_DEPS=/tmp/emu/node_modules node tests/hub-data-emulator.js`. The browser suites dev/emulator/hub-live.js and hub-screen.js ENFORCE the hub rules too: run them with `node dev/emulator/hub-browser-suites.js` (see NOTES "Hub rules ENFORCED in the browser suites").
- Hub Today summary (28 Dec 2026): `node tests/run.js hub-summary kit-hub-orders` (no emulator; the fake Firestore COUNTS reads and prints reads per sync run and bytes at 800 open orders). `netlify/lib/hub-orders-core.js` is GENERATED from `ui-kit/src/logic/hub-orders.js` (`node scripts/gen-hub-orders-core.mjs`; `hub-summary` fails when it is stale). `tests/rules-emulator-order-summary.js` (in `dev/emulator/hub-suites.js`) loads the real `firestore.rules` plus the candidate block IN MEMORY, never writes the rules file. `dev/emulator/hub-orders.js` seeds `order_lookup_summary/today` (written 2.5 h before the run, so 48212 and 48213 exist only as the live overlay) and also runs the stale (14 h) and missing summary states.
