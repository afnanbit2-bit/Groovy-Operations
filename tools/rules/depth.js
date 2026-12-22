const M=require('./chk/model'),E=require('./chk/expr');const m=M.load(process.argv[2]);const memo=new Map();
function calls(ast,acc){if(!ast||typeof ast!=='object')return;if(Array.isArray(ast)){ast.forEach(x=>calls(x,acc));return;}if(ast.k==='call'&&m.fns.has(ast.name))acc.add(ast.name);for(const k in ast)if(k!=='k'&&k!=='name')calls(ast[k],acc);}
function depth(n){if(memo.has(n))return memo.get(n);memo.set(n,1);const f=m.fns.get(n);const acc=new Set();for(const [,e] of f.lets)calls(e,acc);calls(f.ret,acc);let d=1;for(const c of acc)d=Math.max(d,1+depth(c));memo.set(n,d);return d;}
let max=0,who='';for(const n of m.fns.keys()){const d=depth(n);if(d>max){max=d;who=n;}}
let amax=0,aw='';for(const mt of m.matches)for(const a of M.allowsOf(mt)){if(!a.cond)continue;const acc=new Set();calls(E.parseExpr(a.cond),acc);let d=0;for(const c of acc)d=Math.max(d,depth(c));if(d>amax){amax=d;aw=mt.fullPath+' '+a.methods;}}
console.log('max fn depth',max,who,'| max from an allow',amax,aw);
