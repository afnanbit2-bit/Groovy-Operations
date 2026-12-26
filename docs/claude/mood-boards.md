# Mood Boards (moved verbatim from CLAUDE.md)

## Creative Hub / Notes module (Phase 1 of Notion + Milanote, Sept 2026)

Afnan asked for "a full-scale Notion + Milanote combination" inside Groovy
Ops — a company wiki/SOPs, personal notes for anyone, design/reference mood
boards, and project/task planning boards. Agreed approach: ship it in
phases rather than all at once, and build the freeform canvas (Phase 2) in
vanilla JS/SVG rather than take a dependency, consistent with this repo's
zero-new-deps policy.

**"Creative Hub" is the top-level nav entry (no icon — deliberate), not
"Notes".** It's a category directory — `renderCreativeHub()` + the
card-grid CSS (`.hub-grid`/`.hub-tile`) live in `js/notes.js`/`css/main.css`
even though Mood Boards itself is a separate file, since the hub is shared
infrastructure both categories render into. `_HUB_CATEGORIES` (in
`js/notes.js`) drives the grid: **Notes** and **Mood Boards** are `status:
'live'` tiles; **SOPs & Guidelines**, **Storage** and **Chat** are `status:
'soon'` — greyed, non-navigating, tapping one shows a short toast
(`window.onHubTileClick`) rather than doing nothing. This is deliberate:
the grid previews the full roadmap now rather than only showing what's
built. Each tile gets a subtle left-edge color accent from `--cat-*` in
`css/main.css` (`--cat-notes`, `--cat-boards`, `--cat-sops`, `--cat-storage`,
`--cat-chat`) — decorative only, distinct from the semantic accent palette,
still no icons/emoji anywhere in the hub. Page hierarchy: `creative-hub`
(hub) → `notes` (TEAM/PRIVATE sections) → `note-detail` (one page), and
separately `creative-hub` → `boards` (gallery) → `board-canvas` (one
board). Each level's back-button goes exactly one level up, never straight
to the hub from a leaf page.

Note: Afnan has already flagged the Notes UI itself (the list cards, the
block editor) as "too child-like, not professional" — a visual revamp is
expected next. Don't take the current styling as settled; it's the first
functional cut, not the intended final look.

**Phase 1 (shipped): `js/notes.js` — Notion-lite block pages.** Covers the
wiki/SOPs and personal-notes use cases. Every signed-in user can create a
page, either:
- **`shared`** — a **TEAM** page, readable by any signed-in user.
- **`personal`** — a **PRIVATE** page, visible only to its owner (by
  Firebase `uid`), not even to owners. Deliberately no owner override on
  *read* here — "private" means private. Owners keep *delete* power
  (matches the fabricin/loans pattern elsewhere in `firestore.rules`), in
  case something inappropriate needs removing.

  The `notes` category page renders these as **two always-visible
  segregated sections** — TEAM and PRIVATE, each with its own "+ New"
  button — not a tab switcher. `firestore.rules` field is still literally
  `'shared'`/`'personal'`; TEAM/PRIVATE is display-layer wording only
  (`_notesCardHTML`, the detail-page visibility badge) — don't rename the
  Firestore field to match, that would be a needless migration for a
  cosmetic label.

Firestore: one doc per page in `notes_pages`, blocks stored as a plain
array field on the doc itself (no subcollection — simplest thing that
works at this app's scale). Block types: `paragraph, h1, h2, bullet,
numbered, checklist, quote, divider, image`. Notion-style typing shortcuts
convert a block's type (`"# "`→H1, `"- "`/`"* "`→bullet, `"1. "`→numbered,
`"[] "`→checklist, `"> "`→quote, `"---"`→divider); each block also has an
explicit type `<select>` so the feature doesn't depend on remembering the
shortcuts. No slash-command popup menu yet — deferred, not core to the MVP.

`loadNotesData()` runs two single-field queries — `where('visibility','==','shared')`
and `where('ownerUid','==',session.uid)` — and merges client-side, rather
than one broad query. This is deliberate: each query maps exactly onto one
clause of the `firestore.rules` read condition below, so Firestore can prove
every possible result is readable and the query never gets rejected — the
well-known Firestore gotcha is that rules are not a query filter, so a
broader query whose safety depends on a field outside its `where` clause
fails outright rather than silently omitting unreadable docs. Same
"fetch once, filter client-side" spirit as Monitor's activity fetch.

Block bodies are `contenteditable` and are rendered into other users' browsers
verbatim for `shared` pages — a real stored-XSS surface, not a hypothetical
one. `_notesRenderBlocksHTML` therefore renders block *structure* only
(empty bodies); `_notesHydrateBlocks()` fills in the actual text afterward
via `textContent`, never by interpolating stored text into an HTML string.
Keep it this way — collapsing the two steps back into one template string
to "simplify" it would reopen that hole. Everything else interpolated into
list-view HTML (titles, owner names) goes through `_notesEsc()`.

Editing does **not** follow this app's usual full-innerHTML-rerender-per-
action pattern for every keystroke — `contenteditable` needs cursor-position
stability, so typing mutates `_notesEditBlocks[i].text` in place via the
`oninput` handler with no rerender; only structural edits (add/delete/
reorder/type-change a block) call `_notesRerenderBlocks()` (scoped to the
`#notes-blocks` container) followed by `_notesFocusBlock()` to restore the
caret. Autosave is debounced ~900ms after the last edit
(`_notesSaveDebounced`/`_notesSaveNow`), flushed immediately on navigating
back or on a discrete action (checkbox toggle, image upload, visibility
change, delete), and when the page is left or hidden (`_notesFlush`). The browser can
cut that last write off, so `_notesFlush` first puts the text in localStorage
(`groovy-notes-draft`, one draft, with the uid); the next `loadNotesData()`
finishes the save if the page was not saved since (`_notesDraftRestore`).

**Autosave opts out of the shared blocking "Saving…" overlay** (Sept 2026
fix — Afnan reported it popping up on every single card drag in Mood
Boards, which is exactly the frequent/ambient write this overlay was never
meant for). `js/shared.js`'s write-buffer already had one opt-out,
`_fabBusy`, so a slow write during a Fabric action doesn't double up with
Fabric's own overlay; that was generalised into `_gvSilentSaveCount` /
`window._gvSilentSaveStart()` / `window._gvSilentSaveStop()` — any module
wraps just its own frequent write calls with start/stop (never globally for
a whole page visit) to suppress the blocking overlay for those writes only.
Both `_notesSaveNow` and `_boardsSaveNow` (`js/boards.js`) use it, each
driving its own small ambient status text instead (`#note-save-status`,
`#board-save-status` — "Unsaved changes…" → "Saving…" → "Saved"/"Save
failed"). Deliberately **not** wrapped: `notesCreatePage`/`notesDeletePage`/
`notesToggleVisibility` and their board equivalents — those are one-off,
deliberate actions where the normal blocking feedback is still correct.
If a future module adds its own frequent autosave, use this same pair
rather than re-deriving another opt-out.

### Notes — the "/" menu and the block gutter (28 Sept 2026)

Afnan had called the block editor "too child-like, not professional". The
pattern reference was BlockNote (MPL-2.0, read-only, nothing copied); the
shape of the fix is its `/` menu and side menu, written from scratch here.

- **`/` at the START of a block opens the type list** (`_notesSlashMatch`,
  pure: `/` plus non-space characters is the whole rule, so "and/or" is
  text). Typing narrows it by label prefix, then alias (`todo` finds
  Checklist), then substring (`_notesSlashItems`, pure). Arrow keys move,
  Enter/Tab pick, Escape closes and leaves the typing. **A menu with nothing
  matching closes itself and Enter is an ordinary Enter.** It replaces the
  per-block type `<select>`.
- **Three modes, one menu:** `slash` (typed; the typed `/query` is cleared on
  choose), `insert` (the + button, on a fresh empty block) and `turn` (the ⋮
  menu's "Turn into…", which keeps the block's words and therefore hides
  Divider, which would throw them away).
- **The gutter replaces the always-there toolbar:** `+` adds a block below
  (reusing an empty paragraph rather than stacking one) and ⋮ opens
  Turn into / Move up / Move down / Duplicate / Delete, each offered only
  where it applies. **There is no drag-to-reorder yet** — the menu's Move is
  the route; do not describe the ⋮ as a drag handle.
- **Placeholders are a cue, not a label:** shown on the focused empty block,
  on a lone empty page (`.note-only`) and on headings. Before, every empty
  block carried one.
- **One popover** (`#notes-pop`, `_notesPopShow`) serves both menus, built
  with `createElement` + `textContent`. Its document listeners are registered
  once at load (`__notesPopWired`). `#notes-pop` sits at z-index 210.
- **The XSS boundary is unchanged:** block structure renders with empty
  bodies and `_notesHydrateBlocks` fills text with `textContent`. The data
  model, `firestore.rules` and stored blocks did not change — no migration.
- **On a phone the gutter moves to the right edge and stays visible** (no
  hover). Held by `max-width:600px`, the module's own breakpoint.
- `tests/notes.test.js` (65) drives the real handlers; verified by
  reverting the key routing, the clear-on-choose and the Divider rule.
  `smoke-layout` fragment `notes — the page, the / menu and the block menu`
  holds contrast and overflow (breaking the hint ink fails it by name).
  **It does NOT hold an overlay covering an editable body** — checked: an
  `::after` over every block passed.
- **Nobody has typed into it on a real screen** — the sandbox cannot sign
  in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"]. It was rendered and looked at in headless Chromium, both themes.

**Nav:** "Creative Hub" (plain text, no icon/emoji — deliberate, per
Afnan) is a `mainItems` entry in `buildNav()` pointing at page id
`creative-hub`, in the mobile "More" sheet for owner/manager
(`openMoreSheet`) and store (`openStoreSubSheet`/`openStoreMoreSheet`), and
(for workers/viewers, whose fixed 3-button mobile nav has no More button —
see `_renderMobNav`) a button on their own "Me" page (`renderMePage()`,
`js/hrm.js`). There is no dedicated icon for this module — the `notebook`
SVG that was briefly added to `_icon()` was removed again once the nav
entry became icon-less; don't re-add it without a reason.

**Staged rollout: ONE list, six routes (Sept 2026 — widened to Ammar).**
`_CREATIVE_HUB_USERS` + `_canSeeCreativeHub()` in **`js/shared.js`** is the
single audience for the whole module. Six routes call it: the four nav
pushes above, the "Me" page button in `js/hrm.js`, and the deep-link guard
in `js/boards.js`.

It used to be six copies of `if(session.u==='afnan')` — including one
written **inverted** in `boards.js`, which a naive grep for the `===` form
missed. That made widening the audience a six-site edit whose failure mode
is a **partial rollout**: one way in open, another shut, and nothing on
screen to say which. `js/shared.js` loads first and these are classic
scripts sharing one lexical scope, so `hrm.js` and `boards.js` reach the
helper by bare name; both **guard with `typeof` and fail CLOSED**, so a
`shared.js` that failed to parse hides the hub rather than opening the
side door.

**Audience: `afnan`, `ammar`, `sami`, `mustafa`, `abbas`, `daniyal`** — Afnan dogfooded
it alone while the module was being shaped and opened it to Ammar once the
Trash/rail round landed; Sami (CSR Team Lead) was added 17 Sept 2026 at
Ammar's request, **Mustafa on 18 Sept 2026** (Afnan: "give mustafa creative
hub and all its features"), **Abbas on 21 Sept 2026** and **Daniyal on 25
Sept 2026**. The helper is called from **eleven** routes: the six below,
the CSR Team Lead's own sidebar and phone "More" sheet, and the Marketing
lead's sidebar, phone "More" sheet (`openMktMoreSheet`) and `showPage`
scope.

**Daniyal took three edits, not one word, and that is the thing to know
about any role that rewrites page ids.** He is `creator_content_ops_lead`,
whose `showPage` scope sends every id that is not `mkt-*`, `tb-*`,
`shopify-intel` or a chrome page to the Creator Database — so with only his
name on the list, clicking Creative Hub would have silently landed him back
on Creators. The scope now lets through **`_CREATIVE_HUB_PAGES`** (all six
hub ids, in `js/shared.js` beside the list) **only when
`_canSeeCreativeHub()` is true** — by the list, never by the role.
`tests/marketing.test.js` drives it both ways: Daniyal reaches all six, and
the same role under another username is still sent home from every one.
His role also builds its own sidebar and phone More sheet, so each gained a
Creative Hub entry (last, after Inventory Intel). `tests/theboard.test.js`
used to hold `boards` as a page he is sent home from; it now asserts he
reaches it. No `firestore.rules` change — the gate is nav-only.

**Abbas is the first WORKER on the list, and that is the only thing about
him that is new.** He is `worker` (Washing/Rider), and a worker's phone nav
is a fixed 3-button bar with **no More sheet** — so three of the eight
routes cannot reach him and his phone route is the "Me" page button in
`js/hrm.js`, which is exactly why that button exists. Verified by DRIVING
rather than by reading the pushes: as Abbas the sidebar is
`my-work, gatepass, creative-hub`, the phone bar is `My Work / Gate Pass /
Me`, `renderMePage()` carries the button, and `showPage` sends him to all
six hub pages unredirected (it scopes only `fulfillment`,
`creator_content_ops_lead` and `csr_lead`). **Another worker — Asghar — is
still false**, the same proof Arfat gives for the manager role: the gate is
a list, not a role.

Mustafa took **one word** — the list is the only gate, which is the whole
point of the round that replaced six hardcoded usernames with it. He holds
`manager`, and `showPage` scopes only `fulfillment`, `creator_content_ops_lead`
and `csr_lead`, so nothing redirects him; **Mood Boards needs no separate
grant** (it is reached through the hub tile, and its deep link reads the same
helper), so "all its features" follows from the one edit. **Arfat shares that
`manager` role and gets nothing**, the Sept 2026 rule. Verified by DRIVING
`buildNav()` and `window.openMoreSheet()` as Mustafa in the harness rather
than by reading the pushes: both carry Creative Hub, and Arfat's gate is
still false.

`tests/csr-lead.test.js` had used Mustafa as its "nobody else is affected"
manager, which would now pass whether the gate were a list or role-wide —
exactly the shape that makes a role-wide grant look correct. It uses **Arfat**
for that assertion now, and asserts Mustafa passes beside it.
Still by USERNAME, not a role and not `isOwner()`, matching the
`isMustafa()`-style per-person grants elsewhere. **Ammar's own Claude
session should be told the hub is now visible to him.**

This is a **nav-only** gate — `firestore.rules` already lets any signed-in
user create and read pages, matching how this app handles staged rollouts
elsewhere (Shopify Intel is nav-gated to `isOwner()`, not blocked at the
rules layer). **To roll out to everyone: make `_canSeeCreativeHub()` return
true.** That is the whole change.

`tests/invariants.test.js` guards four things and **each was verified by
breaking it**: all six routes call the helper (drop one → fails at 5), no
route still hardcodes a username (a leftover `session.u==='afnan'` → fails),
the audience is exactly the list recorded above (so widening it shows up in
a diff review rather than slipping through — it is asserted by name, and is
what has to be edited alongside `js/shared.js` each time), and both cross-file
callers keep the `typeof` guard.

**Phase 2 (shipped): `js/boards.js` — Mood Boards, the Milanote half.**
Reached only through the Creative Hub grid (no separate top-level nav
entry) — page ids `boards` (gallery) and `board-canvas` (one board).
Identical TEAM/PRIVATE ownership model and `firestore.rules` pattern to
Notes (`mood_boards` collection, same `ownerUid`/`visibility` read split,
same two-single-field-query merge in `loadBoardsData()`). A board is a
freeform canvas: cards (`image`, `text`, `link`) with independent
x/y/w/h, connector lines between them, and its own pan (`panX`/`panY`)
and `zoom`, all persisted as plain fields on the board doc — no
subcollection, same reasoning as `notes_pages`.

- **Canvas mechanics (vanilla JS/SVG, no library, per the zero-new-deps
  policy):** `.board-world` holds a CSS `translate(panX,panY) scale(zoom)`
  transform; cards are positioned in that same world-coordinate space via
  `left`/`top` in px, and the connector `<svg>` (`#board-conn-layer`) is a
  *sibling inside* `.board-world`, not a separately-transformed overlay —
  so connector `<line>` endpoints are just each card's center in world
  coordinates, no manual pan/zoom math needed to draw them. The only place
  that math is needed is converting a raw pointer event to world
  coordinates (`_boardsScreenToWorld`, used while dragging out a new
  connector) and it's one function, reused everywhere.
- **Drag/resize avoid full rerenders** the same way Notes' block editor
  does — a card's `left`/`top`/`width`/`height` are written directly via
  `el.style` during a pointer-move, with `_boardsRerenderCanvasAndWire()`
  (a full rebuild) reserved for structural changes only (add/delete a
  card, toggle visibility). Dragging a card doesn't lose text-card focus
  or cause flicker for the same cursor-stability reason documented under
  Notes above.
- **Each card has a drag handle strip** (`.board-card-head`) separate from
  its content — dragging always starts from the header, never from the
  body. This avoids the click-vs-drag ambiguity a single draggable+
  editable element would create, and was a deliberate choice over Notion's
  "drag anywhere on the block" feel: image and link cards aren't
  contenteditable at all, so a header-only handle is the one pattern that
  works identically across all three card types.
- **Link cards were manual entry** — you typed the URL, title and
  description yourself. **That shipped as a preview in Sept 2026** with
  exactly the hardening this note demanded; see "Link previews" below.
  The manual form is still there for a card with no URL yet and behind
  "Edit link details".
- **Image cards use the same `uploadToCloudinary()` helper** (`js/shared.js`)
  Notes' image blocks use — real uploaded photos, not placeholders.
- Gallery cards (`_boardGalleryCardHTML`) show a **live scaled-down
  preview** built from the same `cards` array as the real board (position
  + color/image, non-interactively, `transform:scale()`), not a static
  screenshot — so it never goes stale relative to the board's actual
  content.
- The canvas view (`.board-canvas-wrap`) is a `position:fixed;inset:0`
  full-viewport takeover (**`z-index:120`** — see below) rather than living inside the
  normal `#sidebar`/`#main-content` shell — deliberate, a freeform
  pan/zoom canvas needs the room a squeezed content column can't give it.
  This is the first page in the app to do this; the "← Boards" back button
  is the only way out, so don't add a second full-takeover page without
  checking it doesn't strand someone.
  **The z-index is load-bearing and was wrong until Sept 2026.** It shipped
  at `40`, but `.topbar` is `position:sticky; z-index:100` (and
  `.cash-action-bar` is 115) — so the app header painted straight over the
  board's own top bar and every control in it (back, breadcrumbs, title,
  save status, undo/redo, Find, Comments, zoom/Fit/100%, Map, Snap and the
  whole ⋯ menu: share, exports, duplicate, template, sub-board, delete)
  was invisible and unclickable. Nothing looked broken — the canvas, the
  card bar and the minimap all rendered — so it read as "those features
  were never built". Found from a user screenshot, not from testing. Keep
  it above 115 and below 500 (`#bug-report-fab`) so the FAB, toasts and
  the 998+ overlays still surface over the canvas. Anything new that is
  `position:fixed` near the top of the app has to be checked against this.
- **`#bug-report-fab` is fixed at `bottom:20px;right:20px` with
  `z-index:500`**, i.e. above the canvas, so anything parked in that corner
  collides with it. The minimap sits at `bottom:76px` (`136px` on mobile,
  where the FAB moves to `bottom:80px`) for exactly that reason.
- **No separate staged-rollout gate on Mood Boards itself** — it's reached
  only through the Creative Hub tile, which is already `session.u==='afnan'`-
  gated, so gating it again would be redundant. If Notes and Mood Boards
  ever need to open to different audiences (the "independent per category"
  rollout model that was agreed on), give the hub tile itself a per-
  category visibility check in `_HUB_CATEGORIES`/`onHubTileClick`, not a
  second gate inside `js/boards.js`.

### Mood Boards — Stage 1 (Sept 2026)

Afnan shared screenshots of the team's real Milanote boards (Winter Drop
2027: 46 cards, 20 files, viewed at **19% zoom**, organised into labelled
clusters, full of PDF tech packs). A 6-stage roadmap came out of that;
Stage 1 shipped the foundations. The full staged plan lives in a tracking
artifact — ask Afnan for the "Mood Boards Roadmap" link rather than
re-deriving it.

- **Undo/redo is snapshot-based** (`_boardsPushUndo` /
  `_boardsStateSnapshot` / `_boardsApplySnapshot`), not a command/inverse
  pattern: a board is tens of cards, so a JSON clone is cheap and EVERY
  mutation becomes undoable without each one maintaining its own inverse.
  ~~Snapshots cover cards + connectors only~~ — **SUPERSEDED Sept 2026:
  they cover the Unsorted tray too**, because stashing moves data between
  the board and the tray and an undo covering one half produced the same
  card in both places; see "drag anything into Unsorted". Still **not**
  pan/zoom (undoing a
  deliberate pan is more surprising than useful) and **not** typing (the
  browser's own contenteditable undo already handles text inside a card,
  and `_boardsOnKeydown` deliberately does not intercept Ctrl+Z while
  focus is in an input/textarea/contenteditable). A drag or resize pushes
  **one** entry, lazily on the gesture's first `pointermove` — pushing on
  `pointerdown` would leave a no-op entry for every plain click and make
  Ctrl+Z look broken. History resets when a board is opened. **Any new
  mutating action must call `_boardsPushUndo()` before it mutates** — that
  is the whole contract.
- **Board delete is a soft delete** — `deletedAt`/`deletedByName` are set
  on the doc and `loadBoardsData()` splits results into `moodBoards`
  (live) and `_boardsTrash`, with a Trash section in the gallery offering
  Restore / Delete forever. The filter is client-side
  (`all.filter(b=>!b.deletedAt)`) **not** a `where('deletedAt','==',null)`
  query, because boards written before this shipped don't carry the field
  at all and would vanish from such a query. Cards deliberately have **no**
  trash of their own — Ctrl+Z covers them, and a second recovery system
  for a one-keystroke-recoverable action is not worth its complexity.
- **Uploads accept any file, not just images.** `_boardsUploadAny()` posts
  to Cloudinary's `/auto/upload` (shared.js's `uploadToCloudinary()` posts
  to `/image/upload`, which rejects PDFs). It is deliberately local to
  boards.js rather than a widening of the shared helper, since
  `js/shared.js` is a cross-track coordination file. A `file` card shows
  extension / name / size and links to the asset; `_boardsPdfThumbUrl()`
  attempts a page-1 PDF thumbnail through a Cloudinary delivery transform
  and is **best-effort by design** — the `<img>` carries an `onerror` that
  hides it, so an account that can't rasterise PDFs degrades to the plain
  file card rather than a broken image.
- **Transient card fields are `_`-prefixed and stripped before saving**
  (`_boardsCardsForSave`). `_uploading` is the current one: a debounced
  save firing mid-upload would otherwise persist `_uploading:true` and the
  card would reload stuck on "Uploading…" forever. Keep that convention
  for any future per-render flag.
- **Multi-file drops coalesce** — dropping 20 files starts 20 parallel
  uploads, so renders collapse into the next animation frame via
  `_boardsRenderSoon()` and saves ride the normal 900ms autosave debounce
  instead of firing 20 writes.
- **Placement**: `_boardsPlacementPoint()` puts a new card in the middle
  of the current viewport with a 6-step cascade offset. Before Stage 1
  every new card landed on one fixed computed spot, so adding several in a
  row silently stacked them. Double-clicking empty canvas places a note
  exactly where you clicked.
- **Zoom range is 10%–300%** (`_BOARDS_ZOOM_MIN`/`MAX`), widened from the
  original 40%–200% after the 19% screenshots, and zoom is anchored to the
  viewport centre rather than the world origin so zooming out doesn't
  throw the content off-screen. `boardsFitView()` fits all cards on screen.
- **Paste** handles images (always wins, even with a text card focused —
  pasting an image into contenteditable does nothing useful anyway), URLs
  (→ link card, title pre-filled with the hostname) and plain text (→ note
  card). Text pasted **while a card is focused is left entirely alone** —
  that's an ordinary text paste and hijacking it would be infuriating.

### Mood Boards — Stage 2 (Sept 2026)

Arranging tools. Selection became a Set (`_boardsSelection`) rather than
the single `_boardsSelectedCardId` Stage 1 had — that conversion was the
whole point of doing multi-select first, since bulk move/delete/duplicate,
z-order and lock are all the same code for one card or twelve.

- **Marquee was Shift+drag and plain drag panned — REVERSED in Sept 2026**
  at Afnan's request, to match Milanote. See "Drag to select" below for how
  the original worry (a canvas with no scrollbars strands anyone who cannot
  pan) was answered rather than ignored. A plain click on empty canvas that
  doesn't turn into a drag still clears the selection, either way round.
- **Clicking a card that's already part of a multi-selection keeps the
  group** (`_boardsSelectCard`'s early return) — that's what lets you grab
  twelve cards by one of them and drag the lot. Shift/Ctrl-click toggles a
  card in or out.
- **A card's header runs selection on `pointerdown` (via
  `boardsCardDragStart`) and the card wrapper runs it again on `click`.**
  `window.boardsSelectCard` therefore ignores clicks originating inside
  `.board-card-head` — without that guard a shift-click on a header
  toggles twice and cancels itself out. Found by tracing, not in testing;
  don't remove the guard.
- **Z-order is array order** — later in `_editCards` paints on top, since
  cards are absolutely-positioned siblings. "Bring to front" is a reorder
  of that array, so no new persisted field and no migration.
- **Snapping has two mutually exclusive modes.** Snap-to-grid (the `Snap`
  toolbar toggle, `_BOARDS_GRID` = 20 world px) rounds positions; with it
  off, cards align to *each other* — `_boardsAlignDelta` compares the
  dragged card's left/centre/right and top/middle/bottom against every
  other card's and snaps to the nearest within `_BOARDS_SNAP_PX`, drawing
  the guide it snapped to. That threshold is in **screen** px, divided by
  zoom at use, so the catch feels identical at 19% and at 200%. The two
  modes would fight, so grid wins outright when on; **Alt suspends
  snapping entirely** for fine placement. The snap preference is
  per-viewer (`localStorage`), not board data — it shouldn't travel to
  someone else's screen with the board.
- **Copy/cut/paste goes through the SYSTEM clipboard**, as tagged JSON
  (`_BOARDS_CLIP_PREFIX` + the cards). Keeping cards only in a module
  variable would have raised "which clipboard wins on Ctrl+V?" — writing
  to the real clipboard makes it the single source of truth, and a copy
  then survives across tabs, not just between boards in one session.
  `_boardsClipboard` remains as a fallback for browsers that refuse the
  `setData` call. The paste handler checks the prefix **before** its
  URL/plain-text cases.
- **Locked cards** (`c.locked`) can't be dragged, resized, connected or
  deleted, and lose their delete/resize/connect handles — but stay
  selectable, since that's how you unlock them. Bulk delete skips them and
  says how many it kept rather than silently dropping part of the action.
- **Keyboard** (all ignored while focus is in an input/textarea/
  contenteditable, where they belong to the browser): Ctrl+Z / Ctrl+Shift+Z
  / Ctrl+Y, Ctrl+D duplicate, Ctrl+A select all, Esc clear, Delete /
  Backspace delete selection. Ctrl+C/X/V deliberately fall through
  `_boardsOnKeydown` untouched so they reach the real clipboard events.

### Mood Boards — Stage 3 (Sept 2026)

Structure: frames, to-do cards, freeform arrows, colour tags.

- **Frames are a CARD TYPE (`type:'frame'`), not a separate array** — so
  they inherit selection, drag, resize, undo, lock, copy and delete for
  free. The only special-casing is `_boardsRenderOrder()` (frames paint
  first, so they sit behind their contents) and drag. That render order
  also quietly constrains "bring to front" on a frame, which is correct: a
  frame raised above its own cards would hide them.
- **Frame membership is GEOMETRIC, never stored.** `_boardsCardsInFrame()`
  returns whatever currently sits inside the frame, computed at grab time,
  using card *centre* in bounds so a card overhanging an edge still counts.
  The alternative — a `frameId` on every card — means maintaining
  membership on every drag, resize, delete, undo and paste, with orphan
  states to reconcile whenever any of that goes wrong. This has none of
  that bookkeeping, needs no migration, and matches what the user sees.
  Dragging a frame takes its contents; resizing deliberately does not move
  them.
- **A frame's body is `pointer-events:none`; only its header strip and
  resize grip are interactive.** Without that, the frame rectangle would
  swallow panning, marquee-select and clicks on the cards inside it. Still
  true of the title block it wears since Sept 2026 — see "the column,
  rebuilt", where the frame took the column's header, a card count derived
  from that same geometry, and a collapse that has to remember the height
  its membership is measured against.
- **"Columns" from the roadmap shipped as arrange-once actions instead**
  (`boardsStackSelection` / `boardsGridSelection`, plus
  `boardsFrameSelection`). **SUPERSEDED in Sept 2026 — `stack` builds a
  REAL container now**; see "Column is a real container" below for the
  model and for why membership had to live on the child rather than on the
  column. `grid` and `wrapframe` are unchanged. The reasoning recorded here
  at the time (that stored membership fights the membership-free frame
  model) still holds *for frames* — the two containers now answer "what is
  inside me" differently on purpose.
- **Connectors now cover two shapes in one array**: card-bound
  (`{from,to}`, endpoints follow the cards) and freeform
  (`{free:true,x1,y1,x2,y2}`, fixed in world space), either with
  `arrow:true`. Deletion is **by index** (`boardsDeleteConnectorAt`)
  because freeform lines have no card ids to identify them — the old
  from/to deleter was removed rather than left alongside.
- **Line mode** (`_boardsLineMode`, the `↗ Line` button) makes dragging
  empty canvas draw an arrow instead of panning. A mode rather than a
  modifier: it's a deliberate "now I'm annotating" action, and it leaves
  Shift free for marquee.
- **`_boardsCloneCards` deep-clones via JSON.** It used to copy key by
  key, which was fine until to-do cards arrived carrying an `items` array
  — a shallow copy left the duplicate sharing that array with the
  original, so ticking a box on one ticked it on both.
- To-do item text is hydrated with `textContent` after render, exactly
  like text cards and Notes' blocks — same stored-XSS boundary, same rule:
  never interpolate user text into the HTML string.

### Mood Boards — Stage 4 (Sept 2026)

Scale: nesting, search, gallery tools, minimap, templates. This is the
stage that makes forty boards usable rather than eight.

- **Nesting needs BOTH halves to agree.** A board is treated as nested
  only when the child doc carries `parentId` *and* the parent board still
  holds a `board`-type card pointing at it (`_boardsNestedIds`). Fail
  either test — the link card was deleted, the parent was trashed, the
  parent isn't readable by this viewer — and the child surfaces back in
  the gallery at root level. Nothing is written to reconcile that; it is
  derived on read from boards already in memory. The alternative (clearing
  `parentId` when a link card is deleted) puts a Firestore write inside an
  undoable action and leaves an unreachable document whenever any part of
  it fails. **There is no way to lose a board by deleting a card.**
  `_boardsAncestors` walks the chain with a visited-set guard — a cycle is
  only reachable by hand-editing Firestore, but an infinite loop in the
  topbar render would take the page down.
- **A sub-board is a card type** (`type:'board'`, holding `boardId`), so
  it inherits drag/resize/select/undo/lock/delete like frames do. Its
  title is read **live** from `moodBoards` at render time — renaming a
  child updates every card pointing at it — with the stored `boardTitle`
  only a fallback for a board this viewer can't read. Creating one writes
  two things (the child doc, then the link card), so the save is flushed
  immediately rather than left to the 900ms debounce.
- **Back climbs one level** (`boardsBack` → parent board, else the
  gallery), matching the Notes rule. Breadcrumbs render only on a nested
  board — on a root board the trail would just repeat the back button.
- **Duplicate remaps connectors and drops sub-board links.**
  `_boardsCloneCards` mints new card ids but doesn't report them, so
  `_boardsDuplicatePayload` builds the id map and rewrites card-bound
  connectors through it (freeform lines carry world coordinates and need
  no remapping). Board-link cards are deliberately **not** copied — the
  alternatives are a copy that shares the original's children or a
  recursive multi-document copy with its own half-failed states — and the
  user is told how many were skipped rather than it happening silently.
- **A template is an ordinary board with `isTemplate:true`** — still
  openable and editable, just listed in its own gallery section with a
  "Use template" button that is the duplicate above under a clearer name.
  No separate collection, no migration.
- **Search covers card text, not just titles**, and runs over every live
  board including nested ones — `loadBoardsData` already reads whole
  documents, so the card text is in memory and this costs nothing extra.
  `_boardsCardText` is the single definition of "what text is in this
  card", shared by the gallery search and the in-canvas Find bar so the
  two can never disagree. Gallery search uses the debounced-input +
  refocus-after-rerender pattern from `fabInvSetSearch`; the Find bar does
  **not** rerender at all — it toggles `.found`/`.found-current` classes
  on existing elements, and jumping between matches **pans without
  changing zoom** (someone searching at 19% is looking at the whole board
  on purpose). Ctrl+F is intercepted on the canvas: every card is in the
  DOM at once, so the native find would "scroll" to a card sitting off in
  world space where nobody can see it.
- **The minimap is derived, not a snapshot** — built from the same `cards`
  array each structural render, so it cannot go stale. The viewport
  rectangle is updated by `_boardsApplyTransform`, i.e. on every pan and
  zoom, for the cost of four style writes. Dragging on it pans. On/off is
  `localStorage`, per-viewer, like the snap preference.
- **The board "⋯" menu is always in the DOM and only its display is
  toggled.** A full `_boardsRenderCanvasAndWire()` to open a menu would
  rebuild every card and redraw every connector on a 46-card board just to
  show five buttons. Its outside-click closer is registered once at load,
  like the paste/keydown handlers — a listener added during render would
  pile up, since the canvas DOM is replaced each time.
- **Recently-opened lives in `localStorage`** (`groovy-boards-recent`),
  never on the doc: it is about this person on this device, and storing it
  on the board would mean a write on every open and everyone's history
  overwriting everyone else's. The strip hides itself below two entries —
  a shortcut list of one is noise.

### Mood Boards — Stage 5 (Sept 2026)

Getting a board out of the app: PNG, PDF, and deep links to one card.

- **One renderer feeds both exports.** `_boardsRenderExportCanvas()` draws
  the whole board onto a 2D canvas; the PNG *is* that canvas, and the PDF
  is that canvas as a JPEG placed on an A4 page by the print engine. Two
  renderers would drift apart the first time a card type changed.
- **The board is drawn by hand, not rasterised from the DOM.**
  html2canvas and friends are a dependency, and this module has held the
  zero-new-deps line since Stage 1. Hand-drawing also decouples the export
  from the viewport — it always covers the whole board at a capped
  resolution (`_BOARDS_EXPORT_MAX_PX`), whatever the screen was showing.
  Colours and the font stack are read off the live CSS
  (`_boardsCssVar` / `getComputedStyle`) rather than duplicated here, so a
  palette change can't leave the exporter behind.
- **CORS is the whole risk in a canvas export.** An `<img>` drawn onto a
  canvas taints it unless the host allows cross-origin reads, and a
  tainted canvas refuses `toBlob`/`toDataURL` outright — the export would
  fail entirely, not partially. Every image loads with
  `crossOrigin='anonymous'`; one that fails is drawn as an "image
  unavailable" placeholder and counted, so a single un-CORS-able picture
  costs that one card instead of the export. **Cloudinary's CORS headers
  could not be verified from the build sandbox** (~~it cannot reach
  `res.cloudinary.com` at all~~ *SUPERSEDED 29 Sept 2026: `res.cloudinary.com` answers from a
  session — `/` gave 404 from the origin, `server: Cloudinary`; the headers on a real picture
  URL were not fetched, so this stays unverified*) — if exports come back with grey boxes
  where photos should be, that is what to check first, not the drawing
  code.
- **PDF goes through `js/print-engine.js`**, per the standing rule that no
  new print feature calls jsPDF directly — a `mood-board` variant was
  added to the engine (`known`, `_PRINT_DOC_LABELS`,
  `_PRINT_URDU_DEFAULTS` → `minimal`, `_VARIANTS`, `_renderMoodBoard`).
  **Known trade-off:** the engine builds every document A4 *portrait*, so
  a wide board scales down hard. The card index below the picture is what
  keeps the PDF useful (and searchable) at that size; per-type landscape
  would mean changing the shared `new jsPDF(...)` call in `printDocument`
  and was deliberately not done for one variant.
- **Deep links are the app's first and only URL routing**, and they stay
  entirely inside `boards.js`: `#board=<id>[&card=<id>]`, consumed after
  `startApp` (a link opened cold, once auth has resolved) and on
  `hashchange` (a link pasted into an open tab). `startApp` is *wrapped*,
  the same wrap-the-global pattern `__bootApp` already uses for
  `showPage`, rather than editing `js/auth.js` or `js/shared.js` — both
  cross-track files. Nothing else in the app has to learn about URLs.
- **A card link zooms in if it has to.** Landing at 19% would show a
  speck, so `_boardsFocusCard` raises zoom to 80% when it is below 50%,
  centres the card, selects it and flashes it briefly.
- **The deep link is gated on `session.u==='afnan'` too** — it is
  navigation, and it must not be a side door into a module whose nav is
  still Afnan-only. That makes **six** checks to
  remove at rollout (four in `js/shared.js`, one in `js/hrm.js`, plus
  `_boardsConsumeDeepLink` in `js/boards.js` — **six**, and the last is
  written inverted as `session.u!=='afnan'`).

### Mood Boards — Stage 6 (Sept 2026): collaboration

The stage the roadmap flagged as an architecture change. Live sync,
presence, comments, per-board sharing, per-board activity.

**The one policy change: a TEAM board is now editable by anyone signed
in.** It used to be editable only by whoever created it (plus app
owners), which made live editing, presence and comments pointless —
there could never be a second editor. PRIVATE is unchanged (owner only),
plus anyone the board is explicitly shared with. DELETE stays
owner-only, so nobody can bin a team board. `_boardsCanEdit()` and
`firestore.rules` mirror each other exactly; change both or neither.

- **The `cards` array stays on the board document.** Moving to a
  per-card subcollection is the textbook answer and was rejected on
  purpose: it means rewriting load, save, undo, export and the gallery
  previews plus a migration, to solve a problem two people on one board
  do not have. What the array *did* need was a save that cannot eat
  someone else's work.
- **Saving is a `runTransaction` that merges against the SERVER's array**,
  not against whatever this tab holds. Cards this session changed are
  written; every card it did not touch keeps the server's version — so a
  colleague's move survives our save even if their update never reached
  us. Which cards we changed is **derived, not tracked**: `_boardsBase`
  holds a JSON snapshot of the cards as the server last had them and
  `_boardsLocalChanges()` diffs against it. No mutation site anywhere in
  the file has to remember to mark itself dirty — the one thing that
  would certainly rot.
- **Offline falls back to the old queued `updateDoc`.** Transactions need
  connectivity; this is an installed PWA on phones. Offline you get
  pre-Stage-6 behaviour (last-writer-wins) rather than a refusal to save.
- **A remote update never lands mid-gesture.** `onSnapshot` merges are
  parked while a pointer gesture is in flight or focus is inside a card,
  and applied the moment that stops (plus a 2s safety flush). Without
  that, a remote update yanks the card out from under the pointer or
  resets the caret mid-word. The gesture flag is set once at the document
  level rather than inside all six drag/resize/pan/marquee/line/minimap
  handlers — one of them would eventually be added without it.
- **Pan and zoom are never taken from a remote update.** They stay on the
  document so a board opens where it was left, but applying someone
  else's pan to your open canvas is motion sickness, not collaboration.
- **A save in flight is guarded on the board id it belongs to.** Leaving
  a board flushes its save and immediately opens the next one, so the
  write can resolve when `_editBoard` is already a different board;
  adopting that result as the new board's baseline would mark every one
  of its cards as locally edited and the next save would overwrite a
  colleague's concurrent change. Everything after the await checks
  `savingId`.
- **Presence is Firestore, not RTDB** (`mood_boards/{id}/presence/{uid}`,
  25s heartbeat). RTDB would have meant importing client write functions
  the app deliberately does not have and republishing
  `database.rules.json`, whose `".write": false` is a security property
  worth keeping. A crashed tab never deletes its row, so **staleness**
  decides presence (70s ≈ three missed beats), not the row existing.
  Heartbeats live in their own subcollection so they never touch the
  board document and never wake everyone's merge logic.
- **Sharing is by AUTH EMAIL, not uid** (`sharedWith: ['x@groovy.op']`).
  Rules can read `request.auth.token.email` directly, and nothing in this
  app maps a username to a Firebase uid without a directory it does not
  have. The client adds a third single-field query
  (`where('sharedWith','array-contains',myEmail)`), one per read clause,
  keeping the "provably safe, no composite index" discipline.
- **Sub-collection rules check the parent board with `get()`**, not a bare
  `signedIn()` — a PRIVATE board's comments, activity and presence are no
  more readable than the board itself. `get()` results are cached per rule
  evaluation and these collections are low-volume, so it is one extra
  document read per request.
- **The activity feed is append-only** (`allow update, delete: if false`),
  same principle as `fabric_movements`, and records discrete actions only
  — never a drag, which would be noise and a write per pointer-up.
- **Comment bodies are hydrated with `textContent`** after the structure
  renders, exactly like text cards, to-do items and Notes' blocks. Same
  stored-XSS boundary, same rule: never interpolate someone else's text
  into an HTML string.
- **`onSnapshot` had to be bridged onto `window` in `index.html`** (the
  cross-track file) — one name added to the Firestore import and the
  `Object.assign`. Everything else stays inside `js/boards.js`; leaving
  the canvas by any route tears the four listeners down through a
  `showPage` wrap, the same pattern `__bootApp` uses.
- **Collaboration cannot actually be exercised until the module is rolled
  out** past the Afnan-only nav gate — there is no second person who can
  reach a board. The code degrades cleanly either way: with no
  `onSnapshot` bridged (an old cached `index.html`, say) every listener is
  skipped and the board behaves exactly as it did in Stage 5.

### Mood Boards — Stage 7 (Sept 2026): the phone

Afnan tested on a phone and **the canvas did not move at all**. Verified
from code rather than guessed: there was no touch handling anywhere in the
project — no `touch-action`, no pinch handler, no gesture code of any kind.
The canvas runs entirely on pointer events, and without `touch-action:none`
the browser claims a touch for its own scroll/zoom before those events ever
form a usable stream. **Confirmed fixed on the real device.**

- **`touch-action:none` on `.board-stage`** hands every touch to our
  handlers. Scrollable descendants (`.board-text-body`, `.board-todo-body`,
  `.board-rail`) declare their own `touch-action`, which works because the
  spec's ancestor walk stops at the element that implements the gesture.
- **Pinch-zoom** is the debt `touch-action:none` incurs. Pointer tracking is
  **document-level and capture-phase** on purpose: once a gesture calls
  `setPointerCapture`, that pointer retargets to the capturing element but
  still propagates through `document`, so this sees every finger no matter
  which handler owns the first one. The single-pointer pan, card drag and
  resize all bail while `_boardsPinch` is live.
- **Zoom detents** (`_boardsPinchZoom`): a pinch that starts below 100%
  **stops dead at 100% with a buzz** — 100% is where a board is meant to be
  read and you should be able to land on it exactly. Lift and pinch again
  and the gesture is in **micro mode**: the same finger travel buys a third
  of the zoom (`_BOARDS_MICRO_GAIN` = 0.34), so 100–200% is placeable
  rather than something you shoot past, capped at `_BOARDS_ZOOM_TOUCH_MAX`
  (200%) with a second buzz. **Pinching back IN is never geared down.**
  `navigator.vibrate` is Android-only; iOS Safari has no Vibration API and
  silently does nothing, which is the right degradation — the detent still
  holds, you just don't feel it.
- **Rotation** (`_boardsOnViewportChange`) holds the centre of the viewport
  still. Crossing the phone breakpoint re-renders rather than nudging the
  transform, since the minimap and rail layout change with it.
- **Double-tap places a note** where you tapped. `dblclick` is not reliable
  once the browser's own double-tap gesture is gone, so taps are paired
  explicitly (300ms, 28px). Mouse and touch both route through
  `_boardsAddNoteAt`.
- **`100dvh`, not `inset:0`.** Reported after the first fix shipped: the
  page behind the canvas still scrolled, with a scrollbar down the side and
  the board's top bar sliding off. `inset:0` sizes to the **layout**
  viewport, which on Android counts the browser UI. `.board-canvas-wrap` is
  now `height:100dvh` (100vh fallback first) and `body`/`html` carry
  `.board-fullscreen` (`overflow:hidden`) while the canvas is open. The
  viewport meta carries `viewport-fit=cover` and
  `interactive-widget=resizes-content`. **Anything else that goes
  full-viewport in this app must do the same — `100vh` is a lie on a
  phone.**
- **The minimap is gone on phones, and so is the Map button** — not left as
  a toggle that does nothing. It was a smudge parked between the docked rail
  and the bug FAB. Milanote's phone view has no equivalent. Desktop is
  unchanged. `_boardsIsPhone()` (a `matchMedia('(max-width:560px)')` check)
  is the single place that decides.
- **Fit / 100% / Snap move into the ⋯ menu** at phone width — the top bar
  wrapped onto two rows and ate ~150px of a canvas that is the whole point
  of the page.
### Mood Boards — click/double-click, the delete ✕, and Unsorted (Sept 2026)

Three things Afnan asked for in one round. The first two were bugs.

- **One click selects and moves; a double click edits.** Card bodies used to
  be `contenteditable` permanently, so a single click dropped a caret in and
  a card could only be moved by its header strip. Now the markup ships
  `contenteditable="false"` and exactly ONE element is switched on at a time
  (`_boardsEditingEl`, `window.boardsBeginEdit`). That single-element rule is
  what keeps the rest simple: `_boardsIsEditableFocus()` and every keyboard
  shortcut work unchanged, and `boardsCardDragStart` has one thing to check
  before deciding a press is a grab rather than a text selection. The caret
  is placed from the double-click coordinates via `caretRangeFromPoint`, not
  at the start — anything else feels broken on a long note. **Escape is read
  BEFORE the editable-focus bail** in `_boardsOnKeydown`, or it would be
  handed to the browser and do nothing. Leaving by clicking elsewhere is one
  document-level capture listener registered at load (not per render, which
  would stack), excluding `.board-fmt` — the formatting bar already
  `preventDefault`s its own mousedown to hold the selection. **Every card
  body now drags** except `link`, which is three form fields. A brand-new
  note or to-do item opens straight into edit mode.
- **The delete ✕ never worked, on any card.** It sits inside a header whose
  `onpointerdown` starts a drag and calls `setPointerCapture`; once the
  header captures the pointer, the following `click` is retargeted to the
  header and the button's own `onclick` never runs. The card-name span and
  the comment badge already carried `onpointerdown="event.stopPropagation()"`
  for exactly this reason — the two delete buttons (card and frame) were
  simply missed. **Anything clickable inside a drag handle needs that
  guard.**
- **Unsorted tray** — Milanote's holding pen, per board. `b.unsorted`, a
  plain array on the board document like `cards`; no subcollection, no
  migration, and a board written before this has an empty tray. Open/closed
  is per VIEWER (`localStorage`), never board data — same rule as the
  minimap and snap. A tray item is never edited in place, only added,
  removed or turned into a card, which is what lets the array be saved
  whole (in `head`, beside title and pan/zoom) instead of merged item by
  item; the remote merge adopts the server's copy unless something local is
  still uploading. **Dragging out is pointer-based, not HTML5 drag** — the
  stage already reads a native drag as "files from the desktop" (see
  `_boardsInternalDrag`) and the canvas runs on pointer events throughout.
  Dropping files ON the tray collects them; dropping on the canvas still
  places them. **PASTE ALWAYS COLLECTS NOW (Sept 2026)** — this line used to
  say "only while the tray is OPEN"; see "Paste always collects" below for
  the reversal and for how the objection that rule protected is answered.
  "Move to Unsorted" on the card menu is the reverse
  of dragging one out. ~~frames and sub-board links are excluded (a frame
  has no content of its own, a board link belongs with its parent)~~ —
  **SUPERSEDED Sept 2026: a frame and a column both go now, carrying their
  contents, and a card can be DRAGGED onto the tray rather than only sent
  there from a menu**; only a board link is still refused, and the item
  carries the whole card rather than a summary that turned a to-do into an
  empty note. See "drag anything into Unsorted". Labels are
  hydrated with `textContent` like every other user string in this file.

### Mood Boards — a to-do item can be double-clicked (Sept 2026)

Afnan, with the item circled: double-clicking a to-do did nothing. **The
handler was there the whole time and had never once run** — the fifth
appearance of one bug.

The to-do body is a drag surface, `boardsCardDragStart` calls
`setPointerCapture`, and **a captured pointer RETARGETS the following
`click` and `dblclick` to the CAPTURING element**. A note and a heading
survive that because their `ondblclick` sits on the very element holding
the drag handler; an item's sits on a **descendant**, so the dblclick went
to the body and the item's own handler was never reached. Exactly the table
cell. The checkbox and the remove button in the same row already carried
`onpointerdown="event.stopPropagation()"`; the text was missed.

The cost was recorded as: ~~a to-do card drags by its header strip and the
padding around its rows, not by the item text, just as a table drags by its
chrome.~~ **THAT COST WAS THE NEXT BUG, and this whole section is
SUPERSEDED** — the header strip became an inert overlay two rounds later,
so "drags by its header strip" stopped being true and the guard below was
all that was left holding the card still. Afnan reported it as *"to do not
moving properly"*; see **"to do not moving properly", and the guard that
caused it** above. The guard is gone from the item text, and the capture
that made it necessary is deferred past the drag threshold instead.

~~`tests/invariants.test.js` generalises it: every tag carrying an
`ondblclick` must either BE the drag element or stop pointerdown itself.~~
**Also superseded** — that rule's premise was the eager capture. The
invariant now guards the mechanism (the capture must come after the
threshold), which is what makes all five occurrences impossible at once
rather than patching the sixth.

### Mood Boards — the panel counts are red (Sept 2026)

Afnan, from a screenshot with both circled: the "1" beside Boards should
read as a count, not as part of the label. All three counts paint
**`--count-accent`** now — the two panel tabs (`.board-tray-tabn`), the
collapsed rail (`.board-tray-reopen-n`) and the top bar's Boards button,
whose count was bare text and is the same span now.

**THE TOKEN DELIBERATELY DOES NOT INVERT FOR DARK MODE**, unlike every
other accent in `:root`, and that is the whole point. A tab and the Boards
button are transparent over `--surface` when idle and a **`var(--dark)`
chip when `.on`** — and `--dark` inverts. So the count sits on FOUR
backgrounds, and a colour that flips with the theme is wrong on half of
them. `--accent-urgent` was the obvious choice and is one of those.
Measured on all four:

| | light surface | light chip | dark surface | dark chip |
|---|---|---|---|---|
| `#DC2626` | 4.83 | 4.35 | 3.70 | 4.13 |
| `--accent-urgent` light `#7B1F2A` | 10.1 | **2.07** | **1.76** | 8.66 |
| `--accent-urgent` dark `#F2A0A8` | **2.03** | 10.4 | 8.83 | **1.73** |

Each `--accent-urgent` value is invisible on the chip in the theme it
belongs to. `#DC2626` is the app's existing literal red and the only one
that reads everywhere. **Do not "fix" this by adding a dark override.**

Verified in the browser, not on paper: putting `#7B1F2A` in fails
`smoke-layout` naming `board-tray-tabn` at **2.07** — the same number the
arithmetic gives.

**`tests/smoke-layout.js` gained "Home's top bar".** Neither existing
top-bar fragment is on Home, so the Boards button — the control in the
screenshot, and the only route to the panel — had never been measured or
hit-tested at all. Verified by breaking it. `tests/boards.test.js` holds
the markup half, since no logic suite can see a colour: both counts must
be a span carrying the class, so a future edit cannot quietly put the
number back as bare text and lose the red.

**The CACHE_VERSION collision, again, in its benign shape.** Ammar's track
had landed at `v114` while this sat at `v111`; the merge was clean and
`sw.js` came through from their side untouched. The merge is new bytes on
both sides, so it went to **`v115`** — checked against the CURRENT
`origin/main`, not the commit this started from, which is the half that
keeps getting missed.

### Mood Boards — Home drops Unsorted, and a board drags back off (Sept 2026)

Afnan, with the arrow drawn from the canvas to the panel: *"there is no need
for unsorted function in home, and there there should be a function to drag
and drop board in board tab as well and there should be a motion to it."*

**HOME HAS NO UNSORTED.** Home is the board OF boards: the panel there
manages boards, and a scratch shelf for pasted images beside it was a
second, unrelated thing wearing the same chrome. The tab strip went with it
— a header carrying one tab says nothing — so **`_boardsTrayTab`, its setter
and its `localStorage` key are DELETED**, and the `.board-tray-tab` CSS with
them, rather than left behind as a flag nothing reads. Off Home the Unsorted
tray is untouched.

- **The consequence that had to be answered, not shrugged off: paste
  COLLECTS**, and on Home there is now nowhere to collect into. So **on Home
  a paste PLACES** — what it did before the tray existed — through
  `_boardsPlaceText`, pulled out of the right-click paste so the two cannot
  drift apart.
- **Anything already collected into a Home tray would be stranded** — saved
  on the document, reachable from nowhere. Nothing is rewritten on open to
  tidy that up (a write on a read path is the discipline this module holds
  against); the panel **says so, once**, with a button that places them, and
  it is gone for good after.
- `_boardsHomeFirstRun` un-collapses the panel now instead of switching a
  tab, still by assigning the field rather than calling `_boardsSetHomePanel`
  — a first-run nudge, not a setting.

**DRAGGING A BOARD CARD ONTO THE PANEL TAKES IT OFF HOME.** It is the **same
action as the ✕** — `window.boardsDeleteCard`, which on Home already means
"take it off Home and leave the board alone" — not a second unlink path
beside it; two of those is how the trash entry, the toast and the sub-board
wording would eventually disagree. **Only a lone board card qualifies**
(`_boardsUnplaceDrag`): a mixed multi-selection dropped there would have to
decide what to do with the cards in it that are not boards, and "some of
that did something" is worse than not offering the gesture.

**The undo is the fiddly part.** The card drag pushes its own entry on the
first `pointermove` and `boardsDeleteCard` pushes another, so a naive
version leaves **two** — Ctrl+Z putting the card back where it was *dropped*
and needing a second press to undo the move. The drop restores the cards to
where the gesture started and **pops the drag's own snapshot** before
deleting, so there is exactly one entry and it restores the card exactly
where it was.

**Motion**, both driven by a class the JS already sets, so nothing animates
on a timer that could be left running:

- **`.board-tray.panel-drop`** while a board card is held over the panel —
  deliberately the same dashed outline `.board-stage.tray-target` uses for
  the other direction, so there is **one drop-target look both ways round**.
  It is also what teaches the gesture: nothing else on screen says the panel
  takes a drop.
- **`.board-panel-row.flash`** on the row whose board just arrived or left,
  so the thing that changed is findable in a list of forty. **One-shot:**
  `_boardsPanelFlash` is consumed by the render that paints it, the way
  `_boardsNextPlacement` is, so it cannot repeat. Placing flashes too.
- Both suppressed under `prefers-reduced-motion`.

**The new gesture is DRIVEN in the test, not grepped** —
`boardsCardDragStart`, a `pointermove` to make it a drag rather than a
click, then a `pointerup` over a panel given a real rect (the harness's
default has no `right`/`bottom`) — because the whole thing lives in that
handler's closure. Verified by breaking each half: neutering the hit test
fails "the card is gone from Home", dropping the undo pop fails "one undo
entry, not two" (got 2), dropping the origins restore fails "exactly where
it started" (got 940,360), and leaving the flash flag set fails both
one-shot assertions. **The six tests that encoded the old two-tab behaviour
were rewritten to the new one rather than deleted.**

### Mood Boards — a board card IS the board’s picture (Sept 2026)

Afnan: *"on home max zoom out is 40%, while the way the board looks visually
on home we need to change that, it should be visually powerful."* A specimen
canvas was published with four options (the type-scale precedent); **he
picked A, the cover tile.**

**Home’s zoom floor is 40%** (`_BOARDS_HOME_ZOOM_MIN`). Home holds board
cards and nothing else, and a board card is something you READ; an ordinary
board holds tech packs you legitimately want to see all of at once, which is
what 25% is for. `_boardsClampZoom` stays THE one enforcement point and now
reads `_boardsZoomFloor()`, **the only thing that touches
`_BOARDS_ZOOM_MIN`** — a test counts the references so nothing can read the
constant and skip the Home branch. It also puts Home entirely inside the
`mid` LOD band, so a board card there is never drawn in `far`.

- **A live bug the test found:** the board OPEN path clamped **inside the
  object literal it was building**, so `_editBoard` was still the PREVIOUS
  board when the floor was read and a Home saved below 40% came back at 25%.
  Clamped after the assignment now.
- **A test-only hazard, hit twice:** two `_pending` blocks that each set up
  state and then await overwrite each other (every body runs to its first
  await at push time) — **and so does synchronous code that touches
  `_editBoard` while one of them is mid-await.** Both opens are sequenced in
  one block; the synchronous clamp checks get their own `loadApp`.

**THE CARD.** It was 200×124 of grey chrome — type label, truncated title,
count, button, identical for every board — while the board already stored a
**cover picture**, a **colour** and an **icon or letter** that only the
Boards panel ever drew. The same board was read by picture on the right and
as grey text on the left. **That was the gap, not the size.** 240×180 now:
cover full bleed, or the colour carrying its glyph, name on a scrim.
**Nothing new is stored and nothing migrates.**

- **ONE decision about what a board looks like.** `_boardsFaceOf(b)` returns
  `{cover,color,glyph}` and the gallery tile, the panel row and the card all
  read it. Three copies of "cover, then icon, then first letter" would
  disagree the first time one learned something. `_boardsCountFiles` is the
  same tidy-up — it had two identical copies and this needed a third.
- **The header OVERLAYS the picture** rather than taking a row — a 28px grey
  strip above the cover is exactly the chrome this replaces. It stays in the
  DOM (drag handle, card name, delete ✕) as a transparent bar with a soft
  gradient. Only `.type-board` is touched.
- **THE SCRIM IS A SOLID FLOOR, NOT A FADE, AND THE PROBE SETTLED THAT.**
  The first cut was a gradient to transparent; `smoke-layout` reported white
  ink at **1:1** in light mode. Tempting to dismiss as a probe limitation —
  a gradient has no `backgroundColor` to read — but there was a real bug
  under it: **a board with no colour falls back to `var(--soft)`, `#EFEFEF`
  in light mode**, and a cover photograph can be just as light. The band
  carries an opaque `background-color` now, the gradient only deepens its
  foot, and the top edge is softened with a `box-shadow` instead of
  transparency. **A literal white ink is correct here because the scrim
  under it is literal too.**
- **Double-click opens the board**, with the handler on the very element
  carrying the drag handler — a descendant would be retargeted away by the
  pointer capture, the bug this file has now found five times. The Open pill
  stays rather than being removed.
- **Existing cards are NOT resized on open** — a write on a read path is
  what this module refuses. `_BOARDS_MIN_BODY_H.board` 78 → **124**, so the
  render grows an old 200×124 card to fit its own name, no migration.
- At `far` the whole scrim goes: the picture is what tells boards apart at
  that zoom, which is the entire reason the card became one.
- **The `smoke-layout` fragment swaps the covers for a solid WHITE image**,
  so a scrim that ever fades back to transparent reads as white-on-white.
  Verified both ways, as are the cover-URL guard and the `ondblclick`
  placement.

### Mood Boards — the Board tool drags, and the drop point survives (Sept 2026)

Afnan, with the Board tool circled in the rail and an arrow drawn onto the
canvas: *"drag and drop funtion for board from side task bar as well in home
+ in board as well"*.

**`add:board` was the one content tool without `drag:true`.** Every other
placing tool has had drag-to-place since M6. It places a card like the rest;
it just mints the board behind it first, and the drop point survives that
because `boardsAddChildBoard` consumes `_boardsPlacementPoint()` **before**
its first `await`. One flag covers both halves of the ask — `_boardsRailItems`
has no Home branch, so the rail is identical on Home and on a board, and on
Home the same action already means "a NEW board, not a sub-board".

**The three tools still click-only are the three that PLACE nothing**: `line`
is a mode, `imagepanel` and `file` open a picker. The comment above
`_BOARDS_RAIL_MAIN` used to claim every entry carried `drag:true`, which was
never true; it says which do not and why now.

**A LIVE BUG FOUND WHILE CHECKING, and it is the bigger half.**
`_boardsCtxWorld` is set when the right-click menu **opens** and is never
cleared when it closes, and `_boardsCtxRun`'s `place()` overwrites
`_boardsNextPlacement` from it. The rail's **click** path cleared it; the
**drag** path was missed. So after ONE right-click anywhere on the canvas,
**every rail drag landed its card at that stale point** instead of under the
pointer — live since M6, and invisible unless you happen to right-click
first. Measured before the fix: a drop at (300,300) landed at
**(-1089,-1039)**.

### Mood Boards — the bin fills up (Sept 2026)

Afnan, with the Trash circled: the number darkens as the count rises — white
through a gradient of phases to red — and at 30 the bin animates to ask to be
emptied, with an option inside it to ignore that for 24 hours.

- **FOUR DISCRETE PHASES, not a colour interpolated per count.** Each phase
  is a class, so `tests/smoke-layout.js` can render it and MEASURE its
  contrast in both themes; a per-count colour could only ever be
  spot-checked. `_boardsTrashPhase` is the single definition, so the badge,
  the panel and the tests cannot disagree about "nearly full". Bands are
  1–9 (the badge exactly as it was) / 10–19 / 20–29 / 30+.
- **THE INK INVERTS, and here that is right rather than a violation.** The
  badge chip is `var(--red)`, which inverts — near-black in light, near
  **white** in dark — so this ink has exactly ONE background and a fixed ramp
  would be correct in one theme and invisible in the other. That is the
  opposite of `--count-accent`'s case, which sits on four backgrounds and
  therefore must NOT invert. Measured against the chip it actually sits on:
  **15.11 / 9.75 / 6.55** in light, **7.28 / 5.47 / 4.92** in dark.
- **What that means for the ask as written:** "starts with white" is
  literally true in LIGHT mode, where the chip is black. In dark the chip is
  near-white, so the ramp starts near-black and runs to red — the same
  journey, inverted with the chip under it. A literal white start would be
  invisible at count 1 in dark, which is the failure this file keeps
  recording.
- **The shake is on the BUTTON, not the badge** — it is the bin that should
  catch the eye, and a 15px chip twitching alone reads as a rendering fault
  rather than a prompt. It runs off a class the paint sets, so nothing
  animates on a timer that could be left running, and it stops the moment
  the count drops (restoring a card is enough — `_boardsTrashLive` is
  derived, so nothing is written) or the snooze is taken.
- **The snooze is per VIEWER and per BOARD**, in `localStorage`, the rule the
  minimap, snap and the tray's open state already follow. It is about this
  person being nagged on this board, so it must never travel to someone
  else's screen, and one global snooze would silence a board you have not
  looked at. Expired entries are pruned on write, so the key cannot grow.
- **While snoozed the strip still SHOWS**, saying until when — hiding it
  would leave no way back. It states the **count** rather than "the trash is
  full", because 30 is a nudge and not a limit: nothing stops working at it,
  and a message implying otherwise would be a lie.

**`_boardsTrashAlarm` is extracted from the painting for the same reason
`_boardsPreviewBackdrop` was:** the node harness's `querySelector` returns
`null`, so `_boardsPaintTrashCount` bails there and no logic suite can reach
the decision through it. **The DOM toggle itself is held by neither suite** —
the colours are smoke-layout's, the boundaries and the snooze are
boards.test.js's — and both comments say so rather than implying coverage.

Verified both ways: moving the threshold to 25 fails four assertions by name,
dropping the snooze from the alarm fails "taking it silences the alarm",
dropping the prune fails with `old,b1`, and putting a near-chip colour into
the dark ramp fails the new fragment at **1.09:1** naming
`board-rail-badge fill-3`. **Nobody has seen the shake or the ramp on a real
screen** — the sandbox cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].

### Mood Boards — the rail, sized to Milanote's, and it colours on hover (Sept 2026)

Afnan, with our rail circled on a 1080p screen: *"study the left tool bar
its too small, hard to see animations and small texts … increase each
icon size by 30%"*, then with Milanote's beside it: *"study milanote the
size is perfect, look at the icons, the text size"*, and *"it uses colors
and animation when you hover on each icon"*.

**Milanote's numbers were READ OFF HIS SCREENSHOT, not visited** (the
sandbox cannot reach Milanote): a ~68px rail, ~24px icons, ~12px labels,
one tool every ~62px. Ours was 17px icons, 11px labels and a 48px pitch.
Now, on a tall enough screen: **92px rail, 74px buttons, 22px icons, 13px
labels, a 61px pitch** — the +30% he asked for, landing on Milanote's
pitch.

- **TWO TIERS BY VIEWPORT HEIGHT, and the threshold is measured.** The
  large rail's natural height is **808px** (twelve tools: Milanote has
  eleven, we carry Fit), and the rail check in `tests/smoke-layout.js`
  says Trash must never scroll off. The board canvas loses only its own
  **50px** top bar (measured — it is a fixed takeover, so the app bar is
  not above it), so the large tier applies at `min-height:880px` of
  viewport and a shorter screen keeps the compact rail. In practice:
  **1080p gets the large rail; a 1440×900 laptop (~790px of viewport) and
  a 768px laptop keep the compact one.** The compact rail's own natural
  height is 623px, unchanged. **Phones are excluded outright** — the tier
  is `(min-width:561px) and (min-height:…)` — because the phone dock's
  height is the number the whole bottom stack is built off.
- **THE HOVER TILE CHANGES NO LAYOUT.** Each tool's icon fills a coloured
  tile with a white glyph, lifts 1px and grows 6% on hover; the tile is
  the svg's own `padding:5px` cancelled by `margin:-5px`, so it paints
  into the button's padding and the pitch is what it was on both tiers.
  Colours are `--tool-*` tokens, one per tool, **declared once and never
  redefined for dark mode** — the ink on them is literal white, so the
  tile is literal too (the `--count-accent` rule). Every tile measured
  ≥ **3.19:1** under white (Note is the palest). The label keeps
  `var(--text)`. The drag cue still slides out beside the tile.
- **The colours and the motion are built from Afnan's description**, not
  copied — nothing here claims to match Milanote's palette or timing.
- **The slide-out cue was moved on both tiers to clear the tile — and then
  REPLACED the same day** by Milanote's actual cue, a "Drag me" tooltip;
  see the next section. The `::after` rules are gone.
- The trash badge grows with the tier (19px, 13px ink) and the shake's
  travel went up about 30% too (−14/12/−9/6/−4°) — the icon is bigger and
  so is the ask.

**Three things about verifying.**

- **The first cut did nothing.** The tier block was written at line ~1130,
  BEFORE the base `.rail-btn` rules at ~1280; a media query adds no
  specificity, so the later rules won and the measurement came back at
  17px/11px. Moved below the last rail rule. **A `@media` override of a
  rule declared later in the file is silently ignored** — the LOD rules
  learned the same lesson with `!important`.
- **`tests/smoke-layout.js` builders may now return `heights`** (extra
  window heights), and the rail fragment runs at 1000px AND 768px with a
  wrapper of `calc(100vh - 50px)`, i.e. the real stage — verified by
  lowering the tier to 600px, which fails all four 768px jobs at
  `scroll:807, client:631`. **It opts out of 420px:** a wrapper one
  viewport tall plus the probe's own `<pre>` overflows the page, the
  vertical scrollbar takes 15px off the phone dock, and the Image tool then
  sits 4px past its edge — reported as "covered" by the wrapper. Diagnosed
  by rebuilding the probe's exact markup in the fixture (the dock's right
  edge read 474 with the old 640px wrapper and 459 with the tall one), not
  by guessing. The dock is measured at real phone widths by `smoke-phone`.
- **`tests/invariants.test.js` guards the tiles**, and caught a dead
  selector on its first run: every `.rail-btn[data-act="…"]:hover` must
  name an act `js/boards.js` emits (the first cut wrote `comment`; the
  selection rail's is `card-comment`), no `--tool-*` may appear in the
  dark block, the tier must be scoped by width and height, and the tile
  must keep its padding/margin pair. Verified by breaking each.

**Nobody has seen the tiles, the colours or the larger rail on a real
screen** — the sandbox cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].

### Mood Boards — the Note round, from the video (Sept 2026)

Afnan sent a 115-second screen recording of Milanote (`f4c22d31-
compressed.mp4`, 620×944 at 30fps) — *"study animation and how functions
work from the side tool bar … we will first finish Notes and all animations
of side tool bar"* — and asked for the top bar's Home to improve too.
**Everything below was READ OFF THE FRAMES** (cv2, contact sheets per
second, then zoomed strips at 10–30fps and a per-frame box-track of the Note
tile), not remembered or inferred. The sandbox cannot open Milanote.

**What the video shows, per feature:**

- **Hover (6.0–7.5s):** the icon does NOT move — the tile's box stayed at
  x 26–47 across the whole hover; its brightness rose ~2.5% (200→205
  grey). About half a second in (6.5s, ~15 frames after entry) a dark
  bubble reading **"Drag me"** fades in (~3 frames) to the RIGHT of the
  tile, tail pointing left, centred on the icon; it goes on leave. **So the
  slide-out bar shipped one commit earlier was wrong and is deleted** —
  `.board-rail-tip` (`_boardsRailTipArm/Show/Hide`, 450ms delay, mouse
  only) is the cue now. It is `position:fixed`, placed by JS: `.board-rail`
  clips on the x axis and a `::after` would have been cut off.
  `tests/invariants.test.js` holds the scope (armed AND drawn only for
  `data-drag="1"`; no `.rail-btn ::after` may exist) — verified by dropping
  the re-check.
- **Drag (22.0–25.0s):** press on Note, and while still over the rail the
  cursor is the **not-allowed** sign; over the canvas a **full note card
  ghost** ("Start typing…", at the board's zoom) follows the pointer with
  its top-left under it; the drop lands the card selected, "Saving…", and
  straight into edit. Ours: a Note is carried as that card
  (`_boardsRailGhostShow`, `_BOARDS_NOTE_W/H` = 220×100 — named so the
  ghost and `_boardsNewCard` cannot drift; asserted), `body.cursor` is
  `not-allowed` off the canvas. **Other tools keep the chip**: their sizes
  live in `_boardsNewCard`, which is not pure, and this round was Notes.
- **The rail SWAPS (24.60→24.80s, ~3 frames)** from the add tools to a
  **text rail**: ← , Text style, B, I, S, U, bullets, numbers. That is the
  rail's **fifth mode** now (`_boardsFmtActive()`: a `board-txt-*` body
  holds the caret, desktop only) and it outranks the other four. Rendering
  gained `glyph` items (a bold B, an italic I — static markup from the item
  list, never user text) and two swatch rows (`fmtSwatches`, `fmtHilite`).
  The swap is a **140ms slide-in keyed on a MODE change**
  (`host.dataset.mode`), never on a plain repaint — a trash-count paint
  must not replay it. **The floating bar stays on the PHONE**, docked above
  the keyboard; on desktop `_boardsShowFmtBar` renders the rail instead.
- **Text style (29s):** Large heading · Normal heading · Normal text ✓ ·
  Small text · Code block · Callout · Quote block, then Color and Highlight
  rows. Ours opens the same list beside the rail button through the
  existing `_boardsOpenCtx` (`_BOARDS_FMT_BLOCKS` → `formatBlock`
  h2/h3/div/h6/pre/blockquote); colours and highlights sit in the rail.
  **Callout is deliberately not built** — it is a styled block with an
  icon, and the sanitiser's allow-list is tags, not classes. **Small text
  is `<h6>`**, styled small and muted: `formatBlock` takes block tags only,
  and the sanitiser keys on tags — an honest hack, recorded as one.
- **ONE implementation of every formatting action** (`_boardsFmtAct`):
  the phone's bar buttons and the rail's `fmt:*` acts both reach it
  through `_boardsCtxRun`. Asserted command by command (`styleWithCSS`
  off for bold, on for a colour or highlight; `formatBlock:<h2>`).
- **The sanitiser widened, and only by what the menu writes.** Every
  heading level folds onto h2/h3/h6 (pasted `<h1>` cannot smuggle a size
  the menu never offers), `pre` and `blockquote` survive, and a highlight
  survives ONLY when its colour is on `_BOARDS_HILITE_COLORS` — an
  allow-list of five, not a validated hex (the M1 cell-colour lesson):
  reverting that to "any `#RRGGBB`" fails four assertions. The browser
  writes `rgb(…)`, so that is normalised before the lookup.
- **Pressing a formatting tool must not end the edit or move the caret.**
  Three guards: the rail's `pointerdown` `preventDefault`s for `fmt:*`
  (the floating bar's rule), the Text style menu `preventDefault`s its
  `mousedown` while `_boardsFmtActive()`, and the document-level click-away
  that calls `_boardsEndEdit` ignores `[data-act^="fmt:"]`, `.rail-fmt-row`
  and `.board-ctx` while a note is being edited. **None of the three is
  held by a test** — the harness cannot drive focus — so they are the first
  thing to check if a rail button "does nothing" on a note.
- **Selected, not editing (34–41s):** Color (the tile shows the card's
  CURRENT colour), Labels, Reactions, Comment, ⋯ (Convert to Document, Lock
  Position, Bring to Front, Send to Back, "Created by you"). Ours already
  had this rail; **the current-colour tile, the Background/Top strip colour
  panel and Convert to Document are NOT done** — recorded as the next gaps.
- **The Home trail (every frame):** a round logo chip · **Home** · `/` ·
  the board's colour tile · its name, with Saved/Saving under it. Ours was a
  red "← Home" text link. It is `.board-home-chip` (the app's own
  `icon-192.png` — a red-orange mark on transparency, measured — on a
  `--soft` round, so no literal colour) · Home · `/` · ancestors ·
  `_boardsTileHTML(b,22)` · the title input. "All boards" is a crumb when
  that is where you came from. **Phone keeps the capped back button**; Home
  keeps "← Creative Hub" beside the chip. The three top-bar layout
  fragments hit-test and contrast the trail (164/164).

**Measured before shipping** (`scratchpad/measure-rail-text.js`): the text
rail is 580px in the compact tier and 654px in the large one, so it fits
where the add rail fits; every glyph button hit-tests; the glyph gets the
same hover tile as an svg. `tests/harness.js` gained property-boundary
matching in its style stub — `background-color:` used to read as `color:`,
which the sanitiser tests exposed on their first run.

**Nobody has seen the tip, the ghost, the text rail or the trail on a real
screen** — the sandbox cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].

### Mood Boards — Background, the Color tile, and Convert to Document (Sept 2026)

The three gaps the video round left, at Afnan's ask: *"now do the color
tile, top strip panel and convert to document."*

- **`c.color` was always the TOP STRIP** (the header band and border);
  **`c.bg` is the BACKGROUND**, new, painted by `.bg-<name>` beside
  `.tint-<name>`. Both are palette NAMES, never a stored hex — the table's
  cell-colour rule: a name maps to a token that inverts with the theme,
  where a literal is light-on-light in dark mode. **That is also why the
  panel has no "Custom colour…"** unlike a board's tile: a card body with
  text on it cannot take an arbitrary literal. Blue and purple had no soft
  token, so `--cat-notes-soft` / `--cat-boards-soft` exist now in both
  themes; the other three reuse the accent `*-soft` tokens. **Every
  background is MEASURED with real text in both themes** by the new
  `smoke-layout` fragment `boards — card backgrounds and the colour panel`.
- **The rail's Color button is a READOUT** (`_boardsColorTileClass`): the
  background when set, else the strip, else an empty dashed outline. A name
  off the palette paints nothing — verified by dropping the check. It
  replaced the inline swatch grid on the desktop selection rail; the phone's
  Colour sheet gained a Background row above the Top strip row.
- **The panel is Milanote's, and LIVE.** `Background | Top strip` tabs, the
  swatch grid marking the current pick, anchored beside the tile.
  `_boardsOpenCtx` learned `items` as a FUNCTION plus `{keep:true}`: an
  action re-renders the menu in place instead of closing it, so trying
  three colours is not three round trips (the board look sheet's reason).
  **The live re-render is not held by a test** — the harness cannot drive
  the menu's click listener — so if a pick closes the panel, that is the
  first thing to check.
- **Convert to Document = a Creative Hub NOTES PAGE.** Milanote's turns a
  note into a full document; ours is `js/notes.js`'s block page, so
  `boardsConvertToDocument` writes one (`notes_pages`, visibility from the
  board, title = the note's first line, one paragraph per blank-line
  gap, `fromBoardId` recorded) and turns the card into a **link card to
  it, in place**, at the same size. **Rich formatting is not carried** —
  the page has its own block model. **Ctrl+Z restores the CARD and the
  page stays**, and the confirm and the toast both say so: a document that
  vanished with an undo would be worse than one left behind. On the note's
  right-click menu (and so the phone's More sheet).
- **`#note=<id>` is a deep link now**, consumed by the same
  `_boardsConsumeDeepLink` as `#board=` (same Creative Hub gate) and handed
  to `window.notesOpenPage` behind a `typeof` guard. The link card's URL is
  the app's own origin plus that hash, so `_boardsSafeHref` (https only)
  passes it and the title opens the page in a new tab.

Verified both ways: an off-palette tile name, the note link left unparsed,
and the conversion leaving the note's text on the link card each fail by
name. **Nobody has seen the panel, the tile or a converted note on a real
screen** — the sandbox cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].

### Mood Boards — Labels, Reactions and Comments as Milanote's panels (Sept 2026)

Afnan: *"now do the labels, reactions and comment panel like milanote."*
Read off the same video (42–59s labels, 60–79s reactions, 80–99s
comments), frame strips at full resolution.

- **A sheet can be a POPOVER.** `_boardsOpenSheet(title,html,{anchor,
  width})` — `anchor` is a rail action (`{act:'labels'}`) or a rect (the
  card a thread belongs to). On desktop the same element floats beside the
  anchor with a tail, no dark backdrop (a clear one still catches the
  outside click), flipped to the left when the right has no room; on a
  phone the anchor is ignored and it is the bottom sheet it always was.
  **Fourteen callers pass no anchor and are unchanged.** The panels are
  written ONCE for both surfaces.
- **Labels** (`_boardsLabelRowsFor`, pure): one field at the top that both
  searches and creates; under it the board's list headed by the board's
  name, each row a checkbox and the chip, ticked when it is on the card;
  a term matching nothing exactly offers "+ Create label 'x'" (with the
  colour swatches under it); no rows says "There are no results". Enter on
  an existing name ticks it rather than minting a twin. The library stays
  DERIVED from the cards — nothing stored to make the list.
- **Reactions**: Milanote's categories on the left (Frequently used ·
  Smileys & Emotions · People & Body · Animals & Nature · Food & Drink ·
  Travel & Places · Activities · Objects · Symbols · Flags), the emoji on
  the right under headings in one scrolling pane, search at the foot. The
  catalogue (`_BOARDS_EMOJI_CATS`) is **curated, ~230 with a keyword
  each** — the zero-new-deps line; not the Unicode set and its name
  dataset. **"Frequently used" is derived** from the reactions already on
  this board's cards, falling back to `_BOARDS_REACTIONS`. **Skin tones
  are not built.** Picking keeps the panel open, marking the emoji, and
  the pane's scroll position survives the repaint.
- **Comments are a bubble beside the CARD** on desktop (`boardsOpenComments`
  → `_boardsRenderCommentPop`, anchored to the card's rect): avatar
  initials, "Write a comment…", Send; the thread as name · time · text ·
  Reply / Resolve / Delete; the count badge on the card as before. The side
  drawer stays for the whole-board view and for phones. **Replies exist
  now** (`replyTo` on the comment — the comments rule has no field
  allow-list, so **no rules change**), one level deep; `_boardsThread`
  orders parents by time with their replies under them and **keeps an
  orphaned reply as a parent** rather than dropping it. Incoming
  comments repaint the bubble and a draft in the box survives. **Opening
  the sheet closes the previous one, and closing forgets the reply
  target — so the render carries it across the reopen by hand** (the
  first cut lost every reply that way; the test caught it).
- **Avatar initials sit on `--cat-*`/`--accent-warning` tokens in
  `--on-dark` ink**, chosen by a hash of the name — measured in both themes
  by the new fragment `boards — labels, reactions and comment panels`,
  which renders all three panels flat (their panes scroll in the app, and
  a scrolled-away emoji reads as "covered" — the documented false hit) and
  stacked (side by side, one panel's rows sat under another's emoji).
- **Harness note:** `classList.add` does not update the stub's `className`;
  assert through `classList.contains`.

**Nobody has seen the three panels on a real screen** — the sandbox cannot
sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].

### Mood Boards — the ⋯ menu and Lock position, like Milanote's (Sept 2026)

Afnan: *"now do the more menu and lock position like milanote."* Read off the
same video (99–107s and 112s): the selection rail is **Color · Labels ·
Reactions · Comment**, the type's own tools (Rename, Caption on an image),
then **⋯**; ⋯ opens a popover beside the button reading **Convert to
Document** (a note) · **Lock Position** · **Bring to Front** · **Send to
Back** · a footer with an avatar, **"Created by you just now"**. **Lock was
never actually applied in the video** — the menu still says "Lock Position"
when it is reopened at 106s — so what a locked card LOOKS like there is not
known from it; ours is built from the name.

- **THE ⋯ LIST IS DERIVED, NOT WRITTEN.** `_boardsMoreItems(canEdit)` is the
  right-click list (`_boardsCardCtxItems`) **minus whatever the rail beside
  it already carries** (read live from `_boardsRailItems()`) and minus the
  swatch rows, whose place is the Color tile. One definition of what a card
  can do now feeds the right-click menu, the desktop ⋯ popover and the
  phone's More sheet. The test holds the algebra rather than a list: nothing
  on the rail repeats in ⋯, nothing the right-click offers is lost between
  the two, and ⋯ offers nothing the right-click does not — so adding an
  action in one place puts it in all three, and moving one onto the rail
  drops it out of ⋯ on its own. Verified by dropping the rail filter (three
  assertions fail by name) and by dropping ⋯ from the rail (two).
- **The groups are Milanote's order:** the type's remaining actions (so
  Convert to Document leads for a note), then Lock, then z-order, then the
  multi-select arranging, then the clipboard block (Cut · Copy · Duplicate
  · Delete · Move to Unsorted · Copy link), then the footer.
- **Duplicate / Front / Back / Lock / Delete and the Column · Grid · Frame
  trio LEFT the desktop rail** — they were same-weight tools beside Color
  and Comment, and the rail read as a long list of everything rather than a
  short list of what you do often. Delete keeps its key, its right-click
  entry and the ⋯ entry; Trash at the foot of the add rail is still where a
  deleted card goes. The selection rail is 7 buttons now and fits every
  tier. `React` became `Reactions`, Milanote's label.
- **⋯ is on the rail whether or not you can edit** — Copy text, Copy link
  and the provenance footer are read-only actions, and a rail that ends in
  nothing for a viewer invites the click anyway.
- **Provenance is a `{who,mine,at}` item now, not a `title` string**, drawn
  by `_boardsCtxHTML` as `.board-ctx-who` — the comment bubble's avatar
  (`_boardsAvatarHTML`, initials on a `--cat-*` token) beside
  `_boardsWhoText` ("Created by you just now" / "Created by Ammar 1m ago").
  The right-click menu, ⋯ and the phone sheet all render it, so the same
  person looks the same everywhere. The colour-panel layout fragment
  measures it in both themes — verified by painting its ink `--surface`,
  which fails all four jobs.
- **Lock position.** Same `c.locked` semantics as before (selectable,
  editable, commentable; will not move or resize; loses its ✕ and grip),
  under Milanote's name — "Lock position" / "Unlock position" in ⋯ and the
  right-click menu. Two things changed because the lock now lives behind
  ⋯: **a padlock beside the card's name** (`.board-card-lock`, the locked
  head strip's own ink) replaced the ` · Locked` text, and **every refusal
  says where the unlock is** — `_boardsLockedMsg(verb)` is the one phrasing
  ("Position locked — unlock it from the ⋯ menu to move it"), replacing
  ten copies of "Card is locked — unlock it to …", and toggling it says so
  out loud too. The padlock is in the header, so the `far` level-of-detail
  band hides it with the rest of the chrome, on purpose.
- **The desktop ⋯ is the same `.board-ctx` the right-click opens**, placed
  at the button's right edge + 10px, top-aligned (`_boardsSheetAnchorRect`
  finds the button; `_boardsOpenCtx` clamps to the viewport). On a phone
  `boardsOpenMore` is still the bottom sheet.

**Nobody has seen the popover or the padlock on a real screen** — the
sandbox cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].

### Mood Boards — label chips and reactions ON the card, like Milanote's (Sept 2026)

Afnan: *"now do the labels chips and reactions on the card like milanote."*
Read off the video (56–59s, the note card tracked frame by frame): a label
is a **small rounded chip INSIDE the card, bottom-left, under the text**,
sentence case ("see this"), light green on the red note with dark green ink,
and the card **grew 6px** (82×17 → 82×23 at that zoom) to make room for it.
**No reaction was ever placed in the video** — the picker was opened and
closed (the card is 82×23 before and after) — so the reaction pill is built
from the label's shape, not copied.

- **Labels and reactions are the card's FOOT now** (`_boardsCardFootHTML`,
  `.board-card-foot`), rendered AFTER the body. They used to be an uppercase
  boxed row wedged between the header and the body, and a `--soft` pill row
  under it. A label is a 999px-radius chip, 13px (the card-text floor — it is
  multiplied by the board zoom), weight 600, sentence case, soft tint of its
  colour with the colour's own ink (`lc-green` = `--accent-success-soft` /
  `--accent-success`, the video's pairing); blue and purple use the
  `--cat-*-soft` tokens the colour panel already added, so every chip inverts
  with the theme. A reaction is the same pill with the emoji and its count.
  **Your own reaction is outlined in `--cat-notes`** rather than painted as a
  `--dark` chip — a near-black pill on a note read as a button, not a tally.
- **The class names did not change** (`.board-labels`, `.board-reactions`,
  `board-label-<id>-<i>` ids): the `far` level-of-detail rules, the layout
  probe's far-zoom contract and the hydrate all key on them. The foot itself
  is hidden at `far` too, or its padding would stay as an empty band.
- **`_BOARDS_CHROME_H.labels/.reactions` are 31, MEASURED** in headless
  Chromium (`scratchpad/measure-foot.js`): a 21px chip row inside a foot
  padded 3px above and 7px below. With both rows the foot's padding is
  counted twice — 7px of deliberate slack, since a WRAPPED row of labels
  still gets no extra height and a little air beats a clipped chip. Existing
  cards are not resized on open, as ever; the render grows them.
- **The layout fragment carries a note at h:0** wearing a label and two
  reactions, so the render draws it at exactly its minimum height. Verified
  by under-counting the foot (31 → 12): it fails at 420px naming the two
  reaction chips as covered and the sub-board card's meta line at `h:0`.
  **At 1280/1900 it does NOT fail** — there the note's BODY is what gets
  crushed, and a note whose last line is cut off is deliberately not a
  finding (see "the QA retest"). The sub-board card is the one that holds
  the constant at every width.
- The exporter draws neither labels nor reactions (checked, not assumed),
  so nothing there moved.

**Nobody has seen the chips on a real screen** — the sandbox cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].

### Mood Boards — NO CARD HAS A HEADER (Sept 2026, the second video)

Afnan sent a second 126-second Milanote recording (`12a361e8-
next_too_compressed.mp4`, 760×950 at 30fps, the "Winter Drop 2027" board)
and asked for all of it. **Everything below was READ OFF THE FRAMES** with
cv2 — per-second contact sheets, then full-resolution stills and a
frame-by-frame strip of each gesture — never remembered or inferred. The
sandbox cannot open Milanote.

**The headline: no card type in that video has a header strip.** Not the
link card, the to-do card, the image card or the file card. A Milanote card
is an optional coloured top strip, the content, and an optional caption.
There is no type label, no name row and no delete ✕ anywhere on it.

- **Ours keeps all four, one hover away.** `.board-card-head` is an
  absolutely positioned dark scrim on EVERY type now, hidden by
  **visibility** (not opacity alone — an opacity:0 strip still takes the
  pointer, and on a phone a tap on the corner would reach an invisible ✕).
  It is the photo card's treatment from a round earlier, generalised. At
  rest a card is pure content the way Milanote's is.
- **THE STRIP IS `pointer-events:none`, AND THAT IS THE LOAD-BEARING
  PART.** It floats over the card's own first row, so anything it captured
  would be a click somebody aimed at the content underneath. `smoke-layout`
  caught exactly that on the first run: the head was eating a **link card's
  own URL field**. Only the delete ✕ is re-enabled. **The card name is a
  LABEL now** — it lost its `onclick`/`ondblclick`, because a clickable
  name covers a to-do's first checkbox; renaming is the rail's Rename, F2
  and the right-click menu, all three of which already existed.
- **`window.boardsHeadDblClick` is GONE.** It existed because a heading's
  drag strip sat over its banner and ate the first double-click (a QA
  finding). An inert head removes the cause, so the banner — and every
  other card body — receives that double-click itself.
- **The coloured top strip is its own 4px bar** (`.board-card-el::before`),
  no longer the header's background. Painting the two together meant a card
  could not have both. The tint rules moved to `::before` and now carry the
  FULL colour rather than its soft tint, which is what a 4px bar wants.
- **The head costs the column nothing on any type.** `_boardsMinCardH`
  charged 28px for every type but heading and photo; that is what cropped a
  fitted picture, and it is gone for all of them. **`_BOARDS_FILE_CHROME_H`
  is 66, re-MEASURED** (31 + 33 + 2) — it was 92 while the strip existed,
  so every PDF card is 26px shorter and four page-maths assertions read the
  constant now instead of a literal.
- **The export draws no strip either**, just the 4px colour bar, so the PNG
  and the PDF are the shape the screen is. The card's NAME is not lost — it
  is in the PDF's card index.
- **The selection handle is a white round dot on the corner and the comment
  badge is a blue PIN** (a teardrop with the count, point down), both read
  off the frames. In Milanote both OVERHANG the card's top edge; **ours
  cannot** — `.board-card-el` clips its own content to round its corners,
  and escaping that means wrapping every card in a second clipping element,
  a change to every card rule in the file for a few pixels. They sit just
  inside.
- **A to-do's first-row ✕ yields while the strip shows.** The head's own ✕
  lands on it and the two mean very different things — one removes a task,
  the other the whole card. **The layout probe does NOT hold that one** (the
  two centres happen not to overlap), so `tests/invariants.test.js` does,
  and "Remove this task" is on the right-click menu.

**THE RAIL FOLLOWS FOCUS, NOT SELECTION.** The video's structural finding:
the same to-do card gives three different rails depending on where the
caret is.

| Focus | Milanote's rail | ours |
|---|---|---|
| a task | Color · Labels · Reactions · Comment · Title · Due date · Assign · indent · outdent | the same |
| the list title | Color · Title · ⋯ | the same |
| a comment box | Text style · B · I · S · link | the text rail (built earlier) |

`_boardsTodoFocus()` reads `_boardsEditingEl`'s id, so nothing has to be
tracked; a card id containing a dash still resolves (the `(.+)-(\d+)$`
greedy match is asserted). Indent and outdent are **greyed rather than
hidden** when they cannot apply, which is what the video shows — the rail
renderer gained `it.off`, and an off button carries no act, so the router
never sees it.

**The to-do card, rebuilt.**

- **A TITLE** (`c.title`), and Milanote **offers it inline**: once a list
  has three tasks, "Add a title to this list? **Yes** / **No thanks**"
  appears at the foot of the card. Either answer sets `titleAsked`, so it
  is offered once and never nags. Both rows are MEASURED (21 and 27,
  `scratchpad/measure-v2.js`) and **charged to the card**.
- **Tasks NEST.** `it.depth`, capped at 4, 16px a level, and a task may only
  go one level deeper than the one above it — otherwise a list opens with an
  orphan at depth 3 under nothing. **Tab / Shift+Tab**, read before anything
  else so the browser never moves focus out of the card. Outdenting to 0
  deletes the field rather than storing a zero.
- **A per-task DUE DATE and ASSIGNEE.** The date is a plain `YYYY-MM-DD`
  string — the shape the Cutting registry's filter already compares, so it
  sorts as text with no Date maths per row — shown as Today / Tomorrow / a
  short date, and flagged when overdue and not ticked. The assignee is a
  `USER_DEFS` name behind a `typeof` guard, drawn as initials.
- **A TO-DO CARD IS AS TALL AS ITS LIST**, the way a table is as tall as its
  rows. Found by `smoke-layout` on this round's very first run: with a flat
  80px body a three-task list drew both "Add a task…" and the title prompt
  outside the card. `_boardsTodoMinH` counts the real pieces (row 26, title
  21, add 24, prompt 27, padding 12, border 2 — all measured) and **caps at
  12 rows**, past which the body scrolls; a 40-task list must not mint a
  1,100px card. **It counts ONE-LINE tasks** and cannot know that a long
  task wraps, so the layout fragment sets explicit heights and
  `tests/boards.test.js` holds the contract — the division the `+Row/+Col`
  strip already settled.

**A LINK CARD IS BORN AS ONE FIELD.** "Enter a link URL", Milanote's own.
Ours was born as three inputs, which is exactly the raw form Afnan put
beside theirs. The three-field form is still what "Edit link details" opens.

- Traced frame by frame (69.6–80s): paste a Pinterest URL, a spinner
  replaces the chain glyph, and within a second the card becomes a
  **portrait image card already sized to the picture**, captioned **"From
  Pinterest"** with the site name as an orange link back.
- **Ours does NOT convert on its own.** The link card is confirmed working
  on the live site, it keeps the URL clickable, and a silent conversion
  would throw the page away. **"Turn into an image card" is an explicit
  menu action**, and the page survives as `c.sourceUrl`, drawn as a "From
  pinterest.com" line under the picture. Only `_boardsSafeHref` decides
  whether that is a link at all.
- **A failed fetch is said INSIDE the card**, the way Milanote's is (42s,
  "Sorry, something went wrong…"), not in a toast that is gone before you
  look up. Text that is not a URL is **kept as the title** rather than
  thrown away — which is what Milanote did with "ASHI".
- **The description is editable** with Milanote's own "Add a description"
  placeholder. It was a read-only hydrated div.

**The colour panel drops its tabs where there is no paper.** A file card's
and a to-do card's panel in this video has **no tabs at all** — the
top-strip palette, the board's own colours, Custom colour. Only the NOTE
(the first video) gets Background | Top strip and the seven paper-and-ink
presets, because only a note has a text body sitting on paper. Re-checked
against the first video rather than trusting the earlier note.

**The labels panel is headed "Recently created"**, not the board's name,
and every row carries its own **⋯** — rename or remove, both board-wide,
both saying how many cards they touched. The library is DERIVED from the
cards, so a rename is a rewrite on every card carrying it.

**The dot grid is a PLACEMENT CUE, not the background.** Measured: the
canvas carries no dots at rest and they are painted for about 1.2s around
the moment a card is placed — every other sample across the whole 126s
reads zero texture. Ours painted them permanently. `_boardsFlashGrid` hangs
off `_boardsPlacementPoint`, which every placing path already consumes, and
is held for the duration of a card drag (which the video does NOT show; it
follows from what the cue is for).

**The image ⋯ menu is Milanote's order** — Download original image ·
Replace image · **Crop image to fill the card ✓** · Open original. The crop
entry is their "Crop Image to Fit Dot Grid": the cover/contain switch.
`c.fit` stores only the exception, so a card with no field is cropped and
nothing migrates. Ours says what it does rather than naming a grid the card
does not snap to.

**NOT BUILT, and deliberately:** the image rail's **Draw on** (annotating a
picture is a drawing surface), **Edit** (crop and rotate is an image
editor) and **Background** (removing a background needs a service). Each is
its own feature, not a variant of one. The three are named here so nobody
files them as missed. **SUPERSEDED the same week — all three shipped;** see
"Draw on, Edit and Background" below, which also corrects the image rail
recorded above (it carries no Rename).

**What the video could not settle, and is recorded as unknown:** whether a
non-image URL stays a link card rather than becoming an image card (only
one URL was ever pasted); what a to-do rail looks like with the card
selected and nothing focused (it never appears); and the file card's meta
line, which is three short items I read as Download / Open / a size but
could not resolve at six pixels tall, even after averaging eight frames.

Verified both ways: restoring the head cost fails ten assertions by name;
letting the head take pointer events fails the probe naming the link
field; putting the dot grid back on `.board-stage` fails the invariant;
painting a tint on the head fails it too; the old three-field link card
fails five; and a colour panel that always shows tabs fails two.
**Nobody has seen any of this on a real screen** — the sandbox cannot sign
in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].

### Mood Boards — the column, rebuilt; and a 35 MB upload limit (Sept 2026)

Three asks in one message, with a drawing of the column Afnan wants:
*"increase file upload size to 35 MB MAX … this is how i want the collum to
look like … + improve function of drag and dop in collum as it does not
work properly"*.

**THE UPLOAD LIMIT IS 35 MB, AND IT IS CHECKED IN ONE PLACE.**
`_boardsUploadAny` is the single function every upload route goes through —
the drop, the file picker, Replace, the Unsorted tray, a board's cover
picture and the link-preview mirror — so the gate lives there. A guard on
any one of those six is a guard the other five walk straight past. There
was **no size check anywhere before this**; an oversized file was sent, and
Cloudinary's refusal came back a minute later as a card stuck on
"Uploading…".

- **It is OUR limit, not Cloudinary's, and the two are different numbers.**
  Cloudinary caps an unsigned upload by PLAN (10 MB on the free tier) and
  `cloudinary.com` is ~~unreachable from the sandbox **entirely**~~ *(SUPERSEDED 29 Sept
  2026: it answers from a session; an account's plan is a setting that needs its login)*, so which
  cap this account carries **cannot be checked from a session and is not
  claimed here**. What the code does is refuse what we already know is too
  big before sending it, and, when Cloudinary refuses something that
  passed, pass ITS message through with a line saying that number lives in
  the account's plan and nothing in this app can raise it.
- **The drop and the tray also PRE-check** (`_boardsSizeFilter`), so an
  oversized file never mints a card at all. Dropping eight files where one
  is 60 MB adds the other seven and **names** the one it left out — refusing
  the whole drop, or silently swallowing one, are both worse.
- **A remote URL STRING is not size-checked.** `_boardsMirrorPreviewImage`
  hands the same function a link-preview image's address, which has no size
  and is fetched by Cloudinary itself. Asserted, because a naive
  `file.size>MAX` would have broken link previews.

**THE COLUMN LOOKS LIKE THE DRAWING.** It was a 30px toolbar strip — an
uppercase muted name, a count chip and a ✕ in one flex row. It is a TITLE
BLOCK now: the name centred on its own line at 17px, `N cards` under it, a
divider, and the body as a recessed panel that says "Drag cards here".

- **The two corner buttons are absolutely positioned, not flex siblings.**
  Otherwise the title centres against whatever space is left and **shifts
  the moment the ✕ fades in**. They sit at `top:12px` so they clear the
  selection dot at 2,2 — a column wears the same dot a card does now.
- **The minus COLLAPSES, it does not delete.** A minus that deleted would
  be a worse lie than no button. `c.collapsed`: the column shrinks to its
  header, its children are **not drawn** and are otherwise untouched — they
  stay in `_editCards`, keep their positions, and the header still says
  "2 cards", so search, the exports and the reading order never notice.
  Expanding puts the list back exactly as it was. It is a way of LOOKING at
  a column, not an edit to it, and it pushes undo like every other
  mutation. **Delete keeps its ✕**, which appears on hover or once the
  column is selected — the rule the card head already follows.
- **`_BOARDS_COL_HEAD` 30 → 63, MEASURED** (`scratchpad/measure-column.js`,
  the real markup against the real stylesheet), never counted up from
  paddings: it is what the first child is laid out below, so a wrong value
  paints the panel over the first card. **It lives in two files** — the
  constant in `js/boards.js` and `.board-column-body`'s `top` in
  `css/main.css` — and `tests/invariants.test.js` now fails if they
  disagree. The test that hardcoded `142,252` reads the constants instead.
- **`_BOARDS_COL_MIN_H` 120 → 150.** An empty column IS the drop target, and
  at 120 with a 63px head its body was 57px — smaller than most of the cards
  being aimed at it. 87px now.

**DRAG AND DROP: THE RULE WAS AN INVISIBLE CENTRE POINT, AND THAT IS WHY IT
FELT RANDOM.** `_boardsColumnAt(card centre)` decided everything. MEASURED
before changing a line (`scratchpad/probe-drop-overlap.js`, driving the real
drag end to end): of **272 drop positions where the card visibly overlapped
an empty column by a quarter or more, 90 were refused — and a card sitting
45% inside a column still would not drop.**

That is not a bug in one line, it is the wrong rule. A person aims with the
CARD, and a card is nearly as big as an empty column, so "is the middle
pixel inside" reads as a coin toss.

- **`_boardsColumnForCard` picks the column sharing the most AREA with the
  card**, as long as that share is at least 30% of whichever of the two is
  **smaller**. `min()` is what makes both directions work: a small card well
  inside a big column, and a big card dropped squarely on a small column,
  are both obviously deliberate. The centre still counts on its own, so
  nothing that used to work stopped working. Re-measured after: **90
  refusals → 38, and every position from 30% overlap upward now drops.**
- **The trade, stated rather than hidden:** a card must now be dragged about
  **200px** — roughly 70% of its own size past the edge — to LEAVE a column,
  where the old rule let it fall out as soon as its middle crossed. That is
  the right way round: a nudge should not empty a column, and leaving one
  should be something you meant.
- **The indicator and the rule cannot disagree**, because the drop line and
  the `drop-into` highlight are both computed from the same
  `_boardsDropTargets`. The highlight moved onto the **body panel** — the
  border glow was mostly hidden under the card being dragged.
- A **collapsed** column takes no drops: it shows no slots to aim at, so the
  card lands on the canvas instead of vanishing into a fold.

**Verified by reverting each one:** the centre-point rule fails "the drag
path itself lands a 45%-overlapping card in the column"; dropping the size
gate fails the upload assertion; drifting the CSS `top` from the constant
fails the new invariant naming both numbers; and drawing a collapsed
column's children fails "its children are not drawn".

**A test lesson, and it is one this file already records.** The first drop
assertions called `_boardsColumnForCard` directly — and **stayed green with
`_boardsDropTargets` still wired to the old centre-point rule**, which is
the thing being replaced. Asserting a helper proves the helper. There is an
assertion that goes through the path the drag actually takes now. And the
first attempt at breaking the layout fragment **did not land** (the rule's
later `pointer-events:none` overrode the edit) and reported a clean pass,
which reads exactly like "the fragment has no teeth" — confirm the break
landed before believing either answer.

`tests/smoke-layout.js`'s column fragment grew the empty, the selected, the
long-named and the collapsed column, plus a second copy with the drop
highlight forced on, since the probe cannot drag. It is **one column of
columns**: a 280px column at x=300 sits past the right edge of the 420px
viewport, where the wrapper clips it and the hit-test reports its own
buttons as unreachable — the fragment measuring itself.

**Nobody has dropped a card into a column on a real screen** — the sandbox
cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"]. The geometry, the drop rule and the collapse are measured;
the feel is not.

**THE FRAME WEARS THE SAME TITLE BLOCK** (*"now do the frame like the
column"*). Same centred name, same count under it, same collapse minus,
same corner ✕ on hover, same selection dot. The CSS is **one shared rule
per piece** (`.board-column-head,.board-frame-head{…}` and so on) rather
than a second copy — two copies drift the first time one is edited, and the
frame's header would then sit at a different height from the constant that
lays its contents out. An invariant fails if the sharing is undone.

Where the two genuinely differ, and why:

- **The count is GEOMETRY for a frame.** A column owns its children by
  `c.columnId`; a frame owns whatever sits inside it, so the number comes
  from `_boardsCardsInFrame` at render and nothing is stored — the
  membership-free rule frames have held since Stage 3.
- **A frame's region stays SEE-THROUGH** (`rgba(0,0,0,.05)` against the
  column's `.14` over a solid surface). A frame is a section of the CANVAS,
  often far larger than a column and holding cards spread across it; a
  solid fill would black out the board underneath over a big area. It gets
  the divider and the recess at a fraction of the weight.
- **Folding a frame has to REMEMBER its height.** A column's is derived, so
  expanding recomputes it; a frame's is whatever somebody dragged it to, so
  the fold keeps it in `openH`. That stored height is also what
  `_boardsCardsInFrame` measures against **while the frame is folded** —
  without it a folded frame reports nothing inside, says "0 cards", and
  **leaves its contents behind when it is dragged**. Asserted by driving a
  collapsed frame's drag: the two cards it hides move with it, the card
  outside it does not.
- **`_boardsMinCardH` for a frame: 60 → `_BOARDS_COL_MIN_H`.** 60 is UNDER
  the 63px title block, so a frame dragged to its minimum wore a header
  that overflowed its own box. Existing frames are not rewritten — the
  render grows a short one and the stored height catches up on the next
  resize, the module's standing rule.
- **`boardsColumnFold` became `boardsFoldContainer`** — one implementation
  for both, so the render, the count and the drag cannot disagree about
  what a fold covers (`_boardsHiddenByFolds`).

**A probe lesson worth more than the fragment.** The frames were first
added as more rows on the column fragment, which made that stack 1500px
tall — and **the layout probe SKIPS hit-testing anything below the window**
("off-screen at this width is a layout question, already covered above"),
so at a 1000px window the frames were not being checked at all. Found by
breaking the frame body to cover its own header and watching the probe
pass. They have their own fragment now, sized to fit, and the same break
fails naming `DIV.board-frame-body`. **A fragment taller than the window is
a fragment that stops testing partway down.**

### Mood Boards — the selection rail says what the card already has (Sept 2026)

Afnan: *"now do the same for the selection rail"*, after the tray and rail
drag ghosts.

**THERE IS NO GHOST HERE, and that was checked rather than assumed.**
`drag:true` appears in exactly three places in the file — `_BOARDS_RAIL_MAIN`,
`_OVERFLOW` and `_PHONE`, the add-tools — so nothing on the selection rail
is a drag source: its buttons act on a card that is already placed. A test
asserts that emptiness directly, so the premise of this round is on the
record rather than in prose.

What carries over is the PRINCIPLE the last two rounds were really about —
**show the real thing, not a generic stand-in** — and the selection rail
already had exactly one button obeying it: **Color**, whose `colorTile`
paints the card's own colour. **Labels, Reactions and Comment were
identical icons whether the card carried twelve or none**, so the only way
to find out was to open each panel in turn. They carry the count now.

- **`_boardsRailCounts(sel)` is DERIVED on every render**, never stored —
  the rule the label library and frame membership already hold.
- **LABELS ARE A SET; REACTIONS AND COMMENTS ARE TALLIES**, and the
  difference is the question each answers. Twelve cards all wearing "see
  this" are wearing **one** label — counting twelve would describe the
  selection's size rather than its labels. A reaction and a comment are
  each their own event, so those add up. Names are matched trimmed and
  case-folded.
- **`_boardsCommentCounts()` is THE definition of the comment count, and
  extracting it is the point.** It counts the **unresolved** ones, and the
  card's own corner badge reads it too — it used to be an inline loop
  inside the badge painter — so **a card can never say 3 in the corner and
  5 on the rail**.
- **A zero paints no badge.** A "0" chip on every button is noise on a rail
  whose whole point is being a short list of what you do often; an empty
  count is said by saying nothing.
- **The badge reuses `.board-rail-badge`**, the Trash count's own class, so
  the two can never LOOK different — but the value is rendered inline where
  Trash's is painted by id, because this count is on the card in memory
  right now while Trash's arrives from a Firestore listener. One look, two
  sources, and the sources genuinely differ.
- **A comment arriving repaints the rail.** The snapshot handler already
  repainted the card badges and the drawer; without adding
  `_boardsRenderRail()` the rail's number would quietly lie until the next
  render for some unrelated reason. It is an `innerHTML` swap on one
  element, and the mode-swap animation is keyed on a MODE change rather
  than a repaint, so this cannot replay it.
- The phone's selection bar carries the same three counts.

**Verified by reverting each piece:** the counts dropped from the rail,
labels made a tally, resolved comments counted, reactions counted per emoji
rather than per person, the malformed-card guard, and the null selection.
The fragment fails at **1:1** naming `board-rail-badge` when the ink is set
to its own chip. **And the rail was looked at**, rendered in real Chromium
beside a card carrying nothing.

**THE ASSERTION THAT MATTERED WAS THE ONE THAT FIRST HAD NO TEETH.**
Un-sharing the count rule — the single most important claim here, that the
corner badge and the rail cannot disagree — **stayed green**, because the
painter writes into DOM nodes the node harness has none of, so nothing
reached it. Registering those nodes and reading back what the painter wrote
is what closes it; that break now fails with `got "3", expected "2"`.
Asserting the shared map alone proved only that the map existed.

**Two of my own assertions crashed the suite instead of naming a finding**
(the malformed card and the null selection), and one section invented two
helper functions that do not exist — `_boardsRailHTML` and
`_boardsRailBtnHTML` — which threw and took the whole run down. The button
markup is built inside `_boardsRenderRail`'s own map and is not callable in
isolation, so the BADGE is smoke-layout's and the counts are this suite's,
which is the division the last two rounds already settled. Every assertion
goes through a try now.

**The fragment opts out of 420px.** The rail docks as a horizontal bar at
phone width, so two of them side by side land on top of each other and
report each other as covering — the fragment measuring itself, the
documented false hit. The phone bar is `tests/smoke-phone.js`'s.

**Nobody has seen the counts on a real screen** — the sandbox cannot sign
in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].

### Mood Boards — every rail tool carries the card it will place (Sept 2026)

Afnan: *"now do the same for the rail drag ghost"*, after the Unsorted
one. Only **Note** had ever done this; the other seven placing tools showed
a generic chip that was the same size whatever you were about to drop, so a
Frame and a Note looked identical in flight and neither told you whether
the thing would fit where you were aiming.

**THE BLOCKER WAS RECORDED HERE AND THIS ROUND REMOVED IT.** The Note round
wrote: *"Other tools keep the chip: their sizes live in `_boardsNewCard`,
which is not pure."* That is exactly right — **`_boardsNewCard` MINTS AN ID**,
so it can never be called merely to ask how big a card would be, and the
ghost had no way to find out. `_boardsNewCardSize(type)` is that question,
pulled out as a pure function the card and the ghost both read, so **a ghost
can never promise a footprint the drop does not land**. A test asserts the
two agree for all ten types, and that asking twice mints nothing and moves
no counter.

It is written as the same ternary expressions rather than a lookup object
on purpose: several of those constants are declared much further down the
file, and a top-level object literal would read them **in the temporal dead
zone**.

**The ghost is a SILHOUETTE, deliberately, and the cost is named.** Drawing
the real `_boardCardHTML` would be the strongest "one definition", and it
is wrong here: that markup emits **ids and handlers**, and a second copy of
a card loose in the document hands every `getElementById` in this file a
duplicate to trip over. So the ghost draws the card's shape and its
first-run placeholder, and an invariant checks each of those words still
appears in the card markup — which is what stops the silhouette quietly
lying.

**WRITING THAT INVARIANT FOUND THE GHOST ALREADY LYING.** The Note ghost
has said **"Start typing…"** since the day it shipped, while the card that
lands says **"Double-click to type…"** — a placeholder that exists nowhere
else in the file. Every string is the card's own now: `Section title`,
`To-do` + `Add a task…`, `Enter a link URL`, `New Column` / `New Frame`,
`Drag cards here`. Verified by putting the old string back: the invariant
names it.

**A tool that PLACES NOTHING still gets the chip, and must.** `line` is a
mode and `imagepanel`/`file` open a picker, so there is no card to draw and
a card-shaped ghost would promise one. Two guards: the act must match
`add:<type>`, and `_boardsGhostBody` returns **null** for a type with
nothing to draw.

**Everything inside the ghost is sized in `em`** off the font-size
`_boardsRailGhostShow` sets to `15 × zoom`, so one rule set draws it at 25%
and at 300% with no per-zoom branches.

**The probe found a real bug on its first run, and it is the scrim lesson
again.** The frame ghost was `rgba(0,0,0,.05)` with no opaque base, because
the REAL frame is see-through — it is a section of the canvas. **A ghost is
not on the canvas.** It flies over whatever happens to be on screen (a
photograph, the dark rail, the top bar), so a translucent-only ghost has no
defined background and its title reads against pot luck: measured at
**1.11:1** in light mode, falling through to the page. It keeps the
`--surface` floor every other card ghost has and says "region" with a
**dashed** border instead — the language the drop targets already use.

**It is NOT merged with the tray's ghost, and that is deliberate.** They
answer different questions: the tray's carries a picture that already
exists, at a fixed size; the rail's carries a card that does not exist yet,
at the board's zoom. Forcing one implementation would be a shared thing
with two disjoint halves.

**Verified by reverting each piece:** only Note getting a card ghost, the
ghost inventing its own size, the size un-shared from `_boardsNewCard` (27
failures), a picker given a card shape, the type tag dropped, the zoom
ignored, and the size helper minting after all. Both fragment breaks fail
naming `ghost-name` and the band.

**Two lessons from my own tests, both already in this file and both caught
again.** An assertion that did `/type-(\w+)/.exec(cls)[1]` **threw and took
the suite down** instead of naming a finding — every new assertion is
null-safe. And the "a picker gets a card shape" break **stayed green**:
`imagepanel` never matches `add:` at all, so it exercised the outer guard
and proved nothing about `_boardsGhostBody`'s own refusal, which is
asserted directly now.

**Nobody has dragged a tool on a real screen** — the sandbox cannot sign
in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"]. The eight ghosts were rendered in real Chromium and looked at.

### Mood Boards — the drag ghost carries the picture (Sept 2026)

Afnan: *"now make the drag ghost show the actual image"* — the gap left
open by the round above, where the tray got bigger and better pictures
while the thing that flew out of it stayed a dark text chip.

**The chip said what KIND of thing was in flight, never WHICH one.** Two
model references a word apart in name produced an identical chip, beside a
panel whose whole point is that you recognise an item by its picture. It is
a small card now — the item's own picture with its name under it, shaped
like the tray row it came from, so **what is in flight looks like what was
grabbed**.

**`_boardsTrayFace(u)` is ONE decision, and extracting it was the point of
the round.** The row's thumbnail and the ghost both read it, so the picture
following the pointer can never be a different picture from the one under
it. It returns `{src, badge, cors}`:

- **`badge` is both the no-picture case AND the fallback** if `src` fails
  to load, so **nothing is ever faceless** — a ghost with neither picture
  nor word would fly as an empty box. Asserted across every kind.
- **`cors` picks which failure path the ROW takes**, preserving what each
  already did rather than unifying them: a photo or a link's own picture
  retries once WITHOUT the CORS attribute (`boardsImgFallback`, the
  documented cache trick), while a PDF's page-1 render is best-effort by
  design and falls back to the extension. **Reverting the row to its own
  copy of the branch fails six PRE-EXISTING assertions**, which is what
  proves the extraction changed no behaviour.
- **The width is pinned to 400 on both sides.** `_boardsDisplayUrl`
  buckets, so the ghost asks for the SAME url the row already loaded and
  paints from cache instantly; a different bucket is a fresh request and
  the ghost flies blank for the first moments of the drag. Asserted as a
  string equality, because that is the only way to hold "same url".

**`_boardsDragGhost(face,label)` is the one ghost, and Home's board rows
use it too.** They shared the class and the look already, so leaving one
behind was the drift this file keeps recording. A board supplies its face
through **`_boardsFaceOf`** — the single definition the gallery tile, the
panel row and the board card all read — so a board in flight looks like the
board it is. With no cover it paints its stored literal colour with the ink
**`_boardsInkOn` computes**, the board-tile rule: a literal ink is only
right where the background is literal too.

- **`pointer-events:none` is load-bearing, not cosmetic.** The drop is
  decided by hit-testing the pointer, so a ghost that could be hit would be
  a drop target flying under the very pointer it follows.
- **`object-fit:contain`**, the rule the tray thumbnail just took: a ghost
  that cropped would show a different part of the picture than the row the
  pointer just left.
- **Built with `createElement` and `textContent`**, never an HTML string —
  a label is a filename or the first line of somebody's note. Asserted the
  only way a node harness can: hand the builder a `<img src=x onerror=…>`
  and it comes back as TEXT with nothing parsed out of it.

**What holds what.** The ghost is built at drag time, so no fragment can
render the real builder: `smoke-layout`'s new `boards — the drag ghost`
measures the **CSS** (over a solid WHITE stand-in picture, so ink that
stops reading over a light photograph shows up), and `tests/boards.test.js`
pins the **class names** the builder emits, which is what keeps the two
from drifting. Same division the trash ramp uses. Each ghost in the
fragment gets its own `left`/`top` because the real thing is
`position:fixed` and they would otherwise stack at 0,0 and report each
other as covering — the documented false hit.

**Verified by reverting each piece:** the chip restored (8 assertions), the
CORS attribute dropped, a second size bucket, a faceless item, the label
interpolated as markup, the ghost left behind on drop, and the row
un-sharing the face. Both fragment breaks fail at **1:1** naming
`board-tray-ghost-label` and `board-tray-ghost-badge`. **And the ghosts
were looked at**, rendered in real Chromium — the one thing here that needs
no sign-in.

**A leak fixed in passing, in the exact path that bit this session.**
`tests/smoke-browser.js` removes its Chrome profile in `finish()` but its
launch-failure `catch` exited without doing so — and that is the path that
fires when the disk is already full, so it made a bad state worse. It is
what left the two orphans found while checking this round. Both other
probes were checked and clean.

**Nobody has dragged anything on a real screen** — the sandbox cannot sign
in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].

### Mood Boards — the Unsorted tray: bigger, sorted, and not cropped (Sept 2026)

Afnan, with five items circled: *"make unsorted bigger for better drag to
drop movement + unsorted should have sort by category option in it as well
( links ) ( images ) ( files ) ( etc. etc. ) + the preview of unsorted
should be logically well as well as the current model preview is not
right."*

**THE PREVIEW WAS A REAL BUG, and it is the one that mattered.** The
thumbnail was `object-fit:cover` in a fixed **84px** box, so a picture
taller than it was wide rendered as the strip across its MIDDLE — a
full-length model reference came out as a pair of legs, which is what was
circled. A tray item is looked at to RECOGNISE it, so nothing about it may
be cropped away: it is `object-fit:contain` in a **160px** box now, the
whole frame on a `--soft` letterbox that reads as deliberate. The bigger
box is also half of "better drag to drop movement" — **the thumbnail IS the
grab target**.

**280px → 380px**, with the grid still two columns, so every item goes from
~125px wide to ~175px. The tray OVERLAYS the canvas off Home (it does not
inset it, unlike Home's panel), so this costs canvas — which is the trade
that was asked for.

**SORT BY CATEGORY.** Chips rather than the Boards panel's segmented
control: that one holds three fixed states, this holds however many kinds
the tray happens to contain and has to wrap.

- **`_boardsTrayKind` is ONE definition of which bucket an item is in**, so
  the chips, their counts and the filtered list cannot disagree. It keys on
  `u.kind` — the same field the row's thumbnail already switches on — which
  means a **stashed image card** (`kind:'image'` beside its `cards`) files
  under Images, where a person looking for a picture would go, rather than
  in a bucket of its own.
- **The chips are DERIVED from what is present**, with counts. A chip for an
  empty category is a filter that leads nowhere, and with fewer than two
  kinds the row does not render at all — one kind of thing needs no way to
  narrow it.
- **THE ROW CARRIES ITS INDEX INTO `_editUnsorted`, NEVER ITS POSITION IN
  THE FILTERED LIST.** `boardsTrayDragStart`, `boardsTrayRemove` and
  `_boardsTrayHydrate` all address an item BY THAT INDEX, so a filtered list
  that renumbered its rows would drag out, delete and label a DIFFERENT item
  than the one under the pointer — silently, and worse the more you filter.
  That is the whole reason `_boardsTrayRows()` returns `{u,i}` pairs. The
  test drives the real drag under an active filter and checks the card that
  lands is the one that was grabbed; reverting to a renumbering filter fails
  six assertions.
- **The filter SELF-HEALS.** Drag the last link out and it points at a
  category that no longer exists; a panel showing nothing with no chip left
  to press reads as broken, so a filter with nothing behind it simply IS
  "all" until something lands in it again. Derived on read —
  `_boardsTrayFilter` is never rewritten.
- **There is therefore NO "nothing in this category" screen**, and that is
  not an omission: the heal makes an empty filtered list unreachable while
  the tray holds anything. The first cut carried a branch for it and **the
  test is what proved that branch was dead code** — a handled case that can
  never run reads, in review, like a handled case.
- Clicking a chip repaints the **list and the chips alone**
  (`_boardsTrayRepaint`), like the Boards panel's own repaint: a full
  `_boardsRenderCanvasAndWire()` would redraw every card and connector on a
  46-card board to narrow a list of five. The hydrate runs after, because
  every label is written in with `textContent`.

**A LATENT BUG THE TALLER THUMBNAIL EXPOSED, and the probe caught it on the
first run.** `.board-tray-list` is `flex:1` inside a flex column, so it has
a DEFINITE height, and its auto rows were being sized to an equal share of
it — **measured at exactly `(height − padding − gaps) / rows`**. With an
84px thumbnail the content happened to fit that share, so nothing showed;
the moment the picture grew, every item was squashed to **136px around a
160px picture** and each label was laid out entirely outside its own
`overflow:hidden` card. `grid-auto-rows:min-content` sizes the rows to
their content, so the list SCROLLS instead of crushing what is in it —
re-measured: rows 206/190/206, `scrollHeight` 643 against a 447px list.

**The first fix for that was wrong and the measurement is what said so.**
`aspect-ratio:1` on the thumbnail sizes circularly inside a grid item (the
row height resolves before the ratio does) and produced the same clipped
labels. A fixed height needs no circular sizing.

**What holds what, and the gap that made an invariant necessary.**
`smoke-layout` holds the geometry, the contrast and the hit-testing — its
Unsorted-tray fragment fails 4 jobs with `grid-auto-rows` reverted and 6
with the chip ink broken. **It cannot see a CROPPED picture**: put
`object-fit:cover` back and all six of its jobs still pass, checked. So the
no-crop rule — the actual reported bug — lives in
`tests/invariants.test.js` instead, with the minimum height beside it so a
future tidy-up cannot shrink the target back.

**Verified by reverting each piece:** the renumbering filter, the heal, the
derived chips, the stashed-image bucketing, the chips-under-two rule, the
filter ignored outright, and all three CSS changes. **And the panel was
looked at** — rendered in real Chromium with a portrait stand-in, which is
what shows the whole figure where the old box showed a midsection.

**Nobody has dragged out of it on a real screen** — the sandbox cannot
sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].

### Mood Boards — the Hand tool moves to the rail (Sept 2026)

Afnan, with the View menu open and an arrow drawn from its Hand row down to
the foot of the rail: *"i want this hand funtion to sit on side bar as it is
used very often."*

It was a row inside **View** — two clicks for a mode you flip constantly,
and **no state visible anywhere until you opened the menu again**. It is a
rail button now, directly after Fit, carrying the `.on` chip the Line tool
already uses. **It left the View menu rather than appearing in both**: a
toggle in two places is two things to find and two labels to keep in step,
the same "two surfaces for one action" rule that merged the rail and the old
selection bar.

**COMMENT CAME OFF THE RAIL TO MAKE ROOM, and that was FORCED rather than
chosen.** MEASURED with `scratchpad/measure-rail-hand.js` against the real
stylesheet in headless Chromium — never counted up from paddings, the
mistake this file records the rail making once already:

| tools | large tier | compact tier |
|---|---|---|
| 12 (before, and after) | 810px | 626px |
| 13 (Hand added outright) | 871px | 673px |

A 768px-tall laptop leaves about **631px** of stage (the canvas is a fixed
takeover, so only its own 50px top bar is above it). **Thirteen does not fit
and twelve does** — the `smoke-layout` rail check caught it on the first run
at both tiers (`scroll:868 client:863` large, `scroll:670 client:631`
compact) before any of this was reasoned about.

Given that, the tool to lose is the one **already sitting one click away on
a button you can always see**. The rail's `comment-board` opens
`boardsOpenComments(null)` — the board drawer — which is exactly what the
top bar's **Comments** button opens, and that button is permanently visible,
labelled, carries its own on-state and TOGGLES (the rail's only ever opened
it). It is also `${phone?'':…}`, so it exists at precisely the widths this
rail branch serves. **The phone keeps its own copy** in
`_boardsRailPhoneOverflow`, untouched.

- **Hand is NOT in `_BOARDS_RAIL_MAIN`, and that is what keeps it off the
  phone.** That list is the add-tools — it drives the "…" overflow, the
  drag-to-place flag, and **everything in it reaches the phone's More
  sheet**. A touch drag already pans unconditionally (`pointerType==='touch'`
  is the FIRST term of `wantPan`), so on a phone the toggle would be a
  control that changes nothing. Keeping it out of that list makes the
  exclusion structural rather than a branch somebody has to remember; the
  test asserts both the absence and the reason.
- **It takes no `--tool-*` hover colour, and neither does Fit.** The content
  tools are colour-coded because you pick one to *place a thing*; these two
  change how you *look* at the board. For a mode the affordance that matters
  is the `on` chip, not the hover tile.
- **The View menu's separator is now conditional.** Hand was the one row
  under it that always rendered, so a read-only viewer on a phone — no Snap,
  no Minimap — would have been left with a rule hanging off the bottom of
  the menu. Checked across all four role/width combinations, not reasoned
  about.

**Verified by reverting each piece**: Hand off the rail (8 assertions, one
naming `fit,trash` where `fit,pan` belongs), Hand before Fit, the `on` flag
dropped, the router case deleted, the View row restored, Comment put back
(`got 13, expected 12`), and Hand moved into `_BOARDS_RAIL_MAIN` (which the
phone assertions catch by name). **And the rail was looked at**, rendered to
a screenshot in real Chromium with the mode on — the one thing about this
round that could be seen from a session, since it needs no sign-in.

**Nobody has pressed it on a real screen** — the sandbox cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].

### Mood Boards — drag anything into Unsorted (Sept 2026)

Afnan: *"when inside a board you can drag anything link file image collum
etc and save it in unsorted so the board remains clean."*

The gesture is the small half. The big half is that **stashing was lossy
and nobody had noticed**, because the only route to it was a menu entry
and the four card types it could actually carry are the four people used
it on.

**A TRAY ITEM CARRIES THE WHOLE CARD NOW (`u.cards`), not a summary.** It
used to be hand-mapped — `imageUrl`, or `fileUrl`/`fileName`, or the link
fields, **else `{kind:'text',text:c.text}`**. A to-do has no `c.text` and
neither has a table, so "Move to Unsorted" on either turned it into an
**empty note**: a live data-loss bug reachable from the menu, not merely a
limit on the new gesture. Cards go through the same `_boardsEncodeRows`
boundary the trash uses — `rows` is an array of arrays, **Firestore
refuses those outright**, and `unsorted` is saved on the board document
exactly like `cards` is, so a stashed table is the same shape in the same
place. The old display fields are still written *beside* the card because
they are what the row's thumbnail and label read; they are a VIEW of the
card now, never the record of it. A row for a type the tray has no picture
for says which type it is (`COLUMN`, `TO-DO`, `TABLE`) through
`_boardsCardNoun`, the same type→word map the delete toast uses.

- **A CONTAINER TAKES ITS CONTENTS**, which is what "collum etc" asks for:
  a column parked without its children is an empty box, and children left
  behind are loose cards that used to be organised. Expansion happens
  inside `boardsTrayStashCards`, not in the callers, so the menu (which
  hands over one id) and the drag (which hands over a group it already
  expanded) cannot give different answers.
- **ONE ROW PER TOP-LEVEL CARD.** `_boardsStashRoots` decides which
  members of a group are the *reason* the others are there — by stored
  `columnId` for a column, by geometry for a frame, walking up so a column
  inside a frame rides with the frame. Five loose cards are five rows you
  can bring back one at a time; one column is one row that brings it back
  whole. Rolling a multi-selection into a single row would make the tray a
  place things disappear into.
- **Positions are stored RELATIVE to the root**, so the group lands in the
  shape it left in wherever it is dropped.
- **IDS ARE KEPT WHERE THEY ARE FREE.** A card's comments live at
  `mood_boards/{board}/comments` keyed by card id, so a card that goes to
  Unsorted and comes back keeps its thread. An id already taken — a remote
  merge put that card back while the item sat in the tray — is remapped,
  and `columnId` and the connectors are rewritten through the SAME map, so
  there is no branch that only runs in the rare case.
- **The lines come back too**, but only those with BOTH ends going: the
  trash's rule, since one whose other end stayed on the board has nothing
  to return to.

**THE UNDO SNAPSHOT HAD TO WIDEN, and that REVERSES the Stage 1 note
above.** `_boardsStateSnapshot` was cards and connectors only, which was
right while nothing moved data *between* the board and the tray. Stashing
broke it: Ctrl+Z restored the cards and left the copy in Unsorted, so the
same card existed twice — **an undo that duplicates is worse than no undo
at all**, and the toast promising Ctrl+Z would have been a lie. It also
closes one that was already there and had no symptom anyone would report:
the drag OUT of the tray pushes undo too, and Ctrl+Z used to take the card
off the board **without putting the item back** — the thing was simply
gone. Pan/zoom and typing are still deliberately outside it.
`boardsTrayRemove` still pushes no undo and still says "cannot be undone",
so that confirm stays true.

**THE GESTURE.** Dropping a dragged card on the Unsorted panel stashes it,
through `window.boardsTrayStashCards` — the SAME implementation the menu
calls, not a second stash path beside it. It is the Home panel drop
pointing the other way and wears the same `.panel-drop` dashed outline, so
there is one drop-target look whichever direction a card travels. The
drag's own undo entry is **popped** before the stash pushes its own, or
Ctrl+Z would put the cards back where they were *dropped* and need a
second press — the Home precedent exactly.

- **NOT ON HOME** (it has no Unsorted, and its panel drop already means
  "take this board off Home") and **NOT ON A PHONE** (the tray is the full
  width of the screen there, so it covers the canvas outright and there is
  no board left to drag a card across — the route stays the More sheet,
  which is what the phone audit settled for every gesture that does not
  survive 390px).
- **A board link is refused, and a group holding one is refused WHOLE.**
  Stashing a sub-board link would surface the child back in the boards
  list, which that card's own ✕ already does under a name that says so;
  and half-doing a mixed selection is worse than not offering the gesture.
  The target simply does not light up, so the refusal is visible before
  the pointer comes up rather than silent after it.
- **Locked cards stay put and are COUNTED** in the toast — the bulk-delete
  rule.
- **The menu also stopped offering this on Home**, where it pushed an item
  onto a board with no tray: saved on the document and reachable from
  nowhere, the stray-item state the panel has to apologise for. A small
  pre-existing bug, fixed in passing.

**THE PEEK ZONE, because a closed tray is not in the DOM at all.** Off Home
`_boardsTrayHTML` returns `''` when shut, so there would be nothing to aim
at. `_boardsStashZone` builds a 96px strip with `createElement` once the
gesture passes the drag threshold and removes it in the drag's own `up()`
(which runs on `pointercancel` too), so nothing sits over the canvas at
rest and a mid-drag render takes it with its container rather than
orphaning it. It is **`pointer-events:none`**: the drag runs on
document-level listeners and decides the drop by comparing the pointer to
the zone's RECT, so a zone that intercepted anything could swallow the
gesture it exists to serve. `tests/invariants.test.js` holds that, and
that no markup anywhere renders the class — verified by making it
`pointer-events:auto` and watching it fail by name.

**Verified by reverting each piece**, which is the only reason any of it
is claimed: the widened snapshot (both shapes — the true pre-change one
leaves the card in *both* places, which is the bug itself), the item's
`cards`, the container expansion, the drop hit test, the undo pop, the
board-link refusal, the both-ends connector filter, the row encoding, the
id remap and the container's card count each fail by name. Three of them
first crashed the suite instead of naming a finding, which is a blunter
failure than it should be, so every new assertion is null-safe.

**Two test lessons, both already in this file and both caught again.**
The undo assertion first ran against an EMPTY tray, where an undo that
wrongly wipes the whole array is indistinguishable from one that correctly
removes the row it just added — it seeds a row now. And breaking
`.board-tray-thumb-empty` by inserting a colour at the START of the rule
did nothing, because the rule declares its own `color` LATER and won;
reported as a clean pass, which reads exactly like "the fragment has no
teeth". **Confirm the break landed before believing either answer.**

`tests/smoke-layout.js` gained `boards — the Unsorted peek zone` (idle and
armed, both themes) and the tray fragment grew two stashed rows, one of
them a column with the longest label the tray produces.

**Nobody has dragged a card into Unsorted on a real screen** — the sandbox
cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].

### Mood Boards — "to do not moving properly", and the guard that caused it (Sept 2026)

Afnan sent a 24-second screen recording of a to-do card on DENIM DUMP 2K27.
**Read frame by frame with cv2** (900×952, 30fps): the card is grabbed by
its head strip — the bar carrying its name, its ✕ and a **grab cursor** —
and dragged, over and over, for **thirteen seconds**, and the card does not
move one pixel. Tracked by the card's own fill colour: x stayed at 378 from
frame 84 to frame 474 while the pointer left and returned eleven times. It
moves normally before and after, which is what made it read as intermittent.

**It is not intermittent. It is a dead grip, and three separate decisions
built it, each of them correct on its own.**

1. `boardsCardDragStart` called `setPointerCapture` **on the pointerdown**.
   A captured pointer **RETARGETS the click and dblclick that follow to the
   capturing element**, so a press that never became a drag stole the click
   from whatever was really pressed. This file has recorded that bug
   **five times under five names** — the delete ✕, the file card's Open, a
   table cell, a to-do item, a link's own anchor — and **every one was
   patched by hanging an `onpointerdown="event.stopPropagation()"` guard on
   the descendant.**
2. The second-video round made `.board-card-head` **`pointer-events:none`**,
   correctly: it is an absolute overlay across the card's first row, and the
   layout probe caught it eating a link card's URL field. **Its own
   `onpointerdown` has therefore never fired since** — a dead handler that
   reads in review exactly like a working grip.
3. So a press on the strip falls through to the row underneath — and on a
   to-do card that row is the task text, wearing one of the guards from (1).

**MEASURED rather than reasoned** (`scratchpad/measure-card-grab.js`, real
markup, real stylesheet, headless Chromium, hit-testing every point of the
strip): **42% of a to-do card's strip would start a drag, and none of its
middle.** The working 42% is an 8px sliver of left padding. And the exact
point in the video — mid-strip — lands on `.board-todo-text`, **shows
`cursor:grab`, and is BLOCKED**. That is the whole report, in one probe.

**The same measurement found a worse one nobody had reported: a link card
in either form state was draggable from NOWHERE — 0% of the whole card,
not merely of the strip.** `bodyDrag` excluded `type==='link'` ("they are
three form fields, and a drag starting in a text input would fight
selecting the URL"), which was right while the head was a real handle and
became a card that cannot be moved when it stopped being one.

**THE FIX IS THE CAUSE, NOT THE SYMPTOMS: the capture is LAZY now.**
`boardsCardDragStart` takes the pointer only once the gesture passes
`_BOARDS_DRAG_PX`, inside `move()`. A press that stays put never captures,
so a descendant's click and dblclick are never retargeted and **the guards
have nothing left to protect.** The listeners moved to the **document** —
without a capture the pressed element stops seeing the pointer the moment
it leaves — with a `pointerId` check so a second finger is a pinch and not
this drag, and `pointercancel` registered beside `pointerup` (a vertical
swipe on a to-do body is claimed by `touch-action:pan-y` and cancels).

What that let go of, and what it deliberately kept:

- **Gone: the guard on anything that is merely TEXT** — the to-do task text
  and list title, and a table's text cells. Each now drags like a note body
  drags, and each still double-clicks to edit. The table was the second
  instance the new probe found on its own: **~44% of a table card promised
  a grab and would not move**, since the grid inherits `cursor:grab` from
  the card body. The recorded cost of that guard — "a table drags by its
  chrome, not its cells" — was this same bug, unrecognised.
- **Kept: the guard on every real CONTROL** — the checkbox, the remove ✕,
  "Add a task…", a checkbox cell, the ✕ and the form fields. Its reason is
  different and still holds: a drag must not begin on something you are in
  the middle of pressing, and dragging to select the text in a field must
  not move the card.
- **The head's dead `onpointerdown` is deleted** rather than left beside a
  comment. The strip is chrome; the drag belongs to the body the press
  falls through to.
- **The link card gets `bodyDrag` like every other type**, and its edit
  form's three fields get the pointerdown guard they never had — which is
  what that exclusion was actually reaching for.
- **`body.board-dragging .board-world{user-select:none}`** plus a
  `removeAllRanges` at the threshold: the four pixels before the capture
  can start a text selection the drag would otherwise smear across the card.

**THE REGRESSION TEST IS THE INTERESTING PART, and the first version of it
was the wrong test.** It began as "most of the head strip must be
grabbable", which needs a threshold, and a threshold is an argument — it
flagged link forms and locked cards, which are *correctly* not grabbable.
The rule that needs no threshold and no list of card types is:

> **Wherever a card paints `cursor:grab`, a press there must start the
> drag.** Nothing else on a card may claim that cursor.

`tests/smoke-layout.js` hit-tests every point of every card and checks
exactly that. It is silent on a link form (its fields paint a text caret,
so they promise nothing), on a locked card (`.board-card-el.locked
.board-card-body{cursor:default}` — already there, which is the CSS
independently agreeing with the rule) and on a card with the pen on
(`cursor:crosshair`). **Verified by restoring the guard: it fails naming
`board-todo-text`, 990 of 2912 points.** A new fragment, `boards — every
card type can be grabbed`, renders all eight types selected so the strip is
painted and reachable.

`tests/invariants.test.js`'s old "ondblclick inside a drag surface needs the
guard" rule is **replaced, not deleted** — its premise (an eager capture)
is gone. What it guards now is the mechanism: the capture must come after
the threshold, the tracking must be on the document, the head must carry no
handler while it is `pointer-events:none`, and every text field a card
renders must still stop pointerdown. **If `setPointerCapture` ever moves
back onto the pointerdown, all five old bugs return at once**, which is
what that assertion exists to catch.

**`tests/harness.js`'s `document.removeEventListener` was a no-op** and had
to become real: harmless while every document listener was registered once
at load, and not harmless the moment a GESTURE registers them — a second
drag in one test would fire the first drag's stale handlers.

**Nobody has dragged a card on a real screen** — the sandbox cannot sign
in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"]. What IS measured, in a real browser, is that the exact point in Afnan's
recording now resolves to "the card drags" where it resolved to "BLOCKED by
.board-todo-text" before.

### Mood Boards — Draw on, Edit and Background (Sept 2026) — REVERSES "NOT BUILT"

Afnan: *"now do draw on, edit and background"*. The three tools the round
before had recorded as **NOT BUILT, and deliberately** ("annotating a
picture is a drawing surface, crop and rotate is an image editor, removing
a background needs a service"). Two of the three turn out to need neither a
dependency nor a service; the third is honest about what it needs.

**The rail was READ OFF THE FRAME at 82s** (second video, full resolution),
and it CORRECTS what was written here a round earlier. A selected image
card's rail in Milanote is

    Color · Labels · Reactions · Comment · Draw on · Edit · Background ·
    Caption · ⋯

with **no Rename** — the "Rename before Caption" claim was read off the
**to-do** card at 112s and applied to the wrong type. Rename is not lost:
`_boardsMoreItems` derives ⋯ from the right-click list minus whatever the
rail carries, so dropping it from the rail put it in ⋯ with no other edit,
the same algebra that already moved Replace and Download there. **None of
the three panels is ever demonstrated in either video** — the image card
leaves the screen at 88s — so everything below is built from the names and
the glyphs (a pen nib, crop marks with a rotate arrow, a dashed frame
around a picture) and none of it claims to match theirs.

**DRAW ON.** `c.strokes = [{c:<palette name>, w:<px>, p:[x0,y0,x1,y1,…]}]`,
one SVG overlay per card.

- **The points are FLAT, and that is not a style choice: FIRESTORE DOES NOT
  SUPPORT NESTED ARRAYS.** A list of `[x,y]` pairs inside a card inside the
  cards array is exactly the shape that meant a table's `rows` never
  persisted at all — every save refused with "Nested arrays are not
  supported", the only symptom a repeating "Save failed". Flat needs no
  encode/decode boundary of its own, so there is nothing to keep in step.
  The test **drives the real pointer handler** rather than reading a
  hand-written fixture, because a fixture could be flat while the handler
  pushed pairs and the rule would still read green.
- **Normalized 0..100 of the card's BODY box**, with `preserveAspectRatio=
  "none"`. The trade-off is stated rather than hidden: a stroke stretches
  with the card, so resizing non-proportionally turns a circle into an
  ellipse and slides an annotation off what it was circling. Glueing
  strokes to the PICTURE instead needs the natural dimensions the Edit tool
  goes and fetches, so it would be unusable on every card written before
  this. The body is what you see and needs nothing stored.
- **The overlay is a DIV wrapping the svg.** An `<svg>` is a REPLACED
  element: given `top:0` and `bottom:N` with no height it takes the
  viewBox's intrinsic 1:1 ratio instead of stretching — **MEASURED at 240
  tall inside a 360 card**. A div stretches; the svg fills it.
- It is a **SIBLING of the body**, not a child, so one rule covers every
  card type: the head is an absolute overlay and the foot sits below the
  body, so the body runs from the card's top edge down to
  `_boardsCardChromeH(c)` above its bottom, which the render sets inline.
  **z-index 3 — under the head strip's 4**, or it would swallow the delete
  ✕; `pointer-events:none` unless the pen is on this card. `smoke-layout`
  catches both (making it `auto` at z 9 fails naming `svg.board-draw
  drawing` as covering the ✕).
- **ONE UNDO ENTRY PER STROKE**, pushed before the stroke is appended. A
  drawing tool where Ctrl+Z wipes the session is not a drawing tool, and
  the rail's "Undo stroke" is the same action under a name you can see.
- **It is the rail's SIXTH mode** (nothing selected / a card / a line / a
  cell / text / drawing) and outranks all of them. Like line mode it is
  **reset on board open** — a mode that survives leaving the board is the
  bug the QA round found in `_boardsLineMode` — and on selecting anything
  else, and on Escape (read BEFORE the editable bail, like Escape and
  Alt+Arrow already are).
- **On a PHONE the pen's settings go behind one button.** The rail there is
  a horizontal dock, and six colour swatches beside three width buttons and
  three labelled tools ran off the right edge at 390 and 360 — **found by
  `tests/smoke-phone.js`, not by reading**. Phone rail: `Done · Pen · Undo ·
  Erase`, with Pen opening a bottom sheet, the pattern Colour, Labels and
  Reactions already follow there.
- The PNG/PDF exporter draws the strokes from the same `c.strokes` — one
  drawing, two renderers, the rule this module holds for connectors.

**EDIT — crop and rotate, and deliberately NOT a Cloudinary transform.**
`a_90/c_crop,x_…` was the obvious route and it is the wrong one here: ~~the
sandbox cannot reach `cloudinary.com` AT ALL, so the string could only be
constructed and hoped for — the one thing this file's ground rule forbids.~~
*(SUPERSEDED premise, 29 Sept 2026: `cloudinary.com` answers from a session; whether a
transform string works on this account's delivery URLs was not tried, and the account's add-ons
need its login — so the reason is "unverified", no longer "unreachable".)* The arithmetic
needs no service, no add-on and no network, and it is measurable in a browser from a session.

- `c.rotate` ∈ {90,180,270} and `c.crop` = {x,y,w,h} normalized **within
  the ROTATED frame**, so rotating after cropping does not rewrite the
  crop. Both non-destructive: the stored `imageUrl` is never touched,
  Reset puts the whole picture back, and a card with neither field renders
  through the same plain `object-fit` path it always did — **nothing
  migrates**.
- **`_boardsImgGeom(c,boxW,boxH)` is the ONE definition**, pure, read by
  the DOM render AND the export canvas, so a crop cannot look one way on
  screen and another in the PNG. The element is laid out UNROTATED and
  turned about its own centre, because that is the only placement CSS and
  canvas agree on. **MEASURED in headless Chromium** (`scratchpad/
  measure-imgtools.js`) against five cases, every one exact: a 90° turn of
  a 1000×1500 covering a 360×240 card; the middle half drawn 480×720 at
  −120,−240 in a 240 square; a crop of a rotated picture 600×400 at −60,0.
- **`_boardsCardBodyBox` and the 2px that mattered.** `*{box-sizing:
  border-box}` so `c.w` includes the card's 1px borders — **except on a
  photo card, which has none** (`.board-card-el.type-image.photo{border:
  none}`). The first cut subtracted 2 everywhere and left a 2px strip of
  the card showing along one edge of every cropped picture. Measured both
  ways: 240 for a photo card, 238 for everything else.
- **`_BOARDS_CHROME_H.caption` was wrong: 27 → 30.** Re-measured while
  building this: `.board-caption` is 13px at line-height 1.4 (18.2) + 5px
  padding top and bottom + a 1px border-top = **29.2**, so a captioned card
  at its minimum clipped 2px off its own caption. Rounded UP, because
  over-counting a box costs a hair of a cover-fitted picture while
  under-counting leaves a strip of the card showing through.
- **Known slack, unchanged:** with BOTH a label row and a reaction row the
  foot's padding is counted twice (the documented 7px), so the overlay and
  the cover-fit are 7px conservative on such a card. Measured: a real foot
  is 54.9 against the constants' 62.
- **A fixed overlay, not an in-card editor** — a crop handle inside a 240px
  card on a board at 40% is a target nobody can hit, and the card is where
  you judge the RESULT. `100dvh`, not `inset:0`.
- It **opens by loading the picture at its ORIGINAL url** and refuses
  rather than guess if that fails: the natural size is what the whole
  geometry is expressed in, and a card written before this carries none, so
  the editor is what supplies `c.imgW`/`c.imgH`. Apply stores them WITH the
  edit and **re-fits the card through the same `_BOARDS_IMG_CARD_W`/`MAX_H`/
  `MIN` clamps a freshly uploaded picture goes through** — otherwise a
  portrait crop of a landscape photo sits in a landscape box and is cropped
  a second time by `object-fit`, the bug `_boardsFitImageCard` exists to
  remove.
- **Rotating carries the CROP with it** (a quarter turn maps (x,y,w,h) →
  (1−y−h, x, h, w)), so the framing stays where it was instead of jumping
  to a different part of the picture. Rounded to 6dp — `1-0.2-0.4` is
  `0.39999999999999997`, and a round trip has to come back exactly.

**BACKGROUND — two things on one menu**, the way the board look sheet put
four ways to fill a tile on one sheet.

1. **Remove the PICTURE's background** (`c.nobg`) — a Cloudinary
   `e_background_removal` DELIVERY component, so nothing is re-uploaded and
   clearing the flag puts the original straight back. It is a **PAID
   ADD-ON and whether this account has it CANNOT be checked from a
   session**; the menu says so in a note rather than letting a broken
   picture say it, and `boardsNoBgFailed` clears the flag, repaints and
   names the add-on when the `<img>` reports an error. The **export reads
   the same delivery URL**, or the background would come back in the PNG
   and the PDF only.
2. **Use the picture as the BOARD's background** (`b.bgImage`/`b.bgFit`) —
   "board backgrounds" has been on this file's deliberately-missing-vs-
   Milanote list since the parity round, and a picture already on the board
   is the obvious place to set one from. **`mood_boards`' update rule
   carries no field allow-list, so this needs NO `firestore.rules` change
   and no republish.** The URL is validated on the way in AND again in the
   save payload with the anchored `_boardsCoverUrl` — it goes straight into
   a CSS `url()`, and `res.cloudinary.com.evil.test` must not pass.
   It paints on **its own element inside `.board-stage` and outside
   `.board-world`**: the stage already carries a background-image (the
   dot-grid cue) and two would fight, and a background that panned with the
   cards would be a picture nobody could ever see the edge of.

**Verified both ways**, each by reverting it: the photo-card border term
(fails naming the body box, 238 vs 240), nested stroke points (fails with
`[[10,10],[40,60],…]`), the undo-per-stroke push (0 vs 1), the board-open
reset (`p` vs null), the crop rotation (the framing does not move), the
export's nobg URL, the overlay's z-index and its div wrapper, the board
background's validation, the phone pen rail (`draw:clear` off the right
edge), and the editor's own ink (1:1 in both themes).

**A test lesson, the `_pending` hazard wearing a THIRD face.** The
board-open assertion first shared its block's app instance, so every later
synchronous section in the suite ran before the await resolved and left
`_boardsDrawOn` in some other state — **it passed with the reset deleted**.
It has its own `loadApp` now. And `tests/smoke-phone.js` learned to skip a
rail button the renderer greyed out: it carries no `data-act`, so
hit-testing it reports the rail itself — a false positive of the same shape
as a scrolled-away control.

**Nobody has seen the pen, a cropped picture, the editor or a board
background on a real screen** — the sandbox cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].

### Mood Boards — the image card, like Milanote's (Sept 2026)

Afnan: *"now do the image card like milanote."* Read off the video at 34s
and 112s (4× zoom of one photo card): **a photo is the whole card** — no
strip, no border, no name text, corners reading as square-to-barely-rounded
at that resolution — with **a small comment-count badge in its top-right
corner** as the only chrome. Selected (112s), its rail is **Color · Labels ·
Reactions · Comment · Rename · Caption · ⋯**. **Milanote's hover state on a
photo is NOT in the video** — that half is built from our own heading card,
and is not claimed to match.

- **The head strip STAYS in the DOM and becomes an overlay** (`.photo`,
  set by `_boardsIsPhotoCard(c)`: an image card that has its picture and
  is not uploading). It is the drag handle a locked card still needs and
  it holds the name, the padlock and the delete ✕, so removing it would
  have been four features; overlaying it costs nothing. Literal white ink
  on a **solid `rgba(0,0,0,.6)` floor** — the scrim lesson: a fade to
  transparent measured **1:1 in light** over the white stand-in picture
  (verified by putting the fade back). An EMPTY image card and one still
  uploading keep the ordinary strip: a card whose only chrome shows on
  hover is an invisible box until it has something to show.
- **Hidden by VISIBILITY, not only opacity.** An `opacity:0` strip still
  takes the pointer, so on a phone — no hover — a tap on a photo's top-right
  corner would have reached an invisible delete ✕. `visibility:hidden` makes
  it un-hit-testable; the first tap selects the card, which shows the strip
  (`.selected`, the same class hover uses). **The heading card's overlay
  still has the opacity-only shape** — same exposure, not touched here.
- **THE CROP IS GONE, and that is the bigger half.** `_boardsFitImageCard`
  sets `c.h` to the PICTURE's height, and the render then put a 28px strip
  inside that height — so `object-fit:cover` cropped 28px off every fitted
  picture since the day the fit shipped. **Measured in headless Chromium
  (`scratchpad/measure-photo.js`): a 1000×1500 photo fitted to 240×360 drew
  its picture at 238×332 before, 240×360 after.** `_boardsMinCardH` charges
  a photo no head height now, the way it already charged a heading none;
  caption, labels and reactions still grow it. **Existing cards are not
  touched** — the box is the same size, only the picture fills it.
- **The badge is emitted OUTSIDE the head on a photo**, pinned to the
  picture's corner under the same `board-cmt-<id>` id the painter fills, so
  `_boardsPaintCommentBadges` needed no change. **It cannot overhang the
  corner the way Milanote's does** — the card clips its own content — and
  it keeps the app's `--accent-warning` chip, not Milanote's blue.
  **The layout probe found it sitting exactly on the ✕** in the strip (both
  in the top-right); the strip carries `padding-right:30px` so the ✕ sits
  left of the badge. Found by `smoke-layout` before shipping, not by a
  screenshot after.
- **A Top strip colour on a photo still paints.** The photo rules are the
  SAME specificity as the tint rules and sit BEFORE them, so `.tint-<n>`
  wins the background; a `[class*=" tint-"]` rule hands the ink back to
  `var(--text)` for that case (white on a soft tint would be 1.3:1).
  `.locked` (amber pair) and `.tint-custom` are later and higher, so they
  win exactly as on any card — measured: green-soft/`#111`, amber-soft/
  amber, in both themes.
- **The rail for an image is Milanote's exactly**: ~~Rename BEFORE
  Caption~~ — **WRONG, corrected the same week**: that was read off the
  TO-DO card at 112s. The image rail carries **no Rename** and three tools
  this note never saw (Draw on · Edit · Background); see "Draw on, Edit and
  Background" above. **Replace / Download are off the rail** — not lost, because
  `_boardsMoreItems` derives ⋯ from the right-click list minus the rail,
  so taking them off the rail put them in ⋯ on its own (asserted, with the
  "nothing lost between the two" algebra). **A file card's rail is
  unchanged** — it was not in the video.
- **The PNG/PDF export draws no strip on a photo** and clips it at the
  same 4px radius, so the export is the shape the screen is; it used to
  draw a 20px strip the screen drew at 28.

`tests/boards.test.js` (+24) holds the predicate, the badge placement, the
head cost and the rail; `tests/smoke-layout.js` gained **`boards — photo
cards`** (three selected photos — plain, tinted, locked — a badge painted
on an unselected one, the minimum-height photo with caption, label and
reaction, and an empty image card), over a solid WHITE picture so a scrim
that fades is caught. Verified both ways: restoring the head cost fails
"a photo needs no head height" (`got 120, expected 92`); the fading scrim
fails the fragment at 1:1 in light; dropping the padding fails it naming
`board-cmt-badge on-photo` as the coverer. **Nobody has seen a photo card
on a real screen** — the sandbox cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].

### Mood Boards — the colour panel, like Milanote's (Sept 2026)

Afnan: *"now do the color panel on the card like milanote."* Read off the
video at full resolution (36.6–37.6s): **Background | Top strip** tabs,
each with a glyph (a filled tile; an outlined tile with a thick top edge);
a **5-wide grid** of twelve tiles with the current pick ringed — default,
grey, teal, green, tan, yellow, orange, red, pink, purple, sky, blue, and a
checkerboard "transparent" — a divider; a row of seven **"A" tiles**, each
a pastel paper with a coloured A; a divider; a row of colours **taken from
the board's own pictures** (reds, browns and greys on that board); and
**Custom color…** with a colour wheel. Picking red made the note red at
once (38s).

- **The palette IS Milanote's now: eleven names plus none**
  (`_BOARDS_COLORS`), in the video's order. Orange keeps the name `amber`
  because existing cards store it; **"transparent" is deliberately not
  built** — our canvas is a plain surface, so it would be "none" twice.
  Six new token PAIRS (`--sw-<name>` / `--sw-<name>-soft`, both themes)
  join the five accents, and **`_BOARDS_COLOR_TOKENS` is the one
  name→token map**: the CSS rules are generated from it and the exporter
  reads it, so a name cannot paint on screen and vanish from the PNG. Blue
  and purple gained the head band the other strips already had (they had
  no soft token when they shipped). Every palette-keyed rule set — cell,
  column, frame, strip, paper, swatch, rail tile, heading — carries all
  eleven; the invariant that every `_boards*` helper is defined still holds.
- **The "A" row is seven PAPER-AND-INK presets** (`_BOARDS_CARD_THEMES`),
  each a paper name and an ink name from the same palette, so a pair
  inverts with the theme like any single colour. `c.ink` is new and is
  painted by `.ink-<name>` on the body; **it is set only by a preset, and a
  plain paper pick clears it** — red ink kept across a pick of red paper is
  the failure that rule prevents. Every preset was MEASURED with real text
  in both themes: **5.30–8.46:1 light, 5.16–7.98:1 dark**; every paper
  under `--text` reads ≥ 15:1 light / ≥ 11:1 dark. The strip tab has no
  presets — a preset is paper plus ink, and the strip is neither.
- **"From this board" is DERIVED at panel open** (`_boardsBoardPalette`):
  the image cards already in the DOM are drawn onto a 16×16 canvas and
  their pixels bucketed (`_boardsPaletteAccumulate` / `_boardsPalettePick`:
  4-bit buckets, mean colour per bucket, near-twins folded, capped at
  eight). Nothing is stored. They load with `crossorigin="anonymous"` — the
  same CORS-enabled entry the exporter relies on — and a picture the host
  would not let us read taints its canvas and is skipped, so one picture
  costs one picture, never the row. Cached per set of pictures, since the
  live panel repaints on every pick. **The row does not exist in the node
  harness** (no canvas), which is asserted; the pixel maths is driven with
  synthetic pixels instead.
- **A LITERAL colour on a card is allowed now, and only through validation.**
  A "from this board" tile or Custom colour… stores a `#RRGGBB` in `c.bg`
  or `c.color` — `_boardsColorValue` is the one gate (a palette name, or
  `_boardsValidHex`, else none). It paints as `.bg-custom` / `.tint-custom`
  with the hex in `--card-bg` / `--card-strip` **and its ink computed by
  `_boardsInkOn` in `--card-ink` / `--card-strip-ink`** — the board tile's
  rule: a literal ink is right where the background is literal too, so it
  reads in both themes without inverting. Nothing unvalidated reaches a
  style attribute (`_boardsCardColorClasses` / `_boardsCardColorStyle`;
  garbage stored on a card paints nothing, asserted). The rail's Color tile
  reads a literal inline the same way. **This reverses the first colour
  panel's "no Custom colour…"** — that note feared a literal paper under
  `var(--text)`; the computed ink is what answers it.
- **Custom colour… reuses the HSV sliders** through a third picker target,
  `{kind:'card', id:'bg'|'strip'}`, routed by the existing
  `_boardsColorCurrent` / `_boardsColorApply` pair rather than a second
  picker; the sliders' "‹ Presets" reopens the panel on the tab it left.
  The panel is a `.board-ctx` and the sliders are a sheet, so the panel
  closes first.
- **The phone's Colour sheet** gets the widened palette and the presets
  row; the board-palette row and Custom colour… are desktop-only this
  round.

**The probe had been measuring EMPTY note bodies, found here.** The colour
fragment filled its bodies by matching `class="board-text-body"`, but the
real markup is `class="board-card-body board-text-body"` — the match never
fired, so every paper in that fragment (and the min-height note in the
labels fragment) was measured with no text at all, from the day it was
written. Found by making `--sw-teal` equal to its soft and watching only the
A tile fail. Both fills match the real class list now; the same break fails
the card body at **1:1** as well. **A fragment that hydrates text must be
checked by breaking the ink, not by reading the fill.**

**Nobody has seen the panel, the presets or a literal-coloured card on a
real screen** — the sandbox cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].

### Mood Boards — phone share: "Share → Groovy Ops" (Sept 2026)

The first gap built from the Milanote gap study (four research agents,
28 Sept 2026; Milanote itself is unreachable from the sandbox, so a Claude
in Chrome study was briefed to fill in how it looks and behaves). The
installed app now appears in the phone's **Share** menu; a shared photo,
file, link or text lands in the **Unsorted** of a board the person picks.

- **Three halves, one route.** `manifest.json` `share_target` (POST,
  multipart, file field `files`) → `sw.js` `handleShare` parks the share in
  Cache Storage (`groovy-share-inbox`: a `/__share/<id>/meta` JSON entry
  plus one entry per file) and 303s to `/index.html#share=<id>` →
  `js/boards.js` reads it back through the existing deep-link consumer
  (`_boardsParseHash` / `_boardsConsumeDeepLink`, same Creative Hub gate).
- **The bucket is NOT named `groovy-ops-*`** — the activate handler deletes
  every such cache from a prior version, and a deploy landing between the
  share and the page reading it must not eat it. Entries older than a day
  are swept on every share.
- **A picker, not an inbox board.** Recently opened boards first, search by
  name; Home (no Unsorted), templates and boards you cannot edit are left
  out. `_boardsSharePlan` is the one pure decision: Android usually puts
  the link INSIDE `text`, so a link found there wins; otherwise the text
  (or title) becomes a note. Files go through `_boardsTrayAddFiles`, so the
  35 MB limit and the Cloudinary upload are the ones every other route uses.
- **Forgotten only once delivered.** Closing the picker keeps the share
  until the sweep, so a mis-tap is not data loss. An account without the
  hub is told and the share is dropped.
- Classes are `board-sendto-*` — `board-share-*` already belongs to the
  board's Share (people) modal.
- `netlify.toml` 303s a POST to `/share-target` to `/index.html` when no
  service worker controls the page (first open) — the share is lost there,
  but the person lands in the app rather than on an error. **Unverified**
  that Netlify applies a 303 redirect to a POST.
- `tests/share-target.test.js` (47) runs the real `sw.js` handler against a
  fake Cache Storage and the real page flow end to end. Verified by
  reverting the text-link search (5 fail), naming the bucket `groovy-ops-*`
  (3) and not dropping a refused share (1).
- **Nobody has shared into the app from a real phone.** Android only offers
  a share target for an INSTALLED PWA, and may need the app reinstalled (or
  a while) before the new manifest is picked up. iOS Safari does not
  support Web Share Target at all — iPhones will not see it.

### Mood Boards — Move to board… (Sept 2026)

The second Milanote gap. **The rule is Milanote's (help centre, search
summary — not seen in the product): a card moved to another board lands in
THAT board's Unsorted.** This is the menu half — right-click, ⋯ and the
phone More sheet, in the clipboard block after Move to Unsorted. **The drag
half (hold a card over a breadcrumb until that board opens) waits for the
Claude in Chrome study's measured hover time**; it will call the same
`window.boardsMoveCardsTo(targetId, ids)`.

- **It is the stash aimed at another board**: `_boardsExpandGroup` (pulled
  out of `boardsTrayStashCards`, which now calls it too — a column takes its
  children the same way in both) and `_boardsStashItem` (the whole card,
  rows encoded; only lines inside one row travel — the Unsorted rule).
- **The target is written FIRST, in a transaction that appends to the
  SERVER's `unsorted`**, never this tab's copy; only once it commits are the
  cards taken off this board. A failed write moves nothing and says so. It
  needs a connection, like every transaction.
- **Ctrl+Z must not bring a moved card back** — it now lives on another
  board, and a restored copy here would be the same card twice.
  `_boardsPurgeHistory` strips the moved ids from every undo/redo snapshot
  and keeps the rest of the history; the toast says undo will not return
  them.
- Refused: a board link (as in the stash), this board, Home (no Unsorted),
  templates, boards you cannot edit; locked cards stay and are counted.
- **Comments on a moved card are not carried** — they are keyed by card id
  under the source board's `comments` subcollection. **Known race:** someone
  with the target board open who saves its head before their live listener
  adopts the new Unsorted would write their older copy over it.
- Activity `Board cards moved` falls in Monitor's Process bucket (checked).
- `tests/board-move.test.js` (28). Verified by reverting: appending to this
  tab's copy of the target, dropping the history purge, dropping the board-
  link refusal — each fails by name.

### Mood Boards — sharing roles: edit, comment, view (Sept 2026)

The third Milanote gap (help centre, search summary: a board is shared per
person as edit, comment-only or view-only). **`firestore.rules` CHANGED —
it needs a republish.**

- **Two lists beside `sharedWith`:** `sharedView` and `sharedComment`. A
  person on `sharedWith` and on neither list can EDIT — which is what every
  board shared before this already meant, so nothing migrates.
  `sharedWith` stays the read list (the `array-contains` query and the read
  rule are untouched). `_boardsShareRole(b,email)` is the one reader;
  `_boardsSharePatch(picks)` builds the three fields from the sheet (pure).
- **`_boardsCanEdit` respects the role**, and every one of its ~116 call
  sites follows with no edit. `_boardsCanComment` (edit, or the comment
  role) gates the comment box, Reply and `boardsAddComment`; Resolve stays
  an editor's. The top bar shows **View only** / **Can comment**.
- **Roles only mean something on a PRIVATE board** — a TEAM board is
  editable by everyone (Stage 6), and the share sheet says so.
- **A HOLE CLOSED:** before this, anyone on `sharedWith` could rewrite
  `sharedWith` (add anyone) and even `ownerUid`, because the update rule
  never looked at which fields changed. Sharing fields (`sharedWith`,
  `sharedView`, `sharedComment`, `ownerUid`) are now the board owner's or an
  app owner's (`boardSharingUntouched()`); the share sheet opens only for
  them (`_boardsCanManageShare`). **Visibility is deliberately NOT in that
  list** — any editor can still flip TEAM/PRIVATE, as before; recorded, not
  changed.
- Rules: `boardSharedEditor` / `boardSharedCommenter` / `canEditBoard`;
  comments and the activity feed accept a commenter (`canCommentParent`),
  trash and comment updates stay editors'.
- **Verified in the real emulator** (`tests/rules-emulator-boards.js`,
  26/26, share payload built by the app): against the PREVIOUS rules 12
  fail, including the escalation and the ownership takeover. Client half:
  `tests/board-roles.test.js` (27) — reverted role check (7 fail), compose
  gate (1), share-sheet gate (1). Layout: `boards — the share sheet with
  roles`, which caught a long name pushing the @username out of the row
  (the name wraps now). **It cannot measure the role dropdown's own text**
  (the probe skips `<option>`) — checked by breaking it.
- **Nobody has used a role on a real screen** — the sandbox cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].

### Mood Boards — notifications to the bell (Sept 2026)

The fourth Milanote gap (help centre, search summaries). Board events go to
the **same bell** as everything else — `hrm_notifications`, `forUser` =
USERNAME, deterministic ids, `source:'moodboards'` — so no new panel, badge
or rules change. The Board's inbox filters on its own `source` client-side
too, so these never appear there.

- **A comment** tells the board's owner, everyone who already wrote in that
  thread (a card's, or the whole-board one) and the author being replied to
  (as "X replied to you"). Never the writer. **Only people who can READ the
  board** (`_boardsCanReadAs`, the read rule from the client) — a private
  board's comment text must not land in someone else's bell. App owners are
  NOT readers of a private board ("private means private"), so they are not
  told. Recipients: `_boardsCommentRecipients` (pure). Comments now store
  `byU` (the username); older ones are traced by display name.
- **Assigning a task** tells the assignee (not yourself, not someone who
  cannot open the board, not a re-assignment to the same person). The
  assignee is a USER_DEFS NAME (`it.who`), mapped to a username.
- **Due reminders** (today or overdue, not done) are raised by the
  ASSIGNEE's own device once a day when the board list loads
  (`_boardsRaiseDueReminders`, the Marketing M5 pattern), written only if
  absent so a dismissed one stays dismissed that day. **Nothing fires while
  nobody opens Mood Boards**, and the bell itself is read on HRM load, not
  live — both pre-existing shapes, not changed here.
- **The bell renders title and message RAW**, so `_boardsNotifRow` escapes
  both. **"View" opens the board on the card**: `actionUrl` is a
  `#board=…&card=…` deep link; `js/shared.js` `_hrmNotifAction` (cross-track,
  one additive branch) hands a `#…` url to `location.hash`. Ids are cut to
  `[A-Za-z0-9_-]` because the url is interpolated into an onclick.
- A notification that fails to write never fails the comment or assignment.
- **Not built:** @mentions (their own gap), email, "changed since your last
  visit". `tests/board-notify.test.js` (27): reverting the reader filter
  (2 fail), the escaping (2) and the only-if-absent check (1).

### Mood Boards — video in a link card (Sept 2026)

The first gap built from the **Claude in Chrome study** — five GitHub issues
filed 28 Sept 2026 (#92 getting content in, #93 moving and copying, #94 new
card types, #95 trash and templates, #96 sharing and notifications), each
fact labelled SEEN / MEASURED / HELP / UNKNOWN. **Read the matching issue
before building any remaining Milanote gap.** The study's own limits: it
could only do atomic drags (so no hover-to-open timings or drop cues), had
no second user, phone or extension, and attached no screenshots.

From #94 §12: **a YouTube link is not a separate card type — it is the link
card with its preview turned into a player.** A 16:9 black area, the
thumbnail, a centred 56px `rgba(0,0,0,.6)` ▶ circle; clicking ▶ swaps in the
provider's iframe with autoplay and it plays INLINE with the provider's
controls. The existing preview toggle hides and shows it.

- **`_boardsVideoOf(url)` is the one decision, pure:** youtube.com (www./m.)
  watch / shorts / embed / live, youtu.be, vimeo.com/<digits>[/<hash>], a
  `t=`/`start=` time carried. The HOST is matched exactly
  (`youtube.com.evil.test` is not YouTube) and the id is re-validated
  against the provider's shape before it goes into a URL.
- **Nothing loads from YouTube until ▶** — no player and no tracker per
  video on open — and the embed is `youtube-nocookie.com`. The thumbnail is
  the fetched (Cloudinary-mirrored) preview picture, else YouTube's own
  `i.ytimg.com` still; Vimeo has no id-based still and shows black until
  the preview fetch lands.
- **▶ swaps ONE element** (`window.boardsVideoPlay`). Playing is per viewer
  and per visit (`_boardsPlaying`, reset on board open), never stored.
  **KNOWN LIMIT: a full re-render restarts a playing video** — Milanote keeps
  its iframe mounted; moving an iframe in the DOM reloads it, so matching
  that would mean never rebuilding the card.
- A video card is born **340 × 300** (`_BOARDS_VIDEO_W/H`; Milanote 338 wide
  with a 338×189 media area), sized immediately rather than after the fetch,
  and only while still at its birth size.
- **Not built:** uploaded video files (autoplay/loop are for uploads only in
  Milanote — HELP), the separate "Link info" toggle, and audio / map cards
  (their own gaps, specified in #94 §13–14). **Vimeo is unverified** — the
  study did not try it; built from the documented embed URL.
- `tests/board-video.test.js` (27). Layout fragment `boards — a video link
  card` (over a white stand-in thumbnail): making the play button
  unclickable fails it; shrinking the card does NOT (the video area yields
  its height, which is correct).
- **Nobody has pressed ▶ on a real screen** — the sandbox cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].

### Mood Boards — audio and map in a link card (Sept 2026)

#94 §13–14, the same idea as video: the link card's preview area becomes the
provider's player. `_boardsEmbedOf(url)` (pure) is now THE decision —
video (via `_boardsVideoOf`), audio, map — and `_boardsEmbedSize` the one
birth size (340 wide; a player's own height + `_BOARDS_EMBED_META_H` 110).

- **Spotify** (track / album / playlist / episode / show / artist, 22-char
  id, `intl-xx/` prefix allowed) renders its LIVE embed immediately — what
  Milanote does — 80px for a track, 152 otherwise, `loading="lazy"`.
  **This deliberately differs from video**, which waits for ▶.
- **SoundCloud** (`soundcloud.com/<user>/<track>`, system pages refused) is
  artwork + ▶, then the 145px "visual" player with auto_play.
- **Google Maps** (`google.com/maps` place / search / `@lat,lng,Nz` /
  `?q=`, and `maps.google.com`) is a LIVE map; the wheel zooms the map, not
  the board, because the event goes to the iframe's document (as SEEN).
  **Milanote uses the Maps Embed API, which needs a key we do not have;
  ours is the keyless `maps.google.com/maps?q=…&z=…&output=embed` — long-
  standing but NOT a documented API, unverified.** If maps come up blank,
  that is the first thing to check (the fix is a key + the Embed API).
  Short links (`maps.app.goo.gl`) stay ordinary links.
- **A fixed-height player sets the card's floor** (`_boardsMinCardH`:
  player + link info), because the layout fragment showed a shorter card
  pushing the title out; the render grows an old card, nothing migrates.
- Tests: `tests/board-video.test.js` (45 now); layout fragment `boards —
  video, audio and map link cards` (1900 only — five 340px cards in a row),
  which names the title when a Spotify card is squeezed.
- **Nobody has seen these on a real screen.** Spotify, SoundCloud and Maps
  are all unreachable from the sandbox.

### Mood Boards — Tab stays in the note (28 Sept 2026)

GitHub #97 (Afnan's own side-by-side test against Milanote), bug 1:
**Tab in a note moved focus out of the card and whatever was typed next
was lost** (or fired a board shortcut). A note body had no key handling at
all, so the browser did its default. `_boardsNoteTab` is read in
`_boardsOnKeydown` BEFORE the editable bail (the note IS the editable),
only while `_boardsEditingEl` is a `board-txt-*` field and never with
Ctrl/Cmd/Alt: in a list item it runs the browser's `indent`/`outdent`
(a nested `<ul>`/`<ol>`, which the sanitiser already keeps); anywhere
else Tab inserts four no-break spaces (a `\t` collapses — the body is not
`white-space:pre`, and making it so would change how every existing note
renders); in a heading it is simply kept. A to-do keeps its own Tab
(indent a task). `tests/board-notetab.test.js`. **Nobody has pressed Tab
in a note on a real screen yet.**

**Present kept a note's structure (#97 bug 3, same day).** A note slide
drew `c.text` — the note with every line, list and colour stripped — so it
read "test- bullet one1. numbered…". A note carrying `c.rich` now draws it
as `.bp-body.rich`, through **`_boardsSanitizeRich`, the same boundary the
canvas uses** before stored markup touches the live DOM (never `c.rich`
raw), with em-sized list/heading/code/quote rules so it scales with the
slide. Checked in real Chromium: nested lists and a colour survive, an
`<img onerror>` and a `<script>` are stripped and do not run.
`tests/board-present.test.js`. **Known edge, not changed:** a note whose
only line breaks are Shift+Enter `<br>`s counts as "plain", so it is
stored as `c.text` alone and loses those breaks on the canvas too.

**A board tile counts its Unsorted (#97 bug 4, same day).** After "Move to
board…", LAB A's tile still read "0 cards" — true of its canvas, but the
card had landed in its Unsorted, so the move looked like it had failed.
The sub-board card and the Home panel row now add "· N in Unsorted"
(`_boardsUnsortedCount`: tray ITEMS, one per row, however many cards a
stashed column carries). The move already mirrors the target's `unsorted`
into `moodBoards`, so the tile updates the moment the move lands. Guarded
in `tests/board-move.test.js`.

**The board picker stopped jumping (#97 bug 5, same day).** `.board-sheet`
is bottom-anchored and sized to its content, so a search that shortened the
"Move to a board" list shrank the sheet and dropped its top edge — MEASURED
in real Chromium at **182 → 499** after one search. `.board-sendto-list`
has a FIXED `height:min(52vh,420px)` now (was `max-height`): 182 → 182,
and 218 → 218 on a 360px phone. The same report had it "partly under the
new-version banner": that banner (`js/shared.js`, fixed, bottom:0,
z-index 2000) measures **53px** on desktop and **83px** at 360 (it wraps),
so `body:has(#sw-update-banner) .board-sheet:not(.board-pop)` lifts every
bottom sheet onto it (71px / 83px). The share-into picker uses the same
list and gets both. Held in `tests/board-move.test.js` (the probe cannot
type into a search).

**A note's hover strip is a corner chip (#97 bug 6, same day).** The
full-width dark "NOTE ✕" scrim sat on the first line and the placeholder, so
hovering a note to read it hid what you came to read. On `.type-text` the
head is now a small chip in the top-right (the ✕; the lock on a locked
note; the name only while it is being renamed — it is renamed from the
rail, F2 or the menu, never by clicking the strip), and the body carries a
`::before` float on its FIRST LINE (`.board-text-body:not(:empty)`) the chip
sits in, at rest too, so hovering never reflows the note. A comment pin
steps left of the chip while it shows. MEASURED in real Chromium: no text
rect meets the chip on a plain, an empty and a list note; removing either
rule brings the overlap back. Other card types keep the strip. Held in
`tests/board-notetab.test.js` (the probe cannot hover).

**A note grows with its text (#97 bug 7, same day).** It kept a fixed
height and scrolled inside at ~100px. `_boardsFitNotes` (end of
`_boardsHydrateTextCards`) DRAWS an overflowing note to its text at render
without writing `c.h` — no write on a read path, nothing migrates — and
skips a column child, which the column lays out from `c.h`; typing
(`boardsTextInput` → `_boardsFitNote(c,true)`) grows `c.h` itself, so the
connectors, frame membership and the column follow. Grow-only; the resize
clamps a note at its text; capped at `_BOARDS_NOTE_MAX_H` (3000), past which
it scrolls. MEASURED in real Chromium: a 100px note holding 200px of text
is drawn at 200 with `c.h` still 100, and typing grew one to 380;
removing the render pass puts the 100px of overflow back.
`tests/board-notegrow.test.js`.

**The Report Bug button left the board, and Find clears the side panels
(#97 bug 8, same day).** On desktop the fixed `#bug-report-fab` (z 500)
sat on the comment drawer's Post button. It is now hidden while
`body.board-fullscreen` at EVERY width (it was phone-only), and the ⋯
menu offers "Report a bug" at every width. Find lives in the stage at z 28
while the comment drawer (z 32, 320px) and the Unsorted tray (z 130,
380px) are its right-hand siblings, so it opened behind them; on desktop
it now steps left of whichever is open (`.board-below:has(...)`, not on
Home, whose panel insets the stage). MEASURED in real Chromium: Find at
right 334 with the drawer open and 394 with the tray, hit-testable both
times; with the rules removed it sits at 14 and is covered. The old
assertion "desktop has no Report a bug" in `tests/boards.test.js` was
reversed, not deleted.

**A reload comes back to the board (#97 bug 9, same day).** Nothing but
a pasted link ever put a board in the URL, so "Refresh now" landed on the
app's first page. `_boardsSetHash` writes `#board=<id>` when
`_boardsOpenCanvas` opens a board (Home too — it opens through the same
path) and clears it when the `showPage` wrap leaves the canvas or the board
is not found; the existing `_boardsConsumeDeepLink` after `startApp` does
the rest, behind the same Creative Hub gate. **`replaceState`, never a new
history entry**, so Back is unchanged and no `hashchange` fires to re-run
the consumer; only a `#board=` hash is ever cleared. `tests/board-hash.test.js`.
**Not verified end to end** — the sandbox cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"], so a real reload
landing back on a board has not been seen.

**Renaming a board in the top bar: Enter saves (#97 bug 10, same day).**
Enter did nothing — the rename sat in the 900ms debounce with the caret still
in the box — and the breadcrumb tile kept the old name's first letter. The
title input now has `onkeydown` (`boardsTitleKey`: Enter blurs, Escape puts
back the name it had on focus), and `onblur` (`boardsTitleDone`) trims, saves
at once, mirrors `moodBoards` and repaints `#board-crumb-tile`.
`tests/board-title.test.js`.

**Drag a card onto another board to move it (#97 bug 2, same day).**
Dropping a card on a sub-board card, or on a breadcrumb above this board,
moves it into that board's Unsorted through `window.boardsMoveCardsTo` —
the menu's own implementation, so its refusals and transaction are shared.
Targets are fixed at grab time (`_boardsMoveDragTargets`: live, editable,
not Home, not this board; breadcrumbs carry `data-board-drop`) and light up
with `.board-move-drop` while held. The cards go back to where the gesture
started and the drag's undo entry is popped before the move. A group
holding a board link is refused whole. **Hover-to-open is NOT built** — no
measured delay, and the drop already reaches the board.
`tests/board-dragmove.test.js`. Nobody has dragged onto a board on a real
screen.

**EVERY card wears the corner chip now, not only a note (same day).**
Afnan: the black hover strip was still on images, to-dos and "everything"
else. The bug-6 rules dropped `.type-text` and apply to `.board-card-el>
.board-card-head`: a small ✕ chip top-right, the type word hidden, the name
only while being renamed. Only a note keeps the first-line float. Board
layout probe 152/152 and phone probe 30/30 pass; nobody has hovered one on
a real screen.

**Zoomed out, a card's content stays visible (same day).** Afnan, with a
screenshot of blank white cards at far zoom. The far level of detail used to
hide note, to-do and link text, captions and a sub-board's meta and
thumbnails; they stay painted now and only the chrome goes. The far-zoom
probe's chrome list dropped `.board-caption` to match.

**Alignment is motion-driven, and the guide lines are gone (same day).**
Afnan, with a screen recording: the snap lines "are shit". A card drag no
longer draws guides; `_boardsAlignPull` scales the pull toward a
neighbour's edge by the smoothed pointer speed — full below 0.12 px/ms,
none above 0.6, a straight fade between — so a fast drag follows the finger
exactly and a slow settle aligns. Snap-to-grid and Alt are unchanged.
Nobody has felt it on a real screen.

**The dot grid is always on, and alignment eases (same day).** At
Afnan's ask the dots paint on `.board-stage` at rest (REVERSES the second-
video "placement cue only" rule; `_boardsFlashGrid` still toggles
`grid-on`, which now changes nothing). The alignment offset glides 30% of
the way to its target on each move instead of jumping.

**The drag is Milanote's now — lift and tilt, no alignment (same day).**
Afnan sent Milanote's drag beside ours. Read off its frames (contact sheet,
cv2): the held card LIFTS (deeper shadow, slightly larger) and TILTS a few
degrees toward where it is moving, then settles flat; no guide lines, no
snapping. Ours: `.board-card-el.lifted` with `--tilt` written by the drag
from eased horizontal speed (capped ±5°), and **no pull toward neighbours
at all** (the velocity-gated pull above is gone from the drag;
`_boardsAlignPull` is left unused). Grid snap still works when switched on.
Also: **Space or the Hand pans over a card** instead of grabbing it (the
stage takes the press, the card drag bails for a mouse), and **removing an
Unsorted item asks nothing** — it pushes undo, since the snapshot carries
the tray. Nobody has felt the drag on a real screen.

**A click no longer brings back the last selection box (29 Sept).**
Afnan's recording: after a marquee, a plain click on the board flashed the
OLD box. The press showed `#board-marquee` with the previous gesture's
size and place until the pointer moved. It is zeroed on the press, shown
only past 3px of movement, reset on release, and a `pointercancel` ends the
gesture too. Held in `tests/boards.test.js` ("a click does not bring the
last selection box back") — verified by restoring the old show-on-press. **Hardened again the same day** after
Afnan said it still happened: a `pointermove` with no button held
(`ev.buttons===0`, i.e. the release was lost off the window) now ends the
gesture instead of drawing the box from the old start point, and a
right-click (`e.button===2`) starts neither a box nor a pan. Both held in the
same test section, and both fail by name when undone. **If it is reported
again, first check the build is v249+** — v248 had only just deployed.

**#97 also reports things `main` already has** (Draw on, body drag, a
YouTube player), so that test may have run on an older build — the
Netlify deploy list or the diagnostics build id settles it; do not
re-diagnose those from the code.

### Mood Boards — the colour swatch (28 Sept 2026)

Milanote's colour card, built from what a screen recording showed. **Type
a hex colour (`#RGB` or `#RRGGBB`, `#` required, nothing else in the note)
and leave the note: it BECOMES a swatch** in place (`type:'swatch'`,
`hex` normalised to 6-digit upper case, 220×230), through
`_boardsSwatchFromNoteEl` in `_boardsEndEdit`, which pushes undo first —
Ctrl+Z gives the note back. The add rail is unchanged; the note is the only
way in, as in Milanote.

- **One stored field, `c.hex`, always through `_boardsValidHex`.** The value
  string, the ink on the block (`_boardsInkOn` — a literal ink on a literal
  colour) and the NAME are derived at render. `c.fmt` stores only the
  exception (`rgb`/`hsl`/`off`; no field = HEX), the Marketing-style rule.
- **The name is the nearest of ~250 curated names** (`_BOARDS_COLOR_NAMES`:
  the CSS set plus textile words — Mocha, Aqua Forest, Outrageous Orange…)
  by squared RGB distance. Nothing fetched. `c.name` (Caption edits the name
  bar in place; Rename in ⋯ writes the same field) wins over it; typing the
  auto name back clears the field.
- **The name bar is `var(--dark)` / `var(--on-dark)`** — the pair inverts
  together, so it reads in both themes.
- **Rail: Color · Labels · Reactions · Comment · Display · Caption · ⋯.**
  Display is a `.board-ctx` of four tabs with `{keep:true}`. Color on the
  rail, or a DOUBLE-click on the block, opens the picker (29 Sept 2026 —
  it used to open on a click of an already-selected swatch, and since the
  card's own pointerdown selects it, a single click opened it): an SV square, a hue slider, a preview dot, an
  eyedropper (`window.EyeDropper`, hidden where absent — Chrome/Edge only)
  and fields cycling RGB → HSL → HEX. It is `_boardsOpenSheet` anchored to
  the card (a bottom sheet on a phone). **One undo entry per picker
  session** (`_boardsSwPick.pushed`); every change repaints the one card
  (`_boardsSwatchPaint`), never the canvas. `_boardsSwatchSetHex` is the only
  writer after birth and refuses what `_boardsValidHex` refuses. The picker
  is new code, not the board tile's HSV sliders — those have no SV square.
- The export draws the block, the value and a literal dark name bar; search
  finds the hex and the name; the noun and header label say Colour.
- `tests/board-swatch.test.js` (49) drives the end-edit conversion, undo,
  names, formats, the Display switch, the rail, the picker's fields and the
  escaping. Verified by reverting: the undo push (3 fail), the setter's
  validation (4), the one-undo-per-session flag (1). The layout fragment
  `boards — colour swatches` (both themes) fails 4 jobs with the name bar's
  ink set to its own background.
- **Not built:** Milanote's other routes into a swatch (none were in the
  recording). **Nobody has seen a swatch or the picker on a real screen** —
  the sandbox cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"]; the SV drag and the eyedropper are untested.

**Pantone codes on a swatch (same day).** Afnan: TCX (fabric) and C
(coated) conversion "to the same color logic". A note reading `485 C`,
`Pantone 485 C` or `19-1664 TCX` (dash, spacing and a Pantone/PMS prefix
optional; TPX/TPG/U read too) becomes a swatch of that colour showing the
code (`c.pantone`, `fmt:'pantone'`). The Display menu gained a Pantone mode:
any swatch shows its nearest code, marked `≈` when not exact.
**The book is only what the app holds** (`_boardsPantoneBook`): the ~55 C
codes built into `js/embellishments.js` (`COLOR_IMPORT_PANTONE_HEX`) plus the
embellishments colour library (`color_library`: `pantoneCode` + `hexApprox`,
archived and invalid entries skipped), read once per session on board open
(`_boardsPantoneEnsure`, never rejects). **There is no TCX data except what
the library holds**, and the full books are licensed and unreachable from
the sandbox — an unknown code stays a note, nothing is invented. A file from
Afnan would go into `_BOARDS_PANTONE_EXTRA`. `tests/board-swatch.test.js`.

### Mood Boards — Pick colour, and the TCX / Pantone C tabs (29 Sept 2026)

Afnan: *"a tab for TCX code and pantone code — we click on an image and it
gives which code it is"*.

- **Pick colour** is on an image card's rail (and its right-click menu, so
  the phone's More sheet reaches it; ⋯ does not repeat it). With it on
  (`_boardsPickOn`, a dashed outline and a crosshair), a press on the
  picture READS instead of dragging: `boardsCardDragStart` hands it to
  `_boardsPickAt`, which redraws the picture exactly as the card shows it
  (`_boardsDrawPicture` — the same `_boardsImgGeom` for a crop or turn,
  else the card's cover/contain fit) into a card-sized canvas and averages a
  5×5 patch (`_boardsAvgPixels`, transparent pixels skipped — one pixel of
  a fabric photo is a thread). A picture whose host blocks CORS taints the
  canvas; that is SAID, never guessed. Off by Escape, by selecting anything
  else, and on board open. A viewer can read; only an editor gets Swatch.
- **The panel** (`_boardsPickShow`, a sheet anchored at the click) shows the
  colour and two tabs, **TCX · fabric** and **Pantone C**, each listing the
  three closest codes of THAT book only (`_boardsPantoneSys`: TPX/TPG/U are
  in neither). The tab is per viewer (`groovy-boards-picksys`). A match or
  "this exact colour" becomes a swatch BESIDE the picture, stacked under
  any already there, one undo each. **The swatch's own Colour picker got
  the same tabs** (`_boardsNearHTML(hex,'sw')`), where a match is applied to
  the swatch. Buttons carry an index into `_boardsNearLast`, never a code.
- **Closeness is CIEDE2000 on CIELAB** (`_boardsLab`, `_boardsDE2000`),
  asserted against five published reference pairs (Sharma, Wu & Dalal
  2005), with words (Exact < 1 · Very close < 3 · Close < 6 · Rough < 12 ·
  Far off). `_boardsPantoneNearest` (the Display › Pantone "≈") uses the
  same measure now; it was RGB distance.
- **An empty book says so**: with no TCX codes loaded the TCX tab says the
  book has not been added, never a C code under a TCX heading. Today the
  TCX tab only knows TCX codes in the Color Library — the full book is the
  2,310-colour file, waiting on Afnan and its licence.
- Fixed with it: **"Cool Gray" never matched** — `_boardsPantoneKey` only
  read GREY, while Pantone's books write GRAY; both reduce to GRAY now. And
  **a recoloured swatch kept its old code**: `_boardsSwatchSetHex` drops
  `c.pantone` unless the new colour is that code's own.
- `tests/board-colourpick.test.js` (40) drives the pick through a stub
  canvas; verified by undoing the book filter, the press intercept, the
  stale-code fix and ΔE2000 (swapped for Lab distance) — each fails by name.
  `smoke-layout` fragment `boards — Pick colour and the TCX / C tabs`
  (both tabs and the empty TCX tab) fails at 1:1 with a code's ink broken.
  Looked at in Chromium, both themes. **Nobody has picked a colour off a
  real photo** — the sandbox cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"], and the CORS answer of the
  live Cloudinary pictures is the thing to watch.
- **Shipped at v252, not v251**: Ammar's PR #91 landed on `main` at v251
  while this branch also sat at v251 — the identical-number collision this
  file warns about. Merged, bumped past both.

### Color Library ▸ TCX codes, and Pick colour's Swatch (29 Sept 2026)

Afnan supplied `Pantone_TCX_Color_Collection.xlsx` (2,800 colours: code,
name, hex) — the TCX book the Pick colour tab was waiting on.

- **It ships as a static file, `assets/data/pantone-tcx.json`** (`{source,
  count, colors:[[code,name,hex],…]}`, ~99 KB, in `PRECACHE_URLS`), converted
  with the vendored SheetJS; every row validated (code `NN-NNNN`, hex
  `#RRGGBB`, unique). **Not copied into `color_library`** — 2,800 documents
  nobody edits would be writes and a rules change for a reference book. No
  `firestore.rules` change. **Licence: supplied by Afnan for this use.**
- **Color Library has two tabs**, Library | TCX codes (`_colorLibTab`, per
  viewer in `localStorage`, `js/embellishments.js` — Ammar's file, tell him).
  The TCX tab (`_tcxLoad`, `_tcxParse`, `_tcxMatches`, `_tcxListHTML`)
  searches code (with or without the dash), name, or a `#hex` (a leading
  `#` is colour-only), shows 120 rows then Show more, marks a code already
  in the library (archived ones do not count), and **+ Add** opens the
  ordinary Add Color form prefilled with name, `NN-NNNN TCX` and hex. Names
  escaped; a failed read says so with Retry.
- **Mood Boards reads the same file** (`_boardsTcxEnsure`/`_boardsTcxApply`,
  once per session, into `_BOARDS_PANTONE_EXTRA` as `NN-NNNN TCX`, names in
  `_boardsTcxNames`), so the Pick colour TCX tab and a note typed as a TCX
  code both know all 2,800. An empty TCX tab now says Loading / could not
  load, never "not added".
- **"Swatch / Make a swatch of this exact colour" did work — under the
  panel.** Reproduced in real Chromium on the stub site: the swatch was made
  beside the picture, exactly where the popover sits, and the popover stayed
  open. It now closes the panel, pans the least distance to bring the swatch
  on screen (`_boardsRevealCard`) and flashes it; pick mode stays on.
- **A swatch opens its picker on double-click only** — see the swatch
  section above.
- Tests: `tests/color-tcx.test.js` (20, the real file), +14 in
  `tests/board-colourpick.test.js`, +2 in `tests/board-swatch.test.js`; layout
  fragment `color library — the TCX codes tab` (fails 6 jobs with the code
  ink broken). Undone to check: the panel close (fails by name), the archived
  filter (fails by name). **Nobody has used the tab on a real screen.**

### Color Library ▸ Pantone C codes; Milanote opens on Mood Boards (29 Sept 2026)

- **A third tab, Pantone C codes**, beside Library | TCX codes
  (`_colorLibTab` `'c'`, `_pcBook`/`_pcMatches`/`_pcListHTML`,
  `js/embellishments.js` — Ammar's file, tell him). **There is no C book
  file**, so the list is DERIVED on every render: the importer's built-in
  `COLOR_IMPORT_PANTONE_HEX` (~55 C codes; White/Black/Base left out) plus
  every ACTIVE library colour whose code ends in " C" (GRAY read as GREY,
  deduped). It says on screen that the full book is not loaded. Plain
  numbers sort first, named ones after. **+ Add** carries an index into the
  filtered list, never a code, in its onclick. A full C book sent as a file
  (like the TCX xlsx) would go in `assets/data/pantone-c.json` and replace
  the built-in half. `tests/color-tcx.test.js` (+19), layout fragment
  `color library — the Pantone C codes tab`.
- **Milanote opens straight on Mood Boards** (Afnan: Notes, SOPs, Storage
  and Chat are not in use). `showPage` (`js/shared.js`, cross-track, one
  line) rewrites `creative-hub` to `boards` AFTER the role scopes, and
  lights `nav-creative-hub` for every Milanote page — so all eleven routes
  and every role grant still work, unchanged. The hub page and
  `renderCreativeHub` still exist, unreachable. Home's back button leaves
  to the **Dashboard** (it went to the hub, which would now loop back to
  Home); **Notes** is on Home's ⋯ menu, and its back button returns to
  Mood Boards. Four tests that expected the hub were updated to the new
  answer.

### Mood Boards — Unsorted previews, and the magnet (29 Sept 2026)

Afnan: dropping a card into Unsorted should have "a magnet like effect,
pull and push to grab things", and the tray should PREVIEW what it holds —
a column its title and how many cards, a to-do its tasks.

- **Previews** (`_boardsTrayPreview`, one function for markup AND text):
  a note shows its lines, a to-do its title, done/total and the first four
  tasks ticked or not (+N more), a column or frame its title, its card count
  and the first three cards (a picture, a colour chip or a type letter, then
  the name), a colour paints itself with its code and name, a heading is a
  dark banner, a table its first cells. A photo, link and PDF keep the
  picture `_boardsTrayFace` already gave them. **Every string goes in
  through `_boardsTrayHydrate` with `textContent`**; a swatch hex is
  validated before it reaches a `style`. Derived from the stashed card, so
  nothing is stored and old items preview too. The drag ghost of a colour
  carries the colour. Fixed in passing: `_boardsStashName` read a to-do's
  first task from `.t`, but items are `{text,done}`, so a to-do row said
  "To-do".
- **160px, measured:** two title lines + four tasks + "+N more" fit;
  five tasks pushed "+N more" out of the box (the probe named it).
- **The magnet** (`_boardsMagnet`, pure; `_BOARDS_MAGNET_PX` 170,
  `_BOARDS_MAGNET_CATCH` 56): within 170px of the open tray or the peek zone
  the held card is pulled toward it, harder the closer (`--mx/--my/--ms` on
  `.lifted`, which springs back through the existing transition when pulled
  away) and the target glows (`--mag`); within 56px it is CAUGHT — shrinks
  to 45% under the pointer, outlined, a buzz on Android — and a drop there
  stashes. **The highlight and the drop read the same answer**, and the pull
  is visual only: `c.x/c.y` are never bent, so a drop on the canvas lands
  under the pointer. On the drop a clone (ids stripped) flies into the panel
  and the new row pops in (`_boardsTrayLanded`, one-shot); nothing moves
  under `prefers-reduced-motion`.
- `tests/harness.js`'s element `style` gained `setProperty` /
  `getPropertyValue` / `removeProperty` — without them the pull was skipped
  and could not be asserted. Verified by undoing: catch radius 0 (a drop
  40px short stops being caught), the pull zeroed, the `.text` fix.
  **Nobody has felt the magnet on a real screen** — the sandbox cannot sign
  in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"]; the previews were rendered and looked at in Chromium, both themes.

### Mood Boards — a link with no picture (29 Sept 2026)

Afnan, with a Pinterest pin in Unsorted as a grey LINK box and the same pin
on the board as a card titled "pinterest.com" with no picture: *"there
should be a preview of the link as well in unsorted and on board as well"*.

- **The server tries oEmbed when the page gives no picture**
  (`netlify/functions/link-preview.js`: `preview`, `oembedEndpoint`,
  `fromOembed`). Endpoint: a Pinterest `/pin/` URL maps to
  `https://www.pinterest.com/oembed.json?url=…`; any other page's own
  `<link type="application/json+oembed">` is used. The call goes through
  `fetchHtml` (json mode), so the endpoint's host is resolved and checked
  and every redirect re-validated. A non-JSON answer is ignored, the picture
  goes through `safeImageUrl`, and a failure leaves the page's answer
  standing. A page title that is only the host or the provider's own name
  ("Pinterest") gives way to oEmbed's title; a real title is kept.
  **The Pinterest part is a hypothesis, not verified:** pinterest.com is
  unreachable from the sandbox, so neither the empty bot page nor the
  endpoint's answer has been seen. The first real paste is the test.
- **A pictureless link in Unsorted previews as the link** (site, title,
  description, address — `_boardsTrayPreview`'s first branch, hydrated
  with `textContent`), not a grey box. One with a picture keeps it.
- **A link dragged out of Unsorted with no picture is fetched again**
  (`_boardsLinkHydrate` in the tray drag's `up()`); one that brought its
  picture is not. A card already on a board gets it through right-click →
  **Refresh preview**, which already existed. No write happens on open.
- `tests/link-preview.test.js` (+21), `tests/board-trayprev.test.js` (+11);
  reverting the drag-out re-fetch fails 3, turning off the oEmbed step
  fails 10, and painting the site line in `--surface` fails the tray layout
  fragment at 1:1.

### Mood Boards — the phone audit (Sept 2026)

Afnan: *"Study phone ui as a whole and find bugs in them go all in"*, then
*"Push the fixes … make sure everything in phone ui is crossed checked,
every function, every motion, every logic."* Fourteen findings; everything
below was either MEASURED in headless Chromium at 390×844, 390×667 and
360×780 or read from the code, and every fix was verified by reverting it.

**How it was measured, and the trap in it.** The existing `smoke-layout`
probe measures FRAGMENTS in a padded `#main-content` at 420px — it had never
seen the board canvas as a phone does: a `position:fixed` takeover with a
top bar, a docked rail, a panel, the bug FAB and two dropdowns all
competing for one screen. So the whole canvas was composed and measured,
and that is `tests/smoke-phone.js` now (9 variants × 3 viewports, in CI).
**The first run was worthless: headless Chromium clamps `--window-size` to
500px wide**, so a "390px" run silently measured a tablet with the phone
CSS applied. The page is rendered inside an `<iframe>` of the real width
instead (media queries, `position:fixed` and `100dvh` all resolve against
the iframe's viewport) and the probe posts its result to the parent, which
is what `--dump-dom` returns. Check `r.vw` against the requested width —
the runner does.

**What was broken, and what holds each fix:**

- **Both top-bar menus rendered 80px off the LEFT edge.** `.board-menu` was
  `position:absolute;right:0` inside a wrap that lands at the END of a
  wrapped flex row ~144px wide: the ⋯ menu at **x −81..144**, View at
  **−83..97**, and the ⋯ menu 526px tall with no scroll. View is the only
  route to zoom/Fit/Snap on a phone. They dock as bottom sheets now, the
  `.board-ctx` pattern — the one popover in the module that had been missed.
- **Half the rail was off-screen with nothing to say so.** Twelve tools =
  698px in a 368px scroller; Image, File, Comment, Fit, More and **Trash**
  needed a sideways scroll nobody was told about — the trash badge ramp and
  shake never appeared on a phone. The add-mode rail on a phone is now
  **Note · Image · File · Board · More · Trash** (`_BOARDS_RAIL_PHONE`), the
  shape the selection rail already had, with everything else behind More
  (`_boardsRailPhoneOverflow`, asserted to lose nothing and repeat nothing).
- **The top bar was 142px tall** — 21% of a 667px screen — from seven
  controls wrapping. It is ONE row (55px): back · title · Boards/Unsorted ·
  zoom% · ⋯, with Undo, Redo, Find and Comments in the ⋯ sheet **under the
  same ids**, so `_boardsSyncHistoryButtons` needed no change. Breadcrumbs
  and the visibility pill are dropped on a phone; the save status stays
  (it only ever shows a failure).
- **The bug FAB sat on the rail's last tool and floated over the open
  panels** (z-index 500, fixed) — the collision that retired the minimap.
  Hidden while `body.board-fullscreen`; "Report a bug" is in the ⋯ sheet.
- **Home's collapsed panel bar covered the bottom 32px of every rail
  button** (bottom-anchored, z 130 over z 26). It sits above the rail now.
- **The Open pill sat exactly on the sub-board card's resize grip** — a
  phone-only bug by construction, since the pill exists only under
  `_boardsIsPhone()`. Moved 44px left.
- **The bottom chrome is one stack off ONE number now** — the rail's top
  edge — and every piece adds `env(safe-area-inset-bottom)`, which the rail
  itself never did while the fmt bar and the sheets already did: in
  standalone mode on an iPhone it sat in the home-indicator zone.
- **Touch targets under 32px**: the Unsorted item ✕ was 20×20; the back
  button 25px; the panel's Hide/Close/+Team/Place all/All·Team·Private
  26–29px; card ✕ 27px; every menu row 31px. All ≥32 now, and the probe
  measures every chrome control.
- **The empty-board hint was wrong in every clause on a phone** ("Double-
  click … drop files … Ctrl+V … hold Space"). It speaks phone there.

**The four TOUCH behaviours, all found by reading — no probe can drive a
finger — and asserted in `tests/boards.test.js` by driving the recorded
document listeners:**

- **A note could only be edited by `dblclick`, and the module itself had
  ruled dblclick unreliable on touch** — that is why the stage hand-pairs
  taps. Card bodies, to-do items, table cells and headers all still hung
  their edit on the attribute, and the More sheet offered a note no "Edit".
  `_boardsWireTouch` now pairs two taps (300ms, 28px) on ANY `[ondblclick]`
  element and dispatches a synthesized `dblclick` on it — one mechanism for
  every card type, nothing per type. **A browser that does synthesize its
  own dblclick fires it right after the second click, i.e. after ours, so a
  TRUSTED one inside 600ms is dropped at the capture phase** before any
  inline handler sees it: exactly one edit begins either way.
- **There was no long-press at all** — the context menu hung on
  `contextmenu`, which Android fires on a long-press and iOS Safari never
  does for touch. A 500ms hold within 10px now synthesizes `contextmenu` at
  the press point (with a buzz); a trusted `contextmenu` that arrives FIRST
  cancels the timer, and one that arrives within 700ms after ours is
  swallowed — so Android gets one menu, iOS gets one menu.
  `-webkit-touch-callout:none` on the stage keeps the native callout out of
  it; fields keep theirs.
- **The on-screen keyboard panned the board under the caret.** `index.html`
  asks for `interactive-widget=resizes-content`, so the keyboard is a
  `resize`, and `_boardsOnViewportChange` recentred the pan by half the
  keyboard's height — up on open, back on close. It returns early while
  anything is being edited, and leaves `_boardsViewRect` alone too, so the
  closing resize sees no delta.
- **The card drag had no dead zone** — `pushed` went true on the very first
  `pointermove`, so a slightly rolling tap pushed an undo snapshot,
  swallowed the click and moved the card 1–3px (or onto the grid). The rail
  had 5px and the panel/tray drags 4px; the card drag was the odd one out.
  `_BOARDS_DRAG_PX` = 4 now.

**`smoke-layout` lost its three top-bar fragments at 420px, deliberately.**
They render the DESKTOP markup, and the phone CSS now lays the bar out as
one non-wrapping row for the PHONE markup — which is what the real app
renders at that width. A builder may return `{html,widths}` to opt out of a
width; `smoke-phone.js` measures the phone bar instead, and far more
thoroughly.

**What is still NOT verified and only a phone can tell:** whether Chrome on
Afnan's device fires its own `dblclick`/`contextmenu` (either way the
guards give exactly one), the safe-area inset on a real iPhone, and the
keyboard no longer moving a note mid-edit. **Nobody has looked at any of
this on a real screen.**

### Mood Boards — the card is a wide rectangle, and the cue was switched off (Sept 2026)

Two asks in one message: *"when ever a new board is crated i want the
stamderd size to start as a rectanglar share as i made and marked 2, on the
other hand the left side tool bar animation is not working when you hover
over it"*.

**A board card is born 340 × 136, and there is now ONE definition of that
size.** There were two, and that is the part worth keeping: `_boardsNewCard`
minted a board card at **200 × 104** (the rail, the sub-board action) while
Home's grid used **260 × 172** — so the same card came out a different shape
depending on which way you made it, and the render then grew both to the
minimum anyway. Both read `_BOARDS_BOARD_W`/`_BOARDS_BOARD_H` now.

- **136 is MEASURED, not chosen.** Rendered in headless Chromium against the
  real `css/main.css`, the tallest a spine card's body ever gets is **107px**
  — a two-line name, the meta line and a thumbnail strip — so the 28px header
  strip plus `_BOARDS_MIN_BODY_H.board` 108 clears it with nothing clipped.
  That constant came **down from 124** to let the card be this short.
- **It only stays honest because the meta line no longer WRAPS.** While it
  wrapped, a card's natural height depended on how WIDE it was — measured
  107px of body at 260, **122 at 200, 137 at 160** — so the minimum had to
  cover the narrowest card anyone might drag to, which is a different
  question from the shortest a card should be allowed to be. One ellipsized
  line makes the height width-independent, and that is what let the card
  become a rectangle at all.
- **Existing cards are NOT resized on open**, the module's standing rule: an
  old card is drawn at its stored size and grown by the render if it is too
  short. Nothing migrates.

**THE RAIL HOVER CUE WAS SWITCHED OFF BY ITS OWN GUARD.** `@media
(hover:none)` set it `display:none`. Chrome answers that query on the
**PRIMARY pointer**, so a machine with a touch screen matches it *while still
having a mouse*. **Not a hypothesis — the measuring run reports
`hover:none=true` / `hover:hover=false` in headless Chromium on this very
build**, so the cue was `display:none` there too, which is also why no probe
had ever seen it. What it was really guarding is the phone, where the rail is
a horizontal dock and "to the right" means nothing — so it is the module's
own `max-width:560px` breakpoint now, the one `_boardsIsPhone` keys off.
**Reuse the breakpoint, not `(hover:none)`, for anything else that is really
about the phone.**

It was also drawn to be missed: 10 × 2px of `--muted` at .85, travelling 7px,
under a `:hover` that repaints the whole button background at the same
moment. **15 × 3 in the button's own ink now**, re-measured: **x 39–54,
y 13.5–16.5**, against an icon at **x 21–38** and every label at **y 27–39**,
so nothing overlaps where it comes to rest; where it *starts* (x 30–45) it is
behind the icon's right edge and invisible, and sliding out from under it is
the movement being advertised.

**The cue is correctly absent on Image, File and Line** — those three place
nothing, and a cue promising a drag the tool does not accept is worse than no
cue. Three of the rail's tools showing nothing is part of why "not working"
was the report.

**The layout fragment is ONE COLUMN now, and that is not cosmetic.** A 340px
card laid out past the right edge of a **420px** viewport is clipped, and the
hit-test then reports its own controls as covered by whatever it finds at
that point — a false failure of the fragment, not of the layout. It cost two
rows at 260 wide; at 340 it costs a column. Verified both ways: restoring
`board:124` fails "the birth height is not grown by the render" at 152,
dropping it to 100 fails two more by name, and reverting the `_boardsNewCard`
change fails "the same size wherever it is minted" (`340x104`). A too-short
card is caught by the labels/reactions fragment rather than this one — the
spine card's thumbnails are pictures, and the probe measures text.

**Nobody has seen either on a real screen** — the sandbox cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].

### Mood Boards — the rail's hover cue (Sept 2026)

Afnan: hovering a tool in Milanote's rail runs a small animation, *"such as
line it mover to the right like its inicating the drag and drop process"*.
**Built from that description.** The sandbox cannot reach Milanote, so no
timing here is copied from it and none is claimed to be — the same care the
M6 rail study recorded.

- **It is scoped to `.rail-draggable`, and that is the load-bearing part.**
  The cue advertises a gesture, so a tool that places nothing must never show
  it: a cue promising a drag the tool does not accept is worse than no cue.
- **MEASURED in headless Chromium rather than eyeballed.** Inside a 58px
  button the cue occupies **x 44–54, y 14–16**; every label sits at
  **y 27–39**, so nothing overlaps — including `Comment`, whose label spans
  x 3–55 and **would** have been crossed by a bar on the middle row. That is
  why it sits beside the ICON (~x 20–37) rather than centred. `x1=54` keeps
  it inside the button, so it cannot paint over the canvas.
- `pointer-events:none`, hidden under `(hover:none)` (a phone has no hover
  and the rail there is a horizontal dock, where "to the right" means
  nothing) and its transition dropped under `prefers-reduced-motion`.

**What holds it, and what CANNOT.** `tests/smoke-layout.js` cannot: it cannot
hover, and it enumerates **elements**, not pseudo-elements. A forced
`.cue-on` copy of the rail fragment was tried and **removed** — at 420px the
rail docks to the bottom of its wrapper, so the two copies reported each
other as covering the Image tool, a false failure of the fragment rather than
of the layout. The geometry above is a **one-off measurement**; the SCOPE is
held by `tests/invariants.test.js` (no `.rail-btn` `::after` rule may exist
unscoped from `.rail-draggable`), verified by widening it and watching it
fail by name.

**Two test lessons from this round, both found rather than reasoned:**

- **A button stub must honour the selector.** The driven Board-drag block
  first used `closest:()=>__btn`, which answers whatever is asked — so it
  **passed with `drag:true` reverted**, proving the mechanics and not the
  flag. It reads `_BOARDS_RAIL_MAIN` and returns `null` for a
  `[data-drag="1"]` query now, so dropping the flag takes the block down too.
- **A `_pending` block must do ALL its awaiting before its first assertion.**
  `s.section` writes to the shared reporter, so a block that awaits *between*
  its section and its assertions has a concurrent block's heading land in the
  middle: these first reported under **"out of the Unsorted tray / one
  card"**. Both drags run and their results are captured first, then the
  sections and assertions run with no awaits between them. That is a third
  face of the `_pending` hazard already recorded twice above.

### Mood Boards — the board card is a SPINE (Sept 2026) — REVERSES option A

Afnan lived with the cover tile for a day and then picked **option D off the
same specimen**: *"i like D spine its perfect"*. Both sections above stand as
the record of what A was and why; this is what shipped over it.

**A said what a board IS. It could not say what is INSIDE one**, which is
what a card standing in for a board is actually for. D is the most a card
can say at once, 260×172:

- **The board's FACE is a 46px spine down the left edge.** It paints the
  **cover** when the board has one — a picture somebody chose for that board
  is its identity and must not be demoted to a 30px chip in the strip below,
  which is for contents — and otherwise the board's colour carrying its icon
  or first letter. Still through **`_boardsFaceOf`**, so the card, the
  gallery tile and the panel row cannot disagree about what a board looks
  like. That decision survived the redesign unchanged, which is the payoff
  for having made it once.
- **The whole name, two clamped lines**, with the state and the counts under
  it. `PRIVATE` / `TEAM` is from the specimen and cost nothing: visibility is
  already on the document and the panel row already prints it.
- **A strip of the board's own THUMBNAILS** (`_boardsBoardThumbs`), derived
  from the child board's cards on every render exactly like the gallery
  tile's live preview — nothing stored, nothing migrated, and it cannot go
  stale against the board it describes. **Image cards only**: a file card's
  page-1 thumbnail is best-effort by design (`_boardsPdfThumbUrl` hides
  itself on error) and a strip with holes punched in it says less than a
  shorter strip with none. **The +N chip counts the CARDS the strip could not
  show**, not the pictures it left out. A board with no pictures gets no
  strip rather than an empty row or a chip repeating the count above it.

**THE HEADER GOES BACK TO BEING A HEADER, and that is the load-bearing half
of the revert.** Under A it was a transparent bar with literal-white ink
floated over the picture, which only worked because the surface under it was
a photograph or a solid colour. Here the info column is the ordinary card
surface and **follows the theme**, so that ink would be white-on-white in
light mode — the failure this file keeps recording. Deleting the
`.type-board .board-card-head` override is the whole fix; `.type-board` now
wears the same strip as every other card. The name and meta moved from
literal white to `var(--text)`/`var(--muted)` for the same reason.

- **The +N chip is 13px, not the specimen's 11px.** It is card-internal
  text, so it is multiplied by the board's zoom (11px at 84% is 9.2px). The
  chip widens rather than clipping the number. `tests/invariants.test.js`
  caught this on the first run.
- **Existing cards are not resized on open** — the same rule A shipped under.
  An old card is drawn at its stored size and grown by `_BOARDS_MIN_BODY_H`
  if it is too short.
- **The `far` LOD band now drops the meta line and the thumbnails**, not the
  scrim (there is no scrim any more). At 25–35% the spine's colour is what
  tells boards apart and the name is the only text still worth painting: the
  meta is 3px there and a 30×22 thumbnail is 7×5.

**Two things about verifying, both worth keeping.** Putting a literal `#fff`
back on the title fails `smoke-layout` at **1:1 in light**, naming
`board-subboard-title` — so the fragment does hold the ink. **What it does
NOT hold, checked by removing it: the info column's `min-width:0`.** The
title carries `word-break:break-word` and a two-line clamp, so it shrinks
either way; the rule stays as a guard for whatever is added to that column
next, and both the CSS comment and the fragment say so rather than leaving
the claim standing. And the fragment had to be laid out in **two rows** — a
card past the right edge of a 1280px viewport is clipped, and the hit-test
then reports its controls as covered by whatever it finds at that point.

**The CACHE_VERSION collision, benign shape:** `origin/main` had moved to
Ammar's `v121` while this sat at `v120`. Merged, then bumped past both to
**`v122`** — checked against the CURRENT `origin/main`, which is the half
that keeps getting missed.

### Mood Boards — the board card says it opens (Sept 2026)

Afnan: drop the Open pill, glow the corners in red while the card sits idle,
and say how on hover.

- **The idle glow** is four corner radial gradients breathing on a 2.8s
  cycle, in **`--count-accent`** — the app's one real red, which
  deliberately does not invert. Right here for a second reason: the glow
  sits on a cover **photograph**, so there is no theme for it to follow.
- **Hover swaps the hint for the instruction** — *"Double-click to open your
  mind"*, Afnan's own line minus the emoji the module's chrome rule
  excludes. The glow drops to a fifth while it shows, so the two never talk
  over each other. The CTA is `pointer-events:none`, so it cannot eat the
  double-click it is advertising.
- **Both hang off `.openable`**, which the render sets ONLY when the child
  board is really there. A board that is gone, or an orphan with no
  `boardId`, gets neither — **nothing should invite a double-click that
  cannot do anything.** The orphan keeps its repair button, which is a
  different thing: that card is unusable until it is adopted.
- **THE PILL SURVIVES ON A PHONE**, deliberately. There is no hover there,
  and `dblclick` is not dependable once `.board-stage` has taken
  `touch-action` — exactly why double-tap-to-place is paired by hand in this
  file. Removing it would leave a board with no way in but a long-press
  nobody would guess at.
- Neither survives `far` zoom, where a card is just its picture; both
  respect `prefers-reduced-motion`.
- **The layout fragment renders a SECOND copy of the cards with the CTA
  forced visible**, because the probe cannot hover — without it the most
  legible thing on the card (white on a dark wash over an unknown
  photograph) would never be measured. Verified by darkening it: 1.23:1,
  named.

### Mood Boards — the QA round (Sept 2026)

Afnan ran an exhaustive pass over a real private board — every tool, every
menu action, every top-bar control, keyboard, Unsorted, connectors, frames,
reactions, labels, comments, autosave — and filed eight findings. Four of
them shared one cause, and that cause was a regression from the
click/double-click change above.

**The regression: `el.focus()` stopped meaning anything.** Card bodies now
ship `contenteditable="false"` and exactly one element is switched on at a
time. Four actions (`rename`, `renameheading`, `caption`, and the heading
branch of rename) were still doing `document.getElementById(…).focus()`,
which on a non-editable node focuses nothing typeable — **the field
appears, you cannot type, and nothing saves.** Reported as "Image Caption
does not save (confirmed, repeatable)". All four now call
`window.boardsBeginEdit(null, id)`, which is the only thing that makes an
element editable. **Any future action that wants to put a caret in a card
must go through `boardsBeginEdit`, never `focus()`.**

The rest:

- **The Board tool minted an orphan.** The rail called
  `boardsAddCard('board')`, which builds a `type:'board'` card with no
  `boardId` — it renders "Missing board" and can never be opened. The real
  creator, `boardsAddChildBoard()`, already existed on the ⋯ menu; the rail
  simply wasn't calling it. `boardsAddCard` now routes `'board'` there.
  **A card type that is a LINK to something must never be creatable
  without the thing it links to.**
- **Line mode survived leaving the board.** `_boardsLineMode` was reset
  nowhere — Find, the ⋯ menu and undo history all reset on board open, and
  this was missed — so turning it on once made every later board open in
  arrow-drawing mode, and the first drag drew a line instead of moving a
  card. Reported as "Line tool defaults to ON". Reset with the rest.
- **A drag that ended on a file card opened the PDF.** A card drag ends
  with a `click` on whatever is under the pointer, and a file card's body
  is an `<a href>`. `_boardsSuppressClick` is armed in the drag's `up()`
  when the gesture actually moved (`pushed`, which is set on the first real
  `pointermove`) and swallowed by a capture-phase document listener.
  Selection already happened on `pointerdown`, so that click had nothing
  left to do.
- **Double-clicking a heading often did nothing the first time**, and the
  text typed after it was lost — the heading's drag strip sits over the top
  of the banner, so the first attempt lands on the strip. Double-clicking
  any card's HEADER now opens that card's primary editable (banner text for
  a heading, the name label for everything else): one rule instead of a
  special case.
- **New cards spawned stacked.** `_boardsPlacementPoint`'s cascade repeats
  every 6, so the 7th card landed exactly on the 1st. It now steps off
  anything already within 18px, bounded at 40 tries — on a dense board,
  burying one card beats looping.
- **Reactions clipped a sub-board card's title away.** A card is a
  fixed-height flex column with `overflow:hidden`, so a reactions row
  steals height from the body; on a small card the title vanished entirely,
  leaving "Board · Missing board · 👍1". The body yields its space
  (`flex:1;min-height:0`) instead of the content disappearing.
- **The resize grip was a 13px target** and the ⋯ menu could stick. The
  grip is now a 24px hit area with a 13px glyph and a hover cue. The menu's
  outside-click closer used to bail on `if(!_boardsMenuOpen)return`, so any
  action that cleared the flag without also calling `_boardsSyncMenu()`
  left the menu visible and unclosable until the next render; it now reads
  the DOM as well as the flag. **The exact action that desynced them was
  not identified** — the closer no longer depends on the two agreeing.

### Mood Boards — connectors: selectable, styleable, curved (Sept 2026)

Afnan: lines "are not getting selected", clicking does nothing, the
right-click actions are missing, and there is no way to curve one.

- **Why they could not be clicked was GEOMETRY, not a missing handler.**
  The stroke was 1.6 **world** px with `pointer-events:stroke`, so at his
  68% zoom the target was about one physical pixel of a diagonal line.
  Every connector now ships an invisible ~16px companion stroke
  (`path.conn-hit`, emitted first) that takes the pointer events. It is in
  world units too, so the target scales with the zoom instead of vanishing
  at it. **Reuse this for anything else drawn as a thin stroke.**
- **Connectors carry an `id` now.** Selection by array index silently jumps
  to a different line the moment a delete shifts the indices. They are
  merged wholesale rather than per item (`_boardsConnDirty`), so an id
  costs nothing at sync time. Older connectors get one **in memory before
  `_boardsConnBase` is taken**, so the migration never dirties a board on
  open — asserted.
- **Card selection and line selection are mutually exclusive.** Two kinds
  of "the selection" at once would make Delete and the rail ambiguous.
- **A curve is a quadratic Bezier, and the bend is stored as the APEX
  offset (`bx`/`by`), not the control point.** The apex is where the drag
  handle sits, so dragging is exact rather than doubled; and an **offset**
  means a card-bound curve keeps its bend when the cards move, where a
  stored control point would leave the curve behind. The control point is
  derived — `mid + 2·offset`, since for a quadratic the apex is
  `.25·p1 + .5·c + .25·p2`.
- **Dragging an endpoint detaches a card-bound line into a freeform one**
  and the drop decides whether it re-attaches. Anything else means an
  endpoint you cannot move off a card. The bind targets live in the drag
  CLOSURE: connectors are saved as plain JSON with no `_`-prefix stripping
  of their own (that rule is for cards, `_boardsCardsForSave`), so a
  scratch field parked on one would be written to the document.
- **The rail's third mode** is a selected line — Color / Start / End /
  Label / Dashed / Weight, matching Milanote's own — and the right-click
  menu builds the same actions through the same router
  (`_boardsConnAction`).
- **The PNG/PDF exporter reads the same `_boardsConnGeom` the canvas
  does**, so a curve, a weight or a second arrowhead cannot render one way
  on screen and another in the export. Arrowheads point along the
  **tangent** (from the control point), not the chord.
- One `<marker>` serves both ends: `orient="auto-start-reverse"` is exactly
  what `marker-start` needs, and `currentColor` makes the head follow the
  line's colour. A label is an **empty `<text>` filled with `textContent`**
  — same boundary as card text; a stroke colour is a fixed palette name
  mapped to a CSS variable, so nothing else reaches a style attribute.

### Mood Boards — closing the line gaps (Sept 2026)

Afnan ran Milanote's lines properly and reported back. Most of the round
above already matched; four things did not.

- **Dragging the body moves the line — but only a FREEFORM one.** A
  card-bound line's endpoints ARE the two cards, so dragging it would do
  nothing or silently break the connection; its midpoint handle still
  curves it, the only free parameter it has. Because the bend is stored as
  an **offset from the midpoint**, moving both endpoints carries the curve
  with no extra work — the payoff for that storage choice.
- **Right-click parity**: Cut / Copy / Duplicate / Delete as the shared
  opening block (the same shape a card's menu has, so the shortcuts are
  taught in both places), then Lock position and Bring to front / Send to
  back. **Z-order is a reorder of `_editConnectors`** — connectors paint in
  array order exactly like cards, so no stored field and no migration.
  A locked line keeps its selection outline (that is how you unlock it) and
  loses every handle plus the styling entries it cannot apply.
- **Ctrl+C / Ctrl+V** through the real clipboard events, so the system
  clipboard stays the single source of truth. **A separate tag
  (`groovy-board-lines:`) rather than a shape change to the card payload** —
  an older build in another tab still reads the card one, and a line pasted
  into it is ignored instead of arriving as a malformed card. The id is
  stripped on copy so a paste always mints its own. A **card-bound line
  pastes as the shape it was DRAWN in**, flattened to freeform at its
  current endpoints, because the cards it names may not exist on the board
  being pasted into. Note there are **two** paste paths — the keyboard one
  and the right-click one — and both needed it.
- **Custom colour.** The board colour picker serves two kinds of target now
  through one pair of helpers (`_boardsColorCurrent`/`_boardsColorApply`)
  rather than four call sites each growing a branch. A custom line colour
  is a literal `#RRGGBB` through `_boardsValidHex`; palette names still
  work alongside, and anything unrecognised **falls back rather than being
  passed through**.

**Deliberately not matched:** Milanote sends a deleted line to Trash. Cards
here have no trash either — Ctrl+Z covers them, and a second recovery
system for a one-keystroke-recoverable action is not worth its complexity
(Stage 1).

### Mood Boards — Table, document export and Presentation (Sept 2026)

The last three Milanote gaps, shipped together because two of them share
one idea.

**Table** is a plain `rows[][]` of strings on the card — no per-cell
records and no column schema. The engineering spec proposed typed columns;
that is a second data model to migrate and validate, to hold what these
boards actually use a table for (a small grid of text beside a tech pack).
A typed table can be built on top of this later; the reverse is not true.
Cells follow the click/double-click rule like every card body and are
hydrated with `textContent`. **Adding a row or column grows the card** — or
the new row is drawn outside it and clipped, the same class of bug the
label and reaction rows caused.

**Reading order is built once and used twice** (`_boardsReadingOrder`). A
board is a plane; a document and a slideshow are both a LINE. Two orderings
would disagree the first time anyone added a frame. Frames first (a frame
is how these boards mark a section), each followed by what is inside it,
then everything loose; within a group, cards are **banded by y** (120 world
px) and sorted left-to-right inside the band — plain y-sorting reads a row
of four cards as four rows, plain x-sorting reads columns. A column is
emitted whole, in the order it already owns.

**Document export** — Word, Markdown, plain text, with an optional
recursive pass through nested boards (offered only when there are any).
**The Word file is HTML with a `.doc` extension**, which Word opens keeping
headings, lists, tables and images. A real `.docx` means a ZIP writer and
an OOXML template — a library, against the zero-new-deps line — and the
download toast says so rather than implying otherwise. The recursion swaps
`_editCards` to read a child board (frame membership and column children
are both computed from it) and restores it in a **`finally`**, so a throw
cannot leave the open canvas pointing at another board's array.

**Presentation** walks that same order. Arrow keys, space, PageUp/Down,
Home/End, click to advance, Escape to leave; past the last slide it exits
rather than sticking. Cards with nothing to show are skipped rather than
shown blank. It is **its own fixed overlay, not a mode on the canvas** —
the canvas is a pan/zoom surface with a rail, a minimap and a tray, and
hiding all of that is more work, and more ways to leave it hidden, than
drawing a clean screen. Slides are built with `createElement` +
`textContent`: a slide is the one place a stored string is drawn at 60px,
so getting that wrong here would be the most visible XSS in the app.
`100dvh`, not `inset:0`, for the reason the canvas takeover documents.

### Mood Boards — Column is a real container (Sept 2026)

**This reverses the Stage 3 substitution on purpose**, at Afnan's request.
"Group into Column" was an arrange-once action; it builds a real container
now — one that keeps its order, moves as one, accepts drops and ungroups.

**Frames stay membership-free; a column cannot be.** Geometry answers "what
is inside this box", which is all a frame needs. A column has to own an
ORDER and position its children from it, so membership is stored.

- **Membership lives on the CHILD (`c.columnId`), never as an
  `items:[cardId,…]` array on the column.** That array was the obvious
  shape and is the wrong one: the Stage 6 merge is per CARD, so two people
  each adding to the same column would both rewrite it and the later write
  would win, silently dropping the other's insert. With `columnId`, every
  insert is a change to a different card and the merge keeps both —
  **joining a column never writes the column document at all.**
- **Order is derived from the child's own `y`**, which the layout already
  writes. No second field to keep in step, no fractional-index scheme.
  **Ties break on card id**, so two cards that land on the same y after a
  merge still order identically on every screen.
- **`_boardsLayoutColumn` is idempotent, and that is load-bearing.**
  Opening a board must not mark every card as locally changed (see
  `_boardsLocalChanges`) and fire a write for a layout that is already
  correct. Asserted in `tests/boards.test.js`.
- **A stale `columnId` is INERT** — the card renders as an ordinary free
  card. Nothing is reconciled on read, and no failed write can strand a
  card inside an invisible box. Same discipline as nesting and frame
  membership.
- **Deleting a container never destroys content.** The ✕, Delete and a
  selection delete all RELEASE the cards where they sit and say how many
  were kept; **"Delete column and its cards" is a separate, confirmed
  action**. That was the open question from the Milanote teardown (item
  G9): the safe thing is the default, the destructive one is explicit.
- **Children travelling WITH their column are not re-homed.** Found by
  re-reading before shipping, not in testing: a dragged column puts itself
  in `movingCols`, so it is not a valid drop target for its own children —
  read naively that is "dropped on empty canvas" and **every card falls out
  the moment you move the column**, or move a frame around it.
  `_boardsDropTargets` skips them; a test guards it.
- **Which column a dragged card joins is an OVERLAP test, not the card's
  centre point** (Sept 2026 — see "the column, rebuilt" above). The centre
  rule refused a card sitting 45% inside a column, measured; the rule is
  now the column sharing the most area, at ≥30% of whichever box is
  smaller. `_BOARDS_COL_HEAD` is 63 and is MEASURED — it lives in
  `js/boards.js` and in `.board-column-body`'s `top`, and an invariant
  fails if the two drift apart.
- **A column's height is derived and a child's width comes from the
  column**, so neither axis is draggable — a handle that silently snaps
  back is worse than not offering that axis. Resizing reflows by writing
  styles (`_boardsPaintColumnGeometry`), not by rebuilding the canvas: a
  full render per `pointermove` would redraw every card and connector on a
  46-card board.
- **Containers never nest.** A column is not a drop target for a column or
  a frame — one layout model is enough.
- **Duplicate copies what is inside a column** and remaps `columnId`
  through the same id map the connectors use; a child copied alone is
  freed rather than left pointing at the original.
- Columns paint behind their children (`_boardsRenderOrder`: frames,
  columns, then everything else). Select contents reads **membership** for
  a column and **geometry** for a frame — the one place the two containers
  genuinely differ. The drop indicator lives inside `.board-world`, so it
  is positioned in world coordinates with no pan/zoom maths.

`tests/harness.js` gained **`confirm`/`prompt`** (recorded in `state`,
answering yes by default, overridable through `globals`) — the app has two
blocking dialogs and neither could be exercised before.

`tests/smoke-layout.js` gained a fragment that MEASURES a laid-out column.
**What it does not prove, checked by removing the rule:** the column's
`pointer-events:none`. The children are painted above the column as later
siblings, so `elementFromPoint` reaches them either way. That rule is for
panning and marquee **through** the column background, which no layout
measurement can see.

### Mood Boards — the table, rebuilt to the Milanote spec (Sept 2026)

Afnan sent a Milanote board that is itself a 9-section visual spec for our
board tool — sidebar rail, overflow flyout, add-image panel, then table
anatomy, cell toolbar, cell types, formulas, row/column ops and the object
menu. **Agreed process: one milestone at a time, finish and verify before
the next.** The milestone list, in dependency order: M1 cell model ·
M2 table anatomy · M3 row/column ops · M4 cell types · M5 formulas ·
M6 rail restructure + overflow flyout · M7 add-image panel · M8 object menu
gaps. The six new card types the flyout implies (Sketch, Color, Document,
Audio, Map, Video) are deliberately NOT in M6 — Draw especially is a whole
drawing surface, not a card variant.

**M1 — the cell model.** A cell is stored as a **bare string until it
carries an attribute**, and becomes `{v,…}` only then. That single choice is
what makes M3–M5 need no migration: `Auto`, the default cell type, is
exactly what a bare string already means, so every table written before this
reads correctly untouched. `_boardsCellWrite` **downgrades back to a string
the moment the last attribute is cleared**, so a cell bolded and un-bolded
leaves no object behind on a document that is rewritten on every autosave.
**Seven call sites read `c.rows[r][i]` raw** — the hydrate, the Word/Markdown
export, the presentation slide, the PNG/PDF canvas, the PDF index, the search
index and the input handler — and every one would have rendered
`[object Object]` the first time a cell grew an attribute. All go through
`_boardsCellVal` now; nothing outside the helpers touches a cell directly.

- **A cell colour is a palette NAME painted by a class, never a stored hex.**
  The first cut validated `#RRGGBB` — wrong here, because the swatch palette
  maps to CSS variables that INVERT with the theme, so a literal hex is
  light-on-light in dark mode: the exact bug the embellishments sweep
  removed one commit earlier. Six names is also a stricter allow-list than
  validating a hex, and nothing about the background reaches a `style`
  attribute at all.
- **Focus is independent of edit mode** (`_boardsCellFocus`, separate from
  `_boardsEditingEl`). Every rail action re-renders the canvas and destroys
  the DOM the caret lived in, and the cell toolbar has to stay up while you
  use it — focus is data, so it survives that. It is **re-derived, never
  trusted** (`_boardsFocusedCell`): a row can be removed, the card deleted,
  or a remote merge can shrink the table, and a stale `{id,r,i}` must not
  paint a ring on whatever moved into those coordinates. Cleared with the
  selection, on Escape, and per board-opening beside line mode and undo.
- **The rail's FOURTH mode** (nothing selected / card / line / cell), through
  the same `_boardsCtxRun` router as the other three.

**M2 — table anatomy.** Default is **3 × 4, empty, `head:false`**: the A/B/C
band labels the columns now, and a prefilled "Column A" header row would be
a second labelling of the same thing that disagrees the moment one is
renamed. Existing tables are untouched.

- **Coordinates are DERIVED and never stored** — `_boardsColName` (A…Z, AA…)
  and `_boardsCellRef`, with `_boardsRefToRC` as the inverse for M5's parser.
- **They map 1:1 onto the stored array: `B1` is `rows[0][1]` whether or not
  `head` is set**, because `head` is pure styling (row 0 renders as `<th>`)
  and nothing else. A spreadsheet whose row 1 holds labels and whose sum
  reads `SUM(B2:B4)` is what everyone already knows, and the grammar then
  needs no special case anywhere. **Decided in M1, before any formula code.**
- **The band and gutter stay visible when the table is not selected, just
  dimmed.** Milanote raises them only on selection; ours are the reference
  grammar for formulas, so hiding them hides the feature — and a
  selection-only band would either reflow the table under the pointer or
  need an overlay escaping a card that clips its own content.
- Both are **sticky** (`top:0` / `left:0`). **Corrected after the browser QA
  round: a table almost never scrolls vertically.** `drawH` is
  `Math.max(c.h,_boardsMinCardH(c))` and the resize handle is clamped by the
  same function, so the card GROWS to fit its rows and cannot be shrunk
  below them — 15 rows makes a tall card, not a scrollbar. The sticky band
  therefore only engages where the per-row height estimate **under-counts**
  (wrapped text in narrow cells — exactly the 420px case that caught the
  `+Row/+Col` bug) or on **horizontal** scroll with many columns. The work
  is not wasted, but scrolling is the exception, not the normal case.
  **Open design question for later:** a 100-row table becomes a ~3,000px
  card. Growing beats scrolling for seeing your data, but it should cap
  somewhere. Not changed mid-QA.
- **Not built, deliberately: the round top-right selection handle.** Our
  cards already carry a drag header and a selection outline, and that corner
  is where the delete ✕ lives. The bottom-right diagonal resize handle the
  spec asks for **already exists** for every card and is clamped by
  `_boardsMinCardH`.
- A table can now carry a **caption**, matching the spec's table toolbar
  (Labels · Reactions · Comment · Title · Caption); the other four were
  already there.

**M3 — row and column operations (§8).** Insert and delete act RELATIVE to
the focused cell, from a cell right-click menu and from Alt+Arrow.

- **Positional is the ONE implementation.** `boardsTableAdd`/`Drop` used to
  append and pop; they are thin wrappers now (appending is inserting at the
  end, dropping is deleting the last), so the bounds checks exist once.
- **The focused cell MOVES with the edit.** Insert a row above it and its
  row index shifts down by one; leave the index alone and the focus ring
  lands on the blank row just pushed under it, which reads as the caret
  jumping. `_boardsFocusedCell` re-derives and so can drop a stale focus,
  but it cannot know that a cell MOVED — only the operation knows that.
  Deleting the focused row or column clears the focus outright.
- **A table cell is the one place this file takes the right-click menu back
  from the browser while text is editable.** Everywhere else — a note body,
  a to-do item, an input — the browser's menu wins, because spellcheck and
  text copy/paste belong to it while you are writing prose. A spreadsheet
  cell is not prose. Right-clicking a cell focuses it first, the same rule
  a right-click on an unselected card or line already follows.
- **Alt+Arrow is read BEFORE the editable bail**, like Escape, because a
  focused cell is contenteditable and the bail would swallow it every time.
  It is gated on a focused cell existing, so the one thing it costs —
  Alt+←/→ as word-jump on a Mac — is unavailable only inside a table cell,
  which is exactly where the spec asks for the shortcut.
- **Cut and Copy raise the REAL clipboard events** (select the cell, then
  `execCommand`), keeping the system clipboard the single source of truth —
  the rule the card menu already follows. **Paste cannot**: browsers refuse
  `execCommand('paste')` from script, so it goes through
  `navigator.clipboard.readText()` and says "Press Ctrl+V" plainly when
  that is refused, rather than failing silently.

**M4 — cell types (§6).** `auto · number · currency · percent · text ·
date · check`, each with a per-type format config.

- **THE VALUE IS ALWAYS THE RAW STRING THE PERSON TYPED.** A number cell
  stores `'1200'` and DISPLAYS `1,200`; the formatting is derived at render
  and never written back. That is what makes a type change lossless in both
  directions — switch to Text and you get your `'007'` back, not `'7'` — and
  it keeps `_boardsCellVal` the single reader every export, the search index
  and M5's parser can rely on.
- **`auto` is the ABSENCE of a type**, which is why a bare string needs no
  migration to have one, and why picking Auto *clears* rather than stores.
  Auto does not reformat what you typed: it renders verbatim and only
  right-aligns a numeric value, because a type you did not choose silently
  rewriting `'007'` would be the most surprising thing in the feature.
- **`t` and `fmt` had to be added to `_BOARDS_CELL_ATTRS`.** That list
  drives `_boardsCellWrite`'s downgrade-to-a-bare-string; leave a key out of
  it and the attribute is thrown away the instant it is the only thing the
  cell carries. Asserted both ways.
- **Percentage does NOT multiply by 100** — type 12, see `12%`. A deliberate
  divergence from the spreadsheet convention: in a garment ops tool people
  type 12 meaning a 12% rejection rate, and turning that into 1200% silently
  would be the most confusing thing here. M5 reads the underlying 12.
- **Numbers are read tolerantly** (`_boardsCellNum` strips separators, a
  currency symbol, a trailing `%`), because the stored value is raw text and
  a typed cell should not stop computing because someone pasted `1,200`.
- **A typed numeric cell holding prose is FLAGGED, never rejected** —
  refusing a keystroke inside a `contenteditable` is miserable, and the
  person can see what they typed and fix it.
- **You edit the raw value, never the formatted one.** A currency cell
  showing `Rs 1,200` puts `1200` under the caret, or the first keystroke
  would append to a string the model never held. `_boardsEndEdit` swaps the
  display form back by repainting **that one cell** — it fires on every
  click away from a cell, and rebuilding every card and connector on a
  46-card board to reformat one number would be absurd.
- **A checkbox is the one cell operated with a single click**, so it carries
  the `onpointerdown` guard every control inside a drag surface needs — the
  delete-✕ bug in a new place.
- The type menu's four `›` entries **set the type and then open the format
  menu**, two sequential menus rather than teaching the context menu to
  nest. **Clear resets presentation only** — a type is what the cell IS.

**The QA round after M4 found three things, and two were never M1–M4's
fault at all — they had been broken since the table card shipped.**

- **A cell could never be double-clicked, on any build.**
  `boardsCardDragStart` calls `setPointerCapture` on the card body, and a
  captured pointer **RETARGETS the following `click` and `dblclick` to the
  capturing element**. A note survives that because its `ondblclick` sits on
  the very element carrying the drag handler; a table cell's sits on a
  DESCENDANT, so the cell's handler never ran and the dblclick bubbled to
  the stage — which is why double-clicking a table **spawned a stray note**
  instead of putting a caret in the cell. The fix was the guard the delete ✕,
  the card-name span and the comment badge already carry:
  `onpointerdown="event.stopPropagation()"` on every data cell. **Anything
  clickable inside a drag surface needs it — this is the third time.**
  ~~The cost is that a table no longer drags by its cells; it drags by its
  header strip and by the A/B/C band and row gutter.~~ **SUPERSEDED, and
  that "cost" was itself a bug** — the header strip became inert two rounds
  later, and the grid inherits `cursor:grab` from the card body, so ~44% of
  a table card promised a grab and would not move. A TEXT cell carries no
  guard now and drags like a note body; a CHECKBOX cell keeps it. The
  capture is deferred past the drag threshold instead — see **"to do not
  moving properly", and the guard that caused it**.
- **FIRESTORE DOES NOT SUPPORT NESTED ARRAYS, and `rows` is one.**
  `updateDoc` refused every board carrying a table outright — "Nested arrays
  are not supported" — so **table content had never persisted**, from the
  day the table card shipped. It surfaced as a repeating "Save failed — will
  retry" only once tables started being used in anger. The **wire form wraps
  each row in an object**: `[{c:['a','b']},{c:['c','d']}]`, an array of
  OBJECTS each holding an array, which is legal. In memory rows stay the
  plain nested array every helper reads, so the encoding lives at exactly
  two boundaries — `_boardsCardsForSave` on the way out, and
  `_boardsDecodeCards` at every point a document's cards come back in (board
  open, the Stage 6 merge, the doc-export child walk, `loadBoardsData`'s
  gallery list, the `moodBoards` mirror). Both directions are **idempotent
  and total**, so an older board (plain nested rows) still reads and an
  older build reading the new form renders an empty table rather than
  corrupting one. `tests/boards.test.js` asserts the **rule**, not the
  field: nothing `_boardsCardsForSave()` produces may nest an array in an
  array, so a future array-of-arrays anywhere on a card fails there first.
- **Escape and clicking away did not leave cell mode.** Escape was gated on
  `_boardsEditingEl`, but a cell focused by RIGHT-CLICK has focus without
  edit mode, so it fell straight through; and `_boardsSetSelection` — the
  path a click on empty canvas takes — left the focus behind. The ring and
  the cell rail stayed up with no way out but the Done button. **Note the
  two fixes overlap:** line 893's Escape clears the selection, which now
  drops the focus too, so the gate change is only exercisable with an EMPTY
  selection. The test isolates it that way on purpose — with a card selected
  it proves nothing.

**M5 — formulas (§7).** SUM · AVERAGE · MIN · MAX · COUNT · IF, over M2's
`B2:B4` grammar, with a hand-written tokenizer and recursive-descent parser.
No library: this module has held the zero-new-deps line since Stage 1, and
the grammar is small enough to read in one sitting.

- **A FORMULA IS THE CELL'S VALUE, not a separate field.** `v` holds the
  literal text `=SUM(B2:B4)`. The spec's build note proposed a `formula`
  field; storing it in the value is better here and all three reasons fall
  out of M4's model — the raw string is what you EDIT, so a double-click
  already puts the formula under the caret with nothing new wired; it
  round-trips through every export, the clipboard and the search index
  because those already read the raw value; and it needs **no entry in
  `_BOARDS_CELL_ATTRS`**, so the downgrade-to-a-bare-string can never throw
  it away — the exact bug that nearly ate cell types in M4. Typing
  `=SUM(B2:B4)` by hand also just works, which is what anyone will try.
- **THE RESULT IS NEVER STORED.** It is computed at render from the grid as
  it stands, so there is no cache to invalidate and no way for a stale total
  to outlive a dependency change. The cost is a few thousand lookups on a
  structural render; the renders that matter for feel (drag, resize) do not
  rebuild cells at all.
- **Nothing rerenders on a keystroke** — the caret has to stay put — so a
  total would not move while you type into a cell it depends on.
  `_boardsRepaintFormulas` runs from `_boardsEndEdit`, repainting every
  formula cell in that table the moment you leave.
- **`_boardsFxRun` never throws**, whatever it is handed. It always returns
  `{value}` or `{err}`, so a broken formula shows `#ERR!` **in the cell**
  rather than taking the render down with it. Fuzzed with a junk list in
  `tests/boards.test.js`.
- **Cycles are caught by a `seen` set of `r,i` keys threaded through every
  reference**, so `=A1` in A1 and a two-cell loop both read `#CYCLE!`
  instead of hanging the page.
- **Text in a range is SKIPPED, not zero and not an error** — a column of
  figures under a heading must still add up. `COUNT` counts numbers, not
  cells, which is Excel's rule and the one people expect.
- **The answer is formatted by the CELL's type**, so `=SUM(B2:B4)` in a
  currency cell reads `Rs 45,000` like any typed number would.
- **Arithmetic ships too, beyond what the spec asked.** `IF`'s condition
  needs a comparison evaluator anyway, so `+ - * /`, unary minus and parens
  came almost free — and a formula feature where `=B2*1.15` silently failed
  would be reported as broken the same day.
- Errors: `#REF!` (a cell or range past the edge) · `#CYCLE!` · `#NAME?`
  (unknown function) · `#DIV/0!` · `#ERR!` (unreadable). A formula cell
  carries a faint corner mark so a computed total is distinguishable from a
  typed one — knowing which is which is the whole reason to trust it.

**M6 — the rail, rebuilt against OBSERVED Milanote, not the written spec.**
A browser study of the real product contradicted the spec twice, and both
contradictions changed what got built. That session was scrupulous about its
limits — **no computed CSS, no mid-drag frames, no reduced-motion
emulation** — so every timing in it is eyeballed and none of it is recorded
here as fact.

- **Add image does NOT swap the rail.** The spec says the media tools
  "swap the rail for a full context panel" with "a back-arrow at the rail
  top". Observed: the rail stays intact and the panel opens as a **popover
  anchored to the button**, with a tail, toggled by clicking the button
  again. **The back-arrow belongs to the SELECTION rail, not the media
  panel** — the spec conflated the two. So the overflow (`…`) is a popover
  through the existing `_boardsOpenCtx`, not a second popover
  implementation, and the **back-arrow was added to our selection rail**,
  which previously had no route back to the add-tools except clearing the
  selection.
- **Single-click-then-click-to-place could not be reproduced** in the real
  product — no armed state, no cursor change, no floating preview — and the
  observer saw a "Drag me" coach-mark instead. **It is deliberately NOT
  built.** Our click already places a card immediately, which is useful;
  trading that for an unverified two-step arm would be a regression on the
  strength of a spec sentence nobody could confirm.

What shipped: the rail is **grouped** (content tools · divider · `…` ·
media · Comment/Fit) with `_BOARDS_RAIL_MAIN` / `_OVERFLOW` / `_MEDIA` as
the three lists, and **drag-to-place**.

- **The drag is pointer-based, never HTML5 drag-and-drop.** The stage reads
  a native `dragstart` as "files from the desktop" (`_boardsInternalDrag`),
  so a native tool drag would raise the file-drop overlay — the same
  collision that made card images undraggable until Sept 2026.
- **Nothing is created until the pointer comes up over the stage.** Released
  on the rail, over the top bar or outside the window, the drag is
  abandoned; Escape abandons one in flight.
- **Click-to-place is untouched.** A press that never moves past 5px is
  still a click, and `_boardsSuppressClick` is armed only when the drag
  actually moved — otherwise the drag would eat its own click.
- The ghost is a chip at the cursor that **brightens over the canvas**, so
  "this will land" and "this will be abandoned" look different before you
  let go. Deliberately ONE generic size rather than per-type dimensions:
  those live in `_boardsNewCard`, which is **not pure** (it mints an id), and
  a second copy of that table would be a second thing to keep in step.
- **No Trash at the foot of the rail.** Milanote has one because a deleted
  card goes to a per-board trash; ours do not — Ctrl+Z covers them
  (Stage 1) — so a Trash here would be a second Delete button pretending to
  be a safety net.

**M7 — the add-image panel (§3).** A popover (`_boardsOpenSheet`), not a
rail swap — see M6's correction. Two halves, and they are **not equally
trustworthy**, which the panel itself says.

- **The provider key lives in `netlify/functions/image-search.js`**, in
  `process.env`, never in client code. `js/*.js` is a public static asset;
  a Pexels key pasted into `js/boards.js` would be a published key. A leaked
  search key is not a data breach — which is exactly why it is tempting to
  shortcut — but it still burns someone else's quota and still breaks the
  rule the rest of this repo holds, so it gets no exception for being cheap.
- **"Not configured" is a first-class answer.** With no `PEXELS_API_KEY` the
  function returns `200 {configured:false}` and the panel shows upload only,
  because a red error for a feature nobody switched on reads as a bug.
  **To enable: Netlify → Site settings → Environment variables →
  `PEXELS_API_KEY`**, a free key from pexels.com/api.
- **UNVERIFIED AGAINST THE LIVE API.** The sandbox cannot reach
  `api.pexels.com`, `api.openverse.org` or `api.unsplash.com` — all three
  refused at the egress proxy, checked. The request shape and response
  mapping are written from the documented API and have **not** been
  exercised. Treat the first real call as the test.
- **Keyword chips are DERIVED from the board's own words** (`_boardsImgKeywords`
  over `_boardsCardText` plus the title, stop-worded, capped at six).
  Nothing stored, nothing to keep in step — the same discipline as the label
  library and frame membership.
- **Picking a stock photo UPLOADS it to Cloudinary rather than storing the
  remote URL.** A remote URL would make the card depend on a third party
  forever and would break the PNG/PDF export the first time that host does
  not send CORS headers — the exporter draws with `crossOrigin` and a
  tainted canvas refuses `toBlob` outright. Re-uploading makes a picked
  photo indistinguishable from one off your own disk. Cloudinary takes a
  remote URL as `file` on an unsigned upload, so it is one request and does
  not depend on the photo host allowing a cross-origin fetch. **If it fails
  the card is not created and the failure is said out loud** — a silently
  fragile card is worse than no card.
- **Upload lands on the CANVAS, never in an Unsorted holding area** — the
  one thing the spec's build note explicitly asked us to do differently.
- Found while building: `_boardsImgPanelRepaint` first used
  `getElementById('board-sheet-body')`, but **`.board-sheet-body` is a
  CLASS**. It fails silently and the panel never repaints — exactly the
  dead-button shape this module keeps producing. `querySelector` now.

**Still unmeasured, and the honest way to get it:** every motion timing in
the study is eyeballed. Real durations and easings need DevTools' Animations
panel on the live product, or a 60fps screen recording stepped through. **No
motion work should be done off the estimates** — that is M9's problem, and
it starts with measurement.

**A card names its own type in its header, and the table did not.** The
`kind` ternary (`js/boards.js`, `_boardCardHTML`) had no branch for `table`,
so it fell through to `'Note'` — a table card labelled itself NOTE. Found in
the browser QA round and filed there as cosmetic; it is a mislabel, and it is
one line. Columns and frames render their own markup with an in-place title
and **no type label at all**, so they were never affected — asserted, so the
distinction stays on the record rather than being re-investigated.

**The `+Row/+Col` strip lives OUTSIDE the scrolling element**, and it took
three attempts. As a plain flex child it scrolled out of reach on a table
taller than its card; made sticky, it then covered the bottom row so a
checkbox there could not be clicked. Both were found by `smoke-layout`, both
only with a table that actually overflows — and the hit-test check reads a
legitimately scrolled-away control as "covered", so **the fragment cannot
hold that ground**. The nesting is what matters, so `tests/boards.test.js`
asserts the nesting instead. Worth knowing when adding a control to any
scrolling card body.

**`_boardsTableMinH` measures per ROW, not as a flat count** — a cell set to
the large text size makes its whole row taller, and a flat 28px left the
`+Row/+Col` strip hanging outside the card. **Found by `smoke-layout` the
same day the size attribute shipped; no logic suite could have seen it**,
and both that and the sticky strip were verified by reverting each and
watching the check fail.

### Mood Boards — M8: the object menu, and the Trash we did not build (Sept 2026)

The last milestone of the Milanote spec round. §9's object menu was already
built — Cut/Copy/Duplicate/Delete with their real shortcuts, Group into
Column, Lock, Bring to front, Send to back, and the provenance footer. Its
**build note** was the open question: *deletes should go to a recoverable
Trash and never hard-delete by default.*

**Afnan declined the Trash** ("keep ctrl+z, no card trash"), which matches
what this file had already decided twice on its own — cards have no trash
(Stage 1) and neither do connectors, because Ctrl+Z covers them and a second
recovery system for a one-keystroke-recoverable action is not worth its
complexity.

**That decision is only defensible if the keystroke is DISCOVERABLE, and it
was not.** `boardsDeleteCard`, `boardsDeleteSelection` and
`boardsDeleteConnector` all called `_boardsPushUndo()` and then said
**nothing at all**. The safety net existed and nobody was told about it —
which, from the seat of a person who has just lost a card, is
indistinguishable from not having one. So M8 is not a Trash; it is the
honesty a missing Trash requires.

- **Every delete names what went and how to get it back.**
  `_boardsUndoableToast(what)` is the single phrasing
  (`"Note deleted — press Ctrl+Z to undo"`), and `_boardsCardNoun(c)` is the
  single type→word map so no toast reads a generic "Card deleted". The map
  is asserted per type, because the card header's own type label had exactly
  this bug (no `table` branch, so a table introduced itself as a NOTE).
- **Deliberately a toast, not a confirm.** A confirm on every delete is the
  thing that makes people stop reading confirms — and then the one that
  matters is clicked through too.
- **Exactly one toast fires per delete, and the chaining is what enforces
  it.** A column delete already says "N cards kept on the board" and a
  sub-board link already says "the board is back in the boards list"; the
  undo toast is chained after both with `else`, and the sub-board branch
  had to become an `else if` for the same reason. Unchained, deleting a
  column says two contradictory things at once. `tests/boards.test.js`
  counts the toasts rather than matching one of them — verified by
  unchaining it and watching both cases report 2.
- **The two deletes that are NOT a plain undo stay as they were, and both
  are already honest.** `boardsDeleteColumnAndCards` asks first and puts
  "Ctrl+Z undoes it." in the question, where it belongs. `boardsTrayRemove`
  says **"This cannot be undone"** — and that is true, not a hedge:
  `_boardsPushUndo` snapshots cards and connectors only, and the Unsorted
  tray is saved in `head`. A test asserts the tray confirm does **not**
  promise Ctrl+Z, so a future tidy-up can't make it lie.
- **Provenance says "you" for your own card** — `Added by you · just now`
  rather than your own name read back at you. Uses the bare `session` name
  (`typeof session!=='undefined'&&session`), never `window.session`; see
  the Labels/reactions note for why that distinction has already cost this
  file one silent bug.

Also corrected here: the comment above "Group into Column" still said there
was deliberately no stored column container (Stage 3). That stopped being
true when Column became a real container — a stale comment on a load-bearing
decision is worse than none.

### Mood Boards — the Trash (Sept 2026) — REVERSES M8

M8 shipped a toast INSTEAD of a trash. Afnan then sent Milanote's own trash
panel (rail button at the foot, **Deleted by me / Deleted by others**, day
groups, **Empty trash**) and asked for **both**: "trash should exist and
ctrl + z should result in undo". He is right, and the earlier reasoning was
wrong — the two answer different questions. **Ctrl+Z is "that was a
mistake, just now"; the trash is "where did that card go last Tuesday",
and one keystroke of history cannot answer the second.**

Four decisions hold it together:

1. **A SUBCOLLECTION (`mood_boards/{id}/trash/{entry}`), not an array on
   the board document.** `unsorted` is a plain array because one person
   fills their own tray; a trash has a "Deleted by others" tab *by
   definition*, and the Stage 6 merge is per CARD — two people deleting at
   once would each rewrite a whole array and the later write would silently
   drop the other's entry. One document per deleted card makes concurrent
   deletes independent. It also keeps a growing pile of deleted cards out
   of the document that is rewritten on every autosave.
2. **AN ENTRY IS HIDDEN ONCE ITS CARD IS BACK ON THE BOARD, and nothing is
   written to make that true** (`_boardsTrashLive`). That is the whole
   trick that lets Ctrl+Z and a trash coexist: undo restores the card under
   its own id, the entry stops matching, the row disappears — no write, no
   coupling to the undo stack, and no way for the two to disagree. Same
   discipline as nesting, frame membership and a stale `columnId`.
   Asserted, including that the undo writes nothing at all.
3. **Cards are ENCODED on the way in.** A table's `rows` is a nested array
   and Firestore refuses those outright — the bug that meant table content
   never persisted. A trashed table is the same shape, so it goes through
   the same `_boardsEncodeRows`/`_boardsDecodeCard` boundary. The test
   asserts the **rule** (nothing a trash write produces may nest an array
   in an array), not the field.
4. **The lines come back too.** Deleting a card drops the connectors
   touching it; without them "restore" would quietly return a different
   card from the one that went. They are captured **before**
   `_editConnectors` is filtered — afterwards there is nothing left to
   record — and re-added only where BOTH endpoints are on the board and the
   line is not already there, so restoring two ends of one line, in either
   order, restores it exactly once.

- **A bulk delete is ONE `writeBatch`**, not N round trips. `tests/harness.js`
  gained a `writeBatch` stub (recording into `state.batches` and
  `state.writes`) so both the batch path and its contents are testable.
- **Purge rights mirror `firestore.rules` exactly** (`_boardsTrashCanPurge`):
  your own entry, the board's owner, or an app owner. **Empty trash empties
  the tab you are looking at** and says how many it kept.
- **An entry is never edited** — created and purged only — so the rule has
  `allow update: if false`, like the activity feed.
- **The Unsorted tray still says "cannot be undone", and that is still
  true.** `_boardsPushUndo` snapshots cards and connectors only; the tray
  lives in `head`. A test asserts that confirm does **not** promise Ctrl+Z,
  so a future tidy-up cannot make it lie.
- **The rail's Trash is a DESTINATION, not a Delete button** — M6's note
  said there would never be one precisely because a Trash that only deleted
  the selection would be a second Delete pretending to be a safety net.
  That objection is answered now that deleted cards really go somewhere.
- **`firestore.rules` CHANGED — it needs a republish.**
- **Nobody has looked at the panel in a browser.** ~~The sandbox still cannot
  sign in (gstatic blocked), so the visual is unverified as usual.~~
  *(SUPERSEDED 29 Sept 2026: the gstatic premise is false, and a headless QA session has
  signed in and rendered the Board page — see "Sandbox limits". That run stopped before it
  opened this panel (its report lists no screens), so the panel is still unlooked-at by
  anyone, human or session.)*

### Mood Boards — the rail is a column (Sept 2026)

Afnan, comparing our canvas with Milanote's side by side: theirs runs "along
the whole left side", ours is "not user friendly". Ours was a **floating
rounded pill centred vertically**; Milanote's is a full-height column flush
to the edge with Trash pinned to the floor.

- **It overlays the stage rather than insetting it** — deliberate. The
  stage's bounding rect is what `_boardsScreenToWorld` measures, so leaving
  its geometry alone keeps every pan, zoom, drag and marquee calculation
  untouched. An opaque background hides what pans underneath exactly as a
  real column would.
- **`.rail-grow` pins Trash to the bottom** (a `flex:1` spacer emitted for a
  `{grow:true}` item), and collapses on a phone where the rail is a
  horizontal scroller.
- **The phone dock has to undo more than it used to.** Width, the right
  border and the square corners now come from the desktop rule, so the
  `max-width:560px` block restores all three explicitly — leave one out and
  a full-height column docks to the bottom of a phone.
- **The clipping claim was MEASURED, and the first version of it was
  wrong.** It was first asserted from arithmetic (~13 tools × ~48px vs the
  old `max-height:calc(100% - 40px)`), which is exactly the kind of claim
  this file says not to make. Measured: the rail's content is **~616px**, so
  the old pill overflowed on any stage shorter than **~656px** — a 720p
  laptop once browser chrome and the board's top bar come off. At a 660px
  stage BOTH layouts fit (620 of room for 611 of tools, a **9px** margin),
  which is why the first `smoke-layout` fragment proved nothing. It is sized
  to **640px** now and verified both ways: the old pill reports 616 > 598
  and fails, the column passes.
- **`tests/smoke-layout.js` gained a rail check**: the tool rail must never
  need VERTICAL scrolling. It is navigation chrome, and a tool you have to
  discover by scrolling is a tool nobody finds. Scoped to the vertical axis,
  so the phone dock (sideways by design) is naturally exempt.

**It also exposed a real flaw in the probe itself, now fixed.** The
"text clipped completely out of view" check walked up to the first ancestor
with `overflow-x:hidden` **or** `overflow-y:hidden`, then judged the element
against that box on **both** axes. The phone rail is `overflow-x:auto;
overflow-y:hidden`, so every tool scrolled past its right edge was reported
as invisible — but a **scrollable** axis has not hidden anything, it has
moved it, and it comes back when you scroll. The check is **per axis now,
and only an axis that is genuinely `hidden` counts**. That is the same false
positive recorded under the `+Row/+Col` strip as the reason a fragment could
not hold that ground. Verified both ways: a row pushed entirely above its
`overflow:hidden` panel is still caught.

**And the documented trap caught me writing that comment:** the PROBE is a
template literal, so a **backtick in a comment closes it** and the whole
file stops parsing. Written out again without them.

### Mood Boards — the top bar, regrouped (Sept 2026)

Afnan: "the top menu milanote is polished which ours is not". Ours carried
**thirteen same-weight `tool-btn`s in one row** — Undo, Redo, Find,
Comments, Unsorted, ✋, −, %, +, Fit, Map, Snap, ⋯ — so nothing read as
primary, and **five were already hidden at phone width**, which is the tell
that the row was over capacity at every width.

Milanote splits its header into identity (breadcrumb), the board title, and
actions grouped by kind, with everything about how the board is *looked at*
behind one **View ⌄**. Ours is now
`Undo Redo │ Find Comments Unsorted │ View·100% │ ⋯` — seven controls.
**The Hand toggle left View again in Sept 2026** — see "the Hand tool moves
to the rail"; it is a mode you flip constantly, and a menu row showed its
state only once you reopened the menu.

- **`#board-zoom-readout` keeps its id and moves INSIDE the View button.**
  `_boardsApplyTransform` writes that element on every pan and zoom;
  relocating rather than renaming it is what let that function stay
  completely untouched, and it keeps the zoom reading visible without a
  control of its own.
- **The View menu is the SAME `.board-menu` machinery as `⋯`**, not a second
  popover implementation. `_boardsSyncMenu()` was taught about both, so the
  **eight** existing `_boardsMenuOpen=false;_boardsSyncMenu()` call sites
  needed no change at all. Opening one closes the other — two dropdowns in
  the same corner is the mess this regrouping exists to remove — and a test
  asserts they can never both be open.
- **The outside-click closer had to stop trusting `.board-menu-wrap`.** Each
  menu now lives in its own wrap, so a click inside one must still close the
  other; the old `closest('.board-menu-wrap') → return` left View open while
  you used `⋯`. It keeps the "read the DOM, not just the flag" lesson.
- **Snap is the one View toggle that repaints its own label.** Hand and
  Minimap both call `_boardsRenderCanvasAndWire()`, which rebuilds the menu
  with fresh labels and restores its open state through `_boardsSyncMenu()`;
  Snap does not re-render, and it is a menu row reading "Snap to grid: on"
  now rather than a bar chip whose state was carried by a class.
- **The View menu deliberately does NOT close on its own items**, unlike
  `⋯`. These are view toggles you use in sequence (fit, then zoom out, then
  snap on); the closer returns early for a click inside the same wrap.
- **The `⋯` menu's phone-only Fit / Zoom to 100% / Snap entries are gone** —
  View offers them at every width, and two surfaces for one action is
  exactly what the rail/selection-bar merge exists to prevent. Board
  colour/icon stay there on a phone.

**A real bug fixed in passing: the top bar hardcoded the word "Saved".**
The save indicator was deliberately removed (see "Making it feel instant"),
and `_boardsSetSaveStatus` does render `''` normally — but **nothing calls
it on first render**, so every board opened showing a stale "Saved" next to
its title. Visible in Afnan's screenshot. The span ships empty now.

`tests/smoke-layout.js` gained a top-bar fragment. **Verified both ways** by
covering the bar with a transparent `::after` overlay: the hit-test names
every buried control. That check is the one that matters here — the View
button is now the ONLY route to zoom, Fit, Snap and the minimap, so a View
button the browser cannot click takes all four down with it.

### Mood Boards — level of detail, and the cropped image (Sept 2026)

Two findings from Afnan putting our board beside Milanote's.

**"Zoom out and theirs is readable, ours is not."** The first guess was font
size. It was wrong. **Milanote stops drawing card CHROME as you zoom out and
we drew all of it at every zoom** — verified before changing anything: there
was no zoom-dependent rendering in `js/boards.js` at all.

A card carries a ~26 world-px header strip (type label, name, comment badge,
delete ✕), a border, a shadow, a resize grip and possibly label/reaction/
caption rows. At 22% that header is about **5 physical pixels of grey
banding** across a card barely 40px wide, and every piece of text in it is
under 3px — illegible but still painted, so it reads as mush rather than as
nothing. Milanote's cards at 27% are just the pictures.

- **Three buckets stamped as `data-lod` on `.board-world`** — `far` (<35%),
  `mid` (35–70%), `near`. CSS does the rest: no re-render, no per-card JS.
  It rides `_boardsApplyTransform`, which already runs on every pan and
  zoom, and **the attribute is only written when the bucket CHANGES** so a
  pinch does not thrash the style engine. Asserted.
- `mid` drops the two controls too small to hit (resize grip, delete ✕).
  `far` drops everything but the content, hides text rather than painting it
  illegibly, and flattens the shadow and most of the corner radius.
- **The header stays in the DOM as a thin 10px strip rather than being
  removed** — it is the drag handle for `link` cards, the one type whose
  body does not drag.
- `tests/smoke-layout.js` renders the same three cards at `near` and at
  `far`, and asserts the **contract** (no chrome painted at far, header
  under 12px). **Verified both ways** — deleting one selector fails it
  naming `.board-card-kind`. The fragment also guards the risk in hiding a
  flex sibling: the body grows into its space, which could clip.

**"I pasted the same image into both and ours is cut."** Verified from the
code rather than guessed, and it was neither image size nor Cloudinary.
Card images draw with **`object-fit:cover`, which CROPS to fill**, and an
image card was born 170×120 and **never resized** — while the file branch
*three lines away* always called `_boardsFitPdfCard`. So a portrait photo
showed the middle 170×120 slice of itself. The `image` branch of
`_boardsUploadFileToCard` simply had no fit call.

- **`_boardsFitImageCard(c,res)` mirrors `_boardsFitPdfCard`**, using the
  `width`/`height` Cloudinary already returns. `cover` is KEPT rather than
  swapped for `contain`: once the card matches the picture's ratio, cover
  crops nothing, and `contain` would letterbox every card anyone later
  resizes by hand.
- **A very tall picture brings its WIDTH down with the height cap.**
  Clamping height alone would crop the thing the function exists to stop
  cropping. The floor (`_BOARDS_IMG_MIN`) is deliberately **low (40)** for
  the same reason — set it high and it fights the ratio standing next to it.
  Found by the test: at 80 a 10:1 picture came back at 80×520, re-cropped.
- **All four image paths go through it** — paste, drop-onto-card, the
  add-image panel's stock pick, and the Unsorted tray (which now carries
  `imgW`/`imgH`, free in the upload response). An older tray item without
  them keeps the default rather than guessing.
- The same "someone resized it mid-upload" guard the file path uses.
- `_BOARDS_IMG_W`/`_BOARDS_IMG_H` name the birth size so `_boardsNewCard`
  and the unsized-guard cannot drift apart.

### The Comfortable type scale missed the export canvas (Sept 2026)

Afnan asked me to double-check the board was actually on the Comfortable
scale. The screen is. **The PNG/PDF export was not**, and the reason is
structural rather than an oversight.

The sweep (`e0a0b5b`) applied `f(x) = x<11 ? 11 : x+1` by script, "matching
only a literal `font-size:<number>px`". `_boardsRenderExportCanvas` draws the
board by hand onto a 2D canvas, so every size it uses is a **`ctx.font`
string** — which that pattern cannot match. All **17** were missed and
**7 sat below the 11px floor**, down to 8px.

**They are directly comparable to the CSS sizes**, which is what makes it a
real drift rather than a separate scale: the exporter does
`ctx.scale(scale,scale)` and then translates into **world coordinates**, the
same unit a card's `font-size` uses. Card body text read **13.5px on screen
against 12px in the export**.

Fixed by applying the sweep's own rule to exactly those 17 sites (8→11,
8.5→11, 10→11, 11→12, 12→13, 15→16), scoped to lines containing `ctx.font=`
so nothing else could be touched.

`tests/invariants.test.js` now fails if any `ctx.font` size in
`js/boards.js` drops below 11. **The next mechanical font sweep will miss
these again** — the check is what notices. Verified both ways.

### Mood Boards — the side panels covered the top bar (Sept 2026)

Afnan's screenshots, three in a row, all showed the word **"Comments" cut
off mid-word** by the open Unsorted tray. The tray, the comments drawer, the
card trash and the share modal are all `position:absolute; top:0`, and their
containing block was **`.board-canvas-wrap`** — which is `position:fixed;
top:0`, i.e. the VIEWPORT top. So each of them painted over the top bar.

Fixed with one new element, **`.board-below`** (`position:relative;flex:1`),
wrapping everything under the bar. `top:0` now means "under the bar" with no
magic number, and it survives the bar wrapping onto two rows at a narrow
width. The panels stay **siblings of the stage** rather than moving inside
it: the stage carries `touch-action:none` and the pan/marquee pointer
handlers, and a panel inheriting either would be a different bug.

`tests/smoke-layout.js` renders the top bar **with the tray open** —
verified both ways: dropping `position:relative` from `.board-below` fails
the hit-test naming `Unsorted`, `View 100%` and `⋯` as covered by
`DIV.board-tray-head`.

**That fragment immediately found an unrelated dark-mode bug**, which is
what it is for: `.board-zoom-pill` measured **1.11:1** — near-black on
near-black. Its background is a LITERAL `rgba(0,0,0,.74)` while its ink was
`var(--on-dark)`, which INVERTS. The rule this file already states: *a
literal white is only correct where the background is also literal.* The
pill is that first case, not the second.

### Mood Boards — two bugs in the level-of-detail rules (Sept 2026)

Afnan: "zoom out function is still messy and has bugs as you can see in the
image." Both were mine, both in the CSS shipped one commit earlier, and both
were verifiable from the file rather than from the screenshot.

- **A TINTED card kept its coloured header banding at 22%.**
  `.board-world[data-lod="far"] .board-card-head` is three classes
  (`.board-world` + the `[data-lod]` attribute + `.board-card-head`); so is
  `.board-card-el.tint-green .board-card-head`. **Equal specificity, and the
  tint rules sit ~365 lines LATER in the file**, so they won — which is
  exactly the green band across his WINTER 2K27 card. Forced with
  `!important` rather than reordered: the LOD block belongs beside the card
  rules it modifies, not scattered after every tint.
- **A sub-board card still painted its "Open →" button.** `far` hides
  controls and keeps content, and that button is a control nobody can hit at
  22%. `.board-subboard-title` deliberately STAYS — it is the card's only
  content, and a board link with nothing drawn is a blank rectangle.

The probe now asserts **no card header paints a background at far zoom**,
with a tinted sub-board card in the fragment. Verified both ways: dropping
the `!important` fails it naming `board-card-el type-board tint-green`.

**The general lesson, worth more than either bug:** a `[data-lod]` rule is
class-level specificity, so it does NOT automatically beat the per-card
modifier rules it is trying to suppress. Any future LOD rule overriding an
existing card style needs `!important` or a later position.

### Mood Boards — the preview would not close on the backdrop (Sept 2026)

Afnan: "double clicked on the image to open it bigger but when i click on
the grid to close it does not close, it closes by just clicking on cross on
the top right."

**The handler existed and had never once fired.** It tested
`e.target===wrap`, and the wrap is a flex column **completely covered by its
own bar plus `.board-preview-body`, which is `flex:1`** — so it has no
exposed pixels and that condition is essentially never true. The dark space
around the picture IS the body. Dead since the preview shipped.

`_boardsPreviewBackdrop(t,wrap)` names the rule: the body or the wrap close
it; **the picture, the PDF iframe and the top bar never do** — clicking the
thing you came to look at must not dismiss it. Extracted rather than inlined
so it can be asserted at all: the overlay is built with `createElement` and
`querySelector`, which the node harness stubs out, so the predicate is the
only part testable without a browser.

**A test-suite bug found on the way, worth more than the fix.**
`tests/boards.test.js` had one convention — *the last block returns its
promise* — and the image-fit block I added earlier used `return (async…)()`
**in the middle of the module**, which ends the function and silently drops
every block below it. It had killed the new preview block AND the whole
pre-existing PDF-sizing section. **The only symptom was the assertion total
going DOWN when tests were added** (735 → 728), which is easy to read as a
flaky count rather than dead code. Async blocks now `_pending.push(…)` and
the final block resolves them all: 728 → **759**. **If the total ever drops
after adding a test, look for a `return` in the middle of the module.**

### Card text has its own floor, ABOVE Comfortable (Sept 2026)

Afnan, pointing at a sub-board card's "8 cards" line: "too small cant read
them they are not comfortable… everything should be comfortable to read in
the board."

**The Comfortable sweep was right and still left the board wrong, and the
reason is one sentence: card internals are the only text in this app that
gets multiplied by a ZOOM factor.** Everything inside `.board-world` carries
the board's `scale()`, so an 11px label is 11px *only at exactly 100%*. Afnan
works at **84%**, where 11px renders at **9.2px**. The app-wide floor of 11
is correct for chrome — the rail, the top bar, the panels — because none of
that scales.

**Card-internal text therefore floors at 13px** (~11px at 84%, ~10px at
75%), with the hierarchy lifted above it: body and to-do text 13.5→**15**,
sub-board title 14→**15**, frame title 13→**14**, heading 16→**17**, the
A/B/C coordinate band 11→**13**, and the table cell size attribute (set
INLINE in `js/boards.js`, so no CSS scan sees it) small 12→**13**, large
16→**18**.

**Bigger text in a fixed-height card is the bug class this module keeps
producing, and it produced it again.** `smoke-layout` caught a sub-board
card wearing labels + reactions + a caption where the reactions row painted
straight over the "Open →" button. The fix is the documented one — grow the
CARD: `_BOARDS_CHROME_H` 26/22/26/24 → **28/25/28/27** and
`_BOARDS_MIN_BODY_H` raised across the board. `_boardsTableMinH`'s per-row
estimate moved with it (28→32, big 36→42, header 26→28, band 20→22), or the
`+Row/+Col` strip lands outside the card for the third time.

`tests/invariants.test.js` holds the floor: no `.board-*` card rule under
13px, plus the inline cell size. **Verified both ways** — putting
`.board-subboard-meta` back to 11px fails it by name, which is the exact
line from the screenshot.

### Mood Boards — Home is a board (Sept 2026)

Milanote has no "list of your boards" page: **home IS a board**, and your
boards are cards on it you arrange like anything else. The `boards` page is
that now — `boardsOpenHome()` resolves (or creates) this person's Home and
hands off to the canvas, so every board tool works on the thing that
organises boards.

**The flat list stays, on its own page (`boards-all`)**, reached from
Home's ⋯ menu. That is the Stage 4 safety net, not timidity: a board here is
discoverable by QUERY, never only by a link, so no failed write, no deleted
card and no broken Home can strand one. Milanote can lean on its tree
because the tree is its only truth; ours has a query behind it.

- **Home is an ordinary `mood_boards` document** with `isHome:true`,
  private, owned by that person. **No `firestore.rules` change** — the
  `ownerUid` clause every personal board uses already covers it. Two tabs
  could each create one, so `_boardsMyHome()` picks the **oldest**
  deterministically and the loser is just an empty board.
- **`_boardsHomeSync()` reconciles on open, and the order matters.**
  *Dedupe* first (two devices placing the same board make two cards with
  different ids, and the Stage 6 merge keeps both — nothing can tell it is
  one board twice; running dedupe first stops a duplicate reading as
  "already placed"). Then *prune* cards for boards **positively known to be
  trashed** — never one merely absent from `moodBoards`, because a partial
  load (one of `loadBoardsData`'s three queries failing) would otherwise
  empty someone's Home. **Auto-place is no longer part of it** — see "the
  Boards panel" below, which reverses that.
- **Placement is SAVED, not derived.** One-time per board; after that Home
  is an ordinary board and a card you move stays moved.
- **Sitting on a Home is not "nested".** `_boardsNestedIds` only ever
  follows a real `parentId`, so a board on your Home still lists at root in
  All boards and still reaches everyone else's Home. Same reason, creating
  a board from Home makes a **root** board with a card on Home, not a
  sub-board — nesting it under a board only you can read would drop it out
  of the list for you and nobody else.
- **Deleting a board card on Home TAKES IT OFF HOME** and leaves the board
  alone — it goes back to the Boards panel. It used to ask to trash the
  whole BOARD, which was right while auto-place existed (removing just the
  card was an action that undid itself) and is wrong now; trashing the
  board is **"Move board to Trash…" on the card's right-click menu**,
  owner-only, matching `firestore.rules`. Everywhere else, deleting a board
  card still just unlinks a sub-board. Home itself can't be deleted,
  renamed, shared, templated or made Team, and its top bar drops all of it.
- Back from Home leaves the module (Creative Hub); back from a root board
  goes to Home, or to All boards if that is where you came from
  (`_boardsCameFromAll`).

### Mood Boards — Home's Boards panel (Sept 2026) — REVERSES auto-place

Afnan, from Milanote's home: *"ON Home there should be a tab such as
unsorted ... which is able to hold Public + Private boards, with button to
select public + private board as well"*, plus search-and-scroll-to-it, and
taking a board off Home should return it to the list.

The Unsorted tray grows a **second tab, on Home only** (`_boardsTrayTab`,
per viewer in `localStorage` like the minimap and snap): Unsorted | Boards.
Search (debounced 180ms), an All · Team · Private segment, `+ Team board` /
`+ Private board`, `Place all`, and rows you click or drag onto the canvas.

**THE LIST IS DERIVED FROM THE SAME QUERY THE GALLERY READS**
(`_boardsHomeList`), not a stored holding pen — Unsorted is the opposite
kind of thing (items that exist nowhere else and must be stored), which is
why the two share a panel and nothing else. Everything follows from that:
nothing to keep in step when a board is made on another device or restored
from Trash; "on Home" is derived too (`_boardsHomeCarded`, a card pointing
at that board id); and a board can never be stranded, since the panel, All
boards and the gallery search all read one `moodBoards`.

- **AUTO-PLACE-ON-OPEN HAD TO GO, and that is the load-bearing part.** It
  and the panel answered the same question in opposite directions: a card
  you deleted came straight back on the next visit. That is the *only*
  reason `boardsDeleteCard` used to trash the whole BOARD on Home. It also
  settles the awkwardness the old note recorded — an automatic arrangement
  could not be undoable, whereas `boardsHomePlaceAll` is a button you
  pressed and pushes undo like anything else. `_boardsHomeAutoPlace` is
  still the one implementation, now called only from there.
- **A keystroke repaints THE LIST ALONE** (`_boardsPanelRepaint`). A full
  `_boardsRenderCanvasAndWire()` per character would redraw every card and
  connector on a 46-card board and destroy the input the caret is in — the
  same reason the Find bar does not rerender.
- **Titles are hydrated with `textContent`** (`_boardsPanelHydrate`), never
  interpolated. Someone else named that board and it is drawn into your
  page. The hydrate returns immediately when `#board-panel-list` is absent,
  because it runs on every canvas render.
- **Drag-to-place is pointer-based**, like the tray's drag-out and for the
  same reason: the stage reads a native HTML5 drag as "files from the
  desktop" (`_boardsInternalDrag`). The drop arms `_boardsSuppressClick` —
  the row captured the pointer, so the click that follows is **retargeted
  to it** and would place the board a second time. That is the delete-✕
  retargeting in a new place; it keeps happening.
- **On Home the top-bar button says `Boards` and opens the Boards tab**
  (`boardsToggleBoardsPanel`). A button labelled Boards that opens Unsorted
  is the kind of small lie that makes a UI feel broken.
- **A brand-new Home opens the panel once** (`_boardsHomeFirstRun`) — only
  when Home has no cards at all, and deliberately **not persisted**: a
  first-run nudge, not a setting. Without it, retiring auto-place leaves a
  new person on an empty canvas with nothing saying where the boards went.
- A row names the owner **only when it isn't you**. Private covers both
  your own boards and ones shared with you, since all three of
  `loadBoardsData`'s queries land in the same `moodBoards`.
- `tests/boards.test.js` covers it (32 assertions) and
  `tests/smoke-layout.js` gained a fragment — **verified both ways**:
  dropping `min-width:0` from the row's info column fails it, naming the
  overflowing row and the covered Open button, which is the Profile
  directory's shape exactly.

**Found while doing this, already red on `main`:** the assertion "the
markup carries no cell text" searches the WHOLE table card's markup, and a
card id carries `Date.now()` — `1789724573410` contains the digits `245`,
which is the cell value the test looks for. Diagnosed by printing the match
and its context, not by re-running until it passed; the id is pinned now.
**Any assertion that greps rendered markup for a short string has this
shape** — scope it, or pin whatever carries a timestamp.

### Mood Boards — Home's panel, rebuilt to Milanote (Sept 2026)

Afnan, with ours beside Milanote's: the panel *"should be wider and always
open and a funtion to soft close"*, a board should be read by its **picture**
and its **whole name**, you should be able to set that picture yourself
(upload or text), assign a colour with a picker, and the Team/Private split
and the search should stay but improve.

**Most of it already existed, and finding that was the first job.** Colour,
icon, rename, duplicate, template, Team/Private and Trash have been on the
gallery's right-click menu since it shipped, behind `_boardsGalleryCtxRun`,
which acts on a board **by id** — exactly what a panel row is. So the row's
`⋯` and its right-click open **that** menu rather than a second one. Picture
and colour arrive in both surfaces at once and cannot drift. That is the
rail-and-selection-bar mistake, not repeated.

Four real gaps were left:

1. **A board PICTURE (`b.coverUrl`), and then one sheet for the whole
   tile.** Afnan, on the next pass: double-clicking the picture should
   offer colour, upload an image, assign text, assign a number "however
   someone wants it". **Four ways to fill one tile belong on ONE sheet**
   (`boardsOpenBoardLook`), not behind four menu entries whose names you
   have to know — a person choosing how a board looks is comparing them,
   not picking a command; Milanote's own panel does the same
   (Recommended · Letters & numbers · Upload an image). **They all write
   the same two fields:** a letter, a number and an emoji are all
   `b.icon`, a short string the tile already rendered, so "assign text"
   and "assign number" needed **no new field and no migration**. The
   sheet reopens after each choice, so trying three colours is not three
   round trips, and Custom colour still hands off to the existing HSV
   sliders rather than a second implementation. The gallery menu's four
   entries collapsed into one (`g:look`) for the same reason.
   `b.coverUrl` itself: `_boardsTileHTML` takes an uploaded
   picture, then an emoji icon, then the first letter — a board always has
   a tile and nothing migrates. **Only an ANCHORED
   `https://res.cloudinary.com/` URL is accepted** (`_boardsCoverUrl`): the
   string goes straight into an `<img src>`, and `res.cloudinary.com.evil.test`
   must not pass. Same rule as `_profPhotoUrl`, duplicated rather than
   shared because `profile.js` loads AFTER this file. **Cloudinary's own
   answer is re-checked before it is written** — that is the moment not to
   trust a URL, not the moment to relax.
2. **Always open, with a SOFT close.** On Home the panel is always in the
   DOM; Close **collapses** it to a rail carrying the board count and the
   way back. That is what makes it soft — it does not vanish, and returning
   is one click on something visible. Per viewer in `localStorage` like the
   minimap and snap, defaulting to **expanded**, because a panel that
   remembered itself shut would quietly undo "always open". A paste
   un-collapses it: collecting into a panel nobody can see is the bug the
   paste round just fixed.
3. **The row.** 404px, a 58px picture, and the **whole name** on its own two
   clamped lines, meta under it, actions on a line of their own. **The name
   never shares a row with a button** — the Profile-directory rule, which
   the 280px version broke exactly as that rule predicts: 30px of tile plus
   a state word plus Open left nothing, and it rendered `WINTER D…`. A wider
   panel alone would have postponed that, not fixed it.
4. **The panel INSETS the stage** (`.board-below.with-panel`), on Home only.
   Overlaying is right for a tray you open for a moment — it is what the
   tool rail deliberately does — but a permanent 344px curtain would also
   make **Fit fit the board to a width part of which nobody can see**:
   `_boardsFitView` measures the stage rect, so shrinking the stage is what
   makes Fit honest. Every pan/zoom/drag reads that rect live, so nothing
   else changes.

- **Search reaches CARD TEXT** now, through the same `_boardsMatchCount` the
  gallery search uses so the two cannot disagree about what "matched" means,
  and a row that matched on its cards rather than its name **says how many**
  — a row appearing for a word that is nowhere on it reads as a broken
  filter.
- **`_boardsRerenderGallery` learned about Home.** Every identity change is
  reachable from the panel now, and without that branch the menu appeared to
  do nothing there: the write landed and the tile kept its old picture until
  the next render. The dead-button shape, again.
- `window.boardsToggleBoardsPanel` was deleted rather than left beside
  `boardsTogglePanel`.
- **Double-click the NAME to rename in place**, double-click the **TILE**
  for the look sheet. **Both swallow their own single click as well as
  `pointerdown`** — without that, double-clicking an *unplaced* board would
  PLACE it on the way to renaming it, and the row's drag would start under
  the caret. Enter or blur saves; Escape restores the name captured
  **before** the field opened, so a cancel cannot write back something
  half-typed. **The gallery renames in place too since 28 Sept 2026**
  (`_boardsInlineRename`, which stops the tile's click while the title is
  being edited — see "Milanote: no browser dialogs" below).
- **The left rail and the card menu carry Picture and Board name** for a
  selected board card, routed to the same sheet and the same gallery
  router — the rail and the menus cannot offer different things.

**TWO lessons about verifying, both worth more than the feature.**

The layout fragment was checked by putting the name back on a shared flex
row in a 280px panel — and **the first attempt at that break did not apply**
(a multiline string mismatch) and reported a clean pass, which reads exactly
like "the fragment has no teeth". **Confirm the break actually landed before
believing either answer.**

Worse: making the name clickable turned it into a control the probe
hit-tests, which reported it as zero-size — and that is how it came out that
**the fragment had never measured a real board name at all.**
`_boardsPanelHydrate` walks `document.getElementById`, and **the harness's
DOM does not parse an `innerHTML` string into findable elements**, so
calling it there does nothing and every row was measured EMPTY. The fragment
had been claiming to prove "the whole name is visible" while measuring blank
boxes. **Any fragment whose module hydrates text with `textContent` must
fill it in the REAL browser**, the way the link-preview and far-zoom
fragments do — calling the hydrate from the harness proves nothing.

**And the CACHE_VERSION collision happened again, in its dangerous form.**
Ammar's PR #77 shipped `v108`; this work picked `v108` too. The merge was
clean and **`sw.js` was not in it at all** — both sides had written the
identical line, so git had nothing to resolve while the two builds are
entirely different bytes. `tests/check-cache-version.js` caught it. Bumped
past both to **`v109`**.

### Mood Boards — the zoom floor is 25% (Sept 2026) — REVERSES parity

Afnan, with a screenshot at 26%: *"zoom problem not fix yet, lock zoom out
at 25%."* This reverses the Milanote-parity round that took the floor
10% → 5%.

**Below 25% a card is a smudge.** The level-of-detail rules already strip
every piece of chrome under 35% precisely because none of it is legible
there, and past a point the picture goes too — a floor you cannot read past
is not a feature. Milanote can afford 5% on a 398-card board; ours are tens
of cards, where Fit brings the whole board on screen well above this.

- **`_boardsClampZoom` is THE one place the range is enforced** — all five
  zoom entry points and, new, the board **OPEN path**. Without that last
  one a board saved at 19% (every board Afnan has worked on) would come
  back below the floor and stay there, with nothing on screen to say why
  zooming out did nothing.
- **Fit is clamped too:** on a board too wide to fit at 25% you get 25% and
  a pan, not an unreadable whole-board view.
- The `far` LOD bucket is now the 25–35% band. Narrow, and still exactly
  where Afnan's screenshot sits.

**A LIVE BUG THE TEST FOR THIS WALKED INTO, and it is the more important
half.** Writing a test that opens a board *for real* surfaced that
`_boardsOpenCanvas` calls **`_boardsCardTrashStart(b.id)` — a function that
has never existed.** The real one is `_boardsTrashStart`; the Trash round
renamed the STATE (`_boardsTrash` was already the gallery's trashed boards,
so the card trash became `_boardsCardTrash`) and this call site followed the
state instead of the function.

It threw a `ReferenceError` on **every board open** since. Nothing looked
wrong, because the canvas renders on the line ABOVE it and
`_boardsOpenCanvas` is dispatched from `renderPage` with no `.catch` — so it
silently skipped the four things below it:

- **the card Trash never loaded its entries** (its `onSnapshot` is that call);
- the per-board **activity feed** never started;
- a board opened **cold from a deep link** never refreshed its breadcrumbs
  and sub-board titles once the list landed — and **Home never ran its
  sync**;
- a `#board=…&card=…` link **never focused its card**.

`node --check` cannot see this; the file parses perfectly. `smoke-browser`
cannot either, because it never opens a board. So
`tests/invariants.test.js` now checks that **every `_boards*` helper CALLED
in `js/boards.js` is also DEFINED there** (406 defined, 339 called).
Verified by putting the wrong name back: the invariant names it and the
board-open test throws on it.

**That scan deliberately does NOT strip comments first.** Stripping them is
what corrupts it — a `/*` inside a string or a regex literal eats the rest
of the file, and it silently hid ten real definitions when this was written.
Reading comments too only risks a name mentioned in prose and defined
nowhere, which is a rename to make in the comment.

### Mood Boards — paste always collects (Sept 2026) — REVERSES Stage 1

Afnan: *"make paste always collect into unsorted"*. `Ctrl+V` goes to the
Unsorted panel whether or not it is open, the way Milanote's does.

**The rule this reverses existed for a reason, and the reason is answered
rather than dropped.** An open tray was the visible statement that you were
collecting, so with it shut a paste that vanished into a panel nobody could
see would be indistinguishable from a paste that did nothing. So collecting
**opens the panel** (`_boardsCollectInto`) on its **Unsorted tab** — on Home
it may have been left on Boards, where the new item would not be on screen
at all, so the tab is switched too. Both are persisted: you were collecting,
and the next paste should land somewhere you are already looking.

**Placing directly is still one gesture away: right-click where you want it
→ Paste.** That is the one paste that carries a location, which is what makes
it the right home for the old behaviour.

**THE REORDERING IS THE LOAD-BEARING PART, and it fixed a live bug.** The
tray branch ran FIRST, above the copied-cards and copied-lines cases — so
**with the tray open, `Ctrl+V` of cards copied from a board made a NOTE
holding the raw tagged JSON**. That quietly broke the Stage 2 rule ("the
paste handler checks the prefix **before** its URL/plain-text cases") the day
the tray shipped, and making every paste collect would have made it happen to
everyone, every time. `_boardsPasteClipCards` runs first and returns true
**even when the payload is unreadable** — falling through would collect our
own JSON as somebody's note.

- **Two things still outrank the panel, both because they name a target:**
  an image with a single EMPTY image card selected fills that card, and an
  image still beats an editing caret (Stage 1 — pasting one into a
  `contenteditable` does nothing useful anyway).
- Text pasted while editing belongs to the card, and the guard is
  `_boardsIsEditableFocus()`, so it covers an `<input>` too — **a URL typed
  into the Boards panel's search box is not collected.**
- **`_boardsTrayPaste` is gone rather than left beside the new path.** Two
  paste implementations that disagree is the exact class of bug this
  produced; there is one now, split into `_boardsCollectInto` +
  `_boardsTrayAddText`.
- `tests/harness.js` gained **`requestAnimationFrame`**, deferred rather than
  inline: `_boardsRenderSoon` coalesces through it, and a synchronous
  callback would re-enter the render in the middle of the call being tested.

### Mood Boards — link previews (Sept 2026)

Afnan, with our board beside Milanote's: a URL pasted there lands as a
picture with a title and a description; ours landed as three empty form
fields. **This is the follow-up Phase 2 flagged and told us not to ship
casually**, and the reason is the whole design: the browser CANNOT read
another origin's HTML for `og:image`/`og:title` — that is precisely what
CORS forbids — so the fetch happens on a server, and **a server that
fetches a URL somebody typed is a Server-Side Request Forgery hole** until
every one of these is closed. `netlify/functions/link-preview.js` closes
them; read its header before touching it.

- **The hostname is RESOLVED and every address checked before the fetch** —
  loopback, `10/8`, `172.16/12`, `192.168/16`, CGNAT, multicast, v6
  unique-local and link-local, `::ffff:` mapped v4, and **`169.254.169.254`,
  the cloud metadata address, which is the one that actually matters**. Not
  a blocklist of hostnames: a DNS record you control evades that in one
  step.
- **REDIRECTS ARE FOLLOWED BY HAND AND EVERY HOP RE-VALIDATED.** This is the
  case a naive check misses entirely — a public URL that 302s to
  `http://169.254.169.254/` walks straight past a single up-front check.
  **Proven by reverting it**: the test then reports the private address was
  requested.
- http/https only, no credentials in the URL, no `localhost`/`*.local`; an
  8s timeout, a 512 KB cap read off the stream, a content-type check, and a
  verified Firebase ID token — any signed-in user of this app, so it is not
  an open fetch proxy for the internet.
- **The HTML is never returned.** Four length-capped strings: title,
  description, image URL, site name.
- **Residual risk, stated rather than hidden:** it resolves the name and
  then fetches by name, so a DNS rebind between the two is not prevented.
  Pinning to the resolved IP means a TLS servername override undici's
  `fetch` does not expose, and the prize for winning that race is one page
  read back through a response already stripped to four strings. **Do not
  widen what comes back without revisiting that.**

Client side (`js/boards.js`):

- **The picture is RE-UPLOADED TO CLOUDINARY, never linked hot** — the same
  call the stock-photo picker makes (M7), for the same three reasons: no
  permanent dependency on a stranger's host, no tainted export canvas the
  first time one sends no CORS header, and the sized derivatives every other
  board image gets. A picture that fails to mirror costs the picture, not
  the card.
- **Nothing is on the critical path.** The card appears at once with the
  bare URL; the preview arrives and re-renders. A site that refuses, times
  out or carries no `og:` tags leaves exactly the card we had before.
- **Title, description and site name are hydrated with `textContent`** — the
  most obviously third-party strings in this file. Same boundary as card
  text, comments and to-do items.
- **`_boardsApplyLinkMeta` is PURE and separate from the fetch**, so the two
  judgement calls are assertable without a network: a title somebody typed
  is **never** clobbered (the paste path seeds the HOST, so only a title
  still equal to that is ours to replace), and only a card still at its
  birth size is resized (`_boardsLinkCardUnsized`, the image/PDF guard).
- **`_fetching` / `_linkEdit` / `_linkNoPreview` / `_linkFetched` are all
  `_`-prefixed**, so a save firing mid-fetch cannot persist "Loading
  preview…" the way `_uploading` once persisted "Uploading…".
- **A preview card drags from its BODY**, like an image or file card. That
  narrows the header-only rule rather than overturning it: the rule is for
  bodies holding a caret, and the edit form keeps its own.
- **Typing does not fetch** — `Done` does, and only when the URL actually
  changed. A fetch per keystroke against a half-typed address would be a
  server request per character.
- **The Unsorted tray gets the same treatment**, which is what Afnan's
  Milanote screenshot actually shows: a collected link is its picture, not a
  grey LINK box. Dragging it out carries the preview rather than fetching it
  a second time.
- PNG/PDF export draws it, through the same preloader
  (`_boardsExportImageUrl`).

**Found on the way, both invisible:** `.board-world[data-lod="far"]
.board-link-desc` has **never existed** — the class is `.link-desc` — so
that level-of-detail rule had no effect and no symptom, which is exactly why
the far-zoom probe asserts the contract rather than trusting the rules. And
`.link-title`/`.link-desc`/`.link-url` are card-internal (multiplied by the
board zoom) but do **not** start with `.board-`, so the 13px card-text floor
never saw them and `.link-url` was still at 11px. The invariant covers them
now.

`tests/link-preview.test.js` (57 assertions) holds the function; the layout
fragment catches **a fixed image height pushing the title and URL out of the
card**, which is the real risk — the first thing I claimed it caught (a
crushed text block) is not a bug and did not fail it.

**The card anatomy, second round.** Afnan, with the first cut on screen: the
URL should be shown, the link should be orange so it reads as clickable and
clicking it should open the site, and there should be a small button to show
or hide the picture. Rows are **URL · TITLE · description** now, Milanote's
order.

- **The title IS the link** — an `<a target="_blank" rel="noopener
  noreferrer">` in a new **`--link-accent`** token (orange, inverting for
  dark exactly as `--dark` does). **The `rel` is not decoration:** without
  it the opened page can reach back through `window.opener`.
- **`_boardsSafeHref` — only `http`/`https` reaches the attribute**, and
  when it refuses the `<a>` is emitted with **no href at all**, which
  renders as plain text. `_boardsEsc` escapes quotes but would pass
  `javascript:alert(1)` straight through, and this string came off a
  clipboard.
- **The anchor stops `pointerdown` reaching the drag handler**, or the card
  would move instead of the link opening — the pointer-capture retargeting
  that has now cost the delete ✕, the file card, a table cell and this.
  **Fourth time.**
- **The URL row is the Profile-directory shape**: a fixed glyph, the
  flexing address (`min-width:0`, ellipsized) and a fixed toggle. Get the
  `min-width:0` wrong and the address crushes the button to nothing.
- **The show/hide toggle is stored ON THE CARD** (`linkPreviewOff`), not per
  viewer: a board is looked at by several people, and a card that is a
  picture for one of them and three lines of text for another is two
  different cards. It resizes only a card still at one of our two sizes.
- The layout fragment carries a card **at the smallest size a link card
  gets, WITH a picture**, so the toggle is measured on the card whose resize
  grip is nearest it. **Verified by moving the toggle into that corner** —
  it fails, naming `svg.board-resize-handle`.

**CONFIRMED WORKING ON THE LIVE SITE by Afnan, 18 Sept 2026** — a real
paste, a real page, a real preview. That matters more than usual here: ~~the
sandbox cannot reach any external site, so~~ *(SUPERSEDED 29 Sept 2026: many external hosts
answer from a session — "Sandbox limits" table; whether the link-preview function has since
been run against a real page from a session is not recorded here)* the server fetch, the `og:`
parsing and the Cloudinary mirror could only ever be exercised against a
scripted `fetch` from a session. **Do not re-open the fetch path on a
hunch** — if a preview comes back empty for one site, that is that site
(no `og:` tags, a bot block, a timeout), not this code. The card still
works and **Refresh preview** is on its right-click menu.

**Two defects in the probe itself, found here.** Its far-zoom fragment never
hydrated its link cards, so an empty `<a>` was a genuine 0×0 box reported as
an unreachable control — the fragment measuring itself. And
"something else is covering this control" named the coverer as
`[object SVGAnimatedString]`: `className` on an SVG is not a string, and what
sits on top is usually an **unclassed** `<svg>` inside a classed wrapper. It
reports the tag plus the nearest classed ancestor now. **And the documented
trap caught me writing that comment: a backtick in the PROBE closes the
template literal.**

### Mood Boards — attachments: preview and download (Sept 2026)

Afnan: Download opened a Chrome error page (`ERR_INVALID_RESPONSE`), Open
showed "Failed to load PDF document". Both were `window.open()` on a
Cloudinary URL — **navigating to an asset hands the whole outcome to the
browser**, so you get Chrome's error page with nothing to act on.

**Milanote's preview is not a custom renderer — it is the browser's own PDF
viewer in an iframe**, which is where its page thumbnails, page counter,
zoom, rotate, print and download come from. So `_boardsOpenPreview` fetches
the bytes once and hands the browser a **blob: URL**. Three things at once:
the same native viewer with no new dependency (pdf.js is one); a Download
that opens the real Save-as dialog under the **card's** name (an
`<a download>` pointing at a **cross-origin** URL is ignored by Chrome — a
`blob:` one is honoured); and a readable error, because a failed `fetch`
has a status.

**The cause was Cloudinary's account setting, and it is now CONFIRMED.**
PDF and ZIP delivery is off by default on a free Cloudinary account, so
`res.cloudinary.com/<cloud>/image/upload/…​.pdf` answered with an error body
instead of the file — hence Chrome's "Failed to load PDF document", and
`ERR_INVALID_RESPONSE` on the `fl_attachment` URL. Afnan turned it on
(Cloudinary console → the **gear** icon at the foot of the left rail →
**Settings → Security** → *Allow delivery of PDF and ZIP files*) and Open
and Download both work. **Do not re-diagnose this from the code** — nothing
in `js/boards.js` was ever wrong about the URL.

The tell, worth reusing: **the card's page-1 thumbnail rendered perfectly
the whole time.** That is Cloudinary rasterising the exact document it was
refusing to serve, which rules out a bad upload, a bad URL and a broken file
in one observation. ~~The sandbox cannot reach `cloudinary.com` at all — the
egress proxy answers `403` to `CONNECT` for the docs and support sites too,
not just `res.cloudinary.com` —~~ *(SUPERSEDED 29 Sept 2026: `cloudinary.com/documentation`
200, `support.cloudinary.com` 302 and `res.cloudinary.com` all answer from a session)* so this
was reasoned from screenshots and then confirmed by the human, which is still the only route
for the account SETTING itself (it needs the account's login).

On a 401/403 for a PDF the preview still names that setting, so if the
account is ever changed or a second environment is set up, the app says what
to check instead of showing a browser error page.

Double-clicking an image or file card previews it; a plain click on a file
card no longer navigates (ctrl/cmd-click still opens a tab). The right-click
menu's Download and Open route through the same two functions as the card's
own buttons, so the two cannot drift apart.

### Mood Boards — one download per card (Sept 2026)

Afnan: the Save-as dialog took a while, so he pressed Download again and the
file arrived twice.

**CONFIRMED WORKING ON THE LIVE SITE by Afnan, 18 Sept 2026** — *"imagien
download thing is solved"*. The guard, the cover and the progress text all
behave on real files. **Do not re-open `_boardsDownloadAsset` on a hunch.**
The still-OPEN question is the separate one below — whether
`fl_attachment:<name>` preserves a chosen filename — and that is untested
against Cloudinary, not broken.

**WHY IT WAITS is structural, not a bug.** An `<a download>` pointing at a
**cross-origin** URL is ignored by Chrome — it navigates instead — so the
only way to hand the browser a filename WE choose is to fetch the bytes and
make a **same-origin `blob:` URL** out of them. The dialog cannot appear
until the whole file has arrived. The card also shows a **sized derivative**
while the download takes the **original**, so nothing is warm in the cache
either. **Holding the bytes is what buys the name; the wait is the price.**

**There IS an instant path, and it is NOT shipped because it could not be
verified.** Let Cloudinary send the file with `Content-Disposition:
attachment` (`fl_attachment`, already in this file as the last-resort path)
and navigate to it: the browser streams it and asks immediately. The cost is
the filename — it becomes Cloudinary's `public_id` unless
**`fl_attachment:<name>`** works, and ~~the sandbox cannot reach
`cloudinary.com` to check~~ *(SUPERSEDED premise, 29 Sept 2026: `res.cloudinary.com` answers
from a session; this was not tried, so it is still untested)*. **Ask the human to open one such URL before
shipping it**; do not guess the syntax.

What shipped instead:

- **A GUARD.** One download per card at a time, keyed on the card **id**, so
  the same file reached from the card button, the rail and the right-click
  menu is still one download. The second press is refused **out loud** with
  a toast — silence is what caused the report. Released in a `finally` on
  every path; a card left permanently "downloading" would be worse than the
  bug.
- **A COVER** on the card (`.board-card-busy`), built with `createElement`
  when a download starts: a translucent wash, an animated sweep, suppressed
  under `prefers-reduced-motion`.
- **REAL PROGRESS where the response allows it.** `_boardsFetchAsset` reads
  through the **stream** when a caller is listening AND there is a
  `Content-Length` to measure against. No length or no readable body →
  straight back to `blob()` and the sweep carries it: **a number that cannot
  move reads as a hang.**
- **IT SWALLOWS NOTHING** (`pointer-events:none`). The guard is the
  enforcement; the cover is the explanation. A cover that ate the click
  would make the second press do nothing at all — the exact silence being
  fixed — and it leaves the card selectable and draggable meanwhile. The
  layout probe hit-tests that: making it `pointer-events:auto` fails naming
  the delete ✕ and the file card's own buttons.
- **Known limit, written down:** the overlay and its text node are held by
  card id rather than re-queried per chunk, so a **structural render**
  rebuilds the canvas and the held node goes with it — the cover disappears
  while the download carries on. The download still completes and the guard
  still holds.
- `tests/harness.js` gained **`click()`** on its element stub: a synthetic
  `<a>` is how a blob download is triggered, so without it this path could
  not be exercised at all.

### Mood Boards — a PDF card is sized to its page (Sept 2026)

Reported with a screenshot: an attached production brief landed as the
200×110 file default, and the name row plus Open/Download took ~90px of it,
so the page-1 thumbnail was a **198×30 strip** (measured in Chrome with the
real `css/main.css`). Every PDF had to be dragged open by hand.

- **A PDF card is 240 wide and as tall as its page** (`_boardsFitPdfCard`,
  `_boardsPdfCardH`). The ratio comes from Cloudinary's upload response
  (`width`/`height`), with **A4 portrait** when it has none. The chrome
  constant (`_BOARDS_FILE_CHROME_H` = 92) was **measured, not estimated**:
  the first guess of 96 left the thumbnail 4px taller than the page.
- **Only an unsized card is fitted** (`_boardsFileCardUnsized`): the file
  default, or the A4 placeholder below. A card resized while its upload ran,
  or resized before a Replace, keeps its size. The size at upload start is
  captured before the `await` and compared after it.
- **`_boardsAddFiles` gives a PDF its A4 size before uploading**, so the
  "Uploading…" card doesn't jump, and the drop grid now steps by the
  **largest** card in the drop — with per-card steps a PDF beside a small
  card overlapped the next row.
- **A PDF stored as a RAW resource goes back to the compact card.**
  Cloudinary cannot rasterise raw files, and a page-sized card around a
  thumbnail that will never load is worse than the default. A failed upload
  shrinks the placeholder back the same way.
- Dragging a PDF out of Unsorted gives it A4 size (a tray item stores no page size).
- **Existing cards are not touched.** Resizing them on open would write to
  every board that has one; drag the corner instead.

### Mood Boards — the QA retest (Sept 2026)

Afnan retested the round above on the live site. Three fixes held (Line
mode default, heading edit, the file card opening a tab); three findings
came back, and all three were real. Each was invisible to every existing
suite, which is why a human found them and CI did not.

- **"Missing board" was unfixable, not just broken.** The c15cd05 fix stops
  the rail minting a `type:'board'` card with no `boardId`; it does nothing
  for the orphans already sitting on real boards, which render the fallback
  title *and* a dead "Missing board" line with no Open button. A card that
  is a LINK to something must either link to it or **offer to create it** —
  `boardsRepairBoardCard` adopts the orphan (same two writes as
  `boardsAddChildBoard`, flushed not debounced). A `boardId` this viewer
  genuinely cannot read now says why instead of offering an Open button that
  no-ops, and `boardsGoto` refuses an unloaded board out loud.
- **The caption "never saved" because you could never type in it.** It is
  `contenteditable="false"` like every card body, and only a double-click
  switched it on — but a caption is not a drag surface (it sits OUTSIDE the
  body div, has no drag handler) and its placeholder reads "Add a
  caption…", which promises a field. **One click opens it now.** The
  double-click rule exists for bodies that a drag would fight; don't apply
  it to things that just look like inputs.
- **Labels and reactions were eating the card body, not overlapping it.**
  They are flex rows in the same column as the body. On the default 104px
  sub-board card, one label plus one reaction left ~50px with
  `justify-content:center` — and content taller than a *centred* flex box
  spills out of **both** ends, so `overflow:hidden` erased the top one and
  the title was painted nowhere. The fix grows the **card**
  (`_boardsMinCardH`), used by the render AND the resize clamp, so cards
  written small before this display correctly with no migration and no
  write; adding a label/reaction/caption raises the stored `c.h` so it
  catches up. Overlaying the rows would have been the same bug with extra
  steps.
- Resize grip 24px → 30px (34px on phones). A duplicated
  `.board-resize-handle svg` rule was silently overriding the 13px glyph
  size the rule three lines above it asked for.

**`tests/smoke-layout.js` grew the check that would have caught the third
one**: text laid out entirely outside its nearest clipping ancestor. The
zero-size checks miss this completely — the element has a perfectly good
rect, it just isn't one anybody can see. It requires **no intersection at
all**, so a long note whose last lines are cut off is not a finding.
Verified both ways: with the height fix reverted it fails and names
`board-subboard-title`.

### Mood Boards — Milanote parity (Sept 2026)

From the teardown a browser-capable session ran against the real Milanote.
Shipped: zoom floor **10% → 5%** (Milanote's own — **reversed to 25% in
Sept 2026**, see "the zoom floor" below); **Fit and 100% are one
context-aware button** (the fitted state is derived in
`_boardsApplyTransform` rather than cleared at each zoom/pan entry point, so
a new entry point inherits it); a **file count on gallery tiles** ("398
cards · 14 files"); **explicit Open and Download buttons on file cards**
(both carrying the `onpointerdown` guard — a control inside a drag surface
whose pointerdown reaches the handle has its click retargeted away, the
delete-✕ bug; and the `<a>` can no longer wrap them, which is invalid and
would win the click anyway).

**The whole-board `cards` array is staying, and this was measured rather
than argued.** An engineering spec written from the teardown recommended
per-card records as "the single most important choice", and the strongest
case for it was Firestore's 1 MiB document cap against the 398-card board
Afnan actually has in Milanote. Measured with representative cards built
from `_boardsNewCard`'s real shape (3 image : 1 text : 1 file : 1 frame,
real Cloudinary URLs, labels, reactions, rich text): **~364 bytes a card, so
398 cards is ~0.15 MiB — 15% of the limit**, and the ceiling is somewhere
near 2,600 cards. The cap is not the constraint it was assumed to be. What
per-card records would actually buy is smaller writes (a 150 KB document
rewritten on each autosave), and that is a bandwidth question, not a
correctness one. Re-measure before reopening this; don't re-derive it from
the same assumption.

**Every gap on this list has since shipped** — Column as a true container,
Home-as-a-board, Table, linear document export and Presentation each have
their own section above. What is deliberately still missing versus
Milanote: board **backgrounds**, and a typed/schema'd table (see the Table
note for why the untyped one came first).

### Mood Boards — drag to select (Sept 2026)

Afnan asked for Milanote's gesture: **dragging empty canvas draws a
selection box.** This REVERSES the Stage 2 decision above, so the thing
that had to be got right is the reason Stage 2 chose the other way — this
canvas has no scrollbars, so if dragging stops panning, someone who never
finds the alternative is stranded in one corner of a board.

**There are four ways to pan, and the first two need nothing discovered:**

1. **The wheel / two-finger trackpad scroll** — shipped a few commits
   earlier for an unrelated bug, which is what made this reversal safe to
   make at all. No modifier, no mode, works immediately.
2. **Dragging on a TOUCH screen still pans.** A phone has no Shift key and
   rubber-banding with a finger is miserable; Milanote's own phone view
   pans on drag too. The branch keys off `e.pointerType==='touch'`.
3. **Space + drag**, the convention in every design tool. Held at the
   document level, ignored while `_boardsIsEditableFocus()` (space is a
   space), and **cleared on `window.blur`** — alt-tabbing away mid-hold
   would otherwise leave the board stuck in pan mode with nothing on
   screen to say why.
4. **The ✋ Hand toggle** in the toolbar, and **middle-button drag**
   (which `preventDefault`s to stop Chrome's autoscroll).

**Shift+drag still marquees**, so nobody's muscle memory breaks. The
stage's resting cursor is `crosshair` and becomes `grab` whenever a pan
route is armed, so the current gesture is always visible.

Also added, from the selection menu and rail in Afnan's screenshots:

- **Connect with Lines** — connects the selection in sequence. Selection
  order is insertion order (it is a `Set`), i.e. the order you clicked, the
  only non-arbitrary order available. It **skips a pair that is already
  connected in either direction**, so running it twice on a group does not
  silently double every line.
- **Align** (6 ways) and **Distribute** (h/v). Distribute evens the **gaps,
  not the positions** — spacing by left edge looks wrong the moment two
  cards differ in width, which on a real board is always. Both skip locked
  cards, align needs 2+, distribute needs 3+ and the menu hides it below
  that. They route through `_boardsCtxRun`, so the rail and the right-click
  menu get them together and cannot drift apart.

Already present and unchanged, since Afnan asked about them: dragging a
card that is part of a selection moves the whole group
(`boardsCardDragStart`), Delete/Backspace deletes the selection, and the
right-click menu already carried Cut / Copy / Duplicate / Delete / Lock /
Bring to front / Send to back — the same set Milanote shows.

### Mood Boards — the wheel and the native drag (Sept 2026)

Two bugs Afnan reported from his PC, both verified from the code before a
line was changed.

- **Ctrl+wheel zoomed the BROWSER, not the board.** There was no `wheel`
  handler in `js/boards.js` at all — grep it and you find only a CSS class
  name — so the event fell straight through to Chrome's page zoom and
  scaled the top bar, the rail, the minimap and the Report Bug button along
  with the canvas, while the board's own readout sat unchanged at 40%.
  Now: a **non-passive** `wheel` listener on `.board-stage` (passive and
  `preventDefault()` is ignored, so the page zooms anyway — that call IS
  the fix). Ctrl/Cmd+wheel zooms about the **cursor** via
  `_boardsZoomAtPoint`, exponentially so a step feels the same at 19% as at
  200%, clamped per event so a coarse mouse wheel can't jump three steps.
  A trackpad pinch reaches Chrome as a wheel with `ctrlKey` set, so it is
  the same branch. Plain wheel **pans** (shift swaps the axis) — a canvas
  with no scrollbars should. A second listener on `.board-canvas-wrap`
  catches Ctrl+wheel over the top bar and rail, skipping anything inside
  the stage or the zoom would apply twice.
- **Dragging a card raised the file-drop overlay instead of moving it.**
  Card images carried no `draggable="false"`, so grabbing one started a
  **native HTML5 image drag** — which both cancels the pointer stream our
  card drag runs on and, because **Chrome advertises a dragged `<img>` to
  the drop target as carrying `Files`**, raised "Drop files to add them to
  this board". Afnan's words were "it's mixing 2 logics", which is exactly
  right. Fixed at three levels: `draggable="false"` on every card image and
  on the file card's `<a>` (an `<a href>` is natively draggable too);
  `-webkit-user-drag:none` in `css/main.css` for anything that grows an
  image later; and `_boardsInternalDrag`, set on a `dragstart` inside the
  stage and cleared on `dragend`/`drop`, which makes `_boardsDragHasFiles`
  refuse an internal drag whatever `dataTransfer.types` claims.
- **Image, file and sub-board cards now drag from their BODY as well as
  their header.** This narrows the header-only rule recorded under Phase 2
  rather than overturning it: that rule exists because a text or to-do card
  body holds a caret a drag would fight. These three hold nothing editable,
  so there is no ambiguity — and "grab the picture" is the first thing
  anyone tries. Text, to-do and link cards are unchanged, and a locked card
  drags from nowhere.
- `tests/harness.js` now **records element listeners** and exposes
  `fire(el,type,event)` / `listenerOpts(el,type)`. Before this, a handler
  attached to an element could only be tested by grepping the source, which
  proves nothing about what it does; the wheel tests fire the real handler
  and assert the zoom, the pan, the cursor anchoring, the clamps and
  `preventDefault`.

- **A zoom percentage surfaces over the canvas** while zooming and fades
  (`_boardsShowZoomPill`), the way Milanote's does — the topbar readout is
  unreadable mid-pinch with a hand over the board. It rides
  `_boardsApplyTransform`, which also runs on every pan, so it only appears
  when the zoom actually changed.

### Rich text in note cards (Sept 2026)

Notes can be bold, italic, underlined, struck, bulleted and coloured, from
a formatting bar (`_boardsWireFmtBar`) that appears whenever a note body has
focus — docked above the keyboard on a phone, floating on desktop.

**This walks straight into the stored-XSS boundary every other user string
in `js/boards.js` respects, so the rule is explicit: STORED MARKUP IS NEVER
HANDED TO THE LIVE DOCUMENT.** `_boardsSanitizeRich` parses it with
`DOMParser` into an inert document (no scripts run, no resources load
there), rebuilds it node by node against a fixed allow-list
(`_BOARDS_RICH_TAGS`), and only that rebuilt output is serialised back.
Sanitising happens on **both the write and the read**, so a card written by
an older build, another client, or by hand in the Firestore console is
cleaned before it is ever shown. The only styling that survives is a
literal colour — an allow-list of one is easy to audit.

`c.text` stays the plain-text mirror: search, the PDF index and the PNG
export are unchanged, and a card with no `c.rich` hydrates from it with
`textContent` exactly as before.

Formatting runs through `document.execCommand`. It is deprecated and is
still the only API every browser implements for this; hand-rolling Range
surgery for six commands is far more code and far more ways to corrupt a
selection. What its markup is *allowed* to be is enforced by the sanitiser,
not by trusting the command. **`styleWithCSS` is set per command** — on for
colour (so it comes back as a `<span style="color:…">` the sanitiser keeps),
off for bold (so it comes back as `<b>`). The other way round, bold would
become a style the sanitiser strips.

### Labels, reactions and the phone action bar (Sept 2026)

Both were on the "deliberately missing vs Milanote" list until Afnan's phone
screenshots showed them as first-class actions on a selected card.

- **Labels** (`c.labels = [{t,c}]`) live on the card, and the board's label
  **library is DERIVED** from whatever the cards already carry
  (`_boardsLabelLibrary`) rather than stored anywhere — same discipline as
  frame membership and nesting. A stored library is a second thing to keep
  in step on every rename, delete, undo and paste, with orphan states when
  any of that fails. Label text goes into `_boardsCardText`, so gallery
  search, the Find bar and the PDF index get it free.
- **Reactions** (`c.reactions = {'👍':[uid,…]}`) store **uids, not counts** —
  the same person cannot stack one, and "did I react?" needs no second
  field. The picker is a curated set with keyword search, not a full emoji
  picker: a searchable index of every emoji needs a name dataset this repo
  has no business shipping.
- **One bottom sheet** (`_boardsOpenSheet`, created in `document.body`)
  hosts Labels, Reactions, More, the phone colour picker, the icon picker
  and new-board setup. A menu anchored to a pointer makes no sense on a
  touch screen, so **the long-press context menu docks as a sheet** at phone
  width too.
- **The phone rail is six targets** — Color · Labels · Reactions · Comment ·
  More · Done — and **More renders the SAME item list the right-click menu
  builds**, through the same `_boardsCtxRun` router. That is the rule the
  rail and the old selection bar broke before they were merged.
- Milanote's **"Group into Column"** is the name on the `stack` action.
  **It builds a real container now** — see "Column is a real container";
  this note used to say there was deliberately no stored column.

**Bug found by a harness, not by testing:** both new uses of the signed-in
user wrote `window.session`. **`session` is a top-level `let` in
`js/shared.js` — a lexical global reachable by bare name across these
classic scripts, never a property of `window`.** It would have read empty
in the browser and no reaction would ever have been recorded. Use the bare
name (or `typeof session!=='undefined'&&session`), as the rest of the file
does.

### Board colour and icon (Sept 2026)

A Milanote gallery is read by colour and shape, not by reading titles. Two
optional fields on the board document do it: **`b.color`** (a validated
`#RRGGBB`) and **`b.icon`** (one emoji), rendered as a tile beside the title
(`_boardsTileHTML`) and a coloured top edge on the gallery card. No
migration — a board with neither shows a neutral tile carrying its first
letter.

- **A stored colour is never trusted.** `_boardsValidHex` only lets
  `#RRGGBB` through, so nothing else can reach a `style` attribute;
  `_boardsInkOn` picks black or white by Rec. 601 luma so a custom colour
  can't produce an unreadable tile.
- **The custom picker is hue/saturation/value sliders**, each previewing
  what it would do at the other two's current settings — plain
  `<input type=range>` with CSS gradients, no canvas and no library.
  Deliberately **not** `<input type="color">`, which hands off to a
  different OS dialog on every platform.
- **Creating a board offers name, colour and icon first**
  (`boardsOpenSetup`), then Open. A board created straight into the canvas
  stays "Untitled board" forever — that is how a gallery of them happens.
  It is a sheet, not a required step, and it falls through to the old
  behaviour if the reload that makes the new board addressable fails.

### Right-click menu (Sept 2026)

Built from Milanote screenshots Afnan sent of the real Winter Drop 2027
board. Three rules it holds to:

- **Inside a text card, to-do item or any input, the browser's own menu
  wins.** Spellcheck, copy and paste belong to the browser while you are
  editing text — same reasoning as `_boardsOnKeydown` leaving Ctrl+Z alone
  in a field.
- **New cards land where you right-clicked**, through a one-shot
  `_boardsNextPlacement` that `_boardsPlacementPoint()` consumes. Every
  existing add path (menu, file picker, paste) inherits it without a
  signature change.
- **Right-clicking a card already in a multi-selection keeps the group**;
  right-clicking an unselected one selects just it. Same rule as dragging.

The menu is **per card type** (`_boardsCardCtxItems`): image → Replace /
Download / Open original; file → Replace / Download / Open / Copy link;
link → Open / Copy URL; frame → Rename / **Select contents** (reuses
`_boardsCardsInFrame`); to-do → Tick all / Untick all; text → Copy text;
sub-board → Open / Copy link. Shared blocks carry the real shortcuts
(Ctrl+X/C/D, Del) so the menu teaches them.

- **Cut/Copy fire `document.execCommand`** rather than duplicating logic —
  that raises the real clipboard events `_boardsOnCopy` already handles, so
  the system clipboard stays the single source of truth (Stage 2's rule).
- **Download uses Cloudinary's `fl_attachment`** flag, injected into the
  delivery URL; a non-Cloudinary URL opens as-is. Best-effort, and
  **unverified from the sandbox** ~~which cannot reach res.cloudinary.com~~ *(SUPERSEDED 29 Sept
  2026: it answers from a session; the flag's behaviour on a real asset was not tried)*.
- **Connector lines used to be deleted by a plain left click**, with no
  confirmation and no other interaction. They now carry `data-conn="<i>"`,
  are inert on click, and are deleted from their own right-click menu.
- Cards created from here on carry `by`/`at` (who added it, when), shown at
  the foot of the menu. Older cards don't have it and the line is omitted
  rather than faked; `_boardsCloneCards` resets it, since a duplicate is a
  new card, not a copy of someone else's authorship.

**Still missing vs Milanote** (deliberate, not overlooked): Column and
Table elements, board backgrounds, a standalone heading/banner card,
labels, reactions, and the contextual left rail that changes with the
selected element type. Our equivalent of that rail today is the floating
selection bar; see the note in Stage 2.

### The rail, headings and captions (Sept 2026)

Built from Afnan's Milanote screenshots, where a left rail holds the
add-tools and turns into per-element actions (Color / Labels / Comment /
Preview / Rename / Caption) the moment something is selected.

- **One rail, two modes** (`_boardsRenderRail`) — add-tools when nothing is
  selected, per-type actions when something is. It **replaced both** the
  floating selection bar and the bottom "+ card" strip: two surfaces for
  the same actions had started to duplicate each other.
- **The rail and the right-click menu dispatch through the SAME action
  router** (`_boardsCtxRun`). Adding an action in one place gives it to
  both, and they cannot drift apart — which is exactly how the old
  selection bar and add strip ended up inconsistent.
- The rail's host survives `innerHTML` swaps, so its listeners are wired
  once behind a `__wired` flag. Its `pointerdown` is stopped from reaching
  the stage — otherwise clicking the rail would start a pan and clear the
  very selection you are acting on.
- Icons are **local to `js/boards.js`** (`_BOARDS_ICONS`/`_boardsIcon`),
  not added to `_icon()` in `js/shared.js` — that file is cross-track and
  none of these are wanted elsewhere.
- On a phone the rail docks to the bottom and scrolls sideways.

**Heading cards** (`type:'heading'`) are the section banners Afnan's real
board is organised by — dark full-bleed bar, centred bold text, tintable
with the colour swatches. Its drag strip fades in on hover only, so it
reads as a banner rather than another card. Text is hydrated with
`textContent` like every other user string.

**Card names** (`c.name`) live in the card's header, where the type label
used to be dead text. Click it and type; clearing it `delete`s the field so
the CSS placeholder shows the type again (IMAGE / FILE / NOTE) rather than
leaving a blank strip. The label stops `pointerdown` from reaching the
header, or renaming would start a drag. A named **file** card shows its
name instead of the raw upload filename, and the name is searchable, drawn
into exports, and reachable from the right-click menu, the rail and **F2**.
Frames and headings keep their own in-place titles — `rename` routes by
card type.

**Captions** (`c.caption`) sit under an image or file card, separate from
the file's own name. The field only exists once `caption != null`, so an
untouched card stays clean; the rail's Caption button creates and focuses
it. Captions are included in `_boardsCardText`, so search finds them, and
drawn into the PNG/PDF export.

Also fixed here: `_boardsPaintSelection` only repainted `.board-card-el`,
so marquee-selecting a **frame** left it unhighlighted until the next full
render.

### Right-click on the gallery too (Sept 2026)

The canvas had a context menu but the boards list did not, so the one page
where you actually *manage* boards still gave you Chrome's menu.
**Rename lives here in particular** — before this it was reachable only by
opening a board and clicking its title, which is how a gallery full of
"Untitled board" happens.

- Board card → Open · Rename… · Copy link · Duplicate · Save as template ·
  Make Team/Private · Move to Trash, plus a meta line (visibility · card
  count · owner). Trash row → Restore · Delete forever. Empty space → New
  team board · New private board · Refresh list.
- **Separate router** (`_boardsGalleryCtxRun`) because these act on a board
  BY ID, not on the open canvas — but the same menu renderer
  (`_boardsOpenCtx`), so both menus look and behave identically. The router
  is chosen by the `g:` prefix on the action.
- Permissions follow `_boardsCanEdit` (so anyone can rename a TEAM board,
  per Stage 6) while **Move to Trash stays owner-only**, matching
  `firestore.rules`.
- Rename is **in place** (28 Sept 2026): the tile's title becomes the field
  and the tile's own click is stopped while it is edited. It used to be a
  `prompt()`; see "Milanote: no browser dialogs" below.

### Milanote: no browser dialogs, renames in place (28 Sept 2026)

Change order 1 of the Board session-3 run. **"Creative Hub" is called
Milanote on every screen** — sidebar, phone More sheet, the hub's heading,
"← Back to Milanote", the Home board's back button, the page name the bug
tracker records (`'creative-hub':'Milanote'` in `js/shared.js`), the HRM
dashboard button and the Convert-to-Document text. **Nothing else was
renamed**: files, functions (`_canSeeCreativeHub`, `renderCreativeHub`),
page ids (`creative-hub`) and collections keep their names, and comments
still say Creative Hub where they describe history.

- **No `prompt()`, `confirm()` or `alert()` anywhere in `js/boards.js`
  or `js/notes.js`.** `_boardsConfirm(msg,{ok,no,danger})` and
  `_boardsAsk(msg,value,{field:'text'|'date'})` are the module's own
  dialog (`_boardsDialog`): a Promise, its own ids (`#board-confirm`, not
  `#board-sheet` — a confirm raised from inside a sheet must not close
  it), every string set with `textContent`, Enter = yes, Escape and the
  backdrop = no, and no key reaches the board while it is open. The OK
  button says what it does ("Move to Trash", "Delete forever"). Centred
  on desktop, docked to the bottom on a phone. **Every caller now awaits
  it, so those functions are async** — a test that calls one must await it
  in its own app (the `_pending` hazard in `tests/boards.test.js`).
  `js/notes.js` uses it through a `typeof` guard and deletes nothing
  without it.
- **`_boardsInlineRename(el,{value,commit,cancel})`** is the one in-place
  rename: Enter or leaving the field commits, Escape puts the old text
  back, **an empty field reverts** (never saves a blank), text read and
  written with `textContent` (`.value` for an input), and while it is
  edited a press, click or double-click on it goes no further — these
  titles sit on things that drag or open on a click. Used by the open
  board's title (`boardsTitleFocus` — it no longer saves per keystroke),
  a card's name (F2, through `boardsBeginEdit`; **clearing a name now
  reverts it** rather than removing it — the order said "empty reverts"),
  and "Rename the board…" (`g:rename`: the gallery tile's title, or the
  sub-board card's title on the open canvas, via `_boardsRenameTarget`).
  The label rename, a line's label and a to-do's "Pick a date…" use
  `_boardsAsk` (the date one with a real date field).
- Found by the e2e harness's first stub run and fixed with it: the phone
  board's back button read "← A…" (it is the arrow alone on a phone now,
  its label in `aria-label`), and the rail's "Board name" read "Board n…"
  (it is "Title").
- **Every other native dialog in the app is listed in BOARD-LOG.md as
  P2** (125 lines, file and line), not changed here.

### Making it feel instant (Sept 2026 — measured, not guessed)

Afnan asked for saving to be fully background with no indicator, and for
the app to use the machine it is installed on. A live console probe (run by
Claude in Chrome on a real board) produced the numbers these changes rest
on: **a 1024×1536 image rendering into a 279×458 box — 3.7× per axis, ~13×
the pixels — across 11 Cloudinary requests per load**, and **a steady 60 FPS
while dragging**.

- **Sized derivatives** (`_boardsDisplayUrl`): cards asked for the ORIGINAL
  upload. They now request `f_auto,q_auto,w_{400|800|1200}`, bucketed by
  card width so a handful of URLs are reused and actually hit a cache. The
  **stored** `imageUrl` is never rewritten — the transform is derived at
  render, so existing cards get it with no migration.
- **`crossorigin="anonymous"` on card images.** The probe also reported
  `crossOrigin: null`, which matters more than it looks: the exporter loads
  the same URLs *with* CORS, and a non-CORS cache entry can be handed back
  to that request — the classic "displays fine, taints the canvas" trap.
  Both now share one CORS-enabled entry. If the host turns out not to send
  the header the image would fail outright, so `boardsImgFallback` retries
  once without the attribute: the picture still shows and only the export
  degrades, exactly as it did before.
- **`sw.js` caches `res.cloudinary.com`.** `BYPASS_HOSTS` listed
  `cloudinary.com`, which covered delivery too, so every photo was
  re-fetched on every load. Delivery URLs are immutable, so they are now
  cache-first in a **non-version-scoped** `groovy-ops-images` cache (capped
  at 300 entries) — version-scoping it would re-download every board photo
  on every deploy. `api.cloudinary.com` (uploads) stays bypassed, which is
  what the original rule was really protecting.
- **The save indicator is gone.** No "Unsaved changes…", no "Saving…", no
  "Saved". A progress indicator on an autosave promises the user something
  to wait for, and there isn't one. `_boardsSetSaveStatus` now renders only
  exceptions — `failed`, or `offline` (also driven by the `online`/`offline`
  events, not just by a write).
- **The merge transaction is now presence-aware.** `runTransaction` cannot
  use the local cache: it needs a live round trip and fails offline. That
  is the right price when someone else is on the board and pure cost when
  nobody is — and presence already tells us which. Alone → plain
  `updateDoc`, applied to IndexedDB instantly, synced behind you, works with
  no signal. A peer present → the Stage 6 merge, unchanged.
- **Every write in `js/boards.js` goes through `_qUpdate`/`_qSet`/`_qAdd`/
  `_qDel`**, thin wrappers holding the shared write-buffer's opt-out. This
  **reverses the earlier note** under the Notes module that one-off board
  actions should keep the blocking overlay: Afnan asked for the module to be
  silent, and a presence heartbeat every 25s made the old carve-out untenable
  anyway. The counter is re-entrant, so nesting inside `_boardsSaveNow`'s own
  opt-out is harmless.
- **`navigator.storage.persist()`** is now requested once at load. Nothing
  asked for it before, and Firestore's offline queue lives in the IndexedDB
  the browser was free to evict.

**Deliberately NOT done:** switching drag from `left/top` to `transform`.
It was on the list until the probe measured a steady 60 FPS while dragging.
Worth revisiting only if a 12-card multi-drag on a 46-card board stutters —
measure first.

### Loading must never hang (Sept 2026 — found in QA)

`js/shared.js`'s `renderPage` dispatches these pages as
`loadXData().then(render)` **with no `.catch`** (the `bug-tracker` line is
the one exception). So any rejected query left the page on its loading
skeleton forever, with no error anywhere on screen. Reported from a real
session: the Mood Boards gallery stuck on grey skeleton bars while the
console showed `Missing or insufficient permissions`.

What made it reachable was Stage 6's third query. Firestore **rejects a
query it cannot prove safe against the live rules**, and
`where('sharedWith','array-contains',…)` is unprovable under any ruleset
published before Stage 6 — so with an out-of-date Console the whole
`Promise.all` rejected and took the other two queries down with it.

Both loaders are now written so they **cannot reject**:

- `loadBoardsData()` / `loadNotesData()` settle each query independently
  (`Promise.allSettled`). Whatever succeeded is shown; whatever failed is
  named. All failed → `_boardsLoadError`/`_notesLoadError` renders an
  honest error card with a **Retry** button and says to republish
  `firestore.rules`. Some failed → a warning strip, and the rest of the
  module keeps working.
- The general rule for this codebase: **a loader called from `renderPage`
  must handle its own failure**, because the dispatch line will not.
- **`loadData()` (`js/pos.js`) was converted last, in Sept 2026**, after
  Afnan's dashboard showed "Data load error: Missing or insufficient
  permissions" with every counter at 0. It is the app's oldest and
  most-called loader and it still had the original shape: four of its seven
  queries un-caught inside a `Promise.all`, so ONE refused read threw away
  all seven results. That is why the whole dashboard read zero — POs, gate
  passes, returns and the entire stage overview — when in all likelihood a
  single collection was refused.
  It also made the report unactionable: **"Missing or insufficient
  permissions" is the same string whichever read was denied**, so neither
  the toast nor a screenshot said which one. Every query settles
  independently now, whatever succeeded is applied and rendered, and the
  failing collections are **named** in the toast and logged with their code.
  The three already-`.catch()`-ed queries stay optional and silent. The
  permission retry still forces one token refresh but re-runs **only** the
  queries that failed. `tests/pos.test.js` covers all four behaviours.
  **If a permission error is reported again, the toast now names the
  collection — ask for that text first.**

Same QA round found an unrelated live bug in `js/fabric.js`:
`loadDrawstrings()` set `_dsLoaded=true` only on success, while both
callers (`renderDrawstrings`, `fabTrimAlertsCard`) re-render when the load
settles and the renderer starts another load whenever `!_dsLoaded`. Any
failed read became a **load→render→load loop firing about once a second**
for as long as the page stayed open. Now a failure is recorded in
`_dsLoadErr` (shown once, with Retry) and `_dsLoading` keeps two loads
from overlapping. Note this hit `_gvProgStart/Stop` (the top progress bar),
**not** the blocking "Saving…" overlay — it is not the stuck-overlay
suspect recorded under the Monitor section.

### The Store's REST reads — a failure looked exactly like an empty store (Sept 2026)

Afnan reported the **Stock Log had vanished**: "Log · 0 movements · No
records found." on a collection with thousands of rows, and a missing
category on Inventory in the same session. No error, no toast, nothing to
report — which is the tell.

**`js/store.js` is the ONE module that talks to Firestore over the REST API**
(`_FS_BASE` + a bearer ID token) instead of the window-bridged SDK every
other file uses, so none of the SDK-shaped protections applied to it. Its
read helpers never checked `r.ok`:

- `fsList` returned `(d.documents||[]).map(…)`. A 401/403/429/500 body has
  no `documents` key, so **every failure became `[]`**.
- `fsQueryOrdered`/`fsQueryWhere` returned `Array.isArray(docs)?docs:[]`.
  **`runQuery` answers a failure with a bare `{error:{…}}` object** — and
  can also return `[{error:{…}}]` — so both shapes fell through to `[]`,
  even on HTTP 200.
- `fsDelete` ignored the response entirely, so a **refused delete reported
  success** and the caller dropped the row from the local array anyway.

Every read now goes through `_fsJson`/`_fsThrow`, which throw an error
carrying the collection, the HTTP status and Firestore's own `status` code.
**Reverting the `r.ok` check reproduces the exact reported screen** — a 403
renders `0 movements` and `No records found.` — which is how this was
confirmed rather than guessed; `tests/store.test.js` holds it.

Three more things came out of the same read path:

- **`fsList` ignored `nextPageToken`.** A collection larger than one
  response page was silently truncated, and Firestore may return fewer than
  `pageSize` docs *with* a token. It pages now. This is the most likely
  explanation for a whole category of items being absent from Inventory
  while `allItems.length` still matched the chip counts — an item that never
  arrived is not an orphan, so the "Uncategorised" fallback can't reveal it.
- **`fsQueryOrdered` asked for `limit:3000` in one response.** It is
  cursor-paged now, ordered `<field> DESC, __name__ DESC`. Firestore already
  appends `__name__` implicitly in the same direction, so **this needs no
  composite index** — naming it makes the cursor exact, where a cursor on the
  value alone would skip or repeat rows sharing a `ts`.
- **A failed read could have wiped the stock.** `loadStoreData` seeds
  `INITIAL_ITEMS` when `allItems` comes back empty, and
  `reconstructStockPreview` rebuilds every balance from `_fsListAll`. Both
  were one silent `[]` away from writing 112 zeroed items over the live
  balances on the strength of a 403. The seed is now gated on the read having
  actually *succeeded*, and the rebuild refuses a zero-row read out loud.

**`loadStoreData` was the last `Promise.all` loader in the app** — eight
reads, four of them un-caught, so one refusal threw away all eight and the
whole store read as empty behind a toast that named nothing. Converted to
the `_POS_LOADS` pattern from `js/pos.js`: `_STORE_LOADS` + `_storeRunLoads`
(allSettled), whatever succeeded is applied, permission failures get one
retry behind a forced token refresh, and the toast **names the collections**.

**The rendering rule that follows from this, and it is the real lesson:**
a read that FAILED and a collection that is EMPTY must never produce the same
screen. `_storeLoadErrors` records failures by collection name and
`_storeLoadFailed(col)` exposes them, so the Stock Log renders an error card
with a Retry button instead of "No records found.", and Inventory says
outright when `store_categories` didn't load rather than just omitting its
chips. **Any page reading one of these collections should ask
`_storeLoadFailed()` before rendering an empty state.**

`tests/harness.js` gained a **`fetch` stub** (recording into `state.fetches`,
overridable through `globals`, plus `_res(status,body)`) — `js/store.js`
could not be tested at all before, being the only REST module.

### …and the answer was HTTP 429 — the read quota (Sept 2026)

With the error surfaced, the Stock Log said it outright: **`store_transactions:
read failed (HTTP 429)`**. Not a rules problem, not a bug in the query — the
**Firestore read quota was exhausted**, and `js/store.js` was the thing
exhausting it.

**`loadStoreData` pulled the full 3,000-document movement history on EVERY
store page.** Opening Receive, Issue, Inventory, Templates, the cash ledger or
any PO-issue page cost ~3,000 reads that nothing on screen used. Only three
pages actually read `allTransactions` — the Log, Analytics, and the
Dashboard's last-ten strip. On the free Spark plan's 50,000 reads/day that is
roughly **sixteen page visits before the whole app starts answering 429**, and
because the helpers swallowed the failure, it presented as data vanishing.

- **The history is lazy now.** `_STORE_TXN_LOAD` came out of `_STORE_LOADS`
  into `loadStoreTransactions()`, called from `showPage` for those three
  pages only, once per session (`force` re-reads, for the Retry button).
  **Anything that WRITES against the history must call
  `_storeEnsureTransactions()` first** — `_renameStoreItemCode` migrates every
  matching row and would otherwise report "0 transactions migrated" against an
  array it was never given. It aborts instead.
- **`!allItems.length` was the wrong "already loaded" test.** A refused
  `store_items` read left it empty, so the whole eight-job loader re-ran on
  every store navigation — a feedback loop that burns more of the quota that
  is already gone. `_storeDataLoaded()` tracks the ATTEMPT.
- **429/503/500 are retried, 403 is not.** `_fsFetch` backs off exponentially
  with jitter, honours `Retry-After`, and stops at three tries: a burst limit
  is worth retrying, an exhausted daily quota will not clear in eight seconds
  and hammering it is the wrong thing to do. A refusal will never succeed, so
  it is tried exactly once.
- **The error says what a 429 IS.** `err.quota` is set, and both the toast and
  the Log's error card name the quota and point at Firebase Console → Usage
  instead of sending the next person to `firestore.rules`.

**Blaze, and the two depths (Sept 2026).** Afnan upgraded the project to
Blaze, which removes the 50,000/day cap — the free allowance still applies
daily and only usage past it is billed, so an over-reading page is now a
**bill rather than an outage**. That makes the remaining waste worth fixing
rather than urgent.

The one that mattered: **the Store Dashboard is where every store user
lands, it renders `allTransactions.slice(0,10)`, and it was reading 3,000
documents to show ten.** The history now loads at TWO DEPTHS —
`_STORE_TXN_RECENT` (25) for the Dashboard, `_STORE_TXN_FULL` (3000) for the
Log and Analytics — tracked by `_storeTxnDepth`, which is the READ DEPTH,
not a boolean. A page asking for less than is already held is free; one
asking for more upgrades; it never downgrades.

**`loadStoreTransactions(need, force)` changed signature** — `need` is
`'recent'`/`'full'` and `force` moved to the second argument. The old
`loadStoreTransactions(true)` now silently means "recent, don't force",
which is exactly the sort of quiet breakage this file exists to prevent, so
check every call site if you touch it again.

**Tiering would have silently broken rename, and that is the part worth
remembering.** `_renameStoreItemCode` migrates every row carrying the old
code by scanning `allTransactions`; against the Dashboard's 25 it would have
reported a migrated count that looks perfectly reasonable while missing
almost the entire history. `_storeEnsureTransactions()` therefore demands
**full** depth, never merely "loaded". Asserted both ways. **Any future
read-reduction has to ask what WRITES against the data, not just what
renders it.**

**Known limit, not fixed:** `_STORE_TXN_FULL` is a cap, so a history longer
than 3,000 rows would leave rename missing the oldest ones. The honest fix
is a targeted `where('itemCode','==',code)` query rather than scanning a
capped array — cheaper AND complete — but it is case-SENSITIVE where the
current scan is not, so it needs deciding rather than swapping in.

**If store data goes missing again, read the error card first — it now names
the collection AND the reason.** And before adding any collection to
`_STORE_LOADS`, check which pages actually read it; the default should be
lazy, not eager.

Also fixed in passing: the log's pager border was a hardcoded `#f5f5f5` (a
bright line straight across the card in dark mode) and `setILDir` wrote a
literal `#fff` background under a themed foreground — both leftovers the
property-qualified dark-mode sweep didn't reach.
