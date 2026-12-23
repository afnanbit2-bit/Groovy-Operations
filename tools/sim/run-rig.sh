#!/usr/bin/env bash
# tools/sim/run-rig.sh: start the local simulation rig. Local only; never touches the live project.
#   tools/sim/run-rig.sh up [seed options]   start emulators (auth, firestore x2 databases, database), load the repo rules, seed, serve the portal
#   tools/sim/run-rig.sh reseed [options]    wipe the emulator data and seed again (emulators + portal keep running)
#   tools/sim/run-rig.sh down                stop what `up` started (by pid file)
# Seed options (see seed.mjs): --employees 2000 --seed 20261223 --asof YYYY-MM-DD --days 92
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
OUT="$HERE/out"
PORT="${SIM_PORT:-5173}"
FB="$HERE/node_modules/.bin/firebase"
mkdir -p "$OUT/rules"
export GCLOUD_PROJECT=demo-grvy-sim
export FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 FIREBASE_DATABASE_EMULATOR_HOST=127.0.0.1:9000

wait_port() { for _ in $(seq 1 120); do (exec 3<>/dev/tcp/127.0.0.1/$1) 2>/dev/null && return 0; sleep 1; done; echo "timeout waiting for port $1" >&2; return 1; }
stop_pid() { local f="$OUT/$1.pid"; [ -f "$f" ] || return 0; local p; p="$(cat "$f")"; kill "$p" 2>/dev/null || true; rm -f "$f"; }

cmd="${1:-up}"; shift || true
case "$cmd" in
  down)
    stop_pid vite
    stop_pid emulators
    sleep 2; echo "stopped (pid files in $OUT)"; exit 0 ;;
  reseed)
    curl -s -X DELETE "http://127.0.0.1:8080/emulator/v1/projects/demo-grvy-sim/databases/(default)/documents" >/dev/null
    curl -s -X DELETE "http://127.0.0.1:8080/emulator/v1/projects/demo-grvy-sim/databases/hrm-db/documents" >/dev/null
    curl -s -X DELETE "http://127.0.0.1:9099/emulator/v1/projects/demo-grvy-sim/accounts" >/dev/null
    curl -s -X PUT "http://127.0.0.1:9000/.json?ns=demo-grvy-sim&auth=owner" -d 'null' >/dev/null
    node "$HERE/seed.mjs" "$@"; exit 0 ;;
  up) ;;
  *) echo "usage: $0 up|reseed|down [seed options]" >&2; exit 2 ;;
esac

[ -x "$FB" ] || (cd "$HERE" && npm install --legacy-peer-deps --no-audit --no-fund)
[ -d "$REPO/hrm-portal/node_modules" ] || (cd "$REPO/hrm-portal" && npm ci --no-audit --no-fund)

# The emulator loads these byte-for-byte copies of the repo's rules (firebase-tools requires rules paths inside the config's folder).
cp "$REPO/database.rules.json" "$OUT/rules/database.rules.json"
cp "$REPO/firestore.rules" "$OUT/rules/firestore.rules"
cp "$REPO/firestore.hrm.rules" "$OUT/rules/firestore.hrm.rules"

if [ ! -f "$OUT/emulators.pid" ] || ! kill -0 "$(cat "$OUT/emulators.pid")" 2>/dev/null; then
  ( cd "$HERE"; nohup "$FB" emulators:start --config firebase.sim.json --project demo-grvy-sim --only firestore,auth,database > "$OUT/emulators.log" 2>&1 < /dev/null & echo $! > "$OUT/emulators.pid" )
fi
wait_port 8080; wait_port 9099; wait_port 9000
node "$HERE/load-rules.mjs"
node "$HERE/seed.mjs" "$@"

if [ ! -f "$OUT/vite.pid" ] || ! kill -0 "$(cat "$OUT/vite.pid")" 2>/dev/null; then
  ( cd "$REPO/hrm-portal"; export VITE_USE_EMULATOR=1 SIM_PORT="$PORT"; nohup ./node_modules/.bin/vite --config "$HERE/vite.sim.config.mjs" > "$OUT/vite.log" 2>&1 < /dev/null & echo $! > "$OUT/vite.pid" )
fi
wait_port "$PORT"
cat <<MSG

Rig is up (emulators + seeded data + portal built with VITE_USE_EMULATOR=1).
  Sign-in page : http://127.0.0.1:$PORT/
  Portal       : http://127.0.0.1:$PORT/hrm/
  Logins       : $OUT/logins.json
  Second db    : in the browser run  localStorage.setItem('gv_hrm_db','1')  to route HRM collections to hrm-db (both are seeded)
  Stop         : tools/sim/run-rig.sh down
MSG
