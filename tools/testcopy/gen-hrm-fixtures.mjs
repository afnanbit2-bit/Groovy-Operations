#!/usr/bin/env node
// tools/testcopy/gen-hrm-fixtures.mjs: DEV-TIME generator (not run by the test copy). Bundles the portal's own invented dev fixtures
// (hrm-portal/src/data/devFixtures.ts: leave, announcements, kiosk, shift and attendance requests, overtime, recruitment...) with the
// portal's esbuild, dumps their stored documents to seed-data/hrm-fixtures.json anchored at a FIXED day, so seed.mjs can re-anchor them
// to the seed day and map their invented people onto the seed's ten employees. Needs the portal built once (npm run testcopy).
//   node tools/testcopy/gen-hrm-fixtures.mjs
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { HERE, REPO, RUN_DIR } from './lib.mjs';

const SRC = path.join(RUN_DIR, 'portal-src'), esbuild = path.join(SRC, 'node_modules', '.bin', 'esbuild');
if (!fs.existsSync(esbuild)) { console.error('portal-src not built: run npm run testcopy once'); process.exit(1); }
const ANCHOR = '2026-12-28T07:00:00Z';
const entry = path.join(RUN_DIR, 'gen-entry.ts');
fs.writeFileSync(entry, `
import { devFixtureAdapter } from ${JSON.stringify(path.join(REPO, 'hrm-portal/src/data/devFixtures.ts'))}
const a: any = devFixtureAdapter({ floor: true, p6: true, holidays: true, cards: true })
const out: any = {}
for (const [c, m] of (a.store as Map<string, Map<string, any>>).entries()) { out[c] = {}; for (const [id, d] of m.entries()) out[c][id] = d }
console.log(JSON.stringify(out))
`);
const bundle = path.join(RUN_DIR, 'gen-bundle.mjs');
let r = spawnSync(esbuild, [entry, '--bundle', '--platform=node', '--format=esm', '--outfile=' + bundle, '--alias:@=' + path.join(REPO, 'hrm-portal/src'), '--log-level=error'], { cwd: SRC, encoding: 'utf8' });
if (r.status !== 0) { console.error(r.stderr); process.exit(1); }
// a fixed clock so every relative date is anchored at ANCHOR
const shim = `const __T=${Date.parse(ANCHOR)};const __D=Date;globalThis.Date=class extends __D{constructor(...a){a.length?super(...a):super(__T)}static now(){return __T}};`;
fs.writeFileSync(bundle, shim + fs.readFileSync(bundle, 'utf8'));
r = spawnSync(process.execPath, [bundle], { encoding: 'utf8', maxBuffer: 64 << 20 });
if (r.status !== 0) { console.error(r.stderr); process.exit(1); }
const data = JSON.parse(r.stdout.trim().split('\n').pop());
fs.writeFileSync(path.join(HERE, 'seed-data', 'hrm-fixtures.json'), JSON.stringify({ anchor: ANCHOR, collections: data }));
console.log(Object.entries(data).map(([c, d]) => c + ':' + Object.keys(d).length).join(' '));
