/* Activity screen of the new kit (js/activity.js hook, ui-kit/src/logic/activity.js, ui-kit/src/screens/Activity.tsx): plain node.
   Proves: the plain filter / sort / per-day count logic; flag off = the old Activity Log page, unchanged; flag on = the kit is handed the
   SAME rows the old page lists (same count), classified by activity.js's own categorizer; a kit failure gives the old page back;
   the screen writes nothing. Not proved here: how it looks (the emulator browser run, notes/first-screens-test-results.md). */
'use strict';
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const harness = require('./harness');
const { loadApp, suite } = harness;
const ROOT = path.join(__dirname, '..');
const ME = { uid: 'u1', u: 'afnan', name: 'Afnan', role: 'owner', email: 'afnan@groovy.op' };

const T = (d, h, m) => new Date(2026, 11, d, h, m).getTime();   // local time, Dec 2026
const DOCS = [
  { id: 'a1', user: 'Sameer', u: 'sameer', action: 'Login', detail: 'Signed in', ts: T(26, 8, 30), date: '26/12/2026' },
  { id: 'a2', user: 'Mehwish', action: 'Bug reported', detail: 'Save button does nothing', ts: T(26, 7, 40) },
  { id: 'a3', user: 'Mustafa', u: 'mustafa', action: 'Loan paused', detail: 'One loan paused', ts: T(26, 6, 50) },
  { id: 'a4', user: 'Nida', action: 'Fabric roll deleted', detail: 'Roll R-118', ts: T(25, 23, 28) },
  { id: 'a5', user: 'Imran', action: 'Invoice paid', detail: '<b>INV-912</b>', ts: T(25, 3, 2) },
  { id: 'a6', user: 'Old', action: 'Stage updated', detail: 'no ts, only a date', date: '01/01/2026' },
];
function world(o) {
  o = o || {};
  const calls = [], writes = [];
  const globals = {
    getDocs: async () => ({ docs: (o.docs || DOCS).map(d => ({ id: d.id, data: () => d })) }),
    query: () => ({}), collection: () => ({}), orderBy: () => ({}), limit: () => ({}),
    gvLoaderSection: () => '', _monitorEsc: undefined,
    setDoc: async (r, p) => { writes.push(p); }, addDoc: async (r, p) => { writes.push(p); }, updateDoc: async (r, p) => { writes.push(p); }, deleteDoc: async () => { writes.push('delete'); },
  };
  if (o.kit) { globals.kitEnabled = () => true; globals.kitMount = (host, n, p, fb) => { calls.push({ host, n, p, fb }); return Promise.resolve(true); }; }
  const app = loadApp({ files: ['js/activity.js'], currentPage: 'activity', session: ME, globals });
  return { app, calls, writes };
}

module.exports = async function () {
  const s = suite('kit-activity');
  const L = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/activity.js')).href);
  const row = (id, user, action, detail, ts, typeKey, typeLabel, watched) => ({ id, user, action, detail, ts, dateText: '', typeKey, typeLabel, watched: !!watched });
  const R = [
    row('1', 'Sameer', 'Login', 'Signed in', T(26, 8, 30), 'auth', 'Sign-in'),
    row('2', 'Mehwish', 'Bug reported', 'Save button does nothing', T(26, 7, 40), 'create', 'Create'),
    row('3', 'Imran', 'Loan paused', 'One loan paused', T(26, 6, 50), 'money', 'Approve / Money', true),
    row('4', 'Nida', 'Hold reason set', '#5527', T(25, 23, 28), 'create', 'Create'),
    row('5', 'Hania', 'QC lot voided', 'PO-2439', T(25, 4, 56), 'delete', 'Delete', true),
    row('6', 'Old', 'Stage updated', 'x', 0, 'edit', 'Edit'),
  ];

  s.section('1 filter');
  s.eq('no filter keeps all', L.filterRows(R).length, 6);
  s.eq('search matches the person', L.filterRows(R, { q: 'sameer' }).map(r => r.id).join(), '1');
  s.eq('search matches the action, any case', L.filterRows(R, { q: 'LOAN' }).map(r => r.id).join(), '3');
  s.eq('search matches the detail', L.filterRows(R, { q: '#5527' }).map(r => r.id).join(), '4');
  s.eq('type filter', L.filterRows(R, { type: 'create' }).map(r => r.id).join(), '2,4');
  s.eq('person filter', L.filterRows(R, { person: 'Nida' }).map(r => r.id).join(), '4');
  s.eq('filters combine (AND)', L.filterRows(R, { type: 'create', q: 'bug' }).map(r => r.id).join(), '2');
  s.eq('nothing matches -> empty', L.filterRows(R, { q: 'zzz' }).length, 0);
  s.eq('a blank search is no search', L.filterRows(R, { q: '   ' }).length, 6);

  s.section('2 sort');
  s.eq('newest first by default', L.sortRows(R).map(r => r.id).join(), '1,2,3,4,5,6');
  s.eq('oldest first', L.sortRows(R, 'when', 'asc').map(r => r.id).join(), '6,5,4,3,2,1');
  s.eq('by person, a to z', L.sortRows(R, 'person', 'asc').map(r => r.user).join(), 'Hania,Imran,Mehwish,Nida,Old,Sameer');
  s.ok('stable for equal keys', L.sortRows([R[1], R[3]], 'action', 'asc').length === 2);
  s.ok('sorting does not change the input', R[0].id === '1' && (L.sortRows(R, 'person', 'asc'), R[0].id === '1'));
  s.eq('clicking a new column: When starts newest first, text starts a to z', JSON.stringify([L.nextSort({ col: 'person', dir: 'asc' }, 'when'), L.nextSort({ col: 'when', dir: 'desc' }, 'person')]), JSON.stringify([{ col: 'when', dir: 'desc' }, { col: 'person', dir: 'asc' }]));
  s.eq('clicking the same column flips it', L.nextSort({ col: 'person', dir: 'asc' }, 'person').dir, 'desc');

  s.section('3 counts per day (the page header)');
  const c = L.countsByDay(R);
  s.eq('total', c.total, 6);
  s.eq('days, newest first, "" for no time stored', JSON.stringify(c.days), JSON.stringify([{ day: '2026-12-26', count: 3 }, { day: '2026-12-25', count: 2 }, { day: '', count: 1 }]));
  s.eq('the day counts add up to the total', c.days.reduce((n, d) => n + d.count, 0), c.total);
  s.eq('a filter changes the counts the same way', L.countsByDay(L.filterRows(R, { type: 'create' })).total, 2);
  s.eq('day label: today', L.dayLabel('2026-12-26', T(26, 12, 0)), 'Today');
  s.eq('day label: yesterday', L.dayLabel('2026-12-25', T(26, 12, 0)), 'Yesterday');
  s.eq('day label: older', L.dayLabel('2026-12-20', T(26, 12, 0)), '20 Dec 2026');
  s.eq('day label: no time', L.dayLabel(''), 'Earlier');
  s.eq('when text', L.whenText(T(26, 8, 30)), '26 Dec, 08:30');
  s.eq('when text falls back to the stored date', L.whenText(0, '01/01/2026'), '01/01/2026');
  const f = L.facets(R);
  s.eq('facets: types in first-seen order', f.types.map(t => t.key).join(), 'auth,create,money,delete,edit');
  s.eq('facets: people a to z', f.people.join(), 'Hania,Imran,Mehwish,Nida,Old,Sameer');

  s.section('4 flag off: the old Activity Log page, unchanged');
  { const w = world();
    await w.app.run('loadActivity()');
    const h = w.app.el('main-content').innerHTML;
    s.ok('header and the old count line', /Activity Log/.test(h) && /6 recent actions/.test(h));
    s.ok('every row is listed in the old markup', DOCS.every(d => h.indexOf(d.action) > -1));
    s.ok('the old page escapes the detail', /&lt;b&gt;INV-912/.test(h) && !/<b>INV-912/.test(h));
    s.ok('no kit host, no kitMount', !/activity-kit-host/.test(h) && w.calls.length === 0); }

  s.section('5 flag on: the same rows go to the kit');
  { const w = world({ kit: true });
    await w.app.run('loadActivity()');
    s.ok('the page holds only the kit host', w.app.el('main-content').innerHTML === '<div id="activity-kit-host"></div>');
    s.ok('kitMount got the Activity screen', w.calls.length === 1 && w.calls[0].n === 'Activity');
    const vm = w.calls[0].p.vm;
    s.eq('same number of rows as the old page lists', vm.rows.length, DOCS.length);
    s.eq('same count per day as the old rows', JSON.stringify(L.countsByDay(vm.rows).days), JSON.stringify(L.countsByDay(DOCS.map(d => ({ ts: d.ts || 0 }))).days));
    const by = id => vm.rows.find(r => r.id === id);
    s.eq('type comes from _monitorCategorize: Login = Sign-in', by('a1').typeLabel, 'Sign-in');
    s.eq('Fabric roll deleted = Delete', by('a4').typeKey, 'delete');
    s.eq('Invoice paid = Approve / Money', by('a5').typeKey, 'money');
    s.ok('Mustafa pausing a loan is Watched (the monitor rule)', by('a3').watched === true);
    s.ok('a normal row is not', by('a1').watched === false);
    s.eq('the detail is raw text (React escapes it)', by('a5').detail, '<b>INV-912</b>');
    s.eq('a row with no ts keeps its stored date text', by('a6').dateText, '01/01/2026');
    s.ok('the screen was handed nothing it could write with', Object.keys(w.calls[0].p).join() === 'vm' && w.writes.length === 0); }

  s.section('6 the kit fails: the old page comes back');
  { const w = world({ kit: true });
    w.app.run(`kitMount=(host,n,p,fb)=>{fb();return Promise.resolve(false);}`);
    await w.app.run('loadActivity()');
    const h = w.app.el('main-content').innerHTML;
    s.ok('old page drawn, 6 recent actions', /6 recent actions/.test(h) && /Login/.test(h)); }
  { const w = world({ kit: true, docs: [] });
    await w.app.run('loadActivity()');
    s.eq('empty day: the kit gets zero rows (it shows its own empty state)', w.calls[0].p.vm.rows.length, 0); }
  { const w = world();
    w.app.run(`getDocs=async()=>{throw new Error('Missing or insufficient permissions')}`);
    await w.app.run('loadActivity()');
    s.ok('a denied read shows the old error line', /Error: Missing or insufficient permissions/.test(w.app.el('main-content').innerHTML)); }

  s.section('7 guards');
  { const tsx = fs.readFileSync(path.join(ROOT, 'ui-kit/src/screens/Activity.tsx'), 'utf8');
    s.ok('read-only: the screen has no write call, no Firebase, no fetch', !/firebase|setDoc|addDoc|updateDoc|deleteDoc|fetch\(|window\./.test(tsx));
    const a = fs.readFileSync(path.join(ROOT, 'js/activity.js'), 'utf8');
    s.ok('the query is unchanged: orderBy ts desc, limit 150', /collection\(db,'activity'\),orderBy\('ts','desc'\),limit\(150\)/.test(a)); }
  return s;
};
