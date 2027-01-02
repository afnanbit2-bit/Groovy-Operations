/* The HR portal side of tools/roles/compare.js: loads hrm-portal/src (TypeScript) in plain node, without installing anything. Types are taken
   out by node itself (22.13 or newer) or by the portal's own esbuild when it is installed; on an older node without it the portal is NOT
   compared, and the report says so. vue and pinia are replaced by the few lines below (a value is worked out each time it is asked for, no
   screen is drawn), firebase and the router by empty functions. The data is the portal's own made-up fixtures: nothing is read from a network. */
'use strict';
const fs=require('fs');
const path=require('path');
const {pathToFileURL}=require('url');

function stripper(root){
  const m=require('module');
  let es=null;try{es=require(path.join(root,'hrm-portal/node_modules/esbuild'));}catch(e){}
  const byEs=es&&(code=>es.transformSync(code,{loader:'ts',tsconfigRaw:{compilerOptions:{verbatimModuleSyntax:true}}}).code);
  const quiet=f=>{const w=process.emitWarning;process.emitWarning=()=>{};try{return f();}finally{process.emitWarning=w;}};
  // node's own 'transform' mode is gone in node 26: there, without the portal's esbuild, the portal is not compared
  const own=typeof m.stripTypeScriptTypes==='function'&&quiet(()=>{try{m.stripTypeScriptTypes('enum A{B}',{mode:'transform'});return true;}catch(e){return false;}});
  if(own)return code=>quiet(()=>{try{return m.stripTypeScriptTypes(code);}catch(e){return m.stripTypeScriptTypes(code,{mode:'transform'});}});
  return byEs||null;
}

const VUE=`
export const ref=v=>({__ref:1,value:v}),shallowRef=ref,customRef=ref;
export const computed=g=>{const get=typeof g==='function'?g:g.get,set=g.set;return {__ref:1,__computed:1,get value(){return get();},set value(v){if(set)set(v);}};};
export const reactive=x=>x,readonly=x=>x,shallowReactive=x=>x,markRaw=x=>x,toRaw=x=>x,isRef=x=>!!(x&&x.__ref),unref=x=>x&&x.__ref?x.value:x;
export const watch=()=>()=>{},watchEffect=watch;
`;
const PINIA=`
let made=new Map();
export const defineStore=(id,setup)=>()=>{
  if(!made.has(id)){const s={};made.set(id,s);const raw=setup();s.__raw=raw;for(const k of Object.keys(raw))Object.defineProperty(s,k,{enumerable:true,get:()=>raw[k]&&raw[k].__ref?raw[k].value:raw[k],set:v=>{if(raw[k]&&raw[k].__ref)raw[k].value=v;else raw[k]=v;}});}
  return made.get(id);
};
export const storeToRefs=s=>s.__raw,createPinia=()=>({}),setActivePinia=()=>{made=new Map();};
`;
/* from: a folder with hrm-portal/src. to: an empty folder. edit(file,code): a change made on the way (counting call sites, or a test's mistake). */
async function loadPortal(from,to,root,edit){
  const strip=stripper(root);
  if(!strip)return null;
  const src=path.join(from,'hrm-portal/src'),bare=new Map(),files=[];
  (function walk(d){for(const e of fs.readdirSync(path.join(src,d),{withFileTypes:true})){const f=d?d+'/'+e.name:e.name;if(e.isDirectory())walk(f);else if(/\.ts$/.test(f)&&!/\.d\.ts$/.test(f))files.push(f);}})('');
  const has=new Set(files);
  const find=(at,s)=>{
    const p=s.startsWith('@/')?s.slice(2):path.posix.join(path.posix.dirname(at),s);
    return has.has(p+'.ts')?p+'.mjs':has.has(p+'/index.ts')?p+'/index.mjs':null;
  };
  const up=at=>'../'.repeat(at.split('/').length-1)||'./';
  const want=(mod,clause)=>{
    if(!bare.has(mod))bare.set(mod,new Set());
    const b=/\{([^}]*)\}/.exec(clause);
    if(b)b[1].split(',').map(x=>x.trim().split(/\s+as\s+/)[0]).filter(x=>/^[\w$]+$/.test(x)).forEach(x=>bare.get(mod).add(x));
  };
  const stub=m=>'__'+m.replace(/\W/g,'_')+'.mjs';
  for(const f of files){
    let code=fs.readFileSync(path.join(src,f),'utf8').replace(/\r\n/g,'\n');
    if(edit)code=edit(f,code);
    code=strip(code).replace(/\bimport\.meta\.env\b/g,'({DEV:false,BASE_URL:"/hrm/"})');
    code=code.replace(/\b(import|export)(\s+[\w$*\s{},]*?\sfrom\s*|\s*\{[^}]*\}\s*from\s*|\s+)(['"])([^'"\n]+)\3/g,(all,kw,clause,q,spec)=>{
      if(kw==='export'&&!/from/.test(clause))return all;
      const local=/^[@.]/.test(spec)?find(f,spec):null;
      if(local)return kw+clause+q+up(f)+local+q;
      const mod=/^[@.]/.test(spec)?'asset_'+spec:spec;
      want(mod,clause);return kw+clause+q+up(f)+stub(mod)+q;
    });
    const out=path.join(to,f.replace(/\.ts$/,'.mjs'));
    fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,code);
  }
  for(const [mod,names] of bare){
    const own=mod==='vue'?VUE:mod==='pinia'?PINIA:'',known=new Set([...own.matchAll(/(?:const |,)(\w+)=(?=[(\w])/g)].map(x=>x[1]));
    fs.writeFileSync(path.join(to,stub(mod)),own+[...names].filter(n=>!known.has(n)).map(n=>'export function '+n+'(){}\n').join('')+'export default {};\n');
  }
  const stores=files.filter(f=>/^stores\/\w+\.ts$/.test(f));
  fs.writeFileSync(path.join(to,'__all.mjs'),[...stores.map((f,i)=>`export * as s${i} from './${f.replace(/\.ts$/,'.mjs')}';`),
    ...['auth/session','data/provider','data/devFixtures','logic/advances','logic/corrections','logic/leave','logic/shiftRequests','logic/exits'].map(f=>`export * as ${f.split('/')[1]}_ from './${f}.mjs';`),
    `export {setActivePinia} from './${stub('pinia')}';`].join('\n'));
  const all=await import(pathToFileURL(path.join(to,'__all.mjs')).href);
  return Object.assign({},all,{stores:Object.fromEntries(stores.map((f,i)=>[f.slice(7,-3),all['s'+i]]))});
}
/* Every yes or no the portal's stores work out for this login, and the pure questions of src/logic that take a username. */
function portalRights(P,who){
  P.setActivePinia();
  P.provider_.__setAdapterForTest(P.devFixtures_.devFixtureAdapter({hierarchy:true}));
  P.session_.__setSessionForTest(Object.assign({status:'signedIn',uid:who.uid,email:who.email},P.session_.resolveIdentity(who.email,who.claims)));
  const out={};
  const put=(k,f)=>{let v;try{v=f();}catch(e){v='error: '+String(e&&e.message||e).slice(0,80);}if(typeof v==='boolean'||typeof v==='string'&&v.startsWith('error'))out[k]=v;};
  const a=P.stores.p6.useActor();
  for(const k of Object.keys(a))if(a[k]&&a[k].__computed)put('actor.'+k,()=>a[k].value);
  for(const [file,m] of Object.entries(P.stores))for(const n of Object.keys(m).filter(x=>/^use\w+Store$/.test(x))){
    let s;try{s=m[n]();}catch(e){out[file+'.'+n]='error: '+String(e&&e.message||e).slice(0,80);continue;}
    for(const k of Object.keys(s.__raw))if(s.__raw[k]&&s.__raw[k].__computed)put(file+'.'+k,()=>s[k]);
  }
  const u=a.u.value,r=who.claims.r||[],msg=x=>/^Only .+ can /.test(String(x&&x.error||'')),emp={_id:'e1',name:'Test A',username:'testx',k40UserId:'5',status:'active'};
  put('logic.correct',()=>P.corrections_.can(u,r));put('logic.exit',()=>P.exits_.hexitCan(u,r));put('logic.leave',()=>P.leave_.leaveCan(u,r));
  put('logic.leave approver',()=>P.leave_.leaveApprover(null,u,r));put('logic.shift answer',()=>P.shiftRequests_.canAnswer(u,r));
  put('logic.advance',()=>P.advances_.canApproveAdvance(u,r));put('logic.advance at once',()=>P.advances_.canAutoApprove(u,r));
  put('logic.check payslip',()=>P.stores.payrollWriter.canCheckPayslips(u,r));
  put('logic.void a correction',()=>!msg(P.corrections_.voidBuild({employeeId:'e1',date:'2026-12-09',status:'active'},'x',u,'Test A',1,r)));
  put('logic.start an exit',()=>!msg(P.exits_.hexitBuild(emp,{},u,'Test A',1,{today:'2026-12-10',policy:P.exits_.hexitPolicy({}),existing:null,codes:r})));
  put('logic.answer a shift request',()=>!msg(P.shiftRequests_.decide({status:'approved'},'approve',u,'Test A',1,'',r)));
  return out;
}
// The one question that only a write asks (stores/requests.ts).
async function portalWrites(P){
  const real=globalThis.fetch;globalThis.fetch=async()=>{throw new Error('no network here');};
  try{const r=await P.stores.requests.useRequestsStore().decideAtt('no-such-request','reject','Test reason');return {'requests.decide (write)':r.message!=='Only HR decides requests.'};}
  catch(e){return {'requests.decide (write)':'error: '+String(e&&e.message||e).slice(0,80)};}
  finally{globalThis.fetch=real;}
}
module.exports={loadPortal,portalRights,portalWrites};
