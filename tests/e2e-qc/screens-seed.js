/* tests/e2e-qc/screens-seed.js: the made-up QC floor for tests/e2e-qc/screens-rig.js. Not a suite.
   Every QC record below is made by the app's REAL writers (phQcAddLot, qcRecord, phQcClose, bookTransfer ...) running in the simulated devices of tests/qc-m0-kit.js
   with the switch on and a clock that starts days ago, so a seeded document has the shape a real save gives it. Nothing here touches a network.
   buildSeed() -> { docs: {path: data}, pos: {key: PO id}, expect } */
'use strict';
const path = require('path');
const { makeStore } = require('../qc-m0-fs');
const { makeDevice, mkPO, CLOCK } = require('../qc-m0-kit');
const core = require(path.join(__dirname, '..', '..', 'netlify', 'lib', 'qc-pin-core.js'));
const DAY = 864e5;
const ON = { 'js/qc-v1-write.js': [['const QCV1_ALL=false;', 'const QCV1_ALL=true;']] };
const IDS = ['count', 'size_article', 'shade', 'stitching', 'fabric', 'shape', 'measured_pieces', 'print'];
const b64u = o => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const PEOPLE = {};   // first name in lower case -> the roster row of the code
core.peopleRows().forEach(p => { PEOPLE[p.displayName.toLowerCase()] = p; });
const stamp = (who, station) => { const p = PEOPLE[who]; return { employeeId: p.employeeId, stamp: b64u({ employeeId: p.employeeId, name: p.displayName, role: p.role, station, iat: CLOCK.t, exp: CLOCK.t + 36e5 }) + '.seed' }; };
const sheet = (bundle, fail, fault) => {
  const checks = {}; IDS.forEach(id => { checks[id] = fail && fail[id] ? { ok: false, note: fail[id] } : { ok: true }; });
  checks.measured_pieces.measures = [{ spec: 20, actual: fail && fail.measured_pieces ? 22 : 20.5 }];
  return Object.assign({ bundle, checks }, fault ? { fault } : {});
};
const POS = { notStarted: 'PO-1101', halfCounted: 'PO-1102', readyToSort: 'PO-1103', inRework: 'PO-1104', askedShort: 'PO-1105', askedExact: 'PO-1106', askedOver: 'PO-1107', closed: 'PO-1108',
  bstock: 'PO-1109', readyForStn: 'PO-1110', stnA: 'PO-1111', stnB: 'PO-1112', manyBundles: 'PO-1113', longName: 'PO-1114', olderA: 'PO-988', olderB: 'PO-971' };

async function buildSeed(nowMs) {
  const now = nowMs || Date.now(), wasT = CLOCK.t, wasF = CLOCK.frozen; CLOCK.frozen = false;
  const S = makeStore(); let bn = 500;
  const dev = u => makeDevice(S, u, u, { extraFiles: ['js/qc-flow.js', 'js/qc-v1-write.js'], mut: ON });
  const q = dev('qcteam'), p = dev('packing'), m = dev('shahmeer'), all = [q, p, m];
  const must = (r, what) => { if (!r || !r.ok) throw new Error('seed: ' + what + ': ' + (r && (r.msg || r.error))); return r; };
  const refresh = async () => { for (const d of all) await d.refresh(); };
  const at = (daysAgo, hours) => { CLOCK.t = now - daysAgo * DAY - (hours || 0) * 36e5; };
  S.put('counters/main', { pos: 1114, bundles: 900, stock_transfer: 140, bstock_carton: 12 });
  const tickets = {};
  const add = (id, daysAgo, cut, name, code, o) => {   // cut = {size: pieces}; bundles of `per` pieces
    at(daysAgo); const po = mkPO(id, cut, Object.assign({ name, code, master: 'Cutting Master A' }, o));
    S.put('pos/' + id, Object.assign(po, { createdBy: 'seed' })); tickets[id] = [];
    if (o && o.legacy) return;
    Object.keys(cut).forEach(size => { let left = cut[size]; while (left > 0) { const units = Math.min((o && o.per) || 12, left); bn++; left -= units;
      const b = { bundleId: 'B' + bn, bundleNumber: bn, poId: id, size, units, stage: 'qc', qcStatus: null }; S.put('bundles/B' + bn, b); tickets[id].push(b); } });
  };
  // count some tickets of a PO as one lot. short = {index: pieces really counted}
  const count = async (id, list, who, o) => {
    o = o || {}; const sizes = {}, bundles = [], checks = [];
    list.forEach((b, i) => { const qty = o.short && o.short[i] !== undefined ? o.short[i] : b.units; sizes[b.size] = (sizes[b.size] || 0) + qty; const bid = String(b.bundleNumber);
      bundles.push(Object.assign({ id: bid, size: b.size, qty }, b.lost ? { noTicket: true, noTicketReason: b.lost } : {})); checks.push(qty < b.units ? sheet(bid, { count: 'counted ' + qty + ', the ticket says ' + b.units }, 'count') : sheet(bid)); });
    await q.refresh(); must(await q.receive(id, sizes, { pin: stamp(who, 'qcteam'), bundles, checks }), 'lot of ' + id);
  };
  const sort = async (id, size, buckets, who, fault) => { await q.refresh(); must(await q.dispose(id, size, buckets, { pin: stamp(who, 'qcteam'), fault }), 'sort of ' + id + ' ' + size); };
  const ask = async (id, who) => {
    await q.refresh(); const po = S.get('pos/' + id), recv = po.packingReceipts.reduce((n, e) => n + e.qty, 0), want = Object.values(po.cutQty).reduce((a, b) => a + b, 0);
    must(await q.app.run('phQcAsk(' + JSON.stringify(id) + ',' + JSON.stringify({ recv, want }) + ',' + JSON.stringify({ pin: stamp(who, 'qcteam') }) + ')'), 'ask of ' + id);
  };
  const close = async (id, o) => { await m.refresh(); must(await m.close(id, o), 'close of ' + id); };

  add(POS.notStarted, 1, { S: 24, M: 36, L: 24, XL: 12 }, 'EX Crew Tee Black', 'EX061');
  add(POS.longName, 1, { S: 12, M: 24, L: 12 }, 'EX Heavyweight Garment Dyed Oversized Drop Shoulder Embroidered Crew Neck Sweatshirt Washed Charcoal', 'EX-LONGCODE-0114-CHARCOAL');

  const H = POS.halfCounted; add(H, 2, { S: 24, M: 36, L: 24, XL: 12 }, 'EX Hoodie Grey', 'EX047'); at(0, 3); await count(H, tickets[H].slice(0, 4), 'haris', { short: { 3: 11 } });
  const B = POS.manyBundles; add(B, 2, { S: 96, M: 120, L: 108, XL: 72 }, 'EX Boxy Tee Sand', 'EX113'); at(1, 1); await count(B, tickets[B].slice(0, 9), 'rida');

  const R = POS.readyToSort; add(R, 5, { S: 40, M: 65, L: 35 }, 'EX Polo Navy', 'EX036', { per: 20 }); at(4); await count(R, tickets[R], 'usman');
  const W = POS.inRework; add(W, 10, { S: 24, M: 48, L: 24 }, 'EX Crew Tee White', 'EX033'); at(8); await count(W, tickets[W], 'haris');
  at(7); await sort(W, 'S', { passed: 20, rafu: 4 }, 'haris', { rafu: 'stitching' }); await sort(W, 'M', { passed: 43, washing: 3, bstock: 2 }, 'rida', { washing: 'fabric', bstock: 'print' });
  await sort(W, 'L', { passed: 21, alteration: 3 }, 'rida', { alteration: { type: 'other', text: 'sleeve sewn inside out' } });
  at(0, 2); await q.refresh(); must(await q._classic('rework', 'window.qcResolveRework(' + JSON.stringify(W) + ',null,' + JSON.stringify({ size: 'S', from: 'rafu', fixed: 1, failed: 0, pin: stamp('haris', 'qcteam') }) + ')'), 'rework fixed');
  await q.refresh(); must(await q._classic('rework', 'window.qcResolveRework(' + JSON.stringify(W) + ',null,' + JSON.stringify({ size: 'M', from: 'washing', fixed: 0, failed: 1, fault: 'fabric', pin: stamp('rida', 'qcteam') }) + ')'), 'rework failed');

  const SH = POS.askedShort; add(SH, 4, { S: 24, M: 36, L: 24, XL: 12 }, 'EX Denim Jacket Ink', 'EX105'); at(2); await count(SH, tickets[SH].slice(0, 7), 'haris', { short: { 2: 10 } }); await ask(SH, 'haris');
  const EX = POS.askedExact; add(EX, 4, { M: 24, L: 24 }, 'EX Cargo Pant Olive', 'EX106'); at(2); await count(EX, tickets[EX], 'rida'); await ask(EX, 'rida');
  const OV = POS.askedOver; add(OV, 4, { M: 24, L: 24 }, 'EX Rib Tank Rust', 'EX107'); at(2); await count(OV, tickets[OV], 'usman');
  await count(OV, [{ bundleNumber: 'X-1', size: 'L', units: 2, lost: 'ticket lost in washing' }], 'shahmeer'); await ask(OV, 'usman');   // only the QC manager's PIN counts a bundle whose ticket was lost

  const done = async (id, name, code, cut, pass, daysAgo) => {   // counted, sorted and closed exact; pass(size) = buckets and fault
    add(id, daysAgo, cut, name, code); at(daysAgo - 2); await count(id, tickets[id], 'haris');
    for (const z of Object.keys(cut)) { const x = pass ? pass(z, cut[z]) : { b: { passed: cut[z] } }; await sort(id, z, x.b, 'haris', x.f); }
    await close(id, {});
  };
  await done(POS.closed, 'EX Linen Shirt Sky', 'EX108', { S: 12, M: 12 }, null, 6);
  await done(POS.bstock, 'EX Track Pant Navy', 'EX109', { S: 24, M: 36, L: 24 }, (z, n) => ({ b: { passed: n - 6, bstock: 6 }, f: { bstock: z === 'S' ? 'shade' : 'fabric' } }), 9);
  await done(POS.readyForStn, 'EX Zip Hoodie Black', 'EX110', { M: 60, L: 58 }, null, 5);
  await done(POS.stnA, 'EX Rugby Polo Green', 'EX111', { M: 36, L: 24 }, null, 7);
  await done(POS.stnB, 'EX Mesh Short Black', 'EX112', { S: 24, M: 24, L: 12 }, null, 8);
  const open = async (id, sizes, daysAgo) => { at(daysAgo); await p.refresh(); must(await p.transfer(id, sizes, { pin: stamp('basit', 'packing') }), 'STN of ' + id); };
  await open(POS.stnA, { M: 36, L: 24 }, 1); await open(POS.stnB, { S: 24, M: 24, L: 12 }, 0.2); await open(POS.closed, { S: 12 }, 2);
  at(5); await p.refresh(); must(await p.box(POS.bstock, 'S', 6, '__new__', { pin: stamp('basit', 'packing') }), 'carton 1');
  const c1 = S.colKeys('bstock_cartons')[0].split('/')[1];
  await p.refresh(); must(await p.cartonOut(c1, { pin: stamp('basit', 'packing') }), 'carton out');
  at(3); await p.refresh(); must(await p.box(POS.bstock, 'M', 4, '__new__', { pin: stamp('basit', 'packing') }), 'carton 2');   // left unassigned: M 2, L 6, and what PO-1104 made

  add(POS.olderA, 30, { M: 60, L: 60 }, 'EX Hoodie Olive', 'EX098', { legacy: true }); add(POS.olderB, 34, { S: 40, M: 50 }, 'EX Polo White', 'EX097', { legacy: true });
  at(25); await p.refresh(); must(await p.legacyReceive(POS.olderA, { M: 40, L: 60 }, { pin: stamp('basit', 'packing') }), 'older receipt A');
  await p.refresh(); must(await p.legacyReceive(POS.olderB, { S: 10 }, { pin: stamp('basit', 'packing') }), 'older receipt B');
  await refresh();
  const docs = {}; for (const k of S.docs.keys()) docs[k] = S.get(k);
  CLOCK.t = wasT; CLOCK.frozen = wasF;
  return { docs, pos: POS };
}
module.exports = { buildSeed, POS, PEOPLE };
if (require.main === module) buildSeed().then(r => { const n = {}; Object.keys(r.docs).forEach(k => { const c = k.split('/').filter((x, i) => i % 2 === 0).join('/'); n[c] = (n[c] || 0) + 1; }); console.log(n); }, e => { console.error(e); process.exit(1); });
