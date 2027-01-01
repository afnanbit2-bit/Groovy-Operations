/* tests/e2e-qc/screens-matrix.js: which QC v1 saves does a rules file accept? Runs the app's real writers in Chrome, per login, once under the repo's firestore.rules and once under
   the rig's open rules (the control: a save that fails there failed for another reason). Called by screens-rig.js --matrix. A probe, not a suite: it prints, it judges nothing. */
'use strict';
async function matrix(rig) {
  const P = rig.pos, out = {};
  const stampOn = async (page, who) => page.evaluate(async a => { qcv1ForgetPins(); const r = await qcv1GetPin({ employeeId: a.id, askPin: async () => ({ employeeId: a.id, pin: a.pin }) }); if (!r.ok) throw new Error('pin: ' + r.error); return r.pin; }, { id: rig.people[who].employeeId, pin: rig.PIN[who] });
  const CASES = [
    ['count a bundle (phQcAddLot)', ['qcteam:rida', 'haris:haris', 'shahmeer:', 'afnan:'], async (page, pin) => page.evaluate(async a => {
      const b = (await phqcLoadBundles(a.po)).rows.slice().sort((x, y) => x.bundleNumber - y.bundleNumber)[0], id = String(b.bundleNumber), checks = {};
      QCF_CHECK_IDS.forEach(k => { checks[k] = { ok: true }; }); checks.measured_pieces.measures = [{ spec: 20, actual: 20.5 }];
      return phQcAddLot(a.po, { sizes: { [b.size]: b.units }, bundles: [{ id, size: b.size, qty: b.units }] }, { expectedRev: 0, pin: a.pin, checks: [{ bundle: id, checks }] });
    }, { po: P.notStarted, pin })],
    ['ask the manager to close (phQcAsk)', ['qcteam:rida', 'haris:haris'], async (page, pin) => page.evaluate(a => phQcAsk(a.po, { recv: 47, want: 96 }, { pin: a.pin }), { po: P.halfCounted, pin })],
    ['sort with a fault (qcRecord)', ['qcteam:rida', 'haris:haris', 'shahmeer:'], async (page, pin) => page.evaluate(async a => {
      await loadData(); await showPage('qc-disposition'); qcOpen(a.po); qcPickSize('S'); document.getElementById('qc-in-passed').value = '38'; document.getElementById('qc-in-rafu').value = '2'; await qcRecord(a.po, { pin: a.pin, fault: 'stitching' });
    }, { po: P.readyToSort, pin }), async () => Object.values(await rig.db.list('po_qc_entries')).some(e => e.poId === P.readyToSort && e.type === 'disp')],
    ['rework outcome (qcResolveRework)', ['qcteam:rida', 'haris:haris', 'shahmeer:'], async (page, pin) => page.evaluate(async a => { await loadData(); await qcResolveRework(a.po, null, { size: 'S', from: 'rafu', fixed: 1, failed: 0, pin: a.pin }); }, { po: P.inRework, pin }),
      async () => Object.values(await rig.db.list('po_qc_entries')).filter(e => e.poId === P.inRework && e.type === 'rework').length === 3],
    ['undo a rework outcome (qcUndoRework)', ['qcteam:haris', 'shahmeer:'], async (page, pin) => { const all = await rig.db.list('po_qc_entries'); const id = Object.keys(all).filter(k => all[k].poId === P.inRework && all[k].type === 'rework')[0]; return page.evaluate(a => qcUndoRework(a.id, 'counted the wrong piece', { pin: a.pin }), { id, pin }); }],
    ['close short + bells (phQcClose)', ['shahmeer:', 'mustafa:', 'afnan:'], async page => { const rev = (await rig.db.get('po_qc_recon/' + P.askedShort)).rev; return page.evaluate(a => phQcClose(a.po, { expectedRev: a.rev, reason: 'the last bundle never came', cause: 'lost_in_line' }), { po: P.askedShort, rev }); }],
    ['close exact + bells (phQcClose)', ['shahmeer:', 'mustafa:', 'afnan:'], async page => { const rev = (await rig.db.get('po_qc_recon/' + P.askedExact)).rev; return page.evaluate(a => phQcClose(a.po, { expectedRev: a.rev }), { po: P.askedExact, rev }); }],
    ['missing bundle decision', ['shahmeer:', 'mustafa:', 'afnan:'], async page => page.evaluate(async a => { await loadData(); return qcRecordBundleDecision(allPOs.find(p => p.fbKey === a.po), ['8'], 'hold', 'waiting for the line', null, {}); }, { po: P.askedShort })],
    ['void a lot (phQcVoidLot)', ['qcteam:rida', 'shahmeer:', 'afnan:'], async (page, pin) => { const all = await rig.db.list('po_qc_lots'), id = Object.keys(all).filter(k => all[k].poId === P.halfCounted)[0], rev = (await rig.db.get('po_qc_recon/' + P.halfCounted)).rev; return page.evaluate(a => phQcVoidLot(a.id, 'counted only part of it', { expectedRev: a.rev, pin: a.pin }), { id, rev, pin }); }],
    ['book an STN (bookTransfer)', ['packing:basit', 'faizan:faizan'], async (page, pin) => page.evaluate(async a => { await loadData(); const i = document.createElement('input'); i.id = 'bc-in-M'; i.value = '60'; document.querySelectorAll('#bc-in-M').forEach(e => e.remove()); document.body.appendChild(i); await bookTransfer(a.po, { pin: a.pin }); i.remove(); }, { po: P.readyForStn, pin }),
      async () => Object.values(await rig.db.list('stock_transfers')).some(x => x.poId === P.readyForStn)],
    ['box B-stock, new carton (bstockAssign)', ['packing:basit', 'faizan:faizan'], async (page, pin) => page.evaluate(async a => { await loadData(); const mk = (id, v) => { const e = document.createElement('input'); e.id = id; e.value = v; document.body.appendChild(e); }; mk('bs-qty-' + a.po + '-L', '6'); mk('bs-carton-' + a.po + '-L', '__new__'); await bstockAssign(a.po, 'L', { pin: a.pin }); }, { po: P.bstock, pin }),
      async () => Object.keys(await rig.db.list('bstock_items')).length === 3],
    ['older PO receipt (packRecord)', ['qcteam:rida', 'haris:haris', 'packing:basit'], async (page, pin) => page.evaluate(async a => { await loadData(); document.querySelectorAll('#pack-in-S').forEach(e => e.remove()); const i = document.createElement('input'); i.id = 'pack-in-S'; i.value = '5'; document.body.appendChild(i); await packRecord(a.po, { pin: a.pin }); }, { po: P.olderB, pin }),
      async () => (await rig.db.get('pos/' + P.olderB)).packingReceipts.length === 2]
  ];
  for (const mode of ['repo', 'open']) {
    await rig.setRules(mode); const pages = {};
    for (const [name, who, run, done] of CASES) for (const w of who) {
      const [login, person] = w.split(':'); await rig.reseed(); let res;
      if (person === 'faizan') await rig.setPin('faizan', '6042');
      try {
        if (pages[login]) await pages[login].rig.reload(); else pages[login] = await rig.pageAs(login);
        const p = pages[login]; await p.evaluate(() => { window.__toasts = []; const t = showToast; if (!window.__tw) { window.__tw = 1; showToast = function (m) { window.__toasts.push(String(m)); return t.apply(this, arguments); }; } });
        const r = await run(p, person ? await stampOn(p, person) : undefined);
        const ok = done ? await done() : !!(r && r.ok); res = ok ? 'saved' : 'NOT saved: ' + String(r && r.error || (await p.evaluate(() => window.__toasts.slice(-1)[0])) || 'no message').slice(0, 130);
      } catch (e) { res = 'NOT saved: ' + String(e.message).split('\n')[0].slice(0, 160); }
      (out[name + ' as ' + login] = out[name + ' as ' + login] || {})[mode] = res;
    }
    for (const p of Object.values(pages)) await p.rig.ctx.close();
  }
  Object.keys(out).forEach(k => console.log(k + '\n    repo rules: ' + out[k].repo + '\n    open rules: ' + out[k].open));
  return out;
}
module.exports = { matrix };
