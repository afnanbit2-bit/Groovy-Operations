/* signup-ui (Dec 2026): the pure half of the sign-up and activate screens in js/auth.js
   (code normaliser, phone normaliser, strength rules), held to the server's own helpers,
   plus the markup the screens depend on. No DOM. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const { suite } = require('./harness');
const core = require('../netlify/lib/signup-core.js');
const { checkNewPassword } = require('../netlify/lib/password-policy.js');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

module.exports = async function () {
  const s = suite('signup-ui');
  const src = read('js/auth.js');
  const a = src.indexOf('// AUTH-PURE START'), b = src.indexOf('// AUTH-PURE END');
  s.ok('the pure region is delimited', a > 0 && b > a);
  const ctx = { authCheckNewPassword: checkNewPassword };
  vm.createContext(ctx);
  const labels = (src.match(/const _AUTH_PW_LABELS=[^;]+;/) || [''])[0];
  vm.runInContext(labels + '\n' + src.slice(a, b) + '\nthis.authNormCode=authNormCode;this.authNormPhone=authNormPhone;this.authPwEval=authPwEval;', ctx);
  const { authNormCode, authNormPhone, authPwEval } = ctx;

  s.section('code normaliser');
  const cases = ['HR-2345-AB', 'hr 2345 ab', 'hr2345ab', '  HR-2345-AB  ', '2345ab', 'HR-23', 'HR-2345-', 'HR-2345-A', 'hr-2345-a7b', '', null, 'zzzz', 'HR-2345-AB-99', 'H R 2 3 4 5 A B'];
  for (const c of cases) {
    const m = authNormCode(c), full = /^HR-[0-9]{4}-[A-Z0-9]{2}$/.test(m);
    s.ok('server and screen agree on ' + JSON.stringify(c), full ? core.normaliseCode(c) === m : core.normaliseCode(c) === '');
  }
  for (const c of ['HR-2345-AB', 'hr 2345 ab', 'hr2345ab', ' 2345ab ', 'H R 2 3 4 5 A B'])
    s.eq('complete code "' + c + '" matches the server', authNormCode(c), core.normaliseCode(c));
  s.eq('empty input gives empty', authNormCode(''), '');
  s.eq('null gives empty', authNormCode(null), '');
  s.eq('partial digits are shaped as typed', authNormCode('hr23'), 'HR-23');
  s.eq('four digits do not grow a dash until a symbol follows', authNormCode('2345'), 'HR-2345');
  s.eq('a fifth digit is the second group', authNormCode('23456'), 'HR-2345-6');

  s.section('phone normaliser parity');
  for (const p of ['0300 1234567', '+92 300 1234567', '923001234567', '0092-300-1234567', '03001234567', '12345', 'abc', '04001234567'])
    s.eq('phone ' + JSON.stringify(p), authNormPhone(p), core.normalisePhone(p) || '');

  s.section('strength rules');
  const e0 = authPwEval('');
  s.eq('empty: score 0, no rule met', e0.score + ':' + e0.rules.join(), '0:false,false,false');
  const e1 = authPwEval('short1!');
  s.eq('short: rule 1 false, label Too short', e1.rules[0] + ':' + e1.label, 'false:Too short');
  const bad = authPwEval('password12345');
  s.ok('a common password fails rule 2', bad.rules[1] === false && bad.score === 1);
  s.ok('the company name fails rule 3', authPwEval('MyGroovyPass#2026x').rules[2] === false);
  s.ok('a server-forced bad flag fails rule 3', authPwEval('Tr1cky-Horse-Battery', true).rules[2] === false);
  const good = authPwEval('Tr1cky-Horse-Battery');
  s.ok('a long mixed password meets all three and scores 4', good.rules.every(Boolean) && good.score === 4);
  const mid = authPwEval('abcdkxpqzwrt');
  s.ok('a 12 letter password scores Okay at most', mid.score <= 2 && mid.rules[0]);
  let agree = true;
  for (const p of ['Tr1cky-Horse-Battery', 'password12345', 'qwertyuiop1234', 'aaaaaaaaaaaa', 'Zx9#Lm2$Qp7!', 'short'])
    if (authPwEval(p).rules[1] !== (p.length >= 12 && checkNewPassword(p, {}) === null)) agree = false;
  s.ok('rule 2 agrees with the shared policy', agree);

  s.section('markup and copy');
  const html = read('index.html');
  for (const id of ['au-signin', 'au-signup', 'au-activate', 'l-user', 'l-pass', 'login-btn', 'login-form', 'au-su-name', 'au-su-machine', 'au-su-cnic', 'au-su-mobile', 'au-su-btn', 'au-act-code', 'au-act-pass', 'au-act-btn', 'login-finger'])
    s.ok('index.html keeps id ' + id, html.indexOf('id="' + id + '"') > 0);
  s.ok('the helper line is present', html.indexOf('HR will review your request &amp; provide you a code for the next step.') > 0 || html.indexOf('HR will review your request & provide you a code for the next step.') > 0);
  const scr = html.slice(html.indexOf('id="scr-login"'), html.indexOf('<!-- ══ APP LOCK'));
  const own = scr.slice(0, scr.indexOf('class="login-sheet')); // the forgot sheet is older copy, kept verbatim
  const visible = own.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ');
  s.ok('no em or en dash in the login copy', !/[\u2013\u2014]/.test(visible));
  s.ok('no script src added to the login markup', !/<script/.test(scr));
  const sw = read('sw.js');
  s.ok('Inter and the tile are precached', sw.indexOf('inter-latin-wght-normal-5.3.2.woff2') > 0 && sw.indexOf('auth-tile-192.png') > 0);
  s.ok('the font licence ships beside it', fs.existsSync(path.join(__dirname, '..', 'assets/fonts/Inter-OFL-1.1.txt')));
  return s;
};
