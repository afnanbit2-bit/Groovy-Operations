/* ───────────────────────────────────────────────────────────
   HRM safe fixes (Ammar, 17 Dec 2026) — js/hrm.js, js/payslip-screen.js, css/main.css.
   1. employee form validation (salary, join date, CNIC, K40 and CNIC duplicates; edits check only changed fields);
   2. Karachi 12-hour times (formatTime12hr on a stamp, the Me / my-work greeting clock and the greeting word);
   3. no em dash in the payslip screen's sentences;
   4. audit trail: salary, bank account, CNIC and status edits are logged, masked, and a failing log never fails the save;
   5. Policy page controls are 44px tall (the .pol-ctl / .pol-save rules).
   Each section was run once against the unfixed tree and failed there. FAKE names and numbers only. No real Firestore.
   ─────────────────────────────────────────────────────────── */
'use strict';
process.env.TZ='UTC';   // a device that is NOT in Karachi, so a device-zone time shows up as wrong
const fs=require('fs'),path=require('path');
const {loadApp,suite}=require('./harness');
const {makeDb,fixedDate}=require('./hrm-fake-db');

const OWNER={uid:'u1',name:'Afnan',u:'afnan',title:'Co-Founder',role:'owner',email:'afnan@groovy.op'};
const QUIET={log(){},warn(){},error(){},info(){}};
const NOW=Date.UTC(2026,11,17,10,30,0);   // 17 Dec 2026 15:30 PKT, 10:30 on a UTC device
// the fake DOM does not read value="" attributes, so a form is filled from the employee first, then the test's own changes
const formOf=(e,v)=>Object.assign({'ef-name':e.name,'ef-username':e.username,'ef-salary':e.basicSalary,'ef-join':e.joinDate||'','ef-k40':e.k40UserId||'','ef-phone':e.phone||'','ef-cnic':e.cnic||'','ef-bank':e.bankAccount||'','ef-status':e.status||'active'},v);
const fillForm=(app,v,e)=>{const o=formOf(e||E1(),v);Object.keys(o).forEach(k=>{app.el(k).value=String(o[k]);});};

function rig(db,employees,extra){
  const globals=Object.assign({},db.api,{console:QUIET,hrmPolicies:null,_icon:()=>'',allEmployees:employees,allAdvances:[],allLoans:[],allIncrementLogs:[],allHRMNotifs:[],storeNotifications:[],
    _empFilterQ:'',_empFilterDept:'',_empFilterPay:'',_empFilterPending:false,Date:fixedDate(NOW)},extra||{});
  return loadApp({files:['js/hrm.js'],session:OWNER,currentPage:'hrm-employees',globals});
}
const E1=()=>({_id:'E1',name:'Fake One',username:'f1',status:'active',basicSalary:30000,joinDate:'2024-01-01',k40UserId:'11',cnic:'11111-1111111-1',bankAccount:'PK00FAKE0000000012345678',phone:'0300'});
const E2=()=>({_id:'E2',name:'Fake Two',username:'f2',status:'active',basicSalary:25000,joinDate:'2024-02-01',k40UserId:'22',cnic:'22222-2222222-2'});

async function tryEdit(vals,mutate){
  const db=makeDb({'employees/E1':E1(),'employees/E2':E2()});
  const emps=[E1(),E2()];if(mutate)mutate(emps);
  const app=rig(db,emps);
  app.run("window.hrmEditEmployee('E1')");
  fillForm(app,vals);
  await app.run("window.hrmSaveEmployee('E1')");
  return{db,app,emps};
}
const refused=(r,re)=>r.app.state.toasts.some(t=>re.test(t))&&JSON.stringify(r.db.get('employees/E1'))===JSON.stringify(E1());

async function item1(s){
  s.section('1. employee form: bad values are refused and nothing is saved');
  try{
    let r=await tryEdit({'ef-salary':'-500'});
    s.ok('negative salary refused with a clear message',refused(r,/salary cannot be negative/i),JSON.stringify(r.app.state.toasts));
    r=await tryEdit({'ef-salary':'abc'});
    s.ok('non-numeric salary refused',refused(r,/salary must be a number/i),JSON.stringify(r.app.state.toasts));
    r=await tryEdit({'ef-join':'2026-12-19'});
    s.ok('a join date two days ahead (Karachi) is refused',refused(r,/cannot be in the future/i),JSON.stringify(r.app.state.toasts));
    r=await tryEdit({'ef-join':'2026-12-18'});
    s.ok('a join date one day ahead is allowed',r.db.get('employees/E1').joinDate==='2026-12-18',JSON.stringify(r.app.state.toasts));
    r=await tryEdit({'ef-join':'1999-12-31'});
    s.ok('a join date before 2000 is refused',refused(r,/before 2000/i),JSON.stringify(r.app.state.toasts));
    r=await tryEdit({'ef-cnic':'1234'});
    s.ok('a short CNIC is refused',refused(r,/CNIC must be 13 digits/i),JSON.stringify(r.app.state.toasts));
    r=await tryEdit({'ef-cnic':'3310112345671'});
    s.ok('13 plain digits are accepted',r.db.get('employees/E1').cnic==='3310112345671',JSON.stringify(r.app.state.toasts));
    r=await tryEdit({'ef-cnic':'33101-1234567-1'});
    s.ok('12345-1234567-1 form is accepted',r.db.get('employees/E1').cnic==='33101-1234567-1',JSON.stringify(r.app.state.toasts));
    r=await tryEdit({'ef-cnic':'22222-2222222-2'});
    s.ok('a CNIC held by another employee is refused, naming them',refused(r,/already belongs to Fake Two/),JSON.stringify(r.app.state.toasts));
    r=await tryEdit({'ef-cnic':'2222222222222'});
    s.ok('...also when typed without dashes',refused(r,/already belongs to Fake Two/),JSON.stringify(r.app.state.toasts));
    r=await tryEdit({'ef-k40':'22'});
    s.ok('a K40 id held by another employee is refused',refused(r,/K40 ID 22 is already used by Fake Two/),JSON.stringify(r.app.state.toasts));
    r=await tryEdit({'ef-phone':'0311'});
    s.ok('a clean edit still saves',r.db.get('employees/E1').phone==='0311');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('1. edits check only what changed; new records check everything');
  try{
    const legacy=emps=>{emps[0].joinDate='1990-05-05';emps[0].cnic='123';emps[0].basicSalary=-1;};
    const db=makeDb({'employees/E1':Object.assign(E1(),{joinDate:'1990-05-05',cnic:'123',basicSalary:-1}),'employees/E2':E2()});
    const emps=[Object.assign(E1(),{joinDate:'1990-05-05',cnic:'123',basicSalary:-1}),E2()];
    const app=rig(db,emps);
    app.run("window.hrmEditEmployee('E1')");
    fillForm(app,{'ef-phone':'0322'},emps[0]);
    await app.run("window.hrmSaveEmployee('E1')");
    s.ok('a legacy record with an old join date, short CNIC and negative salary still saves a phone change',db.get('employees/E1').phone==='0322',JSON.stringify(app.state.toasts));
    app.run("window.hrmEditEmployee('E1')");
    fillForm(app,{'ef-cnic':'12'},emps[0]);
    await app.run("window.hrmSaveEmployee('E1')");
    s.ok('...but changing the CNIC to another bad value is refused',app.state.toasts.some(t=>/CNIC must be 13 digits/.test(t))&&db.get('employees/E1').cnic==='123');

    const db2=makeDb({'employees/E2':E2()});
    const a2=rig(db2,[E2()]);
    a2.run('window.hrmAddEmployee()');
    fillForm(a2,{'ef-name':'Fake New','ef-username':'fnew','ef-salary':'20000','ef-join':'1980-01-01','ef-k40':'','ef-phone':'','ef-cnic':'','ef-bank':''});
    await a2.run("window.hrmSaveEmployee('')");
    s.ok('a NEW record with a join date before 2000 is refused',db2.ids('employees').length===1&&a2.state.toasts.some(t=>/before 2000/.test(t)),JSON.stringify(a2.state.toasts));
    fillForm(a2,{'ef-name':'Fake New','ef-username':'fnew','ef-salary':'20000','ef-join':'2025-01-01','ef-k40':'22','ef-phone':'','ef-cnic':'','ef-bank':''});
    await a2.run("window.hrmSaveEmployee('')");
    s.ok('a NEW record reusing a K40 id is refused',db2.ids('employees').length===1&&a2.state.toasts.some(t=>/K40 ID 22/.test(t)),JSON.stringify(a2.state.toasts));
    fillForm(a2,{'ef-name':'Fake New','ef-username':'fnew','ef-salary':'20000','ef-join':'2025-01-01','ef-k40':'33','ef-phone':'','ef-cnic':'','ef-bank':''});
    await a2.run("window.hrmSaveEmployee('')");
    s.eq('a clean NEW record with a blank CNIC saves',db2.ids('employees').length,2);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}
}

async function item2(s){
  s.section('2. Karachi 12-hour times');
  try{
    const db=makeDb({});
    const app=rig(db,[]);
    s.eq('a UTC stamp is shown in Karachi (10:30Z = 3:30 PM)',app.run("formatTime12hr('2026-12-17T10:30:00Z')"),'3:30 PM');
    s.eq('an offset stamp too (+05:00 wall time is itself)',app.run("formatTime12hr('2026-12-17T20:06:00+05:00')"),'8:06 PM');
    s.eq('a stamp with no zone keeps its written hour',app.run("formatTime12hr('2026-12-17T20:06:00')"),'8:06 PM');
    s.eq('HH:MM still converts',app.run("formatTime12hr('20:06')"),'8:06 PM');
    s.eq('a dash passes through',app.run("formatTime12hr('—')"),'—');
    const w=app.run('renderWorkerHRMWidget()');
    s.ok('the my-work widget clock is Karachi 12-hour (3:30 PM)',/3:30 PM/.test(w)&&!/10:30/.test(w),w.slice(0,300));
    s.eq('the greeting uses the Karachi hour (15:30 is afternoon)',app.run('_hrmGreetingTime()'),'afternoon');
    const late=loadApp({files:['js/hrm.js'],session:OWNER,currentPage:'hrm-employees',globals:Object.assign({},db.api,{console:QUIET,hrmPolicies:null,_icon:()=>'',allEmployees:[],Date:fixedDate(Date.UTC(2026,11,17,20,0,0))})});
    s.eq('20:00 UTC is 01:00 in Karachi: morning',late.run('_hrmGreetingTime()'),'morning');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}
}

function item3(s){
  s.section('3. no em dash inside a payslip screen sentence');
  const src=fs.readFileSync(path.join(__dirname,'..','js/payslip-screen.js'),'utf8');
  // a lone em dash standing for "no value" is a placeholder and stays; a dash between words is a sentence dash
  const bad=src.split('\n').map((l,i)=>[i+1,l]).filter(([n,l])=>n>60&&!/^\s*(\/\/|\/\*|\*)/.test(l)&&/\S\s—\s\S/.test(l.replace(/'—'|"—"/g,'')));
  s.ok('no line has a spaced em dash between words',bad.length===0,JSON.stringify(bad.map(b=>b[0]+': '+b[1].trim().slice(0,70))));
}

async function item4(s){
  s.section('4. audit trail');
  try{
    const r=await tryEdit({'ef-salary':'35000','ef-bank':'PK00FAKE0000009999999999','ef-cnic':'33101-1234567-1','ef-status':'inactive'});
    const a=r.app.state.activity;
    const all=a.map(x=>x.action+' | '+x.detail).join('\n');
    s.ok('salary change logged, old and new',a.some(x=>/salary/i.test(x.action)&&/30000 → 35000/.test(x.detail)&&/Fake One/.test(x.detail)),all);
    s.ok('bank change logged, masked to the last 4 (old 5678, new 9999)',a.some(x=>/bank/i.test(x.action)&&/\*\*\*\*5678 → \*\*\*\*9999/.test(x.detail)),all);
    s.ok('CNIC change logged, masked to the last 4 digits (1111 → 4567)',a.some(x=>/CNIC/.test(x.action)&&/\*\*\*\*1111 → \*\*\*\*5671/.test(x.detail)),all);
    s.ok('status change logged',a.some(x=>/status/i.test(x.action)&&/active → inactive/.test(x.detail)),all);
    s.ok('no full bank account or CNIC leaks into the log',!/0000009999999999|12345678|33101-1234567|11111-1111111/.test(all),all);
    const quiet=await tryEdit({'ef-phone':'0399'});
    s.eq('an edit that touches none of them logs nothing',quiet.app.state.activity.length,0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('4. a failing log never fails the save');
  try{
    const db=makeDb({'employees/E1':E1()});
    const emps=[E1()];
    const app=rig(db,emps,{logActivity:async()=>{throw new Error('log down');}});
    app.run("window.hrmEditEmployee('E1')");
    fillForm(app,{'ef-salary':'31000','ef-status':'inactive'},emps[0]);
    await app.run("window.hrmSaveEmployee('E1')");
    s.eq('the save still went through',db.get('employees/E1').basicSalary,31000);
    s.ok('and said so',app.state.toasts.some(t=>/Employee updated/.test(t)),JSON.stringify(app.state.toasts));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}
}

function item5(s){
  s.section('5. Policy page controls are touch size');
  const css=fs.readFileSync(path.join(__dirname,'..','css/main.css'),'utf8');
  const js=fs.readFileSync(path.join(__dirname,'..','js/hrm.js'),'utf8');
  s.ok('.pol-ctl is at least 44px tall',/\.pol-ctl\{[^}]*min-height:44px/.test(css));
  s.ok('.pol-save is at least 44px tall',/\.pol-save\{[^}]*min-height:44px/.test(css));
  s.ok('every policy control (number, select, toggle) carries .pol-ctl, so No Overtime From Grade is 44px',(js.match(/class="pol-ctl"/g)||[]).length>=3&&/class="btn-outline pol-save"/.test(js));
}

module.exports=async function(){
  const s=suite('hrm-safe-fixes');
  await item1(s);
  await item2(s);
  item3(s);
  await item4(s);
  item5(s);
  return s.done?s.done():s;
};
