/* tests/e2e-qc/guard.js: the refusal guard for the QC end-to-end run. Tiny, pure apart from guardPage (which only calls the page it is given).
   The run must never reach the live Firebase project (groovy-gatepass). It refuses to start unless ALL of these hold:
     1. FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST are set and point to localhost / 127.0.0.1 / ::1 (firebase emulators:exec sets them);
     2. the Firebase project id is a demo- project (nothing in a demo- project can exist live);
   and while it runs, every request the browser makes to a host that is not this machine is aborted, and one to a Firebase / Google API host
   (firestore, identitytoolkit, securetoken, *.firebaseio.com, *.firebaseapp.com, *.cloudfunctions.net, any other *.googleapis.com) FAILS the run.
   Tests: tests/e2e-guard.test.js. */
'use strict';
const LOCAL = ['localhost', '127.0.0.1', '::1', '[::1]'];
const hostOf = v => { let h = String(v || '').trim(); h = h.replace(/^[a-z]+:\/\//i, '').replace(/\/.*$/, ''); if (h[0] === '[') return h.slice(0, h.indexOf(']') + 1); return h.replace(/:\d+$/, ''); };
const isLocalHost = v => LOCAL.indexOf(hostOf(v).toLowerCase()) > -1;
const isDemoProject = id => typeof id === 'string' && /^demo-[a-z0-9][a-z0-9-]*$/.test(id);
/* -> {ok, problems[]}. env is process.env (or a stand-in); projectId the id the app and the emulator use. */
function checkStart(env, projectId) {
  const problems = [], e = env || {};
  [['FIRESTORE_EMULATOR_HOST', 'Firestore'], ['FIREBASE_AUTH_EMULATOR_HOST', 'Auth']].forEach(([k, label]) => {
    const v = e[k];
    if (typeof v !== 'string' || !v.trim()) problems.push(k + ' is not set. The ' + label + ' emulator must be running and this script started by it (node tests/e2e-qc/launch.js).');
    else if (!isLocalHost(v)) problems.push(k + '=' + v + ' is not localhost / 127.0.0.1. Refusing: that could be a real service.');
  });
  if (!isDemoProject(projectId)) problems.push('Firebase project id ' + JSON.stringify(projectId) + ' is not a demo- project id. Refusing.');
  return { ok: problems.length === 0, problems };
}
/* 'local' (this machine) | 'live' (a Firebase / Google API host) | 'external' (any other host) */
function classifyUrl(url) {
  let h = '';
  try { h = new URL(String(url)).hostname.toLowerCase(); } catch (e) { return /^(data|blob|about):/i.test(String(url)) ? 'local' : 'external'; }
  if (h === '' || LOCAL.indexOf(h) > -1 || LOCAL.indexOf('[' + h + ']') > -1) return 'local';
  if (/(^|\.)googleapis\.com$/.test(h) || /(^|\.)firebaseio\.com$/.test(h) || /(^|\.)firebaseapp\.com$/.test(h) || /(^|\.)cloudfunctions\.net$/.test(h) || /(^|\.)firebasestorage\.app$/.test(h) || /(^|\.)web\.app$/.test(h)) return 'live';
  return 'external';
}
/* Installs the guard on a Playwright page (or context): aborts everything that is not local; remembers live hits. -> {violations[], blocked[]} */
async function guardPage(page) {
  const state = { violations: [], blocked: [] };
  await page.route('**/*', route => {
    const url = route.request().url(), c = classifyUrl(url);
    if (c === 'local') return route.continue();
    (c === 'live' ? state.violations : state.blocked).push(url);
    return route.abort('blockedbyclient');
  });
  return state;
}
module.exports = { checkStart, classifyUrl, isLocalHost, isDemoProject, guardPage };
