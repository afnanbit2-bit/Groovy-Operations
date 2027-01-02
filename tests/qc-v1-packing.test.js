/* QC flow v1, the Packing Team screens and Older POs (js/qc-v1-packing.js). Made-up data, a fake PIN server, and writers that answer with a toast as js/production.js does.
   Holds: the exact call and inputs of each save, each refusal, cancel, double click, offline, a wrong PIN, no answer, an unread list is never zero, and nothing drawn with the switch off.
   The real writers are pressed in tests/qc-v1-real-saves.test.js and tests/e2e-qc/screens-walk-packing.js. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness.js'),domkit=require('./ph-dom.js');
const {fixture,makeStore,NOW}=require('./qc-dept-fixture.js');
const {suite}=harness;
const ROOT=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify,tick=n=>new Promise(r=>setTimeout(r,n||0));
class FixedDate extends Date{constructor(...a){if(a.length)super(...a);else super(NOW);}static now(){return NOW;}}
const ROLE={packing:'packing',faizan:'packing'};
const STORE=()=>{const m={};return{getItem:k=>k in m?m[k]:null,setItem(k,v){m[k]=String(v);},removeItem(k){delete m[k];}};};
const e=(size,qty,x)=>Object.assign({size,qty,ts:new Date(NOW-3600000).toISOString(),by:'Basit'},x);
const PO=()=>[
  {id:'PO-10',fbKey:'K10',flow:2,name:'Tee',code:'EX1',poStatus:'in_production',currentStage:'qc',cutQty:{M:60,L:60},qcDispositions:[e('M',60,{kind:'passed'}),e('L',58,{kind:'passed'}),e('L',2,{kind:'bstock'})],stockTransfers:[e('M',20,{transferId:'STN-0009'})]},
  {id:'PO-11',fbKey:'K11',flow:2,name:'Polo <b>x</b>',code:'EX2',poStatus:'in_production',currentStage:'qc',cutQty:{M:5},qcDispositions:[]},
  {id:'PO-9',fbKey:'K9',name:'Old tee',code:'OL1',poStatus:'in_production',currentStage:'packing',cutQty:{M:60,L:60},packingReceipts:[e('M',40,{receiptId:'R1'}),e('L',60,{receiptId:'R1'})]}];

function load(user,o){
  o=Object.assign(o||{},Object.assign({on:true,pins:{},stock:true,pos:true},o));   // the same object, so a test can change the answer later
  const st=makeStore(fixture()),toasts=[],calls=[],posts=[],prints=[],presses=[];   // presses: the press id each save handed to its writer (review 6)
  const ctx0={Date:FixedDate,currentPage:'qc-dept',allPOs:[],allBstockItems:[],allBstockCartons:[],localStorage:STORE(),sessionStorage:STORE(),location:{hash:''},history:{replaceState(){}},setInterval,clearInterval,setTimeout,clearTimeout,
    navigator:{onLine:true},auth:{currentUser:{getIdToken:async()=>'t'}},USER_DEFS:[],_gpEsc:s=>String(s),isPacking:()=>ROLE[user]==='packing',showToast:(m,x)=>{toasts.push({m:String(m),e:x});}};
  const app=harness.loadApp({files:['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-i18n.js'],session:{uid:'u-'+user,u:user,name:user,role:ROLE[user]||'worker',email:user+'@groovy.op'},globals:Object.assign({},st.api,ctx0)});
  const ctx=app.ctx,dom=domkit.install(ctx),mk=ctx.document.createElement,ls={};
  ctx.document.createElement=t=>{const n=mk(t);n.contains=x=>{for(let p=x;p;p=p.parentNode)if(p===n)return true;return false;};Object.defineProperty(n,'isConnected',{get(){for(let p=n;p;p=p.parentNode)if(p===dom.body)return true;return false;}});return n;};
  ctx.document.addEventListener=(t,f)=>{(ls[t]=ls[t]||[]).push(f);};ctx.document.removeEventListener=(t,f)=>{ls[t]=(ls[t]||[]).filter(x=>x!==f);};
  ctx.console={warn(){},log(){},error(){}};
  ctx.fetch=async(u,q)=>{const b=JSON.parse(q.body);posts.push(b.employeeId);return b.pin===o.pins[b.employeeId]?{ok:true,status:200,json:async()=>({ok:true,stamp:'stamp-'+posts.length,expiresAt:NOW+300000})}:{ok:false,status:401,json:async()=>({code:'wrong'})};};
  const run=f=>{let s=read(f);if(f==='js/qc-v1-write.js'&&o.on){if(!s.includes('const QCV1_ALL=false;'))throw new Error('the switch moved');s=s.replace('const QCV1_ALL=false;','const QCV1_ALL=true;');}vm.runInContext(s,ctx,{filename:f});};
  ['js/pos.js','js/production.js','js/qc-shared.js','js/qc-confirms.js','js/vendor-pass.js','js/ph-qc-write.js','js/qc-write.js','js/qc-flow.js','js/qc-v1-write.js','js/qc-v1-pin.js','js/qc-dept.js','js/qc-v1-ui.js','js/qc-v1-packing.js'].forEach(run);
  ['showToast','poAsk'].forEach(k=>Object.defineProperty(ctx.window,k,{get:()=>ctx[k],set:v=>{ctx[k]=v;}}));   // in a browser window IS the global scope; the harness keeps two
  const R=c=>app.run(c);
  ctx.__pos=PO();
  R('allPOs=__pos;_posLoadAt='+(o.pos?'1':'null')+';_posLoadFailed='+(o.posFail?"['pos']":'[]')+';');
  // what the SERVER holds (o.srv, by path; the page's copy may be older). o.down: no answer
  o.srv=Object.assign({'pos/K9':PO()[2],'pos/K10':PO()[0]},o.srv);o.asked=[];
  ctx.getDoc=async r=>{o.asked.push(r.path);if(o.down)throw new Error('net');const x=o.srv[r.path];return{exists:()=>!!x,data:()=>x,metadata:{fromCache:!!o.cacheOnly}};};
  ctx.getDocs=async()=>{o.asked.push('items');if(o.down)throw new Error('net');return{docs:(o.srv.items||[]).map((x,i)=>({id:'s'+i,data:()=>x})),metadata:{fromCache:false}};};
  const wants=[];ctx.__wants=wants;
  const sub="{first:true,server:"+!o.cache+",err:"+(o.stockErr?"{code:'x'}":'null')+",extra:{got:"+!!(o.stock&&!o.stockErr)+"}}";
  R("var _qcl={gen:1,subs:{bitems:"+sub+",bcartons:"+sub+"}};var qclWant=function(g){__wants.push(g);return "+(o.noLive?'null':'Promise.resolve(true)')+";};");
  ctx.__items=[{_id:'I1',cartonId:'C1',poId:'PO-10',productCode:'EX1',size:'L',qty:1}];ctx.__cartons=[{_id:'C1',id:'CTN-0001',no:1,status:'open'},{_id:'C0',id:'CTN-0000',no:0,status:'transferred'}];
  R('allBstockItems=__items;allBstockCartons=__cartons;');
  // writers that read the page and answer by toast, like the real ones
  const val=id=>{const n=ctx.document.getElementById(id);return n?n.value:null;};
  const answer=async()=>{if(o.hold)await o.hold;if(o.after)o.after(presses[presses.length-1],o);(o.say||[]).forEach(t=>ctx.window.showToast(t[0],t[1]));};
  const w=ctx.window;
  w.bookTransfer=async(k,x)=>{presses.push(x&&x.press);calls.push(['bookTransfer',k,x&&x.pin&&x.pin.stamp,{M:val('bc-in-M'),L:val('bc-in-L')}]);await answer();};
  w.packRecord=async(k,x)=>{presses.push(x&&x.press);calls.push(['packRecord',k,x&&x.pin&&x.pin.stamp,{M:val('pack-in-M'),L:val('pack-in-L')}]);await answer();};
  w.bstockAssign=async(k,z,x)=>{presses.push(x&&x.press);calls.push(['bstockAssign',k,z,x&&x.pin&&x.pin.stamp,val('bs-qty-'+k+'-'+z),val('bs-carton-'+k+'-'+z)]);await answer();const t=(o.say||[]).slice(-1)[0],no=t&&t[1];return no?{ok:false,code:/^Error: /.test(t[0])?'failed':'refused',error:t[0].replace(/^Error: /,'')}:{ok:true,itemId:'BSI-1',cartonId:'CTN-0001',size:z,qty:1};};   // and its result, as with the switch on
  w.bstockTransferCarton=async(id,x)=>{calls.push(['bstockTransferCarton',id,x&&x.pin&&x.pin.stamp,x&&x.asked]);await answer();const t=(o.say||[]).slice(-1)[0];return{ok:true,cartonId:id,already:!!(t&&/already/.test(t[0]))};};   // and its result, as with the switch on (the screen asks "Transfer out?" itself and takes the PIN)
  w.bstockPrintCarton=async id=>{prints.push(['carton',id]);};w.printDocument=async d=>{prints.push(d);if(o.printFails)throw new Error('no paper');};
  w.poAsk=()=>{calls.push(['THE WRITER ASKED']);return Promise.resolve({ok:false});};
  const btns=t=>dom.all(dom.body,n=>n.tagName==='BUTTON'&&(n.getAttribute('aria-label')===t||n.textContent===t||n.textContent.indexOf(t+' ')===0));
  const a={ctx,o,dom,R,toasts,calls,presses,posts,prints,wants,btns,text:()=>dom.body.textContent,
    press(t,n){const b=btns(t)[n||0];if(!b)throw new Error('no button "'+t+'" in: '+a.text().slice(0,400));if(!b.disabled)dom.click(b);return b;},
    set(label,v){const n=dom.all(dom.body,x=>/^(INPUT|SELECT)$/.test(x.tagName)&&x.getAttribute('aria-label')===label)[0];if(!n)throw new Error('no input '+label);n.value=v;dom.dispatch(n,n.tagName==='SELECT'?'change':'input');},
    go(id,arg){dom.main.textContent='';ctx.qcdRenderPage(dom.main);R('qcsGo('+J(id)+(arg?','+J(arg):'')+')');},
    box:()=>dom.byClass(dom.body,'qcs-pin').length,
    keys(s){String(s).split('').forEach(k=>(ls.keydown||[]).slice().forEach(f=>f({key:k,preventDefault(){},stopPropagation(){}})));},
    async pin(p){const who=R("qcsPeople()[0]");o.pins[who.employeeId]='1234';await until(()=>a.box(),'the PIN box');const b=btns(who.name)[0];if(b)dom.click(b);a.keys(p||'1234');a.press('Check PIN');},
    idle:()=>until(()=>!R('_qcs.saving'),'the save')};
  return a;
}
const until=async(f,what)=>{for(let i=0;i<300;i++){if(f())return true;await tick(2);}throw new Error('waited too long for '+what);};

module.exports=async function(){
  const s=suite('qc-v1-packing'),eq0=s.eq.bind(s);s.eq=(n,a,b)=>eq0(n,J(a),J(b));
  const src=read('js/qc-v1-packing.js'),prod=read('js/production.js');

  s.section('the file');
  s.ok('no em dash, no person named',!/\u2014/.test(src)&&!/'(qcteam|faizan|shahmeer|mustafa|ammar|afnan|claude|basit)'/i.test(src));
  s.ok('the writers still say what this file listens for',/`\$\{transferId\} booked ✓/.test(prod)&&/Receipt recorded ✓/.test(prod)&&/→ \$\{/.test(prod)&&/transferred ✓/.test(prod)&&/already transferred out/.test(prod)&&/poAsk\('Mark this carton as transferred out\?/.test(prod));

  s.section('Packing work');
  {
    const a=load('packing');a.go('pk-home');const t=a.text();
    s.ok('real counts',/POs ready to book/.test(t)&&/1 PO, 98 pieces passed and ready to send/.test(t)&&/1 carton is open|to put into a carton/.test(t),t);
    s.ok('no count-out, box count, close or sort button',!a.dom.all(a.dom.body,n=>n.tagName==='BUTTON').some(b=>/count|close|sort/i.test(b.textContent)));
    s.ok('says those steps are done as today',/not in the app yet/.test(t)&&/printed from TU as today/.test(t));
    a.press('Open STN draft');s.ok('goes on to the note',a.R("qcsHere('pk-stn')"));
    const b=load('packing',{stock:false});b.go('pk-home');s.ok('B-stock not read yet: never a zero',!/Nothing to box/.test(b.text())&&/Reading/.test(b.text()));
    const c=load('packing',{cache:true});c.go('pk-bstock');s.ok('only the device copy answered: still reading',!/Unassigned/.test(c.text()));
    b.R("_qcl.subs.bitems.extra.got=_qcl.subs.bcartons.extra.got=true");await tick(450);s.ok('it looks again by itself, without looping',/1 piece to put into a carton/.test(b.text())&&b.wants.length<5,String(b.wants.length));
    const d=load('packing',{posFail:true});d.go('pk-home');s.ok('POs refused: an error with a retry',/could not be read/.test(d.text())&&d.btns('Try again').length===1&&!/ready to book/i.test(d.text()));
    const f=load('packing',{stockErr:true});f.go('pk-bstock');s.ok('B-stock refused: an error with a retry',/could not be read/.test(f.text())&&f.btns('Try again').length===1);
    const g=load('packing',{noLive:true});g.go('pk-bstock');s.ok('no live link: says so',/does not have right now/.test(g.text()));
  }

  s.section('STN');
  {
    const o={say:[['STN-0010 booked ✓ — 12 pcs']]},a=load('packing',o);a.go('pk-stn','PO-10');
    s.ok('no draft is claimed',/booked directly/.test(a.text())&&!/draft saved|save draft/i.test(a.text()));
    a.press('Book stock transfer');s.ok('nothing typed',/Type how many pieces go in this note/.test(a.text())&&!a.box());
    a.set('Size M in this note','41');a.press('Book stock transfer');s.ok('more than ready',/Size M: 40 ready, you typed 41/.test(a.text())&&!a.box());
    a.set('Size M in this note','1.5');a.press('Book stock transfer');s.ok('not whole',/Size M: type a whole number/.test(a.text())&&!a.box());
    s.eq('none of these reached the writer',a.calls.length,0);
    a.set('Size M in this note','12');a.press('Book stock transfer');a.press('Book stock transfer');
    await a.pin();await a.idle();
    s.eq('one call, the PO key, the stamp, the typed sizes',a.calls,[['bookTransfer','K10','stamp-1',{M:'12',L:''}]]);
    s.ok('the number, and a claim until counted',/STN-0010 is booked/.test(a.text())&&/claim until Fulfilment counts it/.test(a.text()));
    s.ok('the screen tells it once, in its own words',a.toasts.filter(t=>/STN-0010/.test(t.m)).length===1);
    s.eq('the boxes are empty again',a.R("qcsDraft('pk-stn-PO-10').n"),{});
    a.press('Print STN-0009 again');await tick(5);
    s.eq('print again: the same note',[a.prints[0].type,a.prints[0].data.id,a.prints[0].data.total,a.prints[0].data.issuedBy,a.prints[0].data.fromLabel],['stock-transfer','STN-0009',20,'Basit','Packing Team']);
    o.printFails=true;a.press('Print STN-0009 again');await tick(5);s.ok('a print that fails is told',a.toasts.some(t=>/Could not print STN-0009: no paper/.test(t.m)&&t.e===true),J(a.toasts)+J(a.prints.length));

    const ref=async(say,re,name)=>{const b=load('packing',{say});b.go('pk-stn','PO-10');b.set('Size M in this note','5');b.press('Book stock transfer');await b.pin();await b.idle();
      s.ok(name,re.test(b.text())&&!/is booked:/.test(b.text())&&b.R("qcsDraft('pk-stn-PO-10').n.M")==='5',b.text().slice(-300));s.ok(name+': the toast is given back',b.R('showToast===window.showToast')&&b.toasts.length===0);};
    await ref([['Only 3 pcs of size M are ready to transfer now (you entered 5). Nothing was booked and no transfer number was used.',true]],/Only 3 pcs of size M are ready/,'another PC booked first: the writer\'s sentence, what was typed is kept');
    await ref([],/gave no clear answer/,'no answer is never called saved');
    const p=load('packing',{say:[['STN-0011 booked ✓ — 5 pcs'],['Could not open the PDF',true]]});p.go('pk-stn','PO-10');p.set('Size M in this note','5');p.press('Book stock transfer');await p.pin();await p.idle();
    s.ok('booked but the PDF failed: both are told',/STN-0011 is booked/.test(p.text())&&p.toasts.some(t=>/Could not open/.test(t.m)&&t.e===true),J(a.toasts)+J(a.prints.length));

    const c=load('packing');c.go('pk-stn','PO-10');c.set('Size M in this note','5');c.press('Book stock transfer');await until(()=>c.box(),'box');c.press('Cancel');await c.idle();
    s.ok('cancel at the PIN: nothing called, typed kept',c.calls.length===0&&c.R("qcsDraft('pk-stn-PO-10').n.M")==='5');
    const w=load('packing');w.go('pk-stn','PO-10');w.set('Size M in this note','5');w.press('Book stock transfer');await w.pin('9999');await until(()=>w.posts.length===1,'the PIN');await tick(10);s.ok('wrong PIN: nothing called',w.calls.length===0&&w.box()===1);
    const n=load('packing');n.go('pk-stn','PO-10');n.set('Size M in this note','5');n.ctx.navigator.onLine=false;n.press('Book stock transfer');await tick(5);s.ok('offline: no PIN, no call',/No connection. Nothing was saved/.test(n.text())&&!n.box()&&!n.calls.length);
    const v=load('claude');v.go('pk-stn','PO-10');s.ok('the test login looks only',v.btns('Book stock transfer')[0].disabled===true);
    const x=load('packing');x.go('pk-stn','PO-77');s.ok('unknown PO: a way on',/was not found/.test(x.text())&&x.btns('Choose a PO').length===1);
    x.go('pk-stn','PO-11');s.ok('nothing passed yet: says so, and names are text',/Nothing to send yet/.test(x.text())&&/Polo <b>x<\/b>/.test(x.text())&&x.btns('Book stock transfer').length===0);
  }

  s.section('B-stock');
  {
    const o={say:[['1 L → CTN-0001 ✓']]},a=load('packing',o);a.go('pk-bstock');
    a.press('Box PO-10 size L');
    s.ok('a new-style PO keeps the name: no word about the login',!/shows the login/.test(a.text()));
    const box=()=>a.press('Box',a.btns('Box').length-1),no=(re,name)=>{box();s.ok(name,re.test(a.text())&&!a.box()&&!a.calls.length,a.text().slice(-300));};
    no(/Type how many pieces go in/,'nothing typed');a.set('Pieces into the carton','9');no(/Only \d waiting, you typed 9/,'more than waiting');
    a.set('Pieces into the carton','1');no(/Choose a carton, or a new one/,'no carton');
    a.set('Carton','C1');box();await a.pin();await a.idle();
    s.eq('the PIN is checked, then the writer reads its own inputs',[a.posts.length,a.calls],[1,[['bstockAssign','K10','L','stamp-1','1','C1']]]);
    s.ok('told, and the sheet is closed',a.toasts.some(t=>t.m==='Boxed into CTN-0001.')&&!/Pieces into the carton/.test(a.text()));
    o.say=[['CTN-0001 transferred ✓']];a.calls.length=0;
    a.press('Transfer CTN-0001 out');s.eq('asks first',a.calls.length,0);a.press('Transfer out',a.btns('Transfer out').length-1);await a.pin();await a.idle();
    s.eq('the screen asked, took the PIN, and tells the writer both: one press, one PIN, the person\'s stamp',[a.posts.length,a.calls],[2,[['bstockTransferCarton','C1','stamp-2',true]]]);
    s.ok('and the carton line no longer says the record shows the login',!/shows the login|cannot keep your name/.test(a.text()));
    s.ok('a transferred carton can be printed, not transferred',a.btns('Print the sheet of CTN-0000').length===1&&a.btns('Transfer CTN-0000 out').length===0);
    a.press('Print the sheet of CTN-0001');s.eq('print',a.prints,[['carton','C1']]);
    const b=load('packing',{say:[['CTN-0001 was already transferred out by Basit.']],srv:{'bstock_cartons/C1':{status:'transferred'}}});b.go('pk-bstock');b.press('Transfer CTN-0001 out');b.press('Transfer out',b.btns('Transfer out').length-1);await b.pin();await b.idle();
    s.ok('already out on another PC: said so',b.toasts.some(t=>/was already transferred out/.test(t.m)));
  }

  s.section('Older POs');
  {
    const a=load('qcteam',{say:[['Receipt recorded ✓ — 7 pcs']]});a.go('older');
    s.ok('only the older PO is here',/PO-9 · Old tee/.test(a.text())&&!/PO-10/.test(a.text()));
    a.press('Record receipt');s.ok('nothing typed',/Type how many pieces arrived/.test(a.text()));
    a.set('Receive now PO-9 M','21');a.press('Record receipt');s.ok('over pending: blocked before the writer\'s browser question',/20 pending, you typed 21/.test(a.text())&&!a.box()&&!a.calls.length);
    a.set('Receive now PO-9 M','7');a.press('Record receipt');await a.pin();await a.idle();
    s.eq('the exact call',a.calls,[['packRecord','K9','stamp-1',{M:'7',L:null}]]);
    s.ok('no close is offered, and no writer id is left on the page',!a.btns('Close').length&&!a.ctx.document.getElementById('pack-in-M'));
    const m=load('shahmeer');m.go('older');s.ok('the manager is told there is no close',/no close button in the app today/.test(m.text()));
    const p=load('packing');p.go('older');s.ok('the Packing Team does not get it',/not part of your work/.test(p.text()));
  }

  s.section('a lost answer');
  {
    const ERR=[['Error: The network dropped.',true]],iso=ms=>new Date(ms).toISOString(),emp=load('packing').R('qcsPeople()[0].employeeId');
    const rows=(list,x)=>{const po=PO()[0];po[list]=po[list].concat(x);return po;};
    const stn=(x)=>({transferId:'STN-0010',size:'M',qty:5,ts:iso(NOW),by:'Basit',emp,...x});
    const go=async(o)=>{const a=load('packing',Object.assign({say:ERR},o));a.go('pk-stn','PO-10');a.set('Size M in this note','5');a.press('Book stock transfer');await a.pin();await a.idle();return a;};
    let a=await go({srv:{'pos/K10':rows('stockTransfers',[stn()])}});
    s.ok('STN: it is on the server: told as booked, with its number, boxes empty, one call',/STN-0010 is booked/.test(a.text())&&!/Not saved|not known/.test(a.text())&&a.calls.length===1&&!a.R("qcsDraft('pk-stn-PO-10').n.M"));
    for(const [n,x] of [['another person\'s',{emp:'other'}],['an older one',{ts:iso(NOW-60000)}],['other pieces',{qty:6}]]){a=await go({srv:{'pos/K10':rows('stockTransfers',[stn(x)])}});s.ok('STN: '+n+' is not taken for ours',/The server was asked and it is not there/.test(a.text())&&a.R("qcsDraft('pk-stn-PO-10').n.M")==='5');}
    const o={down:true};a=await go(o);s.ok('STN: the server cannot be asked: not known, never "Not saved"',/It is not known if this was saved/.test(a.text())&&!/Not saved/.test(a.text()));
    a.press('Book stock transfer');await tick(5);s.ok('and no second booking, no PIN asked',a.calls.length===1&&!a.box());
    a=await go({cacheOnly:true});s.ok('STN: the device\'s own copy proves nothing',/It is not known/.test(a.text()));
    a=await go({say:[['STN-0010 was already booked ✓ — nothing more was booked and no new transfer number was used.']],srv:{'pos/K10':rows('stockTransfers',[stn()])}});
    s.ok('STN: "was already booked" is a success in plain words',a.toasts.some(t=>/STN-0010 was already booked\. Nothing was booked twice/.test(t.m))&&/STN-0010 is booked/.test(a.text()));
    a=await go({});a.press('Book stock transfer');await a.pin();await a.idle();
    s.ok('STN: a second press of the same numbers hands the writer the SAME press id; other numbers get a new one',a.presses.length===2&&JSON.stringify(a.presses[0])===JSON.stringify(a.presses[1])&&/^\d{13}$/.test(String(a.presses[0].now))&&/^[a-z0-9]{4}$/.test(a.presses[0].rnd),JSON.stringify(a.presses));
    a.set('Size M in this note','6');a.press('Book stock transfer');await a.pin();await a.idle();
    s.ok('(and a changed number is a new press)',a.presses.length===3&&a.presses[2].rnd!==a.presses[0].rnd,JSON.stringify(a.presses));

    a=load('packing',{say:ERR,srv:{'pos/K10':rows('stockTransfers',[stn({ts:iso(NOW+1)})])}});a.R("_qcIdem['transfer:K10:[{\"size\":\"M\",\"qty\":5}]']={now:"+NOW+",rnd:'a1b2'}");a.go('pk-stn','PO-10');a.set('Size M in this note','5');a.press('Book stock transfer');await a.pin();await a.idle();
    s.ok('STN: the same person, the same pieces, another PC: not ours',/The server was asked and it is not there/.test(a.text())&&!/STN-0010 is booked/.test(a.text()));

    const item={poId:'PO-10',size:'L',qty:1,cartonId:'CTN-0002',assignedBy:load('packing').R('qcfStampByName(qcfPerson(qcsPeople()[0].employeeId),"packing")'),ts:NOW};
    const box=async o=>{const a=load('packing',Object.assign({say:ERR},o));a.go('pk-bstock');a.press('Box PO-10 size L');a.set('Pieces into the carton','1');a.set('Carton','__new__');a.press('Box',a.btns('Box').length-1);await a.pin();await a.idle();return a;};
    const SAVED=o=>Object.assign({after:function(p,o){o.srv.items=[Object.assign({},item,{id:'BSI-'+p.now+'-'+p.rnd})];}},o);   // the server holds the line under the id of THIS press (it is made when the button is pressed)
    let bo={srv:{items:[]}};a=await box(SAVED(bo));s.ok('box: it is there: told with its carton, sheet closed',a.toasts.some(t=>/boxed already, into CTN-0002/.test(t.m))&&!/Pieces into the carton/.test(a.text()));
    a=await box({srv:{items:[Object.assign({},item,{ts:NOW-60000})]}});s.ok('box: an older line is not ours',/it is not there/.test(a.text())&&/Pieces into the carton/.test(a.text()));
    a=await box({srv:{items:[Object.assign({},item,{assignedBy:'Nobody (Packing Team)'})]}});s.ok('box: another person\'s line is not ours',/it is not there/.test(a.text()));
    a=await box({down:true});s.ok('box: not known, and closing and opening the sheet again does not lose that',/It is not known/.test(a.text()));
    a.press('Close');a.press('Box PO-10 size L');s.ok('box: still said, still locked',/It is not known/.test(a.text())&&a.btns('Check again').length===1);a.o.down=false;a.o.srv.items=[Object.assign({},item,{id:'BSI-'+a.presses[0].now+'-'+a.presses[0].rnd})];a.press('Check again');await a.idle();await tick(5);s.ok('box: checked from the new sheet: told, and that sheet closes',a.toasts.some(t=>/CTN-0002/.test(t.m))&&!/Pieces into the carton/.test(a.text()));

    const old=async o=>{const a=load('qcteam',Object.assign({say:ERR},o));a.go('older');a.set('Receive now PO-9 M','7');a.press('Record receipt');await a.pin();await a.idle();return a;};
    const k9=(x)=>{const p=PO()[2];p.packingReceipts=p.packingReceipts.concat(x||[]);return p;},e9=load('qcteam').R('qcsPeople()[0].employeeId');
    let n=0;
    a=load('qcteam',{say:ERR});a.go('older');a.set('Receive now PO-9 M','7');const orig=a.ctx.getDoc;a.ctx.getDoc=async r=>{if(++n===2)a.o.srv['pos/K9']=k9([{receiptId:'RCV-'+a.presses[0].now+'-'+a.presses[0].rnd,size:'M',qty:7,ts:iso(NOW),by:'X',emp:e9}]);return orig(r);};a.press('Record receipt');await a.pin();await a.idle();
    s.ok('older receipt: it is there: told once, box empty',a.toasts.some(t=>/recorded already\. Nothing was added twice/.test(t.m))&&!a.R("qcsDraft('older-PO-9').n.M"));
    a=await old({srv:{'pos/K9':k9([e('M',15,{receiptId:'R2'})])}});s.ok('older receipt: a colleague received meanwhile: refused with the new number, the writer is not called',/only 5 pending now, you typed 7/.test(a.text())&&!a.calls.length);
    a=await old({down:true});s.ok('older receipt: the PO cannot be read: nothing saved, said so',/Nothing was saved/.test(a.text())&&!a.calls.length);
  }

  s.section('switch off');
  {
    const a=load('faizan',{on:false});a.R('var __n=0;_qcsPkPos=_qcsPkStock=_qcsPkHome=function(){__n++;return{};};');a.ctx.qcdRenderPage(a.dom.main);
    s.ok('nothing of this file is drawn or read',!/Packing work|STN draft/.test(a.text())&&/Ready to Barcode/.test(a.text())&&a.R('__n')===0);
  }
  return s;
};
