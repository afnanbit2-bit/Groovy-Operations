/* ─────────────────────────────────────────────────────────────────────────
   Payslip PDF, INDIVIDUAL payslips (js/print-engine.js, _renderPayslip,
   _psTimeBlock, _psLatin, _psWrap2). Payroll Phase B.

   printDocument({type:'payslip'}) is DRIVEN against a jsPDF stand-in that
   records every call (same technique as payslip-print-outside.test.js). The
   engine reads four data keys that ONLY an individual payslip carries:
     payDay, attendanceTreatment ('counted'|'ignored'|'partly'),
     attendanceNote, handedOverBy
   (the caller, downloadPayslipPDF, builds them and labels the deduction lines
   "Unpaid days (n)", "Purchasing (flat)", "Other - <note>"; the engine only
   draws what it is given). What this holds:
   - GOLDEN: data without any of those keys draws exactly the call sequence
     the committed engine (git HEAD js/print-engine.js at e0614b2, i.e. BEFORE
     this change) drew: the five ordinary payslips AND the Phase A
     paid-outside payslip. 'counted', an unknown treatment, empty or Urdu-only
     values, and a paid-outside slip that also carries the new keys are the
     same sequence as well. Set PAYSLIP_BASELINE_ENGINE=<old print-engine.js>
     to ALSO compare call for call against that file.
   - an individual payslip with an uncounted attendance draws the TIME block
     (same 74pt as the tiles), the pay day, the handed-over line; still one
     page; every later block at the y it has on an ordinary payslip;
   - hostile / very long / Urdu-script / non-string input never throws, never
     leaves the block, never reaches doc.text as Urdu.
   It cannot tell what the page LOOKS like: nothing here was printed.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const path=require('path');
const crypto=require('crypto');
const harness=require('./harness');
const {suite,ROOT}=harness;
const J=v=>JSON.stringify(v);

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
  d.splitTextToSize=(t,w)=>{const out=[];String(t).split('\\n').forEach(par=>{let cur='';par.split(' ').forEach(wd=>{const nx=cur?cur+' '+wd:wd;if(cur&&nx.length*size*0.5>w){out.push(cur);cur=wd;}else cur=nx;});out.push(cur);});return out;};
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

function engine(file){
  const globals={console:{log(){},info(){},error(){},warn(){}},
    URL:{createObjectURL(){throw new TypeError('The "obj" argument must be an instance of Blob.');},revokeObjectURL(){}}};
  const e=harness.loadApp({files:[file||'js/print-engine.js'],currentPage:'dashboard',globals});
  e.run(FAKE);
  return e;
}
async function printSlip(e,data){
  const n=e.run('__docs.length');
  const r=await e.run('window.printDocument('+J({type:'payslip',filename:'t.pdf',deliver:'blob',data})+')');
  const d=e.run('__docs['+n+']');
  return {r,calls:d.calls.slice(),texts:d.texts.slice(),pages:e.run('__docs['+n+'].getNumberOfPages()')};
}
const digest=calls=>crypto.createHash('sha256').update(calls.join('\n')).digest('hex').slice(0,16);

// ── fake people only; issuedDate fixed so the header does not read today ────
const COMMON={employeeId:'EMP-A1',employeeName:'Employee A',department:'Dept X',designation:'Role Y',paygrade:'G2',
  issuedDate:'01/12/2026',issuedBy:'Admin A'};
const CASES={
  monthly:Object.assign({},COMMON,{monthLabel:'November 2026',basicSalary:50000,grossSalary:46000,netPayable:46000,
    presentDays:24,lateDays:2,lateAbsentEquivalent:1,actualAbsentDays:2,
    earnings:[['Basic Salary',50000]],deductions:[['Absent deduction',4000]],status:'paid',paidOn:'2026-11-30',paidBy:'Admin A',id:'slip1'}),
  fortnightly:Object.assign({},COMMON,{monthLabel:'16–30 Nov 2026',basicSalary:25000,grossSalary:25000,netPayable:25000,
    presentDays:12,lateDays:0,lateAbsentEquivalent:0,actualAbsentDays:0,
    earnings:[['Basic Salary (15-day pay)',25000]],deductions:[],status:'draft',id:'slip2'}),
  weekly:Object.assign({},COMMON,{monthLabel:'23–29 Nov 2026',basicSalary:11538,grossSalary:11538,netPayable:11538,
    presentDays:6,lateDays:1,lateAbsentEquivalent:0,actualAbsentDays:0,
    earnings:[['Basic Salary (weekly pay)',11538]],deductions:[],status:'paid',paidOn:'2026-11-30',paidBy:'Admin B',id:'slip3'}),
  withDeductions:Object.assign({},COMMON,{monthLabel:'November 2026',basicSalary:60000,grossSalary:56000,netPayable:41000,
    presentDays:22,lateDays:3,lateAbsentEquivalent:1,actualAbsentDays:3,
    earnings:[['Basic Salary',60000],['Bonus',2500]],deductions:[['Advance',5000],['Loan installment',6000],['Purchasing',2500],['Absent deduction',6000]],
    status:'paid',paidOn:'2026-11-30',paidBy:'Admin A',id:'slip4'}),
  noAttendance:Object.assign({},COMMON,{monthLabel:'November 2026',basicSalary:40000,grossSalary:40000,netPayable:40000,
    presentDays:null,lateDays:null,lateAbsentEquivalent:null,actualAbsentDays:null,
    earnings:[['Basic Salary',40000]],deductions:[],status:'paid',paidOn:'2026-12-01',paidBy:'Admin A',id:'slip5'})
};
const OUT=Object.assign({},CASES.noAttendance,{paidOutside:true,paidOn:'2026-11-20',paidBy:'Admin A',
  monthLabel:'1–15 Nov 2026',status:'paid'});
// Captured from the UNCHANGED engine (git HEAD e0614b2 js/print-engine.js, before Phase B).
const GOLDEN={
  monthly:'93c392aa94dd6850',fortnightly:'305be140b73dedf4',weekly:'9d782c9f46ff771f',
  withDeductions:'8e9e229cae9e7cfb',noAttendance:'f01f2e3672909b6d',
  paidOutside:'71201055e0be8560'
};

// An individual payslip: split deduction lines labelled by the caller, pay day, handed-over person.
const IND=Object.assign({},COMMON,{monthLabel:'1–15 Dec 2026',basicSalary:25000,grossSalary:23333,netPayable:22533,
  presentDays:0,lateDays:0,lateAbsentEquivalent:0,actualAbsentDays:0,
  earnings:[['Basic Salary (15-day pay)',25000]],
  deductions:[['Unpaid days (2)',1667],['Purchasing (flat)',500],['Other - fuel advance',300]],
  status:'paid',paidOn:'2026-12-15',paidBy:'Admin A',id:'slip-ind',
  payDay:'2026-12-15',attendanceTreatment:'ignored',
  attendanceNote:'Attendance not counted for 1–15 Dec 2026; unpaid days typed: 2 (late shift)',handedOverBy:'Person Z'});
const ORD_OF_IND=Object.assign({},IND);['payDay','attendanceTreatment','attendanceNote','handedOverBy'].forEach(k=>delete ORD_OF_IND[k]);

const has=(r,re)=>r.texts.some(t=>re.test(t.t));
const yOf=(r,re)=>{const t=r.texts.find(x=>re.test(x.t));return t?t.y:null;};
const L=36,R=595.28-36,CW=595.28-72;

module.exports=async function(){
  const s=suite('payslip print: individual payslips (Phase B)');
  const e=engine();
  const base=process.env.PAYSLIP_BASELINE_ENGINE;
  const e0=base?engine(path.relative(ROOT,path.resolve(base))):null;

  if(process.env.PAYSLIP_CAPTURE){ // prints digests; run it with PAYSLIP_BASELINE_ENGINE pointing at the OLD engine
    const out={};
    for(const k of Object.keys(CASES))out[k]=digest((await printSlip(e0||e,CASES[k])).calls);
    out.paidOutside=digest((await printSlip(e0||e,OUT)).calls);
    console.log(J(out));
  }

  s.section('GOLDEN: data without the individual keys = the engine as it was');
  for(const k of Object.keys(CASES)){
    const r=await printSlip(e,CASES[k]);
    s.eq(k+': call sequence digest equals the captured one',digest(r.calls),GOLDEN[k]);
    if(e0)s.ok(k+': identical to the baseline engine call for call ('+r.calls.length+' calls)',J(r.calls)===J((await printSlip(e0,CASES[k])).calls));
  }
  const outR=await printSlip(e,OUT);
  s.eq('Phase A paid-outside payslip: digest equals the captured one',digest(outR.calls),GOLDEN.paidOutside);
  if(e0)s.ok('Phase A paid-outside payslip: identical to the baseline engine call for call',J(outR.calls)===J((await printSlip(e0,OUT)).calls));
  const mon=await printSlip(e,CASES.monthly);
  s.ok('the ordinary page still prints the attendance heading and the four tiles',
    has(mon,/^ATTENDANCE SUMMARY$/)&&has(mon,/^Present$/)&&has(mon,/^Absent$/)&&!has(mon,/^TIME$/)&&!has(mon,/Pay day|handed over/));

  s.section('keys that must NOT change the page');
  const same=async(lbl,extra,ref)=>{
    const r=await printSlip(e,Object.assign({},CASES.monthly,extra));
    s.eq(lbl+': drawn exactly like the ordinary payslip',J(r.calls),J((ref||mon).calls));
  };
  await same('attendanceTreatment "counted" alone',{attendanceTreatment:'counted'});
  await same('attendanceNote alone (no treatment)',{attendanceNote:'a note'});
  await same('attendanceTreatment "counted" with a note',{attendanceTreatment:'counted',attendanceNote:'a note'});
  for(const [lbl,v] of [['"junk"','junk'],['"Ignored" (case)','Ignored'],['true',true],['1',1],['null',null],['an object',{a:1}],['""','']])
    await same('attendanceTreatment '+lbl,{attendanceTreatment:v});
  await same('handedOverBy ""',{handedOverBy:''});
  await same('handedOverBy only Urdu script',{handedOverBy:'محمد'});
  await same('payDay only Urdu script',{payDay:'۱۵ دسمبر'});
  await same('payDay "" / null',{payDay:''});
  await same('payDay null',{payDay:null});
  // Paid outside takes precedence over everything new, call for call.
  const outPlus=await printSlip(e,Object.assign({},OUT,{attendanceTreatment:'ignored',attendanceNote:'x',handedOverBy:'Person Z'}));
  s.eq('paid-outside slip that also carries treatment/note/handedOverBy: identical to the Phase A page',J(outPlus.calls),J(outR.calls));
  s.ok('and it never prints "handed over" or TIME',!has(outPlus,/handed over/)&&!has(outPlus,/^TIME$/));
  const outPay=await printSlip(e,Object.assign({},OUT,{payDay:'2026-11-20'}));
  s.ok('a payDay on a paid-outside slip adds only the pay-day text; the PAYMENT RECORD and "Paid outside the app on" footer stay',
    has(outPay,/^Pay day 2026-11-20$/)&&has(outPay,/^PAYMENT RECORD$/)&&has(outPay,/^Paid outside the app on 2026-11-20$/)&&!has(outPay,/handed over/));

  s.section('pay day: one extra text on the Earnings Summary line, nothing else moves');
  const pd=await printSlip(e,Object.assign({},CASES.monthly,{payDay:'2026-12-05'}));
  const payDayText=pd.texts.find(t=>t.t==='Pay day 2026-12-05');
  s.ok('"Pay day 2026-12-05" is drawn, right-aligned inside the page',payDayText&&payDayText.align==='right'&&payDayText.x<=R+0.001,J(payDayText));
  s.ok('removing the pay-day text and the font calls added before it leaves the ordinary page exactly (every other call, same arguments, same order)',
    (()=>{const i=pd.calls.findIndex(c=>c.startsWith('text|')&&c.includes('Pay day 2026-12-05'));
      const k=pd.calls.length-mon.calls.length-1; // font calls added with it
      return k>=0&&k<=4&&J(pd.calls.slice(0,i-k).concat(pd.calls.slice(i+1)))===J(mon.calls);})(),pd.calls.length+' vs '+mon.calls.length);
  const at=(r,re)=>yOf(r,re);
  s.ok('same y as the "Earnings Summary" title, so the summary box is not moved',at(pd,/^Pay day /)===at(pd,/^Earnings Summary$/)&&at(pd,/^NET PAYABLE$/)===at(mon,/^NET PAYABLE$/));
  const pdLong=await printSlip(e,Object.assign({},CASES.monthly,{payDay:'9'.repeat(300)}));
  const pl=pdLong.texts.find(t=>/^Pay day /.test(t.t));
  s.ok('a very long pay day is cut with an ellipsis and stays inside the right half of the box',pl&&/…$/.test(pl.t)&&pl.t.length*pl.size*0.5<=CW/2-20+0.001,pl&&pl.t.length);

  s.section('individual payslip, attendance ignored: TIME block, split lines, handed-over line');
  const ind=await printSlip(e,IND);
  const ordRef=await printSlip(e,ORD_OF_IND);
  s.eq('one page',ind.pages,1);
  s.ok('heading "TIME" replaces "ATTENDANCE SUMMARY" and the four tiles',has(ind,/^TIME$/)&&!has(ind,/ATTENDANCE/)&&!has(ind,/^Present$/)&&!has(ind,/^Late$/)&&!has(ind,/^Late→Abs$/)&&!has(ind,/^Absent$/));
  s.ok('no tile value "0" is drawn',!ind.texts.some(t=>t.t==='0'));
  s.ok('the treatment is stated in words',has(ind,/^Attendance not counted for 1–15 Dec 2026$/),J(ind.texts.filter(t=>/ttendance/.test(t.t)).map(t=>t.t)));
  s.ok('the note is drawn',has(ind,/unpaid days typed: 2 \(late shift\)/)||has(ind,/Attendance not counted for 1–15 Dec 2026; unpaid days/),J(ind.texts.filter(t=>/typed|late shift/.test(t.t)).map(t=>t.t)));
  s.ok('the deduction lines the caller labelled are drawn as given',has(ind,/^Unpaid days \(2\)$/)&&has(ind,/^Purchasing \(flat\)$/)&&has(ind,/^Other - fuel advance$/));
  s.ok('the pay day is drawn',has(ind,/^Pay day 2026-12-15$/));
  s.ok('the footer reads "Paid on 2026-12-15, handed over by Person Z" (no "by <recorder>")',has(ind,/^Paid on 2026-12-15, handed over by Person Z$/)&&!ind.texts.some(t=>/^Paid/.test(t.t)&&/by Admin A/.test(t.t)),J(ind.texts.filter(t=>/^Paid/.test(t.t)).map(t=>t.t)));
  for(const [lbl,re] of [['Earnings Summary',/^Earnings Summary$/],['Gross Pay',/^Gross Pay$/],['NET PAYABLE',/^NET PAYABLE$/],
      ['the net figure',/^PKR 22,533$/],['the footer disclaimer',/computer-generated payslip/],['the footer paid line',/^Paid on 2026-12-15/]]){
    const a=yOf(ind,re),b=yOf(ordRef,re);
    s.ok(lbl+' is at the same y as on the same payslip without the individual keys',a!==null&&a===b,a+' vs '+b);
  }
  s.eq('the header, title block, info grid and deductions table are the same calls up to the attendance block',
    J(ind.calls.slice(0,ind.calls.findIndex(c=>c.startsWith('text|')&&c.includes('"TIME"')))),
    J(ordRef.calls.slice(0,ordRef.calls.findIndex(c=>c.startsWith('text|')&&c.includes('ATTENDANCE SUMMARY')))));
  // everything drawn lies inside the page (left-aligned text and its width; every y)
  const inPage=r=>r.texts.every(t=>t.y>0&&t.y<841.89&&(t.align?true:(t.x>=L-0.001&&t.x+t.t.length*t.size*0.5<=R+0.001)));
  s.ok('every drawn text lies inside the page (y) and left-aligned text inside the margins (x + width)',inPage(ind),J(ind.texts.filter(t=>!(t.y>0&&t.y<841.89)||(!t.align&&(t.x<L||t.x+t.t.length*t.size*0.5>R))).slice(0,3)));
  s.ok('only ordinary jsPDF drawing methods are used',
    ind.calls.every(c=>/^(setFont|setFontSize|setTextColor|setDrawColor|setFillColor|setLineWidth|text|rect|roundedRect|line|addPage|setPage|addFileToVFS|addFont|addImage|output|getFontList|setCharSpace|setLineHeightFactor|setProperties|getTextWidth)\|/.test(c)));

  s.section('"partly" and "counted" individual payslips');
  const part=await printSlip(e,Object.assign({},IND,{attendanceTreatment:'partly',attendanceNote:'Attendance counted from 8 Dec 2026'}));
  s.ok('partly: TIME block with its own wording, no tiles',has(part,/^TIME$/)&&has(part,/^Attendance counted for part of 1–15 Dec 2026$/)&&!has(part,/^Present$/)&&has(part,/Attendance counted from 8 Dec 2026/));
  s.eq('partly: one page',part.pages,1);
  const cnt=await printSlip(e,Object.assign({},IND,{attendanceTreatment:'counted'}));
  s.ok('counted: the four tiles are drawn, no TIME block, but the pay day and handed-over line still are',
    has(cnt,/^ATTENDANCE SUMMARY$/)&&has(cnt,/^Present$/)&&!has(cnt,/^TIME$/)&&has(cnt,/^Pay day 2026-12-15$/)&&has(cnt,/handed over by Person Z/));
  const draft=await printSlip(e,Object.assign({},IND,{status:'draft',paidOn:undefined}));
  s.ok('not paid: no "Paid on" footer line even with handedOverBy',!draft.texts.some(t=>/^Paid on/.test(t.t))&&has(draft,/^TIME$/));
  const noHand=await printSlip(e,Object.assign({},IND,{handedOverBy:undefined}));
  s.ok('no handedOverBy: the footer is the ordinary "Paid on <date> by <recorder>"',has(noHand,/^Paid on 2026-12-15 by Admin A$/));

  s.section('hostile, very long and non-string input never leaves the block');
  const hostile='<img src=x onerror=alert(1)>"\'</script>';
  const h=await printSlip(e,Object.assign({},IND,{attendanceNote:hostile,handedOverBy:hostile,payDay:hostile,monthLabel:hostile}));
  s.ok('markup is only a drawn string (no throw, no parsing)',h.texts.some(t=>t.t.indexOf('<img src=x onerror=alert(1)>')>=0)&&h.pages===1);
  const tbY=yOf(h,/^TIME$/);
  const longNote='word '.repeat(300)+'W'.repeat(500);
  const lg=await printSlip(e,Object.assign({},IND,{attendanceNote:longNote,handedOverBy:'H'.repeat(400),monthLabel:'M'.repeat(300)}));
  const boxTop=yOf(lg,/^TIME$/)+8, boxBot=boxTop+44;     // heading y+12, block starts at y+20
  const inBlock=lg.texts.filter(t=>t.y>boxTop&&t.y<boxBot+1);
  const noteLines=inBlock.filter(t=>t.size===8);
  s.ok('the block holds the treatment line and at most two note lines',inBlock.length>=2&&noteLines.length>=1&&noteLines.length<=2,inBlock.length+' texts, '+noteLines.length+' note lines');
  s.ok('every text in the block fits its width (box 10pt padding either side)',inBlock.every(t=>t.x===L+10&&t.t.length*t.size*0.5<=CW-20+0.001),J(inBlock.map(t=>t.t.length)));
  s.ok('the last note line is cut with an ellipsis',/…$/.test(noteLines[noteLines.length-1].t));
  s.ok('the lowest note baseline plus descent stays inside the box',noteLines.every(t=>t.y+2<=boxBot),J(noteLines.map(t=>t.y))+' box bottom '+boxBot);
  const bigWord=await printSlip(e,Object.assign({},IND,{attendanceNote:'W'.repeat(600)+' tail words'}));
  const bw=bigWord.texts.filter(t=>t.size===8&&t.y>boxTop&&t.y<boxBot+1);
  s.ok('a note that starts with one 600-character word is cut to the box, not drawn full width',bw.length>=1&&bw.every(t=>t.t.length*t.size*0.5<=CW-20+0.001),J(bw.map(t=>t.t.length)));
  const ft=lg.texts.find(t=>/^Paid on/.test(t.t));
  s.ok('a long handed-over name is clipped to the page',ft&&/…$/.test(ft.t)&&ft.t.length*ft.size*0.5<=CW-20+0.001,ft&&ft.t.length);
  s.eq('long input: still one page',lg.pages,1);
  s.ok('long input: every text inside the page',lg.texts.every(t=>t.y>0&&t.y<841.89));
  let threw=null,ns;
  try{ns=await printSlip(e,Object.assign({},IND,{attendanceNote:{a:1},handedOverBy:12345,payDay:20261215,monthLabel:null}));}catch(x){threw=x;}
  s.ok('non-string values do not throw',threw===null,threw&&String(threw));
  s.ok('and are drawn as strings, no "undefined"/"null"/"NaN"',ns&&has(ns,/handed over by 12345/)&&has(ns,/^Pay day 20261215$/)&&has(ns,/^Attendance not counted for this period$/)&&!ns.texts.some(t=>/undefined|null|NaN/.test(t.t)),ns&&J(ns.texts.map(t=>t.t).filter(t=>/Pay day|handed|Attendance/.test(t))));
  let threw2=null;
  try{await printSlip(e,{attendanceTreatment:'ignored'});await printSlip(e,{attendanceTreatment:'partly',attendanceNote:'x'});await printSlip(e,{payDay:'2026-12-01',handedOverBy:'P'});}catch(x){threw2=x;}
  s.ok('a payslip that is nothing but the new keys does not throw',threw2===null,threw2&&String(threw2));

  s.section('Urdu script is never drawn');
  const ur=await printSlip(e,Object.assign({},IND,{attendanceNote:'حاضری شمار نہیں ہوئی',handedOverBy:'محمد علی',payDay:'۱۵ دسمبر'}));
  s.ok('no drawn text holds an Arabic-script letter',!ur.texts.some(t=>/[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/.test(t.t)),J(ur.texts.filter(t=>/[؀-ۿ]/.test(t.t)).map(t=>t.t)));
  s.ok('an Urdu-only note is dropped whole (no note line); the English treatment line stays',has(ur,/^Attendance not counted for 1–15 Dec 2026$/)&&!ur.texts.some(t=>t.size===8&&t.y>yOf(ur,/^TIME$/)&&t.y<yOf(ur,/^TIME$/)+60));
  s.ok('an Urdu-only handedOverBy falls back to the ordinary "Paid on <date> by <recorder>"',has(ur,/^Paid on 2026-12-15 by Admin A$/)&&!has(ur,/handed over/));
  s.ok('an Urdu-only payDay draws no pay-day line',!has(ur,/Pay day/));
  const mixed=await printSlip(e,Object.assign({},IND,{attendanceNote:'unpaid days typed: 2 (محمد)'}));
  s.ok('a note that MIXES scripts is dropped whole, not half-drawn',!mixed.texts.some(t=>/unpaid days typed|محمد/.test(t.t)));

  return s;
};
