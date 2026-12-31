'use strict';
/* Patches for the rules publisher: a request names an EDIT SET, not a finished file. The publisher applies it to
   whatever is live AT RUN TIME (docs/claude/rules-publish-protocol.md, "Patches").

     apply(liveText, patch, opts) -> { text, base, edits, transforms, equivalence }

   Two kinds, applied in this order:
     edits      exactly-once anchors (lib.applyEdits). Changes behaviour: that is their purpose.
     transform  named, deterministic, behaviour-PRESERVING rewrites built from tools/rules/*. Each one is proven on the
                spot: the inlining checker (tools/rules/chk/check.js) must find the text before and after the
                transform identical on every match path and every allow, and the scope lint must find 0 violations.
                A transform that cannot be proven is refused (PatchError NOT_EQUIVALENT / TRANSFORM_FAILED).
                `squeeze` and `shortnames` are the last two and work on every release while live is in that form; the text before
                them is kept as the readable text, and patches are applied to that one.

   The tools are run as child node processes with file arguments this module creates: no shell, no request text in a
   command line. Plain node, no npm dependencies. */
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process');
const L = require('./lib');
const SN = require('./shortnames');
const SQ = require('./squeeze');

const SP_DEF = "function sp(s) { return s.split(','); }";
const DIET_OFF = 'rsActive,lockedByMe,whOrdStr';   // the three helpers that did not pay for themselves (diet AB = 15 helpers)

function tool(toolsDir, rel, args, env) {
  const f = path.join(toolsDir, rel);
  if (!fs.existsSync(f)) throw new L.PatchError('TRANSFORM_FAILED', 'tool not found on the publisher\'s branch: tools/rules/' + rel);
  const r = cp.spawnSync(process.execPath, [f].concat(args), { encoding: 'utf8', timeout: 120000, maxBuffer: 1 << 26, env: Object.assign({ PATH: process.env.PATH || '' }, env || {}) });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || ''), error: r.error || null };
}
const must = (r, what) => { if (r.error || r.code !== 0) throw new L.PatchError('TRANSFORM_FAILED', what + ' failed: ' + String((r.error && r.error.message) || r.out).trim().split('\n').slice(-2).join(' / ').slice(0, 400)); return r; };

/* lists = tierA on the LONG field-name lists only (8 or more items, never a list of people): ['a','b',...] becomes sp('a,b,...') with
   ONE helper, sp = split(','). About 5 KB compiled on live dc0c49a2 in 93 places. One kind of change and nothing else, so it is the
   first thing to reach for when a rule does not fit. */
const LONG = '8';
const lists = (text, toolsDir, tmp) => tierA(text, toolsDir, tmp, { LONG });
function tierA(text, toolsDir, tmp, env) {
  const f = n => path.join(tmp, n), hasSp = text.split('\n').indexOf(SP_DEF) >= 0;
  if (!hasSp && /^function sp\(/m.test(text)) throw new L.PatchError('TRANSFORM_FAILED', 'live has a different function named sp: the transform cannot be applied');
  fs.writeFileSync(f('in.rules'), text);
  must(tool(toolsDir, 'tierA.js', [f('in.rules'), f('A.rules'), f('A.json')].concat(hasSp ? ['--no-helper'] : []), env), 'tierA');
  const l = JSON.parse(fs.readFileSync(f('A.json'), 'utf8'));
  return { text: L.crudeStrip(fs.readFileSync(f('A.rules'), 'utf8')), report: { lists: l.length, listItems: l.reduce((a, c) => a + c.items.length, 0), helpers: hasSp ? '' : 'sp:' + l.length } };
}

/* diet = tierA (all-string lists -> sp('a,b')) then tierB (15 service-scope helpers), the transforms that produced
   candidate AB. Made safe to run on a text that was ALREADY dieted (live after the first diet publish):
   - the sp helper is not added twice;
   - existing helper definitions are hidden from tierB (it would rewrite `rqd().status == 'void'` inside rqVoid itself
     into a call of rqVoid) and a definition tierB adds again is dropped when it is identical to the existing one.
   A different function that already uses a helper's name is refused. */
function diet(text, toolsDir, tmp) {
  const f = n => path.join(tmp, n), one = tierA(text, toolsDir, tmp);   // writes A.rules
  // pass 1 only to learn the helper names tierB owns
  must(tool(toolsDir, 'tierB.js', [f('A.rules'), f('B0.rules'), f('B0.json')], { OFF: DIET_OFF }), 'tierB');
  const names = JSON.parse(fs.readFileSync(f('B0.json'), 'utf8')).map(h => h.name);
  const kept = [];
  const masked = fs.readFileSync(f('A.rules'), 'utf8').split('\n').map(line => {
    const m = /^function (\w+)\(/.exec(line);
    if (!m || names.indexOf(m[1]) < 0) return line;
    kept.push(line); return '//@@KEEP' + (kept.length - 1) + '@@';
  });
  fs.writeFileSync(f('Am.rules'), masked.join('\n'));
  must(tool(toolsDir, 'tierB.js', [f('Am.rules'), f('B.rules'), f('B.json')], { OFF: DIET_OFF }), 'tierB');
  const helpers = JSON.parse(fs.readFileSync(f('B.json'), 'utf8'));
  const seen = new Map(), out = [];
  for (let line of fs.readFileSync(f('B.rules'), 'utf8').split('\n')) {
    const k = /^\/\/@@KEEP(\d+)@@$/.exec(line);
    if (k) line = kept[Number(k[1])];
    const m = /^function (\w+)\(/.exec(line);
    if (m && names.indexOf(m[1]) >= 0) {
      if (seen.has(m[1])) { if (seen.get(m[1]) !== line) throw new L.PatchError('TRANSFORM_FAILED', 'live already has a different function named ' + m[1] + ': the diet cannot be applied'); continue; }
      seen.set(m[1], line);
    }
    out.push(line);
  }
  const result = L.crudeStrip(out.join('\n'));
  return { text: result, report: { lists: one.report.lists, listItems: one.report.listItems, helpers: helpers.filter(h => h.count > 0).map(h => h.name + ':' + h.count).join(' ') } };
}
const REGISTRY = { lists, diet };
/* 'shortnames' is not in the registry: it is the LAST step (see apply) and is applied to every release while live is shortened. */
const LAST = 'shortnames', SQUEEZE = 'squeeze';
/* the proof for squeeze: own parser, own rules, no code shared with squeeze.js (chk/deepcheck.js) */
const deep = (toolsDir, a, b) => require(path.join(toolsDir, 'chk', 'deepcheck.js')).compare(a, b);

/* Proof that `after` behaves as `before`. sp('a,b') is expanded back to a list on both sides first (unsp.js): the
   checker compares lists, and tierA only writes items without a comma, which is re-checked here. */
function proveEquivalent(before, after, toolsDir, tmp) {
  const f = n => path.join(tmp, n);
  const bad = m => { throw new L.PatchError('NOT_EQUIVALENT', m); };
  if (after.split('\n').filter(l => /^function sp\(/.test(l)).some(l => l !== SP_DEF)) bad('the sp helper is not the canonical one');
  for (const m of after.split('\n').filter(l => l !== SP_DEF).join('\n').matchAll(/\bsp\(([^)\n]*)\)/g)) if (!/^'[A-Za-z0-9_@.\- ,]*'$/.test(m[1])) bad('an sp() call has an argument the proof does not cover: sp(' + L.brief(m[1]) + ')');
  fs.writeFileSync(f('eq-before.rules'), before); fs.writeFileSync(f('eq-after.rules'), after);
  must(tool(toolsDir, 'unsp.js', [f('eq-before.rules'), f('eq-before.x.rules')]), 'unsp');
  must(tool(toolsDir, 'unsp.js', [f('eq-after.rules'), f('eq-after.x.rules')]), 'unsp');
  let r;
  try { r = require(path.join(toolsDir, 'chk', 'check.js')).compare(f('eq-before.x.rules'), f('eq-after.x.rules')); }
  catch (e) { throw new L.PatchError('NOT_EQUIVALENT', 'the equivalence checker could not read the text: ' + String(e.message).split('\n')[0].slice(0, 300)); }
  if (r.diff || r.unproven.length) bad('the transform changed behaviour on ' + r.diff + ' match path(s)' + (r.unproven.length ? ', ' + r.unproven.length + ' function(s) unproven' : '') + ': ' + r.lines.concat(r.unproven).slice(0, 4).join(' | ').slice(0, 600));
  if (r.A.nm !== r.B.nm || r.A.allows !== r.B.allows) bad('match / allow counts differ: before ' + r.A.nm + '/' + r.A.allows + ', after ' + r.B.nm + '/' + r.B.allows);
  const lint = tool(toolsDir, path.join('chk', 'scopelint.js'), [f('eq-after.rules')]);
  if (lint.error || lint.code !== 0) bad('scope lint: ' + lint.out.trim().split('\n').slice(-3).join(' | ').slice(0, 400));
  return { paths: r.keys, matches: r.B.nm, allows: r.B.allows, mismatches: 0, functionsBefore: r.A.nf, functionsAfter: r.B.nf, scopeLint: lint.out.trim().split('\n').pop() };
}

/* Apply a validated patch to a live text. The base is the crude strip of live (the published text already is one). */
function apply(liveText, patch, opts) {
  const toolsDir = (opts && opts.toolsDir) || path.join(__dirname, '..');
  let base = L.crudeStrip(liveText);
  const res = { base, text: base, edits: [], transforms: [], equivalence: null, squeeze: null, readable: null, names: null };
  /* Shortened live: the patch is applied to the READABLE text kept next to it, and the result is shortened again at the end.
     The readable text must give live back exactly (same text, same md5), or nothing is done. */
  const names = patch.transform.indexOf(LAST) >= 0;
  if (names && patch.transform[patch.transform.length - 1] !== LAST) throw new L.PatchError('BAD_PATCH', '"' + LAST + '" must be the last transform');
  const steps = patch.transform.filter(n => n !== LAST && n !== SQUEEZE);
  const readable = opts && typeof opts.readable === 'string' ? L.crudeStrip(opts.readable) : null;
  let sticky = false, squeezed = false;
  /* Without the readable copy a patch would be applied to the machine-made text: an anchor may match there by chance, and the readable text would
     be lost for good. Refused for every patch; a snapshot (rollback) does not come through here. */
  if (readable === null && SQ.looksSqueezed(base)) {
    const at = 'live/READABLE-' + L.md5(liveText) + '.rules';
    throw new L.PatchError('NO_READABLE', 'live ' + L.md5(liveText) + ' is squeezed and its readable copy (' + at + ' on the log branch) was not found, so no patch can be applied. If that file is on the log branch, it only could not be fetched: run the request again. If it is not there, the run that released this text could not record it: take readable.rules from that run\'s artifact rules-publish-out (kept 90 days) and commit it to the log branch as ' + at + '. If the artifact is gone, the readable text before that release with the same edits applied does as well: the file is only accepted when it is proven to say the same as live. A snapshot (rollback) works without it');
  }
  if (readable !== null) {
    /* Live is either the readable text with short names (byte for byte), or its squeezed form. The squeezed form is not made again but PROVEN
       to say the same as the readable text, so a later change of squeeze.js can never lock the publisher out. */
    let m = null, why = ''; try { m = SN.mangle(readable); } catch (e) { why = 'it cannot be shortened: ' + e.message; }
    if (!m || m.text !== base) {
      if (SQ.isSqueezed(base)) try { const r = deep(toolsDir, readable, base); if (r.lines.length) why = r.lines.length + ' condition(s) differ'; else squeezed = true; } catch (e) { why = why || String(e.message).slice(0, 200); }
      if (!squeezed) throw new L.PatchError('NAMES_MISMATCH', 'the readable copy kept next to live (' + L.md5(readable) + ') does not give live ' + L.md5(base) + ' when shortened' + (why ? ' (' + why + ')' : '') + '. Someone published outside the workflow, or the copy is stale. Nothing was changed');
    }
    base = readable; res.base = readable; res.text = readable; sticky = true;
  }
  if (patch.edits.length) {
    const e = L.applyEdits(base, patch.edits);
    res.text = L.crudeStrip(e.text); res.edits = e.applied;
  }
  if (steps.length) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-patch-'));
    try {
      for (const name of steps) {
        if (!REGISTRY[name]) throw new L.PatchError('BAD_PATCH', 'unknown transform ' + name);
        const before = res.text, t = REGISTRY[name](before, toolsDir, tmp);
        res.equivalence = proveEquivalent(before, t.text, toolsDir, tmp);
        res.transforms.push(Object.assign({ name, bytesBefore: L.bytes(before), bytesAfter: L.bytes(t.text) }, t.report));
        res.text = t.text;
      }
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  }
  if (names || sticky) {
    const before = res.text; let m, short = before;
    if (squeezed || patch.transform.indexOf(SQUEEZE) >= 0) {
      let q; try { q = SQ.squeeze(before); } catch (e) { throw new L.PatchError('TRANSFORM_FAILED', 'squeeze failed: ' + e.message); }
      short = L.crudeStrip(q.text);
      res.transforms.push({ name: SQUEEZE, bytesBefore: L.bytes(before), bytesAfter: L.bytes(short), helpers: q.report.templates.helpers, inlined: q.report.inlined, sticky: squeezed });
    }
    try { m = SN.mangle(short); if (SN.restore(m.text, m.map) !== short) throw new Error('the shortened text does not give the text before it back'); }
    catch (e) { throw new L.PatchError('TRANSFORM_FAILED', 'shortnames failed: ' + e.message); }
    res.readable = before; res.names = Object.keys(m.map).filter(k => m.map[k] !== k).length;
    res.transforms.push({ name: LAST, bytesBefore: L.bytes(short), bytesAfter: L.bytes(m.text), functions: res.names, sticky });
    res.text = L.crudeStrip(m.text);
    if (res.text !== m.text) throw new L.PatchError('TRANSFORM_FAILED', 'shortnames: the shortened text is not its own crude strip');
    if (short !== before) {                                       // proven on the text that goes live, not on a step before it
      let r; try { r = deep(toolsDir, before, res.text); } catch (e) { throw new L.PatchError('NOT_EQUIVALENT', 'squeeze could not be proven: ' + String(e.message).slice(0, 300)); }
      if (!r.equal) throw new L.PatchError('NOT_EQUIVALENT', 'squeeze changed behaviour or broke a limit: ' + r.lines.concat(r.over).slice(0, 4).join(' | ').slice(0, 600));
      res.squeeze = { pairs: r.pairs, conditions: r.conditions, worstBefore: r.before.worst, worstAfter: r.after.worst, overBefore: r.before.over, overAfter: r.after.over, depth: r.after.depth, functions: r.after.functions };
    }
  }
  return res;
}

/* AST node count of a rules text (tools/rules/ast.js), or null when the counter is not there / cannot read the text. */
function nodeCount(text, toolsDir, astTool) {
  const f = astTool || path.join(toolsDir || path.join(__dirname, '..'), 'ast.js');
  if (!fs.existsSync(f)) return { nodes: null, why: 'tools/rules/ast.js is not on the publisher\'s branch' };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-ast-'));
  try {
    fs.writeFileSync(path.join(tmp, 't.rules'), text);
    const r = cp.spawnSync(process.execPath, [f, path.join(tmp, 't.rules')], { encoding: 'utf8', timeout: 60000, env: { PATH: process.env.PATH || '' } });
    if (r.error || r.status !== 0) return { nodes: null, why: String((r.error && r.error.message) || r.stderr || '').trim().split('\n').pop().slice(0, 160) };
    const j = JSON.parse(r.stdout.trim().split('\n').pop());
    return Number.isFinite(j.nodes) ? { nodes: j.nodes } : { nodes: null, why: 'no node figure' };
  } catch (e) { return { nodes: null, why: String(e.message).split('\n')[0].slice(0, 160) }; }
  finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

/* Compiled size of a rules text (tools/rules/csize.js), or null with the reason when it cannot be counted. */
function compiledSize(text, toolsDir) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-size-'));
  try { fs.writeFileSync(path.join(tmp, 't.rules'), text); return { bytes: require(path.join(toolsDir || path.join(__dirname, '..'), 'csize.js')).sizeOf(path.join(tmp, 't.rules')) }; }
  catch (e) { return { bytes: null, why: String(e.message).split('\n')[0].slice(0, 160) }; }
  finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

module.exports = { apply, diet, lists, compiledSize, proveEquivalent, nodeCount, SP_DEF, DIET_OFF };
