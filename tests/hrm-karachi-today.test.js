/* ───────────────────────────────────────────────────────────
   HRM "today" is the Karachi day, never the UTC day or the device's (Dec 2026) — js/hrm.js.

   Karachi is UTC+5 with no daylight saving. Between 00:00 and 05:00 there, `new Date().toISOString()` still
   names YESTERDAY, so the attendance page, the worker widget, an advance's paidOn and the increment's
   effective date used to be a day behind for the early shift. The payroll code already had `_payTodayPkt`;
   it now takes an optional instant and every HRM "today" goes through it.

   The clock is faked at two instants (fixedDate in tests/hrm-fake-db.js):
     2026-12-17T21:30:00Z = 02:30 PKT on 18 Dec  → must read 2026-12-18 (the old code said 2026-12-17)
     2026-12-17T18:59:00Z = 23:59 PKT on 17 Dec  → must read 2026-12-17
   Run it under other device zones too, it must not matter:  TZ=UTC / TZ=America/Los_Angeles / TZ=Asia/Karachi.
   FAKE names and amounts only — this repo is public. No real Firestore or RTDB.
   ─────────────────────────────────────────────────────────── */
'use strict';
const {loadApp,suite}=require('./harness');
const {makeDb,makeRtdb,fixedDate}=require('./hrm-fake-db');

const EARLY=Date.UTC(2026,11,17,21,30,0);   // 02:30 PKT, 18 Dec
const LATE=Date.UTC(2026,11,17,18,59,0);    // 23:59 PKT, 17 Dec
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};

function rig(now,extra){
  const db=makeDb({},{});
  const rt=makeRtdb({},{});
  const written=[];
  const adv=[{_id:'A1',id:'A1',employeeId:'E1',employeeName:'Fake One',amount:5000,status:'approved',approvedBy:'Afnan',approvedAt:now,paidVia:'cash',paidOn:'',paidBy:''}];
  const globals=Object.assign({},db.api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{
    Date:fixedDate(now),
    console:{log(){},warn(){},error(){},info(){}},
    hrmPolicies:{workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3},
    allEmployees:[{_id:'E1',name:'Fake One',username:'f1',status:'active',paygrade:'P1',basicSalary:26000,k40UserId:'7',joinDate:'2025-01-01'}],
    allPayrollRuns:[],allPayslips:[],allLoans:[],allAdvances:adv,allIncrementLogs:[],allPolicyChanges:[],allHRMNotifs:[],
    monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,hrmS4DataLoaded:true,
    attendanceTab:'daily',attendanceDate:'',attendanceMonth:'2026-12',dailyAttendanceData:{},liveAttendanceData:{},
    _icon:()=>'',auth:{currentUser:null},
    updateDoc:async(r,p)=>{written.push({col:r&&r.col,id:r&&r.id,data:p});},
    doc:(a,b,c)=>({col:b,id:c})
  },extra||{});
  const app=loadApp({files:['js/hrm.js'],session:OWNER,currentPage:'hrm-advances',globals});
  return{app,rt,written};
}

module.exports=async function(){
  const s=suite('hrm-karachi-today');

  s.section('the shared helper');
  try{
    const a=rig(EARLY).app;
    s.eq('02:30 PKT 18 Dec (21:30Z 17 Dec) is 2026-12-18',a.run('_payTodayPkt()'),'2026-12-18');
    const b=rig(LATE).app;
    s.eq('23:59 PKT 17 Dec (18:59Z) is 2026-12-17',b.run('_payTodayPkt()'),'2026-12-17');
    s.eq('exactly 19:00Z (00:00 PKT) flips to the next day',a.run('_payTodayPkt('+Date.UTC(2026,11,17,19,0,0)+')'),'2026-12-18');
    s.eq('one second before (18:59:59Z) is still the 17th',a.run('_payTodayPkt('+Date.UTC(2026,11,17,18,59,59)+')'),'2026-12-17');
    s.eq('an explicit Date argument works',a.run('_payTodayPkt(new Date('+Date.UTC(2026,11,31,20,0,0)+'))'),'2027-01-01');
    s.eq('an explicit instant wins over the faked clock',b.run('_payTodayPkt('+EARLY+')'),'2026-12-18');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('call sites at 02:30 PKT on 18 Dec');
  try{
    const x=rig(EARLY);
    // worker widget: which RTDB day is read
    await x.app.run('getMyAttendanceToday("7")');
    s.ok('getMyAttendanceToday reads attendance/2026-12-18/7',x.rt.reads.includes('attendance/2026-12-18/7'),JSON.stringify(x.rt.reads));
    s.eq('_attTodayDelta(2026-12-18) says Today',x.app.run("_attTodayDelta('2026-12-18')"),'Today');
    s.eq('_attTodayDelta(2026-12-17) says Yesterday',x.app.run("_attTodayDelta('2026-12-17')"),'Yesterday');
    // the daily page: today's date is the Karachi day, so the Next-day arrow is disabled and no "isToday" confusion
    x.app.run("attendanceDate='2026-12-18'");
    s.ok('daily page marks 2026-12-18 as today',/Today/i.test(x.app.run('renderAttendanceDaily()')));
    // prev/next day are pure date arithmetic, whatever the device zone
    x.app.run("attendanceDate='2026-12-18'");x.app.run('window.attendancePrevDay()');
    s.eq('Previous day from the 18th is the 17th',x.app.run('attendanceDate'),'2026-12-17');
    x.app.run('window.attendanceNextDay()');
    s.eq('Next day from the 17th is the 18th',x.app.run('attendanceDate'),'2026-12-18');
    x.app.run('window.attendanceNextDay()');
    s.eq('Next day is refused past Karachi today',x.app.run('attendanceDate'),'2026-12-18');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('worker month summary and monthly attendance run to the Karachi day');
  try{
    const x=rig(EARLY);
    await x.app.run('getMyMonthSummary("7")');
    const days=x.rt.reads.map(p=>p.replace('attendance/','').split('/')[0]).filter(d=>/^2026-12-\d\d$/.test(d)).sort();
    s.eq('the summary asks for 2026-12-18 as its last day',days[days.length-1],'2026-12-18');
    const y=rig(EARLY);
    const r=await y.app.run('_computeMonthlyAttendance("2026-12")');
    const asked=y.rt.reads.map(p=>p.replace('attendance/','')).sort();
    s.eq('monthly attendance for December ends on the 18th (not the 17th)',asked[asked.length-1],'2026-12-18');
    s.eq('and starts on the 1st',asked[0],'2026-12-01');
    const z=rig(LATE);
    await z.app.run('_computeMonthlyAttendance("2026-12")');
    const asked2=z.rt.reads.map(p=>p.replace('attendance/','')).sort();
    s.eq('at 23:59 PKT on the 17th it ends on the 17th',asked2[asked2.length-1],'2026-12-17');
    const m=await rig(EARLY).app.run('renderAttendanceMonthly()');
    s.ok('the month list starts at December 2026',String(m).includes('December 2026'));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('advance marked paid is dated by Karachi');
  try{
    for(const [label,now,want] of [['02:30 PKT 18 Dec',EARLY,'2026-12-18'],['23:59 PKT 17 Dec',LATE,'2026-12-17']]){
      const x=rig(now);
      await x.app.run("window.advMarkPaid('A1')");
      const w=x.written.find(d=>d.col==='advance_requests');
      s.eq(label+': paidOn',w&&w.data.paidOn,want);
    }
    // a stored instant is bucketed in its Karachi month: 23:30Z on 30 Nov is 04:30 PKT on 1 Dec
    s.eq('_advanceMonthBucket: 2026-11-30T23:30Z is December in Karachi',rig(EARLY).app.run('_advanceMonthBucket('+Date.UTC(2026,10,30,23,30,0)+')'),'2026-12');
    s.eq('_advanceMonthBucket: 2026-11-30T18:59Z is still November',rig(EARLY).app.run('_advanceMonthBucket('+Date.UTC(2026,10,30,18,59,0)+')'),'2026-11');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('increment form defaults to the Karachi day');
  try{
    const src=require('fs').readFileSync(require('path').join(__dirname,'..','js','hrm.js'),'utf8');
    s.ok('no HRM "today" is derived from toISOString().split/slice on new Date() any more',!/new Date\(\)\.toISOString\(\)\.(split|slice)/.test(src));
    s.ok('no HRM "today" is read off the device clock with new Date().getFullYear()',!/new Date\(\)\.getFullYear/.test(src));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  return s.done?s.done():s;
};
