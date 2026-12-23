#!/usr/bin/env node
/* ─────────────────────────────────────────────────────────────────────────
   tools/signup-test/live-test.js  (17 Dec 2026)

   ONE-COMMAND live test of employee sign-up, for AMMAR to run himself AFTER he has
   published the rules and the Netlify deploy is live (FIREBASE_SERVICE_ACCOUNT set).
   Nothing in this repo runs it for him. Written and verified only against the
   emulators and in-memory stubs (--self-test); NEVER run against production by the
   agent that wrote it.

   What it does, in order (each step is skipped when the state file says it is done):
     1. POST signup-request with name 'ZZ TEST WORKER (delete me)' and the machine id,
        CNIC last 6 and mobile of a REAL, ACTIVE employee that Ammar chooses (matching
        needs real data). Default: his own record or an existing active employee.
     2. PAUSE for approval (HR approve screen is not wired yet, so: signup-admin).
        With OWNER_ID_TOKEN in the environment and --auto-approve the script does the
        list + approve itself and keeps the code in memory. Otherwise it prints the exact
        curl commands and asks for the activation code on stdin (hidden), or reads
        ACTIVATION_CODE from the environment.
     3. POST signup-activate with the code and a generated password.
     4. Sign in with the Firebase Auth REST API as <username>@groovy.op (the public web
        API key is read from index.html; it is a public client key, not a secret).
     5. Verify what the new worker account can and cannot read (own employee ok, another
        employee denied, whole employees / payslips / signup_requests lists denied, own
        user_accounts ok, other accounts denied).
   Then, separately:  cleanup  (Admin SDK; dry run by default).

   THE SWITCH MUST BE ON. Sign-up is OFF by default: signup-request and signup-activate answer HTTP 503
   "Sign-up is not open yet." unless the Netlify variable SIGNUP_ENABLED is 1 (or true) and the site was redeployed.
   Turn it on for this test (docs/auth/netlify-setup.md section 6); this script prints a clear message on a 503.
   (signup-admin works regardless of the switch.) The self-test sets SIGNUP_ENABLED itself, in-process only.

   Usage:
     node tools/signup-test/live-test.js run     --machine-id 123 --cnic-last6 123456 --mobile 03001234567 \
            [--base-url https://groovyoperations.netlify.app] [--username zz.test.4821] \
            [--other-employee-id <another employee doc id>] [--auto-approve] [--fresh]
     node tools/signup-test/live-test.js cleanup --project groovy-gatepass                       (dry run)
     node tools/signup-test/live-test.js cleanup --project groovy-gatepass --apply --confirm-project=groovy-gatepass
     node tools/signup-test/live-test.js --self-test

   Environment (never printed):
     OWNER_ID_TOKEN      Ammar's ID token (browser console: await auth.currentUser.getIdToken()), only for
                         --auto-approve. NEVER paste it into chat.
     ACTIVATION_CODE     the code, instead of the hidden prompt.
     SIGNUP_TEST_MACHINE_ID / SIGNUP_TEST_CNIC6 / SIGNUP_TEST_MOBILE   instead of flags (keeps them out of shell history).
     SIGNUP_TEST_PASSWORD  fixed password for the test account (default: random, kept in the 0600 state file).
     GOOGLE_APPLICATION_CREDENTIALS  service account file path, for cleanup only.

   State file (default ~/.groovy-signup-live-test/state.json, mode 0600, outside the repo): the tag, the test
   username, the request id, the step marks and the throwaway password. It never holds the code, the owner token,
   the CNIC or the mobile. Everything the script prints passes through a redactor that replaces every secret it knows.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { hrmFirestore, HRM_COLLECTIONS, HRM_DB_ID } = require('../../netlify/lib/hrm-firestore.js');

const REPO = path.join(__dirname, '..', '..');
const MARKER_NAME = 'ZZ TEST WORKER (delete me)';
const USERNAME_PREFIX = 'zz.test.';
const DEFAULT_BASE = 'https://groovyoperations.netlify.app';
const FN = '/.netlify/functions/';
const TEST_EMAIL_RE = /^zz\.test\.[a-z0-9._]*@groovy\.op$/;

// ── small helpers ────────────────────────────────────────────────────────
function parseArgs(argv) {
  const flags = {}, pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.slice(0, 2) !== '--') { pos.push(a); continue; }
    const eq = a.indexOf('=');
    if (eq > 0) { flags[a.slice(2, eq)] = a.slice(eq + 1); continue; }
    const k = a.slice(2), nx = argv[i + 1];
    if (nx !== undefined && nx.slice(0, 2) !== '--') { flags[k] = nx; i++; } else flags[k] = true;
  }
  let cmd = pos[0] || 'run';
  if (flags['self-test']) cmd = 'self-test';
  else if (flags.cleanup) cmd = 'cleanup';
  return { cmd, flags };
}

function readPublicConfig(indexPath) {
  const html = fs.readFileSync(indexPath || path.join(REPO, 'index.html'), 'utf8');
  const k = /apiKey:'(AIza[0-9A-Za-z_-]+)'/.exec(html);
  const p = /projectId:'([a-z0-9-]+)'/.exec(html);
  if (!k || !p) throw new Error('could not read the public web config from index.html');
  return { apiKey: k[1], projectId: p[1] };
}

function jwtClaims(token) {
  try { return JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8')); } catch (_) { return {}; }
}

function makeCtx(o) {
  const secrets = new Set();
  const redact = s => { let t = String(s); secrets.forEach(x => { if (x && x.length >= 4) t = t.split(x).join('***'); }); return t; };
  const lines = [];
  return {
    lines, secrets,
    log: l => { const r = redact(l); lines.push(r); if (!o.quiet) console.log(r); },
    secret: v => { if (v) secrets.add(String(v)); return v; },
    redact,
    fetch: o.fetch || globalThis.fetch,
    env: o.env || process.env,
    prompt: o.prompt || promptHidden,
    admin: o.admin || null,
    now: o.now || Date.now
  };
}

function promptHidden(q) {
  return new Promise(resolve => {
    const stdin = process.stdin, out = process.stderr;
    out.write(q);
    if (!stdin.isTTY) {
      let buf = '';
      stdin.setEncoding('utf8');
      stdin.once('data', d => { buf = String(d).split(/\r?\n/)[0]; resolve(buf); });
      stdin.once('end', () => resolve(buf));
      stdin.resume();
      return;
    }
    let val = '';
    stdin.setRawMode(true); stdin.resume(); stdin.setEncoding('utf8');
    const on = ch => {
      for (const c of ch) {
        if (c === '\r' || c === '\n' || c === '\u0004') { stdin.setRawMode(false); stdin.pause(); stdin.removeListener('data', on); out.write('\n'); return resolve(val); }
        if (c === '\u0003') { stdin.setRawMode(false); out.write('\n'); process.exit(130); }
        if (c === '\u007f' || c === '\b') val = val.slice(0, -1); else val += c;
      }
    };
    stdin.on('data', on);
  });
}

// ── state file ───────────────────────────────────────────────────────────
const defaultStateFile = () => path.join(os.homedir(), '.groovy-signup-live-test', 'state.json');
function loadState(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return null; } }
function saveState(file, st) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, JSON.stringify(st, null, 2), { mode: 0o600 });
}

function newPassword(username) {
  const { checkNewPassword } = require('../../netlify/lib/password-policy.js');
  for (let i = 0; i < 20; i++) {
    const p = crypto.randomBytes(18).toString('base64url');
    if (!checkNewPassword(p, { username, name: MARKER_NAME })) return p;
  }
  throw new Error('could not generate a password that passes the policy');
}

// ── HTTP ─────────────────────────────────────────────────────────────────
async function callFn(ctx, base, name, body) {
  const res = await ctx.fetch(base.replace(/\/+$/, '') + FN + name, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  let j = {};
  try { j = JSON.parse(await res.text()); } catch (_) {}
  return { status: res.status, body: j };
}

function endpoints(ctx, cfg) {
  const e = ctx.env;
  const ah = e.FIREBASE_AUTH_EMULATOR_HOST, fh = e.FIRESTORE_EMULATOR_HOST;
  return {
    emulator: !!(ah && fh),
    signIn: ah ? `http://${ah}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${cfg.apiKey}`
               : `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${cfg.apiKey}`,
    docs: fh ? `http://${fh}/v1/projects/${cfg.projectId}/databases/(default)/documents`
             : `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents`,
    // The HRM database (second-database plan): employees, payslips ... are read here when HRM_DB=1.
    hrmDocs: fh ? `http://${fh}/v1/projects/${cfg.projectId}/databases/${HRM_DB_ID}/documents`
                : `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${HRM_DB_ID}/documents`
  };
}

async function fsRest(ctx, ep, idToken, method, tail, body) {
  const res = await ctx.fetch(ep.docs + tail, {
    method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + idToken },
    body: body ? JSON.stringify(body) : undefined
  });
  let j = null;
  try { j = JSON.parse(await res.text()); } catch (_) {}
  const status = res.status;
  const st = (j && (j.error && j.error.status || (Array.isArray(j) && j[0] && j[0].error && j[0].error.status))) || '';
  return { status, errStatus: st, empty: Array.isArray(j) ? j.every(x => !x.document) : null };
}
// With HRM_DB=1 the HRM collections are in the named database, so those reads go to its endpoint; otherwise nothing changes.
const epFor = (ctx, ep, coll) => (ctx.env.HRM_DB === '1' && HRM_COLLECTIONS.indexOf(String(coll).split('/')[0]) >= 0) ? Object.assign({}, ep, { docs: ep.hrmDocs }) : ep;
const fsGet = (ctx, ep, tok, p) => fsRest(ctx, epFor(ctx, ep, p), tok, 'GET', '/' + p);
const fsList = (ctx, ep, tok, coll) => fsRest(ctx, epFor(ctx, ep, coll), tok, 'POST', ':runQuery', { structuredQuery: { from: [{ collectionId: coll }], limit: 1 } });

// ── step 5: what the new account can and cannot read ─────────────────────
async function verifyAccess(ctx, ep, o) {
  const checks = [];
  const add = (name, ok, detail) => checks.push({ name, ok: !!ok, detail: detail || '' });
  const skip = (name, why) => checks.push({ name, ok: null, detail: why });
  const allowed = (name, r) => add(name, r.status === 200, 'HTTP ' + r.status + (r.errStatus ? ' ' + r.errStatus : ''));
  const denied = (name, r) => add(name, r.status === 403, 'HTTP ' + r.status + (r.errStatus ? ' ' + r.errStatus : '') + (r.status === 200 ? ' (READ WAS ALLOWED)' : ''));
  const t = o.idToken;

  allowed('own employee read allowed', await fsGet(ctx, ep, t, 'employees/' + o.empId));
  if (o.otherEmpId) denied('another employee read denied', await fsGet(ctx, ep, t, 'employees/' + o.otherEmpId));
  else skip('another employee read denied', 'NOT VERIFIED: pass --other-employee-id <doc id>');
  denied('employees list denied', await fsList(ctx, ep, t, 'employees'));
  denied('payslips list denied', await fsList(ctx, ep, t, 'payslips'));
  denied('signup_requests list denied', await fsList(ctx, ep, t, 'signup_requests'));
  allowed('own user_accounts read allowed', await fsGet(ctx, ep, t, 'user_accounts/' + o.uid));
  denied('user_accounts list (other accounts) denied', await fsList(ctx, ep, t, 'user_accounts'));
  return checks;
}

// ── the run ──────────────────────────────────────────────────────────────
function approvalHelp(ctx, o) {
  const url = o.baseUrl.replace(/\/+$/, '') + FN + 'signup-admin';
  const hdr = "-H 'Content-Type: application/json'";
  const L = ctx.log;
  L('');
  L('════ APPROVAL NEEDED (you do this; the script waits) ════');
  L('The HR approve screen is not wired yet, so approval is the signup-admin function. Use YOUR owner account:');
  L('  1. Sign in to the app as the owner in your browser. Open the console (F12) and run:');
  L('       await auth.currentUser.getIdToken()');
  L('     Copy the long string. NEVER paste it into chat. It works for about one hour.');
  L('  2. In a terminal (so it stays out of shell history):');
  L('       read -rs OWNER_ID_TOKEN && export OWNER_ID_TOKEN      # paste the token, press Enter (nothing shows)');
  L('  3. List the requests and find the one named "' + MARKER_NAME + '". Note its "id" and its');
  L('     matchedEmployees[0].id (the real employee it matched). The output holds personal data: do not paste it anywhere.');
  L('       curl -s -X POST ' + url + ' ' + hdr + ' \\');
  L('         -d "{\\"idToken\\":\\"$OWNER_ID_TOKEN\\",\\"action\\":\\"list\\"}"');
  L('  4. Approve it (replace REQUEST_ID and EMPLOYEE_ID with the two values from step 3):');
  L('       curl -s -X POST ' + url + ' ' + hdr + ' \\');
  L('         -d "{\\"idToken\\":\\"$OWNER_ID_TOKEN\\",\\"action\\":\\"approve\\",\\"requestId\\":\\"REQUEST_ID\\",\\"employeeId\\":\\"EMPLOYEE_ID\\",\\"username\\":\\"' + o.username + '\\",\\"role\\":\\"worker\\"}"');
  L('     The reply holds "code":"HR-dddd-cc" (shown once). Needs the employee to be active, to have a machine id and no login yet.');
  L('  5. If a code expired, was typed wrong 5 times, or you lost it, use "action":"regenerate" with the same requestId.');
  L('  Or restart this command with OWNER_ID_TOKEN exported and --auto-approve, and the script does steps 3 and 4 itself.');
  L('══════════════════════════════════════════════════════════');
}

async function obtainCode(ctx, o, st) {
  const envCode = ctx.env.ACTIVATION_CODE;
  if (envCode) return ctx.secret(String(envCode).trim());
  const tok = ctx.env.OWNER_ID_TOKEN;
  if (o.autoApprove && tok) {
    ctx.secret(tok);
    const adm = b => callFn(ctx, o.baseUrl, 'signup-admin', Object.assign({ idToken: tok }, b));
    if (st.requestId) {
      const r = await adm({ action: 'regenerate', requestId: st.requestId });
      if (r.status !== 200 || !r.body.ok) throw new Error('regenerate refused: HTTP ' + r.status + ' ' + (r.body.error || ''));
      return ctx.secret(r.body.code);
    }
    const l = await adm({ action: 'list' });
    if (l.status === 403) throw new Error('the owner token was refused (403). Get a fresh one, and use an owner account (afnan or ammar).');
    if (l.status !== 200 || !l.body.ok) throw new Error('list refused: HTTP ' + l.status);
    const mine = (l.body.requests || []).filter(x => x.name === MARKER_NAME && String(x.machineId) === String(st.machineId) && x.status === 'pending')
      .sort((a, b) => b.createdAt - a.createdAt)[0];
    if (!mine) throw new Error('no pending request named "' + MARKER_NAME + '" for that machine id was found (rerun, or it was already decided)');
    const ids = (mine.flags && mine.flags.matchedEmployeeIds) || [];
    if (ids.length !== 1) throw new Error('the request matched ' + ids.length + ' employees; expected exactly 1. Check the machine id and CNIC last 6, or approve by hand.');
    const a = await adm({ action: 'approve', requestId: mine.id, employeeId: ids[0], username: st.username, role: 'worker' });
    if (a.status !== 200 || !a.body.ok) throw new Error('approve refused: HTTP ' + a.status + ' ' + (a.body.error || ''));
    st.requestId = mine.id; st.employeeId = ids[0];
    if (a.body.usernameConflict) ctx.log('note: that employee record already has a different username; it is NOT changed and the login is linked by the employee id claim.');
    return ctx.secret(a.body.code);
  }
  approvalHelp(ctx, o);
  const c = await ctx.prompt('Activation code (hidden, e.g. HR-1234-AB): ');
  return ctx.secret(String(c || '').trim());
}

async function runFlow(opts, ctx) {
  const o = Object.assign({ baseUrl: DEFAULT_BASE, stateFile: defaultStateFile() }, opts);
  const checks = [];
  const mark = (name, ok, detail) => { checks.push({ name, ok, detail: detail || '' }); ctx.log((ok === null ? 'SKIP  ' : ok ? 'PASS  ' : 'FAIL  ') + name + (detail ? '  (' + detail + ')' : '')); return ok; };
  const finish = () => ({ ok: checks.every(c => c.ok !== false) && checks.some(c => c.ok), checks, state: st });

  if (!/^[0-9]{1,6}$/.test(String(o.machineId || '')) || !/^[0-9]{6}$/.test(String(o.cnicLast6 || '')) || !o.mobile) {
    throw new Error('need --machine-id (1 to 6 digits), --cnic-last6 (6 digits) and --mobile of a real active employee');
  }
  const cfg = o.cfg || readPublicConfig(o.indexHtml);
  if (o.project) cfg.projectId = o.project;
  const ep = endpoints(ctx, cfg);
  ctx.log('Target: ' + o.baseUrl + '   project: ' + cfg.projectId + (ep.emulator ? '   (EMULATOR)' : '   (LIVE Firebase Auth and Firestore)'));

  let st = o.fresh ? null : loadState(o.stateFile);
  if (st && String(st.machineId) !== String(o.machineId)) throw new Error('the state file is for another machine id; rerun with --fresh (and run cleanup first)');
  if (!st) {
    const username = o.username || USERNAME_PREFIX + String(crypto.randomInt(1000, 99999));
    const { usernameError } = require('../../netlify/lib/signup-core.js');
    const ue = usernameError(username);
    if (ue || username.indexOf(USERNAME_PREFIX) !== 0) throw new Error('username must start with ' + USERNAME_PREFIX + ' and be valid (' + ue + ')');
    st = {
      version: 1, tag: 'ZZTEST-' + new Date(ctx.now()).toISOString().slice(0, 10) + '-' + crypto.randomBytes(3).toString('hex'),
      name: MARKER_NAME, username, machineId: String(o.machineId), baseUrl: o.baseUrl, project: cfg.projectId,
      createdAt: ctx.now(), steps: {}, password: ctx.env.SIGNUP_TEST_PASSWORD || newPassword(username)
    };
    saveState(o.stateFile, st);
  }
  if (ctx.env.SIGNUP_TEST_PASSWORD) st.password = ctx.env.SIGNUP_TEST_PASSWORD;
  ctx.secret(st.password); ctx.secret(o.cnicLast6); ctx.secret(o.mobile);
  o.username = st.username;
  ctx.log('Tag ' + st.tag + '   test username ' + st.username + '   machine id ' + st.machineId + '   (CNIC and mobile are never printed or saved)');

  // 1. request
  if (st.steps.requested) mark('sign-up request already sent (state file)', true, 'skipped');
  else {
    const r = await callFn(ctx, o.baseUrl, 'signup-request', { name: MARKER_NAME, machineId: String(o.machineId), cnicLast6: String(o.cnicLast6), mobile: String(o.mobile) });
    if (r.status === 503) { mark('sign-up request accepted', false, '503: sign-up is switched OFF on the server. Set SIGNUP_ENABLED=1 in Netlify and redeploy for the test, then switch it back after (docs/auth/netlify-setup.md section 6)'); return finish(); }
    if (r.status === 429) { mark('sign-up request accepted', false, '429: the per-IP limit (5 per hour) was hit; wait an hour'); return finish(); }
    if (!mark('sign-up request accepted', r.status === 200 && r.body.ok === true && r.body.status === 'received', 'HTTP ' + r.status)) return finish();
    st.steps.requested = ctx.now(); saveState(o.stateFile, st);
  }

  // 2. approval, then 3. activation
  if (st.steps.activated) mark('account already activated (state file)', true, 'skipped');
  else {
    let code;
    try { code = await obtainCode(ctx, o, st); } catch (e) { mark('approval and activation code', false, e.message); saveState(o.stateFile, st); return finish(); }
    if (!code) { mark('approval and activation code', false, 'no code given'); return finish(); }
    st.steps.approved = st.steps.approved || ctx.now(); saveState(o.stateFile, st);
    mark('approval and activation code obtained', true);
    const a = await callFn(ctx, o.baseUrl, 'signup-activate', { code, password: st.password });
    if (a.status === 503) { mark('activation accepted', false, '503: sign-up is switched OFF on the server. Set SIGNUP_ENABLED=1 in Netlify and redeploy, then rerun (docs/auth/netlify-setup.md section 6)'); saveState(o.stateFile, st); return finish(); }
    const okAct = a.status === 200 && a.body.ok === true && a.body.username === st.username;
    mark('activation accepted', okAct, okAct ? 'HTTP 200' : 'HTTP ' + a.status + ' ' + (a.body.reason === 'password' ? 'password policy' : 'the code did not work: expired, locked, used or mistyped. Regenerate and rerun.'));
    if (!okAct) { saveState(o.stateFile, st); return finish(); }
    st.steps.activated = ctx.now(); saveState(o.stateFile, st);
  }

  // 4. sign in
  const si = await ctx.fetch(ep.signIn, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: st.username + '@groovy.op', password: st.password, returnSecureToken: true }) });
  let sj = {}; try { sj = JSON.parse(await si.text()); } catch (_) {}
  const signed = si.status === 200 && !!sj.idToken;
  mark('sign in as ' + st.username + '@groovy.op', signed, signed ? 'HTTP 200' : 'HTTP ' + si.status + ' ' + String(sj.error && sj.error.message || ''));
  if (!signed) return finish();
  ctx.secret(sj.idToken); ctx.secret(sj.refreshToken);
  st.uid = sj.localId; st.steps.signedIn = ctx.now();
  const cl = jwtClaims(sj.idToken);
  mark('token carries role worker, an empId and a k40 claim', cl.role === 'worker' && !!cl.empId && cl.k40 !== undefined, 'role=' + (cl.role || 'none') + ' empId=' + (cl.empId ? 'present' : 'missing') + ' k40=' + (cl.k40 !== undefined ? 'present' : 'missing'));
  if (!cl.empId) { saveState(o.stateFile, st); return finish(); }
  st.employeeId = st.employeeId || cl.empId;

  // 5. what it can and cannot read
  let other = o.otherEmpId;
  if (!other && ctx.env.OWNER_ID_TOKEN) {   // pick any other employee with the owner token (owners can read employees)
    const q = await ctx.fetch(ep.docs + ':runQuery', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ctx.env.OWNER_ID_TOKEN }, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'employees' }], limit: 3 } }) });
    try { const arr = JSON.parse(await q.text()); const d = arr.map(x => x.document && x.document.name.split('/').pop()).filter(x => x && x !== cl.empId)[0]; if (d) other = d; } catch (_) {}
  }
  const v = await verifyAccess(ctx, ep, { idToken: sj.idToken, uid: sj.localId, empId: cl.empId, otherEmpId: other });
  v.forEach(c => mark(c.name, c.ok, c.detail));
  st.verify = v.map(c => ({ name: c.name, ok: c.ok })); st.verifiedAt = ctx.now();
  saveState(o.stateFile, st);

  const bad = checks.filter(c => c.ok === false).length, skipped = checks.filter(c => c.ok === null).length;
  ctx.log('');
  ctx.log(bad ? 'RESULT: ' + bad + ' check(s) FAILED. Do not turn sign-up on. Keep the output (it holds no secrets) and send it to Afnan.'
              : 'RESULT: all checks passed' + (skipped ? ' (' + skipped + ' NOT VERIFIED, see SKIP lines)' : '') + '.');
  ctx.log('NEXT: run cleanup (dry run first):  node tools/signup-test/live-test.js cleanup --project ' + cfg.projectId);
  return finish();
}

// ── cleanup (Admin SDK) ──────────────────────────────────────────────────
// Finds everything this test could have created, by the marker: signup_requests whose name is the marker, the
// zz.test.* username reservations, user_accounts and Auth users created from those requests, and the username the
// activation wrote onto the employee record (reverted only when it is the test username). Never touches anything
// else. A dry run unless apply is true AND confirm equals the project.
async function cleanup(ctx, o) {
  const admin = ctx.admin, db = admin.firestore(), auth = admin.auth();
  const hdb = hrmFirestore(admin);   // employees: the hrm database when HRM_DB=1, else the default (as before)
  const out = { requests: [], accounts: [], authUsers: [], usernames: [], employees: [], done: { requests: 0, accounts: 0, authUsers: 0, usernames: 0, employees: 0 }, applied: false };
  const reqSnap = await db.collection('signup_requests').where('name', '==', MARKER_NAME).get();
  const reqs = reqSnap.docs.map(d => Object.assign({ id: d.id }, d.data()));
  const names = new Set(), uids = new Set(), emails = new Set();
  reqs.forEach(r => {
    out.requests.push({ id: r.id, status: r.status, username: r.username || null });
    if (typeof r.username === 'string' && r.username.indexOf(USERNAME_PREFIX) === 0) { names.add(r.username); emails.add(r.username + '@groovy.op'); }
    if (r.uid) uids.add(r.uid);
  });
  // accounts made from those requests (createdFrom 'signup:<id>') or carrying a test username that one of them reserved
  const acctSnap = await db.collection('user_accounts').where('username', '>=', USERNAME_PREFIX).where('username', '<', USERNAME_PREFIX + '\uf8ff').get();
  const reqIds = new Set(reqs.map(r => r.id));
  acctSnap.docs.forEach(d => {
    const a = d.data();
    if (typeof a.username === 'string' && names.has(a.username) && reqIds.has(String(a.createdFrom || '').replace(/^signup:/, ''))) {
      out.accounts.push({ uid: d.id, username: a.username }); uids.add(d.id); emails.add(a.username + '@groovy.op');
    }
  });
  for (const uid of uids) {                       // Auth users by uid, only when the email is a test email
    try { const u = await auth.getUser(uid); if (TEST_EMAIL_RE.test(String(u.email || '').toLowerCase())) { out.authUsers.push({ uid, email: u.email }); emails.add(String(u.email).toLowerCase()); } } catch (_) {}
  }
  for (const em of emails) {                       // and by email (a half-made account may have no user_accounts doc)
    if (!TEST_EMAIL_RE.test(em) || out.authUsers.some(x => x.email.toLowerCase() === em)) continue;
    try { const u = await auth.getUserByEmail(em); out.authUsers.push({ uid: u.uid, email: u.email }); } catch (_) {}
  }
  for (const n of names) { const s = await db.collection('signup_usernames').doc(n).get(); if (s.exists) out.usernames.push(n); }
  for (const r of reqs) {
    if (!r.employeeId || !names.has(r.username)) continue;
    const e = await hdb.collection('employees').doc(r.employeeId).get();
    if (e.exists && String(e.data().username || '').trim().toLowerCase() === r.username) out.employees.push({ id: r.employeeId, clear: 'username' });
  }

  ctx.log('Cleanup plan (' + (o.apply ? 'APPLY' : 'DRY RUN') + ') in project ' + o.project + ': ' + out.requests.length + ' signup_requests, ' + out.accounts.length + ' user_accounts, ' + out.authUsers.length + ' Auth users, ' + out.usernames.length + ' username reservations, ' + out.employees.length + ' employee username(s) to clear.');
  if (!o.apply) { ctx.log('Nothing was changed. To delete: add --apply --confirm-project=' + o.project); return out; }
  if (o.confirm !== o.project) throw new Error('refused: --confirm-project must equal --project (' + o.project + ')');

  for (const u of out.authUsers) { try { await auth.deleteUser(u.uid); out.done.authUsers++; } catch (e) { if (!e || e.code !== 'auth/user-not-found') throw e; } }
  for (const a of out.accounts) { await db.collection('user_accounts').doc(a.uid).delete(); out.done.accounts++; }
  for (const e of out.employees) { await hdb.collection('employees').doc(e.id).update({ username: admin.firestore.FieldValue.delete() }); out.done.employees++; }
  for (const n of out.usernames) { await db.collection('signup_usernames').doc(n).delete(); out.done.usernames++; }
  for (const r of out.requests) { await db.collection('signup_requests').doc(r.id).delete(); out.done.requests++; }
  out.applied = true;
  ctx.log('Deleted: ' + JSON.stringify(out.done) + '. signup_throttle counters are left (hashed keys, they expire by themselves).');
  if (o.stateFile) { const st = loadState(o.stateFile); if (st) { st.cleanedAt = ctx.now(); st.steps = {}; delete st.password; saveState(o.stateFile, st); } }
  return out;
}

function loadAdminModule() {
  try { return require('firebase-admin'); } catch (e) {
    const d = process.env.EMU_DEPS;
    if (d) return require(require.resolve('firebase-admin', { paths: [d] }));
    throw new Error('firebase-admin is not installed: run `npm install` in the repo root first');
  }
}

// ── self-test ────────────────────────────────────────────────────────────
function jwt(payload) {
  const b = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  return b({ alg: 'none' }) + '.' + b(payload) + '.sig';
}
const SELF_BASE = 'http://selftest.local';

function fnRouter(handlers, ipRef) {
  return async (url, init) => {
    const m = /\/\.netlify\/functions\/([a-z-]+)$/.exec(String(url));
    if (!m) return null;
    const h = handlers[m[1]];
    const r = await h({ httpMethod: (init && init.method) || 'GET', headers: { 'x-nf-client-connection-ip': '10.9.' + (ipRef.n++ % 250) + '.1' }, body: init && init.body });
    return { status: r.statusCode, ok: r.statusCode < 400, text: async () => r.body };
  };
}
const resp = (status, obj) => ({ status, ok: status < 400, text: async () => JSON.stringify(obj) });

// Tier 1: no dependencies. The real handlers run against tests/signup-stub.js (in-memory Firestore and Auth); the
// Google REST endpoints are a small fake with a FIXED policy, so this tier proves the script's own logic (it reads
// 200 and 403 correctly, never leaks a secret, resumes) and NOT the rules. Tier 2 proves the rules.
async function tierStub(report) {
  const stub = require('../../tests/signup-stub.js');
  const env = stub.make();
  process.env.FIREBASE_SERVICE_ACCOUNT = '{"project_id":"demo-test","private_key":"not-a-real-key"}';
  const L = ['signup-request', 'signup-admin', 'signup-activate'].map(n => stub.load(env, '../netlify/functions/' + n + '.js'));
  const handlers = { 'signup-request': L[0].mod.handler, 'signup-admin': L[1].mod.handler, 'signup-activate': L[2].mod.handler };
  const ipRef = { n: 1 };
  const route = fnRouter(handlers, ipRef);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'slt-'));
  try {
    env.seed('employees', 'E1', { name: 'Sara Khan', cnic: '42101-1234567-8', phone: '0300 1234567', k40UserId: '7' });
    env.seed('employees', 'E2', { name: 'Ali Raza', cnic: '35201-7654321-1', phone: '0321 7654321', k40UserId: '9' });
    const cfg = { apiKey: 'fake-key', projectId: 'demo-stub' };
    const policy = (mutate) => async (url, init) => {
      const u = String(url);
      const r = await route(url, init); if (r) return r;
      if (/identitytoolkit/.test(u)) {
        const b = JSON.parse(init.body); const usr = env.users[b.email];
        if (!usr || usr._pw !== b.password) return resp(400, { error: { message: 'INVALID_PASSWORD' } });
        return resp(200, { idToken: jwt(Object.assign({ user_id: usr.uid, email: b.email }, env.claims[usr.uid] || {})), localId: usr.uid, refreshToken: 'r-' + usr.uid });
      }
      const tok = String((init.headers || {}).Authorization || '').replace('Bearer ', ''); const c = jwtClaims(tok);
      const tail = u.split('/documents')[1];
      if (mutate && mutate(tail, c)) return resp(200, mutate(tail, c));
      if (init.method === 'GET') {
        const [coll, id] = tail.slice(1).split('/');
        const ok = (coll === 'employees' && id === c.empId) || (coll === 'user_accounts' && id === c.user_id);
        return ok ? resp(200, { name: 'x' }) : resp(403, { error: { status: 'PERMISSION_DENIED' } });
      }
      return resp(403, { error: { status: 'PERMISSION_DENIED' } });
    };
    const base = { baseUrl: SELF_BASE, machineId: '7', cnicLast6: '345678', mobile: '0300 1234567', otherEmpId: 'E2', cfg };
    const fresh = (name, extra) => Object.assign({}, base, { stateFile: path.join(tmp, name + '.json') }, extra || {});
    const ownerTok = 'OWNER-TOKEN-VALUE-1234';
    env.tokens[ownerTok] = { email: 'afnan@groovy.op', uid: 'U-AF' };

    // A. owner token + --auto-approve: the whole flow
    let ctx = makeCtx({ quiet: true, fetch: policy(), env: { OWNER_ID_TOKEN: ownerTok } });
    let r = await runFlow(fresh('a', { autoApprove: true, username: 'zz.test.1001' }), ctx);
    report('stub A: full flow passes (request, approve, activate, sign in, 7 access checks)', r.ok && r.checks.filter(c => c.ok === true).length >= 11, r.checks.map(c => c.ok).join());
    report('stub A: the request was stored under the marker name', Object.values(env.cols.signup_requests || {}).some(x => x.name === MARKER_NAME && x.machineId === '7'));
    report('stub A: the account was linked to the matched employee (claims empId E1)', Object.values(env.claims).some(c => c.empId === 'E1' && c.role === 'worker'));
    const stA = loadState(path.join(tmp, 'a.json'));
    const stTxt = JSON.stringify(stA);
    report('stub A: state file holds no code, owner token, CNIC or mobile', !/HR-\d{4}-/.test(stTxt) && stTxt.indexOf(ownerTok) < 0 && stTxt.indexOf('345678') < 0 && stTxt.indexOf('1234567') < 0);
    const outTxt = ctx.lines.join('\n');
    report('stub A: output never shows the password, owner token, code or CNIC', outTxt.indexOf(stA.password) < 0 && outTxt.indexOf(ownerTok) < 0 && !/HR-\d{4}-[A-Z0-9]{2}/.test(outTxt) && outTxt.indexOf('345678') < 0);
    // idempotent rerun: no second request, no second activation, still passes
    const nReq = Object.keys(env.cols.signup_requests).length;
    ctx = makeCtx({ quiet: true, fetch: policy(), env: {} });
    r = await runFlow(fresh('a', { username: 'zz.test.1001' }), ctx);
    report('stub A: rerun is idempotent (no new request, steps skipped, checks still pass)', r.ok && Object.keys(env.cols.signup_requests).length === nReq && /already sent/.test(ctx.lines.join('\n')) && /already activated/.test(ctx.lines.join('\n')));

    // A2. the switch is OFF on the server: the script stops with a clear message, creating nothing
    { process.env.SIGNUP_ENABLED = '';
      const nBefore = Object.keys(env.cols.signup_requests || {}).length;
      const c0 = makeCtx({ quiet: true, fetch: policy(), env: {} });
      const r0 = await runFlow(fresh('off', { username: 'zz.test.1003' }), c0);
      process.env.SIGNUP_ENABLED = '1';
      report('stub A2: switch off gives a clear 503 message and writes nothing', !r0.ok && /503/.test(c0.lines.join('\n')) && /SIGNUP_ENABLED/.test(c0.lines.join('\n')) && Object.keys(env.cols.signup_requests || {}).length === nBefore); }

    // B. manual path: the script prints the curl help and reads the code from the (injected) hidden prompt
    env.seed('employees', 'E3', { name: 'Zed Khan', cnic: '42101-2222222-2', phone: '0333 2222222', k40UserId: '11' });
    let helpSeen = '';
    ctx = makeCtx({
      quiet: true, fetch: policy(), env: {},
      prompt: async () => {                       // plays Ammar: runs the two curl calls the help text described
        helpSeen = ctx.lines.join('\n');
        const adm = b => handlers['signup-admin']({ httpMethod: 'POST', headers: {}, body: JSON.stringify(Object.assign({ idToken: ownerTok }, b)) }).then(x => JSON.parse(x.body));
        const l = await adm({ action: 'list' });
        const mine = l.requests.find(x => x.name === MARKER_NAME && x.machineId === '11' && x.status === 'pending');
        const a = await adm({ action: 'approve', requestId: mine.id, employeeId: mine.flags.matchedEmployeeIds[0], username: 'zz.test.2002', role: 'worker' });
        return a.code.toLowerCase().replace('hr-', '');    // typed lowercase, no prefix: the lenient normaliser must accept it
      }
    });
    r = await runFlow(Object.assign(fresh('b', { username: 'zz.test.2002' }), { machineId: '11', cnicLast6: '222222', mobile: '0333 2222222', otherEmpId: 'E1' }), ctx);
    report('stub B: manual approval path passes (code typed lowercase without the HR prefix)', r.ok, r.checks.map(c => c.ok).join());
    report('stub B: the help text names signup-admin, the list and approve actions, $OWNER_ID_TOKEN and the console command', /signup-admin/.test(helpSeen) && /"action\\":\\"list|\\"action\\":\\"list/.test(helpSeen.replace(/\\\\/g, '\\')) && /approve/.test(helpSeen) && /\$OWNER_ID_TOKEN/.test(helpSeen) && /auth\.currentUser\.getIdToken\(\)/.test(helpSeen) && /zz\.test\.2002/.test(helpSeen));
    report('stub B: the help text contains no token value', helpSeen.indexOf(ownerTok) < 0);

    // C. negative: the verifier must FAIL when a read that should be denied is allowed, and when own read is refused
    env.seed('employees', 'E4', { name: 'Noor Ahmed', cnic: '42101-3333333-3', phone: '0344 3333333', k40UserId: '13' });
    const leaky = (tail) => /^:runQuery$/.test(tail) ? [{ document: { name: 'x/payslips/p1' } }] : null;   // every list answers 200
    ctx = makeCtx({ quiet: true, fetch: policy(leaky), env: { OWNER_ID_TOKEN: ownerTok } });
    r = await runFlow(Object.assign(fresh('c', { autoApprove: true, username: 'zz.test.3003' }), { machineId: '13', cnicLast6: '333333', mobile: '0344 3333333', otherEmpId: 'E1' }), ctx);
    report('stub C: a leaky payslips / employees list makes the run FAIL', !r.ok && r.checks.some(c => /payslips list denied/.test(c.name) && c.ok === false) && /READ WAS ALLOWED/.test(ctx.lines.join('\n')));
    const sTok = jwt({ user_id: 'U', empId: 'E1', role: 'worker', k40: '7' });
    const ep = endpoints(makeCtx({ quiet: true, env: {} }), cfg);
    const v1 = await verifyAccess(makeCtx({ quiet: true, env: {}, fetch: async () => resp(404, { error: { status: 'NOT_FOUND' } }) }), ep, { idToken: sTok, uid: 'U', empId: 'E1', otherEmpId: 'E2' });
    report('stub C: own record missing (404) is a FAIL, a 404 on a denied read is not accepted as denied', v1.filter(c => c.ok === false).length === v1.length);
    const v2 = await verifyAccess(makeCtx({ quiet: true, env: {}, fetch: async () => resp(403, { error: { status: 'PERMISSION_DENIED' } }) }), ep, { idToken: sTok, uid: 'U', empId: 'E1' });
    report('stub C: own record denied (403) is a FAIL; no other-employee id gives NOT VERIFIED, not a pass', v2.find(c => /own employee/.test(c.name)).ok === false && v2.find(c => /another employee/.test(c.name)).ok === null);

    // D. input and refusal paths
    let threw = '';
    try { await runFlow(Object.assign(fresh('d'), { machineId: 'abc' }), makeCtx({ quiet: true, env: {} })); } catch (e) { threw = e.message; }
    report('stub D: bad machine id is refused before anything is sent', /machine-id/.test(threw));
    try { await runFlow(Object.assign(fresh('d2'), { username: 'afnan' }), makeCtx({ quiet: true, env: {} })); threw = ''; } catch (e) { threw = e.message; }
    report('stub D: a username without the zz.test. prefix is refused', /zz\.test\./.test(threw));
    try { await runFlow(Object.assign(fresh('a'), { machineId: '999' }), makeCtx({ quiet: true, env: {} })); threw = ''; } catch (e) { threw = e.message; }
    report('stub D: a state file for another machine id is refused without --fresh', /another machine id/.test(threw));
    const pc = parseArgs(['cleanup', '--project', 'p', '--apply', '--confirm-project=p']);
    report('stub D: argument parser (subcommand, flag value, = form, boolean)', pc.cmd === 'cleanup' && pc.flags.project === 'p' && pc.flags.apply === true && pc.flags['confirm-project'] === 'p' && parseArgs(['--self-test']).cmd === 'self-test' && parseArgs(['--cleanup']).cmd === 'cleanup' && parseArgs([]).cmd === 'run');
    let cfgOk = false; try { const c = readPublicConfig(); cfgOk = /^AIza/.test(c.apiKey) && c.projectId === 'groovy-gatepass'; } catch (_) {}
    report('stub D: the public web config is read from index.html (key shape and project id)', cfgOk);
    report('stub D: the generated password passes the shared policy', !require('../../netlify/lib/password-policy.js').checkNewPassword(newPassword('zz.test.1'), { username: 'zz.test.1', name: MARKER_NAME }));
  } finally { L.reverse().forEach(x => x.restore()); fs.rmSync(tmp, { recursive: true, force: true }); }
}

// Tier 2: real firebase-admin, the Auth and Firestore EMULATORS, the REAL firestore.rules, the real handlers in-process.
async function tierEmulator(report) {
  const dep = process.env.EMU_DEPS;
  if (dep) { process.env.NODE_PATH = dep + path.delimiter + (process.env.NODE_PATH || ''); require('module')._initPaths(); }
  const admin = loadAdminModule();
  const project = process.env.GCLOUD_PROJECT || process.env.EMU_PROJECT || 'demo-live-test';
  if (project.indexOf('demo-') !== 0) throw new Error('self-test refuses a project id that does not start with demo-');
  process.env.GCLOUD_PROJECT = project;
  process.env.FIREBASE_SERVICE_ACCOUNT = 'self-test-pepper-source-not-a-real-account';   // only the pepper derives from it
  if (!admin.apps.length) admin.initializeApp({ projectId: project });
  const db = admin.firestore(), auth = admin.auth();
  const hdb = hrmFirestore(admin);   // seeds employees/payslips where the functions will look for them
  const handlers = {};
  for (const n of ['signup-request', 'signup-admin', 'signup-activate']) handlers[n] = require('../../netlify/functions/' + n + '.js').handler;
  const ipRef = { n: 1 };
  const route = fnRouter(handlers, ipRef);
  const realFetch = globalThis.fetch;
  const fetchAll = async (u, i) => (await route(u, i)) || realFetch(u, i);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'slt2-'));
  const cfg = { apiKey: 'fake-key', projectId: project };
  const wipe = async () => {
    await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${project}/databases/(default)/documents`, { method: 'DELETE' });
    if (process.env.HRM_DB !== '0') await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${project}/databases/${HRM_DB_ID}/documents`, { method: 'DELETE' });
    await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/emulator/v1/projects/${project}/accounts`, { method: 'DELETE' });
  };
  try {
    await wipe();
    await hdb.collection('employees').doc('E-LIVE-1').set({ name: 'Sara Khan', cnic: '42101-1234567-8', phone: '0300 1234567', k40UserId: '7', status: 'active', basicSalary: 40000 });
    await hdb.collection('employees').doc('E-LIVE-2').set({ name: 'Ali Raza', cnic: '35201-7654321-1', phone: '0321 7654321', k40UserId: '9', status: 'active', username: 'ali.raza', basicSalary: 52000 });
    await hdb.collection('payslips').doc('P1').set({ employeeId: 'E-LIVE-2', basicSalary: 52000 });
    await auth.createUser({ uid: 'owner-afnan', email: 'afnan@groovy.op', password: 'owner-pass-for-emulator-only-1' });
    const ownerSign = await realFetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'afnan@groovy.op', password: 'owner-pass-for-emulator-only-1', returnSecureToken: true }) });
    const ownerTok = (await ownerSign.json()).idToken;
    const base = { baseUrl: SELF_BASE, machineId: '7', cnicLast6: '345678', mobile: '0300 1234567', otherEmpId: 'E-LIVE-2', cfg, project };

    // A. the full flow, owner token path, real rules
    let ctx = makeCtx({ quiet: true, fetch: fetchAll, env: Object.assign({}, process.env, { OWNER_ID_TOKEN: ownerTok }) });
    const sf = path.join(tmp, 'a.json');
    let r = await runFlow(Object.assign({}, base, { stateFile: sf, autoApprove: true, username: 'zz.test.4821' }), ctx);
    report('emulator A: full flow passes against the REAL firestore.rules', r.ok, r.checks.map(c => (c.ok ? 'ok ' : 'NO ') + c.name).filter(x => x.slice(0, 2) === 'NO').join('; '));
    report('emulator A: 12 checks ran, 12 passed, none skipped', r.checks.length === 12 && r.checks.every(c => c.ok === true), r.checks.length + ' checks');
    const acct = (await db.collection('user_accounts').where('username', '==', 'zz.test.4821').get()).docs[0];
    report('emulator A: Auth user, user_accounts doc and employee username link all exist', !!acct && (await auth.getUserByEmail('zz.test.4821@groovy.op')).uid === acct.id && (await hdb.collection('employees').doc('E-LIVE-1').get()).data().username === 'zz.test.4821');
    const txt = ctx.lines.join('\n'), stA = loadState(sf);
    report('emulator A: output and state hold no password, owner token, code, CNIC', txt.indexOf(stA.password) < 0 && txt.indexOf(ownerTok) < 0 && !/HR-\d{4}-/.test(txt) && txt.indexOf('345678') < 0 && !/HR-\d{4}-/.test(JSON.stringify(stA)));
    const reqCount = (await db.collection('signup_requests').get()).size;
    ctx = makeCtx({ quiet: true, fetch: fetchAll, env: Object.assign({}, process.env) });
    r = await runFlow(Object.assign({}, base, { stateFile: sf, username: 'zz.test.4821' }), ctx);
    report('emulator A: idempotent rerun (no new request, 2 steps skipped, sign-in, claims and 7 access checks pass)', r.ok && (await db.collection('signup_requests').get()).size === reqCount && r.checks.filter(c => c.ok === true).length === 11 && /already activated/.test(ctx.lines.join('\n')));

    // seed bystanders cleanup must never touch
    await db.collection('signup_requests').add({ name: 'Real Person', machineId: '9', cnicLast6: '765432', status: 'pending', createdAt: 1, username: 'zz.test.9999' });
    await db.collection('signup_usernames').doc('some.other').set({ requestId: 'x' });
    await auth.createUser({ uid: 'bystander', email: 'zz.test.bystander@groovy.op', password: 'bystander-pass-12345' });   // looks like a test email but belongs to no marker request
    await db.collection('user_accounts').doc('bystander').set({ username: 'zz.test.bystander', createdFrom: 'signup:not-a-marker-request' });
    await auth.createUser({ uid: 'real-user', email: 'real.user@groovy.op', password: 'real-user-pass-12345' });
    await db.collection('user_accounts').doc('real-user').set({ username: 'real.user', createdFrom: 'signup:other' });

    // cleanup: dry run, refusals, apply, rerun
    const cl = makeCtx({ quiet: true, admin, env: {} });
    const dry = await cleanup(cl, { project, apply: false, stateFile: sf });
    report('emulator cleanup: dry run lists 1 request, 1 account, 1 Auth user, 1 reservation, 1 employee and deletes nothing',
      dry.requests.length === 1 && dry.accounts.length === 1 && dry.authUsers.length === 1 && dry.usernames.length === 1 && dry.employees.length === 1 && !dry.applied && !!(await auth.getUserByEmail('zz.test.4821@groovy.op')));
    let refused = ''; try { await cleanup(cl, { project, apply: true, confirm: 'other', stateFile: sf }); } catch (e) { refused = e.message; }
    report('emulator cleanup: --apply with the wrong --confirm-project is refused and nothing is deleted', /confirm-project/.test(refused) && (await db.collection('user_accounts').doc(acct.id).get()).exists);
    const done = await cleanup(cl, { project, apply: true, confirm: project, stateFile: sf });
    report('emulator cleanup: apply deletes exactly the marker objects (1/1/1/1/1)', done.applied && JSON.stringify(done.done) === JSON.stringify({ requests: 1, accounts: 1, authUsers: 1, usernames: 1, employees: 1 }), JSON.stringify(done.done));
    let gone = false; try { await auth.getUserByEmail('zz.test.4821@groovy.op'); } catch (e) { gone = e.code === 'auth/user-not-found'; }
    const emp1 = (await hdb.collection('employees').doc('E-LIVE-1').get()).data();
    report('emulator cleanup: Auth user gone, account gone, request gone, reservation gone, employee username cleared (other fields kept)',
      gone && !(await db.collection('user_accounts').doc(acct.id).get()).exists && !(await db.collection('signup_usernames').doc('zz.test.4821').get()).exists && !('username' in emp1) && emp1.basicSalary === 40000 && emp1.name === 'Sara Khan');
    report('emulator cleanup: bystanders untouched (other request, other reservation, look-alike Auth user and account, a real user, the other employee)',
      (await db.collection('signup_requests').where('name', '==', 'Real Person').get()).size === 1 && (await db.collection('signup_usernames').doc('some.other').get()).exists
      && !!(await auth.getUserByEmail('zz.test.bystander@groovy.op')) && (await db.collection('user_accounts').doc('bystander').get()).exists
      && !!(await auth.getUserByEmail('real.user@groovy.op')) && (await hdb.collection('employees').doc('E-LIVE-2').get()).data().username === 'ali.raza');
    const again = await cleanup(cl, { project, apply: true, confirm: project, stateFile: sf });
    report('emulator cleanup: second apply is a no-op', again.requests.length === 0 && again.authUsers.length === 0 && again.employees.length === 0);
    report('emulator cleanup: the state file lost its password and step marks', !('password' in loadState(sf)) && !!loadState(sf).cleanedAt);

    // B. manual path with a lowercase code and no prefix, then check a fresh run after cleanup works again (re-approvable)
    const sfb = path.join(tmp, 'b.json');
    let help = '';
    ctx = makeCtx({
      quiet: true, fetch: fetchAll, env: Object.assign({}, process.env),
      prompt: async () => {
        help = ctx.lines.join('\n');
        const adm = async b => JSON.parse((await handlers['signup-admin']({ httpMethod: 'POST', headers: {}, body: JSON.stringify(Object.assign({ idToken: ownerTok }, b)) })).body);
        const l = await adm({ action: 'list' });
        const m = l.requests.find(x => x.name === MARKER_NAME && x.status === 'pending');
        const a = await adm({ action: 'approve', requestId: m.id, employeeId: m.flags.matchedEmployeeIds[0], username: 'zz.test.5555', role: 'worker' });
        return a.code.toLowerCase().replace(/^hr-/, '');
      }
    });
    r = await runFlow(Object.assign({}, base, { stateFile: sfb, username: 'zz.test.5555' }), ctx);
    report('emulator B: manual approval path passes (signup-admin list and approve, lowercase code without prefix)', r.ok && r.checks.every(c => c.ok === true), r.checks.length + ' checks');
    report('emulator B: the employee could sign up again after cleanup (one-account rule released)', /PASS  activation accepted/.test(ctx.lines.join('\n')));
    report('emulator B: the printed help carries no token value', help.indexOf(ownerTok) < 0 && /OWNER_ID_TOKEN/.test(help));
    await cleanup(cl, { project, apply: true, confirm: project, stateFile: sfb });

    // C. activation with a wrong code is the generic failure and the script reports it without leaking
    const sfc = path.join(tmp, 'c.json');
    ctx = makeCtx({ quiet: true, fetch: fetchAll, env: Object.assign({}, process.env, { ACTIVATION_CODE: 'HR-2345-AB' }) });
    r = await runFlow(Object.assign({}, base, { stateFile: sfc, username: 'zz.test.6666' }), ctx);
    report('emulator C: a wrong code fails the run at activation and names a way forward', !r.ok && /activation accepted/.test(ctx.lines.join('\n')) && /Regenerate/.test(ctx.lines.join('\n')));
    await cleanup(cl, { project, apply: true, confirm: project, stateFile: sfc });
    report('emulator cleanup: a never-approved request is removed too', (await db.collection('signup_requests').where('name', '==', MARKER_NAME).get()).empty);
  } finally {
    try { await wipe(); } catch (_) {}
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// Returns {checks:[{name,ok,detail}], tiers:{stub:bool, emulator:bool|'skipped: why'}}
async function selfTest(o) {
  const checks = [], tiers = {};
  let tier = '';
  const prevSwitch = process.env.SIGNUP_ENABLED;
  process.env.SIGNUP_ENABLED = '1';   // the handlers under test read the switch; in-process only, restored below
  const report = (name, ok, detail) => checks.push({ name, ok: !!ok, detail: detail || '', tier });
  tier = 'stub'; await tierStub(report); tiers.stub = true;
  const haveEmu = process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST;
  let haveAdmin = false; try { loadAdminModule(); haveAdmin = true; } catch (_) {}
  if (haveEmu && haveAdmin) { tier = 'emulator'; await tierEmulator(report); tiers.emulator = true; }
  else tiers.emulator = 'skipped: ' + (!haveEmu ? 'Auth and Firestore emulators are not running' : 'firebase-admin not installed');
  if (prevSwitch === undefined) delete process.env.SIGNUP_ENABLED; else process.env.SIGNUP_ENABLED = prevSwitch;
  return { checks, tiers };
}

// ── CLI ──────────────────────────────────────────────────────────────────
async function main() {
  const { cmd, flags } = parseArgs(process.argv.slice(2));
  const ctx = makeCtx({});
  if (cmd === 'self-test') {
    const r = await selfTest();
    r.checks.forEach(c => console.log((c.ok ? 'PASS  ' : 'FAIL  ') + '[' + c.tier + '] ' + c.name + (c.ok ? '' : '  ' + c.detail)));
    const fail = r.checks.filter(c => !c.ok).length;
    console.log('\n' + (r.checks.length - fail) + ' passed, ' + fail + ' failed. Emulator tier: ' + (r.tiers.emulator === true ? 'ran' : r.tiers.emulator));
    if (r.tiers.emulator !== true) console.log('To include it:  EMU_DEPS=/path/to/node_modules firebase emulators:exec --only auth,firestore --project demo-live-test "node tools/signup-test/live-test.js --self-test"');
    process.exit(fail ? 1 : 0);
  }
  if (cmd === 'cleanup') {
    const project = typeof flags.project === 'string' ? flags.project : '';
    if (!project) { console.error('cleanup needs --project <firebase project id> (the live one is in index.html: groovy-gatepass)'); process.exit(1); }
    const emu = !!process.env.FIRESTORE_EMULATOR_HOST;
    if (!emu && !process.env.GOOGLE_APPLICATION_CREDENTIALS) { console.error('GOOGLE_APPLICATION_CREDENTIALS must point to a service account file (never paste its contents anywhere).'); process.exit(1); }
    const admin = loadAdminModule();
    if (!admin.apps.length) admin.initializeApp({ projectId: project });
    ctx.admin = admin;
    console.log('Mode: ' + (emu ? 'EMULATOR' : 'LIVE project ' + project));
    try { await cleanup(ctx, { project, apply: !!flags.apply, confirm: flags['confirm-project'], stateFile: flags.state || defaultStateFile() }); }
    catch (e) { console.error(e.message); process.exit(1); }
    process.exit(0);
  }
  // run
  const E = process.env;
  const opts = {
    baseUrl: typeof flags['base-url'] === 'string' ? flags['base-url'] : DEFAULT_BASE,
    machineId: flags['machine-id'] || E.SIGNUP_TEST_MACHINE_ID,
    cnicLast6: flags['cnic-last6'] || E.SIGNUP_TEST_CNIC6,
    mobile: flags.mobile || E.SIGNUP_TEST_MOBILE,
    username: typeof flags.username === 'string' ? flags.username : undefined,
    otherEmpId: typeof flags['other-employee-id'] === 'string' ? flags['other-employee-id'] : undefined,
    autoApprove: !!flags['auto-approve'], fresh: !!flags.fresh,
    stateFile: typeof flags.state === 'string' ? flags.state : defaultStateFile(),
    project: typeof flags.project === 'string' ? flags.project : undefined
  };
  try {
    const r = await runFlow(opts, ctx);
    process.exit(r.ok ? 0 : 1);
  } catch (e) { console.error('ERROR: ' + ctx.redact(e.message)); process.exit(1); }
}

module.exports = { MARKER_NAME, USERNAME_PREFIX, parseArgs, readPublicConfig, jwtClaims, makeCtx, runFlow, verifyAccess, cleanup, selfTest, newPassword };
if (require.main === module) main();
