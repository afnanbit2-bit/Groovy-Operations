/* PO data entry and make-live of the new kit: ui-kit/src/logic/po-entry.js, plain node.
   Proves: the kit's cleaning of what was typed, the "what is missing" check with totals and the gate, the make-live plan, the stage and the
   may-it-take-data check give EXACTLY the same answers as today's pure half of js/po-entry.js (with js/fabric.js and js/po-flow.js loaded, as in the
   browser) on a fixed set of hand-made cases plus a few thousand seeded random ones. Not proved: the make-live transaction itself (poeMakeLive, untouched),
   the cutting part of js/pos.js (not ported), or how it looks. */
'use strict';
const path = require('path');
const { pathToFileURL } = require('url');
const { loadApp, suite } = require('./harness');
const ROOT = path.join(__dirname, '..');
const J = JSON.stringify;

function rng(seed) { let x = seed >>> 0; return () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; }; }

module.exports = async function () {
  const s = suite('kit-po-entry');
  const K = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/po-entry.js')).href);
  const app = loadApp({ files: ['js/fabric.js', 'js/po-flow.js', 'js/po-entry.js'], currentPage: 'x', globals: { session: { u: 'uzaib', name: 'Kashif', role: 'cutting' }, showToast() {}, fetch: async () => { throw new Error('no network'); } } });
  const O = n => app.ctx[n];
  const same = (label, a, b) => s.eq(label, J(a), J(b));

  s.section('1 who, and the bundle text');
  same('uzaib types, others do not', ['uzaib', 'afnan', '', null].map(K.poeCanEnter), ['uzaib', 'afnan', '', null].map(O('poeCanEnter')));
  same('managers', ['afnan', 'ammar', 'mustafa', 'uzaib'].map(K.poeIsManager), ['afnan', 'ammar', 'mustafa', 'uzaib'].map(O('poeIsManager')));
  const texts = ['9-8-6', ' 12 ,6 ', '', null, 'abc', '0-3', '5-0', '99999999999999999999', '3 3 3'];
  same('bundle text parses the same', texts.map(K.poeSplitText), texts.map(t => O('poEntrySplitParse')(t)));

  s.section('2 cleaning what was typed');
  const roll = (c, w, u, k, unit) => ({ rollCode: c, invKey: k === undefined ? 'twill_240_navy' : k, weight: w, useWeight: u, unit });
  const fixed = [
    { sizes: { S: '10', M: '20', XS: '' }, split: { S: [6, 4], M: [20] }, master: ' Alam ', rolls: [roll('R1', '20.456', '', undefined, 'meters'), roll('R2', 30, 12)] },
    { sizes: { S: '10.5', '3XL': '4', M: '-1' }, split: { S: [6, 4] , L: [1] }, master: 'x'.repeat(81), rolls: [roll('R1', 10, 11), roll('R1', 10, 1), roll('', 1, 1), roll('R3', 0, 1), roll('R4', 5, 0)] },
    { sizes: { S: '10' }, split: { S: [6, 3] } }, { sizes: { S: 10 }, split: { M: [5] } }, { split: { S: 'x' } }, null, 'junk', { rolls: 'x' },
    { rolls: Array.from({ length: 125 }, (_, i) => roll('R' + i, 5, 5)) }, { rolls: [roll('R1', 10, 10.004), roll('R2', 10, 10.006), roll('R3', 5, 5, 'k', 'odd')] },
  ];
  fixed.forEach((x, i) => same('clean, fixed case ' + i, K.poeEntryClean(x), O('poeEntryClean')(x)));
  fixed.forEach((x, i) => same('empty, fixed case ' + i, K.poeEntryEmpty(K.poeEntryClean(x).entry), O('poeEntryEmpty')(O('poeEntryClean')(x).entry)));
  { const r = rng(7); let bad = 0;
    const pick = a => a[Math.floor(r() * a.length)];
    for (let i = 0; i < 3000; i++) {
      const input = { sizes: {}, split: {}, master: pick(['', 'Alam', ' a ', 'x'.repeat(90)]), rolls: [] };
      POE().forEach(z => { if (r() < .6) input.sizes[z] = pick(['', '0', '5', '12', 7, 3.5, '-2', 'ab', null, '1,000']); if (r() < .5) input.split[z] = pick([[3, 2], [5], [], [1, 1, 3], ['4', '1'], [0, 5], 'x', null, [12]]); });
      for (let k = 0; k < Math.floor(r() * 4); k++) input.rolls.push(roll(pick(['R1', 'R2', 'R3', ' R4 ', '']), pick([10, '12.34', 0, -1, 'a', 20]), pick(['', 5, 11, '9.999', null, 0, 20]), pick(['k1', 'k2', '']), pick(['kg', 'm', 'Meters', 'yards', '', null])));
      if (J(K.poeEntryClean(input)) !== J(O('poeEntryClean')(input))) bad++;
    }
    s.eq('3000 seeded random inputs clean exactly the same', bad, 0); }
  function POE() { return K.POE_SIZES; }

  s.section('3 what is missing, totals and the gate');
  { const po = { qty: 100, sizes: { S: 50, M: 50 } };
    const full = { sizes: { S: 50, M: 50 }, split: { S: [30, 20], M: [50] }, master: 'Alam', rolls: [{ rollCode: 'R1', invKey: 'k', weight: 30, useWeight: 25, unit: 'kg' }], unit: 'kg' };
    const cases = [[po, full, null], [po, full, { min: 0.9, max: 1.1 }], [po, { ...full, sizes: { S: 80, M: 50 } }, { min: 0.9, max: 1.1 }], [po, full, { open: true }], [po, { sizes: {}, split: {}, master: '', rolls: [] }, null], [po, { ...full, unit: 'm' }, null], [null, null, undefined], [po, { ...full, sizes: { S: 50 } }, null]];
    cases.forEach((c, i) => same('check, fixed case ' + i, K.poeCheck(c[0], c[1], { gate: c[2] }), O('poeCheck')(c[0], c[1], { gate: c[2] })));
    s.eq('complete when nothing is missing', K.poeCheck(po, full, {}).complete, true);
    const r = rng(11); let bad = 0; const pick = a => a[Math.floor(r() * a.length)];
    for (let i = 0; i < 2000; i++) {
      const p = { qty: pick([0, 80, 100, 333]), sizes: Object.fromEntries(K.POE_SIZES.map(z => [z, pick([0, 0, 10, 40])])) };
      const e = { sizes: {}, split: {}, master: pick(['', 'A']), unit: pick(['kg', 'm', undefined]), rolls: [] };
      K.POE_SIZES.forEach(z => { if (r() < .6) e.sizes[z] = pick([0, 10, 33, 40]); if (r() < .5) e.split[z] = pick([[10], [3, 7], []]); });
      for (let k = 0; k < Math.floor(r() * 3); k++) e.rolls.push({ rollCode: 'R' + k, invKey: 'k', weight: 30, useWeight: pick([10, 12.5, 30]), unit: 'kg' });
      const g = pick([null, { open: true }, { min: 0.7, max: 1.3 }, { min: 0.9, max: 1.1 }]);
      if (J(K.poeCheck(p, e, { gate: g })) !== J(O('poeCheck')(p, e, { gate: g }))) bad++;
    }
    s.eq('2000 seeded random checks give the same', bad, 0); }

  s.section('4 the make-live plan');
  { const stock = { fabType: 'Twill', gsm: 240, color: 'Navy', unit: 'm' };
    const entry = { sizes: { S: 10, M: 20, L: 0 }, split: { S: [6, 4], M: [20] }, master: 'A', unit: 'm', rolls: [{ rollCode: 'R1', invKey: 'k1', weight: 30, useWeight: 25, unit: 'm' }, { rollCode: 'R2', invKey: 'k1', weight: 20, useWeight: 20, unit: 'm' }, { rollCode: 'R3', invKey: 'k2', weight: 9, useWeight: 9, unit: 'm' }] };
    const buckets = { k1: stock, k2: { fabType: 'Jersey', gsm: 180, color: 'Red' } };
    const live = { issuedWeight: O('_fabRollIssuedWeight'), remnant: O('_fabRollRemnant'), use: O('_fabRollUse') };
    same('plan equals today\'s, given today\'s fabric roll rules', K.poeBuildCommitPlan({}, entry, buckets, live), O('poeBuildCommitPlan')({}, entry, buckets));
    s.eq('a partial roll is in the plan', K.poeBuildCommitPlan({}, entry, buckets, live).partialRolls.length, 1);
    same('a stock that did not load is refused the same way', K.poeBuildCommitPlan({}, entry, { k1: stock }, live), O('poeBuildCommitPlan')({}, entry, { k1: stock }));
    const hooks = { issuedWeight: r => r.useWeight, remnant: r => (r.weight - r.useWeight >= 1 ? r.weight - r.useWeight : 0), use: r => r.useWeight };
    const withHooks = K.poeBuildCommitPlan({}, entry, buckets, hooks);
    s.eq('with the roll rules injected a partial roll is recorded (R1 leaves 5)', J(withHooks.partialRolls.map(p => [p.rollCode, p.weightBefore, p.usedWeight, p.weightAfter])), J([['R1', 30, 25, 5]]));
  }

  s.section('5 stage and may-it-take-data');
  { const pos = [null, {}, { flow: 2, poStatus: 'cancelled' }, { flow: 2, poStatus: 'reserved' }, { flow: 2, poStatus: 'in_production', currentStage: 'cutting' }, { flow: 2, poStatus: 'in_production', currentStage: 'cutting', cutAt: 5 },
      { flow: 2, poStatus: 'x', currentStage: 'qc' }, { flow: 2, poStatus: 'in_production', currentStage: 'cutting', cutEntry: { committedAt: 1 } }, { flow: 2, stages: { cutting: { done: true } } }];
    pos.forEach((p, i) => same('stage, case ' + i, K.poeStageOf(p), O('poeStageOf')(p)));
    const w = [{ id: 'PO-100', flow: 2, poStatus: 'reserved' }, { id: 'PO-101', flow: 2, poStatus: 'in_production', currentStage: 'cutting', cutEntry: { rev: 3 } }, { id: 'PO-102' }, null, { id: 'PO-103', flow: 2, poStatus: 'cancelled' }];
    w.forEach((p, i) => [0, 3, 'x', undefined].forEach(rev => same(`writable, case ${i} rev ${rev}`, K.poeWritable(p, rev), O('poeWritable')(p, rev))));
  }
  return s;
};
