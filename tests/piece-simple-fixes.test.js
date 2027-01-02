/* Groovy Operations — SIMPLE PIECE PAY, review fixes (PR after #351). Drives the REAL js/hrm.js, js/payroll-core.js, js/payroll-individual.js, js/payslip-screen.js,
   js/print-engine.js, js/hrm-exit.js over the in-memory Firestore of tests/hrm-fake-db.js (optimistic transactions like the SDK's). All people, ids and amounts are
   FAKE (this repo is public). Clock: Thursday 2026-12-17, 13:00 in Pakistan. Items: A1 final settlement, A2 names on the print, A3 every line on the print, A4 "Paid by
   piece" instead of an estimate, A6 a PKR 0 payslip needs a reason, B1 warnings, B2 price with 4 decimals, B4 pay type switched while a draft exists. */
'use strict';
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const {loadApp,suite}=require('./harness');
const {makeDb,makeRtdb,fixedDate,hrmAllow,clone}=require('./hrm-fake-db');
const domkit=require('./ph-dom');
const J=JSON.stringify;

const ROOT=path.join(__dirname,'..');
const BASE=process.env.PSF_BASE||ROOT;        // PSF_BASE = a checkout of the code BEFORE the fixes: this file must then fail (the failing-first proof)
const src=f=>path.join(BASE,f);
const HX=require(src('js/hrm-exit.js'));
const NOW=Date.UTC(2026,11,17,8,0,0);        // Thu 2026-12-17 08:00 UTC = 13:00 PKT
const TODAY='2026-12-17';
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const USERS=[{u:'afnan',name:'Owner One',role:'owner'},{u:'ammar',name:'Owner Two',role:'owner'},{u:'mustafa',name:'Manager One',role:'manager'}];
const POLM={workingDaysPerMonth:26,payrollStartDate:'2026-11-01'};
const NOV='2026-11-01';
const EMP=x=>Object.assign({_id:'e1',id:'e1',name:'Employee A',designation:'Cutter',department:'Cutting',paygrade:'P2',basicSalary:0,status:'active',k40UserId:'',
  payType:'piecesimple',payCycle:'monthly',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0,joinDate:'2025-01-01'},x||{});
const FIXED=x=>EMP(Object.assign({payType:'fixed',basicSalary:26000},x||{}));
const L=(variant,qty,price)=>({variant,qty,price});
const tick=()=>new Promise(r=>setImmediate(r));
const settle=async n=>{for(let i=0;i<(n||30);i++)await tick();};
const strip=x=>{const c=clone(x);delete c._id;delete c.id;return c;};
const silent={log(){},warn(){},error(){},info(){}};

function mkW(o){
  o=o||{};
  let x;
  const allow=hrmAllow(()=>x.F.session.u);
  const db=o.db||makeDb({},{allow});
  const rt=makeRtdb({},{});
  const globals=Object.assign({},db.api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{Date:fixedDate(NOW),console:silent,
    hrmPolicies:Object.assign({},POLM,{deductionCapOn:false},o.policy||{}),allEmployees:[],allPayrollRuns:[],allPayslips:[],allLoans:[],allAdvances:[],allIncrementLogs:[],USER_DEFS:USERS,
    monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,_payrollComputed:null,_payslipViewingId:null,hrmS4DataLoaded:true,_loanFilter:'all',_advTab:'all',
    _icon:()=>'',auth:{currentUser:null},confirm:()=>{throw new Error('no native dialog');},prompt:()=>{throw new Error('no native dialog');}},o.globals||{});
  const app=loadApp({files:[],session:o.session||OWNER,currentPage:'hrm-payroll',globals});
  const load=(f)=>vm.runInContext(fs.readFileSync(src(f),'utf8'),app.ctx,{filename:path.basename(f)});
  load('js/hrm.js');
  app.ctx._payCheckGate=()=>null;
  ['js/payroll-core.js','js/payroll-individual.js','js/payslip-screen.js','js/payroll-policy.js','js/purchases-core.js'].forEach(load);
  const F=app.ctx;
  const dom=o.dom?domkit.install(F):null;
  x={app,F,db,dom,run:c=>app.run(c),
    seed(spec){
      db.docs.clear();
      F.allEmployees.length=0;F.allPayslips.length=0;F.allLoans.length=0;
      (spec.employees||[]).forEach(e=>{db.put('employees/'+e._id,strip(e));F.allEmployees.push(clone(e));});
      (spec.slips||[]).forEach(sl=>{db.put('payslips/'+(sl._id||sl.id),strip(sl));F.allPayslips.push(Object.assign({},clone(sl),{_id:sl._id||sl.id}));});
      x.run('_pindBusy.clear()');
    },
    reload(){
      F.allEmployees.length=0;F.allPayslips.length=0;
      db.ids('employees').forEach(id=>F.allEmployees.push(Object.assign({_id:id},db.get('employees/'+id))));
      db.ids('payslips').forEach(id=>F.allPayslips.push(Object.assign({_id:id},db.get('payslips/'+id))));
    },
    slip:id=>db.get('payslips/'+id),
    setEmp:(id,patch)=>{db.put('employees/'+id,Object.assign({},db.get('employees/'+id),patch));},
    save:(e,start,input,opts)=>F.pindSaveSlip(e,start,input||{},opts||{}),
    pay:id=>F.pindMarkPaid(id,{paidOn:TODAY,handedOverBy:'Cashier One'})
  };
  if(!o.db)x.seed(o);
  return x;
}
const ID='monthly_'+NOV+'_e1';

/* A recording PDF document with a believable text width (4.6pt a character): the payslip renderer is driven over it and every text call is kept with its page. */
function mkDoc(){
  const calls=[];let page=1;
  const base={calls,__groovyY:0,getTextWidth:t=>String(t).length*4.6,getStringUnitWidth:t=>String(t).length*0.5,
    addPage(){page++;calls.push({k:'addPage',page});return proxy;},
    text(t,x,y){calls.push({k:'text',t:Array.isArray(t)?t.join(' '):String(t),x,y,page});return proxy;},
    internal:{pageSize:{getWidth:()=>595,getHeight:()=>842}},splitTextToSize:(t,w)=>[String(t)]};
  const proxy=new Proxy(base,{get(t,k){if(k in t)return t[k];return()=>proxy;},set(t,k,v){t[k]=v;return true;}});
  return{doc:proxy,calls,page:()=>page};
}
function renderPayslip(pe,data){
  const ctx={window:{},document:{},console:{log(){},warn(){},error(){}},navigator:{},setTimeout,clearTimeout,Promise,Date,Math,JSON,Object,Array,String,Number,RegExp,Error,Map,Set,Uint8Array,ArrayBuffer};
  ctx.window=ctx;vm.createContext(ctx);
  vm.runInContext(pe,ctx,{filename:'print-engine.js'});
  const fn=vm.runInContext('_renderPayslip',ctx);
  const d=mkDoc();fn(d.doc,data);return d;
}
const PDFDATA=(piece,over)=>Object.assign({employeeName:'Employee A',employeeId:'e1',designation:'Cutter',department:'Cutting',monthLabel:'November 2026',grossSalary:piece.gross,netPayable:piece.gross,
  issuedDate:'17/12/2026',issuedBy:'Owner One',piece,earnings:[['Basic Salary',0]],deductions:[]},over||{});

module.exports=async function(){
  const s=suite('piece-simple-fixes');
  const codes=r=>(r.problems||[]).map(p=>p.code).join('+');

  // ═════════════ B4: the pay type is switched while a draft exists ═════════════
  s.section('B4: a FIXED draft, then the person is switched to piecesimple (and back, and to the old piece type)');
  try{
    let w=mkW({employees:[FIXED()]});
    let r=await w.save('e1',NOV,{},{});
    s.ok('a fixed draft is saved (gross 26,000)',r.ok&&w.slip(ID).payType==='fixed'&&w.slip(ID).grossSalary===26000,r.message);
    w.setEmp('e1',{payType:'piecesimple'});w.reload();
    s.eq('the stored draft is KEPT as it was (still a fixed slip of 26,000): nothing rewrites it behind the owner',J([w.slip(ID).payType,w.slip(ID).grossSalary,w.slip(ID).status]),J(['fixed',26000,'draft']));
    r=await w.F.pindApprove(ID,{});
    s.eq('approving the stored fixed draft is refused as "stale" (never approved as 26,000 for a piece person)',J([r.ok,r.code]),J([false,'stale']));
    s.eq('...and nothing changed',w.slip(ID).status,'draft');
    r=await w.save('e1',NOV,{},{approve:true});
    s.eq('save + approve with no lines is refused (no lines = no pay, never 26,000)',J([r.ok,r.code]),J([false,'piecesimple-no-lines']));
    s.eq('the draft still stands untouched after that refusal',J([w.slip(ID).payType,w.slip(ID).status]),J(['fixed','draft']));
    r=await w.save('e1',NOV,{pieceSimpleLines:[L('A',10,'5')]},{});
    const d=w.slip(ID);
    s.eq('saving the lines REPLACES the draft with a piece-simple one: gross 50, basic 0, attendance "piece"',J([r.ok,d.payType,d.grossSalary,d.basicSalary,d.attendance.treatment]),J([true,'piecesimple',50,0,'piece']));
    s.eq('...and carries the lines, the gross and nothing of the old kind',J(Object.keys(d).filter(k=>/pieceSimple|zero/.test(k)).sort()),J(['pieceSimpleGross','pieceSimpleLines']));
    // back to fixed
    w.reload();
    w.setEmp('e1',{payType:'fixed',basicSalary:26000});w.reload();
    r=await w.F.pindApprove(ID,{});
    s.eq('the piecesimple draft of a person switched back to fixed cannot be approved as it stands ("stale")',J([r.ok,r.code]),J([false,'stale']));
    r=await w.save('e1',NOV,{pieceSimpleLines:[L('A',10,'5')]},{approve:true});
    const f=w.slip(ID);
    s.eq('save + approve recomputes it as a normal FIXED slip (the lines are ignored, no pieceSimple key stays)',J([r.ok,f.payType,f.grossSalary,f.status,Object.keys(f).filter(k=>/pieceSimple|zero/.test(k)).length]),J([true,'fixed',26000,'approved',0]));
  }catch(e){s.ok('section ran without throwing: '+e.message,false);}
  s.section('B4: a fixed draft of a person who becomes an OLD-style piece person cannot be approved as it stands');
  try{
    const w=mkW({employees:[FIXED({payCycle:'weekly'})],policy:{payrollStartDate:'2026-12-01'}});
    await w.save('e1','2026-12-07',{},{});
    const id=w.db.ids('payslips')[0];
    w.setEmp('e1',{payType:'piece',cutMasterAlias:'Master B'});w.reload();
    const r=await w.F.pindApprove(id,{});
    s.eq('approving the stored fixed draft is refused as "stale" (it used to be approved: 6,000 fixed pay for a piece person)',J([r.ok,r.code]),J([false,'stale']));
    s.eq('the draft is untouched',J([w.slip(id).payType,w.slip(id).status]),J(['fixed','draft']));
    // and the other way: an old piece draft of a person now fixed
    const w2=mkW({employees:[FIXED({payCycle:'weekly'})],policy:{payrollStartDate:'2026-12-01'}});
    await w2.save('e1','2026-12-07',{},{});
    const id2=w2.db.ids('payslips')[0];
    w2.db.put('payslips/'+id2,Object.assign({},w2.db.get('payslips/'+id2),{payType:'piece'}));w2.reload();
    const r2=await w2.F.pindApprove(id2,{});
    s.ok('an old-piece draft of a now-fixed person is not approved either (stale or refused, never approved)',!r2.ok,J(r2));
  }catch(e){s.ok('section ran without throwing: '+e.message,false);}
  s.section('B4: the screen says so when it opens a draft made for the other pay type');
  try{
    const w=mkW({employees:[FIXED()],dom:true});
    await w.save('e1',NOV,{},{});
    w.setEmp('e1',{payType:'piecesimple'});w.reload();
    await w.F.pslipOpen({employeeId:'e1',periodStart:NOV});await settle();
    const n=w.dom.find('ps-type-changed');
    s.ok('a note says the pay type changed and the figures are worked out again',!!n&&/pay type changed/.test(n.textContent),n&&n.textContent);
    s.ok('the boxes for the lines are there and the stored 26,000 is NOT shown as the piece pay',!!w.dom.find('pslip-sp-variant-0')&&!/26,000/.test((w.dom.find('ps-sp-gross')||{textContent:''}).textContent),(w.dom.find('ps-sp-gross')||{}).textContent);
    const w2=mkW({employees:[FIXED()],dom:true});
    await w2.save('e1',NOV,{},{});
    await w2.F.pslipOpen({employeeId:'e1',periodStart:NOV});await settle();
    s.ok('a draft of an unchanged person shows no such note',!w2.dom.find('ps-type-changed'));
  }catch(e){s.ok('section ran without throwing: '+e.message,false);}

  // ═════════════ A6: a payslip of PKR 0 needs a reason ═════════════
  s.section('A6: a piece payslip of PKR 0 is not approved (and so not paid) without a typed reason');
  try{
    const w=mkW({employees:[EMP()]});
    let r=await w.save('e1',NOV,{pieceSimpleLines:[L('Hoodie',0,'5')]},{});
    s.ok('a zero draft can be saved (nothing is decided by a draft)',r.ok&&w.slip(ID).grossSalary===0&&w.slip(ID).status==='draft',r.message);
    r=await w.save('e1',NOV,{pieceSimpleLines:[L('Hoodie',0,'5')]},{approve:true});
    s.eq('approving it with no reason is refused: "zero-pay-reason"',J([r.ok,r.code]),J([false,'zero-pay-reason']));
    s.eq('...and it stays a draft',w.slip(ID).status,'draft');
    r=await w.save('e1',NOV,{pieceSimpleLines:[L('Hoodie',0,'5')],zeroPayReason:'  '},{approve:true});
    s.eq('a blank reason does not count',r.code,'zero-pay-reason');
    r=await w.save('e1',NOV,{pieceSimpleLines:[L('Hoodie',0,'5')],zeroPayReason:'abc'},{approve:true});
    s.eq('a reason under 5 characters is a problem (nothing saved)',J([r.ok,r.code]),J([false,'piecesimple-zero-reason']));
    r=await w.F.pindApprove(ID,{});
    s.eq('approving the STORED zero draft (the other path) is refused too',J([r.ok,r.code]),J([false,'zero-pay-reason']));
    r=await w.save('e1',NOV,{pieceSimpleLines:[L('Hoodie',0,'5')],zeroPayReason:'  No pieces cut this month  '},{approve:true});
    const d=w.slip(ID);
    s.eq('with a reason it is approved and the reason is kept (trimmed) on the slip',J([r.ok,d.status,d.zeroPayReason]),J([true,'approved','No pieces cut this month']));
    const p=await w.pay(ID);
    s.ok('an approved zero slip with a reason can be paid as before',p.ok,p.message);
    // a normal slip: no reason asked, none kept
    const v=mkW({employees:[EMP()]});
    r=await v.save('e1',NOV,{pieceSimpleLines:[L('Hoodie',10,'5')],zeroPayReason:'typed by mistake'},{approve:true});
    s.eq('a slip with pay is approved with no reason, and a stray reason is NOT stored',J([r.ok,v.slip(ID).grossSalary,v.slip(ID).zeroPayReason]),J([true,50,undefined]));
    s.eq('a fixed person is not asked (behaviour unchanged)',J((await mkW({employees:[FIXED()]}).save('e1',NOV,{},{approve:true})).ok),'true');
    s.eq('pcoreSimpleNeedsZeroReason: only a simple slip of 0 with no reason',J([F0().pcoreSimpleNeedsZeroReason({payType:'piecesimple',grossSalary:0}),F0().pcoreSimpleNeedsZeroReason({payType:'piecesimple',grossSalary:0,zeroPayReason:'no work'}),F0().pcoreSimpleNeedsZeroReason({payType:'piecesimple',grossSalary:5}),F0().pcoreSimpleNeedsZeroReason({payType:'fixed',grossSalary:0})]),J([true,false,false,false]));
  }catch(e){s.ok('section ran without throwing: '+e.message,false);}
  s.section('A6: the payslip screen asks for the reason (Save draft stays possible, Approve is off until it is typed)');
  try{
    const w=mkW({employees:[EMP()],dom:true});
    await w.F.pslipOpen({employeeId:'e1',periodStart:NOV});await settle();
    const btn=act=>{const m=w.dom.find('hrm-modal-back');return w.dom.all(m,n=>n.getAttribute&&n.getAttribute('data-act')===act)[0];};
    const type=async(id,v)=>{const n=w.dom.find(id);if(!n)throw new Error('no field '+id);n.value=String(v);w.dom.dispatch(n,'input');await settle(3);};
    s.eq('with nothing typed the reason box is hidden',w.dom.find('pslip-sp-zero-box').style.display,'none');
    await type('pslip-sp-variant-0','Hoodie');await type('pslip-sp-qty-0','0');await type('pslip-sp-price-0','5');
    s.eq('a zero line shows the reason box',w.dom.find('pslip-sp-zero-box').style.display,'');
    s.ok('Approve is off and says why; Save draft is on',btn('approve').disabled===true&&/why nothing is paid/.test(btn('approve').title||'')&&btn('save').disabled!==true,btn('approve').title);
    await type('pslip-sp-zero-reason','Machine down all month');
    s.eq('with a reason Approve is on',btn('approve').disabled,false);
    w.dom.click(btn('approve'));await settle();
    s.eq('pressing it approves, with the reason stored',J([w.slip(ID).status,w.slip(ID).zeroPayReason]),J(['approved','Machine down all month']));
    await w.F.pslipOpen({employeeId:'e1',periodStart:NOV});await settle();
    const shown=w.dom.find('ps-sp-zero-shown');
    s.ok('the approved slip shows the reason',!!shown&&/Machine down all month/.test(shown.textContent),shown&&shown.textContent);
  }catch(e){s.ok('section ran without throwing: '+e.message,false);}

  // ═════════════ B1: warnings, never a block ═════════════
  s.section('B1: warnings for a repeated variant name and an unusually large line (they never stop a save)');
  try{
    const F=F0();
    const W=raw=>F.pcoreSimpleWarnings(F.pcoreSimplePieceLines(raw).lines);
    s.eq('no warning for two different variants',W([L('A',10,'5'),L('B',10,'5')]).length,0);
    s.eq('the same name twice warns once, on the second line',J(W([L('Hoodie',10,'5'),L('Hoodie',5,'5')]).map(q=>[q.code,q.line])),J([['dup',2]]));
    s.eq('case and spaces are ignored ("Hoodie XL" = " hoodie  xl")',J(W([L('Hoodie XL',1,'1'),L(' hoodie  xl',1,'1'),L('HOODIEXL',1,'1')]).map(q=>[q.code,q.line])),J([['dup',2],['dup',3]]));
    s.eq('blank names are never "the same"',W([L('',0,'5'),L('',0,'5')]).length,0);
    s.eq('100,000 pieces is not large, 100,001 is (PCORE_SIMPLE_WARN_QTY = 100000)',J([W([L('A',100000,'0.5')]).length,W([L('A',100001,'0.5')]).map(q=>q.code)]),J([0,['large']]));
    s.eq('a line of PKR 1,000,000 is not large, 1,000,001 is (PCORE_SIMPLE_WARN_AMOUNT = 1000000)',J([W([L('A',1000,'1000')]).length,W([L('A',1000,'1000.01')]).map(q=>q.code)]),J([0,['large']]));
    const w=mkW({employees:[EMP()]});
    const r=await w.save('e1',NOV,{pieceSimpleLines:[L('Hoodie',10,'5'),L('hoodie',100001,'0.01')]},{approve:true});
    s.eq('a slip with BOTH warnings is still saved and approved by the writer (10x5 + 100001x0.01 = 50 + 1000)',J([r.ok,w.slip(ID).grossSalary]),J([true,1050]));
    // the screen: warnings in the editor, and again on Approve
    const x=mkW({employees:[EMP()],dom:true});
    await x.F.pslipOpen({employeeId:'e1',periodStart:NOV});await settle();
    const type=async(id,v)=>{const n=x.dom.find(id);n.value=String(v);x.dom.dispatch(n,'input');await settle(3);};
    const btn=act=>{const m=x.dom.find('hrm-modal-back');return x.dom.all(m,n=>n.getAttribute&&n.getAttribute('data-act')===act)[0];};
    await type('pslip-sp-variant-0','Hoodie');await type('pslip-sp-qty-0','10');await type('pslip-sp-price-0','5');
    x.dom.click(x.dom.find('pslip-sp-add'));await settle();
    await type('pslip-sp-variant-1',' HOODIE ');await type('pslip-sp-qty-1','5');await type('pslip-sp-price-1','5');
    const wn=x.dom.find('ps-sp-warn-0');
    s.ok('the editor shows the repeated-name warning under the lines',!!wn&&/same name as variant 1/.test(wn.textContent),wn&&wn.textContent);
    s.ok('Save draft and Approve are both still on (a warning never blocks)',btn('save').disabled!==true&&btn('approve').disabled!==true);
    x.dom.click(btn('approve'));await settle();
    s.eq('the FIRST Approve press only asks again (nothing approved)',x.slip(ID),undefined);
    const say=x.dom.find('hrm-modal-back').textContent;
    s.ok('...and repeats the warning on the confirmation',/Check before approving/.test(say)&&/Press Approve again/.test(say));
    x.dom.click(btn('approve'));await settle();
    s.eq('the SECOND press approves (75 = 50 + 25)',J([x.slip(ID)&&x.slip(ID).status,x.slip(ID)&&x.slip(ID).grossSalary]),J(['approved',75]));
  }catch(e){s.ok('section ran without throwing: '+e.message,false);}

  // ═════════════ B2: price with up to 4 decimals ═════════════
  s.section('B2: a per-dozen rate can be typed as a per-piece price with 4 decimals (one rounding per line, no visible form change)');
  try{
    const F=F0();
    const a=F.pcoreSimplePieceLines([L('Hoodie',1200,'8.33')]),b=F.pcoreSimplePieceLines([L('Hoodie',1200,'8.3333')]);
    s.eq('(hand) 1,200 x 8.33 = 9,996: the old limit underpays 4',a.gross,9996);
    s.eq('(hand) 1,200 x 8.3333 = 9,999.96 -> 10,000 (100 a dozen is paid in full)',b.gross,10000);
    s.eq('a price with 3 or 4 decimals carries price4 (1/10000 rupee); pricePaisa is its rounded figure',J(b.lines[0]),J({variant:'Hoodie',qty:1200,pricePaisa:833,amount:10000,price4:83333}));
    s.eq('a price with at most 2 decimals is stored EXACTLY as before (no price4 key)',J(F.pcoreSimplePieceLines([L('A',3,'12.5')]).lines[0]),J({variant:'A',qty:3,pricePaisa:1250,amount:38}));
    s.eq('5 decimals is still refused',codes(F.pcoreSimplePieceLines([L('A',1,'1.23456')])),'piecesimple-price');
    s.eq('(hand) 3 decimals: 1000 x 0.125 = 125',F.pcoreSimplePieceLines([L('A',1000,'0.125')]).gross,125);
    s.eq('one rounding per line, half up: 1 x 0.0005 = 0.0005 -> 0; 1 x 0.5 -> 1; 3 x 0.1667 = 0.5001 -> 1',J([F.pcoreSimplePieceLines([L('A',1,'0.0005')]).gross,F.pcoreSimplePieceLines([L('A',1,'0.5')]).gross,F.pcoreSimplePieceLines([L('A',3,'0.1667')]).gross]),J([0,1,1]));
    s.eq('the largest line stays exact (1,000,000 x 999,999.9999 = 999,999,999,900 -> BigInt, no float noise)',F.pcoreSimplePieceLines([L('A',1000000,'999999.9999')]).gross,999999999900);
    s.eq('the price text reads back with 2 to 4 decimals',J([F.pcoreSimplePriceText({pricePaisa:1234}),F.pcoreSimplePriceText(b.lines[0]),F.pcoreSimplePriceText({price4:83330,pricePaisa:833}),F.pcoreSimplePriceText({price4:12500,pricePaisa:125})]),J(['12.34','8.3333','8.333','1.25']));
    s.eq('a stored 4-decimal line reads back to the same gross (the approve check)',F.pcoreSimplePieceLines(b.lines).gross,10000);
    s.eq('a stored line whose price4 disagrees with its pricePaisa is refused',codes(F.pcoreSimplePieceLines([{variant:'A',qty:1,pricePaisa:999,price4:83333}])),'piecesimple-price');
    // through the writer: save, approve (re-check of the stored lines), reload into the boxes
    const w=mkW({employees:[EMP()]});
    let r=await w.save('e1',NOV,{pieceSimpleLines:[L('Hoodie',1200,'8.3333')]},{approve:true});
    s.eq('saved and approved through the writer: gross 10,000 and the line keeps price4',J([r.ok,w.slip(ID).grossSalary,w.slip(ID).pieceSimpleLines[0].price4]),J([true,10000,83333]));
    const inp=F.runIn?null:null;
    const back=w.F._pslipInputOf(w.slip(ID));
    s.eq('the screen reloads the stored line into its box as "8.3333" (nothing lost)',back.pieceSimpleLines[0].price,'8.3333');
    const w2=mkW({employees:[EMP()]});
    await w2.save('e1',NOV,{pieceSimpleLines:[L('Hoodie',1200,'8.3333')]},{});
    r=await w2.F.pindApprove(ID,{});
    s.ok('approving the STORED draft re-checks the lines and passes',r.ok,r.message);
  }catch(e){s.ok('section ran without throwing: '+e.message,false);}

  // ═════════════ A2 / A3: the print ═════════════
  s.section('A2 + A3: the printed slip shows EVERY line with its FULL name; an Urdu name prints as "Variant N"; it flows onto a second page');
  try{
    const pe=fs.readFileSync(src('js/print-engine.js'),'utf8');
    const F=F0();
    const mk=(n,namer)=>{
      const raw=Array.from({length:n},(_,i)=>L(namer(i),i+1,'10'));
      const rr=F.pcoreSimplePieceLines(raw);
      const slip={payType:'piecesimple',pieceSimpleLines:rr.lines,pieceSimpleGross:rr.gross,grossSalary:rr.gross};
      return F.pindSimplePiecePdfData(slip);
    };
    const long40='Embroidered Winter Hood Sweatshirt Blk';      // 38 chars: see the check below
    const name40=(long40+'XX').slice(0,40);
    const names=i=>i===2?'ہوڈی سیاہ':i===5?name40:i===7?'Tee (Black) / XL':'Variant-name '+i;
    const p12=mk(12,names);
    s.eq('40-character name is really 40',name40.length,40);
    let d=renderPayslip(pe,PDFDATA(p12));
    const txt=d.calls.filter(c=>c.k==='text').map(c=>c.t).join('\n');
    const flat=txt.replace(/\n/g,' ');
    s.ok('no "All articles" and no "+ N more lines" anywhere',!/All articles/.test(txt)&&!/more line/.test(txt));
    s.ok('the Urdu name prints as "Variant 3" (its line number), never blank or "All articles"',/Variant 3\b/.test(txt)&&!/[\u0600-\u06FF]/.test(txt));
    s.ok('the 40-character name is complete on the page (its words are all there, none cut with an ellipsis)',name40.split(' ').every(wd=>flat.indexOf(wd)>=0)&&!/…/.test(txt));
    s.ok('a name with brackets and a slash prints whole',/Tee \(Black\) \/ XL/.test(txt));
    const wantLines=[1,2,3,4,5,6,7,8,9,10,11,12].every(n=>new RegExp('\\b'+n+' x 10\\.00/pc').test(txt));
    s.ok('all 12 lines are there (pieces x price for 1 to 12), with the price to 2 decimals',wantLines);
    s.ok('two variants that only differ after 20 characters print differently',(()=>{
      const q=mk(2,i=>'Embroidered Winter Hooded Sweatshirt '+(i?'Blue':'Black'));
      const t=renderPayslip(pe,PDFDATA(q)).calls.filter(c=>c.k==='text').map(c=>c.t).join(' ');
      return /Black/.test(t)&&/Blue/.test(t);
    })());
    s.ok('a very long single word is broken at the width, every character kept',(()=>{
      const q=mk(1,()=> 'Z'.repeat(60));
      const t=renderPayslip(pe,PDFDATA(q)).calls.filter(c=>c.k==='text').map(c=>c.t).filter(t=>/^Z+$/.test(t));
      return t.join('').length===60&&t.length>1;
    })());
    // 30 lines: two pages
    const p30=mk(30,names);
    d=renderPayslip(pe,PDFDATA(p30));
    const pages=d.page();
    const all=d.calls.filter(c=>c.k==='text');
    s.ok('30 lines flow onto a second page',pages>=2,'pages '+pages);
    s.ok('all 30 lines are printed (1 x 10.00 to 30 x 10.00), none dropped',Array.from({length:30},(_,i)=>i+1).every(n=>all.some(c=>new RegExp('^'+n+' x 10\\.00/pc$').test(c.t))));
    const last=pages;
    const onLast=t=>all.filter(c=>c.page===last&&t.test(c.t)).length>0;
    s.ok('the totals stay together on the LAST page: Earnings Summary, Gross Pay, NET PAYABLE and the footer',onLast(/^Earnings Summary$/)&&onLast(/^Gross Pay$/)&&onLast(/^NET PAYABLE$/)&&onLast(/computer-generated/));
    s.ok('the table header is drawn again on the second page ("Earnings (continued)")',all.some(c=>c.page===2&&/Earnings \(continued\)/.test(c.t)));
    s.eq('no row is drawn past the bottom margin (every text y <= 806)',all.filter(c=>c.y>806).length,0);
    // one page stays one page with a few lines
    d=renderPayslip(pe,PDFDATA(mk(3,names)));
    s.eq('three lines stay on ONE page',d.page(),1);
    // the reason of a zero slip
    const z=mk(1,()=>'Hoodie');z.zeroReason='Machine down all month';
    const zt=renderPayslip(pe,PDFDATA(z)).calls.filter(c=>c.k==='text').map(c=>c.t).join(' ');
    s.ok('the reason for PKR 0 is printed',/Reason for PKR 0/.test(zt)&&/Machine down/.test(zt));
    const z2=mk(1,()=>'Hoodie');z2.zeroReason='مشین بند';
    s.ok('an Urdu reason prints as "typed in the app", never as blank space',/typed in the app/.test(renderPayslip(pe,PDFDATA(z2)).calls.filter(c=>c.k==='text').map(c=>c.t).join(' ')));
    // pindSimplePiecePdfData
    s.eq('the data carries the FULL name (not cut at 20) and the line number',J([p12.lines[5].articleCode,p12.lines[5].n]),J([name40,6]));
    s.eq('a 4-decimal price goes across as text',renderPayslip(pe,PDFDATA(F.pindSimplePiecePdfData({payType:'piecesimple',pieceSimpleLines:F.pcoreSimplePieceLines([L('A',1200,'8.3333')]).lines,pieceSimpleGross:10000}))).calls.filter(c=>c.k==='text').some(c=>/1,200 x 8\.3333\/pc/.test(c.t)),true);
    // every other payslip is unchanged: the golden test (tests/payroll-phasee.test.js) compares the whole call sequence with the engine at 7957054
  }catch(e){s.ok('section ran without throwing: '+e.message,false);}

  // ═════════════ A4: no estimate from the old basic ═════════════
  s.section('A4: a piecesimple person reads "Paid by piece", never an estimate from a leftover basic salary');
  try{
    const F=F0();
    const old=EMP({basicSalary:30000});
    s.eq('the estimate text is "Paid by piece" (30,000 old basic ignored)',F._hrmEstText(old,null),'Paid by piece');
    s.eq('...even when a preview handed back a figure',F._hrmEstText(old,{net:12345}),'Paid by piece');
    s.eq('a fixed person is exactly what it was (the estimate, else the basic)',J([F._hrmEstText(FIXED(),{net:12345}),F._hrmEstText(FIXED(),null)]),J([F._hrmFmtPKR(12345),F._hrmFmtPKR(26000)]));
    const hr=fs.readFileSync(src('js/hrm.js'),'utf8');
    s.ok('every place that showed est?est.net:emp.basicSalary now asks _hrmEstText',!/est\?est\.net:emp\.basicSalary/.test(hr));
    s.ok('the month table row has no estimate for a piece person',/const netEst=_hrmPaidByPiece\(e\)\?null:/.test(hr)&&/r\.netEst===null\?HRM_PAID_BY_PIECE/.test(hr));
    const w=mkW({employees:[EMP({basicSalary:30000})]});
    const prev=await w.F.pslipPreviewFor(w.F.allEmployees[0],w.F._payPeriodOf('monthly',NOV));
    s.ok('the payslip preview of such a person is flagged "typed on the payslip" (not certain), gross 0 until lines are typed',/typed on the payslip/.test(prev.unread));
  }catch(e){s.ok('section ran without throwing: '+e.message,false);}

  // ═════════════ A5: a grade for a simple-piece person ═════════════
  s.section('A5: an OWNER can set the grade of a simple-piece person by hand (so a staff purchase works); nobody else, and no other pay type');
  try{
    const form=async(o)=>{
      const w=mkW({employees:o.employees||[EMP({paygrade:''})],dom:true,session:o.session});
      const d=w.dom;
      const el=(id,val)=>{const n=w.F.document.createElement('input');n.setAttribute('id',id);n.value=val;w.F.document.body.appendChild(n);return n;};
      el('ef-name',o.name||'Employee A');el('ef-username',o.username||'employeea');el('ef-paytype',o.payType||'piecesimple');el('ef-grade-manual',o.pick===undefined?'P3':o.pick);
      w.F.showToast=(m)=>{w.toast=m;};
      w.F.hdb=w.F.hdb||w.F.db;
      await w.F._hrmSaveEmployeeForm(o.id===undefined?'e1':o.id);
      return w;
    };
    let w=await form({});
    const e=w.db.get('employees/e1');
    s.eq('an owner sets P3 on a simple-piece person with no grade',J([e.paygrade,e.paygradeBasis,e.paygradeFrom,e.paygradeSetBy]),J(['P3','manual','','afnan']));
    s.ok('the save says so ("Employee updated")',/updated/i.test(w.toast||''),w.toast);
    w=await form({pick:''});
    s.eq('"Keep as it is" changes no grade',w.db.get('employees/e1').paygrade,'');
    w=await form({session:{uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'}});
    s.eq('a manager (not an owner) cannot set it: the grade stays empty',w.db.get('employees/e1').paygrade,'');
    w=await form({employees:[FIXED({paygrade:'P2'})],payType:'fixed'});
    s.eq('a fixed person is never touched by it (the select is ignored)',w.db.get('employees/e1').paygrade,'P2');
    w=await form({pick:'P9'});
    s.eq('an invalid grade is ignored',w.db.get('employees/e1').paygrade,'');
    w=await form({id:'',username:'newperson'});
    const ids=w.db.ids('employees').filter(i=>i!=='e1'),ne=ids.length?w.db.get('employees/'+ids[0]):null;
    s.eq('a NEW simple-piece person created by an owner gets the chosen grade',J([ne&&ne.paygrade,ne&&ne.paygradeBasis]),J(['P3','manual']));
    const pp=g=>F0().pbuyRecordProblems({employee:{active:true,grade:g},employeeId:'e1',ladder:{P3:10},product:{price:100},variantId:'1',qty:1,date:TODAY},{nowMs:NOW}).map(q=>q.code);
    s.ok('a purchase for a person with no grade is refused ("no-grade"); with the hand-set grade that refusal is gone',pp('').indexOf('no-grade')>=0&&pp('P3').indexOf('no-grade')<0,J([pp(''),pp('P3')]));
  }catch(e){s.ok('A5 section ran without throwing: '+e.message,false);console.log(e.stack);}

  // ═════════════ A1: final settlement ═════════════
  s.section('A1: the final settlement of a piecesimple person does not use the basic salary');
  try{
    const S=o=>HX.hexitSettle(Object.assign({basic:0,workingDays:26,payFrom:'2026-12-01',lastWorkingDay:'2026-12-16',joinDate:'2024-03-01',pieceSimple:true},o||{}));
    let r=S({piecePay:'4500',pieceNote:'Hoodie 300 x 15'});
    s.eq('(hand) typed 4,500 is the pending pay; net 4,500 with no balances',J([r.ok,r.figures.pendingSalary,r.figures.gross,r.figures.net]),J([true,4500,4500,4500]));
    s.eq('the figures carry the piece pay and what it is for, and no basic',J([r.figures.pieceSimple,r.figures.basic,r.figures.payableDays]),J([{pay:4500,note:'Hoodie 300 x 15'},0,0]));
    r=S({basic:30000,piecePay:'1000',pieceNote:'Tee 100 x 10'});
    s.eq('with an OLD basic of 30,000 on the record the pay is still the typed 1,000 (not by the day)',J([r.ok,r.figures.pendingSalary]),J([true,1000]));
    r=S({basic:0,piecePay:'0'});
    s.eq('with basic 0 the settlement CAN close: typed 0 needs no note, net 0',J([r.ok,r.figures.net]),J([true,0]));
    s.eq('nothing typed is refused (a piece settlement is never guessed)',S({}).errors[0].slice(0,24),'Type the pay for the pie');
    s.ok('a negative, fractional, text or huge amount is refused',['-5','1.5','abc','1e3','10000001'].every(v=>!S({piecePay:v,pieceNote:'valid note'}).ok));
    s.ok('an amount above 0 needs a note of 5+ characters',!S({piecePay:'100',pieceNote:'ab'}).ok&&S({piecePay:'100',pieceNote:'abcde'}).ok);
    s.ok('unpaid days do not apply (refused), typed 0 is fine',!S({piecePay:'100',pieceNote:'valid note',unpaidDays:'1'}).ok&&S({piecePay:'100',pieceNote:'valid note',unpaidDays:'0'}).ok);
    r=S({piecePay:'3000',pieceNote:'Hoodie 200 x 15',advanceBalance:1000,loanBalance:5000,otherDeduction:'100',otherNote:'damaged goods'});
    s.eq('(hand) 3,000 - advance 1,000 - loan 2,000 (all that is left) - other 0 (nothing left): advance and loan take it first',J([r.figures.advance.recovered,r.figures.loan.recovered,r.figures.net]),J([1000,2000,0]));
    s.eq('a gratuity rule does not invent money for a piece person (no daily rate): 0 and a note',J([S({piecePay:'100',pieceNote:'valid note',gratuity:[{minYears:1,daysPerYear:10}]}).figures.gratuity.amount]),J([0]));
    // the lines the printed statement draws
    const lines=HX.hexitSettlementLines(S({piecePay:'4500',pieceNote:'Hoodie 300 x 15'}).figures);
    s.eq('the statement says "Piece pay" with what it covers, not "at 0 per day"',J([lines[0].label,lines[0].detail]),J(['Piece pay','Pieces cut up to 2026-12-16: Hoodie 300 x 15']));
    // every other person: untouched
    const F0r=HX.hexitSettle({basic:30000,workingDays:30,payFrom:'2026-12-01',lastWorkingDay:'2026-12-16',joinDate:'2024-03-01'});
    s.eq('a fixed person gets exactly what they got (14 paid days x 1,000 = 14,000: Sundays 6 and 13 Dec are not paid) and no pieceSimple key',J([F0r.figures.pendingSalary,'pieceSimple' in F0r.figures]),J([14000,false]));
    s.eq('a fixed person with basic 0 still cannot be settled',HX.hexitSettle({basic:0,workingDays:30,payFrom:'2026-12-01',lastWorkingDay:'2026-12-16'}).errors[0].slice(0,24),'There is no basic salary');
    // through the builder: the employee's type decides, the typed fields are kept
    const exit={_id:'e1',employeeId:'e1',employeeName:'Employee A',status:'clearance',type:'resignation',lastWorkingDay:'2026-12-16',rev:1,audit:[],checklist:{}};
    const ctx={policy:HX.hexitPolicy({exitActive:true,exitNoticeDays:0}),today:'2026-12-17',workingDays:26,holidays:[],slips:[],emp:EMP({basicSalary:0,advanceBalance:0,loanBalance:0})};
    const b=HX.hexitPrepareBuild(exit,{payFrom:'2026-12-01',piecePay:'4500',pieceNote:'Hoodie 300 x 15'},'afnan','Owner One',Date.now(),ctx);
    s.ok('hexitPrepareBuild for a piecesimple person prepares it, net 4,500, input keeps piecePay and pieceNote',!b.error&&b.settlement.net===4500&&b.settlement.input.piecePay===4500&&b.settlement.input.pieceNote==='Hoodie 300 x 15',J(b.error||b.settlement&&b.settlement.input));
    const b2=HX.hexitPrepareBuild(exit,{payFrom:'2026-12-01'},'afnan','Owner One',Date.now(),ctx);
    s.ok('...and is refused when no piece pay is typed',!!b2.error);
    const b3=HX.hexitPrepareBuild(exit,{payFrom:'2026-12-01',unpaidDays:'',unpaidNote:''},'afnan','Owner One',Date.now(),Object.assign({},ctx,{emp:FIXED({basicSalary:0})}));
    s.ok('a fixed person with no basic is still refused as before',!!b3.error&&/no basic salary/.test(b3.error));
  }catch(e){s.ok('section ran without throwing: '+e.message,false);}

  console.log('\n'+'─'.repeat(60));
  return s;
};
function F0(){return F0._c||(F0._c=mkW({employees:[]}).F);}
