# NOTES.md — QC Department programme (persistent memory)

## Goal
- QC Department programme for flow:2 POs, milestones M0..M6.
- Hard constraint: no old-PO (legacy, no `flow` key) data lost or rewritten.
- Owner: Afnan.
- Work is delegated to subagents; main session plans, briefs, reviews.
- Merge to main when tests are clean.

## Decisions
- Tolerance: 2% of PO total; exact (no tolerance) under 40 units.
- Arfat excluded from the QC department.
- Access: afnan/ammar/mustafa all; faizan and haris EQUAL (M2: receive, disposition, all five tabs, Live POs write). Arfat excluded.
- Over-receiving allowed for flow:2 (warning, not block).
- D1-D19 defaults approved by owner.
- D1-D19 design docs were at /tmp/claude-0/s/603512507986/scratchpad/qcdesign2/ and qcsim/ — may be gone (scratchpad can be cleared).

## Files touched
- js/qc-live.js (M1 live sync; verified exists; M3 adds qclWantEntries/qclStopEntries/qclEntriesOf).
- M3: js/qc-write.js (new), firestore.rules (po_qc_entries block), js/production.js (qcRecord, _qcReworkGroups), js/ph-qc-write.js (phQcAddLot, phQcVoidLot), js/qc-dept.js (entry log card, voidEntry dialog), js/pos.js _PO_LINKS, js/prod-backup.js, firestore.indexes.json, sw.js, index.html, css/main.css, tests/qc-m3.test.js, tests/rules-emulator-qc-m3.js.
- CLAUDE.md (Session memory rules section added, 921961b).
- NOTES.md (this file).
- Earlier QC work (see git log): QC writers (M0), data check (M0.5), carton PDF (M0.7), QC Department phases 0-5.

## Gotchas
- Rules publish order: Phases 0-1 rules (md5 771fdfa1253cac0e96b1a12a828d95df) BEFORE code; Phase 5 file (md5 ffb828633424bbd9a270a792f1badecd, 3653 lines) only after code is live a few days. Owner has NOT confirmed either published.
- 15 known failing tests on main from other sessions:
  - master-accounts-couriers-screens x2
  - shopify-ignore
  - theboard
  - ph-integration
  - ph-jobcopy
  - ph-mod-admin / calendar / cutting / monitor / queue / reports (trailing-CSS checks)
  - piece-profile
  - qc-dept-retire (raees nav)
  - patterns (startApp wrap)
- Never modify legacy golden tests/fixtures.
- sw.js CACHE_VERSION collides on every merge; bump past both sides.
- Only .claude/worktrees is ever untracked; it is not committed.
- Integration worktree path: /tmp/claude-0/s/603512507986/scratchpad/integ.
- Nothing yet run on real Firestore or a phone.
- Local branch `main` is stale (4781a88, sw.js v390); branch M3 work from origin/main (ef18fad, sw.js v437, qc-m2 already merged).
- po_qc_entries does not exist anywhere in repo yet; design lives in /tmp/claude-0/s/603512507986/scratchpad/qcsim/plan-v2.md (sections 2, 4, 6) and qcdesign2/design.md + owner-decisions.md (still present as of 2026-12-18).
- Existing void is lots only (phqcLotVoidOk, firestore.rules ~2960; phQcVoidLot in js/ph-qc-write.js).
- stock_transfers/bstock_items/bstock_cartons rules are `allow write: if signedIn()` (firestore.rules:455-457); tests/qc-m2.test.js:59 pins that and must change on tightening; counters rule must stay untouched.
- Publish order for M3: (1) additive rules, (2) code, (3) tightening later in a separate release after caches refresh.
- M3: qcEntryCount on the PO must move +1 in the same commit as each entry (rules getAfter); a non-QC-ops saver (Arfat) writes no entry (rules would refuse) so the log can be shorter than the PO arrays; device clock >5 min off refuses the save.
- M3: a voided disp appends NEGATIVE rows (voidOf, src) to qcDispositions; _qcReworkGroups subtracts them; do not delete them.
- M3: emulator runs locally: npm install firebase-tools@13 @firebase/rules-unit-testing firebase in a scratch dir, then EMU_DEPS=... firebase emulators:exec --only firestore --project demo-qc "node tests/rules-emulator-qc-m3.js"; kill the java emulator if a pipe closes early.
- Firestore rules source limit is 262,144 bytes (owner's finding; not confirmed by Firebase). The 'publish a stripped copy' workaround is OBSOLETE: comments in firestore.rules were trimmed (comments only) from 269,482 B to 229,695 B (3,325 lines, md5 d5b200b9077ef7f8c595d7d5b14cf92b); the repo file is publishable as is. Size budget 245,000 B, guarded by tests/rules-size.test.js. Trimmed text keeps anchors tests read (// END <block>, transition tables, // Append-only comments).
- The LIVE ruleset has 17 lines from Ammar's session that are NOT in the repo (employee/payslip own-record read rules empReadOwn / psReadOwn, psExtOk payslip-create gate, user_accounts and signup_requests blocks). Publishing the repo file would DROP them until they are merged. Do not add them to firestore.rules until Ammar's side is merged.

## Done
- QC Department phases 0-1: 756c65a; phase 2: 8a73790 (merge 7ebdcf9); phase 3: 8dba28e (merge 9af1fb9); phase 4: 5ee739c (merge 8235d43); phase 5: 207b9cb (merge 16a17ab).
- Over-receiving for flow:2: 444160b.
- M0 safe QC writers: a1a559f, merged 6c9fa25 (v431).
- M0.5 read-only data check: 1a95be7, merged a3836c9 (v434).
- M0.7 carton PDF: 29b911e, merged 656059d (v435).
- M1 live sync: 4bce980, merged 765b481 (v436), js/qc-live.js.
- CLAUDE.md session memory rules: 921961b.

- M2 equal rights Haris/Faizan: branch qc-m2 (v437). js/qc-dept.js QCD_FULL shared by all five; js/ph-data.js _PH_QC_USERS=['faizan','haris']; firestore.rules isQcFloor() gains haris@groovy.op (ONLY rule change; stock_transfers/bstock_* are signedIn()). tests/qc-m2.test.js. Rules publish BEFORE code.

- M3 first cut (branch ccr-04503767-u2ty4l, v438): po_qc_entries (receive + disp), qcEntryCount binding, voids, entry log card, listener. New js/qc-write.js; rules block po_qc_entries (additive). Tests qc-m3 (112) + rules-emulator-qc-m3 (64, real rules engine locally). See docs/claude/qc-department.md "QC M3".

- Rules comment trim + size guard (18 Dec 2026): firestore.rules 269,482 -> 229,695 B, comments only (stripped text byte-identical, token compare 0 diffs, emulator qc-m3 64/0); tests/rules-size.test.js; tests/ph-mod-classic.test.js md5 allow-list gained 2e04fe59... (its convention).

## Next
- M3 DECIDED (Afnan, go with recommendations): A server-bound stamp (not a second person), B own 24h + managers, D legacy gets no entries, E client at +-5 min, F receive + disp only.
- M3 deferred: entry types transfer/box/rework/carton_out/close/start; separate LATER release tightening stock_transfers/bstock_items/bstock_cartons (+ change tests/qc-m2.test.js:59; confirm who else writes them; Arfat boxing); sat/server time; rules-emulator-qc.js has 8 stale Haris-refused failures since M2.
- M3 owner action: republish firestore.rules (additive) BEFORE the code goes live; deploy firestore.indexes.json (poId+at). Not verifiable from the repo.
- (old list, kept) M3 awaiting Afnan decisions A-H:
  - A: meaning of "verified stamp" (server-bound stamp vs second-person sign-off).
  - B: void window (own 24h + managers vs managers only).
  - C: tightening scope/timing (Arfat boxing removed).
  - D: legacy no-flow POs get no entries (recommended).
  - E: clock binding (serverTimestamp bridge vs client `at`, 5 min window).
  - F: entry types in first cut.
  - G: whether Phase 0-1, Phase 5 and M2 rules are published.
  - H: poId+at composite index deploy.
- M4: Rework tab + partial work UI + carton tools.
- M5: reports, bells, Excel.
- M6: health checks, cleanup.
- Size guard: done (tests/rules-size.test.js, budget 245,000 B).
