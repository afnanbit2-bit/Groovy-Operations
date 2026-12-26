#!/usr/bin/env node
'use strict';
/* Dry run of the v2 flow (patch -> preview without a key -> approval -> release on the live text of THAT moment)
   against the local mock of the Google token endpoint and the Firebase Rules API. No credentials, no network.
     node tools/rules/publish/test/patch.e2e.test.js [live-A.rules [live-B.rules]]
   live-A = the text the preview sees, live-B = a later live text (someone else published in between); both must take
   the diet. Default: the crude strip of the repo's firestore.rules, and the same plus one block. The real pair of
   22 Dec 2026 is live 9c24dd5c (A) and 6cd1f06b (B).
   Also covers resolve.js and record.sh against throw-away local git repositories. */
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process'), crypto = require('crypto'), assert = require('assert');
const L = require('../lib'), P = require('../patch'), mock = require('./mock-rules-api');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }; const eq = (a, b, m) => { assert.strictEqual(a, b, m); n++; };

const HERE = path.join(__dirname, '..'), repoRules = path.join(HERE, '..', '..', '..', 'firestore.rules');
const liveA = L.crudeStrip(fs.readFileSync(process.argv[2] || repoRules, 'utf8'));
const otherBlock = 'match /zz_other_session/{id} {\nallow read: if false;\n}\n';
const addBlock = (t, b) => t.replace(/\n\}\n\}\n$/, '\n' + b + '}\n}\n');
const liveB = process.argv[3] ? L.crudeStrip(fs.readFileSync(process.argv[3], 'utf8')) : addBlock(liveA, otherBlock);
const mdA = L.md5(liveA), mdB = L.md5(liveB);
assert.notStrictEqual(mdA, mdB);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-v2-'));
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const EMAIL = 'rules-publisher@groovy-gatepass.iam.gserviceaccount.com';
const KEY = JSON.stringify({ type: 'service_account', project_id: 'groovy-gatepass', client_email: EMAIL, private_key: privateKey });
let seq = 0;
const file = (name, text) => { const f = path.join(tmp, (++seq) + '-' + name); fs.writeFileSync(f, text); return f; };
const json = (name, o) => file(name, JSON.stringify(o));

// an anchor that exists exactly once in BOTH live texts: the last match line they share
const uniq = t => new Set(t.split('\n').filter(l => /^match \/\w+\/\{\w+\} \{$/.test(l) && L.occurrences(t, l + '\n').n === 1));
const inB = uniq(liveB), anchorLine = [...uniq(liveA)].filter(l => inB.has(l)).pop();
assert.ok(anchorLine, 'no shared unique match line');
const EDIT = { edits: [{ old_text: anchorLine + '\n', new_text: anchorLine + '\nallow get: if false;\n', label: 'deny get first' }], transform: [] };
const edited = t => t.replace(anchorLine + '\n', anchorLine + '\nallow get: if false;\n');
const DIET = { edits: [], transform: ['diet'] };
const FUTURE = new Date(Date.now() + 3600e3).toISOString().replace(/\.\d+Z$/, 'Z'), PAST = new Date(Date.now() - 60e3).toISOString().replace(/\.\d+Z$/, 'Z');

/* One run of publish.js. `m` = a started mock, or null for a run that must work with no Google access at all. */
async function tool(name, env, m) {
  const out = path.join(tmp, (++seq) + '-' + name.replace(/\W+/g, '_'));
  const base = { PATH: process.env.PATH, OUT_DIR: out, MODE: 'publish', WHO: "Afnan's Claude", WHAT: 'v2 self test', MAX_NODES: '999999', MAX_COMPILED: '999999' };
  const net = m ? { FIREBASE_RULES_SA_KEY: KEY, RULES_API_BASE: m.base, GOOGLE_TOKEN_URL: m.base + '/token' } : { RULES_API_BASE: 'http://127.0.0.1:9', GOOGLE_TOKEN_URL: 'http://127.0.0.1:9/token' };
  const r = await new Promise(res => { const c = cp.spawn(process.execPath, [path.join(HERE, 'publish.js')], { env: Object.assign(base, net, env) }); let o = ''; c.stdout.on('data', d => { o += d; }); c.stderr.on('data', d => { o += d; }); c.on('close', code => res({ code, out: o })); });
  let result = null; try { result = JSON.parse(fs.readFileSync(path.join(out, 'result.json'), 'utf8')); } catch (x) { /* asserted by the case */ }
  const summary = fs.existsSync(path.join(out, 'summary.md')) ? fs.readFileSync(path.join(out, 'summary.md'), 'utf8') : '';
  ok(!/mock-token|PRIVATE KEY|ya29\./.test(r.out + JSON.stringify(result) + summary), 'a secret reached the output of ' + name);
  return { code: r.code, out: r.out, result, outDir: out, summary, previewFile: path.join(out, 'preview.json') };
}
const start = (liveText, behaviour) => mock.start({ liveContent: liveText, publicKey, clientEmail: EMAIL, behaviour: behaviour || {} });
const liveNow = m => L.md5(m.state.rulesets.get(m.state.release.rulesetName).source.files[0].content);
async function scenario(name, fn) {
  try { const note = await fn(); console.log('  ok  ' + name + (typeof note === 'string' ? '  -> ' + note : '')); }
  catch (x) { console.error('CASE FAILED: ' + name); throw x; }
}
const preview = (liveText, patch, env) => tool('preview', Object.assign({ PHASE: 'preview', LIVE_FILE: file('live.rules', liveText), LIVE_META_FILE: json('live.json', { source: 'api', note: 'fetched from Google by this run (read-only key)', rulesetName: 'projects/groovy-gatepass/rulesets/x', updateTime: '2026-12-22T09:09:11Z' }), PATCH_FILE: json('patch.json', patch) }, env || {}), null);
async function release(liveText, pv, patch, env, behaviour, check) {
  const m = await start(liveText, behaviour);
  const x = await tool('release', Object.assign({ PHASE: 'release', REQUIRE_PREVIEW: '1', PREVIEW_FILE: pv.previewFile, PATCH_FILE: json('patch.json', patch) }, env || {}), m);
  m.server.close();
  try { await check(Object.assign(x, { st: m.state, liveNow: liveNow(m) })); } catch (e) { console.error(x.out + '\ncalls: ' + m.state.calls.join(' | ')); throw e; }
  return x;
}

(async () => {
  let pvEdit;
  await scenario('PREVIEW needs no key and makes no Google call', async () => {
    pvEdit = await preview(liveA, EDIT);
    eq(pvEdit.code, 0); eq(pvEdit.result.status, 'previewed'); eq(pvEdit.result.candidate.md5, L.md5(edited(liveA)));
    const p = JSON.parse(fs.readFileSync(pvEdit.previewFile, 'utf8'));
    eq(p.resultMd5, L.md5(edited(liveA))); eq(p.liveMd5, mdA); eq(p.diff.added, 1); eq(p.diff.removed, 0); ok(L.parseInstant(p.expiresAt) > new Date(Date.now() + 110 * 60e3), 'default expiry about 120 minutes ahead');
    ok(pvEdit.summary.indexOf('**will publish** | `' + p.resultMd5 + '`') > 0, 'the summary names the md5 that will be published'); ok(/Approving this run publishes the PATCH/.test(pvEdit.summary)); ok(/SAME patch is applied to the newer live text/.test(pvEdit.summary));
    ok(/^\+\s*\d+ allow get: if false;$/m.test(pvEdit.summary), 'the changed line is shown'); ok(fs.readFileSync(path.join(pvEdit.outDir, 'preview.diff'), 'utf8').indexOf('+') === 0);
    ok(!fs.readdirSync(pvEdit.outDir).some(f => /^ROLLBACK/.test(f)), 'a preview from a file saves no rollback copy');
    return 'will publish ' + p.resultMd5.slice(0, 8);
  });
  await scenario('preview on the log-branch copy says it is not a fresh fetch', async () => {
    const x = await preview(liveA, EDIT, { LIVE_META_FILE: json('live.json', { source: 'log-branch', note: 'NOT fetched now: the copy on branch rules-live-log, last seen live at 2026-12-22T09:55:12.616Z' }) });
    eq(x.code, 0); ok(x.result.warnings.some(w => /NOT computed on a fresh fetch/.test(w))); ok(/last seen live at 2026-12-22T09:55/.test(x.summary));
  });
  await scenario('RELEASE: live unchanged -> publishes exactly the previewed md5', () => release(liveA, pvEdit, EDIT, {}, { releaseTime: '2026-12-22T11:00:00.5Z' }, x => {
    eq(x.code, 0); eq(x.result.status, 'published'); eq(x.liveNow, pvEdit.result.candidate.md5); eq(x.result.preview.liveMoved, false); eq(x.result.attempts, 1);
    assert.deepStrictEqual(x.st.calls.map(c => c.replace(/rulesets\/.+/, 'rulesets/ID').replace('/v1/projects/groovy-gatepass', '')),
      ['POST /token', 'GET /releases/cloud.firestore', 'GET /rulesets/ID', 'POST :test', 'POST /rulesets', 'GET /releases/cloud.firestore', 'PATCH /releases/cloud.firestore', 'GET /releases/cloud.firestore', 'GET /rulesets/ID', 'GET /rulesets']); n++;
    eq(x.result.ledgerRow, "| 2026-12-22 11:00:00 | Afnan's Claude | " + x.liveNow + ' | ' + L.num(L.bytes(edited(liveA))) + ' | v2 self test (patch on live ' + mdA.slice(0, 8) + ') | ' + x.result.live.file + ' |');
    eq(L.md5(fs.readFileSync(path.join(x.outDir, x.result.live.file), 'utf8')), mdA, 'the rollback copy is the live text before'); eq(x.result.foreignRulesets.length, 0);
  }));

  // ── the problem this version solves: the other session publishes between the request and the release ──
  await scenario('STALE BASE: live moved after the preview, the patch still applies -> PUBLISHED on the new live', () => release(liveB, pvEdit, EDIT, {}, {}, x => {
    eq(x.code, 0); eq(x.result.status, 'published'); eq(x.liveNow, L.md5(edited(liveB)), 'live = the other session\'s text + our edit'); ok(x.liveNow !== pvEdit.result.candidate.md5);
    eq(x.result.preview.liveMoved, true); eq(x.result.preview.resultMd5, pvEdit.result.candidate.md5); eq(x.result.live.md5, mdB);
    ok(x.result.warnings.some(w => /LIVE MOVED after the preview: it was [0-9a-f]{32}, it is [0-9a-f]{32}/.test(w))); ok(/live moved after the preview: the approved patch was applied to the newer live text/.test(x.summary));
    ok(/live moved after the preview \(was [0-9a-f]{8}, previewed result [0-9a-f]{8}\)/.test(x.result.ledgerRow), 'the ledger row says so');
    eq(L.compareBlocks(liveB, fs.readFileSync(path.join(x.outDir, 'candidate.stripped.rules'), 'utf8'), []).missing.length, 0, 'nothing of the other session was lost');
    return 'previewed ' + pvEdit.result.candidate.md5.slice(0, 8) + ' on ' + mdA.slice(0, 8) + ', published ' + x.liveNow.slice(0, 8) + ' on ' + mdB.slice(0, 8);
  }));
  const clash = liveB.replace(anchorLine, anchorLine.replace(/\{(\w+)\} \{$/, '{$1Renamed} {'));
  await scenario('STALE BASE: the other session changed our anchor -> STOP CONFLICT, nothing written, the publisher is named', async () => {
    const ledger = file('LEDGER.md', '| UTC time | who | live md5 | bytes | what changed | rollback file |\n|---|---|---|---|---|---|\n| 2026-12-22 09:09:11 | Ammar\'s Claude | ' + L.md5(clash) + ' | 1 | loans | R.rules |\n');
    await release(clash, pvEdit, EDIT, { LEDGER_FILE: ledger }, {}, x => {
      eq(x.code, 16); eq(x.result.stop, 'CONFLICT'); eq(x.st.writes, 0); eq(x.liveNow, L.md5(clash)); eq(x.result.conflicts.length, 1); eq(x.result.conflicts[0].found, 0);
      ok(/CONFLICT: the patch does not apply to the current live text [0-9a-f]{32} \(released .+, published by Ammar's Claude\): anchor #1 \(deny get first\) ".+" not found/.test(x.result.message), x.result.message);
      ok(fs.existsSync(path.join(x.outDir, x.result.live.file)), 'the new live text is saved for the fix');
    });
    await release(clash, pvEdit, EDIT, { LEDGER_FILE: file('LEDGER.md', '| x |\n') }, {}, x => { eq(x.code, 16); ok(/published OUTSIDE the workflow/.test(x.result.message)); });
    await release(addBlock(liveA, anchorLine + '\n}\n'), pvEdit, EDIT, {}, {}, x => { eq(x.code, 16); ok(/ambiguous \(2 places\)/.test(x.result.message)); eq(x.st.writes, 0); });
  });
  await scenario('pin_result_md5: publishes when the result is the pinned one, STOPS when live moved', async () => {
    const pin = pvEdit.result.candidate.md5, pv = await preview(liveA, EDIT, { PIN_RESULT_MD5: pin });
    ok(/The result is PINNED/.test(pv.summary));
    await release(liveA, pv, EDIT, { PIN_RESULT_MD5: pin }, {}, x => { eq(x.code, 0); eq(x.liveNow, pin); });
    await release(liveB, pv, EDIT, { PIN_RESULT_MD5: pin }, {}, x => { eq(x.code, 18); eq(x.result.stop, 'PIN_MISMATCH'); eq(x.st.writes, 0); eq(x.liveNow, mdB); });
    await release(liveB, pvEdit, EDIT, { PIN_RESULT_MD5: pin }, {}, x => { eq(x.code, 11); eq(x.result.stop, 'REQUEST_CHANGED', 'a pin added after the preview is a different request'); eq(x.st.writes, 0); });
  });
  await scenario('someone publishes DURING the release -> the patch is applied again on the newest live, one orphan ruleset deleted', () =>
    release(liveA, pvEdit, EDIT, {}, { concurrentPublishAt: 2, concurrentContent: liveB }, x => {
      eq(x.code, 0); eq(x.result.attempts, 2); eq(x.liveNow, L.md5(edited(liveB))); eq(x.st.deleted.length, 1); eq(x.result.orphanDeleted, true); eq(x.st.rulesets.size, 3, 'first live, the other publish, ours');
      ok(/re-applied during the release/.test(x.result.ledgerRow)); eq(x.result.live.md5, mdB, 'the rollback file named is the text we replaced');
      eq(fs.readdirSync(x.outDir).filter(f => /^ROLLBACK/.test(f)).map(f => L.md5(fs.readFileSync(path.join(x.outDir, f), 'utf8'))).sort().join(), [mdA, mdB].sort().join(), 'both live texts seen are saved');
      eq(x.result.foreignRulesets.length, 0, 'a publish we saw and built on is not a race suspect');
    }));
  await scenario('someone publishes a CLASHING text during the release -> STOP CONFLICT, their text stays live', () =>
    release(liveA, pvEdit, EDIT, {}, { concurrentPublishAt: 2, concurrentContent: clash }, x => { eq(x.code, 16); eq(x.liveNow, L.md5(clash)); ok(!x.st.calls.some(c => /^PATCH/.test(c)), 'the release was never touched'); eq(x.st.deleted.length, 1); }));
  await scenario('live keeps moving -> STOP after 3 tries, nothing released', () =>
    release(liveA, pvEdit, EDIT, {}, { concurrentPublishAt: [2, 4, 6], concurrentContent: liveB }, x => { eq(x.code, 10); eq(x.result.stop, 'LIVE_KEEPS_MOVING'); ok(!x.st.calls.some(c => /^PATCH/.test(c))); eq(x.st.deleted.length, 3); }));
  await scenario('a ruleset created by someone else inside the last window is reported (RACE SUSPECT)', async () => {
    await release(liveA, pvEdit, EDIT, {}, { foreignRulesetBeforePatch: liveB }, x => { eq(x.code, 0); eq(x.result.foreignRulesets.length, 1); ok(x.result.warnings.some(w => /RACE SUSPECT: 1 ruleset/.test(w))); ok(/RACE SUSPECT/.test(x.summary)); });
    await release(liveA, pvEdit, EDIT, {}, { listDenied: true }, x => { eq(x.code, 0); ok(x.result.warnings.some(w => /could not list rulesets/.test(w)), 'a key that may not list still publishes'); });
  });

  // ── transform: the diet, proven on the spot ──
  await scenario('TRANSFORM diet: preview with proof, live moves, release re-proves on the new live and publishes', async () => {
    const pv = await preview(liveA, DIET, { MAX_NODES: '19300', WHAT: 'rules diet' });
    const dA = P.apply(liveA, DIET).text, dB = P.apply(liveB, DIET).text;
    eq(pv.code, 0, pv.out); eq(pv.result.candidate.md5, L.md5(dA)); eq(pv.result.patch.equivalence.mismatches, 0); ok(pv.result.candidate.nodes < pv.result.live.nodes * 0.9, 'more than 10% of the nodes saved');
    ok(/equivalence proof \| \d+ match paths \/ \d+ allows identical after full inlining, 0 mismatches/.test(pv.summary)); ok(/more changed lines/.test(pv.summary), 'a long diff is cut in the summary');
    await release(liveB, pv, DIET, { MAX_NODES: '19300', WHAT: 'rules diet' }, {}, x => {
      eq(x.code, 0, x.out); eq(x.liveNow, L.md5(dB)); eq(x.result.preview.liveMoved, true); eq(x.result.patch.equivalence.mismatches, 0); eq(x.result.blocks.missing.length, 0); eq(x.result.blocks.added.length, 0);
      ok(x.result.candidate.nodes < x.result.live.nodes * 0.9);
    });
    const again = await preview(dA, DIET);
    eq(again.code, 0); eq(again.result.stop, 'ALREADY_LIVE', 'the diet of a dieted live text is nothing to publish');
    return 'nodes ' + pv.result.live.nodes + ' -> ' + pv.result.candidate.nodes + ' (' + ((pv.result.candidate.nodes - pv.result.live.nodes) / pv.result.live.nodes * 100).toFixed(2) + '%), ' + mdA.slice(0, 8) + ' -> ' + L.md5(dA).slice(0, 8) + '; on the moved live ' + mdB.slice(0, 8) + ' -> ' + L.md5(dB).slice(0, 8);
  });
  await scenario('node ceiling: refused at the PREVIEW (before anyone is asked to approve); a shrinking change always passes', async () => {
    const nodes = P.nodeCount(liveA).nodes;
    let x = await preview(liveA, EDIT, { MAX_NODES: String(nodes) });
    eq(x.code, 14); eq(x.result.stop, 'NODE_CEILING'); ok(new RegExp('over the ceiling of ' + L.num(nodes)).test(x.result.message)); ok(!fs.existsSync(x.previewFile), 'no preview file: the release job cannot start');
    x = await preview(liveA, EDIT, { MAX_NODES: String(nodes + 50) }); eq(x.code, 0);
    x = await tool('preview', { PHASE: 'preview', LIVE_FILE: file('l.rules', liveA), REQUEST_FILE: json('request.json', { id: 'r1', mode: 'publish', who: 'Ammar', what_changed: 'x', max_nodes: String(nodes), patch: EDIT }) }, null);
    eq(x.code, 14, 'the request may lower the ceiling'); eq(x.result.maxNodes, nodes);
    x = await tool('preview', { PHASE: 'preview', MAX_NODES: String(nodes + 50), LIVE_FILE: file('l.rules', liveA), REQUEST_FILE: json('request.json', { id: 'r1', mode: 'publish', who: 'Ammar', what_changed: 'x', max_nodes: '900000', patch: EDIT }) }, null);
    eq(x.result.maxNodes, nodes + 50, 'the request cannot raise the ceiling');
    x = await preview(liveA, DIET, { MAX_NODES: '1000' }); eq(x.code, 0, 'a result smaller than live is not refused on the ceiling');
  });

  // ── lock, expiry, preview binding ──
  const lockLine = (who, minAgo) => 'x\n- PUBLISHING: ' + who + ' since ' + new Date(Date.now() - minAgo * 60e3).toISOString().slice(0, 16).replace('T', ' ') + 'Z, base md5 ' + mdA + ': loans rule\n';
  await scenario('COMPILED SIZE: over the cap is refused at the preview, near the cap warns, the preview shows the figure', async () => {
    const z = P.compiledSize(edited(liveA)).bytes;
    let x = await preview(liveA, EDIT, { MAX_COMPILED: String(z) });      // Google: "must be smaller than"
    eq(x.code, 14); eq(x.result.stop, 'SIZE_CAP'); ok(/Refused before approval/.test(x.result.message)); ok(!fs.existsSync(x.previewFile), 'no preview file: the release job cannot start');
    x = await preview(liveA, EDIT, { MAX_COMPILED: String(z + 10) }); eq(x.code, 0); eq(x.result.candidate.compiledBytes, z); ok(/NEAR THE CAP/.test(x.summary)); ok(/compiled size \(calculated\)/.test(x.summary));
    x = await preview(liveA, EDIT, { MAX_COMPILED: String(z + 5000) }); eq(x.code, 0); ok(!/NEAR THE CAP/.test(x.summary));
    if (P.compiledSize(liveA).bytes > 256000) { x = await preview(liveA, EDIT, { MAX_COMPILED: '' }); eq(x.code, 14); eq(x.result.maxCompiled, 256000, 'the default cap is Google\'s'); }
    return L.num(z) + ' B compiled';
  });
  await scenario('soft lock: a fresh PUBLISHING line of the other session stops preview and release; override_lock passes it', async () => {
    const foreign = file('NOTES.md', lockLine("Ammar's Claude", 20));
    let x = await preview(liveA, EDIT, { LOCK_FILE: foreign });
    eq(x.code, 17); eq(x.result.stop, 'LOCKED'); ok(/Ammar's Claude, 2[01] min ago/.test(x.result.message));
    await release(liveA, pvEdit, EDIT, { LOCK_FILE: foreign }, {}, r => { eq(r.code, 17); eq(r.st.calls.length, 0, 'stopped before any Google call'); });
    await release(liveA, pvEdit, EDIT, { LOCK_FILE: foreign, OVERRIDE_LOCK: 'owner said go at 10:40' }, {}, r => { eq(r.code, 0); ok(r.result.warnings.some(w => /soft lock of another session overridden \(owner said go at 10:40\)/.test(w))); });
    x = await preview(liveA, EDIT, { LOCK_FILE: file('NOTES.md', lockLine("Afnan's Claude", 20)) }); eq(x.code, 0, 'my own lock'); ok(/soft lock lines \| Afnan's Claude \(2[01] min old\) own/.test(x.summary));
    x = await preview(liveA, EDIT, { LOCK_FILE: foreign, SESSION: 'ammar' }); eq(x.code, 0, 'SESSION decides whose lock it is, not the free text of WHO');
    x = await preview(liveA, EDIT, { LOCK_FILE: file('NOTES.md', lockLine("Ammar's Claude", 125)) }); eq(x.code, 0, 'a stale lock');
  });
  await scenario('expiry: an approval that comes too late publishes nothing', async () => {
    await release(liveA, pvEdit, EDIT, { EXPIRES_AT: PAST }, {}, x => { eq(x.code, 15); eq(x.result.stop, 'EXPIRED'); eq(x.st.calls.length, 0); eq(x.liveNow, mdA); });
    const stale = json('preview.json', Object.assign(JSON.parse(fs.readFileSync(pvEdit.previewFile, 'utf8')), { expiresAt: PAST }));
    await release(liveA, { previewFile: stale }, EDIT, {}, {}, x => { eq(x.code, 15, 'the default expiry (preview time + 120 min) is enforced too'); eq(x.st.calls.length, 0); });
    await release(liveA, pvEdit, EDIT, { EXPIRES_AT: FUTURE }, {}, x => { eq(x.code, 0); });
    const x = await preview(liveA, EDIT, { EXPIRES_AT: PAST }); eq(x.code, 15, 'an already expired request is not even previewed');
    eq((await preview(liveA, EDIT, { EXPIRES_AT: 'soon' })).result.stop, 'BAD_INPUT');
  });
  await scenario('the release is bound to the preview the reviewer saw', async () => {
    let m = await start(liveA), x = await tool('release', { PHASE: 'release', REQUIRE_PREVIEW: '1', PATCH_FILE: json('p.json', EDIT) }, m); m.server.close();
    eq(x.code, 11); eq(x.result.stop, 'NO_PREVIEW'); eq(m.state.calls.length, 0);
    await release(liveA, pvEdit, { edits: [{ old_text: anchorLine + '\n', new_text: anchorLine + '\nallow get: if true;\n', label: 'deny get first' }], transform: [] }, {}, {}, r => { eq(r.code, 11); eq(r.result.stop, 'REQUEST_CHANGED'); eq(r.st.calls.length, 0); });
    await release(liveA, pvEdit, EDIT, { WHAT: 'something else' }, {}, r => { eq(r.result.stop, 'REQUEST_CHANGED'); });
    x = await tool('release', { PHASE: 'release', LIVE_FILE: file('l.rules', liveA), PATCH_FILE: json('p.json', EDIT) }, null);
    eq(x.code, 11); ok(/a release always fetches live itself/.test(x.result.message));
  });
  await scenario('gates on the patched text: removed block, bad patch, compile error, size cap, read-only key', async () => {
    const lines = liveA.split('\n'), at = lines.indexOf(anchorLine); let depth = 0, end = -1;
    for (let i = at; i < lines.length; i++) { for (const ch of L.codeOnly(lines[i])) { if (ch === '{') depth++; else if (ch === '}') depth--; } if (depth === 0) { end = i; break; } }
    const cut = { edits: [{ old_text: lines.slice(at, end + 1).join('\n') + '\n', new_text: '' }], transform: [] }, victim = L.matchBlocks(liveA).blocks.find(b => b.line === at + 1).path;
    let x = await preview(liveA, cut); eq(x.code, 12); eq(x.result.stop, 'MISSING_BLOCKS'); ok(x.result.blocks.missing.indexOf(victim) >= 0);
    x = await preview(liveA, cut, { ALLOW_REMOVED_BLOCKS: victim }); eq(x.code, 0); ok(x.result.warnings.some(w => /removed on purpose/.test(w)));
    x = await tool('preview', { PHASE: 'preview', LIVE_FILE: file('l.rules', liveA), PATCH_FILE: json('p.json', { transform: ['rm'] }) }, null); eq(x.code, 11); eq(x.result.stop, 'BAD_PATCH');
    x = await preview(liveA, { edits: [{ old_text: anchorLine + '\n', new_text: anchorLine + '\n{\n' }], transform: [] }); eq(x.code, 13); eq(x.result.stop, 'SANITY');
    const syn = { edits: [{ old_text: anchorLine + '\n', new_text: anchorLine + '\nSYNTAX_ERR\n' }], transform: [] };
    await release(liveA, await preview(liveA, syn), syn, {}, {}, r => { eq(r.code, 13); eq(r.result.stop, 'COMPILE_ERROR'); eq(r.st.writes, 0); });
    await release(liveA, pvEdit, EDIT, {}, { sizeCapAt: 'release' }, r => { eq(r.code, 14); eq(r.result.stop, 'SIZE_CAP'); eq(r.liveNow, mdA); eq(r.result.orphanDeleted, true); });
    await release(liveA, pvEdit, EDIT, {}, { readOnly: true }, r => { eq(r.code, 20); eq(r.result.stop, 'AUTH'); eq(r.liveNow, mdA); });
    await release(liveA, pvEdit, EDIT, {}, { corruptAfterRelease: true }, r => { eq(r.code, 30); eq(r.result.stop, 'VERIFY_FAILED'); });
    x = await tool('check', { MODE: 'check', LIVE_FILE: file('l.rules', liveA), PATCH_FILE: json('p.json', EDIT) }, null); eq(x.code, 0); eq(x.result.status, 'checked');
    x = await preview(liveA, EDIT, { EXPECTED_LIVE_MD5: mdB }); eq(x.code, 10, 'expected_live_md5 on a patch pins the base');
  });
  await scenario('a snapshot still stops on a moved live text (it cannot be rebased), and says to send a patch', async () => {
    const cand = file('cand.rules', edited(liveA)), env = { CANDIDATE_FILE: cand, EXPECTED_LIVE_MD5: mdA, EXPECTED_CANDIDATE_MD5: L.md5(edited(liveA)) };
    const pv = await tool('preview', Object.assign({ PHASE: 'preview', LIVE_FILE: file('l.rules', liveA) }, env), null);
    eq(pv.code, 0); ok(/This is a snapshot: the release stops if live is no longer/.test(pv.summary));
    let m = await start(liveB), x = await tool('release', Object.assign({ PHASE: 'release', REQUIRE_PREVIEW: '1', PREVIEW_FILE: pv.previewFile }, env), m); m.server.close();
    eq(x.code, 10); eq(x.result.stop, 'LIVE_MD5_MISMATCH'); ok(/send the change as a patch/.test(x.result.message)); eq(m.state.writes, 0);
    m = await start(liveA); x = await tool('release', Object.assign({ PHASE: 'release', REQUIRE_PREVIEW: '1', PREVIEW_FILE: pv.previewFile }, env), m); m.server.close(); eq(x.code, 0); eq(liveNow(m), L.md5(edited(liveA)));
  });

  // ── resolve.js and record.sh against local git repositories ──
  await scenario('resolve.js + record.sh: request file -> preview on the log-branch copy -> release -> LEDGER.md and LATEST on the log branch', async () => {
    const git = (cwd, ...a) => cp.execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: Object.assign({}, process.env, { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' }) }).trim();
    const origin = path.join(tmp, 'origin.git'), work = path.join(tmp, 'work'), W = path.join(tmp, 'W');
    fs.mkdirSync(origin); git(origin, 'init', '-q', '--bare', '-b', 'main'); git(origin, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
    fs.mkdirSync(path.join(work, 'rules-publish-requests'), { recursive: true }); git(work, 'init', '-q', '-b', 'main'); git(work, 'remote', 'add', 'origin', origin);
    const reqObj = { mode: 'publish', who: "Ammar's Claude", what_changed: 'deny get', session: 'ammar', expires_at: FUTURE, patch: { edits: EDIT.edits } };
    fs.writeFileSync(path.join(work, 'rules-publish-requests', '20261222-1100utc-ammar-denyget.json'), JSON.stringify(reqObj));
    fs.writeFileSync(path.join(work, 'NOTES.md'), lockLine("Ammar's Claude", 5));
    git(work, 'add', '-A'); git(work, 'commit', '-q', '-m', 'request'); git(work, 'push', '-q', 'origin', 'main');
    const sha = git(work, 'rev-parse', 'HEAD');
    // a first fetch-style record puts live A on the log branch
    const rec = (dirs, extra) => cp.execFileSync('bash', [path.join(HERE, 'record.sh')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: Object.assign({ PATH: process.env.PATH, HOME: tmp, OUT_DIR: path.join(tmp, 'merged-' + (++seq)), OUT_DIRS: dirs.join(':'), REMOTE_URL: origin, LOG_BRANCH: 'rules-live-log', RUN_URL: 'https://example.invalid/run/1' }, extra) });
    let m = await start(liveA); const fetched = await tool('fetch', { MODE: 'fetch' }, m); m.server.close();
    rec([fetched.outDir], { REQUEST_ID: 'first-fetch', MODE: 'fetch', RUN_RESULT: 'success' });
    const res = extra => cp.spawnSync(process.execPath, [path.join(HERE, 'resolve.js')], { cwd: work, encoding: 'utf8', env: Object.assign({ PATH: process.env.PATH, HOME: tmp, WORK_DIR: W, REQUEST_ID: '20261222-1100utc-ammar-denyget', REQUEST_SHA: sha, INPUT_MODE: 'publish' }, extra || {}) });
    let r = res(); eq(r.status, 0, r.stdout + r.stderr);
    const rq = JSON.parse(fs.readFileSync(path.join(W, 'request.json'), 'utf8'));
    eq(rq.session, 'ammar'); eq(rq.patch.edits.length, 1); ok(rq.source.indexOf(sha) > 0); eq(L.md5(fs.readFileSync(path.join(W, 'live.rules'), 'utf8')), mdA);
    eq(JSON.parse(fs.readFileSync(path.join(W, 'live.json'), 'utf8')).source, 'log-branch'); ok(fs.existsSync(path.join(W, 'NOTES.md')));
    eq(res({ INPUT_MODE: 'check' }).status, 1, 'the mode of the run must be the mode of the file'); eq(res({ REQUEST_ID: 'no-such-file' }).status, 1); eq(res({ REQUEST_ID: '../x' }).status, 1); eq(res({ REQUEST_SHA: 'main; rm -rf /' }).status, 1);
    r = res({ FRESH_LIVE_DIR: fetched.outDir }); eq(r.status, 0); eq(JSON.parse(fs.readFileSync(path.join(W, 'live.json'), 'utf8')).source, 'api', 'the copy of the read job wins over the log branch');
    r = res();
    const wenv = { REQUEST_FILE: path.join(W, 'request.json'), LOCK_FILE: path.join(W, 'NOTES.md'), LEDGER_FILE: path.join(W, 'LEDGER.md'), WHO: '', WHAT: '' };
    const pv = await tool('preview', Object.assign({ PHASE: 'preview', LIVE_FILE: path.join(W, 'live.rules'), LIVE_META_FILE: path.join(W, 'live.json') }, wenv), null);
    eq(pv.code, 0, pv.out); eq(pv.result.who, "Ammar's Claude"); eq(pv.result.expiresAt, FUTURE); eq(pv.result.lock.session, 'ammar'); eq(pv.result.lock.blocking.length, 0);
    // the reviewer rejects: the record says not-published
    rec([pv.outDir], { REQUEST_ID: 'rejected-one', MODE: 'publish', RUN_RESULT: 'failure' });
    git(work, 'fetch', '-q', 'origin', 'rules-live-log');
    const rej = JSON.parse(git(work, 'show', 'FETCH_HEAD:runs/rejected-one/result.json'));
    eq(rej.status, 'not-published'); eq(rej.stop, 'JOB_failure'); eq(JSON.parse(git(work, 'show', 'FETCH_HEAD:live/LATEST.json')).md5, mdA, 'a preview does not move LATEST');
    // approved, and live moved meanwhile
    m = await start(liveB, { releaseTime: '2026-12-22T11:20:00Z' });
    const rel = await tool('release', Object.assign({ PHASE: 'release', REQUIRE_PREVIEW: '1', PREVIEW_FILE: pv.previewFile }, wenv), m); m.server.close();
    eq(rel.code, 0, rel.out); eq(liveNow(m), L.md5(edited(liveB)));
    rec([fetched.outDir, pv.outDir, rel.outDir], { REQUEST_ID: '20261222-1100utc-ammar-denyget', MODE: 'publish', RUN_RESULT: 'success' });
    git(work, 'fetch', '-q', 'origin', 'rules-live-log');
    const ledger = git(work, 'show', 'FETCH_HEAD:LEDGER.md'), latest = JSON.parse(git(work, 'show', 'FETCH_HEAD:live/LATEST.json'));
    ok(ledger.indexOf("| 2026-12-22 11:20:00 | Ammar's Claude | " + L.md5(edited(liveB)) + ' |') > 0, 'the workflow wrote the ledger row'); eq(latest.md5, L.md5(edited(liveB)), 'LATEST is the published text');
    eq(JSON.parse(git(work, 'show', 'FETCH_HEAD:runs/20261222-1100utc-ammar-denyget/result.json')).status, 'published'); eq(JSON.parse(git(work, 'show', 'FETCH_HEAD:runs/20261222-1100utc-ammar-denyget/preview.json')).liveMd5, mdA);
    const names = git(work, 'ls-tree', '-r', '--name-only', 'FETCH_HEAD');
    ok(/live\/ROLLBACK-live-\d{8}-\d{4}utc-/.test(names) && names.indexOf(mdB.slice(0, 8)) > 0, 'the rollback copy of the replaced text is on the log branch');
    // the next request now finds the publisher's name for the live text
    fs.writeFileSync(path.join(work, 'rules-publish-requests', '20261222-1130utc-ammar-again.json'), JSON.stringify(reqObj));
    git(work, 'add', '-A'); git(work, 'commit', '-q', '-m', 'same edits, new id'); git(work, 'push', '-q', 'origin', 'main');
    r = res({ REQUEST_ID: '20261222-1130utc-ammar-again', REQUEST_SHA: git(work, 'rev-parse', 'HEAD') }); eq(r.status, 0, r.stderr); ok(fs.readFileSync(path.join(W, 'LEDGER.md'), 'utf8').indexOf(L.md5(edited(liveB))) > 0);
    const pv2 = await tool('preview', Object.assign({ PHASE: 'preview', LIVE_FILE: path.join(W, 'live.rules'), LIVE_META_FILE: path.join(W, 'live.json') }, wenv), null);
    eq(pv2.code, 0); eq(pv2.result.stop, 'ALREADY_LIVE', 'the same edits on the published text: nothing to do, not a second insertion'); ok(/published by Ammar's Claude/.test(pv2.out), 'the ledger names who published the live text');
    // and the same request id is refused outright once it has published
    r = res({ REQUEST_SHA: '' }); eq(r.status, 1); ok(/was already published/.test(r.stderr), r.stderr);
  });

  console.log('rules-publish patch e2e: all ' + n + ' assertions passed');
  fs.rmSync(tmp, { recursive: true, force: true });
})().catch(e => { console.error(e); process.exit(1); });
