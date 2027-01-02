/* QC flow v1, Fulfilment: Receive from QC and Count the arrival (js/qc-v1-receive.js) over the REAL writer (js/qc-recv-write.js) and the fake store of tests/qc-m0-fs.js. Made-up data.
   Holds: who sees it; switch off = today's Receive stock section, byte for byte, with no read; what is not read is never an empty list; every size is typed; a difference needs a reason;
   an owner says who counted; one document per save, also after a double click or a lost answer; the state is the one the database holds; counting again only while nobody closed it. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness.js'),domkit=require('./ph-dom.js'),{makeStore,deviceApi}=require('./qc-m0-fs.js');
const {suite}=harness,ROOT=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify,tick=n=>new Promise(r=>setTimeout(r,n||0)),until=async(f,w)=>{for(let i=0;i<400;i++){if(f())return;await tick(2);}throw new Error('waited too long for '+w);};
const STORE=()=>{const m={};return{getItem:k=>k in m?m[k]:null,setItem(k,v){m[k]=String(v);},removeItem(k){delete m[k];},m};};
const STN=(n,o)=>Object.assign({id:'STN-'+n,poId:'PO-1'+n,poName:'EX Tee',productCode:'EX1',items:[{size:'M',qty:6},{size:'L',qty:4}],total:10,by:'Basit (Packing Team)',ts:'2027-01-07T05:00:00.000Z',status:'booked'},o);
const store=rows=>{const S=makeStore();(rows||[STN(141),STN(140)]).forEach(r=>S.put('stock_transfers/'+r.id,r));return S;};
// o: on, users (QCV1_USERS), pilot, S, ls, ss, readFails, cached, mine
function load(u,role,o){
  o=Object.assign({on:true},o);
  const S=o.S||store(o.rows),d=deviceApi(S,u),reads=[],toasts=[],ls=o.ls||STORE(),ss=o.ss||STORE(),getDocs=d.api.getDocs;
  d.st.cacheOnly=o.cached===true;
  const app=harness.loadApp({files:['js/ph-core.js','js/scan-box.js','js/receive-core.js','js/qc-flow.js'],session:{uid:'uid-'+u,u,name:u==='umair'?'Umair':'Login '+u,role},globals:Object.assign({},d.api,{currentPage:'fulfillment',localStorage:ls,sessionStorage:ss,
    navigator:{onLine:true},location:{hash:''},history:{replaceState(){}},setTimeout,clearTimeout,setInterval:(f,n)=>{const t=setInterval(f,n);t.unref();return t;},clearInterval,showToast:m=>toasts.push(String(m)),crypto:require('crypto').webcrypto,
    qaCanLook:()=>u==='claude',auth:{currentUser:{uid:'uid-'+u,getIdToken:async()=>'t'}},serverTimestamp:()=>({__ts:true,ms:Date.now()}),
    getDocs:async q=>{reads.push(q.path);if(o.readFails&&(o.readFails===true||o.readFails===q.path))throw Object.assign(new Error('x'),{code:o.code||'unavailable'});return getDocs(q);}})});
  const ctx=app.ctx,dom=domkit.install(ctx),mk=ctx.document.createElement;
  ctx.document.createElement=t=>{const n=mk(t);n.contains=x=>{for(let p=x;p;p=p.parentNode)if(p===n)return true;return false;};n.scrollIntoView=()=>{};return n;};
  ctx.document.querySelector=()=>null;ctx.document.addEventListener=()=>{};ctx.console={warn(){},log(){},error(){}};
  const run=f=>{let s=read(f);
    if(f==='js/qc-v1-write.js'&&o.on)s=s.replace('const QCV1_ALL=false;','const QCV1_ALL=true;');
    if(f==='js/qc-v1-write.js'&&o.users)s=s.replace('const QCV1_USERS=Object.freeze([]);','const QCV1_USERS='+J(o.users)+';');
    if(f==='js/receive-stock.js'&&o.pilot)s=s.replace('WHR_PILOT_USERS=[]','WHR_PILOT_USERS='+J([u]));
    vm.runInContext(s,ctx,{filename:f});};
  ['js/qc-v1-write.js','js/qc-v1-pin.js','js/qc-flow-recv.js','js/qc-recv-write.js','js/qc-v1-ui.js','js/receive-stock.js'].concat(o.mine===false?[]:['js/qc-v1-receive.js']).forEach(run);
  const R=c=>app.run(c),btn=t=>dom.all(dom.body,n=>n.tagName==='BUTTON'&&(t instanceof RegExp?t.test(n.textContent):n.textContent===t||n.getAttribute('aria-label')===t))[0];
  const me={ctx,dom,R,S,d,reads,toasts,ls,ss,btn,text:()=>dom.body.textContent,recs:()=>S.colKeys('warehouse_receipts').map(k=>Object.assign(S.get(k),{_id:k.split('/')[1]})),
    async open(){dom.main.textContent='';const html=R('whrSectionHTML()');(html.match(/id="(qcsr-tabs|qcsr)"/g)||[]).forEach(x=>{const n=ctx.document.createElement('div');n.id=x.slice(4,-1);dom.main.appendChild(n);});await tick(5);await me.idle();return html;},
    async idle(){await until(()=>!R('_qcsr.busy')&&!R('_qcs.saving'),'the page to settle: '+me.text().slice(0,300));await tick(3);},
    async press(t){const b=btn(t);if(!b)throw new Error('no button '+t+' in '+me.text().slice(0,500));if(!b.disabled)dom.click(b);await tick(5);return b;},
    box:id=>ctx.document.getElementById(id),
    fill(id,v){const i=me.box(id);if(!i)throw new Error('no box '+id);i.value=String(v);(i._ls.input||[]).forEach(f=>f({target:i}));},
    async save(){await me.press(/^Save count/);await tick(5);await me.idle();},
    async count(id,m){await me.press('Receive '+id);Object.keys(m).forEach(z=>me.fill('qcsr-n-'+z,m[z]));}};
  return me;
}
module.exports=async function(){
  const s=suite('qc-v1-receive'),src=read('js/qc-v1-receive.js');
  s.section('who, and the switch');
  const on=(u,r,o)=>load(u,r,o).R('qcsrOn()');
  s.eq('owners, the test login and umair with the switch on',J([on('afnan','owner'),on('ammar','owner'),on('claude','viewer'),on('umair','fulfillment')]),'[true,true,true,true]');
  s.eq('nobody with the switch off',J(['afnan','claude','umair'].map(u=>on(u,'owner',{on:false}))),'[false,false,false]');
  s.eq('not the QC or packing logins, nor managers',J(['qcteam','packing','haris','shahmeer','mustafa'].map(u=>on(u,'worker'))),'[false,false,false,false,false]');
  s.eq('by name: umair when umair is named, and not when only another is',J([on('umair','fulfillment',{on:false,users:['umair']}),on('umair','fulfillment',{on:false,users:['afnan']}),on('afnan','owner',{on:false,users:['umair']})]),'[true,false,false]');
  s.ok('what the page asks is what the writer asks',/_qcrwOn\(u\)===true/.test(src));

  s.section('switch off: the section is today\'s');
  for(const[u,r,pilot]of[['umair','fulfillment',true],['afnan','owner',true],['afnan','owner',false],['umair','fulfillment',false],['claude','viewer',false]]){
    const a=load(u,r,{on:false,pilot}),b=load(u,r,{on:false,pilot,mine:false});
    s.eq(u+(pilot?' (named)':'')+': the same page',a.R('_whrQc()?"":whrSectionHTML()'),b.R('whrSectionHTML()'));
    s.eq(u+(pilot?' (named)':'')+': the same door',a.R('whrCanLook()'),b.R('whrCanLook()'));
    a.dom.main.textContent='';await tick(3);s.ok(u+': nothing was read for it',!a.reads.includes('stock_transfers'),J(a.reads));
  }
  {
    const a=load('umair','fulfillment',{pilot:true}),h=await a.open();
    s.ok('a named login still lands on Receive stock, with the new view one tap away',h.includes('id="whr"')&&!h.includes('id="qcsr"')&&!!a.btn('Receive from QC'));
    s.ok('and STNs are not read until it is opened',!a.reads.includes('stock_transfers'));
  }

  s.section('the list');
  {
    const a=load('umair','fulfillment',{rows:[STN(141),STN(140,{status:'cancelled'}),STN(139)]});await a.open();const t=a.text();
    s.ok('booked notes only, waiting',t.includes('STN-141')&&t.includes('STN-139')&&!t.includes('STN-140')&&/Waiting/.test(t)&&!/Not ready yet/.test(t));
    s.ok('no button for a refusal, nor for a receipt with no STN',!a.btn('Refuse this STN')&&!a.btn('Receive without STN')&&!a.btn('Open Receive stock'));
    s.eq('the notes, the newest counts (so an old short count is never cut by the 200 limit), then the counts of the notes',J(a.reads),'["stock_transfers","warehouse_receipts","warehouse_receipts"]');
  }
  {
    const many=Array.from({length:65},(x,i)=>STN(200+i)),a=load('umair','fulfillment',{rows:many});await a.open();
    s.eq('the counts are asked for 30 notes at a time (and once for the newest counts)',a.reads.filter(x=>x==='warehouse_receipts').length,4);
  }
  for(const[n,o]of[['a failed read',{readFails:true}],['the device\'s own copy',{cached:true}],['a failed read of the counts',{readFails:'warehouse_receipts'}]]){
    const a=load('afnan','owner',o);await a.open();
    s.ok(n+' is an error with a way on, never an empty list',/could not be read/.test(a.text())&&!/Nothing waiting|Waiting/.test(a.text())&&!!a.btn('Try again'),a.text());
  }
  {const a=load('afnan','owner',{rows:[]});await a.open();s.ok('nothing booked',/Nothing waiting/.test(a.text()));}

  s.section('counting: what is refused before anything is saved');
  {
    const a=load('afnan','owner');await a.open();await a.press('Receive STN-141');
    s.eq('not filled in',J(['M','L'].map(z=>a.box('qcsr-n-'+z).value)),'["",""]');
    const chk=(n,x)=>JSON.parse(a.R('JSON.stringify(qcsrCheck('+J(STN(141))+','+J({n,x:x||[]})+'))'));
    s.eq('an empty box is not counted, not 0',J([chk({M:'6'}).missing,chk({M:'6'}).result]),'[["L"],null]');
    s.eq('0 is a count',chk({M:'6',L:'0'}).result.diff,-4);
    s.eq('letters, minus, halves and five digits are refused',J(chk({M:'-1',L:'2.5'}).bad.concat(chk({M:'10000',L:'1'}).bad)),'["M","L","M"]');
    s.eq('a size not on the note is over',J(chk({M:'6',L:'4',XL:'2'},['XL']).result.extra),'["XL"]');
    a.fill('qcsr-n-M',6);await a.save();s.ok('a size left out is asked for',/Size L is not counted\. Type 0 if none arrived/.test(a.text()));
    a.fill('qcsr-n-L',2);await a.save();s.ok('a difference needs a reason',/a reason of at least 5 characters is needed/.test(a.text()));
    a.fill('qcsr-why','2 not in the carton');await a.save();s.ok('an owner says who counted',/Say who counted: Umair or Fawad/.test(a.text()));
    a.fill('qcsr-n-M',0);a.fill('qcsr-n-L',0);await a.save();s.ok('nothing at all is no count',/Nothing was counted\. Type at least 1 piece/.test(a.text()));
    s.eq('nothing was written',a.recs().length,0);
  }

  s.section('counting: saved');
  {
    const ls=STORE(),a=load('afnan','owner',{ls});await a.open();await a.count('STN-141',{M:6,L:2});a.fill('qcsr-why','2 not in the carton');await a.press('Fawad');
    const b=load('afnan','owner',{ls});await b.open();await b.press('Receive STN-141');
    s.eq('a reload keeps what was typed, and who counted',J([b.box('qcsr-n-L').value,b.box('qcsr-why').value,b.btn('Fawad').getAttribute('aria-pressed')]),'["2","2 not in the carton","true"]');
    a.ctx.navigator.onLine=false;await a.save();s.ok('offline is refused, nothing written',/No connection/.test(a.text())&&!a.recs().length);a.ctx.navigator.onLine=true;
    const x=a.btn(/^Save count/);a.dom.click(x);a.dom.click(x);await tick(5);await a.idle();const r=a.recs();
    s.eq('a double click saves one count, with the pieces, the reason and the counter',J(r.map(c=>[c.poRef,c.lines,c.total,c.note,c.countedBy,c.byName])),J([['STN-141',['EX1|L|0|2','EX1|M|0|6'],8,'2 not in the carton','Fawad','Login afnan']]));
    s.ok('the id names the note',/^QCR-STN-141-\d{13}-[a-z0-9]{4}$/.test(r[0]._id));
    s.ok('a short count waits for the QC manager',/2 short: waiting for the QC manager/.test(a.text())&&/Counted by Fawad, saved by Login afnan/.test(a.text()),a.text().slice(0,400));
    s.ok('an owner is led to the page where it is closed; it is not closed here',!!a.btn('Close a short or over count')&&!a.btn(/^(Close (short|over)|Confirm)/));
    s.eq('the typed count is gone after the save',ls.m['grvy_qcsr_draft_afnan'],'{}');
    s.ok('the note itself was not touched',J(a.S.get('stock_transfers/STN-141'))===J(STN(141)));
    await a.press('Back to the list');s.ok('the list says so',/Received short/.test(a.text())&&!a.btn('Receive STN-141')&&!!a.btn('Look at STN-141'));
  }
  {
    const a=load('umair','fulfillment');await a.open();await a.count('STN-141',{M:6,L:4});s.ok('umair is not asked who counted',!a.btn('Fawad'));await a.save();
    s.ok('umair: an exact count is received, no PIN asked',a.recs().length===1&&a.recs()[0].countedBy==='Umair'&&a.recs()[0].note===''&&/Received: the counts matched/.test(a.text()));
    s.ok('and it is not counted again',!a.btn(/^Count again/)&&!a.btn(/^Close/));
  }

  s.section('counting again, taken back, closed');
  {
    const S=store(),a=load('umair','fulfillment',{S});await a.open();await a.count('STN-141',{M:6,L:2});a.fill('qcsr-why','two are missing');await a.save();
    await a.press(/^Count again/);s.ok('from zero, with the last result in words',a.box('qcsr-n-M').value===''&&/Counting again: 2 short the last time/.test(a.text()));
    await a.press('Keep the last count');s.ok('or not',/2 short: waiting/.test(a.text())&&a.recs().length===1);
    await a.press(/^Count again/);a.fill('qcsr-n-M',6);a.fill('qcsr-n-L',4);await a.save();
    s.ok('the new count stands, the old one stays on file',a.recs().length===2&&/Received: the counts matched/.test(a.text())&&/Counted 2 times, with different numbers/.test(a.text()),a.text().slice(0,500));
    await a.press('Back to the list');await a.count('STN-140',{M:5,L:4});a.fill('qcsr-why','one is missing');await a.save();const id=a.recs().filter(r=>r.poRef==='STN-140')[0]._id;
    const o=load('afnan','owner',{S});await o.open();let r=await o.R('qcrwVoid("STN-140","'+id+'","wrong carton",{})');s.ok('(an owner takes it back)',r.ok,J(r));
    await a.press('Back to the list');await a.press('Read again');await a.idle();s.ok('taken back: it waits again',/Taken back: count again/.test(a.text()));
    await a.press('Receive STN-140');s.ok('who took it back, and why',/taken back/.test(a.text())&&/By Login afnan/.test(a.text())&&/Reason: wrong carton/.test(a.text()));
    a.fill('qcsr-n-M',7);a.fill('qcsr-n-L',4);a.fill('qcsr-why','one too many');await a.save();s.ok('over',/1 over: waiting/.test(a.text()));
    const id2=a.recs().filter(x=>x.poRef==='STN-140'&&x._id!==id)[0]._id;r=await o.R('qcrwClose("STN-140","'+id2+'","we keep it","other",{})');s.ok('(closed by an owner)',r.ok,J(r));
    a.fill&&await a.press(/^Count again/);a.fill('qcsr-n-M',6);a.fill('qcsr-n-L',4);await a.save();
    s.ok('a page that did not know yet: refused, nothing written, and now it knows',/already closed\. It cannot be counted again/.test(a.toasts.join()+a.text())||/Closed, 1 over/.test(a.text()),a.text().slice(0,600));
    s.ok('closed: by whom and why, nothing left to press',/Closed, 1 over/.test(a.text())&&/By Login afnan/.test(a.text())&&/Reason: we keep it/.test(a.text())&&!a.btn(/^Count again/),a.text().slice(0,500));
    s.eq('three counts of the two, and no more',a.recs().length,4);
  }

  s.section('a lost answer');
  const LOSE="__rt=runTransaction;__gd=getDoc;runTransaction=async function(d,f){await __rt(d,f);throw Object.assign(new Error('net'),{code:'unavailable'});};";
  const DEAF="getDoc=async function(){throw Object.assign(new Error('net'),{code:'unavailable'});};";
  {
    const a=load('umair','fulfillment');await a.open();await a.count('STN-141',{M:6,L:4});a.R(LOSE);await a.save();
    s.ok('the server is asked, finds it, and says it is saved',a.recs().length===1&&/received/i.test(a.toasts.join())&&/Received: the counts matched/.test(a.text()),a.text().slice(0,300));
  }
  {
    const S=store(),ls=STORE(),ss=STORE(),a=load('umair','fulfillment',{S,ls,ss});await a.open();await a.count('STN-141',{M:6,L:4});
    a.R(LOSE+"__armed=runTransaction;runTransaction=async function(d,f){try{return await __armed(d,f);}finally{"+DEAF+"}};");await a.save();
    s.ok('no answer at all: not known, a Check again button, no second save',/It is not known if this was saved/.test(a.text())&&!!a.btn('Check again')&&a.recs().length===1,a.text().slice(0,400));
    await a.save();s.eq('pressing Save again writes nothing',a.recs().length,1);
    const b=load('umair','fulfillment',{S,ls,ss});await b.open();
    s.ok('after a reload the list reads it from the server and the typed count is settled',/Received/.test(b.text())&&ls.m['grvy_qcsr_draft_umair']==='{}'&&!/recv:/.test(ss.m['grvy_qcs_unsure']||''),J([ls.m,ss.m]));
  }
  {
    const a=load('umair','fulfillment');await a.open();await a.count('STN-141',{M:6,L:4});a.R("__rt=runTransaction;runTransaction=async function(){throw Object.assign(new Error('net'),{code:'internal'});}");await a.save();
    s.ok('never arrived: said so, what was typed stays',/Not saved\. The server was asked and it is not there/.test(a.text())&&a.box('qcsr-n-M').value==='6'&&!a.recs().length,a.text().slice(0,500));
    const op=JSON.parse(a.ls.m['grvy_qcsr_draft_umair'])['STN-141'].op;a.R('runTransaction=__rt');await a.save();
    s.eq('a retry carries the same id',J(a.recs().map(r=>r._id)),J(['QCR-STN-141-'+op.now+'-'+op.rand]));
  }
  {
    const a=load('umair','fulfillment');await a.open();await a.count('STN-141',{M:6,L:4});a.d.st.rejectPaths=['warehouse_receipts'];await a.save();
    s.ok('refused by the database: in words, nothing written, nothing lost',/The database refused this login/.test(a.text())&&!a.recs().length&&a.box('qcsr-n-M').value==='6');
  }
  {
    const a=load('claude','viewer');await a.open();a.R("_qcsrGo('STN-141')");await tick(3);
    s.ok('the test login looks only',a.box('qcsr-n-M').disabled===true&&!a.btn(/^Save count/)&&!a.btn('Fawad'));
  }
  s.section('the file');
  s.ok('it writes nothing itself and names no other collection',!/runTransaction|setDoc|updateDoc|addDoc|deleteDoc|tx\./.test(src)&&J([...new Set([...src.matchAll(/collection\(db,'([^']+)'/g)].map(m=>m[1]))])==='["stock_transfers","warehouse_receipts"]');
  s.ok('no em dash, no browser dialog',!/\u2014/.test(src)&&!/\b(alert|confirm|prompt)\(/.test(src));
  return s;
};
Object.assign(module.exports,{load,STN,store,STORE});
