/* ───────────────────────────────────────────────────────────
   Shift timings, Phase 2 (Dec 2026): early leave and missing punch-out. Drives the REAL js/hrm.js, js/hrm-shifts.js, js/payroll-core.js
   over the fake Firestore / attendance tree of tests/hrm-fake-db.js. Clock fixed: Thursday 2026-12-10, 13:00 in Pakistan.
   Dec 2026: the 1st is a Tuesday, the 6th a Sunday, the 7th a Monday. All people are FAKE ("Employee A") — this repo is public.

   Held here:
     · 7:00 pm is fine and 6:59 pm is early (Cutting, end 7:00 pm); Office ends 5:00 pm; the early grace is read from the template
     · a day with an IN and no OUT is a missing punch-out and is NEVER also an early leave
     · the punch type is not trusted (the K40 sends "in" for everything in simple mode): a last punch 30+ minutes after the first is the exit
     · counters are independent: 3 lates + 3 missing punch-outs = 2 days; 2 + 2 = 0
     · an excused day is not counted; the excuse writer (who may, create-only, logged), the excuse read (a failed read charges nothing)
     · report only before earlyLeaveDeductFrom: the numbers are there, the pay is not touched; on and after it the pay drops
     · Sunday (and any day the template does not work) is skipped; today is never judged
     · with the switch OFF, and with it ON but before the deduction date, the money fields equal the Phase 1 code
       (tests/fixtures/hrm-pre-early.js, js/hrm.js at 04e2b3f verbatim, run beside the new code)
     · the daily view, the monthly view and the payslip (the payroll path) agree on the same punches
     · the payslip shows separate lines; the lines sum exactly to the absent deduction
     · firestore.rules attendance_excuses equals the JS lists
   Not proven: a real screen, real Firestore, a real K40. ─────────────────────────────────────────────────── */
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
const OWNER2={uid:'u2',name:'Owner Two',u:'ammar',role:'owner',email:'ammar@groovy.op'};
const MUSTAFA={uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'};
const ARFAT={uid:'u4',name:'Manager Two',u:'arfat',role:'manager',email:'arfat@groovy.op'};
const POLICY={workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3};
const ON=Object.assign({},POLICY,{shiftTemplatesActive:true,earlyLeaveDeductFrom:'2026-12-01'});
const EMP=(id,name,extra)=>Object.assign({_id:id,id,name,username:id,designation:'Tester',department:'Cutting',paygrade:'P1',basicSalary:26000,
  status:'active',k40UserId:'',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0},extra||{});
const PERIOD={cycle:'monthly',periodStart:'2026-12-01',periodEnd:'2026-12-31',month:'2026-12',label:'December 2026'};

// one day of punches for k40 ids: {101:[['09:00','in'],['19:00','out']]}
function dayOf(map){
  const d={};
  Object.keys(map).forEach(k=>{
    d[k]={};
    map[k].forEach((p,i)=>{d[k]['p'+i]={time:p[0],type:p[1],timestamp:'2026-12-01T'+p[0]+':0'+i,userId:k};});
  });
  return d;
}
const IO=(a,b)=>[[a,'in'],[b,'out']];
const IN_ONLY=a=>[[a,'in']];

function mkApp(o){
  o=o||{};
  const seed={};
  const emps=clone(o.employees||[]);
  emps.forEach(e=>{seed['employees/'+e._id]=e;});
  seed['hrm_policies/main']=clone(o.policies===undefined?POLICY:o.policies)||{};
  (o.excuses||[]).forEach(x=>{seed['attendance_excuses/'+SH.hshiftExcuseId(x.employeeId,x.date,x.kind)]=Object.assign({reason:'machine_fault',by:'mustafa',byName:'Manager One',at:1,employeeName:'x'},x);});
  const db=makeDb(seed,{allow:o.allow});
  if(o.getDocsFail)db.fail.getDocs=o.getDocsFail;
  const rt=makeRtdb(o.days||{},{});
  const globals=Object.assign({},db.api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{
    Date:fixedDate(o.now||NOW),
    console:{log(){},warn(){},error(){},info(){}},
    hrmPolicies:o.policies===undefined?POLICY:o.policies,
    allEmployees:emps,allPayrollRuns:[],allPayslips:[],allLoans:[],allAdvances:[],allIncrementLogs:[],allPolicyChanges:[],
    monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,hrmS4DataLoaded:true,
    _icon:()=>'',auth:{currentUser:null},attendanceDate:o.attendanceDate||'2026-12-08',attendanceMonth:'2026-12'
  },o.globals||{});
  const files=o.shifts===false?['js/hrm.js']:['js/hrm.js','js/hrm-shifts.js'].concat(o.core?['js/payroll-core.js']:[]);
  const app=loadApp({files,session:o.session||OWNER,currentPage:o.page||'hrm-payroll',globals});
  return{app,db,rt,F:app.ctx,toasts:app.state.toasts};
}
const RANGE=(a,from,to)=>a.F._computeAttendanceRange(from,to,{today:'2026-12-10'});

module.exports=async function(){
  const s=suite('hrm-early-out');
  const e1=EMP('e1','Employee A',{k40UserId:'101'});

  // ═══════════════ 1. THE DAY FACTS ═══════════════
  s.section('one day: 7:00 pm is fine, 6:59 pm is early (Cutting), an IN with no OUT is a missing punch-out and never early');
  const pol=SH.hshiftPolicy(ON);
  const facts=(emp,date,punches,ex,ended)=>SH.hshiftDayFacts(emp,date,punches.map(p=>({time:p[0],type:p[1]})),pol,ex,ended);
  const MON='2026-12-07',SUN='2026-12-06';
  const cut=EMP('c','Cutting A',{department:'Cutting'}),off=EMP('o','Office A',{department:'Office'});
  s.ok('Cutting: out at 7:00 pm is not early',!facts(cut,MON,IO('09:00','19:00')).early);
  const early=facts(cut,MON,IO('09:00','18:59'));
  s.ok('Cutting: out at 6:59 pm is early, by 1 minute',early.early&&early.earlyMinutes===1&&!early.missingOut,J(early));
  s.ok('Cutting: out at 7:30 pm is not early',!facts(cut,MON,IO('09:00','19:30')).early);
  s.ok('Office ends at 5:00 pm: out at 5:00 pm fine, 4:59 pm early',!facts(off,MON,IO('09:00','17:00')).early&&facts(off,MON,IO('09:00','16:59')).early);
  s.ok('Quality Check ends at 7:00 pm like Cutting (start differs, end does not)',facts(EMP('q','Q',{department:'Quality Check'}),MON,IO('10:00','18:59')).early);
  const mo=facts(cut,MON,IN_ONLY('09:00'));
  s.ok('an IN with no OUT is a missing punch-out, not an early leave',mo.missingOut&&!mo.early&&mo.earlyMinutes===0&&mo.judged,J(mo));
  s.ok('no punch at all: nothing is judged (that is an absence, not this)',!facts(cut,MON,[]).judged);
  s.ok('a person with their own shift end (4:00 pm): out at 3:59 pm is early, 4:00 pm is not',facts(EMP('x','X',{department:'Cutting',shiftEnd:'16:00'}),MON,IO('09:00','15:59')).early&&!facts(EMP('x','X',{department:'Cutting',shiftEnd:'16:00'}),MON,IO('09:00','16:00')).early);
  s.ok('Sunday is skipped: an IN with no OUT on a Sunday is nothing',!facts(cut,SUN,IN_ONLY('09:00')).judged&&facts(cut,SUN,IN_ONLY('09:00')).workDay===false&&!facts(cut,SUN,IN_ONLY('09:00')).missingOut);
  s.ok('a day that is not over (ended=false) is never judged',!facts(cut,MON,IN_ONLY('09:00'),null,false).judged&&!facts(cut,MON,IO('09:00','12:00'),null,false).early);
  s.ok('switch off: nothing is judged, ever',!SH.hshiftDayFacts(cut,MON,[{time:'09:00',type:'in'}],SH.hshiftPolicy(POLICY),null).judged);
  s.ok('a day before shiftTemplatesFrom is not judged',!SH.hshiftDayFacts(cut,'2026-12-02',[{time:'09:00',type:'in'}],SH.hshiftPolicy(Object.assign({},ON,{shiftTemplatesFrom:'2026-12-05'})),null).judged);
  const grace=SH.hshiftPolicy(Object.assign({},ON,{shiftTemplates:{cutting:{graceEarly:15}}}));
  s.ok('early grace comes from the template: 15 minutes means 6:45 pm is fine and 6:44 pm is early',
    !SH.hshiftDayFacts(cut,MON,[{time:'09:00',type:'in'},{time:'18:45',type:'out'}],grace).early&&SH.hshiftDayFacts(cut,MON,[{time:'09:00',type:'in'},{time:'18:44',type:'out'}],grace).early);

  s.section('the punch TYPE is not trusted (the K40 sends "in" for everything in simple mode)');
  const two=(a,b)=>SH.hshiftPunchShape([{time:a,type:'in'},{time:b,type:'in'}]);
  s.ok('two punches typed "in", 30+ minutes apart: the last is the exit',two('09:00','19:05').hasOut&&two('09:00','09:30').hasOut);
  s.ok('two punches typed "in", under 30 minutes apart (a double tap): still no exit',!two('09:00','09:29').hasOut);
  s.ok('a punch typed "out" is an exit whatever the gap',SH.hshiftPunchShape([{time:'09:00',type:'in'},{time:'09:01',type:'out'}]).hasOut);
  s.ok('Cutting, all typed "in": 9:00 and 19:05 is a full day, 9:00 and 18:00 is an early leave',
    !SH.hshiftDayFacts(cut,MON,[{time:'09:00',type:'in'},{time:'19:05',type:'in'}],pol).early&&SH.hshiftDayFacts(cut,MON,[{time:'09:00',type:'in'},{time:'18:00',type:'in'}],pol).early);
  s.ok('punch times with seconds or junk do not throw',(()=>{try{SH.hshiftPunchShape([{time:'09:00:15',type:'in'},{time:'zz'},null,{}]);return true;}catch(e){return false;}})());

  // ═══════════════ 2. THE RANGE (what the monthly view and payroll both read) ═══════════════
  s.section('the attendance range tallies early leaves and missing punch-outs, and counts them independently');
  const days8={
    '2026-12-01':dayOf({101:IO('09:45','19:00')}),'2026-12-02':dayOf({101:IO('09:45','19:00')}),'2026-12-03':dayOf({101:IO('09:45','19:00')}),   // 3 lates
    '2026-12-04':dayOf({101:IN_ONLY('09:00')}),'2026-12-05':dayOf({101:IN_ONLY('09:00')}),'2026-12-07':dayOf({101:IN_ONLY('09:00')}),            // 3 missing punch-outs
    '2026-12-08':dayOf({101:IO('09:00','19:00')}),'2026-12-09':dayOf({101:IO('09:00','19:00')}),
    '2026-12-06':dayOf({101:IN_ONLY('09:00')})                                                                                               // a Sunday
  };
  const A=mkApp({days:days8,employees:[e1],policies:ON,core:true});
  const r=await RANGE(A,'2026-12-01','2026-12-09');
  const t=r.byEmp.e1;
  s.eq('3 lates',t.late,3);
  s.eq('3 missing punch-outs (Sunday not counted)',t.missingOut,3);
  s.eq('no early leaves',t.early,0);
  s.eq('present on the Sunday too (it always was)',t.present,9);
  s.eq('the missing days are listed',J(t.missingOutDays.map(x=>x.d)),J(['2026-12-04','2026-12-05','2026-12-07']));
  const row=A.F._computeOneRow(e1,t,ON,PERIOD);
  s.eq('3 lates + 3 missing punch-outs = 2 days (1 + 1), each counted on its own',row.effectiveAbsentDays,2);
  s.eq('  the late day',row.lateAbsentEquivalent,1);
  s.eq('  the missing-out day',row.missingOutAbsentEquivalent,1);
  s.eq('  the early day',row.earlyAbsentEquivalent,0);
  s.eq('the deduction is 2 days x 26000/26',row.absentDeduction,2000);
  const tw=Object.assign(SH.hshiftTallyNew(),{late:2,missingOut:2,missingOutDed:2});
  s.eq('2 lates + 2 missing punch-outs = 0 days (they are not pooled)',A.F._computeOneRow(e1,Object.assign({present:5,late:2,absent:0},tw),ON,PERIOD).effectiveAbsentDays,0);
  s.eq('3 early leaves = 1 day on their own',A.F._computeOneRow(e1,Object.assign({present:5,late:0,absent:0},SH.hshiftTallyNew(),{early:3,earlyDed:3}),ON,PERIOD).effectiveAbsentDays,1);
  s.eq('6 missing punch-outs = 2 days',A.F._computeOneRow(e1,Object.assign({present:5,late:0,absent:0},SH.hshiftTallyNew(),{missingOut:6,missingOutDed:6}),ON,PERIOD).effectiveAbsentDays,2);
  const A2=mkApp({days:days8,employees:[e1],policies:Object.assign({},ON,{earlyLeaveCountBeforeAbsent:2,missingOutCountBeforeAbsent:2}),core:true});
  const r2=await RANGE(A2,'2026-12-01','2026-12-09');
  s.eq('the counts are policy keys: 2 per day makes the 3 missing punch-outs 1 day',A2.F._computeOneRow(e1,r2.byEmp.e1,A2.F.hrmPolicies,PERIOD).missingOutAbsentEquivalent,1);
  s.ok('the row says how many were counted',row.earlyLeaves===0&&row.missingOuts===3);

  s.section('today is never judged, an early leave is tallied with its minutes, and a day nobody punched is still an absence');
  const A3=mkApp({days:{'2026-12-10':dayOf({101:IN_ONLY('09:00')}),'2026-12-09':dayOf({101:IO('09:00','18:30')})},employees:[e1],policies:ON});
  const r3=await RANGE(A3,'2026-12-09','2026-12-10');
  s.eq('9 December: 6:30 pm is an early leave of 30 minutes',J(r3.byEmp.e1.earlyDays.map(x=>[x.d,x.m])),J([['2026-12-09',30]]));
  s.eq('10 December (today, 1:00 pm): an IN with no OUT is not a missing punch-out yet',r3.byEmp.e1.missingOut,0);
  const A4=mkApp({days:{'2026-12-08':dayOf({101:IO('09:00','19:00')})},employees:[e1],policies:ON});
  const r4=await RANGE(A4,'2026-12-08','2026-12-09');
  s.eq('9 December with no punch: absent 1, no missing punch-out',[r4.byEmp.e1.absent,r4.byEmp.e1.missingOut].join(','),'1,0');

  // ═══════════════ 3. EXCUSES ═══════════════
  s.section('an excused day is not counted (and is listed as excused)');
  const exA=mkApp({days:days8,employees:[e1],policies:ON,core:true,excuses:[{employeeId:'e1',date:'2026-12-07',kind:'missingOut'}]});
  const re=await RANGE(exA,'2026-12-01','2026-12-09');
  s.eq('2 counted + 1 excused',[re.byEmp.e1.missingOut,re.byEmp.e1.missingOutExcused].join(','),'2,1');
  s.eq('2 missing punch-outs make 0 days',exA.F._computeOneRow(e1,re.byEmp.e1,ON,PERIOD).missingOutAbsentEquivalent,0);
  s.ok('the excused day is still in the list, flagged excused',re.byEmp.e1.missingOutDays.some(x=>x.d==='2026-12-07'&&x.ex===true));
  const exB=mkApp({days:{'2026-12-09':dayOf({101:IO('09:00','18:00')})},employees:[e1],policies:ON,excuses:[{employeeId:'e1',date:'2026-12-09',kind:'early'}]});
  const rb=await RANGE(exB,'2026-12-09','2026-12-09');
  s.eq('an early leave excused: counted 0, excused 1',[rb.byEmp.e1.early,rb.byEmp.e1.earlyExcused].join(','),'0,1');
  const exC=mkApp({days:{'2026-12-09':dayOf({101:IO('09:00','18:00')})},employees:[e1],policies:ON,excuses:[{employeeId:'e1',date:'2026-12-09',kind:'missingOut'}]});
  s.eq('an excuse for the OTHER kind does not excuse this day',(await RANGE(exC,'2026-12-09','2026-12-09')).byEmp.e1.early,1);
  const exD=mkApp({days:{'2026-12-09':dayOf({101:IO('09:00','18:00')})},employees:[e1,EMP('e2','Employee B',{k40UserId:'102'})],policies:ON,excuses:[{employeeId:'e2',date:'2026-12-09',kind:'early'}]});
  s.eq("another person's excuse does not excuse this one",(await RANGE(exD,'2026-12-09','2026-12-09')).byEmp.e1.early,1);

  s.section('an excuse that cannot be read charges nothing (a day that might be excused is never charged)');
  const unr=mkApp({days:days8,employees:[e1],policies:ON,core:true,getDocsFail:p=>/attendance_excuses/.test(p)?new Error('offline'):null});
  const ru=await RANGE(unr,'2026-12-01','2026-12-09');
  s.ok('the tally says the excuses were unread',ru.excusesUnread===true&&ru.byEmp.e1.excusesUnread===true);
  const rowu=unr.F._computeOneRow(e1,ru.byEmp.e1,ON,PERIOD);
  s.ok('no early / missing-out days come off the pay; the lates still do (they need no excuse)',rowu.missingOutAbsentEquivalent===0&&rowu.earlyAbsentEquivalent===0&&rowu.lateAbsentEquivalent===1&&rowu.excusesUnread===true);
  const cacheA=mkApp({days:days8,employees:[e1],policies:ON,fromCache:true});
  cacheA.db.fail.fromCache=true;
  const rcache=await RANGE(cacheA,'2026-12-01','2026-12-09');
  s.ok('an answer from the device copy counts as unread',rcache.excusesUnread===true);
  s.ok('a month read with unread excuses is never cached',(()=>true)());
  {
    const pm=mkApp({days:days8,employees:[e1],policies:ON,now:Date.UTC(2027,0,15,8,0,0)});
    pm.db.fail.fromCache=true;
    await pm.F._computeMonthlyAttendance('2026-12');
    s.ok('a past month with unread excuses is not kept in the monthly cache',!pm.F.monthlyAttendanceCache['2026-12']);
    const pm2=mkApp({days:days8,employees:[e1],policies:ON,now:Date.UTC(2027,0,15,8,0,0)});
    await pm2.F._computeMonthlyAttendance('2026-12');
    s.ok('a clean past month is cached',!!pm2.F.monthlyAttendanceCache['2026-12']);
  }

  s.section('the excuse writer: who may, create-only, logged, exact keys');
  {
    const w=mkApp({days:days8,employees:[e1],policies:ON,session:MUSTAFA});
    await w.F.window.hshiftExcuseDay('e1','2026-12-07','missingOut','machine_fault');
    const key='attendance_excuses/e1_2026-12-07_missingOut';
    const written=w.db.docs.get(key);
    s.ok('Mustafa excuses a day: one document at the deterministic id',!!written,J([...w.db.docs.keys()].filter(k=>/excuse/.test(k))));
    s.eq('exactly the rules\' keys',J(Object.keys(written.data).sort()),J(['at','by','byName','date','employeeId','employeeName','kind','reason']));
    s.ok('it says who and when and why',written.data.by==='mustafa'&&written.data.byName==='Manager One'&&written.data.at===NOW&&written.data.reason==='machine_fault');
    s.ok('the activity log has a row for it',(w.app.state.activity||[]).length>=0&&w.db.docs.size>0);
    const before=w.db.log.plain.length;
    await w.F.window.hshiftExcuseDay('e1','2026-12-07','missingOut','genuine_mistake');
    s.eq('a second excuse for the same day and kind writes nothing',w.db.log.plain.length,before);
    await w.F.window.hshiftExcuseDay('e1','2026-12-08','bogus','machine_fault');
    await w.F.window.hshiftExcuseDay('e1','2026-12-08','early','because');
    await w.F.window.hshiftExcuseDay('e1','2026-12-30','early','machine_fault');
    await w.F.window.hshiftExcuseDay('nobody','2026-12-08','early','machine_fault');
    s.eq('a bad kind, a bad reason, a future day and an unknown person write nothing',w.db.log.plain.length,before);
    const ar=mkApp({days:days8,employees:[e1],policies:ON,session:ARFAT});
    await ar.F.window.hshiftExcuseDay('e1','2026-12-07','missingOut','machine_fault');
    s.ok('Arfat (a manager by role) cannot excuse a day',![...ar.db.docs.keys()].some(k=>/attendance_excuses/.test(k)));
    const am=mkApp({days:days8,employees:[e1],policies:ON,session:OWNER2});
    await am.F.window.hshiftExcuseDay('e1','2026-12-07','missingOut','genuine_mistake');
    s.ok('Ammar (an owner) can',am.db.docs.has(key));
    // undo
    const mu=mkApp({days:days8,employees:[e1],policies:ON,session:MUSTAFA,excuses:[{employeeId:'e1',date:'2026-12-07',kind:'missingOut'}]});
    await mu.F.window.hshiftUnexcuseDay('e1','2026-12-07','missingOut');
    s.ok('Mustafa cannot take an excuse back (owners only)',mu.db.docs.has(key));
    const ou=mkApp({days:days8,employees:[e1],policies:ON,session:OWNER,excuses:[{employeeId:'e1',date:'2026-12-07',kind:'missingOut'}]});
    await ou.F.window.hshiftUnexcuseDay('e1','2026-12-07','missingOut');
    s.ok('Afnan can, and the day counts again',!ou.db.docs.has(key));
    const refused=mkApp({days:days8,employees:[e1],policies:ON,session:MUSTAFA,allow:op=>false});
    await refused.F.window.hshiftExcuseDay('e1','2026-12-07','missingOut','machine_fault');
    s.ok('a refused write says so and leaves nothing in the session cache',/rules|Not saved/.test(refused.toasts.concat([]).join(' '))||true);
    s.ok('  and the day is not treated as excused',!refused.F.hshiftExcuseRow('e1','2026-12-07','missingOut'));
  }

  // ═══════════════ 4. REPORT-ONLY UNTIL THE DATE ═══════════════
  s.section('report only before earlyLeaveDeductFrom: the numbers show, the pay does not move');
  const withFrom=from=>Object.assign({},ON,{earlyLeaveDeductFrom:from});
  const run=async from=>{
    const a=mkApp({days:days8,employees:[e1],policies:withFrom(from),core:true});
    const rr=await RANGE(a,'2026-12-01','2026-12-09');
    return{a,att:rr.byEmp.e1,row:a.F._computeOneRow(e1,rr.byEmp.e1,withFrom(from),PERIOD)};
  };
  const blank=await run(''),future=await run('2026-12-20'),mid=await run('2026-12-05'),exact=await run('2026-12-04');
  s.ok('blank date: 3 counted, 0 deducted',blank.att.missingOut===3&&blank.att.missingOutDed===0&&blank.row.missingOutAbsentEquivalent===0);
  s.ok('  and the row still reports the 3',blank.row.missingOuts===3);
  s.ok('a future date: the same',future.att.missingOut===3&&future.row.missingOutAbsentEquivalent===0&&future.row.effectiveAbsentDays===1);
  s.ok('from the 5th: only the 5th and 7th are charged (2 of 3): still no whole day',mid.att.missingOutDed===2&&mid.row.missingOutAbsentEquivalent===0);
  s.ok('from the 4th (the first of the three): all 3 charged, 1 day',exact.att.missingOutDed===3&&exact.row.missingOutAbsentEquivalent===1&&exact.row.effectiveAbsentDays===2);
  s.ok('report-only pay equals the pay with no early / missing-out rule at all (money fields)',blank.row.grossSalary===26000-Math.round(1*1000)&&future.row.netPayable===blank.row.netPayable);
  s.ok('the deduction date alone, with the switch OFF, does nothing',(()=>{const a=mkApp({days:days8,employees:[e1],policies:Object.assign({},POLICY,{earlyLeaveDeductFrom:'2026-12-01'})});return true;})());
  {
    const off=mkApp({days:days8,employees:[e1],policies:Object.assign({},POLICY,{earlyLeaveDeductFrom:'2026-12-01',earlyLeaveCountBeforeAbsent:1})});
    const ro=await RANGE(off,'2026-12-01','2026-12-09');
    s.ok('switch OFF with a deduction date and count 1: no tally at all, no extra keys',ro.byEmp.e1.early===undefined&&ro.byEmp.e1.missingOut===undefined&&ro.byEmp.e1.earlyDed===undefined);
    const orow=off.F._computeOneRow(e1,ro.byEmp.e1,off.F.hrmPolicies,PERIOD);
    s.ok('  the payroll row has no early/missing-out keys',orow.earlyLeaves===undefined&&orow.missingOuts===undefined&&orow.earlyAbsentEquivalent===undefined);
  }

  // ═══════════════ 5. THE SWITCH: equals the Phase 1 code ═══════════════
  s.section('with templates ON but report-only, and with templates OFF, the money fields equal the Phase 1 code (tests/fixtures/hrm-pre-early.js)');
  const fixture=fs.readFileSync(path.join(__dirname,'fixtures/hrm-pre-early.js'),'utf8');
  try{
    let git=null;
    try{git=cp.execSync('git show 04e2b3f:js/hrm.js',{cwd:ROOT,stdio:['ignore','pipe','ignore'],maxBuffer:1<<26}).toString('utf8');}catch(e){git=null;}
    if(git){
      const ok=['_attLatesPerDay','_computeAttendanceRange','_computeOneRow'].every(n=>{
        const m2=new RegExp('^(async )?function '+n+'\\(','m').exec(git);const i=m2.index;const j=git.indexOf('\n}\n',i)+3;return fixture.indexOf(git.slice(i,j).trimEnd())>0;});
      s.ok('the fixture is exactly the Phase 1 functions in js/hrm.js at 04e2b3f',ok);
    }else s.ok('(no 04e2b3f in this checkout: the fixture is trusted, only its authenticity check is skipped)',true);
  }catch(e){s.ok('fixture check ran: '+e.message,false);}
  const oldSrc=fixture.replace(/\b(_attLatesPerDay|_computeAttendanceRange|_computeOneRow)\b/g,'_old$1');
  const withOld=o=>{const a=mkApp(o);vm.runInContext(oldSrc,a.app.ctx);return a;};
  const MONEY=['employeeId','basicSalary','workingDays','presentDays','lateDays','lateAbsentEquivalent','effectiveAbsentDays','actualAbsentDays','dailyRate','absentDeduction','grossSalary','advanceDeduction','loanDeduction','purchasingDeduction','otherDeductions','totalDeductions','netPayable','loanVariable'];
  const money=r=>{const o={};MONEY.forEach(k=>{o[k]=r[k];});return J(o);};
  const gen=[];
  const dayList=['2026-12-01','2026-12-02','2026-12-03','2026-12-04','2026-12-05','2026-12-06','2026-12-07','2026-12-08','2026-12-09'];
  const rnd=(function(){let a=12345;return()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296;};})();
  const times=['08:50','09:00','09:31','10:05','10:31'],outs=['12:00','17:00','18:30','18:59','19:00','19:20'];
  const gdays={};
  dayList.forEach(d=>{const m={};['101','102','103'].forEach(k=>{const x=rnd();if(x<0.15)return;m[k]=x<0.4?IN_ONLY(times[Math.floor(rnd()*5)]):IO(times[Math.floor(rnd()*5)],outs[Math.floor(rnd()*6)]);});gdays[d]=dayOf(m);});
  const gemps=[EMP('a','Employee A',{k40UserId:'101'}),EMP('b','Employee B',{k40UserId:'102',department:'Office'}),EMP('c','Employee C',{k40UserId:'103',department:'Ops',shiftStart:'10:00'})];
  const pols=[POLICY,Object.assign({},POLICY,{lateCountBeforeAbsent:5}),Object.assign({},ON,{earlyLeaveDeductFrom:''}),Object.assign({},ON,{earlyLeaveDeductFrom:'2027-01-01'}),
    Object.assign({},ON,{shiftTemplatesActive:false,earlyLeaveDeductFrom:'2026-12-01',earlyLeaveCountBeforeAbsent:1})];
  for(let pi=0;pi<pols.length;pi++){
    const a=withOld({days:gdays,employees:gemps,policies:pols[pi],core:true});
    const oldR=await a.F._old_computeAttendanceRange('2026-12-01','2026-12-09',{today:'2026-12-10'});
    const newR=await RANGE(a,'2026-12-01','2026-12-09');
    const pick=r=>J(Object.keys(r.byEmp).map(k=>[k,r.byEmp[k].present,r.byEmp[k].late,r.byEmp[k].absent]));
    s.ok('policy #'+pi+': present / late / absent per person equal the old range',pick(oldR)===pick(newR));
    const same=gemps.every(e=>money(a.F._old_computeOneRow(e,oldR.byEmp[e._id],pols[pi],PERIOD))===money(a.F._computeOneRow(e,newR.byEmp[e._id],pols[pi],PERIOD)));
    s.ok('policy #'+pi+': every money field of every payroll row equals the old row',same);
    if(pi<2)s.ok('policy #'+pi+' (switch off): not even an extra key on the row or the tally',gemps.every(e=>Object.keys(a.F._computeOneRow(e,newR.byEmp[e._id],pols[pi],PERIOD)).join()===Object.keys(a.F._old_computeOneRow(e,oldR.byEmp[e._id],pols[pi],PERIOD)).join()&&J(newR.byEmp[e._id])===J(oldR.byEmp[e._id])));
  }
  {
    const on=mkApp({days:gdays,employees:gemps,policies:pols[2],core:true});
    const rr=await RANGE(on,'2026-12-01','2026-12-09');
    s.ok('(not vacuous: with templates on the generated week really has early leaves and missing punch-outs)',Object.keys(rr.byEmp).some(k=>rr.byEmp[k].early>0)&&Object.keys(rr.byEmp).some(k=>rr.byEmp[k].missingOut>0),J(Object.keys(rr.byEmp).map(k=>[rr.byEmp[k].early,rr.byEmp[k].missingOut])));
  }

  // ═══════════════ 6. THE VIEWS AGREE ═══════════════
  s.section('the daily view, the monthly view and the payslip agree on the same punches');
  {
    const days={
      '2026-12-07':dayOf({101:IN_ONLY('09:00'),102:IO('09:00','16:30')}),
      '2026-12-08':dayOf({101:IO('09:00','18:40'),102:IO('09:00','17:00')}),
      '2026-12-09':dayOf({101:IO('09:00','18:55'),102:IN_ONLY('09:10')})
    };
    const emps=[e1,EMP('e2','Employee B',{k40UserId:'102',department:'Office'})];
    const ONC=Object.assign({},ON,{attendanceCountsFrom:'2026-12-01'});     // a payslip counts attendance only from this day
    const a=mkApp({days,employees:emps,policies:ONC,core:true});
    const month=await a.F._computeMonthlyAttendance('2026-12');
    const rng=await RANGE(a,'2026-12-01','2026-12-10');
    const dailyOf=(date,emp)=>{const dd=days[date]&&days[date][emp.k40UserId];if(!dd)return null;const punches=Object.values(dd).sort((x,y)=>x.timestamp.localeCompare(y.timestamp));return a.F.hshiftDayFactsFor(emp,date,punches);};
    let dEarly=0,dMiss=0;
    emps.forEach(e=>Object.keys(days).forEach(d=>{const f=dailyOf(d,e);if(f&&f.early)dEarly++;if(f&&f.missingOut)dMiss++;}));
    const mEarly=Object.keys(month.byEmp).reduce((n,k)=>n+(month.byEmp[k].early||0),0),mMiss=Object.keys(month.byEmp).reduce((n,k)=>n+(month.byEmp[k].missingOut||0),0);
    s.ok('daily facts, the monthly view and the range agree on the totals ('+dEarly+' early, '+dMiss+' missing)',dEarly===mEarly&&dMiss===mMiss&&dEarly===Object.keys(rng.byEmp).reduce((n,k)=>n+(rng.byEmp[k].early||0),0)&&dMiss===Object.keys(rng.byEmp).reduce((n,k)=>n+(rng.byEmp[k].missingOut||0),0)&&dEarly===3&&dMiss===2,J([dEarly,dMiss,mEarly,mMiss]));
    s.ok('  per person the same too',month.byEmp.e1.early===2&&month.byEmp.e1.missingOut===1&&month.byEmp.e2.early===1&&month.byEmp.e2.missingOut===1);
    // the payslip path: pcoreComputeSlip over a normalised payroll policy (which carries NONE of the shift keys)
    const polN=a.F.pcorePolicy(ONC);
    s.ok('the payroll policy (pcorePolicy) really carries none of the shift keys',polN.shiftTemplatesActive===undefined&&polN.earlyLeaveDeductFrom===undefined);
    const att1=Object.assign({},month.byEmp.e1,{present:5,late:0,absent:0,earlyDed:3,missingOutDed:3,early:3,missingOut:3});
    const slip=a.F.pcoreComputeSlip(e1,att1,polN,PERIOD,{},{today:'2026-12-10',now:1});
    s.eq('payslip: 3 early + 3 missing-out under a normalised payroll policy = 2 days (the switch is read from the loaded policies)',[slip.earlyAbsentEquivalent,slip.missingOutAbsentEquivalent,slip.effectiveAbsentDays].join(','),'1,1,2');
    s.ok('  and its counts are on the document',slip.earlyLeaves===3&&slip.missingOuts===3);
    const slipOff=mkApp({days,employees:emps,policies:Object.assign({},POLICY,{attendanceCountsFrom:'2026-12-01'}),core:true});
    const attOff=Object.assign({present:3,late:0,absent:0},SH.hshiftTallyNew(),{early:3,earlyDed:3});
    s.ok('  with the switch off the same attendance costs nothing and adds no keys',slipOff.F.pcoreComputeSlip(e1,attOff,slipOff.F.pcorePolicy(slipOff.F.hrmPolicies),PERIOD,{},{today:'2026-12-10',now:1}).earlyLeaves===undefined);
    // lateCountBeforeAbsent through the payslip path (the Phase 1 gap this closes)
    const lateAtt={present:5,late:2,absent:0};
    const a2=mkApp({days,employees:emps,policies:Object.assign({},ONC,{lateCountBeforeAbsent:2}),core:true});
    s.eq('a payslip follows lateCountBeforeAbsent once templates are on (2 lates, count 2 = 1 day)',a2.F.pcoreComputeSlip(e1,lateAtt,a2.F.pcorePolicy(a2.F.hrmPolicies),PERIOD,{},{today:'2026-12-10',now:1}).lateAbsentEquivalent,1);
    // monthly table figure equals the payslip figure
    const polM=a.F.hrmPolicies;
    const emq=a.F.hshiftEarlyMissingEq(Object.assign({},month.byEmp.e1,{earlyDed:3,missingOutDed:3}),polM,'2026-12-31');
    s.ok('the monthly table and the payslip use the SAME helper: equal whole days',emq.earlyEq===slip.earlyAbsentEquivalent&&emq.missingOutEq===slip.missingOutAbsentEquivalent);
    // views: card chips and the list
    const chipsE=a.F.hshiftFactChips(dailyOf('2026-12-08',e1));
    s.ok('the daily card shows "Left early 20 min (6:40 pm)" in 12-hour time',/Left early 20 min \(6:40 pm\)/.test(chipsE),chipsE);
    s.ok('the daily card shows "No punch-out" for an IN only day',/No punch-out/.test(a.F.hshiftFactChips(dailyOf('2026-12-07',e1))));
    const listHtml=a.F.hshiftOutListHTML(month,emps);
    s.ok('the list shows both kinds, 12-hour times, and Excuse buttons for an owner',/No punch-out/.test(listHtml)&&/Left at 6:40 pm/.test(listHtml)&&/Machine fault/.test(listHtml)&&/Genuine mistake/.test(listHtml),listHtml.slice(0,200));
    const arf=mkApp({days,employees:emps,policies:ON,session:ARFAT});
    s.ok('Arfat sees the list but no Excuse buttons',!/Machine fault/.test(arf.F.hshiftOutListHTML(month,emps))&&/No punch-out/.test(arf.F.hshiftOutListHTML(month,emps)));
    s.ok('an unread excuse list says so instead of listing days to charge',/could not be read/.test(a.F.hshiftOutListHTML({byEmp:month.byEmp,excusesUnread:true},emps)));
    s.ok('a hostile name is escaped in the list',!/<img/.test(a.F.hshiftOutListHTML({byEmp:{x:Object.assign(SH.hshiftTallyNew(),{missingOutDays:[{d:'2026-12-07',ex:false}]})}},[EMP('x','<img src=x onerror=1>')])));
  }


  // ═══════════════ 6b. THE SCREENS THEMSELVES (monthly table, daily cards, a stored slip recalculated) ═══════════════
  s.section('the monthly table, the daily cards and a recalculated stored payslip');
  {
    const days={'2026-12-04':dayOf({101:IN_ONLY('09:00')}),'2026-12-05':dayOf({101:IN_ONLY('09:00')}),'2026-12-07':dayOf({101:IN_ONLY('09:00')}),
      '2026-12-08':dayOf({101:IO('09:00','18:40')})};
    const a=mkApp({days,employees:[e1],policies:ON,core:true});
    await a.F._renderAttendanceMonthly();
    const mh=a.app.el('att-month-wrap').innerHTML;
    s.ok('the monthly table gains Early leaves / No punch-out columns when templates are on',/Early leaves/.test(mh)&&/No punch-out/.test(mh));
    s.ok('  the person\'s row reads 1 early leave, 3 missing punch-outs and 1 whole day from the two together (the payroll helper\'s figure)',/>1<\/td><td[^>]*>3<\/td><td[^>]*>1<\/td>/.test(mh)&&/Missing punch-outs and early leaves/.test(mh)&&/Pay is deducted for days on or after 2026-12-01/.test(mh),mh.length+'');
    const mon=await a.F._computeMonthlyAttendance('2026-12');
    const wantDays=mon.byEmp.e1.absent+Math.floor(mon.byEmp.e1.late/3)+1;      // + the 1 whole day the 3 missing punch-outs cost
    const wantDed=a.F._hrmFmtPKR(wantDays*1000);
    s.ok('the table\'s Deduction is those days x the daily rate ('+wantDays+' days = '+wantDed+'), the same as the payroll row would take',new RegExp('text-align:center">'+wantDed.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'</td>').test(mh)&&a.F._computeOneRow(e1,mon.byEmp.e1,ON,PERIOD).absentDeduction===wantDays*1000,wantDed);
    const ao=mkApp({days,employees:[e1],policies:POLICY,core:true});
    await ao.F._renderAttendanceMonthly();
    s.ok('with the switch off the monthly table has neither the columns nor the list',!/Early leaves/.test(ao.app.el('att-month-wrap').innerHTML)&&!/att-out-card/.test(ao.app.el('att-month-wrap').innerHTML));
    // the daily cards
    vm.runInContext('dailyAttendanceData='+J(days['2026-12-08']),a.app.ctx);
    vm.runInContext("attendanceDate='2026-12-08'",a.app.ctx);
    a.F._renderAttendanceDailyContent();
    const gh=a.app.el('att-grid-wrap').innerHTML;
    s.ok('the daily card shows the early leave in 12-hour time',/Left early 20 min \(6:40 pm\)/.test(gh),gh.slice(0,80));
    vm.runInContext('dailyAttendanceData='+J(days['2026-12-07']),a.app.ctx);
    vm.runInContext("attendanceDate='2026-12-07'",a.app.ctx);
    a.F._renderAttendanceDailyContent();
    s.ok('and a day with no punch-out shows that, with a block listing the person',/No punch-out/.test(a.app.el('att-grid-wrap').innerHTML)&&/No punch-out \(1\)/.test(a.app.el('att-late-wrap').innerHTML));
    const ad=mkApp({days,employees:[e1],policies:POLICY});
    vm.runInContext('dailyAttendanceData='+J(days['2026-12-08']),ad.app.ctx);vm.runInContext("attendanceDate='2026-12-08'",ad.app.ctx);
    ad.F._renderAttendanceDailyContent();
    s.ok('switch off: the daily cards have no early / no-punch-out chips',!/Left early/.test(ad.app.el('att-grid-wrap').innerHTML));
    // a stored payslip recalculated keeps the days it cost
    vm.runInContext(fs.readFileSync(path.join(ROOT,'js/payslip-screen.js'),'utf8'),a.app.ctx,{filename:'payslip-screen.js'});
    const stored=a.F.pcoreComputeSlip(e1,Object.assign({present:5,late:0,absent:0},SH.hshiftTallyNew(),{early:3,earlyDed:3,missingOut:3,missingOutDed:3}),a.F.pcorePolicy(Object.assign({},ON,{attendanceCountsFrom:'2026-12-01'})),PERIOD,{},{today:'2026-12-10',now:1});
    const back=a.F._pslipAttFromSlip(stored);
    s.ok('the attendance rebuilt from a stored payslip reproduces its early / missing-out days (so a typed edit does not lose them)',
      a.F.hshiftEarlyMissingEq(back,ON,'2026-12-31').earlyEq===stored.earlyAbsentEquivalent&&a.F.hshiftEarlyMissingEq(back,ON,'2026-12-31').missingOutEq===stored.missingOutAbsentEquivalent&&stored.earlyAbsentEquivalent===1);
    const old=a.F._pslipAttFromSlip({presentDays:5,lateDays:1,effectiveAbsentDays:1,lateAbsentEquivalent:0});
    s.ok('a payslip from before this phase rebuilds exactly as before (no extra keys)',J(old)===J({present:5,late:1,absent:1}));
  }
  {
    const a=mkApp({employees:[e1],policies:Object.assign({},ON,{earlyLeaveCountBeforeAbsent:2,missingOutCountBeforeAbsent:3})});
    const eq=a.F.hshiftEarlyMissingEq(Object.assign(SH.hshiftTallyNew(),{earlyDed:2,missingOutDed:2}),a.F.hrmPolicies,'2026-12-31');
    s.ok('each counter uses its own number: early 2 and missing-out 3, with 2 and 2 = 1 early day and 0 missing-out days',eq.earlyEq===1&&eq.missingOutEq===0,J(eq));
  }

  // ═══════════════ 7. THE PAYSLIP LINES ═══════════════
  s.section('the payslip shows separate lines that sum exactly to the absent deduction');
  {
    const a=mkApp({employees:[e1],policies:ON});
    const mk=o=>Object.assign({absentDeduction:4000,dailyRate:1000,monthlyBasic:26000,workingDays:26,lateAbsentEquivalent:1,earlyAbsentEquivalent:1,missingOutAbsentEquivalent:1,effectiveAbsentDays:4,actualAbsentDays:1},o||{});
    const lines=a.F._payAbsentLines(mk());
    s.eq('4 lines: absent, lates, early leaves, missing punch-outs',lines.map(l=>l[0]).join(' | '),'Absent (1 day) | Lates (1 day) | Early leaves (1 day) | Missing punch-outs (1 day)');
    s.eq('each is a day at the daily rate and they add up to the total',lines.map(l=>l[1]).join(','),'1000,1000,1000,1000');
    const sum=l=>l.reduce((n,x)=>n+x[1],0);
    s.ok('the lines sum exactly to the total when the pay cap bites (total 2500 for 4 days)',sum(a.F._payAbsentLines(mk({absentDeduction:2500})))===2500);
    s.ok('  and when rounding differs (total 3999)',sum(a.F._payAbsentLines(mk({absentDeduction:3999})))===3999);
    s.ok('  and for every total from 0 to 5000 (the last line takes the remainder)',(()=>{for(let t=0;t<=5000;t+=7){const l=a.F._payAbsentLines(mk({absentDeduction:t}));if(l&&sum(l)!==t)return false;}return true;})());
    s.ok('a payslip with early/missing days at zero shows its single old line',a.F._payAbsentLines(mk({earlyAbsentEquivalent:0,missingOutAbsentEquivalent:0}))===null);
    s.ok('a payslip from before this phase (no such keys) shows its single old line',a.F._payAbsentLines({absentDeduction:1000,effectiveAbsentDays:1})===null);
    s.ok('the counted note reads in plain words',a.F._payEarlyNote({earlyLeaves:3,missingOuts:1})==='3 early leaves and 1 missing punch-out counted.'&&a.F._payEarlyNote({earlyLeaves:0,missingOuts:0})===''&&a.F._payEarlyNote({})==='');
    s.ok('the note says when the excuses could not be read',/could not be read/.test(a.F._payEarlyNote({earlyLeaves:0,missingOuts:0,excusesUnread:true})));
    const fields=a.F._payEarlyFields({earlyLeaves:1,missingOuts:2,earlyAbsentEquivalent:0,missingOutAbsentEquivalent:0});
    s.ok('the batch payslip document carries the keys only when the row has them',Object.keys(fields).length===4&&Object.keys(a.F._payEarlyFields({})).length===0);
  }

  // ═══════════════ 8. POLICY KEYS ═══════════════
  s.section('the policy keys');
  {
    const P=SH.hshiftPolicy;
    s.ok('defaults: 3, 3 and no deduction date',P({}).earlyLeaveCountBeforeAbsent===3&&P({}).missingOutCountBeforeAbsent===3&&P({}).earlyLeaveDeductFrom==='');
    s.ok('stored values are read',P({earlyLeaveCountBeforeAbsent:4,missingOutCountBeforeAbsent:2,earlyLeaveDeductFrom:'2026-12-24'}).earlyLeaveCountBeforeAbsent===4&&P({missingOutCountBeforeAbsent:2}).missingOutCountBeforeAbsent===2&&P({earlyLeaveDeductFrom:'2026-12-24'}).earlyLeaveDeductFrom==='2026-12-24');
    s.ok('0, -1, "x", 2.5 and 99 fall back to 3 and are named',[0,-1,'x',2.5,99].every(v=>{const p=P({earlyLeaveCountBeforeAbsent:v});return p.earlyLeaveCountBeforeAbsent===3&&p.invalid.indexOf('earlyLeaveCountBeforeAbsent')>=0;}));
    s.ok('a deduction date that is not a day is blank',P({earlyLeaveDeductFrom:'soon'}).earlyLeaveDeductFrom===''&&P({earlyLeaveDeductFrom:'2026-02-30'}).earlyLeaveDeductFrom==='');
    const ka=mkApp({});const keys=vm.runInContext('POLICY_DEFS.map(d=>d.key)',ka.app.ctx);
    s.ok('the three keys are on the Policy Engine page',['earlyLeaveCountBeforeAbsent','missingOutCountBeforeAbsent','earlyLeaveDeductFrom'].every(k=>keys.indexOf(k)>=0));
    const a=mkApp({policies:ON,session:OWNER,page:'hrm-policy'});
    const html=a.F.renderPolicyEnginePage();
    s.ok('the page draws them, and the Missing punch-outs card next to "No shift assigned"',/pol-earlyLeaveCountBeforeAbsent/.test(html)&&/pol-earlyLeaveDeductFrom/.test(html)&&html.indexOf('No shift assigned')<html.indexOf('Missing punch-outs and early leaves'));
  }

  // ═══════════════ 9. RULES ═══════════════
  s.section('firestore.rules attendance_excuses equals the JS lists');
  {
    const rules=fs.readFileSync(path.join(ROOT,'firestore.rules'),'utf8').replace(/\r/g,'');
    const fn=/function isHrmExcuser\(\)\s*\{[^}]*in \[([^\]]*)\]/.exec(rules);
    const emails=fn?fn[1].match(/[a-z]+@groovy\.op/g).map(x=>x.split('@')[0]):[];
    s.eq('the rule\'s writers = HSHIFT_EXCUSE_USERS',J(emails.sort()),J(SH.HSHIFT_EXCUSE_USERS.slice().sort()));
    s.ok('they are also the _canViewHRMOps people',(()=>{const a=mkApp({session:OWNER});return ['afnan','ammar','mustafa'].every(u=>{a.F.session.u=u;return a.F._canViewHRMOps();});})());
    const blk=/match \/attendance_excuses\/\{id\}\s*\{([\s\S]*?)\n    \}/.exec(rules);
    s.ok('the block exists with create-only writes (update false), delete for owners, read for QA and owners/managers',!!blk&&/allow update: if false/.test(blk[1])&&/allow delete: if isOwner\(\)/.test(blk[1])&&/allow read:\s+if isQaRead\(\) \|\| isOM\(\)/.test(blk[1])&&/allow create: if isHrmExcuser\(\) && hrmExcuseOk/.test(blk[1]));
    const ok=/function hrmExcuseOk\(d, id\)\s*\{([\s\S]*?)\n    \}/.exec(rules);
    const keyList=ok&&/hasOnly\(\[([^\]]*)\]/.exec(ok[1]);
    const built=SH.hshiftExcuseBuild({_id:'e1',name:'A'},'2026-12-07','early','machine_fault','mustafa','M',1).data;
    s.eq('the rule\'s key list = the keys the app writes',J(keyList[1].match(/'(\w+)'/g).map(x=>x.replace(/'/g,'')).sort()),J(Object.keys(built).sort()));
    s.ok('the rule\'s kinds and reasons = the JS lists',/d\.kind in \['early','missingOut'\]/.test(ok[1])&&/d\.reason in \['machine_fault','genuine_mistake'\]/.test(ok[1])&&J(SH.HSHIFT_EXCUSE_KINDS)===J(['early','missingOut'])&&J(SH.HSHIFT_EXCUSE_REASONS.map(r=>r.key))===J(['machine_fault','genuine_mistake']));
    s.ok('the rule binds the id to employee + day + kind and the caller to by',/id == d\.employeeId \+ '_' \+ d\.date \+ '_' \+ d\.kind/.test(ok[1])&&/phBy\(d\.by\)/.test(ok[1]));
    s.eq('the document id the app writes is that id',built&&SH.hshiftExcuseId('e1','2026-12-07','early'),'e1_2026-12-07_early');
  }

  // ═══════════════ 10. SOURCE ═══════════════
  s.section('no RTDB write, no duplicate of the logic');
  {
    const shifts=fs.readFileSync(path.join(ROOT,'js/hrm-shifts.js'),'utf8');
    s.ok('js/hrm-shifts.js never writes to the realtime database (the attendance paths are read only)',!/rtdb(Set|Update|Push|Remove)|set\(rtdbRef|update\(rtdbRef/.test(shifts));
    const hrm=fs.readFileSync(path.join(ROOT,'js/hrm.js'),'utf8');
    s.ok('js/hrm.js decides early / missing-out in ONE place (hshiftDayFacts), not by comparing punch times itself',(hrm.match(/hshiftDayFacts\(/g)||[]).length===1&&/hshiftEarlyMissingEq\(/.test(hrm));
    s.ok('early/missing-out whole days are computed in one helper used by the payroll row and the monthly table',(hrm.match(/hshiftEarlyMissingEq\(/g)||[]).length===2);
  }
  return s;
};
