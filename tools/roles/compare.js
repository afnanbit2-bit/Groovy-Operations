#!/usr/bin/env node
/* Roles, not names: does every login have the same rights as before?   Read docs/claude/roles.md, "The comparison".
     node tools/roles/compare.js --people <file outside the repo>     side by side: BEFORE (the old lists, no codes) against AFTER (this code, with
                                                                      each login's codes). One gain or loss = exit 1, with the login and the check.
     node tools/roles/compare.js --people <file> --roles-only         what the codes alone would give, without the old lists. A report, never a failure.
     --accounts <file>  sign-up logins, [{username,role,status}]      --base <ref>  another BEFORE        --after <folder>  another AFTER
     --rules exact|coarse                                             coarse: never / depends / always only
     --no-portal
   Reads files only: no network, no Firebase, nothing written but a temporary folder that is removed. The output names logins: keep it out of git.
   What it cannot see: docs/claude/roles.md. */
'use strict';
const fs=require('fs');
const os=require('os');
const path=require('path');
const {execFileSync}=require('child_process');
const ROOT=path.join(__dirname,'../..');
const R=require('./rules-eval');
const S=require('./sides');
const P=require('./portal-load');

/* BEFORE: the last main without a role code in it (the BEFORE side never gets codes, so any later main commit is a good one too).
   MEANT: rights changed on purpose since then, by check and never by login: {side,check,why}. They are named in the report and are no failure.
   A change that moves rights adds its line; the next one may move BASE to a main commit that holds it and empty the list. */
const BASE='ef69cf0c08a2cb14487d3180ffa9b4b06812e972';
const MEANT=[];
const PARTS=['js','netlify','design/policy','index.html','firestore.rules','firestore.hrm.rules','hrm-portal/src','tests/harness.js','scripts'];
const RULES=['firestore.rules','firestore.hrm.rules'];
// A question of BEFORE that AFTER asks under a new name, because the check was split.
const RENAMED={'actor.isHr':'actor.isOm','payroll.canManage':'payroll.canView'};

function untar(buf,to){
  let at=0,long=null;
  while(at+512<=buf.length&&buf[at]){
    const f=(a,n)=>buf.toString('utf8',at+a,at+a+n).split('\0')[0],size=parseInt(f(124,12).trim()||'0',8),type=f(156,1),name=long||(f(345,155)?f(345,155)+'/':'')+f(0,100);
    const data=buf.subarray(at+512,at+512+size);at+=512+Math.ceil(size/512)*512;
    if(type==='x'){const m=/\d+ path=([^\n]+)\n/.exec(data.toString('utf8'));long=m?m[1]:null;continue;}
    if(type==='g')continue;
    long=null;
    if(type==='0'||type===''){const p=path.join(to,name);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,data);}
  }
}
function checkout(ref,to){
  let tar;
  try{tar=execFileSync('git',['-C',ROOT,'-c','core.autocrlf=false','archive','--format=tar',ref].concat(PARTS),{maxBuffer:1<<30,stdio:['ignore','pipe','pipe']});}
  catch(e){throw new Error('Cannot read the version to compare with ('+ref+'): '+String(e.stderr||e.message).trim()+'. A shallow clone does not hold it.');}
  untar(tar,to);
}
function copyTree(from,to){for(const p of PARTS)if(fs.existsSync(path.join(from,p)))fs.cpSync(path.join(from,p),path.join(to,p),{recursive:true});}

/* ── who ── */
function outsideFile(file){
  const real=fs.realpathSync(file);
  for(let d=path.dirname(real);;d=path.dirname(d)){
    if(fs.existsSync(path.join(d,'.git')))throw new Error('Refused: '+path.basename(file)+' is inside a git folder. It says who holds which role: keep it outside.');
    if(d===path.dirname(d))break;
  }
  const v=JSON.parse(fs.readFileSync(real,'utf8').replace(/^\uFEFF/,''));
  if(!Array.isArray(v))throw new Error(path.basename(file)+' must be a list.');
  return v;
}
function people(rol,defs,given,accounts){
  const out=new Map(),notes=[];
  const code=(c,who)=>{const row=rol.rolByCode(c)||rol.rolById(c);if(!row)throw new Error('Unknown role "'+c+'" for '+who+'.');if(!row.grantable)notes.push(who+': '+row.id+' cannot be granted yet (js/roles-core.js)');return row.code;};
  for(const p of given){
    const login=String(p.login||'').trim().toLowerCase(),def=defs.find(d=>d.u===login);
    if(!login||out.has(login))throw new Error('A person without a login, or twice: "'+login+'".');
    if(!Array.isArray(p.codes))throw new Error(login+': codes must be a list.');
    if(def&&p.baseRole&&p.baseRole!==def.role)throw new Error(login+': the base role in js/auth.js is '+def.role+', not '+p.baseRole+'.');
    if(!def&&!p.baseRole)throw new Error(login+': baseRole is missing.');
    const codes=[...new Set(p.codes.map(c=>code(c,login)))],bad=rol.rolConflict(codes);
    if(bad)notes.push(login+': '+bad.join(' and ')+' may never be one person');
    out.set(login,{login,email:def?def.email:p.email||login+'@groovy.op',baseRole:def?def.role:p.baseRole,signup:!def&&p.signup!==false,codes});
  }
  for(const a of accounts){
    const login=String(a.username||'').trim().toLowerCase();
    if(!login)throw new Error('An account without a username.');
    if(a.status!=='active'){notes.push(login+': account is '+(a.status||'without a status')+', not compared');out.delete(login);continue;}
    const p=out.get(login);
    if(p&&p.baseRole!==a.role)throw new Error(login+': base role '+p.baseRole+' in the people file, '+a.role+' in the accounts.');
    if(!p)out.set(login,{login,email:login+'@groovy.op',baseRole:a.role,signup:true,codes:[]});
  }
  for(const d of defs)if(!out.has(d.u))out.set(d.u,{login:d.u,email:d.email,baseRole:d.role,signup:false,codes:[]});
  return {list:[...out.values()],notes};
}

/* ── one version, all four sides ── */
async function openSide(root,ctx,name){
  const app=S.openVersion(root,ctx.table);
  const v={root,app,questions:S.questions(root),server:S.openServer(root,ctx.rol,ctx.stub),rules:Object.fromEntries(RULES.map(f=>[f,R.load(path.join(root,f))])),portal:null};
  if(ctx.portal){const to=path.join(ctx.tmp,name+'-portal');fs.mkdirSync(to);v.portal=await P.loadPortal(root,to,ROOT,ctx.edit);}
  return v;
}
const uidOf=(p,v)=>p.baseRole==='qa'?(/request\.auth\.uid == '([^']+)'/.exec(v.rules[RULES[0]].src)||[])[1]||'U-'+p.login:'U-'+p.login;
const claimsOf=(p,rol)=>Object.assign({r:p.codes.filter(c=>!rol.rolIsLabel(c))},p.signup?{role:p.baseRole,empId:'E-'+p.login}:{});
const bareOf=p=>Object.assign({},p,{login:'zz.roles',email:'zz.roles@groovy.op'});
/* All rights of one login under one version: {side: {check: value}}; a rules value is what is left of the condition. */
async function rights(v,ctx,p,bare){
  const who=bare?bareOf(p):p,out={app:await S.appRights(v.app,ctx.asks,p,bare),server:await v.server.ask(p,bare)};
  const cred={uid:uidOf(who,v),email:who.email,claims:claimsOf(who,ctx.rol)};
  for(const f of RULES){const ask=R.asker(v.rules[f],cred);out[f]=Object.fromEntries(ctx.changed[f].map(r=>[r,ask(r)]));}
  if(v.portal){
    // a built-in login has no role in its token: the portal finds it by address, so without the lists it is given in words
    const c=bare&&!p.signup?Object.assign({role:p.baseRole},cred.claims):cred.claims;
    out.portal=Object.assign(P.portalRights(v.portal,Object.assign({},cred,{claims:c})),await P.portalWrites(v.portal));
  }
  return out;
}
// Fenced by address in the rules until their own step (docs/claude/roles.md): "without the old lists" has no meaning for them yet.
const fenced=p=>p.baseRole==='denim_partner'||p.baseRole==='qa';
const words=s=>new Set(String(s).split(',').filter(Boolean));
/* null, or {gain,loss,how} */
function diff(side,a,b,coarse,self){
  if(RULES.includes(side)){
    if(coarse){const l=['never','depends','always'],x=l.indexOf(R.level(a)),y=l.indexOf(R.level(b));return x===y?null:{gain:y>x,loss:y<x,how:l[x]+' -> '+l[y]};}
    if(self){const f=x=>R.rename(x,self);a=f(a);b=f(b);}
    const d=R.differs(a,b);
    return d&&{gain:d.gain,loss:d.loss,how:R.level(a)+' -> '+R.level(b)+' ('+d.proof+')'};
  }
  if(a===b)return null;
  if(typeof a==='boolean'&&typeof b==='boolean')return {gain:b,loss:a,how:a+' -> '+b};
  const x=words(a),y=words(b),more=[...y].filter(k=>!x.has(k)),less=[...x].filter(k=>!y.has(k));
  return {gain:!!more.length,loss:!!less.length,how:[more.length?'+ '+more.join(', '):'',less.length?'- '+less.join(', '):''].filter(Boolean).join(' ; ')||a+' -> '+b};
}
function compareSides(before,after,coarse,self){
  const out=[];let n=0;
  for(const side of Object.keys(after))for(const k of Object.keys(after[side])){
    let a=before[side]?before[side][k]:undefined;
    if(a===undefined&&RENAMED[k])a=before[side][RENAMED[k]];
    if(a===undefined)a=after[side][k]===false?false:'(not in BEFORE)';
    n++;const d=diff(side,a,after[side][k],coarse,self);
    if(d)out.push(Object.assign({side,check:k},d));
  }
  for(const side of Object.keys(before))for(const k of Object.keys(before[side]))if(!(k in after[side])&&before[side][k]!==false){n++;out.push({side,check:k,gain:false,loss:true,how:'the check is gone'});}
  return {n,diffs:out};
}

/* ── is every place that asks for a role really reached? ──
   A copy of AFTER in which each call counts itself; then one made-up login per code. A call no check reaches, or a code in it that never opened it, is a hole. */
function mark(to){
  const sites=[],reg=(file,text,at,codes)=>{sites.push({file,line:text.slice(0,at).split('\n').length,codes});return sites.length-1;};
  const args=(t,i)=>{let d=1,j=i;for(;d&&j<t.length;j++){if(t[j]==='(')d++;else if(t[j]===')')d--;}return t.slice(i,j-1);};
  const codesIn=s=>[...s.matchAll(/['"]([a-z]{3})['"]/g)].map(m=>m[1]);
  const each=(file,re,skip)=>{
    const p=path.join(to,file),t=fs.readFileSync(p,'utf8').replace(/\r\n/g,'\n');
    const o=t.replace(re,(all,f,at)=>{
      const line=t.slice(t.lastIndexOf('\n',at)+1,at);
      if(/(^|\s)\/\/|^\s*\*/.test(line)||/\bfunction\s*$/.test(line)||skip&&skip(at,t))return all;
      return `globalThis.__rcAsk(${reg(file,t,at,codesIn(args(t,at+all.length)))},${f},`;
    });
    if(o!==t)fs.writeFileSync(p,o);
  };
  const app=fs.readdirSync(path.join(to,'js')).filter(f=>f.endsWith('.js'));
  const block=t=>[t.indexOf('// ROLE CHECKS\n'),t.indexOf('// END ROLE CHECKS')];
  for(const f of app)each('js/'+f,/\b(gvHasRole|gvUserHasRole)\(/g,(at,t)=>{const [a,b]=block(t);return f==='auth.js'&&at>a&&at<b;});
  for(const d of ['functions','lib'])for(const f of fs.readdirSync(path.join(to,'netlify',d)))if(f.endsWith('.js')&&!/^role/.test(f))
    each('netlify/'+d+'/'+f,/((?:\brequire\([^)]*\)\.|\b)(?:byToken|byRecords|accountHas))\(/g);
  const rc=path.join(to,'js/roles-core.js');
  fs.writeFileSync(rc,'globalThis.__rcAsk=globalThis.__rcAsk||((id,f,...a)=>f(...a));\n'+fs.readFileSync(rc,'utf8'));
  // portal: rolHas( of the logic and the stores, and has( of the session. Not rolesGive: who may GIVE a role opens no page and is asked with every code by tests/roles-give.test.js
  const portal=(file,code)=>/^auth\/(rolesTable|rolesGive|session)\.ts$/.test(file)?code:code.replace(/\b(rolHas|(?:who\.)?session\.has)\(/g,(all,f,at)=>`globalThis.__rcAsk(${reg('hrm-portal/src/'+file,code,at,codesIn(args(code,at+all.length)))},${f},`);
  return {sites,portal};
}
async function coverage(ctx,afterRoot,withPortal){
  const to=path.join(ctx.tmp,'marked');copyTree(afterRoot,to);
  const m=mark(to),hit=new Map();let now=[];
  const ask=(id,f,...a)=>{const r=f(...a),ok=v=>{if(v)hit.set(id,new Set([...(hit.get(id)||[]),...now]));};if(r&&typeof r.then==='function')return r.then(v=>(ok(v),v));ok(r);return r;};
  const keep=globalThis.__rcAsk;globalThis.__rcAsk=ask;
  try{
    const v=await openSide(to,Object.assign({},ctx,{portal:withPortal,edit:m.portal}),'marked');
    v.app.ctx.__rcAsk=ask;
    const codes=ctx.rol.ROL_TABLE.filter(x=>x.kind!=='label').map(x=>x.code);
    for(const c of codes){
      now=[c];
      const p={login:'testa',email:'testa@groovy.op',baseRole:'worker',signup:true,codes:[c]};
      await S.appRights(v.app,ctx.asks,p);await v.server.ask(p);
      if(v.portal){P.portalRights(v.portal,{uid:'U-testa',email:p.email,claims:{role:'manager',r:[c]}});await P.portalWrites(v.portal);}
    }
    // a target who is an Owner by role
    now=['own'];await v.server.ask({login:'testa',email:'testa@groovy.op',baseRole:'worker',signup:true,codes:['own']},false,{r:['own']});
    now=['own'];await v.server.ask({login:'testa',email:'testa@groovy.op',baseRole:'worker',signup:true,codes:['opm']},false,{r:['own']});
  }finally{globalThis.__rcAsk=keep;}
  const holes=[];
  m.sites.forEach((s,i)=>{
    const seen=hit.get(i)||new Set(),miss=s.codes.filter(c=>!seen.has(c));
    if(!s.codes.length)holes.push(s.file+':'+s.line+' no role code can be read in the call');
    else if(miss.length)holes.push(s.file+':'+s.line+(miss.length===s.codes.length?' is reached by no check':' never opened for '+miss.join(', ')));
  });
  const vue=[];(function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const f=path.join(d,e.name);if(e.isDirectory())walk(f);else if(f.endsWith('.vue')&&/\bhas\('[a-z]{3}'|rolHas\(/.test(fs.readFileSync(f,'utf8')))vue.push(path.basename(f));}})(path.join(to,'hrm-portal/src'));
  vue.forEach(f=>holes.push('hrm-portal/src/**/'+f+' asks for a role in a screen: this tool reads .ts files only'));
  S.doors(afterRoot).filter(n=>!S.CALLS[n]).forEach(n=>holes.push('netlify/functions/'+n+'.js lets people in and is not in tools/roles/sides.js CALLS'));
  return {sites:m.sites.length,holes};
}

/* ── the same check on two sides ── */
async function mismatches(ctx,v){
  const codes=ctx.rol.ROL_TABLE.map(x=>x.code),got={},out=[];
  const one=(c,base)=>({login:'testa',email:'testa@groovy.op',baseRole:base,signup:base==='worker',codes:c?[c]:[]});
  const all=async c=>{
    const w=one(c,'worker'),cred={uid:'U-testa',email:w.email,claims:claimsOf(w,ctx.rol)},r={app:await S.appRights(v.app,ctx.pairAsks,w),server:await v.server.ask(w)};
    for(const f of RULES)r[f]=R.asker(v.rules[f],cred);
    if(v.portal)r.portal=Object.assign(P.portalRights(v.portal,{uid:'U-testa',email:w.email,claims:{role:'manager',r:cred.claims.r}}),await P.portalWrites(v.portal));   // the portal shows staff screens to a manager only
    return r;
  };
  const none=await all(null);for(const c of codes)got[c]=await all(c);
  const opens=(side,k)=>codes.filter(c=>{
    if(RULES.includes(side)){const d=R.differs(none[side](k),got[c][side](k));return !!d&&d.gain;}
    return got[c][side][k]===true&&none[side][k]!==true;
  });
  const dead=[];
  for(const p of S.PAIRS){
    const sides={};
    for(const [k,side] of [['app','app'],['portal','portal'],['server','server'],['rules',RULES[0]],['hrm',RULES[1]]])if(p[k]&&(side!=='portal'||v.portal)){
      if(RULES.includes(side)&&!v.rules[side].rights.has(p[k])||side==='portal'&&!(p[k] in none.portal)){dead.push(p.what+': '+p[k]+' does not exist in '+side);continue;}
      sides[side]=opens(side,p[k]);
    }
    const lists=Object.entries(sides);
    if(new Set(lists.map(x=>x[1].join())).size>1)out.push({what:p.what,wide:!!p.wide,sides,
      refused:['app','portal'].filter(s=>sides[s]).flatMap(s=>sides[s].filter(c=>lists.some(([t,l])=>!['app','portal'].includes(t)&&!l.includes(c))).map(c=>s+' shows it to '+c+', '+lists.filter(([t,l])=>!['app','portal'].includes(t)&&!l.includes(c)).map(x=>x[0]).join(', ')+' refuse'))});
  }
  // the same path in both rules files
  const twins=[];
  for(const r of v.rules[RULES[0]].rights.keys())if(v.rules[RULES[1]].rights.has(r)&&(ctx.changed[RULES[0]].includes(r)||ctx.changed[RULES[1]].includes(r))){
    const a=opens(RULES[0],r).join(' '),b=opens(RULES[1],r).join(' ');
    if(a!==b)twins.push(r+': '+RULES[0]+' ['+a+'], '+RULES[1]+' ['+b+']');
  }
  return {pairs:S.PAIRS.length,out,twins,dead};
}

/* opts: {people:[..], accounts:[..], base, after, rolesOnly, coarse, portal, extras:false = skip the coverage and mismatch parts} */
async function compare(opts){
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'roles-compare-')),hush=()=>{};
  process.on('unhandledRejection',hush);                        // page code started without a page
  try{
    const after=opts.after||ROOT,beforeRoot=path.join(tmp,'before');
    checkout(opts.base||BASE,beforeRoot);
    const table=require(path.join(ROOT,'tests/role-checks-table.js')),rol=require(path.join(after,'js/roles-core.js'));
    const ctx={tmp,rol,table,stub:require(path.join(ROOT,'tests/signup-stub.js')),portal:opts.portal!==false};
    const A=await openSide(beforeRoot,ctx,'before'),B=await openSide(after,ctx,'after');
    if(!B.portal)ctx.portal=false;
    const defs=JSON.parse(B.app.run('JSON.stringify(USER_DEFS)'));
    const who=people(rol,defs,opts.people||[],opts.accounts||[]);
    // The checks of the table, every question both versions know, the menus.
    const both=[...B.questions].filter(([n])=>A.questions.has(n));
    ctx.asks=new Map([...ctx.table.ROLE_CHECKS.map(c=>[c.check,c.check]),...both.map(([,code])=>[code,code]),...Object.entries(S.MORE),...Object.entries(S.WORDS)]);
    ctx.pairAsks=new Map(S.PAIRS.filter(p=>p.app).map(p=>[p.app,p.app]));
    ctx.changed=Object.fromEntries(RULES.map(f=>[f,R.changed(A.rules[f],B.rules[f]).rights]));
    const res={base:opts.base||BASE,notes:who.notes,portal:!!B.portal,logins:[],checks:0,compared:0,known:defs.map(d=>d.u),app:ctx.asks.size,server:Object.keys(S.CALLS).length,rules:Object.fromEntries(RULES.map(f=>[f,ctx.changed[f].length]))};
    for(const p of who.list){
      if(opts.rolesOnly&&fenced(p)){res.notes.push(p.login+': kept out by address, not by a list; not in this report');continue;}
      const before=await rights(A,ctx,Object.assign({},p,{codes:[]}));
      const now=await rights(B,ctx,p,!!opts.rolesOnly);
      const self=opts.rolesOnly?[p.login,p.email]:null;
      const c=compareSides(before,now,!!opts.coarse,self);
      if(!opts.rolesOnly)c.diffs=c.diffs.filter(d=>{
        const m=MEANT.find(x=>x.side===d.side&&x.check===d.check),n=m&&'changed on purpose: '+m.side+' '+m.check+' ('+m.why+')';
        if(m&&!res.notes.includes(n))res.notes.push(n);
        return !m;
      });
      res.checks=Math.max(res.checks,c.n);res.compared+=c.n;
      res.logins.push({login:p.login,baseRole:p.baseRole,signup:p.signup,codes:p.codes,diffs:c.diffs,errors:Object.keys(now.app).filter(k=>(k in S.MORE||ctx.table.ROLE_CHECKS.some(x=>x.check===k))&&/^error: /.test(now.app[k])).map(k=>k+' '+now.app[k])});
    }
    if(opts.extras!==false&&!opts.rolesOnly){res.coverage=await coverage(ctx,after,ctx.portal);res.mismatch=await mismatches(ctx,B);}
    res.wrong=opts.rolesOnly?0:res.logins.reduce((n,l)=>n+l.diffs.length+l.errors.length,0)+(res.coverage?res.coverage.holes.length:0)+(res.mismatch?res.mismatch.dead.length:0);
    return res;
  }finally{process.removeListener('unhandledRejection',hush);fs.rmSync(tmp,{recursive:true,force:true,maxRetries:3});}
}

function report(res,rolesOnly){
  const L=[],say=x=>L.push(x),short=s=>s.length>110?s.slice(0,107)+'...':s;
  say((rolesOnly?'ROLES ONLY: what the codes give without the old lists':'SIDE BY SIDE: the old lists before, the lists and the codes after')+'   (before = '+res.base.slice(0,12)+')');
  say(res.logins.length+' logins ('+res.logins.filter(l=>l.codes.length).length+' with a role), up to '+res.checks+' checks each, '+res.compared+' compared: app '+res.app+', server '+res.server+', rules '+Object.values(res.rules).join(' + ')+', portal '+(res.portal?'yes':'NOT COMPARED (needs node 22.13 or newer, or npm ci in hrm-portal)'));
  res.notes.forEach(n=>say('note: '+n));
  say('');
  for(const l of res.logins){
    const head=l.login+' ['+l.baseRole+(l.signup?', sign-up':'')+'] '+(l.codes.join(' ')||'no role');
    if(!l.diffs.length&&!l.errors.length){say('same   '+head);continue;}
    say((rolesOnly?'gap    ':'DIFF   ')+head+': '+l.diffs.filter(d=>d.gain).length+' gained, '+l.diffs.filter(d=>d.loss).length+' lost');
    l.errors.forEach(e=>say('         cannot be asked: '+e));
    l.diffs.forEach(d=>say('         '+(d.gain&&d.loss?'CHANGED':d.gain?'GAINED ':'LOST   ')+' '+d.side+'  '+short(d.check)+'   '+short(d.how)));
  }
  if(res.coverage){say('');say('Places that ask for a role: '+res.coverage.sites+', not proved: '+res.coverage.holes.length);res.coverage.holes.forEach(h=>say('  '+h));}
  if(res.mismatch){
    const m=res.mismatch;say('');say('The same check on several sides: '+m.pairs+' looked at, '+m.out.length+' where a role does not open the same on each');
    m.out.forEach(x=>{say('  '+x.what+(x.wide?'   (the rule covers more actions than this one)':''));Object.entries(x.sides).forEach(([s,c])=>say('      '+s+': '+(c.join(' ')||'no role')));x.refused.forEach(r=>say('      -> '+r));});
    say('  The two rules files, the same path: '+(m.twins.length?'':'no difference'));m.twins.forEach(t=>say('      '+t));m.dead.forEach(d=>say('  CANNOT BE ASKED '+d));
  }
  say('');say(rolesOnly?'A report, not a failure.':res.wrong?'NOT THE SAME: '+res.wrong+' finding(s).':'THE SAME for every login.');
  return L.join('\n');
}

async function main(argv){
  const arg=n=>{const i=argv.indexOf(n);return i<0?undefined:argv[i+1];},flag=n=>argv.includes(n);
  const file=n=>arg(n)?outsideFile(arg(n)):[];
  const res=await compare({people:file('--people'),accounts:file('--accounts'),base:arg('--base'),after:arg('--after')&&path.resolve(arg('--after')),rolesOnly:flag('--roles-only'),coarse:arg('--rules')==='coarse',portal:!flag('--no-portal')});
  console.log(report(res,flag('--roles-only')));
  return res.wrong?1:0;
}
if(require.main===module)main(process.argv.slice(2)).then(c=>process.stdout.write('',()=>process.exit(c)),e=>{console.error(String(e&&e.message||e));process.exit(2);});
module.exports={compare,report,copyTree,outsideFile,BASE};
