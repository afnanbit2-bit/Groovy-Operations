/* ───────────────────────────────────────────────────────────
   Shift timings, Phase 4 (Dec 2026): public holidays. Drives the REAL js/hrm.js, js/hrm-shifts.js, js/hrm-overtime.js, js/payroll-core.js,
   js/payroll-individual.js (and js/payroll-policy.js) over the in-memory Firestore / attendance tree of tests/hrm-fake-db.js.
   Clock fixed: Thursday 2026-12-17, 13:00 in Pakistan. Dec 2026: the 1st is a Tuesday, the 6th a Sunday, the 7th a Monday, the 8th a Tuesday.
   All people are FAKE ("Employee A") and every holiday here is a made-up one ("Test Day"): this repo is public and no real holiday
   date is stored anywhere in the code.

   Held here:
     · the list: an empty default, valid rows sorted by day, a bad stored value or a bad row ignored and NAMED (not a list, not a map, not a real
       day, no name, a name over 60 characters, a repeated day, past the 60th row); a hostile name stays text; the strict save refuses the same
     · resolveShift: isHoliday on a listed day while templates are in force; workDay still says what the weekday says (a holiday on a Sunday is
       still a holiday); no holiday with templates off or before shiftTemplatesFrom; the payroll policy (pcorePolicy drops the key) still finds it
     · a holiday is not late, not absent, not an early leave, not a missing punch-out, in the range tally, the monthly table, the worker widget, the
       daily cards and the payroll row; it feeds NO counter (3 lates make a day, a late punch on a holiday is not the third)
     · work on a holiday is overtime that always needs approval, for the same people as Phase 3 (not piece, below otMinGrade, with a grade);
       the payslip pays 0 and says it waits until it is approved
     · the switch: with templates off, or before the from date, every field of the range, every payroll row and the worker summary equals the
       Phase 3 code (tests/fixtures/hrm-pre-holidays.js, js/hrm.js at 81f9621 verbatim), even with a holiday list stored
     · the Policy Engine card: markup, read-only for managers, a logged save (policy_change_log, plain words), refusals write nothing
   Not proven: a real screen, real Firestore, a real K40. ─────────────────────────────────────────────────── */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),cp=require('child_process');
const harness=require('./harness');
const {loadApp,suite}=harness;
const {makeDb,makeRtdb,fixedDate,hrmAllow,clone}=require('./hrm-fake-db');
const SH=require('../js/hrm-shifts.js');
const ROOT=path.join(__dirname,'..');
const J=JSON.stringify;

const NOW=Date.UTC(2026,11,17,8,0,0);       // Thu 2026-12-17 13:00 PKT
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const MUSTAFA={uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'};
const POLICY={workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3,payrollStartDate:'2026-12-01'};
const HOLS=[{date:'2026-12-08',name:'Test Day'},{date:'2026-12-06',name:'Sunday Test Day'}];   // a Tuesday and a Sunday
const ON=Object.assign({},POLICY,{shiftTemplatesActive:true});
const HON=Object.assign({},ON,{holidays:HOLS});
// 18 Dec 2026: the daily cap is now enforced, so this suite (about WHICH days count) sets it out of the way (720); the cap has its own tests in hrm-overtime.test.js
const OT=Object.assign({},HON,{overtimeActive:true,overtimeFrom:'2026-12-01',otDailyCapMinutes:720});
const EMP=(id,name,extra)=>Object.assign({_id:id,id,name,username:id,designation:'Tester',department:'Cutting',paygrade:'P1',basicSalary:26000,
  status:'active',k40UserId:'',payCycle:'fortnightly',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0,joinDate:'2025-01-01'},extra||{});
const PERIOD={cycle:'fortnightly',periodStart:'2026-12-01',periodEnd:'2026-12-15',month:'2026-12',label:'1–15 Dec 2026'};
const MONTHLY={cycle:'monthly',periodStart:'2026-12-01',periodEnd:'2026-12-31',month:'2026-12',label:'December 2026'};
const HOL='2026-12-08',SUNHOL='2026-12-06',NORMAL='2026-12-09';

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

function mkApp(o){
  o=o||{};
  const strip=x=>{const c=clone(x);delete c._id;return c;};
  const seed={};
  const emps=clone(o.employees||[]);
  emps.forEach(e=>{seed['employees/'+e._id]=strip(e);});
  (o.approvals||[]).forEach(a=>{seed['overtime_approvals/'+(a._id||SH.hshiftOtApprovalId(a.employeeId,a.date))]=strip(a);});
  seed['hrm_policies/main']=clone(o.policies===undefined?POLICY:o.policies)||{};
  const base=hrmAllow(()=>app.ctx.session.u);
  const db=makeDb(seed,{allow:(op,p)=>base(op,p)});
  const rt=makeRtdb(o.days||{},{});
  const rtdbGet=async ref=>{
    const m=/^attendance\/(\d{4}-\d{2}-\d{2})\/([^/]+)$/.exec(ref.path);
    if(!m)return rt.rtdbGet(ref);
    const d=((o.days||{})[m[1]]||{})[m[2]];
    return{exists:()=>!!d,val:()=>clone(d)};
  };
  const globals=Object.assign({},db.api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet},{
    Date:fixedDate(o.now||NOW),console:{log(){},warn(){},error(){},info(){}},
    hrmPolicies:clone(o.policies===undefined?POLICY:o.policies),
    allEmployees:emps,allPayrollRuns:[],allPayslips:[],allLoans:[],allAdvances:[],allIncrementLogs:[],allPolicyChanges:[],
    monthlyAttendanceCache:{},_attMonthSummary:null,payrollDataLoaded:true,hrmDataLoaded:true,hrmS4DataLoaded:true,
    _icon:()=>'',auth:{currentUser:null},attendanceDate:'2026-12-08',attendanceMonth:'2026-12'
  },o.globals||{});
  const files=['js/hrm.js','js/hrm-shifts.js'].concat(o.ovt===false?[]:['js/hrm-overtime.js']).concat(['js/payroll-core.js']);
  if(o.ppol)files.push('js/payroll-policy.js');
  const app=loadApp({files,session:o.session||OWNER,currentPage:o.page||'hrm-policy',globals});
  if(o.ind)vm.runInContext(fs.readFileSync(path.join(ROOT,'js','payroll-individual.js'),'utf8'),app.ctx,{filename:'payroll-individual.js'});
  return{app,db,rt,F:app.ctx,toasts:app.state.toasts};
}
const RANGE=(a,from,to)=>a.F._computeAttendanceRange(from,to,{today:'2026-12-17'});
const tick=()=>new Promise(r=>setImmediate(r));
const settle=async()=>{for(let i=0;i<10;i++)await tick();};

module.exports=async function(){
  const s=suite('hrm-holidays');
  const cut=EMP('c','Cutting A',{department:'Cutting'});

  // ═══════════════ 1. THE LIST ═══════════════
  s.section('the list: an empty default, valid rows sorted by day, bad values ignored and named');
  s.eq('no stored policy: an empty list (no real holiday is seeded)',J(SH.hshiftPolicy(null).holidays),'[]');
  s.eq('a stored policy with no holidays key: an empty list and nothing invalid',J([SH.hshiftPolicy(POLICY).holidays,SH.hshiftPolicy(POLICY).invalid]),'[[],[]]');
  const sorted=SH.hshiftPolicy({holidays:[{date:'2026-12-25',name:'C Day'},{date:'2026-03-23',name:'A Day'},{date:'2026-08-14',name:'  B   Day  '}]});
  s.eq('rows come back sorted by day, names trimmed and inner spaces collapsed',J(sorted.holidays.map(h=>h.date+'|'+h.name)),J(['2026-03-23|A Day','2026-08-14|B Day','2026-12-25|C Day']));
  s.eq('  nothing is invalid',J(sorted.invalid),'[]');
  const badList=SH.hshiftPolicy({holidays:'2026-12-08'});
  s.ok('a stored value that is not a list is ignored and named',badList.holidays.length===0&&badList.invalid.indexOf('holidays')>=0,J(badList.invalid));
  const badRows=SH.hshiftPolicy({holidays:[
    {date:'2026-12-08',name:'Good'},
    'text',null,[],
    {date:'2026-02-30',name:'Not a day'},{date:'12/08/2026',name:'Wrong format'},{date:20261208,name:'Number'},
    {date:'2026-12-09',name:''},{date:'2026-12-10',name:'   '},{date:'2026-12-11'},
    {date:'2026-12-12',name:'x'.repeat(61)},
    {date:'2026-12-08',name:'Again'}
  ]});
  s.eq('only the good row survives',J(badRows.holidays),J([{date:'2026-12-08',name:'Good'}]));
  s.eq('every bad row is named by its position',badRows.invalid.length,11);
  s.ok('  the repeated day names its row (11) and the first one stays',badRows.invalid.indexOf('holidays[11]')>=0&&badRows.holidays[0].name==='Good');
  const long=SH.hshiftPolicy({holidays:[{date:'2026-12-12',name:'x'.repeat(60)}]});
  s.eq('a name of exactly 60 characters is fine',long.holidays.length,1);
  const many=[];for(let i=0;i<70;i++){const d=new Date(Date.UTC(2026,0,1+i)).toISOString().slice(0,10);many.push({date:d,name:'Day '+i});}
  const capped=SH.hshiftPolicy({holidays:many});
  s.ok('past the 60th row the rest are dropped and named',capped.holidays.length===60&&capped.invalid.length===10&&capped.invalid[0]==='holidays[60]',J([capped.holidays.length,capped.invalid.length]));
  const hostile=SH.hshiftPolicy({holidays:[{date:'2026-12-08',name:'<img src=x onerror=alert(1)>'}]});
  s.ok('a hostile name is kept as text (it is escaped wherever it is drawn)',hostile.holidays[0].name==='<img src=x onerror=alert(1)>');
  s.ok('the lookup has no prototype: "constructor" and "__proto__" are not holidays',(()=>{const p=SH.hshiftPolicy(Object.assign({},ON,{holidays:HOLS}));return SH.hshiftHolidayOf(p,'constructor')===''&&SH.hshiftHolidayOf(p,'__proto__')===''&&p.holidayMap.constructor===undefined;})());
  s.ok('a bad stored list does not disturb any other key (templates, counts, overtime)',(()=>{const p=SH.hshiftPolicy(Object.assign({},ON,{holidays:42,lateCountBeforeAbsent:4}));return p.lateCountBeforeAbsent===4&&p.active&&p.templates.cutting.start==='09:00';})());

  // ═══════════════ 2. THE STRICT SAVE CHECK ═══════════════
  s.section('the save check is strict where the read is forgiving');
  const V=SH.hshiftValidateHolidays;
  s.eq('a good list is accepted and sorted',J(V([{date:'2026-12-25',name:'B'},{date:'2026-12-08',name:'A'}]).value),J([{date:'2026-12-08',name:'A'},{date:'2026-12-25',name:'B'}]));
  s.ok('an empty list is a valid save (it removes every holiday)',V([]).ok&&V([]).value.length===0);
  s.ok('not a real date is refused and the message says which row',(()=>{const r=V([{date:'2026-12-08',name:'A'},{date:'2026-02-30',name:'B'}]);return !r.ok&&/Holiday 2/.test(r.errors[0])&&/not a real date/.test(r.errors[0]);})());
  s.ok('no date is refused',!V([{date:'',name:'A'}]).ok&&/pick a date/.test(V([{date:'',name:'A'}]).errors[0]));
  s.ok('no name is refused',!V([{date:'2026-12-08',name:'  '}]).ok&&/name/.test(V([{date:'2026-12-08',name:'  '}]).errors[0]));
  s.ok('a name of 61 characters is refused, 60 is accepted',!V([{date:'2026-12-08',name:'x'.repeat(61)}]).ok&&V([{date:'2026-12-08',name:'x'.repeat(60)}]).ok);
  s.ok('a repeated day is refused, in plain words',(()=>{const r=V([{date:'2026-12-08',name:'A'},{date:'2026-12-08',name:'B'}]);return !r.ok&&/8 Dec 2026 is already on the list/.test(r.errors.join(' '));})());
  s.ok('61 rows are refused',!V(many.slice(0,61).map(x=>({date:x.date,name:x.name}))).ok&&V(many.slice(0,60).map(x=>({date:x.date,name:x.name}))).ok);
  s.ok('something that is not a list is refused',!V('x').ok&&!V(null).ok&&!V({}).ok);
  s.ok('a row that is not a map is refused',!V([null]).ok&&!V(['x']).ok&&!V([[]]).ok);
  s.eq('dates read in plain words',SH.hshiftDayWords('2026-08-14'),'14 Aug 2026');
  s.eq('the summary names what was added, removed and renamed in plain words, no braces',SH.hshiftHolidaySummary([{date:'2026-12-08',name:'Old'},{date:'2026-12-09',name:'Gone'}],[{date:'2026-12-08',name:'New'},{date:'2026-12-10',name:'Added'}]),
    'Public holidays changed: added 10 Dec 2026 Added; removed 9 Dec 2026 Gone; renamed 8 Dec 2026 to New');
  s.ok('a long change is cut to three names and "and N more"',/added 1 Jan 2026 Day 0, 2 Jan 2026 Day 1, 3 Jan 2026 Day 2 and 2 more/.test(SH.hshiftHolidaySummary([],many.slice(0,5))));

  // ═══════════════ 3. resolveShift ═══════════════
  s.section('resolveShift: isHoliday on a listed day while templates are in force; workDay still says the weekday');
  const polH=SH.hshiftPolicy(HON);
  const r1=SH.hshiftResolve(cut,HOL,polH);
  s.ok('a listed Tuesday is a holiday and still a work day of the weekday',r1.isHoliday===true&&r1.workDay===true,J(r1));
  s.eq('  its name comes from hshiftHolidayOf',SH.hshiftHolidayOf(polH,HOL),'Test Day');
  const r2=SH.hshiftResolve(cut,SUNHOL,polH);
  s.ok('a holiday on a Sunday is still a holiday (and the weekday still says not a work day)',r2.isHoliday===true&&r2.workDay===false);
  s.ok('an ordinary day is not a holiday',SH.hshiftResolve(cut,NORMAL,polH).isHoliday===false);
  s.ok('the return still has exactly the Phase 1 keys',Object.keys(r1).join()===Object.keys(SH.hshiftResolve(cut,NORMAL,polH)).join()&&Object.keys(r1).join()==='start,end,graceLate,graceEarly,workDay,isHoliday,source,template',Object.keys(r1).join());
  s.ok('the shift itself is unchanged on a holiday (same start, end, source)',(()=>{const n=SH.hshiftResolve(cut,NORMAL,polH);return r1.start===n.start&&r1.end===n.end&&r1.source===n.source&&r1.template===n.template;})());
  s.ok('templates OFF: not a holiday, whatever the list says',SH.hshiftResolve(cut,HOL,SH.hshiftPolicy(Object.assign({},HON,{shiftTemplatesActive:false}))).isHoliday===false);
  s.ok('a day before shiftTemplatesFrom is not a holiday; the from day itself is',(()=>{const p=SH.hshiftPolicy(Object.assign({},HON,{shiftTemplatesFrom:'2026-12-08'}));return !SH.hshiftResolve(cut,SUNHOL,p).isHoliday&&SH.hshiftResolve(cut,HOL,p).isHoliday;})());
  s.ok('a bad day string is not a holiday',!SH.hshiftResolve(cut,'',polH).isHoliday&&!SH.hshiftResolve(cut,'2026-12-8',polH).isHoliday);
  s.ok('hshiftHolidaysIn lists the in-force holidays of a span',J(SH.hshiftHolidaysIn(polH,'2026-12-01','2026-12-31').map(h=>h.date))===J([SUNHOL,HOL])&&SH.hshiftHolidaysIn(polH,'2026-12-07','2026-12-31').length===1&&SH.hshiftHolidaysIn(SH.hshiftPolicy(ON),'2026-12-01','2026-12-31').length===0);
  {
    const a=mkApp({policies:HON,employees:[cut]});
    s.eq('resolveShift (the plan\'s name) reads the LOADED policy',a.F.resolveShift(cut,HOL).isHoliday,true);
    s.eq('hshiftHolidayName reads the loaded policy too',a.F.hshiftHolidayName(HOL)+'|'+a.F.hshiftHolidayName(NORMAL),'Test Day|');
    s.ok('the payroll policy (pcorePolicy keeps none of the shift keys) still finds the holiday through the loaded one',a.F.hshiftHolidayOn(a.F.pcorePolicy(HON),HOL)==='Test Day');
    s.ok('"holidays" is one of the keys filled from the loaded policy',SH.HSHIFT_POLICY_KEYS.indexOf('holidays')>=0);
  }

  // ═══════════════ 4. LATE, EARLY, MISSING PUNCH-OUT ═══════════════
  s.section('a holiday is not late, not an early leave, not a missing punch-out');
  const late11=P(IN_ONLY('11:00'));
  s.ok('the late cutoff on a holiday is null, on an ordinary day 9:30',SH.hshiftLateCutoff(cut,HOL,polH)===null&&SH.hshiftLateCutoff(cut,NORMAL,polH)==='09:30');
  {
    const a=mkApp({policies:HON,employees:[cut]});
    s.ok('_isLatePunch: 11:00 is late on an ordinary day, not on a holiday, and not late on the Sunday holiday either',a.F._isLatePunch({time:'11:00'},cut,NORMAL)&&!a.F._isLatePunch({time:'11:00'},cut,HOL)&&!a.F._isLatePunch({time:'11:00'},cut,SUNHOL));
    s.eq('_attLateMinutes on a holiday is 0',a.F._attLateMinutes('11:00',cut,HOL),0);
  }
  const facts=(date,punches)=>SH.hshiftDayFacts(cut,date,P(punches),polH,{},true);
  const fh1=facts(HOL,IN_ONLY('09:00')),fh2=facts(HOL,IO('09:00','12:00')),fn1=facts(NORMAL,IN_ONLY('09:00')),fn2=facts(NORMAL,IO('09:00','12:00'));
  s.ok('an IN with no OUT is a missing punch-out on an ordinary day, nothing on a holiday',fn1.missingOut&&!fh1.missingOut&&!fh1.judged,J(fh1));
  s.ok('a 12:00 exit is an early leave on an ordinary day, nothing on a holiday',fn2.early&&!fh2.early&&!fh2.judged,J(fh2));
  s.ok('a holiday on a Sunday: also not judged',!SH.hshiftDayFacts(cut,SUNHOL,P(IN_ONLY('09:00')),polH,{},true).judged);
  s.ok('the facts say the day is not a work day (the daily chips draw nothing for it)',fh1.workDay===false&&SH.hshiftFactChips(fh1)==='');
  s.ok('a tally of a holiday day adds nothing',(()=>{const t=SH.hshiftTallyNew();SH.hshiftTallyDay(t,fh1,HOL,polH);SH.hshiftTallyDay(t,fh2,HOL,polH);return t.early===0&&t.missingOut===0&&t.earlyDays.length===0&&t.missingOutDays.length===0;})());

  // ═══════════════ 5. THE RANGE, THE MONTHLY TABLE, THE COUNTERS ═══════════════
  s.section('the range: nobody is absent, late, early or missing a punch-out on a holiday; no counter moves');
  const e1=EMP('e1','Employee A',{k40UserId:'101'});
  const emp2=EMP('e2','Employee B',{k40UserId:'102'});
  // everyone works every working day of 1 to 15 Dec at 9:00-17:00 except the holiday (8 Dec): e1 has nothing that day, e2 punches in LATE and out EARLY
  const workDays=['2026-12-01','2026-12-02','2026-12-03','2026-12-04','2026-12-05','2026-12-07','2026-12-09','2026-12-10','2026-12-11','2026-12-12','2026-12-14','2026-12-15'];
  const dmap={};
  workDays.forEach(d=>{dmap[d]=dayOf({101:IO('09:00','19:00'),102:IO('09:00','19:00')});});
  dmap[HOL]=dayOf({102:IN_ONLY('11:00')});                  // e2 comes in at 11:00 and never punches out, on the holiday
  const A=mkApp({days:dmap,employees:[e1,emp2],policies:HON});
  const r=await RANGE(A,'2026-12-01','2026-12-15');
  s.ok('e1 punched nothing on the holiday: absent 0',r.byEmp.e1.absent===0,J(r.byEmp.e1));
  s.ok('e2 punched at 11:00 on the holiday: present, not late, no missing punch-out',r.byEmp.e2.late===0&&r.byEmp.e2.missingOut===0&&r.byEmp.e2.early===0&&r.byEmp.e2.present===13,J([r.byEmp.e2.late,r.byEmp.e2.missingOut,r.byEmp.e2.present]));
  s.ok('the holiday is in no missing-punch-out list and no early list',r.byEmp.e2.missingOutDays.length===0&&r.byEmp.e2.earlyDays.length===0);
  s.ok('nobody punched on the Sunday holiday or the Sunday: neither is absent',r.byEmp.e1.absent===0);
  s.ok('the days nobody punched warning does not list the holiday',r.noPunchDays.indexOf(HOL)<0);
  // without the holiday (same days, same punches, list removed) the same data costs an absence and a late
  const B=mkApp({days:dmap,employees:[e1,emp2],policies:ON});
  const rB=await RANGE(B,'2026-12-01','2026-12-15');
  s.ok('control: with no holiday listed the same data is 1 absent for e1, and 1 late + 1 missing punch-out for e2',rB.byEmp.e1.absent===1&&rB.byEmp.e2.late===1&&rB.byEmp.e2.missingOut===1,J([rB.byEmp.e1.absent,rB.byEmp.e2.late,rB.byEmp.e2.missingOut]));
  // a day nobody punched that is NOT a holiday still warns
  const dn=clone(dmap);delete dn['2026-12-09'];
  const C=mkApp({days:dn,employees:[e1,emp2],policies:HON});
  const rC=await RANGE(C,'2026-12-01','2026-12-15');
  s.ok('control: an ordinary day nobody punched is still an absence and still in the warning list',rC.byEmp.e1.absent===1&&rC.noPunchDays.indexOf(NORMAL)>=0);
  const dnn=clone(dmap);delete dnn[HOL];delete dnn[NORMAL];
  const D0=mkApp({days:dnn,employees:[e1,emp2],policies:HON});
  const rD=await RANGE(D0,'2026-12-01','2026-12-15');
  s.ok('a holiday that NOBODY punched on is not in the "days nobody punched" warning, an ordinary such day is',rD.noPunchDays.indexOf(HOL)<0&&rD.noPunchDays.indexOf(NORMAL)>=0&&rD.byEmp.e1.absent===1&&rD.byEmp.e2.absent===1,J([rD.noPunchDays,rD.byEmp.e1.absent]));
  const D1=mkApp({days:dnn,employees:[e1,emp2],policies:ON});
  s.ok('control: with no holiday listed that same day IS in the warning',(await RANGE(D1,'2026-12-01','2026-12-15')).noPunchDays.indexOf(HOL)>=0);

  s.section('no counter: a late punch on a holiday is not the third late; a missing punch-out on a holiday is not the third missing punch-out');
  const cdays={};
  ['2026-12-01','2026-12-02','2026-12-03','2026-12-04'].forEach(d=>{cdays[d]=dayOf({101:IO('10:00','19:00')});});   // lates on 1, 2, 3 and 4 Dec would be four: use two normal ones only
  const ldays={'2026-12-02':dayOf({101:IO('10:00','19:00')}),'2026-12-03':dayOf({101:IO('10:00','19:00')}),[HOL]:dayOf({101:IO('10:00','19:00')})};
  const L=mkApp({days:ldays,employees:[e1],policies:HON});
  const lr=await RANGE(L,'2026-12-02','2026-12-09');
  const lrow=L.F._computeOneRow(e1,lr.byEmp.e1,HON,PERIOD);
  s.ok('2 late days + a late punch on the holiday = 2 lates, no whole day lost',lr.byEmp.e1.late===2&&lrow.lateAbsentEquivalent===0,J([lr.byEmp.e1.late,lrow.lateAbsentEquivalent]));
  const L0=mkApp({days:ldays,employees:[e1],policies:ON});
  const lr0=await RANGE(L0,'2026-12-02','2026-12-09');
  s.ok('control: with no holiday the same three punches are 3 lates = 1 day',lr0.byEmp.e1.late===3&&L0.F._computeOneRow(e1,lr0.byEmp.e1,ON,PERIOD).lateAbsentEquivalent===1);
  const mdays={'2026-12-02':dayOf({101:IN_ONLY('09:00')}),'2026-12-03':dayOf({101:IN_ONLY('09:00')}),[HOL]:dayOf({101:IN_ONLY('09:00')})};
  const M=mkApp({days:mdays,employees:[e1],policies:Object.assign({},HON,{earlyLeaveDeductFrom:'2026-12-01'})});
  const mr=await RANGE(M,'2026-12-02','2026-12-09');
  const mrow=M.F._computeOneRow(e1,mr.byEmp.e1,Object.assign({},HON,{earlyLeaveDeductFrom:'2026-12-01'}),PERIOD);
  s.ok('2 missing punch-outs + one on the holiday = 2, no day deducted',mr.byEmp.e1.missingOut===2&&mrow.missingOutAbsentEquivalent===0,J([mr.byEmp.e1.missingOut,mrow.missingOutAbsentEquivalent]));
  const M0=mkApp({days:mdays,employees:[e1],policies:Object.assign({},ON,{earlyLeaveDeductFrom:'2026-12-01'})});
  const mr0=await RANGE(M0,'2026-12-02','2026-12-09');
  s.ok('control: with no holiday those are 3 missing punch-outs = 1 day',mr0.byEmp.e1.missingOut===3&&M0.F._computeOneRow(e1,mr0.byEmp.e1,Object.assign({},ON,{earlyLeaveDeductFrom:'2026-12-01'}),PERIOD).missingOutAbsentEquivalent===1);

  s.section('payroll: the row and a saved payslip take nothing for a holiday');
  const arow=A.F._computeOneRow(e1,r.byEmp.e1,HON,PERIOD),arowB=B.F._computeOneRow(e1,rB.byEmp.e1,ON,PERIOD);
  s.ok('e1 (no punch on the holiday): 0 absent days, no absent deduction',arow.effectiveAbsentDays===0&&arow.absentDeduction===0,J([arow.effectiveAbsentDays,arow.absentDeduction]));
  s.ok('control: with no holiday listed the same day costs a day (1000)',arowB.effectiveAbsentDays===1&&arowB.absentDeduction===1000);
  {
    const pay=mkApp({days:dmap,employees:[e1],policies:Object.assign({},HON,{attendanceCountsFrom:'2026-12-01'}),ind:true});
    const sv=await pay.F.pindSaveSlip('e1','2026-12-01',{},{cycle:'fortnightly'});
    s.ok('a saved payslip with attendance counted: 0 absent days and no absent deduction for the holiday',sv.ok&&sv.slip.effectiveAbsentDays===0&&sv.slip.absentDeduction===0,J(sv.ok?[sv.slip.effectiveAbsentDays,sv.slip.absentDeduction]:sv));
    const ctl=mkApp({days:dmap,employees:[e1],policies:Object.assign({},ON,{attendanceCountsFrom:'2026-12-01'}),ind:true});
    const sv2=await ctl.F.pindSaveSlip('e1','2026-12-01',{},{cycle:'fortnightly'});
    s.ok('control: with no holiday the same data takes a day (absent deduction 1000)',sv2.ok&&sv2.slip.absentDeduction===1000,J(sv2.ok?sv2.slip.absentDeduction:sv2));
  }

  s.section('the monthly table and the worker widget');
  {
    await A.F._renderAttendanceMonthly();
    const mh=A.app.el('att-month-wrap').innerHTML;
    s.ok('the monthly table names the month\'s holidays above it, with a glyph and words',/Public holidays this month: 6 Dec 2026 Sunday Test Day; 8 Dec 2026 Test Day/.test(mh)&&/&#9670;/.test(mh),mh.slice(0,160));
    const mA=await A.F._computeMonthlyAttendance('2026-12'),mB=await B.F._computeMonthlyAttendance('2026-12');
    s.ok('  the month counts one absence fewer than the same data with no holiday listed (the 16th and 17th have no punches in this fixture)',mA.byEmp.e1.absent===mB.byEmp.e1.absent-1&&mA.byEmp.e1.absent===2,J([mA.byEmp.e1.absent,mB.byEmp.e1.absent]));
    await B.F._renderAttendanceMonthly();
    s.ok('no holidays in the list: no note on the monthly table',!/Public holidays this month/.test(B.app.el('att-month-wrap').innerHTML));
    const off=mkApp({days:dmap,employees:[e1],policies:Object.assign({},POLICY,{holidays:HOLS})});
    await off.F._renderAttendanceMonthly();
    s.ok('templates off, a list stored: no note and no holiday handling',!/Public holidays this month/.test(off.app.el('att-month-wrap').innerHTML));
    // worker widget (month to date, 17 Dec): working days Dec 1-17 minus Sundays = 15; punch every one except the holiday
    const wd={};['2026-12-01','2026-12-02','2026-12-03','2026-12-04','2026-12-05','2026-12-07','2026-12-09','2026-12-10','2026-12-11','2026-12-12','2026-12-14','2026-12-15','2026-12-16','2026-12-17'].forEach(d=>{wd[d]=dayOf({101:IO('09:00','17:30')});});
    wd[HOL]=dayOf({101:IN_ONLY('11:00')});
    const W=mkApp({days:wd,employees:[e1],policies:HON});
    const ws=await W.F.getMyMonthSummary('101');
    s.ok('the worker widget: a late punch on the holiday is not late, and the days are all present',ws.late===0&&ws.absent===0&&ws.present===15,J(ws));
    const wd2=clone(wd);delete wd2[HOL];
    const W2=mkApp({days:wd2,employees:[e1],policies:HON});
    s.eq('the worker widget: no punch on a holiday is not an absence',(await W2.F.getMyMonthSummary('101')).absent,0);
    const wd3=clone(wd);wd3[HOL]={'101':{}};                                  // a day record that exists but holds no punches
    s.eq('the worker widget: an empty day record on a holiday is not an absence either',(await mkApp({days:wd3,employees:[e1],policies:HON}).F.getMyMonthSummary('101')).absent,0);
    s.eq('control: the same empty record with no holiday listed is an absence',(await mkApp({days:wd3,employees:[e1],policies:ON}).F.getMyMonthSummary('101')).absent,1);
    const W3=mkApp({days:wd2,employees:[e1],policies:ON});
    s.eq('control: with no holiday listed the same day is 1 absence',(await W3.F.getMyMonthSummary('101')).absent,1);
  }

  // ═══════════════ 6. THE DAILY VIEW ═══════════════
  s.section('the daily view: a holiday card and banner, nobody counted absent');
  {
    const dv=(policies,date,dayData)=>{
      const a=mkApp({days:{},employees:[e1,emp2],policies});
      vm.runInContext('dailyAttendanceData='+J(dayData||{}),a.app.ctx);vm.runInContext("attendanceDate='"+date+"'",a.app.ctx);
      a.F._renderAttendanceDailyContent();
      return{a,html:a.app.el('att-grid-wrap').innerHTML,absent:String(a.app.el('att-tot-absent').textContent),inn:String(a.app.el('att-tot-in').textContent),late:String(a.app.el('att-tot-late').textContent)};
    };
    const none=dv(HON,HOL,{});
    s.ok('a holiday with nobody punched: 0 absent, banner naming it, a card for each person saying so',none.absent==='0'&&/Public holiday: Test Day/.test(none.html)&&(none.html.match(/Public holiday: Test Day/g)||[]).length===3,none.absent+' '+(none.html.match(/Public holiday: Test Day/g)||[]).length);
    s.ok('  and nobody is "Not punched"',!/Not punched/.test(none.html));
    const punched=dv(HON,HOL,dayOf({102:IN_ONLY('11:00')}));
    s.ok('a person who punched at 11:00 on the holiday is IN, not late, with the holiday chip on the card; the other is a holiday card',punched.inn==='1'&&punched.late==='0'&&punched.absent==='0'&&!/LATE/.test(punched.html)&&/Public holiday: Test Day/.test(punched.html));
    const ord=dv(HON,NORMAL,{});
    s.ok('an ordinary day: both are absent, no banner',ord.absent==='2'&&!/Public holiday/.test(ord.html)&&/Not punched/.test(ord.html));
    const ordLate=dv(HON,NORMAL,dayOf({102:IN_ONLY('11:00')}));
    s.ok('control: the same 11:00 punch on an ordinary day is LATE',ordLate.late==='1'&&/LATE/.test(ordLate.html));
    const off=dv(Object.assign({},POLICY,{holidays:HOLS}),HOL,{});
    s.ok('templates off with a list stored: absent 2, no banner (nothing changes)',off.absent==='2'&&!/Public holiday/.test(off.html));
    const beforeFrom=dv(Object.assign({},HON,{shiftTemplatesFrom:'2026-12-09'}),HOL,{});
    s.ok('a day before shiftTemplatesFrom: absent 2, no banner',beforeFrom.absent==='2'&&!/Public holiday/.test(beforeFrom.html));
    const hostileName=dv(Object.assign({},ON,{holidays:[{date:HOL,name:'<img src=x onerror=1>'}]}),HOL,{});
    s.ok('a hostile holiday name is escaped on the banner and the cards',!/<img/.test(hostileName.html)&&/&lt;img/.test(hostileName.html));
    // Weekly off: Sunday 2026-12-20 is never absent or late, with templates on or off; Saturday 2026-12-19 still is
    const SUN='2026-12-20',SAT='2026-12-19';
    [['templates on',ON],['templates off',POLICY]].forEach(([lbl,pol])=>{
      const sn=dv(pol,SUN,{});
      s.ok('Sunday, nobody punched ('+lbl+'): 0 absent, 0 late, weekly off banner and cards, no "Not punched"',sn.absent==='0'&&sn.late==='0'&&sn.inn==='0'&&/Weekly off/.test(sn.html)&&(sn.html.match(/Weekly off/g)||[]).length===3&&!/Not punched/.test(sn.html)&&!/Public holiday/.test(sn.html),sn.absent+' '+sn.html.slice(0,200));
      const sp=dv(pol,SUN,dayOf({102:IN_ONLY('11:00')}));
      s.ok('Sunday, one person punched at 11:00 ('+lbl+'): counted IN, not late, nobody absent',sp.inn==='1'&&sp.late==='0'&&sp.absent==='0'&&!/LATE/.test(sp.html),sp.inn+sp.late+sp.absent);
      const st=dv(pol,SAT,{});
      s.ok('Saturday, nobody punched ('+lbl+'): both absent, no weekly off banner',st.absent==='2'&&!/Weekly off/.test(st.html)&&/Not punched/.test(st.html));
    });
    const sunHol=dv(HON,SUNHOL,{});
    s.ok('a holiday that is also a Sunday is shown as the holiday, not the weekly off',sunHol.absent==='0'&&/Public holiday: Sunday Test Day/.test(sunHol.html)&&!/Weekly off/.test(sunHol.html));
  }

  // ═══════════════ 7. OVERTIME ═══════════════
  s.section('work on a holiday: overtime that always needs approval, for the same people as Phase 3');
  const polOT=SH.hshiftPolicy(OT);
  const ot=(emp,date,punches,policy,ended)=>SH.hshiftComputeOt(emp,date,P(punches),policy||polOT,ended);
  const h1=ot(cut,HOL,IO('09:00','13:00'));
  s.ok('Tuesday holiday, 9:00 am to 1:00 pm: 240 minutes, kind holiday, none counts by itself, all of it needs approval',h1.minutes===240&&h1.kind==='holiday'&&h1.autoMinutes===0&&h1.pendingMinutes===240&&h1.needsApproval&&h1.eligible,J(h1));
  s.ok('the same hours on an ordinary Wednesday are NOT overtime (shift is 9 to 7)',ot(cut,NORMAL,IO('09:00','13:00')).minutes===0);
  const h2=ot(cut,HOL,IO('09:00','19:20'));
  // updated 20 Dec 2026: Sunday and holiday OT cap 360 (PR 166): 620 minutes (615 rounded) is now held at the 360 cap; the uncapped 615 is proven with the cap raised
  s.ok('a holiday counts the whole time, not the part after the shift end: 9:00 to 7:20 pm = 620 minutes, held at the 6 hour holiday cap of 360 (a weekday would be nothing)',h2.minutes===360&&h2.kind==='holiday'&&h2.autoMinutes===0,J(h2));
  const h2u=ot(cut,HOL,IO('09:00','19:20'),SH.hshiftPolicy(Object.assign({},OT,{otOffDayCapMinutes:720})));
  s.ok('with the holiday cap raised out of the way the whole 620 minutes, rounded down to 615, is counted',h2u.minutes===615&&h2u.kind==='holiday'&&h2u.autoMinutes===0,J(h2u));
  s.eq('the minutes are rounded DOWN to 15 (9:00 to 10:20 = 80 -> 75)',ot(cut,HOL,IO('09:00','10:20')).minutes,75);
  s.ok('a holiday that is also a Sunday is a holiday (kind holiday, approval)',(()=>{const x=ot(cut,SUNHOL,IO('09:00','13:00'));return x.kind==='holiday'&&x.needsApproval&&x.minutes===240;})());
  s.eq('an IN with no OUT on a holiday pays nothing',ot(cut,HOL,IN_ONLY('09:00')).reason,'no_punch_out');
  s.eq('a holiday that is not over (today) is never judged',ot(cut,HOL,IO('09:00','13:00'),polOT,false).reason,'not_over');
  s.eq('no punch: nothing',ot(cut,HOL,[]).reason,'no_punch');
  s.eq('a piece-rate person gets none on a holiday',ot(EMP('p','P',{payType:'piece'}),HOL,IO('09:00','13:00')).reason,'piece');
  s.eq('a P4 gets none',ot(EMP('g','G',{paygrade:'P4'}),HOL,IO('09:00','13:00')).reason,'grade');
  s.eq('a P4 gets none',ot(EMP('g','G',{paygrade:'P4'}),HOL,IO('09:00','13:00')).reason,'grade');
  s.eq('no grade gets none (and is on the no-grade list)',ot(EMP('n','N',{paygrade:''}),HOL,IO('09:00','13:00')).reason,'no_grade');
  s.ok('a P2 is paid for it',ot(EMP('g','G',{paygrade:'P2'}),HOL,IO('09:00','13:00')).minutes===240);
  s.ok('overtime OFF (or not started): nothing is judged on a holiday',!ot(cut,HOL,IO('09:00','13:00'),SH.hshiftPolicy(HON)).on&&!ot(cut,HOL,IO('09:00','13:00'),SH.hshiftPolicy(Object.assign({},OT,{overtimeFrom:'2027-01-01'}))).on);
  s.ok('templates off: the list is not read, so it is an ordinary Tuesday (no overtime)',ot(cut,HOL,IO('09:00','13:00'),SH.hshiftPolicy(Object.assign({},OT,{shiftTemplatesActive:false}))).minutes===0);
  s.ok('otCountFrom does not change a holiday (the whole time either way)',ot(cut,HOL,IO('09:00','13:00'),SH.hshiftPolicy(Object.assign({},OT,{otCountFrom:'afterThreshold'}))).minutes===240);
  {
    // the range tally and the payslip
    const odays={'2026-12-02':dayOf({101:IO('09:00','17:00')}),[HOL]:dayOf({101:IO('09:00','13:00')})};
    const emps=[e1,EMP('p1','Piece P',{k40UserId:'101',payType:'piece'}),EMP('g3','Grade P4',{k40UserId:'101',paygrade:'P4'}),EMP('ng','No Grade',{k40UserId:'101',paygrade:''})];
    const O=mkApp({days:odays,employees:emps,policies:OT});
    const rr=await RANGE(O,'2026-12-01','2026-12-15');
    s.ok('the range tally has the holiday day as overtime (kind holiday, 240, none auto)',J(rr.byEmp.e1.otDays.map(x=>[x.d,x.m,x.a,x.k]))===J([[HOL,240,0,'holiday']]),J(rr.byEmp.e1.otDays));
    s.ok('  the piece-rate, P4 and no-grade people have none',rr.byEmp.p1.otDays.length===0&&rr.byEmp.g3.otDays.length===0&&rr.byEmp.ng.otDays.length===0);
    s.ok('  presence is unchanged: the holiday punch is a present day',rr.byEmp.e1.present===2,J([rr.byEmp.e1.present,rr.byEmp.e1.absent]));
    // the payslip
    const pay=mkApp({days:odays,employees:[e1],policies:OT,ind:true});
    const r1=await pay.F.pindSaveSlip('e1','2026-12-01',{},{cycle:'fortnightly'});
    s.ok('the draft saves, pays 0 for the holiday and says 240 minutes wait',r1.ok&&r1.slip.overtimePay===0&&r1.slip.overtime.pendingMinutes===240&&r1.slip.overtime.pendingDays===1,J(r1.ok?[r1.slip.overtimePay,r1.slip.overtime&&r1.slip.overtime.pendingMinutes]:r1));
    // approve it for 3 hours (reduced from 4)
    const b=SH.hshiftOtApprovalBuild(e1,HOL,'holiday',240,'approved',180,'mustafa','Manager One',NOW,null);
    s.ok('the approval document builder accepts the holiday kind',!b.error&&b.data.kind==='holiday',J(b));
    pay.db.put('overtime_approvals/'+b.id,b.data);
    const r2=await pay.F.pindSaveSlip('e1','2026-12-01',{},{cycle:'fortnightly',expectedRev:1});
    s.ok('after the approval the payslip pays 180 minutes = 3 x 111.11 = 333',r2.ok&&r2.slip.overtimeMinutes===180&&r2.slip.overtimePay===333&&r2.slip.overtime.pendingMinutes===0,J(r2.ok?[r2.slip.overtimeMinutes,r2.slip.overtimePay]:r2));
    const rej=SH.hshiftOtApprovalBuild(e1,HOL,'holiday',240,'rejected',0,'mustafa','Manager One',NOW,null);
    pay.db.put('overtime_approvals/'+rej.id,rej.data);
    const r3=await pay.F.pindSaveSlip('e1','2026-12-01',{},{cycle:'fortnightly',expectedRev:2});
    s.ok('a rejected holiday pays 0 (no overtime line, gross is the plain fortnight)',r3.ok&&!r3.slip.overtimePay&&r3.slip.grossSalary===13000,J(r3.ok?[r3.slip.overtimePay,r3.slip.grossSalary]:r3));
    // unread approvals
    const un=mkApp({days:odays,employees:[e1],policies:OT,ind:true});
    un.db.fail.getDocs=p=>p==='overtime_approvals'?new Error('read failed'):null;
    const r4=await un.F.pindSaveSlip('e1','2026-12-01',{},{cycle:'fortnightly'});
    s.ok('unread approvals: nothing is paid for the holiday (fail closed)',r4.ok&&r4.slip.overtimePay===0&&r4.slip.overtimeUnread===true,J(r4.ok?[r4.slip.overtimePay,r4.slip.overtimeUnread]:r4));
    // the approval screen words
    const hv=await O.F.hovtRows({byEmp:rr.byEmp},[e1],{});
    s.ok('the approval list carries the holiday day, labelled Holiday work',hv.length===1&&hv[0].x.k==='holiday'&&/Holiday work/.test(O.app.run('HOVT_KIND_TEXT.holiday')));
    s.ok('the overtime card says every day with overtime waits for approval (a holiday too)',/every day with overtime waits for approval/.test(O.F.hovtStatusText(SH.hshiftPolicy(OT)))&&!/by itself/.test(O.F.hovtStatusText(SH.hshiftPolicy(OT))));
  }

  // ═══════════════ 8. THE SWITCH EQUALS THE PHASE 3 CODE ═══════════════
  s.section('switch off (and on before the from date): every field equals the Phase 3 code (tests/fixtures/hrm-pre-holidays.js), even with a list stored');
  const fixture=fs.readFileSync(path.join(__dirname,'fixtures/hrm-pre-holidays.js'),'utf8');
  try{
    let git=null;
    try{git=cp.execSync('git show 81f9621:js/hrm.js',{cwd:ROOT,stdio:['ignore','pipe','ignore'],maxBuffer:1<<26}).toString('utf8');}catch(e){git=null;}
    if(git){
      const ok=['_attLatesPerDay','_computeAttendanceRange','_computeOneRow','getMyMonthSummary'].every(n=>{const m2=new RegExp('^(async )?function '+n+'\\(','m').exec(git);const i=m2.index;const j=git.indexOf('\n}\n',i)+3;return fixture.indexOf(git.slice(i,j).trimEnd())>0;});
      s.ok('the fixture is exactly those four functions in js/hrm.js at 81f9621',ok);
    }else s.ok('(no 81f9621 in this checkout: the fixture is trusted, only its authenticity check is skipped)',true);
  }catch(e){s.ok('fixture check ran: '+e.message,false);}
  const oldSrc=fixture.replace(/\b(_attLatesPerDay|_computeAttendanceRange|_computeOneRow|getMyMonthSummary)\b/g,'_old$1');
  const withOld=o=>{const a=mkApp(o);vm.runInContext(oldSrc,a.app.ctx);return a;};
  const rnd=(function(){let a=4242;return()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296;};})();
  const dayList=['2026-12-01','2026-12-02','2026-12-03','2026-12-04','2026-12-05','2026-12-06','2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-12'];
  const times=['08:50','09:00','09:31','10:05','10:31','11:00'],outs=['12:00','17:00','18:30','18:59','19:00','19:20','21:30'];
  const gdays={};
  dayList.forEach(d=>{const m={};['101','102','103'].forEach(k=>{const x=rnd();if(x<0.2)return;m[k]=x<0.45?IN_ONLY(times[Math.floor(rnd()*6)]):IO(times[Math.floor(rnd()*6)],outs[Math.floor(rnd()*7)]);});gdays[d]=dayOf(m);});
  const gemps=[EMP('a','Employee A',{k40UserId:'101'}),EMP('b','Employee B',{k40UserId:'102',department:'Office',paygrade:'P4'}),EMP('c','Employee C',{k40UserId:'103',department:'Ops',shiftStart:'10:00',paygrade:''})];
  const LIST=[{date:'2026-12-02',name:'Day A'},{date:'2026-12-06',name:'Day B'},{date:'2026-12-08',name:'Day C'},{date:'2026-12-11',name:'Day D'}];
  const offPols=[
    ['templates off, list stored',Object.assign({},POLICY,{holidays:LIST})],
    ['templates off, overtime on, list stored',Object.assign({},POLICY,{holidays:LIST,overtimeActive:true,overtimeFrom:'2026-12-01'})],
    ['templates on but from is after every day',Object.assign({},ON,{holidays:LIST,shiftTemplatesFrom:'2027-01-01'})],
    ['templates on, no list at all',Object.assign({},ON)],
    ['templates on, an empty list',Object.assign({},ON,{holidays:[]})],
    ['templates on, a list that is not a list',Object.assign({},ON,{holidays:'2026-12-02'})]
  ];
  for(const [label,pol] of offPols){
    const a=withOld({days:gdays,employees:gemps,policies:pol});
    const oldR=await a.F._old_computeAttendanceRange('2026-12-01','2026-12-12',{today:'2026-12-17'});
    const newR=await RANGE(a,'2026-12-01','2026-12-12');
    s.ok(label+': the WHOLE range answer (every person, every key) equals the old one',J(oldR)===J(newR));
    const same=gemps.every(e=>J(a.F._old_computeOneRow(e,oldR.byEmp[e._id],pol,MONTHLY))===J(a.F._computeOneRow(e,newR.byEmp[e._id],pol,MONTHLY)));
    s.ok(label+': every field of every payroll row equals the old row',same);
  }
  {
    // the from date inside the range: days before it are exactly the old behaviour; a holiday on or after it applies
    const pol=Object.assign({},ON,{holidays:LIST,shiftTemplatesFrom:'2026-12-09'});
    const a=withOld({days:gdays,employees:gemps,policies:pol});
    const oldR=await a.F._old_computeAttendanceRange('2026-12-01','2026-12-08',{today:'2026-12-17'});
    const newR=await RANGE(a,'2026-12-01','2026-12-08');
    s.ok('from 9 Dec, range 1 to 8 Dec (every holiday before it): equals the old answer',J(oldR)===J(newR));
    const o2=await a.F._old_computeAttendanceRange('2026-12-01','2026-12-12',{today:'2026-12-17'});
    const n2=await RANGE(a,'2026-12-01','2026-12-12');
    s.ok('from 9 Dec, range 1 to 12 Dec: the holiday on 11 Dec changes the answer (it is in force), the earlier ones do not',J(o2)!==J(n2));
    // and the days 1..10 are the same: compare the range up to 10 Dec
    const o3=await a.F._old_computeAttendanceRange('2026-12-01','2026-12-10',{today:'2026-12-17'});
    const n3=await RANGE(a,'2026-12-01','2026-12-10');
    s.ok('from 9 Dec, range 1 to 10 Dec: equals the old answer (no holiday in force in it)',J(o3)===J(n3));
  }
  {
    // the worker widget, month to date (clock = 17 Dec)
    const wd={};['2026-12-01','2026-12-02','2026-12-03','2026-12-04','2026-12-05','2026-12-07','2026-12-09','2026-12-10','2026-12-11','2026-12-14','2026-12-15','2026-12-16','2026-12-17'].forEach(d=>{wd[d]=dayOf({101:IO('09:00','17:30')});});
    wd['2026-12-03']=dayOf({101:IN_ONLY('11:00')});
    for(const [label,pol] of offPols){
      const a=withOld({days:wd,employees:[e1],policies:pol});
      const o=await a.F._oldgetMyMonthSummary('101'),n=await a.F.getMyMonthSummary('101');
      s.ok('worker summary, '+label+': equal to the old one',J(o)===J(n),J([o,n]));
    }
    const on=withOld({days:wd,employees:[e1],policies:Object.assign({},ON,{holidays:[{date:'2026-12-03',name:'Day'},{date:'2026-12-12',name:'Day 2'}]})});
    const o=await on.F._oldgetMyMonthSummary('101'),n=await on.F.getMyMonthSummary('101');
    s.ok('control (not vacuous): with templates on a holiday with no punch is no longer an absence',n.absent===o.absent-1,J([o,n]));
    const nh=await withOld({days:wd,employees:[e1],policies:ON}).F.getMyMonthSummary('101');
    s.ok('  and the 11:00 punch on 3 Dec is late with no holiday listed, not late with it listed',nh.late===1&&n.late===0,J([nh.late,n.late]));
  }

  // ═══════════════ 9. THE POLICY ENGINE CARD ═══════════════
  s.section('Policy Engine: the card, read-only for managers, a logged save in plain words');
  const pg=mkApp({policies:HON,page:'hrm-policy'});
  const html=pg.F.renderPolicyEnginePage();
  s.ok('the page carries the card with the count, each holiday in an editable row and a Save button',/Public holidays \(2\)/.test(html)&&html.indexOf('id="hs-hol-d-0" value="2026-12-06"')>0&&/id="hs-hol-n-0" value="Sunday Test Day"/.test(html)&&html.indexOf('hshiftSaveHolidays()')>0);
  s.ok('it carries two blank rows to type into and an Add button',html.indexOf('id="hs-hol-d-3"')>0&&html.indexOf('hshiftHolidayAdd()')>0);
  s.ok('it says nothing is filled in and why (moon-sighted dates)',/No dates are filled in for you/.test(html)&&/moon/.test(html));
  s.ok('it says what a holiday does',/nobody is marked absent or late, nothing is deducted/.test(html)&&/overtime that needs approval/.test(html));
  s.ok('no em dash anywhere in the card',!/—/.test(html.slice(html.indexOf('id="hs-holidays"'),html.indexOf('id="hs-hol-list"'))));
  const emptyPage=mkApp({policies:ON,page:'hrm-policy'}).F.renderPolicyEnginePage();
  s.ok('with no list stored: "Public holidays (0)" and only blank rows (no real date is in the markup)',/Public holidays \(0\)/.test(emptyPage)&&!/id="hs-hol-d-\d+" value="\d{4}/.test(emptyPage));
  s.ok('with templates off the card says the list is not used yet',/this list is not used yet/.test(mkApp({policies:POLICY,page:'hrm-policy'}).F.renderPolicyEnginePage()));
  const roPage=mkApp({policies:HON,page:'hrm-policy',session:MUSTAFA}).F.renderPolicyEnginePage();
  s.ok('a manager sees the rows but no Save, no Add, no Remove, and the inputs are disabled',/id="hs-hol-d-0" value="2026-12-06" aria-label="Holiday date" disabled/.test(roPage)&&roPage.indexOf('hshiftSaveHolidays()')<0&&roPage.indexOf('hshiftHolidayAdd()')<0&&roPage.indexOf('hshiftHolidayRemove')<0);
  const bad=mkApp({policies:Object.assign({},HON,{holidays:[{date:'2026-12-08',name:'Good'},{date:'nope',name:'Bad'}]}),page:'hrm-policy'}).F.renderPolicyEnginePage();
  s.ok('a bad saved row is named on the card and ignored',/1 saved row was not readable and is ignored: holidays\[1\]/.test(bad)&&/Public holidays \(1\)/.test(bad));
  s.ok('a hostile saved name is escaped in the card',!/<img/.test(mkApp({policies:Object.assign({},ON,{holidays:[{date:'2026-12-08',name:'<img src=x onerror=1>'}]}),page:'hrm-policy'}).F.renderPolicyEnginePage().replace(/&lt;img/g,'')));
  s.ok('without js/hrm-shifts.js the page has no holiday card (the file is not loaded)',!/Public holidays/.test(loadApp({files:['js/hrm.js'],session:OWNER,currentPage:'hrm-policy',globals:{allEmployees:[],allPayslips:[],allLoans:[],allAdvances:[],allIncrementLogs:[],allPolicyChanges:[],hrmPolicies:clone(HON),_icon:()=>'',Date:fixedDate(NOW),console:{log(){},warn(){},error(){}}}}).ctx.renderPolicyEnginePage()));

  // fill the form like an owner and save
  const prompts=[];
  const sv=mkApp({policies:ON,page:'hrm-policy',globals:{prompt:q=>{prompts.push(q);return 'Eid dates confirmed';}}});
  sv.F.renderPolicyEnginePage();
  const setEl=(id,v)=>{const el=sv.app.el(id);el.value=v;return el;};
  const W=()=>sv.app.ctx.window;
  const byCol=c=>sv.db.log.plain.filter(w=>w.path.indexOf(c+'/')===0).map(w=>sv.db.get(w.path)).filter(Boolean);
  setEl('hs-hol-d-0','2026-12-25');setEl('hs-hol-n-0','  Test   Day Two ');
  setEl('hs-hol-d-1','2026-12-08');setEl('hs-hol-n-1','Test Day');
  await W().hshiftSaveHolidays();
  await settle();
  const stored=(sv.db.get('hrm_policies/main')||{}).holidays;
  s.eq('the policy document now holds the list, sorted, names tidied',J(stored),J([{date:'2026-12-08',name:'Test Day'},{date:'2026-12-25',name:'Test Day Two'}]));
  s.ok('the owner was asked for a reason, with a plain sentence',prompts.length===1&&/Public holidays changed: added 8 Dec 2026 Test Day, 25 Dec 2026 Test Day Two/.test(prompts[0]),prompts[0]);
  const logs=byCol('policy_change_log');
  s.ok('one policy_change_log row: key holidays, the old and the new list, the reason',logs.length===1&&logs[0].policyKey==='holidays'&&J(logs[0].oldValue)==='[]'&&logs[0].newValue.length===2&&logs[0].reason==='Eid dates confirmed',J(logs[0]));
  const notes=byCol('hrm_notifications');
  s.ok('the notification is a short sentence in plain words, not a JSON dump',notes.length>=1&&/Public holidays changed: added 8 Dec 2026 Test Day/.test(notes[0].message)&&notes[0].message.indexOf('{')<0&&notes[0].message.indexOf('[')<0,notes[0]&&notes[0].message);
  s.ok('the in-memory policy reads the new list; the day is now a holiday',SH.hshiftHolidayOf(SH.hshiftPolicy(sv.F.hrmPolicies),'2026-12-08')==='Test Day');
  // unchanged
  const before=sv.db.log.plain.length;
  sv.F.renderPolicyEnginePage();
  setEl('hs-hol-d-0','2026-12-08');setEl('hs-hol-n-0','Test Day');setEl('hs-hol-d-1','2026-12-25');setEl('hs-hol-n-1','Test Day Two');setEl('hs-hol-d-2','');setEl('hs-hol-n-2','');
  await W().hshiftSaveHolidays();
  s.ok('saving with no change says so and writes nothing',sv.db.log.plain.length===before&&prompts.length===1);
  // refusals write nothing
  const refuse=async(label,rows)=>{
    sv.F.renderPolicyEnginePage();
    for(let i=0;i<5;i++){setEl('hs-hol-d-'+i,'');setEl('hs-hol-n-'+i,'');}
    rows.forEach((r,i)=>{setEl('hs-hol-d-'+i,r[0]);setEl('hs-hol-n-'+i,r[1]);});
    const n0=sv.db.log.plain.length,p0=prompts.length;
    await W().hshiftSaveHolidays();
    s.ok(label+': refused, nothing written, no reason asked',sv.db.log.plain.length===n0&&prompts.length===p0,J(sv.toasts.slice(-1)));
  };
  await refuse('a date that does not exist',[['2026-02-30','X']]);
  await refuse('a name with no date',[['','Orphan']]);
  await refuse('a date with no name',[['2026-12-30','']]);
  await refuse('the same day twice',[['2026-12-30','A'],['2026-12-30','B']]);
  await refuse('a name of 61 characters',[['2026-12-30','x'.repeat(61)]]);
  // remove one and add one
  sv.F.renderPolicyEnginePage();
  setEl('hs-hol-d-0','2026-12-08');setEl('hs-hol-n-0','Test Day');setEl('hs-hol-d-1','2026-12-25');setEl('hs-hol-n-1','Test Day Two');
  W().hshiftHolidayRemove(0);
  setEl('hs-hol-d-2','2027-01-01');setEl('hs-hol-n-2','New Year Test');
  s.ok('Remove empties the row',sv.app.el('hs-hol-d-0').value===''&&sv.app.el('hs-hol-n-0').value==='');
  await W().hshiftSaveHolidays();
  await settle();
  s.eq('the removed holiday is gone, the added one is there',J((sv.db.get('hrm_policies/main')||{}).holidays),J([{date:'2026-12-25',name:'Test Day Two'},{date:'2027-01-01',name:'New Year Test'}]));
  s.ok('the second log row says removed and added',/added 1 Jan 2027 New Year Test; removed 8 Dec 2026 Test Day/.test(prompts[prompts.length-1]),prompts[prompts.length-1]);
  // emptying the list is a valid, logged save
  sv.F.renderPolicyEnginePage();
  for(let i=0;i<5;i++){setEl('hs-hol-d-'+i,'');setEl('hs-hol-n-'+i,'');}
  await W().hshiftSaveHolidays();
  await settle();
  s.ok('clearing every row saves an empty list',J((sv.db.get('hrm_policies/main')||{}).holidays)==='[]');
  // a manager cannot save or remove
  const mgAsked=[];
  const mg=mkApp({policies:HON,page:'hrm-policy',session:MUSTAFA,globals:{prompt:q=>{mgAsked.push(q);return 'why';}}});
  mg.F.renderPolicyEnginePage();
  mg.app.el('hs-hol-d-0').value='2026-12-30';mg.app.el('hs-hol-n-0').value='Typed By A Manager';mg.app.el('hs-hol-d-1').value='2026-12-08';
  await mg.app.ctx.window.hshiftSaveHolidays();
  await settle();
  mg.app.ctx.window.hshiftHolidayRemove(1);
  s.ok('a manager cannot save (owners only): never asked for a reason, told so, nothing written, the stored list is unchanged',mgAsked.length===0&&mg.toasts.some(t=>/Owners only/.test(t.msg||t))&&mg.db.log.plain.length===0&&J(SH.hshiftPolicy(mg.F.hrmPolicies).holidays.map(h=>h.date))===J([SUNHOL,HOL])&&mg.app.el('hs-hol-d-1').value==='2026-12-08',J([mg.db.log.plain.length,SH.hshiftPolicy(mg.F.hrmPolicies).holidays,mg.app.el('hs-hol-d-1').value]));
  // a save that fails at the database says so and keeps the in-memory list
  const fl=mkApp({policies:ON,page:'hrm-policy',globals:{prompt:()=>'why',updateDoc:async()=>{throw new Error('boom');}}});
  fl.F.renderPolicyEnginePage();
  fl.app.el('hs-hol-d-0').value='2026-12-08';fl.app.el('hs-hol-n-0').value='Test Day';
  await fl.app.ctx.window.hshiftSaveHolidays();
  await settle();
  s.ok('a failed write is reported and the loaded list is unchanged',fl.toasts.some(t=>/Save failed/.test(t.msg||t))&&SH.hshiftPolicy(fl.F.hrmPolicies).holidays.length===0);

  // ═══════════════ 9b. EXPECTED DATES (30 Dec 2026) ═══════════════
  s.section('expected dates: saved before the moon is sighted, counted as a holiday, confirmed or moved later');
  {
    const X=(date,name,status)=>status?{date,name,status}:{date,name};
    const MOON=[X('2026-12-14','Moon Day','expected'),X('2026-12-15','Moon Day','expected')];
    const list=pol=>SH.hshiftPolicy(pol).holidays;
    s.eq('a row keeps its mark; a mark this app does not know is dropped; no mark is confirmed',J(list({holidays:[X('2026-12-08','A'),X('2026-12-09','B','expected'),X('2026-12-10','C','odd')]}).map(h=>h.status||'')),J(['','expected','']));
    s.eq('days next to each other with one name are one holiday',J(SH.hshiftHolidayGroups(list({holidays:MOON}))),J([{name:'Moon Day',date:'2026-12-14',days:2,status:'expected'}]));
    s.eq('attendance treats an expected day as a holiday and says it is expected',SH.hshiftHolidayOf(SH.hshiftPolicy(Object.assign({},ON,{holidays:MOON})),'2026-12-15'),'Moon Day (expected)');
    s.eq('the reminder: not 6 days before, from 5 days before, and still there after the day has passed',J(['2026-12-08','2026-12-09','2026-12-15','2027-02-01'].map(d=>SH.hshiftHolidaysDue(MOON,d).length)),'[0,1,1,1]');
    s.eq('nothing is due once confirmed, or for a row from before the mark',J([MOON.map(h=>X(h.date,h.name,'confirmed')),MOON.map(h=>X(h.date,h.name))].map(l=>SH.hshiftHolidaysDue(l,'2026-12-15').length)),'[0,0]');

    // the form keeps the mark, saves an expected date and tells nobody; the workers' copy is written with it
    const why=[];
    const fm=mkApp({policies:Object.assign({},ON,{holidays:MOON}),page:'hrm-policy',globals:{prompt:q=>{why.push(q);return 'Dates for the year';}}});
    const fh=fm.F.renderPolicyEnginePage();
    s.ok('the card has the Expected or Confirmed choice, set to what is stored',/id="hs-hol-s-0"[\s\S]{0,200}value="expected" selected/.test(fh),fh.slice(fh.indexOf('hs-hol-s-0')-20,fh.indexOf('hs-hol-s-0')+260));
    const put=(id,v)=>{fm.app.el(id).value=v;};
    const fill=rows=>{for(let i=0;i<6;i++){const r=rows[i]||{date:'',name:'',status:''};put('hs-hol-d-'+i,r.date);put('hs-hol-n-'+i,r.name);put('hs-hol-s-'+i,r.status||'');}};
    const notes=()=>fm.db.log.plain.filter(w=>w.path.indexOf('hrm_notifications/')===0).map(w=>fm.db.get(w.path)).filter(Boolean);
    const three=MOON.concat([X('2026-12-28','Other Moon Day','expected')]);
    fill(three);await fm.app.ctx.window.hshiftSaveHolidays();await settle();
    s.eq('an expected date saves',J(fm.db.get('hrm_policies/main').holidays),J(three));
    s.eq('...the copy workers read carries the mark too',J((fm.db.get('hrm_public/holidays')||{}).holidays),J(three));
    s.eq('...and nobody gets a notice for it',notes().length,0);
    s.eq('...but the change log has it',fm.db.log.plain.filter(w=>w.path.indexOf('policy_change_log/')===0).length,1);
    fill(MOON.map(h=>X(h.date,h.name,'confirmed')).concat([three[2]]));await fm.app.ctx.window.hshiftSaveHolidays();await settle();
    s.ok('confirming it tells everyone, in plain words',notes().length>=1&&/Moon Day confirmed, 14 Dec 2026 to 15 Dec 2026/.test(notes()[0].message),J(notes()));

    // a day that moves over the end of a pay period: a payslip on each side
    const days={};for(let d=1;d<=31;d++){const k='2026-12-'+String(d).padStart(2,'0');if(new Date(k+'T00:00:00Z').getUTCDay()===0)continue;days[k]=dayOf(d===15||d===16?{102:IO('09:00','17:00')}:{101:IO('09:00','17:00'),102:IO('09:00','17:00')});}

    const at=hol=>mkApp({days,employees:[e1,emp2],policies:Object.assign({},ON,{attendanceCountsFrom:'2026-12-01',holidays:hol}),ind:true,now:Date.UTC(2027,0,5,8,0,0)});
    const slip=async(a,from,opts)=>a.F.pindSaveSlip('e1',from,{},Object.assign({cycle:'fortnightly'},opts||{}));
    const both=async(a,opts)=>[await slip(a,'2026-12-01',opts),await slip(a,'2026-12-16',opts)];
    const cut=r=>J(r.map(q=>q.ok?q.slip.absentDeduction:q.code));
    // Employee A did not come on the 15th or the 16th; Employee B did, so the machine was working
    s.eq('expected on the 15th: the first half takes nothing, the second half takes the 16th',cut(await both(at([X('2026-12-15','Moon Day','expected')]))),'[0,1000]');
    s.eq('moved to the 16th: the first half takes the 15th, the second half takes nothing',cut(await both(at([X('2026-12-16','Moon Day','expected')]))),'[1000,0]');
    const on15=at([X('2026-12-15','Moon Day','expected')]),r15=await both(on15,{approve:true});
    s.eq('approving: only the payslip of the period that holds the expected day is stopped',J(r15.map(q=>q.ok?'ok':q.code)),J(['holiday-expected','ok']));
    s.ok('...and it says which holiday and date',/Moon Day/.test(r15[0].error||r15[0].message||'')&&/15 Dec 2026/.test(r15[0].error||r15[0].message||''),J(r15[0]));
    s.eq('...and nothing was written for it',on15.db.get('payslips/fortnightly_2026-12-01_e1')===undefined||on15.db.get('payslips/fortnightly_2026-12-01_e1')===null,true);
    s.eq('after the move it is the other payslip that waits',J((await both(at([X('2026-12-16','Moon Day','expected')]),{approve:true})).map(q=>q.ok?'ok':q.code)),J(['ok','holiday-expected']));
    s.eq('confirmed: both can be approved, with the day off on the right side',cut(await both(at([X('2026-12-16','Moon Day','confirmed')]),{approve:true})),'[1000,0]');
    s.eq('a holiday saved before the mark existed holds nothing',J((await both(at([X('2026-12-15','Moon Day')]),{approve:true})).map(q=>q.ok)),'[true,true]');
    // a stored draft approved directly is held as well, and a draft can always be saved
    const st=at([X('2026-12-15','Moon Day','expected')]),dr=await slip(st,'2026-12-01');
    s.eq('a draft can be saved while the date is expected; approving the stored draft is held too',J([dr.ok,(await st.F.pindApprove(dr.id||(dr.slip&&dr.slip._id),{})).code]),J([true,'holiday-expected']));
  }

  // ═══════════════ 10. SOURCE RULES ═══════════════
  s.section('source: the wiring and the rules');
  const shsrc=fs.readFileSync(path.join(ROOT,'js/hrm-shifts.js'),'utf8');
  const hsrc=fs.readFileSync(path.join(ROOT,'js/hrm.js'),'utf8');
  s.ok('every top-level name in hrm-shifts.js is still hshift / HSHIFT / _hshift (plus resolveShift)',(()=>{
    const names=[];const re=/^(?:async\s+)?(?:function|const|let|var)\s+([A-Za-z0-9_$]+)/gm;let m3;while((m3=re.exec(shsrc)))names.push(m3[1]);
    return names.filter(n=>!/^(_?hshift|_?HSHIFT)/.test(n)&&n!=='resolveShift').length===0;})());
  s.ok('the pure half of hrm-shifts.js still never reads the clock',!/Date\.now\(|new Date\(\)/.test(shsrc.slice(0,shsrc.indexOf('(browser only)'))));
  s.ok('js/hrm.js reads holidays only through the helpers, behind typeof (so it runs without js/hrm-shifts.js)',/typeof hshiftHolidayName==='function'/.test(hsrc)&&/typeof hshiftHolidayOf==='function'/.test(hsrc));
  s.ok('no real holiday date or Pakistani holiday name is seeded in the code',!/\b(Eid|Independence|Pakistan Day|Quaid|Ashura|Muharram|Iqbal|Labour Day)\b/i.test(shsrc));
  s.ok('the new staff-visible strings use no em dash',(()=>{const added=['Public holiday','Public holidays this month','No dates are filled in','nobody is marked absent or late'];return added.every(k=>{const i=shsrc.indexOf(k);const line=shsrc.slice(i,shsrc.indexOf('\n',i));return !/—/.test(line);});})());
  const rules=fs.readFileSync(path.join(ROOT,'firestore.rules'),'utf8');
  s.ok('overtime_approvals already allows the holiday kind (no rules change was needed)',/overtime_approvals/.test(rules)&&/'holiday'/.test(rules.slice(rules.indexOf('overtime_approvals'))));
  s.ok('hrm_policies is still owner-write, so the list needs no rule',/match \/hrm_policies\/\{doc\}[\s\S]{0,400}allow update: if isOwner\(\)/.test(rules));
  return s;
};
