/* Shared by tests/hrm-corrections.test.js (Manual attendance correction, Dec 2026). NOT a test: tests/run.js only picks `*.test.js`.
   One fake factory (people, punches, policy, excuses, all invented) and `outputs(app)`, which runs EVERY attendance reader the correction work touches and
   returns what each one produced as JSON text. tests/fixtures/hrm-corr-golden.json holds `outputs` as the code produced it BEFORE the correction work
   (js/hrm.js at 78df2cf, the tree phase 1 was built on); a build with no corrections stored must reproduce it byte for byte. */
'use strict';
const harness=require('./harness');
const {loadApp}=harness;
const {makeDb,fixedDate,clone}=require('./hrm-fake-db');
const SH=require('../js/hrm-shifts.js');

const NOW=Date.UTC(2026,11,10,8,0,0);          // Thursday 2026-12-10, 13:00 in Pakistan
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const POLICY={workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3,payrollStartDate:'2026-12-01'};
// 19 Dec 2026: otCountFrom is pinned to 'shiftEnd' so the golden fixtures (made when that was the code default) keep guarding what they guard; the new default has its own test (payroll-ot-default)
const ON=Object.assign({},POLICY,{shiftTemplatesActive:true,earlyLeaveDeductFrom:'2026-12-01',overtimeActive:true,overtimeFrom:'2026-12-01',otCountFrom:'shiftEnd',holidays:[{date:'2026-12-03',name:'Test Holiday'}]});
const EMP=(id,name,extra)=>Object.assign({_id:id,id,name,username:id,designation:'Tester',department:'Cutting',paygrade:'P1',basicSalary:26000,
  status:'active',k40UserId:'',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0},extra||{});
const PERIOD={cycle:'monthly',periodStart:'2026-12-01',periodEnd:'2026-12-31',month:'2026-12',label:'December 2026'};
const people=()=>[
  EMP('e1','Employee A',{k40UserId:'101',department:'Cutting'}),
  EMP('e2','Employee B',{k40UserId:'102',department:'Office',paygrade:'P2'}),
  EMP('e3','Employee C',{k40UserId:'103',department:'Cutting',joinDate:'2026-12-04'}),
  EMP('e4','Employee D',{k40UserId:''}),
  EMP('e5','Employee E',{k40UserId:'105',status:'inactive'})
];
// punches: {'2026-12-01': {101:[['09:00','in'],['19:00','out']]}}
function buildDays(spec){
  const days={};
  Object.keys(spec).forEach(date=>{
    days[date]={};
    Object.keys(spec[date]).forEach(k=>{
      days[date][k]={};
      spec[date][k].forEach((p,i)=>{days[date][k]['p'+i]={time:p[0],type:p[1],timestamp:date+' '+p[0]+':0'+i,userId:k};});
    });
  });
  return days;
}
const IO=(a,b)=>[[a,'in'],[b,'out']];
const SPEC={
  '2026-12-01':{101:IO('09:00','19:00'),102:IO('09:00','17:00'),103:IO('09:00','19:00')},
  '2026-12-02':{101:IO('09:50','19:00'),102:IO('09:05','17:00')},
  '2026-12-03':{101:IO('10:00','15:00')},                                    // the holiday
  '2026-12-04':{101:[['09:00','in']],102:IO('09:00','17:00'),103:IO('09:00','19:00')},
  '2026-12-05':{101:IO('09:00','18:00'),102:IO('09:00','16:00')},
  '2026-12-06':{101:IO('10:00','14:00')},                                    // a Sunday
  '2026-12-07':{101:IO('09:00','20:30'),102:IO('09:00','17:00'),103:IO('09:00','19:00')},
  '2026-12-09':{101:IO('09:00','19:00'),103:IO('09:40','19:00')},
  '2026-12-10':{101:[['09:00','in']],102:[['09:00','in']]}                   // today
};

function makeRtdbTree(days,o){
  o=o||{};
  const reads=[];
  const at=path=>{
    const m=/^attendance\/(\d{4}-\d{2}-\d{2})(?:\/(.+))?$/.exec(path);
    if(!m)return undefined;
    const d=(days||{})[m[1]];
    return m[2]?(d?d[m[2]]:undefined):d;
  };
  return{
    reads,rtdb:{},
    rtdbRef:(r,p)=>({path:p}),
    rtdbGet:async ref=>{
      reads.push(ref.path);
      const m=/^attendance\/(\d{4}-\d{2}-\d{2})/.exec(ref.path);
      if(m&&(o.failDays||[]).includes(m[1]))throw new Error('rtdb: permission denied');
      const v=at(ref.path);
      return{exists:()=>!!v,val:()=>clone(v)};
    },
    rtdbOnValue:(ref,cb)=>{const v=at(ref.path);const go=()=>cb({exists:()=>!!v,val:()=>clone(v)});if(o.asyncOn)setImmediate(go);else go();return()=>{};},
    rtdbOff:()=>{}
  };
}

function mkApp(o){
  o=o||{};
  const seed={};
  const emps=clone(o.employees||people());
  emps.forEach(e=>{seed['employees/'+e._id]=e;});
  const policies=o.policies===undefined?ON:o.policies;
  seed['hrm_policies/main']=clone(policies)||{};
  (o.excuses||[]).forEach(x=>{seed['attendance_excuses/'+SH.hshiftExcuseId(x.employeeId,x.date,x.kind)]=Object.assign({reason:'machine_fault',by:'mustafa',byName:'Manager One',at:1,employeeName:'x'},x);});
  (o.corrections||[]).forEach(c=>{seed['attendance_corrections/'+c.employeeId+'_'+c.date]=clone(c);});
  (o.leaveRequests||[]).forEach((r,i)=>{seed['leave_requests/'+(r._id||('lv'+i))]=clone(r);});
  (o.leaveAdjustments||[]).forEach(a=>{seed['leave_adjustments/'+a.employeeId+'_'+a.date]=clone(a);});
  (o.exits||[]).forEach(x=>{seed['employee_exits/'+(x._id||x.employeeId)]=clone(x);});
  (o.approvals||[]).forEach(a=>{seed['overtime_approvals/'+a.employeeId+'_'+a.date]=clone(a);});
  (o.payslips||[]).forEach((p,i)=>{seed['payslips/'+(p._id||('ps'+i))]=clone(p);});
  const db=makeDb(seed,{allow:o.allow});
  if(o.getDocsFail)db.fail.getDocs=o.getDocsFail;
  const rt=makeRtdbTree(o.days||buildDays(SPEC),{failDays:o.failDays,asyncOn:o.asyncOn});
  const globals=Object.assign({},db.api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet,rtdbOnValue:rt.rtdbOnValue,rtdbOff:rt.rtdbOff},{
    Date:fixedDate(o.now||NOW),
    console:{log(){},warn(){},error(){},info(){}},
    hrmPolicies:policies,
    allEmployees:emps,allPayrollRuns:[],allPayslips:clone(o.payslips||[]).map((p,i)=>Object.assign({_id:'ps'+i},p)),allLoans:[],allAdvances:[],allIncrementLogs:[],allPolicyChanges:[],
    monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,hrmS4DataLoaded:true,
    liveAttendanceData:{},dailyAttendanceData:{},_attDayUnsub:null,_attLiveUnsub:null,_attMonthSummary:null,attendanceTab:'daily',
    _icon:()=>'',auth:{currentUser:null},attendanceDate:o.attendanceDate||'2026-12-08',attendanceMonth:'2026-12'
  },o.globals||{});
  const files=['js/hrm.js','js/hrm-shifts.js','js/payroll-core.js'].concat(o.individual?['js/payroll-individual.js']:[]).concat(o.corr||o.leave?['js/hrm-corrections.js']:[]).concat(o.leave?['js/hrm-leave.js']:[]).concat(o.exit?['js/hrm-exit.js']:[]).concat(o.overtimeUi?['js/hrm-overtime.js']:[]);
  const app=loadApp({files,session:o.session||OWNER,currentPage:o.page||'attendance',globals});
  return{app,db,rt,F:app.ctx,toasts:app.state.toasts};
}

const J=JSON.stringify;
async function outputs(make){
  const out={};
  const a=make({});
  out.range=J(await a.F._computeAttendanceRange('2026-12-01','2026-12-10',{today:'2026-12-10'}));
  out.rangeWide=J(await a.F._computeAttendanceRange('2026-11-28','2026-12-31',{today:'2026-12-10'}));
  const mon=await a.F._computeMonthlyAttendance('2026-12');
  out.monthly=J({enumerable:mon,noPunchDays:mon.noPunchDays,failedDays:mon.failedDays,days:mon.days,trackedCount:mon.trackedCount,excusesUnread:mon.excusesUnread});
  const pay=await a.F._computePayrollForPeriod(PERIOD);
  out.payroll=J(pay);
  out.myMonth=J([await a.F.getMyMonthSummary('101'),await a.F.getMyMonthSummary('102'),await a.F.getMyMonthSummary('103'),await a.F.getMyMonthSummary('')]);
  out.myToday=J([await a.F.getMyAttendanceToday('101'),await a.F.getMyAttendanceToday('102'),await a.F.getMyAttendanceToday('103'),await a.F.getMyAttendanceToday('')]);
  // the daily view, several days (owner: grid + punch log + late list)
  out.daily=[];
  for(const d of ['2026-12-01','2026-12-02','2026-12-03','2026-12-04','2026-12-05','2026-12-06','2026-12-07','2026-12-08','2026-12-10']){
    const b=make({attendanceDate:d});
    b.F._attendanceUnsubscribeDayAndLive&&b.F._attendanceUnsubscribeDayAndLive();
    b.F._attendanceSubscribeDaily(d);
    await new Promise(r=>setImmediate(r));
    out.daily.push(J([d,['att-grid-wrap','att-log-wrap','att-late-wrap','att-tot-in','att-tot-late','att-tot-absent'].map(id=>{const n=b.app.el(id);return[n.innerHTML,n.textContent];})]));
  }
  // the owner dashboard late count (today)
  const c=make({attendanceDate:'2026-12-10',asyncOn:true,days:buildDays({'2026-12-10':{101:[['09:45','in']],102:[['09:00','in']]}})});
  c.F._ensureOwnerDashboardLive();
  await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
  out.dashLate=c.app.el('owner-kpi-late').textContent;
  // a day that could not be read
  const f=make({failDays:['2026-12-09']});
  out.failed=J(await f.F._computeAttendanceRange('2026-12-01','2026-12-10',{today:'2026-12-10'}));
  // templates off and no policy at all
  const g=make({policies:POLICY});
  out.plain=J(await g.F._computeAttendanceRange('2026-12-01','2026-12-10',{today:'2026-12-10'}));
  out.plainPayroll=J((await g.F._computePayrollForPeriod(PERIOD)).rows);
  const h=make({policies:ON,excuses:[{employeeId:'e1',date:'2026-12-04',kind:'missingOut'},{employeeId:'e2',date:'2026-12-05',kind:'early'}]});
  out.excused=J(await h.F._computeAttendanceRange('2026-12-01','2026-12-10',{today:'2026-12-10'}));
  return out;
}

module.exports={NOW,OWNER,POLICY,ON,EMP,PERIOD,people,buildDays,SPEC,IO,mkApp,outputs,makeRtdbTree};
