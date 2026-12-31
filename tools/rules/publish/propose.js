#!/usr/bin/env node
'use strict';
/* ONE COMMAND for a session to ask for a rules publish. It previews the patch locally on the latest known live text
   (no key, no Google call), prints exactly what the reviewer will see, and writes the request file. Nothing is pushed
   and nothing is published: you commit and push the one file it wrote.

     node tools/rules/publish/propose.js <id> --who "Afnan's Claude" --what "one line" \
          [--edits edits.json] [--transform diet] [--session afnan|ammar] [--pin] [--allow-removed "<paths>|ALL"]
          [--database hrm] [--expires-min 180] [--override-lock "reason"] [--mode check] [--live file.rules] [--max-nodes N]

     <id>          <yyyymmdd>-<hhmm>utc-<who>-<word>, letters digits . _ - only (the request file name)
     --edits       JSON file: [{"old_text":"...","new_text":"...","label":"..."}]. Each old_text must occur exactly
                   once in live (crude-stripped text: no indentation, no // comment lines).
     --transform   diet = sp() string lists + the service-scope helpers, proven equivalent on the spot
     --database    target database; default (default). A named one uses live/<db>/LATEST.rules and LEDGER-<db>.md of the log branch
     --pin         publish ONLY if the result is byte-identical to this preview (stops when live has moved)
     --live        preview on this file instead of live/LATEST.rules of origin/rules-live-log
   Exit 0 = request file written. Any other exit = nothing written; the message says why. */
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process');
const R = require('./request');

const argv = process.argv.slice(2), opt = {}, pos = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--pin') opt.pin = '1';
  else if (/^--[a-z-]+$/.test(argv[i])) { if (argv[i + 1] === undefined) die(argv[i] + ' needs a value'); opt[argv[i].slice(2)] = argv[++i]; }
  else pos.push(argv[i]);
}
function die(m) { console.error('propose: ' + m); process.exit(2); }
if (pos.length !== 1) die('usage: propose.js <id> --who ... --what ... [--edits file] [--transform diet]   (see the head of this file)');
const id = pos[0], mode = opt.mode || 'publish';
const root = cp.execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const dest = path.join(root, 'rules-publish-requests', id + '.json');
if (fs.existsSync(dest)) die(dest + ' already exists: a request is acted on once, pick a new id');

const req = { mode, who: opt.who || '', what_changed: opt.what || '' };
if (opt.session) req.session = opt.session;
if (opt.database && opt.database !== '(default)') req.database = opt.database;
const DBN = req.database || '(default)', LDIR = DBN === '(default)' ? 'live' : 'live/' + DBN, LEDG = DBN === '(default)' ? 'LEDGER.md' : 'LEDGER-' + DBN + '.md';
if (opt['allow-removed']) req.allow_removed_blocks = opt['allow-removed'];
if (opt['override-lock']) req.override_lock = opt['override-lock'];
if (opt['max-nodes']) req.max_nodes = opt['max-nodes'];
if (opt['expires-min']) { const m = Number(opt['expires-min']); if (!(m > 0)) die('--expires-min must be a number of minutes'); req.expires_at = new Date(Date.now() + m * 60000).toISOString().replace(/\.\d+Z$/, 'Z'); }
req.patch = {};
if (opt.edits) { let e; try { e = JSON.parse(fs.readFileSync(opt.edits, 'utf8')); } catch (x) { die('--edits: ' + x.message); } req.patch.edits = Array.isArray(e) ? e : e.edits; }
if (opt.transform) req.patch.transform = opt.transform.split(',').map(s => s.trim()).filter(Boolean);
try { R.normalize(R.idOf(id + '.json'), JSON.stringify(req)); } catch (e) { die('the request would be refused: ' + e.message); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-propose-'));
const git = a => { try { return cp.execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { return null; } };
let liveFile = opt.live, meta = { source: 'file', note: 'the file ' + opt.live + ' given to propose.js' };
if (!liveFile) {
  if (git(['fetch', '--no-tags', 'origin', 'rules-live-log']) === null) die('could not fetch origin/rules-live-log (use --live <file>)');
  const text = git(['show', 'FETCH_HEAD:' + LDIR + '/LATEST.rules']); let m = {}; try { m = JSON.parse(git(['show', 'FETCH_HEAD:' + LDIR + '/LATEST.json'])); } catch (e) { /* none */ }
  if (text === null) die(LDIR + '/LATEST.rules is not on origin/rules-live-log yet: run a fetch request first');
  liveFile = path.join(tmp, 'live.rules'); fs.writeFileSync(liveFile, text);
  meta = { source: 'log-branch', note: 'NOT fetched now: the copy on branch rules-live-log, last seen live at ' + (m.seenAt || 'an unknown time'), rulesetName: m.rulesetName || null, updateTime: m.releasedAt || null };
  /* shortened live: hand over the readable copy kept for exactly this text, as resolve.js does in the workflow */
  const md5 = require('./lib').md5(require('./lib').crudeStrip(text)), copy = DBN === '(default)' ? git(['show', 'FETCH_HEAD:live/READABLE-' + md5 + '.rules']) : null;
  if (copy !== null) { fs.mkdirSync(path.join(tmp, 'readable')); fs.writeFileSync(path.join(tmp, 'readable', 'READABLE-' + md5 + '.rules'), copy); }
  const led = git(['show', 'FETCH_HEAD:' + LEDG]); if (led !== null) fs.writeFileSync(path.join(tmp, 'LEDGER.md'), led);
}
fs.writeFileSync(path.join(tmp, 'live.json'), JSON.stringify(meta));
fs.writeFileSync(path.join(tmp, 'request.json'), JSON.stringify(R.normalize(R.idOf(id + '.json'), JSON.stringify(req))));
const notes = git(['fetch', '--no-tags', 'origin', 'main']) !== null ? git(['show', 'FETCH_HEAD:NOTES.md']) : null;
if (notes !== null) fs.writeFileSync(path.join(tmp, 'NOTES.md'), notes);
const out = path.join(tmp, 'out');
const env = { PATH: process.env.PATH, MODE: mode, PHASE: 'preview', OUT_DIR: out, REQUEST_FILE: path.join(tmp, 'request.json'), LIVE_FILE: liveFile, LIVE_META_FILE: path.join(tmp, 'live.json'), LEDGER_FILE: path.join(tmp, 'LEDGER.md') };
if (fs.existsSync(path.join(tmp, 'readable'))) env.READABLE_DIR = path.join(tmp, 'readable');
if (notes !== null) env.LOCK_FILE = path.join(tmp, 'NOTES.md');
if (process.env.MAX_NODES) env.MAX_NODES = process.env.MAX_NODES;
const r = cp.spawnSync(process.execPath, [path.join(__dirname, 'publish.js')], { env, encoding: 'utf8' });
const summary = fs.existsSync(path.join(out, 'summary.md')) ? fs.readFileSync(path.join(out, 'summary.md'), 'utf8') : r.stdout + r.stderr;
console.log(summary);
let res = {}; try { res = JSON.parse(fs.readFileSync(path.join(out, 'result.json'), 'utf8')); } catch (e) { /* below */ }
const good = r.status === 0 && (res.status === 'previewed' || res.status === 'checked');
if (!good) { fs.rmSync(tmp, { recursive: true, force: true }); console.error('propose: NOT written (' + (res.stop || res.status || 'the tool failed') + '). Fix the patch and run this again.'); process.exit(r.status || 1); }
if (opt.pin && mode === 'publish') req.pin_result_md5 = res.candidate.md5;
fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.writeFileSync(dest, JSON.stringify(req, null, 1) + '\n');
fs.rmSync(tmp, { recursive: true, force: true });
console.log('Request written: ' + path.relative(process.cwd(), dest));
console.log('Next: git fetch origin main, put ONLY this file on main, push. The run starts by itself.');
if (mode === 'publish') console.log('Tell the reviewer: "' + id + ' will publish ' + res.candidate.md5 + ' on live ' + res.live.md5 + (req.pin_result_md5 ? ' (pinned)' : ' (or the same patch on a newer live text)') + ': ' + (opt.what || '') + '".');
