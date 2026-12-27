/* The HRM second-database switch in the Netlify functions (netlify/lib/hrm-firestore.js and the functions that use it).
   In-memory Firestores behind stubbed firebase-admin / firebase-admin/firestore; NOT run against live Firebase, no emulator.
   Proves: flag off = the default database only (exactly as before); flag on = the moved collections come from the hrm handle,
   everything else stays on the default; the Shopify price mirror; the nightly backup's second export; and, by a source scan,
   that no function touches a moved collection through the default handle. */
'use strict';
const fs = require('fs');
const path = require('path');
const Module = require('module');
const { suite, ROOT } = require('./harness');
const stub = require('./signup-stub');
const hrmLib = require('../netlify/lib/hrm-firestore.js');
const J = JSON.stringify;

function withEnvVars(vars, fn) {
  const saved = {};
  Object.keys(vars).forEach((k) => { saved[k] = process.env[k]; if (vars[k] === undefined) delete process.env[k]; else process.env[k] = vars[k]; });
  const back = () => Object.keys(saved).forEach((k) => { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; });
  return Promise.resolve().then(fn).then((v) => { back(); return v; }, (e) => { back(); throw e; });
}

module.exports = async function () {
  const s = suite('hrm-db-netlify');

  s.section('hrmFirestore(): the switch');
  {
    const dflt = { name: 'default-db' };
    const admin = { firestore: () => dflt, app: () => ({ appName: 'A' }) };
    const calls = [];
    const getFirestore = (app, id) => { calls.push([app.appName, id]); return { name: 'hrm-db' }; };
    s.eq('flag unset: the default handle, by admin.firestore()', hrmLib.hrmFirestore(admin, { env: {}, getFirestore }), dflt);
    s.eq('flag "0": default', hrmLib.hrmFirestore(admin, { env: { HRM_DB: '0' }, getFirestore }), dflt);
    s.eq('flag "true" (not exactly "1"): default', hrmLib.hrmFirestore(admin, { env: { HRM_DB: 'true' }, getFirestore }), dflt);
    s.eq('flag "1": the hrm database', hrmLib.hrmFirestore(admin, { env: { HRM_DB: '1' }, getFirestore }).name, 'hrm-db');
    s.eq('...asked for by the app and the id "hrm-db"', J(calls), J([['A', 'hrm-db']]));
    s.eq('with no admin.app() the object itself is passed as the app', J((() => { const c = []; hrmLib.hrmFirestore({ firestore: () => 1, tag: 'x' }, { env: { HRM_DB: '1' }, getFirestore: (a, i) => { c.push([a.tag, i]); } }); return c; })()), J([['x', 'hrm-db']]));
    s.eq('process.env is the default env', hrmLib.hrmDbOn({ HRM_DB: '1' }) && !hrmLib.hrmDbOn({}) && !hrmLib.hrmDbOn(undefined), true);
    s.ok('the list holds the 22 moved collections and the 11 new ones, and not the stay-behind ones', hrmLib.HRM_COLLECTIONS.length === 33 && ['loan_requests', 'loan_limits', 'purchase_prices'].every((c) => hrmLib.HRM_COLLECTIONS.indexOf(c) >= 0) && ['hrm_notifications', 'user_profiles', 'user_accounts', 'signup_requests'].every((c) => hrmLib.HRM_COLLECTIONS.indexOf(c) < 0));
    const toolList = require('../tools/migrations/hrm-second-db.js').HRM_MOVED_COLLECTIONS;
    s.ok('the migration tool list is exactly the 22 existing ones of it', toolList.every((c) => hrmLib.HRM_COLLECTIONS.indexOf(c) >= 0) && hrmLib.HRM_COLLECTIONS.filter((c) => toolList.indexOf(c) < 0).join() === 'purchase_prices,announcements,announcement_reads,kiosk_requests,shift_requests,job_openings,job_applicants,interviews,onboarding_tasks,loan_requests,loan_limits');
  }

  s.section('one list in three places: the functions, the main app and the HRM portal name the same collections');
  {
    // The app and portal files are browser code, so their lists are read from the source text, not required.
    const listIn = (rel, re) => {
      const m = re.exec(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
      return m ? (m[1].replace(/\/\/.*$/gm, '').match(/'[^']+'/g) || []).map((x) => x.slice(1, -1)) : [];
    };
    const mine = Array.from(hrmLib.HRM_COLLECTIONS);
    const others = {
      'js/hrm-db.js': listIn('js/hrm-db.js', /const HRMDB_COLLECTIONS=\[([\s\S]*?)\];/),
      'hrm-portal/src/data/hrmDb.ts': listIn('hrm-portal/src/data/hrmDb.ts', /HRM_DB_COLLECTIONS[^=]*= new Set\(\[([\s\S]*?)\]\)/)
    };
    s.eq('no name twice in netlify/lib/hrm-firestore.js', new Set(mine).size, mine.length);
    Object.keys(others).forEach((rel) => {
      const theirs = others[rel];
      s.ok(rel + ': its list was found, no name twice', theirs.length > 0 && new Set(theirs).size === theirs.length, theirs.length + ' names');
      const diff = mine.filter((c) => theirs.indexOf(c) < 0).map((c) => c + ' only in the functions').concat(theirs.filter((c) => mine.indexOf(c) < 0).map((c) => c + ' missing from the functions'));
      s.ok(rel + ' and netlify/lib/hrm-firestore.js name the same collections', !diff.length, diff.join(', ') || undefined);
    });
  }

  s.section('source scan: no function reaches a moved collection through the default handle');
  {
    const files = [];
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(js|mjs)$/.test(e.name)) files.push(p); });
    walk(path.join(ROOT, 'netlify'));
    const re = new RegExp('(hrmFirestore\\([\\w.]*\\)|[A-Za-z0-9_$]+)\\s*\\.collection\\(\\s*([\'"`])(' + hrmLib.HRM_COLLECTIONS.join('|') + ')\\2', 'g');
    const bad = [], good = [];
    files.forEach((f) => {
      if (/netlify\/lib\/hrm-firestore\.js$/.test(f.split(path.sep).join('/'))) return;
      const text = fs.readFileSync(f, 'utf8').split('\n').map((l) => l.replace(/^\s*\/\/.*$/, '')).join('\n');
      let m;
      while ((m = re.exec(text))) {
        const recv = m[1];
        (/^(hdb|hrmFirestore\(\w+\))$/.test(recv) ? good : bad).push(path.relative(ROOT, f) + ': ' + recv + '.collection(' + m[3] + ')');
      }
    });
    s.eq('every .collection(<moved name>) in netlify/ is on hdb / hrmFirestore(...) (offenders: ' + bad.join(' | ') + ')', bad.length, 0);
    s.ok('and there are such calls (the scan is not empty)', good.length >= 14, good.length + ' found');
    const wholeFile = fs.readFileSync(path.join(ROOT, 'netlify/functions/ma-backup.js'), 'utf8');
    const typed = hrmLib.HRM_COLLECTIONS.filter((c) => wholeFile.indexOf("'" + c + "'") >= 0);
    s.ok('ma-backup types no HR collection by hand: it takes them from HRM_COLLECTIONS (two-export code, below)', /\.concat\(HRM_COLLECTIONS\)/.test(wholeFile) && !typed.length, typed.join(', ') || undefined);
  }

  // ── sign-up / act-as against two in-memory databases ───────────────────────────
  const dbCalls = [];
  function load(envD, envH, rel) {
    const orig = Module._load;
    Module._load = function (req) {
      if (req === 'firebase-admin') return envD.fake;
      if (req === 'firebase-admin/firestore') return { getFirestore: (app, id) => { dbCalls.push(id); return envH.db; } };
      return orig.apply(this, arguments);
    };
    const ol = console.log, oe = console.error, ow = console.warn;
    console.log = console.error = console.warn = () => {};
    return { mod: require(rel), restore: () => { Module._load = orig; console.log = ol; console.error = oe; console.warn = ow; } };
  }
  const EMP = { name: 'Sara Khan', cnic: '42101-1234567-8', phone: '0300 1234567', k40UserId: '7', status: 'active', department: 'Stitching' };
  const good = { name: 'Sara Khan', machineId: '7', cnicLast6: '345678', mobile: '0300 1234567' };
  const post = (h, body, ip) => h({ httpMethod: 'POST', headers: { 'x-nf-client-connection-ip': ip || '10.0.0.1' }, body: J(body) }).then((r) => ({ code: r.statusCode, body: JSON.parse(r.body) }));
  const reqDocs = (env) => Object.keys(env.cols.signup_requests || {}).map((id) => Object.assign({ id }, env.cols.signup_requests[id]));
  const withSelect = (env) => { const c = env.db.collection; env.db.collection = (n) => Object.assign(c(n), { select() { return this; } }); };

  await withEnvVars({ FIREBASE_SERVICE_ACCOUNT: '{"project_id":"demo-test","private_key":"not-a-real-key"}', SIGNUP_ENABLED: '1' }, async () => {
    s.section('signup-request / admin / activate, flag OFF: everything on the default database');
    {
      const D = stub.make(), H = stub.make();
      D.seed('employees', 'E1', EMP);
      H.seed('employees', 'EH', Object.assign({}, EMP, { name: 'Wrong Place' }));
      dbCalls.length = 0;
      const L = load(D, H, '../netlify/functions/signup-request.js');
      try {
        await withEnvVars({ HRM_DB: undefined }, async () => {
          const r = await post(L.mod.handler, good);
          s.eq('a request is received', r.code, 200);
          s.eq('matched against the DEFAULT employees (E1, not the hrm one)', J(reqDocs(D)[0].flags.matchedEmployeeIds), J(['E1']));
          s.eq('the hrm database was never asked for', dbCalls.length, 0);
        });
      } finally { L.restore(); }
    }

    s.section('flag ON: employees come from the hrm database, sign-up bookkeeping stays on default');
    {
      const D = stub.make(), H = stub.make();
      H.seed('employees', 'E1', EMP);                                        // ONLY in the hrm database
      D.seed('employees', 'DEFAULT-ONLY', Object.assign({}, EMP, { name: 'Stale Copy' }));   // the old copy left behind: must be ignored
      D.tokens.afnanFresh = { email: 'afnan@groovy.op', uid: 'U-AF', auth_time: Math.floor(Date.now() / 1000) };
      D.auth.getUser = async (uid) => ({ uid, email: 'afnan@groovy.op', disabled: false });
      D.auth.getUsers = async () => ({ users: [] });
      withSelect(H);
      dbCalls.length = 0;
      const Lreq = load(D, H, '../netlify/functions/signup-request.js'); Lreq.restore();   // load once to get the modules; each is called below with the stubs re-installed
      const Ladm = load(D, H, '../netlify/functions/signup-admin.js'); Ladm.restore();
      const Lact = load(D, H, '../netlify/functions/signup-activate.js'); Lact.restore();
      const Laas = load(D, H, '../netlify/functions/act-as.js'); Laas.restore();
      // The handlers read firebase-admin at call time, so keep the stubs on while they run.
      const orig = Module._load;
      Module._load = function (req) {
        if (req === 'firebase-admin') return D.fake;
        if (req === 'firebase-admin/firestore') return { getFirestore: (app, id) => { dbCalls.push(id); return H.db; } };
        return orig.apply(this, arguments);
      };
      const ol = console.log, oe = console.error; console.log = console.error = () => {};
      try {
        await withEnvVars({ HRM_DB: '1' }, async () => {
          const REQ = Lreq.mod.handler, ADM = Ladm.mod.handler, ACT = Lact.mod.handler, AAS = Laas.mod.handler;
          const adm = (tok, b) => post(ADM, Object.assign({ idToken: tok }, b));
          let r = await post(REQ, good);
          s.eq('signup-request: received', r.code, 200);
          s.eq('matched the HRM employee E1 (found only in the hrm database)', J(reqDocs(D)[0].flags.matchedEmployeeIds), J(['E1']));
          s.ok('the request itself is on the default database', reqDocs(D).length === 1 && !H.cols.signup_requests);
          s.ok('the hrm database was asked for by id "hrm-db"', dbCalls.length > 0 && dbCalls.every((x) => x === 'hrm-db'));
          const rid = reqDocs(D)[0].id;
          r = await adm('afnan', { action: 'list' });
          s.ok('signup-admin list: the matched employee is read from hrm', r.code === 200 && r.body.requests[0].matchedEmployees.length === 1 && r.body.requests[0].matchedEmployees[0].id === 'E1');
          r = await adm('afnan', { action: 'username-available', username: 'sara.khan', id: rid });
          s.ok('username-available: sees no clash', r.code === 200 && r.body.available === true);
          // a username held by an employee in the hrm database is a clash (read from hrm); the stale default copy is irrelevant
          H.seed('employees', 'E9', { name: 'Other', username: 'taken.name', status: 'active' });
          r = await adm('afnan', { action: 'username-available', username: 'taken.name', id: rid });
          s.ok('username-available: a name held in hrm is taken', r.code === 200 && r.body.available === false && r.body.reason === 'taken');
          r = await adm('afnan', { action: 'approve', requestId: rid, employeeId: 'E1', username: 'sara.khan', role: 'worker' });
          s.ok('approve: employee read from hrm, code issued', r.code === 200 && !!r.body.code, String(r.code));
          const code = r.body.code;
          r = await adm('afnan', { action: 'regenerate', requestId: rid });
          s.ok('regenerate: works (employee send-to hint read from hrm)', r.code === 200 && !!r.body.code);
          const act = await post(ACT, { username: 'sara.khan', code: r.body.code, password: 'blue-train-ladder-42' }, '20.0.0.1');
          s.eq('signup-activate: account created', act.code, 200);
          s.eq('the account is on the default database', D.count('user_accounts'), 1);
          s.eq('the username was linked on the HRM employee record', H.cols.employees.E1.username, 'sara.khan');
          s.ok('and nothing was written to a default "employees" collection', !D.cols.employees || D.cols.employees['DEFAULT-ONLY'].username === undefined && Object.keys(D.cols.employees).length === 1);
          s.ok('no user_accounts / signup_requests doc landed in hrm', !H.cols.user_accounts && !H.cols.signup_requests);
          s.eq('the old code no longer works (single use, default db)', (await post(ACT, { username: 'sara.khan', code, password: 'blue-train-ladder-42' }, '20.0.0.2')).code, 400);
          // act-as list reads employees from hrm
          const ar = await AAS({ httpMethod: 'POST', headers: {}, body: J({ action: 'list', idToken: 'afnanFresh' }) });
          const ab = JSON.parse(ar.body);
          s.ok('act-as list: the people are the hrm employees (E1, E9), not the stale default copy', ar.statusCode === 200 && ab.employees.map((e) => e.employeeId).sort().join() === 'E1,E9', ar.statusCode + ' ' + ar.body.slice(0, 120));
        });
      } finally { Module._load = orig; console.log = ol; console.error = oe; }
    }
  });

  // ── shopify-catalog-sync: the price mirror ───────────────────────────────────────
  s.section('shopify-catalog-sync: purchase_prices mirror (flag gated)');
  {
    const J2 = JSON.stringify;
    const mkState = () => ({ docs: {}, log: [], batches: [] });
    const mkDb = (state) => {
      const ref = (col, id) => ({ id, path: col + '/' + id, get ref() { return this; },
        async get() { const d = state.docs[col + '/' + id]; return { id, exists: !!d, ref: ref(col, id), data: () => d }; },
        async set(data) { state.docs[col + '/' + id] = JSON.parse(J2(data)); state.log.push(['set', col + '/' + id]); },
        async delete() { delete state.docs[col + '/' + id]; state.log.push(['delete', col + '/' + id]); } });
      return { collection(col) { return { doc(id) { return ref(col, id); }, async get() { return { docs: Object.keys(state.docs).filter((k) => k.indexOf(col + '/') === 0).map((k) => { const id = k.slice(col.length + 1); return { id, ref: ref(col, id), data: () => state.docs[k] }; }) }; } }; },
        batch() { const ops = []; return { set(r, d) { ops.push(['set', r, d]); }, delete(r) { ops.push(['delete', r]); }, async commit() { state.batches.push(ops.length); for (const [op, r, d] of ops) { if (op === 'set') await r.set(d); else await r.delete(); } } }; } };
    };
    const V = (id, sku, o1, o2, price) => ({ id, sku, option1: o1 || null, option2: o2 || null, option3: null, price: price || '1499.00', inventory_item_id: id * 10 });
    const PRODUCTS = [
      { id: 1, title: 'Live in Pants | Arctyc White', status: 'active', product_type: 'Live In Pants', tags: 'a', created_at: '2026-04-25', image: { src: 'https://cdn/i1.jpg' }, options: [{ position: 1, name: 'Color' }, { position: 2, name: 'Size' }], variants: [V(100, 'GST062-XS', 'Arctyc White', 'XS'), V(101, 'GST062-S', 'Arctyc White', 'S', '1499.5')] },
      { id: 7, title: 'CORE Tees | Stone Grey', status: 'archived', product_type: 'Basic Tee', tags: '', created_at: '', image: null, options: [], variants: [V(700, 'GB010-S', 'Grey', 'S')] }
    ];
    const shopifyFetch = async (url) => /oauth/.test(url) ? { ok: true, status: 200, json: async () => ({ access_token: 't' }) } : /products\.json/.test(url) ? { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ products: PRODUCTS }) } : { ok: false, status: 404, text: async () => '', json: async () => ({}) };
    async function runSync(flag) {
      const D = mkState(), H = mkState();
      const dDb = mkDb(D), hDb = mkDb(H);
      const admin = { apps: [1], initializeApp() {}, credential: { cert: () => ({}) }, firestore: Object.assign(() => dDb, { FieldValue: { serverTimestamp: () => 'TS' } }) };
      const orig = Module._load;
      Module._load = function (req) { if (req === 'firebase-admin') return admin; if (req === 'firebase-admin/firestore') return { getFirestore: (a, id) => (id === 'hrm-db' ? hDb : null) }; return orig.apply(this, arguments); };
      const f = path.join(ROOT, 'netlify', 'functions', 'shopify-catalog-sync.js');
      delete require.cache[f];
      const fn = require(f);
      const sf = global.fetch; global.fetch = shopifyFetch;
      const oe = console.log, oerr = console.error; console.log = console.error = () => {};
      let res;
      try {
        res = await withEnvVars({ SHOPIFY_CLIENT_ID: 'x', SHOPIFY_CLIENT_SECRET: 'x', SHOPIFY_STORE_DOMAIN: 'x', FIREBASE_SERVICE_ACCOUNT: '{}', HRM_DB: flag }, () => fn.handler({}));
      } finally { Module._load = orig; global.fetch = sf; console.log = oe; console.error = oerr; delete require.cache[f]; }
      return { res, D, H };
    }
    const off = await runSync(undefined), on = await runSync('1');
    s.eq('flag off: 200', off.res.statusCode, 200);
    s.eq('flag off: nothing in the hrm database', J(off.H.docs) + J(off.H.batches), '{}[]');
    s.eq('flag on: 200', on.res.statusCode, 200);
    const strip = (D) => { const d = JSON.parse(J(D.docs)); delete d['shopify_sync_meta/catalog_sync'].duration_ms; return J([d, D.log, D.batches]); };   // duration_ms is wall-clock
    s.eq('flag ON leaves the default database exactly as flag OFF (docs, write order, batches)', strip(on.D), strip(off.D));
    const mirror = Object.keys(on.H.docs).filter((k) => k.indexOf('purchase_prices/') === 0).sort();
    s.eq('flag on: one purchase_prices doc per variant, keyed by variant id', J(mirror), J(['purchase_prices/100', 'purchase_prices/101', 'purchase_prices/700']));
    s.eq('exactly the fields the employee_purchases create rule reads, nothing more', J(Object.keys(on.H.docs['purchase_prices/100']).sort()), J(['color', 'price', 'size', 'sku', 'product_title', 'status'].sort()));
    s.eq('values mirror shopify_products', J(on.H.docs['purchase_prices/100']), J({ status: 'active', sku: 'GST062-XS', product_title: 'Live in Pants | Arctyc White', color: 'Arctyc White', size: 'XS', price: 1499 }));
    s.ok('price is a number (the rule needs `is number`), 1499.5 kept as is', typeof on.H.docs['purchase_prices/100'].price === 'number' && on.H.docs['purchase_prices/101'].price === 1499.5);
    s.eq('an archived product mirrors status archived (the rule then refuses the purchase)', on.H.docs['purchase_prices/700'].status, 'archived');
    s.eq('the mirror is its own batch, on the hrm handle', J(on.H.batches), J([3]));
    const prod = on.D.docs['shopify_products/100'];
    s.ok('mirror fields equal the shopify_products ones', prod.sku === on.H.docs['purchase_prices/100'].sku && prod.product_title === on.H.docs['purchase_prices/100'].product_title && prod.price === on.H.docs['purchase_prices/100'].price && prod.status === on.H.docs['purchase_prices/100'].status && prod.color === on.H.docs['purchase_prices/100'].color && prod.size === on.H.docs['purchase_prices/100'].size);
  }

  // ── ma-backup: a second export for the hrm database ──────────────────────────────
  s.section('ma-backup: every HR collection is exported, from the default database (flag off) or the hrm database (flag on)');
  {
    const { loadFn, FAKE_SA, makeAdmin } = require('./ma-fake-admin');
    const T0 = Date.UTC(2026, 9, 5, 3, 30, 5), HR = 3600000;
    const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
    const mkRun = () => {
      const st = {};
      const fn = loadFn('netlify/functions/ma-backup.js', st);
      const calls = [], ops = {}; let n = 0;
      const fetchImpl = async (url, init) => {
        const body = init && init.body ? JSON.parse(init.body) : null;
        calls.push({ url, method: init.method, body });
        const ex = /databases\/([^/:]+):exportDocuments$/.exec(url);
        if (ex) { const name = 'projects/groovy-gatepass/databases/' + ex[1] + '/operations/OP' + (++n) + 'x'; ops[name] = { state: 'PROCESSING', prefix: body.outputUriPrefix }; return res(200, { name, metadata: { operationState: 'PROCESSING' } }); }
        const m = /v1\/(projects\/.+\/operations\/.+)$/.exec(url);
        if (m && init.method === 'GET') {
          const op = ops[m[1]]; if (!op) return res(404, { error: { message: 'nf' } });
          if (op.state === 'PROCESSING') return res(200, { name: m[1], metadata: { operationState: 'PROCESSING' } });
          if (op.state === 'FAILED') return res(200, { name: m[1], done: true, metadata: { operationState: 'FAILED' }, error: { code: 7, message: 'no access' } });
          return res(200, { name: m[1], done: true, metadata: { operationState: 'SUCCESSFUL', endTime: new Date(T0 + 60000).toISOString(), progressDocuments: { completedWork: '10' }, progressBytes: { completedWork: '2048' } }, response: { outputUriPrefix: op.prefix } });
        }
        return res(500, {});
      };
      const run = (now, env) => fn._test.runBackup({ db: makeAdmin(st).firestore(), env, nowMs: now, fetch: fetchImpl, getToken: async () => 'tok' });
      const row = () => st.docs['ma_backups/nightly-2026-10-05'];
      return { st, fn, calls, ops, run, row, exports: () => calls.filter((c) => /:exportDocuments$/.test(c.url)) };
    };
    const ENV = { FIREBASE_SERVICE_ACCOUNT: FAKE_SA, MA_BACKUP_BUCKET: 'groovy-books-backups' };

    const HRC = Array.from(hrmLib.HRM_COLLECTIONS), sorted = (a) => J(a.slice().sort());

    const off = mkRun();
    await off.run(T0, ENV);
    s.eq('flag off: one export, of (default), all collections, as before', J(off.exports().map((c) => [c.url.split('/databases/')[1], c.body.collectionIds.length])), J([['(default):exportDocuments', off.fn._test.MA_BACKUP_COLLECTIONS.length]]));
    const offIds = off.exports()[0].body.collectionIds;
    s.eq('flag off: all 33 HR collections are in that export', J([HRC.length, HRC.filter((c) => offIds.indexOf(c) < 0)]), J([33, []]));
    s.eq('flag off: no collection twice (the API requires it)', new Set(offIds).size, offIds.length);
    s.ok('flag off: within the 100 collection ids Firestore takes in one export', offIds.length <= 100, offIds.length);
    s.ok('flag off: the row has no hrmOperation', off.row().hrmOperation === undefined && off.row().state === 'running');

    const on = mkRun();
    await on.run(T0, Object.assign({ HRM_DB: '1' }, ENV));
    const ex = on.exports();
    s.eq('flag on: two exports, (default) then hrm', J(ex.map((c) => c.url.split('/databases/')[1])), J(['(default):exportDocuments', 'hrm-db:exportDocuments']));
    const dIds = ex[0].body.collectionIds, hIds = ex[1].body.collectionIds;
    s.eq('the default export lists no HR collection', J(dIds.filter((c) => HRC.indexOf(c) >= 0)), '[]');
    s.eq('the hrm export is exactly the 33 HR collections', sorted(hIds), sorted(HRC));
    s.eq('the two exports together are the flag-off list: nothing lost, nothing twice', sorted(dIds.concat(hIds)), sorted(offIds));
    s.eq('into a sibling prefix (-hrm)', ex[1].body.outputUriPrefix, ex[0].body.outputUriPrefix + '-hrm');
    s.eq('with the same consistent snapshotTime', ex[1].body.snapshotTime, ex[0].body.snapshotTime);
    s.ok('the row records both operations', /\/databases\/\(default\)\/operations\//.test(on.row().operation) && /\/databases\/hrm-db\/operations\//.test(on.row().hrmOperation) && on.row().state === 'running');
    s.eq('collectionIds on the row is the default list', J(on.row().collectionIds), J(dIds));
    s.eq('hrmCollectionIds on the row is the hrm list', J(on.row().hrmCollectionIds), J(hIds));
    // resolve: both still running -> pending
    const hrmOp = on.row().hrmOperation, defOp = on.row().operation;
    let rep = await on.run(T0 + HR, Object.assign({ HRM_DB: '1' }, ENV));
    s.ok('both running: stays running', on.row().state === 'running' && rep.pending.length === 1);
    on.ops[defOp].state = 'SUCCESSFUL';
    rep = await on.run(T0 + HR, Object.assign({ HRM_DB: '1' }, ENV));
    s.ok('default finished but hrm still running: NOT done yet', on.row().state === 'running');
    on.ops[hrmOp].state = 'SUCCESSFUL';
    rep = await on.run(T0 + 2 * HR, Object.assign({ HRM_DB: '1' }, ENV));
    s.ok('both finished: done', on.row().state === 'done' && on.row().ok === true);
    // hrm failure wins
    const bad = mkRun();
    await bad.run(T0, Object.assign({ HRM_DB: '1' }, ENV));
    bad.ops[bad.row().operation].state = 'SUCCESSFUL'; bad.ops[bad.row().hrmOperation].state = 'FAILED';
    await bad.run(T0 + HR, Object.assign({ HRM_DB: '1' }, ENV));
    s.ok('a failed hrm export fails the run, and says it was the hrm database', bad.row().state === 'failed' && /hrm database export failed/.test(bad.row().error), bad.row().error);
    // hrm export refused at start
    {
      const st = {}; const fn = loadFn('netlify/functions/ma-backup.js', st); let k = 0;
      const f = async (url, init) => { if (/hrm-db:exportDocuments/.test(url)) return res(404, { error: { message: 'database not found' } }); k++; return res(200, { name: 'projects/groovy-gatepass/databases/(default)/operations/OPz' + k, metadata: { operationState: 'PROCESSING' } }); };
      await fn._test.runBackup({ db: makeAdmin(st).firestore(), env: Object.assign({ HRM_DB: '1' }, ENV), nowMs: T0, fetch: f, getToken: async () => 'tok' });
      const r = st.docs['ma_backups/nightly-2026-10-05'];
      s.ok('hrm export refused at start: the run is recorded as failed, not silently half-backed-up', r.state === 'failed' && /refused the hrm database export/.test(r.error), r.error);
    }
  }

  return s;
};
