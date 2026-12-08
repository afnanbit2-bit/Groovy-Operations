/* ───────────────────────────────────────────────────────────
   Payroll Phase D, the payroll side (Dec 2026, D3): the employee purchases on the payslip. Drives the REAL js/hrm.js (the mark-paid extension
   registry and the exports), js/payroll-core.js (the ctx.purchases branch of pcoreComputeSlip), js/payroll-policy.js, js/purchases-core.js,
   js/payroll-individual.js (the writers), js/payslip-screen.js and js/print-engine.js (the payslip variant) over the in-memory Firestore of
   tests/hrm-fake-db.js. Every expected figure is worked out by hand (the working is in the label or a comment), never read off the code.
   All people, ids and amounts are FAKE (this repo is public). Clock: Thursday 2026-12-17, 13:00 in Pakistan.

   Held here:
     1. GOLDEN. Without ctx.purchases pcoreComputeSlip is byte-for-byte Phase C's (tests/fixtures/payroll-core-phasec.js = 9bc7e78): 2,000
        fuzzed cases, the whole document, the problems and pcoreSeenOf. Without ctx.deductionPolicy a ctx.purchases is ignored (Phase B).
     2. The money: items + carried in - credits = due, short pay and its carry, a refund that is paid out ON TOP of the net and never reaches the
        advance / loan / purchases, every bad list is a problem (never a guess), the seen figures.
     3. The writer (pindSaveSlip, pindApprove): purchases are read from the SERVER (never the page's list), an unread read refuses, one moved
        between the read and the commit is 'stale', the date filter, the cap, approval judged on the purchases, a stored draft not approved over a
        changed set, Phase C parity when the module is not loaded.
     4. The registry (payTxRegister / PAY_TX_EXT in js/hrm.js) with a TEST-DOUBLE extension and with the real js/purchases.js: billing in the SAME
        commit as the slip turning paid, refusal on any change (nothing written), a throwing / unusable / missing extension refuses, a payslip with
        no extension field is paid exactly as before.
     5. FUZZ: 5,000 random multi-step worlds (record, void, save, approve, unapprove, pay in any order, two open periods, short pay, random
        deduction orders) and the invariants I1-I4 and I6 of the plan (9.2).
     6. The exports (a refund column only when a payslip has one), the payslip PDF (the purchases block, golden when absent) and the screen.
   Guards were reverted one at a time in scratch copies (PD3_CORE / PD3_IND / PD3_HRM / PD3_SCR / PD3_PE) and a named assertion watched failing.
   Not proven: real Firestore/SDK behaviour (the fake database follows the SDK's documented transaction rules), a real screen or printer. ───── */
'use strict';
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const crypto=require('crypto');
const harness=require('./harness');
const {loadApp,suite}=harness;
const {makeDb,makeRtdb,fixedDate,hrmAllow,clone}=require('./hrm-fake-db');
const domkit=require('./ph-dom');
const J=JSON.stringify;

const ROOT=path.join(__dirname,'..');
const rel=p=>path.relative(ROOT,path.resolve(p));
const HRM=process.env.PD3_HRM?rel(process.env.PD3_HRM):'js/hrm.js';
const CORE=process.env.PD3_CORE||path.join(ROOT,'js','payroll-core.js');
const IND=process.env.PD3_IND||path.join(ROOT,'js','payroll-individual.js');
const SCR=process.env.PD3_SCR||path.join(ROOT,'js','payslip-screen.js');
const PE=process.env.PD3_PE?rel(process.env.PD3_PE):'js/print-engine.js';
const POLSRC=path.join(ROOT,'js','payroll-policy.js');
const PBCORE=path.join(ROOT,'js','purchases-core.js');
const PBUI=path.join(ROOT,'js','purchases.js');
const PHASEC=path.join(__dirname,'fixtures','payroll-core-phasec.js');           // js/payroll-core.js as Phase C shipped it (9bc7e78)
const HAVE_PBUI=fs.existsSync(PBUI);

const NOW=Date.UTC(2026,11,17,8,0,0);        // Thu 2026-12-17 08:00 UTC = 13:00 PKT
const TODAY='2026-12-17';
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const MANAGER={uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'};
const USERS=[{u:'afnan',name:'Owner One',role:'owner'},{u:'ammar',name:'Owner Two',role:'owner'},{u:'mustafa',name:'Manager One',role:'manager'}];
const POLW={workingDaysPerMonth:26,payrollStartDate:'2026-12-01'};     // fortnightly: 1-15 Dec is the one due period
const EMP=(x)=>Object.assign({_id:'e1',id:'e1',name:'Employee A',designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:26000,status:'active',k40UserId:'',
  payCycle:'monthly',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0,joinDate:'2025-01-01'},x||{});
// the integer money of one purchase line, worked out here (not by the code under test): discount = floor((list x pct + 50) / 100)
const LINE=(unit,qty,pct)=>{const l=unit*qty,d=Math.floor((l*pct+50)/100);return{unitPrice:unit,qty,listTotal:l,discountPct:pct,discount:d,finalPrice:l-d};};
const PUR=(id,e,date,unit,qty,pct,x)=>Object.assign({_id:id,employeeId:e,employeeName:'Employee A',grade:'P1',variantId:'111',sku:'GST001-M',productTitle:'Tee',color:'Black',size:'M',
  articleName:'Tee · Black · M',date,status:'recorded',billedOnPayslip:'',billedAt:null,erpStockDone:false,createdAt:NOW,enteredBy:'umair',enteredByName:'Umair'},LINE(unit,qty,pct),x||{});
// an item as a payslip carries it (no grade)
const ITEM=p=>({id:p._id,date:p.date,articleName:p.articleName,sku:p.sku,qty:p.qty,unitPrice:p.unitPrice,listTotal:p.listTotal,discountPct:p.discountPct,discount:p.discount,finalPrice:p.finalPrice});
const tick=()=>new Promise(r=>setImmediate(r));
const settle=async n=>{for(let i=0;i<(n||30);i++)await tick();};
const strip=x=>{const c=clone(x);delete c._id;return c;};
// a purchase id in the real shape (js/purchases.js and the rules want EP-<8 digits>-<8 letters or digits>)
const EID=n=>'EP-20261201-'+n.toString(36).padStart(8,'0');
const silent={log(){},warn(){},error(){},info(){}};

/* The test-double extension: what plan 6.2 says the purchases extension does, written here independently of js/purchases.js. */
function doubleExt(log){
  return{id:'purchases',
    wants:live=>(Array.isArray(live.purchaseIds)&&live.purchaseIds.length>0)||(Array.isArray(live.creditIds)&&live.creditIds.length>0),
    preIds:live=>({employee_purchases:[].concat(live.purchaseIds||[],live.creditIds||[])}),
    check(live,snaps,ctx){
      const dd=live.deductionDetail.purchases;
      const get=id=>{const s=snaps.employee_purchases[id];return s&&s.exists()?s.data():null;};
      for(const it of dd.items){const d=get(it.id);if(!d||d.employeeId!==live.employeeId||d.status!=='recorded'||d.billedOnPayslip||d.finalPrice!==it.finalPrice)return{code:'purchases-changed',message:'A purchase on this payslip changed.',short:'a purchase changed'};}
      for(const c of dd.credits){const d=get(c.id);if(!d||d.status!=='void'||d.creditOpen!==true||d.creditAmount!==c.amount)return{code:'purchases-changed',message:'A credit on this payslip changed.',short:'a credit changed'};}
      return null;
    },
    writes(tx,live,snaps,ctx){
      if(log)log.push({slipId:ctx.slipId,now:ctx.now});
      return live.purchaseIds.map(id=>({coll:'employee_purchases',id,patch:{status:'billed',billedOnPayslip:ctx.slipId,billedAt:ctx.now}}))
        .concat(live.creditIds.map(id=>({coll:'employee_purchases',id,patch:{creditOpen:false,creditSlipId:ctx.slipId,creditAppliedAt:ctx.now}})));
    }
  };
}

/* A fresh app: the real files over a fresh fake Firestore. o.noPbuy leaves js/purchases-core.js out (Phase C exactly), o.ext = 'double' | 'real'
   | 'none' picks the mark-paid extension (default 'double'), o.dom installs the small real DOM, o.hrm overrides the hrm.js path. */
function mkW(o){
  o=o||{};
  let x;
  const base=hrmAllow(()=>x.F.session.u);
  const db=makeDb({},{allow:(op,p)=>base(op,p)});
  const rt=makeRtdb({},{});
  const flag={purCache:false,purNoMeta:false,purThrow:false,onPurRead:null,purReads:0};
  const api=Object.assign({},db.api,{
    getDocs:async q=>{
      if(q.path==='employee_purchases'){
        flag.purReads++;
        if(flag.purThrow)throw new Error('permission-denied');
        const r=await db.api.getDocs(q);
        if(flag.purCache)r.metadata={fromCache:true};
        if(flag.purNoMeta)delete r.metadata;
        if(flag.onPurRead)await flag.onPurRead(db);
        return r;
      }
      return db.api.getDocs(q);
    }
  });
  const globals=Object.assign({},api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{Date:fixedDate(NOW),console:silent,
    hrmPolicies:Object.assign({},POLW,o.policy||{}),allEmployees:[],allPayrollRuns:[],allPayslips:[],allLoans:[],allAdvances:[],allIncrementLogs:[],USER_DEFS:USERS,
    monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,_payrollComputed:null,_payslipViewingId:null,hrmS4DataLoaded:true,_loanFilter:'all',_advTab:'all',
    _icon:()=>'',auth:{currentUser:null},
    confirm:()=>{throw new Error('no native dialog');},prompt:()=>{throw new Error('no native dialog');}},o.globals||{});
  const app=loadApp({files:[HRM],session:o.session||OWNER,currentPage:o.page||'hrm-payroll',globals});
  const load=(f,n)=>vm.runInContext(fs.readFileSync(f,'utf8'),app.ctx,{filename:n||path.basename(f)});
  load(CORE);
  load(IND);
  if(o.screen!==false)load(SCR);
  load(POLSRC);
  if(!o.noPbuy)load(PBCORE);
  const F=app.ctx;
  const extLog=[];
  const kind=o.ext||'double';
  if(!o.noPbuy&&kind==='real'&&HAVE_PBUI){load(PBUI);}
  else if(kind==='double')F.payTxRegister(doubleExt(extLog));
  const dom=o.dom?domkit.install(F):null;
  x={app,F,db,rt,flag,dom,extLog,run:c=>app.run(c),
    seed(spec){
      db.docs.clear();
      F.allEmployees.length=0;F.allPayslips.length=0;F.allLoans.length=0;
      (spec.employees||[]).forEach(e=>{db.put('employees/'+e._id,strip(e));F.allEmployees.push(clone(e));});
      (spec.loans||[]).forEach(l=>{db.put('loans/'+l._id,strip(l));F.allLoans.push(clone(l));});
      (spec.purchases||[]).forEach(p=>db.put('employee_purchases/'+p._id,strip(p)));
      (spec.slips||[]).forEach(sl=>{db.put('payslips/'+(sl._id||sl.id),strip(sl));F.allPayslips.push(Object.assign({},clone(sl),{_id:sl._id||sl.id}));});
      if(spec.policy)Object.keys(F.hrmPolicies).forEach(k=>{delete F.hrmPolicies[k];});
      Object.assign(F.hrmPolicies,POLW,spec.policy||{});
      x.run('_pindBusy.clear()');
    },
    pur:id=>db.get('employee_purchases/'+id),
    slip:id=>db.get('payslips/'+id),
    save:(e,start,input,opts)=>F.pindSaveSlip(e,start,input||{},opts||{}),
    pay:id=>F.pindMarkPaid(id,{paidOn:TODAY,handedOverBy:'Cashier One'})
  };
  x.seed(o);
  return x;
}
const slipIdOf=(cycle,start,e)=>cycle+'_'+start+'_'+e;
const POLICIES=()=>({});

module.exports=async function(){
  const s=suite('payroll-phased');
  const C=mkW({noPbuy:false,ext:'none'}), F=C.F;
  const G=loadApp({files:[HRM],session:OWNER,currentPage:'dashboard',globals:{allEmployees:[],allPayslips:[],allLoans:[],allAdvances:[],_icon:()=>''}});
  vm.runInContext(fs.readFileSync(PHASEC,'utf8'),G.ctx,{filename:'payroll-core-phasec.js'});   // Phase C's pcoreComputeSlip, verbatim
  const GP=G.ctx;
  vm.runInContext(fs.readFileSync(POLSRC,'utf8'),G.ctx,{filename:'payroll-policy.js'});
  const P=(c,d)=>F._payPeriodOf(c,d);
  const PD=F.ppolPolicy({});
  const NOV=P('monthly','2026-11-01');
  const POL=F.pcorePolicy(POLW);
  const slipC=(e,ctx,input,period,pd)=>F.pcoreComputeSlip(e,null,POL,period||NOV,input||{},Object.assign({today:TODAY,deductionPolicy:pd||PD},ctx||{}));
  const money=d=>[d.advanceDeduction,d.loanDeduction,d.purchasingDeduction,d.otherDeductions,d.totalDeductions,d.netPayable].join();

  // ═════════════════════ 1. GOLDEN ═════════════════════
  s.section('golden: without ctx.purchases pcoreComputeSlip is Phase C, byte for byte (2,000 fuzzed cases)');
  try{
    let seed=20261207;
    const rnd=n=>{seed=(seed+0x6D2B79F5)|0;let t=Math.imul(seed^(seed>>>15),1|seed);t=(t+Math.imul(t^(t>>>7),61|t))^t;return(((t^(t>>>14))>>>0)%n);};
    const cycles=['monthly','fortnightly','weekly'];
    const starts={monthly:'2026-11-01',fortnightly:'2026-11-16',weekly:'2026-11-23'};
    const LEG=x=>Object.assign({_id:'L1',employeeId:'e1',status:'active',totalAmount:8000,remainingBalance:8000,monthlyDeduction:1000,approvedAt:100},x||{});
    const CALC=x=>Object.assign({_id:'L2',employeeId:'e1',status:'active',totalAmount:24000,remainingBalance:20000,monthlyDeduction:4000,calcInstallment:4000,calcMonths:6,gradeAtApproval:'P3',approvedAt:200},x||{});
    let miss=0,missProb=0,missSeen=0,missKeys=0,missB=0,total=0,withPol=0,short=0;
    const orders=[['advance','loan','purchases'],['loan','advance','purchases'],['purchases','advance','loan'],['purchases','loan','advance']];
    for(let i=0;i<2000;i++){
      const cyc=cycles[rnd(3)];
      const e=EMP({payCycle:cyc,basicSalary:[0,3000,5000,9999,26000,31000,77777][rnd(7)],advanceBalance:[0,700,5000,40000][rnd(4)],loanBalance:[0,800,8000,50000][rnd(4)],
        loanMonthlyDeduction:[0,500,1000,4000,999][rnd(5)],purchasingDeduction:[0,300,2000,9000][rnd(4)]});
      const input={other:[0,0,250,4000][rnd(4)],otherNote:'x',loanDeduction:[undefined,'',0,1500,'abc'][rnd(5)]};
      const loans=[[],[LEG()],[CALC()],undefined,[LEG({status:'paused'})]][rnd(5)];
      const usePol=rnd(3)>0;
      const ctx={today:TODAY,loans,user:{u:'afnan',name:'Owner One'},now:NOW,rev:1};
      if(usePol){
        ctx.deductionPolicy=F.ppolPolicy({deductionOrder:orders[rnd(4)]});
        ctx.carryIn={loan:[0,0,500,1500][rnd(4)],purchases:[0,0,300,2500][rnd(4)],fromSlipId:'s0'};
        ctx.purchasesDue=[0,0,800,6000][rnd(4)];
        ctx.flatPurchasing=rnd(4)===0;
        withPol++;
      }
      const per=P(cyc,starts[cyc]);
      const a=F.pcoreComputeSlip(e,null,POL,per,input,Object.assign({},ctx));
      const b=GP.pcoreComputeSlip(e,null,GP.pcorePolicy(POLW),GP._payPeriodOf(cyc,starts[cyc]),input,Object.assign({},ctx));
      total++;
      if(b.netPayable===0&&b.grossSalary>0)short++;
      if(J(a)!==J(b))miss++;
      if(J(a.problems)!==J(b.problems))missProb++;
      if(J(F.pcoreSeenOf(a))!==J(GP.pcoreSeenOf(b)))missSeen++;
      if(Object.keys(a).join()!==Object.keys(b).join()||Object.keys(a.deductionDetail.purchases).join()!==Object.keys(b.deductionDetail.purchases).join())missKeys++;
      // a ctx.purchases WITHOUT the deduction policy is ignored (Phase B arithmetic): the same document as without it
      const noPolCtx=Object.assign({},ctx);delete noPolCtx.deductionPolicy;
      const p1=F.pcoreComputeSlip(e,null,POL,per,input,Object.assign({},noPolCtx,{purchases:{items:[],credits:[]}}));
      const p0=F.pcoreComputeSlip(e,null,POL,per,input,Object.assign({},noPolCtx));
      if(J(p1)!==J(p0))missB++;
    }
    s.eq('2000 generated cases (3 cycles, policy on/off, 4 orders, carry-ins, purchasesDue, flat figure, loans of every shape): the whole document is Phase C\'s',miss,0);
    s.eq('the problems are the same list',missProb,0);
    s.eq('pcoreSeenOf is the same (no purchase keys without ctx.purchases)',missSeen,0);
    s.eq('the key order of the document and of deductionDetail.purchases is unchanged',missKeys,0);
    s.eq('a ctx.purchases handed over without the deduction policy is ignored: Phase B\'s document',missB,0);
    s.ok('the generator covered both: with the policy ('+withPol+') and short pays ('+short+')',withPol>1000&&short>100&&total===2000);
    const old=slipC(EMP({advanceBalance:500}),{});
    s.eq('a Phase C payslip: pcoreSeenOf has no purchase keys',Object.keys(F.pcoreSeenOf(old)).join(),'grossSalary,absentDeduction,manualDeduction,advanceDeduction,loanDeduction,purchasingDeduction,otherDeductions,totalDeductions,netPayable,loanShort,purchasesShort');
    s.ok('and no purchaseIds / creditIds / purchaseRefund on the document',old.purchaseIds===undefined&&old.creditIds===undefined&&old.purchaseRefund===undefined);
  }catch(e){s.ok('golden section ran: '+e.message,false);console.log(e.stack);}

  // ═════════════════════ 2. THE MONEY ═════════════════════
  s.section('with ctx.purchases: due = items + carried in - credits; hand-computed');
  try{
    const e=EMP();
    // Employee A, 26,000 a month. EP-20261201-00000001: 3000 x1 @15% = disc floor((3000*15+50)/100)=450 -> 2550. EP-20261201-00000002: 2000 x2 @10% = 4000 - 400 = 3600. items 6150.
    const i1=ITEM(PUR('EP-20261201-00000001','e1','2026-11-03',3000,1,15)),i2=ITEM(PUR('EP-20261201-00000002','e1','2026-11-04',2000,2,10));
    s.eq('(hand) EP-20261201-00000001 final 2550 and EP-20261201-00000002 final 3600',[i1.finalPrice,i2.finalPrice].join(),'2550,3600');
    const r=slipC(e,{carryIn:{loan:0,purchases:700,fromSlipId:'x'},purchases:{items:[i1,i2],credits:[{id:'EP-20261201-00000003',articleName:'Cap',amount:1000}]}});
    // gross = 6150 + 700 carried = 6850; credits 1000 offset it; due 5850; the pay is 26000 so all of it is taken; net 20150
    s.eq('due 5850 (6150 + 700 - 1000) taken in full; net 26000 - 5850 = 20150',money(r),'0,0,5850,0,5850,20150');
    const dp=r.deductionDetail.purchases;
    s.eq('the snapshot: itemsTotal 6150, creditsTotal 1000, offset 1000, refund 0, carried in 700, due 5850, short 0, flat retired',
      J([dp.itemsTotal,dp.creditsTotal,dp.creditsOffset,dp.refund,dp.carriedIn,dp.due,dp.short,dp.flatRetired]),J([6150,1000,1000,0,700,5850,0,true]));
    s.eq('the items are listed with their ids and money (no grade key)',J(dp.items.map(x=>[x.id,x.finalPrice,Object.keys(x).indexOf('grade')])),J([['EP-20261201-00000001',2550,-1],['EP-20261201-00000002',3600,-1]]));
    s.eq('the document lists purchaseIds and creditIds, and no purchaseRefund (0)',J([r.purchaseIds,r.creditIds,r.purchaseRefund===undefined]),J([['EP-20261201-00000001','EP-20261201-00000002'],['EP-20261201-00000003'],true]));
    s.eq('the seen figures carry the purchase totals',J([F.pcoreSeenOf(r).purchaseItems,F.pcoreSeenOf(r).purchaseCredits,F.pcoreSeenOf(r).purchaseRefund]),J([6150,1000,undefined]));
    s.eq('no problems',r.problems.length,0);
    // an empty list is still "made with purchases": the keys exist (so a stale copy is detectable) and the money is Phase C's
    const z=slipC(e,{purchases:{items:[],credits:[]}}),zc=slipC(e,{});
    s.eq('empty lists: the money equals the document made without ctx.purchases',[money(z),money(zc)].join('|'),'0,0,0,0,0,26000|0,0,0,0,0,26000');
    s.eq('...and it carries purchaseIds [] / creditIds [] / itemsTotal 0',J([z.purchaseIds,z.creditIds,z.deductionDetail.purchases.itemsTotal]),J([[],[],0]));
    // ctx.purchasesDue is replaced by the itemised list (never added twice)
    const both=slipC(e,{purchasesDue:9000,purchases:{items:[i1],credits:[]}});
    s.eq('purchasesDue 9000 AND an itemised 2550: only the itemised list counts',both.purchasingDeduction,2550);
    // the flat figure kept (ctx.flatPurchasing) still joins the due
    const flat=slipC(EMP({purchasingDeduction:400}),{flatPurchasing:true,purchases:{items:[i1],credits:[]}});
    s.eq('flat purchasing kept 400 + items 2550 = 2950',flat.purchasingDeduction,2950);
  }catch(e){s.ok('money section ran: '+e.message,false);console.log(e.stack);}

  s.section('short pay: the shortfall is carried, credits reduce what is due first');
  try{
    // Employee A, basic 3000. Items: EP-20261201-00000001 4000 x1 @0% = 4000. Credit 500 -> due 3500; available 3000 -> taken 3000, short 500.
    const e=EMP({basicSalary:3000});
    const it=ITEM(PUR('EP-20261201-00000001','e1','2026-11-03',4000,1,0));
    const r=slipC(e,{purchases:{items:[it],credits:[{id:'EP-20261201-00000009',articleName:'Cap',amount:500}]}});
    s.eq('due 3500 (4000 - 500), taken 3000, short 500, net 0',[r.deductionDetail.purchases.due,r.purchasingDeduction,r.deductionDetail.purchases.short,r.netPayable].join(),'3500,3000,500,0');
    s.eq('flagged purchases-short and the seen figure carries 500',J([r.deductionDetail.flags,F.pcoreSeenOf(r).purchasesShort]),J([['purchases-short'],500]));
    // the next payslip carries that 500: due = items 1000 + carried 500 = 1500
    const n=slipC(EMP({basicSalary:3000}),{carryIn:{loan:0,purchases:500,fromSlipId:'s1'},purchases:{items:[ITEM(PUR('EP-20261201-00000002','e1','2026-11-20',1000,1,0))],credits:[]}});
    s.eq('next payslip: items 1000 + carried 500 = 1500 due and taken, net 1500',[n.deductionDetail.purchases.due,n.purchasingDeduction,n.netPayable].join(),'1500,1500,1500');
    // the policy order decides who is paid when short: purchases first takes the pay before the advance
    const eo=EMP({basicSalary:3000,advanceBalance:5000});
    const first=slipC(eo,{purchases:{items:[it],credits:[]}},{},NOV,F.ppolPolicy({deductionOrder:['purchases','advance','loan']}));
    s.eq('purchases first: purchases take 3000 (short 1000), the advance 0',money(first),'0,0,3000,0,3000,0');
    const adv=slipC(eo,{purchases:{items:[it],credits:[]}});
    s.eq('advance first (the default): the advance takes 3000, purchases 0 (short 4000)',[adv.advanceDeduction,adv.purchasingDeduction,adv.deductionDetail.purchases.short].join(),'3000,0,4000');
  }catch(e){s.ok('short-pay section ran: '+e.message,false);console.log(e.stack);}

  s.section('credits beyond what is due are a REFUND paid on top of the net; it is never available to the advance, the loan or the purchases');
  try{
    // Employee A, basic 6000, advance 5000. No items; a credit of 2000. due 0 -> offset 0, refund 2000. The advance takes 5000 of the 6000.
    const e=EMP({basicSalary:6000,advanceBalance:5000});
    const r=slipC(e,{purchases:{items:[],credits:[{id:'EP-20261201-00000009',articleName:'Cap',amount:2000}]}});
    s.eq('advance 5000 of 6000 (the refund is not there to pay it), net (6000 - 5000) + refund 2000 = 3000',[r.advanceDeduction,r.totalDeductions,r.netPayable,r.purchaseRefund].join(),'5000,5000,3000,2000');
    s.eq('creditsOffset 0, refund 2000, due 0',J([r.deductionDetail.purchases.creditsOffset,r.deductionDetail.purchases.refund,r.deductionDetail.purchases.due]),J([0,2000,0]));
    s.eq('net = gross - deductions + refund',r.netPayable,r.grossSalary-r.totalDeductions+r.purchaseRefund);
    s.eq('the seen figures carry the refund',F.pcoreSeenOf(r).purchaseRefund,2000);
    // items 1000, credit 2500 on a 26000 pay: offset 1000, due 0, refund 1500, net 26000 + 1500
    const r2=slipC(EMP(),{purchases:{items:[ITEM(PUR('EP-20261201-00000001','e1','2026-11-03',1000,1,0))],credits:[{id:'EP-20261201-00000009',articleName:'Cap',amount:2500}]}});
    s.eq('items 1000, credit 2500: offset 1000, due 0, refund 1500, purchases deduction 0, net 26000 + 1500',[r2.deductionDetail.purchases.creditsOffset,r2.deductionDetail.purchases.due,r2.purchaseRefund,r2.purchasingDeduction,r2.netPayable].join(),'1000,0,1500,0,27500');
    s.eq('the refund is not a deduction: total 0, still below the gross',[r2.totalDeductions,r2.totalDeductions<=r2.grossSalary].join(),'0,true');
    // a refund beside a short pay: items 5000, credit 500 on pay 3000 -> due 4500, taken 3000, short 1500, refund 0
    const r3=slipC(EMP({basicSalary:3000}),{purchases:{items:[ITEM(PUR('EP-20261201-00000001','e1','2026-11-03',5000,1,0))],credits:[{id:'EP-20261201-00000009',articleName:'Cap',amount:500}]}});
    s.eq('a credit is used against what is DUE before any is refunded: no refund while purchases are short',[r3.purchaseRefund===undefined,r3.deductionDetail.purchases.short].join(),'true,1500');
  }catch(e){s.ok('refund section ran: '+e.message,false);console.log(e.stack);}

  s.section('every bad list is a problem, never a guess; the module missing refuses');
  try{
    const e=EMP();
    const ok=ITEM(PUR('EP-20261201-00000001','e1','2026-11-03',3000,1,15));
    const codes=ctx=>slipC(e,ctx).problems.map(x=>x.code).join();
    s.eq('a purchase whose final is not list - discount: purchases-invalid',codes({purchases:{items:[Object.assign({},ok,{finalPrice:ok.finalPrice+1})],credits:[]}}),'purchases-invalid');
    s.eq('a fractional figure: purchases-invalid',codes({purchases:{items:[Object.assign({},ok,{unitPrice:3000.5})],credits:[]}}),'purchases-invalid');
    s.eq('a purchase with no id: purchases-invalid',codes({purchases:{items:[Object.assign({},ok,{id:''})],credits:[]}}),'purchases-invalid');
    s.eq('the same id twice: purchases-invalid',codes({purchases:{items:[ok,ok],credits:[]}}),'purchases-invalid');
    s.eq('qty 0: purchases-invalid',codes({purchases:{items:[Object.assign({},ok,{qty:0,listTotal:0,discount:0,finalPrice:0})],credits:[]}}),'purchases-invalid');
    s.eq('a credit of 0 or a fraction: purchases-invalid',[codes({purchases:{items:[],credits:[{id:'c',amount:0}]}}),codes({purchases:{items:[],credits:[{id:'c',amount:10.5}]}})].join('|'),'purchases-invalid|purchases-invalid');
    s.eq('a total the caller states that is not the sum: purchases-invalid',codes({purchases:{items:[ok],credits:[],itemsTotal:5}}),'purchases-invalid');
    s.eq('items that are not a list: purchases-invalid',codes({purchases:{items:'x',credits:[]}}),'purchases-invalid');
    s.eq('a purchases value that is not an object is not the branch at all (Phase C)',[codes({purchases:'x'}),slipC(e,{purchases:'x'}).purchaseIds===undefined].join('|'),'|true');
    // js/purchases-core.js missing: the payslip says so, and carries no purchaseIds
    const N=mkW({noPbuy:true,ext:'none'});
    const rn=N.F.pcoreComputeSlip(EMP(),null,N.F.pcorePolicy(POLW),N.F._payPeriodOf('monthly','2026-11-01'),{},{today:TODAY,deductionPolicy:N.F.ppolPolicy({}),purchases:{items:[ok],credits:[]}});
    s.eq('without js/purchases-core.js: purchases-core-missing (the writer then refuses)',rn.problems.map(x=>x.code).join(),'purchases-core-missing');
    s.ok('and the document has no purchaseIds',rn.purchaseIds===undefined);
    // the core's answer is checked, not trusted: a deviating pbuyPurchasesDue is refused by name
    const M=mkW({ext:'none'});
    M.run("var _orig=pbuyPurchasesDue;pbuyPurchasesDue=function(a,b,c,d){var r=_orig(a,b,c,d);r.due=r.due+1;return r;};");
    const rm=M.F.pcoreComputeSlip(EMP(),null,M.F.pcorePolicy(POLW),M.F._payPeriodOf('monthly','2026-11-01'),{},{today:TODAY,deductionPolicy:M.F.ppolPolicy({}),purchases:{items:[ok],credits:[]}});
    s.eq('a pbuyPurchasesDue that does not add up (due + 1): purchases-core-mismatch',rm.problems.map(x=>x.code).join(),'purchases-core-mismatch');
  }catch(e){s.ok('bad-list section ran: '+e.message,false);console.log(e.stack);}

  // ═════════════════════ 3. THE WRITER ═════════════════════
  s.section('the writer reads the purchases from the SERVER; the page\'s list is never used');
  try{
    const e=EMP({payCycle:'fortnightly'});
    const pA=PUR('EP-20261201-00000001','e1','2026-12-03',3000,1,15),pB=PUR('EP-20261201-00000002','e1','2026-12-10',2000,1,10),pLate=PUR('EP-20261201-00000003','e1','2026-12-16',1000,1,0);
    const pOther=PUR('EP-20261201-00000004','e2','2026-12-05',9000,1,0,{employeeId:'e2'});
    // 1-15 Dec fortnightly. EP-20261201-00000001: 3000-450 = 2550; EP-20261201-00000002: 2000-200 = 1800; EP-20261201-00000003 dated 16 Dec is after the period; EP-20261201-00000004 is someone else's.
    const x=mkW({employees:[e],purchases:[pA,pB,pLate,pOther]});
    const r=await x.save('e1','2026-12-01');
    s.ok('saved: '+(r&&r.message),r&&r.ok===true);
    const dp=r.slip.deductionDetail.purchases;
    s.eq('the page knew no purchases, the server did: EP-20261201-00000001 and EP-20261201-00000002 are itemised (2550 + 1800 = 4350), not EP-20261201-00000003 (after the period) or EP-20261201-00000004 (another person)',J([dp.items.map(i=>i.id),dp.itemsTotal]),J([['EP-20261201-00000001','EP-20261201-00000002'],4350]));
    s.eq('purchasingDeduction 4350, net = 13000 - 4350 = 8650 (basic 26000 a month, half a month)',[r.slip.purchasingDeduction,r.slip.netPayable].join(),'4350,8650');
    s.eq('stored: purchaseIds and creditIds',J([x.slip(r.id).purchaseIds,x.slip(r.id).creditIds]),J([['EP-20261201-00000001','EP-20261201-00000002'],[]]));
    s.eq('nothing is billed by a SAVE: the purchases are still recorded',[x.pur('EP-20261201-00000001').status,x.pur('EP-20261201-00000002').status].join(),'recorded,recorded');
    s.eq('one read of the purchases collection',x.flag.purReads,1);
    // an already-billed purchase (billedOnPayslip set) is refused by name, not silently skipped
    x.db.put('employee_purchases/EP-20261201-00000005',strip(PUR('EP-20261201-00000005','e1','2026-12-04',1000,1,0,{billedOnPayslip:'old_slip'})));
    const bad=await x.save('e1','2026-12-01');
    s.eq('a recorded purchase that already names a payslip cannot be itemised: purchases-invalid, naming it',[bad.ok,bad.code,/EP-20261201-00000005/.test(bad.message||'')].join(),'false,purchases-invalid,true');
    // a purchase with bad money
    x.db.docs.delete('employee_purchases/EP-20261201-00000005');
    x.db.put('employee_purchases/EP-20261201-00000006',strip(PUR('EP-20261201-00000006','e1','2026-12-04',1000,1,0,{finalPrice:5})));
    const bad2=await x.save('e1','2026-12-01');
    s.eq('a purchase whose money does not add up: purchases-invalid, nothing written over the draft',[bad2.ok,bad2.code].join(),'false,purchases-invalid');
  }catch(e){s.ok('server-read section ran: '+e.message,false);console.log(e.stack);}

  s.section('an unread purchases collection refuses; nothing is written; no fallback to the page\'s list');
  try{
    const e=EMP({payCycle:'fortnightly'});
    const x=mkW({employees:[e],purchases:[PUR('EP-20261201-00000001','e1','2026-12-03',3000,1,15)]});
    // the PAGE holds a (stale) list: it must never be used
    x.F.allPurchases=[{_id:'EP-20261201-00000001',employeeId:'e1',status:'recorded',finalPrice:1}];
    x.flag.purThrow=true;
    const before=x.db.dump();
    const r1=await x.save('e1','2026-12-01');
    s.eq('a failed read: unread, and the message says what to check',[r1.ok,r1.code,/rules/.test(r1.message||'')].join(),'false,unread,true');
    x.flag.purThrow=false;x.flag.purCache=true;
    const r2=await x.save('e1','2026-12-01');
    s.eq('an offline cached answer: unread',[r2.ok,r2.code].join(),'false,unread');
    // F7/M10: an answer with NO metadata at all cannot be shown to be from the server: the same refusal
    x.flag.purCache=false;x.flag.purNoMeta=true;
    const r3=await x.save('e1','2026-12-01');
    s.eq('an answer with no metadata (not provably from the server): unread',[r3.ok,r3.code].join(),'false,unread');
    x.flag.purNoMeta=false;
    s.eq('nothing was written either time',x.db.dump(),before);
    const sv=await (async()=>{x.flag.purCache=false;return x.save('e1','2026-12-01');})();
    x.flag.purThrow=true;
    const ap=await x.F.pindApprove(sv.id,{expectedRev:sv.rev});
    s.eq('approving a stored draft with the purchases unreadable: unread, still a draft',[ap.ok,ap.code,x.slip(sv.id).status].join(),'false,unread,draft');
    // the module not loaded: the payslip is Phase C's, no read of purchases at all
    const n=mkW({noPbuy:true,ext:'none',employees:[e],purchases:[PUR('EP-20261201-00000001','e1','2026-12-03',3000,1,15)]});
    const rn=await n.save('e1','2026-12-01');
    s.eq('without js/purchases-core.js: saved as Phase C (no purchaseIds), and the collection was never read',[rn.ok,rn.slip.purchaseIds===undefined,n.flag.purReads].join(),'true,true,0');
  }catch(e){s.ok('unread section ran: '+e.message,false);console.log(e.stack);}

  s.section('a purchase that moves between the read and the commit is "stale"; one recorded later waits for the next payslip');
  try{
    const e=EMP({payCycle:'fortnightly'});
    const mk=()=>mkW({employees:[e],purchases:[PUR('EP-20261201-00000001','e1','2026-12-03',3000,1,15),PUR('EP-20261201-00000002','e1','2026-12-04',1000,1,0)]});
    // voided right after the read
    const a=mk();
    a.flag.onPurRead=async db=>{db.put('employee_purchases/EP-20261201-00000001',Object.assign(strip(PUR('EP-20261201-00000001','e1','2026-12-03',3000,1,15)),{status:'void',voidReason:'x',creditOpen:false,creditAmount:0}));a.flag.onPurRead=null;};
    const r=await a.save('e1','2026-12-01');
    s.eq('voided between the read and the transaction: stale, naming it, nothing saved',[r.ok,r.code,/EP-20261201-00000001/.test(r.message||''),a.db.get('payslips/fortnightly_2026-12-01_e1')===undefined].join(),'false,stale,true,true');
    const again=await a.save('e1','2026-12-01');
    s.eq('saving again itemises only the live one (EP-20261201-00000002, 1000)',[again.ok,again.slip.purchasingDeduction,J(again.slip.purchaseIds)].join('|'),'true|1000|["EP-20261201-00000002"]');
    // billed on another payslip right after the read
    const b=mk();
    b.flag.onPurRead=async db=>{db.put('employee_purchases/EP-20261201-00000002',Object.assign(strip(PUR('EP-20261201-00000002','e1','2026-12-04',1000,1,0)),{status:'billed',billedOnPayslip:'other',billedAt:1}));b.flag.onPurRead=null;};
    const rb=await b.save('e1','2026-12-01');
    s.eq('billed elsewhere between the read and the transaction: stale',[rb.ok,rb.code].join(),'false,stale');
    // price changed (cannot happen by the rules, but the check is what makes the snapshot honest)
    const c=mk();
    c.flag.onPurRead=async db=>{db.put('employee_purchases/EP-20261201-00000002',strip(PUR('EP-20261201-00000002','e1','2026-12-04',1100,1,0)));c.flag.onPurRead=null;};
    const rc=await c.save('e1','2026-12-01');
    s.eq('a final price that moved: stale',[rc.ok,rc.code].join(),'false,stale');
    // a credit applied elsewhere right after the read
    const d=mkW({employees:[e],purchases:[PUR('EP-20261201-00000007','e1','2026-11-20',2000,1,0,{status:'void',voidedFrom:'billed',creditOpen:true,creditAmount:2000,billedOnPayslip:'s0'})]});
    d.flag.onPurRead=async db=>{db.put('employee_purchases/EP-20261201-00000007',Object.assign(strip(PUR('EP-20261201-00000007','e1','2026-11-20',2000,1,0)),{status:'void',creditOpen:false,creditAmount:2000,creditSlipId:'s9'}));d.flag.onPurRead=null;};
    const rd=await d.save('e1','2026-12-01');
    s.eq('a credit applied elsewhere between the read and the transaction: stale',[rd.ok,rd.code].join(),'false,stale');
    // recorded AFTER the read: not itemised, still recorded, picked up by the next payslip
    const f=mk();
    f.flag.onPurRead=async db=>{db.put('employee_purchases/EP-20261201-00000008',strip(PUR('EP-20261201-00000008','e1','2026-12-05',500,1,0)));f.flag.onPurRead=null;};
    const rf=await f.save('e1','2026-12-01');
    s.eq('a purchase recorded after the read waits (not itemised, still recorded), nothing is lost',[rf.ok,J(rf.slip.purchaseIds),f.pur('EP-20261201-00000008').status].join('|'),'true|["EP-20261201-00000001","EP-20261201-00000002"]|recorded');
    const rf2=await f.save('e1','2026-12-01');
    s.eq('the next save picks it up',J(rf2.slip.purchaseIds),'["EP-20261201-00000001","EP-20261201-00000002","EP-20261201-00000008"]');
  }catch(e){s.ok('stale section ran: '+e.message,false);console.log(e.stack);}

  s.section('the cap (F2): more lines than one payment can bill — the payslip bills the OLDEST 18 and the rest wait for the next payslip');
  try{
    const e=EMP({payCycle:'fortnightly',basicSalary:260000});
    const MAXN=C.run('PBUY_MAX_ITEMS_PER_SLIP');
    s.eq('the cap is 18 (an owner decision; a conservative hypothesis, not a measurement)',MAXN,18);
    // n purchases of 100+i rupees, dated 1-10 Nov, oldest first by (date, id): i < 4 on 1 Nov, 4-7 on 2 Nov, ...
    const mkList=n=>{const l=[];for(let i=0;i<n;i++)l.push(PUR(EID(1000+i),'e1','2026-11-'+String(1+Math.floor(i/4)).padStart(2,'0'),100+i,1,0));return l;};
    const sumTo=(a,b)=>{let t=0;for(let i=a;i<b;i++)t+=100+i;return t;};     // the final prices of purchases a..b-1, worked out here
    const NOVPOL={payrollStartDate:'2026-11-01'};
    for(const kind of (HAVE_PBUI?['double','real']:['double'])){
      // exactly 18: all itemised, nothing waits, no "waiting" note on the payslip
      const x18=mkW({ext:kind,employees:[e],purchases:mkList(18),policy:NOVPOL});
      const r18=await x18.save('e1','2026-11-01');
      s.eq(kind+': 18 purchases: saved, 18 itemised, no waiting note',[r18.ok,r18.slip.purchaseIds.length,r18.slip.deductionDetail.purchases.waiting===undefined].join(),'true,18,true');
      // 19: saved with the oldest 18, one waits
      const x=mkW({ext:kind,employees:[e],purchases:mkList(19),policy:NOVPOL});
      const r=await x.save('e1','2026-11-01');
      s.eq(kind+': 19 purchases: SAVED (it used to refuse too-many-purchases and deadlock the person)',[r.ok,r.code].join(),'true,ok');
      s.eq(kind+': the 18 OLDEST are itemised, in order (i = 0..17)',J(r.slip.purchaseIds),J(mkList(18).map(p=>p._id)));
      s.eq(kind+': the purchases line is exactly their sum (100..117 = '+sumTo(0,18)+')',[r.slip.purchasingDeduction,r.slip.deductionDetail.purchases.itemsTotal].join(),sumTo(0,18)+','+sumTo(0,18));
      s.eq(kind+': the payslip records that 1 purchase waits',J(r.slip.deductionDetail.purchases.waiting),'{"items":1,"credits":0}');
      s.eq(kind+': the newest purchase is untouched (still recorded, on no payslip)',[x.pur(EID(1018)).status,x.pur(EID(1018)).billedOnPayslip].join(),'recorded,');
      const ap=await x.F.pindApprove(r.id,{expectedRev:r.rev});
      s.eq(kind+': approving it works (a 19th line is not a "changed" or "too many")',[ap.ok,ap.status].join(),'true,approved');
      const pd=await x.pay(r.id);
      s.ok(kind+': paying it works: '+(pd&&pd.message),pd&&pd.ok===true);
      let billed=0,left=0;for(let i=0;i<19;i++){const d=x.pur(EID(1000+i));if(d.status==='billed'&&d.billedOnPayslip===r.id)billed++;else if(d.status==='recorded'&&d.billedOnPayslip==='')left++;}
      s.eq(kind+': 18 are billed on this payslip, the newest one is still recorded',billed+','+left,'18,1');
    }
    // 40 purchases over three payslips: 18 + 18 + 4. Every line is billed once, in order, and the money adds up.
    for(const kind of (HAVE_PBUI?['double','real']:['double'])){
      const x=mkW({ext:kind,employees:[e],purchases:mkList(40),policy:NOVPOL});
      const ids=[];const slips=[];
      for(const start of ['2026-11-01','2026-11-16','2026-12-01']){
        const sv=await x.save('e1',start,{},{approve:true});
        const pd=sv.ok?await x.pay(sv.id):null;
        s.ok(kind+': '+start+' saved, approved and paid: '+(sv.ok?'':sv.code+' '+sv.message)+(pd&&!pd.ok?pd.message:''),sv.ok&&pd&&pd.ok===true);
        if(sv.ok){slips.push(sv);ids.push(sv.slip.purchaseIds.slice());}
      }
      s.eq(kind+': the three payslips itemise 18, 18 and 4 purchases',ids.map(a=>a.length).join(),'18,18,4');
      s.eq(kind+': in order: payslip 1 holds i = 0..17, payslip 2 i = 18..35, payslip 3 i = 36..39',J(ids),J([mkList(18).map(p=>p._id),mkList(36).slice(18).map(p=>p._id),mkList(40).slice(36).map(p=>p._id)]));
      const flat=[].concat(...ids);
      s.eq(kind+': all 40 appear exactly once',[flat.length,new Set(flat).size].join(),'40,40');
      let allBilledOnce=true;ids.forEach((a,k)=>a.forEach(id=>{const d=x.pur(id);if(!(d.status==='billed'&&d.billedOnPayslip===slips[k].id))allBilledOnce=false;}));
      s.ok(kind+': every purchase is billed on the payslip that itemised it, none twice',allBilledOnce);
      s.eq(kind+': money conserved: the three purchases deductions add up to all 40 final prices ('+sumTo(0,40)+')',slips.map(q=>x.slip(q.id).purchasingDeduction).reduce((a,b)=>a+b,0),sumTo(0,40));
      s.eq(kind+': the waiting notes read 22, 4 and none',J(slips.map(q=>x.slip(q.id).deductionDetail.purchases.waiting||null)),J([{items:22,credits:0},{items:4,credits:0},null]));
    }
    // credits count toward the cap and come FIRST: 20 credits + 5 purchases
    {
      const l=[];for(let i=0;i<20;i++)l.push(PUR(EID(2000+i),'e1','2026-10-20',50+i,1,0,{status:'void',voidedFrom:'billed',creditOpen:true,creditAmount:50+i,billedOnPayslip:'s0',voidedAt:1000+i}));
      for(let i=0;i<5;i++)l.push(PUR(EID(3000+i),'e1','2026-11-02',100+i,1,0));
      const x=mkW({ext:HAVE_PBUI?'real':'double',employees:[e],purchases:l,policy:NOVPOL});
      const a=await x.save('e1','2026-11-01',{},{approve:true});
      s.eq('20 credits + 5 purchases: the first payslip takes 18 credits and no purchases',[a.ok,a.slip.creditIds.length,a.slip.purchaseIds.length].join(),'true,18,0');
      s.eq('its waiting note: 5 purchases and 2 credits',J(a.slip.deductionDetail.purchases.waiting),'{"items":5,"credits":2}');
      // the 18 credits (50..67 = 1,053) have nothing to offset: all of it is refunded with this payslip
      s.eq('credits 1,053 with no purchases on it: refund 1,053, nothing deducted',[a.slip.purchasingDeduction,a.slip.purchaseRefund].join(),'0,1053');
      const pa=await x.pay(a.id);
      s.ok('paid: '+(pa&&pa.message),pa&&pa.ok===true);
      s.eq('the two credits that did not fit are still open (never lost)',[x.pur(EID(2018)).creditOpen,x.pur(EID(2019)).creditOpen].join(),'true,true');
      const b=await x.save('e1','2026-11-16',{},{approve:true});
      s.eq('the next payslip takes the last 2 credits (68, 69) and all 5 purchases (100..104 = 510)',[b.ok,b.slip.creditIds.length,b.slip.purchaseIds.length,b.slip.deductionDetail.purchases.waiting===undefined].join(),'true,2,5,true');
      s.eq('due 510 - 137 = 373, no refund',[b.slip.purchasingDeduction,b.slip.purchaseRefund===undefined].join(),'373,true');
      const pb=await x.pay(b.id);
      s.ok('paid: '+(pb&&pb.message),pb&&pb.ok===true);
      s.eq('money conserved over both payslips: deducted 373 - refunded 1,053 = 510 items - 1,190 credits (-680)',(a.slip.purchasingDeduction+b.slip.purchasingDeduction)-(a.slip.purchaseRefund||0)-(b.slip.purchaseRefund||0),-680);
      let openC=0;for(let i=0;i<20;i++)if(x.pur(EID(2000+i)).creditOpen)openC++;
      s.eq('every credit was applied exactly once (none open, each on one payslip)',openC+','+[0,17].map(i=>x.pur(EID(2000+i)).creditSlipId===a.id).join()+','+[18,19].map(i=>x.pur(EID(2000+i)).creditSlipId===b.id).join(),'0,true,true,true,true');
    }
    // 10 credits + 15 purchases: the credits take 10 places, 8 purchases fit
    {
      const l=[];for(let i=0;i<10;i++)l.push(PUR(EID(2000+i),'e1','2026-10-20',50+i,1,0,{status:'void',voidedFrom:'billed',creditOpen:true,creditAmount:50+i,billedOnPayslip:'s0',voidedAt:1000+i}));
      mkList(15).forEach(p=>l.push(p));
      const x=mkW({ext:'double',employees:[e],purchases:l,policy:NOVPOL});
      const a=await x.save('e1','2026-11-01');
      s.eq('10 credits + 15 purchases: 10 + 8 itemised, 7 purchases wait',[a.ok,a.slip.creditIds.length,a.slip.purchaseIds.length,J(a.slip.deductionDetail.purchases.waiting)].join('|'),'true|10|8|{"items":7,"credits":0}');
    }
    // a payslip that LISTS more than the cap (hand-built, or from an older build) is still refused, by its own code, at approve and at pay
    {
      const tamper=(x,id,status)=>{const st=x.slip(id);st.status=status;st.purchaseIds=st.purchaseIds.concat([EID(1018)]);
        st.deductionDetail.purchases.items=st.deductionDetail.purchases.items.concat([ITEM(mkList(19)[18])]);st.deductionDetail.purchases.itemsTotal+=118;x.db.put('payslips/'+id,st);};
      const x=mkW({ext:HAVE_PBUI?'real':'double',employees:[e],purchases:mkList(19),policy:NOVPOL});
      const r=await x.save('e1','2026-11-01');
      tamper(x,r.id,'draft');
      const ap=await x.F.pindApprove(r.id,{expectedRev:r.rev});
      s.eq('approving a draft that lists 19 lines: too-many-purchases, still a draft',[ap.ok,ap.code,x.slip(r.id).status].join(),'false,too-many-purchases,draft');
      if(HAVE_PBUI){
        const y=mkW({ext:'real',employees:[e],purchases:mkList(19),policy:NOVPOL});
        const ry=await y.save('e1','2026-11-01',{},{approve:true});
        tamper(y,ry.id,'approved');
        const dump=y.db.dump();
        const pd=await y.pay(ry.id);
        s.eq('paying an approved slip that lists 19 lines: too-many-purchases, nothing written',[pd.ok,pd.code,y.db.dump()===dump].join(),'false,too-many-purchases,true');
        s.ok('the refusal names the cap',/18/.test(pd.message||''));
      }
    }
    // R2-2 (round 2): a purchase recorded AFTER the draft was saved can leave the oldest 18 untouched and still make "N more wait" wrong.
    // Approving the stale draft is refused as 'changed'; the re-save then says the right count.
    for(const kind of (HAVE_PBUI?['double','real']:['double'])){
      for(const [n0,wait0] of [[19,1],[18,0]]){
        const x=mkW({ext:kind,employees:[e],purchases:mkList(n0),policy:NOVPOL});
        const r=await x.save('e1','2026-11-01');
        s.eq(kind+': '+n0+' purchases: the draft says '+wait0+' wait',J(r.slip.deductionDetail.purchases.waiting===undefined?0:r.slip.deductionDetail.purchases.waiting.items),String(wait0));
        // a NEWER purchase (later date than all of them): the oldest 18 are the same ones
        x.db.put('employee_purchases/'+EID(1000+n0),strip(PUR(EID(1000+n0),'e1','2026-11-09',100+n0,1,0)));
        const ap=await x.F.pindApprove(r.id,{expectedRev:r.rev});
        s.eq(kind+': a newer purchase was recorded after the draft ('+n0+' before): approve is refused as changed, still a draft',[ap.ok,ap.code,x.slip(r.id).status].join(),'false,changed,draft');
        s.ok(kind+': the refusal is the existing message',/purchases due on this payslip changed/.test(ap.message||''));
        const r2=await x.save('e1','2026-11-01');
        s.eq(kind+': the re-save lists the same oldest 18 and now says '+(wait0+1)+' wait',[J(r2.slip.purchaseIds),r2.slip.deductionDetail.purchases.waiting.items].join('|'),J(mkList(18).map(p=>p._id))+'|'+(wait0+1));
        const ap2=await x.F.pindApprove(r2.id,{expectedRev:r2.rev});
        s.eq(kind+': and then it approves',[ap2.ok,ap2.status].join(),'true,approved');
      }
      // nothing changed in between: approve still works (the waiting count is compared, not just present)
      const y=mkW({ext:kind,employees:[e],purchases:mkList(21),policy:NOVPOL});
      const ry=await y.save('e1','2026-11-01');
      const ay=await y.F.pindApprove(ry.id,{expectedRev:ry.rev});
      s.eq(kind+': 21 purchases, nothing recorded since: approves (waiting 3 equals waiting 3)',[ay.ok,J(ry.slip.deductionDetail.purchases.waiting)].join('|'),'true|{"items":3,"credits":0}');
    }
  }catch(e){s.ok('cap section ran: '+e.message,false);console.log(e.stack);}

  s.section('a FREE purchase (finalPrice 0, a 100 % grade) can be itemised, saved, approved and paid (F1)');
  try{
    const e=EMP({payCycle:'fortnightly'});
    const FREE=(id,date)=>PUR(id,'e1',date||'2026-12-03',1000,2,100);        // list 2,000, discount 2,000, pays 0
    s.eq('the fixture is free',FREE('x').finalPrice,0);
    for(const kind of (HAVE_PBUI?['double','real']:['double'])){
      // only a free purchase
      const x=mkW({ext:kind,employees:[e],purchases:[FREE('EP-20261201-00000001')]});
      const sv=await x.save('e1','2026-12-01',{},{approve:true});
      s.eq(kind+': a payslip with only a free purchase saves and approves (it used to be refused purchases-invalid)',[sv.ok,sv.status].join(),'true,approved');
      s.eq(kind+': it itemises it, deducts nothing',[J(sv.slip.purchaseIds),sv.slip.purchasingDeduction,sv.slip.deductionDetail.purchases.itemsTotal].join('|'),'["EP-20261201-00000001"]|0|0');
      const pd=await x.pay(sv.id);
      s.ok(kind+': paid: '+(pd&&pd.message),pd&&pd.ok===true);
      s.eq(kind+': the free purchase is billed on this payslip (so it is never itemised again)',[x.pur('EP-20261201-00000001').status,x.pur('EP-20261201-00000001').billedOnPayslip].join(),'billed,'+sv.id);
      // a free one beside a normal one: the money is the normal one's
      const y=mkW({ext:kind,employees:[e],purchases:[FREE('EP-20261201-00000001'),PUR('EP-20261201-00000002','e1','2026-12-04',2000,1,10)]});
      const sy=await y.save('e1','2026-12-01',{},{approve:true});
      s.eq(kind+': free + a 2,000 article at 10 % (1,800): deduction 1,800',[sy.ok,sy.slip.purchasingDeduction,sy.slip.purchaseIds.length].join(),'true,1800,2');
      const py=await y.pay(sy.id);
      s.ok(kind+': paid, both billed',py&&py.ok===true&&y.pur('EP-20261201-00000001').status==='billed'&&y.pur('EP-20261201-00000002').status==='billed');
      // a free purchase voided AFTER it was billed: the old client left creditOpen true with amount 0; that must not block the next payslip
      const z=mkW({ext:kind,employees:[e],policy:{payrollStartDate:'2026-11-01'},purchases:[Object.assign(FREE('EP-20261201-00000001','2026-11-05'),{status:'void',voidedFrom:'billed',creditOpen:true,creditAmount:0,billedOnPayslip:'s0',voidedAt:5}),
        PUR('EP-20261201-00000002','e1','2026-11-06',2000,1,0)]});
      const sz=await z.save('e1','2026-11-01',{},{approve:true});
      s.eq(kind+': a free purchase voided after billing leaves an inert zero credit: the payslip still saves and approves, itemising only the real purchase',[sz.ok,sz.ok?J(sz.slip.creditIds):sz.code,sz.ok?sz.slip.purchasingDeduction:''].join('|'),'true|[]|2000');
      // round-2 addendum (e): the pending count behind 'earlier-unpaid' ignores that same inert zero credit (a real open credit and a recorded purchase DO count)
      {
        const pz=await z.F.pindPurPending('e1','2026-11-30');
        s.eq(kind+': pindPurPending: the recorded purchase counts, the zero credit does not (1, not 2)',pz&&pz.pending,1);
        const zc=mkW({ext:kind,employees:[e],policy:{payrollStartDate:'2026-11-01'},purchases:[Object.assign(FREE('EP-20261201-00000001','2026-11-05'),{status:'void',voidedFrom:'billed',creditOpen:true,creditAmount:0,billedOnPayslip:'s0',voidedAt:5})]});
        const pc=await zc.F.pindPurPending('e1','2026-11-30');
        s.eq(kind+': pindPurPending: ONLY a zero credit is open: nothing is pending (so no earlier-unpaid)',pc&&pc.pending,0);
        const zr=mkW({ext:kind,employees:[e],policy:{payrollStartDate:'2026-11-01'},purchases:[Object.assign(PUR('EP-20261201-00000003','e1','2026-11-05',2000,1,0),{status:'void',voidedFrom:'billed',creditOpen:true,creditAmount:2000,billedOnPayslip:'s0',voidedAt:5})]});
        const pr=await zr.F.pindPurPending('e1','2026-11-30');
        s.eq(kind+': pindPurPending: a real open credit does count',pr&&pr.pending,1);
      }
    }
    // the core itself accepts a 0-rupee line
    const r=slipC(EMP({payCycle:'fortnightly'}),{purchases:{items:[ITEM(FREE('p1'))],credits:[]}},{},P('fortnightly','2026-12-01'));
    s.eq('pcoreComputeSlip: a free item is no problem',[r.problems.length,r.purchasingDeduction,r.deductionDetail.purchases.itemsTotal].join(),'0,0,0');
    const r2=slipC(EMP({payCycle:'fortnightly'}),{purchases:{items:[Object.assign(ITEM(FREE('p1')),{finalPrice:-1})],credits:[]}},{},P('fortnightly','2026-12-01'));
    s.ok('but a NEGATIVE final price is still a problem (purchases-invalid)',r2.problems.some(q=>q.code==='purchases-invalid'));
    const r3=slipC(EMP({payCycle:'fortnightly'}),{purchases:{items:[Object.assign(ITEM(FREE('p1')),{finalPrice:5})],credits:[]}},{},P('fortnightly','2026-12-01'));
    s.ok('and a final price that is not list - discount is still a problem',r3.problems.some(q=>q.code==='purchases-invalid'));
    // round-2 addendum (k): the "lines left for the next payslip" counts are whole numbers >= 0 (they are printed on a payslip); anything else is refused
    {
      const badOf=x=>JSON.parse(C.run('JSON.stringify(_pcorePurIn('+J(x)+').bad)'));
      const okIn=C.run('JSON.stringify(_pcorePurIn({items:[],credits:[],waitingItems:3,waitingCredits:0}))');
      s.ok('_pcorePurIn: waiting counts 3 and 0 are accepted and carried',/"waitingItems":3,"waitingCredits":0,"bad":\[\]/.test(okIn),okIn);
      [['waitingItems',-1],['waitingItems',1.5],['waitingItems','2'],['waitingCredits',-1],['waitingCredits',0.5],['waitingCredits',null]].forEach(([k,v])=>{
        const b=badOf(Object.assign({items:[],credits:[]},{[k]:v}));
        s.ok('_pcorePurIn: '+k+' = '+J(v)+' is refused (a negative, fractional or non-number count)',b.length===1&&/left for the next payslip/.test(b[0]),J(b));
      });
    }
  }catch(e){s.ok('free-purchase section ran: '+e.message,false);console.log(e.stack);}

  s.section('approve what you saw: the purchase figures are judged, even when the screen had none');
  try{
    const e=EMP({payCycle:'fortnightly'});
    const x=mkW({employees:[e],purchases:[PUR('EP-20261201-00000001','e1','2026-12-03',3000,1,15)]});
    const seenWith=()=>{ // what a screen that read the purchases would send
      const r=x.F.pcoreComputeSlip(Object.assign({},e,{provisional:false}),null,x.F.pcorePolicy(POLW),x.F._payPeriodOf('fortnightly','2026-12-01'),{},{today:TODAY,deductionPolicy:x.F.ppolPolicy({}),carryIn:{loan:0,purchases:0},
        purchases:{items:[ITEM(PUR('EP-20261201-00000001','e1','2026-12-03',3000,1,15))],credits:[]}});
      return x.F.pcoreSeenOf(r);
    };
    const seen=seenWith();
    s.eq('the seen figures: purchasingDeduction 2550 and purchaseItems 2550',[seen.purchasingDeduction,seen.purchaseItems].join(),'2550,2550');
    // a screen that never read the purchases (its seen has no purchase keys and a purchasingDeduction of 0)
    const blind=Object.assign({},seen);delete blind.purchaseItems;delete blind.purchaseCredits;blind.purchasingDeduction=0;blind.totalDeductions=0;blind.netPayable=13000;
    const r0=await x.save('e1','2026-12-01',{},{approve:true,seen:blind});
    s.eq('a screen that showed no purchases: the approval is refused "changed"',[r0.ok,r0.code].join(),'false,changed');
    // the same money but the purchase keys missing (the seen of a screen without the module): 2550 deducted both sides, items key absent -> judged as 0
    const sameMoneyNoKey=Object.assign({},seen);delete sameMoneyNoKey.purchaseItems;
    const r1=await x.save('e1','2026-12-01',{},{approve:true,seen:sameMoneyNoKey});
    s.eq('the same money without the items figure: still refused (the items total the screen never showed is now 2550)',[r1.ok,r1.code].join(),'false,changed');
    const r2=await x.save('e1','2026-12-01',{},{approve:true,seen});
    s.eq('with the seen figures it saw: approved',[r2.ok,r2.status].join(),'true,approved');
    // a purchase recorded after the screen opened changes purchaseItems: refused
    const y=mkW({employees:[e],purchases:[PUR('EP-20261201-00000001','e1','2026-12-03',3000,1,15)]});
    y.db.put('employee_purchases/EP-20261201-00000002',strip(PUR('EP-20261201-00000002','e1','2026-12-04',1000,1,0)));
    const r3=await y.save('e1','2026-12-01',{},{approve:true,seen});
    s.eq('a purchase recorded since the screen was drawn: refused "changed", the draft is not approved',[r3.ok,r3.code,y.db.get('payslips/fortnightly_2026-12-01_e1')===undefined].join(),'false,changed,true');
  }catch(e){s.ok('seen section ran: '+e.message,false);console.log(e.stack);}

  s.section('approving a stored draft: refused when the purchases it itemises are no longer exactly the ones due');
  try{
    const e=EMP({payCycle:'fortnightly'});
    const mk=()=>mkW({employees:[e],purchases:[PUR('EP-20261201-00000001','e1','2026-12-03',3000,1,15)]});
    const a=mk();const sa=await a.save('e1','2026-12-01');
    const oka=await a.F.pindApprove(sa.id,{expectedRev:sa.rev});
    s.eq('nothing changed: approved',[oka.ok,oka.status].join(),'true,approved');
    const b=mk();const sb=await b.save('e1','2026-12-01');
    b.db.put('employee_purchases/EP-20261201-00000001',Object.assign(strip(PUR('EP-20261201-00000001','e1','2026-12-03',3000,1,15)),{status:'void',creditOpen:false,creditAmount:0,voidedFrom:'recorded'}));
    const bb=await b.F.pindApprove(sb.id,{expectedRev:sb.rev});
    s.eq('a purchase voided since the draft was made: "changed", still a draft',[bb.ok,bb.code,b.slip(sb.id).status].join(),'false,changed,draft');
    s.ok('the message says why',/purchases due/.test(bb.message||''));
    const c=mk();const sc=await c.save('e1','2026-12-01');
    c.db.put('employee_purchases/EP-20261201-00000002',strip(PUR('EP-20261201-00000002','e1','2026-12-05',500,1,0)));
    const cc=await c.F.pindApprove(sc.id,{expectedRev:sc.rev});
    s.eq('a new purchase dated in the period since the draft was made: "changed"',[cc.ok,cc.code].join(),'false,changed');
    const d=mk();const sd=await d.save('e1','2026-12-01');
    d.db.put('employee_purchases/EP-20261201-00000001',Object.assign(strip(PUR('EP-20261201-00000001','e1','2026-12-03',3000,1,15)),{status:'billed',billedOnPayslip:'other',billedAt:1}));
    const dd=await d.F.pindApprove(sd.id,{expectedRev:sd.rev});
    s.eq('billed on another payslip since: "changed"',[dd.ok,dd.code].join(),'false,changed');
    // a draft made BEFORE purchases were counted (no purchaseIds) is refused only when something would be itemised now
    const old=mkW({employees:[e],purchases:[]});
    const so=await old.save('e1','2026-12-01');
    const stored=old.slip(so.id);delete stored.purchaseIds;delete stored.creditIds;delete stored.deductionDetail.purchases.itemsTotal;delete stored.deductionDetail.purchases.creditsTotal;
    old.db.put('payslips/'+so.id,stored);
    const okOld=await old.F.pindApprove(so.id,{expectedRev:so.rev});
    s.eq('a draft with no purchase fields and nothing due now: approved',[okOld.ok,okOld.status].join(),'true,approved');
    const old2=mkW({employees:[e],purchases:[PUR('EP-20261201-00000001','e1','2026-12-03',3000,1,15)]});
    const so2=await old2.save('e1','2026-12-01');
    const st2=old2.slip(so2.id);delete st2.purchaseIds;delete st2.creditIds;delete st2.deductionDetail.purchases.itemsTotal;delete st2.deductionDetail.purchases.creditsTotal;
    old2.db.put('payslips/'+so2.id,st2);
    const bad2=await old2.F.pindApprove(so2.id,{expectedRev:so2.rev});
    s.eq('a draft made before purchases were counted, with a purchase now due: "changed"',[bad2.ok,bad2.code].join(),'false,changed');
  }catch(e){s.ok('approve section ran: '+e.message,false);console.log(e.stack);}

  // ═════════════════════ 4. THE REGISTRY ═════════════════════
  s.section('mark paid: the registry bills in the SAME commit as the payslip turning paid');
  try{
    const e=EMP({payCycle:'fortnightly'});
    const mk=ext=>mkW({ext,employees:[e],purchases:[PUR('EP-20261201-00000001','e1','2026-12-03',3000,1,15),PUR('EP-20261201-00000002','e1','2026-12-10',2000,1,10),
      PUR('EP-20261201-00000009','e1','2026-11-10',1500,1,0,{status:'void',voidedFrom:'billed',creditOpen:true,creditAmount:1500,billedOnPayslip:'s0'})]});
    for(const kind of (HAVE_PBUI?['double','real']:['double'])){
      const x=mk(kind);
      const sv=await x.save('e1','2026-12-01',{},{approve:true});
      // items 2550 + 1800 = 4350, credit 1500: due 2850; net 13000 - 2850 = 10150
      s.eq(kind+': saved and approved: due 2850 (4350 - 1500), net 10150',[sv.ok,sv.slip.purchasingDeduction,sv.slip.netPayable].join(),'true,2850,10150');
      const commits0=x.db.log.commits;
      const pd=await x.pay(sv.id);
      s.ok(kind+': paid: '+(pd&&pd.message),pd&&pd.ok===true);
      s.eq(kind+': both purchases are billed on this payslip, with the time of the payment',[x.pur('EP-20261201-00000001').status,x.pur('EP-20261201-00000001').billedOnPayslip,x.pur('EP-20261201-00000002').status,x.pur('EP-20261201-00000002').billedOnPayslip,x.pur('EP-20261201-00000001').billedAt===x.slip(sv.id).paidAt].join(),'billed,'+sv.id+',billed,'+sv.id+',true');
      s.eq(kind+': the credit is applied (once) on this payslip',[x.pur('EP-20261201-00000009').creditOpen,x.pur('EP-20261201-00000009').creditSlipId,x.pur('EP-20261201-00000009').status].join(),'false,'+sv.id+',void');
      s.eq(kind+': ONE commit made all of it (slip + 3 purchase documents)',x.db.log.commits-commits0,1);
      const w=x.db.log.writes.filter(q=>q.commit===x.db.log.commits).map(q=>q.path).sort();
      s.ok(kind+': the commit holds the payslip and the three purchase documents',w.indexOf('payslips/'+sv.id)>=0&&w.filter(p=>/^employee_purchases\//.test(p)).length===3,J(w));
      s.eq(kind+': the result names the extension writes',pd.result&&pd.result.extWrites?pd.result.extWrites.length:0,3);
      const again=await x.pay(sv.id);
      s.eq(kind+': paying again is refused (already paid) and nothing more is written',[again.ok,again.code,x.db.log.commits-commits0].join(),'false,already-paid,1');
    }
  }catch(e){s.ok('registry section ran: '+e.message,false);console.log(e.stack);}

  s.section('mark paid refuses (nothing written) when a purchase or credit changed since the payslip was made');
  try{
    const e=EMP({payCycle:'fortnightly'});
    const cases=[
      ['a purchase voided',db=>db.put('employee_purchases/EP-20261201-00000001',Object.assign(strip(PUR('EP-20261201-00000001','e1','2026-12-03',3000,1,15)),{status:'void',creditOpen:false,creditAmount:0,voidedFrom:'recorded'}))],
      ['a purchase already billed elsewhere',db=>db.put('employee_purchases/EP-20261201-00000001',Object.assign(strip(PUR('EP-20261201-00000001','e1','2026-12-03',3000,1,15)),{status:'billed',billedOnPayslip:'other',billedAt:1}))],
      ['a purchase with another price',db=>db.put('employee_purchases/EP-20261201-00000001',strip(PUR('EP-20261201-00000001','e1','2026-12-03',3100,1,15)))],
      ['a purchase of someone else now',db=>db.put('employee_purchases/EP-20261201-00000001',strip(PUR('EP-20261201-00000001','e2','2026-12-03',3000,1,15,{employeeId:'e2'})))],
      ['a purchase gone',db=>db.docs.delete('employee_purchases/EP-20261201-00000001')],
      ['a credit already applied',db=>db.put('employee_purchases/EP-20261201-00000009',Object.assign(strip(PUR('EP-20261201-00000009','e1','2026-11-10',1500,1,0)),{status:'void',voidedFrom:'billed',creditOpen:false,creditAmount:1500,creditSlipId:'s9'}))],
      ['a credit with another amount',db=>db.put('employee_purchases/EP-20261201-00000009',Object.assign(strip(PUR('EP-20261201-00000009','e1','2026-11-10',1500,1,0)),{status:'void',voidedFrom:'billed',creditOpen:true,creditAmount:1400}))]
    ];
    for(const kind of (HAVE_PBUI?['double','real']:['double'])){
      for(const [label,mut] of cases){
        const x=mkW({ext:kind,employees:[e],purchases:[PUR('EP-20261201-00000001','e1','2026-12-03',3000,1,15),
          PUR('EP-20261201-00000009','e1','2026-11-10',1500,1,0,{status:'void',voidedFrom:'billed',creditOpen:true,creditAmount:1500,billedOnPayslip:'s0'})]});
        const sv=await x.save('e1','2026-12-01',{},{approve:true});
        mut(x.db);
        const dump=x.db.dump();
        const r=await x.pay(sv.id);
        s.eq(kind+': '+label+': refused purchases-changed, nothing written (database byte-identical)',[r.ok,r.code,x.db.dump()===dump].join(),'false,purchases-changed,true');
        s.eq(kind+': '+label+': the payslip is still approved',x.slip(sv.id).status,'approved');
      }
    }
  }catch(e){s.ok('refusal section ran: '+e.message,false);console.log(e.stack);}

  s.section('two open periods: the second payment is refused once the first billed the same purchase');
  try{
    const e=EMP({payCycle:'fortnightly'});
    const x=mkW({employees:[e],purchases:[PUR('EP-20261201-00000001','e1','2026-11-10',3000,1,15)],policy:{payrollStartDate:'2026-11-01'}});
    // EP-20261201-00000001 is dated 10 Nov: it belongs on 1-15 Nov, and (not yet billed) it is also on the 16-30 Nov payslip (date <= its end)
    const a=await x.save('e1','2026-11-01',{},{approve:true});
    const b=await x.save('e1','2026-11-16',{},{approve:true});
    s.eq('both payslips itemise EP-20261201-00000001',J([a.slip.purchaseIds,b.slip.purchaseIds]),J([['EP-20261201-00000001'],['EP-20261201-00000001']]));
    const pb=await x.pay(b.id);
    s.eq('paying the LATER period first is refused (earlier-unpaid: it carries purchases the earlier one also counts)',[pb.ok,pb.code].join(),'false,earlier-unpaid');
    const pa=await x.pay(a.id);
    s.ok('the earlier one is paid and bills EP-20261201-00000001: '+(pa&&pa.message),pa.ok&&x.pur('EP-20261201-00000001').billedOnPayslip===a.id);
    const pb2=await x.pay(b.id);
    s.ok('then the later one is refused (carry-changed or purchases-changed), never a second collection: '+pb2.code,!pb2.ok&&(pb2.code==='purchases-changed'||pb2.code==='carry-changed'));
    s.eq('EP-20261201-00000001 was billed once',x.pur('EP-20261201-00000001').billedOnPayslip,a.id);
    const un=await x.F.pindUnapprove(b.id,{});
    const rb=await x.save('e1','2026-11-16',{},{approve:true});
    s.eq('recalculated: the 16-30 Nov payslip no longer itemises it',J(rb.slip.purchaseIds),'[]');
    const pb3=await x.pay(rb.id);
    s.ok('and then it is paid',pb3.ok===true);
  }catch(e){s.ok('two-period section ran: '+e.message,false);console.log(e.stack);}

  s.section('an earlier unpaid period blocks a payslip that itemises purchases even when credits cancel what is due');
  try{
    const e=EMP({payCycle:'fortnightly'});
    // 1-15 Nov and 16-30 Nov both due; the 16-30 Nov payslip itemises 1000 and applies a credit of 1000: due 0, short 0, nothing to carry: still in play
    const mk=()=>mkW({employees:[e],policy:{payrollStartDate:'2026-11-01'},purchases:[PUR(EID(51),'e1','2026-11-20',1000,1,0),
      PUR(EID(52),'e1','2026-10-20',1000,1,0,{status:'void',voidedFrom:'billed',creditOpen:true,creditAmount:1000,billedOnPayslip:'s0'})]});
    const x=mk();
    const b=await x.save('e1','2026-11-16',{},{approve:true});
    s.eq('(hand) due = 1000 + 0 - 1000 = 0, itemsTotal 1000, creditsOffset 1000',[b.slip.deductionDetail.purchases.due,b.slip.deductionDetail.purchases.itemsTotal,b.slip.deductionDetail.purchases.creditsOffset].join(),'0,1000,1000');
    const pb=await x.pay(b.id);
    s.eq('paying it while 1-15 Nov is unpaid: refused earlier-unpaid (the itemised purchases and the credit are in play even though the due is 0)',[pb.ok,pb.code].join(),'false,earlier-unpaid');
    // a person with purchases still on record (not on this payslip) and an earlier unpaid period: also in play (found by the fuzz)
    const y=mkW({employees:[e],policy:{payrollStartDate:'2026-11-01'},purchases:[]});
    const yb=await y.save('e1','2026-11-16',{},{approve:true});
    y.db.put('employee_purchases/'+EID(61),strip(PUR(EID(61),'e1','2026-10-14',5998,1,0)));
    const pyb=await y.pay(yb.id);
    s.eq('a payslip that lists no purchases, paid while an earlier period is unpaid and the person has a purchase on record dated in that period: refused earlier-unpaid',[pyb.ok,pyb.code].join(),'false,earlier-unpaid');
    const z=mkW({employees:[e],policy:{payrollStartDate:'2026-11-01'},purchases:[]});
    const zb=await z.save('e1','2026-11-16',{},{approve:true});
    const pzb=await z.pay(zb.id);
    s.eq('...and with nothing owed at all it is paid exactly as Phase C allows (an earlier unpaid period, no balance, no purchase)',[pzb.ok].join(),'true');
    // a purchase dated AFTER this period is not owed for it: it does not make an earlier unpaid period matter
    const w=mkW({employees:[e],policy:{payrollStartDate:'2026-11-01'},purchases:[]});
    const wb=await w.save('e1','2026-11-16',{},{approve:true});
    w.db.put('employee_purchases/'+EID(62),strip(PUR(EID(62),'e1','2026-12-05',1000,1,0)));
    const pwb=await w.pay(wb.id);
    s.eq('a purchase dated after the period (it waits for a later payslip): not in play, paid',[pwb.ok].join(),'true');
    // purchases unreadable at payment: refused, never paid on a guess
    const u=mkW({employees:[e],policy:{payrollStartDate:'2026-11-01'},purchases:[]});
    const ub=await u.save('e1','2026-11-16',{},{approve:true});
    u.flag.purThrow=true;
    const d0=u.db.dump();
    const pub=await u.pay(ub.id);
    s.eq('purchases unreadable at mark paid: refused (unread-records), nothing written',[pub.ok,pub.code,u.db.dump()===d0].join(),'false,unread-records,true');
  }catch(e){s.ok('in-play section ran: '+e.message,false);console.log(e.stack);}

  s.section('the registry itself: validation, a throwing or unusable extension, a missing extension, no extension field = as before');
  try{
    const e=EMP({payCycle:'fortnightly'});
    const mk=ext=>mkW({ext,employees:[e],purchases:[PUR('EP-20261201-00000001','e1','2026-12-03',3000,1,15)]});
    const x=mk('none');
    s.eq('payTxRegister refuses what is not an extension (no id / a missing function / not an object)',[x.F.payTxRegister(null),x.F.payTxRegister({id:'a'}),x.F.payTxRegister({id:'a',wants(){},preIds(){},check(){}}),x.F.payTxRegister({wants(){},preIds(){},check(){},writes(){}})].join(),'false,false,false,false');
    s.eq('a good one registers; registering the same id replaces it (never two; Phase E: the piece extension is registered beside it, so only the purchases id is counted)',[x.F.payTxRegister(doubleExt()),x.F.payTxRegister(doubleExt()),x.run("PAY_TX_EXT.filter(q=>q.id==='purchases').length")].join(),'true,true,1');
    // a payslip with NO extension field: paid exactly as before, no extension keys on the result
    const y=mkW({ext:'double',employees:[EMP({payCycle:'fortnightly'})],purchases:[]});
    const sv=await y.save('e1','2026-12-01',{},{approve:true});
    const stored=y.slip(sv.id);delete stored.purchaseIds;delete stored.creditIds;y.db.put('payslips/'+sv.id,stored);
    const pd=await y.pay(sv.id);
    s.eq('a payslip with no purchaseIds: paid, the result has no extWrites, the extension wrote nothing',[pd.ok,pd.result.extWrites===undefined,y.extLog.length].join(),'true,true,0');
    // NO extension registered but the payslip lists purchases: refused, nothing written
    const n=mk('none');
    const sn=await n.save('e1','2026-12-01',{},{approve:true});
    const d0=n.db.dump();
    const rn=await n.pay(sn.id);
    s.eq('no extension registered, payslip lists purchases: refused extension-missing, nothing written',[rn.ok,rn.code,n.db.dump()===d0].join(),'false,extension-missing,true');
    s.ok('the message says to reload and that nothing was paid',/Nothing was paid/.test(rn.message||''));
    // creditIds alone also counts
    const only=mkW({ext:'none',employees:[e],purchases:[PUR('EP-20261201-00000009','e1','2026-11-10',1500,1,0,{status:'void',voidedFrom:'billed',creditOpen:true,creditAmount:1500,billedOnPayslip:'s0'})]});
    const so=await only.save('e1','2026-12-01',{},{approve:true});
    const ro=await only.pay(so.id);
    s.eq('a payslip that lists only a credit is also refused without an extension',[ro.ok,ro.code].join(),'false,extension-missing');
    // a throwing check / wants / writes refuses, nothing written
    for(const [label,patch,code] of [
      ['check throws',{check(){throw new Error('boom');}},'extension-failed'],
      ['wants throws',{wants(){throw new Error('boom');}},'extension-failed'],
      ['preIds throws',{preIds(){throw new Error('boom');}},'extension-failed'],
      ['writes throws',{writes(){throw new Error('boom');}},'extension-failed'],
      ['writes returns a non-list',{writes(){return 'x';}},'extension-failed'],
      ['writes returns an item with no patch',{writes(){return[{coll:'employee_purchases',id:'EP-20261201-00000001'}];}},'extension-failed'],
      ['check returns a problem with no code',{check(){return{message:'no'};}},'extension-failed'],
      ['preIds names a bad collection',{preIds(){return{'a/b':['x']};}},'extension-failed'],
      ['preIds names a bad id',{preIds(){return{employee_purchases:['a/b']};}},'extension-failed']
    ]){
      const t=mk('none');
      t.F.payTxRegister(Object.assign(doubleExt(),patch));
      const st=await t.save('e1','2026-12-01',{},{approve:true});
      const dump=t.db.dump();
      const r=await t.pay(st.id);
      s.eq(label+': refused '+code+', nothing written',[r.ok,r.code,t.db.dump()===dump].join(),'false,'+code+',true');
    }
    // a check problem keeps the extension's own code and short
    const t2=mk('none');t2.F.payTxRegister(Object.assign(doubleExt(),{check(){return{code:'mine',message:'my words',short:'sh'};}}));
    const st2=await t2.save('e1','2026-12-01',{},{approve:true});
    const r2=await t2.pay(st2.id);
    s.eq('a check problem is thrown with its own code, message and short',[r2.code,r2.message,r2.short].join('|'),'mine|my words|sh');
    // the extension reads the LIVE payslip, not this page's copy: the page's copy lists no purchases, the stored one does
    const t3=mk('double');
    const st3=await t3.save('e1','2026-12-01',{},{approve:true});
    const memCopy=t3.F.allPayslips.find(q=>q._id===st3.id);delete memCopy.purchaseIds;delete memCopy.creditIds;
    const r3=await t3.pay(st3.id);
    s.eq('the page\'s copy lost its purchaseIds but the stored payslip has them: the stored one decides, EP-20261201-00000001 is billed',[r3.ok,t3.pur('EP-20261201-00000001').status].join(),'true,billed');
  }catch(e){s.ok('registry-contract section ran: '+e.message,false);console.log(e.stack);}

  s.section('Mustafa (not an owner) can mark a payslip with purchases paid; a viewer cannot');
  try{
    const e=EMP({payCycle:'fortnightly'});
    const x=mkW({employees:[e],purchases:[PUR('EP-20261201-00000001','e1','2026-12-03',3000,1,15)],session:MANAGER});
    const sv=await x.save('e1','2026-12-01',{},{approve:true});
    const pd=await x.pay(sv.id);
    s.eq('Mustafa saves, approves and pays; the purchase is billed',[sv.ok,pd.ok,x.pur('EP-20261201-00000001').status].join(),'true,true,billed');
  }catch(e){s.ok('mustafa section ran: '+e.message,false);console.log(e.stack);}

  // ═════════════════════ 5. THE FUZZ ═════════════════════
  s.section('FUZZ: 5,000 random worlds; every purchase billed at most once, credits applied at most once, the books telescope');
  try{
    const WORLDS=Number(process.env.PD3_WORLDS)||5000;
    const x=mkW({ext:'double'});
    const real=HAVE_PBUI?mkW({ext:'real'}):null;
    const mulberry=seed0=>{let a=seed0|0;return()=>{a=(a+0x6D2B79F5)|0;let t=Math.imul(a^(a>>>15),1|a);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296;};};
    const stats={worlds:0,ops:0,paid:0,withPurchases:0,withCredits:0,withRefund:0,short:0,twoOpen:0,codes:{},viol:[]};
    const ALLOWED_SAVE=['stale','changed','not-due','already-paid','overlap','duplicate','att-unread','not-draft','not-approved','too-many-purchases','purchases-invalid','other-over-pay'];
    const ALLOWED_PAY=['earlier-unpaid','carry-changed','purchases-changed','balance-changed','loan-changed','not-approved','already-paid','variable','overlap'];
    const ORDERS=[['advance','loan','purchases'],['loan','advance','purchases'],['purchases','advance','loan'],['purchases','loan','advance'],['advance','purchases','loan'],['loan','purchases','advance']];
    const STARTS={monthly:['2026-10-01','2026-11-01'],fortnightly:['2026-10-01','2026-10-16','2026-11-01','2026-11-16','2026-12-01']};
    const ENDS={'2026-10-01':{monthly:'2026-10-31',fortnightly:'2026-10-15'},'2026-10-16':{fortnightly:'2026-10-31'},'2026-11-01':{monthly:'2026-11-30',fortnightly:'2026-11-15'},'2026-11-16':{fortnightly:'2026-11-30'},'2026-12-01':{fortnightly:'2026-12-15'}};
    const dayOf=n=>{const d=new Date(Date.UTC(2026,9,1)+n*86400000);return d.toISOString().slice(0,10);};   // n=0 -> 2026-10-01
    for(let w=0;w<WORLDS;w++){
      const rnd=mulberry(1000003*(w+1)),R=n=>Math.floor(rnd()*n),pick=a=>a[R(a.length)];
      const W=(real&&w%2===1)?real:x;
      const cycA=pick(['monthly','fortnightly','fortnightly']),cycB=pick(['monthly','fortnightly']);
      const spec={employees:[EMP({_id:'e1',id:'e1',name:'Employee A',payCycle:cycA,basicSalary:pick([2600,5200,13000,26000,52000]),advanceBalance:pick([0,0,0,3000]),loanBalance:pick([0,0,0,2000]),loanMonthlyDeduction:0}),
        EMP({_id:'e2',id:'e2',name:'Employee B',payCycle:cycB,basicSalary:pick([5200,26000]),advanceBalance:0,loanBalance:0})],
        purchases:[],slips:[],loans:[],policy:{payrollStartDate:'2026-10-01',deductionOrder:pick(ORDERS)}};
      if(spec.employees[0].loanBalance>0){spec.employees[0].loanMonthlyDeduction=500;spec.loans.push({_id:'L1',employeeId:'e1',status:'active',totalAmount:2000,remainingBalance:2000,monthlyDeduction:500,approvedAt:100,paymentHistory:[]});}
      const emps=['e1','e2'],cycOf={e1:cycA,e2:cycB};
      let seq=0;
      const pid=()=>EID(w*64+(++seq));
      // some purchases are already on record when the world starts (different dates, prices and discounts)
      for(let q=R(7);q>0;q--){const ee=pick(emps),p=PUR(pid(),ee,dayOf(R(76)),pick([1500,2990,3999,12000]),1+R(3),pick([10,15,20,25]),{employeeId:ee});spec.purchases.push(p);}
      W.seed(spec);
      const allP=()=>W.db.ids('employee_purchases');
      const startsFor=e=>STARTS[cycOf[e]];
      const maxPaidStart=e=>{let m='';W.F.allPayslips.concat([]).forEach(q=>{});W.db.ids('payslips').forEach(id=>{const d=W.db.get('payslips/'+id);if(d.employeeId===e&&d.status==='paid'&&d.periodStart>m)m=d.periodStart;});return m;};
      const TR=process.env.PD3_TRACE===String(w)?(...a)=>console.log('      trace',...a):()=>{};     // PD3_TRACE=<world> prints that world's operations
      TR('spec',J(spec.employees.map(q=>[q._id,q.payCycle,q.basicSalary,q.advanceBalance,q.loanBalance])),J(spec.policy.deductionOrder),J(spec.purchases.map(q=>[q._id.slice(-4),q.employeeId,q.date,q.finalPrice])));
      const nOps=8+R(14);
      for(let k=0;k<nOps;k++){
        stats.ops++;
        const TRL=(r,what)=>TR(what,r&&(r.ok?'ok':r.code+' '+(r.message||'').slice(0,100)),r&&r.id||'');
        const op=pick(['record','record','void','void','savenext','savenext','savenext','savenext','save','save','approve','pay','paynext','paynext','paynext','paynext','unapprove']);
        const e=pick(emps);
        if(op==='record'){
          const floor=maxPaidStart(e)||'2026-10-01';
          let d;for(let t=0;t<5;t++){d=dayOf(R(76));if(d>=floor&&d<=TODAY)break;d=null;}
          if(!d)continue;
          const p=PUR(pid(),e,d,pick([1500,2990,3999,12000]),1+R(3),pick([10,15,20,25]),{employeeId:e});
          W.db.put('employee_purchases/'+p._id,strip(p));TR('record',p._id.slice(-4),e,d,p.finalPrice);
        }else if(op==='void'){
          const ids=allP().filter(id=>{const d=W.pur(id);return d.status==='recorded'||d.status==='billed';});
          if(!ids.length)continue;
          const id=pick(ids),d=W.pur(id);
          const billed=d.status==='billed';
          W.db.put('employee_purchases/'+id,Object.assign({},d,{status:'void',voidReason:'x',voidedFrom:d.status,creditOpen:billed,creditAmount:billed?d.finalPrice:0,creditSlipId:''}));TR('void',id.slice(-4),d.status);
        }else if(op==='savenext'){
          // the person's earliest unpaid due period, saved and (mostly) approved: the in-order path real payroll takes
          const em=W.F.allEmployees.find(q=>q._id===e);
          const mine=W.db.ids('payslips').map(id=>Object.assign({_id:id},W.slip(id))).filter(q=>q.employeeId===e);
          const plan=W.F.pcorePersonPlan(W.F._pindEmpFor(em),mine,TODAY,W.F._pindPol());
          if(!plan.nextUnpaid)continue;
          const r=await W.save(e,plan.nextUnpaid.period.periodStart,{},{approve:rnd()<0.8});TRL(r,'savenext '+e+' '+plan.nextUnpaid.period.periodStart+(r.ok?' '+r.status+' items='+J(r.slip.purchaseIds.map(q=>q.slice(-4)))+' due='+r.slip.deductionDetail.purchases.due+' short='+r.slip.deductionDetail.purchases.short+' carried='+r.slip.deductionDetail.purchases.carriedIn:''));
          if(!r.ok){stats.codes['save:'+r.code]=(stats.codes['save:'+r.code]||0)+1;if(ALLOWED_SAVE.indexOf(r.code)<0)stats.viol.push('w'+w+' savenext refused with '+r.code+': '+r.message);}
        }else if(op==='save'){
          const st=pick(startsFor(e));
          const r=await W.save(e,st,{},{approve:rnd()<0.5});TRL(r,'save '+e+' '+st+(r.ok?' '+r.status+' items='+J(r.slip.purchaseIds.map(q=>q.slice(-4)))+' due='+r.slip.deductionDetail.purchases.due+' short='+r.slip.deductionDetail.purchases.short+' carried='+r.slip.deductionDetail.purchases.carriedIn:''));
          if(!r.ok){stats.codes['save:'+r.code]=(stats.codes['save:'+r.code]||0)+1;if(ALLOWED_SAVE.indexOf(r.code)<0)stats.viol.push('w'+w+' save refused with '+r.code+': '+r.message);}
        }else if(op==='approve'){
          const ids=W.db.ids('payslips').filter(id=>W.slip(id).status==='draft'&&W.slip(id).employeeId===e);
          if(!ids.length)continue;
          const r=await W.F.pindApprove(pick(ids),{});TRL(r,'approve');
          if(!r.ok){stats.codes['approve:'+r.code]=(stats.codes['approve:'+r.code]||0)+1;if(ALLOWED_SAVE.indexOf(r.code)<0)stats.viol.push('w'+w+' approve refused with '+r.code+': '+r.message);}
        }else if(op==='unapprove'){
          const ids=W.db.ids('payslips').filter(id=>W.slip(id).status==='approved');
          if(!ids.length)continue;
          const ua=pick(ids);await W.F.pindUnapprove(ua,{});TR('unapprove',ua);
        }else if(op==='pay'||op==='paynext'){
          let ids=W.db.ids('payslips').filter(id=>W.slip(id).status==='approved');
          if(!ids.length)continue;
          if(op==='paynext')ids.sort((a,b)=>W.slip(a).periodStart<W.slip(b).periodStart?-1:1);
          const id=op==='paynext'?ids[0]:pick(ids);
          const r=await W.pay(id);TRL(r,'pay '+id);
          if(r.ok)stats.paid++;
          else{stats.codes['pay:'+r.code]=(stats.codes['pay:'+r.code]||0)+1;if(ALLOWED_PAY.indexOf(r.code)<0)stats.viol.push('w'+w+' pay refused with '+r.code+': '+r.message);}
        }
        // two open periods of one person (both itemising the same purchase) counted for coverage
        const open=W.db.ids('payslips').filter(id=>W.slip(id).status!=='paid'&&Array.isArray(W.slip(id).purchaseIds)&&W.slip(id).purchaseIds.length);
        if(open.length>=2)stats.twoOpen++;
      }
      stats.worlds++;
      // ── the invariants, at the end of the world ──
      const V=m=>{if(stats.viol.length<25)stats.viol.push('w'+w+' '+m);};
      const purs={};allP().forEach(id=>{purs[id]=W.pur(id);});
      const slips={};W.db.ids('payslips').forEach(id=>{slips[id]=W.slip(id);});
      const paidSlips=Object.keys(slips).filter(id=>slips[id].status==='paid');
      const containing=(id,field)=>paidSlips.filter(sid=>Array.isArray(slips[sid][field])&&slips[sid][field].indexOf(id)>=0);
      Object.keys(purs).forEach(id=>{
        const p=purs[id];
        // I4 money of the record itself
        const l=LINE(p.unitPrice,p.qty,p.discountPct);
        if(p.discount!==l.discount||p.finalPrice!==l.finalPrice||p.listTotal!==l.listTotal||!Number.isInteger(p.finalPrice)||p.finalPrice<0)V('I4 money of '+id);
        // I1 at most once, and billedOnPayslip is a PAID slip of the same person that lists it and ends on/after the date
        const on=containing(id,'purchaseIds');
        if(on.length>1)V('I1 '+id+' is on '+on.length+' paid payslips: '+on.join(','));
        if(p.status==='billed'||(p.billedOnPayslip&&p.billedOnPayslip!=='')){
          const sl=slips[p.billedOnPayslip];
          if(!sl||sl.status!=='paid'||sl.employeeId!==p.employeeId||sl.purchaseIds.indexOf(id)<0||sl.periodEnd<p.date)V('I1 '+id+' billed on '+p.billedOnPayslip+' which is not a paid payslip of the same person listing it');
          if(on.length!==1||on[0]!==p.billedOnPayslip)V('I1 '+id+' billed on '+p.billedOnPayslip+' but listed on '+on.join(','));
        }else if(on.length)V('I1 '+id+' is on a paid payslip but not billed');
        // I2 voided before billing is never on a paid payslip
        if(p.status==='void'&&p.voidedFrom==='recorded'&&on.length)V('I2 '+id+' voided before billing but on a paid payslip');
        const cr=containing(id,'creditIds');
        if(cr.length>1)V('I2 credit '+id+' applied on '+cr.length+' payslips');
        if(p.status==='void'&&p.creditOpen===false&&p.voidedFrom==='billed'&&p.creditSlipId&&(cr.length!==1||cr[0]!==p.creditSlipId))V('I2 credit '+id+' applied on '+p.creditSlipId+' but listed on '+cr.join(','));
        if(p.status==='void'&&p.creditOpen===true&&cr.length)V('I2 credit '+id+' still open but on a paid payslip');
        if(cr.length&&!(p.status==='void'&&p.voidedFrom==='billed'))V('I2 credit '+id+' is on a paid payslip but was not voided from billed');
      });
      // per employee: I3 and I4 over the paid payslips
      emps.forEach(e=>{
        const ps=paidSlips.filter(id=>slips[id].employeeId===e).map(id=>({id,s:slips[id]})).sort((a,b)=>a.s.periodEnd<b.s.periodEnd?-1:(a.s.periodEnd>b.s.periodEnd?1:0));
        if(!ps.length)return;
        let items=0,off=0,taken=0,credits=0,refund=0,billedFinal=0,appliedCredit=0;
        ps.forEach((q,i)=>{
          const d=q.s,pp=d.deductionDetail.purchases;
          if(!Array.isArray(d.purchaseIds)||!pp||pp.itemsTotal===undefined){V('I3 paid payslip '+q.id+' was made without purchases');return;}
          items+=pp.itemsTotal;off+=pp.creditsOffset;taken+=d.purchasingDeduction;credits+=pp.creditsTotal;refund+=(d.purchaseRefund||0);
          // I4 money of the slip
          [d.grossSalary,d.totalDeductions,d.netPayable,d.purchasingDeduction,pp.itemsTotal,pp.creditsTotal,pp.creditsOffset,pp.refund,pp.due,pp.short].forEach(v=>{if(!Number.isInteger(v)||v<0)V('I4 '+q.id+' has a non-whole or negative figure');});
          if(d.totalDeductions>d.grossSalary)V('I4 '+q.id+' deducts more than the gross');
          if(d.netPayable!==d.grossSalary-d.totalDeductions+(d.purchaseRefund||0))V('I4 '+q.id+' net != gross - total + refund');
          if(d.totalDeductions!==d.advanceDeduction+d.loanDeduction+d.purchasingDeduction+d.otherDeductions)V('I4 '+q.id+' total != sum');
          if(pp.due!==pp.itemsTotal+pp.carriedIn-pp.creditsOffset)V('I4 '+q.id+' due != items + carried - offset');
          if(d.purchasingDeduction!==pp.due-pp.short)V('I4 '+q.id+' taken != due - short');
          if((pp.refund||0)!==pp.creditsTotal-pp.creditsOffset)V('I3 '+q.id+' refund != credits - offset');
          if((d.purchaseRefund||0)!==pp.refund)V('I3 '+q.id+' purchaseRefund != detail refund');
          // the carry chain: this payslip carried what the previous paid payslip (by period end) left short
          const prev=i?ps[i-1].s.deductionDetail.purchases.short:0;
          if(pp.carriedIn!==prev)V('I3 '+q.id+' carried in '+pp.carriedIn+' but the previous paid payslip left '+prev);
          pp.items.forEach(it=>{billedFinal+=it.finalPrice;});
          pp.credits.forEach(c=>{appliedCredit+=c.amount;});
        });
        const lastShort=ps[ps.length-1].s.deductionDetail.purchases.short;
        if(items-off!==taken+lastShort)V('I3 '+e+': sum items '+items+' - offsets '+off+' != taken '+taken+' + last short '+lastShort);
        if(refund!==credits-off)V('I3 '+e+': refunds '+refund+' != credits '+credits+' - offsets '+off);
        // the amounts on the paid payslips equal what the purchase documents say they billed / applied
        let docBilled=0,docCredit=0;
        Object.keys(purs).forEach(id=>{const p=purs[id];if(p.employeeId!==e)return;
          if(p.status==='billed'||(p.status==='void'&&p.billedOnPayslip&&p.voidedFrom==='billed'))docBilled+=p.finalPrice;
          if(p.status==='void'&&p.creditOpen===false&&p.voidedFrom==='billed'&&p.creditSlipId)docCredit+=p.creditAmount;});
        if(items!==billedFinal)V('I3 '+e+': sum itemsTotal '+items+' != sum of the items listed '+billedFinal);
        if(items!==docBilled)V('I3 '+e+': sum itemsTotal '+items+' != finalPrice of the purchases billed on these payslips '+docBilled);
        if(credits!==docCredit)V('I3 '+e+': sum creditsTotal '+credits+' != creditAmount of the credits applied '+docCredit);
        if(items>0)stats.withPurchases++;
        if(credits>0)stats.withCredits++;
        if(refund>0)stats.withRefund++;
        if(ps.some(q=>q.s.deductionDetail.purchases.short>0))stats.short++;
      });
      // I6 determinism: the same slip computed twice is identical
      if(w%50===0){
        const emp=spec.employees[0],per=W.F._payPeriodOf(emp.payCycle,STARTS[emp.payCycle][2]);
        const mkc=()=>W.F.pcoreComputeSlip(emp,null,W.F.pcorePolicy(POLW),per,{},{today:TODAY,deductionPolicy:W.F.ppolPolicy(spec.policy),carryIn:{loan:0,purchases:123},
          purchases:{items:[ITEM(PUR('EP-D1','e1','2026-11-03',3000,1,15))],credits:[{id:'EP-D2',articleName:'x',amount:50}]}});
        if(J(mkc())!==J(mkc()))V('I6 not deterministic');
      }
    }
    s.eq('no invariant violated across '+stats.worlds+' worlds ('+stats.ops+' operations, '+stats.paid+' payslips paid)'+(stats.viol.length?': '+stats.viol.slice(0,6).join(' || '):''),stats.viol.length,0);
    s.ok('the worlds covered what they should: purchases billed ('+stats.withPurchases+'), credits applied ('+stats.withCredits+'), refunds paid ('+stats.withRefund+'), short pays ('+stats.short+'), two open payslips itemising ('+stats.twoOpen+')',
      stats.worlds===WORLDS&&stats.withPurchases>=WORLDS*0.1&&stats.withCredits>=WORLDS*0.004&&stats.withRefund>=WORLDS*0.004&&stats.short>=WORLDS*0.04&&stats.twoOpen>=WORLDS*0.2);
    s.ok('refusals happened and were all of the expected kinds: '+J(stats.codes),Object.keys(stats.codes).length>=3);
  }catch(e){s.ok('fuzz section ran: '+e.message,false);console.log(e.stack);}

  // ═════════════════════ 6. EXPORTS, PDF, SCREEN ═════════════════════
  s.section('the salary exports: a "Purchase refund" column only when a payslip in the sheet has one');
  try{
    const run=(rows)=>{
      const aoa=[];
      const X=mkW({ext:'none',globals:{XLSX:{utils:{aoa_to_sheet:d=>{aoa.push(d);return{};},book_new:()=>({}),book_append_sheet:()=>{}},writeFile:()=>{}}}});
      X.run('_payrollComputed=null');
      X.F._payrollComputed={rows,totals:{basic:0,gross:0,advance:0,loan:0,other:0,deductions:0,net:rows.reduce((a,r)=>a+r.netPayable,0)},monthKey:'2026-12',period:X.F._payPeriodOf('monthly','2026-12-01'),cycle:'monthly'};
      X.F.window.exportPayrollExcel();
      return aoa[0];
    };
    const R=(n,x)=>Object.assign({employeeName:n,designation:'T',department:'D',paygrade:'P1',basicSalary:26000,workingDays:26,presentDays:26,lateDays:0,lateAbsentEquivalent:0,effectiveAbsentDays:0,dailyRate:1000,
      absentDeduction:0,grossSalary:26000,advanceDeduction:0,loanDeduction:0,otherDeductions:0,purchasingDeduction:0,totalDeductions:0,netPayable:26000},x||{});
    const plain=run([R('Employee A'),R('Employee B')]);
    s.eq('no refund anywhere: the header is exactly the old 19 columns and ends in Net Salary',[plain[2].length,plain[2][plain[2].length-1],plain[2].indexOf('Purchase refund')].join(),'19,Net Salary,-1');
    const withR=run([R('Employee A'),R('Employee B',{purchaseRefund:1500,netPayable:27500})]);
    s.eq('one payslip with a refund: a Purchase refund column before Net Salary',[withR[2].length,withR[2][18],withR[2][19]].join(),'20,Purchase refund,Net Salary');
    s.eq('its row says 1500 before the net 27500 and the other row says 0',J([withR[4].slice(18),withR[3].slice(18)]),J([[1500,27500],[0,26000]]));
    s.eq('the total row carries the refund total 1500 and the net 53500',J(withR[withR.length-1].slice(18)),J([1500,53500]));
  }catch(e){s.ok('export section ran: '+e.message,false);console.log(e.stack);}

  s.section('the payslip PDF: a PURCHASES block only for a payslip made with purchases; every other payslip is drawn as before');
  try{
    // the same fake jsPDF recorder the other payslip print tests use
    const FAKE=`__docs=[];
FakePDF=function(opts){
  let W=595.28,H=841.89,size=16,page=1,pages=1;
  const calls=[];const texts=[];
  const rec=(n,a)=>{calls.push(n+'|'+JSON.stringify(a));};
  const d={calls,texts,internal:{pageSize:{getWidth:()=>W,getHeight:()=>H}}};
  d.setFontSize=s=>{size=s;rec('setFontSize',[s]);return d;};
  d.addPage=function(){pages++;page=pages;rec('addPage',[...arguments]);return d;};
  d.setPage=p=>{page=p;rec('setPage',[p]);return d;};
  d.getNumberOfPages=()=>pages;
  d.getTextWidth=t=>String(t).length*size*0.5;
  d.splitTextToSize=(t,w)=>[String(t)];
  d.text=function(t,x,y,o){rec('text',[...arguments]);(Array.isArray(t)?t:[t]).forEach(s=>texts.push({t:String(s),x,y,size,page,align:o&&o.align||null}));return d;};
  d.output=()=>({size:4096,fake:true});
  d.save=()=>{};
  d.getFontList=()=>({});
  const p=new Proxy(d,{get(tg,k){
    if(k in tg)return tg[k];
    if(typeof k!=='string'||k==='then'||k.slice(0,2)==='__')return undefined;
    return function(){rec(k,[...arguments]);return p;};
  }});
  __docs.push(d);
  return p;
};
window.jspdf={jsPDF:function(o){return new FakePDF(o);}};
window.open=u=>{if(u)return null;return {closed:false,location:null,document:{open(){},write(){},close(){}},close(){this.closed=true;}};};`;
    const e=harness.loadApp({files:[PE],currentPage:'dashboard',globals:{console:silent,URL:{createObjectURL(){throw new TypeError('x');},revokeObjectURL(){}}}});
    e.run(FAKE);
    const printSlip=async data=>{
      const n=e.run('__docs.length');
      await e.run('window.printDocument('+J({type:'payslip',filename:'t.pdf',deliver:'blob',data})+')');
      const d=e.run('__docs['+n+']');
      return{calls:d.calls.slice(),texts:d.texts.slice(),pages:e.run('__docs['+n+'].getNumberOfPages()')};
    };
    const COMMON={employeeId:'EMP-A1',employeeName:'Employee A',department:'Dept X',designation:'Role Y',paygrade:'G2',issuedDate:'01/12/2026',issuedBy:'Admin A',
      monthLabel:'1-15 Dec 2026',basicSalary:13000,grossSalary:13000,netPayable:10150,earnings:[['Basic Salary (15-day pay)',13000]],deductions:[['Purchases',2850]],status:'paid',paidOn:'2026-12-17',paidBy:'Owner One'};
    const base=await printSlip(COMMON);
    const sha=c=>crypto.createHash('sha256').update(c.join('\n')).digest('hex').slice(0,16);
    s.ok('a payslip without data.purchases draws no PURCHASES block',!base.texts.some(t=>t.t==='PURCHASES'));
    const PUR_DATA={items:[{date:'2026-12-03',articleName:'Tee · Black · M',qty:1,discountPct:15,finalPrice:2550},{date:'2026-12-10',articleName:'Cap',qty:2,discountPct:10,finalPrice:1800}],more:0,itemsTotal:4350,
      credits:[{articleName:'Hoodie',amount:1500}],creditsTotal:1500,refund:0,carriedIn:0,short:0};
    const withP=await printSlip(Object.assign({},COMMON,{purchases:PUR_DATA}));
    const tx=withP.texts.map(t=>t.t);
    s.ok('the block is there, with each purchase, its discount and its pay',tx.indexOf('PURCHASES')>=0&&tx.some(t=>/Tee · Black · M/.test(t)&&/15% off/.test(t))&&tx.indexOf('PKR 2,550')>=0&&tx.some(t=>/Cap/.test(t)&&/x2/.test(t))&&tx.indexOf('PKR 1,800')>=0);
    s.ok('the credit is a line',tx.some(t=>/Credit for a voided purchase: Hoodie/.test(t))&&tx.indexOf('- PKR 1,500')>=0);
    s.eq('still one page',withP.pages,1);
    const nPurIdx=withP.texts.findIndex(t=>t.t==='PURCHASES'),nAtt=withP.texts.findIndex(t=>t.t==='ATTENDANCE SUMMARY');
    s.ok('the block sits between the deductions table and the attendance block',nPurIdx>0&&nAtt>nPurIdx);
    // the full block: 8 items + more + carried + 4 credits + short + refund
    const big={items:[],more:5,itemsTotal:99999,credits:[],moreCredits:2,creditsTotal:9000,refund:1200,carriedIn:700,short:300};
    for(let i=0;i<8;i++)big.items.push({date:'2026-12-0'+(i+1),articleName:'Article '+i,qty:1,discountPct:0,finalPrice:100+i});
    for(let i=0;i<4;i++)big.credits.push({articleName:'Credit '+i,amount:50+i});
    const bg=await printSlip(Object.assign({},COMMON,{purchases:big}));
    const bt=bg.texts.map(t=>t.t);
    s.ok('8 items, "+ 5 more (see the app)", carried in, 4 credits, "+ 2 more credits", not taken and the refund line are all drawn',bt.filter(t=>/^2026-12-0\d · Article/.test(t)).length===8&&bt.indexOf('+ 5 more (see the app)')>=0&&bt.indexOf('Carried in from the last payslip')>=0
      &&bt.filter(t=>/^Credit for a voided purchase: Credit/.test(t)).length===4&&bt.indexOf('+ 2 more credits (see the app)')>=0&&bt.some(t=>/Not taken this time/.test(t))&&bt.indexOf('Refund paid with this payslip')>=0&&bt.indexOf('+ PKR 1,200')>=0);
    s.eq('the full block never loses a line even if the footer moves: the net band is on page 1 and the last text exists',bg.texts.filter(t=>t.t==='NET PAYABLE')[0].page,1);
    // hostile input: Urdu-script, markup, non-strings and junk never reach doc.text as Urdu / never throw
    const hostile=await printSlip(Object.assign({},COMMON,{purchases:{items:[{date:'x',articleName:'گیٹ پاس',qty:'a',discountPct:-5,finalPrice:'12'},null,'str'],credits:[{articleName:{a:1},amount:'5'}],more:'z',refund:'q'}}));
    s.ok('Urdu-script names are dropped to a plain word, junk figures are 0, nothing threw',!hostile.texts.some(t=>/[؀-ۿ]/.test(t.t)));
    const wtext='3 more purchases wait for the next payslip (one payslip bills at most 18 lines).';
    const wp=await printSlip(Object.assign({},COMMON,{purchases:Object.assign({},PUR_DATA,{waitingText:wtext})}));
    s.ok('F2: the "N more purchases wait for the next payslip" line is drawn in the block',wp.texts.some(t=>/3 more purchases wait for the next payslip/.test(t.t)));
    s.ok('and without waitingText it is not',!withP.texts.some(t=>/wait for the next payslip/.test(t.t)));
    s.ok('a Urdu-script waitingText is dropped (never handed to doc.text)',!(await printSlip(Object.assign({},COMMON,{purchases:Object.assign({},PUR_DATA,{waitingText:'گیٹ پاس'})}))).texts.some(t=>/[؀-ۿ]/.test(t.t)));
    s.ok('purchases that is not an object (a string, an array) draws nothing',!(await printSlip(Object.assign({},COMMON,{purchases:'x'}))).texts.some(t=>t.t==='PURCHASES')&&!(await printSlip(Object.assign({},COMMON,{purchases:[1]}))).texts.some(t=>t.t==='PURCHASES'));
    s.ok('an empty purchases object (no lines at all) draws nothing',!(await printSlip(Object.assign({},COMMON,{purchases:{items:[],credits:[]}}))).texts.some(t=>t.t==='PURCHASES'));
    s.eq('the golden: data without the key draws the same call sequence as data with an empty purchases object',sha(base.calls),sha((await printSlip(Object.assign({},COMMON,{purchases:{items:[],credits:[]}}))).calls));
  }catch(e){s.ok('print section ran: '+e.message,false);console.log(e.stack);}

  s.section('the PDF data (downloadPayslipPDF): purchases lines for a payslip made with them, the old label for the rest');
  try{
    const e=EMP({payCycle:'fortnightly'});
    const x=mkW({ext:'double',employees:[e],purchases:[PUR('EP-20261201-00000001','e1','2026-12-03',3000,1,15),PUR('EP-20261201-00000002','e1','2026-12-04',1000,1,0),
      PUR('EP-20261201-00000009','e1','2026-11-10',9000,1,0,{status:'void',voidedFrom:'billed',creditOpen:true,creditAmount:9000,billedOnPayslip:'s0'})],
      globals:{__usePrintEngine:true}});
    let got=null;
    x.F.window.__usePrintEngine=true;x.F.window.jspdf={jsPDF:function(){}};
    x.F.window.printDocument=spec=>{got=spec;return Promise.resolve();};
    const sv=await x.save('e1','2026-12-01',{},{approve:true});
    // items 2550 + 1000 = 3550, credit 9000 -> offset 3550, refund 5450; net = 13000 - 0 + 5450
    s.eq('(hand) the payslip: due 0, refund 5450, net 18450',[sv.slip.purchasingDeduction,sv.slip.purchaseRefund,sv.slip.netPayable].join(),'0,5450,18450');
    x.F.window.downloadPayslipPDF(sv.id,'e1');
    const d=got&&got.data;
    s.ok('the data carries purchases: 2 items, the credit, refund 5450, itemsTotal 3550',d&&d.purchases&&d.purchases.items.length===2&&d.purchases.credits.length===1&&d.purchases.refund===5450&&d.purchases.itemsTotal===3550,J(d&&d.purchases));
    s.eq('no grade key in any item (the grade is never printed)',J(d.purchases.items.map(i=>Object.keys(i).indexOf('grade'))),'[-1,-1]');
    s.eq('the net the engine prints includes the refund',d.netPayable,18450);
    // F2: a payslip that had lines left over hands the engine the plain sentence
    const w19=[];for(let i=0;i<20;i++)w19.push(PUR(EID(4000+i),'e1','2026-12-0'+(1+Math.floor(i/5)),100+i,1,0));
    const xw=mkW({ext:'double',employees:[EMP({payCycle:'fortnightly',basicSalary:260000})],purchases:w19});
    let gotw=null;xw.F.window.__usePrintEngine=true;xw.F.window.jspdf={jsPDF:function(){}};xw.F.window.printDocument=spec=>{gotw=spec;return Promise.resolve();};
    const sw=await xw.save('e1','2026-12-01',{},{approve:true});
    xw.F.window.downloadPayslipPDF(sw.id,'e1');
    s.eq('F2: 20 purchases: the print data says 2 more purchases wait',gotw&&gotw.data&&gotw.data.purchases&&gotw.data.purchases.waitingText,'2 more purchases wait for the next payslip (one payslip bills at most 18 lines).');
    // a payslip with taken purchases says "Purchases" in the deductions (not the retired flat label)
    const y=mkW({ext:'double',employees:[e],purchases:[PUR('EP-20261201-00000001','e1','2026-12-03',3000,1,15)]});
    let got2=null;y.F.window.__usePrintEngine=true;y.F.window.jspdf={jsPDF:function(){}};y.F.window.printDocument=spec=>{got2=spec;return Promise.resolve();};
    const sy=await y.save('e1','2026-12-01',{},{approve:true});
    y.F.window.downloadPayslipPDF(sy.id,'e1');
    s.ok('the deductions line is labelled Purchases with 2550',got2.data.deductions.some(l=>l[0]==='Purchases'&&l[1]===2550)&&!got2.data.deductions.some(l=>/Purchasing \(flat\)/.test(l[0])));
    // a Phase C payslip (no itemsTotal) keeps the old label and no purchases key
    const z=mkW({noPbuy:true,ext:'none',employees:[EMP({payCycle:'fortnightly',purchasingDeduction:0})]});
    let got3=null;z.F.window.__usePrintEngine=true;z.F.window.jspdf={jsPDF:function(){}};z.F.window.printDocument=spec=>{got3=spec;return Promise.resolve();};
    const sz=await z.save('e1','2026-12-01',{other:100,otherNote:'x'},{approve:true});
    z.F.window.downloadPayslipPDF(sz.id,'e1');
    s.ok('a payslip made without purchases: no purchases key in the print data',got3&&got3.data&&got3.data.purchases===undefined);
  }catch(e){s.ok('pdf-data section ran: '+e.message,false);console.log(e.stack);}

  s.section('the payslip screen: the purchases are read from the server, listed, and approved on what was shown');
  try{
    const e=EMP({payCycle:'fortnightly'});
    const x=mkW({ext:'double',dom:true,employees:[e],purchases:[PUR('EP-20261201-00000001','e1','2026-12-03',3000,1,15),PUR('EP-20261201-00000002','e1','2026-12-10',2000,2,10),
      PUR('EP-20261201-00000009','e1','2026-11-10',1500,1,0,{status:'void',voidedFrom:'billed',creditOpen:true,creditAmount:1500,billedOnPayslip:'s0'})]});
    const dom=x.dom;
    const text=id=>{const n=dom.find(id);return n?n.textContent:null;};
    const opened=await x.F.pslipOpen({employeeId:'e1',periodStart:'2026-12-01'});await settle();
    s.ok('the screen opened',opened!==false);
    s.eq('the purchases collection was read once for the preview',x.flag.purReads,1);
    // EP-20261201-00000002: 2000 x2 = 4000 - (4000*10+50)/100 = 400 -> 3600. EP-20261201-00000001 2550. items 6150, credit 1500, due 4650, net 13000 - 4650 = 8350
    s.ok('the first purchase row reads date, article, quantity x price, discount and the pay',/2026-12-03/.test(text('ps-pur-item-0')||'')&&/1 ×/.test(text('ps-pur-item-0')||'')&&/15% off/.test(text('ps-pur-item-0')||'')&&/2,550/.test(text('ps-pur-item-0')||''),text('ps-pur-item-0'));
    s.ok('the second reads quantity 2, 10% off (- 400) and 3,600',/2 ×/.test(text('ps-pur-item-1')||'')&&/10% off \(− PKR 400\)/.test(text('ps-pur-item-1')||'')&&/3,600/.test(text('ps-pur-item-1')||''),text('ps-pur-item-1'));
    s.ok('the credit row reads "Credit for a voided purchase" and - 1,500',/Credit for a voided purchase/.test(text('ps-pur-credit-0')||'')&&/1,500/.test(text('ps-pur-credit-0')||''));
    s.ok('the old "arrive with the purchases module" note is gone',!/arrive with the purchases module/.test(x.dom.find('hrm-modal-back').textContent));
    s.ok('the net on the screen is 8,350',/8,350/.test(text('ps-net')||''),text('ps-net'));
    // approve through the screen (the real writer): approved on what it showed
    const btn=dom.all(dom.find('hrm-modal-back'),n=>n.getAttribute&&n.getAttribute('data-act')==='approve')[0];
    dom.click(btn);await settle(60);
    const st=x.db.get('payslips/fortnightly_2026-12-01_e1');
    s.eq('approved through the screen with the same figures',[st&&st.status,st&&st.netPayable,st&&J(st.purchaseIds)].join('|'),'approved|8350|["EP-20261201-00000001","EP-20261201-00000002"]');
    // a purchase recorded while the screen was open: the approval is refused "changed" and the screen re-reads
    const y=mkW({ext:'double',dom:true,employees:[e],purchases:[PUR('EP-20261201-00000001','e1','2026-12-03',3000,1,15)]});
    await y.F.pslipOpen({employeeId:'e1',periodStart:'2026-12-01'});await settle();
    y.db.put('employee_purchases/EP-20261201-00000003',strip(PUR('EP-20261201-00000003','e1','2026-12-05',1000,1,0)));
    const ab=y.dom.all(y.dom.find('hrm-modal-back'),n=>n.getAttribute&&n.getAttribute('data-act')==='approve')[0];
    y.dom.click(ab);await settle(60);
    s.eq('recorded behind the screen\'s back: refused, nothing stored',y.db.get('payslips/fortnightly_2026-12-01_e1')===undefined,true);
    s.ok('the screen says why and shows the new purchase after re-reading',/changed/i.test(y.dom.find('hrm-modal-back').textContent)&&!!y.dom.find('ps-pur-item-1'));
    // a refund shows in the purchases list and in the net
    const z=mkW({ext:'double',dom:true,employees:[EMP({payCycle:'fortnightly',basicSalary:6000})],purchases:[PUR('EP-20261201-00000009','e1','2026-11-10',2000,1,0,{status:'void',voidedFrom:'billed',creditOpen:true,creditAmount:2000,billedOnPayslip:'s0'})]});
    await z.F.pslipOpen({employeeId:'e1',periodStart:'2026-12-01'});await settle();
    s.ok('a refund: "Refund paid with this payslip" and a net line "Purchase refund"',/2,000/.test(z.dom.find('ps-pur-refund')?z.dom.find('ps-pur-refund').textContent:'')&&/2,000/.test(z.dom.find('ps-net-refund')?z.dom.find('ps-net-refund').textContent:''));
    // F2: more lines than one payslip can bill: the preview itemises 18, says plainly that the rest wait, and saves
    const lots=[];for(let i=0;i<20;i++)lots.push(PUR(EID(5000+i),'e1','2026-12-0'+(1+Math.floor(i/5)),100+i,1,0));
    const w=mkW({ext:'double',dom:true,employees:[EMP({payCycle:'fortnightly',basicSalary:260000})],purchases:lots});
    await w.F.pslipOpen({employeeId:'e1',periodStart:'2026-12-01'});await settle();
    const wn=w.dom.find('ps-pur-waiting');
    s.ok('F2: the screen says "2 more purchases wait for the next payslip"',!!wn&&/2 more purchases wait for the next payslip/.test(wn.textContent),wn&&wn.textContent);
    s.ok('F2: 18 purchase rows and no row 19 (index 18)',!!w.dom.find('ps-pur-item-17')&&!w.dom.find('ps-pur-item-18'));
    s.ok('F2: no refusal alert (the old "too many" message is gone)',!w.dom.find('ps-pur-note'));
    s.ok('F2: nothing waits on the earlier screens (no waiting note)',!x.dom.find('ps-pur-waiting'));
    // an unreadable collection: said on the screen
    const u=mkW({ext:'double',dom:true,employees:[e],purchases:[PUR('EP-20261201-00000001','e1','2026-12-03',3000,1,15)]});
    u.flag.purThrow=true;
    await u.F.pslipOpen({employeeId:'e1',periodStart:'2026-12-01'});await settle();
    s.ok('purchases unreadable: a warning on the screen names the problem',!!u.dom.find('ps-pur-error')&&/could not be read/i.test(u.dom.find('ps-pur-error').textContent));
    // hostile article names are text
    const h=mkW({ext:'double',dom:true,employees:[e],purchases:[PUR('EP-20261201-00000001','e1','2026-12-03',3000,1,15,{articleName:'<img src=x onerror=alert(1)>'})]});
    await h.F.pslipOpen({employeeId:'e1',periodStart:'2026-12-01'});await settle();
    const hh=domkit.toHtml(h.dom.find('hrm-modal-back'));
    s.ok('an article name with markup appears as escaped text',hh.indexOf('<img src=x')<0&&/&lt;img/.test(hh));
  }catch(e){s.ok('screen section ran: '+e.message,false);console.log(e.stack);}

  s.section('the files stay plain classic scripts with unique names');
  try{
    const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
    const core=src('js/payroll-core.js'),ind=src('js/payroll-individual.js'),scr=src('js/payslip-screen.js'),hrm=src('js/hrm.js');
    s.ok('no import / export in the files this change touched',![core,ind,scr,hrm].some(t=>/^\s*(import|export)\s/m.test(t)));
    s.ok('payroll-core never reads the purchases module at load time (only inside a function)',!/^[^\/\n]*\bpbuy\w+\(/m.test(core.split('function _pcorePurIn')[0]));
    s.ok('payroll-individual never writes an employee purchase itself (billing is the registry\'s)',!/employee_purchases[^\n]*(tx\.(set|update|delete)|updateDoc|setDoc|deleteDoc)/.test(ind)&&!/(tx\.(set|update|delete)|updateDoc|setDoc|deleteDoc)[^\n]*employee_purchases/.test(ind));
    s.ok('payslip-screen writes nothing to the database',!/\b(setDoc|updateDoc|deleteDoc|addDoc|runTransaction|writeBatch)\s*\(/.test(scr));
    s.ok('PAY_TX_EXT / payTxRegister are declared once, in hrm.js only',(hrm.match(/const PAY_TX_EXT=/g)||[]).length===1&&!/const PAY_TX_EXT|function payTxRegister/.test(core+ind+scr));
  }catch(e){s.ok('shape section ran: '+e.message,false);}

  return s;
};
