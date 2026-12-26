// Slims graphify-out/graph.json (built by `graphify update .`) into code-map/graph.json.
// Keeps only what graphify's def/callers/callees/outline/explain/chain/query read:
// names, files, line numbers, call and import edges. Zero dependencies (Node 18+).
// Usage:  graphify update . && node scripts/code-map-slim.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';

const SRC = 'graphify-out/graph.json';
const OUT = 'code-map/graph.json';
const NODE_KEYS = ['id', 'label', 'norm_label', 'source_file', 'source_location', 'file_type', 'community', 'community_name', '_callable', '_callable_class'];
const LINK_KEYS = ['source', 'target', 'relation', 'confidence', 'source_file', 'source_location', 'context', 'weight', 'confidence_score', '_origin'];
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));

const g = JSON.parse(readFileSync(SRC, 'utf8'));
const head = execSync('git rev-parse --short=8 HEAD').toString().trim();
const out = {
  directed: g.directed,
  multigraph: g.multigraph,
  graph: { ...g.graph, built_from_commit: head },
  hyperedges: [],
  nodes: g.nodes.map((n) => pick(n, NODE_KEYS)),
  links: g.links.map((l) => pick(l, LINK_KEYS)),
};
const text = JSON.stringify(out);
for (const bad of ['/Users/', '/private/', '/home/']) {
  if (text.includes(bad)) throw new Error('graph holds a machine path (' + bad + '); not writing it');
}
mkdirSync('code-map', { recursive: true });
writeFileSync(OUT, text);
console.log('wrote ' + OUT + ': ' + out.nodes.length + ' nodes, ' + out.links.length + ' links, ' + (text.length / 1e6).toFixed(1) + ' MB, built from ' + head);
