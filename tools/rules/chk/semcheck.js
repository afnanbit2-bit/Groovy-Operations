// Exhaustive semantic check of auth-only functions (Kleene logic w/ errors) over a finite auth-environment space.
const E=require('./expr');
const ERR={err:true};
function ev(e,env){ switch(e.k){
  case 'str': return e.v; case 'num': return Number(e.v);
  case 'id': if(e.name==='true')return true; if(e.name==='false')return false; if(e.name==='null')return null; if(e.name==='request')return {__req:true}; throw new Error('unsupported id '+e.name);
  case 'list': return e.items.map(x=>ev(x,env));
  case 'mem': { const o=ev(e.o,env); if(o===ERR)return ERR;
      if(o&&o.__req){ if(e.name==='auth')return env.auth===null?null:env.auth; if(e.name==='method')return env.method; throw new Error('req.'+e.name);}
      if(o===null||typeof o!=='object')return ERR;
      if(o.__tok){ if(e.name in o.m)return o.m[e.name]; return ERR; }
      if(e.name in o)return o[e.name]; return ERR; }
  case 'mcall': { const o=ev(e.o,env); if(o===ERR)return ERR;
      if(o&&o.__tok&&e.name==='get'){ const k=ev(e.args[0],env),d=ev(e.args[1],env); return k in o.m?o.m[k]:d; }
      throw new Error('mcall '+e.name); }
  case 'un': { const a=ev(e.a,env); if(a===ERR)return ERR; if(e.op==='!'){ if(typeof a!=='boolean')return ERR; return !a;} throw new Error('un'); }
  case '&&': { let sawErr=false; for(const x of e.args){ const v=ev(x,env); if(v===false)return false; if(v===ERR||typeof v!=='boolean')sawErr=true; } return sawErr?ERR:true; }
  case '||': { let sawErr=false; for(const x of e.args){ const v=ev(x,env); if(v===true)return true; if(v===ERR||typeof v!=='boolean')sawErr=true; } return sawErr?ERR:false; }
  case 'bin': { const l=ev(e.l,env); if(l===ERR)return ERR; if(e.op==='is'){ const t=e.r.name; if(t==='string')return typeof l==='string'; throw new Error('is '+t);} const r=ev(e.r,env); if(r===ERR)return ERR;
      if(e.op==='==')return JSON.stringify(l)===JSON.stringify(r); if(e.op==='!=')return JSON.stringify(l)!==JSON.stringify(r);
      if(e.op==='in'){ if(!Array.isArray(r))return ERR; return r.some(x=>x===l); } throw new Error('op '+e.op); }
  case 'tern': { const c=ev(e.c,env); if(typeof c!=='boolean')return ERR; return c?ev(e.a,env):ev(e.b,env); }
  default: throw new Error('unsupported node '+e.k); } }
function collect(e,out){ if(!e||typeof e!=='object')return; if(e.k==='str')out.strs.add(e.v); if(e.k==='mem'&&e.name!=='auth'&&e.name!=='uid'&&e.name!=='token'&&e.name!=='method')out.keys.add(e.name);
  if(e.k==='mcall'&&e.name==='get'&&e.args[0]&&e.args[0].k==='str')out.keys.add(e.args[0].v); E.mapKids(e,x=>{collect(x,out);return x;}); }
function envs(asts,allStrs){ const out={strs:new Set(),keys:new Set()}; asts.forEach(a=>collect(a,out));
  const uids=['__otheruid',...[...allStrs].filter(s=>/^[A-Za-z0-9]{20,}$/.test(s))];
  const keys=[...out.keys]; if(/@/.test([...out.strs].join(' '))&&!keys.includes('email'))keys.push('email'); keys.sort();
  const dom=k=>{ const v=new Set([ERR,'__other']); for(const s of out.strs)v.add(s); if(k==='email')for(const s of allStrs)if(/@/.test(s))v.add(s); return [...v]; };
  const doms=keys.map(dom); { let tot=uids.length*(doms.reduce((a,d)=>a*d.length,1)); if(tot>200000)throw new Error('env space too large '+tot); } const list=[{auth:null,method:'get'}];
  const methods=[...out.strs].some(s=>s==='get'||s==='list')?['get','list','create','update','delete']:['get'];
  for(const uid of uids)for(const method of methods){ let combos=[[]]; keys.forEach((k,idx)=>{ const n=[]; for(const c of combos)for(const val of doms[idx])n.push(c.concat([[k,val]])); combos=n; });
    for(const c of combos){ const m={}; for(const [k,v] of c)if(v!==ERR)m[k]=v; list.push({auth:{uid,token:{__tok:true,m}},method}); } }
  return list; }
function equiv(astA,astB,allStrs){ const list=envs([astA,astB],allStrs); let n=0;
  for(const env of list){ let a=ev(astA,env),b=ev(astB,env); const ka=a===ERR?'E':JSON.stringify(a),kb=b===ERR?'E':JSON.stringify(b); n++; if(ka!==kb) return {ok:false,env,a:ka,b:kb}; }
  return {ok:true,n}; }
module.exports={equiv,ev};
