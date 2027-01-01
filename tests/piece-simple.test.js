/* Groovy Operations — SIMPLE PIECE PAY (payType 'piecesimple'): js/payroll-core.js pcoreSimplePieceLines, pcorePayable and the piecesimple branch of
   pcoreComputeSlip; js/payroll-policy.js (grade basis 'stored' unless slips are attached, see piece-simple-basis.test.js); js/hrm-shifts.js (no overtime); js/payroll-individual.js pindSimplePiecePdfData.
   A piecesimple payslip = one or more lines (variant, pieces cut, price each typed at payslip time); line = pieces x price rounded once to a whole
   rupee (half up, integer paisa); gross = the sum; the normal deductions and the 50% cap come after exactly as for any payslip; no attendance, late,
   unpaid-day or overtime logic; any pay cycle. The old piece engine (payType 'piece') is a separate path and is not touched: the golden suites
   (payroll-phased, payroll-phasee) stay the proof that every other payslip is byte for byte what it was. Dummy numbers only. */
'use strict';
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const {loadApp,suite}=require('./harness');
const J=JSON.stringify;

const ROOT=path.join(__dirname,'..');
const TODAY='2026-12-17';
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const POL={payrollStartDate:'2026-11-01',attendanceCountsFrom:'',workingDaysPerMonth:26};
const EMP=x=>Object.assign({_id:'e1',id:'e1',name:'Employee A',designation:'Cutter',department:'Cutting',paygrade:'P2',basicSalary:0,status:'active',k40UserId:'',
  payCycle:'monthly',payType:'piecesimple',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0,joinDate:'2025-01-01'},x||{});
const L=(variant,qty,price)=>({variant,qty,price});

module.exports=async function(){
  const s=suite('piece-simple');
  const app=loadApp({files:['js/hrm.js','js/hrm-shifts.js'],session:OWNER,currentPage:'dashboard',
    globals:{hrmPolicies:{},allEmployees:[],allPayslips:[],allPayrollRuns:[],allLoans:[],allAdvances:[],_icon:()=>''}});
  ['js/payroll-core.js','js/payroll-policy.js'].forEach(f=>vm.runInContext(fs.readFileSync(path.join(ROOT,f),'utf8'),app.ctx,{filename:f}));
  const F=app.ctx;
  const PD=F.ppolPolicy({});
  const slip=(e,lines,o)=>{o=o||{};
    return F.pcoreComputeSlip(e,null,POL,o.period||F._payPeriodOf(o.cycle||'monthly',o.start||'2026-11-01'),Object.assign({pieceSimpleLines:lines},o.input||{}),
      Object.assign({today:TODAY,deductionPolicy:PD,capDeductions:true},o.ctx||{}));};
  const codes=d=>(d.problems||[]).map(p=>p.code).join('+');

  s.section('pcoreSimplePieceLines: two variants add up, one rounding per line');
  {
    const r=F.pcoreSimplePieceLines([L('Hoodie',100,'10'),L('Tee','200',5)]);
    s.eq('100 x 10 + 200 x 5 = 2000',r.gross,2000);
    s.eq('ok, no problems',r.ok&&r.problems.length===0,true);
    s.eq('lines are stored as variant, qty, pricePaisa, amount',J(r.lines),J([{variant:'Hoodie',qty:100,pricePaisa:1000,amount:1000},{variant:'Tee',qty:200,pricePaisa:500,amount:1000}]));
    s.eq('3 x 0.50 = 1.50 rounds half up to 2',F.pcoreSimplePieceLines([L('A',3,'0.50')]).gross,2);
    s.eq('1 x 0.49 = 0.49 rounds to 0',F.pcoreSimplePieceLines([L('A',1,'0.49')]).gross,0);
    s.eq('1 x 0.50 = 0.50 rounds to 1',F.pcoreSimplePieceLines([L('A',1,'0.5')]).gross,1);
    s.eq('each line rounds once: 0.50 + 0.50 is 1 + 1 = 2, not 1',F.pcoreSimplePieceLines([L('A',1,'0.50'),L('B',1,'0.50')]).gross,2);
    s.eq('price as a number with 2 decimals reads exactly (12.34 x 100 = 1234)',F.pcoreSimplePieceLines([L('A',100,12.34)]).gross,1234);
    s.eq('0.07 x 7 in integer paisa is 0.49 -> 0 (no float noise)',F.pcoreSimplePieceLines([L('A',7,0.07)]).gross,0);
    s.eq('a stored line (pricePaisa) reads back to the same figures',F.pcoreSimplePieceLines([{variant:'Hoodie',qty:100,pricePaisa:1000}]).gross,1000);
    s.eq('the variant label is trimmed and single-spaced',F.pcoreSimplePieceLines([L('  Hoodie   XL ',1,'1')]).lines[0].variant,'Hoodie XL');
    s.eq('a row with nothing typed is skipped',F.pcoreSimplePieceLines([L('A',2,'3'),L('','','')]).lines.length,1);
    s.eq('30 lines are allowed',F.pcoreSimplePieceLines(Array.from({length:30},(_,i)=>L('V'+i,1,'1'))).gross,30);
  }

  s.section('pcoreSimplePieceLines: bad input is refused, never guessed');
  {
    const bad=(label,raw,code)=>{const r=F.pcoreSimplePieceLines(raw);s.ok(label,r.ok===false&&r.problems.some(p=>p.code===code)&&r.gross===0,codes(r));};
    bad('a negative quantity','[]'&&[L('A',-1,'5')],'piecesimple-qty');
    bad('a fractional quantity',[L('A',1.5,'5')],'piecesimple-qty');
    bad('a text quantity',[L('A','abc','5')],'piecesimple-qty');
    bad('an exponent quantity',[L('A','1e3','5')],'piecesimple-qty');
    bad('an infinite quantity',[L('A',Infinity,'5')],'piecesimple-qty');
    bad('a NaN quantity',[L('A',NaN,'5')],'piecesimple-qty');
    bad('a quantity over the limit',[L('A',1000001,'5')],'piecesimple-qty');
    bad('a missing quantity on a row that has a name',[L('A','','5')],'piecesimple-qty');
    bad('a negative price',[L('A',1,'-5')],'piecesimple-price');
    bad('a price with 3 decimals',[L('A',1,'1.234')],'piecesimple-price');
    bad('a text price',[L('A',1,'five')],'piecesimple-price');
    bad('an infinite price',[L('A',1,Infinity)],'piecesimple-price');
    bad('a NaN price',[L('A',1,NaN)],'piecesimple-price');
    bad('a missing price on a row that has a name',[L('A',1,'')],'piecesimple-price');
    bad('a pricePaisa that is not an integer',[{variant:'A',qty:1,pricePaisa:1.5}],'piecesimple-price');
    bad('31 lines',Array.from({length:31},(_,i)=>L('V'+i,1,'1')),'piecesimple-too-many');
    bad('not a list',{variant:'A'},'piecesimple-no-lines');
    bad('undefined',undefined,'piecesimple-no-lines');
    bad('an empty list',[],'piecesimple-no-lines');
    bad('only blank rows',[L('','',''),L(' ',' ',' ')],'piecesimple-no-lines');
    bad('a line with an amount and no variant name',[L('',10,'2')],'piecesimple-label');
    bad('a name over 60 characters',[L('x'.repeat(61),1,'1')],'piecesimple-label');
    bad('a row that is not an object',['x'],'piecesimple-line');
    s.eq('a blank variant is allowed when the amount is 0',F.pcoreSimplePieceLines([L('',0,'5'),L('B',2,'3')]).ok,true);
    s.eq('one bad line stops the whole list (nothing is summed)',F.pcoreSimplePieceLines([L('A',1,'5'),L('B',-2,'3')]).gross,0);
  }

  s.section('pcorePayable: a piecesimple person needs no basic, no alias and any cycle');
  {
    ['monthly','fortnightly','weekly'].forEach(c=>s.eq('payable on a '+c+' cycle with no basic salary',J(F.pcorePayable(EMP({payCycle:c}))),J({ok:true,reason:''})));
    s.eq('an inactive person is still not payable',F.pcorePayable(EMP({status:'inactive'})).reason,'inactive');
    s.eq('a person off payroll is still not payable',F.pcorePayable(EMP({onPayroll:false})).reason,'off-payroll');
    s.eq('a fixed person with no basic is still "no-basic"',F.pcorePayable(EMP({payType:'fixed'})).reason,'no-basic');
    s.eq('the old piece person is still judged on weekly and a cutting master name',F.pcorePayable(EMP({payType:'piece'})).reason,'piece-not-weekly');
  }

  s.section('pcoreComputeSlip: the gross is the lines; nothing about time');
  {
    const d=slip(EMP(),[L('Hoodie',100,'10'),L('Tee',200,'5')]);
    s.eq('payType piecesimple',d.payType,'piecesimple');
    s.eq('gross = 2000',d.grossSalary,2000);
    s.eq('net = 2000 with no deductions',d.netPayable,2000);
    s.eq('pieceSimpleGross = 2000',d.pieceSimpleGross,2000);
    s.eq('the lines are on the document',J(d.pieceSimpleLines.map(l=>l.amount)),'[1000,1000]');
    s.eq('no problems',(d.problems||[]).length,0);
    s.eq('attendance is "piece": nothing counted, nothing tracked',J([d.attendance.treatment,d.attendance.tracked,d.attendance.manualDeduction]),J(['piece',false,0]));
    s.eq('no absent deduction, no basic',J([d.absentDeduction,d.basicSalary,d.monthlyBasic]),J([0,0,0]));
    s.eq('the problems array is not enumerable (never written)',Object.keys(d).indexOf('problems'),-1);
    s.eq('typed unpaid days are refused',codes(slip(EMP(),[L('A',1,'1')],{input:{manualDays:1,manualNote:'x'}})),'piece-no-time');
    s.eq('a slip with no lines is refused',codes(slip(EMP(),[])),'piecesimple-no-lines');
    s.eq('a slip with no lines input at all is refused',codes(F.pcoreComputeSlip(EMP(),null,POL,F._payPeriodOf('monthly','2026-11-01'),{},{today:TODAY})),'piecesimple-no-lines');
    s.eq('a bad line is a problem on the slip',codes(slip(EMP(),[L('A',-1,'1')])),'piecesimple-qty');
    s.eq('input wins over ctx: lines in ctx are read when input has none',slip(EMP(),undefined,{ctx:{pieceSimpleLines:[L('A',2,'3')]}}).grossSalary,6);
    // overtime is never paid
    const ot=slip(EMP(),[L('A',1,'1')],{ctx:{overtime:{eligible:true,pay:999,minutes:60,days:[]}}});
    s.eq('overtime handed to a piecesimple slip is ignored',J([ot.overtimePay,ot.grossSalary]),J([undefined,1]));
  }

  s.section('any pay cycle: monthly, fortnightly, weekly');
  {
    const a=slip(EMP({payCycle:'monthly'}),[L('A',10,'10')]);
    const b=slip(EMP({payCycle:'fortnightly'}),[L('A',10,'10')],{cycle:'fortnightly',start:'2026-11-01'});
    const c=slip(EMP({payCycle:'weekly'}),[L('A',10,'10')],{cycle:'weekly',start:'2026-11-02'});
    s.eq('monthly gross = 100',a.grossSalary,100);
    s.eq('fortnightly gross = 100 (no proration: the lines are the pay)',b.grossSalary,100);
    s.eq('weekly gross = 100',c.grossSalary,100);
    s.eq('cycles are recorded',J([a.cycle,b.cycle,c.cycle]),J(['monthly','fortnightly','weekly']));
  }

  s.section('deductions come after the gross, exactly as for any payslip (50% cap)');
  {
    const e=EMP({advanceBalance:3000,loanBalance:4000,loanMonthlyDeduction:1000});
    const d=slip(e,[L('Hoodie',100,'10'),L('Tee',200,'5')]);    // gross 2000, cap 1000
    s.eq('the cap is 50% of the gross (1000)',d.deductionDetail.cap.limit,1000);
    s.eq('advance + loan together take at most the cap',d.advanceDeduction+d.loanDeduction,1000);
    s.eq('net = gross - deductions',d.netPayable,d.grossSalary-d.totalDeductions);
    s.eq('the cap was applied and the rest is carried (flag)',d.deductionDetail.flags.indexOf('cap-applied')>=0,true);
    const o=slip(EMP(),[L('A',100,'10')],{input:{other:200,otherNote:'damage'}});
    s.eq('"other" comes off the gross: 1000 - 200',J([o.otherDeductions,o.netPayable]),J([200,800]));
    s.eq('"other" above the pay is refused as for any slip',codes(slip(EMP(),[L('A',1,'10')],{input:{other:50,otherNote:'x'}})),'other-over-pay');
    const ov=slip(e,[L('Hoodie',100,'10'),L('Tee',200,'5')],{input:{capOverride:{on:true,reason:'owner decision'}}});
    s.eq('an owner override lifts the cap (advance 3000 is capped by the gross only)',ov.advanceDeduction+ov.loanDeduction,2000);
  }

  s.section('other payslips are untouched');
  {
    const lines=[L('A',100,'10')];
    const fixed=EMP({payType:'fixed',basicSalary:26000,k40UserId:'11'});
    const a=F.pcoreComputeSlip(fixed,{present:10,late:0,absent:0},POL,F._payPeriodOf('monthly','2026-11-01'),{},{today:TODAY,deductionPolicy:PD,capDeductions:true});
    const b=F.pcoreComputeSlip(fixed,{present:10,late:0,absent:0},POL,F._payPeriodOf('monthly','2026-11-01'),{pieceSimpleLines:lines},{today:TODAY,deductionPolicy:PD,capDeductions:true,pieceSimpleLines:lines});
    s.eq('a fixed person handed pieceSimpleLines gets the same document, key for key',J(a),J(b));
    s.eq('and carries no pieceSimple keys',J([a.pieceSimpleLines,a.pieceSimpleGross,a.payType]),J([undefined,undefined,'fixed']));
  }

  s.section('grade basis stored without slips; no overtime; the old piece path is still there');
  {
    s.eq('the grade basis of a piecesimple person is "stored" even with a leftover basic salary',J(F.ppolGradeBasis(EMP({basicSalary:30000}))),J({kind:'stored',amount:0}));
    s.eq('the stored grade is kept (no change)',J(F.ppolTargetGrade(EMP({basicSalary:30000,paygrade:'P3'}),PD)),J({grade:'P3',basis:'stored',changes:false}));
    s.eq('a fixed person is still judged on the basic',F.ppolGradeBasis(EMP({payType:'fixed',basicSalary:30000})).kind,'salary');
    s.eq('no overtime for a piecesimple person',J(F.hshiftOtEligible(EMP({paygrade:'P1'}),{})),J({eligible:false,reason:'piece'}));
    s.eq('hshiftOtNoGrade does not list a piecesimple person',F.hshiftOtNoGrade([EMP({paygrade:''})]).length,0);
    const src=fs.readFileSync(path.join(ROOT,'js','payroll-core.js'),'utf8');
    s.ok('the old piece engine is still in payroll-core.js (_pcorePieceIn, piece-not-weekly)',/function _pcorePieceIn/.test(src)&&/piece-not-weekly/.test(src));
    s.ok('pcoreSimplePieceLines does no DOM, clock or database work',!/document\.|Date\.now|firebase|getDoc/.test(src.slice(src.indexOf('function pcoreSimplePieceLines'),src.indexOf('function pcoreSimplePieceLines')+2500)));
  }

  s.section('print: pindSimplePiecePdfData hands the print engine its lines');
  {
    const src=fs.readFileSync(path.join(ROOT,'js','payroll-individual.js'),'utf8');
    const a=src.indexOf('function pindSimplePiecePdfData'),body=src.slice(a,src.indexOf('\n}\n',a)+3);
    const ctx=vm.createContext({});vm.runInContext(body+';this.f=pindSimplePiecePdfData;',ctx);
    const d=slip(EMP(),[L('Hoodie',100,'10'),L('Tee',200,'5')]);
    const out=ctx.f(d);
    s.eq('simple:true, two lines, gross 2000',J([out.simple,out.lines.length,out.gross]),J([true,2,2000]));
    s.eq('a line is the variant, price in paisa, pieces and amount',J(out.lines[0]),J({articleCode:'Hoodie',unit:'piece',ratePaisa:1000,qty:100,amount:1000}));
    s.eq('null for a fixed payslip',ctx.f({payType:'fixed'}),null);
    s.eq('null for a slip with no lines array',ctx.f({payType:'piecesimple'}),null);
    const pe=fs.readFileSync(path.join(ROOT,'js','print-engine.js'),'utf8');
    s.ok('the print engine draws simple lines in the piece block (8 lines, then "+N more")',/P\.simple === true \? 8 : 4/.test(pe));
    const hr=fs.readFileSync(path.join(ROOT,'js','hrm.js'),'utf8');
    s.ok('hrm.js hands a piecesimple payslip to the print data',/slip\.payType==='piecesimple'&&typeof pindSimplePiecePdfData==='function'/.test(hr));
  }

  s.section('the payslip screen and the writer carry the lines');
  {
    const scr=fs.readFileSync(path.join(ROOT,'js','payslip-screen.js'),'utf8');
    s.ok('the screen sends pieceSimpleLines to the writer for a piecesimple person',/out\.pieceSimpleLines=/.test(scr));
    s.ok('the screen has the "Add another variant" button and a remove button',/Add another variant/.test(scr)&&/Remove this variant/.test(scr));
    s.ok('the screen has no money maths of its own for the lines (no qty * price)',!/qty\s*\*\s*|\*\s*pricePaisa/.test(scr));
    const ind=fs.readFileSync(path.join(ROOT,'js','payroll-individual.js'),'utf8');
    s.ok('approving re-checks the stored lines (pcoreSimplePieceLines) against the pay they carry',/pcoreSimplePieceLines\(live\.pieceSimpleLines\)/.test(ind));
    s.ok('no attendance and no overtime are read for a piecesimple person',/isPiece&&!isSimple|!isPiece&&!isSimple/.test(ind)&&/\(isPiece\|\|isSimple\)\?null:await pindOtPrepare/.test(ind));
  }

  s.section('pcoreSimplePieceWarnings: a soft warning for a big jump or a repeated variant (never changes a figure)');
  {
    const W=(lines,prev)=>F.pcoreSimplePieceWarnings(lines,prev).map(w=>w.code).join('+');
    const ln=(variant,amount)=>({variant,qty:1,pricePaisa:amount*100,amount});
    s.eq('exactly 5 x the last paid slip (5 x 10000 = 50000): no warning',W([ln('A',50000)],10000),'');
    s.eq('50001 is over 5 x 10000: big warning',W([ln('A',50001)],10000),'piecesimple-big');
    s.eq('two lines 30000 + 30000 = 60000 over 5 x 10000: big warning',W([ln('A',30000),ln('B',30000)],10000),'piecesimple-big');
    s.eq('no previous paid slip (null, 0, junk): no size warning',J([W([ln('A',999999)],null),W([ln('A',999999)],0),W([ln('A',999999)],'x'),W([ln('A',999999)],undefined)]),J(['','','','']));
    s.eq('the same variant twice: dup warning',W([ln('Hoodie',100),ln('Hoodie',100)],null),'piecesimple-dup');
    s.eq('same name with other case and spacing counts as the same',W([ln('Hoodie  Red',100),ln(' hoodie red',100)],null),'piecesimple-dup');
    s.eq('different variants: no warning',W([ln('Hoodie',100),ln('Tee',100)],null),'');
    s.eq('blank names are not duplicates of each other',W([ln('',0),ln('',0)],null),'');
    s.eq('both warnings can show together',W([ln('A',90000),ln('A',90000)],10000),'piecesimple-big+piecesimple-dup');
    s.eq('not a list / junk rows: no warning and no throw',J([W(null,1),W(undefined,1),W([null,5,'x'],1)]),J(['','','']));
    s.ok('the messages have no em dash',F.pcoreSimplePieceWarnings([ln('A',90000),ln('A',90000)],10000).every(w=>!/\u2014/.test(w.message)));
    const lines=[L('Hoodie',10,'15')],before=J(F.pcoreSimplePieceLines(lines));
    F.pcoreSimplePieceWarnings(F.pcoreSimplePieceLines(lines).lines,1);
    s.eq('asking for warnings changes no line and no gross',J(F.pcoreSimplePieceLines(lines)),before);
    vm.runInContext(fs.readFileSync(path.join(ROOT,'js','payslip-screen.js'),'utf8'),app.ctx,{filename:'js/payslip-screen.js'});
    const PS=(id,end,g,o)=>Object.assign({employeeId:id,status:'paid',payType:'piecesimple',periodEnd:end,grossSalary:g,pieceSimpleGross:g},o||{});
    app.ctx.allPayslips=[PS('e1','2026-10-31',8000),PS('e1','2026-11-30',12000),PS('e1','2026-12-31',99999,{status:'approved'}),PS('e1','2026-12-31',77777,{payType:'fixed'}),PS('e2','2026-11-30',555)];
    s.eq('previous gross = the newest PAID simple piece slip of this person (12000), not approved, fixed or another person',F._pslipSpPrevGross({emp:{_id:'e1'}}),12000);
    s.eq('no paid simple piece slip for this person: null',F._pslipSpPrevGross({emp:{_id:'e9'}}),null);
    const scr=fs.readFileSync(path.join(ROOT,'js','payslip-screen.js'),'utf8');
    s.ok('the screen shows the warnings as a note (pslip-warn), not as a problem that blocks',/pcoreSimplePieceWarnings\(lines,_pslipSpPrevGross\(st\)\)/.test(scr)&&/ps-sp-warn-/.test(scr));
  }

  console.log('\n'+'─'.repeat(60));
  return s;
};
