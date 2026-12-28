#!/usr/bin/env node
/* dev/emulator/rules-proof.js: proves the running emulator ENFORCES the repo's firestore.rules (and is not in "allow everything" mode).
     PASS = a write with no sign-in is refused (403, the rules said false), a write with the emulator-only admin bypass (what seed.js uses) is accepted,
            a read with no sign-in of a collection the rules close is refused. Local only: refuses any host that is not 127.0.0.1.
   Ports: EMU_FS_PORT (default 8080). Exit code 0 = enforced, 1 = not. It writes one document (settings/zz_rules_proof) and deletes it again. */
'use strict';
const HOST = '127.0.0.1:' + (process.env.EMU_FS_PORT || 8080);
const DOCS = 'http://' + HOST + '/v1/projects/demo-groovy-ops/databases/(default)/documents';
const body = JSON.stringify({ fields: { a: { stringValue: 'proof' } } });
const H = { 'content-type': 'application/json' };
(async () => {
  const rows = [];
  const chk = (n, ok, note) => { rows.push(ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (note ? ' | ' + note : '')); };
  const anonW = await fetch(DOCS + '/settings/zz_rules_proof', { method: 'PATCH', headers: H, body });
  chk('a write with no sign-in is refused by the rules', anonW.status === 403, 'HTTP ' + anonW.status);
  const adminW = await fetch(DOCS + '/settings/zz_rules_proof', { method: 'PATCH', headers: Object.assign({ authorization: 'Bearer owner' }, H), body });
  chk('the admin bypass (seeding) is accepted', adminW.status === 200, 'HTTP ' + adminW.status);
  const anonR = await fetch(DOCS + '/settings/zz_rules_proof');
  chk('a read with no sign-in is refused', anonR.status === 403, 'HTTP ' + anonR.status);
  await fetch(DOCS + '/settings/zz_rules_proof', { method: 'DELETE', headers: { authorization: 'Bearer owner' } });
  const bad = rows.filter(r => !r).length;
  console.log(bad ? 'NOT ENFORCED: the emulator is answering with open rules' : 'ENFORCED: the emulator is running firestore.rules');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error('could not reach the emulator on ' + HOST + ': ' + e.message); process.exit(2); });
