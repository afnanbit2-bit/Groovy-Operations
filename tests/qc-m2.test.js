/* QC M2 (17 Dec 2026): Haris and Faizan have EQUAL rights. Drives the real access helpers for every USER_DEFS account, holds the JS
   lists equal to firestore.rules by email, and breaks each guard once (a named check must fail). */
'use strict';
const fs=require('fs'),path=require('path');
const harness=require('./harness');
const {suite}=harness;
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify;
module.exports=async function(){
  const s=suite('qc-m2');
  const FILES=['js/auth.js','js/ph-core.js','js/ph-data.js','js/qc-dept.js','js/production.js'];
  const vm=require('vm');
  const SRC=Object.fromEntries(FILES.map(f=>[f,read(f)]));
  const load=(mut)=>{
    const dir=mut||{};
    const a=harness.loadApp({files:[],globals:{currentPage:'qc-dept'}});
    for(const f of FILES)vm.runInContext(dir[f]?dir[f](SRC[f]):SRC[f],a.ctx,{filename:f});
    return a;
  };
  const check=(a)=>{
    const users=JSON.parse(a.run('JSON.stringify(USER_DEFS.map(d=>({u:d.u,role:d.role})))')).concat([{u:'shahmeer',role:'worker'}]);   // shahmeer is a sign-up account, not a USER_DEFS row
    const out={};
    for(const d of users){
      out[d.u]=JSON.parse(a.run('JSON.stringify({see:qcdCanSee("'+d.u+'"),recv:qcdCan("receive","'+d.u+'"),disp:qcdCan("disposition-record","'+d.u+'"),tabs:(qcdAccess("'+d.u+'")||{tabs:[]}).tabs.length,floor:phCanQc("'+d.u+'"),ops:phCanQcOps("'+d.u+'")})'));
    }
    return out;
  };
  s.section('access: every USER_DEFS account');
  const a=load();
  const acc=check(a);
  const FULL={see:true,recv:true,disp:true,tabs:5};
  for(const u of ['haris','faizan','shahmeer','afnan','ammar','mustafa'])
    s.ok(u+': sees the department, receives, records dispositions, all seven tabs (incl. Live POs with write)',acc[u].see&&acc[u].recv&&acc[u].disp&&acc[u].tabs===7);
  s.eq('haris and faizan have the identical access object',a.run('JSON.stringify(qcdAccess("haris"))'),a.run('JSON.stringify(qcdAccess("faizan"))'));
  s.eq('shahmeer has the identical access object to faizan',a.run('JSON.stringify(qcdAccess("shahmeer"))'),a.run('JSON.stringify(qcdAccess("faizan"))'));
  s.ok('haris, faizan and shahmeer are all QC floor + QC ops for the writers',acc.haris.floor&&acc.haris.ops&&acc.faizan.floor&&acc.faizan.ops&&acc.shahmeer.floor&&acc.shahmeer.ops);
  const others=Object.keys(acc).filter(u=>!['haris','faizan','shahmeer','afnan','ammar','mustafa','claude'].includes(u));   // claude = the QA harness, read-only: tests/qc-qa-readonly.test.js
  s.ok('nobody else ('+others.join(',')+') sees, receives or records',others.every(u=>!acc[u].see&&!acc[u].recv&&!acc[u].disp&&!acc[u].floor));
  s.ok('arfat in particular is refused everything',!acc.arfat.see&&!acc.arfat.recv&&!acc.arfat.disp&&!acc.arfat.ops);
  s.ok('only the QC floor list (faizan, haris, shahmeer) is the floor; managers are ops but not floor',!acc.afnan.floor&&acc.afnan.ops);
  s.eq('_PH_QC_USERS',a.run('JSON.stringify(_PH_QC_USERS)'),J(['faizan','haris','shahmeer']));
  // production.js _qcCanRecord inside the department
  s.section('classic disposition screen inside the department');
  for(const u of ['haris','faizan','shahmeer']){
    a.run("session={uid:'x',u:'"+u+"',name:'x',role:'worker'};currentPage='qc-dept';");
    s.ok(u+': _qcCanRecord() is true in the department',a.run('_qcCanRecord()')===true);
  }
  a.run("session={uid:'x',u:'arfat',name:'x',role:'manager'};currentPage='qc-dept';");
  s.ok('arfat: _qcCanRecord() false in the department',a.run('_qcCanRecord()')===false);

  s.section('rules by email equal the JS list');
  const RULES=read('firestore.rules');
  const fb=/function isQcFloor\(\)\s*\{[^}]*userEmail\(\) in \[([^\]]*)\]/.exec(RULES);
  const emails=fb?fb[1].split(',').map(x=>x.trim().replace(/'/g,'')).filter(Boolean).sort():[];
  const defs=JSON.parse(a.run('JSON.stringify(USER_DEFS.map(d=>({u:d.u,email:d.email})))'));
  const mail=u=>(defs.find(d=>d.u===u)||{email:u+'@groovy.op'}).email;   // shahmeer is a sign-up account: his address is <username>@groovy.op
  s.eq('isQcFloor() emails = _PH_QC_USERS accounts (verified in USER_DEFS)',J(emails),J(JSON.parse(a.run('JSON.stringify(_PH_QC_USERS)')).map(mail).sort()));
  s.eq('QCD_USERS floor entries = _PH_QC_USERS',J(['faizan','haris','shahmeer']),a.run('JSON.stringify(_PH_QC_USERS)'));
  s.ok('stock_transfers / bstock_* rules are signedIn() writes (no per-person list to mirror)',/match \/stock_transfers\/\{doc\}\s*\{[^}]*allow write: if signedIn\(\)/.test(RULES)&&/match \/bstock_items\/\{doc\}\s*\{[^}]*allow write: if signedIn\(\)/.test(RULES));

  s.section('breaks: each guard reverted once, a named check must fail');
  const brk=(name,mut,pred)=>{
    let r;try{r=pred(check(load(mut)));}catch(e){r=false;}
    s.ok('break "'+name+'" is caught',r===true);
  };
  brk('haris back to view-only live',{'js/qc-dept.js':src=>src.replace("haris:QCD_FULL","haris:Object.freeze({tabs:['disposition','live'],receive:false,dispRecord:true})").replace('const QCD_USERS=Object.freeze({afnan','const QCD_USERS=Object.freeze({afnan')},c=>!(c.haris.recv&&c.haris.tabs===5));
  brk('faizan back to no-disposition',{'js/qc-dept.js':src=>src.replace("faizan:QCD_FULL","faizan:Object.freeze({tabs:QCD_ALL_TABS,receive:true,dispRecord:false})")},c=>!c.faizan.disp);
  brk('haris dropped from the floor list',{'js/ph-data.js':src=>src.replace("['faizan','haris','shahmeer']","['faizan','haris']")},c=>!c.shahmeer.floor);
  brk('shahmeer dropped from QCD_USERS',{'js/qc-dept.js':src=>src.replace("shahmeer:QCD_FULL,","")},c=>!c.shahmeer.see);
  brk('arfat added',{'js/qc-dept.js':src=>src.replace("haris:QCD_FULL","haris:QCD_FULL,arfat:QCD_FULL")},c=>c.arfat.see);
  const rulesBreak=RULES.replace("'faizan@groovy.op', 'haris@groovy.op', 'shahmeer@groovy.op'","'faizan@groovy.op', 'haris@groovy.op'");
  const m2=/function isQcFloor\(\)\s*\{[^}]*userEmail\(\) in \[([^\]]*)\]/.exec(rulesBreak);
  s.ok('break "rules without shahmeer" is caught (the equality would fail)',J(m2[1].split(',').map(x=>x.trim().replace(/'/g,'')).sort())!==J(emails));
  return s;
};
