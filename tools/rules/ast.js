// AST-node proxy: nodes, name bytes (ids/members/calls), string bytes, over all function bodies + allow conds (no inlining)
const M=require('./chk/model'),E=require('./chk/expr');const m=M.load(process.argv[2]);let nodes=0,nameB=0,strB=0,nw=0;
function w(e){if(e===null||typeof e!=='object')return;if(Array.isArray(e)){e.forEach(w);return;}if(e.k){nodes++;if(typeof e.name==='string')nameB+=e.name.length;if(e.k==='str')strB+=e.v.length;}for(const k in e){if(k!=='k'&&k!=='name'&&k!=='v')w(e[k]);}}
for(const [n,f] of m.fns){nodes+=1+f.params.length+f.lets.length;nameB+=n.length;for(const [,e] of f.lets)w(e);w(f.ret);}
let allows=0;for(const mt of m.matches){nodes++;for(const a of M.allowsOf(mt)){allows++;nodes++;if(a.cond!==null)w(E.parseExpr(a.cond));}}
const src=require('fs').readFileSync(process.argv[2],'utf8');
console.log(JSON.stringify({nodes,nameB,strB,fns:m.fns.size,matches:m.matches.length,allows,nonWs:src.replace(/\s/g,'').length}));
