/* The printed vendor invoice: vinPdf (js/vendor-invoices.js) drawn by js/print-engine.js ('vendor-invoice') over the real jsPDF of the app (Helvetica: node has no Aptos). 1, 12 and 60 POs: nothing outside the page, no two words on each
   other, the head on every page, every PO once, the total and the signatures on the last page, no fill anywhere. Not proved: a printer.
   VINV_OUT=<folder> also writes the PDFs there, to look at. */
'use strict';
const fs=require('fs'),path=require('path'),harness=require('./harness');
const J=JSON.stringify,A0=x=>Buffer.from(x,'base64').toString('binary'),B0=x=>Buffer.from(x,'binary').toString('base64');

module.exports=async function(){
  const s=harness.suite('vendor-invoice-pdf');
  const app=harness.loadApp({files:['js/store-accounts.js','js/ma-core.js','js/vendor-pass.js','js/vendor-accounts-core.js','js/vendor-invoices.js','js/print-engine.js'],session:{u:'mustafa',name:'Mustafa'},globals:{console:{log(){},info(){},warn(){},error(){}},atob:A0,btoa:B0,Blob,fetch:async()=>({ok:false,status:404}),URL:{createObjectURL(){return'blob:x';},revokeObjectURL(){}}}});
  Object.assign(app.ctx.window,{atob:A0,btoa:B0,Blob,open:()=>null});
  app.run(fs.readFileSync(path.join(harness.ROOT,'assets/vendor/jspdf-2.5.1.umd.min.js'),'utf8'));
  app.run(`(function(){const Real=(window.jspdf||jspdf).jsPDF;window.__docs=[];window.jspdf={jsPDF:function(o){const d=new Real(o),pg=()=>d.internal.getCurrentPageInfo().pageNumber;d.__t=[];d.__f=[];const t=d.text.bind(d),r=d.rect.bind(d),f=d.setFillColor.bind(d);
    d.text=(x,a,b,op)=>{[].concat(x).forEach(v=>{const w=d.getTextWidth(String(v)),al=op&&op.align,x0=al==='right'?a-w:al==='center'?a-w/2:a;d.__t.push({t:String(v),x0,x1:x0+w,y:b,p:pg(),z:d.getFontSize()});});return t(x,a,b,op);};
    d.rect=(a,b,w,h,st)=>{d.__f.push(st);return r(a,b,w,h,st);};window.__docs.push(d);return d;}};})()`);
  const book=(n,x)=>{
    const lines=Object.fromEntries(Array.from({length:n},(_,i)=>['PO-'+(100+i)+'-printing',{po:'PO-'+(100+i),job:'printing',date:'2026-12-'+String(1+i%28).padStart(2,'0'),article:i%5?'GST10'+i:'STUDIO HOODIE | NAVY',articleName:i%5?'Relaxed Heavyweight Pocket Tee | Washed Black '+i:'Studio Hoodie | Navy',pieces:120+i,rate:62.5,amount:7500,adjust:i%4?0:-438,
      adjusts:i%4?[]:[{amount:-438,note:'4 damaged, 3 missing, the vendor agreed on the phone'}],paid:i%6?0:2000,due:7500-(i%4?0:438)-(i%6?0:2000),out:i%3?{sent:120,back:113,damaged:4,missing:3,done:true}:null,cut:true,inApp:true,gone:''}]));
    const inv=Object.assign({kind:'invoice',no:'AP-2612-001',vendor:'V',date:'2026-12-31',amount:Object.values(lines).reduce((t,l)=>t+l.due,0),old:13000,range:{from:'2026-12-01',to:'2026-12-31'},status:'open',by:'mustafa',ts:1,rev:1,edits:[],lines},x);
    return[inv,[{kind:'vendor',no:'V',name:'Asghar Printing',names:[]},{no:'P',kind:'payment',date:'2026-12-31',method:'bank'},inv]];
  };
  const print=async(n,x,name,more)=>{const [inv,b]=book(n,x);if(more)more(inv,b);app.ctx.D=[inv,b,b.lines||[]];await app.run(`window.printDocument({type:'vendor-invoice',data:vinPdf(D[0],{book:D[1],lines:D[2],who:u=>u==='mustafa'?'Mustafa':u}),filename:'x.pdf'})`);
    const d=app.run('window.__docs[window.__docs.length-1]');if(process.env.VINV_OUT)fs.writeFileSync(path.join(process.env.VINV_OUT,name+'.pdf'),Buffer.from(d.output('arraybuffer')));return{d,T:d.__t,pages:d.getNumberOfPages(),has:t=>d.__t.filter(v=>v.t.includes(t)).map(v=>v.p)};};
  const faults=d=>{const bad=[];d.__t.forEach((a,i)=>{if(a.x0<35||a.x1>560||a.y<20||a.y>812)bad.push('outside: '+a.t);d.__t.slice(i+1).forEach(b=>{if(a.p===b.p&&Math.abs(a.y-b.y)<Math.min(a.z,b.z)*.75&&a.x0<b.x1-.5&&b.x0<a.x1-.5)bad.push(a.t+' on '+b.t);});});return bad;};
  for(const [n,pages] of [[1,1],[12,1],[60,4]]){
    s.section(n+(n===1?' PO':' POs'));
    const r=await print(n,{},'invoice-'+n);
    s.eq('nothing outside the page or on something else',J(faults(r.d)),'[]');
    s.ok(`pages: ${r.pages}`,n===60?r.pages>=pages:r.pages<=2);
    s.eq('every PO once',Array.from({length:n},(_,i)=>r.T.filter(t=>t.t==='PO-'+(100+i)).length).every(c=>c===1),true);
    s.eq('the head on every page that has rows',J([...new Set(r.has('Due (Rs)'))]),J([...new Set(r.T.filter(t=>/^PO-\d/.test(t.t)).map(t=>t.p))]));
    s.eq('total and signatures together on the last page',J([r.has('Total to pay'),r.has('For Groovy')]),J([[r.pages],[r.pages]]));
    s.ok('the total never stands alone on a page',r.T.some(t=>t.p===r.pages&&/^PO-\d/.test(t.t)));
    s.ok('page x of y, the number, the dates in words',r.has(`Page ${r.pages} of ${r.pages}`).length===1&&r.has('AP-2612-001').length>=r.pages&&r.has('1 Dec to 31 Dec 2026').length===1);
    s.ok('no fill: it is for a black and white printer',!r.d.__f.some(x=>/F/.test(x||'')));
    s.ok('the adjustment with its reason, the pieces that came back, the old balance beside the total',r.has('Take off Rs 438: 4 damaged').length>0&&(n===1||r.has('113 of 120 back, 4 damaged, 3 missing').length>0)&&r.has('Not in this total: Rs 13,000').length===1);
    s.eq('a product known by name only has no code line',r.T.some(t=>/STUDIO HOODIE/.test(t.t)),false);
  }
  s.section('states');
  const paid=await print(2,{status:'paid',payment:'P',edits:[{at:Date.UTC(2026,11,31),before:{}}]},'invoice-paid'),off=await print(2,{status:'void',voidReason:'Wrong dates'},'invoice-cancelled');
  s.ok('paid: the day and the way, and the version',paid.has('PAID on 31 Dec 2026, bank transfer').length===1&&paid.has('Version 2, 31 Dec 2026').length===1&&!faults(paid.d).length,J(faults(paid.d)));
  const wait=await print(2,{},'invoice-not-back',(inv,b)=>{Object.values(inv.lines).forEach(l=>{l.cut=false;l.out=null;});b.lines=[{id:'PO-90-printing',vendor:'V',left:4500,day:'2026-11-20'}];});
  s.ok('work not back, the old balance and older POs, each on its line',wait.has('is for work that is not back yet').length===1&&wait.has('Not in this total: Rs 13,000').length===1&&wait.has('Older unpaid POs, not on this invoice: Rs 4,500').length===1&&wait.has('Not cut yet').length===2&&!faults(wait.d).length,J([faults(wait.d),wait.T.map(t=>t.t)]));
  s.ok('cancelled: why',off.has('CANCELLED. Wrong dates').length===1);
  return s;
};
