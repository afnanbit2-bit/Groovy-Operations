#!/usr/bin/env bash
# Writes the result of one publisher run to the log branch (default rules-live-log), where every session can read it
# with plain git: runs/<request id>/, live/<rollback file>, live/LATEST.rules + LATEST.json, LEDGER.md.
# LEDGER.md here IS the live ledger: the workflow writes the row, nobody copies it by hand.
# Runs in the `record` job, which holds NO Google secret. Env: OUT_DIR, REQUEST_ID, REMOTE_URL, LOG_BRANCH, RUN_URL,
# MODE, RUN_RESULT (result of the last job that should have written a result), and optionally
# OUT_DIRS = "dir1:dir2:dir3": the result folders of the jobs read, preview, publish IN THAT ORDER; they are merged
# into OUT_DIR, a later job's result.json / summary.md replacing an earlier one's.
set -euo pipefail
OUT_DIR="${OUT_DIR:?}"; REQUEST_ID="${REQUEST_ID:?}"; REMOTE_URL="${REMOTE_URL:?}"; LOG_BRANCH="${LOG_BRANCH:-rules-live-log}"
case "$REQUEST_ID" in *[!A-Za-z0-9._-]*|.*) echo "bad request id"; exit 1;; esac
W="$(mktemp -d)"
mkdir -p "$OUT_DIR"
if [ -n "${OUT_DIRS:-}" ]; then
  IFS=':' read -r -a parts <<< "$OUT_DIRS"
  for d in "${parts[@]}"; do
    [ -d "$d" ] || continue
    for f in "$d"/*; do [ -f "$f" ] && cp "$f" "$OUT_DIR/$(basename "$f")"; done
  done
fi
if [ ! -f "$OUT_DIR/result.json" ]; then
  # no job ran the tool: runner failure, self-test failure, bad request
  printf '{"tool":"rules-publish","mode":"%s","status":"not-run","stop":"JOB_%s","exit":null,"message":"The run ended as %s before the tool wrote a result (a setup step failed or the request was refused). Nothing was changed. See the run page."}\n' "${MODE:-}" "${RUN_RESULT:-unknown}" "${RUN_RESULT:-unknown}" > "$OUT_DIR/result.json"
fi
# a publish that was previewed but whose release job did not run to a result: approval rejected, expired or cancelled
node -e '
  const fs=require("fs"),f=process.argv[1]+"/result.json",r=JSON.parse(fs.readFileSync(f,"utf8")),res=process.argv[2]||"unknown";
  if(r.status==="previewed"&&res!=="success"){r.previewStatus="previewed";r.status="not-published";r.stop="JOB_"+res;r.exit=null;
    r.message="Previewed ("+(r.candidate&&r.candidate.md5)+" on live "+(r.live&&r.live.md5)+"), but the release job ended as "+res+" (approval rejected, not given yet, or cancelled). Nothing was changed.";
    fs.writeFileSync(f,JSON.stringify(r,null,2)+"\n");}
' "$OUT_DIR" "${RUN_RESULT:-unknown}"
for attempt in 1 2 3 4; do
  rm -rf "$W"; mkdir -p "$W"; cd "$W"
  git init -q .; git config user.name "rules-publish"; git config user.email "rules-publish@users.noreply.github.com"
  git remote add origin "$REMOTE_URL"
  if git fetch -q --depth=1 origin "refs/heads/$LOG_BRANCH" 2>/dev/null; then git checkout -q -B "$LOG_BRANCH" FETCH_HEAD; else git checkout -q --orphan "$LOG_BRANCH"; fi
  [ -f README.md ] || printf '# Firestore rules live log (written by .github/workflows/publish-firestore-rules.yml)\n\n- `live/LATEST.rules` + `live/LATEST.json`: the live ruleset as last fetched.\n- `live/ROLLBACK-live-*.rules`: every live text seen before a run (rollback copies).\n- `runs/<request id>/result.json`: the outcome of each run (`preview.json`, `preview.diff`: what the reviewer was shown).\n- `LEDGER.md`: THE live ledger: one row per release made by the workflow.\n\nNever edit by hand.\n' > README.md
  rm -rf "runs/$REQUEST_ID"; mkdir -p "runs/$REQUEST_ID" live
  for f in result.json summary.md candidate.stripped.rules preview.json preview.diff; do [ -f "$OUT_DIR/$f" ] && cp "$OUT_DIR/$f" "runs/$REQUEST_ID/$f"; done
  printf '%s\n' "${RUN_URL:-}" > "runs/$REQUEST_ID/run-url.txt"
  # a release of SHORTENED text keeps the readable text under the md5 of what went live: live/READABLE-<live md5>.rules (default database only)
  if [ -f "$OUT_DIR/readable.rules" ] && [ -f "$OUT_DIR/candidate.stripped.rules" ] && [ "$(node -p 'require(process.argv[1]).status' "$OUT_DIR/result.json")" = "published" ] && [ "$(node -p 'require(process.argv[1]).database||"(default)"' "$OUT_DIR/result.json")" = "(default)" ]; then
    cp "$OUT_DIR/readable.rules" "live/READABLE-$(md5sum "$OUT_DIR/candidate.stripped.rules" | cut -d' ' -f1).rules"
  fi
  for f in "$OUT_DIR"/ROLLBACK-live-*.rules; do
    [ -f "$f" ] || continue
    cp "$f" "live/$(basename "$f")"
  done
  node -e '
    const fs=require("fs"),c=require("crypto"),out=process.argv[1];const r=JSON.parse(fs.readFileSync(out+"/result.json","utf8"));
    // a named database keeps its own LATEST and ledger (live/<db>/LATEST.*, LEDGER-<db>.md); the default is unchanged
    const db=r.database&&r.database!=="(default)"&&/^[a-z][a-z0-9-]{2,61}[a-z0-9]$/.test(r.database)?r.database:null;
    const LD=db?"live/"+db:"live",LEDGER=db?"LEDGER-"+db+".md":"LEDGER.md";if(db)fs.mkdirSync(LD,{recursive:true});
    // LATEST = live after this run: the released text if this run published, else the text it last fetched from Google
    let latest=null;
    if(r.status==="published"){latest=out+"/candidate.stripped.rules";
      const head="| UTC time | who | live md5 | bytes | what changed | rollback file |\n|---|---|---|---|---|---|\n";
      if(!fs.existsSync(LEDGER))fs.writeFileSync(LEDGER,"# LIVE LEDGER"+(db?" of database "+db:"")+": every release made by the publish workflow (newest last). Written by the workflow.\n\n"+head);
      fs.appendFileSync(LEDGER,r.ledgerRow+"\n");}
    else if(r.live&&r.live.file&&/^ROLLBACK-live-[0-9a-z-]+\.rules$/.test(r.live.file)&&fs.existsSync(out+"/"+r.live.file))latest=out+"/"+r.live.file;
    if(latest){fs.copyFileSync(latest,LD+"/LATEST.rules");const t=fs.readFileSync(LD+"/LATEST.rules");const x=r.released||r.live;
      fs.writeFileSync(LD+"/LATEST.json",JSON.stringify({md5:c.createHash("md5").update(t).digest("hex"),bytes:t.length,rulesetName:x.rulesetName,releasedAt:x.updateTime,seenAt:r.endedAt,request:process.argv[2]},null,2)+"\n");}
  ' "$OUT_DIR" "$REQUEST_ID"
  git add -A
  git commit -q -m "rules ${MODE:-run} $REQUEST_ID: $(node -p 'const r=require(process.argv[1]);(r.stop||r.status)' "$OUT_DIR/result.json")" || { echo "nothing new to record"; exit 0; }
  if git push -q origin "HEAD:refs/heads/$LOG_BRANCH"; then echo "recorded on $LOG_BRANCH: runs/$REQUEST_ID"; exit 0; fi
  echo "push lost a race (attempt $attempt), retrying"; sleep $((attempt * 3))
done
echo "could not record the result on $LOG_BRANCH"; exit 1
