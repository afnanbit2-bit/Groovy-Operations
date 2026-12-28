/* Gate Pass screens of the new kit (Out now, Registry, Parties, Reports, Outward, Returns): ui-kit/src/logic/gatepass.js, plain node.
   Proves, on one made-up set of passes and returns (fake names, fixed day 2026-12-10): the returns counting (back, verdict, outstanding, status), the Out now list,
   the Returns search / pick / preview / refusals, the Registry filter, the party key / clean / directory / backdate rule (port of js/gp-core.js) and the Reports figures
   (port of gprBuild) EQUAL what today's js/gatepass.js, js/gp-core.js and js/gp-reports.js give. The Outward form's words are checked against the text of today's
   js/gatepass.js (not by running submitGP). Not proved: the writers (untouched), how it looks. */
'use strict';
const fs = require('fs'), path = require('path');
const { pathToFileURL } = require('url');
const { loadApp, suite, ROOT } = require('./harness');
const J = JSON.stringify;
const TODAY = '2026-12-10';
const ms = d => Date.parse(d + 'T12:00:00+05:00');
const NOW = ms(TODAY);
class FakeDate extends Date { constructor(...x) { super(...(x.length ? x : [NOW])); } static now() { return NOW; } }
const P = (id, dest, date, o) => Object.assign({ id, dest, date, gpType: 'garments', gpReason: 'process', expectReturn: true, totalUnits: 100, ts: ms(date), article: 'Art ' + id }, o || {});
const R = (id, gp, date, qty, unit, o) => Object.assign({ id, gpNum: gp, date, ts: ms(date), returnedQty: qty, unit, status: 'Partial' }, o || {});
const passes = () => [
  P('GP-1', 'Mill A', '2026-11-01', { expectedBack: '2026-11-15' }),
  P('GP-2', 'Mill  A ', '2026-12-05', { totalUnits: 50, expectedBack: '2026-12-20' }),
  P('GP-3', 'Dye B', '2026-09-01', { gpType: 'fabric', fabricQty: 40, fabricUnit: 'kg', totalUnits: 0, expectedBack: '2026-09-20' }),
  P('GP-4', 'Mill A', '2026-12-01', { totalUnits: 10, expectedBack: '2026-12-10' }),
  P('GP-5', 'Mill A', '2026-12-02', { totalUnits: 99, voided: { at: ms('2026-12-03'), byName: 'Afnan', reason: 'wrong' } }),
  P('GP-6', 'Dye B', '2026-12-09', { gpType: 'item', totalUnits: 2, assetItems: [{ name: 'Frame', qty: 2, returnable: true }] }),
  P('GP-7', 'Dye B', '2026-12-02', { totalUnits: 80, expectReturn: false, closedShort: true, closedAt: ms('2026-12-08'), closeReason: 'lost' }),
  P('GP-8', '', '2026-12-02', { gpType: 'fabric', gpReason: undefined, poId: '125', cutMaster: 'Master X', fabricQty: 25, fabricUnit: 'kg', totalUnits: 0, expectReturn: false }),
  P('GP-10', 'Mill A', '2026-12-06', { totalUnits: 7, expectReturn: false, purpose: 'dyeing', gpReason: 'other' }),
  P('GP-11', 'Cust C', '2026-12-07', { totalUnits: 5, expectReturn: false, gpReason: 'sale', sale: true }),
  P('GP-12', 'Dye B', '2026-12-04', { totalUnits: 200, issuer: 'Raees', spec: 'blue' }),
];
const returns = () => [R('RET-1', 'GP-2', '2026-12-07', 20, 'pcs'), R('RET-2', 'GP-4', '2026-12-08', 10, 'pcs'), R('RET-3', 'GP-1', '2026-11-20', 500, ''), R('RET-4', 'GP-12', '2026-12-08', 50, 'pcs', { voided: true }),
  R('RET-5', 'GP-12', '2026-12-09', 150, 'pcs'), R('RET-6', 'GP-3', '2026-12-01', 39.9, 'kg'), R('RET-7', 'GP-12', '2026-12-09', 53, 'pcs')];

module.exports = async function () {
  const s = suite('kit-gatepass');
  const K = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/gatepass.js')).href);
  const app = loadApp({ files: ['js/ph-core.js', 'js/gp-core.js', 'js/gatepass.js', 'js/gp-reports.js'], session: { u: 'afnan', name: 'Afnan', role: 'owner' },
    globals: { Date: FakeDate, allPasses: passes(), allReturns: returns(), allGPEditRequests: [], loadData: async () => {}, showToast() {}, fetch: async () => { throw new Error('no network'); } } });
  const O = n => app.ctx[n];
  const toasts = []; app.ctx.showToast = (m, bad) => toasts.push([m, !!bad]);
  const P0 = passes(), R0 = returns();
  const eq = (label, a, b) => s.eq(label, J(a), J(b));
  const byId = id => P0.find(p => p.id === id);

  s.section('1 returns counting');
  eq('sent quantity of every pass', P0.map(K.gpSentQty), P0.map(O('_gpSentQtyForPass')));
  eq('tolerance of every pass', P0.map(K.gpTolFor), P0.map(O('_gpTolFor')));
  eq('what is back (voided and old-shape returns never count)', P0.map(p => K.gpBackOf(p.id, R0)), P0.map(p => O('_gpReturnedSoFar')(p.id)));
  eq('the verdict for every pass', P0.map(p => K.gpBackState(p, K.gpBackOf(p.id, R0))), P0.map(p => O('_gpBackState')(p, O('_gpReturnedSoFar')(p.id))));
  eq('outstanding', P0.map(p => K.gpIsOutstanding(p, R0)), P0.map(O('_gpIsOutstanding')));
  eq('status words (overdue pinned to the fixed day)', P0.map(p => K.gpReturnStatus(p, R0, TODAY)), P0.map(O('_gpReturnStatus')));
  eq('days out', P0.map(p => K.gpDaysOut(p, NOW)), P0.map(O('_gpDaysOut')));
  s.eq('GP-12 with 200 sent, 150 + 53 back is Overage; the voided load did not count', K.gpReturnStatus(byId('GP-12'), R0, TODAY), 'Overage');

  s.section('2 Out now and the Returns tab');
  { const out = K.outNow(P0, R0, { today: TODAY, now: NOW, max: 50 });
    const oldIds = P0.filter(O('_gpIsOutstanding')).sort((a, b) => (a.ts || 0) - (b.ts || 0)).map(p => p.id);
    eq('Out now lists the same passes in the same order', out.rows.map(r => r.id), oldIds);
    eq('the numbers on each row', out.rows.map(r => [r.sent, r.back, r.stillOut, r.status]), oldIds.map(id => { const p = byId(id), sent = O('_gpSentQtyForPass')(p), back = O('_gpReturnedSoFar')(id); return [sent, back, +(sent - back).toFixed(2), O('_gpReturnStatus')(p)]; }));
    for (const q of ['GP-2', 'gp2', '2', 'gp-1', 'dye', 'art gp-6', 'zzz', '  ']) eq('search "' + q + '"', P0.filter(p => K.gpRetMatches(p, q)).map(p => p.id), P0.filter(p => O('_gpRetMatches')(p, q)).map(p => p.id));
    s.eq('cut to a part and say how many more', K.outNow(P0, R0, { today: TODAY, now: NOW, max: 2 }).more, out.total - 2); }
  { const pk = K.returnPick(byId('GP-2'), R0);
    s.eq('picked pass numbers: sent 50, back 20, left 30', J([pk.sent, pk.back, pk.balance]), J([50, 20, 30]));
    s.eq('a pass that expects no return is refused', K.returnPick(byId('GP-7'), R0).error, 'This pass does not expect a return.');
    s.eq('unknown pass', K.returnPick(null, R0).error, 'Pass not found.');
    app.ctx.allPasses = passes(); toasts.length = 0; app.run('window.gpPickReturn("GP-7")'); s.eq('same words as gpPickReturn (no return expected)', toasts[0] && toasts[0][0], 'This pass does not expect a return.');
    toasts.length = 0; app.run('window.gpPickReturn("GP-NOPE")'); s.eq('same words as gpPickReturn (not found)', toasts[0] && toasts[0][0], 'Pass not found.'); }
  { const p = byId('GP-2');
    s.eq('preview 40 more: over', K.returnPreview(p, R0, 40).kind, 'over');
    s.eq('preview 30 more: closes', K.returnPreview(p, R0, 30).kind, 'full');
    s.eq('preview 5 more: stays open, 25 left', J(K.returnPreview(p, R0, 5)), J({ kind: 'open', left: 25 }));
    s.eq('no quantity, no preview', K.returnPreview(p, R0, 0), null);
    app.run('_gpRetSelGp="GP-2"'); app.run('window.gpPickReturn("GP-2")');
    for (const [q, word] of [[40, 'Too much'], [30, 'Will complete'], [5, 'Stays open']]) { app.el('ret2-qty').value = String(q); app.run('window.gpRetPreview()'); s.ok('old preview for ' + q + ' says "' + word + '"', app.el('ret2-preview').innerHTML.indexOf(word) >= 0); } }
  { const old = async (qty, pass) => { app.ctx.allPasses = passes(); toasts.length = 0; app.run('_gpRetSelGp=' + J(pass)); app.el('ret2-qty').value = qty; app.el('ret2-date').value = TODAY; await app.run('window.submitReturn()'); return toasts[0] ? toasts[0][0] : 'saved?'; };
    s.eq('no pass: same words', K.returnCheck({ pass: null, qtyText: '1', today: TODAY }).error, await old('1', null));
    s.eq('no quantity: same words', K.returnCheck({ pass: byId('GP-2'), qtyText: '', today: TODAY }).error, await old('', 'GP-2'));
    s.eq('a good load is accepted', J(K.returnCheck({ pass: byId('GP-2'), qtyText: '5.5', date: '', today: TODAY })), J({ ok: true, qty: 5.5, date: TODAY })); }

  s.section('3 Registry');
  { const filters = [{}, { q: 'dye' }, { q: 'GP-1' }, { type: 'fabric' }, { reason: 'sale' }, { reason: 'other' }, { issuer: 'Raees' }, { from: '2026-12-02', to: '2026-12-06' }, { q: 'for process', type: 'garments' }, { q: 'blue' }];
    for (const f of filters) {
      app.run('_gpRegQ=' + J(f.q || '') + ';_gpRegType=' + J(f.type || 'all') + ';_gpRegReason=' + J(f.reason || 'all') + ';_gpRegIssuer=' + J(f.issuer || 'all') + ';_gpRegFrom=' + J(f.from || '') + ';_gpRegTo=' + J(f.to || ''));
      app.ctx.allPasses = passes();
      eq('registry ' + J(f), K.registryList(P0, f).map(p => p.id), O('_gpRegFiltered')().map(p => p.id));
    }
    s.eq('15 a page', K.gpPages(31) + ',' + K.gpSlice([...Array(31).keys()], 3).length, '3,1'); }

  s.section('4 Parties and Settings (port of js/gp-core.js)');
  { const C = n => O(n);
    const texts = ['Mill A', 'YASEEN  embroidery', ' a-b/c ', '', null, 'x'.repeat(80), '___'];
    eq('party key', texts.map(K.gpcPartyKey), texts.map(C('gpcPartyKey')));
    eq('who may edit parties and settings', ['abbas', 'AFNAN', 'raees', '', null].map(u => [K.gpcCanEditParty(u), K.gpcCanEditSettings(u)]), ['abbas', 'AFNAN', 'raees', '', null].map(u => [C('gpcCanEditParty')(u), C('gpcCanEditSettings')(u)]));
    const parties = [{ key: 'mill_a', name: 'Mill A', aliases: ['Mill A stitching'] }, { key: 'dye_b', name: 'Dye B' }];
    eq('directory (rows, totals, units)', K.gpcDirectory(P0, R0, parties, { today: TODAY }), C('gpcDirectory')(P0, R0, parties, { today: TODAY }));
    eq('directory with no parties saved', K.gpcDirectory(P0, R0, [], { today: TODAY }), C('gpcDirectory')(P0, R0, [], { today: TODAY }));
    eq('pass facts of every pass', P0.map(p => K.gpcPassFacts(p, K._gpcDefaultAdapter(R0), { today: TODAY, days: 14 })), P0.map(p => C('gpcPassFacts')(p, C('_gpcDefaultAdapter')(R0), { today: TODAY, days: 14 })));
    const inputs = [{ name: 'New Mill', phone: '0300', aliases: 'a, b' }, { name: '' }, { name: 'x'.repeat(200), notes: 'n'.repeat(900) }, null, { name: 'Ok', expectedBackDays: 'x' }];
    eq('party record cleaning', inputs.map(i => K.gpcPartyClean(i, 'new_mill')), inputs.map(i => C('gpcPartyClean')(i, 'new_mill')));
    eq('settings read / clean', [K.gpcSettings(null), K.gpcSettingsClean({ expectedBackDays: 14, backdateDays: 3 })], [C('gpcSettings')(null), C('gpcSettingsClean')({ expectedBackDays: 14, backdateDays: 3 })]);
    const st = K.gpcSettings(null).values;
    for (const [d, u] of [['2026-12-10', 'raees'], ['2026-12-09', 'raees'], ['2026-12-01', 'afnan'], ['2026-12-01', 'raees'], ['2026-12-20', 'afnan'], ['junk', 'afnan']]) eq('backdate ' + d + ' by ' + u, K.gpcBackdateCheck(d, TODAY, u, st), C('gpcBackdateCheck')(d, TODAY, u, st)); }

  s.section('5 Reports (port of gprBuild)');
  { const inp = { passes: P0, returns: R0, parties: [{ key: 'mill_a', name: 'Mill A' }], today: TODAY, from: '2026-11-11', to: TODAY };
    const deps = { why: O('gpWhyNotOutstanding'), looksLikeProcess: O('gpLooksLikeProcess'), poKey: O('phPoKey') };
    const mine = K.gprBuild({ ...inp, deps }), old = app.run('gprBuild(' + J(inp) + ')');
    eq('the whole report model equals today\'s', mine, old);
    s.ok('it is not empty', Object.keys(mine).length > 3 && J(mine).length > 500, Object.keys(mine).join());
    eq('another range and grouping', K.gprBuild({ ...inp, from: '2026-09-01', gran: 'week', deps }), app.run('gprBuild(' + J({ ...inp, from: '2026-09-01', gran: 'week' }) + ')'));
    eq('who sees Reports', ['abbas', 'raees', null].map(K.gprCanSee), ['abbas', 'raees', null].map(O('gprCanSee')));
    eq('grouping by range length', [['2026-12-01', '2026-12-10'], ['2026-09-01', '2026-12-10'], ['2025-01-01', '2026-12-10'], ['x', 'y']].map(a => K.gprGranFor(...a)), [['2026-12-01', '2026-12-10'], ['2026-09-01', '2026-12-10'], ['2025-01-01', '2026-12-10'], ['x', 'y']].map(a => O('gprGranFor')(...a))); }

  s.section('6 Outward (new pass) form checks');
  { const src = fs.readFileSync(path.join(ROOT, 'js/gatepass.js'), 'utf8');
    const ok = { will: 'yes', reasonOk: true, reason: 'process', article: 'A', dest: 'D', spec: 's', kind: 'garments', items: [] };
    const cases = [[{ ...ok, will: '' }, 'willback'], [{ ...ok, reasonOk: false }, 'reason'], [{ ...ok, article: '' }], [{ ...ok, dest: '' }], [{ ...ok, reason: 'sale', cust: '' }], [{ ...ok, spec: '' }], [{ ...ok, kind: 'fabric', reason: 'return_vendor', srcVendor: '' }],
      [{ ...ok, dateMsg: 'Too old.' }, 'date'], [{ ...ok, expectedBack: '2026-12-01', outDay: '2026-12-05' }, 'expback'], [{ ...ok, kind: 'fabric' }], [{ ...ok, kind: 'fabric', fabStock: 'k' }], [{ ...ok, kind: 'item', spec: '', items: [] }],
      [{ ...ok, kind: 'item', spec: '', rowNoName: 2, items: [{ name: 'a', qty: 1, returnable: true }] }], [{ ...ok, kind: 'item', spec: '', items: [{ name: 'Frame', qty: 0, returnable: true }] }], [{ ...ok, kind: 'item', spec: '', will: 'yes', items: [{ name: 'Frame', qty: 1, returnable: false }] }],
      [{ ...ok, kind: 'item', spec: '', will: 'no', items: [{ name: 'Frame', qty: 1, returnable: true }] }]];
    const lit = m => m.replace(/\$\{[^}]*\}/g, '');
    for (const [f, field] of cases) { const c = K.outwardCheck(f); s.ok('refuses: ' + (c.error || '').slice(0, 50), !c.ok && (!field || c.field === field)); if (c.field === 'date') continue; const key = c.error.replace(/^Item row \d+ /, '').split('"')[0].slice(0, 28); s.ok('  the same words are in today\'s submitGP: ' + key, src.indexOf(key) >= 0); }
    s.ok('a complete form passes', K.outwardCheck(ok).ok); }
  return s;
};
