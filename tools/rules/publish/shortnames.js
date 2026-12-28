'use strict';
/* shortnames: give every user function of a rules text a short name (the compiled size counts a function's name once per
   definition and once per call), and prove the rename is exactly that and nothing else.

     mangle(readable)            -> { text, map }       deterministic: the same readable text always gives the same text
     check(readable, text, map)  -> throws on any difference other than the renamed function names
     restore(text, map)          -> the readable text again

   The readable text stays the source of truth: the publisher keeps it on the log branch next to every mangled release
   (live/READABLE-<md5 of the mangled text>.rules) and patches are applied to it, never to the mangled text.
   Only identifier tokens outside strings and comments, not preceded by '.', are touched. A function name that is also used as
   something else (a parameter, a path wildcard, a member) is refused. Plain node, no dependencies. */

const TOKEN = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|\/\/[^\n]*|[A-Za-z_]\w*|[\s\S]/g;
const isWord = t => /^[A-Za-z_]/.test(t);
const RESERVED = new Set(('function return let match allow if else true false null in is service rules_version get exists existsAfter getAfter ' +
  'create update delete read write list request resource auth data path database documents int float bool string bytes map set number any debug ' +
  'math hashing duration timestamp latlng firestore by as do for var new try type void with cloud from to').split(' '));

function tokens(text) { return text.match(TOKEN) || []; }
function prevWord(toks, i) { let j = i - 1; while (j >= 0 && /^\s$/.test(toks[j])) j--; return j >= 0 ? toks[j] : ''; }
function nextWord(toks, i) { let j = i + 1; while (j < toks.length && /^\s$/.test(toks[j])) j++; return j < toks.length ? toks[j] : ''; }

function functionNames(toks) {
  const fns = new Set();
  for (let i = 0; i < toks.length; i++) if (toks[i] === 'function') { let j = i + 1; while (/^\s$/.test(toks[j])) j++; if (isWord(toks[j])) fns.add(toks[j]); }
  return fns;
}

function mangle(readable) {
  const toks = tokens(readable), fns = functionNames(toks), uses = new Map(), bad = new Set();
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]; if (!isWord(t) || !fns.has(t)) continue;
    const p = prevWord(toks, i), n = nextWord(toks, i);
    if (p === '.') bad.add(t + ' is also used as a member');
    else if (n === '(' || p === 'function') uses.set(t, (uses.get(t) || 0) + 1);
    else bad.add(t + ' is also used as something that is not a call');
  }
  if (bad.size) throw new Error('shortnames refused: ' + [...bad].slice(0, 5).join('; '));
  const taken = new Set(toks.filter(isWord));
  const A = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ', AN = A + '0123456789', pool = [];
  for (const c of A) pool.push(c);
  for (const c of A) for (const d of AN) pool.push(c + d);
  for (const c of A) for (const d of A) for (const e of AN) pool.push(c + d + e);
  const order = [...fns].sort((a, b) => (uses.get(b) || 0) - (uses.get(a) || 0) || (a < b ? -1 : 1));
  const map = {}; let pi = 0;
  for (const f of order) {
    while (pi < pool.length && (taken.has(pool[pi]) || RESERVED.has(pool[pi]))) pi++;
    if (pi >= pool.length) throw new Error('shortnames refused: out of names');
    const nn = pool[pi++]; map[f] = nn.length < f.length ? nn : f;
  }
  const out = toks.map((t, i) => (isWord(t) && fns.has(t) && prevWord(toks, i) !== '.') ? map[t] : t).join('');
  check(readable, out, map);
  return { text: out, map };
}

/* The proof: both texts have the same tokens in the same places, a token differs only where it is a renamed function name,
   the map is one to one, and no new name was already a word of the readable text or a rules keyword. */
function check(readable, text, map) {
  const a = tokens(readable), b = tokens(text);
  if (a.length !== b.length) throw new Error('shortnames check: the token counts differ (' + a.length + ' vs ' + b.length + ')');
  const inv = {}; for (const k in map) { if (inv[map[k]] !== undefined && inv[map[k]] !== k) throw new Error('shortnames check: two functions share the name ' + map[k]); inv[map[k]] = k; }
  const words = new Set(a.filter(isWord));
  for (const k in map) if (map[k] !== k && (words.has(map[k]) || RESERVED.has(map[k]))) throw new Error('shortnames check: ' + map[k] + ' already exists in the readable text');
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue;
    if (!(isWord(a[i]) && map[a[i]] === b[i] && prevWord(a, i) !== '.')) throw new Error('shortnames check: token ' + i + ' changed from ' + a[i].slice(0, 30) + ' to ' + b[i].slice(0, 30));
  }
  return true;
}

/* the readable text from a mangled one, by the readable text's own map: it must give the readable text back byte for byte */
function restore(text, map) {
  const inv = {}; for (const k in map) if (map[k] !== k) inv[map[k]] = k;
  const toks = tokens(text);
  return toks.map((t, i) => (isWord(t) && inv[t] !== undefined && prevWord(toks, i) !== '.') ? inv[t] : t).join('');
}

module.exports = { mangle, check, restore, tokens };
