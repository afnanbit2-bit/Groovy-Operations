/* QC flow v1, item 1: the one role map (js/qc-flow.js) gives EXACTLY today's access results as the old lists
   (qc-dept QCD_USERS, ph-data _PH_QC_USERS / _PH_MANAGE_USERS, embellishments isQCWorker / canViewQCReport). No screen is rewired. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const {suite}=harness;
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
module.exports=async function(){
  const s=suite('qc-v1-roles');
  const FILES=['js/auth.js','js/ph-core.js','js/ph-data.js','js/qc-dept.js','js/qc-flow.js'];
  const load=(mut)=>{
    const a=harness.loadApp({files:[],globals:{currentPage:'qc-dept'}});
    for(const f of FILES){let src=read(f);if(mut&&mut[f])src=mut[f](src);vm.runInContext(src,a.ctx,{filename:f});}
    return a;
  };
  const a=load();
  // The two station logins (qcteam, packing; 1 Jan 2027) are in the old lists ONLY while the QC flow switch is on (qcv1On): the comparison for them runs with js/qc-v1-write.js loaded and QCV1_ALL=true; with the switch off they get nothing.
  const STATIONS=['qcteam','packing'];
  const loadOn=()=>{const b=load();let src=read('js/qc-v1-write.js').replace('const QCV1_ALL=false;','const QCV1_ALL=true;');vm.runInContext(src,b.ctx,{filename:'js/qc-v1-write.js'});return b;};
  const aOn=loadOn();
  const defs=JSON.parse(a.run('JSON.stringify(USER_DEFS.map(d=>({u:d.u,role:d.role})))')).concat([{u:'shahmeer',role:'worker'}]);
  // today's printing QC report lists, taken from embellishments.js itself
  const emb=read('js/embellishments.js');
  const grab=n=>{const m=emb.match(new RegExp('function '+n+'\\(\\)[^\\n]*'));if(!m)throw new Error('missing '+n);return m[0];};
  const embOf=(u,role,on)=>{
    const ctx=vm.createContext({session:{u:u,role:role},qcv1On:on?()=>true:undefined});
    vm.runInContext(['_pu','isObserver','isQCWorker','canViewQCReport'].map(grab).join('\n'),ctx);
    return vm.runInContext('({w:isQCWorker(),v:!!canViewQCReport()})',ctx);
  };
  s.section('every account: new map == old lists');
  let same=true,why='';
  for(const d of defs){
    const st=STATIONS.indexOf(d.u)>-1;
    if(st){   // switch OFF: no old list gives a station anything
      const off=JSON.parse(a.run('JSON.stringify({see:qcdCanSee("'+d.u+'"),recv:qcdCan("receive","'+d.u+'"),disp:qcdCan("disposition-record","'+d.u+'"),floor:phCanQc("'+d.u+'"),ops:phCanQcOps("'+d.u+'"),manage:phCanManage("'+d.u+'")})'));
      s.ok(d.u+': switch OFF: no department page, no receive, no disposition, not the QC floor, not ops, not a manager',Object.values(off).every(v=>v===false),JSON.stringify(off));
      const eo=embOf(d.u,d.role,false);
      s.ok(d.u+': switch OFF: not a printing QC worker and cannot view the QC report',eo.w===false&&eo.v===false);
    }
    const ax=st?aOn:a;
    const o=JSON.parse(ax.run('JSON.stringify({see:qcdCanSee("'+d.u+'"),recv:qcdCan("receive","'+d.u+'"),disp:qcdCan("disposition-record","'+d.u+'"),floor:phCanQc("'+d.u+'"),ops:phCanQcOps("'+d.u+'"),manage:phCanManage("'+d.u+'")})'));
    const n=JSON.parse(ax.run('JSON.stringify({see:qcfCanSee("'+d.u+'"),recv:qcfCanRecord("'+d.u+'"),disp:qcfCanRecord("'+d.u+'"),floor:qcfIsQcFloor("'+d.u+'"),ops:qcfIsQcOps("'+d.u+'"),manage:qcfIsManage("'+d.u+'")})'));
    // phCanManage / phCanQcOps are true for the QA account through qaCanLook only when a QA session exists; no session here
    const e=embOf(d.u,d.role,st);
    const pr=ax.run('qcfPrintingQcReport("'+d.u+'")');
    if(JSON.stringify(o)!==JSON.stringify(n)){same=false;why+=d.u+' floor-list '+JSON.stringify(o)+' vs '+JSON.stringify(n)+'; ';}
    if(e.w!==pr){same=false;why+=d.u+' printing QC worker '+e.w+' vs '+pr+'; ';}
    s.ok(d.u+': floor/ops/manage/receive identical to the old lists',JSON.stringify(o)===JSON.stringify(n),JSON.stringify(n));
    s.ok(d.u+': printing QC worker flag identical to isQCWorker',e.w===pr);
  }
  s.ok('no difference anywhere',same,why);
  s.section('roles');
  const R=u=>a.run('JSON.stringify(qcfRolesOf('+JSON.stringify(u)+'))');
  s.eq('haris checker',R('haris'),'["qc_checker"]');
  s.eq('faizan checker',R('faizan'),'["qc_checker"]');
  s.eq('shahmeer qc manager',R('shahmeer'),'["qc_manager"]');
  s.eq('mustafa ops manager',R('mustafa'),'["ops_manager"]');
  s.eq('afnan owner',R('afnan'),'["owner"]');
  s.eq('ammar owner',R('ammar'),'["owner"]');
  s.eq('claude viewer (view only)',R('claude'),'["viewer"]');
  s.eq('email form works',R('Haris@groovy.op'),'["qc_checker"]');
  s.eq('other domain is nobody',R('haris@evil.com'),'[]');
  s.eq('constructor is nobody',R('constructor'),'[]');
  s.eq('arfat is nobody',R('arfat'),'[]');
  s.ok('claude sees but cannot record/close/ask',a.run('qcfCanSee("claude")&&!qcfCanRecord("claude")&&!qcfCanAsk("claude")&&!qcfCanCloseFull("claude")'));
  s.ok('checkers record and ask but do not close',a.run('["haris","faizan"].every(u=>qcfCanRecord(u)&&qcfCanAsk(u)&&!qcfCanCloseFull(u)&&!qcfCanReset(u))'));
  s.ok('qc manager, ops manager and owners close',a.run('["shahmeer","mustafa","afnan","ammar"].every(u=>qcfCanCloseFull(u)&&qcfCanReset(u))'));
  s.eq('role of nobody is null',a.run('String(qcfRoleOf("arfat"))'),'null');
  s.section('fallback order');
  s.eq('all present -> qc_manager',a.run('qcfNextCloser(["owner","ops_manager","qc_manager"])'),'qc_manager');
  s.eq('no qc manager -> ops_manager',a.run('qcfNextCloser(["owner","ops_manager"])'),'ops_manager');
  s.eq('only owners -> owner',a.run('qcfNextCloser(["owner"])'),'owner');
  s.eq('nobody -> null',a.run('String(qcfNextCloser([]))'),'null');
  s.section('a break must fail a check');
  const b=load({'js/qc-flow.js':x=>x.replace("faizan:  Object.freeze({roles:Object.freeze(['qc_checker']),  printingQc:false})","faizan:  Object.freeze({roles:Object.freeze(['qc_checker']),  printingQc:true})")});
  s.ok('faizan printingQc flipped is caught',b.run('qcfPrintingQcReport("faizan")')!==embOf('faizan','worker').w);
  const c=load({'js/qc-flow.js':x=>x.replace("mustafa: Object.freeze({roles:Object.freeze(['ops_manager'])","mustafa: Object.freeze({roles:Object.freeze(['viewer'])")});
  s.ok('mustafa demoted is caught',c.run('qcfIsQcOps("mustafa")')!==a.run('phCanQcOps("mustafa")'));
  return s;
};
