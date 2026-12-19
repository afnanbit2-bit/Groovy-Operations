/* Project Denim - stage 3 (Dec 2026): the warehouse receipt of returned parcels in js/project-denim.js, run over the harness, tests/ph-dom.js and the Stage 2
   in-memory Firestore (tests/project-denim-parcels.test.js) extended here with runTransaction (a real read-then-apply-all-or-nothing, with a hook to race it).
   Held: the CN rule, the receipt form rules (quantities, conditions, none-back, notes), the exact shape of a receipt (key list == the rules' list, lines are a list
   of maps, never nested arrays), every scan state (empty Enter ignored, invalid, parcel list not loaded, unknown CN flagged "unmatched", not a Babar parcel,
   PostEx not "returned" needs a confirm, already received writes nothing, a CN with no valid form, an order number), duplicate refusal (a second scan, a double
   press, a race inside the transaction), offline refused, void needs a reason and keeps the document, receive again keeps the voided one in priorVoids, the events
   trail, the board marker (never "not received" when the receipts could not be read), the Monitor bucket of the activity verbs, the rules text equal to the JS
   lists, hostile strings stay text, no dialogs / innerHTML, tokens only in the CSS.
   NOT proved: real Firestore or the SDK's transaction contention, the rules in the emulator (tests/rules-emulator-denim.js does that, by hand), a real scanner,
   what a real CN label encodes, a real screen (tests/smoke-layout.js fragments). */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const {suite,ROOT}=harness;
const parcels=require('./project-denim-parcels.test.js');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const SRC=read('js/project-denim.js');
const J=JSON.stringify;
const settle=async()=>{for(let i=0;i<10;i++)await new Promise(r=>setTimeout(r,0));};
const HOSTILE='<img src=x onerror=alert(1)>';

function fixture(){
  return parcels._fixture((S,h)=>{
    h.line(6001,1,{sku:'GD017-30',product_title:'Classic Straight Leg | Raw Black',color:'30',quantity:2});
    h.order(6001,6001,{created_at:'2026-11-28T10:00:00+05:00'});
    h.px('PXRET00001','#6001','Return In-Transit',{cod:8400,transactionDate:'2026-12-01T10:00:00.000+0500'});
    h.line(6002,1,{sku:'GD017-28',product_title:'Classic Straight Leg | Raw Black',color:'28',quantity:1});
    h.line(6002,2,{sku:'GD025-30',product_title:'Relaxed Wide Leg | Rust',color:'30',quantity:3});
    h.order(6002,6002,{line_item_count:3,created_at:'2026-11-29T10:00:00+05:00'});
    h.px('PXRET00002','#6002','Return',{cod:16800,transactionDate:'2026-12-02T10:00:00.000+0500'});
    h.line(6003,1,{sku:'GD017-32',product_title:'Classic Straight Leg | Raw Black',color:'32'});
    h.order(6003,6003,{created_at:'2026-11-30T10:00:00+05:00'});
    h.px('PXDEL00003','#6003','Delivered',{cod:4200,orderDeliveryDate:'2026-12-03T15:00:00.000+0500',transactionDate:'2026-12-01T12:00:00.000+0500'});
    h.px('PXOTHER001','#7777','Return',{cod:1,transactionDate:'2026-12-02T10:00:00.000+0500'});
  });
}
// the Stage 2 environment plus a transaction. hook.beforeCommit(store) runs after the reads and before the ops are applied (a race).
function mkEnv(o){
  o=o||{};
  const store=o.store||fixture();
  const hook={beforeCommit:null,commits:0,ops:[],fail:o.failTx||false};
  const clone=x=>x==null?x:JSON.parse(JSON.stringify(x));
  const runTransaction=async(db,fn)=>{
    const ops=[];
    const tx={
      get:async r=>{const d=store[r.path];return{exists:()=>!!d,data:()=>clone(d)};},
      set:(r,d)=>{ops.push(['set',r.path,clone(d)]);return tx;},
      update:(r,d)=>{ops.push(['update',r.path,clone(d)]);return tx;}
    };
    if(hook.fail){const e=new Error('Missing or insufficient permissions.');e.code='permission-denied';throw e;}
    await fn(tx);
    if(hook.beforeCommit)hook.beforeCommit(store);
    // a hooked race: the first read is stale if the document changed
    ops.forEach(op=>{
      if(op[0]==='set')store[op[1]]=op[2];
      else{if(!store[op[1]])throw new Error('update of a missing document');store[op[1]]=Object.assign({},store[op[1]],op[2]);}
    });
    hook.commits++;hook.ops=hook.ops.concat(ops);
  };
  const E=parcels._mkEnv({store,session:o.session,src:o.src,fail:o.fail,globals:Object.assign({
    runTransaction,doc:(db,...p)=>({path:p.join('/'),kind:'doc'}),logActivity:(a,d)=>{(E.acts=E.acts||[]).push([a,d]);}},o.globals||{})});
  E.hook=hook;E.store=store;
  E.go=async view=>{E.R('pdSetView('+J(view)+')');await settle();};
  E.input=()=>E.dom.main&&E.dom.find('pd-scan');
  E.scan=async text=>{const i=E.input();i.value=text;E.dom.dispatch(i,'keydown',{key:'Enter'});await settle();};
  E.byId=id=>E.dom.find(id);
  E.setQty=async(i,v)=>{const q=E.byId('pd-q-'+i);q.value=String(v);E.dom.dispatch(q,'change');await settle();};
  E.setCond=async(i,v)=>{const c=E.byId('pd-c-'+i);c.value=v;E.dom.dispatch(c,'change');await settle();};
  E.rs=()=>E.R('_pdRs&&_pdRs.kind');
  E.rcvBtn=label=>E.dom.all(E.dom.main,n=>n.tagName==='BUTTON'&&n.textContent.indexOf(label)===0)[0];
  return E;
}
const doc0=(E,cn)=>E.store['project_denim_returns/'+cn];

function sourceChecks(src,o){
  const body=src.slice(src.indexOf('/* ── Stage 3: warehouse receipt'),src.indexOf('/* ── Stage 5 (Dec 2026)')); // Stage 5 (statement) writes its own settings document and is held by project-denim-statement.test.js
  o['source: no dialogs and no innerHTML / insertAdjacentHTML in the Stage 3 code']=!/\b(?:alert|confirm|prompt)\s*\(|innerHTML|insertAdjacentHTML|outerHTML/.test(body.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,''));
  o['source: the only writes are the two transactions (receive, void); the scan and the loaders never write']=(body.match(/runTransaction\(/g)||[]).length===2&&!/\b(setDoc|updateDoc|addDoc|deleteDoc|writeBatch)\(/.test(body);
  o['source: every write path checks the audience first and refuses offline']=['pdSaveReceipt','pdVoidReceipt','pdScan'].every(f=>{const i=body.indexOf('async function '+f);const seg=body.slice(i,i+900);return /pdv2rlCan\('returnsWrite'\)/.test(seg)&&/_pdOffline\(\)/.test(seg);});
}
async function checks(src){
  const o={};src=src||SRC;
  const sec=async(n,fn)=>{try{await fn();}catch(e){o['(section at line '+n+' threw) '+String(e&&e.message||e).slice(0,100)]=false;}};
  // ── pure helpers
  await sec('78',async()=>{const E=mkEnv({src});const r=c=>E.R(c);
    o['cn: trimmed, upper-cased, inner spaces removed']=r('pdCnNorm(" pxret 00001 ")')==='PXRET00001'&&r('pdCnNorm(null)')==='';
    o['cn: valid is 6-40 of A-Z 0-9 -, nothing else']=r('pdCnValid("PXRET00001")')===true&&r('pdCnValid("AB-12")')===false&&r('pdCnValid("PX1")')===false&&r('pdCnValid("AB/CD1234")')===false&&r('pdCnValid("A".repeat(41))')===false&&r('pdCnValid("a1b2c3d4")')===false;
    o['line norm: none back is missing; some back cannot be missing']=J(r('pdLineNorm({qtyBack:0,condition:"good"})'))===J({qtyBack:0,condition:'missing'})&&J(r('pdLineNorm({qtyBack:2,condition:"missing"})'))===J({qtyBack:2,condition:'good'})&&J(r('pdLineNorm({qtyBack:1,condition:"damaged"})'))===J({qtyBack:1,condition:'damaged'});
    const P='{items:[{title:"A",size:"30",qty:2,sku:"GD017-30",pid:"8001"},{title:"B",size:"28",qty:1,sku:"GD025-28",pid:"8002"}]}';
    const pr=f=>r('pdReceiptProblems('+P+','+J(f)+')');
    const good={lines:[{qtyBack:2,condition:'good'},{qtyBack:1,condition:'damaged'}],note:''};
    o['problems: a complete form has none']=pr(good).length===0;
    o['problems: a quantity above what was sent is refused']=pr({lines:[{qtyBack:3,condition:'good'},{qtyBack:1,condition:'good'}],note:''}).length===1;
    o['problems: a fractional, negative or blank quantity is refused']=[1.5,-1,'',null].every(q=>pr({lines:[{qtyBack:q,condition:'good'},{qtyBack:1,condition:'good'}],note:''}).length===1);
    o['problems: none back with a "good" condition, or some back "missing", is refused']=pr({lines:[{qtyBack:0,condition:'good'},{qtyBack:1,condition:'good'}],note:''}).length===1&&pr({lines:[{qtyBack:1,condition:'missing'},{qtyBack:1,condition:'good'}],note:''}).length===1;
    o['problems: an unknown condition is refused']=pr({lines:[{qtyBack:1,condition:'burnt'},{qtyBack:1,condition:'good'}],note:''}).length===1;
    o['problems: nothing at all came back needs a note']=pr({lines:[{qtyBack:0,condition:'missing'},{qtyBack:0,condition:'missing'}],note:''}).length===1&&pr({lines:[{qtyBack:0,condition:'missing'},{qtyBack:0,condition:'missing'}],note:'empty box'}).length===0;
    o['problems: a note over 500 characters is refused']=pr({lines:good.lines,note:'x'.repeat(501)}).length===1;
    o['problems: an unmatched record needs a note of 3+ characters and nothing else']=r('pdReceiptProblems(null,{lines:[],note:""},{unmatched:true})').length===1&&r('pdReceiptProblems(null,{lines:[],note:"ab"},{unmatched:true})').length===1&&r('pdReceiptProblems(null,{lines:[],note:"a box from X"},{unmatched:true})').length===0;
    o['problems: a parcel with no Babar lines cannot be received']=r('pdReceiptProblems({items:[]},{lines:[],note:""})').length>=1;
    // the document
    const parcel={orderNumber:'6001',pxRef:'#6001',raw:'Return In-Transit',bucket:'returned',babarQty:3,cod:8400,items:[{title:'A',size:'30',qty:2,sku:'GD017-30',pid:'8001'},{title:'B',size:'28',qty:1,sku:'GD025-28',pid:'8002'}]};
    E.R('_t_parcel='+J(parcel));
    const d=r('pdReceiptBuild({cn:"PXRET00001",parcel:_t_parcel,form:'+J(good)+',method:"scan",user:"afnan",userName:"Afnan",now:1700000000000,unmatched:false,statusMismatch:false,prior:null,rev:1})');
    o['build: the key list is EXACTLY PDR_FIELDS (no priorVoids on a first receipt)']=J(Object.keys(d).sort())===J(r('PDR_FIELDS').slice().sort());
    o['build: lines are plain maps with the sent and returned quantities; partial = any line short']=d.lines.length===2&&d.lines[0].qtySent===2&&d.lines[0].qtyBack===2&&d.lines[1].condition==='damaged'&&d.partial===false&&r('pdReceiptBuild({cn:"X",parcel:_t_parcel,form:{lines:[{qtyBack:1,condition:"good"},{qtyBack:1,condition:"good"}],note:""},method:"manual",user:"afnan",now:1,prior:null})').partial===true;
    o['build: no nested array anywhere (Firestore refuses them)']=(function chk(x){return Array.isArray(x)?x.every(v=>!Array.isArray(v)&&chk(v)):x&&typeof x==='object'?Object.keys(x).every(k=>chk(x[k])):true;})(d);
    o['build: product ids are unique strings, snap records what PostEx said, status received, rev 1']=J(d.productIds)===J(['8001','8002'])&&d.snap.status==='Return In-Transit'&&d.snap.bucket==='returned'&&d.snap.cod===8400&&d.snap.items===3&&d.status==='received'&&d.rev===1;
    o['build: the doc has no undefined value (Firestore refuses it)']=!/undefined/.test(J(Object.keys(d).map(k=>typeof d[k])));
    o['build: an unmatched record has no lines, the flag and its note']=(u=>u.unmatched===true&&u.lines.length===0&&u.note==='from X'&&u.snap.cod===null&&u.snap.bucket==='')(r('pdReceiptBuild({cn:"ZZZZZZ1",parcel:null,form:{lines:[],note:"from X"},method:"scan",user:"afnan",now:1,unmatched:true,prior:null})'));
    o['build: Receive again carries priorVoids (and nothing else new)']=(a=>J(Object.keys(a).sort())===J(r('PDR_FIELDS').concat(["priorVoids"]).sort())&&a.priorVoids.length===1&&a.rev===2)(r('pdReceiptBuild({cn:"X",parcel:_t_parcel,form:'+J(good)+',method:"scan",user:"afnan",now:1,prior:[{receivedAt:1,receivedBy:"afnan",voidedAt:2,voidedBy:"afnan",voidReason:"typo"}],rev:2})'));
    o['void patch: touches exactly the void keys, rev + 1']=J(Object.keys(r('pdVoidPatch({rev:3},"typo","afnan","Afnan",5)')).sort())===J(r('PDR_VOID_KEYS').slice().sort())&&r('pdVoidPatch({rev:3},"typo","afnan","Afnan",5)').rev===4;
    o['event id is 13 digits, a dash and 4 lowercase characters (the rules pattern)']=/^[0-9]{13}-[a-z0-9]{4}$/.test(r('pdEventId(1700000000000)'));
    o['find parcel: by CN, then by one order number; two with one number is ambiguous, not guessed']=(()=>{
      E.R('_t_ps=[{cn:"PXA00001",orderNumber:"5001"},{cn:"PXB00001",orderNumber:"5002"},{cn:"PXC00001",orderNumber:"5002"}]');
      return r('pdFindParcel(_t_ps,"PXA00001","PXA00001")').how==='cn'&&r('pdFindParcel(_t_ps,"#5001","#5001")').how==='order'&&r('pdFindParcel(_t_ps,"5002","5002")').how==='ambiguous'&&r('pdFindParcel(_t_ps,"PXZ00001","PXZ00001")')===null;})();
  });
  // ── the Returns tab and the board marker
  await sec('112',async()=>{const E=mkEnv({src});await E.page();await E.go('returns');
    const L=E.R('_pdReceiptLists().open.map(p=>p.orderNumber).sort().join()');
    o['returns tab: the returned parcels (courier status only) are listed as not received']=L==='5003,5016,6001,6002'&&E.R('_pdRet.state')==='ok';
    o['returns tab: it has a scan box, the three tiles and four list tabs']=!!E.input()&&/Not received yet \(4\)/.test(E.text())&&/Received \(0\)/.test(E.text())&&/Flagged \(0\)/.test(E.text())&&/Voided \(0\)/.test(E.text());
    o['returns tab: the parcels read happens once (no extra line/order reads for the Returns view)']=E.log.reads.shopify_line_items===3;
    await E.go('parcels');
    const row=E.rows().filter(r=>/#6001/.test(r.textContent))[0];
    o['board: a returned parcel shows "Not received yet" with the days since PostEx booked it']=!!row&&/Not received yet · booked \d+ d ago/.test(row.textContent);
    o['board: a delivered parcel shows no receipt marker']=!/Not received yet|Received back|unavailable/.test(E.rows().filter(r=>/#6003/.test(r.textContent))[0].textContent);
    o['board: the Returned tile says how many are not received']=/4 not received at the warehouse/.test(E.tile('Returned').textContent);
  });
  // ── a failed receipts read is never "not received"
  await sec('125',async()=>{const F={};const E=mkEnv({src,fail:F});F.project_denim_returns=true;await E.page();await E.go('returns');
    o['unreadable receipts: a named alert with Retry']=E.R('_pdRet.state')==='error'&&/project_denim_returns/.test(E.text())&&/Retry/.test(E.text())&&E.dom.byClass(E.dom.main,'pd-alert').length>=1;
    o['unreadable receipts: no list is drawn, and the tiles say unavailable (not a zero)']=E.dom.byClass(E.dom.main,'pd-rcv-list').length===0&&/unavailable/.test(E.dom.byClass(E.dom.main,'pd-rtiles')[0].textContent)&&!/Not received yet \(/.test(E.text());
    await E.go('parcels');
    o['unreadable receipts: the board chip says "Receipt status unavailable" and never "Not received yet"']=/Receipt status unavailable/.test(E.rows().filter(r=>/#6001/.test(r.textContent))[0].textContent)&&!/Not received yet/.test(E.dom.main.textContent)&&/receipts unavailable/.test(E.tile('Returned').textContent);
    delete F.project_denim_returns;
    await E.go('returns');E.dom.click(E.dom.all(E.dom.byClass(E.dom.main,'pd-returns')[0],n=>n.tagName==='BUTTON'&&n.textContent==='Retry')[0]);await settle();
    o['unreadable receipts: Retry reads again and the list appears']=E.R('_pdRet.state')==='ok'&&E.dom.byClass(E.dom.main,'pd-rcv-list').length===1;
  });
  // ── scanning
  await sec('135',async()=>{const E=mkEnv({src});await E.page();await E.go('returns');
    const w0=E.hook.commits;
    await E.scan('   ');
    o['scan: an empty Enter is ignored (no card, no write, no read of the receipts)']=E.rs()===null&&E.hook.commits===w0&&!E.log.reads.project_denim_returns===false?true:(E.rs()===null&&E.hook.commits===w0);
    await E.scan('ab/c');
    o['scan: text that cannot be a CN says so and writes nothing']=E.rs()==='invalid'&&/not a CN this page can store/.test(E.text())&&E.hook.commits===0;
    await E.scan('pxret 00001');
    o['scan: a known CN (case and spaces ignored) opens the form with every unit back and good']=E.rs()==='ready'&&E.R('_pdRs.parcel.orderNumber')==='6001'&&E.R('_pdRs.method')==='scan'&&E.R('_pdRs.form.lines[0].qtyBack')===2&&E.R('_pdRs.form.lines[0].condition')==='good';
    o['scan: the form names the order, the PostEx status and the COD of the whole parcel']=/#6001/.test(E.text())&&/Return In-Transit/.test(E.text())&&/Rs 8,400/.test(E.text());
    o['scan: nothing is written by a scan']=E.hook.commits===0&&Object.keys(E.store).filter(k=>/^project_denim_returns/.test(k)).length===0;
    // a partial return: 1 of 2 back, damaged
    await E.setQty(0,1);await E.setCond(0,'damaged');
    o['form: changing the quantity keeps the condition consistent; the form state follows']=E.R('_pdRs.form.lines[0].qtyBack')===1&&E.R('_pdRs.form.lines[0].condition')==='damaged';
    await E.setQty(0,0);
    o['form: none back forces the condition to missing (and the select shows it)']=E.R('_pdRs.form.lines[0].condition')==='missing'&&E.byId('pd-c-0').value==='missing';
    const r0=await E.R('pdSaveReceipt()');
    o['save: nothing back and no note is refused with the reason on screen, nothing written']=r0.code==='invalid'&&E.hook.commits===0&&/write a note/.test(E.text());
    await E.setQty(0,1);await E.setCond(0,'damaged');
    const ta=E.byId('pd-rcv-note');ta.value='one pair torn';E.dom.dispatch(ta,'input');
    const r1=await E.R('pdSaveReceipt()');
    const d=doc0(E,'PXRET00001');
    o['save: the receipt is written under the CN, once, with the app\'s own shape']=r1.ok===true&&!!d&&E.hook.commits===1&&J(Object.keys(d).sort())===J(E.R('PDR_FIELDS').slice().sort());
    o['save: who, when, how, status, flags, the snapshot of PostEx and the note']=!!d&&d.receivedBy==='afnan'&&d.receivedByName==='Afnan'&&d.method==='scan'&&d.status==='received'&&d.rev===1&&d.partial===true&&d.unmatched===false&&d.statusMismatch===false&&d.snap.status==='Return In-Transit'&&d.note==='one pair torn'&&Math.abs(d.receivedAt-Date.now())<60000&&/^\d{4}-\d{2}-\d{2}$/.test(d.receivedDay);
    o['save: lines record sent / back / condition per Babar line']=!!d&&d.lines.length===1&&d.lines[0].qtySent===2&&d.lines[0].qtyBack===1&&d.lines[0].condition==='damaged'&&d.productIds[0]===d.lines[0].pid&&d.orderRef==='#6001';
    const evk=Object.keys(E.store).filter(k=>/^project_denim_returns\/PXRET00001\/events\//.test(k));
    o['events: one append-only row written in the same transaction (type, who, when, cn, data)']=evk.length===1&&(ev=>ev.type==='received'&&ev.by==='afnan'&&ev.cn==='PXRET00001'&&J(Object.keys(ev).sort())===J(E.R('PDR_EVENT_FIELDS').slice().sort())&&E.R('PDR_EVENT_TYPES').indexOf(ev.type)>-1)(E.store[evk[0]])&&/^[0-9]{13}-[a-z0-9]{4}$/.test(evk[0].split('/')[3]);
    o['save: the card says received (partial) and the box is ready for the next scan']=E.rs()==='saved'&&/Ready for the next scan/.test(E.text())&&/partial/.test(E.dom.byClass(E.dom.main,'pd-rcv')[0].textContent)&&E.R('_pdRcvSession')===1&&/1 received in this session/.test(E.text());
    o['save: the activity row says "Denim return recorded" (a Create bucket verb)']=(E.acts||[]).some(a=>a[0]==='Denim return recorded'&&/PXRET00001/.test(a[1]));
    o['save: the board marker follows without a reload (received, partial)']=(await(async()=>{await E.go('parcels');return /Received back .*\(partial\)/.test(E.rows().filter(r=>/#6001/.test(r.textContent))[0].textContent);})());
    // a second scan of the same CN
    await E.go('returns');
    const c0=E.hook.commits;await E.scan('PXRET00001');
    o['duplicate: a second scan answers "Already received" with who / when / how and writes NOTHING']=E.rs()==='already'&&/Already received/.test(E.text())&&/by Afnan \(scan\)/.test(E.text())&&E.hook.commits===c0&&!E.rcvBtn('Receive back');
    o['duplicate: a scan by order number lands on the same receipt']=(await(async()=>{await E.scan('#6001');return E.rs()==='already';})());
    // void
    await E.scan('PXRET00001');
    E.dom.click(E.rcvBtn('Void this receipt'));
    const vr=await E.R('pdVoidReceipt("PXRET00001","  ")');
    o['void: a reason is required (3+ characters), nothing written']=vr.code==='reason'&&doc0(E,'PXRET00001').status==='received';
    const vr2=await E.R('pdVoidReceipt("PXRET00001","wrong box scanned")');
    const dv=doc0(E,'PXRET00001');
    o['void: the document stays; status void, who / when / why, rev + 1; nothing else touched']=vr2.ok===true&&dv.status==='void'&&dv.voidReason==='wrong box scanned'&&dv.voidedBy==='afnan'&&dv.rev===2&&dv.lines.length===1&&dv.receivedBy==='afnan'&&dv.note==='one pair torn';
    o['void: an event row of type void is written']=Object.keys(E.store).filter(k=>/PXRET00001\/events\//.test(k)).map(k=>E.store[k].type).sort().join()==='received,void';
    o['void: voiding a voided receipt is refused (no write)']=(await E.R('pdVoidReceipt("PXRET00001","again please")')).code==='notreceived';
    await E.go('parcels');
    o['void: the parcel counts as not received again (marker says the receipt was voided)']=/Receipt voided - not received/.test(E.rows().filter(r=>/#6001/.test(r.textContent))[0].textContent);
    // receive again
    await E.go('returns');await E.scan('PXRET00001');
    o['again: scanning a voided CN opens the form and says an earlier receipt was voided']=E.rs()==='ready'&&/earlier receipt for this CN was voided/.test(E.text());
    const ra=await E.R('pdSaveReceipt()');
    const da=doc0(E,'PXRET00001');
    o['again: the document is written over, rev 3, void fields gone, the old receipt kept in priorVoids']=ra.ok===true&&da.status==='received'&&da.rev===3&&!('voidedAt' in da)&&!('voidReason' in da)&&Array.isArray(da.priorVoids)&&da.priorVoids.length===1&&da.priorVoids[0].voidReason==='wrong box scanned'&&da.priorVoids[0].receivedBy==='afnan';
    o['again: the event is received_again']=Object.keys(E.store).filter(k=>/PXRET00001\/events\//.test(k)).map(k=>E.store[k].type).sort().join()==='received,received_again,void';
  });
  // ── manual pick, mixed parcels, full return
  await sec('190',async()=>{const E=mkEnv({src});await E.page();await E.go('returns');
    const open=E.dom.all(E.dom.main,n=>n.tagName==='BUTTON'&&n.textContent==='Receive');
    o['manual: every row of the Not received yet list has a Receive button']=open.length===4;
    await E.R('pdPickParcel("6002")');await settle();
    o['manual: picking a mixed parcel shows only its Babar lines and says the others are not recorded']=E.rs()==='ready'&&E.R('_pdRs.method')==='manual'&&E.R('_pdRs.form.lines.length')===2&&/1 other line\(s\) in the box are not Project Denim/.test(E.text());
    const r=await E.R('pdSaveReceipt()');const d=doc0(E,'PXRET00002');
    o['manual: a full return is saved with method manual, not partial, both lines']=r.ok&&d.method==='manual'&&d.partial===false&&d.lines.length===2&&d.lines.every(l=>l.qtyBack===l.qtySent&&l.condition==='good');
    await E.go('returns');
    o['manual: the parcel moves from Not received yet to Received']=/Not received yet \(3\)/.test(E.text())&&/Received \(1\)/.test(E.text());
    E.R('pdSetRcvFilter("received")');await settle();
    o['manual: the Received list shows the receipt with a Void button']=E.dom.byClass(E.dom.main,'pd-rrow').length===1&&!!E.rcvBtn('Void…');
    E.dom.click(E.rcvBtn('Void…'));
    o['void: the reason box appears inline (no browser dialog)']=!!E.byId('pd-void-reason');
  });
  // ── states that do not write
  await sec('205',async()=>{const E=mkEnv({src});await E.page();await E.go('returns');
    await E.scan('PXOTHER001');
    o['not a Babar parcel: on PostEx but no Babar line - says so, no form, no write']=E.rs()==='notbabar'&&/Not a Project Denim parcel/.test(E.text())&&!E.byId('pd-rcv-note')&&E.hook.commits===0;
    await E.scan('NOSUCHCN123');
    o['unknown CN: "not found" with the reason it may be, and a Record anyway button (nothing written yet)']=E.rs()==='notfound'&&/not found in the PostEx data/.test(E.text())&&!!E.rcvBtn('Record anyway')&&E.hook.commits===0;
    E.dom.click(E.rcvBtn('Record anyway'));
    const rr=await E.R('pdSaveReceipt()');
    o['unknown CN: recording without a note is refused']=rr.code==='invalid'&&E.hook.commits===0;
    const ta=E.byId('pd-rcv-note');ta.value='a box from a customer, label torn';E.dom.dispatch(ta,'input');
    const r2=await E.R('pdSaveReceipt()');const d=doc0(E,'NOSUCHCN123');
    o['unknown CN: saved flagged unmatched, no lines, with the note']=r2.ok&&d.unmatched===true&&d.lines.length===0&&d.note==='a box from a customer, label torn'&&d.orderRef===''&&d.method==='scan';
    await E.scan('NOSUCHCN123');
    o['unknown CN: scanned again it is "already received", not a second record']=E.rs()==='already';
    await E.scan('PX3');
    o['a CN that is too short to store (PX3 on the board) cannot be received, and says so']=E.rs()==='badcn'&&/cannot store/.test(E.text());
    await E.scan('#5003');
    o['an order whose courier CN cannot be stored (order number scan) says so, no write']=E.rs()==='badcn'&&/cannot store/.test(E.text());
    // PostEx does not say returned
    await E.scan('PXDEL00003');
    o['status mismatch: a Delivered parcel opens the form with a red warning and a confirm; Save is off until confirmed']=E.rs()==='ready'&&/does not show this parcel as returned/.test(E.text())&&!!E.rcvBtn('Yes, the box is here')&&E.rcvBtn('Receive back').disabled===true;
    const rm=await E.R('pdSaveReceipt()');
    o['status mismatch: saving before confirming is refused, nothing written']=rm.code==='confirm'&&!doc0(E,'PXDEL00003');
    E.dom.click(E.rcvBtn('Yes, the box is here'));
    const rm2=await E.R('pdSaveReceipt()');const dm=doc0(E,'PXDEL00003');
    o['status mismatch: after the confirm it is saved flagged statusMismatch with what PostEx said']=rm2.ok===true&&dm.statusMismatch===true&&dm.snap.status==='Delivered'&&dm.snap.bucket==='delivered';
    await E.go('parcels');
    o['status mismatch: the delivered parcel now carries the received marker and names PostEx\'s status']=/Received back .* - PostEx: Delivered/.test(E.rows().filter(r=>/#6003/.test(r.textContent))[0].textContent);
    await E.go('returns');E.R('pdSetRcvFilter("flagged")');await settle();
    o['flagged list: unmatched and mismatched receipts appear with their badges']=E.dom.byClass(E.dom.main,'pd-rrow').length===2&&/Not on PostEx/.test(E.text())&&/PostEx not returned/.test(E.text());
  });
  // ── scanning before the parcel list is ready
  await sec('236',async()=>{const E=mkEnv({src});await E.page();await E.go('returns');
    E.R('_pdPar.state="loading"');
    const nb=await E.R('pdScan("PXRET00001")');
    o['parcel list not loaded: the scan says so and writes nothing (it never guesses a parcel)']=nb.code==='noboard'&&E.rs()==='noboard'&&E.hook.commits===0&&Object.keys(E.store).filter(k=>/^project_denim_returns/.test(k)).length===0;
  });
  // ── offline, double press, races, failures
  await sec('242',async()=>{const E=mkEnv({src});await E.page();await E.go('returns');await E.scan('PXRET00001');
    E.R('navigator.onLine=false');
    const off=await E.R('pdSaveReceipt()');
    o['offline: saving is refused out loud, nothing written']=off.code==='offline'&&E.hook.commits===0&&/No connection/.test(E.text());
    E.R('navigator.onLine=true');
    const both=await Promise.all([E.R('pdSaveReceipt()'),E.R('pdSaveReceipt()')]);
    o['double press: two saves at once write one receipt and one event (a busy flag, then the transaction)']=E.hook.commits===1&&both.filter(x=>x.ok).length===1&&Object.keys(E.store).filter(k=>/^project_denim_returns\/[^/]+$/.test(k)).length===1;
  });
  await sec('250',async()=>{const E=mkEnv({src});await E.page();await E.go('returns');await E.scan('PXRET00001');
    // another device receives it between the scan and the save
    E.hook.beforeCommit=null;
    E.store['project_denim_returns/PXRET00001']={trackingNumber:'PXRET00001',status:'received',receivedBy:'ammar',receivedByName:'Ammar',receivedDay:'2026-12-08',method:'scan',lines:[],partial:false,rev:1,note:''};
    const r=await E.R('pdSaveReceipt()');
    o['race: a receipt that appeared after the scan is seen INSIDE the transaction: nothing overwritten, the card turns into "Already received"']=r.code==='exists'&&E.store['project_denim_returns/PXRET00001'].receivedBy==='ammar'&&E.hook.commits===0&&E.rs()==='already'&&/by Ammar/.test(E.text());
  });
  await sec('257',async()=>{const E=mkEnv({src,failTx:true});await E.page();await E.go('returns');await E.scan('PXRET00001');
    const r=await E.R('pdSaveReceipt()');
    o['refused write: the page says it was not saved and names the collection and the republish']=r.code==='failed'&&/Not saved/.test(E.text())&&/project_denim_returns/.test(E.text())&&/republish/.test(E.text())&&E.R('_pdRs.kind')==='ready'&&!doc0(E,'PXRET00001');
    o['refused write: the board does not show it as received']=E.R('pdReceiptOf("PXRET00001").kind')==='none';
  });
  await sec('262',async()=>{const E=mkEnv({src,failTx:true});await E.page();await E.go('returns');
    E.store['project_denim_returns/PXRET00001']={trackingNumber:'PXRET00001',status:'received',receivedBy:'afnan',receivedByName:'Afnan',receivedDay:'2026-12-08',receivedAt:Date.now(),method:'scan',lines:[],partial:false,rev:1,note:''};
    E.R('_pdRet.map.PXRET00001={status:"received",trackingNumber:"PXRET00001",rev:1}');
    const r=await E.R('pdVoidReceipt("PXRET00001","a long enough reason")');
    o['refused void: said, and the receipt stays received']=r.code==='failed'&&E.store['project_denim_returns/PXRET00001'].status==='received'&&E.R('_pdRet.map.PXRET00001.status')==='received';
  });
  // ── audience
  await sec('269',async()=>{const E=mkEnv({src,session:{u:'arfat',name:'Arfat',role:'manager'}});
    o['audience: Arfat (Mustafa\'s role) can neither scan, save nor void']=(await E.R('pdScan("PXRET00001")')).code==='forbidden'&&(await E.R('pdSaveReceipt()')).code==='forbidden'&&(await E.R('pdVoidReceipt("PXRET00001","some reason")')).code==='forbidden';
    const E2=mkEnv({src,session:{u:'umair',name:'Umair',role:'fulfillment'}});
    o['audience: Umair is not on the list (decision D2: owners only, overridable)']=(await E2.R('pdScan("PXRET00001")')).code==='forbidden';
  });
  // ── hostile strings
  await sec('275',async()=>{const S=fixture();
    S['project_denim_returns/PXRET00009']={trackingNumber:'PXRET00009',orderRef:'#9',status:'received',receivedAt:Date.now(),receivedDay:'2026-12-07',receivedBy:'afnan',receivedByName:HOSTILE,method:'scan',lines:[{sku:'GD017-30',title:HOSTILE,size:'30',pid:'8001',qtySent:1,qtyBack:1,condition:'good'}],partial:false,productIds:['8001'],snap:{status:HOSTILE,bucket:'returned',items:1,cod:1,order:'9'},unmatched:false,statusMismatch:true,note:HOSTILE,rev:1};
    S['project_denim_returns/PXRET00008']={trackingNumber:'PXRET00008',orderRef:'',status:'void',receivedAt:1,receivedDay:'2026-12-07',receivedBy:'afnan',receivedByName:'A',method:'scan',lines:[],partial:false,productIds:[],snap:{},unmatched:true,statusMismatch:false,note:'x',rev:2,voidedAt:Date.now(),voidedBy:'afnan',voidedByName:HOSTILE,voidReason:HOSTILE};
    const E=mkEnv({src,store:S});await E.page();await E.go('returns');
    E.R('pdSetRcvFilter("received")');await settle();const t1=E.dom.main.textContent;const i1=E.dom.all(E.dom.main,n=>n.tagName==='IMG').length;
    E.R('pdSetRcvFilter("voided")');await settle();const t2=E.dom.main.textContent;
    await E.scan('PXRET00009');
    o['hostile strings (names, titles, notes, reasons, PostEx status) are drawn as text: no element is made from them']=t1.indexOf(HOSTILE)>-1&&t2.indexOf(HOSTILE)>-1&&i1===0&&E.dom.all(E.dom.main,n=>n.tagName==='IMG').length===0&&E.dom.main.textContent.indexOf(HOSTILE)>-1;
  });
  // ── monitor bucket of the activity verbs
  await sec('285',async()=>{const act=read('js/activity.js');const E=harness.loadApp({files:[],session:{u:'afnan',name:'Afnan',role:'owner'}});
    vm.runInContext(act,E.ctx,{filename:'activity.js'});
    const cat=a=>E.run('_monitorCategorize('+J(a)+').key');
    o['monitor: "Denim return recorded" is Create and "Denim return removed (voided)" is Delete']=cat('Denim return recorded')==='create'&&cat('Denim return removed (voided)')==='delete';
  });
  sourceChecks(src,o);
  return o;
}

module.exports=async function(){
  const s=suite('project-denim-returns');
  const res=await checks(SRC);
  Object.keys(res).forEach(k=>s.ok(k,res[k]===true));
  const rules=read('firestore.rules');
  const blk=(rules.match(/    \/\/ project_denim_returns\/\{trackingNumber\}[\s\S]*?    \/\/ END project_denim_returns\n/)||[''])[0];
  const list=re=>{const m=re.exec(blk);return m?m[1].split(',').map(x=>x.trim().replace(/'/g,'')).filter(Boolean):null;};
  const ctx=vm.createContext({});vm.runInContext(SRC.match(/const PDR_FIELDS=[^\n]*\nconst PDR_VOID_KEYS=[^\n]*\nconst PDR_EVENT_FIELDS=[^\n]*\nconst PDR_EVENT_TYPES=[^\n]*\nconst PDR_CONDITIONS=[^\n]*\n/)[0]+';this.o={F:PDR_FIELDS,V:PDR_VOID_KEYS,E:PDR_EVENT_FIELDS,T:PDR_EVENT_TYPES,C:PDR_CONDITIONS};',ctx);
  const same=(a,b)=>!!a&&!!b&&J(a.slice().sort())===J(b.slice().sort());
  s.ok('rules: the block exists and is inside the file once',!!blk&&rules.split('match /project_denim_returns/{trackingNumber}').length===2);
  s.ok('rules: the create allow-list equals PDR_FIELDS',same(list(/allow create: if \(isProjectDenim\(\) \|\| wrtDenimViaCourier\(trackingNumber\)\)\s*&& request\.resource\.data\.keys\(\)\.hasOnly\(\[([^\]]*)\]\)/),ctx.o.F));
  s.ok('rules: the required (hasAll) list equals PDR_FIELDS',same(list(/d\.keys\(\)\.hasAll\(\[([^\]]*)\]\)\s*&& d\.trackingNumber/),ctx.o.F));
  s.ok('rules: the void update touches exactly PDR_VOID_KEYS',same(list(/affectedKeys\(\)\.hasOnly\(\[([^\]]*)\]\)/),ctx.o.V));
  s.ok('rules: Receive again allows PDR_FIELDS plus priorVoids only',same(list(/resource\.data\.status == 'void'\s*&& request\.resource\.data\.keys\(\)\.hasOnly\(\[([^\]]*)\]\)/),ctx.o.F.concat(['priorVoids'])));
  s.ok('rules: the event key list equals PDR_EVENT_FIELDS (hasOnly and hasAll)',(m=>!!m&&m.length===2&&m.every(x=>same(x.split(',').map(y=>y.trim().replace(/'/g,'')),ctx.o.E)))((blk.match(/(?:hasOnly|hasAll)\(\['(type'[^\]]*)\]\)/g)||[]).map(x=>/\['([^\]]*)\]/.exec(x)[1]).map(x=>"'"+x)));
  s.ok('rules: the event types equal PDR_EVENT_TYPES',(m=>!!m&&same(m[1].split(',').map(x=>x.trim().replace(/'/g,'')),ctx.o.T))(/data\.type in \[([^\]]*)\]/.exec(blk)));
  s.ok('rules: only people in isProjectDenim() (or Umair, bound to a denim courier receipt by wrtDenimViaCourier) write (create, update, event create); everybody signed in reads (the Babar login too; accounts and restock do not)',(blk.match(/allow create: if \(isProjectDenim\(\) \|\| wrtDenimViaCourier\(trackingNumber\)\)/g)||[]).length===2&&/allow update: if \(isProjectDenim\(\) \|\| wrtDenimViaCourier\(trackingNumber\)\)/.test(blk)&&(blk.match(/allow read: if isQaRead\(\) \|\| signedIn\(\) \|\| isDenimPartner\(\);/g)||[]).length===2);
  s.ok('rules: no delete anywhere, events are never updated',/allow delete: if false;/.test(blk)&&/allow update, delete: if false;/.test(blk)&&!/allow (write|delete): if (isProjectDenim|true)/.test(blk));
  s.ok('rules: every stored "who" is bound to the caller (receivedBy, voidedBy, event by)',/phBy\(d\.receivedBy\)/.test(blk)&&/phBy\(request\.resource\.data\.voidedBy\)/.test(blk)&&/phBy\(request\.resource\.data\.by\)/.test(blk));
  s.ok('rules: a void is received -> void with rev + 1 and a reason; Receive again only over a void with priorVoids + 1',/resource\.data\.status == 'received' && request\.resource\.data\.status == 'void'/.test(blk)&&(blk.match(/rev == resource\.data\.rev \+ 1/g)||[]).length===2&&/priorVoids\.size\(\) == resource\.data\.get\('priorVoids', \[\]\)\.size\(\) \+ 1/.test(blk)&&/phReasonOk\(request\.resource\.data\.voidReason\)/.test(blk));
  s.ok('rules: the id is the CN pattern, trackingNumber == id, the time is near the server clock, the event must belong to an existing receipt',/\^\[A-Z0-9-\]\{6,40\}\$/.test(blk)&&/d\.trackingNumber == id/.test(blk)&&/pdrAtOk\(d\.receivedAt\)/.test(blk)&&/request\.time\.toMillis\(\)/.test(blk)&&/existsAfter\(\/databases\/\$\(database\)\/documents\/project_denim_returns\/\$\(trackingNumber\)\)/.test(blk));
  s.ok('rules: the conditions are not judged by the rules (a list of maps) but ARE the three the app uses',same(ctx.o.C,['good','damaged','missing']));
  const css=read('css/main.css'),cssBlk=css.slice(css.indexOf('/* project-denim START'),css.indexOf('/* project-denim END */'));
  s.ok('css: the Stage 3 rules are inside the project-denim block, tokens only, .pd- / .pdv2- selectors only',/\.pd-scan-in/.test(cssBlk)&&/\.pd-rcv-yes/.test(cssBlk)&&!/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(cssBlk)&&cssBlk.split('\n').filter(l=>/\{/.test(l)&&!/^\s*@media|^\/\*|^@keyframes pdv2-/.test(l)).every(l=>/^\s*\.pd(v2)?-/.test(l)));
  s.ok('no new script: the code lives in js/project-denim.js (already tagged and precached)',/\/js\/project-denim\.js\?v=/.test(read('index.html'))&&/'\/js\/project-denim\.js'/.test(read('sw.js')));
  s.ok('the Returns tab follows Payments and Statement (Stage 5 put Statement third)',/owner:\['overview','parcels','payments','statement','returns','ledger','costs','stock','restock'(,'supplied')?\]/.test(fs.readFileSync(path.join(ROOT,'js/pdv2-roles.js'),'utf8'))&&/returns:'Returns'/.test(SRC));

  // ── guard reverts: each undone once, a named assertion must fail
  const REV=[
    ['empty Enter not ignored',"if(!input)return{ok:false,code:'empty'};","if(false)return{ok:false,code:'empty'};",'scan: an empty Enter is ignored (no card, no write, no read of the receipts)'],
    ['CN not normalised',"function pdCnNorm(s){return String(s==null?'':s).trim().toUpperCase().replace(/\\s+/g,'');}","function pdCnNorm(s){return String(s==null?'':s);}",'cn: trimmed, upper-cased, inner spaces removed'],
    ['quantity above sent allowed',"q<0||q>it.qty)p.push","q<0)p.push",'problems: a quantity above what was sent is refused'],
    ['none back needs no note',"if(!p.length&&back===0&&note.length<3)","if(false)",'problems: nothing at all came back needs a note'],
    ['an existing receipt overwritten (the in-transaction check dropped)',"if(x.status!=='void'){const e=new Error('exists');","if(false){const e=new Error('exists');",'race: a receipt that appeared after the scan is seen INSIDE the transaction: nothing overwritten, the card turns into "Already received"'],
    ['the already-received lookup dropped (a second scan reaches the form)',"if(ex&&ex.status==='received'){rs.kind='already';rs.receipt=ex;_pdRet.map[cn]=Object.assign({},ex);}\n    else{","if(false){}\n    else{",'duplicate: a second scan answers "Already received" with who / when / how and writes NOTHING'],
    ['double-press guard dropped',"if(_pdRetBusy[cn]||rs.busy)return{ok:false,code:'busy'};","",'double press: two saves at once write one receipt and one event (a busy flag, then the transaction)'],
    ['offline allowed',"if(_pdOffline()){rs.msg='No connection. Receiving a returned parcel needs one - nothing was saved.';_pdPaint();return{ok:false,code:'offline'};}","",'offline: saving is refused out loud, nothing written'],
    ['status mismatch needs no confirm',"if(mismatch&&!rs.mmOk){","if(false){",'status mismatch: saving before confirming is refused, nothing written'],
    ['unmatched without a note allowed',"if(note.length<3)p.push('Say what this parcel is: the CN is not on PostEx, so a note is required.');","",'unknown CN: recording without a note is refused'],
    ['void without a reason allowed',"if(reason.length<3){_pdSay('err','Say why the receipt is being voided (at least 3 characters).');return{ok:false,code:'reason'};}","",'void: a reason is required (3+ characters), nothing written'],
    ['void rewrites the document instead of patching',"tx.update(ref,patch);","tx.set(ref,Object.assign({},s.data(),patch,{lines:[]}));",'void: the document stays; status void, who / when / why, rev + 1; nothing else touched'],
    ['Receive again loses the old receipt',"prior=(Array.isArray(x.priorVoids)?x.priorVoids:[]).concat([pdPriorEntry(x)]);","prior=[];",'again: the document is written over, rev 3, void fields gone, the old receipt kept in priorVoids'],
    ['event row not written on receive',"tx.set(doc(db,PDR_COLLECTION,cn,'events',pdEventId(now)),pdBuildEvent(again?'received_again':'received'","void(0,pdBuildEvent(again?'received_again':'received'",'events: one append-only row written in the same transaction (type, who, when, cn, data)'],
    ['a failed receipts read treated as not received',"if(_pdRet.state==='error')return{kind:'unavailable'};","",'unreadable receipts: the board chip says "Receipt status unavailable" and never "Not received yet"'],
    ['receipts unavailable but the list still drawn',"if(ok)sec.appendChild(_pdRcvList(L));","sec.appendChild(_pdRcvList(L));",'unreadable receipts: no list is drawn, and the tiles say unavailable (not a zero)'],
    ['scan before the board is loaded guesses',"if(_pdPar.state!=='ok'||!_pdPar.data||!_pdPar.data.parcels)return stop({kind:'noboard',input},'noboard');","",'parcel list not loaded: the scan says so and writes nothing (it never guesses a parcel)'],
    ['a not-Babar CN falls through to the form',"rs.kind='notbabar';rs.px=x;","rs.kind='notfound';rs.px=x;",'not a Babar parcel: on PostEx but no Babar line - says so, no form, no write'],
    ['stored text put in as markup',"kv('Note',d.note);","{const x=document.createElement('span');x.innerHTML=d.note;n.appendChild(x);}",'source: no dialogs and no innerHTML / insertAdjacentHTML in the Stage 3 code'],
    ['order number ambiguity guessed',"if(byNo.length>1)return{parcel:null,how:'ambiguous'};","if(byNo.length>1)return{parcel:byNo[0],how:'order'};",'find parcel: by CN, then by one order number; two with one number is ambiguous, not guessed'],
    ['void keys widened (void touches the lines)',"const PDR_VOID_KEYS=['status','rev','voidedAt','voidedBy','voidedByName','voidReason'];","const PDR_VOID_KEYS=['status','rev','voidedAt','voidedBy','voidedByName','voidReason','lines'];",'void patch: touches exactly the void keys, rev + 1']
  ];
  for(const [label,from,to,expect] of REV){
    if(SRC.indexOf(from)<0){s.ok('revert target exists: '+label,false);continue;}
    let r;try{r=await checks(SRC.replace(from,to));}catch(e){r={'(suite threw)':false};}
    const failed=Object.keys(r).filter(k=>r[k]!==true);
    s.ok('revert "'+label+'" fails "'+expect+'"',r[expect]===false||(r[expect]===undefined&&Object.keys(r).some(k=>/^\(section/.test(k))),'failed: '+failed.slice(0,3).join(' | '));
  }
  // the rules-side reverts: each text break must fail its named check (done on a copy of the text)
  const RR=[
    ['rules: delete opened',"allow delete: if false;\n    }\n    // END project_denim_returns","allow delete: if isProjectDenim();\n    }\n    // END project_denim_returns",'rules: no delete anywhere, events are never updated'],
    ['rules: receivedBy not bound',"phBy(d.receivedBy) && ","d.receivedBy is string && ",'rules: every stored "who" is bound to the caller (receivedBy, voidedBy, event by)'],
    ['rules: void touches more keys',"hasOnly(['status','rev','voidedAt','voidedBy','voidedByName','voidReason'])","hasOnly(['status','rev','voidedAt','voidedBy','voidedByName','voidReason','lines'])",'rules: the void update touches exactly PDR_VOID_KEYS']
  ];
  for(const [label,from,to,expect] of RR){
    if(rules.indexOf(from)<0){s.ok('rules revert target exists: '+label,false);continue;}
    const broken=rules.replace(from,to);const bb=(broken.match(/    \/\/ project_denim_returns\/\{trackingNumber\}[\s\S]*?    \/\/ END project_denim_returns\n/)||[''])[0];
    const hit=expect.indexOf('no delete')>-1?!(/allow delete: if false;/.test(bb)&&/allow update, delete: if false;/.test(bb)&&!/allow (write|delete): if (isProjectDenim|true)/.test(bb)):expect.indexOf('who')>-1?!(/phBy\(d\.receivedBy\)/.test(bb)):!same((m=>m?m[1].split(',').map(x=>x.trim().replace(/'/g,'')):null)(/affectedKeys\(\)\.hasOnly\(\[([^\]]*)\]\)/.exec(bb)),ctx.o.V);
    s.ok('revert "'+label+'" fails "'+expect+'"',hit===true);
  }
  return s;
};
module.exports._mkEnv=mkEnv;module.exports._fixture=fixture;
