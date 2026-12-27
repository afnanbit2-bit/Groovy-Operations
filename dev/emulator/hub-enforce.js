#!/usr/bin/env node
'use strict';
/* dev/emulator/hub-enforce.js: makes the two Hub BROWSER suites (hub-live.js, hub-screen.js) run with the hub-db RULES CANDIDATE ENFORCED. Local emulator and demo- project only.
   Why this shape (firebase-tools 13.35.1): the emulator enforces rules on the DEFAULT database only, and loads no rules from a firebase.json whose "firestore" is an array.
   So (1) the rules are PUT to /emulator/v1/projects/<id>:securityRules at the start of each suite, (2) the page is pointed at the default database through the existing
   emulator-only seam env.hubDatabase '(default)' (js/hub-data.js hubdbOpen: still refuses unless mode is emulator, host is local and the project is demo-), and (3) seed data
   is written with the emulator's "Bearer owner" bypass while everything a browser does goes through real signed-in users, so the rules decide.
   The default database also holds the app's own collections (user_accounts ...), which firestore.hub.rules (hub-db only) would deny; the PUT therefore appends ONE extra
   match that opens every collection whose id does NOT start with hub_. The hub_ collections get exactly the candidate's rules and nothing else (proved inside each run by proof()). */
const fs = require('fs');
const path = require('path');
const HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const PROJECT = 'demo-groovy-ops';   // the project id js/env.js gives the page in emulator mode
const FILE = path.join(__dirname, '..', '..', 'rules-candidates', 'hub-db', 'firestore.hub.rules');
const OTHER = "\n// ---- test harness only (dev/emulator/hub-enforce.js): the app's own collections in the default database stay open; hub_ collections get ONLY the rules above ----\nmatch /{col}/{doc=**} { allow read, write: if !col.matches('hub_.*'); }\n";
const PASSWORD = 'Zq7!Kv3#Lm9$Local';

function guard() {
  for (const h of [HOST, AUTH]) if (!/^(127\.0\.0\.1|localhost):\d+$/.test(h)) throw new Error('REFUSED: the emulator host must be local, got ' + h);
}
function composed() {
  const t = fs.readFileSync(FILE, 'utf8').replace(/\s+$/, '');
  if (!/\n}\n}$/.test(t)) throw new Error('unexpected end of the rules candidate');
  return t.slice(0, t.length - 4) + OTHER + '}\n}\n';
}
async function load() {
  guard();
  const r = await fetch('http://' + HOST + '/emulator/v1/projects/' + PROJECT + ':securityRules', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: composed() }] } }) });
  if (!r.ok) throw new Error('loading rules failed: ' + r.status + ' ' + (await r.text()).slice(0, 200));
}
/* made-up sign-in user in the emulator's Auth; returns { uid, idToken } */
async function user(name) {
  guard();
  const base = 'http://' + AUTH + '/identitytoolkit.googleapis.com/v1/accounts:';
  const body = JSON.stringify({ email: name + '@groovy.op', password: PASSWORD, displayName: name, returnSecureToken: true });
  let j = await (await fetch(base + 'signUp?key=demo', { method: 'POST', headers: { 'content-type': 'application/json' }, body })).json();
  if (j.error && /EMAIL_EXISTS/.test(j.error.message)) j = await (await fetch(base + 'signInWithPassword?key=demo', { method: 'POST', headers: { 'content-type': 'application/json' }, body })).json();
  if (!j.idToken) throw new Error('auth user ' + name);
  return { uid: j.localId, idToken: j.idToken };
}
const fsv = (v) => typeof v === 'string' ? { stringValue: v } : Array.isArray(v) ? { arrayValue: { values: v.map(fsv) } } : v instanceof Date ? { timestampValue: v.toISOString() } : { mapValue: { fields: {} } };
async function ownerPut(col, id, data) {   // the emulator's bypass token: seed only, never what a browser does
  guard();
  const r = await fetch('http://' + HOST + '/v1/projects/' + PROJECT + '/databases/(default)/documents/' + col + '/' + id, { method: 'PATCH', headers: { 'content-type': 'application/json', authorization: 'Bearer owner' }, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, fsv(v)])) }) });
  if (!r.ok) throw new Error('seed ' + col + '/' + id + ' ' + r.status);
}
/* The proof, run from the PAGE (a fetch inside the browser, the way the app talks to the emulator), with real signed-in users:
   a = a member of group `gid`, b = a signed-in person who is NOT a member, `ownerAuth` not needed. Returns [{name, ok, note}] to be turned into steps.
   Every refusal must be 403 (PERMISSION_DENIED) and the one normal send must be 200, so a pass cannot mean "the emulator was open". */
async function proof(page, o) {
  return page.evaluate(async (p) => {
    const base = 'http://' + p.host + '/v1/projects/' + p.project + '/databases/(default)/documents';
    const msgs = base + '/hub_groups/' + p.gid + '/messages';
    const call = async (url, method, tok, body) => { const h = { 'content-type': 'application/json' }; if (tok) h.authorization = 'Bearer ' + tok; const r = await fetch(url, { method, headers: h, body: body ? JSON.stringify(body) : undefined }); return r.status; };
    const commit = (tok, id, author) => call(base + ':commit', 'POST', tok, { writes: [{ update: { name: 'projects/' + p.project + '/databases/(default)/documents/hub_groups/' + p.gid + '/messages/' + id, fields: { author: { stringValue: author }, text: { stringValue: 'enforcement probe' }, kind: { stringValue: 'text' } } }, updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }], currentDocument: { exists: false } }] });
    const out = [];
    const add = (name, got, want) => out.push({ name, ok: got === want, note: 'status ' + got + ' (wanted ' + want + ')' });
    add('unsigned read of a group\'s messages is refused', await call(msgs, 'GET', null), 403);
    add('unsigned write of a message is refused', await commit(null, 'probe-u', p.member.name), 403);
    add('a signed-in person who is not in the group cannot read its messages', await call(msgs, 'GET', p.outsider.idToken), 403);
    add('a signed-in person who is not in the group cannot post to it', await commit(p.outsider.idToken, 'probe-o', p.outsider.name), 403);
    add('a member cannot post as somebody else', await commit(p.member.idToken, 'probe-x', p.outsider.name), 403);
    add('a member\'s normal send (own name, server time) is accepted', await commit(p.member.idToken, 'probe-ok-' + p.tag, p.member.name), 200);
    add('the member reads the group\'s messages', await call(msgs, 'GET', p.member.idToken), 200);
    add('the member cannot add another person to the group (members are owner-written)', await call(base + '/hub_groups/' + p.gid + '?updateMask.fieldPaths=members', 'PATCH', p.member.idToken, { fields: { members: { arrayValue: { values: [{ stringValue: p.member.name }, { stringValue: p.outsider.name }] } } } }), 403);
    return out;
  }, { host: HOST, project: PROJECT, gid: o.gid, tag: o.tag || 'x', member: o.member, outsider: o.outsider });
}
module.exports = { load, composed, user, ownerPut, proof, PROJECT, HOST, AUTH, PASSWORD, guard };
if (require.main === module) load().then(() => console.log('hub rules (enforced) loaded for ' + PROJECT)).catch((e) => { console.error(e.message); process.exit(1); });
