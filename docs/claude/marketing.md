# Marketing (moved verbatim from CLAUDE.md)

## The Sales Team ▸ Marketing (Sept 2026)

Replaces the **Content Tracker 2026** Google Sheet (Master List + monthly
dispatch tabs). Source spec: `GRVY-Marketing-Module-Spec.md` (Ammar's
Downloads, not in the repo). Built **one milestone at a time**, same as the
Mood Boards table round: M1 Creator Database + scoring · M2 Dispatch Log ·
M3 Paid PR approvals · M4 discount codes · M5 reminders + dashboard card ·
M6 reports · M7 migration. **M1–M3 are built, merged and live** (PRs #58,
#59, #60; Daniyal's email fixed in #61) **and their rules were published
on 16 Sept 2026** — see "Firestore rules" below. **M5–M7** are PR #63.
**M4 (discount codes) is the last milestone**, below — the Shopify app's
`write_discounts` / `read_discounts` scopes were added and approved by
Ammar on 16 Sept 2026 (reported in-session; confirm with the Reports
page's "Check Shopify access", which asks Shopify directly).

- **Nav:** "The Sales Team ▸" is a collapsible parent of SUB-AREAS
  (`_salesTeamGroups()` / `_salesTeamNavHTML()` in `js/shared.js`); each
  sub-area supplies its own page list (`mktNavItems()` in
  `js/marketing.js`). **Add a Marketing page there, not in shared.js.**
  Owners see it above Embellishments; on phones it is "The Sales Team ›"
  in the More sheet.
- **The lead account** is `daniyal` → `daniyal@groovy.op` (the account
  Afnan created in Firebase Auth; an earlier cut used a Gmail address, which
  never existed in Auth and was corrected before anyone signed in), role
  `creator_content_ops_lead`, landing on `mkt-creators`. `showPage` scopes
  that role to `mkt-*` pages, `shopify-intel`, `tb-*`, `_CHROME_PAGES` and
  (for Daniyal, on the Creative Hub list since 25 Sept 2026)
  `_CREATIVE_HUB_PAGES` — same
  pattern as the fulfilment redirect. **Inventory Intel is granted only
  because that page never writes**; if it gains a write action, re-scope
  (logged as a follow-up in the Inventory Intelligence change request).
  Being `@groovy.op`, the owner password reset and "Sync accounts" both work
  for him like everyone else.
- **No names in records.** Every "who" field is a Firebase uid, resolved at
  render (`_mktUserName`, via `userProfiles`). Permissions key off role,
  and Paid PR approval off the `canApprovePaidPR` flag.
- **Scoring (`mktScore`)** is the spec's 100-point weighted model. Bands
  live in `scoring_config/current`, edited in-app; `MKT_DEFAULT_SCORING`
  only fills gaps. A creator scores the reach band they are **below**
  (exactly 10,000 followers is 15, not 5). Engagement is rounded to 1e-6
  before the floor compare so 0.0099999 can't slip under a 1% it meets.
  **No tier without its inputs** — followers + avg likes + avg comments
  are required; avg views is optional and scores 0 when absent. A manual
  override keeps its tier through every recalculation, and `tier_formula`
  is stored beside it so the "manual" badge can say what the formula
  gives. Saving the config recalculates everyone in 400-write batches.
- **IG-handle uniqueness is a WRITE-time guarantee.**
  `creator_handles/{handle}` is a lock naming the owning creator, written
  in the same `runTransaction` as the creator. `firestore.rules` refuses a
  creator whose lock does not point back at it (`getAfter`), refuses any
  update to a lock, and only lets a lock be deleted once its creator no
  longer carries that handle. So a rename releases the old lock and two
  simultaneous adds cannot both succeed. Saving a creator therefore needs
  a connection — the form says so rather than queueing.
- **Cities** are the sheet's Lists tab verbatim (`MKT_PK_CITIES`, 94);
  `mktCanonCity` maps case variants and a few unambiguous aliases (pindi).
  **Niche** is an array; the picker offers the seed tags plus every tag in
  use (derived, never stored). Sizes stay free text — the sheet's values
  ("medium/30", "34/XL") don't fit a list.
- `loadMarketingCreators()` cannot reject (allSettled) — a refused read
  renders a card that names the rules republish.
- **Tests:** `tests/marketing.test.js` (band edges, floor, no-basis → null,
  config validation, uniqueness transaction, scoping, and that
  `USER_DEFS` and `isContentOpsLead()` list the same emails) and a
  `smoke-layout` fragment. That fragment caught the table hiding Niche and
  Status off-screen at 420px; rows stack at phone width now.
- **M2 — Dispatch Log (`mkt-dispatches`).** Organic dispatches only; a
  `paid_pr` dispatch is created by a Paid PR approval in M3, and the rule
  refuses a client-created one until then. Every Marketing page now routes
  through ONE line in `renderPage` (`id.startsWith('mkt-')` →
  `mktRenderPage`), so later pages never touch `js/shared.js` for routing.
  - **Status timestamps record the FIRST time a stage is reached**
    (`shipped_at`, `content_received_at`, beside the spec's
    `status_updated_at`). M5's 7/14-day reminders and the Day-7 capture
    count from these, and going back and forward must not reset the clock.
  - **A post link IS content received** — saving one moves the dispatch
    there and the toast says so; otherwise the no-post reminder would keep
    firing on a creator who delivered.
  - **Creator rollups are RECOMPUTED, not incremented**
    (`mktCreatorRollups`), from every dispatch held for that creator, and
    written in the same `writeBatch` as the dispatch. An edited date can
    move first/last in either direction; an increment cannot tell. A batch,
    not a transaction, so it queues offline like the rest of the app.
    Known limit: two people editing the same creator's dispatches at the
    same moment compute from their own copies; the next save re-derives.
  - **`creator_id` and `type` are immutable** once written (rules + the
    payload never re-sends them) — a dispatch moved between creators would
    leave both creators' rollups wrong.
  - **The product picker reads `shopify_products` — the daily 9am-PKT
    catalog sync — never Shopify live**, and always says how old its copy
    is (`shopify_sync_meta/catalog_sync.last_success_at`), warning when it
    is over 30h. It reuses Inventory Intel's copy when that page already
    loaded it. Products are stored by variant id; free text is refused. A
    migrated row may carry `products_note` (the sheet's text) instead.
  - **Day-7** is due 7 days after content received, falling back to shipped
    — and that fallback is marked (`Due *`), per spec §8. The capture form is
    one screen, five fields, one save; views are required.
  - **Dispatches are loaded with the creators** by the same never-rejecting
    loader, all at once. Fine at today's volume; if it grows, page by date
    rather than adding a second loader.
- **M3 — Paid PR Approvals (`mkt-paid-pr`).** A request first, a dispatch
  only once approved.
  - **The hard gate is in `firestore.rules`, not the UI.**
    `isPaidPRApprover()` lists the EMAIL of every account whose `USER_DEFS`
    entry carries `canApprovePaidPR:true` (Ammar); a test fails if the two
    disagree, and the client helper reads only the flag. The lead can
    submit, edit a pending request and log payments — never decide. Both
    halves were checked by breaking them: widening the flag or the email
    list fails seven assertions.
  - **Three kinds of update, each limited to its own fields** with
    `diff().affectedKeys().hasOnly(...)`: edit a pending request
    (`MKT_PR_EDIT_FIELDS`), decide once from pending (approver only), log a
    payment on an approved one (`MKT_PAYMENT_FIELDS`). The JS lists and the
    rules lists are asserted equal. **An approved amount can never change**;
    a decided request is never deleted.
  - **Approval is ONE `writeBatch`:** the decision, the new `paid_pr`
    dispatch (id minted by `mktBuildDecision`, stored on the request as
    `dispatch_id`), and the creator's rollups. The dispatch rule reads the
    request with `getAfter`, so a `paid_pr` dispatch can only exist for a
    request the same batch approved and linked to it — and only the
    approver can write one. A dispatch can't be re-pointed at another
    request afterwards.
  - The new dispatch lands at **Confirmed with no products or date**; the
    lead fills those in from the Dispatch Log, where the normal "add at
    least one product" rule applies on the next save.
  - **`lifetime_pkr_spent` is APPROVED spend** (committed), not what has
    been paid out — payment is logged by hand and "approved ≠ paid" is
    shown on the page and in the stats. The Paid PR rollups are only
    written when the requests actually loaded, so a failed read can't zero
    them.
  - **M4 hooks in at `mktDecidePaidPR`:** the spec creates the discount
    code on approval; that call belongs in the same flow, after the batch.
  - The lead's phone nav has five buttons now (Creators · Dispatches ·
    Paid PR · Reports · Intel) — `#mob-nav`'s own 5-column default.
- **M5 — reminders and the dashboard card.**
  - **Reminders use the existing bell** (`hrm_notifications`), addressed by
    `forUser`. Recipients are resolved when a reminder is raised: the lead
    **by role**, the approver **by the `canApprovePaidPR` flag**
    (`mktLeadUsernames` / `mktApproverUsernames`) — no names, and
    `js/hrm.js` needed no change.
  - Rules: no post 7 days after `shipped_at` → the lead; 14 days → the
    approver too (high priority). **Day-7 capture is only due once there IS
    a post** (a link or Content received) — a first cut reminded people to
    capture numbers for posts that did not exist; the tests caught it.
  - **Raised client-side by whichever Marketing account opens the app**,
    at most once a day per device (`localStorage`), like the HRM
    increment-due check. So nothing fires while nobody opens the app.
    Every reminder has a **deterministic id** (`mkt_sla7_<dispatch>_<user>`
    …) and is only written if absent — several devices make one reminder,
    and a dismissed one is never raised again.
  - It reads only `status=='shipped'` and `performance_captured_at==null`
    dispatches, never the whole log, and caps a run at 60.
  - **The bell prints `title`/`message` into HTML raw** (`_hrmNotifCardHTML`,
    `js/hrm.js`), so handles are escaped before they go in.
  - `mktBootstrap()` runs from `startApp`, **never awaited**, and also loads
    the bell for the lead, who never opens the dashboard that normally does.
  - **Dashboard card** (owners): `renderMarketingDashboardWidget` in
    `renderDashboard` + `_mktPopulateDashboard` in the dashboard dispatch —
    the same two-half pattern as Monitor. Two small queries (this week's
    dispatches, pending Paid PRs). "Discount codes not set up yet" until M4.
- **M6 — Reports (`mkt-reports`).** Monthly PR spend (approved vs paid out,
  by decision month). **Top ROI is Paid PR only and ranks by SPEND until M4
  exists** — it says, on the page, that it is not an ROI ranking yet.
  Best performing (organic) from Day-7 captures, sortable by reach or
  engagement ((likes + comments + saves) ÷ views), never called ROI. Sales
  lift in **two separate lines**: attributed (coded — empty until M4) and
  directional (uncoded — units of the dispatched SKU N days after vs
  before, refunds excluded, labelled as correlation; a window still running
  says "so far").
  - `shopify_line_items` has **no variant id** — only `sku`. Dispatched
    products now store their `sku`, and older ones are matched through the
    catalog (`shopify_products` doc id = variant id). No match → "—", never 0.
  - The line items are read whole (as Inventory Intel already does), once,
    and reused from Inventory Intel when that page loaded them.
- **M7 — the sheet importer (`mkt-import`, button on the Creator
  Database).** In-app, not a service-account script: the `.xlsx` is read in
  the browser with the vendored SheetJS, everything is previewed, and the
  writes go through the same rules and handle-lock transaction as a
  creator added by hand. **Re-running is safe** (existing handles skipped;
  sheet dispatches have fixed ids `dp_mig_<tab>_r<row>`).
  - **The real sheet, dry-run 16 Sept 2026:** 265 Master List rows = 245
    ready + `shadysaidthat` twice (rows 211, 257) + **7 rows with the
    handle typed in the Name column** (5, 101, 123, 149, 174, 245, 248) +
    **11 rows holding only the old tier letter**. With the duplicate and
    the 7 confirmed, **253 creators** — the spec's "254" was a rough count.
    Name-column handles are OFFERED, never applied: each needs a tick, and
    the name is then left empty (that cell held a handle). Cities: `RWP`,
    `abottabad`, `lahore cantt` are mapped; `taxila` is not on the Lists
    tab and is imported as typed, flagged.
  - Monthly tabs (`Sep 2026` … `Dec 2026`) become dispatches: **date and
    status left blank** where the sheet has none, product text kept as
    `products_note`. The three Sep rows match (st4rr.doll, shoaibkhn.t,
    shadysaidthat once its duplicate is resolved); Dec has one row with no
    handle, reported.
  - **A blank status needed a rules change** (`''` is now allowed on
    dispatch create/update) and the UI shows it as "Not recorded", never as
    Confirmed. **That change needs a republish.**
  - The sheet's A/B/C tier column is read (`sheetTier`) and never written.
  - **The first live run looked hung** (reported by Daniyal, screenshot:
    the app's blocking "Saving…" box and nothing else). Verified from code:
    it wrote one `runTransaction` per creator — 245 round trips, each one
    raising the shared write overlay — and the progress log was not in the
    DOM until the run ended. Now creators go in **batches of 100** (creator
    + handle lock together, which the rules check with `getAfter` exactly
    as in the transaction), a refused batch falls back to one transaction
    per creator for that batch only, the run is wrapped in
    `_gvSilentSaveStart/Stop`, and a live progress line shows from the
    first click. Whether that first run finished was not visible from the
    session.
- **M4 — discount codes.** Two server functions, because the Shopify secret
  must stay server-side and because a code record, a redemption count or a
  dispatch's code link must not be forgeable from a browser:
  - `netlify/functions/marketing-discounts.js` (POST, caller's Firebase ID
    token verified on the server; `MARKETING_EMAILS` mirrors `isMarketing()`
    and a test holds them equal). Actions: `status` (asks Shopify
    `currentAppInstallation.accessScopes` — the only way to confirm the
    permission from this side), `create`, `rollup`.
  - `create` **reserves the dispatch first** (`code_lock_at`, 2-minute lock,
    in a transaction) so a double click cannot make two codes; a dispatch
    that already has one returns it. It checks both scopes before calling
    Shopify, retries **only** a taken code (up to 3 suffixes), and on any
    failure releases the lock and writes nothing. On success ONE batch
    writes `discount_codes/{id}`, links the dispatch
    (`has_discount_code`, `discount_code_id`) and increments the creator's
    `lifetime_codes_issued`.
  - The mutation is `discountCodeBasicCreate` with **`context: {all: ALL}`**
    — `customerSelection` is deprecated in the 2026-04 schema — 10% off
    all items, `appliesOncePerCustomer`, no `usageLimit`, ends in 20 days.
    Validated against the Admin GraphQL schema when written (it requires
    both `write_discounts` and `read_discounts`). **The first real code is
    the live test.** Codes are `GRVY-<HANDLE>-<4>`, A–Z/0–9 only.
  - The spec's `shopify_price_rule_id` is `shopify_discount_id` here (the
    GraphQL `DiscountCodeNode` gid) — price rules are the legacy REST model.
  - **Paid PR: approval asks for the code right after the approval batch.**
    The approval stands either way; a failure is toasted with where to
    retry (the dispatch's "Create the Paid PR code"). Organic: the lead's
    button on the dispatch, with a confirm.
  - `firestore.rules`: `discount_codes` is read-only to Marketing and
    unwritable by any client; a dispatch update may not change
    `has_discount_code`, `discount_code_id` or `code_lock_at`.
  - **Redemptions:** `shopify-order-sync.js` (and the backfill) now store
    `discount_codes` on each order, upper-cased. Orders synced before that
    carry none — fine, every code is newer.
    `netlify/functions/marketing-code-rollup.js`, scheduled `30 1 * * *`
    (6:30am PKT) and callable through `rollup`, counts orders per code with
    an `array-contains` query, excludes cancelled and refunded-at-sync
    orders, buckets revenue by **store-local month** (the first 7 chars of
    Shopify's offset timestamp), marks expired codes, and writes creator
    totals — only for creators that still exist (a merge-set would have
    resurrected a deleted one). **Known limit:** the order sync skips an
    order it already has, so a refund made later is not deducted; the page
    says so.
  - Wired into the dashboard card (codes live, PKR redeemed this month),
    the ROI table (real once any Paid PR has a code — Paid PR code revenue
    only), the attributed sales line, and a "Shopify connection" card on
    Reports with **Check Shopify access** and **Recount redemptions now**.
  - `tests/marketing-codes.test.js` runs both functions against an
    in-memory Firestore (replacing `firebase-admin` through
    `Module._load`) and a scripted Shopify. The gate was verified by
    removing it: two assertions fail.
- **Instagram auto-fetch (Sept 2026).** "Fetch from Instagram" on the
  creator form fills followers and average likes / comments / views through
  **Instagram Business Discovery**, called with GRVY's OWN Business account
  (`17841409780333939`, Meta app "API GRVY Ops" `2573791029752857`). An app
  that only serves a business its owner manages gets **Standard Access with
  no App Review**, so there is no "pending review" state anywhere — it is
  live as soon as the env vars are set. Confirmed working by Ammar in Graph
  API Explorer before it was built.
  - `netlify/functions/instagram-business-discovery.js` — POST, the caller's
    ID token is verified and checked against the SAME `MARKETING_EMAILS` the
    discount function exports. `lookup` returns followers and the averages
    over the posts Instagram returns (each average over the posts that carry
    that number — a hidden like count is not a zero); `status` reports the
    token's health. The username is validated (`[a-z0-9._]{1,30}`) before it
    goes into the field expansion.
  - **Not found is a normal answer, not an error.** Business Discovery's one
    failure shape (code 110 / subcode 2207013, "Cannot find User") does not
    tell a Personal account from a typo, so the message says exactly that:
    *"Couldn't find a Business or Creator account with that handle — check
    the spelling, or use manual/screenshot entry if this is a Personal
    account."* Never assert "this is a Personal account".
  - **Fetching never saves.** It fills the inputs; the person reviews and
    presses Save, and any failure leaves the manual fields as they were.
  - **`data_source` on the creator: `'api' | 'manual' | 'screenshot'`**
    (null when there are no numbers). `'api'` is **never taken on the form's
    word** — `mktDataSource` records it only when the saved numbers equal
    the last fetch exactly, so editing a fetched number makes it manual and
    the Source picker follows along. `api_fetched_at` is when. No rules
    change: the `creators` rule does not restrict fields.
  - **The token (`netlify/functions/instagram-token-refresh.js`).**
    `IG_ACCESS_TOKEN` in Netlify is only a SEED. On first use it is
    exchanged (`fb_exchange_token`, with `META_APP_SECRET`) for a long-lived
    user token, and `/me/accounts` is asked for the Page linked to GRVY's
    Instagram — **that Page token is what gets stored**, because Meta's
    long-lived-token doc (read Sept 2026) says Page tokens obtained this way
    have no expiry date, and describes **no way to renew an active 60-day
    user token**. So the spec's "re-exchange before expiry" was replaced by
    "store a token that does not expire, and check it nightly". If no linked
    Page is found, the user token is stored with its expiry.
  - The working token lives in **`integration_secrets/instagram`**, which has
    **no `firestore.rules` match block** — default-deny, so no client can
    read or write it (a test fails if a rule or a catch-all ever appears).
    `shopify_sync_meta/instagram` holds the readable status, never the
    token. Every call carries an `appsecret_proof`. **Changing
    `IG_ACCESS_TOKEN` re-seeds automatically** (the stored doc keeps a
    fingerprint of its seed) — after a redeploy, since Netlify env changes
    only reach functions on the next deploy. A token Meta rejects (code 190)
    is re-seeded once and the lookup retried.
  - **Nightly check** (`15 2 * * *`, 7:15am PKT): `debug_token`, then a bell
    to afnan and ammar if the token is invalid or expires within 14 days
    (high priority at 3), with deterministic ids so it is raised once.
    Reports → **Instagram connection → Check Instagram access** shows the
    same thing on demand.
  - Env vars: **`IG_ACCESS_TOKEN`, `META_APP_SECRET`** required;
    `META_APP_ID` and `IG_BUSINESS_ACCOUNT_ID` optional (default to the ids
    above — ids are public, the secret is not). Unset → "not set up" on the
    form and the Reports card, never a crash. Graph API **`v26.0`** — the
    newest version `graph.facebook.com` recognised when probed.
  - `tests/instagram.test.js` runs both functions against a scripted Graph
    and an in-memory Firestore. **Unverified against the live API**: the
    first real lookup is the test, and so is whether `/me/accounts` returns
    the linked Page for the token Ammar generates (it needs
    `pages_show_list`, which was granted).
- **Fetch all from Instagram** (Creator Database header). The same lookup
  over the whole list, one creator at a time: a Business/Creator account is
  written through `mktApplyIgFetch` → the normal payload builder (so a
  manual tier stays manual and an off-list city survives); a not-found
  account gets **no write at all** — "leave it as is" was the instruction.
  Meta caps calls per hour, so the lookup now returns `usage` (the highest
  percentage in `X-App-Usage` / `X-Business-Use-Case-Usage`) and the run
  **pauses itself at 85%**, stops on any 429, and stops on a 401/403/503
  (a dead connection stops after ONE call, not 244). A rerun skips anyone
  fetched in the last 24 h (`mktIgBulkPlan`), so a paused run resumes.
  Writes are plain `updateDoc`s — the handle does not change, so the lock
  rule is already satisfied. **Whether the hourly allowance covers 244
  lookups in one go is not known from here**; the pause is what makes that
  not matter.
- **A FETCH NEVER CLEARS A NUMBER IT DID NOT GET BACK** (18 Sept 2026 —
  a real data loss, found by Daniyal). Business Discovery omits
  `like_count` for an account that hides its likes (and can send `-1`,
  which `summarize`'s `isNum` filter drops the same way), so `avg_likes`
  comes back **null while followers, comments and views are fine**. Both
  fetch paths wrote that null straight over the stored value:
  `mktApplyIgFetch` (the bulk run) and the form's own fetch, which blanked
  the input. `mktScore` needs avg likes, so the creator lost its score and
  fell into **Unscored / Needs completion** — @aitzazism, the morning after
  the first "Fetch all" run. It reads exactly like someone deleted the
  field, which is why it was reported as one. Editing another field was
  ruled out: the form prefills every tiering input from the stored record.
  **`mktIgMerge(creator, response)` is now the single decision** — a number
  Instagram returns wins, a number it withholds keeps what is stored, and a
  field empty on both sides stays empty and is NAMED. `api_values` carries
  only what the fetch actually supplied, so `mktDataSource` can tell the
  two apart: everything fetched is `'api'`, a record holding a kept number
  beside fetched ones is **`'mixed'`** ("Instagram + kept numbers"), and
  editing a fetched number is still `'manual'`. **The old values are NOT
  recoverable** — nothing versions a Firestore field — so the repair is
  "ask Instagram again": the bulk modal's **Only the incomplete ones**
  (`mktIgBulkPlan(..,{repair:true})`) re-fetches creators whose tiering
  numbers are incomplete, ignoring the 24h skip, and reports how many
  Instagram still will not complete so those can be typed in by hand.
### Marketing — the field round (18 Sept 2026)

Five of the eight findings in Daniyal's report, shipped together because
each is a field or a label rather than a new surface. **Issue 2 (deleting a
dispatch, with Monitor) and Issue 7 (charts on Reports) are deliberately
not here** — the first reverses rollups, the second is a milestone.

- **Sizes are a vocabulary now, and the old free text is READ rather than
  lost.** `top_size`/`bottom_size` were free text, so the live list holds
  `medium/30` and `34/XL`; they are dropdowns (`MKT_TOP_SIZES` XXS–XXL,
  `MKT_BOTTOM_SIZES` XXXS–XXL) plus a **third field, `waist_size`**
  (26–40), because a bottom carries a garment size, a waist, or both and
  squeezing the two into one string is what made the old values
  unreadable. **Nothing is rewritten in place and there is no migration
  pass:** `mktSizeParse` reads the stored string when the form OPENS, so
  saving that creator migrates it, and a value it cannot read is kept and
  shown as **"(as typed)"** — exactly what an off-list city already does.
  A number typed under a TOP fills the waist rather than being dropped on
  save (it is almost always a mis-entered bottom). `mktBuildSizes` is the
  one implementation, so the form, the IG bulk run and the sheet importer
  cannot disagree.
- **`on_hold_stock` — "On Hold — Stock/Production" — is a status OUTSIDE
  the flow, and that is the load-bearing part.** `_mktStatusIdx` compared
  against the position in `MKT_DISPATCH_STATUSES`, and that array now has
  a fifth entry; a status with an index past `shipped` would **stamp
  `shipped_at` on a parcel that never left**. The four stages live in
  their own ordered list (`_MKT_STATUS_FLOW`) and `_mktStatusIdx` answers
  **-1** for anything else, which every comparison in the file already
  reads as "not at this stage yet". Exclusion from Awaiting content, from
  the Day-7 count and from the no-post reminders then falls out by
  construction — none of the three reads a status outside the flow.
  Verified by restoring the old `findIndex` and watching `shipped_at` get
  stamped.
- **A fifth Dispatch Log tile** (On hold) and **"Day-7 capture due" reads
  "Performance snapshot due · 7 days after the post"**, in the tile and in
  the status filter.
- **Niche tags are a managed list.** They were DERIVED only, which is what
  made the "Other tags" box feel broken: the box reads and saves
  correctly — verified in the harness before changing anything, it was
  never a no-op — but a tag typed there lived on that one creator, could
  not be renamed or tidied, and vanished from the picker the moment that
  creator lost it. `marketing_settings/niche_tags` is the curated half;
  `mktNicheLibrary` returns **curated ∪ seed ∪ in use**, so a tag in use
  can never be missing from the picker, including every malformed label
  the sheet import left behind. A tag typed in the box now joins the list
  (best effort, AFTER the save — remembering a tag must never turn a saved
  creator into an error). **Niche tags**, beside Scoring settings, adds,
  renames (merging when the new name already exists), removes, and offers
  a one-click tidy for the `"Blogger"` / `Content Creator"` labels — each
  rewriting every creator carrying the tag, in batches of 400, behind a
  confirm that says how many records it touches. `mktTagRewrite` is pure
  and returns only the creators that actually change.
- **A pending Paid PR can be withdrawn** by an owner or by whoever raised
  it; a decided one never can — the approved amount cannot change (rules)
  and the dispatch, the rollups and any discount code are built on it.
  Editing while pending already worked and is unchanged, which is what
  Ammar confirmed it should be.
- **There is NO client-side `isOwner()`** — it exists only in
  `firestore.rules`; the app reads `session.role`. A `typeof
  isOwner==='function'&&isOwner()` guard therefore fails CLOSED and looks
  right in review. Caught by a test, not by reading.
- **`firestore.rules` CHANGED — it needs a republish:** the new dispatch
  status on create and update, the Paid PR delete clause, and the new
  `marketing_settings` collection.

### Marketing — the drops are a list, and FOUR bugs that were one (18 Sept 2026)

**"Collection sent" offered exactly one option, "Lowkey Heat".** It was
free text with a `<datalist>` DERIVED from whatever collections dispatches
already carried, and that was the only value in the live data — so the
feature looked broken while working exactly as written. It is a `<select>`
over **`MKT_COLLECTIONS`**, the 15 real drops, **newest first and
deliberately NOT alphabetical** — a dispatch is far more likely to be
logged against something recent, so the order IS the affordance. Lowkey
Heat is the most recent; The Owners Drop was the first. **Do not re-sort
it**; a test asserts the literal order and fails on a well-meaning
`.sort()`. Anything already recorded but not on the list (the sheet import
wrote free text) is appended under "Recorded earlier" rather than being
dropped — a value nobody can select again is one that vanishes the next
time that dispatch is saved.

**Four "Missing or insufficient permissions" reports, ONE cause: the rules
were never republished.** Daniyal could not save a dispatch set to On Hold,
could not withdraw his own pending Paid PR, could not remove a niche tag,
and saw the tag panel's yellow "saved tag list could not be read" warning.
No application code was wrong. Verified by diffing the repo's
`firestore.rules` against the version last recorded as published
(`af132bc`), not by reading the symptoms:

| Symptom | Published rule | Repo rule |
|---|---|---|
| On Hold save | `status in ['','confirmed','in_transit','shipped','content_received']` | + `'on_hold_stock'` |
| Withdraw a Paid PR | `allow delete: if isOwner() && status == 'pending'` | + `\|\| (isMarketing() && requested_by_user_id == request.auth.uid)` |
| Remove a niche tag | **no `marketing_settings` match block at all** → default deny | `read, write: if isMarketing()` |

**The yellow warning was the same cause, and that is provable rather than
assumed.** `loadMarketingCreators` puts a MISSING document on the
`fulfilled` branch (`mktNicheTags=[]`, `mktNicheTagsLoaded=true`, no
warning); only a REJECTED read sets `mktNicheTagsLoaded=false`, which is
the only thing that renders that strip. Default-deny on an unpublished
collection is a rejection. **So the falsifiable test is: after a
republish the warning disappears on its own, with no document needing to
be created. If it is still there, it is a second, distinct bug.**

**The lesson, since this is the second round in two days:** a generic
`PERMISSION_DENIED` on a feature that shipped recently is a **deploy**
question before it is a code question. `git log -- firestore.rules`
against the md5 recorded under "Firestore rules" below answers it in one
command, and `tests/invariants.test.js` cannot — it checks the repo file,
and has no way to know what the Console holds.

### Marketing — deleting a dispatch, and Monitor (18 Sept 2026)

Issue 2 of Daniyal's report. A dispatch logged in error had no way out.

- **Only the dispatches nothing else points at can go.**
  `mktDispatchDeleteBlock` refuses a **`paid_pr`** dispatch (its approved
  request carries the `dispatch_id`, and an approved spend is not something
  a delete button should unpick) and any dispatch carrying a **discount
  code** (`discount_codes/{id}` names it and the nightly rollup counts
  against it). **Both are in `firestore.rules` as well**, so the UI guard is
  not the boundary: delete is `isMarketing() && type == 'organic' &&
  has_discount_code == false && discount_code_id == null`. That **narrows**
  what an owner could do — the old rule was a bare `isOwner()` — and widens
  who can do the safe case, which is the point.
- **A codes read that FAILED refuses the delete rather than guessing**, the
  same rule `mktCreatorDeleteBlock` already follows.
- **The rollups are RECOMPUTED from what is left, never decremented** —
  `mktCreatorRollups` over the remaining dispatches, in the same
  `writeBatch` as the delete. An edited date can move first/last in either
  direction and a decrement cannot tell. Verified by replacing it with a
  decrement and watching the test fail.

**Monitor — and the bug found while wiring it in.** The watched PERSON was
a single name (`_MONITOR_WATCH_USER`), which CLAUDE.md flagged as assumed
by "several places" — seven of them. It is **`_MONITOR_WATCH_USERS`, a
list** now (`mustafa`, `daniyal`), and every site goes through one
predicate, `_monitorIsWatched(row)`, which needs BOTH a watched person and
a watched action. Matching is by **username** (`a.u`, which `logActivity`
writes since Profiles) falling back to the display name for older rows.
Watched Marketing actions are **removals only** — Dispatch deleted, Creator
deleted, Paid PR request withdrawn, Niche tag removed. Logging and editing
a dispatch are ordinary daily work and are deliberately not watched.

- **Every Marketing verb had been landing in the generic "Process"
  bucket since M2.** CLAUDE.md asks for a sanity-check whenever a new
  `logActivity` verb appears and it was never run for this module:
  `Dispatch logged`, `Dispatch updated`, `Creator updated`, `Profile
  updated`, `Creator scoring updated`, `Creators fetched from Instagram`,
  `Dispatch performance captured` and `Niche tags tidied` all fell through
  to ⚙️. `create` gained `logged|captured`, `edit` gained
  `updated|fetched|tidied`. **Checked the documented way** — all 126
  `logActivity` strings in `js/*.js` categorised before and after:
  **exactly 8 moved, every one of them out of `other`**, and genuinely
  process-shaped actions (`Stage done`, `QC disposition`) stay in the
  fallback. Asserted both ways.
- **A withdrawal is a removal, not a payment.** "Paid PR request withdrawn"
  contains the word *Paid*, so it landed under Approve / Money — which is
  checked before Edit but after Delete. `/withdraw/` is in the Delete
  matcher now, where a person looking for what was removed will find it.
- `tests/monitor.test.js` is new (49 assertions) — there was no suite for
  `js/activity.js` at all.

### Marketing — charts on Reports (18 Sept 2026)

Issue 7, built rather than estimated. Hand-drawn inline SVG: no charting
library, the same zero-new-deps line the board canvas and the formula
parser hold. Three rules the drawing code follows, each of which has cost
this app something already:

- **Every colour is a CSS variable.** A chart is chrome, and a literal hex
  is the dark-mode bug this codebase keeps shipping (the SLA panels, the
  priority chip, `.cut-table th`). Asserted: no `#rrggbb` reaches the SVG.
- **It scales by `viewBox` + `width:100%`**, so the phone gets the same
  chart rather than a clipped one.
- **Labels are escaped** — a creator's name is drawn into `<text>`, which
  is as interpolatable as a `<div>`. And there is **no `<title>` element
  anywhere**: it carries text but has no box, which the layout probe reads
  as invisible text. `role="img"` + `aria-label` instead.

**A chart never REPLACES its table** — reading a figure off a bar is
guesswork and these are numbers people are paid against. Asserted per
section.

- `mktChartMax` rounds the axis UP to something round, and **is never 0**,
  so an all-zero chart still draws its baseline instead of dividing by
  zero. `mktChartTick` shortens to `45k`/`1.2m`; `mktChartClip` cuts a long
  handle rather than letting it overrun.
- Two new cards: **Dispatch activity** (organic vs Paid PR per month, 6/12/24)
  and **Creator tiers**. `mktDispatchActivity` **emits a month with nothing
  in it** — a gap in the log has to read as a gap, which is the whole point
  of a time axis — and says how many dispatches carry no date and cannot be
  placed at all. `mktTierDistribution` counts an unknown tier as Unscored
  rather than dropping it.
- Charts were added above the three existing tables: spend (approved vs paid
  out, **oldest first — a time axis reads left to right**, while the table
  below stays newest first), ROI (the ratio when codes exist, spend when
  they do not, matching what the warning above it already says), and the
  organic ranking, which **follows the sort toggle**.
- **A refused read never renders as an empty chart** — the Store lesson.

### The charts were SVG, and SVG text does not obey a font size (18 Sept 2026)

Ammar, with a screenshot: *"Reports text/font sizes are too big."* The
first guess would be the type scale. It was not — **the charts were drawn
into one `<svg viewBox="0 0 720 H">` sized `width:100%`, and text inside a
scaled SVG is in VIEWBOX units, not CSS pixels**, so the browser
multiplies it by whatever the scale happens to be.

**MEASURED in headless Chromium rather than reasoned about:** at a 1900px
window the SVG rendered **1818px against the 720 viewBox — a 2.53× scale**,
so a 13px label declared 13px and occupied a 43px box, painting at ~33px.
That is the screenshot. **At 420px the scale is 0.61× and the same label
painted at ~8px** — the identical bug erring small, which is why nobody
had reported it. The approach was wrong at both ends, not too large at one.

So the charts are **HTML now**: bars, gridlines and the track are geometry
and stay proportional (percentages in ordinary boxes), and **every piece
of text is real HTML at the app's own font sizes**. Re-measured after: a
12px tick occupies a 12px box at 1900px and at 420px. That also puts chart
text under the Comfortable scale and the dark-mode tokens like everything
else, instead of in a coordinate space of its own.

- **`tests/invariants.test.js` holds the rule** — neither chart builder may
  emit `<svg>`, a `viewBox` or a `<text>` element, and the series palette
  must be all CSS variables. Verified by turning one `<span>` back into a
  `<text>`: it fails by name. **A future chart must draw its text in
  HTML**; a bar or a sparkline in SVG is fine, a label is not.
- The `title` ATTRIBUTE on a bar is a tooltip and has no box — distinct
  from the `<title>` ELEMENT the layout probe reads as invisible text, and
  the test now says which it is checking.

**The same screenshot carried a second bug: the y-axis read 0, 1, 2, 2, 3.**
Five gridlines over a max of 3 put the ticks at 0.75 steps and the
formatter rounded them into a repeat. **A repeated axis label is worse
than a wrong one** — it reads as a rendering fault and makes every bar
beside it suspect. `mktChartScale` picks the STEP first from a
1/2/2.5/5/10 ladder and derives the top from it, so a fraction cannot
appear; `integer:true` keeps it whole for a chart that counts things,
because half a dispatch is not a quantity.

**`mktAxisScale` then makes it unconditional, and that is the part worth
keeping.** It checks the caller's own FORMATTER for a collision and drops
to a whole-number scale if it finds one — because it is the formatter that
loses the precision, not the step. A chart that forgets `integer:true`
still cannot render a duplicate, while the ROI chart's `1.25×` formatter
keeps its decimals. Asserted across eleven maxima.

**The layout probe named SVG findings as `[object SVGAnimatedString]`.**
`className` on an SVG element is an `SVGAnimatedString`; CLAUDE.md records
this being fixed once for the "covering element" report, and every OTHER
finding still stringified it that way — so a chart label or an icon
reported as an unidentifiable blob. One `clsOf()` helper now, used by all
six sites. Found by deliberately breaking a chart colour and reading what
came back; the same break now names `mkt-chart-lab`.

- **Scoring settings are Ammar's alone** (17 Sept 2026). A third
  per-account flag, `canEditScoring` on Ammar's `USER_DEFS` entry
  (`canEditScoring()` in `js/auth.js`), mirrored by EMAIL in
  `firestore.rules` `isScoringAdmin()`; a test fails if the two disagree.
  `scoring_config` stays READABLE to all of Marketing — every creator save
  is scored with those bands — but only the admin may write it. The button
  is hidden from everyone else (the other owner included), and opening or
  saving it anyway is refused client-side too. Rules published 17 Sept 2026.
- **Deleting a creator** (owners and the Content Ops lead — the rules
  allow `creators` delete for `isMarketing()`; widened from owners-only at
  Ammar's request so Daniyal can clean up the list). One
  batch deletes the creator and its handle lock (the lock rule releases it
  once the creator no longer exists; a lock naming ANOTHER creator is never
  touched). **A creator with any dispatch or Paid PR is refused** —
  `mktCreatorDeleteBlock` — because those records, their rollups and codes
  would point at nothing; "Do not use" is how to retire one. If either list
  failed to load, the delete is refused rather than guessed.
- **`tests/smoke-layout.js` now runs Chrome in a bounded pool** (default
  min(8, CPUs), `SMOKE_LAYOUT_CONCURRENCY` to override). With 14 fragments
  it launched 84 Chromes at once and most timed out on a Windows machine,
  reporting "the probe never ran" — the runner failing, not a layout.
- **Known for M7:** the sheet's Master List has **265** non-empty rows, not
  the spec's 254 — reconcile before import. The Sep 2026 tab's three rows
  (st4rr.doll and shoaibkhn.t — Lowkey Heat; shadysaidthat — Live In
  Pants) migrate into `dispatches` with date and status left blank.

- **Paid PR request amount (Dec 2026):** an amount that cannot be read is refused instead of saved as 0; a leading Rs or PKR is accepted.
