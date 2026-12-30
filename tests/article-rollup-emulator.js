/* ─────────────────────────────────────────────────────────────────────────
   tests/article-rollup-emulator.js — the article rollup's REAL handler, with the
   REAL Firestore client, against the Firestore EMULATOR, at live size and inside
   the live memory limit (Netlify functions: 1024 MB by default).

   Not a *.test.js: it needs firebase-admin, the emulator and Java, and CI installs
   nothing (tests/shopify-article-rollup.test.js is the CI suite, over a fake).
   What this adds is what a fake cannot say: how much memory the real client needs
   to decode the documents, and at which step a run dies. All data is made up.

   node tests/article-rollup-emulator.js seed <total docs> [snapshots] [entries per snapshot]
   node tests/article-rollup-emulator.js run [function file]     one handler call; every query, write and memory reading goes to
                                                                 stderr with a synchronous write, so the trace survives a kill
   node tests/article-rollup-emulator.js clear                   drops what a run wrote (year docs, summary, status, checkpoints)
   node tests/article-rollup-emulator.js age [minutes]           moves the heartbeat of a killed run back, so that the next run takes it over
   node tests/article-rollup-emulator.js digest                  a hash of the year docs + summary, and the status

   Env: FIRESTORE_EMULATOR_HOST (local only, refused otherwise), PROJECT (demo-...),
   NODE_PATH = a node_modules holding firebase-admin. KILL_AT=<n> kills the process
   (SIGKILL) at the n-th query;
   KILL_AT_COMMIT=<n> at the n-th commit of year docs.
   NEXT_DAY=1 runs it as tomorrow (runRollup with a later nowMs instead of the handler). To hold a run to the live limit, on Linux:
     systemd-run --scope -p MemoryMax=1024M -p MemorySwapMax=0 node tests/article-rollup-emulator.js run
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
if (!/^(127\.0\.0\.1|localhost)(:|$)/.test(process.env.FIRESTORE_EMULATOR_HOST || '')) { console.error('refusing to run: FIRESTORE_EMULATOR_HOST is not a local emulator'); process.exit(2); }
const PROJECT = process.env.PROJECT || 'demo-article-rollup';
if (!/^demo-/.test(PROJECT)) { console.error('refusing to run: PROJECT must start with demo-'); process.exit(2); }
const [cmd, ...args] = process.argv.slice(2);
const say = (o) => fs.writeSync(2, JSON.stringify(o) + '\n');
const OUT = ['shopify_article_daily', 'shopify_article_summary', 'shopify_rollup_meta'];

const admin = require('firebase-admin');
const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({ project_id: PROJECT, client_email: 'x@example.invalid', private_key: privateKey });   // made up on the spot; the emulator ignores it
const open = () => { if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) }); return admin.firestore(); };

// Made-up documents with the fields and sizes the sync functions write (shopify-order-sync, -catalog-sync, -inventory-snapshot).
const SIZES = ['XS', 'S', 'M', 'L', 'XL', '2XL'], VARIANTS = 2400, LAST = Date.UTC(2026, 11, 29), DAYS = 270;
const day = (back) => new Date(LAST - back * 86400000).toISOString().slice(0, 10);
const skuAt = (v) => 'GT' + String(Math.floor(v / 6)).padStart(3, '0') + '-' + SIZES[v % 6];
async function seed(total, snaps, entries) {
  const db = open(), stamp = admin.firestore.Timestamp.fromMillis(LAST);
  const w = db.bulkWriter({ throttling: false });
  w.onWriteError((e) => e.failedAttempts < 5);
  for (let v = 0; v < VARIANTS; v++) w.set(db.doc('shopify_products/' + (40000000000000 + v)), {
    sku: skuAt(v), product_id: 7000000000000 + Math.floor(v / 6), product_title: 'Made-up article number ' + Math.floor(v / 6), color: 'Black', size: SIZES[v % 6], option3: '', price: 1500, inventory_item_id: 42000000000000 + v,
    image_url: 'https://example.invalid/files/picture-of-article-' + Math.floor(v / 6) + '.jpg?v=1700000000', product_type: 'Tee', tags: ['summer', 'cotton', 'new-in'], status: 'active',
    created_at: '2026-03-01T10:00:00+05:00', published_at: '2026-03-20T10:00:00+05:00', last_synced_at: stamp, needs_review: false });
  for (let s = 0; s < snaps; s++) {
    const items = {}; let sum = 0;
    for (let i = 0; i < entries; i++) { const n = (i * 7 + s * 3) % 40; sum += n; items[42000000000000 + i] = { available: n, variant_id: i < VARIANTS ? String(40000000000000 + i) : null, sku: i < VARIANTS ? skuAt(i) : '' }; }
    const d = day(s);
    await db.doc('shopify_inventory_snapshots/' + d).set({ date: d, snapshot_at: admin.firestore.Timestamp.fromMillis(Date.parse(d + 'T22:00:00+05:00')), location_id: 1, location_ids: ['1'], locations_seen: 1, total_available: sum, variant_count: entries, items, complete: true, pages: 14, item_count: entries, level_rows: entries });
  }
  const lines = total - VARIANTS - snaps, STAT = ['paid', 'paid', 'paid', 'paid', 'pending', 'voided', 'refunded', 'partially_refunded'];
  for (let i = 0; i < lines; i++) {
    const h = (i * 2654435761) >>> 0, v = h % VARIANTS, fs_ = STAT[(h >>> 8) % STAT.length], part = fs_ === 'partially_refunded';
    const oid = 5000000000000 + Math.floor(i / 2), lid = 13000000000000 + i;
    w.set(db.doc('shopify_line_items/' + oid + '_' + lid), {
      order_id: oid, line_item_id: lid, sku: i % 97 === 0 ? '' : skuAt(v), product_title: 'Made-up article number ' + Math.floor(v / 6), color: 'Black', size: SIZES[v % 6], product_type: 'Tee', quantity: 1 + (h >>> 12) % 3, price: 999.5 + (h >>> 16) % 1500,
      order_created_at: day(Math.floor(i * DAYS / lines)) + 'T14:00:00+05:00', financial_status: fs_, cancelled_at: fs_ === 'voided' ? '2026-09-01T10:00:00+05:00' : null, refunded_quantity: part ? 1 : 0, refunded_at: part ? '2026-09-01T10:00:00+05:00' : null, synced_at: stamp });
    if (i % 5000 === 4999) await w.flush();
  }
  await w.close();
  say({ seeded: { line_items: lines, products: VARIANTS, snapshots: snaps, total } });
}

async function clear() {
  const db = open();
  for (const c of OUT) { const refs = await db.collection(c).listDocuments(); for (let i = 0; i < refs.length; i += 100) { const b = db.batch(); refs.slice(i, i + 100).forEach((r) => b.delete(r)); await b.commit(); } }
}
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, n) => { o[n] = x[n]; return o; }, {}) : x));   // Firestore maps have no key order
// a killed run is taken over 20 minutes after its last heartbeat: move that heartbeat back instead of waiting
async function age(minutes) {
  const ref = open().doc('shopify_rollup_meta/status'), s = (await ref.get()).data(), back = (x) => new Date(Date.parse(x) - minutes * 60000).toISOString();
  await ref.update({ heartbeat_at: back(s.heartbeat_at), started_at: back(s.started_at) });
}
async function digest() {
  const db = open(), h = crypto.createHash('sha256'); let n = 0;
  for (const c of OUT.slice(0, 2)) for (const d of (await db.collection(c).get()).docs) { h.update(d.ref.path + canon(d.data())); n++; }
  const st = (await db.doc('shopify_rollup_meta/status').get()).data() || null;
  const left = (await db.collection('shopify_rollup_meta').listDocuments()).map((r) => r.id).filter((x) => /^ckpt/.test(x));
  console.log(JSON.stringify({ docs: n, sha: h.digest('hex').slice(0, 24), checkpoint_docs_left: left.length, status: st }));
}

async function run(file) {
  const F = require('@google-cloud/firestore'), mb = (x) => Math.round(x / 1048576), t0 = Date.now();
  let queries = 0, commits = 0, peakRss = 0, peakHeap = 0, last = '';
  const mem = () => { const m = process.memoryUsage(); peakRss = Math.max(peakRss, m.rss); peakHeap = Math.max(peakHeap, m.heapUsed); return { s: Math.round((Date.now() - t0) / 100) / 10, rss: mb(m.rss), heap: mb(m.heapUsed), ext: mb(m.external) }; };
  const step = (what) => { last = what; say(Object.assign({ step: what }, mem())); };
  const wrap = (proto, name, label) => { const real = proto[name]; proto[name] = async function (...a) { const l = label(this, a); step(l + ' >'); const r = await real.apply(this, a); step(l + ' < ' + (r && r.size !== undefined ? r.size + ' docs' : 'ok')); return r; }; };
  wrap(F.Query.prototype, 'get', (q) => { queries++; if (+process.env.KILL_AT === queries) { step('KILL_AT ' + queries); process.kill(process.pid, 'SIGKILL'); } return 'query ' + queries + ' ' + q._queryOptions.collectionId; });
  wrap(F.DocumentReference.prototype, 'set', (r, a) => 'set ' + r.path + (r.id === 'status' ? ' state=' + a[0].state : ''));
  wrap(F.WriteBatch.prototype, 'commit', (b) => { const n = b._ops ? b._ops.length : 0; if (n > 1 && ++commits === +process.env.KILL_AT_COMMIT) { step('KILL_AT_COMMIT ' + commits); process.kill(process.pid, 'SIGKILL'); } return 'commit ' + n + ' writes'; });
  const timer = setInterval(() => { const m = mem(); if (process.env.TICK) say(Object.assign({ tick: last }, m)); }, 50); timer.unref();
  const fn = require(path.resolve(file || path.join(__dirname, '../netlify/functions/shopify-article-rollup-background.js')));
  process.on('exit', (code) => { mem(); say({ exit: code, last_step: last, seconds: (Date.now() - t0) / 1000, queries, peak_rss_mb: mb(peakRss), peak_heap_mb: mb(peakHeap), max_rss_mb: Math.round(process.resourceUsage().maxRSS / 1024) }); });
  const r = process.env.NEXT_DAY ? await fn.runRollup({ db: open(), nowMs: Date.now() + 86400000, mode: 'nightly' }) : await fn.handler({});
  console.log(JSON.stringify(r));
}

(async () => {
  if (cmd === 'seed') await seed(+args[0], +(args[1] || 200), +(args[2] || 3400));
  else if (cmd === 'run') await run(args[0]);
  else if (cmd === 'clear') await clear();
  else if (cmd === 'digest') await digest();
  else if (cmd === 'age') await age(+args[0] || 25);
  else { console.error('seed | run | clear | age | digest'); process.exit(2); }
  process.exit(process.exitCode || 0);
})().catch((e) => { console.error(e); process.exit(1); });
