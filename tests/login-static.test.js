/* login-static (18 Dec 2026): the login screen must paint from the static HTML, without waiting on Firebase
   or any other network call. Regression for the black screen on a slow or blocked network: #scr-login was
   display:none until onAuthStateChanged (js/shared.js) fired, which needs ~90 scripts and four modules from
   www.gstatic.com. The inline STATIC LOGIN script in index.html marks <html> unless a kept session exists. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const { suite } = require('./harness');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

function runInline(html, ls, ss) {
  const m = html.match(/<script>\s*\(function\(\)\{\s*var d=document\.documentElement,kept=false;[\s\S]*?<\/script>/);
  if (!m) return null;
  const code = m[0].replace(/^<script>/, '').replace(/<\/script>$/, '');
  const cls = new Set(), timers = [];
  const el = { style: { display: '' }, hidden: false };
  const ctx = {
    document: { documentElement: { classList: { add: c => cls.add(c) } }, getElementById: id => (id === 'scr-login' ? el : id === 'scr-lock' ? { hidden: true } : null) },
    localStorage: { getItem: k => (k in ls ? ls[k] : null) },
    sessionStorage: { getItem: k => (k in ss ? ss[k] : null) },
    setTimeout: (fn, ms) => timers.push({ fn, ms })
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  return { cls, timers, el };
}

module.exports = async function () {
  const s = suite('login-static');
  const html = read('index.html'), css = read('css/main.css'), auth = read('js/auth.js');

  s.section('markup: the login is real HTML, not built by script');
  const login = html.slice(html.indexOf('<div id="scr-login"'), html.indexOf('<div class="login-sheet"'));
  s.ok('#scr-login has no hidden attribute and no inline display:none', !/<div id="scr-login"[^>]*(\shidden|display:\s*none)/.test(html));
  s.ok('the sign-in section is not hidden by default', !/<section[^>]*id="au-signin"[^>]*\shidden/.test(login));
  s.ok('the sign-in form is inside it', /id="login-form"/.test(login) && /id="l-user"/.test(login) && /id="l-pass"/.test(login) && /id="login-btn"/.test(login));
  s.ok('sign-up links stay hidden until the status says open (SIGNUP_ENABLED stays off)',
    /id="au-lnk-signup"[^>]*\shidden/.test(login) && /id="au-lnk-activate"[^>]*\shidden/.test(login));
  s.ok('sign-up and activate screens stay hidden', /id="au-signup"[^>]*\shidden/.test(login) && /id="au-activate"[^>]*\shidden/.test(login));

  s.section('css: a static-login class shows it; the app start still hides it');
  s.ok('html.gv-static-login #scr-login is display:flex', /html\.gv-static-login #scr-login\{display:flex\}/.test(css));
  s.ok('the default #scr-login rule is unchanged (display:none)', /#scr-login\{display:none;position:fixed;/.test(css));
  s.ok('startApp hides it with an inline style (beats the class)', /async function startApp\(\)\{[^]*?getElementById\('scr-login'\)\.style\.display='none'/.test(auth));

  s.section('the inline script runs before any external script and needs none of them');
  const iStatic = html.indexOf('var d=document.documentElement,kept=false;');
  const firstExternal = html.search(/<link rel="stylesheet" href="\/css\/main\.css|<script src=/);
  s.ok('it exists and precedes main.css and every script src', iStatic > 0 && iStatic < firstExternal);
  s.ok('it does not reference Firebase, fetch or any global from /js', !/firebase|fetch\(|startApp|onAuthStateChanged/.test(html.slice(iStatic, html.indexOf('</script>', iStatic))));

  s.section('behaviour of the inline script');
  let r = runInline(html, {}, {});
  s.ok('fresh browser (incognito): login class added at once', r && r.cls.has('gv-static-login'));
  r = runInline(html, { 'groovy_remembered_user': 'ammar', 'groovy-keep-signed-in': '1' }, {});
  s.ok('kept session: NOT shown at once (old behaviour, no flash before the app)', r && !r.cls.has('gv-static-login'));
  r = runInline(html, { 'groovy_remembered_user': 'ammar', 'groovy-keep-signed-in': '0' }, {});
  s.ok('remembered user but keep=0: shown at once', r && r.cls.has('gv-static-login'));
  r = runInline(html, {}, { u: 'ammar' });
  s.ok('same-tab reload of a signed-in tab: not shown at once', r && !r.cls.has('gv-static-login'));
  r = runInline(html, { 'groovy_remembered_user': 'ammar', 'groovy-keep-signed-in': '1' }, {});
  s.ok('watchdog timer of 12 s exists for the kept case', r && r.timers.length === 1 && r.timers[0].ms === 12000);
  r.timers[0].fn();
  s.ok('after 12 s with nothing shown the login class is added', r.cls.has('gv-static-login'));
  r = runInline(html, { 'groovy_remembered_user': 'ammar', 'groovy-keep-signed-in': '1' }, {});
  r.el.style.display = 'none'; r.timers[0].fn();
  s.ok('watchdog does nothing once startApp has hidden the login', !r.cls.has('gv-static-login'));

  s.section('signing in before Firebase has loaded says so instead of failing silently');
  s.ok('doLogin guards on the Firebase globals before touching them',
    /window\.doLogin=async function\(\)\{[^]*?typeof signInWithEmailAndPassword!=='function'\|\|typeof auth==='undefined'\)\{showToast\([^)]*\);return;\}[^]*?_loginBusy\(btn,true\)/.test(auth));
  return s;
};
