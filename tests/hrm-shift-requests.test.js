/* ───────────────────────────────────────────────────────────
   Shift requests (Dec 2026): an APPROVED request changes a person's shift for the days it covers, in every number that reads the shift:
   the late cutoff, early leave, missing punch-out, overtime and the attendance tallies a payslip window is built from.
   Drives the REAL js/hrm.js and js/hrm-shifts.js over the fake Firestore / attendance tree of tests/hrm-fake-db.js. Clock fixed: 2026-12-18, 13:00 in Pakistan.
   All people are FAKE ("Employee A"). Dec 2026: the 1st is a Tuesday, the 6th a Sunday, the 7th a Monday.

   Held here:
     · no requests (nothing, [], undefined, a list with no usable row) = byte-identical results, and no new key anywhere
     · only status 'approved' counts; waiting, rejected, cancelled, an unknown shift key and a bad range are ignored (and listed by hshiftRequestIssues)
     · the days are inclusive at both ends; a request over a Sunday or a holiday keeps those days off
     · the request beats the person's own shift times; the latest decided wins an overlap
     · it needs templates in force that day; before that the shift is what it always was
     · the range: late, early, missing-out, overtime and the tallies use the new shift on those days only
     · the read: approved rows only; a failed or device-copy read fails closed (no override, every day unread, flag set); a server refusal means none exist
     · the loader and the attendance range read ONE collection, shift_requests, and never write it
   Not proven: a real screen, real Firestore, a real K40. ─────────────────────────────────────────────────── */
'use strict';
const fs=require('fs'),path=require('path');
const harness=require('./harness');
const {loadApp,suite}=harness;
const {makeDb,makeRtdb,fixedDate,clone}=require('./hrm-fake-db');
const SH=require('../js/hrm-shifts.js');
const ROOT=path.join(__dirname,'..');
const J=JSON.stringify;
const NOW=Date.UTC(2026,11,18,8,0,0);
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const POLICY={workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3};
const ON=Object.assign({},POLICY,{shiftTemplatesActive:true,earlyLeaveDeductFrom:'2026-12-01',overtimeActive:true,overtimeFrom:'2026-12-01',holidays:[{date:'2026-12-10',name:'Test Holiday'}],
  shiftTemplates:{stitching:{start:'08:00',end:'17:00'},office:{start:'10:00',end:'19:00'}}});   // Stitching 8:00 am to 5:00 pm, Office 10:00 am to 7:00 pm
const EMP=(id,name,extra)=>Object.assign({_id:id,id,name,username:id,designation:'Tester',department:'Stitching',paygrade:'P1',basicSalary:26000,status:'active',k40UserId:'',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0},extra||{});
const rq=(id,emp,shift,from,to,extra)=>Object.assign({_id:id,employeeId:emp,shift,fromDate:from,toDate:to,reason:'covering the desk',status:'approved',requestedBy:'mustafa',createdAt:100,decidedBy:'afnan',decidedAt:200,decisionNote:''},extra||{});
function dayOf(map){const d={};Object.keys(map).forEach(k=>{d[k]={};map[k].forEach((p,i)=>{d[k]['p'+i]={time:p[0],type:p[1],timestamp:'2026-12-01T'+p[0]+':0'+i,userId:k};});});return d;}
const IO=(a,b)=>[[a,'in'],[b,'out']];

function mkApp(o){
  o=o||{};
  const seed={};
  (o.employees||[]).forEach(e=>{seed['employees/'+e._id]=clone(e);});
  seed['hrm_policies/main']=clone(o.policies||POLICY);
  (o.requests||[]).forEach(r=>{seed['shift_requests/'+r._id]=clone(r);});
  const db=makeDb(seed,{});
  if(o.srFail==='unread')db.fail.getDocs=p=>p==='shift_requests'?new Error('network down'):null;
  if(o.srFail==='denied')db.fail.getDocs=p=>p==='shift_requests'?Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'}):null;
  if(o.srFail==='cache')db.fail.fromCache=true;
  const rt=makeRtdb(o.days||{},{});
  const globals=Object.assign({},db.api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{
    Date:fixedDate(NOW),console:{log(){},warn(){},error(){},info(){}},hrmPolicies:o.policies||POLICY,
    allEmployees:clone(o.employees||[]),allPayrollRuns:[],allPayslips:[],allLoans:[],allAdvances:[],allIncrementLogs:[],allPolicyChanges:[],
    monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,hrmS4DataLoaded:true,_icon:()=>'',auth:{currentUser:null},attendanceDate:'2026-12-08',attendanceMonth:'2026-12'
  });
  const app=loadApp({files:['js/hrm.js','js/hrm-shifts.js'],session:OWNER,currentPage:'hrm-payroll',globals});
  return{app,db,F:app.ctx};
}
const RANGE=(a,from,to)=>a.F._computeAttendanceRange(from,to,{today:'2026-12-18'});

module.exports=async function(){
  const s=suite('hrm-shift-requests');
  const pol=SH.hshiftPolicy(ON);
  const st=EMP('e1','Employee A',{k40UserId:'101'});            // Stitching 8:00 am to 5:00 pm (30 minutes of grace)
  const MON='2026-12-14',SUN='2026-12-13';

  s.section('one day: the request is the highest priority, for its days only');
  const base=SH.hshiftResolve(st,MON,pol);
  const list=[rq('a','e1','office',MON,'2026-12-15')];
  const withR=SH.hshiftResolve(st,MON,pol,list);
  s.ok('without a request the shift is the department template',base.source==='department'&&base.template==='stitching',J(base));
  s.ok('with an approved request the shift is the requested template, flagged source request and carrying the request id',withR.source==='request'&&withR.template==='office'&&withR.requestId==='a',J(withR));
  s.ok('its start, end and grace are the requested template\'s',withR.start===pol.templates.office.start&&withR.end===pol.templates.office.end&&withR.graceLate===pol.templates.office.graceLate);
  s.eq('the first day is covered',SH.hshiftResolve(st,MON,pol,list).source,'request');
  s.eq('the last day is covered (inclusive)',SH.hshiftResolve(st,'2026-12-15',pol,list).source,'request');
  s.eq('the day before is not',SH.hshiftResolve(st,'2026-12-13',pol,list).source,'department');
  s.eq('the day after is not',SH.hshiftResolve(st,'2026-12-16',pol,list).source,'department');
  s.eq('a different person is not touched',SH.hshiftResolve(EMP('e2','B'),MON,pol,list).source,'department');
  s.eq('the request beats the person\'s own shift times',SH.hshiftResolve(EMP('e1','A',{shiftStart:'07:00',shiftEnd:'15:00'}),MON,pol,list).source,'request');
  s.eq('a one day request covers just that day',SH.hshiftResolve(st,MON,pol,[rq('d','e1','office',MON,MON)]).source+SH.hshiftResolve(st,'2026-12-15',pol,[rq('d','e1','office',MON,MON)]).source,'requestdepartment');

  s.section('what does not count');
  for(const status of ['waiting','rejected','cancelled','APPROVED','','x'])
    s.eq('status "'+status+'" changes nothing',J(SH.hshiftResolve(st,MON,pol,[rq('x','e1','office',MON,MON,{status})])),J(base));
  s.eq('an unknown shift key changes nothing',J(SH.hshiftResolve(st,MON,pol,[rq('x','e1','night_owl',MON,MON)])),J(base));
  s.eq('a bad range (to before from) changes nothing',J(SH.hshiftResolve(st,MON,pol,[rq('x','e1','office','2026-12-15',MON)])),J(base));
  s.eq('a bad day changes nothing',J(SH.hshiftResolve(st,MON,pol,[rq('x','e1','office','nope','2026-12-31')])),J(base));
  s.eq('junk in the list changes nothing',J(SH.hshiftResolve(st,MON,pol,[null,7,'x',{},[]])),J(base));
  s.eq('the issues name the unusable ones',J(SH.hshiftRequestIssues([rq('u','e1','night_owl',MON,MON),rq('b','e1','office','2026-12-15',MON),rq('w','e1','office',MON,MON,{status:'waiting'})]).map(i=>i.id+':'+i.kind)),J(['u:unknown_shift','b:bad_dates']));

  s.section('no requests: byte-identical, and no new key');
  for(const none of [undefined,null,[]])
    s.eq('resolve with '+J(none),J(SH.hshiftResolve(st,MON,pol,none)),J(SH.hshiftResolve(st,MON,pol)));
  s.ok('a resolved shift with no request has no requestId key',!('requestId' in base));
  s.eq('the late cutoff is unchanged',SH.hshiftLateCutoff(st,MON,pol,[]),SH.hshiftLateCutoff(st,MON,pol));

  s.section('overlap: the one decided last wins');
  const two=[rq('a','e1','office','2026-12-10','2026-12-20',{decidedAt:20}),rq('b','e1','cutting','2026-12-14','2026-12-15',{decidedAt:30})];
  s.eq('on the shared days the later decision',SH.hshiftResolve(st,MON,pol,two).template,'cutting');
  s.eq('on the others the earlier one',SH.hshiftResolve(st,'2026-12-17',pol,two).template,'office');
  s.eq('order in the list does not matter',SH.hshiftResolve(st,MON,pol,two.slice().reverse()).template,'cutting');
  s.eq('the loser is reported',J(SH.hshiftRequestIssues(two)),J([{id:'a',employeeId:'e1',kind:'overlap',other:'b'}]));
  s.eq('a tie on decidedAt goes to createdAt',SH.hshiftResolve(st,MON,pol,[rq('a','e1','office',MON,MON,{createdAt:5}),rq('b','e1','cutting',MON,MON,{createdAt:6})]).template,'cutting');

  s.section('person beats department (owner rule 20 Dec); inside one scope the later decision wins');
  {
    const dq=(id,dept,shift,extra)=>Object.assign({_id:id,scope:'department',employeeId:'dept:'+dept,department:dept,shift,fromDate:MON,toDate:MON,status:'approved',createdAt:100,decidedAt:200},extra||{});
    const who=(l,emp)=>{const r=SH.hshiftRequestFor(l,emp||'e1',MON,'Stitching');return r?r._id:null;};
    const pOld=rq('p','e1','cutting',MON,MON,{decidedAt:10}), pNew=rq('p','e1','cutting',MON,MON,{decidedAt:90}), dOld=dq('d','Stitching','office',{decidedAt:10}), dNew=dq('d','Stitching','office',{decidedAt:90});
    s.eq('person OLDER than the department: the person still wins',who([pOld,dNew]),'p');
    s.eq('person NEWER than the department: the person wins',who([pNew,dOld]),'p');
    s.eq('list order does not matter',who([dNew,pOld]),'p');
    s.eq('a colleague without a request gets the department one',who([pOld,dNew],'e2'),'d');
    s.eq('resolve uses the person request even when the department one was decided later',SH.hshiftResolve(Object.assign({},st,{department:'Stitching'}),MON,pol,[pOld,dNew]).template,'cutting');
    s.eq('two requests of one person: the later decision',who([rq('a','e1','office',MON,MON,{decidedAt:10}),rq('b','e1','cutting',MON,MON,{decidedAt:30})]),'b');
    s.eq('two requests of one department: the later decision',who([dq('a','Stitching','office',{decidedAt:10}),dq('b','Stitching','cutting',{decidedAt:30})],'e2'),'b');
    s.eq('a person request that does not cover the day does not hide the department one',who([rq('q','e1','cutting','2026-12-30','2026-12-30',{decidedAt:999}),dNew]),'d');
  }

  s.section('templates must be in force that day');
  s.eq('switch off: the shift is what it always was',SH.hshiftResolve(st,MON,SH.hshiftPolicy(POLICY),list).source,'default');
  s.eq('before shiftTemplatesFrom: not applied (the old rule: employee, else the company default)',SH.hshiftResolve(st,MON,SH.hshiftPolicy(Object.assign({},ON,{shiftTemplatesFrom:'2026-12-15'})),list).source,'default');
  s.eq('on and after it: applied',SH.hshiftResolve(st,'2026-12-15',SH.hshiftPolicy(Object.assign({},ON,{shiftTemplatesFrom:'2026-12-15'})),list).source,'request');

  s.section('late, early leave, missing punch-out and overtime on the new shift');
  const punches=a=>a.map(p=>({time:p[0],type:p[1]}));
  const oneIn=punches([['09:20','in'],['17:50','out']]);
  s.eq('late cutoff: stitching 8:30 am',SH.hshiftLateCutoff(st,MON,pol),'08:30');
  s.eq('late cutoff on a requested Office day: its own start + grace',SH.hshiftLateCutoff(st,MON,pol,list),(()=>{const t=pol.templates.office;const m=Number(t.start.slice(0,2))*60+Number(t.start.slice(3))+t.graceLate;return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');})());
  const eastern=pol;
  s.eq('stitching: late after 8:30 am',SH.hshiftLateCutoff(st,MON,eastern),'08:30');
  s.eq('on the Office shift (10:00 start) the same arrival is not late',SH.hshiftLateCutoff(st,MON,eastern,list),'10:30');
  s.ok('early leave: 5:50 pm is fine on a 5:00 pm end, early on a 7:00 pm end',!SH.hshiftDayFacts(st,MON,oneIn,eastern,null,true).early&&SH.hshiftDayFacts(st,MON,oneIn,eastern,null,true,list).early);
  s.ok('missing punch-out is judged against the new shift end too',SH.hshiftDayFacts(st,MON,punches([['09:20','in']]),eastern,null,true,list).missingOut&&SH.hshiftDayFacts(st,MON,punches([['09:20','in']]),eastern,null,true,list).end==='19:00');
  const ot=(l)=>SH.hshiftComputeOt(st,MON,oneIn,eastern,true,l);
  s.ok('overtime: 5:50 pm is 50 minutes past a 5:00 pm end, nothing past a 7:00 pm end',ot().minutes>0&&ot(list).minutes===0,J([ot(),ot(list)]));
  s.eq('overtime reports the new shift end',ot(list).end,'19:00');
  s.ok('the paid-minutes divisor follows the new shift (its length less its lunch)',ot(list).paidMin===SH.hshiftPaidMinutes(SH.hshiftResolve(st,MON,eastern,list),eastern));

  s.section('a Sunday and a holiday stay off');
  s.eq('Sunday: the office template does not work it, so nobody is late',SH.hshiftLateCutoff(st,SUN,pol,[rq('s','e1','office',SUN,SUN)]),null);
  s.eq('Sunday request, the resolved day is a day off',SH.hshiftResolve(st,SUN,pol,[rq('s','e1','office',SUN,SUN)]).workDay,false);
  s.eq('a Sunday on the Cutting template (Monday to Saturday) is still a day off',SH.hshiftResolve(st,SUN,pol,[rq('s','e1','cutting',SUN,SUN)]).workDay,false);
  s.eq('a public holiday stays a holiday on the new shift',SH.hshiftResolve(st,'2026-12-10',pol,[rq('h','e1','office','2026-12-10','2026-12-10')]).isHoliday,true);
  s.eq('and nobody is late on it',SH.hshiftLateCutoff(st,'2026-12-10',pol,[rq('h','e1','office','2026-12-10','2026-12-10')]),null);

  s.section('the range (what the monthly view and a payslip window both read)');
  const days={};
  ['2026-12-08','2026-12-09','2026-12-11','2026-12-14','2026-12-15','2026-12-16'].forEach(d=>{days[d]=dayOf({101:IO('09:40','17:45')});});   // 9:40 am in, 5:45 pm out, every day
  const emps=[st];
  const run=async(requests,extra)=>{const A=mkApp(Object.assign({days,employees:emps,policies:ON,requests},extra||{}));return{A,r:await RANGE(A,'2026-12-08','2026-12-16')};};
  const none=await run([]);
  const reqs=[rq('a','e1','office','2026-12-14','2026-12-15')];
  const some=await run(reqs);
  s.eq('no requests: the tally is what it is',J(Object.keys(none.r).sort()),J(['byEmp','days','endDay','excusesUnread','failedDays','noPunchDays','startDay','trackedCount']));
  s.ok('no requests: 6 late days (9:40 is after 8:30), no early leave, 6 overtime days (45 minutes past 5:00 pm)',none.r.byEmp.e1.late===6&&none.r.byEmp.e1.early===0&&(none.r.byEmp.e1.otDays||[]).length===6,J(none.r.byEmp.e1));
  s.ok('with the request: the two covered days are judged on the Office shift (10:00 start): not late',some.r.byEmp.e1.late===4,J(some.r.byEmp.e1));
  s.ok('early leave and overtime move too (5:45 pm against a 7:00 pm end: 2 early leaves, 2 fewer overtime days)',some.r.byEmp.e1.early===2&&(some.r.byEmp.e1.otDays||[]).length===4,J([some.r.byEmp.e1.early,(some.r.byEmp.e1.otDays||[]).length]));
  s.ok('nothing in the result says anything about shift requests when the read worked',!('shiftRequestsUnread' in some.r)&&some.r.failedDays.length===0);
  const ignored=await run([rq('w','e1','office','2026-12-14','2026-12-15',{status:'waiting'}),rq('r','e1','office','2026-12-14','2026-12-15',{status:'rejected'}),rq('c','e1','office','2026-12-14','2026-12-15',{status:'cancelled'}),rq('u','e1','night_owl','2026-12-14','2026-12-15')]);
  s.eq('waiting, rejected, cancelled and an unknown shift: exactly the no-request tally',J(ignored.r.byEmp),J(none.r.byEmp));
  s.eq('a request outside the range changes nothing',J((await run([rq('o','e1','office','2026-11-01','2026-11-30')])).r.byEmp),J(none.r.byEmp));
  const edge=await run([rq('e','e1','office','2026-12-16','2026-12-31')]);
  s.ok('a request that starts inside and ends after the range counts for its days inside',edge.r.byEmp.e1.late===5,J(edge.r.byEmp.e1.late));
  const off=await run(reqs,{policies:POLICY});
  s.eq('templates off: the request is not even read and nothing changes',J(off.r.byEmp),J((await run([],{policies:POLICY})).r.byEmp));
  const offFail=await run(reqs,{policies:POLICY,srFail:'unread'});
  s.ok('templates off: not even read, so a failing read cannot mark anything unread',!('shiftRequestsUnread' in offFail.r)&&offFail.r.failedDays.length===0);
  
  s.section('the read fails closed, and a server refusal is not a failure');
  for(const [name,how] of [['a network failure','unread'],['an answer from the device copy','cache']]){
    const f=await run(reqs,{srFail:how});
    s.ok(name+': the result says why',f.r.shiftRequestsUnread===true);
    s.eq(name+': every day is listed as unread',J(f.r.failedDays),J(f.r.days));
    const base0=await run([],{srFail:how});
    s.eq(name+': no override is applied (the no-request numbers)',J(f.r.byEmp),J(base0.r.byEmp));
  }
  const denied=await run(reqs,{srFail:'denied'});
  s.ok('a server refusal (rules not published): nothing unread, no day listed',!('shiftRequestsUnread' in denied.r)&&denied.r.failedDays.length===0);
  s.eq('and the no-request numbers',J(denied.r.byEmp),J(none.r.byEmp));
  const ldr=await mkApp({employees:emps,policies:ON,requests:[rq('a','e1','office',MON,'2026-12-15'),rq('w','e1','office',MON,MON,{status:'waiting'}),rq('far','e1','office','2027-01-01','2027-01-02')]}).F.hshiftLoadShiftRequests('2026-12-10','2026-12-20');
  s.eq('the loader returns approved rows that touch the range only',J(ldr.rows.map(r=>r._id)),J(['a']));
  s.ok('and says nothing is unread',ldr.unread===false&&ldr.denied===false);

  s.section('payslip window: the same range maths, so the slip inputs follow');
  const A2=mkApp({days,employees:emps,policies:ON,requests:reqs});
  const w=await A2.F._computeAttendanceRange('2026-12-08','2026-12-16',{today:'2026-12-18',tag:'[Payslip]',label:'x'});
  s.eq('a payslip window equals the range result',J(w.byEmp),J(some.r.byEmp));

  s.section('source: one collection, read only, nothing else touched');
  {
    const shifts=fs.readFileSync(path.join(ROOT,'js/hrm-shifts.js'),'utf8');
    const m=/async function hshiftLoadShiftRequests[\s\S]*?\n}\n/.exec(shifts);
    s.ok('the loader exists and reads shift_requests',!!m&&/collection\(db,'shift_requests'\)/.test(m[0]));
    s.ok('it never writes (no setDoc, updateDoc, addDoc, deleteDoc, runTransaction, writeBatch)',!/(setDoc|updateDoc|addDoc|deleteDoc|runTransaction|writeBatch)\(/.test(m[0]));
    s.ok('a permission refusal is told apart from every other failure',/code==='permission-denied'/.test(m[0]));
    const hrm=fs.readFileSync(path.join(ROOT,'js/hrm.js'),'utf8');
    s.ok('the attendance range passes its own list to every shift call (late, early, overtime)',/_isLatePunch\(u\.firstIn,e,date,srq\)/.test(hrm)&&/date<noPunchBefore,srq\)/.test(hrm));
    s.ok('the range reads the requests only while templates are in force',/if\(tallyOn&&typeof hshiftLoadShiftRequests==='function'\)/.test(hrm));
    const pind=fs.readFileSync(path.join(ROOT,'js/payroll-individual.js'),'utf8');
    s.ok('Approve stays off while shift requests could not be read',/att\.shiftRequestsUnread/.test(pind));
  }
  return s;
};
