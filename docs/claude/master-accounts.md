# Master Accounts (moved verbatim from CLAUDE.md)

## Master Accounts — M1 built (28 Sept 2026) · on `main` and served (29 Sept), rules reported published, deploy list unseen, not yet seen

Afnan, 27 Sept 2026: *"I want accounts but just for me and ammar, in short
master accounts … plan all the logics of build first so we have a good
foundation."* The plan is **`MASTER_ACCOUNTS_PLAN.md`** (v4, with an M1
status section, §21a) — read it before touching anything named `ma-`, `ma_`
or `MA_`. The planning record (v1–v4, the specimen, the two design reports)
is condensed at the end of this section.

**M2 (couriers and collections, 30 Sept 2026) is built on top of this and has
its own section below, "Master Accounts — M2 built".** This section is M1 as it
stood on 29 Sept 2026, status statements included: the heading's "rules reported
published" is M1's rules file, not M2's (M2's is a different, newer file, sent
and, on 30 Sept, reported published — not checkable; the M2 section has it); and
where it counts what M2 changed — 15 `ma_*` collections, eight `ma-*` page ids,
nine live Record kinds, "Coming later · 8" — the M2 section has the new numbers
(19, nine, eleven, 7).

**Where it stands — verified from git, 29 Sept.** Nine M1 commits on
`claude/master-accounts-planning-udoiw9`, now on `main`:
`bf09235` M1.1 the core · `1d8b3c5` M1.2 the rules · `06b9256` M1.3 the
pages · `7b4aa30` M1.4 the PDFs · `6f2e152` M1.5a the server functions ·
`4057303` M1.5b the client for them · `704056b` M1.6a edits and
confirmations held at the rules · `20260a0` M1.6b the screens, the idle
re-lock and the device cache · `7735410` M1.6c the server tightening
(attachments fail closed — decision 5; cherry-picked from the server
round's `5291a14`, which was built on `704056b`). After M1.6b, `main` was
merged INTO the branch eleven times — `1dc7fa9` (`origin/main` at
`1f6327d`, `CACHE_VERSION` v247), `feca515` (`4c8bfee`, v249), `be22046`
(`3333584`, v251), `d159f83` (`dc0e609`, v252), `1ae7e71` (`e1f84bf`,
v254), `5a36efe` (`bac4848`, v255), `672cf4f` (`d1af808`, v256), `69f5c72`
(`5996999`, v257), `ef7eabb` (`08b530a`, v258), `51cf6c3` (`1b56a46`, v259)
and `a436e8b` (`11bd681`, docs only, v259 unchanged) — **the last `main`
commit the branch has taken is `11bd681`**; between the second
and third, `efb75ce` named the nightly backup in the audit trail (v250),
and after M1.6c, `8e5fe0b` is its client half (v253): Settings says when
attachments are off. **Then the verification round's two fixes (29 Sept),
built side by side on `bef4dc4` and combined here:** `0a0df4b` (security —
V1, V2, V3, V5, V7, V8, V9, V11; its own title calls it "M1.6c
(security)", which is not the server round above) and `44166f3` (money and
screens — V4, V6, V10 and the visual QA's F01–F24; cherry-picked from
`8f1a1df`, author's message and trailers kept). What each changed, and how
it was checked, is under "The review round" below. **Then Afnan's three
calls on the QA's judgement findings (29 Sept):** `22cfd3e` (F26 and F27)
and `c836de2` (F25). **Then main's QA work came in, in three merges:** the
eighth, `69f5c72` (`5996999`: the Color Library's TCX codes tab, v257); the
ninth, `ef7eabb` (`08b530a`: main's QA-account work — `isQaRead()` on every
read rule and a uid pin in `isQa()` — v258); the tenth, `51cf6c3`
(`1b56a46`: the Color Library's Pantone C tab and Milanote opening on Mood
Boards, v259). **`8573391` keeps Master Accounts owner-only against that QA
work** (see "The gate"). The eleventh merge, `a436e8b`, took `11bd681`,
main's docs-only record of the QA-read publish. **Then the branch went INTO
`main`, on 29 Sept 2026, with Afnan's go-ahead** (relayed by the
coordinator: "Yes, merge into main"): `main` was fast-forwarded to `a436e8b`
first and then to `914b67a` — the docs commit that carried the first version
of this line (verified: `git ls-remote origin refs/heads/main` read `914b67a…`
at 16:17 UTC as relayed, and again at 16:24 UTC) — so `main` has no merge
commit of its own for it. The docs commit that carries this text sits on top
of `914b67a` and goes to `main` the same way. **Verified this run (29 Sept 2026, after a `git
fetch`):** every commit hash this section names that is a commit in this checkout — 46 of
them, the M1 commits `bf09235`…`44166f3`, the eleven merges, `22cfd3e`, `c836de2`, `8573391`,
`a436e8b`, `914b67a` — is an ancestor of `origin/main` (`git merge-base --is-ancestor`, none
false); `5291a14` and `8f1a1df` (the sources of two cherry-picks) are not in this checkout, and
the `md5`s named are file hashes, not commits. The Master Accounts files exist on `origin/main`
(`git ls-tree`: `js/ma-core.js`, `js/master-accounts.js`, `netlify/lib/ma-server.js`,
`netlify/functions/ma-attach.js`, `ma-share.js` and `ma-backup.js`, the `ma-*` and
`master-accounts-*` tests, `MASTER_ACCOUNTS_PLAN.md`). `git ls-remote origin refs/heads/main`
read `fa44f86…`, a docs-only commit two ahead of `a436e8b`; before this branch merged it,
`origin/main..HEAD` was 1 (the 29 Sept docs commit `f4298a0`) and `HEAD..origin/main` was 2.

- **On `main` since 29 Sept 2026, and SERVED — verified 29 Sept 2026 (16:39 UTC); the Netlify
  deploy list is still unseen.** ~~Netlify builds `main`, and nothing in a session can see its
  deploy list (`*.netlify.app` is blocked here, and this repo carries no Netlify commit
  statuses)~~ **SUPERSEDED: `groovyoperations.netlify.app` answers from a session.** Read this
  run by unauthenticated GET and compared by `md5sum` with `git show origin/main:<file>`:
  `sw.js` (`CACHE_VERSION = 'v259'`), `index.html` (it carries the `/js/ma-core.js?v=20260929v257`
  and `/js/master-accounts.js` script tags), `js/master-accounts.js` and `js/ma-core.js` — **all
  four byte-identical to `origin/main`'s**, and the served `sw.js` precaches both scripts. The
  last commit to touch any of the four is `51cf6c3`, so a build containing Master Accounts, at
  `51cf6c3` or later, is live: for these four files what Netlify serves is the current `main`'s,
  not an older build (a browser's own service-worker cache is a separate matter). **What this
  does not show:** the Netlify deploy LIST — whether `a436e8b`, `914b67a` and `fa44f86`
  (docs-only for those files) were built, skipped or failed, and which commit built the served
  bytes — or that the three `ma-*` Netlify functions are deployed and configured (none was
  called). `main` was `914b67a` when first checked (`git ls-remote`, 16:24 UTC) and `fa44f86` in
  this run, and GitHub Actions `tests` on `main` completed with success for both `a436e8b` (run
  36595973484) and `914b67a` (run 36596441345) — read from the workflow-runs API at about 16:25
  UTC; that is CI, not Netlify. `CACHE_VERSION` is v259, past the branch's last version before
  the QA merges (v257, `69f5c72`) and `main`'s (v256, `1b56a46`).
- **The rules: a third publish was REPORTED on 29 Sept 2026 (about 16:18
  UTC), and what the Console holds is still NOT known.** Afnan wrote "rules
  updated record", taken to mean he published the rules; **reported, not
  checkable from a session, and his message did not name the file.** The
  file he had been sent ten minutes before (as relayed) is the FINAL one, on
  `main` now: LF md5 `9d7ec162b9812b5358d2ce07a400824a`, 1,526 lines —
  main's file plus the 384-line Master Accounts block, none removed
  (verified: `git diff --numstat 11bd681 914b67a -- firestore.rules` reads
  `384 0`). **Hypothesis, unverified: that is what he pasted** — if so, the
  `ma_*` rules and main's QA-read rules are both live. Two publishes were
  reported earlier that day, and **neither was that file**: **Afnan's**
  ("rules published"), the merged file at `dcfef5c` — LF md5
  `acc9a3a1cec525ee4e1d335da30124fe`, 1,502 lines: main's rules plus the
  Master Accounts block with M1.6a and V3, and none of main's QA-read rules;
  **Ammar's**, recorded on `main` (`11bd681`, that evening): main's own file
  at `08b530a` — LF md5 `7d858a05ce8ecf6aae585bbd79892960`, 1,142 lines, with
  the QA-read rules and **no `ma_*` block** (verified: 0 `match /ma_` in
  it). If the Console still held Ammar's, **every Master Accounts read and
  write is denied — to Afnan and Ammar too**: it fails closed, each page
  shows *"Could not read … — republish firestore.rules with the Master
  Accounts block"*, and nothing is lost, because nothing could be written.
  **Which file is live, only the Console's rules history knows.** The test
  from Afnan's side is a Master Accounts page that loads; it needs a build
  containing Master Accounts to be served, which ~~is the unconfirmed Netlify
  deploy above~~ it is (verified above; the deploy list itself is still unseen). See "Firestore rules — published" before anything else.
  **Live QA probe of the 15 `ma_*` collections (this run, 29 Sept 2026, after the 16:39 UTC
  reads):** signed in as the QA account (Identity Toolkit HTTP 200; the password came from the
  environment and was never printed) and made ONE Firestore REST list (`?pageSize=1`) per
  collection — `ma_accounts`, `ma_sv_accounts`, `ma_parties`, `ma_items`, `ma_settings`,
  `ma_commitments`, `ma_counters`, `ma_feedback`, `ma_journal`, `ma_transfer`, `ma_counts`,
  `ma_closes`, `ma_audit`, `ma_backups`, `ma_shares` — **all 15 answered HTTP 403** (status
  only; bodies discarded, no document content read). The repo's read rule on each is
  `isMasterAccounts()` alone and `signedIn()` excludes QA (read from `firestore.rules`), so a
  refusal is what those rules give. **403 is AMBIGUOUS:** the same answer comes from a published
  file WITH the Master Accounts block and from one with NO `ma_*` block (default deny — e.g.
  Ammar's reported `7d858a05…`), so it does NOT show the block is live. What it does show: none of
  the 15 admitted the QA account, so the live rules do not expose the owner's books to it (a 200
  would have been a leak). Which file the Console holds is still unknown.
- **Master Accounts stays owner-only, even from the automated QA account
  (`8573391`, 29 Sept 2026).** Main's QA work made every read rule admit
  the QA account `claude@groovy.op` (`isQaRead()`); the 15 `ma_*`
  collections are the one named exemption — Afnan's words for the module
  were "just for me and Ammar" — so their read rules stay
  `isMasterAccounts()` alone. Held by `tests/qa-read-guard.test.js` (the
  exemption, and a section that fails if it ever becomes an opening),
  `tests/rules-emulator-qa.js` part 1b (QA REFUSED `get` and `list` on
  every `ma_*` path, with afnan and ammar as the control) and
  `tools/qa-snapshot-lib.js` (`ma_*` stays out of the default emulator
  snapshot). See "The gate".
- **The verification round's two blockers (V1, V2) are fixed** (`0a0df4b`),
  which is what let the branch go into `main`. What stays open is listed at
  the end of "The review round".
- **Afnan's answers to the three QA judgement calls (29 Sept 2026) — all
  three BUILT** (`22cfd3e` F26 and F27, `c836de2` F25). **F26** — the
  Record picker's nine live kinds are unchanged, and the eight that arrive
  in later milestones fold behind one "Coming later · 8" line, folded again
  every time the picker opens. **F27** — the rail slides over the page up
  to 1440px wide (it was 1200px), so below 1441px an open rail no longer
  narrows the page. **F27's cost:** below 1441px an open rail covers the
  page header's Record and ⋯ buttons (at 1024px also the period buttons
  Year and All); the rail's × closes it. **F25 — a correction to this
  record:** it said "keep the 'No opening balance yet' alert, no change",
  but **there was no such alert** — the QA had only suggested one. Afnan
  chose to have it ("yes build the opening balance alert", 29 Sept 2026),
  and it is built: while the book has no opening balance, Needs attention
  LEADS with a concern (red), "No opening balance yet — the books start
  when one is recorded.", whose **Record it** opens the Opening balance
  form directly (`window.maConcern` → `window.maRecordKind('opening')`).
  The rule is `maIsOpening(d)` in `js/ma-core.js`, the one definition —
  `maValidate`'s second-opening check reads it too: the book has an
  opening when any journal of kind opening is not void (journals are never
  pending; an opening dated before go-live still counts). It is weighted
  `Number.MAX_SAFE_INTEGER`, so it leads; `maNeedsAttention` shows it only
  when it is handed the document list, and a refused `ma_journal` read
  shows the error card, never the line (read from the code; the page
  behaviour is driven in `tests/ma-fix-money.test.js`). On an empty book
  the Dashboard card reads "2 need attention" (its author's Chromium run —
  reported).
- **Nobody has opened a page, a PDF or a share link on a real screen.**
  ~~The sandbox cannot sign in;~~ *(SUPERSEDED 29 Sept 2026: a headless QA session can sign in,
  but this module is owner-only — the QA account is refused on all 15 `ma_*` collections
  (probed, above) and is not on `_MA_USERS`, which is `['afnan','ammar']` in
  `js/master-accounts.js` — so no QA session can open these pages against live data).* Every
  visual claim below is headless Chromium.

### The files

- **`js/ma-core.js`** (2,304 lines at `1ae7e71`) — **PURE**: no DOM, no
  Firestore, no session, no clock unless a caller passes `today`; a guarded
  `module.exports` at the foot, which is how the functions and the node
  tests `require` it. Every decision the books make lives here once: both
  charts of accounts (`MA_CHART` for Groovy, `MA_SV_CHART` for the Savings
  book — seeded, its pages are M4), the settings and their defaults
  (`MA_DEFAULT_SETTINGS`, `maSettings`), July fiscal periods, whole-rupee
  money grouped in lakh/crore and spelled out (`maRsWords`), the tax block,
  the three document types (`MA_DOC_TYPES`: journal `JV`, transfer `TR`,
  count `CT`) and the six journal kinds, **`maBuildDoc` → `maValidate`
  (refuse / flag; 58 distinct rule names, 56 before M1.6b, counting
  the unknown-document guard) → `maPost`** (lines
  carrying the plan's §27 labels), balances, holders, the trial balance,
  the ledger with a running balance, edits / voids / confirmations, parties
  with terms and rate cards kept with history, items, the cost register,
  the rule-based 30-day calendar and "needs attention" lines, the
  Unlabelled and review queues, FIFO allocation (unused until M3),
  attachments as references, WhatsApp and share helpers, the PDF data
  builders (`maPdf*Data`) and Download the books. Since `44166f3` it also
  holds the ONE cash rule every total reads (`maHolderCash`, V4), the check
  that an edit raised a new flag (`maNewFlagRules`, V6), a period in words
  (`maPeriodLabel`) and a rate grouped the lakh way (`maRsRate`).
- **`js/master-accounts.js`** (3,113 lines at `1ae7e71`) — the pages. It
  reads Firestore, paints, and writes exactly what the core built: the
  writer, the loader, the re-lock, files, links, the owners' copy and the
  device cache at sign-out (which since `0a0df4b` reads Firestore's own
  queue before it deletes anything, and tells this person's other tabs —
  decision 12).
- **`netlify/lib/ma-server.js`** — code the three functions share, kept
  OUTSIDE `netlify/functions` so it is bundled rather than deployed as an
  endpoint (the postex-core precedent): the owner check (a verified ID
  token, `checkRevoked` on, so a revoked session or a disabled account is
  refused at once; the email compared EXACTLY, as the rules compare it, so
  `Ammar@groovy.op` is refused — M1.6c), `startAdmin(tag)` (a function that
  cannot start answers a generic 503 before it knows the caller, "The server
  is not set up yet — the reason is in the Netlify function log.", and logs
  the reason as `[ma-attach]` / `[ma-share] refused before the caller was
  known: …` — M1.6c), `cloudinaryConfig` (decision 5), Cloudinary's
  signature hand-rolled on node `crypto` (checked against golden values from
  the Cloudinary Node SDK 2.11.0 — **never against the live API**),
  server-minted file names `ma/<64 hex>`, and audit rows in the core's own
  shape.
- **`netlify/functions/ma-attach.js`** — POST, owners only. `status` (which
  of three states is in force — decision 5; `not_configured` answers 503
  with the whole status in the body), `sign` (the exact fields for a
  browser-to-Cloudinary upload as `type:'authenticated'`, under a name
  minted here, with `overwrite:0` inside the signature; the file never
  passes through Netlify and the secret never leaves it), `url` (a signed
  download link that dies in 5 minutes — asking again is how you look
  again). 25 MB cap and an image/PDF allow-list are checked here.
- **`netlify/functions/ma-share.js`** — `GET ?t=<token>` is **the one public
  door into the books** and opens exactly one PDF: a 32-byte token, 404 for
  an unknown or malformed one, 410 for a withdrawn or expired one, else a
  302 to a Cloudinary link that dies in 5 minutes (to the file's permanent
  public address in the fallback — decision 5), with `no-store`,
  `no-referrer`, `noindex` and a `default-src 'none'` CSP on the plain
  pages. POST `create` / `revoke` for the owners, each in the same batch as
  its audit row; since M1.6c `create` keeps the document's revision the PDF
  was made at (`subject.rev` → `docRev`: a whole number ≥ 1, absent when not
  sent, `400 subject` for anything else), returned at the top of the answer
  and inside `share`, and the share panel says when a live link is of an
  older revision. Link-preview fetches (WhatsApp building the preview, among
  a named list of bots) are counted in `previews`, not `opens`, so "opened
  once" means a person. A link lives `share.defaultDays` (7), capped at 90.
- **`netlify/functions/ma-backup.js`** — scheduled `30 * * * *`
  (`netlify.toml`). Each wake resolves any export still running (done, or
  failed with Google's own words) and, at the first wake at or after
  **03:30 UTC (08:30 PKT)**, starts ONE Firestore managed export of every
  `ma_*` collection plus the feeders (`postex_orders`, `wh_sales`,
  `acct_*`, `shopify_orders`) and, since 26 Dec 2026, all 33 HR collections
  (`HRM_COLLECTIONS` in `netlify/lib/hrm-firestore.js`; before that only
  `payroll_runs` and `payslips`; with `HRM_DB=1` they go in a second export,
  of `hrm-db`, to the same path + `-hrm`) to
  `gs://$MA_BACKUP_BUCKET/ma-backups/<UTC stamp>`, under a day id claimed
  in a transaction so two wakes never start two exports. **Why hourly, when
  the plan said daily:** an export takes minutes and a scheduled function
  gets seconds, and the Today page reads only the LATEST row — resolved
  once a day, last night's failure would be buried by tonight's fresh row
  the moment it was found. "Not set up" is written as a failed,
  `not_configured` row, never as a backup that worked. Its audit rows carry
  `by:'ma-backup'`, which the trail shows as "Nightly backup" (`efb75ce`).
  It cannot be opened by URL (Netlify answers 403 to a scheduled function);
  the first run after 03:30 UTC is the test, and it writes its own result.
- **Tests:** `tests/master-accounts-core.test.js`, `master-accounts.test.js`,
  `master-accounts-pdf.test.js`, `master-accounts-files.test.js`,
  `master-accounts-screens.test.js` (M1.6b), `ma-server.test.js`,
  `ma-attach.test.js`, `ma-share.test.js`, `ma-backup.test.js`,
  `ma-fix-sec.test.js` (130, `0a0df4b` — it drives the real `js/auth.js`
  and `js/master-accounts.js` against stubbed bridges and a fake IndexedDB)
  and `ma-fix-money.test.js` (128 at `44166f3`; 155 at `22cfd3e`, 180 at
  `c836de2`), with
  `tests/ma-fake-admin.js` (an in-memory Admin SDK).
  **`tests/rules-emulator-ma.js`** is NOT a `*.test.js` — it needs
  firebase-tools, the emulator and Java; its header has the commands, and
  it builds every document with the app's own `js/ma-core.js`. Fourteen
  `master accounts — …` `smoke-layout` fragments; the six nav pages in
  `smoke-app-phone.js`.

### The pages, and the one Record button

Eight page ids through ONE `renderPage` line (`id.startsWith('ma-')` →
`maRenderPage`): **Today** `ma-overview` (cash in hand as the hero, in and
out this month, owed to us less we owe, Needs attention, cash by holder,
the next 30 days and a day-by-day strip) · **Money** `ma-money` (holders,
pending transfers, counts; a holder's statement is `ma-holder`) · **Money
out** `ma-out` (in M1 the cost register only — commitments with their
state, and *Record payment* prefilling a Money out) · **Vendors**
`ma-parties` (called Parties until v592; the other kinds are on its second tab,
Other accounts; one is `ma-party`: terms and rate card with history,
documents, ledger) · **Ledger** `ma-ledger` (postings, documents, the
Unlabelled and review queues, and a document rail with its edit history,
edit / void / confirm / review, files, PDF and share) · **Close & audit**
`ma-close` (the quarters and their state — no screen closes a quarter yet,
see decision 7 — backups, Download the books, the audit trail, settings,
the chart, items). The plan's other four (Money in, Costing, Savings,
Reports) arrive with later milestones.

**Record** in every page header opens one picker: nine live kinds (Money
out · Money in · Transfer · Count · Owner put money in · Owner took money
out · Opening balance · Journal · Commitment) and eight named with the
milestone they arrive in (Collection M2; Bill, Payment, Purchase order,
Receipt M3; Payout, Loan, Savings entry M4). Nav: a collapsible **"Master
Accounts ▸"** sidebar section (not "Accounts", which the Store section
already carries), **"Master Accounts ›"** in the owner's phone More sheet,
and an owner dashboard card (cash in hand · how many need attention).

### The collections — all owner-only, read AND write

Masters: `ma_accounts`, `ma_sv_accounts`, `ma_parties`, `ma_items`,
`ma_settings`, `ma_commitments`, `ma_counters`, `ma_feedback`. Documents:
`ma_journal`, `ma_transfer`, `ma_counts` — **the id IS the number**
(`JV-27-0001`: kind, fiscal year, sequence). Then `ma_closes`, `ma_audit`
(append-only), and `ma_backups` / `ma_shares` (written by the functions
only). An `ma_*` collection not named in the rules is default-deny, even to
an owner.

**There is no `ma_postings`.** The plan's §7 and §16.2 name one; M1 stores
none. Postings are computed in the browser from the documents on every
render (`maPostAll`), balances are never stored (the plan's §2), and the
emulator checks by name that an owner is refused `ma_postings`. M1's volume
is small enough to read every document whole; `js/master-accounts.js`'s
header records the plan once a quarter is locked (read from the last close
onward, page the rest).

**The one balance read from elsewhere is the store drawer (1010):** Store
Accounts' `_acctBalances().cash`, through `loadAccountsData()`. Since M1.6b
it is read fresh with a 12-second bound, says "as of", and is read again
after five minutes. A failed read is never a zero — cash in hand says
"drawer not read — incomplete". Nothing in Master Accounts may spend from
the drawer (`holder.mirror`); a handover to or from it is a transfer, and
waits (below).

**Every cash total reads ONE rule, `maHolderCash` (V4, `44166f3`).** A
handover waiting to go INTO the drawer is taken out of the drawer's figure,
because Store Accounts' balance moves when Raees records the handover —
before an owner confirms it here. Before the fix only the 30-day panel took
it out, so the Today hero counted it twice. The hero, both holders tables'
totals, the Dashboard card and the 30-day start all go through it now, and
each says what it leaves out: under the hero, on a "Less: handed into the
drawer, not confirmed yet" line above a holders table's total, and on the
Dashboard card. **The trade-off, stated rather than hidden:** until Raees
records the handover in Store Accounts, every total is short by it, and says
so beside the figure. Neither way can a total read more than is there.
Whether Raees in practice records a handover before an owner confirms it is
not verifiable from a session.

### The gate — four lists, one test

`_MA_USERS` (client, by username) · `MA_OWNERS` (the core) ·
`isMasterAccounts()` (rules, by email) · `MA_OWNER_EMAILS` (the functions).
`tests/ma-server.test.js` holds all four equal — widening one alone fails
there. Afnan and Ammar only, and by name, never by role: no third owner and
no Mustafa. Raees and Umair appear only as the people whose hands a holder
is in — they confirm on paper, through an owner — until M8 carries their own
entry surfaces over.

**This is the app's first owner-only READ.** Every other collection is
readable by some wider group. The committed emulator test refuses a read of
every `ma_*` collection to Mustafa (a manager), Raees and a signed-out
caller (re-run against the merged rules at `1ae7e71`: 241 / 241); the
security review extended that to Umair, Daniyal, Sami, Arfat, an email-less
token and an upper-case email (reported, from its own scratch probe). The
`js/shared.js` entry points are `typeof`-guarded and fail CLOSED. Main's QA
identity (`claude@groovy.op`, merged in with `1ae7e71`) is on none of the
four lists, and `isMasterAccounts()` is built on `signedIn()`, which main's
rules now make exclude it (read from the rules file).

**Master Accounts is owner-only from the QA account too, and that is a
NAMED exemption, not an omission (`8573391`, 29 Sept 2026).** Main's QA work
made every other read rule admit the QA account through `isQaRead()` (91
read rules, ~~93~~ 94 lines in the file — corrected 29 Sept 2026). The 15 `ma_*`
collections are the one family that does not — Afnan's words for the module were "just for me and
Ammar", and the account used for automated QA must not read the owner's
books — so their read rules stay `isMasterAccounts()` alone. Verified at the
tip: no `isQaRead()` and no `isQa()` inside any `ma_` block. Three things
hold it, so it cannot turn into an opening (each read from the files):
`tests/qa-read-guard.test.js` exempts the `ma_*` blocks from three checks
that hold every other collection, and has a section of its own — every
`ma_` read rule is exactly `isMasterAccounts()`, no `ma_` block mentions
`isQa` or `isQaRead`, `isMasterAccounts()` is built on `signedIn()` and
names no QA account, the exempt family is the literal `ma_` prefix, and all
15 known collections are found; `tests/rules-emulator-qa.js` part 1b proves
QA is REFUSED `get` and `list` on every `ma_` path, with afnan and ammar
succeeding on the same documents as the control (604 / 604 in that suite,
reported by the merge agent); `tools/qa-snapshot-lib.js` (`OWNER_ONLY_BOOKS`,
`isOwnerOnlyBooks()`) keeps `ma_*` out of the default emulator snapshot —
an explicit `--collections ma_…` is still honoured, a deliberate ask by
someone holding live credentials (the merge agent's call, flagged for
Afnan). **Not held by any committed check:** nothing in the repo checks LIVE
that QA is refused — `tools/qa-probe.js` has no `ma_` line (`grep -c ma_
tools/qa-probe.js` reads 0, re-read 30 Sept 2026) — ~~and `QA_ACCESS.md` still
says QA reads owner-only collections (its lines 12–13) and "reads everything"
(line 78), with no `ma_` exception; that file is `main`'s and was not edited
here.~~ *(SUPERSEDED 29 Sept 2026, PR #100 `e1a767b`: `QA_ACCESS.md` now names the
`ma_*` exception — verified 30 Sept: `grep -n ma_ QA_ACCESS.md` hits its lines 23,
29, 53, 97 and 166.)* **Held live only by a one-off:** a REST list of all 15
`ma_*` collections as the QA account on 29 Sept 2026 answered HTTP 403 for each —
ambiguous between "block not published" and "block published, QA refused" (see
"On `main` since" above). It predates M2's four collections (19 now; their read
rules are `isMasterAccounts()` alone too — verified), which no live probe has
touched; in the emulator QA is REFUSED on all 19 (`tests/rules-emulator-qa.js`,
re-run 30 Sept: 632 passed).

### The decisions that hold it up — with the reasons

1. **One transaction per new document:** read `ma_counters/{type}`, mint
   the number for the document's fiscal year, write the counter, the
   document and an `ma_audit` row. A refused write spends no number (the
   Pattern Hub lesson). A transaction needs a connection — offline, the
   page says so and writes nothing.
2. **A document changes in exactly four shapes, and the rules hold each:**
   EDIT (rev + 1; `edits[]` grows by ONE row by the caller that names
   exactly the fields that changed), VOID (a transition with a reason,
   never a rewrite), CONFIRM (a pending transfer), REVIEW (the two review
   fields, in the reviewer's own name). **No client delete on any `ma_*`
   collection, ever.** Since M1.6a an edit also: never moves the status, a
   confirmation, a review or a void; **names `amount` and `tax`** (they are
   what posts — before M1.6a the rules let an edit move them unnamed);
   keeps `month`, `quarter` and `fy` bound to its date; stores its own live
   flags, and **clears the review when a figure moved** (an owner reviewed
   the old figures, not the new ones). A count keeps the book it was held
   against unless its day or count moves, and which holder was counted
   cannot change. The JS lists (`MA_EDIT_FIELDS`, `MA_EDIT_DERIVED`,
   `MA_FIGURE_FIELDS`) and the rules' lists are held equal by a test.
   **Since `0a0df4b` (V3) the rules also check SHAPES** on every
   `ma_journal` / `ma_transfer` / `ma_counts` create and edit (`maShapeOk`):
   a holder code is a STRING of four digits, the first not 0 (`maCodeOk` —
   the number `1010` and `"1010 "` are no code); an amount is whole rupees
   above zero (a count: counted and book whole and ≥ 0); the journal kinds
   that move money through one holder (money out, money in, capital,
   drawing — held equal to the core's list by a test) name that holder as a
   code; an edit's new row names only fields an edit may change and is
   stamped within five minutes of the server's clock; and `historical` may
   move only to what the date and `goLive` say (`maGoLive()`:
   `ma_settings/main`'s `goLive`, else `2026-10-01`, held equal to
   `MA_DEFAULT_SETTINGS.goLive`). Codes must be strings, so a stored
   document with a numeric code would be refused on its next edit; the app's
   builder writes strings, and until the merge into `main` (29 Sept) no
   build of the branch was deployed, so none is expected (not checked
   against live data). **Since `44166f3` (V6)** an
   edit that raises a flag the document did not carry clears the review too
   (`maNewFlagRules`, compared by rule, so a re-worded message is not new) —
   taking the note off a Money out booked to an income account moves no
   figure but makes a claim no owner has seen. The rules already allowed
   that write (checked against the combined rules in the emulator, 5 / 5).
   **Still not held at the rules, and owner-forgery only:** an edit that
   names a real field can store whatever `flags` it likes (C1, partly
   closed — the rules cannot re-derive `maLiveFlags`), and an edit row's
   `before` / `after` values are not bound to the document (C2, partly
   closed — its date and its field list are).
3. **Who confirms a transfer is ONE map, never the form's choice.**
   `MA_HANDS` / `MA_DRAWERS` (`js/ma-core.js`, read off the seeded chart)
   and `maHands()` / `maDrawers()` (rules) — a test holds them equal. The
   person whose hands the money reaches confirms: an owner in the app,
   anyone else "on paper" (an owner holding the signed receipt, recorded as
   `confirmVia:'paper'`). Pending counts in neither holder. Driven through
   `maTransferConfirm` at `704056b`:

   | Route | Waits for | How |
   |---|---|---|
   | MCB → the owner who records it · an owner's cash → MCB | nobody | posts at once |
   | MCB → the other owner · one owner's cash → the other's | that owner | in the app |
   | anything → the drawer (1010) | Raees | on paper |
   | the drawer → MCB (a holder nobody holds) | Raees | on paper |
   | the drawer → Afnan or Ammar | that owner — **even when they recorded it themselves** | in the app, after *"Has Raees recorded it?"* |
   | anything → the warehouse till (1040) | Umair | on paper — and refused today: 1040 is switched off until M5 (`holder.inactive`) |

   **This REVERSES M1.3's "a transfer into the mirrored drawer posts at
   once."** The drawer's balance is read from Raees's Store Accounts, so a
   handover posted here before he books it there is counted twice or not at
   all (money review F9) — the drawer is therefore his hands in BOTH
   directions, and confirming asks first whether he has recorded it. A
   transfer that waits for, or was confirmed by, someone keeps its from,
   to, amount and date: void it and record it again (money F6 — before
   M1.6a a note-only edit of a confirmed transfer sent it back to pending
   and moved two balances behind a row that said "note"). A create may carry
   no `confirmed*`, `reviewed*` or `voided*` key, and its status,
   `confirmBy` and `confirmPaper` must be the map's answer (security F2).
   The F2 residual the verification round found — a hand-written transfer
   with a non-string code or a negative amount skipping the derived
   confirmation — is closed at the rules by V3 (`0a0df4b`, decision 2).
   **F9 on the screens is closed by V4** (`44166f3`): the Today hero, the
   holders tables, the Dashboard card and the 30-day panel all take a
   waiting drawer handover out through `maHolderCash` ("The one balance read
   from elsewhere" above). It still rests on Raees booking a handover in
   Store Accounts before an owner confirms it here — unverified.
4. **Journals cannot do what the other kinds refuse — in the client only.**
   A general journal that moves money between two holders is refused
   (record a transfer: it waits for the receiver); one that pays out of a
   holder with no file or no named payee is flagged; a second opening for
   an account is flagged (money F12). **The rules language cannot loop over
   a list**, so none of this is held at the rules — the one known gap the
   rules comment names.
5. **A file is a REFERENCE, never a URL.** `{publicId, format, type, …}`,
   picked field by field (`maAttachClean`): a private link is dead in five
   minutes anyway, and in the public fallback the URL is the file's only
   lock, which a stored copy would carry into every export and backup —
   Cloudinary's answer holds both `secure_url` and `url`, so a spread of it
   would have stored them.
   Adding a file later is an edit with history; the "no bill" flag is
   answered by derivation (`maLiveFlags`), not by rewriting stored flags.
   **Attachments FAIL CLOSED (M1.6c, `7735410`; security F7).**
   `cloudinaryConfig` answers one of three states: `signed` (both keys set
   — private files, links that expire), `public` (no usable key AND
   `MA_ALLOW_PUBLIC_ATTACH` exactly "1", spaces trimmed — the app's unsigned
   `groovy-ops` preset under the same random name: the file is PUBLIC, its
   address opens it for good, and files uploaded in that mode STAY public
   after the keys are set), or `not_configured` (neither — nothing is
   uploaded and no link is made). A key holding whitespace is not a key.
   Before M1.6c the public fallback was what a missing key silently meant;
   now it is only ever chosen. When not configured, `sign` and share
   creation answer `503 not_configured` with one plain sentence — what is
   missing (never its value) and both ways out — and `status` answers 503
   with the state; `url` and the share GET are unchanged, so a file that is
   already public keeps opening. Signed uploads carry `overwrite:0` inside
   the signature: that is how Cloudinary's Node SDK 2.11.0 sends
   `overwrite:false`, and the signature is pinned to the SDK's own output.
   Settings (Close & audit) asks the server and says which state is in
   force — "Attachments are off — not set up." with the server's sentence
   (`8e5fe0b`, keyed on the body's `state`, never on `code`: the generic
   503 a function sends before it knows the caller carries
   `not_configured` too), private, or public because the opt-in is 1.
   **Unverifiable from a session, and the first real upload is the test:**
   whether the live Cloudinary account accepts `overwrite=0` on
   authenticated uploads, what it does with a replayed upload, and the
   plan's size limits.
6. **The audit trail is written NOW and shows who from `by`.** Since M1.6a
   the rules refuse an `ma_audit` row whose `at` is more than five minutes
   from the server's clock, and the trail and its Excel print the name
   derived from `by` (the field the rules bind to the signed-in person),
   never the stored `byName` — and "Nightly backup" for the backup
   function's own rows (`efb75ce`; no client can write that `by`).
   **The client writes every document, edit, void, confirm, review and
   master change in ONE transaction or batch with its audit row, so once
   these rules are published a device whose clock is more than five minutes
   off has every Master Accounts write refused** — the error says to check
   the clock. The rules do not themselves require an audit row beside a
   document write (only the quarter re-lock checks for one); the pairing is
   the client's. The "opened" and "unlocked" rows are written quietly and
   fail silently. Since `0a0df4b` (V3) an edit's own row in `edits[]` is
   held to the same five minutes, which adds no new clock failure: every
   edit already goes out beside an audit row (both page call sites stamp
   `Date.now()`, and a test fails if a new call site does not).
7. **Quarters:** a close is born LOCKED and a reopened quarter goes back
   through an audited re-lock (`maCloseRelock`, the rules' `maRelockOk` —
   the audit row must be created in the same batch), security F3b. **No
   M1 screen writes `ma_closes`** — "the quarter lock arrives with M11",
   and a test asserts the page never writes one — so the lock rules and
   the "quarter closed" refusals on confirm and review are ready but
   unreachable from the app today.
8. **Loaders never reject.** `maLoad` settles all eleven reads on their
   own; a refused one is an error card naming the collection ("… republish
   firestore.rules with the Master Accounts block"), never an empty list or
   a zero — the Store lesson.
9. **The PDFs compute nothing.** Five `js/print-engine.js` variants, every
   figure from `maPdf*Data`: `ma-ledger` (one account, A4 LANDSCAPE, its
   head redrawn on every page), `ma-statement-party`, `ma-statement-holder`
   (A4), `ma-receipt` (a transfer's handover slip — the plan's collection
   receipt needs M2's collections) and `ma-voucher` (a Money-out voucher —
   bills and allocation are M3), both A5 with VOID and "Revised · rev N"
   stamps, N being `maRevOf` — ONE revision number for the rail and the
   paper, which M1.5b found disagreeing by one. Since M1.6b the ledger
   draws no opening, closing or Balance column under a narrowing filter or
   for the mirrored drawer (`balanceHidden`), and says why. **The slips are
   `full` but print English:** the embedded Urdu font cannot draw what
   jsPDF emits (see "Print design system"), and `_prMaUrduOk` asks the font
   before drawing a word of Urdu. A slip in waiting never prints a
   confirmation.
10. **Download the books** (Close & audit): a JSON of every `ma_*`
    collection — the copy a restore would read, shaped for the plan's
    `ma-import`, which is NOT built — and one Excel workbook (the
    postings, the trial balance, every collection as a sheet). A
    collection that could not be read is named in both files, the share
    tokens are withheld (M1.6b), and the download writes an `export` audit
    row.
11. **The idle re-lock (§29)** asks again after `relockMinutes` (15): the
    fingerprint where this device has the app lock (`_lockShow`), else the
    password (`reauthenticateWithCredential`). The clock is a per-uid
    `localStorage` timestamp (`groovy-ma-active`) — a curtain, not a
    boundary; a sign-in inside the window counts as activity. **Since M1.6b
    the lock is asked everywhere, not only on navigation** (security F5: a
    page left open showed the books until someone touched it, and that one
    touch reset the clock): a tap or a key on an `ma-*` page while the lock
    is due SHOWS the lock and never touches the clock; every repaint asks
    first; coming back to the tab and a 30-second check swap an open page
    for the lock; an open form or share panel closes with it; the idle lock
    writes no audit row (unlocking writes a quiet "entered" row), so the
    word "relock" stays the quarter's. **F5 is closed since `0a0df4b`
    (V5):** every relock check — the tab coming back, the 30-second timer,
    a tap anywhere — also swaps the Dashboard card's figures for "Master
    Accounts is locked — open it to unlock." (`_maCardRelock`), so a card
    painted before the lock came due no longer keeps them. (Read from the
    code, not reproduced: `_maPopulateDashboard` checks the lock once,
    before its reads, so a lock that falls due while they run is painted
    over until the next check — at most 30 seconds.) **And the fingerprint
    opens the books only on a real check (V9):** `_lockDone(verified)`
    (`js/auth.js`) passes true only when the authenticator's UV bit was set;
    "nothing to guard" — no lock record, no WebAuthn, an old cached
    `index.html` — passes false, which the app lock's own callback ignores
    (it must never strand anyone) and Master Accounts' unlock treats as "ask
    for the password".
12. **An owner's sign-out takes the books off the device (M1.6b, security
    F6; rewritten by `0a0df4b`).** `doLogout` and `lockUsePassword`
    (`js/auth.js`) first call `window.maBooksOffDevice()` behind `typeof`;
    `index.html` bridges `terminate`, `clearIndexedDbPersistence` and
    `waitForPendingWrites` for it. For an owner, in this order (read from
    `_maBooksOffDevice` at `1ae7e71`): wait for pending writes (≤ 5 s) →
    tell this person's other Groovy Ops tabs to go to the login
    (BroadcastChannel `groovy-ma-signout`, with a localStorage key for a
    browser without it — V8) → terminate Firestore (≤ 5 s; a terminate
    that never settles is `stay` — V11) → read Firestore's OWN mutation
    queue (≤ 5 s, `_maQueuedAny`, the SDK 10.12.2 IndexedDB layout:
    `mutations` and `mutationQueues`) → delete the copy (≤ 5 s). **The copy
    is KEPT, and the owner told why, whenever anything is waiting** — this
    person's writes (`queued`) or ANYONE ELSE's on this device (`others`,
    V2: one database holds every account's unsent writes, and deleting it
    had deleted theirs) — **or when the queue cannot be read** (`unchecked`,
    fail safe). A delete refused because another tab holds the copy, or one
    that does not finish, is `stay`: Sign out then reloads still signed in
    (and cold, so the lock is asked again, if the lock came up meanwhile),
    while **the lock's "Use password instead" ALWAYS signs out** (V1): the
    lock stays on screen and nothing unlocks it (`_lockLeaving`) until it
    has, `u` leaves sessionStorage first, and it says the copy stayed. **One
    way out per tab** (V7): a second Sign out, or one of each, gets the
    first one's promise (`_authLeave`); one that failed is forgotten and its
    error re-thrown, and `maBooksOffDevice` itself runs once per tab. A tab
    whose Firestore was terminated under it goes to the login too (V8). A
    cached `index.html` without the bridges signs out exactly as before.
    **Checked by its author with the real SDK 10.12.2 in Chromium against
    the emulator (reported, not re-run here):** Mustafa's queued write was
    lost to Afnan's sign-out before the fix (the admin read answered 404)
    and reaches the server after (200). **What it cannot promise:** a
    changed SDK layout reads as `unchecked` and KEEPS the copy (safe, but it
    then never clears until this code learns the layout); a kept copy stays
    on a shared device until the other person has signed in online and the
    owner signs in and out again — the message says exactly that.
13. **Classic-script hygiene:** every global is `ma`/`_ma`/`MA_`-prefixed
    (one lexical scope with every other file), no `window.X=` names a
    top-level function (the Board calendar freeze), and the CSS is one
    block where every selector carries `.ma-` — `.ma-*`, `table.ma-*`,
    `textarea.ma-in`, `a.ma-btn` — the `today` / `cal-today` class
    collision below is why. Checked at `1ae7e71` and again at `672cf4f`:
    all 275 selector parts in the block carry `.ma-` (282 since F26's
    `.ma-fold` and `.ma-soon` rules; re-counted at `a436e8b` with a script
    written for it, still every one). **Three of them reach outside the shell, from
    `44166f3` (F01/F02, a sticky header and rail):**
    `#main-content:has(>.ma-shell)` (≥601px: `overflow-x:clip;
    overflow-y:visible` — `#main-content` was a scroll container that never
    scrolls, so nothing inside it could stick) and `#scr-app
    #main-content:has(>.ma-shell) .ma-head` / `… .ma-rail` (the 52px under
    the top bar; the rail's only above 1440px since F27, 1200px before).
    **Why they are safe:** each
    matches only while an `.ma-shell` is `#main-content`'s direct child —
    i.e. only on a Master Accounts page — and the two whose subject is not
    `#main-content` are `.ma-` elements; the offsets carry the same
    `:has(>.ma-shell)` as the rule they depend on, so a browser without
    `:has()` drops all three together and the header stays in the flow as
    it was before (the fixer measured that in Chromium by deleting the
    `:has()` rules — reported; with the offset left alone it had pushed the
    header 70px down over the tabs). `#scr-app` scopes the 52px to the real
    shell, because the layout probe's fragments have no top bar.
    **Unverified on real devices:** `:has()` (Chrome 105, Safari 15.4,
    Firefox 121) and `overflow:clip` (Chrome 90, Safari 16) — Safari
    15.4–15.6 has the first and not the second, which drops the `clip` and
    leaves both axes `visible`; not seen, not measured.

### The review round (28 Sept, against `4057303`), and the verification after it

Two adversarial reviews, each finding reproduced by a script or a probe.
Their reports (`review-money/findings.md`, `review-sec/findings.md`), and
the verification round's, lived in the session scratchpad and are
deliberately not committed: this repo is public and they carry step-by-step
reproductions — this summary is the record.

- **Money and data integrity:** thirteen F-numbered findings — nine
  labelled major (F9 "design — numbers reproduced, process not
  verifiable"), four minor — plus minors M1–M4, nits N1–N3 and two
  suspected, not reproduced. **The posting engine held:** 20,000 fuzzed
  documents through `maBuildDoc → maValidate → maPost` all balanced, and a
  trial balance over 46,407 lines was zero (reported, not re-run).
- **Security and privacy:** the boundary against non-owners held. Four
  major — an edit could move money without naming it (F1), a transfer's
  confirmation was enforced only by the form (F2), the idle re-lock never
  fires on an open page (F5), and **the books stay in the browser's
  IndexedDB after sign-out** (F6: reproduced with a newer SDK than the
  app's pinned 10.12.2 — a non-owner on the same browser profile read an
  owner's journal from the offline cache while the server refused him) —
  plus minors F3, F3b, F4, F7 and nits.
- **M1.6a (`704056b`) closed the rules-side items:** security F1, F2, F3,
  F3b, F4; money F2, F6 and its receipt addendum, F7, F8, F9, F11, F12,
  M4 — each as recorded in decisions 2–7.
- **M1.6b (`20260a0`) closed the screens' items — per the verification
  round, which re-checked every finding against `20260a0`:** money F1, F3,
  F4, F5, F10, F13, M1, M2, N1–N3 FIXED; security F6 FIXED "with two new
  problems" (V1, V2). **Still partly open** by the same round: money F9
  (V4) and M3 (voiding withdraws live share links and the list says when a
  document changed since its link, but an edited document's link still
  serves the old PDF); security F2 (a hand-written transfer with a
  non-string code or a negative amount still skips the derived
  confirmation — V3, a rules change) and F5 (V5). **Not fixed at
  `20260a0`:** security F7 (the attachment fallback fails open) and the
  server nits — the server round.
- **M1.6c (`7735410`, the server round) closed F7 and, by its author's
  account, the server nits:** attachments fail closed (decision 5),
  `overwrite:0` is signed, nothing internal leaks before the owner check
  (`startAdmin`), the owner email is compared exactly as the rules do, stale
  comments in `ma-server.js` and `ma-backup.js` were corrected, and share
  links record the document's revision (`docRev`), so the share panel can
  say a live link is of an older revision (money M3 — the link still serves
  the PDF it was made from). Its author verified it with 22 deliberate
  breaks, each caught by name (reported, not re-run here); its client half
  is `8e5fe0b`, whose four changes were each reverted once and caught by
  name.
- **The verification round's own new findings, V1–V12** (two blockers,
  V1 and V2, both in the sign-out work of decision 12), and a visual QA of
  the pages (F01–F27, 24 of them fixes and three judgement calls). V1–V11
  and F01–F24 are fixed in the two commits below; V12 is recorded only.
- **`0a0df4b` — the security fixes (29 Sept):**
  - **V1 (blocker)** "Use password instead" reopened the app with no
    fingerprint lock when the books could not come off the device. It now
    always signs out, the lock stays up until it has, and any reload is a
    cold start (decision 12).
  - **V2 (blocker)** an owner's sign-out deleted OTHER people's unsent
    offline writes. The queue is read first, and anything waiting — or a
    queue that cannot be read — keeps the copy (decision 12).
  - **V3** the rules never type- or sign-checked codes and amounts; now
    `maShapeOk` / `maCodeOk`, the edit row's clock window and field list,
    and `historical` against `goLive` (decision 2). By its author's
    account this closes V3's notes C3 and C5, and C1 and C2 only partly.
  - **V5** a Dashboard card kept its figures after the lock fell due
    (decision 11). **V7** a second Sign out said the books were KEPT
    while the first was deleting them — one way out per tab now. **V8**
    another open tab was left signed in but broken — it goes to the login.
    **V9** Master Accounts' fingerprint unlock opened the books with no
    fingerprint — `_lockDone(verified)`. **V11** `terminate` had no bound.
- **`44166f3` — the money and screen fixes (29 Sept, cherry-picked from
  `8f1a1df`):**
  - **V4 / F04** one rule for every cash total, `maHolderCash` ("The one
    balance read from elsewhere"). **V6** a new flag clears the review
    (decision 2). **V10** `maRsShort` picks its unit from the ROUNDED
    figure: ₨99,99,999 is "₨1 cr", never "₨100 lac".
  - **F03** a yearly bill opened before its first due day is upcoming, not
    overdue (`maCommitmentStatus` never looks back past `historyFrom`).
    **F05** Needs attention reads a period in words, uses the past tense
    for a day gone by, makes a part payment past its grace a concern, says
    "by you" to the one who confirms, and offers Confirm only to someone who
    can. **F19** a commitment whose amount varies is never ₨0: it adds
    nothing to the projection and every surface says "amount varies"
    (the Excel says "varies"). **F15** a rate is grouped the lakh way
    (`maRsRate`).
  - **The screens:** F01/F02 the header and the rail stick below the top
    bar (decision 13). F06 a holder's waiting transfers in date order, the
    whole row opens the transfer. F07 kinds, channels, periods and days in
    words. F08 "in October 2026" / "since Wed 1 Jul 2026", never "in Since
    …". F09 a switched-off commitment reads "off". F10 the audit trail's
    Document column does not wrap. F11 the word "void" is not struck out,
    the row's description and amount are. F12 "Would have posted" / "Posts
    once confirmed". F13 a phone form's select is full width. F14 phone
    tap targets ≥ 34px. F16 every calendar event is in its cell ("+N more"
    opens the day in the rail). F17 one rule above a phone total. F18 the
    skeleton and the error page sit inside `.ma-shell`. F20 under 1200px
    (1440px since F27) the rail stretches between the top bar and the foot
    and scrolls — at
    1024×768 a tall one had lost Edit, Void, Voucher (PDF) and Share
    voucher off the screen. F21 a due day never breaks. F22 the Parties
    filter is one row on a phone. F23 phone tabs wrap. F24 a section's
    actions wrap as one group.
- **`22cfd3e` and `c836de2` — Afnan's three calls (29 Sept), built on top
  of the fixes:** F26 folds the Record picker's eight later kinds behind
  one "Coming later · 8" button (a real button with `aria-expanded`, opened
  in place, folded again each time the picker opens, written nowhere); F27
  holds the slide-over up to 1440px (`@media (max-width:1440px)`, the
  rail's sticky column from 1441px); F25 is the "No opening balance yet"
  concern ("Where it stands"). **Checked by their author (reported, not
  re-run here):** for F26 and F27, 16 new reverts and 4 updated ones, all
  caught, the 78-entry revert script re-run on the rebased tree, all
  caught, axe over the picker folded and open in both themes (0
  violations), and Chromium at 1024–1600px in both themes; for F25, 10
  reverts, all caught, eleven existing assertions re-fixtured with an
  opening (none weakened), and a new layout fragment, "master accounts —
  Today on an empty book". **Re-run here:** the node suite at `22cfd3e`
  (9,524) and `c836de2` (9,549), `ma-fix-money` (155, then 180), and the
  fold, the 1440px rule and `maIsOpening` read in the code; the emulator
  and smoke suites are the merge agent's, on the final tip ("What is
  verified").
- **How they were checked.** Each fix was undone once and a named
  assertion failed — 27 reverts for the security fixes and 62 for the
  money and screens — **re-run by the integrator on a scratch copy of
  `1ae7e71`: all 89 caught, the security ones with exactly the failing
  counts their author reported.** The rules: see "What is verified". The
  real-SDK sign-out probe and the Chromium measurements behind F01/F02,
  F13/F14, F16, F20–F24 and the no-`:has()` fallback are the authors'
  (reported, not re-run). **No suite holds those behaviours** — the probes
  do not scroll, open a rail at 1024px or measure those controls — only
  the CSS or markup they rest on.
- **Still open, deliberately:**
  - **C1 and C2, partly** (decision 2): an edit can still store forged
    `flags`, and an edit row's `before` / `after` are not bound to the
    document. Owner-forgery only.
  - **C4 and V12, recorded only.** `byName` is free text, but the trail and
    its Excel print the name from `by` (decision 6). `isMasterAccounts()`
    trusts `token.email` without `email_verified` — adding the check would
    refuse Afnan and Ammar unless an admin marks both Auth accounts
    verified first (`@groovy.op` inboxes are not real), which is unknown
    from here; the whole rules file has the same shape.
  - **The period lock covers documents only**: `ma_accounts`,
    `ma_settings` (and so `goLive`) and `ma_parties` can still change after
    a close. No M1 screen closes a quarter (decision 7).
  - **Races reasoned about, not reproduced:** a write made in another tab
    between the queue read and the delete; a Sign out that ends in `stay`
    has already told this person's other tabs to go to the login (with
    Remember me, one shared sign-in, that signs this tab out too); a tab
    sent to the login that re-opens the database before the delete
    finishes; the Dashboard card's 30-second window (decision 11).
  - **iOS is unverified:** a frozen or restricted Safari tab hears the
    sign-out broadcast late, and its first tap then goes to the login.
    `:has()` and `overflow:clip` are unverified on real devices
    (decision 13).
  - **V4 depends on Raees** booking a handover in Store Accounts before an
    owner confirms it here.
  - **F27's cost, accepted with Afnan's call:** below 1441px an open rail
    covers the page header's Record and ⋯ buttons (at 1024px also Year and
    All); the rail's × closes it. F25, F26 and F27 themselves are built
    (the bullet above "How they were checked").

### What is verified, and how

- **Node suite** — re-run on a clean `git archive` of each commit: 6,612
  (`930c2df`, before M1) → 6,979 (M1.1) → 7,122 (M1.3) → 7,434 (M1.4) →
  7,778 (M1.5a) → 8,011 (M1.5b) → 8,201 (`704056b`) → **8,408
  (`20260a0`)**, all passing. Since then (the merges with `main`, the
  server round and the two verification-round fixes): 8,723 (`1dc7fa9`),
  8,788 (`feca515`), 8,794 (`efb75ce`), 8,797 (`be22046`), 8,832
  (`d159f83`), 8,980 (`7735410` — `ma-server` 78 → 142, `ma-attach` 74 →
  114, `ma-share` 107 → 151, each re-run here), 8,997 (`8e5fe0b`), 8,998
  (`f6125f8`); then 9,128 at `0a0df4b` and 9,126 at `8f1a1df` (each fix on
  its own — their authors' counts), **9,256 at `44166f3`** (both fixes:
  8,998 + 130 + 128), 9,429 at `1ae7e71` (the fifth merge with main, whose
  own count went 7,030 → 7,203 between the two merges: 9,256 + 173), 9,469
  at `5a36efe` (the sixth: main 7,203 → 7,243, + 40), 9,497 at `672cf4f`
  (the seventh: main 7,243 → 7,271, + 28), 9,524 at `22cfd3e` (F26 and
  F27, + 27), 9,549 at `c836de2` (F25, + 25), 9,586 at `69f5c72` (the
  eighth merge, + 37), 9,735 at `8573391` (the ninth merge and the
  QA-guard adaptation, + 149: the merge agent reports main + 129 and 20
  new guard and snapshot tests) and **9,753 at `a436e8b`** (the tenth
  merge, main's Pantone C tab, + 18; the eleventh is docs only, + 0).
  Every count from 9,524 on was re-run here, all passing; the merge agent
  reported the same 9,753 at `51cf6c3`.
- **Rules, in the real Firestore emulator** — against the merged
  `firestore.rules` at `51cf6c3` (the FINAL file: LF md5 `9d7ec162…`,
  1,526 lines; the merge agent ran the suites below on `8573391`'s tree —
  reported, read from its logs, not re-run here — and the file is
  byte-identical at the tenth and eleventh merges; the earlier runs of the
  first four, against `acc9a3a1…`, were at `1ae7e71` and again at
  `672cf4f`, with the same results):
  `tests/rules-emulator-ma.js` **241 / 241** (209 + V3's 32: 22 "V3:"
  attacks, 8 "V3 control:" writes the app makes, 2 builder checks), and
  main's own suites `rules-emulator.js` 103 / 103,
  `rules-emulator-board.js` **100 / 100** (39 before main's QA fences) and
  `rules-emulator-boards.js` 26 / 26, and main's QA suites
  `rules-emulator-qa.js` 604 / 604 (its part 1b holds that the QA account is
  REFUSED on every `ma_*` path), `rules-emulator-rtdb.js` 9 / 9,
  `qa-probe-emulator.js` 5 / 5 and `qa-snapshot-emulator.js` 31 / 31; the
  V6 write, from a scratch copy of the money fixer's check stamped with the
  time the app stamps, 5 / 5 (against the earlier file). The
  same Master Accounts file **against earlier rules**: `bef4dc4`'s
  (`8cf1c681…`, the merge before V3) fails exactly the 22 "V3:" attacks;
  `1d8b3c5`'s (the ones reported published) fails **84** — the 55 "M1.6a:"
  attacks, 21 of the 22 "V3:" attacks (the 22nd, an edit row naming only
  `flags`, those rules refuse anyway: their `maEditOk` lists no `flags`)
  and 8 writes the app makes that they refuse (an edit storing the flags it
  raised, three ways; an edit that clears a review; four re-lock cases).
  That is what makes the republish necessary rather than cosmetic.
- **Layout and the smoke suites** — re-run by the integrator on a clean
  `git archive` of `672cf4f` (and of `5a36efe`, `1ae7e71`, of `44166f3` —
  the two fixes before main came in — and earlier of `1f06da2`, `efb75ce`,
  `be22046` and `d159f83`, with the same results): `smoke-layout` 466 / 466
  at `672cf4f` (462 before main's new Pick-colour fragment). **At the final
  tip, `51cf6c3`, the merge agent ran them again (reported; read from its
  logs, not re-run here): `smoke-layout` 484 / 484**, of which 82 jobs are
  the fifteen `master accounts — …` fragments (counted in that log; every
  width they
  declare, both themes: contrast, overflow, clipped text and hit-testing;
  since `8e5fe0b` the attachment-mode fragment also renders the
  switched-off card); `smoke-app-phone` clean on all 53 of the owner's pages
  in both themes — the six `ma-*` nav pages among them — and on the pages
  it lists for six other roles; `smoke-phone` 30 / 30; `smoke-board` (187
  / 192 / 192 checks at `51cf6c3` (reported, above), with main's new ones; 172 / 177 / 177
  before), `smoke-browser` 8 / 8 and `smoke-startapp` (all four read
  conditions) pass. **`smoke-axe` scans the six `ma-*` pages since `1f06da2`** (over a
  small book built by `js/ma-core.js`; before, its list had none): no
  violation on any of them, and no rule/page pair beyond
  `tests/axe-baseline.json`. Its list does not open the Record picker, the
  forms, the document rail or the share panel; scanned once from a scratch
  copy of its driver, those showed one moderate `heading-order` finding —
  the document rail's `<h3 class="ma-rail-title">` follows the page's
  `<h1>` with no `<h2>` between — left as it is. None of these suites signs
  in to the real Firebase: every page is rendered against fake data.
  **Outside `tests/run.js` and CI:** `tests/e2e/board.e2e.js` — only its
  stub mode could run at the tip — 153 / 157 (the merge agent, reported). *(29 Sept 2026,
  later: its LIVE mode was run as the QA account against the served site — 6 of 7, see "QA debug
  access".)*
  The same four checks fail identically on `main`'s own checkout at
  `08b530a` (a calendar pill title is ellipsised at 1440px in that
  harness), so the merges did not cause them.
- **The print engine** — every variant that existed before M1.4 (`generic`,
  the `qc-report` fallback, `stock-transfer`, `consumable-log`,
  `daily-performance`, `payslip`, `gate-pass`, `po`, `mood-board`,
  `pattern-label`) makes the same jsPDF calls, in the same order, at
  `704056b` as at `930c2df`, with and without a landscape request
  (re-run with a recording fake jsPDF on the Helvetica path — the
  embedded-font path was not exercised); M1.6b changed `_renderMaLedger`
  only. The one new behaviour: `generic` asked for landscape now builds
  landscape; no caller outside Master Accounts passes `orientation` or
  `deliver` (checked by grep).
- **The five Master Accounts PDFs** were rendered through pdf.js in
  headless Chromium and looked at, page by page, for M1.4 (the test
  file's header says so; not re-done here).
- **Not verifiable from a session, and not done:** anything on a real
  screen or a phone; what the Console has published (see the rules
  record); the Cloudinary account's plan (authenticated delivery, the
  download API, its upload cap — ~~`cloudinary.com` is unreachable from the
  sandbox~~ *SUPERSEDED 29 Sept 2026: the public hosts answer; the plan is an account setting that
  needs its login*); the backup bucket, the service account's roles and PITR; what
  WhatsApp does with a link. The first real upload, share and 03:30 UTC
  run are the tests, and each writes or shows its own result.

### Set-up only a human can do

One of these is done and verified — the merge into `main`, with Afnan's
go-ahead (29 Sept 2026; `main` read from git as `914b67a`) — and one thing
is REPORTED done by Afnan, not checkable: the rules publish (the two rules
items below, left unticked — a report is not a check). ~~Nothing else is done
or checked as of that day.~~ *(30 Sept 2026: one more thing is REPORTED, not
re-run — PR #100, merged into `main` on 29 Sept 2026, records that `sw.js`,
`index.html`, `js/master-accounts.js` and `js/ma-core.js` served by
`groovyoperations.netlify.app` at 16:39 UTC that day were byte-identical to
`origin/main`'s, read by another session; this session's `curl` to that host
failed on 30 Sept, "CONNECT tunnel failed, response 403". The Netlify deploy LIST
is still unseen, and nothing else here is done or checked.)* ~~The sandbox cannot reach Google Cloud, Netlify's
settings, Cloudinary or the Firebase Console, so each is Afnan's~~ *(29 Sept 2026,
corrected: the public hosts answer from a session; the consoles and dashboards themselves —
Google Cloud, Netlify, Cloudinary's account, the Firebase Console — were not opened, so each
stays Afnan's)* (the full steps are handed to him in chat, not kept here).

- [ ] **Which rules are live** — **reported done by Afnan, not checkable.**
  He wrote "rules updated" at about 16:18 UTC on 29 Sept 2026 and did not
  name the file (hypothesis, unverified: the FINAL `9d7ec162…`). Two
  publishes had been reported earlier that day — Afnan's merged file
  `acc9a3a1…` and, in `main`'s record, Ammar's `7d858a05…` (no `ma_*`
  block) — and `main`'s record adds that the file live before Ammar's paste
  matched no committed version. *Only the Console knows (Firebase Console →
  Firestore → Rules history). A Master Accounts page that says "could not
  read … republish" means the Master Accounts block is not live.* The 29 Sept live probe as the
  QA account (all 15 `ma_*` lists 403) is consistent with either file and does not settle it.
- [ ] **The backup bucket** (`gs://…`, same location as Firestore, public
  access prevention on, delete after 90 days) — *unverified advice, from
  the plan.*
- [ ] **The service account's roles**: Cloud Datastore Import Export Admin
  on the project, Storage Object Admin on the bucket — *the first backup
  run is the test; a failure writes Google's own words into its row.*
- [ ] **Point-in-time recovery**, 7 days — *nothing in the app can see it.*
- [ ] **Netlify env vars, then a redeploy:** `MA_BACKUP_BUCKET`,
  `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`. **Until the two
  Cloudinary keys are set, attachments and share links are OFF** (M1.6c) —
  Close & audit → Settings says "Attachments are off — not set up."
  `MA_ALLOW_PUBLIC_ATTACH=1` only for deliberate public files: they then go
  up public and stay public after the keys are set. *Unverifiable from
  here: whether the account accepts `overwrite=0` on authenticated uploads,
  what it does with a replayed upload — the first real upload is the
  test.*
- [ ] **The Cloudinary plan**: its upload cap (the app allows 25 MB), and
  whether it allows authenticated uploads and the download API —
  *unverifiable from here.*
- [ ] **Publish the FINAL `firestore.rules`** — **reported done by Afnan
  (about 16:18 UTC, 29 Sept 2026), not checkable** — the file on `main` now:
  LF md5 `9d7ec162b9812b5358d2ce07a400824a`, 1,526 lines (`main`'s file with
  the QA-read rules and the uid pin, plus the Master Accounts block with
  M1.6a and V3); that it is what he pasted is a hypothesis, unverified.
  **From the repo file, not a local copy** (`main`'s record: the file live
  before Ammar's paste came from a local file on Afnan's PC and matched no
  committed version). Neither of the two earlier reported pastes was this
  file: Afnan's `acc9a3a1…` (1,502 lines) lacks the QA-read rules, and
  Ammar's `7d858a05…` (1,142 lines) lacks the Master Accounts block — if
  Ammar's were still the live one, Master Accounts is denied for everyone.
  `main`'s record names the Firebase CLI as a publish route (`firebase
  deploy --only firestore:rules`, from Afnan's machine); it deploys the
  checkout it runs in, so from `main` at or after the merge it carries
  Master Accounts, and from `main` before it, it would take the block out.
  `main`'s own entry (in "Firestore rules — published", just below the
  FINAL-file entry) records the backup and the live probe.
- [x] **Merge into `main`** — **done on 29 Sept 2026, with Afnan's
  go-ahead** (verified: `git ls-remote origin refs/heads/main` read
  `914b67a…` at 16:24 UTC): `main` was fast-forwarded to `a436e8b` and then
  to `914b67a` (the branch's tip then), after the eleventh merge of `main`
  into the branch (`a436e8b`). GitHub Actions `tests` on `main` completed
  with success for both (read at about 16:25 UTC). ~~**Whether Netlify built
  it is unconfirmed** until Afnan reads the Netlify deploy list — a skipped
  deploy looks exactly like a stale cache.~~ *(30 Sept 2026: PR #100 REPORTS that
  the served `sw.js`, `index.html`, `js/master-accounts.js` and `js/ma-core.js`
  were byte-identical to `origin/main`'s at 16:39 UTC on 29 Sept, so a build
  containing Master Accounts was live — reported here, read by another session,
  not re-run: this session's `curl` failed. The deploy LIST is still unseen, and
  a skipped deploy looks exactly like a stale cache.)*
- [ ] **Read the Netlify deploy list for that merge** — was it built, or
  skipped (the 21 Sept credit-usage skip looked exactly like a stale
  cache)? ~~*Only Afnan can see it: `*.netlify.app` is blocked here and the
  repo carries no Netlify commit statuses.*~~ *(29 Sept 2026, corrected: the site answers from
  a session and its `sw.js`, `index.html`, `js/master-accounts.js` and `js/ma-core.js` were
  byte-identical to `origin/main`'s, so a build containing Master Accounts IS live — see the
  "On `main` since" bullet. The deploy LIST would still say whether the docs commits after
  `51cf6c3` were skipped, which commit built the served bytes, and whether the `ma-*` functions
  deployed; the repo carries no Netlify commit statuses, and that view is Afnan's.)* Left
  unticked: the list itself has not been seen.
- [ ] **A first look on a real screen** — nobody has.

### Cross-track

`js/embellishments.js` (one `typeof`-guarded dashboard widget call),
`js/print-engine.js` (additive — landscape, blob delivery, five variants,
`_prMaUrduOk`, and `balanceHidden` on the ledger since M1.6b),
`js/shared.js` (the nav section, the More sheet, one `ma-*` `renderPage`
line, the dashboard `setTimeout`, the phone `groups` map, `BUG_PAGE_NAMES`,
the sub-nav expand in `showPage`), `js/auth.js` (M1.6b: `doLogout` and
`lockUsePassword` call `window.maBooksOffDevice()` behind `typeof`; since
`0a0df4b`: `_authLeave` — one way out per tab — `_lockLeaving`, a
`lockUsePassword` that always signs out, a `doLogout` that reloads cold
when the lock came up meanwhile, and `_lockDone(verified)`),
`css/main.css` (one `.ma-` block, after The Board's rules — since the 29
Sept merge main's Mood Boards swatch block follows it; since `44166f3` it
carries the three `:has(>.ma-shell)` selectors of decision 13), `index.html` (two
script tags after `theboard.js`, `?v` strings, and M1.6b's three Firebase
bridges: `terminate`, `clearIndexedDbPersistence`, `waitForPendingWrites`),
`sw.js` (`CACHE_VERSION`, two precache entries, the private-Cloudinary
exclusion), `netlify.toml` (the backup schedule), `firestore.rules` (the
Master Accounts block), two shared probes (`smoke-app-phone.js`,
`smoke-layout.js`), and, since the ninth merge, `main`'s QA guard and
snapshot files, edited here to name the `ma_*` exemption (`8573391`):
`tests/qa-read-guard.test.js`, `tests/rules-emulator-qa.js`,
`tests/qa-snapshot.test.js`, `tests/qa-snapshot-emulator.js`,
`tools/qa-snapshot-lib.js` and `tools/qa-snapshot.js`. The exact list, by
function name, is a note drafted
for Ammar's session, outside the repo, to reach him through Afnan; whether
it has is unverified.

**Merging with `main` is a real merge, and it has been done eleven
times — then the branch went into `main`.** The branch had not taken `main` since `2298f39`. `1dc7fa9`
merged `origin/main` at `1f6327d` (v246): conflicts in `index.html`
(`?v` strings) and `sw.js` (`CACHE_VERSION`), and `firestore.rules`,
`js/shared.js`, `css/main.css`, `CLAUDE.md`, `netlify.toml` and
`tests/smoke-layout.js` merged cleanly and were checked line by line to
carry both sides. **Then the dangerous shape happened for real, three
times:**
`main` moved to `4eea411`, which took **v247** — the number `1dc7fa9`
had just taken — for different bytes, and `4c8bfee` (v248). Nothing had
been pushed yet, so `feca515` merged again and went to v249, past both;
its conflicts were `index.html`, `sw.js` and, this time, `css/main.css`
(both sides appended a block at the end of the file — both kept, `.ma-`
first). Then `main`'s `3333584` took **v249** — `feca515`'s number — for
different bytes. The branch had moved on to v250 (`efb75ce`), so this
time the two lines differed and git raised the conflict; `be22046` went
to v251. And while the docs were being written, `main`'s `dc0e609` took
**v250** — `efb75ce`'s number — and `d159f83` went to v252 (`main` took
four commits between 21:43 and 07:26 UTC, the last two 27 minutes
apart). **The fifth time, 29 Sept, while the verification round's fixes
were being combined:** `main` merged PR #91 (`e1f84bf` — the QA identity,
Creative Hub renamed Milanote, no browser dialogs in Mood Boards) at
**v251**, `be22046`'s number, for different bytes; the branch was at v253,
so git raised the conflict, and `1ae7e71` went to v254. Its only
conflicts were `sw.js` and the `?v=` strings; `CLAUDE.md`,
`css/main.css`, `firestore.rules`, `js/auth.js` and `js/shared.js` merged
cleanly, and each equals an independent `git merge-file` of the three
versions and passes a line-multiset check. **And the fetch just before
pushing found `main` had moved again** — `bac4848` (Mood Boards' Pick
colour, v252) — so `5a36efe` merged it too and took v255: `sw.js` and
the `css/main.css` tag conflicted, `CLAUDE.md`, `css/main.css` and
`tests/smoke-layout.js` merged cleanly (checked the same way), and
`firestore.rules` did not change. **Then it moved once more**, `d1af808`
(Mood Boards: a picture for a link that has none, v253), and `672cf4f`
took it the same way, at v256. After that the push went out without
chasing `main` further: keeping the branch current is needed only before
it is merged INTO `main`, and the branch is not deployed on its own.
**The eighth, `69f5c72`** (`5996999`: the Color Library's TCX codes tab,
v254), took v257: only `sw.js` and the `?v=` strings conflicted, and
`CLAUDE.md`, `css/main.css`, `js/embellishments.js` and
`tests/smoke-layout.js` merged cleanly (checked the same way). **The ninth,
`ef7eabb`** (`08b530a`, v255: main's QA-account work — `isQaRead()` on
every read rule, a uid pin in `isQa()`, `js/env.js`, `QA_ACCESS.md`,
`tools/qa-*.js`, seven new QA test files) took v258. Conflicts: `sw.js`
(v257 against v255) and `index.html` — the `/js/env.js` script tag beside
the branch's newer `?v=` tags, and the module import line, hand-combined
into the union of both sides' names (23: main's emulator switch plus the
branch's `terminate`, `clearIndexedDbPersistence` and
`waitForPendingWrites`); `CLAUDE.md` and `firestore.rules` merged cleanly,
each equal to an independent `git merge-file` (the rules now 1,526 lines).
**On its own it failed three of `main`'s new QA-guard checks** (its own
commit message says so) — the 15 `ma_*` read rules are owner-only on
purpose, so they do not start with `isQaRead()`; `8573391` adapts the guard,
and the two were pushed together. **The tenth, `51cf6c3`** (`1b56a46`, v256:
the Color Library's Pantone C tab and Milanote opening on Mood Boards) took
v259: `sw.js` and the `?v=` strings conflicted; `firestore.rules` and
`css/main.css` were not changed by main. **The eleventh, `a436e8b`**
(`11bd681`, docs only, v256) changed `CLAUDE.md` alone (+19 lines,
byte-identical to an independent `git merge-file`, re-checked here) and took
no version. **After it `main` was fast-forwarded to the branch tip on 29
Sept 2026, with Afnan's go-ahead.** Every future merge: fetch, compare
`CACHE_VERSION` on both sides, not just the conflict list, bump past both,
and fetch again just before pushing.

### The planning record (27–28 Sept 2026), condensed

**Four versions in two days; v4 is what M1 was built from.** v1 was a
reporting layer over other modules' entries (*"you thought like baby
accounts"*). v2 made the master ledger the system of record: one chart of
accounts, ONE party master (vendor, customer, courier, gateway, employee,
owner, bank) with terms and a rate card kept with history, documents with
a lifecycle, a validation engine that REFUSES what cannot be true and FLAGS
the rest, per-party ledgers, costing per production PO. **v3 put the cash
under it, as Afnan stated it** (the plan's §0a — an owner's account, not
code-verified): 90% of the money arrives as PostEx CPRs on Tuesday and
Friday and is collected BY HAND, so money is modelled by HOLDER and the
couriers are built before purchasing (a CPR is derived nightly from
`postex_orders`, only the collection is typed); TCS credits its own account
at 90 days, Blue-Ex is a legacy receivable, Bykea lands with Raees; Payfast
pays out on weekdays, daily, some days skipped, into the owners' savings —
a SECOND BOOK — and the ~₨15 lac Groovy borrowed from it is ONE document
posting on both books; Asghar is a vendor like any other (Afnan, overruling
the plan's first "affiliate" idea); every document carries a tax block
("no tax" is a choice, never an absence); the books close by the quarter on
a fiscal year from 1 July; and "the money speaks" (fine / watch / concern
on every line of spend, a spend map, a cash calendar). **v4 (28 Sept)**
answered *"a whole world of my money … you're 5% there"*: the money map of
what the code holds today (§25), the cost register (§26), labels on every
posting (§27), the coverage register (§28), the former open questions
turned into rules with defaults (§23), security, backup, print and share as
foundations (§29–§31), and ten pages mapped desktop-first (§16).

**The specimen and the two design reports.** The UI specimen is
`scratchpad/master-accounts-specimen.html`, published at
https://claude.ai/artifact/9bmhjEuaZMisWLb2TiQNyZ (private to its owner
until shared), rebuilt to §16 on 28 Sept. The visual rules came from two
subagent reports committed as model output —
`scratchpad/master-accounts-visual-audit.md` (the v3 specimen MEASURED in
headless Chromium: the overview 2,532px tall, 82% of its text at 12px or
under, 66 bordered boxes, the first chart at y=1,183) and
`scratchpad/master-accounts-design-systems.md` (Polaris, Carbon and Primer
read over `raw.githubusercontent.com`); where they disagreed, the audit's
number stood. The rebuilt specimen measured Today's main column at 2,299px,
6 bordered boxes, 0 uppercase labels, 0 text under 11px, the first chart at
y=422, nothing under 2.2:1 in either theme. The module inside the app was
built to the same rules — the `.ma-` block's header in `css/main.css`
lists them (the 4·8·12·16·24·32 spacing steps, a 22/600 title, 14px body,
tabular figures, no uppercase, nothing under 12px, no shadows, tokens
only).

**Verified while planning, still true of M1** (file:line in the plan's
§1): nothing in HRM records HOW a salary was paid; a Shopify order is
written once, never updated, and carries NO gateway field, so COD and
Payfast orders cannot be told apart; PostEx is the only remittance data in
the app and nothing records that a CPR's cash was collected;
`printing_billing` is a payable with no payee field; no cost of goods
exists anywhere (no fabric rate, no CMT rate); and Reset Store Accounts
deletes the very ledger the drawer mirror reads (retired at M8).

**The class collision, carried into the build.** The specimen's calendar
cell wore `today`, a class the same stylesheet already used for a
`position:absolute` marker, and it painted as a full-height stripe down the
page; it became `cal-today`. **Every rule added to `css/main.css` for this
module is `.ma-`-scoped for that reason** — the `tb` lesson from The Board,
in CSS.

## Master Accounts — M2 built (30 Sept 2026) · couriers and collections · on `main` at `6410744`, rules reported published (30 Sept), not yet seen

Afnan, 29 Sept 2026 (as relayed to the session that built it): after the
foundation, the money that actually arrives — PostEx's receipts (CPRs)
collected by hand, and TCS, Blue-Ex and Bykea. That is §21's **M2 "Couriers &
collections"**; **`MASTER_ACCOUNTS_PLAN.md` §21b** says where the build differs
from the plan. **Progress: 2 of the 11 build milestones (M1–M11), about 18%.**
Where the M1 section above says 15 `ma_*` collections, eight `ma-*` page ids,
nine live Record kinds or a picker folding "Coming later · 8", M2 made them
**19, nine, eleven and 7** (verified: `grep -c 'match /ma_' firestore.rules`,
`MA_PAGES`, `_MA_TILES`).

**Where it stands — verified from git, 30 Sept.** Nineteen commits since
`fa44f86` (the five PR #100 docs commits in that range are not M2's), every one
an ancestor of `origin/main` (`git merge-base --is-ancestor`); `git ls-remote
origin refs/heads/main` read `64107447b8c46e2a77e48c0d9d5d031de3241102` on 30
Sept, the branch tip. In order: the PostEx enrichment `1fda9dd` (`0adad4e` merges
PR #100 into it), fixed by `e2827dd`; the derivation `9c29bd7`; the core `90a98a9`
(`c1506d2`); the nightly rollup `138aa9c`; the rules `0a5b6d6` (`7dbc513`); the
receipt PDF `7f6f0af`; the screens `7e41206`. Then the review round, three
fixers built side by side from `7e41206`: **B** `565eecc` (rollup, PostEx); **A**
`53ba832` (page, core, rules — `33d87a1` merges B, `74abf80` is its emulator
proof); **C** `a1cbb32` (display — `ad9f39e` merges B, `0c91285` re-numbers the
cache, `6410744` merges A's proof). The trailers name Opus 5.5 on the build and
on A, Sonnet 5.5 on B and C (read from the 13 non-merge commits).

- **On `main`; the deploy list was not read.** **`CACHE_VERSION` is `v269`:** A
  and C both started at v265, B took v266, C then v267 and A's proof v268 (`sw.js`
  read at each commit), and the last merge — conflicts in `index.html`,
  `js/master-accounts.js` and `sw.js`, by its own message — went past all of them.
- **The rules: sent 30 Sept, REPORTED published 30 Sept — not checkable.**
  `firestore.rules` at `6410744`: LF md5 `85ac93b115c0c75ba0213d7371cc6958`, 1,748
  lines, and the same bytes at `ca325c1` (verified). Sent to Afnan on 30 Sept
  from `main` at `ca325c1` (as relayed); he wrote "done rules updated" at about
  12:23 UTC that day (as relayed) — a report: his message did not name the file,
  and nobody in a session can read the Console. **Hypothesis, unverified: the
  file he published is this one.** An earlier M2 file — md5
  `d56929aa04f40928de3e0ea14a449442`, 1,675 lines, the file at `0a5b6d6`
  (verified) — was sent on 29 Sept, never reported published, and is superseded
  (it has no `ma_claims` block and no dispute-history rule). ~~**Until the M2
  file is published**, no file reported published holds a rule for `ma_cpr`,
  `ma_collection`, `ma_claims` or `ma_runs`, so those reads are default-denied,
  owners included: dependent figures say "incomplete — <collection> could not
  be read" and the rest of Master Accounts carries on, and **collection, claim,
  dispute and courier-statement writes are refused**.~~ *(SUPERSEDED 30 Sept
  2026, ~12:23 UTC, by the report above — hypothesis, unverified: if he
  published the M2 file, those reads and writes are no longer refused and
  "incomplete — <collection> could not be read" should clear; if it was another
  file, the Console may still hold the FINAL M1 file, which has no rule for the
  four collections, and all of that stands.)* See "Firestore rules —
  published".
- **Served? Not known.** This session's `curl` to `groovyoperations.netlify.app`
  failed ("CONNECT tunnel failed, response 403"). PR #100's 29 Sept read of the
  served bytes was of M1's build (`v259`), is *reported* here and not re-run, and
  says nothing of `v269`.
- **Nobody has seen M2 on a screen or run the rollup for real.** The pages are
  owner-only and the QA account is refused on `ma_*` by design ("The gate"), so
  no session can open them on live data. Every visual claim below is headless
  Chromium.

### What is where

- **`js/ma-core.js`** (3,631 lines; 2,326 before), pure: `MA_COURIERS` (four
  couriers, their cycles and accounts), `maCprDerive` (parcels → receipts, days,
  transit, opening, data issues; nothing posts), `maCprNet` (THE net of one
  receipt), `maCourierDocs` / `Merge` / `Gone` / `Plan` (what the rollup writes),
  typed statements and collections (document types `cpr`, `CS-27-0001`, and
  `collection`, `CL-27-0001`), claims, disputes, `maCourierInflows`,
  `maCourierConcerns`, `maPdfCollectionData`.
- **`js/master-accounts.js`** (4,179; 3,134 before): **Money in ▸ Couriers, page
  `ma-in`** (one section per courier: a summary, PostEx's transit and the
  rollup's "as of", what is not yet collected with a tick each, **Record
  collection**, recent collections, an owner-only **Run now**), the rail for a
  receipt, statement or collection, both forms, and three NON-core reads (a
  refused one never reaches the error card). The Record picker has 11 live kinds.
- **New:** `netlify/functions/ma-rollup-background.js` (382 lines) and
  `ma-rollup-now-background.js` (32). **Changed:** `netlify/lib/postex-core.js`
  (+234 −35), `js/print-engine.js` (+121 −5: the **`ma-collection`** PDF, A5),
  `js/fulfillment.js` (+5 −1), `js/shared.js` (+2 −1: `ma-in` in the phone groups
  map and `BUG_PAGE_NAMES`), `css/main.css` (+63, all `.ma-`), `netlify.toml`
  (+6), `ma-backup.js` (exports the four new collections), `ma-server.js`
  (`rollup` is a server audit action), `index.html` (`?v=` strings), `sw.js`
  (`CACHE_VERSION` only; no `PRECACHE_URLS` change). No index change; no new env
  var (`FIREBASE_SERVICE_ACCOUNT`, as the other functions).
- **Collections** (owner-only read, none deletable; each read rule is
  `isMasterAccounts()` alone, so QA is refused): **`ma_cpr`** (PostEx's derived
  days, opening and receipts — written only by the rollup — and TCS / Bykea
  statements typed by an owner), **`ma_collection`**, **`ma_claims`** (one live
  collection per receipt), **`ma_runs`** (`ma_runs/rollup`, the last run;
  server-write only). The rollup also writes one `ma_audit` row a run
  (`by:'ma-rollup'`). The TCS account, 1060, is switched on (it was
  `active:false, arrives:'M2'`). The file now has 110 `allow read` lines: 91 with
  `isQaRead()` and 19 without, all `ma_*` (verified: `grep`).

### The decisions that hold it up — with the reasons

**Afnan, 29 Sept 2026 (as relayed; not in the repo):**

1. **A PostEx sale is income the day PostEx marks the parcel delivered** — not at
   the CPR, not at the cash (also in `maCprDerive`'s header). A delivery day is
   one derived document (`postex-day-<day>`, `PX-YYMMDD`): COD Dr 1120 / Cr 4010,
   PostEx's fee and tax as costs. A receipt only moves its net 1120 → 1121; a
   collection moves the cash in (Dr the holder / Cr 1121 — the courier's own
   receivable for the other three — the difference to 9030).
2. **The books start on 1 July 2026**: the opening balance is dated then and
   July–September is back-entered (plan §3 #15 says the same; `historyFrom` and
   `couriers.from` are `2026-07-01`). PostEx's part of the opening is DERIVED
   (`PX-OPEN`, what it owed at the start), never typed (B1).
3. **A collection with no receipt photo is saved and flagged while attachments
   are off, refused once they are on** ("Decision 3", `_maAttachRule`); "off" is
   M1.6c's not-configured state or an answer that could not be had.
4. Process: each piece goes to `main` as it passes its tests; each agent's model
   is chosen by the task.

**The main session's calls (tabled to be overruled, §21b):**

5. A courier statement follows decision 3 too.
6. **The calendar places only the expected UPFRONT share** of PostEx's
   delivered-not-on-a-CPR money, on the next CPR day + `collectLagDays`, marked
   an estimate (`maCourierInflows`); an uncollected statement on its expected
   day, TCS's at its last line + `tcsCreditDays`, never spendable.
7. **Blue-Ex's opening is a line on the ONE opening journal** (1123); it has no
   statements, and a collection is against that balance.
8. **No stat tiles on Money in** (plan §16.4). Returns' reversal fee and tax post
   to **5070**, a delivery's fee and tax to 5060. **Fees are posted at delivery,
   not per CPR** — one definition of a parcel's cost, so with every receipt in
   the days' COD less charges equals the receipts' nets and 1120 clears (held on
   fixtures, not against a PostEx receipt). **Courier GST is a cost** unless
   `settings.couriers.<courier>.taxClaimable` (false for all four; true posts to
   1160).
9. **The rollup is a scheduled background function** (`ma-rollup-background`,
   `45 3 * * *` UTC = 08:45 PKT, after the 03:00 UTC PostEx payments run) **plus
   an on-demand wrapper** (`ma-rollup-now-background`: the owner's ID token,
   `verifyOwner`, 202 at once; the page polls `ma_runs/rollup`). Netlify answers a
   scheduled function's URL with 403 — hence the wrapper. It writes `ma_cpr`
   documents, the run and an audit row, and nothing else: no balance is stored
   and nothing is learned (§19 had it recompute the trial balance and write
   learned inflows).
10. **M5 must not post PostEx COD a second time.** The days already book each
    delivered parcel's COD on 4010; plan §3 #20 has M5 invoice each Shopify order
    "with the gateway deciding the receivable (COD → the courier)", which built
    as written books it twice. Written down, not built.
11. **S6 (the quarter lock reads only a document's own date) is deferred to
    M11.** An M2 document posts on other days — a statement's lines on their
    delivery days, a collection's opening pair on the books' first day. No screen
    closes a quarter yet; the lock must cover every quarter a document posts into
    before one does (KNOWN GAP comments in `maQuarterLocked` and the rules'
    `maLocked`).
12. **Courier terms live in `settings.couriers`, not on party records — unlike
    the plan** (§4.2: `cycle`, `collectBy`, `collectLagDays`, `creditDays`,
    `tolerancePct`, `feeCard`, `openingStatement`). `MA_COURIERS` is code; `cprDays`,
    `tcsCreditDays`, `courierTolerancePct` are M1's settings; the new block holds
    `from`, `runWatchHours` (36) and per courier `collectLagDays`,
    `uncollectedDays`, `taxClaimable`, `beforeWindowDays` (PostEx 1 / 3 / false /
    31; TCS 0 / 7; Blue-Ex 0 / 0; Bykea 2 / 7). **No screen edits it** (the pages
    only read it; the Settings save keeps keys it does not know); the party form
    has no courier fields; there is no fee card.

**From the design.** A receipt is derived per receipt NUMBER (a parcel on two is
two parts, never doubled); `maCprNet` is THE net, each figure a whole rupee
rounded ONCE per parcel (S1: at most half a rupee a parcel off PostEx's
paisa-exact total); a return is charged `reversalFee + reversalTax`; the upfront
and reserve parts are PostEx's own `upfrontPayment` / `reservePayment` (else the
share less the other) — **unverified against a real CPR PDF**. A collection is
cash counted against up to 40 receipts or statements with a SNAPSHOT of what it
covered, so a later change is seen, never absorbed; a difference posts to 9030
and needs a reason past 1%; a receipt dated up to `beforeWindowDays` (31 for
PostEx) before the books stays collectable against the opening. Who confirms is
M1's `MA_HANDS` map: a recorder who IS the holder's person has confirmed by
recording — except into the drawer, which waits for Raees (an owner confirms on
paper); MCB and the TCS account post at once. Statements are typed for TCS and
Bykea only; a derived document is the rollup's — an owner may only review or
dispute it; nothing is deleted.

### The PostEx enrichment (`netlify/lib/postex-core.js`, `js/fulfillment.js`)

M2 needs each parcel's reserve receipt (`cprNumber_2`, `cpr2Date`), `settle` and
`settlementDate`. `enrichPayments` skipped a parcel for good once it held EITHER
receipt number and wrote `x || null` with merge, blanking stored values (`1fda9dd`'s
message, read against the code). It runs daily at 03:00 UTC
(`postex-payments-background`; the on-demand `?limit=` takes up to 9,000). Now:

- **A parcel is asked until FINISHED:** settled; both numbers in (a RETURN only
  when settled); or given up. One query as before (eleven fields projected, no
  index); the `payments_run` summary keeps its keys and adds ten counters
  (`awaitingCpr`, `reservedForRecheck`, `conflicts`, `gaveUp`, …).
- **`cprRecheckedAt`** is stamped by every ANSWERED re-check, never by the check
  that finds a receipt (a failed request moves nothing), so every parcel enriched
  earlier gets one more ask. **The give-up window is 120 days** from the first
  receipt (`cpr1Date`, `upfrontPaymentDate`, `cpr2Date`, `transactionDate`),
  closing only on a parcel re-checked since — **120 is an assumption; how long a
  reserve receipt takes is not known.**
- **Throttles and a floor:** a parcel holding a receipt is re-asked at most every
  3 days less an hour, one with none at most once a day, and when re-checks are
  due **25% of the per-run limit is kept for them** (`ceil(limit × 0.25)`, capped
  at how many are due; what they do not use goes back to the parcels with no
  receipt). The scheduled default limit is 500.
- **Only values PostEx gave are written**, `settle` only ever as true. **Receipt
  numbers are first-wins:** a DIFFERENT non-blank number is not written;
  `cprConflict {field, stored, received, at}` records it and the run counts it.
  Since `565eecc` (S8) the receipt's DATE goes with its number only — before, a
  conflict wrote the new receipt's date under the old number.
- **The CPR tab shows a receipt's OWN date** (upfront date for the upfront
  number, reserve date for the reserve number; else settlement, else the other's
  — was `settlementDate || cpr1Date || cpr2Date`). **Only the date changed:** the
  tab still nets a parcel whole to one receipt by its forward fee and tax, where
  `maCprNet` splits it and charges a return `reversalFee + reversalTax` — the two
  screens can show different nets for one number (read from both).

### The review round (29–30 Sept)

Two reviews ran against `7e41206`: money / security (B1, S1–S8, notes 1–3) and
screens (#1–#6). **Their reports are session scratch, not in the repo**; the
findings are those the commits, comments and `tests/master-accounts-m2-review.test.js`
name. Each fix was undone once and a named assertion failed — B 31 undos, A 22
(page, core) and 8 (rules), C 32 — **reported, not re-run**.

- **S3 (B) — the rollup overwrote owners' work.** It planned from one read, then
  overwrote whole documents: a receipt collected mid-run was voided anyway (1121
  short), a dispute or review opened mid-run was erased. Now each update and void
  is its own transaction over the document as it is then; owners' fields come
  from that read; **a receipt a live collection or claim covers is never voided**
  (`skipped`, run issue `rollup.collected`); creates are batch `create()` (a
  clash falls back to the merge); a quarter closed mid-run is not written into;
  **a failed run says what it wrote** (`written`, `inDoubt`). **S8** is above,
  with issue `cpr.number_conflict`.
- **B1 (A)** — an opening balance with a line on 1120 / 1121 counted PostEx twice
  (the rollup opens it as `PX-OPEN`): a new one is refused (`opening.derived`), a
  stored one is a Needs attention concern naming the journal. **S2 — one live
  collection per receipt, held at the rules:** `ma_claims/{receipt}` = `{doc,
  collection, at, by, releasedAt?}` written inside the collection's transaction
  with a fresh read of each covered receipt; a void releases in the same write.
  Before, the check read outside the transaction, so two tabs could record one
  receipt twice. The rules (`maClaimOk`, `maClClaimedOk`) hold the FIRST covered
  statement's claim; the rest are the page's (they cannot loop — their own
  comment). **The stale net:** the transaction also refuses a receipt whose net,
  status or books side moved since the form opened.
- **S4 (A)** — "changed after collection" also compares the books side, and the
  merge leaves a collected receipt where it is (skipped, with a message to Needs
  attention) rather than move it across the books' start. **S5** — a
  NEGATIVE-net receipt (PostEx taking a return's charge back) is listed and
  tickable; it sat in 1121 for ever. **S7** — one dispute open at a time, the
  opener kept, `disputes[]` append-only (`maDisputePatch`, `maDisputeOk`).
  **Notes 1–3** — a difference inside the tolerance is no line; a new rollup flag
  clears a review; Money in states receipts from before the books apart. **The
  double press** — two presses each awaited the attachment state before the busy
  flag and both wrote; one save a press now, and nothing is offered to collect
  while `ma_collection` is unreadable. `ma_claims` joined the backup, Download
  the books and the QA guards.
- **C — display.** #1 Today clipped its own warning ("incomplete — ma_cpr and
  ma_collection could not be read", 126px past a 390px screen): short words stay
  on a line, the sentence wraps, the layout probe learned a check
  (`data-ma-past-edge`). #3 Run now stays on its page, says an unreadable
  `ma_runs` after three failed polls, reads the run to beat fresh. #4 An
  unreadable `ma_collection` shortens EVERY cash figure and says so; an
  unreadable `ma_cpr` (accruals) marks neither the cash hero nor Blue-Ex. **The
  TCS account (1060) is a wallet** — not in cash in hand, the month's flows or
  Can pay; its own "Held at TCS — not counted" line. Also captions on statement
  fields, a tick that is an 18px box in a 44px cell, a half-read parcel list
  that says so.
- **Not fixed: S6** (decision 11).

### What is verified, and how

- **Node suite — re-run here at `6410744`: 11,007 assertions, all pass.** A clean
  `git archive` of `fa44f86` gave 9,714, with one suite (`qa-access`) failing only
  for want of a `.git`; alone in a throwaway repo it is 39 — **9,753 before M2,
  11,007 after: 1,254 more.** The six new suites, run singly: `ma-couriers` 200,
  `master-accounts-couriers` 189, `master-accounts-couriers-screens` 267,
  `ma-rollup` 239, `postex-core` 142, `master-accounts-m2-review` 120 (1,157).
- **Layout — re-run here:** `SMOKE_LAYOUT_ONLY="master accounts" node
  tests/smoke-layout.js`: 23 fragments (8 new), **118 checks passed**.
  `smoke-app-phone`: the owner's **54 of 54 screens clean in both themes**
  (`ma-in` among them), every other role clean. `smoke-axe` against its baseline:
  exit 0, 22 pairs (the baseline's), none on an `ma-*` page.
- **Rules, in the real emulator — re-run here** (firebase-tools 13, Java, a
  scratch directory; not `*.test.js`, CI runs none): `tests/rules-emulator-ma.js`
  **364 passed, 0 failed** on `85ac93b1…`. The suite reads `firestore.rules` from
  its own tree, so the older-rules runs used a copy of `6410744`'s tree with the
  older file swapped in (a first attempt that only pointed the emulator at it
  proved nothing and was discarded): the same 364 checks **fail 40 on the M1 final
  file (`9d7ec162…`)** — every courier read and every statement, collection, claim
  and dispute write — and **27 on the 29 Sept file (`d56929aa…`)**, all the claims
  (S2) and dispute history (S7). `tests/rules-emulator-qa.js` **632 passed**
  (QA REFUSED on all 19 `ma_*`). `tests/rollup-emulator.js` — the rollup's real
  write path, `firebase-admin` 13.10.0 against the emulator, rules off — **26
  passed**.
- **Reported, not re-run:** fixer C's `smoke-browser` 8/8 and its Chromium
  rendering at 390 and 1280px in both themes; the undo counts above. CI was not
  read for this record.
- **Not verified, not done:** the Console's rules; the Netlify deploy list and
  whether the functions are deployed and scheduled; anything on a real screen;
  the Cloudinary keys (until set, collections are saved "No receipt attached");
  **what a real CPR PDF nets** (§24 asked for one before M2; no CPR PDF or
  courier statement is in the repo — `git ls-files`); **whether PostEx later sends
  the reserve receipt** (`cpr2`); **how long the rollup takes on real data** (a
  15-minute budget; parcels read whole); **production Firestore's ordering of two
  transactions** (the SDK documents its lock as "on all returned documents": the
  receipt and its claim carry the guarantee against a collection recorded during
  a void, not the collections query); a return's final day (taken as
  `orderDeliveryDate`) and the 120-day window are assumptions.
- **Still open:** S6; M5's COD; the two nets; no editor for `settings.couriers`;
  Blue-Ex is not aged from its opening date as §8 planned (no Blue-Ex line in
  `maCourierConcerns` — read from the code); the audit trail shows a rollup row
  as `ma-rollup` where it shows the backup as "Nightly backup" (`_maWho` knows
  only `ma-backup` — read, not run); `QA_ACCESS.md` (`main`'s file, not edited
  here) still counts 15 `ma_*` collections and "91 of the 106" `allow read` lines,
  now 19 and 110.

### Set-up only a human can do

- [ ] **Publish `firestore.rules` `85ac93b1…`** (1,748 lines) **from the repo
  file, not a local copy** — sent 30 Sept (as relayed); **reported done by
  Afnan (about 12:23 UTC, 30 Sept 2026: "done rules updated", file not named),
  not checkable** — that it is this file is a hypothesis, unverified, so the box
  stays unticked. His test: Money in ▸ Couriers loads without "incomplete — …
  could not be read", and **Run now** ends "Done at …".
- [ ] **Read the Netlify deploy list:** was `6410744` (`v269`) built or skipped
  (the 21 Sept credit skip looked like a stale cache)? Are `ma-rollup-background`
  (`45 3 * * *`) and `ma-rollup-now-background` in the function list?
- [ ] **The first rollup:** Run now, or wait for 03:45 UTC; it writes
  `ma_runs/rollup` and an audit row with its own result. Read the PostEx data
  issues and the 1120 check on Today.
- [ ] **Hold one real CPR PDF against a derived receipt's net**, and a TCS, a
  Bykea and a Blue-Ex statement against the form.
- [ ] **The Cloudinary keys** (M1's checklist), so a receipt can be attached.
- [ ] **A first look on a real screen** — nobody has.

## Vendor accounts, the foundation (30 Dec 2026) · not merged, rule not published, screens not built

- What: the accounts of the outside vendors, kept by the owners and Mustafa. Lines come from the jobs of the POs, a price per piece makes the bill, payments count at once.
- **`js/vendor-accounts-core.js`** (prefix `vac`, pure): its header is the reference for the shapes. A write is `{id,data,was}`.
- **`js/vendor-accounts-data.js`** (prefix `vad`): the only reader and saver. `vadLoad`, `vadLines`, `vadSave(write or writes)` (one transaction, only where the stored document still is `was`), `vadAuto`, `vadSetupRead`, `vadSetup`, `vadStoreBook`.
- **`ma_vendor_book`**: `bill` (id `PO-1404-printing`, one per PO and job), `payment` (`VP-yymmdd-XXXXXX`), `adjust` (`VA-yymmdd-XXXXXX`), `opening` (`OPEN-<party>`, owners only). Nothing is deleted; every change of a bill is a row in `edits` with the values before it.
- **Adjustments** (Afnan, 30 Dec 2026): plus or minus, always on a bill, with a reason and a date. The bill never changes; bill + adjustments is `line.total`, and `left`, `state` and the allocation use it. A minus never goes above what is left. "Billed" stays bills only, `adjusted` stands beside it. Any of the three cancels one; a bill with live adjustments cannot be voided before they are cancelled.
- **Marked vendors only**: `ma_parties.desk`, `deskFrom` (the first PO day that counts), `deskNames` (other spellings on POs), `deskStores` (its Store Accounts records). A PO's vendor is matched by NAME. Only the set-up step marks one; the vendor's form leaves the mark alone.
- **Set up** (owners): `vacSetupPlan` gives a row per process with the names on the POs, records it could be, and what the store owes; `vacSetup` refuses while a similar record exists and nobody chose. Mark, opening balance, `acct_vendors.moved` and the audit row are one save, so a vendor is always in exactly one place. Run again to correct the day or the opening, with a reason.
- **The remembered price** is read out of the book (`vacPrice`: product and process, whichever vendor). It is never in `articles`, which every login can read.
- **The cut becomes final after the bill**: `vadAuto`, when one of the three opens the page, saves the traced change "Cutting is final" by itself (`vacPieceEdits().save`), and the bills with a remembered price. `ask` is where more is paid than the new amount: a person says yes, and what is over shows as paid ahead.
- **Posting** (`maPost`, dt `vendor`): bill Dr 5030 (garment dye 5050) Cr 2010; an adjustment the same accounts as its bill, a minus turned round; payment Dr 2010 Cr holder; opening Dr 3090 Cr 2010. `open` (no price yet) and `void` post nothing. Money out to a marked vendor on 2010, 5030 or 5050 is refused (`vendor.desk`), so nothing counts twice.
- **In the owners' pages** a row opens in the rail and is changed only in the vendor's account. Today lists what Mustafa paid in the last 7 days. If the book cannot be read, cash and postings say incomplete.
- **Mustafa's screen never calls `maLoad`**: it reads `ma_parties` where `desk == true`, `ma_vendor_book` and the POs.
- **Proof**: save the payment first, then ma-attach `sign` with `payment:'VP-…'`, upload, then `vacProof`. For Mustafa the server signs only for a payment that counts and opens only a file that is on it.
- **The rule** is a draft: `rules-candidates/vendor-book.edits.json`, tested on the live text by `tests/rules-emulator-vendor-book.js`. It goes out BEFORE this code; until `firestore.rules` holds it, `tests/invariants.test.js` fails on `ma_vendor_book`, on purpose.
- The rule does not check: a future day, that the pieces are the PO's, that payments for one bill or several adjustments stay within it, that a voided bill has no live adjustments. The core does. It does guard `acct_vendors.moved`: only an owner sets it, and no old page can save it away.
