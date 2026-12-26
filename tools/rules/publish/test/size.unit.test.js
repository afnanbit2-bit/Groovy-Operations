'use strict';
/* node tools/rules/publish/test/size.unit.test.js : the compiled-size count (tools/rules/csize.js) against Google's own figures.
   1. a small text with every kind of expression: 1,791 B, measured with Google's compiler (tools/rules/CompiledSize.java).
   2. the three texts Google REFUSED with a figure, and the live texts it accepted. They come from git (branch rules-live-log, commit 225483f);
      a checkout that does not have them skips that part and says so. */
const assert = require('assert'), fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process');
const P = require('../patch'), L = require('../lib'), S = require('../../csize');
let n = 0; const eq = (a, b, m) => { n++; assert.strictEqual(a, b, m); };
const size = t => P.compiledSize(t).bytes;

const SMALL = String.raw`rules_version = '2';
service cloud.firestore {
match /databases/{database}/documents {
function f(a, b) { let x = a.b; let y = 5; return x == y && !a.g('q') || b[0] is string && b[0:2] != -1; }
match /c/{id} {
function near(v) { return math.abs(v - request.time.toMillis()) <= 300000; }
allow read, write: if f(1, 2.5) || get(/databases/$(database)/documents/c/$(id)).data.v in ['a', true, null];
allow delete;
match /sub/{d} { allow get: if near(1766700000000) && (id == 'x' && (d == "y" || d != 'z')); allow list: if exists(/databases/$(database)/documents/c/$(id)) && {'a': 1, 'b': [1, 2]}.a < 2; }
}
match /d/{r=**} { allow get: if (r[0] == {'a': 1}.a) && duration.value(1,'m') < request.time - timestamp.date(2026,1,1) ? true : resource.data.x is int; }
match /e/{r} { allow create, update: if request.resource.data.s.matches('^[0-9]{4}-\\d\\.[a-z]+\'s$') && request.resource.data.keys().hasOnly(['été','b']) && 7 % 3 * 2 / 1 + 1 > 0; }
}
}
`;
eq(size(SMALL), 1791, 'the small text');
eq(size(SMALL.replace("allow delete;", "allow delete: if true;")), 1791, 'no condition is the condition true');
eq(P.compiledSize('match /a {').bytes, null, 'an unreadable text gives no figure'); eq(S.CAP, L.SIZE_CAP);

const git = a => { const r = cp.spawnSync('git', a, { cwd: __dirname, encoding: 'utf8', maxBuffer: 1 << 26 }); return r.status === 0 ? r.stdout : null; };
const log = f => git(['show', 'origin/rules-live-log:' + f]);
let seen = 0; const known = (what, text, md5, want) => { if (text === null) return console.log('  skipped, not in this checkout: ' + what); text = L.crudeStrip(text); eq(L.md5(text), md5, what + ' md5'); eq(size(text), want, what); seen++; };
// refused by Google, with the figure Google printed
known('refused 26 Dec 2026, 257,904 B', log('runs/20261226-1013utc-afnan-stdcosts/candidate.stripped.rules'), 'd99c2a8ac917c4e4a0f1432570b9c7a0', 257904);
known('refused 19 Dec 2026, 272,411 B', git(['show', '225483f:firestore.rules']), 'd202a683208a043a147d25418c7c6fee', 272411);
const at = "&& n.remainingBalance == 0 && n.completedAt is int)", was = log('live/ROLLBACK-live-20261222-0901utc-9c24dd5c.rules');
known('refused 21 Dec 2026, 256,960 B', was && was.replace(at + ');', at + `
|| (d.status == 'pending' && n.status == 'active' && lnCalcCore(n) && n.approvedAt is int && n.approvedByU == pbuyUser()
&& n.get('requestedBy', null) == d.get('requestedBy', null) && n.get('override', null) == null)
|| (n.get('editedBy', '') == pbuyUser() && d.status == n.status
&& ((d.status in ['pending','active','paused'] && k.hasOnly(['reason','notes','requestNote','editedAt','editedBy','editedByName']))
|| (d.status == 'pending' && lnCalcCore(n) && k.hasOnly(['reason','requestNote','eligibility','calcInstallment','calcMonths','gradeAtApproval','principal','interestAmount','totalAmount','monthlyDeduction','totalMonths','basisAmount','basisKind','remainingBalance','editedAt','editedBy','editedByName'])))));`), '707c67398bfd10891b2da43505744102', 256960);
// accepted by Google (no figure was printed: these only show that nothing over the cap was ever accepted)
known('live 9c24dd5c', was, '9c24dd5c6b95a706da7cd5ac7b405ef3', 255716);
known('live dc0c49a2', log('live/ROLLBACK-live-20261226-1042utc-dc0c49a2.rules'), 'dc0c49a2d5e89701cbd95558e6e0085c', 255762);
known('live 756be312', log('runs/20261226-1248utc-afnan-stdcosts2/candidate.stripped.rules'), '756be312ff781392d56a98202db1b0c7', 252075);

console.log('rules-publish size unit: all ' + n + ' assertions passed (' + seen + ' of 6 real texts checked)');
