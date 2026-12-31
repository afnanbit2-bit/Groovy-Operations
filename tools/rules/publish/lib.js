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

/* ── v2: patches, lock, expiry, diff ── */

/* How often `needle` occurs in `hay` (overlapping occurrences counted), and where the first one is. */
function occurrences(hay, needle) {
  let n = 0, first = -1, i = hay.indexOf(needle);
  while (i >= 0) { if (first < 0) first = i; n++; i = hay.indexOf(needle, i + 1); }
  return { n, first };
}
const brief = s => { const t = String(s).replace(/\s+/g, ' ').trim(); return t.length > 70 ? t.slice(0, 67) + '...' : t; };

class PatchError extends Error { constructor(code, message, extra) { super(message); this.code = code; Object.assign(this, extra || {}); } }

/* The EDIT kind of a patch. Every old_text must occur EXACTLY ONCE in the base (the crude-stripped live text of the
   moment). All anchors are located in the ORIGINAL base first and then replaced together, so no edit can match text
   another edit wrote and the order of the list does not matter. Throws PatchError CONFLICT (anchor missing or
   ambiguous: live is not what the author saw) or BAD_PATCH (the edit list itself is wrong). When EVERY edit is
   already in the text, the text is returned unchanged with alreadyApplied (a request sent twice changes nothing). */
function applyEdits(base, edits) {
  const spans = [], conflicts = [];
  edits.forEach((e, i) => {
    const tag = '#' + (i + 1) + (e.label ? ' (' + e.label + ')' : '') + ' "' + brief(e.old_text) + '"';
    const o = occurrences(base, e.old_text);
    // an insertion keeps its anchor (old_text is part of new_text): if the text around the anchor already IS new_text,
    // applying it again would insert the same lines a second time
    let inPlace = false;
    if (o.n === 1) {
      for (let k = e.new_text.indexOf(e.old_text); k >= 0 && !inPlace; k = e.new_text.indexOf(e.old_text, k + 1)) inPlace = o.first - k >= 0 && base.substr(o.first - k, e.new_text.length) === e.new_text;
      if (!inPlace) { spans.push({ i, start: o.first, end: o.first + e.old_text.length, e, tag }); return; }
    }
    const already = inPlace || (o.n === 0 && e.new_text.length >= 12 && occurrences(base, e.new_text).n === 1);
    conflicts.push({ index: i + 1, label: e.label || null, anchor: brief(e.old_text), found: o.n, alreadyApplied: already,
      text: 'anchor ' + tag + (inPlace ? ' found, but' : o.n === 0 ? ' not found' : ' is ambiguous (' + o.n + ' places)') + (already ? ' [its new_text is already there: this edit looks already applied]' : '') });
  });
  if (conflicts.length && conflicts.length === edits.length && conflicts.every(c => c.alreadyApplied)) return { text: base, applied: [], alreadyApplied: true };
  if (conflicts.length) throw new PatchError('CONFLICT', conflicts.map(c => c.text).join('; '), { conflicts });
  spans.sort((a, b) => a.start - b.start);
  for (let k = 1; k < spans.length; k++) if (spans[k].start < spans[k - 1].end) throw new PatchError('BAD_PATCH', 'edits ' + spans[k - 1].tag + ' and ' + spans[k].tag + ' overlap: merge them into one edit');
  let out = '', at = 0;
  for (const s of spans) { out += base.slice(at, s.start) + s.e.new_text; at = s.end; }
  out += base.slice(at);
  return { text: out, applied: spans.map(s => ({ index: s.i + 1, label: s.e.label || null, line: base.slice(0, s.start).split('\n').length, removedBytes: bytes(s.e.old_text), addedBytes: bytes(s.e.new_text) })) };
}

/* Shape of a patch object: {edits:[{old_text,new_text,label?}], transform:[name]}. Returns the normalised patch. */
const SIZE_CAP = 256000, SIZE_NEAR = 1000;   // compiled bytes: Google's cap ("must be smaller than"); warn when less than SIZE_NEAR is left
const TRANSFORMS = ['lists', 'diet', 'squeeze', 'shortnames'];
function validatePatch(p) {
  const bad = m => { throw new PatchError('BAD_PATCH', m); };
  if (!p || typeof p !== 'object' || Array.isArray(p)) bad('patch must be an object');
  for (const k of Object.keys(p)) if (k !== 'edits' && k !== 'transform') bad('unknown patch key: ' + k);
  const edits = p.edits === undefined ? [] : p.edits, transform = p.transform === undefined ? [] : p.transform;
  if (!Array.isArray(edits) || !Array.isArray(transform)) bad('patch.edits and patch.transform must be lists');
  if (!edits.length && !transform.length) bad('the patch is empty: give edits and/or transform');
  if (edits.length > 60) bad('more than 60 edits');
  const out = [];
  edits.forEach((e, i) => {
    const t = 'edit #' + (i + 1) + ': ';
    if (!e || typeof e !== 'object' || Array.isArray(e)) bad(t + 'must be an object');
    for (const k of Object.keys(e)) if (['old_text', 'new_text', 'label'].indexOf(k) < 0) bad(t + 'unknown key ' + k);
    if (typeof e.old_text !== 'string' || typeof e.new_text !== 'string') bad(t + 'old_text and new_text must be strings');
    if (!e.old_text.trim()) bad(t + 'old_text is empty (an insertion needs an anchor: repeat the anchor in new_text)');
    if (e.old_text.length > 30000 || e.new_text.length > 60000) bad(t + 'too long');
    if (e.old_text === e.new_text) bad(t + 'old_text equals new_text');
    if (/\r/.test(e.old_text + e.new_text)) bad(t + 'contains CR characters: use LF line ends');
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(e.old_text + e.new_text)) bad(t + 'contains control characters');
    if (e.label !== undefined && (typeof e.label !== 'string' || !/^[A-Za-z0-9 ._:\/-]{0,80}$/.test(e.label))) bad(t + 'label: letters, digits, space . _ : / - only, at most 80');
    out.push({ old_text: e.old_text, new_text: e.new_text, label: e.label || '' });
  });
  transform.forEach(n => { if (TRANSFORMS.indexOf(n) < 0) bad('unknown transform: ' + String(n).slice(0, 40) + ' (known: ' + TRANSFORMS.join(', ') + ')'); });
  if (new Set(transform).size !== transform.length) bad('a transform is named twice');
  if (transform.indexOf('squeeze') >= 0 && transform.slice(-2).join() !== 'squeeze,shortnames') bad('"squeeze" must come right before "shortnames", and both last');
  return { edits: out, transform: transform.slice() };
}

/* Soft lock (protocol rule h). A lock line in NOTES.md on main:  PUBLISHING: <who> since <UTC time>, base md5 <md5> ...
   The owner of a line is the session named in <who> (afnan / ammar). A line is fresh for `staleMin` minutes. A fresh
   line of ANOTHER session (or of nobody we can name, or with a time we cannot read) blocks the publish. */
function sessionOf(text) {
  const a = /afnan/i.test(text || ''), b = /ammar/i.test(text || '');
  return a && !b ? 'afnan' : b && !a ? 'ammar' : 'unknown';
}
function lockCheck(notesText, session, now, staleMin) {
  const max = staleMin || 120, locks = [];
  for (const line of String(notesText || '').split('\n')) {
    const m = /^\s*(?:[-*]\s*)?PUBLISHING:\s*(.+)$/.exec(line);
    if (!m) continue;
    const body = m[1], cut = body.search(/\bsince\b/i);
    const who = (cut >= 0 ? body.slice(0, cut) : body.split(',')[0]).trim();
    const t = /(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(cut >= 0 ? body.slice(cut) : '');
    const since = t ? new Date(t[1] + 'T' + t[2] + ':' + t[3] + ':' + (t[4] || '00') + 'Z') : null;
    const ageMin = since && !isNaN(since) ? Math.round((now.getTime() - since.getTime()) / 60000) : null;
    const owner = sessionOf(who);
    const fresh = ageMin === null || (ageMin < max && ageMin > -24 * 60);
    locks.push({ who: cell(who).slice(0, 80), owner, since: since && !isNaN(since) ? since.toISOString() : null, ageMin, fresh, mine: owner !== 'unknown' && owner === session });
  }
  return { locks, blocking: locks.filter(l => l.fresh && !l.mine) };
}

/* A strict UTC instant: 2026-12-22T12:00:00Z (seconds optional). null when it is not one. */
function parseInstant(s) {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(:\d{2})?(?:\.\d+)?Z$/.exec(String(s || '').trim());
  if (!m) return null;
  const d = new Date(m[1] + 'T' + m[2] + (m[3] || ':00') + 'Z');
  return isNaN(d) ? null : d;
}

/* Line diff of two texts (LCS on the part between the common head and tail). {added, removed, text}: `text` is a
   plain -/+ listing with line numbers of the OLD text, cut at maxLines. Texts too different to align cheaply are
   reported by counts only. */
function lineDiff(a, b, maxLines) {
  const A = a.split('\n'), B = b.split('\n');
  let h = 0; while (h < A.length && h < B.length && A[h] === B[h]) h++;
  let t = 0; while (t < A.length - h && t < B.length - h && A[A.length - 1 - t] === B[B.length - 1 - t]) t++;
  const x = A.slice(h, A.length - t), y = B.slice(h, B.length - t), n = x.length, m = y.length, out = [];
  let added = 0, removed = 0;
  if (n * m > 30e6) return { added: m, removed: n, text: '(the texts differ too much for a line listing: ' + n + ' lines replaced by ' + m + ')\n', truncated: true };
  const W = m + 1, T = new Uint16Array((n + 1) * W);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) T[i * W + j] = x[i] === y[j] ? T[(i + 1) * W + j + 1] + 1 : Math.max(T[(i + 1) * W + j], T[i * W + j + 1]);
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && x[i] === y[j]) { i++; j++; }
    else if (i < n && (j === m || T[(i + 1) * W + j] >= T[i * W + j + 1])) { out.push('-' + String(h + i + 1).padStart(5) + ' ' + x[i]); removed++; i++; }
    else { out.push('+' + String(h + i + 1).padStart(5) + ' ' + y[j]); added++; j++; }
  }
  const cap = maxLines || 0, cutAt = cap && out.length > cap;
  return { added, removed, text: (cutAt ? out.slice(0, cap).concat('... ' + (out.length - cap) + ' more changed lines (full listing: preview.diff)') : out).join('\n') + (out.length ? '\n' : ''), truncated: !!cutAt };
}

module.exports = { SIZE_CAP, SIZE_NEAR, md5, bytes, crudeStrip, codeOnly, matchBlocks, compareBlocks, sanity, classifyApiError, messageOf, utcStamp, rollbackName, ledgerRow, num, cell,
  occurrences, brief, PatchError, applyEdits, validatePatch, TRANSFORMS, sessionOf, lockCheck, parseInstant, lineDiff };
