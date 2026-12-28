/* Monitor screen of the new kit (js/activity.js hook + _monitorKitModel, ui-kit/src/logic/monitor.js, ui-kit/src/screens/Monitor.tsx): plain node.
   Proves: the plain range / grouping / tier / count logic; the counts the kit shows EQUAL the numbers today's Monitor page prints on the same rows
   (every preset, overview and every person's drilldown); flag off = today's page, unchanged; flag on = the kit is handed the rows the old page
   fetched; a kit failure gives the old page back; a failed or slow read keeps today's error + Retry; the screen writes nothing.
   Not proved here: how it looks (the emulator browser run, notes/monitor-test-results.md). */
'use strict';
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const harness = require('./harness');
const { loadApp, suite } = harness;
const ROOT = path.join(__dirname, '..');
const ME = { uid: 'u1', u: 'afnan', name: 'Afnan', role: 'owner', email: 'afnan@groovy.op' };
const LS = { getItem: () => null, setItem() {}, removeItem() {} };

const NOW = Date.now();
const H = 3600e3, D = 24 * H;
const midnight = (() => { const d = new Date(NOW); d.setHours(0, 0, 0, 0); return d.getTime(); })();
const todayTs = k => midnight + 1000 + k * 1000;      // always today, newest = highest k
// Names/usernames from USER_DEFS in js/auth.js (owner, manager and worker accounts) plus two unknown names.
const DOCS = [
  { id: 'd1', user: 'Afnan', u: 'afnan', action: 'Login', detail: 'Signed in', ts: todayTs(50) },
  { id: 'd2', user: 'Afnan', u: 'afnan', action: 'Login', detail: 'Signed in', ts: todayTs(40) },
  { id: 'd3', user: 'Afnan', u: 'afnan', action: 'Fabric In deleted', detail: 'x', ts: todayTs(30) },
  { id: 'd4', user: 'Mustafa', u: 'mustafa', action: 'Loan paused', detail: 'One loan paused', ts: todayTs(45) },
  { id: 'd5', user: 'Mustafa', u: 'mustafa', action: 'Payslip override', detail: '<i>x</i>', ts: todayTs(44) },
  { id: 'd6', user: 'Mustafa', u: 'mustafa', action: 'Fabric roll edited', detail: 'r', ts: NOW - 3 * D },
  { id: 'd7', user: 'Nida', action: 'Bug reported', detail: 'Save does nothing', ts: todayTs(20) },
  { id: 'd8', user: 'Imran', action: 'Invoice paid', detail: 'INV-912', ts: NOW - 2 * D },
  { id: 'd9', user: 'Imran', action: 'Stage updated', detail: 'b', ts: NOW - 40 * D },
  { id: 'd10', user: '', action: 'Login', detail: 'anon', ts: todayTs(10) },
  { id: 'd11', user: 'Old', action: 'Hold reason set', detail: 'no ts', date: '01/01/2026' },
];
// 40 watched rows so the panel cap (8 + "more") is exercised
for (let i = 0; i < 12; i++) DOCS.push({ id: 'w' + i, user: 'Mustafa', u: 'mustafa', action: 'Loan created', detail: 'L' + i, ts: todayTs(100 + i) });
DOCS.sort((a, b) => (b.ts || 0) - (a.ts || 0));

function world(o) {
  o = o || {};
  const calls = [], writes = [];
  const globals = {
    localStorage: LS,
    getDocs: o.getDocs || (async () => ({ docs: (o.docs || DOCS).map(d => ({ id: d.id, data: () => { const { id, ...r } = d; return r; } })) })),
    query: () => ({}), collection: () => ({}), orderBy: () => ({}), limit: () => ({}),
    setDoc: async (r, p) => { writes.push(p); }, addDoc: async (r, p) => { writes.push(p); }, updateDoc: async (r, p) => { writes.push(p); }, deleteDoc: async () => { writes.push('delete'); },
  };
  if (o.kit) { globals.kitEnabled = () => true; globals.kitMount = (host, n, p, fb) => { calls.push({ host, n, p, fb }); return Promise.resolve(true); }; }
  const app = loadApp({ files: ['js/shared.js', 'js/auth.js', 'js/activity.js'], currentPage: 'monitor', session: o.session || ME, globals });
  app.run('session=' + JSON.stringify(o.session || ME));   // shared.js declares its own `session` (null) when it loads
  return { app, calls, writes };
}

/** The numbers today's overview page prints. */
function oldOverview(html) {
  const tiles = [...html.matchAll(/font-size:23px;font-weight:800[^>]*>(\d+)<\/div>/g)].map(m => +m[1]);
  const people = [...html.matchAll(/monitorOpenPerson\('([^']*)'\)">\s*<div style="display:flex;align-items:center;gap:10px">[\s\S]*?(\d+) actions?\s*·[\s\S]*?(?:⚠ (\d+) watched)?[\s\S]*?<\/div>\s*<\/div>\s*<div style="color:var\(--muted\);font-size:19px/g)];
  return { tiles };
}

module.exports = async function () {
  const s = suite('kit-monitor');
  const L = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/monitor.js')).href);

  s.section('1 range');
  const T = (d, h, m) => new Date(2026, 11, d, h, m).getTime();
  const now = T(26, 12, 0);
  s.eq('today starts at local midnight', L.rangeMs({ preset: 'today' }, now)[0], T(26, 0, 0));
  s.eq('this week = the last 7 days', L.rangeMs({ preset: 'week' }, now)[0], now - 7 * D);
  s.eq('this month starts on the 1st', L.rangeMs({ preset: 'month' }, now)[0], T(1, 0, 0));
  s.eq('all time starts at 0', L.rangeMs({ preset: 'all' }, now)[0], 0);
  s.eq('custom: from the start of the day to 23:59:59 of the end day', JSON.stringify(L.rangeMs({ preset: 'custom', from: '2026-12-20', to: '2026-12-22' }, now)), JSON.stringify([T(20, 0, 0), new Date('2026-12-22T23:59:59').getTime()]));
  s.eq('custom with only a start runs to now', L.rangeMs({ preset: 'custom', from: '2026-12-20', to: '' }, now)[1], now);

  s.section('2 grouping, tiers and counts (small fixed set)');
  const cats = [{ key: 'auth', label: 'Sign-in' }, { key: 'delete', label: 'Delete' }, { key: 'money', label: 'Approve / Money' }, { key: 'create', label: 'Create' }];
  const row = (id, user, u, action, ts, typeKey, watched, tier) => ({ id, user, u, action, detail: 'd', ts, dateText: '', typeKey, typeLabel: typeKey, watched: !!watched, tier });
  const R = [
    row('1', 'Sam', 'sam', 'Login', T(26, 8, 0), 'auth', false, 0),
    row('2', 'Mus', 'mus', 'Loan paused', T(26, 7, 0), 'money', true, 1),
    row('3', 'Sam', 'sam', 'Fabric In deleted', T(26, 6, 0), 'delete', false, 0),
    row('4', 'Nid', '', 'Bug reported', T(26, 5, 0), 'create', false, 2),
    row('5', '', '', 'Login', T(26, 4, 0), 'auth', false, 2),
    row('6', 'Mus', 'mus', 'Loan created', T(20, 4, 0), 'money', true, 1),
  ];
  const ov = L.overview(R, '', cats);
  s.eq('actions in range', ov.actions, 6);
  s.eq('active accounts (a blank user counts once, as "Unknown")', ov.accounts, 4);
  s.eq('watched count', ov.watched, 2);
  s.eq('tier order and names', ov.tiers.map(t => t.label + ':' + t.people.map(p => p.name).join('+')).join(' | '), 'Owners:Sam | Managers:Mus | Everyone else:Nid+Unknown');
  s.eq('a person card: count, watched, category chips in category order', JSON.stringify(ov.tiers[0].people[0].chips.map(c => c.key + c.count)) + ov.tiers[0].people[0].count, JSON.stringify(['auth1', 'delete1']) + 2);
  s.eq('the watched person carries the watched count', ov.tiers[1].people[0].watched, 2);
  s.eq('overview search narrows by person name only', L.overview(R, 'mu', cats).tiers.flatMap(t => t.people.map(p => p.name)).join(), 'Mus');
  s.eq('overview search does not look at actions', L.overview(R, 'paused', cats).matches, 0);
  const dd = L.drilldown(R, 'Sam', '', cats);
  s.eq('drilldown: total, sections in category order', dd.total + ':' + dd.sections.map(x => x.key + x.rows.length).join(), '2:auth1,delete1');
  s.eq('drilldown search matches the action', L.drilldown(R, 'Mus', 'created', cats).shown, 1);
  s.eq('drilldown search matches the detail', L.drilldown(R, 'Mus', 'D', cats).shown, 2);
  s.eq('the header count ignores the search (as the old page)', L.drilldown(R, 'Mus', 'created', cats).total, 2);
  s.eq('drilldown of "Unknown" finds the blank-user rows', L.drilldown(R, 'Unknown', '', cats).total, 1);
  const many = Array.from({ length: 11 }, (_, i) => row('m' + i, 'Mus', 'mus', 'Loan created', T(26, 1, i), 'money', true, 1));
  const om = L.overview(many, '', cats);
  s.eq('the watched panel shows 8, "+3 more"', om.watchedShown.length + '/' + om.watchedMore, '8/3');
  s.eq('empty range: zero everything', JSON.stringify([L.overview([], '', cats).actions, L.overview([], '', cats).accounts, L.overview([], '', cats).matches]), JSON.stringify([0, 0, 0]));
  s.ok('incomplete note only when the fetch was full AND the range starts before its oldest row', L.mayBeIncomplete(R, 6, { preset: 'all' }, now) === true && L.mayBeIncomplete(R, 1000, { preset: 'all' }, now) === false && L.mayBeIncomplete(R, 6, { preset: 'today' }, now) === false);
  s.eq('when text', L.whenText(T(26, 8, 30)), '26 Dec, 08:30');
  s.eq('when text falls back to the stored date', L.whenText(0, '01/01/2026'), '01/01/2026');

  s.section('3 flag off: today\'s Monitor page, unchanged');
  let oldHtml;
  { const w = world();
    await w.app.run('loadMonitor()');
    const h = oldHtml = w.app.el('main-content').innerHTML;
    s.ok('title and filter bar', /Monitor/.test(h) && /Today/.test(h) && /This Week/.test(h));
    s.ok('no kit host, no kitMount', !/monitor-kit-host/.test(h) && w.calls.length === 0);
    s.ok('a non-owner still gets "Owners only." and nothing is fetched', await (async () => { const x = world({ session: { uid: 'u2', u: 'abbas', name: 'Abbas', role: 'worker' } }); await x.app.run('loadMonitor()'); return /Owners only\./.test(x.app.el('main-content').innerHTML) && !/monitor-kit-host/.test(x.app.el('main-content').innerHTML); })()); }

  s.section('4 flag on: the same rows go to the kit; counts equal today\'s page');
  { const w = world({ kit: true });
    await w.app.run('loadMonitor()');
    s.ok('the page holds only the kit host', w.app.el('main-content').innerHTML === '<div id="monitor-kit-host"></div>');
    s.ok('kitMount got the Monitor screen, with only {vm}', w.calls.length === 1 && w.calls[0].n === 'Monitor' && Object.keys(w.calls[0].p).join() === 'vm');
    const vm = w.calls[0].p.vm;
    s.eq('same number of rows as the old page fetched', vm.rows.length, DOCS.length);
    s.eq('same fetch limit', vm.fetchLimit, 1000);
    s.eq('categories in the old order', vm.cats.map(c => c.key).join(), 'auth,delete,money,edit,create,other');
    s.eq('watch label from the old function', vm.watchLabel, w.app.run('_monitorWatchLabel()'));
    const by = id => vm.rows.find(r => r.id === id);
    s.ok('Mustafa pausing a loan is watched; a login is not', by('d4').watched === true && by('d1').watched === false);
    s.eq('tiers come from _monitorRoleTier (owner 0, manager 1, unknown 2)', [by('d1').tier, by('d4').tier, by('d7').tier].join(), '0,1,2');
    s.eq('the detail is raw text (React escapes it)', by('d5').detail, '<i>x</i>');
    s.eq('a row with no ts keeps its stored date text', by('d11').dateText, '01/01/2026');

    // counts: the kit's logic on the kit's rows vs the numbers today's page prints, for every preset
    const cats2 = vm.cats;
    for (const preset of ['today', 'week', 'month', 'all']) {
      const o = world();
      await o.app.run('loadMonitor()');
      o.app.run(`_monitorFilter={preset:${JSON.stringify(preset)},from:'',to:''};_renderMonitorPage()`);
      const html = o.app.el('main-content').innerHTML;
      const nums = oldOverview(html).tiles;
      const range = L.inRange(vm.rows, { preset }, vm.now);
      const k = L.overview(range, '', cats2);
      s.eq(preset + ': actions / accounts / watched tiles equal the old page', JSON.stringify([k.actions, k.accounts, k.watched]), JSON.stringify(nums));
      // every person: old card count, watched, chips
      const oldCards = html.split("monitorOpenPerson('").slice(1).map(c => c).filter(c => /^[^']*'\)">\s*<div style="display:flex;align-items:center;gap:10px">/.test(c));
      const kitPeople = k.tiers.flatMap(t => t.people);
      s.eq(preset + ': the same people, in the same order, with the same action counts', JSON.stringify(oldCards.map(c => { const nm = c.slice(0, c.indexOf("'")).replace(/&#39;/g, "'"); return nm + ':' + (c.match(/(\d+) actions?\s*·/) || [])[1]; })), JSON.stringify(kitPeople.map(p => p.name + ':' + p.count)));
      s.eq(preset + ': watched count per person', JSON.stringify(oldCards.map(c => (c.match(/⚠ (\d+) watched/) || [0, 0])[1] * 1)), JSON.stringify(kitPeople.map(p => p.watched)));
      s.eq(preset + ': category chips per person', JSON.stringify(oldCards.map(c => [...c.slice(0, c.indexOf('</div>\n      </div>\n        <div style="color')).matchAll(/ (\d+)<\/span>/g)].map(m => +m[1]).join('+'))), JSON.stringify(kitPeople.map(p => p.chips.map(x => x.count).join('+'))));
      // every person's drilldown count
      for (const p of kitPeople) {
        o.app.run(`window.monitorOpenPerson(${JSON.stringify(p.name)})`);
        const dh = o.app.el('main-content').innerHTML;
        const oldN = +((dh.match(/(\d+) actions? in range/) || [])[1]);
        const d = L.drilldown(range, p.name, '', cats2);
        const oldSecs = [...dh.matchAll(/font-weight:700;color:#[0-9a-f]+">([^<]+)<\/span><span style="font-size:12px;color:var\(--muted\)">· (\d+)<\/span>/g)].map(m => m[1] + ':' + m[2]);
        s.eq(preset + ' / ' + p.name + ': drilldown total and per-category counts equal the old page', oldN + '|' + oldSecs.join(','), d.total + '|' + d.sections.map(x => x.label + ':' + x.rows.length).join(','));
        o.app.run("window.monitorBackToOverview()");
      }
    }
    s.ok('the screen was handed nothing it could write with, and nothing was written', w.writes.length === 0); }

  s.section('5 the kit fails: today\'s page comes back');
  { const w = world({ kit: true });
    w.app.run(`kitMount=(host,n,p,fb)=>{fb();return Promise.resolve(false);}`);
    await w.app.run('loadMonitor()');
    const h = w.app.el('main-content').innerHTML;
    s.ok('old page drawn (filter bar and stat tiles)', /This Week/.test(h) && /Actions in range/.test(h) && !/monitor-kit-host/.test(h)); }
  { const w = world({ kit: true, docs: [] });
    await w.app.run('loadMonitor()');
    s.eq('no rows: the kit gets zero rows (it shows its own empty state)', w.calls[0].p.vm.rows.length, 0); }

  s.section('6 a failed read keeps today\'s error and Retry (kit not involved)');
  { const w = world({ kit: true, getDocs: async () => { throw new Error('Missing or insufficient permissions'); } });
    await w.app.run('loadMonitor()');
    const h = w.app.el('main-content').innerHTML;
    s.ok('error line + Retry button, no kit host', /Error: Missing or insufficient permissions/.test(h) && /window\.loadMonitor\(\)/.test(h) && w.calls.length === 0); }

  s.section('7 guards');
  { const tsx = fs.readFileSync(path.join(ROOT, 'ui-kit/src/screens/Monitor.tsx'), 'utf8');
    s.ok('read-only: the screen has no write call, no Firebase, no fetch, no window handler', !/firebase|setDoc|addDoc|updateDoc|deleteDoc|fetch\(|window\./.test(tsx));
    const lg = fs.readFileSync(path.join(ROOT, 'ui-kit/src/logic/monitor.js'), 'utf8');
    s.ok('the logic touches no DOM, no Firebase', !/document\.|window\.|firebase|setDoc|addDoc|updateDoc|deleteDoc/.test(lg));
    const a = fs.readFileSync(path.join(ROOT, 'js/activity.js'), 'utf8');
    s.ok('the query is unchanged: orderBy ts desc, limit _MONITOR_FETCH_LIMIT', /collection\(db,'activity'\),orderBy\('ts','desc'\),limit\(_MONITOR_FETCH_LIMIT\)/.test(a));
    const e = require('fs').readdirSync(path.join(ROOT, 'ui-kit/src/screens')).map(d => { try { return fs.readFileSync(path.join(ROOT, 'ui-kit/src/screens', d, 'register.ts'), 'utf8'); } catch (e) { return ''; } }).join('\n');
    s.ok('Monitor is registered in a kit group (screens/*/register.ts)', /Monitor/.test(e)); }
  return s;
};
