# Sign-up phone and PC test (for Ammar)

Do this AFTER the rules are published, the client is deployed, the Netlify service account is set, and `live-test.js` has passed
(order: PROJECT_SUMMARY.md, "What Ammar must run manually"). It uses ONE real active employee that you choose (your own record is
fine). Nothing here was run on a phone by the agent that wrote it: every expected result is read from the code, not observed.

Tick PASS or FAIL for each step. On any FAIL, stop, write the step number and what you saw (a screenshot is fine, but never include
a code, a password or a token), and send it to Afnan.

Things to have ready
- The real employee's machine ID, CNIC last 6 digits and mobile number (these must match the employee record, because matching uses them).
- A way to approve: the owner token route in `tools/signup-test/live-test.js` (the HR approve screen is NOT wired yet), or a laptop
  with a terminal. Approving needs the employee to be active, to have a machine ID, and to have no login yet.
- A phone that can check a fingerprint, and a Windows PC that uses the shared factory login (for part B).

## Part A. Phone

### A1. Install or refresh the app
Expected app version: `v441` on this branch when this file was written (`CACHE_VERSION` in `sw.js`, line 13). The merge will bump it,
so read the real number first: open `https://groovyoperations.netlify.app/sw.js` in the phone browser and read the `CACHE_VERSION` line.
1. Open the site in the phone browser. If it was installed before, close the installed app completely, open it again, wait a few seconds, close and open once more (the new version takes over on the second open).
2. If you never installed it: browser menu, "Add to Home screen" / "Install app".
- Precondition: sign-up must be ON for this test (Netlify `SIGNUP_ENABLED=1` and a redeploy, docs/auth/netlify-setup.md section 6). With it off the links are hidden by design.
- Expected: the login screen shows the links "I am new. Create my account" and "I have a code from HR".  PASS [ ]  FAIL [ ]
- If the links are missing you are on the old version. Clear the site data for the page (browser settings) and retry.

### A2. Sign-up screen
1. Tap "I am new. Create my account".
- Expected: screen titled "Request your account" with Full name, Machine ID, CNIC last 6 digits, Mobile number, button "Send request".  PASS [ ]  FAIL [ ]
2. Leave one field empty or wrong (for example Machine ID `12a`) and tap Send request.
- Expected: the field shakes and a hint appears ("Machine ID is 1 to 6 digits." and similar). Nothing is sent.  PASS [ ]  FAIL [ ]

### A3. Request submitted animation
1. Fill the form: name `ZZ TEST WORKER (delete me)`, the real employee's machine ID, CNIC last 6, mobile. Tap Send request.
- Expected: the button animates and ends on "Request submitted" and stays done (tapping again does nothing). The page shows the same message whether or not the details matched a real person (that is by design).  PASS [ ]  FAIL [ ]

### A4. HR approval (you, on a laptop)
1. Follow the on-screen text printed by `node tools/signup-test/live-test.js run ...` (list, then approve with username `zz.test.<digits>`), or use `--auto-approve`.
- Expected: the reply holds a code like `HR-4821-7Q`. It is shown once. The "send to" hint, if the employee has a phone on file, is masked to the last 4 digits.  PASS [ ]  FAIL [ ]
- Check once: approving the same employee a second time is refused ("already has a login" or "open code"). PASS [ ]  FAIL [ ]

### A5. Activation with the code (three ways of typing it)
Go back to the phone. Tap "I have a code from HR". Use a FRESH code for each try only if a try fails; a wrong code counts toward the limit of 5.
1. Type the code with the prefix and capitals, for example `HR-4821-7Q` (your real code).
2. Alternative on a second code: type it in lowercase, for example `hr-4821-7q`.
3. Alternative on a third code: type it with no `HR` prefix, for example `4821-7Q` or `48217Q`.
- Expected: the field tidies the text into `HR-dddd-cc` as you type and only a complete code lets you continue. Any one of the three forms works. Use only ONE of them for the real activation; trying the others is fine as long as you regenerate a code (the same code can be used once).  PASS [ ]  FAIL [ ]
4. Wrong code on purpose (change the last character), tap Activate.
- Expected: one generic message ("That code did not work. Check it and try again, or ask HR for a new one."), the same whether the code is wrong, expired or used. After 5 wrong tries the code is locked and HR must Regenerate.  PASS [ ]  FAIL [ ]

### A6. Password meter
1. Type a short password, then a common one (`password1234`), then one containing the username, then a good one of 12 or more characters.
- Expected: three rules show ticks as they are met ("12 characters or more", "Not too common", "No name or username"); the four-segment strength bar and the "Password strength" text change; the button will not proceed until all three rules are met. A password the server rejects shows a reason under the field.  PASS [ ]  FAIL [ ]

### A7. Confetti and fade
1. With a good password, tap Activate account.
- Expected: a tick, confetti, then the screen fades back to the sign-in page with the toast "Account activated. Sign in to continue." The confetti has never been seen in a real browser by the build agent, so report anything odd (stuck overlay, no fade, sign-in page not shown).  PASS [ ]  FAIL [ ]

### A8. Sign in with the new account
1. Username: the `zz.test.` name you chose. Password: the one you just set. Leave "Remember me" ticked on your own phone. Tap Sign in.
- Expected: signs in and opens the app as a worker (Worker role, no owner or manager pages). A wrong password shows "Wrong username or password. Try again."  PASS [ ]  FAIL [ ]
2. If the phone offers to set up a fingerprint right after sign-in, accept it (this is step A10).

### A9. Worker dashboard shows only the person's own data
1. Open the home screen and any HR / profile / payslip screen that is visible to a worker.
- Expected: only that one employee's own details appear. There is no employee list, no other person's salary, payslips or advances, and no payroll or sign-up queue. A screen that shows an error or an empty state for data that is not the worker's own is fine.  PASS [ ]  FAIL [ ]
- Expected, own data: the worker's own name and balances load (they are read by the employee id the account carries).  PASS [ ]  FAIL [ ]
- Known limit: if the employee record already had a DIFFERENT username, the approve reply warned about it; the record is not changed and the app finds it by employee id. Report it if the home shows no own data.

### A10. Fingerprint login as a worker
Fingerprint sign-in is registered on the phone, after a password sign-in with Remember me ticked (js/auth.js).
1. After A8 the phone asks for the fingerprint once. Accept. Then sign out (profile, Sign out).
2. On the sign-in page type the username. Expected: a "Sign in with fingerprint" button appears (it only shows when this phone holds that person's key). Tap it and use the fingerprint.
- Expected: signs in and opens the same worker view as A9 with the same own data.  PASS [ ]  FAIL [ ]
3. This is the check for the passkey `empId` claim (the server adds `empId` to the custom token so the rules let the worker read their own record). If the home shows the worker's data after a password sign-in but NO own data after the fingerprint sign-in, the claim did not arrive. Write that down: that is the finding.  PASS [ ]  FAIL [ ]
- Not enforced yet: the plan says HR switches fingerprint on per employee (`fingerprintAllowed`), but no code reads that flag (searched `netlify/functions/passkey.js` and `js/`). A new worker can register a fingerprint on their own phone today. Treat it as a known gap, not a test failure.

### A11. Forgot password (not built)
1. On the sign-in page tap "Forgot password?".
- Expected today: a sheet saying passwords are not reset by email, ask Afnan, Ammar or Mustafa. There is NO self-service reset for workers yet (plan phase A3, not built). Whether an owner can reset a sign-up account from Profile, Team is not verified; the underlying function takes an email address, so it may work, but the screen may list only the 16 old accounts.  PASS [ ] (sheet shows)  FAIL [ ]

### A12. Sign out
1. Profile, Sign out.
- Expected: back to the sign-in page; opening the app again does not return to the worker session.  PASS [ ]  FAIL [ ]

## Part B. Windows PC with the shared factory login

The plan (auth-plan.md, section 17) wants password-only sign-in on shared PCs: no "Remember me", no fingerprint or Windows Hello, automatic sign-out after idle. Only the first of those is something you can do by hand; the rest is not built (see the list at the end).

B1. Open the site in the PC browser (Ctrl+Shift+R to force the new version). Check `/sw.js` shows the expected version as in A1.  PASS [ ]  FAIL [ ]
B2. Sign in as the test worker with the password. UNTICK "Remember me" first.  PASS [ ]  FAIL [ ]
- Expected: signs in; no fingerprint set-up prompt (the set-up needs Remember me ticked, a phone-type authenticator, and it does not auto-offer on a computer).
B3. Same own-data check as A9.  PASS [ ]  FAIL [ ]
B4. Sign out, then check nobody can reach the session: browser Back button, then reload.  PASS [ ]  FAIL [ ]
- Expected: sign-in page, not the worker's screens. Do not leave the PC signed in. Sign out is the only protection on a shared PC today.
B5. Open `https://groovyoperations.netlify.app` in a private window after you sign out and sign in as ANOTHER person on the same Windows login (a colleague).
- Expected: the second person sees only their own data. If the first person's name or data appears, FAIL.  PASS [ ]  FAIL [ ]

## After the test
Run the cleanup (dry run first), see `tools/signup-test/live-test.js`: it removes the test Auth user, the account and request records, and clears the username it wrote onto the employee record, so that person can sign up for real later. Then check the HR employee list: the real employee's username field should be as it was.  PASS [ ]  FAIL [ ]

## Known not-yet-built items (so nothing surprises you)
- HR approve screen: not wired. Approval is the `signup-admin` function (curl) until the HR portal thread connects it.
- Self-service forgot password, the alert and the one-hour pay-data block: not built (plan A3, sections 12 to 15).
- Per-employee fingerprint switch (`fingerprintAllowed`) and the "Sign-in devices" card: not built; the flag is written as `false` but nothing enforces it.
- Shared-PC rules (idle sign-out, "Is this your own device?" question, no passkey on shared PCs): no code found for idle sign-out or the question (searched js/auth.js and index.html), so treat as not built.
- Fingerprint login claim propagation (`empId`) is unverified on real devices: A10 is the first real test.
- Confetti and the fade have not been seen in a real browser.
- Act-as ("View as") and an Urdu sign-up screen: no code for them was found (searched js/ and netlify/functions/), so treat them as not built. A bell or notification to HR when a request arrives was not checked; expect none and look at the request list instead.
- Sign-up accounts get role Worker, Viewer, Store, Packing or Fulfilment only. Manager or lead roles are never given by sign-up.
