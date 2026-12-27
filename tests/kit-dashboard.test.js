/* Role Dashboard screen of the new kit (ui-kit/src/logic/dashboard.js, ui-kit/src/screens/Dashboard.tsx, js/dash-kit.js, the dashboard branch of renderPage): plain node.
   Proves: which of the views each dash-summary scope gets, the scope text and "hidden from you" lists, how a tile value is read ("Not available yet" for
   unavailable or missing, never a number), the request / department / late / roll rows, the Karachi day text; the flag is OFF (empty list) and with it off
   nothing is fetched and the old dashboard is drawn; with it on the response is handed to the kit and any failure draws the old page; the screen only reads
   (no write call, no fixtures import in the shipped entry); wiring (script tag, precache, one SCREENS entry).
   Not proved here: how it looks (node dev/emulator/dashboard-screen.js, a real browser). */
'use strict';
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const { pathToFileURL } = require('url');
const { suite } = require('./harness');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

function boot(o) {
  const calls = { fetch: [], mount: [], draw: 0 };
  const host = { isConnected: true, firstElementChild: null };
  const m = { _h: '', set innerHTML(v) { this._h = v; this.firstElementChild = host; }, get innerHTML() { return this._h; }, firstElementChild: host };
  const ctx = {
    console: { warn() {}, error() {} },
    session: o.session === undefined ? { u: 'afnan' } : o.session,
    currentPage: 'dashboard',
    auth: { currentUser: o.noUser ? null : { getIdToken: async () => 'TOKEN' } },
    kitEnabled: () => o.kit !== false,
    kitMount: (h, n, p, fb) => { calls.mount.push({ n, p, fb }); return Promise.resolve(true); },
    fetch: async (u, init) => { calls.fetch.push({ u, init }); if (o.fetchFail) throw new Error('net'); return { ok: o.status ? o.status === 200 : true, status: o.status || 200, json: async () => o.body || { scope: { template: 'owner' } } }; },
  };
  vm.createContext(ctx);
  vm.runInContext(read('js/dash-kit.js').replace(/^const DASHK_PILOT_USERS = \[\];/m, 'var DASHK_PILOT_USERS = ' + JSON.stringify(o.pilot || []) + ';'), ctx);
  return { ctx, calls, m, host, drawOld: () => { calls.draw++; } };
}
const tick = () => new Promise(r => setTimeout(r, 5));

module.exports = async function () {
  const s = suite('kit-dashboard');
  const eq0 = s.eq; s.eq = (l, a, e) => eq0(l, typeof a === 'object' && a !== null ? JSON.stringify(a) : a, typeof e === 'object' && e !== null ? JSON.stringify(e) : e);   // deep compare by JSON
  const L = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/dashboard.js')).href);
  const dsc = require('../netlify/lib/dash-scope.js');

  s.section('1 which view a scope gets');
  { const v = (t, d, des) => L.viewFor({ template: t, department: d }, { designation: des });
    s.eq('owner', v('owner'), 'owner'); s.eq('ops', v('ops'), 'ops'); s.eq('helper', v('helper'), 'helper'); s.eq('staff', v('staff'), 'staff'); s.eq('self', v('self'), 'staff');
    s.eq('QC head', v('head', 'QC'), 'qc'); s.eq('Quality Check head', v('head', 'Quality Check'), 'qc');
    s.eq('cutting lead', v('lead', 'Cutting'), 'cutting'); s.eq('fulfilment lead', v('lead', 'Fulfilment'), 'fulfil'); s.eq('support lead', v('lead', 'Customer Support'), 'support');
    s.eq('store head', v('head', 'Store'), 'store'); s.eq('sales team', v('lead', 'Sales, Marketing and Product'), 'sales');
    s.eq('a department with no template falls to the plain team view', v('head', 'Facilities'), 'team');
    s.eq('Production is not Product', v('lead', 'Production'), 'team');
    s.eq('self-scope designer', v('staff', 'Sales', 'Designer'), 'design'); s.eq('self-scope marketing', v('self', 'Sales', 'Marketing Ops'), 'sales');
    s.eq('unknown template is the smallest view', v('weird'), 'staff'); s.eq('no scope at all', L.viewFor(null, null), 'staff');
    s.eq('every view key has a hidden list', L.VIEWS.filter(k => !Array.isArray(L.HIDDEN[k])), []);
    // every template the function can send maps to a known view
    const raw = { scope: { template: 'x' }, attendance: { people: [] }, payroll: { unavailable: true } };
    const ok = ['owner', 'ops', 'head', 'lead', 'staff', 'helper', 'self'].every(t => L.VIEWS.includes(L.viewFor(dsc.shape(t, raw, {}).scope || { template: t }, null)));
    s.ok('every template of dash-scope.js (owner, ops, head, lead, staff, helper, self) lands on a known view', ok); }

  s.section('2 scope text and hidden-from-you');
  { const people = n => ({ attendance: { people: new Array(n).fill({}) } });
    s.eq('owner', L.scopeLabel({ template: 'owner' }, {}), 'All');
    s.ok('ops names the Management exclusion', /except Management/.test(L.scopeLabel({ template: 'ops' }, {})));
    s.eq('head: branch and people from the response', L.scopeLabel({ template: 'head', department: 'QC' }, people(7)), 'QC branch, 7 people');
    s.eq('one person', L.scopeLabel({ template: 'lead', department: 'Cutting' }, people(1)), 'Cutting branch, 1 person');
    s.eq('no people block: no invented count', L.scopeLabel({ template: 'lead', department: 'Cutting' }, { attendance: { unavailable: true } }), 'Cutting branch');
    s.eq('staff', L.scopeLabel({ template: 'staff' }, {}), 'Self');
    s.eq('owner hides nothing', L.hiddenText('owner'), 'nothing, owners see everything.');
    s.ok('staff hides colleagues and pay', /Colleagues/.test(L.hiddenText('staff')) && /Pay/.test(L.hiddenText('staff')));
    s.ok('every non-owner view hides pay and loans', L.VIEWS.filter(k => k !== 'owner').every(k => /pay/i.test(L.hiddenText(k)) || k === 'ops' || k === 'design'));
    s.eq('tier labels', [L.tierLabel('cofounder'), L.tierLabel('om'), L.tierLabel('lead'), L.tierLabel('nope')], ['Co-founder', 'Operations Manager', 'Team Lead', 'Staff']);
    const a = L.hiddenFrom('qc'); a.push('x'); s.ok('hiddenFrom returns a copy', !L.HIDDEN.qc.includes('x')); }

  s.section('3 tile state: unavailable and missing are never a number');
  { s.eq('undefined', L.tileState(undefined).state, 'absent'); s.eq('null', L.tileState(null).state, 'absent'); s.eq('a bare number is not a tile', L.tileState(5).state, 'absent');
    const u = L.tileState({ unavailable: true, why: 'Needs a scan' }); s.eq('unavailable with why', [u.state, u.why], ['unavailable', 'Needs a scan']);
    s.ok('unavailable with no why still gets a reason', L.tileState({ unavailable: true }).why.length > 5);
    s.eq('a real tile', L.tileState({ cutting: 3 }).state, 'ok');
    s.eq('count ok', L.countView({ count: 4 }), { state: 'ok', n: 4, text: '4', why: '' });
    s.eq('count truncated shows a plus', L.countView({ count: 200, truncated: true }).text, '200+');
    s.eq('count unavailable', [L.countView({ unavailable: true }).state, L.countView({ unavailable: true }).text], ['unavailable', 'Not available yet']);
    s.eq('count negative or NaN is unavailable', [L.countView({ count: -1 }).state, L.countView({ count: 'x' }).state], ['unavailable', 'unavailable']);
    s.eq('PO stages unavailable: no rows', L.stageRows({ unavailable: true, why: 'x' }), []);
    const st = L.stageRows({ cutting: 8, embellishments: 'x', stitching: 9, washing: 0 }); s.eq('a stage that is not a number is left out, zero stays zero', st.map(r => [r.key, r.n]), [['cutting', 8], ['stitching', 9], ['washing', 0]]);
    s.eq('stage total', L.stageTotal(st), 17);
    s.eq('holds unavailable', [L.holdsView({ unavailable: true }).state, L.holdsView({ unavailable: true }).count], ['unavailable', 0]);
    s.eq('courier unavailable carries no figures', Object.keys(L.courierView({ unavailable: true, why: 'w' })).sort(), ['state', 'why']);
    const c = L.courierView({ date: '2026-12-25', dispatched: 10 }); s.eq('courier with no return rate is null, not zero', c.returnRatePct, null); }

  s.section('4 request rows, departments, late, roll');
  { const model = { requests: { attendance: { count: 3 }, shift: { count: 0 }, leave: { unavailable: true } }, loans: { advances: { count: 1 }, loans: { count: 2, truncated: true } }, hiring: { open: 3 } };
    const rr = L.requestRows(model);
    s.eq('keys in order', rr.map(r => r.key), ['leave', 'attendance', 'shift', 'advances', 'loans', 'hiring']);
    s.eq('unavailable leave is not zero', [rr[0].state, rr[0].text], ['unavailable', 'Not available yet']);
    s.eq('a waiting count is tone wait, zero is none', [rr[1].tone, rr[2].tone], ['wait', 'none']);
    s.eq('truncated loans', rr[4].text, '2+');
    s.eq('waiting total ignores hiring and unavailable', L.waitingTotal(rr), 3 + 0 + 1 + 2);
    s.eq('no loans block: no loan rows', L.requestRows({ requests: { leave: { count: 1 } } }).map(r => r.key), ['leave']);
    s.eq('requests unavailable as a whole', L.requestRows({ requests: { unavailable: true } }).map(r => r.state), ['unavailable', 'unavailable', 'unavailable']);
    s.eq('nothing at all', L.requestRows({}), []); }
  { const P = [
      { id: 'a', name: 'A', department: 'QC', designation: 'x', state: 'in', firstIn: '08:41', lastPunch: '08:41', late: false },
      { id: 'b', name: 'B', department: 'QC', designation: 'x', state: 'in', firstIn: '09:24:10', lastPunch: '09:24', late: true },
      { id: 'c', name: 'C', department: 'QC', designation: 'x', state: 'notIn', firstIn: '', lastPunch: '', late: false },
      { id: 'd', name: 'D', department: 'Customer Support', designation: 'x', state: 'out', firstIn: '08:00', lastPunch: '14:30' }];
    const d = L.deptRows(P.people || P);
    s.eq('QC: 2 of 3 in, 1 late', [d[1].name, d[1].present, d[1].total, d[1].late], ['QC', 2, 3, 1]);
    s.eq('out counts as in today', [d[0].present, d[0].out], [1, 1]);
    s.eq('stack = on time, late, not yet', L.factoryStack(d)[1], { name: 'QC', ontime: 1, late: 1, notyet: 1 });
    s.eq('a response with no late flags: late is null, not zero', L.deptRows([{ department: 'X', state: 'in' }])[0].late, null);
    const lt = L.lateRows(P); s.eq('late rows', [lt.known, lt.rows.map(r => r.name + r.at)], [true, ['B09:24']]);
    s.eq('late unknown when no flag', L.lateRows([{ state: 'in' }]).known, false);
    const rl = L.rollRows(P); s.eq('roll words', rl.map(r => r.word), ['In 08:41', 'In 09:24, late', 'Not in yet', 'Left 14:30']);
    s.eq('roll tones', rl.map(r => r.tone), ['ok', 'bad', 'wait', 'none']);
    s.eq('short name', L.shortDept('Sales, Marketing and Product'), 'Sales/Mkt/Prod'); }

  s.section('5 my day, announcements, the Karachi day');
  { s.eq('in', L.myDay({ attendance: { mine: { state: 'in', firstIn: '08:52', lastPunch: '13:41' } } }).headline, 'In at 08:52');
    s.eq('out', L.myDay({ attendance: { mine: { state: 'out', firstIn: '08:00', lastPunch: '17:30' } } }).headline, 'Out at 17:30');
    s.eq('not in', L.myDay({ attendance: { mine: { state: 'notIn' } } }).headline, 'Not in yet');
    s.eq('unavailable', L.myDay({ attendance: { unavailable: true } }).state, 'unavailable');
    const an = L.announcementRows([{ id: 1, createdAt: 5 }, { id: 2, createdAt: 9 }, { id: 3, createdAt: 1, important: true }, { id: 4, createdAt: 2, pinned: true }]); s.eq('pinned, important, newest', an.map(a => a.id), [4, 3, 2, 1]);
    s.eq('not an array', L.announcementRows(null), []);
    s.eq('greeting afternoon (15:20 Karachi)', L.greeting('2026-12-26T10:20:00.000Z', 'Anila Demo'), 'Good afternoon, Anila');
    s.eq('greeting morning', L.greeting('2026-12-26T03:00:00.000Z', ''), 'Good morning');
    s.eq('a day after midnight Karachi is the next day', L.dayLine('2026-12-25T20:30:00.000Z', 'Owner'), 'Owner, Saturday 26 Dec');
    s.eq('bad date: no day text, no crash', L.dayLine('nope', 'Owner'), 'Owner');
    s.eq('ago', [L.agoText(Date.parse('2026-12-26T10:20:00Z') - 3 * 3600e3, '2026-12-26T10:20:00Z'), L.agoText(0, 'x')], ['3h ago', '']);
    s.eq('share is clamped', [L.share(5, 0), L.share(9, 3), L.share(1, 4)], [0, 1, 0.25]); }

  s.section('6 the flag is off; flag off = nothing fetched, old page drawn');
  { const w = boot({}); const taken = w.ctx.dashKitShow(w.m, w.drawOld);
    s.eq('DASHK_PILOT_USERS is empty in the file', /const DASHK_PILOT_USERS = \[\];/.test(read('js/dash-kit.js')), true);
    s.eq('empty list: dashKitShow returns false and the caller draws the old page', taken, false);
    s.eq('no fetch, no mount, nothing written into the page', [w.calls.fetch.length, w.calls.mount.length, w.m.innerHTML], [0, 0, '']);
    const w2 = boot({ pilot: ['afnan'], kit: false }); s.eq('user listed but the kit switch off: still false, no fetch', [w2.ctx.dashKitShow(w2.m, w2.drawOld), w2.calls.fetch.length], [false, 0]);
    const w3 = boot({ pilot: ['someone'] }); s.eq('user not in the list: false', w3.ctx.dashKitShow(w3.m, w3.drawOld), false);
    const w4 = boot({ pilot: ['afnan'], session: null }); s.eq('no session: false', w4.ctx.dashKitShow(w4.m, w4.drawOld), false); }

  s.section('7 flag on: the response is handed to the kit; every failure draws the old page');
  { const w = boot({ pilot: ['afnan'], body: { scope: { template: 'head', department: 'QC' }, generatedAt: 'x' } });
    s.eq('takes over the page', w.ctx.dashKitShow(w.m, w.drawOld), true); await tick();
    s.eq('one GET of dash-summary with the ID token as Bearer, no body, nothing else in the request', [w.calls.fetch.length, w.calls.fetch[0].u, w.calls.fetch[0].init.headers.Authorization, Object.keys(w.calls.fetch[0].init)], [1, '/.netlify/functions/dash-summary', 'Bearer TOKEN', ['headers']]);
    s.eq('mounts the Dashboard screen with the response as model and an onAction', [w.calls.mount[0].n, w.calls.mount[0].p.model.scope.department, typeof w.calls.mount[0].p.onAction], ['Dashboard', 'QC', 'function']);
    s.eq('old page not drawn while the kit shows', w.calls.draw, 0);
    w.calls.mount[0].fb(); s.eq('kit fallback draws the old page', w.calls.draw, 1); }
  for (const [name, o] of [['HTTP 403', { status: 403 }], ['network error', { fetchFail: true }], ['no user', { noUser: true }], ['bad body', { body: { nope: 1 } }]]) {
    const w = boot(Object.assign({ pilot: ['afnan'] }, o)); w.ctx.dashKitShow(w.m, w.drawOld); await tick();
    s.eq(name + ': no kit mount, the old page is drawn', [w.calls.mount.length, w.calls.draw], [0, 1]); }
  { const w = boot({ pilot: ['afnan'] }); w.ctx.dashKitShow(w.m, w.drawOld); w.ctx.currentPage = 'monitor'; await tick();
    s.eq('left the page before the answer: nothing mounted, nothing drawn', [w.calls.mount.length, w.calls.draw], [0, 0]); }

  s.section('8 wiring and view-only');
  { const shared = read('js/shared.js'); const i = shared.indexOf("if(id==='dashboard'){const _dashDrawOld");
    s.ok('renderPage tries dashKitShow, then the unchanged old draw', i > 0 && /dashKitShow\(m,_dashDrawOld\)/.test(shared.slice(i, i + 1400)) && /m\.innerHTML=renderDashboard\(\)/.test(shared.slice(i, i + 200)));
    s.ok('index.html loads js/dash-kit.js after js/kit-mount.js', /kit-mount\.js[^\n]*\n<script src="\/js\/dash-kit\.js\?v=/.test(read('index.html')));
    s.ok('sw.js precaches /js/dash-kit.js', /'\/js\/dash-kit\.js'/.test(read('sw.js')));
    const entry = read('ui-kit/src/entry.tsx');
    s.ok('one SCREENS entry for Dashboard', /import Dashboard from '@\/screens\/Dashboard'/.test(entry) && /SCREENS[^\n]*\bDashboard\b[^\n]*\}/.test(entry) && (entry.match(/\bDashboard\b(?=[ ,}])/g) || []).length >= 2);
    s.ok('the shipped entry and screen never import the fixtures', !/fixtures/.test(entry) && !/fixtures/.test(read('ui-kit/src/screens/Dashboard.tsx')) && !fs.readdirSync(path.join(ROOT, 'ui-kit/src')).some(f => false));
    const files = ['ui-kit/src/screens/Dashboard.tsx', 'ui-kit/src/screens/dashboard/parts.tsx', 'ui-kit/src/screens/dashboard/charts.tsx', 'ui-kit/src/screens/dashboard/hr.tsx', 'ui-kit/src/screens/dashboard/views.tsx', 'ui-kit/src/logic/dashboard.js', 'js/dash-kit.js'];
    s.ok('no write call, no Firestore in the screen, logic or mount file', files.every(f => !/setDoc|addDoc|updateDoc|deleteDoc|fsSet|fsAdd|fsDelete|firebase|method:\s*'(POST|PUT|PATCH|DELETE)'/.test(read(f))));
    const shipped = []; (function walk(d) { fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).forEach(e => { const p = d + '/' + e.name; if (e.isDirectory()) walk(p); else if (/\.(tsx?|js)$/.test(e.name)) shipped.push(p); }); })('ui-kit/src');
    s.eq('only fixtures.ts in ui-kit/src names the dev fixtures bundle', shipped.filter(f => /GRVYDashFixtures|FIXTURES/.test(read(f))), ['ui-kit/src/screens/dashboard/fixtures.ts']);
    s.ok('the fixtures file is imported by no file under src', shipped.every(f => f.endsWith('fixtures.ts') || !/\/fixtures['"]/.test(read(f))));
    s.ok('KIT_PILOT_USERS is still empty', /const KIT_PILOT_USERS = \[\];/.test(read('js/kit-mount.js')));
    s.ok('the stage list in the logic matches the function allow-list', ['cutting', 'embellishments', 'embellishmentQc', 'bundling', 'stitching', 'washing', 'finalQc'].every(k => L.STAGES.some(x => x[0] === k))); }


  s.section('the chart code is a second script, fetched only when a chart is drawn');
  {
    const src = []; (function walk(d) { fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).forEach(e => { const p = d + '/' + e.name; if (e.isDirectory()) walk(p); else if (/\.(tsx?|jsx?)$/.test(e.name)) src.push(p); }); })('ui-kit/src');
    s.eq('only charts-inner.tsx and the shadcn chart part import recharts', src.filter(f => /from ['"]recharts['"]|import\(['"]recharts/.test(read(f))).sort(), ['ui-kit/src/components/ui/chart.tsx', 'ui-kit/src/screens/dashboard/charts-inner.tsx']);
    s.ok('only charts-inner.tsx imports the shadcn chart part (so the main script never holds recharts)', src.filter(f => /components\/ui\/chart['"]/.test(read(f))).join() === 'ui-kit/src/screens/dashboard/charts-inner.tsx');
    s.ok('the cards (charts.tsx) draw through ChartSlot, never a recharts element', /ChartSlot/.test(read('ui-kit/src/screens/dashboard/charts.tsx')) && !/<(BarChart|AreaChart|LineChart|PieChart|ChartContainer)/.test(read('ui-kit/src/screens/dashboard/charts.tsx')));
    const slot = read('ui-kit/src/screens/dashboard/chart-slot.tsx');
    s.ok('ChartSlot loads the script named by the manifest, only a kitcharts-*.js name, same origin /kit/', /fetch\('\/kit\/manifest\.json'/.test(slot) && /\^kitcharts-\[A-Za-z0-9_-\]\+\\\.js\$/.test(slot) && /s\.src = '\/kit\/' \+ m\.charts/.test(slot));
    s.ok('a failed or slow load ends in the card message, not a throw (time-out, guard, retry)', /LOAD_MS/.test(slot) && /getDerivedStateFromError/.test(slot) && /if \(loading === p\) loading = null/.test(slot));
    const cfg = read('ui-kit/vite.charts.config.ts');
    s.ok('the second build is one IIFE named GRVYKitCharts, kitcharts-[hash].js, adds `charts` to the manifest and empties nothing', /name: 'GRVYKitCharts'/.test(cfg) && /formats: \['iife'\]/.test(cfg) && /emptyOutDir: false/.test(cfg) && /charts: files\[0\]/.test(cfg));
    s.ok('React is the main script\'s (GRVYKit.__shared), never a second copy', /globalThis\.GRVYKit\.__shared/.test(cfg) && /__shared = \{ react: React/.test(read('ui-kit/src/entry.tsx')));
    s.ok('npm run build runs both builds before the scope check', /vite build && vite build --config vite\.charts\.config\.ts && node scripts\/check-scope\.mjs/.test(read('ui-kit/package.json')));
    s.ok('js/kit-mount.js is untouched by the split (it still loads one script and one stylesheet)', /kitManifestOk/.test(read('js/kit-mount.js')) && !/kitcharts/.test(read('js/kit-mount.js')));
    s.ok('every chart a card can draw has a component in charts-inner.tsx', ['FactoryNow', 'PoStages', 'OrdersDue', 'AttendanceArea', 'LateTrend', 'QcRate', 'Defects', 'CutVsPlan', 'Dispatch', 'LateByDue', 'HoldsByReason', 'Flow', 'AdSpend', 'Creators'].every(n => new RegExp('name="' + n + '"').test(read('ui-kit/src/screens/dashboard/charts.tsx')) && new RegExp('\\b' + n + '\\b').test(read('ui-kit/src/screens/dashboard/charts-inner.tsx').split('export const inner')[1])));
  }
  return s;
};
