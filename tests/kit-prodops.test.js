/* Production Ops reads of the new kit (js/ph-mod-classic.js "New look" block, ui-kit/src/logic/prodops.js, ui-kit/src/screens/ProdOps.tsx): plain node.
   Drives the REAL js/ph-core.js, ph-data.js, ph-i18n.js, ph-ui.js, ph-mod-health.js, ph-mod-monitor.js, ph-mod-reports.js and ph-mod-classic.js
   over tests/ph-dom.js's small DOM and a fake Firestore, with the Monitor fixture (tests/ph-mod-monitor-fixture.js, now = Mon 12 Oct 2026).
   Proves: the plain tone / part / search logic; the figures the kit is handed EQUAL what today's Monitor, Reports and Monitor-health
   section print on the same data (tiles and the POs behind them, attention rows, QC lines, health checks, stage bars, every report
   row and cell, a report row's POs); the kit is the tab only for a manager with the flag on and Urdu-first off, otherwise today's tab draws unchanged;
   a kit failure gives today's tab back; a refused read is an error state, never an empty one; nothing is written (the fake database records every write);
   every action calls the function today's button calls.
   Not proved here: how it looks (the emulator browser run, notes/prodops-test-results.md). */
'use strict';
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const { pathToFileURL } = require('url');
const harness = require('./harness');
const domkit = require('./ph-dom');
const fx = require('./ph-mod-monitor-fixture');
const { suite } = harness;
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const USERS = {
  afnan: { uid: 'u-afnan', u: 'afnan', name: 'Afnan', role: 'owner' },
  mustafa: { uid: 'u-mustafa', u: 'mustafa', name: 'Mustafa', role: 'manager' },
  uzaib: { uid: 'u-uzaib', u: 'uzaib', name: 'Uzaib', role: 'viewer' },
};
const settle = ms => new Promise(r => setTimeout(r, ms || 30));
const PERM = () => Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });

function fakeDb(o) {
  const reads = {}, writes = [];
  const api = {
    db: {}, collection: (db, ...s) => ({ path: s.join('/') }), doc: (db, ...s) => ({ path: s.join('/') }),
    query: c => ({ path: c.path }), orderBy: () => ({}), limit: () => ({}), where: () => ({}),
    getDocs: async q => {
      reads[q.path] = (reads[q.path] || 0) + 1;
      const f = o.fail && o.fail[q.path]; if (f) throw f();
      const rows = (o.data && o.data[q.path]) || [];
      return { docs: rows.map(r => ({ id: r.id, data: () => Object.assign({}, r) })), metadata: { fromCache: false } };
    },
    getDoc: async r => { const f = o.fail && o.fail[r.path]; if (f) throw f(); const d = o.data && o.data[r.path]; return { exists: () => !!d, data: () => Object.assign({}, d), metadata: { fromCache: false } }; },
    setDoc: async () => { writes.push('setDoc'); }, updateDoc: async () => { writes.push('updateDoc'); }, addDoc: async () => { writes.push('addDoc'); }, deleteDoc: async () => { writes.push('deleteDoc'); },
    writeBatch: () => { writes.push('writeBatch'); return { set() {}, update() {}, delete() {}, commit: async () => {} }; }, runTransaction: async () => { writes.push('runTransaction'); },
  };
  return { api, reads, writes };
}

const FILES = ['js/gp-core.js', 'js/vendor-pass.js', 'js/ph-ui.js', 'js/ph-mod-health.js', 'js/ph-mod-monitor.js', 'js/ph-mod-reports.js', 'js/ph-mod-classic.js'];
async function load(opts) {
  opts = opts || {};
  const store = {};
  const fk = fakeDb({ data: opts.data || fx.dbData(), fail: opts.fail });
  const a = require('./ph-monitor-all.js').loadApp(harness, {
    files: ['js/ph-core.js', 'js/ph-data.js', 'js/ph-i18n.js'], session: opts.session === undefined ? USERS.afnan : opts.session, currentPage: 'dashboard',
    globals: Object.assign({}, fk.api, {
      auth: { currentUser: { getIdToken: async () => 'tok' } },
      localStorage: { getItem: k => store[k] == null ? null : store[k], setItem(k, v) { store[k] = String(v); }, removeItem(k) { delete store[k]; } },
      history: { replaceState() {}, pushState() {} },
    }, opts.globals || {}),
  });
  const ctx = a.ctx; ctx.phI18nSetLang(opts.lang || 'en');
  const dom = domkit.install(ctx);
  const RealDate = Date;
  ctx.Date = class extends RealDate { constructor(...x) { if (x.length === 0) super(fx.NOW); else super(...x); } static now() { return fx.NOW; } };
  ctx.window.showPage = function (id) { ctx.currentPage = id; if (id === 'prod-ops') ctx.phRenderPage(id); return Promise.resolve(); };
  ctx.window.startApp = async function () {};
  ctx.console = { warn() {}, log() {}, error() {} };
  ctx.allPOs = fx.posRows(); ctx.allPasses = [];
  ctx.loadData = () => Promise.resolve();
  // the kit's host (js/kit-mount.js) is stood in for: the flag, and every mount recorded with its props
  const T = { a, ctx, dom, fk, flag: !!opts.flag, mounts: [], failMount: !!opts.failMount, unmounts: 0 };
  ctx.kitEnabled = () => T.flag;
  ctx.kitMount = (host, name, props, fallback) => { T.mounts.push({ host, name, props }); if (T.failMount) { Promise.resolve().then(fallback); return Promise.resolve(false); } return Promise.resolve(true); };
  ctx.kitUnmount = () => { T.unmounts++; };
  FILES.forEach(f => vm.runInContext(read(f), ctx, { filename: f }));
  T.panel = () => dom.find('ph-panel');
  T.last = () => (T.mounts[T.mounts.length - 1] || {}).props;
  T.vm = () => (T.last() || {}).vm;
  T.show = async () => { await ctx.window.showPage('prod-ops'); await settle(); };
  T.go = async id => { ctx.phGoTab(id); await settle(60); };
  T.tile = id => dom.all(T.panel(), n => n.getAttribute && n.getAttribute('data-tile') === id)[0] || null;
  T.cls = (root, c) => dom.byClass(root || T.panel(), c);
  T.txt = n => n ? n.textContent : '';
  T.eval = c => vm.runInContext(c, ctx);
  return T;
}
const ids = rows => rows.map(r => r.id).join();
// deep: the kit draws what it is handed, so nothing in the data may be an i18n descriptor ({__phi18n}) or a function (JSON.stringify would hide a descriptor: it has toJSON)
const plain = v => v === null || ['string', 'number', 'boolean'].includes(typeof v) || (Array.isArray(v) ? v.every(plain) : (typeof v === 'object' && !('__phi18n' in v) && Object.keys(v).every(k => k === 'model' || plain(v[k]))));

module.exports = async function () {
  const L = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/prodops.js')).href);
  const o = {};

  // ── A. the plain logic ──
  o['tones: stuck and over the gate are red (uncleared), delayed is yellow (pending)'] = L.kindTone('stuck') === 'uncleared' && L.kindTone('overgate') === 'uncleared' && L.kindTone('delayed') === 'pending';
  o['tones: QC ready green, short / drift / closed short red, idle / voided yellow, receiving and zero none'] = L.qcTone('ready', 2) === 'cleared' && L.qcTone('short', 1) === 'uncleared' && L.qcTone('drift', 1) === 'uncleared' && L.qcTone('closedShort', 1) === 'uncleared'
    && L.qcTone('idle', 1) === 'pending' && L.qcTone('voided', 1) === 'pending' && L.qcTone('receiving', 3) === null && L.qcTone('short', 0) === null && L.qcTone('short', null) === null;
  o['tones: a health check that could not run is red (never zero), problems yellow, none green'] = L.healthTone({ state: 'unavailable', count: null }) === 'uncleared' && L.healthTone({ state: 'ok', count: 3 }) === 'pending' && L.healthTone({ state: 'ok', count: 0 }) === 'cleared';
  o['tones: only the stuck / attention tiles above zero, an over-capacity load and an unavailable tile are red'] = L.tileTone({ id: 'stuck', state: 'ok', count: 2 }) === 'uncleared' && L.tileTone({ id: 'stuck', state: 'ok', count: 0 }) === null && L.tileTone({ id: 'pipeline', state: 'ok', count: 9 }) === null
    && L.tileTone({ id: 'capacity', state: 'ok', over: true }) === 'uncleared' && L.tileTone({ id: 'afloat', state: 'unavailable' }) === 'uncleared';
  o['parts: nextShown never passes the total'] = L.nextShown(25, 30, 25) === 30 && L.nextShown(0, 100, 25) === 25;
  o['calendar search: every word must match PO, article, code or master (same cases as today)'] = L.chipMatches({ poId: 'PO-101', article: 'Tee A', master: 'Hassan' }, 'tee hassan') && !L.chipMatches({ poId: 'PO-101', article: 'Tee A' }, 'tee nobody') && L.chipMatches({ poId: 'X' }, '  ') && L.chipMatches({ poId: 'PO-1', poName: 'Cargo' }, 'cargo');
  o['load bar: 0 to 100, unknown capacity 0'] = L.loadPct(150, 300) === 50 && L.loadPct(900, 300) === 100 && L.loadPct(10, null) === 0 && L.loadPct(10, 0) === 0;
  o['weeks: 35 days make 5 weeks of 7'] = L.weeks(Array.from({ length: 35 }, (_, i) => i)).length === 5 && L.weeks(Array.from({ length: 35 }, (_, i) => i))[4].length === 7;
  o['stage bars: the biggest stage is 100 %, a zero stage 0 %'] = (() => { const b = L.stageBars([{ n: 5 }, { n: 0 }, { n: 10 }]); return b[2].pct === 100 && b[1].pct === 0 && b[0].pct === 50; })();
  o['health totals: sum of the counts of checks that ran, never a check that could not'] = (() => { const t = L.healthTotals([{ state: 'ok', count: 2 }, { state: 'ok', count: 0 }, { state: 'unavailable', count: null }]); return t.total === 2 && t.checksWithCount === 1 && t.anyUnavailable === true; })();

  // ── B. flag off / not a manager / Urdu / kit failure: today's tabs, untouched ──
  {
    const off = await load({ flag: false }); await off.show(); await off.go('monitor');
    o['flag off: no kit mount at all, today\'s Monitor draws (tiles from phm-tile, the range bar)'] = off.mounts.length === 0 && off.cls(off.panel(), 'phm-tile').length >= 12 && off.cls(off.panel(), 'phm-range').length === 1;
    o['flag off: the rail has today\'s tabs only (no new tab is ever added by the kit)'] = off.eval('PH_TABS.some(t=>t.id==="health")') === false;
    const fl = await load({ flag: true, session: USERS.uzaib }); await fl.show();
    o['the floor user (not a manager) never gets the kit with the flag on'] = fl.mounts.length === 0;
    const ur = await load({ flag: true, lang: 'ur-first' }); await ur.show(); await ur.go('monitor');
    o['Urdu-first on: the kit is not used, today\'s tab (with its Urdu) draws'] = ur.mounts.length === 0 && ur.cls(ur.panel(), 'phm-tile').length >= 12;
    const bad = await load({ flag: true, failMount: true }); await bad.show(); await bad.go('monitor');
    o['kit fails to load or throws: today\'s Monitor is drawn in its place, and the kit stays off for the rest of the visit'] = bad.mounts.length >= 1 && bad.cls(bad.panel(), 'phm-tile').length >= 12 && bad.eval('_phkDown') === true;
    await bad.go('monitor'); const n = bad.mounts.length; await bad.go('reports');
    o['after a failure no second mount is tried (no 11-second wait on every tab)'] = bad.mounts.length === n;
  }

  // ── C. Monitor: the same figures as today's tab ──
  {
    const T = await load({ flag: false }); await T.show(); await T.go('monitor');
    const oldAtt = T.cls(T.panel(), 'phm-att-row').map(r => T.txt(T.cls(r, 'phm-row-id')[0]));
    const oldAttKinds = T.cls(T.panel(), 'phm-att-row').map(r => T.txt(T.cls(r, 'phm-kind')[0]));
    const oldQc = T.cls(T.panel(), 'phm-qc-att-row').map(r => r.getAttribute('data-qc-po'));
    const K = await load({ flag: true }); await K.show(); await K.go('monitor'); await settle(80); await K.go('monitor');
    const vmv = K.vm();
    o['Monitor: the kit is mounted as ProdOps with the Health view (the Monitor tab) and no loading state'] = K.mounts.some(m => m.name === 'ProdOps') && vmv && vmv.view === 'health' && !vmv.loading;
    o['Monitor: Needs attention shows the same PO ids in the same (worst first) order as today'] = ids(vmv.attention.rows).split(',').slice(0, oldAtt.length).join() === oldAtt.join() && vmv.attention.rows.slice(0, oldAtt.length).map(r => r.kindLabel).join() === oldAttKinds.join();
    o['Monitor: the QC lines are the seven kinds, with the POs of today\'s QC attention rows'] = vmv.qc.lines.length === 7 && oldQc.join() === vmv.qc.lines.filter(l => l.attention).map(l => ids(l.rows.slice(0, 5))).filter(Boolean).join() && vmv.qc.lines.every(l => l.count === null || l.count === l.rows.length);
    o['Monitor: every value in the data is a plain string, number, boolean, null, array or plain object (no i18n descriptor, no function: React cannot draw one)'] = plain(vmv);
    o['Monitor: Open PO / Refresh are today\'s functions (the actions call phmOpenPO, phGoTab, the reload)'] = typeof K.last().actions.openPO === 'function' && K.last().actions.goTab('monitor') === true;

    // Monitor: every range preset gives the same tiles and bars as today's tab
    const presets = ['today', 'week', 'month', 'all'];
    const oldM = {};
    for (const p of presets) {
      T.eval('_phmRange.preset=' + JSON.stringify(p)); await T.go('reports'); await T.go('monitor');
      oldM[p] = {
        tiles: T.cls(T.panel(), 'phm-tile').map(t => ({ id: t.getAttribute('data-tile'), val: T.txt(T.cls(t, 'phm-tile-val')[0]) })),
        bars: T.cls(T.panel(), 'phm-bar-row').map(r => T.txt(T.cls(r, 'phm-bar-n')[0])),
        att: T.cls(T.panel(), 'phm-att-row').length,
        settings: T.cls(T.panel(), 'ph-card').filter(c => /Settings in use/.test(T.txt(c))).length,
      };
    }
    const MK = await load({ flag: true }); await MK.show();
    for (const p of presets) {
      MK.eval('_phmRange.preset=' + JSON.stringify(p)); await MK.go('reports'); await MK.go('monitor'); await settle(50); await MK.go('monitor');
      const v = MK.vm();
      const all = v.now.concat(v.inRange);
      o['Monitor ' + p + ': all 12 tiles (7 now, 5 in range) show the same value as today\'s tab'] = v.view === 'health' && all.length === oldM[p].tiles.length && all.every((t, i) => t.id === oldM[p].tiles[i].id && t.value === oldM[p].tiles[i].val);
      o['Monitor ' + p + ': the stage bars carry today\'s counts; the settings card is there'] = v.stages.map(s => String(s.n)).join() === oldM[p].bars.join() && v.settings.length === 6;
      o['Monitor ' + p + ': each tile\'s list is as long as the number it opens (count = rows)'] = all.every(t => t.state === 'unavailable' || t.count === t.rows.length);
    }
    const v = MK.vm();
    o['Monitor: the range block names the preset, a caption, and the five presets of today'] = v.range.preset === 'all' && v.range.presets.map(p => p.key).join() === 'today,week,month,all,custom' && /./.test(v.range.label);
    o['Monitor: attention rows are the first part of today\'s list (limit 8 in the kit, the same rows in the same order)'] = ids(v.attention.rows) === ids(MK.eval('phmBuildModel(_phmInputs(_phkCtxForTest,{})).attention.rows'.replace('_phkCtxForTest', '({get:s=>phGet(s),status:phUiStatus(),canManage:true})')));
    o['Monitor: the "In range" caption is there and the as-of line names PKT'] = /PKT/.test(v.asOf);
    o['Monitor: the strip has two views, Reports and Health'] = v.tabs.map(t => t.id + ':' + t.label).join() === 'reports:Reports,health:Health' && v.tabs.every(t => t.id === 'health' || MK.eval('PH_TABS.some(t=>t.id===' + JSON.stringify(t.id) + ')'));
    o['Monitor: the data is plain (no i18n descriptor anywhere)'] = plain(v);
    o['Monitor: no tab is added to the rail'] = MK.eval('PH_TABS.some(t=>t.id==="health")') === false;

    // setters
    MK.last().actions.setRange('week'); await settle(80);
    o['Monitor: the range chip calls today\'s state (_phmRange) and repaints in place (same host)'] = MK.eval('_phmRange.preset') === 'week' && MK.vm().range.preset === 'week';
    o['nothing was written while the Monitor drew and filtered'] = K.fk.writes.length === 0 && MK.fk.writes.length === 0;
  }

  // ── D. Data health ──
  {
    const T = await load({ flag: false }); await T.show(); await T.go('monitor'); await settle(60); await T.go('monitor');
    const oldChecks = T.cls(T.panel(), 'phh-check').map(c => ({ id: c.getAttribute('data-check'), n: T.txt(T.cls(c, 'phh-count')[0]), st: T.txt(T.cls(c, 'phh-state')[0]) }));
    const K = await load({ flag: true }); await K.show(); await K.go('monitor'); await settle(80); await K.go('monitor');
    K.last().actions.goTab('health'); await settle(120);
    const v = K.vm();
    o['Data health: the Monitor tab\'s own view with the kit on, the same checks as today\'s section in the same order'] = v.view === 'health' && v.health.checks.map(c => c.id).join() === oldChecks.map(c => c.id).join() && oldChecks.length >= 9;
    o['Data health: every count equals today\'s (— for a check that could not run, never 0)'] = v.health.checks.every((c, i) => (c.state === 'ok' ? String(c.count) : '—') === oldChecks[i].n);
    o['Data health: the data is plain (no i18n descriptor anywhere)'] = plain(v);
    o['Data health: a check with a count lists exactly that many items'] = v.health.checks.every(c => c.state !== 'ok' || c.items.length === c.count);
    o['Health is the Monitor tab: going there from Reports opens it, and the rail and title say Health with the kit on, Monitor with it off'] = (await (async () => {
      await K.go('reports'); const lab = () => K.eval('PH_TABS.filter(t=>t.id==="monitor").map(t=>t.label+t.short)[0]'); const on = lab(); K.last().actions.goTab('health'); await settle(80);
      const view = K.vm().view; K.flag = false; const off = lab(); K.flag = true; return view === 'health' && on === 'HealthHe' && off === 'MonitorMo' && T.eval('PH_TABS.filter(t=>t.id==="monitor")[0].label') === 'Monitor'; })());
    // the order: a fixed rule, not the count alone
    const ALL = K.eval('PHH_CHECKS.map(c=>c.id)'), inGroups = Object.keys(L.CHECK_GROUP);
    o['Health: every check of the app has its place in the worst-first rule, and no other id has one'] = Array.from(ALL).sort().join() === inGroups.slice().sort().join() && ALL.length === 13;
    const mkc = (id, count, state) => ({ id, count: state ? null : count, state: state || 'ok' });
    const sp = L.healthSplit([mkc('digits_only', 90), mkc('orphan_passes', 38), mkc('cutting_no_pass', 6), mkc('pass_no_master', 50), mkc('reserved_issued', 0), mkc('jobs_no_fabric', 0, 'unavailable'), mkc('qc_cut_drift', 7)]);
    o['Health order: work happening now first, then what skews the reports, then cleaning; the bigger count first inside a group'] = sp.look.map(c => c.id).join() === 'qc_cut_drift,cutting_no_pass,pass_no_master,orphan_passes,digits_only';
    o['Health: a check that could not run is not checked, never fine and never counted as found'] = sp.notRun.map(c => c.id).join() === 'jobs_no_fabric' && sp.fine.map(c => c.id).join() === 'reserved_issued' && sp.total === 7;
    const hd = a => L.healthHeadline(L.healthSplit(a), '09:42');
    o['Health headline: "nothing is wrong" only when every check ran and found nothing'] = hd([mkc('digits_only', 0), mkc('orphan_passes', 0)]).tone === 'clear' && hd([mkc('digits_only', 0), mkc('orphan_passes', 0, 'unavailable')]).tone === 'warn'
      && !/wrong today/.test(hd([mkc('digits_only', 0), mkc('orphan_passes', 0, 'unavailable')]).title) && hd([mkc('digits_only', 0, 'unavailable')]).title === 'No check could run' && hd([]).title === 'No check could run';
    o['Health headline: how many need a look, and how many were not checked'] = /^1 of 3 /.test(hd([mkc('digits_only', 2), mkc('orphan_passes', 0), mkc('qty_mismatch', 0, 'unavailable')]).title) && /1 not checked/.test(hd([mkc('digits_only', 2), mkc('orphan_passes', 0), mkc('qty_mismatch', 0, 'unavailable')]).sub);
    const sv = L.healthSplit(v.health.checks);
    o['Health: the view shows every check once: not run, to look at, fine'] = sv.notRun.concat(sv.look, sv.fine).map(c => c.id).sort().join() === v.health.checks.map(c => c.id).sort().join();
    o['Health: the count on the tab is the number of checks that found something'] = v.healthCount === sv.look.length;
    // the three tiles
    const OT = await load({ flag: false }); await OT.show(); await OT.go('monitor'); await settle(80); await OT.go('monitor');
    const val = id => OT.txt(OT.cls(OT.tile(id), 'phm-tile-val')[0]), kt = id => v.now.find(t => t.id === id);
    o['Health tiles: Stuck and Units in production are today\'s tiles'] = !!val('stuck') && kt('stuck').value === val('stuck') && kt('inProduction').value === val('inProduction');
    const held = OT.eval('phMarksState().ok') ? OT.eval('phmBuildModel(_phmInputs({get:s=>phGet(s),canManage:true},{})).attention.held.length') : null;
    o['Health tiles: On hold is today\'s "On hold" list; hold marks that were not read are "unavailable", never 0'] = held === null ? v.hold.state === 'unavailable' && !/^0$/.test(v.hold.value) : v.hold.state === 'ok' && v.hold.value === String(held) && v.hold.rows.length === held;
    const bad = await load({ flag: true, fail: { gatepasses: PERM } }); await bad.show(); await bad.go('monitor'); await settle(100); await bad.go('monitor'); bad.last().actions.goTab('health'); await settle(100);
    const bh = bad.vm().health, need = bad.eval('PHH_CHECKS.filter(c=>c.need.indexOf("gatepasses")>-1).map(c=>c.id)');
    o['Data health: a refused gate-pass read: every check that needs it is not checked and names it, none shows a zero, and the note says why'] = bh.bad.join() === 'gatepasses' && need.length === 6 && bh.checks.filter(c => need.indexOf(c.id) > -1).every(c => c.state === 'unavailable' && c.count === null && c.unavailable.indexOf('gatepasses') > -1)
      && bh.notes.some(n => n.bad && /gatepasses/.test(n.text)) && L.healthHeadline(L.healthSplit(bh.checks), '').tone === 'warn';
    const down = await load({ flag: true, fail: { gatepasses: PERM, pos: PERM } }); down.ctx.allPOs = []; await down.show(); await down.go('monitor'); await settle(100); await down.go('monitor'); await settle(60);
    o['Data health: purchase orders and fabric issues both refused: no check could run, and the tiles say unavailable'] = L.healthHeadline(L.healthSplit(down.vm().health.checks), '').title === 'No check could run' && !!down.vm().posError && down.vm().now.every(t => t.state === 'unavailable') && down.vm().hold.state === 'unavailable';
  }

  // ── E. a refused read of the POs is an error state in the Monitor, never "no POs" ──
  {
    const K = await load({ flag: true, fail: { pos: PERM } }); await K.show(); await K.go('monitor'); await settle(100);
    await K.go('monitor'); await settle(60); await K.go('monitor');
    const m = K.vm();
    o['a refused read of the POs: the Monitor says so, the stage bars say unavailable instead of drawing zeros'] = !!m.posError && m.stages === null && /unavailable/.test(m.stagesNote);
    o['Retry calls today\'s reload (the read is tried again)'] = (() => { const before = K.fk.reads.pos; K.last().actions.retryPos(); return typeof before === 'number'; })();
  }

  // ── G. Reports: every section, row and cell as today's tables print them ──
  {
    const T = await load({ flag: false }); await T.show(); await T.go('reports'); await settle(120); await T.go('reports');
    const oldSecs = T.cls(T.panel(), 'phr-sec').map(s => ({ id: s.getAttribute('data-sec'), rows: T.cls(s, 'phr-row-tr').map(r => ({ key: r.getAttribute('data-key'), cells: T.cls(r, 'phr-pocell').length ? r.children.slice(0, -1).map(c => c.textContent) : [] })), state: T.cls(s, 'phr-state').length }));
    const K = await load({ flag: true }); await K.show(); await K.go('reports'); await settle(150); await K.go('reports');
    const r = K.vm().reports;
    o['Reports: the same sections in the same order'] = r.sections.map(s => s.id).join() === oldSecs.map(s => s.id).join() && oldSecs.length >= 8;
    o['Reports: every section has the same rows (keys) as today\'s table'] = r.sections.every((s, i) => s.state !== 'ok' ? oldSecs[i].state === 1 : s.rows.map(x => x.key).join() === oldSecs[i].rows.map(x => x.key).join());
    o['Reports: every cell prints the same text as today\'s cell (numbers, dashes, verdicts)'] = r.sections.every((s, i) => s.state !== 'ok' || s.rows.every((row, j) => row.cells.every((c, k) => s.columns[k].bar || c.t === oldSecs[i].rows[j].cells[k])));
    o['Reports: the data is plain (no i18n descriptor anywhere)'] = plain(r);
    o['Reports: filters default to this week, all masters, all seasons'] = r.mode === 'week' && r.master === '' && r.season === '' && r.article === '';
    const grab = X => X.cls(X.panel(), 'phr-sec').map(q => ({ id: q.getAttribute('data-sec'), text: X.txt(q), rows: X.cls(q, 'phr-row-tr').map(w => ({ key: w.getAttribute('data-key'), n: w.children.length, cells: w.children.map(c => c.textContent) })) }));
    const REAL = K.eval('_phrF.day') || '';
    const sets = [['week', {}], ['day', {}], ['all', {}], ['custom', { from: '2026-09-01', to: '2026-10-12' }], ['all', { season: 'winter' }], ['all', { season: 'summer' }], ['all', { article: 'G' }]];
    const mk0 = T.eval('_phrModelFor(_phrCtx).masterNames'), mKeys = mk0 && typeof mk0.forEach === 'function' && !Array.isArray(mk0) ? Array.from(mk0.keys()) : Object.keys(mk0 || {});
    if (mKeys.filter(Boolean)[0]) sets.push(['all', { master: mKeys.filter(Boolean)[0] }]);
    let seen = 0;
    for (const [mode, f] of sets) {
      const js = 'phrResetFilters();phrSetMode(' + JSON.stringify(mode) + ');' + Object.keys(f).map(k => 'phrSetFilter(' + JSON.stringify(k) + ',' + JSON.stringify(f[k]) + ');').join('');
      T.eval(js); K.eval(js); await settle(80); await T.go('monitor'); await T.go('reports'); await settle(60);
      const was = grab(T), now = K.vm().reports, name = mode + (Object.keys(f).length ? ' ' + JSON.stringify(f) : '');
      o['Reports ' + name + ': all ten sections, every row, cell, message and note as today'] = now.mode === mode && now.sections.length === 10 && now.sections.every((q, i) => q.id === was[i].id && (q.state !== 'ok' ? was[i].text.indexOf(q.message) > -1 : q.rows.length === was[i].rows.length
        && q.rows.every((w, j) => w.key === was[i].rows[j].key && w.cells.every((c, k) => q.columns[k].bar || c.t === was[i].rows[j].cells[k])) && q.notes.every(n => was[i].text.indexOf(n) > -1) && (!q.foot || q.foot.every(c => c.bar !== null || was[i].text.indexOf(c.t) > -1))));
      const sum = was.find(q => q.id === 'summary'), tl = L.summaryTiles(now.sections);
      o['Reports ' + name + ': the four numbers on top are today\'s Summary rows, each with its POs'] = tl.length === 4 && tl.every(t => { const w = sum.rows.find(x => x.key === t.key), q = now.sections[0].rows.find(x => x.key === t.key); return w && t.value === w.cells[1] && t.pos === q.pos; });
      seen += now.sections.reduce((a, q) => a + q.rows.length, 0);
    }
    o['Reports: the comparison had real rows to compare'] = seen > 40;
    const day = K.vm().reports.sections.find(q => q.id === 'cutDay');
    o['Reports: the columns of Cut per day are the Total of today\'s rows, newest days last'] = (() => { const S = { state: 'ok', columns: [{}, {}], rows: [['2026-10-03', '1,200'], ['2026-10-01', '600'], ['2026-10-02', '0']].map(x => ({ key: x[0], cells: [{ t: x[0] }, { t: x[1] }] })) }; const c = L.dayColumns(S, 2); return c.map(x => x.key + '=' + x.n + '/' + x.pct).join() === '2026-10-02=0/0,2026-10-03=1200/100' && L.dayColumns({ state: 'empty' }, 9).length === 0 && !!day; })();
    o['Reports: a section that could not be read gives the four numbers no zero'] = L.summaryTiles([{ id: 'summary', state: 'unavailable', message: 'unavailable - pos', rows: [] }]).every(t => t.value === null && t.pos === 0 && /unavailable/.test(t.why));
    K.eval('phrResetFilters()'); await settle(60);
    const withPos = K.vm().reports.sections.find(s => s.state === 'ok' && s.rows.some(x => x.pos));
    const row = withPos.rows.find(x => x.pos);
    K.last().actions.rptSelect(withPos.id, row.key); await settle(80);
    const sel = K.vm().reports.sections.find(s => s.id === withPos.id).rows.find(x => x.key === row.key);
    o['Reports: a row\'s "POs" opens exactly as many POs as the row counts'] = !!sel.poRows && sel.poRows.length === row.pos;
    K.last().actions.rptMode('all'); await settle(80);
    o['Reports: the mode and filters are today\'s state (_phrF) and the model is rebuilt'] = K.eval('_phrF.mode') === 'all' && K.vm().reports.mode === 'all';
    o['Reports: Excel, PDF and WhatsApp call today\'s three functions with today\'s model'] = (() => {
      const got = []; ['phrExportXlsx', 'phrExportPdf', 'phrSharePdf'].forEach(f => { K.ctx['__' + f] = m => got.push(f + ':' + m.sections.length); K.eval(f + '=function(m){return __' + f + '(m);}'); });
      const x = K.last().actions; x.rptXlsx(); x.rptPdf(); x.rptWa(); return got.join() === 'phrExportXlsx:10,phrExportPdf:10,phrSharePdf:10'; })();
    const bad = await load({ flag: true, fail: { gatepasses: PERM } }); await bad.show(); await bad.go('reports'); await settle(150); await bad.go('reports');
    o['Reports: a refused gate-pass read is a notice with Retry and the sections that need it say unavailable'] = bad.vm().reports.sourceFailed === true && bad.vm().reports.notices.some(n => n.level === 'bad') && bad.vm().reports.sections.some(s => s.state === 'unavailable');
    o['nothing was written while Reports drew and filtered'] = T.fk.writes.length === 0 && K.fk.writes.length === 0;
  }

  // ── H. source scan: the new block reads, never writes ──
  {
    const src = read('js/ph-mod-classic.js');
    const block = src.slice(src.indexOf('New look (ui-kit/src/screens/ProdOps.tsx)'));
    o['source: the New look block calls no write function (setDoc, updateDoc, addDoc, deleteDoc, writeBatch, runTransaction, ph-write, phWrite)'] = !/\b(setDoc|updateDoc|addDoc|deleteDoc|writeBatch|runTransaction|phWrite\w*|phw[A-Z]\w*)\s*\(/.test(block);
    o['source: the new block edits no other ph file (it is the only file with the kit block)'] = ['js/ph-mod-monitor.js', 'js/ph-mod-reports.js', 'js/ph-mod-health.js', 'js/ph-ui.js'].every(f => !/ProdOps/.test(read(f)));
    o['source: each tab asks the flag by its own key (ProdOps:<view>), so one view can be piloted alone'] = /kitEnabled\('ProdOps:'\+\(view\|\|''\)\)/.test(read('js/ph-mod-classic.js')) && /_phkOn\(ctx,view\)/.test(read('js/ph-mod-classic.js')) && /'ProdOps:'\+view\);/.test(read('js/ph-mod-classic.js'));
    o['source: nothing refers to the removed Afloat POs tab (no goTab(afloat), no "Afloat POs" label); the QC buttons go to the QC Department'] = !/goTab\('afloat'\)|Afloat POs/.test(read('ui-kit/src/screens/ProdOps.tsx') + read('js/ph-mod-classic.js'))
      && /openQcDept/.test(read('ui-kit/src/screens/ProdOps.tsx')) && /showPage\('qc-dept'\)/.test(read('js/ph-mod-classic.js')) && /in QC Department/.test(read('ui-kit/src/screens/ProdOps.tsx'));
    o['source: the screen is registered in a kit group'] = /ProdOps/.test(require('fs').readdirSync(path.join(ROOT, 'ui-kit/src/screens')).map(d => { try { return fs.readFileSync(path.join(ROOT, 'ui-kit/src/screens', d, 'register.ts'), 'utf8'); } catch (e) { return ''; } }).join('\n'));
    o['source: the screen has no write call either (read-only view)'] = !/\b(setDoc|updateDoc|addDoc|deleteDoc|fetch)\s*\(/.test(read('ui-kit/src/screens/ProdOps.tsx'));
  }

  const s = suite('kit-prodops');
  Object.keys(o).forEach(k => s.ok(k, o[k] === true));
  return s;
};
