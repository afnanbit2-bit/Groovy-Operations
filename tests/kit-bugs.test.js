/* Bug Tracker screen of the new kit (js/activity.js "Bug Tracker, new look" block, ui-kit/src/logic/bugs.js, ui-kit/src/screens/BugTracker.tsx): plain node.
   Proves: the plain stat / filter / sort / export logic; the tiles, list and export count the kit shows EQUAL what today's page (js/shared.js,
   unedited) prints on the same bugs (every filter x every sort, owner and worker); flag off = today's page, byte for byte; the Fix sessions tab and
   a refused role stay today's; flag on = a host + the kit handed the visible bugs; a kit failure gives today's page back; a refused read is an
   error state, never an empty list; every button is today's window.bug* function; nothing is read or written by rendering.
   Not proved here: how it looks (the emulator browser run, notes/bugs-test-results.md). */
'use strict';
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { loadApp, suite } = require('./harness');
const ROOT = path.join(__dirname, '..');
const J = JSON.stringify;
const LS = { getItem: () => null, setItem() {}, removeItem() {} };
const OWNER = { uid: 'u1', u: 'afnan', name: 'Afnan', role: 'owner', email: 'afnan@groovy.op' };
const WORKER = { uid: 'u2', u: 'abbas', name: 'Abbas', role: 'worker' };
const NOW = Date.now(), D = 86400000;

function bugs() {
  const sev = ['critical', 'high', 'medium', 'low'], st = ['open', 'investigating', 'fixed', 'wont-fix', 'duplicate'];
  const out = [];
  for (let i = 0; i < 60; i++) {
    out.push({ _id: 'b' + i, title: 'Bug ' + i + (i === 3 ? ' <b>x</b>' : ''), description: 'd' + i, expectedBehavior: i % 2 ? 'e' + i : '', severity: sev[i % 4], status: st[(i * 3) % 5], category: ['ui', 'data', 'permission', 'calculation', 'missing-feature', 'other'][i % 6],
      reporterName: ['Raees', 'Abbas', 'Mustafa'][i % 3], reporterRole: 'worker', reportedBy: ['raees', 'abbas', 'mustafa'][i % 3], reportedAt: NOW - i * 3600000 * 5, pageWhereOccurred: 'Fabric Inventory',
      upvotes: i % 7 === 0 ? ['abbas', 'raees'] : i % 5 === 0 ? ['abbas'] : [], comments: i % 4 === 0 ? [{ by: 'Mustafa', at: NOW - 3600000, text: 'seen <i>it</i>' }] : [],
      resolvedAt: st[(i * 3) % 5] === 'fixed' ? NOW - (i % 12) * D : 0 });
  }
  out[5].comments = [{ by: 'Claude', at: NOW - 5000, text: '[CLAUDE_CODE_FIXED] did it' }]; out[5].screenshotUrl = 'https://res.cloudinary.example/a.jpg';
  out[7].screenshotUrl = 'javascript:alert(1)';
  return out;
}

function world(o) {
  o = o || {};
  const calls = [], writes = [], reads = [];
  const data = o.bugs || bugs();
  const globals = {
    localStorage: LS, showToast() {},
    getDocs: async (q) => { reads.push(q); if (o.refuse) { const e = new Error('Missing or insufficient permissions.'); e.code = 'permission-denied'; throw e; } return { docs: data.map(d => ({ id: d._id, data: () => { const { _id, ...r } = d; return r; } })) }; },
    query: (...a) => ({ q: a }), collection: (_d, n) => ({ n }), orderBy: () => ({}), limit: () => ({}),
    setDoc: async () => { writes.push('set'); }, addDoc: async () => { writes.push('add'); }, updateDoc: async () => { writes.push('update'); }, deleteDoc: async () => { writes.push('delete'); },
    _hrmTimeAgo: t => (t ? Math.round((NOW - t) / 3600000) + ' h ago' : ''),
  };
  if (o.kit) { globals.kitEnabled = k => (o.kitKey === undefined ? true : k === o.kitKey); globals.kitMount = (host, n, p, fb, key) => { calls.push({ host, n, p, fb, key }); return Promise.resolve(true); }; }
  const sess = o.session || OWNER;
  const app = loadApp({ files: ['js/shared.js', 'js/activity.js'], currentPage: 'bug-tracker', session: sess, globals });
  app.run('session=' + J(sess));
  if (!o.noload) app.run('allBugs=' + J(data) + ';bugsLoaded=true');
  return { app, calls, writes, reads };
}
const tick = () => new Promise(r => setTimeout(r, 15));
const rx = (re, s) => [...s.matchAll(re)].map(m => m[1]);

module.exports = async function () {
  const s = suite('kit-bugs');
  const L = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/bugs.js')).href);

  s.section('1 plain logic');
  const mk = (status, severity, resolvedAt, reportedAt, ups) => ({ status, severity, resolvedAt, reportedAt, upvotes: ups || [] });
  const mini = [mk('open', 'critical', 0, 3), mk('investigating', 'high', 0, 2), mk('fixed', 'critical', NOW - D, 5), mk('fixed', 'low', NOW - 9 * D, 4), mk('wont-fix', 'high', 0, 1), mk('duplicate', 'medium', 0, 6, ['a', 'b'])];
  s.eq('tiles: critical and high count only open + investigating; fixed = last 7 days; total = all', J(L.bugStats(mini, NOW)), J({ critical: 1, high: 1, open: 2, fixedWeek: 1, total: 6 }));
  s.eq('filter open = open + investigating', L.filterBugs(mini, 'open').length, 2);
  s.eq('filter critical counts fixed ones too (as today)', L.filterBugs(mini, 'critical').length, 2);
  s.eq('filter fixed', L.filterBugs(mini, 'fixed').length, 2);
  s.eq('unknown filter = all', L.filterBugs(mini, 'zzz').length, 6);
  s.eq('sort by severity, newest first inside a severity', L.sortBugs(mini, 'severity').map(b => b.reportedAt).join(), '5,3,2,1,6,4');
  s.eq('sort newest / oldest / upvotes', [L.sortBugs(mini, 'newest')[0].reportedAt, L.sortBugs(mini, 'oldest')[0].reportedAt, L.sortBugs(mini, 'upvotes')[0].upvotes.length].join(), '6,1,2');
  s.eq('export list drops fixed, won\'t fix and duplicate', L.exportable(mini, 'all').length, 2);
  s.eq('export follows the filter', L.exportable(mini, 'critical').length, 1);
  s.eq('parts grow by one part and stop at the total', L.nextShown(25, 60, 25) + ',' + L.nextShown(50, 60, 25), '50,60');
  s.eq('status colours: open + investigating pending, fixed cleared, others none (never red)', [L.statusTone('open'), L.statusTone('investigating'), L.statusTone('fixed'), L.statusTone('wont-fix'), L.statusTone('duplicate')].join(), 'pending,pending,cleared,,');
  s.eq('only web addresses become pictures', [L.safeUrl('https://a/b.png'), L.safeUrl('javascript:alert(1)'), L.safeUrl('data:text/html,x')].join('|'), 'https://a/b.png||');

  s.section('2 the kit\'s numbers and list equal today\'s page, on the same bugs');
  for (const sess of [OWNER, WORKER]) {
    const w = world({ session: sess });
    const m = () => JSON.parse(w.app.run('JSON.stringify(_bugKitModel())'));
    const model = m();
    const isOM = sess.role === 'owner';
    const old = (f, so) => { w.app.run('_bugFilter=' + J(f) + ';_bugSort=' + J(so) + ';_bugTab="bugs"'); return w.app.run('_bugOldRenderPage()'); };
    let o = old('all', 'severity');
    const tiles = rx(/font-size:25px;font-weight:700[^>]*>(\d+)<\/div>/g, o).map(Number);
    const st = L.bugStats(model.bugs, model.now);
    s.eq(sess.role + ': five tiles equal (critical, high, open, fixed this week, total)', st.critical + ',' + st.high + ',' + st.open + ',' + st.fixedWeek + ',' + st.total, tiles.join());
    s.eq(sess.role + ': a worker sees only their own bugs, an owner all', model.bugs.length, isOM ? 60 : 20);
    for (const f of L.FILTERS.map(x => x.key)) for (const so of L.SORTS.map(x => x.key)) {
      o = old(f, so);
      const oldIds = rx(/class="card bug-card[^"]*"[^>]*id="bug-card-([^"]*)"/g, o);
      const kitIds = L.listFor(model.bugs, f, so).map(b => b.id);
      const oldExp = isOM ? +/id="export-count-badge"[^>]*>(\d+)</.exec(o)[1] : 0;
      s.ok(sess.role + ' filter ' + f + ', sort ' + so + ': ' + oldIds.length + ' bugs, same ids, same order' + (isOM ? ', same export count' : ''), oldIds.join() === kitIds.join() && (!isOM || oldExp === L.exportable(model.bugs, f).length) && (kitIds.length > 0 || /No bugs match this filter/.test(o)));
    }
  }

  s.section('3 flag off = today\'s page, byte for byte; Fix sessions and other roles stay today\'s');
  { const w = world({});
    const same = () => w.app.run('renderBugTrackerPage()') === w.app.run('_bugOldRenderPage()');
    s.ok('no kitEnabled at all: the wrapper returns today\'s html', same());
    { // the kit relies on today's renderBugTrackerPage staying as it is (the wrapper in js/activity.js falls back to it and section 2 compares against it): test what it DOES, loading js/shared.js alone
      const sh = (sess, rows) => { const a = loadApp({ files: ['js/shared.js'], currentPage: 'bug-tracker', session: sess, globals: { localStorage: LS, showToast() {}, _hrmTimeAgo: () => '' } }); a.run('session=' + J(sess)); a.run('allBugs=' + J(rows || bugs()) + ';bugsLoaded=true;_bugTab="bugs"'); return a; };
      const page = (a, f, so, tab) => { a.run('_bugFilter=' + J(f || 'all') + ';_bugSort=' + J(so || 'severity') + ';_bugTab=' + J(tab || 'bugs')); return a.run('renderBugTrackerPage()'); };
      const ids = h => rx(/id="bug-card-([^"]*)"/g, h);
      const tiles = h => rx(/font-size:25px;font-weight:700[^>]*>(\d+)<\/div>/g, h).join();
      const row = (id, status, severity, reportedAt, extra) => Object.assign({ _id: id, title: id, status, severity, reportedAt, reportedBy: 'abbas', upvotes: [], comments: [] }, extra || {});
      const mini2 = [row('o1', 'open', 'critical', 3), row('i1', 'investigating', 'high', 2, { upvotes: ['a', 'b', 'c'] }), row('f1', 'fixed', 'critical', 5, { resolvedAt: NOW - D }), row('f2', 'fixed', 'low', 4, { resolvedAt: NOW - 9 * D }), row('w1', 'wont-fix', 'high', 1), row('d1', 'duplicate', 'medium', 6, { upvotes: ['a'] }), row('m1', 'open', 'medium', 7, { reportedBy: 'other' })];
      const own = sh(OWNER, mini2);
      s.eq('shared.js alone: five tiles = critical, high (open + investigating only), open, fixed in the last 7 days, total', tiles(page(own)), '1,1,3,1,7');
      s.eq('shared.js alone: severity sort = critical, high, medium, low, newest first inside a rank', ids(page(own, 'all', 'severity')).join(), 'f1,o1,i1,w1,m1,d1,f2');
      s.eq('shared.js alone: newest / oldest / most reported', [ids(page(own, 'all', 'newest')).join(), ids(page(own, 'all', 'oldest')).join(), ids(page(own, 'all', 'upvotes'))[0] + ids(page(own, 'all', 'upvotes'))[1]].join('|'), 'm1,d1,f1,f2,o1,i1,w1|w1,i1,o1,f2,f1,d1,m1|i1d1');
      s.eq('shared.js alone: filters open / critical / high / investigating / fixed', ['open', 'critical', 'high', 'investigating', 'fixed'].map(f => ids(page(own, f, 'newest')).join('+')).join('|'), 'm1+o1+i1|f1+o1|i1+w1|i1|f1+f2');
      s.ok('shared.js alone: a filter with no match says so', /No bugs match this filter/.test(page(sh(OWNER, [row('x', 'open', 'low', 1)]), 'critical')));
      s.ok('shared.js alone: an empty list says so, with all five tiles at 0', tiles(page(sh(OWNER, []))) === '0,0,0,0,0' && /No bugs match this filter/.test(page(sh(OWNER, []))));
      s.eq('shared.js alone: export count = filtered bugs minus fixed / wont-fix / duplicate; the export button only for an owner', [rx(/id="export-count-badge"[^>]*>(\d+)</g, page(own, 'all')).join(), rx(/id="export-count-badge"[^>]*>(\d+)</g, page(own, 'critical')).join(), rx(/id="export-count-badge"[^>]*>(\d+)</g, page(own, 'fixed')).join()].join('|'), '3|1|0');
      const wk = sh({ uid: 'u2', u: 'abbas', name: 'Abbas', role: 'worker' }, mini2);
      const wh = page(wk);
      s.eq('shared.js alone: a worker sees only their own bugs, in the tiles and the list, with no export button and no tabs', tiles(wh) + '|' + ids(wh).length + '|' + /export-count-badge/.test(wh) + '|' + /bugSetTab/.test(wh), '1,1,2,1,6|6|false|false');
      s.eq('shared.js alone: other roles are refused', ['store', 'qc', undefined].map(r => /Restricted/.test(page(sh({ uid: 'u3', u: 'x', name: 'X', role: r }, mini2)))).join(), 'true,true,true');
      s.ok('shared.js alone: a manager is treated like an owner (all bugs, export button)', ids(page(sh({ uid: 'u4', u: 'mgr', name: 'M', role: 'manager' }, mini2))).length === 7 && /export-count-badge/.test(page(sh({ uid: 'u4', u: 'mgr', name: 'M', role: 'manager' }, mini2))));
      const sessH = page(own, 'all', 'severity', 'sessions');
      s.ok('shared.js alone: the Fix sessions tab keeps the header and tiles but no bug list or filter bar', tiles(sessH) === '1,1,3,1,7' && !/bug-card-/.test(sessH) && !/bug-sort/.test(sessH) && /Bug Tracker/.test(sessH));
      s.ok('shared.js alone: the page keeps the five filter chips, the sort select and the window.bug* handlers the kit calls', ['all', 'open', 'critical', 'high', 'investigating', 'fixed'].every(f => page(own).includes("window.bugSetFilter('" + f + "')")) && /id="bug-sort"/.test(page(own)) && /window\.bugSetSort/.test(page(own)) && /window\.exportBugsForFix/.test(page(own)) && /window\.openBugReportModal/.test(page(own)));
      s.ok('shared.js alone: text from a bug is escaped in the card', !/<b>x<\/b>/.test(page(sh(OWNER, bugs()), 'all', 'newest')));
    }
    const k = world({ kit: true, kitKey: 'Other' });
    s.ok('kit on for another screen only: today\'s page', k.app.run('renderBugTrackerPage()') === k.app.run('_bugOldRenderPage()'));
    const t = world({ kit: true }); t.app.run('_bugTab="sessions"');
    s.ok('Fix sessions tab: today\'s page', t.app.run('renderBugTrackerPage()') === t.app.run('_bugOldRenderPage()'));
    const r = world({ kit: true, session: { uid: 'u3', u: 'x', name: 'X', role: 'store' } });
    s.eq('a role the page refuses still gets "Restricted."', /Restricted/.test(r.app.run('renderBugTrackerPage()')), true);
    const rd = world({}); const l = await rd.app.run('loadBugReports()'); s.eq('flag off: the loader is today\'s (one read, no error state)', rd.reads.length + ',' + rd.app.run('_bugKitReadErr'), '1,'); }

  s.section('4 flag on: host, hand-over, fallback, error state');
  { const w = world({ kit: true });
    const html = w.app.run('renderBugTrackerPage()');
    s.eq('a host div only', html, '<div id="bug-kit-host"></div>');
    s.eq('nothing is read or written by rendering', w.reads.length + ',' + w.writes.length, '0,0');
    const model = JSON.parse(w.app.run('JSON.stringify(_bugKitModel())'));
    s.ok('the model has plain strings, escaped by the screen (title with markup kept as text)', model.bugs.find(b => b.id === 'b3').title === 'Bug 3 <b>x</b>');
    s.ok('Claude-fixed marker found; a non-web screenshot is left to the screen to refuse', model.bugs.find(b => b.id === 'b5').fixedByClaude !== '' && model.bugs.find(b => b.id === 'b7').screenshot === 'javascript:alert(1)');
    s.eq('page size 25, filter / sort from the page\'s own variables', model.page + ',' + model.filter + ',' + model.sort, '25,all,severity');
    const ctx = w.app;
    await tick();   // the render's own setTimeout(_bugKitMount,0)
    s.eq('the kit is asked to draw BugTracker with the screen key', w.calls.length + ':' + (w.calls[0] && w.calls[0].n + ',' + w.calls[0].key), '1:BugTracker,BugTracker');
    w.calls[0].fb(); const fell = w.calls[0].host.innerHTML;
    s.ok('a kit failure draws today\'s page into the host', fell === ctx.run('_bugOldRenderPage()') && /Bug Tracker/.test(fell));
    // actions are today's functions
    const log = [];
    ctx.run('window.openBugReportModal=()=>globalThis.__log.push("report");window.bugUpvote=id=>globalThis.__log.push("up:"+id);window.bugAddComment=id=>globalThis.__log.push("cm:"+id);window.bugAssign=id=>globalThis.__log.push("as:"+id);window.bugUpdateStatus=(i,x)=>globalThis.__log.push("st:"+i+":"+x);window.bugMarkDuplicate=id=>globalThis.__log.push("du:"+id);window.verifyFix=id=>globalThis.__log.push("vf:"+id);window.exportBugsForFix=()=>globalThis.__log.push("ex");window.bugSetTab=t=>globalThis.__log.push("tab:"+t)'.replace(/globalThis\.__log/g, 'globalThis.__log'));
    ctx.run('globalThis.__log=[]');
    ctx.run('const A=_bugKitActions;A.report();A.upvote("b1");A.comment("b1");A.assign("b1");A.status("b1","fixed");A.duplicate("b1");A.verify("b1");A.exportFix();A.setTab("sessions")');
    s.eq('every button is today\'s window.bug* function', J(ctx.run('globalThis.__log')), J(['report', 'up:b1', 'cm:b1', 'as:b1', 'st:b1:fixed', 'du:b1', 'vf:b1', 'ex', 'tab:sessions']));
    ctx.run('_bugKitActions.remember({filter:"critical",sort:"newest",open:["b2","b4"]})');
    s.eq('the screen\'s filter, sort and open cards are kept in the page\'s variables for the next draw', ctx.run('_bugFilter+","+_bugSort+","+Object.keys(_bugExpanded).join("+")'), 'critical,newest,b2+b4');
    s.eq('writes made by all of that: none (the functions were stubbed; the kit itself writes nothing)', w.writes.length, 0); }
  { const w = world({ kit: true, refuse: true, noload: true });
    await w.app.run('loadBugReports()');
    s.ok('a refused read is an error state: message kept, list empty, loaded flag set', w.app.run('_bugKitReadErr') === 'permission-denied' && w.app.run('allBugs.length') === 0 && w.app.run('bugsLoaded') === true);
    s.eq('the model carries the error to the screen', JSON.parse(w.app.run('JSON.stringify(_bugKitModel())')).error, 'permission-denied');
    const o = world({ refuse: true, noload: true }); await o.app.run('loadBugReports()');
    s.eq('flag off: today\'s loader still swallows it (unchanged)', o.app.run('allBugs.length'), 0);
    const g = world({ kit: true, noload: true }); await g.app.run('loadBugReports()');
    s.eq('a good read: no error, bugs loaded', g.app.run('_bugKitReadErr') + '|' + g.app.run('allBugs.length'), '|60');
  }

  s.section('5 guards');
  { const tsx = fs.readFileSync(path.join(ROOT, 'ui-kit/src/screens/BugTracker.tsx'), 'utf8');
    s.ok('read-only: the screen has no Firebase, no fetch, no window handler', !/firebase|setDoc|addDoc|updateDoc|deleteDoc|fetch\(|window\./.test(tsx));
    const lg = fs.readFileSync(path.join(ROOT, 'ui-kit/src/logic/bugs.js'), 'utf8');
    s.ok('the logic touches no DOM, no Firebase', !/document\.|window\.|firebase|setDoc|addDoc|updateDoc|deleteDoc/.test(lg));
    const a = fs.readFileSync(path.join(ROOT, 'js/activity.js'), 'utf8');
    s.ok('the loader\'s query is today\'s: orderBy reportedAt desc on bug_reports', (a.match(/collection\(db,'bug_reports'\),orderBy\('reportedAt','desc'\)/g) || []).length === 1);
    s.ok('the kit file writes nothing (no setDoc / updateDoc in the new block)', !/setDoc|addDoc|updateDoc|deleteDoc/.test(a.slice(a.indexOf('Bug Tracker, new look'))));
    const e = require('fs').readdirSync(path.join(ROOT, 'ui-kit/src/screens')).map(d => { try { return fs.readFileSync(path.join(ROOT, 'ui-kit/src/screens', d, 'register.ts'), 'utf8'); } catch (e) { return ''; } }).join('\n');
    s.ok('BugTracker is registered in a kit group (screens/*/register.ts)', /BugTracker/.test(e)); }
  return s;
};
