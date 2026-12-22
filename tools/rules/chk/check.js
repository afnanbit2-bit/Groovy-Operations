// Inlining equivalence checker. node check.js before.rules after.rules
// 1. fully inline every function call in every allow, compare canonical text per match path.
// 2. functions whose definition legitimately changed (same name both files) must be auth-pure and are proven equal by exhaustive
//    Kleene-logic evaluation over a finite auth environment (semcheck.js); they are then treated as opaque calls in step 1.
const M=require('./model'); const E=require('./expr'); const S=require('./semcheck');
// MACROS: proven-equivalent replacements applied to raw (pre-inline) ASTs of BOTH files: OR-chain pair [isQaRead(), signedIn()] -> qaReadOrSigned()
const MACRO_NAME='qaReadOrSigned';
function macro(e){ if(!e||typeof e!=='object')return e; e=E.mapKids(e,macro);
  if(e.k==='||'){ const a=e.args; const out=[]; for(let i=0;i<a.length;i++){ if(i+1<a.length&&a[i].k==='call'&&a[i].name==='isQaRead'&&!a[i].args.length&&a[i+1].k==='call'&&a[i+1].name==='signedIn'&&!a[i+1].args.length){ out.push({k:'call',name:MACRO_NAME,args:[]}); i++; } else out.push(a[i]); }
    return out.length===1?out[0]:{k:'||',args:out}; }
  return e; }
function mkInl(m,opaque){ const fns=new Map(); for(const [k,f] of m.fns){ if(k===MACRO_NAME)continue; fns.set(k,{params:f.params,lets:f.lets.map(([n,e])=>[n,macro(e)]),ret:macro(f.ret),node:f.node}); } for(const n of opaque)fns.delete(n); return E.makeInliner(fns); }
function fnAst(m,name,opaque){ const f=m.fns.get(name); const inl=mkInl(m,opaque); return inl.expand({k:'call',name,args:f.params.map(p=>({k:'id',name:p}))}); }
function sigOf(m,opaque){ const inl=mkInl(m,opaque); const out=new Map(); let total=0,cnt=0;
  for(const mt of m.matches){ const arr=out.get(mt.fullPath)||[];
    for(const a of M.allowsOf(mt)){ const c=a.cond===null?'<unconditional>':E.print(inl.expand(macro(E.parseExpr(a.cond)))); arr.push(a.methods+' :: '+c); total+=c.length; cnt++; }
    out.set(mt.fullPath,arr); } return {out,total,cnt}; }
function allStrings(src){ const s=new Set(); for(const mm of src.matchAll(/'([^'\n]*)'/g))s.add(mm[1]); return s; }
function compare(fa,fb,opts){ opts=opts||{}; const A=M.load(fa),B=M.load(fb); const W=new Set(); const strs=new Set([...allStrings(A.src),...allStrings(B.src)]); const unproven=[]; const log=[];
  for(let round=0;round<10;round++){ let changed=false;
    const names=[...A.fns.keys()].filter(n=>B.fns.has(n)&&!W.has(n));
    for(const n of names){ const fa_=A.fns.get(n),fb_=B.fns.get(n); if(fa_.params.join()!==fb_.params.join()) { continue; }
      if(fa_.params.length)continue; // only param-less fns are semcheck-able
      let x,y,x0,y0; try{ x=fnAst(A,n,W); y=fnAst(B,n,W); x0=fnAst(A,n,new Set()); y0=fnAst(B,n,new Set());}catch(e){continue;}
      if(E.print(x)===E.print(y))continue;
      let r; try{ r=S.equiv(x0,y0,strs); }catch(e){ unproven.push(n+' not evaluable: '+e.message.slice(0,80)); continue; }
      if(r.ok){ W.add(n); changed=true; log.push(n+' ('+r.n+' env points)'); } else { unproven.push(n+' MISMATCH env='+JSON.stringify(r.env)+' a='+r.a+' b='+r.b); }
    }
    if(!changed)break; }
  if(B.fns.has(MACRO_NAME)){ const invA=E.makeInliner(A.fns), invB=E.makeInliner(B.fns); const x=invA.expand(E.parseExpr('isQaRead() || signedIn()')), y=invB.expand({k:'call',name:MACRO_NAME,args:[]});
    let r; try{ r=S.equiv(x,y,strs);}catch(e){ r={ok:false,env:e.message}; } if(r.ok)log.push('MACRO isQaRead() || signedIn() == '+MACRO_NAME+'() ('+r.n+' env points)'); else unproven.push('MACRO '+MACRO_NAME+' MISMATCH '+JSON.stringify(r).slice(0,300)); }
  const SA=sigOf(A,W),SB=sigOf(B,W); let diff=0; const keys=new Set([...SA.out.keys(),...SB.out.keys()]); const lines=[];
  for(const k of keys){ const x=(SA.out.get(k)||[]).slice().sort(),y=(SB.out.get(k)||[]).slice().sort();
    if(JSON.stringify(x)!==JSON.stringify(y)){ diff++; lines.push('DIFF @ '+k); const sx=new Set(x),sy=new Set(y); for(const v of x)if(!sy.has(v))lines.push('  - '+v.slice(0,400)); for(const v of y)if(!sx.has(v))lines.push('  + '+v.slice(0,400)); } }
  // fns that exist in A but vanished in B and are not referenced in B are fine (moved/inlined); report counts
  return {diff,lines,W:[...W],log,unproven,A:{nm:A.matches.length,nf:A.fns.size,allows:SA.cnt},B:{nm:B.matches.length,nf:B.fns.size,allows:SB.cnt},keys:keys.size}; }
if(require.main===module){ const [a,b]=process.argv.slice(2); const r=compare(a,b);
  r.lines.forEach(l=>console.log(l)); r.unproven.forEach(l=>console.log('UNPROVEN fn: '+l));
  console.log('before: matches',r.A.nm,'fns',r.A.nf,'allows',r.A.allows,'| after: matches',r.B.nm,'fns',r.B.nf,'allows',r.B.allows);
  console.log('semantically-proven rewritten fns (opaque in comparison): '+r.W.length+(r.W.length?'\n  '+r.log.join('\n  '):''));
  console.log(r.diff?('DIFFERENCES: '+r.diff):'EQUIVALENT: all '+r.keys+' match paths / '+r.A.allows+' allows identical after full inlining'+(r.W.length?' (modulo '+r.W.length+' auth-pure fns proven by exhaustive evaluation)':''));
  process.exit(r.diff||r.unproven.length?1:0); }
module.exports={compare};
