#!/usr/bin/env node
'use strict';
/* Turns one request file (rules-publish-requests/<id>.json, pushed to main by a session) into the body of the
   workflow_dispatch call the relay job makes. Validates hard: only known keys, only safe characters.
     node tools/rules/publish/request.js <file> <ref to run the workflow on>   -> JSON on stdout, exit 1 + reason on a bad file */
const fs = require('fs'), path = require('path');

const KEYS = ['mode', 'candidate_ref', 'candidate_path', 'expected_live_md5', 'expected_candidate_md5', 'who', 'what_changed', 'allow_removed_blocks'];
function build(file, text, ref) {
  const id = path.basename(file).replace(/\.json$/, '');
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(id)) throw new Error('bad request file name (letters, digits, . _ - only, at most 80): ' + id);
  let j; try { j = JSON.parse(text); } catch (e) { throw new Error('not JSON'); }
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('not a JSON object');
  const inputs = { request_id: id };
  for (const k of Object.keys(j)) {
    if (KEYS.indexOf(k) < 0) throw new Error('unknown key: ' + k);
    if (typeof j[k] !== 'string') throw new Error(k + ' must be a string');
    if (j[k].length > 400 || /[\u0000-\u001f]/.test(j[k])) throw new Error(k + ' is too long or has control characters');
    inputs[k] = j[k];
  }
  if (['fetch', 'check', 'publish'].indexOf(inputs.mode) < 0) throw new Error('mode must be fetch, check or publish');
  if (inputs.mode !== 'fetch') {
    if (!/^[0-9a-f]{32}$/.test(inputs.expected_live_md5 || '')) throw new Error('expected_live_md5 must be 32 hex');
    if (!/^[A-Za-z0-9._\/-]{1,200}$/.test(inputs.candidate_ref || '') || /\.\./.test(inputs.candidate_ref)) throw new Error('bad candidate_ref');
    if (!/^[A-Za-z0-9._\/-]{1,200}$/.test(inputs.candidate_path || '') || /\.\.|^\//.test(inputs.candidate_path)) throw new Error('bad candidate_path');
  }
  if (inputs.mode === 'publish' && !/^[0-9a-f]{32}$/.test(inputs.expected_candidate_md5 || '')) throw new Error('expected_candidate_md5 must be 32 hex to publish');
  if (inputs.mode === 'publish' && (!inputs.who || !inputs.what_changed)) throw new Error('who and what_changed are required to publish');
  return { ref, inputs };
}
module.exports = { build };
if (require.main === module) {
  try { process.stdout.write(JSON.stringify(build(process.argv[2], fs.readFileSync(process.argv[2], 'utf8'), process.argv[3] || 'main')) + '\n'); }
  catch (e) { console.error('request refused (' + process.argv[2] + '): ' + e.message); process.exit(1); }
}
