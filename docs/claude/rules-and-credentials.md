# Rules And Credentials (moved verbatim from CLAUDE.md)

## Credentials — never in client code

`js/*.js`, `css/*` and every `*.html` are **public static assets**, served
to anyone who visits before any login happens. Anything in them is readable
worldwide with a single `curl`. Treat them as published, always.

- **`USER_DEFS` (`js/auth.js`) holds identity, role and permissions only.**
  It must never carry a `pass:` field again. Login sends the password the
  user typed to Firebase Auth; the app never needs to know it.
- **There is no in-app account setup flow.** It was removed because it
  shipped every password to the browser to create accounts over the Auth
  REST API. To add a user: Firebase Console → Authentication → Add user,
  then add a `USER_DEFS` entry (no password) and a `firestore.rules` entry
  if the role needs scoping.
- **The real secrets are server-side and must stay there** — Netlify
  Functions read `SHOPIFY_CLIENT_SECRET`, `POSTEX_API_TOKEN`,
  `META_APP_SECRET`, `IG_ACCESS_TOKEN` and
  `FIREBASE_SERVICE_ACCOUNT` from `process.env`. Never move one client-side.
- **The Firebase web API key in `index.html` is not a secret.** It is a
  public project identifier that every Firebase web app ships. Do not try
  to hide it — Firestore rules are what actually protect the data.

Because Firestore rules grant broad access to any `signedIn()` user, a
leaked password is a full data breach. Rules are the only real boundary.

### Historical exposure (do not undo the fix)

Until Sept 2026 every password sat in `js/auth.js`, plus a "Default
passwords" card in the Users page and a credential list on the setup
screen. **Those values are still in git history and must be treated as
permanently compromised** — rotating them in Firebase Console is the only
remedy, and stripping them from `HEAD` does not undo the exposure.

### Rotating a password — self-service in-app, not the Console

Firebase Console's per-user "Reset password" (Authentication → Users → ⋮)
only **sends an email link** — it cannot set a password directly, and the
`@groovy.op` addresses are not real inboxes, so that path is a dead end
for this app. (Verified Sept 2026: the dialog offers nothing else.)

**Self-service (knows current password):** `window.openChangePasswordModal()`
(`js/auth.js`), wired to a "Change password" button in the topbar next to
Sign out. Any signed-in user re-enters their CURRENT password (Firebase
requires this for a sensitive change — `reauthenticateWithCredential` +
`EmailAuthProvider.credential`), then sets a new one via `updatePassword`.
Client SDK only, no server involved. `updatePassword`,
`reauthenticateWithCredential`, `EmailAuthProvider` are imported from
`firebase-auth.js` and bridged onto `window` in `index.html`, same pattern
as the rest of the Firebase Auth API there.

**Owner reset (locked out, doesn't know current password):**
`window.openOwnerResetModal(username)` — a "Reset password" button per row
on the owner-only Users page (`renderUsers()` already gates the whole page
to `session.role==='owner'`). Posts the owner's own Firebase ID token
(`auth.currentUser.getIdToken()`) plus the target's email and a new
password to `netlify/functions/admin-reset-password.js`. That function
**never trusts a client-asserted role** — it calls
`admin.auth().verifyIdToken()` server-side and checks the decoded email
against a hardcoded `OWNER_EMAILS` list (mirrors `isOwner()` in
`firestore.rules`) before touching anything. Only then does it call
`admin.auth().updateUser(uid, {password})` — the Admin SDK, which is why
this must stay server-side; it bypasses all security rules by design.
`OWNER_EMAILS` in the function and `isOwner()` in `firestore.rules` must be
kept in sync — a third owner added to one and not the other breaks this.

The new password is shown once, client-side, then never stored or logged
anywhere (the activity-log entry records who reset whose password, never
the value) — the owner must copy and share it before closing the modal.

## Realtime Database rules

Canonical copy: `database.rules.json`. Publish it at
Firebase Console → Realtime Database → Rules.

```json
{ "rules": { "attendance": { ".read": "auth != null", ".write": false } } }
```

Why this is safe, verified from the code:

- **The browser never writes to RTDB.** The bootstrap in `index.html` imports
  only `get`, `onValue`, `child`, `ref`, `off` from `firebase-database.js` —
  no `set`/`update`/`push` exists client-side, and no `js/*.js` calls one.
- **All writes come from `netlify/functions/iclock.js`**, the ZKTeco/ADMS
  receiver, using `firebase-admin` with a service-account credential. The
  Admin SDK **bypasses security rules**, so `".write": false` does not
  affect attendance capture. `attendance-sync/` holds no credentials.
- **Every path the app touches is under `attendance/`** — `attendance/live`,
  `attendance/_meta`, `attendance/{date}/{k40}`. Nothing reads the root, so
  scoping the rule to `attendance` leaves everything else denied by default.

`.read` is `auth != null` (any signed-in user) because payroll reads whole
days wholesale — `attendance/{date}` — for every employee. Per-user
restriction would break the HRM dashboard and needs a code change first.

Until Sept 2026 these rules were `{".read": true, ".write": true}` — the
attendance data was world-readable **and world-writable**, with no login,
which meant anyone could have altered the records payroll is computed from.

## Firestore rules — published, verified matching (Sept 2026)

**Afnan's standing preference: when asked for "the rules," paste the
complete, current `firestore.rules` file, not a diff/snippet.** He copies
the whole thing into the Firebase Console in one paste. Read the live file
fresh each time rather than reconstructing it from memory or from an older
turn in the conversation.

**No republish outstanding as of 30 Sept 2026 (~12:23 UTC) — Master Accounts M2
rules reported published, if he published the M2 file: reported by Afnan, not
checkable.** Afnan wrote "done rules updated" in-session at about 12:23 UTC on
30 Sept 2026 (as relayed to this session), taken to mean that he published the
Firestore rules. **That is a report and nothing more: nobody in a session can
read the Console**, so nothing below is checked against it — only its rules
history can say what it holds. His message did not name the file.

1. **The file he had been sent** (as relayed): the complete M2 file,
   `firestore.rules` on `main` at `ca325c1` — LF md5
   `85ac93b115c0c75ba0213d7371cc6958`, 1,748 lines, 19 `match /ma_` blocks
   (verified this session: `git show ca325c1:firestore.rules | tr -d '\r' |
   md5sum`, `wc -l` and `grep -c`), the same bytes as at `6410744` (verified: the
   same `md5sum`). He was also given a raw GitHub link pinned to that commit (as
   relayed). The session that sent it reported that the bytes it fetched
   matched the md5 (as relayed), and a fetch of `firestore.rules` at that pinned
   sha here agreed (verified: HTTP 200, 103,308 bytes, LF md5 `85ac93b1…`, 1,748
   lines) — so the bytes behind the link are the repo file's, not a local copy's;
   the 29 Sept evening entry below says why that matters. **That the file he
   published is THIS one is a hypothesis, unverified.**
2. **What the file adds** over the FINAL M1 file (`9d7ec162…`, 1,526 lines, 15
   `ma_*` blocks — verified at `914b67a`): the `ma_cpr`, `ma_collection`,
   `ma_claims` and `ma_runs` blocks (lines 1672, 1684, 1693 and 1735 of the file
   — verified) and the rules that hold a dispute (`maDisputeOk`: one open at a
   time, `disputes` append-only — S7) and a claim (`maClaimOk`, `maClClaimedOk`:
   one live collection per receipt — S2). `git diff --numstat 914b67a ca325c1
   -- firestore.rules` reads +226 −4 (verified); the helper list and the four M1
   lines it changes are in item 1 of the superseded entry below.
3. **What should clear, if he published it** (hypothesis, unverified): the
   courier pages' "incomplete — <collection> could not be read" (Money in ▸
   Couriers and Today) and the refused collection, claim, dispute and
   courier-statement writes — item 3 of the superseded entry below says why they
   were refused. **The test from Afnan's side:** Money in ▸ Couriers loads
   without the "incomplete" notice. It needs the M2 build served, and whether
   Netlify built `6410744` is still unconfirmed (the M2 section: the deploy list
   was not read). A session cannot run it: the pages are owner-only and the QA
   account is refused on `ma_*` by design.
4. **If it was another file,** the Console may still hold the FINAL M1 file and
   everything in item 3 still applies; only the Console's rules history
   (Firebase Console → Firestore → Rules) says which is live. If a courier read
   or write is still refused after the publish, that is new evidence: item 5 of
   the superseded entry below has the two things to check (the signed-in email,
   the device clock) before reopening the code. `git log --oneline -1 --
   firestore.rules` is `53ba832` (verified); a newer commit there is a change he
   has not been sent.

This supersedes the "REPUBLISH OUTSTANDING (30 Sept 2026)" entry directly below
**if** the hypothesis in 1 holds; that entry stays for its detail, and the
29 Sept entries below it are unchanged.

**SUPERSEDED 30 Sept 2026 (~12:23 UTC) by the entry above, which records
Afnan's report that he then published the rules (file not named — hypothesis,
unverified: the M2 file this entry describes; not checkable). Kept for its
detail: what the M2 file adds, and what each Console state refuses. Was:
REPUBLISH OUTSTANDING (30 Sept 2026) — Master Accounts M2: the couriers'
rules. Sent to Afnan, NOT reported published.** ~~Read this before the "No
republish outstanding" entries below, which are dated to the days they name.~~
*(SUPERSEDED 30 Sept 2026: read the entry above first; this one is its detail.)*

1. **The file to publish** is `firestore.rules` on `main` at `6410744`: LF
   `md5 85ac93b115c0c75ba0213d7371cc6958`, 1,748 lines, 19 `match /ma_` blocks
   (verified 30 Sept: `tr -d '\r' < firestore.rules | md5sum`, `wc -l`, `grep
   -c`). Against the FINAL M1 file (`9d7ec162…`, 1,526 lines, the entry below;
   `git diff --numstat 914b67a 6410744` reads +226 −4) it adds the blocks
   `ma_cpr`, `ma_collection`, `ma_claims` and `ma_runs` and their helpers
   (`maStatementCreateOk`, `maCollectionShapeOk`, `maClaimOk`,
   `maClClaimedOk`, `maDisputeOk`, …), and changes three M1 rules for the new
   document types — four lines replaced, read from that diff: `maShapeOk` gains
   `cpr` (`maStatementShapeOk`) and `collection` (`maCollectionShapeOk`), the
   create rule's per-type branch gains `collection` (`maClBornOk`), and the
   figure fields that clear a review gain `net`; two clauses also join the edit
   rule (`maClEditOk` for a collection, and an edit reaches only a typed
   statement, never a derived one). Publish it **from the repo file, not a
   local copy** — the lesson of the 29 Sept evening entry below.
2. **Sent 30 Sept (as relayed); not reported published.** An earlier M2 file —
   LF md5 `d56929aa04f40928de3e0ea14a449442`, 1,675 lines, the file at
   `0a5b6d6` (verified) — was sent on 29 Sept, never reported published, and is
   superseded: it has the three courier blocks but no `ma_claims` and no
   dispute history (S2, S7).
3. **Until it is published** the Console most likely holds (hypothesis,
   unverified) the FINAL M1 file, which Afnan reported publishing at about
   16:18 UTC on 29 Sept without naming it. That file has no rule for the four
   collections, so they are default-denied, owners included: **the courier
   reads are refused** — Money in ▸ Couriers and Today say "incomplete —
   <collection> could not be read" for what depends on them and the rest of
   Master Accounts carries on — and **collection, claim, dispute and
   courier-statement writes are refused**. The rollup writes with the Admin
   SDK, which bypasses the rules, so it can run; its output cannot be read
   until they are published.
4. **What each state of the Console refuses,** measured in the real emulator
   with `tests/rules-emulator-ma.js` (364 checks) run against a copy of
   `6410744`'s tree with the older file swapped in — the suite reads
   `firestore.rules` from its own tree, so pointing the emulator at another
   file proves nothing (a first attempt did exactly that and was discarded):
   the M1 final file fails **40** (every courier read and every statement,
   collection, claim and dispute write); the 29 Sept file fails **27** (the
   claims and the dispute history); `85ac93b1…` fails none — **364 passed**
   (re-run 30 Sept). That is what makes the republish necessary rather than
   cosmetic.
5. **His test:** Money in ▸ Couriers loads without "incomplete — … could not be
   read", and **Run now** ends "Done at …". A session cannot run it: the pages
   are owner-only and the QA account is refused on `ma_*` by design. If a
   courier read or write is still refused after the publish, check that the
   signed-in email is exactly `afnan@groovy.op` or `ammar@groovy.op` and that
   the device clock is within five minutes of the real time (M1's audit rule)
   before reopening the code.

**No republish outstanding as of 29 Sept 2026 (~16:18 UTC), if he pasted the
final file — reported by Afnan, not checkable.** Afnan wrote "rules updated
record" in-session at about 16:18 UTC (as relayed to this session), taken to
mean that he published the Firestore rules in the Firebase Console and wants
it recorded. **That is a report and nothing more: nobody in a session can
read the Console**, so nothing below is checked against it — only its rules
history can say what it holds. His message did not name the file, or say how
he published it. `git log --oneline -1 -- firestore.rules` is `ef7eabb` (the
ninth merge of `main` into the Master Accounts branch, v258).

1. **The file he had been sent.** Ten minutes earlier (16:10 UTC, as relayed)
   he was sent the complete FINAL file: `firestore.rules` at `914b67a`
   (byte-identical at `a436e8b`) — LF md5 `9d7ec162b9812b5358d2ce07a400824a`,
   1,526 lines, 15 `match /ma_` blocks (verified this session with `git show
   914b67a:firestore.rules | md5sum`, `wc -l` and `grep -c`); against `main`'s
   rules at `11bd681` it adds 384 lines and removes none (`git diff --numstat
   11bd681 914b67a -- firestore.rules` reads `384 0`). **That it is THIS file
   he pasted is a hypothesis, unverified.**
2. **The three publishes reported on 29 Sept, in the order reported** (all
   reported, none checkable): (1) Afnan's merged Master Accounts file
   `acc9a3a1…` (LF md5 `acc9a3a1cec525ee4e1d335da30124fe`, 1,502 lines, no
   `isQaRead()`); (2) Ammar's — `main`'s own file `7d858a05…` (LF md5
   `7d858a05ce8ecf6aae585bbd79892960`, 1,142 lines: the QA-read rules and no
   `ma_*` block), recorded in `main`'s entry below (`11bd681`); (3) this one,
   Afnan's "rules updated". The entry below could not order (1) and (2) from
   the repo; the Console's rules history can.
3. **What it means.** *Hypothesis, unverified:* if he pasted the final file,
   the `ma_*` rules are live (Master Accounts loads for Afnan and Ammar) and
   so are `main`'s QA-read rules (the file carries `isQaRead()` — ~~93~~ 94 lines,
   verified; corrected 29 Sept 2026, see below), and nothing is outstanding. If it was another
   file — a local copy, or one of the two earlier — the Console may still hold Ammar's (no
   `ma_*` block: Master Accounts denied to everyone, failing closed) or
   Afnan's earlier merged one (no `isQaRead()`); the entry below says what
   each state refuses.
4. **The test that can show it worked, from Afnan's side:** a Master Accounts
   page loads for him or Ammar instead of *"Could not read … — republish
   firestore.rules with the Master Accounts block"*. It needs a build with
   Master Accounts in it to be served, which is the Netlify deploy in 5. ~~A
   live QA probe (`tools/qa-probe.js --live`, which needs the QA account's
   password) has NOT been run~~ *(SUPERSEDED 29 Sept 2026, later: one was run and its
   result relayed — see "QA debug access")* — and **it has no `ma_` line** (verified:
   `grep -n "ma_" tools/qa-probe.js` finds nothing), so it could not show
   that the QA account stays refused on `ma_*`; only the emulator holds that
   (`tests/rules-emulator-qa.js` part 1b). ~~Nothing checks it live.~~ *(SUPERSEDED 29 Sept
   2026, later: a one-off REST list of all 15 `ma_*` collections as the QA account answered 403
   for each — "Master Accounts" → "On `main` since"; ambiguous between "block not published"
   and "block published, QA refused", so it does not show the block is live.)*
5. **`main` and the deploy.** `main` was
   `914b67a22ecf6d59b9d9c73e68f4cd445d36c3e9` when this was written
   (verified: `git ls-remote origin refs/heads/main`, 16:17 UTC as relayed
   and again at 16:24 UTC here; it was fast-forwarded to `a436e8b` first, then
   to `914b67a`). GitHub Actions `tests` on `main`, read from the check-runs
   and workflow-runs APIs at about 16:25 UTC: `a436e8b` (run 36595973484) and
   `914b67a` (run 36596441345) both completed with conclusion success
   (16:12–16:18 and 16:16–16:22 UTC). That is CI. **Whether Netlify built the
   deploy is UNCONFIRMED:** nobody in a session can see its deploy list
   (~~`*.netlify.app` is blocked here~~ *SUPERSEDED 29 Sept 2026: the site answers, and its
   Master Accounts files were byte-identical to `origin/main`'s — see "Master Accounts"; the
   deploy LIST is still unseen*, and this repo carries no Netlify commit
   statuses); only Afnan reading it can say.

This supersedes the "REPUBLISH OUTSTANDING (29 Sept 2026, evening) — the FINAL
file" entry directly below **if** the hypothesis in 1 holds; that entry stays
for its detail, and `main`'s own entry below it is unchanged.

**SUPERSEDED 29 Sept 2026 (~16:18 UTC) by the entry above, which records
Afnan's report that he then published the rules (file not named — hypothesis,
unverified: the FINAL file this entry describes; not checkable). Kept for its
detail: what the final file adds, and what each Console state refuses. Was: REPUBLISH OUTSTANDING (29
Sept 2026, evening) — the FINAL file, the one now on `main`, is not what the
Console reportedly holds, and Master Accounts may be denied there.** Read this
entry, then `main`'s own entry directly below it, which this one does not
replace.

1. **The file to publish** is `firestore.rules` on `main` (this branch's
   tip): LF `md5 9d7ec162b9812b5358d2ce07a400824a`, 1,526 lines, 15 `match
   /ma_` blocks, ~~93~~ 94 lines mentioning `isQaRead()` (its definition, two comment
   lines and 91 read rules; none inside an `ma_` block — corrected 29 Sept 2026:
   `grep -c isQaRead firestore.rules` reads 94, and the three lines that are not `allow read`
   rules are 45, 52 and 499). It is `main`'s own file
   at `1b56a46` (LF md5 `7d858a05ce8ecf6aae585bbd79892960`, 1,142 lines)
   plus the Master Accounts block — **384 added lines, none removed**
   (verified with `diff` against `main`) — and those 384 lines are
   byte-identical, in order, to the ones in the file Afnan published
   (verified with `cmp`). Publish it **from the repo file, never from a
   local copy**: `main`'s entry below records that the file live before
   Ammar's paste matched none of the committed versions, having been
   published from a local file on Afnan's PC.
2. **Two publishes were reported on 29 Sept, and neither is that file.**
   Neither can be checked from a session.
   - **Afnan's** ("rules published", reported in-session; not recorded in a
     commit): the merged file at `dcfef5c` (the same bytes at `1ae7e71`
     through `69f5c72`), LF md5 `acc9a3a1cec525ee4e1d335da30124fe`, 1,502
     lines — `main`'s rules with the Mood Boards sharing roles and `isQa()`,
     plus the Master Accounts block with M1.6a and V3. It has **no
     `isQaRead()`** (verified: 0 uses), so the QA-read rules that `main`'s
     entry calls live are not in it.
   - **Ammar's**, in `main`'s entry below (`11bd681`; reported there):
     `main`'s own file at `08b530a`, LF md5 `7d858a05…`, 1,142 lines — the
     QA-read rules and the QA account's uid pin, and **no `ma_*` block**
     (verified: 0 `match /ma_`).
   **The order is not recorded**; only the Console's rules history (Firebase
   Console → Firestore → Rules) says which was last. *Hypothesis,
   unverified:* Ammar's was later — his file was first committed at 11:15
   UTC (`b680d0b`) and, with the uid pin, at 13:57 UTC (`070c05d`); Afnan's
   file was committed at 09:40 UTC (`1ae7e71`). **One thing does not fit:**
   `main`'s entry says the file live before Ammar's paste matched none of 71
   committed versions, yet `acc9a3a1…` is a committed version; a scan of the
   70 commits, on any ref this checkout holds, that touch the file finds no
   match for `main`'s two md5s either. So either Afnan's paste was a
   different local file, or it came after Ammar's.
3. **What that means for Master Accounts.**
   - **If Ammar's file is the live one:** the Console has NO `ma_*` rules,
     so **every Master Accounts read and write is denied — to Afnan and
     Ammar too.** It fails closed: each page shows *"Could not read … —
     republish firestore.rules with the Master Accounts block"* and the
     dashboard card *"Could not read …"*. Nothing is lost: nothing could be
     written.
   - **If Afnan's file is the live one:** Master Accounts works, and the
     QA-read rules are not live — the reverse of what `main`'s entry says.
   - **Either way, publishing the final file settles both.**
4. **What the final file adds over the one Afnan published**
   (`git diff --stat 69f5c72 HEAD -- firestore.rules`: 122 insertions, 98
   deletions, from `60e333e`, `2fd62db`, `b680d0b`, `070c05d` and the ninth
   merge `ef7eabb`): `main`'s QA-read work — `isQaRead()` (the QA account,
   `get` and `list` only) OR'd first into 91 read rules; the combined
   `allow read, write` statements split, so a QA read cannot carry a write
   (38 combined lines in the file Afnan published, none left outside the
   `ma_*` blocks); `isQa()` also pinning the QA account's Firebase uid
   beside its email; and a notification fence (a QA `hrm_notifications` row
   is for the QA account and never carries `forRole`). **It adds nothing to
   any `ma_*` rule and takes nothing out of one** — Master Accounts is the
   one exemption from read-everything: the `ma_*` reads stay
   `isMasterAccounts()` alone (`8573391`, "The gate"), and in the emulator QA
   is REFUSED `get` and `list` on all 15 (`tests/rules-emulator-qa.js` part
   1b, 604 / 604 in that suite, reported by the merge agent). ~~**Nothing
   checks that live:** `tools/qa-probe.js` has no `ma_` line (verified with
   `grep`).~~ *(SUPERSEDED in part 30 Sept 2026: `tools/qa-probe.js` still has no
   `ma_` line (`grep -c` reads 0), but a one-off REST list of all 15 `ma_*`
   collections as the QA account on 29 Sept answered 403 for each — ambiguous
   between "block not published" and "block published, QA refused"; "Master
   Accounts" → "On `main` since".)*
5. **After the publish**, a Master Accounts page loads for Afnan or Ammar
   (the "could not read" cards stop); the QA half is `main`'s own live probe
   (`tools/qa-probe.js --live`, exit 0, as `main`'s entry describes). ~~A
   session can do neither.~~ *(SUPERSEDED 29 Sept 2026, later: a session can run
   the probe when the QA account's password is in its environment — one ran
   `tools/qa-probe.js --live --sandbox-writes` as the QA account and relayed its
   output, exit 0 ("QA debug access"); the Master Accounts page test is still
   Afnan's.)* If a Master Accounts read or write is still
   refused after this, check that the signed-in email is exactly
   `afnan@groovy.op` or `ammar@groovy.op` and that the device clock is
   within five minutes of the real time, before reopening the code.

**No republish outstanding as of 29 Sept 2026 (evening) — the QA-read rules
are LIVE.** Ammar published from the repo file (Console paste, reported
in-session, not checkable from a session): first `b680d0b` (`isQaRead` on
every read rule, `qaOwnNotice`), then a small edit of `isQa()` to pin the QA
account's uid beside its email (`08b530a`, whole file `md5
7d858a05ce8ecf6aae585bbd79892960`, LF). **The ruleset that was live BEFORE
this was NOT the one this file recorded** (`430fc28`, `b68fc9fe…`): the
Console held a file with `isQa()` in it whose LF-normalised md5 was
`e0d971e48776918a669a1c89f6ee3211` (`62646c6b…` with a trailing newline) and
which matches none of the 71 committed versions of `firestore.rules` — it was
published from a local file on Afnan's PC. Its text is saved at
`C:\gv-backup\published-rules-before.txt` on the PC used for the rollout;
**that file, not `430fc28`, is the rollback target**. Live probe
(`tools/qa-probe.js --live --sandbox-writes`, new password, exit 0) passed
after the pin, and it exits 1 if the account's live uid differs from the pinned
one. Anything that publishes `firestore.rules` must start from the repo file,
not from a local copy. `RESTORE` = paste the backup, or `git show 430fc28:`
only if the backup is lost (it drops the QA fence entirely).

**No republish outstanding as of 26 Sept 2026 (session 2) — rules AND
indexes.** Afnan deployed with the Firebase CLI from `main` at `f18536c`
(the PR #88 merge), `firebase use` → `groovy-gatepass`, from the repo file
at `md5 95273f84be02ebf8f0a54bae9f814dae` (LF) — `git log --oneline -1 --
firestore.rules` is `801bcfd`. `firebase deploy --only firestore:indexes`
("deployed indexes in firestore.indexes.json successfully for (default)
database"; no prompt to delete an index, no `--force`) then `firebase
deploy --only firestore:rules` ("released rules firestore.rules to
cloud.firestore"). All **13** composite indexes reported **Enabled**, none
in Error. The CLI output was pasted into the session; the Console's own
state was reported by the human and cannot be checked from a session.
**That one file carries every entry below still headed "was outstanding"**
— the Board's lock rule and its phase-1 `board_*` rules, the warehouse
handover and its review round, Raees's edit rights, and Ammar in
`isAcctSuper()` — so this supersedes all of them. **The CLI is the publish
route from now on** (`firebase.json` + `.firebaserc`, on Afnan's machine);
the Console paste still works. If a write in any of those areas is still
refused after this, that is new evidence — reopen the code, not the rules.

**No republish outstanding as of 14 Sept 2026.** Afnan republished at
1:38 pm that day (confirmed from the Console's own rules history), from the
repo file at `md5 e922310a963b373ba41d6dd434d276b8` — the version carrying
the `user_profiles` admin-update clause (owners + Mustafa may edit others;
Mustafa may not edit an owner's). `git log --oneline -1 -- firestore.rules`
is `e3270c0`; if it ever shows something newer than that, ask for a
republish.

**Last republished by Afnan on 13 Sept 2026**, from the repo file at
`md5 95f72eb712079666da1f53acb4019ba9` — which covers Mood Boards Stage 6
(`sharedWith`, TEAM update, the presence/comments/activity sub-collections)
AND `user_profiles`. Both had been waiting; the Profile page's own error
card is what finally surfaced it.

**Republished a fifth time by Ammar on 17 Sept 2026, after PR #73**
(reported in-session), from the repo file at
`md5 88297fc6f2624db194d3249a5155c79e` (LF line endings — a Windows
checkout hashes differently until `
` is stripped). That commit narrowed
`scoring_config` write to the new `isScoringAdmin()` (Ammar). **No
republish is outstanding as of that commit**; this supersedes the entries
below.

**Republished a fourth time by Ammar on 17 Sept 2026, after PR #71**
(reported in-session), from the repo file at
`md5 0f6d62e739f5f66eac1c5010efbafbf6` — `git log --oneline -1 --
firestore.rules` is the PR #71 commit (`creators` delete widened from
`isOwner()` to `isMarketing()` so the Content Ops lead can delete
creators). **No republish is outstanding as of that commit**; this
supersedes the entries below.

**PUBLISHED 18 Sept 2026, was outstanding (18 Sept 2026):** two rounds, both waiting.
The field round — `dispatches` gained `'on_hold_stock'` on create and
update, `paid_pr_requests` delete now allows the requester as well as an
owner (still pending-only), and `marketing_settings` is a new collection.
Then the dispatch delete — `dispatches` delete went from a bare
`isOwner()` to `isMarketing() && type == 'organic'` with no discount code,
which both widens (the lead can tidy the log) and NARROWS (nobody can
delete a Paid PR dispatch or one a code points at). Until the Console has
it: putting a dispatch on hold, withdrawing a request, deleting a dispatch
and saving the niche tag list are all refused.

**No republish outstanding as of 18 Sept 2026.** Afnan confirmed
("rules done") from the repo file at `md5
e021956a095f27489364830576986683`. That one paste carried FOUR rounds at
once: Pattern Hub M3+M5+M6 (`pom_templates`, `patterns/{id}/revisions`,
`pattern_notices`, `isPatternCutting()`, `settings`), Mood Boards Trash
(`mood_boards/{id}/trash`), and the Marketing blocks. Check `git log
--oneline -1 -- firestore.rules` against that md5 before assuming either way.

**SUPERSEDED 29 Sept 2026 (evening) by the FINAL-file entry near the top — its file
(`acc9a3a1…`) was reported published by Afnan, then `main`'s own file was
reported published after it, and what to publish now is the FINAL file.
Was: REPUBLISH OUTSTANDING (28 Sept 2026, late; still open 29 Sept) —
publish the MERGED file, and only the merged file.** Three things were
waiting, and they were one paste.

1. **Master Accounts M1.6a (`704056b`) changed `firestore.rules`** — LF
   `md5 f2f8de5e67a742c709c4d0835c56ecab` (verified: `git show
   704056b:firestore.rules | md5sum`; M1.6b, `20260a0`, left it untouched,
   and so did M1.6c's `7735410` and `8e5fe0b`) — **and V3 (`0a0df4b`, 29
   Sept) changed it again:** codes, amounts, a count's shape, the edit
   row's clock window and field list, and `historical` against `goLive`
   are checked at the rules now (Master Accounts, decision 2).
   Edits and confirmations are held at the rules now: a transfer's
   confirmation comes from one holder-to-person map (`maHands()` /
   `maDrawers()`), a create may carry no `confirmed*`, `reviewed*` or
   `voided*` key, an edit never moves a status or a confirmation and names
   `amount` and `tax` when it moves them, `month` and `fy` are bound to the
   date, only real months and days pass, an edit stores its own flags and
   clears the review when a figure moved, confirm and review are refused in
   a locked quarter, a close is born locked with an audited re-lock, an
   `ma_audit` row must be stamped within five minutes of the server's clock,
   and `ma_shares` takes no client write. See "Master Accounts" for why each.
2. **The two pastes of 28 Sept cannot both be live.** Afnan reported
   publishing the Master Accounts rules (`1d8b3c5`, entry below) — and
   main's record (`bb836a4`, "No republish outstanding as of 28 Sept 2026
   (evening …)", two entries down) has him publishing main's file
   (`430fc28`, Mood Boards sharing roles, `md5
   b68fc9febc14ec90ad3d29f860147702`) at ~10:10 pm PKT (17:10 UTC) the same
   day. **Before the merge, neither file carried the other's change:**
   checked across every local branch and remote ref, none held a
   `firestore.rules` with both `isMasterAccounts()` and
   `boardSharingUntouched()` (re-checked 29 Sept: today only the merge
   `1dc7fa9` and the commits built on it do). The Console keeps whichever
   was pasted LAST, and only its rules history (Firebase Console →
   Firestore → Rules) can say which. The Master Accounts publish is
   recorded nowhere with a time, so the order is not known from here. The
   session that built M1.6a (committed 16:45 UTC) reported it as already
   done — reported, not recorded — which, if right, puts main's paste
   second.
   - **If main's paste was last:** the Console has NO `ma_*` rules, so
     every Master Accounts read and write is default-denied — to Afnan and
     Ammar too. Each page shows *"Could not read … — republish
     firestore.rules with the Master Accounts block"* and the dashboard card
     *"Could not read …"*. Nothing is lost: nothing could be written.
   - **If the Master Accounts paste was last:** main's sharing roles are
     gone again — a view-only person on a board can edit it, and anyone on
     `sharedWith` can rewrite `sharedWith` (main's entry "REPUBLISH
     OUTSTANDING (28 Sept 2026): Mood Boards sharing roles").
3. **Main's QA identity is outstanding too** (main's own entry below,
   "OUTSTANDING (26 Sept 2026, evening): the QA identity") and arrived on
   `main` with PR #91 (`e1f84bf`) — so main's file itself changed again
   after the 28 Sept evening paste: at `e1f84bf` it is LF md5
   `20e3002f5f6cbb142833e173c44388e9`, 1,118 lines, with the QA fences and
   still no `ma_*` block (the same bytes at `bac4848`, `d1af808` and
   `5996999`; main's file changed after that, in the QA-read work — at
   `08b530a` it is `7d858a05…`, 1,142 lines).

**Do not paste an older branch file, or a `main` from before the merge.**
An older branch file reopens the Mood Boards hole and lacks the QA fences;
`main`'s file before the merge removes Master Accounts. **The file this
entry named, when it was written, was `firestore.rules` at the branch's tip
then: LF `md5 acc9a3a1cec525ee4e1d335da30124fe`, 1,502 lines — the file
Afnan reported publishing on 29 Sept, and no longer the file to publish
(the FINAL-file entry near the top: the final file adds `main`'s QA-read rules)** —
main's 1,118 at
`e1f84bf` plus the Master Accounts block with M1.6a and V3. It came from
the fifth merge of `origin/main` into the branch, `1ae7e71` (29 Sept), which
merged the rules without a conflict: the file equals an independent `git
merge-file` of the three versions, and a line-multiset check (merge base
`dc0e609`'s 1,016 lines + the branch's 384 + main's 102 = 1,502) matches
every line; no later commit touched the file until the ninth merge — not
the docs commits, the F25–F27 follow-up, or the sixth, seventh and eighth
merges (`5a36efe`, `672cf4f`, `69f5c72`): `bac4848`'s, `d1af808`'s and
`5996999`'s rules equal `e1f84bf`'s. **The ninth merge (`ef7eabb`, `main` at
`08b530a`) changed it: main's QA-read work, and the file is now `9d7ec162…`
(the FINAL-file entry near the top).** The earlier
merged file (`1dc7fa9`, LF `md5 8cf1c6813fe0becddd620161ba0277f4`, 1,346
lines) was never the one to publish, and is superseded. Main's record names
the Firebase CLI as the publish route now: it deploys the checkout it runs
in. From a checkout of `main` at or after the merge of this branch that is
the final file, with the Master Accounts block; from a checkout of `main`
before it, it would take the block out again.

What each state of the Console refuses, so a report can be read against it:

- **Under `1d8b3c5`'s rules** (the Master Accounts paste reported on 28
  Sept), the app's own writes that are refused: **an edit that stores the
  flags it raised** and **an edit that clears a review** (the old
  `maEditOk` lists neither `flags` nor `reviewedAt` / `reviewedBy`), and
  the re-lock of a reopened quarter, which no M1 screen offers. And those
  rules still ALLOW what M1.6a and V3 closed — a forged transfer born
  confirmed, an edit that moves money unnamed, a client-written share link,
  a back-dated audit row, a code that is a number, a negative amount; until
  the publish, those hold in the app only. Verified in the emulator: the
  check file at `1ae7e71` run against `1d8b3c5`'s rules fails **84** — 55
  "M1.6a:" attacks, 21 of the 22 "V3:" attacks and 8 of the app's own
  writes (Master Accounts, "What is verified").
- **Under the FINAL file (`9d7ec162…`, the one to publish):** 241 / 241
  for Master Accounts, 103 / 103, 100 / 100 and 26 / 26 for main's own
  suites, and 604 / 604 (`rules-emulator-qa.js`), 9 / 9, 5 / 5 and 31 / 31
  for main's QA suites — the merge agent's runs, read from its logs, on
  `8573391`'s tree (the file is byte-identical at the tip). Everything the
  next bullet says about the merged file holds for it too.
- **Under the merged file Afnan reported publishing (`acc9a3a1…`):** 241 /
  241 in the emulator, and main's own suites 103 / 103, 100 / 100 and
  26 / 26. The app writes an
  `ma_audit` row in the same transaction or batch as every change, and the
  rules refuse a row — and, since V3, an edit's own row — more than five
  minutes from the server's clock, so **a device whose clock is more than
  five minutes off has every Master Accounts write refused**, and the error
  says to check the clock. The rules do not require the audit row beside a
  document write; the pairing is the client's. A stored document with a
  NUMERIC holder code would be refused on its next edit (V3 wants strings);
  the app writes strings, and no build of the branch was deployed before the
  merge into `main` (29 Sept).
- **Under main's rules (no `ma_*` block), at any of its versions —
  including `7d858a05…`, the file Ammar reportedly published on 29 Sept
  evening:** see above — Master Accounts reads nothing. `main`'s file
  itself became the final file with the merge of this branch.

On the branch today `git log --oneline -1 -- firestore.rules` names
`ef7eabb` (the ninth merge), and `9d7ec162b9812b5358d2ce07a400824a` is what
to check the file against (`acc9a3a1cec525ee4e1d335da30124fe` was the file
until then).

**Master Accounts rules reported published by Afnan, 28 Sept 2026**
("rules updated" — reported in-session; not recorded in any commit, and not
checkable from here) from the branch file at `md5
d7480d88469878d082d841ba995f3960` (`1d8b3c5`, LF — verified: `git show
1d8b3c5:firestore.rules | md5sum`; unchanged through `4057303`). The app's
first owner-only reads: `isMasterAccounts()` = `afnan@groovy.op`,
`ammar@groovy.op` guards every `ma_*` collection — reads included — with
writes bound to the caller, no client delete, edits that grow `edits[]` by
one row naming the changed fields, voids and confirmations as transitions,
the quarter lock read from `ma_closes`, an append-only `ma_audit`, and
server-only `ma_backups`. Run in the emulator before the paste (105 checks,
per the commit message). If the whole file was pasted — Afnan's standing
preference — it also carried every entry below still marked REPUBLISH
OUTSTANDING (The Board's lock rule, the warehouse handover and its review
round, Raees's edit rights, Ammar's `isAcctSuper()`): all of them are in
that file (verified: their commits are ancestors of `1d8b3c5`, and the file
holds `tbLockOk`, `whConfValid`, `acctOwnEdit` and an `isAcctSuper()` that
names `ammar@groovy.op`). Main's own entry claims the same for its paste.
**SUPERSEDED the same day** — by M1.6a, and by the collision above.

**No republish outstanding as of 28 Sept 2026 (evening, ~10:10 pm
PKT).** Afnan published ("done", after a reload showed the new version and
`boardSharingUntouched` in the live editor — reported in-session, not
checked from here) from the repo file at `md5
b68fc9febc14ec90ad3d29f860147702`, `git log --oneline -1 -- firestore.rules`
= `430fc28`. That one paste carried EVERY outstanding entry below: the Mood
Boards sharing roles, The Board's lock rule (`tbLockOk`), the warehouse
handover and its review round, Raees's edit rights, and Ammar's
`isAcctSuper()`. The entries below are history now.

**REPUBLISH OUTSTANDING (28 Sept 2026): Mood Boards sharing roles.**
`mood_boards` update now requires the editor role and keeps the sharing
fields to the board's owner; comments/activity accept the comment role.
Until the Console has it, a view-only person can still edit (the app hides
the tools, the rules do not stop a direct write) and the old sharedWith
escalation stays open. Ran 26/26 in the emulator. One paste of the current
file carries every outstanding entry below as well.

**SUPERSEDED 29 Sept 2026 (evening) by "No republish outstanding as of 29 Sept
2026 (evening) — the QA-read rules are LIVE" above; the text below is kept as it
was.** Ammar reportedly published `isQaRead()` and the uid pin from the repo file
(reported, not checkable from a session); the live probe of 29 Sept behaves as
those rules describe (behaviour only — "QA debug access"); the Auth account
exists and signs in (same section); and the branch is no longer unmerged —
verified 30 Sept: `dc98484`, `b680d0b`, `b1872f4` and `08b530a` are ancestors of
`origin/main`, and no `qa-access*` remote branch exists (`git ls-remote --heads
origin 'qa-access*'`, `git branch -r`). *Was:*

**OUTSTANDING (26 Sept 2026, evening; extended 29 Sept 2026): the QA identity**
(`dc98484`, `isQa()` / `authed()` / the QA fences — see "The QA identity" in
`BOARD.md`, and `QA_ACCESS.md` for the rest). `signedIn()` EXCLUDES
`claude@groovy.op` for writes. **29 Sept 2026 (branch `qa-access-v2`,
unmerged): QA READS EVERYTHING** — `isQaRead()` is OR'd into all 91 read
rules, role-gated and owner-only included; the credential collections keep
no match block; `database.rules.json` is unchanged. **And main's
notification fence had a hole** (`forUser:'claude'` + `forRole:'owner'`
reached every owner's bell) — `qaOwnNotice()` closes it. The published
ruleset (`md5 b68fc9fe…`, `430fc28`) has NONE of this, and ~~whether the Auth
account exists is unknown~~ *(SUPERSEDED 29 Sept 2026: it exists and signs in — "QA debug access")*: see `QA_ACCESS.md` §1 for the Console check and §5
for the rollout and rollback. **Publish before anything signs in as that
account.**

**PUBLISHED 26 Sept 2026, was outstanding (session 2): The Board's lock
rule** (`tbLockOk()`, `board_items` update). The old clause let a member on
a locked item re-point `lockedBy` at themselves (or set `locked:false`) and
then move the date, and refused a non-owner locker their own unlock --
found by running the Board rules in the emulator for the first time
(`tests/rules-emulator-board.js`, 39/39 after; the old rule fails 3). One
paste of the current file carries this AND every outstanding entry below.
**The Board's phase-1 rules (`board_*`) are in the same file; if they were
never published, the Board shows "could not read" to all five of its
users, and it is their landing page.**

**PUBLISHED 26 Sept 2026, was outstanding (later): the warehouse handover,
and its review round.** `wh_sales` read now includes `isStoreAccounts()`,
and a new update clause lets Umair mark a pay-later bill collected. Until
the Console has it, Raees's ledger shows "Warehouse sales could not be
read" and Umair's *Mark collected* is refused. **The review round changed
the file again** (`whSaleValid` checks the date, a collection is set only
on an uncollected bill, `whConfValid` on `acct_entries` create) — publish
the NEWEST file; an older paste is missing those. **The same paste carries Raees's edit rights below
if that one was not published yet.**

**PUBLISHED 26 Sept 2026, was outstanding: Raees's edit rights.**
`acct_entries` update now splits into `acctControl()` / `acctReview()` /
`acctOwnEdit()` (see Store Accounts, "Raees can EDIT his own entries").
Until the Console has it, Raees's **Edit…** is refused with "Missing or
insufficient permissions" — and the old ruleset still lets him clear a
review flag through the control list. Ran 77/77 in the emulator. **If the
25 Sept republish below was never done, this one paste carries it too.**

**PUBLISHED 26 Sept 2026, was outstanding (25 Sept 2026):** `isAcctSuper()` now lists
`afnan@groovy.op` AND `ammar@groovy.op` (it was Afnan alone). Until the
Console has it, Ammar sees the Store Accounts admin buttons (Edit / Delete
an entry, Delete vendor, Reopen, Reset) but every one of their writes is
refused with "Missing or insufficient permissions". **Then, the same day,
`isWhSales()` and `match /wh_sales/{orderNo}` (warehouse sales) were
added** — until they are published, Umair's Accounts section shows its
"could not be read" card and every save is refused. **The `wh_sales` block
changed AGAIN the same day** (the review round: `whSaleValid()`, recording
a bill again over a void, and the who-bindings) — so a paste of the file
taken BEFORE that commit is missing them; the newest file is the one to
publish. One paste carries all three. It was run in the Firestore
emulator (`tests/rules-emulator.js`, 32/32) before it was handed over.

**No republish outstanding as of 23 Sept 2026 (evening).** Afnan
confirmed ("rules pushed") from the repo file at
`md5 8b9db4a06a677f3bd022044b75ed5145` — `git log --oneline -1 --
firestore.rules` is `b084a47`: a new `isAcctSuper()` (`afnan@groovy.op`
alone) and, gated on it, `acct_entries` update without the field
allow-list plus delete, `acct_closes` delete and `acct_vendors` delete —
the Store Accounts correction tools (Edit / Delete on an entry, Reopen and
Reset on Review & close). Nothing else in the file moved. The Console's
acceptance was reported by the human; it could not be checked from a
session. If an admin action is still refused after this, check the
signed-in Auth email is exactly `afnan@groovy.op` before reopening the
code. This supersedes the afternoon entry below.

**No republish outstanding as of 23 Sept 2026 (afternoon).** Afnan
confirmed ("published") from the repo file at
`md5 d2683e26b4199e8637e57f339edf7e8e` — `git log --oneline -1 --
firestore.rules` is `714166a`: `acct_settings` went from `allow write: if
isOwner()` to a field-limited create/update for `isStoreAccounts()` (only
`categories, updatedAt, updatedBy`), so Raees's "+ New category…" now
saves the list. The Console's acceptance was reported by the human; it
could not be checked from a session. This supersedes the morning entry
below.

**No republish outstanding as of 23 Sept 2026 (morning).** Afnan confirmed
("published") from the repo file at `md5 fdd5c186a696f66f30120436f356e7af`
— `git log --oneline -1 -- firestore.rules` is `48fca7e` (Store Accounts:
`acct_entries`, `acct_vendors`, `acct_meter_logs`, `acct_settings`,
`acct_closes`, `isStoreAccounts()`; the six `store_cash_*` blocks went from
open write to owner-only). The Console's acceptance was reported by the
human; it could not be checked from a session. If a Store Accounts write
is still refused after this, that is new evidence — check Raees's Auth
email is exactly `raees@groovy.op` before reopening the code.

**Known mismatch, deliberately parked** (Afnan: "leave daniyals ituation for
rn"): `isContentOpsLead()` lists `daniyal@groovy.op`, while this file
records Daniyal's login as `daniyaltufail59@gmail.com` — the one account on
a real inbox rather than `@groovy.op`. If that is right, his Marketing reads
are denied despite the republish, and the Creator Database shows its rules
error card. It is Ammar's file: raise it, do not edit it.

**Corroborated live, same day: Save measurements on a block failed with
"Missing or insufficient permissions."** for Afnan (an owner), screenshot
in-session. Read from the code before answering: `window.ptnSaveGrid`
writes only `{grid, gridUpdatedAt, updatedAt, updatedBy}` to
`patterns/{id}` via a plain `updateDoc` — it never touches `code` or
`createdAt` — and the repo's `patterns/{id}` **update** rule
(`isPatternAdmin() && code unchanged && createdAt unchanged`) is
**byte-identical from the M2 commit (`db8aefd`) through M6 (`af132bc`,
current)** — checked with `git show <rev>:firestore.rules`, not assumed.
So the repo rules already permit this exact write for an owner; a live
`PERMISSION_DENIED` on it is not explained by anything in this file or in
`js/patterns.js`. It matches exactly what a stale/never-fully-published
ruleset would produce, and is consistent with — not proof of — the
outstanding-republish note above. **Not verified from this sandbox**: what
the live Console rules actually contain (~~`*.firebaseio.com` is
unreachable here~~ *SUPERSEDED 29 Sept 2026: that host answers — and it is the RTDB host, not the
Firestore rules; the rules TEXT is still not readable from a session, but the QA account can
probe how the live rules answer*) — only Afnan republishing and retrying can confirm it.
If "Missing or insufficient permissions" is reported again on ANY Pattern
Hub write after a fresh republish, treat that as new evidence and reopen
the code, not just the rules.

**Republished a third time by Ammar on 16 Sept 2026, after PRs #65/#66**
(reported in-session), from the repo file at
`md5 d6fb1e99e99cf9575e275f973c68f47e` — `git log --oneline -1 --
firestore.rules` is `5bd5494` (Marketing M4: `discount_codes`, the
dispatch code-link guard). **No republish is outstanding as of that
commit**; this supersedes the two entries below.

**Republished again by Ammar on 16 Sept 2026, after PR #63** (reported
in-session), from the repo file at `md5 1910baa80876acfebd09d46b68e7d8e3` —
`git log --oneline -1 -- firestore.rules` is `d9a488c` (Marketing M7: the
blank dispatch status). **No republish is outstanding as of that commit.**

**Republished by Ammar on 16 Sept 2026** (reported in-session, after PR
#61), from the repo file at `md5 5211506e56a03d345ba061be46ea6a20` —
`git log --oneline -1 -- firestore.rules` is `60f8ccb`. That one paste
covered everything that had been waiting: the Mood Boards Trash
(`71b4acb`) and Marketing M1–M3 (`creators`, `creator_handles`,
`scoring_config`, `dispatches`, `paid_pr_requests`, `isContentOpsLead()`
with `daniyal@groovy.op`, `isPaidPRApprover()`). **No republish is
outstanding as of that commit** — superseded by the `d9a488c` publish
above; check against that one. The Console's acceptance was
reported by the human; it could not be checked from a session.

**Keep updating both in lockstep**, per the comment at the top of
`firestore.rules` itself. **The trigger to ask for a republish is a change
to `firestore.rules` in the repo — check `git log -- firestore.rules`
against the last republish recorded here rather than assuming either way.**
`tests/invariants.test.js` catches the related mistake (a collection the
client queries with no `match` block at all) but it cannot know what the
Console currently holds; only the human can confirm that.

**Closed in the repo 17 Dec 2026 (Ammar approved), NOT yet republished:** `employees` and
`payslips` reads were `signedIn() && !isFulfil()`. They are now owners and managers
(`isOM()`, the same four people who read `payroll_runs`), QA (unchanged), and a person's
OWN record or slips: an employee doc is theirs when its `username` is their email local
part (`empIsMine`) or its id equals the `empId` claim a sign-up account carries; a payslip
is theirs when its `employeeId` equals that claim or that employee doc's username is
theirs (`psReadOwn`, one `get()`). Umair (fulfilment) stays refused. The client asks for
its own rows only (`_hrmReadsAll`, `_hrmReadOwnEmployees`, `_hrmOwnSlipsQuery` in
js/hrm.js; rules are not filters). **Publish order: deploy the client first, wait for the
service worker to roll over, THEN republish the rules**; the other order makes every
non-owner's whole-collection read fail. `tests/rules-emulator-employees.js` runs it.
Open: a fingerprint (passkey) sign-in token probably has no email claim, so such a person
cannot prove "own" by username (hypothesis, unverified).

**Unauthenticated access, write safety and the rules matrix (17 Dec 2026).** `tests/rules-emulator-unauth.js` parses every `match` block (148 collections and sub-collections) of origin/main's rules and the branch's and tries get, list, create, update, delete as a signed-out client: no collection allows any of the five on either ruleset (positive control: an owner passes on `products`); `database.rules.json` (attendance read `auth != null`, write false) also denies a signed-out read and write in the RTDB emulator. `tests/rules-matrix.js` regenerates `docs/auth/rules-matrix.md` (the read/write matrix per role, a worker special-probe table, and where the pay/PII fields and roles live, from `docs/auth/rules-matrix-appendix.md`); re-run and commit it whenever `firestore.rules` changes. `tests/rules-emulator-writesafety.js` proves a sign-up (worker) account cannot write its own employee record, user_accounts, payslips or signup_requests, and that a forged `role` claim gains nothing (rules read only the `email` and `empId` claims). Known open gaps, not fixed (they need app changes): `hrm_notifications` is readable, editable and deletable by every signed-in account (the bell reads the whole collection, `js/hrm.js:4239`) and its rows carry advance and loan amounts; `products`, `activity` and about 25 other operational collections are open-write to any signed-in account; `acct_*`, `store_cash_*` and `printing_billing` are readable by any signed-in account. Probe helper: `tests/rules-probe-lib.js`.

## Project Denim v2 Phase 5 rules (18 Dec 2026, branch `denim-v2-phase5`): LIVE since 19 Dec 2026 12:39:42 UTC (see the end of this file)

`firestore.rules` gained `isDenimOwner()` (afnan, ammar), `isDenimPartner()` (returns false until Phase 6), `isDenimReader()`, `pdpAmtOk()`, and the blocks `project_denim_payments`, `project_denim_cost_proposals` (+ `events`), `project_denim_intake` (read-only). Nothing else changed (the existing denim blocks and `project_denim_settings/main` are as before). Publish from the repo file in the Firebase Console (Firestore, Rules), never a local copy. Until then the Ledger and Costs tabs show "This needs the Firestore rules update" and write nothing. Emulator run (Java + firebase-tools 13): `tests/rules-emulator-denim.js` 147 passed, 0 failed against the repo file (this checks the file, not what the Console holds).

### Project Denim Phase 10: `project_denim_intake` rules (Dec 2026) - LIVE since 19 Dec 2026 12:39:42 UTC
`project_denim_intake` is no longer read-only: owners (`isDenimOwner()`) may create a batch document (id `^[0-9]{13}-[a-z0-9]{4}$`, ten fixed keys, `qty` int >= 1, `rows` list 1..1500 with `rowCount` equal, status `posted`, `by` = caller) and may move it posted -> void once (void keys only, reason >= 3 chars); delete never. Rules cannot loop over `rows`, so `qty` = sum of rows is enforced by the app only. Until republished, the Supplied tab shows "This needs the Firestore rules update" and writes nothing. Emulator: `tests/rules-emulator-denim.js` 155 passed, 0 failed (checks the repo file, not the Console).

## Denim v2 Phase 7 rules (Dec 2026) - LIVE since 19 Dec 2026 12:39:42 UTC
New blocks `project_denim_threads` (+ `messages`) and `project_denim_chat`, with helpers `pdchMsgOk` / `pdchParentOk`, placed before the Shopify Inventory Intelligence section. Append-only; author forced via `phBy`, role derived from the email, `at` via `pdrAtOk`, hide events owners only. Not yet published: until the owner republishes from the repo file, the chat/comment buttons show "needs the Firestore rules update".

## Project Denim v2 Phase 6 rules (18 Dec 2026, branch `denim-v2-phase6`): LIVE since 19 Dec 2026 12:39:42 UTC

`signedIn()` is now `request.auth != null && !isQa() && !isDenimExternal()` (the four real Babar Enterprise emails: baberb26@gmail.com, takhlique@baberenterprises.biz, accounts@baberenterprises.biz, ahmed@baberenterprises.biz; `denimBy()` binds their `by` fields to the exact email, staff keep `phBy`). New helpers `isDenimExternal()`, real `isDenimPartner()` (babar), `isDenimAccounts()`, `isDenimRestock()`, `isDenimReader()`, `isDenimStockReader()`. New blocks `project_denim_ledger` and `project_denim_stock` (read only, server-written). `project_denim_names` has no match block on purpose (denied to everyone; admin SDK only). Payments create: owner or accounts. `user_profiles` read excludes externals. `database.rules.json` attendance `.read` excludes the same emails: republish it separately in the RTDB Console. Publish rules first, then create the logins. Emulator: `tests/rules-emulator-denim.js` 179 passed, 0 failed.

## Size limit, budget and the PUBLISH PROCEDURE for `firestore.rules` (18-19 Dec 2026)

**Publish procedure (verified from the Console release history, 19 Dec 2026).** Ammar publishes the COMMENT-STRIPPED text (or deploys by CLI), not a commented file.
- Strip the repo file the crude way: `grep -v '^\s*//' firestore.rules | sed 's/^[ \t]*//' | grep -v '^$' > firestore.rules.publish.stripped` (whole-line comments out, leading whitespace trimmed, blank lines dropped; code lines untouched). Compare with the Console's "compare to latest" before publishing.
- The Console rejected a 269,482-byte commented file. The live release "10:24 pm" (18 Dec, starred) is 139,149 bytes / 2,965 content lines, equal to the crude strip of `origin/claude/rules-compact` 5e3ddbe (same bytes and lines: strong evidence, not proof). Per the owner's team (unverified here): live = rules-compact + the `attendance_requests` block (PR #139, `claude/atr-rules` f761e32), deployed by CLI 19 Dec ~07:54 UTC. Reported COMPILED cap: 256,000 bytes (a CLI deploy with --debug showed 284,283 compiled bytes for an over-cap version). The emulator cannot measure compiled size; the stripped source size is only a proxy. Compiled size of the live ruleset: UNVERIFIED. (Cap details verified 19 Dec 2026: see the section at the end of this file.)
- SUPERSEDED 19 Dec 2026: QC M3 (po_qc_entries) AND Denim 6/7 rules ARE live (see the end of this file). The 25-collection write narrowing is not live (bstock_items / bstock_cartons / stock_transfers are `allow write: if signedIn()`).
- THREE sessions edit this file (Afnan's, Ammar's, the QC/M3 one), which is how live and the repo drifted. ONE source of truth is needed: ask Ammar to merge `claude/rules-compact` + `claude/atr-rules` into `main`, and have every branch start from main.

**Merge of 19 Dec 2026 (branch ccr-04503767-u2ty4l).** atr-rules (contains rules-compact; its code is the semantic base) merged first, then origin/main (66f6c38 trimmed comments to 198,138 bytes; its Denim 6/7 and role-module code: 142 added lines, 0 lost), then the M3 `po_qc_entries` block (rqd()/rsd() in the match). On conflicts the code is rules-compact's and the comments are whichever side has them. My two Console type fixes were dropped: rules-compact already has type-safe versions of both. Committed file: 221,480 bytes, 3,774 lines, md5 `ced5f0d30f2df51b3dee484aaaa91a5a`. Stripped publish text (v5): 153,509 bytes, 3,196 lines, md5 `d202a683208a043a147d25418c7c6fee`.

**Budget.** `tests/rules-size.test.js` fails when the COMMENTED repo file is over 245,000 bytes (it is a guard against comment growth, not the Console limit; the Console sees the stripped text). Tests that assert on literal expressions read the rules through `tests/rules-expand.js` (turns rqd()/rsd()/rtk()/strB()/nearMs()/kOnly()/kAll()/dk() back into long form). strB/nearMs are deliberately kept out of the hexit* functions (evaluation-budget risk). `tests/ph-mod-classic.test.js` pins the md5 of this file: add the new md5 to its allow-list on every rules change.
- **The Console compiler is stricter than the emulator.** It refuses a ternary whose branches differ in type (`d.halfDay ? 0.5 : d.dates.size()`, float vs int) and a `let` bound to a map-or-null ternary. Scan new rules for both; text already live compiled.

### Rules deploy of 19 Dec 2026 and publish procedure (CLI) - verified this session
- **QC M3 rules ARE LIVE** on Firestore project groovy-gatepass, deployed 19 Dec 2026 09:38:34 UTC by Firebase CLI from the owner's PC.
- Deployed text = exact previous live text (md5 4319cc50f8aa735f030e7848bc65cf2a, 140,493 B, = crude strip of origin/claude/atr-rules f761e32) + ONLY the 43-line M3 block (qcEntryAtOk, qcEntryCreateOk, qcEntryVoidOk, match /po_qc_entries) inserted before the top-level QC `match /pos/{doc}/history/{row}`. Result 143,169 B, 3,024 lines, md5 26d154e6d9d8d7be77268be924bc47ee. Live ruleset re-fetched via the Firebase Rules API matched that md5.
- Emulator before deploy on that exact file: qc-m3 64/0, ma 365/0, hrm-leave 97/0.
- **(SUPERSEDED: Denim 6/7 went live at 12:39:42 UTC, see the Denim release below.)** The full merge (live + Denim + M3; committed rules 225483f 221,480 B; stripped 153,509 B md5 d202a683208a043a147d25418c7c6fee) was REJECTED at release time: "Total size of compiled executables must be smaller than 256000 bytes (actual: 272411 bytes)".
- **Real limit:** 256,000 B COMPILED executables, enforced when the release is created. Console reports only "unknown error"; CLI prints it with `--debug`. The CLI's 409 "release already exists" afterwards is a side effect of its fallback (POST after a failed PATCH). The emulator cannot measure compiled size. The earlier "262,144 source bytes" figure is wrong.
- **Next for Denim:** DONE, see the Denim release below.
- **Procedure (from the PC with `firebase login`; afnanbit2 account has projects groovy-gatepass, groovy-po-order, production-order-groovy):**
  1. Build the deploy file = crude strip (`grep -v '^\s*//' | sed 's/^[ \t]*//' | grep -v '^$'`) of the committed repo rules.
  2. FIRST fetch the current live text via the Firebase Rules API (releases/cloud.firestore -> rulesets); keep it as a named rollback file.
  3. Deploy: `npx -y firebase-tools@latest deploy --only firestore:rules --project groovy-gatepass --debug`.
  4. Re-fetch and compare md5.
- On that PC Avast re-signs HTTPS: gcloud (bundled Python) needs a CA bundle containing the Avast root. Helper scripts fetch-live-rules.js / build-m3-only.js live in the PC folder `grvy-rules-deploy`, not in the repo.
- **(SUPERSEDED 19 Dec 12:39 UTC: the repo file is now the source of the live text, see below.)** Earlier the live ruleset was origin/claude/atr-rules stripped (+M3). Three sessions edit rules; ask Ammar to merge claude/rules-compact and claude/atr-rules into main so the repo is the single source. Ammar's note: Afnan's Claude now owns rules publishing.
- **Still TODO:** (a) deploy firestore.indexes.json (composite index po_qc_entries poId + at) before/with the M3 client code; (b) M3 client code (js/qc-write.js etc.) is only on branch ccr-04503767-u2ty4l, not on main, so not on Netlify; (c) DONE (Denim live); (d) 25-collection write narrowing (bstock_items, bstock_cartons, stock_transfers etc.) not live; (e) DONE (`!isFulfil()` removed, HRM release 11:51 UTC).

### HRM release, 2026-12-19 11:51 UTC (CLI deploy to groovy-gatepass)
- Live md5 `412df9cb0300e38d946f69bafbca87a4`, 143,636 B (at that time the live file was not yet the repo file). Rollback files: `ROLLBACK-live-hrm-pre-edit-26d154e6.rules` (live before this edit) and `ROLLBACK-live-1151utc-412df9cb.rules` (live after).
- `!isFulfil()` removed from `empReadOwn()` and `psReadOwn()`: umair@groovy.op reads his OWN employee and payslip doc (never another person's, and no unfiltered list). `employee_private` (`privMine`) still refuses him.
- `srqCreateOk` accepts shift `custom` (`customStart` / `customEnd` as HH:MM with end after start, `customLunch` 45 or 60; non-custom shifts must carry them empty or absent), an optional `scope` of `person` or `department`, and empty `fromDate` / `toDate` only for department scope.
- The same behaviour is in the repo `firestore.rules` since the Denim release below. Tests: `tests/rules-emulator-employees.js` (own record / slip readable, others refused) and `tests/rules-emulator-hrm-portal.js` (custom-shift cases).

### Denim release, 2026-12-19 12:39:42 UTC (CLI deploy to groovy-gatepass): Denim 6/7 + QC M3 + HRM, LIVE
- Live md5 `49f2f7da75aecee977c3f710668b76d4`, 141,467 B, 3,095 lines: live + Denim, compacted. The repo `firestore.rules` is now a short `//` header plus this text byte-exact, so the crude strip of the repo file (`grep -v '^\s*//' | sed 's/^[ \t]*//' | grep -v '^$'`) has the same md5. The repo file is the source of the live ruleset again.
- Release history today: QC M3 09:38:34 UTC (md5 26d154e6...), HRM 11:51 UTC (md5 412df9cb0300e38d946f69bafbca87a4, 143,636 B), Denim 12:39:42 UTC (md5 49f2f7da...). Rollback files in `grvy-rules-deploy` on Afnan's PC: `ROLLBACK-live-hrm-pre-edit-26d154e6.rules`, `ROLLBACK-live-1151utc-412df9cb.rules`, `ROLLBACK-live-1239utc-49f2f7da-denim.rules`.
- **The 256,000 B cap tracks COMPILED size, which is roughly the AST node count of the ruleset, NOT the source text.** Live is 18,536 nodes; the rejected v5 was 19,963 nodes = 272,411 B. Moving helpers between places does not shrink it. What did shrink it: dropping `allow ...: if false;` lines that never grant (default deny already covers them), and collapsing repeated checks into helpers (`qin`, `ruid`, `kEq`, `dko`, `strM`, `intB`, `numB`). Live is at the cap, so every new rule must be paid for by removing something.
- Procedure: fetch live (Firebase Rules API), keep it as a named rollback file, strip the repo file the crude way, deploy from the STRIPPED file with `--debug`, re-fetch and compare md5.
- Tests that read the file: `tests/rules-expand.js` still expands the helpers for the unit suite; `tests/ph-mod-classic.test.js` pins the md5 of the stripped Denim-free text (allow-list updated); `tests/rules-emulator-employee-private.js` splices the proposed block by the unindented `match /employees/{doc} {` line now that the banner comments are gone.


## Rules diet (21 Dec 2026): candidate AB built, proven, NOT DEPLOYED (branch ccr-04503767-u2ty4l)
**SUPERSEDED the same day: that build was on the old live text 49f2f7da and would delete Ammar's 20 Dec rules. Use the REBASED section at the end of this file (live 9c24dd5c); the method below is still the description of tiers A and B.**
Goal: free compiled-size headroom (live 49f2f7da is at the 256,000 B cap) with changes that provably do not change who can do what. The owner approved the diet but NOT a publish: a human-approved deploy comes later. Scope: tier A and tier B only. NOT applied: merging identical blocks (`match /{c}/{doc}`), thinning shape validation (behaviour changes, owner decisions not given) and deleting the two dead blocks `store_cash_floats` / `store_cash_snapshots` (12 nodes; deleting them removes read access for staff and write access for owners even though no code uses them, so it is not behaviour-equivalent; left in, flagged).
- **A** = every all-string list literal with 2+ items made of `[A-Za-z0-9_@.- ]` becomes `sp('a,b,c')`, with one new helper `function sp(s) { return s.split(','); }`. 332 lists, 2,093 items. Stay literal: six multi-item lists (an empty-string item or a character outside the set), FIVE simple lists that live writes with `', '` (`['get', 'list']`, `['draft', 'ready']`, `['P4', 'P5']`, the Faizan/Haris pair, the four sharing keys) because unit tests match their exact text, and the 38 one-item lists (no saving). `sp` always expands back to the comma form without a space, which is what the 332 converted lists used.
- **B** = 15 new service-scope helpers, each body being exactly the expression it replaces: `nul(d,k)` (`d.get(k, null) == null`), `rqNul(k)`, `rqNum(k)`, `gInt(d,k)`, `gNum(d,k)`, `szB(v,lo,hi)` (`v.size() >= lo && v.size() <= hi`), `dkOnly(a,b,l)` (`dk(a,b).hasOnly(l)`), `rqOnly(l)` (`kOnly(rqd(), l)`), `revInc(d,r)` (`d.rev == r.rev + 1`), `stIn(r,l)` (`r.status in l`), `signedEmailIn(l)` (`signedIn() && userEmail() in l`), `emUser()` (`userEmail().split('@')[0]`), `rqVoid()` (`rqd().status == 'void'`), `lsM(v,hi)` (`v is list && v.size() <= hi`), `dateStr(v)` (ISO date regex). Nothing inside `hexit*` functions is rewritten (evaluation-budget caution, as for strB/nearMs). Tried and dropped as net-zero: `rsActive`, `lockedByMe`, `whOrdStr`.
- **Candidates** (stripped text = the deploy file; all three are on the branch in `rules-candidates/`):

| candidate | file | md5 | bytes | lines | AST nodes | vs live 18,536 |
|---|---|---|---|---|---|---|
| live (pre-diet) | rollback file `ROLLBACK-live-1239utc-49f2f7da-denim.rules` on the PC | `49f2f7da75aecee977c3f710668b76d4` | 141,467 | 3,094 | 18,536 | 0 |
| A | `rules-candidates/diet-A.rules` | `22863c7ffc53e4e6136608add796bcf2` | 138,636 | 3,082 | 16,780 | -1,756 (-9.47%) |
| AB | `rules-candidates/diet-AB.rules` (= the repo `firestore.rules` minus its header) | `48cc8810732121a6732ce0c640dfaab5` | 136,984 | 3,097 | 16,342 | -2,194 (-11.84%) |
| B only (no sp) | `rules-candidates/diet-B.rules` | `5e381f4159f30f260494db0c3ed58fb2` | 139,815 | 3,109 | 18,098 | -438 (-2.36%) |

- **Proof (verified, this session).** (1) Inlining checker `check.js`: live vs A (with `sp()` expanded back to list literals), live vs AB (expanded), live vs B, and A vs AB: "EQUIVALENT: all 166 match paths / 411 allows identical after full inlining", 0 unproven. (2) Scope lint: 0 violations on all three. (3) Every one of the 332 conversions is checked by script: the item list equals the split of the joined string, and expanding all `sp()` back reproduces live (list-normalised). (4) Emulator identity probe: 1,493 generated blocks (`==`, `size`, `toSet`, `hasOnly`, `hasAll`, `concat`, `in`, each index) for each of the 332 real lists as the rules engine evaluates them, 1,493/1,493 as expected, plus a mutated list that is correctly refused (negative control) and the 15-case probe for non-string operands, `diff().affectedKeys().hasOnly`, etc. (5) Emulator suites on AB against the live baselines: see the table below. (6) The unit suite reads the rules through `tests/rules-expand.js`, which now expands `sp()` and all 15 helpers; `expand(AB)` equals `expand(live)` after whitespace normalisation (the 7 multi-line lists in live are written on one line in AB).
- **Emulator suites on the final AB text, one at a time, against the live text** (live baselines from the earlier runs of 19-21 Dec and the 21 Dec unit run; `-` = no change):

| suite | AB result | baseline |
|---|---|---|
| denim / ma / qc-m3 / writesafety / signup | 214/0, 365/0, 64/0, 52/0, 84/0 | same |
| hrm-portal / hrm-leave / hrm-corrections / hrm-exit / hrm-ot / hrm-excuse | 350/0, 97/0, 106/0, 95/0, 78/0, 54/0 | same (hrm-excuse failed once, 53/1, in a first AB run under heavy load; the failing case is a `nearMs` 5-minute clock window; 3 reruns on AB and 1 on live gave 54/0) |
| employees / employees-hardening / employee-private | 63/0, 121/0, 40/0 | same |
| poflow / gatepass (includes gatepass-b) | 147/0, 189/0 | same (needed the two test edits below: two text assertions read key lists out of the rules text) |
| returns / store-hardening / board / boards | 74/0, 141/0, 100/0, 26/0 | same |
| ph / qc / qa | 200/1, 155/8, 864/1 | same counts AND the same failing case names as the live runs |
| hrm (3 slices by T_ONLY) | 445/1 + 223/0 + 279/5 = 947/6 | same counts and same failing case names as the live baseline |
| `tests/rules-differential.js` from main (6a981cd; not on this branch), live vs AB, every path x identity x op | 0 mismatches over 49,880 checks (29 identities x 10 ops, 172 path slots in 6 chunks because one single run died of heap exhaustion) | 0 required |
| unit suite `node tests/run.js` | 21 failed / 38,047 passed | live: 21 failed / 38,047 passed, the identical 21 failing lines (all pre-existing, none about rules) |

- **Max helper call depth** 7 (live) -> 8 (AB); fully inlined size of every allow is unchanged (the checker proves identical inlined text), so the evaluation-budget proxy does not grow. The documented runtime limit on call depth is 20 (hypothesis, from the Firebase docs, not tested here).
- **Not verified here (hypotheses):** (a) the production compiler (CLI/Console) accepts `sp` and the helpers: the emulator compiler is looser on types; the existing live text compiled, and nothing new is a type construct beyond `String.split` and plain pure functions, but only a real deploy proves it. (b) The compiled byte count. Estimates from the single known point (19,963 nodes = 272,411 B): model N (bytes proportional to nodes, 13.646 B/node) gives AB ~223,000 B, A ~229,000 B, B ~247,000 B (live ~252,900 B); model S (9.71 B/node + identifier bytes + string bytes) gives AB ~231,000 B, A ~236,300 B, B ~245,600 B (live ~250,900 B). Both models are fits through ONE observed point (19,963 nodes = 272,411 B) with at least +-3% uncertainty. To measure instead of guess, from the PC (read-only): GET `https://firebaserules.googleapis.com/v1/projects/groovy-gatepass/releases/cloud.firestore:getExecutable?executableVersion=FIREBASE_RULES_EXECUTABLE_V2` (hypothesis: the API exists and the decoded `executable` length is the capped figure) on the live release before and after the deploy.
- **Deploy procedure (owner approves first).** On the PC, same as the CLI procedure above: (1) fetch live via the Rules API, confirm md5 `49f2f7da75aecee977c3f710668b76d4` (if different, STOP: someone else published); keep it as the rollback file `ROLLBACK-live-1239utc-49f2f7da-denim.rules` (already on the PC) or a fresh `ROLLBACK-live-<utc>-49f2f7da-prediet.rules`. (2) Fetch `rules-candidates/diet-AB.rules` from the branch, confirm its md5 `48cc8810732121a6732ce0c640dfaab5`, deploy it with `npx -y firebase-tools@latest deploy --only firestore:rules --project groovy-gatepass --debug`, re-fetch and compare md5. **Fallback order: AB -> A -> B-only.** If the CLI rejects AB with a compile/type error, deploy `diet-A.rules` (md5 `22863c7ffc53e4e6136608add796bcf2`); if A is rejected for a type error in `sp`, deploy `diet-B.rules` (md5 `5e381f41...`, no `sp`). A size rejection is not expected (every candidate has fewer nodes than live); if one happens, record the "actual:" figure (a second calibration point). (3) Smoke test straight after (owner + one staff account + the QA account): open a PO, a gate pass, an HRM leave request, Master Accounts, Denim returns; the QA account stays read-only. Any refusal that worked before = roll back at once by deploying the rollback file (same command). (4) Afterwards record the measured compiled size and replace the "NOT DEPLOYED" status in the `firestore.rules` header.
- **Tests changed for the diet:** `tests/rules-expand.js` (expands `sp` and the 15 helpers, balanced-paren scan), `tests/rules-emulator-poflow.js` and `tests/rules-emulator-gatepass-b.js` (their text assertions read the expanded text), `tests/ph-mod-classic.test.js` (md5 of the committed file added to the allow-list). Rules that change later must keep any new list-reading test going through `rules-expand`.
- **This repo file is built from LIVE (49f2f7da), not from origin/main.** main's leave-v2 rules (`hrm_policy_public`, `leave_adjustments`, ~+310 nodes) and its other drift are not ported; see the planner's notes on main being neither publishable nor a superset of live.

### Publishing protocol (both sessions)
- Both Claude sessions (Afnan's and Ammar's) may publish `firestore.rules`. The binding procedure, pre-publish checks and the LIVE LEDGER are in `docs/claude/rules-publish-protocol.md`.
- Soft-lock lines (`PUBLISHING: ...`) live in the "LIVE LEDGER / lock" section of `NOTES.md`. Read the protocol before any rules publish; older procedure text above is history.


## Rules diet REBASED on live 9c24dd5c (21 Dec 2026): candidates AB / A / B, NOT DEPLOYED
- **What changed live since the first diet.** Ammar (his session) published at 2026-12-20 14:43:51 UTC: md5 `9c24dd5c6b95a706da7cd5ac7b405ef3`, 143,733 B, 3,131 lines, **18,916 AST nodes** (49f2f7da was 18,536). Verified by diff against 49f2f7da: new blocks `hrm_policy_public` (`hppOk`), `hrm_public`, `leave_adjustments` (`hladjOk`); new helpers `qom()` (= `isQaRead() || isOM()`) and `qdn()` (= `isQaRead() || isDenimReader()`) replacing repeated patterns; `anApproved()` is now just `signedIn()`; job-opening helpers (`joChOk`, `joChsOk`, `joSal`) reshaped; the `signup_requests` `allow write: if false` block removed (default deny is unchanged). Denim, `po_qc_entries` and the HRM edits are still present. The live text is in the repo as `rules-candidates/live-1443utc-9c24dd5c.rules` (byte-exact copy of `LIVE-1443utc-20dec-9c24dd5c.rules` from the owner's PC; no commit in any origin branch had it).
- **The first diet (c9ba1a9, md5 48cc8810...) must NOT be deployed**: it was built on 49f2f7da and would silently delete Ammar's blocks and helpers.
- **Rebuilt** with the same scripts, now in `tools/rules/` (tierA.js, tierB.js; helper set unchanged: 15 helpers, `rsActive`/`lockedByMe`/`whOrdStr` left off with `OFF=`): `sp()` for 333 string lists (2,124 items, the new blocks included), 15 helpers. `qom`/`qdn` already exist and are untouched (no duplicate, no conflict). Ammar's text uses a tighter style (`a&&b`, `(l,n)`), so a few of his one-off checks are not matched by the helper patterns; nothing was forced.
- **Candidates** (stripped text = the deploy file; files in `rules-candidates/`):

| candidate | file | md5 | bytes | lines | AST nodes | vs live 18,916 |
|---|---|---|---|---|---|---|
| live 9c24dd5c | `live-1443utc-9c24dd5c.rules` | `9c24dd5c6b95a706da7cd5ac7b405ef3` | 143,733 | 3,131 | 18,916 | 0 |
| A | `diet-A.rules` | `1a17f2e28e6c916d0b4d6800387211a3` | 140,844 | 3,119 | 17,130 | -1,786 (-9.44%) |
| AB | `diet-AB.rules` (= repo `firestore.rules` minus its header) | `426a09c06190df2907756adc586f7481` | 139,201 | 3,134 | 16,696 | -2,220 (-11.74%) |
| B only (no sp) | `diet-B.rules` | `f2ade2b9b44dbe30d05071cd29c7b82e` | 142,090 | 3,146 | 18,482 | -434 (-2.29%) |

  Repo `firestore.rules` = comment header + AB (committed-file md5 `b4c3877b0cd08e5fe4fda2cd49b1adad`).
- **Proofs (verified this session, `tools/rules/`).** Inlining checker `chk/check.js`: live vs A (sp expanded by `unsp.js`), live vs AB (expanded), live vs B, A vs AB: each "EQUIVALENT: all 168 match paths / 416 allows identical after full inlining", 0 unproven, 0 semantically-rewritten functions. Scope lint 0 violations on A, AB, B (2,896 / 2,970 / 2,637 call sites). `listproof.js`: 333 conversions, 0 bad, expanding all `sp()` back reproduces live list-normalised. Emulator identity probe of all 333 lists (1,501 blocks): 1,501/1,501 as expected, 0 unexpected, and the mutated-list negative control is refused (block 5_a). Max helper call depth 7 (live) -> 8 (AB), same fully-inlined allows.
- **Emulator suites, one at a time, on the new live text (baseline) and AB** (tree = branch tests with the candidate as `firestore.rules`; main's three leave suites taken from origin/main c50bc13 with main's `js/hrm-leave.js` as `hrm-leave-main.js`):

| suite | live 9c24dd5c | AB |
|---|---|---|
| poflow / gatepass / denim / qc-m3 / ma / writesafety / signup | 147/0, 189/0, 214/0, 64/0, 365/0, 52/0, 84/0 | identical |
| hrm-leave (branch) / hrm-leave (main) / leave-v2 (main) / leave-mirror (main) | 97/0, 94/0, 32/0, 35/0 | identical |
| hrm-corrections / hrm-exit / hrm-ot / hrm-excuse | 106/0, 95/0, 78/0, 54/0 | identical |
| employees / employees-hardening / employee-private / returns / store-hardening / board / boards | 63/0, 121/0, 40/0, 74/0, 141/0, 100/0, 26/0 | identical |
| hrm-portal | 345/5 | 345/5, same 5 failing cases |
| ph / qc | 200/1, 155/8 | same counts, same failing case names |
| hrm (3 slices by T_ONLY) | 442/0 + 223/0 + 278/4 = 943/4 | same, same 4 failing names |
| qa | 876/1 (the one case `zero differences across 16500 ... cells for 22 non-QA personas`, a comparison against a 17 Dec ruleset) | 876/1 |
| unauth | report only, anonymous access allowed on 0 collections | same |
| differential (`tests/rules-differential.js`, live vs AB, every path x identity x op) | | 0 mismatches over 50,460 checks (29 identities x 10 ops, 174 path slots in 6 chunks) |
| A and B (subset: denim, ma, qc-m3, signup, hrm-leave x2, leave-v2, leave-mirror, poflow, gatepass, hrm-portal) | | A and B each: every listed suite equal to the live row (denim 214/0, ma 365/0, qc-m3 64/0, signup 84/0, hrm-leave 97/0 and main 94/0, leave-v2 32, leave-mirror 35, poflow 147/0, gatepass 189/0, hrm-portal 345/5 same cases). Not run on A/B: the other suites (the checker proves A, B and AB equal to live) |

- **The failing cases are baseline failures of the LIVE text, not of the diet** (identical names on live and AB): hrm-portal `announcements: unapproved sign-in (no claims) reads nothing`, `reads: an unapproved sign-in and anonymous cannot create or read a marker` (live `anApproved()` is now `signedIn()`: any signed-in account passes it; the old tests expect the role claim: a behaviour change in the live 9c24dd5c for the owner of that change to confirm), `openings: owner create refused when a missing key (no salaryMax)` / `... published with no salary` (the new `joSal`), `shift_requests: department scope may have empty dates ...`. The branch tests are older than Ammar's 20 Dec rules, so these were not updated here.
- **Unit suite `node tests/run.js`** on the same trees (no `.git` in the scratch trees, so about 34 pre-existing failures that call git; the set is compared, not the count): live 27 failed / 37,929 passed, AB 27 failed / 37,929 passed, the identical 27 failing lines (git-dependent suites, the overlay file `hrm-leave-main.js`, stylesheet-order guards, the md5 allow-list of ph-mod-classic for a header-less file: none is a rules result). `tests/rules-expand.js` now also expands `qom()` and `qdn()` (otherwise text guards in hrm-corrections, hrm-exit, overtime, early-out, qa-read-guard, ph-data, denim-chat/intake fail on the live text itself).
- **Size.** Calibration is still ONE rejected point (19,963 nodes = 272,411 B) plus one accepted point: live 9c24dd5c (18,916 nodes) was accepted, so its compiled size is under 256,000 B and bytes per node is at most 13.53 for that text (verified only that the release exists; the exact compiled size was not read). That contradicts the old linear model (13.646 B/node would give 258,100 B for live), so the earlier byte estimates are void. If compiled size is proportional to nodes (hypothesis), AB is at most about 226,000 B, A at most about 231,800 B, B at most about 250,100 B. Not measured; the Rules API / `--debug` output of a real deploy will say.
- **Not verified (hypotheses):** the production compiler accepts `sp` and the helpers (the emulator is looser on types); compiled byte count; evaluation-budget behaviour in production (call depth 8 vs documented limit 20, not tested).
- **Deploy procedure and order.** Follow `docs/claude/rules-publish-protocol.md` (fetch live, md5 must equal `9c24dd5c6b95a706da7cd5ac7b405ef3`, else STOP; soft lock; rollback file). Rollback file on the owner's PC: `LIVE-1443utc-20dec-9c24dd5c.rules` (the text of this live; also `ROLLBACK-firestore.rules`, same bytes). Deploy `rules-candidates/diet-AB.rules` first; if the CLI rejects it with a compile/type error deploy `diet-A.rules`; if `sp` is the problem deploy `diet-B.rules`. Order AB -> A -> B-only. Smoke test straight after (owner + one staff account + the QA account): open a PO, a gate pass, an HRM leave request and a leave adjustment, Master Accounts, Denim returns; any refusal that worked before = roll back at once.
- **Tools** (committed this session): `tools/rules/README.md`.
