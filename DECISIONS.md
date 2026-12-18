# DECISIONS.md (HRM portal, Phase 0 follow-up: server-side gate and Node 20)

Every non-vital decision taken in this round, with the reason. Ammar can reverse any of them; the cost of reversing is in
the last column. Section B holds the ASSUMPTIONS (ambiguous points where the safer reading was taken).

## A. Decisions

| # | Decision | Why | To reverse |
|---|---|---|---|
| D1 | Node 20 is its own commit (`bb4c94c`), the first of this round | Revertable alone: `git revert bb4c94c`. CI already ran Node 20. | revert that commit |
| D2 | Gate decision logic is one pure ES module, `netlify/lib/hrm-gate.mjs`, with no imports | Runs unchanged on Deno (edge) and Node 20 (function, tests). Web Crypto only, no Node-only API. | none needed |
| D3 | `hrm-session` is CommonJS (like every other function) and loads the `.mjs` with dynamic `import()` | Repo convention; verified that esbuild bundles it and the bundle runs on Node 20 | convert to `.mjs` |
| D4 | The edge function is declared in `netlify.toml` three times (`/hrm`, `/hrm/`, `/hrm/*`) | I could not verify whether `/hrm/*` matches `/hrm/` and `/hrm`; naming them removes the doubt. Same function, same decision, so a double match is harmless. | delete two blocks once a preview shows `/hrm/*` alone is enough |
| D5 | Refused PAGE loads redirect to `/hrm/enter.html` (a bootstrap page served without a cookie), not straight to `/` | The cookie can only be minted from a page that can read the Firebase ID token (in the browser). If everything under `/hrm/` were closed, nobody could ever get the first cookie. Sending to `/` would give no way to start a session. `enter.html` itself sends a signed-out person to `/`. | change `enterLocation` |
| D6 | Server role mapping is stricter than the portal's nav mapping: only `owner`, `manager`, `worker` are approved (and, since section AB, the single pinned QA identity as `qa`). `store`, `viewer`, `packing`, `fulfillment`, `csr_lead`, `designer`, `creator_content_ops_lead` and unknown = `unapproved` = no cookie | Brief: unknown or missing role = no access. The nav shows these as "worker" for display; the server must not. Consequence: with `HRM_ACCESS=all`, a Store Manager or QA account is still refused until a claim `role: worker` exists for them. | add rows to `ROLES` handling in `deriveRole` |
| D7 | USER_DEFS fallback needs the FULL email to match, and `firebase.sign_in_provider === 'password'` | Brief says "email local part"; full-email match implies the local part and also pins the domain (`@groovy.op`), so `afnan@evil.test` cannot borrow `afnan`. | loosen in `deriveRole` |
| D8 | A role claim that exists but is not owner/manager/worker is `unapproved`; it does NOT fall back to USER_DEFS | Once claims exist they are authoritative. | none |
| D9 | `HRM_ACCESS` unset, empty, misspelled or anything else = `owner` | Fail to the most restrictive mode. | none |
| D10 | Secret shorter than 32 characters is treated as unset | A weak secret is worse than a closed gate; 32 chars is easy to meet with `openssl rand -base64 48`. | `MIN_SECRET_LENGTH` |
| D11 | Cookie: `hrm_gate`, `Path=/hrm`, host-only (no Domain), 1 h, payload `{v,uid,role,iat,exp}` | Narrow path keeps it off the main app's requests. Brief: 1 h, uid, role, exp. | n/a |
| D12 | The cookie status check is answered by the edge itself at `/hrm/_session` | The cookie is HttpOnly and scoped to `/hrm`, so the page cannot read it and the function path (`/.netlify/functions/...`) never receives it. | n/a |
| D13 | ID-token clock skew: 60 s on `iat` and `auth_time`, none on `exp` | A device with a slightly fast clock must not be locked out; an expired token is never accepted. | `skew` option |
| D14 | Rate limits: 30 requests a minute per IP, 10 bad tokens a minute per IP, in memory | Brief: light, in-memory is fine. Limits stated in README: per instance, reset on recycle. | swap in a shared store |
| D15 | `hrm-session` rejects a cross-site `Origin` on POST and DELETE | Cheap CSRF guard for the DELETE (POST also needs the bearer token). | remove `sameSite` |
| D16 | Edge responses carry `Cache-Control: private, no-store` and `Vary: Cookie` when refusing or answering status; served files get `Vary: Cookie` added | A refusal must never be cached and replayed to an allowed person. | n/a |
| D17 | Portal renews the cookie every 20 minutes while open and sends `DELETE` on sign-out | Cookie lifetime is 1 h; an open portal should not die mid-use. | n/a |
| D18 | Reload-loop guards in both `enter.html` and `gate.ts` (a second exchange within 15-20 s shows an error) | If a browser blocks the cookie, the alternative is an endless redirect. | n/a |
| D19 | `?devrole` keeps working only on localhost, and `runGate` re-checks `devSimulationAllowed(location)` | A dev flag leaking onto a real host must still go through the server. Tested. | n/a |
| D20 | New suite `tests/netlify-node20.test.js` (parse, load, esbuild bundle of every function) | A regression net for the runtime change; skips what needs `firebase-admin`/`esbuild` when CI has not installed them, and says so. | delete the file |
| D21 | Deno matrix test is `tests/deno/hrm-gate-edge.deno.js`, run by hand, not by `tests/run.js` | CI has no Deno. Deno was available here (via the npm `deno` package) and the file passed 56 of 56. | add a CI step |
| D22 | Baseline test counts are from `node tests/run.js <name>` one suite at a time, 8 in parallel, as asked. That filter is a SUBSTRING match, so `master-accounts` and `master-accounts-couriers` also run `-couriers-screens`: I count 18 failing aliases on `origin/main`, which are the known 16 suites plus those two prefix aliases | Same method before and after, so the comparison is fair. | n/a |
| D23 | Did not touch `sw.js`, `index.html`, `js/*`, `css/*`, `firestore.rules`, `attendance-sync/` | Brief. `CACHE_VERSION` stays `v438`, `origin/main` is at `v437`, `check-cache-version` reports nothing to bump. | n/a |

## B. Assumptions (ambiguous, safer reading taken)

- **A1** "Redirect page navigations to `/`" and "if no cookie-backed access, call hrm-session from the portal on load" cannot both hold
  if the bundle is closed to cookie-less requests. Safer reading: only `/hrm/enter.html` is open without a cookie (D5).
- **A2** "Workers stay blocked until `HRM_ACCESS=all`": read as role `worker` in claims or USER_DEFS. People whose raw role is something
  else (store, viewer, qa, ...) are not workers for the gate (D6).
- **A3** The three env-var names are exactly `HRM_COOKIE_SECRET` and `HRM_ACCESS`. Netlify must expose them to Functions and to the
  edge runtime (UI scope: Functions and Runtime); I could not check this from here.
- **A4** Cookie role is trusted for up to an hour after a demotion. Accepted as the cost of a stateless cookie.
- **A5** A role claim or token can only be tested here with locally generated keys; Google's real certificate set was fetched once and every
  certificate parsed to the same public key as Node's own X.509 parser (verified in this session), but no real Firebase token was ever verified.
- **A6** `Netlify.env` is how an edge function reads variables; the code falls back to `Deno.env`. Unverified on a real deploy.

---

# Phase 1 (My Profile v2, My Team, grade badge, Sign-up Requests UI)

## C. Decisions

| # | Decision | Why | Reverse by |
|---|---|---|---|
| P1-1 | Doctype registry shim in `hrm-portal/src/data/registry.ts` maps Frappe-style names to existing collections and fields (Employee -> `employees`, User Profile -> `user_profiles`, Salary Slip -> `payslips`, Leave Application -> `leave_requests`, User Account -> `user_accounts`). Each has a scope own / team / all. File:line citations are in the file. | No data migration; screens stay portable if the store ever changes. | edit the registry |
| P1-2 | `ScopedStore` (`data/scope.ts`): a worker can only run own-scoped lists (owner constraint injected) and own-doc reads, never a broad read. Owner/manager unfiltered lists are flagged `broad`; both adapters refuse an empty-where query without that flag. | A rejected broad Firestore query fails outright; this stops the portal ever issuing one for a worker. | n/a |
| P1-3 | Firestore is behind a `DataAdapter` interface; tests inject `FakeAdapter`; dev (`?devrole`, localhost only) uses a fixture adapter. | Testable, no production reads in tests. | n/a |
| P1-4 | Only write: profile edit, merged (`merge:true`) into `user_profiles/{uid}` for `about`, `photoUrl`, `banner`, `askMe`. | Brief; mirrors `js/profile.js`. | n/a |
| P1-5 | Grade is read from the stored `employees.paygrade`. `gradeFor` is a pure port of `pcoreGradeFor` (`js/payroll-core.js:129`) with a parity test that loads the original; no Phase 1 screen calls it. Other people's salaries are never read. | Brief. | n/a |
| P1-6 | Tooltip "You are a P{n} level GRVYIAN." only on focal badges (hero, profile menu chip, public profile header); elsewhere "A P{n} level GRVYIAN.". | Brief. | `focal` prop |
| P1-7 | Org chart is built from `reportsTo` only (id, empId or username alias). Missing, self and loop parents are dropped and reported. No `reportsTo` anywhere = "Hierarchy not set up yet". Nothing invented. | Brief. Verified: no `reportsTo` exists in `js/` or `firestore.rules` today. | n/a |
| P1-8 | Public profile reads `user_profiles` only (name, title, department, about, photo, ask-me, banner). Grade and reports-to are added for owner/manager only, by joining `employees` on username. | No new collection; workers cannot read employees. Needs additive `user_profiles.reportsTo`/`grade` for workers to see them. | n/a |
| P1-9 | Sign-up Requests are built against a typed `SignupApi` interface with a fake and an `HttpSignupApi`. Feature flag default OFF (`signupMode`): `VITE_SIGNUP_BACKEND=live` for the real client; `?devsignup=fake` only on a dev host. | No server exists yet. Approval is NEVER done client-side: the client only sends an `approve` action and the server must check the caller is owner. | flip env |
| P1-10 | Endpoint path `/.netlify/functions/signup-admin` (POST, `action` body, bearer ID token) is a PROPOSAL, not an existing function. 404/405 shows "backend not deployed". | Verified: no sign-up function in `netlify/functions`. | rename in `api/signup.ts` |
| P1-11 | Code format `HR-xxxx-xx`, alphabet without look-alikes, 5 wrong tries lock, 48 h validity (mock). Auth plan says 24 h; the mock was followed. | Approved mock is the design. | `CODE_VALID_HOURS` |
| P1-12 | WhatsApp link goes to the number ON FILE (employee record), never a typed number; a differing typed number only warns. | Brief. | n/a |
| P1-13 | Change password moved to the Security tab: reauth + `updatePassword` with the main app's policy and wording (parity test slices `authCheckNewPassword` from `js/auth.js`). | Brief. | n/a |
| P1-14 | Sign-in devices card is read-only (`user_accounts.fingerprintAllowed`) and shows "unknown" while that collection has no rules; add-device is a disabled "coming with sign-up" state. | `passkey.js` is not documented as safe for this. | n/a |
| P1-15 | Requests tab and "New request" have no submit: no `staff_requests` collection or rules exist. Attendance, Leave, Payslips tabs show "arrives in phase N". | Do not invent backends. | n/a |
| P1-16 | New deps (exact pins): `panzoom` 9.4.4 (MIT), `d3-hierarchy` 3.1.3 (ISC), dev `@types/d3-hierarchy` 3.1.7. | Brief. Ammar approved the stack list in Phase 0. | remove deps |
| P1-17 | Dev session uid is now `dev-<role>`; `useSession()` exposes uid, username, email. | Distinct fixture identities per role. | n/a |
| P1-18 | Not touched: `sw.js`, `index.html`, `js/*`, `firestore.rules`, `attendance-sync/`, payroll. `CACHE_VERSION` unchanged. | Brief. | n/a |

## D. Gotchas found

- `js/profile.js:611` saves `user_profiles` with a full-replace `setDoc`, which would wipe the portal's additive `banner`/`askMe` the next time a user saves in the main app. Not changed (main app out of scope). Fix later: `merge:true` there.
- Real data has no `reportsTo` and workers cannot read `employees`, so My Team shows the empty state until an additive `user_profiles.reportsTo` (and `empId`) is written.
- empId for a worker comes from the claim, else a `employees where username == session username` query; whether rules allow that exact shape is unverified.
- Cloudinary photo upload (cloud `deww4lpym`, preset `groovy-ops`, `js/shared.js:804`) is unsigned and was not exercised from the sandbox.
- Bundle is about 800 kB (chunk-size warning only).


# Phase 2 (Leave, Attendance Requests, Payslips, Advances, Kiosk Requests, Announcements, Home, Notifications)

## E. Decisions

| # | Decision | Why | Rollback |
|---|---|---|---|
| P2-1 | Leave maths (`src/logic/leave.ts`) is a TypeScript port of `js/hrm-leave.js` + the holiday/policy parts of `js/hrm-shifts.js`, working on STORED field names. `tests/leave.parity.test.ts` loads the ORIGINAL files with `vm.runInNewContext` and compares the port on 2,000+ generated inputs (policy, holiday guard, countDays, balances, validate, build, decide, payslip guard). | Brief: tested port with parity tests. Same numbers as the main app by construction. | delete the file and its test |
| P2-2 | The `leaveActive` switch is respected everywhere. Off, before `leaveFrom`, or unreadable = "Leave is not switched on yet", nothing listed, nothing written. A worker cannot read `hrm_policies` under today's rules (isOM() only), so for a worker the state is "unknown" and is shown as not switched on. The portal never assumes it is on. | Rules fact, verified in `firestore.rules`. | n/a |
| P2-3 | Worker self-service WRITES (leave, attendance request, advance) are built but sit behind the `selfService` flag (OFF) and a "needs rules published" message. Today's rules do not allow a worker to create `leave_requests` (isHrmExcuser only) or `advance_requests` (isOM only), and `attendance_requests` has no rule at all. I did NOT write proposed rules for these three: they touch collections the main app already uses, and the shape (who may create, which keys) is Afnan's and Ammar's call. | Brief: write paths run only against fakes/emulator; no rules edits. | n/a |
| P2-4 | Approver leave: the original's order is kept (fresh read of the person's requests, status and revision check, payslip guard, then ONE whole-document write the existing rules judge: rev + 1, history appended). Only afnan, ammar, mustafa decide (isHrmExcuser). Other managers see the queue read-only. | Parity with `hleaveDecide` and the rules. | n/a |
| P2-5 | Attendance request approval only MARKS the request. The attendance correction record is still made in GRVY Ops until Phase 3 (Attendance). Approve is refused when the day is inside a PAID payslip (same guard as leave). | Corrections are payroll-relevant; the portal has no attendance write path yet. | n/a |
| P2-6 | Payslips: own only, for every role, one query by `employeeId` (claim `empId`, else the employee found by login name). Never a collection scan; the data layer refuses any other query for a worker. "Download PDF" is a disabled button with a note: the PDF is made by the main app's print engine and a second PDF writer is not built. | Brief. | n/a |
| P2-7 | Advances: worker request form and history only. Owner/manager approval, payment and clearing are Phase 6 (money transaction in the main app), shown as an honest note. | Brief. | n/a |
| P2-8 | Kiosk Requests (owner, managers P4+) use a NEW collection `kiosk_requests`. The adapter is gated by `VITE_KIOSK_REQUESTS=live` (default OFF). Proposed rules: `hrm-portal/rules/kiosk_requests.rules.txt`. Status machine Open -> In progress -> Done with reopen, one history line per move, no delete. | Brief. | unset the flag |
| P2-9 | Announcements use NEW `announcements` and `announcement_reads`, gated by `VITE_ANNOUNCEMENTS=live` (default OFF). Posting is isOM() only. "Got it" writes exactly one document per person per notice, id `announcementId_login`, create-only. Proposed rules: `hrm-portal/rules/announcements.rules.txt`. | Brief. | unset the flag |
| P2-10 | Birthdays: no birth-date field exists in any staff record (verified by grep of `js/` and `firestore.rules`). The card shows an honest empty state. Anniversaries come from `employees.joinDate` and are shown to owner/manager only (a worker cannot list employees; `staff_directory` has no join date). | Nothing invented. | n/a |
| P2-11 | Notifications: the bell reads only what is addressed to the signed-in person (two queries: `forUser == login`, `forRole in my roles`, like `_myHRMNotifs`); Mark read writes only `readBy` with the person's name added (like `hrmDismissNotif`). The red dot shows only when something is unread. | Brief; `hrm_notifications` rules are signedIn() today. | n/a |
| P2-12 | Home per role from the mock. Every figure comes from a loaded store; where a figure is not available to that person or not built yet (attendance: Phase 3) the card shows a dash and says why. The Reports card shows three tiles that open the Reports stub (the hub is Phase 3). | Brief. | n/a |
| P2-13 | Shift Requests is NOT a worker screen (nav entry removed for workers, deep link goes Home). For owner/manager it is an honest stub: no shift-request collection exists. | Brief. | n/a |
| P2-14 | Nav: real routes for the above; managers see Kiosk Requests only once their grade (from their employee record) is known and is P4+. The route guard lets a manager through to a grade-gated screen and the screen says "not for your role" if the grade is below P4 (the grade is not known at first navigation). | Grade is not in the session. | n/a |
| P2-15 | Data layer additions: `add`/`update` on the adapter, `DeniedError`, `QueryOpts.fresh` (refuses a cache-only answer before a decision), and ScopedStore `createDoc` / `setStaff` / `updateSelf` / `setOwnById`. A worker's `createDoc` must carry their own employee id, login name and requester name and the starting status/rev from the registry; any other key is refused. | Workers must never write role, salary, link or another person's record. Tests prove it. | n/a |
| P2-16 | Code expiry text: 48 hours everywhere (`CODE_VALID_HOURS`). No "24 h" text exists in `hrm-portal/src` or the README (grep, 17 Dec). | Sign-up thread. | n/a |
| P2-17 | Not touched: `firestore.rules`, `sw.js`, `index.html`, `js/*`, `attendance-sync/`, payroll. `CACHE_VERSION` unchanged. | Brief. | n/a |

## F. Write paths and the rules each one assumes

"Today" = the current `firestore.rules`. "Proposed" = the file in `hrm-portal/rules/`, not published. Every write below runs only against FakeAdapter in tests; nothing was written to production.

| Write | Who | Collection / document | Rules assumption | Status |
|---|---|---|---|---|
| Send own leave request | worker | `leave_requests/{auto}` | create allowed for isHrmExcuser() only today: a worker's create is REFUSED. Needs a new rule: create when `employeeUsername + '@groovy.op' == email`, `requestedBy` the same, `onBehalf == false`, `status == 'pending'`, `rev == 1`, empty `edits`. | flag `selfService` OFF; rule not written |
| Enter leave for a person | afnan, ammar, mustafa | `leave_requests/{auto}` | create by isHrmExcuser() (exists), fixed shape (exists) | works today when leave is on |
| Approve / reject / cancel leave | afnan, ammar, mustafa | `leave_requests/{id}` (whole doc) | update by isHrmExcuser(): rev + 1, status transition, `edits` appended, note for reject/cancel, not own request (exist) | works today when leave is on |
| Send attendance request | worker | `attendance_requests/{auto}` | NO match block today: refused. Needs a new collection rule. | flag `selfService` OFF; rule not written |
| Approve / reject attendance request | afnan, ammar, mustafa, owner/manager | `attendance_requests/{id}` | same: no rule today | flag OFF |
| Send advance request | worker | `advance_requests/{auto}` | read/write isOM() only today: refused. | flag `selfService` OFF; rule not written |
| Create kiosk request | owner; manager P4/P5 | `kiosk_requests/{auto}` | Proposed `krCreateOk` (fixed shape, `loggedBy` = own login, status Open, rev 1) | flag `kiosk` OFF; rules proposed + emulator tested |
| Move kiosk status | same | `kiosk_requests/{id}` | Proposed `krMoveOk` (only status/seenAt/doneAt/rev/history; rev + 1; one history line; allowed transitions) | same |
| Post / edit / pin / expire / repost | isOM() | `announcements/{auto or id}` | Proposed `anCreateOk` / `anEditOk` | flag `announcements` OFF; proposed + tested |
| "Got it" | any approved sign-in | `announcement_reads/{announcementId}_{login}` | Proposed: id must be the pair, `username` = own login, create-only | same |
| Mark notification read | any signed-in | `hrm_notifications/{id}.readBy` | `signedIn()` update (exists today) | works today |
| Profile edit (Phase 1) | self | `user_profiles/{uid}` | unchanged | works today |

Reads: leave (own by `employeeUsername`, filtered again to the person's employee id; approvers all), payslips (own by `employeeId`), `hrm_policies/main` (isOM() only today), `advance_requests` (isOM() only today), `staff_directory` (not readable by workers today, so there is no fallback use of it for a worker), kiosk/announcements (proposed rules).

## G. Gotchas found (Phase 2)

- `js/profile.js:611` full-replace `setDoc` still wipes the portal's `banner` and `askMe` the next time someone saves their profile in the main app. REQUIRED FOLLOW-UP FOR AFNAN (main app, out of this thread's scope): change it to `{ merge: true }` or an `updateDoc` of its own fields. Until then a portal profile edit can be undone by a main-app profile save.
- A worker cannot read the leave switch (`hrm_policies` is isOM() only). Follow-up for Afnan/Ammar: a worker-readable projection (for example `leave_public/main` with `leaveActive`, `leaveFrom` and the three allowances) written by the policy save. Until then a worker's Leave screen says "not switched on yet" even when it is on.
- A worker cannot create `leave_requests`, `advance_requests`, or `attendance_requests` today. The portal screens are built and gated; the rules are a decision for Afnan and Ammar (see table F).
- HR poster identity: "owners, managers and HR can post" is not expressible today: HR who are not afnan/ammar/mustafa/arfat have no role or claim. The proposed announcements rule uses isOM(). ANSWERED (Ammar, 18 Dec 2026): HR is Mustafa for now; see section Y (Y-5).
- Birthdays have no data source (no birth date stored anywhere).
- `employees` and `payslips` reads are still any signed-in non-fulfilment user today; the sign-up thread's narrowing (own record, or `employeeId == empId claim`) is not in the file. The portal queries as if it were.
- `staff_directory` is not readable by workers or by Arfat today; My Team and the public profile keep reading `user_profiles` (unchanged from Phase 1).
- Client clocks: `createdAt`, `readAt`, history `at` are `Date.now()` values (a rule cannot require `request.time` and keep the write offline-safe). Same as the main app.
- Transactions: the adapter has none. A decision is read-fresh-then-write; a concurrent decision is caught server-side by the existing rev + 1 / status rule.
- The build prints an esbuild CSS warning ("Unexpected '='", combined stylesheet line 3038). Hypothesis, unverified: it is the banner comment at `portal.css:84` (Phase 1 code, not changed in Phase 2); the build succeeds and the output is unaffected.


# Phase 3 (Attendance, Check-ins, Attendance Requests approval, Shift Timings, Overtime, Reports hub)

Same branch (`claude/project-thread-jz73bd`) and the same draft PR #118. Nothing here is merged, published or switched on. Roster and Shift Assignments are CANCELLED and were not built (their nav entries fall to the "Not built yet" stub).

## H. Decisions

| # | Decision | Why | Rollback |
|---|---|---|---|
| P3-1 | Attendance comes from the Realtime Database through ONE door, `src/data/attendanceSource.ts` (`getDay`, `getPerson`, `getLive`, `getMeta`). The interface has no write method; the real class imports only `ref` and `get`; `tests/phase3.data.test.ts` asserts both, plus that a fake source records every read. A worker only ever calls `getPerson` for their own device id (their own punches); every whole-day or date-range read is staff-only (`ScopedStore.listRange` refuses a worker). | Brief: RTDB strictly read-only, no attendance writes at all. RTDB rules are `.read: auth != null`, `.write: false`. | n/a |
| P3-2 | The maths is TypeScript ported from the CODE, working on stored field names, each with a parity test that loads the ORIGINAL file with `vm.runInNewContext` (or the main app harness): `logic/shifts.ts` (js/hrm-shifts.js: templates, late/early/missing punch-out, overtime, tallies, excuses), `logic/corrections.ts` (js/hrm-corrections.js), `logic/overtime.ts` (js/hrm-overtime.js), `logic/attendance.ts` (`_computeAttendanceRange`, the monthly row maths, the daily status logic, the sync pill). `computeRange` is compared with the original through `tests/harness.js` `loadApp` and `tests/hrm-fake-db.js` over 6 policies x 4 seeds. Tables cover midnight punches, Sundays, public holidays, split punches, missing punch-outs. | The code is what is live. | n/a |
| P3-3 | OPEN BUG, NOT FIXED (recorded as asked): `attendance-sync/sync.js` lines 107-108 file a punch under `dt.toISOString().split('T')[0]` (the UTC day) while the time is the sync PC's local time, so a punch between 00:00 and 05:00 Karachi is stored under the PREVIOUS date. The portal shows data as stored and never moves it. Hypothesis, unverified: this only matters for night-shift or very early punches. The K40 sync was not touched. | Brief. | n/a |
| P3-4 | CORRECTION PATH. The main app has NO attendance request or approval flow: a correction is made directly by Afnan, Ammar or Mustafa (`hcorrSave`, a client transaction on `attendance_corrections/{emp}_{date}`, payslip guard: a paid slip blocks, an approved slip needs a confirm). `attendance_requests` is a Phase 2 portal invention with no rules. So the portal approver flow does exactly what the main app does: with `VITE_CORRECTIONS_WRITE=live`, Approve MAKES the correction (IN or OUT = one added punch with the requested time, Whole day = the day counts as present, the request text is the reason) and only then marks the request approved; if the correction is refused (paid payslip, rules, a stale edit) the request is left waiting. With the switch OFF (default) Approve only marks the request and says so on screen: "the request is marked only: make the correction on the Attendance screen". The worker side stays behind `VITE_SELF_SERVICE`. | Brief: use the main app's correction path if one exists, else mark-only, and say which. | Unset the variable and redeploy. |
| P3-5 | THREE NEW BUILD-TIME SWITCHES, all OFF in a real build (ON in the localhost `?devrole=` simulation, over in-memory data): `VITE_SHIFT_SETTINGS_WRITE=live` (Shift Timings save), `VITE_OVERTIME_WRITE=live` (Approve / Reject overtime), `VITE_CORRECTIONS_WRITE=live` (correct a day, excuse a day, approve a request into a correction). READS are always on. Enforced twice: the stores refuse with a plain message, and `data/gate.ts` has a new scope `'write'` (reads allowed, every write refused with `FeatureOffError`) for `hrm_policies`, `policy_change_log` (shift switch), `overtime_approvals` (overtime switch), `attendance_corrections`, `attendance_excuses` (corrections switch). `hrm_notifications` is NOT gated: the bell's readBy updates must keep working. | Brief: writes behind a flag default OFF. | Unset and redeploy. |
| P3-6 | Shift Timings save mirrors `_persistPolicyChange('shiftTemplates', ...)` step for step: (1) patch `hrm_policies/main` with `shiftTemplates` (label stripped), `lastUpdatedBy`, `lastUpdatedAt` only (`staffUpdate` whitelist, merge update, never a replace); (2) add `policy_change_log`; (3) add `hrm_notifications` (`policy_change`). A reason is required; a save with no change writes nothing. Owners only (afnan, ammar: the rules' `isOwner`). A test counts the writes: exactly three, in that order, nothing with the switch off, nothing for Mustafa. | Parity with the main app. | n/a |
| P3-7 | No transaction. The adapter has none, so a decision is a FRESH read followed by one whole-document `set` built by the ported `otApprovalBuild` / `build` / `voidBuild` (edits appended, `rev` and history as in the original). The rules reject a stale edit (`edits` must grow by one), so a concurrent change fails instead of overwriting. The main app does the same read inside a transaction. | Adapter limit. | n/a |
| P3-8 | Not written by the portal: the activity-log row and the owner notification the main app adds on a correction or an excuse; the portal does write the policy log and the notification on a shift save (P3-6). The portal has no delete, so "Undo excuse" is a disabled button with a note (the main app lets owners delete an excuse). | No data loss; no activity writer in the portal. | n/a |
| P3-9 | A WORKER cannot read `hrm_policies` or the employee list (rules), so the worker Attendance screen shows only their own last 10 days of punches (first in, last out, hours) with no late / absent judgement, and says why. Their "Ask for a correction" button goes to Attendance Requests. | Rules. | n/a |
| P3-10 | REPORTS. Seven reports in five categories as in the mock. Wired to real data: Attendance summary, Late and early leave, Overtime, Leave balance (days taken), Headcount by department and grade (dashboard). Stubbed with an honest note and no figures: Payroll register (Phase 7) and Advances and loans outstanding (Phase 6), both owner-only. Everything is computed in the browser from what the login may read (the employee list, the K40 feed through `computeRange`, approved leave, overtime approvals); a report never reads or writes anything else. Favourites, recently opened and saved views are per-browser localStorage (key per login), not company data, so no collection and no rule. Export is client-side CSV (header, one row per person, a Total row, formula-safe cells); the mock's Excel and PDF are not built. Charts are in-house SVG strings (`logic/charts.ts`), no chart library. | Brief. | n/a |
| P3-11 | Reports: where the real data cannot give the mock's figure, the report says so instead of inventing one: (a) Late and early leave shows "Early-leave time" only, because late MINUTES are not kept by the attendance count (only the count); (b) Leave shows days taken, with no balance column (the yearly allowance is a policy value, and the main app screen already shows balances); (c) Headcount "Joiners" are real (stored join date, a batch-seed placeholder date is ignored) but LEAVERS are not shown: the employee record has no leaving date, so a leaver count would be a guess; (d) "Last 3 months" has no earlier-period comparison (six months of feed reads for a comparison the mock does not have either); (e) the over-time line chart skips Sundays and days nobody punched; (f) hub tile mini-bars are by department, not a 13-week line (one feed load instead of three); (g) a report whose period has days nobody punched, or unreadable days, shows an amber warning: the main app counts such days as absent for everyone, and the report does too, but says so. | Honest data. | n/a |
| P3-12 | Level / status pills use rules already in the code: Attendance "Good / Watch / Low" is the mock's 95 / 88 thresholds on the rate; Late "High / Watch / Low" compares late marks with the policy's lates-per-absence, like the monthly row tone. | Mock plus code. | n/a |
| P3-13 | The build's esbuild CSS warning ("Unexpected '='") was a REAL bug in portal code, not noise: `src/styles/portal.css` line 84 was an orphaned comment tail (`=====*/`). CSS error recovery swallowed the next rule with it, so the LIGHT-theme values of `--v-bg`, `--v-fg`, `--hl-new`, `--hl-imp`, `--dng-bg`, `--dng-fg` (violet pill, danger button) were never defined in light mode. The line is deleted; the warning is gone. This corrects what DECISIONS G said (a hypothesis, now verified by the build output and the fix). | Verified: build output before and after. | Restore the line. |
| P3-14 | Dev simulation: `?devfloor=1` (localhost only, remembered for the tab) adds 15 shop-floor people (device ids 101 to 115) and a deterministic fake K40 feed, so the Phase 1 and 2 screens and tests keep their seven people. | Test data without touching production. | n/a |
| P3-15 | Not touched: `firestore.rules`, `sw.js` (`CACHE_VERSION` unchanged: no served main-app file changed), `index.html`, any `js/*.js`, `attendance-sync/`, payroll, `firebase.json`/RTDB rules. | Brief. | n/a |

## I. Where the decided rule and the CODE differ (the code was ported; none of these is "fixed")

| # | Decided rule | What the code does (ported) | Where |
|---|---|---|---|
| 1 | Approvers are Mustafa or Afnan. | Approve overtime, correct a day, excuse a day: afnan, ammar, mustafa (`OT_USERS`, `hcorrCan`, `EXCUSE_USERS`; the rules match). Policy writes: afnan, ammar only. | `logic/shifts.ts`, `logic/corrections.ts` |
| 2 | Overtime is paid from minute 31 (the first 30 minutes are unpaid). | Default `otCountFrom = 'shiftEnd'`: once the last punch-out is MORE than 30 minutes after the shift end, the count starts at the shift end (a 7:45 exit on a 7:00 end = 45 minutes). `'afterThreshold'` is the other mode and matches the decided rule. Rounded DOWN to 15 minutes. CONFIRMED by Ammar 18 Dec 2026 (section Y, Y-2): the rule wins; the fix is the stored policy value, staged in PROJECT_SUMMARY.md. | `computeOt` |
| 3 | A 3-hour daily cap. | FIXED 18 Dec 2026 (section AA, AA-1): `hshiftComputeOt` / `computeOt` hold a day at `dailyCapMinutes` and the summary never pays above it. (Before: stored and shown but not applied.) | `computeOt`, `otSummary` |
| 4 | Templates and overtime are in force. | Both are behind policy switches that are OFF by default (`shiftTemplatesActive`; `overtimeActive` + `overtimeFrom`). Off, nothing is judged and no overtime exists. | `shiftPolicy` |
| 5 | Daily view shows OUT for past days (mock). | OUT shows only for today when the live feed says out. | `dailyRows` |
| 6 | (not specified) | A person on leave counts in "Punched IN" in the daily totals (`status != holiday && != unpaid`). | `dailyTotals` |
| 7 | (not specified) | A no-punch Sunday shows "absent" in the daily view; only a named holiday shows "holiday". | `dailyRows` |
| 8 | Monthly shows "Piece rate" for piece workers (mock). | The monthly row has no piece-rate special case (deduction and net estimate are computed). | `monthRows` |
| 9 | Monthly early / no punch-out columns always shown (mock). | They are shown only when templates are on. | Attendance monthly |
| 10 | Request approval flow exists. | The main app has none (P3-4). | n/a |
| 11 | (not specified) | A K40 punch's `type` is untrusted: a day "has an out" if any punch is typed out OR there are two or more punches and the last is 30+ minutes after the first. Late grace 30 minutes; early leave has no grace. | `dayFacts` |
| 12 | Overtime eligibility. | Not piece-rate, grade below `otMinGrade` (P3), and a person with NO stored grade is not eligible. | `otEligible` |
| 13 | "N lates this month" pill. | Counts the whole month to today, not up to the viewed date. | Daily Late Arrivals card |

## J. Write paths added in Phase 3 (each runs only against FakeAdapter in tests; nothing was written to production)

| Write | Document | Switch | Rule that exists today in `firestore.rules` (publish state in the Console UNVERIFIED) |
|---|---|---|---|
| Shift Timings save | patch `hrm_policies/main`; add `policy_change_log`; add `hrm_notifications` | `VITE_SHIFT_SETTINGS_WRITE` | `hrm_policies`: update isOwner (read isOM); `policy_change_log`: write isOwner; `hrm_notifications`: create signedIn() |
| Overtime Approve / Reject | set `overtime_approvals/{emp}_{day}` | `VITE_OVERTIME_WRITE` | create/update isHrmExcuser() (afnan, ammar, mustafa) with `hrmOtCreateOk` / `hrmOtUpdateOk`; delete isOwner; read isOM |
| Correct a day / void | set `attendance_corrections/{emp}_{day}` | `VITE_CORRECTIONS_WRITE` | create/update isHrmExcuser() with `hcorrCreateOk` / `hcorrUpdateOk`; delete isOwner; read isOM |
| Excuse a day | set `attendance_excuses/{emp}_{day}_{kind}` | `VITE_CORRECTIONS_WRITE` | create isHrmExcuser() with `hrmExcuseOk`; update false; delete isOwner; read isOM |
| Approve a request | the correction above, then set `attendance_requests/{id}` | `VITE_CORRECTIONS_WRITE` (and the request needs `VITE_SELF_SERVICE` to have been created) | `attendance_requests` has NO rule today (Phase 2 note) |

## K. Gotchas found (Phase 3)

- The rules for `attendance_corrections`, `attendance_excuses`, `overtime_approvals` and `hrm_policies` exist in the repo `firestore.rules`, but whether the same text is published in the Console is UNVERIFIED (I cannot read the Console). Compare before turning a switch on.
- No rules emulator test was written or run for these collections in this phase (needs Java 21); the portal's writes use the exact document shapes of the main app, which the existing emulator suites (`tests/rules-emulator-hrm-*.js`) already cover. Unverified for the portal's own code path.
- The Phase 2 leave store reads `hrm_policies/main` for a worker on Home; the rules refuse it and the screen handles the refusal. Not changed.
- The 70-day fake feed is relative to the real clock, so "today" can show nobody punched early in the morning Karachi time.
- A report over a period with no feed data (a month before the K40 was installed) shows everyone as absent. That is the main app's own rule; the report warns.

# Phase 4 (Holidays: Karachi public holidays)

Same branch (`claude/project-thread-jz73bd`) and the same draft PR #118. Nothing here is merged, published or switched on. No change to `firestore.rules`, `sw.js`, `index.html`, any `js/*.js`, `attendance-sync/` or payroll.

## L. Decisions

| # | Decision | Why | Rollback |
|---|---|---|---|
| P4-1 | THE STORED SHAPE IS THE MAIN APP'S AND IS NOT CHANGED. Holidays live in `hrm_policies/main.holidays`, an array of maps `{date:'YYYY-MM-DD', name}` (`js/hrm-shifts.js` "Phase 4: public holidays", read by `hshiftPolicy`, written by `hshiftSaveHolidays` -> `_persistPolicyChange('holidays', ...)`). There is no separate holidays collection or document. The portal reads it with the same per-key fallback (`shiftPolicy(raw).holidays`, already ported in Phase 3) and writes exactly `{date, name}` per row (a test asserts the row keys are only `date,name`). | The leave day count (`hleaveHolidayFn` -> `hshiftHolidayOf`) and the attendance maths both read that field, so nothing downstream changes. | n/a |
| P4-2 | ONE LIST, NO SECOND COPY. The holidays store takes an owner's or manager's policy from the attendance store's `rawPolicy` (the same in-memory object Attendance, Shift Timings and Overtime use). After a save it patches that object, clears the attendance day cache and resets the leave store, which re-reads `hrm_policies/main` on its next load. A test saves a holiday and checks the attendance policy (`holidayOf`) and the leave store (`holidayOf`) both see it. Leave and Attendance each still read `hrm_policies/main` themselves, as before: that is the same document, not a second list. | Brief: no divergent second list. | n/a |
| P4-3 | THE SAVE IS A PORT, WITH PARITY TESTS. `validateHolidays`, `holidaySummary`, `dayWords` in `logic/holidays.ts` are ports of `hshiftValidateHolidays`, `hshiftHolidaySummary`, `hshiftDayWords`. `tests/holidays.parity.test.ts` loads the ORIGINAL `js/hrm-shifts.js` / `js/hrm-leave.js` with `vm.runInNewContext` and compares them on 18 inputs (null, wrong types, bad dates, repeated days, 60 and 61 rows, 60 and 61 character names). It also takes the list the portal WRITES, feeds it to the original `hshiftPolicy` / `hshiftHolidayOf` / `hleaveHolidayFn` / `hleaveCountDays`, and compares with the portal's own `holidayOf` and `countDays` (leave 19 to 25 Mar 2026 skips Sunday and a moved Eid and Pakistan Day). | A written list must be read back identically by the main app. | n/a |
| P4-4 | SAVE = the main app's three steps, behind a NEW switch `VITE_HOLIDAYS_WRITE=live` (build-time, default OFF; ON in the localhost `?devrole=` simulation over in-memory data): (1) patch `hrm_policies/main` `{holidays, lastUpdatedBy, lastUpdatedAt}` (the `staffUpdate` whitelist gained `holidays`; merge update, never a replace), (2) add `policy_change_log` `{policyKey:'holidays', oldValue, newValue, reason, ...}`, (3) add `hrm_notifications` (`policy_change`, "Public holidays changed: added 21 Mar 2026 Eid al-Fitr. <reason>"). A reason is required; a save with no change writes nothing; a refused policy write stops before step 2. Not written: the main app's activity-log row (the portal has no activity writer, same as Shift Timings P3-6). | Enforced twice: the store refuses with a plain message, and the gate (`data/gate.ts`) refuses before a request leaves the browser. `hrm_policies` and `policy_change_log` are shared with Shift Timings, so the gate now accepts EITHER switch for them (`also: ['holidaysWrite']`); each screen still checks its own switch first. Consequence: with only `VITE_HOLIDAYS_WRITE=live`, the gate itself would not stop a shift save, but the Shift Timings store and screen still do (tested in Phase 3). | Delete the variable, redeploy. |
| P4-5 | WHO MAY EDIT: owners only (Afnan, Ammar). The brief said "owner/manager", but `firestore.rules` has `hrm_policies` update `isOwner()` and the main app's `_canEditPolicy` is afnan/ammar; a manager's write would be refused by the rules. So a manager sees the list read-only with "Only owners change the holiday list". Existing rules ALREADY allow the owner to write this document, so NO new rules are needed and none are proposed for the write. | Rules are the only fence; the UI follows them. | n/a |
| P4-6 | WORKER READ (OPEN QUESTION, needs Ammar). The screen is visible to all roles (nav `worker: true`), but today `hrm_policies` is `isOM()` read only (it also holds salary bands and loan limits), so in a REAL build a worker's read is refused and the worker sees the honest "This login cannot read the holiday list" state (the NeedsRules pattern). In the dev simulation a worker sees the list without edit controls, as in the mock. Options, none built: (a) leave it (workers do not see holidays in the portal); (b) a rule change plus a small worker-readable mirror document written by the SAME save step (a second copy, written together, which needs a rules proposal and an emulator test); (c) a Netlify function returning the list. I did not choose, because (b) and (c) are new server surface. | No rules edited; no second list invented. | n/a |
| P4-7 | SUGGESTIONS: npm `date-holidays` pinned at exactly 4.0.1, added to `hrm-portal/package.json` only. Loaded with a dynamic `import()` when HR presses "Suggest holidays for {year}" (a separate 650 kB chunk `browser-*.js`, 180 kB gzip, because the package carries every country; not in the screen's first load; verified `index.html` does not reference it). Pakistan (`PK`), `languages: ['en']` (without it the fixed days come back in Urdu). Rows are Public holidays only; names are tidied (`Kashmir Day` to `Kashmir Solidarity Day`, `End of Ramadan (Eid al-Fitr)` to `Eid al-Fitr`, `Feast of the Sacrifice (Eid al-Adha)` to `Eid al-Adha`, `Birthday of Muhammad (Mawlid)` to `Mawlid (Eid Milad un Nabi)`), all under the 60 character stored limit. | Plan section 8. Nager.Date has no Pakistan. | Remove the dependency and `logic/holidays.ts` `libraryHolidays`; the rest of the screen works by hand. |
| P4-8 | MOON-DEPENDENT DAYS: a row is a moon date when its name matches Eid, Ashura, Mawlid, Milad, Chaand/Chand Raat, Ramadan, or the package's rule is an Islamic-calendar rule. Suggested moon rows start UNCONFIRMED, are flagged "Date depends on moon sighting: HR confirms", and carry Confirm, -1 day and +1 day buttons (a shift counts as the confirmation; so does typing a date). SAVE is disabled and refused until every moon row is confirmed. The package gives Eid as ONE day (Eid day 2, extra government days and Chaand Raat, which it does not have, are added by hand). | Brief; the mock's "Moon sighting: confirm date". | n/a |
| P4-9 | SOURCE BADGE. The stored row is only `{date, name}` (P4-1), so "where did this come from" is NOT stored. The screen derives it: a row in the saved list is "Confirmed by HR"; a draft row is "Suggested" (from the package, fixed date), "Confirmed by HR" once a moon row was confirmed or shifted, or "Added by hand". After a save, every row is simply "Confirmed by HR". | Adding a `source` key would change the shape the main app reads and its own save would drop it. | n/a |
| P4-10 | The package can give TWO holidays the same date (2027: Mawlid and Independence Day both 14 Aug). The draft keeps both, and the save check names the clash ("14 Aug 2027 is already on the list"); HR moves Mawlid a day (the screen test does exactly that). Nothing is merged silently. | A holiday per day is the stored rule. | n/a |
| P4-11 | A draft for a year keeps that year's SAVED rows (marked confirmed) and adds only suggestions whose date and name are not already there; rows of OTHER years are never touched. Saving replaces only that year's rows. A saved Eid on 21 Mar therefore is not duplicated by the package's 20 Mar. | No data loss. | n/a |
| P4-12 | Holidays only count while department shift templates are in force that day (`hshiftActiveOn`). The screen shows an amber note when `shiftTemplatesActive` is off. Everything else in the screen follows the mock: year tabs with counts, table (Date, Day, Holiday, Type, plus Source and When), the draft card and its `.sb-hol` rows, the same banner, the footer note, the empty state. Additions beyond the mock, asked for in the brief: List / Calendar toggle (a Monday-first month grid with Sundays marked), the source and moon column, Confirm / shift buttons, the effect line, the licence footer. The mock's "Fill expected dates" is not built (the package supplies the dates instead). | Brief. | n/a |
| P4-13 | Home: the mock's owner Quickies already list "Open holidays"; added for the owner. The mock's Home has NO "Upcoming holiday" line (the worker tile "Next: 25 Dec" is in the later proposal screens, not the approved Home), so none was added. `store.next` (the next holiday on or after today) exists and is tested for when it is wanted. | No invented UI. | n/a |
| P4-14 | Dev simulation: `?devholidays=1` (localhost only, remembered for the tab) seeds the mock's 2026 list in the stored shape, so the screen has something to show and tests do not change the default fixture (`holidays: []`). | Test data without touching production. | n/a |
| P4-15 | Licences: ISC (code) and CC BY-SA 4.0 (data) are recorded in `hrm-portal/THIRD_PARTY.md` and in a footer line on the Holidays screen. ShareAlike applies to the data set and adaptations OF it, not to the rest of the portal or the company's saved list; that is our reading, no legal opinion was taken. The package's README says 3.0 in one sentence while its LICENSE and package.json say 4.0. | Brief. | n/a |

## M. Write path added in Phase 4

| Write | Document | Switch | Rule that exists today in `firestore.rules` (publish state in the Console UNVERIFIED) |
|---|---|---|---|
| Holidays save | patch `hrm_policies/main` (`holidays`, `lastUpdatedBy`, `lastUpdatedAt`); add `policy_change_log`; add `hrm_notifications` | `VITE_HOLIDAYS_WRITE` | `hrm_policies`: update isOwner (read isOM); `policy_change_log`: write isOwner; `hrm_notifications`: create signedIn(). Same three as Shift Timings. No new rules. |

## N. Gotchas found (Phase 4)

- The main app stores holidays inside the policy document, and a worker cannot read it (P4-6).
- `date-holidays` returns Urdu names for fixed days unless `languages: ['en']` is passed, and `date` as a local time string (`2026-03-20 00:00:00`): the portal slices the first 10 characters.
- The package's Eid dates (20 Mar 2026, 27 May 2026, 24 Jun 2026, 25 Aug 2026) are astronomical estimates; the mock's moon dates differ by a day or two from them. Treat every moon row as a proposal.
- No rules emulator test was added: no new rules are needed, and the existing emulator suite has no `hrm_policies` case (unchanged). The owner-write rule is read from the repo file only.
- The screen tests depend on the real clock for the year tabs (today's year and the next); a test run in 2028 or later would not find the 2027 tab.

# Phase 5 (Recruitment)

## O. Decisions

| # | Decision | Why / safer reading | Rollback |
|---|---|---|---|
| P5-1 | NEW COLLECTIONS: `job_openings`, `job_applicants`, `interviews`, `onboarding_tasks`. No candidate or recruitment collection exists in `js/` or `firestore.rules` (grep). | Nothing existing is read, migrated or changed. | Delete the flag and rules; no data to undo. |
| P5-2 | Writes sit behind `VITE_RECRUITMENT_WRITE=live` (default OFF; always on in the localhost `?devrole=` simulation). Gate scope `write`: reads allowed, writes refused. A denied real read shows the NeedsRules state. | Same pattern as Phases 3 and 4. Proposed rules are NOT published. | Unset the flag. |
| P5-3 | WHO: owners (afnan, ammar) post and change openings. Owners AND managers (`isOM()`, by e-mail, no claims) handle candidates, interviews and onboarding. Workers never see Recruitment (nav, router guard, view, store and ScopedStore all refuse). | Brief: owner/manager only. Posting is owner-only as the safer reading; kiosk uses a P4+ grade instead, this does not. | Change `joCreate`/`joUpdate` to `isOM()`. |
| P5-4 | "+ New Opening" is HIDDEN (not toast-refused) for managers and when the flag is off. | Do not offer a button that cannot work. | n/a |
| P5-5 | DRAFTS: the mock says "Editing a draft" but has no way in. Added "Edit draft" on the drawer. Publish from the drawer is refused unless the opening is complete. A draft cannot be Closed. | Smallest addition that makes the mock's text true. | Remove the button. |
| P5-6 | ANSWERED (Ammar, 18 Dec 2026: it is the ISSUE date of the opening; see section Y, Y-7). Original note: AMBIGUOUS (needs Ammar): the mock rule "Closing date must be on or after the start date" is kept literally, but the mock's own seed data (start 4 Jan 2027, close 31 Dec 2026) breaks it. Unclear if "Start date" is the job start or the posting start. My dev fixtures use start before close. | Kept the written rule. | One line in `validateStep`. |
| P5-7 | Candidate name is stored as `fullName`, not `name`. | `fromStored` sets `name` = document id and would overwrite it. | n/a |
| P5-8 | CNIC is stored as its LAST 6 DIGITS only (mock shows "Ending 482913"). Anything else is refused by the screen and the rules. | Least personal data. | n/a |
| P5-9 | No resume upload or preview. Documents are a "received" list only. | Outside service (Cloudinary) is not allowed for candidate data. | n/a |
| P5-10 | "Convert to employee" is NOT built; a hired candidate shows a note. The mock's Exit clearance tab is NOT built. | Both belong to Phase 6 (Employees, Exits). | Phase 6. |
| P5-11 | Onboarding: one document per new hire, doc id = employee id; the joining template is the doc `template` (owner-only write). New hires are picked from employees who have no checklist yet. The last 5 template steps are the sign-up tasks (Sign-up approved, Activation code handed over, Account activated, Profile photo added, Policies read). | Matches the brief; doc id makes a second checklist for one person impossible. | n/a |
| P5-12 | Ref numbers (OP-, CA-, IV-) are max+1 computed on the client. Two people saving at the same moment can get the same ref. Document ids are unique, so nothing is overwritten. | No counter document exists; a rule cannot allocate one. | Add a counter later. |
| P5-13 | "Hired this month" is derived from `stageAt`; its subtext reads "in {Month Year}" instead of the mock's hardcoded line. | A fixed line would go wrong next month. | n/a |
| P5-14 | Interviewer, reviewer and reports-to lists come from employees of grade P3 and above, with a text fallback. Departments are the mock's 8 plus any in the employee list. | No other source exists. | n/a |
| P5-15 | Pay is a salary RANGE (min and max), never a grade band, as briefed. | Brief. | n/a |
| P5-16 | Mock CSS `.sa-*` for recruitment was renamed `.rc-*`; Home already uses `.sa-*`. | Avoid a class clash. | n/a |
| P5-17 | No `v-html` for user text: `richBlocks` returns data and `RichText.vue` renders it. | Stops script injection from pasted text. | n/a |
| P5-18 | RULES GAPS (known, written in the rules file): client clocks decide `createdAt`/`stageAt`; checklist items are checked for count and size, not one by one (a rule cannot loop). Delete is refused everywhere; candidate notes are append-only; every update must raise `rev` by exactly 1. | Rules language limits. | n/a |

## P. Write paths added in Phase 5 (FakeAdapter only in tests; nothing written to production)

| Write | Document | Switch | Rule |
|---|---|---|---|
| Post / edit / publish / hold / close | `job_openings/{auto}` | `VITE_RECRUITMENT_WRITE` | PROPOSED (`hrm-portal/rules/recruitment.rules.txt`): owner only |
| Add candidate, move stage, note | `job_applicants/{auto}` | same | PROPOSED: isOM; create needs an Open opening (`get()`) |
| Schedule, feedback | `interviews/{auto}` | same | PROPOSED: isOM; update is feedback only |
| Start onboarding, tick, template | `onboarding_tasks/{employeeId}` and `template` | same | PROPOSED: isOM; template owner-only |

None of these rules are in `firestore.rules`. Until they are published in the Console, a real build refuses every write (and a real read of these collections is denied).

## Q. Gotchas found (Phase 5)

- `fromStored` overwrites a stored `name` with the doc id (P5-7).
- Rules emulator caught two loose date checks (size only); tightened to a `matches` pattern. A missing-key test needs the key deleted, since Firestore refuses `undefined`.
- The mock seed data breaks its own start/close rule (P5-6).
- A fixture opening must pass `openingComplete`, so dev data is built through the same builders as real saves.


---

# Phase 6: Employees, Exits, Advances, Loans, Piece rates, Policy Engine

## R. Write paths added in Phase 6 (FakeAdapter only in tests; nothing was written to production)

| Action | Collection and document | Switch | Rule that covers it today (`firestore.rules`) |
|---|---|---|---|
| Add or edit an employee (form fields, grade fields only after a confirm press) | `employees/{id}` | `VITE_EMPLOYEES_WRITE` | isOM create/update; `pieceOwnerKeys` owner only; `empSelfKeys` blocks a manager on their own record |
| Allow fingerprint sign-in (owner only) | `user_accounts/{uid}`.`fingerprintAllowed`, ONE field | `VITE_EMPLOYEES_WRITE` | NONE today. Proposed: `hrm-portal/rules/user_accounts.rules.txt` (emulator tested, not published) |
| Start an exit | `employee_exits/{employeeId}` (one set) | `VITE_EXITS_WRITE` | afnan, ammar, mustafa only (`isHrmExcuser`, `hexitCreateOk`) |
| Edit, move, tick, close an exit | `employee_exits/{id}` in ONE transaction (re-read, refuse if `rev` or status moved); close also updates `employees/{id}` (inactive, exitDate) in the SAME transaction | `VITE_EXITS_WRITE` | same; `hexitMoveOk` is the same table as `HEXIT_NEXT` |
| Approve an advance | `advance_requests/{id}` and `employees/{id}`.`advanceBalance` in ONE transaction (refused if not pending) | `VITE_ADVANCES_WRITE` | isOM |
| Reject, mark paid | `advance_requests/{id}` | `VITE_ADVANCES_WRITE` | isOM |
| Clear active advances (owners) | `employees/{id}` in transactions of 500 | `VITE_ADVANCES_WRITE` | isOM |
| New advance (owner entry is auto approved in ONE transaction) | `advance_requests/{auto}` (+ employee balance) | `VITE_ADVANCES_WRITE` | isOM |
| Start a loan (Mustafa asks, owner records) | `loans/{auto}` | `VITE_LOANS_WRITE` | `lnCreateOk` |
| Approve, reject, remove a loan (owner) | `loans/{id}` (+ employee loan fields, one transaction) | `VITE_LOANS_WRITE` | `lnOwnerUpdateOk`, delete owner |
| Pause, resume a loan (Mustafa or owner) | `loans/{id}` (+ employee) | `VITE_LOANS_WRITE` | `lnMustafaUpdateOk` |
| Save one policy setting | `hrm_policies/main` single-key patch, then `policy_change_log`, `hrm_notifications`, `activity` | `VITE_POLICY_WRITE` | owner update; log owner only |
| Add or void a piece rate (owner) | `pay_rates/{auto}` create; void is the only update | `VITE_POLICY_WRITE` | owner create (`prateCreateOk`), `prateVoidOk`; delete never |
| Activity row after each write | `activity/{auto}` (best effort, after the write) | with the write | signedIn create |

All five switches are OFF in a real build and always ON in the localhost `?devrole=` simulation. The gate refuses a staff write to each new collection while its switch is off (`data/gate.ts`, `staffWrite`/`also`). A worker never writes any of them.

## S. Gotchas found (Phase 6)

- `js/hrm.js` has no `module.exports`: the parity tests cut named functions out of its text and run them in a `vm`. Advances and loan pause/resume have no loadable original, so they are tested field by field (`tests/phase6.test.ts`), not by vm parity.
- `payroll-policy.js` consts are not context properties in a vm (read with `runInNewContext('NAME', ctx)`); `loans-policy.js` needs `window:{}` and `payroll-policy.js` loaded first.
- A document read inside a transaction carries the adapter's own `id`; spreading it back into a `set` is refused by the registry ("field id is not registered"). Found by the first exit-move test, fixed in `stores/exits.ts`.
- `user_accounts` has NO rule in `firestore.rules` (nothing in the main app reads it), so the Login column and the fingerprint switch cannot work in a real build until Ammar publishes the proposal. Without it the Login column shows "unknown".
- The Phase 1 "Sign-in devices" test expects `user_accounts` to be unreadable by default, so the dev fixtures seed it only with `?devp6=1`.
- `window.policySave` takes a toggle as the STRING `'true'` (not a boolean); the portal passes the same strings.
- The original policy labels contain a long dash ("Pay Day — Monthly"). The portal shows them with the dash replaced; the stored definitions are unchanged so parity holds.
- The main-app loan approval compares the figures the request stored with today's figures and refuses on a difference (for example a grade that moved P3 to P4). Ported as is: "reject and ask again".

## T. Decisions (Phase 6)

| # | Decision | Why / safer reading | Rollback |
|---|---|---|---|
| P6-1 | A new `transact` on `DataAdapter` (Firestore `runTransaction`; FakeAdapter re-runs when a read doc changed) and `ScopedStore.transactStaff`, limited to doctypes marked `staffTx` and to registered fields. | The main app approves an advance, closes an exit and approves a loan inside `runTransaction`. A plain read-then-write would lose that guarantee. | Remove the method and the stores fall back to refusing. |
| P6-2 | Business logic is ported as pure TS and checked against the original `js/` in a vm: `ppol.ts` (payroll-policy.js, 28 tests), `exits.ts` (hrm-exit.js), `loans.ts` (loans-policy.js; more than 1000 judge combinations), `pieceRates.ts` (piece-rates.js), `employees.ts` and `policy.ts` (hrm.js pure parts). Straight ports use `// @ts-nocheck` so they stay byte-for-byte comparable. | Parity is the safest proof of "logic intact". | n/a |
| P6-3 | Workers never reach Employees, Exits, Loans, Piece Rates, Policy or Change Log: nav has no `worker` flag, so the router sends them Home. The worker keeps Advances and sees only their own (Phase 2 screen). | Brief. | n/a |
| P6-4 | Employees: NOT built: delete, duplicate cleanup, rebuilding the staff directory, Add Increment (Increments tab is read only), registered devices list. Archived (inactive) people are shown under a status filter, never deleted. Duplicate usernames are shown in a banner only. The staff directory mirror is not written by the portal, so a person added or renamed here does not reach the directory until the main app rebuilds it (GAP, tell Ammar). | "Logic intact, parity with old screens" is met for list, form, detail; the destructive and rebuild tools stay in GRVY Ops. | Phase 7. |
| P6-5 | "Allow fingerprint sign-in" is owner only (Afnan, Ammar), default OFF, with the help text "Only on this person's own phone or laptop. Not on shared PCs." It writes the single field `user_accounts.fingerprintAllowed` and an activity row. Nothing else on `user_accounts` is ever written. | Brief. A manager sees the state, not the switch. | Delete the switch. |
| P6-6 | Policy Engine edits the POLICY_DEFS cards and the gratuity table only. Grade bands, loan table and rules, deduction order, staff discount ladder and the re-grade apply (one 400-row transaction) are shown READ ONLY with a pointer to GRVY Ops. | Those saves also write a discount mirror (`hrm_discounts`) in one batch and the re-grade touches every employee; getting that wrong moves pay. Needs its own review. | Phase 7. |
| P6-7 | Each policy save is ONE key as a single-key patch plus `lastUpdatedBy`/`lastUpdatedAt`, then the change log, a notice to everyone and an activity row. A reason is required. Owners only (rules say the same). The mock's "Request a change" for a manager is NOT built (it needs a collection). | PR #105: never write the whole document. | n/a |
| P6-8 | Exits: tabs In progress, Closed, Void, Start an exit, Settlement policy. Behind the Policy switch `exitActive`: when off, nothing can be started or changed and a banner says so. Only afnan, ammar and mustafa change an exit (Arfat is refused by the rules and by the app). Every check is the main app's own builder. | Parity. | n/a |
| P6-9 | Exit settlement prepare/approve, the printed statement and the payroll guard are NOT built (Phase 7). An approved settlement is shown read only and Close needs it, as in the main app. | Settlement is payroll maths. | Phase 7. |
| P6-10 | The gratuity table is edited under Exits, Settlement policy, by an owner, through the policy write path (log, notice, activity). | One save path for `hrm_policies`. | n/a |
| P6-11 | "Exit clearance" in Onboarding is the mock's static template plus a local example leaver; the ticks are never saved. Real checklists are on Exits. | Mock. | n/a |
| P6-12 | Advances: approve, reject, mark paid, clear, new request with the same semantics as `js/hrm.js`. The new-request auto approve for owners is ONE transaction (the original used two plain writes). | Safer: the request and the balance can never disagree. | n/a |
| P6-13 | Loans: P1-P5 table, 30 day cool-off, discount ladder, eligibility and the calculated plan are ported. Rules are STRICTER than the old code: only owners approve, reject, remove; Mustafa asks and pauses/resumes. The old code let any loan manager do more. | The rules win where they differ (see section U). | n/a |
| P6-14 | "Payroll cycles" in the scope is read as the per-person pay cycle and pay type on the employee form, plus the pay-day policy cards. No cycle is calculated or run (Phase 7). | Payroll calculation is Phase 7. | n/a |
| P6-15 | Piece rates: owners and Mustafa read; only owners add or void (write switch is `VITE_POLICY_WRITE`; there is no separate piece switch). A rate is never edited. The cutting master name and reference income stay on the employee form (owner only keys). | Rules: `pay_rates` read owner/Mustafa, void is the only update. | n/a |
| P6-16 | Activity rows are now written best effort after each Phase 6 write (and the gap in Phases 3 and 4 is not retro fitted). | The main app logs these. | n/a |
| P6-17 | The Policy screen groups the 38 cards under five headings (Attendance and shifts, Overtime, Leave, Exit, Pay days) instead of one long list. | The mock shows grouped cards; headings are plain labels. | n/a |

## U. Where the decided rule and the CODE differ (Phase 6; none of these is "fixed")

- Loans: the rules let only an owner approve, reject or remove, and Mustafa only create (pending) and pause/resume. The old `js/hrm.js` let anyone who can manage loans do more. The portal follows the rules.
- `employee_exits`: writes are by e-mail afnan, ammar, mustafa. Arfat (role manager) is refused even though he reads.
- `empSelfKeys`: a manager cannot edit their OWN pay record; the portal does not hide this, the save is refused with the rules message.
- `pieceOwnerKeys` (cutting master name, reference income) are owner only; the portal sends them only for an owner.
- `advance_requests` rules allow any owner or manager to write; "owner only" for clear and auto approve is the app layer, enforced in the store and tested.
- `user_accounts`: no rule today (proposed in `hrm-portal/rules/user_accounts.rules.txt`).
- Not run against the real rules: the exit and loan documents the TypeScript builders produce (the emulator test uses hand built shapes for advances, policy, pay rates; exits and loans only for who may write). Hypothesis, unverified: they pass `hexitCreateOk` and `lnCreateOk` because the builders are parity ports.

---

# Phase 7: Payroll (the last phase)

## V. Decisions (Phase 7)

| # | Decision | Why / safer reading | Rollback |
|---|---|---|---|
| P7-1 | The pay engine is ported as pure TypeScript, mechanical copies of `js/hrm.js` pay helpers, `payroll-core.js`, `piece-core`, `purchases-core`, `payroll-policy.js` and the writer pieces of `payroll-individual.js` (files in `hrm-portal/src/logic/`, marked `@ts-nocheck`, reached from typed code through `payAny.ts`). No formula was changed. | "Logic intact, new shell." | Delete the files. |
| P7-2 | Parity is proven by loading the ORIGINAL JS in a vm and comparing: 8,000 fuzz cases of `pcoreComputeSlip` byte for byte, 4 golden fixtures x 2,000 cases, carry guard 3,000, purchases plan 1,500, purchase and piece extension writes 2,500. A deliberate edit of the port made 5 tests fail (mutation check). | Same numbers on both sides. | n/a |
| P7-3 | Built: Due, All staff, Runs, History and Period sheet tabs; slip dialog; approve a stored fixed-pay draft; unapprove; mark paid (one transaction); pay selected; CSV export. NOT built, each refused with a sentence pointing to GRVY Ops: save or recalculate a draft (needs the main app's attendance range reader), piece-rate draft and approval, approve when overtime counts for the period, Exit settlement, payslip PDF (the jsPDF print engine lives in the main app; the button is disabled). | A thin copy of any of these would be a second engine. | Do them in GRVY Ops as today. |
| P7-4 | `pcoreComputeSlip` is ported and parity proven but only the tests call it. It is groundwork for save and recalculate. Its helpers (`pcorePersonPlan`, `pcorePayable`, strip counts) do drive Due and All staff. | Listed as a known issue, not dead code removal, because the next step needs it. | n/a |
| P7-5 | Mark paid mirrors `_payMarkPaidTx` and `_pindPayCore`: ONE `transactStaff`, every doc re-read inside it, the purchases and piece extensions run in the same transaction, refusal codes `loan-changed`, `passes-changed`, `piece-already-paid` (plus `balance-changed`, `piece-in-main`, `ot-in-main`). Slip, employee balances, loans, advance requests, purchase billing and piece locks are written together or not at all. | Same guarantees as the old code. | n/a |
| P7-6 | Every Phase 7 write sits behind `VITE_PAYROLL_WRITE` (default OFF). With it off the buttons say why and nothing is called. Employee, loan and advance writes made as a side effect of mark paid are allowed by this switch for those documents only (`staffWriteAlso`), not by the Phase 6 switches. | One switch for pay. | Remove the variable, redeploy. |
| P7-7 | Pay access is owner or manager (`isOm`) to view, approve and unapprove, and owners (afnan, ammar) to process (`_canProcessPayroll`). Arfat has no payroll access in the code and none here. A worker is sent Home. | Follows the code. See the differences list below. | n/a |
| P7-8 | No new Firestore rules. The existing rules for `payslips`, `payroll_runs`, `employees`, `loans`, `advance_requests`, `employee_purchases` (billing and credit) and `piece_paid` already allow exactly these writes. Eight real-rules tests were added to the emulator suite (266 passed, 0 failed). | Nothing to publish for Phase 7. | n/a |
| P7-9 | The Reports "Period sheet" tile now links to `/payroll?tab=sheet` instead of a stub. "Advances and loans outstanding" is still a stub (Phase 6 leftover). | Honest about what exists. | n/a |
| P7-10 | The roster screen was cancelled earlier; the nav no longer carries a `phase` marker, and an unknown route shows "Page not found". | No placeholder screens remain. | n/a |
| P7-11 | No real past payroll run was compared. No production credentials exist in this environment; the repo fixtures and the fuzz against the original JS were used instead. | Stated plainly. | n/a |

## W. Where the decided rule and the CODE differ (Phase 7; none of these is "fixed", the JS is ported as it is)

Ammar's rules: 3 lates = 1 day; 3 early leaves = 1 day; 3 missing punch-outs = 1 day; overtime only from minute 31 after shift end, at the person's own hourly rate; 15 minute rounding; 3 hour daily cap; no overtime for piece-rate staff or P3 and above.

- Defaults match the rules: `lateCountBeforeAbsent` 3, `earlyLeaveCountBeforeAbsent` 3, `missingOutCountBeforeAbsent` 3, `otThresholdMinutes` 30, `otRoundMinutes` 15, `otDailyCapMinutes` 180, `otMultiplier` 1, `otMinGrade` P3 (from `js/hrm.js` POLICY_DEFS and `js/hrm-shifts.js`).
- Early leaves and missing punch-outs count only once Shift Templates are ON, and they reduce pay only on or after `earlyLeaveDeductFrom` (blank means report only, nothing deducted). Until then only lates count, fixed at 3. So the rule is not live by default.
- Overtime is OFF until `overtimeActive` is ON, `overtimeFrom` is set and Shift Templates are ON. Nobody earns it by default.
- `otCountFrom` defaults to `shiftEnd`: once the 30 minute threshold is passed, the counted minutes start at the SHIFT END, not at minute 31. Ammar's rule reads "pays only from minute 31". The option `afterThreshold` matches the rule. The JS says this is "not decided yet". ANSWERED (Ammar, 18 Dec 2026): minute 31 is the rule; see section Y, Y-2 (the engine is unchanged, the policy value is staged).
- The daily cap of 180 minutes: FIXED 18 Dec 2026 (section AA, AA-1). Until then it was "a setting, not a limiter" (since 16 Dec 2026 no overtime counts without an approver saying how much to pay, and nothing capped what the approver could approve). Now a day never counts, and an approval never pays, more than the cap.
- People with no grade set earn no overtime until a grade is set. Piece-rate staff are excluded from overtime in the code (`hrm-overtime.js`).
- Because of the above the portal refuses to approve a slip when overtime counts for the period (`ot-in-main`) and sends the person to GRVY Ops.
- Mock versus code: the mock shows approve and mark paid as owner only; the code lets Mustafa do both (rules too). The portal follows the code.
- Rules: `payslips` read is open to every signed-in user except fulfilment (the rules comment says the sign-up thread narrows it). Pay data is therefore readable by any signed-in person who reaches Firestore directly until that lockdown is live. This is a prerequisite for `HRM_ACCESS=all`.

## X. Gotchas found (Phase 7)

- `Date.now()` can differ by 1 ms between the vm side and the TS side, so the purchase and piece parity compare masks `billedAt` and `creditAppliedAt` unless the clock is fixed.
- A `Map` of rows must be iterated, not `Object.entries`, in the fake store helpers.
- `as(w)` in the emulator suite creates a new Firestore instance per call; a transaction must use one instance for all its refs.
- Mark paid with a purchase needs the slip to list the purchase in `purchaseIds` and `periodEnd >= purchase.date`; the rules read the slip with `getAfter` in the same transaction.

# Ammar's answers, 18 Dec 2026

Ammar answered the open questions on 18 Dec 2026. Every row says what was done, and what was deliberately NOT done. No file under `js/`, no `sw.js`, no `firestore.rules`, no `attendance-sync/` changed, and nothing was written to production.

## Y. Decisions (Ammar, 18 Dec)

| # | Question and answer | What was done | Rollback |
|---|---|---|---|
| Y-1 | **DECIDED (Ammar, 18 Dec): Mustafa may approve a payslip and mark it paid.** | Nothing changed in code: the portal already follows the code and the rules (`isOm` approves and unapproves, Mustafa included; processing stays with the owners, P7-7). Removed from the open lists in PROJECT_SUMMARY.md. | n/a |
| Y-2 | **DECIDED (Ammar, 18 Dec): overtime counts from minute 31 after the shift end; the first 30 minutes are unpaid.** In the engine that is `otCountFrom = 'afterThreshold'`. The old code's built-in default is `'shiftEnd'` (and its own text says "not decided yet"). | `otCountFrom` is BOTH a stored policy value (`hrm_policies/main.otCountFrom`, a select on the Policy Engine page) AND a built-in default (`HSHIFT_OT_DEFAULTS.countFrom` in `js/hrm-shifts.js`, ported as `OT_DEFAULTS` in `logic/shifts.ts`). The right fix is the stored value, so **the ported engine was NOT changed** and the golden parity fixtures (`shifts.parity.test.ts`, `overtime.parity.test.ts`, the payroll parity suites) are byte-for-byte as before. The write that makes the decided rule true is a production write I must not run, so it is STAGED as a manual step (PROJECT_SUMMARY.md, step M-OT1: document, field, value, console steps, effect, rollback). In the meantime the portal says so: the Overtime and Shift Timings screens show a banner (`data-testid="ot-countfrom"`) built by `countFromNote` in `logic/overtime.ts`. It is green when the engine counts from minute 31, amber when it counts from the shift end, and then explains the difference with the 7:45 pm example (45 minutes now, 15 under the rule) and what to do. The constant `OT_COUNT_FROM_DECIDED = 'afterThreshold'` names the decided value. Tests: `tests/ammar18dec.test.ts` (engine default still `shiftEnd`, stored `afterThreshold` gives the decided value, the note for unset, `shiftEnd` and `afterThreshold`, the banner on both screens). Why not change the engine default instead: that would silently change every payslip that reads an unset policy and break parity with the main app (which keeps counting from the shift end until the value is stored), and the two apps must agree while both run. | Delete the stored field (the engine default `shiftEnd` returns) or set it back to `shiftEnd` in Policy Engine. |
| Y-3 | **DECIDED (Ammar, 18 Dec): Mustafa reads the Login column, read only.** Only owners write the fingerprint field. | `hrm-portal/rules/user_accounts.rules.txt`: read is the owners, Mustafa (`isMustafa()`), the person's own document and QA. It was `isOM()`, which also let Arfat read, so this is narrower for Arfat. Update stays owners, `fingerprintAllowed` only, a bool. The Employees screen shows the Login column and the read-only fingerprint line to owners and Mustafa, never to Arfat (his read is refused, so no column and no read is attempted), and the fingerprint toggle (the "Sign-in" box) only to owners. Tests: 6 more emulator tests (owner, Mustafa, Arfat with and without claims, worker, other worker, unauthenticated, QA) and 3 screen tests. | Restore `isOM()` in the read rule. |
| Y-4 | **DECIDED (Ammar, 18 Dec): only owners approve, reject and remove loans.** | As built (P6-13). Recorded only. | n/a |
| Y-5 | **DECIDED (Ammar, 18 Dec): the announcements poster is Mustafa for now, plus the owners Afnan and Ammar.** | `announcements.rules.txt`: create and update use a new `anPoster()` = `isOwner() || isMustafa()`. Arfat (a manager) and every worker cannot post, edit, pin, expire or repost; Arfat can still read the feed and the "n of m seen" markers. Portal: new `canPost` on the announcements store (owners and Mustafa); the New announcement button and Edit, Pin, Expire and Repost controls show only to them, the store refuses a write from anyone else before it reaches the server, and the "Who can post" line says so. Arfat sees the feed and the seen counts with a one-line explanation. Emulator: Arfat and the other workers cannot post or edit; Mustafa can post and edit. When HR is somebody else, change `anPoster()` and `useActor().isOm`. | Restore `isOM()` in the two rules and `poster` in the store. |
| Y-6 | **DEFERRED (Ammar, 18 Dec): hierarchy and the org chart come later.** | No work. The chart stays empty until `reportsTo` data exists (P1-7). | n/a |
| Y-7 | **DECIDED (Ammar, 18 Dec): the job opening's "Start date" is the ISSUE date of the opening.** | Renamed everywhere: Post a Job step 1 ("Issue date", `pf-issue`), the review step, the live preview ("Issued ..."), the validation ("Closing date must be on or after the issue date.") and the tests. The opening list and drawer never showed the field. **The stored field was renamed too** (`startDate` to `issueDate`, form field `start` to `issue`), in `data/registry.ts`, `logic/recruitment.ts`, `rules/recruitment.rules.txt` and the emulator tests. Reason: the recruitment rules are PROPOSED and unpublished and no production document has the field, so a rename costs nothing, and a stored name that contradicts the label would mislead whoever reads the data later. The proposed rule now also enforces the sentence the screen shows (`closeDate >= issueDate` when both are set); two refusal cases and one allowed case (close equal to issue) are in the emulator suite. Dev seed: the portal's dev openings already had issue before close (`day(3)` and `day(14)`); the 4 Jan 2027 / 31 Dec 2026 pair was in the MOCK's data only. A test now asserts every dev opening satisfies the rule and uses `issueDate`. | Rename back (one search and replace); the rule line is one clause. |
| Y-8 | `useActor().u` in the dev simulation now keeps a real login name when the simulated session names one (tests sign in as `arfat`); `dev-*` names still map as before. Test-only in effect: no real session is dev. | Needed to test Arfat versus Mustafa. | Revert `p6.ts`. |

## Z. Not verified

- None of the proposed rules is published; the emulator checks the proposals spliced into a copy of `firestore.rules`.
- The live `hrm_policies/main` document was not read, so whether `otCountFrom` is already stored (and as what) is unknown. The Overtime and Shift Timings banner reads it at run time.
- Whether overtime is switched on in production is unknown (off by default).

# AA. Payroll rule changes (Ammar, 18 Dec 2026) - CODE CHANGE TO THE ORIGINAL ENGINE AND THE PORT

**This is Afnan's HRM code (`js/hrm-shifts.js`, `js/hrm.js`, `js/hrm-leave.js`, `js/payslip-screen.js`) and the portal port of it (`hrm-portal/src/logic`). Unlike sections W and Y, the engines CHANGED. Afnan please review.** Both engines were changed identically (parity tests: portal vs original, 0 mismatches). No stored data was touched: saved payslips, approvals and policies are unchanged and nothing is recalculated (no migration). `sw.js` CACHE_VERSION bumped (js files changed). `firestore.rules` and `attendance-sync/` untouched.

| # | Decision (Ammar, 18 Dec 2026) | What changed (both engines) | Rollback |
|---|---|---|---|
| AA-1 | **The 3-hour daily overtime cap is ENFORCED.** Computed overtime minutes per day never exceed `otDailyCapMinutes` (default 180), and approved minutes can never pay above it. | `hshiftComputeOt` / `computeOt`: the rounded minutes are `min(rounded, dailyCapMinutes)`, for every kind of day (weekday, Sunday, holiday). `hshiftOtSummary` / `otSummary`: each tally day is clamped to the cap (`computed`, the approved minutes and the pending minutes), so even a day stored uncapped earlier pays at most the cap. A cap of 0 means no overtime counts. The Policy card text says so. The approval screen (`hshiftOtApprovalBuild`) is unchanged: it already allows only up to what the day computes, which is now capped. | revert the two functions; set the cap to 720 (the maximum the card accepts) to switch the limit off without code |
| AA-2 | **Sundays are exempt from "late".** An arrival after start + grace on a Sunday is not late (Mon-Sat week, Sunday off), the same exemption a public holiday already had. | `hshiftLateCutoff` / `lateCutoff` return null on a day that is a holiday OR not a work day of the person's shift (`!sh.workDay`). With the default week that is Sunday only; a template that lists Sunday as a work day keeps Sunday late (hypothesis: that is what Ammar wants, no such template ships). It applies with Shift Templates ON or OFF (OFF: `workDay` is "not Sunday"). Sunday work still counts as overtime exactly as before (first to last punch, needs approval, now capped at 180 by AA-1): the rule list is silent and nothing in the code contradicts it. `js/hrm.js` has a second, fallback copy of the late cutoff that only runs when `hrm-shifts.js` did not load; it is not changed (never used in the app). | revert the one line in `hshiftLateCutoff` / `lateCutoff` |
| AA-3 | **Overtime hourly rate: UNCHANGED**, basic / working days (26) / actual paid hours (shift length minus lunch). Ammar chose to keep it. | Nothing. | n/a |
| AA-4 | **Unpaid half-day leave docks HALF a day** (it docked a whole day). A full unpaid day is unchanged. | `_computeAttendanceRange` (`js/hrm.js`) and `computeRange` (`attendance.ts`): an unpaid leave day with no punch adds 0.5 to `absent` when `half`, else 1 (`leaveUnpaid` already counted 0.5). The single-person month summary in `js/hrm.js` (`getMyMonthSummary`) does the same. Every place that shows it is consistent: balances already used 0.5 (`_hleaveDayShare`); the attendance leave chip says "(half day)"; `hleaveEntryWords` says "half a day deducted"; the payslip leave note says an unpaid half day is deducted as half a day; the leave policy card text. A correction that marks a day unpaid (`day_unpaid`) is a whole day and is unchanged. | revert `b.absent += lv.half?0.5:1` to `b.absent++` in the 3 places |

## AA-5. Existing slips and tests

- Saved payslips are stored documents; nothing recomputes them. Only a slip drafted or recalculated from now on uses the new rules.
- **Old tests that encoded the old behaviour, changed deliberately:** `tests/hrm-overtime.test.js` (the shared `OT` policy now sets `otDailyCapMinutes: 720` so older tests keep testing what they test; the "cap of 0: everything waits" case now expects nothing counts; a new section tests the cap at 180/120/0/720, Sunday, afterThreshold and the summary); `tests/hrm-holidays.test.js` (the same 720 in its `OT`, because its 4-hour holiday cases test which days count, not the cap); `tests/hrm-shifts.test.js` (the "new = old" generated cases skip Sundays, one Sunday punch in the DAYS fixture moved to a Friday, and a new Sunday section); `tests/hrm-leave.test.js` ("an unpaid HALF day is still a whole absent day" now expects 0.5 absent and half a rate deducted; entry words).
- **Golden fixture changed (`tests/fixtures/hrm-corr-golden.json`, used by hrm-corrections, hrm-leave and hrm-exit tests):** only the one case that exercises the changed rules. Employee A's Sunday 6 Dec arrival at 10:00 is no longer late (`late` 2 to 1; one late fewer in the plain payroll row, which also removes one late-equivalent day), and two overtime days now count 180 (a 300-minute holiday day and a 240-minute Sunday day). Every other leaf is identical (checked leaf by leaf).
- Portal: new `hrm-portal/tests/rules18dec.test.ts`; `attendance.parity.test.ts` gets an unpaid half-day request; `synthetic.paytest.test.ts` expectations updated: the three rule-vs-code items now MATCH the rules (scenario S3: 0 differences on rules R0 to R8), asserted.
- Not changed by design: the old rule-vs-code items that are still open (section W): Shift Templates and overtime off by default, `otCountFrom` still `shiftEnd` until manual step M-OT1 is run, a two-in-taps day read as punched out, exit guard outside the engine.

# AB. The QA test account in the HRM portal (Ammar, 17 Dec 2026 wish; built 18 Dec 2026) - PERMISSIONS CHANGE

Ammar asked: "why is test shut off on it?" Answer: the gate (D6) approved only owner / manager / worker, so `claude@groovy.op` (role `qa`) was refused even under `HRM_ACCESS=all`, and the portal's own screens checked login names (`afnan`, `ammar`, `mustafa`) that `claude` is not. His standing wish (docs/claude/qa-access.md, QA_ACCESS.md, BOARD.md "The QA identity") is that QA sees every page, payroll and HR included, and changes nothing.

| # | Decision | What changed | Rollback |
|---|---|---|---|
| AB-1 | **QA passes the server gate in EVERY `HRM_ACCESS` mode** (owner, managers, all, unset, unparseable), and nobody else's rule changed. | `netlify/lib/hrm-gate.mjs`: `ROLES` gains `qa`; `roleAllowed(mode,'qa')` is true. `hrm-session` and the edge function are unchanged (they call these helpers); the cookie carries `role: "qa"`. | Remove `qa` from `ROLES` and the early return in `roleAllowed`. |
| AB-2 | **QA is never taken on a claim or a table row alone.** The VERIFIED ID token must carry email `claude@groovy.op` AND uid `8TKOO3GKhBb0NSEEK15LFTIAshI2` (the two things `firestore.rules` `isQa()` pins; a test compares both constants with the rules file). A `role: qa` claim on any other email or uid = `unapproved`; the table row also needs the password provider. The edge function also refuses a `qa` cookie whose uid is not the pinned one. | `deriveRole`, `gateDecision` in the same file. The pin is STRICTER than `isQa()` (which accepts either one): a sign-in that has the uid but no email claim gets no cookie. | n/a |
| AB-3 | **Read-only in the portal itself, in three independent layers**, none of which depends on the `VITE_*_WRITE` switches: (1) `data/readOnly.ts` wraps whichever adapter is in use (real, simulated, test) and refuses `set`, `add`, `update` and `transact` before the inner adapter is called; (2) `ScopedStore` write methods (`saveOwn`, `createDoc`, `setStaff`, `updateStaff`, `addStaff`, `updateSelf`, `setOwnById`, `transactStaff`) refuse on their first line when `Actor.readOnly`; (3) `featureOn` returns false for every `*Write` switch for QA, so the stores' own checks refuse too. Also refused first: password change, photo upload, and the sign-up service writes (add / approve / reject / regenerate; list and username check still work). | New `data/readOnly.ts`; edits in `data/scope.ts`, `data/provider.ts`, `data/types.ts`, `config/flags.ts`, `auth/password.ts`, `api/cloudinary.ts`, `api/useSignupApi.ts`. | Delete `readOnly.ts` and the `readOnly` lines. |
| AB-4 | **QA is shown every screen as an owner would see it** (nav is owner-styled already). Screens that check login names now treat QA as `afnan` for VIEWING only (`useActor().u`, the `actingAs` of leave / attendance / requests). Every button that would write is hidden or disabled: the store `can*` / `isOwner` helpers and the screens add `&& !readOnly`. A blue notice on every page says: "This is the read-only test account. You can look at every page, but nothing can be saved or changed." | `stores/p6.ts` and the stores that use it, `stores/leave.ts`, `attendance.ts`, `requests.ts`, `overtime.ts`, `announcements.ts`, `holidays.ts`, `shifts.ts`, `components/Shell.vue`, `SecurityTab.vue`, `ProfileChip.vue`, views `Home`, `MyProfile`, `Notifications`, `Employees`, `Exits`, `Leave`, `KioskRequests`, `AttRequests`. The old per-screen "switched off until VITE_..." banners show for QA too (the switches ARE off for QA); the page notice explains why. | Revert the `isQa` conditions. |
| AB-5 | **Local simulation:** `?devrole=qa` (localhost only, like the other roles) starts a simulated QA session; the profile menu lists `qa` next to the three roles. | `auth/session.ts` (`DevRole`), `components/ProfileChip.vue`. | n/a |
| AB-6 | **`firestore.rules` NOT edited.** The QA read matrix (below) found no gap. | n/a | n/a |

## AB-7. Rules proof (emulator, real `firestore.rules` + the four proposals spliced in)

`tests/rules-emulator-hrm-portal.js` gained a QA section that reads every collection named in `hrm-portal/src/data/registry.ts` (31). For each: wherever an owner or Mustafa can get or list a document, QA can too; QA is refused create, merge-set, update, delete and add on every one; a writing transaction is refused; `ma_accounts` stays refused to QA; and every `allow read` line in the four proposed files starts `isQaRead() ||`. Result: QA can read 30 of the 31. The one nobody can read, QA included, is `attendance_requests` (no rule yet: that is the existing "needs rules" state, not a QA gap). RTDB: `attendance` is `auth != null` read, `false` write, so QA reads it and writes nothing. No proposed rules file needed a change.

## AB-8. What stays blocked / not verified

- **The live check needs `HRM_COOKIE_SECRET` set on Netlify** (32+ characters; Functions AND runtime/edge scope). Without it the gate is closed for everyone, QA included. `HRM_ACCESS` can stay at whatever it is (owner by default): QA passes in every mode. Nothing else is needed. Whether `/hrm/` is deployed and the secret is set is NOT known from here.
- The ID-token verification was exercised only with locally generated keys (as before); QA's real token has not been through it.
- The portal screens were checked in the simulation (`?devrole=qa`, fixtures) and in Vitest; a real QA sign-in on the live site was not done by this change.
- QA reads what the rules let QA read: the portal's data screens show real data only once the proposed rules for kiosk, announcements, recruitment and user_accounts are published (they are not).

## AC. Passkey / fingerprint sign-in and the HRM gate (18 Dec 2026, PR #121)
- **Symptom.** Ammar (owner, login ammar) opens `/hrm/enter.html` and sees "The HR portal is not open to your role yet" (a 403 from `POST /.netlify/functions/hrm-session`), with `HRM_ACCESS=ALL` and `HRM_COOKIE_SECRET` set.
- **Cause (verified in code: `netlify/functions/passkey.js` l.270-272 and `deriveRole`; live behaviour not observed).** The passkey login returns `createCustomToken(uid, {empId?})`; the app signs in with it. That ID token has `firebase.sign_in_provider = 'custom'` and no `email` claim (the function passes none). `deriveRole` only used the USER_DEFS table for `sign_in_provider === 'password'` WITH an email claim, so a passkey sign-in was always `unapproved` -> 403, whatever the switch. Password sign-in was never affected. Hypothesis, unverified: this is what Ammar hit (he may have signed in by fingerprint). The function log line added below will show the real reason code.
- **Fix (server side, fail closed).** New `resolveRole(claims, userDefs, idToken, lookup)` in `netlify/lib/hrm-gate.mjs`. After the token is verified (signature, iss, aud, exp as before): a `role` claim still wins; a password token with an email claim uses the table as before; a **custom** token (any email claim on it is ignored) or a password token without email calls Identity Toolkit `accounts:lookup` with that same ID token and the project's public web API key (`WEB_API_KEY`, equal to index.html's apiKey, test-checked; not a secret, never logged). Accepted only if the lookup returns 200, `localId === sub`, and the email is a USER_DEFS row with role owner / manager / worker, or the qa row with email AND the pinned uid. Any failure, timeout (4 s, AbortController), malformed reply or mismatch = `unapproved`. The role-vs-switch decision (`roleAllowed`) is unchanged, so owner / managers / all modes behave as before. The edge function only reads the signed cookie: no change.
- **Referrer.** The lookup sends `Referer: https://<request host>/`, so a referrer-restricted browser key would accept it. Unverified: whether the key is restricted at all.
- **Diagnostics.** `hrm-session` now logs one line per refusal, `[hrm-session] refused: <code> [provider=.. mode=..]`, never a token or an email. Codes: `method`, `origin`, `rate_limited`, `rate_limited_bad`, `secret_unusable`, `no_bearer`, `token_<reason>`, `role_<reason>` (`claim_role_invalid`, `claim_qa_unpinned`, `email_not_in_table`, `table_role_not_portal`, `qa_unpinned`, `provider_unsupported`, `lookup_unavailable`, `lookup_failed`, `lookup_uid_mismatch`, `lookup_no_email`), `mode_denied`. enter.html's end-user message is unchanged.
- **Signed-out `GET /hrm/` giving a bare 403: left as is.** `isNavigation` in `hrm-gate.mjs` gives the 302 to `enter.html` only to a request that looks like a page load; anything else (curl, fetch) gets 403 so the portal's files and API-style calls are never redirected into HTML. I agree with it.
- **Not verified.** The lookup against the live Identity Toolkit, a real passkey ID token, and the web key's restrictions were not exercised (no sign-in, no live calls). Tests inject the lookup.
- **After merge.** Ammar signs out and signs in again (either way works), hard-refreshes `/hrm/enter.html`. If it still refuses, the Netlify function log for `hrm-session` carries the reason code.

## HRM sidebar collapsed to one portal link (18 Dec 2026, Afnan)

- The HRM sidebar group (Attendance, Employees, Payroll, Leave, Exits, Advances, Loans, Policy Engine) is now ONE item, "HRM" (`#nav-hrm-link`), which calls `window.openHRMPortal()` = same-tab `window.location.assign('/hrm/')`. Same visibility as before: owner and manager only (the old group was `om`-gated).
- The phone bar's HRM button now calls `openHRMPortal()` instead of opening a sheet. `openHRMSheet`, `toggleHRMNav`, `hrmSubItems` and the sub-nav markup were nav-only code and are deleted (no dead code).
- The in-app pages are NOT removed: `showPage('attendance'|'hrm-*')`, their routes, titles and the phone group map are untouched, so `#hash` routes still work as a fallback. Only the nav entries are gone.
- Tests: `hrm-subnav-height.test.js` (tested the removed sub-nav) replaced by `hrm-nav-portal.test.js`; `hrm-leave.test.js` and `hrm-exit.test.js` each lost the assertions that grepped the removed nav/sheet entries (router, title, group map assertions kept).
- Revert: `git revert <merge commit of this PR>` (restores the group, the sheet and the old test). Bump `CACHE_VERSION` again on the revert.

## AD. Switches default ON (18 Dec 2026, Ammar: "everything on now")

| # | Decision | Why | How to reverse |
|---|---|---|---|
| AD-1 | **Every `VITE_*` switch defaults ON** (`src/config/flags.ts`: `envOn`). Unset, `live`, `on`, `1`, `true`, empty and any other value = ON. Only `off`, `0`, `false`, `no`, `disabled` (any case; spaces and quotes trimmed) = OFF. Covers the 11 write switches, `VITE_SELF_SERVICE`, `VITE_KIOSK_REQUESTS`, `VITE_ANNOUNCEMENTS` and `VITE_SIGNUP_BACKEND` (its endpoints `netlify/functions/signup-*.js` exist on main). | The owner set every `*_WRITE` to `live` and redeployed, yet Shift Timings and Holidays still said saving was off, and `VITE_SELF_SERVICE` was never mentioned to him. Exact-match `=== 'live'` plus a build-time-only variable is too fragile to manage by hand. | Set one variable to `off` (Netlify, Environment variables, scope includes Builds, then redeploy). |
| AD-2 | **Root cause of "still off after setting live": verified from code that `live` works** (a build with `VITE_SHIFT_SETTINGS_WRITE=live VITE_HOLIDAYS_WRITE=live` inlines `"live"` into the bundle, checked by grepping the output). Names in the code match the names in the on-screen messages. So the value reached the bundle only if the build saw it. **Hypothesis, unverified (Netlify settings are not readable from here):** the variables did not reach the BUILD (scope without "Builds", or set on a different context, or the redeploy reused a cache or an older deploy), or a value had stray characters (`Live`, a space, quotes: the old test was a strict `=== 'live'`). `VITE_SELF_SERVICE` was simply never told to him (its Attendance Requests screen was off). | n/a | n/a |
| AD-3 | **Unchanged safety:** QA never gets any write switch (`featureOn` `readOnly`, PR #121; the dev simulation too). The gate, rules-based refusals ("needs rules published"), owner-only checks, transactions and the NeedsRules states are untouched. | A switch on is not a permission: the server rules still decide. | n/a |
| AD-4 | Tests that assumed default OFF now set the switch to `off` on purpose (`stubSwitchesOff`, `vi.stubEnv(..., 'off')`): phase2.screens (4), phase3.stores (4), holidays.stores (1), recruitment.stores (2), recruitment.screens (1), phase6 flags (1), signup.api (1). New `tests/flags.defaults.test.ts`. | They simulated "no variable set". | n/a |

Which writes will fail until the rules are published: see `/mnt/project-files/hrm/portal-phase0/still-off.md` (copy of the table is in PROJECT_SUMMARY.md section K).
