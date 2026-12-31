# Store Accounts (moved verbatim from CLAUDE.md)

## Store Accounts (Sept 2026) — REPLACES the Store Cash Ledger

Afnan: *"set up accounts for Groovy in Groovy Ops … the first wave is petty
cash: petty cash is managed by Raees in store."* Then, explaining Raees's
actual job, it turned out to be **purchasing + accounts payable + metered
consumables** with a cash drawer inside it — vendors on credit or cash
terms, monthly bills, Noman the rider buying with floats, every purchase
carrying a **rate**, water and gas **metered daily** and billed monthly,
Excel by date range, a **uniform** log. He declined a question round
(*"think better than I do and start building"*), so every decision is
Claude's and is recorded in **`ACCOUNTS_PLAN.md`** to be overruled there.

**`js/store-cash.js` is DELETED, not patched.** Its study (23 Sept 2026)
found ten defects, the load-bearing ones: four equal wallets and no
petty-cash model; the primary "→ Issue" button posted `kind:'issue'` with
`category:null`, so that spend never appeared in any report; a stored
`balance` on each account doc rewritten on **every page open** from a
5,000-row capped replay (past 5,000 rows every open would write a wrong
number); no void — tapping a row cloned it into a new entry; every entry
stamped UTC-today; categories welded to vendors. The new module is
`js/store-accounts.js`; the old collections are read-only history behind
an owner-only **Import legacy** button (idempotent, `legacyId`).

- **ONE entry shape, `acct_entries`, effects DERIVED.** `_acctEffect(e)` is
  the single definition of what an entry does to Cash, MCB, a vendor's
  payable and a runner's float; the ledger, both books, the vendor
  statement, the KPI tiles and every Excel sheet read it. **No balance is
  stored anywhere.** Types: `purchase | payment | cash_in | transfer |
  float_out | float_in | adjust | opening`.
- ~~**Two money accounts, `cash` and `mcb`** — Afnan: "other bank options
  are irrelevant".~~ **REVERSED Oct 2026 — see "the banks" below: four
  accounts, Cash and three banks.** The gate-pass fabric sale
  (`js/gatepass.js`) posts a `cash_in` through `window.acctPostSale()`
  (typeof-guarded); it used to post to the old ledger and would have silently
  no-op'd.
- **The banks: MCB, GROOVY MCB and UBL (Oct 2026, branch
  `claude/fervent-wright-vj496b`).** Afnan: *"UBL is a separate bank, GROOVY
  MCB is the second MCB account."* `ACCT_ACCOUNTS` is THE ONE ordered list —
  `cash` "Cash in hand" (the drawer), `mcb` "MCB Bank" (short "MCB",
  unchanged), `groovymcb` "GROOVY MCB Bank" (short "GROOVY MCB"), `ubl` "UBL
  Bank" (short "UBL"); `ACCT_BANKS` is the three with `bank:true`. Each
  carries `proof` (a payment / runner settlement from it needs the transfer
  proof — true on all three banks, `_acctNeedsProof`) and `sale` (offered by
  the gate-pass sale picker — Cash and MCB only, `_acctSaleAccounts`).
  Everything that special-cased `mcb` now iterates the list: `_acctEffect`'s
  `fx` and `_acctBalances` seed one slot per key (`_acctZeroAccounts`, so a
  new key is never NaN), the ledger tabs (`_acctViews`: All entries · Cash
  book · MCB book · GROOVY MCB book · UBL book · Payables — `.acct-booktabs`
  WRAPS at every width; the layout probe clips "Payables" at 420px without
  it), a tile per account, the page head, the All-entries columns, every
  form's chips (payment and runner-settle Paid from, cash-in Into and
  "Arrived as" — Physical cash or `<bank> transfer`, purchase Paid via,
  transfer From/To any pair incl. bank → bank, float, adjustment), the entry
  detail's Effect, the admin edit's Account / To / Source selects, and the
  Excel workbook (Summary row per account, one `<short> book` sheet per
  account, a `<short> ±` column per account in All entries).
  - **Nothing migrates and no stored document is rewritten.** Existing rows
    keep `account:'mcb'` / `via:'mcb'` and read exactly as before ("Cash in ·
    MCB transfer"). `via` is `'cash'` or a bank key (`_acctViaText`).
  - **Month close counts each bank**: a "statement balance" field per bank
    beside its book; blank means it matches (my call, flagged), a figure that
    differs posts an `adjust` on THAT bank dated the last day, with the
    shared note (required when any variance). The close doc keeps `cashBook`
    / `mcbBook` and adds `books:{key:amt}` and `bankCounts`;
    `_acctCloseBook` reads `books` first, else `<key>Book`, so an old close
    still seeds Cash and MCB and the new banks start at zero.
  - **Who records: owners AND Raees** (Afnan, Oct 2026: "both can") —
    Store Accounts' existing entry permission, unchanged (`_acctCanEntry`,
    mirrored by `isStoreAccounts()`). Raees's own-edit, voids and the
    owner-recorded pending cash-in work on the new banks as on MCB (tested).
  - **Unchanged on purpose:** warehouse sales (bank transfer → `mcb`,
    `WHS_ACCT_OF`, and `whConfValid` at `firestore.rules` line 366 still
    `d.account in ['cash','mcb']` — widening it would need that rule plus a
    republish) and the gate-pass sale picker (Cash / MCB). `acctPostSale`
    and the legacy import now keep any money-account key instead of
    collapsing a non-`mcb` key to Cash (unreachable from today's callers).
  - **`firestore.rules` NOT changed, no republish.** Read: `acct_entries`
    create has no field list on `account` (lines 375-376), `acctOwnEdit`
    lets `account` / `toAccount` / `via` change without an enum (351),
    `acct_closes` create is `isOwner()` with no field list (391); the only
    account enum is `whConfValid` (366), warehouse only.
  - **Master Accounts — a record of Afnan's decision, not a build:** not
    now. Store Accounts is the SOLE book for `groovymcb` and `ubl`; Master
    Accounts reads only `_acctBalances().cash` (the 1010 mirror) and no
    bank, and nothing in `js/master-accounts.js`, `js/ma-core.js` or any
    `ma_*` rule changed. Store `mcb` ≈ MA `1020` is the plan's own claim,
    unverified. If the banks are ever added to Master Accounts, each real
    bank must be the truth of exactly ONE book and the other records
    handovers only. Recorded in `MASTER_ACCOUNTS_PLAN.md` §25.3 and
    `ACCOUNTS_PLAN.md` (Money accounts row).
  - Tests: `tests/store-accounts.test.js` (four new sections: engine per
    bank, transfers, proof, voids, close, admin edit, Excel, the sale hook,
    owners and Raees recording, Raees editing a UBL payment) — each piece
    reverted once and a named assertion failed; `smoke-layout` fragment
    `store accounts — the bank books, tabs and forms` (all three widths).
    **Nobody has seen the new tabs, forms or close on a real screen, and
    nothing ran against real Firestore.**
- **Void, never edit.** A voided row stays in the log struck through with
  who/when/why; `firestore.rules` lets an entry's **control fields only**
  change (`hasOnly([...])`) and never deletes one. `tests/store-accounts.test.js`
  asserts every key `_acctPatch` writes is in that list — widen both or
  neither.
- **A purchase line naming a store item IS a Store Receive**: `store_items`
  balance/sizes ↑ and a `store_transactions` `received` row carrying the
  vendor as `supplier` and the `rate`. The money entry is written FIRST;
  a stock failure leaves `stockPosted:false` + `stockError` on it with a
  Retry — never a lost purchase. **Voiding does not reverse stock** (the
  confirm says so).
- **The rate card is derived from purchase lines** (last / min / max /
  count per item per vendor). `window.acctLatestRate(code)` exposes the
  latest for the Store's own use. Nothing is stored on the item.
- **Aging is FIFO** (`_acctVendorAging`): payments settle the oldest
  credit purchases first; unpaid older than `terms.creditDays` is overdue.
  Vendor terms: `cash` · `credit` (days, optional limit) · `monthly` (bill
  day, expected amount) · **`weekly`** (Afnan, 23 Sept 2026: *"make an
  option of weekly billing as well"*, then *"payable days are wednesday
  and saturday"*). A weekly account bills on **several weekdays**
  (`billWeekdays`, 0–6 with Sunday=0, ticked boxes in the wizard, the
  store's payable days ticked by default; `_acctBillDays` also reads a
  legacy single `billWeekday`, and an empty list means the payable
  days); a 7-day aging window; the ledger alert is due on the **most
  recent occurrence of ANY of those days** (`_acctLastWeekday` over each,
  the latest date wins — asserted with a pair whose older day sorts first
  by number) and counts a purchase from that day onward as recorded.
  Consumables carry a `meter` (`count` | `weighed`, unit, rate). The
  vendor **wizard** branches on those answers. The `utility` kind reads
  "Recurring bill" now, not "Monthly bill". **Known limit:** a
  consumable's *Generate bill* is still one bill per vendor-MONTH whatever
  the terms say — weekly terms on a metered vendor set the reminder
  cadence, not the bill's.
- **Payable days** — `acct_settings.payDays`, default **`[3,6]`
  (Wednesday, Saturday)**, seven boxes on the settings card (owners;
  none ticked falls back to the default, never an empty list).
  `_acctPayDays` / `_acctIsPayDay` / `_acctNextPayDay`. On a pay day the
  ledger's alert strip leads with **Pay day (Wednesday) — ₨X owed to N
  vendors · ₨Y overdue** (or "nothing owed", never a zero); the "Owed to
  vendors" tile and a vendor's page name the next pay day otherwise.
  Nothing is scheduled or written on a pay day — it is a reminder of what
  the drawer has to cover.
- **Consumables** (`acct_meter_logs/{vendorId}_{date}`): weighed net = kg
  delivered − kg left in the returned cylinder. **Generate bill** creates
  ONE credit purchase per vendor-month (`meterKey`), then the vendor's
  own figure is recorded beside it and the variance shown.
- **Warn, never block.** `approvalLimit` / `receiptRequiredAbove`
  (`acct_settings/main`) set `needsReview` + `reviewFlags`; owners clear
  from Review. An owner-recorded cash-in is **pending** until Raees
  confirms; pending never counts.
- **Month close** (`acct_closes/{YYYY-MM}`): counted vs book, variance →
  an `adjust` entry dated the last day, checkpoint stores the balance
  AFTER the count plus a payables map. **A closed month refuses new
  entries and voids**; the loader range-queries `month >=` the month
  after the last close and `_acctLive()` skips anything at or before it,
  so a checkpoint is never double-counted (found by the test on the first
  run, both halves).
- **Dates are local and settable** (`_acctToday`, never the UTC ISO
  string); the test scans the source for `toISOString`.
- **Audience:** view owners/managers/`store`; entry owners + `store`
  (Raees); admin owners. Rules: `isStoreAccounts()` = owners + Raees.
- **Excel** (vendored SheetJS): cash statement by date range (Summary ·
  Cash book · MCB book · All entries), vendor workbook (Profile ·
  Statement · Purchase lines · Rate card), payables as of today.
- **Tokens only** — the module has no literal colour (asserted). Two
  `smoke-layout` fragments measure the tiles, alerts, books table, vendor
  page, consumables grid and the purchase form; the tables opt out of
  420px (they scroll inside their wrapper, the Marketing rule).
- **A new category from the purchase form (23 Sept 2026).** Afnan, with
  the Category dropdown open: *"option to create new category"*. The
  select ends in **"+ New category…"** (`window.acctCatChange`): a name
  is asked for, added and selected; an empty answer restores the previous
  pick; a name already on the list in any case selects the existing
  spelling rather than minting a twin. **The list is DERIVED** —
  `_acctCategories()` is settings ∪ every category already on a purchase
  in memory, so a name Raees added, or one the legacy import wrote, is on
  the picker even when the settings write is refused (a cash-in's
  `Fabric sale` is deliberately not a purchase category). **The write is
  an `updateMask` PATCH of exactly `_ACCT_CAT_FIELDS`**
  (`categories, updatedAt, updatedBy`), never `fsSet`'s full-document
  replace: Raees's write can never carry a stale `approvalLimit` over the
  owner's, and `firestore.rules` `acct_settings` holds him to those three
  keys on create (`keys().hasOnly`) and update (`affectedKeys().hasOnly`)
  while owners keep the full write. The test asserts the JS list and both
  rule lists are the same three names — verified by widening the rule
  (fails naming `approvalLimit`), dropping the mask, and dropping the
  entries union. A refused save keeps the name on the form and says so.
- **An EXPENSE is a purchase with no inventory (23 Sept 2026).** Afnan,
  with the Record purchase form open on "PAINT JOB FOR STUDIO" typed into
  Note, the line row empty and Total ₨0: *"the logic is wrong in record a
  purchase if its not a inventory … maintenance work for paint job, how
  will we record them as they have nothing to do with inventory."* He was
  right — the form only spoke stock (item code · qty · unit · rate), so a
  service bill had nowhere to put its amount. The form now asks **What is
  this?** — `Stock purchase` (the lines grid, as before) or `Expense /
  service` (**What was done** + **Amount**, and a line saying nothing goes
  into inventory) — `ACCT_PURCHASE_KINDS`, `window.acctPurchaseKind`. The
  default follows the vendor: a `service` or `utility` vendor opens in
  Expense, `goods`/`consumable` in Stock (`_acctPurchaseKindFor`), and
  changing the vendor flips it. **It is still `type:'purchase'` on the one
  uniform ledger** — stored as ONE description line at qty 1 (`rate` =
  `total` = the amount) with `expense:true`, so `_acctEffect`, FIFO aging,
  the statement, the rate card (which keys on `itemCode`, so an expense
  never enters it) and every Excel sheet needed no second shape; only the
  ledger particulars (`_acctParticulars` → the description alone, never
  "· 1  @ ₨15,000") and the entry detail (Work / service + Amount instead
  of a qty/rate table) read the flag. No `firestore.rules` change — the
  `acct_entries` create rule has no field allow-list. Two smaller fixes in
  the same round: a new stock line is born at **qty 1** (`_acctNewLine`),
  a blank qty beside a rate is read as 1, and a line carrying an amount
  with no description is **refused by name**, never silently dropped;
  and `_acctLineHTML` is a pure function so the layout probe renders the
  REAL row (it used to hand-roll a copy with a shorter placeholder than
  the one shipped — "Item code (or leave blank)" was clipped to "Item
  code (o" in the screenshot; it is "Item code" now, with the hint in the
  title). `.acct-modal` is capped at **860px** on desktop (it was
  `width:100%` with no cap), and between 601 and 820px of viewport the
  line row is **two rows** (what · where, then the numbers — `grid-
  template-areas` by child position) because at ~760px the seven-column
  row left the description ~180px. Measured at 760 in headless Chromium
  (`scratchpad/measure-purchase-760.js`, screenshot looked at): no
  placeholder clipped, the expense block 660px wide. Verified by
  reverting: dropping the flag fails 3 by name, the vendor default 3, the
  amount 5.
- **The daily log prints as a PDF (23 Sept 2026).** Afnan, on the Daily
  Consumable page: *"after a bill is logged in vender page there should be
  a logic to print PDF with log as well (this contans what happened on each
  day + total billing)"*. **Print log (PDF)** sits on the consumables page
  (billed or not, as soon as a day is logged) and on the bill's own entry
  detail, which is what the vendor page opens — the month is read off the
  **last 7 chars** of `meterKey` (`vendorId_YYYY-MM`), never a split on
  `_`, so a vendor id carrying an underscore is safe (asserted with
  `gas_x`). `window.acctConsPdf(vendorId,month)` re-reads the month's
  `acct_meter_logs` and hands a pure builder's output
  (`_acctConsPdfData`) to **`printDocument({type:'consumable-log'})`** —
  the standing rule, no jsPDF here (asserted: the file makes no jsPDF
  call). The page carries one row per calendar day up to today (a day with
  no log prints as dashes, so a gap reads as a gap), a **TOTAL** row with
  the days logged, and a **Billing** section: month total, the bill
  generated (amount, date, on whose account), the vendor's own figure and
  the variance in words, or "No bill generated for this month yet" — a
  **voided** bill is ignored. Weighed vendors get Delivered / Returned /
  Net columns, counted ones a single Received column; the unit sits in the
  subtitle so the heads stay short enough not to clip. The head repeats
  after a page break. Engine side: `_renderConsumableLog` in
  `js/print-engine.js`, `urduLevel` default `minimal`, registered in
  `known`, `_PRINT_DOC_LABELS`, `_VARIANTS`. Verified by reverting: the
  voided-bill check, the head repeat and the entry-detail button each fail
  one assertion by name. **Nobody has opened the PDF** — the engine test
  is a recording fake jsPDF, and the sandbox cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].
- **Afnan's correction tools (23 Sept 2026): edit, delete, reopen, reset.**
  Afnan: *"put a button in afnan view only to reset + edit + delete record
  of things."* The module's rule stays **void-never-edit, nothing deleted**
  for everyone else; these are NAMED people's repair tools.
  `_ACCT_SUPER_USERS=['afnan','ammar']` / `_acctIsSuper()` — **by USERNAME,
  never the owner role** (a hypothetical third owner gets none of it;
  asserted), the Sept 2026 grant shape — mirrored in `firestore.rules`
  **`isAcctSuper()`** (`afnan@groovy.op`, `ammar@groovy.op`), so a UI leak
  is not a boundary leak. **Ammar was added on 25 Sept 2026** (Afnan: *"give
  ammar the same access as i do"*); until then it was Afnan alone. Every
  route checks the gate first and is a no-op for anyone else (asserted for
  a third owner and for Raees: no write, no modal).
  - **Edit (admin)…** on any entry's detail: `acctAdminEdit` → a form of
    the plain fields (`_ACCT_ADMIN_FIELDS`: date, amount, vendor, person,
    account, to-account, source, category, ref, note). `_acctAdminPatch`
    is PURE and returns only what CHANGED — an untouched form writes
    nothing; `month` follows `date` because the loader range-queries on
    it; a new vendor carries its name; an expense's single line follows
    its amount. The save is one full-document PATCH (**not `_acctPatch`**,
    whose keys are held to the rules' `hasOnly` list by a test) stamped
    `editedAt`/`editedBy`, logged with the field names. Effects are
    DERIVED, so an edited amount re-balances every book with no stored
    balance to fix. **Inventory is never touched** — a purchase that
    posted stock keeps its `store_transactions` rows, and the form says so.
    A future date is refused before any write.
  - **Delete (admin)…**: a real DELETE, gone from memory, confirm says
    "no undo" and, on a stock-posting purchase, that stock is not
    reversed. A 403 keeps the entry and names the refusal.
  - **Reopen <month>** on the review page's **Admin tools** card: deletes
    the close checkpoint and reloads. **Only the LATEST close** — the
    loader reads from the month after the last close, so reopening an
    earlier one would leave a later checkpoint counting a month that had
    come back live.
  - **Reset Store Accounts…**: typed `RESET`, then every document in
    `_ACCT_RESET_COLS` (`acct_entries`, `acct_meter_logs`, `acct_closes`)
    is removed one DELETE at a time with a live count; vendors only when
    ticked (they are the address book). **The pass stops at the first
    refusal** and says how far it got, so a rules problem cannot
    half-empty the ledger silently. Inventory untouched.
  - **Delete vendor…** (same evening — Afnan, with Amin's page open:
    *"option to delete vendor as well"*): on a vendor's page, red, beside
    Deactivate. **REFUSED while any entry names the vendor** — in memory
    AND by a `fsQueryWhere('acct_entries','vendorId',…)` read, because
    the live window starts after the last close and an entry whose vendor
    is gone would still move Cash while dropping out of every statement,
    the payables tile and the rate card. A failed history read refuses
    rather than guesses (the Store lesson). Deactivate is the tool for a
    vendor with history; delete is for one entered by mistake. A
    consumable vendor's `acct_meter_logs` go first and **the vendor
    document goes LAST**, so a refusal part-way leaves the vendor intact
    and the toast says how many logs went. Its `_acctMeterCache` keys are
    dropped, the other vendors' kept. No rules change — `acct_vendors`
    delete was already `isAcctSuper()` and is published. **CONFIRMED
    WORKING ON THE LIVE SITE by Afnan, 23 Sept 2026** (*"vendor deleted,
    works fine"*) — the only piece of the correction tools anyone has
    pressed on a real screen; the rules publish, the gate and the DELETE
    all hold end to end. Do not re-open it on a hunch.
  - Rules: `acct_entries` update is `isAcctSuper() || (isStoreAccounts()
    && hasOnly[...])`, delete `isAcctSuper()`; `acct_closes` and
    `acct_vendors` delete `isAcctSuper()`. The old test "entries can never
    be deleted" was **toothless** — its lazy `[\s\S]*?` ran on to whichever
    later block carried `allow delete: if false` — and is block-scoped now.
  - Verified by reverting: the gate made role-wide (3 fail naming Ammar),
    the vendor delete's in-memory guard (3), its history query (2), the
    vendor deleted before its logs (1), its gate made owner-wide (1),
    the rule's super clause dropped, the month not following the date (3),
    the typed word ignored (deletes on a wrong word). `smoke-layout` gained
    `store accounts — admin tools, edit and reset` (the whole review page,
    never measured before, plus both modals) — fails 6 jobs with the
    card's ink set to `--surface`. **Nobody has pressed any of it on a real
    screen** — the sandbox cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].
- **A vendor can be paid from OTHER (24 Sept 2026).** Afnan, with the Pay
  a vendor modal open and an empty third slot circled beside Cash / MCB:
  *"OTHER should be here as well but there is no credit debit account of
  other it is settled without a record"* — a director paying from his own
  pocket, a set-off, someone else covering the bill. `ACCT_OTHER`
  (`key:'other'`) is a third **Paid from** chip on the payment form and
  **deliberately NOT in `ACCT_ACCOUNTS`**: it has no balance, no book and no
  tile, and the chip shows *settled outside Cash / MCB* where the other two
  show a balance. `_acctIsMoney(key)` is what the engine asks now — a
  payment with `account:'other'` lowers the vendor's payable (FIFO aging,
  statement, payables tile, Excel all follow, since every one reads
  `_acctEffect`) and moves **neither** Cash nor MCB; the same guard covers
  every type, so a stray `other` on a cash-in mints nothing (it used to be
  `if(acc)fx[acc]-=a`, which would have written a phantom `fx.other`).
  **The note is required for an Other payment** — it is the only record of
  HOW it was settled — and no MCB proof is asked for. The ledger's Source
  column and the entry detail read *Other · settled outside Cash / MCB*;
  the admin edit's Account select offers Other on a **payment only**
  (offering it on a cash-in would create money from nowhere). Only the
  payment form and that select carry it; cash-in, transfer, float and
  adjustment forms are unchanged. No `firestore.rules` change — the
  `acct_entries` create rule has no field allow-list. Verified by
  reverting: the engine guard (fails naming the phantom `other` key), the
  required note (3), the chip (2), the payment-only select (1); the
  purchase-form layout fragment now renders the payment form with Other
  selected and its hint shown, and fails 6 jobs with the hint's ink set to
  `--surface`. **Nobody has paid a vendor from Other on a real screen** —
  the sandbox cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].
- **Categories and runners, each with a log (24 Sept 2026).** Afnan, with
  the Give-a-float form open: *"when a runner is send for a job it can be
  for many purposes such as mantance work … a catagory of fuel … option to
  create new catagory as well > those catagory will fall in vendor
  mangement"*, then *"there can be more then 1 runner so log created by
  name of other runner as well such as ABBAS"*. Two derived lists, two
  cards on the Vendors tab, two pages — nothing new is stored beyond the
  `category` on a float.
  - **A float carries a `category`, and it is REQUIRED** — the same
    `_acctCatOptions` select the purchase form uses (with `+ New
    category…`), starting on a blank *"what is the runner sent for?"* row;
    a float with none is refused by name. `_acctCategories()` now reads
    `float_out` entries too, so a category a float introduced is on every
    picker. `_acctParticulars` prints it (*Float to Noman · Transport &
    fuel · petrol*). **A bill paid from a float starts in the float's
    category**: `acctPurchaseSourceChanged` moves the purchase form's
    Category to the float's the moment a float is picked as the source
    (still changeable), and the float detail's *Record a bill from it*
    opens the form with **that float and that category preselected**
    (`pre.source` / `pre.category` on `_acctPurchaseForm` — it used to open
    a blank form and leave the float to be found in the chips).
  - **The Vendors tab carries a Categories card** (`_acctCategoriesCard`,
    from `_acctCategoryStats`: entries, spent on purchases, floats given,
    last entry — matched case-folded through `_acctCategoryKey`) and a
    **Runners card** (`_acctRunnersCard` / `_acctRunnerStats`: floats
    given, spent on bills, change back, still to account for). Each row
    opens a page: **`acct-category`** (`_acctCategoryId`, every purchase
    and float under it, totalled) and **`acct-runner`** (`_acctRunnerId`,
    every float given, every bill paid from one and every change back,
    with a *Give a float* button for entry users that opens the form on
    that runner). Both say *since the <month> close* when a close exists —
    they read what is in memory, and the loader starts after the last
    close. `js/shared.js` gained the two page ids in the phone `groups`
    map and `BUG_PAGE_NAMES` (a cross-track file; two additive entries).
  - **The runner list is DERIVED**: the settings' `runners` ∪ every name a
    live float was given to, newest first so the spelling last used is the
    one shown, a voided float naming nobody. **Typing a new name on the
    float form IS how a runner is added** — no settings write, which is
    the point: `firestore.rules` holds Raees's `acct_settings` write to
    `categories, updatedAt, updatedBy`, so a "+ New runner" button would
    have needed a rules change and a republish for something the float
    already records. With more than one runner known the *Given to* field
    starts blank rather than assuming Noman; with exactly one it is still
    prefilled.
  - **A bill is matched to a runner by the FLOAT it was paid from**
    (`e.floatId` against that runner's float ids), never by the `person`
    string on the bill — a bill recorded against Abbas's float is Abbas's
    whatever was typed. Categories match case-folded, so `transport &
    FUEL` typed on a purchase counts under *Transport & fuel*.
  - **+ New category on the Vendors tab** (`acctCategoryNew`, entry users
    only) goes through the same `_acctAddCategory` → field-limited
    settings PATCH as the purchase form's select; a name already on the
    list in any case is not minted twice. No `firestore.rules` change
    anywhere in this round.
  - Verified by reverting: the required category (2), the float's category
    off the list (1), the purchase not moved into the float's category (1),
    case-sensitive matching (5), the button shown to viewers (1), the
    `acctCategoryNew` gate (1), floats not counted on the page (1); the
    runner list from settings only (10), bills matched by name (4), a
    voided float naming a runner (7), *Give a float* shown to viewers (1).
    The wide-only `store accounts — ledger, vendor, consumables` layout
    fragment now renders both cards and both pages. **Nobody has given a
    float with a category, or opened a runner's log, on a real screen** —
    the sandbox cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].
  - **A probe job flaked during this round, and the cause was the
    fragment, not the form.** `store accounts — tiles, alerts and the
    purchase form @ 420px` failed in light, then in dark, then in both (the
    Paid-via chips "covered by" `.acct-modal-foot`), while the fragment's
    markup dumped from this tree and from the committed one was
    **byte-identical (18,477 bytes)**. `.acct-modal` is a `92dvh` scroll
    box, so whether the first form's bottom row is scrolled out of its body
    — and so under the sticky foot — turns on font metrics at measurement
    time (`font-display:swap`). The fragment's wrapper carries
    `max-height:none` now, so every control is laid out and measured
    rather than scrolled away: the documented false hit, closed at its
    source.
- **Over the float is a credit owed to the runner; and a bill need not
  have a vendor (24 Sept 2026).** Afnan, with three screenshots: *"the cash
  alocated to them if its not the same as give less or more logic should
  be there … credit/ debit logic"*, and categories such as maintenance,
  wages, advances, stationery, fuel, utilities *"should not have a vendor
  based logic entirely … does it have a vendor or not if not proff of
  trasnsstion with is the bill should be mandatory"*. His answers to the
  four questions: *"it is a credit transection untill it is settled by
  anyone"*, Paid to as free text — yes, *"take a photo above 1000 RS other
  then that its optional"*, Advances *"currently plain catagory will be
  connected later on"*.
  - **`_acctRunnerOwed()` is DERIVED like every other balance.** Per float,
    `max(0, used + back − out)` is the runner's over-spend (the bill form
    already confirmed it; the confirm now says the extra is owed to the
    runner); summed per case-folded name, minus every live `runner_pay`
    entry naming that runner. Nothing is stored — a voided bill takes its
    debt with it. An overspent float has `left<0`, so `_acctOpenFloats`
    already closes it to more bills and to change back. `_acctRunnerStats`
    carries `owed`; the Runners card has an *Owed to runner* column, the
    runner page a tile and a **Settle ₨X** button, the ledger's
    *With runners* tile says *owed to runners ₨X*, the alert strip names
    the runner, the float's detail reads *over by ₨X — owed to N*, and the
    statement summary carries an *Owed to runners* row. **Known limit:** a
    month close checkpoints vendor payables only, so an over-spend whose
    settlement lands after a close is read from the live window like a
    float's own leftover is — the same limit floats already have.
  - **`runner_pay` is the settlement** — *Settle with a runner* on the New
    entry menu (refused with a toast when nobody is owed): pick the runner
    (owed ones only, amount prefilled), Paid from **Cash / MCB / Other**
    (Other needs the note, MCB the proof — the payment form's rules), and
    **never more than is owed** (`X is owed only ₨Y`). `_acctEffect`:
    money out when the account is Cash/MCB, `runnerPaid` either way.
    Listed on the runner's page (`_acctRunnerEntries` matches it by
    name), flagged *no receipt* above the review threshold like a payment,
    Other offered on the admin edit's Account select for it.
  - **Does it have a vendor?** is the purchase form's first question
    (`f-hasv` chips). `ACCT_VENDOR_CATS=['Store purchase','Other']`
    (`_acctCatHasVendor`, case-folded) decides the DEFAULT — a vendor
    already picked, or the form opened from a vendor's page, says Yes;
    changing the category re-decides unless a vendor is picked
    (`acctPurchaseCatChanged`). `ACCT_DEFAULTS.categories` is now *Store
    purchase · Maintenance & repairs · Wages · Advances · Office &
    stationery · Fuel & transport · Utilities · Other*; the old names
    (`Transport & fuel`, `Wages & labour`, `Refreshments`) survive on the
    picker through the derived list wherever an entry or the settings doc
    still carries them.
  - **No vendor → `e.payee`** (free text, required; `_acctPayees()` offers
    past ones), `vendorId` null. `_acctVendorName` falls back to it, so
    the ledger's Vendor / person column, the category page and the Excel
    sheets read the payee with no second branch — while payables, aging
    and the rate card key on `vendorId` and never see it. The entry detail
    shows *Paid to … no vendor account* instead of a vendor link.
    **Nothing on credit without a vendor** (the chip is hidden and a
    submit is refused — nobody to owe), and **the bill photo is REQUIRED
    above `ACCT_NOVENDOR_PHOTO_ABOVE` = ₨1,000** — a refusal, not a
    review flag, because the bill is the only proof of a payment nobody
    has a statement for; at or below it the photo is optional, and a
    ₨5,000 VENDOR bill with no photo is still only flagged. `payee` is on
    `_ACCT_ADMIN_FIELDS`. No `firestore.rules` change — the `acct_entries`
    create rule has no field allow-list and `_acctPatch`'s keys did not
    move.
  - Verified by reverting: settlements not deducted (3), over-settling
    allowed (7), the photo rule dropped (5), the payee not read as the
    name (3), `runner_pay` moving no money (1), the category default
    ignored (3); the credit-without-vendor guard **crashes the suite
    rather than naming a finding** when removed (the guard IS the null
    check the credit branch relies on). The form fragment renders the
    no-vendor form and the settle form with Other selected — fails 6 jobs
    at 1:1 with the settle hint's ink set to `--surface`. **CONFIRMED
    WORKING ON THE LIVE SITE by Afnan, 24 Sept 2026** (*"deployed fine,
    runner settle works"*) — the deploy of `7c3f238` (v157) built, and the
    settle path holds end to end on a real screen. Do not re-open
    `runner_pay` or `_acctRunnerOwed` on a hunch. **The vendor-less bill
    and its ₨1,000 photo rule have not been reported on either way** —
    still unseen on a real screen.
- **Raees can EDIT his own entries (26 Sept 2026) — REVERSES "void, never
  edit" for him.** Afnan: *"raees … is insisting that he needs edit rights …
  sometimes they do get wrong so lets make a edit logic"*. Void-and-re-record
  broke everything that points at an entry by id (bills and change-back
  point at a float's id) and filled the ledger with struck-through typos.
  Design in `ACCOUNTS_PLAN.md` §6; the load-bearing parts:
  - **Which entries:** his OWN (`by == session.u`), `posted`, not yet
    reviewed by an owner (`reviewedAt` null), in an OPEN month — the one it
    is in AND the one its new date lands in. Never a void or pending entry,
    an opening balance, a daily-log bill (`meterKey`) or a legacy import;
    the TYPE never changes. `_acctEditBlock(e)` is the ONE decision and
    says why ("Entered by X — ask Afnan or Ammar", "reviewed", "closed");
    the entry detail shows **Edit…** or that line. Afnan/Ammar use the same
    edit on anything in an open month; the raw **Edit (admin)** stays and
    now appends to the same history and refuses a closed month.
  - **The edit IS the recording form, prefilled** (`acctForm(type,{edit})`,
    `_acctPurchaseForm({edit})`), so what a valid entry is has one
    definition. While it is open `_acctEditId` is set and **`_acctLive()`
    leaves that entry out**, so every derived check (balances, open floats,
    runner owed, vendor balance) answers "as if this entry were not there"
    — otherwise a payment that settled a vendor reads the vendor as owing
    nothing. Cleared by any other modal and on close.
  - **Every Raees edit goes to the owners**: a reason is required, the
    entry gets `'edited'` in `reviewFlags` and `needsReview:true`, and
    `e.edits` grows by `{at,by,byName,reason,fields,before,after}` (only
    the changed fields). An "edited" chip on the ledger row, the history on
    the detail, the last reason in the review queue. **Once an owner clears
    it, it is locked to him.**
  - **The write is a MASKED PATCH** (`_acctFsMask`, `updateMask` +
    `currentDocument.exists=true`) of only the changed fields plus the
    edit's bookkeeping — `_acctPatch` uses it too now, so nothing this tab
    did not change is written back and a deleted entry is never recreated.
  - **A field the type's form never shows is KEPT** (`_ACCT_FORM_HAS`):
    editing a gate-pass fabric sale's amount must not blank its `Fabric
    sale` category, nor a transfer lose a ref set by the admin edit.
  - **An edit that would leave money already handed to a runner
    unexplained is REFUSED** (`_acctEditOverpaysRunner`, via a one-entry
    `_acctEditPreview` in `_acctLive`): raising a float, or lowering a bill
    on it, below a `runner_pay` already made. A new entry cannot reach that
    state; only an edit or a void can.
  - **Stock: the store log is the truth.** `_acctStockSync(entry,opts)`
    reads what the entry already posted (`store_transactions where
    acctEntryId == id`) and posts only the DIFFERENCE as a `received` row
    (negative = correction, `correction:true`, shown as "▼ CORRECTION" in
    the Store log) plus the item, in ONE atomic REST `:commit`. It replaced
    `_acctPostStock` for the first post and for **Retry, which had a live
    bug: it re-posted every line each press (32 → 44 → 56).** Hardened by
    the review round: the item is **re-read from the server** before the
    write (allItems is session-stale — a correction hours later would erase
    an issue made on another device); an edit reconciles **only the codes
    whose quantity or sizes changed** (a rate fix must not reconcile a code
    the Store renamed since, which would take the whole purchase back out);
    **one sync per entry at a time** (a double-tapped Retry posted twice);
    a correction bigger than what is left **logs what was really taken
    back** (the Store never holds a negative balance, so the row and the
    balance keep agreeing and a later correction lands on the truth instead
    of minting stock); and a Retry that finds an empty log on a failed
    entry **asks first** (the old poster wrote the balance before the row).
    **A sized line that already went in is LOCKED** in the edit (rows carry
    no per-size history); one whose post FAILED stays editable.
    **Void still does not reverse stock.**
  - **An owner's Clear re-reads the entry first**: accounts data loads once
    per session, so a Clear from a page opened before Raees's edit would
    have cleared an edit nobody looked at (and locked it for good). Changed
    since load → the fresh copy is shown and nothing is cleared. **Known
    limit:** an edit landing in the fraction of a second between the read
    and the write is not caught. An `updateTime` precondition would close
    it, but **the emulator refused one on an UNCHANGED entry** ("base
    version (0)") and that could not be checked against live Firestore — a
    Clear that always fails is worse, so it was left out.
  - **Rules (`firestore.rules`, `acct_entries` update) — CHANGED;
    published 26 Sept 2026.** Four clauses: `isAcctSuper()`; `acctControl()` — status
    and stock fields only, a real transition (no un-voiding), a void bound
    to the caller, refused in a closed month, **the void fields move only
    with the status**, and **an entry an owner reviewed is voided by an
    owner only**; `acctReview()` — owners, review fields only (**the review
    fields left the control list: Raees could have cleared the flag his own
    edit raised**); `acctOwnEdit()` — the edit above, history growing by
    exactly one with the old rows untouched, the new row carrying only the
    app's keys (never `admin`) and naming **exactly** the fields that
    changed. `tests/store-accounts.test.js` holds the lists equal to
    `_ACCT_EDIT_FIELDS`/`_ACCT_EDIT_META` and the history-row keys equal to
    what `_acctSaveEdit` writes.
  - **Known limit, not new:** `acct_entries` CREATE is a bare
    `isStoreAccounts()`, so a modified client can already write any entry
    in any month. `acctOwnEdit` checks the close for the exact months
    involved, so a raw write could move an entry into a month before the
    FIRST close (no close doc exists for it) — no worse than what create
    already allows, and the app refuses it.
  - Verified: 671 assertions; `tests/rules-emulator.js` 77/77 in the real
    emulator with the app's own code writing, and the five new rule cases
    each FAIL against the previous rules; every client guard was reverted
    once and caught by name (the codes filter first survived — a rate-only
    edit never reaches the sync — and got a direct assertion). The runner
    select's case-folded match is not held by a test (the harness has no
    `<select>` options). **Nobody has edited an entry on a real screen** —
    the sandbox cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].
- **`firestore.rules` changed** (`acct_*` blocks + `isStoreAccounts()`; the
  `store_cash_*` blocks became owner-write) — **published by Afnan, 23 Sept
  2026**; see "Firestore rules" below. **Changed AGAIN the same evening
  (`isAcctSuper()`) — published by Afnan, 23 Sept 2026 (evening)**, see
  below.

**Nobody has recorded a purchase on a real screen** — the sandbox cannot
sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"]. 535 assertions hold the logic; the layout probe holds the shape.

## Store Accounts — level 2: warehouse customer sales (Sept 2026)

Afnan: *"Umair is the warehouse manager and customers that come in and buy
stuff — the ERP we use makes a bill … an accounts section in Umair's tab …
to punch an entry Umair must take a picture or upload the PDF … customer
name + number + order # + due date (pay later, usually people we know) …
discount max 20% … article name searchable with quantity … once it is set
up I will review, then we will add the receivable to Raees's store account
section, as cash is managed by Raees."* The ERP ("Trade Unleashed") bill is
an *Internal Order Tracking* sheet: Bill & Ship To name + phone, Order #
(`SO0334`), Due Date, lines of Name / Barcode (`GP092-M`) / Qty / Price /
Discount / Total, and Notes. **The decisions are tabled in
`ACCOUNTS_PLAN.md` §5 for Afnan's review — overrule them there.**

- **A SECTION, not a page.** Umair's role is scoped in `showPage` to the one
  page `fulfillment`, so Accounts is a third segment of its pill (Daily
  Reporting · PostEx · **Accounts**), plus a sidebar item and a 4th phone
  button (`cols-4`) that call `showFulfillTab('accounts')`. **The
  `showPage` scope line is untouched**, asserted by driving it. The pill
  `flex-wrap`s — three segments overflowed a 390px phone, seen in a real
  render, and the 420px layout probe could not see it. `_fulfillMarkNav()`
  lights the phone button and sidebar item for what is on screen; before
  it, every tab was one page id and only Analytics ever lit.
- **Audience: Umair by USERNAME plus the owners** (`_WHS_USERS`,
  `whsCanView()`), mirrored in `firestore.rules` `isWhSales()` by email.
  Managers see Courier Performance and NOT this section; a manager asking
  for it (`showFulfillTab('accounts')`, a forced `_fulfillSection`) lands on
  Daily Reporting. Raees is not in it yet — the receivable is the next step.
- **One document per ERP order, and its id IS the order number**
  (`whsOrderId`: trimmed, upper-cased, `^[A-Z0-9][A-Z0-9._-]{1,39}$`, the
  same pattern the rule checks on the path). The save is a
  `runTransaction` that reads first and refuses a duplicate BY NAME (who
  recorded it, when); a bill already in memory is refused before any
  network call. The rules are the backstop: a write to an existing id is an
  UPDATE, and updates are held to the void and review fields. **It needs a
  connection** — a transaction cannot use the offline cache — and says so.
- **The bill is required, photo or PDF.** Two pickers: `capture=
  "environment"` for the camera, and a plain one (`image/*,application/pdf`)
  because a `capture` input cannot pick a PDF. It posts to Cloudinary
  `/auto/upload` (the shared `uploadToCloudinary` is `/image/upload`), 15 MB
  cap, and **only an anchored `https://res.cloudinary.com/` URL is kept**
  (`whsBillUrl`), checked on the way back from Cloudinary, in
  `whsBuildSale`, in the rules, and before rendering a stored one.
- **Articles are the daily Shopify copy** (`shopify_products`, the only
  in-app source with a price; the SKU IS the bill's barcode — `GP092` is the
  Pattern Hub's "EFFORTLESS TEE | DEEP BLUE"). Reuses Inventory Intel's
  `_siProducts` when loaded, else one read per session; never rejects; says
  how old the copy is. **Marketing's `mktVariantFromDoc` was NOT reused — it
  drops the price.** `whsSearchCatalog`: an exact barcode first, then a SKU
  prefix, then every word in the name; archived out, drafts after active.
  **Enter picks the top hit and clears the box**, so a USB barcode scanner
  (types the SKU + Enter) adds a line per scan; the same size twice is one
  line with a bigger quantity.
- **A line is a SNAPSHOT** — title, variant, barcode, article code, the
  price charged, the catalog price of the day. The catalog is rewritten
  every day and never deletes a variant, so a pointer would drift.
- **Price: prefilled, editable, and FLAGGED when changed** (`priceEdited`,
  `needsReview`, `reviewFlags`), not refused — the ERP bill is what was
  charged. An article not in the catalog can be typed in (`manual`),
  flagged the same way. "Warn, never block." Owners clear it (**Mark
  reviewed**).
- **The 20% cap is HARD, in the form AND the rules**
  (`discount * 100 <= subtotal * 20`, with `WHS_MAX_DISCOUNT_PCT` asserted
  equal). Whole rupees throughout, so `total == subtotal - discount` is
  exact in the rules. A percentage that rounds a rupee past the cap is held
  AT the cap (20% of 3,493 is 698, not 699); a rupee amount over it is
  refused naming the cap. Asserted across every subtotal 1–5,000.
- **Paid now → Cash or Bank transfer; pay later → a due date** on or after
  the sale date. **Collecting a pay-later bill is not recorded yet** — the
  "to collect" and "Overdue" tiles count every active pay-later sale, and
  the page says collection comes with Raees's accounts.
- **Void, never edit** (Umair or an owner, with a reason, `_WHS_VOID_FIELDS`);
  owners clear the review flag (`_WHS_REVIEW_FIELDS`); both lists are
  asserted equal to the rules' `hasOnly`. Delete is Afnan/Ammar
  (`isAcctSuper`, via `_acctIsSuper` behind a `typeof` guard).
- **A VOIDED BILL CAN BE RECORDED AGAIN — and that is the correction, not a
  loophole** (added after the review round, below). The first cut refused
  any second write to an order number, so a bill entered wrong, once
  voided, could NEVER be recorded correctly: the id was taken forever and
  the only way out was an admin delete. A void's detail now offers
  **Record this bill again**, which opens the form holding everything the
  voided entry held (bill, customer, articles, payment), and the save
  writes over the void carrying it forward in **`priorVoids`** (plain
  values only — Firestore refuses nested arrays), shown on the sale as
  "Recorded before and voided". Typed in from scratch over a void, it asks
  first. **An ACTIVE sale is still one bill, one sale.** The rules allow the
  overwrite only when the stored sale is `void`, through the SAME
  `whSaleValid()` a create uses (so a re-record cannot sneak past the 20%
  cap), and only when `priorVoids` grows by exactly one.
- **Who did it is bound to the signed-in email.** `createdByU`, `voidedBy`
  and `reviewedBy` are usernames and every account is
  `<username>@groovy.op`, so the rules require `+ '@groovy.op' ==
  userEmail()` on each; the ledger reads the NAME from that username
  (`_whsWho`, via `USER_DEFS`), never from the free-text `createdByName`
  beside it. Before this, "Recorded by Afnan" could be written by anyone
  who could write a sale.
- **A failed read is an error card naming `wh_sales` and the republish,
  never an empty ledger** (the Store lesson); the loader never rejects.
- **Rows are flex cards, not a table** — read on a phone at the warehouse.
  Every stored string is escaped (`_whsEsc`, quotes included).
- `tests/warehouse-sales.test.js` (214 assertions) drives the save, the
  void/review/delete, the loader, the upload, the nav and the section, and
  holds the rules to the JS. Verified by breaking each of eleven pieces
  (cap, URL anchor, server duplicate check, audience, price flag, failed
  read, void field list, escaping, rules cap, section gate, phone grid) —
  each fails by name. `smoke-layout` gained **`warehouse sales — the
  Accounts list, the new-sale form and a sale`** at all three widths;
  breaking the amount's ink fails 6 jobs, forcing a row onto one line fails
  at 420. **It does NOT hold the phone layout of a form line** — squeezed
  columns still leave the text technically visible — so that was checked by
  rendering it at 390px in real Chromium and looking. `SMOKE_LAYOUT_ONLY=
  <text>` now measures only matching fragments (CI never sets it).

**THE REVIEW ROUND (25 Sept 2026).** An adversarial review — five lenses,
each finding checked by three skeptics told to refute it — returned 24
findings; the **16 confirmed by at least two** are all fixed, each one
verified by undoing it and watching `tests/warehouse-sales.test.js` fail by
name (15 undo checks; two first crashed the suite instead and were made
null-safe; two first passed because the OTHER guard covered them, and each
got its own assertion). Besides the two above:

- **Searching an order number matched phone numbers.** The digit fallback
  ran on ANY query, so `SO0334` also found every customer whose phone
  starts 0334 — which, for SO03xx, is most Pakistani mobiles; the Excel
  export carried them too. It runs only on a query that IS a phone
  (`_whsPhoneQuery`: digits and separators only), and now understands
  `+92` / `0092`.
- **The name autofill ran on every keystroke**, so a new customer "Ali
  Raza" got a known "Ali"'s phone the moment the field read "Ali". It is
  reversible now: a phone the handler filled is taken back the moment the
  name stops matching, unless Umair has edited it since.
- **Two bill uploads in flight**: the one to finish LAST won and the first
  to finish ended "Uploading…". A pick counter (`billSeq`) means the latest
  pick wins and only it ends the upload; removing a bill mid-upload keeps
  it removed.
- **A price of 0.4 passed "more than 0" and was stored as Rs 0** (and a
  one-line bill then failed on the rules with a message blaming an
  unpublished ruleset). Checked on the rounded rupee; the permission
  message now says the sale may have broken a check.
- **A mobile with a digit missing** (10 digits starting 03) was accepted.
  A mobile is exactly 11; a landline 10 or 11.
- Smaller: the quantity message names the 9,999 cap; a new form clears the
  previous form's search hits and Enter needs text in the box (a scanner
  sends a stray Enter); a read that hits the 1,000-sale cap says so on
  screen instead of silently dropping the oldest pay-later bills.
- **`showFulfillTab` swallowed render errors** — its `.then(f,f)` handled
  the rejection, so a broken render looked like a tap that did nothing and
  `js/diagnostics.js` recorded nothing. It returns the promise again, and
  `renderFulfillmentPage` re-lights its own nav item, which also fixes the
  highlight showing Courier Performance over the Accounts ledger after the
  logo or a Profile round trip.
- **The toast ran off both sides of a phone** (`white-space:nowrap`,
  measured in Chromium at 390px: 1,024px wide from −317 to 707). It wraps
  inside the screen now (358px, 16–374) and stays up in proportion to its
  length — **`css/main.css` `.toast` and `js/shared.js` `showToast`, both
  cross-track, one rule each; it changes every toast in the app, for the
  better.**

**Not fixed — the 8 the skeptics refuted, with the reasons they gave:**
the rules do not tie `subtotal` to the lines (only a writer the rule
already trusts — Umair or an owner, writing to Firestore directly with
their own login — could state a subtotal its lines do not add up to, and
the rules language has no loop to sum them); lowering an article's price
gets past the 20% cap (by design: an edited price is flagged for review,
not refused, because the ERP bill is what was charged); the ERP bill's
per-line Discount column has no field (Afnan asked for ONE bill-level
discount tab); the create rule does not bar the review fields (the review
flag is computed by Umair's own client anyway); an owner who opened
Accounts lands on it again from the Courier Performance card (the section
has always persisted for the session — PostEx does the same); a
malformed hand-written document crashes the detail view (direct writes
only). **My own call, not theirs:** the subtotal one is worth revisiting
when the receivable into Raees's accounts starts reading these totals.

**One refuted finding is a REAL, PRE-EXISTING bug elsewhere, recorded so
it is not lost:** `loadActivity` in `js/activity.js` puts `a.detail`
straight into `innerHTML`, and every `logActivity` caller in the app passes
raw user text (customer names, void reasons, recipe revision reasons …) —
a stored-XSS sink in the owner-only Activity Log. Refuted here only
because this change did not introduce it; Monitor escapes the same field.
The fix belongs in `js/activity.js`, not in each caller.

**Nobody has recorded a sale on a real screen** — the sandbox cannot sign
in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].

### The warehouse money reaches Raees (26 Sept 2026)

Afnan: a paid order's money should land in Raees's accounts *"with the
correct medium, such as cash or bank transfer in MCB … Raees will confirm
that he has received the payment"*. His answers: Umair gets **Mark
collected** on a pay-later bill and it flows the same way; **Raees, Afnan
and Ammar** can confirm; **bank transfers wait for confirmation too** and
land in MCB. Decisions tabled in `ACCOUNTS_PLAN.md` §5a.

- **NOTHING IS COPIED — the queue is DERIVED.** `whsHandovers(sales,
  confirmations)` (`js/warehouse-sales.js`) is the one decision: every sale
  that puts money in hand (`whsMoneyIn`: paid now, or a pay-later bill with
  `collectedVia`/`collectedDate`) minus those with a live confirmation =
  **pending**; a live confirmation whose sale no longer puts money in hand
  (voided, un-collected) = **orphan**. Umair's list, Raees's queue, the alert
  strip and the review card all read it. **A confirmation is MATCHED BY ORDER
  NUMBER** (`whsConfOrder`), not by version — see the review round below.
- **A confirmation is an ordinary `cash_in`** in `acct_entries`
  (`_acctWhEntry`, `js/store-accounts.js`): `src:'wh'`, `whSale` =
  `whsHandKey(sale)` = `<order>#<priorVoids.length>` (kept as HISTORY: a
  bill recorded again after a void is the SAME order, covered by the money
  already received — ~~a new version needing its own confirmation~~ was the
  review round's first money bug),
  account `cash` or `mcb` (`WHS_ACCT_OF`), **dated the day Raees confirms**,
  category *Warehouse sale*, the customer as person, the order as ref, the
  bill as the photo. `_acctEffect` needed no change. **Until confirmed it is
  not in the books.**
- **One confirmation per version, without a transaction.** The id is
  `whs_<ORDER>_<v>` (`_acctWhId`), written by a REST PATCH with
  `currentDocument.exists=false` (`_acctWhCreate`) — a second device's
  confirm is refused by Firestore and says someone got there first. If a
  VOIDED confirmation holds the id, the next free suffix (`_2`, …) is used.
  A transaction would need a connection; this needs one too, but is a single
  write.
- **Different amount…** records what was really received with a required
  reason, flagged for owner review (`short handover` / `more than the
  bill`). The books follow the cash, not the bill.
- **An orphan's money STAYS in the books** — the cash really was handed
  over. The owners are told (urgent alert + the queue's orphan list) and
  voiding the cash in is their deliberate act. Voiding the SALE warns Umair
  first when Raees already received it.
- **Confirmations are read ALL-TIME** (`whsLoadConfirmations`: `where('src',
  '==','wh')` through the SDK, never rejects) — Store Accounts itself loads
  only months after the last close, and a sale confirmed in a closed month
  would otherwise come back as waiting. A failed read is an error card
  naming `acct_entries`, never an empty queue. A confirm into a CLOSED month
  is refused (it is dated today, so only after a close of the current
  month).
- **Umair's side:** `window.whsCollect` → cash or bank + the day (not before
  the sale, not in the future; `whsCollectPatch` is pure and is exactly what
  the rules check). A collected bill leaves *to collect* and *Overdue*; new
  filters *Collected* and *Not with Raees yet*; each sale says **With Raees
  ✓** or **Not with Raees yet**; *Undo collection* only while Raees has not
  received it; the Excel export gained three columns.
- **Load order:** `store-accounts.js` loads BEFORE `warehouse-sales.js`, so
  every call across is at RUNTIME behind `typeof` (`_acctWhOn()`); a build
  without warehouse sales shows nothing.
- **Rules (`firestore.rules`, `wh_sales`) — CHANGED; published 26 Sept 2026:**
  read widened to `isStoreAccounts()`; one new update clause lets
  `isWhSales()` set (or clear, for undo) EXACTLY the five collection fields
  (`_WHS_COLLECT_FIELDS`, asserted equal) on an active pay-later sale, bound
  to the caller's email, `collectedDate >= date`. ~~The confirmation needs
  no rule change~~ — it does since the review round (`whConfValid`, below).
  Emulator: 91/91 at the time, 103/103 after the review round, with the
  app's own code writing; the new permissions fail against the previous
  rules.
- Tests: `tests/warehouse-sales.test.js` (money in hand, the derived queue,
  collect/undo driven through the modal, Raees confirming through the REST
  create, a second device refused, a different amount, confirm-all for a
  day, a voided id's suffix, a closed month, who may do what); every piece
  reverted once and caught by name. `smoke-layout` gained **`store accounts
  — from the warehouse (both ends)`** at all three widths — breaking the
  amount ink fails naming all three queue rows.

**THE REVIEW ROUND (26 Sept 2026, later).** An adversarial review (money,
rules, concurrency, UX lenses; each finding given to three skeptics told to
refute it) confirmed 8 findings. Half its verifiers died on the session
limit, so the unverified concurrency and UX findings were checked by hand
against the code: 7 were real. All are fixed, and **every fix was reverted
once and caught by a test by name** (19 mutations; the one not caught is the
second layer of escaping behind a date that is already sanitised, so it
cannot be reached while the first layer holds):

- **A bill voided and recorded again asked Raees to receive the same money
  again** (the one-click default put it in the books TWICE, and a first
  confirmation in a closed month could never be voided). Matched by order
  now: the money received covers the corrected entry. When the corrected
  bill no longer matches what was received (another total, cash vs bank) it
  is **CHANGED** (`whsConfChanged`: `whSaleTotal`/`account` against the
  sale) — a warn alert and a list for the owners, never re-queued. Umair's
  side reads "With Raees · bill changed since".
- **Month close ignored unconfirmed warehouse cash**, so the drawer count
  (an adjustment dated in the month) and the later confirmation (a cash in
  dated that day) both added it. `_acctWhCloseBlock` re-reads both lists and
  refuses the close while a payment dated on or before the month's last day
  is waiting — or when the warehouse data cannot be read. Like a pending
  cash in, it blocks.
- **Voiding / editing / deleting a warehouse cash in** left the warehouse's
  own copy of the confirmations stale — the sale stayed "with Raees" with
  its money in no book. `_acctWhTouched` updates that copy at once and
  re-reads it.
- **Raees confirmed against a list read once per session.** Every
  confirmation now RE-READS THE SALE over REST first (`_acctWhSaleNow`) and
  refuses one voided, un-collected or recorded again since
  (`_acctWhStillSame`); a failed re-read of the confirmations refuses too
  (it used to fall through to the old copy). Both lists also refresh when
  looked at again after a minute (`whsRefreshIfStale`) and when the queue
  is opened.
- **Stored XSS through the sale date.** The rules never checked `date`, and
  the queue drew it raw into HTML and an `onclick`. `whSaleValid` requires
  a YYYY-MM-DD day now; `whsMoneyIn` only ever returns a day; every date in
  the queue and the entry detail is escaped; Confirm-all needs a real day.
- **A collection could be rewritten in place after Raees confirmed it**
  (cash → bank by a direct write). The rule sets a collection only on an
  UNcollected bill and clears it only on a collected one.
- **A confirmation was whatever the client wrote.** `whConfValid` (rules,
  `acct_entries` create when `src=='wh'`): the sale exists and still puts
  money in hand, `whSaleTotal` is the sale's total, and an amount that is
  not the bill must carry `needsReview` — so it cannot quietly clear the
  queue for less. An ordinary cash in is untouched.
- **Managers** view Store Accounts but may not read `wh_sales`, so they
  carried a permanent urgent "could not be read — republish" alert. The
  queue is for the people who receive the money (`_acctCanEntry`).
- **Past the 1,000-sale read cap**, an old confirmation with no sale in the
  read was reported as an urgent orphan. It is `outside` now, and the queue
  says the read is capped.
- **Undo collection** read Raees's side BEFORE asking, trusted an offline
  cached read (`snap.metadata.fromCache`), and vanished when the read had
  failed. It asks first, refuses a cached answer, and is offered while the
  state is unknown (it re-checks).
- **Mark collected offline** held `_whsBusy` until the write reached the
  server, silently blocking every new sale. Its own flag now, and it says
  it needs a connection.
- The REST create and the sale re-read give up after 20s (`_acctWhFetch`),
  so a hung request cannot leave every Received button dead.

**Not fixed, on purpose:** a short handover still reads "With Raees ✓ …
₨X short" — the rest of the money has no path through the queue; the
entry is flagged for the owners, who settle it. Emulator: **103/103**; the
8 new rule cases each FAIL against the previous rules.

**Nobody has confirmed a warehouse payment or marked a bill collected on a
real screen** — the sandbox cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"].

**QA fixes (Dec 2026):** a payment, transfer, runner settlement or minus adjustment bigger than the account holds asks first (never refused, a float already did). Rates are shown with `_acctRatePKR` (paisa kept); money totals stay whole rupees. `acctPostSale` takes `o.category` ("Fabric sale" / "Garment sale" / "Item sale"). Sales with no entry are listed on the Gate Pass page (docs/claude/gate-pass.md).

### Month close, late entries and purchase stock (26 Dec 2026)
- `acctCloseMonth` loads the books again first and refuses when they did not load, the month is closed already, or cash-in is waiting to be confirmed.
- `_acctWrite` reads `acct_closes` for an entry dated in an earlier month and refuses when that month was closed meanwhile.
- Purchase stock (`_acctStockCommit`) is saved only when the store item has not changed since it was read (`currentDocument.updateTime`), else it is read again, up to four times.
- Bottles cannot be a minus in the consumables grid.

## Outside work vendors: money for three people only (28 Dec 2026, sw v556, v557)

- Decided by Afnan: the bills and balances of printing, embroidery, sublimation and garment dye vendors are for afnan, ammar and mustafa (`ACCT_OUTSIDE_USERS`, by username). Every other login that opens Store Accounts (today Raees and Arfat) sees name, contact and gate passes.
- **One place decides:** `_acctOutVendor(v)` / `_acctOutEntry(e)`. Order: the usual four by name (`_ACCT_OUT_FIXED`, always hidden, also before anything else is read), then `outside` on the vendor (`true` / `false`, asked in the vendor profile, step 2, set by Afnan or Ammar), then the gate pass party keys and aliases: vendors on garment passes of a PO for one of the four jobs, on `po.jobs`, on a product (`_acctOutKeys`, only what is in memory). Raees's login reads passes and parties, not POs or products; a job has a pass before it has a bill.
- **One place hides:** `_acctHideOutside()` takes them out of `acctVendors`, `acctEntries` and `acctCloses[].payables` after the read and before each paint. Lists, totals, search, Excel and forms read those, so nothing else needs a check. `_acctOutside` keeps `{_id,name,contact,active}`. A new reader must use the three lists, never read `acct_*` itself.
- Lists, spending totals, vendor totals, search and Excel lists leave them out, and every page and the two total Excel files say "Outside work vendors are not included."
- **Balances of Cash, the banks and floats include everything** (sw v557), because Raees counts the drawer. `_acctOutMoney` keeps of each hidden payment only date, account, float and amount; `_acctBalances` adds it, and `_acctOutMerge` puts it into the running balance of a book (page and Excel) without a row. Then one line says "The balance also includes payments that are not listed here." A book with a type, vendor or search filter adds up only what it lists, for everyone. The month close is refused to a login that does not see everything.
- Refused, not only hidden: open or export the money, record a purchase, payment or edit for such a vendor (also as free-text "Paid to"), make a vendor with such a name. A float that paid a hidden bill cannot be edited or voided by him (`_acctOutFloats`).
- **App only.** `firestore.rules` still let any signed-in login read `acct_entries` and `acct_vendors`, and the entries pass through his browser while loading (a query cannot leave them out: `vendorId` is empty on many entries).
- Tests: `tests/acct-outside.test.js`; layout fragment "store accounts — outside work vendors as Raees, and the mark in the profile".
- **Mustafa records too** (28 Dec 2026): bills and payments of vendors MARKED outside work (`outside:true`), and edits and voids of his own; everything else stays view only. `_acctOutOnly()` is that login, `_acctMayWrite(e)` the one check for a new entry, an edit and a void. The name or a gate pass is not enough: the database can only read the mark, so without it his page says what to set. He gets no new vendor, new category or bill without a vendor. A payment from Cash is offered as for the owners, so it lowers the drawer Raees counts (his page shows the balance, not the row).
- The live rules must allow it first (`acctOutOwn`, `acctOutNew`; not published on 28 Dec 2026). Until then a save is refused with a plain message (`_acctSaveErr`) and the form stays open. Emulator: `tests/rules-emulator-acct-outside.js`. An edit by him is close to the rules' limit of 1,000 expressions per request: run that suite after any change to `acctOwnEdit`, `acctControl` or `acctReview`.

## New-look Store Room reads (Dashboard, Inventory, Log), behind the per-user flag
`js/store.js` "New look" block: `renderStoreDashboard()`, `renderInventory()`, `renderStoreLog()` return an empty `#store-kit-host` when `kitEnabled()` (js/kit-mount.js, `KIT_PILOT_USERS`, empty = nobody) and mount `ui-kit/src/screens/StoreRoom.tsx` one tick later; flag off or a kit failure draws today's pages from `_storeDashboardOldHtml()`, `_storeInventoryOldHtml()`, `_storeLogOldHtml()` (byte for byte, tested against the commit before the change). READ-ONLY: the model (`_storeKitModel`) is the data the page already loaded; stock level comes from `getStatus` / `getBalance`; filtering, sorting, parts and pages are `ui-kit/src/logic/store.js`. Buttons call today's functions (`showPage`, `showAddItemForm`, `editStoreItem`, `openPoIssueDetail`). Not built, open decision: Delete item and the Admin danger zone (full stock overwrite, reconstruct from the log); the kit points to today's page ("Open today's ..."). Tests: `tests/kit-store.test.js` (node), `dev/emulator/store-screen.js` (browser).

### Store stock core (`js/store-stock-core.js`, prefix `ss`, 28 Dec 2026)

The decisions behind every change of Store stock, pure (no page, no database); `js/store.js` and `js/store-accounts.js` do the reads and writes.
- **A change is a delta on the item as it is now.** `_storeStockTx` (store.js) reads the live item in a transaction; `ssApplyDelta` adds or takes the delta (a negative result is refused, or clamped to 0 for an Accounts take-back); `ssStaleItem` refuses a screen whose item is gone, became sized or flat, or changed unit.
- **A retry lands once.** An action's key (`ssOpKey` over an attempt id kept by `ssAttempt` until the action lands) gives its movements the ids `key-0`, `key-1`... If `key-0` is already in `store_transactions` the transaction writes nothing and returns `dup:true`. "Issue against PO" uses `ssPoIssueKey(po)` with no attempt id: a PO's trims go out once, and a PO whose need changed since the screen (`ssStaleNeed`) issues nothing.
- **Store Accounts purchase:** saved with `stockPosted:false, stockV:2` and turned true when the stock is in, so a crash between the money and the stock leaves an entry that says so (alert after 2 minutes, or at once with a reason; Retry posts it). Its log rows have the ids `acct-<entry>-<item>-<n>` (n = rows already in the log), the item write keeps its `updateTime` check, and a refused write reads the log again before it posts what is still missing. A Retry of a `stockV:2` entry does not ask "the log shows nothing yet": it cannot post twice. Entries without `stockV` keep the old question.
- **The two doors (30 Dec 2026, Ammar).** An Accounts purchase is the one door for bought stock; Receive is for stock with no bill and asks "Why no bill?" (`SS_NO_BILL`, kept on the movement as `noBill`). Before either saves, `_storeRecentIn` (store.js) reads the last days of `store_transactions` and `ssTwins` looks for the same item and total quantity, by either door, within `SS_TWIN_DAYS` (3) days: a yellow warning, "Same delivery, don't add" (saves nothing) or "Different delivery, add anyway" with a reason (`twinReason`, on the movement or on the purchase entry). It never blocks; when the log cannot be read it says so and saves. `ssNetReceived` counts a purchase as what it added after its corrections, so a voided one is nobody's twin. A purchase whose stock is not posted yet counts too (`_acctUnposted`). Not asked: a new item, an edit of a purchase, a retry of a save whose answer was lost (`ssAttemptOpen`; its row is found by its id).
- **A bought new item** is made from the purchase form ("+ New item", the Receive page's small form): `_storeAddEmptyItem` creates it with no stock just before the entry is saved, then the purchase posts the quantity as for any item.
- **Fabric In keeps its lot on a retry** (`submitFabricIn`, js/fabric.js): `ssAttempt` over the entry on screen; the first press's fabric code (lot) is kept in `_fabInPlanned`. A second press of the same entry (lost answer, slow save) looks the code up in `fabricin`: found = "already saved", nothing added; not found = saved with the same lot and roll codes (the inventory's duplicate-roll check still refuses a second copy). A changed entry is a new receipt. Tests: section 7 of `tests/number-burn.test.js`.
- Rules check: `tests/rules-emulator-store-stock.js` (emulator, by hand) shows the live and repo rules accept the purchase entry with `stockPosted:false, stockV:2`, the later `stockPosted/stockError/stockTx` patch, and refuse a second create of a log row id.
- Tests: `tests/store-stock-core.test.js`, and the Accounts cases in `tests/store-accounts.test.js`.

## View-only helpers (js/acct-view.js, 30 Dec 2026, OFF)
- On for the sign-in names in `ACCT_VIEW_USERS` (empty = nobody). Off, or the file not loaded, every page is what js/store-accounts.js draws by itself: tests/acct-view.test.js compares them.
- `_acctListTotals(rows, accounts, key)`: totals of ALL entries that match, not the page. Money in and out are what moved in our accounts: a bill on credit is shown apart ("Bought on credit"), a transfer between our accounts is neither, a float counts when it is given and not again when it is spent. Void and pending are counted, not added.
- `_acctCloseBlockers(month, inputs)`: the list on Review & close. It decides nothing. `acctCloseMonth` is unchanged and always runs on press. A new refusal there needs a line here; the test counts them.
- `_acctWhBlockText(last)` is the answer half of `_acctWhCloseBlock`, without the reload.
- The vendor's page passes the vendor into the same `acctForm` call and locks the field.

## Clear many, and the same bill twice (js/acct-save.js, 30 Dec 2026, OFF)
- On for the sign-in names in `ACCT_SAVE_USERS` (empty = nobody).
- `_acctClearOne(id)` in js/store-accounts.js is the one clear path: read again, compare, write `reviewedAt` and `reviewedBy`. The single Clear and Clear many both use it. Many = one write each, in order; a changed entry is skipped, never forced.
- `_acctFindDuplicate(entry, entries)`: same vendor (or person, or payee), amount and date, not void. A bill on credit and a payment on the same day do not match. It is asked in `_acctWrite`, for new entries by a person only (not `quiet` ones).
- "Save anyway" adds `possible duplicate` to `reviewFlags` and the optional reason in `dupNote`. An edit keeps the flag until an owner clears it. No rules change.
