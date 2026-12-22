/* signup-ui (Dec 2026): the pure half of the sign-up and activate screens in js/auth.js
   (code normaliser, phone normaliser, strength rules), held to the server's own helpers,
   plus the markup the screens depend on. No DOM. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const { suite } = require('./harness');
const core = require('../netlify/lib/signup-core.js');
const { checkNewPassword } = require('../netlify/lib/password-policy.js');
const J2 = JSON.stringify;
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
  // rules = [12 characters, 3 of 4 types, not too common, no name or username]
  const e0 = authPwEval('');
  s.eq('empty: score 0, no rule met', e0.score + ':' + e0.rules.join(), '0:false,false,false,false');
  const e1 = authPwEval('short1!');
  s.eq('short: rule 1 false, label Too short', e1.rules[0] + ':' + e1.label, 'false:Too short');
  const bad = authPwEval('password12345');
  s.ok('a common password fails rule 3', bad.rules[2] === false && bad.score === 1);
  s.ok('the company name fails rule 4', authPwEval('MyGroovyPass#2026x').rules[3] === false);
  s.ok('a server-forced bad flag fails rule 4', authPwEval('Tr1cky-Horse-Battery', true).rules[3] === false);
  const good = authPwEval('Tr1cky-Horse-Battery');
  s.ok('a long mixed password meets all four and scores 4', good.rules.every(Boolean) && good.score === 4);
  const mid = authPwEval('abcdkxpqzwrt');
  s.ok('a 12 letter password scores Weak: it fails the 3 of 4 types rule only', mid.score === 1 && mid.rules[0] && !mid.rules[1] && mid.rules[2] && mid.rules[3]);
  s.ok('lower + digit + symbol meets the types rule', authPwEval('kjhgfd7sapo#').rules[1] === true);
  s.ok('lower + digit alone does not', authPwEval('kjhgfd7sapo2').rules[1] === false);
  let agree = true;
  for (const p of ['Tr1cky-Horse-Battery', 'password12345', 'qwertyuiop1234', 'aaaaaaaaaaaa', 'Zx9#Lm2$Qp7!', 'short', 'abcdkxpqzwrt']) {
    const e = checkNewPassword(p, {});
    const common = p.length >= 12 && (e === null || /^Use at least 3 of/.test(e));
    if (authPwEval(p).rules[2] !== common) agree = false;
  }
  s.ok('rule 3 agrees with the shared policy', agree);
  s.ok('the activation checklist lists four rules, the types rule second', (read('index.html').match(/id="au-act-rules"[^]*?<\/ul>/) || [''])[0].split('<li>').length === 5 && /<li>[^]*?12 characters or more[^]*?<li>[^]*?3 of 4: capital, small, number, symbol/.test(read('index.html')));

  s.section('the sign-up switch on the login screen (hidden by default, shown only when open)');
  {
    const g0 = src.indexOf('// AUTH-GATE START'), g1 = src.indexOf('// AUTH-GATE END');
    s.ok('the gate region is delimited', g0 > 0 && g1 > g0);
    const html0 = read('index.html');
    // a tiny DOM: elements keyed by id, only the `hidden` property matters
    const ids = ['au-lnk-signup', 'au-lnk-activate', 'au-signup-form', 'au-act-form', 'au-su-closed', 'au-act-closed'];
    const mk = () => { const d = {}; ids.forEach(i => { d[i] = { hidden: new RegExp('id="' + i + '"[^>]*\\shidden').test(html0) || new RegExp('<[^>]*\\shidden[^>]*id="' + i + '"').test(html0) }; }); return d; };
    const boot = (dom) => {
      const c = { _authEl: id => dom[id] || null };
      vm.createContext(c);
      vm.runInContext(src.slice(g0, g1) + '\nthis.refresh=authSignupRefresh;this.openFrom=authSignupOpenFrom;', c);
      return c;
    };
    const resp = (status, body, bad) => async () => ({ status, json: async () => { if (bad) throw new Error('not json'); return body; } });
    const shown = d => ({ links: !d['au-lnk-signup'].hidden && !d['au-lnk-activate'].hidden, forms: !d['au-signup-form'].hidden && !d['au-act-form'].hidden, notes: !d['au-su-closed'].hidden || !d['au-act-closed'].hidden });
    let d = mk();
    s.ok('markup default: both links hidden', d['au-lnk-signup'].hidden && d['au-lnk-activate'].hidden);
    s.ok('markup default: both forms hidden, both closed notes visible', d['au-signup-form'].hidden && d['au-act-form'].hidden && !d['au-su-closed'].hidden && !d['au-act-closed'].hidden);
    let c = boot(d);
    s.ok('open:true shows the links and forms, hides the notes', (await c.refresh(resp(200, { open: true }))) === true && J2(shown(d)) === J2({ links: true, forms: true, notes: false }));
    d = mk(); c = boot(d);
    s.ok('open:false keeps everything closed', (await c.refresh(resp(200, { open: false }))) === false && J2(shown(d)) === J2({ links: false, forms: false, notes: true }));
    for (const [label, f] of [['a network failure', async () => { throw new Error('offline'); }], ['HTTP 503', resp(503, { ok: false })], ['HTTP 500 saying open', resp(500, { open: true })], ['a non-JSON reply', resp(200, null, true)], ['open as a string', resp(200, { open: 'true' })], ['open as 1', resp(200, { open: 1 })], ['an empty object', resp(200, {})], ['null', resp(200, null)]]) {
      d = mk(); c = boot(d);
      s.ok('on ' + label + ' the links stay hidden and the note shows', (await c.refresh(f)) === false && J2(shown(d)) === J2({ links: false, forms: false, notes: true }));
    }
    d = mk(); c = boot(d);
    await c.refresh(resp(200, { open: true })); await c.refresh(async () => { throw new Error('offline'); });
    s.ok('a later failure closes the screens again', J2(shown(d)) === J2({ links: false, forms: false, notes: true }));
    let asked = '';
    d = mk(); c = boot(d); await c.refresh(async (u, o) => { asked = u + ' ' + JSON.stringify(o); return { status: 200, json: async () => ({ open: false }) }; });
    s.ok('it asks the public status function with no body or credentials', asked.indexOf('/.netlify/functions/signup-status') === 0 && !/body|Authorization|credentials/.test(asked));
    s.ok('the note copy is calm', html0.split('Sign-up is not open yet. Ask HR.').length === 3);
    const shs = read('js/shared.js');
    s.ok('auth.js asks the status function when the login screen is shown (not at load) and honours #signup and #activate', /authSignupRefresh\(fetch\.bind\(window\)\)/.test(src) && !/^\s*authSignupRefresh\(fetch\.bind\(window\)\);\s*$/m.test(src) && /function authSignupOnLoginShown/.test(src) && shs.split("style.display='flex';if(typeof authSignupOnLoginShown==='function')authSignupOnLoginShown();").length === 3 && /h==='#signup'\|\|h==='#activate'/.test(src));
    s.ok('hidden links are not overridden by the link style', /#scr-login \.au-lnk\[hidden\]/.test(read('css/main.css')));
    s.ok('no em or en dash in the added copy', !/[\u2013\u2014]/.test(html0.slice(html0.indexOf('id="au-su-closed"'), html0.indexOf('id="au-su-closed"') + 400)));
  }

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
