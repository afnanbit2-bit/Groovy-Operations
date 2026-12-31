# Embellishments Fabric (moved verbatim from CLAUDE.md)

## Recipe ▸ Embroidery codes (12 Oct 2026, cache v316)

`js/embellishments.js` (Ammar's file; additive, tell him). Owner: "add a section for embroidery codes" in the article recipe. Field `article_recipes/{id}.embroideryCodes = [{code,candle,shade,position,note}]` (maps, never nested arrays; trimmed, code 40, candle/shade/position 80, note 200, max 30 rows). **No `firestore.rules` change:** `article_recipes` is `write: if signedIn()` with no field allow-list (read, not run). `embRecipeEmbroidery(recipe)` is the one pure reader (cleaned list; for the later product-instructions import and job-copy PDFs, which are NOT changed). The Create/Edit form (`renderRecipeCreatePage`/`saveRecipe`) has the card, shown when Embroidery is ticked or codes exist; a row needs a Code (save refused with a message), Position offers the recipe's placement names as a datalist. Codes are kept when Embroidery is unticked (views gate on the process, the data is not thrown away). A recipe that never had the field is saved without it; opening a form writes nothing. The history entry gains `changes:['embroideryCodes']` when the cleaned list differs. Shown on the recipe detail page and the printing worker card only when the recipe's `processTypes` includes `embroidery`. Every stored string goes through `_embCodeEsc`. `tests/embroidery-codes.test.js` (36), layout fragment `embellishments — embroidery codes`.
**NOT verified:** a real screen/phone, a real Firestore write, the job-sheet print window (`window.document.write` path) and the draft/review recipe pages (`submitRecipeDraft`, review save) do not carry the field, no "unsaved changes" prompt exists (the existing form has none).

## Fabric issue → Embellishment job (21 Sept 2026)

Afnan: *"after issue registry the data is landed in embellishment department
> embalishment job … connected to what po is cut then what fabric was picked
and what is the article code and what is the article name and what sizes
were cut per size."*

**Half of this already existed, and the half that existed was wrong.**
`autoCreateEmbJob` had created a `printing_jobs` record since the day the
module shipped — but it fired from `markCuttingDone`, not from the fabric
issue, and **it sized every job off what was ORDERED**:

```js
autoCreateEmbJob({...po, cutQty:{...cutState.actualQty}, bundleIds})  // caller
totalQty: po.qty||0, sizeBreakdown: po.sizes||{}                      // payload
```

The caller passed the real cut in and the payload **threw it away**. Every
auto-created job on the live site is sized off the order, not the cut. It
carried no fabric information at all.

**THE CHAIN NOW.** Fabric issued → job created (fabric + PLANNED cut) →
cutting done → the SAME job topped up (ACTUAL cut).

- **`embOnFabricIssued(po,gp)` / `embOnCuttingDone(po,actualSizes)` are the
  two entry points**, both funnelling into `_embUpsertJob`. All the logic is
  in `js/embellishments.js`; `js/fabric.js` and `js/pos.js` gained **one
  `typeof`-guarded call each and nothing else** — the Pattern Hub's rule for
  `js/pos.js`, so a build without the module behaves exactly as before.
  `embellishments.js` loads at 6 and `fabric.js` at 11, so the bare name
  resolves.
- **PLANNED AND ACTUAL NEVER OVERWRITE EACH OTHER.** `plannedSizes`/
  `plannedTotal` come from the issue, `actualSizes`/`actualTotal` from
  cutting. A floor that cut 180 against a planned 200 is something printing
  has to SEE, not a number to quietly replace. `totalQty`/`sizeBreakdown`
  remain the DISPLAY pair — actual once known, else the plan — so **all four
  existing readers of `sizeBreakdown` needed no change**.
- **Not named `cutQty`/`cutSizes` on purpose**: `cutQty` on the PO document
  is an OBJECT of per-size counts, and the same name meaning a NUMBER on a
  different collection is the sort of collision this file keeps recording.
- **SIZES ARE WHATEVER WAS CUT, and that cost nothing.** The issue records
  free-text sizes as an ARRAY (`[{size:'30',qty:80}]`); the job stores an
  OBJECT keyed by those labels. **Checked before designing anything: all
  four readers iterate the object's own keys** (`Object.entries`/
  `Object.keys`), so a denim job reads `30: 80 · 32: 120` with no reader
  touched. Only `parseSizeBreakdown` — which serves the MANUAL form's
  `"10:20:30"` string — is still XS–2XL, and that is correct for a field
  whose format is positional.
- **ONE JOB PER PO; a second issue ADDS to the plan.** A PO can be issued
  fabric twice (a second colour, a top-up). `fabricIssues` is an array, the
  planned sizes merge, and **the same gate pass arriving twice changes
  nothing** (deduped on `gpId`) — a retry must not double the plan.
- **A PO with no embellishment gets nothing, silently.** The gate is
  `po.embellishment.required`, set at PO creation; a plain garment never
  reaches the printing floor.
- **A top-up never moves `currentStage`.** Cutting finishing must not reset
  a job already in bulk printing; the stage-history line is appended at
  whatever stage the job is on.
- **Fabric carried:** per-fabric type/gsm/colour/rolls/qty (the issue's own
  `fabrics` array, so a 2-tone issue keeps its split), the rib, the gate-pass
  id, the date and the **cut master**.

**TWO BEHAVIOUR CHANGES, named rather than buried.**

1. **The PP-sample SLA clock starts EARLIER** — `addSLAEvent(...'pp_sample')`
   fires on creation, which is now the fabric issue rather than cutting
   completion. That is the point (printing prepares while cutting runs), but
   SLA numbers will shift and **Ammar's track owns that file**.
2. **Jobs already in Firestore keep their ordered-qty numbers.** Nothing
   migrates — a correction pass over existing jobs is a separate, reviewable
   job, not something to fold in silently.

**KNOWN LIMIT, stated because it would otherwise read as a promise.** The
issue screen takes free-text sizes, but `markCuttingDone` is driven by
`PO_FLOW_SIZES`, which is **alpha-only** (CLAUDE.md, Pattern Hub: "four size
axes exist and `PO_FLOW_SIZES` covers only one — deliberately left alone").
So a denim PO's job carries waist sizes in its PLAN and alpha sizes in its
ACTUAL, until that constant is widened. The display pair prefers actual, so
**a waist-sized PO shows waist until cutting-done and alpha after it.**
Widening `PO_FLOW_SIZES` is the fix and it is a cross-track change.

`tests/embellishment-jobs.test.js` (43 assertions) **drives the entry
points**, never the helpers — the `_boardsColumnForCard` lesson. Verified by
reverting each piece: restoring `po.qty`/`po.sizes` fails 3 by name,
overwriting the plan fails 2, dropping the gate-pass dedupe fails 4, making
a second issue mint a second job fails 4, and removing the embellishment
gate fails 2. **What that suite CANNOT prove is that anybody calls those
entry points**, so `tests/invariants.test.js` holds the two call sites
(present, `typeof`-guarded, handing over the payload and the actual cut) —
verified by deleting the fabric.js site (4 fail) and the pos.js guard (1).

**Nobody has issued fabric on a real screen** — the sandbox cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].

## M0 foundation fixes (10 Oct 2026)

**NOTE (16 Dec 2026): its "PO numbering" paragraph names `submitPO` as the numbering caller; `submitPO` was deleted in Phase 5 and `poCreateDraft` (js/po-flow-create.js) mints through the same `createWithNextId` / `_poFloorNow` rules.**

Four independently built and reviewed branches, integrated on
`claude/fabric-inventory-workflow-56gjli` on top of `origin/main` `f790a40`
(`CACHE_VERSION` v306 → **v307**). Owner's rule behind all of them: no
existing production data lost or rewritten. Everything below is read from the
code; none of it has been run against real Firestore.

- **PO numbering (`js/shared.js`, `js/pos.js`).** `createWithNextId({field,
  collection,idFor,build,floor})` reads `counters/main`, checks the target id is
  free and writes the counter and the document in ONE transaction, so a refused
  or offline write never spends a number and an existing PO is never
  overwritten (a reset counter used to be able to `setDoc` over `PO-001`).
  `getNextId(field,opts)` gained an optional `floor` (mints above it; with no
  `opts` it is unchanged) but still commits in its own transaction.
  `submitPO` passes `floor:await _poFloorNow()` — the highest number in
  `allPOs`, else read from the server, else refuse (a cache-only read counts as
  a failure).
- **`deletePO` / `cancelPO` (`js/pos.js`).** `deletePO` first runs
  `_poLinkedRecords` (the six `_PO_LINKS`: gatepasses, bundles, printing_jobs,
  stock_transfers, bstock_items, po_issue_requests, plus production written on
  the PO itself) and REFUSES when anything points at it or a lookup failed
  (`metadata.fromCache` counts as failed). `cancelPO` (owners and Mustafa,
  reason required) only adds fields (`poStatus:'cancelled'`, `cancelledAt/By/
  Reason`, `cancelledFromStatus/Stage`) and clears `currentStage`. Held
  rolls (25 Dec 2026): it asks once if they are all uncut; only on Yes are they put back
  (`fabReleaseForPO`, one strict transaction on live stock), otherwise they stay held and
  the cancelled PO's page has "Put held rolls back in stock". Rolls already issued are
  never touched. Cancelled POs are filtered out of the fabric
  issue picker, the embellishment job PO list and the All Active Orders list.
- **Fabric engine strict by default (`js/gatepass.js`, `_fabInvUpsert`).** A
  roll that cannot be taken or put back (not `in_stock`/`reserved` for
  `removeRollCodes`, an existing non-in-stock roll for `deleteRollCodes`, a
  restock that cannot be located) aborts the WHOLE transaction — including the
  caller's gate-pass write — with an Error whose `.code` is
  `'fabric/rolls-unavailable'` and `.rollCodes` names the rolls. The old
  skip-silently behaviour is the opt-out `tolerateMissing:true` (skipped codes
  come back in `skipped`). Other operations (release, reserve, relabel, edit,
  return, supplier-return) keep their old tolerance on purpose.
- **One restock path.** `restockRollCodes` / `restockDraws` in the engine, used
  through `_gpRestockIssue(g,opts)` and `_gpDeleteGatePass(gpId,opts)` (a
  delete request's approval goes through the same). A partly drawn roll gets
  its weight added back by finding the draw in its `consumptionLog` (entries
  stamped `gp:<id>`; older entries matched by PO and weight nearest the pass's
  time) and a `drawsRestored` marker makes a retry a no-op. `tolerateMissing`
  on these needs `_gpCanForceDelete()` (afnan, ammar, mustafa by username),
  checked inside the function, not only in the UI; `_gpDeleteGatePassOverride`
  asks first, names the rolls and logs "Gate pass deleted — rolls NOT restored".
- **`markCuttingDone` (`js/pos.js`).** The bundles, the `counters/main` bundle
  counter and the PO update are ONE `runTransaction` that re-reads the PO
  (`poCutLiveCheck`: not reserved, still at cutting — so a second call is
  refused, not repeated) and reuses bundles already on file if they match
  (`_poCutBundleSig`). `PO_CUT_GATE` is **70–130%** (was 80–120% typed inline);
  beyond it only an approved owner override (`poCutOverride`, owners and
  Mustafa, reason required) opens the gate (`poCutGateFor`), stored as
  `po.cutOverride` and written with a bell row for Mustafa in the same
  transaction. `poCutInputProblem` refuses negative, fractional, NaN, unknown
  size and zero-unit input on the button and again inside the transaction.
  Fabric deduction (`_fabInvUpsert` with `tolerateMissing:true`) runs BEFORE and
  OUTSIDE that transaction; a roll that could not be taken is recorded as
  `po.fabricConsumeFailed` and the cut still saves.
- **`ownerAdvance`** now steps through `PO_REAL_STAGE_ORDER` (cutting, bundling,
  stitching, printing, washing, qc) via `poRealNextStage`, never `STAGE_KEYS`
  (which kept the old display order and skipped or reversed stages). It judges
  `poForceAdvancePlan` again on the live document in a transaction, acts only on
  the stage the PO is at, and refuses cutting.
- **`js/prod-backup.js` (owner-only, read-only).** `pbUsersEntry()` adds a
  "Back up production data" card to the Users page; `window.pbOpen` opens it.
  Audience `_PB_USERS` = afnan, ammar (by username). Reads the 26
  `PB_COLLECTIONS` with `getDocs`, downloads one JSON file with a summary and
  per-collection fingerprints, and `pbVerifyLive()` compares a chosen file with
  live. It writes nothing (only the app's own `logActivity` row). A cache-served
  read is a failure, an unreadable collection is named, never empty. Not in the
  file: subcollections, RTDB attendance, Auth accounts, Cloudinary files. New
  script tag, `PRECACHE_URLS` entry and `?v=` tag are in place.
- **NOT verified:** nothing here was run against real Firestore, the real SDK
  or the emulator, or seen on a real screen (all suites use the harness's fake
  SDK). `prod-backup.js` has never read live data — **the first real run is the
  test, and it reports its own result.** The legacy `consumptionLog` matching
  (entries without a `gp:` stamp) is untested on production data.
- **Known open:** `tests/run.js` can exit 0 without a failure if a test awaits a
  promise that never settles (SUPERSEDED 12 Oct 2026, see "Cutting integrity…"
  below); the cutting transaction does not re-check
  per-size bundle sums against the cut (audit B16; SUPERSEDED 12 Oct 2026, same
  section); `js/fabric.js`
  `_fabRestockIssue` (registry delete) is still on the legacy restock path and
  a multi-fabric issue is not atomic (SUPERSEDED 11 Oct 2026 by wave 2, next
  section); an embellishment job is not
  closed when its PO is cancelled (SUPERSEDED 12 Oct 2026, same section as
  above); `firestore.rules` still lets any signed-in
  user write `pos`, `gatepasses` and `counters`, so every gate above is
  app-layer only.

## Cutting integrity, cancel closes jobs, runner watchdog (12 Oct 2026)

`js/pos.js`, `js/embellishments.js`, `tests/run.js`; cache v315. `firestore.rules`
untouched. No existing document is rewritten or deleted by any of it. **Checked only
by plain-node suites against an in-memory Firestore stand-in — never run on real
Firestore, the real SDK or the emulator, and nothing seen on a screen.**

- **B16 and zero-cut sizes (`poCutInputProblem`).** The bundles must add up to the
  cut EXACTLY, size by size (so also in total), and a size with 0 (or blank) cut gets
  no bundles — an empty size no longer mints a bundle number or bundle document. It
  sits at the end of `poCutInputProblem`, which `markCuttingDone` already ran on the
  live path INSIDE `runTransaction` (and on the button and the early look), so one
  check serves all three; the owner override still widens only the 70–130% gate,
  never this. Reasons are named ("Size S: the bundles add up to 30 but 50 were cut…",
  "Size M: nothing was cut (0), but 1 bundle (20 units) was entered for it…").
  Also closes a hole found while reading: a cut with NO bundles reached the counter
  write with `last=undefined` (`Math.max(cur,undefined)`). Valid input is
  byte-identical (`cutQty` keeps its 0s; bundle documents keep their keys — asserted).
  **Not covered:** a stray size key in `actualQty` outside XS–2XL is still copied into
  `cutQty` and ignored by the checks (the fixed set is the cutting screen's, audit B17).
- **`cancelPO` closes the PO's embellishment jobs.** Jobs link by `printing_jobs.poNumber
  == po.id`. A transaction cannot query, so `_poFindJobIds` looks them up first (server
  query on every spelling of the PO id + the app's in-memory list; an offline-cache
  answer counts as failed), then `runTransaction` READS the PO and each job, judges
  them on their live state and writes the PO patch (same fields as before, from the LIVE
  document, so a second owner can no longer overwrite the first cancel's
  `cancelledFrom*`) plus, on each open job, ONLY `cancelled:true, cancelledAt,
  cancelledBy, cancelledReason, cancelledFromStage, cancelledByPO` (`poCancelJobPatch`,
  pure). `currentStage`, `stageHistory`, `updatedAt` and the SLA clock are untouched.
  Jobs already `closed` or `cancelled`, or not this PO's, are skipped. One sweep after
  the commit (`_poCancelSweep`) cancels a job created between the lookup and the commit.
  **Behaviour change:** cancel now needs a connection (it was a queued `updateDoc`).
  **The window left:** a job created AFTER the sweep (another device with a stale PO list
  issuing fabric, since `_embUpsertJob` judges the PO it is handed) — `_embUpsertJob`
  now refuses a PO marked cancelled and one whose cancelled job it holds, which narrows
  but cannot close that. A failed lookup does not block the cancel: the PO is cancelled,
  the toast turns red and says the jobs could NOT be checked.
- **Job lists.** `loadPrintingData` splits `printing_jobs` into `allPrintingJobs` (live)
  and `allCancelledPrintingJobs`; every list, tab, count, the Observer tower and the SLA
  views read the first, so they stop counting cancelled jobs with one edit.
  `embMarkJobsCancelled` moves the jobs a cancel just closed out of the loaded list
  (the loader runs once a session). Cancelled jobs are not shown anywhere (no
  "cancelled" tab) — they stay in Firestore. `_poLinkMemory('job')` therefore no longer
  sees them, but `deletePO`'s server query still does, so delete stays refused.
- **`tests/run.js` watchdog.** A suite awaiting a never-settling promise used to end
  the run with exit 0 (Node exits when nothing is left to wait for). Now: the process
  `exit` hook prints `FAIL suite "<name>" never settled…` and sets exit 1 at once; a
  per-suite timer (`TEST_SUITE_TIMEOUT_MS`, default 20 minutes, unref'd) covers a hang
  that keeps the loop alive (an interval, a socket). The `all N assertions passed` /
  `N failed, M passed` lines are unchanged. `tests/run-watchdog.test.js` runs the real
  runner as a child process against fake suites.
- **Tests:** `tests/po-cutting.test.js` (+31, section B16), new
  `tests/po-cancel-jobs.test.js` (60), new `tests/run-watchdog.test.js` (15). Each
  guard was reverted once and caught by a named assertion: the sum check, the zero-cut
  rule, the check inside the transaction, the jobs write in the cancel transaction, the
  sweep, the closed-job skip, the already-cancelled skip, the job-belongs-to-PO check,
  the live already-cancelled check, trusting a cache answer, the loader filter, the
  `_embUpsertJob` guard, the in-memory move, the runner's exit hook and its timer.
- **NOT verified:** any real Firestore/SDK behaviour (transaction contention, a
  `tx.get` of a deleted job, the `poNumber` equality query's index — it is a single-field
  query, so the automatic index serves it, read from `firestore.indexes.json`, not from
  the Console); the real shape of existing `printing_jobs` (jobs are matched on
  `poNumber`, read from `_embCreateJob`, not seen on live data — a hand-made job with a
  different spelling would be missed by the query and caught only if it is in memory); a
  real screen; whether closing a job should also stop its SLA events (`sla_events` are
  not touched).

## Fabric wave 2 (11 Oct 2026)

Wave 2 is commit `8fdd199` (verified: `git show --stat`); wave 2b (the leftovers
below) is the commit after it on `claude/fabric-inventory-workflow-56gjli`. Owner's
rule: no existing production data lost or rewritten. **Everything here was checked
ONLY by plain-node suites against an in-memory Firestore stand-in with real
transaction semantics — NOT against real Firestore, the real SDK or the emulator,
and nothing was seen on a screen. How any of it behaves live is hypothesis.**

- **One atomic multi-bucket issue (wave 2; verified, `tests/fabric-wave2` §1).**
  `_fabInvUpsert(...,moreBuckets)` (`js/gatepass.js`) takes every fabric's rolls, the
  matching rib and the gate pass in ONE transaction; a roll gone from any bucket
  aborts all and one `fabric/rolls-unavailable` error names every such roll.
- **One restock path (verified, §2).** Registry delete (one and all) goes through
  `_gpDeleteGatePass` -> `_gpRestockIssue`; `_fabRestockIssue` is gone; a failed
  restock deletes nothing, a retry restores once.
- **The GP number is minted INSIDE the issue transaction (wave 2b; verified, §6 and
  `tests/gatepass-engine`).** `mintNextIdInTx` (`js/shared.js`) is the in-transaction
  half of `createWithNextId` (which now calls it; `tests/po-numbering` unchanged).
  `_fabInvUpsert({mintDoc})` writes counter + pass in the same commit as the roll
  takes, `sourceId`/`note` follow the minted id, result has `minted`. `_gpFloorNow()`
  floors at the highest GP on file (server list when none loaded; cache-only refuses,
  like `_poFloorNow`). Used by `submitFabricIssue` and `submitGP` (fabric and, via
  `createWithNextId`, non-fabric). A refused issue, failed commit or taken id leaves
  `counters/main` byte-identical. Each piece was reverted once and caught by name.
- **SUPERSEDED 12 Oct 2026 (next section): fixed.** ~~**NOT fixed, same burn shape (hypothesis, from reading):** `getNextId` before the
  write for Fabric In (`fabricin`, FAB-), returns (RET-, `setDoc` then `updateDoc`),
  stock transfer (STN-) and B-stock carton (CTN-). Different write shapes, not the
  small same change.~~
- **`_fabUnitNorm` is read-only (verified, §3 and §7).** Metres -> `m`, blank -> `kg`;
  stored units are never rewritten. `js/gatepass.js` loads first, so `_gpUnitNorm`
  calls it at runtime with an inline fallback; used by the pass edit label/totals,
  the legacy PDF "Total Length", the outward picker (it hid `m` buckets from a metres
  pass) and the sale note. The print engine prints the stored unit ("30 m"); its
  "Weight" header is unchanged. Hypothesis from reading: a returned load passes the
  PASS's unit to the engine, so a `meters` pass into an `m` bucket would rename it.
- **`_fabToday()`** is the PKT day for every date `js/fabric.js` writes. **Receipt
  delete refuses** issued, reserved or partly used rolls (`refusePartlyUsed`), naming
  them, on page data and again on live data in the transaction (§5); **no override
  exists for a receipt delete** (the "anyway" is for an issue's restock only).
- **No "Delete all" on the Fabric Issue Registry (removed 25 Dec 2026):** issues are
  deleted one at a time (`fabRegDeleteOne`).
- **Known open:** ~~`dashboard totals in js/embellishments.js (allPOs.length) still
  count cancelled POs` (verified by grep: line 4331, `total=allPOs.length`)~~ —
  **fixed 12 Oct 2026, next section.**

## Number burn, the four remaining flows (12 Oct 2026)

Same bug shape as the gate-pass fix above, same cure: the counter read, the
"id is free" check and the document(s) commit in ONE transaction, floored at the
highest number already on file. **Verified only by plain-node suites against an in-memory
Firestore stand-in with real transaction semantics (`tests/number-burn.test.js`). NONE of
it was run against real Firestore, the real SDK or the emulator, and nothing was seen on a
screen — how it behaves live is hypothesis.** `firestore.rules` is unchanged.

- **Fabric In (`FAB-`, `submitFabricIn`, `js/fabric.js`).** The receipt, the inventory, the
  movement and the counter are one `_fabInvUpsert` transaction with `mintDoc`
  (`field:'fabricin'`); `sourceId` and each roll's `sourceFabId` are the minted id.
  Floor: `_fabInFloorNow()` (highest `allFabricIn` id, else the server list). **Found by the
  new test on the OLD code: with a lagging counter the old flow OVERWROTE an existing
  receipt** (its write had no existence check). **Not fixed, same shape,
  a different counter:** `_allocFabLot` reserves the lot (`fablot_<BASECODE>` in
  `counters/main`) in its own transaction first, so a failed receipt still burns a LOT number
  (`…-02` skipped). The floor check now runs before the lot reservation, so a list that
  cannot be trusted burns neither.
- **Returns (`RET-`, `submitReturn`, `js/gatepass.js`).** The return document and the gate
  pass update (`returnedQty`, `returnStatus`, `expectReturn`, `closedAt`) are one
  transaction (`createWithNextId` with the new `reads`/`writes` hooks; the pass is read in the
  transaction, and a pass that is gone refuses the whole return). Before: `getNextId`, then
  `setDoc`, then `updateDoc` — a failed update left a return on file against a pass that
  never recorded it. Floor: `_gpRetFloorNow()`. The fabric re-add for a process pass is still
  a separate step after the commit with its own "Return saved, but stock re-add failed"
  message (the return stands; not changed). **Known, unchanged:** `cumulative`/`status` are
  computed from this page's list, so two phones returning the same pass at once still race.
- **Stock transfer (`STN-`, `bookTransfer`, `js/production.js`).** The `stock_transfers`
  document and the PO's `stockTransfers` append are one transaction. **One deliberate
  difference from the old code:** the PO is read in the transaction and the new entries are
  appended to what the PO holds NOW, not to this page's older copy (the old `updateDoc`
  overwrote the whole array, so a transfer booked on another phone was lost). The produced
  entries and document are byte-identical. Floor: `_stnFloorNow()` — the highest `transferId`
  on the loaded POs, else the `stock_transfers` server list.
- **B-stock carton (`CTN-`, `bstockAssign`, `js/production.js`).** Boxing into a NEW carton
  writes the carton and the first item in one transaction; boxing into an existing carton
  mints nothing and is unchanged. Floor: `_ctnFloorNow()` — highest `CTN-` id or `no`
  (a transferred carton counts), else the server list.
- **Shared pieces (`js/shared.js`).** `createWithNextId` gained two optional hooks,
  `reads(tx)` (extra reads, run after the counter/id reads and before any write) and
  `writes(tx,{n,id,record,pre})` (the caller's other writes, same transaction); with neither
  it is unchanged. `numberFloorNow({collection,loaded,numberOf,what,also})` is the shared
  floor rule (something loaded → its highest; nothing loaded → the server list; a failed or
  cache-only read refuses BEFORE any write: "Reload the page first. Nothing was saved.").
  `tests/mint-helper.js` installs both (and `getNextId`).
- **Golden shapes.** `tests/fixtures/number-burn-golden.json` is the full store after one
  good run of each flow, captured from the UNCHANGED code (`NB_WRITE_GOLDEN=1` rewrites it —
  only do that against code you trust); the test compares byte for byte.
- **Small fixes in the same change.** The gate-pass fabric table's last column head is
  `Length` when every row is in metres (any spelling), `Weight / Length` when mixed, `Weight`
  otherwise (`js/print-engine.js`; `tests/gatepass-print.test.js`). The dashboard's Total
  POs and Today figures leave out `poStatus==='cancelled'` (`js/embellishments.js`;
  `tests/po-numbering.test.js`).
- **NOT verified:** any real Firestore behaviour (the stand-in applies a transaction's
  writes all-or-nothing, which is what the SDK documents; contention retries were not
  exercised here); a real phone; the print change on paper (a recording fake jsPDF only);
  that `bstock_cartons` / `stock_transfers` / `returns` / `fabricin` list reads succeed for
  every role that books these (read from `firestore.rules`: all `signedIn()`).

## Issue Registry — the cut-date filter (Sept 2026)

`Fabric Inventory → Issue Registry` (`renderFabricIssueRegistry()` in `js/fabric.js`;
the second copy, a tab of the PO Registry, was removed on 27 Dec 2026). Afnan asked for a date filter "so it is easy to assess
what got cut on what date". Presets All / Today / Yesterday / Last 7 days /
This month / Custom, the same shape as Monitor's `_monitorFilter`.

- **It filters on `g.date` — the same string the card prints — not on `ts`.**
  `ts` is the creation time; `date` is the cut date, and Edit can change it.
  Filtering on the displayed value is what makes the filter incapable of
  disagreeing with what is on screen. A record with no `date` falls back to
  its `ts` day (`_fabRegDayOf`); one with neither is excluded from a bounded
  range — it cannot be *proved* to sit in it — but is never hidden from All.
- **Bounds are inclusive YYYY-MM-DD strings compared as strings**
  (`_fabRegDateBounds`), so there is no Date maths per row. `_fabRegDayStr`
  builds a **local** day; `toISOString()` is UTC and in PKT (UTC+5) names the
  previous day before 5am.
- **Default is All, not Today.** This is a historical record, not a feed —
  opening onto an empty page most mornings reads as broken.
- **The stat tiles follow the ACTIVE filters** (`_fabRegStatsHTML`, repainted
  by `_fabRegRepaint` on every filter change, not on paging). Headline totals
  that still counted every issue ever cut would answer the wrong question,
  which is the whole reason the filter exists. The caption under them says
  what is being counted ("2 of 167 issues · Today").
- **`_fabRegFiltered()` sorts by DAY first, then `ts` within the day.**
  `_fabIssueRecords()` sorts on `ts` alone, so an entry whose date was
  corrected in Edit sits away from its own day and the list grows a **second
  header for a day it already showed**, each claiming the full day's totals.
  Grouping by day is only coherent if the order is by day. Undated rows
  (`''`) sort last.
- **A day header carries the whole filtered day's roll-up, not the page's
  slice** — "what got cut on the 14th" is a property of the day, not of where
  the pagination fell. Weight is **split by unit** (kg / meters); adding the
  two would be a made-up number.
- **Export Excel exports what is on screen**, filters included, with the
  range in the filename and the toast. A date filter you then had to re-apply
  in Excel would defeat the point of picking one.
- `tests/fabric.test.js` covers all of it (verified both ways: reverting the
  day sort fails the one-header-per-day check, reverting the stats scope
  fails four more). `tests/smoke-layout.js` gained a fragment for the filter
  bar and day headers — same justify-between label/number row that crushed
  the Profile directory's names to 0px.
- **The probe now skips `<option>`/`<optgroup>`.** Chromium never lays them
  out, so every option in a fragment reported as zero-size invisible text —
  a false positive that would block any fragment containing a dropdown. It
  is an **array**, not a comma-joined string: `'OPTION,OPTGROUP'.indexOf('P')`
  is 1, which would silently exempt every `<p>` in the app.

### Cutting masters beyond Hassan and Alam (Sept 2026)

Afnan, with the Issue fabric form's Cutting master dropdown circled: *"logic
to add other master names as well and the will be implemented in the pdf as
well, masters other than Alam and Hassan."* The dropdown was two hardcoded
`<option>`s in two places (the issue form and the registry's Edit form), and
**no PDF printed the cutting master at all**.

- **THE LIST IS DERIVED, NEVER STORED** (`_fabCutMasters`, `js/fabric.js`):
  Hassan and Alam first, then every `cutMaster` already on a fabric issue
  (`_fabIssueRecords()` — `allPasses` is loaded whole, no limit), then any
  name added this session, A–Z, matched **case-insensitively** so `alam`
  selects Alam rather than minting a twin. **"+ Add cutting master…"** is the
  last option: a name is typed, added and selected, and it joins the list for
  everyone **the moment an issue is saved under it**. The Store Accounts
  runner rule. **A stored list was ruled out on purpose:** `settings/*` is
  `isOwner()`-write, and Mustafa (manager) and Uzaib (viewer) are the people
  who issue fabric — a settings doc would have refused them until a rules
  change was published. No `firestore.rules` change, no republish. **Known
  limit:** a name added and never used for an issue does not survive a
  reload (it has cut nothing yet), and a master who leaves stays on the list
  while any issue names them — correcting a typo'd name in Edit removes it.
- **A LIVE BUG FIXED WITH IT:** the Edit form offered only Hassan and Alam,
  so saving an edit on an issue cut by anyone else **silently wrote
  `cutMaster:''`**. `_fabCutMasterOptions(selected)` always offers the
  current value, even one on no record. `_fabCutMasterValue` is the one
  reader both saves use, and it never saves the `__new` sentinel.
- The registry search matches the cutting master too.
- **The PDF is the fabric-issue GATE PASS** (Gate Pass registry → ⬇ PDF →
  `generateGPPdf` → the engine's `gate-pass` variant) — a fabric issue IS a
  gate pass. **Cutting master takes the Purpose row's place** when there is
  no purpose, which is always true of an issue (its payload has no purpose
  field, so that row only ever printed "—"). **A ninth row was tried first
  and MEASURED to push a single-fabric issue's signature blocks onto a second
  page** (gate-guard box at y=765 of 806 → page 2). With both fields both
  print; a pass with no master prints exactly as before. The legacy
  (`__usePrintEngine=false`) fallback follows the same rule.
- **Not touched: Pattern Hub's `_PTN_TRACERS`** (`js/patterns.js`, removed 26 Dec 2026,
  "Traced by") — also Hassan and Alam, but a different job (tracing a
  pattern, not cutting a PO) with its own hardcoded list.

`tests/fabric.test.js` drives it (+29): verified by reverting the Edit form
to two options, making the dedupe case-sensitive, saving `__new`, adding the
PDF row as a ninth row (`got 2, expected 1` pages) and dropping the search
field — each fails by name. **Nobody has picked a new master or printed the
PDF on a real screen** — the sandbox cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].

**Fabric out (Dec 2026):** `_fabIssueRecords` leaves out rows with a `gpReason` and no `fabrics` (a gate pass took the cloth out for dyeing, sale or back to vendor), the same rule as `js/ph-mod-cutting.js`.

## Store stock and PO trims (25 Dec 2026)

`js/store.js`. Tests: `tests/store-stock.test.js` (two people on one database), `tests/store-po-trim-sized.test.js`, `tests/trims.test.js`.

- **Every issue and receipt is one transaction** (`_storeStockTx`): it reads the items as they are now, then saves the stock, the movements and the
  request together or not at all. The page's own copy of an item is never written back. Used by `submitReceive`, `submitIssueManual`, `submitPoIssue` and
  the trims of a PO (`trpMove`, docs/claude/po-trims.md). `_storeOnce` lets one save run at a time, so a double press counts once.
- If there is less stock now than was asked for, nothing is issued and the message says how many are left.
- Stock keeps its decimals (`_storeNum`), also on the item form. A receipt of less than 0 is refused; corrections are made on the item in Inventory.
- **A PO's trims go out in one place.** A PO with an issue request is issued from the request; "Issue against PO" reads the request, shows its amounts
  (counted when the PO was made, not the trims of today) and opens it. It still issues a PO that has no request; if the product's trims changed since that PO
  was made it says what they were and ticks nothing. Extra pieces: Manual issue.
- A cancelled PO's request is not listed and is refused on the live PO.
- **Editing an item** (`_storeItemWrite`, `_storeItemEdited`) saves only the fields the person changed, on the record as it is now. Stock is touched
  only when stock was typed, per size, and refused when that stock moved since the form opened. A new code takes the live record with it in one step.
- A purchase in Store Accounts adds to the stock read at that moment (`_acctFreshItem`), also for a new purchase; sizes keep their decimals.
- What is open is read from the lines (`_pirOpen`), not from the saved `status`. An approved edit works on the request as it is now, sets the
  status again, and can be approved once. Quantities in edits are 1 or more.

## Fabric issues, a finished cut and the report (25 Dec 2026)

- **Deleting an issue of a PO that is already cut** (`_gpIssueCut` in `js/gatepass.js`, checked inside `_gpDeleteGatePass`, so on every way to
  delete): refused for a running PO on the new flow; for an older or cancelled PO it asks if the fabric is really still whole and uncut (Issue
  Registry only), and the answer is logged. Editing an issue so that it no longer matches the PO's cut asks first.
- **Reports: "Fabric used per PO"** (`_fabUsedByPO`) replaces "Per-PO wastage", which showed whole rolls that were cut as "returned". Used = issued
  less what came back into stock. The waste of a cut is not recorded anywhere, so no waste is shown. Kilos and metres are never added up.
- Fabric In refuses a roll of 0 or less.

## Embellishment jobs: recipe, counts, bill, close (25 Dec 2026)

- **A job's recipe** is asked through `_embJobRecipe(j)`: the linked one when locked, else a locked one with the same article code, else the linked one, else any (never archived) with the code. `_embRecipeWarning(j)` is the warning NOW; the saved `recipeWarning` only says "look again".
- **Sample approval** (`approvePP`) of a job saved with a warning reads the recipes again from the server, and with a locked recipe saves `recipeId`, `recipeWarning:''`, and rate/tier/process on a job the system made (a job made by hand keeps its typed rate and process). `ppMode` (who may approve) is never changed. Only a LOCKED recipe opens the gate; a recipe approved from a floor draft is `active`, so its page now shows the Lock button too.
- **Counts**: whole numbers of 0 or more (`_embWhole`). Printed above the pieces CUT (`actualTotal`) is refused, above a plan only asks; damaged is at most printed; clear + minor + rework + rejected is at most the job.
- **One QC report and one bill per job**: `qc_reports/final_<jobId>` and `printing_billing/final_<jobId>`, written with the job in one transaction. A second one is refused. Jobs from before have random ids and are found by `qcReportId`.
- `_embOnce(key, fn)` ignores a second press while a save is running (job, recipe, draft, printing, QC, close).
- After stitching (`final_qc_post_stitch`) QC, a manager or an owner closes the job (`closeEmbJob`).
- A recipe with two kinds of work (print + embroidery) still makes ONE automatic job; the job card names the kind with no job, and it is made by hand. Cutting numbers go to the job the system made.
- "+ New Recipe" goes through `openNewRecipe()`, which lets go of the last recipe opened.
- My Work asks for the HRM data at most once a minute, so a failed load cannot redraw for ever.
- A withhold approved in the Control Tower is saved on the job's bill in the same transaction (`monetaryWithhold`, `netPayable`), or taken into the bill when it is made later. A bill that is already approved is not changed. Approve and Dispute start only from `ready` (`_embBillFromReady`).
- The Store's "back in stock" notice (`_checkShortfallsOnReceive`) counts each request line once, with what it still needs; the `po_shortfalls` records themselves are never closed.
