'use strict';
/* Compiled size of a rules text, in bytes: what Google holds against the 256,000 B cap. node tools/rules/csize.js a.rules [b.rules]
   Google counts the compiler's own tree (protobuf, no source positions except the one on each allow condition). This file adds up
   the same tree with the parser of ./chk, so it needs no key, no Java and no network. CompiledSize.java measures the same thing
   with Google's compiler and is the reference. Calibration (three texts Google refused with a figure): publish/test/size.unit.test.js. */
const M = require('./chk/model'), E = require('./chk/expr');
const CAP = 256000, EXTRA = 8;                                     // EXTRA: a constant, the same on all three refusals
const vi = n => { let b = 1; while (n >= 128) { n = Math.floor(n / 128); b++; } return b; };
const bytes = s => Buffer.byteLength(s);
const msg = n => 1 + vi(n) + n;                                    // one length-delimited field: tag, length, content
const sum = l => l.reduce((a, b) => a + b, 0);
const NAMES = { bytes };                                           // publish/squeeze.js puts its own measure here while it works with placeholder names
const name = s => msg(msg(NAMES.bytes(s)));                        // a field that holds an Identifier
const str = s => msg(msg(bytes(s)));                               // Expression{ literal{ string_value } }
const unesc = s => s.replace(/\\(u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|[\s\S])/g, (m, c) => /^[ux]./.test(c) ? String.fromCharCode(parseInt(c.slice(1), 16)) : 'x');
const call = (fn, args, op) => msg((op === undefined ? 0 : msg(op)) + name(fn) + sum(args.map(msg)));
const NS = new Set(['math', 'duration', 'timestamp', 'latlng', 'hashing', 'firestore']);   // built-in packages: ns.fn() is a call with a package name

/* the byte size of one Expression message */
function ex(e) {
  switch (e.k) {
    case 'str': return str(unesc(e.v));
    case 'num': return /^\d+$/.test(e.v) ? msg(1 + vi(Number(e.v))) : msg(9);
    case 'id': return e.name === 'true' || e.name === 'false' || e.name === 'null' ? msg(2) : msg(name(e.name));
    case 'mem': return msg(msg(ex(e.o)) + name(e.name));
    case 'mcall': return e.o.k === 'id' && NS.has(e.o.name) ? call(e.name, e.args.map(ex)) + pkg(e) : call(e.name, e.args.map(ex), ex(e.o));
    case 'idx': return call('[]', [ex(e.x)], ex(e.o));
    case 'slice': return call('@range', [ex(e.a), ex(e.b)], ex(e.o));
    case 'call': return call(e.name, e.args.map(ex));
    case '||': case '&&': return e.args.slice(1).reduce((l, r) => call(e.k, [l, ex(r)]), ex(e.args[0]));
    case 'bin': return e.op === 'is' ? call('is', [ex(e.l), str(E.print(e.r))]) : e.op === 'in' ? call('in', [ex(e.r)], ex(e.l)) : call(e.op, [ex(e.l), ex(e.r)]);
    case 'un': return call(e.op === '-' ? '@neg' : e.op, [ex(e.a)]);
    case 'tern': return call('?', [ex(e.c), ex(e.a), ex(e.b)]);
    case 'list': return msg(sum(e.items.map(x => msg(ex(x)))));
    case 'map': return msg(sum(e.ent.map(([k, v]) => msg(ex(k)) + msg(ex(v)))));
    case 'path': return msg(sum([].concat(...e.segs.map(s => typeof s === 'string' ? s.split('/').filter(Boolean).map(str) : [ex(s)])).map(n => msg(msg(n)))));
  }
  throw new Error('csize: unknown node ' + e.k);
}
const pkg = e => { const a = msg(name(e.name) + sum(e.args.map(x => msg(ex(x))))), n = name(e.name) + sum(e.args.map(x => msg(ex(x)))) + name(e.o.name); return msg(n) - a; };
const fn = f => name(f.node.name) + sum(f.params.map(name)) + msg(f.lets.reduceRight((body, [n, e]) => msg(msg(name(n) + msg(ex(e))) + msg(body)), ex(f.ret)));
const pathSize = p => msg(sum(p.split('/').filter(Boolean).map(s => { const m = /^\{(\w+)(=\*\*)?\}$/.exec(s); return msg(m ? name(m[1]) : msg(str(s))); })));

function sizeOf(file) {
  const m = M.load(file);
  const pos = a => { const o = a.start + (a.cond === null ? 0 : m.src.slice(a.start, a.end).indexOf(a.cond)), before = m.src.slice(0, o), line = before.split('\n').length, col = o - before.lastIndexOf('\n');
    return msg(4 + vi(line) + vi(col) + 2 * vi(o)); };
  const methods = a => a.methods.split(',').map(s => name(s.trim()));
  const match = n => pathSize(n.path) + sum(n.kids.map(k => msg(k.t === 'fn' ? fn(m.fns.get(k.name)) : k.t === 'match' ? match(k) : sum(methods(k)) + msg(pos(k) + (k.cond === null ? msg(2) : ex(E.parseExpr(k.cond)))))));
  const svc = n => name('cloud.firestore') + sum(n.kids.map(k => msg(k.t === 'fn' ? fn(m.fns.get(k.name)) : match(k))));
  return msg(msg(bytes('firestore.rules'))) + msg(svc(m.root)) + 2 + EXTRA;
}
module.exports = { sizeOf, CAP, ex, NAMES };                             // ex: the bytes of one expression tree (publish/squeeze.js chooses its rewrites by it)
if (require.main === module) for (const f of process.argv.slice(2)) { const n = sizeOf(f); console.log(f + ' ' + n + ' B compiled (' + (CAP - n) + ' B under the ' + CAP + ' B cap)'); }
