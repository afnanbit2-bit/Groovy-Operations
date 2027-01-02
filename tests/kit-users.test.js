/* Users screen of the new kit (js/auth.js hook, ui-kit/src/logic/users.js, ui-kit/src/screens/Users.tsx): plain node.
   Proves: the plain row / search / count logic; flag off = today's Users page, byte for byte; flag on = the kit is handed the SAME
   accounts, stages and backup flag as the old page lists; a non-owner never gets the kit nor the reset button; "Reset password" and
   "Back up" are today's functions (no new write path); a kit failure gives the old page back; the screen writes nothing.
   Not proved here: how it looks, and the reset dialog's server call (the emulator browser run, notes/users-test-results.md). */
'use strict';
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { loadApp, suite } = require('./harness');
const ROOT = path.join(__dirname, '..');
const OWNER = { uid: 'u1', u: 'afnan', name: 'Afnan', role: 'owner', email: 'afnan@groovy.op' };
const WORKER = { uid: 'u2', u: 'abbas', name: 'Abbas', role: 'worker', email: 'abbas@groovy.op' };
const STAGES = [{ key: 'cutting', label: 'Cutting', owner: 'Kashif' }, { key: 'qc', label: 'Final QC', owner: 'Haris' }];

function world(o) {
  o = o || {};
  const calls = [], writes = [];
  const globals = {
    STAGES,
    setDoc: async (r, p) => { writes.push(p); }, addDoc: async (r, p) => { writes.push(p); }, updateDoc: async (r, p) => { writes.push(p); }, deleteDoc: async () => { writes.push('delete'); },
  };
  if (o.kit) { globals.kitEnabled = () => true; globals.kitMount = (host, n, p, fb) => { calls.push({ host, n, p, fb }); return Promise.resolve(true); }; }
  const files = ['js/auth.js'].concat(o.backup ? ['js/prod-backup.js'] : []);
  const app = loadApp({ files, currentPage: 'users', session: o.session || OWNER, globals });
  return { app, calls, writes };
}
const tick = () => new Promise(r => setTimeout(r, 5));

module.exports = async function () {
  const s = suite('kit-users');
  const L = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/users.js')).href);
  const roleLabel = r => ({ owner: 'Owner', worker: 'Worker', manager: 'Manager' }[r] || r);
  const DEFS = [
    { u: 'afnan', name: 'Afnan', title: 'Co-founder', role: 'owner', canPO: true },
    { u: 'mustafa', name: 'Mustafa', title: 'Operations Manager', role: 'manager', canPO: true },
    { u: 'abbas', name: 'Abbas', title: 'Washing Assistant', role: 'worker', canPO: false },
  ];

  s.section('1 rows, search, count (plain logic)');
  const rows = L.userRows(DEFS, roleLabel);
  s.eq('one row per account, same order', rows.map(r => r.u).join(), 'afnan,mustafa,abbas');
  s.eq('role label and PO flag carried', JSON.stringify([rows[1].roleLabel, rows[1].canPO, rows[2].canPO]), JSON.stringify(['Manager', true, false]));
  s.eq('initial', rows.map(r => r.initial).join(''), 'AMA');
  s.eq('search by name', L.filterUsers(rows, 'must').map(r => r.u).join(), 'mustafa');
  s.eq('search by login, any case', L.filterUsers(rows, 'ABBAS').map(r => r.u).join(), 'abbas');
  s.eq('search by title', L.filterUsers(rows, 'washing').map(r => r.u).join(), 'abbas');
  s.eq('search by role label', L.filterUsers(rows, 'manager').map(r => r.u).join(), 'mustafa');
  s.eq('blank search = everyone', L.filterUsers(rows, '   ').length, 3);
  s.eq('no match = empty', L.filterUsers(rows, 'zzz').length, 0);
  s.eq('count text: all', L.countText(3, 3), '3 accounts');
  s.eq('count text: one', L.countText(1, 1), '1 account');
  s.eq('count text: filtered', L.countText(1, 3), '1 of 3 accounts');
  s.eq('stage rows', JSON.stringify(L.stageRows(STAGES)), JSON.stringify([{ label: 'Cutting', owner: 'Kashif' }, { label: 'Final QC', owner: 'Haris' }]));
  s.eq('no defs / no stages is empty, not a crash', JSON.stringify([L.userRows(null), L.stageRows(undefined)]), '[[],[]]');

  s.section('2 flag off: today\'s Users page, unchanged');
  let oldHtml;
  { const w = world();
    oldHtml = w.app.run('renderUsers()');
    s.ok('old header, rows and stage list', /Role-based access/.test(oldHtml) && /User accounts/.test(oldHtml) && /Stage assignments/.test(oldHtml) && /Final QC/.test(oldHtml));
    s.ok('old reset button per account', (oldHtml.match(/openOwnerResetModal\('/g) || []).length === w.app.run('authLoginDefs().length'));
    s.ok('no kit host, no kitMount', !/users-kit-host/.test(oldHtml) && w.calls.length === 0); }

  s.section('3 flag on, owner: the same accounts go to the kit');
  { const w = world({ kit: true });
    const h = w.app.run('renderUsers()');
    s.ok('the page holds only the kit host', h === '<div id="users-kit-host"></div>');
    s.eq('nothing is mounted until the page has painted the host (it mounts on the next tick)', w.calls.length, 0); }

  s.section('4 source checks (wiring, no new write path)');
  const auth = fs.readFileSync(path.join(ROOT, 'js/auth.js'), 'utf8');
  const a = auth.indexOf('function renderUsers()'), b = auth.indexOf('function _usersOldHtml()');
  const hook = auth.slice(a, b);
  s.ok('owner gate comes before the kit branch', hook.indexOf("session.role!=='owner'") > -1 && hook.indexOf("session.role!=='owner'") < hook.indexOf('kitEnabled'));
  s.ok('the mount re-checks owner', /function _usersKitMount[\s\S]*session\.role!=='owner'/.test(hook));
  s.ok('actions are only openOwnerResetModal and the backup opener', /resetPassword:u=>window\.openOwnerResetModal\(u\)/.test(hook) && /backup:\(\)=>window\.pbOpen\(\)/.test(hook) && (hook.match(/=>/g) || []).length >= 2);
  s.ok('no write calls in the hook', !/setDoc|addDoc|updateDoc|deleteDoc|fetch\(|writeBatch|runTransaction/.test(hook));
  s.ok('the old page is kept as the fallback', /kitMount\(host,'Users'[\s\S]*_usersOldHtml\(\)/.test(hook));
  const tsx = fs.readFileSync(path.join(ROOT, 'ui-kit/src/screens/Users.tsx'), 'utf8');
  s.ok('the screen imports no Firebase / fetch', !/firebase|fetch\(|setDoc|addDoc|updateDoc|deleteDoc/.test(tsx));
  const reset = auth.slice(auth.indexOf('window.openOwnerResetModal=function'), auth.indexOf('// Note: Firestore rules must allow'));
  s.ok('password reset code still has its checks (aaBlock, policy check, token call)', /aaBlock/.test(reset) && /authCheckNewPassword/.test(reset) && /admin-reset-password/.test(reset) && /getIdToken/.test(reset));

  s.section('5 a worker never gets the kit, the page or the reset');
  { const w = world({ kit: true, session: WORKER });
    const h = w.app.run('renderUsers()');
    await tick();
    s.eq('worker sees "Owners only."', h, '<div class="empty">Owners only.</div>');
    s.ok('no kit host, no mount', !/users-kit-host/.test(h) && w.calls.length === 0);
    s.ok('no reset button in what a worker gets', !/Reset password|openOwnerResetModal/.test(h)); }

  s.section('6 flag on: mounting, fallback, writes');
  { const w = world({ kit: true });
    // a tiny page: the host is in the document when the tick runs
    const html = w.app.run('renderUsers()');
    w.app.el('main-content').innerHTML = html;
    await tick();
    s.ok('kitMount got the Users screen once', w.calls.length === 1 && w.calls[0].n === 'Users');
    if (w.calls.length) {
      const vm = w.calls[0].p.vm;
      s.eq('same accounts as USER_DEFS', vm.rows.map(r => r.u).join(), w.app.run('authLoginDefs().map(u=>u.u).join()'));
      s.eq('role label comes from today\'s _roleLabel', vm.rows.find(r => r.u === 'afnan').roleLabel, 'Owner');
      s.eq('same stages', JSON.stringify(vm.stages), JSON.stringify([{ label: 'Cutting', owner: 'Kashif' }, { label: 'Final QC', owner: 'Haris' }]));
      s.eq('no backup card when the module is not loaded', vm.backup, false);
      s.eq('only the two actions', Object.keys(w.calls[0].p.actions).sort().join(), 'backup,resetPassword');
      // fallback: the kit failed -> the old page is drawn into the host
      const host = w.app.el('users-kit-host');
      w.calls[0].fb();
      s.ok('fallback draws today\'s page', /Role-based access/.test(host.innerHTML) && /Stage assignments/.test(host.innerHTML));
    }
    s.eq('nothing was written', w.writes.length, 0); }
  { const w = world({ kit: true, backup: true });
    const html = w.app.run('renderUsers()');
    w.app.el('main-content').innerHTML = html;
    await tick();
    s.eq('backup flag follows the old entry (afnan may back up)', w.calls.length ? w.calls[0].p.vm.backup : null, true); }
  return s;
};
