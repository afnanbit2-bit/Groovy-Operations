/* signup-core (Dec 2026): netlify/lib/signup-core.js and password-policy.js, no Firebase.
   Also holds the lists that must agree with js/auth.js (USER_DEFS usernames, the code normaliser). */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const { suite } = require('./harness');
const core = require('../netlify/lib/signup-core.js');
const J = JSON.stringify;

module.exports = async function () {
  const s = suite('signup-core');
  const PEP = 'test-pepper-0123456789abcdef';

  s.section('generated codes');
  {
    const seen = new Set();
    let allOk = true, banned = false;
    for (let i = 0; i < 3000; i++) {
      const c = core.generateCode();
      seen.add(c);
      if (!core.CODE_RE.test(c)) allOk = false;
      if (/[01OIL]/.test(c.slice(3))) banned = true;      // 0 1 O I L never issued
      if (!/^HR-[2-9]{4}-[2-9A-HJKMNP-Z]{2}$/.test(c)) allOk = false;
    }
    s.ok('3000 codes all match HR-dddd-cc with the look-alike-free alphabet', allOk);
    s.ok('none holds 0, 1, O, I or L after the prefix', !banned);
    s.ok('they vary', seen.size > 2500, seen.size + ' distinct of 3000');
    s.eq('31 symbols in group two', core.CODE_SYMBOLS.length, 31);
    s.eq('8 digits in group one', core.CODE_DIGITS.length, 8);
    s.eq('the space is 8^4 x 31^2', Math.pow(8, 4) * Math.pow(31, 2), 3936256);
    const calls = []; const rnd = n => { calls.push(n); return 0; };
    s.eq('uses the injected CSPRNG with the right bounds, 4 + 2 draws', J([core.generateCode(rnd), calls.join()]), J(['HR-2222-22', '8,8,8,8,31,31']));
    const src = fs.readFileSync(path.join(__dirname, '..', 'netlify', 'lib', 'signup-core.js'), 'utf8');
    s.ok('the generator never uses Math.random', !/Math\.random/.test(src.replace(/\/\/[^\n]*/g, '')));
  }

  s.section('normaliser');
  {
    const N = core.normaliseCode;
    s.eq('canonical stays', N('HR-4821-7Q'), 'HR-4821-7Q');
    s.eq('lowercase, spaces', N(' hr 4821 7q '), 'HR-4821-7Q');
    s.eq('no prefix, no dashes', N('48217q'), 'HR-4821-7Q');
    s.eq('stray punctuation skipped', N('HR_4821.7q!'), 'HR-4821-7Q');
    s.eq('group two may be digits (lenient input)', N('hr-4821-71'), 'HR-4821-71');
    s.eq('incomplete is empty', N('HR-4821-7'), '');
    s.eq('too short is empty', N('HR-48'), '');
    s.eq('empty / null / number', J([N(''), N(null), N(undefined)]), J(['', '', '']));
    s.eq('extra characters after a full code are ignored', N('HR-4821-7QXYZ'), 'HR-4821-7Q');
    s.eq('idempotent', N(N('hr 4821 7q')), 'HR-4821-7Q');
    // parity with the activation screen's own normaliser (js/auth.js authNormCode), when it exists
    const auth = fs.readFileSync(path.join(__dirname, '..', 'js', 'auth.js'), 'utf8');
    const a = auth.indexOf('function authNormCode');
    if (a >= 0) {
      const b = auth.indexOf('\n}\n', a) + 3;
      const sb = {}; vm.runInNewContext(auth.slice(a, b) + ';this.f=authNormCode;', sb);
      const probes = ['HR-4821-7Q', 'hr 4821 7q', '4821 7q', 'HR48217Q', '4821', 'hr', 'HR-4821-', 'ab12cd34ef', '48 21-7q-9', 'HR-1234-ZZ'];
      s.eq('the screen builds the same text as the server for a full code', J(probes.filter(p => core.normaliseCode(p)).map(p => sb.f(p))), J(probes.filter(p => core.normaliseCode(p)).map(p => core.normaliseCode(p))));
    }
  }

  s.section('hashes');
  {
    const code = 'HR-4821-7Q', salt = core.newSalt();
    const L = core.lookupHash(code, PEP), V = core.verifyHash(code, salt, PEP);
    s.ok('lookup and verify are hex sha256', /^[0-9a-f]{64}$/.test(L) && /^[0-9a-f]{64}$/.test(V));
    s.ok('they differ from each other', L !== V);
    s.ok('a different pepper gives a different hash (keyed, not a bare sha256)', core.lookupHash(code, 'other-pepper-0123456789') !== L);
    s.ok('a different salt gives a different verify hash', core.verifyHash(code, core.newSalt(), PEP) !== V);
    s.ok('the same input is stable', core.lookupHash(code, PEP) === L && core.verifyHash(code, salt, PEP) === V);
    s.ok('safeEqualHex: equal true, unequal false, empty false', core.safeEqualHex(V, V) && !core.safeEqualHex(V, L) && !core.safeEqualHex('', ''));
    s.ok('keyHash is 40 hex and hides its input', /^[0-9a-f]{40}$/.test(core.keyHash('ip', '1.2.3.4', PEP)) && core.keyHash('ip', '1.2.3.4', PEP).indexOf('1.2.3.4') < 0);
    s.ok('keyHash separates labels', core.keyHash('ip', 'x', PEP) !== core.keyHash('person', 'x', PEP));
  }

  s.section('usernames');
  {
    const E = core.usernameError;
    s.eq('plain name ok', E('sara.khan'), '');
    s.eq('underscore and digits ok', E('ali_2'), '');
    s.eq('3 characters ok', E('abc'), '');
    s.eq('20 characters ok', E('a'.repeat(20)), '');
    s.ok('2 characters refused', E('ab') !== '');
    s.ok('21 characters refused', E('a'.repeat(21)) !== '');
    s.ok('uppercase refused (no auto format)', E('Sara') !== '');
    s.ok('space refused', E('sara khan') !== '');
    s.ok('hyphen, at sign, unicode refused', E('sara-k') !== '' && E('a@b') !== '' && E('sarah\u00e9') !== '');
    s.ok('non-string refused', E(null) !== '' && E(12345) !== '');
    s.ok('a reserved name refused', E('afnan') !== '' && E('uzaib') !== '' && E('admin') !== '');
    s.ok('a reserved name is refused whatever the case it would have had', core.RESERVED_USERNAMES.every(n => E(n) !== ''));
    const auth = fs.readFileSync(path.join(__dirname, '..', 'js', 'auth.js'), 'utf8');
    const defs = [...auth.slice(auth.indexOf('const USER_DEFS=['), auth.indexOf('];', auth.indexOf('const USER_DEFS=['))).matchAll(/\{u:'([a-z0-9._]+)'/g)].map(m => m[1]);
    s.ok('USER_DEFS was read (16 accounts)', defs.length >= 16, defs.length + ' found');
    const legacy = require('../netlify/lib/legacy-logins.js').LEGACY_LOGIN_USERNAMES;
    s.eq('legacy-logins.js lists exactly the USER_DEFS usernames (no drift)', J(legacy.slice().sort()), J(defs.slice().sort()));
    s.eq('every legacy login username is also reserved', legacy.filter(u => core.RESERVED_USERNAMES.indexOf(u) < 0).join(',') || 'none', 'none');
    s.eq('every USER_DEFS username is reserved here', defs.filter(u => core.RESERVED_USERNAMES.indexOf(u) < 0).join(',') || 'none', 'none');
  }

  s.section('fields and phone');
  {
    s.eq('name trimmed and squeezed', core.cleanName('  Sara   Khan '), 'Sara Khan');
    s.ok('name: 1 char, 81 chars, markup refused', core.cleanName('S') === null && core.cleanName('a'.repeat(81)) === null && core.cleanName('<b>x</b>') === null);
    s.eq('name 80 chars ok', core.cleanName('a'.repeat(80)).length, 80);
    s.eq('machine id 1 to 6 digits', J([core.cleanMachineId('7'), core.cleanMachineId('123456'), core.cleanMachineId('1234567'), core.cleanMachineId('12a'), core.cleanMachineId('')]), J(['7', '123456', null, null, null]));
    s.eq('cnic last 6 is exactly 6 digits', J([core.cleanCnicLast6('123456'), core.cleanCnicLast6('12345'), core.cleanCnicLast6('1234567'), core.cleanCnicLast6('12345a')]), J(['123456', null, null, null]));
    const P = core.normalisePhone;
    s.eq('03xx xxxxxxx', P('0300 1234567'), '03001234567');
    s.eq('03xx-xxxxxxx', P('0300-1234567'), '03001234567');
    s.eq('+92 3xx xxxxxxx', P('+92 300 1234567'), '03001234567');
    s.eq('92 prefix without plus', P('923001234567'), '03001234567');
    s.eq('0092', P('00923001234567'), '03001234567');
    s.eq('brackets and dots', P('(0300) 123.4567'), '03001234567');
    s.ok('landline, short, long, letters refused', P('0211234567') === null && P('030012345') === null && P('030012345678') === null && P('0300abc4567') === null);
    s.ok('non-pakistani refused', P('+14155552671') === null);
    s.ok('null and empty refused', P(null) === null && P('') === null);
  }

  s.section('matching an employee');
  {
    const emp = (id, o) => ({ id, data: Object.assign({ name: 'Sara Khan', cnic: '42101-1234567-8', phone: '0300 1234567', k40UserId: '7' }, o || {}) });
    const req = { name: 'Sara Khan', cnicLast6: '234567', mobile: '03001234567' };
    // cnic 42101-1234567-8 -> digits 4210112345678 -> last 6 = 345678
    const rq = Object.assign({}, req, { cnicLast6: '345678' });
    let f = core.matchFlags(rq, [emp('E1')], new Set());
    s.eq('full match', J(f), J({ matchedEmployeeIds: ['E1'], ambiguous: false, alreadyHasLogin: false, nameDiffers: false, phoneDiffers: false }));
    f = core.matchFlags(rq, [emp('E1', { phone: '0311 9999999' })], new Set());
    s.eq('phone differs still surfaces the employee, flagged', J([f.matchedEmployeeIds, f.phoneDiffers]), J([['E1'], true]));
    f = core.matchFlags(Object.assign({}, rq, { cnicLast6: '000000' }), [emp('E1')], new Set());
    s.eq('wrong CNIC digits: no match', J([f.matchedEmployeeIds, f.ambiguous]), J([[], false]));
    f = core.matchFlags(rq, [emp('E1', { status: 'inactive' })], new Set());
    s.eq('an inactive record is never matched', f.matchedEmployeeIds.length, 0);
    f = core.matchFlags(rq, [emp('E1'), emp('E2')], new Set());
    s.eq('two active records with the same identity: ambiguous', J([f.matchedEmployeeIds, f.ambiguous]), J([['E1', 'E2'], true]));
    f = core.matchFlags(rq, [emp('E1'), emp('E2', { status: 'inactive' })], new Set());
    s.eq('an inactive twin does not make it ambiguous', J([f.matchedEmployeeIds, f.ambiguous]), J([['E1'], false]));
    f = core.matchFlags(rq, [emp('E1')], new Set(['E1']));
    s.ok('already has a login (account)', f.alreadyHasLogin === true);
    f = core.matchFlags(rq, [emp('E1', { username: 'sara' })], new Set());
    s.ok('a pre-filled employee.username with NO account and no legacy login is NOT a login (allowed)', f.alreadyHasLogin === false);
    f = core.matchFlags(rq, [emp('E1', { username: 'uzaib' })], new Set());
    s.ok('a legacy USER_DEFS username on the employee is a login (blocked)', f.alreadyHasLogin === true);
    f = core.matchFlags(rq, [emp('E1', { username: '  Uzaib ' })], new Set());
    s.ok('the legacy check ignores case and spaces', f.alreadyHasLogin === true);
    f = core.matchFlags(rq, [emp('E1', { username: 'sara' })], new Set(['E1']));
    s.ok('a user_accounts doc blocks even with an unrelated pre-filled username', f.alreadyHasLogin === true);
    f = core.matchFlags(rq, [emp('E1', { username: 'sara' }), emp('E2', { username: 'uzaib' })], new Set());
    s.ok('with two candidates, one legacy login flags the request', f.alreadyHasLogin === true);
    s.eq('employeeHasLogin: pre-filled only', core.employeeHasLogin('E1', { username: 'sara' }, new Set()), false);
    s.eq('employeeHasLogin: no username at all', core.employeeHasLogin('E1', {}, null), false);
    s.eq('employeeHasLogin: null employee', core.employeeHasLogin('E1', null, null), false);
    s.eq('employeeHasLogin: account', core.employeeHasLogin('E1', {}, new Set(['E1'])), true);
    s.eq('employeeHasLogin: legacy', core.employeeHasLogin('E1', { username: 'afnan' }, null), true);
    f = core.matchFlags(Object.assign({}, rq, { name: 'Zeeshan Ali' }), [emp('E1')], new Set());
    s.ok('name differs', f.nameDiffers === true);
    f = core.matchFlags(Object.assign({}, rq, { name: 'khan sara' }), [emp('E1')], new Set());
    s.ok('word order does not make the name differ', f.nameDiffers === false);
    f = core.matchFlags(rq, [emp('E1', { cnic: '4210112345678', phone: '+92 300 1234567' })], new Set());
    s.ok('cnic without dashes and +92 phone still match', f.matchedEmployeeIds[0] === 'E1' && !f.phoneDiffers);
  }

  s.section('claims, roles, ip');
  {
    const c = core.buildClaims('worker', 'EMP123', 7);
    s.eq('claims', J(c), J({ role: 'worker', empId: 'EMP123', k40: '7' }));
    s.ok('claims are far under 1000 bytes', Buffer.byteLength(J(c)) < 200);
    let threw = false; try { core.buildClaims('worker', 'x'.repeat(2000), 1); } catch (_) { threw = true; }
    s.ok('an oversize claim is refused', threw);
    s.eq('role templates are real USER_DEFS roles, none privileged', Object.keys(core.ROLE_TEMPLATES).join(), 'worker,viewer,store,packing,fulfillment');
    s.ok('owner and manager are not assignable', !('owner' in core.ROLE_TEMPLATES) && !('manager' in core.ROLE_TEMPLATES));
    s.eq('default role', core.DEFAULT_ROLE, 'worker');
    const auth = fs.readFileSync(path.join(__dirname, '..', 'js', 'auth.js'), 'utf8');
    const roles = new Set([...auth.slice(auth.indexOf('const USER_DEFS=['), auth.indexOf('];', auth.indexOf('const USER_DEFS=['))).matchAll(/role:'([a-z_]+)'/g)].map(m => m[1]));
    s.eq('every template role exists in USER_DEFS', Object.keys(core.ROLE_TEMPLATES).filter(r => !roles.has(r)).join(',') || 'none', 'none');
    s.eq('ip: netlify header first', core.clientIp({ headers: { 'x-nf-client-connection-ip': '1.2.3.4', 'x-forwarded-for': '9.9.9.9' } }), '1.2.3.4');
    s.eq('ip: first forwarded', core.clientIp({ headers: { 'x-forwarded-for': '5.5.5.5, 6.6.6.6' } }), '5.5.5.5');
    s.eq('ip: none -> one shared bucket', core.clientIp({ headers: {} }), 'unknown');
  }

  s.section('48-hour codes, send-to hint, username link (17 Dec 2026)');
  {
    s.eq('a code lasts 48 hours', core.CODE_TTL_MS, 48 * 60 * 60 * 1000);
    s.eq('a phone on file is masked but for its last 4 digits', core.maskPhone('0300 1234567'), '*******4567');
    s.eq('+92 form masks the same way', core.maskPhone('+92 300 1234567'), '********4567');
    s.eq('fewer than 4 digits gives nothing', J([core.maskPhone('12'), core.maskPhone(''), core.maskPhone(null), core.maskPhone(undefined)]), J(['', '', '', '']));
    s.eq('sendToHint reads the EMPLOYEE record only', core.sendToHint({ phone: '0321 7654321', mobile: '0300 0000000' }), '*******4321');
    s.eq('no phone, or not an object: empty', J([core.sendToHint({}), core.sendToHint(null), core.sendToHint('0300 1234567')]), J(['', '', '']));
    s.ok('the hint never contains more than the last 4 digits', !/[0-9]{5}/.test(core.sendToHint({ phone: '03001234567' })));
    s.eq('username link: empty is set', J([core.usernameLink({}, 'a.b'), core.usernameLink({ username: '  ' }, 'a.b'), core.usernameLink(null, 'a.b')]), J(['set', 'set', 'set']));
    s.eq('username link: equal ignoring case and spaces is same', core.usernameLink({ username: ' A.B ' }, 'a.b'), 'same');
    s.eq('username link: a different one is a conflict', core.usernameLink({ username: 'zohaib' }, 'a.b'), 'conflict');
  }

  s.section('password policy is shared');
  {
    const pp = require('../netlify/lib/password-policy.js');
    const fn = require('fs').readFileSync(path.join(__dirname, '..', 'netlify', 'functions', 'admin-reset-password.js'), 'utf8');
    s.ok('admin-reset-password uses the shared module', /require\("\.\.\/lib\/password-policy\.js"\)/.test(fn) && !/function checkNewPassword/.test(fn));
    s.eq('11 characters refused', pp.checkNewPassword('Tq7!mRw2#xL', {}), 'Use at least 12 characters.');
    s.eq('a good one passes', pp.checkNewPassword('blue-train-ladder-42', { username: 'sara.khan', name: 'Sara Khan' }), null);
    s.ok('the username is refused inside it', pp.checkNewPassword('sarakhan-train-77', { username: 'sara.khan' }) !== null);
  }
  return s;
};
