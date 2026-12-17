# Netlify setup for employee sign-up

Written 17 Dec 2026. What is verified here comes from the repo code; what describes the Netlify or Firebase web screens is from
general knowledge of those products and NOT checked in this session (no Netlify or Firebase access), so button names may differ
slightly. Do these steps yourself. Never paste the key anywhere except the Netlify value field.

## 1. What needs setting

The three sign-up functions (`signup-request`, `signup-admin`, `signup-activate`) start firebase-admin from the environment variable
`FIREBASE_SERVICE_ACCOUNT` (`netlify/lib/signup-server.js`, `getAdmin()`). Its value is the Firebase service account JSON for project
`groovy-gatepass`, the whole file contents as one value.

CHECK FIRST whether it already exists. Other functions already read the same variable (`admin-reset-password.js`, `admin-rename-display.js`,
`iclock.js`, `board-reminder.js` and others), and the rules notes list it among the server-side secrets. If it is already set for
Production, you do not need a new key: skip to section 4 (verify). Do not generate a second key "to be safe": every new key is one
more secret to guard.

## 2. If it is missing: create and set it

1. Firebase Console, project `groovy-gatepass`, the gear icon, Project settings, tab "Service accounts".
2. Button "Generate new private key", confirm. A `.json` file downloads to your computer. (If the Console shows a role choice, the
   default Firebase Admin SDK account is what the other functions use.)
3. Open the file in a plain text editor, select ALL of it, copy.
4. Netlify: open the site, Site configuration, Environment variables, "Add a variable" (single variable).
   - Key: `FIREBASE_SERVICE_ACCOUNT`
   - Value: paste the whole JSON.
   - Mark it secret if the form offers "contains secret values".
5. Scopes and contexts (the decision). Recommended: Production ONLY.
   - Scopes: it is needed by Functions and at Runtime. It is not needed at build time (the build is only file copying; `netlify.toml` has no build command).
   - Contexts: tick Production only. Leave Deploy Previews and Branch deploys unset.
   - Why: a preview deploy of a pull request with the key set would let that preview's code write to the live Firestore and create real Auth users. Without the key, previews answer the sign-up functions with a generic 500, which is harmless. The cost: you cannot test sign-up on a preview URL. The emulator self-test and the live test cover that.
6. Save, then delete the downloaded file from your computer and the Downloads folder trash.
7. Variable changes only apply to NEW deploys. Netlify, Deploys, "Trigger deploy", "Deploy site". Wait for the deploy list to show it published; you read that list (the repo cannot see it).

## 3. Optional: SIGNUP_CODE_PEPPER

Without it the code hashes are keyed from the service account (`pepper()` in `signup-server.js`), so rotating the service account key
silently invalidates every open activation code. An explicit pepper avoids that. It is optional, and it is better set BEFORE the first
code is issued: changing it later also invalidates open codes (HR presses Regenerate).
1. Make a random value of at least 16 characters (the code ignores anything shorter). For example, in a terminal: `openssl rand -hex 32`. Keep it out of chat.
2. Netlify, Environment variables, add `SIGNUP_CODE_PEPPER`, same scope as above (Production only), Functions and Runtime.
3. Deploy again.

## 4. Verify the functions have the variable, without printing it

There is NO endpoint that reports "configured: true/false" for this variable (the only `configured` answers in the repo belong to
`image-search.js` and the Instagram function, which are about other keys; `board-seed.js` and `board-reminder.js` answer 503 "not
configured" but they are not the sign-up path). Use this harmless check instead, read from the code (not run):

```
curl -s -o /dev/null -w "%{http_code}\n" -X POST https://groovyoperations.netlify.app/.netlify/functions/signup-admin \
  -H 'Content-Type: application/json' -d '{"idToken":"x","action":"list"}'
```
- `403`: the function started firebase-admin with the key, looked at the fake token and refused it. Configured. (Code path: `getAdmin()` then `verifyOwner()` returns null, `NOPE` with 403.)
- `500`: firebase-admin could not start, which is what a missing or malformed `FIREBASE_SERVICE_ACCOUNT` produces (`JSON.parse(undefined)` throws inside the handler's try block). A 500 can also be a Google outage, so read Netlify, Functions, `signup-admin`, logs: the line `signup-admin failed` followed by a short error code, never a value.
- `404`: the functions are not deployed yet (the sign-up code is not on the deployed branch).
- Nothing in this check writes anything: the token is refused before any database access.

A stronger check once it says 403: the live test (`node tools/signup-test/live-test.js run ...`), which makes a request, approves it with your owner token, activates and signs in.

## 5. Rollback

- Fastest, stops sign-up on the server: in Netlify delete the `FIREBASE_SERVICE_ACCOUNT` value for the scope you added, then redeploy. BUT other functions (password reset, rename, the attendance device endpoint `iclock`) use the same variable: if it was already set before this task, DO NOT delete it. Remove only `SIGNUP_CODE_PEPPER` (open codes die, HR regenerates).
- Stop only sign-up while keeping the service account: turn the switch off (section 6): remove `SIGNUP_ENABLED` (or set it to `0`) and redeploy. That is the normal way and needs no code change. Last resort: redeploy the previous successful deploy from Netlify, Deploys, a past deploy, "Publish deploy".
- If you generated a new key and want it gone: Firebase Console, Project settings, Service accounts, "Manage service account permissions" (opens Google Cloud), the account, Keys, delete that key. Then set the previous value again in Netlify and redeploy.
- Rollback leaves data in place (`signup_requests`, `user_accounts`). Test data is removed with `live-test.js cleanup`.

## 6. The sign-up switch: SIGNUP_ENABLED (default OFF)

Added 17 Dec 2026. Sign-up is OFF until you turn it on. Verified from the repo code and tests (`netlify/lib/signup-server.js` `signupEnabled()`); what the Netlify screens look like is from general knowledge and not checked here.

- The variable is `SIGNUP_ENABLED`. It counts as ON only when its value is exactly `1` or `true` (any case, spaces ignored). Unset, empty, `0`, `false` or anything else means OFF. Merging the PR therefore does NOT open sign-up.
- While OFF: `signup-request` and `signup-activate` answer HTTP 503 with `Sign-up is not open yet.` (same JSON shape as any other refusal, `{ok:false,error}`), and the login screen hides "I am new. Create my account" and "I have a code from HR" (it asks the public `signup-status` function, which answers `{open:false}`). A direct visit to the sign-up or activate screen shows "Sign-up is not open yet. Ask HR." If `signup-status` cannot be reached the page stays closed.
- `signup-admin` (owner only) works whether the switch is on or off, so HR can still list, approve, reject and regenerate. Its list reply includes `signupEnabled` (true or false).
- Turn ON: Netlify, Site configuration, Environment variables, add `SIGNUP_ENABLED` = `1` (Production scope), then trigger a new deploy (variables are read at deploy time for functions; a redeploy is the safe way to be sure). Check: open `/.netlify/functions/signup-status` in a browser, it must show `{"open":true}`; then reload the login screen (a phone with the installed app may need a second open to pick up the new `sw.js`).
- Turn OFF: delete the variable (or set it to `0`) and redeploy. `signup-status` then shows `{"open":false}`. Requests already queued and accounts already made are untouched.
- Rollback of the whole feature: see section 5. The switch needs no rollback of its own: unset means off.
- Order: turn it on LAST, only after the live test and the phone test have passed (PROJECT_SUMMARY.md, ordered runbook). The live test itself needs the switch ON while it runs (it prints a clear message on a 503); turn it back off after cleanup if the phone test is not done yet.

