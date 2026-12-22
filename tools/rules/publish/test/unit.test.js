#!/usr/bin/env node
'use strict';
/* Unit tests of tools/rules/publish/lib.js against REAL rules files. Usage:
     node tools/rules/publish/test/unit.test.js [file.rules ...]     (default: the repo's firestore.rules)
   Env LIVE_FILE + CAND_FILE (optional): a live text and a candidate built on it, for the block-list comparison. */
const fs = require('fs'), path = require('path'), cp = require('child_process'), assert = require('assert');
const L = require('../lib');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }; const eq = (a, b, m) => { assert.strictEqual(a, b, m); n++; };

const files = process.argv.slice(2);
if (!files.length) files.push(path.join(__dirname, '..', '..', '..', '..', 'firestore.rules'));
const shellStrip = f => cp.execSync("grep -v '^\\s*//' \"$F\" | sed 's/^[ \\t]*//' | grep -v '^$' || true", { env: Object.assign({}, process.env, { F: f }), encoding: 'buffer', maxBuffer: 1 << 26, shell: '/bin/bash' });

// 1. crudeStrip equals the protocol's shell pipeline, byte for byte, on every real file and on awkward synthetic ones
const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'rp-'));
const synth = ['', 'a', 'a\n', '\n\n', '  // c\n\t x\n', 'x // tail comment stays\n', '\t \t// tabs\n   \n  y  \n', 'crlf\r\n  // c\r\n\r\nz\r\n', ' \t\n//\n/ /not\n', 'last line no newline\n  indented'];
synth.forEach((s, i) => { const f = path.join(tmp, 's' + i); fs.writeFileSync(f, s); files.push(f); });
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  const js = L.crudeStrip(src), sh = shellStrip(f).toString('utf8');
  eq(L.md5(js), L.md5(sh), 'strip differs from the shell pipeline: ' + f);
  eq(L.crudeStrip(js), js, 'strip is not idempotent: ' + f);
}

// 2. md5 / bytes of known texts
eq(L.md5(''), 'd41d8cd98f00b204e9800998ecf8427e'); eq(L.md5('hello\n'), 'b1946ac92492d2347c6235b4d2611184'); eq(L.bytes('é'), 2);

// 3. block list: nesting, wildcard normalisation, strings and one-liners
const R = ["rules_version = '2';", 'service cloud.firestore {', 'match /databases/{database}/documents {', 'function f(x) { return x.matches(\'^[a-z]{3}$\') && {\'a\': 1}.a == 1; }',
  'match /pos/{id} {', 'allow read: if f("}{");', 'match /lines/{lineId} { allow read: if true; }', 'match /deep/{rest=**} {', 'allow write: if false;', '}', '}',
  'match /users/{uid} {', 'allow get: if request.auth.uid == uid;', '}', '}', '}', ''].join('\n');
const b = L.matchBlocks(R);
eq(b.finalDepth, 0);
assert.deepStrictEqual(b.blocks.map(x => x.path), ['/databases/{*}/documents', '/databases/{*}/documents/pos/{*}', '/databases/{*}/documents/pos/{*}/lines/{*}', '/databases/{*}/documents/pos/{*}/deep/{**}', '/databases/{*}/documents/users/{*}']); n++;
const renamed = R.replace('/users/{uid}', '/users/{userId}').replace('== uid', '== userId');
eq(L.compareBlocks(R, renamed, []).missing.length, 0, 'a renamed wildcard is not a removed block');
const cut = R.replace('match /users/{uid} {\nallow get: if request.auth.uid == uid;\n}\n', '');
assert.deepStrictEqual(L.compareBlocks(R, cut, []).missing, ['/databases/{*}/documents/users/{*}']); n++;
eq(L.compareBlocks(R, cut, ['/databases/{*}/documents/users/{*}']).missing.length, 0); eq(L.compareBlocks(R, cut, ['ALL']).waived.length, 1);
eq(L.compareBlocks(R, cut, ['/databases/{database}/documents/users/{uid}']).missing.length, 0, 'raw path accepted as a waiver');
assert.deepStrictEqual(L.compareBlocks(cut, R, []).added, ['/databases/{*}/documents/users/{*}']); n++;
const moved = R.replace('match /lines/{lineId} { allow read: if true; }\n', '').replace('match /users/{uid} {', 'match /lines/{lineId} { allow read: if true; }\nmatch /users/{uid} {');
assert.deepStrictEqual(L.compareBlocks(R, moved, []).missing, ['/databases/{*}/documents/pos/{*}/lines/{*}'], 'a block moved to another parent is a different path'); n++;

// 4. real files: every file parses balanced; a live/candidate pair compares as a superset
for (const f of files.filter(x => /\.rules$/.test(x))) {
  const t = L.crudeStrip(fs.readFileSync(f, 'utf8')), m = L.matchBlocks(t);
  eq(m.finalDepth, 0, 'unbalanced: ' + f); ok(m.blocks.length > 50, 'few blocks in ' + f);
  eq(m.blocks.length, (t.match(/^match\s/gm) || []).length, 'block count equals the count of match lines: ' + f);
  eq(L.sanity(t).errors.length, 0, 'sanity errors on a real file: ' + L.sanity(t).errors.join(';'));
  console.log('  ' + path.basename(f) + ': ' + m.blocks.length + ' match blocks, stripped md5 ' + L.md5(t) + ', ' + L.bytes(t) + ' B');
}
if (process.env.LIVE_FILE && process.env.CAND_FILE) {
  const live = fs.readFileSync(process.env.LIVE_FILE, 'utf8'), cand = L.crudeStrip(fs.readFileSync(process.env.CAND_FILE, 'utf8'));
  const c = L.compareBlocks(live, cand, []);
  eq(c.missing.length, 0, 'candidate lacks live blocks: ' + c.missing.join(','));
  // remove one real block from the candidate: it must be reported, by its full path
  const lines = cand.split('\n'); const blocks = L.matchBlocks(cand).blocks; const victim = blocks[Math.floor(blocks.length / 2)];
  let depth = 0, end = -1; for (let i = victim.line - 1; i < lines.length; i++) { for (const ch of L.codeOnly(lines[i])) { if (ch === '{') depth++; else if (ch === '}') depth--; } if (depth === 0) { end = i; break; } }
  const without = lines.slice(0, victim.line - 1).concat(lines.slice(end + 1)).join('\n');
  const c2 = L.compareBlocks(live, without, []);
  ok(c2.missing.indexOf(victim.path) >= 0, 'removed block ' + victim.path + ' was not reported'); ok(c2.balanced);
  console.log('  pair: live ' + c.liveCount + ' blocks, candidate ' + c.candCount + ', added ' + c.added.length + ', missing 0; removing `' + victim.path + '` is reported (' + c2.missing.length + ' missing)');
}

// 5. sanity
ok(L.sanity('').errors.length > 0); ok(L.sanity("rules_version = '2';\r\nservice cloud.firestore {\r\n}\r\n").errors.some(e => /CR/.test(e)));
ok(L.sanity("rules_version = '2';\nservice cloud.firestore {\nmatch /databases/{d}/documents {\nmatch /{document=**} {\nallow read, write: if true;\n}\n}\n}\n").errors.some(e => /public/.test(e)));
ok(L.sanity("rules_version = '2';\nservice cloud.firestore {\nmatch /a/{b} {\n").errors.some(e => /unbalanced/.test(e)));

// 6. API error classes, with the size refusal in the wordings seen so far
const S = 'Total size of compiled executables must be smaller than 256000 bytes';
eq(L.classifyApiError(400, JSON.stringify({ error: { code: 400, message: S, status: 'INVALID_ARGUMENT' } })).code, 'SIZE_CAP');
eq(L.classifyApiError(400, S + ', but was 256960 bytes').compiledBytes, 256960); eq(L.classifyApiError(400, S).compiledBytes, null);
eq(L.classifyApiError(403, 'x').code, 'AUTH'); eq(L.classifyApiError(400, 'syntax').code, 'REJECTED'); eq(L.classifyApiError(500, 'x').code, 'API_ERROR'); eq(L.classifyApiError(400, S).exit, 14);

// 7. ledger row + rollback name
const d = new Date('2026-12-20T14:43:51.123Z');
eq(L.ledgerRow({ releasedAt: d, who: "Ammar's Claude", md5: '9c24dd5c6b95a706da7cd5ac7b405ef3', bytes: 143733, what: 'leave rules | v2\n', rollbackFile: 'R.rules' }), "| 2026-12-20 14:43:51 | Ammar's Claude | 9c24dd5c6b95a706da7cd5ac7b405ef3 | 143,733 | leave rules / v2 | R.rules |");
eq(L.rollbackName(d, '9c24dd5c6b95a706da7cd5ac7b405ef3'), 'ROLLBACK-live-20261220-1443utc-9c24dd5c.rules');

console.log('rules-publish unit: all ' + n + ' assertions passed');
