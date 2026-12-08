/* ───────────────────────────────────────────────────────────
   Staff directory (Phase A, Dec 2026): js/staff-directory.js, and the way js/hrm.js feeds it.
   What this drives: the REAL js/staff-directory.js (and, for the save / deactivate / delete hooks, the real js/hrm.js) over the
   in-memory Firestore of tests/hrm-fake-db.js: real batches, an all-or-nothing commit, and a local copy of the `staff_directory`
   RULE (sdMirrors in firestore.rules): a write must be exactly the eight fields, a true copy of the employee record, signed by
   the writer. So a builder that drifted from the rule fails here, not on the Console. All people and ids are FAKE (public repo).

   Held here (each guard was reverted once in a scratch copy and a named assertion watched failing; see the Phase A report):
     · the builder: exactly eight fields, never salary / ID / bank / phone / address / notes / username / K40 / balances, grade =
       the stored paygrade copied as-is, active from status, an inactive person keeps an entry with active:false
     · sdSync / sdRemove never throw or reject, return {ok,code,error}, add the id to sdStale on failure; a refused directory
       write leaves the employee save untouched
     · the rebuild: dry run writes nothing; apply writes ACTIVE people only (the inactive copies never enter), fixes drift, removes
       orphans, in small batches that stop at the first refused one; refuses on a failed read or an answer from the cache; owners only
   Not proven: real Firestore / SDK behaviour (the access-call limit on a batched write), a real screen. ─────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const {loadApp,suite,ROOT}=require('./harness');
const {makeDb,fixedDate,hrmAllow,clone,DENIED}=require('./hrm-fake-db');

const NOW=Date.UTC(2026,11,10,8,0,0);
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const OWNER2={uid:'u2',name:'Owner Two',u:'ammar',role:'owner',email:'ammar@groovy.op'};
const MUSTAFA={uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'};
const ARFAT={uid:'u5',name:'Manager Two',u:'arfat',role:'manager',email:'arfat@groovy.op'};
const WORKER={uid:'u4',name:'Worker One',u:'zed',role:'worker',email:'zed@groovy.op'};
const POLICY={workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3};
const tick=()=>new Promise(r=>setImmediate(r));
const settle=async()=>{for(let i=0;i<6;i++)await tick();};

// An employee with EVERYTHING a real record holds, including every field the directory must never copy.
const EMP=(id,x)=>Object.assign({_id:id,id,name:'Employee '+id.toUpperCase(),username:'user-'+id,designation:'Tester',department:'Ops',paygrade:'P1',
  basicSalary:91234,joinDate:'2026-01-01',k40UserId:'777'+id,shiftStart:'09:00',shiftEnd:'17:00',phone:'0300-SECRET-PHONE',cnic:'00000-SECRET-CNIC-0',
  bankAccount:'SECRET-BANK-ACCT',address:'SECRET ADDRESS',notes:'SECRET NOTES',status:'active',payCycle:'monthly',advanceBalance:5551,loanBalance:6662,
  loanMonthlyDeduction:777,purchasingDeduction:888},x||{});
const SECRETS=['SECRET-PHONE','SECRET-CNIC','SECRET-BANK','SECRET ADDRESS','SECRET NOTES','91234','5551','6662','user-','777'];
const strip=x=>{const c=clone(x);delete c._id;return c;};

// A local copy of the `staff_directory` rule's content check (firestore.rules, sdMirrors + the write gate), so a write is judged the way
// the Console would judge it: against the employee document as it is in the database right now.
function ruleVerdict(db,user,op,p,d){
  const m=/^staff_directory\/(.+)$/.exec(p);
  if(!m)return true;
  const id=m[1];
  const ownerU=['afnan','ammar'].indexOf(user)>=0,om=ownerU||['mustafa','arfat'].indexOf(user)>=0;
  if(op==='delete')return ownerU&&!db.get('employees/'+id);
  if(!om||!/^[A-Za-z0-9_-]{1,64}$/.test(id))return false;
  const e=db.get('employees/'+id);if(!e)return false;
  const g=(k,def)=>Object.prototype.hasOwnProperty.call(e,k)?e[k]:def;
  const F=['employeeId','name','department','designation','grade','active','updatedAt','updatedBy'];
  const keys=Object.keys(d||{});
  return keys.length===F.length&&F.every(k=>keys.indexOf(k)>=0)&&d.employeeId===id&&d.name===g('name','')&&d.department===g('department','')
    &&d.designation===g('designation','')&&d.grade===g('paygrade','')&&d.active===(g('status','active')!=='inactive')
    &&Number.isInteger(d.updatedAt)&&d.updatedBy===user;
}

/* A fresh app. o.employees seed BOTH the database and the page's memory; o.entries seed the directory; o.hrm loads js/hrm.js too;
   o.deny = ['staff_directory/'] refuses writes under those prefixes; o.noRules skips the local rule copy. */
function mkApp(o){
  o=o||{};
  const emps=clone(o.employees||[]);
  const seed={};
  emps.forEach(e=>{seed['employees/'+e._id]=strip(e);});
  Object.keys(o.entries||{}).forEach(id=>{seed['staff_directory/'+id]=clone(o.entries[id]);});
  const base=hrmAllow(()=>app.ctx.session.u);
  const deny=o.deny||[];
  const db=makeDb(seed,{allow:(op,p)=>deny.some(d=>p.indexOf(d)===0)?false:base(op,p)});
  const user=()=>app.ctx.session.u;
  const judge=(op,p,d)=>{if(!o.noRules&&!ruleVerdict(db,user(),op,p,d))throw new Error(DENIED);};
  const api=Object.assign({},db.api,{
    setDoc:async(r,d)=>{judge('set',r.path,d);return db.api.setDoc(r,d);},
    deleteDoc:async r=>{judge('delete',r.path);return db.api.deleteDoc(r);},
    writeBatch:()=>{
      const b=db.api.writeBatch(),buf=[];
      const w={
        set(r,d){buf.push(['set',r.path,d]);b.set(r,d);return w;},
        update(r,d){b.update(r,d);return w;},
        delete(r){buf.push(['delete',r.path]);b.delete(r);return w;},
        async commit(){buf.forEach(x=>judge(x[0],x[1],x[2]));return b.commit();}
      };
      return w;
    }
  });
  const globals=Object.assign({},api,{
    Date:fixedDate(o.now||NOW),console:{log(){},warn(){},error(){},info(){}},
    hrmPolicies:POLICY,allEmployees:emps,allPayrollRuns:[],allPayslips:[],allLoans:[],allAdvances:[],allIncrementLogs:[],
    monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,_payrollComputed:null,_payslipViewingId:null,_payrollMonth:'2026-12',
    hrmS4DataLoaded:true,_loanFilter:'all',_advTab:'all',_icon:()=>'',auth:{currentUser:null},
    prompt:()=>'DELETE'
  },o.globals||{});
  const files=(o.hrm?['js/hrm.js']:[]).concat(['js/staff-directory.js']);
  const app=loadApp({files,session:o.session||OWNER,currentPage:o.page||'hrm-payroll',globals});
  if(o.session===null)app.ctx.session=null;
  // functions AND top-level consts of the script (a const is not a property of the context): evaluate the name inside it
  const x={app,db,F:app.ctx,w:n=>app.ctx.window[n],run:c=>app.run(c),sd:n=>app.run(n)};
  x.dirWrites=()=>db.log.plain.concat(db.log.writes).filter(w=>w.path&&w.path.indexOf('staff_directory/')===0);
  x.reads=0;
  return x;
}
const lastToast=x=>x.app.state.toasts[x.app.state.toasts.length-1]||'';
const dirIds=x=>x.db.ids('staff_directory');

module.exports=async function(){
  const s=suite('staff-directory');
  const SD=mkApp();const F=SD.F;

  // ═════════════════════════ 1. THE BUILDER ═════════════════════════
  s.section('sdEntryFor: exactly the eight fields, a copy of the record and nothing else');
  try{
    const e=EMP('e1');
    const ent=F.sdEntryFor('e1',e,'afnan',NOW);
    s.eq('the keys are the eight fields, in order',Object.keys(ent).join(),'employeeId,name,department,designation,grade,active,updatedAt,updatedBy');
    s.eq('SD_FIELDS is that same list',SD.sd('SD_FIELDS').join(),Object.keys(ent).join());
    const text=JSON.stringify(ent);
    s.ok('no salary, ID number, bank, phone, address, notes, username, K40 id or balance anywhere in the entry (hostile record)',SECRETS.every(t=>text.indexOf(t)<0),text);
    s.ok('values: id, name, department, designation, grade, active, stamp',ent.employeeId==='e1'&&ent.name==='Employee E1'&&ent.department==='Ops'&&ent.designation==='Tester'&&ent.grade==='P1'&&ent.active===true&&ent.updatedAt===NOW&&ent.updatedBy==='afnan');
    s.eq('grade is the stored paygrade AS-IS (no trim, no case change)',F.sdEntryFor('e1',EMP('e1',{paygrade:' p2 '}),'afnan',NOW).grade,' p2 ');
    s.eq('a name is not trimmed either (the rule compares the raw value)',F.sdEntryFor('e1',EMP('e1',{name:'  Employee X '}),'afnan',NOW).name,'  Employee X ');
    s.eq('status inactive -> active:false',F.sdEntryFor('e1',EMP('e1',{status:'inactive'}),'afnan',NOW).active,false);
    s.eq('no status field -> active',F.sdEntryFor('e1',{name:'x'},'afnan',NOW).active,true);
    s.eq('any other status text -> active (only the exact word inactive deactivates, as the rule computes it)',F.sdEntryFor('e1',EMP('e1',{status:'INACTIVE'}),'afnan',NOW).active,true);
    const blank=F.sdEntryFor('e2',{name:null,department:undefined,designation:7,paygrade:null},'afnan',NOW);
    s.ok('null / missing / numeric fields become text, never "null" or "undefined"',blank.name===''&&blank.department===''&&blank.designation==='7'&&blank.grade==='');
    s.ok('a missing record does not throw and gives an empty copy',F.sdEntryFor('e3',null,'afnan',NOW).name===''&&F.sdEntryFor('e3',undefined,'afnan',NOW).active===true);
    s.ok('updatedAt is a whole number even from a fractional clock',Number.isInteger(F.sdEntryFor('e1',e,'afnan',1234.9).updatedAt));
    s.eq('updatedBy defaults to the signed-in username',F.sdEntryFor('e1',e).updatedBy,'afnan');
    const hostile=Object.assign(EMP('e4'),{'__proto__x':1,toString:'x',constructor:'y'});
    s.eq('a hostile record still gives the eight keys',Object.keys(F.sdEntryFor('e4',hostile,'afnan',NOW)).length,8);
    s.eq('sdMirrorProblem: a normal record is fine',F.sdMirrorProblem(e),'');
    s.eq('sdMirrorProblem: missing fields are fine (they read as empty)',F.sdMirrorProblem({}),'');
    s.eq('sdMirrorProblem: a numeric name is named',F.sdMirrorProblem({name:5}),'name');
    s.eq('sdMirrorProblem: a null paygrade is named (the rule would refuse null == "")',F.sdMirrorProblem({paygrade:null}),'paygrade');
  }catch(err){s.ok('section ran without throwing',false,String(err&&err.stack||err));}

  s.section('the rule and the builder agree (firestore.rules read, not run)');
  try{
    const rules=fs.readFileSync(path.join(ROOT,'firestore.rules'),'utf8');
    const m=/function sdMirrors\(id\)\s*\{([\s\S]*?)\n\s{4}\}/.exec(rules);
    s.ok('the rules file has sdMirrors',!!m);
    if(m){
      const only=/hasOnly\(\[([^\]]*)\]\)/.exec(m[1]),all=/hasAll\(\[([^\]]*)\]\)/.exec(m[1]);
      const list=t=>t.split(',').map(x=>x.trim().replace(/'/g,''));
      s.eq('hasOnly = SD_FIELDS',only&&list(only[1]).join(),SD.sd('SD_FIELDS').join());
      s.eq('hasAll = SD_FIELDS',all&&list(all[1]).join(),SD.sd('SD_FIELDS').join());
      s.ok('grade is compared with the stored paygrade',/d\.grade == e\.get\('paygrade', ''\)/.test(m[1]));
      s.ok('active is "status is not inactive"',/d\.active == \(e\.get\('status', 'active'\) != 'inactive'\)/.test(m[1]));
    }
    s.ok('the rule block exists and is not readable by managers',/match \/staff_directory\/\{empId\}\s*\{[\s\S]*?allow read: if isQaRead\(\) \|\| isOwner\(\)/.test(rules));
    // the local rule copy accepts what the builder makes, and refuses a doctored copy (so the later checks mean something)
    const t=mkApp({employees:[EMP('e1')]});
    s.ok('local rule copy: the builder\'s entry for an owner passes',ruleVerdict(t.db,'afnan','set','staff_directory/e1',t.F.sdEntryFor('e1',EMP('e1'),'afnan',NOW)));
    s.ok('...a manager passes too',ruleVerdict(t.db,'mustafa','set','staff_directory/e1',t.F.sdEntryFor('e1',EMP('e1'),'mustafa',NOW)));
    s.ok('...an extra salary field is refused',!ruleVerdict(t.db,'afnan','set','staff_directory/e1',Object.assign(t.F.sdEntryFor('e1',EMP('e1'),'afnan',NOW),{basicSalary:1})));
    s.ok('...a stamp by someone else is refused',!ruleVerdict(t.db,'afnan','set','staff_directory/e1',t.F.sdEntryFor('e1',EMP('e1'),'ammar',NOW)));
  }catch(err){s.ok('section ran without throwing',false,String(err&&err.stack||err));}

  // ═════════════════════════ 2. sdSync ═════════════════════════
  s.section('sdSync: one full-replace write after the employee write');
  try{
    const x=mkApp({employees:[EMP('e1'),EMP('e2',{status:'inactive'})]});
    const r=await x.sd('sdSync')('e1',EMP('e1'));
    s.ok('an active employee: ok',r.ok===true,JSON.stringify(r));
    const d=x.db.get('staff_directory/e1');
    s.ok('the entry is the eight fields, signed by the signed-in person, active',!!d&&Object.keys(d).length===8&&d.updatedBy==='afnan'&&d.active===true&&d.updatedAt===NOW&&d.name==='Employee E1');
    s.eq('exactly one write, to staff_directory/e1',x.dirWrites().length,1);
    s.ok('nothing in the entry the owner must not see',SECRETS.every(t=>JSON.stringify(d).indexOf(t)<0));
    const r2=await x.sd('sdSync')('e2',EMP('e2',{status:'inactive'}));
    s.ok('an inactive employee still gets an entry, with active:false',r2.ok&&x.db.get('staff_directory/e2').active===false);
    x.db.put('employees/e2',strip(EMP('e2',{status:'active'})));     // the employee write comes first, as in the app
    const r3=await x.sd('sdSync')('e2',EMP('e2',{status:'active'}));
    s.ok('reactivating flips it back (same document, replaced)',r3.ok&&x.db.get('staff_directory/e2').active===true&&dirIds(x).length===2);
    x.db.put('employees/e1',strip(EMP('e1',{paygrade:'P4'})));
    const rg=await x.sd('sdSync')('e1',EMP('e1',{paygrade:'P4'}));
    s.ok('a regrade is picked up (Phase C must call sdSync)',rg.ok&&x.db.get('staff_directory/e1').grade==='P4');
    const m=mkApp({employees:[EMP('e1')],session:MUSTAFA});
    s.ok('a manager can sync (the rule allows owners and managers)',(await m.sd('sdSync')('e1',EMP('e1'))).ok===true&&m.db.get('staff_directory/e1').updatedBy==='mustafa');
    const w=mkApp({employees:[EMP('e1')],session:WORKER});
    const rw=await w.sd('sdSync')('e1',EMP('e1'));
    s.ok('a worker\'s sync is refused by the rule: not ok, no throw, nothing written',rw.ok===false&&w.db.get('staff_directory/e1')===undefined,JSON.stringify(rw));
  }catch(err){s.ok('section ran without throwing',false,String(err&&err.stack||err));}

  s.section('sdSync: a refused or broken write never throws, never rejects, and is remembered');
  try{
    const x=mkApp({employees:[EMP('e1')],deny:['staff_directory/']});
    let threw=false,r;
    try{r=await x.sd('sdSync')('e1',EMP('e1'));}catch(e){threw=true;}
    s.ok('a refused write resolves',!threw&&!!r);
    s.ok('...{ok:false, code:write-failed, error: the refusal text}',r.ok===false&&r.code==='write-failed'&&/permissions/i.test(r.error),JSON.stringify(r));
    s.ok('...the id is in sdStale and counted',x.run("sdStale.has('e1')")&&x.sd('sdStaleCount')()===1);
    s.eq('...nothing was written',x.db.get('staff_directory/e1'),undefined);
    const y=mkApp({employees:[EMP('e1')],globals:{doc:()=>{throw new Error('boom');}}});
    const ry=await y.sd('sdSync')('e1',EMP('e1'));
    s.ok('a synchronous throw inside the call is caught too',ry.ok===false&&/boom/.test(ry.error),JSON.stringify(ry));
    const z=mkApp({employees:[EMP('e1')],globals:{setDoc:async()=>{const e=new Error('x'.repeat(500));throw e;}}});
    s.ok('an error message is clipped',(await z.sd('sdSync')('e1',EMP('e1'))).error.length<=200);
    // a later success clears the stale mark
    const q=mkApp({employees:[EMP('e1')]});
    q.run("sdStale.add('e1')");
    await q.sd('sdSync')('e1',EMP('e1'));
    s.ok('a successful sync takes the id out of sdStale',!q.run("sdStale.has('e1')"));
    // invalid ids and records
    const v=mkApp({employees:[EMP('e1')]});
    for(const bad of['','a/b','x'.repeat(65),null,undefined,42,'a b','../x']){
      const rb=await v.sd('sdSync')(bad,EMP('e1'));
      s.ok('id '+JSON.stringify(bad)+' is refused as invalid with no write',rb.ok===false&&rb.code==='invalid'&&v.dirWrites().length===0,JSON.stringify(rb));
    }
    s.ok('an unknown id with no record is invalid',(await v.sd('sdSync')('nope')).code==='invalid');
    const lk=await v.sd('sdSync')('e1');
    s.ok('a record omitted is looked up in allEmployees',lk.ok&&v.db.get('staff_directory/e1').name==='Employee E1');
    const ns=await v.sd('sdSync')('e1',EMP('e1',{name:55}));
    s.ok('a non-text stored name cannot be mirrored: refused before any write, named, remembered',ns.ok===false&&ns.code==='nonstring'&&/name/.test(ns.error)&&v.run("sdStale.has('e1')")&&v.dirWrites().length===1,JSON.stringify(ns));
    const nos=mkApp({employees:[EMP('e1')],session:null});
    const rn=await nos.sd('sdSync')('e1',EMP('e1'));
    s.ok('no session: forbidden, no write',rn.ok===false&&rn.code==='forbidden'&&nos.dirWrites().length===0,JSON.stringify(rn));
  }catch(err){s.ok('section ran without throwing',false,String(err&&err.stack||err));}

  // ═════════════════════════ 3. sdRemove ═════════════════════════
  s.section('sdRemove: delete the entry once the employee is gone');
  try{
    const ent=SD.F.sdEntryFor('e9',EMP('e9'),'afnan',NOW);
    const x=mkApp({entries:{e9:ent}});   // no employee document e9: the rule allows the owner's delete
    const r=await x.sd('sdRemove')('e9');
    s.ok('removed',r.ok===true&&x.db.get('staff_directory/e9')===undefined,JSON.stringify(r));
    s.ok('removing an entry that does not exist is fine',(await x.sd('sdRemove')('e9')).ok===true);
    const y=mkApp({employees:[EMP('e1')],entries:{e1:F.sdEntryFor('e1',EMP('e1'),'afnan',NOW)}});
    const ry=await y.sd('sdRemove')('e1');
    s.ok('while the employee still exists the rule refuses: not ok, no throw, id in sdStale, entry kept',ry.ok===false&&ry.code==='delete-failed'&&y.run("sdStale.has('e1')")&&!!y.db.get('staff_directory/e1'),JSON.stringify(ry));
    s.ok('an invalid id is refused without a call',(await x.sd('sdRemove')('a/b')).code==='invalid'&&(await x.sd('sdRemove')(null)).code==='invalid');
    const w=mkApp({entries:{e9:ent},session:MUSTAFA});
    s.ok('a manager cannot delete (owner-only in the rules): not ok',(await w.sd('sdRemove')('e9')).ok===false&&!!w.db.get('staff_directory/e9'));
    const nos=mkApp({entries:{e9:ent},session:null});
    s.eq('no session: forbidden',(await nos.sd('sdRemove')('e9')).code,'forbidden');
  }catch(err){s.ok('section ran without throwing',false,String(err&&err.stack||err));}

  // ═════════════════════════ 4. THE HOOKS IN js/hrm.js ═════════════════════════
  s.section('hrmSaveEmployee: the directory follows the employee write; a refused directory write never fails the save');
  try{
    const fill=(x,e,over)=>{const v=Object.assign({'ef-name':e.name,'ef-username':e.username,'ef-designation':e.designation||'T','ef-department':e.department||'Ops','ef-paygrade':e.paygrade||'P1','ef-salary':String(e.basicSalary||1000),'ef-join':'','ef-k40':'','ef-shift-start':'','ef-shift-end':'','ef-phone':'','ef-cnic':'','ef-bank':'','ef-status':e.status||'active','ef-adv':'0','ef-loan':'0','ef-loanmd':'0','ef-purch':'0','ef-address':'','ef-notes':'','ef-paycycle':'monthly'},over||{});Object.keys(v).forEach(k=>{x.app.el(k).value=v[k];});};
    const x=mkApp({hrm:true,employees:[EMP('e1')]});
    fill(x,EMP('e1'),{'ef-department':'Stores','ef-paygrade':'P3'});
    await x.w('hrmSaveEmployee')('e1');await settle();
    s.ok('edit: the employee document is updated',x.db.get('employees/e1').department==='Stores');
    const d=x.db.get('staff_directory/e1');
    s.ok('...and the directory entry mirrors it (department; Phase B: grade is the STORED one, P1 - an edit no longer changes the grade, the form has no grade field)',!!d&&d.department==='Stores'&&d.grade==='P1'&&d.active===true&&x.db.get('employees/e1').paygrade==='P1',JSON.stringify(d));
    s.ok('...and it came AFTER the employee write (a second write, not the same batch)',x.db.log.batches===0&&x.db.log.plain.findIndex(w=>w.path==='employees/e1')<x.db.log.plain.findIndex(w=>w.path==='staff_directory/e1'));
    // create
    fill(x,{name:'Employee New',username:'new1',basicSalary:5000},{});
    await x.w('hrmSaveEmployee')('');await settle();
    const nid=x.db.ids('employees').find(i=>/^auto/.test(i));
    s.ok('create: the new employee has a directory entry under the new document id',!!nid&&!!x.db.get('staff_directory/'+nid)&&x.db.get('staff_directory/'+nid).name==='Employee New');
    // deactivate by edit, then reactivate
    fill(x,EMP('e1'),{'ef-status':'inactive'});
    await x.w('hrmSaveEmployee')('e1');await settle();
    s.eq('deactivating through the form: the entry stays, active:false',x.db.get('staff_directory/e1').active,false);
    fill(x,EMP('e1'),{'ef-status':'active'});
    await x.w('hrmSaveEmployee')('e1');await settle();
    s.eq('reactivating flips it back',x.db.get('staff_directory/e1').active,true);
    // a refused directory write
    const y=mkApp({hrm:true,employees:[EMP('e1')],deny:['staff_directory/']});
    fill(y,EMP('e1'),{'ef-department':'Stores'});
    await y.w('hrmSaveEmployee')('e1');await settle();
    s.eq('directory refused: the employee is STILL saved',y.db.get('employees/e1').department,'Stores');
    s.ok('...the caller sees the normal success and the directory failure is said once',y.app.state.toasts.some(t=>/Employee updated/.test(t))&&y.app.state.toasts.filter(t=>/Staff directory not updated/.test(t)).length===1,JSON.stringify(y.app.state.toasts));
    s.ok('...the id is in sdStale',y.run("sdStale.has('e1')"));
    s.ok('...and the modal still closed / no "Save failed"',!y.app.state.toasts.some(t=>/Save failed/.test(t)),JSON.stringify(y.app.state.toasts));
    // a failed employee write: no directory write at all
    const z=mkApp({hrm:true,employees:[EMP('e1')],deny:['employees/e1']});
    fill(z,EMP('e1'),{'ef-department':'Stores'});
    await z.w('hrmSaveEmployee')('e1');await settle();
    s.ok('the employee write refused: "Save failed", and NO directory write',z.app.state.toasts.some(t=>/Save failed/.test(t))&&z.dirWrites().length===0);
  }catch(err){s.ok('section ran without throwing',false,String(err&&err.stack||err));}

  s.section('hrmDeactivateDuplicates and hrmDeleteEmployee feed the directory; increments and mark-paid do not');
  try{
    const dup=[EMP('d1',{username:'same',name:'Employee Same',k40UserId:'1'}),EMP('d2',{username:'same',name:'Employee Same',k40UserId:'',joinDate:'',createdAt:1}),EMP('d3',{username:'same',name:'Employee Same',k40UserId:'',joinDate:'',createdAt:2})];
    const x=mkApp({hrm:true,employees:dup});
    await x.w('hrmDeactivateDuplicates')();await settle();
    const inact=['d1','d2','d3'].filter(i=>x.db.get('employees/'+i).status==='inactive');
    s.ok('two duplicates were deactivated',inact.length===2);
    s.ok('each deactivated record has a directory entry with active:false',inact.every(i=>{const d=x.db.get('staff_directory/'+i);return d&&d.active===false;}));
    s.ok('the kept record gets no entry from the dedupe (it did not change)',['d1','d2','d3'].filter(i=>x.db.get('employees/'+i).status!=='inactive').every(i=>x.db.get('staff_directory/'+i)===undefined));
    s.ok('the dedupe batch itself carried no directory write (best effort comes after)',x.db.log.writes.filter(w=>w.via==='batch'&&w.path.indexOf('staff_directory')===0).length===0);
    // dedupe with the directory refused: the deactivation still stands, one toast
    const y=mkApp({hrm:true,employees:dup,deny:['staff_directory/']});
    await y.w('hrmDeactivateDuplicates')();await settle();
    s.ok('directory refused: the duplicates are still deactivated, and ONE toast names the directory',['d1','d2','d3'].filter(i=>y.db.get('employees/'+i).status==='inactive').length===2&&y.app.state.toasts.filter(t=>/Staff directory not updated/.test(t)).length===1,JSON.stringify(y.app.state.toasts));
    // delete
    const dd=mkApp({hrm:true,employees:[EMP('e1')],entries:{e1:F.sdEntryFor('e1',EMP('e1'),'afnan',NOW)}});
    await dd.w('hrmDeleteEmployee')('e1');await settle();
    s.ok('deleting an employee also deletes the directory entry (after the employee delete)',dd.db.get('employees/e1')===undefined&&dd.db.get('staff_directory/e1')===undefined&&dd.db.log.plain.findIndex(w=>w.op==='delete'&&w.path==='employees/e1')<dd.db.log.plain.findIndex(w=>w.op==='delete'&&w.path==='staff_directory/e1'));
    // an increment changes the salary only: no directory write
    const inc=mkApp({hrm:true,employees:[EMP('e1')]});
    const set=(k,v)=>{inc.app.el(k).value=v;};set('inc-new','99999');set('inc-type','annual');set('inc-eff','2026-12-01');set('inc-reason','test');
    await inc.w('hrmSubmitIncrement')('e1',10);await settle();
    s.ok('an increment saved (the salary moved)',inc.db.get('employees/e1').basicSalary===99999);
    s.eq('...and wrote nothing to the directory',inc.dirWrites().length,0);
    // mark-paid: a draft payslip, no deductions
    const slip={id:'monthly_2026-12-01_e1',_id:'monthly_2026-12-01_e1',payrollRunId:'monthly_2026-12-01',month:'2026-12',cycle:'monthly',periodStart:'2026-12-01',periodEnd:'2026-12-31',periodLabel:'December 2026',employeeId:'e1',employeeName:'Employee E1',designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:26000,monthlyBasic:26000,workingDays:26,presentDays:26,grossSalary:26000,advanceDeduction:0,loanDeduction:0,loanVariable:false,purchasingDeduction:0,otherDeductions:0,totalDeductions:0,netPayable:26000,status:'draft',paidVia:'',paidOn:'',paidBy:'',notes:'',manualAdjustments:[]};
    const mp=mkApp({hrm:true,employees:[EMP('e1',{basicSalary:26000})],page:'hrm-payroll',globals:{allPayslips:[slip]}});
    mp.db.put('payslips/'+slip._id,strip(slip));
    await mp.w('markPayslipPaid')(slip._id);await settle();
    s.ok('mark-paid ran (the payslip is paid)',(mp.db.get('payslips/'+slip._id)||{}).status==='paid',lastToast(mp));
    s.eq('...and wrote nothing to the directory',mp.dirWrites().length,0);
    // call sites by source: the only places js/hrm.js reaches the directory
    const src=fs.readFileSync(path.join(ROOT,'js/hrm.js'),'utf8');
    // Phase C: a fourth site, the increment that moves a person to another grade band (the directory carries the grade); an
    // increment that moves no grade still writes nothing (asserted just above, with no policy module loaded).
    s.eq('js/hrm.js calls _hrmASdSync from exactly four places (create, edit, dedupe, an increment that changes the grade)',(src.match(/_hrmASdSync\(/g)||[]).length-1,4);
    s.eq('...and _hrmASdRemove from exactly one (the delete)',(src.match(/_hrmASdRemove\(/g)||[]).length-1,1);
    const tx=src.slice(src.indexOf('async function _payMarkPaidTx'),src.indexOf('async function _payMarkPaidTx')+9000);
    s.ok('_payMarkPaidTx does not mention the directory',tx.length>1000&&!/sdSync|staff_directory|sdRemove/.test(tx));
  }catch(err){s.ok('section ran without throwing',false,String(err&&err.stack||err));}

  // ═════════════════════════ 5. THE REBUILD PLAN (pure) ═════════════════════════
  s.section('sdPlan: what a rebuild would do');
  try{
    const mk=(id,x)=>EMP(id,x);
    const good=id=>F.sdEntryFor(id,mk(id),'afnan',NOW);
    const emps=[mk('a1'),mk('a2'),mk('a3'),mk('i1',{status:'inactive'}),mk('i2',{status:'inactive'}),mk('i3'),mk('bad',{name:12})].map(e=>Object.assign({},e));
    emps[5].status='inactive';
    const ents=[Object.assign({_id:'a2'},good('a2')),Object.assign({_id:'a3'},good('a3'),{department:'Old'}),Object.assign({_id:'i1'},good('i1'),{active:true}),
      Object.assign({_id:'zz'},good('zz'))];
    const p=F.sdPlan(emps,ents);
    s.eq('an active person with no entry: to add',p.set.filter(x=>x.kind==='missing').map(x=>x.id).join(),'a1');
    s.eq('an entry that differs from the record: to correct',p.set.filter(x=>x.kind==='drift').map(x=>x.id).join(),'a3');
    s.eq('an inactive person whose entry says active: to mark inactive',p.set.filter(x=>x.kind==='deactivate').map(x=>x.id).join(),'i1');
    s.eq('an entry with no employee: to remove',p.remove.join(),'zz');
    s.eq('inactive people with NO entry get none (i2, i3)',p.counts.inactiveNoEntry,2);
    s.ok('...and are not in the plan at all',p.set.every(x=>x.id!=='i2'&&x.id!=='i3'));
    s.ok('a record that cannot be mirrored (non-text name) is skipped and named',p.skipped.length===1&&p.skipped[0].id==='bad'&&p.skipped[0].code==='nonstring');
    s.eq('an entry that is already a true copy is left alone',p.counts.unchanged,1);
    s.eq('the sig is the same for the same input',F.sdPlan(emps,ents).sig,p.sig);
    // the stamp never counts as drift
    const same=F.sdPlan([mk('a1')],[Object.assign({_id:'a1'},F.sdEntryFor('a1',mk('a1'),'someone-else',1))]);
    s.ok('a different updatedAt / updatedBy is not drift',same.set.length===0&&same.counts.unchanged===1);
    // an extra stored field is drift (a full replace removes it)
    const extra=F.sdPlan([mk('a1')],[Object.assign({_id:'a1'},good('a1'),{basicSalary:5})]);
    s.ok('an entry holding an extra field is drift (the replace drops it)',extra.set.length===1&&extra.set[0].kind==='drift');
    const lack=Object.assign({_id:'a1'},good('a1'));delete lack.grade;
    s.ok('an entry missing a field is drift',F.sdPlan([mk('a1')],[lack]).set.length===1);
    // ids that are keys on Object.prototype
    const pp=F.sdPlan([mk('__proto__'),mk('constructor')],[]);
    s.ok('ids like __proto__ and constructor are ordinary ids (no throw, both plainly missing)',pp.set.length===2&&pp.counts.missing===2&&pp.counts.drift===0);
    const bi=F.sdPlan([mk('a/b'),mk('i x',{status:'inactive'})],[]);
    s.ok('an id the rules would refuse is skipped; an inactive one with no entry is simply left out',bi.skipped.length===1&&bi.skipped[0].code==='bad-id'&&bi.counts.inactiveNoEntry===1);
    s.ok('nothing in, nothing out (no throw on junk input)',(()=>{const e=F.sdPlan(null,undefined);return e.set.length===0&&e.remove.length===0;})());
  }catch(err){s.ok('section ran without throwing',false,String(err&&err.stack||err));}

  // ═════════════════════════ 6. THE REBUILD (owner-run) ═════════════════════════
  const FIX=()=>{
    const emps=[EMP('a1'),EMP('a2'),EMP('a3'),EMP('i1',{status:'inactive'}),EMP('i2',{status:'inactive'}),EMP('bad',{name:12})];
    for(let i=0;i<20;i++)emps.push(EMP('c'+String(i).padStart(2,'0'),{status:'inactive'}));   // the old inactive copies
    const good=id=>F.sdEntryFor(id,EMP(id),'afnan',NOW);
    const entries={a2:good('a2'),a3:Object.assign(good('a3'),{department:'Old'}),i1:Object.assign(good('i1'),{active:true}),zz:good('zz')};
    return{employees:emps,entries};
  };
  s.section('sdRebuild: the dry run writes nothing');
  try{
    const x=mkApp(FIX());
    const before=x.db.dump();
    const r=await x.sd('sdRebuild')();
    s.ok('ok, a dry run, with a plan',r.ok&&r.dryRun===true&&!!r.plan,JSON.stringify(r.plan&&r.plan.counts));
    s.eq('counts: 1 to add, 1 to correct, 1 to deactivate, 1 orphan, 1 correct, 1 skipped, 22 inactive without an entry',[r.plan.counts.missing,r.plan.counts.drift,r.plan.counts.deactivate,r.plan.counts.orphans,r.plan.counts.unchanged,r.plan.counts.skipped,r.plan.counts.inactiveNoEntry].join(),'1,1,1,1,1,1,21');
    s.eq('NOTHING was written',x.db.dump(),before);
    s.eq('no write calls at all',x.db.log.plain.length+x.db.log.writes.length,0);
  }catch(err){s.ok('section ran without throwing',false,String(err&&err.stack||err));}

  s.section('sdRebuild: apply writes active people only, fixes drift, removes orphans');
  try{
    const x=mkApp(FIX());
    x.run("sdStale.add('a1');sdStale.add('zz');sdStale.add('keep')");
    const r=await x.sd('sdRebuild')({apply:true});
    s.ok('ok, applied',r.ok&&r.applied===true,JSON.stringify(r));
    s.eq('written = 1 added + 1 corrected + 1 deactivated; removed = 1',r.written+','+r.removed,'3,1');
    s.ok('the missing active person has an entry',!!x.db.get('staff_directory/a1')&&x.db.get('staff_directory/a1').active===true);
    s.ok('the drifted entry is corrected',x.db.get('staff_directory/a3').department==='Ops');
    s.ok('the inactive person\'s entry now says active:false',x.db.get('staff_directory/i1').active===false);
    s.eq('the orphan is gone',x.db.get('staff_directory/zz'),undefined);
    s.ok('NO inactive copy entered the directory (c00..c19, i2)',x.db.ids('staff_directory').every(i=>!/^c\d\d$/.test(i)&&i!=='i2'));
    s.ok('the unmirrorable record got nothing',x.db.get('staff_directory/bad')===undefined);
    s.ok('every written entry passes the rule (stamped by the signed-in owner)',['a1','a3','i1'].every(i=>x.db.get('staff_directory/'+i).updatedBy==='afnan'));
    s.ok('a true copy was not rewritten (a2)',x.db.log.writes.filter(w=>w.path==='staff_directory/a2').length===0);
    s.ok('no salary / ID / bank in any entry',SECRETS.every(t=>x.db.ids('staff_directory').every(i=>JSON.stringify(x.db.get('staff_directory/'+i)).indexOf(t)<0)));
    const act=x.app.state.activity.filter(a=>a.action==='Staff directory rebuilt');
    s.ok('one activity row, with the verb and the counts and no names',act.length===1&&act[0].detail==='3 written, 1 removed'&&!/Employee/.test(act[0].detail),JSON.stringify(act));
    const r2=await x.sd('sdRebuild')({apply:true});
    s.ok('running it again changes nothing (idempotent), no second activity row',r2.ok&&r2.written===0&&r2.removed===0&&x.app.state.activity.filter(a=>a.action==='Staff directory rebuilt').length===1);
    s.ok('sdStale loses the ids the rebuild wrote or removed (a1, zz) and keeps one it did not touch',!x.run("sdStale.has('a1')")&&!x.run("sdStale.has('zz')")&&x.run("sdStale.has('keep')")&&x.sd('sdStaleCount')()===1);
  }catch(err){s.ok('section ran without throwing',false,String(err&&err.stack||err));}

  s.section('sdRebuild: batches of SD_BATCH_MAX, stopping at the first refused one');
  try{
    s.eq('the batch size is a small constant (the batched-write access-call limit)',SD.sd('SD_BATCH_MAX'),10);
    const emps=[],n=25;for(let i=0;i<n;i++)emps.push(EMP('p'+String(i).padStart(2,'0')));
    const x=mkApp({employees:emps});
    const r=await x.sd('sdRebuild')({apply:true});
    s.ok('25 entries -> 3 batches (10, 10, 5), all written',r.ok&&r.written===25&&x.db.log.batches===3&&r.chunks===3,JSON.stringify([r.written,x.db.log.batches,r.chunks]));
    s.eq('every batch is at most SD_BATCH_MAX writes',Math.max.apply(null,[1,2,3].map(c=>x.db.log.writes.filter(w=>w.commit===c).length)),10);
    // the second batch is refused
    const y=mkApp({employees:emps});
    let calls=0;y.db.fail.commit=()=>{calls++;return calls===2?new Error('boom'):null;};
    const ry=await y.sd('sdRebuild')({apply:true});
    s.ok('batch 2 refused: not ok, code chunk-failed, stoppedAt 2',ry.ok===false&&ry.code==='chunk-failed'&&ry.stoppedAt===2,JSON.stringify([ry.ok,ry.code,ry.stoppedAt]));
    s.eq('batch 1 stayed committed (10 entries) and nothing after it was written',y.db.ids('staff_directory').length,10);
    s.ok('the error says where it stopped and that nothing after was written',/batch 2 of 3/.test(ry.error)&&/Nothing after it/.test(ry.error));
    s.ok('the activity row records only what was committed, flagged as stopped',y.app.state.activity.some(a=>a.action==='Staff directory rebuilt'&&a.detail==='10 written, 0 removed (stopped early)'),JSON.stringify(y.app.state.activity));
    y.db.fail.commit=null;
    const again=await y.sd('sdRebuild')({apply:true});
    s.ok('running it again finishes the rest and only the rest',again.ok&&again.written===15&&y.db.ids('staff_directory').length===25);
  }catch(err){s.ok('section ran without throwing',false,String(err&&err.stack||err));}

  s.section('sdRebuild: apply refuses when the records moved since the check');
  try{
    const x=mkApp(FIX());
    const chk=await x.sd('sdRebuild')();
    x.db.put('staff_directory/yy',F.sdEntryFor('yy',EMP('yy'),'afnan',NOW));   // a new orphan appears after the check
    const before=x.db.dump();
    const r=await x.sd('sdRebuild')({apply:true,expect:chk.plan.sig});
    s.ok('refused with code changed, and nothing was written',r.ok===false&&r.code==='changed'&&x.db.dump()===before,JSON.stringify([r.ok,r.code]));
    const r2=await x.sd('sdRebuild')({apply:true,expect:(await x.sd('sdRebuild')()).plan.sig});
    s.ok('with the fresh sig it goes through',r2.ok&&r2.applied===true);
  }catch(err){s.ok('section ran without throwing',false,String(err&&err.stack||err));}

  s.section('sdRebuild: a failed or cache-only read means no writes at all');
  try{
    for(const col of['employees','staff_directory']){
      const x=mkApp(FIX());const before=x.db.dump();
      x.db.fail.getDocs=p=>p===col?new Error('permission-denied'):null;
      const r=await x.sd('sdRebuild')({apply:true});
      s.ok('a failed read of '+col+': not ok, read-failed, names the collection, no writes',r.ok===false&&r.code==='read-failed'&&r.error.indexOf(col)===0&&x.db.dump()===before&&x.db.log.plain.length+x.db.log.writes.length===0,JSON.stringify([r.code,r.error]));
    }
    const c=mkApp(FIX());const cb=c.db.dump();c.db.fail.fromCache=true;
    const rc=await c.sd('sdRebuild')({apply:true});
    s.ok('an answer from the offline cache: refused (read-cache), no writes',rc.ok===false&&rc.code==='read-cache'&&c.db.dump()===cb&&c.db.log.plain.length+c.db.log.writes.length===0,JSON.stringify([rc.code,rc.error]));
    const d=mkApp(FIX());c.db.fail.fromCache=false;
    // the dangerous shape: a cached EMPTY employees list next to a full directory would read as "everyone is gone"
    const e0=mkApp({employees:[],entries:FIX().entries});e0.db.fail.fromCache=true;const eb=e0.db.dump();
    const re=await e0.sd('sdRebuild')({apply:true});
    s.ok('a cached empty employee list does not delete the directory',re.ok===false&&e0.db.dump()===eb);
    // a read that cannot say where it came from
    const nm2=mkApp(Object.assign(FIX(),{globals:{getDocs:async()=>({docs:[]})}}));
    const rn=await nm2.sd('sdRebuild')({apply:true});
    s.ok('an answer with no metadata is not trusted',rn.ok===false&&rn.code==='read-cache');
    s.ok('(control) a good read plans normally',(await d.sd('sdRebuild')()).ok===true);
  }catch(err){s.ok('section ran without throwing',false,String(err&&err.stack||err));}

  s.section('sdRebuild and the modal: owners only (afnan, ammar by username)');
  try{
    for(const who of[MUSTAFA,ARFAT,WORKER,null]){
      const x=mkApp(Object.assign(FIX(),{session:who}));const before=x.db.dump();
      const r=await x.sd('sdRebuild')({apply:true});
      const rd=await x.sd('sdRebuild')();
      s.ok((who?who.u:'no session')+': sdRebuild refused (forbidden) for apply and dry run, no write',r.ok===false&&r.code==='forbidden'&&rd.code==='forbidden'&&x.db.dump()===before&&x.db.log.plain.length+x.db.log.writes.length===0);
      x.w('sdRebuildOpen')();
      s.ok((who?who.u:'no session')+': the modal does not open',x.app.bodyCount('sd-modal-back')===0);
      if(who)s.ok('...and says why',/Owners only/.test(lastToast(x)));
    }
    const o2=mkApp(Object.assign(FIX(),{session:OWNER2}));
    s.ok('the second owner can run it',(await o2.sd('sdRebuild')()).ok===true);
    // a manager whose role was changed to "owner" in memory is still not an owner by username
    const imp=mkApp(Object.assign(FIX(),{session:Object.assign({},MUSTAFA,{role:'owner'})}));
    s.eq('the gate is by username, not role',(await imp.sd('sdRebuild')()).code,'forbidden');
  }catch(err){s.ok('section ran without throwing',false,String(err&&err.stack||err));}

  s.section('the modal: check, then apply the same thing');
  try{
    const x=mkApp(FIX());
    x.w('sdRebuildOpen')();
    s.eq('the modal opened',x.app.bodyCount('sd-modal-back'),1);
    const back=x.app.state.body.filter(b=>b.id==='sd-modal-back')[0];
    const box=back.children[0],row=box.children[box.children.length-1];
    const [bCheck,bApply,bClose]=row.children;
    s.ok('three buttons: Check, Apply (disabled), Close',bCheck.textContent==='Check'&&bApply.textContent==='Apply'&&bApply.disabled===true&&bClose.textContent==='Close');
    let reads=0;const realGet=x.app.ctx.getDocs;x.app.ctx.getDocs=async q=>{reads++;return realGet(q);};
    await bApply.onclick();
    s.eq('Apply before a check does nothing (no write, and not even a read)',x.db.log.plain.length+x.db.log.writes.length+reads,0);
    await bCheck.onclick();
    const summary=box.children[box.children.length-3];
    const txt=summary.children.map(c=>c.textContent).join(' | ');
    s.ok('the check lists the counts, as text',/1 to add/.test(txt)&&/1 to correct/.test(txt)&&/1 to remove/.test(txt),txt);
    s.eq('the check wrote nothing',x.db.log.plain.length+x.db.log.writes.length,0);
    s.ok('Apply is enabled and says how many changes',bApply.disabled===false&&bApply.textContent==='Apply 4 changes',bApply.textContent);
    x.db.put('staff_directory/late',F.sdEntryFor('late',EMP('late'),'afnan',NOW));  // records move after the check
    await bApply.onclick();
    const status=box.children[box.children.length-2];
    s.ok('records changed since the check: refused, says to check again, nothing written',/Check again/.test(status.textContent)&&x.db.log.plain.length+x.db.log.writes.length===0,status.textContent);
    await bCheck.onclick();await bApply.onclick();
    s.ok('after a fresh check Apply writes it',/Done: 3 written, 2 removed/.test(box.children[box.children.length-2].textContent)&&x.db.get('staff_directory/a1')!==undefined,box.children[box.children.length-2].textContent);
    s.ok('a toast confirms',x.app.state.toasts.some(t=>/Staff directory rebuilt/.test(t)));
    await bCheck.onclick();
    s.ok('a clean directory says so, and Apply stays off',/up to date/.test(box.children[box.children.length-2].textContent)&&bApply.disabled===true);
    bClose.onclick();
    s.eq('Close removes the modal',x.app.bodyCount('sd-modal-back'),0);
    // a failed read shows in the modal, no writes
    const y=mkApp(FIX());y.w('sdRebuildOpen')();
    const yb=y.app.state.body.filter(b=>b.id==='sd-modal-back')[0].children[0];
    y.db.fail.getDocs=()=>new Error('offline');
    await yb.children[yb.children.length-1].children[0].onclick();
    s.ok('a failed read: the modal says it could not check; Apply stays off',/Could not check/.test(yb.children[yb.children.length-2].textContent)&&yb.children[yb.children.length-1].children[1].disabled===true);
    // a stale count shows
    const z=mkApp(FIX());z.run("sdStale.add('a1');sdStale.add('a2')");z.w('sdRebuildOpen')();
    const zb=z.app.state.body.filter(b=>b.id==='sd-modal-back')[0].children[0];
    s.ok('the modal says how many entries failed this session',/2 directory entries could not be updated/.test(zb.children[2].textContent),zb.children[2].textContent);
    // a hostile name never becomes markup: the modal only ever shows counts, built with textContent
    const src=fs.readFileSync(path.join(ROOT,'js/staff-directory.js'),'utf8');
    s.ok('the file never writes HTML (no innerHTML / outerHTML / insertAdjacentHTML)',!/innerHTML|outerHTML|insertAdjacentHTML/.test(src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm,'')));
    s.ok('no literal colour in the file',!/#[0-9a-fA-F]{3,6}\b/.test(src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm,'')));
  }catch(err){s.ok('section ran without throwing',false,String(err&&err.stack||err));}

  s.section('the file stays a plain classic script with unique names');
  try{
    const src=fs.readFileSync(path.join(ROOT,'js/staff-directory.js'),'utf8');
    s.ok('no import / export',!/^\s*(import|export)\s/m.test(src));
    const tops=(src.match(/^(?:async\s+)?(?:function\s+|const\s+|let\s+|var\s+)([A-Za-z_$][\w$]*)/gm)||[]).map(t=>/([A-Za-z_$][\w$]*)$/.exec(t)[1]);
    s.ok('every top-level name starts sd / _sd / SD_ / _SD_',tops.length>10&&tops.every(n=>/^(_?sd|_?SD_)/.test(n)),tops.filter(n=>!/^(_?sd|_?SD_)/.test(n)).join());
    const wins=(src.match(/window\.([A-Za-z_$][\w$]*)\s*=/g)||[]).map(t=>/window\.([\w$]+)/.exec(t)[1]);
    s.ok('no window.X= handler is also a top-level name',wins.length>=1&&wins.every(n=>tops.indexOf(n)<0),wins.join());
    const others=fs.readdirSync(path.join(ROOT,'js')).filter(f=>f.endsWith('.js')&&f!=='staff-directory.js');
    const clash=[];
    others.forEach(f=>{const t=fs.readFileSync(path.join(ROOT,'js',f),'utf8');tops.forEach(n=>{if(new RegExp('^(?:async\\s+)?(?:function\\s+|const\\s+|let\\s+|var\\s+)'+n.replace(/\$/g,'\\$')+'\\b','m').test(t))clash.push(f+':'+n);});});
    s.ok('no top-level name is declared in any other js file',clash.length===0,clash.join());
  }catch(err){s.ok('section ran without throwing',false,String(err&&err.stack||err));}

  return s;
};
