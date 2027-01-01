/* The new menu (kit screen 'Shell': js/app-shell.js, ui-kit/src/logic/shell.js, ui-kit/src/screens/shell/Shell.tsx): plain node.
   Proves: for EVERY account in USER_DEFS (and every role) the pages of the new menu are exactly the pages of today's menu, each in exactly one group, in today's
   order inside the group; every page is in a group on purpose (a new page in js/shared.js fails here until it gets one); on a phone nothing that today's phone
   bar or "More" list reaches is lost and there is always a way into the whole menu; search lists only the person's own pages; the menu is off for everyone;
   it presses today's entries and writes nothing. Not proved here: how it looks and the real clicks (the browser run). */
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const harness = require('./harness');
const { suite } = harness;
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const LS = { getItem: () => null, setItem() {}, removeItem() {} };
// the files whose predicates decide what buildNav() draws
const PREDICATES = ['shared', 'auth', 'embellishments', 'hrm', 'store-stock-core', 'store', 'store-accounts', 'purchases-core', 'purchases', 'scan-box', 'parcel-stage', 'warehouse-sales', 'marketing', 'theboard', 'ma-core',
  'vendor-accounts-core', 'vendor-accounts', 'master-accounts', 'accounts', 'ph-core', 'po-flow', 'ph-data', 'po-entry', 'qc-shared', 'qc-dept', 'order-lookup', 'pdv2-roles', 'project-denim', 'warehouse-returns', 'product-library', 'por-core', 'wh-core', 'ph-write', 'wh-receive'];
// loaded in index.html's own order
const FILES = [...read('index.html').matchAll(/src="\/js\/([\w-]+)\.js/g)].map(m => m[1]).filter(f => PREDICATES.indexOf(f) > -1).map(f => 'js/' + f + '.js');

function boot(u) {
  const b = harness.loadApp({ files: FILES, currentPage: 'dashboard', globals: { localStorage: LS } });
  b.run('session=_gvSessionFrom(' + JSON.stringify(u) + ',"u-' + u.u + '")');
  b.run('buildNav()');
  return b;
}
/** Page ids today's menu links to, read a second way (the onclick text), so a slip in readNav() cannot hide itself. */
const navIds = html => [...html.matchAll(/id="nav-([\w-]+)" onclick="window\.(\w+)\('?([\w-]*)'?\)"/g)].filter(m => !/^toggle/.test(m[2])).map(m => m[1]);
/** What a phone's "More" button lists today. */
function moreOf(b) {
  const m = /data-mob-id="more"[^>]*onclick="window\.(open\w+)\(\)"/.exec(b.el('mob-nav').innerHTML || '');
  if (!m) return [];
  b.run('window.__got=[];var __o=window.openMobSheet;window.openMobSheet=function(t,i){window.__got=i;};window.' + m[1] + '();window.openMobSheet=__o;');
  return JSON.parse(b.run('JSON.stringify(window.__got.map(function(i){var t=/showFulfillTab\\(\'([\\w-]+)\'\\)/.exec(i.onClick||"");return{id:i.pageId||(t?"fulfillment-"+t[1]:""),label:String(i.label)}}).filter(function(i){return i.id}))'));
}

module.exports = async function () {
  const s = suite('kit-shell');
  const L = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/shell.js')).href);
  const users = JSON.parse(harness.loadApp({ files: FILES, globals: { localStorage: LS } }).run('JSON.stringify(USER_DEFS)'));

  s.section('1 every account: the same pages as today, each once, in today\'s order');
  const counts = {}, roles = new Set(), seen = new Set();
  for (const u of users) {
    const b = boot(u), html = b.el('sidebar').innerHTML || '', bar = b.el('mob-nav').innerHTML || '';
    const today = navIds(html), more = moreOf(b);
    const m = L.shellModel({ nav: html, bar, more, page: 'dashboard', pageLabel: 'Dashboard' });
    const mine = m.groups.flatMap(g => g.items.map(i => i.id));
    roles.add(u.role); counts[u.role] = Math.max(counts[u.role] || 0, today.length); today.forEach(i => seen.add(i));
    s.ok(u.u + ': today\'s menu was read', today.length > 0, html.slice(0, 80));
    s.eq(u.u + ' (' + u.role + '): the same ' + today.length + ' pages', [...mine].sort().join(), [...today].sort().join());
    s.eq(u.u + ': no page twice', new Set(mine).size, mine.length);
    s.ok(u.u + ': today\'s order inside every group', m.groups.every(g => { const at = g.items.map(i => today.indexOf(i.id)); return at.every((x, k) => !k || x > at[k - 1]); }));
    s.ok(u.u + ': every page has a name', m.items.every(i => i.label && !/[<>]/.test(i.label)), JSON.stringify(m.items.filter(i => !i.label || /[<>]/.test(i.label))));
    // phone: whatever today's bar and More list reach is still on the bar or in the menu, and the bar fits
    const phone = new Set([...m.phoneGroups.flatMap(g => g.items.map(i => i.id)), ...m.bar.map(x => x.id === 'hrm' ? 'hrm-link' : x.id)]);
    const before = [...L.readBar(bar).filter(x => x.id !== 'more').map(x => x.id === 'hrm' ? 'hrm-link' : x.id), ...more.map(x => x.id)];
    s.eq(u.u + ': nothing lost on the phone', before.filter(i => !phone.has(i)).join(), '');
    s.ok(u.u + ': at most five buttons, the last one opens the menu', m.bar.length <= 5 && m.bar[m.bar.length - 1].id === 'menu', m.bar.map(x => x.id).join());
  }
  s.ok('every role was driven', ['owner', 'manager', 'worker', 'store', 'fulfillment', 'packing', 'designer', 'csr_lead', 'creator_content_ops_lead', 'denim_partner'].every(r => roles.has(r)), [...roles].join());
  s.eq('every file that decides an entry is loaded', PREDICATES.length, FILES.length);
  s.ok('the owner fixture is the full menu', counts.owner >= 35, 'owner ' + counts.owner);
  s.eq('every page in use is in a group on purpose', [...seen].filter(i => !L.groupOf(i)).join(), '');
  s.eq('no page is listed in two groups', L.GROUPS.flatMap(g => g.ids).filter((x, i, a) => a.indexOf(x) !== i).join(), '');
  console.log('      pages per role: ' + JSON.stringify(counts));

  s.section('2 Option B: the groups and where today\'s loose entries went');
  s.eq('group order', L.GROUPS.map(g => g.label).join(' | '), 'Work | Production | Embellishments Department | Store | Sales and support | Human Resources | Admin');
  const where = { 'tb-dash': 'work', dashboard: 'work', 'my-work': 'work', 'creative-hub': 'work', gatepass: 'production', 'qc-dept': 'production', 'qc-disposition': 'production', bstock: 'production', 'po-create': 'production', 'po-registry': 'production', library: 'production', 'prod-ops': 'production', 'project-denim': 'production', 'fabric-inventory': 'production', fulfillment: 'sales', 'order-lookup': 'sales', 'shopify-intel': 'sales', 'mkt-creators': 'sales', 'mkt-reports': 'sales', 'hrm-link': 'hr', 'bug-tracker': 'admin', activity: 'admin', monitor: 'admin', users: 'admin', accounts: 'work', 'store-log': 'store', 'color-library': 'embellishments' };
  Object.keys(where).forEach(id => s.eq(id, L.groupOf(id), where[id]));
  const odd = L.groupNav([{ id: 'brand-new', label: 'Brand New', badge: '', on: false }]);
  s.ok('a page nobody listed still shows (first group), never dropped', odd.length === 1 && odd[0].key === 'work' && odd[0].items.length === 1);

  s.section('3 reading today\'s menu');
  const it = L.readNav('<div class="nav-item on" id="nav-tb-dash" onclick="x">The Board<span class="tb-navbadge" id="tb-nav-badge">4</span></div><div class="nav-item" id="nav-store-toggle"><span>Store</span></div><div class="nav-item" id="nav-bug-tracker" onclick="x">🐛 Bug Tracker</div><div class="nav-item" id="nav-ma-close" onclick="x">Close &amp; audit</div>');
  s.eq('headings are not pages; names are plain; the Board\'s count is kept', JSON.stringify(it.map(i => [i.id, i.label, i.badge, i.on])), JSON.stringify([['tb-dash', 'The Board', '4', true], ['bug-tracker', 'Bug Tracker', '', false], ['ma-close', 'Close & audit', '', false]]));
  s.eq('not drawn yet = loading', L.shellModel({ nav: null }).state, 'loading');
  s.eq('drawn with no page = empty', L.shellModel({ nav: '<div class="nav-item on">no pages</div>', bar: '', more: [], page: '', pageLabel: '' }).state, 'empty');

  s.section('4 which entry is lit, and the path above a page');
  const E = ids => ids.map(id => ({ id, label: 'L ' + id, badge: '', on: false }));
  s.eq('the page itself', L.activeId(E(['dashboard', 'users']), 'users'), 'users');
  s.eq('a page that opens from another lights its parent', L.activeId(E(['po-registry']), 'po-detail'), 'po-registry');
  s.eq('Milanote under its other id', L.activeId(E(['creative-hub']), 'boards'), 'creative-hub');
  s.eq('a parent the person does not have lights nothing', L.activeId(E(['dashboard']), 'po-detail'), '');
  s.eq('a tab of the courier page', L.activeId([{ id: 'fulfillment', label: 'a', badge: '', on: false }, { id: 'fulfillment-accounts', label: 'b', badge: '', on: true }], 'fulfillment'), 'fulfillment-accounts');
  s.eq('a page with levels has a path', JSON.stringify(L.crumbs(E(['po-registry']), 'po-detail', 'PO · Details')), JSON.stringify([{ id: 'po-registry', label: 'L po-registry' }, { id: '', label: 'Details' }]));
  s.eq('a page without levels has none', L.crumbs(E(['users']), 'users', 'Users').length, 0);
  s.eq('no path to a page the person cannot open', L.crumbs(E(['users']), 'po-detail', 'PO Detail').length, 0);
  const shared = read('js/shared.js') + read('js/store-accounts.js') + read('js/master-accounts.js') + read('js/marketing.js');
  s.eq('every page in the path list exists in the app', Object.keys(L.PARENTS).filter(p => shared.indexOf("'" + p + "'") < 0).join(), '');

  s.section('5 phone bar and search');
  const btn = (id, active) => ({ id, label: id, badge: '', active: !!active });
  s.eq('a bar with More keeps its five', L.phoneBar([btn('dashboard'), btn('po'), btn('gatepass'), btn('hrm'), btn('more')], E(['gatepass']), '').map(b => b.id).join(), 'dashboard,po,gatepass,hrm,menu');
  s.eq('a worker gets a Menu button', L.phoneBar([btn('my-work', true), btn('gatepass'), btn('me'), btn('hrm')], E(['my-work']), 'my-work').map(b => b.id + (b.active ? '*' : '')).join(), 'my-work*,gatepass,me,hrm,menu');
  s.eq('a full bar gives up only buttons the menu has', L.phoneBar(['tb-dash', 'tb-calendar', 'tb-lists', 'tb-inbox', 'gatepass', 'hrm'].map(x => btn(x)), E(['tb-dash', 'gatepass', 'hrm-link']), '').map(b => b.id).join(), 'tb-dash,tb-calendar,tb-lists,tb-inbox,menu');
  const G = L.groupNav(E(['dashboard', 'store-dashboard', 'store-log']));
  s.eq('search by group name', L.searchNav(G, 'store').flatMap(g => g.items).map(i => i.id).join(), 'store-dashboard,store-log');
  s.eq('every word must be found', L.searchNav(G, 'store dash').flatMap(g => g.items).map(i => i.id).join(), 'store-dashboard');
  s.eq('a page the person does not have is not found', L.searchNav(G, 'users').length, 0);
  s.eq('empty search = the whole menu', L.searchNav(G, ' ').flatMap(g => g.items).length, 3);

  s.section('6 off for everyone, reads only, today\'s menu stays');
  const km = require('../js/kit-mount.js');
  s.ok('no name is listed for Shell', !km.KIT_PILOT_SCREENS.Shell && km.KIT_PILOT_USERS.length === 0);
  const host = read('js/app-shell.js'), view = read('ui-kit/src/screens/shell/Shell.tsx'), logic = read('ui-kit/src/logic/shell.js');
  s.ok('asks kitEnabled(\'Shell\') before anything else', /function shellStart\(\)\{\s*try\{\s*if\(typeof kitEnabled!=='function'\|\|!kitEnabled\('Shell'\)\)return/.test(host.replace(/\r/g, '')));
  s.ok('no database call in the menu', ![host, view, logic].some(x => /\b(setDoc|addDoc|updateDoc|deleteDoc|fsSet|fsAdd|getDocs?|onSnapshot|fetch)\s*\(/.test(x)));
  s.ok('startApp starts it once, after buildNav, not awaited', /buildNav\(\);\s*if\(typeof shellStart==='function'\)shellStart\(\);/.test(read('js/auth.js')));
  s.ok('buildNav itself knows nothing about the new menu', !/shellStart|kshell/.test(read('js/shared.js')));
  const css = read('css/main.css');
  s.ok('today\'s menu is hidden only while the new one is on screen', /body\.kshell :is\(\.topbar,#sidebar,#mob-nav\)\{display:none!important\}/.test(css));
  s.ok('index.html and sw.js carry the file', /js\/app-shell\.js\?v=/.test(read('index.html')) && read('sw.js').indexOf("'/js/app-shell.js'") > 0);
  s.ok('the kit switches to the phone layout at 640', /MOBILE_BREAKPOINT = 640/.test(read('ui-kit/src/hooks/use-mobile.ts')) && !/\bmd:/.test(read('ui-kit/src/components/ui/sidebar.tsx')));
  s.ok('the side menu writes no cookie', !/document\.cookie/.test(read('ui-kit/src/components/ui/sidebar.tsx')));
  return s;
};
