/* QC Department Live POs list + PO detail of the new kit (ui-kit/src/logic/qc.js): plain node.
   Drives the REAL js/qc-dept.js, js/qc-shared.js, js/ph-core.js, js/ph-write.js and js/ph-qc-write.js (boot of tests/qc-dept-receiving.test.js) and compares
   what the plain logic says with what today's functions say on the same data: the 2 % tolerance, the rows / chips / groups of the list over the
   fixture of tests/qc-dept-fixture.js, the search, the bundle table, the over-receiving warnings, the close maths and plan, who may void / reopen,
   the close verdict check, and the CALL each button makes (the arguments today's qcdReceiveSave / qcdCloseSave / qcdVoidSave / qcdVoidEntrySave /
   qcdReopenSave hand to phQcAddLot / phQcClose / phQcVoidLot / qcwVoidEntry / phQcReopen, recorded by stand-in writers).
   Not proved here: how it looks, the writers themselves (tests/qc-m0.test.js, qc-m3.test.js), real Firestore. */
'use strict';
const path = require('path');
const { pathToFileURL } = require('url');
const harness = require('./harness');
const rx = require('./qc-dept-receiving.test.js');
const fixtureMod = require('./qc-dept-fixture');
const { suite } = harness;
const ROOT = path.join(__dirname, '..');
const J = JSON.stringify;
const eq = (a, b) => J(a) === J(b);

module.exports = async function () {
  const L = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/qc.js')).href);
  const s = suite('kit-qc');
  const m = rx.boot({ user: 'afnan' });
  const R = c => m.R(c);

  s.section('1 tolerance and state: the same as phQcTolerance / phQcVerdict (total basis)');
  { let bad = [];
    [0, 1, 29, 39, 40, 41, 69, 70, 99, 100, 101, 120, 249, 250, 1000, -3, 12.5].forEach(n => {
      const a = R('phQcTolerance(' + n + ')'), b = L.tolerance(n);
      if (!eq({ pieces: a.pieces, exact: a.exact }, { pieces: b.pieces, exact: b.exact })) bad.push(n);
    });
    s.ok('tolerance equals phQcTolerance for 17 totals incl. under 40, the half-up edge and junk', bad.length === 0, bad.join());
    bad = [];
    [[100, 99], [100, 101], [100, 103], [100, 97], [30, 31], [30, 30], [30, 29], [0, 5], [250, 245], [250, 256]].forEach(([cut, recv]) => {
      const a = R('phQcVerdict({M:' + cut + '},{M:' + recv + '},{tolBasis:"total"})').total, b = L.totalVerdict(cut, recv);
      if (!eq({ cut: a.cut, recv: a.recv, diff: a.diff, allow: a.allow, state: a.state }, b)) bad.push(cut + '/' + recv);
    });
    s.ok('total verdict equals phQcVerdict(...).total on the total basis', bad.length === 0, bad.join());
    s.ok('closeKind: inside the tolerance closes as ready, beyond it short; under 40 exact', L.closeKind(100, 102) === 'ready' && L.closeKind(100, 103) === 'short' && L.closeKind(30, 31) === 'short' && L.closeKind(30, 30) === 'ready');
  }

  s.section('2 Live POs list: rows, chips, groups, count equal qcdBuild over the fixture');
  const fx = fixtureMod.fixture();
  const NOW = fixtureMod.NOW;
  const model = R('phqcModel(' + J(fx.pos) + ',' + J(fx.recon) + ',' + J(fx.lots) + ',{now:' + NOW + '})');
  const oldB = R('qcdBuild({rows:' + J(fx.pos) + '},' + J(fx.recon) + ',' + J(fx.lots) + ',' + NOW + ')');
  const mine = L.buildLive(Array.from(model.tiles), t => { try { return R('phqcImage').call(null, t.po).src || '' } catch (e) { return '' } });
  s.ok('same number of rows and the same live count', mine.rows.length === oldB.rows.length && mine.count === oldB.count, mine.rows.length + ' rows, ' + mine.count + ' live');
  s.ok('same rows, in the same order, field by field (chip text, tone, glyph, group, cut, received, pct, bundles)', eq(mine.rows.map(r => ({ ...r, img: '' })), Array.from(oldB.rows).map(r => ({ ...r, img: '' }))));
  s.ok('same group lists', L.QC_GROUPS.every(g => eq(mine.groups[g.id].map(r => r.id), Array.from(oldB.groups[g.id]).map(r => r.id))));
  s.ok('the fixture covers every group but "closed"-less ones: ready, receiving, toReceive, short or closed are non-empty', ['ready', 'receiving', 'toReceive', 'closed'].every(g => mine.groups[g].length > 0));
  s.ok('a legacy PO and a PO before QC are never listed', !mine.rows.some(r => r.id === 'PO-380' || r.id === 'PO-381' || r.id === 'PO-382'));
  { const t = model.tiles[0];
    s.ok('a tile that cannot be read becomes a "Could not be read" row in To receive', (() => { const r = L.liveRow({ id: 'PO-9', po: { id: 'PO-9' }, stage: 'qc', rec: { ok: false, why: 'no cut' }, lots: [] }, ''); return r.group === 'toReceive' && r.chip.tone === 'unread' && r.chip.text === 'Could not be read: no cut' && r.readable === false })());
    s.ok('null and half tiles give no row', L.liveRow(null) === null && L.liveRow({ po: {} }) === null && t !== undefined);
  }

  s.section('3 search: PO number, article, bundle (exact on a cut bundle, prefix, received-lot substring) as qcdMatches');
  { const rows = mine.rows; let bad = [];
    ['', '366', 'po-366', 'hoodie', 'GBH', '329', '32', '99999', 'copper', '  ', 'PO-3'].forEach(q => {
      rows.forEach(r => { const a = R('qcdMatches(' + J({ id: r.id, code: r.code, name: r.name, bundles: r.bundles }) + ',' + J(q) + ')'); if (a !== L.liveMatches(r, q, null)) bad.push(q + '@' + r.id); });
    });
    s.ok('search over every row and 11 queries equals qcdMatches (cut bundles not read)', bad.length === 0, bad.slice(0, 5).join());
    R('_phqcBundles["PO-367"]={state:"ok",rows:[{bundleNumber:501},{bundleNumber:502},{bundleId:"B503"}]}');
    const r367 = rows.find(r => r.id === 'PO-367'); bad = [];
    ['501', '50', '5', 'B503', '9', 'b50'].forEach(q => { const a = R('qcdBundleMatch(' + J({ id: 'PO-367', bundles: r367.bundles }) + ',' + J(q) + ')'); if (a !== L.bundleMatch(r367, q, ['501', '502', 'B503'])) bad.push(q); });
    s.ok('bundle match with the PO\'s own cut bundles read equals qcdBundleMatch (exact, prefix)', bad.length === 0, bad.join());
    const v = L.liveView(mine, 'hoodie', () => null);
    s.ok('liveView keeps the group order and counts the matches', v.groups.map(g => g.id).join() === 'ready,receiving,toReceive,short,closed' && v.shown === v.groups.reduce((a, g) => a + g.rows.length, 0) && v.shown >= 1);
  }

  s.section('4 detail: bundle table, over warnings, close maths, close plan equal today\'s');
  const bundles = [{ bundleNumber: 329, size: 'M', units: 15 }, { bundleNumber: 330, size: 'M', units: 19 }, { bundleNumber: 331, size: 'L', units: 18 }, { bundleId: 'B9', size: 'L', units: 4 }, null];
  const lots = [{ status: 'live', total: 20, bundles: [{ id: '329', qty: 20 }] }, { status: 'live', total: 7 }, { status: 'void', total: 9, bundles: [{ id: '330', qty: 9 }] }, { status: 'live', total: 3, bundles: [{ id: '777', qty: 3 }, { id: '331', qty: 18 }] }];
  const bt = L.bundleTable(bundles, lots), bto = R('qcdBundleTable(' + J(bundles) + ',' + J(lots) + ')');
  s.ok('bundle table equals qcdBundleTable (rows, loose, unknown bundles, statuses)', eq(bt, bto));
  const rcOf = (cut, recv) => R('(function(){const po={id:"PO-1",flow:2,poStatus:"in_production",currentStage:"qc",cutQty:{M:' + cut + '},stages:{cutting:{done:true}}};return phQcReconcile(po,{status:"locked",tolBasis:"total",tolPct:2,cutLock:{sizes:{M:' + cut + '},total:' + cut + '}},[{status:"live",sizes:{M:' + recv + '}}]);})()');
  const cases = [[100, 0], [100, 50], [100, 98], [100, 100], [100, 102], [100, 103], [100, 90], [30, 30], [30, 31], [30, 20], [250, 255]];
  { let bad = [];
    cases.forEach(([cut, recv]) => {
      const rc = rcOf(cut, recv);
      ['afnan', 'mustafa', 'faizan', 'haris', 'claude', 'arfat', 'nobody'].forEach(u => { const a = R('qcdClosePlan(' + J(rc) + ',' + J(u) + ')'), b = L.closePlan(rc, u); if (!eq(a, b)) bad.push('plan ' + cut + '/' + recv + ' ' + u); });
      if (!eq(R('qcdCloseMath(' + J(rc) + ')'), L.closeMath(rc))) bad.push('math ' + cut + '/' + recv);
      [{ pcs: '5', size: 'M' }, { pcs: '5', bundle: '329' }, { pcs: '40', bundle: '330' }, { pcs: '3', size: 'XL' }, { pcs: 'x', size: 'M' }, { pcs: '0', size: 'M' }].forEach(p => {
        if (!eq(R('qcdOverWarn(' + J(rc) + ',' + J(bt.rows) + ',' + J(p) + ')'), L.overWarn(rc, bt.rows, p))) bad.push('over ' + cut + '/' + recv + ' ' + J(p));
      });
    });
    s.ok('close plan (7 users x 11 cases), close maths and over-receiving warnings equal the old ones', bad.length === 0, bad.slice(0, 4).join(' | '));
    s.ok('Faizan is blocked from a short close, a manager closes it; an unreadable rc is none', L.closePlan(rcOf(100, 90), 'faizan').kind === 'blocked' && L.closePlan(rcOf(100, 90), 'mustafa').kind === 'short' && L.closePlan({ ok: false }, 'afnan').kind === 'none');
  }
  { let bad = [];
    const NOWMS = 1700000000000;
    ['afnan', 'mustafa', 'faizan', 'haris', 'claude', 'zzz'].forEach(u => {
      R('session=' + J({ u, name: u, role: 'x' }));
      [{ status: 'live', by: 'faizan', at: NOWMS - 3600000 }, { status: 'live', by: 'faizan', at: NOWMS - 90000000 }, { status: 'void', by: 'faizan', at: NOWMS }, { status: 'live', by: 'haris' }].forEach(l => {
        if (R('_qcdCanVoid(' + J(l) + ',' + NOWMS + ')') !== L.canVoidLot(l, u, NOWMS)) bad.push('lot ' + u + J(l));
        [false, true].forEach(closed => ['receive', 'disp'].forEach(type => { const e = { ...l, type }; if (R('_qcdCanVoidEntry(' + J(e) + ',' + closed + ',' + NOWMS + ')') !== L.canVoidEntry(e, closed, u, NOWMS)) bad.push('entry ' + u + J(e) + closed); }));
      });
      if (R('_qcdIsOwner()') !== L.canReopen(u)) bad.push('owner ' + u);
      ['receive', 'disposition-record', 'tab:live', 'tab:zzz', 'x'].forEach(a => { if (R('qcdCan(' + J(a) + ')') !== L.qcCan(a, u)) bad.push('can ' + a + u); });
    });
    s.ok('who may void a receipt / an entry, reopen, receive, see a tab equals the old gates (6 users)', bad.length === 0, bad.slice(0, 4).join(' | '));
    [{ type: 'receive', total: 12, sizes: { S: 5, M: 7 } }, { type: 'disp', total: 9, size: 'M', buckets: { passed: 6, bstock: 3 } }, { type: 'disp' }].forEach(e => {
      if (R('_qcdEntryWhat(' + J(e) + ')') !== L.entryWhat(e)) bad.push('what ' + J(e));
    });
    s.ok('entry wording equals _qcdEntryWhat', bad.length === 0, bad.join());
  }

  s.section('5 the close verdict check equals phQcCloseVerdictProblem on the total basis');
  { let bad = [];
    const lotsOf = tot => [{ id: 'a', status: 'live', sizes: { M: tot }, total: tot }, { id: 'b', status: 'void', sizes: { M: 5 }, total: 5 }];
    [[100, 100, 'close'], [100, 102, 'close'], [100, 103, 'close'], [100, 103, 'close_short'], [100, 101, 'close_short'], [30, 31, 'close'], [30, 31, 'close_short'], [100, 90, 'close_short'], [100, 90, 'close']].forEach(([cut, recv, action]) => {
      const rc = rcOf(cut, recv), snap = R('phQcVerdictSnap(' + J(rc) + ')');
      const a = R('phQcCloseVerdictProblem(' + J(rc) + ',' + J(snap) + ',' + J(action) + ',' + J(lotsOf(recv)) + ')'), b = L.closeVerdictProblem(snap, action, lotsOf(recv));
      if (a !== b) bad.push(cut + '/' + recv + ' ' + action + ': ' + a + ' | ' + b);
    });
    s.ok('9 close / close-short cases give the same verdict text as today (empty = fine)', bad.length === 0, bad.slice(0, 2).join(' || '));
    const snap = R('phQcVerdictSnap(' + J(rcOf(100, 100)) + ')');
    s.ok('lots that do not add up to the snapshot, lots unread, no snapshot give the same refusals', ['close'].every(act => {
      const x = [[snap, lotsOf(99)], [snap, null], [null, lotsOf(100)]];
      return x.every(([sn, lt]) => R('phQcCloseVerdictProblem({},' + J(sn) + ',' + J(act) + ',' + J(lt) + ')') === L.closeVerdictProblem(sn, act, lt));
    }));
  }

  s.section('6 the call each button makes equals the arguments today\'s save functions hand to the writers');
  R('session=' + J({ uid: 'u1', u: 'afnan', name: 'Afnan', role: 'owner' }));
  R('globalThis.__calls=[]');
  ['phQcAddLot', 'phQcClose', 'phQcVoidLot', 'qcwVoidEntry', 'phQcReopen'].forEach(fn => { m.ctx[fn] = function () { m.ctx.__calls.push({ fn, args: Array.from(arguments) }); return Promise.resolve({ ok: false, code: 'rec', error: 'recorded' }); }; });
  m.ctx.showToast = () => {};
  const PO = 'PO-366';
  const detail = { po: { id: PO }, recon: { rev: 7 }, lots, bundles: { state: 'ok', rows: bundles }, rc: rcOf(100, 90) };
  m.ctx.__detail = detail;
  R('_qcdDetailData=function(){return __detail;}');
  R('_qcdAfterSave=async function(){};_qcdReloadQc=function(){};_qcdRepaintDetail=function(){};');
  const last = () => { const c = m.ctx.__calls; return c.length ? JSON.parse(J(c[c.length - 1])) : null };
  const sheetOld = (sh) => { R('_qcd.detail=' + J(PO) + ';_qcdUi.sheet=' + J(sh) + ';'); return sh; };
  const dlgOld = d => { R('_qcdUi.dlg=' + J(d) + ';_qcd.detail=' + J(PO)); };
  const dview = { loaded: true, recon: detail.recon, lots, bundles: detail.bundles };
  { let bad = [];
    const sheets = [
      { pcs: '12', size: 'M', bundle: '', note: '  two torn  ', opNow: 1700000000123, opRand: 'ab12' },
      { pcs: '15', size: '', bundle: '329', note: '', opNow: 1700000000124, opRand: 'cd34' },
      { pcs: '5', size: 'L', bundle: '999', note: '', opNow: 1, opRand: 'zz99' },
      { pcs: '0', size: 'M', bundle: '', opNow: 1, opRand: 'a' },
      { pcs: '100001', size: 'M', bundle: '', opNow: 1, opRand: 'a' },
      { pcs: '3.5', size: 'M', bundle: '', opNow: 1, opRand: 'a' },
      { pcs: '4', size: '', bundle: '', opNow: 1, opRand: 'a' },
      { pcs: '7', size: 'S', bundle: '', note: 'x'.repeat(300), opNow: 1, opRand: 'a' },
    ];
    for (const sh of sheets) {
      m.ctx.__calls.length = 0; sheetOld({ ...sh });
      await R('qcdReceiveSave(null)');
      const old = last(), msg = R('_qcdUi.sheet&&_qcdUi.sheet.msg');
      const mine = L.receiveCall(PO, sh, dview, 'afnan');
      if (mine.ok) { if (!old || old.fn !== mine.fn || !eq(old.args, mine.args)) bad.push('receive ' + J(sh) + ' old=' + J(old) + ' mine=' + J(mine)); }
      else if (old || (mine.message && msg !== mine.message)) bad.push('refuse ' + J(sh) + ' ' + msg + ' | ' + mine.message);
    }
    s.ok('receive: 8 sheets (size, bundle, unknown bundle, 0, too many, fraction, no size, long note) give the same writer call or the same refusal text', bad.length === 0, bad.slice(0, 2).join(' || '));
    R('session=' + J({ u: 'claude', name: 'QA', role: 'x' }));
    m.ctx.__calls.length = 0; sheetOld({ pcs: '5', size: 'M', opNow: 1, opRand: 'a' }); await R('qcdReceiveSave(null)');
    s.ok('a view-only user makes no call (and mine says forbidden)', m.ctx.__calls.length === 0 && L.receiveCall(PO, { pcs: '5', size: 'M' }, dview, 'claude').code === 'forbidden');
    R('session=' + J({ u: 'afnan', name: 'Afnan', role: 'owner' }));
  }
  { let bad = [];
    const mk = (cut, recv, u) => { const rc = rcOf(cut, recv); return { rc, plan: R('qcdClosePlan(' + J(rc) + ',' + J(u) + ')') }; };
    const dls = [{}, { reason: 'short on fabric', cause: 'fabric' }, { reason: 'ab', cause: 'x' }, { reason: 'abcd', cause: 'x' }, { reason: '  long enough  ', cause: '' }];
    for (const u of ['afnan', 'faizan']) {
      R('session=' + J({ u, name: u, role: 'x' }));
      for (const [cut, recv] of [[100, 100], [100, 90], [100, 110]]) {
        const { rc, plan } = mk(cut, recv, u); detail.rc = rc;
        for (const d of dls) {
          m.ctx.__calls.length = 0; dlgOld(d);
          await R('qcdCloseSave(null)');
          const old = last(), mine = L.closeCall(PO, plan, d, detail.recon, u);
          if (mine.ok ? (!old || old.fn !== mine.fn || !eq(old.args, mine.args)) : !!old) bad.push('close ' + u + ' ' + cut + '/' + recv + ' ' + J(d) + ' old=' + J(old) + ' mine=' + J(mine));
        }
      }
    }
    s.ok('close: 2 users x 3 PO states x 4 dialogs give the same call (ready needs none, short needs reason 5+ and a cause, Faizan is blocked)', bad.length === 0, bad.slice(0, 2).join(' || '));
    bad = [];
    for (const u of ['afnan', 'faizan', 'mustafa']) {
      R('session=' + J({ u, name: u, role: 'x' }));
      for (const d of [{ reason: 'counted twice', lotId: PO + '-1700000000000-ab12', entryId: PO + '-R-1700000000000-ab12' }, { reason: 'ab', lotId: 'L', entryId: 'E' }, { reason: 'abcd', lotId: 'L', entryId: 'E' }, { reason: '', lotId: 'L', entryId: 'E' }]) {
        for (const [kind, fn, mineCall] of [['void', 'qcdVoidSave', () => L.voidLotCall(d.lotId, d, detail.recon, u)], ['voidEntry', 'qcdVoidEntrySave', () => L.voidEntryCall(d.entryId, d, detail.recon, u)], ['reopen', 'qcdReopenSave', () => L.reopenCall(PO, d, detail.recon, u)]]) {
          m.ctx.__calls.length = 0; dlgOld(d);
          await R(fn + '(null)');
          const old = last(), mine = mineCall();
          if (mine.ok ? (!old || old.fn !== mine.fn || !eq(old.args, mine.args)) : !!old) bad.push(kind + ' ' + u + ' ' + J(d) + ' old=' + J(old) + ' mine=' + J(mine));
        }
      }
    }
    s.ok('void receipt, void entry and reopen: 3 users x 3 reasons give the same call (3 / 3 / 5 characters; reopen owners only)', bad.length === 0, bad.slice(0, 2).join(' || '));
    s.ok('reopen is owners only: Afnan and Ammar, never Mustafa or Faizan', L.canReopen('afnan') && L.canReopen('ammar') && !L.canReopen('mustafa') && !L.canReopen('faizan'));
  }

  s.section('7 purity: the logic imports nothing and touches no browser or database');
  { const src = require('fs').readFileSync(path.join(ROOT, 'ui-kit/src/logic/qc.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    s.ok('no import, window, document, fetch, firebase, doc( or Date.now in qc.js', !/\bimport\b|\bwindow\b|\bdocument\b|\bfetch\b|firebase|\bdoc\(|Date\.now/.test(src)); }
  return s;
};
