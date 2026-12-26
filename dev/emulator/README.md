# dev/emulator: run the app on made-up data, with the live system unreachable

Local only. Nothing here is served, deployed or imported by the app. The app is pointed at the emulators by the EXISTING switch in
`js/env.js` (`?env=emulator`, honoured only on localhost; demo project `demo-groovy-ops`, fake API key). No production file is edited.

```bash
node dev/emulator/fetch-sdk.js          # once: copies the 4 Firebase web SDK files (code only) into dev/emulator/.cache (git-ignored)
node dev/emulator/start.js              # Auth :9099 + Firestore :8080 (npx firebase-tools@13.35.1; needs Java; not a repo dependency)
node dev/emulator/seed.js               # made-up users, 24 POs, 120 activity rows, 16,800 orders (--small skips the orders)
node dev/emulator/serve.js              # http://localhost:8000/?env=emulator
node dev/emulator/isolation-proof.js    # PASS = normal load + sign-in made no request to any live address
node dev/emulator/isolation-proof.js --inject-live   # MUST FAIL: deliberately calls 4 live addresses (all still blocked)
```

Fake sign-ins (emulator Auth only): `afnan` (owner role, USER_DEFS maps the name) and `testworker` (worker, sign-up style account),
both with password `Zq7!Kv3#Lm9$Local`. All data is invented and marked `fake: true`.

`isolation.js` is the Playwright helper for any browser test: it aborts and records every non-localhost request (including
`*.googleapis.com`, `firebaseio.com`, identitytoolkit, Cloudinary, Netlify), serves the Firebase SDK from the local cache, blocks
service workers, and resolves no foreign host name at all (`--host-resolver-rules`). `report.liveAttempts` is what a test asserts is empty.

Limits: the emulator runs the repo's real `firestore.rules`, but the seed bypasses them (emulator-only `Bearer owner`). RTDB (attendance)
is not started: pages that read it show their empty state. Cloudinary images do not load (blocked on purpose). The SDK files are fetched
once from the public CDN by `fetch-sdk.js`, outside any isolated run.
