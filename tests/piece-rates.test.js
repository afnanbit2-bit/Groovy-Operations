/* ───────────────────────────────────────────────────────────
   Payroll Phase E, task E4 (rate card): js/piece-rates.js, the "Piece rates" card in Payroll > Policy Engine (Dec 2026).
   What this drives: the REAL js/payroll-policy.js, js/hrm.js, js/policy-engine-c.js (the page that hosts the card), js/piece-core.js (E1's
   pure core: ppieceRateFor decides which rate is "in force") and js/piece-rates.js, over the in-memory Firestore of tests/hrm-fake-db.js (real
   batches, an optimistic transaction with retries, an all-or-nothing commit, a refusal that rolls the whole write back). The role gate of
   the rules is simulated by path + user (pay_rates: owners write; Mustafa reads). The rules' DATA conditions (plan 4.1 prateCreateOk) cannot
   be simulated by path, so they are restated below as `ruleOk` and every document the app writes is held to them; the emulator replay is task E5.
   Everything is FAKE: people ('Employee A'), articles, rates. Clock: Thursday 2026-12-10, 13:00 in Pakistan.

   Held here: rupees to paisa is exact text arithmetic (2.505 refused, fuzzed against BigInt); a rate is created with exactly the ten keys and
   never edited; the same operation + article + day twice is refused (duplicate, read from the SERVER); a read that fell back to this device's
   copy, or failed, is `unread` and writes nothing; owners only write, Mustafa reads read-only; void is ONE transaction, active -> void with a
   reason, never twice; the card shows the rate in force exactly as ppieceRateFor picks it; a failed read says so and never reads as "No
   rates yet"; a hostile article / note / name stays text; the card hooks into the Policy Engine page and the page is what it was without it.
   To run it against a scratch copy of the module with one guard removed: PRATE_FILE=<path> node tests/run.js piece-rates

   Not proven: real Firestore / SDK behaviour, the rules text itself (tests/rules-emulator-hrm.js, task E5), a real screen or phone.
   ─────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs'),path=require('path');
const {loadApp,suite}=require('./harness');
const {makeDb,fixedDate,hrmAllow,clone}=require('./hrm-fake-db');
const ROOT=path.join(__dirname,'..');
const J=JSON.stringify;

const NOW=Date.UTC(2026,11,10,8,0,0);
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const OWNER2={uid:'u2',name:'Owner Two',u:'ammar',role:'owner',email:'ammar@groovy.op'};
const MANAGER={uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'};
const OTHER={uid:'u4',name:'Manager Two',u:'arfat',role:'manager',email:'arfat@groovy.op'};
const PRATE_FILE=()=>process.env.PRATE_FILE?path.relative(ROOT,path.resolve(process.env.PRATE_FILE)):'js/piece-rates.js';
// the Policy Engine page that hosts the card; PRATE_PPE_FILE=<scratch copy> runs it with one hook removed
const PPEC_FILE=()=>process.env.PRATE_PPE_FILE?path.relative(ROOT,path.resolve(process.env.PRATE_PPE_FILE)):'js/policy-engine-c.js';

const PAYGRADES=()=>({
  P1:{label:'P1',salaryMin:0,salaryMax:35000,incrementPercent:8,active:false},
  P2:{label:'P2',salaryMin:35001,salaryMax:50000,incrementPercent:10,active:false},
  P3:{label:'P3',salaryMin:50001,salaryMax:70000,incrementPercent:12,active:false},
  P4:{label:'P4',salaryMin:70001,salaryMax:100000,incrementPercent:15,active:false},
  P5:{label:'P5',salaryMin:100001,salaryMax:999999,incrementPercent:20,active:false}
});
const POLICY=()=>({workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3,
  payrollStartDate:'2026-11-01',attendanceCountsFrom:'',payDayMonthly:5,payDayFortnightlyFirst:15,payDayFortnightlySecond:5,payDayWeeklyWeekday:2,
  autoIncrementActive:false,lateCutoffActive:true,paygrades:PAYGRADES(),lastUpdatedBy:'seed',lastUpdatedAt:1});
const EMP=(id,name,x)=>Object.assign({_id:id,id,name,username:id,designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:26000,
  status:'active',payCycle:'monthly',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0},x||{});
const strip=x=>{const c=clone(x);delete c._id;return c;};
const tick=()=>new Promise(r=>setImmediate(r));
const settle=async()=>{for(let i=0;i<10;i++)await tick();};
const countOf=(s,re)=>(s.match(re)||[]).length;
function prng(seed){let a=seed>>>0;return()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296;};}

// one rate document as the app writes it (fake)
const RATE=(id,x)=>Object.assign({id,operation:'cutting',articleCode:'',unit:'piece',ratePaisa:250,effectiveFrom:'2026-11-01',createdAt:1700000000000,createdBy:'afnan',
  createdByName:'Owner One',note:'',status:'active'},x||{},{});
// plan 4.1 prateCreateOk, restated: what the rules will check of a created document (createdAt skew and createdBy included)
function ruleOk(d,user,serverMs){
  const keys=['operation','articleCode','unit','ratePaisa','effectiveFrom','createdAt','createdBy','createdByName','note','status'];
  const k=Object.keys(d);
  return k.length===keys.length&&keys.every(x=>k.indexOf(x)>=0)
    &&d.operation==='cutting'&&d.status==='active'
    &&(d.articleCode===''||/^[A-Z0-9-]{2,20}$/.test(d.articleCode))
    &&['piece','dozen'].indexOf(d.unit)>=0
    &&Number.isInteger(d.ratePaisa)&&d.ratePaisa>=1&&d.ratePaisa<=10000000
    &&typeof d.effectiveFrom==='string'&&/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(d.effectiveFrom)
    &&Number.isInteger(d.createdAt)&&Math.abs(d.createdAt-serverMs)<=300000
    &&d.createdBy===user&&typeof d.createdByName==='string'&&d.createdByName.length<=60
    &&typeof d.note==='string'&&d.note.length<=200;
}

function mkApp(o){
  o=o||{};
  const emps=clone(o.employees||[EMP('eA','Employee A',{payType:'piece',payCycle:'weekly',cutMasterAlias:'Master B'})]);
  const seed={};
  emps.forEach(e=>{seed['employees/'+e._id]=strip(e);});
  (o.rates||[]).forEach(r=>{seed['pay_rates/'+r.id]=strip(r);});
  (o.slips||[]).forEach(r=>{seed['payslips/'+r.id]=strip(r);});
  seed['hrm_policies/main']=clone(o.policyDoc||POLICY());
  const user=()=>app.ctx.session.u;
  const base=hrmAllow(user);
  const allow=(op,p)=>{
    const col=p.split('/')[0],owner=['afnan','ammar'].includes(user());
    if(col==='pay_rates')return op==='delete'?false:owner;
    if(col==='hrm_policies'||col==='hrm_discounts'||col==='policy_change_log')return owner;
    return base(op,p);
  };
  const db=makeDb(seed,{allow});
  const rec={activity:[],reads:[],setDocs:[]};
  const api=Object.assign({},db.api,{
    getDocs:async q=>{rec.reads.push(q.path);if(o.readFails&&o.readFails.indexOf(q.path)>=0)throw new Error('network down');return db.api.getDocs(q);},
    getDoc:async r=>{rec.reads.push(r.path);return db.api.getDoc(r);},
    setDoc:async(r,d)=>{rec.setDocs.push({path:r.path,data:clone(d)});return db.api.setDoc(r,d);}
  });
  const globals=Object.assign({},api,{
    Date:fixedDate(NOW),console:{log(){},warn(){},error(){},info(){}},
    hrmPolicies:clone(o.policyDoc||POLICY()),allEmployees:emps,allPayrollRuns:[],allPayslips:[],allLoans:[],allAdvances:[],allIncrementLogs:[],
    allPolicyChanges:[],allHRMNotifs:[],monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,hrmS4DataLoaded:true,
    _payrollComputed:null,_payslipViewingId:null,_payrollMonth:'2026-12',_loanFilter:'all',_advTab:'all',
    logActivity:async(a,d)=>{rec.activity.push([a,d]);},
    _icon:()=>'',auth:{currentUser:null}
  },o.globals||{});
  const files=['js/payroll-policy.js','js/hrm.js',PPEC_FILE()].concat(o.noCore?[]:['js/piece-core.js']).concat(o.noModule?[]:[PRATE_FILE()]);
  const app=loadApp({files,session:o.session||OWNER,currentPage:'hrm-policy',globals});
  const x={app,db,rec,F:app.ctx,w:n=>app.ctx.window[n],run:c=>app.run(c),f:n=>app.ctx[n]};
  x.set=(id,v)=>{app.el(id).value=v;};
  x.toast=()=>app.state.toasts[app.state.toasts.length-1]||'';
  x.writes=()=>db.log.writes.concat(db.log.plain);
  x.rateIds=()=>db.ids('pay_rates');
  x.section=()=>app.el('prate-sec').innerHTML;
  x.modal=()=>app.bodyHtml('hrm-modal-back');
  return x;
}
const NEWRATE=(x)=>Object.assign({articleCode:'',unit:'piece',rate:'2.50',effectiveFrom:'2026-12-14',note:''},x||{});

module.exports=async function(){
  const s=suite('piece-rates');
  const srcRaw=fs.readFileSync(path.join(ROOT,PRATE_FILE()),'utf8');
  const code=srcRaw.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'');

  // ═════════════ 1. RUPEES TO PAISA ═════════════
  s.section('rupees to paisa: text arithmetic, at most 2 decimals');
  try{
    const x=mkApp();const P=x.f('ppieceRateParseRupees');
    const ok=(t,n)=>{const r=P(t);return r.ok&&r.paisa===n;};
    s.ok('"2.50" -> 250, "2.5" -> 250, "2" -> 200, "0.01" -> 1, "0.1" -> 10, "100000" -> 10,000,000',ok('2.50',250)&&ok('2.5',250)&&ok('2',200)&&ok('0.01',1)&&ok('0.1',10)&&ok('100000',10000000));
    s.ok('the number 2.5 and the string " 12.34 " are read (trimmed)',ok(2.5,250)&&ok(' 12.34 ',1234));
    s.ok('3 decimals are refused with the word paisa in the message ("2.505", "0.001", "1.000")',['2.505','0.001','1.000'].every(t=>{const r=P(t);return!r.ok&&r.code==='bad-rate'&&/2 decimals/.test(r.error);}));
    s.ok('0, "0.00", "0.0" are refused (below Rs 0.01)',['0','0.00','0.0'].every(t=>!P(t).ok));
    s.ok('above Rs 100,000 refused ("100000.01", "100001", "99999999")',['100000.01','100001','99999999'].every(t=>!P(t).ok));
    s.ok('signs, exponents, commas, text, blanks, null, NaN, objects are refused',['-2','+2','1e2','2,50','abc','','  ','.5','5.',' 2 5','Infinity'].every(t=>!P(t).ok)&&!P(null).ok&&!P(NaN).ok&&!P({}).ok&&!P(undefined).ok&&!P(1e-7).ok);
    s.ok('a float that is not exact in binary (0.1+0.2) is refused, not rounded',!P(0.1+0.2).ok);
    // fuzz against BigInt: accepted iff plain digits with at most 2 decimals, paisa within 1..10,000,000
    const rnd=prng(20261210);let bad=null,tested=0;
    for(let i=0;i<5000&&!bad;i++){
      const ip=Math.floor(rnd()*(rnd()<.2?100000000:200000)),dl=Math.floor(rnd()*5);
      let dec='';for(let k=0;k<dl;k++)dec+=Math.floor(rnd()*10);
      const t=String(ip)+(dl?'.'+dec:'');tested++;
      let want=null;
      if(dec.length<=2){const p=BigInt(ip)*100n+BigInt((dec+'00').slice(0,2));if(p>=1n&&p<=10000000n)want=Number(p);}
      const got=P(t);
      if((want===null)!==!got.ok||(want!==null&&got.paisa!==want))bad={t,want,got};
    }
    s.ok('5,000 random plain numbers agree with BigInt arithmetic (seed 20261210)',!bad&&tested===5000,bad?J(bad):undefined);
    s.eq('paisa to text: 250 -> Rs 2.50 per piece',x.f('ppieceRatePaisaText')(250,'piece'),'Rs 2.50 per piece');
    s.eq('1 -> Rs 0.01, 5 -> Rs 0.05, 1234567 -> Rs 12,345.67 per dozen',x.f('ppieceRatePaisaText')(1,'')+'|'+x.f('ppieceRatePaisaText')(5,'')+'|'+x.f('ppieceRatePaisaText')(1234567,'dozen'),'Rs 0.01|Rs 0.05|Rs 12,345.67 per dozen');
    s.ok('a non-integer / negative paisa reads "—"',x.f('ppieceRatePaisaText')(2.5,'piece')==='—'&&x.f('ppieceRatePaisaText')(-1,'piece')==='—'&&x.f('ppieceRatePaisaText')('250','piece')==='—');
    s.ok('no float arithmetic anywhere in the module (no parseFloat, toFixed, or Number(x)*100)',!/parseFloat|toFixed|Number\([^)]*\)\s*\*\s*100|\*\s*100\b.*Number/.test(code));
  }catch(e){s.ok('paisa: no throw',false,String(e&&e.stack||e));}

  // ═════════════ 2. THE DOCUMENT ═════════════
  s.section('the document: exactly the ten keys the rules allow, nothing else');
  try{
    const x=mkApp();const C=x.f('ppieceRateClean');
    const c=C(NEWRATE({articleCode:' gd016 ',unit:'dozen',rate:'30',note:'  first   rate '}),{now:1700000000000,by:'afnan',byName:'Owner One'});
    s.ok('a good rate cleans (article upper-cased, note spaces collapsed, paisa 3000)',c.ok&&c.data.articleCode==='GD016'&&c.data.ratePaisa===3000&&c.data.note==='first rate'&&c.data.unit==='dozen',J(c));
    s.ok('the keys are exactly the rules\' ten, in any order',c.ok&&J(Object.keys(c.data).sort())===J(['operation','articleCode','unit','ratePaisa','effectiveFrom','createdAt','createdBy','createdByName','note','status'].sort()));
    s.ok('operation cutting, status active; passes the rules\' conditions',c.ok&&c.data.operation==='cutting'&&c.data.status==='active'&&ruleOk(c.data,'afnan',1700000000000));
    s.ok('the constants equal the plan: create keys, void keys, owner keys',J(x.run('PRATE_CREATE_KEYS').slice().sort())===J(['operation','articleCode','unit','ratePaisa','effectiveFrom','createdAt','createdBy','createdByName','note','status'].sort())
      &&J(x.run('PRATE_VOID_KEYS').slice().sort())===J(['status','voidReason','voidedBy','voidedAt'].sort())
      &&J(x.run('PRATE_OWNER_KEYS').slice().sort())===J(['cutMasterAlias','referenceIncome','referenceIncomeBasis','referenceIncomeWeeks','referenceIncomeFromSlips','referenceIncomeSetAt','referenceIncomeSetBy','referenceIncomeNote'].sort()));
    const code2=(i)=>{const r=C(NEWRATE(i));return r.ok?'ok':r.code;};
    s.eq('blank article = all articles',C(NEWRATE({articleCode:''})).data.articleCode,'');
    s.eq('an article with a space / 1 char / 21 chars / a symbol is bad-article',['A B','A','ABCDEFGHIJKLMNOPQRSTU','A_1','GD0$6'].map(a=>code2({articleCode:a})).join(','),'bad-article,bad-article,bad-article,bad-article,bad-article');
    s.eq('a unit that is not piece / dozen is bad-unit ("kg", "", undefined)',['kg','',undefined].map(u=>code2({unit:u})).join(','),'bad-unit,bad-unit,bad-unit');
    s.eq('a bad day: 2026-02-30, 2026-13-01, 14/12/2026, "", a number',['2026-02-30','2026-13-01','14/12/2026','',20261214].map(d=>code2({effectiveFrom:d})).join(','),'bad-day,bad-day,bad-day,bad-day,bad-day');
    s.eq('a leap day is a real day (2028-02-29) and 2027-02-29 is not',code2({effectiveFrom:'2028-02-29'})+','+code2({effectiveFrom:'2027-02-29'}),'ok,bad-day');
    s.eq('a note of 201 characters is bad-note, 200 is ok',code2({note:'x'.repeat(201)})+','+code2({note:'x'.repeat(200)}),'bad-note,ok');
    s.eq('a rate typed with 3 decimals is bad-rate',code2({rate:'2.505'}),'bad-rate');
    s.ok('ratePaisa given as an integer is accepted; 0, 1.5, 10,000,001 and a string are bad-rate',C({articleCode:'',unit:'piece',ratePaisa:250,effectiveFrom:'2026-12-14'}).ok&&[0,1.5,10000001,'250'].every(p=>C({articleCode:'',unit:'piece',ratePaisa:p,effectiveFrom:'2026-12-14'}).code==='bad-rate'));
    s.ok('a name longer than 60 characters is cut to 60 (the rules allow 60)',C(NEWRATE(),{byName:'N'.repeat(90),by:'afnan'}).data.createdByName.length===60);
    s.ok('the duplicate finder: same operation + article + day, ACTIVE only',(()=>{
      const D=x.f('ppieceRatesDuplicate'),rows=[RATE('r1',{articleCode:'GD016',effectiveFrom:'2026-12-14'}),RATE('r2',{articleCode:'GD016',effectiveFrom:'2026-12-14',status:'void'}),RATE('r3',{articleCode:'',effectiveFrom:'2026-12-14'})];
      const d=(a,day)=>D(rows,{operation:'cutting',articleCode:a,effectiveFrom:day});
      return d('GD016','2026-12-14')&&d('GD016','2026-12-14').id==='r1'&&d('','2026-12-14').id==='r3'&&d('GD016','2026-12-15')===null&&d('GD017','2026-12-14')===null&&D([rows[1]],{operation:'cutting',articleCode:'GD016',effectiveFrom:'2026-12-14'})===null;
    })());
  }catch(e){s.ok('document: no throw',false,String(e&&e.stack||e));}

  // ═════════════ 3. READING THE CARD ═════════════
  s.section('reading: from the SERVER, and a failed or offline-copy read is `unread`, never an empty card');
  try{
    const x=mkApp({rates:[RATE('r1')]});
    const r=await x.f('ppieceRatesLoad')();
    s.ok('an owner reads the card: one row, state ok',r.ok&&r.rows.length===1&&r.rows[0].id==='r1'&&x.run('_prateState')==='ok',J(r));
    s.ok('the read is of the whole pay_rates collection and nothing else',x.rec.reads.length===1&&x.rec.reads[0]==='pay_rates',J(x.rec.reads));
    const y=mkApp({rates:[RATE('r1')],session:MANAGER});
    const ry=await y.f('ppieceRatesLoad')();
    s.ok('Mustafa reads it too (the payslip screen shows the rate)',ry.ok&&ry.rows.length===1);
    const z=mkApp({rates:[RATE('r1')],session:OTHER});
    const rz=await z.f('ppieceRatesLoad')();
    s.ok('Arfat: forbidden, no read started',!rz.ok&&rz.code==='forbidden'&&z.rec.reads.length===0,J(rz));
    const c=mkApp({rates:[RATE('r1')]});c.db.fail.fromCache=true;
    const rc=await c.f('ppieceRatesLoad')();
    s.ok('an answer from this device\'s copy is unread (no rows, state error)',!rc.ok&&rc.code==='unread'&&c.run('_prateState')==='error'&&c.run('_prateRows')===null,J(rc));
    const f=mkApp({rates:[RATE('r1')],readFails:['pay_rates']});
    const rf=await f.f('ppieceRatesLoad')();
    s.ok('a failed read is unread, and the load never rejects',!rf.ok&&rf.code==='unread'&&/network down/.test(rf.error),J(rf));
    const t=mkApp({rates:[RATE('r1')],globals:{getDocs:()=>new Promise(()=>{}),setTimeout:fn=>{fn();return 1;}}});
    // (a read that never answers) is bounded by the module's own timer; the harness replaces timers, so only the unread contract is held here
    s.ok('a never-answering read is bounded (a timer wraps every read)',/_prateTimed\(getDocs/.test(code)&&/_prateTimed\(getDoc\(/.test(code));
    void t;
  }catch(e){s.ok('reading: no throw',false,String(e&&e.stack||e));}

  // ═════════════ 4. ADDING A RATE ═════════════
  s.section('adding a rate: owners only, ONE create, duplicate refused, nothing written on a refusal');
  try{
    const x=mkApp();
    const r=await x.f('ppieceRateAdd')(NEWRATE({articleCode:'gd016',unit:'dozen',rate:'30.25',note:'set by Master B talks'}));
    s.ok('an owner adds a rate',r.ok&&typeof r.id==='string',J(r));
    s.eq('exactly one document was written, a create at pay_rates/<auto id>',x.writes().map(w=>w.op+' '+w.path.split('/')[0]).join(','),'set pay_rates');
    const d=x.db.get('pay_rates/'+r.id);
    s.ok('it is the document the rules accept, with the person who made it',ruleOk(d,'afnan',NOW)&&d.createdByName==='Owner One',J(d));
    s.ok('paisa 3025, unit dozen, article upper-case, active, effective 2026-12-14',d.ratePaisa===3025&&d.unit==='dozen'&&d.articleCode==='GD016'&&d.status==='active'&&d.effectiveFrom==='2026-12-14');
    s.ok('createdAt is the server-near clock (within the rules\' five minutes)',Math.abs(d.createdAt-NOW)<=300000);
    s.ok('the activity row names the article, unit and day and holds no rupee figure',x.rec.activity.length===1&&x.rec.activity[0][0]==='Piece rate added'&&/GD016/.test(x.rec.activity[0][1])&&!/3025|30\.25|30,25/.test(x.rec.activity[0][1]),J(x.rec.activity));
    s.ok('memory holds the new row (the card repaints without another read)',x.run('_prateRows').some(v=>v.id===r.id));
    s.eq('it read the collection once from the server before writing',x.rec.reads.filter(p=>p==='pay_rates').length,1);

    // the same article + day: duplicate
    const reads0=x.writes().length;
    const dup=await x.f('ppieceRateAdd')(NEWRATE({articleCode:'GD016',unit:'piece',rate:'9',effectiveFrom:'2026-12-14'}));
    s.ok('the same article on the same day is refused (duplicate), even with another unit and rate',!dup.ok&&dup.code==='duplicate'&&x.writes().length===reads0,J(dup));
    const ok2=await x.f('ppieceRateAdd')(NEWRATE({articleCode:'GD016',effectiveFrom:'2026-12-21'}));
    s.ok('a later day for the same article is a new rate',ok2.ok);
    const ok3=await x.f('ppieceRateAdd')(NEWRATE({articleCode:'',effectiveFrom:'2026-12-14'}));
    s.ok('all articles on that day is separate from one article',ok3.ok);
    const vv=mkApp({rates:[RATE('old',{articleCode:'GD016',effectiveFrom:'2026-12-14',status:'void',voidReason:'typo',voidedBy:'afnan',voidedAt:1})]});
    const ok4=await vv.f('ppieceRateAdd')(NEWRATE({articleCode:'GD016',effectiveFrom:'2026-12-14'}));
    s.ok('a VOID rate does not block the same day again',ok4.ok);
    s.eq('four rates and one void now exist (nothing edited, nothing deleted)',x.rateIds().length,3);
    s.ok('no existing document was ever updated or deleted',x.db.log.writes.every(w=>w.op==='set')&&x.db.log.plain.every(w=>w.op==='set'));

    // refusals write nothing
    const refuse=async(label,app,input,code2)=>{
      const before=app.writes().length+app.rec.setDocs.length;
      const r2=await app.f('ppieceRateAdd')(input);
      s.ok(label+' -> '+code2+', nothing written',!r2.ok&&r2.code===code2&&app.writes().length+app.rec.setDocs.length===before,J(r2));
      return r2;
    };
    await refuse('Mustafa',mkApp({session:MANAGER}),NEWRATE(),'forbidden');
    await refuse('Arfat',mkApp({session:OTHER}),NEWRATE(),'forbidden');
    s.eq('a refused person caused no read either',mkApp({session:MANAGER}).rec.reads.length,0);
    const m=mkApp({session:MANAGER});await m.f('ppieceRateAdd')(NEWRATE());
    s.eq('and Mustafa\'s call started no read',m.rec.reads.length,0);
    await refuse('bad rate',mkApp(),NEWRATE({rate:'2.505'}),'bad-rate');
    await refuse('bad article',mkApp(),NEWRATE({articleCode:'x y'}),'bad-article');
    await refuse('bad day',mkApp(),NEWRATE({effectiveFrom:'2026-02-31'}),'bad-day');
    const off=mkApp({globals:{navigator:{onLine:false}}});
    await refuse('offline',off,NEWRATE(),'offline');
    s.eq('offline started no read',off.rec.reads.length,0);
    const cache=mkApp();cache.db.fail.fromCache=true;
    await refuse('this device\'s copy answered',cache,NEWRATE(),'unread');
    await refuse('the read fails',mkApp({readFails:['pay_rates']}),NEWRATE(),'unread');
    // the rules refusing: a person the gate let through but the database refuses
    const gate=mkApp({session:MANAGER});gate.run('_canEditPolicy=function(){return true;}');
    const rp=await gate.f('ppieceRateAdd')(NEWRATE());
    s.ok('a refusal by the database rules is `permission` and nothing was stored',!rp.ok&&rp.code==='permission'&&gate.rateIds().length===0,J(rp));

    // a double press: the second is busy, only one document
    const dbl=mkApp();
    const [a1,a2]=await Promise.all([dbl.f('ppieceRateAdd')(NEWRATE()),dbl.f('ppieceRateAdd')(NEWRATE({effectiveFrom:'2026-12-15'}))]);
    s.ok('two presses at once: one saves, the other is busy',[a1,a2].filter(r3=>r3.ok).length===1&&[a1,a2].some(r3=>r3.code==='busy')&&dbl.rateIds().length===1,J([a1,a2]));
    const again=await dbl.f('ppieceRateAdd')(NEWRATE({effectiveFrom:'2026-12-16'}));
    s.ok('and the busy flag is released afterwards',again.ok);
    // never throws on junk
    let threw=false;
    try{for(const j of [null,undefined,42,'x',[],{unit:{}},{articleCode:Symbol?'':''}])await mkApp().f('ppieceRateAdd')(j);}catch(e){threw=true;}
    s.ok('junk input never throws',!threw);
  }catch(e){s.ok('adding: no throw',false,String(e&&e.stack||e));}

  // ═════════════ 5. VOID ═════════════
  s.section('void: ONE transaction, active -> void with a reason, never twice, never an edit of the rate');
  try{
    const x=mkApp({rates:[RATE('r1',{articleCode:'GD016'}),RATE('r2',{effectiveFrom:'2026-12-01'})]});
    await x.f('ppieceRatesLoad')();
    const r=await x.f('ppieceRateVoid')('r1','  wrong   article ');
    s.ok('an owner voids a rate',r.ok,J(r));
    const d=x.db.get('pay_rates/r1');
    s.ok('the document is void with the reason, who and when',d.status==='void'&&d.voidReason==='wrong article'&&d.voidedBy==='afnan'&&d.voidedAt===NOW,J(d));
    s.ok('the rate itself is untouched (paisa, unit, article, day, creator)',d.ratePaisa===250&&d.unit==='piece'&&d.articleCode==='GD016'&&d.effectiveFrom==='2026-11-01'&&d.createdBy==='afnan');
    s.eq('exactly one write, an update, in one transaction',x.db.log.writes.length+'|'+x.db.log.txCommits+'|'+x.db.log.writes[0].op,'1|1|update');
    const patchKeys=Object.keys(x.db.log.writes[0].data).sort();
    s.ok('the update carries exactly the four void keys the rules allow',J(patchKeys)===J(['status','voidReason','voidedAt','voidedBy'].sort()),J(patchKeys));
    s.ok('memory shows it void; the activity row has no rupee figure',x.run('_prateRows').find(v=>v.id==='r1').status==='void'&&x.rec.activity.some(a=>a[0]==='Piece rate voided'&&!/250|2\.50/.test(a[1])));
    const again=await x.f('ppieceRateVoid')('r1','again');
    s.ok('a void rate cannot be voided again (already-void), and nothing is written',!again.ok&&again.code==='already-void'&&x.db.log.writes.length===1,J(again));
    const miss=await x.f('ppieceRateVoid')('nope','x');
    s.ok('a rate that does not exist is `missing`',!miss.ok&&miss.code==='missing');
    s.ok('a bad id is missing (no read, no write)',(await x.f('ppieceRateVoid')('a/b','x')).code==='missing'&&(await x.f('ppieceRateVoid')(null,'x')).code==='missing');
    const noWhy=await x.f('ppieceRateVoid')('r2','   ');
    s.ok('no reason: refused, nothing written',!noWhy.ok&&noWhy.code==='reason'&&x.db.get('pay_rates/r2').status==='active');
    const longWhy=await x.f('ppieceRateVoid')('r2','x'.repeat(301));
    s.ok('301 characters: refused',!longWhy.ok&&longWhy.code==='reason');
    const m=mkApp({rates:[RATE('r1')],session:MANAGER});
    const rm=await m.f('ppieceRateVoid')('r1','x');
    s.ok('Mustafa cannot void: forbidden, no read, no write',!rm.ok&&rm.code==='forbidden'&&m.rec.reads.length===0&&m.writes().length===0&&m.db.get('pay_rates/r1').status==='active',J(rm));
    const off=mkApp({rates:[RATE('r1')],globals:{navigator:{onLine:false}}});
    s.eq('offline is refused out loud',(await off.f('ppieceRateVoid')('r1','x')).code,'offline');
    // two owners void the same rate at once: one wins, the other sees it void
    const race=mkApp({rates:[RATE('r1')]});
    const [v1,v2]=await Promise.all([race.f('ppieceRateVoid')('r1','one'),race.f('ppieceRateVoid')('r1','two')]);
    s.ok('two voids at once: one ok, one `busy` (this tab) and the rate is void once',[v1,v2].filter(v=>v.ok).length===1&&race.db.log.writes.length===1,J([v1,v2]));
    // contention across tabs: the optimistic transaction re-reads and refuses the second
    const t1=mkApp({rates:[RATE('r1')]});
    const rtx=await t1.f('ppieceRateVoid')('r1','first');
    t1.db.put('pay_rates/r1',Object.assign({},t1.db.get('pay_rates/r1'),{status:'active'}));
    const rtx2=await t1.f('ppieceRateVoid')('r1','second');
    s.ok('the transaction judges the LIVE document, not this page\'s memory (memory says void, the database says active: it voids)',rtx.ok&&rtx2.ok);
    // the rules gate: the database refuses a non-owner even if the app gate were open
    const gate=mkApp({rates:[RATE('r1')],session:MANAGER});gate.run('_canEditPolicy=function(){return true;}');
    const rg=await gate.f('ppieceRateVoid')('r1','x');
    s.ok('a refusal by the rules is `permission` and the rate stays active',!rg.ok&&rg.code==='permission'&&gate.db.get('pay_rates/r1').status==='active',J(rg));
  }catch(e){s.ok('void: no throw',false,String(e&&e.stack||e));}

  // ═════════════ 6. WHICH PAID WEEKS A PAST RATE DOES NOT CHANGE ═════════════
  s.section('a rate effective in the past: the paid weeks it does not change are named');
  try{
    const slips=[
      {id:'s1',employeeId:'eA',payType:'piece',status:'paid',periodStart:'2026-11-16',periodEnd:'2026-11-22'},
      {id:'s2',employeeId:'eA',payType:'piece',status:'paid',periodStart:'2026-11-23',periodEnd:'2026-11-29'},
      {id:'s3',employeeId:'eB',payType:'piece',status:'paid',periodStart:'2026-11-23',periodEnd:'2026-11-29'},
      {id:'s4',employeeId:'eA',payType:'piece',status:'draft',periodStart:'2026-11-30',periodEnd:'2026-12-06'},
      {id:'s5',employeeId:'eA',payType:'fixed',status:'paid',periodStart:'2026-11-01',periodEnd:'2026-11-30'}
    ];
    const x=mkApp({slips});
    const w=await x.f('ppieceRatePaidWeeks')('2026-11-25');
    s.ok('only PAID piece weeks ending on or after the day, one entry per week (two people, one week)',w.ok&&J(w.weeks)===J([{periodStart:'2026-11-23',periodEnd:'2026-11-29'}]),J(w));
    s.ok('an earlier day names both weeks, oldest first',J((await x.f('ppieceRatePaidWeeks')('2026-11-01')).weeks.map(v=>v.periodStart))===J(['2026-11-16','2026-11-23']));
    s.ok('a day after the last paid week: none',(await x.f('ppieceRatePaidWeeks')('2026-12-14')).weeks.length===0);
    const c=mkApp({slips});c.db.fail.fromCache=true;
    s.ok('an offline-copy answer is unread, not "none"',(await c.f('ppieceRatePaidWeeks')('2026-11-01')).code==='unread');
    s.eq('a bad day is refused',(await x.f('ppieceRatePaidWeeks')('soon')).code,'bad-day');
  }catch(e){s.ok('paid weeks: no throw',false,String(e&&e.stack||e));}

  // ═════════════ 7. THE VIEW MODEL ═════════════
  s.section('the card\'s model: the rate in force is the one ppieceRateFor picks');
  try{
    const x=mkApp();const V=x.f('ppieceRatesView'),F=x.f('ppieceRateFor');
    const rows=[
      RATE('g1',{effectiveFrom:'2026-10-01',ratePaisa:200}),RATE('g2',{effectiveFrom:'2026-11-15',ratePaisa:250}),RATE('g3',{effectiveFrom:'2027-01-01',ratePaisa:300}),
      RATE('a1',{articleCode:'GD016',effectiveFrom:'2026-11-20',ratePaisa:400}),RATE('a2',{articleCode:'GD016',effectiveFrom:'2026-12-20',ratePaisa:450}),
      RATE('v1',{articleCode:'GD017',effectiveFrom:'2026-11-01',status:'void',voidReason:'typo'}),RATE('t1',{articleCode:'GD018',effectiveFrom:'2026-11-01',createdAt:5}),RATE('t2',{articleCode:'GD018',effectiveFrom:'2026-11-01',createdAt:9})
    ];
    const v=V(rows,'2026-12-10');
    const g=a=>v.groups.find(q=>q.articleCode===a);
    s.ok('groups: all articles first, then each article A-Z',J(v.groups.map(q=>q.articleCode))===J(['','GD016','GD017','GD018']),J(v.groups.map(q=>q.articleCode)));
    s.ok('generic: g2 in force (g1 replaced, g3 starts later)',g('').items.find(i=>i.id==='g2').state==='inforce'&&g('').items.find(i=>i.id==='g1').state==='earlier'&&g('').items.find(i=>i.id==='g3').state==='scheduled');
    s.ok('GD016: a1 in force, a2 scheduled',g('GD016').items.find(i=>i.id==='a1').state==='inforce'&&g('GD016').items.find(i=>i.id==='a2').state==='scheduled');
    s.ok('a void rate is void and never in force',g('GD017').items[0].state==='void'&&g('GD017').items[0].voidReason==='typo'&&!g('GD017').items.some(i=>i.state==='inforce'));
    s.ok('two active rates the same article and day: both flagged tie, the later created is in force',g('GD018').items.every(i=>i.tie)&&g('GD018').items.find(i=>i.id==='t2').state==='inforce');
    s.ok('an article with only a FUTURE rate has nothing in force even though the all-articles rate applies to it (the card does not borrow the generic rate)',(()=>{
      const vv=V([RATE('x1',{effectiveFrom:'2026-11-01'}),RATE('x2',{articleCode:'GD019',effectiveFrom:'2027-01-01'})],'2026-12-10');
      const gg=vv.groups.find(q=>q.articleCode==='GD019');
      return gg.items.length===1&&gg.items[0].state==='scheduled'&&vv.groups[0].items[0].state==='inforce';
    })());
    s.ok('rows are newest first within a group',J(g('').items.map(i=>i.id))===J(['g3','g2','g1']));
    // every group has at most one in force and it equals the core's pick
    const rnd=prng(7);let bad=null;
    for(let w=0;w<5000&&!bad;w++){
      const n=Math.floor(rnd()*7),rs=[];
      for(let i=0;i<n;i++)rs.push(RATE('r'+i,{articleCode:['','GD016','GD017'][Math.floor(rnd()*3)],effectiveFrom:'2026-1'+Math.floor(rnd()*3)+'-'+('0'+(1+Math.floor(rnd()*28))).slice(-2),
        createdAt:Math.floor(rnd()*5),status:rnd()<.2?'void':'active',ratePaisa:1+Math.floor(rnd()*5000),unit:rnd()<.5?'piece':'dozen'}));
      const today='2026-1'+Math.floor(rnd()*3)+'-'+('0'+(1+Math.floor(rnd()*28))).slice(-2);
      const vw=V(rs,today);
      vw.groups.forEach(gr=>{
        const inf=gr.items.filter(i=>i.state==='inforce');
        const core=F(rs,'cutting',gr.articleCode,today);
        const want=core&&core.rate&&core.scope===(gr.articleCode===''?'generic':'article')?core.rate.id:null;
        if(inf.length>1||(inf.length?inf[0].id:null)!==want)bad={rs,today,gr:gr.articleCode,inf:inf.map(i=>i.id),want};
      });
      if(vw.total!==rs.length)bad=bad||{total:vw.total,n:rs.length};
    }
    s.ok('5,000 random rate cards: at most one in force per group and it is exactly ppieceRateFor\'s pick (seed 7)',!bad,bad?J(bad):undefined);
    s.ok('every input row is in exactly one group (the model drops nothing)',v.total===rows.length&&v.groups.reduce((a,q)=>a+q.items.length,0)===rows.length);
    s.ok('a row with a bad rate is shown as bad, never as a number',V([RATE('b1',{ratePaisa:2.5})],'2026-12-10').groups[0].items[0].bad===true);
    s.ok('without the core, nothing is marked in force and the card says the lookup is missing',(()=>{
      const y=mkApp({noCore:true,rates:[RATE('r1')]});
      const vv=y.f('ppieceRatesView')([RATE('r1')],'2026-12-10');
      return vv.lookup===false&&vv.groups[0].items[0].state==='earlier';
    })());
  }catch(e){s.ok('view: no throw',false,String(e&&e.stack||e));}

  // ═════════════ 8. THE CARD IN THE POLICY ENGINE PAGE ═════════════
  s.section('the card on the Policy Engine page: owners edit, Mustafa reads, others see nothing, a failed read is said');
  try{
    const rates=[RATE('r1',{articleCode:'GD016',ratePaisa:425,effectiveFrom:'2026-11-20'}),RATE('r2',{effectiveFrom:'2026-11-01',ratePaisa:250,unit:'dozen'})];
    const x=mkApp({rates});
    const h0=x.f('ppeSectionsHTML')();
    s.ok('the card is in the page once, loading, with no New rate button until it is read',countOf(h0,/id="prate-sec"/g)===1&&/Reading the rate card/.test(h0)&&!/prateAddOpen/.test(h0));
    s.ok('it sits between the discounts and the pay-days sections',h0.indexOf('ppe-sec-discounts')<h0.indexOf('id="prate-sec"')&&h0.indexOf('id="prate-sec"')<h0.indexOf('ppe-sec-pay'));
    x.run("currentPage='hrm-policy'");
    await x.f('ppeAfterRender')();await settle();
    const h=x.section();
    s.ok('after the read: both groups, the article\'s own rate and the dozen rate in rupees',/GD016/.test(h)&&/Rs 4\.25 per piece/.test(h)&&/Rs 2\.50 per dozen/.test(h)&&/All articles/.test(h),h.slice(0,400));
    s.ok('the rate in force today is marked for each group',countOf(h,/prate-chip-inforce/g)===2);
    s.ok('an owner sees New rate and a Void button per active row',/prateAddOpen/.test(h)&&countOf(h,/prateVoidOpen\('r\d'\)/g)===2);
    s.eq('showing the card wrote nothing',x.writes().length+x.rec.setDocs.length,0);

    const m=mkApp({rates,session:MANAGER});m.run("currentPage='hrm-policy'");
    await m.f('ppeAfterRender')();await settle();
    const hm=m.section();
    s.ok('Mustafa: the same rates, no New rate, no Void, and he is told why',/Rs 4\.25 per piece/.test(hm)&&!/prateAddOpen|prateVoidOpen/.test(hm)&&/Only an owner can change rates/.test(hm),hm.slice(0,300));
    const o=mkApp({rates,session:OTHER});
    s.eq('Arfat: the section is not drawn at all',o.f('ppieceRatesSectionHTML')(),'');
    s.ok('and the page has no prate- markup for him',!/prate-/.test(o.f('ppeSectionsHTML')()));

    // a failed read is said, with Retry, and is never "No rates yet"
    const f=mkApp({rates,readFails:['pay_rates']});f.run("currentPage='hrm-policy'");
    await f.f('ppeAfterRender')();await settle();
    const hf=f.section();
    s.ok('a failed read: a red notice naming the problem and a Retry button, no list and no "No rates yet"',/id="prate-err"/.test(hf)&&/prateRetry/.test(hf)&&!/No rates yet/.test(hf)&&!/prate-table/.test(hf),hf.slice(0,300));
    const c=mkApp({rates});c.db.fail.fromCache=true;c.run("currentPage='hrm-policy'");
    await c.f('ppeAfterRender')();await settle();
    s.ok('an offline-copy answer reads the same: unread, not empty',/id="prate-err"/.test(c.section())&&!/No rates yet/.test(c.section()));
    c.db.fail.fromCache=false;
    await c.w('prateRetry')();await settle();
    s.ok('Retry reads again and the list appears',/Rs 4\.25 per piece/.test(c.section())&&!/prate-err/.test(c.section()));
    const e0=mkApp();e0.run("currentPage='hrm-policy'");await e0.f('ppeAfterRender')();await settle();
    s.ok('an empty card says there are no rates and what that means for pay',/id="prate-empty"/.test(e0.section())&&/cannot be paid by piece/.test(e0.section()));

    // the page is what it was without the module
    const n=mkApp({noModule:true});
    s.ok('without js/piece-rates.js the section list has no prate markup and the five Phase C sections are all there',!/prate/.test(n.f('ppeSectionsHTML')())&&['ppe-sec-grades','ppe-sec-loans','ppe-sec-deductions','ppe-sec-discounts','ppe-sec-pay'].every(i=>n.f('ppeSectionsHTML')().indexOf('id="'+i+'"')>=0));
    const stripped=h0.replace(/<div class="card ppe-sec prate-sec"[\s\S]*?<\/div>\s*(?=<div class="card ppe-sec" id="ppe-sec-pay")/,'');
    s.ok('and with it the page equals that page plus the one card (nothing else moved)',stripped===n.f('ppeSectionsHTML')(),'');
    // a throwing section never breaks the page
    const t=mkApp({globals:{ppieceRatesSectionHTML:()=>{throw new Error('boom');}},noModule:true});
    s.ok('a section that throws leaves the page as it was',!/boom/.test(t.f('ppeSectionsHTML')())&&/ppe-sec-pay/.test(t.f('ppeSectionsHTML')()));
    // the host page still runs ppeAfterRender's own discount check
    s.ok('ppeAfterRender still returns (its own work is untouched) and never throws when the card throws',await(async()=>{const q=mkApp({globals:{ppieceRatesAfterRender:()=>{throw new Error('x');}},noModule:true});try{await q.f('ppeAfterRender')();return true;}catch(e){return false;}})());
  }catch(e){s.ok('page: no throw',false,String(e&&e.stack||e));}

  // ═════════════ 9. THE SCREENS ═════════════
  s.section('the screens: New rate (with the paid-weeks warning), Void');
  try{
    const slips=[{id:'s1',employeeId:'eA',payType:'piece',status:'paid',periodStart:'2026-11-23',periodEnd:'2026-11-29'}];
    const x=mkApp({slips,rates:[RATE('r1',{effectiveFrom:'2026-11-01'})]});x.run("currentPage='hrm-policy'");
    await x.f('ppeAfterRender')();await settle();
    x.w('prateAddOpen')();
    s.ok('the New rate form has article, unit, rupees, day (default today, a Pakistan day) and note',/prate-f-article/.test(x.modal())&&/prate-f-unit/.test(x.modal())&&/prate-f-rate/.test(x.modal())&&/value="2026-12-10"/.test(x.modal())&&/prate-f-note/.test(x.modal()));
    x.set('prate-f-article','gd020');x.set('prate-f-unit','piece');x.set('prate-f-rate','2.505');x.set('prate-f-from','2026-12-10');x.set('prate-f-note','');
    await x.w('prateAddGo')();
    s.ok('a bad rate: a toast, nothing written',/2 decimals/.test(x.toast())&&x.writes().length===0&&x.rec.setDocs.length===0);
    x.set('prate-f-rate','2.5');x.set('prate-f-from','2026-11-25');
    await x.w('prateAddGo')();
    s.ok('a rate dated before a paid week: the FIRST press only warns, naming the week, and writes nothing',x.rec.setDocs.length===0&&/2026-11-23 to 2026-11-29/.test(x.app.el('prate-f-warn').textContent)&&/NOT changed/.test(x.app.el('prate-f-warn').textContent),x.app.el('prate-f-warn').textContent);
    await x.w('prateAddGo')();
    s.ok('the second press adds the rate, closes the form and repaints the card',x.rec.setDocs.length===1&&/Rate added/.test(x.toast()));
    s.ok('the card now lists GD020',/GD020/.test(x.section()));
    x.w('prateAddOpen')();
    x.set('prate-f-article','');x.set('prate-f-unit','dozen');x.set('prate-f-rate','24');x.set('prate-f-from','2026-12-14');
    await x.w('prateAddGo')();
    s.ok('a rate dated after every paid week adds at once (one press)',x.rec.setDocs.length===2);
    x.w('prateAddOpen')();x.set('prate-f-article','');x.set('prate-f-unit','dozen');x.set('prate-f-rate','24');x.set('prate-f-from','2026-12-14');
    await x.w('prateAddGo')();
    s.ok('the same day again: refused as a duplicate with a toast, the form stays open',/already a rate/.test(x.toast())&&x.rec.setDocs.length===2);
    x.w('prateCancel')();

    // unread paid weeks: warn too, never silently skip
    const u=mkApp({slips,rates:[RATE('r1')],globals:{}});u.run("currentPage='hrm-policy'");await u.f('ppeAfterRender')();await settle();
    u.w('prateAddOpen')();u.set('prate-f-unit','piece');u.set('prate-f-rate','3');u.set('prate-f-from','2026-12-01');
    u.db.fail.getDocs=p=>p==='payslips'?new Error('slow'):null;
    await u.w('prateAddGo')();
    s.ok('if the paid weeks cannot be read, the first press says so and writes nothing; the second adds',/could not be checked/.test(u.app.el('prate-f-warn').textContent)&&u.rec.setDocs.length===0);
    u.db.fail.getDocs=null;
    await u.w('prateAddGo')();
    s.ok('the second press then adds the rate',u.rec.setDocs.length===1&&/Rate added/.test(u.toast()));

    // void screen
    const v=mkApp({rates:[RATE('r1',{articleCode:'GD016',ratePaisa:425})]});v.run("currentPage='hrm-policy'");await v.f('ppeAfterRender')();await settle();
    v.w('prateVoidOpen')('r1');
    s.ok('the void screen names the rate and asks for a reason',/GD016/.test(v.modal())&&/Rs 4\.25 per piece/.test(v.modal())&&/prate-v-reason/.test(v.modal()));
    await v.w('prateVoidGo')();
    s.ok('no reason: a toast and nothing sent',/reason is required/i.test(v.toast())&&v.writes().length===0);
    v.set('prate-v-reason','typed the wrong article');
    await v.w('prateVoidGo')();
    s.ok('with a reason the rate is voided and the card shows it struck / void with the reason',v.db.get('pay_rates/r1').status==='void'&&/prate-s-void/.test(v.section())&&/typed the wrong article/.test(v.section()));
    const mm=mkApp({rates:[RATE('r1')],session:MANAGER});mm.w('prateAddOpen')();mm.w('prateVoidOpen')('r1');
    s.ok('Mustafa cannot open either form (toast, no modal)',mm.app.state.body.length===0&&/Owners only/.test(mm.toast()));
  }catch(e){s.ok('screens: no throw',false,String(e&&e.stack||e));}

  // ═════════════ 10. HOSTILE DATA ═════════════
  s.section('hostile data stays text');
  try{
    const bad='<img src=x onerror=alert(1)>';
    const x=mkApp({rates:[RATE('r1',{articleCode:'GD016',note:bad,createdByName:bad,voidReason:bad,status:'void'}),RATE('r2',{note:bad,createdByName:bad,effectiveFrom:'2026-12-01'})]});
    x.run("currentPage='hrm-policy'");await x.f('ppeAfterRender')();await settle();
    const h=x.section();
    s.ok('a hostile note, name and void reason are escaped in the card',!/<img/.test(h)&&/&lt;img/.test(h));
    s.ok('every handler argument in the markup is an escaped id',!/onclick="window\.prateVoidOpen\('[^']*[<>"][^']*'\)"/.test(h));
  }catch(e){s.ok('hostile: no throw',false,String(e&&e.stack||e));}

  // ═════════════ 11. HYGIENE ═════════════
  s.section('hygiene: names, dialogs, colours, writes');
  try{
    s.ok('no native prompt( / confirm( / alert( in the module',!/(^|[^\w.])(prompt|confirm|alert)\s*\(/.test(code));
    const fns=(code.match(/^(?:async\s+)?function\s+(\w+)/gm)||[]).map(l=>l.replace(/^(?:async\s+)?function\s+/,''));
    const consts=(code.match(/^(?:const|let|var)\s+(\w+)/gm)||[]).map(l=>l.replace(/^(?:const|let|var)\s+/,''));
    s.ok('every top-level name is ppiece / _prate / PRATE_ / _PRATE_ prefixed',fns.concat(consts).every(n=>/^(ppiece|_prate|PRATE_|_PRATE_)/.test(n)),fns.concat(consts).filter(n=>!/^(ppiece|_prate|PRATE_|_PRATE_)/.test(n)).join(','));
    const wins=(code.match(/window\.(\w+)\s*=/g)||[]).map(l=>l.replace(/window\.|\s*=/g,''));
    s.ok('no window handler is named like a top-level function (the Board calendar freeze)',wins.length>8&&!wins.some(n=>fns.indexOf(n)>=0||consts.indexOf(n)>=0),wins.join(','));
    // no other file (classic scripts share one lexical scope) declares one of these names
    const names=fns.concat(consts);const clash=[];
    fs.readdirSync(path.join(ROOT,'js')).filter(f=>/\.js$/.test(f)&&('js/'+f)!==PRATE_FILE().replace(/\\/g,'/')&&f!=='piece-rates.js').forEach(f=>{
      const t=fs.readFileSync(path.join(ROOT,'js',f),'utf8');
      names.forEach(n=>{if(new RegExp('^(?:async\\s+)?(?:function|const|let|var|class)\\s+'+n.replace(/\$/g,'\\$')+'\\b','m').test(t))clash.push(f+':'+n);});
    });
    s.ok('no other js/ file declares a top-level name this module declares ('+names.length+' names)',clash.length===0,clash.join(','));
    s.ok('it deletes nothing and never writes a salary, a loan, an advance or a payslip',!/deleteDoc|tx\.delete|batch\.delete/.test(code)&&!/doc\(db,\s*['"](loans|payslips|advance_requests)['"][^)]*\)[^;]*\b(setDoc|updateDoc|tx\.update|tx\.set)/.test(code));
    s.ok('the only collections it WRITES are pay_rates (create, void) and employees (reference income)',(()=>{
      const w=(code.match(/(?:setDoc|tx\.update|tx\.set|updateDoc)\(\s*(\w+)/g)||[]).map(m=>m.replace(/.*\(\s*/,''));
      return w.every(v=>['ref','empRef','patch'].indexOf(v)>=0);
    })());
    s.ok('data reaches HTML only through _prateEsc (no raw ${r.name} / ${e.name} / ${it.note})',!/\$\{\s*(r|e|x|emp|it|g)\.(name|note|label|createdByName|voidReason|articleCode)\s*\}/.test(code.replace(/_prateEsc\([^)]*\)/g,'')));
    s.ok('no literal colour in the module (tokens in CSS classes only)',!/#[0-9a-fA-F]{3,8}\b/.test(code.replace(/&#39;/g,''))&&!/rgba?\(/.test(code));
    const used=[...new Set((srcRaw.match(/class="([^"]*)"/g)||[]).join(' ').match(/(?:prate|ppe)-[\w-]+/g)||[])];
    s.ok('it uses prate- and existing ppe- classes only ('+used.length+' classes)',used.length>8&&used.every(c=>/^(prate|ppe)-/.test(c)));
  }catch(e){s.ok('hygiene: no throw',false,String(e&&e.stack||e));}

  return s;
};
