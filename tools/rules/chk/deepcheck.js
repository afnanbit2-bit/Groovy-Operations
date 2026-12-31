'use strict';
/* deepcheck: do two rules texts allow exactly the same? node tools/rules/chk/deepcheck.js before.rules after.rules
   A file of AstJson.java (Google's own reading of a text, .json) is accepted in place of a .rules file.
   Written for publish/squeeze.js and shares NO code with it, nor with the older checker (own tokenizer, parser, name lookup, budget count).

   Method. Every condition is written out in full: each call is replaced by the helper's body, found the way Google's interpreter finds it
   (from the block the helper stands in, outwards), arguments and `let` values put in. Wildcards count by their place in the path, not by name.
   `read`/`write` are split into their methods. Then the SET of conditions must be the same for every match path and every method.
   Rewrites taken as equal, and no others: grouping of && and || chains, 'a,b'.split(',') = ['a','b'], order and repetition of allow lines.

   Failing arguments. Google's interpreter evaluates an argument before the call and hands an error on as a value. The proof does not lean on
   that: an argument or `let` value that can fail stays in the written-out form as "seq(argument; body)" unless the body fails whenever the
   argument does, or the same argument was already evaluated for a call around it. So two texts are only equal here when they are equal both
   for an engine that forgives a failed unused argument and for one that does not.

   Limits, checked on `after`: evaluated expressions (worst case per path and method, nothing short-circuited: at most 1,000, or not more than
   `before`), call depth 20, 7 arguments, 10 lets, helper names unique in their block. */
const METHODS = { read: ['get', 'list'], write: ['create', 'update', 'delete'], get: ['get'], list: ['list'], create: ['create'], update: ['update'], delete: ['delete'] };
const MAX = { evals: 1000, depth: 20, args: 7, lets: 10 };
const PACKAGES = new Set(['math', 'duration', 'timestamp', 'latlng', 'hashing']);
const BUILTIN = ['get', 'exists', 'getAfter', 'existsAfter', 'string', 'int', 'float', 'bool', 'bytes', 'path'];

// ---- text -> tree
function parse(src) {
  let p = 0; const boxed = new Set();
  const fail = m => { throw new Error('deepcheck: ' + m + ' at line ' + src.slice(0, p).split('\n').length + ': ' + src.slice(p, p + 40).replace(/\n/g, ' ')); };
  const sp = () => { for (;;) { const m = /^(?:\s+|\/\/[^\n]*)/.exec(src.slice(p, p + 400)); if (!m) return; p += m[0].length; } };
  const at = s => { sp(); return src.startsWith(s, p); };
  const take = s => { if (!at(s)) fail('expected ' + s); p += s.length; };
  const re = (r, what) => { sp(); r.lastIndex = p; const m = r.exec(src); if (!m) { if (what) fail('expected ' + what); return null; } p = r.lastIndex; return m[0]; };
  const WORD = /[A-Za-z_][A-Za-z0-9_]*/y;
  const word = () => re(WORD, 'a name');
  const isWord = w => { sp(); WORD.lastIndex = p; const m = WORD.exec(src); return !!m && m[0] === w; };
  const list = close => { const l = []; while (!at(close)) { l.push(expr()); if (!at(close)) take(','); } take(close); return l; };
  function string() { sp(); const q = src[p++]; let s = ''; for (;;) { const c = src[p++]; if (c === undefined || c === '\n') fail('open string'); if (c === q) return s; if (c === '\\') { const d = src[p++], v = { n: '\n', t: '\t', r: '\r', '\\': '\\', "'": "'", '"': '"' }[d]; if (v === undefined) fail('escape \\' + d); s += v; } else s += c; } }
  function primary() {
    sp(); const c = src[p];
    if (c === '(') { p++; const e = expr(); take(')'); boxed.add(e); return e; }
    if (c === "'" || c === '"') return ['str', string()];
    if (c === '[') { p++; return ['list'].concat(list(']')); }
    if (c === '{') { p++; const l = ['map']; while (!at('}')) { l.push(expr()); take(':'); l.push(expr()); if (!at('}')) take(','); } take('}'); return l; }
    if (c === '/') { const l = ['path']; while (src[p] === '/') { p++; if (src.startsWith('$(', p)) { p += 2; l.push(expr()); take(')'); } else { const m = /^[A-Za-z0-9_.-]+/.exec(src.slice(p, p + 200)); if (!m) fail('path'); l.push(['str', m[0]]); p += m[0].length; } } return l; }
    const num = re(/\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y); if (num !== null) return ['num', num];
    const w = word();
    if (w === 'true' || w === 'false' || w === 'null') return ['const', w];
    if (at('(')) { p++; return ['call', w].concat(list(')')); }
    return ['var', w];
  }
  function postfix() {
    let e = primary();
    for (;;) {
      if (at('.')) { p++; const w = word(); if (at('(')) { p++; e = ['method', w, e].concat(list(')')); } else e = ['field', w, e]; }
      else if (at('[')) { p++; const x = expr(); if (at(':')) { p++; const y = expr(); take(']'); e = ['range', e, x, y]; } else { take(']'); e = ['index', e, x]; } }
      else return e;
    }
  }
  function unary() { sp(); if (src[p] === '!' && src[p + 1] !== '=') { p++; return ['!', unary()]; } if (src[p] === '-') { p++; return ['neg', unary()]; } return postfix(); }
  const left = (next, ops) => () => { let e = next(); for (;;) { sp(); const o = ops.find(x => /\w/.test(x) ? isWord(x) : src.startsWith(x, p)); if (!o) return e; p += o.length; if (o === 'is') { e = ['is', word(), e]; continue; } e = [o, e, next()]; } };
  const mul = left(unary, ['*', '/', '%']), add = left(mul, ['+', '-']), REL = ['<=', '>=', '==', '!=', '<', '>', 'in', 'is'], rel1 = left(add, REL);
  /* `a in b == c` without brackets: Google's grammar does not read it from left to right, so it is refused here, never guessed */
  const rel = () => { const e = rel1(); if (REL.includes(e[0])) for (const x of e.slice(1)) if (Array.isArray(x) && REL.includes(x[0]) && !boxed.has(x)) fail('comparison of a comparison without brackets'); return e; };
  const and = left(rel, ['&&']), or = left(and, ['||']);
  function expr() { const c = or(); if (!at('?')) return c; p++; const a = expr(); take(':'); return ['?', c, a, expr()]; }
  function block(node) {
    while (!at('}')) {
      const w = word();
      if (w === 'match') { const path = re(/\/[^\s]*(?=\s*\{)/y, 'a path'); take('{'); node.kids.push(block({ path, up: node, kids: [], fns: new Map(), allows: [] })); }
      else if (w === 'function') {
        const f = { name: word(), params: [], lets: [], home: node }; take('('); while (!at(')')) { f.params.push(word()); if (!at(')')) take(','); } take(')'); take('{');
        for (;;) { const s = word(); if (s === 'let') { const n = word(); take('='); f.lets.push([n, expr()]); take(';'); } else if (s === 'return') { f.body = expr(); if (at(';')) take(';'); break; } else fail('unknown statement ' + s); }
        take('}'); if (node.fns.has(f.name)) fail('two functions named ' + f.name + ' in one block'); node.fns.set(f.name, f);
      } else if (w === 'allow') { const ms = [word()]; while (at(',')) { p++; ms.push(word()); } let c = ['const', 'true']; if (at(':')) { p++; if (word() !== 'if') fail('expected if'); c = expr(); } take(';'); if (ms.some(m => !METHODS[m])) fail('unknown method'); node.allows.push({ methods: ms, cond: c }); }
      else fail('unexpected ' + w);
    }
    take('}'); return node;
  }
  re(/rules_version\s*=\s*['"]2['"]\s*;?/y, "rules_version = '2'"); if (word() !== 'service') fail('service'); word(); take('.'); word(); take('{');
  const root = block({ path: '', up: null, kids: [], fns: new Map(), allows: [] }); sp(); if (p < src.length) fail('text after the end');
  return root;
}

/* Google's own tree of a text (tools/rules/AstJson.java) instead of the parser above */
function fromJson(j, up) {
  const n = { path: j.path, up: up || null, fns: new Map(), allows: j.allows };
  for (const f of j.fns) { if (n.fns.has(f.name)) throw new Error('deepcheck: two functions named ' + f.name); n.fns.set(f.name, { name: f.name, params: f.params, lets: f.lets, body: f.body, home: n }); }
  n.kids = j.kids.map(k => fromJson(k, n)); return n;
}

// ---- one table of expressions for both texts: the same number = the same expression
function table() {
  const ids = new Map(), nodes = [], strictMemo = new Map();
  const mk = (op, kids) => { const k = op + '\u0000' + kids.join(','); let i = ids.get(k); if (i === undefined) { i = nodes.length; ids.set(k, i); nodes.push({ op, kids }); } return i; };
  const chain = (op, a, b) => mk(op, [a, b].reduce((l, x) => l.concat(nodes[x].op === op ? nodes[x].kids : [x]), []));
  /* true when an error in `a` always is an error in `n` */
  function strict(a, n) {
    if (a === n) return true;
    const k = a + ',' + n; if (strictMemo.has(k)) return strictMemo.get(k);
    const { op, kids } = nodes[n]; let r;
    if (op === '&&' || op === '||') r = kids.every(x => strict(a, x));
    else if (op === '?') r = strict(a, kids[0]) || (strict(a, kids[1]) && strict(a, kids[2]));
    else r = kids.some(x => strict(a, x));
    strictMemo.set(k, r); return r;
  }
  const show = (n, d) => { const { op, kids } = nodes[n]; return d === 0 && kids.length ? op + '(..)' : op + (kids.length ? '(' + kids.map(x => show(x, (d === undefined ? 5 : d) - 1)).join(', ') + ')' : ''); };
  return { mk, chain, strict, nodes, show };
}

function normalise(root, T) {
  const { mk, nodes } = T, memo = new Map(); let fid = 0;
  const cannotFail = n => { const { op, kids } = nodes[n]; return /^(str|num|const|wild)\b/.test(op) || op === 'var request' || op === 'var resource' || (op === 'list' && kids.every(cannotFail)) || (/^field (auth|method|time)$/.test(op) && nodes[kids[0]].op === 'var request'); };
  const lookup = (node, name) => { for (let b = node; b; b = b.up) if (b.fns.has(name)) return b.fns.get(name); return null; };
  /* a value bound to a name (argument or let): `rest(known)` is what runs with it */
  function bind(vals, known, rest) {
    const risky = [...new Set(vals)].filter(v => !cannotFail(v) && !known.has(v));
    const body = rest(risky.length ? new Set([...known, ...risky]) : known);
    let keep = risky.filter(v => !T.strict(v, body)); if (!keep.length) return body;
    let inner = body; if (nodes[body].op === 'seq') { keep = keep.concat(nodes[body].kids.slice(1)); inner = nodes[body].kids[0]; }
    return mk('seq', [inner].concat([...new Set(keep)].sort((a, b) => a - b)));
  }
  function run(f, args, known) {
    if (f.id === undefined) f.id = ++fid;
    const k = f.id + '|' + args.join(',') + '|' + [...known].sort((a, b) => a - b).join(',');
    if (memo.has(k)) { const r = memo.get(k); if (r === null) throw new Error('deepcheck: recursion in ' + f.name); return r; }
    memo.set(k, null);
    const env = new Map(); f.params.forEach((n, i) => env.set(n, args[i]));
    const step = (i, e, kn) => { if (i === f.lets.length) return ev(f.body, e, f.home, kn); const v = ev(f.lets[i][1], e, f.home, kn); return bind([v], kn, k2 => step(i + 1, new Map([...e, [f.lets[i][0], v]]), k2)); };
    const r = step(0, env, known); memo.set(k, r); return r;
  }
  function ev(e, env, node, known) {
    const g = x => ev(x, env, node, known);
    switch (e[0]) {
      case 'str': return mk('str ' + e[1], []);
      case 'num': return mk('num ' + e[1], []);
      case 'const': return mk('const ' + e[1], []);
      case 'var': if (env.has(e[1])) return env.get(e[1]); for (let b = node; b; b = b.up) if (b.wild && b.wild.has(e[1])) return mk('wild ' + b.wild.get(e[1]), []); return mk('var ' + e[1], []);
      case 'field': return mk('field ' + e[1], [g(e[2])]);
      case 'is': return mk('is ' + e[1], [g(e[2])]);
      case '&&': case '||': return T.chain(e[0], g(e[1]), g(e[2]));
      case 'method': {
        if (e[2][0] === 'var' && PACKAGES.has(e[2][1]) && !env.has(e[2][1])) return mk('package ' + e[2][1] + '.' + e[1], e.slice(3).map(g));
        const l = e.slice(2).map(g), o = nodes[l[0]].op;
        if (e[1] === 'split' && l.length === 2 && o.startsWith('str ') && nodes[l[1]].op === 'str ,' && !/\\/.test(o)) return mk('list', o.slice(4).split(',').map(s => mk('str ' + s, [])));
        return mk('method ' + e[1], l);
      }
      case 'call': {
        const f = lookup(node, e[1]), args = e.slice(2).map(g);
        if (!f) { if (!BUILTIN.includes(e[1])) throw new Error('deepcheck: ' + e[1] + '() is called where it is not visible'); return mk('builtin ' + e[1], args); }
        if (f.params.length !== args.length) throw new Error('deepcheck: wrong number of arguments for ' + e[1]);
        return bind(args, known, k2 => run(f, args, k2));
      }
      case 'package': return mk('package ' + e[1], e.slice(2).map(g));
      default: return mk(e[0], e.slice(1).map(g));
    }
  }
  const out = new Map(); let allows = 0;
  (function go(node, path, depth) {
    const segs = node.path.split('/').filter(Boolean); node.wild = new Map(); let d = depth, full = path;
    for (const s of segs) { const m = /^\{(\w+)(=\*\*)?\}$/.exec(s); if (m) { node.wild.set(m[1], d); full += '/{' + (m[2] ? '**' : '*') + '}'; } else full += '/' + s; d++; }
    for (const a of node.allows) { allows++; const c = ev(a.cond, new Map(), node, new Set()); for (const m of new Set([].concat(...a.methods.map(x => METHODS[x])))) { const k = full + ' ' + m; if (!out.has(k)) out.set(k, new Set()); out.get(k).add(c); } }
    if (node.path && !out.has(full)) out.set(full, new Set());
    node.kids.forEach(k => go(k, full, d));
  })(root, '', 0);
  return { out, allows };
}

/* worst case number of evaluated expressions per path and method, the interpreter's own steps, nothing short-circuited */
function limits(root) {
  const memo = new Map(), r = { evals: new Map(), depth: 0, args: 0, lets: 0, fns: 0 };
  const lookup = (node, name) => { for (let b = node; b; b = b.up) if (b.fns.has(name)) return b.fns.get(name); return null; };
  const fn = f => { if (!memo.has(f)) { r.fns++; r.args = Math.max(r.args, f.params.length); r.lets = Math.max(r.lets, f.lets.length); const p = f.lets.map(l => l[1]).concat([f.body]).map(e => cost(e, f.home)); memo.set(f, { n: p.reduce((a, x) => a + x.n, 0) + f.lets.length, d: 1 + Math.max(...p.map(x => x.d)) }); } return memo.get(f); };
  function cost(e, node) {
    const k = e.filter(Array.isArray).map(x => cost(x, node)); let n = k.reduce((a, x) => a + x.n, 0), d = Math.max(0, ...k.map(x => x.d));
    if (e[0] === '&&' || e[0] === '||') n += 2; else if (e[0] === '?') n = k[0].n + Math.max(k[1].n, k[2].n) + 4; else if (e[0] === 'is') n += 2;
    else if (e[0] === 'method' && e[2][0] === 'var' && PACKAGES.has(e[2][1])) { /* the package name is no step */ } else n++;
    if (e[0] === 'call') { const f = lookup(node, e[1]); if (f) { const c = fn(f); n += c.n; d = Math.max(d, c.d); } }
    return { n, d };
  }
  (function go(node, path) { const full = path + node.path.replace(/\{\w+(=\*\*)?\}/g, (m, g) => g ? '{**}' : '{*}'); for (const a of node.allows) { const c = cost(a.cond, node); r.depth = Math.max(r.depth, c.d); for (const m of new Set([].concat(...a.methods.map(x => METHODS[x])))) r.evals.set(full + ' ' + m, (r.evals.get(full + ' ' + m) || 0) + c.n); } node.kids.forEach(k => go(k, full)); })(root, '');
  return r;
}

const read = x => typeof x === 'string' ? (x[0] === '{' ? fromJson(JSON.parse(x)) : parse(x)) : x;
function compare(before, after) {
  const T = table(), A = read(before), B = read(after), a = normalise(A, T), b = normalise(B, T), lines = [];
  for (const k of new Set([...a.out.keys(), ...b.out.keys()])) {
    const x = a.out.get(k), y = b.out.get(k);
    if (!x || !y) { lines.push((x ? 'only before: ' : 'only after: ') + k); continue; }
    for (const c of x) if (!y.has(c)) lines.push(k + ' - ' + T.show(c).slice(0, 500));
    for (const c of y) if (!x.has(c)) lines.push(k + ' + ' + T.show(c).slice(0, 500));
  }
  const la = limits(A), lb = limits(B), over = [];
  for (const [k, n] of lb.evals) if (n > MAX.evals && !(n <= (la.evals.get(k) || 0))) over.push(k + ': worst case ' + n + ' evaluated expressions (before: ' + (la.evals.get(k) || 0) + ')');
  if (lb.depth > MAX.depth) over.push('call depth ' + lb.depth); if (lb.args > MAX.args && lb.args > la.args) over.push(lb.args + ' arguments'); if (lb.lets > MAX.lets && lb.lets > la.lets) over.push(lb.lets + ' lets');
  const top = l => Math.max(0, ...l.evals.values()), risky = l => [...l.evals.values()].filter(n => n > MAX.evals).length;
  const conds = [...a.out].filter(([k]) => / /.test(k));
  return { equal: !lines.length && !over.length, lines, over, pairs: conds.length, conditions: conds.reduce((s, [, v]) => s + v.size, 0), allowsBefore: a.allows, allowsAfter: b.allows, before: { worst: top(la), over: risky(la), depth: la.depth, functions: la.fns }, after: { worst: top(lb), over: risky(lb), depth: lb.depth, functions: lb.fns } };
}
module.exports = { compare, parse, MAX };
if (require.main === module) {
  const fs = require('fs'), r = compare(...process.argv.slice(2, 4).map(f => fs.readFileSync(f, 'utf8')));
  r.lines.slice(0, 40).forEach(l => console.log(l)); r.over.forEach(l => console.log('LIMIT ' + l));
  console.log('worst case evaluated expressions ' + r.before.worst + ' -> ' + r.after.worst + ', path+method pairs over 1,000: ' + r.before.over + ' -> ' + r.after.over + ', call depth ' + r.before.depth + ' -> ' + r.after.depth + ', functions ' + r.before.functions + ' -> ' + r.after.functions);
  console.log(r.equal ? 'EQUAL: ' + r.pairs + ' match path + method pairs, ' + r.conditions + ' conditions identical when written out in full' : 'NOT EQUAL: ' + r.lines.length + ' differences, ' + r.over.length + ' limits');
  process.exit(r.equal ? 0 : 1);
}
