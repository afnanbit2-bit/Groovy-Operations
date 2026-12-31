/* Warehouse returns (Dec 2026): js/warehouse-returns.js (the Returns section of Umair's fulfilment page) run over the harness, tests/ph-dom.js and the Project Denim
   Stage 2 in-memory Firestore (tests/project-denim-parcels.test.js) extended here with an OPTIMISTIC runTransaction (a transaction whose reads changed before the
   commit is run again, like the real SDK, with a hook to race it).
   Held: audience (umair, afnan, ammar, mustafa only; arfat, raees and anyone else get nothing and no read), the awaiting list is a bounded query (statusCategory ==
   returned, newest booked first, limit) and never a scan, a returned parcel received here is excluded, a failed read of any collection is a NAMED alert and never an
   empty list or "not received", a missing index says so and offers one explicit big read, every scan state (empty Enter ignored, invalid, order number, unknown CN
   flagged unmatched, PostEx not returned needs a confirm, already received writes nothing, received on the Denim page writes nothing), the ordinary fast path writes
   ONLY courier_returns, a denim parcel writes BOTH receipts (and the events) in ONE transaction, a split order's other part is not denim, a failed denim check
   refuses (fail closed), duplicate refusal (second scan, double press, a race inside the transaction), offline refused, void needs a reason, voids both receipts in one
   commit and keeps the documents, receive again keeps the old receipt in priorVoids, the received list, hostile strings stay text, the rules text equals the JS lists
   and the Umair path to the denim receipt is bound to a courier receipt in the same commit, no dialogs / innerHTML.
   NOT proved: real Firestore or the SDK's contention, the rules in the emulator (tests/rules-emulator-returns.js does that, by hand), a real scanner, a real CN label,
   a real screen (tests/smoke-layout.js fragments). */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const {suite,ROOT}=harness;
const parcels=require('./project-denim-parcels.test.js');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const SRC=read('js/warehouse-returns.js');
const J=JSON.stringify;
const settle=async()=>{for(let i=0;i<12;i++)await new Promise(r=>setTimeout(r,0));};
const HOSTILE='<img src=x onerror=alert(1)>';
const UMAIR={u:'umair',name:'Umair',role:'fulfillment'};
const S=u=>({u,name:u[0].toUpperCase()+u.slice(1),role:u==='afnan'||u==='ammar'?'owner':u==='raees'?'store':u==='umair'?'fulfillment':'manager'});

// CNs (14 digits, like the real ones)
const CN_DEN='20550870009039',CN_MIX='20550870009066',CN_ORD='20550870009100',CN_NOSHOP='20550870009111',CN_DELIV='20550870009122',CN_OLD='20550870009133',
  CN_SPLIT_TEE='20550870009144',CN_SPLIT_DEN='20550870009155',CN_6DIG='20550870009200',CN_HOST='20550870009211';
function fixture(){
  return parcels._fixture((St,h)=>{
    const px=(cn,ref,status,o)=>{h.px(cn,ref,status,Object.assign({statusCategory:status==='Delivered'?'delivered':/^Return/.test(status)?'returned':'pending',cityName:'LAHORE',transactionDate:'2026-12-01T10:00:00.000+0500'},o||{}));};
    // a denim parcel (one Babar line, qty 2), returned
    h.line(6001,1,{sku:'GD017-30',product_title:'Classic Straight Leg | Raw Black',color:'30',quantity:2});h.order(6001,6001,{created_at:'2026-11-28T10:00:00+05:00'});
    px(CN_DEN,'#6001','Return',{cod:8400,orderDetail:'Raw Black (GD017-30), Qty=2'});
    // a mixed order: 2 Babar lines + 1 tee, returned in transit
    h.line(6002,1,{sku:'GD017-28',product_title:'Classic Straight Leg | Raw Black',color:'28',quantity:1});h.line(6002,2,{sku:'GD025-30',product_title:'Relaxed Wide Leg | Rust',color:'30',quantity:3});
    h.line(6002,3,{sku:'GST073-M',product_title:'Effortless Tee',product_type:'Basic Tee',color:'M',quantity:1});h.order(6002,6002,{line_item_count:3,created_at:'2026-11-29T10:00:00+05:00'});
    px(CN_MIX,'#6002','Return In-Transit',{cod:16800,orderDetail:'Raw Black (GD017-28), Qty=1'});
    // an ordinary tee, returned
    h.line(6010,1,{sku:'GST073-M',product_title:'Effortless Tee',product_type:'Basic Tee',color:'M'});h.order(6010,6010,{created_at:'2026-11-30T10:00:00+05:00'});
    px(CN_ORD,'#6010','Return',{orderDetail:'Effortless Tee (GST073-M), Qty=1'});
    // returned, but no Shopify order was ever synced for it
    px(CN_NOSHOP,'#6011','Return',{orderDetail:'Something (ABC-1), Qty=1'});
    // delivered (not returned)
    px(CN_DELIV,'#6012','Delivered',{});
    // an old returned parcel
    px(CN_OLD,'#6013','Return',{transactionDate:'2026-10-01T10:00:00.000+0500'});
    // a split order: one CN carries the tee, another the Babar line
    h.line(6020,1,{sku:'GD017-30',product_title:'Classic Straight Leg | Raw Black',color:'30'});h.line(6020,2,{sku:'GST073-M',product_title:'Effortless Tee',product_type:'Basic Tee',color:'M'});
    h.order(6020,6020,{line_item_count:2,created_at:'2026-11-30T11:00:00+05:00'});
    px(CN_SPLIT_TEE,'#6020','Return',{orderDetail:'Effortless Tee (GST073-M), Qty=1'});px(CN_SPLIT_DEN,'#6020_2','Return',{orderDetail:'Raw Black (GD017-30), Qty=1'});
    // an ordinary parcel whose ORDER NUMBER is also a valid-looking CN pattern (6 digits)
    h.line(221596,1,{sku:'GST073-S',product_title:'Effortless Tee',product_type:'Basic Tee',color:'S'});h.order(221596,221596,{created_at:'2026-11-30T12:00:00+05:00'});
    px(CN_6DIG,'#221596','Return',{orderDetail:'Effortless Tee (GST073-S), Qty=1'});
    // hostile strings
    px(CN_HOST,'#6030','Return',{cityName:HOSTILE});
  });
}
// an in-memory Firestore transaction with the SDK's optimistic behaviour: the function is run again when a document it read changed before the commit.
function mkEnv(o){
  o=o||{};
  const store=o.store||fixture();
  const hook={beforeCommit:null,commits:0,ops:[],fail:o.failTx||false,runs:0};
  const clone=x=>x==null?x:JSON.parse(JSON.stringify(x));
  const runTransaction=async(db,fn)=>{
    for(let attempt=0;attempt<5;attempt++){
      const ops=[],seen={};hook.runs++;
      const tx={
        get:async r=>{const d=store[r.path];seen[r.path]=JSON.stringify(d===undefined?null:d);return{exists:()=>!!d,data:()=>clone(d)};},
        set:(r,d)=>{ops.push(['set',r.path,clone(d)]);return tx;},
        update:(r,d)=>{ops.push(['update',r.path,clone(d)]);return tx;}
      };
      if(hook.fail){const e=new Error('Missing or insufficient permissions.');e.code='permission-denied';throw e;}
      await fn(tx);
      if(hook.beforeCommit){const h=hook.beforeCommit;hook.beforeCommit=null;h(store);}
      const stale=Object.keys(seen).some(p=>seen[p]!==JSON.stringify(store[p]===undefined?null:store[p]));
      if(stale)continue;
      ops.forEach(op=>{
        if(op[0]==='set')store[op[1]]=op[2];
        else{if(!store[op[1]])throw new Error('update of a missing document');store[op[1]]=Object.assign({},store[op[1]],op[2]);}
      });
      hook.commits++;hook.ops=hook.ops.concat(ops);return;
    }
    throw new Error('transaction kept conflicting');
  };
  // Auto-receive is ON by default now (Dec 2026); the older assertions describe the two-step flow, so they run with this device switched OFF unless a test says otherwise.
  const ls=o.autoDefault?{}:{'groovy-wrt-auto':'0'};
  const E=parcels._mkEnv({store,session:o.session||UMAIR,fail:o.fail,src:o.pdSrc,globals:Object.assign({
    runTransaction,doc:(db,...p)=>({path:p.join('/'),kind:'doc'}),logActivity:(a,d)=>{(E.acts=E.acts||[]).push([a,d]);},
    localStorage:{getItem:k=>ls[k]===undefined?null:ls[k],setItem:(k,v)=>{ls[k]=String(v);}}},o.globals||{})});
  E.hook=hook;E.store=store;E.ls=ls;
  vm.runInContext(o.wrtSrc||SRC,E.a.ctx,{filename:'warehouse-returns.js'});
  E.mount=async()=>{
    const d=E.a.ctx.document;const root=d.createElement('div');root.id='wrt-root';E.dom.main.appendChild(root);
    E.R('wrtMount()');await settle();
  };
  E.id=id=>E.dom.find(id);
  E.input=()=>E.dom.find('wrt-scan');
  E.scan=async text=>{const i=E.input();i.value=text;E.dom.dispatch(i,'keydown',{key:'Enter'});await settle();};
  E.rs=()=>E.R('_wrt.rs&&_wrt.rs.kind');
  E.btn=label=>E.dom.all(E.dom.main,n=>n.tagName==='BUTTON'&&n.textContent.indexOf(label)===0)[0];
  E.rows=()=>E.dom.byClass(E.dom.main,'wrt-row');
  E.text=()=>E.dom.main.textContent;
  E.writes=()=>hook.ops.map(x=>x[1]);
  return E;
}
const has=(E,p)=>!!E.store[p];

// skipSlow: the revert runs skip the three sections that sleep to model latency, unless the revert is about them (they would make 40 reverts take minutes)
async function checks(src,pdSrc,skipSlow){
  const o={};src=src||SRC;
  const sec=async(n,fn)=>{if(skipSlow&&/^fast-(trips|queue|items)$/.test(n))return;try{await fn();}catch(e){o['(section '+n+' threw) '+String(e&&e.message||e).slice(0,140)]=false;}};
  const env=async(x)=>{const E=mkEnv(Object.assign({wrtSrc:src,pdSrc},x||{}));return E;};

  // ── pure helpers and audience
  await sec('pure',async()=>{const E=await env();const r=c=>E.R(c);
    o['cn: trimmed, upper-cased, spaces removed; valid is 6-40 of A-Z 0-9 -']=r('wrtCnNorm(" 2055 0870 009039 ")')==='20550870009039'&&r('wrtCnValid("20550870009039")')===true&&r('wrtCnValid("AB-12")')===false&&r('wrtCnValid("a/b1234")')===false&&r('wrtCnValid("A".repeat(41))')===false;
    o['order refs: "#221596" and "221596" give the three refs a PostEx record can carry; a CN does not']=J(r('wrtOrderRefs("221596")'))===J(['#221596','#221596_1','#221596_2'])&&J(r('wrtOrderRefs("#5")'))===J(['#5','#5_1','#5_2'])&&r('wrtOrderRefs("20550870009039")')===null&&r('wrtOrderRefs("AB123456")')===null;
    for(const u of ['umair','afnan','ammar','mustafa'])o['audience: '+u+' can see the section']=r('wrtCanSee('+J(u)+')')===true;
    for(const u of ['arfat','raees','uzaib','sami','daniyal','abbas','claude','','constructor',null])o['audience: '+String(u)+' cannot']=r('wrtCanSee('+J(u)+')')===false;
    const b=r('wrtReceiptBuild({cn:"20550870009100",px:{orderRefNumber:"#6010",cityName:"LAHORE",status:"Return",cod:100},user:"umair",userName:"Umair",now:1789000000000,method:"scan",condition:"ok",denim:false,unmatched:false,statusMismatch:false,note:"x",rev:1})');
    o['receipt: exactly the WRT_FIELDS keys (rules create list), no nested array, who/when from the caller']=J(Object.keys(b).sort())===J(r('WRT_FIELDS').slice().sort())&&b.receivedBy==='umair'&&b.status==='received'&&b.rev===1&&b.snap.bucket==='returned';
    const b2=r('wrtReceiptBuild({cn:"20550870009100",px:null,user:"umair",now:1789000000000,method:"manual",unmatched:true,denim:true,note:"  a box  ",prior:[{receivedAt:1}],rev:2,orderRef:"#77"})');
    o['receipt: an unmatched record is never denim, trims its note, carries priorVoids when given']=b2.unmatched===true&&b2.denim===false&&b2.note==='a box'&&Array.isArray(b2.priorVoids)&&b2.rev===2&&b2.orderRef==='#77'&&b2.method==='manual';
    o['void patch: exactly WRT_VOID_KEYS, rev + 1']=J(Object.keys(r('wrtVoidPatch({rev:1},"why","umair","Umair",5)')).sort())===J(r('WRT_VOID_KEYS').slice().sort())&&r('wrtVoidPatch({rev:3},"why","umair","Umair",5).rev')===4;
    o['filters: awaiting search by CN / order / city, denim only; received by range and text']=(()=>{
      const rows=[{cn:'A1',order:'#1',city:'Lahore',status:'Return',denim:true},{cn:'B2',order:'#2',city:'Karachi',status:'Return',denim:false}];
      const a=r('wrtFilterAwaiting('+J(rows)+',{q:"kar"})'),d=r('wrtFilterAwaiting('+J(rows)+',{denimOnly:true})');
      const rr=[{trackingNumber:'X1',receivedDay:'2026-12-10',receivedByName:'Umair'},{trackingNumber:'X2',receivedDay:'2026-12-01',receivedByName:'Afnan'}];
      return a.length===1&&a[0].cn==='B2'&&d.length===1&&d[0].cn==='A1'&&r('wrtFilterReceived('+J(rr)+',{range:"today"},"2026-12-10")').length===1&&r('wrtFilterReceived('+J(rr)+',{range:"week"},"2026-12-10")').length===1&&r('wrtFilterReceived('+J(rr)+',{range:"all",q:"afn"},"2026-12-10")').length===1;})();
    o['received kind: a courier receipt counts, a denim-page receipt counts, a voided one does not']=r('wrtReceivedKind("a",{a:{status:"received"}},{})').kind==='courier'&&r('wrtReceivedKind("a",{},{a:{status:"received"}})').kind==='denim-page'&&r('wrtReceivedKind("a",{a:{status:"void"}},{a:{status:"void"}})')===null&&r('wrtReceivedKind("a",{},{})')===null;
  });

  // ── a non-audience account: nothing is shown, read or written
  await sec('forbidden',async()=>{for(const u of ['arfat','raees']){const E=await env({session:S(u)});
    o['forbidden: '+u+' gets a notice from the section, no read, no write']=E.R('wrtSectionHTML()').indexOf('warehouse manager')>-1&&Object.keys(E.log.reads).length===0&&E.log.writes===0;
    const sc=await E.R('wrtScan("20550870009039")');const sv=await E.R('wrtSave()');const vd=await E.R('wrtVoid("20550870009039","a reason")');await settle();
    o['forbidden: '+u+' cannot scan, save or void']=sc.code==='forbidden'&&sv.code==='forbidden'&&vd.code==='forbidden'&&Object.keys(E.log.reads).length===0&&E.hook.commits===0;}});

  // ── the awaiting list
  await sec('awaiting',async()=>{const E=await env();await E.mount();
    const aw=E.R('wrtAwaiting(_wrt.aw.rows,_wrt.cMap,_wrt.dMap)').map(r=>r.cn);
    o['awaiting: every returned parcel is listed (statusCategory returned), a delivered one is not']=E.R('_wrt.aw.state')==='ok'&&aw.indexOf(CN_DEN)>-1&&aw.indexOf(CN_MIX)>-1&&aw.indexOf(CN_ORD)>-1&&aw.indexOf(CN_OLD)>-1&&aw.indexOf(CN_DELIV)<0&&aw.length===9;
    o['awaiting: newest booked first']=E.R('_wrt.aw.rows[_wrt.aw.rows.length-1].cn')===CN_OLD;
    o['awaiting: a BOUNDED query (statusCategory == returned, ordered, limited) reads only the returned documents, never the collection']=E.log.queries.indexOf('postex_orders:statusCategory ==')>-1&&E.log.docs.postex_orders===9&&E.log.reads.postex_orders===1;
    o['awaiting: PostEx order text naming a Babar SKU is a denim hint (and only that)']=E.R('_wrt.aw.rows.filter(r=>r.denim).map(r=>r.cn).sort().join(",")')===[CN_DEN,CN_MIX,CN_SPLIT_DEN].sort().join(',');
    o['awaiting: the page shows a row per parcel with a Receive button and a Denim chip; tiles count them']=E.rows().length===9&&E.btn('Receive')&&E.dom.byClass(E.dom.main,'wrt-chip-denim').length===3&&/Awaiting\s*\(9\)/.test(E.text());
    o['awaiting: PostEx has no return date, and the page says "booked" is the booking day']=E.text().indexOf('PostEx gives no return date')>-1;
    {const before=E.log.reads.postex_orders;E.R('wrtMount()');await settle();const same=E.log.reads.postex_orders===before;
      E.R('_wrt.aw.at=Date.now()-6*60000');E.R('wrtMount()');await settle();
      o['revisit: within 5 minutes the lists are not re-read; after that they are']=same&&E.log.reads.postex_orders===before+1;}
  });
  await sec('awaiting-limit',async()=>{const St=fixture();for(let i=0;i<5;i++)St['postex_orders/2099000000'+String(i).padStart(4,'0')]={trackingNumber:'2099000000'+String(i).padStart(4,'0'),orderRefNumber:'#9'+i,status:'Return',statusCategory:'returned',transactionDate:'2026-12-0'+(i+1)+'T10:00:00.000+0500'};
    const E=await env({store:St,wrtSrc:src.replace('WRT_AWAIT_LIMIT=200','WRT_AWAIT_LIMIT=4')});await E.mount();
    o['awaiting: at the limit the list says it is the newest N and that scanning still works for older ones']=E.R('_wrt.aw.limited')===true&&E.R('_wrt.aw.rows.length')===4&&E.text().indexOf('Showing the newest 4')>-1&&E.text().indexOf('scan the CN')>-1;});
  await sec('awaiting-received',async()=>{const St=fixture();
    St['courier_returns/'+CN_OLD]={trackingNumber:CN_OLD,status:'received',receivedBy:'umair',receivedByName:'Umair',receivedAt:1789000000000,receivedDay:'2026-12-10',denim:false};
    St['project_denim_returns/'+CN_DEN]={trackingNumber:CN_DEN,status:'received',receivedBy:'afnan',receivedByName:'Afnan',receivedAt:1789000000000};
    St['courier_returns/'+CN_ORD]={trackingNumber:CN_ORD,status:'void',receivedBy:'umair'};
    const E=await env({store:St});await E.mount();const aw=E.R('wrtAwaiting(_wrt.aw.rows,_wrt.cMap,_wrt.dMap)').map(r=>r.cn);
    o['awaiting: a parcel received here, or on the Project Denim page, leaves the list; a VOIDED receipt stays on it']=aw.indexOf(CN_OLD)<0&&aw.indexOf(CN_DEN)<0&&aw.indexOf(CN_ORD)>-1&&aw.length===7;});
  await sec('awaiting-fail',async()=>{
    let E=await env({fail:{courier_returns:true}});await E.mount();
    o['unreadable receipts: a NAMED alert with Retry, no rows, tiles say unavailable, never an empty or "not received" list']=E.R('_wrt.aw.state')==='error'&&E.text().indexOf('courier_returns')>-1&&!!E.btn('Retry')&&E.rows().length===0&&E.dom.byClass(E.dom.main,'wrt-tile-n').slice(0,2).every(n=>n.textContent==='unavailable')&&E.text().indexOf('Every returned parcel in this list has been received')<0;
    E=await env({fail:{postex_orders:true}});await E.mount();
    o['unreadable PostEx: a named alert, no rows']=E.R('_wrt.aw.state')==='error'&&E.text().indexOf('postex_orders')>-1&&!!E.btn('Retry')&&E.rows().length===0;
    E=await env({fail:{project_denim_returns:true}});await E.mount();
    o['unreadable denim receipts: a named alert too (the list could be wrong without them)']=E.R('_wrt.aw.state')==='error'&&E.text().indexOf('project_denim_returns')>-1&&E.rows().length===0;
    E=await env({fail:{project_denim_products:true}});await E.mount();
    o['unreadable Project Denim registry: the list still shows, the failure is named, a scan then refuses']=E.R('_wrt.aw.state')==='ok'&&E.text().indexOf('Project Denim could not be checked')>-1;
    E=await env();const real=E.a.ctx.getDocs;E.a.ctx.getDocs=async q=>{if((q.q||[]).some(f=>f.orderBy)&&q.path==='postex_orders'){const e=new Error('The query requires an index. You can create it here: https://console.firebase.google.com/x');e.code='failed-precondition';throw e;}return real(q);};
    await E.mount();
    o['a missing index says so, offers ONE explicit big read, and scanning still works']=E.R('_wrt.aw.state')==='noindex'&&E.text().indexOf('index')>-1&&!!E.btn('Load all returned parcels')&&E.rows().length===0;
    E.dom.click(E.btn('Load all returned parcels'));await settle();
    o['the no-index read loads every returned parcel, newest first, and says so']=E.R('_wrt.aw.state')==='ok'&&E.R('_wrt.aw.all')===true&&E.R('_wrt.aw.rows.length')===9&&E.text().indexOf('without the index')>-1&&E.R('_wrt.aw.rows[0].booked>=_wrt.aw.rows[8].booked');
  });

  // ── scanning
  await sec('scan-basics',async()=>{const E=await env();await E.mount();
    const reads0=JSON.stringify(E.log.reads);
    await E.scan('');o['scan: an empty Enter is ignored (no card, no read, no write)']=E.rs()===null&&JSON.stringify(E.log.reads)===reads0&&E.hook.commits===0;
    await E.scan('ab');o['scan: not a CN or order number is refused with a clear banner']=E.rs()==='invalid'&&E.text().indexOf('Not a CN or order number')>-1&&E.hook.commits===0;
    await E.scan('99999999999999');o['scan: an unknown CN is "Not found on PostEx", with a Record anyway button']=E.rs()==='notfound'&&!!E.btn('Record anyway');
    E.dom.click(E.btn('Record anyway'));await settle();
    const r1=await E.R('wrtSave()');
    o['unmatched: a note is required (3+ characters)']=r1.code==='invalid'&&E.hook.commits===0&&E.text().indexOf('a note is required')>-1;
    const ta=E.id('wrt-note');ta.value='A box with a torn label';E.dom.dispatch(ta,'input');
    const r2=await E.R('wrtSave()');await settle();const d=E.store['courier_returns/99999999999999'];
    o['unmatched: recorded flagged, no lines, never denim, written to courier_returns only']=r2.ok===true&&d&&d.unmatched===true&&d.denim===false&&d.snap.bucket===''&&E.writes().every(p=>p.indexOf('courier_returns/')===0);
    await E.scan('99999999999999');
    o['unmatched: scanning it again says already received and writes nothing']=E.rs()==='already'&&E.hook.commits===1;
  });
  await sec('ordinary',async()=>{const E=await env();await E.mount();
    await E.scan(CN_ORD);
    o['ordinary: a returned tee is ready on the fast path (no per-line form), not denim']=E.rs()==='ready'&&E.R('_wrt.rs.denim')===false&&E.R('_wrt.rs.mmNeeded')===false&&E.dom.byClass(E.dom.main,'wrt-rline').length===0&&E.text().indexOf('Receive (Enter)')>-1&&E.hook.commits===0;
    // one Enter on the empty scan box confirms it
    E.dom.dispatch(E.input(),'keydown',{key:'Enter'});await settle();
    const d=E.store['courier_returns/'+CN_ORD];
    o['ordinary: Enter on the empty box receives it: ONE transaction, courier_returns + its event only, nothing else written']=E.hook.commits===1&&d&&d.status==='received'&&d.denim===false&&d.receivedBy==='umair'&&J(E.writes().sort())===J(['courier_returns/'+CN_ORD,'courier_returns/'+CN_ORD+'/events/'+E.writes().filter(p=>/events/.test(p))[0].split('/').pop()].sort());
    o['ordinary: the receipt snapshots what PostEx said and keeps the city and order ref']=d&&d.snap.status==='Return'&&d.snap.bucket==='returned'&&d.orderRef==='#6010'&&d.city==='LAHORE';
    o['ordinary: the activity row is a create-bucket verb']=(E.acts||[]).some(a=>a[0]==='Courier return recorded'&&a[1].indexOf(CN_ORD)===0);
    o['ordinary: a big success banner with the next step; the scan box is focused']=E.rs()==='saved'&&E.text().indexOf('Received '+CN_ORD)>-1&&E.text().indexOf('Scan the next box')>-1;
    await E.scan(CN_ORD);
    o['already: a second scan says who and when, and WRITES NOTHING']=E.rs()==='already'&&E.text().indexOf('Already received')>-1&&E.text().indexOf('by Umair')>-1&&E.hook.commits===1;
    // the awaiting list drops it, and the received list shows it
    o['the received parcel leaves the awaiting list at once and is on top of Received']=E.R('wrtAwaiting(_wrt.aw.rows,_wrt.cMap,_wrt.dMap).length')===8&&E.R('_wrt.rl.rows[0].trackingNumber')===CN_ORD;
  });
  await sec('order-number',async()=>{const E=await env();await E.mount();
    await E.scan('#6010');o['scan by order number: "#6010" finds the CN']=E.rs()==='ready'&&E.R('_wrt.rs.cn')===CN_ORD;
    E.R('wrtClear()');
    await E.scan('221596');o['scan by order number that LOOKS like a CN (6 digits): tries the CN first, then the order refs']=E.rs()==='ready'&&E.R('_wrt.rs.cn')===CN_6DIG;
    E.R('wrtClear()');
    // a split order: the order number matches two returned parcels
    await E.scan('6020');o['scan by order number held by two returned parcels: CHANGED ON PURPOSE (label scan) - both parcels are shown to pick from, nothing is guessed or written']=E.rs()==='choose'&&E.R('_wrt.rs.cands.length')===2&&E.text().indexOf('More than one parcel has this order number')>-1&&E.hook.commits===0;
  });
  await sec('auto',async()=>{const E=await env();await E.mount();
    E.id('wrt-auto').checked=true;E.dom.dispatch(E.id('wrt-auto'),'change');
    o['auto-receive: the choice is kept on this device']=E.ls['groovy-wrt-auto']==='1';
    await E.scan(CN_ORD);
    o['auto-receive: an ordinary returned parcel is received by the scan alone']=E.hook.commits===1&&!!E.store['courier_returns/'+CN_ORD]&&E.rs()==='saved';
    await E.scan(CN_DEN);
    o['auto-receive: a denim parcel is NEVER auto-received (it needs its per-line form)']=E.rs()==='ready'&&E.R('_wrt.rs.denim')===true&&E.hook.commits===1;
    E.R('wrtClear()'); // CHANGED ON PURPOSE (fast scan): a card that needs a decision (the denim form) is no longer replaced by the next scan, so it is dismissed first
    await E.scan(CN_DELIV);
    o['auto-receive: a parcel PostEx does not show as returned is NEVER auto-received']=E.rs()==='ready'&&E.R('_wrt.rs.mmNeeded')===true&&E.hook.commits===1;
  });
  await sec('mismatch',async()=>{const E=await env();await E.mount();
    await E.scan(CN_DELIV);
    o['mismatch: a delivered parcel warns "PostEx does not show this parcel as returned" and needs an explicit confirm']=E.rs()==='ready'&&E.text().indexOf('does not show this parcel as returned')>-1&&!!E.btn('Yes, the box is here');
    const r=await E.R('wrtSave()');o['mismatch: saving without the confirm writes nothing']=r.code==='confirm'&&E.hook.commits===0;
    E.dom.click(E.btn('Yes, the box is here'));await settle();const r2=await E.R('wrtSave()');await settle();
    const d=E.store['courier_returns/'+CN_DELIV];
    o['mismatch: after the confirm it is recorded flagged statusMismatch']=r2.ok===true&&d&&d.statusMismatch===true&&d.snap.bucket==='delivered';
  });
  await sec('denim',async()=>{const E=await env();await E.mount();
    await E.scan(CN_DEN);
    o['denim: the SAME scan finds the Babar line (matched by SKU) and shows the per-line form']=E.rs()==='ready'&&E.R('_wrt.rs.denim')===true&&E.R('_wrt.rs.parcel.items.length')===1&&E.R('_wrt.rs.parcel.items[0].qty')===2&&E.dom.byClass(E.dom.main,'wrt-rline').length===1&&E.text().indexOf('Project Denim (Babar)')>-1;
    o['denim: the Shopify lookups were bounded (1 order, its lines, the registry and its variants), never a collection scan']=E.log.docs.shopify_orders===1&&E.log.docs.shopify_line_items===1&&E.log.docs.shopify_products<=40;
    // quantity back more than sent is refused
    const q=E.id('wrt-q-0');q.value='5';E.dom.dispatch(q,'change');await settle();
    const bad=await E.R('wrtSave()');o['denim: more back than sent is refused and nothing is written']=bad.code==='invalid'&&E.hook.commits===0;
    const q2=E.id('wrt-q-0');q2.value='1';const btn0=E.dom.all(E.dom.main,n=>n.tagName==='BUTTON'&&n.textContent==='Receive')[0];E.dom.dispatch(q2,'change');await settle();
    o['denim: changing a quantity keeps the same Receive button on the page, so the press that follows is not lost']=!!btn0&&E.dom.all(E.dom.main,n=>n.tagName==='BUTTON'&&n.textContent==='Receive')[0]===btn0&&E.id('wrt-q-0')===q2;
    const c=E.id('wrt-c-0');c.value='damaged';E.dom.dispatch(c,'change');await settle();
    const ok=await E.R('wrtSave()');await settle();
    const cr=E.store['courier_returns/'+CN_DEN],dn=E.store['project_denim_returns/'+CN_DEN];
    o['denim: BOTH receipts are written in ONE transaction (courier receipt, its event, the Stage 3 receipt, its event)']=ok.ok===true&&E.hook.commits===1&&E.hook.ops.length===4&&E.writes().filter(p=>/^courier_returns\//.test(p)).length===2&&E.writes().filter(p=>/^project_denim_returns\//.test(p)).length===2;
    o['denim: the Stage 3 receipt has exactly the Stage 3 keys and the per-line detail (qty back, condition)']=!!dn&&J(Object.keys(dn).sort())===J(E.R('PDR_FIELDS').slice().sort())&&dn.lines.length===1&&dn.lines[0].qtyBack===1&&dn.lines[0].qtySent===2&&dn.lines[0].condition==='damaged'&&dn.partial===true&&dn.productIds.length===1;
    o['denim: the courier receipt says denim and damaged; both carry the same who and when']=cr.denim===true&&cr.condition==='damaged'&&cr.receivedBy===dn.receivedBy&&cr.receivedAt===dn.receivedAt;
    {const O=mkEnv({store:E.store,session:S('afnan'),wrtSrc:src,pdSrc});await O.R('pdLoadReturns()');await settle();const k=O.R('pdReceiptOf('+J(CN_DEN)+')').kind;
      o['denim: the Stage 3 board marker (an owner opens the Project Denim page) reads it as received, so that tab keeps working']=k==='received'&&O.R('_pdRet.map['+J(CN_DEN)+'].lines.length')===1;}
    o['denim: the banner says it was a Project Denim parcel recorded partly back']=E.text().indexOf('partly back')>-1;
    await E.scan(CN_DEN);o['denim: scanning it again says already received and writes nothing']=E.rs()==='already'&&E.hook.commits===1;
  });
  await sec('denim-mixed',async()=>{const E=await env();await E.mount();await E.scan(CN_MIX);
    o['mixed order: only the Babar lines (2 of 3) are in the form; the tee is not recorded as denim']=E.R('_wrt.rs.parcel.items.length')===2&&E.dom.byClass(E.dom.main,'wrt-rline').length===2&&E.text().indexOf('Only the Babar lines are counted back')>-1;
    const r=await E.R('wrtSave()');await settle();const dn=E.store['project_denim_returns/'+CN_MIX];
    o['mixed order: everything back, good: not partial, courier condition ok']=r.ok&&dn.lines.length===2&&dn.partial===false&&E.store['courier_returns/'+CN_MIX].condition==='ok';
  });
  await sec('denim-split',async()=>{const E=await env();await E.mount();
    await E.scan(CN_SPLIT_TEE);o['split order: the part carrying only the tee is NOT denim']=E.rs()==='ready'&&E.R('_wrt.rs.denim')===false&&E.R('_wrt.rs.why').indexOf('split order')>-1;
    E.R('wrtClear()');await E.scan(CN_SPLIT_DEN);o['split order: the part PostEx names the Babar SKU for IS denim']=E.rs()==='ready'&&E.R('_wrt.rs.denim')===true;
  });
  await sec('denim-noshop',async()=>{const E=await env();await E.mount();await E.scan(CN_NOSHOP);
    o['a returned parcel with no Shopify order is ordinary (nothing to count), not an error']=E.rs()==='ready'&&E.R('_wrt.rs.denim')===false;});
  await sec('denim-failclosed',async()=>{
    let E=await env({fail:{project_denim_products:true}});await E.mount();await E.scan(CN_DEN);
    o['fail closed: if Project Denim cannot be checked (registry unreadable) the scan refuses, naming it, and writes nothing']=E.rs()==='error'&&E.text().indexOf('Could not check whether this holds Project Denim')>-1&&E.hook.commits===0;
    E=await env({fail:{shopify_line_items:true}});await E.mount();await E.scan(CN_ORD);
    o['fail closed: if the order lines cannot be read the scan refuses, naming them, and writes nothing']=E.rs()==='error'&&E.text().indexOf('shopify_line_items')>-1&&E.hook.commits===0;
    E=await env({fail:{courier_returns:true}});await E.mount();await E.scan(CN_ORD);
    o['fail closed: if the receipt cannot be looked up the scan refuses (never records blindly)']=E.rs()==='error'&&E.hook.commits===0;
  });
  await sec('denim-page-only',async()=>{const St=fixture();St['project_denim_returns/'+CN_DEN]={trackingNumber:CN_DEN,status:'received',receivedBy:'afnan',receivedByName:'Afnan',receivedAt:1789000000000};
    const E=await env({store:St});await E.mount();await E.scan(CN_DEN);
    o['received on the Denim page: a scan says so and writes NOTHING (no second source of truth)']=E.rs()==='already'&&E.R('_wrt.rs.src')==='denim-page'&&E.text().indexOf('Project Denim page')>-1&&E.hook.commits===0;
    // a race: the Denim page receives it between the scan and the Save
    const E2=await env();await E2.mount();await E2.scan(CN_DEN);
    E2.hook.beforeCommit=St2=>{St2['project_denim_returns/'+CN_DEN]={trackingNumber:CN_DEN,status:'received',receivedBy:'afnan',receivedByName:'Afnan',receivedAt:1789000000001};};
    const r=await E2.R('wrtSave()');await settle();
    o['race: a denim receipt that appears inside the transaction is seen on the retry and nothing is overwritten']=r.ok===false&&r.code==='exists'&&E2.hook.runs===2&&!E2.store['courier_returns/'+CN_DEN]&&E2.store['project_denim_returns/'+CN_DEN].receivedBy==='afnan';
  });
  await sec('race',async()=>{const E=await env();await E.mount();await E.scan(CN_ORD);
    E.hook.beforeCommit=St=>{St['courier_returns/'+CN_ORD]={trackingNumber:CN_ORD,status:'received',receivedBy:'afnan',receivedByName:'Afnan',receivedAt:1789000000001,denim:false};};
    const r=await E.R('wrtSave()');await settle();
    o['race: another device received it between the scan and the Save: refused on the retry, the other receipt is untouched']=r.ok===false&&r.code==='exists'&&E.store['courier_returns/'+CN_ORD].receivedBy==='afnan'&&E.rs()==='already';
    const E2=await env();await E2.mount();await E2.scan(CN_ORD);
    const [a,b]=await Promise.all([E2.R('wrtSave()'),E2.R('wrtSave()')]);await settle();
    o['double press: two presses of Receive write once, and the second never even starts a transaction']=E2.hook.commits===1&&E2.hook.runs===1&&[a,b].filter(x=>x.ok).length===1&&[a,b].some(x=>x.code==='busy'||x.code==='exists');
  });
  await sec('offline',async()=>{const E=await env();await E.mount();await E.scan(CN_ORD);
    E.a.ctx.navigator.onLine=false;const r=await E.R('wrtSave()');
    o['offline: Receive is refused out loud, nothing is written']=r.code==='offline'&&E.hook.commits===0&&E.text().indexOf('No connection')>-1;
    const reads=JSON.stringify(E.log.reads);E.R('wrtClear()'); // CHANGED ON PURPOSE: the ready card above is dismissed first (a card waiting for a decision is not replaced by a scan)
    await E.scan(CN_DEN);
    o['offline: a scan is refused without reading anything']=E.rs()==='error'&&JSON.stringify(E.log.reads)===reads;
    E.a.ctx.navigator.onLine=true;E.R('wrtClear()');await E.scan(CN_ORD);await E.R('wrtSave()');await settle();
    E.a.ctx.navigator.onLine=false;const c0=E.hook.commits;const rv=await E.R('wrtVoid("'+CN_ORD+'","a reason")');
    o['offline: void is refused too, nothing changed']=rv.code==='offline'&&E.hook.commits===c0&&E.store['courier_returns/'+CN_ORD].status==='received';
  });
  await sec('failed-write',async()=>{const E=await env({failTx:true});await E.mount();await E.scan(CN_ORD);
    const r=await E.R('wrtSave()');o['a refused write is said (names the collection and the republish), nothing is shown as received']=r.code==='failed'&&E.text().indexOf('courier_returns')>-1&&E.text().indexOf('republish')>-1&&E.R('_wrt.rs.kind')==='ready'&&!E.R('_wrt.cMap["'+CN_ORD+'"]');});

  // ── void and receive again
  await sec('void',async()=>{const E=await env();await E.mount();
    await E.scan(CN_DEN);await E.R('wrtSave()');await settle();
    await E.scan(CN_ORD);await E.R('wrtSave()');await settle();
    E.R('_wrt.tab="recv"');E.R('_wrtPaint()');
    o['received list: both rows are there with who and when, a Denim chip on the denim one']=E.rows().length===2&&E.text().indexOf('by Umair')>-1&&E.dom.byClass(E.id('wrt-list'),'wrt-chip-denim').length===1; // CHANGED ON PURPOSE: counted inside the list (the Just received list also carries a chip)
    let r=await E.R('wrtVoid("'+CN_ORD+'","ab")');o['void: a reason of 3+ characters is required']=r.code==='reason'&&E.store['courier_returns/'+CN_ORD].status==='received';
    r=await E.R('wrtVoid("'+CN_ORD+'","scanned by mistake")');await settle();
    const v=E.store['courier_returns/'+CN_ORD];
    o['void: the document is kept, status void, reason and who recorded; one event appended']=r.ok&&v.status==='void'&&v.voidReason==='scanned by mistake'&&v.voidedBy==='umair'&&v.rev===2&&E.writes().filter(p=>p.indexOf('courier_returns/'+CN_ORD+'/events/')===0).length===2;
    o['void: an ordinary parcel voids only courier_returns (no denim document is touched)']=!E.store['project_denim_returns/'+CN_ORD]&&E.hook.ops.filter(x=>x[1].indexOf('project_denim_returns')===0&&x[1].indexOf(CN_ORD)>-1).length===0;
    r=await E.R('wrtVoid("'+CN_ORD+'","again")');o['void: voiding a voided receipt is refused, nothing changed']=r.code==='notreceived';
    o['void: the parcel is back on the awaiting list']=E.R('wrtAwaiting(_wrt.aw.rows,_wrt.cMap,_wrt.dMap).map(r=>r.cn).indexOf("'+CN_ORD+'")')>-1;
    // receive again keeps the old receipt
    await E.scan(CN_ORD);o['receive again: a voided parcel can be scanned and received again']=E.rs()==='ready'&&E.R('_wrt.rs.priorC.status')==='void'&&E.text().indexOf('An earlier receipt of this parcel was voided')>-1;
    await E.R('wrtSave()');await settle();const a=E.store['courier_returns/'+CN_ORD];
    o['receive again: rev + 1 and the voided receipt is kept in priorVoids (plain values)']=a.status==='received'&&a.rev===3&&a.priorVoids.length===1&&a.priorVoids[0].voidReason==='scanned by mistake'&&Object.keys(a.priorVoids[0]).every(k=>typeof a.priorVoids[0][k]!=='object');
    // a denim receipt: one void voids BOTH receipts in one commit
    const before=E.hook.commits;
    r=await E.R('wrtVoid("'+CN_DEN+'","wrong box")');await settle();
    o['void (denim): ONE transaction voids the courier receipt AND the Stage 3 receipt, with both events']=r.ok&&E.hook.commits===before+1&&E.store['courier_returns/'+CN_DEN].status==='void'&&E.store['project_denim_returns/'+CN_DEN].status==='void'&&E.store['project_denim_returns/'+CN_DEN].voidReason==='wrong box'&&E.hook.ops.slice(-4).length===4;
    await E.scan(CN_DEN);const rd=await E.R('wrtSave()');await settle();
    o['receive again (denim): both receipts are written again over their voids, each keeping its own priorVoids']=rd.ok&&E.store['courier_returns/'+CN_DEN].rev===3&&E.store['project_denim_returns/'+CN_DEN].rev===3&&E.store['project_denim_returns/'+CN_DEN].priorVoids.length===1&&E.store['courier_returns/'+CN_DEN].priorVoids.length===1;
  });
  await sec('denim-voided-on-page',async()=>{const E=await env();await E.mount();await E.scan(CN_DEN);await E.R('wrtSave()');await settle();
    E.store['project_denim_returns/'+CN_DEN]=Object.assign({},E.store['project_denim_returns/'+CN_DEN],{status:'void'});
    await E.R('wrtLoadReceived()');await settle();E.R('_wrt.tab="recv"');E.R('_wrt.rf="all"');E.R('_wrtPaint()');
    o['a denim receipt voided on the Denim page only: the Received row is flagged "Denim receipt voided"']=E.text().indexOf('Denim receipt voided')>-1;
    const r=await E.R('wrtVoid("'+CN_DEN+'","redo")');await settle();
    o['voiding it here voids what is still active (the courier receipt) and does not rewrite the already-void denim one']=r.ok&&E.store['courier_returns/'+CN_DEN].status==='void'&&r.denimPatch===null;
  });
  await sec('received-list',async()=>{const E=await env();await E.mount();await E.scan(CN_ORD);await E.R('wrtSave()');await settle();
    E.R('_wrt.tab="recv"');E.R('_wrt.rf="today"');E.R('_wrtPaint()');
    const todayRows=E.rows().length;E.R('_wrt.rq="zzz"');E.R('_wrtPaint()');
    o['received list: the range filter and the search narrow the rows; an empty range says so']=todayRows===1&&E.rows().length===0&&E.text().indexOf('Nothing received in this range yet')>-1;
    const E2=await env({fail:{courier_returns:true}});await E2.mount();E2.R('_wrt.tab="recv"');E2.R('_wrtPaint()');
    o['received list: an unreadable collection is a named alert with Retry, never an empty list']=E2.text().indexOf('The receipts could not be read')>-1&&!!E2.btn('Retry')&&E2.rows().length===0;
  });
  await sec('hostile',async()=>{const E=await env();await E.mount();
    const html=require('./ph-dom').toHtml(E.dom.main);
    o['hostile: a city / ref with markup shows as text, no element is created from it']=E.text().indexOf(HOSTILE)>-1&&html.indexOf('<img src=x')<0&&E.dom.all(E.dom.main,n=>n.tagName==='IMG').length===0;
    await E.scan(CN_HOST);
    o['hostile: the ready card shows it as text too']=E.text().indexOf(HOSTILE)>-1&&E.dom.all(E.dom.main,n=>n.tagName==='IMG').length===0;
    const St=fixture();St['courier_returns/'+CN_ORD]={trackingNumber:CN_ORD,status:'received',receivedBy:'umair',receivedByName:HOSTILE,receivedAt:1789000000000,receivedDay:'2026-12-10',denim:false,note:HOSTILE,orderRef:'#1',city:'x'};
    const E3=await env({store:St});await E3.mount();E3.R('_wrt.tab="recv"');E3.R('_wrt.rf="all"');E3.R('_wrtPaint()');
    o['hostile: a stored name and note in the Received list are text']=E3.text().indexOf(HOSTILE)>-1&&E3.dom.all(E3.dom.main,n=>n.tagName==='IMG').length===0;
  });

  // ── fast scanning (Dec 2026): preloaded registry, parallel reads, queued scans, items card, running list
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  // Latency is injected as a LOGICAL clock, not wall time (a busy CI machine made wall-clock limits flaky): every read, every transaction read and the
  // commit is one round trip, and a round trip that starts after another has finished is one level deeper. Reads started together (Promise.all)
  // share a level. n.depth is the number of SEQUENTIAL round trips so far, the same figure the old wall-clock check estimated as elapsed/L.
  const lat=(E,L)=>{const c=E.a.ctx,n={reads:0,tx:0,done:0,depth:0};const g=c.getDoc,gs=c.getDocs,rt=c.runTransaction;
    const trip=async()=>{const d=n.done+1;await sleep(L);n.done=Math.max(n.done,d);n.depth=Math.max(n.depth,d);};
    c.getDoc=async(...a)=>{n.reads++;await trip();return g(...a);};c.getDocs=async(...a)=>{n.reads++;await trip();return gs(...a);};
    c.runTransaction=async(db,fn)=>{n.tx++;const r=await rt(db,async tx=>fn({get:async x=>{await trip();return tx.get(x);},set:(...a)=>tx.set(...a),update:(...a)=>tx.update(...a)}));await trip();return r;};return n;};
  const until=async(f,max)=>{for(let i=0;i<(max||300);i++){if(f())return true;await sleep(4);}return false;};
  await sec('fast-pure',async()=>{const E=await env();const r=c=>E.R(c);
    o['clean: a label scan "#218139", "218139" + a carriage return, spaces and stray control characters all give the same code']=r('wrtScanClean("#218139")')==='218139'&&r('wrtScanClean("218139\\r\\n")')==='218139'&&r('wrtScanClean("\\u0002 2055 0870 009100 \\u0003")')==='20550870009100'&&r('wrtScanClean(null)')==='';
    const it=r('wrtItemsFromDetail("Classic Hoodie | Mocha Brown / XL (GH052-XL), Qty=1")');
    o['items from the PostEx order text: title, SKU and quantity, several items one after another']=it.length===1&&it[0].title==='Classic Hoodie | Mocha Brown / XL'&&it[0].sku==='GH052-XL'&&it[0].qty===1&&r('wrtItemsFromDetail("A (X-1), Qty=2, B | red (Y-2), Qty=1")').length===2&&r('wrtItemsFromDetail("no sku here")').length===0;
    o['log: the running list keeps the newest 10']=(()=>{for(let i=0;i<12;i++)E.R('_wrtLogAdd({state:"received",cn:"C'+i+'",at:1})');return E.R('_wrt.log.length')===10&&E.R('_wrt.log[0].cn')==='C11';})();
  });
  await sec('fast-label',async()=>{const E=await env();await E.mount();
    await E.scan('\u0002#6010\r');o['label scan: "#6010" with scanner characters resolves the parcel (from the loaded list, no PostEx read for the order)']=E.rs()==='ready'&&E.R('_wrt.rs.cn')===CN_ORD;
    E.R('wrtClear()');
    await E.scan(' 2055 0870 009100 ');o['label scan: the CN with spaces resolves too']=E.rs()==='ready'&&E.R('_wrt.rs.cn')===CN_ORD;
    E.R('wrtClear()');
    await E.scan('6020');
    o['order with two parcels: both are listed with their CN and items, and nothing is written']=E.rs()==='choose'&&E.text().indexOf(CN_SPLIT_TEE)>-1&&E.text().indexOf(CN_SPLIT_DEN)>-1&&E.text().indexOf('Effortless Tee')>-1&&E.hook.commits===0;
    E.dom.click(E.btn('This one'));await settle();
    o['order with two parcels: picking one carries on with that CN only']=E.rs()==='ready'&&['20550870009144','20550870009155'].indexOf(E.R('_wrt.rs.cn'))>-1;
  });
  await sec('fast-auto',async()=>{const E=await env({autoDefault:true});await E.mount();
    o['auto-receive is ON by default on a device that never chose']=E.R('_wrtAuto()')===true&&E.id('wrt-auto').checked===true;
    await E.scan(CN_ORD);
    o['auto default: an ordinary returned parcel is received by the scan alone (one transaction, then the big banner and the next scan box)']=E.hook.commits===1&&E.rs()==='saved'&&E.text().indexOf('Scan the next box')>-1;
    await E.scan(CN_DEN);o['auto default: denim is never auto-received']=E.rs()==='ready'&&E.R('_wrt.rs.denim')===true&&E.hook.commits===1;
    E.R('wrtClear()');await E.scan(CN_DELIV);o['auto default: a parcel PostEx does not show as returned is never auto-received']=E.rs()==='ready'&&E.R('_wrt.rs.mmNeeded')===true&&E.hook.commits===1;
    // Enter confirms the warning, a second Enter receives
    E.dom.dispatch(E.input(),'keydown',{key:'Enter'});await settle();
    o['mismatch by keyboard: the first Enter confirms "the box is here" (nothing written), the second receives it flagged']=E.R('_wrt.rs.mmOk')===true&&E.hook.commits===1&&E.text().indexOf('Receive (Enter)')>-1;
    E.dom.dispatch(E.input(),'keydown',{key:'Enter'});await settle();
    o['mismatch by keyboard: after the confirm Enter receives it, flagged statusMismatch']=E.hook.commits===2&&E.store['courier_returns/'+CN_DELIV]&&E.store['courier_returns/'+CN_DELIV].statusMismatch===true;
    await E.scan('99999999999999');o['auto default: an unknown CN is never auto-received (it needs a note)']=E.rs()==='notfound'&&E.hook.commits===2;
    E.R('wrtClear()');
    await E.scan(CN_ORD);o['auto default: an already received parcel writes nothing']=E.rs()==='already'&&E.hook.commits===2;
    // a voided earlier receipt: the person decides, no silent receive again
    await E.R('wrtVoid("'+CN_ORD+'","scanned by mistake")');await settle();const c=E.hook.commits;
    await E.scan(CN_ORD);o['auto default: a parcel whose earlier receipt was voided is NOT auto-received again']=E.rs()==='ready'&&E.hook.commits===c;
    const E2=await env({autoDefault:true});E2.ls['groovy-wrt-auto']='0';await E2.mount();await E2.scan(CN_ORD);
    o['auto default: a device switched OFF stays two-step']=E2.R('_wrtAuto()')===false&&E2.rs()==='ready'&&E2.hook.commits===0;
  });
  await sec('fast-trips',async()=>{
    const L=35,trips=async(n,fn)=>{n.done=0;n.depth=0;await fn();return n.depth;};
    const E=await env({autoDefault:true});await E.mount();const n=lat(E,L);
    const i=E.input();i.value=CN_ORD;
    const t=await trips(n,async()=>{E.dom.dispatch(i,'keydown',{key:'Enter'});await until(()=>E.rs()==='saved');});
    o['round trips: a listed ordinary parcel is received in 4 sequential round trips or fewer (was 7: PostEx, 2 receipts, order, lines, transaction read, commit)']=E.rs()==='saved'&&t<=4;
    o['round trips: it read ONLY the 2 receipts, the order and its lines (4 reads, PostEx not read: the list had it) and ran one transaction']=n.reads===4&&n.tx===1;
    const E2=await env({autoDefault:true});await E2.mount();const n2=lat(E2,L);E2.R('_wrt.aw.rows=[]');
    const i2=E2.input();i2.value=CN_ORD;
    const t2=await trips(n2,async()=>{E2.dom.dispatch(i2,'keydown',{key:'Enter'});await until(()=>E2.rs()==='saved');});
    o['round trips: a parcel NOT on the list needs 5 (PostEx and both receipts together, order, lines, transaction)']=E2.rs()==='saved'&&t2<=5;
    const E3=await env({autoDefault:true});await E3.mount();const n3=lat(E3,L);const i3=E3.input();i3.value=CN_DEN;
    const t3=await trips(n3,async()=>{E3.dom.dispatch(i3,'keydown',{key:'Enter'});await until(()=>E3.rs()==='ready');});
    o['round trips: a denim parcel is ready for its per-line form in 2 (was 5)']=E3.rs()==='ready'&&t3<=2;
    // the registry is preloaded when the tab opens: a scan never starts a registry read
    const E4=await env({autoDefault:true});await E4.mount();const before=E4.log.reads.project_denim_products;await E4.scan(CN_ORD);
    o['preload: the Denim registry was read when the tab opened and a scan does not read it again']=before===1&&E4.log.reads.project_denim_products===1&&E4.R('_wrt.den.state')==='ok';
    // the same order scanned again (a sibling CN, a second look) comes from the session cache
    const r0=E4.log.reads.shopify_line_items;await E4.R('wrtOrderLines({orderRefNumber:"#6010"})');
    o['preload: the order lines of a parcel already looked up are kept for the session (no second read)']=E4.log.reads.shopify_line_items===r0;
  });
  await sec('fast-nopatch',async()=>{const E=await env({autoDefault:true});await E.mount();
    const rows0=E.rows(),keep=rows0.filter(r=>r.getAttribute('data-cn')!==CN_ORD)[0];const pe=E.log.reads.postex_orders,cr=E.log.reads.courier_returns,sc=E.id('wrt-scan');
    E.id('wrt-list').children.filter=undefined; // a real browser's child list has no filter: the test page must not be kinder than the real one
    await E.scan(CN_ORD);
    o['after a receive nothing is re-read: the awaiting list and the received list are not queried again']=E.log.reads.postex_orders===pe&&E.hook.commits===1;
    o['after a receive only ITS row leaves the list (the other rows are the same elements, not rebuilt) and the tiles and tab count move']=E.rows().length===rows0.length-1&&E.rows().indexOf(keep)>-1&&/Awaiting\s*\(8\)/.test(E.text())&&E.rows().every(r=>r.getAttribute('data-cn')!==CN_ORD);
    o['the scan box is the same element after a receive: never rebuilt, so typing is never cut off']=E.input()===sc;
  });
  await sec('fast-focus',async()=>{const E=await env({autoDefault:true});await E.mount();const i=E.input();
    i.value=CN_ORD;E.dom.dispatch(i,'keydown',{key:'Enter'});
    o['scan box: emptied the moment Enter is pressed (the next code can be typed while this one is still being checked)']=i.value===''&&E.R('_wrt.scanText')==='';
    await settle();
    o['scan box: has focus after the scan and after the receive']=E.a.ctx.document.__active===i;
    E.dom.click(E.btn('Find'));o['scan box: an empty Find press does nothing and keeps focus']=E.a.ctx.document.__active===i;
  });
  await sec('fast-queue',async()=>{
    const E=await env({autoDefault:true});await E.mount();const n=lat(E,25);const i=E.input();
    const go=v=>{i.value=v;E.dom.dispatch(i,'keydown',{key:'Enter'});};
    const b0=E.log.reads.courier_returns;
    go(CN_ORD);go(CN_ORD);               // the same box twice at once
    go('#6001');                          // a denim parcel while the first is still being saved
    await until(()=>E.rs()==='ready'&&!!E.store['courier_returns/'+CN_ORD]);await sleep(60);
    o['two scans of one box at once write once']=E.hook.commits===1&&E.store['courier_returns/'+CN_ORD].status==='received'&&E.R('_wrt.log.length')===1&&E.log.reads.courier_returns-b0===2; // the second press of the same box starts no second lookup
    o['a scan made while the previous one is still in flight is not lost: the denim parcel is on screen for its decision, the first is saved']=E.rs()==='ready'&&E.R('_wrt.rs.denim')===true&&E.R('_wrt.log[0].cn')===CN_ORD;
    go(CN_6DIG);await until(()=>!!E.store['courier_returns/'+CN_6DIG]);await sleep(30);
    o['a card waiting for a decision stays on screen while the next ordinary box is received in the background']=E.rs()==='ready'&&E.R('_wrt.rs.cn')===CN_DEN&&E.hook.commits===2&&E.R('_wrt.log[0].cn')===CN_6DIG;
    go(CN_DELIV);await until(()=>E.R('_wrt.waiting.length')===1);
    o['a scan that needs a decision while another card is open waits its turn and is counted on screen']=E.R('_wrt.rs.cn')===CN_DEN&&E.text().indexOf('waiting for your decision')>-1&&E.hook.commits===2;
    E.R('wrtClear()');await settle();
    o['dismissing the open card brings the waiting one up']=E.rs()==='ready'&&E.R('_wrt.rs.cn')===CN_DELIV;
    o['the log says what was received, newest first, with its items']=E.R('_wrt.log.length')===2&&E.R('_wrt.log[0].summary').indexOf('Effortless Tee')>-1;
  });
  await sec('fast-items',async()=>{
    const St=fixture();St['shopify_line_items/6010-1']=Object.assign({},St['shopify_line_items/6010-1']||{},{});
    const E=await env({autoDefault:true,store:St});await E.mount();const n=lat(E,40);
    const i=E.input();i.value=CN_ORD;E.dom.dispatch(i,'keydown',{key:'Enter'});
    await until(()=>E.rs()==='loading'&&E.R('_wrt.rs.items&&_wrt.rs.items.length')>0,60);
    o['items at once: the card shows the PostEx order text items before the Shopify lines arrive']=E.R('_wrt.rs.itemsFromPx')===true&&E.text().indexOf('Effortless Tee')>-1&&E.text().indexOf('Shopify lines are still loading')>-1&&E.hook.commits===0;
    await until(()=>E.rs()==='saved');
    const t=E.text();
    o['saved card: order number, CN, city, PostEx status and the items (title, variant, SKU, quantity)']=t.indexOf('#6010')>-1&&t.indexOf(CN_ORD)>-1&&t.indexOf('LAHORE')>-1&&t.indexOf('Return')>-1&&t.indexOf('Effortless Tee')>-1&&t.indexOf('GST073-M')>-1&&t.indexOf('x 1')>-1&&E.R('_wrt.itemsFromPx')===undefined;
    o['the running list shows order, CN and the items summary']=E.dom.byClass(E.dom.main,'wrt-log-row').length===1&&E.dom.byClass(E.dom.main,'wrt-log-row')[0].textContent.indexOf('1 x Effortless Tee')>-1;
    const E2=await env();await E2.mount();await E2.scan(CN_MIX);
    o['a mixed order shows only the items PostEx lists for this CN and says so']=E2.text().indexOf('Only the items PostEx lists for this CN: 1 of the 3 lines')>-1&&E2.text().indexOf('GD017-28')>-1&&E2.text().indexOf('GST073-M')<0;
    const E3=await env();await E3.mount();await E3.scan(CN_SPLIT_TEE);
    o['a split order part shows only its own line']=E3.text().indexOf('GST073-M')>-1&&E3.text().indexOf('GD017-30')<0;
    const St4=fixture();St4['postex_orders/'+CN_ORD].orderDetail='';const E4=await env({store:St4});await E4.mount();await E4.scan(CN_ORD);
    o['no item text from PostEx: every line of the order is shown (items come from the Shopify lines)']=E4.text().indexOf('Effortless Tee')>-1&&E4.text().indexOf('GST073-M')>-1;
    const St5=fixture();Object.keys(St5).filter(k=>/^shopify_line_items\//.test(k)&&St5[k].order_id===6010).forEach(k=>{St5[k].product_title=HOSTILE;});
    St5['postex_orders/'+CN_ORD].orderDetail='';const E5=await env({store:St5});await E5.mount();await E5.scan(CN_ORD);
    o['hostile: an item title with markup is text, never an element']=E5.text().indexOf(HOSTILE)>-1&&E5.dom.all(E5.dom.main,n2=>n2.tagName==='IMG').length===0;
    const St6=fixture();delete St6['shopify_orders/6010'];const E6=await env({store:St6});await E6.mount();await E6.scan(CN_ORD);
    o['order not synced: the PostEx text items stay and the card says the Shopify order is missing']=E6.text().indexOf('Effortless Tee')>-1&&E6.rs()==='ready';
  });
  return o;
}

function sourceChecks(src,o){
  const body=src;
  const code=body.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'');
  o['source: no dialogs and no innerHTML / insertAdjacentHTML / outerHTML (text only)']=!/\b(?:alert|confirm|prompt)\s*\(|innerHTML|insertAdjacentHTML|outerHTML/.test(code);
  o['source: exactly two transactions (receive, void) and no other write API']=(code.match(/runTransaction\(/g)||[]).length===2&&!/\b(setDoc|updateDoc|addDoc|deleteDoc|writeBatch)\(/.test(code);
  o['source: every write path checks the audience first and refuses offline']=(['wrtSave','_wrtSaveRs','wrtVoid','wrtScan'].every(f=>{const i=code.search(new RegExp('(async )?function '+f+'\\('));return /wrtCanSee\(\)/.test(code.slice(i,i+300));})&&['_wrtRun','_wrtSaveRs','wrtVoid'].every(f=>{const i=code.search(new RegExp('(async )?function '+f+'\\('));return /_wrtOffline\(\)/.test(code.slice(i,i+1100));}));
  o['source: only one literal colour-free stylesheet scope and no literal colours in the JS']=!/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(code);
}

module.exports=async function(){
  const s=suite('warehouse-returns');
  const _ur=()=>{};process.on('unhandledRejection',_ur);
  const res=await checks(SRC);
  const so={};sourceChecks(SRC,so);
  Object.keys(res).forEach(k=>s.ok(k,res[k]===true));
  Object.keys(so).forEach(k=>s.ok(k,so[k]===true));
  s.section('rules, wiring, index');
  const rules=read('firestore.rules');
  const blk=(rules.match(/    \/\/ courier_returns\/\{trackingNumber\}[\s\S]*?    \/\/ END courier_returns\n/)||[''])[0];
  const list=re=>{const m=re.exec(blk);return m?m[1].split(',').map(x=>x.trim().replace(/'/g,'')).filter(Boolean):null;};
  const ctx=vm.createContext({});vm.runInContext(SRC.match(/const _WRT_USERS=[^\n]*\n(?:[^\n]*\n){0,3}?const WRT_FIELDS=[^\n]*\nconst WRT_VOID_KEYS=[^\n]*\nconst WRT_EVENT_FIELDS=[^\n]*\nconst WRT_EVENT_TYPES=[^\n]*\nconst WRT_CONDITIONS=[^\n]*\n/)[0]+';this.o={U:_WRT_USERS,F:WRT_FIELDS,V:WRT_VOID_KEYS,E:WRT_EVENT_FIELDS,T:WRT_EVENT_TYPES,C:WRT_CONDITIONS};',ctx);
  const same=(a,b)=>!!a&&!!b&&J(a.slice().sort())===J(b.slice().sort());
  s.ok('rules: the courier_returns block exists once',!!blk&&rules.split('match /courier_returns/{trackingNumber}').length===2);
  s.ok('rules: the create allow-list equals WRT_FIELDS',same(list(/allow create: if isWhReturns\(\)\s*&& request\.resource\.data\.keys\(\)\.hasOnly\(\[([^\]]*)\]\)/),ctx.o.F));
  s.ok('rules: the required (hasAll) list equals WRT_FIELDS',same(list(/d\.keys\(\)\.hasAll\(\[([^\]]*)\]\)\s*&& d\.trackingNumber/),ctx.o.F));
  s.ok('rules: the void update touches exactly WRT_VOID_KEYS',same(list(/affectedKeys\(\)\.hasOnly\(\[([^\]]*)\]\)/),ctx.o.V));
  s.ok('rules: Receive again allows WRT_FIELDS plus priorVoids only',same(list(/resource\.data\.status == 'void'\s*&& request\.resource\.data\.keys\(\)\.hasOnly\(\[([^\]]*)\]\)/),ctx.o.F.concat(['priorVoids'])));
  s.ok('rules: the event key lists (hasOnly and hasAll) equal WRT_EVENT_FIELDS',(m=>m.length===2&&m.every(x=>same(x,ctx.o.E)))((blk.match(/(?:hasOnly|hasAll)\(\['type'[^\]]*\]\)/g)||[]).map(x=>x.replace(/^[a-zA-Z]+\(\[/,'').replace(/\]\)$/,'').split(',').map(y=>y.trim().replace(/'/g,'')))));
  s.ok('rules: the event types equal WRT_EVENT_TYPES',(m=>!!m&&same(m[1].split(',').map(x=>x.trim().replace(/'/g,'')),ctx.o.T))(/data\.type in \[([^\]]*)\]/.exec(blk)));
  s.ok('rules: the conditions equal WRT_CONDITIONS',(m=>!!m&&same(m[1].split(',').map(x=>x.trim().replace(/'/g,'')),ctx.o.C))(/d\.condition in \[([^\]]*)\]/.exec(blk)));
  const wh=(/function isWhReturns\(\) \{ return signedIn\(\) && userEmail\(\) in \[([^\]]*)\]/.exec(rules)||[])[1];
  s.ok('rules: isWhReturns() is exactly _WRT_USERS by email (afnan, ammar, mustafa, umair)',!!wh&&same(wh.split(',').map(x=>x.trim().replace(/['@]|groovy\.op/g,'')),ctx.o.U));
  s.ok('rules: only isWhReturns() writes (create, update, event create); reads are the same people plus QA, never "any signed-in user"',/allow create: if isWhReturns\(\)/.test(blk)&&/allow update: if isWhReturns\(\)/.test(blk)&&(blk.match(/allow read: if isQaRead\(\) \|\| isWhReturns\(\);/g)||[]).length===2&&!/allow read: if[^;]*\bsignedIn\(\)\s*;/.test(blk));
  s.ok('rules: no delete anywhere, events are never updated',/allow delete: if false;/.test(blk)&&/allow update, delete: if false;/.test(blk)&&!/allow (write|delete): if (isWhReturns|true)/.test(blk));
  s.ok('rules: every stored "who" is bound to the caller and the time is near the server clock; the id is the CN pattern; an event belongs to an existing receipt',/phBy\(d\.receivedBy\)/.test(blk)&&/phBy\(request\.resource\.data\.voidedBy\)/.test(blk)&&/phBy\(request\.resource\.data\.by\)/.test(blk)&&/pdrAtOk\(d\.receivedAt\)/.test(blk)&&/\^\[A-Z0-9-\]\{6,40\}\$/.test(blk)&&/d\.trackingNumber == id/.test(blk)&&/existsAfter\(\/databases\/\$\(database\)\/documents\/courier_returns/.test(blk));
  s.ok('rules: a void is received -> void with rev + 1 and a reason; Receive again only over a void with priorVoids + 1',/resource\.data\.status == 'received' && request\.resource\.data\.status == 'void'/.test(blk)&&(blk.match(/rev == resource\.data\.rev \+ 1/g)||[]).length===2&&/priorVoids\.size\(\) == resource\.data\.get\('priorVoids', \[\]\)\.size\(\) \+ 1/.test(blk)&&/phReasonOk\(request\.resource\.data\.voidReason\)/.test(blk));
  const pdr=(rules.match(/    \/\/ project_denim_returns\/\{trackingNumber\}[\s\S]*?    \/\/ END project_denim_returns\n/)||[''])[0];
  s.ok('rules (denim): Umair may write the Stage 3 receipt ONLY through wrtDenimViaCourier (create, update, event create), which needs a courier receipt in the same commit that says denim',(pdr.match(/\(isProjectDenim\(\) \|\| wrtDenimViaCourier\(trackingNumber\)\)/g)||[]).length===3&&/function wrtDenimViaCourier\(id\)\s*\{\s*return isFulfil\(\)\s*&& existsAfter\(\/databases\/\$\(database\)\/documents\/courier_returns\/\$\(id\)\)\s*&& getAfter\(\/databases\/\$\(database\)\/documents\/courier_returns\/\$\(id\)\)\.data\.get\('denim', false\) == true;/.test(pdr));
  s.ok('rules (denim): Umair still cannot WRITE project_denim_products and the Denim page lists stay isProjectDenim()',!/isFulfil\(\)/.test((rules.match(/match \/project_denim_products\/\{pid\}[\s\S]*?\n    \}\n/)||[''])[0])&&/function isProjectDenim\(\) \{ return signedIn\(\) && userEmail\(\) in \['afnan@groovy\.op','ammar@groovy\.op','mustafa@groovy\.op'\] \|\| hasRole\('own,opm'\); \}/.test(rules));
  const idx=JSON.parse(read('firestore.indexes.json'));
  s.ok('index: postex_orders (statusCategory ASC, transactionDate DESC) is in firestore.indexes.json',idx.indexes.some(i=>i.collectionGroup==='postex_orders'&&i.queryScope==='COLLECTION'&&i.fields.length===2&&i.fields[0].fieldPath==='statusCategory'&&i.fields[0].order==='ASCENDING'&&i.fields[1].fieldPath==='transactionDate'&&i.fields[1].order==='DESCENDING'));
  s.ok('wiring: tag in index.html after project-denim.js, precached once, CACHE_VERSION past v366',/\/js\/project-denim\.js\?v=[^"]*"><\/script>\s*(<script src="\/js\/pdv2-[a-z]+\.js\?v=[^"]*"><\/script>\s*)*<script src="\/js\/warehouse-returns\.js\?v=[^"]*"><\/script>/.test(read('index.html'))&&(read('sw.js').match(/'\/js\/warehouse-returns\.js'/g)||[]).length===1&&parseInt((/CACHE_VERSION = 'v(\d+)'/.exec(read('sw.js'))||[])[1],10)>366);
  const ful=read('js/fulfillment.js'),sh=read('js/shared.js');
  s.ok('wiring: the fulfilment page has a Returns section behind typeof-guards, in the section bar, showFulfillTab, the nav marker and the switch',/_fulfillCanReturns\(\)\{return typeof wrtCanLook==='function'&&wrtCanLook\(\);\}/.test(ful)&&/tab==='returns'&&_fulfillCanReturns\(\)/.test(ful)&&/typeof wrtSectionHTML==='function'/.test(ful)&&/seg\('returns'/.test(ful)&&/'fulfillment-returns'/.test(ful)&&/sec==='returns'&&_fulfillCanReturns\(\)\?'returns'/.test(ful));
  s.ok('wiring: Umair\'s sidebar has Returns and his phone More sheet leads with it; the five-button phone bar is unchanged',/nav-fulfillment-returns/.test(sh)&&/label:'Returns',onClick:"window\.showFulfillTab\('returns'\)/.test(sh)&&/_mobNavBtn\('fulfillment-purchases','box','Purchases'[^\n]*\n\s*\+_mobNavBtn\('more'/.test(sh));
  const css=read('css/main.css'),cb=css.slice(css.indexOf('/* warehouse-returns START'),css.indexOf('/* warehouse-returns END */'));
  s.ok('css: the .wrt- rules are one block, tokens only, every selector .wrt-',cb.length>500&&!/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(cb)&&cb.split('\n').filter(l=>/^[.@a-z]/.test(l)&&!/^@media|^\/\*/.test(l)).every(l=>/^\.wrt/.test(l)));
  s.ok('monitor: the two activity verbs fall in Create and Delete (loaded from js/activity.js)',(()=>{try{const a=harness.loadApp({files:['js/activity.js'],session:{u:'afnan',name:'Afnan',role:'owner'}});return a.run('_monitorCategorize("Courier return recorded").key')==='create'&&a.run('_monitorCategorize("Courier return removed (voided)").key')==='delete';}catch(e){return false;}})());

  s.section('guard reverts (each must fail a named check)');
  const REV=[
    ['empty Enter not ignored',"    return{ok:false,code:'empty'};\n  }\n  _wrt.scanText='';","  }\n  _wrt.scanText='';",'scan: an empty Enter is ignored (no card, no read, no write)'],
    ['audience widened to arfat',"const _WRT_USERS=['afnan','ammar','mustafa','umair'];","const _WRT_USERS=['afnan','ammar','mustafa','umair','arfat'];",'audience: arfat cannot'],
    ['scan reads without the audience gate',"async function wrtScan(raw){\n  if(!wrtCanSee())return{ok:false,code:'forbidden'};","async function wrtScan(raw){\n",'forbidden: raees cannot scan, save or void'],
    ['awaiting list reads without the returned filter',"where('statusCategory','==','returned'),orderBy('transactionDate','desc'),limit(WRT_AWAIT_LIMIT)","where('statusCategory','>=',''),limit(WRT_AWAIT_LIMIT)",'awaiting: every returned parcel is listed (statusCategory returned), a delivered one is not'],
    ['awaiting list unbounded',"orderBy('transactionDate','desc'),limit(WRT_AWAIT_LIMIT)","orderBy('transactionDate','desc')",'awaiting: at the limit the list says it is the newest N and that scanning still works for older ones'],
    ['received parcels stay on the awaiting list',"function wrtAwaiting(rows,cMap,dMap){return(rows||[]).filter(r=>!wrtReceivedKind(r.cn,cMap,dMap));}","function wrtAwaiting(rows,cMap,dMap){return(rows||[]).slice();}",'awaiting: a parcel received here, or on the Project Denim page, leaves the list; a VOIDED receipt stays on it'],
    ['a Denim-page receipt does not count as received',"if(d&&d.status==='received')return{kind:'denim-page',doc:d};","",'awaiting: a parcel received here, or on the Project Denim page, leaves the list; a VOIDED receipt stays on it'],
    ['a failed receipts read shown as an empty ok list',"if(_wrt.rcState==='error')_wrt.aw={state:'error',rows:[],err:_wrt.rcErr,at:0,limited:false,all:!!all};\n    else _wrt.aw=","_wrt.aw=",'unreadable receipts: a NAMED alert with Retry, no rows, tiles say unavailable, never an empty or "not received" list'],
    ['a missing index treated as a plain error',"_wrtIsIndexErr(e)&&!all?","false&&!all?",'a missing index says so, offers ONE explicit big read, and scanning still works'],
    ['already received overwritten (no existing-receipt check in the scan)',"if(k){Object.assign(rs,{kind:'already',receipt:k.doc,src:k.kind});_wrtSettle(rs);return{ok:false,code:'already'};}","",'already: a second scan says who and when, and WRITES NOTHING'],
    ['the transaction overwrites an active receipt',"if(x.status!=='void'){const e=new Error('exists');e.code='wrt-exists';e.receipt=x;throw e;}","",'race: another device received it between the scan and the Save: refused on the retry, the other receipt is untouched'],
    ['the transaction ignores a denim-page receipt',"if(y.status!=='void'){const e=new Error('exists-denim');e.code='wrt-exists-denim';e.receipt=y;throw e;}","",'race: a denim receipt that appears inside the transaction is seen on the retry and nothing is overwritten'],
    ['the busy guard removed',"if(_wrt.busy[cn])return{ok:false,code:'busy'};\n  if(rs.busy&&rs.saving)return{ok:false,code:'busy'};","",'double press: two presses of Receive write once, and the second never even starts a transaction'],
    ['a denim parcel is written without its Stage 3 receipt',"if(denim){\n        const dd=","if(false){\n        const dd=",'denim: BOTH receipts are written in ONE transaction (courier receipt, its event, the Stage 3 receipt, its event)'],
    ['denim parcels auto-received',"if(_wrtAuto()&&!rs.denim&&!rs.mmNeeded&&!rs.priorC&&!rs.priorD)","if(_wrtAuto()&&!rs.mmNeeded&&!rs.priorC&&!rs.priorD)",'auto-receive: a denim parcel is NEVER auto-received (it needs its per-line form)'],
    ['mismatch needs no confirm',"if(mismatch&&!rs.mmOk)return stop(","if(false)return stop(",'mismatch: saving without the confirm writes nothing'],
    ['an unmatched receipt needs no note',"if(o.unmatched&&note.length<3)","if(false)",'unmatched: a note is required (3+ characters)'],
    ['a failed Project Denim check records anyway',"if(!denOk){Object.assign(rs,{kind:'error',err:'Could not check","if(false){Object.assign(rs,{kind:'error',err:'Could not check",'fail closed: if Project Denim cannot be checked (registry unreadable) the scan refuses, naming it, and writes nothing'],
    ['a split order\'s other part treated as denim',"if(detail&&!matched.some(","if(false&&!matched.some(",'split order: the part carrying only the tee is NOT denim'],
    ['the denim lines of a mixed order not limited to Babar',"if(m)matched.push(Object.assign({},l,m));","matched.push(Object.assign({},l,m||{pid:'x',how:'x'}));",'mixed order: only the Babar lines (2 of 3) are in the form; the tee is not recorded as denim'],
    ['void without a reason',"if(reason.length<3){say('err'","if(false){say('err'",'void: a reason of 3+ characters is required'],
    ['void leaves the denim receipt active',"if(ds&&ds.exists()&&(ds.data()||{}).status==='received'){","if(false){",'void (denim): ONE transaction voids the courier receipt AND the Stage 3 receipt, with both events'],
    ['void of a voided receipt allowed',"if(!cs.exists()||(cs.data()||{}).status!=='received'){","if(!cs.exists()){",'void: voiding a voided receipt is refused, nothing changed'],
    ['receive again loses the old receipt',"prior=(Array.isArray(x.priorVoids)?x.priorVoids:[]).concat([wrtPriorEntry(x)]);rev=","prior=[];rev=",'receive again: rev + 1 and the voided receipt is kept in priorVoids (plain values)'],
    ['offline save allowed',"if(_wrtOffline())return stop('No connection. Receiving","if(false)return stop('No connection. Receiving",'offline: Receive is refused out loud, nothing is written'],
    ['offline scan allowed',"if(_wrtOffline())return hard(","if(false)return hard(",'offline: a scan is refused without reading anything'],
    ['revisit always re-reads',"const stale=_wrt.aw.state==='ok'&&Date.now()-(_wrt.aw.at||0)>WRT_STALE_MS;","const stale=_wrt.aw.state==='ok';",'revisit: within 5 minutes the lists are not re-read; after that they are'],
    ['a refused write shown as saved',"return stop('Not saved. '+_wrtErrText(WRT_COLLECTION,e),'failed');","_wrt.cMap[cn]={status:'received'};_wrt.rs={kind:'saved',cn};_wrtPaint();return{ok:false,code:'failed'};",'a refused write is said (names the collection and the republish), nothing is shown as received'],
    ["scan box rebuilt by every repaint","if(z&&z.host===host&&z.scan.parentNode===host)return z;","if(false)return z;","the scan box is the same element after a receive: never rebuilt, so typing is never cut off"],
    ["the awaiting list is re-read after a receive","function _wrtAfterReceive(cn){\n  _wrtPaintCard();","function _wrtAfterReceive(cn){\n  wrtLoadAwaiting(_wrt.aw.all);_wrtPaintCard();","after a receive nothing is re-read: the awaiting list and the received list are not queried again"],
    ["the order lines start only after PostEx and the receipts","wrtOrderLines(px);} // listed","} // listed","round trips: a listed ordinary parcel is received in 4 sequential round trips or fewer (was 7: PostEx, 2 receipts, order, lines, transaction read, commit)"],
    ["the Denim registry is not preloaded","const denP=_wrtHavePd()&&(force||_wrt.den.state==='idle')?wrtLoadDenim():null;","const denP=null;","preload: the Denim registry was read when the tab opened and a scan does not read it again"],
    ["the order lines are not kept","if(h&&Date.now()-h.at<WRT_ORDER_TTL)return h.p;","","preload: the order lines of a parcel already looked up are kept for the session (no second read)"],
    ["a waiting card is replaced by the next scan","function _wrtSticky(rs){return!!rs&&(rs.kind==='ready'||","function _wrtSticky(rs){return!!rs&&(false&&rs.kind==='ready'||","a card waiting for a decision stays on screen while the next ordinary box is received in the background"],
    ["the same box twice is not caught","if(_wrt.inflight[cn]||onScreen){","if(false){","two scans of one box at once write once"],
    ["auto-receive off by default","return!(typeof localStorage!=='undefined'&&localStorage.getItem(WRT_AUTO_KEY)==='0');","return typeof localStorage!=='undefined'&&localStorage.getItem(WRT_AUTO_KEY)==='1';","auto-receive is ON by default on a device that never chose"],
    ["a voided earlier receipt is auto-received again","if(_wrtAuto()&&!rs.denim&&!rs.mmNeeded&&!rs.priorC&&!rs.priorD)","if(_wrtAuto()&&!rs.denim&&!rs.mmNeeded)","auto default: a parcel whose earlier receipt was voided is NOT auto-received again"],
    ["Enter does not confirm the mismatch","if(rs.mmNeeded&&!rs.mmOk){wrtConfirmMismatch();return{ok:false,code:'confirmed'};}","","mismatch by keyboard: the first Enter confirms \"the box is here\" (nothing written), the second receives it flagged"],
    ["items not shown from the PostEx text","if(pxItems.length){rs.items=pxItems;","if(false){rs.items=pxItems;","items at once: the card shows the PostEx order text items before the Shopify lines arrive"],
    ["an order with two parcels is guessed","if(cns.size>1){","if(false){","order with two parcels: both are listed with their CN and items, and nothing is written"],
    ["label characters not stripped","const input=wrtScanClean(raw);","const input=String(raw==null?'':raw).trim();","label scan: \"#6010\" with scanner characters resolves the parcel (from the loaded list, no PostEx read for the order)"],
    ["a mixed order shows every line","if(mine.length)return{items:strip(mine)","if(false)return{items:strip(mine)","a mixed order shows only the items PostEx lists for this CN and says so"],
    ["the scan box is not emptied on Enter","const go=()=>{const v=i.value;i.value='';","const go=()=>{const v=i.value;","scan box: emptied the moment Enter is pressed (the next code can be typed while this one is still being checked)"],
    ["the running list is not capped","if(_wrt.log.length>WRT_LOG_MAX)_wrt.log.length=WRT_LOG_MAX;","","log: the running list keeps the newest 10"],
    ["the receive assumes the page's child list is an array","Array.from(list.children).filter(","list.children.filter(","after a receive only ITS row leaves the list (the other rows are the same elements, not rebuilt) and the tiles and tab count move"],
    ["a quantity change redraws the card","q.addEventListener('change',()=>tidy('qty',q.value));","q.addEventListener('change',()=>{tidy('qty',q.value);_wrtPaintResult();});","denim: changing a quantity keeps the same Receive button on the page, so the press that follows is not lost"],
    ["the whole list is rebuilt after a receive","if(!list){_wrtPaintPane();return;}","_wrtPaintPane();return;","after a receive only ITS row leaves the list (the other rows are the same elements, not rebuilt) and the tiles and tab count move"]
  ];
  for(const [label,from,to,expect] of REV){
    if(SRC.indexOf(from)<0){s.ok('revert target exists: '+label,false);continue;}
    let r;try{r=await checks(SRC.replace(from,to),undefined,!/round trips|preload|two scans|a card waiting|items at once|mixed order shows|split order part/.test(expect));}catch(e){r={'(suite threw)':false};}
    const failed=Object.keys(r).filter(k=>r[k]!==true);
    s.ok('revert "'+label+'" fails "'+expect+'"',failed.indexOf(expect)>-1,'failed: '+failed.slice(0,3).join(' | '));
  }
  // the rules-side reverts: each text break must fail its named check (done on a copy of the text)
  const RR=[
    ['delete opened',"allow delete: if false;\n      // The append-only audit trail, written in the same transaction as the receipt it describes.\n      match /events/{ev} {\n        allow read: if isQaRead() || isWhReturns();","allow delete: if isWhReturns();\n      // The append-only audit trail, written in the same transaction as the receipt it describes.\n      match /events/{ev} {\n        allow read: if isQaRead() || isWhReturns();",/allow delete: if false;/],
    ['read widened to every signed-in user',"allow read: if isQaRead() || isWhReturns();\n      allow create: if isWhReturns()","allow read: if isQaRead() || signedIn();\n      allow create: if isWhReturns()",/allow read: if isQaRead\(\) \|\| isWhReturns\(\);/],
    ['Umair denim path without the courier receipt',"        && existsAfter(/databases/$(database)/documents/courier_returns/$(id))\n","",/existsAfter\(\/databases\/\$\(database\)\/documents\/courier_returns\/\$\(id\)\)/]
  ];
  for(const [label,from,to,re] of RR){
    if(rules.indexOf(from)<0){s.ok('rules revert target exists: '+label,false);continue;}
    const broken=rules.replace(from,to);const bb=(broken.match(/    \/\/ courier_returns\/\{trackingNumber\}[\s\S]*?    \/\/ END courier_returns\n/)||[''])[0]+(broken.match(/    \/\/ project_denim_returns\/\{trackingNumber\}[\s\S]*?    \/\/ END project_denim_returns\n/)||[''])[0];
    s.ok('rules revert "'+label+'" is detectable by the rules checks',label.indexOf('delete')===0?!(/allow delete: if false;/.test((broken.match(/    \/\/ courier_returns\/\{trackingNumber\}[\s\S]*?    \/\/ END courier_returns\n/)||[''])[0])&&/allow update, delete: if false;/.test(bb)&&!/allow (write|delete): if (isWhReturns|true)/.test(bb)):!re.test(bb)||label.indexOf('read')===0&&(bb.match(/allow read: if isQaRead\(\) \|\| isWhReturns\(\);/g)||[]).length!==2);
  }
  process.removeListener('unhandledRejection',_ur);
  return s;
};
module.exports._mkEnv=mkEnv;module.exports._fixture=fixture;module.exports._CN={CN_DEN,CN_MIX,CN_ORD,CN_NOSHOP,CN_DELIV,CN_OLD,CN_SPLIT_TEE,CN_SPLIT_DEN,CN_6DIG,CN_HOST};
