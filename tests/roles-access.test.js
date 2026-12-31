/* Roles, not names, step 3: every function that let people in by address also takes a role, and nothing more
   (netlify/lib/role-access.js). Each function is asked with every code of the table, one at a time, so a code that opens
   too much fails here as well as one that opens too little. In-memory Firestore and Auth (tests/signup-stub.js), no
   network, NOT run against live Firebase. The people who hold a code are made up; the old lists are read from the functions. */
'use strict';
const fs = require('fs');
const path = require('path');
const Module = require('module');
const { suite, ROOT } = require('./harness');
const stub = require('./signup-stub');
const R = require('../js/roles-core.js');

const J = JSON.stringify, DAY = 864e5;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const CODES = R.ROL_TABLE.map(x => x.code);
const fn = n => '../netlify/functions/' + n + '.js';

// name, the codes that open it, live = also asks the records, the body, what to stub out behind the check
const CHECKS = [
  ['board-seed', ['own'], false, {}],
  ['denim-ledger-sync-now-background', ['own'], false, {}],
  ['postex-reconcile-now-background', ['own'], false, {}],
  ['shopify-order-backfill', ['own'], false, { since: 'x' }],
  ['shopify-order-refresh-now-background', ['own'], false, {}],
  ['shopify-sync-repair-background', ['own'], false, { from: 'x' }],
  ['shopify-catalog-now-background', ['own', 'opm'], false, {}],
  ['marketing-discounts', ['own', 'col'], false, { action: 'x' }],
  ['instagram-business-discovery', ['own', 'col'], false, { action: 'x' }],
  ['bridge-ping', ['own', 'opm', 'ffl', 'csl'], false, {}],
  ['admin-reset-password', ['own', 'opm'], true, { targetEmail: 'testb@groovy.op', newPassword: 'Quiet-Lamp-4417-Rope' }],
  ['admin-seed-profiles', ['own', 'opm'], true, { accounts: [{ username: 'testb', email: 'testb@groovy.op' }] }],
  ['admin-rename-display', ['own'], true, {}],
  ['denim-ledger-redact', ['own'], true, { orderId: '1' }],
  ['signup-admin', ['own'], true, { action: 'x' }],
  ['act-as', ['own'], true, { action: 'start', employeeId: 'E-none' }],
  ['ma-attach', ['own', 'acl'], true, { action: 'x' }],
  ['ma-share', ['own', 'acl'], true, { action: 'x' }],
  ['ma-rollup-now-background', ['own', 'acl'], true, {}],
  ['shopify-article-rollup-now-background', ['own'], true, {}]
];
const ENV = { FIREBASE_SERVICE_ACCOUNT: '{"project_id":"demo-test","client_email":"x@demo-test","private_key":"k"}', SHOPIFY_CLIENT_ID: 'x', SHOPIFY_CLIENT_SECRET: 'x', SHOPIFY_STORE_DOMAIN: 'x.invalid',
  SX_RUN: '1', SIGNUP_ENABLED: '1', SIGNUP_PEPPER: 'pepper-for-the-test-only-0123456789', ACTAS_ENABLED: '1' };
const UNSET = ['POSTEX_API_TOKEN', 'HRM_DB', 'DENIM_LEDGER_WRITE', 'SHOPIFY_ACCESS_TOKEN'];

module.exports = async function () {
  const s = suite('roles-access');
  const saved = {}, keys = Object.keys(ENV).concat(UNSET);
  keys.forEach(k => { saved[k] = process.env[k]; delete process.env[k]; });
  Object.assign(process.env, ENV);
  const orig = Module._load, oe = console.error, ol = console.log, ow = console.warn, realFetch = global.fetch;
  let env = null;
  // Behind the check nothing real runs: a job answers at once and the network is shut.
  const live = { apps: [{}], initializeApp() {}, credential: { cert: () => ({}) }, auth: () => env.auth, firestore: Object.assign(() => env.db, { FieldPath: { documentId: () => '__name__' } }) };   // a function keeps the first one it was given
  const jobs = {
    'firebase-admin': () => live,
    '../../scripts/board-seed-plan.js': () => ({ runSeed: async () => ({}) }),
    '../lib/denim-ledger-core': () => ({ runSync: async () => ({}), redactName: async () => ({ ok: true }) }),
    './shopify-catalog-sync.js': () => ({ handler: async () => ({ statusCode: 200, body: '{}' }) }),
    './ma-rollup-background.js': () => ({ runRollup: async () => ({ state: 'done' }) }),
    './shopify-article-rollup-background.js': () => ({ runRollup: async () => ({ state: 'done' }) })
  };
  const fresh = () => Object.keys(require.cache).forEach(k => { if (/[\\/]netlify[\\/]/.test(k)) delete require.cache[k]; });
  fresh();
  Module._load = function (req) { return jobs[req] ? jobs[req]() : orig.apply(this, arguments); };
  global.fetch = async () => { throw new Error('no network in this test'); };
  const quiet = async f => { console.log = console.error = console.warn = () => {}; try { return await f(); } finally { console.log = ol; console.error = oe; console.warn = ow; } };
  try {
    await gates(s, e => { env = e; }, quiet);
    await targets(s, e => { env = e; }, quiet);
    await codesOfToken(s);
    sources(s);
  } finally {
    Module._load = orig; global.fetch = realFetch; console.log = ol; console.error = oe; console.warn = ow; fresh();
    keys.forEach(k => { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; });
  }
  return s;
};

function world() {
  const env = stub.make(), byUid = {};
  const login = (uid, email, o) => { byUid[uid] = Object.assign({ uid, email, disabled: false }, o); env.users[email] = byUid[uid]; };
  env.auth.getUser = async uid => { if (!byUid[uid]) throw Object.assign(new Error('nf'), { code: 'auth/user-not-found' }); return byUid[uid]; };
  env.auth.getUsers = async l => ({ users: l.map(x => env.users[x.email]).filter(Boolean) });
  env.auth.updateUser = async (uid, p) => { env.reset = [uid, Object.keys(p).join()]; };
  login('U-testa', 'testa@groovy.op'); login('U-testb', 'testb@groovy.op');
  // a token: fresh sign-in, address, codes; `o` adds or takes away
  const token = (codes, o) => { const t = Object.assign({ uid: 'U-testa', email: 'testa@groovy.op', auth_time: Math.floor(Date.now() / 1000), r: codes }, o); Object.keys(t).forEach(k => t[k] === undefined && delete t[k]); env.tokens.T = t; return t; };
  const hold = (code, uid, o) => env.seed('role_assignments', code + '-' + uid, Object.assign({ role: R.rolByCode(code).id, code, uid, employeeId: 'E-' + uid, from: Date.now() - DAY, to: null, closing: null, endedAt: null }, o));
  return { env, login, token, hold };
}
async function ask(quiet, name, body, tok) {
  const ev = { httpMethod: 'POST', headers: { authorization: 'Bearer ' + (tok || 'T') }, body: J(Object.assign({ idToken: tok || 'T' }, body)) };
  const r = await quiet(() => name === 'bridge-ping' ? require('../netlify/lib/bridge-core.js').http('ping', ev, { fetchFn: global.fetch }) : require(fn(name)).handler(ev));
  return { http: r.statusCode, body: JSON.parse(r.body || '{}'), open: r.statusCode !== 401 && r.statusCode !== 403 };
}

async function gates(s, use, quiet) {
  const { QA_EMAIL, QA_UID } = require('../netlify/lib/bridge-core.js');
  const { OWNER_EMAILS } = require('../netlify/lib/signup-core.js');
  for (const [name, codes, live, body] of CHECKS) {
    s.section(name + ': ' + codes.join(', ') + (live ? ' (records)' : ' (token)'));
    const run = async (held, o, rec) => {
      const w = world(); use(w.env);
      const t = w.token(held, o);
      if (rec !== false) held.filter(c => R.rolByCode(c)).forEach(c => w.hold(c, t.uid, rec));
      return ask(quiet, name, body);
    };
    const opened = [];
    for (const c of CODES) if ((await run([c])).open) opened.push(c);
    s.eq('opened by exactly these codes, one at a time', opened.sort().join(), codes.slice().sort().join());
    s.ok('no code, a made-up code, both labels: refused', !(await run([])).open && !(await run(['zzz'])).open && !(await run(['bnd', 'fac'])).open);
    const w = world(); use(w.env); w.token(undefined, { uid: 'U-old', email: OWNER_EMAILS[0] }); w.login('U-old', OWNER_EMAILS[0]);
    s.ok('the old list with no code still passes', (await ask(quiet, name, body)).open);
    const c = codes[codes.length - 1];
    s.ok('act-as is refused by role', !(await run([c], { actAs: 'U-o', actAsExp: Date.now() + 6e4, actId: 'L' })).open);
    s.ok('the test login is refused, by uid and by address', !(await run([c], { uid: QA_UID, email: 'x@groovy.op' })).open && (name === 'bridge-ping' || !(await run([c], { uid: QA_UID, email: QA_EMAIL })).open) && !(await run([c], { email: QA_EMAIL })).open);
    s.ok('an outside address is refused', !(await run([c], { email: 'testa@example.com' })).open);
    s.ok('a passkey token (no address) passes, one of an unknown login does not', (await run([c], { email: undefined })).open && !(await run([c], { email: undefined, uid: 'U-gone' })).open);
    if (!live) { s.ok('the token alone is enough', (await run([c], {}, false)).open); continue; }
    s.ok('a code in the token with no record, an ended, expired or closing one: refused', !(await run([c], {}, false)).open && !(await run([c], {}, { endedAt: 5 })).open && !(await run([c], {}, { to: 5 })).open && !(await run([c], {}, { closing: { by: 'x' } })).open);
    const f = world(); use(f.env); f.token([c]); f.hold(c, 'U-testa');
    const real = f.env.db.collection;
    f.env.db.collection = n => { if (n === 'role_assignments') throw new Error('down'); return real(n); };
    s.ok('records that cannot be read are a refusal', !(await ask(quiet, name, body)).open);
  }
}

async function targets(s, use, quiet) {
  const reset = CHECKS.find(c => c[0] === 'admin-reset-password')[3];
  s.section('who a role may act on');
  const go = async (code, claims) => {
    const w = world(); use(w.env); w.token([code]); w.hold(code, 'U-testa');
    w.login('U-testb', 'testb@groovy.op', { customClaims: claims });
    return [(await ask(quiet, 'admin-reset-password', reset)).http, w.env.reset];
  };
  s.eq('an Operations Manager resets a worker', J(await go('opm', { role: 'worker' })), J([200, ['U-testb', 'password']]));
  s.eq('and never an Owner by role', J(await go('opm', { r: ['own'] })), J([403, undefined]));
  s.eq('an Owner resets an Owner', J(await go('own', { r: ['own'] })), J([200, ['U-testb', 'password']]));
  {
    const { OWNER_EMAILS } = require('../netlify/lib/signup-core.js');
    const w = world(); use(w.env); w.token(['opm']); w.hold('opm', 'U-testa'); w.login('U-old', OWNER_EMAILS[0]);
    s.eq('nor an address of the old owners list', (await ask(quiet, 'admin-reset-password', Object.assign({}, reset, { targetEmail: OWNER_EMAILS[0] }))).http, 403);
  }
  const { accountHas } = require('../netlify/lib/role-access.js');
  s.ok('accountHas reads stored claims, and a damaged record is no role', accountHas({ customClaims: { r: ['own'] } }, 'own') && !accountHas({ customClaims: { r: 'own' } }, 'own') && !accountHas(null, 'own') && !accountHas({ customClaims: { r: ['bnd'] } }, 'bnd'));
  const act = async claims => {
    const w = world(); use(w.env); w.token(['own']); w.hold('own', 'U-testa');
    w.env.seed('employees', 'E-b', { username: 'testb', name: 'Test B', status: 'active' });
    w.login('U-testb', 'testb@groovy.op', { customClaims: claims });
    w.env.auth.createCustomToken = async () => 'CT';
    return ask(quiet, 'act-as', { action: 'start', employeeId: 'E-b', reason: 'Test reason' });
  };
  const owner = await act({ r: ['own'] }), plain = await act({ r: ['str'] });
  s.ok('an Owner by role cannot be acted as, anybody else can', owner.http === 403 && /Owners cannot/.test(owner.body.error) && plain.http === 200, J([owner, plain.http]));
}

// tokenCodes: the codes of a verified token for a function that is open to everybody and only widens by role (netlify/lib/dash-scope.js). Not a gate.
function codesOfToken(s) {
  s.section('tokenCodes: the token\'s codes, with the same exclusions as the gates');
  const { tokenCodes } = require('../netlify/lib/role-access.js');
  const { QA_EMAIL, QA_UID } = require('../netlify/lib/bridge-core.js');
  const t = (o) => Object.assign({ uid: 'U-testa', email: 'testa@groovy.op', r: ['own', 'bnd', 'zzz'] }, o);
  s.eq('a staff login: its codes, no label, no made-up code', J(tokenCodes(t(), 'testa@groovy.op')), J(['own']));
  s.eq('act-as: none', J(tokenCodes(t({ actAs: 'U-o', actAsExp: Date.now() + 6e4, actId: 'L' }), 'testa@groovy.op')), '[]');
  s.eq('the test login by uid and by address: none', J([tokenCodes(t({ uid: QA_UID }), 'x@groovy.op'), tokenCodes(t(), QA_EMAIL)]), J([[], []]));
  s.eq('an outside address, no address, a missing token: none', J([tokenCodes(t(), 'testa@example.com'), tokenCodes(t(), ''), tokenCodes(null, 'testa@groovy.op')]), J([[], [], []]));
  s.eq('claims that are not a list: none', J([tokenCodes(t({ r: 'own' }), 'testa@groovy.op'), tokenCodes(t({ r: undefined }), 'testa@groovy.op')]), J([[], []]));
  // isLookOnly: the pinned identity (address AND uid) of the test login, never acting. The one place the dashboard asks; it names nobody.
  const { isLookOnly, liveCodes } = require('../netlify/lib/role-access.js');
  s.ok('isLookOnly: the pinned address and uid, and nothing else', isLookOnly({ uid: QA_UID }, QA_EMAIL) && isLookOnly({ sub: QA_UID }, ' ' + QA_EMAIL.toUpperCase() + ' ')
    && !isLookOnly({ uid: QA_UID }, 'testa@groovy.op') && !isLookOnly({ uid: 'U-testa' }, QA_EMAIL) && !isLookOnly(null, QA_EMAIL) && !isLookOnly({ uid: QA_UID }, '') && !isLookOnly({ uid: QA_UID, r: ['own'] }, 'testa@example.com'));
  s.ok('isLookOnly: an act-as session is never the test login', !isLookOnly({ uid: QA_UID, actAs: 'U-o', actAsExp: Date.now() + 6e4, actId: 'L' }, QA_EMAIL));
  // liveCodes: the live records, one query; unreadable = null (the caller refuses)
  const wenv = stub.make();
  const adm = { firestore: () => wenv.db };
  const rec = (id, o) => wenv.seed('role_assignments', id, Object.assign({ role: 'x', code: 'hra', uid: 'U-testa', from: Date.now() - 1e6, to: null, closing: null, endedAt: null }, o));
  rec('a1', {}); rec('a2', { code: 'ppr', endedAt: Date.now() - 5 }); rec('a3', { code: 'pck', closing: { by: 'x', at: 1 } }); rec('a4', { code: 'pcl', uid: 'U-other' });
  return (async () => {
    s.eq('liveCodes: only the open, unclosed, own records count', J(await liveCodes(adm, { uid: 'U-testa' })), J(['hra']));
    const oe = console.error; console.error = () => {};
    const broken = await liveCodes({ firestore: () => ({ collection: () => { throw new Error('down'); } }) }, { uid: 'U-testa' });
    console.error = oe;
    s.eq('liveCodes: records that cannot be read are null, not an empty list', broken, null);
  })();
}

function sources(s) {
  s.section('no function asks another way');
  const files = ['functions', 'lib'].flatMap(d => fs.readdirSync(path.join(ROOT, 'netlify', d)).filter(f => f.endsWith('.js')).map(f => 'netlify/' + d + '/' + f));
  const uses = files.filter(f => /\b(byToken|byRecords)\(/.test(read(f)) && f !== 'netlify/lib/role-access.js');
  // the three libs stand for the functions behind them
  const want = CHECKS.map(c => c[0]).filter(n => !/^(ma-|signup-admin|bridge-ping|shopify-article)/.test(n)).map(n => 'netlify/functions/' + n + '.js').concat(['netlify/lib/bridge-core.js', 'netlify/lib/ma-server.js', 'netlify/lib/signup-server.js']);
  s.eq('every use of the helper is in the table above', uses.sort().join('\n'), want.sort().join('\n'));
  s.eq('every list check beside it still runs first', uses.filter(f => !/(includes\([^\n]*\)|indexOf\([^\n]*\) < 0|isOwnerEmail\([^\n]*\))[^\n]*(&&|\|\|)[^\n]*(byToken|byRecords)\(/.test(read(f))).join(), '');
  s.ok('labels are in no call', !uses.some(f => /(byToken|byRecords)\([^)]*['"](bnd|fac)['"]/.test(read(f))));
}
