#!/usr/bin/env node
'use strict';
/* Firestore rules publisher for project groovy-gatepass, run by .github/workflows/publish-firestore-rules.yml.
   Implements docs/claude/rules-publish-protocol.md: fetch live, STOP on an unexpected live md5 (rule b), save the
   rollback copy (rule e), block check (rule d), deploy = crude strip (who/how 3), release, re-fetch and verify.

   Everything comes from the environment (never from interpolated shell text):
     MODE                    fetch | check | publish
     FIREBASE_RULES_SA_KEY   service-account key JSON (GitHub Environment secret), or
     GOOGLE_ACCESS_TOKEN     a ready access token (the Cloud Shell fallback, cloudshell.sh)
     PROJECT_ID              default groovy-gatepass
     OUT_DIR                 where the result files go (default ./rules-publish-out)
     CANDIDATE_FILE          path of the candidate rules file (check, publish)
     EXPECTED_LIVE_MD5       md5 the caller believes is live = last ledger row (check, publish)
     EXPECTED_CANDIDATE_MD5  md5 of the crude-stripped candidate the caller verified (required for publish)
     ALLOW_REMOVED_BLOCKS    comma list of match paths removed on purpose, or ALL (a rollback)
     WHO, WHAT               ledger columns
     SHELL_STRIP_MD5         md5 of the protocol's grep|sed|grep pipeline on the candidate (cross-check of lib.js)
     AST_TOOL                optional path of tools/rules/ast.js (node count, information only)
     RULES_API_BASE, GOOGLE_TOKEN_URL   test hooks (mock server)
   Exit codes: 0 done · 10 live md5 is not the expected one · 11 candidate md5 mismatch / bad input · 12 block missing
   · 13 compile error or sanity failure · 14 compiled size over the 256,000 B cap · 20 auth / API error
   · 30 released but verification FAILED (look at once). */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const L = require('./lib');
const G = require('./google');

const env = process.env;
const MODE = (env.MODE || '').trim();
const PROJECT = (env.PROJECT_ID || 'groovy-gatepass').trim();
const OUT = path.resolve(env.OUT_DIR || 'rules-publish-out');
const result = { tool: 'rules-publish', version: 1, mode: MODE, project: PROJECT, status: 'started', stop: null, exit: null, startedAt: new Date().toISOString(), who: (env.WHO || '').trim(), what: (env.WHAT || '').trim(), warnings: [], steps: [] };
const log = m => { console.log(m); result.steps.push(m); };
const warn = m => { console.log('WARNING: ' + m); result.warnings.push(m); };

function finish(status, exit, stop, message) {
  result.status = status; result.exit = exit; result.stop = stop || null; result.message = message || null; result.endedAt = new Date().toISOString();
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(result, null, 2) + '\n');
  fs.writeFileSync(path.join(OUT, 'summary.md'), summary());
  console.log('\n' + (exit === 0 ? 'OK' : 'STOP') + ' [' + (stop || status) + '] ' + (message || ''));
  process.exit(exit);
}

function summary() {
  const r = result, o = [];
  o.push('## Firestore rules ' + r.mode + ': ' + (r.exit === 0 ? 'OK' : 'STOPPED (' + r.stop + ')'));
  if (r.message) o.push('', r.message);
  o.push('', '| | |', '|---|---|');
  if (r.live) o.push('| live before | `' + r.live.md5 + '` · ' + L.num(r.live.bytes) + ' B · ' + r.live.rulesetName + ' · released ' + r.live.updateTime + ' |', '| rollback file | `' + r.live.file + '` |');
  if (r.expectedLiveMd5) o.push('| expected live | `' + r.expectedLiveMd5 + '` |');
  if (r.candidate) o.push('| candidate (stripped) | `' + r.candidate.md5 + '` · ' + L.num(r.candidate.bytes) + ' B' + (r.candidate.nodes ? ' · ' + L.num(r.candidate.nodes) + ' nodes (live ' + L.num(r.live.nodes || 0) + ')' : ' · node count: headroom unknown') + ' |');
  if (r.blocks) o.push('| match blocks | live ' + r.blocks.liveCount + ', candidate ' + r.blocks.candCount + ', added ' + r.blocks.added.length + ', missing ' + r.blocks.missing.length + ', waived ' + r.blocks.waived.length + ' |');
  if (r.released) o.push('| live after | `' + r.released.md5 + '` · ' + r.released.rulesetName + ' · released ' + r.released.updateTime + ' |');
  if (r.blocks && r.blocks.missing.length) o.push('', 'Missing blocks:', ...r.blocks.missing.map(b => '- `' + b + '`'));
  if (r.blocks && r.blocks.added.length) o.push('', 'Added blocks:', ...r.blocks.added.map(b => '- `' + b + '`'));
  if (r.warnings.length) o.push('', 'Warnings:', ...r.warnings.map(w => '- ' + w));
  if (r.ledgerRow) o.push('', 'LIVE LEDGER row (append to docs/claude/rules-publish-protocol.md):', '', '```', r.ledgerRow, '```');
  return o.join('\n') + '\n';
}

function nodeCount(file) {
  const tool = env.AST_TOOL;
  if (!tool || !fs.existsSync(tool)) return null;
  try { const j = JSON.parse(cp.execFileSync(process.execPath, [tool, file], { encoding: 'utf8', timeout: 60000 }).trim().split('\n').pop()); return Number.isFinite(j.nodes) ? j.nodes : null; }
  catch (e) { warn('node count failed: ' + String(e.message).split('\n')[0]); return null; }
}

async function main() {
  if (['fetch', 'check', 'publish'].indexOf(MODE) < 0) finish('bad-input', 11, 'BAD_INPUT', 'MODE must be fetch, check or publish');
  const md5re = /^[0-9a-f]{32}$/;
  const expLive = (env.EXPECTED_LIVE_MD5 || '').trim().toLowerCase();
  const expCand = (env.EXPECTED_CANDIDATE_MD5 || '').trim().toLowerCase();
  if (MODE !== 'fetch') {
    if (!md5re.test(expLive)) finish('bad-input', 11, 'BAD_INPUT', 'EXPECTED_LIVE_MD5 must be the 32-hex md5 of the last LIVE LEDGER row');
    if (!env.CANDIDATE_FILE || !fs.existsSync(env.CANDIDATE_FILE)) finish('bad-input', 11, 'BAD_INPUT', 'candidate file not found');
    if (MODE === 'publish' && !md5re.test(expCand)) finish('bad-input', 11, 'BAD_INPUT', 'EXPECTED_CANDIDATE_MD5 (md5 of the crude-stripped candidate you verified) is required to publish');
    if (MODE === 'publish' && (!result.who || !result.what)) finish('bad-input', 11, 'BAD_INPUT', 'WHO and WHAT are required to publish (ledger columns)');
  }
  result.expectedLiveMd5 = expLive || null;
  fs.mkdirSync(OUT, { recursive: true });

  // ── auth ──
  let api;
  try {
    if ((env.GOOGLE_ACCESS_TOKEN || '').trim()) {
      // a person's own short-lived token (Cloud Shell: gcloud auth print-access-token). User tokens need a quota project.
      result.serviceAccount = 'user access token';
      api = G.rulesClient(env.GOOGLE_ACCESS_TOKEN.trim(), PROJECT, { apiBase: env.RULES_API_BASE, userProject: PROJECT });
      log('using the access token given in GOOGLE_ACCESS_TOKEN');
    } else {
      const t = await G.accessToken(env.FIREBASE_RULES_SA_KEY || '', { tokenUrl: env.GOOGLE_TOKEN_URL });
      result.serviceAccount = t.email;
      api = G.rulesClient(t.token, PROJECT, { apiBase: env.RULES_API_BASE });
      log('authenticated as ' + t.email);
    }
  } catch (e) { finish('error', 20, 'AUTH', e.message); }

  // ── a. fetch live, e. save the rollback copy (always, also when the run stops later) ──
  let live;
  try { live = await G.fetchLive(api); } catch (e) { finish('error', 20, e.status === 401 || e.status === 403 ? 'AUTH' : 'API_ERROR', 'could not fetch the live ruleset: ' + e.message); }
  const now = new Date();
  const liveMd5 = L.md5(live.content);
  const liveFile = L.rollbackName(now, liveMd5);
  fs.writeFileSync(path.join(OUT, liveFile), live.content);
  result.live = { md5: liveMd5, bytes: L.bytes(live.content), rulesetName: live.rulesetName, updateTime: live.updateTime, file: liveFile };
  log('live: md5 ' + liveMd5 + ', ' + L.num(result.live.bytes) + ' B, ' + live.rulesetName + ', released ' + live.updateTime);
  log('rollback copy saved: ' + liveFile);
  result.live.nodes = nodeCount(path.join(OUT, liveFile));
  if (MODE === 'fetch') finish('fetched', 0, null, 'live md5 ' + liveMd5 + ' (' + L.num(result.live.bytes) + ' B)');

  // ── b. live must be what the caller thinks it is ──
  if (liveMd5 !== expLive) finish('stopped', 10, 'LIVE_MD5_MISMATCH', 'Live is ' + liveMd5 + ', expected ' + expLive + '. Someone else published. Take the saved live text as the new base, add the missed ledger row, rebuild the candidate. Nothing was changed.');
  log('live md5 equals the expected md5');

  // ── candidate: crude strip = the deploy file ──
  const deploy = L.crudeStrip(fs.readFileSync(env.CANDIDATE_FILE, 'utf8'));
  const candMd5 = L.md5(deploy);
  fs.writeFileSync(path.join(OUT, 'candidate.stripped.rules'), deploy);
  result.candidate = { md5: candMd5, bytes: L.bytes(deploy), source: env.CANDIDATE_SOURCE || env.CANDIDATE_FILE };
  log('candidate (stripped): md5 ' + candMd5 + ', ' + L.num(result.candidate.bytes) + ' B');
  const shellMd5 = (env.SHELL_STRIP_MD5 || '').trim().toLowerCase();
  if (shellMd5 && shellMd5 !== candMd5) finish('error', 11, 'STRIP_MISMATCH', 'The strip in lib.js gives ' + candMd5 + ' but the protocol\'s shell pipeline gives ' + shellMd5 + '. Tool bug: nothing was changed.');
  if (expCand && candMd5 !== expCand) finish('stopped', 11, 'CANDIDATE_MD5_MISMATCH', 'The stripped candidate is ' + candMd5 + ', the caller verified ' + expCand + '. The file on the ref is not the one that was checked. Nothing was changed.');
  if (candMd5 === liveMd5) finish('noop', 0, 'ALREADY_LIVE', 'The candidate is byte-identical to live. Nothing to publish.');

  const san = L.sanity(deploy);
  san.warnings.forEach(warn);
  if (san.errors.length) finish('stopped', 13, 'SANITY', 'Candidate refused: ' + san.errors.join('; ') + '. Nothing was changed.');

  // ── d. block check ──
  const allowed = (env.ALLOW_REMOVED_BLOCKS || '').split(',').map(s => s.trim()).filter(Boolean);
  result.blocks = L.compareBlocks(live.content, deploy, allowed);
  log('match blocks: live ' + result.blocks.liveCount + ', candidate ' + result.blocks.candCount + ', added ' + result.blocks.added.length + ', missing ' + result.blocks.missing.length + ', waived ' + result.blocks.waived.length);
  if (result.blocks.waived.length) warn('blocks removed on purpose (write them in the ledger row): ' + result.blocks.waived.join(', '));
  if (result.blocks.missing.length) finish('stopped', 12, 'MISSING_BLOCKS', 'The candidate lacks ' + result.blocks.missing.length + ' match block(s) that are live: ' + result.blocks.missing.join(', ') + '. Nothing was changed.');

  // ── f. size: node count if the counter is there (information; the server is the judge) ──
  result.candidate.nodes = nodeCount(path.join(OUT, 'candidate.stripped.rules'));
  if (result.candidate.nodes && result.live.nodes) log('AST nodes: live ' + L.num(result.live.nodes) + ', candidate ' + L.num(result.candidate.nodes) + ' (19,963 was refused at 272,411 B)');
  else warn('node count not available: compiled-size headroom unknown until the release is attempted');
  if (result.candidate.nodes && result.candidate.nodes >= 19963) warn('candidate has ' + result.candidate.nodes + ' nodes; 19,963 was refused: expect the size refusal');

  // ── compile test (nothing stored) ──
  try {
    const t = await api.test(deploy);
    const issues = (t && t.issues) || [];
    const fmt = i => '[' + String(i.severity || '?')[0] + '] ' + ((i.sourcePosition && i.sourcePosition.line) || '?') + ':' + ((i.sourcePosition && i.sourcePosition.column) || '?') + ' ' + i.description;
    issues.filter(i => i.severity !== 'ERROR').map(fmt).forEach(warn);
    const errs = issues.filter(i => i.severity === 'ERROR').map(fmt);
    result.compile = { issues: issues.length, errors: errs };
    if (errs.length) finish('stopped', 13, 'COMPILE_ERROR', 'Compilation errors: ' + errs.slice(0, 10).join(' · ') + '. Nothing was changed.');
    log('compile test: no errors');
  } catch (e) {
    const c = L.classifyApiError(e.status, e.body);
    if (c.code === 'SIZE_CAP') finish('stopped', 14, 'SIZE_CAP', sizeMsg(e, c));
    if (MODE === 'check' && c.code === 'AUTH') warn('compile test skipped: this service account may not call :test (read-only key)');
    else finish('error', c.exit, c.code, 'compile test: ' + L.messageOf(e.body || e.message) + '. Nothing was changed.');
  }
  if (MODE === 'check') finish('checked', 0, null, 'All checks passed. Candidate ' + candMd5 + ' on live ' + liveMd5 + '. Nothing was changed (the compiled-size cap is only known at release).');

  // ── release ──
  let created = null;
  try { created = (await api.createRuleset(deploy)).name; log('ruleset created: ' + created); }
  catch (e) { const c = L.classifyApiError(e.status, e.body); finish(c.code === 'SIZE_CAP' ? 'stopped' : 'error', c.exit, c.code, c.code === 'SIZE_CAP' ? sizeMsg(e, c) : 'create ruleset: ' + L.messageOf(e.body || e.message) + '. Nothing was released.'); }
  result.createdRuleset = created;

  // narrow the race: live must still be the ruleset fetched above
  try {
    const rel = await api.getRelease();
    if (rel.rulesetName !== live.rulesetName) { await dropOrphan(api, created); finish('stopped', 10, 'LIVE_MD5_MISMATCH', 'Live changed during this run (now ' + rel.rulesetName + '). Someone else published. Nothing was released by this run.'); }
  } catch (e) { await dropOrphan(api, created); finish('error', 20, 'API_ERROR', 'could not re-read the release before updating it: ' + e.message + '. Nothing was released.'); }

  try { await api.patchRelease(created); log('release updated -> ' + created); }
  catch (e) {
    const c = L.classifyApiError(e.status, e.body);
    let still = null; try { still = await G.fetchLive(api); } catch (e2) { /* reported below */ }
    const unchanged = still && L.md5(still.content) === liveMd5;
    await dropOrphan(api, created);
    const tail = unchanged ? ' Live re-fetched: still ' + liveMd5 + '. Nothing was released.' : ' LIVE COULD NOT BE CONFIRMED UNCHANGED: fetch it now.';
    finish(c.code === 'SIZE_CAP' ? 'stopped' : 'error', unchanged ? c.exit : 30, c.code, (c.code === 'SIZE_CAP' ? sizeMsg(e, c) : 'update release: ' + L.messageOf(e.body || e.message) + '.') + tail);
  }

  // ── after publish 1: re-fetch, md5 must equal what was deployed ──
  let after;
  try { after = await G.fetchLive(api); } catch (e) { finish('error', 30, 'VERIFY_FAILED', 'RELEASED, but the re-fetch failed: ' + e.message + '. Fetch live now and compare with ' + candMd5 + '.'); }
  const afterMd5 = L.md5(after.content);
  result.released = { md5: afterMd5, bytes: L.bytes(after.content), rulesetName: after.rulesetName, updateTime: after.updateTime };
  if (afterMd5 !== candMd5 || after.rulesetName !== created) finish('error', 30, 'VERIFY_FAILED', 'RELEASED, but live is ' + afterMd5 + ' (' + after.rulesetName + '), not the deployed ' + candMd5 + ' (' + created + '). Say so at once. Rollback file: ' + liveFile + '.');
  const at = after.updateTime ? new Date(after.updateTime) : new Date();
  result.ledgerRow = L.ledgerRow({ releasedAt: isNaN(at) ? new Date() : at, who: result.who, md5: afterMd5, bytes: result.released.bytes, what: result.what + (result.blocks.waived.length ? ' (blocks removed on purpose: ' + result.blocks.waived.join(', ') + ')' : ''), rollbackFile: liveFile });
  log('verified: live md5 ' + afterMd5 + ' equals the deployed md5');
  finish('published', 0, null, 'Published ' + afterMd5 + ' (' + L.num(result.released.bytes) + ' B) at ' + after.updateTime + '. Rollback file: ' + liveFile + '.');
}

function sizeMsg(e, c) {
  return 'REFUSED on compiled size: ' + L.messageOf(e.body || e.message) + (c.compiledBytes ? ' (' + L.num(c.compiledBytes) + ' B, ' + L.num(c.compiledBytes - 256000) + ' over the 256,000 B cap)' : ' (cap 256,000 B)') + '. Every new rule must be paid for: shrink the candidate.';
}
async function dropOrphan(api, name) {
  if (!name) return;
  try { await api.deleteRuleset(name); log('unreleased ruleset deleted: ' + name); result.orphanDeleted = true; }
  catch (e) { warn('unreleased ruleset left behind: ' + name + ' (' + String(e.message).slice(0, 120) + ')'); result.orphanDeleted = false; }
}

main().catch(e => finish('error', 20, 'CRASH', String((e && e.stack) || e).slice(0, 800)));
