# Login And Phone (moved verbatim from CLAUDE.md)

## Login, Remember me and the fingerprint lock (26 Sept 2026)

Afnan sent a phone mockup of the login (dark + light) and asked for the
phone logic around it: theme, saved passwords, fingerprint. `js/auth.js`,
section "Login, persistence and the app lock"; markup in `index.html`
(`#scr-login`, `#scr-lock`); `tests/login.test.js`; a `smoke-layout`
fragment `login — the sign-in screen and the fingerprint lock`.

- **A LIVE BUG FIXED WITH IT: "Remember me" never kept anyone signed in.**
  It saved the username only; the restore in `onAuthStateChanged`
  (`js/shared.js`) needed sessionStorage `'u'`, which a phone clears every
  time the installed app is closed — so everyone retyped their password on
  every open. The restore now finds the account by the signed-in **email**
  and follows the person's choice (`_authRestoreDecision`, pure, tested):
  Remember me ticked → `_authKeepIn()` (IndexedDB, else `browserLocalPersistence`) + flag
  `groovy-keep-signed-in='1'`; unticked → `browserSessionPersistence`. A
  session from the old build with no flag is kept only if the old build had
  remembered that username. `setPersistence` and both persistences are
  bridged in `index.html`.
- **A second tab no longer signs the first one out** (Dec 2026). `getAuth()`
  moves a sign-in it finds in localStorage to IndexedDB, and the tab that made
  it lost its user. A kept sign-in now goes to IndexedDB at once, where
  `getAuth()` (this app and the HRM portal) looks first. When the sign-in does
  end under an open app, `_authGone` shows a bar: "You are not signed in any
  more, so nothing can be saved." The page is not reloaded by itself.
- **THE APP NEVER STORES A PASSWORD.** "Save password" is the phone's own
  manager: the login is a real `<form>` (`autocomplete=username` /
  `current-password`, a submit button — the password field no longer calls
  `doLogin` on Enter, or the form would sign in twice), and on success, only
  with Remember me ticked, the password is OFFERED via
  `navigator.credentials.store(new PasswordCredential(...))`. A test asserts
  the password appears nowhere in app storage.
- **Fingerprint = APP LOCK, Afnan's choice over passkey sign-in.** WebAuthn,
  platform authenticator, `userVerification:'required'`; the credential id
  is kept in `localStorage['groovy-applock']` per uid, nothing goes to a
  server and the app never sees a fingerprint. It locks a kept session on a
  **cold open** (not a same-tab reload) and after **5 minutes** in the
  background. It opens only when the authenticator data's **UV bit** is set
  (presence alone is refused). It **never strands anyone**: no record, no
  WebAuthn, or an old cached `index.html` with no `#scr-lock` → straight
  in; "Use password instead" signs out to the login — **always, since
  `0a0df4b` on the Master Accounts branch (V1):** for an owner whose books
  could not come off the device it used to reload into the app, unlocked;
  now the lock stays up until the sign-out is done. `_lockDone(verified)`
  says whether a fingerprint was really checked; the app lock ignores it
  (so "straight in" above still holds) and only Master Accounts' own unlock
  acts on it (V9). Offered once per
  person per device after a Remember-me sign-in; switched in **Profile →
  Fingerprint lock**. It guards an unattended phone; it is not a login on a
  new device. **Passkey sign-in (fingerprint INSTEAD of the password) was
  the other option** — it needs a Netlify function to verify the assertion
  and mint a custom token, and was deliberately not built.
- **Forgot password?** opens a note, not an email: `@groovy.op` inboxes are
  not real, so it names who can set a new one (Afnan, Ammar, Mustafa).
- **The wordmark is cropped, not re-drawn**: the PNG is "groovy® OPERATIONS"
  on one line; `.login-mark` shows its first 448 of 744px and OPERATIONS is
  spaced text. The theme pill cycles Light → Dark → Auto and writes the same
  `groovy-theme` key Profile → Appearance does.
- **The login does not scroll (fixed 26 Sept, from Afnan's phone).** It
  was a page in the document flow under `body{min-height:100vh}`; on
  Android `100vh` is the LARGE viewport while the card was `100dvh`, so the
  document was taller than the card and the screen scrolled onto a bare
  strip. **That cause is reasoned, not reproduced** — an iframe's vh equals
  its dvh, so the sandbox cannot show the difference. `#scr-login` is now
  `position:fixed` at `100dvh` with its own `overflow-y:auto` and
  `overscroll-behavior:none`, and `html.gv-login` (added at load, removed
  in `startApp`) stops everything behind it scrolling. Measured at 390px
  wide: nothing scrolls at 844/740/667px, nor at 420/380px (keyboard open,
  where the heading, subtitle, footer and theme pill hide). **600px scrolls
  24px**, with Sign in still on screen. The first cut stretched the card to
  the layer, which squashed Sign in to **22px** with the keyboard open —
  the card is `flex-start` + `min-height:100%` and its children don't shrink.
- **The fingerprint choice is ON the login screen now** ("Unlock with
  fingerprint next time", `#login-bio`, 26 Sept). Afnan signed in twice on
  v207/v208 and never got the lock: it was only offered in a card 1.5s
  after the app opened, and that card was marked "offered" when SHOWN, so
  an unseen card never came back. **Which of the two it was is not known**
  — no log from the phone. The row shows only where
  `isUserVerifyingPlatformAuthenticatorAvailable()` says yes AND Remember
  me is ticked; ticked → `_lockEnableAfterLogin()` asks straight after
  sign-in; unticked while the lock was on → turned off. A refusal inside
  1s (Safari: WebAuthn outside a tap, no dialog shown) falls back to the
  card, whose button is a tap; a later refusal is a cancel and is left
  alone — a timing heuristic, labelled as one. The card is now marked
  offered only when ANSWERED.
- **The nitty-gritty round (27 Sept, second recording).** Read frame by
  frame; every item was real: (1) Chrome's blue **tap highlight** made the
  eye, key and Remember-me row look "selected" — `-webkit-tap-highlight-color:
  transparent` on `#scr-login,#scr-lock,.topbar`, each control has its own
  `:active` press state, keyboard keeps `:focus-visible`; (2) **Sign in
  stuck grey** — a `:hover` sticks on touch, so all login hover styles live
  in `@media (hover:hover) and (pointer:fine)` (asserted); (3) Chrome's
  **"Sign in as" list** showed blank avatars — a `PasswordCredential` can
  carry `name` and `iconURL`, so the credential is stored again once the
  profile photo is known (`_loginStoreCredIcon`, called from
  `profileApplyToSession`; the password is held IN MEMORY for ≤30s for
  that, never written). Accounts Chrome saved on its own get a picture only
  after that person signs in on the new build; (4) closing that list
  showed a red error — silent now; (5) **Forgot password** is a bottom
  sheet OUTSIDE the form, not a box that shoved the page up; (6) after the
  fingerprint the login sat still for ~1.5s — the button now says "Waiting
  for your fingerprint…" / "Signing you in…" and the rest of the form steps
  back (`is-busy`), and every sign-in FADES the login out (`_loginLeave`,
  230ms) instead of cutting; (7) the phone **top bar** wrapped "Change
  password" and pushed Sign out off the screen — below 600px it keeps logo,
  bell and avatar; **Sign out moved onto the Profile card** (the avatar),
  which already had Change password.
- **Pull-to-refresh REBUILT from Afnan's screen recording (27 Sept).**
  Read frame by frame (cv2, 90fps): every release was a hard cut to a
  blank page (brightness 42 → 12.5 in ONE frame), then the entrance
  animation replayed for ~0.8s, then the fingerprint row popped in late
  and shoved the form up. Now a pull is a CHECK, not a reload:
  `_ptrRefresh` asks the service worker for a new build and returns
  `'current'` (the ring turns into a tick, "Up to date", a double-pulse,
  the card springs home — the page never goes away) or `'update'` (only
  when a worker actually installed: "Updating…", the card fades, reload,
  and `html.ptr-return` from the `<head>` script skips the entrance so it
  reads as one screen). The fingerprint row is decided at load from the
  remembered answer (`groovy-bio-capable`), not popped in later. The
  bubble only moves and grows; only the ARC rotates (turning the whole
  bubble swung the arrow sideways and tipped the label over), and the
  arrow flips with `scaleY(-1)`, never through sideways. Behind the card,
  on a phone, the layer is `--surface`. **Haptics** (`navigator.vibrate`,
  Android only; iOS has no API): 8ms tick at the threshold, 14ms on
  release, `[10,50,16]` when done, `[10,40,10]` on an update. Chrome drops
  vibrate until the page has been tapped once, so the very first
  threshold tick on a fresh page can be silent. **Verified by driving a
  real touch gesture in headless Chromium** (playwright-core + CDP
  `Input.dispatchTouchEvent`, per-frame transform log): 263 frames, the
  card never jumps more than 5.8px a frame, no reload on the current path.
- **Pull down to refresh on the login and lock screens is OURS**
  (`_gvPullToRefresh`, js/auth.js), because `overscroll-behavior:none` —
  the no-scroll fix — also switches off the browser's own. Rubber band
  `128·(1−e^(−dy/140))`, refresh at 72 (≈120px of finger), a ring that
  fills, an arrow that flips with a buzz, the card following at 0.4×. It
  only starts at `scrollTop 0` (with the keyboard open the drag is a
  scroll) and takes the gesture with `preventDefault`. A release first asks
  the service worker to `update()` (≤2.5s) and then reloads — so a pull
  also brings in a new build, which a plain reload behind a cache-first
  worker does not promise. Driven in `tests/login.test.js`.
- **FINGERPRINT SIGN-IN (passkeys) — 26 Sept, REVERSES "not built".**
  Afnan tried the lock and reported "it does not log in by fingerprint":
  he wanted a fingerprint button ON the login screen. He chose "both":
  - **Two hosts, one rpId (Related Origin Requests).** rpId is FIXED to `groovyoperations.netlify.app`; `https://ops.groovypakistan.com` is a related origin (`RELATED_ORIGIN_HOSTS` in passkey.js + `/.well-known/webauthn`, keep identical). Origin stays the real page origin. Previews keep their own rpId.
  - `netlify/functions/passkey.js` is the boundary. `register-options` /
    `register` (caller's verified ID token) store `passkeys/{credentialId}`
    = the PUBLIC key (SPKI), alg, rpId, uid **from the token**, signCount.
    `login-options` / `login` verify: single-use 2-min challenge (read and
    deleted in one transaction), `webauthn.get`, the challenge, the
    **signed** origin (exactly `https://groovyoperations.netlify.app` or a
    `--groovyoperations.netlify.app` preview), rpIdHash, UP **and UV**, the
    ES256/RS256 signature, a non-regressing counter, and a live, enabled
    Firebase user; only then `createCustomToken(uid-stored-with-the-key)`.
    `passkeys` and `passkey_challenges` have **no** `firestore.rules` block
    (default deny — asserted), so no client can touch them and **no
    republish was needed**.
  - One fingerprint sets up both: `lockEnable` registers the passkey and
    uses the same credential id as the lock record. Server unreachable →
    the lock still turns on locally, and the toast says sign-in did not.
    Needs `getPublicKey()`/`getAuthenticatorData()` on the response
    (current Chrome/Safari).
  - Login screen: **"Sign in with fingerprint"** (`#login-finger`, shown
    when this phone holds a passkey record, `localStorage['groovy-passkey']`,
    by username) → `signInWithCustomToken` (bridged in index.html). A 404
    (key removed) forgets it locally. A **key button in the password
    field** (`loginFillSaved`) asks Chrome's password manager for the saved
    password via `navigator.credentials.get({password:true})` and signs in;
    Chrome only, and whether Chrome wants a fingerprint first is ITS setting.
  - `tests/passkey.test.js` (56) runs the function with REAL P-256 and RSA
    keys, byte-built authenticator/client data, and every refusal (replay,
    other key, no UV, other challenge/origin/rpId, expired, unregistered,
    copied counter, disabled/deleted user, stealing a key id, removing
    someone else's); six guards reverted and caught. **Unverified:** that
    `FIREBASE_SERVICE_ACCOUNT` can sign custom tokens (it must hold a
    private key — the other functions only prove it can read/write), and
    what a real phone sends. Afnan's phone is the first real test.
- **"Choose an account" is OUR sheet, not Chrome's (27 Sept, recording 3).**
  The key opened Chrome's full-screen "Sign in as" list with blank grey
  avatars (Afnan's own row had his picture — the `iconURL` fix worked — but
  every account Chrome saved by itself had none). That window is Chrome's: no
  site can size, style or add pictures to it. The key now opens
  `#login-accounts`, a half-height sheet (`.login-acct-list` ≤52vh, scrolls)
  listing the accounts that signed in HERE with Remember me
  (`localStorage['groovy-accounts']`, {u:{name,photo,at}}, recorded on every
  password and passkey sign-in; most recent first). **Chrome's own list
  cannot be read by any site**, so accounts Chrome saved before this shipped
  appear once that person signs in again. **Photos cannot be read before
  sign-in** (user_profiles needs a signed-in reader), so after any sign-in
  `_profileCacheAccountPhotos` (js/profile.js) refreshes the picture of
  every account ALREADY on the list from the team directory — one
  `user_profiles` read, only when there is someone besides you; a refresh
  never adds anyone. A photo must be an anchored
  `https://res.cloudinary.com/` URL; names are `textContent`. A row with a
  fingerprint key on this phone signs straight in; any other fills the
  username and focuses the password. "All saved passwords" still opens
  Chrome's list; with nobody on the list the key goes straight there.
- **The app frame cannot be selected, saved or searched (27 Sept).**
  Afnan's recording: a long-press on the logo opened Chrome's image menu
  (Copy / Download / Share / Open in Chrome), a long-press on text started
  a selection that spread over the screen, a tap on text raised Google's
  "Tap to search", and the logo dragged off as a picture. `user-select:none`
  + `-webkit-touch-callout:none` on the login, lock and the app's CHROME
  (`.topbar,#sidebar,#mob-nav,.mob-sheet,.login-sheet,#gv-overlay`, every
  `button`/`label`); inputs keep `user-select:text`; `img{-webkit-user-drag:
  none}` everywhere. Chrome/Android still opens its long-press menu without
  JS, so js/auth.js `preventDefault`s `contextmenu`, `dragstart` and
  `selectstart` inside `_GV_FRAME` — never in a field or contenteditable.
  **Page content stays selectable on purpose** (copying a PO number is daily
  work), and Mood Boards keeps its own menus (not in the frame; the 30
  smoke-phone checks still pass). Verified in headless Chromium by
  dispatching the events and reading computed styles.
- **"Saving…" only for a save somebody made (27 Sept).** Afnan: it said
  Saving as soon as the app opened. Every Firestore write goes through the
  `__bootApp` wrap, and a write slower than 260ms raised the blocking
  overlay — including the app's OWN start-up writes (sign-in log, profile
  row, The Board's `boardLastSeenAt`). `_gvWriteStart` (js/shared.js, a
  cross-track file — one rule added) now also treats a write as ambient,
  i.e. silent, when (a) `Date.now() < _gvQuietUntil` — `startApp` opens an
  8s window with `window._gvQuietFor(8000)` — or (b) nobody has tapped or
  typed in the last 5s (`_gvLastInput`, capture-phase `pointerdown` and
  **`keyup`** — not keydown, because The Board's test counts the document's
  keydown listeners). A save after a tap still says Saving…. The handover:
  the login fades out (`_loginLeave`) and `#scr-app` fades up
  (`.gv-enter`, 420ms); The Board's first paint is a shimmer skeleton
  (`_tbSkeleton`, reusing `.gv-skel`) instead of the word "loading…".
- **Swipe down closes a login sheet (27 Sept)** — Afnan: "down to close
  does not work"; it had never been built. `_loginSheetDrag` on both sheets:
  the card follows the finger 1:1, the backdrop fades with it, release closes
  past a third of the card's height or on a flick (>0.45px/ms), else springs
  back; in the account list it only takes over at `scrollTop 0`. Sheet
  touches `stopPropagation` and the pull-to-refresh also ignores any touch
  starting in `.login-sheet`. **Verified by driving CDP touch gestures in
  headless Chromium** (short drag → stays, long drag → closes, flick →
  closes, both sheets, refresh never fired). Note for re-testing: a CDP
  touch event takes ~50ms to land when the page has listeners, so a "fast"
  10px-step gesture measures ~0.2px/ms — use 45px steps to simulate a flick.
- **Busy = the whole button, never a spinning icon (27 Sept).** Afnan: a
  rotating fingerprint while signing in "is stupid". While the phone and
  the server answer, a sheen sweeps across the button (`loginSheen`, a
  `::after` at `z-index:-1` inside `isolation:isolate`, so it sits over the
  button's fill and under its text) and the outlined fingerprint button's
  border breathes; on success the button turns to "Signed in" and FILLS
  solid (`.ok`) for 260ms before the login fades. Same on the password
  button. The outlined button needed a stronger sheen (.42) — at .30 it was
  invisible over no fill, seen in a render, not guessed. Tests assert no
  rule spins the icon.
- **Desktop: "Sign in with a passkey" (27 Sept).** Afnan: the phone shows
  the fingerprint lock, the desktop "does not hold fingerprint". A
  passkey lives on the device that made it, so a computer has no local
  record. On a computer (`_loginIsDesktop`: ≥561px, `hover:hover`,
  `pointer:fine`) the button now shows anyway, labelled "Sign in with a
  passkey", and asks for a DISCOVERABLE credential (no `allowCredentials`)
  — the browser then offers a passkey synced to its account, or "use a
  phone" (QR → the phone's fingerprint, the `hybrid` transport). The
  server needs no change: it finds the uid from the credential id. Keys
  are registered with `residentKey:'preferred'`. **Unverified:** whether
  the key Afnan's Samsung made is discoverable/synced (it depends on which
  passkey provider the phone used — Google Password Manager or Samsung
  Pass); the QR route works whenever the phone's key is discoverable.
- **Chrome's own "Use saved password?" sheet is not the fingerprint lock.**
  The lock comes AFTER a Remember-me sign-in (offered once) and then
  replaces the login on every reopen. Asking for a fingerprint before
  Chrome FILLS a password is Chrome's setting, not the app's.
- **Recording 5 (27 Sept): fingerprint sign-in never came back.** On a
  phone signed into by five people, the "next time" box was still offered
  and "Sign in with fingerprint" never appeared — i.e. NO sign-in key was
  ever saved on that phone, so the server half of the set-up failed. **The
  failure's text was not in the recording, so its cause is NOT known.**
  Three logic bugs that made it permanent are fixed: (1) `doLogin` gated
  the set-up on the LOCK record, so a lock left behind by a failed server
  half made ticking the box do nothing forever — it gates on
  `passkeyFor(u)` now; (2) unticking only cleared the lock and left the
  sign-in key, it calls `lockDisable({quiet:true})` now; (3) the box and
  the fingerprint button looked at ANY key on the phone, they follow the
  TYPED username now (repainted on input and on picking an account).
  The failure reason is kept per username (`groovy-passkey-err`,
  `passkeyError`) and Profile shows it with **Set up fingerprint sign-in**,
  hydrated with `textContent`. Hedge, labelled: `passkey.js`'s origin check
  also accepts the request's own Host and Netlify's `URL` /
  `DEPLOY_PRIME_URL` / `DEPLOY_URL` (a custom domain would have been
  refused with 403), and a 403 now names the origin it saw. **If it still
  fails, Profile shows the exact reason — ask for that text.**
- **NO TICK BOX (27 Sept, Afnan) — REVERSES "the fingerprint choice is
  ON the login screen".** *"it should be the case after first login …
  when a fingerprint is not registered it should direct to sign in and
  when sign in is done later it should use fingerprint."* The
  "Unlock with fingerprint next time" row is DELETED (markup, CSS, the
  `l-bio` reads). Now: (1) a password sign-in with Remember me, on a phone
  that can check a fingerprint, with no key for that username here, asks
  the phone to set it up straight away (`_fpShouldSetUp`, the whole rule);
  (2) cancelling that dialog is remembered per username
  (`groovy-fp-declined`, `_fpDeclined`) so it does not nag every sign-in —
  Profile → Turn on clears it; (3) when the LOGIN SCREEN comes up
  (`_loginAutoFinger`, called from both `scr-login` display sites in
  `js/shared.js`) and the username in the field has a key on this phone,
  the fingerprint is asked for at once — once per page load, never right
  after a deliberate sign-out or "Use password instead"
  (`sessionStorage['gv-no-auto-fp']`, set by both), never on a computer;
  a quiet refusal (the browser wanting a tap) leaves the button. An
  unticked Remember me no longer touches an existing key.
  `window.loginBioSync` survives only as a repaint of the button (the
  Remember-me box and cached markup call it). **Unverified on a phone:**
  whether Chrome on Android shows the fingerprint dialog without a tap —
  if not, the button is what works.
- **Desktop is a SPLIT SCREEN (28 Sept, Afnan: "this is not right for
  desktop view").** At `min-width:1024px and min-height:560px` the login is
  a brand half (`.login-brand` in `#scr-login`: wordmark, "People. Products.
  Progress.", one line of what is inside) and a form half without card
  chrome; the form's own logo and footer line hide there. Below 1024 the
  card and the phone screen are unchanged. The brand panel is a LITERAL
  dark in both themes with literal white ink, and carries an opaque
  `background-color` under its gradients — the probe reads only that, and
  without it measured the ink at 1:1 (the scrim lesson). Two more fixes from
  the same screenshot: Chrome's autofill blue-grey on the password box is
  covered by an inset shadow in `--surface-2` (`:-webkit-autofill`; **not
  seen on a real autofill** — the sandbox has no saved password), and the
  closed `.mob-sheet`'s upward shadow, which bled a grey band along the
  bottom of EVERY page, now shows only while it is open. Rendered and
  looked at in Chromium at 1919×941, 1366×768, 1100×700 and 800×900, both
  themes.
- **Nobody has signed in, saved a password or used the lock on a real
  phone** — the sandbox cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"]. Rendered and measured in headless
  Chromium at 390/360px and desktop, both themes.

## The phone sweep (27 Sept 2026)

Afnan: *"can you debug groovy ops by yourself? Phone UI only."* The sandbox
cannot sign in [29 Sept: a headless QA session can sign in and render — see "Sandbox limits"], so the app was loaded in headless Chromium at 390px with a
stubbed Firebase and fake data, every page opened for seven roles in both
themes, screenshotted screen by screen (a full-page capture drags the fixed
bottom nav and the off-screen sheets into the middle of the picture — use
viewport-sized shots) and LOOKED at, then measured. Found and fixed:

- **Dashboard stage tiles** broke their labels mid-word ("Cuttin g",
  "Embe llishm ents"): seven `flex:1` tiles on one phone line.
  `.stage-ov-grid` (auto-fit, 88px min) → rows of three. Also the
  Embellishments overview row. `js/embellishments.js` is Ammar's file —
  two class swaps, tell him.
- **Users page** printed raw role keys (`Creator_content_ops_lead`,
  `Csr_lead`) and the long row pushed Reset password off the screen.
  `_roleLabel()` in `js/auth.js`; `.user-row` wraps the button under the
  name on a phone. The stage-owner names were `STAGES` literal ink —
  1.06:1 in dark; `var(--text)` now.
- **The toast sat on the bottom nav** (`bottom:20px` under a 71px fixed
  nav). Phone: `bottom:calc(84px + safe-area)`.
- **24–29px buttons and chips** (`.btn-sm`, `.btn-outline`,
  `.filter-chip`, `.dest-chip`) → 34px min-height on a phone, height only.
  The gate pass size row's remove × was 20×21 → 32×34.
- **Dark mode: the Dashboard KPI tiles** were `background:white` /
  cream literals under themed ink — 1.09–1.18:1. `var(--surface)` and dark
  overrides for the amber/red tints; light mode is unchanged.
- The bug tracker's tabs used a navy literal (1.13:1 in dark); the worker
  card's "No image" was `#aaa` (2.02:1); the payroll card's › wrapped onto
  its own line; Fabric Inventory said its title twice; the PO row left a
  dangling " ·" when a field was empty; the gate pass bundle header
  wrapped ("BUNDLES (E.G. 9-8-6-7)") — now Size · Bundles · Count · Qty.

**Seen and NOT changed** (judgement calls, not bugs): the Payroll and
Store Accounts tables scroll sideways on a phone (the columns are there);
the Inventory page opens on a 39-row low-stock list before the inventory;
Observer Tower opens on twelve zero tiles; the bug FAB passes over content
while scrolling. **Still only a phone can say:** the keyboard, the
fingerprint dialog and real data volumes.

## Sign-up switch (17 Dec 2026)

Employee sign-up is OFF until the Netlify env `SIGNUP_ENABLED` is `1` or `true` (`signupEnabled()` in `netlify/lib/signup-server.js`). `signup-request` and `signup-activate` answer 503 `Sign-up is not open yet.` while off; `signup-admin` ignores the switch (its list reply carries `signupEnabled`). The public `signup-status` function (GET, `{open}`) feeds `js/auth.js` (region AUTH-GATE): the two login links and both forms start `hidden` and open only on a 200 with `open === true`; any failure keeps them closed, and `#signup` / `#activate` show "Sign-up is not open yet. Ask HR.". Setup and rollback: `docs/auth/netlify-setup.md` section 6. Tests: `signup-flow`, `signup-ui`, `signup-live-test`.

## Owner act-as: "Sign in as an employee" (19 Dec 2026)

Owners only (Ammar, Afnan), full act-as with writes, 30 minutes, logged. Plan: `hrm/auth-plan.md` s.13 and s.15. Mockup: `hrm/actas-mock/`.

- **Client** `js/actas.js` (global prefix `aa`), sheets in `index.html` (`#aa-confirm`, `#aa-pick`, `#aa-sure`), CSS at the end of `css/main.css`. The key sheet (`_loginRenderAccounts`, `js/auth.js`) calls `aaRenderEntry`, which adds ONE row, only when the device's saved accounts include an owner (a display hint). "Confirm it's you" signs the owner in again EVERY time (password, or passkey via `_loginPasskeyAssert`, extracted from `loginWithFingerprint`); the field is cleared at once, nothing is stored. The acting session uses session persistence (closing the tab ends it) and is never remembered (no keep-signed-in flag, no saved-account row, no fingerprint offer, no Login line in `activity`).
- **Server** `netlify/functions/act-as.js` + `netlify/lib/actas-core.js`. Actions `list`, `start` (token for the TARGET uid with claims `actAs` = owner uid, `actAsExp` = now + 30 min, `actId` = log doc, `empId`), `end` (called with the acting token). The owner is decided by the Admin SDK record of the token's uid (email in `OWNER_EMAILS`), never by anything the page sends, and the token's `auth_time` must be at most 2 minutes old. Refused: acting tokens (no chaining), owner targets, the caller themself, no login / disabled / inactive targets.
- **Log**: `actas_log`, written only by the function (Admin SDK; no rules entry, so no client can read or write it). Who, as whom, started, ended or expired, IP, user agent. No pay, CNIC, bank or phone data.
- **Blocked while acting**: every function that changes a credential or access refuses any token carrying `actAs` / `actAsExp` / `actId` (`actAsRefusal`): `passkey` (register-options, register, remove), `admin-reset-password`, `admin-rename-display`, `admin-seed-profiles`, `signup-admin` (via `verifyOwner`), and `hrm-session` issues no portal cookie. `tests/actas.test.js` fails if a new function that reads an ID token is not listed there. Client: `aaBlock()` guards change password, add/remove passkey, owner reset; the toast is "Not available while acting as someone else". Sign out while acting is Exit (`doLogout` hook). There is no self-reset or "lock account" function yet; when one is built it MUST call `actAsRefusal`.
- **Portal (D6b, 20 Dec 2026)**: `hrm-session` issues the `hrm_gate` cookie to an acting token only with a valid future numeric `actAsExp`; cookie `exp` <= `actAsExp`, payload `acting:true` + `actId`; role = the target's own (same lookup path, `HRM_ACCESS` and denim_partner apply).
- **Honest limits**: Firestore rules cannot see `actAsExp`, so after 30 minutes expiry is enforced by the client timer and the functions only; the refresh token of an acting session is not revoked (that would sign the real person out); a write made while acting looks like the person's own in the data (`activity` entries carry `actedBy`, a client claim; `actas_log` is the record).
