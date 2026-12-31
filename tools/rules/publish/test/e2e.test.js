#!/usr/bin/env node
'use strict';
/* Dry run of publish.js against the local mock of the Google token endpoint and the Firebase Rules API: proves the
   call sequence, every stop condition and the after-publish verification. No credentials, no network.
     node tools/rules/publish/test/e2e.test.js <live.rules> <candidate.rules> [path of tools/rules/ast.js]
   Default: live = crude strip of the repo's firestore.rules, candidate = the same text plus one harmless block. */
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process'), crypto = require('crypto'), assert = require('assert');
const L = require('../lib'), mock = require('./mock-rules-api');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }; const eq = (a, b, m) => { assert.strictEqual(a, b, m); n++; };

const repoRules = path.join(__dirname, '..', '..', '..', '..', 'firestore.rules');
const liveText = L.crudeStrip(fs.readFileSync(process.argv[2] || repoRules, 'utf8'));
const extra = 'match /zz_publish_selftest/{id} {\nallow read: if false;\n}\n';
const candSrc = process.argv[3] ? fs.readFileSync(process.argv[3], 'utf8')
  : liveText.replace(/\n\}\n\}\n$/, '\n' + extra + '}\n}\n');
const AST = process.argv[4] || '';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-e2e-'));
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const EMAIL = 'rules-publisher@groovy-gatepass.iam.gserviceaccount.com';
const KEY = JSON.stringify({ type: 'service_account', project_id: 'groovy-gatepass', client_email: EMAIL, private_key: privateKey });
const liveMd5 = L.md5(liveText), candText = L.crudeStrip(candSrc), candMd5 = L.md5(candText);
assert.notStrictEqual(liveMd5, candMd5, 'the candidate must differ from live');
const file = (name, text) => { const f = path.join(tmp, name); fs.writeFileSync(f, text); return f; };
const candFile = file('cand.rules', '// a header comment the strip removes\n' + candSrc.replace(/^/gm, '  '));

async function run(name, env, behaviour, check) {
  const m = await mock.start({ liveContent: liveText, publicKey, clientEmail: EMAIL, behaviour, userToken: 'ya29.user-token-of-the-owner' });
  const out = path.join(tmp, name.replace(/\W+/g, '_'));
  const e = Object.assign({ PATH: process.env.PATH, FIREBASE_RULES_SA_KEY: KEY, RULES_API_BASE: m.base, GOOGLE_TOKEN_URL: m.base + '/token', OUT_DIR: out, AST_TOOL: AST, MAX_NODES: '999999', MAX_COMPILED: '999999',
    MODE: 'publish', CANDIDATE_FILE: candFile, EXPECTED_LIVE_MD5: liveMd5, EXPECTED_CANDIDATE_MD5: candMd5, WHO: 'e2e test', WHAT: 'self test | pipe' }, env);
  const r = await new Promise(res => { const c = cp.spawn(process.execPath, [path.join(__dirname, '..', 'publish.js')], { env: e }); let o = ''; c.stdout.on('data', d => { o += d; }); c.stderr.on('data', d => { o += d; }); c.on('close', code => res({ code, out: o })); });
  m.server.close();
  let result = null; try { result = JSON.parse(fs.readFileSync(path.join(out, 'result.json'), 'utf8')); } catch (x) { /* asserted by the case */ }
  const liveNow = L.md5(m.state.rulesets.get(m.state.release.rulesetName).source.files[0].content);
  try { check({ code: r.code, out: r.out, result, st: m.state, liveNow, outDir: out }); }
  catch (x) { console.error('CASE FAILED: ' + name + '\n' + r.out + '\ncalls: ' + m.state.calls.join(' | ')); throw x; }
  console.log('  ok  ' + name + '  -> exit ' + r.code + (result && result.stop ? ' ' + result.stop : '') + ', API writes ' + m.state.writes);
  ok(!/mock-token|PRIVATE KEY|ya29\./.test(r.out + JSON.stringify(result)), 'a secret reached the output');
}
const unchanged = x => { eq(x.liveNow, liveMd5, 'live changed'); };

(async () => {
  await run('fetch', { MODE: 'fetch', CANDIDATE_FILE: '', EXPECTED_LIVE_MD5: '', EXPECTED_CANDIDATE_MD5: '' }, {}, x => {
    eq(x.code, 0); eq(x.result.status, 'fetched'); eq(x.result.live.md5, liveMd5); eq(x.st.writes, 0); unchanged(x);
    eq(L.md5(fs.readFileSync(path.join(x.outDir, x.result.live.file), 'utf8')), liveMd5, 'the saved rollback file is the live text');
    ok(/^ROLLBACK-live-\d{8}-\d{4}utc-[0-9a-f]{8}\.rules$/.test(x.result.live.file));
    assert.deepStrictEqual(x.st.calls.slice(0, 3).map(c => c.split(' ')[0]), ['POST', 'GET', 'GET']); n++;
  });
  await run('check passes, writes nothing', { MODE: 'check' }, {}, x => { eq(x.code, 0); eq(x.result.status, 'checked'); eq(x.st.writes, 0); unchanged(x); eq(x.result.candidate.md5, candMd5); eq(x.result.blocks.missing.length, 0); ok(x.st.calls.some(c => /:test$/.test(c))); });
  await run('check with a read-only key skips the compile test', { MODE: 'check' }, { readOnly: true }, x => { eq(x.code, 0); ok(x.result.warnings.some(w => /compile test skipped/.test(w))); eq(x.st.writes, 0); });
  await run('publish with a read-only key is refused', {}, { readOnly: true }, x => { eq(x.code, 20); eq(x.result.stop, 'AUTH'); unchanged(x); });
  await run('STOP: live md5 is not the expected one (rule b)', { EXPECTED_LIVE_MD5: '49f2f7da75aecee977c3f710668b76d4' }, {}, x => {
    eq(x.code, 10); eq(x.result.stop, 'LIVE_MD5_MISMATCH'); eq(x.st.writes, 0); unchanged(x); ok(!x.st.calls.some(c => /:test$|rulesets$/.test(c)), 'nothing after the stop');
    ok(fs.existsSync(path.join(x.outDir, x.result.live.file)), 'the live text is still saved as the new base'); });
  await run('STOP: candidate is not the file that was verified', { EXPECTED_CANDIDATE_MD5: 'ffffffffffffffffffffffffffffffff' }, {}, x => { eq(x.code, 11); eq(x.result.stop, 'CANDIDATE_MD5_MISMATCH'); eq(x.st.writes, 0); unchanged(x); });
  await run('STOP: publish without the candidate md5', { EXPECTED_CANDIDATE_MD5: '' }, {}, x => { eq(x.code, 11); eq(x.result.stop, 'BAD_INPUT'); eq(x.st.calls.length, 0); });

  // a candidate with one live block removed
  const blocks = L.matchBlocks(candText).blocks, lines = candText.split('\n'), victim = blocks[blocks.length - 3];
  let depth = 0, end = -1; for (let i = victim.line - 1; i < lines.length; i++) { for (const ch of L.codeOnly(lines[i])) { if (ch === '{') depth++; else if (ch === '}') depth--; } if (depth === 0) { end = i; break; } }
  const cutText = lines.slice(0, victim.line - 1).concat(lines.slice(end + 1)).join('\n'), cutFile = file('cut.rules', cutText), cutMd5 = L.md5(L.crudeStrip(cutText));
  await run('STOP: a live match block is missing (rule d)', { CANDIDATE_FILE: cutFile, EXPECTED_CANDIDATE_MD5: cutMd5 }, {}, x => { eq(x.code, 12); eq(x.result.stop, 'MISSING_BLOCKS'); ok(x.result.blocks.missing.indexOf(victim.path) >= 0); eq(x.st.writes, 0); unchanged(x); });
  await run('intended removal named -> published, noted in the ledger row', { CANDIDATE_FILE: cutFile, EXPECTED_CANDIDATE_MD5: cutMd5, ALLOW_REMOVED_BLOCKS: victim.path }, {}, x => { eq(x.code, 0); eq(x.liveNow, cutMd5); ok(x.result.ledgerRow.indexOf('removed on purpose') > 0); });

  const bad = file('bad.rules', candText.replace(/\n\}\n\}\n$/, '\nSYNTAX_ERR\n}\n}\n'));
  await run('STOP: compile error', { CANDIDATE_FILE: bad, EXPECTED_CANDIDATE_MD5: L.md5(fs.readFileSync(bad, 'utf8')) }, {}, x => { eq(x.code, 13); eq(x.result.stop, 'COMPILE_ERROR'); ok(/7:3/.test(x.result.message)); eq(x.st.writes, 0); unchanged(x); });
  const crlf = file('crlf.rules', candText.replace(/\n/g, '\r\n'));
  await run('STOP: CRLF candidate', { CANDIDATE_FILE: crlf, EXPECTED_CANDIDATE_MD5: L.md5(L.crudeStrip(fs.readFileSync(crlf, 'utf8'))) }, {}, x => { eq(x.code, 13); eq(x.result.stop, 'SANITY'); eq(x.st.writes, 0); });

  await run('STOP: size cap at release (the real case of 21 Dec)', {}, { sizeCapAt: 'release', sizeMessage: mock.SIZE_MSG }, x => {
    eq(x.code, 14); eq(x.result.stop, 'SIZE_CAP'); ok(x.result.message.indexOf(mock.SIZE_MSG) >= 0, 'the exact Google message is shown'); ok(/still [0-9a-f]{32}\. Nothing was released/.test(x.result.message));
    unchanged(x); eq(x.result.orphanDeleted, true); eq(x.st.deleted.length, 1); eq(x.st.rulesets.size, 1, 'no unreleased ruleset left behind'); });
  await run('STOP: size cap with the byte count in the message', {}, { sizeCapAt: 'release', sizeMessage: mock.SIZE_MSG + ' (256960 bytes)' }, x => { eq(x.code, 14); ok(/960 over the 256,000 B cap/.test(x.result.message)); unchanged(x); });
  await run('STOP: size cap at ruleset creation', {}, { sizeCapAt: 'create' }, x => { eq(x.code, 14); eq(x.result.stop, 'SIZE_CAP'); unchanged(x); ok(!x.st.calls.some(c => /^PATCH/.test(c))); });

  await run('STOP: someone publishes during the run', {}, { concurrentPublishAt: 2, concurrentContent: liveText + '// other\n' }, x => { eq(x.code, 10); eq(x.result.stop, 'LIVE_MD5_MISMATCH'); ok(!x.st.calls.some(c => /^PATCH/.test(c)), 'the release was not touched'); eq(x.liveNow, L.md5(liveText + '// other\n')); });
  await run('ALARM: released but the re-fetch differs', {}, { corruptAfterRelease: true }, x => { eq(x.code, 30); eq(x.result.stop, 'VERIFY_FAILED'); ok(/Rollback file: ROLLBACK-live-/.test(x.result.message)); });
  await run('candidate identical to live -> nothing to do', { CANDIDATE_FILE: file('same.rules', liveText), EXPECTED_CANDIDATE_MD5: liveMd5 }, {}, x => { eq(x.code, 0); eq(x.result.stop, 'ALREADY_LIVE'); eq(x.st.writes, 0); });
  await run('bad service-account key', { FIREBASE_RULES_SA_KEY: KEY.replace(EMAIL, 'someone@else') }, {}, x => { eq(x.code, 20); eq(x.result.stop, 'AUTH'); eq(x.st.writes, 0); });
  await run('secret missing', { FIREBASE_RULES_SA_KEY: '' }, {}, x => { eq(x.code, 20); eq(x.result.stop, 'AUTH'); eq(x.st.calls.length, 0); });

  await run('PUBLISH: full sequence and verification', {}, { releaseTime: '2026-12-21T16:05:09.123456Z' }, x => {
    eq(x.code, 0); eq(x.result.status, 'published'); eq(x.liveNow, candMd5, 'live is the stripped candidate'); eq(x.result.released.md5, candMd5);
    assert.deepStrictEqual(x.st.calls.map(c => c.replace(/rulesets\/.+/, 'rulesets/ID').replace('/v1/projects/groovy-gatepass', '')),
      ['POST /token', 'GET /releases/cloud.firestore', 'GET /rulesets/ID', 'POST :test', 'POST /rulesets', 'GET /releases/cloud.firestore', 'PATCH /releases/cloud.firestore', 'GET /releases/cloud.firestore', 'GET /rulesets/ID', 'GET /rulesets']); n++;
    assert.deepStrictEqual(x.st.lastPatchBody, { release: { name: 'projects/groovy-gatepass/releases/cloud.firestore', rulesetName: x.st.lastCreated } }); n++;
    eq(x.result.ledgerRow, '| 2026-12-21 16:05:09 | e2e test | ' + candMd5 + ' | ' + L.num(L.bytes(candText)) + ' | self test / pipe | ' + x.result.live.file + ' |');
    eq(L.md5(fs.readFileSync(path.join(x.outDir, 'candidate.stripped.rules'), 'utf8')), candMd5); eq(L.md5(fs.readFileSync(path.join(x.outDir, x.result.live.file), 'utf8')), liveMd5);
    ok(fs.readFileSync(path.join(x.outDir, 'summary.md'), 'utf8').indexOf(x.result.ledgerRow) > 0);
    if (AST) { ok(x.result.live.nodes > 1000, 'node count of live'); ok(x.result.candidate.nodes > 1000); }
  });
  await run('every call uses a connection of its own (an idle one may be dead after a long calculation)', {}, {}, x => { eq(x.code, 0); eq(new Set(x.st.sockets).size, x.st.calls.length); });
  await run('the compile test gets no answer twice -> repeated, published once', {}, { drop: [':test', ':test'] }, x => { eq(x.code, 0); eq(x.liveNow, candMd5); eq(x.st.calls.filter(c => /:test$/.test(c)).length, 3); eq(x.st.writes, 2); });
  await run('STOP: the compile test never gets an answer', {}, { drop: [':test', ':test', ':test'] }, x => { ok(x.code !== 0); ok(/compile test: .*Nothing was changed/.test(x.result.message)); eq(x.st.writes, 0); unchanged(x); });
  await run('STOP: the release gets no answer -> not repeated, live fetched again', {}, { drop: ['/releases/cloud.firestore'].map(r => 'PATCH /v1/projects/groovy-gatepass' + r) }, x => { ok(x.code !== 0); eq(x.st.calls.filter(c => /^PATCH/.test(c)).length, 1); ok(/still [0-9a-f]{32}\. Nothing was released/.test(x.result.message)); unchanged(x); });
  await run('STOP: creating the ruleset gets no answer -> not repeated', {}, { drop: ['POST /v1/projects/groovy-gatepass/rulesets'] }, x => { ok(x.code !== 0); eq(x.st.calls.filter(c => /^POST .*rulesets$/.test(c)).length, 1); unchanged(x); });
  await run('Cloud Shell fallback: a user access token publishes too', { FIREBASE_RULES_SA_KEY: '', GOOGLE_ACCESS_TOKEN: 'ya29.user-token-of-the-owner' }, {}, x => { eq(x.code, 0); eq(x.liveNow, candMd5); ok(!x.st.calls.some(c => /token/.test(c)), 'no key exchange'); });
  await run('STOP: lib.js strip disagrees with the shell pipeline', { SHELL_STRIP_MD5: 'ffffffffffffffffffffffffffffffff' }, {}, x => { eq(x.code, 11); eq(x.result.stop, 'STRIP_MISMATCH'); eq(x.st.writes, 0); });
  console.log('rules-publish e2e: all ' + n + ' assertions passed');
})().catch(e => { console.error(e); process.exit(1); });
