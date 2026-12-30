# firestore.rules annotations

Comment blocks (3+ lines) removed from firestore.rules on 19 Dec 2026 to keep the file well under the Console's size limit. Each entry: the first line (still in the file) and the code line that followed. Comment-only change; rule logic untouched. Full originals also in git at 23942d8. Non-ASCII was normalised in the file (box-drawing -> '-' / '=', em dash -> '--'); entries below keep the original characters. Two transition-table blocks that tests parse (Cut job transitions, QC transitions) were kept in the file.

### // Groovy Operations — Firestore security rules
before: ``

```
// Groovy Operations — Firestore security rules
// Mirror of what's published in the Firebase Console for the
// `groovy-gatepass` project. Update both in lockstep when changing.
//
// Auth model:
//   Owners   : afnan@groovy.op, ammar@groovy.op
//   Managers : mustafa@groovy.op, arfat@groovy.op
//   All other accounts created by setup are workers/store/viewer.
//
// Most operational tables are open to any signed-in user (matches the
// app's runtime expectations). HRM and payroll are tightened.
```

### // THE QA IDENTITY (26 Sept 2026). claude@groovy.op is not a person: it
before: `function isQa() {`

```
    // THE QA IDENTITY (26 Sept 2026). claude@groovy.op is not a person: it
    // is the account Claude Code's test harness signs in as, so subagents
    // can drive the real platform. It is contained HERE, not in the app:
    //   · signedIn() EXCLUDES it, so every collection this file opens to
    //     "any signed-in user" -- POs, gate passes, HRM, the store, bug
    //     reports, notes -- stays shut to it without a clause each.
    //   · authed() is "anyone signed in, QA included", used only where the
    //     Board and Mood Boards need QA to READ: user_profiles, mood_boards
    //     and the Board's own collections (through isBoardUser()).
    //   · Every WRITE it makes is fenced: board_lists it admins alone
    //     (memberUids == [its uid], qa: true, immutable), board_items in
    //     those lists, assigned to nobody but itself; comments and activity
    //     only on items it owns; hrm_notifications only for itself; Mood
    //     Boards only its own PRIVATE boards, shared with nobody.
    // Mirror: USER_DEFS / BOARD_USERS / QA_ROLE in js/auth.js;
    // tests/rules-emulator-board.js runs every fence in the emulator.
    // Pinned by BOTH identifiers (29 Sept 2026): the account's email AND its
    // Firebase uid, so either one confines it. A sign-in whose token lacks
    // the email claim (a custom-token / passkey sign-in may) is still QA by
    // uid. Mirror: QA_UID in tools/qa-probe.js checks the two agree.
```

### // PROJECT DENIM EXTERNAL LOGINS (Phase 6, Dec 2026): Babar's master login, the accounts login and the restock login are PEOPLE OUTSIDE GROOVY. Like QA they are
before: `function isDenimExternal() {`

```
    // PROJECT DENIM EXTERNAL LOGINS (Phase 6, Dec 2026): Babar's master login, the accounts login and the restock login are PEOPLE OUTSIDE GROOVY. Like QA they are
    // excluded from signedIn(), so every collection the app opens to "any signed-in user" (shopify_orders, postex_orders, payslips, ...) stays shut to them; they are
    // granted back ONLY the project_denim_* documents below. get('email','') so a token with no email claim is simply not one of them (and not signedIn-excluded either:
    // such a token cannot be a Denim login). The list is the single table PDV2RL_TABLE in js/pdv2-roles.js (tests/project-denim-roles.test.js holds the two equal).
```

### // QA READS EVERYTHING (29 Sept 2026, Afnan's decision). Every read rule
before: `function isQaRead() { return isQa() && request.method in ['get', 'list']; }`

```
    // QA READS EVERYTHING (29 Sept 2026, Afnan's decision). Every read rule
    // below is 'isQaRead() || <its own condition>', so the harness can read
    // any document a rule lets ANY role read, role-gated and owner-only
    // included. Collections with no match block (the token store,
    // the credential collections) stay denied to everyone. WRITES are not
    // touched by this: signedIn() still excludes QA, and its few write
    // clauses stay fenced. tests/qa-read-guard.test.js fails if a read rule is
    // added that does not go through this helper.
```

### // Explicit per-person grants (Sept 2026) — deliberately NOT role-wide.
before: `function isMustafa() {`

```
    // Explicit per-person grants (Sept 2026) — deliberately NOT role-wide.
    // Mustafa personally gets fabric delete, loan write and payslip write;
    // Arfat (also role='manager') does NOT. Mirror in js/hrm.js and
    // js/fabric.js (_canManageLoans, _canManagePayslips, _fabCanDelete).
```

### // Pattern Hub (Sept 2026). Owners + Mustafa, by person — never
before: `function isPatternAdmin() { return isOwner() || isMustafa(); }`

```
    // Pattern Hub (Sept 2026). Owners + Mustafa, by person — never
    // isManager(), which would hand Arfat the registry too. Mirror in
    // js/patterns.js _canManagePatterns() / _PATTERN_HUB_USERS.
```

### // Cutting (Uzaib) reads the Pattern Hub and acknowledges a revision
before: `function isPatternCutting() { return signedIn() && userEmail() == 'uzaib@groovy.op'; }`

```
    // Cutting (Uzaib) reads the Pattern Hub and acknowledges a revision
    // notice — nothing else. Mirror in js/patterns.js
    // _PATTERN_CUTTING_USERS.
```

### // The Board (Sept 2026). Mirrors BOARD_USERS / BOARD_OWNERS in
before: `function isBoardUser() {`

```
    // The Board (Sept 2026). Mirrors BOARD_USERS / BOARD_OWNERS in
    // js/auth.js BY EMAIL; tests/theboard.test.js fails if the two lists
    // ever disagree. isBoardOwner() is NOT the app's `owner` role -- it is
    // who may override a lock, manage access and run the seed. Same two
    // people today, kept separate so that stays a decision.
    // authed(), not signedIn(): the QA harness is a Board MEMBER (never an
    // owner), and every write below fences it separately.
```

### // Is the caller the admin of this list? Used by the item update rule so
before: `function tbListAdmin(listId) {`

```
    // Is the caller the admin of this list? Used by the item update rule so
    // a list admin can edit work they did not create. Guarded on the id
    // being a real string, because an item with listId == null must not
    // build a get() path ending in `null`.
```

### // QA fences. A QA list is one the harness admins ALONE and that carries
before: `function tbQaList(listId) {`

```
    // QA fences. A QA list is one the harness admins ALONE and that carries
    // qa: true; a QA item lives in one. `qa` is set at create and never
    // changes, and nobody but QA may set it -- so a real list can never be
    // hidden from the people on it.
```

### // Can the caller read the parent item? A comment or an activity row on
before: `function tbCanReadItem(itemId) {`

```
    // Can the caller read the parent item? A comment or an activity row on
    // a private item must be no more readable than the item itself -- the
    // same get()-the-parent rule the mood_boards sub-collections use.
```

### // THE LOCK (26 Sept 2026, session 2 -- run in the emulator,
before: `function tbLockOk() {`

```
    // THE LOCK (26 Sept 2026, session 2 -- run in the emulator,
    // tests/rules-emulator-board.js). On a LOCKED item only the locker or a
    // Board owner may touch `date`, `dueAt`, `locked` or `lockedBy`;
    // everyone else on the item edits the rest freely. On an UNLOCKED item,
    // locking it names the caller. The rule this replaces let a member
    // re-point `lockedBy` at themselves (or just set `locked` false) and
    // then move the date -- and refused a locker who is not a Board owner
    // their own unlock, since it only let `lockedBy` change TO the caller.
```

### // Store Accounts correction tools (23 Sept 2026; Ammar added 25 Sept):
before: `function isAcctSuper() { return signedIn() && userEmail() in ['afnan@groovy.op','ammar@groovy.op']; `

```
    // Store Accounts correction tools (23 Sept 2026; Ammar added 25 Sept):
    // Afnan and Ammar may edit an entry in place, delete one, delete a vendor,
    // reopen a closed month or reset the module. By person, never isOwner().
    // Mirror in js/store-accounts.js _ACCT_SUPER_USERS / _acctIsSuper().
```

### // Warehouse sales ("accounts level 2", Sept 2026): Umair records the
before: `function isWhSales() { return isOwner() || (signedIn() && userEmail() == 'umair@groovy.op'); }`

```
    // Warehouse sales ("accounts level 2", Sept 2026): Umair records the
    // customer purchases at the warehouse; owners review. By person, never a
    // role. Mirror in js/warehouse-sales.js _WHS_USERS / whsCanView().
```

### // Payroll Phase D (Dec 2026): the FULFILMENT account (Umair, the warehouse
before: `function isFulfil() { return signedIn() && request.auth.token.get('email', '') == 'umair@groovy.op';`

```
    // Payroll Phase D (Dec 2026): the FULFILMENT account (Umair, the warehouse
    // manager) -- every USER_DEFS entry with role 'fulfillment' (js/auth.js).
    // Rules cannot read USER_DEFS, so it is mirrored by email, like isWhSales().
    // It records employee purchases and confirms their stock in the ERP, reads
    // the staff directory, and -- since Phase D -- can NOT read employees or
    // payslips (they carry salary, CNIC and bank details). Mirror in
    // js/purchases.js _PBUY_USERS / _PBUY_ERP_USERS (tests/purchases.test.js).
    // The email is read with get() on purpose: this helper is also used NEGATED (employees and
    // payslips reads were `signedIn() && !isFulfil()` until 17 Dec 2026), and a sign-in whose token has no email claim
    // (a custom-token / passkey sign-in may) must stay exactly as it was before Phase D -- able to
    // read. userEmail() would be an evaluation error there, and an error under `!` denies.
```

### // Production Ops data layer (12 Oct 2026). By username -> email, never by role.
before: `function isProdOps() { return signedIn() && userEmail() in ['afnan@groovy.op','ammar@groovy.op','mus`

```
    // Production Ops data layer (12 Oct 2026). By username -> email, never by role.
    //   isProdOps()        the whole audience: afnan, ammar, mustafa and uzaib (Kashif,
    //                      the cutting incharge) -- drafts, cut jobs, the PO history rows.
    //   isProdOpsManager() afnan, ammar, mustafa -- masters, standards, settings.
    // Mirror: js/ph-data.js _PH_USERS / _PH_MANAGE_USERS; tests/ph-data.test.js
    // fails if the lists differ. Nothing here lets anyone but the people named
    // write to the NEW collections; the existing pos / gatepasses / counters rules
    // are untouched (pos only gains a history sub-collection, below).
```

### // ── PO flow redesign, Phase 4 (flow:2 purchase orders; DRAFT, needs a Console republish) ──────────────────────────
before: `function pofKashif() { return signedIn() && request.auth.token.get('email', '') == 'uzaib@groovy.op'`

```
    // ── PO flow redesign, Phase 4 (flow:2 purchase orders; DRAFT, needs a Console republish) ──────────────────────────
    // A flow:2 PO is created as a DRAFT by a manager, filled in by Kashif (uzaib) on the PO itself (cutEntry), and made live by
    // Kashif in ONE commit (js/po-entry.js poeMakeLive: the gate pass, the stock, the bundles and this document).
    // THE ONE PLACE TO ADJUST when js/po-entry.js changes what it writes: the three pof*Keys() lists just below.
    // tests/rules-emulator-poflow.js reads them back out of this file and replays the app's own writer against them.
    // What these rules CANNOT say (no loops or sums in the rules language): that the entry is COMPLETE, that the gate pass
    // minted in the same commit matches it, that cutQty adds up to the bundles, that the rolls were held for this PO. Those
    // stay in the app's transaction (poeMakeLive). Kashif is trusted to write his own entry keys and the make-live set; a
    // modified client of his could write odd values there, but nothing outside that set.
```

### // What the make-live commit writes besides cutEntry.committed* (poCutTxPlan + poeMakeLive's extraPo). Nobody else may
before: `function pofCutKeys() { return ['currentStage','stages','cutQty','cutBySize','cutBy','cutAt','cutDat`

```
    // What the make-live commit writes besides cutEntry.committed* (poCutTxPlan + poeMakeLive's extraPo). Nobody else may
    // write these on a flow:2 PO before it is live.
    // (cutOverride is NOT in this list: a manager approves a cut variance on an in-progress PO, and the make-live commit may
    // add cutOverride.usedAt; it is added to the make-live set in pofLiveOk.)
```

### // QC Department Phase 5: make-live lands the PO straight at 'qc' and nowhere else (js/po-entry.js poeMakeLive passes
before: `&& request.resource.data.get('currentStage', '') == 'qc'`

```
        // QC Department Phase 5: make-live lands the PO straight at 'qc' and nowhere else (js/po-entry.js poeMakeLive passes
        // nextStage:'qc'). Phase 0 also accepted 'bundling' for an older cached client; that is gone. A made-live PO that is
        // ALREADY stored at 'bundling' (made live before Phase 1) is not judged here (this clause needs !pofIsLive): its heal to
        // 'qc' by the QC people goes through pofGeneralOk.
```

### // Kashif cutting a LEGACY PO (no `flow` key) with the classic "Mark Cutting Done" button. uzaib is the only account with
before: `function pofLegacyCutOk() {`

```
    // Kashif cutting a LEGACY PO (no `flow` key) with the classic "Mark Cutting Done" button. uzaib is the only account with
    // stages:['cutting'] (js/auth.js), and js/pos.js markCuttingDone -> poCutCommit -> poCutTxPlan writes the PO with exactly this
    // key set (read from the code and captured with a recorder; tests/rules-emulator-poflow.js replays the real writer):
    //   always   currentStage (cutting -> bundling), cutQty, cutBySize, cutBy, cutAt, cutDate, bundleIds, totalWeight, avgPerUnit,
    //            stages.cutting.done / doneAt / doneBy
    //   when set totalRoll, fabricConsumed, fabricConsumeFailed, cutOverride.usedAt / actualTotal / pct
    // Only for a PO that is waiting to be cut: the same gate js/pos.js poCutLiveCheck applies (in production or no status, at cutting,
    // cutting not done), and not yet cut (no cutAt). A legacy PO that already has a cut, or one at any other stage, is not his.
```

### // pos/{id}/history row limits (13 Oct 2026). `at` orders the history (newest first), so it
before: `function phHistoryShapeOk(d) {`

```
    // pos/{id}/history row limits (13 Oct 2026). `at` orders the history (newest first), so it
    // must be a positive whole number of milliseconds within two days of the server clock: a
    // forged far-future `at` would otherwise sit at the top of every PO's history for good.
    // (The same precedent as the Master Accounts audit rows, with a wider window. A device clock
    // more than two days wrong has its history rows refused.) Callers check `is number` and
    // `data is map` first; the default arguments keep an absent optional field passing.
```

### // PO flow redesign Phase 4 (draft). The old rule was `allow write: if signedIn()`; it is split so that:
before: `allow create: if signedIn() && !pofKashif()`

```
      // PO flow redesign Phase 4 (draft). The old rule was `allow write: if signedIn()`; it is split so that:
      //  create  legacy shape (no `flow` key): unchanged, any signed-in user EXCEPT Kashif; flow:2: a manager, as a draft.
      //  update  `flow` can never be added, removed or changed. Kashif: only the entry save and make-live (functions above)
      //          and a printLog append. Everyone else signed in: as before, but never the entry keys, and a flow:2 PO that
      //          is not live yet cannot have its cut / stage fields written (only a manager may cancel it).
      //  delete  was any signed-in user; now owners and Mustafa (what _poCanDelete already says).
```

### // Production Ops (12 Oct 2026): the append-only history of one PO. A NEW
before: `match /history/{row} {`

```
      // Production Ops (12 Oct 2026): the append-only history of one PO. A NEW
      // sub-collection -- the pos document above is not changed by it. A row is
      // created by the Production Ops team in their own name, only for a PO that
      // exists once the write lands (existsAfter, so a PO and its first row may
      // be written together), and is never edited or deleted (like
      // fabric_movements). tests/rules-emulator-ph.js runs it in the emulator.
```

### // Fabric: any signed-in user may read, add (receipts) and update (QC,
before: `match /fabricin/{doc} {`

```
    // Fabric: any signed-in user may read, add (receipts) and update (QC,
    // issue/return adjust inventory + movements). DELETE is OWNERS + Mustafa
    // by name (Sept 2026 grant) — no other manager, no worker, so no other
    // account, nor a bug running under their credentials, can wipe fabric
    // records. Everyone else still requests deletion via the in-app
    // approval flow, approved by an owner.
```

### // Movement ledger = the immutable audit base for Reports/Log. Any signed-in
before: `match /fabric_movements/{doc} {`

```
    // Movement ledger = the immutable audit base for Reports/Log. Any signed-in
    // user may APPEND a movement, but no one (not even owners) may edit or
    // delete one — the record can never be altered or removed.
```

### // Edit/delete approval requests for gatepasses/returns/fabricin.
before: `match /gatepass_edit_requests/{doc} {`

```
    // Edit/delete approval requests for gatepasses/returns/fabricin.
    // Any signed-in user can read (so they can see their own pending state)
    // and create requests; approval/rejection is gated to OM at the app layer.
```

### // Counters (17 Dec 2026): the one document `main`, written inside transactions by many roles (PO / gate pass / return /
before: `function ctrNoRegress() {`

```
    // Counters (17 Dec 2026): the one document `main`, written inside transactions by many roles (PO / gate pass / return /
    // bundle / pattern / fabric-in / transfer / carton numbers and the fablot_* lot counters). A key may not be dropped and
    // none of the known numeric counters may go DOWN (a lower number would re-issue a PO or gate pass number); the dynamic
    // fablot_* keys cannot be checked (the rules language cannot loop over keys). Nobody deletes it.
```

### // Custom products added from the New PO form (name + assigned code),
before: `match /products/{doc}             { allow read: if isQaRead() || signedIn(); allow write: if signedI`

```
    // Custom products added from the New PO form (name + assigned code),
    // merged with the static PRODUCT_CATALOG at runtime. Any signed-in user
    // may read and create; edits/deletes are open (managed at the app layer).
```

### // Daily fulfilment performance (dispatch & returns) — one doc per day.
before: `match /fulfillment_reports/{doc} {`

```
    // Daily fulfilment performance (dispatch & returns) — one doc per day.
    // Written by the people who can open Courier Performance: owners, managers and the fulfilment account (Umair).
    // js/fulfillment.js _canViewFulfillment(); import is owners/managers in the app. Delete: owners (nothing deletes one).
```

### // ── PO production flow (reserve → cutting → packing → QC → transfer) ──
before: `match /bstock_items/{doc}         { allow read: if isQaRead() || signedIn(); allow write: if signedI`

```
    // ── PO production flow (reserve → cutting → packing → QC → transfer) ──
    // See PO_PRODUCTION_FLOW_PLAN.md. B-stock (seconds) carton inventory and
    // booked stock-transfer receipts. Any signed-in user reads/writes; the app
    // layer gates who does what (Faizan books transfers, Haris dispositions,
    // managers view B-stock).
```

### // ── Store ──
before: `function isStoreOps() { return isOM() || (signedIn() && userEmail() == 'raees@groovy.op'); }`

```
    // ── Store ──
    // Store ledger (17 Dec 2026): written only by owners, managers and the store role (Raees) -- js/store.js and
    // js/store-accounts.js, whose pages are in those three roles' nav. Raees DOES delete an item (deleteStoreItem notifies
    // the owners), so item delete is open to the same three. A movement row is never deleted by the app: owners only.
    // The only update of a movement row is the item-code rename (store.js _renameStoreItemCode), which rewrites itemCode
    // (and carries the client's `_id` along); anything else about a posted row is immutable.
```

### // PO issue/edit workflow + shortfall tracking, read by the Store
before: `match /po_issue_requests/{doc}    { allow read: if isQaRead() || signedIn(); allow write: if signedI`

```
    // PO issue/edit workflow + shortfall tracking, read by the Store
    // dashboard + PO Issue Requests page. Missing rules here caused 403s
    // on every store dashboard load.
```

### // ── Store Accounts (Sept 2026 — replaces the Store Cash Ledger) ──
before: `function acctClosed(month) {`

```
    // ── Store Accounts (Sept 2026 — replaces the Store Cash Ledger) ──
    // Entry is Raees (the store role) + owners; everyone signed in reads.
    // Mirror: js/store-accounts.js _acctCanEntry(). An entry is created, and
    // afterwards changes in exactly four ways, one function each:
    //   acctControl  — Raees or an owner: void it (posted/pending → void,
    //                  never back), confirm a pending cash in, record stock
    //                  posting and the vendor's bill figure. The review fields
    //                  are NOT here: Raees could otherwise clear the review
    //                  flag his own edit raised.
    //                  A void may not be rewritten afterwards (the void
    //                  fields move only with the status), and an entry an
    //                  owner has reviewed is voided by an owner only.
    //   acctReview   — an owner clears the review.
    //   acctOwnEdit  — Raees corrects HIS OWN entry (26 Sept 2026 — "he needs
    //                  edit rights"): still posted, not yet reviewed, in an
    //                  OPEN month (the one it is in and the one its new date
    //                  lands in — acct_closes/{YYYY-MM} is the close), only
    //                  the editable fields, a reason, and the edit history
    //                  grows by exactly one with the old history untouched.
    //                  The new history row carries only the keys the app
    //                  writes (never `admin`) and names EXACTLY the fields
    //                  that changed, so it cannot hide a change from the
    //                  owner reading it. The edit ALWAYS goes back to the
    //                  owners for review.
    //   isAcctSuper()— Afnan, Ammar: anything, plus delete.
    // The field lists mirror _ACCT_EDIT_FIELDS / _ACCT_EDIT_META and the
    // _acctPatch calls in js/store-accounts.js.
```

### // A warehouse confirmation (src 'wh', js/store-accounts.js _acctWhEntry)
before: `function whConfValid(id) {`

```
    // A warehouse confirmation (src 'wh', js/store-accounts.js _acctWhEntry)
    // is held to its sale: the sale exists, still puts money in hand (paid,
    // or a pay-later bill collected, and not void), the bill total on the
    // entry is the sale's, and an amount that is not the bill is flagged for
    // the owners — so a confirmation cannot quietly clear the queue for less
    // than was taken. Its id is whs_<order>…, and it is created posted.
```

### // Owners set everything. Raees may add a CATEGORY from the purchase form
before: `match /acct_settings/{doc} {`

```
    // Owners set everything. Raees may add a CATEGORY from the purchase form
    // and nothing else — the review limits on his own entries stay owner-only.
    // The three fields mirror _ACCT_CAT_FIELDS in js/store-accounts.js.
```

### // ── Warehouse sales (Sept 2026) — js/warehouse-sales.js ──
before: `function whSaleValid(d, orderNo) {`

```
    // ── Warehouse sales (Sept 2026) — js/warehouse-sales.js ──
    // One document per ERP order, and the document id IS the order number,
    // so a second entry of the same bill is not a second sale: writing to an
    // id that already exists is an UPDATE here, and an update may only VOID
    // the sale (isWhSales), clear its review flag (owners), or — once it is
    // void — RECORD THE BILL AGAIN over it (void, never edit: re-recording is
    // the correction for a bill entered wrong). A re-record is held to every
    // create check and must carry the voided entry forward in priorVoids,
    // which grows by exactly one. The two hasOnly lists mirror
    // _WHS_VOID_FIELDS / _WHS_REVIEW_FIELDS. The money rules are enforced
    // HERE, not only in the form: the bill is attached, the discount is at
    // most 20% (whole rupees, so the arithmetic is exact), the total is the
    // subtotal less the discount, and pay later carries a due date. WHO did
    // it is bound to the signed-in email (createdByU, voidedBy, reviewedBy
    // are usernames, and every account is <username>@groovy.op), because
    // those are what the ledger shows the owners. Delete is the Store
    // Accounts correction pair.
    // Handover to Raees (26 Sept 2026): Store Accounts READS the sales —
    // Raees confirms receiving the money the warehouse took, which writes a
    // cash_in on his side; he never writes a sale. The one more update Umair
    // makes is COLLECTING a live pay-later bill (or undoing that): exactly
    // the five collection keys, bound to the signed-in email, cash or bank,
    // on or after the sale date. The list mirrors _WHS_COLLECT_FIELDS.
    // A collection is set on an UNcollected bill and cleared on a collected
    // one — never rewritten in place, so cash cannot turn into bank (or the
    // day move) under a payment Raees already confirmed. The sale date is a
    // YYYY-MM-DD day: it is drawn into Raees's page.
```

### // QC reports and printing billing (17 Dec 2026). Written by owners, managers and Haris (the QC worker) --
before: `function isQcWorker() { return signedIn() && userEmail() == 'haris@groovy.op'; }`

```
    // QC reports and printing billing (17 Dec 2026). Written by owners, managers and Haris (the QC worker) --
    // js/embellishments.js canViewQCReport() / isQCWorker(). Billing APPROVAL (status, approvedBy, approvedAt, notes) is
    // owners + managers only: canApproveBilling() is exactly afnan, ammar, arfat, mustafa. Haris's updates are the rework-return
    // figures. Delete: owners (nothing deletes one).
```

### // ── HRM core ──
before: `match /hrm_policies/{doc} {`

```
    // ── HRM core ──
    // Policies + increment logs are owner+manager territory.
    //
    // Phase C (Dec 2026): the policy numbers now set loan limits, installment
    // caps and discounts, so only OWNERS may change them. Managers keep CREATE
    // (the app seeds a missing hrm_policies/main with the defaults,
    // seedHRMPoliciesIfEmpty) but can no longer update or delete it, even by a
    // raw write. The in-app edit gate was already owners only (_canEditPolicy).
```

### // Phase C (Dec 2026): the discount ladder, mirrored for Phase D's recorder
before: `function dsLadderShape(l) {`

```
    // Phase C (Dec 2026): the discount ladder, mirrored for Phase D's recorder
    // (Umair cannot read hrm_policies, which holds salary bands and the loan
    // table). One document, hrm_discounts/current = {ladder:{P1..P5: int 0-100},
    // updatedAt, updatedBy}; only an owner writes it, and only as an exact copy
    // of the ladder the policy document will hold AFTER the same write (getAfter,
    // so the app saves both in ONE batch). A policy with no stored ladder means
    // the decided defaults, so the first "publish" may write the mirror alone.
    // Holds no person-level data, so every signed-in user reads it (QA through
    // isQaRead). Never deleted.
```

### // Employees: any signed-in user can read (workers need to see their
before: `function pieceOwnerKeys() {`

```
    // Employees: any signed-in user can read (workers need to see their
    // own paygrade + balances on their dashboard widget). Write is
    // owner+manager. Payroll mark-paid mutates advanceBalance /
    // loanBalance / updatedAt; this is allowed because _canProcessPayroll
    // is owner-only at the app level, and the rule allows OM writes.
    //
    // Phase A (Dec 2026): the one change here is DELETE. A single rule used to
    // cover create, update and delete for owners and managers alike, so Mustafa
    // or Arfat could delete an employee record -- and with it the person a
    // payslip, loan or advance points at. Delete is owners only now (the
    // in-app delete button and the cleanup tool were already owner-only; this
    // makes the rules agree). Read, create and update are exactly as before:
    // isOM() still saves, edits, deactivates and pays (balances) employees.
    //
    // Phase D (Dec 2026): READ is narrowed by exactly one person: the
    // fulfilment account (Umair) can no longer read employee records. He
    // used to (any signed-in user could) and has no need to -- he picks a
    // name from staff_directory, which carries no salary, CNIC or bank.
    // Everyone else who could read before still can (workers keep their own
    // dashboard widget). Create / update / delete are unchanged.
    //
    // Phase E (Dec 2026): the OWNER-ONLY piece-pay fields. Whatever routes money
    // to a person or sizes their loans and grade is an owner's to set:
    //   cutMasterAlias  the name on the gate passes this person is paid for
    //                   (a manager who could set it could route another
    //                   master's pay to any employee), and
    //   referenceIncome, referenceIncomeBasis, referenceIncomeWeeks,
    //   referenceIncomeFromSlips, referenceIncomeSetAt, referenceIncomeSetBy,
    //   referenceIncomeNote   the monthly figure that sets a piece person's
    //                   grade, loan limit and discount (Phase C reads it).
    // Mustafa and Arfat keep everything else on an employee. On UPDATE the rule
    // judges what the write CHANGES (diff().affectedKeys()), so a manager's save
    // of a person who already has an alias, with the alias left as it is, still
    // passes; one that adds, changes or removes any of the keys above does not.
    // On CREATE a manager's document may not carry any of the keys at all.
    // The check reads only the two versions of this document: no extra document
    // access. Mirror in js/piece-rates.js (PRATE_OWNER_KEYS), held equal by
    // tests/piece-profile.test.js and tests/rules-emulator-hrm.js (Phase E).
```

### // Own record (17 Dec 2026): a manager who is not an owner (Mustafa, Arfat) may not touch pay, grade, bank, CNIC, status or
before: `function empMe() { return userEmail().split('@')[0].lower(); }`

```
    // Own record (17 Dec 2026): a manager who is not an owner (Mustafa, Arfat) may not touch pay, grade, bank, CNIC, status or
    // the advance / loan figures of THEIR OWN employee record, nor create one, nor re-point a record's username at themselves.
    // The record is theirs when its username (lower-cased, trimmed) is the part of their email before the @ -- the same link the
    // app uses (js/hrm.js: allEmployees.find(e => e.username === session.u)). Owners are unrestricted. By email, so a hand-typed
    // capital letter in the username cannot dodge it.
```

### // READ (17 Dec 2026, Ammar approved): an employee record carries salary, CNIC, phone and bank details, and employee
before: `function empReadOwn(id) {`

```
    // READ (17 Dec 2026, Ammar approved): an employee record carries salary, CNIC, phone and bank details, and employee
    // self sign-up multiplies the signed-in accounts, so the old "any signed-in user" read is closed. Who may read now:
    //   - QA (isQaRead, unchanged: it still reads everything);
    //   - owners and managers (isOM(): the same four people who read payroll_runs);
    //   - a person reading THEIR OWN record, by either link the app has: the record's username is the part of their
    //     email before the @ (empIsMine, exactly js/hrm.js allEmployees.find(e => e.username === session.u)), or the
    //     record's id equals the empId claim the sign-up function sets on a new account (Admin SDK only, never the client).
    // The fulfilment account (Umair) stays refused outright, as since Phase D. RULES ARE NOT FILTERS: a person must ask
    // for their own record with where('username','==',me) or getDoc(id); a whole-collection read is refused for them.
    // The empId claim can only be proven on a get by id; a list query cannot (the doc id is not a field). Mirror in
    // js/hrm.js loadHRMData. tests/rules-emulator-employees.js.
```

### // ── Payroll ──
before: `match /payroll_runs/{doc} {`

```
    // ── Payroll ──
    // payroll_runs = running/processing a WHOLE MONTH for every employee —
    // stays owners only (Afnan, Ammar). _canProcessPayroll matches.
    // payslips = individual slips — owners + Mustafa can write (Sept 2026
    // grant, matches _canManagePayslips in js/hrm.js): override a value,
    // mark ONE person's slip paid. Deliberately narrower than payroll_runs
    // so Mustafa's new power doesn't extend to running payroll itself.
    // Note: payslip read was open to all signed-in until 17 Dec 2026; it is now
    // owners, managers and the slip's own person (psReadOwn below).
```

### //
before: `function psExt(d) { return d.get('paidExternally', false) == true; }`

```
    //
    // Phase A (Dec 2026): "record an earlier payment". A payslip written for
    // money that was paid OUTSIDE the app carries paidExternally == true. The
    // old single write rule is split into create / update / delete so that:
    //   - an ordinary payslip (no paidExternally, or false) behaves EXACTLY as
    //     before: owners + Mustafa may create, update and delete it;
    //   - an externally paid slip can be CREATED by owners only (never Mustafa
    //     or Arfat), and only in the one shape psExtOk() allows -- paid, no
    //     advance or loan taken out, whole-rupee arithmetic that adds up, a
    //     real paidOn day, and recordedBy equal to the caller's own username;
    //   - an externally paid slip is NEVER updated by anyone (a paid slip is
    //     never rewritten; the record is corrected by an owner deleting it);
    //   - an externally paid slip is DELETED by an owner only.
    // The slip is a fresh create at its normal id, so psExt(resource.data) on
    // update/delete looks at the stored document, and on update also refuses a
    // change that would turn an ordinary slip INTO an external one.
    // Mirror in js/payroll-history.js (payRecordEarlierPayment).
```

### // Phase D (Dec 2026): READ is narrowed by exactly one person: the
before: `function pieceAdjOk(d, old) {`

```
    // Phase D (Dec 2026): READ is narrowed by exactly one person: the
    // fulfilment account (Umair) can no longer read payslips (salary data).
    // Everyone else who could read before still can. Write rules unchanged:
    // the Phase D payslip fields (purchaseIds, creditIds, purchaseRefund,
    // deductionDetail.purchases) need no rule of their own -- payslips carry
    // no field list, and the purchases collection judges them with getAfter().
    //
    // Phase E (Dec 2026): the piece-pay ADJUSTMENT (pieceAdjustment, a signed
    // amount with a reason: rejects, rework) is an owner's decision. Mustafa may
    // still save, recalculate and pay a piece payslip, but the adjustment on it
    // must stay exactly what it was (create: none; update: unchanged), so he can
    // neither add one nor change or remove the owner's. The check reads only the
    // slip's own two versions (no document access). HONEST LIMIT: payslips carry
    // no field list (Phase B), so this protects the adjustment OBJECT only; an
    // owner or Mustafa can still write grossSalary or the piece lines directly.
    // What stops that figure being paid wrongly is the app: approve re-reads the
    // passes and rates and refuses a slip that no longer matches, and mark paid
    // re-checks every pass inside the transaction (tests/payroll-phasee.test.js).
```

### // READ (17 Dec 2026, Ammar approved): a payslip is salary data, so the old "any signed-in user" read is closed. Who
before: `function psReadOwn() {`

```
    // READ (17 Dec 2026, Ammar approved): a payslip is salary data, so the old "any signed-in user" read is closed. Who
    // may read now: QA (unchanged), owners and managers (isOM(), who read payroll_runs) and the slip's OWN person. A slip
    // names its person only by employeeId (there is no username on it), so own is proved through the employee record:
    // the empId claim equals employeeId (sign-up accounts), or that employee record's username is the caller's
    // (empIsMine, the same link as the employees rule; one get(), only reached when the claim does not match).
    // The fulfilment account (Umair) stays refused. A slip with no employeeId is readable by owners and managers only.
    // A person asks for their own slips with where('employeeId','==',myEmployeeId). Mirror in js/hrm.js loadPayrollData.
```

### // Phase B (Dec 2026): a PAID ordinary slip is never updated again (the
before: `allow update: if (isOwner() || isMustafa())`

```
      // Phase B (Dec 2026): a PAID ordinary slip is never updated again (the
      // stored slip is judged, so a tx.set over it is refused too). Moving a
      // slip draft -> approved -> paid is unchanged; create is unchanged.
      // Delete (Dec 2026): a PAID slip, ordinary or externally paid, is never
      // deleted by anyone; only a draft or approved slip can be deleted.
```

### // Staff directory (Phase A, Dec 2026). A deliberately SMALL, non-sensitive
before: `function sdMirrors(id) {`

```
    // Staff directory (Phase A, Dec 2026). A deliberately SMALL, non-sensitive
    // mirror of the employee record -- name, department, designation, grade
    // and whether the person is active -- so the warehouse manager (Umair)
    // can pick a name without being able to read employees (which carries
    // salary, CNIC and bank). Doc id = the employee doc id.
    //   read    owners + Umair (by email, the isWhSales() convention) + QA.
    //           Managers are NOT given read (not asked for).
    //   write   isOM() only, and the rule makes the entry a TRUE COPY: every
    //           field must equal the employee record (read with get()), the
    //           field list is exactly the eight below, and updatedBy is the
    //           caller's own username. So even a hand-written call by a
    //           manager can only write what the employee record already says.
    //           The honest limit: the rules cannot tell the app from such a
    //           call, only that the content is true and the shape is fixed.
    //   delete  owners only, once the employee record is gone. existsAfter()
    //           (not exists()) so an owner may delete the employee and its
    //           entry in the SAME transaction or batch.
    // The employee value must be a string for the equality to hold; a legacy
    // non-string field simply makes that one entry's sync fail (visible).
    // The employee MUST exist: get() on a missing document is an evaluation
    // error, which refuses the write -- so there is no separate exists() call.
    // That is deliberate: exists() + get() on the same document counts as TWO
    // document accesses, and a batched write or transaction may make only 20
    // in total, so with both a batch could hold 10 directory writes; with get()
    // alone it holds 20 (measured in the emulator, tests/rules-emulator-hrm.js).
    // Mirror in js/staff-directory.js (sdEntryFor / sdSync / sdRemove).
```

### // Phase D (Dec 2026): Mustafa reads it too (decision D5) -- he records and
before: `allow read: if isQaRead() || isOwner() || isMustafa() || isFulfil();`

```
      // Phase D (Dec 2026): Mustafa reads it too (decision D5) -- he records and
      // pays employee purchases, and he already reads employees, which holds more.
      // Arfat (the other manager) still cannot.
```

### // ── Employee purchases (Payroll Phase D, Dec 2026) ──────────────────────
before: `function pbuyUser() { return userEmail().split('@')[0]; }`

```
    // ── Employee purchases (Payroll Phase D, Dec 2026) ──────────────────────
    // What an employee buys at the staff price: Umair (the warehouse manager),
    // Mustafa and the owners RECORD it, and the next payslip collects it.
    //
    //   read    owners, Mustafa, Umair, QA. Arfat and everyone else: no.
    //   create  owners, Mustafa, Umair, in ONE shape (pbuyCreateOk): every price
    //           and discount is judged against the stored truth with get() --
    //           the product's own price (shopify_products), the discount % of
    //           the person's grade (hrm_discounts/current, which the rules force
    //           to equal the policy) and the grade/name/active flag of the person
    //           (staff_directory) -- so a client can not make up a price, a
    //           discount, a grade, a quantity of nonsense, a recorder's name or a
    //           date far from today. The money lines are recomputed in whole
    //           rupees with the ONE rounding the app uses (half up).
    //   update  five transitions only, each limited to its own fields
    //           (diff().affectedKeys().hasOnly): an ERP stock confirmation
    //           (Umair, owners), a VOID (owners), BILLING (set by marking a
    //           payslip paid: owners, Mustafa; only onto a PAID payslip of the
    //           same person that lists the purchase, in the same commit), a
    //           credit APPLIED (same, on the payslip's creditIds) and an ERP
    //           RETURN (Umair, owners). Nothing else can change a purchase:
    //           no edit of qty/price, no un-void, no re-billing, no delete.
    //   delete  nobody, ever.
    // Mirror in js/purchases-core.js (PBUY_CREATE_FIELDS) and js/purchases.js
    // (PBUY_VOID_FIELDS, PBUY_ERP_FIELDS, PBUY_RETURN_FIELDS, PBUY_BILL_FIELDS,
    // PBUY_CREDIT_FIELDS); tests/purchases.test.js holds the lists equal and
    // tests/rules-emulator-hrm.js (Phase D) runs the app's own writers through
    // these rules.
    // KNOWN LIMITS (stated, not hidden): rules cannot loop over a list, so they
    // can not sum a payslip's items; an owner or Mustafa (who may write a
    // payslip) can state any purchaseIds on it. The ERP flag is a confirmation
    // by a person, not a reading of the ERP. A free purchase (finalPrice 0)
    // voided after billing opens a credit of 0 that no payslip can ever list
    // (pbuyCreditOk wants creditAmount > 0): it is inert.
    // Document accesses: billing N purchases in ONE mark-paid transaction costs
    // one getAfter() on the payslip per purchase. The production limit for this
    // is NOT measured: the emulator does not count getAfter() against the
    // 20-access limit (tests/rules-emulator-hrm.js, part 6g, shows only that the
    // emulator commits up to 450 such updates), so the true ceiling is unknown --
    // possibly much higher, since Firestore caches repeated reads of one
    // document (a hypothesis). js/purchases-core.js PBUY_MAX_ITEMS_PER_SLIP = 18
    // is a CONSERVATIVE hypothesis, not a measurement; the app bills the oldest
    // 18 lines per payslip and leaves the rest for the next one.
```

### // BILLING: set by marking a payslip paid, in the same commit. Owners and Mustafa (who may pay a payslip). The payslip is read ONCE with
before: `function pbuyBillOk() {`

```
    // BILLING: set by marking a payslip paid, in the same commit. Owners and Mustafa (who may pay a payslip). The payslip is read ONCE with
    // getAfter() -- the document as it will be AFTER this commit -- and must be paid, be the SAME person's, list this purchase and end on or
    // after the purchase's date. (One read per purchase: see the document-access note above.)
```

### // ── Piece pay (Payroll Phase E, Dec 2026) ───────────────────────────────
before: `function prateUser() { return userEmail().split('@')[0]; }`

```
    // ── Piece pay (Payroll Phase E, Dec 2026) ───────────────────────────────
    // Cutting masters are paid by the piece: the rate card (pay_rates) and the
    // "this gate pass has been paid" locks (piece_paid). Neither carries a
    // person's name or figures beyond a rate; both are payroll data, so reads
    // are owners, Mustafa (he saves piece payslips and the slip shows the rate)
    // and QA. Arfat, Umair, the store, workers: no.
    //
    // pay_rates/{id} -- the rate card.
    //   create  owners, one exact shape (prateCreateOk): the ten keys, the only
    //           operation 'cutting', an optional article code, a unit, a whole
    //           number of PAISA (so no float money), a real effective day, and a
    //           createdAt within five minutes of the server's clock by the caller.
    //   update  the VOID transition only (owners, active -> void, with a reason
    //           and the caller as voidedBy); a rate is never edited -- a change
    //           is a NEW document with a later effective day.
    //   delete  nobody, ever.
    // Mirror in js/piece-rates.js (PRATE_CREATE_KEYS, PRATE_VOID_KEYS and its
    // bounds); tests/piece-rates.test.js holds the lists equal and
    // tests/rules-emulator-hrm.js (Phase E) runs the app's own writers through
    // these rules. Two active rates for one article and day are refused by the
    // app (it reads the card first); rules cannot query, so a raw write can still
    // make a tie -- the app resolves it (latest createdAt wins) and flags it.
```

### // piece_paid/{gpId} -- one LOCK per gate pass that has been paid, the
before: `function pieceLockOk(gpId) {`

```
    // piece_paid/{gpId} -- one LOCK per gate pass that has been paid, the
    // document id IS the gate pass id. It is what makes a pass pay at most once
    // even if its date, master or quantity is edited afterwards (gate passes are
    // writable by every signed-in user).
    //   create  owners and Mustafa, one exact shape: the six keys, gpId equal to
    //           the document id, whole non-negative quantity, paidAt near the
    //           server's clock, by = the caller. A second lock for the same pass
    //           is an UPDATE of an existing document, which is refused.
    //   update, delete  nobody. A lock is never changed or removed by a client.
    // THE LIMIT, STATED: these rules do NOT tie the lock to the payslip. They
    // cannot sum a payslip's passes, and a getAfter() per pass (up to ~60 a week
    // per master) would spend the 20-document-access budget of the very commit
    // that pays the slip -- a ceiling the emulator cannot measure (it does not
    // count getAfter()). So the lock's integrity rests on the mark-paid
    // TRANSACTION (it reads every lock and refuses 'piece-already-paid', and
    // writes the locks in the same commit as the paid slip; js/payroll-individual.js,
    // tests/payroll-phasee.test.js). What the rules do guarantee: only owners and
    // Mustafa can write one, in one shape, in their own name, never twice, never
    // changed, never deleted. An owner or Mustafa COULD raw-create a lock to stop
    // a pass being paid; it is visible ("already paid by <slip>") and they are
    // the payroll roles already. A wrong lock is corrected in the Console.
    // Document accesses added by this block: none (no get(), no getAfter()).
```

### // ── Session 4: Advances / Loans / Policy log / Notifications ──
before: `match /advance_requests/{doc} {`

```
    // ── Session 4: Advances / Loans / Policy log / Notifications ──
    // Advances: any OM can view + create requests. Only owners can
    // change status (approve / reject / mark paid) — enforced at the
    // app layer; rules keep write open to OM here so Mustafa can submit.
```

### // Loans have no separate pending→approved step (loanSubmit in js/hrm.js
before: `function lnWho() { return userEmail().split('@')[0]; }`

```
    // Loans have no separate pending→approved step (loanSubmit in js/hrm.js
    // creates one straight into 'active') — so "approve a loan" here means
    // create/pause/resume. Owners + Mustafa (Sept 2026 grant, matches
    // _canManageLoans). Not Arfat, despite also being role='manager'.
    //
    // Phase C (Dec 2026): loans are POLICY loans (grade table, calculated
    // installment) and need an owner's approval.
    //  create  Mustafa asks (status 'pending'); an owner may ask or record an
    //          approved loan straight away ('active', approvedByU = the owner).
    //          EVERY new loan must carry the calculated shape (calcInstallment,
    //          calcMonths, gradeAtApproval, whole-rupee totals, an empty
    //          payment history, requestedBy = the caller). The old shape
    //          (monthlyDeduction + totalAmount only) is refused for everyone:
    //          an old, cached client calling the old loanSubmit gets a visible
    //          permission error instead of creating a legacy loan. Loans that
    //          exist already stay as they are (legacy: no calc fields).
    //  update  Owners: anything, except a loan can never be set back to
    //          'pending', and a pending loan leaves 'pending' only by an
    //          APPROVAL (-> 'active', recorded as the caller) or a REJECTION
    //          (-> 'rejected', recorded as the caller).
    //          Mustafa (Sept 2026 grant, not Arfat): exactly what he does today
    //          and nothing else -- pause (status only), resume (status only),
    //          and what marking a payslip paid writes (remainingBalance,
    //          paymentHistory, and on the last installment status 'completed' +
    //          completedAt). He cannot approve, reject, edit a figure or a
    //          calc field, or touch a pending loan.
    //  delete  Owners.
    // Known limit: rules protect whole documents, not the arithmetic of a
    // payment, so Mustafa's write of remainingBalance is not tied to a payslip.
```

### // Shift timings Phase 2 (Dec 2026): a day excused from the early-leave / missing-punch-out count. One document per (person, day, kind),
before: `function isHrmExcuser() { return signedIn() && userEmail() in ['afnan@groovy.op','ammar@groovy.op','`

```
    // Shift timings Phase 2 (Dec 2026): a day excused from the early-leave / missing-punch-out count. One document per (person, day, kind),
    // id = <employeeId>_<YYYY-MM-DD>_<early|missingOut>, written by afnan, ammar and mustafa (by EMAIL, the _canViewHRMOps list; Arfat, who shares
    // Mustafa's role, gets none), CREATE-ONLY: the document is the audit row (who, when, why), so it can never be edited. Only an owner removes one.
    // Reads follow the HRM pages that show them (owners and managers; QA reads). The app builds every write (hshiftExcuseBuild in js/hrm-shifts.js);
    // tests/hrm-early-out.test.js holds the lists here equal to HSHIFT_EXCUSE_USERS / the key list.
```

### // ── overtime_approvals/{employeeId}_{YYYY-MM-DD} (Shift timings Phase 3, Dec 2026) ──
before: `function hrmOtMinutesOk(d) {`

```
    // ── overtime_approvals/{employeeId}_{YYYY-MM-DD} (Shift timings Phase 3, Dec 2026) ──
    // One document per overtime day: an approver (afnan, ammar, mustafa: the same three as isHrmExcuser(), by EMAIL, never by role) approves it for
    // the minutes the day computed or FEWER, or rejects it. A decision is changed by an UPDATE that may touch only status, approvedMinutes, by, byName, at
    // and edits, and that appends the OLD decision (status, approvedMinutes, by, byName, at) to `edits`, so no earlier decision is ever lost. The minutes the
    // day computed (computedMinutes), the person, the day and the kind never change. A rejected day stores 0 minutes. Only an owner removes one.
    // Reads follow the pages that show them (owners, managers; QA reads). The app builds every write (hshiftOtApprovalBuild in js/hrm-shifts.js);
    // tests/hrm-overtime.test.js holds the lists here equal to the JS (HSHIFT_OT_USERS, the key list, the kinds).
```

### // ── attendance_corrections/{employeeId}_{YYYY-MM-DD} (Manual attendance correction, Dec 2026) ──
before: `function hcorrTimeOk(t) { return t is string && t.matches('^([01][0-9]|2[0-3]):[0-5][0-9]$'); }`

```
    // ── attendance_corrections/{employeeId}_{YYYY-MM-DD} (Manual attendance correction, Dec 2026) ──
    // One document per person per day: an OVERLAY on the K40 punches, which stay untouched in the Realtime Database (attendance/* has no app write).
    // Written by afnan, ammar, mustafa (isHrmExcuser(), by EMAIL, never by role). The reason is mandatory (10 to 300 characters). A correction is never edited
    // in place: an UPDATE may touch only type, ops, dayStatus, reason, status, by, byName, at and edits, and must append the OLD state (type, ops, dayStatus,
    // reason, status, by, byName, at) to `edits` (at most 19 kept), so no earlier state is ever lost. A correction is VOIDED (status 'void' + a new reason), not deleted; only an
    // owner deletes one. The person, the day and the id never change. ops: at most 2 punches ({action, from, time, punchType}); 'add' for add_punch and
    // day_present, 'replace' (from = the wrong recorded time) for fix_time, none for day_unpaid. Reads follow the HRM pages (owners, managers; QA reads).
    // The app builds every write (hcorrBuild / hcorrVoidBuild in js/hrm-corrections.js); tests/hrm-corrections.test.js holds the lists here equal to the JS.
```

### // ── leave_requests/{auto id} (Leave management, Dec 2026, js/hrm-leave.js) ──
before: `function hleaveCommonOk(d) {`

```
    // ── leave_requests/{auto id} (Leave management, Dec 2026, js/hrm-leave.js) ──
    // One document per leave request. Entered and decided by afnan, ammar, mustafa (isHrmExcuser(), by EMAIL, never by role); one approver is enough, and nobody can
    // approve their OWN request (the employee's username, stored on the request AND read from the employees document, must differ from the approver).
    // A worker may also CREATE their own (hleaveSelfOk, Dec 2026): the same shape, onBehalf false, their own username AND their own employees record, never the test login; no update, withdraw or delete.
    // CREATE: a fixed shape with status 'pending', rev 1, no decision yet and an empty history; `days` must equal dates.size() (or 0.5 for a half day, which is one day);
    // dates = the counted days (the app drops Sundays and public holidays), at most 60. UPDATE: only status, decidedBy, decidedByName, decidedAt, note, rev and edits
    // may change; the move must be pending -> approved | rejected | cancelled or approved -> cancelled (rejected and cancelled are final); the OLD decision state is
    // appended to `edits` (never rewritten), rev goes up by 1, and a reject or cancel needs a note of 10 to 300 characters. Nothing is deleted by the app: only an owner can.
    // READ: owners, managers and QA; and a worker reads their OWN requests (employeeUsername + '@groovy.op' == their email), so their own widget can tell a leave day from an absence.
    // The app builds every write (hleaveBuild / hleaveDecideBuild); tests/hrm-leave.test.js holds the lists here equal to the JS.
```

### // ── employee_exits/{employeeId} (Employee exit, Dec 2026, js/hrm-exit.js) ──
before: `function hexitAuditOk(a) {`

```
    // ── employee_exits/{employeeId} (Employee exit, Dec 2026, js/hrm-exit.js) ──
    // ONE document per person: the id IS the employee id, so there is never a second open exit for one person. Written by afnan, ammar, mustafa (isHrmExcuser(), by EMAIL,
    // never by role). CREATE: a fixed shape, status 'draft', rev 1, six checklist items in a fixed order and none ticked, no settlement, one audit row (created). UPDATE: only
    // the details, status, voidReason, checklist, settlement (phase 2), updatedAt, rev and audit may change; the audit list is APPEND-ONLY (the old rows stay, exactly one is added by the person
    // writing, with a fresh time), rev goes up by 1; the status moves only along draft -> notice -> clearance -> settled -> closed and void (closed needs the same approved settlement and six ticks, unchanged; closed -> void needs a reason) (settled needs an approved settlement and six ticks; void needs a reason of 10+ characters; void -> draft
    // reopens with a clean checklist); the details change only while the exit is a draft or in its notice period; a checklist item is ticked only in notice or clearance, and a
    // tick names the person and a fresh time. Nothing is deleted by the app: only an owner can. READ: owners, managers and QA.
    // The app builds every write (js/hrm-exit.js); tests/hrm-exit.test.js holds the lists here equal to the JS.
```

### // The final settlement snapshot (js/hrm-exit.js hexitPrepareBuild / hexitApproveBuild). PREPARE (while in clearance, and only until it is approved): state 'prepared', a whole net of 0 or more,
before: `function hexitSettlePrepOk(n) {`

```
    // The final settlement snapshot (js/hrm-exit.js hexitPrepareBuild / hexitApproveBuild). PREPARE (while in clearance, and only until it is approved): state 'prepared', a whole net of 0 or more,
    // the preparer is the writer with a fresh time, nobody has approved. APPROVE: only prepared -> approved, only these fields change (state, approvedBy, approvedByName, approvedAt), the
    // approver is the writer with a fresh time, and when the net is above 0 the approver is NOT the preparer: a SECOND person. Moving to settled needs an approved settlement and six ticks.
```

### // Notifications: any signed-in user reads (so workers see their
before: `function qaOwnNotice(d) {`

```
    // Notifications: any signed-in user reads (so workers see their
    // own and dismiss them). Writes any signed-in (notifications are
    // produced by many flows; integrity is enforced by the app).
    // THE QA HARNESS may READ any row (isQaRead, 29 Sept 2026), but writes
    // and marks read only rows addressed to itself --
    // `forUser` holds a USERNAME, and its username is `claude` -- so
    // nothing it does can ever reach a real person's bell. The bell's own
    // unfiltered read is refused it (and caught); the Board's inbox asks
    // with where('forUser','==',…), which this clause proves.
    // A notification QA may write reaches ONLY the QA account's own bell.
    // The bell (js/hrm.js) shows a row to whoever `forUser` names AND to a
    // whole role when `forRole` is set ('owner', 'all', ...), so a row that
    // named itself and also carried forRole:'owner' would land in every
    // owner's bell. Found by the QA emulator matrix, 29 Sept 2026: main's
    // fence checked forUser alone. forRole must be absent or empty.
```

### // ── Bug Tracker ──
before: `match /bug_reports/{doc} {`

```
    // ── Bug Tracker ──
    // Anyone signed in can read (workers see their own bugs filtered
    // client-side; OM sees all). Anyone can create reports; updates
    // (status, assign, comments, upvotes) also open to signed-in users
    // since the actions are gated at the app layer.
```

### // ── Notes / Wiki (Phase 1 of the Notion+Milanote module, Sept 2026) ──
before: `match /notes_pages/{doc} {`

```
    // ── Notes / Wiki (Phase 1 of the Notion+Milanote module, Sept 2026) ──
    // 'shared' pages are readable by any signed-in user (team wiki/SOPs).
    // 'personal' pages are readable ONLY by their owner (by uid) — deliberately
    // no isOwner() override here, so a personal note is actually private, not
    // "private except to Afnan/Ammar". Any signed-in user may create a page
    // (personal notes are for everyone, not just OM); only the owner or an
    // app owner may edit/delete one (owners keep cleanup power, matching the
    // fabricin/loans delete pattern elsewhere in this file). Client queries in
    // js/notes.js filter on exactly `visibility` or `ownerUid` so every list
    // query is provably safe under these rules without needing a composite
    // index or a broader query Firestore would reject.
```

### // ── User profiles (Sept 2026) ──────────────────────────────────────
before: `match /user_profiles/{uid} {`

```
    // ── User profiles (Sept 2026) ──────────────────────────────────────
    // One doc per Firebase uid: photo, chosen display name, job title,
    // department, a short "about". Readable by every signed-in user, which
    // is exactly why NO identity or contact data goes in here — CNIC,
    // address and next-of-kin were asked for and deliberately left out;
    // they belong in `employees`, behind the owner/manager gates above.
    //
    // CREATE is always self, and only self. The document id IS a Firebase
    // uid, and nothing client-side maps a username to one — so an admin
    // literally cannot mint a profile for someone else, and allowing it
    // would only open a way to write a doc at a guessed id. Every account
    // seeds its own row at sign-in (profileBootstrap in js/profile.js).
    //
    // UPDATE is self, plus the Sept 2026 admin grant Afnan asked for:
    // owners and Mustafa may edit other people's profiles, except that
    // Mustafa may NOT edit an owner's. Scoped by name via isOwner() /
    // isMustafa() — never isManager(), because Arfat holds that same role
    // and gets none of this. An admin update may not change `username`,
    // so a profile can't be relabelled as someone else's; the client
    // mirror is _profCanEditUser() in js/profile.js and the password half
    // is netlify/functions/admin-reset-password.js. Change one, change all
    // three.
    //
    // Owners keep delete for moderation, matching the fabricin/loans
    // pattern elsewhere in this file. See js/profile.js.
    // authed(): the QA harness reads the directory (the Board resolves
    // every avatar and name from it) and keeps its OWN row -- the admin
    // half below is owners/Mustafa only, and signedIn() excludes QA.
```

### // Employee self sign-up (Dec 2026, hrm/auth-plan.md 3.2). Both collections
before: `match /signup_requests/{id} {`

```
    // Employee self sign-up (Dec 2026, hrm/auth-plan.md 3.2). Both collections
    // are written ONLY by the Netlify functions signup-request, signup-admin
    // and signup-activate, which use the Admin SDK and bypass these rules.
    //   signup_requests : no client may read or write it (it holds a CNIC
    //                     fragment, a mobile number and HR's match flags).
    //                     There is deliberately NO read rule: nobody reads it.
    //   user_accounts   : one doc per new account, keyed by uid. A person may
    //                     read their OWN doc, nothing else; no client writes.
    // signup_throttle and signup_usernames (server counters and username
    // reservations) have no match block at all: denied to everyone.
    // No claim-based rule exists yet; that is a later phase.
```

### // Mood Boards (Phase 2 of the Notion+Milanote module, Sept 2026) — the
before: `function boardShared(b)  { return 'sharedWith' in b && userEmail() in b.sharedWith; }`

```
    // Mood Boards (Phase 2 of the Notion+Milanote module, Sept 2026) — the
    // Milanote half, reached through the same Creative Hub. Same
    // TEAM/PRIVATE pattern as notes_pages above: 'shared' boards readable
    // by any signed-in user, 'personal' boards readable only by their
    // owner, no isOwner() override on read. See js/boards.js.
    //
    // Stage 6 (collaboration) added two things:
    //   1. `sharedWith` — a list of AUTH EMAILS a PRIVATE board is shared
    //      with. Emails, not uids, because rules can read
    //      request.auth.token.email directly and the app has no username→uid
    //      directory to look one up from. Guarded with `in resource.data`
    //      so boards written before this shipped (no such field) still
    //      evaluate instead of erroring.
    //   2. UPDATE on a 'shared' (TEAM) board is now open to any signed-in
    //      user, not just its creator. That is what makes TEAM boards
    //      actually collaborative — live editing, presence and comments
    //      are meaningless if only one person can ever edit. DELETE stays
    //      owner-only so nobody can bin a team board. Mirrored exactly by
    //      _boardsCanEdit() in js/boards.js.
    // Client list queries are three single-field queries (visibility,
    // ownerUid, sharedWith array-contains), one per read clause below, so
    // every query is provably safe without a composite index.
    //
    // Sharing ROLES (Sept 2026): a person on sharedWith who is ALSO on
    // sharedView can only look, and on sharedComment can look and comment.
    // On sharedWith and neither list = edit, which is what every board
    // shared before this already meant — nothing migrates. And who a board
    // is shared with (sharedWith / sharedView / sharedComment) and who owns
    // it can only be changed by the board's owner or an app owner: before
    // this, anyone on sharedWith could rewrite sharedWith, so a view-only
    // person could have made themselves an editor. Mirrored by
    // _boardsCanEdit / _boardsCanComment / _boardsCanManageShare.
```

### // THE QA HARNESS reads what any member reads (TEAM boards, its own)
before: `function qaBoardOk(b) {`

```
    // THE QA HARNESS reads what any member reads (TEAM boards, its own)
    // and writes ONLY its own PRIVATE boards, shared with nobody: a board
    // it shared would land in a real person's gallery. (sharedView /
    // sharedComment only ever narrow someone already on sharedWith, so an
    // empty sharedWith is the whole test.)
```

### // ── Sub-collections (Stage 6) ──
before: `function parentBoard() {`

```
      // ── Sub-collections (Stage 6) ──
      // Each one checks the PARENT board with a get() rather than a bare
      // signedIn(), so a PRIVATE board's comments, activity and presence
      // are no more readable than the board itself. get() results are
      // cached per rule evaluation, so this is one document read per
      // request, and these collections are all low-volume.
```

### // QA edits only its own private boards, so it writes sub-collections
before: `function qaOwnsParent() { return isQa() && qaBoardOk(parentBoard()); }`

```
      // QA edits only its own private boards, so it writes sub-collections
      // only there -- including presence: a harness "looking at" a real
      // TEAM board would show up on a real person's screen.
```

### // Who is looking at this board right now. One doc per viewer, keyed
before: `match /presence/{uid} {`

```
      // Who is looking at this board right now. One doc per viewer, keyed
      // by uid and writable only by that viewer; a heartbeat timestamp is
      // what actually decides presence, so a crashed tab that never
      // deletes its row simply goes stale.
```

### // Comments. Anyone who can edit the board may post; the author (or
before: `match /comments/{cdoc} {`

```
      // Comments. Anyone who can edit the board may post; the author (or
      // an app owner) may delete; resolve/reopen is open to any editor,
      // since resolving is a shared housekeeping action, not authorship.
```

### // The card trash. One document per deleted card, so two people
before: `match /trash/{tdoc} {`

```
      // The card trash. One document per deleted card, so two people
      // deleting at the same time cannot clobber each other's entry the
      // way a single array on the board document would (the Stage 6 merge
      // is per card). Anyone who can edit the board may delete a card into
      // it and may restore from it; an entry is NEVER edited, only created
      // and purged, so there is no update clause at all. Purging is your
      // own entry, the board's owner clearing up, or an app owner —
      // mirrored by _boardsTrashCanPurge() in js/boards.js.
```

### // project_denim_products/{shopifyProductId}: the registry of which Shopify products belong to Project Denim (Babar
before: `match /project_denim_products/{pid} {`

```
    // project_denim_products/{shopifyProductId}: the registry of which Shopify products belong to Project Denim (Babar
    // Enterprise, consignment denim). id = the numeric Shopify product id. Everybody signed in reads; the three people
    // named in isProjectDenim() add products and switch them off (active:false). No delete. A later update can never
    // rewrite addedAt / addedBy / productId / supplier (affectedKeys list). Mirror: PD_PRODUCT_FIELDS in js/project-denim.js.
```

### // project_denim_returns/{trackingNumber} (Project Denim stage 3, Dec 2026): the warehouse receipt of a RETURNED parcel. The id IS the courier CN
before: `function wrtDenimViaCourier(id) {`

```
    // project_denim_returns/{trackingNumber} (Project Denim stage 3, Dec 2026): the warehouse receipt of a RETURNED parcel. The id IS the courier CN
    // (upper-case, 6-40 of A-Z 0-9 -), so a parcel is received back at most once. Everybody signed in reads; the people in isProjectDenim() write. No delete.
    // Create: the exact key list below, rev 1, receivedBy = the caller, receivedAt within two days of the server clock. Update is one of two things only:
    //   VOID    received -> void, touching only status/rev/voided* (a reason of 3+ characters, rev + 1), or
    //   AGAIN   over a VOID document: the whole document again (rev + 1), with priorVoids growing by exactly one (the old receipt is kept as a plain-value entry).
    // The rules judge shape and identity, never that the parcel is returned or holds Babar units (that needs other collections): the app checks those and the
    // snapshot of what PostEx said is stored. The lines list is capped in size only (rules cannot loop a list); the app cleans every element.
    // Mirror: PDR_FIELDS / PDR_VOID_KEYS / PDR_EVENT_FIELDS in js/project-denim.js; tests/project-denim-returns.test.js holds the lists equal.
    // WAREHOUSE RETURNS (Dec 2026): the warehouse manager (Umair, isFulfil()) may ALSO write this receipt, but only beside a courier_returns receipt: the rule requires that one EXIST after the
    // write (an existing one or one in the same commit) and say denim == true. The Returns section of the fulfilment page writes both in one transaction. He still cannot write the Project Denim products.
```

### // courier_returns/{trackingNumber} (Warehouse returns, Dec 2026): the warehouse receipt of ANY returned courier parcel (Project Denim or not). The id IS the courier CN (PostEx
before: `function isWhReturns() { return signedIn() && userEmail() in ['afnan@groovy.op','ammar@groovy.op','m`

```
    // courier_returns/{trackingNumber} (Warehouse returns, Dec 2026): the warehouse receipt of ANY returned courier parcel (Project Denim or not). The id IS the courier CN (PostEx
    // tracking numbers are 14 digits and the document id equals trackingNumber; the pattern below is the looser 6-40 of A-Z 0-9 - kept from project_denim_returns), so a parcel is
    // received back at most once. Read and write: the warehouse manager (Umair) and the people in isWhReturns() - nobody else (QA reads). No delete.
    // Create: the exact key list below, rev 1, receivedBy = the caller, receivedAt within two days of the server clock. Update is one of two things only:
    //   VOID    received -> void, touching only status/rev/voided* (a reason of 3+ characters, rev + 1), or
    //   AGAIN   over a VOID document: the whole document again (rev + 1), with priorVoids growing by exactly one.
    // Shape and identity only: the rules cannot know the parcel is returned (that is another collection). A denim parcel's per-line receipt is project_denim_returns, written in the same commit.
    // Mirror: WRT_FIELDS / WRT_VOID_KEYS / WRT_EVENT_FIELDS / _WRT_USERS in js/warehouse-returns.js; tests/warehouse-returns.test.js holds the lists equal.
```

### // project_denim_settings/main (Project Denim stage 5, Dec 2026): the constants of the Babar revenue-share STATEMENT (manufacturing, trims, RTO freight, marketing, courier polybag, the two
before: `function pdsNum(v, lo, hi) { return v is number && v >= lo && v <= hi; }`

```
    // project_denim_settings/main (Project Denim stage 5, Dec 2026): the constants of the Babar revenue-share STATEMENT (manufacturing, trims, RTO freight, marketing, courier polybag, the two
    // tax rates, Babar's share). ONE document, id 'main'. Everybody signed in reads (the statement shows the figures it used); only the three people in isProjectDenim() write it, as the whole
    // document (create = update): exactly the eight numbers plus updatedAt / updatedBy, each number inside its bounds, updatedBy = the caller. No delete. The app falls back to its built-in
    // defaults when this document is missing. Mirror: PD_STMT_FIELDS / PD_STMT_BOUNDS in js/project-denim.js (tests/project-denim-statement.test.js holds them equal).
```

### // ── Project Denim v2 phase 5 (Dec 2026): payments ledger, cost proposals, units-supplied read ──
before: `function isDenimOwner() { return isProjectDenim() && userEmail() in ['afnan@groovy.op','ammar@groovy`

```
    // ── Project Denim v2 phase 5 (Dec 2026): payments ledger, cost proposals, units-supplied read ──
    // Roles (plan-v2 section 2), real since Phase 6. isDenimOwner = afnan + ammar (add / void payments, propose cost changes); mustafa reads only. isDenimPartner() is the Babar master login (decides
    // cost proposals, comments; reads everything partner-safe). isDenimAccounts() is the accounts login (reads the money tabs, ADDS payments, never voids or decides). isDenimRestock() reads the
    // registry and the stock summary only. isDenimReader() = who reads the money documents (internal three + Babar + accounts); isDenimStockReader() adds the restock login.
    // Reads: isQaRead() || the helper (the QA read-only account by the repo-wide rule tests/qa-read-guard). External logins are NOT signedIn(), so a rule that still says signedIn() refuses them.
    // Mirror: PDV2RL_TABLE in js/pdv2-roles.js; tests/project-denim-roles.test.js holds the email lists equal.
```

### // project_denim_cost_proposals/{ts-rand}: an owner proposes a change to ONE statement constant (the eight keys of project_denim_settings/main, which stays cost version 1 and is never edited by this).
before: `match /project_denim_cost_proposals/{pid} {`

```
    // project_denim_cost_proposals/{ts-rand}: an owner proposes a change to ONE statement constant (the eight keys of project_denim_settings/main, which stays cost version 1 and is never edited by this).
    // Created 'pending'. Then exactly one move, once: the partner approves or rejects (decision fields only), or the proposing owner withdraws. A decided proposal is never reopened (make a new one).
    // An APPROVED proposal IS the cost version (effective from its day, never earlier than the month it was decided in): the app derives versions from approved proposals, nothing else writes them.
```

### // project_denim_intake/{ts-rand}: ONE document per units-supplied IMPORT BATCH (Phase 10 Excel import). Created 'posted' by an owner (qty = the batch total, rows embedded); the ONLY change ever allowed is
before: `match /project_denim_intake/{iid} {`

```
    // project_denim_intake/{ts-rand}: ONE document per units-supplied IMPORT BATCH (Phase 10 Excel import). Created 'posted' by an owner (qty = the batch total, rows embedded); the ONLY change ever allowed is
    // posted -> void (owner, with a reason). Never edited, never deleted. The rules cannot loop over `rows`, so they bound its size and rowCount; the app builds qty from the rows (js/pdv2-intake.js).
    // Mirror: PDV2IN_FIELDS / PDV2IN_VOID_KEYS (tests/project-denim-intake.test.js holds them equal to these lists).
```

### // ── Project Denim v2 phase 7 (Dec 2026): line comments and the team chat ──
before: `function pdchMsgOk(d) {`

```
    // ── Project Denim v2 phase 7 (Dec 2026): line comments and the team chat ──
    // Append-only. Readers = isDenimReader() (owners, mustafa, the Babar master login; the restock role is not in it), plus the read-only QA account. Creators = isDenimReader(). Nothing is ever updated or deleted:
    // an owner hides a message by ADDING a 'hide' event (kind 'hide', ref = the message id). Author fields are forced to the signed-in user (phBy) and the role is derived from the email, never taken from the client.
    // Mirror: js/pdv2-chat.js PDV2CH_FIELDS / PDV2CH_PARENT_FIELDS (tests/project-denim-chat.test.js holds them equal to these lists).
```

### // END project_denim_chat
before: `match /project_denim_ledger/{lid} {`

```
    // END project_denim_chat
    // ── Project Denim v2 phase 6 (Dec 2026): the PARTNER-SAFE projection, written ONLY by the Netlify function netlify/functions/denim-ledger-sync-background.js (admin SDK, which bypasses rules) ──
    // project_denim_ledger/{orderId-or-CN}: one parcel mirror per Babar order: the same fields the app's parcel loader builds (units, lines, COD, courier money, CPR numbers and dates, status) plus customerName.
    // It NEVER carries Groovy's revenue share or any cost, and no phone / address. Read by the internal three, Babar and accounts (NOT restock: it names customers). No client write, ever.
```

### // END project_denim_ledger
before: `match /project_denim_stock/{sid} {`

```
    // END project_denim_ledger
    // project_denim_stock/main: one summary document: the registry products' variants and stock now, the sold-unit events (no customer, no money) and the run's counts. Read by everyone who may open a Denim tab,
    // restock login included. No client write, ever.
```

### // END project_denim_stock
before: ``

```
    // END project_denim_stock
    // project_denim_names/{orderId} (customer NAME captured by shopify-order-sync for an order with a Denim SKU; name only, tombstoned when redacted) has NO match block ON PURPOSE: a collection with no
    // match block is denied to every client, QA included (the QA harness has no business with customer names). Only the admin SDK (netlify functions) touches it; the ledger function copies the name across.
```

### // ── Shopify Inventory Intelligence ──
before: `match /shopify_products/{doc} {`

```
    // ── Shopify Inventory Intelligence ──
    // Sales + catalog data from Shopify. Server-side functions (service
    // account) write these; app users only read. Require auth so data
    // isn't world-readable. Write is denied to client SDKs — only the
    // Admin SDK (Netlify Functions with service account) bypasses rules.
```

### // ── The Sales Team ▸ Marketing (Sept 2026) ──
before: `function isContentOpsLead() {`

```
    // ── The Sales Team ▸ Marketing (Sept 2026) ──
    // Owners + the Creator & Content Operations Lead. Rules cannot read
    // USER_DEFS, so the role is mirrored here by EMAIL — keep this list in
    // lockstep with every role:'creator_content_ops_lead' entry in
    // js/auth.js (canAccessMarketing / isContentOpsLead there).
```

### // Paid PR approval — the accounts whose USER_DEFS entry carries
before: `function isPaidPRApprover() {`

```
    // Paid PR approval — the accounts whose USER_DEFS entry carries
    // canApprovePaidPR:true, by email. The HARD gate: the lead role can
    // request and pay, never decide.
```

### // Scoring settings — the accounts whose USER_DEFS entry carries
before: `function isScoringAdmin() {`

```
    // Scoring settings — the accounts whose USER_DEFS entry carries
    // canEditScoring:true, by email (Ammar). Everyone in Marketing still
    // READS the bands, since every creator save is scored with them.
```

### // A creator can only be written if the handle lock for its ig_handle
before: `match /creators/{id} {`

```
    // A creator can only be written if the handle lock for its ig_handle
    // points back at it AFTER the write — which is what makes IG-handle
    // uniqueness a server-side guarantee rather than a form check. The
    // client writes the lock and the creator in one transaction.
```

### // One document per handle, naming the creator that owns it. Never
before: `match /creator_handles/{handle} {`

```
    // One document per handle, naming the creator that owns it. Never
    // updated — an existing lock cannot be taken over — and only removed
    // once its creator no longer carries that handle (a rename) or no
    // longer exists.
```

### // Dispatches (M2). A paid_pr dispatch is created only by a Paid PR
before: `match /dispatches/{id} {`

```
    // Dispatches (M2). A paid_pr dispatch is created only by a Paid PR
    // approval (M3). 'on_hold_stock' (Sept 2026) is a state OUTSIDE the
    // four-stage flow — agreed but not shippable yet. The empty status is for rows migrated from the sheet
    // (M7), which recorded none — left blank rather than guessed; the app
    // shows it as "Not recorded". A dispatch never changes creator or type
    // once written:
    // the creator's rollups are computed per creator, so a moved dispatch
    // would leave two creators wrong.
```

### // Organic: any Marketing account. Paid PR: only the approver, and only
before: `allow create: if isMarketing()`

```
      // Organic: any Marketing account. Paid PR: only the approver, and only
      // as part of approving the request it belongs to — the request must
      // be approved and name this dispatch once the batch lands.
```

### // Anyone in Marketing may remove an ORGANIC dispatch logged in error
before: `allow delete: if isMarketing()`

```
      // Anyone in Marketing may remove an ORGANIC dispatch logged in error
      // (Sept 2026 — widened from owners-only so the lead can tidy the log).
      // Two shapes can never be deleted by anyone, because another record
      // names them: a paid_pr dispatch, which its approved request links to
      // with dispatch_id, and a dispatch carrying a discount code, which
      // discount_codes/{id} points at and the nightly rollup counts against.
      // Mirrored by mktDispatchDeleteBlock() in js/marketing.js.
```

### // Paid PR requests (M3). Three kinds of write, each limited to the
before: `match /paid_pr_requests/{id} {`

```
    // Paid PR requests (M3). Three kinds of write, each limited to the
    // fields it owns (the lists match MKT_PR_EDIT_FIELDS /
    // MKT_PAYMENT_FIELDS in js/marketing.js — a test holds them equal):
    //   · anyone in Marketing submits one, pending, as themselves, and may
    //     edit its terms while it is still pending;
    //   · ONLY the approver decides it, once, from pending;
    //   · anyone in Marketing logs the payment on an approved one.
    // An approved amount can never change. Nothing is deleted except a
    // still-pending request, by an owner or by whoever raised it — a
    // decided one is the record of a spending decision and the dispatch,
    // the rollups and any discount code are built on it.
```

### // Discount codes (M4). Created and counted ONLY server-side — the Shopify
before: `match /discount_codes/{id} {`

```
    // Discount codes (M4). Created and counted ONLY server-side — the Shopify
    // secret lives there, and a redemption count is not something a browser
    // should be able to write. Marketing reads them.
```

### // Marketing's own settings. Today one document, niche_tags, holding
before: `match /marketing_settings/{doc} {`

```
    // Marketing's own settings. Today one document, niche_tags, holding
    // the curated tag list the creator form offers. Anyone in Marketing
    // edits it: it is the Content Ops lead's vocabulary, not a permission
    // boundary, and a tag is only ever a label on a creator record.
```

### // ── Pattern Hub — M0: the article registry (PATTERN_HUB_PLAN.md) ──
before: `match /tac_categories/{prefix} {`

```
    // ── Pattern Hub — M0: the article registry (PATTERN_HUB_PLAN.md) ──
    // tac_categories/{PREFIX}: one doc per TAC category, carrying the
    // minting counter (nextNumber). articles/{CODE}: the doc id IS the
    // article code, so uniqueness is the document — a mint is a transaction
    // that reads the article first and refuses if it exists. Readable by
    // anyone signed in (a PO screen will look codes up); written only by the
    // pattern admins. Delete stays owner-only, the fabricin/loans pattern.
```

### // shopify_articles/{CODE}: the Pattern Hub's per-article liveness rollup
before: `match /shopify_articles/{code} {`

```
    // shopify_articles/{CODE}: the Pattern Hub's per-article liveness rollup
    // (status, sizes seen, product image), written by shopify-catalog-sync.js
    // with the Admin SDK — ~336 docs instead of ~1,500 variants. Clients
    // read only, like every other shopify_* collection.
```

### // Inventory Intel article rollup (plan 10, P0): per-article daily arrays,
before: `match /shopify_article_daily/{id} {`

```
    // Inventory Intel article rollup (plan 10, P0): per-article daily arrays,
    // one compact summary list and the run's status, all written by
    // netlify/functions/shopify-article-rollup-background.js with the Admin
    // SDK. Clients read only, like every other shopify_* collection.
```

### // inventory_article_meta/{CODE} (Inventory Intel, sub-phase 1: Ignore).
before: `match /inventory_article_meta/{code} {`

```
    // inventory_article_meta/{CODE} (Inventory Intel, sub-phase 1: Ignore).
    // Per-article notes shared by everyone who opens Inventory Intel. Today
    // only the ignore fields are written; type and season are reserved for
    // the data-fill sub-phase and are validated now so that phase needs no
    // second republish. The doc id IS the article code (upper-case SKU
    // prefix). ANY signed-in user may write (Afnan's decision) - signedIn()
    // excludes the QA account, so QA reads (isQaRead) and never writes.
    // Restore is an update that clears the ignore fields, so nothing is
    // ever deleted. ignoredUntil is a plain YYYY-MM-DD day (the PKT day the
    // article returns) compared by the client at read time; nothing is
    // written when it expires. Mirror: _SI_META_FIELDS in js/shopify.js
    // (held equal by tests/shopify-ignore.test.js).
```

### // ── Pattern Hub — M2: blocks and the hook rack ──
before: `match /patterns/{id} {`

```
    // ── Pattern Hub — M2: blocks and the hook rack ──
    // patterns/{id}: one physical block (all sizes bundled). The article→
    // block link lives on articles/{code}.patternId, never here. Code and
    // creation fields are immutable once written.
```

### // A revision is the record of a physical correction. APPEND-ONLY,
before: `match /revisions/{n} {`

```
      // A revision is the record of a physical correction. APPEND-ONLY,
      // like fabric_movements and the board activity feed — the history
      // cutting acted on must not be editable after the fact.
```

### // pattern_notices/{id}: what cutting has to update, raised with the
before: `match /pattern_notices/{id} {`

```
    // pattern_notices/{id}: what cutting has to update, raised with the
    // revision. Only the four acknowledge fields may ever change, and only
    // cutting or an admin may change them — the Marketing M3 shape. The
    // JS list _PTN_ACK_FIELDS is asserted equal to this hasOnly list.
```

### // pattern_slots/{H-S}: the lock that makes a rack slot exclusive —
before: `match /pattern_slots/{key} {`

```
    // pattern_slots/{H-S}: the lock that makes a rack slot exclusive —
    // written in the same transaction as the block's hook/slot, so two
    // blocks can never share one. Exactly 50 possible ids.
```

### // pom_templates/{id}: the points of measure a block's grid is built
before: `match /pom_templates/{id} {`

```
    // pom_templates/{id}: the points of measure a block's grid is built
    // from (top · pant · short · jacket), editable in-app. Deleting a point
    // here never touches a block's recorded numbers — those live on
    // patterns/{id}.grid and are cleared there, on purpose.
```

### // settings/{doc}: small app-level switches. Today only
before: `match /settings/{doc} {`

```
    // settings/{doc}: small app-level switches. Today only
    // settings/pattern_hub.poIntegration — whether a PO carries its
    // pattern code and hook. Everyone reads it (a PO page asks); an OWNER
    // alone flips it, since it changes what every PO prints.
```

### // ══ Production Ops data layer (12 Oct 2026) ═════════════════════════════
before: ``

```
    // ══ Production Ops data layer (12 Oct 2026) ═════════════════════════════
    // NEW collections only; nothing existing is opened or changed. Every read is
    // 'isQaRead() || signedIn()' (the repo convention: tests/qa-read-guard.test.js).
    // Every write is limited by key lists that js/ph-write.js mirrors
    // (PH_*_FIELDS; tests/ph-data.test.js holds them equal), carries a revision
    // that moves by exactly one, and names the caller (phBy). Nothing is deletable
    // (a draft is abandoned, a master retired). Run in the emulator by
    // tests/rules-emulator-ph.js. REPUBLISH REQUIRED: until it is, every read and
    // write below is default-denied and the loaders say so by collection name.
```

### // po_drafts/{DRAFT-…}: a PO entered on a PC before it has a number. 'issued' is the
before: `match /po_drafts/{id} {`

```
    // po_drafts/{DRAFT-…}: a PO entered on a PC before it has a number. 'issued' is the
    // TERMINAL status (14 Oct 2026): reachable only from 'ready', only by a manager, only
    // in the same commit that creates the pos document (see phDraftStep / phIssueOk).
```

### // Draft transitions (r = stored, d = written). 'abandoned' is TERMINAL: the first
before: `function phDraftStep(r, d) {`

```
    // Draft transitions (r = stored, d = written). 'abandoned' is TERMINAL: the first
    // clause admits only a stored draft or ready draft, so an abandoned draft can neither
    // be edited, re-abandoned (no rewrite of who/why), revived nor sent back.
    //   draft     -> draft      edit            audience   (po, rev, updated*)
    //   draft     -> ready      mark ready      audience   (readyAt number, readyBy = caller)
    //   ready     -> draft      send back       managers   (sentBackAt number, sentBackBy = caller, reason 1..500)
    //   draft     -> abandoned  abandon         audience   (abandonedAt number, abandonedBy = caller, reason 1..500)
    //   ready     -> abandoned  abandon         managers   (same keys; the floor (uzaib) cannot abandon a ready draft)
    //   ready     -> issued     issue as PO     managers   (issuedAt number, issuedBy = caller, poId; the same commit creates
    //                                                        a NEW pos/{poId} that names this draft -- phIssueOk; 'issued' is terminal)
    //   ready -> ready, draft -> issued, anything leaving issued: refused.
```

### // The pos document an issue creates: the id is a PO number, it did NOT exist before this
before: `function phIssueOk(d) {`

```
    // The pos document an issue creates: the id is a PO number, it did NOT exist before this
    // commit, it exists after it, and it names this draft and this issuer. (exists() reads the
    // state before the commit, existsAfter()/getAfter() the state after it.)
```

### // ph_article_instructions/{CODE}: the standing product instructions of one article (id = article code):
before: `match /ph_article_instructions/{code} {`

```
    // ph_article_instructions/{CODE}: the standing product instructions of one article (id = article code):
    // placements, Pantone colours, embroidery codes, notes. Managers write, everybody signed in reads (the floor
    // reads it). No delete. rev counts the saves; every save also writes revisions/{rev}, a FULL snapshot, in the
    // same transaction (the patterns/revisions precedent). The rules cannot loop over a list, so the list SIZES
    // are capped here and each element (hex #RRGGBB, text lengths) is cleaned by the app (js/ph-core.js).
```

### // po_marks/{PO-nnn}: the managers' marks on ONE PO (priority, hold with a reason, a highlight colour, a short custom
before: `function phMarkAtOk(v) {`

```
    // po_marks/{PO-nnn}: the managers' marks on ONE PO (priority, hold with a reason, a highlight colour, a short custom
    // label) plus a comment counter. Managers (afnan, ammar, mustafa) write; everybody signed in reads, which is how the
    // cutting floor (Kashif, uzaib) SEES every mark and can never create, edit or remove one. NO delete. A mark never
    // touches the pos document or its history. rev counts the saves. `marks` holds only what is set: an absent key is
    // "not marked" (priority 'normal' is stored as nothing). The comment thread is the append-only sub-collection `notes`;
    // each comment bumps noteCount in the same commit (the note's `seq` must equal the parent's noteCount afterwards).
    // Clock window: every stored time is a whole number of ms within two days of the server clock (the history-row precedent).
    // Mirror: js/ph-write.js PH_MARKS_* lists and js/ph-core.js PH_MARK_*; tests/ph-marks.test.js holds them equal.
```

### // QC Department Phase 0: tolPct / tolBasis are OPTIONAL (a flow:2 recon created from now on carries both: 2 / 'total' = 2 % of
before: `return d.keys().hasOnly(['poId','status','rev','cutLock','lotCount','voidCount','lastLotAt','overrid`

```
      // QC Department Phase 0: tolPct / tolBasis are OPTIONAL (a flow:2 recon created from now on carries both: 2 / 'total' = 2 % of
      // the PO total, none under 40 units; every older recon has neither and keeps its 2 %-per-size rule). Both or neither; 'total'
      // only on a flow:2 PO; never changed after create (no update step lists them).
```

### // po_qc_lots/{PO-nnn}-{13-digit ms}-{4 chars}: append-only. The id carries the PO id (bound to the row's poId), and the
before: `function phqcLotIdOk(row, poId) {`

```
    // po_qc_lots/{PO-nnn}-{13-digit ms}-{4 chars}: append-only. The id carries the PO id (bound to the row's poId), and the
    // PO's reconciliation must be written in the SAME commit with lotCount == this row's seq (and rev + 1). A row is never
    // edited: it can only be voided (live -> void, with a reason), by a manager, or by the person who received it within
    // 24 hours, while the reconciliation is open, and the reconciliation's voidCount moves by one in the same commit.
```

### // Faizan's rows in a PO's append-only history: ONLY the QC row types, under the same shape as every history row. A
before: `match /pos/{doc}/history/{row} {`

```
    // Faizan's rows in a PO's append-only history: ONLY the QC row types, under the same shape as every history row. A
    // SEPARATE match on the same path (rules OR across matches), so the pos block above stays byte-for-byte what it was;
    // the Production Ops team keeps writing every type through that block. Mirror: js/ph-write.js PHQC_FLOOR_HIST_TYPES.
```

### // ph_settings/main and ph_settings/counters. A NEW collection rather than the
before: `match /ph_settings/{doc} {`

```
    // ph_settings/main and ph_settings/counters. A NEW collection rather than the
    // existing settings/{doc}, whose write is owner-only: the managers (Mustafa
    // runs production) must be able to set the daily capacity and skip days.
    // main      managers write the values; only an OWNER may touch pcOnlyHard.
    // counters  the id counter for cutting_masters (NOT counters/main, which is
    //           never written by this layer); it can only go up.
```

### // skipDays: the rules language has no loop, so the ELEMENTS of this list (day strings,
before: `function phWeekdaysOk(l) {`

```
    // skipDays: the rules language has no loop, so the ELEMENTS of this list (day strings,
    // YYYY-MM-DD) cannot be checked here -- only that it is a list of at most 5000. js/ph-write.js
    // stores what js/ph-core.js resolved (valid days only), and the core's settings resolver
    // drops any element that is not a day (phIsDay) and reads at most 5000, so a bad element
    // written by a modified client is ignored, not a way to break the calendar. offWeekdays is short enough (<= 6) to check element by
    // element: each is a weekday number 0..6 (Sunday = 0).
```

### // ══ The Board (Sept 2026) ═══════════════════════════════════════════
before: ``

```
    // ══ The Board (Sept 2026) ═══════════════════════════════════════════
    // One object: an item. An item with a date is on the calendar, an item
    // in a list is a to-do, an item can be both. See BOARD.md.
    //
    // NOTE FOR THE CLIENT, because rules are not a query filter: every read
    // rule below is a TWO-CLAUSE condition, so a single broad query whose
    // safety depends on a field outside its where() is REJECTED outright
    // rather than silently returning less. Each clause therefore gets its
    // own single-field query, merged client-side -- exactly what
    // loadNotesData() and loadBoardsData() already do.
```

### // board_lists/{id}: a shared list has an admin and members; a private
before: `match /board_lists/{id} {`

```
    // board_lists/{id}: a shared list has an admin and members; a private
    // list has only its admin. Query as: kind=='shared' + memberUids
    // array-contains uid, OR adminUid == uid.
```

### // THE LOCK IS THE POINT OF THE WHOLE PRODUCT, and it is enforced
before: `allow update: if isBoardUser()`

```
      // THE LOCK IS THE POINT OF THE WHOLE PRODUCT, and it is enforced
      // here rather than in the UI: on a locked item only the locker (or a
      // Board owner) may change `date`, `dueAt`, `locked` or `lockedBy`.
      // Everything else -- comments, steps, notes, files, status,
      // assignees -- stays open to the people doing the work. Locked is not
      // frozen; it means one person moves the date. See tbLockOk() above.
```

### // Comments: readable exactly as far as the item is. Editing and
before: `match /comments/{c} {`

```
      // Comments: readable exactly as far as the item is. Editing and
      // deleting are your own only; a Board owner may delete one for
      // moderation, matching the fabricin/loans pattern elsewhere here.
```

### // Activity is APPEND-ONLY -- the same principle as fabric_movements
before: `match /activity/{a} {`

```
      // Activity is APPEND-ONLY -- the same principle as fabric_movements
      // and the mood-board activity feed. A log that can be edited is not
      // a log, and "ammar overrode a lock" has to survive whoever it
      // inconveniences.
```

### // NOTE: The Board writes its notifications into hrm_notifications
before: ``

```
    // NOTE: The Board writes its notifications into hrm_notifications
    // (already `signedIn()` above) rather than a collection of its own, so
    // it inherits the existing bell and unread badge. There is deliberately
    // no board_notifications match block -- see _tbNotify in
    // js/theboard.js.
```

### // ═══════════════════════════════════════════════════════════════════
before: `function isMasterAccounts() {`

```
    // ═══════════════════════════════════════════════════════════════════
    // Master Accounts (M1.2, Sept 2026) — THE APP'S FIRST OWNER-ONLY READS.
    //
    // Every other collection in this file is readable by some wider group
    // (usually any signed-in user). These are not: the books are read and
    // written by Afnan and Ammar alone (MASTER_ACCOUNTS_PLAN.md §19, §29).
    // A manager, Raees, Umair and anyone signed out are refused a READ, not
    // merely a write. There is deliberately NO catch-all: an ma_* / ma_sv_*
    // collection not named below stays default-deny.
    //
    //   - No client delete on ANY ma_* collection, ever. A document is
    //     voided, never removed.
    //   - Writes are bound to the caller: `by` is the username of the
    //     signed-in email (maUser()).
    //   - A document (journal, transfer, count) changes in exactly four
    //     shapes: EDIT (rev + 1, edits[] grows by one row naming the
    //     changed fields), VOID (a transition, never a rewrite), CONFIRM
    //     (a pending transfer, by the named person or on paper by an
    //     owner), REVIEW (the two review fields).
    //   - The period lock is read HERE, not only in the form: a create,
    //     edit, void, confirm or review dated in a quarter whose ma_closes
    //     doc is locked and not reopened is refused. The quarter, month and
    //     fiscal year on the document must be the ones its date falls in
    //     (fiscal year from 1 JULY — hardcoded; a change to
    //     MA_DEFAULT_SETTINGS.fiscalYearStart needs maQuarterOfDay and
    //     maFyOfDay changed with it).
    //   - M1.6a: a transfer's confirmation is DERIVED from whose hands its
    //     holders are in (maTrWho — MA_HANDS in js/ma-core.js), never the
    //     form's choice; an edit never moves a status or a confirmation; an
    //     edit that moves money names it (amount and tax are not derived).
    //   - ma_audit is append-only and written NOW (its `at` within five
    //     minutes of the server's clock); ma_backups and ma_shares are
    //     server-only (Admin SDK).
    //   - M2.4: the couriers. ma_cpr holds PostEx's DERIVED documents (the
    //     nightly rollup's, Admin SDK — an owner may only review or dispute
    //     one) and the owners' TYPED TCS / Bykea statements; ma_collection
    //     is the cash counted against them, confirmed through the same
    //     holder map as a transfer; ma_runs is server-only. What needs a
    //     loop — the covers' sum, a statement's lines — stays the client's
    //     and the nightly rollup's. One live collection per CPR is held by
    //     ma_claims (review S2, maClaimOk).
    // Run in the emulator: tests/rules-emulator-ma.js. Mirror of
    // MA_OWNERS in js/ma-core.js.
    // ═══════════════════════════════════════════════════════════════════
```

### // A real month (01–12) and day (01–31) — security F4: '2026-00-01'
before: `function maDayOk(d) { return d is string && d.matches('^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3`

```
    // A real month (01–12) and day (01–31) — security F4: '2026-00-01'
    // passed the old pattern and sorted outside every month and quarter.
    // Whether 30 February exists is the client's maIsDay: a pattern cannot
    // count the days in a month.
```

### // Whose hands a holder is in — MA_HANDS in js/ma-core.js, read off
before: `function maHands() { return {'1010': 'raees', '1011': 'afnan', '1012': 'ammar', '1040': 'umair'}; }`

```
    // Whose hands a holder is in — MA_HANDS in js/ma-core.js, read off
    // MA_CHART; tests/master-accounts.test.js holds the two equal. The
    // drawer (1010, MA_DRAWERS) is Raees's hands in BOTH directions: its
    // balance is his Store Accounts book until M8, so money into or out of
    // it waits until he has recorded it there (money F9).
```

### // Who must confirm a transfer (maTransferConfirm): the person whose
before: `function maTrWho(from, to, by) {`

```
    // Who must confirm a transfer (maTransferConfirm): the person whose
    // hands it reaches; out of the drawer to a holder nobody holds, Raees.
    // Nobody when the recorder IS that person — except where the drawer is
    // on either side: there even the receiver's own entry waits.
```

### // A transfer is born with the map's answer — never the form's (security
before: `function maTrBornOk(d) {`

```
    // A transfer is born with the map's answer — never the form's (security
    // F2): pending exactly when someone must confirm, that someone named,
    // and "on paper" exactly when they cannot sign in to the books.
```

### // A transfer that waits for — or was confirmed by — someone keeps its
before: `function maTrEditOk(o, n, k) {`

```
    // A transfer that waits for — or was confirmed by — someone keeps its
    // route, amount and day: void it and record it again (money F6). One
    // nobody had to confirm may be re-routed only to where nobody has to:
    // an edit cannot start a confirmation. A transfer recorded before
    // M1.6a (when the drawer posted at once) is judged by the map too.
```

### // A missing close doc is "not locked" — guarded by exists() so get()
before: `function maLocked(q) {`

```
    // A missing close doc is "not locked" — guarded by exists() so get()
    // is never called on a document that is not there.
    // KNOWN GAP (review S6): an M2 document posts on OTHER days than its own
    // (a statement's lines, a collection's opening pair), so maLocked of its
    // own quarter does not cover every quarter it posts into — the lock must
    // before a screen closes a quarter (M11).
```

### // A holder is a CODE: a string of four digits, the first not 0 — the
before: `function maCodeOk(c) { return c is string && c.matches('^[1-9][0-9]{3}$'); }`

```
    // A holder is a CODE: a string of four digits, the first not 0 — the
    // chart's own shape (maCodeOk in js/ma-core.js). It was never checked
    // (V3, 29 Sept 2026): 1010 the NUMBER is in no list of codes, so the
    // derived confirmation above looked straight past the drawer and a
    // hand-written transfer out of it posted at once; "1010 " (a trailing
    // space) is no holder at all, and posted money into MCB from nowhere.
```

### // What a document moves, in the shape maValidate allows (amount.whole,
before: `function maShapeOk(dt, d) {`

```
    // What a document moves, in the shape maValidate allows (amount.whole,
    // count.value). A journal or a transfer moves whole rupees ABOVE zero:
    // a negative amount posts the other way round — 1012 → 1011 at
    // −₨5,00,000 put the money INTO Ammar's hands with nobody confirming.
    // A count is of whole rupees, zero or more, held against a whole-rupee
    // book; its amount is the size of its difference (maCountOk), so 0 when
    // the count matches the book — the one amount that may be zero. The
    // journal kinds that move money through ONE holder name it as a code
    // (MA_JOURNAL_KINDS' holder kinds — a test holds the list equal); the
    // kinds with their own lines stay the KNOWN LIMIT below.
```

### // ── M2.4: the couriers in the books (ma_cpr, ma_collection, ma_runs) ──
before: `function maCouriers() { return ['postex','tcs','bluex','bykea']; }`

```
    // ── M2.4: the couriers in the books (ma_cpr, ma_collection, ma_runs) ──
    // Mirrors js/ma-core.js — MA_COURIER_IDS, MA_STATEMENT_COURIERS,
    // MA_ST_MAX_LINES, MA_CL_MAX_COVERS, MA_DISPUTE_STATES — held equal by
    // tests/master-accounts.test.js.
```

### // A TYPED courier statement (TCS, Bykea): COD delivered in whole rupees
before: `function maStatementShapeOk(d) {`

```
    // A TYPED courier statement (TCS, Bykea): COD delivered in whole rupees
    // above zero, 1 to 200 lines, at least one parcel. KNOWN LIMIT (the
    // rules cannot loop): each line's day, its quarter's lock, and that the
    // totals are the sum of the lines are the client's (maValidate).
```

### // A collection: a holder CODE; cash counted in whole rupees above zero,
before: `function maCollectionShapeOk(d) {`

```
    // A collection: a holder CODE; cash counted in whole rupees above zero,
    // against `expected` (the net of what it covers, whole rupees); the
    // difference is the one the builder derives; one of the four couriers;
    // at most 40 statements named, each with its snapshot; and TCS's credit
    // lands in the TCS account (1060) — and only TCS's does.
    // KNOWN LIMIT (the rules cannot loop): that the covers are those CPRs'
    // own nets and that `expected` is their sum are held by the client
    // (maValidate, and the page's re-read inside the transaction) — not
    // here. "One live collection per CPR" is ma_claims' (maClaimOk).
```

### // Who confirms a collection (maCollectionConfirm): the transfer's map
before: `function maClWho(holder, by) {`

```
    // Who confirms a collection (maCollectionConfirm): the transfer's map
    // with no "from" — the person whose hands the holder is (maHands()). The
    // recorder who IS that person has confirmed by recording, except into
    // the drawer (maDrawers()): there Raees records the cash in Store
    // Accounts first. A holder in nobody's hands (MCB, the TCS account)
    // posts at once.
```

### // A collection that waits for — or was confirmed by — someone keeps its
before: `function maClEditOk(o, n, k) {`

```
    // A collection that waits for — or was confirmed by — someone keeps its
    // holder, amount and day (MA_CL_LOCKED); one nobody had to confirm may
    // move only to a holder where nobody has to: an edit cannot start a
    // confirmation (the transfer's maTrEditOk).
```

### // A DERIVED document (PostEx's days, opening and receipts) is the
before: `function maDisputeOk() {`

```
    // A DERIVED document (PostEx's days, opening and receipts) is the
    // nightly rollup's (Admin SDK): an owner may only review it or open /
    // resolve a dispute on it — never its figures, status, sig, edits or
    // flags, and never void it (the rollup voids one PostEx stops reporting).
    // A dispute: `dispute` and its history `disputes` are the only keys that
    // move; opened by the caller with a reason and stamped NOW (within five
    // minutes of the server's clock) — and ONLY when none is open (review
    // S7: a fresh "open" could replace the open one, or overwrite a
    // resolution); resolved by the caller, stamped now, the opening kept as
    // it was. Each open and each resolve appends exactly ONE row to
    // `disputes` — by the caller, carrying the same stamp and the same words
    // — with every earlier row untouched (the edits[] rule). Never inside a
    // locked quarter, never on a void document. maDisputePatch in
    // js/ma-core.js builds exactly this.
```

### // CLAIMS (review S2): one live collection per CPR, held HERE and not only
before: `function maClaimOk(docId) {`

```
    // CLAIMS (review S2): one live collection per CPR, held HERE and not only
    // in the page — two tabs could each record the same CPR, because the
    // page's check read ma_collection outside its own transaction. The claim's
    // id IS the covered document's id; it names the collection that covers it
    // (a CL number), or null once that collection is void. Claiming for X
    // needs X to name this document among what it covers AFTER the write
    // (getAfter: the same transaction writes both) and to be live, and the
    // claim it replaces to name no LIVE collection — absent, released, or
    // one that is void after this write. Releasing needs the named
    // collection to be void after the write (the void writes both). Always
    // by the caller, stamped now; never deleted. Every claim a collection
    // writes reads the same collection document, so 40 CPRs cost one read.
    // maClaimFor / maClaimRelease / maClaimLive in js/ma-core.js.
```

### // A new collection claims what it covers in the same write: its FIRST
before: `function maClClaimedOk(docId) {`

```
    // A new collection claims what it covers in the same write: its FIRST
    // statement's claim must name it after the write. So a page from before
    // claims (a cached build) cannot record a collection at all and must
    // refresh; the rest of its claims are the page's (the rules cannot
    // loop, and one read per statement would cost 40).
```

### // The day the books went live: ma_settings/main's goLive when it is a
before: `function maGoLive() {`

```
    // The day the books went live: ma_settings/main's goLive when it is a
    // day, else the default — maSettings in js/ma-core.js, whose
    // MA_DEFAULT_SETTINGS.goLive a test holds equal to the one here. A
    // document dated before it is `historical` (maBuildDoc).
```

### // CREATE: by the recorder, at rev 1, with no history, in its own period
before: `function maDocCreateOk(dt, docId, statuses) {`

```
    // CREATE: by the recorder, at rev 1, with no history, in its own period
    // — and with NO confirmation, review or void (security F2: those keys
    // are set only by maConfirmOk, maReviewOk and maVoidOk). A transfer's
    // status, confirmBy and confirmPaper are the map's answer (maTrBornOk);
    // a journal or a count carries no confirmation at all; a count's
    // difference is what was counted less the book.
    // KNOWN LIMIT: journal lines cannot be checked here — the rules
    // language has no loop over a list. A general journal that moves money
    // between two holders (refused), pays out of a holder with no bill or
    // payee (flagged), or opens an account a second time (flagged) is held
    // by maValidate in the client ONLY (js/ma-core.js, money F12). The same
    // reach, and the same limit: a Money out or Money in whose `account`
    // is a holder (the client's account.money), and a tax block's rate
    // outside 0–100% (tax.rate) — a hand-written one can move money into a
    // holder, which a journal can already do (journals need no
    // confirmation). Codes, amounts and signs ARE checked (maShapeOk).
```

### // EDIT: identity AND STATUS unchanged — an edit never starts, ends or
before: `function maEditOk(dt, editable) {`

```
    // EDIT: identity AND STATUS unchanged — an edit never starts, ends or
    // moves a confirmation, a review or a void (money F6) — rev + 1, and
    // edits[] = old edits + ONE row by the caller. Every changed field is
    // one the type allows (MA_EDIT_FIELDS) or one the builder derives again
    // (MA_EDIT_DERIVED — both held equal to js/ma-core.js by a test); every
    // changed field outside the derived set is NAMED in the row, and the
    // row names nothing that did not change (§29). amount and tax are NOT
    // derived: they are what posts, so an edit that moves money names them
    // (security F1). `flags` are the edit's own live flags; the review may
    // only be CLEARED here, and must be when a figure moved (money F8) —
    // maReviewOk alone sets it.
    // V3 (29 Sept 2026): the edited document keeps the shape a new one must
    // have (maShapeOk: codes, whole rupees, no negative amount); the row
    // names only fields an edit may change (maEditDiff never names a
    // derived one — a row naming only "flags" emptied them with nothing
    // visible changed); the row is written NOW, within five minutes of the
    // server's clock like an audit row (the page stamps both in the same
    // transaction), so it cannot be dated 0; and `historical`, derived from
    // the date and goLive, may only move to what those two say.
```

### // REVIEW: the only way the review fields are SET — in the reviewer's
before: `function maReviewOk() {`

```
    // REVIEW: the only way the review fields are SET — in the reviewer's
    // own name, and never inside a locked quarter (security F3b: review and
    // un-review both change a closed quarter's record).
```

### // RE-LOCK (security F3b): a quarter that is not locked now — reopened,
before: `function maRelockOk(q) {`

```
    // RE-LOCK (security F3b): a quarter that is not locked now — reopened,
    // or born unlocked before the create rule refused that — goes back to
    // locked in the re-locker's name. The reopen it ends is kept in
    // `reopens`, and the batch must CREATE the audit row that says so
    // (`relockAudit`: absent before this write, present after, a `relock`
    // of this quarter by this owner). Built by maCloseRelock (js/ma-core.js).
```

### // M2.4 — courier statements. Two families in one collection: DERIVED
before: `match /ma_cpr/{docId} {`

```
    // M2.4 — courier statements. Two families in one collection: DERIVED
    // (PostEx's days, opening, receipts — written ONLY by the nightly rollup,
    // Admin SDK) and TYPED (TCS, Bykea: CS-27-0001, an owner's). An owner
    // creates a typed one only (maStatementCreateOk); on a derived one an
    // owner may review or dispute, nothing else; a typed one is edited,
    // voided and reviewed like any document, and stays typed. KNOWN LIMIT:
    // "not while a live collection covers it" (void.collected, edit.collected)
    // needs a query the rules cannot make — the client's (maVoidIssues,
    // maValidate).
```

### // A collection: the cash counted against one or several statements
before: `match /ma_collection/{docId} {`

```
    // A collection: the cash counted against one or several statements
    // (CL-27-0001), born with the holder map's answer (maClBornOk), confirmed
    // like a transfer (maConfirmOk).
```

### // Quarter closes: born LOCKED (a close born unlocked could never be
before: `match /ma_closes/{q} {`

```
    // Quarter closes: born LOCKED (a close born unlocked could never be
    // locked — security F3b), reopened by an owner with a reason, re-locked
    // by an owner in the same batch as the audit row that says so. Never
    // deleted.
```

### // The audit trail is append-only, and a row is written NOW: its `at`
before: `match /ma_audit/{id} {`

```
    // The audit trail is append-only, and a row is written NOW: its `at`
    // within five minutes of the server's clock, so a row cannot be
    // back-dated (security F3). Who it was is `by` — bound to the signed-in
    // person — and the trail shows the name derived from it, never the
    // stored byName.
```

### // Share links are made and withdrawn ONLY by the ma-share function
before: `match /ma_shares/{token} {`

```
    // Share links are made and withdrawn ONLY by the ma-share function
    // (Admin SDK), in the same write as their audit row; the page only
    // reads the list. An owner writing one directly could pick its token
    // and skip the audit (security F3).
```

### // ════════════════════════════════════════════════════════════════════════
before: `function isGpManager() { return signedIn() && userEmail() in ['abbas@groovy.op','mustafa@groovy.op',`

```
    // ════════════════════════════════════════════════════════════════════════
    // Gate Pass Phase 6 (Dec 2026): PARTIES and SETTINGS. Two NEW collections; nothing existing changed.
    //   gp_parties/{key}   the vendor / party record. The id IS the party key (lower-case letters, digits, "_", at most 60: gpcPartyKey in
    //                      js/gp-core.js). Read: every signed-in user (QA too). Create / update: the four people who may also edit a pass
    //                      (abbas, mustafa, afnan, ammar - by EMAIL, never by role; Arfat gets none). No delete (retire with active:false).
    //   gp_settings/main   the Gate Pass settings. Read: every signed-in user. Create / update: Mustafa and the owners only. One document;
    //                      only the values that are NOT the default are stored; each save carries a reason in log[0]. No delete.
    // Shape and identity only: the rules cannot recompute a key from a name, loop a list or judge what an alias means. The app builds every
    // write with gpcPartyBuild / gpcSettingsBuild (js/gp-core.js). Mirror: GPC_PARTY_USERS / GPC_SETTINGS_USERS / GPC_PARTY_FIELDS /
    // GPC_SETTINGS_FIELDS in js/gp-core.js; tests/gp-parties.test.js holds each list equal to the one here.
```

### // END gp_settings
before: `function gpPassCreateKeys() {`

```
    // END gp_settings
    // ════════════════════════════════════════════════════════════════════════
    // Gate Pass Phase 9 (Dec 2026): PUBLISH B. The permission gates the app already applies, made real at the database.
    //   gatepasses   create: any signed-in user, in the one well-formed shape (gpPassCreateOk). update: abbas / mustafa / afnan / ammar only
    //                (isGpManager, by EMAIL, never by role; Arfat gets none), with rev +1 and a log that grows by one entry written by the caller;
    //                `voided` only by an owner; the identity and stock keys never change. A non-manager may write ONLY: the return bookkeeping of
    //                a return recorded in the SAME commit (keys returnedQty / returnStatus / expectReturn / closedAt, bound to the new returns
    //                document through the counter), `cashLedgerId` once on a sale pass, `gateOut` once and `photos` additions when the matching
    //                extra is switched on in gp_settings. delete: owners; Mustafa only for a fabric ISSUE (the Fabric page's own delete).
    //   returns      create: any signed-in user, in the app's shape, naming a pass that exists and moving that pass's returnedQty in the SAME
    //                commit. update (edit / void of a return): owners only. delete: nobody.
    //   gatepass_edit_requests  create: any signed-in user (requestedBy is the caller, status pending). update: review fields only, by the
    //                managers for an EDIT request and by the owners for every other kind. delete: owners.
    // Shape and identity only: the rules cannot check a quantity against the pass, loop a list or recompute a stock figure. A hand-written
    // write by a manager can still say anything the allowed keys allow; what is closed is the floor (everyone else). counters stays open (every
    // module mints numbers through it). Mirror lists: GPE_MANAGE / GPE_OWNERS in js/gp-edit.js and GPC_* in js/gp-core.js;
    // tests/gp-rules-lists.test.js holds the email lists here equal to them.
```
