# Roles, not names

Access belongs to a **role** a person holds, not to a username. Three separate things: the **person** (the employee record and its id), the
**login** (one Firebase account of one person) and the **role** (a duty, held from a date, until a date or until removed, given by someone for a
reason). Code asks "does this login hold role X" and never names anybody.

Status (step 3): the grant function is **switched off**, so no token carries a code yet. In the app, the server functions and the HR portal every access
check by name reads "on the old list OR holds the role" (step 3, below); as nobody holds a role yet, the old lists still decide everything.
Step 4 adds what the role screens ask of the server (below); each screen has its own switch, off.

**Not done yet (2 Jan 2027, when the stack was merged onto main):**
- `firestore.rules` and `firestore.hrm.rules` in this repo hold **no role text**. Where this page says "as in the rules" or "as `hasRole()`", it means the
  prepared request in `tools/rules/drafts/`, which is not published. Until it is live a role opens a screen whose data the rules still refuse, so no role may be
  given before that. `tests/roles-compare.test.js` says so itself and goes back to the full check once `firestore.rules` holds `hasRole()`; the assertions on the
  rules text in the other suites are main's and change together with the rules.
- The QC Department and the QC data check (`js/qc-dept.js`, `js/qc-datacheck.js`) ask their name lists only. `tests/role-checks-table.js` (`LIST_ONLY`) says what to put back.

## The table: `js/roles-core.js`

The one source. id (long, stored in records), code (three letters, in the token), label, kind, group and hint (for the screens), `one` (one holder at a time), who may grant it, and `grantable`. Read it there; it is
not copied here so it cannot drift. In short:

- An **Owner** (`own`) grants any role. The **Operations Manager** (`opm`) grants floor and department roles, HR Approver and the labels; never
  Owner, Operations Manager, Payroll, Accounts, content or design roles, Partner roles or the extra powers. The **QC Manager** (`qcm`) grants QC
  Checker and Packing Team.
- Nobody grants to themselves, or ends their own role, except an Owner. Only another Owner ends an Owner, and the last one stays.
- Payroll Preparer and Payroll Checker are never one person. No override.
- `kind`: `seat`, `flag` (one extra power, `x..`), `partner` (an outside login), `label`.
- **A label opens nothing and needs no login.** Bundling Worker (`bnd`) and Facilities Staff (`fac`) only say what somebody does. A label is never in a
  token, is false in every access check (`rolHas`, `rolCodes` drops it) and gives no say in the grant tool. Never put one in a check: `rolIsLabel(code)`.
- `grantable:false`: the rules still fence these logins by address. A code on another login would not carry that fence, so the tool refuses them until
  their own step.

Copies are generated: `netlify/lib/hrm-roles.mjs` (ES modules and the edge gate) and `hrm-portal/src/auth/rolesTable.ts` (the portal, with `rolesGive.ts`). After any change:
`cd hrm-portal && npm run gen:roles`, commit the result. CommonJS functions `require('../../js/roles-core.js')`, as `netlify/lib/ma-server.js` does with
`ma-core.js`. `design/policy/policy.js` keeps its own short list for loan approval (it reads the live user document, not the token);
`tests/roles-copies.test.js` ties its names to the codes.

## In the token

Claim `r`: an array of codes, beside the older `role`, `empId`, `k40`. The `role` claim keeps its old meaning. Firebase replaces the whole claim set on a
write, so a login that exists gets its roles only through `mergeRoleClaims` (`netlify/lib/roles-server-core.js`), which keeps every other key.
`tests/roles-server.test.js` fails if any code writes claims another way (a brand-new sign-up login merges them onto `buildClaims`).

Budget: 900 bytes for all claims (Firebase refuses 1000). All codes at once (labels never go in), with the longest sign-up role, a 20-character employee id and a 6-digit
machine id, stay under 250.

**A change reaches the person when their token refreshes: up to about an hour, or at the next sign-in.** Sessions are not revoked. The grant tool itself
does not wait: it reads the caller's roles from the records.

Act-as: the session is the target's login, so it carries the target's roles, never the Owner's. The grant tool refuses it. The look-only test login is
refused too, as caller and as holder.

## In the app: `session.r`

- `session.r` is the array of codes from this login's own ID token. `_gvTakeRoles(session, user)` (`js/auth.js`) reads it right after each place that
  builds a session: password, passkey, act-as (`js/actas.js`), restore (`js/shared.js`). `[]` for a missing, late, offline or failing read.
- The read is never awaited on the way in. `startApp` gives it at most 150 ms, after the token wait it always had, so the first page opens with the
  codes. Later codes are still taken and the menu is drawn again; the page on screen is not.
- It is read once per session. A token that refreshes with other codes while the app is open changes the rules at once, the app only at the next
  reload or sign-in. A reload uses the token on the device, up to an hour old: signing in again is the sure way.
- `gvHasRole('own','opm')`: does the signed-in login hold one of these. `gvUserHasRole(u, ...)`: the same for a check that is handed a username; false
  for anybody but the signed-in person, whose codes are the only ones known. Both are false for the test login, an outside Denim login and a label,
  as `hasRole()` in the rules. They stand beside the old list: `LIST.includes(session.u)||gvHasRole(...)`.
- A file that node also loads (`module.exports` at its foot) asks `typeof gvUserHasRole==='function'&&...`: on a server the list alone answers.
- No role stands beside: bell and task recipients, default assignees, shown names, the "new look" pilot lists, the bundling check (a label), and a
  few powers of one person that no role expresses.
- `tests/role-checks-table.js` lists each check with the codes that open it; `tests/roles-beside-names.test.js` asks every one with every code. A new
  check, or another code on an old one, goes into that table in the same change. The test harness hands every sandbox the real two functions.
- Not changed: checks on `session.role`, `canPO`, `canFabric` and `stages`. A role given to a login with another base role opens the check but not
  always the menu or page around it.

## Giving a role: `js/roles-give.js`

One copy of the rules, asked by the screens before they send and by the server before it saves (`decideGrant` calls `rogCheck`). What each function takes and
answers is at the head of the file. The portal's copy `hrm-portal/src/auth/rolesGive.ts` is generated with the table's. In short:

- `rogCheck` in this order: already held, may the giver give it, to oneself, a forbidden pair, one holder at a time, then the dates.
- **By person, not by login.** A role that starts later or waits for a login counts for the pair and for the seat; one being removed does not.
- **One holder at a time** (`one` in the table): Operations Manager, QC Manager, Cutting Lead, Store Manager, Primary Printing Vendor. A second person is
  refused until the first is removed, except as a **cover**.
- **A cover** needs a holder who works now, one cover a seat, and an end: up to 14 days, longer only by an Owner with a written reason. It ends with that day in
  Pakistan. When the holder's own role ends, the cover runs on to its date: the seat is vacant and somebody still does the work.
- Any other end date: the same 14 days after the start, unless an Owner sets it. An Owner role has none.
- States (`rogState`): `active`, `scheduled` (starts later), `pending` (no login yet), `ending` (a removal under way), `expired`.

## Records (Firestore, default database)

`role_assignments/{id}`: `role, code, employeeId, uid, from, to, cover, givenBy, givenByEmployeeId, givenAt, reason, extendReason, requestId, closing, endedAt,
endedBy, endReason, handTo`. Never deleted. `uid` is null for a label, and for a role that waits for a login. `to` is null without an end date; ending a role
sets it. `cover` is null or `{forEmployeeId}`. `closing` marks an end under way (already not held).
`role_log/{id}`: append-only, `<assignment>-grant` (`grant`, `signup`), `<assignment>-end` (`removal`, `expiry`, `exit`), `<task>-done`. Refusals are not logged.
`role_tasks/{id}`: the owner's task to disable a leaver's login by hand: `kind, employeeId, name, username, steps, createdAt, leftAt, doneAt, doneBy`.

Written only by the functions. `firestore.rules` names none of the three, so every client is refused (default deny). Do not add a match block without a decision.

## The functions

`netlify/functions/role-grant.js`, POST `{action, idToken, ...}`. Dates are epoch ms. A refusal is `{ok:false, error}`.

| action | fields | who |
|---|---|---|
| `board` | | whoever may grant something: staff list (id, name, title, department, login, active: nothing else) and every open role |
| `log` | optional `before`, `limit` (50, at most 200) | the same readers. For the next page hand in the `at` of the last row |
| `mine` | | any staff login: its own roles, for the banner of somebody who covers |
| `list` | | whoever may grant something; sees the roles they may grant (an Owner: all) |
| `grant` | `role` (id or code), `employeeId`, `reason`, optional `from`, `to`, `cover:{forEmployeeId}`, `extendReason`, `username` or `uid` | per the table |
| `remove` | `id`, `reason`, optional `handTo` (an employee; kept on the record and in the log, no business record is rewritten) | per the table |
| `resync` | optional `uid` | Owner |
| `leaver` | `employeeId` | any staff login: the employee must BE inactive, so the caller decides nothing. Only a reader of the board is told what ended |
| `tasks`, `task` | `id`, `step` 0 to 3 or `'done'` (all four must be ticked), `done` | Owner |

- **The look-only test login** reads `board` (marked `look:true`), `log`, `tasks` and `mine`; every other action is refused. An act-as session is refused everything.
- A label is recorded on the employee alone: `uid` stays null, no claims are touched.
- The login must be the employee's: `user_accounts/{uid}.employeeId`, or for a built-in login the employee record's `username`. Disabled and outside logins are
  refused. An employee who has no login at all gets the role as `pending`.
- **First use.** While no Owner is recorded, the built-in owner logins count as Owner. The first Owner to record is oneself; from then on only recorded
  Owners count, so record the second Owner straight away. An Owner role that is pending or starts later does not count yet. If every recorded Owner has lost their
  login, end those records by hand in the Firestore console (set `endedAt` to a number): the built-in owner logins count again.
- **Order of writes.** Grant: record and log, then the claims. Removal: the record is marked `closing`, the claims lose the code, then the record is
  ended and logged. Expiry: claims, then the record. A failure in between leaves less access than recorded, never more. Claims are always recomputed from
  the records and looked at again after a write, so two grants at once keep both codes.
- A 502 with `recorded:true` means the second half is still to come: `role-expiry` repairs it within 15 minutes, or `resync` does it now.

**Sign-up.** `signup-admin` `approve` takes `roles:[ids]` (Owners only, as all of that function). Every role is checked and saved in the transaction of the approval: all
or nothing. They are pending, with one log line each. `signup-activate` puts the new uid on them and writes the claims once, with their codes. If that fails the account
is made without them and the clock adds them; if the account fails they go back to waiting. A rejected request ends them; so does the clock 14 days after a
code ran out unused. While roles are switched off `roles` is refused and the rest works as before.

**A leaver** (`netlify/lib/roles-leaver.js`): every open role of an inactive employee ends, seats become vacant, the owners get a bell and one task with the four steps of
`rogLeaverSteps`. The app never disables a login. The last Owner's role stays and is reported. A record with the same username as an active employee is taken for a
duplicate that was put away, not for a leaver. Somebody who comes back gets nothing back; an open task then says `returned:true`.

**Bells** (`netlify/lib/roles-people.js`): rows of `hrm_notifications` by username, one for each piece of news (fixed ids, never written twice). Vacant seat, leaver, last
Owner: the built-in owner logins and every recorded Owner. A cover: both people. A bell says what happened; the details stay
in the task. A bell that fails undoes nothing; the clock tries again for a day.

`netlify/functions/role-expiry.js` runs every 15 minutes (`netlify.toml`): ends the roles of whoever became inactive (each inactive employee with an open role, and whoever left
in the last 7 days), attaches or ends pending roles, switches on what starts now, ends what is past its end date, finishes half removals, makes claims equal to
records, sends missed bells. So a cover ends at most 15 minutes plus one token refresh after its date.

**Switch: `ROLES_ENABLED`** (Netlify environment). On only when `1` or `true`; then redeploy. Unset: `role-grant` answers 503 and `role-expiry` does nothing.
Switching off later also stops expiry: codes already in tokens stay.

## Reading a role in a function

`netlify/lib/role-access.js`, asked only when the caller is not on the function's own old list. Both take the VERIFIED ID token and answer with the
caller's address, or `''` for a refusal:

- `byToken(admin, token, ...codes)`: the codes in the token. A removed role keeps working until the token refreshes.
- `byRecords(admin, token, ...codes)`: the token **and** the live assignment records, so a removed role stops at once. For whatever changes a password, an
  access or a name, removes data for good, or opens Master Accounts. Records that cannot be read are a refusal. A caller without the code costs no read.
- `accountHas(user, code)`: for a target, from a fresh Admin SDK user record. An Owner by role is protected like the owners list: no reset by anyone but
  an Owner, no act-as.

Neither ever says yes to an act-as session, the look-only test login, an outside address or a label. A passkey token has no address: Firebase is asked.

| Function | Codes | Read from |
|---|---|---|
| admin-reset-password | own; opm (never an Owner's password) | records |
| admin-seed-profiles | own, opm | records |
| admin-rename-display, denim-ledger-redact, signup-admin, act-as | own | records |
| ma-attach, ma-share, ma-rollup-now | own, acl | records |
| shopify-article-rollup-now | own | records |
| board-seed, denim-ledger-sync-now, postex-reconcile-now, shopify-order-backfill, shopify-order-refresh-now, shopify-sync-repair | own | token |
| shopify-catalog-now | own, opm | token |
| marketing-discounts, instagram-business-discovery | own, col | token |
| Bridge (book, cancel, label, cities, advise, charges, ping) | own, opm, ffl, csl | token |

A new use of the helper must be added to the table in `tests/roles-access.test.js`, which asks each function with every code. Sign-up approval stays with
Owners. `cmd-loan-approve` reads the live user document (`design/policy/policy.js`).

## Reading a role in the HR portal

`src/auth/session.ts` keeps the codes: `useSession().has('own')`, `.codes`, and the same through `useActor()` (`isOwner`, `isOm`, `isHr`). `[]` when the claims
cannot be read, for the test login and in a simulated session; an act-as session has its target's. Files in `src/logic` stay pure: they take the codes of
the person they are asked about as a last argument or `ctx.codes`, never from the session, because some are also asked about somebody else.

| What | Codes |
|---|---|
| Rate card changes, policy, holidays, shift timings, birthdays, clearing an advance, saving a payslip draft, checking a payslip | own |
| Loans, advances, announcements, who has a login | own, opm |
| Attendance corrections and excuses, attendance and shift requests, overtime, leave, exits | own, opm, hra |
| Seeing payroll | own, opm, ppr, pck, pcl |
| Approving and paying a payslip, seeing the rate card | own, opm, ppr, pcl |

- The portal's own `role` (owner, manager, worker) still decides which screens a login gets, and `HRM_ACCESS` who gets in. A role code changes neither.
- Leave also needs the approver on the policy's list; `owners` there covers an Owner by role.
- The two yes answers on a hiring request stay tied to the two named owners, as in the rules.

## The comparison: `tools/roles/compare.js`

Proves that a login has the same rights as before, on every side, and says what the codes alone would give. Plain node, reads files only, no network.
BEFORE is the last main without roles (`BASE` in the file, taken with `git archive`) and never gets codes; AFTER is this code with the codes of the login.

```
node tools/roles/compare.js --people <file> [--accounts <file>]                 one gain or loss = exit 1, with the login and the check
node tools/roles/compare.js --people <file> [--accounts <file>] --roles-only    what is still missing before the old lists can go: a report, never a failure
```

- **`--people`**: `[{"login","codes":[ids or codes],"email"?,"baseRole"?,"signup"?}]`. `baseRole` is needed for a sign-up login only. It says who holds which
  role, so a file inside any git folder is refused; keep the output out of git too. Built-in logins that are not in it are compared with no codes.
- **`--accounts`**: `[{"username","role","status"}]`, one row per sign-up login and nothing else (no names, employee ids, phone numbers). An owner makes it
  READ-ONLY: Firebase console, Firestore, default database, `user_accounts`, and copies those three fields by hand; or a script of their own that only calls
  `get()` on that collection and writes those three fields to a file outside the repo. Nothing in this repo reads the live collection for it. Accounts that are not
  `active` are named and left out.
- **What is asked.** App: every row of `tests/role-checks-table.js`, every function of `js/` whose name says it is a yes-or-no question about the login, the side
  menu, the phone menu and its More sheet. Server: every function that lets people in by address. Portal: every yes or no the stores work out, and the questions of
  `src/logic`, in plain node (types stripped by node 22.13 or newer, or by the portal's esbuild; otherwise NOT compared, and it says so). Rules: every `allow` whose
  text, or a helper under it, changed; what is known about the caller is filled in, and what is left must be the same condition on the document.
- **Nothing left out.** In a marked copy every `gvHasRole`, `gvUserHasRole`, `byToken`, `byRecords`, `accountHas`, `rolHas` and `session.has` call must be reached
  and must open for each of its codes; one that is not is a failure, with its line.
- **Sides.** `PAIRS` in `tools/roles/sides.js` holds the same check on app, portal, server and rules; a role that does not open it on each is listed. A screen that
  opens where the rules refuse is marked with `->` and fails the test.
- **A change that moves rights on purpose** adds a line to `MEANT` in `compare.js` (by check, never by login).
- **What it cannot see:** a live rules file or a live token that differs from the code; the 1000-step limit of the rules; checks written straight into a page on
  `session.role`; whether a page behind an opened check works for a login with another base role; overlapping `match` blocks taken together.
- `tests/roles-compare.test.js` runs it on made-up people and plants a wrong role in a copy of each side to see it found. There the rules are compared by never /
  depends / always; run the command before a rules change goes out, it compares the whole condition.
## First reader of the table: the `loan.approve` command

`netlify/functions/cmd-loan-approve.js` no longer reads `staff_roles` (that collection never existed live and must not be created). It calls `liveRolesOf` in `netlify/lib/roles-server.js` on EVERY request: the open `role_assignments` of the caller's uid that are active now (`isActive`: started, not ended, not closing, not past `to`), refused outright when the login is disabled, missing or not `active` in `user_accounts`. Never the token claim, never a cache. `design/policy/policy.js` `fromAssignments` maps codes to its own names (`CODE_TO_ROLE`: own=owner, hra=hr_approver, mgr=manager, str=store, qcm and qcc=qc); Operations Manager has no name there and never implies loan approval, which stays Owner and HR Approver only. The own-loan block compares the borrower's employee id with the employee ids on the caller's assignments (the `editedBy` block still compares the login name, as old loans store a name). The command stays OFF (`CMD_LOAN_APPROVE`).

## How to retire an old name list

1. The check reads "role OR old list" and the comparison (above) shows the same result for every login.
2. Every person on the list holds the role that replaces it (`list`), and has signed in or waited an hour since.
3. In ONE change: delete the list, its half of the check, the tests that pin it, and its entry in the name guard's allow-list. Rules that tighten go out
   after the code.
4. Watch it for a week. The way back is to revert that change; the roles stay as they are.

Next, in the rules first: a Payroll Checker (`pck`) sees payroll but cannot save the check of a payslip, so `_canCheckPayslips` (app) and `canCheckPayslips` (portal) take `own` alone.
The code joins both when the rules allow that one write.

Tests: `roles-core`, `roles-give`, `roles-server` (with `tests/roles-step4.js`), `roles-copies`, `roles-access`, `roles-beside-names`, `roles-compare` (`node tests/run.js roles`), `hrm-portal/tests/roles.parity.test.ts`,
`roles.access.test.ts`.
