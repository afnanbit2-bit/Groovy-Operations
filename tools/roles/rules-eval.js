/* The rules side of tools/roles/compare.js: what may a login do under a rules file, worked out from its text (no emulator, no Java).
   Everything known about the caller (address, uid, claims, method) is put into each changed `allow` and folded; what depends on the stored or
   sent document stays as it is. Left over: `false` (never), `true` (always), or a condition on the document alone. Two versions give a login the
   same right when those leftovers are the same condition. Not equal by text = tried with every value the terms can take; too many to try = a
   difference, never a pass.
   Limits: overlapping match blocks are looked at one by one, and the 1000-step limit of the real evaluator is not counted here. */
'use strict';
const path=require('path');
const E=require('../rules/chk/expr');
const M=require('../rules/chk/model');

const T={k:'id',name:'true'},F={k:'id',name:'false'},N={k:'id',name:'null'},ERR={k:'err'},TOK={k:'tok'};
const str=v=>({k:'str',v}),bool=b=>b?T:F;
const isT=e=>e.k==='id'&&e.name==='true',isF=e=>e.k==='id'&&e.name==='false',isN=e=>e.k==='id'&&e.name==='null';
const isC=e=>e.k==='str'||e.k==='num'||isT(e)||isF(e)||isN(e)||(e.k==='list'&&e.items.every(isC));
const PLAIN=new Set(['id','str','num','list','map','call','mcall','mem','idx','slice','path','err','tok']);
const show=e=>e.k==='err'?'<error>':e.k==='tok'?'<token>':E.print(E.mapKids(e,x=>({k:'id',name:PLAIN.has(x.k)?show(x):'('+show(x)+')'})));
const val=e=>e.k==='str'?e.v:e.k==='num'?Number(e.v):isT(e)?true:isF(e)?false:isN(e)?null:e.items.map(val);
const same=(a,b)=>JSON.stringify(val(a))===JSON.stringify(val(b));
const key=e=>e._k||Object.defineProperty(e,'_k',{value:show(e)})._k;

// and / or: constants folded, repeats dropped, sorted (the evaluator's result does not depend on the order: an error only counts when nothing decides)
function nary(op,args){
  const stop=op==='&&'?isF:isT,skip=op==='&&'?isT:isF,seen=new Map();
  for(const a of args)for(const x of a.k===op?a.args:[a]){if(stop(x))return x;if(!skip(x))seen.set(key(x),x);}
  // x == 'a' && x is string  is  x == 'a'
  if(op==='&&')for(const [k,x] of seen)if(x.k==='bin'&&x.op==='is'&&x.r.name==='string'&&[...seen.values()].some(y=>y.k==='bin'&&y.op==='=='&&y.r.k==='str'&&key(y.l)===key(x.l)))seen.delete(k);
  const l=[...seen.keys()].sort().map(k=>seen.get(k));
  return !l.length?(op==='&&'?T:F):l.length===1?l[0]:{k:op,args:l};
}
function eq(l,r){
  if(l.k==='err'||r.k==='err')return ERR;
  if(isC(l)&&isC(r))return bool(same(l,r));
  if(isC(l))[l,r]=[r,l];
  if(!isC(r))return key(l)<=key(r)?{k:'bin',op:'==',l,r}:{k:'bin',op:'==',l:r,r:l};
  // (name + '@groovy.op') == 'x@groovy.op'  is  name == 'x'
  if(r.k==='str'&&l.k==='bin'&&l.op==='+'&&l.r.k==='str')return r.v.endsWith(l.r.v)?eq(l.l,str(r.v.slice(0,r.v.length-l.r.v.length))):F;
  return {k:'bin',op:'==',l,r};
}
const not=a=>a.k==='err'?ERR:isT(a)?F:isF(a)?T:a.k==='un'&&a.op==='!'?a.a:{k:'un',op:'!',a};

/* who = {uid,email,claims}; returns ask(expr AST) for one method */
function folder(model,who,method){
  const memo=new Map();
  const tokenGet=k=>k==='email'?(who.email?str(who.email):null):k in who.claims?lift(who.claims[k]):null;
  const lift=v=>Array.isArray(v)?{k:'list',items:v.map(lift)}:v===null?N:typeof v==='boolean'?bool(v):typeof v==='number'?{k:'num',v:String(v)}:str(String(v));
  function pe(e,env){
    switch(e.k){
      case 'str':case 'num':case 'err':case 'tok':return e;
      case 'id':return env&&Object.prototype.hasOwnProperty.call(env,e.name)?env[e.name]:e;
      case '&&':case '||':{const out=[];for(const a of e.args){const v=pe(a,env);if(e.k==='&&'?isF(v):isT(v))return v;out.push(v);}return nary(e.k,out);}
      case 'un':{const a=pe(e.a,env);return e.op==='!'?not(a):a.k==='num'?{k:'num',v:'-'+a.v}:{k:'un',op:e.op,a};}
      case 'tern':{const c=pe(e.c,env);return isT(c)?pe(e.a,env):isF(c)?pe(e.b,env):c.k==='err'?ERR:{k:'tern',c,a:pe(e.a,env),b:pe(e.b,env)};}
      case 'mem':{
        if(e.name==='auth'&&e.o.k==='id'&&e.o.name==='request')return {k:'id',name:'request.auth'};
        if(e.name==='method'&&e.o.k==='id'&&e.o.name==='request')return str(method);
        const o=pe(e.o,env);
        if(o.k==='err')return ERR;
        if(o.k==='id'&&o.name==='request.auth'){if(e.name==='uid')return str(who.uid);if(e.name==='token')return TOK;throw new Error('request.auth.'+e.name);}
        if(o.k==='tok')return tokenGet(e.name)||ERR;
        return {k:'mem',o,name:e.name};
      }
      case 'mcall':{
        const o=pe(e.o,env),a=e.args.map(x=>pe(x,env));
        if(o.k==='err'||a.some(x=>x.k==='err'))return ERR;
        if(o.k==='tok'){if(e.name==='get'&&a[0].k==='str')return tokenGet(a[0].v)||a[1];throw new Error('token.'+e.name);}
        if(isC(o)&&a.every(isC)){
          if(e.name==='split'&&o.k==='str')return lift(o.v.split(a[0].v));
          if(e.name==='hasAny'&&o.k==='list')return bool(a[0].items.some(x=>o.items.some(y=>same(x,y))));
          if(e.name==='lower'&&o.k==='str')return str(o.v.toLowerCase());
          if(e.name==='size'&&o.k!=='num')return {k:'num',v:String(o.k==='str'?o.v.length:o.items.length)};
        }
        return {k:'mcall',o,name:e.name,args:a};
      }
      case 'idx':{const o=pe(e.o,env),x=pe(e.x,env);if(o.k==='err'||x.k==='err')return ERR;return o.k==='list'&&x.k==='num'?o.items[Number(x.v)]||ERR:{k:'idx',o,x};}
      case 'bin':{
        const l=pe(e.l,env);
        if(e.op==='is'){
          if(l.k==='err')return ERR;
          const t=e.r.name;
          return isC(l)?bool(t==='string'?l.k==='str':t==='list'?l.k==='list':t==='bool'?isT(l)||isF(l):t==='int'||t==='number'?l.k==='num':false):{k:'bin',op:'is',l,r:e.r};
        }
        const r=pe(e.r,env);
        if(l.k==='err'||r.k==='err')return ERR;
        if(e.op==='=='||e.op==='!='){
          const au=x=>x.k==='id'&&x.name==='request.auth';
          const v=(au(l)&&isN(r))||(au(r)&&isN(l))?F:eq(l,r);          // signed in: request.auth is never null here
          return e.op==='=='?v:not(v);
        }
        if(e.op==='in'){
          if(r.k==='tok'&&l.k==='str')return bool(!!tokenGet(l.v));
          return r.k==='list'?nary('||',r.items.map(x=>eq(l,x))):{k:'bin',op:'in',l,r};
        }
        if(e.op==='+'&&l.k==='str'&&r.k==='str')return str(l.v+r.v);
        return {k:'bin',op:e.op,l,r};
      }
      case 'call':{
        const args=e.args.map(x=>pe(x,env)),f=model.fns.get(e.name);
        if(!f)return args.some(x=>x.k==='err')?ERR:{k:'call',name:e.name,args};
        const k=e.name+'('+args.map(key).join()+')';
        if(!memo.has(k)){
          let env2={};f.params.forEach((p,i)=>{env2[p]=args[i];});
          for(const [n,x] of f.lets)env2=Object.assign({},env2,{[n]:pe(x,env2)});
          memo.set(k,pe(f.ret,env2));
        }
        return memo.get(k);
      }
      default:return E.mapKids(e,x=>pe(x,env));
    }
  }
  return pe;
}
// Where a yes is wanted, an error is a no.
function top(e){return e.k==='err'?F:e.k==='&&'||e.k==='||'?nary(e.k,e.args.map(top)):e;}

/* ── are two leftovers the same condition? ── */
const isAtomBin=e=>e.k==='bin'&&(e.op==='=='&&isC(e.r)||e.op==='is');
function terms(e,out){
  if(e.k==='&&'||e.k==='||')e.args.forEach(a=>terms(a,out));
  else if(e.k==='un'&&e.op==='!')terms(e.a,out);
  else if(e.k==='tern'){terms(e.c,out);terms(e.a,out);terms(e.b,out);}
  else if(e.k==='err'||isT(e)||isF(e)){/* fixed */}
  else if(isAtomBin(e)){const k=key(e.l),t=out.get(k)||{vals:new Map()};if(e.op==='==')t.vals.set(key(e.r),val(e.r));out.set(k,t);}
  else out.set('?'+key(e),{bool:true});
  return out;
}
const OTHER={other:1},BAD={err:1};
function evalWith(e,as){
  if(e.k==='err')return BAD;if(isT(e))return true;if(isF(e))return false;
  if(e.k==='&&'||e.k==='||'){const stop=e.k==='||';let bad=false;for(const a of e.args){const v=evalWith(a,as);if(v===stop)return stop;if(v===BAD)bad=true;}return bad?BAD:!stop;}
  if(e.k==='un'&&e.op==='!'){const v=evalWith(e.a,as);return v===BAD?BAD:!v;}
  if(e.k==='tern'){const c=evalWith(e.c,as);return c===BAD?BAD:evalWith(c?e.a:e.b,as);}
  if(isAtomBin(e)){
    const v=as.get(key(e.l));if(v===BAD)return BAD;
    if(e.op==='==')return v!==OTHER&&v!=='<text>'&&JSON.stringify(v)===JSON.stringify(val(e.r));
    const t=e.r.name;return v===OTHER?false:t==='string'?typeof v==='string':t==='bool'?typeof v==='boolean':t==='int'||t==='number'?typeof v==='number':t==='list'?Array.isArray(v):false;
  }
  return as.get('?'+key(e));
}
// Drop what both sides share, so only the part that differs has to be tried out.
function reduce(a,b){
  while(a.k===b.k&&(a.k==='&&'||a.k==='||')){
    const ka=new Set(a.args.map(key)),kb=new Set(b.args.map(key));
    if(!a.args.some(x=>kb.has(key(x))))break;
    const op=a.k;
    a=nary(op,a.args.filter(x=>!kb.has(key(x))));b=nary(op,b.args.filter(x=>!ka.has(key(x))));
  }
  return [a,b];
}
// Seen from the shape alone: whenever x says yes, y does. False = not seen, not "no".
function implies(x,y){
  if(isF(x)||isT(y)||key(x)===key(y))return true;
  if(x.k==='||')return x.args.every(a=>implies(a,y));
  if(y.k==='&&')return y.args.every(a=>implies(x,a));
  return x.k==='&&'&&x.args.some(a=>implies(a,y))||y.k==='||'&&y.args.some(a=>implies(x,a));
}
/* null = the same; else {gain,loss,proof} */
function differs(before,after,limit){
  if(key(before)===key(after))return null;
  const [a,b]=reduce(before,after);
  if(key(a)===key(b))return null;
  // the same number of parts left on both sides: if each has a twin with the same meaning, the whole has
  if(a.k===b.k&&(a.k==='&&'||a.k==='||')&&a.args.length===b.args.length){
    const left=b.args.slice(),parts=x=>new Set((x.args||[x]).map(key));
    if(a.args.every(x=>{
      const p=parts(x),shared=y=>[...parts(y)].filter(k=>p.has(k)).length;
      left.sort((y,z)=>shared(z)-shared(y));
      const i=left.findIndex(y=>!differs(x,y,limit));
      return i>=0&&!!left.splice(i,1);
    }))return null;
  }
  const ts=terms(a,new Map());terms(b,ts);
  const names=[...ts.keys()],doms=names.map(n=>ts.get(n).bool?[true,false,BAD]:[...ts.get(n).vals.values(),'<text>',OTHER,BAD]);
  const total=doms.reduce((x,d)=>x*d.length,1);
  if(total>(limit||60000)){
    const gain=!implies(after,before),loss=!implies(before,after);
    return gain||loss?{gain,loss,proof:gain&&loss?'too many cases to try':'by its shape'}:null;
  }
  let gain=false,loss=false;const at=names.map(()=>0);
  for(;;){
    const as=new Map(names.map((n,i)=>[n,doms[i][at[i]]]));
    const x=evalWith(a,as)===true,y=evalWith(b,as)===true;
    if(y&&!x)gain=true;if(x&&!y)loss=true;
    if(gain&&loss)break;
    let i=0;for(;i<at.length;i++){if(++at[i]<doms[i].length)break;at[i]=0;}
    if(i===at.length)break;
  }
  return gain||loss?{gain,loss,proof:'example found'}:null;
}

const METHODS={read:['get','list'],write:['create','update','delete']};
function load(file){
  const m=M.load(file),calls=t=>new Set([...String(t).matchAll(/\b([A-Za-z_]\w*)\s*\(/g)].map(x=>x[1]));
  m.file=path.basename(file);
  m.body=new Map(m.fnNodes.map(f=>[f.name,norm(f.params.join()+'|'+f.body)]));
  m.calls=new Map(m.fnNodes.map(f=>[f.name,calls(strip(f.body))]));
  m.rights=new Map();                                     // 'path method' -> [condition text]
  for(const mt of m.matches)for(const al of M.allowsOf(mt))for(const x of al.methods.split(','))for(const me of METHODS[x]||[x]){
    const k=mt.fullPath+' '+me;m.rights.set(k,(m.rights.get(k)||[]).concat(al.cond===null?'true':al.cond));
  }
  m.ast=new Map();
  return m;
}
const strip=s=>String(s).replace(/'(?:[^'\\]|\\.)*'|\/\/[^\n]*/g,x=>x[0]==='/'?'':x);
const norm=s=>strip(s).replace(/\s+/g,' ').trim();
const callsIn=t=>[...strip(t).matchAll(/\b([A-Za-z_]\w*)\s*\(/g)].map(x=>x[1]);
/* The rights ('path method') whose text, or that of any helper under them, is not the same in the two files, or that ask hasRole anywhere. */
function changed(A,B){
  const names=new Set([...A.body.keys(),...B.body.keys()]),hot=new Set([...names].filter(n=>A.body.get(n)!==B.body.get(n)));
  hot.add('hasRole');
  for(let more=true;more;){more=false;for(const n of names)if(!hot.has(n)&&[A,B].some(m=>m.calls.has(n)&&[...m.calls.get(n)].some(c=>hot.has(c)))){hot.add(n);more=true;}}
  const out=[];
  for(const k of new Set([...A.rights.keys(),...B.rights.keys()])){
    const a=(A.rights.get(k)||[]),b=(B.rights.get(k)||[]);
    if(a.map(norm).join('|')!==b.map(norm).join('|')||[...a,...b].some(t=>callsIn(t).some(c=>hot.has(c))))out.push(k);
  }
  return {rights:out.sort(),helpers:[...hot].filter(n=>B.body.has(n)).sort()};
}
/* What is left of one right for one caller. */
function asker(model,who){
  const by={};
  return right=>{
    const method=right.slice(right.lastIndexOf(' ')+1),conds=model.rights.get(right);
    if(!conds)return F;
    const pe=by[method]||(by[method]=folder(model,who,method));
    return top(nary('||',conds.map(c=>{if(!model.ast.has(c))model.ast.set(c,E.parseExpr(c));return pe(model.ast.get(c),null);})));
  };
}
// The caller's own name and address as one word each, to compare the same person under two logins.
function rename(e,own){return e.k==='str'?(e.v===own[0]||e.v==='zz.roles'?str('<self>'):e.v===own[1]||e.v==='zz.roles@groovy.op'?str('<self>@'):/^[UE]-/.test(e.v)&&(e.v.slice(2)===own[0]||e.v.slice(2)==='zz.roles')?str('<'+e.v[0]+'>'):e):e.k==='err'||e.k==='tok'?e:e.k==='&&'||e.k==='||'?nary(e.k,e.args.map(x=>rename(x,own))):E.mapKids(e,x=>rename(x,own));}
const level=e=>isF(e)?'never':isT(e)?'always':'depends';
module.exports={load,changed,asker,differs,rename,level,show:key};
