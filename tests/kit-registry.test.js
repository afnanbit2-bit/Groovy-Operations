/* Kit screen registry (ui-kit/src/entry.tsx + ui-kit/src/screens/<group>/register.ts): plain node, reads the source files.
   1 OLD KEYS   every screen name the old code ever passed to kitMount() still resolves, in exactly one group
   2 GROUPS     every group folder has a register.ts, each default-exports a KitGroup, imports exist, no name twice
   3 ENTRY      entry.tsx collects groups by glob and names no screen (so a new screen never edits it)
   4 CALL SITES every kitMount('Name') and kitEnabled('Key') in js/ resolves
   5 FLAGS      the shipped lists are empty (flags stay owner-controlled and in one place)
   The built bundle is checked too, by ui-kit/scripts/check-registry.mjs (npm run build). */
'use strict';
const fs = require('fs');
const path = require('path');
const { suite } = require('./harness');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

// Every key the app passed before the registry moved into groups (entry.tsx, 28 Dec 2026). Never remove one.
const OLD_KEYS = ['KitCheck', 'Profile', 'Activity', 'Users', 'Monitor', 'OrderLookup', 'StoreRoom', 'FabricInventory', 'ProdOps', 'BugTracker', 'CourierReports', 'Postex'];
// kitEnabled() keys that are flag keys, not screen names (js/fulfillment.js asks 'Courier:<tab>', js/bridge.js asks 'Bridge:<screen>', js/roles-page.js and js/roles-join-leave.js ask 'Roles:<part>'); documented in ui-kit/SCREENS.md.
const FLAG_ONLY = ['Courier', 'Bridge', 'Roles'];

// Parses one register.ts source. hasScreens = it exports a `screens: { ... }` object (may be EMPTY: a group thread lands an empty register.ts before its first screen).
function parseGroup(src) {
  const m = src.match(/screens:\s*\{([^}]*)\}/);
  const names = m ? m[1].split(',').map(x => x.trim().split(':')[0].trim()).filter(Boolean) : [];
  return { hasScreens: !!m && /const group: KitGroup = /.test(src) && /export default group/.test(src), names };
}
// Names registered more than once across groups (entry.tsx throws 'registered twice' on the same condition).
function dupNames(list) { return list.filter((n, i) => list.indexOf(n) !== i); }

function groups() {
  const dir = path.join(ROOT, 'ui-kit/src/screens');
  return fs.readdirSync(dir).filter(d => fs.statSync(path.join(dir, d)).isDirectory()).sort().map(d => {
    const file = 'ui-kit/src/screens/' + d + '/register.ts';
    const has = fs.existsSync(path.join(ROOT, file));
    const src = has ? read(file) : '';
    return Object.assign({ d, file, has, src }, parseGroup(src));
  });
}

module.exports = async function () {
  const s = suite('kit-registry');
  const G = groups();
  const all = G.reduce((a, g) => a.concat(g.names), []);

  s.section('1 old keys');
  OLD_KEYS.forEach(k => s.eq(k + ' is registered in exactly one group', all.filter(n => n === k).length, 1));
  s.ok('at least the old screens are there (a group may add more)', OLD_KEYS.every(k => all.indexOf(k) > -1));

  s.section('2 groups');
  s.ok('there are groups', G.length >= 6);
  G.forEach(g => {
    s.ok(g.d + ': has register.ts', g.has);
    if (!g.has) return;
    s.ok(g.d + ': default-exports a KitGroup with a screens object (may be empty until its first screen lands)', g.hasScreens);
    g.names.forEach(n => {
      const imp = g.src.match(new RegExp("import " + n + " from '@/screens/([^']+)'"));
      s.ok(g.d + ': ' + n + ' is imported from a file that exists', !!imp && ['.tsx', '.ts'].some(e => fs.existsSync(path.join(ROOT, 'ui-kit/src/screens', imp[1] + e))));
    });
  });
  s.eq('no screen name is registered twice', dupNames(all).join(','), '');
  s.ok('every screen file in a group folder is reachable from that group\'s register.ts', G.every(g => fs.readdirSync(path.join(ROOT, 'ui-kit/src/screens', g.d)).filter(f => /^[A-Z].*\.tsx$/.test(f)).every(f => new RegExp("import \\w+ from '@/screens/" + g.d + '/' + f.replace('.tsx', '') + "'").test(g.src))));

  s.section('2b registry rules on synthetic sources');
  const mk = body => "import type { KitGroup } from '@/screens/registry-types'\nconst group: KitGroup = { " + body + " }\nexport default group\n";
  const empty = parseGroup(mk('screens: {}'));
  s.ok('an EMPTY group (screens: {}) is allowed', empty.hasScreens && empty.names.length === 0);
  s.ok('an empty group with a spaced/multiline screens object is allowed', parseGroup(mk('screens: {\n  }')).hasScreens);
  s.eq('an empty group adds no duplicates', dupNames(empty.names.concat(['A', 'B'])).length, 0);
  s.eq('a name in two groups is detected as a duplicate', dupNames(parseGroup(mk('screens: { A, B }')).names.concat(parseGroup(mk('screens: { B, C }')).names)).join(','), 'B');
  s.ok('a register.ts that does not export {screens} fails', !parseGroup("import type { KitGroup } from '@/screens/registry-types'\nconst group: KitGroup = { warm: {} }\nexport default group\n").hasScreens);
  s.ok('a register.ts with no default export fails', !parseGroup("const group: KitGroup = { screens: {} }\n").hasScreens);
  s.ok('an empty file fails', !parseGroup('').hasScreens);

  s.section('3 entry.tsx');
  const entry = read('ui-kit/src/entry.tsx');
  s.ok('collects groups with import.meta.glob over screens/*/register.ts', /import\.meta\.glob<KitGroup>\('\.\/screens\/\*\/register\.ts'/.test(entry));
  s.ok('names no screen file (type-only import of the registry types is the only @/screens import)', (entry.match(/from '@\/screens\/[^']+'/g) || []).every(x => /registry-types/.test(x)));
  s.ok('a name registered twice throws at load', /registered twice/.test(entry));
  OLD_KEYS.forEach(k => s.ok('entry.tsx does not hard-code ' + k, !new RegExp('\\b' + k + '\\b').test(entry.replace(/\/\/.*$/gm, ''))));

  s.section('4 call sites in js/');
  const jsFiles = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js') && f !== 'kit-mount.js');
  const mounted = new Set(), keys = new Set();
  jsFiles.forEach(f => {
    const t = read('js/' + f);
    (t.match(/kitMount\(\s*\w+\s*,\s*'(\w+)'/g) || []).forEach(x => mounted.add(x.match(/'(\w+)'/)[1]));
    (t.match(/kitEnabled\('([^']*)'/g) || []).forEach(x => keys.add(x.match(/'([^']*)'/)[1].split(':')[0]));
  });
  s.ok('the old code mounts at least ten screens by name (the grep works)', mounted.size >= 10);
  [...mounted].sort().forEach(n => s.ok('kitMount(..., \'' + n + '\') resolves', all.indexOf(n) > -1));
  [...keys].filter(Boolean).sort().forEach(k => s.ok('kitEnabled(\'' + k + '...\') is a screen or a documented flag-only key', all.indexOf(k) > -1 || FLAG_ONLY.indexOf(k) > -1));

  s.section('5 flags');
  const km = require(path.join(ROOT, 'js/kit-mount.js'));
  s.eq('KIT_PILOT_USERS is empty', JSON.stringify(km.KIT_PILOT_USERS), '[]');
  s.eq('KIT_PILOT_SCREENS is only Courier Analytics, for its named logins; the five Roles screens are on for nobody', JSON.stringify(km.KIT_PILOT_SCREENS), JSON.stringify({'Courier:analytics': ['afnan', 'ammar', 'mustafa'], 'Roles:people': [], 'Roles:cover': [], 'Roles:leaver': [], 'Roles:log': [], 'Roles:signup': []}));
  s.ok('no group file touches the flags', G.every(g => !/KIT_PILOT|kitEnabled/.test(g.src)));
  return s;
};
