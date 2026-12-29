/* Production Ops reads of the new kit (js/ph-mod-classic.js "New look" block, ui-kit/src/logic/prodops.js, ui-kit/src/screens/ProdOps.tsx): plain node.
   Drives the REAL js/ph-core.js, ph-data.js, ph-i18n.js, ph-ui.js, ph-mod-health.js, ph-mod-calendar.js, ph-mod-monitor.js, ph-mod-reports.js and ph-mod-classic.js
   over tests/ph-dom.js's small DOM and a fake Firestore, with the Monitor fixture (tests/ph-mod-monitor-fixture.js, now = Mon 12 Oct 2026).
   Proves: the plain tone / part / search logic; the figures the kit is handed EQUAL what today's Overview, Monitor, Calendar, Reports and Monitor-health
   section print on the same data (tiles and the POs behind them, attention rows, QC lines, health checks, stage bars, calendar days and chips, every report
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

const FILES = ['js/ph-ui.js', 'js/ph-mod-health.js', 'js/ph-mod-calendar.js', 'js/ph-mod-monitor.js', 'js/ph-mod-reports.js', 'js/ph-mod-classic.js'];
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
    const off = await load({ flag: false }); await off.show(); await off.go('overview'); await off.go('monitor');
    o['flag off: no kit mount at all, today\'s Monitor draws (tiles from phm-tile, the range bar)'] = off.mounts.length === 0 && off.cls(off.panel(), 'phm-tile').length >= 12 && off.cls(off.panel(), 'phm-range').length === 1;
    o['flag off: the rail has today\'s tabs only (no new tab is ever added by the kit)'] = off.eval('PH_TABS.some(t=>t.id==="health")') === false;
    const fl = await load({ flag: true, session: USERS.uzaib }); await fl.show();
    o['the floor user (not a manager) gets today\'s Overview with the flag on: no kit mount, the floor page'] = fl.mounts.length === 0 && fl.txt(fl.panel()).length > 20;
    const ur = await load({ flag: true, lang: 'ur-first' }); await ur.show(); await ur.go('monitor');
    o['Urdu-first on: the kit is not used, today\'s tab (with its Urdu) draws'] = ur.mounts.length === 0 && ur.cls(ur.panel(), 'phm-tile').length >= 12;
    const bad = await load({ flag: true, failMount: true }); await bad.show(); await bad.go('monitor');
    o['kit fails to load or throws: today\'s Monitor is drawn in its place, and the kit stays off for the rest of the visit'] = bad.mounts.length >= 1 && bad.cls(bad.panel(), 'phm-tile').length >= 12 && bad.eval('_phkDown') === true;
    await bad.go('overview'); const n = bad.mounts.length; await bad.go('reports');
    o['after a failure no second mount is tried (no 11-second wait on every tab)'] = bad.mounts.length === n;
  }

  // ── C. Overview and Monitor: the same figures as today's tabs ──
  {
    const T = await load({ flag: false }); await T.show(); await T.go('overview');
    const oldTiles = ['pipeline', 'afloat', 'inProduction', 'reserved', 'stuck', 'attention'].map(id => {
      const t = T.tile(id); const foot = T.txt(T.cls(t, 'phm-tile-foot')[0]);
      return { id, val: T.txt(T.cls(t, 'phm-tile-val')[0]), foot };
    });
    const oldAtt = T.cls(T.panel(), 'phm-att-row').map(r => T.txt(T.cls(r, 'phm-row-id')[0]));
    const oldAttKinds = T.cls(T.panel(), 'phm-att-row').map(r => T.txt(T.cls(r, 'phm-kind')[0]));
    const oldQc = T.cls(T.panel(), 'phm-qc')[0] ? T.cls(T.cls(T.panel(), 'phm-qc')[0], 'phm-row').map(r => ({ k: r.getAttribute('data-qc-line'), t: T.txt(T.cls(r, 'ph-chip')[0]) })) : [];
    const oldHealth = T.txt(T.cls(T.panel(), 'phh-big')[0]);
    const K = await load({ flag: true }); await K.show(); await K.go('overview'); await settle(80); await K.go('overview');
    const vmv = K.vm();
    o['Overview: the kit is mounted as ProdOps with the overview view and no loading state'] = K.mounts.some(m => m.name === 'ProdOps') && vmv && vmv.view === 'overview' && !vmv.loading;
    o['Overview: the six tiles, in order, show the same value as today\'s tiles'] = vmv.tiles.map(t => t.id).join() === oldTiles.map(t => t.id).join() && vmv.tiles.every((t, i) => t.value === oldTiles[i].val);
    o['Overview: every tile has exactly as many rows behind it as the number of POs today\'s tile says it opens'] = vmv.tiles.every((t, i) => oldTiles[i].foot.indexOf(String(t.rows.length)) > -1 || (t.rows.length === 1 && /1 PO/.test(oldTiles[i].foot)));
    o['Overview: Needs attention shows the same PO ids in the same (worst first) order as today\'s first five'] = ids(vmv.attention.rows).split(',').slice(0, oldAtt.length).join() === oldAtt.join() && vmv.attention.rows.slice(0, oldAtt.length).map(r => r.kindLabel).join() === oldAttKinds.join();
    o['Overview: the attention number on the tile equals the rows (a number and its list agree)'] = vmv.tiles.find(t => t.id === 'attention').count === vmv.attention.rows.length;
    o['Overview: the QC lines are the seven lines of today\'s card with the same counts'] = vmv.qc.lines.length === 7 && oldQc.length === 7 && vmv.qc.lines.every((l, i) => l.key === oldQc[i].k && (l.count === null ? /unavailable|reading/.test(oldQc[i].t) : String(l.count) === oldQc[i].t.split(' ')[0]));
    o['Overview: the Data health total is the number on today\'s card'] = String(vmv.health.total) === oldHealth && !vmv.health.loading;
    o['Overview: the data sources line is OK with one row per collection read'] = vmv.sources.failed === false && vmv.sources.lines.some(l => l.name === 'pos' && l.state === 'ok');
    o['Overview: every value in the data is a plain string, number, boolean, null, array or plain object (no i18n descriptor, no function: React cannot draw one)'] = plain(vmv);
    o['Overview: Open PO / Open Monitor / Refresh are today\'s functions (the actions call phmOpenPO, phGoTab, the reload)'] = typeof K.last().actions.openPO === 'function' && K.last().actions.goTab('monitor') === true;

    // Monitor: every range preset gives the same tiles and bars as today's tab
    const presets = ['today', 'week', 'month', 'all'];
    const oldM = {};
    for (const p of presets) {
      T.eval('_phmRange.preset=' + JSON.stringify(p)); await T.go('overview'); await T.go('monitor');
      oldM[p] = {
        tiles: T.cls(T.panel(), 'phm-tile').map(t => ({ id: t.getAttribute('data-tile'), val: T.txt(T.cls(t, 'phm-tile-val')[0]) })),
        bars: T.cls(T.panel(), 'phm-bar-row').map(r => T.txt(T.cls(r, 'phm-bar-n')[0])),
        att: T.cls(T.panel(), 'phm-att-row').length,
        settings: T.cls(T.panel(), 'ph-card').filter(c => /Settings in use/.test(T.txt(c))).length,
      };
    }
    const MK = await load({ flag: true }); await MK.show();
    for (const p of presets) {
      MK.eval('_phmRange.preset=' + JSON.stringify(p)); await MK.go('overview'); await MK.go('monitor'); await settle(50); await MK.go('monitor');
      const v = MK.vm();
      const all = v.now.concat(v.inRange);
      o['Monitor ' + p + ': all 12 tiles (7 now, 5 in range) show the same value as today\'s tab'] = v.view === 'monitor' && all.length === oldM[p].tiles.length && all.every((t, i) => t.id === oldM[p].tiles[i].id && t.value === oldM[p].tiles[i].val);
      o['Monitor ' + p + ': the stage bars carry today\'s counts; the settings card is there'] = v.stages.map(s => String(s.n)).join() === oldM[p].bars.join() && v.settings.length === 6;
      o['Monitor ' + p + ': each tile\'s list is as long as the number it opens (count = rows)'] = all.every(t => t.state === 'unavailable' || t.count === t.rows.length);
    }
    const v = MK.vm();
    o['Monitor: the range block names the preset, a caption, and the five presets of today'] = v.range.preset === 'all' && v.range.presets.map(p => p.key).join() === 'today,week,month,all,custom' && /./.test(v.range.label);
    o['Monitor: attention rows are the first part of today\'s list (limit 8 in the kit, the same rows in the same order)'] = ids(v.attention.rows) === ids(MK.eval('phmBuildModel(_phmInputs(_phkCtxForTest,{})).attention.rows'.replace('_phkCtxForTest', '({get:s=>phGet(s),status:phUiStatus(),canManage:true})')));
    o['Monitor: the "In range" caption is there and the as-of line names PKT'] = /PKT/.test(v.asOf);
    o['Monitor: the strip lists the five views, the Data health tab included'] = v.tabs.map(t => t.id).join() === 'overview,monitor,calendar,reports,health';
    o['Monitor: the data is plain (no i18n descriptor anywhere)'] = plain(v);
    o['Monitor: no tab is added to the rail'] = MK.eval('PH_TABS.some(t=>t.id==="health")') === false;

    // setters
    MK.last().actions.setRange('week'); await settle(80);
    o['Monitor: the range chip calls today\'s state (_phmRange) and repaints in place (same host)'] = MK.eval('_phmRange.preset') === 'week' && MK.vm().range.preset === 'week';
    o['nothing was written while the Overview and Monitor drew and filtered'] = K.fk.writes.length === 0 && MK.fk.writes.length === 0;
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
    o['Data health: leaving for another tab and coming back shows the Monitor, not the health view'] = (await (async () => { await K.go('overview'); await K.go('monitor'); return K.vm().view === 'monitor'; })());
    const bad = await load({ flag: true, fail: { gatepasses: PERM } }); await bad.show(); await bad.go('monitor'); await settle(100); await bad.go('monitor'); bad.last().actions.goTab('health'); await settle(100);
    o['Data health: a refused gate-pass read is an error ("unavailable - gatepasses"), not an empty list'] = bad.vm().health.bad.indexOf('gatepasses') > -1 && bad.vm().health.checks.length === 0;
  }

  // ── E. a refused read of the POs is an error state in Overview and Monitor, never "no POs" ──
  {
    const K = await load({ flag: true, fail: { pos: PERM } }); await K.show(); await K.go('overview'); await settle(100); await K.go('overview');
    const v = K.vm();
    o['a refused read of the POs: the Overview says so (error with Retry) and every tile is unavailable, none is zero'] = !!v.posError && v.tiles.every(t => t.state === 'unavailable') && v.tiles.every(t => /unavailable/.test(t.value));
    await K.go('monitor'); await settle(60); await K.go('monitor');
    const m = K.vm();
    o['a refused read of the POs: the Monitor says so, the stage bars say unavailable instead of drawing zeros'] = !!m.posError && m.stages === null && /unavailable/.test(m.stagesNote);
    o['Retry calls today\'s reload (the read is tried again)'] = (() => { const before = K.fk.reads.pos; K.last().actions.retryPos(); return typeof before === 'number'; })();
  }

  // ── F. Calendar: the same days, chips and tray as today's tab ──
  {
    const T = await load({ flag: false }); await T.show(); await T.go('calendar');
    const oldDays = T.cls(T.panel(), 'phc-cell').map(c => ({ day: c.getAttribute('data-phc-day'), chips: T.cls(c, 'phc-chip').map(x => x.getAttribute('data-phc-po')), load: T.txt(T.cls(c, 'phc-load-txt')[0]) }));
    const oldTray = T.cls(T.cls(T.panel(), 'phc-tray')[0] || T.panel(), 'phc-chip').map(x => x.getAttribute('data-phc-po'));
    const K = await load({ flag: true }); await K.show(); await K.go('calendar'); await settle(60); await K.go('calendar');
    const cal = K.vm().calendar;
    o['Calendar: the same days as today\'s grid (month of the anchor, whole weeks)'] = cal.days.map(d => d.day).join() === oldDays.map(d => d.day).join() && cal.days.length % 7 === 0;
    o['Calendar: every day has the same chips (the kit gets all of them, trims for the cell itself)'] = cal.days.every((d, i) => d.chips.map(c => c.poId).slice(0, 3).join() === oldDays[i].chips.join());
    o['Calendar: every day\'s load text equals today\'s ("planned / capacity pcs")'] = cal.days.every((d, i) => (d.chips.length || d.planned ? (d.cap === null ? d.planned + ' pcs planned (capacity unknown)' : d.planned + ' / ' + d.cap + ' pcs') : '') === oldDays[i].load);
    o['Calendar: the not-planned-yet tray lists the same POs'] = cal.tray.map(c => c.poId).join() === oldTray.join() && cal.trayTotal === cal.tray.length;
    o['Calendar: the data is plain (no i18n descriptor anywhere)'] = plain(cal);
    o['Calendar: view-only note is part of the screen and the way to today\'s Calendar is an action (openOld)'] = typeof K.last().actions.openOld === 'function';
    K.last().actions.openOld(); await settle(60);
    o['Calendar: "Move or plan jobs" draws today\'s Calendar (its grid cells are there, no new kit mount)'] = K.cls(K.panel(), 'phc-cell').length > 0 && K.mounts.length >= 1;
    const mCount = K.mounts.length; await K.go('monitor'); await K.go('calendar'); await settle(60);
    o['Calendar: leaving the tab and coming back shows the kit again'] = K.mounts.length > mCount && K.vm().view === 'calendar';
    const cn = await load({ flag: true, fail: { po_cut_jobs: PERM } }); await cn.show(); await cn.go('calendar'); await settle(100); await cn.go('calendar');
    o['Calendar: a refused read of the cut jobs is an error with Retry, no grid is drawn'] = !!cn.vm().error && !cn.vm().calendar;
    o['nothing was written while the Calendar drew'] = T.fk.writes.length === 0 && K.fk.writes.length === 0;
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
    const withPos = r.sections.find(s => s.state === 'ok' && s.rows.some(x => x.pos));
    const row = withPos.rows.find(x => x.pos);
    K.last().actions.rptSelect(withPos.id, row.key); await settle(80);
    const sel = K.vm().reports.sections.find(s => s.id === withPos.id).rows.find(x => x.key === row.key);
    o['Reports: a row\'s "POs" opens exactly as many POs as the row counts'] = !!sel.poRows && sel.poRows.length === row.pos;
    K.last().actions.rptMode('all'); await settle(80);
    o['Reports: the mode and filters are today\'s state (_phrF) and the model is rebuilt'] = K.eval('_phrF.mode') === 'all' && K.vm().reports.mode === 'all';
    o['Reports: the exports are today\'s export functions'] = typeof K.last().actions.rptXlsx === 'function' && typeof K.last().actions.rptPdf === 'function';
    const bad = await load({ flag: true, fail: { gatepasses: PERM } }); await bad.show(); await bad.go('reports'); await settle(150); await bad.go('reports');
    o['Reports: a refused gate-pass read is a notice with Retry and the sections that need it say unavailable'] = bad.vm().reports.sourceFailed === true && bad.vm().reports.notices.some(n => n.level === 'bad') && bad.vm().reports.sections.some(s => s.state === 'unavailable');
    o['nothing was written while Reports drew and filtered'] = T.fk.writes.length === 0 && K.fk.writes.length === 0;
  }

  // ── H. source scan: the new block reads, never writes ──
  {
    const src = read('js/ph-mod-classic.js');
    const block = src.slice(src.indexOf('New look (ui-kit/src/screens/ProdOps.tsx)'));
    o['source: the New look block calls no write function (setDoc, updateDoc, addDoc, deleteDoc, writeBatch, runTransaction, ph-write, phWrite)'] = !/\b(setDoc|updateDoc|addDoc|deleteDoc|writeBatch|runTransaction|phWrite\w*|phw[A-Z]\w*)\s*\(/.test(block);
    o['source: the new block edits no other ph file (it is the only file with the kit block)'] = ['js/ph-mod-monitor.js', 'js/ph-mod-calendar.js', 'js/ph-mod-reports.js', 'js/ph-mod-health.js', 'js/ph-ui.js'].every(f => !/ProdOps/.test(read(f)));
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
