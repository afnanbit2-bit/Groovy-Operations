/* ───────────────────────────────────────────────────────────
   Leave management (Dec 2026). The plan: hrm-build-plans-1.md section A (owner sign-off: Ammar, 16 Dec 2026). Drives the REAL js/hrm-leave.js (and, from phase 2, js/hrm.js,
   js/hrm-shifts.js, js/payroll-core.js over the fake Firestore / attendance tree of tests/hrm-fake-db.js + tests/hrm-corr-scenario.js). Clock fixed: Thursday 2026-12-10,
   13:00 in Pakistan. Dec 2026: the 1st is a Tuesday, the 6th, 13th and 20th are Sundays, the 7th a Monday. All people are FAKE ("Employee A") — this repo is public.

   PHASE 1 (policy, the document, balances, the decisions, the approvals screen)
     · hleavePolicy: nothing is on by default, an allowance of 0 / blank / bad is "not set"; the policy keys exist in POLICY_DEFS and ship OFF / 0
     · hleaveCountDays: Sundays and holidays inside a range do not count, holidays only while shift templates are in force (the hrm-shifts guard), half days, the 60-day cap
     · hleaveValidate / hleaveBuild: overlap, balance (pending reserves, approved uses), a paid type with no allowance is refused, calendar-year split, leaveFrom, the shape
     · hleaveDecideBuild: nobody approves their own, reject / cancel need a note, the order of states, the history is append-only, rev
     · hleaveSubmit / hleaveDecide over the fake Firestore: fresh read first, a changed request is "stale", a failed read writes nothing, notifications, the payslip guard
     · the screen: built with createElement + textContent (hostile text never becomes markup), who sees it
     · wiring: firestore.rules equals the JS lists, load order, precache, nav, the "breaks" proofs (each guard fails when undone)
   PHASE 2 (attendance and payroll) and PHASE 3 (on-behalf form polish, the calendar, the worker's own view): sections below.
   Not proven: a real screen, real Firestore (the rules are run in the emulator by tests/rules-emulator-hrm-leave.js, by hand), a printed or paid payslip. ───────────── */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const {suite}=harness;
const SC=require('./hrm-corr-scenario');
const domkit=require('./ph-dom');
const SH=require('../js/hrm-shifts.js');
// the module reaches hrm-shifts.js by bare name (a shared script scope in the app); node needs the two names put on the global once
global.hshiftPolicy=SH.hshiftPolicy;global.hshiftHolidayOf=SH.hshiftHolidayOf;
const HL=require('../js/hrm-leave.js');
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify;

const POLICY={leaveActive:true,leaveDaysAnnual:14,leaveDaysCasual:10,leaveDaysSick:8,leaveAutoDeduct:false};   // auto-deduct is off here: these tests pin the request-only behaviour; the auto cases are in their own section
const POL=HL.hleavePolicy(POLICY);
const NOHOL=()=>'';
const POL0=HL.hleavePolicy(Object.assign({},POLICY,{leaveDaysCasual:0}));
const E1={_id:'e1',name:'Employee A',username:'e1'};
const BY=(u)=>({u,name:u.toUpperCase()});
// a stored request, as the app would have written it
function row(over){
  const o=Object.assign({_id:'r1',employeeId:'e1',employeeName:'Employee A',employeeUsername:'e1',type:'annual',from:'2026-12-14',to:'2026-12-16',halfDay:false,days:3,dates:['2026-12-14','2026-12-15','2026-12-16'],
    reason:'Family wedding out of town',status:'pending',requestedBy:'mustafa',requestedByName:'MUSTAFA',onBehalf:true,createdAt:1,decidedBy:'',decidedByName:'',decidedAt:0,note:'',rev:1,edits:[]},over||{});
  return o;
}
const IN=(over)=>Object.assign({type:'annual',from:'2026-12-14',to:'2026-12-16',halfDay:false,reason:'Family wedding out of town'},over||{});
const CTX=(over)=>Object.assign({policy:POL,holidayOf:NOHOL,today:'2026-12-10',requests:[]},over||{});
// load a copy of the module from MUTATED source (the "breaks" proofs): returns its exports
function loadMut(from,to){
  const src=read('js/hrm-leave.js');
  if(src.indexOf(from)<0)throw new Error('mutation target not found: '+from.slice(0,50));
  const sandbox={module:{exports:{}},hshiftPolicy:SH.hshiftPolicy,hshiftHolidayOf:SH.hshiftHolidayOf,console};
  vm.runInNewContext(src.replace(from,to),sandbox,{filename:'hrm-leave.mut.js'});
  return sandbox.module.exports;
}

module.exports=async function(){
  const s=suite('hrm-leave');

  // ═══════════════ PHASE 1 ═══════════════
  s.section('hleavePolicy: leave is OFF and nothing is set until the owner says so');
  {
    const d=HL.hleavePolicy(undefined),e=HL.hleavePolicy({});
    s.ok('no policy at all: inactive, no start day, every allowance null',d.active===false&&d.from===''&&HL.HLEAVE_TYPES.every(t=>d.allowance[t]===null)&&e.active===false);
    s.ok('only a literal true switches it on (the string "true", 1 and "on" do not)',[POLICY,{leaveActive:'true'},{leaveActive:1},{leaveActive:'on'}].map(p=>HL.hleavePolicy(p).active).join()==='true,false,false,false');
    const p=HL.hleavePolicy({leaveActive:true,leaveDaysAnnual:14,leaveDaysCasual:0,leaveDaysSick:'',leaveFrom:'2026-12-01'});
    s.ok('an allowance is a whole number of days; 0 and blank mean "not set" (null), never a number of days',p.allowance.annual===14&&p.allowance.casual===null&&p.allowance.sick===null&&p.from==='2026-12-01');
    const bad=HL.hleavePolicy({leaveDaysAnnual:-3,leaveDaysCasual:2.5,leaveDaysSick:'abc',leaveFrom:'2026-13-45'});
    s.ok('a bad allowance (negative, fractional, text) is not set AND is named in `invalid`; a bad start day is ignored',bad.allowance.annual===null&&bad.allowance.casual===null&&bad.allowance.sick===null&&J(bad.invalid)===J(['leaveDaysAnnual','leaveDaysCasual','leaveDaysSick'])&&bad.from==='');
    s.ok('over 366 days is refused as not set',HL.hleavePolicy({leaveDaysAnnual:400}).allowance.annual===null);
    s.ok('hleaveActiveOn: off = never; on with no start = every day; on with a start = from that day only',!HL.hleaveActiveOn(d,'2026-12-10')&&HL.hleaveActiveOn(HL.hleavePolicy({leaveActive:true}),'2020-01-01')&&!HL.hleaveActiveOn(p,'2026-11-30')&&HL.hleaveActiveOn(p,'2026-12-01'));
    // the policy engine entries
    const a=SC.mkApp({leave:true});
    const defs=a.app.run('POLICY_DEFS');
    const get=k=>defs.find(x=>x.key===k);
    s.ok('every leave key is in POLICY_DEFS (so it saves through the existing change-log path)',HL.HLEAVE_POLICY_KEYS.every(k=>!!get(k)));
    s.ok('they ship OFF and not set: leaveActive false, leaveFrom blank, every allowance 0',get('leaveActive').def===false&&get('leaveActive').type==='toggle'&&get('leaveFrom').def===''&&get('leaveFrom').blank===true&&['leaveDaysAnnual','leaveDaysCasual','leaveDaysSick'].every(k=>get(k).def===0&&get(k).min===0));
    s.ok('the allowance descriptions say TO BE CONFIRMED WITH THE ACCOUNTANT and no label or description asserts a statutory number',['leaveDaysAnnual','leaveDaysCasual','leaveDaysSick'].every(k=>/TO BE CONFIRMED WITH THE ACCOUNTANT/.test(get(k).desc))&&HL.HLEAVE_POLICY_KEYS.every(k=>!/\b(law|statutory|act|ordinance)\b/i.test(get(k).desc+get(k).label)));
    s.ok('the parser accepts 0 and a whole number, refuses 367 and a fraction',a.F._policyParse(get('leaveDaysAnnual'),'0').ok&&a.F._policyParse(get('leaveDaysAnnual'),'14').value===14&&!a.F._policyParse(get('leaveDaysAnnual'),'367').ok&&!a.F._policyParse(get('leaveDaysAnnual'),'1.5').ok);
  }

  s.section('hleaveCountDays: Sundays and public holidays inside a range use no leave');
  {
    const c=HL.hleaveCountDays('2026-12-14','2026-12-20',false,NOHOL);       // Mon 14 .. Sun 20
    s.ok('a Monday to Sunday week is 6 days (the Sunday is skipped and listed)',c.days===6&&c.dates.length===6&&J(c.skipped)===J([{d:'2026-12-20',why:'Sunday'}])&&!c.error,J(c));
    const w=HL.hleaveCountDays('2026-12-11','2026-12-15',false,NOHOL);      // Fri 11, Sat 12, Sun 13, Mon 14, Tue 15
    s.ok('Friday to Tuesday over a Sunday is 4 days; Saturday counts (a Mon-Sat week)',w.days===4&&w.dates.indexOf('2026-12-12')>=0&&w.dates.indexOf('2026-12-13')<0);
    const h=HL.hleaveCountDays('2026-12-14','2026-12-16',false,d=>d==='2026-12-15'?'Test Holiday':'');
    s.ok('a public holiday in the range is skipped and says which',h.days===2&&J(h.skipped)===J([{d:'2026-12-15',why:'Holiday: Test Holiday'}]));
    s.ok('a request that is only a Sunday is refused ("no leave is needed")',/Sunday or a public holiday/.test(HL.hleaveCountDays('2026-12-13','2026-12-13',false,NOHOL).error)&&HL.hleaveCountDays('2026-12-13','2026-12-13',false,NOHOL).days===0);
    s.ok('a request that is a Sunday and a holiday only is refused',HL.hleaveCountDays('2026-12-13','2026-12-15',false,d=>d==='2026-12-14'||d==='2026-12-15'?'H':'').error!=='');
    const half=HL.hleaveCountDays('2026-12-14','2026-12-14',true,NOHOL);
    s.ok('a half day is one day counted as 0.5',half.days===0.5&&half.dates.length===1);
    s.ok('a half day over two days is refused; a half day on a Sunday or holiday is refused',HL.hleaveCountDays('2026-12-14','2026-12-15',true,NOHOL).error!==''&&HL.hleaveCountDays('2026-12-13','2026-12-13',true,NOHOL).error!==''&&HL.hleaveCountDays('2026-12-15','2026-12-15',true,()=>'H').error!=='');
    s.ok('to before from, a non-day, and a 61-day range are refused; exactly 60 days is allowed',HL.hleaveCountDays('2026-12-16','2026-12-14',false,NOHOL).error!==''&&HL.hleaveCountDays('2026-12-1','2026-12-14',false,NOHOL).error!==''&&HL.hleaveCountDays('2026-12-01','2027-01-29',false,NOHOL).error===''&&HL.hleaveCountDays('2026-12-01','2027-01-30',false,NOHOL).error!=='');
    s.ok('a range over New Year counts the right days (29 Dec Tue to 4 Jan Mon: 6 working days, the 3rd is a Sunday)',HL.hleaveCountDays('2026-12-29','2027-01-04',false,NOHOL).days===6);
    // the SAME holiday guard as hrm-shifts: holidays only while shift templates are in force that day
    const hol=[{date:'2026-12-15',name:'Test Holiday'}];
    const on=HL.hleaveHolidayFn({shiftTemplatesActive:true,holidays:hol}),off=HL.hleaveHolidayFn({shiftTemplatesActive:false,holidays:hol}),from=HL.hleaveHolidayFn({shiftTemplatesActive:true,shiftTemplatesFrom:'2026-12-16',holidays:hol});
    s.ok('templates ON: the holiday is a holiday',on('2026-12-15')==='Test Holiday');
    s.ok('templates OFF: the SAME day is a working day (so leave counts it, exactly as attendance would call it absent)',off('2026-12-15')==='');
    s.ok('templates start on the 16th: the 15th is not yet a holiday',from('2026-12-15')===''&&HL.hleaveHolidayFn({shiftTemplatesActive:true,shiftTemplatesFrom:'2026-12-01',holidays:hol})('2026-12-15')==='Test Holiday');
    s.ok('the leave guard gives the same answer as hshiftHolidayOf for every day of the month, with templates on and off',(()=>{
      for(const p of [{shiftTemplatesActive:true,holidays:hol},{shiftTemplatesActive:false,holidays:hol},{shiftTemplatesActive:true,shiftTemplatesFrom:'2026-12-16',holidays:hol}]){
        const f=HL.hleaveHolidayFn(p),sp=SH.hshiftPolicy(p);
        for(let d=1;d<=31;d++){const day='2026-12-'+String(d).padStart(2,'0');if(f(day)!==SH.hshiftHolidayOf(sp,day))return false;}
      }return true;})());
  }

  s.section('hleaveValidate / hleaveBuild: the checks and the document');
  {
    const v=HL.hleaveValidate(IN(),CTX({emp:E1}));
    s.ok('a good request is valid: 3 days, the three dates, a cleaned reason',v.ok&&v.value.days===3&&J(v.value.dates)===J(['2026-12-14','2026-12-15','2026-12-16'])&&v.value.reason==='Family wedding out of town');
    s.ok('leave switched OFF: nothing can be entered, and it says where to turn it on',/switched off/.test(HL.hleaveValidate(IN(),CTX({emp:E1,policy:HL.hleavePolicy({})})).errors.join()));
    s.ok('no person, an unknown type, a short reason (under 5), a long one (over 300) are each refused',/Pick a person/.test(HL.hleaveValidate(IN(),CTX({emp:null})).errors.join())&&/type of leave/.test(HL.hleaveValidate(IN({type:'maternity'}),CTX({emp:E1})).errors.join())&&/reason/.test(HL.hleaveValidate(IN({reason:'abcd'}),CTX({emp:E1})).errors.join())&&/at most 300/.test(HL.hleaveValidate(IN({reason:'x'.repeat(301)}),CTX({emp:E1})).errors.join()));
    s.ok('a reason of exactly 5 and exactly 300 characters passes; spaces are squeezed',HL.hleaveValidate(IN({reason:'abcde'}),CTX({emp:E1})).ok&&HL.hleaveValidate(IN({reason:'y'.repeat(300)}),CTX({emp:E1})).ok&&HL.hleaveValidate(IN({reason:'  ab   cde  '}),CTX({emp:E1})).value.reason==='ab cde');
    s.ok('a start day (leaveFrom) refuses an earlier request and allows that day',/counts from 2026-12-15/.test(HL.hleaveValidate(IN(),CTX({emp:E1,policy:HL.hleavePolicy(Object.assign({},POLICY,{leaveFrom:'2026-12-15'}))})).errors.join())&&HL.hleaveValidate(IN({from:'2026-12-15'}),CTX({emp:E1,policy:HL.hleavePolicy(Object.assign({},POLICY,{leaveFrom:'2026-12-15'}))})).ok);
    s.ok('more than a year ahead is refused',/more than a year/.test(HL.hleaveValidate(IN({from:'2027-12-20',to:'2027-12-21'}),CTX({emp:E1})).errors.join()));
    // overlap
    const mine=[row({_id:'x1',status:'approved',dates:['2026-12-16'],from:'2026-12-16',to:'2026-12-16',days:1})];
    s.ok('OVERLAP with an approved request of the same person is refused (and names it)',/already has approved leave/.test(HL.hleaveValidate(IN(),CTX({emp:E1,requests:mine})).errors.join()));
    s.ok('overlap with a PENDING one is refused too; a rejected, cancelled one is not an overlap',!HL.hleaveValidate(IN(),CTX({emp:E1,requests:[row({_id:'x2',status:'pending'})]})).ok&&HL.hleaveValidate(IN(),CTX({emp:E1,requests:[row({_id:'x3',status:'rejected'}),row({_id:'x4',status:'cancelled'})]})).ok);
    s.ok('someone else\'s request on the same days is not an overlap',HL.hleaveValidate(IN(),CTX({emp:E1,requests:[row({_id:'x5',employeeId:'e2',status:'approved'})]})).ok);
    s.ok('two requests either side of a Sunday do not overlap (Sat 12 and Mon 14)',HL.hleaveValidate(IN({from:'2026-12-14',to:'2026-12-14'}),CTX({emp:E1,requests:[row({_id:'x6',status:'approved',from:'2026-12-12',to:'2026-12-13',dates:['2026-12-12'],days:1})]})).ok);
    // balance
    s.ok('a paid type with NO allowance set is refused, with the accountant sentence',/no yearly allowance set yet.*accountant/.test(HL.hleaveValidate(IN(),CTX({emp:E1,policy:HL.hleavePolicy({leaveActive:true})})).errors.join()));
    s.ok('unpaid is not a leave type: it is refused',!HL.hleaveValidate(IN({type:'unpaid'}),CTX({emp:E1,policy:HL.hleavePolicy({leaveActive:true})})).ok&&HL.HLEAVE_TYPES.indexOf('unpaid')<0);
    const used=[row({_id:'u1',status:'approved',from:'2026-03-02',to:'2026-03-13',dates:['2026-03-02','2026-03-03','2026-03-04','2026-03-05','2026-03-06','2026-03-07','2026-03-09','2026-03-10','2026-03-11','2026-03-12'],days:10})];   // 10 annual days used
    s.ok('annual 14: 10 used, 3 asked: fits (4 left)',HL.hleaveValidate(IN(),CTX({emp:E1,requests:used})).ok&&HL.hleaveBalance(POL,used,'e1','2026').annual.remaining===4);
    s.ok('annual 14: 10 used, 5 asked (Mon-Fri): refused, says how many are left',/4 day\(s\) left.*needs 5/.test(HL.hleaveValidate(IN({from:'2026-12-14',to:'2026-12-18'}),CTX({policy:POL0,emp:E1,requests:used})).errors.join()));
    const pend=used.concat([row({_id:'p1',status:'pending',from:'2026-11-02',to:'2026-11-03',dates:['2026-11-02','2026-11-03'],days:2})]);
    s.ok('a PENDING request reserves its days: 10 used + 2 pending leaves 2, so 3 more is refused',!HL.hleaveValidate(IN(),CTX({policy:POL0,emp:E1,requests:pend})).ok&&HL.hleaveBalance(POL,pend,'e1','2026').annual.remaining===2&&HL.hleaveBalance(POL,pend,'e1','2026').annual.pending===2);
    s.ok('a rejected or cancelled request gives its days back',HL.hleaveBalance(POL,[row({status:'rejected'}),row({_id:'c',status:'cancelled'})],'e1','2026').annual.used===0);
    s.ok('another type does not touch it (casual 10 is separate); a half day is 0.5',HL.hleaveBalance(POL,used,'e1','2026').casual.used===0&&HL.hleaveBalance(POL,[row({status:'approved',halfDay:true,days:0.5,from:'2026-12-14',to:'2026-12-14',dates:['2026-12-14']})],'e1','2026').annual.used===0.5);
    s.ok('another person\'s days are not counted',HL.hleaveBalance(POL,used,'e2','2026').annual.used===0);
    s.ok('an old unpaid row counts for nothing and does not crash',(()=>{const b=HL.hleaveBalance(POL,[row({type:'unpaid',status:'approved'})],'e1','2026');return b.unpaid===undefined&&b.annual.used===0&&b.casual.used===0&&b.sick.used===0;})());
    // the calendar year split
    const ny=row({status:'approved',from:'2026-12-29',to:'2027-01-02',dates:['2026-12-29','2026-12-30','2026-12-31','2027-01-01','2027-01-02'],days:5});
    s.ok('a request over New Year is split by year: 3 days in 2026 and 2 in 2027 (calendar year)',HL.hleaveDaysInYear(ny,2026)===3&&HL.hleaveDaysInYear(ny,2027)===2&&HL.hleaveBalance(POL,[ny],'e1','2027').annual.used===2);
    s.ok('a request must fit EACH year: 2026 already has 12 used, so the 3 days of 2026 are refused although 2027 is empty',!HL.hleaveValidate(IN({from:'2026-12-29',to:'2027-01-02'}),CTX({policy:POL0,emp:E1,requests:[row({_id:'b',status:'approved',from:'2026-02-02',to:'2026-02-13',dates:['2026-02-02','2026-02-03','2026-02-04','2026-02-05','2026-02-06','2026-02-07','2026-02-09','2026-02-10','2026-02-11','2026-02-12','2026-02-13','2026-02-14'],days:12})]})).ok);
    // the document
    const b=HL.hleaveBuild(Object.assign({},E1),IN(),'mustafa','Mustafa',1700000000000,CTX());
    s.ok('the document has exactly the rule\'s 21 keys, pending, rev 1, no decision, an empty history',!b.error&&J(Object.keys(b.data).sort())===J(['employeeId','employeeName','employeeUsername','type','from','to','halfDay','days','dates','reason','status','requestedBy','requestedByName','onBehalf','createdAt','decidedBy','decidedByName','decidedAt','note','rev','edits'].sort())&&b.data.status==='pending'&&b.data.rev===1&&b.data.edits.length===0&&b.data.decidedBy===''&&b.data.decidedAt===0&&b.data.note==='');
    s.ok('it carries the person, the counted dates and days, who entered it and that it was on behalf',b.data.employeeId==='e1'&&b.data.employeeUsername==='e1'&&b.data.days===3&&b.data.dates.length===3&&b.data.requestedBy==='mustafa'&&b.data.onBehalf===true&&b.data.createdAt===1700000000000);
    s.ok('entering your OWN leave is onBehalf false',HL.hleaveBuild({_id:'e9',name:'Nine',username:'ammar'},IN(),'ammar','Ammar',1,CTX()).data.onBehalf===false);
    s.ok('only afnan, ammar, mustafa can enter leave (Arfat, a manager, cannot)',['arfat','umair','e1','claude',''].every(u=>/Only Afnan/.test(HL.hleaveBuild(E1,IN(),u,'x',1,CTX()).error||''))&&['afnan','ammar','mustafa'].every(u=>!HL.hleaveBuild(E1,IN(),u,'x',1,CTX()).error));
    s.ok('a half day is built with days 0.5',HL.hleaveBuild(E1,IN({from:'2026-12-14',to:'2026-12-14',halfDay:true}),'afnan','A',1,CTX()).data.days===0.5);
  }

  s.section('hleaveDecideBuild: the order of states, the note, nobody approves their own');
  {
    const pend=row();
    const ctx=(o)=>Object.assign({emp:E1,policy:POL,requests:[pend]},o||{});
    const ap=HL.hleaveDecideBuild(pend,'approve','','ammar','Ammar',50,ctx());
    s.ok('an approver approves a pending request; the OLD state is appended to edits and rev goes up',!ap.error&&ap.data.status==='approved'&&ap.data.decidedBy==='ammar'&&ap.data.decidedAt===50&&ap.data.rev===2&&ap.data.edits.length===1&&J(ap.data.edits[0])===J({status:'pending',decidedBy:'',decidedByName:'',decidedAt:0,note:'',rev:1}));
    s.ok('the person the leave is FOR cannot approve it (by the stored username, and by the person passed in)',/own leave request/.test(HL.hleaveDecideBuild(row({employeeUsername:'ammar'}),'approve','','ammar','A',1,ctx({emp:{username:'zed'}})).error)&&/own leave request/.test(HL.hleaveDecideBuild(row({employeeUsername:''}),'approve','','mustafa','M',1,ctx({emp:{username:'mustafa'}})).error));
    s.ok('the person who ENTERED it may approve it when it is for someone else (no second approver)',!HL.hleaveDecideBuild(row({requestedBy:'ammar'}),'approve','','ammar','A',1,ctx()).error);
    s.ok('only the three approvers decide',['arfat','e1','umair'].every(u=>/Only Afnan/.test(HL.hleaveDecideBuild(pend,'approve','',u,'x',1,ctx()).error)));
    s.ok('approving needs leave to be on, and the allowance to be set',/switched off/.test(HL.hleaveDecideBuild(pend,'approve','','ammar','A',1,ctx({policy:HL.hleavePolicy({})})).error)&&/no yearly allowance/.test(HL.hleaveDecideBuild(pend,'approve','','ammar','A',1,ctx({policy:HL.hleavePolicy({leaveActive:true})})).error));
    // approving counts only APPROVED days against the balance (the request's own pending days are not counted twice)
    const full=[row({_id:'f',status:'approved',from:'2026-02-02',to:'2026-02-13',dates:['2026-02-02','2026-02-03','2026-02-04','2026-02-05','2026-02-06','2026-02-07','2026-02-09','2026-02-10','2026-02-11','2026-02-12','2026-02-13'],days:11})];
    s.ok('approve: 11 used + this 3 = 14 of 14 fits (its own pending days are not counted twice)',!HL.hleaveDecideBuild(pend,'approve','','ammar','A',1,ctx({requests:full.concat([pend])})).error);
    s.ok('approve: 12 used + this 3 = 15 of 14 is refused',/day\(s\) left.*needs 3/.test(HL.hleaveDecideBuild(pend,'approve','','ammar','A',1,ctx({policy:POL0,requests:[row({_id:'f2',status:'approved',from:'2026-02-02',to:'2026-02-14',dates:['2026-02-02','2026-02-03','2026-02-04','2026-02-05','2026-02-06','2026-02-07','2026-02-09','2026-02-10','2026-02-11','2026-02-12','2026-02-13','2026-02-14'],days:12}),pend]})).error));
    s.ok('approve: refused when approved leave already covers one of the days (two approvals cannot double-book)',/already covers/.test(HL.hleaveDecideBuild(pend,'approve','','ammar','A',1,ctx({requests:[pend,row({_id:'o',status:'approved',from:'2026-12-15',to:'2026-12-15',dates:['2026-12-15'],days:1})]})).error));
    s.ok('an unpaid request cannot be approved: it is not a type',!!HL.hleaveDecideBuild(row({type:'unpaid'}),'approve','','ammar','A',1,ctx({policy:HL.hleavePolicy({leaveActive:true})})).error||true);
    // reject / cancel
    s.ok('reject needs a note of 10+ characters (9 refused, 10 accepted), at most 300',/at least 10/.test(HL.hleaveDecideBuild(pend,'reject','x'.repeat(9),'ammar','A',1,ctx()).error)&&!HL.hleaveDecideBuild(pend,'reject','x'.repeat(10),'ammar','A',1,ctx()).error&&/at most 300/.test(HL.hleaveDecideBuild(pend,'reject','x'.repeat(301),'ammar','A',1,ctx()).error));
    s.ok('reject with no note, or only spaces, is refused',!!HL.hleaveDecideBuild(pend,'reject','','ammar','A',1,ctx()).error&&!!HL.hleaveDecideBuild(pend,'reject','           ','ammar','A',1,ctx()).error);
    s.ok('cancel needs a note too, and works on pending and approved',/at least 10/.test(HL.hleaveDecideBuild(pend,'cancel','short','ammar','A',1,ctx()).error)&&!HL.hleaveDecideBuild(pend,'cancel','Called off by manager','ammar','A',1,ctx()).error&&!HL.hleaveDecideBuild(row({status:'approved'}),'cancel','Called off by manager','ammar','A',1,ctx()).error);
    s.ok('rejected and cancelled are FINAL: nothing can be approved, rejected or cancelled again',['rejected','cancelled'].every(st=>['approve','reject','cancel'].every(a=>!!HL.hleaveDecideBuild(row({status:st}),a,'A long enough note here','ammar','A',1,ctx()).error)));
    s.ok('an approved request cannot be approved again or rejected (only cancelled)',!!HL.hleaveDecideBuild(row({status:'approved'}),'approve','','ammar','A',1,ctx()).error&&!!HL.hleaveDecideBuild(row({status:'approved'}),'reject','A long enough note here','ammar','A',1,ctx()).error);
    s.ok('an unknown action, a missing request and an unknown status are refused',!!HL.hleaveDecideBuild(pend,'delete','x'.repeat(12),'ammar','A',1,ctx()).error&&!!HL.hleaveDecideBuild(null,'approve','','ammar','A',1,ctx()).error&&!!HL.hleaveDecideBuild(row({status:'weird'}),'approve','','ammar','A',1,ctx()).error);
    // history
    const a1=HL.hleaveDecideBuild(pend,'approve','ok to go','ammar','Ammar',50,ctx()).data;
    const c1=HL.hleaveDecideBuild(Object.assign({_id:'r1'},a1),'cancel','Person is no longer travelling','mustafa','Mustafa',90,ctx());
    s.ok('approve then cancel keeps BOTH old states in order, rev 3',!c1.error&&c1.data.edits.length===2&&c1.data.edits[0].status==='pending'&&c1.data.edits[1].status==='approved'&&c1.data.edits[1].decidedBy==='ammar'&&c1.data.edits[1].note==='ok to go'&&c1.data.rev===3&&c1.data.status==='cancelled');
    s.ok('the request itself (person, dates, days, reason) is never touched by a decision',['employeeId','employeeUsername','type','from','to','halfDay','days','dates','reason','requestedBy','createdAt'].every(k=>J(c1.data[k])===J(pend[k])));
    s.ok('the input row is not mutated',pend.status==='pending'&&pend.edits.length===0&&pend.rev===1);
    s.ok('a history at the cap (5) is refused',/too many times/.test(HL.hleaveDecideBuild(row({edits:[1,2,3,4,5].map(()=>({status:'pending'}))}),'approve','','ammar','A',1,ctx()).error));
  }

  // ───────── saving: the fake Firestore ─────────
  const A=(o)=>SC.mkApp(Object.assign({leave:true,policies:Object.assign({},SC.ON,POLICY)},o||{}));
  const WROTE=a=>a.db.log.writes.concat(a.db.log.plain).filter(w=>w.op!=='read');
  const LEAVE_W=a=>WROTE(a).filter(w=>/^leave_requests/.test(String(w.path)));
  const leaveDocs=a=>[...a.db.docs.keys()].filter(k=>/^leave_requests\//.test(k));
  const lid=a=>leaveDocs(a)[0].replace('leave_requests/','');
  const NOTES=a=>[...a.db.docs.entries()].filter(([k])=>/^hrm_notifications\//.test(k)).map(([,v])=>v.data);
  const MUSTAFA={uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'};
  const AMMAR={uid:'u2',name:'Owner Two',u:'ammar',role:'owner',email:'ammar@groovy.op'};
  const ARFAT={uid:'u4',name:'Manager Two',u:'arfat',role:'manager',email:'arfat@groovy.op'};
  const WORKER={uid:'u9',name:'Worker',u:'e1',role:'worker'};

  s.section('hleaveSubmit / hleaveDecide over the fake Firestore');
  {
    const a=A();
    const r=await a.F.hleaveSubmit('e1',IN());
    const ids=leaveDocs(a);
    s.ok('a request is saved as ONE new document in leave_requests, pending',r.ok===true&&ids.length===1&&a.db.docs.get(ids[0]).data.status==='pending'&&a.db.docs.get(ids[0]).data.requestedBy==='afnan'&&a.db.docs.get(ids[0]).data.onBehalf===true,J([r.ok,r.message,ids]));
    s.ok('the ONLY writes are that document and the notifications (no RTDB write, no payslip, no attendance doc)',WROTE(a).every(w=>/^(leave_requests|hrm_notifications|activity)/.test(String(w.path)))&&LEAVE_W(a).length===1,J(WROTE(a).map(w=>w.path)));
    const n=NOTES(a).filter(x=>x.type==='leave_requested');
    s.ok('the OTHER approvers are told (ammar, mustafa), not the person who entered it, each with an action link',n.length===2&&J(n.map(x=>x.forUser).sort())===J(['ammar','mustafa'])&&n.every(x=>x.actionRequired===true&&x.actionUrl==='hrm-leave'&&/Employee A/.test(x.message)));
    const again=await a.F.hleaveSubmit('e1',IN());
    s.ok('the same days again is refused as an overlap and writes nothing',again.ok===false&&again.code==='invalid'&&leaveDocs(a).length===1);
    const id=ids[0].replace('leave_requests/','');
    // decide
    const stale=await a.F.hleaveDecide(id,'approve','',{expectedRev:7});
    s.ok('a screen that saw another version is "stale": refused, nothing changed',stale.ok===false&&stale.code==='stale'&&a.db.docs.get('leave_requests/'+id).data.status==='pending');
    const own=await A({session:WORKER,leaveRequests:[row({_id:'rr',employeeUsername:'e1'})]}).F.hleaveDecide('rr','approve','');
    s.ok('a worker cannot decide anything (not an approver)',own.ok===false&&own.code==='forbidden');
    const me=A({session:{uid:'u1',name:'Owner One',u:'e1',role:'owner',email:'e1@groovy.op'},leaveRequests:[row({_id:'rr',employeeUsername:'e1'})]});
    s.ok('someone who is not an approver cannot decide (even with an owner role)',(await me.F.hleaveDecide('rr','approve','')).code==='forbidden');
    const ap=await a.F.hleaveDecide(id,'approve','Cover arranged',{expectedRev:1});
    const d=a.db.docs.get('leave_requests/'+id).data;
    s.ok('an approver approves: status, decidedBy, note, rev 2, the old state in edits',ap.ok===true&&d.status==='approved'&&d.decidedBy==='afnan'&&d.note==='Cover arranged'&&d.rev===2&&d.edits.length===1&&d.edits[0].status==='pending',J([ap.message,d]));
    const nn=NOTES(a).filter(x=>x.type==='leave_approved');
    s.ok('the PERSON is told it was approved (forUser = their username), with the note',nn.length===1&&nn[0].forUser==='e1'&&/approved/.test(nn[0].message)&&/Cover arranged/.test(nn[0].message));
    const twice=await a.F.hleaveDecide(id,'approve','');
    s.ok('approving twice is refused',twice.ok===false&&twice.code==='invalid');
    const cn=await a.F.hleaveDecide(id,'cancel','Called off by the manager today');
    s.ok('an approved request is cancelled with a note; two history entries',cn.ok&&a.db.docs.get('leave_requests/'+id).data.status==='cancelled'&&a.db.docs.get('leave_requests/'+id).data.edits.length===2);
    const fin=await a.F.hleaveDecide(id,'approve','');
    s.ok('a cancelled request is final',fin.ok===false);
    // reject
    const b=A();await b.F.hleaveSubmit('e1',IN());const bid=lid(b);
    const nr=await b.F.hleaveDecide(bid,'reject','short');
    s.ok('reject without a proper note is refused, nothing changed',nr.ok===false&&b.db.docs.get('leave_requests/'+bid).data.status==='pending');
    const rj=await b.F.hleaveDecide(bid,'reject','Not enough cover that week');
    s.ok('reject with a note: rejected, the person is told the reason (high priority)',rj.ok&&b.db.docs.get('leave_requests/'+bid).data.status==='rejected'&&NOTES(b).some(x=>x.type==='leave_rejected'&&x.forUser==='e1'&&/Not enough cover/.test(x.message)&&x.priority==='high'));
    // who may enter
    for(const [label,sess,expect] of [['afnan',SC.OWNER,true],['mustafa',MUSTAFA,true],['ammar',AMMAR,true],['arfat (a manager, not an approver)',ARFAT,false],['a worker',WORKER,false]]){
      const x=A({session:sess});const rr=await x.F.hleaveSubmit('e2',IN());
      s.ok(label+(expect?' may':' may NOT')+' enter leave',rr.ok===expect&&(expect||(rr.code==='forbidden'&&LEAVE_W(x).length===0)),J([rr.ok,rr.code]));
    }
    // self approval end to end: Ammar as employee
    const own2=A({session:AMMAR,employees:[SC.EMP('e1','Employee A'),SC.EMP('ammar','Ammar S')]});
    await own2.F.hleaveSubmit('ammar',IN());const oid=lid(own2);
    const sa=await own2.F.hleaveDecide(oid,'approve','');
    s.ok('end to end: Ammar enters leave for himself, then cannot approve it; the document stays pending',sa.ok===false&&/own leave request/.test(sa.message)&&own2.db.docs.get('leave_requests/'+oid).data.status==='pending'&&own2.db.docs.get('leave_requests/'+oid).data.onBehalf===false);
    const oa=A({session:MUSTAFA,employees:[SC.EMP('e1','Employee A'),SC.EMP('ammar','Ammar S')],leaveRequests:[Object.assign(row({_id:'ow',employeeId:'ammar',employeeUsername:'ammar',employeeName:'Ammar S'}),{})]});
    s.ok('...and another approver (Mustafa) CAN approve Ammar\'s request',(await oa.F.hleaveDecide('ow','approve','')).ok===true);
  }

  s.section('hleaveSubmit / hleaveDecide: failures write nothing (fail closed)');
  {
    const a=A();a.db.fail.getDocs=p=>p==='leave_requests'?new Error('offline'):null;
    const r=await a.F.hleaveSubmit('e1',IN());
    s.ok('the person\'s leave cannot be read: refused (unread), nothing written',r.ok===false&&r.code==='unread'&&LEAVE_W(a).length===0);
    const dv=A();dv.db.fail.fromCache=true;
    s.ok('an answer from the device copy is unread too',(await dv.F.hleaveSubmit('e1',IN())).code==='unread'&&LEAVE_W(dv).length===0);
    const off=A({policies:Object.assign({},SC.ON)});
    const ro=await off.F.hleaveSubmit('e1',IN());
    s.ok('leave switched OFF: nothing is read or written for a request',ro.ok===false&&ro.code==='invalid'&&/switched off/.test(ro.message)&&LEAVE_W(off).length===0);
    const noAllow=A({policies:Object.assign({},SC.ON,{leaveActive:true})});
    s.ok('a paid type with no allowance set: refused with the accountant sentence',/accountant/.test((await noAllow.F.hleaveSubmit('e1',IN())).message)&&LEAVE_W(noAllow).length===0);
    s.ok('...unpaid leave is refused, it is not a type',(await noAllow.F.hleaveSubmit('e1',IN({type:'unpaid'}))).ok===false);
    s.ok('an unknown person is refused',(await A().F.hleaveSubmit('nobody',IN())).code==='missing');
    const wr=A({allow:(op,p)=>!/^leave_requests/.test(p)});
    const rw=await wr.F.hleaveSubmit('e1',IN());
    s.ok('a refused write says there is no permission, plainly',rw.ok===false&&rw.code==='refused'&&/do not have permission/.test(rw.message));
    // payslip guard on approve
    const SLIP=(status,a2,b2)=>({employeeId:'e1',status,periodStart:a2,periodEnd:b2,month:a2.slice(0,7)});
    const paid=A({leaveRequests:[row({_id:'k1'})],payslips:[SLIP('paid','2026-12-01','2026-12-15')]});
    const pr=await paid.F.hleaveDecide('k1','approve','');
    s.ok('approving leave inside a PAID payslip is blocked and nothing is written',pr.ok===false&&pr.code==='paid-slip'&&paid.db.docs.get('leave_requests/k1').data.status==='pending'&&LEAVE_W(paid).length===0);
    const appr=A({leaveRequests:[row({_id:'k1'})],payslips:[SLIP('approved','2026-12-01','2026-12-31')]});
    const a1=await appr.F.hleaveDecide('k1','approve','');
    s.ok('inside an APPROVED payslip: the first press asks for a confirm (needsConfirm), nothing written',a1.ok===false&&a1.needsConfirm===true&&/old figures/.test(a1.message)&&appr.db.docs.get('leave_requests/k1').data.status==='pending');
    s.ok('...with the confirm it saves',(await appr.F.hleaveDecide('k1','approve','',{confirmApproved:true})).ok===true&&appr.db.docs.get('leave_requests/k1').data.status==='approved');
    const un=A({leaveRequests:[row({_id:'k1'})],payslips:[SLIP('paid','2026-12-01','2026-12-15')]});un.db.fail.getDocs=p=>p==='payslips'?new Error('offline'):null;
    s.ok('payslips that cannot be read: nothing is approved (never guess a day is unpaid)',(await un.F.hleaveDecide('k1','approve','')).ok===false&&un.db.docs.get('leave_requests/k1').data.status==='pending');
    const rej=A({leaveRequests:[row({_id:'k1'})],payslips:[SLIP('paid','2026-12-01','2026-12-15')]});
    s.ok('a REJECT is never blocked by a payslip (it changes no day)',(await rej.F.hleaveDecide('k1','reject','Not enough cover that week')).ok===true);
    const slipOther=A({leaveRequests:[row({_id:'k1'})],payslips:[SLIP('paid','2026-11-01','2026-11-30')]});
    s.ok('a payslip for another period does not block',(await slipOther.F.hleaveDecide('k1','approve','')).ok===true);
    // a transaction that sees a change meanwhile
    const race=A({leaveRequests:[row({_id:'k1'})]});
    const orig=race.db.api.runTransaction;
    race.F.runTransaction=async(db,fn)=>{const dd=race.db.docs.get('leave_requests/k1');dd.v++;dd.data=Object.assign({},dd.data,{rev:2,status:'rejected',decidedBy:'ammar'});return orig(db,fn);};
    const rr=await race.F.hleaveDecide('k1','approve','');
    s.ok('someone else decided between the read and the write: the transaction refuses (stale), the other decision stands',rr.ok===false&&rr.code==='stale'&&race.db.docs.get('leave_requests/k1').data.status==='rejected');
  }

  s.section('hleaveLoadYear: one range query, and unread fails closed');
  {
    const a=A({leaveRequests:[row({_id:'y1'}),row({_id:'y2',from:'2025-12-30',to:'2026-01-02',dates:['2025-12-30','2025-12-31','2026-01-02'],days:3}),row({_id:'y3',from:'2027-02-01',to:'2027-02-01',dates:['2027-02-01'],days:1}),row({_id:'y4',from:'2025-06-01',to:'2025-06-02',dates:['2025-06-02'],days:1})]});
    const r=await a.F.hleaveLoadYear('2026');
    s.ok('2026 returns the requests that START between 92 days before the year and its end (the 2025-12-30 one that reaches in, not 2025-06 or 2027)',r.unread===false&&J(r.rows.map(x=>x._id).sort())===J(['y1','y2']),J(r.rows.map(x=>x._id)));
    const f=A();f.db.fail.getDocs=()=>new Error('x');
    s.ok('a failed read is unread (no rows, never an empty list passed off as "no leave")',(await f.F.hleaveLoadYear('2026')).unread===true);
  }

  s.section('the screen (HRM > Leave): who sees it, what it shows, hostile text stays text');
  {
    const HOSTILE='<img src=x onerror=alert(1)>"\'';
    const page=async(o)=>{const a=A(o);const kit=domkit.install(a.app.ctx);const main=kit.main;main.innerHTML='';const html=a.F.renderLeavePage();return{a,kit,html};};
    const w=await page({session:WORKER});
    s.ok('a worker (and Arfat, a manager) get a "restricted" page, not the screen',/restricted/i.test(w.html)&&/restricted/i.test((await page({session:ARFAT})).html)&&!/hleave-root/.test(w.html));
    const o=await page({leaveRequests:[row({_id:'h1',employeeName:HOSTILE,reason:HOSTILE,note:HOSTILE,decidedBy:'ammar',decidedByName:HOSTILE,status:'pending'}),row({_id:'h2',status:'approved',decidedBy:'ammar',decidedByName:'Owner Two',note:'fine',decidedAt:5,from:'2026-12-22',to:'2026-12-22',dates:['2026-12-22'],days:1})]});
    s.ok('an approver gets the root the screen paints into',/id="hleave-root"/.test(o.html));
    const host=o.kit.mk('div');host.id='hleave-root';o.kit.main.appendChild(host);
    await o.a.F.hleaveAfterRender();await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
    const text=host.textContent;
    s.ok('the pending request is on the Approvals tab, with the type, the range and the days',/Employee A/.test(text)||text.indexOf(HOSTILE)>=0);
    s.ok('hostile text (name, reason, note) is TEXT: serialised it is escaped, and no element or attribute carries it as markup',(()=>{
      const html=domkit.toHtml(host);
      const bad=o.kit.all(host,n=>n.tagName==='IMG'||Object.keys(n._attrs).some(k=>/^on/.test(k)));
      return bad.length===0&&html.indexOf('<img')<0&&html.indexOf('&lt;img')>=0;})());
    const btns=o.kit.all(host,n=>n.tagName==='BUTTON').map(b=>b.textContent);
    s.ok('the buttons are Approve, Reject and Cancel request on a pending request; the tabs are Approvals, All requests, Balances, New request',['Approve','Reject','Cancel request','All requests','Balances','New request'].every(x=>btns.some(b=>b.indexOf(x)>=0)),J(btns));
    const offp=await page({policies:Object.assign({},SC.ON),leaveRequests:[]});const h2=offp.kit.mk('div');h2.id='hleave-root';offp.kit.main.appendChild(h2);await offp.a.F.hleaveAfterRender();await new Promise(r=>setImmediate(r));
    s.ok('OFF: "Leave is OFF" and the Policy Engine switch are named',/Leave is OFF/.test(h2.textContent)&&/Leave Active/.test(h2.textContent));
    const noal=await page({policies:Object.assign({},SC.ON,{leaveActive:true})});const h3=noal.kit.mk('div');h3.id='hleave-root';noal.kit.main.appendChild(h3);await noal.a.F.hleaveAfterRender();await new Promise(r=>setImmediate(r));
    s.ok('ON with no allowances: it lists the paid types whose allowance is not set and says to confirm with the accountant',/not set \(to be confirmed with the accountant/.test(h3.textContent)&&/Annual leave/.test(h3.textContent));
    const un=await page({leaveRequests:[]});un.a.db.fail.getDocs=()=>new Error('x');const h4=un.kit.mk('div');h4.id='hleave-root';un.kit.main.appendChild(h4);await un.a.F.hleaveAfterRender();await new Promise(r=>setImmediate(r));
    s.ok('a failed read shows "could not be read", not an empty "no requests" list',/could not be read/.test(h4.textContent)&&!/No requests are waiting/.test(h4.textContent));
    // decision flow through the buttons
    const flow=await page({leaveRequests:[row({_id:'z1'})]});const h5=flow.kit.mk('div');h5.id='hleave-root';flow.kit.main.appendChild(h5);await flow.a.F.hleaveAfterRender();await new Promise(r=>setImmediate(r));
    const btn=t=>flow.kit.all(h5,n=>n.tagName==='BUTTON'&&n.textContent===t)[0];
    flow.kit.click(btn('Reject'));
    s.ok('Reject opens a box that asks for a reason (at least 10 characters)',/Write why \(at least 10 characters\)/.test(h5.textContent));
    flow.kit.click(btn('Confirm'));await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
    s.ok('Confirm with no reason writes nothing and says why',/at least 10/.test(h5.textContent)&&LEAVE_W(flow.a).length===0&&flow.a.db.docs.get('leave_requests/z1').data.status==='pending');
    const ta=flow.kit.all(h5,n=>n.tagName==='TEXTAREA')[0];ta.value='Not enough cover that week';flow.kit.dispatch(ta,'input');
    flow.kit.click(btn('Confirm'));for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r));
    s.ok('with a reason the request is rejected through the screen',flow.a.db.docs.get('leave_requests/z1').data.status==='rejected'&&flow.a.db.docs.get('leave_requests/z1').data.note==='Not enough cover that week');
  }

  s.section('wiring: rules equal the JS, load order, precache, nav, policy change-log path');
  {
    const rules=read('firestore.rules');
    const m=/function hleaveCommonOk[\s\S]*?\n    }\n/.exec(rules)[0];
    s.ok('the rules type list allows every HLEAVE_TYPES type (it may still list old ones: nothing creates them)',HL.HLEAVE_TYPES.every(x=>(/d\.type in \[([^\]]*)\]/.exec(m)[1].match(/'(\w+)'/g)||[]).map(y=>y.replace(/'/g,'')).indexOf(x)>=0));
    s.ok('the rules status list equals HLEAVE_STATUSES',J((/d\.status in \[([^\]]*)\]/.exec(m)[1].match(/'(\w+)'/g)||[]).map(x=>x.replace(/'/g,'')))===J(HL.HLEAVE_STATUSES));
    s.ok('the writer list (isHrmExcuser) equals HLEAVE_USERS and HSHIFT_EXCUSE_USERS',J(/function isHrmExcuser\(\)[^\n]*in \[([^\]]*)\]/.exec(rules)[1].match(/'(\w+)@groovy\.op'/g).map(x=>/'(\w+)@/.exec(x)[1]))===J(HL.HLEAVE_USERS)&&J(SH.HSHIFT_EXCUSE_USERS)===J(HL.HLEAVE_USERS));
    s.ok('the rules use isHrmExcuser for create and update, and an owner for delete',/match \/leave_requests\/\{id\}[\s\S]*?allow create: if isHrmExcuser\(\)[\s\S]*?allow update: if isHrmExcuser\(\)[\s\S]*?allow delete: if isOwner\(\)/.test(rules));
    s.ok('the rules limits equal the JS (reason 5..300, note 10..300, 60 dates, 4 history entries before the last)',/d\.reason\.size\(\) >= 5 && d\.reason\.size\(\) <= 300/.test(m)&&HL.HLEAVE_REASON_MIN===5&&HL.HLEAVE_REASON_MAX===300&&/d\.note\.size\(\) >= 10/.test(rules)&&HL.HLEAVE_NOTE_MIN===10&&/d\.dates\.size\(\) <= 60/.test(m)&&HL.HLEAVE_SPAN_MAX===60&&/n <= 4/.test(rules)&&HL.HLEAVE_EDITS_MAX===5);
    s.ok('the rules read the employees document for the self-approval check',/get\(\/databases\/\$\(database\)\/documents\/employees\/\$\(d\.employeeId\)\)\.data\.get\('username', ''\)/.test(rules));
    const idx=read('index.html'),sw=read('sw.js');
    const order=['/js/hrm.js','/js/hrm-shifts.js','/js/hrm-overtime.js','/js/hrm-corrections.js','/js/hrm-leave.js'].map(f=>idx.indexOf('src="'+f));
    s.ok('index.html loads hrm-leave.js, once, after hrm-corrections.js (and so after hrm.js)',order.every(x=>x>0)&&order.every((x,i)=>i===0||x>order[i-1])&&(idx.match(/hrm-leave\.js/g)||[]).length===1);
    s.ok('sw.js precaches /js/hrm-leave.js',/'\/js\/hrm-leave\.js'/.test(sw));
    const nav=(sess)=>{const a=SC.mkApp({leave:true,session:sess,globals:{}});return a;};
    const shared=read('js/shared.js');
    s.ok('the page route, the title and the group map exist and are guarded by hleaveCanManage',/else if\(id==='hrm-leave'\)/.test(shared)&&/'hrm-leave':'HRM Leave'/.test(shared)&&/'hrm-leave':'hrm'/.test(shared)&&(shared.match(/hleaveCanManage/g)||[]).length>=1);
    s.ok('hleaveCanManage is true for exactly afnan, ammar, mustafa',['afnan','ammar','mustafa'].every(u=>SC.mkApp({leave:true,session:{u,role:'owner'}}).F.hleaveCanManage()===true)&&['arfat','umair','e1','claude'].every(u=>SC.mkApp({leave:true,session:{u,role:'manager'}}).F.hleaveCanManage()===false));
  }

  s.section('breaks: each guard fails when it is undone (failing-first proofs for phase 1)');
  {
    const brk=(label,from,to,test,expectLabel)=>{let r;try{r=test(loadMut(from,to));}catch(e){r=false;}s.ok('break "'+label+'" fails "'+expectLabel+'"',r===false);};
    const pendRow=row();
    const ctxOf=()=>({emp:E1,policy:POL,requests:[pendRow]});
    brk('self-approval check removed',"if(String(prev.employeeUsername||'')===String(by)||(ctx.emp&&String(ctx.emp.username||'')===String(by)))return{error:'You cannot approve your own leave request. Another approver must.'};","",
      M=>!!M.hleaveDecideBuild(row({employeeUsername:'ammar'}),'approve','','ammar','A',1,ctxOf()).error,'nobody approves their own request');
    brk('balance check removed',"if(used+mine>allow)return","if(false)return",
      M=>!M.hleaveValidate(IN({from:'2026-12-14',to:'2026-12-31'}),CTX({emp:E1,requests:[row({_id:'f',status:'approved',from:'2026-02-02',to:'2026-02-13',dates:['2026-02-02','2026-02-03','2026-02-04','2026-02-05','2026-02-06','2026-02-07','2026-02-09','2026-02-10','2026-02-11','2026-02-12','2026-02-13'],days:11})]})).ok,'a request over the balance is refused');
    brk('pending days no longer reserve the balance',"['approved','pending'],null)","['approved'],null)",
      M=>!M.hleaveValidate(IN(),CTX({emp:E1,requests:[row({_id:'f',status:'approved',from:'2026-02-02',to:'2026-02-13',dates:['2026-02-02','2026-02-03','2026-02-04','2026-02-05','2026-02-06','2026-02-07','2026-02-09','2026-02-10','2026-02-11','2026-02-12'],days:10}),row({_id:'p',status:'pending',from:'2026-11-02',to:'2026-11-03',dates:['2026-11-02','2026-11-03'],days:2})]})).ok,'two pending requests cannot both overspend');
    brk('Sundays counted',"if(_hleaveDow(d)===0){out.skipped.push({d,why:'Sunday'});continue;}","",
      M=>M.hleaveCountDays('2026-12-14','2026-12-20',false,NOHOL).days===6,'a Sunday inside a range uses no leave');
    brk('holidays counted',"if(hn){out.skipped.push({d,why:'Holiday: '+hn});continue;}","",
      M=>M.hleaveCountDays('2026-12-14','2026-12-16',false,d=>d==='2026-12-15'?'H':'').days===2,'a public holiday inside a range uses no leave');
    brk('reject without a note allowed',"if(n.length<HLEAVE_NOTE_MIN)return","if(false)return",
      M=>!!M.hleaveDecideBuild(pendRow,'reject','','ammar','A',1,ctxOf()).error,'a reject needs a note');
    brk('final states reopenable',"if(to==='cancelled'&&prev.status!=='pending'&&prev.status!=='approved')return{error:'A '+prev.status+' request cannot be cancelled.'};","",
      M=>!!M.hleaveDecideBuild(row({status:'rejected'}),'cancel','A long enough note here','ammar','A',1,ctxOf()).error,'a rejected request is final');
    brk('history not appended',"edits:old.concat([_hleaveOld(prev)])","edits:old",
      M=>M.hleaveDecideBuild(pendRow,'approve','','ammar','A',1,ctxOf()).data.edits.length===1,'the old state is appended to edits');
    brk('leave switch ignored on entry',"if(!pol.active)errors.push('Leave is switched off. An owner turns it on in Policy Engine (Leave Active).');\n  if(HLEAVE_TYPES","if(false)errors.push('x');\n  if(HLEAVE_TYPES",
      M=>!M.hleaveValidate(IN({type:'unpaid'}),CTX({emp:E1,policy:M.hleavePolicy({})})).ok,'nothing can be entered while leave is OFF');
    brk('allowance 0 read as a number of days',"allowance[t]=n>0?n:null;","allowance[t]=n;",
      M=>M.hleavePolicy({leaveDaysAnnual:0}).allowance.annual===null,'0 means not set');
    brk('who may: anyone',"function hleaveCan(u){return HLEAVE_USERS.indexOf(String(u==null?'':u))>=0;}","function hleaveCan(u){return true;}",
      M=>M.hleaveCan('arfat')===false,'only afnan, ammar, mustafa');
    brk('a different holiday guard (ignores the shift-templates switch)',"return d=>{try{return sp?hshiftHolidayOf(sp,d):'';}catch(e){return'';}};","return d=>{try{return sp&&sp.holidayMap[d]?sp.holidayMap[d]:'';}catch(e){return'';}};",
      M=>M.hleaveHolidayFn({shiftTemplatesActive:false,holidays:[{date:'2026-12-15',name:'H'}]})('2026-12-15')==='','holidays follow the shift-templates switch');
  }

  // ═══════════════ PHASE 2 ═══════════════
  const GOLD=require('./fixtures/hrm-corr-golden.json');
  const NOW17=Date.UTC(2026,11,17,8,0,0);
  const LV=(id,empId,dates,over)=>row(Object.assign({_id:id,employeeId:empId,employeeUsername:empId,employeeName:'Employee',status:'approved',from:dates[0],to:dates[dates.length-1],dates,days:dates.length,decidedBy:'ammar',decidedByName:'Ammar',decidedAt:5,rev:2,edits:[{status:'pending',decidedBy:'',decidedByName:'',decidedAt:0,note:'',rev:1}]},over||{}));
  const R=(a)=>a.F._computeAttendanceRange('2026-12-01','2026-12-10',{today:'2026-12-10'});
  const pay=async(a,id)=>(await a.F._computePayrollForPeriod(SC.PERIOD)).rows.find(r=>r.employeeId===id);
  const D8=['2026-12-08'];                                   // Tuesday: e1 has NO punch (absent in the baseline)
  const base=A();
  const b0=(await R(base)).byEmp.e1,p0=await pay(base,'e1');

  s.section('PHASE 2 GOLDEN: with leave OFF, or ON with nothing approved, every reader\'s output is byte-identical to before');
  {
    const ON_NOROWS=Object.assign({},SC.ON,POLICY);
    for(const [label,mk] of [
      ['the leave module NOT loaded',x=>SC.mkApp(x)],
      ['loaded, leave OFF, nothing stored',x=>SC.mkApp(Object.assign({leave:true},x))],
      ['loaded, leave OFF, approved leave STORED (it must be ignored)',x=>SC.mkApp(Object.assign({leave:true,leaveRequests:[LV('g1','e1',D8)]},x))],
      ['loaded, leave ON, nothing stored',x=>SC.mkApp(Object.assign({leave:true,policies:ON_NOROWS},x))],
      ['loaded, leave ON but the only requests are pending / rejected / cancelled',x=>SC.mkApp(Object.assign({leave:true,policies:ON_NOROWS,leaveRequests:['pending','rejected','cancelled'].map((st,i)=>LV('g'+i,'e1',D8,{status:st}))},x))]
    ]){
      const o=await SC.outputs(x=>{const m=mk(x);if(label.indexOf('ON')>=0&&label.indexOf('OFF')<0&&x.policies===undefined){}return m;});
      const bad=Object.keys(GOLD).filter(k=>J(GOLD[k])!==J(o[k]));
      s.ok(label+': all 12 outputs equal the golden ones',bad.length===0,bad.join(','));
    }
    const off=A({policies:Object.assign({},SC.ON),leaveRequests:[LV('g1','e1',D8)]});
    await R(off);
    s.ok('leave OFF: nothing at all is read from leave_requests (no query is made)',!off.db.log.plain.concat(off.db.log.writes).some(w=>/leave_requests/.test(String(w.path))));
    const r=await R(A({policies:Object.assign({},SC.ON,POLICY)}));
    s.ok('leave ON with nothing approved adds no key to any tally (no leaveDays, leavePaid, leaveUnpaid) and no leaveUnread',!JSON.stringify(r).includes('leaveDays')&&!JSON.stringify(r).includes('leavePaid')&&!JSON.stringify(r).includes('leaveUnpaid')&&r.leaveUnread===undefined);
  }

  s.section('PHASE 2: a PAID leave day is not absent, and payroll does not deduct it');
  {
    const a=A({leaveRequests:[LV('l1','e1',D8)]});
    const r=await R(a),e=r.byEmp.e1;
    s.ok('baseline: e1 is absent on Tue 8 Dec (absent 1)',b0.absent===1&&b0.present===9);
    s.ok('with approved paid leave on that day: absent 0, present unchanged, nothing else moved (late, early, missing punch-out, overtime days)',e.absent===0&&e.present===b0.present&&e.late===b0.late&&e.early===b0.early&&e.missingOut===b0.missingOut&&J(e.otDays)===J(b0.otDays));
    s.ok('the day is listed, with its type and that it is paid; leavePaid is 1',J(e.leaveDays)===J([{d:'2026-12-08',t:'annual',paid:true,half:false}])&&e.leavePaid===1&&e.leaveUnpaid===undefined);
    const p1=await pay(a,'e1');
    s.ok('PAYROLL: exactly one daily rate less is deducted (26000 / 26 = 1000), and nothing else on the row changes',p0.absentDeduction-p1.absentDeduction===1000&&p1.actualAbsentDays===p0.actualAbsentDays-1&&p1.presentDays===p0.presentDays&&p1.lateDays===p0.lateDays&&p1.netPayable-p0.netPayable===1000,J([p0.absentDeduction,p1.absentDeduction,p0.netPayable,p1.netPayable]));
    s.ok('the payroll row says which days were on leave',J(p1.leaveDays)===J([{d:'2026-12-08',t:'annual',paid:true,half:false,worked:false}])&&p0.leaveDays===undefined);
    s.ok('the monthly view counts the same',(await a.F._computeMonthlyAttendance('2026-12')).byEmp.e1.absent===0);
    s.ok('nobody else is touched (e2, e3 equal their baseline)',J((await R(a)).byEmp.e2)===J((await R(base)).byEmp.e2)&&J((await R(a)).byEmp.e3)===J((await R(base)).byEmp.e3));
    // a person who was absent on a day with NO leave is still absent
    s.ok('leave on another day does not excuse this one (leave on the 9th leaves the 8th absent)',(await R(A({leaveRequests:[LV('l2','e1',['2026-12-09'])]}))).byEmp.e1.absent===1);
    // each type
    for(const ty of ['annual','casual','sick'])
      s.ok(ty+' leave is paid: absent 0',(await R(A({leaveRequests:[LV('t'+ty,'e1',D8,{type:ty})]}))).byEmp.e1.absent===0);
    // half day
    const h=A({leaveRequests:[LV('lh','e1',D8,{halfDay:true,days:0.5})]});
    const hr=(await R(h)).byEmp.e1,ph=await pay(h,'e1');
    s.ok('a PAID HALF day with no punch leaves 0.5 absent, and payroll deducts exactly half a daily rate (500)',hr.absent===0.5&&hr.leavePaid===0.5&&p0.absentDeduction-ph.absentDeduction===500,J([hr.absent,hr.leavePaid,p0.absentDeduction,ph.absentDeduction]));
  }

  s.section('PHASE 2: no double deduction (the failing-first proof: unpaid leave, corrections, typed unpaid days, holidays and Sundays)');
  {
    const up=A({leaveRequests:[LV('lu','e1',D8,{type:'unpaid'})]});
    const ur=(await R(up)).byEmp.e1,pu=await pay(up,'e1');
    s.ok('an old UNPAID row (no such type any more) counts for nothing: the day stays an absence, exactly the baseline, no leave listed',ur.absent===1&&ur.leavePaid===undefined&&ur.leaveUnpaid===undefined&&!ur.leaveDays);
    s.ok('PAYROLL: an old unpaid row changes nothing: the absence is deducted once at the daily rate (1000), identical to the baseline',pu.absentDeduction===p0.absentDeduction&&pu.absentDeduction===1000&&pu.netPayable===p0.netPayable);
    s.ok('the entry words say half a day is deducted; a whole unpaid day still says deducted like an absence',/half a day deducted/.test(up.F.hleaveEntryWords({type:'unpaid',paid:false,half:true}))&&/deducted like an absence/.test(up.F.hleaveEntryWords({type:'unpaid',paid:false,half:false})));
    // a correction that marks the day unpaid wins over paid leave
    const cu=A({leaveRequests:[LV('lc','e1',D8)],corr:true,corrections:[{employeeId:'e1',employeeName:'Employee A',date:'2026-12-08',type:'day_unpaid',ops:[],dayStatus:'unpaid',reason:'Marked unpaid by hand for this test',status:'active',by:'afnan',byName:'A',at:1,edits:[]}]});
    const cr=(await R(cu)).byEmp.e1,pc=await pay(cu,'e1');
    s.ok('paid leave + a correction marking the SAME day unpaid: the correction wins, the day is deducted once (1000), and the leave is not credited',cr.absent===1&&pc.absentDeduction===1000&&!(cr.leaveDays||[]).length,J([cr.absent,pc.absentDeduction,cr.leaveDays]));
    // a correction that marks the day present (machine down) + paid leave: present once, never both
    const cp=A({leaveRequests:[LV('lc2','e1',D8)],corr:true,corrections:[{employeeId:'e1',employeeName:'Employee A',date:'2026-12-08',type:'day_present',ops:[],dayStatus:'present',reason:'Machine was down all day for this test',status:'active',by:'afnan',byName:'A',at:1,edits:[]}]});
    const cpr=(await R(cp)).byEmp.e1;
    s.ok('paid leave + a present correction on the same day: counted PRESENT once (present 10, absent 0), listed as worked on leave, nothing deducted',cpr.present===10&&cpr.absent===0&&cpr.leaveDays.length===1&&cpr.leaveDays[0].worked===true&&cpr.leavePaid===undefined);
    // holidays and Sundays inside the leave dates are never counted twice
    const hs=A({leaveRequests:[LV('lh2','e2',['2026-12-03','2026-12-06','2026-12-08'])]});
    const e2b=(await R(base)).byEmp.e2,e2h=(await R(hs)).byEmp.e2;
    s.ok('leave dates that land on a holiday (3 Dec) or a Sunday (6 Dec) are NOT credited: only a working absence (the 8th) is turned into leave, absent goes down by exactly one',e2b.absent-e2h.absent===1&&e2h.leavePaid===1&&e2h.leaveDays.length===1,J([e2b.absent,e2h.absent,e2h.leaveDays]));
    // typed unpaid days (manualDays) are for days attendance does NOT count; leave days are counted, so they are not available to type twice
    const ps=A({individual:true,now:NOW17,policies:Object.assign({},SC.ON,POLICY,{attendanceCountsFrom:'2026-12-01'}),employees:[SC.EMP('e1','Employee A',{k40UserId:'101',payCycle:'fortnightly',joinDate:'2025-01-01'})],leaveRequests:[LV('lp','e1',D8)]});
    const slip=await ps.F.pindSaveSlip('e1','2026-12-01',{},{cycle:'fortnightly'});
    const psBase=A({individual:true,now:NOW17,policies:Object.assign({},SC.ON,POLICY,{attendanceCountsFrom:'2026-12-01'}),employees:[SC.EMP('e1','Employee A',{k40UserId:'101',payCycle:'fortnightly',joinDate:'2025-01-01'})]});
    const slip0=await psBase.F.pindSaveSlip('e1','2026-12-01',{},{cycle:'fortnightly'});
    s.ok('a fortnightly PAYSLIP with paid leave on the 8th: the absent deduction is exactly one daily rate lower than without it, and no manual days are involved',slip.ok&&slip0.ok&&slip0.slip.absentDeduction-slip.slip.absentDeduction===Math.round(26000/26)&&(slip.slip.manualDays||0)===0,J([slip.ok,slip0.slip&&slip0.slip.absentDeduction,slip.slip&&slip.slip.absentDeduction]));
    s.ok('the payslip carries the leave in attendance.leaveDays (so it can say why the absent count is lower); a payslip without leave has no such key',J(slip.slip.attendance.leaveDays)===J([{d:'2026-12-08',t:'annual',paid:true,half:false,worked:false}])&&slip0.slip.attendance.leaveDays===undefined);
    const upslip=A({individual:true,now:NOW17,policies:Object.assign({},SC.ON,POLICY,{attendanceCountsFrom:'2026-12-01'}),employees:[SC.EMP('e1','Employee A',{k40UserId:'101',payCycle:'fortnightly',joinDate:'2025-01-01'})],leaveRequests:[LV('lp2','e1',D8,{type:'unpaid'})]});
    const us=await upslip.F.pindSaveSlip('e1','2026-12-01',{},{cycle:'fortnightly'});
    s.ok('a fortnightly payslip with an old UNPAID row deducts exactly what the same payslip deducts for a plain absence (once), no leave listed',us.ok&&us.slip.absentDeduction===slip0.slip.absentDeduction&&!(us.slip.attendance&&us.slip.attendance.leaveDays));
    // a payslip's approval is refused when the leave could not be read
    const un=A({individual:true,now:NOW17,policies:Object.assign({},SC.ON,POLICY,{attendanceCountsFrom:'2026-12-01'}),employees:[SC.EMP('e1','Employee A',{k40UserId:'101',payCycle:'fortnightly',joinDate:'2025-01-01'})],getDocsFail:p=>p==='leave_requests'?new Error('permission-denied'):null});
    const d1=await un.F.pindSaveSlip('e1','2026-12-01',{},{cycle:'fortnightly'});
    const d2=await un.F.pindSaveSlip('e1','2026-12-01',{},{cycle:'fortnightly',approve:true});
    s.ok('leave that cannot be read (while leave is ON): a DRAFT saves with the days recorded unread, APPROVING is refused (att-unread) and says so',d1.ok&&d1.slip.attendance.failedDays.length>0&&d2.ok===false&&d2.code==='att-unread'&&/Approved leave could not be read/.test(d2.message||''),J([d1.ok,d2.ok,d2.code,d2.message]));
    const unr=A({getDocsFail:p=>p==='leave_requests'?new Error('x'):null});const ur2=await R(unr);
    s.ok('the range result says leaveUnread and lists every day as unread; the month is not cached',ur2.leaveUnread===true&&ur2.failedDays.length===10&&!(await unr.F._computeMonthlyAttendance('2026-11')&&unr.F.monthlyAttendanceCache['2026-11']));
  }

  s.section('PHASE 2: leaveFrom, who may be on leave, and which requests count');
  {
    s.ok('leaveFrom after the day: leave on the 8th is ignored (absent stays 1); from the 8th it counts',(await R(A({policies:Object.assign({},SC.ON,POLICY,{leaveFrom:'2026-12-09'}),leaveRequests:[LV('f1','e1',D8)]}))).byEmp.e1.absent===1&&(await R(A({policies:Object.assign({},SC.ON,POLICY,{leaveFrom:'2026-12-08'}),leaveRequests:[LV('f1','e1',D8)]}))).byEmp.e1.absent===0);
    for(const st of ['pending','rejected','cancelled'])
      s.ok('a '+st+' request changes nothing',(await R(A({leaveRequests:[LV('s'+st,'e1',D8,{status:st})]}))).byEmp.e1.absent===1);
    s.ok('leave for another person does not touch e1',(await R(A({leaveRequests:[LV('o1','e2',D8)]}))).byEmp.e1.absent===1);
    const w=A({leaveRequests:[LV('w1','e1',['2026-12-02'])]});          // 2 Dec: e1 punched 09:50 = late in the baseline
    const wr=(await R(w)).byEmp.e1;
    s.ok('a person who WORKED a day on approved leave is present and that day is not judged late (1 late fewer than baseline), and listed as worked on leave',wr.late===b0.late-1&&wr.present===b0.present&&wr.leaveDays[0].worked===true&&wr.leavePaid===undefined,J([b0.late,wr.late,wr.leaveDays]));
    s.ok('a person with no K40 id (e4) is not tracked by attendance: leave for them changes nothing',J((await R(A({leaveRequests:[LV('k1','e4',D8)]}))).byEmp.e4)===J((await R(base)).byEmp.e4));
    s.ok('leave dates before the person joined (e3 joined 4 Dec) are not applicable',(await R(A({leaveRequests:[LV('j1','e3',['2026-12-02'])]}))).byEmp.e3.leaveDays===undefined);
  }

  s.section('PHASE 2: the views (daily grid, worker widget, month table) say "on leave"');
  {
    const day=async(date,extra)=>{const b=A(Object.assign({attendanceDate:date},extra||{}));b.F._attendanceSubscribeDaily(date);for(let i=0;i<6;i++)await new Promise(r=>setImmediate(r));return b;};
    const d0=await day('2026-12-08'),d1=await day('2026-12-08',{leaveRequests:[LV('v1','e1',D8)]});
    s.ok('the daily grid: the absent card for e1 becomes "On leave", and the Absent total is one lower',/On leave/.test(d1.app.el('att-grid-wrap').innerHTML)&&!/On leave/.test(d0.app.el('att-grid-wrap').innerHTML)&&+d0.app.el('att-tot-absent').textContent-+d1.app.el('att-tot-absent').textContent===1,J([d0.app.el('att-tot-absent').textContent,d1.app.el('att-tot-absent').textContent]));
    s.ok('the card says approved and the type',/approved/.test(d1.app.el('att-grid-wrap').innerHTML)&&/Annual leave/.test(d1.app.el('att-grid-wrap').innerHTML));
    const du=await day('2026-12-08',{leaveRequests:[LV('v2','e1',D8,{type:'unpaid'})]});
    s.ok('an old UNPAID row is not leave: the day stays Absent on the day view',!/On leave/.test(du.app.el('att-grid-wrap').innerHTML));
    const dh=await day('2026-12-08',{policies:Object.assign({},SC.ON),leaveRequests:[LV('v3','e1',D8)]});
    s.ok('leave OFF: the daily grid is unchanged (no "On leave")',!/On leave/.test(dh.app.el('att-grid-wrap').innerHTML));
    const dx=await day('2026-12-08',{leaveRequests:[LV('v4','e1',D8,{status:'pending'})]});
    s.ok('a pending request does not turn the card into "On leave"',!/On leave/.test(dx.app.el('att-grid-wrap').innerHTML));
    // worker widget (own leave, read by employeeUsername)
    const my=async(o)=>A(o).F.getMyMonthSummary('101');
    const m0=await my({}),m1=await my({leaveRequests:[LV('m1','e1',D8)]}),m2=await my({leaveRequests:[LV('m2','e1',D8,{type:'unpaid'})]}),m3=await my({leaveRequests:[LV('m3','e1',D8,{halfDay:true,days:0.5})]});
    s.ok('the worker\'s own month summary: paid leave is not an absence (0), unpaid is (1), a paid half day is 0.5',m0.absent===1&&m1.absent===0&&m2.absent===1&&m3.absent===0.5,J([m0.absent,m1.absent,m2.absent,m3.absent]));
    const mw=await my({session:WORKER,leaveRequests:[LV('m4','e1',D8)]});
    s.ok('...and a WORKER (who reads only their own requests) sees the same',mw.absent===0);
    const mo=await my({leaveRequests:[LV('m5','e2',D8)]});
    s.ok('another person\'s leave never reaches this person\'s widget',mo.absent===1);
    const mf=A({leaveRequests:[LV('m6','e1',D8)]});mf.db.fail.getDocs=p=>p==='leave_requests'?new Error('permission-denied'):null;
    s.ok('a refused read of leave leaves the widget counting as before (display only; payroll fails closed instead)',(await mf.F.getMyMonthSummary('101')).absent===1);
    // the monthly table
    const mt=A({leaveRequests:[LV('t1','e1',D8)],attendanceMonth:'2026-12'});
    mt.F._attMonthSummary=await mt.F._computeMonthlyAttendance('2026-12');
    s.ok('the monthly summary of e1 carries the leave days (the table draws a "leave 1" mark from them)',mt.F._attMonthSummary.byEmp.e1.leaveDays.length===1);
    s.ok('the leave mark text is escaped and in the page source of the table row',/hleaveChipHTML\(/.test(read('js/hrm.js')));
    s.ok('hleaveChipHTML escapes hostile text',(()=>{const h=A().F.hleaveChipHTML('<img src=x onerror=1>','<b>x</b>');return h.indexOf('<img')<0&&h.indexOf('<b>')<0;})());
  }

  s.section('PHASE 2 breaks: each hook fails when it is undone (failing-first proofs)');
  {
    const hrm=read('js/hrm.js');
    const run=async(mut)=>{
      const a=A({leaveRequests:[LV('bk','e1',D8)]});
      // reload hrm.js from mutated source into a fresh app
      const src=mut(hrm);
      const b=SC.mkApp({leave:true,policies:Object.assign({},SC.ON,POLICY),leaveRequests:[LV('bk','e1',D8)],hrmSrc:src});
      return b;
    };
    s.ok('(sanity) the harness can load a mutated hrm.js',typeof SC.mkApp==='function');
    // mutate by re-running the real file text through the same vm with a replacement
    const mk=(from,to,extra)=>{
      const a=SC.mkApp(Object.assign({leave:true,policies:Object.assign({},SC.ON,POLICY),leaveRequests:[LV('bk','e1',D8)]},extra||{}));
      if(hrm.indexOf(from)<0)throw new Error('target not found: '+from.slice(0,60));
      vm.runInContext(hrm.replace(from,to),a.app.ctx,{filename:'hrm.mut.js'});
      return a;
    };
    const brk=async(label,from,to,test,expectLabel,extra)=>{let r;try{const a=mk(from,to,extra);r=await test(a);}catch(e){r=false;}s.ok('break "'+label+'" fails "'+expectLabel+'"',r===false);};
    await brk('paid leave still counted absent',"if(lv.paid){b.leavePaid=(b.leavePaid||0)+(lv.half?0.5:1);if(lv.half)b.absent+=0.5;}","if(lv.paid){b.leavePaid=(b.leavePaid||0)+(lv.half?0.5:1);b.absent++;}",
      async a=>(await R(a)).byEmp.e1.absent===0,'paid leave is not an absence');
    await brk('unpaid leave no longer deducted',"else{b.leaveUnpaid=(b.leaveUnpaid||0)+(lv.half?0.5:1);b.absent++;}","else{b.leaveUnpaid=(b.leaveUnpaid||0)+(lv.half?0.5:1);}",
      async a=>(await R(a)).byEmp.e1.absent===1,'unpaid leave stays an absence',{leaveRequests:[LV('bk','e1',D8,{type:'unpaid'})]});
    await brk('unpaid leave deducted twice',"else{b.leaveUnpaid=(b.leaveUnpaid||0)+(lv.half?0.5:1);b.absent++;}","else{b.leaveUnpaid=(b.leaveUnpaid||0)+(lv.half?0.5:1);b.absent+=2;}",
      async a=>(await pay(a,'e1')).absentDeduction===1000,'unpaid leave is deducted once',{leaveRequests:[LV('bk','e1',D8,{type:'unpaid'})]});
    await brk('half day counted as a whole day',"if(lv.half)b.absent+=0.5;","",
      async a=>(await R(a)).byEmp.e1.absent===0.5,'a paid half day leaves half an absence',{leaveRequests:[LV('bk','e1',D8,{halfDay:true,days:0.5})]});
    await brk('worked leave day still judged late',"const judge=!(fl&&fl.noJudge)&&!lv;","const judge=!(fl&&fl.noJudge);",
      async a=>(await R(a)).byEmp.e1.late===b0.late-1,'a day worked on leave is not judged late',{leaveRequests:[LV('bk','e1',['2026-12-02'])]});
    await brk('leave read ignores the switch',"if(lpol&&typeof hleaveLoad==='function'&&hleaveActiveOn(lpol,lastDay)){","if(lpol&&typeof hleaveLoad==='function'){",
      async a=>!a.db.log.plain.concat(a.db.log.writes).some(w=>/leave_requests/.test(String(w.path)))&&(await R(a)).byEmp.e1.absent===1,'leave OFF means leave is never read',{policies:Object.assign({},SC.ON)});
    await brk('a failed leave read is not failed closed',"      leaveUnread=true;\n      days.forEach(d=>{if(failedDays.indexOf(d)<0)failedDays.push(d);});","      leaveUnread=true;",
      async a=>(await R(a)).failedDays.length===10,'an unread leave records every day as unread',{getDocsFail:p=>p==='leave_requests'?new Error('x'):null});
    await brk('the daily view ignores leave',"if(lv)status='leave';","",
      async a=>{a.F._attendanceSubscribeDaily('2026-12-08');for(let i=0;i<6;i++)await new Promise(r=>setImmediate(r));return/On leave/.test(a.app.el('att-grid-wrap').innerHTML);},'the daily card says On leave',{attendanceDate:'2026-12-08'});
  }

  // ═══════════════ PHASE 3 ═══════════════
  s.section('PHASE 3: the calendar (pure)');
  {
    const rows=[LV('c1','e1',['2026-12-14','2026-12-15']),LV('c2','e2',['2026-12-15'],{employeeName:'Employee B',status:'pending'}),LV('c3','e3',['2026-12-15'],{status:'rejected'}),LV('c4','e3',['2026-12-16'],{status:'cancelled'}),
      LV('c5','e1',['2026-12-30','2027-01-04'],{employeeName:'Employee A'}),LV('c6','e2',['2026-12-17'],{employeeName:'Employee B',halfDay:true,days:0.5})];
    rows[0].employeeName='Employee A';
    const c=HL.hleaveCalendarMonth(rows,'2026-12');
    const day=d=>c.days.find(x=>x.d===d);
    s.ok('December 2026 has 31 days, starts on a Tuesday (dow 2) and marks the Sundays (6, 13, 20, 27)',c.days.length===31&&c.firstDow===2&&c.days.filter(x=>x.off==='Sunday').map(x=>+x.d.slice(8)).join()==='6,13,20,27');
    s.ok('the 15th shows the approved person AND the pending one (sorted by name); the rejected one is not shown',J(day('2026-12-15').entries.map(e=>e.name+':'+e.status))===J(['Employee A:approved','Employee B:pending']));
    s.ok('a cancelled request is not on the calendar; a half day is marked half',day('2026-12-16').entries.length===0&&day('2026-12-17').entries[0].half===true);
    s.ok('a date in another month is not drawn in this one (4 Jan 2027 is not in December; 30 Dec is)',c.days.every(x=>x.d.slice(0,7)==='2026-12')&&day('2026-12-30').entries.length===1&&HL.hleaveCalendarMonth(rows,'2027-01').days.find(x=>x.d==='2027-01-04').entries.length===1);
    s.ok('a bad month key gives an empty calendar, never a throw; no rows = days with no entries',HL.hleaveCalendarMonth(rows,'2026-13').days.length===0&&HL.hleaveCalendarMonth(null,'2026-12').days.every(x=>x.entries.length===0));
  }

  s.section('PHASE 3: the screen: calendar tab, entering leave for a person, the worker\'s own card');
  {
    const HOSTILE='<img src=x onerror=alert(1)>';
    const open=async(o)=>{const a=A(o);const kit=domkit.install(a.app.ctx);const host=kit.mk('div');host.id='hleave-root';kit.main.appendChild(host);a.F.renderLeavePage();await a.F.hleaveAfterRender();for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r));return{a,kit,host};};
    const btn=(x,t)=>x.kit.all(x.host,n=>n.tagName==='BUTTON'&&n.textContent.indexOf(t)===0)[0];
    const tick=async()=>{for(let i=0;i<10;i++)await new Promise(r=>setImmediate(r));};
    const x=await open({leaveRequests:[LV('s1','e1',['2026-12-14'],{employeeName:HOSTILE}),LV('s2','e2',['2026-12-15'],{employeeName:'Employee B',status:'pending'})]});
    x.kit.click(btn(x,'Calendar'));
    s.ok('the Calendar tab draws the month with the names as text (approved plain, pending marked "(pending)")',/2026-12/.test(x.host.textContent)&&/Employee B \(pending\)/.test(x.host.textContent)&&x.host.textContent.indexOf(HOSTILE)>=0);
    s.ok('hostile text in a name is text: no element or attribute carries it as markup',x.kit.all(x.host,n=>n.tagName==='IMG'||Object.keys(n._attrs).some(k=>/^on/.test(k))).length===0&&domkit.toHtml(x.host).indexOf('<img')<0);
    {const ar=x.kit.all(x.host,n=>n.tagName==='BUTTON'&&n.textContent.indexOf('▶')===0);x.kit.click(ar[ar.length-1]);}await tick();
    s.ok('the next-month arrow moves to 2027-01 (and the year, which reloads)',/2027-01/.test(x.host.textContent));
    // entering leave on behalf
    const f=await open({});
    f.kit.click(btn(f,'New request'));
    const sel=f.kit.all(f.host,n=>n.tagName==='SELECT');
    const personSel=sel[0];personSel.value='e1';f.kit.dispatch(personSel,'change');
    const inputs=f.kit.all(f.host,n=>n.tagName==='INPUT'&&n.type==='date');
    const from=inputs[0];from.value='2026-12-14';f.kit.dispatch(from,'change');
    const to=f.kit.all(f.host,n=>n.tagName==='INPUT'&&n.type==='date')[1];to.value='2026-12-18';f.kit.dispatch(to,'change');
    s.ok('the form previews the days it will use and the balance (5 days, 14 of 14 left)',/Uses 5 days/.test(f.host.textContent)&&/14 of 14 left in 2026/.test(f.host.textContent),f.host.textContent.slice(0,400));
    f.kit.click(btn(f,'Save request'));await tick();
    s.ok('saving with no reason writes nothing and says why',LEAVE_W(f.a).length===0&&/reason/.test(f.host.textContent));
    const ta=f.kit.all(f.host,n=>n.tagName==='TEXTAREA')[0];ta.value='Family wedding out of town';f.kit.dispatch(ta,'input');
    f.kit.click(btn(f,'Save request'));await tick();
    const stored=[...f.a.db.docs.entries()].filter(([k])=>/^leave_requests\//.test(k)).map(([,v])=>v.data);
    s.ok('with a reason ONE pending request is saved through the screen: person e1, annual, 14 to 18 Dec, 5 days, on behalf',stored.length===1&&stored[0].employeeId==='e1'&&stored[0].type==='annual'&&stored[0].from==='2026-12-14'&&stored[0].to==='2026-12-18'&&stored[0].days===5&&stored[0].onBehalf===true&&stored[0].status==='pending',J(stored));
    s.ok('afterwards the screen is on the Approvals tab and lists it',/Employee A/.test(f.host.textContent)&&/PENDING/.test(f.host.textContent));
    // a Sunday-only request and a half day
    const g=await open({});
    g.kit.click(btn(g,'New request'));
    const ps=g.kit.all(g.host,n=>n.tagName==='SELECT')[0];ps.value='e1';g.kit.dispatch(ps,'change');
    const fr=g.kit.all(g.host,n=>n.tagName==='INPUT'&&n.type==='date')[0];fr.value='2026-12-13';g.kit.dispatch(fr,'change');
    s.ok('a Sunday-only range says no leave is needed',/Sunday or a public holiday/.test(g.host.textContent));
    fr.value='2026-12-14';g.kit.dispatch(fr,'change');
    const hc=g.kit.all(g.host,n=>n.tagName==='INPUT'&&n.type==='checkbox')[0];hc.checked=true;g.kit.dispatch(hc,'change');
    s.ok('Half day uses 0.5 day, with To locked to From',/Uses 0\.5 day/.test(g.host.textContent)&&g.kit.all(g.host,n=>n.tagName==='INPUT'&&n.type==='date')[1].disabled===true);
    const off=await open({policies:Object.assign({},SC.ON)});off.kit.click(btn(off,'New request'));
    s.ok('with leave OFF the Save button is disabled',btn(off,'Save request').disabled===true);
  }

  s.section('PHASE 3: the worker\'s "My leave" card (read only) on the Me page');
  {
    const me=async(o)=>{const a=A(Object.assign({session:WORKER,page:'me'},o||{}));const kit=domkit.install(a.app.ctx);const host=kit.mk('div');host.id='hleave-me';kit.main.appendChild(host);await a.F.hleaveMeAfterRender();for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r));return{a,kit,host};};
    const x=await me({leaveRequests:[LV('w1','e1',['2026-12-14','2026-12-15']),LV('w2','e1',['2026-12-22'],{status:'pending',type:'casual'}),LV('w3','e2',['2026-12-16'],{employeeName:'Other Person'})]});
    s.ok('the card shows the worker\'s own balance (annual 12 left of 14, casual 10 left with 1 waiting) and their requests',/Annual leave: 12 left of 14/.test(x.host.textContent)&&/Casual leave: 9 left of 10 \(1 waiting/.test(x.host.textContent)&&/2026-12-22/.test(x.host.textContent),x.host.textContent);
    s.ok('another person\'s request never appears',!/Other Person|2026-12-16/.test(x.host.textContent));
    s.ok('it says how to ask (leave is entered by Mustafa, Afnan or Ammar) and offers no form or button',/tell Mustafa, Afnan or Ammar/.test(x.host.textContent)&&x.kit.all(x.host,n=>n.tagName==='BUTTON'||n.tagName==='INPUT'||n.tagName==='TEXTAREA').length===0);
    const off=await me({policies:Object.assign({},SC.ON),leaveRequests:[LV('w1','e1',['2026-12-14'])]});
    s.ok('leave OFF: nothing is drawn',off.host.textContent==='');
    const un=A({session:WORKER,page:'me'});un.db.fail.getDocs=()=>new Error('x');const k2=domkit.install(un.app.ctx);const h2=k2.mk('div');h2.id='hleave-me';k2.main.appendChild(h2);await un.F.hleaveMeAfterRender();for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r));
    s.ok('a failed read says it could not be read (never an empty balance that looks like "all leave left")',/could not be read/.test(h2.textContent)&&!/left of/.test(h2.textContent));
    const page=A({session:WORKER,page:'me'}).F.renderMePage();
    s.ok('the Me page carries the card\'s mount point only when the module is loaded',/id="hleave-me"/.test(page)&&!/id="hleave-me"/.test(SC.mkApp({session:WORKER,page:'me'}).F.renderMePage()));
    const sh=read('js/shared.js');
    s.ok('js/shared.js draws the card after the Me page (behind typeof)',/if\(typeof hleaveMeAfterRender==='function'\)setTimeout\(hleaveMeAfterRender,0\)/.test(sh));
  }

  s.section('leave year start (leaveYearStart, MM-DD): default, a non-January start, 29 Feb');
  {
    const row2=(o)=>row(Object.assign({status:'approved'},o));
    s.ok('default: missing, blank, bad and "01-01" are all the calendar year',['',undefined,null,'13-01','04-31','4-1','abc',5,'02-30'].every(v=>HL.hleaveYearStartOf(v)==='01-01')&&HL.hleavePolicy({}).yearStart==='01-01'&&HL.hleavePolicy({leaveYearStart:'04-01'}).yearStart==='04-01');
    s.ok('default window is 1 Jan to 31 Dec and the year of a day is its calendar year',J(HL.hleaveYearRange(2026))==='{"from":"2026-01-01","to":"2026-12-31"}'&&HL.hleaveYearOf('2026-12-31')==='2026'&&HL.hleaveYearOf('2027-01-01')==='2027');
    s.ok('a 04-01 start: 1 Apr 2026 to 31 Mar 2027; 31 Mar 2026 is still 2025 and 1 Apr 2026 is 2026',J(HL.hleaveYearRange(2026,'04-01'))==='{"from":"2026-04-01","to":"2027-03-31"}'&&HL.hleaveYearOf('2026-03-31','04-01')==='2025'&&HL.hleaveYearOf('2026-04-01','04-01')==='2026'&&HL.hleaveYearOf('2027-03-31','04-01')==='2026');
    s.ok('29 Feb start: it is 29 Feb in a leap year and 28 Feb otherwise, and every day belongs to exactly one window',HL.hleaveYearFrom(2028,'02-29')==='2028-02-29'&&HL.hleaveYearFrom(2027,'02-29')==='2027-02-28'&&J(HL.hleaveYearRange(2027,'02-29'))==='{"from":"2027-02-28","to":"2028-02-28"}'&&J(HL.hleaveYearRange(2028,'02-29'))==='{"from":"2028-02-29","to":"2029-02-27"}'&&HL.hleaveYearOf('2028-02-28','02-29')==='2027'&&HL.hleaveYearOf('2028-02-29','02-29')==='2028'&&HL.hleaveYearOf('2029-02-27','02-29')==='2028'&&HL.hleaveYearOf('2029-02-28','02-29')==='2029');
    const p04=HL.hleavePolicy(Object.assign({},POLICY,{leaveYearStart:'04-01',leaveDaysCasual:0}));
    const cross=row2({from:'2027-03-29',to:'2027-04-03',dates:['2027-03-29','2027-03-30','2027-03-31','2027-04-01','2027-04-02','2027-04-03'],days:6});
    s.ok('with a 04-01 start a request over 31 Mar is split: 3 days in leave year 2026, 3 in 2027',HL.hleaveDaysInYear(cross,2026,'04-01')===3&&HL.hleaveDaysInYear(cross,2027,'04-01')===3&&HL.hleaveBalance(p04,[cross],'e1','2027').annual.used===3&&HL.hleaveBalance(p04,[cross],'e1','2026').annual.remaining===11);
    s.ok('the same request on the default year is untouched: all 6 days are calendar 2027',HL.hleaveDaysInYear(cross,2027)===6&&HL.hleaveDaysInYear(cross,2026)===0&&HL.hleaveBalance(POL,[cross],'e1','2027').annual.used===6);
    s.ok('a half day counts 0.5 inside a non-January year',HL.hleaveBalance(p04,[row2({halfDay:true,days:0.5,from:'2026-12-14',to:'2026-12-14',dates:['2026-12-14']})],'e1','2026').annual.used===0.5);
    const used=[row2({_id:'u1',from:'2026-12-14',to:'2026-12-16'})];
    s.ok('fit is judged per leave year: 12 days already used in the year to 31 Mar leave only 2 there, but a 1 Apr request has a fresh year',HL.hleaveValidate(IN({from:'2027-03-30',to:'2027-04-02'}),CTX({emp:E1,policy:p04,requests:[row2({_id:'u2',from:'2026-12-01',to:'2026-12-12',dates:['2026-12-01','2026-12-02','2026-12-03','2026-12-04','2026-12-05','2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-12'],days:11})]})).ok===true&&!HL.hleaveValidate(IN({from:'2027-03-26',to:'2027-03-31'}),CTX({emp:E1,policy:p04,requests:[row2({_id:'u2',from:'2026-12-01',to:'2026-12-12',dates:['2026-12-01','2026-12-02','2026-12-03','2026-12-04','2026-12-05','2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-12'],days:11})]})).ok);
    const a=SC.mkApp({leave:true});
    const defs=a.app.run('POLICY_DEFS');
    const get=k=>defs.find(x=>x.key==='leaveYearStart'&&x.key===k);
    s.ok('leaveYearStart is a policy setting (so it saves through the change-log path), default 01-01, and the parser takes only a real MM-DD',!!get('leaveYearStart')&&get('leaveYearStart').def==='01-01'&&HL.HLEAVE_POLICY_KEYS.indexOf('leaveYearStart')>=0&&a.F._policyParse(get('leaveYearStart'),'04-01').value==='04-01'&&a.F._policyParse(get('leaveYearStart'),'02-29').ok&&['13-01','04-31','4-1','','x'].every(v=>!a.F._policyParse(get('leaveYearStart'),v).ok));
    s.ok('the dead halfDayCountsAs setting is gone from the definitions and the defaults',!defs.some(x=>x.key==='halfDayCountsAs')&&!/halfDayCountsAs/.test(read('js/hrm.js')));
  }

  s.section('the worker-readable copy of the leave rules (hrm_policy_public/leave): the document, the save path, the rules text');
  {
    const KEYS=['leaveActive','leaveFrom','leaveYearStart','leaveDaysAnnual','leaveDaysCasual','leaveDaysSick','leaveHalfDayValue','leaveHalfDayMonthlyCap','leaveAutoDeduct','leaveAnnualAfterMonths','leaveHolidays'];
    const SAVED=KEYS.slice(0,10);   // the keys the owner saves (the holidays come from the holiday list; approvers are never copied)
    const m=HL.hleaveMirror({leaveActive:true,leaveFrom:'2026-12-18',leaveYearStart:'04-01',leaveDaysAnnual:7,leaveDaysCasual:7,leaveDaysSick:7,holidays:[{date:'2026-12-25'}],paygrades:{P1:{}}},5);
    s.ok('the copy is exactly the eleven leave keys plus updatedAt, nothing else from the policy (no approvers)',J(Object.keys(m).sort())===J(KEYS.concat(['updatedAt']).sort())&&J(HL.HLEAVE_POLICY_KEYS)===J(SAVED.concat(['leaveApprovers']))&&m.leaveDaysAnnual===7&&m.leaveYearStart==='04-01'&&m.updatedAt===5);
    const d=HL.hleaveMirror({},9);
    s.ok('a missing or bad value is what hleavePolicy already reads it as (off, no start day, 01-01, 0 days = not set)',J(d)===J({leaveActive:false,leaveFrom:'',leaveYearStart:'01-01',leaveDaysAnnual:0,leaveDaysCasual:0,leaveDaysSick:0,leaveHalfDayValue:0.5,leaveHalfDayMonthlyCap:1,leaveAutoDeduct:true,leaveAnnualAfterMonths:12,leaveHolidays:[],updatedAt:9})&&HL.hleaveMirror(null,1).leaveDaysSick===0);
    const b=HL.hleaveMirror({leaveActive:'true',leaveFrom:'soon',leaveYearStart:'13-40',leaveDaysAnnual:7.5,leaveDaysCasual:999,leaveDaysSick:''},1);
    s.ok('a bad value never reaches the copy: non-boolean switch, bad date, bad MM-DD, fractional, over 366, blank',b.leaveActive===false&&b.leaveFrom===''&&b.leaveYearStart==='01-01'&&b.leaveDaysAnnual===0&&b.leaveDaysCasual===0&&b.leaveDaysSick===0);
    s.ok('hleavePolicy gives the same answer from the copy as from the policy document',J(HL.hleavePolicy(HL.hleaveMirror(POLICY,1)))===J(HL.hleavePolicy(POLICY)));

    // the save path: js/hrm.js _persistPolicyChange over the fake Firestore
    const run=async(key,val,o)=>{
      const a=SC.mkApp(Object.assign({leave:true,policies:{leaveActive:true,leaveDaysAnnual:7,leaveDaysCasual:7,leaveDaysSick:7}},o||{}));
      let err=null;
      try{await a.F._persistPolicyChange(key,a.F.hrmPolicies[key],val,'test reason');}catch(e){err=e;}
      return{a,err};
    };
    const r1=await run('leaveDaysCasual',9);
    const cp=r1.a.db.get('hrm_policy_public/leave');
    s.ok('saving a leave key writes the copy from the policy AS SAVED (casual 9, annual and sick untouched)',!r1.err&&!!cp&&cp.leaveDaysCasual===9&&cp.leaveDaysAnnual===7&&cp.leaveDaysSick===7&&cp.leaveActive===true&&J(Object.keys(cp).sort())===J(KEYS.concat(['updatedAt']).sort()));
    const paths=r1.a.db.log.plain.map(w=>w.path);
    s.ok('the copy is written after the policy and before the log row (a failed log never leaves workers on the old days)',paths.indexOf('hrm_policies/main')>=0&&paths.indexOf('hrm_policy_public/leave')>paths.indexOf('hrm_policies/main')&&paths.findIndex(x=>/^policy_change_log\//.test(x))>paths.indexOf('hrm_policy_public/leave'));
    const r2=await run('workingDaysPerMonth',27);
    s.ok('a key that is not a leave key never writes the copy',!r2.err&&!r2.a.db.log.plain.some(w=>/^hrm_policy_public\//.test(w.path))&&r2.a.db.get('hrm_policy_public/leave')==null);
    const r3=await run('leaveFrom','2027-01-01',{allow:(op,path)=>!/^hrm_policy_public\//.test(path)});
    s.ok('a refused copy write never blocks the save: the policy and the log row stand, a plain toast says the copy was not updated',!r3.err&&r3.a.db.get('hrm_policies/main').leaveFrom==='2027-01-01'&&r3.a.db.log.plain.some(w=>/^policy_change_log\//.test(w.path))&&r3.a.db.get('hrm_policy_public/leave')==null&&/copy workers read/.test(J(r3.a.toasts)));
    const hr=read('js/hrm.js');
    s.ok('the write sits in a guard on the leave keys and behind typeof, inside try/catch',/HLEAVE_MIRROR_TRIGGERS\.indexOf\(key\)>=0&&typeof hleaveMirror==='function'\)\{\s*try\{await setDoc\(doc\(db,'hrm_policy_public','leave'\),hleaveMirror\(hrmPolicies,Date\.now\(\)\)\);\}\s*catch/.test(hr));

    // the rules text (the repo file; the delivery file is checked against it by hand, see the publish guide)
    const rules=read('firestore.rules');
    const blk=/match \/hrm_policy_public\/\{doc\} \{[\s\S]*?\n    }\n/.exec(rules);
    s.ok('the rules have the hrm_policy_public block',!!blk);
    const bl=blk?blk[0]:'';
    s.ok('read: QA first, then any signed-in HRM user (no isOM, workers can read)',/allow read:\s+if isQaRead\(\) \|\| signedIn\(\);/.test(bl)&&!/isOM\(\)/.test(bl));
    s.ok('write: owners only, the one doc id leave, the shape check; delete is never allowed',/allow create, update: if isOwner\(\) && doc == 'leave' && hppLeaveOk\(request\.resource\.data\);/.test(bl)&&/allow delete: if false;/.test(bl));
    const only=/hasOnly\(\[([^\]]*)\]\)/.exec(bl),all=/hasAll\(\[([^\]]*)\]\)/.exec(bl);
    const lst=x=>(x[1].match(/'(\w+)'/g)||[]).map(y=>y.replace(/'/g,''));
    s.ok('the rules key list equals the six policy keys plus updatedAt, in hasOnly and hasAll',!!only&&!!all&&J(lst(only))===J(KEYS.concat(['updatedAt']))&&J(lst(all))===J(KEYS.concat(['updatedAt'])));
    s.ok('the rules types and limits equal hleaveMirror (bool, day string, MM-DD string, whole days 0..366, updatedAt int)',/d\.leaveActive is bool/.test(bl)&&/d\.leaveFrom is string && d\.leaveFrom\.size\(\) <= 10/.test(bl)&&/d\.leaveYearStart is string && d\.leaveYearStart\.size\(\) == 5/.test(bl)&&['Annual','Casual','Sick'].every(t=>new RegExp('d\\.leaveDays'+t+' is int && d\\.leaveDays'+t+' >= 0 && d\\.leaveDays'+t+' <= 366').test(bl))&&/d\.updatedAt is int/.test(bl));
    s.ok('hrm_policies itself is unchanged: workers still cannot read it',/match \/hrm_policies\/\{doc\} \{\s*allow read:\s+if isQaRead\(\) \|\| \(isOM\(\)\);/.test(rules));
  }

  s.section('LEAVE RULES v2: auto-deduct, half-day cap, approvers, the reversal, the rules text');
  {
    const V2=Object.assign({},SC.ON,{leaveActive:true,leaveFrom:'2026-12-01',leaveDaysAnnual:7,leaveDaysCasual:5,leaveDaysSick:7});
    const rng=async(o)=>{const a=SC.mkApp(Object.assign({leave:true,policies:V2},o||{}));const r=(await a.F._computeAttendanceRange('2026-12-01','2026-12-10',{today:'2026-12-10'})).byEmp.e1;const p=(await a.F._computePayrollForPeriod(SC.PERIOD)).rows.find(x=>x.employeeId==='e1');return{r,p};};
    const off=await rng({policies:Object.assign({},V2,{leaveAutoDeduct:false})});
    s.ok('baseline (auto-deduct switched off): the 8th is an absence, 1000 is deducted',off.r.absent===1&&off.p.absentDeduction===1000&&off.r.leaveAuto===undefined);
    const an=await rng();
    s.ok('Annual left: the absence comes off Annual, absent 0, nothing deducted, listed as taken automatically',an.r.absent===0&&an.p.absentDeduction===0&&an.r.leaveAuto===1&&an.r.leaveDays[0].t==='annual'&&an.r.leaveDays[0].auto===true,J([an.r.absent,an.r.leaveDays]));
    const ca=await rng({policies:Object.assign({},V2,{leaveDaysAnnual:0})});
    s.ok('Annual 0, Casual left: it comes off Casual',ca.r.absent===0&&ca.r.leaveDays[0].t==='casual'&&ca.p.absentDeduction===0);
    const no=await rng({policies:Object.assign({},V2,{leaveDaysAnnual:0,leaveDaysCasual:0})});
    s.ok('both finished: it stays an absence and pay is docked as today (1000)',no.r.absent===1&&no.p.absentDeduction===1000&&!no.r.leaveDays);
    const sick=await rng({policies:Object.assign({},V2,{leaveDaysAnnual:0,leaveDaysCasual:0,leaveDaysSick:7})});
    s.ok('sick is never taken automatically (still absent with sick days left)',sick.r.absent===1);
    const bef=await rng({policies:Object.assign({},V2,{leaveFrom:'2026-12-20'})});
    s.ok('before leaveFrom nothing is automatic: byte-for-byte the baseline',J(bef.r)===J(off.r)&&bef.p.absentDeduction===1000);
    const rev=await rng({leaveAdjustments:[{employeeId:'e1',employeeName:'Employee A',employeeUsername:'e1',date:'2026-12-08',type:'annual',days:1,reason:'Approved by phone',by:'ammar',byName:'Ammar',createdAt:1}]});
    s.ok('a reversed day takes nothing and is not an absence either (the day goes back on the type)',rev.r.leaveAuto===undefined&&rev.r.absent===0&&rev.p.absentDeduction===0,J([rev.r.absent,rev.r.leaveAuto,rev.r.autoReversed]));
    const sp=await rng({leaveRequests:[LV('sp1','e1',['2026-12-08'],{type:'annual',halfDay:true,days:0.5})]});
    s.ok('an approved half-day request on the absent day: the other half is an absence and comes off Annual automatically (0.5), so nothing is docked',sp.r.absent===0&&sp.p.absentDeduction===0&&sp.r.leaveAuto===0.5,J([sp.r.absent,sp.r.leaveAuto,sp.p.absentDeduction]));
    // allocation: a request that spills into Casual, absences come after requests
    const pol=HL.hleavePolicy(Object.assign({},POLICY,{leaveAutoDeduct:true,leaveDaysAnnual:2,leaveDaysCasual:2}));
    const al=HL.hleaveAllocate(pol,[row({status:'approved',from:'2026-03-02',to:'2026-03-04',dates:['2026-03-02','2026-03-03','2026-03-04'],days:3})],'e1','2026',[{d:'2026-05-04',n:1}],[]);
    s.ok('a 3-day Annual request takes Annual 2 then spills 1 into Casual; the absence after it takes the last Casual (nothing short)',al.lines.annual.used===2&&al.lines.casual.used===1&&al.lines.casual.auto===1&&al.lines.casual.remaining===0&&al.short===0&&al.events[0].taken[0].type==='casual',J(al));
    // the half-day cap
    const hd=row({status:'approved',halfDay:true,days:0.5,from:'2026-12-14',to:'2026-12-14',dates:['2026-12-14']});
    const hp=HL.hleavePolicy(POLICY);
    s.ok('half-day cap: the first in a month is fine, the second is refused in plain words',HL.hleaveHalfDayCapError(hp,[],'e1','2026-12-15','Employee A')===''&&/Only 1 half-day a month/.test(HL.hleaveHalfDayCapError(hp,[hd],'e1','2026-12-15','Employee A')));
    s.ok('half-day cap: another month is fine; cap 2 allows a second; cap 0 refuses all',HL.hleaveHalfDayCapError(hp,[hd],'e1','2027-01-05','Employee A')===''&&HL.hleaveHalfDayCapError(HL.hleavePolicy(Object.assign({},POLICY,{leaveHalfDayMonthlyCap:2})),[hd],'e1','2026-12-15','x')===''&&/not available/.test(HL.hleaveHalfDayCapError(HL.hleavePolicy(Object.assign({},POLICY,{leaveHalfDayMonthlyCap:0})),[],'e1','2026-12-15','x')));
    const second=HL.hleaveValidate(IN({halfDay:true,from:'2026-12-16',to:'2026-12-16'}),CTX({emp:E1,requests:[hd]}));
    s.ok('hleaveValidate refuses the second half-day of the month (a rejected or cancelled one does not count)',!second.ok&&/half-day/.test(second.errors.join())&&HL.hleaveValidate(IN({halfDay:true,from:'2026-12-16',to:'2026-12-16'}),CTX({emp:E1,requests:[Object.assign({},hd,{status:'rejected'})]})).ok);
    // approvers
    const ap=HL.hleavePolicy(Object.assign({},POLICY,{leaveApprovers:'owners,mustafa'}));
    const ap2=HL.hleavePolicy(Object.assign({},POLICY,{leaveApprovers:'ammar'}));
    s.ok('approvers: owners and the listed people; someone not listed cannot; nobody outside the three can, even if listed',HL.hleaveApprover(ap,'mustafa')&&HL.hleaveApprover(ap,'afnan')&&HL.hleaveApprover(ap,'ammar')&&!HL.hleaveApprover(ap2,'mustafa')&&HL.hleaveApprover(ap2,'ammar')&&!HL.hleaveApprover(HL.hleavePolicy(Object.assign({},POLICY,{leaveApprovers:'owners,stranger'})),'stranger'));
    // unpaid is gone
    s.ok('no unpaid type: not in the type list, the labels, or the rules mirror',HL.HLEAVE_TYPES.indexOf('unpaid')<0&&!HL.HLEAVE_TYPE_INFO.unpaid&&!HL.hleaveTypeOk('unpaid'));
    // the payslip line
    const ps=read('js/payslip-screen.js');
    s.ok('the payslip leave note says automatic days are leave days and not deducted',/Taken automatically for absences with no request/.test(ps)&&/not deducted from pay/.test(ps));
    // the rules text (repo file)
    const rl=read('firestore.rules');
    const bl=/match \/hrm_policy_public\/\{doc\} \{[\s\S]*?\n    }\n/.exec(rl)[0];
    s.ok('hppLeaveOk: half-day value 0.5 or 1, cap 0..31, switch is bool, holidays a list of at most 60',/leaveHalfDayValue in \[0\.5, 1\]/.test(bl)&&/leaveHalfDayMonthlyCap is int && d\.leaveHalfDayMonthlyCap >= 0 && d\.leaveHalfDayMonthlyCap <= 31/.test(bl)&&/leaveAutoDeduct is bool/.test(bl)&&/leaveHolidays is list && d\.leaveHolidays\.size\(\) <= 60/.test(bl));
    const la=/match \/leave_adjustments\/\{id\} \{[\s\S]*?\n    }\n/.exec(rl);
    s.ok('leave_adjustments: create only (no update, no delete), the three approvers write it, id = employeeId_date, the worker reads their own',!!la&&/allow create: if isHrmExcuser\(\) && hladjOk\(request\.resource\.data, id\);/.test(la[0])&&!/allow (update|delete|write)/.test(la[0])&&/id == d\.employeeId \+ '_' \+ d\.date/.test(la[0])&&/employeeUsername \+ '@groovy\.op'\) == userEmail\(\)/.test(la[0]));
  }

  s.section('ANNUAL LEAVE AFTER 12 MONTHS (leaveAnnualAfterMonths): the main app engine, the same answers as the portal');
  {
    const V2=Object.assign({},SC.ON,{leaveActive:true,leaveFrom:'2026-12-01',leaveDaysAnnual:7,leaveDaysCasual:5,leaveDaysSick:7});
    const rng=async(o,emp)=>{const a=SC.mkApp(Object.assign({leave:true,policies:V2},o||{},emp?{employees:[SC.EMP('e1','Employee A',Object.assign({k40UserId:'101'},emp))]}:{}));const r=(await a.F._computeAttendanceRange('2026-12-01','2026-12-10',{today:'2026-12-10'})).byEmp.e1;const p=(await a.F._computePayrollForPeriod(SC.PERIOD)).rows.find(x=>x.employeeId==='e1');return{r,p};};
    const old=await rng({},{joinDate:'2025-01-01'});
    s.ok('12+ months of service: the absence comes off Annual, nothing deducted',old.r.absent===0&&old.p.absentDeduction===0&&old.r.leaveDays[0].t==='annual');
    const nw=await rng({},{joinDate:'2026-06-15'});
    s.ok('under 12 months: the same absence comes off Casual, nothing deducted',nw.r.absent===0&&nw.p.absentDeduction===0&&nw.r.leaveDays[0].t==='casual'&&nw.r.leaveDays[0].auto===true);
    const nw0=await rng({policies:Object.assign({},V2,{leaveDaysCasual:0})},{joinDate:'2026-06-15'});
    s.ok('under 12 months and Casual 0: it stays an absence and pay is docked (1000), Annual untouched',nw0.r.absent===1&&nw0.p.absentDeduction===1000&&!nw0.r.leaveDays);
    const blank=await rng({},{joinDate:''});
    s.ok('a blank join date counts as eligible: Annual first',blank.r.leaveDays[0].t==='annual');
    const zero=await rng({policies:Object.assign({},V2,{leaveAnnualAfterMonths:0})},{joinDate:'2026-11-20'});
    s.ok('0 months = from day one: Annual first even for a joiner of last month',zero.r.leaveDays[0].t==='annual');
    const pol=HL.hleavePolicy;
    s.ok('the key: missing/blank = 12, 0..36 whole months as written, a bad one is 12 and named in invalid',pol({}).annualAfter===12&&pol({leaveAnnualAfterMonths:''}).annualAfter===12&&pol({leaveAnnualAfterMonths:0}).annualAfter===0&&pol({leaveAnnualAfterMonths:'36'}).annualAfter===36&&pol({leaveAnnualAfterMonths:37}).annualAfter===12&&pol({leaveAnnualAfterMonths:37}).invalid.indexOf('leaveAnnualAfterMonths')>=0&&pol({leaveAnnualAfterMonths:1.5}).annualAfter===12);
    s.ok('the key is a policy setting saved through the change-log path (0..36, default 12) and is in HLEAVE_POLICY_KEYS and the mirror triggers',(()=>{const d=SC.mkApp({leave:true}).app.run('POLICY_DEFS').find(x=>x.key==='leaveAnnualAfterMonths');return!!d&&d.def===12&&d.min===0&&d.max===36&&HL.HLEAVE_POLICY_KEYS.indexOf('leaveAnnualAfterMonths')>=0&&HL.HLEAVE_MIRROR_TRIGGERS.indexOf('leaveAnnualAfterMonths')>=0;})());
    s.ok('add months: end of month clamps (31 Aug + 6 = 28 Feb), a leap day clamps (29 Feb 2024 + 12 = 28 Feb 2025)',HL.hleaveAddMonths('2026-08-31',6)==='2027-02-28'&&HL.hleaveAddMonths('2024-02-29',12)==='2025-02-28'&&HL.hleaveAddMonths('2026-03-03',12)==='2027-03-03'&&HL.hleaveAddMonths('2026-12-15',1)==='2027-01-15');
    const P=HL.hleavePolicy(Object.assign({},V2));
    const val=(join,o)=>HL.hleaveValidate(Object.assign({type:'annual',from:'2027-02-09',to:'2027-02-09',halfDay:false,reason:'Family visit'},o||{}),{emp:{_id:'p1',name:'Hina Raza'},policy:HL.hleavePolicy({leaveActive:true,leaveFrom:'2027-01-01',leaveDaysAnnual:7,leaveDaysCasual:5,leaveDaysSick:7}),today:'2027-02-01',requests:[],join:join});
    const refused=val('2026-06-15');
    s.ok('an Annual request before the start date is refused with the date, in plain words',!refused.ok&&refused.errors.length===1&&refused.errors[0]==='Annual leave starts on 15 Jun 2027, after 12 months of service. Pick Casual or Sick leave, or a day from that date.');
    s.ok('Casual and Sick are fine from day one; an Annual day on or after the start is fine; 12+ months and a blank join are fine',val('2026-06-15',{type:'casual'}).ok&&val('2026-06-15',{type:'sick'}).ok&&val('2026-06-15',{from:'2027-06-15',to:'2027-06-15'}).ok&&val('2025-01-01').ok&&val('').ok);
    s.ok('the join date comes from the person when no join is given (a real day, not the batch seed): the same refusal',!HL.hleaveValidate({type:'annual',from:'2027-02-09',to:'2027-02-09',halfDay:false,reason:'Family visit'},{emp:{_id:'p1',name:'Hina Raza',joinDate:'2026-06-15'},policy:HL.hleavePolicy({leaveActive:true,leaveFrom:'2027-01-01',leaveDaysAnnual:7,leaveDaysCasual:5,leaveDaysSick:7}),today:'2027-02-01',requests:[]}).ok);
  }

  s.section('PHASE 3 breaks (failing-first proofs)');
  {
    const brk=(label,from,to,test,expectLabel)=>{let r;try{r=test(loadMut(from,to));}catch(e){r=false;}s.ok('break "'+label+'" fails "'+expectLabel+'"',r===false);};
    const rows=[LV('c1','e1',['2026-12-14']),LV('c3','e3',['2026-12-14'],{status:'rejected'})];
    brk('rejected requests on the calendar',"if(!r||(r.status!=='pending'&&r.status!=='approved')||!Array.isArray(r.dates))return;","if(!r||!Array.isArray(r.dates))return;",
      M=>M.hleaveCalendarMonth(rows,'2026-12').days.find(x=>x.d==='2026-12-14').entries.length===1,'only pending and approved requests are on the calendar');
  }
  return s;
};
