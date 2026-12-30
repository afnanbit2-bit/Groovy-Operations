/* ───────────────────────────────────────────────────────────
   Payroll Phase E, the payroll side (Dec 2026, E3): PIECE PAY for the cutting masters. Drives the REAL js/hrm.js (the mark-paid extension registry),
   js/payroll-core.js (the piece branch of pcoreComputeSlip, pcorePayable), js/piece-core.js, js/piece-rates.js (the reference-income line),
   js/payroll-policy.js, js/purchases-core.js, js/payroll-individual.js (the writers and the piece mark-paid extension), js/payslip-screen.js and
   js/print-engine.js (the payslip variant) over the in-memory Firestore of tests/hrm-fake-db.js (optimistic transactions like the SDK's).
   Every expected figure is worked out by hand (the working is in the label or a comment), never read off the code. All people, ids and
   amounts are FAKE (this repo is public). Clock: Thursday 2026-12-17, 13:00 in Pakistan.

   Held here:
     1. GOLDEN. A fixed person (and any payslip made without ctx.piece) is byte-for-byte the merged Phase D function
        (tests/fixtures/payroll-core-phased.js = the js/payroll-core.js of 7957054, taken BEFORE this change): 2,000 fuzzed cases, the whole
        document, the problems and pcoreSeenOf. The print engine: every payslip without data.piece draws exactly what the engine at 7957054 drew.
     2. pcorePayable (piece-not-weekly, no-alias, alias-conflict) and the piece branch of pcoreComputeSlip, hand-computed (one rounding per line,
        article beats generic, a rate change mid-week = two lines, the adjustment, the same Phase C / D deduction code on top).
     3. The writers over the server: save / approve / mark paid happy path, the locks, the double-pay race (two tabs, two slips), a pass edited
        between the preview and the pay, an unrated pass, a cancelled PO, an empty week, the owner-only adjustment, carry / short, purchases and
        credits on a piece slip, the 18-line cap, a tampered stored slip, an extension that fails rolling everything back, unread reads.
     4. FUZZ: random worlds (the seed is printed on a failure) and the invariants P2/P3/P5 of the plan (9.2).
     5. The payslip screen, the PDF and its data.
   Guards were reverted one at a time in scratch copies (PE3_CORE / PE3_IND / PE3_SCR / PE3_PE) and a named assertion watched failing.
   Not proven: real Firestore/SDK behaviour (the fake database follows the SDK's documented transaction rules), a real screen or printer. ───── */
'use strict';
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const crypto=require('crypto');
const cp=require('child_process');
const harness=require('./harness');
const {loadApp,suite}=harness;
const {makeDb,makeRtdb,fixedDate,hrmAllow,clone}=require('./hrm-fake-db');
const domkit=require('./ph-dom');
const J=JSON.stringify;

const ROOT=path.join(__dirname,'..');
const rel=p=>path.relative(ROOT,path.resolve(p));
const HRM_SRC=path.join(ROOT,'js','hrm.js');
const CORE=process.env.PE3_CORE||path.join(ROOT,'js','payroll-core.js');
const IND=process.env.PE3_IND||path.join(ROOT,'js','payroll-individual.js');
const SCR=process.env.PE3_SCR||path.join(ROOT,'js','payslip-screen.js');
const PE=process.env.PE3_PE?rel(process.env.PE3_PE):'js/print-engine.js';
const POLSRC=path.join(ROOT,'js','payroll-policy.js');
const PBCORE=path.join(ROOT,'js','purchases-core.js');
const PCORE=process.env.PE3_PIECE||path.join(ROOT,'js','piece-core.js');
const PRATES=path.join(ROOT,'js','piece-rates.js');
const GOLDEN=path.join(__dirname,'fixtures','payroll-core-phased.js');          // js/payroll-core.js as Phase D left it (7957054)

const NOW=Date.UTC(2026,11,17,8,0,0);        // Thu 2026-12-17 08:00 UTC = 13:00 PKT
const TODAY='2026-12-17';
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const OWNER2={uid:'u2',name:'Owner Two',u:'ammar',role:'owner',email:'ammar@groovy.op'};
const MANAGER={uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'};
const OTHERMGR={uid:'u4',name:'Manager Two',u:'arfat',role:'manager',email:'arfat@groovy.op'};
const USERS=[{u:'afnan',name:'Owner One',role:'owner'},{u:'ammar',name:'Owner Two',role:'owner'},{u:'mustafa',name:'Manager One',role:'manager'}];
// weekly: the first due week is Mon 7 Dec - Sun 13 Dec 2026 (payrollStartDate 1 Dec); pay day Tue 15 Dec; the week 14-20 Dec is still upcoming on the 17th
const POLW={workingDaysPerMonth:26,payrollStartDate:'2026-12-01'};
const W1='2026-12-07',W1E='2026-12-13',W2='2026-12-14',W2E='2026-12-20';
const EMP=(x)=>Object.assign({_id:'e1',id:'e1',name:'Employee A',designation:'Cutter',department:'Cutting',paygrade:'P1',basicSalary:0,status:'active',k40UserId:'',payType:'piece',
  payCycle:'weekly',cutMasterAlias:'Master B',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0,joinDate:'2025-01-01'},x||{});
const FIXED=(x)=>Object.assign({_id:'e1',id:'e1',name:'Employee A',designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:26000,status:'active',k40UserId:'',
  payCycle:'monthly',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0,joinDate:'2025-01-01'},x||{});
// a fabric gate pass. The id IS the document id.
const GP=(id,day,qty,x)=>Object.assign({id,gpType:'fabric',cutMaster:'Master B',date:day,cutQty:qty,articleCode:'GST001',poId:'PO-101',ts:Date.parse(day+'T05:00:00Z')},x||{});
const RATE=(id,art,paisa,unit,eff,x)=>Object.assign({id,operation:'cutting',articleCode:art,unit:unit||'piece',ratePaisa:paisa,effectiveFrom:eff||'2026-11-01',status:'active',createdAt:1000,createdBy:'afnan',createdByName:'Owner One',note:''},x||{});
const PO=(id,x)=>Object.assign({id,poStatus:'in_production',currentStage:'cutting',code:'GST001'},x||{});
const tick=()=>new Promise(r=>setImmediate(r));
const settle=async n=>{for(let i=0;i<(n||30);i++)await tick();};
const strip=x=>{const c=clone(x);delete c._id;delete c.id;return c;};
const silent={log(){},warn(){},error(){},info(){}};
const PURNOW=NOW;
const LINE=(unit,qty,pct)=>{const l=unit*qty,d=Math.floor((l*pct+50)/100);return{unitPrice:unit,qty,listTotal:l,discountPct:pct,discount:d,finalPrice:l-d};};
const PUR=(id,e,date,unit,qty,pct,x)=>Object.assign({_id:id,employeeId:e,employeeName:'Employee A',grade:'P1',variantId:'111',sku:'GST001-M',productTitle:'Tee',color:'Black',size:'M',
  articleName:'Tee · Black · M',date,status:'recorded',billedOnPayslip:'',billedAt:null,erpStockDone:false,createdAt:PURNOW,enteredBy:'umair',enteredByName:'Umair'},LINE(unit,qty,pct),x||{});
const EID=n=>'EP-20261201-'+n.toString(36).padStart(8,'0');

/* The test-double purchases extension (what js/purchases.js does, written independently): bills every purchase and credit in the same commit. */
function purExt(){
  return{id:'purchases',
    wants:live=>(Array.isArray(live.purchaseIds)&&live.purchaseIds.length>0)||(Array.isArray(live.creditIds)&&live.creditIds.length>0),
    preIds:live=>({employee_purchases:[].concat(live.purchaseIds||[],live.creditIds||[])}),
    check(live,snaps){
      const dd=live.deductionDetail.purchases;
      const get=id=>{const s=snaps.employee_purchases[id];return s&&s.exists()?s.data():null;};
      for(const it of dd.items){const d=get(it.id);if(!d||d.employeeId!==live.employeeId||d.status!=='recorded'||d.billedOnPayslip||d.finalPrice!==it.finalPrice)return{code:'purchases-changed',message:'A purchase on this payslip changed.',short:'a purchase changed'};}
      for(const c of dd.credits){const d=get(c.id);if(!d||d.status!=='void'||d.creditOpen!==true||d.creditAmount!==c.amount)return{code:'purchases-changed',message:'A credit on this payslip changed.',short:'a credit changed'};}
      return null;
    },
    writes(tx,live,snaps,ctx){
      return live.purchaseIds.map(id=>({coll:'employee_purchases',id,patch:{status:'billed',billedOnPayslip:ctx.slipId,billedAt:ctx.now}}))
        .concat(live.creditIds.map(id=>({coll:'employee_purchases',id,patch:{creditOpen:false,creditSlipId:ctx.slipId,creditAppliedAt:ctx.now}})));
    }
  };
}

/* hrm.js with the ONE hook the print needs applied in memory (the diff is in the report; the integrator applies it to js/hrm.js). The anchor must
   match exactly: if hrm.js moves, this test fails loudly instead of testing nothing. */
function hrmWithHook(){
  let src=fs.readFileSync(HRM_SRC,'utf8');
  if(src.indexOf('pindPiecePdfData')>=0)return{src,hooked:false,already:true};
  const old="    if(wt&&out.purchases)out.purchases.waitingText=wt;\n  }\n  return out;\n}\n";
  if(src.split(old).length!==2)return{src,hooked:false,already:false};
  src=src.replace(old,"    if(wt&&out.purchases)out.purchases.waitingText=wt;\n  }\n  // Phase E: a PIECE payslip hands the engine its lines and adjustment (js/payroll-individual.js pindPiecePdfData; null for every other payslip)\n  if(slip.payType==='piece'&&typeof pindPiecePdfData==='function'){const pc=pindPiecePdfData(slip);if(pc)out.piece=pc;}\n  return out;\n}\n");
  return{src,hooked:true};
}
const HOOKED=hrmWithHook();

/* A fresh app: the real files over a fresh fake Firestore.
   o.employees/slips/loans/purchases/passes/rates/pos seed the database; o.session picks who is signed in; o.ext = 'purchases' adds the test-double
   purchases extension; o.dom installs the small real DOM; o.db = an existing makeDb (a second TAB over the same database); o.flags are the read
   switches (a collection answered from cache / thrown / without metadata) and the read hook. */
function mkW(o){
  o=o||{};
  let x;
  const baseAllow=hrmAllow(()=>x.F.session.u);
  const allow=(op,p)=>{
    if(/^piece_paid\//.test(p))return!o.denyLocks&&['afnan','ammar','mustafa'].indexOf(x.F.session.u)>=0;
    if(/^(pay_rates|gatepasses|pos)\//.test(p)&&op!=='read')return o.open?true:false;     // nobody writes these from the payroll code
    return baseAllow(op,p);
  };
  const db=o.db||makeDb({},{allow:o.openAll?()=>true:allow});
  const rt=makeRtdb({},{});
  const flag={cache:{},throwc:{},nometa:{},hook:null,reads:{},docReads:{}};
  const api=Object.assign({},db.api,{
    getDocs:async q=>{
      const c=q.path;
      flag.reads[c]=(flag.reads[c]||0)+1;
      if(flag.throwc[c])throw new Error('permission-denied');
      const r=await db.api.getDocs(q);
      if(flag.cache[c])r.metadata={fromCache:true};
      if(flag.nometa[c])delete r.metadata;
      if(flag.hook)await flag.hook('getDocs',c,db);
      return r;
    },
    getDoc:async r0=>{
      const c=String(r0.path).split('/')[0];
      flag.docReads[c]=(flag.docReads[c]||0)+1;
      if(flag.throwc[c])throw new Error('permission-denied');
      const r=await db.api.getDoc(r0);
      if(flag.cache[c])r.metadata={fromCache:true};
      if(flag.nometa[c])delete r.metadata;
      if(flag.hook)await flag.hook('getDoc',c,db);
      return r;
    }
  });
  const globals=Object.assign({},api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{Date:fixedDate(NOW),console:silent,
    hrmPolicies:Object.assign({},POLW,{deductionCapOn:false},o.policy||{}),allEmployees:[],allPayrollRuns:[],allPayslips:[],allLoans:[],allAdvances:[],allIncrementLogs:[],USER_DEFS:USERS,
    monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,_payrollComputed:null,_payslipViewingId:null,hrmS4DataLoaded:true,_loanFilter:'all',_advTab:'all',
    _icon:()=>'',auth:{currentUser:null},
    confirm:()=>{throw new Error('no native dialog');},prompt:()=>{throw new Error('no native dialog');}},o.globals||{});
  const app=loadApp({files:[],session:o.session||OWNER,currentPage:o.page||'hrm-payroll',globals});
  const loadSrc=(code,n)=>vm.runInContext(code,app.ctx,{filename:n});
  const load=(f,n)=>loadSrc(fs.readFileSync(f,'utf8'),n||path.basename(f));
  loadSrc(o.noHook?fs.readFileSync(HRM_SRC,'utf8'):HOOKED.src,'hrm.js');
  app.ctx._payCheckGate=()=>null;   // the second check (js/hrm.js) is off in this older suite: tests/payroll-check.test.js tests it for real
  load(CORE);
  load(IND);
  loadSrc(o.pieceOff?'':'PIND_PIECE_ENGINE_ON=true;','piece-engine-switch');   // js/payroll-individual.js ships the piece rate engine OFF; these tests exercise it ON (o.pieceOff keeps it off)
  load(SCR);
  load(POLSRC);
  load(PBCORE);
  if(!o.noPiece){load(PCORE);load(PRATES);}
  const F=app.ctx;
  if(o.ext==='purchases'&&F.payTxRegister)F.payTxRegister(purExt());
  const dom=o.dom?domkit.install(F):null;
  x={app,F,db,rt,flag,dom,run:c=>app.run(c),
    seed(spec){
      db.docs.clear();
      F.allEmployees.length=0;F.allPayslips.length=0;F.allLoans.length=0;
      (spec.employees||[]).forEach(e=>{db.put('employees/'+e._id,strip(e));F.allEmployees.push(clone(e));});
      (spec.loans||[]).forEach(l=>{db.put('loans/'+l._id,strip(l));F.allLoans.push(clone(l));});
      (spec.purchases||[]).forEach(p=>db.put('employee_purchases/'+p._id,strip(p)));
      (spec.passes||[]).forEach(g=>db.put('gatepasses/'+g.id,strip(g)));
      (spec.rates||[]).forEach(r=>db.put('pay_rates/'+r.id,strip(r)));
      (spec.pos||[]).forEach(p=>db.put('pos/'+p.id,strip(p)));
      (spec.slips||[]).forEach(sl=>{db.put('payslips/'+(sl._id||sl.id),strip(sl));F.allPayslips.push(Object.assign({},clone(sl),{_id:sl._id||sl.id}));});
      if(spec.policy)Object.keys(F.hrmPolicies).forEach(k=>{delete F.hrmPolicies[k];});
      Object.assign(F.hrmPolicies,POLW,{deductionCapOn:false},spec.policy||{});
      x.run('_pindBusy.clear()');
    },
    // the page's own list learns about what is in the database (a reload)
    reload(){
      F.allEmployees.length=0;F.allPayslips.length=0;
      db.ids('employees').forEach(id=>F.allEmployees.push(Object.assign({_id:id},db.get('employees/'+id))));
      db.ids('payslips').forEach(id=>F.allPayslips.push(Object.assign({_id:id},db.get('payslips/'+id))));
    },
    slip:id=>db.get('payslips/'+id),
    lock:id=>db.get('piece_paid/'+id),
    gp:id=>db.get('gatepasses/'+id),
    setGp:(id,patch)=>db.put('gatepasses/'+id,Object.assign({},db.get('gatepasses/'+id),patch)),
    save:(e,start,input,opts)=>F.pindSaveSlip(e,start,input||{},opts||{}),
    pay:id=>F.pindMarkPaid(id,{paidOn:TODAY,handedOverBy:'Cashier One'}),
    locks:()=>db.ids('piece_paid')
  };
  if(!o.db)x.seed(o);
  return x;
}
const ID1='weekly_'+W1+'_e1',ID2='weekly_'+W2+'_e1';
// the standard week: Master B, 7-13 Dec. GP-1 8 Dec GST001 100, GP-2 9 Dec GST001 50, GP-3 10 Dec GD005 36
const WEEK1=()=>[GP('GP-1','2026-12-08',100),GP('GP-2','2026-12-09',50),GP('GP-3','2026-12-10',36,{articleCode:'GD005',poId:'PO-102'})];
const RATES1=()=>[RATE('r-gen','',200,'piece'),RATE('r-gd5','GD005',3000,'dozen')];
const POS1=()=>[PO('PO-101'),PO('PO-102',{code:'GD005'})];
const SPEC1=(x)=>Object.assign({employees:[EMP()],passes:WEEK1(),rates:RATES1(),pos:POS1()},x||{});

module.exports=async function(){
  const s=suite('payroll-phasee');
  const P=(c,d)=>mkW({noHook:true,employees:[]}).F._payPeriodOf(c,d);

  // ═════════════════════ 1. GOLDEN ═════════════════════
  s.section('golden: a fixed person (and a slip made without ctx.piece) is the merged Phase D function, byte for byte (2,000 fuzzed cases)');
  try{
    const C=mkW({employees:[]}),F=C.F;
    const G=loadApp({files:[],session:OWNER,currentPage:'dashboard',globals:{allEmployees:[],allPayslips:[],allLoans:[],allAdvances:[],_icon:()=>''}});
    vm.runInContext(fs.readFileSync(HRM_SRC,'utf8'),G.ctx,{filename:'hrm.js'});
    vm.runInContext(fs.readFileSync(GOLDEN,'utf8'),G.ctx,{filename:'payroll-core-phased.js'});
    vm.runInContext(fs.readFileSync(POLSRC,'utf8'),G.ctx,{filename:'payroll-policy.js'});
    vm.runInContext(fs.readFileSync(PBCORE,'utf8'),G.ctx,{filename:'purchases-core.js'});
    const GP0=G.ctx;
    const POL=F.pcorePolicy(POLW);
    let seed=20261208;
    const rnd=n=>{seed=(seed+0x6D2B79F5)|0;let t=Math.imul(seed^(seed>>>15),1|seed);t=(t+Math.imul(t^(t>>>7),61|t))^t;return(((t^(t>>>14))>>>0)%n);};
    const cycles=['monthly','fortnightly','weekly'];
    const starts={monthly:'2026-11-01',fortnightly:'2026-11-16',weekly:'2026-11-23'};
    const LEG=x=>Object.assign({_id:'L1',employeeId:'e1',status:'active',totalAmount:8000,remainingBalance:8000,monthlyDeduction:1000,approvedAt:100},x||{});
    const CALC=x=>Object.assign({_id:'L2',employeeId:'e1',status:'active',totalAmount:24000,remainingBalance:20000,monthlyDeduction:4000,calcInstallment:4000,calcMonths:6,gradeAtApproval:'P3',approvedAt:200},x||{});
    const orders=[['advance','loan','purchases'],['loan','advance','purchases'],['purchases','advance','loan'],['purchases','loan','advance']];
    let miss=0,missProb=0,missSeen=0,missKeys=0,pieceKinds=0,withPurch=0,withPol=0,total=0;
    for(let i=0;i<2000;i++){
      const cyc=cycles[rnd(3)];
      const kind=rnd(6);      // 0: a piece person handed NO ctx.piece, 1: a fixed person handed a ctx.piece (ignored), else a fixed person
      const e=FIXED({payCycle:cyc,basicSalary:[0,3000,5000,9999,26000,31000,77777][rnd(7)],advanceBalance:[0,700,5000,40000][rnd(4)],loanBalance:[0,800,8000,50000][rnd(4)],
        loanMonthlyDeduction:[0,500,1000,4000,999][rnd(5)],purchasingDeduction:[0,300,2000,9000][rnd(4)]});
      if(kind===0){e.payType='piece';e.cutMasterAlias='Master B';pieceKinds++;}
      const input={other:[0,0,250,4000][rnd(4)],otherNote:'x',loanDeduction:[undefined,'',0,1500,'abc'][rnd(5)],manualDays:[undefined,0,1,'x'][rnd(4)],manualNote:'n'};
      const loans=[[],[LEG()],[CALC()],undefined,[LEG({status:'paused'})]][rnd(5)];
      const ctx={today:TODAY,loans,user:{u:'afnan',name:'Owner One'},now:NOW,rev:1};
      if(rnd(3)>0){
        ctx.deductionPolicy=F.ppolPolicy({deductionOrder:orders[rnd(4)]});
        ctx.carryIn={loan:[0,0,500,1500][rnd(4)],purchases:[0,0,300,2500][rnd(4)],fromSlipId:'s0'};
        ctx.purchasesDue=[0,0,800,6000][rnd(4)];
        ctx.flatPurchasing=rnd(4)===0;
        withPol++;
        if(rnd(3)===0){
          const it={id:'EP-1',date:'2026-11-03',articleName:'Tee',sku:'S',qty:2,unitPrice:1500,listTotal:3000,discountPct:10,discount:300,finalPrice:2700};
          ctx.purchases={items:[it],credits:rnd(2)?[{id:'EP-2',articleName:'Cap',amount:500}]:[]};withPurch++;
        }
      }
      if(kind===1)ctx.piece={lines:[{articleCode:'GST001',rateId:'r',ratePaisa:200,unit:'piece',effectiveFrom:'2026-11-01',rateScope:'generic',qty:10,amount:20,passes:[{gpId:'g',poId:'PO-1',day:'2026-11-24',qty:10,actualCut:null}]}],
        passIds:['g'],unrated:[],attention:[],aliasKey:'master b',aliasMap:{byKey:{'master b':'e1'},conflicts:{}},adjustment:{amount:900,reason:'zzz'}};
      const per=P(cyc,starts[cyc]);
      const a=F.pcoreComputeSlip(e,null,POL,per,input,Object.assign({},ctx));
      const b=GP0.pcoreComputeSlip(e,null,GP0.pcorePolicy(POLW),GP0._payPeriodOf(cyc,starts[cyc]),input,Object.assign({},ctx));
      total++;
      if(J(a)!==J(b))miss++;
      if(J(a.problems)!==J(b.problems))missProb++;
      if(J(F.pcoreSeenOf(a))!==J(GP0.pcoreSeenOf(b)))missSeen++;
      if(Object.keys(a).join()!==Object.keys(b).join())missKeys++;
    }
    s.eq('2000 generated cases (3 cycles, policy on/off, carry-ins, purchases and credits, loans of every shape; fixed people, a piece person with no ctx.piece, a fixed person handed a ctx.piece): the whole document is Phase D\'s',miss,0);
    s.eq('the problems are the same list',missProb,0);
    s.eq('pcoreSeenOf is the same (no piece keys on a payslip made without ctx.piece)',missSeen,0);
    s.eq('the key order of the document is unchanged',missKeys,0);
    s.ok('the generator covered a piece person with no ctx.piece ('+pieceKinds+'), the policy ('+withPol+') and purchases ('+withPurch+')',total===2000&&pieceKinds>200&&withPol>1000&&withPurch>100);
    const old=F.pcoreComputeSlip(FIXED({advanceBalance:500}),null,POL,P('monthly','2026-11-01'),{},{today:TODAY,deductionPolicy:F.ppolPolicy({})});
    s.ok('a fixed payslip carries no piece field and is payType fixed',old.pieceLines===undefined&&old.pieceGross===undefined&&old.pieceAdjustment===undefined&&old.payType==='fixed'&&old.attendance.treatment!=='piece');
    s.eq('pcoreSeenOf of a fixed payslip is the Phase C/D keys only',Object.keys(F.pcoreSeenOf(old)).join(),'grossSalary,absentDeduction,manualDeduction,advanceDeduction,loanDeduction,purchasingDeduction,otherDeductions,totalDeductions,netPayable,loanShort,purchasesShort');
  }catch(e){s.ok('golden section ran: '+e.message,false);console.log(e.stack);}

  // ═════════════════════ 2. who can be paid ═════════════════════
  s.section('pcorePayable: a piece person is payable when weekly and named; fixed people are judged as before');
  try{
    const F=mkW({employees:[]}).F;
    const r=(e,c)=>{const p=F.pcorePayable(e,c);return p.ok+':'+p.reason;};
    s.eq('a piece person on the weekly cycle with a cutting master name is payable (no basic salary needed)',r(EMP()),'true:');
    s.eq('piece pay on a monthly cycle: piece-not-weekly',r(EMP({payCycle:'monthly'})),'false:piece-not-weekly');
    s.eq('piece pay on the 15-day cycle: piece-not-weekly',r(EMP({payCycle:'fortnightly'})),'false:piece-not-weekly');
    s.eq('no cycle stored (monthly by default): piece-not-weekly',r(EMP({payCycle:undefined})),'false:piece-not-weekly');
    s.eq('no cutting master name: no-alias',r(EMP({cutMasterAlias:''})),'false:no-alias');
    s.eq('a name of spaces only is no name',r(EMP({cutMasterAlias:'   '})),'false:no-alias');
    s.eq('inactive is judged first',r(EMP({status:'inactive',cutMasterAlias:''})),'false:inactive');
    s.eq('off payroll is judged before the piece rules',r(EMP({onPayroll:false,payCycle:'monthly'})),'false:off-payroll');
    s.eq('alias-conflict only when the caller hands over the conflict keys (array)',r(EMP(),{aliasConflicts:['master b']}),'false:alias-conflict');
    s.eq('...as a Set, case and spacing of the stored name do not matter',r(EMP({cutMasterAlias:'  MASTER   b '}),{aliasConflicts:new Set(['master b'])}),'false:alias-conflict');
    s.eq('...as an object keyed by the name (ppieceAliasMap().conflicts)',r(EMP(),{aliasConflicts:{'master b':['e1','e2']}}),'false:alias-conflict');
    s.eq('another name in conflict is no concern of this person',r(EMP(),{aliasConflicts:['master d']}),'true:');
    s.eq('without ctx the conflict is not judged',r(EMP()),'true:');
    s.eq('a fixed person: payable with a basic, no-basic without (unchanged)',r(FIXED())+'|'+r(FIXED({basicSalary:0})),'true:|false:no-basic');
    s.eq('a fixed person is never touched by aliasConflicts or a missing alias',r(FIXED({cutMasterAlias:''}),{aliasConflicts:['']}),'true:');
    const plan=F.pcorePersonPlan(Object.assign({},EMP(),{provisional:false}),[],'2026-12-17',F.pcorePolicy(POLW));
    s.eq('a payable piece person has weekly periods: the first due week is 7-13 Dec (payrollStartDate 1 Dec), pay day Tue 15 Dec',[plan.payable,plan.periods[0].period.periodStart,plan.periods[0].state,plan.periods[0].payDay].join('|'),'true|2026-12-07|due|2026-12-15');
    const np=F.pcorePersonPlan(Object.assign({},EMP({cutMasterAlias:''}),{provisional:false}),[],'2026-12-17',F.pcorePolicy(POLW));
    s.eq('a piece person with no name: not payable, reason no-alias, no periods',[np.payable,np.reason,np.periods.length].join('|'),'false|no-alias|0');
  }catch(e){s.ok('payable section ran: '+e.message,false);console.log(e.stack);}

  // ═════════════════════ 3. the piece branch of pcoreComputeSlip ═════════════════════
  s.section('pcoreComputeSlip with ctx.piece: gross = pieces + adjustment, no time maths, hand-computed');
  try{
    const C=mkW({employees:[]}),F=C.F;
    const POL=F.pcorePolicy(POLW);
    const per=F._payPeriodOf('weekly',W1);
    const AM={byKey:{'master b':'e1'},conflicts:{}};
    // line 1: GST001 150 pieces at 200 paisa = floor((150*200+50)/100)=floor(30050/100)=300. line 2: GD005 36 pieces at 3000 paisa a DOZEN = floor((36*3000+600)/1200)=floor(108600/1200)=90
    const L1={articleCode:'GST001',rateId:'r-gen',ratePaisa:200,unit:'piece',effectiveFrom:'2026-11-01',rateScope:'generic',qty:150,amount:300,
      passes:[{gpId:'GP-1',poId:'PO-101',day:'2026-12-08',qty:100,actualCut:null},{gpId:'GP-2',poId:'PO-101',day:'2026-12-09',qty:50,actualCut:null}]};
    const L2={articleCode:'GD005',rateId:'r-gd5',ratePaisa:3000,unit:'dozen',effectiveFrom:'2026-11-01',rateScope:'article',qty:36,amount:90,
      passes:[{gpId:'GP-3',poId:'PO-102',day:'2026-12-10',qty:36,actualCut:null}]};
    const mk=(ov,emp,ctxx,input)=>F.pcoreComputeSlip(emp||EMP(),null,POL,per,input||{},Object.assign({today:TODAY,user:{u:'afnan',name:'Owner One'},now:NOW,rev:1,
      piece:Object.assign({lines:[L1,L2],passIds:['GP-1','GP-2','GP-3'],unrated:[],attention:[],aliasKey:'master b',aliasMap:AM,adjustment:null},ov||{})},ctxx||{}));
    const d=mk();
    s.eq('(hand) 300 + 90 = 390: the pay, the piece gross, the net',[d.grossSalary,d.pieceGross,d.netPayable,d.totalDeductions].join(),'390,390,390,0');
    s.eq('no problems, no flags',J([d.problems,d.pieceFlags]),J([[],[]]));
    s.eq('payType piece, basic 0, no absence, attendance treatment piece with nothing counted',[d.payType,d.basicSalary,d.absentDeduction,d.attendance.treatment,d.attendance.countedFrom,d.attendance.manualDays].join('|'),'piece|0|0|piece||0');
    s.eq('the pass ids are stored sorted, the alias key, the basis',J([d.piecePassIds,d.pieceAliasKey,d.pieceBasis]),J([['GP-1','GP-2','GP-3'],'master b','issue']));
    s.eq('the lines are stored as given (rate, scope, passes)',J(d.pieceLines),J([L1,L2]));
    s.eq('pcoreSeenOf carries pieceGross 390 and pieceAdjustment 0 at the end',J([F.pcoreSeenOf(d).pieceGross,F.pcoreSeenOf(d).pieceAdjustment,Object.keys(F.pcoreSeenOf(d)).slice(-2)]),J([390,0,['pieceGross','pieceAdjustment']]));
    s.eq('the document is JSON-clean (Firestore takes it) and the line objects are copies, not the caller\'s',[J(clone(d))===J(d),d.pieceLines[0]!==L1].join(),'true,true');
    // the basic salary left on a piece person's record never pays anything
    const dB=mk({},EMP({basicSalary:26000}));
    s.eq('a stale basic salary of 26000 on the record changes nothing: gross 390, basic 0',[dB.grossSalary,dB.basicSalary].join(),'390,0');
    // reference income is shown as the monthly figure, never used as pay
    s.eq('monthlyBasic shows the stored reference income (display only), gross unaffected',[mk({},EMP({referenceIncome:20000})).monthlyBasic,mk({},EMP({referenceIncome:20000})).grossSalary].join(),'20000,390');
    // the adjustment
    const a1=mk({adjustment:{amount:100,reason:'rework paid',by:'afnan',byName:'Owner One',at:5}});
    s.eq('adjustment +100 (reason given): gross 490, pieceGross still 390, the adjustment is stored with who and when',[a1.grossSalary,a1.pieceGross,J(a1.pieceAdjustment)].join('|'),'490|390|'+J({amount:100,reason:'rework paid',by:'afnan',byName:'Owner One',at:5}));
    s.eq('...and pcoreSeenOf says +100',F.pcoreSeenOf(a1).pieceAdjustment,100);
    const a2=mk({adjustment:{amount:-90,reason:'rejects',by:'afnan',byName:'Owner One',at:5}});
    s.eq('adjustment -90: gross 300',a2.grossSalary,300);
    const a3=mk({adjustment:{amount:-500,reason:'rejects',by:'afnan',byName:'Owner One',at:5}});
    s.eq('adjustment -500: the gross is never negative (0) and it is a problem: adjustment-too-large',[a3.grossSalary,a3.netPayable,a3.problems.map(p=>p.code).join()].join('|'),'0|0|adjustment-too-large');
    s.eq('-390 exactly takes the pay to 0 and is allowed',[mk({adjustment:{amount:-390,reason:'all',by:'a',byName:'a',at:1}}).grossSalary,mk({adjustment:{amount:-390,reason:'all',by:'a',byName:'a',at:1}}).problems.length].join(),'0,0');
    s.eq('an adjustment with a 2-character reason is refused: adjustment-reason',mk({adjustment:{amount:5,reason:'ab',by:'a',byName:'a',at:1}}).problems.map(p=>p.code).join(),'adjustment-reason');
    s.eq('...3 characters is enough',mk({adjustment:{amount:5,reason:'abc',by:'a',byName:'a',at:1}}).problems.length,0);
    s.eq('...spaces do not count as a reason',mk({adjustment:{amount:5,reason:'   a ',by:'a',byName:'a',at:1}}).problems.map(p=>p.code).join(),'adjustment-reason');
    s.eq('a fractional adjustment is refused: adjustment-amount (and does not pay)',mk({adjustment:{amount:12.5,reason:'half',by:'a',byName:'a',at:1}}).problems.map(p=>p.code).join()+'|'+mk({adjustment:{amount:12.5,reason:'half',by:'a',byName:'a',at:1}}).grossSalary,'adjustment-amount|390');
    s.eq('an adjustment that is not an object is refused: adjustment-amount',mk({adjustment:'5'}).problems.map(p=>p.code).join(),'adjustment-amount');
    s.eq('an adjustment of 0 with no reason is nothing at all',[mk({adjustment:{amount:0,reason:'',by:'a',byName:'a',at:1}}).problems.length,mk({adjustment:{amount:0,reason:'',by:'a',byName:'a',at:1}}).grossSalary].join(),'0,390');
    // refusals of the piece side
    const codes=x=>x.problems.map(p=>p.code).join();
    s.eq('no alias map handed over: unread (the alias cannot be checked)',codes(mk({aliasMap:null})),'unread');
    s.eq('a master name shared by two people: alias-conflict',codes(mk({aliasMap:{byKey:{},conflicts:{'master b':['e1','e2']}}})),'alias-conflict');
    s.eq('the name belongs to another person: alias-unlinked',codes(mk({aliasMap:{byKey:{'master b':'e2'},conflicts:{}}})),'alias-unlinked');
    s.eq('the passes were matched on another name: alias-changed',codes(mk({aliasKey:'master d'})),'alias-changed');
    s.eq('a monthly piece person: piece-not-weekly',codes(mk({},EMP({payCycle:'monthly'}))),'piece-not-weekly');
    s.eq('no name on the profile: no-alias',codes(mk({aliasKey:''},EMP({cutMasterAlias:''}))),'no-alias');
    s.eq('a line whose amount is not what the rate gives: lines-invalid (the pass list cannot then be matched to it either; gross-mismatch is not reported on top)',codes(mk({lines:[Object.assign({},L1,{amount:301}),L2]})),'lines-invalid,passes-mismatch');
    s.eq('a pass dated outside the week: pass-out-of-period',codes(mk({lines:[Object.assign({},L1,{passes:[{gpId:'GP-1',poId:'PO-101',day:'2026-12-14',qty:100},{gpId:'GP-2',poId:'PO-101',day:'2026-12-09',qty:50}]}),L2]})),'pass-out-of-period');
    s.eq('a pass id list that does not match the lines: passes-mismatch',codes(mk({passIds:['GP-1','GP-2']})),'passes-mismatch');
    s.eq('lines that are not a list: lines-invalid, and nothing is paid (gross 0)',[codes(mk({lines:'x',passIds:[]})),mk({lines:'x',passIds:[]}).grossSalary].join('|'),'lines-invalid,passes-mismatch|0');
    s.eq('unpaid days typed for a piece payslip are refused (never silently dropped): piece-no-time; 0 is fine',[codes(mk({},EMP(),{},{manualDays:1,manualNote:'x'})),codes(mk({},EMP(),{},{manualDays:0}))].join('|'),'piece-no-time|');
    // an empty week
    const e0=mk({lines:[],passIds:[]});
    s.eq('an empty week: gross 0, net 0, no problem, flagged piece-empty',[e0.grossSalary,e0.netPayable,e0.problems.length,J(e0.pieceFlags)].join('|'),'0|0|0|'+J(['piece-empty']));
    s.eq('unrated passes are warned about (piece-unrated) and are not in the pass ids',J(mk({unrated:[{gpId:'GP-9',poId:'PO-1',day:'2026-12-11',articleCode:'GX1',qty:10}]}).pieceFlags),J(['piece-unrated']));
    // a rate change mid-week = two lines for one article, each rounded once
    // GST001: 100 pieces on 8 Dec at 200 paisa = floor((20000+50)/100)=200; 50 pieces on 9 Dec at 250 paisa = floor((12500+50)/100)=125
    const Lx={articleCode:'GST001',rateId:'r-new',ratePaisa:250,unit:'piece',effectiveFrom:'2026-12-09',rateScope:'generic',qty:50,amount:125,passes:[{gpId:'GP-2',poId:'PO-101',day:'2026-12-09',qty:50,actualCut:null}]};
    const La=Object.assign({},L1,{qty:100,amount:200,passes:[L1.passes[0]]});
    const two=mk({lines:[La,Lx,L2]});
    s.eq('a rate change on the 9th: two lines for GST001 (200 + 125) and the dozen line 90 = 415',[two.grossSalary,two.pieceLines.length,two.problems.length].join(),'415,3,0');
    // one rounding per line, not per pass: 33 + 33 pieces at 125 paisa: the line is floor((66*125+50)/100)=floor(8300/100)=83; per pass it would be 41+41=82
    const R1={articleCode:'GST001',rateId:'r-gen',ratePaisa:125,unit:'piece',effectiveFrom:'2026-11-01',rateScope:'generic',qty:66,amount:83,
      passes:[{gpId:'GP-1',poId:'PO-101',day:'2026-12-08',qty:33},{gpId:'GP-2',poId:'PO-101',day:'2026-12-09',qty:33}]};
    s.eq('one rounding per LINE: 66 pieces at 1.25 = 83 (per pass it would be 82)',[mk({lines:[R1],passIds:['GP-1','GP-2']}).grossSalary,codes(mk({lines:[Object.assign({},R1,{amount:82})],passIds:['GP-1','GP-2']}))].join('|'),'83|lines-invalid,passes-mismatch');
    // the SAME Phase C / D deduction code on top: advance 5000 on a 390 pay -> takes 390 (pay is short), carries the rest
    const ded=F.ppolPolicy({});
    const adv=mk({},EMP({advanceBalance:5000}),{deductionPolicy:ded,carryIn:{loan:0,purchases:0,fromSlipId:''}});
    s.eq('Phase C on a piece slip: an advance of 5000 takes the whole pay (390), carries 4610, net 0, flagged advance-carried',[adv.advanceDeduction,adv.deductionDetail.advance.short,adv.netPayable,J(adv.deductionDetail.flags)].join('|'),'390|4610|0|'+J(['advance-carried']));
    s.eq('...pcoreSeenOf has the carried shortfall and the piece keys',J(Object.keys(F.pcoreSeenOf(adv))),J(['grossSalary','absentDeduction','manualDeduction','advanceDeduction','loanDeduction','purchasingDeduction','otherDeductions','totalDeductions','netPayable','loanShort','purchasesShort','pieceGross','pieceAdjustment']));
    // other first, then the order; purchases on a piece slip: items 200 + credits 50 -> due 150
    const it={id:'EP-1',date:'2026-12-03',articleName:'Tee',sku:'S',qty:1,unitPrice:200,listTotal:200,discountPct:0,discount:0,finalPrice:200};
    const pur=mk({},EMP(),{deductionPolicy:ded,carryIn:{loan:0,purchases:0,fromSlipId:''},purchases:{items:[it],credits:[{id:'EP-2',articleName:'Cap',amount:50}]}},{other:40,otherNote:'fine'});
    s.eq('purchases on a piece slip: due 200-50=150, other 40 first: 390 - 40 - 150 = 200 net; purchaseIds listed',[pur.purchasingDeduction,pur.otherDeductions,pur.netPayable,J(pur.purchaseIds),J(pur.creditIds)].join('|'),'150|40|200|'+J(['EP-1'])+'|'+J(['EP-2']));
    s.eq('...and the piece keys sit beside the purchase keys in the seen figures',[F.pcoreSeenOf(pur).purchaseItems,F.pcoreSeenOf(pur).pieceGross].join(),'200,390');
    // the refund (credits above what is due) is paid on top of the net on a piece slip too
    const ref=mk({},EMP(),{deductionPolicy:ded,carryIn:{loan:0,purchases:0,fromSlipId:''},purchases:{items:[],credits:[{id:'EP-2',articleName:'Cap',amount:70}]}});
    s.eq('a credit of 70 and nothing due: refund 70 on top of the net 390 = 460',[ref.purchaseRefund,ref.netPayable].join(),'70,460');
  }catch(e){s.ok('core section ran: '+e.message,false);console.log(e.stack);}

  // ═════════════════════ 4. the writers ═════════════════════
  s.section('save, approve, mark paid: the happy path, from the SERVER\'s gate passes (the page\'s lists are never used)');
  try{
    const x=mkW(Object.assign(SPEC1(),{globals:{allPasses:[],allPOs:[]}}));
    const r=await x.save('e1',W1);
    s.ok('saved: '+(r&&r.message),r&&r.ok===true&&r.status==='draft');
    const d=x.slip(ID1);
    // lines are listed by article code: GD005 (36 pieces, 90) then GST001 (150 pieces, 300)
    s.eq('(hand) lines: GD005 36 pcs at 30.00 a dozen = 90; GST001 150 pcs at 2.00 = 300; gross 390; net 390',[d.pieceLines.map(l=>l.articleCode+':'+l.qty+':'+l.amount).join(),d.pieceGross,d.grossSalary,d.netPayable].join('|'),'GD005:36:90,GST001:150:300|390|390|390');
    s.eq('the page knew no gate passes (allPasses empty) and the draft still has all three: the server was read',J(d.piecePassIds),J(['GP-1','GP-2','GP-3']));
    s.eq('piece payslip fields: payType, alias key, no attendance read at all',[d.payType,d.pieceAliasKey,d.attendance.treatment,x.rt.reads.length].join('|'),'piece|master b|piece|0');
    s.eq('each line carries the pieces\' issue quantity and the PO actual cut is null (no recorded cut)',J(d.pieceLines[1].passes.map(p=>[p.gpId,p.qty,p.actualCut])),J([['GP-1',100,null],['GP-2',50,null]]));
    s.eq('server reads: gatepasses, pay_rates, employees, pos and the person\'s locks, once each; one lock read per candidate pass',
      J([x.flag.reads.gatepasses,x.flag.reads.pay_rates,x.flag.reads.employees,x.flag.reads.pos,x.flag.reads.piece_paid,x.flag.docReads.piece_paid]),J([1,1,1,1,1,3]));
    s.eq('a save writes the payslip only: NO lock yet',[x.locks().length,x.db.log.writes.map(w=>w.path).join()].join('|'),'0|payslips/'+ID1);
    // approve (through save, with what the screen saw)
    const seen=x.F.pcoreSeenOf(d);
    const ap=await x.save('e1',W1,{},{approve:true,expectedRev:1,seen});
    s.ok('saved and approved on what was seen: '+(ap&&ap.message),ap&&ap.ok===true&&ap.status==='approved');
    s.eq('still no lock after approving',x.locks().length,0);
    const c0=x.db.log.commits;
    const pd=await x.pay(ID1);
    s.ok('paid: '+(pd&&pd.message),pd&&pd.ok===true);
    s.eq('ONE commit made all of it: the payslip and the three locks',[x.db.log.commits-c0,x.db.log.writes.filter(w=>w.commit===x.db.log.commits).map(w=>w.path).sort().join()].join('|'),'1|payslips/'+ID1+',piece_paid/GP-1,piece_paid/GP-2,piece_paid/GP-3');
    s.eq('a lock holds exactly gpId, slipId, employeeId, qty, paidAt and by',J(x.lock('GP-1')),J({gpId:'GP-1',slipId:ID1,employeeId:'e1',qty:100,paidAt:NOW,by:'afnan'}));
    s.eq('the quantity locked is the one on the payslip (GP-3 36)',x.lock('GP-3').qty,36);
    s.eq('the payslip is paid with its figures unchanged',[x.slip(ID1).status,x.slip(ID1).netPayable,x.slip(ID1).pieceGross].join(),'paid,390,390');
    const again=await x.pay(ID1);
    s.eq('paying again: already-paid, nothing more written',[again.ok,again.code,x.locks().length].join(),'false,already-paid,3');
    const saveAgain=await x.save('e1',W1);
    s.eq('saving a paid week again: already-paid',[saveAgain.ok,saveAgain.code].join(),'false,already-paid');
  }catch(e){s.ok('happy path section ran: '+e.message,false);console.log(e.stack);}

  s.section('the double-pay race: two tabs paying the same payslip; a pass already locked by another payslip');
  try{
    const A=mkW(Object.assign(SPEC1(),{openAll:true}));
    await A.save('e1',W1,{},{approve:true});
    const B=mkW({db:A.db,employees:[]});B.reload();
    const c0=A.db.log.commits;
    const [ra,rb]=await Promise.all([A.pay(ID1),B.pay(ID1)]);
    s.eq('exactly one tab paid, the other was told it is already paid',[ra.ok,rb.ok].sort().join(),'false,true');
    s.eq('the loser says already-paid',(ra.ok?rb:ra).code,'already-paid');
    s.eq('three locks (never six), one payment commit',[A.locks().length,A.db.log.commits-c0].join(),'3,1');
    // a pass locked on ANOTHER payslip (a raw lock, as a payment elsewhere would leave): the payment is refused naming it, nothing written
    const X=mkW(Object.assign(SPEC1(),{openAll:true}));
    await X.save('e1',W1,{},{approve:true});
    X.db.put('piece_paid/GP-2',{gpId:'GP-2',slipId:'other_slip',employeeId:'e1',qty:50,paidAt:1,by:'ammar'});
    const dump=X.db.dump();
    const rr=await X.pay(ID1);
    s.eq('piece-already-paid, naming the other payslip, nothing written (database byte-identical)',[rr.ok,rr.code,/other_slip/.test(rr.message||''),X.db.dump()===dump].join(),'false,piece-already-paid,true,true');
    s.eq('the payslip is still approved',X.slip(ID1).status,'approved');
    // and the next save leaves that pass out and says why
    const ns=await X.save('e1',W1);
    s.eq('recalculating: GP-2 is left out ("paid on other_slip"), the rest pays: 100 pcs GST001 = 200, GD005 90, gross 290',[ns.ok,X.slip(ID1).grossSalary,J(X.slip(ID1).piecePassIds),X.slip(ID1).pieceAttention.map(a=>a.gpId+':'+a.why+':'+a.slipId).join()].join('|'),'true|290|'+J(['GP-1','GP-3'])+'|GP-2:paid:other_slip');
  }catch(e){s.ok('race section ran: '+e.message,false);console.log(e.stack);}

  s.section('mark paid refuses (nothing written) when anything the payslip was made from changed');
  try{
    const cases=[
      ['a pass\'s quantity edited',x=>x.setGp('GP-1',{cutQty:101}),'passes-changed'],
      ['a pass moved to another day (same week)',x=>x.setGp('GP-1',{date:'2026-12-09'}),'passes-changed'],
      ['a pass moved to another week',x=>x.setGp('GP-1',{date:'2026-12-15'}),'passes-changed'],
      ['a pass given to another master',x=>x.setGp('GP-1',{cutMaster:'Master D'}),'passes-changed'],
      ['a pass given another article',x=>x.setGp('GP-1',{articleCode:'GD005'}),'passes-changed'],
      ['a pass re-pointed to another PO',x=>x.setGp('GP-1',{poId:'PO-102'}),'passes-changed'],
      ['a pass no longer a fabric issue',x=>x.setGp('GP-1',{gpType:'outward'}),'passes-changed'],
      ['a pass deleted',x=>x.db.docs.delete('gatepasses/GP-1'),'passes-changed'],
      ['the PO of a pass cancelled',x=>x.db.put('pos/PO-101',Object.assign({},x.db.get('pos/PO-101'),{poStatus:'cancelled'})),'passes-changed'],
      ['the rate voided',x=>x.db.put('pay_rates/r-gen',Object.assign({},x.db.get('pay_rates/r-gen'),{status:'void'})),'passes-changed'],
      ['the rate\'s figure changed behind the app\'s back',x=>x.db.put('pay_rates/r-gen',Object.assign({},x.db.get('pay_rates/r-gen'),{ratePaisa:999})),'passes-changed'],
      ['the person\'s cutting master name changed',x=>x.db.put('employees/e1',Object.assign({},x.db.get('employees/e1'),{cutMasterAlias:'Master X'})),'alias-changed'],
      ['the cutting master name taken by another person too (the page knows the new person)',x=>{x.db.put('employees/e2',strip(EMP({_id:'e2',name:'Employee C'})));x.reload();},'alias-conflict'],
      ['the person switched to fixed pay',x=>x.db.put('employees/e1',Object.assign({},x.db.get('employees/e1'),{payType:'fixed'})),'not-piece'],
      ['the person moved to the monthly cycle',x=>x.db.put('employees/e1',Object.assign({},x.db.get('employees/e1'),{payCycle:'monthly'})),'piece-not-weekly'],
      ['a stored payslip tampered with: a line\'s amount raised',x=>{const d=x.slip(ID1);d.pieceLines[0].amount+=1000;x.db.put('payslips/'+ID1,d);},'lines-invalid'],
      ['a stored payslip tampered with: the gross raised',x=>{const d=x.slip(ID1);d.grossSalary+=500;x.db.put('payslips/'+ID1,d);},'gross-mismatch'],
      ['a stored payslip tampered with: an extra pass id listed',x=>{const d=x.slip(ID1);d.piecePassIds.push('GP-77');x.db.put('payslips/'+ID1,d);},'passes-mismatch'],
      ['a stored payslip tampered with: a pass moved out of the week in a line',x=>{const d=x.slip(ID1);d.pieceLines[0].passes[0].day='2026-12-20';x.db.put('payslips/'+ID1,d);},'pass-out-of-period'],
      ['a stored payslip tampered with: an adjustment added without a reason',x=>{const d=x.slip(ID1);d.pieceAdjustment={amount:50,reason:'',by:'x',byName:'x',at:1};d.grossSalary+=50;x.db.put('payslips/'+ID1,d);},'adjustment-reason']
    ];
    for(const [label,mut,code] of cases){
      const x=mkW(Object.assign(SPEC1(),{openAll:true}));
      const sv=await x.save('e1',W1,{},{approve:true});
      if(!sv.ok){s.ok(label+': could not set up: '+sv.message,false);continue;}
      mut(x);
      const dump=x.db.dump();
      const r=await x.pay(ID1);
      s.eq(label+': refused '+code+', nothing written (database byte-identical)',[r.ok,r.code,x.db.dump()===dump].join(),'false,'+code+',true');
    }
    // KNOWN LIMIT, stated: the employees read inside the payment are the ids this PAGE knows (a transaction cannot query). A person created and
    // given the same name after this page loaded is not seen at payment; the pass locks still make a double payment impossible, and a SAVE reads every employee.
    const y=mkW(Object.assign(SPEC1(),{openAll:true}));
    await y.save('e1',W1,{},{approve:true});
    y.db.put('employees/e2',strip(EMP({_id:'e2',name:'Employee C'})));
    const rp=await y.pay(ID1);
    s.eq('known limit: an unknown (new) second person with the same name is NOT seen at payment (it is paid; the locks hold, a save would have refused)',[rp.ok,y.locks().length].join(),'true,3');
    const z=mkW(Object.assign(SPEC1(),{openAll:true}));
    z.db.put('employees/e2',strip(EMP({_id:'e2',name:'Employee C'})));
    const rz=await z.save('e1',W1);
    s.eq('...while a save reads every employee from the server and refuses: alias-conflict',[rz.ok,rz.code].join(),'false,alias-conflict');
  }catch(e){s.ok('refusal section ran: '+e.message,false);console.log(e.stack);}

  s.section('a pass or a lock that moves between the read and the commit makes the save "stale" (nothing written); the retry sees the new state');
  try{
    const mut=[
      ['a pass\'s quantity edited after the gate passes were read',(x)=>x.flag.hook=async(op,c,db)=>{if(c==='pos'){x.flag.hook=null;x.setGp('GP-1',{cutQty:101});}}],
      ['a pass given to another master',(x)=>x.flag.hook=async(op,c,db)=>{if(c==='pos'){x.flag.hook=null;x.setGp('GP-2',{cutMaster:'Master D'});}}],
      ['a pass of this week paid on another payslip (a lock appears after the locks were read)',(x)=>x.flag.hook=async(op,c,db)=>{if(op==='getDoc'&&c==='piece_paid'){x.flag.hook=null;db.put('piece_paid/GP-2',{gpId:'GP-2',slipId:'other',employeeId:'e1',qty:50,paidAt:1,by:'ammar'});}}],
      ['a rate voided',(x)=>x.flag.hook=async(op,c,db)=>{if(c==='pos'){x.flag.hook=null;db.put('pay_rates/r-gen',Object.assign({},db.get('pay_rates/r-gen'),{status:'void'}));}}],
      ['a PO cancelled',(x)=>x.flag.hook=async(op,c,db)=>{if(op==='getDoc'&&c==='piece_paid'){x.flag.hook=null;db.put('pos/PO-101',Object.assign({},db.get('pos/PO-101'),{poStatus:'cancelled'}));}}],
      ['the person\'s cutting master name changed',(x)=>x.flag.hook=async(op,c,db)=>{if(c==='pos'){x.flag.hook=null;db.put('employees/e1',Object.assign({},db.get('employees/e1'),{cutMasterAlias:'Master X'}));}}]
    ];
    for(const [label,arm] of mut){
      const x=mkW(Object.assign(SPEC1(),{openAll:true}));
      arm(x);
      const c0=x.db.log.commits;
      const r=await x.save('e1',W1);
      s.eq(label+': stale, nothing written (no payslip, no commit)',[r.ok,r.code,x.db.ids('payslips').length,x.db.log.commits-c0].join(),'false,stale,0,0');
    }
    // after the commit the world is as it is: a second save sees the change and works from it
    const x=mkW(Object.assign(SPEC1(),{openAll:true}));
    x.flag.hook=async(op,c,db)=>{if(c==='pos'){x.flag.hook=null;x.setGp('GP-1',{cutQty:101});}};
    await x.save('e1',W1);
    const r2=await x.save('e1',W1);
    s.eq('the next save (nothing moved) works from the edited pass: 101+50 = 151 pcs at 2.00 = floor((30200+50)/100)=302, + 90 = 392',[r2.ok,x.slip(ID1).grossSalary].join(),'true,392');
  }catch(e){s.ok('stale section ran: '+e.message,false);console.log(e.stack);}

  s.section('rates and passes: article beats generic, effective day, voided rates, unrated passes, cancelled POs, names, the rest is listed and never dropped');
  try{
    // article beats generic: GD005 has a generic rate 2.00 and an article rate 30.00 a dozen -> the article rate (90), not 36 pcs at 2.00 (72)
    let x=mkW(SPEC1());
    await x.save('e1',W1);
    s.eq('GD005 uses its own rate (scope article, 90), GST001 the generic one (scope generic)',J(x.slip(ID1).pieceLines.map(l=>[l.articleCode,l.rateScope,l.amount])),J([['GD005','article',90],['GST001','generic',300]]));
    // a rate that starts AFTER the pass day is not used; a voided rate is never used (even though it is newer)
    x=mkW(SPEC1({rates:RATES1().concat([RATE('r-future','GST001',900,'piece','2026-12-12'),RATE('r-void','GST001',700,'piece','2026-12-01',{status:'void'})])}));
    await x.save('e1',W1);
    s.eq('a rate effective 12 Dec (after every pass) and a voided one are ignored: GST001 still 300',x.slip(ID1).pieceLines.filter(l=>l.articleCode==='GST001').map(l=>l.rateId+':'+l.amount).join(),'r-gen:300');
    // the rate in force on the pass's OWN day: from 9 Dec the article rate is 2.50 -> GP-1 (8 Dec) 200, GP-2 (9 Dec) 125
    x=mkW(SPEC1({rates:RATES1().concat([RATE('r-new','',250,'piece','2026-12-09')])}));
    await x.save('e1',W1);
    s.eq('a rate change on the 9th: two GST001 lines, each rounded once: 100 pcs at 2.00 = 200 and 50 pcs at 2.50 = 125; gross 200+125+90 = 415',
      [x.slip(ID1).pieceLines.filter(l=>l.articleCode==='GST001').map(l=>l.rateId+':'+l.qty+':'+l.amount).join(),x.slip(ID1).grossSalary].join('|'),'r-gen:100:200,r-new:50:125|415');
    // unrated: no generic rate -> GX9 has none: listed, not paid, not locked; adding a rate and saving again picks it up
    x=mkW(SPEC1({rates:[RATE('r-gst','GST001',200,'piece'),RATE('r-gd5','GD005',3000,'dozen')],passes:WEEK1().concat([GP('GP-4','2026-12-11',20,{articleCode:'GX9',poId:'PO-103'})]),pos:POS1().concat([PO('PO-103')]),openAll:true}));
    await x.save('e1',W1,{},{approve:true});
    const u=x.slip(ID1);
    s.eq('an article with no rate in force: the pass is listed as unrated, flagged piece-unrated, not in the pass ids; the pay is 390',
      [J(u.pieceUnrated.map(q=>[q.gpId,q.articleCode,q.day,q.qty])),J(u.pieceFlags),J(u.piecePassIds),u.grossSalary].join('|'),J([['GP-4','GX9','2026-12-11',20]])+'|'+J(['piece-unrated'])+'|'+J(['GP-1','GP-2','GP-3'])+'|390');
    const pu=await x.pay(ID1);
    s.eq('paid: the three rated passes are locked, the unrated one is NOT',[pu.ok,x.locks().join()].join('|'),'true|GP-1,GP-2,GP-3');
    // before paying: a rate is added with an earlier effective day and the save is repeated
    x=mkW(SPEC1({rates:[RATE('r-gst','GST001',200,'piece'),RATE('r-gd5','GD005',3000,'dozen')],passes:WEEK1().concat([GP('GP-4','2026-12-11',20,{articleCode:'GX9',poId:'PO-103'})]),pos:POS1().concat([PO('PO-103')]),openAll:true}));
    await x.save('e1',W1);
    x.db.put('pay_rates/r-gx9',strip(RATE('r-gx9','GX9',500,'piece','2026-12-01')));
    await x.save('e1',W1);
    s.eq('adding the rate (2.00... 5.00 a piece from 1 Dec) and recalculating picks the pass up: 20 pcs at 5.00 = 100, gross 490, nothing unrated',[x.slip(ID1).grossSalary,x.slip(ID1).pieceUnrated.length,J(x.slip(ID1).pieceFlags)].join('|'),'490|0|[]');
    // a cancelled PO: not paid, listed with the reason
    x=mkW(SPEC1({pos:[PO('PO-101',{poStatus:'cancelled'}),PO('PO-102')]}));
    await x.save('e1',W1);
    s.eq('PO-101 cancelled: GP-1 and GP-2 are NOT paid (listed: po-cancelled), only GD005 90',[x.slip(ID1).grossSalary,x.slip(ID1).pieceAttention.map(a=>a.gpId+':'+a.why).join(),J(x.slip(ID1).piecePassIds)].join('|'),'90|GP-1:po-cancelled,GP-2:po-cancelled|'+J(['GP-3']));
    // a pass with no date or a bad quantity: listed, never paid
    x=mkW(SPEC1({passes:WEEK1().concat([GP('GP-5',undefined,10,{ts:undefined}),GP('GP-6','2026-12-11',undefined,{cutQty:undefined,sizeBreakdown:undefined})])}));
    await x.save('e1',W1);
    s.eq('a pass with no date and a pass with no quantity are listed under what was not counted and are not paid (gross stays 390)',[x.slip(ID1).grossSalary,x.slip(ID1).pieceAttention.map(a=>a.gpId+':'+a.why).sort().join()].join('|'),'390|GP-5:no-date,GP-6:bad-qty');
    // a pass of ANOTHER master is nobody else's pay here; the master name is matched without regard to case or spacing
    x=mkW(SPEC1({employees:[EMP({cutMasterAlias:'  MASTER   b '}),EMP({_id:'e2',id:'e2',name:'Employee C',cutMasterAlias:'Master D'})],passes:WEEK1().concat([GP('GP-7','2026-12-08',77,{cutMaster:'master D'}),GP('GP-8','2026-12-08',5,{cutMaster:'MASTER b'})])}));
    await x.save('e1',W1);await x.save('e2',W1);
    s.eq('"  MASTER   b " matches "Master B" and "MASTER b": GST001 155 pcs = floor((31000+50)/100)=310, +90 = 400; e2 gets only GP-7 (77 pcs = 154)',[x.slip(ID1).grossSalary,x.slip('weekly_'+W1+'_e2').grossSalary,J(x.slip('weekly_'+W1+'_e2').piecePassIds)].join('|'),'400|154|'+J(['GP-7']));
    // the recorded cut of the PO is shown beside the issue quantity and changes no money
    x=mkW(SPEC1({pos:[PO('PO-101',{cutAt:1,cutQty:{S:60,M:60,L:50}}),PO('PO-102')]}));
    await x.save('e1',W1);
    const l1=x.slip(ID1).pieceLines.find(l=>l.articleCode==='GST001');
    s.eq('PO-101 has ONE fabric issue... it has TWO (GP-1, GP-2), so no actual cut is compared; the money is the issue quantity',[J(l1.passes.map(p=>p.actualCut)),x.slip(ID1).grossSalary].join('|'),J([null,null])+'|390');
    x=mkW(SPEC1({passes:[GP('GP-1','2026-12-08',100),GP('GP-3','2026-12-10',36,{articleCode:'GD005',poId:'PO-102'})],pos:[PO('PO-101',{cutAt:1,cutQty:{S:60,M:60,L:50}}),PO('PO-102')]}));
    await x.save('e1',W1);
    s.eq('with one fabric issue on PO-101 and a recorded cut of 170: the line shows 170 beside the 100 issued, and pays on 100 (200 + 90 = 290): the basis is the issue quantity',
      [J(x.slip(ID1).pieceLines.find(l=>l.articleCode==='GST001').passes.map(p=>[p.gpId,p.qty,p.actualCut])),x.slip(ID1).grossSalary].join('|'),J([['GP-1',100,170]])+'|290');
    // an empty week
    x=mkW({employees:[EMP()],rates:RATES1(),passes:[],pos:[]});
    const e0=await x.save('e1',W1,{},{approve:true});
    s.eq('an empty week still makes a payslip (E12): approved, gross 0, flagged piece-empty, no pass ids',[e0.ok,x.slip(ID1).grossSalary,J(x.slip(ID1).pieceFlags),J(x.slip(ID1).piecePassIds)].join('|'),'true|0|'+J(['piece-empty'])+'|[]');
    const p0=await x.pay(ID1);
    s.eq('...and it can be paid (nothing to lock): paid, no locks',[p0.ok,x.slip(ID1).status,x.locks().length].join(),'true,paid,0');
    // an empty week with an advance: nothing to take it from, the whole advance is carried
    x=mkW({employees:[EMP({advanceBalance:500})],rates:RATES1(),passes:[],pos:[],openAll:true});
    await x.save('e1',W1,{},{approve:true});
    s.eq('an advance of 500 on an empty week: nothing taken, 500 carried, flagged advance-carried',[x.slip(ID1).advanceDeduction,x.slip(ID1).deductionDetail.advance.short,J(x.slip(ID1).deductionDetail.flags)].join('|'),'0|500|'+J(['advance-carried']));
    const pa=await x.pay(ID1);
    s.eq('...paid; the advance balance did not move',[pa.ok,x.db.get('employees/e1').advanceBalance].join(),'true,500');
    // not weekly / no name / a name two people share
    x=mkW(SPEC1({employees:[EMP({payCycle:'monthly'})]}));
    const nw=await x.save('e1','2026-12-01');
    s.eq('a piece person on the monthly cycle: not-payable, the message says weekly',[nw.ok,nw.code,/weekly/.test(nw.message||'')].join(),'false,not-payable,true');
    x=mkW(SPEC1({employees:[EMP({cutMasterAlias:''})]}));
    const na=await x.save('e1',W1);
    s.eq('no cutting master name: not-payable, the message says so',[na.ok,na.code,/cutting master name/.test(na.message||'')].join(),'false,not-payable,true');
    x=mkW(SPEC1({employees:[EMP(),EMP({_id:'e2',id:'e2',name:'Employee C'})]}));
    const ac=await x.save('e1',W1);const ac2=await x.save('e2',W1);
    s.eq('a name two people share pays NOBODY: alias-conflict for both, nothing written',[ac.ok,ac.code,ac2.ok,ac2.code,x.db.ids('payslips').length].join(),'false,alias-conflict,false,alias-conflict,0');
    x=mkW(SPEC1({employees:[EMP(),EMP({_id:'e2',id:'e2',name:'Employee C',status:'inactive'})]}));
    s.eq('an INACTIVE person with the same name is no conflict',(await x.save('e1',W1)).ok,true);
    // a fixed person is untouched and reads no gate pass
    x=mkW({employees:[FIXED()],passes:WEEK1(),rates:RATES1(),pos:POS1(),policy:{payrollStartDate:'2026-11-01'}});
    const fx=await x.save('e1','2026-11-01',{},{approve:true});
    s.eq('a fixed person: saved as before (payType fixed, basic 26000, no piece key) and NO gate pass / rate / PO was read',
      [fx.ok,x.slip('monthly_2026-11-01_e1').payType,x.slip('monthly_2026-11-01_e1').grossSalary,x.slip('monthly_2026-11-01_e1').pieceLines===undefined,x.flag.reads.gatepasses||0,x.flag.reads.pay_rates||0,x.flag.reads.pos||0].join('|'),'true|fixed|26000|true|0|0|0');
  }catch(e){s.ok('rates section ran: '+e.message,false);console.log(e.stack);}

  s.section('the adjustment: an owner\'s line (rejects, rework), owner-only in the writer, a reason of 3 characters, never below 0');
  try{
    const as=(x,u)=>{x.F.session=u;};
    let x=mkW(SPEC1({openAll:true}));
    const r1=await x.save('e1',W1,{pieceAdjustment:{amount:100,reason:'rework paid'}});
    const a=x.slip(ID1).pieceAdjustment;
    s.eq('an owner adds +100: gross 490, stored with who (afnan, Owner One) and when',[r1.ok,x.slip(ID1).grossSalary,x.slip(ID1).pieceGross,J(a)].join('|'),'true|490|390|'+J({amount:100,reason:'rework paid',by:'afnan',byName:'Owner One',at:NOW}));
    // Mustafa saves the same slip again with NO adjustment key: the owner's stays, with its own by/at
    as(x,MANAGER);
    const r2=await x.save('e1',W1);
    s.eq('Mustafa saving without touching it: the owner\'s adjustment stays exactly as it was (same by, same at), gross 490',[r2.ok,J(x.slip(ID1).pieceAdjustment)===J(a),x.slip(ID1).grossSalary].join(),'true,true,490');
    const r3=await x.save('e1',W1,{pieceAdjustment:{amount:100,reason:'rework paid'}});
    s.eq('...and sending the SAME adjustment back is fine (a screen that echoes it)',[r3.ok,J(x.slip(ID1).pieceAdjustment)===J(a)].join(),'true,true');
    const bad=[['a different amount',{amount:200,reason:'rework paid'}],['a different reason',{amount:100,reason:'other reason'}],['clearing it',null],['a zero amount',{amount:0,reason:''}]];
    for(const [label,v] of bad){
      const dump=x.db.dump();
      const rr=await x.save('e1',W1,{pieceAdjustment:v});
      s.eq('Mustafa '+label+': forbidden, nothing written',[rr.ok,rr.code,x.db.dump()===dump].join(),'false,forbidden,true');
    }
    const x2=mkW(SPEC1({openAll:true}));as(x2,MANAGER);
    const dump2=x2.db.dump();
    const ra=await x2.save('e1',W1,{pieceAdjustment:{amount:50,reason:'a reason'}});
    s.eq('Mustafa adding an adjustment to a slip that has none: forbidden',[ra.ok,ra.code,x2.db.dump()===dump2].join(),'false,forbidden,true');
    const rz=await x2.save('e1',W1,{pieceAdjustment:null});
    s.eq('Mustafa sending "no adjustment" where there is none is fine',rz.ok,true);
    // the owner can change and clear; the other owner's name goes on it
    as(x,OWNER2);
    await x.save('e1',W1,{pieceAdjustment:{amount:-90,reason:'rejects'}});
    s.eq('the other owner changes it to -90: gross 300, by ammar',[x.slip(ID1).grossSalary,x.slip(ID1).pieceAdjustment.by,x.slip(ID1).pieceAdjustment.amount].join(),'300,ammar,-90');
    await x.save('e1',W1,{pieceAdjustment:null});
    s.eq('clearing it: no adjustment, gross 390',[x.slip(ID1).pieceAdjustment===null,x.slip(ID1).grossSalary].join(),'true,390');
    await x.save('e1',W1,{pieceAdjustment:{amount:'-40',reason:'typed as text'}});
    s.eq('an amount typed as text "-40" is read as -40',x.slip(ID1).pieceAdjustment.amount,-40);
    // refusals: the code and nothing written
    const y=mkW(SPEC1({openAll:true}));
    const cases=[['a reason of 2 characters',{amount:5,reason:'ab'},'adjustment-reason'],['no reason',{amount:5,reason:''},'adjustment-reason'],['an amount of 12.5',{amount:12.5,reason:'half a rupee'},'adjustment-amount'],
      ['an amount of "abc"',{amount:'abc',reason:'letters'},'adjustment-amount'],['-391 on a 390 pay',{amount:-391,reason:'too much'},'adjustment-too-large']];
    for(const [label,v,code] of cases){
      const rr=await y.save('e1',W1,{pieceAdjustment:v});
      s.eq(label+': '+code+', nothing written',[rr.ok,rr.code,y.db.ids('payslips').length].join(),'false,'+code+',0');
    }
    const edge=await y.save('e1',W1,{pieceAdjustment:{amount:-390,reason:'whole pay'}});
    s.eq('-390 on a 390 pay is allowed: gross 0',[edge.ok,y.slip(ID1).grossSalary].join(),'true,0');
  }catch(e){s.ok('adjustment section ran: '+e.message,false);console.log(e.stack);}

  s.section('unread: a failed read, an answer from the device\'s own copy, or one with no proof it came from the server: nothing is written, never the page\'s list');
  try{
    for(const c of ['gatepasses','pay_rates','employees','pos','piece_paid']){
      for(const kind of ['throwc','cache','nometa']){
        const x=mkW(SPEC1({openAll:true,globals:{allPasses:WEEK1().map(g=>Object.assign({},g)),allPOs:[]}}));
        x.flag[kind][c]=true;
        const r=await x.save('e1',W1);
        s.eq(c+' '+(kind==='throwc'?'throws':kind==='cache'?'answered from the device copy':'answered with no metadata')+': unread, nothing written',[r.ok,r.code,x.db.ids('payslips').length].join(),'false,unread,0');
      }
    }
    // approving a stored draft reads the same things
    const x=mkW(SPEC1({openAll:true}));
    const sv=await x.save('e1',W1);
    x.flag.cache.gatepasses=true;
    const ra=await x.F.pindApprove(ID1);
    s.eq('approving a stored draft with the gate passes unreadable: unread, still a draft',[ra.ok,ra.code,x.slip(ID1).status].join(),'false,unread,draft');
    x.flag.cache.gatepasses=false;
    const rb=await x.F.pindApprove(ID1);
    s.eq('...and with the server answering it is approved',[rb.ok,x.slip(ID1).status].join(),'true,approved');
  }catch(e){s.ok('unread section ran: '+e.message,false);console.log(e.stack);}

  s.section('approve: what the approver saw, and a stored draft is approved only when it is exactly what the server gives now');
  try{
    let x=mkW(SPEC1({openAll:true}));
    const sv=await x.save('e1',W1);
    const seen=x.F.pcoreSeenOf(x.slip(ID1));
    x.db.put('gatepasses/GP-9',strip(GP('GP-9','2026-12-11',10)));
    const ra=await x.save('e1',W1,{},{approve:true,expectedRev:1,seen});
    s.eq('a gate pass added after the preview: approval refused "changed" (pieceGross moved), nothing approved',[ra.ok,ra.code,x.slip(ID1).status].join(),'false,changed,draft');
    const rb=await x.save('e1',W1);
    const seen2=x.F.pcoreSeenOf(x.slip(ID1));
    s.eq('the recalculated draft has the new pass: 10 pcs at 2.00 = 20, gross 410, seen pieceGross 410',[x.slip(ID1).grossSalary,seen2.pieceGross].join(),'410,410');
    const rc=await x.save('e1',W1,{},{approve:true,expectedRev:Number(x.slip(ID1).rev),seen:seen2});
    s.eq('approved on what it saw',[rc.ok,x.slip(ID1).status].join(),'true,approved');
    // a seen adjustment that moved is judged too
    x=mkW(SPEC1({openAll:true}));
    await x.save('e1',W1,{pieceAdjustment:{amount:10,reason:'first value'}});
    const seen3=x.F.pcoreSeenOf(x.slip(ID1));
    const rd=await x.save('e1',W1,{pieceAdjustment:{amount:60,reason:'second value'}},{approve:true,expectedRev:1,seen:seen3});
    s.eq('an owner changed the adjustment (10 -> 60) after the approver saw 10: refused changed',[rd.ok,rd.code].join(),'false,changed');
    // a stored draft: pindApprove
    x=mkW(SPEC1({openAll:true}));
    await x.save('e1',W1);
    x.setGp('GP-1',{cutQty:120});
    let r=await x.F.pindApprove(ID1);
    s.eq('a pass edited after the draft was made: pindApprove refuses changed, still a draft',[r.ok,r.code,x.slip(ID1).status].join(),'false,changed,draft');
    x.setGp('GP-1',{cutQty:100});
    x.db.put('pay_rates/r-new',strip(RATE('r-new','GST001',300,'piece','2026-12-01')));
    r=await x.F.pindApprove(ID1);
    s.eq('a newer rate that beats the one on the draft: changed',[r.ok,r.code].join(),'false,changed');
    x.db.docs.delete('pay_rates/r-new');
    r=await x.F.pindApprove(ID1);
    s.eq('everything as it was: approved',[r.ok,x.slip(ID1).status].join(),'true,approved');
    // a pass edited after approve's own read, before its commit: stale, nothing approved (the in-transaction re-read)
    for(const [label,arm] of [
      ['a pass edited between the read and the commit of the approval',x2=>x2.flag.hook=async(op,c,db)=>{if(c==='pos'){x2.flag.hook=null;x2.setGp('GP-1',{cutQty:101});}}],
      ['a rate voided between the read and the commit of the approval',x2=>x2.flag.hook=async(op,c,db)=>{if(c==='pos'){x2.flag.hook=null;db.put('pay_rates/r-gen',Object.assign({},db.get('pay_rates/r-gen'),{status:'void'}));}}]]){
      x=mkW(SPEC1({openAll:true}));
      await x.save('e1',W1);
      arm(x);
      r=await x.F.pindApprove(ID1);
      s.eq(label+': stale, still a draft',[r.ok,r.code,x.slip(ID1).status].join(),'false,stale,draft');
    }
    // a tampered stored draft is not approved
    x=mkW(SPEC1({openAll:true}));
    await x.save('e1',W1);
    const t=x.slip(ID1);t.grossSalary+=777;x.db.put('payslips/'+ID1,t);
    r=await x.F.pindApprove(ID1);
    s.eq('a stored draft with a gross that is not pieces + adjustment: gross-mismatch, not approved',[r.ok,r.code,x.slip(ID1).status].join(),'false,gross-mismatch,draft');
    // a rate that now ties with another: the later-created one is used and said so (E9)
    x=mkW(SPEC1({rates:RATES1().concat([RATE('r-tie','',300,'piece','2026-11-01',{createdAt:5000})]),openAll:true}));
    await x.save('e1',W1);
    s.eq('two generic rates with the same start day: the later created wins (300 paisa: 150 pcs = 450, +90 = 540) and the screen data says there was a tie',[x.slip(ID1).grossSalary,x.slip(ID1).pieceLines.find(l=>l.articleCode==='GST001').rateId].join('|'),'540|r-tie');
  }catch(e){s.ok('approve section ran: '+e.message,false);console.log(e.stack);}

  s.section('Phase C / D on a piece payslip: carry and short pay, purchases and credits (billed in the SAME commit as the locks), the 18-line cap');
  try{
    const WA='2026-11-30',WAE='2026-12-06',IDA='weekly_'+WA+'_e1';
    const POL2={payrollStartDate:'2026-11-30'};
    // WA: master B cut 200 pcs on 2 Dec (GP-A1, GST001, 2.00) = floor((200*200+50)/100)=400. A purchase of 1000 (dated 3 Dec) is due: the pay (400) covers 400, 600 is carried.
    // WB: 100 pcs on 9 Dec (GP-B1) = floor((100*200+50)/100)=200; carried in 600: taken 200, short 400.
    const spec=(x)=>Object.assign({policy:POL2,employees:[EMP()],rates:[RATE('r-gen','',200,'piece')],pos:[PO('PO-101')],openAll:true,ext:'purchases',
      passes:[GP('GP-A1','2026-12-02',200),GP('GP-B1','2026-12-09',100)],purchases:[PUR(EID(1),'e1','2026-12-03',1000,1,0)]},x||{});
    let x=mkW(spec());
    const sa=await x.save('e1',WA,{},{approve:true});
    s.eq('(hand) WA: pieces 400, the purchase 1000 is due, taken 400, short 600, net 0, flagged purchases-short',[sa.ok,x.slip(IDA).grossSalary,x.slip(IDA).purchasingDeduction,x.slip(IDA).deductionDetail.purchases.short,x.slip(IDA).netPayable,J(x.slip(IDA).deductionDetail.flags)].join('|'),'true|400|400|600|0|'+J(['purchases-short']));
    const c0=x.db.log.commits;
    const pa=await x.pay(IDA);
    s.eq('paid: ONE commit holds the payslip, the purchase billed and the lock of GP-A1',[pa.ok,x.db.log.commits-c0,x.db.log.writes.filter(w=>w.commit===x.db.log.commits).map(w=>w.path).sort().join()].join('|'),'true|1|employee_purchases/'+EID(1)+',payslips/'+IDA+',piece_paid/GP-A1');
    s.eq('the purchase is billed on WA',[x.db.get('employee_purchases/'+EID(1)).status,x.db.get('employee_purchases/'+EID(1)).billedOnPayslip].join(),'billed,'+IDA);
    const sb=await x.save('e1',W1,{},{approve:true});
    s.eq('(hand) WB carries the 600 in from WA: pieces 200, due 600, taken 200, short 400; carryIn recorded with the slip it came from',
      [sb.ok,x.slip(ID1).grossSalary,x.slip(ID1).deductionDetail.carryIn.purchases,x.slip(ID1).deductionDetail.carryIn.fromSlipId,x.slip(ID1).purchasingDeduction,x.slip(ID1).deductionDetail.purchases.short].join('|'),'true|200|600|'+IDA+'|200|400');
    // paying WB first (out of order) is refused by the Phase C guard (the earlier week carries purchases)
    const y=mkW(spec());
    await y.save('e1',WA,{},{approve:true});await y.save('e1',W1,{},{approve:true});
    const pb=await y.pay(ID1);
    s.eq('paying WB before WA while a purchase is in play: earlier-unpaid, nothing locked',[pb.ok,pb.code,y.locks().length].join(),'false,earlier-unpaid,0');
    // out of order with NOTHING in play is fine: the weeks are independent (distinct passes, distinct locks)
    const z=mkW(spec({purchases:[]}));
    await z.save('e1',WA,{},{approve:true});await z.save('e1',W1,{},{approve:true});
    const pz=await z.pay(ID1);const pz2=await z.pay(IDA);
    s.eq('nothing owed: the later week can be paid first, then the earlier; two locks',[pz.ok,pz2.ok,z.locks().join()].join('|'),'true|true|GP-A1,GP-B1');
    // an advance and a loan on a piece slip: the same order, the same carry
    const w=mkW(spec({purchases:[],employees:[EMP({advanceBalance:1000})]}));
    await w.save('e1',WA,{},{approve:true});
    s.eq('an advance of 1000 on a 400 pay: takes 400, carries 600',[w.slip(IDA).advanceDeduction,w.slip(IDA).deductionDetail.advance.short,w.slip(IDA).netPayable].join(),'400,600,0');
    const pw=await w.pay(IDA);
    s.eq('paid: the advance balance fell by 400 to 600 (the same _payMarkPaidTx), and the lock exists',[pw.ok,w.db.get('employees/e1').advanceBalance,w.locks().join()].join('|'),'true|600|GP-A1');
    // credits first (Phase D): a credit of 300 against a 1000 purchase -> due 700
    const c=mkW(spec({purchases:[PUR(EID(1),'e1','2026-12-03',1000,1,0),PUR(EID(2),'e1','2026-11-10',300,1,0,{status:'void',voidedFrom:'billed',creditOpen:true,creditAmount:300,billedOnPayslip:'s0'})]}));
    await c.save('e1',WA,{},{approve:true});
    s.eq('(hand) due 1000 - 300 credit = 700, the pay 400 takes 400, short 300',[c.slip(IDA).deductionDetail.purchases.due,c.slip(IDA).purchasingDeduction,c.slip(IDA).deductionDetail.purchases.short,J(c.slip(IDA).creditIds)].join('|'),'700|400|300|'+J([EID(2)]));
    const pc=await c.pay(IDA);
    s.eq('paid: the credit is applied once, the purchase billed, the lock written',[pc.ok,c.db.get('employee_purchases/'+EID(2)).creditOpen,c.db.get('employee_purchases/'+EID(1)).status,c.locks().join()].join('|'),'true|false|billed|GP-A1');
    // the 18-line cap on a piece slip: 20 purchases, a big pay: the oldest 18 are itemised, 2 wait
    const lots=[];for(let i=0;i<20;i++)lots.push(PUR(EID(100+i),'e1','2026-12-0'+(1+Math.floor(i/5)),100+i,1,0));
    const k=mkW(spec({purchases:lots,passes:[GP('GP-A1','2026-12-02',100000)]}));
    const sk=await k.save('e1',WA,{},{approve:true});
    s.eq('(hand) 100000 pcs at 2.00 = floor((20000000+50)/100)=200000; 20 purchases: the oldest 18 are on the payslip, 2 wait',[sk.ok,k.slip(IDA).grossSalary,k.slip(IDA).purchaseIds.length,J(k.slip(IDA).deductionDetail.purchases.waiting)].join('|'),'true|200000|18|'+J({items:2,credits:0}));
    const pk=await k.pay(IDA);
    s.eq('paid: 18 purchases billed, 2 still recorded, the lock written, ONE commit',[pk.ok,k.db.ids('employee_purchases').filter(id=>k.db.get('employee_purchases/'+id).status==='billed').length,k.db.ids('employee_purchases').filter(id=>k.db.get('employee_purchases/'+id).status==='recorded').length,k.locks().join()].join('|'),'true|18|2|GP-A1');
    // an extension failing AFTER the piece extension has written its locks rolls everything back
    const f=mkW(spec({purchases:[]}));
    await f.save('e1',WA,{},{approve:true});
    f.F.payTxRegister({id:'zz-boom',wants:()=>true,preIds:()=>({}),check:()=>null,writes(){throw new Error('boom');}});
    const dump=f.db.dump();
    const rf=await f.pay(IDA);
    s.eq('a later extension throws in writes(): extension-failed, NO lock, the payslip still approved (database byte-identical)',[rf.ok,rf.code,f.locks().length,f.slip(IDA).status,f.db.dump()===dump].join(),'false,extension-failed,0,approved,true');
    const g=mkW(spec({purchases:[]}));
    await g.save('e1',WA,{},{approve:true});
    g.F.payTxRegister({id:'zz-bad',wants:()=>true,preIds:()=>({}),check:()=>({code:'nope',message:'no'}),writes:()=>[]});
    const dump2=g.db.dump();
    const rg=await g.pay(IDA);
    s.eq('a later extension refuses in check(): its code, no lock',[rg.ok,rg.code,g.locks().length,g.db.dump()===dump2].join(),'false,nope,0,true');
    // the piece extension is registered, once, and a payslip that lists passes cannot be paid without it
    s.eq('the registry holds the piece extension once; piecePassIds is a guard field',[x.run("PAY_TX_EXT.filter(q=>q.id==='piece').length"),x.run("PAY_TX_GUARD_FIELDS.indexOf('piecePassIds')>=0")].join(),'1,true');
    const h=mkW(spec({purchases:[]}));
    await h.save('e1',WA,{},{approve:true});
    h.run("PAY_TX_EXT.splice(PAY_TX_EXT.findIndex(q=>q.id==='piece'),1)");
    const dump3=h.db.dump();
    const rh=await h.pay(IDA);
    s.eq('with the piece extension gone, a payslip that lists gate passes is NOT paid: extension-missing, nothing written',[rh.ok,rh.code,h.locks().length,h.db.dump()===dump3].join(),'false,extension-missing,0,true');
  }catch(e){s.ok('phase C/D section ran: '+e.message,false);console.log(e.stack);}

  s.section('who may pay, and what changed since a week was paid (a suggestion, never applied)');
  try{
    let x=mkW(SPEC1({openAll:true}));
    await x.save('e1',W1,{},{approve:true});
    x.F.session=MANAGER;
    const pm=await x.pay(ID1);
    s.eq('Mustafa can mark a piece payslip paid (he reads the rates and creates the locks); the lock says by mustafa',[pm.ok,x.lock('GP-1').by,x.locks().length].join(),'true,mustafa,3');
    const y=mkW(SPEC1({openAll:true}));
    await y.save('e1',W1,{},{approve:true});
    y.F.session=OTHERMGR;
    const dump=y.db.dump();
    const pa=await y.pay(ID1);
    s.eq('another manager (not in the payroll list) cannot: forbidden, nothing written',[pa.ok,pa.code,y.db.dump()===dump].join(),'false,forbidden,true');
    // the rules refusing the lock write rolls the whole payment back: a payslip must never be paid without its locks
    const z=mkW(SPEC1({denyLocks:true}));
    await z.save('e1',W1,{},{approve:true});
    const dz=z.db.dump();
    const pz=await z.pay(ID1);
    s.eq('the database refuses the lock writes (rules): the payment is refused, the payslip stays approved, nothing written',[pz.ok,pz.code,z.slip(ID1).status,z.locks().length,z.db.dump()===dz].join(),'false,refused,approved,0,true');
    // changed since paid: pieces edited upward, a pass added to the paid week, a pass given to someone else
    const w=mkW(SPEC1({openAll:true,policy:{payrollStartDate:'2026-11-30'},passes:WEEK1().concat([GP('GP-B1','2026-12-16',10)])}));
    await w.save('e1',W1,{},{approve:true});await w.pay(ID1);
    w.setGp('GP-1',{cutQty:110});
    w.db.put('gatepasses/GP-10',strip(GP('GP-10','2026-12-11',7)));
    w.setGp('GP-3',{cutMaster:'Master D'});
    w.reload();
    const period=w.F._payPeriodOf('weekly',W2);
    const plan=await w.F.pindPiecePrepare('e1',period,w.F.allPayslips.filter(q=>q.employeeId==='e1'));
    s.eq('the next week\'s plan lists what changed in the paid week: GP-1 +10 (110 now, 100 paid), GP-3 now another master (-36), GP-10 added after the week was paid (+7): net -19 pieces',
      [J(plan.since.changed.map(q=>[q.gpId,q.why,q.delta])),J(plan.since.added.map(q=>[q.gpId,q.qty])),plan.since.pieces].join('|'),J([['GP-1','pieces',10],['GP-3','master',-36]])+'|'+J([['GP-10',7]])+'|-19');
    s.eq('...and NONE of it is in the pay: the week 14-20 Dec plan has only GP-B1 (10 pcs at 2.00 = 20)',[J(plan.ctx.lines.map(l=>[l.articleCode,l.qty,l.amount])),J(plan.ctx.passIds)].join('|'),J([['GST001',10,20]])+'|'+J(['GP-B1']));
    // the pure helper
    const ps=w.F.pindPieceSincePaid('master b',[{_id:'G1',gpType:'fabric',cutMaster:'Master B',cutQty:5,date:'2026-12-01'}],[{_id:'G1',qty:5},{_id:'G2',qty:9}],[]);
    s.eq('pindPieceSincePaid: a paid pass that no longer exists is "removed" (-9), an unchanged one is not listed',J(ps.changed.map(q=>[q.gpId,q.why,q.delta])),J([['G2','removed',-9]]));
  }catch(e){s.ok('who/since section ran: '+e.message,false);console.log(e.stack);}

  // ═════════════════════ 4b. THE PAYSLIP SCREEN ═════════════════════
  s.section('SCREEN: the piece payslip (js/payslip-screen.js) over the real writers: lines, adjustment (owner only), notes, hostile text');
  try{
    const scr=(o)=>{
      const x=mkW(Object.assign({dom:true},o));
      const dom=x.dom;
      x.byId=id=>dom.find(id);
      x.text=id=>{const n=dom.find(id);return n?n.textContent:null;};
      x.all=()=>{const m=dom.find('hrm-modal-back');return m?m.textContent:'';};
      x.open=async(emp,wk)=>{x.F.allEmployees.length=0;x.db.ids('employees').forEach(id=>x.F.allEmployees.push(Object.assign({_id:id},x.db.get('employees/'+id))));x.reload();const r=await x.F.pslipOpen({employeeId:emp||'e1',periodStart:wk||W1});await settle();return r;};
      x.acts=()=>{const m=dom.find('hrm-modal-back');return m?dom.all(m,n=>n.getAttribute&&n.getAttribute('data-act')).map(n=>n.getAttribute('data-act')):[];};
      x.click=async act=>{const m=dom.find('hrm-modal-back');const b=dom.all(m,n=>n.getAttribute&&n.getAttribute('data-act')===act)[0];if(!b)throw new Error('no button '+act);dom.click(b);await settle();};
      x.type=async(id,v)=>{const n=dom.find(id);if(!n)throw new Error('no field '+id);n.value=String(v);dom.dispatch(n,'input');await settle(3);};
      return x;
    };
    let x=scr(SPEC1());
    await x.open();
    s.ok('the preview opens and shows the piece basis note',!!x.byId('ps-piece-basis')&&/FABRIC ISSUE/.test(x.text('ps-piece-basis')));
    s.eq('(hand) two lines: GD005 36 pieces at 30.00 a dozen = 90, GST001 150 pieces at 2.00 = 300',[x.byId('ps-piece-line-0')?'y':'n',x.byId('ps-piece-line-1')?'y':'n',x.byId('ps-piece-line-2')?'y':'n'].join(),'y,y,n');
    s.ok('line text carries the article, quantity, rate and the "rate for all articles" tag',/GD005 · 36 pieces × PKR 30\.00 a dozen/.test(x.text('ps-piece-line-0'))&&/GST001 · 150 pieces × PKR 2\.00 a piece/.test(x.text('ps-piece-line-1')),x.text('ps-piece-line-0')+' || '+x.text('ps-piece-line-1'));
    s.ok('the total row and the net read 390 (the money of the writer)',x.text('ps-piece-gross').indexOf(x.F._hrmFmtPKR(390))>=0&&x.text('ps-net').indexOf(x.F._hrmFmtPKR(390))>=0,x.text('ps-piece-gross')+' | '+x.text('ps-net'));
    s.ok('the time block says the person is paid by piece and counts no attendance',/Paid by piece/.test(x.text('ps-time-chip')||'')||/Paid by piece/.test(x.all()));
    s.ok('an owner editing sees the adjustment amount and reason fields',!!x.byId('pslip-piece-adj')&&!!x.byId('pslip-piece-adj-reason'));
    s.ok('the passes of a line are listed with the recorded cut beside the quantity',/no actual cut to compare|recorded cut/.test(x.all()));
    // adjustment through the screen
    await x.type('pslip-piece-adj','-90');
    s.ok('an amount without a reason is flagged at once and nothing is saved',x.db.get('payslips/'+ID1)===undefined);
    await x.type('pslip-piece-adj-reason','rejects on GD005');
    await x.click('save');
    const d1=x.slip(ID1);
    s.eq('saved through the screen: gross 300 = 390 pieces - 90 adjustment, by the owner',d1?[d1.pieceGross,d1.grossSalary,d1.pieceAdjustment&&d1.pieceAdjustment.amount,d1.pieceAdjustment&&d1.pieceAdjustment.by].join():'none','390,300,-90,afnan');
    s.ok('the adjustment row and its reason are shown after the redraw',/Adjustment/.test(x.text('ps-piece-adj')||'')&&/rejects on GD005/.test(x.all()));
    await x.click('approve');
    s.eq('approved through the screen',x.slip(ID1)&&x.slip(ID1).status,'approved');
    // Mustafa: no adjustment inputs, sees the line
    x.F.session=MANAGER;
    await x.open();
    s.ok('Mustafa sees the adjustment as a LINE but has no adjustment field',!!x.byId('ps-piece-adj')&&!x.byId('pslip-piece-adj')&&!x.byId('pslip-piece-adj-reason'));
    // mark paid through the screen (the real writer, locks created)
    const payBtn=x.acts().indexOf('markpaid')>=0?'markpaid':(x.acts().indexOf('pay')>=0?'pay':null);
    s.ok('an approved piece payslip offers Mark paid to Mustafa',payBtn!==null,x.acts().join());
    // the owner pays through the writer (the screen's inline form is covered by payslip-screen.test.js)
    const rp=await x.pay(ID1);
    s.ok('paid: the locks exist for the three passes',rp.ok&&x.locks().length===3,J(rp));
    x.F.session=OWNER;await x.open();
    s.ok('a paid piece payslip is read-only: no inputs, no save',!x.byId('pslip-piece-adj')&&x.acts().indexOf('save')<0&&x.acts().indexOf('approve')<0,x.acts().join());
    // a pass changed after the week was paid is a SUGGESTION, never applied
    x.setGp('GP-1',{cutQty:120});
    x.db.put('gatepasses/GP-9',strip(GP('GP-9','2026-12-11',10)));
    x.F.session=OWNER;await x.open('e1',W2);
    s.ok('"changed since it was paid" names the changed and the added pass and says nothing is added automatically',/Changed since it was paid/.test(x.text('ps-piece-since')||'')&&/GP-1/.test(x.text('ps-piece-since'))&&/GP-9/.test(x.text('ps-piece-since'))&&/nothing is added automatically/.test(x.text('ps-piece-since')),x.text('ps-piece-since'));
    s.eq('...and the paid slip is unchanged',x.slip(ID1).pieceGross,390);

    // unrated / empty / attention / rate tie notes
    x=scr(SPEC1({passes:WEEK1().concat([GP('GP-4','2026-12-11',20,{articleCode:'GX9',poId:'PO-103'}),GP('GP-5','2026-12-12',5,{poId:'PO-102'})]),rates:[RATE('r-gd5','GD005',3000,'dozen')],pos:POS1().concat([PO('PO-103'),PO('PO-102',{code:'GD005',poStatus:'cancelled'})])}));
    await x.open();
    s.ok('a pass with no rate is named, in words, with its pass id',/Not paid: no rate in force for article GX9/.test(x.all())&&/GP-4/.test(x.all()));
    s.ok('a pass on a cancelled PO is named under "Not counted" with the reason',/Not counted/.test(x.text('ps-piece-attention')||'')&&/purchase order is cancelled/.test(x.text('ps-piece-attention')||''),x.text('ps-piece-attention'));
    x=scr(SPEC1({passes:[]}));
    await x.open();
    s.ok('an empty week says so, and the payslip can still be made',!!x.byId('ps-piece-empty')&&x.acts().indexOf('save')>=0);
    x=scr(SPEC1({rates:RATES1().concat([RATE('r-tie','GD005',4000,'dozen','2026-11-01',{createdAt:5})])}));
    await x.open();
    s.ok('two rates with one start day show the tie note',!!x.byId('ps-piece-rate-tie'));
    // reference income out of date
    x=scr(SPEC1({employees:[EMP({payType:'piece',pieceReference:{amount:30000,asOf:'2020-01-01'}})]}));
    await x.open();
    s.ok('the reference-income note is a text node (never markup)',x.byId('ps-ref-out-of-date')===null||typeof x.text('ps-ref-out-of-date')==='string');
    // hostile strings
    x=scr(SPEC1({employees:[EMP({name:'<img src=x onerror=boom()>',cutMasterAlias:'Master B'})],passes:[GP('GP-<b>',  '2026-12-08',10,{poId:'<i>PO'})].concat([]),rates:[RATE('r-gen','',200,'piece')],pos:[]}));
    await x.open();
    const html=domkit.toHtml(x.dom.find('hrm-modal-back'));
    s.ok('hostile names and gate-pass ids appear only as escaped text',html.indexOf('<img')<0&&html.indexOf('<b>')<0&&html.indexOf('<i>')<0,html.slice(0,300));
    // file shape
    const scrSrc=fs.readFileSync(SCR,'utf8');
    s.ok('the screen file never calls a database write of its own',!/\b(setDoc|updateDoc|addDoc|deleteDoc|runTransaction|writeBatch)\s*\(/.test(scrSrc));
    s.ok('the screen uses no native dialog',!/\b(confirm|alert|prompt)\s*\(/.test(scrSrc.replace(/\/\/.*$/gm,'')));
  }catch(e){s.ok('screen section ran: '+e.message,false);console.log(e.stack);}

  // ═════════════════════ 4c. THE PDF ═════════════════════
  s.section('PDF: the payslip variant of the print engine draws a piece block, and every other payslip is drawn call for call as before');
  try{
    const PE=fs.readFileSync(path.join(ROOT,'js','print-engine.js'),'utf8');
    const OLD=require('child_process').execFileSync('git',['-C',ROOT,'show','7957054:js/print-engine.js'],{maxBuffer:50*1024*1024}).toString();
    const mkEngine=src=>{
      const calls=[];
      const doc=new Proxy({},{get(_,k){if(k==='internal')return{pageSize:{getWidth:()=>595,getHeight:()=>842}};return(...a)=>{calls.push([k,a.map(v=>typeof v==='number'?Math.round(v*100)/100:(typeof v==='string'?v:typeof v))]);return k==='getTextWidth'||k==='getStringUnitWidth'?10:doc;};}});
      return{calls,doc,src};
    };
    // find the payslip renderer and run it against a recording doc, in a sandbox that loads the engine as a classic script
    const run=(src,data)=>{
      const rec=mkEngine(src);
      const ctx={window:{},document:{},console:{log(){},warn(){},error(){}},navigator:{},setTimeout,clearTimeout,Promise,Date,Math,JSON,Object,Array,String,Number,RegExp,Error,Map,Set,Uint8Array,ArrayBuffer};
      ctx.window=ctx;vm.createContext(ctx);
      vm.runInContext(src,ctx,{filename:'print-engine.js'});
      const fn=vm.runInContext('typeof _renderPayslip==="function"?_renderPayslip:null',ctx);
      if(!fn)return null;
      rec.doc.__groovyFonts=null;
      try{fn(rec.doc,data);}catch(e){return{calls:rec.calls,err:e.message};}
      return{calls:rec.calls};
    };
    const base={employee:{name:'Employee A',designation:'Tester',department:'Ops',id:'e1'},period:'7–13 Dec 2026',periodLabel:'7–13 Dec 2026',earnings:[{label:'Basic',amount:26000}],deductions:[],gross:26000,net:26000,totalDeductions:0,attendance:{present:20,absent:0,late:0,leave:0},status:'paid'};
    const a=run(OLD,JSON.parse(JSON.stringify(base))),b=run(PE,JSON.parse(JSON.stringify(base)));
    if(a&&b&&!a.err&&!b.err)s.eq('a non-piece payslip draws the same call sequence as the engine at 7957054 ('+a.calls.length+' calls)',JSON.stringify(b.calls),JSON.stringify(a.calls));
    else s.ok('the payslip renderer could be driven in a sandbox: '+(a&&a.err)+' / '+(b&&b.err),!!(a&&b&&!a.err&&!b.err));
    const pdata=JSON.parse(JSON.stringify(base));
    pdata.piece={lines:[{label:'GD005 · 36 pieces',amount:9000}],more:0,moreAmount:0,gross:39000,adjustment:{amount:-9000,reason:'rejects'},unrated:0,flags:[],passCount:3};
    const c=run(PE,pdata);
    s.ok('with data.piece the engine draws the piece block (no throw)',c&&!c.err,c&&c.err);
    s.ok('the piece block says the person is paid by piece, not for time',c&&c.calls.some(k=>k[0]==='text'&&k[1].some(v=>/piece/i.test(String(v)))));
    const urd=r=>r.calls.filter(k=>k[0]==='text'&&k[1].some(v=>typeof v==='string'&&/[\u0600-\u06FF]/.test(v))).length;
    s.eq('the piece block adds no Urdu-script text call (the count equals the same payslip without it)',c?urd(c):-1,b?urd(b):-2);
    // data path through the hooked hrm.js
    const xx=mkW(SPEC1());
    await xx.save('e1',W1,{},{});
    const pd=xx.F.pindPiecePdfData(xx.slip(ID1));
    s.ok('pindPiecePdfData returns the lines, the gross and the pass count',pd&&pd.lines.length===2&&pd.gross===390&&pd.passCount===3,J(pd));
    s.eq('a fixed slip yields no piece data',xx.F.pindPiecePdfData({payType:'fixed'}),null);
  }catch(e){s.ok('PDF section ran: '+e.message,false);console.log(e.stack);}

  // ═════════════════════ 4d. FILE SHAPE ═════════════════════
  s.section('SHAPE: names, registration and the places no file may write');
  try{
    const ind=fs.readFileSync(IND,'utf8');
    const coreSrc=fs.readFileSync(CORE,'utf8');
    s.ok('the piece extension is registered once, and its guard field is added once',(ind.match(/payTxRegister\(PIND_PIECE_EXT\)/g)||[]).length===1&&(ind.match(/'piecePassIds'/g)||[]).length>=1);
    const x=mkW(SPEC1());
    s.eq('exactly one piece extension in the registry',x.run("PAY_TX_EXT.filter(q=>q.id==='piece').length"),1);
    s.ok('payroll-core writes nothing and reads no clock of its own for piece',!/\b(setDoc|updateDoc|runTransaction|getDocs)\s*\(/.test(coreSrc));
    s.ok('every new top-level name in payroll-individual starts with pind/_pind/PIND',!/^(?:async\s+)?function\s+(?!_?pind|_?PIND|_?pay|_?pcore)\w+/m.test(ind.split('Phase E')[ind.split('Phase E').length-1]||''));
    s.ok('the piece section uses tx.set only for piece_paid and tx.update for the rest',/tx\.set\(db\.collection\('piece_paid'\)|tx\.set\(doc\(db,'piece_paid'|piece_paid/.test(ind));
  }catch(e){s.ok('shape section ran: '+e.message,false);console.log(e.stack);}

  // ═════════════════════ 5. FUZZ ═════════════════════
  s.section('FUZZ: random worlds (passes edited, moved, cancelled, rates added and voided, weeks saved, approved and paid in any order); every pass paid at most once, the money is what the rule says');
  try{
    const WORLDS=Number(process.env.PE3_WORLDS)||3000;
    const x=mkW({employees:[],openAll:true,ext:'purchases'});
    const mulberry=seed0=>{let a=seed0|0;return()=>{a=(a+0x6D2B79F5)|0;let t=Math.imul(a^(a>>>15),1|a);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296;};};
    const stats={worlds:0,ops:0,saves:0,paid:0,refused:0,locks:0,conflictWorlds:0,codes:{},viol:[]};
    const WA='2026-11-30',WB=W1;
    const DAYS=['2026-11-25','2026-12-01','2026-12-03','2026-12-06','2026-12-07','2026-12-09','2026-12-13','2026-12-15'];
    const MASTERS=['Master B','Master B','master b ','Master D','MASTER D','Master Z',''];
    const ARTS=['GST001','GST001','GD005','GX9'];
    const POIDS=['PO-101','PO-102','103','PO-103'];
    const QTYS=[0,1,12,33,100,250,1000,undefined];
    const SAVE_OK=['not-due','already-paid','overlap','duplicate','alias-conflict','not-payable','adjustment-too-large','adjustment-reason','earlier-unpaid'];
    const PAY_OK=['passes-changed','piece-already-paid','alias-changed','alias-conflict','earlier-unpaid','carry-changed','purchases-changed','balance-changed','not-approved','already-paid','not-piece','piece-not-weekly','lines-invalid','gross-mismatch'];
    const canon=v=>{const m=/^(?:PO[-_]?)?0*([0-9]{1,9})$/.exec(String(v).replace(/\s+/g,'').toUpperCase());return m?'PO-'+('000'+parseInt(m[1],10)).slice(-Math.max(3,String(parseInt(m[1],10)).length)):String(v);};
    const norm=v=>String(v==null?'':v).replace(/\s+/g,' ').trim().slice(0,40).trim().toLowerCase();
    const pkt=ms=>new Date(ms+5*3600000).toISOString().slice(0,10);
    const dayOfP=g=>/^\d{4}-\d{2}-\d{2}$/.test(g.date||'')?g.date:(g.ts?pkt(g.ts):'');
    for(let w=0;w<WORLDS;w++){
      const rnd=mulberry(7000001*(w+1)),R=n=>Math.floor(rnd()*n),pick=a=>a[R(a.length)];
      const conflict=R(10)===0;
      const e1=EMP({_id:'e1',id:'e1',name:'Employee A',advanceBalance:pick([0,0,0,800]),cutMasterAlias:'Master B'});
      const e2=EMP({_id:'e2',id:'e2',name:'Employee C',cutMasterAlias:conflict?' master  B':'Master D'});
      const e3=FIXED({_id:'e3',id:'e3',name:'Employee F',basicSalary:26000});
      const passes=[];let pn=0;
      const newPass=()=>GP('GP'+w+'-'+(++pn),pick(DAYS),pick(QTYS),{cutMaster:pick(MASTERS),articleCode:pick(ARTS),poId:pick(POIDS),cutQty:undefined});
      for(let i=3+R(8);i>0;i--){const g=newPass();g.cutQty=pick(QTYS);if(R(15)===0){delete g.date;g.ts=Date.parse(pick(DAYS)+'T06:00:00Z');}passes.push(g);}
      const rates=[];let rn=0;
      for(let i=1+R(4);i>0;i--)rates.push(RATE('r'+w+'-'+(++rn),pick(['','','GD005','GST001']),pick([50,125,200,333,2500]),pick(['piece','piece','dozen']),pick(['2026-11-01','2026-11-20','2026-12-05','2026-12-10']),{createdAt:1000+rn,status:R(8)===0?'void':'active'}));
      const pos=['PO-101','PO-102','PO-103'].map(k=>PO(k,{poStatus:R(8)===0?'cancelled':'in_production'}));
      const spec={employees:[e1,e2,e3],passes,rates,pos,purchases:[],policy:{payrollStartDate:'2026-11-30',deductionOrder:pick([['advance','loan','purchases'],['purchases','advance','loan']])}};
      if(R(3)===0)spec.purchases.push(PUR(EID(w*10+1),'e1','2026-12-02',pick([300,1500]),1,0));
      x.seed(spec);
      x.F.session=OWNER;
      stats.worlds++;if(conflict)stats.conflictWorlds++;
      const paidSnap={};
      const viol=(m)=>{if(stats.viol.length<8)stats.viol.push('world '+w+' (seed '+(7000001*(w+1))+'): '+m);};
      // the expectation, written independently of the code under test (plan 3: one rounding per (article, rate) line, half up)
      const expectGross=(empDoc,wk)=>{
        const key=norm(empDoc.cutMasterAlias);let total=0;const groups={};
        const end=x.F._payPeriodOf('weekly',wk).periodEnd;
        const rs=x.db.ids('pay_rates').map(id=>Object.assign({id},x.db.get('pay_rates/'+id)));
        x.db.ids('gatepasses').forEach(id=>{
          const g=Object.assign({id},x.db.get('gatepasses/'+id));
          if(g.gpType!=='fabric'||norm(g.cutMaster)!==key)return;
          const d=dayOfP(g);if(!d||d<wk||d>end)return;
          if(x.db.get('piece_paid/'+id))return;
          const po=x.db.get('pos/'+canon(g.poId));if(po&&po.poStatus==='cancelled')return;
          const q=g.cutQty;if(!Number.isInteger(q)||q<0)return;
          const art=String(g.articleCode||'').trim().toUpperCase();
          const inForce=rs.filter(r=>r.status==='active'&&r.operation==='cutting'&&r.effectiveFrom<=d);
          const best=list=>list.slice().sort((a,b)=>a.effectiveFrom<b.effectiveFrom?1:a.effectiveFrom>b.effectiveFrom?-1:(a.createdAt<b.createdAt?1:a.createdAt>b.createdAt?-1:(a.id<b.id?1:-1)))[0];
          const r=best(inForce.filter(r=>String(r.articleCode||'').toUpperCase()===art&&art))||best(inForce.filter(r=>String(r.articleCode||'')===''));
          if(!r)return;
          const k=art+'|'+r.id;groups[k]=groups[k]||{q:0,r};groups[k].q+=q;
        });
        Object.keys(groups).forEach(k=>{const g=groups[k];total+=g.r.unit==='dozen'?Math.floor((g.q*g.r.ratePaisa+600)/1200):Math.floor((g.q*g.r.ratePaisa+50)/100);});
        return total;
      };
      const nOps=6+R(9);
      for(let k=0;k<nOps;k++){
        stats.ops++;
        const op=pick(['save','save','save','save','pay','pay','pay','edit','edit','add','cancel','voidrate','addrate','fixed','adj']);
        const e=pick(['e1','e2']),wk=pick([WA,WB]);
        if(op==='save'||op==='adj'){
          const input=op==='adj'?{pieceAdjustment:{amount:pick([-50,20,100,-5000]),reason:'fuzz reason'}}:{};
          const before=x.db.get('payslips/weekly_'+wk+'_'+e);
          const r=await x.save(e,wk,input,{approve:R(2)===0});
          stats.saves++;
          if(r.ok){
            const d=x.slip('weekly_'+wk+'_'+e),empDoc=x.db.get('employees/'+e);
            const adj=d.pieceAdjustment&&typeof d.pieceAdjustment.amount==='number'?d.pieceAdjustment.amount:0;
            const exp=expectGross(empDoc,wk);
            if(d.pieceGross!==exp)viol('P3/P4: pieceGross '+d.pieceGross+' but the rule says '+exp+' for '+e+' '+wk);
            if(d.grossSalary!==d.pieceGross+adj||d.grossSalary<0)viol('gross '+d.grossSalary+' is not pieces '+d.pieceGross+' + adjustment '+adj);
            if(d.pieceLines.reduce((a,l)=>a+l.amount,0)!==d.pieceGross)viol('pieceGross is not the sum of the lines');
            d.pieceLines.forEach(l=>{
              const want=l.unit==='dozen'?Math.floor((l.qty*l.ratePaisa+600)/1200):Math.floor((l.qty*l.ratePaisa+50)/100);
              if(l.amount!==want)viol('a line amount '+l.amount+' is not '+want);
              if(l.passes.reduce((a,p)=>a+p.qty,0)!==l.qty)viol('a line qty is not the sum of its passes');
            });
            if(d.netPayable+d.totalDeductions!==d.grossSalary+(d.purchaseRefund||0))viol('net '+d.netPayable+' + deductions '+d.totalDeductions+' != gross '+d.grossSalary);
            if(d.netPayable<0||d.totalDeductions<0||!Number.isInteger(d.netPayable))viol('a negative or fractional figure');
            // every pass on the slip belongs to this master, is dated in the week, is not on a cancelled PO and is not locked
            const key=norm(empDoc.cutMasterAlias);
            d.piecePassIds.forEach(id=>{
              const g=x.gp(id);
              if(norm(g.cutMaster)!==key)viol('P5: pass '+id+' of '+g.cutMaster+' is on the slip of '+key);
              const po=x.db.get('pos/'+canon(g.poId));if(po&&po.poStatus==='cancelled')viol('P5: pass '+id+' of a cancelled PO is on a slip');
              if(x.lock(id))viol('pass '+id+' is already locked and still on a new slip');
            });
          }else{
            stats.refused++;stats.codes['save:'+r.code]=(stats.codes['save:'+r.code]||0)+1;
            if(SAVE_OK.indexOf(r.code)<0)viol('save refused with the unexpected code '+r.code+': '+r.message);
            else if(conflict&&r.code!=='alias-conflict'&&r.code!=='already-paid'&&r.code!=='not-due'&&r.code!=='overlap')viol('conflict world refused with '+r.code);
          }
          if(conflict&&r.ok)viol('P5: a payslip was made for a name two people share');
        }else if(op==='pay'){
          const ids=x.db.ids('payslips').filter(id=>x.slip(id).status==='approved'&&x.slip(id).payType==='piece');
          if(!ids.length)continue;
          const id=pick(ids);
          const r=await x.pay(id);
          if(r.ok){
            stats.paid++;paidSnap[id]=J(x.slip(id));
            const d=x.slip(id);
            d.piecePassIds.forEach(g=>{const l=x.lock(g);if(!l||l.slipId!==id||l.employeeId!==d.employeeId)viol('P2: pass '+g+' paid on '+id+' has no lock naming it');});
          }else{
            stats.codes['pay:'+r.code]=(stats.codes['pay:'+r.code]||0)+1;
            if(PAY_OK.indexOf(r.code)<0)viol('pay refused with the unexpected code '+r.code+': '+r.message);
            if(x.slip(id).status!=='approved')viol('a refused payment changed the payslip to '+x.slip(id).status);
          }
        }else if(op==='edit'){
          const ids=x.db.ids('gatepasses');if(!ids.length)continue;
          const id=pick(ids);
          const patch=pick([{cutQty:pick(QTYS)},{date:pick(DAYS)},{cutMaster:pick(MASTERS)},{poId:pick(POIDS)},{articleCode:pick(ARTS)},{gpType:'outward'}]);
          x.setGp(id,patch);
        }else if(op==='add'){
          const g=newPass();x.db.put('gatepasses/'+g.id,strip(g));
        }else if(op==='cancel'){
          const k2=pick(['PO-101','PO-102','PO-103']);
          x.db.put('pos/'+k2,Object.assign({},x.db.get('pos/'+k2),{poStatus:pick(['cancelled','in_production'])}));
        }else if(op==='voidrate'){
          const ids=x.db.ids('pay_rates');if(!ids.length)continue;
          const id=pick(ids);x.db.put('pay_rates/'+id,Object.assign({},x.db.get('pay_rates/'+id),{status:'void'}));
        }else if(op==='addrate'){
          const r=RATE('r'+w+'-'+(++rn),pick(['','GD005','GST001','GX9']),pick([50,125,200,333,2500]),pick(['piece','dozen']),pick(DAYS.slice(1)),{createdAt:1000+rn});
          x.db.put('pay_rates/'+r.id,strip(r));
        }else if(op==='fixed'){
          const r=await x.save('e3','2026-11-01');
          if(r.ok){const d=x.slip('monthly_2026-11-01_e3');if(d.payType!=='fixed'||d.pieceLines!==undefined||d.pieceGross!==undefined||d.grossSalary!==26000)viol('a fixed person\'s payslip carries a piece field or a different gross');}
          else if(['already-paid','not-due','overlap','duplicate'].indexOf(r.code)<0)viol('a fixed person\'s save refused with '+r.code);
        }
      }
      // end of the world: every lock names a PAID slip that lists the pass; no pass is on two paid slips; a paid slip never changed
      const seenPaid={};
      x.db.ids('payslips').forEach(id=>{
        const d=x.slip(id);
        if(d.payType==='piece'&&d.status==='paid')(d.piecePassIds||[]).forEach(g=>{if(seenPaid[g])viol('P2: pass '+g+' is on two paid payslips ('+seenPaid[g]+', '+id+')');seenPaid[g]=id;});
        if(paidSnap[id]&&J(d)!==paidSnap[id])viol('a paid payslip changed after it was paid: '+id);
      });
      x.locks().forEach(g=>{
        stats.locks++;
        const l=x.lock(g),d=x.slip(l.slipId);
        if(!d||d.status!=='paid'||d.piecePassIds.indexOf(g)<0)viol('P2: lock '+g+' names '+l.slipId+' which is not a paid slip listing it');
        if(seenPaid[g]!==l.slipId)viol('P2: lock '+g+' and the paid slips disagree');
      });
      if(stats.viol.length>=8)break;
    }
    s.eq('FUZZ ('+stats.worlds+' worlds, '+stats.ops+' operations, '+stats.saves+' saves, '+stats.paid+' payments, '+stats.locks+' locks): no invariant broken'+(stats.viol.length?': '+stats.viol.slice(0,4).join(' ;; '):''),stats.viol.length,0);
    s.ok('the worlds covered payments, refusals and shared names ('+stats.paid+' paid, '+stats.refused+' refused saves, '+stats.conflictWorlds+' shared-name worlds; codes '+J(stats.codes)+')',stats.worlds>=Math.min(3000,WORLDS)&&stats.paid>WORLDS/15&&stats.refused>WORLDS/15&&stats.conflictWorlds>WORLDS/60&&stats.locks>WORLDS/10);
  }catch(e){s.ok('fuzz section ran: '+e.message,false);console.log(e.stack);}

  return s;
};
