#!/usr/bin/env node
'use strict';
/* Firestore rules publisher for project groovy-gatepass, run by .github/workflows/publish-firestore-rules.yml.
   Implements docs/claude/rules-publish-protocol.md.

   v2: a request is a PATCH (edits with exactly-once anchors and/or a proven behaviour-preserving transform). The patch
   is applied to whatever is live AT RUN TIME, so a publish by the other session in between no longer kills the run:
     PHASE=preview   no write key. Computes the result on the live text it is given and writes preview.json + summary:
                     this is what the reviewer reads before approving.
     PHASE=release   (after the approval) fetches live AGAIN, applies the SAME patch, runs every gate again and
                     releases. If live moved since the preview and the patch still applies cleanly and every gate
                     passes, it publishes: the approval is of the PATCH. `pin_result_md5` turns that off.
   A SNAPSHOT (a finished candidate file) still works, for rollbacks: it needs the live md5 it was built on and stops
   when live is anything else (rule b).

   Input = the request (REQUEST_FILE, written by resolve.js) and/or these environment variables (they win when set):
     MODE                    fetch | check | publish
     PHASE                   preview | release (default release = the whole run in one go, as cloudshell.sh does)
     FIREBASE_RULES_SA_KEY   service-account key JSON (GitHub Environment secret), or
     GOOGLE_ACCESS_TOKEN     a ready access token (the Cloud Shell fallback)
     LIVE_FILE, LIVE_META_FILE   preview / check only: the live text as a file (no Google call at all)
     PATCH_FILE              the patch as JSON {edits, transform}
     CANDIDATE_FILE, CANDIDATE_META_FILE, EXPECTED_LIVE_MD5, EXPECTED_CANDIDATE_MD5, SHELL_STRIP_MD5   snapshot
     PIN_RESULT_MD5          patch: publish only if the result has exactly this md5
     ALLOW_REMOVED_BLOCKS    comma list of match paths removed on purpose, or ALL (a rollback)
     MAX_COMPILED            compiled-size cap in bytes (default 256000, Google's); only the tests set it
     MAX_NODES               AST node ceiling (default 19300); the request's max_nodes can only lower it
     EXPIRES_AT              UTC instant after which the request is dead; APPROVAL_MINUTES (default 120) when not given
     PREVIEW_FILE            release: the preview.json the reviewer saw; REQUIRE_PREVIEW=1 refuses to release without
     LOCK_FILE, SESSION, OVERRIDE_LOCK   soft lock: NOTES.md text, who asks (afnan|ammar), reason to pass a foreign lock
     LEDGER_FILE             the workflow's LEDGER.md (names who published the live text, for conflict messages)
     WHO, WHAT               ledger columns
     PROJECT_ID, OUT_DIR, TOOLS_DIR (tools/rules), AST_TOOL, RULES_API_BASE, GOOGLE_TOKEN_URL (test hooks)
   Exit codes: 0 done · 10 live is not the expected md5 / keeps moving · 11 bad input or candidate md5 mismatch
   · 12 block missing · 13 compile error or sanity failure · 14 size: compiled cap or node ceiling · 15 request expired
   · 16 CONFLICT: the patch does not apply to live · 17 locked by the other session · 18 result is not the pinned md5
   · 19 transform not proven equivalent · 20 auth / API error · 30 released but verification FAILED (look at once). */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('./lib');
const G = require('./google');
const P = require('./patch');

const env = process.env;
const now = () => new Date();
const squeezeLine = q => q.pairs + ' match path + method pairs / ' + q.conditions + ' conditions identical when written out in full; worst case evaluated expressions ' + L.num(q.worstBefore) + ' -> ' + L.num(q.worstAfter) + ', pairs over 1,000: ' + q.overBefore + ' -> ' + q.overAfter + ', call depth ' + q.depth + ', ' + q.functions + ' functions';
let req = null;
if ((env.REQUEST_FILE || '').trim()) { try { req = JSON.parse(fs.readFileSync(env.REQUEST_FILE, 'utf8')); } catch (e) { req = { _bad: e.message }; } }
const pick = (name, key) => String(env[name] !== undefined && env[name] !== '' ? env[name] : (req && key && req[key]) || '').trim();
const MODE = pick('MODE', 'mode');
const PHASE = (env.PHASE || 'release').trim();
const PROJECT = (env.PROJECT_ID || 'groovy-gatepass').trim();
const DATABASE = (pick('DATABASE', 'database') || '(default)');   // '(default)' = exactly the behaviour before named databases
const NAMED = DATABASE !== '(default)';
const OUT = path.resolve(env.OUT_DIR || 'rules-publish-out');
const TOOLS = path.resolve(env.TOOLS_DIR || path.join(__dirname, '..'));
const OFFLINE = !!(env.LIVE_FILE || '').trim();
const md5re = /^[0-9a-f]{32}$/;
const result = { tool: 'rules-publish', version: 2, mode: MODE, phase: MODE === 'publish' ? PHASE : null, project: PROJECT, database: DATABASE, status: 'started', stop: null, exit: null, startedAt: now().toISOString(),
  request: req && !req._bad ? { id: req.id || null, source: req.source || null } : null, who: pick('WHO', 'who'), what: pick('WHAT', 'what_changed'), warnings: [], steps: [] };
const log = m => { console.log(m); result.steps.push(m); };
const warn = m => { console.log('WARNING: ' + m); result.warnings.push(m); };
let previewDiff = '';

function finish(status, exit, stop, message) {
  result.status = status; result.exit = exit; result.stop = stop || null; result.message = message || null; result.endedAt = now().toISOString();
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(result, null, 2) + '\n');
  fs.writeFileSync(path.join(OUT, 'summary.md'), summary());
  console.log('\n' + (exit === 0 ? 'OK' : 'STOP') + ' [' + (stop || status) + '] ' + (message || ''));
  process.exit(exit);
}

function summary() {
  const r = result, o = [], c = r.candidate;
  const head = r.status === 'previewed' ? 'PREVIEW, nothing published yet' : r.exit === 0 ? 'OK' : 'STOPPED (' + r.stop + ')';
  o.push('## Firestore rules ' + r.mode + ': ' + head);
  if (r.message) o.push('', r.message);
  if (r.status === 'previewed') {
    o.push('', '**Approving this run publishes the PATCH below.** On the live text of this preview the result is `' + c.md5 + '`.',
      r.pin ? 'The result is PINNED: if live has changed by the time of the release and the result is not exactly `' + r.pin + '`, the run stops.'
        : r.kind === 'patch' ? 'The release fetches live again. If someone else published in between, the SAME patch is applied to the newer live text and published, provided every anchor still matches exactly once and every check below passes again; the published md5 is then a different one and the result says so. If an anchor no longer matches, the run stops and nothing changes.'
          : 'This is a snapshot: the release stops if live is no longer `' + r.live.md5 + '`.',
      r.expiresAt ? 'The request dies at ' + r.expiresAt + ' (UTC): an approval after that publishes nothing.' : 'The request has no expiry time.');
  }
  o.push('', '| | |', '|---|---|');
  if (r.request && r.request.id) o.push('| request | `' + L.cell(r.request.id) + '` · ' + L.cell(r.who) + ' · ' + L.cell(r.what) + ' |');
  if (r.live) o.push('| live ' + (r.released ? 'before' : 'now') + ' | `' + r.live.md5 + '` · ' + L.num(r.live.bytes) + ' B' + (r.live.nodes ? ' · ' + L.num(r.live.nodes) + ' nodes' : '') + ' · released ' + r.live.updateTime + ' by ' + L.cell(r.live.publishedBy || 'unknown') + ' |',
    '| live text read from | ' + L.cell(r.live.note || 'Google, by this run') + ' |');
  if (r.live && r.live.file) o.push('| rollback file | `' + r.live.file + '` |');
  if (r.expectedLiveMd5) o.push('| expected live | `' + r.expectedLiveMd5 + '` |');
  if (r.patch) {
    if (r.patch.edits.length) o.push('| edits | ' + r.patch.edits.map(e => '#' + e.index + (e.label ? ' ' + L.cell(e.label) : '') + ' at line ' + e.line + ' (-' + e.removedBytes + ' B, +' + e.addedBytes + ' B)').join('; ') + ' |');
    for (const t of r.patch.transforms) o.push('| transform `' + t.name + '` | ' + L.num(t.bytesBefore) + ' B -> ' + L.num(t.bytesAfter) + ' B · ' + (t.name === 'shortnames' ? t.functions + ' function names' : t.name === 'squeeze' ? t.helpers + ' shared helpers, ' + t.inlined + ' written out' : t.lists + ' lists -> sp() · helpers ' + (t.helpers || 'none')) + (t.sticky ? ' · live is in this form: kept so' : '') + ' |');
    if (r.patch.squeeze) o.push('| squeeze proof | ' + squeezeLine(r.patch.squeeze) + ' |');
    if (r.patch.equivalence) o.push('| equivalence proof | ' + r.patch.equivalence.paths + ' match paths / ' + r.patch.equivalence.allows + ' allows identical after full inlining, ' + r.patch.equivalence.mismatches + ' mismatches · ' + L.cell(r.patch.equivalence.scopeLint) + ' |');
  }
  if (c) o.push('| ' + (r.released ? 'published text' : r.status === 'previewed' ? '**will publish**' : 'result') + ' | `' + c.md5 + '` · ' + L.num(c.bytes) + ' B' + (c.nodes ? ' · ' + L.num(c.nodes) + ' nodes' + (r.live && r.live.nodes ? ' (' + (c.nodes >= r.live.nodes ? '+' : '') + L.num(c.nodes - r.live.nodes) + ', ' + ((c.nodes - r.live.nodes) / r.live.nodes * 100).toFixed(2) + '%; ceiling ' + L.num(r.maxNodes) + ')' : '') : ' · node count: headroom unknown') + ' |');
  if (c && c.compiledBytes) o.push('| compiled size (calculated) | ' + L.num(c.compiledBytes) + ' B of ' + L.num(r.maxCompiled) + ' B' + (r.live && r.live.compiledBytes ? ' (live now ' + L.num(r.live.compiledBytes) + ' B)' : '') + ' · ' + (c.compiledBytes < r.maxCompiled ? L.num(r.maxCompiled - c.compiledBytes) + ' B left' : '**OVER THE CAP**') + ' |');
  if (r.diff) o.push('| lines | +' + r.diff.added + ' / -' + r.diff.removed + ' |');
  if (r.blocks) o.push('| match blocks | live ' + r.blocks.liveCount + ', result ' + r.blocks.candCount + ', added ' + r.blocks.added.length + ', missing ' + r.blocks.missing.length + ', waived ' + r.blocks.waived.length + ' |');
  if (r.preview) o.push('| previewed | `' + r.preview.resultMd5 + '` on live `' + r.preview.liveMd5 + '` at ' + r.preview.computedAt + (r.preview.liveMoved ? ' · **live moved after the preview: the approved patch was applied to the newer live text**' : ' · live unchanged since the preview') + ' |');
  if (r.lock && r.lock.locks.length) o.push('| soft lock lines | ' + r.lock.locks.map(l => L.cell(l.who) + (l.ageMin === null ? ' (time unreadable)' : ' (' + l.ageMin + ' min old)') + (l.mine ? ' own' : l.fresh ? ' FOREIGN, fresh' : ' stale')).join('; ') + ' |');
  if (r.released) o.push('| live after | `' + r.released.md5 + '` · ' + r.released.rulesetName + ' · released ' + r.released.updateTime + ' |');
  if (r.blocks && r.blocks.missing.length) o.push('', 'Missing blocks:', ...r.blocks.missing.map(b => '- `' + b + '`'));
  if (r.blocks && r.blocks.added.length) o.push('', 'Added blocks:', ...r.blocks.added.map(b => '- `' + b + '`'));
  if (r.conflicts) o.push('', 'Conflicts:', ...r.conflicts.map(x => '- ' + L.cell(x.text)));
  if (r.warnings.length) o.push('', 'Warnings:', ...r.warnings.map(w => '- ' + w));
  if (previewDiff) o.push('', r.diffOf === 'readable' ? 'Changed lines of the readable text (`-` before, `+` after); what goes live is its squeezed form, proven to say the same:' : 'Changed lines (`-` live, `+` result; number = line of the live text):', '', '```diff', previewDiff.replace(/```/g, '` ` `').replace(/\n$/, ''), '```');
  if (r.ledgerRow) o.push('', 'LIVE LEDGER row (written to LEDGER.md on the log branch by the record job):', '', '```', r.ledgerRow, '```');
  return o.join('\n') + '\n';
}

function sizeMsg(e, c) {
  return 'REFUSED on compiled size: ' + L.messageOf(e.body || e.message) + (c.compiledBytes ? ' (' + L.num(c.compiledBytes) + ' B, ' + L.num(c.compiledBytes - 256000) + ' over the 256,000 B cap)' : ' (cap 256,000 B)') + '. Every new rule must be paid for: shrink the candidate.';
}
async function dropOrphan(api, name) {
  if (!name) return;
  try { await api.deleteRuleset(name); log('unreleased ruleset deleted: ' + name); result.orphanDeleted = true; }
  catch (e) { warn('unreleased ruleset left behind: ' + name + ' (' + String(e.message).slice(0, 120) + ')'); result.orphanDeleted = false; }
}
const readOpt = name => { const f = (env[name] || '').trim(); try { return f && fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null; } catch (e) { return null; } };

/* Who released a given live md5, as far as the workflow's own ledger knows. */
function publisherOf(md5) {
  const t = readOpt('LEDGER_FILE');
  if (t === null) return 'unknown (no ledger at hand)';
  const row = t.split('\n').filter(l => l.indexOf('| ' + md5 + ' |') > 0).pop();
  return row ? row.split('|')[2].trim() : 'not in the workflow ledger: published OUTSIDE the workflow';
}

async function main() {
  if (req && req._bad) finish('bad-input', 11, 'BAD_INPUT', 'REQUEST_FILE is not readable JSON');
  if (['fetch', 'check', 'publish'].indexOf(MODE) < 0) finish('bad-input', 11, 'BAD_INPUT', 'MODE must be fetch, check or publish');
  if (['preview', 'release'].indexOf(PHASE) < 0) finish('bad-input', 11, 'BAD_INPUT', 'PHASE must be preview or release');
  const computeOnly = MODE === 'check' || (MODE === 'publish' && PHASE === 'preview');
  if (OFFLINE && !computeOnly) finish('bad-input', 11, 'BAD_INPUT', 'LIVE_FILE is only for a preview or a check: a release always fetches live itself');

  // ── what is asked ──
  let patch = null;
  const expLive = pick('EXPECTED_LIVE_MD5', 'expected_live_md5').toLowerCase();
  const expCand = pick('EXPECTED_CANDIDATE_MD5', 'expected_candidate_md5').toLowerCase();
  const pin = pick('PIN_RESULT_MD5', 'pin_result_md5').toLowerCase();
  const candFile = (env.CANDIDATE_FILE || '').trim();
  if (MODE !== 'fetch') {
    try {
      if ((env.PATCH_FILE || '').trim()) patch = L.validatePatch(JSON.parse(fs.readFileSync(env.PATCH_FILE, 'utf8')));
      else if (req && req.patch) patch = L.validatePatch(req.patch);
    } catch (e) { finish('bad-input', 11, 'BAD_PATCH', 'The patch is not usable: ' + e.message); }
    if (patch) {
      if (NAMED && patch.transform.indexOf('squeeze') >= 0) finish('bad-input', 11, 'BAD_PATCH', 'squeeze is for the default database only: the readable copy it needs is not kept for a named one. Nothing was changed.');
      if (pin && !md5re.test(pin)) finish('bad-input', 11, 'BAD_INPUT', 'PIN_RESULT_MD5 must be 32 hex');
      if (expLive && !md5re.test(expLive)) finish('bad-input', 11, 'BAD_INPUT', 'EXPECTED_LIVE_MD5 must be 32 hex');
    } else {
      if (!md5re.test(expLive)) finish('bad-input', 11, 'BAD_INPUT', 'EXPECTED_LIVE_MD5 must be the 32-hex md5 of the last LIVE LEDGER row');
      if (!candFile || !fs.existsSync(candFile)) finish('bad-input', 11, 'BAD_INPUT', 'candidate file not found (and no patch given)');
      if (MODE === 'publish' && !md5re.test(expCand)) finish('bad-input', 11, 'BAD_INPUT', 'EXPECTED_CANDIDATE_MD5 (md5 of the crude-stripped candidate you verified) is required to publish');
    }
    if (MODE === 'publish' && (!result.who || !result.what)) finish('bad-input', 11, 'BAD_INPUT', 'WHO and WHAT are required to publish (ledger columns)');
    result.kind = patch ? 'patch' : 'snapshot';
    result.pin = pin || null;
  }
  result.expectedLiveMd5 = expLive || null;
  fs.mkdirSync(OUT, { recursive: true });
  const digest = crypto.createHash('sha256').update(JSON.stringify({ mode: MODE, patch, expLive, expCand, pin, allow: pick('ALLOW_REMOVED_BLOCKS', 'allow_removed_blocks'), who: result.who, what: result.what })).digest('hex');

  // ── the preview the reviewer saw (release only) ──
  let preview = null;
  if (MODE === 'publish' && PHASE === 'release') {
    const t = readOpt('PREVIEW_FILE');
    if (t !== null) { try { preview = JSON.parse(t); } catch (e) { finish('bad-input', 11, 'BAD_INPUT', 'PREVIEW_FILE is not JSON'); } }
    if (!preview && env.REQUIRE_PREVIEW === '1') finish('stopped', 11, 'NO_PREVIEW', 'No preview was computed for this run, so nobody saw what would be published. Nothing was changed.');
    if (preview && preview.requestDigest !== digest) finish('stopped', 11, 'REQUEST_CHANGED', 'The request is not the one that was previewed. Nothing was changed.');
  }

  // ── expiry: a stale request dies, it does not publish late ──
  if (MODE === 'publish') {
    const given = pick('EXPIRES_AT', 'expires_at');
    let exp = given ? L.parseInstant(given) : null;
    if (given && !exp) finish('bad-input', 11, 'BAD_INPUT', 'EXPIRES_AT must be a UTC time like 2026-12-22T14:00:00Z');
    if (!exp && preview && preview.expiresAt) exp = L.parseInstant(preview.expiresAt);
    if (!exp && PHASE === 'preview') exp = new Date(now().getTime() + (Number(env.APPROVAL_MINUTES) > 0 ? Number(env.APPROVAL_MINUTES) : 120) * 60000);
    result.expiresAt = exp ? exp.toISOString().replace(/\.\d+Z$/, 'Z') : null;
    if (exp && now() > exp) finish('stopped', 15, 'EXPIRED', 'This request expired at ' + result.expiresAt + ' UTC (it waited too long for approval). Nothing was changed. Send a new request file if it is still wanted.');
  }

  // ── soft lock (rule h): a fresh PUBLISHING line of the OTHER session in NOTES.md of main ──
  if (MODE === 'publish') {
    const notes = readOpt('LOCK_FILE'), session = pick('SESSION', 'session') || L.sessionOf(result.who), override = pick('OVERRIDE_LOCK', 'override_lock');
    if (notes === null) { if (env.REQUIRE_PREVIEW === '1' || PHASE === 'preview') warn('NOTES.md of main could not be read: the soft lock was not checked'); }
    else {
      result.lock = Object.assign({ session }, L.lockCheck(notes, session, now(), Number(env.LOCK_STALE_MINUTES) || 120));
      if (result.lock.blocking.length) {
        const who = result.lock.blocking.map(l => l.who + (l.ageMin === null ? ' (time unreadable)' : ', ' + l.ageMin + ' min ago')).join('; ');
        if (override) warn('soft lock of another session overridden (' + L.cell(override) + '): ' + who);
        else finish('stopped', 17, 'LOCKED', 'NOTES.md on main has a fresh PUBLISHING line that is not yours: ' + who + '. Wait for it to go, or ask the owner and set override_lock to the reason. Nothing was changed.');
      }
    }
  }

  // ── live: from a file (preview, no key) or from Google ──
  let api = null, live;
  const stamp = t => { const liveMd5 = L.md5(t.content); return Object.assign(t, { md5: liveMd5 }); };
  async function fetchAndSave() {
    const l = stamp(await G.fetchLive(api, NAMED));
    if (l.missing) { log('database ' + DATABASE + ' has no release yet: live is EMPTY (md5 of the empty text). The first publish creates the release.'); result.firstRelease = true; }
    const file = L.rollbackName(now(), l.md5);
    fs.writeFileSync(path.join(OUT, file), l.content);
    l.file = file;
    return l;
  }
  if (OFFLINE) {
    let meta = {}; try { meta = JSON.parse(readOpt('LIVE_META_FILE') || '{}'); } catch (e) { /* no meta */ }
    live = stamp({ content: fs.readFileSync(env.LIVE_FILE, 'utf8'), rulesetName: meta.rulesetName || null, updateTime: meta.updateTime || null, file: null, note: meta.note || 'a file given to this run', source: meta.source || 'file' });
    if (live.source !== 'api') warn('this preview was NOT computed on a fresh fetch from Google: ' + live.note + '. The release fetches live itself and recomputes.');
  } else {
    try {
      if ((env.GOOGLE_ACCESS_TOKEN || '').trim()) {
        // a person's own short-lived token (Cloud Shell: gcloud auth print-access-token). User tokens need a quota project.
        result.serviceAccount = 'user access token';
        api = G.rulesClient(env.GOOGLE_ACCESS_TOKEN.trim(), PROJECT, { apiBase: env.RULES_API_BASE, userProject: PROJECT, database: DATABASE });
        log('using the access token given in GOOGLE_ACCESS_TOKEN');
      } else {
        const t = await G.accessToken(env.FIREBASE_RULES_SA_KEY || '', { tokenUrl: env.GOOGLE_TOKEN_URL });
        result.serviceAccount = t.email;
        api = G.rulesClient(t.token, PROJECT, { apiBase: env.RULES_API_BASE, database: DATABASE });
        log('authenticated as ' + t.email);
      }
    } catch (e) { finish('error', 20, 'AUTH', e.message); }
    // a. fetch live, e. save the rollback copy (always, also when the run stops later)
    try { live = await fetchAndSave(); } catch (e) { finish('error', 20, e.status === 401 || e.status === 403 ? 'AUTH' : 'API_ERROR', 'could not fetch the live ruleset: ' + e.message); }
    live.note = 'Google, fetched by this run'; live.source = 'api';
  }
  const seen = new Set();
  const noteLive = l => {
    seen.add(l.rulesetName);
    result.live = { md5: l.md5, bytes: L.bytes(l.content), rulesetName: l.rulesetName, updateTime: l.updateTime, file: l.file, source: l.source, note: l.note, publishedBy: publisherOf(l.md5) };
    log('live: md5 ' + l.md5 + ', ' + L.num(result.live.bytes) + ' B, ' + l.rulesetName + ', released ' + l.updateTime + ', published by ' + result.live.publishedBy);
    if (l.file) log('rollback copy saved: ' + l.file);
    const n = P.nodeCount(l.content, TOOLS, env.AST_TOOL === undefined ? null : env.AST_TOOL);
    result.live.nodes = n.nodes;
  };
  noteLive(live);
  if (MODE === 'fetch') finish('fetched', 0, null, 'live md5 ' + live.md5 + ' (' + L.num(result.live.bytes) + ' B)');

  const allowed = pick('ALLOW_REMOVED_BLOCKS', 'allow_removed_blocks').split(',').map(s => s.trim()).filter(Boolean);
  const envMax = Number(env.MAX_NODES) > 0 ? Number(env.MAX_NODES) : 19300, reqMax = Number(pick('', 'max_nodes')) || 0;
  result.maxNodes = reqMax > 0 ? Math.min(envMax, reqMax) : envMax;

  const CAP = Number(env.MAX_COMPILED) > 0 ? Number(env.MAX_COMPILED) : L.SIZE_CAP;

  /* live text -> the text to deploy, through every gate that needs no Google call. Stops the run on any failure. */
  function compute(l) {
    let deploy, shrunk = null;
    if (patch) {
      if (expLive && l.md5 !== expLive) finish('stopped', 10, 'LIVE_MD5_MISMATCH', 'Live is ' + l.md5 + ', this request demands ' + expLive + ' (expected_live_md5 on a patch is a pin on the base). Nothing was changed.');
      let r;
      /* shortened live: the readable text kept for exactly this live md5 (live/READABLE-<md5>.rules on the log branch) */
      let readable = null; const rdir = (env.READABLE_DIR || '').trim();
      if (rdir) { const rf = path.join(rdir, 'READABLE-' + l.md5 + '.rules'); try { if (fs.existsSync(rf)) readable = fs.readFileSync(rf, 'utf8'); } catch (e) { /* none */ } }
      if (readable !== null) log('live is the shortened text of the readable copy READABLE-' + l.md5 + '.rules: the patch is applied to the readable text and the result shortened again');
      try { r = P.apply(l.content, patch, { toolsDir: TOOLS, readable }); }
      catch (e) {
        if (!(e instanceof L.PatchError)) throw e;
        if (e.code === 'CONFLICT') {
          result.conflicts = e.conflicts;
          finish('stopped', 16, 'CONFLICT', 'CONFLICT: the patch does not apply to the current live text ' + l.md5 + ' (released ' + l.updateTime + ', published by ' + result.live.publishedBy + '): ' + e.message + '. Read the live text (live/LATEST.rules on the log branch), fix the anchors, send a new request. Nothing was changed.');
        }
        finish('stopped', e.code === 'BAD_PATCH' ? 11 : 19, e.code, e.message + '. Nothing was changed.');
      }
      deploy = r.text; shrunk = r;
      if (r.readable !== null) { fs.writeFileSync(path.join(OUT, 'readable.rules'), r.readable); result.readableMd5 = L.md5(r.readable); }
      result.patch = { edits: r.edits, transforms: r.transforms, equivalence: r.equivalence, squeeze: r.squeeze };
      if (r.edits.length) log('edits applied: ' + r.edits.map(e => '#' + e.index + ' at line ' + e.line).join(', '));
      for (const t of r.transforms) log('transform ' + t.name + ': ' + L.num(t.bytesBefore) + ' B -> ' + L.num(t.bytesAfter) + ' B, ' + (t.name === 'shortnames' ? t.functions + ' function names' + (t.sticky ? ' (live is shortened: kept so)' : '') : t.name === 'squeeze' ? t.helpers + ' shared helpers, ' + t.inlined + ' written out' + (t.sticky ? ' (live is squeezed: kept so)' : '') : t.lists + ' lists, helpers ' + (t.helpers || 'none')));
      if (r.squeeze) log('squeeze proof: ' + squeezeLine(r.squeeze));
      if (r.equivalence) log('equivalence proof: ' + r.equivalence.paths + ' match paths / ' + r.equivalence.allows + ' allows identical, 0 mismatches; ' + r.equivalence.scopeLint);
      if (L.crudeStrip(deploy) !== deploy) finish('error', 11, 'STRIP_MISMATCH', 'The patched text is not its own crude strip. Tool bug: nothing was changed.');
    } else {
      // b. a snapshot was built on ONE live text: live must still be it
      if (l.md5 !== expLive) finish('stopped', 10, 'LIVE_MD5_MISMATCH', 'Live is ' + l.md5 + ', expected ' + expLive + '. Someone else published (' + result.live.publishedBy + '). A snapshot cannot be moved onto a new live text: send the change as a patch, or rebuild the candidate on the saved live text. Nothing was changed.');
      log('live md5 equals the expected md5');
      deploy = L.crudeStrip(fs.readFileSync(candFile, 'utf8'));
    }
    const candMd5 = L.md5(deploy);
    fs.writeFileSync(path.join(OUT, 'candidate.stripped.rules'), deploy);
    let cmeta = {}; try { cmeta = JSON.parse(readOpt('CANDIDATE_META_FILE') || '{}'); } catch (e) { /* none */ }
    result.candidate = { md5: candMd5, bytes: L.bytes(deploy), source: patch ? 'patch applied to live ' + l.md5 : env.CANDIDATE_SOURCE || cmeta.source || candFile };
    log((patch ? 'result' : 'candidate (stripped)') + ': md5 ' + candMd5 + ', ' + L.num(result.candidate.bytes) + ' B');
    if (!patch) {
      const shellMd5 = (env.SHELL_STRIP_MD5 || cmeta.shellStripMd5 || '').trim().toLowerCase();
      if (shellMd5 && shellMd5 !== candMd5) finish('error', 11, 'STRIP_MISMATCH', 'The strip in lib.js gives ' + candMd5 + ' but the protocol\'s shell pipeline gives ' + shellMd5 + '. Tool bug: nothing was changed.');
      if (expCand && candMd5 !== expCand) finish('stopped', 11, 'CANDIDATE_MD5_MISMATCH', 'The stripped candidate is ' + candMd5 + ', the caller verified ' + expCand + '. The file on the ref is not the one that was checked. Nothing was changed.');
    }
    if (candMd5 === l.md5) finish('noop', 0, 'ALREADY_LIVE', patch ? 'The patch changes nothing on the current live text ' + l.md5 + ' (already applied). Nothing to publish.' : 'The candidate is byte-identical to live. Nothing to publish.');
    if (pin && candMd5 !== pin) finish('stopped', 18, 'PIN_MISMATCH', 'The result on the current live text ' + l.md5 + ' is ' + candMd5 + ', the request pins ' + pin + '. Live is not the text the pinned result was computed on (published by ' + result.live.publishedBy + '). Nothing was changed.');

    const san = L.sanity(deploy);
    san.warnings.filter(w => result.warnings.indexOf(w) < 0).forEach(warn);
    if (san.errors.length) finish('stopped', 13, 'SANITY', 'Refused: ' + san.errors.join('; ') + '. Nothing was changed.');

    // d. block check
    result.blocks = L.compareBlocks(l.content, deploy, allowed);
    log('match blocks: live ' + result.blocks.liveCount + ', result ' + result.blocks.candCount + ', added ' + result.blocks.added.length + ', missing ' + result.blocks.missing.length + ', waived ' + result.blocks.waived.length);
    if (result.blocks.waived.length) warn('blocks removed on purpose (written in the ledger row): ' + result.blocks.waived.join(', '));
    if (result.blocks.missing.length) finish('stopped', 12, 'MISSING_BLOCKS', 'The result lacks ' + result.blocks.missing.length + ' match block(s) that are live: ' + result.blocks.missing.join(', ') + '. Nothing was changed.');

    // f. size: the compiled size Google will count (tools/rules/csize.js), refused here, before anyone is asked to approve
    const z = P.compiledSize(deploy, TOOLS), was = P.compiledSize(l.content, TOOLS).bytes;
    result.live.compiledBytes = was; result.candidate.compiledBytes = z.bytes; result.maxCompiled = CAP;
    if (z.bytes === null) warn('compiled size not countable (' + z.why + '): only the node ceiling guards the 256,000 B cap in this run');
    else {
      const left = CAP - z.bytes, sz = L.num(z.bytes) + ' B compiled against the ' + L.num(CAP) + ' B cap';
      log('compiled size (calculated): live ' + (was === null ? 'unknown' : L.num(was) + ' B') + ', result ' + sz);
      if (left <= 0) finish('stopped', 14, 'SIZE_CAP', 'Refused before approval: the result is ' + sz + ' (calculated), ' + L.num(-left) + ' B over. Google would refuse it. Make it smaller (transform "lists" frees about 5 KB, "diet" about 12 KB, "squeeze" about 27 KB). Nothing was changed.');
      if (left < L.SIZE_NEAR) warn('NEAR THE CAP: ' + sz + ' (calculated), only ' + L.num(left) + ' B left. Google may refuse it, and the next rule will not fit: consider transform "lists"');
    }
    // AST node count against the ceiling: the second guard, for a text the size calculation cannot read
    const n = P.nodeCount(deploy, TOOLS, env.AST_TOOL === undefined ? null : env.AST_TOOL);
    result.candidate.nodes = n.nodes;
    if (n.nodes && result.live.nodes) log('AST nodes: live ' + L.num(result.live.nodes) + ', result ' + L.num(n.nodes) + ', ceiling ' + L.num(result.maxNodes));
    else if (result.warnings.every(w => !/^node count not available/.test(w))) warn('node count not available (' + (n.why || 'live not countable') + '): compiled-size headroom unknown until the release is attempted');
    if (n.nodes && n.nodes > result.maxNodes && !(result.live.nodes && n.nodes <= result.live.nodes)) finish('stopped', 14, 'NODE_CEILING', 'The result has ' + L.num(n.nodes) + ' AST nodes, over the ceiling of ' + L.num(result.maxNodes) + ' (live has ' + L.num(result.live.nodes || 0) + '). Google would very likely refuse it on compiled size. Shrink it (transform "diet") or raise the ceiling on purpose. Nothing was changed.');

    /* a squeezed text cannot be compared by eye (one new rule can move many helpers): the reviewer sees the READABLE text before and after, which the proof ties to both live and result */
    const plain = !!(shrunk && shrunk.squeeze);
    const d = plain ? L.lineDiff(shrunk.base, shrunk.readable, 0) : L.lineDiff(L.crudeStrip(l.content), deploy, 0);
    result.diffOf = plain ? 'readable' : 'live';
    result.diff = { added: d.added, removed: d.removed };
    return { deploy, candMd5, diffText: d.text };
  }

  let c = compute(live);

  if (computeOnly) {
    fs.writeFileSync(path.join(OUT, 'preview.diff'), c.diffText);
    const lines = c.diffText.split('\n');
    previewDiff = lines.length > 90 ? lines.slice(0, 90).join('\n') + '\n... ' + (lines.length - 91) + ' more changed lines: file preview.diff in the run artifact and on the log branch\n' : c.diffText;
    if (api && MODE === 'check') {
      try {
        const t = await api.test(c.deploy), errs = ((t && t.issues) || []).filter(i => i.severity === 'ERROR');
        if (errs.length) finish('stopped', 13, 'COMPILE_ERROR', 'Compilation errors: ' + errs.slice(0, 10).map(fmtIssue).join(' · ') + '. Nothing was changed.');
        log('compile test: no errors');
      } catch (e) {
        const k = L.classifyApiError(e.status, e.body);
        if (k.code === 'SIZE_CAP') finish('stopped', 14, 'SIZE_CAP', sizeMsg(e, k));
        if (k.code === 'AUTH') warn('compile test skipped: this service account may not call :test (read-only key)');
        else finish('error', k.exit, k.code, 'compile test: ' + L.messageOf(e.body || e.message) + '. Nothing was changed.');
      }
    } else if (!api) warn('no compile test in a preview without a key: Google compiles the text in the release job, before anything is released');
    if (MODE === 'check') finish('checked', 0, null, 'All checks passed. Result ' + c.candMd5 + ' on live ' + live.md5 + '. Nothing was changed (Google itself judges the compiled size only at the release).');
    const pv = { tool: 'rules-publish', requestDigest: digest, requestId: result.request && result.request.id, kind: result.kind, liveMd5: live.md5, liveSource: live.source, liveNote: live.note, resultMd5: c.candMd5, resultBytes: result.candidate.bytes,
      nodes: { live: result.live.nodes, result: result.candidate.nodes }, compiledBytes: { live: result.live.compiledBytes, result: result.candidate.compiledBytes }, diff: result.diff, blocks: { added: result.blocks.added, waived: result.blocks.waived }, pin: pin || null, computedAt: now().toISOString(), expiresAt: result.expiresAt };
    fs.writeFileSync(path.join(OUT, 'preview.json'), JSON.stringify(pv, null, 2) + '\n');
    finish('previewed', 0, null, 'Will publish ' + c.candMd5 + ' (' + L.num(result.candidate.bytes) + ' B) on live ' + live.md5 + '. Waiting for approval.');
  }

  // ── release, with re-application when live moves under us ──
  const base0 = live.md5;
  const comparePreview = () => {
    if (!preview) return;
    const moved = preview.liveMd5 !== live.md5;
    result.preview = { resultMd5: preview.resultMd5, liveMd5: preview.liveMd5, computedAt: preview.computedAt, liveMoved: moved, sameResult: preview.resultMd5 === c.candMd5 };
    if (!moved && preview.resultMd5 !== c.candMd5) finish('error', 11, 'NOT_DETERMINISTIC', 'Same live text ' + live.md5 + ', same request, but the result is ' + c.candMd5 + ' and the preview showed ' + preview.resultMd5 + '. Tool bug: nothing was changed.');
    if (moved) warn('LIVE MOVED after the preview: it was ' + preview.liveMd5 + ', it is ' + live.md5 + ' (released ' + live.updateTime + ', published by ' + result.live.publishedBy + '). The approved patch was applied to the newer text: every anchor matched exactly once and every check passed again. Result ' + c.candMd5 + ' (the preview showed ' + preview.resultMd5 + ').');
    else log('live is the text of the preview; result equals the previewed md5 ' + preview.resultMd5);
  };
  comparePreview();

  let created = null;
  const MAX_TRIES = 3;
  for (let attempt = 1; ; attempt++) {
    result.attempts = attempt;
    // compile test (nothing stored)
    try {
      const t = await api.test(c.deploy);
      const issues = (t && t.issues) || [];
      issues.filter(i => i.severity !== 'ERROR').map(fmtIssue).filter(w => result.warnings.indexOf(w) < 0).forEach(warn);
      const errs = issues.filter(i => i.severity === 'ERROR').map(fmtIssue);
      result.compile = { issues: issues.length, errors: errs };
      if (errs.length) finish('stopped', 13, 'COMPILE_ERROR', 'Compilation errors: ' + errs.slice(0, 10).join(' · ') + '. Nothing was changed.');
      log('compile test: no errors');
    } catch (e) {
      const k = L.classifyApiError(e.status, e.body);
      if (k.code === 'SIZE_CAP') finish('stopped', 14, 'SIZE_CAP', sizeMsg(e, k));
      finish('error', k.exit, k.code, 'compile test: ' + L.messageOf(e.body || e.message) + '. Nothing was changed.');
    }
    try { created = (await api.createRuleset(c.deploy)).name; log('ruleset created: ' + created); }
    catch (e) { const k = L.classifyApiError(e.status, e.body); finish(k.code === 'SIZE_CAP' ? 'stopped' : 'error', k.exit, k.code, k.code === 'SIZE_CAP' ? sizeMsg(e, k) : 'create ruleset: ' + L.messageOf(e.body || e.message) + '. Nothing was released.'); }
    result.createdRuleset = created;

    // The Rules API has no precondition on releases.patch (no etag, no "only if still ruleset X"). The best there is:
    // read the release once more, one call before the update. The window left is that single round trip.
    let rel;
    try { rel = await api.getRelease(); }
    catch (e) { if (live.missing && e.status === 404) rel = { rulesetName: null }; else { await dropOrphan(api, created); finish('error', 20, 'API_ERROR', 'could not re-read the release before updating it: ' + e.message + '. Nothing was released.'); } }
    if (rel.rulesetName === live.rulesetName) break;
    await dropOrphan(api, created); created = null;
    if (!patch) finish('stopped', 10, 'LIVE_MD5_MISMATCH', 'Live changed during this run (now ' + rel.rulesetName + '). Someone else published. Nothing was released by this run.');
    if (attempt >= MAX_TRIES) finish('stopped', 10, 'LIVE_KEEPS_MOVING', 'Live changed ' + MAX_TRIES + ' times while this run was releasing. Nothing was released by this run. Start it again.');
    log('live changed during the run (now ' + rel.rulesetName + '): fetching it and applying the patch again');
    try { live = await fetchAndSave(); } catch (e) { finish('error', 20, 'API_ERROR', 'could not fetch the new live ruleset: ' + e.message + '. Nothing was released.'); }
    live.note = 'Google, fetched by this run'; live.source = 'api';
    noteLive(live);
    c = compute(live);
    comparePreview();
  }

  try { if (live.missing) { await api.createRelease(created); log('release CREATED (first release of database ' + DATABASE + ') -> ' + created); } else { await api.patchRelease(created); log('release updated -> ' + created); } }
  catch (e) {
    const k = L.classifyApiError(e.status, e.body);
    let still = null; try { still = await G.fetchLive(api, NAMED); } catch (e2) { /* reported below */ }
    const unchanged = still && L.md5(still.content) === live.md5;
    await dropOrphan(api, created);
    const tail = unchanged ? ' Live re-fetched: still ' + live.md5 + '. Nothing was released.' : ' LIVE COULD NOT BE CONFIRMED UNCHANGED: fetch it now.';
    finish(k.code === 'SIZE_CAP' ? 'stopped' : 'error', unchanged ? k.exit : 30, k.code, (k.code === 'SIZE_CAP' ? sizeMsg(e, k) : 'update release: ' + L.messageOf(e.body || e.message) + '.') + tail);
  }

  // ── after publish 1: re-fetch, md5 must equal what was deployed ──
  let after;
  try { after = await G.fetchLive(api); } catch (e) { finish('error', 30, 'VERIFY_FAILED', 'RELEASED, but the re-fetch failed: ' + e.message + '. Fetch live now and compare with ' + c.candMd5 + '.'); }
  const afterMd5 = L.md5(after.content);
  result.released = { md5: afterMd5, bytes: L.bytes(after.content), rulesetName: after.rulesetName, updateTime: after.updateTime };
  if (afterMd5 !== c.candMd5 || after.rulesetName !== created) finish('error', 30, 'VERIFY_FAILED', 'RELEASED, but live is ' + afterMd5 + ' (' + after.rulesetName + '), not the deployed ' + c.candMd5 + ' (' + created + '). Say so at once. Rollback file: ' + live.file + '.');
  log('verified: live md5 ' + afterMd5 + ' equals the deployed md5');

  // ── a publish from outside this workflow that fell into the window would be overwritten without a trace: look for
  //    rulesets someone else created since the live text we built on was released ──
  if (api.listRulesets && live.updateTime) {
    try {
      seen.add(created);
      const foreign = ((await api.listRulesets(live.updateTime)).rulesets || []).filter(r => !seen.has(r.name)).map(r => r.name + ' (created ' + r.createTime + ')');
      result.foreignRulesets = foreign;
      if (foreign.length) warn('RACE SUSPECT: ' + foreign.length + ' ruleset(s) were created by someone else after the live text this run built on was released and were never seen live by this run: ' + foreign.join(', ') + '. If one of them was a publish from a computer, this release has replaced it: ask the other session and send their change again as a patch.');
      else log('no foreign ruleset was created since the base text was released');
    } catch (e) { warn('could not list rulesets to look for a concurrent publish: ' + String(e.message).slice(0, 120)); }
  }

  const at = after.updateTime ? new Date(after.updateTime) : now();
  const notes = [];
  if (result.blocks.waived.length) notes.push('blocks removed on purpose: ' + result.blocks.waived.join(', '));
  if (patch) notes.push('patch on live ' + live.md5.slice(0, 8) + (result.preview && result.preview.liveMoved ? ', live moved after the preview (was ' + result.preview.liveMd5.slice(0, 8) + ', previewed result ' + result.preview.resultMd5.slice(0, 8) + ')' : '') + (base0 !== live.md5 ? ', re-applied during the release' : ''));
  result.ledgerRow = L.ledgerRow({ releasedAt: isNaN(at) ? now() : at, who: result.who, md5: afterMd5, bytes: result.released.bytes, what: result.what + (notes.length ? ' (' + notes.join('; ') + ')' : ''), rollbackFile: live.file });
  finish('published', 0, null, 'Published ' + afterMd5 + ' (' + L.num(result.released.bytes) + ' B) at ' + after.updateTime + '. Rollback file: ' + live.file + '.');
}
const fmtIssue = i => '[' + String(i.severity || '?')[0] + '] ' + ((i.sourcePosition && i.sourcePosition.line) || '?') + ':' + ((i.sourcePosition && i.sourcePosition.column) || '?') + ' ' + i.description;

main().catch(e => finish('error', 20, 'CRASH', String((e && e.stack) || e).slice(0, 800)));
