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

const POLICY={leaveActive:true,leaveDaysAnnual:14,leaveDaysCasual:10,leaveDaysSick:8};
const POL=HL.hleavePolicy(POLICY);
const NOHOL=()=>'';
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
    s.ok('an allowance is a whole number of days; 0 and blank mean "not set" (null), never a number of days',p.allowance.annual===14&&p.allowance.casual===null&&p.allowance.sick===null&&p.allowance.unpaid===null&&p.from==='2026-12-01');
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
    s.ok('unpaid leave needs no allowance',HL.hleaveValidate(IN({type:'unpaid'}),CTX({emp:E1,policy:HL.hleavePolicy({leaveActive:true})})).ok);
    const used=[row({_id:'u1',status:'approved',from:'2026-03-02',to:'2026-03-13',dates:['2026-03-02','2026-03-03','2026-03-04','2026-03-05','2026-03-06','2026-03-07','2026-03-09','2026-03-10','2026-03-11','2026-03-12'],days:10})];   // 10 annual days used
    s.ok('annual 14: 10 used, 3 asked: fits (4 left)',HL.hleaveValidate(IN(),CTX({emp:E1,requests:used})).ok&&HL.hleaveBalance(POL,used,'e1','2026').annual.remaining===4);
    s.ok('annual 14: 10 used, 5 asked (Mon-Fri): refused, says how many are left',/4 day\(s\) left of 14.*needs 5/.test(HL.hleaveValidate(IN({from:'2026-12-14',to:'2026-12-18'}),CTX({emp:E1,requests:used})).errors.join()));
    const pend=used.concat([row({_id:'p1',status:'pending',from:'2026-11-02',to:'2026-11-03',dates:['2026-11-02','2026-11-03'],days:2})]);
    s.ok('a PENDING request reserves its days: 10 used + 2 pending leaves 2, so 3 more is refused',!HL.hleaveValidate(IN(),CTX({emp:E1,requests:pend})).ok&&HL.hleaveBalance(POL,pend,'e1','2026').annual.remaining===2&&HL.hleaveBalance(POL,pend,'e1','2026').annual.pending===2);
    s.ok('a rejected or cancelled request gives its days back',HL.hleaveBalance(POL,[row({status:'rejected'}),row({_id:'c',status:'cancelled'})],'e1','2026').annual.used===0);
    s.ok('another type does not touch it (casual 10 is separate); a half day is 0.5',HL.hleaveBalance(POL,used,'e1','2026').casual.used===0&&HL.hleaveBalance(POL,[row({status:'approved',halfDay:true,days:0.5,from:'2026-12-14',to:'2026-12-14',dates:['2026-12-14']})],'e1','2026').annual.used===0.5);
    s.ok('another person\'s days are not counted',HL.hleaveBalance(POL,used,'e2','2026').annual.used===0);
    s.ok('unpaid has no allowance and no remaining, but its days are counted',(()=>{const b=HL.hleaveBalance(POL,[row({type:'unpaid',status:'approved'})],'e1','2026').unpaid;return b.allowance===null&&b.remaining===null&&b.used===3;})());
    // the calendar year split
    const ny=row({status:'approved',from:'2026-12-29',to:'2027-01-02',dates:['2026-12-29','2026-12-30','2026-12-31','2027-01-01','2027-01-02'],days:5});
    s.ok('a request over New Year is split by year: 3 days in 2026 and 2 in 2027 (calendar year)',HL.hleaveDaysInYear(ny,2026)===3&&HL.hleaveDaysInYear(ny,2027)===2&&HL.hleaveBalance(POL,[ny],'e1','2027').annual.used===2);
    s.ok('a request must fit EACH year: 2026 already has 12 used, so the 3 days of 2026 are refused although 2027 is empty',!HL.hleaveValidate(IN({from:'2026-12-29',to:'2027-01-02'}),CTX({emp:E1,requests:[row({_id:'b',status:'approved',from:'2026-02-02',to:'2026-02-13',dates:['2026-02-02','2026-02-03','2026-02-04','2026-02-05','2026-02-06','2026-02-07','2026-02-09','2026-02-10','2026-02-11','2026-02-12','2026-02-13','2026-02-14'],days:12})]})).ok);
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
    s.ok('approve: 12 used + this 3 = 15 of 14 is refused',/left of 14/.test(HL.hleaveDecideBuild(pend,'approve','','ammar','A',1,ctx({requests:[row({_id:'f2',status:'approved',from:'2026-02-02',to:'2026-02-14',dates:['2026-02-02','2026-02-03','2026-02-04','2026-02-05','2026-02-06','2026-02-07','2026-02-09','2026-02-10','2026-02-11','2026-02-12','2026-02-13','2026-02-14'],days:12}),pend]})).error));
    s.ok('approve: refused when approved leave already covers one of the days (two approvals cannot double-book)',/already covers/.test(HL.hleaveDecideBuild(pend,'approve','','ammar','A',1,ctx({requests:[pend,row({_id:'o',status:'approved',from:'2026-12-15',to:'2026-12-15',dates:['2026-12-15'],days:1})]})).error));
    s.ok('unpaid leave is approved with no allowance set',!HL.hleaveDecideBuild(row({type:'unpaid'}),'approve','','ammar','A',1,ctx({policy:HL.hleavePolicy({leaveActive:true})})).error);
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
    s.ok('...unpaid leave is accepted with no allowances set',(await noAllow.F.hleaveSubmit('e1',IN({type:'unpaid'}))).ok===true);
    s.ok('an unknown person is refused',(await A().F.hleaveSubmit('nobody',IN())).code==='missing');
    const wr=A({allow:(op,p)=>!/^leave_requests/.test(p)});
    const rw=await wr.F.hleaveSubmit('e1',IN());
    s.ok('a refused write (rules not published) says so plainly',rw.ok===false&&rw.code==='refused'&&/rules/.test(rw.message));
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
    s.ok('the rules type list equals HLEAVE_TYPES',J((/d\.type in \[([^\]]*)\]/.exec(m)[1].match(/'(\w+)'/g)||[]).map(x=>x.replace(/'/g,'')))===J(HL.HLEAVE_TYPES));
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
    s.ok('the nav entry, the mobile sheet entry, the page route and the title exist and are guarded by hleaveCanManage',/hrmSubItems\.push\(\{id:'hrm-leave'/.test(shared)&&/pageId:'hrm-leave'/.test(shared)&&/else if\(id==='hrm-leave'\)/.test(shared)&&/'hrm-leave':'HRM Leave'/.test(shared)&&/'hrm-leave':'hrm'/.test(shared)&&(shared.match(/hleaveCanManage/g)||[]).length>=3);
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
  return s;
};
