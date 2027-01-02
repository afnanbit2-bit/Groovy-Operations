/* Groovy Operations — SIMPLE PIECE PAY, gaps G1 and G2 (G3 is in the portal: hrm-portal/tests). G1: amounts beside the right row when a typed row is fully blank;
   G2: a soft warning for a zero price (or zero pieces). Drives the REAL js/payroll-core.js, js/payroll-individual.js, js/payslip-screen.js over the in-memory
   Firestore of tests/hrm-fake-db.js. All people and amounts are FAKE (this repo is public). PSG_BASE = a checkout of the code BEFORE the fix: this file must
   then fail (the failing-first proof). */
'use strict';
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const {loadApp,suite}=require('./harness');
const {makeDb,makeRtdb,fixedDate,hrmAllow,clone}=require('./hrm-fake-db');
const domkit=require('./ph-dom');
const J=JSON.stringify;

const ROOT=path.join(__dirname,'..');
const BASE=process.env.PSG_BASE||ROOT;        // PSG_BASE = a checkout of the code BEFORE the fixes: this file must then fail (the failing-first proof)
const src=f=>path.join(BASE,f);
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

module.exports=async function(){
  const s=suite('piece-simple-gaps');
  const F0=mkW({employees:[]}).F;
  const codes=r=>r.problems.map(p=>p.code).join(',');

  s.section('G1 (pure): pcoreSimplePieceLines says which typed row each line came from');
  try{
    const A=L('A',10,'5'),C=L('C',4,'3'),B=L('','','');
    const rows=raw=>J(F0.pcoreSimplePieceLines(raw).rows);
    s.eq('no blank row: rows 0,1',rows([A,C]),J([0,1]));
    s.eq('blank at the start: rows 1,2',rows([B,A,C]),J([1,2]));
    s.eq('blank in the middle: rows 0,2',rows([A,B,C]),J([0,2]));
    s.eq('blank at the end: rows 0,1',rows([A,C,B]),J([0,1]));
    s.eq('two blank rows (0 and 2): row 1 and 3',rows([B,A,B,C]),J([1,3]));
    s.eq('a bad row makes no line; the good rows keep their own index',J([F0.pcoreSimplePieceLines([A,L('X','-1','3'),C]).rows,codes(F0.pcoreSimplePieceLines([A,L('X','-1','3'),C]))]),J([[0,2],'piecesimple-qty']));
    s.eq('the lines and the gross are exactly as before (50 + 12)',J([F0.pcoreSimplePieceLines([A,B,C]).gross,F0.pcoreSimplePieceLines([A,B,C]).lines.map(l=>l.variant)]),J([62,['A','C']]));
  }catch(e){s.ok('section ran without throwing: '+e.message,false);}

  s.section('G1 (screen): each box shows ITS OWN row\'s amount; read-only rows, the stored slip and the print data pair the same');
  const CASES=[
    ['blank at the start',[null,A_(),C_()],['—','PKR 50','PKR 12']],
    ['blank in the middle',[A_(),null,C_()],['PKR 50','—','PKR 12']],
    ['blank at the end',[A_(),C_(),null],['PKR 50','PKR 12','—']],
    ['two blank rows (1st and 3rd)',[null,A_(),null,C_()],['—','PKR 50','—','PKR 12']]
  ];
  function A_(){return ['Hoodie','10','5'];}
  function C_(){return ['Tee','4','3'];}
  for(const [label,rowsIn,want] of CASES){
    try{
      const x=mkW({employees:[EMP()],dom:true});
      await x.F.pslipOpen({employeeId:'e1',periodStart:NOV});await settle();
      const type=async(id,v)=>{const n=x.dom.find(id);n.value=String(v);x.dom.dispatch(n,'input');await settle(3);};
      const btn=act=>{const m=x.dom.find('hrm-modal-back');return x.dom.all(m,n=>n.getAttribute&&n.getAttribute('data-act')===act)[0];};
      const amts=()=>x.dom.all(x.dom.find('hrm-modal-back'),n=>n.getAttribute&&/^Amount, variant/.test(n.getAttribute('aria-label')||'')).map(n=>n.textContent);
      for(let i=1;i<rowsIn.length;i++){x.dom.click(x.dom.find('pslip-sp-add'));await settle();}
      for(let i=0;i<rowsIn.length;i++){const r=rowsIn[i];if(!r)continue;await type('pslip-sp-variant-'+i,r[0]);await type('pslip-sp-qty-'+i,r[1]);await type('pslip-sp-price-'+i,r[2]);}
      s.eq(label+': amounts beside their own rows in the editor',J(amts()),J(want));
      s.ok(label+': the total is 62',/62/.test(x.dom.find('ps-sp-gross').textContent),x.dom.find('ps-sp-gross').textContent);
      x.dom.click(btn('save'));await settle();
      s.eq(label+': saved as a draft with the two lines, each with its own amount',J(x.slip(ID).pieceSimpleLines.map(l=>[l.variant,l.amount])),J([['Hoodie',50],['Tee',12]]));
      await x.F.pslipOpen({employeeId:'e1',periodStart:NOV});await settle();
      s.eq(label+': after a reload the boxes hold the two stored lines, amounts beside the right ones',J(amts()),J(['PKR 50','PKR 12']));
      x.dom.click(btn('approve'));await settle();
      s.eq(label+': approved, gross 62',J([x.slip(ID).status,x.slip(ID).grossSalary]),J(['approved',62]));
      await x.F.pslipOpen({employeeId:'e1',periodStart:NOV});await settle();
      const l0=x.dom.find('ps-sp-line-0'),l1=x.dom.find('ps-sp-line-1');
      s.ok(label+': read-only rows: Hoodie 50 and Tee 12',!!l0&&!!l1&&/Hoodie/.test(l0.textContent)&&/50/.test(l0.textContent)&&/Tee/.test(l1.textContent)&&/12/.test(l1.textContent),l0&&l0.textContent+' | '+(l1&&l1.textContent));
      const pd=x.F.pindSimplePiecePdfData(x.slip(ID));
      s.eq(label+': print data pairs name, pieces and amount of each line',J(pd.lines.map(l=>[l.articleCode,l.qty,l.amount])),J([['Hoodie',10,50],['Tee',4,12]]));
    }catch(e){s.ok(label+': section ran without throwing: '+e.message,false);}
  }

  s.section('G2: a zero price (with pieces) warns softly, and repeat on the first Approve');
  try{
    const W=raw=>F0.pcoreSimpleWarnings(F0.pcoreSimplePieceLines(raw).lines);
    s.eq('price 0 with 10 pieces warns once, on that line, in words',J(W([L('Hoodie',10,'0')]).map(q=>[q.code,q.line,/price is 0 for this variant/.test(q.message)])),J([['zero-price',1,true]]));
    s.eq('0.0001 is a price, not zero',W([L('Hoodie',10,'0.0001')]).length,0);
    s.eq('pieces 0 with a price does NOT warn (a 0-piece line is how a zero payslip is made, and the existing "blank names" check counts 0)',W([L('Hoodie',0,'5')]).length,0);
    s.eq('0 pieces and price 0 on a named line: no warning for either (nothing typed to question)',W([L('Hoodie',0,'0')]).length,0);
    s.eq('a normal line has no warning',W([L('Hoodie',10,'5')]).length,0);
    s.eq('with a blank row first, the warning names the row the preparer sees (row 2)',J(F0.pcoreSimpleWarnings(F0.pcoreSimplePieceLines([L('','',''),L('Hoodie',10,'0')]).lines.map((l,k)=>Object.assign({},l,{row:[1][k]}))).map(q=>q.line)),J([2]));
    const x=mkW({employees:[EMP()],dom:true});
    await x.F.pslipOpen({employeeId:'e1',periodStart:NOV});await settle();
    const type=async(id,v)=>{const n=x.dom.find(id);n.value=String(v);x.dom.dispatch(n,'input');await settle(3);};
    const btn=act=>{const m=x.dom.find('hrm-modal-back');return x.dom.all(m,n=>n.getAttribute&&n.getAttribute('data-act')===act)[0];};
    await type('pslip-sp-variant-0','Hoodie');await type('pslip-sp-qty-0','10');await type('pslip-sp-price-0','5');
    x.dom.click(x.dom.find('pslip-sp-add'));await settle();
    x.dom.click(x.dom.find('pslip-sp-add'));await settle();
    await type('pslip-sp-variant-2','Tee');await type('pslip-sp-qty-2','20');await type('pslip-sp-price-2','0');
    const wn=x.dom.find('ps-sp-warn-0');
    s.ok('the editor shows the zero-price warning naming row 3 (row 2 is blank)',!!wn&&/Variant 3 \(Tee\).*price is 0 for this variant/.test(wn.textContent),wn&&wn.textContent);
    s.ok('Save draft and Approve are still on (a warning never blocks)',btn('save').disabled!==true&&btn('approve').disabled!==true);
    x.dom.click(btn('approve'));await settle();
    s.eq('the FIRST Approve press only asks again (nothing approved)',x.slip(ID),undefined);
    const say=x.dom.find('hrm-modal-back').textContent;
    s.ok('...and repeats the zero-price warning',/Check before approving/.test(say)&&/price is 0 for this variant/.test(say)&&/Press Approve again/.test(say));
    x.dom.click(btn('approve'));await settle();
    s.eq('the SECOND press approves (50 + 0)',J([x.slip(ID)&&x.slip(ID).status,x.slip(ID)&&x.slip(ID).grossSalary]),J(['approved',50]));
  }catch(e){s.ok('section ran without throwing: '+e.message,false);}

  console.log('\n'+'─'.repeat(60));
  return s;
};
