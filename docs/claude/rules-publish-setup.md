# Publish Firestore rules without the PC: one-time setup (owner, about 10 minutes, any browser)

Project `groovy-gatepass`. Repo `afnanbit2-bit/Groovy-Operations`. Do Part 1 and Part 2. Part 3 and 4 are optional.
A session must first push the workflow and `tools/rules/publish/` to `main` (see INSTALL at the end).
Menu names below are from memory of the two consoles (not checked from the session: both sites need your sign-in). If a label differs, the nearest one is right.

## Part 1. Google: make the key (5 minutes)

1. Open `console.cloud.google.com`. Sign in with the Google account that owns Firebase. Pick project `groovy-gatepass` at the top.
2. Menu, IAM & Admin, Service Accounts. Tap CREATE SERVICE ACCOUNT.
3. Name: `rules-publisher`. Tap CREATE AND CONTINUE.
4. Role: type `Firebase Rules Admin` and pick it. Tap CONTINUE, then DONE.
   Only this one role. It can read and release security rules. It cannot read or write any data.
5. In the list tap `rules-publisher@groovy-gatepass.iam.gserviceaccount.com`. Tab KEYS. ADD KEY, Create new key, JSON, CREATE.
   A `.json` file downloads. This file is a password. Do not send it to anyone, not to a session either.
6. If Google says key creation is disabled: stop here and tell the session "key creation blocked". (Then we use the keyless way, README section "Keyless".)

## Part 2. GitHub: lock the key behind your approval (4 minutes)

Use a browser, not the GitHub app (the app has no Settings pages). On a phone, ask the browser for the desktop site.

1. Open the repo on github.com. Settings, Environments, New environment.
2. Name exactly: `rules-publish`. Tap Configure environment.
3. Tick Required reviewers. Add yourself (`afnanbit2-bit`) AND Ammar Shah (his GitHub username). Either one can approve a run; the list takes up to 6 people. Leave "Prevent self-review" OFF, so whoever requested a publish can approve their own run (decision: Afnan and Ammar get identical access). Tap Save protection rules.
   Ammar must first be a collaborator of the repo with at least Write access (Settings, Collaborators, Add people), or GitHub will not offer him as a reviewer. Ammar never sees the key: the secret is stored on the Environment only, and reviewers approve a run, they cannot read secret values.
4. Deployment branches and tags: change "No restriction" to "Selected branches and tags". Add rule: `main`.
5. Environment secrets, Add environment secret. Name exactly: `FIREBASE_RULES_SA_KEY`. Value: open the downloaded `.json` file, select all, copy, paste. Add secret.
6. Delete the `.json` file from the phone or computer (Downloads, and the bin).
7. Tell the session: "rules-publish environment ready" (and that Ammar is added as reviewer).

After this, a publish works like this: the session pushes a request file, the run computes a PREVIEW (no key), GitHub sends you a notification "review pending", you or Ammar open the run (GitHub app or browser), READ THE SUMMARY ("will publish `<md5>`", node count, changed lines), tap Review deployments, tick `rules-publish`, Approve and deploy. Reject = nothing is published.
You approve the PATCH, not one md5: if the other session published while the run waited, the same patch is applied to the newer live text and published when every check passes again (the result says "live moved after the preview"). A request marked PINNED stops instead. A request older than 120 minutes publishes nothing even if approved.

## Part 3 (optional, 4 minutes). Let sessions READ live rules without asking you

Without this, a plain "fetch live" also waits for your approval, and the PREVIEW of a publish is computed on the last live text recorded on branch `rules-live-log` (it says how old that copy is) instead of on a fresh fetch. The release always fetches live itself, so nothing wrong can be published; but a fresh preview is what you want to approve. Recommended.

1. Google: repeat Part 1 with name `rules-reader` and role `Firebase Rules Viewer`. Download its key.
2. GitHub: new environment `rules-read`. NO required reviewers. Deployment branches: Selected, `main`. Secret `FIREBASE_RULES_SA_KEY` = the reader key.
3. GitHub: Settings, Secrets and variables, Actions, tab Variables, New repository variable. Name `RULES_READ_ENV`, value `rules-read`.
4. Delete the key file.

This key can only read the rules text. The rules text is already public in this repo.

## Part 5 (5 minutes, recommended). Get the approval request on your phone at once

A run that waits 45 minutes is 45 minutes of open race. GitHub cannot be made to approve by itself; these make the request reach you fast. Menu names from memory, not checked from a session.

1. GitHub mobile app, both reviewers: Profile, Settings (gear), Notifications. Turn on push for "Deployment review" (wording may differ: the entry about deployments waiting for your review). GitHub also emails "review requested" to every required reviewer: do not mute the repository.
2. Optional second channel, free, no account: install the app `ntfy` (Android / iPhone). Subscribe to a topic with a long random name, for example `groovy-rules-` followed by 20 random letters. In GitHub: Settings, Secrets and variables, Actions, New repository secret. Name `RULES_NOTIFY_URL`, value `https://ntfy.sh/<your topic>`. From then on job `notify` sends "Request <id> will publish <md5>" with a tap-through link to the run. The topic name is the only protection: anyone who knows it can read and send these pings (they contain an id, an md5 and the public run link, nothing secret). Ammar subscribes to the same topic.
3. What does NOT exist: GitHub has no setting that times out a pending approval sooner than 30 days, and a session cannot @-mention or message you on GitHub. Instead the request itself expires (`expires_at`, default 120 minutes after the preview): a late approval starts the job, the job sees the expiry and stops in seconds with `EXPIRED`. The run then shows as failed; nothing was published.

Optional repository variables (Settings, Secrets and variables, Actions, tab Variables):

| variable | default | meaning |
|---|---|---|
| `RULES_READ_ENV` | not set | Part 3: Environment with the read-only key, so previews use a fresh fetch |
| `RULES_MAX_NODES` | `19300` | AST node ceiling, the second guard behind the calculated compiled size; a result above it is refused at the preview. If this variable is already set to 19500, delete it |
| `RULES_APPROVAL_MINUTES` | `120` | life of a request that sets no `expires_at` |
| `RULES_SERIALIZE` | not set | `1` = one release at a time (README, "Serialising") |
| `RULES_PUBLISH_REF` | `main` | Part 4 |

## Part 4 (optional, later). Stronger lock on the publisher code

Today a session can push to `main`, and `main` holds the publisher code. The same is already true for the Netlify functions, which hold a stronger key. To close it for the rules key:

1. Create branch `rules-release` from `main` (GitHub, branch menu, type the name, Create branch).
2. Settings, Rules, Rulesets, New branch ruleset. Target branch `rules-release`. Tick "Restrict updates" and "Restrict deletions" and "Block force pushes". Bypass list: only you (Repository admin). Enforcement: Active. Save.
3. Environment `rules-publish` (and `rules-read`): Deployment branches: remove `main`, add `rules-release`.
4. Settings, Secrets and variables, Actions, Variables: `RULES_PUBLISH_REF` = `rules-release`.

Then only code you put on `rules-release` can ever see the key. To update the publisher later you merge a pull request into `rules-release` yourself (you see the diff first).
Not checked from the session: whether a session's push is stopped by the ruleset (it depends on how the Claude GitHub connection is listed in the bypass list). Test once: ask a session to push to `rules-release`; it must be refused.

## If something goes wrong

1. Lost or leaked key: Google console, Service Accounts, `rules-publisher`, KEYS, delete the key. It stops working at once. Make a new one and replace the secret.
2. To switch the whole thing off: GitHub, Actions, workflow `publish-firestore-rules`, menu, Disable workflow.
3. No GitHub at all: the Cloud Shell way (README, "Fallback"). It needs no setup and no key.

## INSTALL (a session does this, one commit to main)

1. Copy `.github/workflows/publish-firestore-rules.yml`, `tools/rules/publish/` (all files) and `tools/rules/` (`ast.js`, `tierA.js`, `tierB.js`, `unsp.js`, `chk/`: the node counter, the diet transform and its checker) to the repo, same paths.
2. Add a "Who and how" line to `docs/claude/rules-publish-protocol.md` pointing to `tools/rules/publish/README.md`. Add the index row in `CLAUDE.md` if wanted.
3. Run the four suites in `tools/rules/publish/test/` (`unit`, `patch.unit`, `e2e`, `patch.e2e`). Each must end with "all N assertions passed".
4. Push. No `sw.js` change is needed (nothing precached changes). The first run is a `fetch`.
5. Hypothesis, unverified: the session's git credential may push a file under `.github/workflows/`. If the push is refused for that file, the owner adds the workflow file in the GitHub web editor (Add file, Create new file, paste).
