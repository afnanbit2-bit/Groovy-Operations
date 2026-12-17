/* QC M0.5: the read-only QC data check (js/qc-datacheck.js). Fixtures use the EXACT activity templates of js/production.js (held by a source scan
   below, so a changed writer string fails here). Each "break" mutates the source and requires a named check to FAIL. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const domkit=require('./ph-dom');
const {suite}=harness;
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const SRC=read('js/qc-datacheck.js');
const PROD=read('js/production.js');
const s=suite('qc-datacheck');

const T0=Date.UTC(2026,11,10,8,0,0),MIN=60000;
const act=(action,detail,t,user)=>({action,detail,ts:t,user:user||'Faizan'});
// the writers' templates (kept in step with js/production.js by the source scan)
const A={
  receipt:(po,items,by)=>act('Packing receipt',`${po} — ${items.map(e=>e[0]+'×'+e[1]).join(', ')} received by ${by||'Faizan'}`,T0+MIN),
  transfer:(id,po,items,by)=>act('Stock transfer',`${id} — ${po} ${items.map(e=>e[0]+'×'+e[1]).join(', ')} by ${by||'Faizan'}`,T0+2*MIN),
  disp:(po,size,ents,by)=>act('QC disposition',`${po} ${size} — ${ents.map(e=>e[0]+'×'+e[1]).join(', ')} by ${by||'Haris'}`,T0+3*MIN),
  rework:(po,size,detail,by)=>act('QC rework resolved',`${po} ${size} — ${detail} by ${by||'Haris'}`,T0+4*MIN),
  bstock:(po,size,qty,cid,by)=>act('B-stock boxed',`${po} ${size}×${qty} → ${cid} by ${by||'Faizan'}`,T0+5*MIN)
};
const iso=t=>new Date(t).toISOString();
function mkPos(over){
  return[Object.assign({id:'PO-100',packingReceipts:[],stockTransfers:[],qcDispositions:[]},over||{})];
}
function goodPo(){
  return mkPos({
    packingReceipts:[{id:'RCV-1-S',receiptId:'RCV-1',size:'S',qty:20,ts:iso(T0+MIN-5000)},{id:'RCV-1-M',receiptId:'RCV-1',size:'M',qty:10,ts:iso(T0+MIN-5000)}],
    stockTransfers:[{id:'STN-004-S',transferId:'STN-004',size:'S',qty:15,ts:iso(T0+2*MIN)}],
    qcDispositions:[{id:'QCD-1-passed',dispId:'QCD-1',size:'S',kind:'passed',qty:12,ts:iso(T0+3*MIN)},{id:'QCD-1-rafu',dispId:'QCD-1',size:'S',kind:'rafu',qty:3,ts:iso(T0+3*MIN)},
      {id:'RWR-1',dispId:'RWR-1',size:'M',kind:'rework_to_barcode',qty:2,from:'rafu',ts:iso(T0+4*MIN)},{id:'RWR-1-2',dispId:'RWR-1',size:'M',kind:'rework_to_barcode',qty:1,from:'washing',ts:iso(T0+4*MIN)},
      {id:'RWR-1-3',dispId:'RWR-1',size:'M',kind:'rework_to_bstock',qty:2,from:'rafu',ts:iso(T0+4*MIN)}]
  });
}
const GOOD_ACT=()=>[A.receipt('PO-100',[['S',20],['M',10]]),A.transfer('STN-004','PO-100',[['S',15]]),A.disp('PO-100','S',[['passed',12],['rafu',3]]),A.rework('PO-100','M','fixed 3, failed 2 (rafu)'),];
const BS=[{_id:'BSI-1',id:'BSI-1',poId:'PO-100',size:'M',qty:4,cartonId:'CTN-001',ts:T0+5*MIN}];

function load(src){
  const ctx=vm.createContext({console:console,Date:Date});
  vm.runInContext(src+';this.S={qcdcParseActivity,qcdcCompare,qcdcCan,qcdcRows}',ctx,{filename:'qc-datacheck.js'});
  return ctx.S;
}
// every core check as [label, boolean]; run against real and against mutated source
function checks(S){
  const C=[];const ok=(l,b)=>C.push([l,!!b]);
  const run=(acts,pos,bs)=>S.qcdcCompare(acts,pos,bs||[]);
  const per=(r,id)=>r.perPo.find(p=>p.po===id)||{suspected:[],matched:0,unparsed:[]};
  // parse: each real template
  const pr=S.qcdcParseActivity(A.receipt('PO-100',[['S',20],['2XL',5]],'Ali by Khan'));
  ok('parse receipt: items, PO, a name that itself contains " by "',pr.ok&&pr.po==='PO-100'&&pr.by==='Ali by Khan'&&pr.expected.length===2&&pr.expected[1].size==='2XL');
  const pt=S.qcdcParseActivity(A.transfer('STN-004','PO-100',[['S',15],['30',2]]));
  ok('parse transfer: transfer id kept, numeric size',pt.ok&&pt.po==='PO-100'&&pt.expected[0].transferId==='STN-004'&&pt.expected[1].size==='30');
  const pd=S.qcdcParseActivity(A.disp('PO-100','S',[['passed',12],['rework_x',1]]));
  ok('parse disposition: buckets',pd.ok&&pd.expected[0].kind==='passed'&&pd.expected[0].qty===12);
  const p1=S.qcdcParseActivity(A.rework('PO-100','M','fixed 3, failed 2 (rafu)')),p2=S.qcdcParseActivity(A.rework('PO-100','M','5 → barcode')),p3=S.qcdcParseActivity(A.rework('PO-100','M','4 → bstock'));
  ok('parse rework: fixed+failed with a batch, and the two single forms',p1.ok&&p1.expected.length===2&&p1.expected[1].kind==='rework_to_bstock'&&p2.expected[0].kind==='rework_to_barcode'&&p2.expected[0].qty===5&&p3.expected[0].kind==='rework_to_bstock');
  const pb=S.qcdcParseActivity(A.bstock('PO-100','M',4,'CTN-001'));
  ok('parse bstock: size, qty',pb.ok&&pb.expected[0].size==='M'&&pb.expected[0].qty===4&&pb.expected[0].store==='bstock');
  ok('parse: an unrelated action is ignored, a carton transfer skipped, junk is unreadable',S.qcdcParseActivity({action:'Login',detail:'x'}).ignore===true&&S.qcdcParseActivity({action:'B-stock carton transferred',detail:'CTN-1 — 2 line(s) by A'}).skip===true&&S.qcdcParseActivity({action:'Packing receipt',detail:'nonsense'}).ok===false);
  // matched are not flagged
  let r=run(GOOD_ACT(),goodPo(),BS.concat([]));
  ok('everything present: nothing suspected',r.totals.suspected===0);
  ok('everything present: lines counted as matched',r.totals.matched>=7);
  // each dropped store is flagged
  const drop=(store,filter)=>{const p=goodPo();p[0][store]=p[0][store].filter(filter);return p;};
  r=run(GOOD_ACT(),drop('packingReceipts',e=>e.size!=='M'));
  ok('a dropped packing receipt line is flagged for that size',per(r,'PO-100').suspected.length===1&&per(r,'PO-100').suspected[0].size==='M'&&per(r,'PO-100').suspected[0].kind==='Packing receipt');
  r=run(GOOD_ACT(),drop('stockTransfers',()=>false));
  ok('a dropped stock transfer is flagged',per(r,'PO-100').suspected.some(x=>x.kind==='Stock transfer'&&x.size==='S'&&x.qty===15));
  r=run(GOOD_ACT(),drop('qcDispositions',e=>e.kind!=='rafu'));
  ok('a dropped disposition bucket is flagged (only that bucket)',per(r,'PO-100').suspected.length===1&&per(r,'PO-100').suspected[0].bucket==='rafu');
  r=run(GOOD_ACT(),drop('qcDispositions',e=>!/^RWR/.test(e.id)));
  ok('a dropped rework resolution is flagged (both buckets)',per(r,'PO-100').suspected.filter(x=>x.kind==='QC rework resolved').length===2);
  r=run(GOOD_ACT().concat([A.bstock('PO-100','M',4,'CTN-001')]),goodPo(),[]);
  ok('a dropped B-stock item is flagged',per(r,'PO-100').suspected.some(x=>x.kind==='B-stock boxed'&&x.qty===4));
  r=run(GOOD_ACT().concat([A.bstock('PO-100','M',4,'CTN-001')]),goodPo(),BS);
  ok('a present B-stock item is not flagged',r.totals.suspected===0);
  // quantities and time
  const pq=goodPo();pq[0].packingReceipts[0].qty=18;
  r=run(GOOD_ACT(),pq);
  ok('a different quantity is flagged and says what was found',per(r,'PO-100').suspected.length===1&&/add up to 18, not 20/.test(per(r,'PO-100').suspected[0].why));
  const pw=goodPo();pw[0].qcDispositions.forEach(e=>{e.ts=iso(T0+3*MIN+24*3600000);});
  r=run([A.disp('PO-100','S',[['passed',12],['rafu',3]])],pw);
  ok('an entry a day away from the log time does not match',per(r,'PO-100').suspected.length===2);
  const pn=goodPo();pn[0].qcDispositions.forEach(e=>{delete e.ts;});
  r=run([A.disp('PO-100','S',[['passed',12],['rafu',3]])],pn);
  ok('an entry with no time of its own is matched without the time test',r.totals.suspected===0);
  const pid=goodPo();pid[0].packingReceipts.forEach(e=>{delete e.ts;e.receiptId='RCV-'+(T0+MIN-3000)+'-ab12';});pid[0].packingReceipts[0].receiptId='RCV-'+(T0+99*3600000)+'-zz99';
  r=run([A.receipt('PO-100',[['S',20]])],pid);
  ok('the time is read from the id when ts is missing (one far id is not matched)',per(r,'PO-100').suspected.length===1&&per(r,'PO-100').suspected[0].size==='S');
  r=run([A.transfer('STN-004','PO-100',[['S',15]])],(()=>{const p=goodPo();p[0].stockTransfers[0].ts=iso(T0+9*24*3600000);return p;})());
  ok('a transfer is matched by its transfer id whatever the time',r.totals.suspected===0);
  r=run([A.transfer('STN-004','PO-100',[['S',15]])],mkPos({stockTransfers:[{id:'x',transferId:'STN-005',size:'S',qty:15,ts:iso(T0+2*MIN)}]}));
  ok('a transfer with another transfer id does not stand in for a lost one (transfer)',r.totals.suspected===1);
  r=run([A.disp('PO-100','S',[['passed',12]])],mkPos({qcDispositions:[{id:'x',size:'S',kind:'rafu',qty:12,ts:iso(T0+3*MIN)}]}));
  ok('an entry in another bucket does not stand in for a lost one (bucket)',r.totals.suspected===1);
  // one entry cannot answer two rows
  r=run([A.receipt('PO-100',[['S',20]]),A.receipt('PO-100',[['S',20]])],mkPos({packingReceipts:[{id:'a',size:'S',qty:20,ts:iso(T0+MIN)}]}));
  ok('one stored entry does not satisfy two log rows',r.totals.suspected===1&&r.totals.matched===1);
  // void rows
  const pv=goodPo();pv[0].qcDispositions.push({id:'QV-1',size:'S',kind:'passed',qty:-12,src:'qc',voidOf:'x',ts:iso(T0+3*MIN)});
  r=run(GOOD_ACT(),pv);
  ok('a void/negative entry is counted apart and never matches',r.totals.suspected===0&&per(r,'PO-100').voidRows===1);
  const pv2=mkPos({qcDispositions:[{id:'QV-2',size:'S',kind:'passed',qty:-12,voidOf:'x',ts:iso(T0+3*MIN)}]});
  r=run([A.disp('PO-100','S',[['passed',12]])],pv2);
  ok('a negative entry cannot stand in for a lost positive one',r.totals.suspected===1);
  const pb2=run(GOOD_ACT().concat([A.bstock('PO-100','M',4,'C')]),goodPo(),[Object.assign({},BS[0],{voided:true})]);
  ok('a voided B-stock item does not count as present',per(pb2,'PO-100').suspected.some(x=>x.kind==='B-stock boxed'));
  // could not check
  r=run([act('Packing receipt','garbled',T0),A.receipt('PO-999',[['S',1]]),act('B-stock carton transferred','CTN-1 — 2 line(s) by A',T0),act('Login','x',T0)],goodPo());
  ok('unreadable, unknown-PO, carton and unrelated rows are counted separately',r.totals.unparsed===1&&r.totals.unknownPo===1&&r.totals.skipped===1&&r.totals.couldNotCheck===2&&r.totals.suspected===0&&r.totals.rows===3);
  ok('unknown PO is listed under that PO, never as a loss',per(r,'PO-999').unparsed.length===1&&per(r,'PO-999').suspected.length===0);
  // totals
  r=run(GOOD_ACT(),drop('packingReceipts',()=>false));
  ok('totals: PO with suspected counted',r.totals.poWithSuspected===1&&r.totals.suspected===2);
  // gate
  ok('access: only afnan, ammar, mustafa',S.qcdcCan('afnan')&&S.qcdcCan('Ammar')&&S.qcdcCan('mustafa')&&!S.qcdcCan('arfat')&&!S.qcdcCan('')&&!S.qcdcCan('constructor')&&!S.qcdcCan('faizan'));
  return C;
}

s.section('core (real source)');
const real=checks(load(SRC));
real.forEach(c=>s.ok(c[0],c[1]));

s.section('writer templates still match the fixtures (js/production.js)');
['logActivity(\'Packing receipt\',`${po.id} — ${entries.map(e=>e.size+\'×\'+e.qty).join(\', \')} received by ${session.name}`)',
 'logActivity(\'Stock transfer\',`${transferId} — ${po.id} ${entries.map(e=>e.size+\'×\'+e.qty).join(\', \')} by ${session.name}`)',
 'logActivity(\'QC disposition\',`${po.id} ${size} — ${entries.map(e=>e.kind+\'×\'+e.qty).join(\', \')} by ${session.name}`)',
 'logActivity(\'QC rework resolved\',`${po.id} ${size} — ${detail} by ${session.name}`)',
 'const detail=fixed&&failed?`fixed ${fixed}, failed ${failed}${from?\' (\'+from+\')\':\'\'}`:`${qty} → ${fixed?\'barcode\':\'bstock\'}`',
 'logActivity(\'B-stock boxed\',`${po.id} ${size}×${qty} → ${cartonId} by ${session.name}`)'
].forEach(t=>s.ok('production.js still emits: '+t.slice(0,60)+'…',PROD.indexOf(t)>-1));

s.section('breaks: each guard reverted once, a named check must fail');
function brk(name,from,to,expectLabel){
  if(SRC.indexOf(from)<0){s.ok('break "'+name+'" lands',false,'pattern not found');return;}
  const mut=SRC.replace(from,to);
  let C;try{C=checks(load(mut));}catch(e){s.ok('break "'+name+'" fails a named check',true,'threw: '+e.message);return;}
  const bad=C.filter(c=>!c[1]).map(c=>c[0]);
  s.ok('break "'+name+'" fails a named check',bad.length>0&&(!expectLabel||bad.some(b=>b.indexOf(expectLabel)>-1)),bad.slice(0,2).join(' | '));
}
brk('no consumption of matched entries','pick.forEach(c=>{c.used=true;});','pick.forEach(c=>{});','one stored entry');
brk('time window ignored','Math.abs(c.t-x.t)<=win','true','a day away');
brk('void rows enter the pool',"if(_qcdcIsVoidRow(e)){voids++;return;}","",'void');
brk('transfer id not required','(ex.transferId?c.e.transferId===ex.transferId:true)','true','transfer');
brk('bucket not compared','(ex.kind?c.e.kind===ex.kind:true)','true','bucket');
brk('size not compared','String(c.e.size)===String(ex.size)','true','flagged');
brk('unknown PO counted as a loss','T.unknownPo++;slot(P.po).unparsed.push','T.suspected++;slot(P.po).unparsed.push','unknown-PO');
brk('exact quantity not required','const exact=cands.find(c=>c.qty===ex.qty);','const exact=cands[0];','different quantity');
brk('unreadable rows ignored','T.unparsed++;','','unreadable');
brk('gate widened','QCDC_USERS=Object.freeze([\'afnan\',\'ammar\',\'mustafa\'])','QCDC_USERS=Object.freeze([\'afnan\',\'ammar\',\'mustafa\',\'arfat\'])','access');
brk('B-stock voided item counted','if(_qcdcIsVoidRow(it))return;','','voided B-stock');
brk('first " by " not used','detail.indexOf(\' by \')','detail.lastIndexOf(\' by \')','contains');

/* ── loader, panel, gate, no writes ── */
function page(user,o){
  o=o||{};
  const calls={reads:[],writes:[],q:[]};
  const rowsFor={activity:o.acts||GOOD_ACT().map(a=>Object.assign({},a)),bstock_items:o.bs||BS};
  const G={
    db:{},collection:(d,n)=>({path:n}),query:(c,...cl)=>({path:c.path,cl}),orderBy:(f,d)=>({orderBy:[f,d]}),limit:n=>({limit:n}),
    getDocs:async q=>{calls.reads.push(q);calls.q.push(q);if(o.fail&&o.fail===q.path)throw new Error('Missing or insufficient permissions.');
      return{metadata:{fromCache:o.cache===q.path},docs:(rowsFor[q.path]||[]).map((r,i)=>({id:'d'+i,data:()=>r}))};},
    setDoc:()=>{calls.writes.push('setDoc');},updateDoc:()=>{calls.writes.push('updateDoc');},addDoc:()=>{calls.writes.push('addDoc');},deleteDoc:()=>{calls.writes.push('deleteDoc');},writeBatch:()=>{calls.writes.push('writeBatch');},runTransaction:()=>{calls.writes.push('runTransaction');},
    logActivity:()=>{calls.writes.push('logActivity');},
    allPOs:o.pos===undefined?goodPo():o.pos,showToast:(m)=>{calls.toast=m;},localStorage:{getItem:()=>null,setItem(){},removeItem(){}}
  };
  const a=harness.loadApp({files:[],session:user,globals:G});
  vm.runInContext(SRC,a.ctx,{filename:'qc-datacheck.js'});
  const dom=domkit.install(a.ctx);
  a.run('session='+JSON.stringify(user));
  return{a,dom,calls,ctx:a.ctx,host:()=>a.ctx.document.getElementById('main-content')};
}
const AF={uid:'u1',u:'afnan',name:'Afnan',role:'owner'},AR={uid:'u3',u:'arfat',name:'Arfat',role:'manager'};
(async()=>{
  s.section('loader and panel');
  let p=page(AF);
  let st=await p.ctx.qcdcLoad();
  s.ok('success: status ok, nothing suspected on a clean fixture',st.status==='ok'&&st.result.totals.suspected===0);
  s.ok('the activity read is bounded (limit 3000) and newest first',p.calls.q.some(q=>q.path==='activity'&&q.cl.some(c=>c.limit===3000)&&q.cl.some(c=>c.orderBy&&c.orderBy[0]==='ts'&&c.orderBy[1]==='desc')));
  s.ok('coverage records rows read and the date range',st.result.coverage.rows===4&&st.result.coverage.from===T0+MIN&&st.result.coverage.capped===false);
  p=page(AF,{acts:Array.from({length:3000},(_,i)=>A.receipt('PO-100',[['S',1]]))});
  st=await p.ctx.qcdcLoad();
  s.ok('a full 3000-row read says it was capped',st.status==='ok'&&st.result.coverage.capped===true);
  p.ctx.qcdcPaintInto(p.host(),st);
  s.ok('the capped note is on screen',/older rows were NOT checked/.test(p.host().textContent));
  p=page(AF,{fail:'activity'});st=await p.ctx.qcdcLoad();
  s.ok('a failed activity read is named, never "no problems"',st.status==='error'&&/activity/.test(st.error)&&!st.result);
  p.ctx.qcdcPaintInto(p.host(),st);
  s.ok('the failure is on screen with Retry and says nothing was compared',/Could not check/.test(p.host().textContent)&&/nothing was compared/.test(p.host().textContent)&&/Retry/.test(p.host().textContent));
  p=page(AF,{cache:'bstock_items'});st=await p.ctx.qcdcLoad();
  s.ok('a device-copy answer is refused and named',st.status==='error'&&/bstock_items/.test(st.error)&&/device/.test(st.error));
  p=page(AF,{pos:[]});st=await p.ctx.qcdcLoad();
  s.ok('an unloaded PO list is named, and nothing is read',st.status==='error'&&/PO list is not loaded/.test(st.error)&&p.calls.reads.length===0);
  p=page(AR);st=await p.ctx.qcdcLoad();
  s.ok('Arfat: denied, zero reads',st.status==='denied'&&p.calls.reads.length===0);
  p.ctx.qcdcPaintInto(p.host(),st);
  s.ok('Arfat sees a refusal, no figures',/only/.test(p.host().textContent)&&!/Looks fine/.test(p.host().textContent));
  s.ok('Arfat gets no header button; owners do',p.ctx.qcdcHeaderButton()===null&&page(AF).ctx.qcdcHeaderButton()!==null);
  // panel with suspected losses and hostile text
  const hostile='<img src=x onerror=alert(1)>';
  const dropped=goodPo();dropped[0].packingReceipts=[];
  p=page(AF,{pos:dropped,acts:[Object.assign(A.receipt('PO-100',[['S',20]]),{detail:`PO-100 — S×20 received by ${hostile}`,user:hostile})]});
  st=await p.ctx.qcdcLoad();p.ctx.qcdcPaintInto(p.host(),st);
  const html=domkit.toHtml(p.host());
  s.ok('suspected loss shown with PO, what the log said and why',/PO-100/.test(html)&&/Suspected lost/.test(html)&&/Activity said/.test(html)&&/Why flagged/.test(html));
  s.ok('hostile text is text only (escaped)',html.indexOf('<img')<0&&html.indexOf('&lt;img')>-1);
  s.ok('the explanation says it is not proof and nothing is changed',/not proof/.test(html)&&/never changes anything/.test(html));
  s.ok('the panel has glyph+word chips and an Export button',/⚠ Suspected lost/.test(html)&&/Export to Excel/.test(html));
  // export
  p.ctx.__st=st;p.a.run('_qcdc.state=__st');
  let wrote=null;p.ctx.XLSX={utils:{book_new:()=>({sheets:[]}),aoa_to_sheet:r=>r,book_append_sheet:(wb,sh,n)=>wb.sheets.push([n,sh])},writeFile:(wb,f)=>{wrote={wb,f};}};
  s.ok('export builds three sheets and a file',p.ctx.qcdcExport()===true&&wrote.f==='qc-data-check.xlsx'&&wrote.wb.sheets.map(x=>x[0]).join()==='Summary,Suspected lost,Could not check'&&wrote.wb.sheets[1][1].length===2);
  p.a.run('_qcdc.state=null');s.ok('export before a run is refused',p.ctx.qcdcExport()===false);
  // no writes
  s.section('writes nothing');
  s.ok('no write API was called during any load, paint or export',p.calls.writes.length===0);
  const forbidden=/\b(setDoc|updateDoc|addDoc|deleteDoc|writeBatch|runTransaction|logActivity|innerHTML|insertAdjacentHTML)\b|\.set\(|\.update\(|localStorage\.setItem/;
  const code=SRC.replace(/\/\*[\s\S]*?\*\//,'');
  s.ok('source scan: no write API, no innerHTML',!forbidden.test(code),(forbidden.exec(code)||[])[0]);
  const brkS=SRC.replace('const bs=await','await addDoc(collection(db,"x"),{});const bs=await');
  s.ok('the source scan has teeth (an injected addDoc is caught)',forbidden.test(brkS.replace(/\/\*[\s\S]*?\*\//,'')));
  // wiring
  s.section('wiring');
  const qd=read('js/qc-dept.js'),ix=read('index.html'),sw=read('sw.js');
  s.ok('qc-dept.js has exactly one typeof-guarded hook line',(qd.match(/qcdcHeaderButton/g)||[]).length===2&&/typeof qcdcHeaderButton==='function'/.test(qd));
  s.ok('script tag and precache entry present once',(ix.match(/\/js\/qc-datacheck\.js\?v=/g)||[]).length===1&&(sw.match(/'\/js\/qc-datacheck\.js'/g)||[]).length===1);
  s.ok('the css block exists and uses no literal colour',(()=>{const m=/\/\* qc-datacheck START[\s\S]*?qc-datacheck END \*\//.exec(read('css/main.css'));return !!m&&!/#[0-9a-fA-F]{3,6}\b|rgb\(/.test(m[0]);})());
  const hooked=qd.replace(/  if\(typeof qcdcHeaderButton[^\n]*\n/,'');
  s.ok('hook removal is detectable (header line gone)',hooked!==qd);
  console.log('\n'+s.name+': '+s.pass+' passed, '+s.fail+' failed');
  if(s.fail){s.failures.forEach(f=>console.log('  FAIL '+f));process.exitCode=1;}
})().catch(e=>{console.error(e);process.exitCode=1;});
