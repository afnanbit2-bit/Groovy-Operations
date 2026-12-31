# dev/emulator: run the app on made-up data, with the live system unreachable

Local only. Nothing here is served, deployed or imported by the app. The app is pointed at the emulators by the EXISTING switch in
`js/env.js` (`?env=emulator`, honoured only on localhost; demo project `demo-groovy-ops`, fake API key). No production file is edited.

```bash
node dev/emulator/start.js              # Auth :9099 + Firestore :8080 (npx firebase-tools@13.35.1; needs Java; not a repo dependency)
node dev/emulator/seed.js               # made-up users, 24 POs, 120 activity rows, 16,800 orders (--small skips the orders)
node dev/emulator/serve.js              # http://localhost:8000/?env=emulator
node dev/emulator/rules-proof.js        # PASS = the emulator ENFORCES firestore.rules (an unsigned write is refused); fails if it is in allow-everything mode
node dev/emulator/isolation-proof.js    # PASS = normal load + sign-in made no request to any live address
node dev/emulator/isolation-proof.js --inject-live   # MUST FAIL: deliberately calls 4 live addresses (all still blocked)

# the first new-look screens (Profile, Activity): build the kit, then run the browser test (360px touch + 1280px, light + dark)
(cd ui-kit && npm ci && npm run build)
node dev/emulator/first-screens.js [--only 360-light] [--shots DIR] [--results FILE]   # wipes + reseeds the EMULATOR only; screenshots + a pass/fail table
node dev/emulator/users-screen.js      # the Users screen (owners only), same options
node dev/emulator/monitor-screen.js    # the Monitor screen (owners only); also writes extra made-up activity rows to the EMULATOR
node dev/emulator/hub-screen.js [--only 360x740-light] [--shots DIR]   # Hub phase 0 (full-height chat): 1280x800, 1280x720, 360x740 touch, light + dark; screenshots go to /mnt/project-files/hub-build/proof by default
node dev/emulator/hub-live.js [--only 1280x800-light] [--shots DIR]   # (rules enforced; needs the emulators running, or use hub-browser-suites.js) Hub phase 1 (live groups/messages in hub-db): TWO browsers, Sami and Umair; proofs to /mnt/project-files/hub-build/proof-data
node dev/emulator/hub-rules.js          # loads the hub-db rules CANDIDATE into project demo-hubdb (used by tests/hub-data-emulator.js; the emulator enforces rules on the default database only)
node dev/emulator/hub-browser-suites.js [--only 1280x800-light,360x740-dark]   # hub-live.js + hub-screen.js with the hub RULES ENFORCED (hub-enforce.js loads the candidate, page uses the default db via the emulator-only seam); each on a fresh emulator
node dev/emulator/hub-suites.js          # ALL hub emulator suites (rules + data layer), one fresh emulator and own project id each; needs /tmp/emu (see its header)
node dev/emulator/store-screen.js      # the Store Room reads (Dashboard, Inventory, Log) as a fake store user, owner and worker; writes made-up store items, movements and PO issue requests to the EMULATOR only
node dev/emulator/bugs-screen.js       # the Bug Tracker (Bugs tab) as fake owner and worker; every button is today's bug function; made-up bugs, EMULATOR only
node dev/emulator/courier-screen.js    # Courier Performance reads (Analytics, Record Day view, Log) as fake owner, manager, worker; fingerprints that nothing is written
node dev/emulator/postex-screen.js     # PostEx Overview and Return rate; the sync function URL is answered locally (202) and counted; shared helpers in kit-lib.js, data in courier-seed.js
node dev/emulator/order-lookup-screen.js [--no-scale] [--only 1280-light]   # the Order Lookup screen: made-up PostEx parcels, holds and named orders (EMULATOR only), then a 16,800-orders-past-due scale run
```

To look at a screen by hand (emulator running and seeded, kit built): `node dev/emulator/serve.js`, open `http://localhost:8000/?env=emulator`, sign in
as `abbas` (Profile) or `afnan` (Activity Log, owner only), then in the browser console type `KIT_PILOT_USERS.push('abbas')` (or `'afnan'`) and open the
page again. The flag lives only in that tab: reload and it is off, as for everyone today. A hosted view is not possible without live data: the app needs
Firebase, and the only Firebase reachable here is the emulator on the same machine.

Fake sign-ins (emulator Auth only): `afnan` (owner role, USER_DEFS maps the name), `abbas` (a worker listed in USER_DEFS, so it can edit its own profile) and `testworker` (worker, sign-up style account, not in USER_DEFS),
both with password `Zq7!Kv3#Lm9$Local`. All data is invented and marked `fake: true`.

`isolation.js` is the Playwright helper for any browser test: it aborts and records every non-localhost request (including
`*.googleapis.com`, `firebaseio.com`, identitytoolkit, Cloudinary, Netlify), blocks
service workers, and resolves no foreign host name at all (`--host-resolver-rules`). `report.liveAttempts` is what a test asserts is empty.

Limits: the emulator runs the repo's real `firestore.rules` (start.js copies the file to a temp folder and prints its md5; `rules-proof.js` shows they are enforced; firebase-tools 13.35.1 ignores the rules of a database ARRAY in firebase.json, so the config is one object, and the second database `hrm-db` is not emulated), but the seed bypasses them (emulator-only `Bearer owner`). Another set of ports: `EMU_FS_PORT` / `EMU_AUTH_PORT` for start.js, serve.js and every script. RTDB (attendance)
is not started: pages that read it show their empty state. Cloudinary images do not load (blocked on purpose).
