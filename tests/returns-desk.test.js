/* js/returns-desk.js: the screen "Returns by scan" and its saves, with the app's own js files over tests/warehouse-returns.test.js's in-memory Firestore (optimistic transactions) and
   tests/ph-dom.js. The switch is turned on here only. Made-up orders. The rules and the sums: tests/rtd-core.test.js; the database rules: tests/rules-emulator-rtd.js, by hand.
   Logic only: no layout, no real scanner, no real Firestore. */
'use strict';
const fs=require('fs'),path=require('path'),{suite,ROOT}=require('./harness'),W=require('./warehouse-returns.test.js'),domkit=require('./ph-dom');
const J=JSON.stringify,read=f=>fs.readFileSync(path.join(ROOT,f),'utf8'),DESK=read('js/returns-desk.js'),ON=DESK.replace('const RTD_ON=false;','const RTD_ON=true;');
const C=W._CN,BR='BRG1234567',EXN='20550870009301',VOID='20550870009302',TWO='20550870009303',DAY=864e5,NOW=Date.now(),day=n=>new Date(NOW-n*DAY+5*36e5).toISOString().slice(0,10);
const wait=async n=>{for(let i=0;i<(n||25);i++)await new Promise(r=>setTimeout(r,0));};
const WHO={umair:'fulfillment',afnan:'owner',mustafa:'manager',faizan:'qc',claude:'qa'};
function docs(){
  const S=W._fixture(),line=(o,i,x)=>{S['shopify_line_items/'+o+'_'+i]=Object.assign({order_id:o,line_item_id:i,product_title:'',sku:'',color:'',product_type:'Tee',quantity:1,price:1,cancelled_at:null,refunded_quantity:0},x);};
  const order=(o,x)=>{S['shopify_orders/'+o]=Object.assign({order_number:o,created_at:'2026-12-20T10:00:00+05:00',cancelled_at:null,line_item_count:1,total_price:1},x);};
  const px=(cn,ref,x)=>{S['postex_orders/'+cn]=Object.assign({trackingNumber:cn,orderRefNumber:ref,status:'Return',statusCategory:'returned',cityName:'LAHORE',customerName:'Secret Person',transactionDate:day(0)+'T10:00:00.000+0500',cod:777},x);};
  S['postex_orders/'+C.CN_DEN].orderDetail='Raw Black (GD017-30), Qty=2, Effortless Tee (GST073-M), Qty=1';line(6001,2,{sku:'GST073-M',product_title:'Effortless Tee',color:'M'});   // the order with the Babar jeans also has a tee
  line(7001,1,{sku:'GH043-M',product_title:'Hoodie <img src=x onerror=alert(1)>',color:'M',quantity:2});line(7001,2,{sku:'GST073-L',product_title:'Effortless Tee',color:'L'});order(7001,{name:'EX7001',exchange_of:'#6010',tags:['exchange_order']});px(EXN,'EX7001',{statusHistory:[{status:'Return',category:'returned',at:NOW-20*DAY}]});
  line(7002,1,{sku:'GH043-L',product_title:'Hoodie',color:'L',quantity:2,current_quantity:0,currentQuantity:0,cancelled_at:'2026-12-22T10:00:00Z',refunded_quantity:2});order(7002,{name:'#7002',cancelled_at:'2026-12-22T10:00:00Z'});px(VOID,'#7002',{});
  line(7003,1,{sku:'GH043-S',product_title:'Hoodie',color:'S',quantity:2});line(7003,2,{sku:'GST073-S',product_title:'Effortless Tee',color:'S'});order(7003,{name:'#7003'});px(TWO,'#7003',{statusHistory:[{status:'Return',category:'returned',at:NOW-3*DAY}]});
  line(7004,1,{sku:'GST073-M',product_title:'Effortless Tee',color:'M'});order(7004,{name:'#7004'});S['bridge_parcels/7004']={orderNumber:'7004',trackingNumber:BR,stage:'returned',rawStatus:'Returned Confirmed',mode:'live',lastSyncAt:NOW-2*DAY,customerName:'Secret Person'};
  return S;
}
async function boot(o){
  o=o||{};const u=o.u||'umair',E=W._mkEnv({autoDefault:true,store:o.store||docs(),session:{u,name:u[0].toUpperCase()+u.slice(1),role:WHO[u]||'manager',qa:u==='claude'},fail:o.fail,globals:o.globals});
  if(o.ls)Object.assign(E.ls,o.ls);
  if(o.keep){E.a.ctx.localStorage=o.keep;}
  const d=E.a.ctx.document,mk=d.createElement;d.scrollingElement={scrollTop:0};d.querySelector=()=>null;
  d.createElement=t=>{const n=mk(t);n.insertBefore=(x,y)=>{n.appendChild(x);if(y){n.children.pop();n.children.splice(n.children.indexOf(y),0,x);}return x;};n.scrollIntoView=()=>{};return n;};
  E.R('location={hash:"",search:""};history={state:null,pushState(s){this.state=s;},back(){this.state=null;}};matchMedia=()=>({matches:false});performance={now:()=>Date.now()};addEventListener=()=>{};if(typeof window!=="undefined")window.addEventListener=()=>{};');
  E.R('__B={"8900000000017":[{it:{code:"GST073",name:"Effortless Tee"},z:"M"}],"8900000000024":[{it:{code:"GH043",name:"Hoodie"},z:"S"},{it:{code:"GST073",name:"Effortless Tee"},z:"S"},{it:{code:"GX001",name:"Cap"},z:"One size"}],"8900000000031":[{it:{code:"GX009",name:"Strange tee"},z:"L"}]};plibBars=()=>({bars:__B,byCode:new Map([["GX009",{name:"Strange tee"}]])});plibBarsLoad=async()=>{};');
  ['js/scan-box.js','js/parcel-stage.js','js/order-lookup.js','js/rtd-core.js'].forEach(f=>E.R(read(f).replace("RTD_FROM='2027-01-01'","RTD_FROM='"+day(30)+"'").replace("RTD_BACK_FROM='2026-12-10'","RTD_BACK_FROM='"+day(60)+"'")));E.R(o.desk||ON);
  E.R('qaCanLook=()=>session.u==="claude";qcdCan=a=>a==="disposition-record"&&["afnan","ammar","mustafa","faizan"].includes(session.u);');
  const host=d.createElement('div');host.id='host';E.dom.main.appendChild(host);E.a.ctx.__h=host;
  Object.assign(E,{host,t:()=>host.textContent,chk:cn=>E.store['return_checks/'+cn],
    btn:(t,i)=>E.dom.all(host,n=>n.tagName==='BUTTON'&&n.textContent.indexOf(t)>=0)[i||0],
    press:async(t,i)=>{const b=E.btn(t,i);if(!b)throw new Error('no button "'+t+'" in: '+E.t().slice(0,400));if(b.disabled)throw new Error('button off: '+t);E.dom.click(b);await wait();},
    tap:async id=>{const b=E.dom.find(id);if(!b)throw new Error('no #'+id+' in: '+E.t().slice(0,400));E.dom.click(b);await wait();},
    see:async c=>{E.a.ctx.__c=c;E.n=(E.n||1e6)+1000;await E.R('rtdTake(__c,'+E.n+')');await wait();},
    type:(id,v)=>{const i=E.dom.find(id);i.value=v;i.oninput();},tab:async t=>{await E.tap('rtd-t-'+t);}});
  if(o.qc)E.R('rtdQcMount(__h)');else E.R('rtdRender(__h)');await wait();return E;
}
async function checks(desk){
  const o={},R=(n,v)=>{o[n]=v===true;},sec=async(n,f)=>{try{await f();}catch(e){o['('+n+' threw) '+String(e&&e.message||e).slice(0,300)]=false;}},B=x=>boot(Object.assign({desk},x));
  await sec('one piece',async()=>{
    const E=await B();R('it opens with the scan box and six lists; the barcode list and the parcels on the way are not read',/Scan the label of the box/.test(E.t())&&!!E.dom.find('rtd-scan')&&!E.log.reads.postex_orders&&!E.log.reads.bridge_parcels);
    await E.see(C.CN_ORD);const rc=E.store['courier_returns/'+C.CN_ORD];
    R('a scanned box is received at once, with today\'s receipt',!!rc&&rc.status==='received'&&rc.receivedBy==='umair'&&J(Object.keys(rc).sort())===J(E.R('WRT_FIELDS').slice().sort()));
    R('and its pieces are asked, all empty',/0 of 1 marked/.test(E.t())&&/GST073-M/.test(E.t())&&!E.chk(C.CN_ORD));
    await E.tap('rtd-save');R('nothing marked: not saved, and it says so',/Mark each piece/.test(E.t())&&!E.chk(C.CN_ORD));
    await E.see('8900000000017');R('a scanned piece counts as good',/1 of 1 marked/.test(E.t()));
    await E.tap('rtd-save');const c=E.chk(C.CN_ORD);
    R('saved: one document with the agreed fields',!!c&&c.status==='checked'&&c.lines[0].good===1&&J(Object.keys(c).sort())===J(E.R('RTD_FIELDS').slice().sort())&&/Saved\./.test(E.t())&&/all checked/.test(E.t()));
    R('no customer, no money in it',!/Secret|777|LAHORE|cod|price/i.test(J(c)));
    await E.see(C.CN_ORD);R('scanned again: it says who checked it, and nothing is written',/is checked already, by Umair/.test(E.t())&&E.chk(C.CN_ORD).rev===1);
    await E.press('Back to the list');await E.tab('tu');R('the good piece is on the list For TU',/Add: 1 piece/.test(E.t())&&/GST073-M/.test(E.t()));
  });
  await sec('pieces',async()=>{
    const E=await B();await E.see(TWO);R('several pieces: one row per article and size',/0 of 3 marked/.test(E.t()));
    await E.see('GH043-S');await E.see('GH043-S');R('a label can be typed or scanned',/2 of 3 marked/.test(E.t()));
    await E.see('GH043-S');R('one too many is asked, not counted',/Is there really one more/.test(E.t())&&/2 of 3 marked/.test(E.t()));
    await E.tap('rtd-save');R('and Save waits for the answer',/First answer/.test(E.t()));await E.press('No, the same piece');
    await E.see('8900000000031');R('a piece that is not in the order is shown loudly',/2 of 3 marked, 1 not in the order/.test(E.t())&&/GX009-L is NOT in this order/.test(E.t())&&/Not in this order/.test(E.t()));
    await E.press('Remove',0);R('and can be removed',!/GX009-L/.test(E.R('JSON.stringify(_rtd.box.d.lines)')));
    await E.see('9999999999999');R('an unknown barcode is not counted, and says so',/is not known/.test(E.t())&&/2 of 3 marked/.test(E.t()));
    await E.tap('rtd-m-bad-0');R('damaged needs a reason',/What is wrong/.test(E.t()));await E.tap('rtd-m-miss-1');await E.tap('rtd-save');R('damaged needs a reason',o['damaged needs a reason']&&!E.chk(TWO));
    await E.press('Tear');const F=await B({store:E.store,ls:E.ls});await F.press('Go on');R('a reload keeps what was marked',/3 of 3 marked/.test(F.t())&&F.R('_rtd.box.d.lines[0].why')==='Tear');
    await F.tap('rtd-save');const l=F.chk(TWO).lines;R('good, damaged with its reason, and missing are saved as marked',l[0].good===1&&l[0].bad===1&&l[0].why==='Tear'&&l[1].miss===1&&F.chk(TWO).qcDue===true);
    await F.see(C.CN_ORD);await F.see('GST073-M');await F.see(VOID);R('the next box before saving: said, the check is kept',/The check of 20550870009100 is not saved yet/.test(F.t()));
    R('a voided order still shows its two pieces',/0 of 2 marked/.test(F.t())&&/GH043-L/.test(F.t()));
    await F.tap('rtd-all');R('All good marks them in one press',/2 of 2 marked/.test(F.t()));
  });
  await sec('send',async()=>{
    const E=await B();await E.see(TWO);await E.tap('rtd-all');const x=E.R('(()=>{const b=_rtd.box;return{cn:b.cn,t:Date.now(),e:{sid:"S1",seen:0,cn:b.cn,courier:"PostEx",order:"#7003",exchangeOf:"",holds:"parcel",listed:true,denim:false,only:false,note:"",lines:b.d.lines}};})()');
    E.a.ctx.__x=x;await E.R('_rtdSend(__x)');const r=await E.R('_rtdSend(__x)');R('a double send saves once',r.ok===true&&r.same===true&&E.chk(TWO).rev===1);
    const S=docs(),A=await B({store:S}),M=await B({store:S,u:'mustafa'});await A.see(TWO);await M.see(TWO);await A.tap('rtd-all');await M.tap('rtd-all');await A.tap('rtd-save');await M.tap('rtd-save');
    R('two people: one check, the second is told who has it',S['return_checks/'+TWO].checkedBy==='umair'&&S['return_checks/'+TWO].rev===1&&/Umair checked this box already/.test(M.t()));
    const P=await B();await P.see(TWO);await P.tap('rtd-all');P.hook.beforeCommit=st=>{st['return_checks/'+TWO]=Object.assign(JSON.parse(J(S['return_checks/'+TWO])),{sid:'other',checkedBy:'afnan',checkedByName:'Afnan'});};await P.tap('rtd-save');
    R('at the same second: the first one stays',P.chk(TWO).checkedBy==='afnan'&&/Afnan checked this box already/.test(P.t()));
  });
  await sec('tu',async()=>{
    const E=await B();for(const c of [TWO,C.CN_ORD]){await E.see(c);await E.tap(c===TWO?'rtd-all':'rtd-m-good-0');await E.tap('rtd-save');}await E.tab('tu');
    R('For TU: pieces per article and size over all boxes',/Add: 4 pieces/.test(E.t())&&E.dom.byClass(E.host,'tu').length===3);
    const i=E.R('_rtdTuList().findIndex(r=>r.sku==="GH043-S")');const row=E.dom.byClass(E.host,'tu')[i];E.dom.click(E.dom.all(row,n=>n.tagName==='BUTTON')[0]);await wait();
    R('one row done, the others stay; who and when is kept',/Add: 2 pieces/.test(E.t())&&E.chk(TWO).tuLog[0].byName==='Umair'&&E.chk(TWO).tuLog[0].m['GH043-S']===2&&E.chk(TWO).tuDue===true);
    await E.press('All done in TU');R('all done asks first',/All 2 pieces are done/.test(E.t())&&E.chk(C.CN_ORD).tuDue===true);const n=E.hook.commits;await E.press('Yes, all done');
    R('all rows over two boxes go in one transaction',E.hook.commits===n+1&&E.chk(TWO).tuDue===false&&E.chk(C.CN_ORD).tuDue===false&&/Nothing to add in TU/.test(E.t()));
    await E.press('Take back',0);R('a mark over two boxes is taken back in both',/Add: 2 pieces/.test(E.t())&&E.chk(C.CN_ORD).tuLog.length===2);
    await E.R('rtdOpen("'+TWO+'")');await wait();await E.press('Take this check back');await E.press('Take it back');R('taking back needs a reason',/Write why it is taken back/.test(E.t()));
    E.type('rtd-why','wrong box');await E.press('Take it back');R('the check is back to empty, the old one is kept',E.chk(TWO).status==='undone'&&E.chk(TWO).undone.length===1&&/0 of 3 marked/.test(E.t()));
    await E.press('Back to the list');await E.tab('tu');R('pieces that were in TU come up as take off',/Take off: 2 pieces/.test(E.t())&&/-2/.test(E.t()));
    const M=await B({store:E.store,u:'mustafa'}),K=await B({store:E.store});await M.tab('tu');await K.tab('tu');await M.press('Done in TU',1);const before=J(E.store);await K.press('Done in TU',1);
    R('a row that somebody marked meanwhile is refused',/Not saved/.test(K.t())&&J(E.store)===before);
  });
  await sec('exchange',async()=>{
    const E=await B();await E.see(EXN);R('an exchange asks which pieces are in the box',/What is in the box\?/.test(E.t())&&!E.dom.find('rtd-save'));
    await E.tap('rtd-h-new');R('the new pieces: those of the exchange order',/0 of 3 marked/.test(E.t())&&/GH043-M/.test(E.t()));
    R('a hostile product name stays text',domkit.toHtml(E.host).indexOf('<img src=x')<0);
    await E.press('show the first order');R('the old piece: those of the first order, none of them missing',/Which piece came back/.test(E.t())&&/GST073-M/.test(E.t())&&!E.dom.find('rtd-m-miss-0'));
    await E.see('GST073-M');await E.tap('rtd-save');const c=E.chk(EXN);R('saved as the old piece, due in TU',c.holds==='old'&&c.exchangeOf==='#6010'&&c.lines.length===1&&c.tuDue===true);
  });
  await sec('denim',async()=>{
    const E=await B();await E.see(C.CN_DEN);R('Babar pieces are counted first, on today\'s receipt',/Babar \(denim\) pieces/.test(E.t())&&!E.store['courier_returns/'+C.CN_DEN]);
    await E.press('Receive this box');R('both receipts, then only the other piece is checked',!!E.store['project_denim_returns/'+C.CN_DEN]&&/0 of 1 marked/.test(E.t())&&/GST073-M/.test(E.t())&&!E.R('_rtd.box.d.lines.some(l=>/^GD/.test(l.sku))'));
    await E.tap('rtd-m-good-0');await E.tap('rtd-save');R('no Babar piece goes into TU',J(Object.keys(E.R('rtdDue(_rtd.ck.get("'+C.CN_DEN+'"))')))===J(['GST073-M'])&&E.chk(C.CN_DEN).denim===true);
    await E.see(C.CN_SPLIT_DEN);await E.press('Receive this box');await E.tap('rtd-save');R('a box with Babar pieces only: nothing to check, saved as empty',E.chk(C.CN_SPLIT_DEN).lines.length===0&&E.chk(C.CN_SPLIT_DEN).tuDue===false);
    await E.see(C.CN_SPLIT_TEE);R('a split order: only what this box carries',/0 of 1 marked/.test(E.t())&&/GST073-M/.test(E.t())&&!/GD017/.test(E.R('JSON.stringify(_rtd.box.d.lines)')));
  });
  await sec('bridge',async()=>{
    const E=await B();await E.see(BR);R('a Bridge box is received too',E.store['courier_returns/'+BR].status==='received'&&E.store['courier_returns/'+BR].statusMismatch===false&&/Bridge/.test(E.t())&&/0 of 1 marked/.test(E.t()));
    const F=await B();await F.see('7004');R('also by its order number',!!F.store['courier_returns/'+BR]);
  });
  await sec('other boxes',async()=>{
    const E=await B();await E.see('20550870009999');R('an unknown number: nothing is written, it asks',/is not known/.test(E.t())&&!E.store['courier_returns/20550870009999']);await E.press('Scan again');
    await E.see(C.CN_DELIV);R('the courier says delivered: it asks',/does not show this box as returned/.test(E.t())&&!E.store['courier_returns/'+C.CN_DELIV]);await E.press('The box is here');R('the courier says delivered: it asks',o['the courier says delivered: it asks']&&E.store['courier_returns/'+C.CN_DELIV].statusMismatch===true);
    await E.press('Back to the list');await E.see('GST073-M');R('a piece without a box is not counted',/First scan the box/.test(E.t()));
    await E.see(C.CN_ORD);await E.press('Wrong box?');E.type('rtd-why','not ours');await E.press('Remove it');R('a wrong box is removed with a reason',E.store['courier_returns/'+C.CN_ORD].status==='void'&&/counts as not received/.test(E.t()));
    await E.see(C.CN_ORD);await E.press('Receive this box');await E.tap('rtd-m-good-0');await E.tap('rtd-save');await E.R('(async()=>{_rtd.why="not ours";await _rtdRemove("'+C.CN_ORD+'");})()');R('not while its check stands',E.store['courier_returns/'+C.CN_ORD].status==='received'&&/Take the check back first/.test(E.t()));
    await E.see(C.CN_NOSHOP);R('an order we do not have: pieces from the courier\'s text or by scan',/marked|not known here/.test(E.t()));
  });
  await sec('lists',async()=>{
    const E=await B();await E.see(TWO);await E.press('Back to the list');await E.tab('todo');R('a box not opened waits under To check',/1 box to check/.test(E.t()));
    await E.tab('back');R('on the way: PostEx and Bridge, less what arrived, the oldest first',/Ask the courier: \d/.test(E.t())&&E.t().indexOf(EXN)>0&&E.t().indexOf(EXN)<E.t().indexOf(BR)&&E.t().indexOf(TWO)<0&&/20days since it turned back/.test(E.t())&&/2days since it turned back/.test(E.t()));
    R('the kept documents hold no customer',!/Secret/.test(E.t()));
    await E.tab('past');R('history of today',/No box was checked/.test(E.t()));
    const F=await B({store:E.store});await F.see(TWO);await F.tap('rtd-all');await F.tap('rtd-save');await F.tab('past');R('history of today',o['history of today']&&/1box3good/.test(F.t().replace(/\s/g,'')));
    const X=await B({fail:{return_checks:true}});R('a list that cannot be read says so and is never shown as empty',(await X.tab('tu'),/does not allow this list yet/.test(X.t())&&!/Nothing to add/.test(X.t())));
    const G=await B();R('opening reads the registry, the receipts, their checks and two small lists, no more',G.log.queries.filter(q=>/^return_checks/.test(q)).length===2&&!G.log.reads.shopify_orders&&!G.log.reads.postex_orders);
  });
  await sec('offline',async()=>{
    const E=await B();await E.see(TWO);await E.tap('rtd-all');E.a.ctx.navigator.onLine=false;await E.tap('rtd-save');
    R('no internet: kept on this device, never called saved',/NOT saved yet/.test(E.t())&&!/Saved\./.test(E.t())&&!E.chk(TWO)&&E.R('rtdWaiting().length')===1);
    await E.see(C.CN_ORD);R('a box without internet is not received, and says so',/was NOT received/.test(E.t())&&!E.store['courier_returns/'+C.CN_ORD]);
    E.a.ctx.navigator.onLine=true;const F=await B({store:E.store,ls:E.ls});await wait(40);R('it goes by itself later, once',!!F.chk(TWO)&&F.chk(TWO).rev===1&&F.R('rtdWaiting().length')===0);
    const H=await B();await H.see(TWO);await H.tap('rtd-all');H.a.ctx.navigator.onLine=false;await H.tap('rtd-save');H.store['return_checks/'+TWO]=Object.assign(JSON.parse(J(F.chk(TWO))),{sid:'z',checkedBy:'afnan',checkedByName:'Afnan'});H.a.ctx.navigator.onLine=true;await H.press('Send now');
    R('somebody checked it meanwhile: said, and his own count is not lost',/Afnan checked this box already/.test(H.t())&&H.R('rtdWaiting().length')===1);
  });
  await sec('slow',async()=>{   // an answer of the database that comes late
    const late=(E,path)=>{const g=E.a.ctx.getDocs,L={};L.p=new Promise(r=>{L.go=r;});E.a.ctx.getDocs=q=>{const s=g(q);return q.path===path?s.then(async v=>{await L.p;return v;}):s;};L.end=()=>{E.a.ctx.getDocs=g;};return L;};
    let E=await B(),L;await E.see(TWO);await E.tap('rtd-all');E.a.ctx.navigator.onLine=false;await E.tap('rtd-save');E.a.ctx.navigator.onLine=true;await new Promise(r=>setTimeout(r,5));
    L=late(E,'return_checks');const w=E.R('_rtdLoad("tu",true)');await wait();L.end();await E.R('rtdSendWaiting()');L.go();await w;await E.tab('tu');R('a check that waited and is saved while For TU is read stays on the list',/Add: 3 pieces/.test(E.t()));
    E=await B();await E.see(TWO);await E.press('Back to the list');L=late(E,'return_checks');const v=E.R('_rtdLoad("todo",true)');await wait();L.end();await E.see(TWO);await E.tap('rtd-all');await E.tap('rtd-save');L.go();await v;await E.tab('tu');
    R('a check saved while To check is read is still a check',/Add: 3 pieces/.test(E.t())&&E.R('_rtdTodoRows().length')===0);
    E=await B();L=late(E,'courier_returns');const u=E.R('_rtdLoad("todo",true)');await wait();L.end();await E.see(TWO);L.go();await u;R('a box scanned while the list is read still waits under To check',E.R('_rtdTodoRows().map(r=>r.trackingNumber).join()')===TWO);
    E=await B();await E.see(EXN);await E.tap('rtd-h-new');E.R('_wrt.ocache={}');L=late(E,'shopify_orders');E.dom.click(E.btn('show the first order'));await wait();await E.see('GH043-M');
    R('a piece scanned while the first order is read is refused aloud, not counted and lost',/GH043-M was not counted/.test(E.t())&&E.R('_rtd.box.d.lines.every(l=>!l.good)')&&E.dom.find('rtd-save').disabled===true);L.end();L.go();await wait(40);
    E=await B();E.R('__K=plibBars;__n=0;plibBars=()=>__n>1?__K():null;plibBarsLoad=async()=>{__n++;}');await E.see(C.CN_ORD);await E.see('8900000000017');R('the product list failed once: the next piece asks for it again',/1 of 1 marked/.test(E.t()));
  });
  await sec('what is in the box',async()=>{
    const S=docs();S['postex_orders/'+TWO].orderRefNumber='#7003_1';S['postex_orders/'+TWO].orderDetail='Hoodie (GH043-S), Qty=1';S['postex_orders/'+VOID].orderDetail='Hoodie (GH043-L), Qty=2';delete S['shopify_line_items/7002_1'];
    let E=await B({store:S});await E.see(TWO);R('two of a size in two boxes: one is asked in this box',/0 of 1 marked/.test(E.t()));
    await E.see(VOID);R('the order is here before its lines: the pieces come from the courier\'s text',/0 of 2 marked/.test(E.t())&&/GH043-L/.test(E.t()));
    E=await B();await E.see(C.CN_DEN);await E.press('Receive this box');await E.press('Back to the list');E.store['project_denim_returns/'+C.CN_DEN].status='void';E.R('_wrt.dMap={}');await E.R('rtdOpen("'+C.CN_DEN+'")');await wait();R('the Babar count was taken back elsewhere: said',/was taken back on the Project Denim page/.test(E.t()));
  });
  await sec('removed meanwhile',async()=>{
    const E=await B();await E.see(TWO);await E.tap('rtd-all');E.store['courier_returns/'+TWO].status='void';await E.tap('rtd-save');R('somebody removed the box: its check is not saved, and it says so',!E.chk(TWO)&&/Somebody removed this box/.test(E.t())&&E.R('!!_rtdDraft("'+TWO+'")'));
  });
  await sec('qc',async()=>{
    const E=await B();await E.see(TWO);await E.tap('rtd-m-bad-0');await E.press('Stain');await E.tap('rtd-m-bad-0');await E.tap('rtd-m-good-1');await E.tap('rtd-save');await E.tab('bad');
    R('the warehouse sees the damaged pieces and cannot decide',/2 pieces wait for QC/.test(E.t())&&!E.btn('B grade'));
    const Q=await B({store:E.store,u:'faizan',qc:true});R('QC sees them in its own page',/Damaged returns/.test(Q.t())&&/2 pieces wait/.test(Q.t()));
    await Q.press('Good after repair');await Q.press('B grade');const c=E.chk(TWO);R('one repaired, one B grade: one more piece for TU',J(c.qcLog.map(x=>x.to))===J(['good','b'])&&Q.R('rtdDue(_rtd.ck.get("'+TWO+'"))["GH043-S"]')===1&&c.qcDue===false);
    await Q.press('Take back',0);R('QC takes a decision back',E.chk(TWO).qcDue===true);
    const V=await B({store:E.store,u:'faizan'});R('QC does not get the warehouse page',/Returns is for the warehouse/.test(V.t()));
  });
  await sec('look',async()=>{
    const S=docs(),E=await B({store:S});await E.see(TWO);const before=J(S),L=await B({store:S,u:'claude'});R('the test login opens every list',['todo','back','tu','bad','past'].every(t=>!!L.dom.find('rtd-t-'+t)));
    await L.tab('todo');await L.press('Open');R('it sees the box and has no Save',/0 of 3 marked/.test(L.t())&&!L.dom.find('rtd-save'));await L.see(C.CN_ORD);await L.see('GH043-S');R('and its scans write nothing',J(S)===before&&/only look/.test(L.t()));
  });
  return o;
}
module.exports=async function(){
  const s=suite('Returns by scan: the screen (js/returns-desk.js)');
  s.section('the switch');
  s.ok('RTD_ON is false in the file',/^const RTD_ON=false;/m.test(DESK));
  const F=read('js/fulfillment.js'),Q=read('js/qc-dept.js');
  s.ok('off: the Returns section still draws today\'s screen, and the new one is asked for only behind the switch',/typeof rtdOn==='function'&&rtdOn\(\)\)return/.test(F)&&/wrtSectionHTML\(\)/.test(F)&&(F.match(/rtd/g)||[]).length===(F.match(/rtdOn|rtdSectionHTML/g)||[]).length);
  {const E=await boot({desk:DESK,qc:true,u:'faizan'});s.ok('off: the QC page gets nothing and nothing is read',E.t()===''&&!E.log.reads.return_checks);s.ok('off: the QC page calls it on its B-stock tab only',/tab==='bstock'&&typeof rtdQcMount/.test(Q));}
  s.ok('off: no listener on the page',DESK.indexOf('\nif(rtdOn()){')>0&&DESK.slice(0,DESK.indexOf('\nif(rtdOn()){')).split('\n').every(l=>!/^(window|document)\.addEventListener|^scbCatch/.test(l)));
  s.section('with the switch on');
  const o=await checks();Object.keys(o).forEach(k=>s.ok(k,o[k]));
  s.ok('no dialogs of the browser, no innerHTML',!/\b(alert|confirm|prompt)\(|innerHTML|insertAdjacentHTML/.test(DESK));
  s.section('the checks fail when the code is broken');
  const brk=async(n,a,b,k)=>{if(ON.indexOf(a)<0)return s.ok('break target exists: '+n,false);const r=await checks(ON.replace(a,b));s.ok('"'+n+'" is noticed',r[k]!==true);};
  await brk('All good from the start','lines:isEx?[]:b.own,note',"lines:isEx?[]:b.own.map(l=>Object.assign({},l,{good:l.want})),note",'and its pieces are asked, all empty');
  await brk('a save that says saved without internet',"return{ok:false,code:'offline',error:'No internet. Nothing was saved.'};","return{ok:true,docs:[],same:false};",'no internet: kept on this device, never called saved');
  await brk('the Babar pieces are checked again',"skip=s=>denimLines.has(s)||!!b.denimLines&&_wrtSkuIsDenim(s,ctx)","skip=s=>false",'both receipts, then only the other piece is checked');
  return s;
};
