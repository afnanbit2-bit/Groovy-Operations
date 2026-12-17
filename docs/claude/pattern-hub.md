# Pattern Hub (moved verbatim from CLAUDE.md)

## Pattern Hub (Sept 2026)

Physical sewing patterns — heavy craft paper, traced by Hassan and Alam,
hung on **10 hooks × 5 slots** — get a digital twin: a code, a home, a
measurement grid, and the articles that use them. **`PATTERN_HUB_PLAN.md` is
the design, agreed across three question rounds with Afnan; read it before
touching this module.** Built one milestone at a time, like Marketing.

The decision everything hangs off: **a pattern is a BLOCK, and many article
codes point at one pattern** (14 Live In Pants colourways = one pattern),
with **one hook slot holding all sizes of one block bundled**. Blocks are
created by hand — name-clustering says 251 but 133 articles are prints on a
handful of blank bodies, so the real count (60–130) is the pattern master's
call, and the app only ever *suggests*.

**M7 (shipped — the last milestone): the Dashboard card.** Assigned /
measured / labelled / open notices, for pattern admins only, above the PO
stats. Uzaib is a `viewer` and never sees the dashboard; his route to the
notices is still the Me-page button.

- **The two-half widget pattern, both halves or neither.**
  `renderPatternDashboardWidget()` is a SYNCHRONOUS placeholder returned by
  `renderDashboard()` (`js/embellishments.js`, behind a `typeof` guard
  because `patterns.js` loads LAST); `_ptnPopulateDashboard()` is a fifth
  `setTimeout` on the `id==='dashboard'` dispatch in `js/shared.js`. A
  placeholder nobody populates sits on "Loading…" forever and no logic
  suite would see it, so `tests/patterns.test.js` asserts BOTH halves are
  present — verified by deleting each.
- **A refused read NAMES the collection; it never reads as 0%.** Coverage
  over an empty `tacArticles` is "0 of 0", which is exactly what a denied
  `articles` read would otherwise paint — the Store lesson. An empty
  registry says "not seeded yet" instead, and a `pattern_notices`-only
  failure degrades: the tiles still render, the notice count shows **—**
  rather than a 0 that would read as "all clear".
- **Retry clears the `_ptnPoEnsure` "already loaded" flags** before
  re-running, or the button would return the same failed state instantly
  and do nothing — the dead-button shape this codebase keeps producing.
- **"Measured" is every POM row × every size**, and **"labelled" is every
  size carrying a CURRENT sticker**, so a block whose grid changed after
  printing counts as unlabelled again. `ptnBlockProgress()` reuses
  `_ptnGridFilled` and `_ptnLabelStatus` rather than re-deciding either.
- No `firestore.rules` change; the card reads nothing the module did not
  already read.

**Two things Afnan reported after M7, both real, both fixed.**

- **Every size header sat over the WRONG column.** The grid's `<th>` was
  `text-align:right` inside a column stretched by `min-width:100%`, while
  the 64px input sat at the column's LEFT edge — so each label drifted
  **135px right, MEASURED in headless Chromium** (0 after), and the XS
  label landed over the S box. The point-of-measure column takes
  `width:100%` now, so the size columns shrink to their box, and header
  and cell are both `text-align:center`. `smoke-layout` has a fragment for
  the grid, but **it does not measure alignment** — only zero-width text,
  overflow, hit-testing and contrast; the markup rule is asserted in
  `tests/patterns.test.js`, and the 135px→0 is a one-off measurement.
- **A PTN number was spent even when nothing was created.** Reported as
  *"i did not save any … pattern number keeps on bumping up"*. The mint
  called `getNextId('patterns')` — **its own transaction, which commits on
  its own** — and only then wrote the block in a second one. Every failure
  of the second burned a number: a refused write, or simply no connection,
  since **a `runTransaction` cannot use the offline cache and fails
  outright** (the Mood Boards Stage 6 lesson, in a new place). The counter
  read and the block write are now ONE transaction, so a write that does
  not land never moves the counter — **verified by restoring the old shape
  and watching the assertion fail (`got 42, expected 41`)**. The number is
  also floored at the highest `PTN-####` already loaded
  (`_ptnCodeFloor()`, retired blocks included), the same guard the article
  counter carries, so a counter left behind by a hand edit can never
  re-mint a code a block already holds. **Opening and closing the form
  never touched the counter — only Create did**, so a report of the number
  moving means a Create was pressed and its write was refused; that now
  costs nothing.

**M6 (shipped): PO integration — the pattern code and its hook, on the PO.**
Creating or editing a PO stamps `patternId` / `patternCode` / `patternHook`
from the article's block; the detail page, the **cutting screen** and the
printed traveler show it, and an unacknowledged revision on that block
raises a loud warning.

- **OFF until an owner turns it on** (`settings/pattern_hub.poIntegration`,
  a new `settings` collection — read by all, written by `isOwner()`). Not a
  100% gate: one forgotten baby tee would block it forever, so the hub
  shows a **coverage dial** (active GROOVY articles that need a pattern and
  have a live one — caps, retired articles and the other two brands are
  out, or 100% would be unreachable) and turning it on below 100% asks
  first and says how many are missing.
- **`po.pattern` — the free-text box — is NEVER clobbered.** It is
  someone's data. The traveler row is COMPOSED at render (`PTN-0007 ·
  Hook 3 / Slot 2 · <whatever was typed>`), so every old PO prints exactly
  as it did and nothing was migrated.
- **A PO with no `patternId` is resolved through its article code**, so POs
  written before this still show their pattern. A retired block is no
  block; an unassigned article **clears** the fields rather than leaving a
  stale link.
- **The warning is a warning.** The embellishment recipe gate already warns
  rather than blocks, and a hard block is what stops production at 2am for
  a paperwork reason. It says so on screen.
- **`js/pos.js` gained six touch points and nothing else** — each a
  `typeof`-guarded call into `js/patterns.js`, asserted as exactly *guard +
  call* per site, so a build without the Pattern Hub behaves precisely as
  before. All the logic lives in the module, the way `js/boards.js` wraps
  `startApp` rather than editing a cross-track file.
- **No PO render waits on a read.** The banner is a synchronous
  placeholder painted asynchronously (`ptnPoBannerSlot`) — the
  dashboard-widget pattern — and `_ptnPoEnsure()` loads the module's data
  once per session and cannot reject.
- **`firestore.rules` changed — `settings`.**

**M5 (shipped): revisions and the cutting notice.** Editing the grid stays
silent — entering ~8,000 numbers must not page anyone. A **revision** is an
explicit act ("Record a revision", one line of reason) and THAT is what tells
cutting what moved.

- **`patterns/{id}/revisions/{n}` is append-only** (rules: `update, delete:
  if false`), like `fabric_movements`. Each revision keeps a **full
  `snapshot` of the grid**, so the next diff is against the record itself
  rather than a baseline field that could drift from it — ~60 numbers, worth
  the bytes. `cells` holds only what moved, as `{from,to}` in inches.
- **The first revision has no prior snapshot, so every value reads as new.**
  That is cutting being told the spec exists, not noise, and it avoids a
  special case needing its own correctness argument.
- **`pattern_notices/{id}` SNAPSHOTS the article codes affected.** Deriving
  them live would rewrite history each time an article is reassigned; the
  notice records what cutting acted on.
- **One `writeBatch`** writes the revision, the notice and the bell row —
  a revision without a notice is a private diary, a notice without a
  revision points at nothing.
- The bell is the existing one (`hrm_notifications`, `forUser`,
  deterministic id, `actionUrl:'pattern-notices'`) exactly as Marketing M5
  does — **`js/hrm.js` needed no change** beyond a Me-page button.
- **Acknowledging writes exactly four fields** (`status, ackBy, ackAt,
  ackNote`) and may only ever set `status` to `acknowledged`; the rules'
  `hasOnly` list and `_PTN_ACK_FIELDS` are asserted equal — the Marketing
  M3 shape. A notice is never deleted.
- **A revision is refused while the grid has unsaved edits** ("a revision
  records what is saved"), and refused when nothing has changed.
- **THE AUDIENCE SPLIT INTO THREE LISTS HERE.** `_PATTERN_ADMIN_USERS`
  (afnan, ammar, mustafa) build everything and mirror
  `isPatternAdmin()`; `_PATTERN_CUTTING_USERS` (uzaib) mirror
  `isPatternCutting()` and may only acknowledge; `_PATTERN_HUB_USERS` is
  the two concatenated and gates the nav. Arfat is in none. Uzaib is a
  `viewer`, whose phone nav has no More sheet, so his route in is a **Me
  page button** — the Creative Hub pattern — and **`renderPatternHub()`
  returns the notices page for him**: one redirect rather than a second,
  emptier registry page.
- **`firestore.rules` changed — `revisions`, `pattern_notices`,
  `isPatternCutting()`.**

**M4 (shipped): the 5 × 6 in label — one per SIZE in the bundle.** Each
traced sheet gets its own sticker: block code (large), name, category, fit,
**SIZE** (large), the bundle, **HOOK / SLOT**, **every article using it**,
**this size's** measurements, a **QR** to the block (`#pattern=<id>`),
print date and when the grid last changed.
- **The article list is never capped (Sept 2026 fix).** It shipped with a
  12-article limit and a "+N more" for the rest — Afnan: a sticker sent to
  the cutting table has to be trustworthy on its own, not send whoever
  reads it to a screen for the remainder. `_ptnLabelData` now returns
  every code (`_PTN_LABEL_MAX_ARTICLES` removed) and `_renderPatternLabel`
  wraps the full list to however many lines it needs, instead of
  `.slice(0, 3)`. **The measurement rows below it still shrink to whatever
  room is left** — unchanged, already graceful ("no measurements
  recorded"/"+N more in the app") — so a long article list costs
  measurement rows before it costs anything else on the label. Known real
  max is 14 (Live In Pants' colourways, the flagship example this whole
  module is built around); nothing this large has ever pushed that
  fallback text toward the QR box, and no block anywhere near that size
  has been reported. Verified by reverting each half and watching the
  test fail (`got 12, expected 15`; the drawn text saying "more" again).

- **The engine gained a custom page size** (`data.page = {w,h}` in points;
  `_customPage()` validates it) and the `pattern-label` variant
  (`_renderPatternLabel`) **draws its own layout** — the shared A4
  components are `PRINT_LAYOUT`-bound (72 references, none read the page
  size) so it cannot borrow them, and `_stampFooters` is skipped on a
  custom page. Every other variant is untouched; 5 × 6 in = 360 × 432 pt.
- **The QR is built by the CALLER** (`_ptnQrMatrix` in `js/patterns.js`)
  with the vendored **`qrcode-generator` 2.0.4** and handed to the engine as
  a boolean matrix — the engine never learns about the library, the way the
  mood-board variant never learns how a board is drawn. Drawn with a 2-module
  quiet zone. **Vendored the documented way**: fetched from
  `registry.npmjs.org`, sha512 checked against `dist.integrity`, licence
  beside it, `?v`-less immutable path, `PRECACHE_URLS`, `onerror` CDN
  fallback. It is the UMD build and **not minified** (the package ships no
  minified file); `tests/invariants.test.js` derives the licence name for a
  plain `.js` now. JsBarcode is 1-D only, and a hand-rolled encoder is not
  where a bug belongs when 500 stickers are printed off it.
- **Operator-selected**: on a block, tick sizes (never-printed and changed-
  since are pre-ticked) → *Print ticked* / *Print all*; on the rack page,
  tick blocks → every size of each. One PDF, one page per label.
- **`p.labelPrinted[size] = {at,by}`** records the print — one update per
  block, never per size, and best-effort: a failed record never undoes a
  print that happened. `_ptnLabelStatus` reads *reprint* when the block
  (`updatedAt`), or **any article pointing at it** (`updatedAt`), changed
  after the print — assignment never writes the block, so the article side
  has to be checked too.
- **`#pattern=<id>` is the module's deep link**, consumed after `startApp`
  (wrapped, the `js/boards.js` pattern — `js/auth.js` untouched) and on
  `hashchange`, gated on the same audience as the nav.
- **No `firestore.rules` change** — `labelPrinted` lives on the block.
- **The first print on real sticker stock is the test.** Nothing here has
  been seen on paper or in a browser; the geometry is asserted against a
  recording fake jsPDF only.

**M3 (shipped): measurements.** `pom_templates/{id}` (top · pant · short ·
jacket, seeded from `_PTN_POM_SEED`, editable on `pattern-poms`: label,
how-to-measure text, optional Cloudinary photo, reorder, add, delete) and
the per-size grid on the block page.

- **The grid is on the block document** (`p.grid = {size:{pomKey:inches}}`,
  ~60 numbers) and is rewritten whole on Save — one write, a draft in
  memory until then, never a write per keystroke. **Inches are the only
  stored value, as a NUMBER, rounded to quarter inches on save.** cm is a
  per-viewer view (`localStorage['groovy-ptn-units']`) converted at render
  and on input; nothing in cm is ever written. `22 1/2` and `22,5` are read.
- **A cell that is not a number is left as it was and NAMED in the toast**
  — flagged, never rejected (the Mood Boards M4 cell lesson). Rounding is
  reported too.
- **Deleting a POM from a template never deletes recorded numbers.** A grid
  key no longer in the template or the block's extras renders as an
  *orphan* — greyed, "no longer in the template", with its own clear
  action — and the delete confirm says how many blocks hold numbers for it.
  `_ptnRowsFor(p)` is the single definition of "which rows a block shows":
  template points, then the block's own `extraPoms`, then orphans.
- A block starts from one template (`p.pomTemplate`, guessed from the
  category by `_ptnGuessTemplate`, chosen on the form) and may add
  block-only points (`extraPoms`, via prompt). Removing an extra keeps its
  numbers until cleared, same rule.
- **Tolerance is one global ±0.5 in** (`_PTN_TOL_IN`, Afnan Q23), stated on
  the grid. What it is checked AGAINST — a measured sample — is not stored
  in M3; the grid is the spec. The page says a sample check comes with
  revisions (M5), so nobody files it as missing.
- The seed writes only the templates that are missing, never over an
  edited one, and is refused on a failed read.
- **`firestore.rules` changed again — `pom_templates`.**

**M2 (shipped): blocks · `PTN-####` · the 10×5 hook map · assignment ·
the unassigned queue.** Pages `pattern-blocks` (rack + list), `pattern-block`
(one block), `pattern-unassigned` (the queue). Collections `patterns/{id}`
and `pattern_slots/{H-S}`.

- **The article→block link lives on the ARTICLE** (`articles/{code}.patternId`),
  never as an array on the block — the `columnId` lesson. Assigning is one
  batch of one update per article and **never writes the block document**;
  "which articles use this block" is a filter, not stored state.
- **A slot is a LOCK document** (`pattern_slots/{H-S}`, 50 possible ids,
  enforced by `key.matches()` in the rules), written in the **same
  transaction** as the block's `hook`/`slot` — the `creator_handles` shape —
  so two blocks can never take one slot; the refusal names who holds it.
  Moving releases the old lock and takes the new one atomically.
- **"Not on a hook" is a normal state.** The rack is 50 slots and the
  estimate is 60–130 blocks; the map shows an Unplaced strip rather than
  refusing. A lock whose block is gone renders as *stale* with a clear
  action — the one write that touches a lock alone.
- **A RETIRED block is "no block"** (`_ptnLiveBlock`): its articles keep an
  inert `patternId` (no write) but return to the queue and show unassigned,
  exactly as the retire confirm promises. Retiring releases the slot. Found
  by the test, not by reading — the first cut resolved retired blocks.
- **`PTN-####` comes from `getNextId('patterns')`** (`counters/main`,
  `js/shared.js`) and the create is a transaction that refuses an existing
  id; a number spent on a refused write is a harmless gap.
- **The clustering is a SUGGESTION and never applied** (`_ptnClusterKey`:
  category + style words, colourways and noise stripped — the planning
  analysis, ported). The queue groups by it with "Assign all N" (to an
  existing block) and "New block for these" (prefilled name, category, size
  axis guessed from the Shopify rollup, and the codes). A graphic tee names
  its artwork, not its shape, so the page says to trust your eyes.
- Caps (`needsPattern:false`) and retired articles are never offered and
  are refused by `ptnAssign`, which also says when an article was **moved**
  from another block rather than silently re-homing it.
- Measurements are M3; the block page carries a placeholder card so nobody
  files "measurements are missing" as a bug.
- **`firestore.rules` changed again — `patterns` and `pattern_slots`.**

**M1 (shipped): Shopify liveness · reconcile · TAC export.**
`shopify-catalog-sync.js` (the daily 9am-PKT sync, REST `/products.json`)
now also writes **`shopify_articles/{CODE}`** — one small doc per article
code (status, sizes seen, size axis, product ids/titles, image) — and lists
every product it could not key on `shopify_sync_meta/articles_rollup`
(`unkeyed_products`, with `reason: no_sku | foreign_sku`, and
`multi_code_products`). It also adds `image_url` to the per-variant write,
which was missing. The client reads ~336 rollup docs instead of ~1,500
variants — the Store read-quota lesson, applied before it could bite.

- **The SKU grammar is one regex in the function** (`ARTICLE_SKU_RE`):
  `GST073-XS`, `GD007-28`, `GHW001` (no size), `GCO001-T-M`. Anything else
  (`TOPS-030`, `FOG-02`, an empty SKU) is *listed*, never keyed under a
  guessed code. Rollup docs for codes that vanished from Shopify are deleted
  each run. `tests/catalog-sync.test.js` runs the real handler against an
  in-memory Firestore and a scripted Shopify.
- **`pattern-reconcile`** puts the registry beside the rollup in six buckets:
  codes not in the registry (one click adds them, code exactly as Shopify
  has it, title as name, counter moved past), name mismatches (Use Shopify
  name / Keep — "keep" writes `nameReviewedAt` so it stops nagging), products
  with no usable SKU (**title-matched** to a candidate, one click links),
  GROOVY codes not on Shopify (Retire), two codes on one product
  (informational), and **Fix in Shopify** — the SKU a human must type there.
  **Every write goes to `articles`; nothing here writes to Shopify.**
- **One normaliser** (`_ptnNorm` / `_ptnSim`, Dice on character bigrams —
  no library) serves the reconcile page and any future auto-link, so they
  cannot disagree. It recovers all 7 SKU-less denims by exact title;
  `_PTN_SIM_SAME` (0.72) is where a shared code's two names count as
  "substantially different" (a renamed colourway), `_PTN_SIM_LIKELY` (0.6)
  the floor for a title-only candidate.
- A link is `articles/{code}.shopifyLink = {productId,title,sku,reason,…}` —
  the registry's record of which product a code IS while the SKU is still
  wrong on Shopify. Once the SKU is typed in there, the next sync keys the
  product and the row disappears on its own.
- **The TAC list is an export now** — Excel (vendored SheetJS) and PDF
  (print engine `generic`, `urduLevel:'none'`), category-ordered. Ammar keeps
  a document; it can no longer drift from the app. **Tell Ammar.**
- **Every `pattern-*` page routes through `ptnRenderPage()`** — the `mkt-*`
  rule — so `js/shared.js` never needs another line for this module. Both
  loaders (`loadPatternsData`, `loadPatternsShopify`) cannot reject; a
  missing rollup says how to run the sync, a refused one names the
  collection and the republish.
- **`firestore.rules` changed again — `shopify_articles` (read-only).**
- **"Run sync now"** (hub and reconcile page, admins only) →
  `netlify/functions/pattern-sync-now-background.js`. The scheduled sync
  refuses direct HTTP with a 403 — a claim in this file said otherwise and
  cost Afnan a dead link — so the button POSTs an ID token to an unscheduled
  background wrapper that runs the same handler, then polls the sync's meta
  doc for the result (never left spinning: 4-minute timeout). Netlify
  ignores a background function's return value, so a refused caller sees
  nothing — the UI gate is what they see; the server gate is the boundary.

**M0 (shipped): the article registry — `js/patterns.js`, page `pattern-hub`.**
The TAC list (Ammar's `TAC List Complete.docx`, verified against Shopify on
16 Sept 2026) lives in the app now and the app mints codes; the document
becomes an export in M1. Collections `tac_categories/{PREFIX}` (the minting
counter) and `articles/{CODE}`.

- **The article's doc id IS its code.** Uniqueness is the document; a mint is
  a `runTransaction` that reads the article first and refuses if it exists.
- **Minting is next-after-highest per category.** TAC's holes (`GH036`,
  `GS016`–`GS022`) are human errors, not reservations (Afnan), so the counter
  never fills one on its own — an admin may type an explicit unused code to
  fill a gap deliberately. `nextNumber` never moves backwards, and is
  **floored at the seed's max + 1** so a hand-edited counter can never hand
  out a code the TAC list already used. A co-ord (`GCO`, form `NNN-TB`) mints
  a `-T`/`-B` pair from one number in one transaction.
- **`needsPattern` lives on the category** and is inherited at seed/mint,
  overridable per article. Headwear (`GHW`) is the only `false` — caps get
  codes, never patterns.
- **The Shopify SKU is the article code plus size** (`GST073-XS`). That join
  key already exists; nothing maps it. `PRODUCT_CATALOG` in `js/shared.js`
  is a stale snapshot missing 88 active codes and this module is **not**
  built on it — retiring it is a later, cross-track job.
- **A failed read and an empty registry render different screens**, and
  **the seed is never offered on a failed read** — it would rewrite a live
  registry it could not see. `_ptnLoadFailed(col)`, the Store lesson.
- **Audience by username** (M0 shipped one list; M5 split it into three —
  see M5 above. `_PATTERN_ADMIN_USERS`: afnan, ammar, mustafa) —
  Arfat holds the manager role and gets nothing, like every Sept 2026 grant.
  `firestore.rules` mirrors it as `isPatternAdmin()` (owners + `isMustafa()`,
  never `isManager()`); `tests/patterns.test.js` asserts the two lists are
  the same people. `js/shared.js` reaches the gate from two routes behind
  `typeof` guards that fail closed. To widen: edit the list, and the rules.
- **`firestore.rules` changed in M0 — it needs a republish** before anyone
  can seed. The page's own error card says so.

Data facts worth not re-deriving: 350 active Shopify products, 336 distinct
codes; 11 products with no usable SKU, 7 of them recoverable by title (all
denim); the Jorts `GJO001`/`GJO002` codes are **swapped** on Shopify vs TAC;
`GCO001–008` duplicate their `GHZ`/`GST` twins; `GST062`/`GSO003`/`GB025`
are renamed colourways. All four are Ammar's calls, all resolved in M1's
reconcile page, none blocking M0. Four size axes exist (alpha incl.
XXXS/XXS, numeric waist, none, legacy) and `PO_FLOW_SIZES` covers only one —
**deliberately left alone**; the hub carries its own sizes per pattern.

**Nothing in this module has been looked at in a browser** — the sandbox
cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"]. Logic and the real-Chromium script load are tested.
