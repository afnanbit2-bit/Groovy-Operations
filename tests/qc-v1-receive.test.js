/* QC flow v1, Fulfilment: Receive from QC and Count the arrival (js/qc-v1-receive.js). Made-up data.
   Holds: who sees it; switch off = today's Receive stock section, byte for byte, with no read; an unread or unknown state is never called waiting or received; every size must be
   typed; a difference needs a reason; no save exists until the writer does; and with a FAKE writer (here only) what the writer would be given, once per double click. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness.js'),domkit=require('./ph-dom.js');
const {suite}=harness,ROOT=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify,tick=n=>new Promise(r=>setTimeout(r,n||0));
const STORE=()=>{const m={};return{getItem:k=>k in m?m[k]:null,setItem(k,v){m[k]=String(v);},removeItem(k){delete m[k];},m};};
const STN=(n,o)=>Object.assign({id:'STN-'+n,poId:'PO-1'+n,poName:'EX Tee',productCode:'EX1',items:[{size:'M',qty:6},{size:'L',qty:4}],total:10,by:'Basit (Packing Team)',ts:'2027-01-01T05:00:00.000Z',status:'booked'},o);
// o: on, allow (umair let through, as the logic request asks), pilot, rows, readFails, cached, fake (the writer and the reader)
function load(u,role,o){
  o=Object.assign({on:true,rows:[STN(141),STN(140)]},o);
  const reads=[],toasts=[],calls=[],ls=o.ls||STORE();
  const app=harness.loadApp({files:['js/ph-core.js','js/scan-box.js','js/receive-core.js','js/qc-flow.js'],session:{uid:'u',u,name:u,role},globals:{currentPage:'fulfillment',localStorage:ls,sessionStorage:STORE(),
    navigator:{onLine:true},location:{hash:''},history:{replaceState(){}},setTimeout,clearTimeout,setInterval,clearInterval,showToast:m=>toasts.push(String(m)),crypto:require('crypto').webcrypto,
    qaCanLook:()=>u==='claude',db:{},collection:(d,c)=>c,orderBy:()=>0,where:()=>0,limit:()=>0,query:c=>c,
    getDocs:async c=>{reads.push(c);if(o.readFails)throw Object.assign(new Error('x'),{code:'unavailable'});return{metadata:{fromCache:o.cached===true},docs:o.rows.map(r=>({id:r.id,data:()=>{const x=Object.assign({},r);delete x.id;return x;}}))};}}});
  const ctx=app.ctx,dom=domkit.install(ctx),mk=ctx.document.createElement;
  ctx.document.createElement=t=>{const n=mk(t);n.contains=x=>{for(let p=x;p;p=p.parentNode)if(p===n)return true;return false;};n.scrollIntoView=()=>{};return n;};
  ctx.document.querySelector=()=>null;ctx.document.addEventListener=()=>{};ctx.console={warn(){},log(){},error(){}};
  const run=f=>{let s=read(f);
    if(f==='js/qc-v1-write.js'&&o.on)s=s.replace('const QCV1_ALL=false;','const QCV1_ALL=true;');
    if(f==='js/qc-v1-write.js'&&o.allow){if(!s.includes('function qcv1On(u){'))throw new Error('qcv1On moved');s=s.replace('function qcv1On(u){',"function qcv1On(u){if(u==='umair')return true;");}
    if(f==='js/receive-stock.js'&&o.pilot)s=s.replace('WHR_PILOT_USERS=[]','WHR_PILOT_USERS='+J([u]));
    vm.runInContext(s,ctx,{filename:f});};
  ['js/qc-v1-write.js','js/qc-v1-pin.js','js/qc-flow-recv.js','js/qc-v1-ui.js','js/receive-stock.js'].forEach(run);
  if(o.fake){ctx.__c=calls;ctx.__rec=o.rec||{counts:[],closes:[],voids:[]};ctx.__o=o;
    vm.runInContext("function qcv1RecvLoad(ids){return Promise.resolve(__o.loadFails?{ok:false,error:'no'}:Object.assign({ok:true},__rec));}\nasync function qcv1RecvCount(stn,counts,reason,x){__c.push({id:stn.id,counts:counts,reason:reason,x:x});if(__o.refuse)return{ok:false,code:'refused',error:__o.refuse};var b=qcfrBuildCount(stn,counts,reason,session.u,1767300000000);__rec.counts.push(b.record);return{ok:true,state:qcfrState(stn,__rec.counts)};}",ctx);}
  if(o.mine!==false)run('js/qc-v1-receive.js');
  const R=c=>app.run(c);
  const btn=t=>dom.all(dom.body,n=>n.tagName==='BUTTON'&&(n.textContent===t||n.getAttribute('aria-label')===t))[0];
  const me={ctx,dom,R,reads,toasts,calls,ls,btn,text:()=>dom.body.textContent,
    async open(){dom.main.textContent='';const html=R('whrSectionHTML()');(html.match(/id="(qcsr-tabs|qcsr)"/g)||[]).forEach(x=>{const n=ctx.document.createElement('div');n.id=x.slice(4,-1);dom.main.appendChild(n);});await tick(5);return html;},
    async press(t){const b=btn(t);if(!b)throw new Error('no button '+t+' in '+me.text().slice(0,400));if(!b.disabled)dom.click(b);await tick(5);return b;},
    fill(id,v){const i=ctx.document.getElementById(id);if(!i)throw new Error('no box '+id);i.value=String(v);(i._ls.input||[]).forEach(f=>f({target:i}));}};
  return me;
}
module.exports=async function(){
  const s=suite('qc-v1-receive'),src=read('js/qc-v1-receive.js');
  s.section('who, and the switch');
  const on=(u,r,o)=>load(u,r,o).R('qcsrOn()');
  s.eq('owners and the test login with the switch on',J([on('afnan','owner'),on('ammar','owner'),on('claude','viewer')]),'[true,true,true]');
  s.eq('nobody with the switch off',J(['afnan','claude','umair'].map(u=>on(u,'owner',{on:false}))),'[false,false,false]');
  s.eq('not the QC or packing logins, nor managers',J(['qcteam','packing','haris','shahmeer','mustafa'].map(u=>on(u,'worker'))),'[false,false,false,false,false]');
  s.eq('umair: today the switch itself does not know the login (a logic request)',on('umair','fulfillment'),false);
  s.eq('umair once the switch lets the login in',on('umair','fulfillment',{allow:true}),true);

  s.section('switch off: the section is today\'s');
  for(const[u,r,pilot]of[['umair','fulfillment',true],['afnan','owner',true],['afnan','owner',false],['umair','fulfillment',false],['claude','viewer',false]]){
    const a=load(u,r,{on:false,pilot}),b=load(u,r,{on:false,pilot,mine:false});
    s.eq(u+(pilot?' (named)':'')+': the same page',a.R('_whrQc()?"":whrSectionHTML()'),b.R('whrSectionHTML()'));
    s.eq(u+(pilot?' (named)':'')+': the same door',a.R('whrCanLook()'),b.R('whrCanLook()'));
    a.dom.main.textContent='';await tick(3);s.ok(u+': nothing was read for it',!a.reads.includes('stock_transfers'),J(a.reads));
  }
  {
    const a=load('umair','fulfillment',{allow:true,pilot:true}),h=await a.open();
    s.ok('a named login still lands on Receive stock, with the new view one tap away',h.includes('id="whr"')&&!h.includes('id="qcsr"')&&!!a.btn('Receive from QC'));
    s.ok('and STNs are not read until it is opened',!a.reads.includes('stock_transfers'));
  }

  s.section('the list, with no writer yet');
  {
    const a=load('afnan','owner',{rows:[STN(141),STN(140,{status:'cancelled'}),STN(139)]});await a.open();const t=a.text();
    s.ok('booked notes only',t.includes('STN-141')&&t.includes('STN-139')&&!t.includes('STN-140'));
    s.ok('it says plainly that nothing can be saved',/Not ready yet: counts cannot be saved here/.test(t));
    s.ok('a state nobody knows is not called waiting or received',/Not counted here/.test(t)&&!/Waiting|Received short/.test(t));
    s.ok('no button for a refusal, nor for a receipt with no STN',!a.btn('Refuse this STN')&&!a.btn('Receive without STN')&&!a.btn('Open Receive stock'));
    s.eq('one read',J(a.reads),'["stock_transfers"]');
  }
  for(const[n,o]of[['a failed read',{readFails:true}],['the device\'s own copy',{cached:true}],['a failed read of the counts',{fake:true,loadFails:true}]]){
    const a=load('afnan','owner',o);await a.open();
    s.ok(n+' is an error with a way on, never an empty list',/could not be read/.test(a.text())&&!/Nothing waiting/.test(a.text())&&!!a.btn('Try again'));
  }
  {const a=load('afnan','owner',{rows:[]});await a.open();s.ok('nothing booked',/Nothing waiting/.test(a.text()));}

  s.section('counting');
  {
    const a=load('afnan','owner');await a.open();await a.press('Receive STN-141');
    s.eq('not filled in',J(['M','L'].map(z=>a.ctx.document.getElementById('qcsr-n-'+z).value)),'["",""]');
    s.ok('no save button without a writer',!dom(a,/^Save count/)&&/This count cannot be saved here yet/.test(a.text()));
    const chk=(n,x)=>JSON.parse(a.R('JSON.stringify(qcsrCheck('+J(STN(141))+','+J({n,x:x||[]})+'))'));
    s.eq('an empty box is not counted, not 0',J([chk({M:'6'}).missing,chk({M:'6'}).result]),'[["L"],null]');
    s.eq('0 is a count',chk({M:'6',L:'0'}).result.diff,-4);
    s.eq('letters, minus and halves are refused',J(chk({M:'-1',L:'2.5'}).bad),'["M","L"]');
    s.eq('a size not on the note is over',J(chk({M:'6',L:'4',XL:'2'},['XL']).result.extra),'["XL"]');
  }
  {
    const ls=STORE(),a=load('afnan','owner',{fake:true,ls});await a.open();s.ok('with the reader: waiting',/Waiting/.test(a.text())&&!/Not ready yet/.test(a.text()));
    await a.press('Receive STN-141');const save=()=>dom(a,/^Save count/);
    a.fill('qcsr-n-M',6);a.dom.click(save());await tick(5);
    s.ok('a size left out is asked for',/Size L is not counted\. Type 0 if none arrived/.test(a.text())&&!a.calls.length);
    a.fill('qcsr-n-L',2);a.dom.click(save());await tick(5);
    s.ok('a difference needs a reason',/a reason of at least 5 characters is needed/.test(a.text())&&!a.calls.length);
    a.fill('qcsr-why','2 not in the carton');
    const b=load('afnan','owner',{fake:true,ls});await b.open();await b.press('Receive STN-141');
    s.eq('a reload keeps what was typed',J([b.ctx.document.getElementById('qcsr-n-L').value,b.ctx.document.getElementById('qcsr-why').value]),'["2","2 not in the carton"]');
    a.ctx.navigator.onLine=false;a.dom.click(save());await tick(5);s.ok('offline is refused, nothing called',/No connection/.test(a.text())&&!a.calls.length);a.ctx.navigator.onLine=true;
    const x=save();a.dom.click(x);a.dom.click(x);await tick(20);
    s.eq('a double click saves once, with the STN, the counts and the reason',J(a.calls.map(c=>[c.id,c.counts,c.reason,typeof c.x.opId,c.x.pin===undefined])),J([['STN-141',{M:6,L:2},'2 not in the carton','string',true]]));
    s.ok('a short count waits for the QC manager and offers no close',/2 short: waiting for the QC manager/.test(a.text())&&!dom(a,/close/i),a.text().slice(0,300));
    s.ok('no second count over it',!dom(a,/^Save count/));
    s.eq('the typed count is gone after the save',ls.m['grvy_qcsr_draft_afnan'],'{}');
  }
  {
    const a=load('umair','fulfillment',{fake:true,allow:true});await a.open();await a.press('Receive STN-141');a.fill('qcsr-n-M',6);a.fill('qcsr-n-L',4);a.dom.click(dom(a,/^Save count/));await tick(20);
    s.ok('umair: an exact count is received, no PIN asked',a.calls.length===1&&/Received: the counts matched/.test(a.text())&&a.calls[0].reason==='');
  }
  {
    const a=load('afnan','owner',{fake:true,refuse:'STN-141 was counted a moment ago.'});await a.open();await a.press('Receive STN-141');a.fill('qcsr-n-M',6);a.fill('qcsr-n-L',4);a.dom.click(dom(a,/^Save count/));await tick(20);
    s.ok('a refusal is shown, what was typed stays',/counted a moment ago/.test(a.text())&&JSON.parse(a.ls.m['grvy_qcsr_draft_afnan'])['STN-141'].n.M==='6',a.text().slice(0,500));
    const op=a.calls[0].x.opId;a.dom.click(dom(a,/^Save count/));await tick(20);s.eq('a retry carries the same id',a.calls[1]&&a.calls[1].x.opId,op);
  }
  {
    const a=load('claude','viewer',{fake:true});await a.open();a.R("_qcsrGo('STN-141')");await tick(3);
    s.ok('the test login looks only',a.ctx.document.getElementById('qcsr-n-M').disabled===true&&!dom(a,/^Save count/));
  }
  s.section('the file');
  s.ok('it writes nothing itself and names no other collection',!/runTransaction|setDoc|updateDoc|addDoc|deleteDoc|tx\./.test(src)&&J([...src.matchAll(/collection\(db,'([^']+)'/g)].map(m=>m[1]))==='["stock_transfers"]');
  s.ok('no em dash, no browser dialog',!/\u2014/.test(src)&&!/\b(alert|confirm|prompt)\(/.test(src));
  return s;
};
const dom=(a,re)=>a.dom.all(a.dom.body,n=>n.tagName==='BUTTON'&&re.test(n.textContent))[0];
