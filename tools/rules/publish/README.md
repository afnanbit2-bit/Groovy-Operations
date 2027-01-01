# tools/rules/publish: publish Firestore rules as PATCHES, through GitHub, without anyone's computer

Workflow: `.github/workflows/publish-firestore-rules.yml`. Tool: `publish.js` (plain node 20, no npm install).
Protocol and what an approval means: `docs/claude/rules-publish-protocol.md`. Owner's one-time setup: `docs/claude/rules-publish-setup.md`.
EVERY publish goes through this workflow (protocol, "The one rule").

## Why patches
A finished candidate file is built on ONE live text. When the other session published in between, the run stopped at the live md5 guard and the candidate had to be rebuilt and approved again (twice on 21 and 22 Dec 2026, 1.5 hours each). A patch is applied to whatever is live when the release runs, so that race no longer costs anything.

## One command to ask for a publish
    node tools/rules/publish/propose.js 20261222-1200utc-afnan-diet --who "Afnan's Claude" --session afnan \
         --what "Rules diet: sp() lists + helpers, behaviour identical" --transform diet
    node tools/rules/publish/propose.js 20261222-1300utc-ammar-loans --who "Ammar's Claude" --session ammar \
         --what "Loans: Mustafa may approve and edit" --edits /tmp/loans-edits.json [--transform diet] [--pin]
It previews on `live/LATEST.rules` of `origin/rules-live-log` (no key, no Google call), prints the summary the reviewer will see and writes `rules-publish-requests/<id>.json`. Then `git fetch origin main`, put ONLY that file on `main`, push. The `relay` job starts the run.
`edits.json` = `[{"old_text":"...","new_text":"...","label":"short name"}]`. Write both texts as they stand in the live text (crude-stripped: no indentation, no `//` lines). To insert, repeat the anchor inside `new_text`.

## Request file `rules-publish-requests/<id>.json`
| key | meaning |
|---|---|
| `mode` | `fetch` (read live) · `check` (preview only) · `publish` |
| `patch.edits` | list of `{old_text, new_text, label}`; every `old_text` exactly once in live, no two edits overlapping. All anchors are found in the live text first, then replaced together |
| `patch.transform` | list of names: `lists`, `diet`, `squeeze`, `shortnames` (the last two in this order, at the end). Runs after the edits; proven equivalent to the text before it |
| `who`, `what_changed` | ledger columns (required to publish) |
| `session` | `afnan` or `ammar`: whose soft lock is "mine". Default: read from `who` |
| `pin_result_md5` | publish only if the result is exactly this md5 (stops when live moved) |
| `expires_at` | UTC time `2026-12-22T14:00:00Z` after which the request is dead. Default: 120 min after the preview (repository variable `RULES_APPROVAL_MINUTES`) |
| `allow_removed_blocks` | match paths removed on purpose, comma separated; `ALL` for a rollback |
| `max_nodes` | lower the node ceiling for this request (it cannot raise it) |
| `override_lock` | reason to publish although the other session holds a fresh `PUBLISHING:` line |
| `database` | `(default)` (absent) or a named database id (4-63 chars). Per-database files on the log branch: `live/<id>/LATEST.*`, `LEDGER-<id>.md`. Protocol doc, "Named databases" |
| `expected_live_md5` | optional pin on the BASE for a patch; required for a snapshot |
| `candidate_ref`, `candidate_path`, `expected_candidate_md5` | SNAPSHOT (a finished file): rollback only. Stops when live is not `expected_live_md5` |

A request file is acted on once, when it is ADDED. An id that already published is refused. Old files may be deleted any time.

## The transform `squeeze` (size step 3; DRAFT, not used on live yet)
`"transform": ["squeeze", "shortnames"]` makes the released text about 27 KB smaller (live 6c7a330b: 252,009 to 224,721 B compiled). `squeeze.js` works like `shortnames`: the READABLE text stays the source of truth, patches keep anchoring on it, the squeezed form is made on every release and is never read or edited by anyone.
- What it does: writes out helpers that are called once, makes helpers for expressions that occur many times (also with small differences, as arguments), merges `allow` lines with the same condition inside one block, gives parameters, `let` names and wildcards one letter.
- Proof on every run, on the text that goes live: `chk/deepcheck.js`. Not `EQUAL`, or a limit broken = `NOT_EQUIVALENT`, nothing is released. The run page shows the line "squeeze proof".
- Sticky: once live is squeezed, every later patch is squeezed again without asking. Live is tied to its readable copy by the proof (not byte for byte), so a later change of `squeeze.js` cannot lock the publisher out. A copy that does not say the same as live = `NAMES_MISMATCH`.
- The diff on the run page is the diff of the READABLE text: one new rule can move many helpers in the squeezed text.
- Evaluation budget (1,000 expressions per request): helpers cost evaluations. Where the worst case of a path and method was over 800 already, no helper is added in any code it can reach, so the worst case there does not grow (a single request can still cost one or two expressions more or less than before); everywhere else the worst case stays at or under 800.
- Compiling: Google's compiler (the one in the emulator) needs about 1.2 GB of memory for the squeezed text, 0.75 GB for the readable one. Give an emulator -Xmx2g. Should Google's servers refuse it, the compile test says so before anything is released.
- Memory: very large updates reach the emulator's memory limit sooner than with the readable text, from about 640 KB per document (before: about 850 KB). Measured in the emulator only; whether Google's servers behave the same is not known.
- The gain depends on the text: when a new rule pushes a path over 800, the code it reaches gets no helpers and the result grows by more than the rule itself. The preview shows the real figure.
- No readable copy for the live text = `NO_READABLE`, for every patch, in the preview too: an anchor could match the squeezed text by chance. A snapshot still works.
- Where the readable copy is kept: `readable.rules` is in the artifact `rules-preview-out` before the approval and in `rules-publish-out` after the release (90 days each); job `record` then puts it on the log branch as `live/READABLE-<md5 of live>.rules`. If only `record` failed: re-run that job, or commit the file from `rules-publish-out` under that name by hand. If the artifacts are gone: the readable text of the release before, with the same edits applied. A wrong file does no harm, it is only accepted with the proof. From Cloud Shell nothing is recorded: the script prints which file to put there.
- A run takes 20 to 30 seconds longer, and node answers nothing meanwhile. So every call to Google uses a new connection, and live is read again right before the release as always. Default database only (the readable copies are kept for that one only); a named one is refused.
- Way back: a snapshot of the last ROLLBACK file (section Rollback).

## The run
| job | key | does |
|---|---|---|
| `relay` | none | request file on `main` -> dispatches the run with `mode`, `request_id`, `request_sha` |
| `read` | READ-ONLY key, if `RULES_READ_ENV` is set | fetches the live text for the preview. Not set up: the preview uses `live/LATEST.rules` of the log branch and says how old it is |
| `preview` | none | self-tests, applies the patch, all checks, writes "will publish `<md5>`" and the changed lines to the run summary |
| `notify` | only `RULES_NOTIFY_URL` | optional phone ping that an approval waits |
| `publish` | write key, after approval | fetches live AGAIN, applies the same patch, all checks again, compile test, release, re-fetch, verify |
| `record` | none | result, preview, rollback copies, `LEDGER.md` row -> branch `rules-live-log` |

## Reading the result (plain git)
    git fetch origin rules-live-log
    git show origin/rules-live-log:runs/<id>/result.json     # status, stop, exit, live, candidate (= result), patch, preview, ledgerRow
    git show origin/rules-live-log:runs/<id>/preview.json    # what the reviewer was shown
    git show origin/rules-live-log:live/LATEST.rules         # the live text (anchors for the next patch)
    git show origin/rules-live-log:LEDGER.md                 # THE live ledger, written by the workflow
`record` runs when the run ends, so nothing appears there while a run waits for approval. Waiting or not (GET paths verified through the session proxy on 21 Dec 2026):
    gh api 'repos/afnanbit2-bit/Groovy-Operations/actions/workflows/publish-firestore-rules.yml/runs?per_page=5' --jq '.workflow_runs[] | [.id,.display_title,.status,.conclusion,.created_at] | @tsv'

## `stop` values
| stop | exit | meaning | live changed |
|---|---|---|---|
| none; status `fetched` / `checked` / `previewed` / `published` | 0 | done | only `published` |
| `ALREADY_LIVE` | 0 | the patch changes nothing on the current live text | no |
| `CONFLICT` | 16 | an anchor is missing or ambiguous in the current live text. The message names the anchor and who published live. Read `live/LATEST.rules`, fix the edits, send a new request | no |
| `PIN_MISMATCH` | 18 | the result is not the pinned md5 (live moved) | no |
| `EXPIRED` | 15 | approved after `expires_at` | no |
| `LOCKED` | 17 | fresh `PUBLISHING:` line of the other session in `NOTES.md` on `main` | no |
| `NOT_EQUIVALENT`, `TRANSFORM_FAILED` | 19 | the transform could not be proven on this live text | no |
| `SIZE_CAP` | 14 | over the 256,000 B compiled cap: "Refused before approval" = the calculated size at the preview (`tools/rules/csize.js`); otherwise Google's own refusal at the release (the unreleased ruleset is deleted) | no |
| `NODE_CEILING` | 14 | over the node ceiling (default 19,300), the second guard at the preview | no |
| `MISSING_BLOCKS` | 12 | a live `match` block is not in the result; intended: `allow_removed_blocks` | no |
| `COMPILE_ERROR`, `SANITY`, `REJECTED` | 13 | syntax error, unbalanced braces, open catch-all | no |
| `LIVE_MD5_MISMATCH`, `LIVE_KEEPS_MOVING` | 10 | a snapshot or base pin on a moved live text / live changed 3 times during one release | no |
| `BAD_INPUT`, `BAD_PATCH`, `NO_PREVIEW`, `REQUEST_CHANGED`, `NOT_DETERMINISTIC`, `CANDIDATE_MD5_MISMATCH`, `STRIP_MISMATCH` | 11 | wrong input, or the release is not the request that was previewed | no |
| `AUTH`, `API_ERROR`, `QUOTA` | 20 | key missing or wrong, or Google error | no |
| `VERIFY_FAILED` | 30 | RELEASED but the re-fetch is not what was deployed. Tell the owner at once; the message names the rollback file | YES |
| `JOB_<result>`, status `not-published` | none | previewed, but the release job did not run (approval rejected or cancelled) | no |

A warning `RACE SUSPECT` on a published run: someone created a ruleset outside this run after the base text was released. If that was a publish from a computer, this release replaced it: ask the other session and send their change again as a patch.

## Compare-and-swap: what exists and what does not
The Firebase Rules API has no precondition on `releases.patch` (verified 22 Dec 2026 in the public discovery document `firebaserules.googleapis.com/$discovery/rest?version=v1`: `Release` has `name`, `rulesetName`, `createTime`, `updateTime`; `UpdateReleaseRequest` has `release` and `updateMask`; no etag). So the tool does the best available:
1. creates the ruleset first (nothing is live yet), then reads the release once more and updates it only if it still names the ruleset the patch was applied to. The window left is one HTTP round trip.
2. if the release moved, deletes its own unreleased ruleset, fetches the new live text, applies the patch again (3 tries).
3. after the update, re-fetches and verifies, then lists the rulesets created since the base was released and reports any that is not its own (`RACE SUSPECT`).
A publish from outside the workflow that lands inside that last round trip can still be overwritten; step 3 detects it afterwards. The real cure is the one rule: nobody publishes from a computer.

## Compile test before the approval: what is possible
The calculated size needs no key and stops an oversized text at the preview. A test by Google itself before the approval would need one of these; none is built, no key was added:
1. The read-only key of `RULES_READ_ENV` (setup Part 3): job `read` could call `projects.test` on the previewed text. That finds compile errors, not the size: Google has reported the size only when a ruleset is released or created. Hypothesis: the read-only role may call `:test`; if not, the tool already skips it with a warning.
2. The same key could read the compiled size of what is LIVE (`releases.getExecutable`), a check of the calculation. Hypothesis, never tried.
3. A throwaway Firebase project with its own write key: release every candidate there first. The only full test, size included; one more project and secret to look after.
4. The write key of `groovy-gatepass` before the approval: no. That is the key the approval protects.

## Serialising
The `publish` job has no shared concurrency group by default. Hypothesis, unverified: a job that waits for an Environment approval holds its concurrency group, so an unapproved request would block every later one. With patches, order does not matter and simultaneous releases are handled as above. To force one release at a time, set repository variable `RULES_SERIALIZE` = `1` (group `firestore-rules-live`), and reject stale waiting runs by hand.

## Security model
1. The write key (`rules-publisher`, role Firebase Rules Admin: rules only, no data) is an Environment secret of `rules-publish`. Only job `publish` gets it, only in the step that runs `publish.js`, only after a reviewer approved. Jobs `preview`, `relay`, `record`, `notify` never see a Google key; `read` sees only the read-only key.
2. The request, the candidate and the preview are DATA: read with `git show` (argument lists, no shell), parsed as JSON with only known keys, never executed. Transforms are named from a fixed list and run code of the publisher's branch, not of the request.
3. The release job recomputes everything itself. The preview file is used only to compare (md5, expiry, digest of the request); a forged preview cannot change what is released.
4. Tokens and keys are never printed (asserted on every run of both e2e suites). The repository is public: summaries, artifacts and `rules-live-log` hold rules text only, which is already public here.
5. Known gap, unchanged: a session that can push to `main` can change the workflow or this folder; SETUP Part 4 (`rules-release` branch) closes it.

## Rollback
Publish a saved live text again as a snapshot (Run workflow, or a request file): `candidate_ref` = `rules-live-log`, `candidate_path` = `live/ROLLBACK-live-<date>-<hhmm>utc-<md5 8>.rules`, `expected_live_md5` = the bad live md5, `expected_candidate_md5` = the md5 in the file name (full value in that run's result.json), `allow_removed_blocks` = `ALL` if the bad release added blocks. Needs approval like any publish.

## Fallback (GitHub Actions down): Google Cloud Shell
    git clone --depth 1 https://github.com/afnanbit2-bit/Groovy-Operations && cd Groovy-Operations
    bash tools/rules/publish/cloudshell.sh request <request id>            # a patch request file that is on main
    bash tools/rules/publish/cloudshell.sh publish <ref> <path> <expected live md5> <candidate md5> "<who>" "<what changed>"   # a snapshot
Same tool and checks, the owner's own short-lived token, nothing stored. He sends back the `RULES ...` line; the session adds the ledger row by hand. Hypothesis, unverified: never run against Google from a session.

## Keyless (only if Google refuses to create a key)
Workload Identity Federation: GitHub's OIDC token is exchanged for a Google token, no secret stored. More clicks in Google (pool, provider with a condition on this repository and environment, binding on `rules-publisher`) and one more step in the workflow (`google-github-actions/auth` with `id-token: write`, output passed to the tool). Not built: ask a session to add it if needed.

## Options that were looked at and not chosen
1. Netlify function with the existing `FIREBASE_SERVICE_ACCOUNT`: if that key is the default `firebase-adminsdk` account, its role (Firebase Admin SDK Administrator Service Agent) does include `firebaserules.rulesets.create` and `firebaserules.releases.update` (role table read 21 Dec 2026 from a public mirror of Google's IAM data; which account Netlify holds cannot be read from a session). Not chosen: it would be a public URL that can change the security boundary, guarded only by code any push to `main` can change, with no human approval step and a 10 s function limit.
2. `request_credential` (a proxy-injected header for a host): a Google access token lives 1 hour and must be minted by the owner each time; a service-account key cannot be used as a static header. No unattended use.
3. `firebase login:ci` / `--token`: still in firebase-tools, marked deprecated in its source. The token is a refresh token of the owner's whole Google account. Far too strong to store anywhere.
4. Cloud Build trigger, a scheduled task on the PC, a better remote-control link: more setup or the same single point of failure (the PC).

## Tests (no credentials, no network)
    node tools/rules/publish/test/unit.test.js          # strip = the shell pipeline, block list, error classes, ledger row
    node tools/rules/publish/test/size.unit.test.js     # the compiled-size calculation against Google's three refusal figures and the accepted texts
    node tools/rules/publish/test/patch.unit.test.js    # edits, request files, lock, expiry, diff, the diet + its proof on real texts
    node tools/rules/publish/test/e2e.test.js           # snapshot flow against the mock Rules API: sequence, every stop
    node tools/rules/publish/test/database.e2e.test.js  # named database: release path, FIRST release (POST), patch (PATCH), default untouched, request.js validation
    node tools/rules/publish/test/squeeze.test.js       # squeeze + its proof: traps, wrong rewrites that must be refused, the flow against the mock, one real text
    node tools/rules/publish/test/patch.e2e.test.js     # patch flow: preview, stale base, conflict, pin, lock, expiry, concurrent publish, resolve.js, record.sh
All but `squeeze.test.js` run in job `preview` before anything else (it still has to be added to the workflow's self-test step; the proof itself runs on every release anyway). The two patch suites take real live files as arguments (`live-A.rules live-B.rules`).
