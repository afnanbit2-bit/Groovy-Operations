#!/usr/bin/env node
'use strict';
/* The `shortnames` transform: short function names at the very end of a release, the READABLE text kept under the md5 of what went live,
   patches applied to the readable text, a hard stop when the pair does not match. Runs publish.js against the local mock of the Rules API.
     node tools/rules/publish/test/shortnames.test.js [live.rules]
   Default text: the crude strip of the repo's firestore.rules. No credentials, no network. */
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process'), crypto = require('crypto'), assert = require('assert');
const L = require('../lib'), P = require('../patch'), SN = require('../shortnames'), mock = require('./mock-rules-api');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }; const eq = (a, b, m) => { assert.strictEqual(a, b, m); n++; };
const HERE = path.join(__dirname, '..'), TOOLS = path.join(HERE, '..');
const R0 = L.crudeStrip(fs.readFileSync(process.argv[2] || path.join(TOOLS, '..', '..', 'firestore.rules'), 'utf8'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-sn-')); let seq = 0;
const file = (name, text) => { const f = path.join(tmp, (++seq) + '-' + name); fs.writeFileSync(f, text); return f; };
const json = (name, o) => file(name, JSON.stringify(o));
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const EMAIL = 'rules-publisher@groovy-gatepass.iam.gserviceaccount.com';
const KEY = JSON.stringify({ type: 'service_account', project_id: 'groovy-gatepass', client_email: EMAIL, private_key: privateKey });
async function tool(env, m) {
  const out = path.join(tmp, (++seq) + '-out');
  const base = { PATH: process.env.PATH, OUT_DIR: out, MODE: 'publish', WHO: "Ammar's Claude", WHAT: 'shortnames self test', MAX_NODES: '999999', MAX_COMPILED: '999999', PHASE: 'release' };
  const net = { FIREBASE_RULES_SA_KEY: KEY, RULES_API_BASE: m.base, GOOGLE_TOKEN_URL: m.base + '/token' };
  const r = await new Promise(res => { const c = cp.spawn(process.execPath, [path.join(HERE, 'publish.js')], { env: Object.assign(base, net, env) }); let o = ''; c.stdout.on('data', d => { o += d; }); c.stderr.on('data', d => { o += d; }); c.on('close', code => res({ code, out: o })); });
  let result = null; try { result = JSON.parse(fs.readFileSync(path.join(out, 'result.json'), 'utf8')); } catch (x) { /* asserted */ }
  return { code: r.code, out: r.out, result, outDir: out };
}
const liveNow = m => m.state.rulesets.get(m.state.release.rulesetName).source.files[0].content;
const readableDir = (...texts) => { const d = fs.mkdtempSync(path.join(tmp, 'rd-')); texts.forEach(t => fs.writeFileSync(path.join(d, 'READABLE-' + L.md5(SN.mangle(t).text) + '.rules'), t)); return d; };
// an anchor on a FUNCTION NAME (it only exists in the readable text once the live text is shortened)
const fnLine = R0.split('\n').find(l => /^function \w+\(\) \{/.test(l));
const EDIT = { edits: [{ old_text: fnLine + '\n', new_text: 'function zzNewHelper() { return true; }\n' + fnLine + '\n', label: 'new helper' }], transform: [] };
const editedR0 = R0.replace(fnLine + '\n', 'function zzNewHelper() { return true; }\n' + fnLine + '\n');
const sc = async (name, fn) => { try { const note = await fn(); console.log('  ok  ' + name + (typeof note === 'string' ? '  -> ' + note : '')); } catch (x) { console.error('CASE FAILED: ' + name); throw x; } };

(async () => {
  await sc('mangle: deterministic, reversible, token-for-token the same but for function names, and smaller', async () => {
    const a = SN.mangle(R0), b = SN.mangle(R0);
    eq(a.text, b.text); eq(SN.restore(a.text, a.map), R0); ok(SN.check(R0, a.text, a.map));
    const csize = require(path.join(TOOLS, 'csize.js')), s0 = csize.sizeOf(file('r.rules', R0)), s1 = csize.sizeOf(file('m.rules', a.text));
    ok(s1 < s0 - 1000, 'compiled ' + s0 + ' -> ' + s1); return s0 + ' -> ' + s1 + ' B compiled, ' + Object.keys(a.map).length + ' functions';
  });
  await sc('check refuses anything but a function rename', async () => {
    const a = SN.mangle(R0), t = SN.tokens(a.text); const i = t.findIndex(x => x === 'allow'); const bad = t.slice(); bad[i] = 'allo';
    assert.throws(() => SN.check(R0, bad.join(''), a.map), /token \d+ changed/); n++;
    const dup = Object.assign({}, a.map); const ks = Object.keys(dup); dup[ks[1]] = dup[ks[0]]; assert.throws(() => SN.check(R0, a.text, dup), /share the name|changed/); n++;
    assert.throws(() => SN.mangle('function f(x) { return x; }\nmatch /a/{f} { allow read: if f(1); }\nx.f'), /member|not a call/); n++;
  });
  await sc('release 1: live is the long text, `shortnames` shortens it and the readable copy is written', async () => {
    const m = await mock.start({ liveContent: R0, publicKey, clientEmail: EMAIL, behaviour: {} });
    const x = await tool({ PATCH_FILE: json('p.json', { transform: ['shortnames'] }) }, m); m.server.close();
    eq(x.code, 0, x.out); eq(x.result.status, 'published');
    const M0 = SN.mangle(R0).text; eq(L.md5(liveNow(m)), L.md5(M0), 'live is the shortened text');
    eq(fs.readFileSync(path.join(x.outDir, 'readable.rules'), 'utf8'), R0); eq(x.result.readableMd5, L.md5(R0));
  });
  await sc('release 2: live shortened, a patch anchored on a LONG function name applies to the readable copy and is shortened again', async () => {
    const M0 = SN.mangle(R0).text, m = await mock.start({ liveContent: M0, publicKey, clientEmail: EMAIL, behaviour: {} });
    const x = await tool({ PATCH_FILE: json('p.json', EDIT), READABLE_DIR: readableDir(R0) }, m); m.server.close();
    eq(x.code, 0, x.out); eq(x.result.status, 'published');
    const after = liveNow(m), want = SN.mangle(editedR0); eq(after, want.text);
    eq(SN.restore(after, want.map), editedR0); eq(fs.readFileSync(path.join(x.outDir, 'readable.rules'), 'utf8'), editedR0);
    ok(!/function zzNewHelper/.test(after), 'the new helper got a short name'); ok(x.result.patch.transforms.some(t => t.name === 'shortnames' && t.sticky), 'kept shortened without being asked');
  });
  await sc('stop: live is shortened and no readable copy is kept for its md5 (patch cannot find the long name)', async () => {
    const M0 = SN.mangle(R0).text, m = await mock.start({ liveContent: M0, publicKey, clientEmail: EMAIL, behaviour: {} });
    const x = await tool({ PATCH_FILE: json('p.json', EDIT), READABLE_DIR: readableDir() }, m); m.server.close();
    ok(x.code !== 0); eq(x.result.stop, 'CONFLICT'); eq(L.md5(liveNow(m)), L.md5(M0), 'live untouched');
  });
  await sc('stop: the readable copy does not give live when shortened (someone published outside the workflow)', async () => {
    const M0 = SN.mangle(R0).text, other = R0 + 'match /zz_other/{id} {\nallow read: if false;\n}\n';
    const d = fs.mkdtempSync(path.join(tmp, 'rd-')); fs.writeFileSync(path.join(d, 'READABLE-' + L.md5(M0) + '.rules'), editedR0);
    const m = await mock.start({ liveContent: M0, publicKey, clientEmail: EMAIL, behaviour: {} });
    const x = await tool({ PATCH_FILE: json('p.json', EDIT), READABLE_DIR: d }, m); m.server.close();
    ok(x.code !== 0); eq(x.result.stop, 'NAMES_MISMATCH'); eq(L.md5(liveNow(m)), L.md5(M0), 'live untouched'); ok(other.length > 0);
  });
  await sc('rollback: a snapshot of the previous LONG text puts it back (and its readable copy is the text itself)', async () => {
    const M0 = SN.mangle(R0).text, m = await mock.start({ liveContent: M0, publicKey, clientEmail: EMAIL, behaviour: {} });
    const cand = file('cand.rules', R0);
    const x = await tool({ CANDIDATE_FILE: cand, EXPECTED_LIVE_MD5: L.md5(M0), EXPECTED_CANDIDATE_MD5: L.md5(R0), ALLOW_REMOVED_BLOCKS: 'ALL' }, m); m.server.close();
    eq(x.code, 0, x.out); eq(x.result.status, 'published'); eq(L.md5(liveNow(m)), L.md5(R0)); ok(!fs.existsSync(path.join(x.outDir, 'readable.rules')), 'no readable file for an unshortened release');
  });
  await sc('the first shortening is wanted explicitly; a plain patch on a long live text stays long', async () => {
    const m = await mock.start({ liveContent: R0, publicKey, clientEmail: EMAIL, behaviour: {} });
    const x = await tool({ PATCH_FILE: json('p.json', EDIT) }, m); m.server.close();
    eq(x.code, 0, x.out); eq(L.md5(liveNow(m)), L.md5(editedR0));
  });
  await sc('record.sh keeps the readable copy under the live md5; resolve.js hands it to the next run', async () => {
    const git = (cwd, ...a) => cp.execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: Object.assign({}, process.env, { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' }) }).trim();
    const origin = path.join(tmp, 'origin.git'), work = path.join(tmp, 'work'), W = path.join(tmp, 'W');
    fs.mkdirSync(origin); git(origin, 'init', '-q', '--bare', '-b', 'main'); git(origin, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
    fs.mkdirSync(path.join(work, 'rules-publish-requests'), { recursive: true }); git(work, 'init', '-q', '-b', 'main'); git(work, 'remote', 'add', 'origin', origin);
    const m = await mock.start({ liveContent: R0, publicKey, clientEmail: EMAIL, behaviour: {} });
    const x = await tool({ PATCH_FILE: json('p.json', { transform: ['shortnames'] }) }, m); m.server.close(); eq(x.code, 0, x.out);
    cp.execFileSync('bash', [path.join(HERE, 'record.sh')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH, HOME: tmp, OUT_DIR: path.join(tmp, 'merged'), OUT_DIRS: x.outDir, REMOTE_URL: origin, LOG_BRANCH: 'rules-live-log', RUN_URL: 'https://example.invalid/run/1', REQUEST_ID: '20261227-1700utc-test-short', MODE: 'publish', RUN_RESULT: 'success' } });
    const M0 = SN.mangle(R0).text, key = 'live/READABLE-' + L.md5(M0) + '.rules';
    eq(git(origin, 'show', 'rules-live-log:' + key), R0.trim(), 'the readable copy is on the log branch under the md5 of what went live');
    eq(git(origin, 'show', 'rules-live-log:live/LATEST.rules'), M0.trim());
    fs.writeFileSync(path.join(work, 'rules-publish-requests', '20261227-1710utc-test-next.json'), JSON.stringify({ mode: 'publish', who: "Ammar's Claude", what_changed: 'next', session: 'ammar', expires_at: new Date(Date.now() + 3600e3).toISOString().replace(/\.\d+Z$/, 'Z'), patch: EDIT }));
    fs.writeFileSync(path.join(work, 'NOTES.md'), '# notes\n'); git(work, 'add', '-A'); git(work, 'commit', '-q', '-m', 'request'); git(work, 'push', '-q', 'origin', 'main');
    const r = cp.spawnSync(process.execPath, [path.join(HERE, 'resolve.js')], { cwd: work, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: tmp, WORK_DIR: W, REQUEST_ID: '20261227-1710utc-test-next', REQUEST_SHA: git(work, 'rev-parse', 'HEAD'), INPUT_MODE: 'publish' } });
    eq(r.status, 0, r.stdout + r.stderr); eq(fs.readFileSync(path.join(W, 'readable', 'READABLE-' + L.md5(M0) + '.rules'), 'utf8').trim(), R0.trim());
  });
  console.log('rules-publish shortnames: all ' + n + ' assertions passed');
  fs.rmSync(tmp, { recursive: true, force: true });
})().catch(e => { console.error(e); process.exit(1); });
