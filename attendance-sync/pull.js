// ── K40 network puller (recommended replacement for sync.js) ─────────────
// Reads the attendance clock DIRECTLY over TCP/IP using the native ZK protocol
// (the same way the ZKTeco desktop app connects), then forwards new punches to
// the /iclock receiver Function — which writes them to Firebase.
//
// Why this instead of sync.js: it never touches the Access database or the Jet
// OLEDB driver (the cause of "mostly results in errors"). It only needs to run
// on any always-on machine that can reach the clock on the LAN. No Firebase
// credentials live here — the receiver Function owns all the writes.
//
//   Run:  cd attendance-sync && npm install && node pull.js
//   IP/port override:  set ZK_IP=192.168.100.201 & set ZK_PORT=4370
const https = require("https");
const fs = require("fs");
const path = require("path");

const DEVICE_IP = process.env.ZK_IP || "192.168.100.201";
const DEVICE_PORT = parseInt(process.env.ZK_PORT || "4370", 10);
const ENDPOINT = "https://groovyoperations.netlify.app/iclock/cdata?SN=PULLER&table=ATTLOG&Stamp=9999";
const STATE_FILE = path.join(__dirname, "last_pull.json");
const INTERVAL_MS = 60000;

// ── Punch state (IN/OUT) ─────────────────────────────────────────────────
// node-zklib 1.3.0 decodes only {userSn, deviceUserId, recordTime} from each 40-byte
// record. The punch-state byte is at offset 31 (verify type at 26). We read them from
// the raw buffer the library already downloads, without editing node_modules.
const REC = 40, HEAD = 4;
function decodeState(buf) {
  try {
    if (!buf || buf.length < REC) return "";
    return String(buf.readUInt8(31));
  } catch (_) { return ""; }
}
function decodeVerify(buf) {
  try { return buf && buf.length >= REC ? buf.readUInt8(26) : null; } catch (_) { return null; }
}
// raw = the whole attendance download (4-byte header + N x 40-byte records).
// Returns one state string per record, in the library's order; [] if unreadable.
function decodeStates(raw) {
  try {
    if (!raw || raw.length < HEAD) return [];
    const out = [];
    for (let o = HEAD; o + REC <= raw.length; o += REC) out.push(decodeState(raw.subarray(o, o + REC)));
    return out;
  } catch (_) { return []; }
}
// Per-instance wrap of the library's TCP buffer read: keeps a copy of the raw download so we
// can read the state bytes. getAttendances itself runs unchanged. UDP fallback => no states.
function captureRaw(zk) {
  const box = { raw: null };
  const tcp = zk.zklibTcp;
  if (tcp && typeof tcp.readWithBuffer === "function") {
    const orig = tcp.readWithBuffer.bind(tcp);
    tcp.readWithBuffer = async (...a) => {
      const r = await orig(...a);
      try { if (r && r.data) box.raw = Buffer.from(r.data); } catch (_) {}
      return r;
    };
  }
  return box;
}

function fmt(d) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
function getLast() { try { return JSON.parse(fs.readFileSync(STATE_FILE)).last || ""; } catch { return ""; } }
function saveLast(ts) { fs.writeFileSync(STATE_FILE, JSON.stringify({ last: ts })); }

// POST tab-separated ATTLOG lines to the receiver (same format the device uses).
function post(lines) {
  return new Promise((resolve, reject) => {
    const body = lines.join("\n");
    const u = new URL(ENDPOINT);
    const req = https.request(
      { hostname: u.hostname, path: u.pathname + u.search, method: "POST",
        headers: { "Content-Type": "text/plain", "Content-Length": Buffer.byteLength(body) } },
      (res) => { let d = ""; res.on("data", (c) => (d += c)); res.on("end", () => resolve(d)); }
    );
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

async function pull() {
  const ZKLib = require("node-zklib");
  const zk = new ZKLib(DEVICE_IP, DEVICE_PORT, 10000, 4000);
  try {
    const box = captureRaw(zk);
    await zk.createSocket();
    const res = await zk.getAttendances();
    const recs = (res && res.data) || [];
    // States line up with records only if the counts match; otherwise send '' (punches still flow).
    let states = decodeStates(box.raw);
    if (states.length !== recs.length) states = [];
    // First run: only forward the last 24h so we don't replay the whole log.
    let last = getLast() || fmt(new Date(Date.now() - 86400000));
    const fresh = recs
      .map((r, i) => ({ id: String(r.deviceUserId || r.userId || r.uid || "").trim(), t: new Date(r.recordTime), st: states[i] || "" }))
      .filter((r) => r.id && !isNaN(r.t) && fmt(r.t) > last)
      .sort((a, b) => a.t - b.t);
    if (fresh.length) {
      const lines = fresh.map((r) => `${r.id}\t${fmt(r.t)}\t${r.st}\t1\t0\t0`);
      await post(lines);
      saveLast(fmt(fresh[fresh.length - 1].t));
      console.log(`[${new Date().toLocaleTimeString()}] forwarded ${fresh.length} punch(es)`);
    } else {
      console.log(`[${new Date().toLocaleTimeString()}] no new punches`);
    }
  } catch (e) {
    console.error("pull error:", e.message);
  } finally {
    try { await zk.disconnect(); } catch (_) {}
  }
}

module.exports = { decodeState, decodeVerify, decodeStates, captureRaw };

if (require.main === module) {
  pull();
  setInterval(pull, INTERVAL_MS);
  console.log(`K40 network puller → ${DEVICE_IP}:${DEVICE_PORT} every ${INTERVAL_MS / 1000}s. Ctrl+C to stop.`);
}
