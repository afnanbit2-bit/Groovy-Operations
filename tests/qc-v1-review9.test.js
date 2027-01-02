/* QC flow v1, outside review 9 (the switch-off differences found by the outside review). With the switch OFF nothing may differ from main for anyone.
   E1 the ask bell rings the QC manager only when the QC switch is on for his login (his login cannot act on it otherwise).
   E2 the two station logins (qcteam, packing) are in no LIST of logins while their switch is off: Users page, Team directory, Boards assign and share lists,
      the profile "Sync accounts" list, the saved-accounts sheet. The names stay reserved (USER_DEFS keeps the rows) and sign-in stays refused.
   Each section is a differential against the same code on origin/main (when the history is here) plus a mutation: the filter taken out makes the check fail. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),cp=require('child_process');
const harness=require('./harness');
const {suite}=harness;
const ROOT=path.join(__dirname,'..');
const J=JSON.stringify;
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const gitShow=(ref,f)=>{try{return cp.execFileSync('git',['show',ref+':'+f],{cwd:ROOT,encoding:'utf8',stdio:['ignore','pipe','ignore'],maxBuffer:1<<26});}catch(e){return null;}};
const REF=(()=>{for(const r of ['origin/main','7ae9298f19239cf9a742499e7752f9eadb3e2a40']){if(gitShow(r,'js/auth.js'))return r;}return null;})();

module.exports=async function(){
  const s=suite('qc-v1-review9');
  const ST=['qcteam','packing'];
  const store={getItem:()=>null,setItem(){},removeItem(){}};

  s.section('E1: the ask bell with the switch off rings the same three logins as main');
  {
    const ASK=[{id:'PO-1',flow:2,packingReceipts:[{qty:1}],qcAsk:{at:1,recv:1,want:2,readBy:[],byName:'x'}}];
    const FL=['js/auth.js','js/ph-core.js','js/ph-data.js','js/qc-dept.js','js/qc-flow.js','js/qc-v1-write.js','js/ph-write.js','js/ph-qc-write.js'];
    const load=(on,mut,session)=>{
      const a=harness.loadApp({files:[],session:session||{u:'shahmeer',name:'Shahmeer',role:'worker',uid:'u3'},globals:{currentPage:'qc-dept',STAGES:[],localStorage:store}});
      for(const f of FL){let src=read(f);if(on&&f==='js/qc-v1-write.js')src=src.replace('const QCV1_ALL=false;','const QCV1_ALL=true;');
        ((mut||{})[f]||[]).forEach(([x,y])=>{if(src.indexOf(x)<0)throw new Error('mutation target missing: '+x);src=src.split(x).join(y);});
        vm.runInContext(src,a.ctx,{filename:f});}
      return a;};
    const who=a=>J(Object.keys(JSON.parse(a.run('JSON.stringify(QCF_PEOPLE)'))).filter(u=>a.run('phQcAskBells('+J(ASK)+','+J(u)+').length')===1));
    const off=load(false);
    s.eq('switch OFF: exactly the three names of main ring (afnan, ammar, mustafa); Shahmeer does not',who(off),J(['mustafa','afnan','ammar'].sort((x,y)=>Object.keys(JSON.parse(off.run('JSON.stringify(QCF_PEOPLE)'))).indexOf(x)-Object.keys(JSON.parse(off.run('JSON.stringify(QCF_PEOPLE)'))).indexOf(y))));
    s.eq('switch OFF: phQcAskBells for Shahmeer is empty',off.run('phQcAskBells('+J(ASK)+',"shahmeer").length'),0);
    const on=load(true);
    s.eq('switch ON: Shahmeer rings as built',on.run('phQcAskBells('+J(ASK)+',"shahmeer").length'),1);
    if(REF){
      const base=harness.loadApp({files:[],session:{u:'shahmeer',name:'Shahmeer',role:'worker',uid:'u3'},globals:{currentPage:'qc-dept',STAGES:[],localStorage:store}});
      for(const f of ['js/auth.js','js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-qc-write.js'])vm.runInContext(gitShow(REF,f),base.ctx,{filename:'main:'+f});
      const people=Object.keys(JSON.parse(off.run('JSON.stringify(QCF_PEOPLE)')));
      const bad=people.filter(u=>base.run('phQcAskBells('+J(ASK)+','+J(u)+').length')!==off.run('phQcAskBells('+J(ASK)+','+J(u)+').length'));
      s.ok('switch OFF: for every login of the QC roster the bell equals main\'s ('+REF.slice(0,12)+')',bad.length===0,J(bad));
    }else console.log('  SKIP E1 differential: no git history for main');
    let caught=true;try{const m=load(false,{'js/ph-qc-write.js':[["&&qcv1On(u)===true)out.push(u)",")out.push(u)"]]});caught=m.run('phQcAskBells('+J(ASK)+',"shahmeer").length')===0;}catch(e){caught=false;}
    s.ok('MUTATION: the bell without the switch test rings Shahmeer with the switch off (so the tests above fail on it)',caught===false);
  }

  s.section('E2: no station login in any list of logins while the switch is off');
  {
    const FL=['js/auth.js','js/ph-core.js','js/ph-data.js','js/qc-flow.js','js/qc-v1-write.js','js/profile.js','js/boards.js'];
    const SESS={u:'afnan',name:'Afnan',role:'owner',uid:'u1',email:'afnan@groovy.op'};
    const mk=(on,mut,srcOf)=>{
      const a=harness.loadApp({files:[],session:SESS,globals:{currentPage:'users',userProfiles:[],STAGES:[],localStorage:store}});
      for(const f of FL){let src=srcOf?srcOf(f):read(f);if(src===null)continue;if(on&&f==='js/qc-v1-write.js')src=src.replace('const QCV1_ALL=false;','const QCV1_ALL=true;');
        ((mut||{})[f]||[]).forEach(([x,y])=>{if(src.indexOf(x)<0)throw new Error('mutation target missing in '+f+': '+x);src=src.split(x).join(y);});
        vm.runInContext(src,a.ctx,{filename:f});}
      return a;};
    const lists=a=>{
      a.ctx.__host={style:{},innerHTML:''};
      a.run("__gid=document.getElementById;document.getElementById=function(i){return i==='board-share-modal'?__host:__gid.apply(document,arguments);};_boardsCanManageShare=function(){return true;};_boardsSyncMenu=function(){};_editBoard={visibility:'private',id:'b1'};window.boardsOpenShare();document.getElementById=__gid;");
      return{
        users:a.run('_usersOldHtml()'),
        usersKit:J(a.run('JSON.stringify(_usersKitModel().rows.map(r=>r.u))')),
        team:a.run('JSON.stringify(_profileDirRows().map(r=>r.username))'),
        assign:a.run('JSON.stringify(_boardsAssignees())'),
        share:a.ctx.__host.innerHTML,
        sync:a.run("(function(){var d=typeof authLoginDefs==='function'?authLoginDefs():USER_DEFS;return JSON.stringify(d.map(function(u){return u.u;}));})()")
      };};
    const has=(l)=>Object.keys(l).filter(k=>/QC Team|Packing Team|@qcteam|@packing|"qcteam"|"packing"/.test(String(l[k])));
    const L0=lists(mk(false));
    s.eq('switch OFF: no list shows a station login (Users, Users kit rows, Team directory, Boards assign, Boards share, sync)',J(has(L0)),'[]');
    const L1=lists(mk(true));
    s.ok('switch ON: the lists show the stations as built (Users, Team directory, Boards assign)',/@qcteam/.test(L1.users)&&/qcteam/.test(L1.team)&&/QC Team/.test(L1.assign),J(has(L1)));
    if(REF){
      const Lb=lists(mk(false,null,f=>f==='js/qc-flow.js'||f==='js/qc-v1-write.js'?null:gitShow(REF,f)));
      Object.keys(L0).forEach(k=>{if(k==='sync')return;s.ok('switch OFF: the '+k+' list is byte-for-byte what main shows ('+REF.slice(0,12)+')',L0[k]===Lb[k],String(L0[k]).slice(0,80)+' | '+String(Lb[k]).slice(0,80));});
    }else console.log('  SKIP E2 differential: no git history for main');
    s.ok('the names stay RESERVED and the rows stay in USER_DEFS (a lookup by name still finds them; sign-in refused)',mk(false).run('USER_DEFS.filter(function(x){return x.u==="qcteam"||x.u==="packing"}).length===2&&authStationOff("qcteam")&&authStationOff("packing")')===true);
    const MUTS={
      'authLoginDefs':{'js/auth.js':[["return USER_DEFS.filter(function(x){return!authStationOff(x.u);});","return USER_DEFS.slice();"]]},
      'Users page rows':{'js/auth.js':[["${authLoginDefs().map(u=>`<div class=\"user-row\">","${USER_DEFS.map(u=>`<div class=\"user-row\">"]]},
      'Team directory':{'js/profile.js':[["function _profileDirRows(){\n  const defs=(typeof authLoginDefs==='function'?authLoginDefs():typeof USER_DEFS!=='undefined'?USER_DEFS:[]);","function _profileDirRows(){\n  const defs=USER_DEFS;"]]},
      'Boards assign':{'js/boards.js':[["return(typeof authLoginDefs==='function'?authLoginDefs():USER_DEFS).map(","return USER_DEFS.map("]]},
      'Boards share':{'js/boards.js':[["const list=(typeof authLoginDefs==='function'?authLoginDefs():typeof USER_DEFS!=='undefined'?USER_DEFS:[]).filter(","const list=USER_DEFS.filter("]]}
    };
    for(const n of Object.keys(MUTS)){let m;try{m=has(lists(mk(false,MUTS[n])));}catch(e){m=['threw '+e.message];}
      s.ok('MUTATION '+n+': with that filter taken out a station shows while the switch is off (the check above would fail)',m.length>0,J(m));}
  }
  return s;
};
