#!/usr/bin/env node
'use strict';
/* Collects, as plain files in WORK_DIR, everything publish.js needs that lives in git. Run inside a checkout by the
   workflow jobs `preview` and `publish`. It holds NO Google key and runs git with argument lists (no shell): request
   text never reaches a command line.

     request.json    the normalised request (request.js). From rules-publish-requests/<REQUEST_ID>.json at REQUEST_SHA
                     (or at the tip of main when no sha was given), or built from the manual "Run workflow" inputs.
     candidate.rules + candidate.json   snapshot requests only: the file, its commit, the shell-strip md5
     live.rules + live.json             the live text for a PREVIEW: the copy the `read` job just fetched
                                        (FRESH_LIVE_DIR), else the last one recorded on the log branch (may be stale;
                                        live.json says how old). The publish job never uses this: it fetches live itself.
     LEDGER.md       the workflow's ledger on the log branch ("who published the live text")
     NOTES.md        NOTES.md of main, fresh (the soft lock lines)

   Env: WORK_DIR, REQUEST_ID, REQUEST_SHA, INPUT_MODE, INPUT_CANDIDATE_REF, INPUT_CANDIDATE_PATH, INPUT_EXPECTED_LIVE_MD5,
   INPUT_EXPECTED_CANDIDATE_MD5, INPUT_WHO, INPUT_WHAT_CHANGED, INPUT_ALLOW_REMOVED_BLOCKS, LOG_BRANCH (rules-live-log),
   MAIN_BRANCH (main), FRESH_LIVE_DIR. Exit 1 + reason on a bad request. */
const fs = require('fs'), path = require('path'), cp = require('child_process');
const L = require('./lib'), R = require('./request');

const env = process.env;
const W = path.resolve(env.WORK_DIR || 'rules-publish-work');
const die = m => { console.error('resolve: ' + m); process.exit(1); };
const git = (args, opts) => cp.execFileSync('git', args, Object.assign({ encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'pipe'] }, opts || {}));
const tryGit = args => { try { return git(args); } catch (e) { return null; } };
const fetch = ref => tryGit(['fetch', '--no-tags', '--depth=1', 'origin', '--', ref]) !== null;
const safeRef = s => /^[A-Za-z0-9._\/-]{1,200}$/.test(s) && !/\.\./.test(s) && s[0] !== '-';

fs.mkdirSync(W, { recursive: true });
const id = (env.REQUEST_ID || '').trim(), sha = (env.REQUEST_SHA || '').trim().toLowerCase(), mode = (env.INPUT_MODE || '').trim();
const main = (env.MAIN_BRANCH || 'main').trim(), logBranch = (env.LOG_BRANCH || 'rules-live-log').trim();
if (!safeRef(main) || !safeRef(logBranch)) die('bad branch name');

// ── the request ──
let req;
try {
  const manual = {};
  for (const k of ['candidate_ref', 'candidate_path', 'expected_live_md5', 'expected_candidate_md5', 'who', 'what_changed', 'allow_removed_blocks', 'database']) {
    const v = (env['INPUT_' + k.toUpperCase()] || '').trim(); if (v) manual[k] = v;
  }
  if (sha || (id && mode !== 'fetch' && !manual.candidate_ref && !manual.candidate_path)) {
    R.idOf(id + '.json');
    if (sha && !/^[0-9a-f]{40}$/.test(sha)) die('request_sha must be a full commit sha');
    const at = sha || 'refs/heads/' + main;
    if (!fetch(at)) die('could not fetch ' + at);
    const text = tryGit(['show', 'FETCH_HEAD:rules-publish-requests/' + id + '.json']);
    if (text === null) die('rules-publish-requests/' + id + '.json is not in ' + at);
    req = R.normalize(id, text);
    req.source = 'rules-publish-requests/' + id + '.json @ ' + git(['rev-parse', 'FETCH_HEAD']).trim();
    { const inDb = (env.INPUT_DATABASE || '').trim(); if (inDb && inDb !== req.database) die('the run was started for database ' + inDb + ' but the request file says ' + req.database); }
    if (req.mode !== mode) die('the request file says mode ' + req.mode + ', the run was started as ' + mode);
  } else {
    req = R.normalize(id || 'manual', JSON.stringify(Object.assign({ mode }, manual)));
    req.source = 'Run workflow inputs';
  }
} catch (e) { die('request refused: ' + e.message); }
fs.writeFileSync(path.join(W, 'request.json'), JSON.stringify(req, null, 2) + '\n');
console.log('request: ' + req.mode + ' ' + req.id + ' (' + req.source + ')' + (req.patch ? ', patch: ' + req.patch.edits.length + ' edit(s), transform [' + req.patch.transform.join(', ') + ']' : req.candidate_path ? ', snapshot ' + req.candidate_path : ''));

// ── snapshot candidate: DATA, read with git show, never executed ──
if (req.candidate_ref) {
  if (!safeRef(req.candidate_ref) || !safeRef(req.candidate_path)) die('bad candidate_ref or candidate_path');
  if (!fetch(req.candidate_ref)) die('could not fetch candidate_ref ' + req.candidate_ref);
  const commit = git(['rev-parse', 'FETCH_HEAD']).trim();
  let buf; try { buf = git(['show', 'FETCH_HEAD:' + req.candidate_path], { encoding: 'buffer' }); } catch (e) { die(req.candidate_path + ' is not in ' + req.candidate_ref); }
  const f = path.join(W, 'candidate.rules');
  fs.writeFileSync(f, buf);
  // the protocol's own pipeline, as the cross-check of lib.crudeStrip (the path travels in the environment)
  const sh = cp.execFileSync('bash', ['-c', "(grep -v '^\\s*//' \"$F\" | sed 's/^[ \\t]*//' | grep -v '^$' || true) | md5sum | cut -d' ' -f1"], { env: { PATH: env.PATH || '', F: f }, encoding: 'utf8' }).trim();
  fs.writeFileSync(path.join(W, 'candidate.json'), JSON.stringify({ source: req.candidate_path + ' @ ' + commit, shellStripMd5: sh }) + '\n');
  console.log('candidate commit ' + commit + ', shell-strip md5 ' + sh);
}

// ── the log branch: ledger, and the last recorded live text ──
const haveLog = fetch('refs/heads/' + logBranch);
// a request is released at most once: a second run of an id that already published is refused
if (haveLog && req.mode === 'publish') {
  const done = tryGit(['show', 'FETCH_HEAD:runs/' + req.id + '/result.json']);
  let st = null; try { st = done && JSON.parse(done).status; } catch (e) { /* unreadable = not published */ }
  if (st === 'published') die('request ' + req.id + ' was already published (runs/' + req.id + '/result.json on ' + logBranch + '). Send a new request file with a new id.');
}
// per database: the default keeps live/LATEST.rules + LEDGER.md (unchanged); a named one uses live/<db>/ and LEDGER-<db>.md
const DB = req.database || '(default)';
const latestDir = DB === '(default)' ? 'live' : 'live/' + DB, ledgerFile = DB === '(default)' ? 'LEDGER.md' : 'LEDGER-' + DB + '.md';
const ledger = haveLog ? tryGit(['show', 'FETCH_HEAD:' + ledgerFile]) : null;
if (ledger !== null) fs.writeFileSync(path.join(W, 'LEDGER.md'), ledger);
const fresh = (env.FRESH_LIVE_DIR || '').trim();
let live = null;
if (fresh && fs.existsSync(path.join(fresh, 'result.json'))) {
  try {
    const r = JSON.parse(fs.readFileSync(path.join(fresh, 'result.json'), 'utf8'));
    if (r.status === 'fetched' && (r.database || '(default)') === DB && r.live && /^ROLLBACK-live-[0-9a-z-]+\.rules$/.test(r.live.file)) {
      const text = fs.readFileSync(path.join(fresh, r.live.file), 'utf8');
      if (L.md5(text) === r.live.md5) live = { text, meta: { source: 'api', note: 'fetched from Google by this run (read-only key)', rulesetName: r.live.rulesetName, updateTime: r.live.updateTime, seenAt: r.endedAt } };
    }
  } catch (e) { console.log('the copy of the read job could not be used: ' + e.message); }
}
if (!live && haveLog) {
  const text = tryGit(['show', 'FETCH_HEAD:' + latestDir + '/LATEST.rules']), meta = tryGit(['show', 'FETCH_HEAD:' + latestDir + '/LATEST.json']);
  if (text !== null) {
    let m = {}; try { m = JSON.parse(meta); } catch (e) { /* no meta */ }
    live = { text, meta: { source: 'log-branch', note: 'NOT fetched now: the copy on branch ' + logBranch + ', last seen live at ' + (m.seenAt || 'an unknown time'), rulesetName: m.rulesetName || null, updateTime: m.releasedAt || null, seenAt: m.seenAt || null } };
  }
}
// the readable texts kept for shortened releases (live/READABLE-<md5>.rules): publish.js picks the one named by the live md5
if (haveLog) {
  const rd = path.join(W, 'readable'); fs.mkdirSync(rd, { recursive: true });
  const names = (tryGit(['ls-tree', '--name-only', 'FETCH_HEAD', 'live/']) || '').split('\n').filter(n => /^live\/READABLE-[0-9a-f]{32}\.rules$/.test(n));
  for (const n of names) { const t = tryGit(['show', 'FETCH_HEAD:' + n]); if (t !== null) fs.writeFileSync(path.join(rd, path.basename(n)), t); }
  if (names.length) console.log('readable copies of shortened releases: ' + names.length);
}
if (live) { fs.writeFileSync(path.join(W, 'live.rules'), live.text); fs.writeFileSync(path.join(W, 'live.json'), JSON.stringify(live.meta, null, 2) + '\n'); console.log('live text for the preview: ' + L.md5(live.text) + ' (' + live.meta.source + ')'); }
else console.log('no live text available for a preview');

// ── soft lock lines: NOTES.md of main, fresh ──
if (fetch('refs/heads/' + main)) { const n = tryGit(['show', 'FETCH_HEAD:NOTES.md']); if (n !== null) fs.writeFileSync(path.join(W, 'NOTES.md'), n); }
if (!fs.existsSync(path.join(W, 'NOTES.md'))) console.log('NOTES.md of ' + main + ' could not be read: the lock check will say so');
