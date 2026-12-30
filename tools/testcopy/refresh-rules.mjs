#!/usr/bin/env node
// tools/testcopy/refresh-rules.mjs: re-read the LIVE Firestore rules text from the publish workflow's log branch and store it in
// tools/testcopy/rules-live/ (the test copy loads these by default). Run it after every rules release, then commit rules-live/.
//   node tools/testcopy/refresh-rules.mjs [--remote=origin] [--branch=rules-live-log]
// The log branch holds live/LATEST.rules (+ LATEST.json with the md5) for (default) and live/hrm-db/ for hrm-db; the workflow writes
// them after each release. Reads from git only (a fetch of that branch from the repo's own remote); never touches Firebase.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { HERE, REPO, md5 } from './lib.mjs';

const arg = (k, d) => (process.argv.find(a => a.startsWith(`--${k}=`)) || '').split('=')[1] || d;
const remote = arg('remote', 'origin'), branch = arg('branch', 'rules-live-log');
const git = (...a) => { const r = spawnSync('git', a, { cwd: REPO, encoding: 'utf8', maxBuffer: 64 << 20 }); if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`); return r.stdout; };
git('fetch', remote, branch);
const ref = `${remote}/${branch}`;
const out = {};
for (const [db, dir, file] of [['(default)', 'live', 'default.rules'], ['hrm-db', 'live/hrm-db', 'hrm-db.rules']]) {
  const text = git('show', `${ref}:${dir}/LATEST.rules`), meta = JSON.parse(git('show', `${ref}:${dir}/LATEST.json`));
  if (md5(text) !== meta.md5 || Buffer.byteLength(text) !== meta.bytes) throw new Error(`${db}: the stored text has md5 ${md5(text)}, LATEST.json says ${meta.md5}`);
  fs.writeFileSync(path.join(HERE, 'rules-live', file), text);
  out[db] = { file, md5: meta.md5, bytes: meta.bytes, releasedAt: meta.releasedAt, request: meta.request };
  console.log(`${db}: md5 ${meta.md5} (${meta.bytes} B, released ${meta.releasedAt}, request ${meta.request})`);
}
out.source = `branch ${ref}, live/LATEST.rules and live/hrm-db/LATEST.rules (written by the publish workflow after each release)`;
fs.writeFileSync(path.join(HERE, 'rules-live', 'MANIFEST.json'), JSON.stringify(out, null, 2) + '\n');
console.log('done. Also compare with the last row of LEDGER.md / LEDGER-hrm-db.md on that branch, then commit tools/testcopy/rules-live/.');
