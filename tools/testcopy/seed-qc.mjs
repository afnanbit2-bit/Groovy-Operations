// tools/testcopy/seed-qc.mjs: invented QC data. Three new-style (flow:2) POs live at QC (to receive / receiving / closed) with their
// QC reconciliations and receiving lots (po_qc_recon, po_qc_lots, po_qc_entries); and the classic Disposition / B-stock data on PO-124
// (packingReceipts, qcDispositions on the PO, bstock_items, bstock_cartons). Shapes follow js/ph-write.js, js/production.js, js/qc-write.js.
export function buildQc(h) {
  const { ms, iso, dayStr } = h;
  const out = { pos: {}, po_qc_recon: {}, po_qc_lots: {}, po_qc_entries: {}, bstock_items: {}, bstock_cartons: {}, counters: null, posPatch: {} };
  const stages = (cutDone) => Object.fromEntries(['cutting', 'bundling', 'printing', 'washing', 'stitching', 'qc'].map(s => [s, s === 'cutting' ? { done: true, doneAt: cutDone, doneBy: 'tc', dueDate: '', notes: '' } : { done: false, doneAt: null, doneBy: null, dueDate: '', notes: '' }]));
  const flow2 = (n, code, name, cut, x) => {
    const total = Object.values(cut).reduce((a, b) => a + b, 0);
    return Object.assign({ id: 'PO-' + n, flow: 2, code, name, qty: total, sizes: cut, cutQty: cut, ratio: '', fabric: 'French Terry 320', fabrics: [], jobCopies: { printing: true, embroidery: false, washing: false }, embellishment: { required: false }, notes: '',
      createdBy: 'mustafa', createdAt: ms(-20), ts: ms(-20), releasedAt: ms(-14), poStatus: 'in_production', currentStage: 'qc', stages: stages(iso(-9)), cutAt: iso(-9), cutBy: 'Uzaib (test)' }, x);
  };
  const sum = o => Object.values(o).reduce((a, b) => a + b, 0);
  const lock = (cut) => ({ sizes: cut, total: sum(cut), cutAt: iso(-9), cutBy: 'Uzaib (test)', lockedAt: ms(-7), lockedBy: 'haris', source: 'first_lot' });
  const recon = (poId, cut, o) => Object.assign({ poId, status: 'locked', rev: 1, cutLock: lock(cut), lotCount: 0, voidCount: 0, lastLotAt: 0, overrides: [], legacyIds: [], closedAt: 0, closedBy: '', closedByName: '', closeVerdict: null, tolPct: 2, tolBasis: 'total',
    createdAt: ms(-7), createdBy: 'haris', updatedAt: ms(-2), updatedBy: 'haris', updatedByName: 'Haris' }, o);
  const lot = (poId, seq, sizes, daysAgo, by, status = 'live') => {
    const at = ms(-daysAgo), id = poId + '-' + String(at).padStart(13, '0') + '-t' + String(seq).padStart(3, '0');
    out.po_qc_lots[id] = { poId, seq, sizes, total: sum(sizes), day: dayStr(-daysAgo), note: '', at, by, byName: by === 'haris' ? 'Haris' : 'Faizan', status, src: 'qc' };
    // QC M3 audit entry of the lot (js/qc-write.js qcwBuild): id PO-nnn-R-<ms>-<rand4> mirrors the lot id; read by the QC page's entry log (js/qc-live.js, poId + at)
    const eid = poId + '-R-' + String(at).padStart(13, '0') + '-t' + String(seq).padStart(3, '0');
    out.po_qc_entries[eid] = { poId, type: 'receive', status: 'live', flow: 2, by, byName: by === 'haris' ? 'Haris' : 'Faizan', byUid: 'tc-uid-' + by, at, day: dayStr(-daysAgo), month: dayStr(-daysAgo).slice(0, 7), dev: 'pc qc-dept',
      total: sum(sizes), code: out.pos[poId].code, article: out.pos[poId].name, firstRecvAt: out.pos[poId].qcStartedAt || at, lotId: id, sizes };
    out.pos[poId].qcEntryCount = (out.pos[poId].qcEntryCount || 0) + 1;
    return id;
  };
  // PO-130: cut done, QC receiving not started ("To receive")
  const c130 = { S: 40, M: 80, L: 50, XL: 30 };
  out.pos['PO-130'] = flow2(130, 'GH901', 'Night Orbit Hoodie', c130, {});
  // PO-131: receiving under way (two live lots, one short of the cut)
  const c131 = { S: 60, M: 120, L: 80, XL: 40 };
  out.pos['PO-131'] = flow2(131, 'GT910', 'Kinder Tee', c131, { qcStartedAt: ms(-6), qcStartedBy: 'haris' });
  lot('PO-131', 1, { S: 60, M: 100 }, 5, 'haris'); lot('PO-131', 2, { M: 20, L: 70 }, 3, 'haris');
  out.po_qc_recon['PO-131'] = recon('PO-131', c131, { lotCount: 2, lastLotAt: ms(-3) });
  // PO-132: received in full and closed
  const c132 = { S: 20, M: 50, L: 30, XL: 20 };
  out.pos['PO-132'] = flow2(132, 'GJ920', 'Harbour Jogger', c132, { qcStartedAt: ms(-8), qcStartedBy: 'haris', qcReconClosedAt: ms(-2), qcReconClosedBy: 'faizan', currentStage: 'completed', poStatus: 'complete' });
  lot('PO-132', 1, { S: 20, M: 50 }, 6, 'haris'); lot('PO-132', 2, { L: 30, XL: 20 }, 4, 'haris');
  out.po_qc_recon['PO-132'] = recon('PO-132', c132, { status: 'closed', lotCount: 2, lastLotAt: ms(-4), closedAt: ms(-2), closedBy: 'faizan', closedByName: 'Faizan',
    closeVerdict: { verdict: 'exact', received: 120, expected: 120, tolerance: 2, basis: 'total' } });
  // classic QC Disposition / B-stock on PO-124 (a classic PO at the QC stage): 100 received, most dispositioned
  const rec = [{ size: 'S', qty: 20 }, { size: 'M', qty: 40 }, { size: 'L', qty: 25 }, { size: 'XL', qty: 15 }].map((r, i) => Object.assign({ id: 'PR-124-' + i, ts: iso(-4), by: 'Raees' }, r));
  let n = 0;
  const disp = (size, kind, qty, daysAgo) => ({ id: 'QCD-' + (ms(-daysAgo) + n) + '-t' + (++n) + '-' + kind, dispId: 'QCD-' + (ms(-daysAgo) + n) + '-t' + n, size, kind, qty, ts: iso(-daysAgo), by: 'Haris' });
  const disps = [disp('S', 'passed', 18, 3), disp('S', 'bstock', 2, 3), disp('M', 'passed', 34, 3), disp('M', 'rafu', 4, 3), disp('M', 'bstock', 2, 3), disp('L', 'passed', 20, 2), disp('L', 'washing', 3, 2), disp('L', 'bstock', 2, 2), disp('XL', 'passed', 10, 2), disp('XL', 'alteration', 2, 2)];
  out.posPatch['PO-124'] = { packingReceipts: rec, qcDispositions: disps, bsBoxed: { S: 2, M: 2 } };
  const carton = (no, status) => ({ id: 'CTN-' + String(no).padStart(3, '0'), no, status, createdBy: 'Faizan', createdAt: iso(-2), ts: ms(-2), itemCount: 2 });
  out.bstock_cartons['CTN-001'] = carton(1, 'open');
  const item = (id, size, qty, cartonId) => ({ id, poId: 'PO-124', poName: 'Night Orbit Hoodie', productCode: 'GH901', article: 'GH901', size, qty, cartonId, cartonNo: cartonId, assignedBy: 'Faizan', assignedAt: iso(-1), transferred: false, ts: ms(-1) });
  out.bstock_items['BSI-1'] = item('BSI-1', 'S', 2, 'CTN-001'); out.bstock_items['BSI-2'] = item('BSI-2', 'M', 2, 'CTN-001');
  out.counters = { posTo: 132 };
  return out;
}
