'use strict';
/* Pure logic of the Firestore rules publisher (docs/claude/rules-publish-protocol.md). No I/O, no network: everything
   here is unit-tested in tools/rules/publish/test/unit.test.js. Plain node, no npm dependencies. */
const crypto = require('crypto');

const md5 = text => crypto.createHash('md5').update(Buffer.from(text, 'utf8')).digest('hex');
const bytes = text => Buffer.byteLength(text, 'utf8');

// The protocol's deploy file, byte for byte what this pipeline prints:
//   grep -v '^\s*//' f | sed 's/^[ \t]*//' | grep -v '^$'
// grep and sed work on lines without their newline and print each kept line followed by "\n"; a last line without a
// newline gets one. GNU grep's \s is [[:space:]] (space, \t, \r, \v, \f; \n cannot occur inside a line).
function crudeStrip(text) {
  if (text === '') return '';
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  const out = [];
  for (const line of lines) {
    if (/^[ \t\r\v\f]*\/\//.test(line)) continue;
    const s = line.replace(/^[ \t]*/, '');
    if (s === '') continue;
    out.push(s);
  }
  return out.length ? out.join('\n') + '\n' : '';
}

/* Blank out string literals and // comments so braces inside them are not counted. Rules strings use ' or " with
   backslash escapes. Regex-like text only occurs inside strings. */
function codeOnly(line) {
  let out = '', q = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === '\'' || c === '"') { q = c; continue; }
    if (c === '/' && line[i + 1] === '/') break;
    out += c;
  }
  return out;
}

/* Every `match` block as its FULL nested path, wildcards normalised ({id} -> {*}, {rest=**} -> {**}) so that renaming
   a wildcard variable is not reported as a removed block. Returns [{path, raw, line}] in file order. */
function matchBlocks(text) {
  const blocks = [], stack = [];
  let depth = 0;
  const lines = text.split('\n');
  for (let n = 0; n < lines.length; n++) {
    const code = codeOnly(lines[n]);
    const m = /^\s*match\s+(\/\S*)\s*\{/.exec(code);
    if (m) {
      const raw = m[1];
      const parent = stack.length ? stack[stack.length - 1] : { path: '', raw: '' };
      const norm = raw.replace(/\{[^{}=]*=\*\*\}/g, '{**}').replace(/\{[^{}*]*\}/g, '{*}');
      const entry = { path: parent.path + norm, raw: parent.raw + raw, line: n + 1, depth };
      blocks.push({ path: entry.path, raw: entry.raw, line: entry.line });
      // account for the braces of this line: path wildcards are balanced, the block brace opens one level
      const rest = code.slice(code.indexOf(raw) + raw.length);
      let d = depth;
      for (const ch of rest) { if (ch === '{') d++; else if (ch === '}') d--; }
      if (d > depth) stack.push(entry);
      depth = d;
      continue;
    }
    for (const ch of code) {
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        while (stack.length && stack[stack.length - 1].depth >= depth) stack.pop();
      }
    }
  }
  return { blocks, finalDepth: depth };
}

/* Protocol rule d: the candidate's block list must include every block of live. `allowed` = intended removals (full
   normalised or raw paths), or ['ALL'] for a rollback to an older text. */
function compareBlocks(liveText, candText, allowed) {
  const live = matchBlocks(liveText), cand = matchBlocks(candText);
  const candSet = new Set(cand.blocks.map(b => b.path));
  const liveSet = new Set(live.blocks.map(b => b.path));
  const allow = new Set((allowed || []).map(s => s.trim()).filter(Boolean));
  const all = allow.has('ALL');
  const missing = [], waived = [];
  for (const b of live.blocks) {
    if (candSet.has(b.path)) continue;
    if (all || allow.has(b.path) || allow.has(b.raw)) waived.push(b.path); else missing.push(b.path);
  }
  const added = cand.blocks.filter(b => !liveSet.has(b.path)).map(b => b.path);
  return {
    liveCount: live.blocks.length, candCount: cand.blocks.length,
    missing: [...new Set(missing)], waived: [...new Set(waived)], added: [...new Set(added)],
    balanced: live.finalDepth === 0 && cand.finalDepth === 0,
    liveDepth: live.finalDepth, candDepth: cand.finalDepth,
  };
}

/* Cheap shape checks on the deploy text. Errors stop the run; warnings are reported. */
function sanity(deployText) {
  const errors = [], warnings = [];
  if (!deployText.trim()) errors.push('the candidate is empty after the strip');
  if (deployText.indexOf('\r') >= 0) errors.push('the candidate contains CR characters (CRLF line ends): convert to LF');
  if (!/^rules_version\s*=\s*['"]2['"]\s*;?\s*$/m.test(deployText)) errors.push('no rules_version = \'2\' line');
  if (!/^service\s+cloud\.firestore\s*\{/m.test(deployText)) errors.push('no `service cloud.firestore {` line');
  if (/match\s+\/\{[^}]*=\*\*\}\s*\{\s*\n\s*allow\s+read\s*,\s*write\s*:\s*if\s+true\s*;/.test(deployText)) {
    errors.push('a catch-all `match /{x=**}` with `allow read, write: if true` (the whole database would be public)');
  }
  if (/\/\*/.test(codeOnlyAll(deployText))) warnings.push('block comment /* */ found: the crude strip keeps those');
  const b = matchBlocks(deployText);
  if (b.finalDepth !== 0) errors.push('unbalanced braces (depth ' + b.finalDepth + ' at end of file)');
  if (!b.blocks.length) errors.push('no match block found');
  return { errors, warnings };
}
function codeOnlyAll(text) { return text.split('\n').map(codeOnly).join('\n'); }

/* Classify a Rules API failure. The compiled-size refusal is the one the Console reports as "unknown error". */
function classifyApiError(status, bodyText) {
  const t = String(bodyText || '');
  if (/compiled executables|smaller than 256000|256,?000 bytes/i.test(t)) {
    const m = /(\d[\d,]{4,})\s*(?:bytes|B)\b/gi; let found = null, x;
    while ((x = m.exec(t))) { const n = Number(x[1].replace(/,/g, '')); if (n !== 256000) found = n; }
    return { code: 'SIZE_CAP', exit: 14, compiledBytes: found };
  }
  if (status === 401 || status === 403) return { code: 'AUTH', exit: 20 };
  if (status === 429) return { code: 'QUOTA', exit: 20 };
  if (status === 400) return { code: 'REJECTED', exit: 13 };
  return { code: 'API_ERROR', exit: 20 };
}

function messageOf(bodyText) {
  try { const j = JSON.parse(bodyText); return (j && j.error && j.error.message) || String(bodyText).slice(0, 600); }
  catch (e) { return String(bodyText || '').slice(0, 600); }
}

const pad = n => String(n).padStart(2, '0');
function utcStamp(d) {
  return { date: d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()),
    time: pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds()),
    hhmm: pad(d.getUTCHours()) + pad(d.getUTCMinutes()),
    compact: d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) };
}
/* Protocol rule e: ROLLBACK-live-<hhmm>utc-<md5 first 8>.rules (the date is added: the log branch keeps every day). */
function rollbackName(d, liveMd5) { const s = utcStamp(d); return 'ROLLBACK-live-' + s.compact + '-' + s.hhmm + 'utc-' + liveMd5.slice(0, 8) + '.rules'; }
const num = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const cell = s => String(s === undefined || s === null ? '' : s).replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
/* One LIVE LEDGER row, same columns as docs/claude/rules-publish-protocol.md. */
function ledgerRow(r) {
  const s = utcStamp(r.releasedAt);
  return '| ' + s.date + ' ' + s.time + ' | ' + cell(r.who) + ' | ' + r.md5 + ' | ' + num(r.bytes) + ' | ' + cell(r.what) + ' | ' + cell(r.rollbackFile) + ' |';
}

module.exports = { md5, bytes, crudeStrip, codeOnly, matchBlocks, compareBlocks, sanity, classifyApiError, messageOf, utcStamp, rollbackName, ledgerRow, num };
