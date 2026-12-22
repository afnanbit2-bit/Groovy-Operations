#!/usr/bin/env bash
# Writes the result of one publisher run to the log branch (default rules-live-log), where every session can read it
# with plain git: runs/<request id>/, live/<rollback file>, live/LATEST.rules + LATEST.json, LEDGER.md.
# Runs in the `record` job, which holds NO Google secret. Env: OUT_DIR, REQUEST_ID, REMOTE_URL, LOG_BRANCH, RUN_URL,
# RUN_RESULT (result of the publish job), MODE.
set -euo pipefail
OUT_DIR="${OUT_DIR:?}"; REQUEST_ID="${REQUEST_ID:?}"; REMOTE_URL="${REMOTE_URL:?}"; LOG_BRANCH="${LOG_BRANCH:-rules-live-log}"
case "$REQUEST_ID" in *[!A-Za-z0-9._-]*|.*) echo "bad request id"; exit 1;; esac
W="$(mktemp -d)"
mkdir -p "$OUT_DIR"
if [ ! -f "$OUT_DIR/result.json" ]; then
  # the publish job never ran the tool: approval rejected or timed out, runner failure, self-test failure
  printf '{"tool":"rules-publish","mode":"%s","status":"not-run","stop":"JOB_%s","exit":null,"message":"The publish job ended as %s before the tool wrote a result (approval rejected or expired, or a setup step failed). Nothing was changed. See the run page."}\n' "${MODE:-}" "${RUN_RESULT:-unknown}" "${RUN_RESULT:-unknown}" > "$OUT_DIR/result.json"
fi
for attempt in 1 2 3 4; do
  rm -rf "$W"; mkdir -p "$W"; cd "$W"
  git init -q .; git config user.name "rules-publish"; git config user.email "rules-publish@users.noreply.github.com"
  git remote add origin "$REMOTE_URL"
  if git fetch -q --depth=1 origin "refs/heads/$LOG_BRANCH" 2>/dev/null; then git checkout -q -B "$LOG_BRANCH" FETCH_HEAD; else git checkout -q --orphan "$LOG_BRANCH"; fi
  [ -f README.md ] || printf '# Firestore rules live log (written by .github/workflows/publish-firestore-rules.yml)\n\n- `live/LATEST.rules` + `live/LATEST.json`: the live ruleset as last fetched.\n- `live/ROLLBACK-live-*.rules`: every live text seen before a run (rollback copies).\n- `runs/<request id>/result.json`: the outcome of each run.\n- `LEDGER.md`: one row per release made by the workflow.\n\nNever edit by hand.\n' > README.md
  rm -rf "runs/$REQUEST_ID"; mkdir -p "runs/$REQUEST_ID" live
  for f in result.json summary.md candidate.stripped.rules; do [ -f "$OUT_DIR/$f" ] && cp "$OUT_DIR/$f" "runs/$REQUEST_ID/$f"; done
  printf '%s\n' "${RUN_URL:-}" > "runs/$REQUEST_ID/run-url.txt"
  for f in "$OUT_DIR"/ROLLBACK-live-*.rules; do
    [ -f "$f" ] || continue
    cp "$f" "live/$(basename "$f")"
    # LATEST = live after this run: the released text if this run published, else the text fetched
    cp "$f" live/LATEST.rules
  done
  node -e '
    const fs=require("fs"),c=require("crypto");const r=JSON.parse(fs.readFileSync(process.argv[1]+"/result.json","utf8"));
    if(r.status==="published"){fs.copyFileSync(process.argv[1]+"/candidate.stripped.rules","live/LATEST.rules");
      const head="| UTC time | who | live md5 | bytes | what changed | rollback file |\n|---|---|---|---|---|---|\n";
      if(!fs.existsSync("LEDGER.md"))fs.writeFileSync("LEDGER.md","# Releases made by the publish workflow (copy each row into docs/claude/rules-publish-protocol.md)\n\n"+head);
      fs.appendFileSync("LEDGER.md",r.ledgerRow+"\n");}
    if(fs.existsSync("live/LATEST.rules")&&(r.live||r.released)){const t=fs.readFileSync("live/LATEST.rules");const x=r.released||r.live;
      fs.writeFileSync("live/LATEST.json",JSON.stringify({md5:c.createHash("md5").update(t).digest("hex"),bytes:t.length,rulesetName:x.rulesetName,releasedAt:x.updateTime,seenAt:r.endedAt,request:process.argv[2]},null,2)+"\n");}
  ' "$OUT_DIR" "$REQUEST_ID"
  git add -A
  git commit -q -m "rules ${MODE:-run} $REQUEST_ID: $(node -p 'const r=require(process.argv[1]);(r.stop||r.status)' "$OUT_DIR/result.json")" || { echo "nothing new to record"; exit 0; }
  if git push -q origin "HEAD:refs/heads/$LOG_BRANCH"; then echo "recorded on $LOG_BRANCH: runs/$REQUEST_ID"; exit 0; fi
  echo "push lost a race (attempt $attempt), retrying"; sleep $((attempt * 3))
done
echo "could not record the result on $LOG_BRANCH"; exit 1
