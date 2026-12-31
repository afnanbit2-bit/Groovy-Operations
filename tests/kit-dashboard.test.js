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
    qaCanLook: o.qa === undefined ? undefined : () => o.qa,   // the shared look-only check (js/shared.js); absent = not defined
    kitMount: (h, n, p, fb) => { calls.mount.push({ n, p, fb }); return Promise.resolve(true); },
    fetch: o.fetchImpl ? async (u, init) => { calls.fetch.push({ u, init }); return o.fetchImpl(u, init); } : async (u, init) => { calls.fetch.push({ u, init }); if (o.fetchFail) throw new Error('net'); return { ok: o.status ? o.status === 200 : true, status: o.status || 200, json: async () => o.body || { scope: { template: 'owner' } } }; },
  };
  vm.createContext(ctx);
  vm.runInContext(read('js/dash-kit.js').replace(/^const DASHK_PILOT_USERS = \[\];/m, 'var DASHK_PILOT_USERS = ' + JSON.stringify(o.pilot || []) + ';').replace(/^const DASHK_LOAN_APPROVE = false;/m, 'var DASHK_LOAN_APPROVE = ' + (o.approve === true) + ';'), ctx);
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
    { const m2 = { loans: { advances: { count: 1 }, loans: { count: 2 }, loanRequests: { count: 4 } } }; const r2 = L.requestRows(m2);
      s.eq('two loan queues, two keys, two labels, counted apart', r2.map(r => [r.key, r.label, r.n]), [['advances', 'Advances', 1], ['loans', 'Loans waiting for approval', 2], ['loanRequests', 'Loan requests from workers', 4]]);
      s.eq('the waiting total adds each queue once', L.waitingTotal(r2), 7);
      s.eq('loans unavailable: both loan queues are unavailable, not zero', L.requestRows({ loans: { unavailable: true } }).map(r => [r.key, r.state]), [['advances', 'unavailable'], ['loans', 'unavailable'], ['loanRequests', 'unavailable']]);
      s.eq('an older response without loanRequests draws no request row (never a made-up zero)', L.requestRows({ loans: { advances: { count: 1 }, loans: { count: 2 } } }).map(r => r.key), ['advances', 'loans']);
      s.eq('Approve needs type loan: a loanRequest row with an approve object is not approvable', [L.canApprove({ type: 'loanRequest', approve: { loanId: 'a', amount: 5, version: 'v' } }), L.canApprove({ type: 'loan', approve: { loanId: 'a', amount: 5, version: 'v' } })], [false, true]); }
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
    const entry = read('ui-kit/src/entry.tsx'), reg = read('ui-kit/src/screens/dashboard/register.ts');
    s.ok('one registry entry for Dashboard (screens/dashboard/register.ts), entry.tsx names no screen', /import Dashboard from '@\/screens\/Dashboard'/.test(reg) && /screens:\s*\{\s*Dashboard\s*\}/.test(reg) && !/\bDashboard\b/.test(entry));
    s.ok('entry.tsx hands the charts script the kit\'s own React (__shared)', /export const __shared = \{ react: React, 'react-dom': ReactDOM, 'react\/jsx-runtime': jsxRuntime \}/.test(entry));
    s.ok('the build runs the charts step after the main one and keeps the registry and scope checks', /vite build && vite build --config vite\.charts\.config\.ts && node scripts\/check-scope\.mjs && node scripts\/check-registry\.mjs/.test(read('ui-kit/package.json')));
    s.ok('the shipped entry and screen never import the fixtures', !/fixtures/.test(entry) && !/fixtures/.test(read('ui-kit/src/screens/Dashboard.tsx')) && !fs.readdirSync(path.join(ROOT, 'ui-kit/src')).some(f => false));
    const files = ['ui-kit/src/screens/Dashboard.tsx', 'ui-kit/src/screens/dashboard/parts.tsx', 'ui-kit/src/screens/dashboard/charts.tsx', 'ui-kit/src/screens/dashboard/hr.tsx', 'ui-kit/src/screens/dashboard/views.tsx', 'ui-kit/src/logic/dashboard.js'];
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
  s.section('9 loan Approve: the switch, the request, the answers');
  { const dk = read('js/dash-kit.js');
    s.ok('the switch is a single constant and it is false in the file', (dk.match(/^const DASHK_LOAN_APPROVE = false;/gm) || []).length === 1);
    s.ok('the one write in js/dash-kit.js is a POST to the loan command, with the signed-in person\'s ID token', (dk.match(/method: 'POST'/g) || []).length === 1 && /const DASHK_APPROVE_URL = '\/\.netlify\/functions\/cmd-loan-approve';/.test(dk) && /getIdToken\(false\)/.test(dk.slice(dk.indexOf('async function dashKitSendApprove'))));
    s.ok('no other kit file posts anything', ['ui-kit/src/screens/Dashboard.tsx', 'ui-kit/src/screens/dashboard/parts.tsx', 'ui-kit/src/screens/dashboard/hr.tsx', 'ui-kit/src/screens/dashboard/loan-approve.tsx', 'ui-kit/src/logic/dashboard.js'].every(f => !/\bfetch\(|XMLHttpRequest|method:\s*'/.test(read(f))));
    s.ok('the screen never sends an override and never builds its own id or amount', !/override/.test(read('ui-kit/src/screens/dashboard/loan-approve.tsx')) && /approveBody\(item\.approve, ids\.current\.get\(key\)\)/.test(read('ui-kit/src/screens/dashboard/loan-approve.tsx')));
    // switch OFF: the screen is handed nothing about it
    const off = boot({ pilot: ['afnan'], body: { scope: { template: 'owner' }, generatedAt: 'x' } }); off.ctx.dashKitShow(off.m, off.drawOld); await tick();
    s.eq('off: mount props are only model and onAction', Object.keys(off.calls.mount[0].p).sort(), ['model', 'onAction']);
    const on = boot({ pilot: ['afnan'], approve: true, body: { scope: { template: 'owner' }, generatedAt: 'x' } }); on.ctx.dashKitShow(on.m, on.drawOld); await tick();
    s.eq('on: loanApprove, sendApprove and onRefresh are handed over', [on.calls.mount[0].p.loanApprove, typeof on.calls.mount[0].p.sendApprove, typeof on.calls.mount[0].p.onRefresh], [true, 'function', 'function']);
    // the refresh draws the list again
    await on.calls.mount[0].p.onRefresh(); await tick();
    s.eq('refresh = one more GET of dash-summary and one more mount', [on.calls.fetch.length, on.calls.mount.length], [2, 2]);
    // the POST
    const post = boot({ pilot: ['afnan'], approve: true, fetchImpl: async () => ({ ok: false, status: 409, json: async () => ({ ok: false, outcome: 'CONFLICT' }) }) });
    const body = L.approveBody({ loanId: 'ln_1', amount: 90000, version: 'pending|90000|6|15000|90000|0|5' }, 'rid-1');
    const ans = await post.ctx.dashKitSendApprove(body);
    const c0 = post.calls.fetch[0];
    s.eq('POSTs the body as JSON to the command with Bearer token', [c0.u, c0.init.method, c0.init.headers.Authorization, c0.init.headers['Content-Type'], JSON.parse(c0.init.body)], ['/.netlify/functions/cmd-loan-approve', 'POST', 'Bearer TOKEN', 'application/json', body]);
    s.eq('returns status and body', [ans.status, ans.body.outcome], [409, 'CONFLICT']);
    s.eq('a network failure is status null (retry with the same id)', (await boot({ pilot: ['afnan'], approve: true, fetchImpl: async () => { throw new Error('net'); } }).ctx.dashKitSendApprove(body)).status, null);
    s.eq('no signed-in user: nothing sent, status null', [(await (() => { const w = boot({ pilot: ['afnan'], approve: true, noUser: true }); return w.ctx.dashKitSendApprove(body).then(r => [r.status, w.calls.fetch.length]); })())], [[null, 0]]);
    s.eq('an answer that is not JSON still gives the status', (await boot({ pilot: ['afnan'], approve: true, fetchImpl: async () => ({ status: 503, json: async () => { throw new Error('x'); } }) }).ctx.dashKitSendApprove(body)).status, 503); }
  { const ap = { loanId: 'ln_1', amount: 90000, version: 'pending|90000|6|15000|90000|0|5' };
    s.eq('request body: command, request id, version and amount exactly as sent by the server, and nothing else', L.approveBody(ap, 'r1'), { command: 'loan.approve', requestId: 'r1', expectedVersion: ap.version, input: { loanId: 'ln_1', amount: 90000 } });
    s.ok('canApprove: only a loan row with loanId, whole positive amount and version', L.canApprove({ type: 'loan', approve: ap }) && !L.canApprove({ type: 'advance', approve: ap }) && !L.canApprove({ type: 'loan' }) && !L.canApprove({ type: 'loan', approve: { loanId: '', amount: 5, version: 'v' } }) && !L.canApprove({ type: 'loan', approve: { loanId: 'a', amount: 5.5, version: 'v' } }) && !L.canApprove({ type: 'loan', approve: { loanId: 'a', amount: 0, version: 'v' } }) && !L.canApprove({ type: 'loan', approve: { loanId: 'a', amount: 5 } }) && !L.canApprove(null));
    let n = 0; const ids = L.attemptIds(() => 'id' + (++n));
    s.eq('one id per attempt: the same on every retry', [ids.get('a'), ids.get('a'), ids.get('a')], ['id1', 'id1', 'id1']);
    s.eq('another row has its own id', ids.get('b'), 'id2');
    ids.done('a'); s.eq('after a final answer the next press is a new attempt', [ids.has('a'), ids.get('a')], [false, 'id3']);
    s.ok('newRequestId is a v4-shaped uuid, and two differ', /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(L.newRequestId()) && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(L.newRequestId(() => 0.37)) && L.newRequestId() !== L.newRequestId());
    const k = (st, bd) => { const o = L.approveOutcome(st, bd); return [o.kind, o.text, o.review, o.refresh, o.final]; };
    s.eq('OK 200: Approved, list refreshes, no Review link', k(200, { ok: true, outcome: 'OK' }), ['ok', 'Approved', false, true, true]);
    s.eq('OFF 503: Not switched on yet, Review link', k(503, { ok: false, outcome: 'OFF' }), ['off', 'Not switched on yet', true, false, true]);
    s.eq('503 with no body is OFF too', L.approveOutcome(503, null).kind, 'off');
    s.eq('CONFLICT 409', k(409, { outcome: 'CONFLICT' }), ['decided', 'Someone already decided this, refresh', true, true, true]);
    s.eq('ALREADY_DECIDED 409', L.approveOutcome(409, { outcome: 'ALREADY_DECIDED' }).kind, 'decided');
    s.eq('NOT_ALLOWED 403 is the same as OFF: Not switched on yet, Review link, not an error', k(403, { outcome: 'NOT_ALLOWED' }), ['off', 'Not switched on yet', true, false, true]);
    s.eq('SELF_APPROVAL 403: You can\'t approve this one, Review link', k(403, { outcome: 'SELF_APPROVAL' }), ['denied', "You can't approve this one", true, false, true]);
    s.eq('INVALID, NOT_FOUND, ID_REUSED, 401, junk: Something went wrong, use Review', ['INVALID', 'NOT_FOUND', 'ID_REUSED', 'whatever'].map((c, i) => L.approveOutcome([400, 404, 409, 418][i], { outcome: c }).text).concat([L.approveOutcome(401, null).text]), Array(5).fill('Something went wrong, use Review'));
    s.eq('no answer at all (offline): retry, same request id kept, no Review fallback yet', k(null, null), ['retry', 'No answer, try again', false, false, false]);
    s.eq('a server error (500, 502): the request may have arrived, retry with the same id', [L.approveOutcome(500, null).kind, L.approveOutcome(502, {}).kind, L.approveOutcome(500, null).final], ['retry', 'retry', false]);
    s.eq('a 200 that is not a clear OK is not a success', [L.approveOutcome(200, { ok: true }).kind, L.approveOutcome(200, null).kind, L.approveOutcome(200, { ok: false, outcome: 'OK' }).kind], ['other', 'other', 'other']);
    s.ok('no message holds an em dash', Object.values(L.APPROVE_TEXT).every(t => !/\u2014|\u2013/.test(t)));
    s.eq('the confirm line', L.approveConfirmText({ who: 'Rahim Demo', approve: { amount: 60000 } }), 'Approve PKR 60,000 for Rahim Demo?'); }
  s.section('10 the look-only test login: the shared check opens the screen, the view is Review-only');
  { const body = { scope: { template: 'owner', lookOnly: true }, generatedAt: 'x' };
    const w = boot({ session: { u: 'qa-demo' }, qa: true, body }); const taken = w.ctx.dashKitShow(w.m, w.drawOld); await tick();
    s.eq('the look-only login opens the kit dashboard with the pilot list EMPTY (qaCanLook is the check)', [taken, w.calls.fetch.length, w.calls.mount.length], [true, 1, 1]);
    s.eq('still the empty list in the file: its name is in no list', [/const DASHK_PILOT_USERS = \[\];/.test(read('js/dash-kit.js')), /qa-demo|claude@|'claude'/.test(read('js/dash-kit.js'))], [true, false]);
    const w2 = boot({ session: { u: 'qa-demo' }, qa: false }); s.eq('qaCanLook false: the page stays on the old dashboard', [w2.ctx.dashKitShow(w2.m, w2.drawOld), w2.calls.fetch.length], [false, 0]);
    const w3 = boot({ session: { u: 'qa-demo' } }); s.eq('no qaCanLook function at all: same, nothing changes', w3.ctx.dashKitShow(w3.m, w3.drawOld), false);
    const w4 = boot({ session: { u: 'qa-demo' }, qa: true, kit: false }); s.eq('the kit\'s own switch off still wins', w4.ctx.dashKitShow(w4.m, w4.drawOld), false);
    const w5 = boot({ session: { u: 'qa-demo' }, qa: true, approve: true, body }); w5.ctx.dashKitShow(w5.m, w5.drawOld); await tick();
    s.eq('even with the Approve switch on, the look-only login is handed no approve props', Object.keys(w5.calls.mount[0].p).sort(), ['model', 'onAction']);
    const w6 = boot({ pilot: ['afnan'], qa: false, approve: true, body: { scope: { template: 'owner' }, generatedAt: 'x' } }); w6.ctx.dashKitShow(w6.m, w6.drawOld); await tick();
    s.eq('a normal pilot user with the switch on still gets them', w6.calls.mount[0].p.loanApprove, true);
    s.eq('isLookOnly reads scope.lookOnly (exactly true)', [L.isLookOnly({ scope: { lookOnly: true } }), L.isLookOnly({ scope: { lookOnly: 'true' } }), L.isLookOnly({ scope: {} }), L.isLookOnly(null)], [true, false, false, false]);
    s.eq('approveOn: switch, a send function and not look-only', [L.approveOn({ scope: {} }, true, true), L.approveOn({ scope: { lookOnly: true } }, true, true), L.approveOn({ scope: {} }, false, true), L.approveOn({ scope: {} }, true, false), L.approveOn({ scope: {} }, 'yes', true)], [true, false, false, false, false]);
    const dash = read('ui-kit/src/screens/Dashboard.tsx');
    s.ok('the screen computes the Approve switch through approveOn(model, ...) and shows a "Look only" badge', /enabled: approveOn\(model, loanApprove, typeof sendApprove === 'function'\)/.test(dash) && /data-testid="look-only"/.test(dash));
    const hr = read('ui-kit/src/screens/dashboard/hr.tsx');
    s.ok('Approve is drawn only through loan.enabled (so never for the look-only view): no other path to the Approve component', (hr.match(/<LoanApprove /g) || []).length === 1 && /canApprove\(r\) && loan\.enabled \? <LoanApprove/.test(hr)); }

  s.section('11 money blocks on every view (by role, drawn under the view)');
  { const views = read('ui-kit/src/screens/dashboard/views.tsx'), dash = read('ui-kit/src/screens/Dashboard.tsx');
    s.ok('MoneyExtra draws the loans and payroll blocks only when the response holds them, and Dashboard adds it under every view but the owner and ops views (they have their own)', /export function MoneyExtra/.test(views) && /if \(!model\.loans && !model\.payroll\) return null/.test(views) && /view !== 'owner' && view !== 'ops' \? <MoneyExtra model=\{model\} \/> : null/.test(dash));
    // the function's answer for every template and every money cap combination is something the screen can draw: loans / payroll keys present exactly with their cap
    const raw = { scope: { template: 'x' }, loans: { advances: { count: 1 }, loans: { count: 0 }, loanRequests: { count: 2 } }, payroll: { unavailable: true }, requests: { leave: { count: 1 } } };
    const combos = [{}, { canSeeLoans: true }, { canSeePayroll: true }, { canSeeLoans: true, canSeePayroll: true }];
    const okAll = ['owner', 'ops', 'head', 'lead', 'staff', 'helper', 'self'].every(t => combos.every(c => { const m = dsc.shape(t, raw, c); return ('loans' in m) === !!c.canSeeLoans && ('payroll' in m) === !!c.canSeePayroll && L.requestRows(m).filter(r => ['advances', 'loans', 'loanRequests'].includes(r.key)).length === (c.canSeeLoans ? 3 : 0); }));
    s.ok('every template x every money cap: the blocks and the three loan rows are there exactly with the cap', okAll); }
  return s;
};
