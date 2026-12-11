/* Gate pass PDF, Phase 2 (Dec 2026): js/gatepass.js generateGPPdf -> printDocument -> _renderGatePass.
   Driven THROUGH generateGPPdf (never the engine alone: the old override of gpType hid every table bug).
   Held here:
   - the true type reaches the engine, so fabric / item / garments / sale / return-to-vendor / fabric issue
     each print their own banner and table;
   - the page rule: up to GP_PDF_ONE_PAGE_LINES (10) lines = exactly ONE page for every type; more lines may
     continue, with the table head repeated, the GP number and "Page n of N" on every page, and the TOTAL
     strip and signature blocks on the LAST page only; nothing drawn outside the page; no two words overlap;
   - English only: no Urdu character is drawn, urduLevel is 'none', the Urdu font is never requested and the
     real PDF holds no Urdu font; no Urdu-script character remains in the gate pass print code;
   - the sale facts (customer, phone, rate, amount, paid into) are drawn from what the pass STORES, and a pass
     with no sale object prints none;
   - every other print variant renders call-for-call as before (golden digests from origin/main);
   - the same fixtures through the REAL vendored jsPDF give the real page counts.
   It cannot tell what the page looks like on paper: the PDFs were rendered to images and looked at, not seen
   on a printer. Real fonts (Aptos) are not used in node; the real run is the Helvetica path. */
'use strict';
const fs=require('fs'),path=require('path');
const harness=require('./harness');
const {suite,ROOT}=harness;
const J=v=>JSON.stringify(v);
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const ARABIC=/[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/;
const FAKE=`__docs=[];
FakePDF=function(opts){
  let W=595.28,H=841.89;
  const d=this;let page=1,pages=1,size=16,style='normal',ink='0,0,0';
  d.log={text:[],rect:[],line:[],pages:1};
  d.internal={pageSize:{getWidth:()=>W,getHeight:()=>H}};
  d.addPage=()=>{pages++;page=pages;d.log.pages=pages;return d;};
  d.setPage=p=>{page=p;return d;};
  d.getNumberOfPages=()=>pages;
  d.setFont=(f,s)=>{style=s||'normal';return d;};
  d.setFontSize=s=>{size=s;return d;};
  d.setTextColor=(r,g,b)=>{ink=[r,g,b].join(',');return d;};
  ['setDrawColor','setLineWidth','setFillColor','addFileToVFS','addFont','roundedRect'].forEach(k=>{d[k]=function(){return d;};});
  d.getTextWidth=t=>String(t).length*size*0.5;
  d.splitTextToSize=(t,w)=>[String(t)];
  d.text=(t,x,y,o)=>{(Array.isArray(t)?t:[t]).forEach((s,i)=>{d.log.text.push({t:String(s),x,y:y+i*size*1.15,page,size,style,align:o&&o.align||'left',w:String(s).length*size*0.5});});return d;};
  d.rect=(x,y,w,h,st)=>{d.log.rect.push({x,y,w,h,st:st||'',page});return d;};
  d.line=(x1,y1,x2,y2)=>{d.log.line.push({x1,y1,x2,y2,page});return d;};
  d.output=()=>({size:4096,fake:true});
  d.save=()=>{};
  __docs.push(d);
};
window.jspdf={jsPDF:FakePDF};
window.open=u=>{if(u)return null;return {closed:false,location:null,document:{open(){},write(){},close(){}},close(){this.closed=true;}};};`;

function app(){
  const globals={console:{log(){},info(){},error(){},warn(){}},URL:{createObjectURL(){throw new TypeError('x');},revokeObjectURL(){}}};
  const a=harness.loadApp({files:['js/print-engine.js','js/gatepass.js'],currentPage:'dashboard',globals});
  a.run(FAKE);
  a.run('var allPasses=[];window.allPasses=allPasses;');
  return a;
}
async function gen(a,pass){
  a.run('allPasses.length=0;allPasses.push('+J(pass)+')');
  const n=a.run('__docs.length');
  await a.run('window.generateGPPdf('+J(pass.id)+')');
  return a.run('__docs['+n+']');
}
const page=(d,p)=>d.log.text.filter(t=>t.page===p);
const T=d=>d.log.text.map(t=>t.t);
const H_=595.28,W_=841.89;
function edges(t){const x0=t.align==='right'?t.x-t.w:t.align==='center'?t.x-t.w/2:t.x;return [x0,x0+t.w];}
/* every word on the page, inside the margins; no two words overlapping */
function geometry(d){
  const bad=[];
  d.log.text.forEach(t=>{const [x0,x1]=edges(t);if(x0<35.5||x1>559.5||t.y<0||t.y>H_*0+842)bad.push('outside '+t.t+'@'+Math.round(x0)+'-'+Math.round(x1)+','+Math.round(t.y));});
  for(let p=1;p<=d.log.pages;p++){
    const L=page(d,p);
    for(let i=0;i<L.length;i++)for(let j=i+1;j<L.length;j++){
      const a=L[i],b=L[j];
      if(Math.abs(a.y-b.y)>Math.min(a.size,b.size)*0.8)continue;
      const [a0,a1]=edges(a),[b0,b1]=edges(b);
      if(a0<b1-0.5&&b0<a1-0.5)bad.push('overlap '+a.t+' | '+b.t+' p'+p);
    }
  }
  d.log.rect.forEach(r=>{if(r.y+r.h>842.5||r.x<35||r.x+r.w>560)bad.push('rect '+J([r.x,r.y,r.w,r.h]));});
  return bad;
}
const BASE={id:'GP-401',ts:1,name:'Abbas',issuer:'Abbas',article:'Tee',spec:'Spec',dest:'FebKnit',date:'2026-12-01',time:'10:30'};
const sizes=n=>Array.from({length:n},(_,i)=>({size:'S'+(i+1),bundles:[10,10,5],bundleCount:3,units:25}));
const garments=(n,x)=>Object.assign({},BASE,{id:'GP-402',gpType:'garments',gpReason:'process',expectReturn:true,expectedBack:'2026-12-10',items:sizes(n),totalUnits:25*n,totalBundles:3*n,boras:'2'},x||{});
const fabOut=(x)=>Object.assign({},BASE,{id:'GP-403',gpType:'fabric',gpReason:'process',fabricUnit:'kg',fabricQty:40,rollsCount:3,rollCodes:['R1','R2','R3'],fabricType:'Jersey',fabricGsm:220,fabricColor:'Black',expectReturn:true,expectedBack:'2026-12-09'},x||{});
const fabIssue=(n,x)=>Object.assign({},BASE,{id:'GP-404',gpType:'fabric',poId:'488',articleName:'Racer Jacket',articleCode:'GO007',cutMaster:'Alam',spec:'PO PO-488 · GO007 · 12 rolls',dest:'Factory',fabricUnit:'kg',fabricQty:80*n,fabricUsed:80*n,rollsCount:3*n,rollCodes:Array.from({length:3*n},(_,i)=>'BLK-01-R'+(i+1)),
  fabrics:Array.from({length:n},(_,i)=>({inventoryKey:'k'+i,fabType:'Fleece',gsm:350,color:'C'+i,unit:'kg',rollCodes:['a'],rollsCount:3,weight:80})),fabricCount:n,
  sizeBreakdown:[{size:'S',bundles:[5,5],bundleCount:2,qty:10},{size:'M',bundles:[10],bundleCount:1,qty:10}],cutQty:20,totalBundles:3,avgConsumption:1.5,consumptionUnit:'kg',partialRolls:[{rollCode:'R9',weightBefore:20,usedWeight:5,unit:'kg'}],ribType:'Rib',ribGsm:280,ribColor:'Black',ribRollCodes:['RB1'],ribRolls:1,ribWeight:4,boras:'0',items:[],totalUnits:20},x||{});
const itemPass=(n,x)=>Object.assign({},BASE,{id:'GP-405',gpType:'item',gpReason:'process',expectReturn:true,expectedBack:'2026-12-12',assetItems:Array.from({length:n},(_,i)=>({name:'Machine '+(i+1),qty:i+1,returnable:i%2===0})),totalUnits:n*(n+1)/2,items:[]},x||{});
const sale=(base,x)=>Object.assign({},base,{id:'GP-406',gpReason:'sale',expectReturn:false,dest:'Ali Traders',sale:{customer:'Ali Traders',phone:'0300-0000000',rate:250,amount:10000,account:'cash',unit:'pcs'}},x||{});
const LONG='LONG '.repeat(80).trim();
const L=a=>a.find(t=>t.t&&1);

module.exports=async function(){
  const s=suite('gatepass-pdf');
  const a=app();

  /* ───────── 1. the true type reaches the engine: banner + table per kind ───────── */
  s.section('banner and table per pass kind, through generateGPPdf');
  {
    const cases=[
      ['fabric issue',fabIssue(2),'FABRIC ISSUE · TO CUTTING',['Fabric','Rolls','Weight','Rib — Rib 280gsm Black'].concat(['TOTAL WEIGHT','CUT QTY','BUNDLES']),['FABRIC-IN']],
      ['outward fabric',fabOut(),'GATE PASS · FABRIC OUT · FOR PROCESS',['Fabric','Jersey 220gsm Black','3 rolls','40 kg','TOTAL WEIGHT','ROLLS'],['FABRIC-IN','FABRIC ISSUE']],
      ['item',itemPass(3),'GATE PASS · ITEMS OUT · FOR PROCESS',['Item','Returnable','Machine 1','Machine 2','Yes','No','TOTAL QTY','RETURNABLE LINES','2 of 3'],['FABRIC']],
      ['garments',garments(3),'GATE PASS · GARMENTS OUT · FOR PROCESS',['Size','Bundles','Units','S1','10-10-5','TOTAL UNITS','TOTAL BUNDLES','BORAS'],['FABRIC']],
      ['return to vendor',fabOut({id:'GP-407',gpReason:'return_vendor',sourceVendor:'Mills Ltd',expectReturn:false}),'GATE PASS · FABRIC OUT · RETURN TO VENDOR',['RETURN TO VENDOR','Mills Ltd'],[]],
      ['sale (garments)',sale(garments(2)),'GATE PASS · SALE · GARMENTS',['CUSTOMER','Ali Traders','CUSTOMER PHONE','0300-0000000','PAID INTO','Cash','RATE','Rs 250 / pcs','AMOUNT (Rs)','Rs 10,000'],['EXPECTED BACK']],
      ['sale (fabric)',sale(fabOut(),{sale:{customer:'Ali Traders',phone:'',rate:300,amount:12000,account:'mcb',unit:'kg'}}),'GATE PASS · SALE · FABRIC',['Rs 300 / kg','Rs 12,000','MCB'],[]]
    ];
    for(const [name,pass,banner,has,hasNot] of cases){
      const d=await gen(a,pass);
      const tx=T(d);
      s.ok(name+': banner is "'+banner+'"',tx.includes(banner),J(tx.filter(t=>/GATE PASS|FABRIC ISSUE/.test(t))));
      has.forEach(h=>s.ok(name+': prints '+h,tx.includes(h)||tx.some(t=>t.indexOf(h)===0),h));
      hasNot.forEach(h=>s.ok(name+': does not print '+h,!tx.some(t=>t.indexOf(h)>=0)));
      s.ok(name+': the GP number is drawn',tx.includes(pass.id));
      s.eq(name+': one page',d.log.pages,1);
      s.eq(name+': geometry (inside the page, no overlapping words)',J(geometry(d)),'[]');
    }
    s.ok('the banner of an outward fabric pass never says FABRIC-IN (the old override)',!T(await gen(a,fabOut())).some(t=>/FABRIC-IN/i.test(t)));
    // unknown / missing gpType: read from the fields, never "outward" by default
    const leg=await gen(a,Object.assign({},BASE,{id:'GP-408',items:[{size:'M',units:10}]}));
    s.ok('a legacy pass with no gpType but size rows prints the garments table',T(leg).includes('Size')&&T(leg).includes('M'));
    const gNoSize=T(await gen(a,Object.assign({},BASE,{id:'GP-411',gpType:'garments',gpReason:'other',items:[{units:12,bundles:[12],bundleCount:1}]})));
    s.ok('a garments pass whose rows carry no size still prints the garments table and banner (the stored type wins)',gNoSize.includes('GATE PASS · GARMENTS OUT')&&gNoSize.includes('Bundles'));
    s.ok('one roll is singular in the fabric row',T(await gen(a,fabOut({rollsCount:1,rollCodes:['R1']}))).includes('1 roll'));
    const bare=await gen(a,Object.assign({},BASE,{id:'GP-409'}));
    s.eq('a pass with nothing but the basics still prints (one page)',bare.log.pages,1);
    s.ok('no sale object: no rate / amount / customer phone drawn',!T(await gen(a,garments(2))).some(t=>/AMOUNT|RATE|CUSTOMER/.test(t)));
  }

  /* ───────── 2. what is stored is printed; nothing invented ───────── */
  s.section('every stored field that matters is printed; empty ones are not invented');
  {
    const d=await gen(a,fabIssue(1));const tx=T(d);
    ['Racer Jacket','GO007','PO-488','Alam','Factory','01 - 12 - 2026','10:30 AM'].forEach(v=>s.ok('fabric issue prints '+v,tx.includes(v)||tx.some(t=>t===v),v));
    s.ok('the avg consumption',tx.includes('1.5 kg / pc'));
    s.ok('roll codes (3) and the rib roll codes',tx.some(t=>/BLK-01-R1, BLK-01-R2/.test(t))&&tx.some(t=>/RB1/.test(t)));
    s.ok('part rolls and cut by size',tx.some(t=>/R9: 5 of 20 kg/.test(t))&&tx.some(t=>/^S 10 \(2 bundles\), M 10 \(1 bundle\)/.test(t)));
    s.ok('"1 roll" is singular',tx.includes('1 roll'));
    const g=T(await gen(a,garments(2)));
    s.ok('expected back, with the date',g.includes('Yes — by 10 - 12 - 2026'));
    s.ok('a one-way pass says so',T(await gen(a,garments(2,{expectReturn:false}))).includes('No (one way)'));
    s.ok('no vehicle / driver / receiver value is invented: only blank writing lines',!g.some(t=>/vehicle: [A-Za-z0-9]/i.test(t))&&g.some(t=>/Vehicle:/.test(t)));
    s.ok('Issued by name is prefilled; Received by name stays blank',g.includes('Name: Abbas')&&g.filter(t=>/^Name: _+$/.test(t)).length===2);
    const nz=T(await gen(a,Object.assign(garments(2),{boras:'0',remarks:'Handle with care'})));
    s.ok('remarks are printed when stored, boras 0 is not',nz.includes('Handle with care')&&!nz.includes('BORAS'));
  }

  /* ───────── 3. the page rule ───────── */
  s.section('up to 10 lines = exactly one page, for every type (worst-case text)');
  {
    const wc=(x)=>Object.assign({article:LONG,spec:LONG,dest:LONG,purpose:LONG,remarks:LONG,issuer:LONG,name:LONG},x||{});
    const kinds={
      garments:n=>wc(garments(n,{items:sizes(n).map(it=>Object.assign(it,{bundles:Array.from({length:80},()=>12),bundleCount:80,units:960}))})),
      fabricOut:n=>wc(fabOut({fabrics:Array.from({length:n},(_,i)=>({fabType:'Jersey '+LONG,gsm:220,color:'Black',rollsCount:3,weight:30,unit:'kg'})),rollCodes:Array.from({length:30},(_,i)=>'ROLLCODE-0001-'+String(i).padStart(2,'0'))})),
      fabricIssue:n=>wc(fabIssue(Math.max(1,n-1),{cutMaster:LONG,articleName:LONG,rollCodes:Array.from({length:30},(_,i)=>'BLKFLC350-01-R'+String(i).padStart(2,'0')),sizeBreakdown:Array.from({length:30},(_,i)=>({size:'XL'+i,bundleCount:9,qty:99})),partialRolls:Array.from({length:40},(_,i)=>({rollCode:'PR'+i,weightBefore:20,usedWeight:5,unit:'kg'}))})),
      item:n=>wc(itemPass(n,{assetItems:Array.from({length:n},(_,i)=>({name:LONG,qty:99999,returnable:true}))})),
      saleGarments:n=>wc(sale(garments(n))),
      other:n=>wc(Object.assign({},BASE,{id:'GP-410',items:Array.from({length:n},(_,i)=>({article:LONG,spec:LONG,units:i,weight:i}))}))
    };
    for(const k of Object.keys(kinds)){
      for(const n of [1,5,10]){
        const d=await gen(a,kinds[k](n));
        const lines=k==='fabricIssue'?Math.max(1,n-1)+1:n;   // the issue adds its rib row
        s.eq(k+': '+n+' lines (worst-case text) -> ONE page',d.log.pages,lines<=10?1:d.log.pages);
        s.ok(k+': '+n+' lines — geometry clean',geometry(d).length===0,geometry(d).slice(0,3).join(' | '));
      }
    }
    const d10=await gen(a,kinds.garments(10));
    s.eq('exactly 10 size rows = one page, with TOTAL and all three signature boxes on it',[d10.log.pages,T(d10).includes('TOTAL UNITS'),T(d10).includes('Gate Guard'),T(d10).includes('Received by')].join(),'1,true,true,true');
    const d11=await gen(a,garments(11));
    s.ok('11 lines are allowed to continue (the rule is "up to 10")',d11.log.pages>=1);
  }
  s.section('more than 10 lines: head repeats, GP number and Page n of N on every page, TOTAL + signatures on the last page only');
  {
    for(const [name,mk,n] of [['garments',garments,25],['garments',garments,60],['garments',garments,11],['item',itemPass,25],['fabric issue',fabIssue,25],['fabric out',x=>fabOut({fabrics:Array.from({length:x},(_,i)=>({fabType:'Jersey',gsm:220,color:'C'+i,rollsCount:2,weight:10,unit:'kg'}))}),25],['sale',x=>sale(garments(x)),40]]){
      const d=await gen(a,mk(n));
      const N=d.log.pages;
      s.ok(name+' '+n+' lines: '+N+' pages (more than one at 25+)',n<25||N>1,String(N));
      s.eq(name+' '+n+': geometry',J(geometry(d)),'[]');
      let allOk=true,why=[];
      for(let p=1;p<=N;p++){
        const tx=page(d,p).map(t=>t.t);
        if(!tx.includes('GP-4'+({garments:'02',item:'05','fabric issue':'04','fabric out':'03',sale:'06'}[name]))){allOk=false;why.push('p'+p+' no GP number');}
        if(!tx.includes('Page '+p+' of '+N)){allOk=false;why.push('p'+p+' no Page n of N');}
        const rows=page(d,p).filter(t=>/^\d+$/.test(t.t)&&Math.abs(t.x-41)<0.01).length;
        const hasHead=tx.includes('#');
        if(rows&&!hasHead){allOk=false;why.push('p'+p+' rows without head');}
        const tot=tx.some(t=>/^TOTAL /.test(t)),sig=tx.includes('Gate Guard');
        if(p<N&&(tot||sig)){allOk=false;why.push('p'+p+' has TOTAL/signatures before the last page');}
        if(p===N&&!(tot&&sig&&tx.includes('Issued by')&&tx.includes('Received by'))){allOk=false;why.push('last page misses TOTAL/signatures');}
        if(p>1&&!tx.includes('Gate Pass — continued')){allOk=false;why.push('p'+p+' no continued head');}
      }
      s.ok(name+' '+n+': head repeats, GP number + "Page n of N" on every page, TOTAL + signatures last page only',allOk,why.join('; '));
      const nums=d.log.text.filter(t=>/^\d+$/.test(t.t)&&Math.abs(t.x-41)<0.01&&t.align==='left').map(t=>+t.t);
      s.ok(name+' '+n+': every line printed once, in order, '+n+' of them',nums.length===(name==='fabric issue'?n+1:n)&&nums.every((v,i)=>v===i+1),nums.length+':'+nums.slice(0,5));
    }
    const d=await gen(a,garments(11));
    s.ok('the last page of a spilled pass still carries rows (not a page of only signatures)',(()=>{const N=d.log.pages;return N===1||page(d,N).some(t=>/^\d+$/.test(t.t)&&Math.abs(t.x-41)<0.01);})());
  }

  s.section('roll codes: ALL are printed, never truncated; above 30 they continue onto further pages');
  {
    const codes=n=>Array.from({length:n},(_,i)=>'BLKFLC350-01-R'+String(i+1).padStart(3,'0'));
    const drawn=d=>{const txt=d.log.text.map(t=>t.t).join(' ');return txt;};
    for(const n of [1,18,30,31,60,200]){
      const d=await gen(a,fabOut({rollCodes:codes(n),rollsCount:n}));
      const txt=drawn(d);
      const all=codes(n).every(c=>txt.includes(c));
      s.ok(n+' roll codes: every one is drawn',all&&!/\+\d+ more/.test(txt),String(n));
      s.eq(n+' roll codes: geometry',J(geometry(d)),'[]');
      if(n<=30)s.eq(n+' roll codes (one line): ONE page',d.log.pages,1);
      else if(n>=200)s.ok(n+' roll codes: continues onto '+d.log.pages+' pages',d.log.pages>1,String(d.log.pages));
      const N=d.log.pages;
      s.ok(n+' roll codes: TOTAL and signatures on the last page only',page(d,N).some(t=>t.t==='Gate Guard')&&d.log.text.filter(t=>t.t==='Gate Guard').length===1);
    }
    const rib=await gen(a,fabIssue(1,{ribRollCodes:codes(5)}));
    s.ok('rib roll codes are printed in full too',codes(5).every(c=>drawn(rib).includes(c)));
  }

  s.section('units: a goods pass draws the unit it stores (pcs default); stored values are never rewritten');
  {
    const m=T(await gen(a,garments(2,{qtyUnit:'m'})));
    s.ok('metres: head "Qty (m)", total label and value in metres',m.includes('Qty (m)')&&m.includes('TOTAL LENGTH')&&m.includes('50 m'),J(m.filter(t=>/Qty|TOTAL|^50/.test(t))));
    const k=T(await gen(a,itemPass(2,{qtyUnit:'kg'})));
    s.ok('kg items: Qty (kg) and the total in kg',k.includes('Qty (kg)')&&k.includes('3 kg'));
    const p=T(await gen(a,garments(2)));
    s.ok('no qtyUnit = pcs: Units and TOTAL UNITS as before',p.includes('Units')&&p.includes('TOTAL UNITS')&&p.includes('50'));
    // GP-272 shape: metre goods stored as pcs (15 "Meter" rows) — drawn as stored
    const g272=garments(15,{id:'GP-272',items:Array.from({length:15},(_,i)=>({size:'Meter',bundles:[60.75+i],bundleCount:1,units:60.75+i})),totalUnits:1010.75,totalBundles:15});
    const d=await gen(a,g272);
    s.ok('GP-272 shape: 15 Meter rows, decimals and the total as stored (in pcs)',T(d).filter(t=>t==='Meter').length===15&&T(d).includes('60.75')&&T(d).includes('1010.75')&&T(d).includes('Units'));
    s.eq('GP-272 shape: geometry',J(geometry(d)),'[]');
    s.eq('the stored pass was not changed by printing',a.run('allPasses[0].items[0].units'),60.75);
  }

  /* ───────── 4. English only ───────── */
  s.section('English only: no Urdu drawn, level none, the Urdu font never requested');
  {
    const e=app();
    e.state.fetches.length=0;
    const d=await gen(e,garments(3));
    const all=[garments(3),fabOut(),fabIssue(2),itemPass(2),sale(garments(2))];
    let urdu=0;
    for(const p of all){const x=await gen(e,p);urdu+=x.log.text.filter(t=>ARABIC.test(t.t)).length;}
    s.eq('no Arabic-script character is drawn on any kind of pass',urdu,0);
    s.eq('the doc was built at urdu level none',e.run('__docs[__docs.length-1].__groovyUrduLevel'),'none');
    s.ok('the footer is the English one, per page',T(d).some(t=>/^GROOVY · Gate Pass · Internal Use Only · Confidential$/.test(t))&&!T(d).some(t=>/\|\s*$/.test(t)));
    s.ok('the Urdu font (Jameel Noori) is never requested',!e.state.fetches.some(f=>/Jameel|Nastaleeq/i.test(f.url)),e.state.fetches.map(f=>f.url).join(','));
    const f2=app();f2.state.fetches.length=0;
    f2.run('allPasses.length=0;allPasses.push('+J(garments(2))+')');
    await f2.run("window.printDocument({type:'gate-pass',data:Object.assign({},allPasses[0],{documentNumber:'GP-402',urduLevel:'full'})})");
    s.ok('a caller asking for urduLevel full still never fetches the Urdu font',!f2.state.fetches.some(f=>/Jameel|Nastaleeq/i.test(f.url))&&f2.run('__docs[__docs.length-1].__groovyUrduLevel')==='none');
    s.eq('the per-type default is none',a.run("_PRINT_URDU_DEFAULTS['gate-pass']"),'none');
    // source invariants
    const eng=read('js/print-engine.js'),gp=read('js/gatepass.js'),fab=read('js/fabric.js');
    const seg=eng.slice(eng.indexOf('/* ── Gate Pass variant'),eng.indexOf('/* ── Payslip variant'));
    s.ok('the gate pass print code in print-engine.js holds no Urdu-script character',seg.length>5000&&!ARABIC.test(seg),'len '+seg.length);
    const gseg=gp.slice(gp.indexOf('// ── PDF: gate pass ──'),gp.indexOf('// ── PDF: Vendor Job Sheet'));
    s.ok('generateGPPdf and its helpers hold no Urdu-script character',gseg.length>1000&&!ARABIC.test(gseg));
    s.ok('js/fabric.js holds no Urdu-script character (its gate pass parts)',!ARABIC.test(fab));
    s.ok('the footer Urdu line of the Gate Pass type is gone from the engine table',!/'Gate Pass':\s*'[^']*[؀-ۿ]/.test(eng));
    s.ok("printDocument forces 'none' for gate-pass (no more forced 'full')",/if \(type === 'gate-pass'\) urduLevel = 'none'/.test(eng)&&!/gate-pass'\) urduLevel = 'full'/.test(eng));
    s.ok("generateGPPdf asks urduLevel 'none' and no longer overwrites gpType with fabric-in / outward",/urduLevel:'none'/.test(gseg)&&!/gpType:\(gp\.gpType|gpType:'fabric-in'|gpType:'outward'/.test(gseg)&&/gpType:_gpPdfType\(gp\)/.test(gseg));
    s.ok('the engine still hands the record straight to the variant (fabric.test.js contract)',/type:'gate-pass',data:Object\.assign\(\{\},gp,/.test(gp));
  }

  /* ───────── 5. addPage only in the pagination loop; the threshold is one named constant ───────── */
  s.section('structure');
  {
    const eng=read('js/print-engine.js');
    const seg=eng.slice(eng.indexOf('/* ── Gate Pass variant'),eng.indexOf('/* ── Payslip variant'));
    s.eq('GP_PDF_ONE_PAGE_LINES is declared once, as 10',(seg.match(/const GP_PDF_ONE_PAGE_LINES = 10;/g)||[]).length,1);
    s.eq('addPage is called once in the gate pass code (the pagination loop)',(seg.match(/doc\.addPage\(\)/g)||[]).length,1);
    s.eq('the constant is exported to the one-page decision only',(seg.match(/GP_PDF_ONE_PAGE_LINES/g)||[]).length,3);   // declaration + comment mention + the use
  }

  /* ───────── 6. other print variants render exactly as before ───────── */
  s.section('golden: every other print variant renders call-for-call as on origin/main before this change');
  {
    const gold=JSON.parse(read('tests/fixtures/print-variants-golden.json')).digests;
    const now=await require('./gp-pdf-digest').digestAll();
    if(process.env.GP_WRITE_GOLDEN==='1'){fs.writeFileSync(path.join(ROOT,'tests/fixtures/print-variants-golden.json'),JSON.stringify({capturedFrom:'regenerated',digests:now},null,1)+'\n');}
    Object.keys(gold).forEach(k=>s.eq('variant '+k+' is byte-for-byte the same draw calls',now[k],gold[k]));
    s.eq('and no variant was added or lost from the golden set',J(Object.keys(now).sort()),J(Object.keys(gold).sort()));
  }

  /* ───────── 7. the REAL vendored jsPDF ───────── */
  s.section('real jsPDF (Helvetica path): real page counts, no Urdu font in the file');
  {
    const A0=x=>Buffer.from(x,'base64').toString('binary'),B0=x=>Buffer.from(x,'binary').toString('base64');
    const requested=[];
    const r=harness.loadApp({files:['js/print-engine.js','js/gatepass.js'],currentPage:'dashboard',globals:{console:{log(){},info(){},error(){},warn(){}},URL:{createObjectURL(){throw new TypeError('x');},revokeObjectURL(){}},atob:A0,btoa:B0,Blob,
      fetch:async(u)=>{requested.push(String(u));return{ok:false,status:404};}}});
    r.ctx.window.atob=A0;r.ctx.window.btoa=B0;r.ctx.window.Blob=Blob;
    r.run(read('assets/vendor/jspdf-2.5.1.umd.min.js'));
    r.run("window.jspdf=window.jspdf||{jsPDF:(window.jsPDF||(typeof jspdf!=='undefined'&&jspdf.jsPDF))};");
    r.run(`(function(){const Real=window.jspdf.jsPDF;window.__docs=[];__docs=window.__docs;
      window.jspdf={jsPDF:function(o){const d=new Real(o);d.__t=[];const t=d.text.bind(d);d.text=function(s,x,y,op){(Array.isArray(s)?s:[s]).forEach(v=>d.__t.push({t:String(v),x,y,p:d.internal.getCurrentPageInfo().pageNumber,w:d.getTextWidth(String(v)),align:op&&op.align||'left',size:d.getFontSize()}));return t(s,x,y,op);};window.__docs.push(d);return d;}};
      window.open=u=>{if(u)return null;return {closed:false,location:null,document:{open(){},write(){},close(){}},close(){}};};})();
      var allPasses=[];window.allPasses=allPasses;`);
    const real=async(p)=>{
      r.run('allPasses.length=0;allPasses.push('+J(p)+')');
      const n=r.run('__docs.length');
      await r.run('window.generateGPPdf('+J(p.id)+')');
      const d=r.run('__docs['+n+']');
      const bytes=Buffer.from(d.output('arraybuffer')).toString('latin1');
      return {pages:d.getNumberOfPages(),texts:d.__t,bytes};
    };
    const outside=(x)=>x.texts.filter(t=>{const x0=t.align==='right'?t.x-t.w:t.align==='center'?t.x-t.w/2:t.x;return x0<35.5||x0+t.w>559.6;}).map(t=>t.t);
    const fx=[['garments 3',garments(3),1],['garments 10',garments(10),1],['fabric out',fabOut(),1],['fabric issue 2',fabIssue(2),1],['fabric issue 9 fabrics + rib = 10 lines',fabIssue(9),1],['item 10',itemPass(10),1],['sale',sale(garments(4)),1],['return to vendor',fabOut({gpReason:'return_vendor',sourceVendor:'Mills'}),1],
      ['worst 10 garments',Object.assign(garments(10,{items:sizes(10).map(it=>Object.assign(it,{bundles:Array.from({length:80},()=>12),bundleCount:80,units:960}))}),{article:LONG,spec:LONG,dest:LONG,purpose:LONG,remarks:LONG}),1],
      ['worst fabric issue',Object.assign(fabIssue(9,{rollCodes:Array.from({length:30},(_,i)=>'BLKFLC350-01-R'+String(i).padStart(2,'0')),cutMaster:LONG,articleName:LONG}),{remarks:LONG,purpose:LONG}),1]];
    for(const [name,p,pages] of fx){
      const x=await real(p);
      s.eq('real jsPDF: '+name+' -> '+pages+' page',x.pages,pages);
      s.eq('real jsPDF: '+name+' — every word inside the margins',J(outside(x)),'[]');
    }
    for(const n of [11,25,60]){
      const x=await real(garments(n));
      s.ok('real jsPDF: '+n+' lines -> '+x.pages+' pages (11 may fit one, 25 and 60 must continue)',x.pages>=1&&(n<25||x.pages>1));
      let ok=true;for(let q=1;q<=x.pages;q++){const tx=x.texts.filter(t=>t.p===q).map(t=>t.t);if(!tx.includes('GP-402')||!tx.includes('Page '+q+' of '+x.pages))ok=false;}
      s.ok('real jsPDF: '+n+' lines — GP number and Page n of N on every page',ok);
      s.eq('real jsPDF: '+n+' lines — inside the margins',J(outside(x)),'[]');
    }
    const x=await real(garments(3));
    s.ok('the file holds no Jameel Noori font',!/Jameel/i.test(x.bytes));
    s.ok('and the file is small (no 10 MB font): < 200 KB',x.bytes.length<200000,String(x.bytes.length));
    s.ok('the Urdu font was never requested from the network',!requested.some(u=>/Jameel|Nastaleeq/i.test(u)),requested.join(','));
    s.ok('only the core fonts were asked for',requested.every(u=>/Aptos/.test(u))&&requested.length>0);
  }
  return s;
};
