# order_lookup_summary: rules patch for Hub Today (CANDIDATE, NOT published, no request file)

Built 28 Dec 2026 by the Hub Today summary build. Publishing is a separate approved step through the `publish-firestore-rules` workflow as a PATCH
(docs/claude/rules-publish-protocol.md, `node tools/rules/publish/propose.js ...`, push the one request file). Nothing here touches `firestore.rules`,
`firestore.hrm.rules` or `rules-publish-requests/`.

## What it is for
The sync (`netlify/lib/hub-summary.js`, Admin SDK, bypasses rules) writes ONE document, `order_lookup_summary/today`, after the 4-hourly order refresh and PostEx
sync. Hub Today reads that one document (plus a small `order_holds` overlay that is already readable). Without this rule a signed-in browser is refused and Today
shows "Tap to retry". Nothing is written by a browser: `write: false`.

## The block (exact text, `match-block.txt`; same style as the `order_holds` / `postex_orders` lines)
```
    // Hub Today (Dec 2026): the small summary of open orders (doc id "today"), written only by the Netlify sync (Admin SDK, bypasses rules). Read-only for the app.
    match /order_lookup_summary/{doc} { allow read: if isQaRead() || (signedIn()); allow write: if false; }
```
- read: QA (read only) or any signed-in user, the same as `postex_orders`, `order_holds`, `shopify_orders`. The document holds order names, times, payment
  gateway names, parcel stages, hold reasons and notes: no customer name, phone, address or email (tests/hub-summary.test.js checks the field names).
- write: nobody from a browser. The sync uses the Admin SDK.
- helpers used exist already (`isQaRead()`, `signedIn()`); nothing new is defined. If the live text spells the helper `qin()`, use `allow read: if qin();`.
- Where: right after the `order_holds` line (appears once). For a PATCH, anchor the edit on that line as it is in the LIVE text (read it fresh, do not use `main`).

## Size
- The block is 2 lines, 273 B with its comment (the rule line alone is about 107 B). Repo `firestore.rules` today: 212,813 B. The cap is 256,000 B COMPILED.
- NOT measured: the compiled size (the emulator accepts a ruleset but does not report it; run `propose.js --mode check` on the live text, as the order_holds README did).
  Estimate: well under 0.2 % of the repo file, so the compiled figure moves by far less than 1 KB.

## Test
`tests/rules-emulator-order-summary.js` (part of `node dev/emulator/hub-suites.js`): composes the REAL `firestore.rules` (read only, in memory) + this block, loads it
in the emulator, and checks signed-in read allowed, QA read allowed, signed-out refused, every write refused (owner included), `list` allowed to signed-in users.
It proves the block works with the real helpers; it does NOT prove the live ruleset (live may differ from `main`).

## Order of go-live (see NOTES.md "Pilot setup")
1. Publish this rule (additive: before the code). 2. Deploy the sync change (the summary writer) and let one refresh + PostEx run happen (or run the owners' refresh once).
3. Only then switch Hub to live data (separate approved change). Until the document exists Today says "Order data is out of date. No update has been saved yet."

## Rollback
Publish a patch removing the block. The app then shows "Tap to retry" (read refused); the sync keeps writing, nothing breaks.
