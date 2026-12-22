# tools/rules/publish: publish Firestore rules without the owner's PC

Workflow: `.github/workflows/publish-firestore-rules.yml`. Tool: `publish.js` (plain node 20, no npm install).
It runs docs/claude/rules-publish-protocol.md by machine: rules a, b, d, e, the strip, the release, the re-fetch and the ledger row.
Rules c, f (node proof), g (emulator / equivalence) and h (soft lock) stay the session's job BEFORE it asks for a publish.
Owner's one-time setup: SETUP.md (as delivered with this folder).

## Modes
| mode | does | changes live | owner approval |
|---|---|---|---|
| `fetch` | reads live, saves it on branch `rules-live-log` | no | no, once `RULES_READ_ENV` is set (SETUP Part 3); else yes |
| `check` | fetch + expected live md5 + strip + block list + sanity + compile test | no | same as fetch |
| `publish` | check + create ruleset + update release + re-fetch + verify + ledger row | YES | always |

## How a session starts a run (works with git alone)
1. `git fetch origin main`, then add ONE new file `rules-publish-requests/<id>.json` on `main` and push. `<id>` = `<yyyymmdd>-<hhmm>utc-<who>-<word>`, only letters, digits, `.`, `_`, `-`.

       {"mode":"fetch"}

       {"mode":"check","candidate_ref":"<branch or full sha>","candidate_path":"rules-candidates/x.rules",
        "expected_live_md5":"<last LIVE LEDGER row>"}

       {"mode":"publish","candidate_ref":"<full sha, not a branch>","candidate_path":"rules-candidates/x.rules",
        "expected_live_md5":"<last LIVE LEDGER row>","expected_candidate_md5":"<md5 of the crude strip you verified>",
        "who":"Afnan's Claude","what_changed":"<one line>","allow_removed_blocks":""}

2. The `relay` job turns the file into a `workflow_dispatch` run (the publisher runs from `main`, or from `RULES_PUBLISH_REF` if the owner set it).
3. For `publish`: tell the owner exactly what he is about to approve (mode, md5s, what changed). He approves in GitHub (app or browser): the run page, Review deployments, Approve.
4. Read the result (below). Then do the protocol's "After publish" 2 to 5 yourself: ledger row into the protocol file, repo `firestore.rules` = header + published text, md5 allow-list, NOTES, remove the lock.

A request file is only acted on when it is ADDED. Editing an old one does nothing. Old files may be deleted any time.
Use a full commit sha as `candidate_ref` for a publish, so the bytes approved are the bytes verified (`expected_candidate_md5` enforces it anyway).

## Other ways to start it
1. Owner or anyone with write access: GitHub, Actions, `publish-firestore-rules`, Run workflow (also in the mobile app), fill the fields.
2. REST (hypothesis, unverified: this session's proxy refuses some GitHub Actions paths; the GET calls below were verified, this POST was never called):

       gh api -X POST repos/afnanbit2-bit/Groovy-Operations/actions/workflows/publish-firestore-rules.yml/dispatches \
         -f ref=main -f 'inputs[mode]=fetch' -f 'inputs[request_id]=20261221-1800utc-afnan-fetch'

   Answer 204 with no body (200 with the run id if `-F return_run_details=true` is added). The workflow file must be on the default branch.

## How a session reads the result
1. The outcome (always there a few seconds after the run ends, also when the owner rejected):

       git fetch origin rules-live-log
       git show origin/rules-live-log:runs/<id>/result.json        # status, stop, exit, live, candidate, blocks, ledgerRow
       git show origin/rules-live-log:live/LATEST.json             # md5 of live as last seen
       git show origin/rules-live-log:live/LATEST.rules            # the live text = the base of the next candidate (rule c)
       git show origin/rules-live-log:LEDGER.md                    # rows of releases made by the workflow

2. Is it still running or waiting for approval (verified: these GET paths pass the proxy):

       gh api 'repos/afnanbit2-bit/Groovy-Operations/actions/workflows/publish-firestore-rules.yml/runs?per_page=5' \
         --jq '.workflow_runs[] | [.id,.display_title,.status,.conclusion,.created_at] | @tsv'
       gh api repos/afnanbit2-bit/Groovy-Operations/actions/runs/<run id>/jobs --jq '.jobs[] | [.name,.status,.conclusion] | @tsv'

   `status` `waiting` = waiting for the owner's approval. Approval requests expire after 30 days (GitHub's limit; hypothesis, unverified).
   Do not rely on downloading artifacts or logs: those redirect to other hosts that the proxy may refuse.

## result.json: `stop` values
| stop | exit | meaning | live changed |
|---|---|---|---|
| (none), status `fetched` / `checked` / `published` | 0 | done | only for `published` |
| `ALREADY_LIVE` | 0 | candidate is byte-identical to live | no |
| `LIVE_MD5_MISMATCH` | 10 | live is not the expected md5 (rule b), or it changed during the run. Take `live/LATEST.rules` as the new base | no |
| `CANDIDATE_MD5_MISMATCH`, `BAD_INPUT`, `STRIP_MISMATCH` | 11 | wrong file or wrong input | no |
| `MISSING_BLOCKS` | 12 | a live `match` block is not in the candidate (rule d). Intended: name it in `allow_removed_blocks` | no |
| `COMPILE_ERROR`, `SANITY`, `REJECTED` | 13 | syntax error, CRLF, unbalanced braces, open catch-all | no |
| `SIZE_CAP` | 14 | Google: "Total size of compiled executables must be smaller than 256000 bytes". The unreleased ruleset is deleted | no (re-fetched to prove it) |
| `AUTH`, `API_ERROR`, `QUOTA` | 20 | key missing or wrong, or Google error | no |
| `VERIFY_FAILED` | 30 | RELEASED but the re-fetch is not what was deployed. Tell the owner at once. Rollback file is named in the message | YES |
| `JOB_<result>` | none | the job ended before the tool ran (approval rejected or expired, setup error) | no |

## Rollback
Publish the saved live text again: `candidate_ref` = `rules-live-log`, `candidate_path` = `live/ROLLBACK-live-<date>-<hhmm>utc-<md5 8>.rules`, `expected_live_md5` = the bad live md5, `expected_candidate_md5` = the md5 in the file name (full value in that run's result.json), `allow_removed_blocks` = `ALL` if the bad release added blocks. Needs approval like any publish.

## Block check (rule d), exactly
Every `match` line is listed with its full nested path. Wildcard names are ignored (`{id}` and `{docId}` are the same; `{x=**}` is `{**}`). A block moved under another parent counts as removed. The compiled-size cap cannot be known before the release: the node count (`tools/rules/ast.js`, used when that file is on the publisher's branch) is information only; Google's refusal is atomic and leaves live untouched.

## Security model
1. The Google key (`rules-publisher`, role Firebase Rules Admin only: rules, no data) is an Environment secret. Only job `run` gets it, only in the step that runs `publish.js`. That job's GitHub token is read-only. Job `record` can push to `rules-live-log` and has no Google key.
2. Environment `rules-publish`: required reviewer = owner; only branch `main` (or `rules-release`) may use it. So a session can ask, only the owner can release.
3. The candidate is data (`git show`), never executed. Inputs reach scripts only through environment variables.
4. One run at a time (`concurrency: firestore-rules-live`): a hard lock on top of the soft lock. GitHub keeps only the newest waiting run of a group: do not queue two requests.
5. Known gap: a session that can push to `main` can change the workflow or this folder, and the owner's approval would then release whatever that code does with the key. Limits: the key can only change rules (not read or write data); every change is in git history; the owner approves each run. This is not a new power: any push to `main` already deploys Netlify functions that hold `FIREBASE_SERVICE_ACCOUNT` (Admin SDK, bypasses all rules). To close the gap for the rules key: SETUP Part 4 (protected `rules-release` branch). CODEOWNERS does not help here: it only works with required pull-request reviews, and sessions push to `main` directly. Path-scoped push rules are not offered for a public repository of a personal account (hypothesis, unverified).
6. The repository is public: run logs, the artifact and `rules-live-log` are public. They hold rules text only (already public in this repo). The tool never prints the key or a token (asserted in the e2e test).

## Fallback (no GitHub, no key, works today): Google Cloud Shell
The owner opens `shell.cloud.google.com` in any browser (phone works), signed in as the Firebase owner, and pastes what the session gives him:

    git clone --depth 1 https://github.com/afnanbit2-bit/Groovy-Operations && cd Groovy-Operations
    bash tools/rules/publish/cloudshell.sh publish <ref> <path> <expected live md5> <candidate md5> "<who>" "<what changed>"

Same tool, same checks, his own short-lived token (`gcloud auth print-access-token`), nothing stored. He sends back the `RULES ...` line it prints. Rollback copies stay in `~/grvy-rules-out/` there.
Hypothesis, unverified (never run against Google from a session): that Cloud Shell's token is accepted by the Rules API with the `x-goog-user-project` header the tool sends. If Google refuses it, `npx -y firebase-tools@latest deploy --only firestore:rules --project groovy-gatepass --debug` in the same Cloud Shell is the protocol's own command.

## Keyless (only if Google refuses to create a key)
Workload Identity Federation: GitHub's OIDC token is exchanged for a Google token, no secret stored. More clicks in Google (pool, provider with a condition on this repository and environment, binding on `rules-publisher`) and one more step in the workflow (`google-github-actions/auth` with `id-token: write`, output passed to the tool). Not built: ask a session to add it if needed.

## Options that were looked at and not chosen
1. Netlify function with the existing `FIREBASE_SERVICE_ACCOUNT`: if that key is the default `firebase-adminsdk` account, its role (Firebase Admin SDK Administrator Service Agent) does include `firebaserules.rulesets.create` and `firebaserules.releases.update` (role table read 21 Dec 2026 from a public mirror of Google's IAM data; which account Netlify holds cannot be read from a session). Not chosen: it would be a public URL that can change the security boundary, guarded only by code any push to `main` can change, with no human approval step and a 10 s function limit.
2. `request_credential` (a proxy-injected header for a host): a Google access token lives 1 hour and must be minted by the owner each time; a service-account key cannot be used as a static header. No unattended use.
3. `firebase login:ci` / `--token`: still in firebase-tools, marked deprecated in its source. The token is a refresh token of the owner's whole Google account. Far too strong to store anywhere.
4. Cloud Build trigger, a scheduled task on the PC, a better remote-control link: more setup or the same single point of failure (the PC).

## Tests (no credentials, no network)
    node tools/rules/publish/test/unit.test.js      # strip = the shell pipeline byte for byte, block list, classes of errors, ledger row
    node tools/rules/publish/test/e2e.test.js       # publish.js against test/mock-rules-api.js: sequence, every stop, verification
Both run inside the workflow before the key is used. `unit.test.js` also takes rule files as arguments (`LIVE_FILE=... CAND_FILE=...` for a live/candidate pair).
