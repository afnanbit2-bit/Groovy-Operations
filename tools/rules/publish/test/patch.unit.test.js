#!/usr/bin/env node
'use strict';
/* Unit tests of the v2 parts: edits (lib.applyEdits), patch shape, request files, soft lock, expiry, line diff, and
   the `diet` transform with its equivalence proof (patch.js) on REAL rules texts.
     node tools/rules/publish/test/patch.unit.test.js [live.rules ...]
   Default text: the crude strip of the repo's firestore.rules. Give the real live files to prove the diet on them
   (the figures of 22 Dec 2026 are asserted when a file has the md5 9c24dd5c... or 6cd1f06b...). */
const fs = require('fs'), path = require('path'), assert = require('assert');
const L = require('../lib'), P = require('../patch'), R = require('../request');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }; const eq = (a, b, m) => { assert.strictEqual(a, b, m); n++; };
const throwsCode = (f, code, re) => { let e = null; try { f(); } catch (x) { e = x; } ok(e, 'expected a ' + code); eq(e.code, code, e && e.message); if (re) ok(re.test(e.message), 'message "' + e.message + '" !~ ' + re); return e; };

// 1. edits: exactly-once anchors
const base = 'a\nmatch /x/{id} {\nallow read: if one();\n}\nmatch /y/{id} {\nallow read: if two();\n}\nz\n';
let r = L.applyEdits(base, [{ old_text: 'if one();', new_text: 'if one() || three();', label: 'x read' }]);
eq(r.text, base.replace('if one();', 'if one() || three();')); eq(r.applied[0].line, 3); eq(r.applied[0].label, 'x read');
const two = [{ old_text: 'if two();', new_text: 'if 2();' }, { old_text: 'if one();', new_text: 'if 1();' }];
eq(L.applyEdits(base, two).text, L.applyEdits(base, two.slice().reverse()).text, 'the order of the edits does not matter');
eq(L.applyEdits(base, [{ old_text: 'if one();', new_text: 'if two();' }, { old_text: 'if two();', new_text: 'if 9();' }]).text, base.replace('if two();', 'if 9();').replace('if one();', 'if two();'), 'an edit never matches text another edit wrote');
let e = throwsCode(() => L.applyEdits(base, [{ old_text: 'if four();', new_text: 'x' }]), 'CONFLICT', /anchor #1 "if four\(\);" not found/);
eq(e.conflicts[0].found, 0);
throwsCode(() => L.applyEdits(base, [{ old_text: 'allow read', new_text: 'x' }]), 'CONFLICT', /ambiguous \(2 places\)/);
e = throwsCode(() => L.applyEdits(base.replace('if one();', 'if one() || three();'), [{ old_text: 'allow read: if one();', new_text: 'allow read: if one() || three();' }, { old_text: 'gone', new_text: 'x' }]), 'CONFLICT', /looks already applied/);
ok(e.conflicts[0].alreadyApplied); ok(!e.conflicts[1].alreadyApplied);
const ins = [{ old_text: 'match /y/{id} {\n', new_text: 'match /y/{id} {\nallow get: if false;\n' }], once = L.applyEdits(base, ins).text;
eq(L.applyEdits(once, ins).alreadyApplied, true, 'an insertion that keeps its anchor is not inserted twice'); eq(L.applyEdits(once, ins).text, once);
eq(L.applyEdits(base.replace('if one();', 'if one() || three();'), [{ old_text: 'allow read: if one();', new_text: 'allow read: if one() || three();' }]).alreadyApplied, true, 'every edit already applied = nothing to do');
e = throwsCode(() => L.applyEdits(once, ins.concat([{ old_text: 'if two();', new_text: 'if 2();' }])), 'CONFLICT', /found, but \[its new_text is already there/);
eq(e.conflicts.length, 1, 'a half-applied patch is a conflict, never a partial apply');
e = throwsCode(() => L.applyEdits(base, [{ old_text: 'nope1', new_text: 'x' }, { old_text: 'if two();', new_text: 'y' }, { old_text: 'nope2', new_text: 'x' }]), 'CONFLICT');
eq(e.conflicts.length, 2, 'every conflicting anchor is reported, not only the first');
throwsCode(() => L.applyEdits(base, [{ old_text: 'match /x/{id} {\nallow', new_text: 'q' }, { old_text: 'allow read: if one();', new_text: 'w' }]), 'BAD_PATCH', /overlap/);
eq(L.occurrences('aaaa', 'aa').n, 3, 'overlapping occurrences are counted');

// 2. patch shape
const vp = p => () => L.validatePatch(p);
eq(L.validatePatch({ transform: ['diet'] }).edits.length, 0); eq(L.validatePatch({ edits: [{ old_text: 'a', new_text: '' }] }).transform.length, 0);
throwsCode(vp({}), 'BAD_PATCH', /empty/); throwsCode(vp({ transform: ['rm -rf'] }), 'BAD_PATCH', /unknown transform/); throwsCode(vp({ transform: ['diet', 'diet'] }), 'BAD_PATCH');
throwsCode(vp({ edits: [{ old_text: ' \n', new_text: 'x' }] }), 'BAD_PATCH', /old_text is empty/); throwsCode(vp({ edits: [{ old_text: 'a', new_text: 'a' }] }), 'BAD_PATCH', /equals/);
throwsCode(vp({ edits: [{ old_text: 'a\r\n', new_text: 'b' }] }), 'BAD_PATCH', /CR/); throwsCode(vp({ edits: [{ old_text: 'a', new_text: 'b', run: 'x' }] }), 'BAD_PATCH', /unknown key/);
throwsCode(vp({ edits: [{ old_text: 'a', new_text: 'b', label: '$(id)' }] }), 'BAD_PATCH', /label/); throwsCode(vp({ edits: 'x' }), 'BAD_PATCH'); throwsCode(vp({ exec: 1, transform: ['diet'] }), 'BAD_PATCH', /unknown patch key/);

// 3. request files
const nz = o => R.normalize('20261222-1200utc-afnan-x', JSON.stringify(o));
const bad = (o, re) => { let err = null; try { nz(o); } catch (x) { err = x; } ok(err && re.test(err.message), 'expected refusal ' + re + ', got ' + (err && err.message)); };
const pr = { mode: 'publish', who: "Afnan's Claude", what_changed: 'diet', patch: { transform: ['diet'] } };
eq(nz(pr).patch.transform[0], 'diet'); eq(nz(Object.assign({ session: 'ammar', pin_result_md5: 'e4c1873f7dfebe22d93f55370b3e2b65', max_nodes: '17000', expires_at: '2026-12-22T14:00:00Z', override_lock: 'owner said go' }, pr)).session, 'ammar');
eq(nz({ mode: 'fetch' }).mode, 'fetch'); eq(nz({ mode: 'check', patch: { transform: ['diet'] } }).mode, 'check');
bad(Object.assign({ candidate_ref: 'main', candidate_path: 'a.rules' }, pr), /not both/); bad({ mode: 'publish', who: 'a', what_changed: 'b' }, /give a patch/);
bad(Object.assign({}, pr, { who: '' }), /who and what_changed/); bad(Object.assign({ session: 'root' }, pr), /session/); bad(Object.assign({ expires_at: 'tomorrow' }, pr), /expires_at/);
bad(Object.assign({ pin_result_md5: 'xyz' }, pr), /pin_result_md5/); bad(Object.assign({ max_nodes: '1e9' }, pr), /max_nodes/); bad(Object.assign({ shell: 'x' }, pr), /unknown key/);
bad(Object.assign({ expected_candidate_md5: 'e4c1873f7dfebe22d93f55370b3e2b65' }, pr), /pin_result_md5/); bad({ mode: 'fetch', patch: { transform: ['diet'] } }, /fetch takes no patch/);
bad(Object.assign({}, pr, { patch: { transform: ['x'] } }), /patch: unknown transform/); bad(Object.assign({}, pr, { who: 'a\nb' }), /control characters/);
const snap = { mode: 'publish', candidate_ref: '63830f8b6caf3901c0ded3ad791940da0d8c5a70', candidate_path: 'rules-candidates/diet-AB.rules', expected_live_md5: '9c24dd5c6b95a706da7cd5ac7b405ef3', expected_candidate_md5: '426a09c06190df2907756adc586f7481', who: 'Afnan via Claude session', what_changed: 'x', allow_removed_blocks: '' };
eq(nz(snap).patch, null, 'a snapshot request (the v1 shape) is still accepted'); bad(Object.assign({}, snap, { expected_live_md5: '' }), /expected_live_md5/); bad(Object.assign({ pin_result_md5: snap.expected_live_md5 }, snap), /pin_result_md5 is for patches/);
assert.deepStrictEqual(R.build('rules-publish-requests/20261222-x.json', JSON.stringify(pr), 'main', 'a'.repeat(40)), { ref: 'main', inputs: { mode: 'publish', request_id: '20261222-x', request_sha: 'a'.repeat(40), database: '(default)' } }); n++;
assert.throws(() => R.build('rules-publish-requests/20261222-x.json', JSON.stringify(pr), 'main', 'main'), /commit sha/); n++;
assert.throws(() => R.build('rules-publish-requests/$(x).json', JSON.stringify(pr), 'main', 'a'.repeat(40)), /bad request file name/); n++;
const reqDir = path.join(__dirname, '..', '..', '..', '..', 'rules-publish-requests');
if (fs.existsSync(reqDir)) for (const f of fs.readdirSync(reqDir).filter(x => /\.json$/.test(x))) { let err = null; try { R.normalize(R.idOf(f), fs.readFileSync(path.join(reqDir, f), 'utf8')); } catch (x) { err = x; } ok(!err || /fetch takes no/.test(err.message), 'a request file already in the repo is refused: ' + f + ': ' + (err && err.message)); }

// 4. soft lock
const now = new Date('2026-12-22T10:00:00Z');
const NOTES = ['## LIVE LEDGER / lock (Firestore rules publishing, both sessions)',
  '- Soft lock: add one line below before publishing, remove it after (stale after 2 hours): `PUBLISHING: <who> since <UTC time>, base md5 <md5>`',
  "- PUBLISHING: Afnan's Claude since 2026-12-22 09:07Z, base md5 9c24dd5c6b95a706da7cd5ac7b405ef3: rules diet AB. Ammar's Claude: please do not publish rules until this line is removed.",
  '- 21 Dec 2026 14:26Z, Ammar\'s Claude: publish of the loans rule REFUSED'].join('\n');
let lk = L.lockCheck(NOTES, 'afnan', now);
eq(lk.locks.length, 1, 'the template line and prose are not locks'); eq(lk.locks[0].owner, 'afnan', 'the owner is read from <who>, not from the rest of the line'); eq(lk.locks[0].ageMin, 53); eq(lk.blocking.length, 0, 'my own lock does not block me');
eq(L.lockCheck(NOTES, 'ammar', now).blocking.length, 1, 'a fresh lock of the other session blocks');
eq(L.lockCheck(NOTES, 'unknown', now).blocking.length, 1, 'a requester we cannot name is blocked by any fresh lock');
eq(L.lockCheck(NOTES, 'ammar', new Date('2026-12-22T11:08:00Z')).blocking.length, 0, 'a lock older than 2 hours is stale');
eq(L.lockCheck('PUBLISHING: Ammar (his session) since yesterday, base md5 x', 'afnan', now).blocking.length, 1, 'an unreadable time counts as fresh');
eq(L.lockCheck('PUBLISHING: someone since 2026-12-22T09:59:00Z', 'afnan', now).blocking[0].owner, 'unknown');
eq(L.lockCheck('nothing here', 'afnan', now).locks.length, 0); eq(L.sessionOf('Afnan via Claude session'), 'afnan'); eq(L.sessionOf("Ammar's Claude"), 'ammar'); eq(L.sessionOf('Afnan and Ammar'), 'unknown');

// 5. instants, line diff
eq(L.parseInstant('2026-12-22T14:00:00Z').getTime(), Date.UTC(2026, 11, 22, 14)); eq(L.parseInstant('2026-12-22T14:00Z').getTime(), Date.UTC(2026, 11, 22, 14)); eq(L.parseInstant('2026-12-22 14:00'), null); eq(L.parseInstant('2026-13-45T99:00:00Z'), null);
let d = L.lineDiff('a\nb\nc\nd\n', 'a\nB\nc\nd\ne\n');
eq(d.added, 2); eq(d.removed, 1); ok(/^-\s+2 b$/m.test(d.text) && /^\+\s+3 B$/m.test(d.text)); eq(L.lineDiff('x\n', 'x\n').text, '');
ok(L.lineDiff('1\n2\n3\n4\n', 'a\nb\nc\nd\n', 2).truncated);

// 6. the diet transform and its proof, on real texts
const files = process.argv.slice(2);
if (!files.length) files.push(path.join(__dirname, '..', '..', '..', '..', 'firestore.rules'));
const KNOWN = { '9c24dd5c6b95a706da7cd5ac7b405ef3': { diet: '426a09c06190df2907756adc586f7481', nodes: [18916, 16696] }, '6cd1f06b54fec280e486e66db336715d': { diet: 'e4c1873f7dfebe22d93f55370b3e2b65', nodes: [19046, 16788] } };
let lastDiet = null, lastLive = null;
for (const f of files) {
  const live = L.crudeStrip(fs.readFileSync(f, 'utf8')), md5 = L.md5(live);
  const t = P.apply(live, { edits: [], transform: ['diet'] });
  const n0 = P.nodeCount(live).nodes, n1 = P.nodeCount(t.text).nodes, drop = (n0 - n1) / n0 * 100;
  eq(t.equivalence.mismatches, 0); ok(t.equivalence.paths > 100 && t.equivalence.allows > 300, 'the proof covered the whole file'); ok(/ 0 violations$/.test(t.equivalence.scopeLint), t.equivalence.scopeLint);
  ok(drop > 10 && drop < 13.5, 'the diet saves ' + drop.toFixed(2) + '% of the nodes of ' + f + ', expected 11 to 12');
  eq(L.crudeStrip(t.text), t.text, 'the result is its own crude strip'); eq(L.compareBlocks(live, t.text, []).missing.length, 0); eq(L.compareBlocks(live, t.text, []).added.length, 0); eq(L.sanity(t.text).errors.length, 0);
  eq(L.md5(P.apply(t.text, { edits: [], transform: ['diet'] }).text), L.md5(t.text), 'the diet of a dieted text is the same text');
  const o = P.apply(live, { edits: [], transform: ['lists'] });                // lists = the long field-name lists only, same proof
  eq(o.equivalence.mismatches, 0); ok(P.compiledSize(live).bytes - P.compiledSize(o.text).bytes > 4500, 'lists frees more than 4,500 B compiled'); ok(P.compiledSize(t.text).bytes < P.compiledSize(o.text).bytes, 'the diet frees more');
  const mail = x => x.split('\n').filter(y => /@/.test(y)).join('\n'); eq(mail(o.text), mail(live), 'no line with an e-mail address is touched'); { const shortSp = x => (x.match(/sp\('[^',]*(,[^',]*){0,6}'\)/g) || []).length; eq(shortSp(o.text), shortSp(live), 'no list under 8 items is touched (short sp() calls already in live stay, none are added)'); }
  eq(L.md5(P.apply(o.text, { edits: [], transform: ['diet'] }).text), L.md5(t.text), 'the diet after lists is the diet'); eq(L.md5(P.apply(o.text, { edits: [], transform: ['lists'] }).text), L.md5(o.text), 'lists twice is lists');
  if (KNOWN[md5]) { eq(L.md5(t.text), KNOWN[md5].diet, 'the diet of live ' + md5.slice(0, 8) + ' is the known md5'); eq(n0, KNOWN[md5].nodes[0]); eq(n1, KNOWN[md5].nodes[1]); }
  console.log('  ' + path.basename(f) + ' ' + md5.slice(0, 8) + ': diet -> ' + L.md5(t.text).slice(0, 8) + ', nodes ' + n0 + ' -> ' + n1 + ' (-' + drop.toFixed(2) + '%), proof ' + t.equivalence.paths + ' paths / ' + t.equivalence.allows + ' allows, 0 mismatches');
  lastDiet = t.text; lastLive = live;
}
// a later edit on the dieted text, then the diet again: only the new text is converted, existing helpers are not touched
const later = lastDiet.replace(/\n\}\n\}\n$/, "\nmatch /zz_new/{id} {\nallow read: if resource.data.kind in ['x','y','z'] && request.auth.uid.size() >= 3 && request.auth.uid.size() <= 40;\n}\n}\n}\n");
const again = P.apply(later, { edits: [], transform: ['diet'] });
eq(again.transforms[0].lists, 1); ok(again.text.indexOf("resource.data.kind in sp('x,y,z') && szB(request.auth.uid, 3, 40)") > 0, 'the new block was dieted');
eq(again.text.split('\n').filter(l => /^function szB\(/.test(l)).length, 1, 'no helper is defined twice'); eq(again.text.split('\n').filter(l => l === P.SP_DEF).length, 1);
ok(again.text.indexOf('function szB(v, lo, hi) { return v.size() >= lo && v.size() <= hi; }') > 0, 'an existing helper body is not rewritten');
// edits + transform together: the proof covers the transform step only, the edit is the intended change
const mix = P.apply(lastLive, { edits: [{ old_text: 'service cloud.firestore {\n', new_text: 'service cloud.firestore {\n', label: 'noop-guard' }].slice(0, 0).concat([{ old_text: lastLive.slice(lastLive.lastIndexOf('\nmatch /'), lastLive.lastIndexOf('\nmatch /') + 40), new_text: "\nmatch /zz_edit/{id} {\nallow read: if false;\n}" + lastLive.slice(lastLive.lastIndexOf('\nmatch /'), lastLive.lastIndexOf('\nmatch /') + 40), label: 'add zz_edit' }]), transform: ['diet'] });
ok(mix.text.indexOf('match /zz_edit/{id} {') > 0 && mix.text.split('\n').indexOf(P.SP_DEF) > 0); eq(mix.edits.length, 1); eq(mix.equivalence.mismatches, 0);
// the proof refuses a transform result that changes behaviour (one list item altered, one condition dropped)
const os = require('os'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-pu-')), tools = path.join(__dirname, '..', '..');
const firstSp = /sp\('([A-Za-z0-9_]+),/.exec(lastDiet);
throwsCode(() => P.proveEquivalent(lastLive, lastDiet.replace(firstSp[0], "sp('" + firstSp[1] + "X,"), tools, tmp), 'NOT_EQUIVALENT', /changed behaviour on \d+ match path/);
throwsCode(() => P.proveEquivalent(lastLive, lastDiet.replace(/^function nul\(d, k\) \{ return d\.get\(k, null\) == null; \}$/m, 'function nul(d, k) { return true; }'), tools, tmp), 'NOT_EQUIVALENT');
throwsCode(() => P.proveEquivalent(lastLive, lastDiet.replace(firstSp[0], "sp(request.auth.token.x + '" + firstSp[1] + ","), tools, tmp), 'NOT_EQUIVALENT', /argument the proof does not cover/);
throwsCode(() => P.proveEquivalent(lastLive, lastDiet.replace(P.SP_DEF, "function sp(s) { return s.split(';'); }"), tools, tmp), 'NOT_EQUIVALENT', /canonical/);
// a foreign function that already uses a helper's name is refused, not silently replaced
throwsCode(() => P.apply(lastLive.replace(/^(match \/databases\/\{database\}\/documents \{)$/m, '$1\nfunction nul(a) { return a == 7; }'), { edits: [], transform: ['diet'] }), 'TRANSFORM_FAILED', /different function named nul/);
// (main already carries the canonical sp helper, so take it out first: the case is a live that has a DIFFERENT sp and not the canonical one)
throwsCode(() => P.apply(lastLive.split('\n').filter(l => l !== P.SP_DEF).join('\n').replace(/^(match \/databases\/\{database\}\/documents \{)$/m, '$1\nfunction sp(a) { return [a]; }'), { edits: [], transform: ['diet'] }), 'TRANSFORM_FAILED', /named sp/);
// a live that has BOTH the canonical helper and a different one is refused by the proof
throwsCode(() => P.apply(lastLive.replace(/^(match \/databases\/\{database\}\/documents \{)$/m, '$1\nfunction sp(a) { return [a]; }'), { edits: [], transform: ['diet'] }), 'NOT_EQUIVALENT', /canonical/);
// computed sp() calls: only the two that are written by hand in the vendor book rules, unchanged and the same number of times
const VB = "sp({'bill': 'po,job,article,articleName,pieces,rate,auto,hand,once', 'payment': 'method,bill,proof', 'adjust': 'bill,po,job,pieces', 'vendor': 'name,names,stores', 'invoice': 'lines,old,range'}[d.kind])";
ok(P.COMPUTED_SP_ALLOWED.has(VB) && P.COMPUTED_SP_ALLOWED.has('sp(f)') && P.COMPUTED_SP_ALLOWED.size === 2, 'the allow-list is exactly the two vendor book calls');
const cnt = (t, s) => t.split(s).length - 1;
ok(cnt(lastLive, VB) === 1 && cnt(lastDiet, VB) === 1 && cnt(lastLive, 'sp(f)') === 1, 'the vendor book computed calls are in the text once, before and after the diet (this test needs main-like text)');
const sn = P.apply(lastLive, { edits: [], transform: ['diet', 'shortnames'] });   // the diet and then the shortnames step: the computed calls pass through both
eq(sn.equivalence.mismatches, 0); ok(sn.names && cnt(sn.readable, VB) === 1 && cnt(sn.text, VB.slice(2)) === 1, 'shortnames renames the helper but leaves the computed argument alone'); eq(L.sanity(sn.text).errors.length, 0);
// (2) a computed call that a transform or edit creates is refused
throwsCode(() => P.proveEquivalent(lastLive, lastDiet.replace(VB, VB + " && sp(d.kind + 'x')"), tools, tmp), 'NOT_EQUIVALENT', /argument the proof does not cover/);
throwsCode(() => P.proveEquivalent(lastLive, lastDiet.replace("sp('posted,open')", 'sp(d.status)'), tools, tmp), 'NOT_EQUIVALENT', /argument the proof does not cover/);
// (3) the allowed call changed by one character, on either side, is refused
throwsCode(() => P.proveEquivalent(lastLive, lastDiet.replace(VB, VB.replace("'lines,old,range'", "'lines,old,ranges'")), tools, tmp), 'NOT_EQUIVALENT', /argument the proof does not cover/);
throwsCode(() => P.proveEquivalent(lastLive, lastDiet.replace('sp(f)', 'sp( f)'), tools, tmp), 'NOT_EQUIVALENT', /argument the proof does not cover/);
throwsCode(() => P.proveEquivalent(lastLive.replace(VB, VB.replace("'lines,old,range'", "'lines,old,ranges'")), lastDiet.replace(VB, VB.replace("'lines,old,range'", "'lines,old,ranges'")), tools, tmp), 'NOT_EQUIVALENT', /argument the proof does not cover/);
// (4) a second copy of an allowed call, or a removed one, is refused (the count must stay the same)
throwsCode(() => P.proveEquivalent(lastLive, lastDiet.replace(VB, VB + ' && ' + VB), tools, tmp), 'NOT_EQUIVALENT', /not the same before and after/);
throwsCode(() => P.proveEquivalent(lastLive, lastDiet.replace('&& vbKept(id, \'proof\')', '&& sp(f) == sp(f) && vbKept(id, \'proof\')'), tools, tmp), 'NOT_EQUIVALENT', /not the same before and after/);
fs.rmSync(tmp, { recursive: true, force: true });

console.log('rules-publish patch unit: all ' + n + ' assertions passed');
