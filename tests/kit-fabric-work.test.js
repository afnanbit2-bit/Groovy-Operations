/* Fabric In and Returns screens of the new kit: ui-kit/src/logic/fabric-work.js, plain node.
   Proves: the checks say the same words, and the receipt, roll records, stock-update arguments and supplier-return calls EQUAL what today's
   submitFabricIn / submitFabRetSupplier in js/fabric.js build on the same input (those two are driven with the saving functions replaced by recorders).
   Not proved: how it looks; the lot / FAB number allocation and the stock save (owned by the writers, untouched). */
'use strict';
const path = require('path');
const { pathToFileURL } = require('url');
const { loadApp, suite } = require('./harness');
const ROOT = path.join(__dirname, '..');
const J = JSON.stringify;
const sortKeys = o => Array.isArray(o) ? o.map(sortKeys) : o && typeof o === 'object' ? Object.fromEntries(Object.keys(o).sort().map(k => [k, sortKeys(o[k])])) : o;
const norm = o => J(sortKeys(o));

function boot(globals) {
  const toasts = [], upserts = [];
  const g = Object.assign({ currentPage: 'fabric-in', session: { u: 'afnan', name: 'Afnan', role: 'owner' }, allFabricInventory: [], allFabricIn: [], allFabricMovements: [], allPasses: [],
    showToast: (m, bad) => toasts.push([m, !!bad]), fetch: async () => { throw new Error('no network'); } }, globals || {});
  const a = loadApp({ files: ['js/fabric.js'], currentPage: 'fabric-in', globals: g });
  a.run(`window.switchFabTab=function(){};_fabBusyStart=function(){return true};_fabBusyEnd=function(){};_fabInFloorNow=async function(){return 0};_allocFabLot=async function(){return '07'};logActivity=async function(){};`);
  a.ctx.__rec = upserts;
  a.run(`_fabInvUpsert=async function(o){globalThis.__rec.push(o);if(o.mintDoc){const rec=o.mintDoc.build(3,o.mintDoc.idFor(3));return{minted:{record:rec,id:rec.id}};}return{};}`);
  a.toasts = toasts; a.upserts = upserts;
  return a;
}
const field = (a, id, v) => { a.el(id).value = v; };
const rowEl = r => ({ querySelector: q => q === '.fab-roll-weight' ? { value: r.weightText } : q === '.fab-roll-gsm' ? { value: r.gsmText } : q === 'input[type=checkbox]' ? { checked: r.qcPassed } : null });

module.exports = async function () {
  const s = suite('kit-fabric-work');
  const L = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/fabric-work.js')).href);

  s.section('1 Fabric In: same refusals');
  const base = { supplier: ' Daniyal Twill traders ', date: '2026-12-20', fabType: 'Twill', gsmText: '240', color: ' Navy ', notes: ' n ' };
  const goodRows = [{ weightText: '20.5', gsmText: '', qcPassed: true }, { weightText: '18', gsmText: '250', qcPassed: false }];
  async function old(form, rows) {
    const a = boot();
    field(a, 'fab-supplier', form.supplier); field(a, 'fab-date', form.date); field(a, 'fab-type', form.fabType); field(a, 'fab-gsm', form.gsmText); field(a, 'fab-color', form.color); field(a, 'fab-notes', form.notes);
    a.ctx.document.querySelectorAll = q => q === '#fab-rolls-body .roll-row' ? rows.map(rowEl) : [];
    await a.run('window.submitFabricIn()');
    return a;
  }
  for (const [n, form, rows] of [['no supplier', { ...base, supplier: '' }, goodRows], ['no gsm', { ...base, gsmText: '' }, goodRows], ['no colour', { ...base, color: ' ' }, goodRows], ['no rolls', base, []],
    ['zero weight', base, [{ weightText: '0', gsmText: '', qcPassed: false }]]]) {
    const a = await old(form, rows);
    const c = L.fabricInCheck(form, rows);
    s.eq('refuses the same way: ' + n, c.ok ? 'OK' : c.error, a.toasts.length && a.toasts[0][1] ? a.toasts[0][0] : 'OK');
  }

  s.section('2 Fabric In: the receipt and the stock update equal today\'s');
  { const a = await old(base, goodRows);
    const up = a.upserts[0];
    const c = L.fabricInCheck(base, goodRows);
    s.ok('accepted', c.ok); s.eq('Daniyal Twill is in metres', c.unit, 'm'); s.eq('others in kg', L.unitForSupplier('Acme'), 'kg');
    const rec = a.ctx.allFabricIn[0];
    const ts = rec.ts;
    const rolls = L.fabricInRolls(rec.fabCode, c.rows, c.unit, 'Afnan', ts);
    // qcAt is Date.now() inside today's writer: compare it separately
    const strip = r => ({ ...r, qcAt: r.qcAt ? 'T' : null });
    s.eq('roll records equal today\'s', norm(rolls.map(strip)), norm(rec.rolls.map(strip)));
    s.eq('qcAt only on QC-passed rolls', rolls.map(r => r.qcAt === null).join(), 'false,true');
    const mine = L.fabricInReceipt({ fabId: rec.id, fabCode: rec.fabCode, ts, header: c.header, by: 'Afnan', unit: c.unit, rolls });
    s.eq('receipt equals today\'s', norm({ ...mine, rolls: mine.rolls.map(strip) }), norm({ ...rec, rolls: rec.rolls.map(strip) }));
    const { mintDoc, ...oldArgs } = up;
    s.eq('stock update arguments equal today\'s', norm(L.fabricInUpsertArgs(c.header, c.unit, rolls)), norm(oldArgs));
    s.eq('summary: rolls and total', J(L.fabricInSummary(goodRows)), J({ rolls: 2, total: 38.5 }));
  }

  s.section('3 Supplier return: same refusals, same grouping, same stock calls');
  { const stocks = [{ _id: 'k1', fabType: 'Twill', gsm: 240, color: 'Navy', unit: 'm' }, { _id: 'k2', fabType: 'Jersey', gsm: 180, color: 'Red' }];
    const ticked = [{ key: 'k1', roll: 'R1', supplier: 'A' }, { key: 'k1', roll: 'R2', supplier: 'A' }, { key: 'k1', roll: 'R3', supplier: 'B' }, { key: 'k2', roll: 'R9', supplier: '' }, { key: 'gone', roll: 'R0', supplier: 'Z' }];
    const run = async (reason, note, tk) => {
      const a = boot({ allFabricInventory: stocks });
      field(a, 'fab-sret-reason', reason); field(a, 'fab-sret-note', note);
      a.ctx.document.querySelectorAll = q => q === '.fab-sret-cb:checked' ? tk.map(t => ({ dataset: { key: t.key, roll: t.roll, supplier: t.supplier } })) : [];
      a.run('loadData=async function(){}');
      await a.run('window.submitFabRetSupplier()');
      return a;
    };
    let a = await run('', '', ticked);
    s.eq('no reason: same words', L.supplierReturnCheck({ reason: '', ticked }).error, a.toasts[0][0]);
    a = await run('Damaged', '', []);
    s.eq('nothing ticked: same words', L.supplierReturnCheck({ reason: 'Damaged', ticked: [] }).error, a.toasts[0][0]);
    a = await run('Damaged', ' holes ', ticked);
    const c = L.supplierReturnCheck({ reason: 'Damaged', note: ' holes ', ticked });
    s.eq('stock calls equal today\'s (two groups, orphan key skipped, suppliers joined, unit default kg)', norm(L.supplierReturnCalls(c, stocks, 'Afnan')), norm(a.upserts));
    s.eq('count and reason', c.count + '|' + c.fullReason, '5|Damaged \u2014 holes');
  }
  return s;
};
