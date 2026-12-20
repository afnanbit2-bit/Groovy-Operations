/* ───────────────────────────────────────────────────────────
   Shift timings, Phase 1 (Dec 2026): js/hrm-shifts.js + the hooks in js/hrm.js.
   What this drives: the REAL js/hrm.js and js/hrm-shifts.js (and js/hrm.js ALONE, to prove the legacy fallback) over the fake
   Firestore / attendance tree of tests/hrm-fake-db.js. Clock fixed: Thursday 2026-12-10, 13:00 in Pakistan.
   All people are FAKE ("Employee A") — this repo is public.

   Held here:
     · the decided department table (Cutting 9:00 am-7:00 pm ... Office 9:00 am-5:00 pm), defaults per key, 12-hour display
     · department matching (trimmed, case-insensitive; Customer Support and E-Commerce are the Office template)
     · resolution order employee > department > company default, `source`, Sunday off, isHoliday false
     · late cutoff per department: Cutting 9:30 on time / 9:31 late, Quality Check 10:30 / 10:31, Office 9:30 / 9:31
     · the switch: OFF (or a day before shiftTemplatesFrom) is EXACTLY the old rule. tests/fixtures/hrm-pre-shifts.js is the old code
       (js/hrm.js at f95f14a, verbatim); it is run beside the new code over generated employees, policies, days and punches
       (with and without js/hrm-shifts.js loaded), and over a fake attendance tree for the range, monthly view, payroll row and
       worker summary
     · lateCountBeforeAbsent is read from the policy once the switch is on (and is 3 before), never below 1
     · the "no shift assigned" list, the strict save check, the Policy Engine section and save (logged), the employee form dropdown
   Not proven: a real screen, real Firestore, the live policy document. ─────────────────────────────────────────────────── */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),cp=require('child_process');
const harness=require('./harness');
const {loadApp,suite}=harness;
const {makeDb,makeRtdb,fixedDate,clone}=require('./hrm-fake-db');
const SH=require('../js/hrm-shifts.js');
const ROOT=path.join(__dirname,'..');
const J=JSON.stringify;

const NOW=Date.UTC(2026,11,10,8,0,0);
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const MANAGER={uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'};
const POLICY={workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3};
const EMP=(id,name,extra)=>Object.assign({_id:id,id,name,username:id,designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:26000,
  status:'active',k40UserId:'',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0},extra||{});
const ON={shiftTemplatesActive:true};

function mkApp(o){
  o=o||{};
  const seed={};
  const emps=clone(o.employees||[]);
  emps.forEach(e=>{seed['employees/'+e._id]=e;});
  seed['hrm_policies/main']=clone(o.policies===undefined?POLICY:o.policies)||{};
  const db=makeDb(seed,{});
  const rt=makeRtdb(o.days||{},{});
  // the shared fake answers `attendance/<day>` only; the worker summary reads `attendance/<day>/<k40 id>`, so walk one level further
  const rtdbGet=async ref=>{
    const m=/^attendance\/(\d{4}-\d{2}-\d{2})\/([^/]+)$/.exec(ref.path);
    if(!m)return rt.rtdbGet(ref);
    const d=((o.days||{})[m[1]]||{})[m[2]];
    return{exists:()=>!!d,val:()=>clone(d)};
  };
  const globals=Object.assign({},db.api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet},{
    Date:fixedDate(o.now||NOW),
    console:{log(){},warn(){},error(){},info(){}},
    hrmPolicies:o.policies===undefined?POLICY:o.policies,
    allEmployees:emps,allPayrollRuns:[],allPayslips:[],allLoans:[],allAdvances:[],allIncrementLogs:[],allPolicyChanges:[],
    monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,hrmS4DataLoaded:true,
    _icon:()=>'',auth:{currentUser:null}
  },o.globals||{});
  const files=o.shifts===false?['js/hrm.js']:['js/hrm.js','js/hrm-shifts.js'];
  const app=loadApp({files,session:o.session||OWNER,currentPage:o.page||'hrm-policy',globals});
  return{app,db,rt,F:app.ctx,toasts:app.state.toasts};
}

// a small deterministic generator, so a failure is reproducible
function rng(seed){let a=seed>>>0;return()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296;};}
const pick=(r,a)=>a[Math.floor(r()*a.length)];
const hhmm=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');

const DEPT_TXT=['Cleaning','cleaning ','CLEANING','Cutting','cutting ','  STITCHING','Quality Check','quality  check','Fulfilment','Store Room','Customer Support','E-Commerce','e-commerce','Ops','Office','',undefined,'Cutting Dept'];

function days(){ // a Thursday-ish spread incl. Sundays and the from-date neighbours
  const out=[];for(let d=1;d<=31;d++)out.push('2026-12-'+String(d).padStart(2,'0'));
  for(let d=1;d<=30;d+=3)out.push('2026-11-'+String(d).padStart(2,'0'));
  return out;
}

module.exports=async function(){
  const s=suite('hrm-shifts');

  // ═══════════════ 1. THE DECIDED TABLE AND THE DEFAULTS ═══════════════
  s.section('the decided department table, read with no stored policy at all');
  const D=SH.hshiftPolicy(null);
  const row=k=>SH.hshiftTime12(D.templates[k].start)+' to '+SH.hshiftTime12(D.templates[k].end);
  s.eq('Cutting 9:00 am to 7:00 pm',row('cutting'),'9:00 am to 7:00 pm');
  s.eq('Stitching 9:00 am to 7:00 pm',row('stitching'),'9:00 am to 7:00 pm');
  s.eq('Quality Check 10:00 am to 7:00 pm',row('quality_check'),'10:00 am to 7:00 pm');
  s.eq('Fulfilment 10:00 am to 7:00 pm',row('fulfilment'),'10:00 am to 7:00 pm');
  s.eq('Store Room 10:00 am to 7:00 pm',row('store_room'),'10:00 am to 7:00 pm');
  s.eq('Office 9:00 am to 5:00 pm',row('office'),'9:00 am to 5:00 pm');
  s.eq('Cleaning 9:00 am to 6:00 pm',row('cleaning'),'9:00 am to 6:00 pm');
  s.ok('every template: lunch 1:00 pm for an hour, chai 11:00 am and 3:00 pm for 20 minutes, Monday to Saturday, 30 late / 0 early grace',
    SH.HSHIFT_TEMPLATE_ORDER.every(k=>{const t=D.templates[k];return t.lunchStart==='13:00'&&t.lunchMinutes===60&&J(t.chai)===J([{at:'11:00',minutes:20},{at:'15:00',minutes:20}])&&J(t.workDays)===J([1,2,3,4,5,6])&&t.graceLate===30&&t.graceEarly===0;}));
  s.ok('the switch is OFF by default and the late count is 3',D.active===false&&D.from===''&&D.lateCountBeforeAbsent===3);
  s.eq('eight departments (Cleaning added 16 Dec 2026, was seven), Customer Support and E-Commerce both Office',SH.HSHIFT_DEPARTMENTS.filter(d=>d.template==='office').map(d=>d.label).join('|')+'/'+SH.HSHIFT_DEPARTMENTS.length,'Customer Support|E-Commerce/8');
  s.eq('12-hour display: 13:05',SH.hshiftTime12('13:05'),'1:05 pm');
  s.eq('12-hour display: 00:30',SH.hshiftTime12('00:30'),'12:30 am');
  s.eq('12-hour display: 12:00',SH.hshiftTime12('12:00'),'12:00 pm');
  s.eq('12-hour display: not a time passes through',SH.hshiftTime12('x'),'x');

  s.section('a bad stored value falls back per key, and says so');
  const bad=SH.hshiftPolicy({shiftTemplates:{cutting:{start:'9:00',end:'18:00',graceLate:-3,workDays:[1,1],lunchMinutes:'60'},office:{start:'09:30',end:'17:30'},junk:{start:'01:00'}},lateCountBeforeAbsent:0});
  s.ok('Cutting start, grace, workDays and lunch minutes fall back; its end stays 18:00',bad.templates.cutting.start==='09:00'&&bad.templates.cutting.end==='18:00'&&bad.templates.cutting.graceLate===30&&J(bad.templates.cutting.workDays)===J([1,2,3,4,5,6])&&bad.templates.cutting.lunchMinutes===60);
  s.ok('a valid override of Office is read',bad.templates.office.start==='09:30'&&bad.templates.office.end==='17:30');
  s.ok('an unknown template key is ignored, the late count 0 falls back to 3 and is reported',!bad.templates.junk&&bad.lateCountBeforeAbsent===3&&bad.invalid.indexOf('lateCountBeforeAbsent')>=0&&bad.invalid.indexOf('cutting.start')>=0);
  s.ok('an end before the start returns that template to the decided times',(()=>{const p=SH.hshiftPolicy({shiftTemplates:{cutting:{start:'20:00',end:'08:00'}}});return p.templates.cutting.start==='09:00'&&p.templates.cutting.end==='19:00';})());
  s.ok('not valid input at all gives the defaults',['x',5,[],true].every(v=>SH.hshiftPolicy({shiftTemplates:v}).templates.cutting.start==='09:00'));

  // ═══════════════ 2. DEPARTMENT MATCHING ═══════════════
  s.section('a free-text department is matched trimmed and case-insensitive');
  const m=t=>{const d=SH.hshiftMatchDept(t);return d?d.key:null;};
  s.eq('"Cutting"',m('Cutting'),'cutting');
  s.eq('"  cutting "',m('  cutting '),'cutting');
  s.eq('"QUALITY   check" (inner spaces collapse)',m('QUALITY   check'),'quality_check');
  s.eq('"customer support" is its own department',m('customer support'),'customer_support');
  s.eq('"e-commerce"',m('e-commerce'),'e_commerce');
  s.eq('"Ecommerce" is NOT matched (no guessing)',m('Ecommerce'),null);
  s.eq('"Ops" is not on the list',m('Ops'),null);
  s.eq('blank, undefined and null match nothing',[m(''),m(undefined),m(null)].join(','),',,');

  // ═══════════════ 3. RESOLUTION ORDER ═══════════════
  s.section('resolution order: the person, then the department, then the company default (switch ON)');
  const POLON=Object.assign({},POLICY,ON);
  const rs=(emp,day,pol)=>SH.hshiftResolve(emp,day,pol||POLON);
  const MON='2026-12-07',SUN='2026-12-06',SAT='2026-12-12';
  let r=rs(EMP('a','Employee A',{department:'Cutting'}),MON);
  s.ok('Cutting person with no shift of their own: department, 9:00 to 19:00, grace 30, early 0',r.source==='department'&&r.start==='09:00'&&r.end==='19:00'&&r.graceLate===30&&r.graceEarly===0&&r.template==='cutting');
  r=rs(EMP('a','Employee A',{department:'cutting',shiftStart:'08:00',shiftEnd:'16:00'}),MON);
  s.ok('their own shift wins over the department',r.source==='employee'&&r.start==='08:00'&&r.end==='16:00');
  r=rs(EMP('a','Employee A',{department:'Cutting',shiftStart:'08:00'}),MON);
  s.ok('only a start of their own: that start, the department end, source employee',r.start==='08:00'&&r.end==='19:00'&&r.source==='employee');
  r=rs(EMP('a','Employee A',{department:'Cutting',shiftStart:'8:00'}),MON);
  s.ok('an own start that is not an HH:MM time is ignored (department used)',r.start==='09:00'&&r.source==='department');
  r=rs(EMP('a','Employee A',{department:'Ops'}),MON);
  s.ok('a department not on the list falls back to the company default 9:00 to 17:00',r.source==='default'&&r.start==='09:00'&&r.end==='17:00'&&r.graceLate===30&&r.template===null);
  r=rs(EMP('a','Employee A',{department:'Ops'}),MON,Object.assign({},POLON,{defaultShiftStart:'08:15',defaultShiftEnd:'16:45',lateGraceMinutes:10}));
  s.ok('the company default is the policy default start, end and grace',r.start==='08:15'&&r.end==='16:45'&&r.graceLate===10);
  r=rs(EMP('a','Employee A',{department:'Customer Support'}),MON);
  s.ok('Customer Support gets the Office template',r.start==='09:00'&&r.end==='17:00'&&r.template==='office');
  s.ok('Sunday is not a work day, Monday and Saturday are',rs(EMP('a','A',{department:'Cutting'}),SUN).workDay===false&&rs(EMP('a','A',{department:'Cutting'}),MON).workDay&&rs(EMP('a','A',{department:'Cutting'}),SAT).workDay);
  s.ok('a stored template with Saturday off is honoured',rs(EMP('a','A',{department:'Cutting'}),SAT,Object.assign({},POLON,{shiftTemplates:{cutting:{workDays:[1,2,3,4,5]}}})).workDay===false);
  s.ok('OFF: Sunday is not a work day, Monday is',SH.hshiftResolve(EMP('a','A',{}),SUN,POLICY).workDay===false&&SH.hshiftResolve(EMP('a','A',{}),MON,POLICY).workDay===true);
  s.ok('a department template carries its own late grace (Cutting 10 minutes: late after 9:10), others keep 30',(()=>{
    const pol=Object.assign({},POLON,{shiftTemplates:{cutting:{graceLate:10}}});
    return SH.hshiftLateCutoff(EMP('a','A',{department:'Cutting'}),MON,pol)==='09:10'&&SH.hshiftLateCutoff(EMP('a','A',{department:'Stitching'}),MON,pol)==='09:30'&&SH.hshiftResolve(EMP('a','A',{department:'Cutting'}),MON,pol).graceLate===10;})());
  s.ok('isHoliday is false for now',rs(EMP('a','A',{department:'Cutting'}),SUN).isHoliday===false);
  s.ok('the return has exactly start, end, graceLate, graceEarly, workDay, isHoliday, source, template',Object.keys(r).sort().join()==='end,graceEarly,graceLate,isHoliday,source,start,template,workDay');

  // ═══════════════ 4. LATE CUTOFF PER DEPARTMENT, THROUGH js/hrm.js ═══════════════
  s.section('late cutoff per department (the real _isLatePunch, switch ON)');
  const x=mkApp({policies:POLON});
  const late=(dept,time,extra)=>x.F._isLatePunch({time},EMP('a','Employee A',Object.assign({department:dept},extra||{})),MON);
  s.ok('Cutting: 9:30 am on time, 9:31 am late',late('Cutting','09:30')===false&&late('Cutting','09:31')===true);
  s.ok('Stitching: 9:30 on time, 9:31 late',late('Stitching','09:30')===false&&late('Stitching','09:31')===true);
  s.ok('Quality Check: 10:30 am on time, 10:31 am late',late('Quality Check','10:30')===false&&late('Quality Check','10:31')===true);
  s.ok('Fulfilment: 10:30 on time, 10:31 late',late('Fulfilment','10:30')===false&&late('Fulfilment','10:31')===true);
  s.ok('Cleaning: 9:30 am on time, 9:31 am late, for "cleaning", "Cleaning " and "CLEANING"',['cleaning','Cleaning ','CLEANING'].every(d=>late(d,'09:30')===false&&late(d,'09:31')===true));
  s.ok('Cleaning resolves 9:00 am to 6:00 pm from the real resolver, own start/end still wins',['cleaning','Cleaning ','CLEANING'].every(d=>{const r=rs(EMP('a','A',{department:d}),MON);return r.start==='09:00'&&r.end==='18:00'&&r.template==='cleaning'&&r.source==='department';})&&(()=>{const r=rs(EMP('a','A',{department:'Cleaning',shiftStart:'11:00',shiftEnd:'20:00'}),MON);return r.start==='11:00'&&r.end==='20:00'&&r.source==='employee';})());
  s.eq('the cutoff text for Cleaning is 9:30',x.F._attLateCutoffFor(EMP('a','A',{department:'cleaning '}),MON),'09:30');
  s.ok('Cleaning leaves at 6:00 pm: 17:59 is early, 18:00 is not',(()=>{const f=(t)=>SH.hshiftDayFacts(EMP('a','A',{department:'Cleaning'}),MON,[{time:'09:00',type:'in'},{time:t,type:'out'}],POLON,'2026-12-20');return f('17:59').early===true&&f('18:00').early===false;})());
  s.ok('Cleaning template validates',SH.hshiftValidateTemplates(JSON.parse(JSON.stringify(D.templates))).ok&&!!D.templates.cleaning);
  // ── 18 Dec 2026 (Ammar): Sunday is off, so an arrival on a Sunday is never late (the same exemption a public holiday already has) ──
  s.section('a Sunday arrival is never late (Mon-Sat work week); the other days still are');
  {
    const lateOn=(day,time,dept,pol)=>mkApp({policies:pol||POLON}).F._isLatePunch({time},EMP('a','A',{department:dept||'Cutting'}),day);
    s.ok('switch ON: Sunday 6 Dec at 12:00 is not late, Monday 7 Dec at 12:00 is',lateOn(SUN,'12:00')===false&&lateOn(MON,'12:00')===true);
    s.ok('switch ON, every department: a Sunday arrival at 23:00 is never late',['Cutting','Quality Check','Fulfilment','Store Room','Office','Cleaning'].every(d=>lateOn(SUN,'23:00',d)===false));
    s.ok('switch OFF (the old rule for the week): Sunday is not late either, Saturday still is',lateOn(SUN,'12:00',null,POLICY)===false&&lateOn(SAT,'12:00',null,POLICY)===true);
    s.eq('the cutoff for a Sunday is null (nobody can be late), Saturday is 9:30',SH.hshiftLateCutoff(EMP('a','A',{department:'Cutting'}),SUN,POLON)+':'+SH.hshiftLateCutoff(EMP('a','A',{department:'Cutting'}),SAT,POLON),'null:09:30');
    s.eq('the main app reads it too: _attLateCutoffFor on a Sunday is null',mkApp({policies:POLON}).F._attLateCutoffFor(EMP('a','A',{department:'Cutting'}),SUN),null);
    s.ok('a template that makes Sunday a work day (workDays has 0) keeps Sunday late',(()=>{const pol=Object.assign({},POLON,{shiftTemplates:{cutting:{workDays:[0,1,2,3,4,5,6]}}});return SH.hshiftLateCutoff(EMP('a','A',{department:'Cutting'}),SUN,pol)==='09:30';})());
    s.ok('the exemption does not touch other rules: a Sunday punch is still a present day and overtime still counts it',(()=>{const f=SH.hshiftComputeOt(EMP('a','A',{department:'Cutting'}),SUN,[{time:'12:00',type:'in'},{time:'15:00',type:'out'}],Object.assign({},POLON,{overtimeActive:true,overtimeFrom:'2026-12-01'}));return f.kind==='sunday'&&f.minutes===180;})());
  }
  s.ok('Store Room: 10:30 on time, 10:31 late',late('Store Room','10:30')===false&&late('Store Room','10:31')===true);
  s.ok('Office (Customer Support): 9:30 on time, 9:31 late',late('Customer Support','09:30')===false&&late('Customer Support','09:31')===true);
  s.ok('Office (E-Commerce): 9:30 on time, 9:31 late',late('E-Commerce','09:30')===false&&late('E-Commerce','09:31')===true);
  s.ok('a person with their own 11:00 start: 11:30 on time, 11:31 late, whatever the department',late('Cutting','11:30',{shiftStart:'11:00'})===false&&late('Cutting','11:31',{shiftStart:'11:00'})===true);
  s.ok('no department: the company default 9:00 + 30 = 9:30',late('','09:30')===false&&late('','09:31')===true);
  s.eq('the cutoff text for Quality Check is 10:30',x.F._attLateCutoffFor(EMP('a','A',{department:'Quality Check'}),MON),'10:30');
  s.eq('"LATE +Nm" counts from the cutoff: Cutting at 9:45 is 15 minutes',x.F._attLateMinutes('09:45',EMP('a','A',{department:'Cutting'}),MON),15);
  s.ok('"LATE +Nm" honours the from date: Quality Check at 10:45 is 75 minutes late the day before it starts and 15 on it',(()=>{
    const y=mkApp({policies:Object.assign({},POLON,{shiftTemplatesFrom:'2026-12-10'})});const q=EMP('a','A',{department:'Quality Check'});
    return y.F._attLateMinutes('10:45',q,'2026-12-09')===75&&y.F._attLateMinutes('10:45',q,'2026-12-10')===15;})());
  s.ok('lateCutoffActive false still means nobody is late',(()=>{const y=mkApp({policies:Object.assign({},POLON,{lateCutoffActive:false})});return y.F._isLatePunch({time:'23:00'},EMP('a','A',{department:'Cutting'}),MON)===false&&y.F._attLateCutoffFor(EMP('a','A',{}),MON)===null;})());

  // ═══════════════ 5. THE SWITCH ═══════════════
  s.section('the switch: OFF, a day before the from date, or a from date with no day = the old rule');
  const cut=(pol,day,dept)=>mkApp({policies:pol}).F._attLateCutoffFor(EMP('a','A',{department:dept||'Cutting'}),day);
  s.eq('OFF: a Cutting person is judged from the company default 9:30',cut(POLICY,MON),'09:30');
  s.eq('OFF (active:false): same',cut(Object.assign({},POLICY,{shiftTemplatesActive:false}),MON),'09:30');
  s.eq('"true" as text is not ON',cut(Object.assign({},POLICY,{shiftTemplatesActive:'true'}),MON),'09:30');
  s.eq('ON with no from date: templates apply (Quality Check 10:30)',cut(POLON,MON,'Quality Check'),'10:30');
  s.eq('ON from 2026-12-10: the day before is the old rule (9:30 for Quality Check)',cut(Object.assign({},POLON,{shiftTemplatesFrom:'2026-12-10'}),'2026-12-09','Quality Check'),'09:30');
  s.eq('ON from 2026-12-10: the day itself uses the template (10:30)',cut(Object.assign({},POLON,{shiftTemplatesFrom:'2026-12-10'}),'2026-12-10','Quality Check'),'10:30');
  s.eq('ON with a from date but no day given: the old rule',cut(Object.assign({},POLON,{shiftTemplatesFrom:'2026-12-10'}),undefined,'Quality Check'),'09:30');
  s.eq('a from date that is not a day is ignored (ON from the start)',cut(Object.assign({},POLON,{shiftTemplatesFrom:'soon'}),MON,'Quality Check'),'10:30');

  // ═══════════════ 6. OFF EQUALS TODAY: the old code beside the new ═══════════════
  s.section('with the switch OFF the late rule equals the old code (tests/fixtures/hrm-pre-shifts.js), generated cases');
  const fixture=fs.readFileSync(path.join(__dirname,'fixtures/hrm-pre-shifts.js'),'utf8');
  try{
    let git=null;
    try{git=cp.execSync('git show f95f14a:js/hrm.js',{cwd:ROOT,stdio:['ignore','pipe','ignore'],maxBuffer:1<<26}).toString('utf8');}catch(e){git=null;}
    if(git){
      const ok=['_attLateCutoffFor','_isLatePunch','_attLateMinutes','getMyMonthSummary','_computeAttendanceRange','_computeOneRow'].every(n=>{
        const m2=new RegExp('^(async )?function '+n+'\\(','m').exec(git);const i=m2.index;const j=git.indexOf('\n}\n',i)+3;return fixture.indexOf(git.slice(i,j).trimEnd())>0;});
      s.ok('the fixture is exactly the old functions in js/hrm.js at f95f14a',ok);
    }else s.ok('(the checkout has no f95f14a: the fixture is trusted, only its authenticity check is skipped)',true);
  }catch(e){s.ok('fixture check ran: '+e.message,false);}
  const oldSrc=fixture.replace(/\b(_attLateCutoffFor|_isLatePunch|_attLateMinutes|getMyMonthSummary|_computeAttendanceRange|_computeOneRow)\b/g,'_old$1');
  const withOld=o=>{const a=mkApp(o);vm.runInContext(oldSrc,a.app.ctx);return a;};
  const A1=withOld({});                       // hrm.js + hrm-shifts.js
  const A2=withOld({shifts:false});           // hrm.js ALONE (legacy fallback)
  const rnd=rng(20261216);
  const polVariants=()=>{
    const p={};
    if(rnd()<.9)p.workingDaysPerMonth=26;
    const ds=pick(rnd,['09:00','10:30','','9:00',undefined,' 08:15 ','23:50',null]);if(ds!==undefined)p.defaultShiftStart=ds;
    const de=pick(rnd,['17:00','19:00',undefined]);if(de!==undefined)p.defaultShiftEnd=de;
    const g=pick(rnd,[0,15,30,45,'20',undefined,'abc',-5,null,30.5]);if(g!==undefined)p.lateGraceMinutes=g;
    const lc=pick(rnd,[undefined,true,false]);if(lc!==undefined)p.lateCutoffActive=lc;
    const n=pick(rnd,[3,5,undefined,0]);if(n!==undefined)p.lateCountBeforeAbsent=n;
    const off=pick(rnd,['absent','false','string','future','zero']);
    if(off==='false')p.shiftTemplatesActive=false;
    else if(off==='string')p.shiftTemplatesActive='true';
    else if(off==='future'){p.shiftTemplatesActive=true;p.shiftTemplatesFrom='2099-01-01';}
    else if(off==='zero'){p.shiftTemplatesActive=0;}
    if(rnd()<.5)p.shiftTemplates={cutting:{start:'07:00',end:'15:00',graceLate:5},office:{start:'12:00'},zzz:5};
    return p;
  };
  const empVariants=()=>EMP('g'+Math.floor(rnd()*1e6),'Employee G',{
    shiftStart:pick(rnd,['',undefined,'09:00','10:15','8:30',' 11:00 ','23:50','07:05']),
    shiftEnd:pick(rnd,['',undefined,'16:00']),
    department:pick(rnd,DEPT_TXT)});
  const dayList=days();
  let diffs=0,n1=0;const firstDiff=[];
  for(let i=0;i<4000;i++){
    const pol=polVariants(),emp=empVariants(),day=pick(rnd,dayList.concat(['',undefined]));
    if(day&&new Date(day+'T00:00:00').getDay()===0)continue;   // 18 Dec 2026 (Ammar): a Sunday arrival is never late, so the old rule no longer applies on a Sunday (own section below)
    A1.F.hrmPolicies=pol;A2.F.hrmPolicies=pol;
    const times=['00:00','08:59','09:00','09:30','09:31','10:00','10:30','10:31','11:30','23:59',hhmm(Math.floor(rnd()*1440))];
    const oc=A1.F._old_attLateCutoffFor(emp);
    if(A1.F._attLateCutoffFor(emp,day)!==oc||A2.F._attLateCutoffFor(emp,day)!==oc){diffs++;if(firstDiff.length<3)firstDiff.push(['cutoff',J(pol),J(emp),day,oc,A1.F._attLateCutoffFor(emp,day),A2.F._attLateCutoffFor(emp,day)]);}
    times.forEach(t=>{
      n1++;
      const p={time:t};
      const o1=A1.F._old_isLatePunch(p,emp),o2=A1.F._old_attLateMinutes(t,emp);
      if(A1.F._isLatePunch(p,emp,day)!==o1||A2.F._isLatePunch(p,emp,day)!==o1||A1.F._attLateMinutes(t,emp,day)!==o2||A2.F._attLateMinutes(t,emp,day)!==o2){diffs++;if(firstDiff.length<3)firstDiff.push(['punch',J(pol),J(emp),day,t]);}
    });
  }
  s.ok('4,000 random (policy, employee, day) cases and '+n1+' punches: new = old, with and without hrm-shifts.js',diffs===0,diffs?J(firstDiff):undefined);

  s.section('with the switch OFF the range, monthly summary, worker summary and payroll row equal the old code');
  const rt=(t)=>({time:t,type:'in',timestamp:'2026-12-01T'+t+':00'});
  const dayOf=m=>{const o={};Object.keys(m).forEach(k=>{o[k]={pA:rt(m[k])};});return o;};
  const DAYS={
    '2026-12-01':dayOf({101:'08:50',102:'09:31',103:'10:05',104:'11:00'}),
    '2026-12-02':dayOf({101:'09:31',102:'09:45',103:'09:00'}),
    '2026-12-03':dayOf({101:'09:59',102:'10:10',104:'10:31'}),
    '2026-12-04':dayOf({101:'09:20',102:'09:29',104:'12:00'}),   // (18 Dec 2026: Employee D's noon arrival moved here from the Sunday the 6th, a Sunday is no longer judged late)
    '2026-12-05':dayOf({101:'10:00',103:'10:31'}),
    '2026-12-07':dayOf({101:'09:35',102:'09:36',103:'09:37',104:'09:38'})
  };
  const EMPS=()=>[
    EMP('e1','Employee A',{k40UserId:'101',department:'Cutting'}),
    EMP('e2','Employee B',{k40UserId:'102',department:'Quality Check'}),
    EMP('e3','Employee C',{k40UserId:'103',department:'Customer Support',shiftStart:'10:00'}),
    EMP('e4','Employee D',{k40UserId:'104',department:'Ops'})
  ];
  const pols=[
    POLICY,
    Object.assign({},POLICY,{lateCountBeforeAbsent:2,lateGraceMinutes:15}),
    Object.assign({},POLICY,{shiftTemplatesActive:true,shiftTemplatesFrom:'2099-01-01',lateCountBeforeAbsent:2}),
    Object.assign({},POLICY,{shiftTemplatesActive:false,lateCountBeforeAbsent:5,defaultShiftStart:'10:00'}),
    Object.assign({},POLICY,{lateCutoffActive:false})
  ];
  for(let pi=0;pi<pols.length;pi++){
    const o={days:DAYS,employees:EMPS(),policies:pols[pi],page:'hrm-payroll'};
    const a=withOld(o),b=withOld(Object.assign({},o,{shifts:false}));
    const old1=await a.F._old_computeAttendanceRange('2026-12-01','2026-12-07',{today:'2026-12-10'});
    const new1=await a.F._computeAttendanceRange('2026-12-01','2026-12-07',{today:'2026-12-10'});
    const new2=await b.F._computeAttendanceRange('2026-12-01','2026-12-07',{today:'2026-12-10'});
    s.ok('policy #'+pi+': _computeAttendanceRange equal (with and without hrm-shifts.js)',J(old1.byEmp)===J(new1.byEmp)&&J(old1.byEmp)===J(new2.byEmp),J(old1.byEmp)+' vs '+J(new1.byEmp));
    const rowsOld=a.F.allEmployees.map(e=>a.F._old_computeOneRow(e,old1.byEmp[e._id],pols[pi],{cycle:'weekly',periodStart:'2026-12-01',periodEnd:'2026-12-07',month:'2026-12',label:'x'}));
    const rowsNew=a.F.allEmployees.map(e=>a.F._computeOneRow(e,new1.byEmp[e._id],pols[pi],{cycle:'weekly',periodStart:'2026-12-01',periodEnd:'2026-12-07',month:'2026-12',label:'x'}));
    const rowsNew2=b.F.allEmployees.map(e=>b.F._computeOneRow(e,new2.byEmp[e._id],pols[pi],{cycle:'weekly',periodStart:'2026-12-01',periodEnd:'2026-12-07',month:'2026-12',label:'x'}));
    s.ok('policy #'+pi+': _computeOneRow equal (lates collapse by 3, whatever the policy value says)',J(rowsOld)===J(rowsNew)&&J(rowsOld)===J(rowsNew2));
    const mine=await a.F.getMyMonthSummary('101'),theirs=await a.F._oldgetMyMonthSummary('101');
    s.ok('policy #'+pi+': the worker month summary is equal',J(mine)===J(theirs),J(mine)+' vs '+J(theirs));
    if(pi===0)s.ok('(not vacuous: the old code counted lates and present days for the worker, and lates in the range)',theirs.late>0&&theirs.present>0&&Object.keys(old1.byEmp).some(k=>old1.byEmp[k].late>0),J(theirs));
  }

  s.section('switch ON from a day: the range and the worker summary judge each day by its own date');
  {
    const o={days:{
      '2026-12-01':dayOf({101:'10:05'}),'2026-12-02':dayOf({101:'10:05'}),   // before the from date: company default 9:30, so late
      '2026-12-03':dayOf({101:'10:05'}),'2026-12-04':dayOf({101:'10:31'}),'2026-12-05':dayOf({101:'09:20'}) // from the 3rd: Quality Check 10:30
    },employees:[EMP('e1','Employee A',{k40UserId:'101',department:'Quality Check'})],policies:Object.assign({},POLON,{shiftTemplatesFrom:'2026-12-03'}),page:'hrm-payroll'};
    const a=mkApp(o);
    const r1=await a.F._computeAttendanceRange('2026-12-01','2026-12-05',{today:'2026-12-10'});
    s.eq('range: 2 lates before the from date (10:05 on the 1st and 2nd) + 1 after (10:31 on the 4th), not the 10:05 on the 3rd',r1.byEmp.e1.late,3);
    const w=await a.F.getMyMonthSummary('101');
    s.eq('worker summary: the same 3 lates',w.late,3);
    const offA=mkApp(Object.assign({},o,{policies:POLICY}));
    const r2=await offA.F._computeAttendanceRange('2026-12-01','2026-12-05',{today:'2026-12-10'});
    s.eq('switch off: 4 lates (10:05 x3 and 10:31 are all past 9:30)',r2.byEmp.e1.late,4);
  }

  // ═══════════════ 7. lateCountBeforeAbsent IS READ ═══════════════
  s.section('lateCountBeforeAbsent: read from the policy once the switch is on, 3 before, never below 1');
  const lc=(pol,day)=>SH.hshiftLateCount(pol,day);
  s.eq('OFF with a stored 5: still 3',lc(Object.assign({},POLICY,{lateCountBeforeAbsent:5}),MON),3);
  s.eq('ON with a stored 5: 5',lc(Object.assign({},POLON,{lateCountBeforeAbsent:5}),MON),5);
  s.eq('ON with nothing stored: 3',lc(POLON,MON),3);
  s.eq('ON but before the from date: 3',lc(Object.assign({},POLON,{shiftTemplatesFrom:'2026-12-10',lateCountBeforeAbsent:5}),'2026-12-09'),3);
  s.ok('ON with 0, -1, "x" or 2.5 stored: 3',[0,-1,'x',2.5].every(v=>lc(Object.assign({},POLON,{lateCountBeforeAbsent:v}),MON)===3));
  const row5=(pol,late,period)=>mkApp({policies:pol}).F._computeOneRow(EMP('a','A',{}),{present:10,late,absent:0},pol,period);
  const P5=Object.assign({},POLON,{lateCountBeforeAbsent:5});
  s.eq('payroll row ON, count 5: 5 lates = 1 day',row5(P5,5,{cycle:'monthly',periodStart:'2026-12-01',periodEnd:'2026-12-31',month:'2026-12',label:'Dec'}).lateAbsentEquivalent,1);
  s.eq('payroll row ON, count 5: 4 lates = 0 days',row5(P5,4,{cycle:'monthly',periodStart:'2026-12-01',periodEnd:'2026-12-31',month:'2026-12',label:'Dec'}).lateAbsentEquivalent,0);
  s.eq('payroll row ON, count 2: 4 lates = 2 days',row5(Object.assign({},POLON,{lateCountBeforeAbsent:2}),4,{cycle:'monthly',periodStart:'2026-12-01',periodEnd:'2026-12-31',month:'2026-12',label:'Dec'}).lateAbsentEquivalent,2);
  s.eq('payroll row OFF, stored 5: 3 lates = 1 day (as before)',row5(Object.assign({},POLICY,{lateCountBeforeAbsent:5}),3,{cycle:'monthly',periodStart:'2026-12-01',periodEnd:'2026-12-31',month:'2026-12',label:'Dec'}).lateAbsentEquivalent,1);
  s.eq('payroll row ON from 2026-12-20: a period ending 2026-12-15 still uses 3',row5(Object.assign({},P5,{shiftTemplatesFrom:'2026-12-20'}),3,{cycle:'fortnightly',periodStart:'2026-12-01',periodEnd:'2026-12-15',month:'2026-12',label:'x'}).lateAbsentEquivalent,1);
  s.ok('no hardcoded "/3)" is left in the late maths of js/hrm.js',!/Math\.floor\([^)]*\/3\)/.test(fs.readFileSync(path.join(ROOT,'js/hrm.js'),'utf8')));

  // ═══════════════ 8. THE "NO SHIFT ASSIGNED" LIST ═══════════════
  s.section('"no shift assigned": active people on the company default');
  const list=SH.hshiftUnassigned([
    EMP('a','Employee A',{department:'Cutting'}),
    EMP('b','Employee B',{department:'Ops'}),
    EMP('c','Employee C',{department:''}),
    EMP('d','Employee D',{department:'Ops',shiftStart:'10:00'}),
    EMP('e','Employee E',{department:'Ops',status:'inactive'}),
    EMP('f','Employee F',{department:undefined})
  ],POLICY);
  s.eq('B, C and F are listed (sorted), A matched, D has a shift of their own, E left',list.map(u=>u.name).join(','),'Employee B,Employee C,Employee F');
  s.ok('the reason names the department as typed, or says there is none',list[0].reason==='Department "Ops" is not on the list'&&list[1].reason==='No department');

  // ═══════════════ 9. STRICT SAVE CHECK ═══════════════
  s.section('a save is strict: every field valid or the whole save is refused');
  const good=()=>{const o={};SH.HSHIFT_TEMPLATE_ORDER.forEach(k=>{const t=clone(SH.HSHIFT_DEFAULT_TEMPLATES[k]);delete t.label;o[k]=t;});return o;};
  s.ok('the defaults pass',SH.hshiftValidateTemplates(good()).ok);
  const tryBad=(f)=>{const g=good();f(g);return SH.hshiftValidateTemplates(g);};
  s.ok('a start that is not a time is refused, naming the department',/Cutting: start/.test(tryBad(g=>{g.cutting.start='9am';}).errors[0]));
  s.ok('an end not after the start is refused',!tryBad(g=>{g.office.end='08:00';}).ok);
  s.ok('lunch minutes out of range',!tryBad(g=>{g.cutting.lunchMinutes=500;}).ok);
  s.ok('late grace not a whole number',!tryBad(g=>{g.cutting.graceLate=NaN;}).ok&&!tryBad(g=>{g.cutting.graceLate=1.5;}).ok);
  s.ok('no work day ticked',!tryBad(g=>{g.cutting.workDays=[];}).ok);
  s.ok('a chai break with no minutes',!tryBad(g=>{g.cutting.chai=[{at:'11:00',minutes:NaN}];}).ok);
  s.ok('a missing template',!SH.hshiftValidateTemplates({cutting:good().cutting}).ok);
  s.ok('a saved value drops the display label and sorts the work days',(()=>{const g=good();g.cutting.workDays=[6,1,2,3,4,5];const v=SH.hshiftValidateTemplates(g);return v.ok&&J(v.value.cutting.workDays)===J([1,2,3,4,5,6]);})());

  // ═══════════════ 10. THE POLICY ENGINE PAGE ═══════════════
  s.section('Policy Engine: the section, the two new toggles, and a logged save');
  const pg=mkApp({policies:POLICY,page:'hrm-policy'});
  const html=pg.F.renderPolicyEnginePage();
  s.ok('the page carries "Shift timings by department" and all six templates',/Shift timings by department/.test(html)&&SH.HSHIFT_TEMPLATE_ORDER.every(k=>html.indexOf('id="hs-'+k+'-start"')>0));
  s.ok('it carries the Shift Templates Active and From cards (pol-shiftTemplatesActive, pol-shiftTemplatesFrom)',html.indexOf('id="pol-shiftTemplatesActive"')>0&&html.indexOf('id="pol-shiftTemplatesFrom"')>0);
  s.ok('it says it is OFF, and times read 12-hour (9:00 am to 7:00 pm)',/Shift templates are OFF/.test(html)&&/9:00 am to 7:00 pm/.test(html)&&!/Currently 19:00/.test(html));
  s.ok('the "no shift assigned" card is on the page',/No shift assigned \(\d+\)/.test(html));
  s.ok('an owner gets the Save button',html.indexOf('hshiftSaveTemplates()')>0);
  const ro=mkApp({policies:POLICY,page:'hrm-policy',session:MANAGER}).F.renderPolicyEnginePage();
  s.ok('a manager sees the section read-only: no Save, inputs disabled',ro.indexOf('hshiftSaveTemplates()')<0&&/id="hs-cutting-start" value="09:00" disabled/.test(ro));
  s.ok('the page without hrm-shifts.js is still the old page',!/Shift timings by department/.test(mkApp({policies:POLICY,page:'hrm-policy',shifts:false}).F.renderPolicyEnginePage()));

  // fill the form like an owner and save
  const prompts=[];
  const sv=mkApp({policies:POLICY,page:'hrm-policy',globals:{prompt:q=>{prompts.push(q);return 'Cutting starts at 8:30 am now';}}});
  const setEl=(id,v)=>{const el=sv.app.el(id);el.value=v;return el;};
  SH.HSHIFT_TEMPLATE_ORDER.forEach(k=>{
    const t=SH.HSHIFT_DEFAULT_TEMPLATES[k];
    setEl('hs-'+k+'-start',k==='cutting'?'08:30':t.start);setEl('hs-'+k+'-end',t.end);setEl('hs-'+k+'-lunchStart',t.lunchStart);setEl('hs-'+k+'-lunchMinutes',String(t.lunchMinutes));
    setEl('hs-'+k+'-chai0at',t.chai[0].at);setEl('hs-'+k+'-chai0min',String(t.chai[0].minutes));setEl('hs-'+k+'-chai1at',t.chai[1].at);setEl('hs-'+k+'-chai1min',String(t.chai[1].minutes));
    setEl('hs-'+k+'-graceLate',String(t.graceLate));setEl('hs-'+k+'-graceEarly',String(t.graceEarly));
    for(let d=0;d<=6;d++)sv.app.el('hs-'+k+'-d'+d).checked=t.workDays.indexOf(d)>=0;
  });
  await sv.app.ctx.window.hshiftSaveTemplates();
  for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r));
  const stored=(sv.db.get('hrm_policies/main')||{}).shiftTemplates;
  s.ok('the policy document now holds shiftTemplates with Cutting at 08:30',stored&&stored.cutting&&stored.cutting.start==='08:30'&&stored.office.start==='09:00',J(stored&&stored.cutting));
  s.ok('no display label is stored',stored&&!stored.cutting.label);
  s.ok('the owner was asked for a reason naming Cutting',prompts.length===1&&/Cutting/.test(prompts[0])&&!/Office/.test(prompts[0]));
  const byCol=c=>sv.db.log.plain.filter(w=>w.path.indexOf(c+'/')===0).map(w=>sv.db.get(w.path)).filter(Boolean);
  const logs=byCol('policy_change_log');
  s.ok('one policy_change_log row, key shiftTemplates, with the reason',logs.length===1&&logs[0].policyKey==='shiftTemplates'&&logs[0].reason==='Cutting starts at 8:30 am now');
  const notes=byCol('hrm_notifications');
  s.ok('the notification is a short sentence in 12-hour time, not a JSON dump',notes.length>=1&&/Cutting 8:30 am to 7:00 pm/.test(notes[0].message)&&notes[0].message.indexOf('{')<0,notes[0]&&notes[0].message);
  s.ok('after the save the in-memory policy reads Cutting at 08:30',SH.hshiftPolicy(sv.F.hrmPolicies).templates.cutting.start==='08:30');
  // an unchanged save and a bad save write nothing
  const before=sv.db.log.plain.length;
  await sv.app.ctx.window.hshiftSaveTemplates();
  s.ok('saving with no change says so and writes nothing',sv.db.log.plain.length===before&&sv.toasts.slice(-1)[0]&&/No change/.test(sv.toasts.slice(-1)[0].msg||sv.toasts.slice(-1)[0]));
  setEl('hs-office-end','08:00');
  await sv.app.ctx.window.hshiftSaveTemplates();
  s.ok('an invalid save (Office ends before it starts) is refused and writes nothing',sv.db.log.plain.length===before);
  const mg=mkApp({policies:POLICY,page:'hrm-policy',session:MANAGER});
  await mg.app.ctx.window.hshiftSaveTemplates();
  s.ok('a manager cannot save (owners only), nothing written',mg.db.log.plain.length===0);

  // ═══════════════ 11. THE EMPLOYEE FORM DROPDOWN ═══════════════
  s.section('employee form: a department dropdown that never blanks what is stored');
  const sel=(v)=>SH.hshiftDeptSelectHTML(v,'ef-department');
  s.ok('it offers Not set and the eight departments (Cleaning added)',(sel('').match(/<option/g)||[]).length===9&&/id="ef-department"/.test(sel('')));
  s.ok('a stored "cutting " selects Cutting and adds no extra option',/<option value="Cutting" selected>/.test(sel('cutting '))&&(sel('cutting ').match(/<option/g)||[]).length===9);
  s.ok('a stored "Ops" is kept as "(as typed)" and selected',/<option value="Ops" selected>Ops \(as typed\)<\/option>/.test(sel('Ops')));
  s.ok('a hostile stored value is escaped',!/<img/.test(sel('<img src=x onerror=1>'))&&/&lt;img/.test(sel('<img src=x onerror=1>')));
  s.ok('no stored value selects Not set',!/selected/.test(sel('')));
  const fsrc=fs.readFileSync(path.join(ROOT,'js/hrm.js'),'utf8');
  s.ok('js/hrm.js draws the dropdown through hshiftDeptSelectHTML, with the old text box as the fallback',/hshiftDeptSelectHTML\(e\?\.department\|\|'','ef-department',_hrmEsc\)/.test(fsrc)&&/<input id="ef-department"/.test(fsrc));

  // ═══════════════ 12. SOURCE RULES ═══════════════
  s.section('source: the new file is a plain classic script');
  const shsrc=fs.readFileSync(path.join(ROOT,'js/hrm-shifts.js'),'utf8');
  s.ok('no import / export statements',!/^\s*(import|export)\s/m.test(shsrc));
  s.ok('the pure half never reads the clock (everything above the "browser only" marker; the excuse writer below it stamps its own time)',!/Date\.now\(|new Date\(\)/.test(shsrc.slice(0,shsrc.indexOf('(browser only)'))));
  s.ok('every top-level name is hshift / HSHIFT / _hshift (plus resolveShift)',(()=>{
    const names=[];const re=/^(?:async\s+)?(?:function|const|let|var)\s+([A-Za-z0-9_$]+)/gm;let m3;while((m3=re.exec(shsrc)))names.push(m3[1]);
    const bad=names.filter(n=>!/^(_?hshift|_?HSHIFT)/.test(n)&&n!=='resolveShift');return bad.length===0;})());
  s.ok('the policy defaults equal HRM_DEFAULT_POLICIES (start, end, grace)',(()=>{
    const a=mkApp({});const P=a.app.run('HRM_DEFAULT_POLICIES');return P.defaultShiftStart===SH.HSHIFT_COMPANY_START&&P.defaultShiftEnd===SH.HSHIFT_COMPANY_END&&P.lateGraceMinutes===SH.HSHIFT_COMPANY_GRACE&&P.lateCountBeforeAbsent===3;})());
  s.ok('resolveShift (the plan\'s name) reads the loaded policy',(()=>{const a=mkApp({policies:POLON});const r2=a.F.resolveShift(EMP('a','A',{department:'Quality Check'}),MON);return r2.start==='10:00'&&r2.source==='department';})());
  s.ok('every late check in js/hrm.js goes through _attLateCutoffFor (no other `.time>` late compare)',(()=>{
    const hs=fsrc.match(/p\.time>cut/g)||[];return hs.length===1&&(fsrc.match(/function _attLateCutoffFor/g)||[]).length===1;})());

  s.section('Policy Engine card: stored departments under the template they use');
  s.ok('hshiftDeptGroups: stored template, custom, none, and a built-in moved by a stored shift',(()=>{
    const doc={names:['Embroidery','Pressing','Packing'],shifts:{Embroidery:'office',Pressing:'custom',Cutting:'office'},custom:{Pressing:{start:'07:00',end:'15:00',lunchMinutes:30}}};
    const g=SH.hshiftDeptGroups(SH.hshiftPolicy({deptShifts:doc}),doc);
    return g.byTemplate.office.indexOf('Embroidery')>=0&&g.byTemplate.office.indexOf('Cutting')>=0&&g.byTemplate.cutting.length===0
      &&g.custom.length===1&&g.custom[0].name==='Pressing'&&g.custom[0].start==='07:00'&&g.useDefault.length===1&&g.useDefault[0]==='Packing';})());
  s.ok('hshiftDeptGroups: no stored doc = the built-in table only',(()=>{
    const g=SH.hshiftDeptGroups(SH.hshiftPolicy({}),null);
    return g.byTemplate.cutting.join()==='Cutting'&&g.byTemplate.office.join()==='Customer Support,E-Commerce'&&!g.custom.length&&!g.useDefault.length;})());
  s.ok('the section shows the Custom and Uses default cards with the stored departments',(()=>{
    const doc={names:['Embroidery','Packing'],shifts:{Pressing:'custom'},custom:{Pressing:{start:'07:00',end:'15:00',lunchMinutes:30}}};
    SH.hshiftSetDeptDoc(doc);
    try{const h=SH.hshiftSectionHTML();return h.indexOf('Custom (1)')>=0&&h.indexOf('Pressing')>=0&&h.indexOf('Uses default (2)')>=0&&h.indexOf('Embroidery')>=0;}finally{SH.hshiftSetDeptDoc(null);}})());

  s.section('a person request with no dates is standing (from the Karachi day it was decided, no end)');
  s.ok('standing person request: not before the decision day, then open-ended, only for that person; a later one replaces it; one date only is unusable',(()=>{
    const rq=(id,emp,shift,decidedAt,o)=>Object.assign({_id:id,employeeId:emp,shift,status:'approved',fromDate:'',toDate:'',decidedAt,createdAt:1},o||{});
    const d1=Date.parse('2026-12-21T10:00:00+05:00'),d2=Date.parse('2026-12-24T10:00:00+05:00');
    const l=[rq('a','e1','office',d1),rq('b','e1','cutting',d2)];
    const f=(id,day,ls)=>{const r=SH.hshiftRequestFor(ls||l,id,day,'');return r?r._id:null;};
    const half=[rq('h','e1','office',d1,{fromDate:'2026-12-20'})];
    return f('e1','2026-12-20')===null&&f('e1','2026-12-21')==='a'&&f('e1','2026-12-25')==='b'&&f('e1','2031-01-01')==='b'&&f('e2','2026-12-25')===null
      &&f('e1','2026-12-22',half)===null&&SH.hshiftRequestTouches(l[0],'2027-03-01','2027-03-31')===true&&SH.hshiftRequestTouches(l[0],'2026-11-01','2026-12-20')===false
      &&SH.hshiftRequestIssues([rq('x','e1','office',0)]).map(i=>i.kind).join()==='bad_dates';})());

  return s;
};
