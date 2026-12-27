/* Inventory Intel ▸ "Already on order" (Oct 2026): the open production orders (POs) are read live (tests/shopify-po-live.test.js), an article's open pieces are
   worked out (arrival INFERRED from a stock jump, or a 45-day safety expiry) and shown as a chip; a failed read hides nothing.
   Built on the Needs Attention fixture (today 2026-08-31).
   What a PO does to the quantities is held by stock-calc, shopify-po-live and shopify-one-count. HAND-COMPUTED EXPECTATIONS:
     PO raised 07-17, today 08-31 -> age 45 days: expired (not open); raised 07-18 -> age 44: open, expires 09-01.
     Arrival: R2 stock jumps 28 -> 128 on 08-27 while it sells 5 a day: residual = 128-28+5 = 105. PO 200 (threshold max(5,100) = 100) raised
     08-20: arrived 08-27. PO 300 (threshold 150): still open. PO raised ON 08-27: arrived the same day (the pieces go up when the PO is issued); raised 08-28: still open. POs 60 and 40
     raised 08-20 / 08-21: jump 105 -> 60 arrives (rem 45), 40 arrives (45 >= max(5,20); rem 5); a PO of 60 raised 08-22 (threshold 30) stays open.
   Each "break" mutates the source and requires the named check to FAIL. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness'),fakeSnapshot=require('./fake-snapshot');
const {suite}=harness;
const J=JSON.stringify;
const SRC=fs.readFileSync(path.join(__dirname,'../js/shopify.js'),'utf8');
const NA=fs.readFileSync(path.join(__dirname,'shopify-needs-attention.test.js'),'utf8');
const FX=eval('('+NA.slice(NA.indexOf('function fixture(a){'),NA.indexOf('async function checks')).replace(/^function fixture/,'function')+')');
function load(src,extra){
  const store={};
  const a=harness.loadApp({files:['js/ph-core.js','js/stock-calc.js'],currentPage:'shopify-intel',session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
    globals:Object.assign({localStorage:{getItem:k=>store[k]==null?null:store[k],setItem(k,v){store[k]=String(v);},removeItem(k){delete store[k];}},getDocs:()=>Promise.resolve({forEach(){}}),getDoc:()=>Promise.resolve({exists:()=>false})},extra||{})});
  vm.runInContext(src,a.ctx,{filename:'shopify.js'});
  return a;
}
async function checks(src){
  const o={},a=load(src),R=c=>a.run(c);
  FX(a);
  // POs for the tests: [code, id, qty, day]
  const setPos=(list,state)=>{
    const m={};list.forEach(p=>{(m[p[0]]=m[p[0]]||[]).push({id:p[1],code:p[0],qty:p[2],day:p[3]});});
    R('_siPoByCode=new Map(Object.entries('+J(m)+'));_siPoState='+J(state||'ok')+';_siPoVer++;_siPoMemo=null');
  };
  const oo=(c,now)=>JSON.parse(R('J=JSON.stringify(_siPoOpenFor("'+c+'","'+(now||'2026-08-31')+'"))'));
  setPos([['O1','PO-1',60,'2026-08-20'],['O1','PO-2',80,'2026-08-25']]);
  o['two POs are summed, and the chip says the total and the latest: "On order: 140 pcs (2 POs, latest 25 Aug)"']=oo('O1').qty===140&&oo('O1').open.length===2&&R('_siPoChipText(_siPoOpenFor("O1","2026-08-31"))')==='On order: 140 pcs (2 POs, latest 25 Aug)';
  setPos([['O1','PO-1',240,'2026-08-25']]);
  o['one PO chip names its date: "On order: 240 pcs (PO 25 Aug)"']=R('_siPoChipText(_siPoOpenFor("O1","2026-08-31"))')==='On order: 240 pcs (PO 25 Aug)';
  setPos([['O1','PO-1',240,'2026-07-17']]);
  o['expiry: a PO raised 45 days ago is expired, not open']=oo('O1').qty===0&&oo('O1').expired.length===1;
  setPos([['O1','PO-1',240,'2026-07-18']]);
  o['expiry: a PO raised 44 days ago is still open (expires 2026-09-01)']=oo('O1').qty===240&&oo('O1').open[0].expires==='2026-09-01'&&oo('O1').until==='2026-09-01';
  // ── arrival inferred from a stock jump ──
  R('(()=>{const m=_siHist.byCode.get("R2");["2026-08-27","2026-08-28","2026-08-29","2026-08-30","2026-08-31"].forEach(d=>m.set(d,128));})()');
  setPos([['R2','PO-A',200,'2026-08-20']]);
  let r=oo('R2');
  o['arrival: a jump of 105 (128-28+5 sold) after the PO covers half of 200 -> arrived on 2026-08-27, nothing on order']=r.qty===0&&r.arrived.length===1&&r.arrived[0].arrivedOn==='2026-08-27'&&r.checked===true;
  setPos([['R2','PO-A',300,'2026-08-20']]);
  r=oo('R2');
  o['arrival: a PO of 300 needs 150, the jump is only 105: still open']=r.qty===300&&r.arrived.length===0;
  setPos([['R2','PO-A',200,'2026-08-27']]);
  r=oo('R2');
  o['arrival: a jump ON the PO day is its arrival']=r.qty===0&&r.arrived.length===1&&r.arrived[0].arrivedOn==='2026-08-27';
  setPos([['R2','PO-A',200,'2026-08-28']]);
  r=oo('R2');
  o['arrival: a jump the day BEFORE the PO is not its arrival: still open']=r.qty===200&&r.arrived.length===0;
  setPos([['R2','PO-OLD',150,'2026-08-10'],['R2','PO-NEW',90,'2026-08-27']]);
  r=oo('R2');
  o['a jump belongs to the PO raised last before it: the new one has it, the older one stays on order']=r.arrived.length===1&&r.arrived[0].id==='PO-NEW'&&r.qty===150;
  setPos([['R2','PO-A',100,'2026-08-27'],['R2','PO-B',100,'2026-08-27']]);
  r=oo('R2');
  o['two POs of 100 on the day of one jump of 105: it explains one, the other stays on order']=r.arrived.length===1&&r.arrived[0].id==='PO-A'&&r.qty===100;
  setPos([['R2','PO-A',60,'2026-08-20'],['R2','PO-B',40,'2026-08-21'],['R2','PO-C',60,'2026-08-22']]);
  r=oo('R2');
  o['one jump of 105 explains POs of 60 and 40 (rem 45, then 5), the last raised first, and not a third of 60']=r.arrived.map(p=>p.id).sort().join()==='PO-B,PO-C'&&r.qty===60&&r.open[0].id==='PO-A';
  // pure core: boundaries
  const calc=(pos,days,today)=>JSON.parse(R('J=JSON.stringify(_siPoCalc('+J(pos)+','+J(days)+',"'+today+'"))'));
  // the real snapshots (10 am and 10 pm Pakistan time) into the closing days. fold: [document date, UTC time, stock]
  const hist=(...f)=>{const h=JSON.parse(R('J=JSON.stringify([..._siAxHistoryFromFolds('+J(f.map(x=>({date:x[0],sms:Date.parse(x[1]),n:1,loc:1,sums:[['Z',x[2]]],neg:[],ins:[]})))+').byCode.get("Z")])')),m=new Map(h);return h.map(([d,v])=>{const p=new Date(Date.parse(d)-864e5).toISOString().slice(0,10);return{d,stock:v,prev:m.has(p)?m.get(p):null,sold:0};});};
  const arr=(day,...f)=>{const c=calc([{id:'a',qty:100,day}],hist(...f),'2026-08-31');return c.arrived.length?c.arrived[0].arrivedOn:c.qty;},n20=['2026-08-20','2026-08-20T17:00:00Z',9];
  o['snapshots: put up during 21 Aug, before or after the PO of that day, is the jump of 21 Aug']=arr('2026-08-21',n20,['2026-08-21','2026-08-21T17:00:00Z',109])==='2026-08-21';
  o['snapshots: put up after 10 pm on 21 Aug is the jump of 22 Aug, and the PO of 21 Aug has it']=arr('2026-08-21',n20,['2026-08-21','2026-08-21T17:00:00Z',9],['2026-08-22','2026-08-22T17:00:00Z',109])==='2026-08-22';
  o['KNOWN LIMIT, snapshots: that same upload is in the 10 am stock of 22 Aug but its jump is known only at 10 pm: on order until then']=arr('2026-08-21',n20,['2026-08-21','2026-08-21T17:00:00Z',9],['2026-08-22','2026-08-22T05:00:00Z',109])===100;
  // the age of a flow 2 PO starts when it is started
  const poRow=d=>JSON.parse(R('J=JSON.stringify(_siPoClean("k",'+J(Object.assign({id:'P',code:'Z',qty:10,createdAt:'2026-07-01'},d))+'))')),run={flow:2,poStatus:'in_production',currentStage:'cutting'},at=Date.parse('2026-08-19T20:00:00Z');   // 1 am on 20 Aug in Pakistan
  o['flow 2: the start is releasedAt, else entryStartedAt, as a day in Pakistan; none without them, none when it is the day it was raised']=poRow(Object.assign({releasedAt:at},run)).start==='2026-08-20'&&poRow(Object.assign({entryStartedAt:at},run)).start==='2026-08-20'
    &&!('start' in poRow(run))&&!('start' in poRow(Object.assign({releasedAt:Date.parse('2026-07-01T08:00:00Z')},run)));
  o['old style: the start is never used, its age counts from the day it was raised']=!('start' in poRow({releasedAt:new Date(at).toISOString(),poStatus:'in_production',currentStage:'cutting'}));
  o['a sample is never on order']=poRow(Object.assign({poType:'sample'},run))===null&&poRow(Object.assign({poType:'production'},run)).qty===10;
  const wd={id:'a',qty:10,day:'2026-07-01',start:'2026-08-20'},wc=calc([wd],null,'2026-08-31');
  o['a draft that waited 50 days: raised 1 Jul, started 20 Aug: 11 days old on 31 Aug, open until 4 Oct']=wc.qty===10&&wc.open[0].ageDays===11&&wc.until==='2026-10-04';
  o['it is too old 45 days after the start, not before']=calc([wd],null,'2026-10-03').qty===10&&calc([wd],null,'2026-10-04').expired.length===1;
  o['a jump while it was still a draft is its arrival: jumps count from the day it was raised']=calc([wd],[{d:'2026-07-02',stock:19,prev:9,sold:0}],'2026-08-31').arrived.length===1;
  const d1=[{d:'2026-08-10',stock:100,prev:100,sold:0},{d:'2026-08-11',stock:105,prev:100,sold:0},{d:'2026-08-12',stock:109,prev:105,sold:0}];
  o['threshold: a PO of 10 needs max(5, 5) = 5: a rise of 5 arrives it, a rise of 4 does not']=calc([{id:'a',qty:10,day:'2026-08-09'}],d1,'2026-08-31').arrived.length===1&&calc([{id:'a',qty:10,day:'2026-08-12'}],d1,'2026-08-31').arrived.length===0;
  o['threshold: a PO of 8 still needs 5 (the floor), not 4']=calc([{id:'a',qty:8,day:'2026-08-11'}],[{d:'2026-08-12',stock:109,prev:105,sold:0}],'2026-08-31').arrived.length===0;
  o['a missing snapshot day (null stock) is never read as a jump']=calc([{id:'a',qty:10,day:'2026-08-09'}],[{d:'2026-08-10',stock:null,prev:0,sold:0},{d:'2026-08-11',stock:0,prev:null,sold:0}],'2026-08-31').open.length===1;
  o['no stock history: only the expiry applies, and the result says arrival was not checked']=(()=>{const c=calc([{id:'a',qty:10,day:'2026-08-20'}],null,'2026-08-31');return c.checked===false&&c.open.length===1&&c.qty===10;})();
  // ── the maker's answer to "For overselling?" (oversell). A PO of 100 raised 10 Aug (threshold 50), stock 20 before it; days: [August day, rise] ──
  const days=(...l)=>{let v=20;return Array.from({length:21},(_,i)=>{const r=(l.find(x=>x[0]===i+5)||[0,0])[1],prev=v;v+=r;return{d:'2026-08-'+String(i+5).padStart(2,'0'),stock:v,prev,sold:0};});};
  const pp=(oversell,x)=>Object.assign({id:'a',qty:100,day:'2026-08-10'},oversell==null?{}:{oversell},x),T='2026-08-26',one=(p,...l)=>calc([].concat(p),days(...l),T);
  const up=c=>c.open.map(p=>p.id+':'+(p.up==null?'-':p.up)).join(),ar=c=>c.arrived.map(p=>p.id+':'+(p.arrivedOn||'').slice(8)).join();
  o['oversell yes, one jump of 100 on its day: arrived, nothing on order']=(c=>c.qty===0&&ar(c)==='a:10')(one(pp(true),[10,100]));
  o['oversell yes, 30 + 30 + 20 over three days: arrived with the load that ends it; not known: all 100 stay on order']=(c=>c.qty===0&&ar(c)==='a:13')(one(pp(true),[10,30],[11,30],[13,20]))&&one(pp(),[10,30],[11,30],[13,20]).qty===100;
  o['oversell yes, only 30 up: 70 on order, the PO keeps its own 100']=(c=>c.qty===70&&up(c)==='a:30'&&c.open[0].qty===100)(one(pp(true),[10,30]));
  o['oversell yes: a load on day 7 counts, on day 8 or under 5 pieces not']=one(pp(true),[17,30]).qty===70&&one(pp(true),[18,30]).qty===100&&one(pp(true),[10,4],[11,4]).qty===100;
  o['oversell yes: a day that only sold (stock 0 all day, or lower at the close) is not a load']=calc([pp(true)],[{d:'2026-08-10',stock:0,prev:0,sold:8},{d:'2026-08-11',stock:10,prev:12,sold:9}],T).qty===100;
  o['oversell yes, never seen: counted, and marked as not seen; not known has no mark']=(c=>c.qty===100&&up(c)==='a:0'&&c.checked)(one(pp(true)))&&up(one(pp()))==='a:-';
  o['oversell yes, no stock history (none at all, or no count of this product): taken as up, marked not checked; the others stay on order']=[null,[{d:'2026-08-11',stock:null,prev:null,sold:0}]].every(d=>(c=>c.qty===0&&c.arrived[0].sure===false)(calc([pp(true)],d,T))&&calc([pp()],d,T).qty===100&&calc([pp(false)],d,T).qty===100);
  o['oversell yes, a new product: its first stock count is the upload; for the others a first count is no jump, as before']=[true,false,null].map(v=>calc([pp(v)],[{d:'2026-08-09',stock:null,prev:null,sold:0},{d:'2026-08-10',stock:100,prev:null,sold:0}],T).qty).join()==='0,100,100';
  o['the first day of the whole history is never a first count']=calc([pp(true)],[{d:'2026-08-10',stock:100,prev:null,sold:0}],T).qty===100;
  o['oversell no: a jump of 60 on its day or 4 days later is not its own; 5 days later it is; not known: arrived as before']=one(pp(false),[10,60]).qty===100&&one(pp(false),[14,60]).qty===100&&ar(one(pp(false),[15,60]))==='a:15'&&ar(one(pp(),[10,60]))==='a:10';
  o['oversell no: received on day 3, so a jump on day 3 is its own, on day 2 not']=ar(one(pp(false,{got:'2026-08-13'}),[13,60]))==='a:13'&&one(pp(false,{got:'2026-08-20'}),[12,60]).qty===100;
  o['oversell no, a draft that waited: the 5 days count from the start']=one(pp(false,{start:'2026-08-14'}),[18,60]).qty===100&&one(pp(false,{start:'2026-08-14'}),[19,60]).qty===0;
  o['two POs: a jump that is not of the PO "no" stays free for the older one']=(c=>ar(c)==='b:10'&&up(c)==='a:-')(one([pp(false),pp(null,{id:'b',day:'2026-08-06'})],[10,60]));
  o['two POs of one day: the one for overselling has the jump, also when the other fits better; after its 7 days the fit decides again']=ar(one([pp(null,{id:'b',qty:60}),pp(true)],[10,60]))==='a:10'&&ar(one([pp(null,{id:'b',qty:60}),pp(true)],[18,60]))==='b:18';
  o['two POs for overselling of one day: the one whose pieces fit has the jump']=ar(one([pp(true,{qty:60}),pp(true,{id:'b'})],[10,100]))==='b:10';
  o['two POs for overselling: a load is used once, the newer one first']=(c=>up(c)==='a:0,b:30'&&c.qty===170)(one([pp(true),pp(true,{id:'b',day:'2026-08-11'})],[12,30]));
  o['the answer is read as true or false only, and never on an old-style PO']=poRow(Object.assign({oversell:true},run)).oversell===true&&poRow(Object.assign({oversell:false},run)).oversell===false&&[{},{oversell:'yes'},{oversell:null}].every(x=>!('oversell' in poRow(Object.assign({},run,x))))&&!('oversell' in poRow({oversell:true,poStatus:'in_production',currentStage:'cutting'}));
  o['the chip says what is still to come, and its title why']=(t=>t[0]==='On order: 70 pcs (PO 10 Aug)'&&/a: 100 pcs, raised 10 Aug, 30 already on Shopify and not counted/.test(t[1])&&/for overselling, not seen on Shopify yet/.test(t[2]))(JSON.parse(R('J=JSON.stringify([30,0].map(n=>Object.assign({state:"ok"},_siPoCalc('+J([pp(true)])+','+'n?'+J(days([10,30]))+':'+J(days())+',"'+T+'"))).flatMap((c,i)=>i?[_siPoChipTitle(c)]:[_siPoChipText(c),_siPoChipTitle(c)]))')));
  // ── unavailable / loading: nothing downgraded, nothing zeroed or hidden ──
  setPos([['O1','PO-1',240,'2026-08-25']],'error');
  o['unavailable: the state says so, the quantity is not known (never 0), the page has a note with Retry']=oo('O1').state==='unavailable'&&oo('O1').qty===null&&/could not be read, so none are taken off/.test(R('_siPoNote()'))&&/_siPoRetry/.test(R('_siPoNote()'))&&R('_siNaListHtml()').includes('id="si-po-note"');
  setPos([['O1','PO-1',240,'2026-08-25']],'loading');
  o['loading: no note yet']=oo('O1').state==='loading'&&R('_siPoNote()')==='';
  // ── rows and the article page ──
  setPos([['O1','PO-<i>',240,'2026-08-25']]);
  const row=R('_siNaRowHtml(_siNaState().issues.find(i=>i.code==="O1"),false)');
  o['Needs Attention row: shows the chip']=/si-po-chip/.test(row)&&/On order: 240 pcs \(PO 25 Aug\)/.test(row);
  o['escaping: a hostile PO id never reaches the chip markup raw']=!/PO-<i>/.test(row)&&/PO-&lt;i&gt;/.test(row);
  R('_siAxSel="O1"');
  const vd=R('_siAxSearchBody()');
  o['article page: the chip, and that open POs are already taken off']=/si-vd-po[^>]*>[\s\S]*?On order: 240 pcs/.test(vd)&&/already taken off every quantity here/.test(vd);
  // ── code matching and the read ──
  const parts={query:(...a)=>({q:a}),where:(f,op,v)=>({where:[f,op,v]}),orderBy:(f,w)=>({order:[f,w]}),limit:n=>({limit:n}),collection:(d,n)=>({col:n})};
  const S1=fakeSnapshot(),L=load(src,Object.assign({onSnapshot:S1.onSnapshot},parts)),t0=Date.now();
  L.run('_siPoSync()');const q=S1.subs[0].q.q,w=q.find(z=>z.where);
  o['read: one listener on pos, a single-field range on ts (>=) 120 whole days back (the same query all day), newest first, capped at 400 documents']=S1.subs.length===1&&q[0].col==='pos'&&w.where[0]==='ts'&&w.where[1]==='>='&&w.where[2]===(Math.floor(t0/86400000)-120)*86400000&&J(q.find(z=>z.order))==='{"order":["ts","desc"]}'&&!!q.find(z=>z.limit===400);
  o['read: loading until the server answers']=L.run('_siPoState')==='loading';
  S1.send([{id:'PO-9',code:' o1 ',qty:36.4,createdAt:'2026-08-20'},{code:'GST001-M',qty:50,ts:Date.UTC(2026,7,21,10)},{id:'PO-0',code:'GX',qty:0,createdAt:'2026-08-20'},{id:'PO-5',code:'GY',qty:10,createdAt:'junk'},{id:'PO-6',qty:10,createdAt:'2026-08-20'}]);
  o['read: ok; codes cleaned (" o1 " -> O1, GST001-M -> GST001); a bad day, no code and zero qty are dropped; qty rounded; ts falls back to the PKT day']=L.run('_siPoState')==='ok'&&L.run('J=JSON.stringify(Array.from(_siPoByCode.entries()))')===J([['O1',[{id:'PO-9',code:'O1',qty:36,day:'2026-08-20',legacy:true}]],['GST001',[{id:'k1',code:'GST001',qty:50,day:'2026-08-21',legacy:true}]]]);
  L.run('_siPoSync();_siPoSync()');
  o['read: one listener however often it is asked for']=S1.subs.length===1;
  const S2=fakeSnapshot(),F=load(src,{onSnapshot:S2.onSnapshot});let rej=false;
  try{F.run('_siPoSync()');S2.fail(Object.assign(new Error('denied'),{code:'permission-denied'}));}catch(_){rej=true;}
  o['read failure: never throws; state "error"; every article answers "unavailable", never an empty list']=!rej&&F.run('_siPoState')==='error'&&F.run('_siPoOpenFor("O1","2026-08-31").state')==='unavailable'&&F.run('_siPoOpenFor("O1","2026-08-31").qty')===null;
  // ── the loader starts the read ──
  const S3=fakeSnapshot(),G=load(src,{onSnapshot:S3.onSnapshot,setTimeout:(f,ms)=>setTimeout(f,(ms||0)/1000)});   // the other reads find nothing here: their retry waits pass 1000 times faster
  try{await G.run('loadShopifyData()');}catch(_){}
  S3.send([]);
  o['the page load starts the PO read (idle -> ok), outside the progress stages']=G.run('_siPoState')==='ok'&&!/pos/.test(R('J=JSON.stringify(_SI_STAGES.map(s=>s.id))'));
  o['assumptions are named constants: expiry 45 days, jump max(5, half the PO), read 120 days']=R('J=JSON.stringify([_SI_PO.expiryDays,_SI_PO.jumpMin,_SI_PO.jumpShare,_SI_PO.readDays])')==='[45,5,0.5,120]';
  return o;
}
module.exports=async function(){
  const s=suite('shopify-on-order');
  const base=await checks(SRC);
  s.section('Already on order: the read, the open quantity, arrival inference, the chips (hand-computed)');
  Object.keys(base).forEach(k=>s.ok(k,base[k]===true));
  s.section('deliberate breaks — each must fail the named check');
  let broken=0;
  const brk=async(label,from,to,failing)=>{
    const n=SRC.split(from).length-1;
    if(n<1){s.ok('break target exists: '+label,false);return;}
    let r;try{r=await checks(SRC.split(from).join(to));}catch(e){r={};failing.forEach(f=>r[f]=false);}
    failing.forEach(f=>{broken++;s.ok('break "'+label+'" fails "'+f+'"',r[f]!==true);});
  };
  const K=Object.keys(base);
  const k=t=>K.find(x=>x.indexOf(t)===0);
  await brk('expiry 90 days','expiryDays:45,','expiryDays:90,',[k('expiry: a PO raised 45 days ago')]);
  await brk('same-day jump not seen','!own.has(p)&&e.d>=p.day&&e.rem>=need(p)','!own.has(p)&&e.d>p.day&&e.rem>=need(p)',[k('arrival: a jump ON the PO day'),k('snapshots: put up during 21 Aug')]);
  await brk('any jump counts, also an earlier one','!own.has(p)&&e.d>=p.day&&e.rem>=need(p)','!own.has(p)&&e.rem>=need(p)',[k('arrival: a jump the day BEFORE')]);
  await brk('jumps count from the start','!own.has(p)&&e.d>=p.day&&e.rem>=need(p)','!own.has(p)&&e.d>=(p.start||p.day)&&e.rem>=need(p)',[k('a jump while it was still a draft')]);
  await brk('one jump used again and again','e.rem-=Math.min(e.rem,p.qty);','',[k('one jump of 105 explains'),k('two POs of 100')]);
  await brk('the note is dropped','${_siMetaNote()}${_siPoNote()}${_siNaTrustHtml(trust)}','${_siMetaNote()}${_siNaTrustHtml(trust)}',[k('unavailable: the state')]);
  await brk('age counts from the day it was raised','_siAxDayNum(p.start||p.day)','_siAxDayNum(p.day)',[k('a draft that waited 50 days'),k('it is too old 45 days after')]);
  await brk('old style uses its release day',"if(d.flow===2&&r.st!=='draft')","if(r.st!=='draft')",[k('old style: the start')]);
  await brk('entryStartedAt not read','||phMs(d.entryStartedAt)','',[k('flow 2: the start')]);
  await brk('half the PO is only 10%','jumpShare:0.5','jumpShare:0.1',[k('arrival: a PO of 300 needs 150')]);
  await brk('a failed read reads as an empty list',"if(_siPoState!=='ok')return{state:'unavailable'","if(false)return{state:'unavailable'",[k('unavailable: the state'),k('read failure: never throws')]);
  await brk('read failure throws',"function _siPoFail(e){","function _siPoFail(e){throw e;",[k('read failure: never throws')]);
  await brk('"no" is not used',"p.oversell!==false||","true||",[k('oversell no: a jump of 60'),k('two POs: a jump')]);
  await brk('received does not open the jump',"||!!p.got&&e.d>=p.got","",[k('oversell no: received')]);
  await brk('"yes" has no right to the jump of its day','-(early(p,e)?1e6:0)','',[k('two POs of one day: the one for')]);
  await brk('loads are not added up',"e.load&&","false&&",[k('oversell yes, 30 + 30'),k('oversell yes, only 30')]);
  await brk('a selling day is a load',"e.load&&","",[k('oversell yes: a day that only sold')]);
  await brk('a load is used twice',"e.rem-=n;","",[k('two POs for overselling: a load')]);
  await brk('pieces already up are still on order',"out.qty+=p.qty-(p.up||0)","out.qty+=p.qty",[k('oversell yes, only 30'),k('the chip says')]);
  await brk('PO codes not cleaned','_siCleanCode(_siCleanSku(d.code))','d.code',[k('read: ok; codes cleaned')]);
  await brk('read without the date window',"where('ts','>=',since),","",[k('read: one listener on pos')]);
  await brk('row chip dropped',':\'\'}${_siPoChipHtml(i.code)}</span>',':\'\'}</span>',[k('Needs Attention row: shows the chip')]);
  await brk('PO id not escaped in the chip title','title="${_siEsc(_siPoChipTitle(oo))}"','title="${_siPoChipTitle(oo)}"',[k('escaping: a hostile PO id')]);
  await brk('verdict chip dropped','    ${_siPoVerdictHtml(a)}\n','',[k('article page')]);
  await brk('loader does not start the read',"  _siPoSync(); // open POs: one",'  //',[k('the page load starts the PO read')]);
  s.ok('breaks run: '+broken,broken>=18);
  return s;
};
module.exports._checks=checks;
