#!/usr/bin/env bash
# FALLBACK when GitHub Actions cannot be used: the owner runs the same publisher from Google Cloud Shell
# (a terminal in the browser, also on a phone; already signed in as the Google account, nothing to install, no key).
#
#   bash tools/rules/publish/cloudshell.sh fetch
#   bash tools/rules/publish/cloudshell.sh check   <candidate ref> <candidate path> <expected live md5>
#   bash tools/rules/publish/cloudshell.sh publish <candidate ref> <candidate path> <expected live md5> <candidate md5> "<who>" "<what changed>" [blocks removed on purpose]
#   bash tools/rules/publish/cloudshell.sh request <request id>      a PATCH request file rules-publish-requests/<id>.json that is on main
#
# Run it from a clone of the repo. Result files (the live text = rollback copy included) stay in ~/grvy-rules-out/.
set -euo pipefail
cd "$(dirname "$0")/../../.."
MODE="${1:?fetch | check | publish | request}"; REF="${2:-}"; FILE="${3:-}"
OUT="$HOME/grvy-rules-out/$(date -u +%Y%m%d-%H%M%S)-$MODE"; mkdir -p "$OUT"
if [ "$MODE" = request ]; then
  # the request file is read from the tip of main and validated by resolve.js; live is fetched by the tool itself
  WORK_DIR="$OUT/work" REQUEST_ID="$REF" REQUEST_SHA="" INPUT_MODE=publish node tools/rules/publish/resolve.js
  export REQUEST_FILE="$OUT/work/request.json" LEDGER_FILE="$OUT/work/LEDGER.md" LOCK_FILE="$OUT/work/NOTES.md" READABLE_DIR="$OUT/work/readable"
  MODE=publish; set -- publish
elif [ "$MODE" != fetch ]; then
  case "$REF$FILE" in *[!A-Za-z0-9._/-]*|*..*) echo "bad ref or path"; exit 1 ;; esac
  git fetch -q --no-tags --depth=1 origin "$REF"
  git show "FETCH_HEAD:$FILE" > "$OUT/candidate.rules"
  export CANDIDATE_FILE="$OUT/candidate.rules" CANDIDATE_SOURCE="$FILE @ $(git rev-parse FETCH_HEAD)"
  SHELL_STRIP_MD5="$( (grep -v '^\s*//' "$OUT/candidate.rules" | sed 's/^[ \t]*//' | grep -v '^$' || true) | md5sum | cut -d' ' -f1)"; export SHELL_STRIP_MD5
fi
GOOGLE_ACCESS_TOKEN="$(gcloud auth print-access-token)"; export GOOGLE_ACCESS_TOKEN
export MODE OUT_DIR="$OUT" PROJECT_ID="${PROJECT_ID:-groovy-gatepass}" EXPECTED_LIVE_MD5="${4:-}" EXPECTED_CANDIDATE_MD5="${5:-}" WHO="${6:-}" WHAT="${7:-}" ALLOW_REMOVED_BLOCKS="${8:-}"
[ -f tools/rules/ast.js ] && export AST_TOOL="$PWD/tools/rules/ast.js"
set +e; node tools/rules/publish/publish.js; code=$?; set -e
echo; echo "Result files: $OUT"; echo "Send this line to the session:"
node -e 'const r=require(process.argv[1]);console.log("RULES "+r.mode+" "+(r.stop||r.status)+" live-before="+(r.live&&r.live.md5)+" live-after="+((r.released&&r.released.md5)||"unchanged")+(r.ledgerRow?"\n"+r.ledgerRow:""))' "$OUT/result.json"
if [ "$code" = 0 ] && [ -f "$OUT/readable.rules" ] && [ -f "$OUT/candidate.stripped.rules" ] && [ "$MODE" = publish ]; then
  echo "Live is a shortened text now. No later patch can be applied until this file is on the branch rules-live-log:"
  echo "  $OUT/readable.rules   as   live/READABLE-$(md5sum "$OUT/candidate.stripped.rules" | cut -d' ' -f1).rules"
fi
exit $code
