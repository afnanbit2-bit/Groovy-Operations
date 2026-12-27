#!/usr/bin/env node
/* dev/emulator/hub-rules.js: loads the hub-db RULES CANDIDATE (rules-candidates/hub-db/firestore.hub.rules) into the LOCAL Firestore emulator for ONE demo- project
   (default demo-hubdb), so that tests/hub-data-emulator.js runs against the real rules. Why the default database: the emulator (firebase-tools 13) enforces
   rules on the default database only, a named database such as hub-db is open there, so the rules test asks js/hub-data.js for the default database of
   this separate project (env.hubDatabase, emulator only). Refuses anything but a local emulator and a demo- project. Nothing is published anywhere.
     node dev/emulator/hub-rules.js          (emulator on 127.0.0.1:8080; project demo-hubdb)
   or require('./hub-rules').load(project) -> Promise */
'use strict';
const fs = require('fs');
const path = require('path');
const HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const FILE = path.join(__dirname, '..', '..', 'rules-candidates', 'hub-db', 'firestore.hub.rules');

function rules() { return fs.readFileSync(FILE, 'utf8'); }
async function load(project) {
  const PROJECT = project || process.env.EMU_PROJECT || 'demo-hubdb';
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(HOST)) throw new Error('REFUSED: the emulator host must be local, got ' + HOST);
  if (PROJECT.indexOf('demo-') !== 0) throw new Error('REFUSED: the project must be a demo- project, got ' + PROJECT);
  const r = await fetch('http://' + HOST + '/emulator/v1/projects/' + PROJECT + ':securityRules', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: rules() }] } }) });
  if (!r.ok) throw new Error('loading rules failed: ' + r.status + ' ' + (await r.text()).slice(0, 200));
  return true;
}
/* Empties the (default) database of that demo- project in the emulator (an earlier run's groups must not count as this run's). */
async function clear(project) {
  const P = project || process.env.EMU_PROJECT || 'demo-hubdb';
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(HOST) || P.indexOf('demo-') !== 0) throw new Error('REFUSED: local emulator and demo- project only');
  let r;
  for (let i = 0; i < 4; i++) { r = await fetch('http://' + HOST + '/emulator/v1/projects/' + P + '/databases/(default)/documents', { method: 'DELETE' }); if (r.ok) return true; await new Promise((ok) => setTimeout(ok, 300)); }
  throw new Error('clearing failed: ' + r.status);
}
module.exports = { load, rules, clear };
if (require.main === module) load().then(() => console.log('hub-db rules candidate loaded into the emulator (' + PROJECT + ')')).catch((e) => { console.error(e.message); process.exit(1); });
