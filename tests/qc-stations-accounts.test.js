/* QC flow v1: the two STATION logins (qcteam, packing; 1 Jan 2027) as rows in the code, and what they change.
   1. every mirror of the login rows agrees (js/auth.js USER_DEFS, hrm-portal userDefs.ts, netlify/lib/hrm-userdefs.mjs, legacy-logins.js, RESERVED_USERNAMES, qc-flow QCF_PEOPLE, the qc-pin roster stations);
   2. with the switch OFF the lists are byte-for-byte what they were (the constant lines are pinned as text) and the stations get nothing: no QC page, no floor, no printing QC report, sign-in refused (authStationOff);
   3. with the switch ON they get exactly the planned rights: qcteam = floor + QC Department + printing QC report; packing = floor + QC Department, NOT the printing QC report. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const {suite}=harness;
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify;
module.exports=async function(){
  const s=suite('qc-stations-accounts');
  const ST=['qcteam','packing'];
  const defsOf=src=>{const a=src.search(/^const USER_DEFS=\[/m),b=src.indexOf('\n];',a);return new Function(src.slice(a,b)+'\n];return USER_DEFS;')();};

  s.section('the rows and every mirror agree');
  const defs=defsOf(read('js/auth.js'));
  const row=u=>defs.find(d=>d.u===u);
  s.eq('qcteam row: QC Team, worker, stage qc, no PO, no fabric',J(['qcteam@groovy.op','QC Team','worker',['qc'],false,false]),J([row('qcteam').email,row('qcteam').name,row('qcteam').role,row('qcteam').stages,row('qcteam').canPO,row('qcteam').canFabric]));
  s.eq('packing row: Packing Team, role packing, no stages, no PO, no fabric',J(['packing@groovy.op','Packing Team','packing',[],false,false]),J([row('packing').email,row('packing').name,row('packing').role,row('packing').stages,row('packing').canPO,row('packing').canFabric]));
  const ts=read('hrm-portal/src/auth/userDefs.ts');
  const hrm=read('netlify/lib/hrm-userdefs.mjs');
  for(const u of ST){
    const d=row(u);
    s.ok(u+': hrm-portal/src/auth/userDefs.ts has the same row (u, email, name, role, title)',ts.includes('{ u: '+J(u)+', email: '+J(d.email)+', name: '+J(d.name)+', role: '+J(d.role)+', title: '+J(d.title)+' },'));
    s.ok(u+': netlify/lib/hrm-userdefs.mjs has the same email and role',hrm.includes('{ email: '+J(d.email)+', role: '+J(d.role)+' },'));
    s.ok(u+': netlify/lib/legacy-logins.js lists it',require('../netlify/lib/legacy-logins').isLegacyLoginUsername(u));
    s.ok(u+': nobody can sign up under it (RESERVED_USERNAMES)',/RESERVED_USERNAMES = \[[^\]]*'qcteam', 'packing'/.test(read('netlify/lib/signup-core.js'))||false);
  }
  const sc=require('../netlify/lib/signup-core');
  const reserved=typeof sc.usernameError==='function'?ST.map(u=>sc.usernameError(u)):null;
  s.ok('signup-core refuses both names as a new username',!reserved||reserved.every(e=>!!e),J(reserved));
  const flow=harness.loadApp({files:['js/qc-flow.js'],globals:{}});
  s.eq('qc-flow QCF_PEOPLE: qcteam is a QC station on the printing QC report list, packing a packing station not on it',flow.run('JSON.stringify([qcfRolesOf("qcteam"),qcfPrintingQcReport("qcteam"),qcfRolesOf("packing"),qcfPrintingQcReport("packing")])'),J([['qc_station'],true,['packing_station'],false]));
  const core=require('../netlify/lib/qc-pin-core');
  s.ok('the PIN roster only names the two stations (and the personal logins of the transition) as where people stamp',Object.values(core.ROSTER).every(p=>p.stations.every(x=>ST.concat(['shahmeer','haris','faizan']).indexOf(x)>-1)));

  s.section('switch OFF: the constant lines are byte-for-byte what they were, and the stations get nothing');
  const ph=read('js/ph-data.js'),qd=read('js/qc-dept.js'),em=read('js/embellishments.js');
  s.ok("_PH_QC_USERS is exactly ['faizan','haris','shahmeer']",ph.includes("const _PH_QC_USERS=Object.freeze(['faizan','haris','shahmeer']);"));
  s.ok('QCD_USERS is exactly the seven old entries',qd.includes("const QCD_USERS=Object.freeze({afnan:QCD_FULL,ammar:QCD_FULL,mustafa:QCD_FULL,faizan:QCD_FULL,haris:QCD_FULL,shahmeer:QCD_FULL,claude:QCD_VIEW});"));
  s.ok("canViewQCReport is exactly as before",em.includes("function canViewQCReport(){     return session&&(isObserver()||isQCWorker()||session.u==='haris'); }"));
  s.ok('the station additions are separate constants (read only through qcv1On)',ph.includes("const _PH_QC_STATION_USERS=Object.freeze(['qcteam','packing']);")&&qd.includes('const QCD_STATION_USERS=Object.freeze({qcteam:QCD_FULL,packing:QCD_FULL});'));

  const FILES=['js/auth.js','js/ph-core.js','js/ph-data.js','js/qc-dept.js','js/qc-flow.js','js/qc-v1-write.js'];
  const load=(on,mut)=>{
    const a=harness.loadApp({files:[],globals:{currentPage:'qc-dept',localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    for(const f of FILES){let src=read(f);if(mut&&mut[f])src=mut[f](src);if(on&&f==='js/qc-v1-write.js')src=src.replace('const QCV1_ALL=false;','const QCV1_ALL=true;');vm.runInContext(src,a.ctx,{filename:f});}
    return a;
  };
  const grab=n=>{const m=em.match(new RegExp('function '+n+'\\(\\)[^\\n]*'));if(!m)throw new Error('missing '+n);return m[0];};
  const emb=(u,role,on)=>{const ctx=vm.createContext({session:{u,role},qcv1On:on?()=>true:undefined});vm.runInContext(['_pu','isObserver','isQCWorker','canViewQCReport'].map(grab).join('\n'),ctx);return JSON.parse(vm.runInContext('JSON.stringify({worker:isQCWorker(),report:!!canViewQCReport()})',ctx));};
  const TABS=['live','barcode','bstock','disposition','older'];
  const gates=(a,u)=>JSON.parse(a.run('JSON.stringify({see:qcdCanSee('+J(u)+'),tabs:'+J(TABS)+'.map(t=>qcdCan("tab:"+t,'+J(u)+')),recv:qcdCan("receive",'+J(u)+'),disp:qcdCan("disposition-record",'+J(u)+'),floor:phCanQc('+J(u)+'),ops:phCanQcOps('+J(u)+'),manage:phCanManage('+J(u)+'),off:authStationOff('+J(u)+')})'));
  const off=load(false),on=load(true);
  for(const u of ST){
    const g=gates(off,u),e=emb(u,row(u).role,false);
    s.ok(u+' OFF: no QC Department (page and every tab), no receive, no disposition, not the floor, not ops, not a manager',g.see===false&&g.tabs.every(x=>x===false)&&!g.recv&&!g.disp&&!g.floor&&!g.ops&&!g.manage,J(g));
    s.ok(u+' OFF: sign-in is refused (authStationOff) and it is not a printing QC worker and cannot view the QC report',g.off===true&&e.worker===false&&e.report===false);
  }
  s.ok('OFF: every old person has exactly today\'s rights (haris, faizan, shahmeer floor + department; afnan, ammar, mustafa department + ops; arfat nothing)',
    ['haris','faizan','shahmeer'].every(u=>{const g=gates(off,u);return g.see&&g.floor&&g.recv&&!g.off;})&&['afnan','ammar','mustafa'].every(u=>{const g=gates(off,u);return g.see&&g.ops&&!g.off;})&&!gates(off,'arfat').see&&!gates(off,'arfat').floor);
  s.ok('OFF: authStationOff is false for everybody who is not a station',defs.filter(d=>ST.indexOf(d.u)<0).every(d=>off.run('authStationOff('+J(d.u)+')')===false));
  s.ok('OFF: a restore of a kept session of a station is refused, of faizan is not',off.run('_authRestoreDecision({email:"qcteam@groovy.op"},"qcteam","1",null).allow')===false&&off.run('_authRestoreDecision({email:"packing@groovy.op"},"packing","1",null).def')===null&&off.run('_authRestoreDecision({email:"faizan@groovy.op"},"faizan","1",null).allow')===true);

  s.section('switch ON: the planned rights, exactly');
  for(const u of ST){
    const g=gates(on,u);
    s.ok(u+' ON: the QC Department opens (page and all five tabs), receive and disposition, the QC floor and ops; never a manager; sign-in allowed',g.see===true&&g.tabs.every(x=>x===true)&&g.recv&&g.disp&&g.floor&&g.ops&&!g.manage&&g.off===false,J(g));
  }
  const eq=emb('qcteam','worker',true),ep=emb('packing','packing',true);
  s.ok('qcteam ON: a printing QC worker and views the printing QC report',eq.worker===true&&eq.report===true);
  s.ok('packing ON: NOT a printing QC worker and cannot view the printing QC report',ep.worker===false&&ep.report===false);
  s.ok('ON: haris, shahmeer still the printing QC workers; faizan is not',emb('haris','worker',true).worker&&emb('shahmeer','worker',true).worker&&!emb('faizan','packing',true).worker);
  s.ok('ON: a station is matched by exact login only ("constructor", "QCTEAM ", "qcteam2" are nobody)',['constructor','qcteam2','xqcteam'].every(u=>gates(on,u).see===false&&gates(on,u).floor===false));

  s.section('breaks: each guard reverted once, a named check fails');
  {
    const brk=(name,f,from,to,check)=>{const src=read(f);if(src.indexOf(from)<0){s.ok('BREAK target found: '+name,false);return;}let failed=false;try{const a=load(false,{[f]:x=>x.replace(from,to)});failed=!check(a);}catch(e){failed=true;}s.ok('break "'+name+'" is caught',failed);};
    brk('phCanQc gives stations the floor without the switch','js/ph-data.js',"&&typeof qcv1On==='function'&&qcv1On(w)===true);}","&&true);}",a=>gates(a,'qcteam').floor===false);
    brk('qcdAccess gives stations the department without the switch','js/qc-dept.js',"&&typeof qcv1On==='function'&&qcv1On(w)===true?QCD_STATION_USERS[w]:null;","?QCD_STATION_USERS[w]:null;",a=>gates(a,'packing').see===false);
    brk('authStationOff always false','js/auth.js',"&&!(typeof qcv1On==='function'&&qcv1On(String(u))===true);}","&&false;}",a=>a.run('authStationOff("qcteam")')===true);
    brk('the restore decision lets a station back in','js/auth.js',"if(!def||authStationOff(def.u))return{def:null,allow:false,cold:false};","if(!def)return{def:null,allow:false,cold:false};",a=>a.run('_authRestoreDecision({email:"qcteam@groovy.op"},"qcteam","1",null).allow')===false);
    s.ok('break "isQCWorker lets qcteam in without the switch" is caught',(()=>{const bad=em.replace("&&typeof qcv1On==='function'&&qcv1On('qcteam')===true","");if(bad===em)return false;const ctx=vm.createContext({session:{u:'qcteam',role:'worker'}});vm.runInContext(['_pu','isObserver','isQCWorker'].map(n=>bad.match(new RegExp('function '+n+'\\(\\)[^\\n]*'))[0]).join('\n'),ctx);return vm.runInContext('isQCWorker()',ctx)===true;})());
  }
  return s;
};
