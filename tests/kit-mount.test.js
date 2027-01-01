/* kit foundations (js/kit-mount.js, ui-kit/, the wiring): plain node, no browser.
   Proves LOGIC and wiring. It does not prove how a kit screen looks or that the built kit mounts in a real page: that is the browser
   run in the PR (notes/kit-foundations-shots). The kit build is run locally (ui-kit: npm ci, typecheck, lint, build); its CI job and the netlify.toml change are a documented follow-up (ui-kit/README.md).
   1 FLAG      off by default: the list is empty, no session / unlisted user / listed user
   2 MANIFEST  only kit-*.js, kit-*.css and the global GRVYKit are accepted
   3 MOUNT     flag off or load failure -> fallback once and false; success -> kit.mount with props; unmount before the load ends -> nothing drawn
   4 TOKENS    Studio light and dark, status colours, everything scoped to .grvy-kit
   5 WIRING    script tag, precache, sw.js leaves /kit/ alone, netlify build + headers, git ignore, CI job */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { suite } = require('./harness');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const src = read('js/kit-mount.js').replace(/\r\n/g, '\n');
const SHIPPED_LIST = `const KIT_PILOT_SCREENS = {'Courier:analytics': ['afnan', 'ammar', 'mustafa'],
  'Roles:people': [], 'Roles:cover': [], 'Roles:leaver': [], 'Roles:log': [], 'Roles:signup': []};`;
const srcOff = src.replace(SHIPPED_LIST, 'const KIT_PILOT_SCREENS = {};'); /* tests start from an empty list; the shipped list is checked on its own in 3b */

/* kit-mount.js in a vm with a tiny page: a fetch the test controls, a head that records what is appended, a host element. */
function world(opts) {
  opts = opts || {};
  const log = { appended: [], mounts: [], unmounts: [], fallbacks: 0, fetches: [], warms: 0, intervals: [], cleared: 0 };
  const mkEl = tag => {
    const el = { tag, attrs: {}, isConnected: true, setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k] === undefined ? null : this.attrs[k]; }, remove() { this.removed = true; } };
    return el;
  };
  const sandbox = {
    console: { warn() {}, error() {}, log() {} },
    setTimeout: opts.warmDelays ? (fn, ms) => { if (ms === 3000) { opts.warmDelays.push(ms); return 0; } return setTimeout(fn, ms); } : setTimeout, clearTimeout, Promise,
    setInterval: (fn, ms) => { log.intervals.push({ fn, ms }); return log.intervals.length; }, clearInterval: () => { log.cleared++; },
    session: opts.session === undefined ? { u: 'ammar' } : opts.session,
    document: {
      documentElement: mkEl('html'),
      createElement: mkEl,
      head: { appendChild(el) { log.appended.push(el); if (el.tag === 'script' && !opts.scriptHangs) setTimeout(() => { if (opts.scriptFails) el.onerror && el.onerror(); else { if (!opts.noGlobal) sandbox.window.GRVYKit = kit; el.onload && el.onload(); } }, opts.scriptDelay || 0); } },
    },
    fetch: url => { log.fetches.push(url); return opts.fetchFails ? Promise.reject(new Error('offline')) : Promise.resolve({ ok: opts.manifestStatus ? false : true, status: opts.manifestStatus || 200, arrayBuffer: () => Promise.resolve(new ArrayBuffer(1)), json: () => Promise.resolve(opts.manifest || { js: 'kit-AbC123.js', css: 'kit-XyZ789.css', global: 'GRVYKit' }) }); },
    MutationObserver: undefined,
    qaCanLook: opts.qaCanLook,
    db: {}, doc: (db, col, id) => ({ col, id }),
    getDoc: ref => { log.switchReads = (log.switchReads || []).concat(ref.col + '/' + ref.id); if (opts.switchFails) return Promise.reject(new Error('permission-denied')); if (opts.switchHangs) return new Promise(() => {}); return Promise.resolve({ exists: () => !!opts.switchDoc, data: () => opts.switchDoc }); },
    localStorage: (() => { const m = Object.assign({}, opts.storage || {}); return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, _m: m }; })(),
  };
  const kit = { mount(host, screen, props, onError) { log.mounts.push({ host, screen, props, onError }); }, unmount(host) { log.unmounts.push(host); }, warm() { log.warms++; } };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext((opts.patch ? opts.patch(srcOff) : srcOff) + '\n;this.api={kitWarm,KIT_PILOT_USERS,KIT_PILOT_SCREENS,kitStats,kitSwitchOff,kitEnabled,kitManifestOk,kitMount,kitUnmount,kitLoad,kitPrepare};', sandbox);
  return { api: sandbox.api, log, sandbox, opts, host: Object.assign(mkEl('div'), {}) };
}

module.exports = async function () {
  const s = suite('kit-mount');

  s.section('1 flag: off for everyone until a name is listed');
  s.eq('the shipped list is empty', J(world().api.KIT_PILOT_USERS), '[]');
  s.eq('empty list: a signed-in owner is off', world().api.kitEnabled(), false);
  s.eq('no session: off', world({ session: null }).api.kitEnabled(), false);
  { const w = world(); w.api.KIT_PILOT_USERS.push('ammar'); s.eq('listed user: on', w.api.kitEnabled(), true);
    w.sandbox.session = { u: 'someone' }; s.eq('unlisted user: off', w.api.kitEnabled(), false); }
  s.ok('no rollout-for-all switch exists', !/KIT_ROLLOUT/.test(src));

  s.section('1b QA look-only account (qaCanLook, js/shared.js): on for itself, every off-switch still wins');
  { const qa = () => true, notQa = () => false, S = { u: 'claude', qa: true };
    s.eq('QA account, empty lists: on for a screen key', world({ session: S, qaCanLook: qa }).api.kitEnabled('Courier:analytics'), true);
    s.eq('QA account, empty lists: on with no key', world({ session: S, qaCanLook: qa }).api.kitEnabled(), true);
    s.eq('qaCanLook missing (function not shipped yet): off', world({ session: S }).api.kitEnabled('BugTracker'), false);
    s.eq('qaCanLook throws: off', world({ session: S, qaCanLook: () => { throw new Error('x'); } }).api.kitEnabled(), false);
    s.eq('qaCanLook returns a truthy non-true: off', world({ session: S, qaCanLook: () => 1 }).api.kitEnabled(), false);
    s.eq('not the QA account (qaCanLook false), empty lists: off', world({ session: { u: 'ammar' }, qaCanLook: notQa }).api.kitEnabled('BugTracker'), false);
    s.eq('device switch wins over QA', world({ session: S, qaCanLook: qa, storage: { grvy_kit_off: '1' } }).api.kitEnabled(), false);
    s.eq('no session: off even if qaCanLook says yes', world({ session: null, qaCanLook: qa }).api.kitEnabled(), false);
    { const w = world({ session: { u: 'ammar' }, qaCanLook: notQa }); w.api.KIT_PILOT_USERS.push('ammar'); s.eq('listed user is unaffected by qaCanLook', w.api.kitEnabled(), true);
      w.api.KIT_PILOT_USERS.length = 0; w.api.KIT_PILOT_SCREENS.Courier = ['ammar']; s.eq('screen-listed user: its screen on, another off', [w.api.kitEnabled('Courier:analytics'), w.api.kitEnabled('Users')].join(), 'true,false'); }
    { const w = world({ session: S, qaCanLook: qa }); let fb = 0; const r = await w.api.kitMount(w.host, 'KitCheck', {}, () => fb++);
      s.ok('QA mount: kit shows (true, no fallback)', r === true && fb === 0 && w.log.mounts.length === 1); }
    { const w = world({ session: S, qaCanLook: qa, switchDoc: { off: true } }); let fb = 0; const r = await w.api.kitMount(w.host, 'KitCheck', {}, () => fb++);
      s.ok('QA + settings/kit_pilot off:true: today\'s screen once, nothing mounted', r === false && fb === 1 && w.log.mounts.length === 0); }
    { const w = world({ session: S, qaCanLook: qa, scriptFails: true }); let fb = 0; const r = await w.api.kitMount(w.host, 'KitCheck', {}, () => fb++);
      s.ok('QA + kit fails to load: falls back once', r === false && fb === 1); }
    { const w = world({ session: S, qaCanLook: qa, storage: { grvy_kit_off: '1' } }); let fb = 0; const r = await w.api.kitMount(w.host, 'KitCheck', {}, () => fb++);
      s.ok('QA + device off: fallback, nothing fetched', r === false && fb === 1 && w.log.fetches.length === 0); }
    { const w = world({ session: S, qaCanLook: qa }); w.api.kitPrepare('KitCheck'); await new Promise(r => setTimeout(r, 50));
      s.ok('kitPrepare for QA starts the load (manifest fetched)', w.log.fetches.indexOf('/kit/manifest.json') > -1); }
    { const w = world({ session: { u: 'ammar' }, qaCanLook: notQa }); w.api.kitPrepare('KitCheck'); await new Promise(r => setTimeout(r, 50));
      s.ok('kitPrepare for an unlisted person: nothing fetched', w.log.fetches.length === 0); }
    { const w = world({ session: S, qaCanLook: qa }); const a = await w.api.kitWarm(); s.ok('kitWarm: QA is listed (warm-up runs, manifest fetched)', a === true && w.log.fetches[0] === '/kit/manifest.json'); }
    { const w = world({ session: S }); s.ok('kitWarm: qaCanLook missing, unlisted: nothing fetched', (await w.api.kitWarm()) === false && w.log.fetches.length === 0); }
    { const w = world({ session: { u: 'ammar' }, qaCanLook: notQa }); s.ok('kitWarm: unlisted, lists empty: nothing fetched', (await w.api.kitWarm()) === false && w.log.fetches.length === 0); }
    s.ok('the sign-in poll still starts only when a list is not empty (QA warm-up needs a listed pilot; mounts do not)', /if \(\(KIT_PILOT_USERS\.length \|\| Object\.keys\(KIT_PILOT_SCREENS\)\.length\) && typeof setInterval/.test(src));
  }

  s.section('2 manifest shape');
  const ok = world().api.kitManifestOk;
  s.ok('a real-looking manifest', ok({ js: 'kit-DVjEsAoo.js', css: 'kit-CTL1l38t.css', global: 'GRVYKit' }));
  s.ok('a path is refused', !ok({ js: '../x.js', css: 'kit-a.css', global: 'GRVYKit' }));
  s.ok('another host is refused', !ok({ js: 'https://evil.example/kit-a.js', css: 'kit-a.css', global: 'GRVYKit' }));
  s.ok('wrong extension is refused', !ok({ js: 'kit-a.html', css: 'kit-a.css', global: 'GRVYKit' }));
  s.ok('another global is refused', !ok({ js: 'kit-a.js', css: 'kit-a.css', global: 'evil' }));
  s.ok('null is refused', !ok(null));

  s.section('3 mount, unmount, fallback');
  { const w = world(); let fb = 0;
    const r = await w.api.kitMount(w.host, 'KitCheck', {}, () => fb++);
    s.ok('flag off: false, fallback once, nothing fetched', r === false && fb === 1 && w.log.fetches.length === 0 && w.log.appended.length === 0); }
  { const w = world(); w.api.KIT_PILOT_USERS.push('ammar'); let fb = 0;
    const r = await w.api.kitMount(w.host, 'KitCheck', { title: 'T' }, () => fb++);
    s.ok('flag on: true, no fallback', r === true && fb === 0);
    s.eq('manifest read with no-store', w.log.fetches[0], '/kit/manifest.json');
    s.ok('stylesheet and script added from /kit/', w.log.appended.map(e => e.href || e.src).join() === '/kit/kit-XyZ789.css,/kit/kit-AbC123.js');
    s.ok('kit.mount got the host, the screen and the props', w.log.mounts.length === 1 && w.log.mounts[0].host === w.host && w.log.mounts[0].screen === 'KitCheck' && w.log.mounts[0].props.title === 'T');
    s.eq('host theme set (light by default)', w.host.getAttribute('data-theme'), 'light');
    w.api.kitUnmount(w.host);
    s.ok('unmount reaches the kit', w.log.unmounts.length === 1 && w.log.unmounts[0] === w.host);
    w.api.kitUnmount(w.host); w.api.kitUnmount(null);
    s.ok('unmount twice and unmount(null) do not throw', true);
    await w.api.kitMount(w.host, 'KitCheck', {}, () => fb++);
    s.eq('a second mount does not fetch the manifest again', w.log.fetches.length, 1); }
  for (const [label, o] of [['network down', { fetchFails: true }], ['manifest 404 (no build)', { manifestStatus: 404 }], ['bad manifest', { manifest: { js: 'x.js' } }], ['script error', { scriptFails: true }], ['script loads but no global', { noGlobal: true }]]) {
    const w = world(o); w.api.KIT_PILOT_USERS.push('ammar'); let fb = 0;
    const r = await w.api.kitMount(w.host, 'KitCheck', {}, () => fb++);
    s.ok(label + ': false and the old screen is drawn once', r === false && fb === 1 && w.log.mounts.length === 0); }
  { const w = world({ fetchFails: true }); w.api.KIT_PILOT_USERS.push('ammar');
    await w.api.kitMount(w.host, 'KitCheck', {}, () => {});
    w.sandbox.fetch = w.sandbox.fetch; const before = w.log.fetches.length;
    await w.api.kitMount(w.host, 'KitCheck', {}, () => {});
    s.ok('a failed load is tried again next time', w.log.fetches.length === before + 1); }
  { const w = world(); w.api.KIT_PILOT_USERS.push('ammar'); let fb = 0;
    const p = w.api.kitMount(w.host, 'KitCheck', {}, () => fb++);
    w.api.kitUnmount(w.host);                                  // the page was left while the kit was loading
    const r = await p;
    s.ok('unmounted while loading: nothing is drawn and no fallback runs', r === false && w.log.mounts.length === 0 && fb === 0); }
  { const w = world(); w.api.KIT_PILOT_USERS.push('ammar'); let fb = 0;
    const p = w.api.kitMount(w.host, 'KitCheck', {}, () => fb++);
    w.host.isConnected = false;                                // the host was replaced while loading
    s.ok('host gone while loading: nothing is drawn', (await p) === false && w.log.mounts.length === 0); }
  { const w = world(); w.api.KIT_PILOT_USERS.push('ammar');
    await w.api.kitMount(w.host, 'Profile', {}, () => {});
    w.host.isConnected = false;                                // an old page replaced the host with innerHTML (it cannot call kitUnmount)
    const host2 = Object.assign({}, w.host, { isConnected: true, attrs: {} });
    await w.api.kitMount(host2, 'Activity', {}, () => {});
    s.ok('a host that left the document is unmounted by the next mount (sweep)', w.log.unmounts.length === 1 && w.log.unmounts[0] === w.host && w.log.mounts.length === 2); }
  { const w = world(); w.api.KIT_PILOT_USERS.push('ammar'); let fb = 0;
    await w.api.kitMount(w.host, 'KitCheck', {}, () => fb++);
    w.log.mounts[0].onError(new Error('boom'));
    await new Promise(r => setTimeout(r, 5));
    s.ok('a screen that throws after mount: unmounted, the old screen drawn once', w.log.unmounts.length === 1 && fb === 1); }
  s.ok('kitMount never rejects (every path ends in a catch)', /\.catch\(err => \{/.test(src));
  s.ok('no window.X= assignment named after a top-level function', !/window\.[A-Za-z_]+\s*=/.test(src));
  s.ok('every top-level name starts with kit / KIT / _kit', (src.match(/^(?:function|const|let) +([A-Za-z_$][\w$]*)/gm) || []).every(l => /^(?:function|const|let) +(?:kit|KIT|_kit)/.test(l)));
  s.ok('no em dash', src.indexOf('\u2014') < 0);

  s.section('3b one screen at a time, the off-switch, the counters');
  s.ok('the shipped list is exactly Courier Analytics for afnan, ammar and mustafa, with the five Roles screens on for nobody, and nothing else (the test login comes from qaCanLook)', src.includes(SHIPPED_LIST) && (src.match(/^const KIT_PILOT_SCREENS = /gm) || []).length === 1 && /^const KIT_PILOT_USERS = \[\];/m.test(src));
  { const w = world(); w.api.KIT_PILOT_SCREENS['Courier:analytics'] = ['ammar'];
    s.eq('a call site that passes no key never sees the per-screen list', w.api.kitEnabled(), false);
    s.eq('the listed screen and view: on', w.api.kitEnabled('Courier:analytics'), true);
    s.eq('another view of the same screen: off', w.api.kitEnabled('ProdOps:monitor'), false);
    s.eq('another screen: off', w.api.kitEnabled('Profile'), false);
    w.sandbox.session = { u: 'uzaib' }; s.eq('an unlisted user: off', w.api.kitEnabled('Courier:analytics'), false); }
  { const w = world(); w.api.KIT_PILOT_SCREENS.ProdOps = ['ammar']; s.eq('a whole-screen entry covers its views', w.api.kitEnabled('ProdOps:calendar'), true); }
  { const w = world({ storage: { grvy_kit_off: '1' } }); w.api.KIT_PILOT_USERS.push('ammar');
    s.eq('the device switch turns it off even for a listed user', w.api.kitEnabled(), false); }
  { const w = world(); w.api.KIT_PILOT_SCREENS['Courier:analytics'] = ['ammar']; let fb = 0;
    const r = await w.api.kitMount(w.host, 'ProdOps', {}, () => fb++, 'Courier:analytics');
    s.ok('keyed mount: on, reads exactly settings/kit_pilot, no write', r === true && fb === 0 && w.log.switchReads.join() === 'settings/kit_pilot' && !/setDoc|addDoc|updateDoc/.test(src));
    s.ok('counted as a mount, with its load time', w.api.kitStats().mounts === 1 && typeof w.api.kitStats().lastLoadMs === 'number'); }
  { const w = world({ switchDoc: { off: true } }); w.api.KIT_PILOT_SCREENS['Courier:analytics'] = ['ammar']; let fb = 0;
    const r = await w.api.kitMount(w.host, 'ProdOps', {}, () => fb++, 'Courier:analytics');
    s.ok('settings/kit_pilot {off:true}: old screen once; the kit script and stylesheet are never added to the page', r === false && fb === 1 && w.log.appended.length === 0 && w.log.mounts.length === 0);
    s.ok('counted as switched off, not as an error fallback', w.api.kitStats().switchedOff === 1 && !w.api.kitStats().fallbacks); }
  { const w = world({ switchDoc: { off: false, note: 'x' } }); w.api.KIT_PILOT_USERS.push('ammar');
    s.ok('a doc without off:true leaves it on', (await w.api.kitMount(w.host, 'KitCheck', {}, () => {})) === true); }
  { const w = world({ switchFails: true }); w.api.KIT_PILOT_USERS.push('ammar'); let fb = 0;
    s.ok('switch unreadable (denied/offline): old screen, counted on its own (not as a load or render error)', (await w.api.kitMount(w.host, 'KitCheck', {}, () => fb++)) === false && fb === 1 && w.api.kitStats().switchUnreadable === 1 && !w.api.kitStats().fallbacks); }
  { const w = world({ switchHangs: true }); w.api.KIT_PILOT_USERS.push('ammar'); let fb = 0; const t = Date.now();
    const r = await w.api.kitMount(w.host, 'KitCheck', {}, () => fb++);
    s.ok('switch read hangs: old screen after about 2.5 s (inside the 3 s limit), counted on its own, never a blank page', r === false && fb === 1 && Date.now() - t < 3000 && Date.now() - t >= 2300 && w.api.kitStats().switchUnreadable === 1 && !w.api.kitStats().slowFallbacks); }
  { const w = world(); w.api.KIT_PILOT_USERS.push('ammar'); await w.api.kitMount(w.host, 'KitCheck', {}, () => {}); await w.api.kitMount(w.host, 'KitCheck', {}, () => {});
    s.eq('the answer is reused for a short time: one read for two mounts', w.log.switchReads.length, 1); }
  { const w = world({ scriptFails: true }); w.api.KIT_PILOT_USERS.push('ammar'); await w.api.kitMount(w.host, 'KitCheck', {}, () => {});
    s.ok('a load failure is counted with its screen and reason', w.api.kitStats().fallbacks === 1 && /KitCheck: kit did not load/.test(w.api.kitStats().lastFallback)); }
  { const w = world({ scriptFails: true }); w.api.KIT_PILOT_USERS.push('ammar');
    await Promise.all([1, 2, 3].map(() => w.api.kitMount(Object.assign({}, w.host, { attrs: {} }), 'KitCheck', {}, () => {})));
    s.eq('the same failure asked three times in one repaint burst is counted once', w.api.kitStats().fallbacks, 1); }
  s.ok('counters stay on the device: no fetch or send in the counting code', !/sendBeacon|XMLHttpRequest/.test(src) && (src.match(/fetch\(/g) || []).length === 3 && (src.match(/fetch\('\/kit\/manifest\.json'/g) || []).length === 2);

  s.section('3c warm-up (listed people only)');
  { const w = world(); s.ok('both lists empty: no warm-up (the unlisted never fetch anything)', (await w.api.kitWarm()) === false && w.log.fetches.length === 0); }
  { const w = world(); w.api.KIT_PILOT_SCREENS['Courier:analytics'] = ['ammar']; w.api.KIT_PILOT_USERS.push('ammar'); const ok = await w.api.kitWarm();
    s.ok('a listed user: the manifest then the two hashed files', ok === true && w.log.fetches.join() === '/kit/manifest.json,/kit/kit-AbC123.js,/kit/kit-XyZ789.css');
    s.ok('the switch says "on": the stylesheet and script are added now (early boot), from the manifest already read (no second manifest fetch)', w.log.appended.length === 2 && w.log.appended[0].tag === 'link' && w.log.appended[1].tag === 'script' && w.log.fetches.filter(f => f === '/kit/manifest.json').length === 1 && w.log.switchReads.length === 1);
    await new Promise(r => setTimeout(r, 450));
    s.ok('nothing is mounted by the warm-up; the kit is asked once for its dry run (idle)', w.log.mounts.length === 0 && w.log.warms === 1);
    s.eq('the answer is kept fresh: one timer of 15 s', w.log.intervals.map(i => i.ms).join(), '15000');
    const reads = w.log.switchReads.length; const appended = w.log.appended.length; const fetches = w.log.fetches.length;
    let fb = 0; const r = await w.api.kitMount(w.host, 'KitCheck', {}, () => fb++);
    s.ok('the first screen then mounts at once: no second script, no manifest, no switch read (all already there)', r === true && fb === 0 && w.log.mounts.length === 1 && w.log.appended.length === appended && w.log.fetches.length === fetches && w.log.switchReads.length === reads);
    s.ok('only once per page', (await w.api.kitWarm()) === false && w.log.fetches.length === 3);
    // the timer: re-reads the switch; a failed re-read never replaces a good answer; stops when nobody is listed any more
    w.log.intervals[0].fn(); await new Promise(r => setTimeout(r, 20));
    s.eq('the timer re-reads the switch', w.log.switchReads.length, reads + 1);
    w.opts.switchFails = true; w.log.intervals[0].fn(); await new Promise(r => setTimeout(r, 20));
    const before = w.log.switchReads.length; const r2 = await w.api.kitMount(w.host, 'KitCheck', {}, () => fb++);
    s.ok('a failed re-read keeps the last good answer: the screen still mounts without another read', r2 === true && fb === 0 && w.log.switchReads.length === before);
    w.api.KIT_PILOT_SCREENS['Courier:analytics'] = []; w.api.KIT_PILOT_USERS.length = 0; w.log.intervals[0].fn();
    s.eq('nobody listed any more: the timer stops', w.log.cleared, 1); }
  { const w = world({ switchDoc: { off: true } }); w.api.KIT_PILOT_USERS.push('ammar'); const ok = await w.api.kitWarm(); await new Promise(r => setTimeout(r, 450));
    s.ok('switched off: the files are cached but NOTHING is added to the page, no timer, no dry run', ok === true && w.log.appended.length === 0 && w.log.intervals.length === 0 && w.log.warms === 0); }
  { const w = world({ switchFails: true }); w.api.KIT_PILOT_USERS.push('ammar'); await w.api.kitWarm(); await new Promise(r => setTimeout(r, 450));
    s.ok('switch unreadable: nothing added, no timer', w.log.appended.length === 0 && w.log.intervals.length === 0 && w.log.warms === 0); }
  { const w = world({ scriptFails: true }); w.api.KIT_PILOT_USERS.push('ammar'); const ok = await w.api.kitWarm(); await new Promise(r => setTimeout(r, 450));
    s.ok('the early script fails to load: never throws, nothing mounted, no dry run; the screen then loads it as before', ok === true && w.log.mounts.length === 0 && w.log.warms === 0); }
  { const w = world(); w.api.KIT_PILOT_USERS.push('ammar'); await w.api.kitWarm(); await w.api.kitMount(w.host, 'KitCheck', {}, () => {}); w.sandbox.window.GRVYKit = undefined;
    s.ok('the dry run is guarded: a kit without warm() or a throwing warm() is ignored', /try \{ if \(kit && typeof kit\.warm === 'function'\) kit\.warm\(\); \} catch/.test(src)); }
  { const w = world({ storage: { grvy_kit_off: '1' } }); w.api.KIT_PILOT_USERS.push('ammar'); s.ok('device switch off: no warm-up', (await w.api.kitWarm()) === false && w.log.fetches.length === 0); }
  { const w = world({ manifest: { js: 'x.js' } }); w.api.KIT_PILOT_USERS.push('ammar'); s.ok('a bad manifest: nothing else fetched, never throws', (await w.api.kitWarm()) === false && w.log.fetches.length === 1); }
  { const w = world({ fetchFails: true }); w.api.KIT_PILOT_USERS.push('ammar'); s.ok('network down: resolves false, never throws', (await w.api.kitWarm()) === false); }
  { const w = world(); w.api.KIT_PILOT_USERS.push('ammar'); await w.api.kitWarm();
    s.ok('the two files are fetched with low priority', /fetch\(u, \{ priority: 'low' \}\)/.test(src)); }


  s.section('3c2 kitPrepare: the load starts while the page reads its data, the mount that follows reuses it');
  { const w = world(); w.api.KIT_PILOT_SCREENS['Courier:analytics'] = ['ammar']; w.api.kitPrepare('Courier:analytics');
    await new Promise(r => setTimeout(r, 120));
    s.ok('listed screen: the switch is read once, the manifest fetched once and the script and stylesheet added, before any mount was asked for', (w.log.switchReads || []).length === 1 && w.log.fetches.length === 1 && w.log.appended.length === 2 && w.log.mounts.length === 0);
    const f0 = w.log.fetches.length, r0 = (w.log.switchReads || []).length, a0 = w.log.appended.length;
    const ok = await w.api.kitMount(w.host, 'CourierReports', {}, () => {}, 'Courier:analytics');
    s.ok('the mount after it mounts, with no second manifest fetch, no second switch read, nothing added twice', ok === true && w.log.mounts.length === 1 && w.log.fetches.length === f0 && (w.log.switchReads || []).length === r0 && w.log.appended.length === a0); }
  { const w = world(); w.api.KIT_PILOT_SCREENS['Courier:analytics'] = ['ammar']; w.api.kitPrepare('Courier:analytics'); const ok = await w.api.kitMount(w.host, 'CourierReports', {}, () => {}, 'Courier:analytics');
    s.ok('a mount asked for WHILE the prepare is still loading joins it: one switch read, one manifest fetch, one script', ok === true && (w.log.switchReads || []).length === 1 && w.log.fetches.length === 1 && w.log.appended.filter(e => e.tag === 'script').length === 1); }
  { const w = world(); w.api.kitPrepare('Courier:analytics'); w.api.kitPrepare(); await new Promise(r => setTimeout(r, 60));
    s.ok('empty lists (everyone today): nothing is read, fetched or added', w.log.fetches.length === 0 && !(w.log.switchReads || []).length && w.log.appended.length === 0); }
  { const w = world(); w.api.KIT_PILOT_SCREENS['Courier:analytics'] = ['someone-else']; w.api.kitPrepare('Courier:analytics'); await new Promise(r => setTimeout(r, 60));
    s.ok('a person not on the list for that screen: nothing is read, fetched or added', w.log.fetches.length === 0 && !(w.log.switchReads || []).length && w.log.appended.length === 0); }
  { const w = world({ switchDoc: { off: true } }); w.api.KIT_PILOT_SCREENS['Courier:analytics'] = ['ammar']; w.api.kitPrepare('Courier:analytics'); await new Promise(r => setTimeout(r, 120));
    s.ok('switched off: the manifest may be read but the script and stylesheet are NEVER added', w.log.appended.length === 0);
    let fb = 0; const ok = await w.api.kitMount(w.host, 'CourierReports', {}, () => { fb++; }, 'Courier:analytics');
    s.ok('and the mount that follows draws today\'s screen once', ok === false && fb === 1 && w.log.mounts.length === 0); }
  { const w = world({ switchFails: true }); w.api.KIT_PILOT_SCREENS['Courier:analytics'] = ['ammar']; let threw = false, unhandled = false; const h = () => { unhandled = true; }; process.on('unhandledRejection', h);
    try { w.api.kitPrepare('Courier:analytics'); } catch (e) { threw = true; } await new Promise(r => setTimeout(r, 150)); process.removeListener('unhandledRejection', h);
    s.ok('unreadable switch: kitPrepare never throws and leaves no unhandled rejection; nothing added', !threw && !unhandled && w.log.appended.length === 0); }
  { const w = world({ storage: { grvy_kit_off: '1' } }); w.api.KIT_PILOT_SCREENS['Courier:analytics'] = ['ammar']; w.api.kitPrepare('Courier:analytics'); await new Promise(r => setTimeout(r, 60));
    s.ok('device switch off: nothing is read, fetched or added', w.log.fetches.length === 0 && w.log.appended.length === 0); }

  s.section('3c3 the off-switch is read at sign-in (listed people only), so a screen opened in the first seconds finds the answer');
  const listed = (who, sess) => world({ session: sess === undefined ? { u: who } : sess, warmDelays: [], patch: t => t.replace('const KIT_PILOT_SCREENS = {};', "const KIT_PILOT_SCREENS = {'Courier:analytics': ['ammar']};") });
  s.ok('the sign-in poll is 500 ms for at most 160 looks (80 s, as before), and is only started when a list is not empty', /const KIT_SESSION_POLL_MS = 500;/.test(src) && /const KIT_SESSION_POLLS = 160;/.test(src) && /\}, KIT_SESSION_POLL_MS\);/.test(src) && /if \(\(KIT_PILOT_USERS\.length \|\| Object\.keys\(KIT_PILOT_SCREENS\)\.length\) && typeof setInterval === 'function'\)/.test(src));
  { const w = listed('ammar'); const iv = w.log.intervals;
    s.ok('a list is not empty: the poll timer is started with 500 ms', iv.length === 1 && iv[0].ms === 500);
    iv[0].fn(); await new Promise(r => setTimeout(r, 60));
    s.ok('listed person, signed in: the switch document is read at once (one read), nothing else is fetched or added', (w.log.switchReads || []).length === 1 && w.log.switchReads[0] === 'settings/kit_pilot' && w.log.fetches.length === 0 && w.log.appended.length === 0);
    s.ok('the poll stops, and the warm-up is still scheduled 3 s later', w.log.cleared === 1 && w.opts.warmDelays.length === 1);
    const ok = await w.api.kitMount(w.host, 'CourierReports', {}, () => {}, 'Courier:analytics');
    s.ok('a screen opened after that reuses the answer: no second read', ok === true && w.log.switchReads.length === 1); }
  { const w = listed('someone'); w.log.intervals[0].fn(); await new Promise(r => setTimeout(r, 60));
    s.ok('a person not on any list: no switch read, no fetch (the warm-up is scheduled and then stops by itself)', !(w.log.switchReads || []).length && w.log.fetches.length === 0); }
  { const w = listed('ammar', null); w.log.intervals[0].fn(); await new Promise(r => setTimeout(r, 30));
    s.ok('nobody signed in yet: nothing read, the poll keeps going', !(w.log.switchReads || []).length && w.log.cleared === 0); }
  { const w = listed('ammar', { u: 'ammar' }); w.sandbox.localStorage.setItem('grvy_kit_off', '1'); w.log.intervals[0].fn(); await new Promise(r => setTimeout(r, 30));
    s.ok('device switch off: no read', !(w.log.switchReads || []).length); }
  { const w = world({ switchFails: true, warmDelays: [], patch: t => t.replace('const KIT_PILOT_SCREENS = {};', "const KIT_PILOT_SCREENS = {'Courier:analytics': ['ammar']};") }); let unhandled = false; const h = () => { unhandled = true; }; process.on('unhandledRejection', h);
    w.log.intervals[0].fn(); await new Promise(r => setTimeout(r, 80)); process.removeListener('unhandledRejection', h);
    s.ok('an unreadable switch at sign-in: no unhandled rejection, nothing added', !unhandled && w.log.appended.length === 0); }

  s.section('3d hung or slow kit script: today\'s screen after about 3 s, a late kit never replaces it');
  s.ok('the limit is a named constant of 3000 ms; the 11 s load limit only bounds the background load', /const KIT_FALLBACK_MS = 3000;/.test(src) && /const KIT_LOAD_MS = 11000;/.test(src) && /setTimeout\(\(\) => \{[\s\S]{0,300}\}, KIT_FALLBACK_MS\)/.test(src));
  { const w = world({ scriptHangs: true }); w.api.KIT_PILOT_USERS.push('ammar'); let fb = 0, at = 0; const t = Date.now();
    const r = await w.api.kitMount(w.host, 'KitCheck', {}, () => { fb++; at = Date.now() - t; });
    s.ok('HUNG (requested, never answers): old screen drawn once at about 3 s (2.9-3.4 s), not 11 s', r === false && fb === 1 && at >= 2900 && at <= 3400 && w.log.mounts.length === 0);
    s.ok('a hung script is counted as a slow fallback, not as a load error', w.api.kitStats().slowFallbacks === 1 && !w.api.kitStats().fallbacks && /KitCheck: kit slow/.test(w.api.kitStats().lastFallback));
    s.eq('mount did not draw the kit at the same time', w.log.mounts.length, 0); }
  { const w = world({ scriptDelay: 3600 }); w.api.KIT_PILOT_USERS.push('ammar'); let fb = 0, at = 0; const t = Date.now();
    const r = await w.api.kitMount(w.host, 'KitCheck', {}, () => { fb++; at = Date.now() - t; });
    s.ok('SLOW (arrives at about 3.6 s): old screen at about 3 s, the promise ends false', r === false && fb === 1 && at >= 2900 && at <= 3400);
    await new Promise(res => setTimeout(res, 900));   // the script arrives now
    s.ok('the late kit does NOT mount, does not unmount the old screen and does not run the fallback again', w.log.mounts.length === 0 && w.log.unmounts.length === 0 && fb === 1);
    s.ok('the late arrival is counted (late, with its time) and the slow fallback once', w.api.kitStats().late === 1 && w.api.kitStats().lastLateMs >= 3500 && w.api.kitStats().slowFallbacks === 1 && !w.api.kitStats().mounts && !w.api.kitStats().fallbacks);
    const r2 = await w.api.kitMount(w.host, 'KitCheck', {}, () => fb++);
    s.ok('the NEXT mount finds the kit already loaded and uses it at once (one mount, no extra fallback)', r2 === true && w.log.mounts.length === 1 && fb === 1); }
  { const w = world({ scriptDelay: 150 }); w.api.KIT_PILOT_USERS.push('ammar'); let fb = 0; const t = Date.now();
    const r = await w.api.kitMount(w.host, 'KitCheck', {}, () => fb++);
    s.ok('FAST (150 ms): the kit mounts, no fallback, nothing counted slow or late', r === true && fb === 0 && w.log.mounts.length === 1 && Date.now() - t < 1000);
    await new Promise(res => setTimeout(res, 3300));   // the 3 s timer must have been cleared: nothing happens at 3 s
    s.ok('after 3 s a mounted screen is untouched: no fallback, no unmount, no counters', fb === 0 && w.log.unmounts.length === 0 && !w.api.kitStats().slowFallbacks && !w.api.kitStats().late && w.api.kitStats().mounts === 1); }
  { const w = world({ scriptFails: true }); w.api.KIT_PILOT_USERS.push('ammar'); let fb = 0; const t = Date.now();
    const r = await w.api.kitMount(w.host, 'KitCheck', {}, () => fb++);
    s.ok('FAILS FAST (script error): old screen at once (not at 3 s), counted as a load failure', r === false && fb === 1 && Date.now() - t < 500 && w.api.kitStats().fallbacks === 1);
    await new Promise(res => setTimeout(res, 3300));
    s.ok('and the 3 s timer does nothing afterwards: still one fallback, no slow count', fb === 1 && !w.api.kitStats().slowFallbacks && w.api.kitStats().fallbacks === 1); }
  { const w = world({ scriptHangs: true }); w.api.KIT_PILOT_USERS.push('ammar'); let fb = 0;
    const p = w.api.kitMount(w.host, 'KitCheck', {}, () => fb++);
    setTimeout(() => w.api.kitUnmount(w.host), 500);   // the person leaves the page while it waits
    const r = await Promise.race([p, new Promise(res => setTimeout(() => res('pending'), 4000))]);
    s.ok('left the page during the wait: no old screen is drawn into a page that is gone, nothing counted slow', fb === 0 && !w.api.kitStats().slowFallbacks); }

  s.section('4 tokens and scope (source guards; the built CSS is checked by ui-kit scripts/check-scope.mjs)');
  const tok = read('ui-kit/src/tokens.css');
  const draft = '/mnt/project-files/design/drafts/grvy-theme-tokens.css';
  s.ok('Studio light and dark blocks, scoped to .grvy-kit', /\.grvy-kit\[data-pal="studio"\]\[data-theme="light"\]\{/.test(tok) && /\.grvy-kit\[data-pal="studio"\]\[data-theme="dark"\]\{/.test(tok));
  s.ok('no selector in tokens.css is :root, html or body', !/^\s*(:root|html|body)\b/m.test(tok));
  ['success', 'success-soft', 'success-soft-foreground', 'warning', 'warning-soft', 'warning-soft-foreground', 'destructive', 'destructive-soft', 'destructive-soft-foreground'].forEach(v => {
    s.ok('--' + v + ' defined in light and dark', (tok.match(new RegExp('--' + v + ':', 'g')) || []).length >= 2);
  });
  s.ok('status aliases: cleared green, pending yellow, uncleared red', /--status-cleared: var\(--success\)/.test(tok) && /--status-pending: var\(--warning\)/.test(tok) && /--status-uncleared: var\(--destructive\)/.test(tok));
  if (fs.existsSync(draft)) {
    const d = fs.readFileSync(draft, 'utf8');
    const block = (t, mode) => (new RegExp('\\[data-pal="studio"\\]\\[data-theme="' + mode + '"\\]\\{([\\s\\S]*?)\\n\\}').exec(t) || [])[1];
    ['light', 'dark'].forEach(m => s.ok('Studio ' + m + ' values equal the design draft', block(d, m) && block(d, m).replace(/\s+/g, ' ').trim() === block(tok, m).replace(/\s+/g, ' ').trim()));
  }
  const css = read('ui-kit/src/index.css');
  s.ok('Tailwind is imported once and dark follows data-theme', /@import "tailwindcss";/.test(css) && /@custom-variant dark \(&:is\(\[data-theme="dark"\] \*\)\)/.test(css));
  s.ok('the scoping plugin prefixes selectors and flattens layers', /\.grvy-kit/.test(read('ui-kit/scripts/scope-css.mjs')) && /replaceWith\(at\.nodes\)/.test(read('ui-kit/scripts/scope-css.mjs')));
  s.ok('the build fails when a selector escapes', /process\.exit\(1\)/.test(read('ui-kit/scripts/check-scope.mjs')) && /check-scope\.mjs/.test(read('ui-kit/package.json')));
  s.ok('the build writes kit/manifest.json', /manifest\.json/.test(read('ui-kit/vite.config.ts')) && /\.\.\/kit/.test(read('ui-kit/vite.config.ts')));

  s.section('5 wiring');
  const idx = read('index.html'), sw = read('sw.js'), ign = read('.gitignore');
  s.ok('script tag in index.html', /<script src="\/js\/kit-mount\.js\?v=/.test(idx));
  s.ok('precache entry in sw.js', /'\/js\/kit-mount\.js'/.test(sw));
  s.ok('sw.js lets /kit/ go to the network and does not precache it', /isUiKit\(url\)\) return/.test(sw) && !/PRECACHE_URLS[\s\S]*'\/kit\//.test(sw.slice(sw.indexOf('PRECACHE_URLS'), sw.indexOf('];', sw.indexOf('PRECACHE_URLS')))));
  const rd = read('ui-kit/README.md');   // netlify.toml and tests.yml are NOT edited in this PR; the exact change is documented as a follow-up
  s.ok('README documents the netlify build line to apply after PR 220 (kit after portal, chained with &&)', /&& rm -rf node_modules && cd \.\.\/ui-kit && npm ci --no-audit --no-fund && npm run build && rm -rf node_modules"\n/.test(rd) && !/\|\|[^"]*&& cd \.\.\/ui-kit/.test(rd.replace(/\(node[^)]*\)/, '')));
  s.ok('README documents the /kit/ headers: manifest revalidated, hashed files immutable', /for = "\/kit\/manifest\.json"[\s\S]*?max-age=0, must-revalidate/.test(rd) && /for = "\/kit\/\*"[\s\S]*?immutable/.test(rd));
  s.ok('/kit/ build output is git-ignored', /^\/kit\/$/m.test(ign));
  s.ok('ui-kit/node_modules is git-ignored', /^node_modules\/$/m.test(ign));
  s.ok('README documents the ui-kit CI job (typecheck, lint, build)', /tests\.yml/.test(rd) && /ui-kit` job/.test(rd) && /npm run typecheck/.test(rd) && /npm run build/.test(rd));
  s.ok('no framework added to the main app: index.html still has no react', !/react/i.test(idx));
  s.ok('nothing under hrm-portal, attendance-sync or firestore.rules is mentioned by the kit files', !/hrm-portal|attendance-sync|firestore\.rules/.test(src));

  return s;
};
function J(x) { return JSON.stringify(x); }
