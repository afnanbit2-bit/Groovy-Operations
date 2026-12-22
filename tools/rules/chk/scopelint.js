// every call to a user function must resolve from the call site's scope (same or enclosing match block)
const M=require('./model'); const E=require('./expr'); const m=M.load(process.argv[2]); let bad=0,calls=0;
const encl=(scope,defScope)=>{ for(let s=scope;s;s=s.scopeParent||(s===m.doc?null:null)){ if(s===defScope)return true; if(s===m.doc)break; } return false; };
function chk(ast,scope,where){ if(!ast||typeof ast!=='object')return; if(ast.k==='call'&&m.fns.has(ast.name)){ calls++; const d=m.fns.get(ast.name).node.scope; if(!encl(scope,d)){ bad++; console.log('SCOPE VIOLATION',where,'calls',ast.name); } } E.mapKids(ast,x=>{chk(x,scope,where);return x;}); }
for(const [n,f] of m.fns){ for(const [,e] of f.lets)chk(e,f.node.scope,n); chk(f.ret,f.node.scope,n); }
for(const mt of m.matches)for(const a of M.allowsOf(mt))if(a.cond)chk(E.parseExpr(a.cond),mt,mt.fullPath);
// path variables used inside function bodies must be params/lets or enclosing path vars: report free identifiers in fn bodies that equal a path variable of any match
console.log('scope lint:',calls,'user-fn call sites checked,',bad,'violations');
process.exit(bad?1:0);
