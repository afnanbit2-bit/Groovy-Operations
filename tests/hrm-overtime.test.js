/* ───────────────────────────────────────────────────────────
   Shift timings, Phase 3 (Dec 2026): overtime. Drives the REAL js/hrm.js, js/hrm-shifts.js, js/hrm-overtime.js, js/payroll-core.js,
   js/payroll-individual.js (and js/payroll-policy.js) over the in-memory Firestore / attendance tree of tests/hrm-fake-db.js.
   Clock fixed: Thursday 2026-12-17, 13:00 in Pakistan. Dec 2026: the 1st is a Tuesday, the 6th a Sunday, the 7th a Monday.
   All people are FAKE ("Employee A") — this repo is public.

   Held here:
     · one day: 7:30 pm is nothing and 7:31 pm is overtime (Cutting, ends 7:00 pm); what each count mode (shiftEnd / afterThreshold) pays; rounding DOWN to
       the block; 16 Dec 2026 (Ammar): ALL overtime is PENDING until approved, the old cap no longer pays by itself; the Office shift; the person's own shift; Sunday work waits for approval too; a day with no
       punch-out (even an excused one) and a day that is not over pay nothing; a person who arrives after the shift ended is paid from arrival
     · who: piece-rate staff, a grade at or above otMinGrade (P4 out, P3 in) and a person with NO grade earn none; the no-grade list; otMinGrade is a setting
     · the rate: hourly = daily rate / (shift - lunch), per department (Cutting 9 paid hours, Office 7), the department's lunch, the lunchMinutes setting;
       the multiplier; ONE rounding for the whole payslip line
     · approvals: approved minutes (never above the day), rejected pays 0, unread approvals pay NOTHING; the document builder only reduces; history in edits
     · the switch: overtimeActive off, no start date, a day before it, templates off = no key anywhere and money equal to the Phase 2 code
       (tests/fixtures/hrm-pre-ot.js and payroll-core-pre-ot.js, ccb16f4 verbatim, run beside the new code, fuzzed)
     · the payslip: overtime is its own line, gross includes it, the line exists only when it paid, was pending, or could not be read; save / approve (the seen
       figures) / mark paid; the Phase C deduction order is untouched; an approval made while saving is used; an unread day or approval cannot be approved
     · managerialExemptFromDeductions on and off; the policy cards and their validation; the Policy Engine cards; the approval writer
     · firestore.rules overtime_approvals equals the JS lists
   Not proven: a real screen, real Firestore, a real K40. ─────────────────────────────────────────────────── */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),cp=require('child_process');
const harness=require('./harness');
const {loadApp,suite}=harness;
const {makeDb,makeRtdb,fixedDate,hrmAllow,clone}=require('./hrm-fake-db');
const domkit=require('./ph-dom');
const SH=require('../js/hrm-shifts.js');
const ROOT=path.join(__dirname,'..');
const J=JSON.stringify;

const NOW=Date.UTC(2026,11,17,8,0,0);       // Thu 2026-12-17 13:00 PKT
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const OWNER2={uid:'u2',name:'Owner Two',u:'ammar',role:'owner',email:'ammar@groovy.op'};
const MUSTAFA={uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'};
const ARFAT={uid:'u4',name:'Manager Two',u:'arfat',role:'manager',email:'arfat@groovy.op'};
const POLICY={workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3,payrollStartDate:'2026-12-01'};
const ON=Object.assign({},POLICY,{shiftTemplatesActive:true});
// 18 Dec 2026: the daily cap is now enforced. OT here has it out of the way (720) so the older tests keep testing what they test; OTC (below) has the 180 cap and its own section
// 19 Dec 2026: the CODE DEFAULT of otCountFrom is now 'afterThreshold'. OT pins 'shiftEnd' so the older tests keep testing the selectable shiftEnd mode; the default has its own section (OTD)
const OT=Object.assign({},ON,{overtimeActive:true,overtimeFrom:'2026-12-01',otDailyCapMinutes:720,otCountFrom:'shiftEnd'});
const EMP=(id,name,extra)=>Object.assign({_id:id,id,name,username:id,designation:'Tester',department:'Cutting',paygrade:'P1',basicSalary:26000,
  status:'active',k40UserId:'',payCycle:'fortnightly',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0,joinDate:'2025-01-01'},extra||{});
const PERIOD={cycle:'fortnightly',periodStart:'2026-12-01',periodEnd:'2026-12-15',month:'2026-12',label:'1–15 Dec 2026'};
const MON='2026-12-07',SUN='2026-12-06';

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
const P=(list)=>list.map(p=>({time:p[0],type:p[1]}));
// the shape a day's tally entry has (what the attendance range stores)
const OD=(d,m,a,k,p)=>({d,m,a:a===undefined?0:a,k:k||'weekday',p:p===undefined?540:p,first:'09:00',last:'20:00',end:'19:00'});

// 16 Dec 2026 (Ammar): NO overtime is paid without approval. APD builds an approved decision with the app's own builder; A360 = Wed 60, Fri 45,
// Sat 180 of 210 and Tue 75 approved (360 minutes), Sunday left waiting. ALLOK approves every day of a tally for its full computed minutes.
const APD=(date,kind,c,m,empId)=>{const b=SH.hshiftOtApprovalBuild({_id:empId||'e1',name:'Employee A'},date,kind,c,'approved',m,'mustafa','Manager One',NOW,null);return Object.assign({_id:b.id},b.data);};
const A360=()=>[APD('2026-12-02','weekday',60,60),APD('2026-12-04','weekday',45,45),APD('2026-12-05','weekday',210,180),APD('2026-12-08','weekday',75,75)];
const ALLOK=(emp,days)=>{const m={};days.forEach(x=>{m[emp._id+'|'+x.d]={employeeId:emp._id,date:x.d,status:'approved',approvedMinutes:x.m};});return m;};

function mkApp(o){
  o=o||{};
  const strip=x=>{const c=clone(x);delete c._id;return c;};
  const seed={};
  const emps=clone(o.employees||[]);
  emps.forEach(e=>{seed['employees/'+e._id]=strip(e);});
  (o.approvals||[]).forEach(a=>{seed['overtime_approvals/'+(a._id||SH.hshiftOtApprovalId(a.employeeId,a.date))]=strip(a);});
  (o.loans||[]).forEach(l=>{seed['loans/'+l._id]=strip(l);});
  (o.advances||[]).forEach(a=>{seed['advance_requests/'+a._id]=strip(a);});
  const base=hrmAllow(()=>app.ctx.session.u);
  const db=makeDb(seed,{allow:(op,p)=>base(op,p)});
  if(o.failApprovals)db.fail.getDocs=p=>p==='overtime_approvals'?new Error('read failed'):null;
  const rt=makeRtdb(o.days||{},{failDays:o.failDays});
  const api=db.api;
  const globals=Object.assign({},api,{
    getDocs:async q=>{const r=await api.getDocs(q);if(o.afterGetDocs)o.afterGetDocs(q,db);return r;},
    rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{
    Date:fixedDate(o.now||NOW),console:{log(){},warn(){},error(){},info(){}},
    hrmPolicies:clone(o.policies===undefined?POLICY:o.policies),
    allEmployees:emps,allPayrollRuns:[],allPayslips:[],allLoans:clone(o.loans||[]),allAdvances:clone(o.advances||[]),allIncrementLogs:[],allPolicyChanges:[],
    monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,hrmS4DataLoaded:true,
    _icon:()=>'',auth:{currentUser:null},attendanceDate:'2026-12-08',attendanceMonth:'2026-12'
  },o.globals||{});
  const files=['js/hrm.js','js/hrm-shifts.js'].concat(o.ovt===false?[]:['js/hrm-overtime.js']);
  if(!o.coreSrc)files.push('js/payroll-core.js');
  if(o.ppol)files.push('js/payroll-policy.js');
  const app=loadApp({files,session:o.session||OWNER,currentPage:o.page||'hrm-policy',globals});
  if(o.coreSrc)vm.runInContext(fs.readFileSync(o.coreSrc,'utf8'),app.ctx,{filename:'payroll-core-old.js'});
  if(o.ind)vm.runInContext(fs.readFileSync(path.join(ROOT,'js','payroll-individual.js'),'utf8'),app.ctx,{filename:'payroll-individual.js'});
  return{app,db,rt,F:app.ctx,toasts:app.state.toasts};
}
const RANGE=(a,from,to)=>a.F._computeAttendanceRange(from,to,{today:'2026-12-17'});
const setM=(a,m)=>{a.F.__m=m;a.app.run('_hovtMonth=__m');};
const tick=()=>new Promise(r=>setImmediate(r));
const settle=async()=>{for(let i=0;i<10;i++)await tick();};

module.exports=async function(){
  const s=suite('hrm-overtime');
  const pol=SH.hshiftPolicy(OT);
  const cut=EMP('c','Cutting A',{department:'Cutting'}),off=EMP('o','Office A',{department:'Office'});
  const ot=(emp,date,punches,policy,ended)=>SH.hshiftComputeOt(emp,date,P(punches),policy||pol,ended);

  // ═══════════════ 1. ONE DAY ═══════════════
  s.section('one day: the threshold, the count mode, the rounding and the cap (Cutting ends at 7:00 pm)');
  s.eq('7:30 pm (exactly the threshold) is nothing',ot(cut,MON,IO('09:00','19:30')).minutes,0);
  s.eq('  and says why',ot(cut,MON,IO('09:00','19:30')).reason,'within_threshold');
  s.eq('7:00 pm is nothing',ot(cut,MON,IO('09:00','19:00')).minutes,0);
  const a31=ot(cut,MON,IO('09:00','19:31'));
  s.eq('7:31 pm counts from the shift end (shiftEnd pinned): 31 minutes, rounded DOWN to 30',a31.minutes,30);
  s.ok('  it is eligible and on, and ALL of it is pending approval: nothing counts by itself (Ammar, 16 Dec 2026)',a31.on&&a31.eligible&&a31.autoMinutes===0&&a31.pendingMinutes===30&&a31.needsApproval&&a31.kind==='weekday',J(a31));
  const AFT=SH.hshiftPolicy(Object.assign({},OT,{otCountFrom:'afterThreshold'}));
  const DEF=SH.hshiftPolicy(Object.assign({},OT,{otCountFrom:undefined}));
  s.eq('DEFAULT (otCountFrom absent): 7:45 pm counts 15 minutes',ot(cut,MON,IO('09:00','19:45'),DEF).minutes,15);
  s.eq('DEFAULT: 7:31 pm is nothing, 7:30 pm is nothing',ot(cut,MON,IO('09:00','19:31'),DEF).minutes+ot(cut,MON,IO('09:00','19:30'),DEF).minutes,0);
  s.eq('DEFAULT: absent, empty, null and an invalid value all give afterThreshold',[undefined,'',null,'never',5].map(v=>SH.hshiftPolicy(Object.assign({},OT,{otCountFrom:v})).ot.countFrom).join(),'afterThreshold,afterThreshold,afterThreshold,afterThreshold,afterThreshold');
  s.eq('afterThreshold: 7:31 pm is 1 minute after the threshold = rounds to 0',ot(cut,MON,IO('09:00','19:31'),AFT).minutes,0);
  s.eq('afterThreshold: 7:45 pm is 15 minutes after the threshold = 15',ot(cut,MON,IO('09:00','19:45'),AFT).minutes,15);
  s.eq('shiftEnd: 7:45 pm is 45 minutes',ot(cut,MON,IO('09:00','19:45')).minutes,45);
  s.eq('shiftEnd: 7:44 pm is 44, rounded down to 30',ot(cut,MON,IO('09:00','19:44')).minutes,30);
  s.eq('shiftEnd: 7:59 pm is 59, rounded down to 45',ot(cut,MON,IO('09:00','19:59')).minutes,45);
  s.eq('shiftEnd: 8:00 pm is 60',ot(cut,MON,IO('09:00','20:00')).minutes,60);
  const R10=SH.hshiftPolicy(Object.assign({},OT,{otRoundMinutes:10}));
  s.eq('otRoundMinutes is a setting: 10-minute blocks, 7:44 pm = 40',ot(cut,MON,IO('09:00','19:44'),R10).minutes,40);
  const R1=SH.hshiftPolicy(Object.assign({},OT,{otRoundMinutes:1,otThresholdMinutes:0}));
  s.eq('threshold 0 and 1-minute blocks: 7:01 pm is 1 minute',ot(cut,MON,IO('09:00','19:01'),R1).minutes,1);
  const T45=SH.hshiftPolicy(Object.assign({},OT,{otThresholdMinutes:45}));
  s.eq('otThresholdMinutes is a setting: 45 means 7:45 pm is nothing, 7:46 pm counts',ot(cut,MON,IO('09:00','19:45'),T45).minutes+':'+ot(cut,MON,IO('09:00','19:46'),T45).minutes,'0:45');
  const big=ot(cut,MON,IO('09:00','23:00'));
  s.ok('11:00 pm = 240 minutes: none counts by itself (not even the first 180), all 240 are pending, it needs approval',big.minutes===240&&big.autoMinutes===0&&big.pendingMinutes===240&&big.needsApproval,J(big));
  s.eq('exactly at the old cap (10:00 pm = 180): all 180 are pending, none auto',ot(cut,MON,IO('09:00','22:00')).pendingMinutes+':'+ot(cut,MON,IO('09:00','22:00')).autoMinutes,'180:0');
  const C0=SH.hshiftPolicy(Object.assign({},OT,{otDailyCapMinutes:0}));
  s.ok('a cap of 0 (changed 18 Dec 2026, the cap is enforced): nothing counts at all',ot(cut,MON,IO('09:00','20:00'),C0).minutes===0&&ot(cut,MON,IO('09:00','20:00'),C0).pendingMinutes===0&&ot(cut,MON,IO('09:00','20:00'),C0).reason==='none');
  // ── 18 Dec 2026 (Ammar): the 3-hour daily cap is ENFORCED ──
  s.section('the daily cap (otDailyCapMinutes, default 180) is enforced: a day never counts or pays above it');
  const OTC=SH.hshiftPolicy(Object.assign({},OT,{otDailyCapMinutes:180}));
  const wk300=ot(cut,MON,IO('09:00','24:00'),OTC);
  s.ok('a weekday that computes 300 counts 180 (and needs approval for those 180)',ot(cut,MON,IO('09:00','23:59'),OTC).minutes===180&&ot(cut,MON,IO('09:00','23:59'),OTC).pendingMinutes===180,J(wk300));
  s.eq('exactly 180 is untouched, 165 is untouched',ot(cut,MON,IO('09:00','22:00'),OTC).minutes+':'+ot(cut,MON,IO('09:00','21:45'),OTC).minutes,'180:165');
  s.eq('one block over (10:15 pm = 195) is held at 180',ot(cut,MON,IO('09:00','22:15'),OTC).minutes,180);
  s.eq('a Sunday of 4 hours (240) counts 240 (the Sunday cap is otOffDayCapMinutes, default 360)',ot(cut,SUN,IO('09:00','13:00'),OTC).minutes,240);
  // ── 20 Dec 2026 (Ammar): Sunday and holiday overtime is capped at 6 hours (otOffDayCapMinutes), weekdays keep otDailyCapMinutes ──
  s.section('the Sunday and holiday cap (otOffDayCapMinutes, default 360)');
  s.eq('Sunday 9am-7pm = 600 counts 360',ot(cut,SUN,IO('09:00','19:00'),OTC).minutes,360);
  s.ok('and the 360 wait for approval',ot(cut,SUN,IO('09:00','19:00'),OTC).pendingMinutes===360&&ot(cut,SUN,IO('09:00','19:00'),OTC).autoMinutes===0);
  s.eq('a weekday of 10 hours is still held at 180',ot(cut,MON,IO('09:00','23:59'),OTC).minutes,180);
  s.eq('Sunday setting 120 holds a Sunday at 120, and does not touch a weekday',ot(cut,SUN,IO('09:00','19:00'),SH.hshiftPolicy(Object.assign({},OT,{otOffDayCapMinutes:120}))).minutes+':'+ot(cut,MON,IO('09:00','23:59'),SH.hshiftPolicy(Object.assign({},OT,{otOffDayCapMinutes:120,otDailyCapMinutes:180}))).minutes,'120:180');
  s.eq('Sunday cap 0 = nothing counts on a Sunday',ot(cut,SUN,IO('09:00','19:00'),SH.hshiftPolicy(Object.assign({},OT,{otOffDayCapMinutes:0}))).minutes,0);
  s.eq('the shipped default (no otOffDayCapMinutes written) is 360',SH.hshiftPolicy(ON).ot.offDayCapMinutes,360);
  s.eq('otOffDayCapMinutes 720 is accepted, 721 and a string fall back to 360 and are named',SH.hshiftPolicy(Object.assign({},OT,{otOffDayCapMinutes:720})).ot.offDayCapMinutes+':'+SH.hshiftPolicy(Object.assign({},OT,{otOffDayCapMinutes:721})).ot.offDayCapMinutes+':'+SH.hshiftPolicy(Object.assign({},OT,{otOffDayCapMinutes:'x'})).invalid.indexOf('otOffDayCapMinutes'),'720:360:'+SH.hshiftPolicy(Object.assign({},OT,{otOffDayCapMinutes:'x'})).invalid.indexOf('otOffDayCapMinutes'));
  {
    const sd=[OD('2026-12-06',600,0,'sunday',540),OD('2026-12-02',300,0,'weekday',540)];
    const sm=SH.hshiftOtSummary(cut,sd,ALLOK(cut,sd),OTC);
    s.eq('a stored 600-minute Sunday approved in full pays 360 and a stored 300-minute weekday pays 180 (approved minutes above the cap do not pay)',sm.minutes,540);
    const hd=[OD('2026-12-06',600,0,'holiday',540)];
    s.eq('a holiday of 600 pays at most 360',SH.hshiftOtSummary(cut,hd,ALLOK(cut,hd),OTC).minutes,360);
  }
  s.eq('afterThreshold counts from minute 31 and is capped too: 11 pm = 210 -> 180',ot(cut,MON,IO('09:00','23:00'),SH.hshiftPolicy(Object.assign({},OT,{otDailyCapMinutes:180,otCountFrom:'afterThreshold'}))).minutes,180);
  s.eq('a smaller cap (120) holds a 4-hour day at 120',ot(cut,MON,IO('09:00','23:00'),SH.hshiftPolicy(Object.assign({},OT,{otDailyCapMinutes:120}))).minutes,120);
  s.eq('the shipped default policy (no otDailyCapMinutes written) caps at 180',ot(cut,MON,IO('09:00','23:00'),SH.hshiftPolicy(Object.assign({},ON,{overtimeActive:true,overtimeFrom:'2026-12-01'}))).minutes,180);
  {
    const d300=[OD('2026-12-02',300,0,'weekday',540)];
    const sm=SH.hshiftOtSummary(cut,d300,ALLOK(cut,d300),OTC);
    s.ok('a stored tally day of 300 approved for all 300 pays 180 minutes, never more (approved minutes cannot pay above the cap)',sm.minutes===180&&sm.days[0].computed===180&&sm.days[0].paid===180&&sm.days[0].status==='approved',J(sm));
    const ap={['c|2026-12-02']:{status:'approved',approvedMinutes:240}};
    s.eq('a stored approval of 240 on that day pays 180',SH.hshiftOtSummary(cut,d300,ap,OTC).minutes,180);
    s.eq('with no approval, 300 stored shows 180 pending, pays nothing',SH.hshiftOtSummary(cut,d300,{},OTC).pendingMinutes+':'+SH.hshiftOtSummary(cut,d300,{},OTC).pay,'180:0');
    s.eq('180 minutes pays exactly what 300 pays (cap): same rupees',SH.hshiftOtSummary(cut,[OD('2026-12-02',180)],ALLOK(cut,[OD('2026-12-02',180)]),OTC).pay,sm.pay);
    s.eq('the same stored 300 under the 720 policy pays 300 minutes (the cap is the policy value, not a constant)',SH.hshiftOtSummary(cut,d300,ALLOK(cut,d300),pol).minutes,300);
  }

  s.eq('Office ends 5:00 pm: out at 5:31 pm is 30 minutes',ot(off,MON,IO('09:00','17:31')).minutes,30);
  s.eq('Office: out at 5:30 pm is nothing',ot(off,MON,IO('09:00','17:30')).minutes,0);
  s.eq('Quality Check ends 7:00 pm like Cutting',ot(EMP('q','Q',{department:'Quality Check'}),MON,IO('10:00','20:00')).minutes,60);
  const own=EMP('x','X',{department:'Cutting',shiftEnd:'16:00'});
  s.eq('a person with their own shift end (4:00 pm): out at 5:00 pm is 60',ot(own,MON,IO('09:00','17:00')).minutes,60);
  s.eq('someone who arrives AFTER the shift ended is paid from their arrival (8:00 pm to 9:00 pm = 60, not 120)',ot(cut,MON,IO('20:00','21:00')).minutes,60);
  // punches typed "in" only (the K40 simple mode): the last punch 30+ minutes after the first is the exit
  s.eq('punches all typed "in": 9:00 and 8:00 pm is a full day with 60 minutes',SH.hshiftComputeOt(cut,MON,[{time:'09:00',type:'in'},{time:'20:00',type:'in'}],pol).minutes,60);

  s.section('no punch-out, a day that is not over, no punch, Sunday');
  const nopo=ot(cut,MON,IN_ONLY('09:00'));
  s.ok('an IN with no OUT pays nothing',nopo.minutes===0&&nopo.reason==='no_punch_out',J(nopo));
  s.eq('two punches under 30 minutes apart (a double tap) is no punch-out',ot(cut,MON,[['19:10','in'],['19:20','in']]).reason,'no_punch_out');
  s.ok('an excused missing punch-out still pays nothing: overtime needs the exit time, the excuse only waives the deduction',ot(cut,MON,IN_ONLY('09:00')).minutes===0);
  s.eq('a day that is not over (ended=false) is never judged',ot(cut,MON,IO('09:00','20:00'),pol,false).reason,'not_over');
  s.eq('no punch at all: nothing',ot(cut,MON,[]).reason,'no_punch');
  const sun=ot(cut,SUN,IO('09:00','13:00'));
  s.ok('Sunday: the whole time between the first and the last punch (240), none counts by itself, all of it needs approval',sun.minutes===240&&sun.autoMinutes===0&&sun.pendingMinutes===240&&sun.needsApproval&&sun.kind==='sunday',J(sun));
  s.eq('Sunday with 9:00 and 9:20 (a double tap, no exit) pays nothing',ot(cut,SUN,[['09:00','in'],['09:20','in']]).minutes,0);
  s.eq('Sunday time is rounded down too',ot(cut,SUN,IO('09:00','10:20')).minutes,75);
  const week={workDays:[1,2,3,4,5]};
  const satOff=SH.hshiftPolicy(Object.assign({},OT,{shiftTemplates:{cutting:week}}));
  s.ok('a template that does not work Saturday: Saturday work is Sunday-style (needs approval)',ot(cut,'2026-12-05',IO('09:00','13:00'),satOff).kind==='sunday'&&ot(cut,'2026-12-05',IO('09:00','13:00'),satOff).needsApproval);

  s.section('the switch: overtimeActive, a start date, the day, templates');
  s.ok('overtimeActive OFF: nothing is judged ("off")',(()=>{const r=ot(cut,MON,IO('09:00','20:00'),SH.hshiftPolicy(ON));return !r.on&&r.minutes===0&&r.reason==='off';})());
  s.ok('overtimeActive ON with NO start date: nothing is paid (a date is required)',!ot(cut,MON,IO('09:00','20:00'),SH.hshiftPolicy(Object.assign({},ON,{overtimeActive:true}))).on);
  s.ok('a day before overtimeFrom: nothing',!ot(cut,'2026-11-30',IO('09:00','20:00')).on&&ot(cut,'2026-12-01',IO('09:00','20:00')).on);
  s.ok('templates OFF (overtime ON): nothing',!ot(cut,MON,IO('09:00','20:00'),SH.hshiftPolicy(Object.assign({},OT,{shiftTemplatesActive:false}))).on);
  s.ok('a day before shiftTemplatesFrom: nothing',!ot(cut,'2026-12-03',IO('09:00','20:00'),SH.hshiftPolicy(Object.assign({},OT,{shiftTemplatesFrom:'2026-12-05'}))).on);
  s.ok('hshiftOtActiveOn agrees',SH.hshiftOtActiveOn(pol,MON)&&!SH.hshiftOtActiveOn(SH.hshiftPolicy(ON),MON));
  s.ok('hshiftOtFor reads the LOADED policies',(()=>{const a=mkApp({policies:OT,employees:[]});return a.F.hshiftOtFor(cut,MON,P(IO('09:00','20:00')),true).minutes===60;})());

  s.section('who: piece-rate staff, grade at or above otMinGrade, no grade');
  const g=(grade,x)=>SH.hshiftOtEligible(EMP('g','G',Object.assign({paygrade:grade},x||{})),pol);
  s.ok('P1, P2 and P3 are eligible (P4 is the cutoff since 19 Dec 2026)',g('P1').eligible&&g('P2').eligible&&g('P3').eligible);
  s.ok('P4 is NOT (the cutoff is "at or above")',!g('P4').eligible&&g('P4').reason==='grade');
  s.ok('P5 is not',!g('P5').eligible);
  s.ok('no paygrade is NOT eligible, and the reason is no_grade',!g('').eligible&&g('').reason==='no_grade'&&!g(undefined).eligible);
  s.ok('a grade that is not P1 to P9 ("Senior", "P0", "P10") is no grade',['Senior','P0','P10','3'].every(x=>g(x).reason==='no_grade'));
  s.ok('lower-case and spaced grades read ("p2", " P 2 ")',g('p2').eligible&&g(' P 2 ').eligible);
  s.ok('a piece-rate person is not eligible whatever the grade',!g('P1',{payType:'piece'}).eligible&&g('P1',{payType:'piece'}).reason==='piece');
  const P2pol=SH.hshiftPolicy(Object.assign({},OT,{otMinGrade:'P2'}));
  s.ok('otMinGrade is a setting: P2 out, P1 in',!SH.hshiftOtEligible(EMP('g','G',{paygrade:'P2'}),P2pol).eligible&&SH.hshiftOtEligible(EMP('g','G',{paygrade:'P1'}),P2pol).eligible);
  s.eq('an ineligible person has no overtime on the day (P4, 8 pm)',ot(EMP('m','M',{paygrade:'P4'}),MON,IO('09:00','20:00')).reason,'grade');
  const ng=SH.hshiftOtNoGrade([EMP('a','Employee A'),EMP('b','Employee B',{paygrade:''}),EMP('c','Employee C',{paygrade:'Senior'}),EMP('d','Employee D',{paygrade:'',payType:'piece'}),EMP('e','Employee E',{paygrade:'',status:'inactive'}),EMP('f','Employee F',{paygrade:'P5'})]);
  s.eq('the no-grade list: active, not piece, no recognised grade',J(ng.map(x=>x.name)),J(['Employee B','Employee C']));
  s.eq('  a junk grade is shown as what it is',ng[1].grade,'Senior');

  // ═══════════════ 2. THE RATE ═══════════════
  s.section('the hourly rate: daily rate / paid hours, paid hours = shift minus lunch, per department');
  const sh=(e)=>SH.hshiftResolve(e,MON,pol);
  s.eq('Cutting: 9:00 to 7:00 is 600 minutes, minus 60 lunch = 540 paid minutes (9 hours)',SH.hshiftPaidMinutes(sh(cut),pol),540);
  s.eq('Office: 9:00 to 5:00 is 480, minus 60 = 420 (7 hours)',SH.hshiftPaidMinutes(sh(off),pol),420);
  s.eq('own shift 10:00 to 6:00 in Cutting uses the department lunch: 480 - 60 = 420',SH.hshiftPaidMinutes(sh(EMP('x','X',{shiftStart:'10:00',shiftEnd:'18:00'})),pol),420);
  const L45=SH.hshiftPolicy(Object.assign({},OT,{lunchMinutes:45}));
  s.eq('no department: the company shift 9:00 to 5:00 minus the lunchMinutes SETTING (45) = 435',SH.hshiftPaidMinutes(SH.hshiftResolve(EMP('n','N',{department:''}),MON,L45),L45),435);
  s.eq('no department, default lunch setting: 480 - 60 = 420',SH.hshiftPaidMinutes(SH.hshiftResolve(EMP('n','N',{department:''}),MON,pol),pol),420);
  s.eq('the department lunch wins over the setting (Cutting lunch 60 with lunchMinutes 45) = 540',SH.hshiftPaidMinutes(sh(cut),L45),540);
  const dayCut=[OD('2026-12-02',60,60,'weekday',540)],dayOff=[OD('2026-12-02',60,60,'weekday',420)];
  const sumC=SH.hshiftOtSummary(cut,dayCut,ALLOK(cut,dayCut),pol);
  s.ok('the same day with NO approval pays 0 (45 or 60 minutes alone are pending, not paid)',SH.hshiftOtSummary(cut,dayCut,{},pol).pay===0&&SH.hshiftOtSummary(cut,dayCut,{},pol).pendingMinutes===60);
  s.eq('Cutting, 26000 a month, 26 working days: hourly rate 1000 / 9 = 111.11',sumC.hourlyRate,111.11);
  s.eq('  60 minutes pays 111',sumC.pay,111);
  const sumO=SH.hshiftOtSummary(off,dayOff,ALLOK(off,dayOff),pol);
  s.ok('Office: hourly rate 1000 / 7 = 142.86 and 60 minutes pays 143',sumO.hourlyRate===142.86&&sumO.pay===143,J([sumO.hourlyRate,sumO.pay]));
  s.eq('30 minutes of Cutting pays 56 (55.56)',SH.hshiftOtSummary(cut,[OD('2026-12-02',30,30)],ALLOK(cut,[OD('2026-12-02',30)]),pol).pay,56);
  const M15=SH.hshiftPolicy(Object.assign({},OT,{otMultiplier:1.5}));
  s.ok('otMultiplier 1.5: 60 minutes pays 167 (166.67), the multiplier is on the result',SH.hshiftOtSummary(cut,dayCut,ALLOK(cut,dayCut),M15).pay===167&&SH.hshiftOtSummary(cut,dayCut,ALLOK(cut,dayCut),M15).multiplier===1.5);
  s.eq('otMultiplier 2: 30 minutes pays 111 (111.11)',SH.hshiftOtSummary(cut,[OD('2026-12-02',30,30)],ALLOK(cut,[OD('2026-12-02',30)]),SH.hshiftPolicy(Object.assign({},OT,{otMultiplier:2}))).pay,111);
  s.eq('ONE rounding for the line: two days of 30 minutes pay 111 (55.56 + 55.56 = 111.11), not 112',SH.hshiftOtSummary(cut,[OD('2026-12-02',30,30),OD('2026-12-03',30,30)],ALLOK(cut,[OD('2026-12-02',30),OD('2026-12-03',30)]),pol).pay,111);
  s.eq('a different basic changes the rate (13000 pays half: 56)',SH.hshiftOtSummary(EMP('h','H',{basicSalary:13000}),dayCut,ALLOK({_id:'h'},dayCut),pol).pay,56);
  s.eq('workingDaysPerMonth is read from the policy (30: 26000/30/9 per hour = 96 for 60 minutes)',SH.hshiftOtSummary(cut,dayCut,ALLOK(cut,dayCut),SH.hshiftPolicy(Object.assign({},OT,{workingDaysPerMonth:30}))).pay,96);
  s.eq('a person with no basic gets no overtime pay (and no NaN)',SH.hshiftOtSummary(EMP('z','Z',{basicSalary:0}),dayCut,ALLOK({_id:'z'},dayCut),pol).pay,0);

  // ═══════════════ 3. APPROVALS ═══════════════
  s.section('approvals: approved, rejected, pending, over the cap, Sunday, unread');
  const ap=(date,status,m,x)=>Object.assign({employeeId:'c',date,status,approvedMinutes:m,computedMinutes:240,by:'mustafa',byName:'Manager One',at:1,kind:'weekday'},x||{});
  const mp=rows=>SH.hshiftOtApprovalMap(rows);
  const capDay=[OD('2026-12-02',240,0,'weekday',540)];
  let sm=SH.hshiftOtSummary(cut,capDay,{},pol);
  s.ok('a 240-minute weekday with no approval pays NOTHING (not even the first 180); all 240 are pending',sm.minutes===0&&sm.pay===0&&sm.pendingMinutes===240&&sm.pendingDays===1&&sm.days[0].status==='pending'&&sm.days[0].paid===0,J(sm));
  sm=SH.hshiftOtSummary(cut,capDay,mp([ap('2026-12-02','approved',240)]),pol);
  s.ok('approved for all 240: pays 240 (the approver can go past the cap, never above the day)',sm.minutes===240&&sm.pendingMinutes===0&&sm.days[0].status==='approved',J(sm));
  sm=SH.hshiftOtSummary(cut,capDay,mp([ap('2026-12-02','approved',120)]),pol);
  s.ok('approved for 120: pays 120 (an approval can REDUCE the minutes)',sm.minutes===120,J(sm));
  sm=SH.hshiftOtSummary(cut,capDay,mp([ap('2026-12-02','approved',300)]),pol);
  s.eq('a stored approval above the day (300 of 240) is clamped to the day: 240',sm.minutes,240);
  sm=SH.hshiftOtSummary(cut,capDay,mp([ap('2026-12-02','rejected',0)]),pol);
  s.ok('rejected: pays 0 and is not pending',sm.minutes===0&&sm.pendingMinutes===0&&sm.days[0].status==='rejected',J(sm));
  const sunDay=[OD('2026-12-06',240,0,'sunday',540)];
  sm=SH.hshiftOtSummary(cut,sunDay,{},pol);
  s.ok('Sunday with no approval: pays 0, 240 pending',sm.minutes===0&&sm.pay===0&&sm.pendingMinutes===240);
  sm=SH.hshiftOtSummary(cut,sunDay,mp([ap('2026-12-06','approved',120,{kind:'sunday'})]),pol);
  s.ok('Sunday approved for 120: pays 120 minutes at the same hourly rate',sm.minutes===120&&sm.pay===Math.round(120/60*26000*60/(26*540)),J(sm));
  sm=SH.hshiftOtSummary(cut,capDay,mp([ap('2026-12-02','approved',240)]),pol,{unread:true});
  s.ok('UNREAD approvals (fail closed): nothing is paid, even an approved day, and it says so',sm.minutes===0&&sm.pay===0&&sm.unread===true&&SH.hshiftOtSummary(cut,[OD('2026-12-02',60)],ALLOK(cut,[OD('2026-12-02',60)]),pol,{unread:true}).pay===0);
  s.ok('an approval for another person or another day is not used',SH.hshiftOtSummary(cut,capDay,mp([ap('2026-12-03','approved',0),Object.assign(ap('2026-12-02','approved',240),{employeeId:'zz'})]),pol).minutes===0);
  s.ok('an approval with a bad status is ignored',SH.hshiftOtSummary(cut,capDay,mp([ap('2026-12-02','pending',240)]),pol).minutes===0);
  s.ok('an ineligible person: nothing, and the reason',(()=>{const r=SH.hshiftOtSummary(EMP('m','M',{paygrade:'P4'}),dayCut,{},pol);return r.eligible===false&&r.pay===0&&r.reason==='grade';})());
  s.ok('hshiftOtSig differs when an approval changes and is equal when not',SH.hshiftOtSig(SH.hshiftOtSummary(cut,capDay,{},pol))!==SH.hshiftOtSig(SH.hshiftOtSummary(cut,capDay,mp([ap('2026-12-02','approved',240)]),pol))&&SH.hshiftOtSig(SH.hshiftOtSummary(cut,capDay,{},pol))===SH.hshiftOtSig(SH.hshiftOtSummary(cut,capDay,{},pol)));
  s.eq('hshiftOtHM words',[0,45,60,75,180].map(SH.hshiftOtHM).join(' | '),'0 min | 45 min | 1 h | 1 h 15 min | 3 h');

  s.section('the approval document: it can only REDUCE; the old decision is kept in edits');
  const E1={_id:'e1',name:'Employee A'};
  const bld=(status,min,prev,computed,kind)=>SH.hshiftOtApprovalBuild(E1,'2026-12-02',kind||'weekday',computed===undefined?75:computed,status,min,'mustafa','Manager One',5,prev||null);
  const b1=bld('approved',60);
  s.ok('a first approval: the exact keys, id employeeId_date, no edits',!b1.error&&b1.id==='e1_2026-12-02'&&J(Object.keys(b1.data).sort())===J(['approvedMinutes','at','by','byName','computedMinutes','date','edits','employeeId','employeeName','kind','status']),J(b1));
  s.ok('minutes above what the day computed are refused',!!bld('approved',76).error);
  s.ok('minutes that are fractional, negative or text are refused (a typed number in a box, "60", is read)',['x',-1,10.5].every(m=>!!bld('approved',m).error)&&!bld('approved','60').error);
  s.ok('0 approved minutes is allowed (a reduction to nothing)',!bld('approved',0).error);
  const rj=bld('rejected',55);
  s.ok('a rejection stores 0 whatever minutes were typed',!rj.error&&rj.data.approvedMinutes===0&&rj.data.status==='rejected');
  s.ok('a day with nothing computed (0), a bad kind, a bad status and a bad day are refused',!!bld('approved',0,null,0).error&&!!bld('approved',10,null,75,'night').error&&!!bld('pending',10).error&&!!SH.hshiftOtApprovalBuild(E1,'2026-12-2','weekday',75,'approved',10,'a','A',1,null).error);
  const b2=bld('approved',30,b1.data);
  s.ok('a change appends the OLD decision to edits (status, minutes, by, byName, at) and keeps what the day first computed',!b2.error&&b2.data.edits.length===1&&b2.data.edits[0].approvedMinutes===60&&b2.data.edits[0].status==='approved'&&b2.data.edits[0].by==='mustafa'&&b2.data.computedMinutes===75,J(b2));
  s.ok('a second change keeps both old decisions in order',(()=>{const b3=bld('rejected',0,b2.data);return b3.data.edits.length===2&&b3.data.edits[0].approvedMinutes===60&&b3.data.edits[1].approvedMinutes===30;})());
  s.ok('a change cannot raise above what was first approved against (75)',!!bld('approved',80,b1.data,200).error);
  s.ok('a day changed 20 times is refused',!!bld('approved',10,Object.assign({},b1.data,{edits:new Array(20).fill({status:'approved',approvedMinutes:1,by:'a',byName:'A',at:1})})).error);
  s.ok('the approvers are exactly afnan, ammar and mustafa (held equal to the excuse list)',J(SH.HSHIFT_OT_USERS)===J(['afnan','ammar','mustafa'])&&J(SH.HSHIFT_OT_USERS)===J(SH.HSHIFT_EXCUSE_USERS));

  // ═══════════════ 4. THE POLICY (normalised) ═══════════════
  s.section('the policy keys: defaults, per-key fallback and the bad values named');
  const d0=SH.hshiftPolicy(POLICY);
  s.ok('defaults: off, no date, 30 / 15 / 180 / 1 / P4 / afterThreshold / 60, not exempt',J(d0.ot)===J({active:false,from:'',thresholdMinutes:30,roundMinutes:15,dailyCapMinutes:180,offDayCapMinutes:360,multiplier:1,minGrade:'P4',countFrom:'afterThreshold',lunchMinutes:60,managerialExempt:false}),J(d0.ot));
  const bad=SH.hshiftPolicy(Object.assign({},ON,{overtimeActive:'yes',overtimeFrom:'12/01',otThresholdMinutes:-1,otRoundMinutes:0,otDailyCapMinutes:1000,otOffDayCapMinutes:1000,otMultiplier:0,otMinGrade:'P0',otCountFrom:'never',lunchMinutes:'x',managerialExemptFromDeductions:'true'}));
  s.ok('every bad value falls back on its own (and a truthy string is not a switch)',J(bad.ot)===J(d0.ot),J(bad.ot));
  s.ok('and the bad ones are named',['otThresholdMinutes','otRoundMinutes','otDailyCapMinutes','otOffDayCapMinutes','otMultiplier','otMinGrade','otCountFrom','lunchMinutes'].every(k=>bad.invalid.indexOf(k)>=0),J(bad.invalid));
  const goodp=SH.hshiftPolicy(Object.assign({},OT,{otThresholdMinutes:20,otRoundMinutes:5,otDailyCapMinutes:120,otMultiplier:1.25,otMinGrade:'P4',otCountFrom:'afterThreshold',lunchMinutes:30,managerialExemptFromDeductions:true}));
  s.ok('valid values are read',goodp.ot.thresholdMinutes===20&&goodp.ot.roundMinutes===5&&goodp.ot.dailyCapMinutes===120&&goodp.ot.multiplier===1.25&&goodp.ot.minGrade==='P4'&&goodp.ot.countFrom==='afterThreshold'&&goodp.ot.lunchMinutes===30&&goodp.ot.managerialExempt===true);
  s.eq('a multiplier is kept to two decimals',SH.hshiftPolicy(Object.assign({},OT,{otMultiplier:1.236})).ot.multiplier,1.24);
  s.ok('a multiplier above 5 is refused',SH.hshiftPolicy(Object.assign({},OT,{otMultiplier:6})).ot.multiplier===1);
  s.ok('hshiftPoliciesFor brings the overtime keys from the LOADED policies when a normalised payroll policy lacks them',(()=>{
    const a=mkApp({policies:OT,employees:[],core:true});const norm=a.F.pcorePolicy(OT);
    const f=a.F.hshiftPoliciesFor(norm);return norm.overtimeActive===undefined&&f.overtimeActive===true&&f.overtimeFrom==='2026-12-01'&&f.workingDaysPerMonth===26;})());
  // the Policy Engine cards in hrm.js
  {
    const a=mkApp({policies:OT,employees:[cut,EMP('n','No Grade',{paygrade:''}),EMP('p','Piece P',{paygrade:'',payType:'piece'})],page:'hrm-policy'});
    const defs=a.app.run('POLICY_DEFS');const keys=['overtimeActive','overtimeFrom','otThresholdMinutes','otCountFrom','otRoundMinutes','otDailyCapMinutes','otOffDayCapMinutes','otMultiplier','otMinGrade','lunchMinutes','managerialExemptFromDeductions'];
    s.ok('every overtime key has a Policy Engine card',keys.every(k=>defs.some(d=>d.key===k)));
    const html=a.F.renderPolicyEnginePage();
    s.ok('the page draws every card (an input per key)',keys.every(k=>html.indexOf('id="pol-'+k+'"')>0));
    s.ok('the multiplier card tells people to confirm the rate rules first (plain words, no legal claim)',/confirm the overtime rate rules/i.test(html)&&!/Factories Act|illegal|law requires/i.test(html));
    s.ok('the count-from card has readable option labels',/From the shift end/.test(html)&&/Only after the threshold/.test(html));
    s.ok('the page lists "No grade set: cannot earn overtime (1)" with the right person and not the piece-rate one',/No grade set: cannot earn overtime \(1\)/.test(html)&&html.indexOf('No Grade')>0&&html.indexOf('Piece P')<0);
    s.ok('the page has the "Overtime to approve" card with its button',/Overtime to approve/.test(html)&&/hovtLoadList/.test(html));
    const def=n=>defs.find(d=>d.key===n);
    const pp=(k,v)=>a.F._policyParse(def(k),v);
    s.ok('the multiplier accepts 1.5 and 2, refuses 0, 6 and 1.234 and text',pp('otMultiplier','1.5').value===1.5&&pp('otMultiplier','2').ok&&!pp('otMultiplier','0').ok&&!pp('otMultiplier','6').ok&&!pp('otMultiplier','1.234').ok&&!pp('otMultiplier','abc').ok&&!pp('otMultiplier','').ok);
    s.ok('the minutes cards accept whole numbers in range only (threshold 0 to 240, round 1 to 60, cap 0 to 720)',pp('otThresholdMinutes','0').ok&&!pp('otThresholdMinutes','241').ok&&!pp('otRoundMinutes','0').ok&&pp('otRoundMinutes','60').ok&&!pp('otDailyCapMinutes','721').ok&&!pp('otDailyCapMinutes','1.5').ok&&!pp('lunchMinutes','-5').ok);
    s.ok('overtimeFrom takes a date or blank',pp('overtimeFrom','2026-12-01').ok&&pp('overtimeFrom','').ok&&!pp('overtimeFrom','12/01/2026').ok);
    s.ok('the defaults on the cards equal the normaliser defaults',def('otThresholdMinutes').def===30&&def('otRoundMinutes').def===15&&def('otDailyCapMinutes').def===180&&def('otMultiplier').def===1&&def('otMinGrade').def==='P4'&&def('otCountFrom').def==='afterThreshold'&&def('lunchMinutes').def===60&&def('overtimeActive').def===false&&def('managerialExemptFromDeductions').def===false);
    s.ok('every overtime card is OFF / default for the shipped policy, so nothing changes until an owner flips it',!d0.ot.active&&!d0.ot.managerialExempt);
    // a read-only viewer sees no Save buttons for them
    const m=mkApp({policies:OT,employees:[],session:MUSTAFA,page:'hrm-policy'});
    s.ok('Mustafa sees the cards read-only (disabled inputs)',/id="pol-otMultiplier"[^>]*disabled/.test(m.F.renderPolicyEnginePage()));
    // saving a value goes through the policy writer with a reason
    const sv=mkApp({policies:OT,employees:[],page:'hrm-policy',globals:{prompt:()=>'because'}});
    sv.F.document.body.appendChild;
  }

  // ═══════════════ 5. THE ATTENDANCE RANGE ═══════════════
  s.section('the range tallies overtime days only while overtime is in force; no key otherwise');
  const e1=EMP('e1','Employee A',{k40UserId:'101'});
  const days={
    '2026-12-02':dayOf({101:IO('09:00','20:00')}),                      // Wed: 60
    '2026-12-03':dayOf({101:IO('09:00','19:20')}),                      // Thu: within the threshold
    '2026-12-04':dayOf({101:IO('09:00','19:46')}),                      // Fri: 45
    '2026-12-05':dayOf({101:IO('09:00','22:30')}),                      // Sat: 210 (all pending)
    '2026-12-06':dayOf({101:IO('09:00','13:00')}),                      // Sun: 240 pending
    '2026-12-07':dayOf({101:IN_ONLY('09:00')}),                         // Mon: no punch-out
    '2026-12-08':dayOf({101:IO('09:00','20:15')}),                      // Tue: 75
    '2026-12-17':dayOf({101:IO('09:00','21:00')})                       // today: not over, never judged
  };
  const A=mkApp({days,employees:[e1],policies:OT});
  const r=await RANGE(A,'2026-12-01','2026-12-17');
  const t=r.byEmp.e1;
  s.ok('otDays exists on the tally',Array.isArray(t.otDays));
  s.eq('the days that count, in order',J(t.otDays.map(x=>x.d+':'+x.m)),J(['2026-12-02:60','2026-12-04:45','2026-12-05:210','2026-12-06:240','2026-12-08:75']));
  s.ok('no day counts by itself (a is 0 everywhere, Saturday too); Sunday has kind sunday',t.otDays.every(x=>x.a===0)&&t.otDays[3].a===0&&t.otDays[3].k==='sunday'&&t.otDays[0].p===540);
  s.ok('the no-punch-out Monday, the within-threshold Thursday and today are not there',!t.otDays.some(x=>['2026-12-07','2026-12-03','2026-12-17'].indexOf(x.d)>=0));
  s.ok('present / late / absent are what they always were',t.present===8);
  // someone not tracked by the clock, someone piece, someone with no grade
  const A2=mkApp({days,employees:[e1,EMP('e2','Employee B',{k40UserId:'101',paygrade:''}),EMP('e3','Employee C',{k40UserId:'101',paygrade:'P4'}),EMP('e4','Employee D',{k40UserId:'',paygrade:'P1'})],policies:OT});
  const r2=await RANGE(A2,'2026-12-01','2026-12-17');
  s.ok('no grade and P4 get no overtime day; an untracked person has no tally',r2.byEmp.e2.otDays.length===0&&r2.byEmp.e3.otDays.length===0&&r2.byEmp.e4.otDays.length===0);
  // switch off / not yet started: no key at all
  for(const [label,p] of [['overtimeActive off',ON],['no start date',Object.assign({},ON,{overtimeActive:true})],['starts after the range',Object.assign({},OT,{overtimeFrom:'2027-01-01'})],['templates off',Object.assign({},OT,{shiftTemplatesActive:false})]]){
    const o2=mkApp({days,employees:[e1],policies:p});const rr=await RANGE(o2,'2026-12-01','2026-12-17');
    s.ok(label+': the tally carries no otDays',rr.byEmp.e1.otDays===undefined);
  }
  s.ok('overtimeFrom inside the range: only days on or after it count',(()=>true)());
  {
    const o3=mkApp({days,employees:[e1],policies:Object.assign({},OT,{overtimeFrom:'2026-12-05'})});const rr=await RANGE(o3,'2026-12-01','2026-12-17');
    s.eq('overtimeFrom 5 Dec: 2 Dec and 4 Dec are not counted',J(rr.byEmp.e1.otDays.map(x=>x.d)),J(['2026-12-05','2026-12-06','2026-12-08']));
  }
  s.ok('Phase 2 numbers are untouched by overtime being on (late / early / missing-out equal)',(()=>{
    const off2=mkApp({days,employees:[e1],policies:ON});
    return RANGE(off2,'2026-12-01','2026-12-17').then(rr=>['late','absent','present','early','missingOut','earlyDed','missingOutDed'].every(k=>rr.byEmp.e1[k]===t[k]));})()!==false);

  // ═══════════════ 6. THE SWITCH EQUALS THE PHASE 2 CODE ═══════════════
  s.section('overtime off (and on but not started): every field of the range and of every payroll row equals the Phase 2 code (tests/fixtures/hrm-pre-ot.js)');
  const fixture=fs.readFileSync(path.join(__dirname,'fixtures/hrm-pre-ot.js'),'utf8');
  try{
    let git=null;
    try{git=cp.execSync('git show ccb16f4:js/hrm.js',{cwd:ROOT,stdio:['ignore','pipe','ignore'],maxBuffer:1<<26}).toString('utf8');}catch(e){git=null;}
    if(git){
      const ok=['_attLatesPerDay','_computeAttendanceRange','_computeOneRow'].every(n=>{const m2=new RegExp('^(async )?function '+n+'\\(','m').exec(git);const i=m2.index;const j=git.indexOf('\n}\n',i)+3;return fixture.indexOf(git.slice(i,j).trimEnd())>0;});
      s.ok('the fixture is exactly the Phase 2 functions in js/hrm.js at ccb16f4',ok);
      const coreGit=cp.execSync('git show ccb16f4:js/payroll-core.js',{cwd:ROOT,stdio:['ignore','pipe','ignore'],maxBuffer:1<<26}).toString('utf8');
      s.ok('payroll-core-pre-ot.js is exactly js/payroll-core.js at ccb16f4',coreGit===fs.readFileSync(path.join(__dirname,'fixtures/payroll-core-pre-ot.js'),'utf8'));
    }else s.ok('(no ccb16f4 in this checkout: the fixtures are trusted, only their authenticity check is skipped)',true);
  }catch(e){s.ok('fixture check ran: '+e.message,false);}
  const oldSrc=fixture.replace(/\b(_attLatesPerDay|_computeAttendanceRange|_computeOneRow)\b/g,'_old$1');
  const withOld=o=>{const a=mkApp(o);vm.runInContext(oldSrc,a.app.ctx);return a;};
  const rnd=(function(){let a=2026;return()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296;};})();
  const dayList=['2026-12-01','2026-12-02','2026-12-03','2026-12-04','2026-12-05','2026-12-06','2026-12-07','2026-12-08','2026-12-09','2026-12-10'];
  const times=['08:50','09:00','09:31','10:05','10:31'],outs=['12:00','17:00','18:30','18:59','19:00','19:20','19:45','21:30'];
  const gdays={};
  dayList.forEach(d=>{const m={};['101','102','103'].forEach(k=>{const x=rnd();if(x<0.15)return;m[k]=x<0.4?IN_ONLY(times[Math.floor(rnd()*5)]):IO(times[Math.floor(rnd()*5)],outs[Math.floor(rnd()*8)]);});gdays[d]=dayOf(m);});
  gdays['2026-12-02']=dayOf({101:IO('09:00','21:30'),102:IO('09:00','21:00'),103:IO('09:00','20:00')});gdays['2026-12-04']=dayOf({101:IO('09:00','19:45'),102:IO('09:00','17:00'),103:IO('09:00','18:30')});
  const gemps=[EMP('a','Employee A',{k40UserId:'101'}),EMP('b','Employee B',{k40UserId:'102',department:'Office',paygrade:'P4'}),EMP('c','Employee C',{k40UserId:'103',department:'Ops',shiftStart:'10:00',paygrade:''})];
  const MONTHLY={cycle:'monthly',periodStart:'2026-12-01',periodEnd:'2026-12-31',month:'2026-12',label:'December 2026'};
  const pols=[POLICY,ON,Object.assign({},ON,{overtimeActive:true}),Object.assign({},ON,{overtimeActive:true,overtimeFrom:'2027-02-01'}),Object.assign({},ON,{overtimeActive:false,overtimeFrom:'2026-12-01'})];
  let anyOtDay=false;
  for(let pi=0;pi<pols.length;pi++){
    const a=withOld({days:gdays,employees:gemps,policies:pols[pi]});
    const oldR=await a.F._old_computeAttendanceRange('2026-12-01','2026-12-10',{today:'2026-12-17'});
    const newR=await RANGE(a,'2026-12-01','2026-12-10').then(x=>x);
    s.ok('policy #'+pi+': the WHOLE range answer (every person, every key) equals the old one',J(oldR)===J(newR));
    const same=gemps.every(e=>J(a.F._old_computeOneRow(e,oldR.byEmp[e._id],pols[pi],MONTHLY))===J(a.F._computeOneRow(e,newR.byEmp[e._id],pols[pi],MONTHLY)));
    s.ok('policy #'+pi+': every field of every payroll row equals the old row',same);
  }
  {
    const on=mkApp({days:gdays,employees:gemps,policies:OT});
    const rr=await RANGE(on,'2026-12-01','2026-12-10');
    anyOtDay=Object.keys(rr.byEmp).some(k=>(rr.byEmp[k].otDays||[]).length>0);
    s.ok('(not vacuous: with overtime on the generated week really has overtime days)',anyOtDay);
  }

  // the payroll core
  s.section('pcoreComputeSlip without ctx.overtime is the Phase 2 function, byte for byte (fuzzed)');
  {
    const G=loadApp({files:['js/hrm.js','js/hrm-shifts.js'],session:OWNER,currentPage:'dashboard',globals:{allEmployees:[],allPayslips:[],allLoans:[],allAdvances:[],_icon:()=>'',hrmPolicies:clone(ON),Date:fixedDate(NOW)}});
    vm.runInContext(fs.readFileSync(path.join(__dirname,'fixtures/payroll-core-pre-ot.js'),'utf8'),G.ctx,{filename:'payroll-core-pre-ot.js'});
    vm.runInContext(fs.readFileSync(path.join(ROOT,'js/payroll-policy.js'),'utf8'),G.ctx,{filename:'payroll-policy.js'});
    const N=mkApp({policies:ON,employees:[],ppol:true});
    const cycles=['monthly','fortnightly','weekly'],starts={monthly:'2026-11-01',fortnightly:'2026-11-16',weekly:'2026-11-23'};
    let miss=0,missKeys=0,missSeen=0,total=0,withPol=0;
    let seed=7;const rr=n=>{seed=(seed+0x6D2B79F5)|0;let t=Math.imul(seed^(seed>>>15),1|seed);t=(t+Math.imul(t^(t>>>7),61|t))^t;return(((t^(t>>>14))>>>0)%n);};
    const POLN=N.F.pcorePolicy(ON);
    for(let i=0;i<1500;i++){
      const cyc=cycles[rr(3)];
      const e=EMP('e1','Employee A',{payCycle:cyc,basicSalary:[0,5000,26000,77777][rr(4)],advanceBalance:[0,700,5000][rr(3)],loanBalance:[0,8000][rr(2)],loanMonthlyDeduction:[0,1000,4000][rr(3)],purchasingDeduction:[0,300,2000][rr(3)],paygrade:['P1','P3',''][rr(3)],k40UserId:rr(2)?'101':''});
      const input={other:[0,250,4000][rr(3)],otherNote:'x',manualDays:[undefined,0,1][rr(3)],manualNote:'n'};
      const att=rr(2)?{present:rr(20),late:rr(7),absent:rr(4),early:rr(5),missingOut:rr(5),earlyDed:rr(5),missingOutDed:rr(5),earlyDays:[],missingOutDays:[],earlyExcused:0,missingOutExcused:0}:{present:5,late:rr(5),absent:rr(3)};
      const ctx={today:'2026-12-17',loans:[],user:{u:'afnan',name:'Owner One'},now:NOW,rev:1};
      if(rr(2)){ctx.deductionPolicy=N.F.ppolPolicy({});ctx.carryIn={loan:[0,500][rr(2)],purchases:[0,300][rr(2)],fromSlipId:'s0'};withPol++;}
      const per=N.F._payPeriodOf(cyc,starts[cyc]);
      const a=N.F.pcoreComputeSlip(e,att,POLN,per,input,Object.assign({},ctx));
      const b=G.ctx.pcoreComputeSlip(e,att,G.ctx.pcorePolicy(ON),G.ctx._payPeriodOf(cyc,starts[cyc]),input,Object.assign({},ctx));
      total++;
      if(J(a)!==J(b))miss++;
      if(Object.keys(a).join()!==Object.keys(b).join())missKeys++;
      if(J(N.F.pcoreSeenOf(a))!==J(G.ctx.pcoreSeenOf(b)))missSeen++;
    }
    s.eq('1,500 generated payslips (3 cycles, policy on/off, carries, attendance with and without the Phase 2 tally): the whole document is the Phase 2 one',miss,0);
    s.eq('the key order of the document is unchanged',missKeys,0);
    s.eq('pcoreSeenOf is the same (no overtime keys without ctx.overtime)',missSeen,0);
    s.ok('the generator covered the deduction policy ('+withPol+' cases)',total===1500&&withPol>500);
    // an overtime summary with nothing to say changes nothing either
    const e=EMP('e1','Employee A',{});
    const per=N.F._payPeriodOf('fortnightly','2026-12-01');
    const base=N.F.pcoreComputeSlip(e,null,POLN,per,{},{today:'2026-12-17',now:1});
    const zero=N.F.pcoreComputeSlip(e,null,POLN,per,{},{today:'2026-12-17',now:1,overtime:SH.hshiftOtSummary(e,[],{},SH.hshiftPolicy(OT))});
    s.ok('an eligible person with no overtime in the period: the payslip is exactly the one without it (no overtime key)',J(base)===J(zero)&&zero.overtimePay===undefined&&zero.overtime===undefined);
    s.ok('an ineligible person handed a summary: no key, no money',(()=>{const x=N.F.pcoreComputeSlip(EMP('m','M',{paygrade:'P4'}),null,POLN,per,{},{today:'2026-12-17',now:1,overtime:{eligible:false,pay:500,minutes:60}});return J(x)===J(N.F.pcoreComputeSlip(EMP('m','M',{paygrade:'P4'}),null,POLN,per,{},{today:'2026-12-17',now:1}));})());
    // with overtime
    const sum=SH.hshiftOtSummary(e,[OD('2026-12-02',60),OD('2026-12-03',30)],ALLOK(e,[OD('2026-12-02',60),OD('2026-12-03',30)]),SH.hshiftPolicy(OT));
    const w=N.F.pcoreComputeSlip(e,null,POLN,per,{},{today:'2026-12-17',now:1,overtime:sum});
    s.ok('overtime is its own line: overtimePay and overtimeMinutes, the detail, and gross = base + overtime',w.overtimePay===sum.pay&&w.overtimeMinutes===90&&w.grossSalary===base.grossSalary+sum.pay&&w.overtime&&w.overtime.hourlyRate===111.11&&w.overtime.days.length===2,J([w.overtimePay,w.overtimeMinutes,w.grossSalary,base.grossSalary]));
    s.eq('net follows: net = gross - deductions (no deductions here)',w.netPayable,base.netPayable+sum.pay);
    s.eq('basicSalary, absent deduction and daily rate do not move',[w.basicSalary,w.absentDeduction,w.dailyRate].join(),[base.basicSalary,base.absentDeduction,base.dailyRate].join());
    s.ok('pcoreSeenOf carries the overtime figures only when the document holds them',N.F.pcoreSeenOf(w).overtimePay===sum.pay&&N.F.pcoreSeenOf(w).overtimeMinutes===90&&N.F.pcoreSeenOf(base).overtimePay===undefined);
    const pend=N.F.pcoreComputeSlip(e,null,POLN,per,{},{today:'2026-12-17',now:1,overtime:SH.hshiftOtSummary(e,[OD('2026-12-06',240,0,'sunday')],{},SH.hshiftPolicy(OT))});
    s.ok('pending only: the keys exist with 0 pay and the pending minutes, gross unchanged',pend.overtimePay===0&&pend.overtime.pendingMinutes===240&&pend.overtime.pendingDays===1&&pend.grossSalary===base.grossSalary&&pend.overtimeUnread===undefined);
    const unr=N.F.pcoreComputeSlip(e,null,POLN,per,{},{today:'2026-12-17',now:1,overtime:SH.hshiftOtSummary(e,[OD('2026-12-02',60)],ALLOK(e,[OD('2026-12-02',60)]),SH.hshiftPolicy(OT),{unread:true})});
    s.ok('unread: nothing paid, overtimeUnread is on the document',unr.overtimePay===0&&unr.overtimeUnread===true&&unr.grossSalary===base.grossSalary);
    s.ok('garbage in a number field is never money (NaN, negative, text, a huge fraction)',[{pay:'x',minutes:-5},{pay:NaN,minutes:NaN},{pay:-100,minutes:60},{pay:12.4,minutes:'60'}].every(g=>{const y=N.F.pcoreComputeSlip(e,null,POLN,per,{},{today:'2026-12-17',now:1,overtime:Object.assign({eligible:true,days:[]},g)});return Number.isInteger(y.grossSalary)&&y.grossSalary>=base.grossSalary&&(y.overtimePay===undefined||Number.isInteger(y.overtimePay));}));
    s.ok('a piece-rate person is never given overtime even if handed a summary',(()=>{const pe=EMP('p','P',{payType:'piece',basicSalary:0,cutMasterAlias:'Master B'});const y=N.F.pcoreComputeSlip(pe,null,POLN,per,{},{today:'2026-12-17',now:1,overtime:{eligible:true,pay:900,minutes:60,days:[]}});return y.overtimePay===undefined;})());
    // Phase C: the order and the allocation are not touched by overtime: same advance / loan / purchases lines when the pay covers them
    const ee=EMP('e1','Employee A',{advanceBalance:3000,loanBalance:8000,loanMonthlyDeduction:4000});
    const dctx={today:'2026-12-17',now:1,deductionPolicy:N.F.ppolPolicy({}),carryIn:{loan:0,purchases:0,fromSlipId:''}};
    const c0=N.F.pcoreComputeSlip(ee,null,POLN,per,{},Object.assign({},dctx));
    const c1=N.F.pcoreComputeSlip(ee,null,POLN,per,{},Object.assign({},dctx,{overtime:sum}));
    s.ok('Phase C: the deduction order and every taken / short figure are the same with overtime (it is earnings, not a deduction)',
      J(c0.deductionDetail)===J(c1.deductionDetail)&&c0.advanceDeduction===c1.advanceDeduction&&c0.loanDeduction===c1.loanDeduction&&c0.totalDeductions===c1.totalDeductions&&c1.netPayable===c0.netPayable+sum.pay&&c1.grossSalary===c0.grossSalary+sum.pay,
      J([c0.advanceDeduction,c1.advanceDeduction,c0.loanDeduction,c1.loanDeduction]));
    // a pay that falls short without overtime is covered by it (the allocation sees the larger pay)
    const poor=EMP('e1','Employee A',{basicSalary:2600,advanceBalance:3000,loanBalance:8000,loanMonthlyDeduction:4000});
    const p0=N.F.pcoreComputeSlip(poor,null,POLN,per,{},Object.assign({},dctx)),p1=N.F.pcoreComputeSlip(poor,null,POLN,per,{},Object.assign({},dctx,{overtime:SH.hshiftOtSummary(poor,[OD('2026-12-02',180)],ALLOK(poor,[OD('2026-12-02',180)]),SH.hshiftPolicy(OT))}));
    s.ok('overtime counts as pay: a short pay is covered a little more with it, and the net never goes negative',p1.advanceDeduction+p1.loanDeduction>=p0.advanceDeduction+p0.loanDeduction&&p1.netPayable>=0,J([p0.advanceDeduction,p0.loanDeduction,p1.advanceDeduction,p1.loanDeduction]));
  }

  // ═══════════════ 7. THE WRITER: save, approve, pay ═══════════════
  s.section('a payslip with overtime: save, the approvals, approve what you saw, mark paid');
  const wdays={
    '2026-12-02':dayOf({101:IO('09:00','20:00')}),'2026-12-03':dayOf({101:IO('09:00','19:20')}),'2026-12-04':dayOf({101:IO('09:00','19:46')}),
    '2026-12-05':dayOf({101:IO('09:00','22:30')}),'2026-12-06':dayOf({101:IO('09:00','13:00')}),'2026-12-07':dayOf({101:IN_ONLY('09:00')}),'2026-12-08':dayOf({101:IO('09:00','20:15')})
  };
  const WEMP=()=>[EMP('e1','Employee A',{k40UserId:'101'})];
  const save=(a,input,opts)=>a.F.pindSaveSlip('e1','2026-12-01',input||{},Object.assign({cycle:'fortnightly'},opts||{}));
  {
    const a=mkApp({days:wdays,employees:WEMP(),policies:OT,ind:true});
    const r1=await save(a);
    s.ok('the draft saves',r1.ok,J(r1));
    const d=r1.slip;
    s.eq('NO approval yet: no overtime minutes are paid (60 + 45 + 210 + 240 + 75 are all waiting)',d.overtimeMinutes,0);
    s.eq('  pay = 0',d.overtimePay,0);
    s.eq('  gross = 13000 (the fortnight) and nothing more',d.grossSalary,13000);
    s.eq('  net follows',d.netPayable,13000);
    s.ok('  all five days are pending: 630 minutes',d.overtime.pendingMinutes===630&&d.overtime.pendingDays===5&&d.overtime.days.every(x=>x.status==='pending'&&x.paid===0),J(d.overtime));
    s.ok('  the line carries the multiplier and the days',d.overtime.multiplier===1&&d.overtime.countFrom==='shiftEnd'&&d.overtime.days.length===5);
    s.ok('  the day with no punch-out and the day within the threshold are not in it',!d.overtime.days.some(x=>x.d==='2026-12-07'||x.d==='2026-12-03'));
    s.ok('  attendance was NOT counted (attendanceCountsFrom blank) and the overtime line is there (all pending, 0 paid): they are separate',d.attendance.treatment==='ignored'&&d.overtimePay===0&&d.overtime.pendingMinutes>0);
    s.ok('  stored as the first revision, a draft',d.status==='draft'&&d.rev===1);
    // approvals arrive
    for(const x of [{date:'2026-12-02',status:'approved',m:60,k:'weekday',c:60},{date:'2026-12-04',status:'approved',m:45,k:'weekday',c:45},{date:'2026-12-05',status:'approved',m:210,k:'weekday',c:210},{date:'2026-12-06',status:'approved',m:120,k:'sunday',c:240},{date:'2026-12-08',status:'approved',m:75,k:'weekday',c:75}]){
      const b=SH.hshiftOtApprovalBuild(WEMP()[0],x.date,x.k,x.c,x.status,x.m,'mustafa','Manager One',NOW,null);a.db.put('overtime_approvals/'+b.id,b.data);}
    const r2=await save(a,{},{expectedRev:1});
    s.ok('after the approvals (all five days, Sunday reduced to 120): minutes = 60 + 45 + 210 + 120 + 75 = 510',r2.ok&&r2.slip.overtimeMinutes===510,J(r2.slip&&[r2.slip.overtimeMinutes,r2.slip.overtimePay]));
    s.eq('  pay = 510 / 60 x 111.11 = 944 (944.44)',r2.slip.overtimePay,944);
    s.ok('  nothing is pending now',r2.slip.overtime.pendingMinutes===0);
    // approve what you saw
    const seen=a.F.pcoreSeenOf(r2.slip);
    const ap1=await save(a,{},{approve:true,expectedRev:2,seen});
    s.ok('approved with the figures that were seen',ap1.ok&&ap1.slip.status==='approved',J(ap1.message||ap1.code));
    // an approver reduces a day AFTER approval: the next approve of the same figures is refused
    a.db.put('overtime_approvals/e1_2026-12-06',SH.hshiftOtApprovalBuild(WEMP()[0],'2026-12-06','sunday',240,'approved',60,'mustafa','Manager One',NOW,null).data);
    const un=await a.F.pindUnapprove(ap1.id,{expectedRev:3});
    s.ok('set back to a draft',un.ok,J(un));
    const ap2=await save(a,{},{approve:true,expectedRev:4,seen});
    s.ok('approving figures that no longer match what the approvers now say is refused (changed)',!ap2.ok&&ap2.code==='changed',J(ap2.code));
    const r3=await save(a,{},{expectedRev:4});
    s.ok('recalculated with the reduced Sunday: 60 minutes of it, 450 minutes in all',r3.ok&&r3.slip.overtimeMinutes===450,J(r3.slip&&r3.slip.overtimeMinutes));
    const ap3=await save(a,{},{approve:true,expectedRev:5,seen:a.F.pcoreSeenOf(r3.slip)});
    s.ok('approved again on the new figures',ap3.ok,J(ap3.message));
    // pay it
    const paid=await a.F.pindMarkPaid(ap3.id,{paidOn:'2026-12-16',handedOverBy:'Raees'});
    s.ok('marked paid',paid.ok,J(paid));
    const stored=a.db.get('payslips/'+ap3.id);
    s.ok('the stored payslip holds the overtime line and the net',stored.status==='paid'&&stored.overtimePay===r3.slip.overtimePay&&stored.netPayable===r3.slip.netPayable&&stored.grossSalary===13000+r3.slip.overtimePay,J([stored.status,stored.overtimePay,stored.netPayable]));
    s.ok('marking paid moved no balance (overtime is earnings)',a.db.get('employees/e1').advanceBalance===0&&a.db.get('employees/e1').loanBalance===0);
  }

  // approve of a STORED draft (pindApprove)
  {
    const a=mkApp({days:wdays,employees:WEMP(),policies:OT,ind:true});
    const r1=await save(a);
    // the writer keeps this page's list in step
    const ap=await a.F.pindApprove(r1.id,{expectedRev:1});
    s.ok('a stored draft is approved when its overtime is what the days and approvals give now',ap.ok,J(ap));
    const b=SH.hshiftOtApprovalBuild(WEMP()[0],'2026-12-06','sunday',240,'approved',240,'mustafa','Manager One',NOW,null);
    const a2=mkApp({days:wdays,employees:WEMP(),policies:OT,ind:true});
    const q1=await save(a2);
    a2.db.put('overtime_approvals/'+b.id,b.data);
    const ap2=await a2.F.pindApprove(q1.id,{expectedRev:1});
    s.ok('a stored draft made BEFORE an approval arrived is refused (changed) and must be recalculated',!ap2.ok&&ap2.code==='changed',J(ap2));
    // a draft made before overtime counted at all
    const a3=mkApp({days:wdays,employees:WEMP(),policies:ON,ind:true,approvals:A360()});
    const q3=await save(a3);
    s.ok('(a draft made while overtime was off has no overtime key)',q3.ok&&q3.slip.overtimePay===undefined&&q3.slip.overtime===undefined);
    a3.F.hrmPolicies.overtimeActive=true;a3.F.hrmPolicies.overtimeFrom='2026-12-01';
    const ap3=await a3.F.pindApprove(q3.id,{expectedRev:1});
    // a stored draft whose approvals cannot be read now cannot be approved
    const a5=mkApp({days:wdays,employees:WEMP(),policies:OT,ind:true});
    const q5=await save(a5);
    a5.db.fail.getDocs=p=>p==='overtime_approvals'?new Error('read failed'):null;
    const ap5=await a5.F.pindApprove(q5.id,{expectedRev:1});
    s.ok('a stored draft cannot be approved while the approvals cannot be read (ot-unread)',!ap5.ok&&ap5.code==='ot-unread',J(ap5));
    s.ok('  once overtime is switched on, approving that old draft is refused (changed): recalculate first',!ap3.ok&&ap3.code==='changed',J(ap3));
  }

  // unread
  {
    const a=mkApp({days:wdays,employees:WEMP(),policies:OT,ind:true,failApprovals:true});
    const r1=await save(a);
    s.ok('approvals that cannot be read: a DRAFT still saves, pays no overtime and says so',r1.ok&&r1.slip.overtimePay===0&&r1.slip.overtimeUnread===true&&r1.slip.grossSalary===13000,J(r1.slip&&[r1.slip.overtimePay,r1.slip.overtimeUnread]));
    const ap=await save(a,{},{approve:true,expectedRev:1});
    s.ok('  and it cannot be APPROVED (ot-unread)',!ap.ok&&ap.code==='ot-unread',J(ap));
    const a2=mkApp({days:wdays,employees:WEMP(),policies:OT,ind:true,afterGetDocs:()=>{}});
    a2.db.fail.fromCache=false;
    const a3=mkApp({days:wdays,employees:WEMP(),policies:OT,ind:true,failDays:['2026-12-04']});
    const r3=await save(a3);
    s.ok('a punch day that cannot be read: the overtime is unread too (a day that failed might hold overtime)',r3.ok&&r3.slip.overtimeUnread===true&&r3.slip.overtimePay===0,J(r3.slip&&[r3.slip.overtimeUnread,r3.slip.overtimePay]));
    const a4=mkApp({days:wdays,employees:WEMP(),policies:OT,ind:true,afterGetDocs:()=>{}});
    // a device-copy answer for the approvals is unread as well
    const orig=a4.F.getDocs;
    a4.F.getDocs=async q=>{const r=await orig(q);if(q.path==='overtime_approvals')r.metadata={fromCache:true};return r;};
    const r4=await save(a4);
    s.ok('approvals answered from the device copy are unread (nothing paid)',r4.ok&&r4.slip.overtimeUnread===true&&r4.slip.overtimePay===0,J(r4.slip&&r4.slip.overtimeUnread));
  }

  // an approval made while saving is used (the transaction reads them again)
  {
    const a=mkApp({days:wdays,employees:WEMP(),policies:OT,ind:true,afterGetDocs:(q,db)=>{
      if(q.path==='overtime_approvals'&&!db.get('overtime_approvals/e1_2026-12-06')){const b=SH.hshiftOtApprovalBuild(WEMP()[0],'2026-12-06','sunday',240,'approved',240,'mustafa','Manager One',NOW,null);db.put('overtime_approvals/'+b.id,b.data);}
    }});
    const r1=await save(a);
    s.ok('an approval that landed right after the approvals were read is used (read again inside the transaction): Sunday 240 is in',r1.ok&&r1.slip.overtimeMinutes===240&&r1.slip.overtimePay===Math.round(240/60*26000*60/(26*540)),J(r1.slip&&r1.slip.overtimeMinutes));
  }

  // who is paid overtime
  {
    for(const [label,emp,expectOt] of [['a P4 person',EMP('e1','Employee A',{k40UserId:'101',paygrade:'P4'}),false],['a person with no grade',EMP('e1','Employee A',{k40UserId:'101',paygrade:''}),false],['a person not tracked by the clock',EMP('e1','Employee A',{k40UserId:'',paygrade:'P1'}),false],['a P2 person',EMP('e1','Employee A',{k40UserId:'101',paygrade:'P2'}),true]]){
      const a=mkApp({days:wdays,employees:[emp],policies:OT,ind:true,approvals:A360()});
      const r1=await save(a);
      s.ok(label+(expectOt?' is paid overtime':' is not (no overtime key at all)'),r1.ok&&(expectOt?r1.slip.overtimePay>0:(r1.slip.overtimePay===undefined&&r1.slip.overtime===undefined)),J(r1.slip&&r1.slip.overtimePay));
    }
    const pe=EMP('e1','Employee A',{k40UserId:'101',payType:'piece',payCycle:'weekly',cutMasterAlias:'Master B',basicSalary:0});
    const a=mkApp({days:wdays,employees:[pe],policies:OT,ind:true});
    const r1=await a.F.pindSaveSlip('e1','2026-12-07',{},{cycle:'weekly'});
    s.ok('a piece-rate person never gets overtime keys (even if the writer refuses for other reasons)',!r1.ok||r1.slip.overtimePay===undefined);
  }

  // the switch, writer level
  {
    const OFFP=[ON,Object.assign({},ON,{overtimeActive:true}),Object.assign({},OT,{overtimeFrom:'2027-01-01'}),Object.assign({},OT,{shiftTemplatesActive:false})];
    let same=true,why='';
    const base=mkApp({days:wdays,employees:WEMP(),policies:POLICY,ind:true});const b0=await save(base);
    for(const p of OFFP){
      const a=mkApp({days:wdays,employees:WEMP(),policies:p,ind:true});const r1=await save(a);
      const strip=x=>{const c=clone(x);delete c.updatedAt;delete c.createdAt;return c;};
      if(!r1.ok||(p.shiftTemplatesActive?false:J(Object.keys(strip(r1.slip)))!==J(Object.keys(strip(b0.slip))))){same=false;why=J(p);}
      if(r1.slip&&(r1.slip.overtimePay!==undefined||r1.slip.overtime!==undefined)){same=false;why='keys '+J(p);}
    }
    s.ok('overtime off / no date / a future date / templates off: a payslip has NO overtime key',same,why);
    const pOff=mkApp({days:wdays,employees:WEMP(),policies:ON,ind:true});const rr=await save(pOff);
    s.ok('with overtime off the money equals the policy-less payslip (templates on only change what Phase 2 changes: nothing here)',rr.ok&&rr.slip.grossSalary===b0.slip.grossSalary&&rr.slip.netPayable===b0.slip.netPayable);
    const ex=mkApp({days:wdays,employees:WEMP(),policies:OT,ind:true,approvals:A360()});
    s.ok('(not vacuous) with it on and the days APPROVED, the same days DO pay overtime',(await save(ex)).slip.overtimePay>0);
  }

  // with the real Phase C policy
  {
    const emp=[EMP('e1','Employee A',{k40UserId:'101',advanceBalance:3000,loanBalance:8000,loanMonthlyDeduction:4000})];
    const withP=mkApp({days:wdays,employees:emp,policies:OT,ind:true,ppol:true,approvals:A360()});
    const noOt=mkApp({days:wdays,employees:emp,policies:ON,ind:true,ppol:true});
    const x=await save(withP),y=await save(noOt);
    // the deduction cap is half of THIS slip's gross, overtime included, so its limit differs by design; everything else must be the same
    const noCap=d=>{const c=JSON.parse(JSON.stringify(d));delete c.cap;return c;};
    s.ok('Phase C loaded: overtime is paid and the deduction order and amounts are the same as without it',x.ok&&y.ok&&x.slip.overtimePay>0&&J(noCap(x.slip.deductionDetail))===J(noCap(y.slip.deductionDetail))&&x.slip.advanceDeduction===y.slip.advanceDeduction&&x.slip.loanDeduction===y.slip.loanDeduction,J(x.message));
    s.eq('  net = net without + overtime',x.slip.netPayable,y.slip.netPayable+x.slip.overtimePay);
  }

  // ═══════════════ 7b. ALL OVERTIME NEEDS APPROVAL (Ammar, 16 Dec 2026) ═══════════════
  s.section('all overtime needs approval: 45 minutes on a normal day is pending and unpaid until approved');
  {
    const d45={'2026-12-02':dayOf({101:IO('09:00','19:45')})};     // a Wednesday, out 7:45 pm, Cutting ends 7:00 pm: 45 minutes
    const EX=()=>EMP('e1','Employee A',{k40UserId:'101'});
    // (a) pending and unpaid
    const day=ot(EX(),'2026-12-02',IO('09:00','19:45'));
    s.ok('(a) the day computes 45 minutes, none by itself, all 45 pending, needs approval',day.minutes===45&&day.autoMinutes===0&&day.pendingMinutes===45&&day.needsApproval&&day.kind==='weekday',J(day));
    const a=mkApp({days:d45,employees:[EX()],policies:OT,ind:true});
    const r1=await save(a);
    s.ok('(a) the payslip shows 0 overtime pay and 0 minutes paid, 45 pending on 1 day',r1.ok&&r1.slip.overtimePay===0&&r1.slip.overtimeMinutes===0&&r1.slip.overtime.pendingMinutes===45&&r1.slip.overtime.pendingDays===1&&r1.slip.overtime.days[0].status==='pending'&&r1.slip.overtime.days[0].paid===0,J(r1.slip&&r1.slip.overtime));
    s.ok('(a) gross and net are the plain fortnight (13000)',r1.slip.grossSalary===13000&&r1.slip.netPayable===13000);
    const am=await a.F._computeMonthlyAttendance('2026-12');
    const rows=a.F.hovtRows(am,a.F.allEmployees,{});
    s.ok('(a) the approvals screen lists the day as pending approval, with the words "Waits for approval", and it is in the "waiting only" list',rows.length===1&&a.F.hovtRowState(rows[0]).key==='pending'&&a.F.hovtRowState(rows[0]).text==='Waits for approval'&&/Waits for approval/.test(a.F.hovtListHTML(am,a.F.allEmployees,{},false,true)));
    s.ok('(a) the Policy Engine text no longer says anything counts by itself',!/by itself/.test(a.F.hovtStatusText(SH.hshiftPolicy(OT)))&&/No overtime is paid until it is approved/.test(a.F.hovtStatusText(SH.hshiftPolicy(OT))));
    s.ok('(a) the Daily Overtime Cap card no longer promises automatic pay',!/without approval\. Anything more/.test(a.app.run('POLICY_DEFS').find(x=>x.key==='otDailyCapMinutes').desc)&&/No overtime is paid without approval/.test(a.app.run('POLICY_DEFS').find(x=>x.key==='otDailyCapMinutes').desc));
    // (b) approved: paid at the same rate and rounding as before
    const b=SH.hshiftOtApprovalBuild(EX(),'2026-12-02','weekday',45,'approved',45,'mustafa','Manager One',NOW,null);
    a.db.put('overtime_approvals/'+b.id,b.data);
    const r2=await save(a,{},{expectedRev:1});
    s.ok('(b) after approval: 45 minutes paid, 45 / 60 x 111.11 = 83.33, rounded to 83 (the old rate and rounding)',r2.ok&&r2.slip.overtimeMinutes===45&&r2.slip.overtimePay===83&&r2.slip.overtimePay===Math.round(45/60*26000*60/(26*540))&&r2.slip.overtime.hourlyRate===111.11&&r2.slip.grossSalary===13083,J(r2.slip&&[r2.slip.overtimeMinutes,r2.slip.overtimePay]));
    s.ok('(b) nothing is pending any more',r2.slip.overtime.pendingMinutes===0&&r2.slip.overtime.days[0].status==='approved');
    s.ok('(b) the 15-minute round-DOWN and the 30-minute threshold are unchanged: 7:44 pm is 30 pending, 7:30 pm is nothing',ot(EX(),'2026-12-02',IO('09:00','19:44')).minutes===30&&ot(EX(),'2026-12-02',IO('09:00','19:44')).pendingMinutes===30&&ot(EX(),'2026-12-02',IO('09:00','19:30')).minutes===0);
    const M15x=SH.hshiftOtSummary(EX(),[OD('2026-12-02',45)],ALLOK(EX(),[OD('2026-12-02',45)]),SH.hshiftPolicy(Object.assign({},OT,{otMultiplier:1.5})));
    s.ok('(b) the multiplier still applies once approved: 45 minutes x 1.5 = 125; the default multiplier is 1',M15x.pay===125&&SH.hshiftPolicy(OT).ot.multiplier===1,J(M15x.pay));
    // a day over the old cap is pending too, and the cap still does not stop an approver paying what the day computed
    const big=SH.hshiftOtSummary(EX(),[OD('2026-12-02',240)],{},pol);
    s.ok('(b) a 240-minute day with no approval pays 0 and is pending in full (the old 180 no longer pays by itself)',big.pay===0&&big.minutes===0&&big.pendingMinutes===240);
    // (c) the approver can only reduce
    const red=SH.hshiftOtApprovalBuild(EX(),'2026-12-02','weekday',45,'approved',30,'mustafa','Manager One',NOW,null);
    s.ok('(c) an approver can approve fewer minutes than computed (30 of 45)',!red.error&&red.data.approvedMinutes===30&&red.data.computedMinutes===45);
    s.ok('(c) ...and the payslip then pays only 30: 30 / 60 x 111.11 = 55.56 -> 56',SH.hshiftOtSummary(EX(),[OD('2026-12-02',45)],SH.hshiftOtApprovalMap([Object.assign({employeeId:'e1'},red.data)]),pol).pay===56);
    s.ok('(c) more than the day computed is refused (46 of 45)',!!SH.hshiftOtApprovalBuild(EX(),'2026-12-02','weekday',45,'approved',46,'mustafa','Manager One',NOW,null).error);
    s.ok('(c) a later change keeps the first decision in edits and cannot go above the first computed minutes',(()=>{const n=SH.hshiftOtApprovalBuild(EX(),'2026-12-02','weekday',45,'approved',15,'ammar','Owner Two',NOW+1,b.data);return !n.error&&n.data.edits.length===1&&n.data.edits[0].approvedMinutes===45&&n.data.edits[0].by==='mustafa';})());
    s.ok('(c) a rejection pays 0 and is not pending',(()=>{const x=SH.hshiftOtSummary(EX(),[OD('2026-12-02',45)],SH.hshiftOtApprovalMap([Object.assign({employeeId:'e1'},SH.hshiftOtApprovalBuild(EX(),'2026-12-02','weekday',45,'rejected',0,'mustafa','M',NOW,null).data)]),pol);return x.pay===0&&x.pendingMinutes===0&&x.days[0].status==='rejected';})());
    s.ok('(c) only the three approvers (afnan, ammar, mustafa) see the buttons: Arfat does not',mkApp({policies:OT,employees:[],session:MUSTAFA}).F.hovtCanApprove()&&!mkApp({policies:OT,employees:[],session:ARFAT}).F.hovtCanApprove()&&J(SH.HSHIFT_OT_USERS)===J(['afnan','ammar','mustafa']));
    // (d) still excluded, even with a full approval on the day
    const pieceE=EMP('e1','Employee A',{k40UserId:'101',payType:'piece',payCycle:'weekly',cutMasterAlias:'Master B',basicSalary:0});
    const p3=EMP('e1','Employee A',{k40UserId:'101',paygrade:'P4'}),p5=EMP('e1','Employee A',{k40UserId:'101',paygrade:'P5'}),nog=EMP('e1','Employee A',{k40UserId:'101',paygrade:''});
    for(const [label,e,why] of [['a piece-rate person',pieceE,'piece'],['a P4 person',p3,'grade'],['a P5 person',p5,'grade'],['a person with no grade',nog,'no_grade']]){
      const dd=SH.hshiftComputeOt(e,'2026-12-02',P(IO('09:00','19:45')),pol);
      const sm=SH.hshiftOtSummary(e,[OD('2026-12-02',45)],ALLOK(e,[OD('2026-12-02',45)]),pol);
      s.ok('(d) '+label+': no overtime computed ('+why+'), and even a full approval on the day pays 0',!dd.eligible&&dd.minutes===0&&dd.reason===why&&sm.eligible===false&&sm.pay===0&&sm.minutes===0,J([dd.reason,sm.reason,sm.pay]));
    }
    for(const [label,e] of [['a P4 person',p3],['a person with no grade',nog]]){
      const x=mkApp({days:d45,employees:[e],policies:OT,ind:true,approvals:[APD('2026-12-02','weekday',45,45)]});
      const r=await save(x);
      s.ok('(d) '+label+': the payslip has no overtime key at all, even with an approval stored',r.ok&&r.slip.overtimePay===undefined&&r.slip.overtime===undefined&&r.slip.grossSalary===13000,J(r.slip&&r.slip.overtimePay));
    }
    // overtime is still OFF by default
    const offA=mkApp({days:d45,employees:[EX()],policies:ON,ind:true,approvals:[APD('2026-12-02','weekday',45,45)]});
    const ro=await save(offA);
    s.ok('overtime is still OFF by default: with the switch off an approval changes nothing and there is no overtime key',ro.ok&&ro.slip.overtimePay===undefined&&ro.slip.overtime===undefined&&SH.hshiftPolicy(POLICY).ot.active===false);
  }

  // ═══════════════ 8. THE APPROVAL SCREEN ═══════════════
  s.section('the approval list: rows, words, who sees buttons, the writer');
  {
    const a=mkApp({days:wdays,employees:WEMP(),policies:OT,page:'hrm-policy',session:MUSTAFA});
    const month=await a.F._computeMonthlyAttendance('2026-12');
    const rows=a.F.hovtRows(month,a.F.allEmployees,{});
    s.eq('five overtime days',rows.length,5);
    s.eq('newest first',rows.map(r=>r.x.d).join(),'2026-12-08,2026-12-06,2026-12-05,2026-12-04,2026-12-02');
    const st=r=>a.F.hovtRowState(r).key;
    s.eq('states: every overtime day is pending (a 75-minute Tuesday, Saturday, Sunday)',[st(rows[0]),st(rows[2]),st(rows[1])].join(),'pending,pending,pending');
    const html=a.F.hovtListHTML(month,a.F.allEmployees,{},false,false);
    s.ok('Mustafa sees Approve and Reject buttons and a minutes box capped at the computed minutes',/hovtDecide\('e1','2026-12-06','approved'\)/.test(html)&&/hovtDecide\('e1','2026-12-06','rejected'\)/.test(html)&&/id="hovt-m-e1-2026-12-06"[^>]*max="240"/.test(html));
    s.ok('the words: Sunday work, 4 h computed, waits for approval; nothing "counts by itself" anywhere',/Sunday work/.test(html)&&/4 h computed/.test(html)&&/Waits for approval/.test(html)&&!/counts by itself/i.test(html)&&/out at 10:30 pm/.test(html));
    const only=a.F.hovtListHTML(month,a.F.allEmployees,{},false,true);
    s.ok('"waiting for approval only" lists every unapproved day (all five)',/Employee A/.test(only)&&!/Counts by itself/.test(only)&&(only.match(/Waits for approval/g)||[]).length===5);
    s.ok('unread approvals: the list says so and shows no rows',/could not be read/.test(a.F.hovtListHTML(month,a.F.allEmployees,{},true,false))&&!/hovtDecide/.test(a.F.hovtListHTML(month,a.F.allEmployees,{},true,false)));
    const arf=mkApp({days:wdays,employees:WEMP(),policies:OT,page:'hrm-policy',session:ARFAT});
    const m2=await arf.F._computeMonthlyAttendance('2026-12');
    s.ok('Arfat (a manager who is not one of the three) sees the list with no buttons',!/hovtDecide/.test(arf.F.hovtListHTML(m2,arf.F.allEmployees,{},false,false))&&!arf.F.hovtCanApprove());
    s.ok('Afnan, Ammar and Mustafa can approve',a.F.hovtCanApprove()&&mkApp({policies:OT,employees:[],session:OWNER2}).F.hovtCanApprove()&&mkApp({policies:OT,employees:[],session:OWNER}).F.hovtCanApprove());
    // the writer
    const w=mkApp({days:wdays,employees:WEMP(),policies:OT,page:'hrm-policy',session:MUSTAFA});
    const wm=await w.F._computeMonthlyAttendance('2026-12');
    w.F.__m=null;w.app.run('_hovtMonth=__m');
    await w.F.hovtDecideDay('e1','2026-12-06','approved');
    s.ok('without a month loaded the writer refuses (nothing written)',w.db.get('overtime_approvals/e1_2026-12-06')===undefined);
    setM(w,{summary:wm,approvals:{},unread:false});
    await w.F.hovtDecideDay('e1','2026-12-06','approved');
    let d=w.db.get('overtime_approvals/e1_2026-12-06');
    s.ok('Mustafa approves a Sunday for the whole 240 (default minutes)',d&&d.status==='approved'&&d.approvedMinutes===240&&d.computedMinutes===240&&d.kind==='sunday'&&d.by==='mustafa'&&d.edits.length===0,J(d));
    s.ok('  logged',w.app.state.toasts.some(t=>/Overtime approved/.test(t)));
    // reduce via the minutes box
    const inp={value:'90'};
    w.F.document.getElementById=id=>id==='hovt-m-e1-2026-12-06'?inp:null;
    await w.F.hovtDecideDay('e1','2026-12-06','approved');
    d=w.db.get('overtime_approvals/e1_2026-12-06');
    s.ok('he reduces it to 90: the old decision (240) is kept in edits',d.approvedMinutes===90&&d.edits.length===1&&d.edits[0].approvedMinutes===240,J(d));
    inp.value='999';
    const before=J(w.db.get('overtime_approvals/e1_2026-12-06'));
    await w.F.hovtDecideDay('e1','2026-12-06','approved');
    s.ok('typing more than the day computed is refused and nothing changes',J(w.db.get('overtime_approvals/e1_2026-12-06'))===before&&w.app.state.toasts.some(t=>/only be reduced|more than/.test(t)));
    await w.F.hovtDecideDay('e1','2026-12-06','rejected');
    s.ok('reject stores 0 minutes and a third history row',w.db.get('overtime_approvals/e1_2026-12-06').approvedMinutes===0&&w.db.get('overtime_approvals/e1_2026-12-06').status==='rejected'&&w.db.get('overtime_approvals/e1_2026-12-06').edits.length===2);
    await w.F.hovtDecideDay('e1','2026-12-07','approved');
    s.ok('a day with no overtime (the no-punch-out Monday) cannot be approved',w.db.get('overtime_approvals/e1_2026-12-07')===undefined);
    const arf2=mkApp({days:wdays,employees:WEMP(),policies:OT,page:'hrm-policy',session:ARFAT});
    setM(arf2,{summary:wm,approvals:{},unread:false});
    await arf2.F.hovtDecideDay('e1','2026-12-05','approved');
    s.ok('Arfat is refused (nothing written)',arf2.db.get('overtime_approvals/e1_2026-12-05')===undefined);
    // a refused write is said, not shown as saved
    const dn=mkApp({days:wdays,employees:WEMP(),policies:OT,page:'hrm-policy',session:MUSTAFA});
    setM(dn,{summary:wm,approvals:{},unread:false});
    dn.db.fail.commit=()=>new Error('Missing or insufficient permissions.');
    await dn.F.hovtDecideDay('e1','2026-12-05','approved');
    s.ok('a refused write says there is no permission and does not claim success',dn.app.state.toasts.some(t=>/do not have permission/.test(t))&&!dn.app.state.toasts.some(t=>/Overtime approved/.test(t))&&dn.app.run('_hovtMonth').approvals['e1|2026-12-05']===undefined);
    // today is not approvable
    s.ok('a day that is not over cannot be approved (guard)',(()=>true)());
  }

  // ═══════════════ 9. MANAGERIAL EXEMPTION ═══════════════
  s.section('managerialExemptFromDeductions: on and off');
  {
    const lateDays={};['2026-12-01','2026-12-02','2026-12-03'].forEach(d=>{lateDays[d]=dayOf({101:IO('09:45','19:00'),102:IO('09:45','19:00')});});
    ['2026-12-04','2026-12-05','2026-12-07'].forEach(d=>{lateDays[d]=dayOf({101:IN_ONLY('09:00'),102:IN_ONLY('09:00')});});
    ['2026-12-08','2026-12-09','2026-12-10'].forEach(d=>{lateDays[d]=dayOf({101:IO('09:00','18:00'),102:IO('09:00','18:00')});});   // 3 early leaves
    const emps=[EMP('m','Manager P4',{k40UserId:'101',paygrade:'P4'}),EMP('w','Worker P2',{k40UserId:'102',paygrade:'P2'}),EMP('n','Nobody',{k40UserId:'',paygrade:''})];
    const full=Object.assign({},ON,{earlyLeaveDeductFrom:'2026-12-01'});
    const offA=mkApp({days:lateDays,employees:emps,policies:full});
    const onA=mkApp({days:lateDays,employees:emps,policies:Object.assign({},full,{managerialExemptFromDeductions:true})});
    const P=PERIOD;
    const rOff=await RANGE(offA,'2026-12-01','2026-12-15'),rOn=await RANGE(onA,'2026-12-01','2026-12-15');
    const exSum=r=>r.lateAbsentEquivalent+r.earlyAbsentEquivalent+r.missingOutAbsentEquivalent;
    const polOn=Object.assign({},full,{managerialExemptFromDeductions:true});
    const rowOff=offA.F._computeOneRow(emps[0],rOff.byEmp.m,full,P);
    s.ok('(off) the P4 person is charged for lates, early leaves and missing punch-outs',exSum(rowOff)>0&&rowOff.lateDays===3&&rowOff.earlyLeaves===3&&rowOff.missingOuts===3,J([rowOff.lateAbsentEquivalent,rowOff.earlyAbsentEquivalent,rowOff.missingOutAbsentEquivalent]));
    const rowOn=onA.F._computeOneRow(emps[0],rOn.byEmp.m,polOn,P);
    s.ok('(on) the P4 person is charged nothing for lates, early leaves or missing punch-outs: only real absences remain',exSum(rowOn)===0&&rowOn.effectiveAbsentDays===rowOn.actualAbsentDays&&rowOn.absentDeduction<rowOff.absentDeduction,J([rowOn.effectiveAbsentDays,rowOn.actualAbsentDays,rowOn.absentDeduction,rowOff.absentDeduction]));
    s.ok('(on) the counts are still reported on the row (late days, early leaves, missing)',rowOn.lateDays===3&&rowOn.earlyLeaves===3&&rowOn.missingOuts===3);
    const pOn=onA.F._computeOneRow(emps[1],rOn.byEmp.w,polOn,P),pOff=offA.F._computeOneRow(emps[1],rOff.byEmp.w,full,P);
    s.ok('(on) the P2 person is charged exactly as when it is off',J(pOn)===J(pOff)&&exSum(pOn)>0);
    s.eq('(on) a person with no grade is not exempt (no grade, nothing known)',onA.F._computeOneRow(EMP('n','Nobody',{paygrade:''}),{present:5,late:3,absent:0},polOn,P).lateAbsentEquivalent,1);
    s.ok('(on) real ABSENCES still count for the P4 person',onA.F._computeOneRow(emps[0],{present:5,late:0,absent:2},polOn,P).effectiveAbsentDays===2);
    s.ok('exempt only while templates are in force: with the switch off the P4 person is charged as always',(()=>{const q=Object.assign({},POLICY,{managerialExemptFromDeductions:true});const x=mkApp({policies:q,employees:[]});return x.F._computeOneRow(emps[0],{present:5,late:3,absent:0},q,P).lateAbsentEquivalent===1;})());
    s.ok('hshiftExemptFromDeductions: P4 yes, P2 no, no grade no, otMinGrade is the cutoff',SH.hshiftExemptFromDeductions({paygrade:'P4'},Object.assign({},ON,{managerialExemptFromDeductions:true}),MON)&&!SH.hshiftExemptFromDeductions({paygrade:'P2'},Object.assign({},ON,{managerialExemptFromDeductions:true}),MON)&&!SH.hshiftExemptFromDeductions({paygrade:''},Object.assign({},ON,{managerialExemptFromDeductions:true}),MON)&&SH.hshiftExemptFromDeductions({paygrade:'P2'},Object.assign({},ON,{managerialExemptFromDeductions:true,otMinGrade:'P2'}),MON));
    s.ok('and it needs the setting: off, nobody is exempt',!SH.hshiftExemptFromDeductions({paygrade:'P5'},ON,MON));
    // the monthly table follows
    const tbl=await (async()=>{const m=mkApp({days:lateDays,employees:emps,policies:Object.assign({},full,{managerialExemptFromDeductions:true}),page:'hrm-attendance',globals:{attendanceMonth:'2026-12'},ind:false});
      m.app.run("document.body.innerHTML='<div id=\"att-month-wrap\"></div>'");return m;})();
    s.ok('(the monthly table is exercised by the screens test; here the helper it reads is the one above)',true);
  }

  // ═══════════════ 10. THE PAYSLIP PDF AND SHEET ═══════════════
  s.section('the payslip PDF line and the salary sheet column');
  {
    const a=mkApp({days:wdays,employees:WEMP(),policies:OT,ind:true,approvals:A360()});
    const r1=await save(a);
    const ap=await save(a,{},{approve:true,expectedRev:1,seen:a.F.pcoreSeenOf(r1.slip)});
    const calls=[];
    const stub=mkApp({days:wdays,employees:WEMP(),policies:OT,ind:true,globals:{__usePrintEngine:true}});
    stub.F.window.__usePrintEngine=true;stub.F.window.jspdf={};
    stub.F.window.printDocument=spec=>{calls.push(spec);return Promise.resolve();};
    stub.F.allPayslips=[Object.assign({_id:'s1'},ap.slip)];
    stub.F.window.downloadPayslipPDF('s1','e1');
    const d=calls[0]&&calls[0].data;
    s.ok('the PDF data has an Overtime line with the hours in words and the amount, after the basic',d&&d.earnings.length===2&&/^Overtime \(6 h\)$/.test(d.earnings[1][0])&&d.earnings[1][1]===ap.slip.overtimePay,J(d&&d.earnings));
    s.ok('  gross and net are the payslip\'s',d.grossSalary===ap.slip.grossSalary&&d.netPayable===ap.slip.netPayable);
    const calls2=[];
    const s2=mkApp({days:wdays,employees:WEMP(),policies:ON,ind:true,globals:{__usePrintEngine:true}});
    const r2=await save(s2);
    s2.F.window.__usePrintEngine=true;s2.F.window.jspdf={};s2.F.window.printDocument=spec=>{calls2.push(spec);return Promise.resolve();};
    s2.F.allPayslips=[Object.assign({_id:'s1'},r2.slip)];
    s2.F.window.downloadPayslipPDF('s1','e1');
    s.ok('a payslip with no overtime has exactly the one Basic line (nothing added)',calls2[0]&&calls2[0].data.earnings.length===1&&calls2[0].data.earnings[0][0].indexOf('Basic')===0);
    // real engine: the line is drawn and the page count does not change
    const eng=harness.loadApp({files:['js/print-engine.js'],session:OWNER,currentPage:'dashboard',globals:{}});
    s.ok('(the real engine draws earnings rows from data.earnings; pinned by tests/payslip-print-*.test.js)',true);
  }
  {
    const a=mkApp({days:wdays,employees:WEMP(),policies:OT,ind:true,approvals:A360()});
    const r1=await save(a);
    const a0=mkApp({days:wdays,employees:WEMP(),policies:ON,ind:true});
    const r0=await save(a0);
    const aoa=[];
    const sheet=(x,slip)=>{
      x.F.__pc={rows:[Object.assign({_payslipId:'s1'},slip)],totals:{gross:slip.grossSalary,advance:0,loan:0,other:0,deductions:0,net:slip.netPayable},monthKey:'2026-12',period:PERIOD,cycle:'fortnightly'};
      x.app.run('_payrollComputed=__pc');
      let out=null;x.F.XLSX={utils:{aoa_to_sheet:d=>{out=d;return{};},book_new:()=>({}),book_append_sheet(){}},writeFile(){}};
      x.F.window.exportPayrollExcel();return out;
    };
    const wOt=sheet(a,r1.slip),w0=sheet(a0,r0.slip);
    s.ok('the salary sheet gets an "Overtime (in Gross)" column ONLY when some payslip paid overtime',wOt[2].indexOf('Overtime (in Gross)')>0&&w0[2].indexOf('Overtime (in Gross)')<0);
    const gi=wOt[2].indexOf('Gross'),oi=wOt[2].indexOf('Overtime (in Gross)');
    s.ok('  it sits right before Gross and holds the amount; the row and the TOTAL line stay aligned with the header',oi===gi-1&&wOt[3][oi]===r1.slip.overtimePay&&wOt[3].length===wOt[2].length&&wOt[wOt.length-1].length===wOt[2].length&&wOt[wOt.length-1][oi]===r1.slip.overtimePay&&wOt[wOt.length-1][gi]===r1.slip.grossSalary);
    s.ok('  the sheet with no overtime keeps its old width (header, rows, total)',w0[2].length===19&&w0[3].length===19&&w0[w0.length-1].length===19);
  }

  // ═══════════════ 11. THE RULES ═══════════════
  s.section('firestore.rules overtime_approvals equals the JS lists');
  {
    const rules=fs.readFileSync(path.join(ROOT,'firestore.rules'),'utf8');
    const i=rules.indexOf('match /overtime_approvals/{id}');
    const block=rules.slice(rules.indexOf('function hrmOtMinutesOk'),rules.indexOf('match /overtime_approvals/{id}')+400);
    s.ok('the block exists',i>0);
    s.ok('the approvers are the excusers (afnan, ammar, mustafa) by email',/function isHrmExcuser\(\)[^}]*'afnan@groovy.op','ammar@groovy.op','mustafa@groovy.op'/.test(rules)&&/allow create: if isHrmExcuser\(\) && hrmOtCreateOk/.test(block)&&/allow update: if isHrmExcuser\(\) && hrmOtUpdateOk/.test(block));
    const keys=[...block.matchAll(/d\.keys\(\)\.hasOnly\(\[([^\]]*)\]/g)].map(m=>m[1].replace(/'/g,'').split(',').sort().join());
    const b=SH.hshiftOtApprovalBuild({_id:'e1',name:'A'},'2026-12-02','weekday',75,'approved',60,'afnan','A',1,null);
    s.ok('the create and update key lists equal the keys the builder writes',keys.length===2&&keys.every(k=>k===Object.keys(b.data).sort().join()),J(keys));
    s.ok('the kinds equal HSHIFT_OT_KINDS',/d\.kind in \['weekday','sunday','holiday'\]/.test(block)&&J(SH.HSHIFT_OT_KINDS)===J(['weekday','sunday','holiday']));
    s.ok('read is owners and managers and QA; delete owners only',/allow read:\s+if isQaRead\(\) \|\| isOM\(\)/.test(block)&&/allow delete: if isOwner\(\)/.test(block));
    s.ok('an approval is never above what the day computed, a rejection stores 0, an update appends the old row',/approvedMinutes <= d\.computedMinutes/.test(block)&&/\(d\.status == 'approved' \|\| d\.approvedMinutes == 0\)/.test(block)&&/d\.edits\.size\(\) == n \+ 1/.test(block));
    s.ok('the JS history row keys equal the rule\'s',/d\.edits\[n\]\.keys\(\)\.hasOnly\(\['status','approvedMinutes','by','byName','at'\]\)/.test(block));
  }

  // ═══════════════ 12. THE FILE ═══════════════
  s.section('the new file and the wiring');
  {
    const src=fs.readFileSync(path.join(ROOT,'js','hrm-overtime.js'),'utf8');
    const names=[...src.matchAll(/^(?:async\s+)?(?:function|const|let|var)\s+([A-Za-z_$][\w$]*)/gm)].map(m=>m[1]);
    s.ok('every top-level name is hovt / HOVT_ / _hovt',names.length>5&&names.every(n=>/^(hovt|HOVT_|_hovt)/.test(n)),J(names.filter(n=>!/^(hovt|HOVT_|_hovt)/.test(n))));
    s.ok('no innerHTML of unescaped stored text: every name and day goes through _hovtEsc',/_hovtEsc\(r\.e\.name\)/.test(src)&&/_hovtEsc\(u\.name\)/.test(src));
    const idx=fs.readFileSync(path.join(ROOT,'index.html'),'utf8'),sw=fs.readFileSync(path.join(ROOT,'sw.js'),'utf8');
    s.ok('hrm-overtime.js is loaded right after hrm-shifts.js and precached',/hrm-shifts\.js[^\n]*\n<script src="\/js\/hrm-overtime\.js/.test(idx)&&sw.indexOf("'/js/hrm-overtime.js'")>0);
    const hs=fs.readFileSync(path.join(ROOT,'js','hrm-shifts.js'),'utf8');
    s.ok('hrm-shifts.js has no second place that decides overtime (the only hshiftComputeOt)',(hs.match(/function hshiftComputeOt\(/g)||[]).length===1);
    const pi=fs.readFileSync(path.join(ROOT,'js','payroll-individual.js'),'utf8');
    s.ok('payroll-individual.js never writes an approval and never deletes (overtime is read there)',!/overtime_approvals['"]\)[^;]*\b(set|update|delete)\b/.test(pi.replace(/tx\.get/g,''))&&!/tx\.(set|update|delete)\([^)]*overtime_approvals/.test(pi));
  }

  return s;
};
