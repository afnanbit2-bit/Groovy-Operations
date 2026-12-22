#!/usr/bin/env node
'use strict';
/* A request file (rules-publish-requests/<id>.json, pushed to main by a session). Validates hard: only known keys,
   only safe characters. Two shapes:

   PATCH (the normal way: applied to whatever is live when the run releases)
     {"mode":"publish","who":"Afnan's Claude","what_changed":"...","session":"afnan",
      "patch":{"edits":[{"old_text":"...","new_text":"...","label":"..."}],"transform":["diet"]},
      "pin_result_md5":"","max_nodes":"","allow_removed_blocks":"","override_lock":"","expires_at":"2026-12-22T14:00:00Z",
      "database":"hrm-db"}      <- optional; absent = "(default)", exactly the behaviour before named databases

   SNAPSHOT (a finished file; only for a rollback or a rewrite. It needs the live md5 it was built on and STOPS when
   live has moved)
     {"mode":"publish","candidate_ref":"<full sha>","candidate_path":"rules-candidates/x.rules",
      "expected_live_md5":"...","expected_candidate_md5":"...","who":"...","what_changed":"..."}

     node request.js <file> <ref the workflow runs on> <sha that holds the file>   -> workflow_dispatch body on stdout
     node request.js --print <file>                                                -> the normalised request (a check)
   The relay only passes mode, request_id and request_sha: the run reads the file itself from that commit. */
const fs = require('fs'), path = require('path');
const L = require('./lib');

const STR = ['mode', 'candidate_ref', 'candidate_path', 'expected_live_md5', 'expected_candidate_md5', 'who', 'what_changed', 'allow_removed_blocks',
  'session', 'pin_result_md5', 'max_nodes', 'override_lock', 'expires_at', 'database'];
// "(default)" or a named database id (Firestore: lowercase letters, digits, hyphens, 4-63 chars, starts with a letter)
const DB = /^(\(default\)|[a-z][a-z0-9-]{2,61}[a-z0-9])$/;
const MD5 = /^[0-9a-f]{32}$/;

function idOf(file) {
  const id = path.basename(file).replace(/\.json$/, '');
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(id)) throw new Error('bad request file name (letters, digits, . _ - only, at most 80): ' + id);
  return id;
}

/* text of a request file -> the normalised request object every later step uses. Throws with the reason. */
function normalize(id, text) {
  if (text.length > 400000) throw new Error('the request file is larger than 400,000 characters');
  let j; try { j = JSON.parse(text); } catch (e) { throw new Error('not JSON'); }
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('not a JSON object');
  const r = { id };
  for (const k of STR) r[k] = '';
  for (const k of Object.keys(j)) {
    if (k === 'patch') continue;
    if (STR.indexOf(k) < 0) throw new Error('unknown key: ' + k);
    if (typeof j[k] !== 'string') throw new Error(k + ' must be a string');
    if (j[k].length > 400 || /[\u0000-\u001f]/.test(j[k])) throw new Error(k + ' is too long or has control characters');
    r[k] = j[k].trim();
  }
  if (['fetch', 'check', 'publish'].indexOf(r.mode) < 0) throw new Error('mode must be fetch, check or publish');
  if (!r.database) r.database = '(default)';
  if (!DB.test(r.database)) throw new Error('database must be (default) or a database id such as hrm');
  r.patch = null;
  if (j.patch !== undefined) { try { r.patch = L.validatePatch(j.patch); } catch (e) { throw new Error('patch: ' + e.message); } }
  const snapshot = !!(r.candidate_ref || r.candidate_path);
  if (r.mode === 'fetch') { if (r.patch || snapshot) throw new Error('a fetch takes no patch and no candidate'); return r; }
  if (r.patch && snapshot) throw new Error('give a patch OR a candidate file, not both');
  if (!r.patch && !snapshot) throw new Error('give a patch (edits / transform), or candidate_ref + candidate_path for a snapshot');
  if (snapshot) {
    if (!MD5.test(r.expected_live_md5)) throw new Error('expected_live_md5 must be 32 hex (a snapshot is built on one live text)');
    if (!/^[A-Za-z0-9._\/-]{1,200}$/.test(r.candidate_ref) || /\.\./.test(r.candidate_ref)) throw new Error('bad candidate_ref');
    if (!/^[A-Za-z0-9._\/-]{1,200}$/.test(r.candidate_path) || /\.\.|^\//.test(r.candidate_path)) throw new Error('bad candidate_path');
    if (r.mode === 'publish' && !MD5.test(r.expected_candidate_md5)) throw new Error('expected_candidate_md5 must be 32 hex to publish');
    if (r.pin_result_md5) throw new Error('pin_result_md5 is for patches (a snapshot has expected_candidate_md5)');
  } else {
    if (r.expected_candidate_md5) throw new Error('expected_candidate_md5 is for snapshots: a patch uses pin_result_md5');
    if (r.expected_live_md5 && !MD5.test(r.expected_live_md5)) throw new Error('expected_live_md5 must be 32 hex');
    if (r.pin_result_md5 && !MD5.test(r.pin_result_md5)) throw new Error('pin_result_md5 must be 32 hex');
  }
  if (r.max_nodes && !/^[1-9][0-9]{3,5}$/.test(r.max_nodes)) throw new Error('max_nodes must be a whole number');
  if (r.session && ['afnan', 'ammar'].indexOf(r.session) < 0) throw new Error('session must be afnan or ammar');
  if (r.expires_at && !L.parseInstant(r.expires_at)) throw new Error('expires_at must be a UTC time like 2026-12-22T14:00:00Z');
  if (r.mode === 'publish' && (!r.who || !r.what_changed)) throw new Error('who and what_changed are required to publish');
  return r;
}

/* The body of the workflow_dispatch call the relay job makes. */
function build(file, text, ref, sha) {
  const r = normalize(idOf(file), text);
  if (!/^[0-9a-f]{40}$/.test(sha || '')) throw new Error('the commit sha of the request file is missing');
  return { ref, inputs: { mode: r.mode, request_id: r.id, request_sha: sha, database: r.database } };
}

module.exports = { build, normalize, idOf, STR };
if (require.main === module) {
  const a = process.argv.slice(2);
  try {
    if (a[0] === '--print') { const r = normalize(idOf(a[1]), fs.readFileSync(a[1], 'utf8')); process.stdout.write(JSON.stringify(Object.assign({}, r, r.patch ? { patch: { edits: r.patch.edits.length + ' edit(s)', transform: r.patch.transform } } : {}), null, 2) + '\n'); }
    else process.stdout.write(JSON.stringify(build(a[0], fs.readFileSync(a[0], 'utf8'), a[1] || 'main', a[2])) + '\n');
  } catch (e) { console.error('request refused (' + (a[0] === '--print' ? a[1] : a[0]) + '): ' + e.message); process.exit(1); }
}
