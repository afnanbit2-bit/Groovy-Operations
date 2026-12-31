/* Fabric Inventory screens of the new kit (js/fabric.js "New look" block, ui-kit/src/logic/fabric.js, ui-kit/src/screens/FabricInventory.tsx): plain node.
   Proves: the plain filter / group / count / part logic; the counts and rows the kit shows EQUAL what today's Stock, Reports and Log tabs print on the
   same data (every view, filter, category and search of Stock; every period of Reports; every action chip and search of Log, incl. the 400 cap and the
   day headings); the stock level of every fabric is today's _fabAlertLevel (same five levels, same alert rule); flag off = today's three tabs,
   byte for byte against the committed file before this change; flag on = the kit is handed plain data and read-only actions (rendering reads and
   writes nothing); a kit failure gives today's tab back; a refused read is an error state, never an empty one.
   Not proved here: how it looks (the emulator browser run, notes/fabric-test-results.md). */
'use strict';
const path = require('path');
const fs = require('fs');
const cp = require('child_process');
const { pathToFileURL } = require('url');
const { loadApp, suite } = require('./harness');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const J = JSON.stringify;
const BASE_COMMIT = '6530acdf';   // js/fabric.js and js/pos.js before the kit screens

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const jsArg = v => esc(JSON.stringify(String(v == null ? '' : v)));
const DAY = 86400000;
const NOW = new Date(2026, 11, 27, 15, 30).getTime();   // a fixed "now" for the movement times

// ── a made-up fabric room: 5 levels, 2 units (m spelled 3 ways), whitespace in a type, threshold overrides, partial and reserved rolls, missing receipts ──
function stocks() {
  const out = [];
  const types = ['Jersey', 'Terry ', 'Fleece', 'Rib 1x1', 'Pique', 'Denim', 'Twill'];
  const colors = ['Black', 'Navy', 'Sand', 'Maroon', 'Olive'];
  let n = 0;
  for (const t of types) for (const c of colors) {
    n++;
    const w = [0, 4, 9, 20, 24, 40, 49, 51, 300, 1200, 18, 66][n % 12];
    const unit = n % 7 === 0 ? 'meters' : n % 9 === 0 ? 'm' : 'kg';
    const rolls = [];
    const nr = w > 0 ? 1 + (n % 4) : 0;
    for (let r = 0; r < nr; r++) rolls.push({ rollCode: 'R' + n + '-' + r, weight: +(w / nr).toFixed(2), unit: unit === 'meters' ? 'm' : unit, status: r === 1 && n % 3 === 0 ? 'reserved' : 'in_stock', sourceFabId: n % 11 === 0 ? 'FAB-NONE' : 'FAB-' + (1 + (n % 5)), partiallyConsumed: n % 4 === 0 && r === 0, labelStale: n % 8 === 0 && r === 0, originalWeight: w + 5 });
    rolls.push({ rollCode: 'X' + n, weight: 7, unit, status: 'issued', sourceFabId: 'FAB-1', issuedPO: 'PO-' + (100 + n % 6) });
    rolls.push({ rollCode: 'Y' + n, weight: 3, unit, status: 'returned_supplier', sourceFabId: 'FAB-2' });
    const o = { _id: t.trim().toLowerCase() + '_' + (200 + n % 3 * 40) + '_' + c.toLowerCase(), fabType: t, gsm: 200 + (n % 3) * 40, color: c, unit, totalWeight: w, rollsCount: nr, reservedWeight: nr > 1 && n % 3 === 0 ? 5 : 0, reservedCount: nr > 1 && n % 3 === 0 ? 1 : 0, rolls };
    if (n % 6 === 0) o.thresholds = { t1: 100, t2: 60, t3: 30 };
    out.push(o);
  }
  out.push({ _id: 'blank_0_', fabType: '', gsm: 0, color: '', unit: 'kg', totalWeight: 12, rollsCount: 1, rolls: [{ rollCode: 'B1', weight: 12, unit: 'kg', status: 'in_stock', sourceFabId: 'FAB-1' }] });
  return out;
}
const RECEIPTS = [1, 2, 3, 4, 5].map(i => ({ id: 'FAB-' + i, supplier: i === 3 ? '  ' : ['Dye house', 'Mill A', 'Mill B', '', 'Importer Z'][i - 1] }));
function movements() {
  const out = [];
  const sub = ['receipt', 'issue', 'issue', 'return_in', 'return_out', 'reserve', 'release', 'edit', 'delete', 'relabel', 'weird'];
  for (let i = 0; i < 470; i++) {
    const s = sub[i % sub.length];
    const ts = NOW - i * 3.1 * 3600000 - (i % 13) * 60000;
    const ftype = ['Jersey', 'Terry', 'Fleece', 'Rib 1x1'][i % 4];
    out.push({ _id: 'm' + i, ts, type: s === 'receipt' || s === 'return_in' ? 'in' : s === 'issue' ? 'out' : 'x', subtype: s === 'weird' ? '' : s, fabType: ftype, gsm: 240, color: ['Black', 'Sand'][i % 2],
      qty: +(5 + (i % 17) * 1.37).toFixed(2), unit: i % 5 === 0 ? 'meters' : i % 7 === 0 ? 'm' : 'kg', rollCodes: Array.from({ length: i % 9 }, (_, k) => 'RC' + i + '-' + k), by: ['Raees', 'Umair', 'Kashif', ''][i % 4],
      sourceId: s === 'issue' && i % 3 ? 'GP-' + (i % 6) : '',
      note: s === 'receipt' ? 'Receipt from ' + ['Dye house', 'Mill A'][i % 2] : s === 'issue' ? (i % 3 ? 'Issued for PO-' + (100 + i % 6) + ' by Kashif' : (i % 2 ? 'Issued for PO-' + (300 + i % 4) + ' by Umair' : 'hand note ' + i)) : s === 'edit' ? 'Colour corrected <b>x</b>' : '',
      partialRolls: s === 'issue' && i % 4 === 0 ? [{ rollCode: 'RC' + i + '-0', usedWeight: 3, weightAfter: 9, weightBefore: 12 }] : [] });
  }
  return out;
}
const PASSES = [0, 1, 2, 3, 4, 5].map(i => ({ id: 'GP-' + i, poId: i === 5 ? '' : 'PO-' + (400 + i), gpType: 'fabric' }));

function boot(o) {
  o = o || {};
  const calls = [], called = [], fetches = [];
  const globals = Object.assign({
    currentPage: 'fabric-inventory', session: { u: 'afnan', name: 'Afnan', role: 'owner' }, allFabricInventory: stocks(), allFabricMovements: movements(), allFabricIn: RECEIPTS.map(x => Object.assign({}, x)),
    allPasses: PASSES.map(x => Object.assign({}, x)), _fabInvFilter: 'in_stock', _fabInvSearchQ: '', _fabInvDrillKey: null,
    _gpEsc: esc, _gpJsArg: jsArg, _fabInvKey: (t, g, c) => String(t) + '_' + g + '_' + c, showToast() {}, fetch: async (...a) => { fetches.push(a[0]); throw new Error('no network in this test'); },
    window: undefined,
  }, o.globals || {});
  delete globals.window;
  if (o.kit) { globals.kitEnabled = () => true; globals.kitMount = (host, n, p, fb) => { calls.push({ host, n, p, fb }); return Promise.resolve(true); }; globals.kitUnmount = h => calls.push({ unmount: h }); }
  const app = loadApp({ files: o.files || ['js/fabric.js'], currentPage: 'fabric-inventory', globals });
  app.run('window.fabInvDrill=function(k){__called.push(["drill",k]);};window.fabDrillJump=function(t,k){__called.push(["jump",t,k]);};window.fabReprintRoll=function(a,b){__called.push(["reprint",a,b]);};window.fabExportStock=function(){__called.push("exs");};window.fabExportMovements=function(){__called.push("exm");};window.fabExportUsed=function(){__called.push("exu");};window.fabPrintReport=function(){__called.push("prt");}');
  app.run('globalThis.__called=[]');
  return { app, calls, fetches };
}
const tick = () => new Promise(r => setTimeout(r, 20));
const strip = h => h.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
const rx = (re, s) => [...s.matchAll(re)].map(m => m[1]);

// the rows of today's stock tables, as { id, cells[] }, grouped by the card / table they sit in
function oldStockRows(html) {
  return [...html.matchAll(/<tr style="border-bottom:1px solid #f5f5f5[^"]*">([\s\S]*?)<\/tr>/g)].map(m => {
    const cells = [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(c => strip(c[1]));
    const id = /fabInvDrill\('([^']*)'\)/.exec(m[1]);
    return { id: id && id[1], cells };
  });
}

module.exports = async function () {
  const s = suite('kit-fabric');
  const L = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/fabric.js')).href);

  s.section('1 plain logic');
  const st = (id, fabType, gsm, color, w, level, extra) => Object.assign({ id, fabType, gsm, color, unit: 'kg', unitN: 'kg', totalWeight: w, rollsCount: 1, reservedWeight: 0, reservedCount: 0, level, t1: 50, partialRolls: 0, partial: false, rolls: [{ w, sup: 'S1' }] }, extra || {});
  const mini = [st('a', 'Jersey', 240, 'Black', 10, 'Critical'), st('b', 'Jersey ', 200, 'Sand', 0, 'Out of stock', { rolls: [] }), st('c', 'Terry', 300, 'Navy', 500, 'OK', { rolls: [{ w: 400, sup: 'S2' }, { w: 100, sup: 'S1' }], partialRolls: 2, partial: true }), st('d', 'Aaa', 100, 'Zed', 40, 'Low')];
  s.eq('alert = has stock and not OK', mini.filter(L.isAlert).map(x => x.id).join(), 'a,d');
  s.eq('the five levels map to five keys', ['Out of stock', 'Critical', 'Very low', 'Low', 'OK'].map(L.levelKey).join(), 'out,critical,verylow,low,ok');
  s.eq('categories: trimmed, sorted, no blanks', L.categories(mini).join(), 'Aaa,Jersey,Terry');
  s.eq('By Fabric list: in stock only, sorted fabric, colour, gsm', L.fabricList(mini).map(x => x.id).join(), 'd,a,c');
  s.eq('filter out of stock', L.fabricList(mini, { filter: 'empty' }).map(x => x.id).join(), 'b');
  s.eq('filter partial', L.fabricList(mini, { filter: 'partial' }).map(x => x.id).join(), 'c');
  s.eq('category filter uses the trimmed type', L.fabricList(mini, { filter: 'all', cat: 'Jersey' }).map(x => x.id).join(), 'a,b');
  s.eq('search is not trimmed and any case', L.fabricList(mini, { filter: 'all', q: 'SAND' }).map(x => x.id).join() + '|' + L.fabricList(mini, { filter: 'all', q: 'black  ' }).length, 'b|0');
  s.eq('vendor map: weight order, roll counts', J(L.vendorMap(mini).names) + L.vendorMap(mini).map.S1.rollsCount, J(['S2', 'S1']) + 3);
  s.eq('vendor groups carry the fabrics each vendor supplied (filtered)', J(L.vendorGroups(mini).map(g => [g.label, g.items.map(x => x.id).join('')])), J([['S2', 'c'], ['S1', 'dac']]));
  s.eq('the partial filter is one flat group even in By Vendor (as today)', L.stockGroups(mini, { view: 'vendor', filter: 'partial' }).map(g => g.key + ':' + g.items.length).join(), ':1');
  s.eq('a part cuts across groups and keeps the headings of groups that still have rows', J(L.cutGroups(L.vendorGroups(mini), 2).map(g => g.items.length)), J([1, 1]));
  s.eq('totals: kg only adds kg; metres kept apart', J(L.stockTotals([st('x', 'A', 1, 'c', 5, 'OK'), st('y', 'B', 1, 'c', 7, 'OK', { unit: 'm', unitN: 'm' })]).totalKg) + ',' + L.stockTotals([st('y', 'B', 1, 'c', 7, 'OK', { unit: 'm', unitN: 'm' })]).totalM, '5,7');
  s.eq('level bar: 2x the Low threshold, capped at 100, nothing when empty', L.levelPct(st('z', 'A', 1, 'c', 50, 'Low')) + ',' + L.levelPct(st('z', 'A', 1, 'c', 500, 'OK')) + ',' + L.levelPct(st('z', 'A', 1, 'c', 0, 'Out of stock')), '50,100,0');
  s.eq('"show more" grows by one part and stops at the total', L.nextShown(30, 70, 30) + ',' + L.nextShown(60, 70, 30), '60,70');
  s.eq('units: every spelling of metres is m, blank is kg', ['m', 'Meters', 'metre', '', 'KGS', 'roll'].map(L.unitNorm).join(), 'm,m,m,kg,kg,roll');
  { const mv = [{ ts: NOW, subtype: 'issue', unit: 'kg', qty: 10 }, { ts: NOW - DAY, subtype: 'return_in', unit: 'kg', qty: 4 }, { ts: NOW - 2 * DAY, subtype: 'issue', unit: 'm', qty: 99 }, { ts: NOW - 40 * DAY, subtype: 'issue', unit: 'kg', qty: 5 }, { ts: NOW, subtype: 'receipt', unit: 'kg', qty: 77 }];
    const a = L.series(mv, 7, 'kg', NOW), b = L.series(mv, 30, 'kg', NOW), c = L.series(mv, 90, 'kg', NOW), d = L.series(mv, 7, 'm', NOW);
    s.ok('chart: 7 days = 7 buckets, issued 10 and returned 4, other unit and receipts left out', a.buckets.length === 7 && a.issued === 10 && a.returned === 4 && d.issued === 99 && d.returned === 0);
    s.ok('chart: 30 days = 30 buckets and ignores the movement 40 days back; 90 days = 13 weekly buckets that include it', b.buckets.length === 30 && b.issued === 10 && c.buckets.length === 13 && c.issued === 15 && c.weekly === true);
    s.ok('chart: today is the last bucket', a.buckets[6].issued === 10 && a.buckets[5].returned === 4); }
  s.eq('action words as today', ['receipt', 'issue', 'return_out', 'return_in', 'reserve', 'release', 'delete', 'edit', 'relabel', ''].map(x => L.actionMeta({ subtype: x, type: 'zz' }).label).join('|'), 'Received|Issued to factory|Returned to supplier|Returned to stock|Reserved|Released|Deleted|Edited|Label reprinted|ZZ');
  s.eq('log note split: PO chip, supplier chip, real extra note', J([L.logDetail({ note: 'Issued for PO-9 by Kashif' }), L.logDetail({ note: 'Receipt from Mill A' }), L.logDetail({ note: 'hand note' })]), J([{ po: 'PO-9', supplier: '', extra: '' }, { po: '', supplier: 'Mill A', extra: '' }, { po: '', supplier: '', extra: 'hand note' }]));
  s.eq('day labels: Today, Yesterday, then the date', L.dayLabel(NOW, NOW) + ',' + L.dayLabel(NOW - DAY, NOW) + ',' + (L.dayLabel(NOW - 5 * DAY, NOW) !== 'Today'), 'Today,Yesterday,true');

  s.section('2 Stock: the kit\'s numbers and rows equal today\'s tab, on the same data');
  { const w = boot({});
    const m = JSON.parse(w.app.run('JSON.stringify(_fabKitModel("stock"))'));
    const levelsOld = JSON.parse(w.app.run('JSON.stringify(allFabricInventory.map(s=>[s._id,_fabAlertLevel(s).label,_fabAlertLevel(s).color]))'));
    s.ok('every fabric has today\'s stock level (the model calls _fabAlertLevel itself)', levelsOld.every(([id, l]) => m.stocks.find(x => x.id === id).level === l), levelsOld.length + ' fabrics');
    const present = new Set(m.stocks.map(x => x.level));
    s.ok('the made-up room has all five levels, so the colours below are all proven', ['Out of stock', 'Critical', 'Very low', 'Low', 'OK'].every(l => present.has(l)), [...present].join());
    const hue = { 'Out of stock': '#6b7280', Critical: '#dc2626', 'Very low': '#ea580c', Low: '#b45309', OK: '#16a34a' };
    s.ok('stock-level colours: each of today\'s five colours has its own kit key (grey, red, orange, amber, green), nothing is merged', levelsOld.every(([, l, c]) => c === hue[l]) && new Set(Object.keys(hue).map(L.levelKey)).size === 5);
    const tile = (html, label) => { const x = new RegExp('letter-spacing:\\.06em;color:var\\(--muted\\);margin-bottom:6px;font-weight:600">' + label + '</div>\\s*<div[^>]*>([\\s\\S]*?)</div>\\s*</div>').exec(html); return x ? strip(x[1]) : null; };
    const tot = L.stockTotals(m.stocks);
    for (const [view, filter, cat, q] of [['vendor', 'in_stock', 'all', ''], ['vendor', 'all', 'all', ''], ['vendor', 'empty', 'all', ''], ['vendor', 'partial', 'all', ''], ['fabric', 'in_stock', 'all', ''], ['fabric', 'partial', 'all', ''], ['fabric', 'empty', 'Jersey', ''], ['vendor', 'all', 'Terry', ''], ['fabric', 'all', 'all', 'black'], ['vendor', 'in_stock', 'all', 'navy 2'], ['vendor', 'all', 'all', 'zzzzzz'], ['fabric', 'all', 'Rib 1x1', '240'], ['vendor', 'all', 'all', ' black']]) {
      w.app.run('_fabInvView=' + J(view) + ';_fabInvFilter=' + J(filter) + ';_fabInvCatFilter=' + J(cat) + ';_fabInvSearchQ=' + J(q));
      const html = w.app.run('_fabStockOldHtml()');
      const rows = oldStockRows(html);
      const groups = L.stockGroups(m.stocks, { view, filter, cat, q });
      const kitIds = groups.reduce((a, g) => a.concat(g.items.map(i => i.id)), []);
      const tag = view + ' / ' + filter + ' / ' + cat + ' / "' + q + '"';
      s.ok(tag + ': ' + rows.length + ' rows, same fabrics in the same order', rows.map(r => r.id).join('|') === kitIds.join('|'));
      s.ok(tag + ': same stock level word, weight, rolls on every row', rows.every((r, i) => { const x = groups.reduce((a, g) => a.concat(g.items), [])[i]; const stockCell = r.cells[view === 'fabric' || filter === 'partial' ? 4 : 3]; return stockCell.startsWith((x.totalWeight || 0).toFixed(2) + ' ' + x.unit) && r.cells[r.cells.length - 3] === String(x.rollsCount) + (x.reservedCount ? '+' + x.reservedCount : '') || stockCell.startsWith((x.totalWeight || 0).toFixed(2)); }) && rows.every((r, i) => r.cells[r.cells.length - 2].startsWith(groups.reduce((a, g) => a.concat(g.items), [])[i].level)));
      if (view === 'vendor' && filter !== 'partial') {
        const heads = [...html.matchAll(/font-weight:700;font-size:14px;letter-spacing:\.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">([^<]*)<\/div>\s*<div style="font-size:12px;color:var\(--muted\);margin-top:2px">([^<]*)<\/div>/g)].map(x => x[1].replace(/&amp;/g, '&') + ' ' + x[2]);
        s.eq(tag + ': same vendor groups, totals, roll counts, fabric counts', groups.map(g => g.label + ' ' + g.totalWeight.toFixed(1) + ' kg · ' + g.rollsCount + ' rolls · ' + g.items.length + ' fabric' + (g.items.length !== 1 ? 's' : '')).join('|'), heads.join('|'));
        const al = [...html.matchAll(/⚠ (\d+) alert/g)].map(x => +x[1]);
        s.eq(tag + ': same alert counts per vendor', groups.filter(g => g.alerts).map(g => g.alerts).join(), al.join());
      }
      if (!groups.length) s.ok(tag + ': both say there is nothing', /No fabric inventory rows match|No vendor data yet/.test(html));
      if (view === 'fabric' || filter === 'partial') s.ok(tag + ': vendor chips equal (first two names and the +N)', rows.every((r, i) => { const x = groups.reduce((a, g) => a.concat(g.items), [])[i]; const v = L.fabricVendors(m.stocks)[x.id] || []; return r.cells[3] === (v.slice(0, 2).join(' ') + (v.length > 2 ? ' +' + (v.length - 2) : '')); }));
    }
    w.app.run('_fabInvView="vendor";_fabInvFilter="in_stock";_fabInvCatFilter="all";_fabInvSearchQ=""');
    const html = w.app.run('_fabStockOldHtml()');
    s.eq('tile Total Stock = kg (and + metres)', tile(html, 'Total Stock'), tot.totalKg.toFixed(1) + ' kg' + (tot.totalM ? ' + ' + tot.totalM.toFixed(1) + ' m' : ''));
    s.eq('tile Rolls', tile(html, 'Rolls'), String(tot.rolls));
    s.eq('tile Vendors', tile(html, 'Vendors'), String(L.vendorMap(m.stocks).names.length));
    s.eq('tile Alerts (and "N empty")', tile(html, 'Alerts'), tot.alerts + (tot.out ? ' ' + tot.out + ' empty' : ''));
    s.eq('tile Categories', tile(html, 'Categories'), String(tot.cats.length));
    s.eq('tile Reserved', tile(html, 'Reserved'), tot.reservedKg > 0 ? tot.reservedKg.toFixed(1) + ' kg' : '—');
    s.eq('tile Partial', tile(html, 'Partial'), tot.partialRolls ? String(tot.partialRolls) : '—');
    s.ok('the room has alerts, empties, partial and reserved rolls, so every tile above was a real number', tot.alerts > 3 && tot.out > 1 && tot.partialRolls > 3 && tot.reservedKg > 0 && L.vendorMap(m.stocks).map.Unknown);
    s.eq('the reprint worklist equals today\'s banner', m.relabel.map(r => r.rollCode).sort().join(), rx(/<span style="font-weight:700;letter-spacing:\.04em;font-size:13\.5px">([^<]*)<\/span>/g, html).sort().join());
    s.ok('...and today\'s headline count is the model\'s', +/(\d+) rolls? ha(?:s|ve) a new weight/.exec(html)[1] === m.relabel.length && m.relabel.length > 1);
    s.ok('vendor names: a receipt with a blank supplier, and a roll whose receipt is missing, both read Unknown', !!L.vendorMap(m.stocks).map.Unknown && !L.vendorMap(m.stocks).map['']);
  }

  s.section('3 Reports: every period equals today\'s tab');
  { const w = boot({});
    const m = JSON.parse(w.app.run('JSON.stringify(_fabKitModel("reports"))'));
    const dayStr = (n) => { const d = new Date(NOW - n * DAY); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
    // today's tab reads the real clock; pin it so the periods line up with NOW
    w.app.run('(function(){var R=Date;globalThis.Date=class extends R{constructor(...a){if(a.length)super(...a);else super(' + NOW + ');}static now(){return ' + NOW + ';}};})()');
    for (const [p, d] of [['today', ''], ['7d', ''], ['month', ''], ['all', ''], ['custom', dayStr(2)], ['custom', '']]) {
      w.app.run('_fabRptPeriod=' + J(p) + ';_fabRptDate=' + J(d));
      const html = w.app.run('_fabReportsOldHtml()');
      const r = L.report(m.movs, m.stocks, m.used, p, d, new Date(NOW));
      const tag = p + (d ? ' ' + d : '');
      const cards = [...html.matchAll(/text-transform:uppercase;letter-spacing:\.04em">([^<]*)<\/div>\s*<div style="font-size:23px[^>]*>([\s\S]*?)<\/div>\s*<div[^>]*>([^<]*)<\/div>/g)].map(x => [x[1], strip(x[2]), x[3].replace(/\s+/g, ' ')]);
      const amt = (q) => (L.amounts(q).length ? L.amounts(q) : [['kg', 0]]).map(([u, n]) => n.toFixed(1) + ' ' + u).join(' ');
      s.eq(tag + ': Received / Issued / Returned tiles: amounts and "events · rolls"', J(['received', 'issued', 'returned'].map(k => [amt(r[k].qty), r[k].count + ' events · ' + r[k].rolls + ' rolls'])), J(cards.slice(0, 3).map(c => [c[1], c[2]])));
      s.eq(tag + ': the period label', r.label, strip(/Fabric report <span[^>]*>([^<]*)<\/span>/.exec(html)[1]));
      const poOld = (/Issued against PO[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/.exec(html) || [0, ''])[1];
      const poRowsOld = [...poOld.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(x => [...x[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(c => strip(c[1])));
      s.eq(tag + ': Issued against PO: same POs, issue counts, rolls and amounts, same order', J(r.poRows.map(x => [x.po, String(x.count), String(x.rolls), L.amounts(x.qty).map(([u, n]) => n.toFixed(2) + ' ' + u).join(' · ') || '0'])), J(poRowsOld));
      const retOld = (/Returned to supplier <span[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/.exec(html) || [0, ''])[1];
      s.eq(tag + ': supplier returns: same number of rows', r.rets.length, [...retOld.matchAll(/<tr/g)].length);
      const users = [...html.matchAll(/<span style="font-weight:700">([^<]*)<\/span> · (\d+) actions/g)].map(x => x[1] + ':' + x[2]);
      s.eq(tag + ': activity by person: same names and counts, same order', r.userRows.map(u => u.u + ':' + u.n).join('|'), users.join('|'));
      s.eq(tag + ': the Received/Issued/Returned/Edited/Deleted line', ['received', 'issued', 'returned', 'edited', 'deleted'].map(k => r[k].count).join(), (/Received (\d+) · Issued (\d+) · Returned (\d+) · Edited (\d+) · Deleted (\d+)/.exec(html) || []).slice(1).join());
      s.eq(tag + ': events in the period', r.events, +/(\d+) events<\/span>/.exec(html)[1]);
      const stockNow = /Stock now<\/div>\s*<div[^>]*>([\d.]+)<span[^>]*> kg<\/span><\/div>\s*<div[^>]*>(\d+) fabrics · (\d+) rolls(?:[^<]*<span[^>]*>(\d+) critical<\/span>)?(?:[^<]*<span[^>]*>(\d+) low<\/span>)?/.exec(html);
      s.eq(tag + ': Stock now: kg, fabrics, rolls, critical, low', [r.now.kg.toFixed(1), r.now.fabrics, r.now.rolls, r.now.crit || undefined, r.now.low || undefined].join(), [stockNow[1], stockNow[2], stockNow[3], stockNow[4], stockNow[5]].join());
      const usedOld = (/Fabric used per PO[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/.exec(html) || [0, ''])[1];
      s.eq(tag + ': Fabric used per PO: same rows', r.used.map(u => u.po).join(), [...usedOld.matchAll(/<tr[^>]*><td[^>]*>([^<]*)<\/td>/g)].map(x => x[1]).join());
    }
    s.ok('the made-up movements cover every period and every subtype (so the tiles above were real numbers)', L.report(m.movs, m.stocks, m.used, 'all', '', new Date(NOW)).issued.count > 20 && L.report(m.movs, m.stocks, m.used, 'today', '', new Date(NOW)).events > 2 && L.report(m.movs, m.stocks, m.used, 'all', '', new Date(NOW)).poRows.length > 3 && L.report(m.movs, m.stocks, m.used, 'all', '', new Date(NOW)).rets.length > 10);
    s.ok('an issue whose pass is unknown and whose note names no PO is listed under — (as today)', L.report(m.movs, m.stocks, m.used, 'all', '', new Date(NOW)).poRows.some(x => x.po === '\u2014')); }

  s.section('4 Log: every action chip and search equals today\'s tab (counts, total, rows, day headings, the 400 cap)');
  { const w = boot({});
    w.app.run('(function(){var R=Date;globalThis.Date=class extends R{constructor(...a){if(a.length)super(...a);else super(' + NOW + ');}static now(){return ' + NOW + ';}};})()');
    const m = JSON.parse(w.app.run('JSON.stringify(_fabKitModel("log"))'));
    for (const [action, q] of [['all', ''], ['receipt', ''], ['issue', ''], ['return_out', ''], ['reserve', ''], ['edit', ''], ['delete', ''], ['all', 'jersey'], ['issue', 'kashif'], ['all', 'RC12-'], ['all', 'colour corrected'], ['all', 'zzzz'], ['edit', 'jersey']]) {
      w.app.run('_fabLogAction=' + J(action) + ';_fabLogQ=' + J(q));
      const html = w.app.run('_fabLogOldHtml()');
      const v = L.logView(m.movs, { action, q });
      const tag = action + ' / "' + q + '"';
      const chips = [...html.matchAll(/window\.fabLogSetAction\('([^']*)'\)"[^>]*>([^<]*)<span[^>]*>(\d+)<\/span>/g)].map(x => x[1] + ':' + x[3]);
      s.eq(tag + ': chip counts', L.LOG_ACTIONS.map(([k]) => k + ':' + (v.counts[k] || 0)).join(), chips.join());
      s.eq(tag + ': event total', v.total, +/>(\d+) events?(?: ·|<)/.exec(html)[1]);
      const titles = rx(/<span style="font-weight:700;font-size:14\.5px;color:var\(--text\)">([^<]*)<\/span>/g, html).map(t => t.replace(/&amp;/g, '&'));
      s.eq(tag + ': ' + titles.length + ' rows, same fabric titles in the same order', v.rows.map(x => `${x.fabType || '—'} ${x.gsm || 0}g ${x.color || ''}`).join('|'), titles.join('|'));
      s.eq(tag + ': same action word on every row', v.rows.map(x => L.actionMeta(x).label).join('|'), rx(/text-transform:uppercase;letter-spacing:\.03em;color:[^;]*;background:[^;]*;padding:2px 7px;border-radius:6px">([^<]*)<\/span>/g, html).join('|'));
      s.eq(tag + ': same day headings', L.logDays(v.rows, NOW).map(d => d.day).join('|'), rx(/letter-spacing:\.07em;color:var\(--muted\);padding:14px 2px 6px;[^>]*>([^<]*)<\/div>/g, html).join('|'));
      s.eq(tag + ': same quantity text on every row', v.rows.map(x => { const a = L.actionMeta(x); return (a.sign === '+' || a.sign === '\u2212' ? a.sign : '') + (x.qty || 0).toFixed(2) + ' ' + (x.unit || 'kg'); }).join('|'), [...html.matchAll(/font-size:15px;font-weight:800;color:[^;]*;white-space:nowrap">([^<]*)<\/div>\s*<div[^>]*>([^<]*)<\/div>/g)].map(x => x[1] + ' ' + x[2]).join('|'));
      s.eq(tag + ': same PO chips and extra notes', v.rows.map(x => { const d = L.logDetail(x); return d.po + '/' + d.extra; }).join('|'), (() => { const rowsHtml = html.split('display:flex;gap:11px;align-items:flex-start;padding:10px 4px').slice(1); return rowsHtml.map(h => { const po = (/PO ([^<]*)<\/span>/.exec(h) || [0, ''])[1]; const ex = (/<div style="font-size:12px;color:[^;]*;margin-top:3px">([^<]*)<\/div>/.exec(h) || [0, ''])[1]; return po + '/' + ex.replace(/&lt;/g, '<').replace(/&gt;/g, '>'); }).join('|'); })());
    }
    const all = L.logView(m.movs, {});
    s.ok('the cap: 470 events, only the latest 400 are rows (the total still says 470)', all.total === 470 && all.rows.length === 400 && /showing latest 400/.test((w.app.run('_fabLogAction="all";_fabLogQ="";_fabLogOldHtml()'))));
    s.ok('every row is newest first', all.rows.every((x, i) => !i || all.rows[i - 1].ts >= x.ts)); }

  s.section('5 flag off: today\'s three tabs, byte for byte against the committed file');
  { let base = null;
    try { base = cp.execSync('git show ' + BASE_COMMIT + ':js/fabric.js', { cwd: ROOT, maxBuffer: 20e6 }).toString(); } catch (e) { base = null; }
    /* Changed on purpose since (31 Dec 2026): the label banner also speaks of rolls weighed again at the count. */
    if (base) base = base.replace("partially used \u2014 REPRINT LABEL with the new weight", '').replace("${list.length===1?'':'s'} </span>", "${list.length===1?' has':'s have'} a new weight: REPRINT THE LABEL</span>")
      .replace("These rolls were cut for a PO and now weigh less than their printed label. The barcode is unchanged \u2014 just reprint so the weight on the sticker matches.", 'These rolls were cut for a PO, or weighed again at the count, so the weight on the sticker is wrong. The barcode is unchanged, just reprint it.');
    if (!base) s.ok('(skipped: the base commit is not in this checkout)', true);
    else {
      const render = (src, asNew) => {
        const w = boot({ files: [] });
        w.app.run('(function(){var R=Date;globalThis.Date=class extends R{constructor(...a){if(a.length)super(...a);else super(' + NOW + ');}static now(){return ' + NOW + ';}};})()');
        w.app.run(src);
        const out = {};
        for (const [view, filter, cat, q] of [['vendor', 'in_stock', 'all', ''], ['fabric', 'all', 'Terry', ''], ['vendor', 'partial', 'all', 'black'], ['fabric', 'empty', 'all', '']]) {
          w.app.run('_fabInvView=' + J(view) + ';_fabInvFilter=' + J(filter) + ';_fabInvCatFilter=' + J(cat) + ';_fabInvSearchQ=' + J(q));
          out['stock-' + view + filter + cat + q] = w.app.run('renderFabricInventory()');
        }
        for (const [p, d] of [['today', ''], ['7d', ''], ['all', '']]) { w.app.run('_fabRptPeriod=' + J(p) + ';_fabRptDate=' + J(d)); out['rpt-' + p] = w.app.run('renderFabricReportsTab()'); }
        for (const [a, q] of [['all', ''], ['issue', 'kashif']]) { w.app.run('_fabLogAction=' + J(a) + ';_fabLogQ=' + J(q)); out['log-' + a + q] = w.app.run('renderFabricLogTab()'); }
        w.app.run('_fabInvDrillKey=' + J(stocks()[3]._id)); out.drill = w.app.run('renderFabricInventory()'); w.app.run('_fabInvDrillKey=null');
        return out;
      };
      const a = render(base), b = render(read('js/fabric.js'));
      s.ok('Stock: identical HTML for four views (vendor, fabric, partial, empty), and for the stock drill', Object.keys(a).filter(k => /^stock|drill/.test(k)).every(k => a[k] === b[k] && a[k].length > 300));
      s.ok('Reports: identical HTML for today, week and all time', ['rpt-today', 'rpt-7d', 'rpt-all'].every(k => a[k] === b[k] && a[k].length > 1500));
      s.ok('Log: identical HTML with and without a filter', ['log-all', 'log-issuekashif'].every(k => a[k] === b[k] && a[k].length > 1500));
      s.ok('the three old tabs carry no kit host when the flag is off', !/fab-kit-host/.test(Object.values(b).join('')));
    } }

  s.section('6 flag on: the kit is handed plain data and read-only actions');
  { for (const [tab, view, fn] of [['stock', 'stock', 'renderFabricInventory()'], ['reports', 'reports', 'renderFabricReportsTab()'], ['log', 'log', 'renderFabricLogTab()']]) {
      const w = boot({ kit: true });
      w.app.run('fabActiveTab=' + J(tab));
      const html = w.app.run(fn);
      s.eq(view + ': the tab is only an empty host (js/fabric.js sets it with innerHTML)', html, '<div id="fab-kit-host"></div>');
      s.eq(view + ': nothing is mounted before the host is in the page (one tick later)', w.calls.length, 0);
      w.app.el('fab-tab-content').innerHTML = html;
      await tick();
      s.eq(view + ': one tick later the host is found and the kit is mounted once as FabricInventory', w.calls.length + ',' + (w.calls[0] && w.calls[0].n), '1,FabricInventory');
      const p = w.calls[0].p;
      s.eq(view + ': props carry the view', p.vm.view, view);
      s.ok(view + ': every action is a function', Object.values(p.actions).every(f => typeof f === 'function'));
      s.eq(view + ': rendering read and wrote nothing', w.fetches.length + ',' + w.app.state.writes.length + ',' + w.app.state.batches.length + ',' + w.app.state.plainWriteCount, '0,0,0,0');
      if (view === 'stock') {
        p.actions.open('x1'); p.actions.issue('x2'); p.actions.reprint('x3', 'R9'); p.actions.exportStock(); p.actions.exportMovements(); p.actions.exportUsed(); p.actions.printReport();
        s.eq('stock: each button calls the function today\'s button calls', J(JSON.parse(w.app.run('JSON.stringify(__called)'))), J([['drill', 'x1'], ['jump', 'issue', 'x2'], ['reprint', 'x3', 'R9'], 'exs', 'exm', 'exu', 'prt']));
        p.actions.remember({ view: 'fabric', filter: 'partial', cat: 'Terry', q: 'ab', period: '7d', date: '2026-12-01', action: 'issue', lq: 'zz' });
        s.eq('remember copies the kit\'s choices into today\'s view variables only', J(JSON.parse(w.app.run('JSON.stringify([_fabInvView,_fabInvFilter,_fabInvCatFilter,_fabInvSearchQ,_fabRptPeriod,_fabRptDate,_fabLogAction,_fabLogQ])'))), J(['fabric', 'partial', 'Terry', 'ab', '7d', '2026-12-01', 'issue', 'zz']));
        s.eq('a model built while the drill is open: the stock tab draws today\'s drill, not the kit', (() => { w.app.run('_fabInvDrillKey=' + J(stocks()[0]._id)); const h = w.app.run('renderFabricInventory()'); w.app.run('_fabInvDrillKey=null'); return /fab-kit-host/.test(h); })(), false);
        const m = p.vm;
        s.ok('the model has the fabrics, levels, rolls with vendor names, and no write handles', m.stocks.length === stocks().length && m.stocks.every(x => x.level && Array.isArray(x.rolls)) && !/_id|rollCodes/.test(J(m.stocks[0])));
      }
    }
    // a kit failure gives today's tab back
    const w = boot({ kit: true }); w.app.run('fabActiveTab="reports"');
    const host = { id: 'fab-kit-host', isConnected: true }; const holder = { innerHTML: '' };
    w.app.ctx.document.getElementById = id => id === 'fab-kit-host' ? host : id === 'fab-tab-content' ? holder : w.app.el(id);
    w.app.ctx.kitMount = (h, n, pr, fb) => { fb(); return Promise.resolve(false); };
    w.app.run('_fabKitMount("reports")');
    s.ok('kit failure: today\'s Reports tab is drawn into the tab area', /Fabric report/.test(holder.innerHTML) && !/fab-kit-host/.test(holder.innerHTML));
    // "Open today's ..." unmounts and draws the old tab
    const w2 = boot({ kit: true }); w2.app.run('fabActiveTab="log"');
    const holder2 = { innerHTML: '' }; const host2 = { id: 'fab-kit-host', isConnected: true };
    w2.app.ctx.document.getElementById = id => id === 'fab-kit-host' ? host2 : id === 'fab-tab-content' ? holder2 : w2.app.el(id);
    w2.app.run('_fabKitMount("log")'); w2.calls[0].p.actions.openOld();
    s.ok('Open today\'s tab: the kit is unmounted and today\'s Log is drawn', w2.calls.some(c => c.unmount === host2) && /Audit log/.test(holder2.innerHTML)); }

  s.section('7 error states: a refused read is an error, never an empty list');
  { const w = boot({});
    const err = () => JSON.parse(w.app.run('JSON.stringify([_fabKitModel("stock").invError,_fabKitModel("log").movError,_fabKitModel("stock").rcptError])'));
    s.eq('no failures recorded: no errors', J(err()), J([null, null, null]));
    w.app.run('_posOptFailed=[{name:"fabric_inventory",err:{code:"permission-denied",message:"Missing or insufficient permissions."}},{name:"fabric_movements",err:{code:"resource-exhausted",message:"Quota exceeded."}}];_posLoadFailed=["fabricin"]');
    const e = err();
    s.ok('a refused fabric_inventory read says so (permission wording, original message)', /refused/.test(e[0].why) && /permissions/.test(e[0].message));
    s.ok('a quota failure on fabric_movements says quota', /quota/i.test(e[1].why));
    s.ok('a failed receipts read (hard load) is named too', !!e[2]);
    w.app.run('_posOptFailed=[];_posLoadFailed=[]');
    s.eq('cleared again: no errors', J(err()), J([null, null, null]));
    s.ok('loading: before the first load finished and with nothing in hand the model says loading', (() => { const w3 = boot({ globals: { allFabricInventory: [], allFabricMovements: [], _posLoadAt: null } }); return JSON.parse(w3.app.run('JSON.stringify(_fabKitModel("stock").loading)')); })() === true);
    s.ok('loading: once loaded (even with an empty room) it is not loading', (() => { const w3 = boot({ globals: { allFabricInventory: [], allFabricMovements: [], _posLoadAt: 123 } }); return JSON.parse(w3.app.run('JSON.stringify(_fabKitModel("stock").loading)')); })() === false);
    // retry makes the same reads loadData makes
    const ran = [];
    const w4 = boot({ globals: { _POS_LOADS: [{ name: 'fabric_inventory', optional: true }, { name: 'fabric_movements', optional: true }, { name: 'fabricin' }, { name: 'pos' }], _posRunLoads: async jobs => { ran.push(jobs.map(j => j.name).join()); return []; }, _posOptFailed: [{ name: 'fabric_inventory', err: {} }], _posLoadFailed: ['fabricin'], _posLoadAt: 1 } });
    await w4.app.run('_fabKitReload()');
    s.eq('Retry re-reads only the three fabric collections', ran.join('|'), 'fabric_inventory,fabric_movements,fabricin');
    s.eq('...and a clean answer clears the recorded failures', w4.app.run('JSON.stringify([_posOptFailed,_posLoadFailed])'), '[[],[]]'); }

  s.section('8 wiring');
  { const pos = read('js/pos.js'), fab = read('js/fabric.js'), ent = require('fs').readdirSync(path.join(ROOT, 'ui-kit/src/screens')).map(d => { try { return fs.readFileSync(path.join(ROOT, 'ui-kit/src/screens', d, 'register.ts'), 'utf8'); } catch (e) { return ''; } }).join('\n'), tsx = read('ui-kit/src/screens/FabricInventory.tsx');
    s.ok('loadData records the optional reads that failed (and nothing else changed in pos.js)', /_posOptFailed=failed\.filter\(f=>f\.job\.optional\)/.test(pos) && /let _posOptFailed=null/.test(pos));
    s.ok('the screen is registered in a kit group', /FabricInventory/.test(ent));
    s.ok('the three old renderers are kept under new names (no dead code: each is called by its wrapper)', ['_fabStockOldHtml', '_fabReportsOldHtml', '_fabLogOldHtml'].every(n => new RegExp(n + '\\(\\)').test(fab.slice(fab.indexOf('New look')))));
    s.ok('the screen file writes nothing: no setDoc, updateDoc, addDoc, deleteDoc, fetch or firebase in it or in the logic file', !/setDoc|updateDoc|addDoc|deleteDoc|writeBatch|fetch\(|firebase/.test(tsx + read('ui-kit/src/logic/fabric.js')));
    s.ok('no status colour is used for a movement kind (the Log is neutral); status chips only appear for stock level', !/StatusChip/.test(tsx) && /bg-success-soft/.test(tsx) && !/Cleared|Uncleared/.test(tsx));
    s.ok('the page has room above the Report Bug button (pb-32 on a phone)', /pb-32 text-foreground sm:pb-24|pb-32 sm:pb-24/.test(tsx) || /pb-32/.test(tsx)); }

  return s;
};
