/* js/wh-receive.js: the warehouse screen "From QC" and its saves, against an in-memory Firestore with optimistic transactions (tests/po-entry-fs.js) and a small real DOM (tests/ph-dom.js),
   with the app's own js files. Made-up POs. The rules and the sums are in tests/wh-core.test.js. Logic only: no layout, no real Firestore; the live rules are not run here. */
'use strict';
const fs=require('fs'),path=require('path');
const {loadApp,suite,ROOT}=require('./harness'),{makeFs,clone}=require('./po-entry-fs'),domkit=require('./ph-dom');
const J=JSON.stringify,read=f=>fs.readFileSync(path.join(ROOT,f),'utf8'),tick=n=>new Promise(r=>setTimeout(r,n||0));
const FILES=['js/shared.js','js/auth.js','js/ph-core.js','js/ph-data.js','js/por-core.js','js/wh-core.js','js/gvd-core.js','js/gvd-io.js','js/po-registry.js','js/production.js','js/po-flow.js','js/ph-write.js','js/po-new.js','js/product-library.js','js/product-library-edit.js','js/scan-box.js','js/ph-i18n.js','js/ph-ui.js','js/urgent-core.js','js/urgent-save.js','js/wh-receive.js','js/wh-urgent.js'];
const HOUR=3600000,NOW=Date.now(),iso=h=>new Date(NOW-h*HOUR).toISOString();   // hours ago
const stn=(n,h,m)=>Object.keys(m).map(z=>({id:'STN-'+n+'-'+z,transferId:'STN-'+n,size:z,qty:m[z],ts:iso(h),by:'Faizan'}));
const po=(id,o)=>Object.assign({id:id,name:'Tee <img src=x onerror=alert(1)> '+id,code:'GT1',flow:2,ts:NOW-900*HOUR,qty:15,sizes:{S:5,M:10},poStatus:'complete',currentStage:'completed',qcReconClosedAt:NOW-20*HOUR,entryStartedAt:NOW-800*HOUR,cutAt:iso(700),cutQty:{S:5,M:10},stages:{cutting:{done:true}},
  packingReceipts:[{receiptId:'r',size:'S',qty:5,ts:iso(90)},{receiptId:'r',size:'M',qty:10,ts:iso(90)}],qcDispositions:[{size:'S',kind:'passed',qty:5,ts:iso(80)},{size:'M',kind:'passed',qty:10,ts:iso(80)}],oversell:false,notes:'keep me'},o);
const DOCS={'pos/PO-501':po('PO-501',{stockTransfers:stn(101,48,{S:5,M:10})}),
  'pos/k-502':po('PO-502',{code:'GT2',stockTransfers:stn(102,40,{S:5}).concat(stn(103,30,{M:10}))}),                                       // its document has another name than its number
  'pos/PO-503':po('PO-503',{priority:'urgent',stockTransfers:stn(104,5,{S:5,M:10})}),
  'shopify_articles/GT1':{variants:{S:[{barcode:'89001'}],M:[{barcode:'89002'},{barcode:'89009'}],L:[{barcode:'89009'}]}},'articles/GT1':{bars:{M:'77002'}}};
[101,102,103,104].forEach(n=>{DOCS['stock_transfers/STN-'+n]={id:'STN-'+n,poId:n===101?'PO-501':n===104?'PO-503':'PO-502',ts:iso({101:48,102:40,103:30,104:5}[n])};});
DOCS['stock_transfers/STN-50']={id:'STN-50',poId:'PO-400',ts:iso(24*95)};DOCS['pos/PO-400']=po('PO-400');

async function boot(o){
  const opt=o||{},f=opt.fs||makeFs(),kept=opt.kept||new Map(),nav=opt.nav||{onLine:true},u=opt.u||'umair';
  if(!opt.fs)Object.keys(DOCS).forEach(k=>f.put(k,DOCS[k]));
  (opt.lines||[]).forEach(l=>{const x=Object.assign({},l);delete x.id;f.put('urgent_units/'+l.id,x);});
  if(opt.refuse){const g=f.api.getDocs;f.api.getDocs=c=>c.__coll==='urgent_units'?Promise.reject(Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'})):g(c);}
  const a=loadApp({files:[],currentPage:'fulfillment',globals:Object.assign({},f.api,{logActivity:async()=>{},localStorage:{getItem:k=>kept.has(k)?kept.get(k):null,setItem:(k,v)=>{if(opt.full)throw new Error('full');kept.set(k,v);},removeItem:k=>kept.delete(k)},navigator:nav,console:{log(){},warn(){},error(){}}})});
  a.run('location={hash:"",search:""};history={state:null,n:0,pushState(s){this.state=s;this.n++;},back(){this.b=(this.b||0)+1;},replaceState(){}};getComputedStyle=()=>({overflowY:""});matchMedia=()=>({matches:false,addEventListener(){}});');
  const dom=domkit.install(a.ctx);a.ctx.document.scrollingElement={scrollTop:0};a.ctx.document.querySelectorAll=()=>[];
  const mk=a.ctx.document.createElement;a.ctx.document.createElement=t=>{const n=mk(t);n.scrollIntoView=()=>{};n.select=()=>{};n.setCustomValidity=()=>{};return n;};
  FILES.forEach(x=>{let t=opt.src&&opt.src[x]||read(x);if(x==='js/wh-core.js')t=t.replace(/const WHI_FROM='[^']+'/,"const WHI_FROM='"+new Date(NOW-60*24*HOUR).toISOString().slice(0,10)+"'");a.run(t);});
  const who=x=>a.run('session='+J({u:x,name:x[0].toUpperCase()+x.slice(1),role:{umair:'fulfillment',claude:'qa',mustafa:'manager',afnan:'owner'}[x]||'packing',qa:x==='claude'}));who(u);
  a.ctx.__pos=Object.keys(DOCS).filter(k=>/^pos/.test(k)).map(k=>Object.assign({fbKey:k.slice(4)},clone(f.store.get(k))));a.run('allPOs='+(opt.door==='ops'?'__pos':'[]')+';_posLoadAt='+(opt.door==='ops'?1:null)+';_posLoadFailed=null;');
  const host=mk('div');host.id='host';dom.main.appendChild(host);a.ctx.__host=host;a.run('whiRender(__host,'+J(opt.door||'page')+')');await tick(15);
  a.ctx.__dom=dom;const d={a,f,kept,nav,who,host,run:c=>a.run(c),text:()=>host.textContent,el:id=>dom.find(id),btn:t=>dom.all(host,n=>n.tagName==='BUTTON'&&n.textContent.indexOf(t)>=0),doc:k=>clone(f.store.get('pos/'+k)),
    press:async(t,i)=>{const b=d.btn(t)[i||0];if(!b)throw new Error('no button '+t);dom.click(b);await tick(15);},scan:async(c,at)=>{a.ctx.__c=c;const p=a.run('whiTake(__c,'+(at===undefined?1e6+(boot.n=(boot.n||0)+1)*1000:at)+')');await p;await tick(5);},
    type:(z,v)=>{const i=d.el('whi-n-'+z);i.value=v;i.oninput();},val:z=>(d.el('whi-n-'+z)||{}).value,html:()=>domkit.toHtml(host),tell:(fb,e)=>a.run('_whiTell(_whiPo('+J(fb)+'),'+J(e)+')'),wait:()=>JSON.parse(a.run('JSON.stringify(whiWaiting())'))};
  return d;
}
const IN=(n,m,x)=>Object.assign({what:'in',stn:'STN-'+n,sent:m,sizes:m,scanned:0,typed:1},x);

const mine=d=>[...d.kept.keys()].filter(k=>/^groovy-whi-/.test(k));
async function checks(src,part){
  const out={},R=(k,v)=>{out[k]=v===true;};if(part==='urgent'){await urgent(src,R);return out;}
  {const d=await boot({src}),t=d.text();
    R('Umair: reads the papers of 90 days, then only their POs',/Waiting \(4\)/.test(t)&&!d.f.st.reads.some(r=>/PO-400/.test(r))&&d.f.st.reads.filter(r=>r==='getDocs stock_transfers where').length===1&&!d.f.st.reads.includes('getDocs pos'));
    R('Urgent first, then the oldest',J((t.match(/STN-\d+/g)||[]).slice(0,4))===J(['STN-104','STN-101','STN-102','STN-103']));
    R('a hostile name is text',d.html().indexOf('<img src=x')<0&&/&lt;img src=x/.test(d.html()));}
  {const d=await boot({src}),before=d.doc('PO-501');await d.scan('PO-501');
    R('the PO barcode opens its one open batch, the boxes start empty',/Count STN-101/.test(d.text())&&d.val('S')===''&&d.val('M')==='');
    await d.scan('89001');await d.scan('77002');await d.scan('GT1-M');
    R('a piece counts on its size, from either record or as CODE-SIZE',d.val('S')==='1'&&d.val('M')==='2');
    R('only the two product records are read, once',d.f.st.reads.filter(r=>/articles\//.test(r)).length===2);
    await d.scan('89001',5e8);await d.scan('89001',5e8+200);await d.scan('89001',5e8+700);
    R('the same code within 0.3 s counts once',d.val('S')==='3');
    await d.scan('GT2-S');await d.scan('123');
    R('a piece of another article: refused, nothing counted',/123 is not a piece of GT1/.test(d.text())&&d.val('S')==='3'&&d.val('M')==='2');
    await d.scan('89009');R('one barcode on two sizes: asked, and Save waits',/is on 2 sizes/.test(d.text())&&d.val('M')==='2');
    await d.press('Save');R('one barcode on two sizes: asked, and Save waits',out['one barcode on two sizes: asked, and Save waits']&&/First say which size/.test(d.text()));
    await d.press('L');R('the size he says is counted, also one that was not sent',d.val('L')==='1');
    d.type('L','');d.type('S','5');d.type('M','10');await d.press('Save: 15');
    const p=d.doc('PO-501'),rest=clone(p);delete rest.whIn;
    R('saved: one entry in one transaction, nothing else on the PO changes, no other record',p.whIn.length===1&&J(rest)===J(before)&&J(d.f.st.commits)===J([['update:pos/PO-501']])&&d.f.st.plain.length===0);
    R('the entry: as counted, by whom, when',(e=>e.what==='in'&&e.stn==='STN-101'&&J(e.sizes)===J({S:5,M:10})&&!e.first&&e.by==='umair'&&e.typed===15&&typeof e.at==='number')(p.whIn[0]));
    R('the last batch: finished by itself, with the sums',/PO-501 is finished: cut 15, sent 15, received 15\./.test(d.text())&&/Waiting \(3\)/.test(d.text()));}
  {const d=await boot({src});await d.scan('STN-103');R('an STN number opens its batch, though two wait and the document has another name',/You count STN-103/.test(d.text())&&/Count STN-103/.test(d.text()));
    await d.press('Save');R('an empty count is not saved',/Count the pieces first/.test(d.text()));
    d.type('M','8');await d.press('Save');
    R('not as sent: nothing is saved, the size is emptied and counted once more',d.f.st.commits.length===0&&d.val('M')===''&&/Count M once more/.test(d.text()));
    await d.press('Save');R('and it must be counted',/Count M once more. Write 0/.test(d.text())&&d.f.st.commits.length===0);
    const e2=await boot({src,fs:d.f,kept:d.kept});await e2.scan('STN-103');R('a reload keeps the count and the recount',/Count M once more/.test(e2.text()));
    e2.type('M','9');const w=e2.el('whi-reason');w.value='one is dirty';w.oninput();await e2.press('Save');const e=e2.doc('k-502').whIn[0];
    R('the second count is saved, the first beside it, with the reason',e.sizes.M===9&&e.first.M===8&&e.why==='one is dirty'&&/Not as sent: M -1/.test(e2.text()));
    e2.run('_whi.view="diff";_whiPaint()');R('Differences: sent, first, second count',/M10891?-1|M1089-1/.test(e2.text().replace(/\s/g,'')));}
  {const d=await boot({src});await d.scan('PO-502');R('two open batches: he picks',/2 batches wait\. Which paper/.test(d.text())&&!d.el('whi-save'));
    await d.press('STN-102');R('and then counts that one',/Count STN-102/.test(d.text())&&d.val('M')===undefined);}
  {const d=await boot({src}),two=await boot({src,fs:d.f,u:'mustafa',door:'ops'});await d.scan('STN-101');await two.scan('STN-101');[d,two].forEach(x=>{x.type('S','5');x.type('M','10');});
    await two.press('Save');await d.press('Save');
    R('two devices, the same paper: received once, the second is told by whom',d.doc('PO-501').whIn.length===1&&/Not saved\. Mustafa received STN-101 already: 15 pieces/.test(d.text()));}
  {const d=await boot({src});d.f.st.beforeCommit=()=>{const p=d.doc('PO-501');p.whIn=[Object.assign(IN(101,{S:5,M:10}),{id:'other',at:NOW,by:'afnan',byName:'Afnan'})];d.f.put('pos/PO-501',p);};
    const r=await d.tell('PO-501',IN(101,{S:5,M:10}));R('two at the same second: one receipt stays',r.code==='stale'&&d.doc('PO-501').whIn.length===1&&d.doc('PO-501').whIn[0].by==='afnan');}
  {const d=await boot({src}),e=IN(101,{S:5,M:10},{id:'one'});await d.tell('PO-501',e);const r=await d.tell('PO-501',e);R('sent twice (the answer was lost): saved once, and said saved',r.ok===true&&d.doc('PO-501').whIn.length===1);}
  {const d=await boot({src});await d.scan('STN-101');d.type('S','5');d.type('M','10');d.nav.onLine=false;d.f.st.offline=true;await d.press('Save');
    R('no internet: kept on the device, never called saved',/is not saved yet/.test(d.text())&&!/ is saved/.test(d.text())&&d.wait().length===1&&!d.doc('PO-501').whIn);const list=d.text();await d.scan('STN-101');
    R('and the batch cannot be counted a second time meanwhile',/Not saved yet, waits/.test(list)&&d.run('_whi.open')==='PO-501'&&d.run('_whiNow()')===null&&!d.el('whi-save'));
    const id=d.wait()[0].e.id;d.nav.onLine=true;d.f.st.offline=false;const b=await boot({src,fs:d.f,kept:d.kept});await tick(20);
    R('back, also after a reload: sent once with the same id, and it leaves the list',b.wait().length===0&&b.doc('PO-501').whIn.length===1&&b.doc('PO-501').whIn[0].id===id);
    R('another person on the device has his own list',(b.who('mustafa'),b.wait().length===0)&&mine(d).length>0&&mine(d).every(k=>/:umair$/.test(k)));}
  {const d=await boot({src});await d.scan('STN-101');d.type('S','5');d.type('M','9');d.nav.onLine=false;d.f.st.offline=true;await d.press('Save');d.type('M','9');await d.press('Save');
    const p=d.doc('PO-501');p.stockTransfers=stn(101,48,{S:5,M:9});d.f.put('pos/PO-501',p);d.nav.onLine=true;d.f.st.offline=false;await d.run('whiSend()');await tick(10);
    R('QC changed the paper meanwhile: not saved, said, the entry stays',/QC changed STN-101/.test(d.text())&&d.wait().length===1&&!!d.wait()[0].bad&&!d.doc('PO-501').whIn);
    await d.press('Look again');R('Look again puts the count back into the boxes',d.val('M')==='9'&&d.val('S')==='5'&&d.wait().length===0);}
  {const d=await boot({src,full:true});await d.scan('STN-101');d.type('S','5');R('a device that keeps nothing: said, the count goes on',/cannot keep the count/.test(d.run('_whi.msg.text'))&&d.run('whiTotal(_whiCount("PO-501","STN-101"))')===5);
    d.type('M','10');d.nav.onLine=false;await d.press('Save');R('and with no internet it says that it is not kept',/Leave this page open/.test(d.text()));}
  {const d=await boot({src}),e=IN(101,{S:5,M:10},{id:'one'});await d.tell('PO-501',e);await d.scan('PO-501');await d.press('Take back');await d.press('Take it back');
    R('take back asks why',/Write why/.test(d.text())&&d.doc('PO-501').whIn.length===1);
    const i=d.el('whi-why');i.value='wrong bag';i.oninput();await d.press('Take it back');const l=d.doc('PO-501').whIn;
    R('taken back: a second entry, the first is not touched, it waits again',l.length===2&&l[0].id==='one'&&l[1].what==='undo'&&l[1].undo==='one'&&l[1].why==='wrong bag'&&/Count STN-101/.test((await d.scan('PO-501'),d.text())));}
  {const d=await boot({src,u:'mustafa',door:'ops'});R('Production Ops uses the POs in memory, it reads only the urgent units',/Waiting \(4\)/.test(d.text())&&J(d.f.st.reads)===J(['getDocs urgent_units where']));
    await d.tell('PO-501',IN(101,{S:5,M:10}));d.run('_whi.view="tu";_whiPaint()');await d.press('Done in TU');
    R('Done in TU: an entry with these pieces, and it leaves the list',(e=>e.what==='tu'&&J(e.sizes)===J({S:5,M:10}))(d.doc('PO-501').whIn[1])&&/Nothing to correct in TU/.test(d.text()));}
  {const d=await boot({src});await d.tell('PO-501',IN(101,{S:5,M:10}));d.run('_whi.view="tu";_whiPaint()');const r=await d.tell('PO-501',{what:'tu',sizes:{S:5,M:10}});
    R('Umair sees For TU, he cannot mark it, and nothing tells him to press',/Add in TU/.test(d.text())&&/You have nothing to do here/.test(d.text())&&!/press Done/.test(d.text())&&!d.btn('Done in TU').length&&r.code==='forbidden');}
  {const d=await boot({src,u:'claude',door:'ops'});await d.scan('STN-101');const r=await d.tell('PO-501',IN(101,{S:5,M:10}));await d.scan('GT1-S');
    R('the test login sees everything and saves nothing',/waits to be counted/.test(d.text())&&!d.el('whi-save')&&r.code==='forbidden'&&d.f.st.tx===0&&!mine(d).length);
    const seen=[];for(const u of ['umair','afnan','ammar','mustafa','claude','faizan','uzaib','waqas','raees']){d.who(u);seen.push(u+':'+(d.run('whiCanSee()')?1:0)+(d.run('whiCanSave()')?1:0)+(d.run('phTabsFor?phTabsFor().some(t=>t.id==="warehouse"):false')?1:0));}
    R('who sees, who saves, who has the tab',seen.join()==='umair:110,afnan:111,ammar:111,mustafa:111,claude:101,faizan:000,uzaib:000,waqas:000,raees:000');}
  {const d=await boot({src}),p=d.doc('PO-501');p.code='POLO12';d.f.put('pos/PO-501',p);d.f.put('shopify_articles/POLO12',{variants:{S:[{barcode:'896404121'}]}});await d.scan('896404121');
    R('the barcode of a piece with no batch open is not read as a PO number',/896404121 is a piece\. It was not counted\. First scan the PO/.test(d.text())&&!d.f.st.reads.some(r=>/896404121/.test(r)));
    await d.scan('PO-501');await d.scan('POLO12-M');await d.scan('896404121');R('an article that begins with PO: its pieces count',d.val('M')==='1'&&d.val('S')==='1');
    const put=v=>{const i=d.el('whi-scan');i.value=v;i.oninput();d.a.run('_whiScan.reset()');};let t=1e6;d.a.run('performance={now:()=>__t}');   // a phone that puts the text in without a key
    const go=async at=>{d.a.ctx.__t=at;put('896404121');const i=d.el('whi-scan');i.onkeydown({key:'Shift',timeStamp:0});i.oninput();await tick(200);};await go(t);await go(t+2000);await go(t+4000);
    R('a phone that types without keys: each scan of the same barcode counts',d.val('S')==='4');}
  {const d=await boot({src});await d.scan('PO-502');await d.scan('8964041');R('two papers open and none picked: a piece is refused, he is told to press the paper',/First press the paper that is with it/.test(d.text()));}
  {const d=await boot({src});await d.scan('STN-101');d.type('S','5');d.type('M','9');d.a.ctx.__c='GT1-M';d.run('whiTake(__c,9e8)');await d.press('Save');await tick(10);
    R('a piece scanned just before Save is in the count that is saved',(d.doc('PO-501').whIn||[{sizes:{}}])[0].sizes.M===10);}
  {const d=await boot({src});await d.scan('STN-101');d.type('S','5');d.type('M','10');let go;const w=new Promise(r=>go=r),was=d.a.ctx.runTransaction;d.a.ctx.runTransaction=async(...a)=>{await w;return was(...a);};
    await d.press('Save');await d.scan('GT1-M');const told=/GT1-M was not counted: the count is being saved/.test(d.text()),shut=d.el('whi-n-M').disabled;go();await tick(20);
    R('a piece scanned while the save is under way: said loud that it is not counted, the boxes are shut',told&&shut&&d.doc('PO-501').whIn[0].sizes.M===10);}
  {const d=await boot({src}),e=IN(101,{S:5,M:10});await d.scan('STN-101');d.type('S','5');d.type('M','10');const was=d.a.ctx.runTransaction;d.a.ctx.runTransaction=async(...a)=>{await was(...a);d.a.ctx.runTransaction=was;throw new Error('deadline-exceeded');};
    await d.press('Save');const first=/Not saved/.test(d.text());await d.press('Save');R('the save reached the server, its answer did not: Save again says saved, one receipt',first&&/STN-101 of PO-501 is saved: 15 pieces/.test(d.text())&&d.doc('PO-501').whIn.length===1);}
  {const d=await boot({src}),two=await boot({src,fs:d.f,u:'mustafa',door:'ops'});await d.scan('STN-101');d.type('S','4');await two.tell('PO-501',IN(101,{S:5,M:10},{id:'m1'}));d.type('M','10');await d.press('Save');d.type('S','4');await d.press('Save');
    await two.tell('PO-501',{what:'undo',undo:'m1',why:'x'});const told=/Mustafa received STN-101 already: 15 pieces\. You counted 14 pieces/.test(d.text());await d.scan('PO-501');R('received by another person, then taken back: the boxes start empty, no old count',told&&/Count STN-101/.test(d.text())&&d.val('S')===''&&d.val('M')==='');}
  {const d=await boot({src}),two=await boot({src,fs:d.f,u:'mustafa',door:'ops'});await d.scan('STN-101');d.type('S','5');d.type('M','10');d.nav.onLine=false;await d.press('Save');
    await two.tell('PO-501',IN(101,{S:5,M:10},{id:'m1'}));await two.tell('PO-501',{what:'undo',undo:'m1',why:'wrong bag'});d.nav.onLine=true;await d.run('whiSend()');await tick(10);
    R('a count that waited, and the batch was taken back meanwhile: not saved by itself, he looks again',/was received and taken back after you counted it/.test(d.text())&&d.doc('PO-501').whIn.length===2);}
  {const d=await boot({src}),n=()=>d.f.st.reads.filter(r=>r==='getDocs stock_transfers where').length;d.run('whiRender(__host,"page")');await tick(10);const a=n();d.run('_whi.readAt-=11*60000;whiRender(__host,"page")');await tick(15);
    R('opened again after ten minutes the list is read again, before that it is not',a===1&&n()===2);}
  {const d=await boot({src,u:'faizan'});R('anybody else: no entry, nothing is read',/for the warehouse/.test(d.text())&&d.f.st.reads.length===0);}
  {const d=await boot({src});d.f.st.offline=true;await d.scan('STN-999');R('a paper that is not in the list and no internet: said, not "not on file"',/No internet, and STN-999/.test(d.text()));d.f.st.offline=false;await d.scan('STN-999');R('a paper nobody knows: loud',/STN-999 is not on file/.test(d.text()));
    await d.scan('GT1-S');R('a piece with no batch open: first the PO',/First scan the PO/.test(d.text()));}
  if(!part)await urgent(src,R);
  return out;
}
/* the tab "Urgent units" (js/wh-urgent.js) on the same screen */
const ART={'articles/GT1':{code:'GT1',name:'Tee one',sizes:['S','M'],bars:{M:'77002'},active:true},'articles/GT2':{code:'GT2',name:'Hoodie two',sizes:['S','XXL'],active:true},'articles/GHD012':{code:'GHD012',name:'Zipper three',sizes:['S'],active:true},'articles/GX9':{code:'GX9',name:'Old one',active:false}};
const line=(id,code,units,o)=>Object.assign({id:id,code:code,name:code+' name',units:units,note:'',at:NOW-30*HOUR,by:'umair',byName:'Umair',open:true},o);
async function urgent(src,R){
  const start=async o=>{const f=makeFs();Object.keys(DOCS).forEach(k=>f.put(k,DOCS[k]));Object.keys(ART).forEach(k=>f.put(k,Object.assign({},DOCS[k],ART[k])));const d=await boot(Object.assign({src,fs:f},o));
      d.tab=()=>d.press('Urgent units');d.li=t=>d.a.ctx.__dom.all(d.host,n=>n.tagName==='LI'&&n.textContent.includes(t)).map(n=>n.textContent)[0]||'';
      d.lines=()=>f.keys('urgent_units/').map(k=>clone(f.store.get(k)));d.set=(id,v)=>{const i=d.el(id);i.value=v;i.oninput();};d.rows=()=>JSON.parse(d.run('JSON.stringify(urgDraft().rows)'));d.urgReads=()=>f.st.reads.filter(x=>/urgent_units/.test(x)).length;return d;};
  const undo=(id,of)=>({id:id,what:'undo',undo:of,why:'x'});
  {const d=await start({lines:[line('a','GT1',20),line('b','GT1',12,{at:NOW-29*HOUR}),line('c','GT2',7,{sizes:{S:3,M:4},poId:'PO-502',due:'2020-01-01',note:'Dolmen shop'}),line('z','GT9',5),line('old','GT1',9,{open:false,done:{at:NOW,by:'umair',byName:'Umair'}})]}),t=d.text();
    R('urgent: the tab has the count of open lines',d.el('whi-t-urg').textContent==='Urgent units4');
    R('urgent: a batch that can fill a line is marked and stands on top with the urgent ones',J((t.match(/STN-\d+/g)||[]).slice(0,4))===J(['STN-101','STN-102','STN-103','STN-104'])&&/32 urgent units, any of 2 POs/.test(d.li('STN-101'))&&/Urgent32 urgent units, any of 2 POs/.test(d.li('STN-104'))&&/Urgent units: 3/.test(d.li('STN-102'))&&/Urgent units: 4/.test(d.li('STN-103')));
    await d.tab();R('urgent: a line says asked, received, left, who, when, due, note, its PO',/20Asked0Received since asked20Left/.test(d.li('STN-104'))&&/GT2 name/.test(d.li('Dolmen'))&&/S 3, M 4/.test(d.li('Dolmen'))&&/Late, needed by/.test(d.li('Dolmen'))&&/Dolmen shopUmair, .*Only from PO-502/.test(d.li('Dolmen'))&&/STN-102 waits: 5 pieces/.test(d.li('Dolmen')));
    R('urgent: nothing at hand is said',/Nothing of it waits here/.test(d.li('GT9')));
    await d.tell('PO-501',IN(101,{S:5,M:10},{id:'one'}));d.run('_whiPaint()');const one=[/15Received since asked5Left/.test(d.li('20Asked')),/0Received since asked12Left/.test(d.li('12Asked'))];
    await d.tell('PO-503',IN(104,{S:5,M:10},{id:'two'}));d.run('_whiPaint()');
    R('urgent: two lines of one article share what is received, the older one first',one.every(Boolean)&&/Enough received/.test(d.li('20Asked'))&&/20Received/.test(d.li('20Asked'))&&/10Received since asked2Left/.test(d.li('12Asked')));
    await d.tell('PO-501',undo('u1','one'));d.run('_whiPaint()');R('urgent: a receipt taken back does not count any more',/15Received since asked5Left/.test(d.li('20Asked'))&&/0Received since asked12Left/.test(d.li('12Asked')));
    await d.tell('k-502',IN(102,{S:5}));d.run('_whiPaint()');R('urgent: a line with a PO counts that PO, by size',/3Received since asked4Left/.test(d.li('Dolmen'))&&/STN-103/.test(d.li('Dolmen')));}
  {const d=await start({lines:[line('a','GT1',20)]});await d.tab();await d.press('Arrived');R('urgent: Arrived asks first, with the article and the units, and says it stays',/Did 20 units of GT1 name \(GT1\) arrive\? This cannot be undone/.test(d.text())&&d.lines()[0].open&&d.f.st.tx===0);
    await d.press('Cancel');const shut=!/This cannot be undone/.test(d.text());await d.press('Arrived');await d.press('Yes, 20 units arrived');const l=d.lines()[0];R('urgent: arrived is saved and the line leaves the list',shut&&!l.open&&l.done.by==='umair'&&/GT1 name: arrived/.test(d.text())&&/No urgent units are asked for/.test(d.text())&&d.el('whi-t-urg').textContent==='Urgent units0');
    await d.press('Show closed lines');R('urgent: closed lines can be looked up',/Arrived .*, Umair/.test(d.text()));}
  {const d=await start({lines:[line('a','GT1',20),line('m','GT2',5,{by:'mustafa',byName:'Mustafa'})]});await d.tab();R('urgent: Umair takes back his own line, not the line of another',d.btn('Take back').length===1&&d.btn('Arrived').length===2);
    await d.press('Take back');await d.press('Take back');const none=d.lines().every(l=>l.open)&&/Write the reason first/.test(d.text());d.set('whu-why','typed twice');await d.press('Take back');R('urgent: taking back wants a reason, and keeps it',none&&d.lines().some(l=>!l.open&&l.back.why==='typed twice'));}
  {const d=await start();await d.tab();const before=d.f.st.reads.length;await d.press('Add urgent units');const cost=d.f.st.reads.slice(before);
    R('urgent: the form reads the product records only, once',J(cost)===J(['getDocs articles']));
    await d.scan('GT1-M');await d.scan('77002');R('urgent: a piece scanned into the form adds its article, once',J(d.rows().map(r=>r.code))===J(['GT1'])&&/GT1 is in the form already/.test(d.text())&&d.run('_whi.view')==='urg'&&d.run('_whi.open')===null);
    d.f.put('shopify_articles/GHD012',{variants:{S:{barcode:'555123'}}});await d.scan('555123');R('urgent: a barcode that only Shopify has: the Shopify copy is read for it',J(d.rows().map(r=>r.code))===J(['GT1','GHD012']));
    await d.scan('PO-502');R('urgent: a PO scanned into the form adds its article, for that PO',J(d.rows().map(r=>[r.code,r.poId]))===J([['GT1',''],['GHD012',''],['GT2','PO-502']])&&!/Count STN/.test(d.text()));
    await d.scan('999888777');const no=/999888777 is not known\. It was not added/.test(d.text());await d.scan('STN-101');R('urgent: an unknown code is refused loud, a paper asks to close the form',no&&/STN-101 is a paper to receive/.test(d.text())&&d.rows().length===3);
    await d.scan('hoodie');R('urgent: words typed in the scan box search the articles',d.el('whu-find').value==='hoodie'&&d.btn('GT2').length>0);
    const r=d.rows();d.set('whu-n-'+r[0].id,'40');d.set('whu-n-'+r[1].id,'5');await d.press('By size',2);d.set('whu-n-'+r[2].id,'3');d.set('whu-n-'+r[2].id+'-2XL','4');d.set('whu-note','for the shop');const due=d.el('whu-due');due.value='2099-01-01';due.onchange();
    const e2=await start({fs:d.f,kept:d.kept});await e2.tab();R('urgent: what is typed stays on the device until it is saved, and says so',/3 typed, not saved yet/.test(e2.text()));
    await d.press('Save 3 articles, 52 units');const L=d.lines();
    R('urgent: several lines at once, in one save, one record each',L.length===3&&d.f.st.commits.length===1&&J(L.map(l=>[l.code,l.units,l.sizes||0,l.poId||'',l.due,l.note,l.by]))===J([['GT1',40,0,'','2099-01-01','for the shop','umair'],['GHD012',5,0,'','2099-01-01','for the shop','umair'],['GT2',7,{S:3,'2XL':4},'PO-502','2099-01-01','for the shop','umair']])&&/Saved: 3 articles/.test(d.text())&&d.rows().length===0);
    await d.scan('STN-101');R('urgent: with the form closed a scan counts as before',/Count STN-101/.test(d.text()));}
  {const d=await start();await d.tab();await d.press('Add urgent units');await d.scan('GT1');const id=d.rows()[0].id;d.set('whu-n-'+id,'4');d.set('whu-po-'+id,'502');await d.press('Save 1');const other=/PO-502 is for GT2, not for GT1/.test(d.text());d.set('whu-po-'+id,'PO-999');await d.press('Save 1');
    R('urgent: a typed PO is looked up: one of another article or not on file is refused',other&&/PO-999 is not on file/.test(d.text())&&d.lines().length===0);
    d.set('whu-po-'+id,'');d.nav.onLine=false;await d.press('Save 1');R('urgent: no internet: not saved, said, the number stays',/It is not saved/.test(d.text())&&d.lines().length===0&&d.el('whu-n-'+id).value==='4');
    d.nav.onLine=true;await d.press('Save 1');R('urgent: back: saved once',d.lines().length===1);}
  {const UN=/It is not known if it was saved\. What you typed is still here/,lose=(d,reach)=>{const was=d.a.ctx.runTransaction;d.a.ctx.runTransaction=async(...a)=>{d.a.ctx.runTransaction=was;if(reach)await was(...a);throw Object.assign(new Error('The service is currently unavailable.'),{code:'unavailable'});};};
    for(const reach of [true,false]){
      const d=await start();await d.tab();await d.press('Add urgent units');await d.scan('GT1');await d.scan('PO-502');const r=d.rows();d.set('whu-n-'+r[0].id,'4');d.set('whu-n-'+r[1].id,'6');lose(d,reach);await d.press('Save 2');
      const a=UN.test(d.text())&&!/not saved/i.test(d.text())&&d.el('whu-n-'+r[0].id).value==='4'&&d.lines().length===(reach?2:0);
      d.nav.onLine=false;await d.press('Save 2');const b=UN.test(d.text())&&!/It is not saved/.test(d.text());d.nav.onLine=true;
      const e2=await start({fs:d.f,kept:d.kept});await e2.tab();await e2.press('Add urgent units');if(reach)e2.set('whu-n-'+r[0].id,'9');await e2.press('Save 2');
      R('urgent: the line breaks while adding, '+(reach?'it was saved':'it was not saved')+': not known, what was typed stays, also without internet after it',a&&b);
      R('urgent: and saved again after a reload, '+(reach?'the lines are there: none twice, and it says what is saved':'they are saved, once'),d.lines().length===2&&J(d.lines().map(l=>l.units).sort())==='[4,6]'&&e2.rows().length===0&&(reach?/GT1 4/:/Saved: 2 articles/).test(e2.text()));
    }
    const d=await start({lines:[line('a','GT1',20),line('b','GT2',5)]});await d.tab();lose(d,false);await d.press('Take back');d.set('whu-why','typed twice');await d.press('Take back');
    const a=UN.test(d.text())&&d.el('whu-why').value==='typed twice'&&d.lines().every(l=>l.open);d.nav.onLine=false;await d.press('Take back');const b=UN.test(d.text());d.nav.onLine=true;await d.press('Take back');
    R('urgent: the line breaks while taking back: not known, the reason stays, pressed again it is saved',a&&b&&d.lines().filter(l=>!l.open&&l.back.why==='typed twice').length===1);
    lose(d,true);await d.press('Arrived');await d.press('Yes, 5 units arrived');await tick(20);const n=d.f.st.commits.length;
    R('urgent: Arrived was saved and its answer lost: the list is read, it says arrived, one record',/GT2 name: arrived/.test(d.text())&&!UN.test(d.text())&&d.lines().filter(l=>l.done&&l.done.by==='umair').length===1&&!/This cannot be undone/.test(d.text())&&n===d.f.st.commits.length);}
  {const d=await start({lines:[line('a','GT1',20),line('late','GT1',12,{at:NOW-29*HOUR,due:'2020-01-01'})]});await d.tell('PO-501',IN(101,{S:5,M:10}));await d.tab();
    R('urgent: the earliest due gets the pieces first, then the older line',/12Received since asked0Left/.test(d.li('12Asked'))&&/3Received since asked17Left/.test(d.li('20Asked')));
    await d.press('Arrived');await d.press('Yes, 12 units arrived');const now=d.li('20Asked');await d.press('Refresh');await d.tab();
    R('urgent: a line marked Arrived keeps its pieces, also after Refresh: the other line does not get them',/3Received since asked17Left/.test(now)&&/3Received since asked17Left/.test(d.li('20Asked')));}
  {const d=await start({refuse:true}),list=d.text();R('urgent: the read is refused: To receive is as before, no error on it',/Waiting \(4\)/.test(list)&&!/could not|switched on|not allowed/i.test(list)&&d.el('whi-t-urg').textContent==='Urgent units?');
    await d.tab();R('urgent: the read is refused: one calm line on its own tab, no Add',/not switched on yet\. Everything else on this page works/.test(d.text())&&!d.btn('Add urgent units').length&&!/No urgent units/.test(d.text())&&d.run('String(_whi.msg)')==='null');
    await d.scan('STN-101');d.type('S','5');d.type('M','10');await d.press('Save');R('urgent: the read is refused: receiving still saves',d.doc('PO-501').whIn.length===1);}
  {const d=await start({lines:[line('a','GT1',20)]});d.f.st.offline=true;await d.press('Refresh');await d.tab();R('urgent: no internet: the older list stays and says it may be old',/This list may be old/.test(d.text())&&/20Asked/.test(d.text()));}
  {const d=await start({u:'claude',door:'ops',lines:[line('a','GT1',20)]});await d.tab();const r=await d.run('urgClose(urgState().lines[0],"done")');R('urgent: the test login sees it and saves nothing',/20Asked/.test(d.text())&&!d.btn('Arrived').length&&!d.btn('Take back').length&&!d.btn('Add urgent').length&&r.code==='forbidden'&&d.f.st.tx===0);}
  {const d=await start({u:'mustafa',door:'ops',lines:[line('a','GT1',20)]});await d.tab();R('urgent: Production Ops shows the same list, and the three may end any line',/20Asked0Received/.test(d.text())&&d.btn('Arrived').length===1&&d.btn('Take back').length===1);}
  {const x='<img src=x onerror=alert(1)>',d=await start({lines:[line('a',x,5,{name:x,note:x,byName:x})]});await d.tab();R('urgent: stored text is text',d.html().indexOf('<img src=x')<0&&d.text().includes(x));}
  {const d=await start({lines:[line('a','GT1',20,{at:NOW-100*24*HOUR})]});await d.tab();R('urgent: a line from before the 90 days that were read: not known, never 0',/Not knownReceived since asked-Left/.test(d.text()));}
}
module.exports=async function(){
  const s=suite('wh-receive');
  s.section('the screen and the saves');
  const R=await checks();Object.keys(R).forEach(k=>s.ok(k,R[k]));
  s.section('wiring');
  {
    const IX=read('index.html'),SW=read('sw.js'),T=read('js/wh-receive.js');
    ['js/wh-core.js','js/urgent-core.js','js/urgent-save.js','js/wh-receive.js','js/wh-urgent.js','css/wh-receive.css','css/grvy-studio.css'].forEach(f=>s.ok(f+' loaded once, precached once',IX.split('/'+f+'?v=').length===2&&SW.split("'/"+f+"'").length===2));
    s.ok('the rules come after por-core, the screen after what it uses',['ph-ui','ph-write','scan-box','wh-core'].every(f=>IX.indexOf('/js/'+f+'.js')<IX.indexOf('/js/wh-receive.js'))&&IX.indexOf('/js/por-core.js')<IX.indexOf('/js/wh-core.js'));
    const U=read('js/wh-urgent.js');s.ok('the urgent tab writes through js/urgent-save.js only, loaded after it',!/runTransaction|tx\.|updateDoc|setDoc|addDoc|deleteDoc|innerHTML/.test(U)&&IX.indexOf('/js/urgent-core.js')<IX.indexOf('/js/urgent-save.js')&&IX.indexOf('/js/urgent-save.js')<IX.indexOf('/js/wh-receive.js')&&IX.indexOf('/js/wh-receive.js')<IX.indexOf('/js/wh-urgent.js'));
    const I=read('js/ph-i18n.js'),K=[...I.matchAll(/A\('((?:urg|whu)\.[a-z_]+)','(?:[^'\\]|\\.)*','([^']*)'/g)],has=new Set(K.map(m=>m[1])),used=[...U.matchAll(/'((?:urg|whu)\.[a-z_]+)'/g)].map(m=>m[1]);
    s.eq('every word of the urgent tab is in js/ph-i18n.js',used.filter(k=>!has.has(k)).join(),'');s.eq('and no whu word is unused',K.map(m=>m[1]).filter(k=>/^whu/.test(k)&&!used.includes(k)).join(),'');s.ok('each has its Urdu',K.filter(m=>/^whu/.test(m[1])).every(m=>/[\u0600-\u06FF]/.test(m[2])));
    s.ok('one write in the file, only whIn',(T.match(/tx\.(update|set|delete)\(/g)||[]).length===1&&/tx\.update\(ref,\{whIn:r\.list\}\)/.test(T)&&!/updateDoc|setDoc|addDoc|deleteDoc|innerHTML/.test(T));
    s.ok('the catcher leaves the scan box alone',/phk\|poe\|whi/.test(read('js/scan-box.js')));
    {const a=loadApp({files:FILES.concat('js/hrm.js','js/warehouse-sales.js','js/accounts.js'),currentPage:'fulfillment',globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});a.run('session=_gvSessionFrom(USER_DEFS.find(x=>x.u==="umair"),"u-umair");buildNav()');
      const h=a.el('sidebar').innerHTML,n=x=>h.split('>'+x+'<').length-1;s.eq("Umair's menu: From QC once, his own Accounts once, not the Accounts of the owners",[n('From QC'),n('Accounts'),/id="nav-fulfillment-accounts"/.test(h),/id="nav-accounts"/.test(h)].join(),'1,1,true,false');}
    s.ok('the paper carries the barcode of the PO',/type:'stock-transfer',data:\{[^}]*barcode:_bscBars\(po\.id\)/.test(read('js/production.js')));
    const css=read('css/wh-receive.css').replace(/url\([^)]*\)/g,'').replace(/\/\*[\s\S]*?\*\//g,'');
    s.ok('colours only from the Studio variables',!/#[0-9a-f]{3,8}\b(?![^{]*\{)|rgba?\(|oklch\(|hsl/i.test(css.replace(/#(main-content|whi-scan)/g,'')));
  }
  s.section('each guard undone once: a named check fails');
  for(const b of [
    ['urgent: with the form closed a scan counts as before',"if(whuTakes())return whuScan(code);","if(_whi.view!=='x')return whuScan(code);"],
    ['the same code within 0.3 s counts once',"if(code===_whi.lastCode&&Math.abs(at-_whi.lastAt)<_WHI_TWICE_MS)return _whi.line;",""],
    ['a piece of another article: refused, nothing counted',"if(!l.length)return B.missing","if(!l.length)return _whiOne(po,now.b,'S')||B.missing"],
    ['one barcode on two sizes: asked, and Save waits',"if(_whi.ask.length)_whiSay","if(false)_whiSay"],
    ['sent twice (the answer was lost): saved once, and said saved',"if(r.same)return;","if(r.same)throw _phRefuse('refused','x');"],
    ['no internet: kept on the device, never called saved',"The count is kept on this device and is not saved yet.","The count is saved."],
    ['and the batch cannot be counted a second time meanwhile',"b&&!_whiWaitIn(b.stn)?","b?"],
    ['back, also after a reload: sent once with the same id, and it leaves the list',"sent++;_whiDrop(x.n);","sent++;"],
    ['QC changed the paper meanwhile: not saved, said, the entry stays',"Object.assign({},y,{bad:r.error})","null"],
    ['saved: one entry in one transaction, nothing else on the PO changes, no other record',"{whIn:r.list}","{whIn:r.list,currentStage:'done'}"],
    ['the test login sees everything and saves nothing',"if(!whiMay(a.job,e.what==='tu'?'tu':'in'))return","if(false)return"],
    ['another person on the device has his own list',"'groovy-whi-'+k+':'+_phActor().u","'groovy-whi-'+k"],
    ['an STN number opens its batch, though two wait and the document has another name',"if(!po){const s=await getDocs","if(false){const s=await getDocs"]
  ]){
    const T=read('js/wh-receive.js');
    if(T.indexOf(b[1])<0){s.ok('"'+b[0]+'": the source line is there',false);continue;}
    let r;try{r=await checks({'js/wh-receive.js':T.split(b[1]).join(b[2])},/^urgent/.test(b[0])?'urgent':'rest');}catch(e){r={};}
    s.ok('undone, "'+b[0]+'" fails',r[b[0]]!==true);
  }
  return s;
};
module.exports.boot=boot;   // tests/smoke-layout.js draws the screen with it
