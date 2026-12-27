#!/usr/bin/env node
'use strict';
/* Named-database publishing (database "hrm-db" in the test; the real id must be 4-63 chars): the release path
   projects/<p>/releases/cloud.firestore/database/<id>, the FIRST release of a database that has none (POST releases),
   a later patch on it (PATCH), the default database untouched, per-database LATEST/ledger files via record.sh,
   request.js validation. No credentials, no network (mock Rules API). */
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process'), crypto = require('crypto'), assert = require('assert');
const L = require('../lib'), R = require('../request'), mock = require('./mock-rules-api');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }; const eq = (a, b, m) => { assert.strictEqual(a, b, m); n++; };
const root = path.join(__dirname, '..', '..', '..', '..');
const hrmText = L.crudeStrip(fs.readFileSync(path.join(root, 'firestore.hrm.rules'), 'utf8'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-db-'));
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const EMAIL = 'rules-publisher@groovy-gatepass.iam.gserviceaccount.com';
const KEY = JSON.stringify({ type: 'service_account', project_id: 'groovy-gatepass', client_email: EMAIL, private_key: privateKey });
const EMPTY = L.md5('');

// request.js
eq(R.normalize('a', JSON.stringify({ mode: 'check', patch: { transform: ['diet'] } })).database, '(default)', 'default database when absent');
eq(R.normalize('a', JSON.stringify({ mode: 'check', database: 'hrm-db', patch: { transform: ['diet'] } })).database, 'hrm-db');
for (const bad of ['HRM-db', 'hrm db', '../x', '-abc', 'abc-', 'ab', 'x'.repeat(64)]) assert.throws(() => R.normalize('a', JSON.stringify({ mode: 'check', database: bad, patch: { transform: ['diet'] } })), /database/, bad), n++;
eq(R.build('x.json', JSON.stringify({ mode: 'fetch', database: 'hrm-db' }), 'main', 'a'.repeat(40)).inputs.database, 'hrm-db', 'the relay passes the database');

async function run(name, mockOpts, env, check) {
  const m = await mock.start(Object.assign({ publicKey, clientEmail: EMAIL }, mockOpts));
  const out = path.join(tmp, name.replace(/\W+/g, '_'));
  const e = Object.assign({ PATH: process.env.PATH, FIREBASE_RULES_SA_KEY: KEY, RULES_API_BASE: m.base, GOOGLE_TOKEN_URL: m.base + '/token', OUT_DIR: out, MAX_NODES: '999999', MAX_COMPILED: '999999', WHO: 'db test', WHAT: 'db self test' }, env);
  const r = await new Promise(res => { const c = cp.spawn(process.execPath, [path.join(__dirname, '..', 'publish.js')], { env: e }); let o = ''; c.stdout.on('data', d => { o += d; }); c.stderr.on('data', d => { o += d; }); c.on('close', code => res({ code, out: o })); });
  m.server.close();
  let result = null; try { result = JSON.parse(fs.readFileSync(path.join(out, 'result.json'), 'utf8')); } catch (x) { /* asserted */ }
  try { check({ code: r.code, out: r.out, result, st: m.state, outDir: out }); } catch (x) { console.error('CASE FAILED: ' + name + '\n' + r.out + '\ncalls: ' + m.state.calls.join(' | ')); throw x; }
  console.log('  ok  ' + name + ' -> exit ' + r.code + (result && result.stop ? ' ' + result.stop : ''));
}
const candFile = path.join(tmp, 'hrm.rules'); fs.writeFileSync(candFile, hrmText);
const snap = { MODE: 'publish', DATABASE: 'hrm-db', CANDIDATE_FILE: candFile, EXPECTED_LIVE_MD5: EMPTY, EXPECTED_CANDIDATE_MD5: L.md5(hrmText) };

(async () => {
  await run('fetch of a database with no release', { database: 'hrm-db', noRelease: true }, { MODE: 'fetch', DATABASE: 'hrm-db' }, x => {
    eq(x.code, 0); eq(x.result.database, 'hrm-db'); eq(x.result.live.md5, EMPTY); ok(x.result.firstRelease); eq(x.st.writes, 0);
    ok(x.st.calls.indexOf('GET /v1/projects/groovy-gatepass/releases/cloud.firestore/database/hrm-db') >= 0, 'named release path'); });
  await run('first release of a named database creates the release (POST), verifies', { database: 'hrm-db', noRelease: true }, snap, x => {
    eq(x.code, 0, x.out); eq(x.result.status, 'published'); eq(x.result.released.md5, L.md5(hrmText)); ok(x.st.created);
    ok(x.st.calls.some(c => c === 'POST /v1/projects/groovy-gatepass/releases'), 'create release'); ok(!x.st.calls.some(c => /^PATCH/.test(c)), 'no PATCH');
    eq(x.result.database, 'hrm-db'); ok(/CREATED/.test(x.result.steps.join('\n'))); });
  await run('first release with the wrong expected live md5 stops', { database: 'hrm-db', noRelease: true }, Object.assign({}, snap, { EXPECTED_LIVE_MD5: L.md5('x') }), x => { eq(x.code, 10); eq(x.result.stop, 'LIVE_MD5_MISMATCH'); eq(x.st.writes, 0); });
  const edit = { edits: [{ old_text: 'match /purchase_prices/{variantId} {\nallow read:   if qin();', new_text: 'match /purchase_prices/{variantId} {\nallow read:   if isOM();', label: 'tighten' }] };
  const pf = path.join(tmp, 'patch.json'); fs.writeFileSync(pf, JSON.stringify(edit));
  await run('a patch on a named database that has rules: PATCH on the database release', { database: 'hrm-db', liveContent: hrmText }, { MODE: 'publish', DATABASE: 'hrm-db', PATCH_FILE: pf, MAX_NODES: '999999' }, x => {
    eq(x.code, 0, x.out); eq(x.result.status, 'published'); ok(x.st.calls.some(c => c === 'PATCH /v1/projects/groovy-gatepass/releases/cloud.firestore/database/hrm-db'), 'PATCH on the database release');
    ok(!x.st.calls.some(c => /POST \/v1\/projects\/groovy-gatepass\/releases$/.test(c))); ok(/isOM\(\)/.test(x.st.rulesets.get(x.st.release.rulesetName).source.files[0].content)); });
  await run('the default database is unchanged (cloud.firestore, PATCH only)', { liveContent: hrmText }, { MODE: 'publish', PATCH_FILE: pf }, x => {
    eq(x.code, 0, x.out); eq(x.result.database, '(default)'); ok(x.st.calls.some(c => c === 'PATCH /v1/projects/groovy-gatepass/releases/cloud.firestore')); ok(!x.st.calls.some(c => /database/.test(c))); });
  console.log('rules-publish database e2e: all ' + n + ' assertions passed');
})().catch(e => { console.error(e); process.exit(1); });
