/* ─────────────────────────────────────────────────────────────────────────
   Payslip PDF, "paid outside the app" branch (js/print-engine.js,
   _renderPayslip / _psPaidOutsideBlock). Phase A, Q5/Q6.

   printDocument({type:'payslip'}) is DRIVEN against a jsPDF stand-in that
   records EVERY call (name + arguments, in order), not just text. What this
   holds:
   - GOLDEN: a payslip without `paidOutside` produces exactly the call
     sequence the engine produced BEFORE this change. The digests below were
     captured from the unchanged engine (git HEAD js/print-engine.js at
     47d5543) for five representative payslips: monthly, fortnightly, weekly,
     one with advance + loan + purchasing, and one with every attendance field
     null/absent. Set PAYSLIP_BASELINE_ENGINE=<path to an old print-engine.js>
     to ALSO compare the call sequences directly against that file.
   - only `paidOutside === true` switches the branch (the string "true", 1,
     false and absent all draw the ordinary page, call for call);
   - with the flag: the four attendance tiles and their heading are gone, the
     line "Paid outside the app on <paidOn>. Recorded by <name>." is drawn,
     nothing is drawn as "Present 0", and every later block (Earnings Summary,
     NET PAYABLE, footer) sits at exactly the y it has on an ordinary payslip;
   - null attendance fields never throw and never print;
   - hostile and over-long strings are only ever drawn as text, clipped to the
     block, and the page count stays at one.
   It cannot tell what the page LOOKS like: nothing here was printed.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const crypto=require('crypto');
const harness=require('./harness');
const {suite,ROOT}=harness;
const J=v=>JSON.stringify(v);

// A jsPDF stand-in that logs every call. Unknown methods are recorded and
// return the document so chaining works; the three that must return values
// (getTextWidth, splitTextToSize, getNumberOfPages) are real enough.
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
  d.text=function(t,x,y,o){rec('text',[...arguments]);(Array.isArray(t)?t:[t]).forEach(s=>texts.push({t:String(s),x,y,size,page}));return d;};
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

// ── representative payslips (fake people only; issuedDate fixed so the
//    header does not read today's date) ──────────────────────────────────────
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
// Captured from the UNCHANGED engine (git HEAD js/print-engine.js, 47d5543).
const GOLDEN={
  monthly:'93c392aa94dd6850',fortnightly:'305be140b73dedf4',weekly:'9d782c9f46ff771f',
  withDeductions:'8e9e229cae9e7cfb',noAttendance:'f01f2e3672909b6d'
};

const OUT=Object.assign({},CASES.noAttendance,{paidOutside:true,paidOn:'2026-11-20',paidBy:'Admin A',
  monthLabel:'1–15 Nov 2026',status:'paid'});
const has=(r,re)=>r.texts.some(t=>re.test(t.t));
const yOf=(r,re)=>{const t=r.texts.find(x=>re.test(x.t));return t?t.y:null;};

module.exports=async function(){
  const s=suite('payslip print: paid outside the app');
  const e=engine();

  s.section('GOLDEN: no paidOutside = the engine as it was');
  const base=process.env.PAYSLIP_BASELINE_ENGINE;
  for(const k of Object.keys(CASES)){
    const r=await printSlip(e,CASES[k]);
    s.eq(k+': the PDF is produced',r.r&&r.r.filename||null,'t.pdf');
    s.eq(k+': call sequence digest equals the captured one',digest(r.calls),GOLDEN[k]);
    if(base){
      const e2=engine(path.relative(ROOT,path.resolve(base)));
      const r2=await printSlip(e2,CASES[k]);
      s.ok(k+': identical to the baseline engine call for call ('+r.calls.length+' calls)',J(r.calls)===J(r2.calls));
    }
  }
  const mon=await printSlip(e,CASES.monthly);
  s.ok('the ordinary page still prints the attendance heading and the four tiles',
    has(mon,/^ATTENDANCE SUMMARY$/)&&has(mon,/^Present$/)&&has(mon,/^Late$/)&&has(mon,/^Absent$/));
  s.ok('and not the new block',!has(mon,/Paid outside the app/)&&!has(mon,/PAYMENT RECORD/));

  s.section('only paidOutside === true switches the branch');
  for(const [lbl,v] of [['"true"','true'],['1',1],['false',false],['null',null],['"yes"','yes'],['absent',undefined]]){
    const d=Object.assign({},CASES.monthly);
    if(v!==undefined)d.paidOutside=v;
    const r=await printSlip(e,d);
    s.eq('paidOutside '+lbl+': drawn exactly like the ordinary payslip',J(r.calls),J(mon.calls));
  }

  s.section('with the flag: label, no attendance, nothing else moved');
  const o=await printSlip(e,OUT);
  s.eq('one page',o.pages,1);
  s.ok('the line "Paid outside the app on 2026-11-20. Recorded by Admin A." is drawn',
    has(o,/^Paid outside the app on 2026-11-20\. Recorded by Admin A\.$/),J(o.texts.filter(t=>/outside/i.test(t.t)).map(t=>t.t)));
  s.ok('the attendance heading and all four tile labels are gone',
    !has(o,/ATTENDANCE/)&&!has(o,/^Present$/)&&!has(o,/^Late$/)&&!has(o,/^Late→Abs$/)&&!has(o,/^Absent$/));
  s.ok('no "0" attendance tile value is drawn',!o.texts.some(t=>t.t==='0'));
  const ordinary=await printSlip(e,Object.assign({},OUT,{paidOutside:undefined}));
  for(const [lbl,re] of [['Earnings Summary',/^Earnings Summary$/],['Gross Pay',/^Gross Pay$/],['NET PAYABLE',/^NET PAYABLE$/],
      ['the net figure',/^PKR 40,000$/],['the footer disclaimer',/computer-generated payslip/]]){
    const a=yOf(o,re),b=yOf(ordinary,re);
    s.ok(lbl+' is at the same y as on an ordinary payslip',a!==null&&a===b,a+' vs '+b);
  }
  s.eq('the header and the title block are the same calls up to the attendance block',
    J(o.calls.slice(0,o.calls.findIndex(c=>c.startsWith('text|')&&c.includes('PAYMENT RECORD')))),
    J(ordinary.calls.slice(0,ordinary.calls.findIndex(c=>c.startsWith('text|')&&c.includes('ATTENDANCE SUMMARY')))));
  s.ok('only ordinary jsPDF drawing methods are used (no image, no unknown call)',
    o.calls.every(c=>/^(setFont|setFontSize|setTextColor|setDrawColor|setFillColor|setLineWidth|text|rect|roundedRect|line|addPage|setPage|addFileToVFS|addFont|addImage|output|getFontList|setCharSpace|setLineHeightFactor|setProperties|getTextWidth)\|/.test(c)),
    Array.from(new Set(o.calls.map(c=>c.split('|')[0]))).join(','));

  s.section('the generic footer line: no "by <person>" under the flag (R2)');
  const foot=o.texts.filter(t=>/^Paid (on|outside the app on) /.test(t.t));
  s.ok('the footer reads "Paid outside the app on 2026-11-20" exactly',foot.some(t=>t.t==='Paid outside the app on 2026-11-20'),J(foot.map(t=>t.t)));
  s.ok('no drawn text starts "Paid on" or reads "Paid outside the app on <date> by <name>" (the recorder is in the PAYMENT RECORD block, and the header\'s own "Created ... by")',
    !o.texts.some(t=>/^Paid on /.test(t.t)||/^Paid outside the app on \S+ by /.test(t.t)),J(o.texts.filter(t=>/^Paid/.test(t.t)).map(t=>t.t)));
  s.ok('the PAYMENT RECORD block still names the recorder, once, as "Recorded by"',o.texts.filter(t=>/Recorded by Admin A/.test(t.t)).length===1);
  const fy=yOf(o,/^Paid outside the app on 2026-11-20$/),oy=yOf(ordinary,/^Paid on 2026-11-20 by Admin A$/);
  s.ok('the footer line sits at the same y as the ordinary "Paid on" line',fy!==null&&fy===oy,fy+' vs '+oy);
  s.ok('the ordinary payslip still reads "Paid on <date> by <name>"',has(ordinary,/^Paid on 2026-11-20 by Admin A$/)&&!has(ordinary,/Paid outside/));
  const fNoDate=await printSlip(e,Object.assign({},OUT,{paidOn:''}));
  s.ok('no date: no footer line is drawn, nothing dangling ("on", "undefined", "by")',
    !fNoDate.texts.some(t=>/^Paid (on|outside the app on)/.test(t.t)||/undefined|null/.test(t.t))&&has(fNoDate,/^Paid outside the app\. Recorded by Admin A\.$/),J(fNoDate.texts.map(t=>t.t).filter(t=>/Paid/.test(t))));
  const fHostile=await printSlip(e,Object.assign({},OUT,{paidOn:'<b>x</b>"\'',paidBy:'<i>y</i>'}));
  s.ok('hostile paidOn is drawn only as a string in the footer, and the name is not',
    fHostile.texts.some(t=>t.t==='Paid outside the app on <b>x</b>"\'')&&!fHostile.texts.some(t=>/^Paid on /.test(t.t)));

  s.section('optional pieces and null attendance');
  const noDate=await printSlip(e,Object.assign({},OUT,{paidOn:'',paidBy:''}));
  s.ok('no date and no name: "Paid outside the app." and nothing dangling',
    has(noDate,/^Paid outside the app\.$/)&&!noDate.texts.some(t=>/\bon\s*\.|Recorded by\s*\./.test(t.t)));
  const onlyName=await printSlip(e,Object.assign({},OUT,{paidOn:undefined}));
  s.ok('a name with no date: "Paid outside the app. Recorded by Admin A."',has(onlyName,/^Paid outside the app\. Recorded by Admin A\.$/));
  const withNote=await printSlip(e,Object.assign({},OUT,{paidOutsideNote:'  Bank   transfer\nref 12  '}));
  s.ok('the note is drawn on one line, whitespace collapsed',has(withNote,/^How it was paid: Bank transfer ref 12$/));
  s.ok('no note: no "How it was paid" line',!has(o,/How it was paid/));
  let threw=null,allNull;
  try{allNull=await printSlip(e,Object.assign({},COMMON,{paidOutside:true,monthLabel:'x',presentDays:null,lateDays:null,lateAbsentEquivalent:null,
    actualAbsentDays:null,workingDays:null,effectiveAbsentDays:null,dailyRate:null,earnings:[['Basic Salary',1000]],deductions:[],netPayable:1000,grossSalary:1000,
    status:'paid',paidOn:'2026-11-01',paidBy:'Admin A'}));}catch(x){threw=x;}
  s.ok('a payslip with every attendance field null does not throw',threw===null,threw&&String(threw));
  s.ok('and draws the block, not "null" or "NaN"',allNull&&has(allNull,/Paid outside the app on 2026-11-01/)&&!allNull.texts.some(t=>/null|NaN|undefined/.test(t.t)));
  let threw2=null;
  try{await printSlip(e,{paidOutside:true});}catch(x){threw2=x;}
  s.ok('a payslip that is nothing but the flag does not throw',threw2===null,threw2&&String(threw2));

  s.section('hostile and long strings are only drawn as text, clipped');
  const hostile='<img src=x onerror=alert(1)>"\'</script>';
  const h=await printSlip(e,Object.assign({},OUT,{paidBy:hostile,paidOn:hostile,paidOutsideNote:hostile}));
  s.ok('the markup appears only as a drawn string (no parsing, no throw)',h.texts.some(t=>t.t.indexOf('<img src=x onerror=alert(1)>')>=0));
  const longName='W'.repeat(400);
  const lg=await printSlip(e,Object.assign({},OUT,{paidBy:longName,paidOutsideNote:'n'.repeat(500)}));
  const msg=lg.texts.find(t=>/^Paid outside the app/.test(t.t));
  const note=lg.texts.find(t=>/^How it was paid/.test(t.t));
  const W=595.28-2*36-20; // content width less the 10pt padding either side (PRINT_LAYOUT: 36pt margins)
  s.ok('the line is cut with an ellipsis and fits the box',msg&&/…$/.test(msg.t)&&msg.t.length*msg.size*0.5<=W+0.001,msg&&msg.t.length+' chars, size '+msg.size);
  s.ok('the note is cut with an ellipsis and fits the box',note&&/…$/.test(note.t)&&note.t.length*note.size*0.5<=W+0.001,note&&note.t.length+' chars');
  s.eq('still one page',lg.pages,1);
  const nonString=await printSlip(e,Object.assign({},OUT,{paidBy:{a:1},paidOn:12345,paidOutsideNote:['x']}));
  s.ok('non-string values are drawn as strings, not crashes',has(nonString,/^Paid outside the app on 12345\. Recorded by \[object Object\]\.$/)&&has(nonString,/^How it was paid: x$/));

  return s;
};
