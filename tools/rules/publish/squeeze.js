'use strict';
/* squeeze: the third size step for a rules text ("rules diet step 3"). Behaviour-preserving, deterministic, made by the publisher on every
   release from the READABLE text, just before `shortnames`. The readable text stays the source of truth; nobody reads or edits the result.

     squeeze(readable, opts) -> { text, report }

   Passes (each one can be switched off with opts.off = ['inline', ...] to measure it):
     dead       functions nothing calls are dropped
     allows     inside ONE match block, allow lines with the same condition become one line; get+list = read, create+update+delete = write
     inline     a helper called once (or cheaper written out) is written out at the call
     templates  a subexpression that occurs several times, also with differences in a few places, becomes a helper with arguments
     locals     parameters, `let` names and path wildcards get one-letter names (`database` keeps its name)

   What makes it safe (proved again on the result by chk/deepcheck.js, which shares no code with this file):
     1. Every pass is a substitution: written out in full, the text is the same before and after.
     2. Arguments are evaluated BEFORE the call (Google's interpreter does that, and passes an error on as a value). So that not even an
        engine which fails the call on a failed argument could tell the difference, an expression that can fail is only made an argument
        when the helper's result fails whenever that argument fails (`strictIn`). Everything else that is passed cannot fail (`total`).
     3. Budget: a request may evaluate 1,000 expressions. For every match path and method the worst case is added up as if nothing was
        ever short-circuited (`bounds`). Where that sum was at or over LIMIT already, no helper is added anywhere in the code it can reach (those
        worst case does not grow, by `inline`; single requests may cost one or two more); everywhere else the sum must stay at or under LIMIT, which no request can exceed.
     4. Call depth stays at or under DEPTH (documented limit 20), helpers have at most HOLES arguments. */
const E = require('../chk/expr'), P = require('../chk/parse'), Z = require('../csize');

const LIMIT = 800, DEPTH = 14, HOLES = 4, MIN_GAIN = 30, ROUNDS = 12, TRY = 20000;
const HELPER = 'zq';                                   // helper names: zq1, zq2 ... (shortnames renames them)
const KIDS = { read: ['get', 'list'], write: ['create', 'update', 'delete'] };
const ORDER = ['get', 'list', 'create', 'update', 'delete'];

// ---------------------------------------------------------------- expression helpers (trees are never changed in place)
/* _s operation, _i number (two trees have the same number exactly when they are the same expression), _z size: kept on the node, trees never change */
let numbers = new Map();
const key = e => { if (e._i === undefined) { let k = sig(e); for (const x of kids(e)) k += ' ' + key(x); let n = numbers.get(k); if (n === undefined) numbers.set(k, n = numbers.size + 1); e._i = n; } return e._i; };
/* compiled bytes of an expression with the names it will have in the end: variables (\u0001, \u0002) 1 letter, functions (\u0004) 2 */
const width = s => { const c = s.charCodeAt(0); return c === 1 || c === 2 ? 1 : c === 4 ? 2 : Buffer.byteLength(s); };
const size = e => { if (e._z === undefined) { const was = Z.NAMES.bytes; Z.NAMES.bytes = width; try { e._z = Z.ex(e); } finally { Z.NAMES.bytes = was; } } return e._z; };
/* the direct subexpressions, in a fixed order; `math` in math.abs() is a package name, not a value; the type after `is` is not one either */
const kids = e => e._k === undefined ? (e._k = kids0(e)) : e._k;
function kids0(e) {
  switch (e.k) {
    case 'tern': return [e.c, e.a, e.b];
    case '||': case '&&': return e.args;
    case 'bin': return e.op === 'is' ? [e.l] : [e.l, e.r];
    case 'un': return [e.a];
    case 'mem': return [e.o];
    case 'mcall': return isPkg(e) ? e.args : [e.o].concat(e.args);
    case 'idx': return [e.o, e.x];
    case 'slice': return [e.o, e.a, e.b];
    case 'call': return e.args;
    case 'list': return e.items;
    case 'map': return [].concat(...e.ent);
    case 'path': return e.segs.filter(s => typeof s !== 'string');
    default: return [];
  }
}
const isPkg = e => e.o.k === 'id' && ['math', 'duration', 'timestamp', 'latlng', 'hashing'].indexOf(e.o.name) >= 0;
const flat = (k, args) => { const f = []; for (const a of args) if (a.k === k) f.push(...a.args); else f.push(a); return f.length === 1 ? f[0] : { k, args: f }; };
/* the same node with other subexpressions */
function rebuild(e, c) {
  let i = 0;
  switch (e.k) {
    case 'tern': return { k: 'tern', c: c[0], a: c[1], b: c[2] };
    case '||': case '&&': return flat(e.k, c);
    case 'bin': return { k: 'bin', op: e.op, l: c[0], r: e.op === 'is' ? e.r : c[1] };
    case 'un': return { k: 'un', op: e.op, a: c[0] };
    case 'mem': return { k: 'mem', o: c[0], name: e.name };
    case 'mcall': return isPkg(e) ? { k: 'mcall', o: e.o, name: e.name, args: c } : { k: 'mcall', o: c[0], name: e.name, args: c.slice(1) };
    case 'idx': return { k: 'idx', o: c[0], x: c[1] };
    case 'slice': return { k: 'slice', o: c[0], a: c[1], b: c[2] };
    case 'call': return { k: 'call', name: e.name, args: c };
    case 'list': return { k: 'list', items: c };
    case 'map': return { k: 'map', ent: e.ent.map(() => [c[i++], c[i++]]) };
    case 'path': return { k: 'path', segs: e.segs.map(s => typeof s === 'string' ? s : c[i++]) };
    default: return e;
  }
}
const mapE = (e, f) => { const k = kids(e); if (!k.length) return e; const n = k.map(f); return n.every((x, i) => x === k[i]) ? e : rebuild(e, n); };
/* what must be equal for two nodes to be "the same operation" */
const sig = e => e._s === undefined ? (e._s = sig0(e)) : e._s;
function sig0(e) {
  switch (e.k) {
    case 'bin': return 'bin' + e.op + (e.op === 'is' ? E.print(e.r) : '');
    case 'un': return 'un' + e.op;
    case 'mem': return 'mem.' + e.name;
    case 'mcall': return 'mcall.' + e.name + '/' + e.args.length + (isPkg(e) ? '@' + e.o.name : '');
    case 'call': return 'call.' + e.name + '/' + e.args.length;
    case '||': case '&&': return e.k + e.args.length;
    case 'list': return 'list' + e.items.length;
    case 'map': return 'map' + e.ent.length;
    case 'path': return 'path' + e.segs.map(s => typeof s === 'string' ? s : '$').join('');
    case 'str': case 'num': case 'id': return e.k + E.print(e);
    default: return e.k;
  }
}
const substIds = (e, env) => e.k === 'id' ? (Object.prototype.hasOwnProperty.call(env, e.name) ? env[e.name] : e) : mapE(e, x => substIds(x, env));
const walk = (e, f) => { f(e); kids(e).forEach(x => walk(x, f)); };

// ---------------------------------------------------------------- the text as a model
function load(text) {
  const root = P.parse(text), doc = root.kids[0], fns = new Map(), allows = []; let uid = 0;
  /* every parameter, let and wildcard gets a name of its own (v1~...) so that moving an expression can never catch another variable */
  const fresh = () => '\u0001' + (++uid);
  function build(node, env, parent) {
    const me = { path: node.path, kids: [], parent };
    const inner = Object.assign({}, env);
    if (node !== doc) { me.wild = []; me.path = node.path.replace(/\{(\w+)(=\*\*)?\}/g, (m, w, g) => { const v = fresh(); inner[w] = { k: 'id', name: v }; me.wild.push(v); return '{' + v + (g || '') + '}'; }); } else me.wild = [];
    for (const k of node.kids) {
      if (k.t === 'fn') {
        if (fns.has(k.name)) throw new Error('squeeze refused: two functions named ' + k.name);
        const b = E.parseBody(k.body), fenv = Object.assign({}, inner), params = k.params.map(p => { const v = fresh(); fenv[p] = { k: 'id', name: v }; return v; }), lets = [];
        for (const [n, x] of b.lets) { const y = substIds(x, fenv), v = fresh(); fenv[n] = { k: 'id', name: v }; lets.push([v, y]); }
        const f = { t: 'fn', name: k.name, params, lets, ret: substIds(b.ret, fenv), scope: me };
        fns.set(k.name, f); me.kids.push(f);
      } else if (k.t === 'match') me.kids.push(build(k, inner, me));
      else { const a = { t: 'allow', methods: k.methods.split(',').map(s => s.trim()), cond: k.cond === null ? null : substIds(E.parseExpr(k.cond), inner), scope: me }; allows.push(a); me.kids.push(a); }
    }
    me.t = 'match';
    return me;
  }
  const head = text.slice(0, text.indexOf(doc.path));
  const tree = build(doc, {}, null);
  /* functions work under a placeholder name of the final length; `real` has the names to print */
  const real = new Map(), tag = new Map(); let fid = 0;
  const alias = n => { const t = '\u0004' + (++fid) + '\u0004'; real.set(t, n); tag.set(n, t); return t; };
  const list = [...fns.values()]; fns.clear();
  for (const f of list) { f.name = alias(f.name); fns.set(f.name, f); }
  const re = e => { const x = mapE(e, re); return x.k === 'call' && tag.has(x.name) ? { k: 'call', name: tag.get(x.name), args: x.args } : x; };
  for (const f of list) { f.lets = f.lets.map(([v, e]) => [v, re(e)]); f.ret = re(f.ret); }
  for (const a of allows) if (a.cond) a.cond = re(a.cond);
  return { head, tree, fns, allows, fresh, alias, real };
}
const exprsOf = f => f.lets.map(l => l[1]).concat([f.ret]);
const callNodes = e => { if (e._c === undefined) { const l = [].concat(...kids(e).map(callNodes)); e._c = e.k === 'call' ? [e].concat(l) : l; } return e._c; };
const calls = (e, fns, f) => callNodes(e).forEach(x => { if (fns.has(x.name)) f(x); });

/* back to text: one line per function and allow, no comments */
function print(m, names) {
  const nm = s => s.replace(/\u0001\d+/g, v => names.get(v)).replace(/\u0004\d+\u0004/g, v => m.real.get(v)), o = [];
  const block = n => { for (const k of n.kids) {
    if (k.t === 'fn') o.push('function ' + nm(k.name) + '(' + k.params.map(nm).join(', ') + ') { ' + k.lets.map(([v, e]) => 'let ' + nm(v) + ' = ' + nm(E.print(e)) + '; ').join('') + 'return ' + nm(E.print(k.ret)) + '; }');
    else if (k.t === 'allow') o.push('allow ' + k.methods.join(', ') + (k.cond === null ? '' : ': if ' + nm(E.print(k.cond))) + ';');
    else { o.push('match ' + nm(k.path) + ' {'); block(k); o.push('}'); } } };
  o.push((m.head + m.tree.path + ' {').split('\n').map(s => s.trim()).filter(Boolean).join('\n'));
  block(m.tree); o.push('}', '}');
  return o.join('\n') + '\n';
}

// ---------------------------------------------------------------- can it fail? does it fail when p fails?
function analysis(m) {
  const tot = new Map(), str = new Map();
  /* never an error: constants, variables (their value is already there), request / resource themselves and the request fields that always exist */
  function total(e) {
    switch (e.k) {
      case 'str': case 'num': case 'id': return true;
      case 'mem': return e.o.k === 'id' && e.o.name === 'request' && ['auth', 'method', 'time'].indexOf(e.name) >= 0;
      case 'list': return e.items.every(total);
      case 'mcall': return e.name === 'split' && e.o.k === 'str' && e.args.length === 1 && e.args[0].k === 'str';
      case 'call': { const f = m.fns.get(e.name); if (!f || !e.args.every(total)) return false; if (isSp(f)) return e.args[0].k === 'str';
        if (f.lets.length || f.params.length) return false; if (!tot.has(f)) { tot.set(f, false); tot.set(f, total(f.ret)); } return tot.get(f); }
      default: return false;
    }
  }
  /* true only if e is an error whenever variable v holds an error (&& and || forgive an error on one side, a ternary skips a branch) */
  function strictIn(v, e) {
    switch (e.k) {
      case 'id': return e.name === v;
      case '&&': case '||': return e.args.every(a => strictIn(v, a));
      case 'tern': return strictIn(v, e.c) || (strictIn(v, e.a) && strictIn(v, e.b));
      case 'call': { const f = m.fns.get(e.name); if (!f) return e.args.some(a => strictIn(v, a));
        return e.args.some((a, i) => strictIn(v, a) && paramStrict(f, i)); }
      default: return kids(e).some(a => strictIn(v, a));
    }
  }
  function paramStrict(f, i) {
    if (f.lets.length) return false;
    let a = str.get(f); if (!a) str.set(f, a = []);
    if (a[i] === undefined) { a[i] = false; a[i] = strictIn(f.params[i], f.ret); }
    return a[i];
  }
  return { total, strictIn, paramStrict };
}
const isSp = f => f.params.length === 1 && !f.lets.length && f.ret.k === 'mcall' && f.ret.name === 'split' && f.ret.o.k === 'id' && f.ret.o.name === f.params[0];

// ---------------------------------------------------------------- the evaluation budget: worst case per match path and method, nothing short-circuited
function costs(m) {
  const memo = new Map();
  const sum = l => l.reduce((a, x) => a + cost(x), 0);
  const fcost = f => { if (!memo.has(f)) memo.set(f, sum(f.lets.map(l => l[1])) + f.lets.length + cost(f.ret)); return memo.get(f); };
  function cost(e) {
    switch (e.k) {
      case '||': case '&&': return sum(e.args) + 2 * (e.args.length - 1);
      case 'tern': return cost(e.c) + Math.max(cost(e.a), cost(e.b)) + 4;
      case 'bin': return 1 + (e.op === 'is' ? 1 : 0) + sum(kids(e));
      case 'path': return 1 + sum(kids(e)) + e.segs.reduce((a, s) => a + (typeof s === 'string' ? s.split('/').filter(Boolean).length : 0), 0);
      case 'call': { const f = m.fns.get(e.name); return 1 + sum(e.args) + (f ? fcost(f) : 0); }
      default: return 1 + sum(kids(e));
    }
  }
  const expand = l => [].concat(...l.map(x => KIDS[x] || [x]));
  const pairs = [];                                    // one per match path and method: { sum, allows }
  const byScope = new Map();
  for (const a of m.allows) { const s = byScope.get(a.scope) || new Map(); byScope.set(a.scope, s); for (const x of expand(a.methods)) { const p = s.get(x) || { sum: 0, allows: [], method: x, scope: a.scope }; if (!s.has(x)) { s.set(x, p); pairs.push(p); } p.allows.push(a); p.sum += a.cond === null ? 1 : cost(a.cond); } }
  return { pairs, cost, fcost };
}
function depthOf(m) {
  const memo = new Map();
  const d = f => { if (!memo.has(f)) { memo.set(f, 0); let x = 0; for (const e of exprsOf(f)) calls(e, m.fns, c => { x = Math.max(x, d(m.fns.get(c.name))); }); memo.set(f, 1 + x); } return memo.get(f); };
  let max = 0; for (const f of m.fns.values()) max = Math.max(max, d(f));
  return { max, of: d };
}
/* everything a set of allows can run */
function reach(m, allows) {
  const seen = new Set(allows), todo = [].concat(...allows.map(a => a.cond === null ? [] : [a.cond]));
  while (todo.length) calls(todo.pop(), m.fns, c => { const f = m.fns.get(c.name); if (!seen.has(f)) { seen.add(f); todo.push(...exprsOf(f)); } });
  return seen;
}

// ---------------------------------------------------------------- passes
const useCount = m => { const n = new Map(); const add = e => calls(e, m.fns, c => n.set(c.name, (n.get(c.name) || 0) + 1)); for (const f of m.fns.values()) exprsOf(f).forEach(add); for (const a of m.allows) if (a.cond) add(a.cond); return n; };
const drop = (m, f) => { m.fns.delete(f.name); f.scope.kids.splice(f.scope.kids.indexOf(f), 1); };
const rewriteAll = (m, g) => { for (const f of m.fns.values()) { f.lets = f.lets.map(([v, e]) => [v, g(e, f)]); f.ret = g(f.ret, f); } for (const a of m.allows) if (a.cond) a.cond = g(a.cond, a); };

function dead(m) {
  let n = 0;
  for (;;) { const u = useCount(m), l = [...m.fns.values()].filter(f => !u.get(f.name)); if (!l.length) return n; l.forEach(f => drop(m, f)); n += l.length; }
}

function mergeAllows(m) {
  let n = 0;
  for (const s of new Set(m.allows.map(a => a.scope))) {
    const seen = new Map();
    for (const a of s.kids.filter(k => k.t === 'allow')) {
      const k = a.cond === null ? '' : key(a.cond), first = seen.get(k);
      const add = l => [].concat(...l.map(x => KIDS[x] || [x]));
      if (!first) { seen.set(k, a); continue; }
      first.methods = add(first.methods).concat(add(a.methods)); s.kids.splice(s.kids.indexOf(a), 1); m.allows.splice(m.allows.indexOf(a), 1); n++;
    }
    for (const a of seen.values()) {
      const set = new Set([].concat(...a.methods.map(x => KIDS[x] || [x])));
      const out = []; for (const g of ['read', 'write']) if (KIDS[g].every(x => set.has(x))) { out.push(g); KIDS[g].forEach(x => set.delete(x)); }
      a.methods = out.concat(ORDER.filter(x => set.has(x)));
    }
  }
  return n;
}

const visible = (f, scope) => { for (let s = scope; s; s = s.parent) if (s === f.scope) return true; return false; };
function fnSize(f) { const nm = n => n + 4; return 3 + nm(2) + f.params.length * nm(1) + 6 + f.lets.reduce((a, [, e]) => a + size(e) + nm(1) + 8, 0) + size(f.ret); }
const callSize = (name, args) => size({ k: 'call', name, args });

/* write a helper out at its calls: when it is called once, or when that is smaller. Only a body without `let`, and only if the budget and the
   error behaviour cannot suffer: an argument used more than once must be a variable or a constant, one that can fail must be strict. */
function inline(m) {
  let n = 0;
  for (let again = true; again;) {
    again = false;
    const u = useCount(m), an = analysis(m);
    for (const f of [...m.fns.values()]) {
      if (f.lets.length || isSp(f) || !u.get(f.name)) continue;
      const uses = f.params.map(p => { let c = 0; walk(f.ret, x => { if (x.k === 'id' && x.name === p) c++; }); return c; });
      let gain = fnSize(f), ok = true;
      const at = (e, scope) => calls(e, m.fns, c => { if (c.name !== f.name) return;
        c.args.forEach((a, i) => { const simple = a.k === 'id' || a.k === 'num' || a.k === 'str'; if (uses[i] > 1 && !simple) ok = false; if (!an.total(a) && !(uses[i] === 1 && an.paramStrict(f, i))) ok = false; });
        const inScope = []; calls(f.ret, m.fns, x => inScope.push(m.fns.get(x.name))); if (!inScope.every(g => visible(g, scope))) ok = false;
        if (ok) gain += callSize('\u0004', c.args) - size(put(c)); });
      const put = c => { const env = {}; f.params.forEach((p, i) => { env[p] = c.args[i]; }); return substIds(f.ret, env); };
      for (const g of m.fns.values()) if (ok) exprsOf(g).forEach(e => at(e, g.scope));
      for (const a of m.allows) if (ok && a.cond) at(a.cond, a.scope);
      if (!ok || gain <= 0) continue;
      const go = e => { const x = mapE(e, go); return x.k === 'call' && x.name === f.name ? put(x) : x; };
      rewriteAll(m, go); drop(m, f); n++; again = true; break;
    }
  }
  return n;
}

// ---------------------------------------------------------------- templates
/* Search: (1) list every place, (2) for every two places of the same operation take what they have in common, with holes where they differ,
   (3) take the template that saves most, make it a helper, count again, repeat until nothing saves MIN_GAIN. No randomness, no clock. */
const H = '\u0002';                                    // hole names \u00020, \u00021 ...
const isHole = e => e.k === 'id' && e.name[0] === H;
const isLocal = e => e.k === 'id' && e.name[0] === '\u0001';

/* the most special expression both a and b are instances of; null when it needs too many holes */
function generalise(a, b, ctx) {
  const holes = new Map();
  const hole = (x, y) => { const k = key(x) * 1e7 + key(y); let h = holes.get(k); if (!h) { if (holes.size >= HOLES) return null; holes.set(k, h = { k: 'id', name: H + holes.size }); } return h; };
  const go = (x, y) => {
    if (isLocal(x) || isLocal(y)) return hole(x, y);
    if (x === y || sig(x) === sig(y)) {
      if (x.k === 'call' && ctx.nested.has(x.name)) return hole(x, y);
      const kx = kids(x), ky = kids(y); if (!kx.length) return x;
      const out = []; for (let i = 0; i < kx.length; i++) { const r = go(kx[i], ky[i]); if (!r) return null; out.push(r); }
      return rebuild(x, out);
    }
    return hole(x, y);
  };
  return isLocal(a) ? null : go(a, b);
}
/* the arguments that make template t equal to e, or null */
function match(t, e, env) {
  if (isHole(t)) { const i = Number(t.name.slice(1)); if (env[i] === undefined) { env[i] = e; return true; } return env[i] === e || key(env[i]) === key(e); }
  if (sig(t) !== sig(e)) return false;
  const kt = kids(t), ke = kids(e);
  for (let i = 0; i < kt.length; i++) if (!match(kt[i], ke[i], env)) return false;
  return true;
}
const chain = e => e.k === '&&' || e.k === '||';
/* every place in e a template may match: its nodes, and the stretches of its && and || chains */
const placesOf = e => { if (e._p === undefined) { e._p = []; walk(e, x => { if (x.k === 'id' || x.k === 'num' || size(x) < 14) return; e._p.push(x); if (chain(x)) e._p.push(...windows(x)); }); } return e._p; };
const windows = e => { const o = []; for (let i = 0; i < e.args.length; i++) for (let j = i + 2; j <= e.args.length; j++) if (j - i < e.args.length) o.push({ k: e.k, args: e.args.slice(i, j) }); return o; };

function templates(m, opts) {
  const report = { helpers: 0, sites: 0 };
  let seq = 0; const rounds = opts.rounds === undefined ? ROUNDS : opts.rounds;
  const hot = reach(m, [].concat(...costs(m).pairs.filter(p => p.sum > LIMIT).map(p => p.allows)));   // code that may not get a helper
  const service = m.tree;
  for (let round = 0; round < rounds; round++) {
    const nested = new Set([...m.fns.values()].filter(f => f.scope !== service).map(f => f.name)), ctx = { nested };
    const owners = [...m.fns.values()].concat(m.allows).filter(o => !hot.has(o));
    // 1. all places, by operation
    const buckets = new Map();
    const add = e => { const s = sig(e); let b = buckets.get(s); if (!b) buckets.set(s, b = new Map()); const k = key(e); const x = b.get(k); if (x) x.n++; else b.set(k, { e, n: 1 }); };
    for (const o of owners) for (const e of (o.t === 'fn' ? exprsOf(o) : o.cond ? [o.cond] : [])) placesOf(e).forEach(add);
    // 2. candidates: what pairs of places have in common
    const cand = new Map();
    const note = t => { if (!t || isHole(t)) return; const k = key(t), c = cand.get(k); if (c) c.n++; else cand.set(k, { t, n: 1 }); };
    for (const b of buckets.values()) {
      const l = [...b.values()];
      for (const x of l) { const t = generalise(x.e, x.e, ctx); if (t && !isHole(t)) { const k = key(t), c = cand.get(k); if (c) c.n += x.n; else cand.set(k, { t, n: x.n * (x.n - 1) / 2 }); } }
      const step = l.length > 900 ? Math.ceil(l.length / 900) : 1;           // very common operations: every step-th partner is enough to find the shapes
      for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j += step) note(generalise(l[i].e, l[j].e, ctx));
    }
    const list = [...cand.values()].map(c => ({ t: c.t, k: key(c.t), s: size(c.t) * (1 + Math.sqrt(2 * c.n)) })).filter(c => c.s > 40).sort((a, b) => b.s - a.s || (a.k < b.k ? -1 : 1)).slice(0, TRY);
    // 3. best first; every gain is counted again on the text as it is by then
    let index = null;
    const places = () => { index = new Map(); index.an = analysis(m); for (const o of owners) for (const e of (o.t === 'fn' ? exprsOf(o) : o.cond ? [o.cond] : [])) for (const x of placesOf(e)) { const s = sig(x); let l = index.get(s); if (!l) index.set(s, l = []); l.push({ e: x, o }); } };
    const evaluate = (t, except) => {
      if (!index) places();
      const an = index.an, nh = holeCount(t), strict = []; for (let i = 0; i < nh; i++) strict.push(an.strictIn(H + i, t));
      let gain = -(3 + 6 + nh * 5 + 6 + size(t)), n = 0;
      for (const { e, o } of index.get(sig(t)) || []) {
        if (except && except.has(o)) continue;
        const env = []; if (!match(t, e, env)) continue;
        if (!env.every((a, i) => strict[i] || an.total(a))) continue;
        const g = size(e) - callSize('\u0004', env); if (g <= 0) continue;
        gain += g; n++;
      }
      return { gain, n };
    };
    let queue = list.map(c => Object.assign(c, evaluate(c.t))).filter(c => c.gain >= MIN_GAIN && c.n > 1);
    const bySort = (a, b) => b.gain - a.gain || (a.k < b.k ? -1 : 1);
    queue.sort(bySort);
    let done = 0;
    while (queue.length) {
      const c = queue.shift(), now = evaluate(c.t);
      if (now.gain < MIN_GAIN || now.n < 2) continue;
      if (queue.length && now.gain < queue[0].gain) { c.gain = now.gain; queue.push(c); queue.sort(bySort); continue; }
      const r = extract(c.t, null) || null;
      if (r) { done++; report.helpers++; report.sites += r; index = null; }
    }
    report['round' + (round + 1)] = done;
    if (!done) break;

    function extract(t, except) {
      const an = analysis(m), nh = holeCount(t), strict = []; for (let i = 0; i < nh; i++) strict.push(an.strictIn(H + i, t));
      const name = m.alias(HELPER + (++seq)), params = [], env = {}; for (let i = 0; i < nh; i++) { const v = m.fresh(); params.push(v); env[H + i] = { k: 'id', name: v }; }
      const helper = { t: 'fn', name, params, lets: [], ret: substIds(t, env), scope: service };
      let sites = 0;
      const fit = e => { const b = []; if (!match(t, e, b) || !b.every((a, i) => strict[i] || an.total(a))) return null; const c = { k: 'call', name, args: b }; return size(e) > size(c) ? c : null; };
      const go = e => {
        if (sig(e) === sig(t)) { const c = fit(e); if (c) { sites++; return mapE(c, go); } }
        if (chain(e) && chain(t) && e.k === t.k && e.args.length > t.args.length) {
          const out = []; let hit = false;
          for (let i = 0; i < e.args.length;) { const w = i + t.args.length <= e.args.length ? fit({ k: e.k, args: e.args.slice(i, i + t.args.length) }) : null; if (w) { sites++; hit = true; out.push(mapE(w, go)); i += t.args.length; } else out.push(go(e.args[i++])); }
          return hit ? flat(e.k, out) : mapE(e, go);
        }
        return mapE(e, go);
      };
      const undo = [];
      for (const o of owners) { if (except && except.has(o)) continue; if (o.t === 'fn') { undo.push([o, o.lets, o.ret]); o.lets = o.lets.map(([v, e]) => [v, go(e)]); o.ret = go(o.ret); } else if (o.cond) { undo.push([o, null, o.cond]); o.cond = go(o.cond); } }
      m.fns.set(name, helper); service.kids.splice(0, 0, helper);
      const back = () => { for (const [o, l, x] of undo) if (o.t === 'fn') { o.lets = l; o.ret = x; } else o.cond = x; drop(m, helper); };
      if (sites < 2) { back(); return 0; }
      const over = costs(m).pairs.filter(p => p.sum > LIMIT && !p.allows.every(a => hot.has(a)));
      if (over.length || depthOf(m).max > DEPTH) {
        back();
        if (except || !over.length) return 0;
        const no = reach(m, [].concat(...over.map(p => p.allows)));       // leave out the code of the paths that would get too expensive, try once more
        const g = evaluate(t, no); return g.gain >= MIN_GAIN && g.n > 1 ? extract(t, no) : 0;
      }
      owners.push(helper);
      return sites;
    }
  }
  return report;
}
const holeCount = t => { let n = 0; walk(t, x => { if (isHole(x)) n = Math.max(n, Number(x.name.slice(1)) + 1); }); return n; };

/* one-letter names. No name is ever given to two variables that are visible at the same place, so nothing is shadowed. */
function locals(m, on) {
  const names = new Map(), A = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  let i = 0;
  if (!on) { for (const f of m.fns.values()) f.params.concat(f.lets.map(l => l[0])).forEach(v => names.set(v, 'x' + (++i) + '_')); }
  (function go(n, used) {
    const mine = used.slice();
    for (const w of n.wild) { let nm; if (n === m.tree || /\/databases\/\{\u0001\d+\}\/documents$/.test(n.path)) nm = 'database'; else nm = on ? A.find(c => mine.indexOf(c) < 0) : 'w' + (++i) + '_'; mine.push(nm); names.set(w, nm); }
    for (const k of n.kids) { if (k.t === 'match') go(k, mine); else if (k.t === 'fn' && on) { const u = mine.slice(); for (const v of k.params.concat(k.lets.map(l => l[0]))) { const nm = A.find(c => u.indexOf(c) < 0); u.push(nm); names.set(v, nm); } } }
  })(m.tree, []);
  return names;
}

function squeeze(text, opts) {
  const off = new Set((opts && opts.off) || []); numbers = new Map(); const m = load(text), report = {};
  const words = new Set(text.match(/[A-Za-z_]\w*/g)); if ([...words].some(w => new RegExp('^' + HELPER + '\\d+$').test(w))) throw new Error('squeeze refused: the text already uses names like ' + HELPER + '1');
  report.budgetBefore = Math.max(...costs(m).pairs.map(p => p.sum)); report.depthBefore = depthOf(m).max;
  if (!off.has('dead')) report.dead = dead(m);
  if (!off.has('allows')) report.allows = mergeAllows(m);
  if (!off.has('inline')) report.inlined = inline(m);
  if (!off.has('templates')) { report.templates = templates(m, opts || {}); if (!off.has('inline')) report.inlined += inline(m); }
  const c = costs(m); report.budgetAfter = Math.max(...c.pairs.map(p => p.sum)); report.depthAfter = depthOf(m).max; report.functions = m.fns.size;
  return { text: print(m, locals(m, !off.has('locals'))), report };
}
/* does a text have the form print() gives it: helpers on one line, one-letter parameters and wildcards? (live is only taken for squeezed if so) */
const isSqueezed = text => { const l = text.split('\n'), f = l.filter(x => /^function /.test(x)); return f.length > 0 && f.every(x => /^function \w+\((?:[A-Za-z](?:, [A-Za-z])*)?\) \{ .*; \}$/.test(x)) && l.filter(x => /^match /.test(x)).every(x => (x.match(/\{\w+/g) || []).every(w => w === '{database' || w.length === 2)); };
/* Looser, for the case that NO readable copy is at hand: would this text have needed one? Also true when somebody added a few normal lines to a
   squeezed text. Most wildcards AND most parameter lists have one-letter names; `shortnames` alone and hand-written rules keep their wildcards. */
const looksSqueezed = text => {
  const most = (a, f) => a.length > 0 && a.filter(f).length * 2 > a.length, l = text.split('\n');
  const wild = [].concat(...l.filter(x => /^match /.test(x)).map(x => x.match(/\{\w+/g) || [])).filter(w => w !== '{database');
  const par = l.map(x => /^function \w+\(([^)]+)\)/.exec(x)).filter(Boolean).map(m => m[1].split(',').map(s => s.trim()));
  return isSqueezed(text) || most(wild, w => w.length === 2) && most(par, p => p.every(n => n.length === 1));
};
module.exports = { squeeze, isSqueezed, looksSqueezed, LIMIT, DEPTH, HOLES };
if (require.main === module) { const fs = require('fs'), r = squeeze(fs.readFileSync(process.argv[2], 'utf8'), { off: (process.env.OFF || '').split(',').filter(Boolean) }); fs.writeFileSync(process.argv[3], r.text); console.log(JSON.stringify(r.report)); }
