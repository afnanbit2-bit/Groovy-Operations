#!/usr/bin/env node
'use strict';
/* The `squeeze` transform (publish/squeeze.js) and its proof (chk/deepcheck.js).
     node tools/rules/publish/test/squeeze.test.js [readable.rules]
   A small rules text with one trap per rule, wrong rewrites that the proof MUST refuse, the publish flow against the mock Rules API, and one real
   text (default: the repo's firestore.rules, dieted). No credentials, no network. */
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process'), crypto = require('crypto'), assert = require('assert');
const L = require('../lib'), P = require('../patch'), SN = require('../shortnames'), SQ = require('../squeeze'), mock = require('./mock-rules-api'), D = require('../../chk/deepcheck');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }; const eq = (a, b, m) => { assert.strictEqual(a, b, m); n++; };
const HERE = path.join(__dirname, '..'), TOOLS = path.join(HERE, '..');
const wrap = body => L.crudeStrip("rules_version = '2';\nservice cloud.firestore {\nmatch /databases/{database}/documents {\nfunction sp(s) { return s.split(','); }\n" + body + '\n}\n}\n');
const same = (a, b) => D.compare(a, b);
const refused = (a, b, m) => { let r; try { r = same(a, b); } catch (e) { r = { equal: false }; } ok(!r.equal, 'the proof must refuse: ' + m); };
const sc = async (name, fn) => { try { const note = await fn(); console.log('  ok  ' + name + (typeof note === 'string' ? '  -> ' + note : '')); } catch (x) { console.error('CASE FAILED: ' + name); throw x; } };

/* 24 collections with the same few checks, so that helpers pay */
const COLLS = Array.from({ length: 24 }, (_, i) => 'coll_' + i);
const SMALL = wrap(`function me() { return request.auth.token.email; }
function rd() { return request.resource.data; }
function textOk(v, hi) { return v is string && v.size() <= hi; }
function maybe(d, on) { return on && d.flag == true; }
function brackets(d) { return ('aa' in d) == ('bb' in d); }
function once(d, k) { return d.keys().hasOnly(sp('a,b,c')) && d[k] is int; }
function lets(id) { let d = request.resource.data; let r = resource.data; return d.rev == r.rev + 1 && id == d.id; }
` + COLLS.map((c, i) => `match /${c}/{doc} {
function mine${i}() { return resource.data.owner == me() && doc.size() > ${i}; }
allow get, list: if request.auth != null && me() in sp('a@x.y,b@x.y');
allow create: if textOk(rd().note, ${100 + i}) && rd().get('kind', null) == null && rd().keys().hasOnly(sp('note,kind,owner,field_${i}')) && brackets(rd());
allow update: if ${i % 2 ? `mine${i}() && lets(doc)` : "lets(doc) && (resource.data.get('kind', null) == null || resource.data.get('kind', null) == 'k" + i + "')"} ${i === 0 ? '&& once(rd(), doc)' : ''};
allow delete: if ${i % 2 ? `mine${i}() && lets(doc)` : 'maybe(resource.data, me() == doc)'};
match /sub/{row} { allow read: if get(/databases/$(database)/documents/${c}/$(doc)).data.owner == me() && row != doc; allow write: if false; }
}`).join('\n'));

(async () => {
  const S = SQ.squeeze(SMALL), T = L.crudeStrip(S.text);
  await sc('squeeze: smaller, deterministic, its own crude strip, proven equal, and stable names afterwards', async () => {
    const m = SN.mangle(T), a = P.compiledSize(SN.mangle(SMALL).text).bytes, b = P.compiledSize(m.text).bytes; ok(b < a * 0.85, a + ' -> ' + b);
    eq(SQ.squeeze(SMALL).text, S.text); eq(T, S.text); ok(SQ.isSqueezed(m.text)); ok(!SQ.isSqueezed(SMALL)); ok(!SQ.isSqueezed(SN.mangle(SMALL).text)); ok(SQ.looksSqueezed(m.text) && !SQ.looksSqueezed(SMALL) && !SQ.looksSqueezed(SN.mangle(SMALL).text));
    for (const t of [T, m.text]) { const r = same(SMALL, t); ok(r.equal, r.lines.concat(r.over).join('\n')); }
    ok(S.report.templates.helpers > 0 && S.report.inlined > 0 && S.report.allows > 0, JSON.stringify(S.report)); return a + ' -> ' + b + ' B, ' + S.report.templates.helpers + ' helpers';
  });
  await sc('a comparison inside a comparison keeps its brackets (Google reads `a in b == c` differently)', async () => {
    ok(/\('aa' in \w+\) == \('bb' in \w+\)/.test(T)); refused(SMALL, T.replace(/\('aa' in (\w+)\) == \('bb' in \w+\)/, "'aa' in $1 == ('bb' in $1)"), 'brackets dropped');
  });
  await sc('an argument that can fail stays out of a helper that may not look at it', async () => {
    const before = wrap("match /x/{id} { allow read: if request.auth == null || resource.data.a == 1; }");
    refused(before, wrap("function h(v) { return request.auth == null || v == 1; }\nmatch /x/{id} { allow read: if h(resource.data.a); }"), 'a failing argument behind ||');
    refused(before, wrap("match /x/{id} { function l() { let v = resource.data.a; return request.auth == null || v == 1; }\nallow read: if l(); }"), 'a failing let behind ||');
    ok(same(before, wrap("function h(v) { return v == null; }\nmatch /x/{id} { allow read: if h(request.auth) || resource.data.a == 1; }")).equal, 'request.auth cannot fail');
    const strict = wrap("match /x/{id} { allow read: if resource.data.a is int && resource.data.a > 3; }");
    ok(same(strict, wrap("function h(v) { return v is int && v > 3; }\nmatch /x/{id} { allow read: if h(resource.data.a); }")).equal, 'fails either way');
  });
  await sc('wrong rewrites are refused', async () => {
    const W = [['&& to ||', t => t.replace(' && ', ' || ')], ['== to !=', t => t.replace(' == ', ' != ')], ['a negation added', t => t.replace('allow get, list: if ', 'allow get, list: if !').replace('allow read: if ', 'allow read: if !')],
      ['a list item', t => t.replace("a@x.y,b@x.y", 'a@x.y,c@x.y')], ['a number', t => t.replace(/\b107\b/, '108')], ['one method more', t => t.replace('allow create:', 'allow create, delete:')], ['one method less', t => t.replace('allow update, delete:', 'allow update:')],
      ['a block gone', t => t.replace('match /coll_3/', 'match /coll_x/')], ['a wildcard of another level', t => t.replace(/b != a\b|a != b\b/, 'b != b')], ['an allow repeated for everyone', t => t.replace('allow create:', 'allow create;\nallow create:')], ['documents wildcard', t => t.replace('$(database)', 'x')]];
    for (const [m, f] of W) { const x = f(T); ok(x !== T, 'the control changed nothing: ' + m); refused(SMALL, x, m); }
    let helpers = 0; const lines = T.split('\n');
    lines.forEach((l, i) => { if (!/^function (?!sp\()/.test(l)) return; helpers++; const x = lines.slice(); x[i] = l.replace(/return (.*); \}$/, 'return [$1][0:1]; }'); refused(SMALL, x.join('\n'), 'the body of ' + l.slice(0, 40)); });
    lines.forEach((l, i) => { const p = /^function \w+\((\w), (\w)/.exec(l); if (!p) return; const x = lines.slice(); x[i] = l.replace('(' + p[1] + ', ' + p[2], '(' + p[2] + ', ' + p[1]); refused(SMALL, x.join('\n'), 'two parameters swapped in ' + l.slice(0, 40)); });
    return W.length + ' + every one of ' + helpers + ' helpers damaged once';
  });
  await sc('names: a parameter that hides a wildcard, a helper called where it is not visible, two helpers of one name', async () => {
    const a = wrap('match /x/{id} { allow read: if get(/databases/$(database)/documents/y/$(id)).data.k == id; }');
    refused(a, wrap('match /x/{a} { function h(a) { return get(/databases/$(database)/documents/y/$(a)).data.k == a; }\nallow read: if h("z"); }'), 'hidden wildcard');
    refused(a, wrap('match /q/{id} { function h() { return true; } }\nmatch /x/{id} { allow read: if h(); }'), 'not visible');
    refused(a, wrap('function h() { return true; }\nfunction h() { return false; }\nmatch /x/{id} { allow read: if h(); }'), 'two of one name');
  });
  await sc('limits: 1,000 evaluated expressions, call depth 20', async () => {
    const long = k => Array.from({ length: k }, () => 'request.auth.uid == id').join(' && ');
    const a = wrap('match /x/{id} { allow read: if ' + long(140) + '; }'), b = wrap('function u() { return request.auth.uid; }\nfunction e(i) { return u() == i; }\nmatch /x/{id} { allow read: if ' + long(140).replace(/request\.auth\.uid == id/g, 'e(id)') + '; }');
    const r = same(a, b); eq(r.lines.length, 0); ok(!r.equal && /worst case \d+ evaluated/.test(r.over.join()), 'the same rule over the limit is refused');
    const S2 = SQ.squeeze(b); ok(same(b, S2.text).equal && S2.report.budgetAfter <= S2.report.budgetBefore, 'the worst case of code over the budget does not grow');
    const deep = Array.from({ length: 22 }, (_, i) => 'function d' + i + '() { return ' + (i < 21 ? 'd' + (i + 1) + '()' : 'true') + '; }').join('\n'); ok(/call depth 2[12]/.test(same(wrap(deep + '\nmatch /x/{id} { allow read: if d0(); }'), wrap(deep + '\nmatch /x/{id} { allow read: if d0(); }')).over.join()));
  });

  // ---- the publish flow
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-sq-')); let seq = 0; const file = (name, text) => { const f = path.join(tmp, (++seq) + '-' + name); fs.writeFileSync(f, text); return f; };
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
  const EMAIL = 'rules-publisher@groovy-gatepass.iam.gserviceaccount.com', KEY = JSON.stringify({ type: 'service_account', project_id: 'groovy-gatepass', client_email: EMAIL, private_key: privateKey });
  async function tool(live, patch, readable, more, behaviour) {
    const m = await mock.start({ liveContent: live, publicKey, clientEmail: EMAIL, behaviour: behaviour || {} }), out = path.join(tmp, (++seq) + '-out'), rd = fs.mkdtempSync(path.join(tmp, 'rd-'));
    if (readable) fs.writeFileSync(path.join(rd, 'READABLE-' + L.md5(live) + '.rules'), readable);
    const env = { PATH: process.env.PATH, OUT_DIR: out, MODE: 'publish', WHO: "Afnan's Claude", WHAT: 'squeeze self test', MAX_NODES: '999999', PHASE: 'release', FIREBASE_RULES_SA_KEY: KEY, RULES_API_BASE: m.base, GOOGLE_TOKEN_URL: m.base + '/token', READABLE_DIR: rd, PATCH_FILE: patch ? file('p.json', JSON.stringify(patch)) : '' }; Object.assign(env, more);
    const code = await new Promise(res => { const c = cp.spawn(process.execPath, [path.join(HERE, 'publish.js')], { env }); c.stdout.on('data', () => {}); c.stderr.on('data', () => {}); c.on('close', res); }); m.server.close();
    const read = f => { try { return fs.readFileSync(path.join(out, f), 'utf8'); } catch (e) { return null; } };
    return { code, result: JSON.parse(read('result.json')), readable: read('readable.rules'), live: m.state.rulesets.get(m.state.release.rulesetName).source.files[0].content, summary: read('summary.md'), st: m.state, out };
  }
  const M0 = SN.mangle(SMALL).text, BOTH = { transform: ['squeeze', 'shortnames'] }; let first;
  await sc('release 1: live has short names, `squeeze` + `shortnames` make it smaller, the readable copy is kept', async () => {
    first = await tool(M0, BOTH, SMALL); eq(first.code, 0, JSON.stringify(first.result).slice(0, 600)); eq(first.result.status, 'published'); eq(first.readable, SMALL);
    ok(SQ.isSqueezed(first.live) && same(SMALL, first.live).equal); ok(/squeeze proof/.test(first.summary)); eq(first.result.diff.added + first.result.diff.removed, 0, 'no rule line changed');
  });
  const edit = { edits: [{ old_text: 'function brackets(d) {', new_text: 'function isNew(d) { return d.fresh == true; }\nfunction brackets(d) {', label: 'x' }, { old_text: 'match /coll_7/{doc} {\n', new_text: 'match /fresh/{doc} {\nallow read: if isNew(resource.data);\n}\nmatch /coll_7/{doc} {\n', label: 'y' }], transform: [] };
  await sc('release 2: a plain patch on a squeezed live is applied to the readable copy and squeezed again without being asked; the diff shows the readable lines', async () => {
    const x = await tool(first.live, edit, SMALL); eq(x.code, 0, JSON.stringify(x.result).slice(0, 600)); const want = L.crudeStrip(SMALL.replace(edit.edits[0].old_text, edit.edits[0].new_text).replace(edit.edits[1].old_text, edit.edits[1].new_text));
    eq(x.readable, want); ok(SQ.isSqueezed(x.live) && same(want, x.live).equal); ok(!same(SMALL, x.live).equal); eq(x.result.diff.added, 4); ok(x.result.patch.transforms.every(t => t.sticky));
  });
  await sc('stop: a readable copy that does not say what live says; a squeezed live made by another version of squeeze.js is still accepted', async () => {
    const x = await tool(first.live, edit, SMALL.replace("'a@x.y,b@x.y'", "'a@x.y'")); ok(x.code !== 0); eq(x.result.stop, 'NAMES_MISMATCH'); eq(x.live, first.live, 'live untouched');
    const other = SN.mangle(L.crudeStrip(SQ.squeeze(SMALL, { off: ['templates'] }).text)).text; ok(other !== first.live); const y = await tool(other, edit, SMALL); eq(y.code, 0, JSON.stringify(y.result).slice(0, 400));
  });
  await sc('stop: no readable copy next to a squeezed live, although the anchor occurs once in the squeezed text too; edits, transforms, preview, added lines', async () => {
    const both = SMALL.split('\n').find(l => /^match \/coll_\d+\/\{/.test(l) && first.live.split(l.slice(0, l.indexOf('{'))).length === 2), a = both.slice(0, both.indexOf('{'));   // `match /coll_0/`
    const chance = { edits: [{ old_text: a, new_text: 'match /fresh/{x} {\nallow read: if false;\n}\n' + a, label: 'x' }], transform: [] };
    const lone = first.live.replace(/\n\}\n\}\n$/, '\nmatch /by_hand/{docId} {\nfunction byHand(record) { return record.a == 1; }\nallow read: if byHand(resource.data);\n}\n}\n}\n'); ok(!SQ.isSqueezed(lone));
    const preview = file('live.rules', first.live);
    for (const [live, patch, more] of [[first.live, chance], [first.live, BOTH], [first.live, { transform: ['shortnames'] }], [lone, chance], [first.live, chance, { PHASE: 'preview', LIVE_FILE: preview }], [first.live, chance, { MODE: 'check' }]]) {
      const x = await tool(live, patch, null, more); ok(x.code !== 0, 'must stop: ' + JSON.stringify([patch.transform, more])); eq(x.result.stop, 'NO_READABLE'); eq(x.live, live, 'live untouched'); eq(x.st.writes, 0); eq(x.readable, null);
      ok(x.result.message.indexOf('live/READABLE-' + L.md5(live) + '.rules') > 0 && /rules-publish-out/.test(x.result.message));
    }
  });
  await sc('way out: the copy of the artifact, or the text before it with the same edits, is accepted; a snapshot needs none', async () => {
    const two = await tool(first.live, edit, SMALL); eq(two.code, 0); const next = { edits: [{ old_text: 'function me() {', new_text: 'function also() { return true; }\nfunction me() {', label: 'z' }], transform: [] };
    ok(two.readable !== null); eq((await tool(two.live, next, two.readable)).code, 0, 'readable.rules of the run');
    let again = SMALL; for (const e of edit.edits) again = again.replace(e.old_text, e.new_text);
    eq((await tool(two.live, next, again)).code, 0, 'made again');
    const back = await tool(two.live, null, null, { CANDIDATE_FILE: file('back.rules', first.live), EXPECTED_LIVE_MD5: L.md5(two.live), EXPECTED_CANDIDATE_MD5: L.md5(first.live), ALLOW_REMOVED_BLOCKS: 'ALL' }); eq(back.code, 0, JSON.stringify(back.result).slice(0, 400)); eq(back.live, first.live);
  });
  await sc('a publish by someone else while the text is squeezed is seen right before the release and never overwritten', async () => {
    const theirs = SN.mangle(L.crudeStrip(SQ.squeeze(SMALL.replace("'a@x.y,b@x.y'", "'a@x.y'")).text)).text, x = await tool(first.live, edit, SMALL, {}, { concurrentPublishAt: 2, concurrentContent: theirs });
    ok(x.code !== 0); eq(x.result.stop, 'NO_READABLE'); eq(x.live, theirs, 'their text stays live'); ok(!x.st.calls.some(c => /^PATCH/.test(c)));
  });
  await sc('squeeze is refused for a named database (its readable copy is not kept)', async () => { const x = await tool(M0, BOTH, null, { DATABASE: 'hrm-db' }); eq(x.result.stop, 'BAD_PATCH'); eq(x.st.calls.length, 0); });
  await sc('request shape: squeeze stands right before shortnames', async () => { for (const t of [['squeeze'], ['shortnames', 'squeeze'], ['squeeze', 'diet', 'shortnames']]) { assert.throws(() => L.validatePatch({ transform: t }), /right before/); n++; } eq(L.validatePatch({ transform: ['diet', 'squeeze', 'shortnames'] }).transform.length, 3); });

  await sc('a real text', async () => {
    const src = L.crudeStrip(fs.readFileSync(process.argv[2] || path.join(TOOLS, '..', '..', 'firestore.rules'), 'utf8')), before = P.apply(src, { edits: [], transform: ['diet', 'shortnames'] }), r = P.apply(src, { edits: [], transform: ['diet', 'squeeze', 'shortnames'] });
    const a = P.compiledSize(before.text).bytes, b = P.compiledSize(r.text).bytes; ok(b < a - 15000, a + ' -> ' + b); eq(L.compareBlocks(src, r.text, []).missing.length, 0); eq(r.squeeze.overAfter, r.squeeze.overBefore); ok(r.squeeze.worstAfter <= r.squeeze.worstBefore);
    let c = 0; const ls = r.text.split('\n'); for (let i = 0; i < ls.length; i += 23) { const x = ls.slice(); x[i] = /^(function|allow) /.test(ls[i]) ? ls[i].replace(/ == | in | && /, ' != ') : ls[i]; if (x[i] === ls[i]) continue; c++; refused(r.readable, x.join('\n'), 'line ' + (i + 1)); }
    return a + ' -> ' + b + ' B, ' + r.squeeze.pairs + ' path + method pairs equal, ' + c + ' damaged copies refused';
  });
  await sc('a real text through the whole release: the calculation outlasts the keep-alive of the server (5 s)', async () => {
    const src = L.crudeStrip(fs.readFileSync(process.argv[2] || path.join(TOOLS, '..', '..', 'firestore.rules'), 'utf8')), readable = P.apply(src, { edits: [], transform: ['diet', 'shortnames'] }).readable, live = SN.mangle(readable).text;
    const x = await tool(live, BOTH, readable); eq(x.code, 0, JSON.stringify(x.result).slice(0, 600)); ok(SQ.isSqueezed(x.live)); eq(new Set(x.st.sockets).size, x.st.calls.length, 'a new connection per call');
    const i = x.st.calls.findIndex(c => /:test$/.test(c)); return ((x.st.at[i] - x.st.at[i - 1]) / 1000).toFixed(1) + ' s between the fetch of live and the compile test';
  });
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('rules-publish squeeze: all ' + n + ' assertions passed');
})().catch(e => { console.error(e); process.exit(1); });
