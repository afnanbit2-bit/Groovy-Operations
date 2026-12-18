# Groovy Operations — Claude session notes

Vanilla-JS multi-file SPA, deployed to Netlify on every push to `main`. Contributors: Afnan (HRM/operations) and Ammar Shah (printing/embellishments), each with their own Claude session. Stack and architecture: see docs/claude/architecture.md.

## Standing rule — delegate the work (Afnan, 28 Sept 2026)

1. **Never do the work yourself.**
2. **Always hand it over to a sub agent.**

The main session plans, briefs, reviews and reports to Afnan; reading, writing, testing and fixing is done by sub agents (the Agent tool), each given a complete, standalone brief.

## Session memory rules

### Working notes (the source of truth)
- Maintain `NOTES.md` in the project root. It is the persistent memory for this task.
- Update it IMMEDIATELY after any of these: a decision is made, a bug root cause is found, a file/function is created or changed, a constraint or gotcha is discovered, a task is finished.
- Format: short bullets, no prose. Sections: Goal / Decisions / Files touched / Gotchas / Done / Next.
- At the start of a session or after a compact, read `NOTES.md` first before doing anything.
- Never rely on chat history for important facts. If it matters, write it to NOTES.md.

### Context hygiene
- Don't read whole large files. Use grep/search and read line ranges.
- Don't paste long tool output back. Summarize it in 1-3 lines.
- Use subagents for exploration or searching across many files, and return only conclusions.
- When context passes ~50%, tell the owner and suggest running /compact.
- When a task is finished and the next one is unrelated, tell the owner to run /clear.

### Compact Instructions
When compacting, preserve in this order:
1. The current goal and the exact next step
2. Decisions made and why (one line each)
3. File paths and function names changed, with a one-line description of each change
4. Open bugs, error messages, and failing test names (exact text)
5. Constraints and user preferences stated in this session
Drop: raw tool output, file dumps, abandoned approaches, exploration dead ends, and repeated discussion.

## Ground rule — verify, never guess (full text: docs/claude/verify-and-sandbox.md)

Every factual claim must trace to a tool result, a file, or a command run in this session. Otherwise label it "hypothesis, unverified".
1. Never hand over a URL, ID, path or config value you constructed; read it from a tool result.
2. Never diagnose from a symptom you have not read (no log, no diagnosis).
3. Label confidence every time: "verified: <source>" or "hypothesis, unverified".
4. Verify before reporting something done, not after being challenged.
5. "I don't know" / "I can't check that from here" are correct answers.
A silently skipped Netlify deploy looks exactly like a stale cache; the deploy list is the human's to read.

## Hard constraints

- No data loss: never rewrite, migrate or delete existing production data (old POs, passes, payslips, etc.). Legacy documents (e.g. POs without `flow`) keep their old behaviour; golden tests guard this.
- No dead code: when a feature is replaced, delete the old code, its tests, script tag and precache entry (grep for remaining references first).

## Operational musts

- Bump `CACHE_VERSION` in `sw.js` on every change to a served file. On merge, read it on BOTH sides (a clean merge can hide identical numbers with different bytes), bump past both, and fetch `origin/main` again before pushing.
- New `/js/*.js` file = a `<script src>` in `index.html` + an entry in `PRECACHE_URLS` in `sw.js` + a version bump.
- Classic scripts share one lexical scope: prefix all globals per module; never name a `window.X=` handler after a top-level function.
- Firestore rules, "paste the complete file" and Console republish: see docs/claude/rules-and-credentials.md. Leave `.claude/worktrees` alone (Stop hook note: docs/claude/testing-and-ci.md).
- Never create a pull request unless asked.
- End commit messages with the attribution trailers given in the session system-reminder; do not add a model identifier elsewhere.
- Never use a bare `git stash` (shared worktrees); commit or use a named branch instead.

## Index: topic -> file (all under docs/claude/, read only when working on that area)

- Platform: verify-and-sandbox.md (what a session can/cannot check); architecture.md (files, stack, domain map, permission helpers, nav, shared touchpoints); pwa-and-vendored.md (sw.js, icons, offline, vendored libs); testing-and-ci.md (tests, smoke suites, CI, branch workflow, Stop hook); rules-and-credentials.md (publishing rules, secrets, RTDB, Firestore publish history, password reset); qa-access.md (claude@groovy.op, QA rules); monitor-and-diagnostics.md (js/activity.js, js/diagnostics.js); login-and-phone.md (js/auth.js, fingerprint lock, passkeys, phone UI); ui-profiles-theme.md (profile page, type scale, dark mode)
- Print and production: print-engine.md (any PDF or print variant, fonts, Urdu); po-flow.md (flow:2, PO creation, data entry, make-live, PO print); production-ops.md (js/ph-*.js, marks, instructions, Urdu-first); embellishments-fabric.md (fabric issue, cutting integrity, number burn, embroidery codes); qc-department.md (QC M0-M1); pattern-hub.md (js/patterns.js)
- Accounts and HR: master-accounts.md (js/ma-core.js, js/master-accounts.js, ma_* rules); store-accounts.md (js/store-accounts.js, js/warehouse-sales.js); payroll.md (js/hrm.js, payroll-*.js, phases A-E, shift timings, piece pay, purchases); gate-pass.md (js/gatepass.js, gp-*.js)
- Commerce and creative: project-denim.md (js/project-denim.js, PostEx); inventory-intel.md (js/shopify.js, restock); warehouse-fulfilment.md (js/warehouse-returns.js, js/fulfillment.js, courier, WhatsApp share); marketing.md (js/marketing.js, creators, Paid PR, IG); the-board.md (js/theboard.js); mood-boards.md (js/boards.js, js/notes.js)
