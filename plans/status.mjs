// Prints every builder's status card from plans/*.md in one table. Plain node, no dependencies.
// Usage: node plans/status.mjs
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = dirname(fileURLToPath(import.meta.url));
const skip = new Set(['README.md', 'TEMPLATE.md']);
const rows = [];
for (const f of readdirSync(dir).filter((n) => n.endsWith('.md') && !skip.has(n))) {
  const text = readFileSync(join(dir, f), 'utf8');
  const m = text.match(/^---\n([\s\S]*?)\n---/);
  const card = {};
  if (m) for (const line of m[1].split('\n')) {
    const i = line.indexOf(':');
    if (i > 0) card[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  rows.push({ file: f, ...card });
}
rows.sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || '')));
for (const r of rows) {
  console.log(`${r.file}  (${r.owner || '?'}, updated ${r.updated || '?'})`);
  console.log(`  now:     ${r.now || '-'}`);
  console.log(`  next:    ${r.next || '-'}`);
  console.log(`  blocked: ${r.blocked || '-'}\n`);
}
if (!rows.length) console.log('No plan files found.');
