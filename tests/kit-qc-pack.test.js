/* QC Disposition, Packing (Ready to Barcode, STN booking), B-stock and the Data check of the new kit (ui-kit/src/logic/qc-pack.js): plain node.
   Runs the REAL window.qcRecord, qcResolveRework, bookTransfer and bstockAssign (js/production.js, with js/ph-qc-write.js receiving) on the simulated
   devices of tests/qc-m0-kit.js over one in-memory Firestore, then compares what they STORED and the refusal text they showed with what the plain logic
   builds from the same data: the pools per size, the disposition / rework / transfer / box rows and documents, the refusals (a booking above the
   remainder is refused with the same words), the STN numbers; and compares the data check with the real qcdcCompare over the real activity log rows.
   Not proved here: how it looks, the writers' concurrency (tests/qc-m0.test.js), real Firestore. */
'use strict';
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const { pathToFileURL } = require('url');
const harness = require('./harness');
const { makeStore } = require('./qc-m0-fs');
const { makeDevice, seed, CLOCK } = require('./qc-m0-kit');
const { suite } = harness;
const ROOT = path.join(__dirname, '..');
const J = JSON.stringify;
const eq = (a, b) => J(a) === J(b);
const clone = o => JSON.parse(J(o));

module.exports = async function () {
  const P = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/qc-pack.js')).href);
  const s = suite('kit-qc-pack');
  CLOCK.t = Date.UTC(2026, 11, 17, 4, 0, 0); CLOCK.frozen = false;
  const S = makeStore(); seed(S);
  const f = makeDevice(S, 'faizan', 'faizan'), h = makeDevice(S, 'haris', 'haris'), a = makeDevice(S, 'afnan', 'afnan');
  const PO = 'PO-404';
  const doc = () => clone(S.docs.get('pos/' + PO));
  const toast = d => d.toast();
  const pools = d => {   // every pool function of today's page, on the page's copy of the PO
    const old = d.app.run('(function(){const p=allPOs.find(x=>x.fbKey==="' + PO + '");return{rec:poReceivedBySize(p),done:qcDoneBySize(p),pend:qcPendingBySize(p),ready:qcBarcodeReadyBySize(p),bs:qcBstockBySize(p),rw:qcInReworkBySize(p),tr:poTransferredBySize(p),bc:poToBarcodeBySize(p),groups:["S","M"].map(z=>_qcReworkGroups(p,z))};})()');
    return JSON.parse(J(old));
  };
  const samePools = (d, po) => {
    const o = pools(d);
    return eq(o.rec, P.receivedBySize(po)) && eq(o.done, P.doneBySize(po)) && eq(o.pend, P.pendingBySize(po)) && eq(o.ready, P.barcodeReadyBySize(po)) && eq(o.bs, P.bstockMadeBySize(po)) &&
      eq(o.rw, P.inReworkBySize(po)) && eq(o.tr, P.transferredBySize(po)) && eq(o.bc, P.toBarcodeBySize(po)) && eq(o.groups, ['S', 'M'].map(z => P.reworkGroups(po, z)));
  };

  s.section('1 receive 60 pieces on PO-404 (the real receiving writer), then the pools equal today\'s');
  await f.refresh(); await h.refresh(); await a.refresh();
  s.ok('Faizan receives S 40 and M 20', (await f.receive(PO, { S: 40, M: 20 })).ok);
  await f.refresh(); await h.refresh(); await a.refresh();
  s.ok('pending / done / ready / B-stock / rework / transferred / to-barcode / rework groups: all equal on a received PO', samePools(h, doc()));
  s.ok('pending is S 40, M 20', eq(P.pendingBySize(doc()), { S: 40, M: 20 }));

  s.section('2 Disposition: the entries, the remainder, the refusal and the stored rows equal window.qcRecord');
  { const boxes = { passed: '20', rafu: '5', washing: '3', alteration: '', bstock: '4', ignored: '9' };
    const e = P.dispositionEntries(boxes);
    s.ok('entries: five boxes, blanks and zero skipped, sum 32', eq(e.entries, [{ kind: 'passed', qty: 20 }, { kind: 'rafu', qty: 5 }, { kind: 'washing', qty: 3 }, { kind: 'bstock', qty: 4 }]) && e.sum === 32);
    s.ok('remainder: 40 pending, 32 typed leaves 8 (open); 40 leaves 0 (done); 41 is over and the button is off; 0 off', P.dispositionRemain(40, boxes).rem === 8 && P.dispositionRemain(40, { passed: 40 }).tone === 'done' && !P.dispositionRemain(40, { passed: 41 }).canRecord && P.dispositionRemain(40, { passed: 41 }).tone === 'over' && !P.dispositionRemain(40, {}).canRecord);
    s.ok('input messages: no size = "Pick a size.", nothing typed = "Enter at least one quantity."', P.dispositionInput('', boxes) === 'Pick a size.' && P.dispositionInput('S', {}) === 'Enter at least one quantity.' && P.dispositionInput('S', boxes) === null);
    const pre = doc();
    const r = await h.dispose(PO, 'S', { passed: 20, rafu: 5, washing: 3, bstock: 4 });
    const post = doc();
    const rows = post.qcDispositions.slice(pre.qcDispositions ? pre.qcDispositions.length : 0);
    s.ok('the real writer saved (4 rows)', r.ok && rows.length === 4, r.msg);
    const mine = P.dispositionRows(e.entries, 'S', { dispId: rows[0].dispId, ts: rows[0].ts, by: rows[0].by, stamp: P.rowStamp(post, 'haris', rows[0].at) });
    s.ok('the rows built here are the rows stored, key for key (id, dispId, size, kind, qty, ts, by, u, at)', eq(mine, rows), J(rows[0]));
    s.ok('a flow:2 PO row carries u and at, a legacy PO row does not', rows[0].u === 'haris' && typeof rows[0].at === 'number' && eq(P.rowStamp({ flow: 1 }, 'x', 1), {}) && eq(P.rowStamp({}, 'x', 1), {}));
    await h.refresh();
    const over = await h.dispose(PO, 'S', { passed: 10 });
    s.ok('over the pending (8 left, 10 typed): refused with the same words, "Last entry" included', !over.ok && toast(h).indexOf(P.dispositionProblem(doc(), 'S', 10)) > -1 && /Only 8 pcs of size S are waiting for QC now \(you entered 10\)\. Last entry: Haris at \d\d:\d\d PKT\. Your numbers are kept/.test(P.dispositionProblem(doc(), 'S', 10)), toast(h).slice(0, 140));
    s.ok('8 typed is allowed by both', P.dispositionProblem(doc(), 'S', 8) === null);
    s.ok('pools equal today\'s after the disposition', samePools(h, doc()));
  }

  s.section('3 Rework: groups, quantities, refusal and the stored rows equal window.qcResolveRework');
  { await h.refresh();
    const pre = doc(), n0 = pre.qcDispositions.length;
    s.ok('quantity forms: fixed / failed given, or one quantity to a destination, junk to 0', eq(P.reworkQty({ fixed: '2', failed: 1 }), { fixed: 2, failed: 1, qty: 3 }) && eq(P.reworkQty(null, 'barcode', '4'), { fixed: 4, failed: 0, qty: 4 }) && eq(P.reworkQty(null, 'bstock', '4'), { fixed: 0, failed: 4, qty: 4 }) && eq(P.reworkQty({ fixed: -3, failed: 'x' }), { fixed: 0, failed: 0, qty: 0 }));
    const r = await h.reworkFrom(PO, 'S', 'rafu', { fixed: 2, failed: 1 }, { opId: 'RWR-1700000000000-aaaa' });
    const post = doc(), rows = post.qcDispositions.slice(n0);
    s.ok('the real writer saved a resolution (rafu: 2 fixed, 1 failed)', r.ok && rows.length === 2, r.msg);
    const mine = P.reworkRows(P.reworkGroups(pre, 'S'), 'rafu', 2, 1, 'RWR-1700000000000-aaaa', 'S', rows[0].ts, rows[0].by, P.rowStamp(post, 'haris', rows[0].at));
    s.ok('the rows built here are the rows stored (src = the rafu group, from, ids -2)', eq(mine, rows), J(rows));
    await h.refresh();
    const bad = await h.reworkFrom(PO, 'S', 'rafu', { fixed: 9 }, { opId: 'RWR-1700000000001-bbbb' });
    s.ok('more than is in rework: refused with the same words', !bad.ok && toast(h).indexOf(P.reworkProblem(doc(), 'S', 'rafu', 9)) > -1 && /Only 2 pcs of size S \(rafu\) are in rework now \(you entered 9\)/.test(P.reworkProblem(doc(), 'S', 'rafu', 9)), toast(h).slice(0, 120));
    s.ok('pools equal today\'s after the rework', samePools(h, doc()));
  }

  s.section('4 Ready to Barcode and the STN booking: the remainder, the refusal, the documents equal window.bookTransfer');
  { await f.refresh();
    const pre = doc();
    s.ok('to barcode now: passed 20 + fixed 2 on S', eq(P.toBarcodeBySize(pre), { S: 22 }), J(P.toBarcodeBySize(pre)));
    const e = P.transferEntries({ XS: '', S: '10', M: '0', L: 'x', XL: '', '2XL': '' });
    s.ok('entries: S 10 only; nothing typed is "Enter at least one quantity."', eq(e, [{ size: 'S', qty: 10 }]) && P.transferInput([]) === 'Enter at least one quantity.' && P.transferInput(e) === null);
    const r = await f.transfer(PO, { S: 10 });
    const post = doc(), tr = post.stockTransfers;
    const keys = S.colKeys('stock_transfers'), tdoc = clone(S.docs.get(keys[keys.length - 1]));
    s.ok('the real writer booked STN-021 (the counter was at 20)', r.ok && tdoc.id === 'STN-021', r.msg);
    const mine = P.transferDocs(post, e, { id: tdoc.id, ts: tdoc.ts, by: tdoc.by, stamp: P.rowStamp(post, 'faizan', tr[0].at) });
    s.ok('the stock_transfers document equals the one stored', eq(mine.doc, tdoc), J(tdoc));
    s.ok('the rows appended to the PO equal the stored rows', eq(mine.rows, tr), J(tr));
    s.ok('STN ids: number <-> id both ways, as _stnIdFor / _stnNumberOf', P.stnIdFor(21) === f.app.run('_stnIdFor(21)') && [['STN-021', 21], ['stn-7', 7], ['STN-', null], ['x', null], [null, null]].every(([i, n]) => P.stnNumberOf(i) === n && f.app.run('_stnNumberOf(' + J(i) + ')') === n));
    await f.refresh();
    const live = doc();
    const over = await f.transfer(PO, { S: 13 });
    s.ok('booking above the remainder (12 left, 13 typed) is refused with the same words and no number is spent', !over.ok && toast(f).indexOf(P.transferProblem(live, P.transferEntries({ S: 13 }))) > -1 && /^Only 12 pcs of size S are ready to transfer now \(you entered 13\)\. Last entry: Faizan at \d\d:\d\d PKT\. Nothing was booked and no transfer number was used\.$/.test(P.transferProblem(live, P.transferEntries({ S: 13 }))) && S.colKeys('stock_transfers').length === keys.length, toast(f).slice(0, 150));
    s.ok('a size with nothing ready (M) is refused with 0 pcs; 12 on S is allowed', /Only 0 pcs of size M are ready/.test(P.transferProblem(live, [{ size: 'M', qty: 1 }])) && P.transferProblem(live, [{ size: 'S', qty: 12 }]) === null);
    s.ok('the Ready to Barcode list equals _bcOpenPOs and its search', (() => { const all = JSON.parse(J(f.app.run('allPOs'))); const old = f.app.run('_bcOpenPOs().map(p=>p.id)'); const mineL = P.barcodeList(all, ''); return eq(old, mineL.list.map(p => p.id)) && mineL.count === old.length && mineL.pieces === 12 && P.barcodeList(all, 'sand').list.length === 1 && P.barcodeList(all, 'nomatch').list.length === 0 })());
    s.ok('pools equal today\'s after the booking', samePools(f, doc()));
  }

  s.section('5 B-stock boxing: the unboxed remainder, the refusal, the item and the PO count equal window.bstockAssign');
  { await f.refresh();
    const pre = doc();
    s.ok('B-stock made on S: bstock 4 + failed rework 1 = 5, none boxed', eq(P.bstockMadeBySize(pre), { S: 5 }) && P.unboxed(pre, [], 'S') === 5);
    s.ok('input messages', P.boxInput(0, 'x') === 'Enter a quantity.' && P.boxInput(2, '') === 'Choose or create a carton.' && P.boxInput(2, '__new__') === null);
    const r = await f.box(PO, 'S', 2, '__new__');
    const post = doc();
    const ik = S.colKeys('bstock_items'), item = clone(S.docs.get(ik[ik.length - 1]));
    s.ok('the real writer boxed 2 into a new carton', r.ok && item.cartonId === 'CTN-006', r.msg);
    const mine = P.boxItem(post, 'S', 2, { itemId: item.id, cartonId: item.cartonId, by: item.assignedBy, now: item.ts, stampIso: item.assignedAt, stamp: P.rowStamp(post, 'faizan', item.at) });
    s.ok('the bstock_items document equals the stored one', eq(mine, item), J(item));
    s.ok('the PO\'s boxed count equals boxedNext (S 2)', eq(post.bsBoxed, P.boxedNext(pre, [], 'S', 2)) && P.ctnIdFor(6) === 'CTN-006');
    await f.refresh();
    const over = await f.box(PO, 'S', 4, '__new__');
    s.ok('boxing above the remainder (3 left, 4 typed) is refused with the same words', !over.ok && toast(f).indexOf(P.boxProblem(doc(), [item], 'S', 4)) > -1 && /^Only 3 pcs of size S are waiting to be boxed now \(you entered 4\)/.test(P.boxProblem(doc(), [item], 'S', 4)), toast(f).slice(0, 120));
    s.ok('the boxed map takes the larger of the items and the PO count, and ignores voided items', eq(P.boxedMap({ bsBoxed: { S: 5 } }, [{ size: 'S', qty: 2 }, { size: 'S', qty: 9, voided: true }]), { S: 5 }));
    s.ok('pools equal today\'s after boxing', samePools(f, doc()));
  }

  s.section('6 access: the same people record (qcCan "disposition-record")');
  { const Q = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/qc.js')).href);
    s.ok('afnan, ammar, mustafa, faizan, haris may record; the QA account and others may not', ['afnan', 'ammar', 'mustafa', 'faizan', 'haris'].every(u => Q.qcCan('disposition-record', u)) && !['claude', 'arfat', 'sami', ''].some(u => Q.qcCan('disposition-record', u))); }

  s.section('7 Data check: the same result as qcdcCompare over the real activity log rows of this run');
  { const ctx = harness.loadApp({ files: [] }).ctx; vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/qc-datacheck.js'), 'utf8'), ctx, { filename: 'js/qc-datacheck.js' });
    const acts = [].concat(...[f, h, a].map(d => JSON.parse(J(d.app.run('__act')))));
    const rows = acts.map(x => ({ action: x.a, detail: x.d, ts: CLOCK.t, user: x.by }));
    const posNow = JSON.parse(J(S.colKeys('pos').map(k => S.docs.get(k))));
    const items = S.colKeys('bstock_items').map(k => clone(S.docs.get(k)));
    const cmp = (r, p, i) => eq(JSON.parse(J(ctx.qcdcCompare(r, p, i))), P.compareActivity(r, p, i));
    s.ok('the run left real activity rows (disposition, rework, transfer, box)', rows.length >= 4 && ['QC disposition', 'QC rework resolved', 'Stock transfer', 'B-stock boxed'].every(k => rows.some(r => r.action === k)), rows.map(r => r.action).join());
    s.ok('everything is found: same result, nothing suspected', cmp(rows, posNow, items) && P.compareActivity(rows, posNow, items).totals.suspected === 0 && P.compareActivity(rows, posNow, items).totals.matched >= 6);
    const lost = clone(posNow); lost.forEach(p => { if (p.id === PO) p.qcDispositions = p.qcDispositions.filter(e => e.kind !== 'passed') });
    s.ok('a lost "passed" row is suspected by both, with the same words', cmp(rows, lost, items) && P.compareActivity(rows, lost, items).totals.suspected >= 1);
    const odd = rows.concat([{ action: 'Stock transfer', detail: 'garbled', ts: CLOCK.t, user: 'x' }, { action: 'QC disposition', detail: 'PO-999 S — passed×3 by Haris', ts: CLOCK.t, user: 'x' }, { action: 'B-stock carton transferred', detail: 'whatever', ts: 1, user: 'x' }, { action: 'Other', detail: 'x', ts: 1, user: 'x' }, { action: 'Packing receipt', detail: 'PO-404 — S×5 received by Faizan', ts: 'junk', user: 'x' }]);
    s.ok('unreadable text, an unknown PO, a carton row, an unrelated row and a junk time: same result', cmp(odd, posNow, items));
    s.ok('who may open the check: afnan, ammar, mustafa and the QA account (reads only)', ['afnan', 'ammar', 'mustafa', 'claude'].every(u => P.checkCan(u) && ctx.qcdcCan(u)) && ['faizan', 'haris', 'arfat', ''].every(u => !P.checkCan(u) && !ctx.qcdcCan(u))); }

  s.section('8 purity');
  { const src = fs.readFileSync(path.join(ROOT, 'ui-kit/src/logic/qc-pack.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    s.ok('no import, window, document, fetch, firebase or Date.now in qc-pack.js', !/\bimport\b|(?<![.\w])window\b|\bdocument\b|\bfetch\b|firebase|Date\.now/.test(src)); }
  return s;
};
