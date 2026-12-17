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
| D6 | Server role mapping is stricter than the portal's nav mapping: only `owner`, `manager`, `worker` are approved. `store`, `viewer`, `qa`, `packing`, `fulfillment`, `csr_lead`, `designer`, `creator_content_ops_lead` and unknown = `unapproved` = no cookie | Brief: unknown or missing role = no access. The nav shows these as "worker" for display; the server must not. Consequence: with `HRM_ACCESS=all`, a Store Manager or QA account is still refused until a claim `role: worker` exists for them. | add rows to `ROLES` handling in `deriveRole` |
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
- HR poster identity: "owners, managers and HR can post" is not expressible today: HR who are not afnan/ammar/mustafa/arfat have no role or claim. The proposed announcements rule uses isOM(). Question for Ammar: a claim or an email list for HR posters.
- Birthdays have no data source (no birth date stored anywhere).
- `employees` and `payslips` reads are still any signed-in non-fulfilment user today; the sign-up thread's narrowing (own record, or `employeeId == empId claim`) is not in the file. The portal queries as if it were.
- `staff_directory` is not readable by workers or by Arfat today; My Team and the public profile keep reading `user_profiles` (unchanged from Phase 1).
- Client clocks: `createdAt`, `readAt`, history `at` are `Date.now()` values (a rule cannot require `request.time` and keep the write offline-safe). Same as the main app.
- Transactions: the adapter has none. A decision is read-fresh-then-write; a concurrent decision is caught server-side by the existing rev + 1 / status rule.
- The build prints an esbuild CSS warning ("Unexpected '='", combined stylesheet line 3038). Hypothesis, unverified: it is the banner comment at `portal.css:84` (Phase 1 code, not changed in Phase 2); the build succeeds and the output is unaffected.
