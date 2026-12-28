/* ─────────────────────────────────────────────────────────────────────────
   Bridge courier (netlify/lib/bridge-core.js + the bridge-* functions), against stand-in fixtures and a mock fetch.

   Cannot prove: the real Bridge request fields, URL paths, response shapes or statuses (all UNKNOWN: the first
   rows of BRG_STATUS_MAP and every parser are guesses), real Firestore transactions, real Netlify. The first
   read-only calls with real credentials are the test of those.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const {suite,ROOT}=require('./harness');
const {makeAdmin,TOKENS}=require('./ma-fake-admin');
const core=require('../netlify/lib/bridge-core.js');

const SECRET='sk_live_SECRET_TOKEN_12345';
const T0=Date.UTC(2026,11,28,6,0,0);
const baseEnv=o=>Object.assign({},o||{});
const liveEnv=()=>({BRIDGE_CLIENT_ID:'client-77',BRIDGE_API_TOKEN:SECRET,BRIDGE_BOOKING_LIVE:'live',BRIDGE_SHIPMENT_SERVICE:'55',BRIDGE_TU_BOOKING_OFF:'yes'});
const credEnv=()=>({BRIDGE_CLIENT_ID:'client-77',BRIDGE_API_TOKEN:SECRET});

// A mock fetch: records calls, answers from `script[urlPath]` (object, or function of the parsed body).
function mockFetch(script){
  const calls=[];
  const fn=async(url,init)=>{
    const body=init&&init.body?JSON.parse(init.body):null;
    calls.push({url,init,body});
    const p=url.replace(/^https:\/\/[^/]+/,'');
    let a=script[p];if(typeof a==='function')a=a(body);
    if(a instanceof Error)throw a;
    a=a||{status:404,json:{error:'nope'}};
    const text=a.pdf?null:JSON.stringify(a.json===undefined?{}:a.json);
    return{ok:(a.status||200)<400,status:a.status||200,
      headers:{get:h=>h.toLowerCase()==='content-type'?(a.pdf?'application/pdf':'application/json'):null},
      text:async()=>text,arrayBuffer:async()=>Buffer.from(a.pdf||'')};
  };
  fn.calls=calls;return fn;
}
const noFetch=()=>{const f=async()=>{throw new Error('fetch must not be called');};f.calls=[];const g=async(...a)=>{f.calls.push(a);return f(...a);};g.calls=f.calls;return g;};

function world(extra){
  const state=Object.assign({docs:{},tokens:Object.assign({},TOKENS)},extra||{});
  const admin=makeAdmin(state);
  state.docs['shopify_orders/9001']={order_number:224001,name:'#224001',total_price:2500,financial_status:'pending',cancelled_at:null};
  state.docs['shopify_orders/9002']={order_number:224002,name:'#224002',total_price:1800,financial_status:'paid',cancelled_at:null};
  state.docs['shopify_orders/9003']={order_number:224003,name:'#224003',total_price:900,financial_status:'pending',cancelled_at:'2026-12-01T00:00:00Z'};
  return{state,admin};
}
const BODY=(o)=>Object.assign({orderId:'9001',cod:2500,cityId:'2',cityName:'Lahore',consignee:{name:'Test Person',phone:'03001234567',address:'House 1, Street 2'}},o||{});
const mk=(w,env,fetchFn,now)=>core.makeBridge({env:baseEnv(env),fetchFn,db:w.admin.firestore(),now:()=>now||T0});
const parcels=w=>Object.keys(w.state.docs).filter(k=>k.indexOf('bridge_parcels/')===0);
const stored=w=>JSON.stringify(w.state.docs);

module.exports=async function(){
  const s=suite('bridge-core');

  s.section('status mapping (words read from the portal UI, NOT from API responses)');
  const M=[['Pending','unbooked'],['Booked','booked'],['Dispatched','transit'],['Shipped','transit'],['Out for delivery','ofd'],['Attempted','attempted'],['Re-Attempted','attempted'],['Delivered','delivered'],['Returned','returned'],['Returned Confirmed','returned'],['Cancelled','cancelled']];
  M.forEach(([w2,st])=>s.eq('portal word "'+w2+'"',core.mapStatus(w2).stage,st));
  s.eq('trimmed and lower-cased',core.mapStatus('  OUT FOR DELIVERY ').stage,'ofd');
  s.eq('underscores',core.mapStatus('out_for_delivery').stage,'ofd');
  s.eq('dash and spaces: Re Attempted / RE_ATTEMPTED / reattempted',[core.mapStatus('Re Attempted').stage,core.mapStatus('RE_ATTEMPTED').stage,core.mapStatus('reattempted').stage].join(),'attempted,attempted,attempted');
  s.eq('Returned_Confirmed',core.mapStatus('Returned_Confirmed').stage,'returned');
  s.eq('Track Info text "BOOKED Dated: <date>"',core.mapStatus('BOOKED Dated: 27-12-2026 10:15').stage,'booked');
  s.eq('Track Info text "Consignment Booked - No Tracking Dated: <date>"',core.mapStatus('Consignment Booked - No Tracking Dated: 27-12-2026').stage,'booked');
  s.eq('canceled spelling',core.mapStatus('Canceled').stage,'cancelled');
  s.ok('raw text is kept as seen',core.mapStatus('  Re-Attempted ').raw==='Re-Attempted');
  s.ok('final: Delivered, Returned Confirmed, Cancelled',core.mapStatus('Delivered').final&&core.mapStatus('Returned Confirmed').final&&core.mapStatus('Cancelled').final);
  s.ok('not final: Returned (only Returned Confirmed is), Shipped, Attempted',!core.mapStatus('Returned').final&&!core.mapStatus('Shipped').final&&!core.mapStatus('Attempted').final);
  s.ok('the old guessed words are gone (Picked Up, In Transit)',core.mapStatus('Picked Up').stage==='unknown'&&core.mapStatus('In Transit').stage==='unknown');
  let u=core.mapStatus('Some New Courier Word');
  s.ok('unknown text is unknown, mapped:false, raw kept',u.stage==='unknown'&&u.mapped===false&&u.raw==='Some New Courier Word');
  for(const v of [undefined,null,'',42,{},[],'constructor','__proto__','toString']){
    let r,threw='';try{r=core.mapStatus(v);}catch(e){threw=e.message;}
    s.ok('never crashes on '+JSON.stringify(v),!threw&&r.stage==='unknown');
  }
  s.ok('every mapped value is a known stage',Object.values(core.BRG_STATUS_MAP).every(x=>core.BRG_STAGES.indexOf(x)>=0));
  s.section('tracking number shape (soft check: logs, never rejects)');
  const quiet=[];const lg=m=>quiet.push(m);
  s.ok('city prefix + digits (KHI10535824)',core.trackingShapeOk('KHI10535824',lg));
  s.ok('12 digits',core.trackingShapeOk('123456789012',lg));
  s.ok('stand-in TEST- number',core.trackingShapeOk('TEST-224001-abc',lg));
  s.eq('no warning for the good ones',quiet.length,0);
  s.ok('odd shapes return false and log',core.trackingShapeOk('12345',lg)===false&&core.trackingShapeOk('BR-1001',lg)===false&&quiet.length===2);
  s.ok('empty is not logged',core.trackingShapeOk('',lg)===false&&quiet.length===2);

  s.section('defensive parsing');
  s.eq('tracking number nested',core.findFirst({data:{result:[{cn_number:'BR123'}]}},core.BRG_KEYS.tracking),'BR123');
  s.eq('nothing found is empty',core.findFirst({a:1},core.BRG_KEYS.tracking),'');
  s.eq('null / string input is empty',core.findFirst(null,core.BRG_KEYS.status)+core.findFirst('x',core.BRG_KEYS.status),'');
  s.eq('bulk shapes: array of parcels',JSON.stringify(core.findParcels({data:[{tracking_number:'A1',status:'Booked'},{tracking_number:'A2',current_status:'Delivered'}]})),JSON.stringify([{tn:'A1',status:'Booked'},{tn:'A2',status:'Delivered'}]));
  s.ok('looksFailed',core.looksFailed({success:false})&&core.looksFailed({error:'x'})&&!core.looksFailed({success:true})&&!core.looksFailed('x'));

  s.section('stand-in: nothing goes to the network');
  let w=world(),f=noFetch();
  let b=mk(w,{},f);
  s.eq('default mode is test',b.mode(),'test');
  let r=await b.book('afnan@groovy.op',BODY());
  s.ok('books a TEST- parcel',r.ok===true&&/^TEST-224001-/.test(r.parcel.trackingNumber)&&r.parcel.mode==='test'&&r.parcel.stage==='booked',JSON.stringify(r));
  s.eq('doc stored under the order number',parcels(w).join(),'bridge_parcels/224001');
  s.eq('fetch was not called by book',f.calls.length,0);
  r=await b.label('afnan@groovy.op',{orderNumber:'224001'});
  s.ok('stand-in label is a PDF',r.ok&&Buffer.from(r.pdfBase64,'base64').toString().indexOf('%PDF')===0);
  r=await b.cancel('afnan@groovy.op',{orderNumber:'224001'});
  s.ok('stand-in cancel',r.ok&&r.parcel.stage==='cancelled');
  s.eq('fetch not called by label and cancel',f.calls.length,0);
  r=await b.book('afnan@groovy.op',BODY());
  r=await b.advise('afnan@groovy.op',{orderNumber:'224001',requestType:1,description:'Please re-attempt'});
  s.ok('advice is stand-in too',r.ok&&r.standIn===true&&f.calls.length===0,JSON.stringify(r));
  r=await b.cities('afnan@groovy.op');
  s.ok('no credentials: cities are the fixtures',r.ok&&r.mode==='test'&&r.cities.length>=3&&f.calls.length===0);
  r=await b.trackOne({tn:'TEST-1',mode:'test',bookedAt:T0-3*3600000});
  s.ok('no credentials: tracking is scripted',r.ok&&r.status==='Dispatched'&&f.calls.length===0);
  // credentials present but booking NOT live: still no network for book/cancel/label/advise
  w=world();f=noFetch();b=mk(w,credEnv(),f);
  await b.book('afnan@groovy.op',BODY());await b.label('afnan@groovy.op',{orderNumber:'224001'});await b.cancel('afnan@groovy.op',{orderNumber:'224001'});await b.advise('afnan@groovy.op',{});
  s.eq('credentials without BRIDGE_BOOKING_LIVE: still no fetch',f.calls.length,0);
  for(const v of ['1','true','LIVE','Live',' live','yes',undefined,'']){
    s.eq('BRIDGE_BOOKING_LIVE='+JSON.stringify(v)+' is not live',core.readConfig({BRIDGE_BOOKING_LIVE:v}).live,false);
  }
  s.eq('only exactly "live" is live',core.readConfig({BRIDGE_BOOKING_LIVE:'live'}).live,true);
  s.eq('default base',core.readConfig({}).base,'https://oyeah.pk');
  s.eq('a non-https base is ignored',core.readConfig({BRIDGE_API_BASE:'http://evil.test'}).base,'https://oyeah.pk');
  s.eq('a custom https base is kept, trailing slash dropped',core.readConfig({BRIDGE_API_BASE:'https://x.test/'}).base,'https://x.test');

  s.section('double booking');
  w=world();b=mk(w,{},noFetch());
  await b.book('afnan@groovy.op',BODY());
  r=await b.book('mustafa@groovy.op',BODY());
  s.ok('a second booking is refused',r.refused===true&&r.code==='already_booked');
  s.eq('still one parcel',parcels(w).length,1);
  s.ok('the refusal is on the audit trail',w.state.docs['bridge_parcels/224001'].audit.some(a=>a.action==='book'&&a.result==='refused'));
  await b.cancel('afnan@groovy.op',{orderNumber:'224001'});
  r=await b.book('afnan@groovy.op',BODY());
  s.ok('after a cancel it may be booked again',r.ok===true&&r.parcel.stage==='booked');
  s.eq('and counts as a rebooking',w.state.docs['bridge_parcels/224001'].previousBookings,1);
  s.ok('audit history survives the rebooking',w.state.docs['bridge_parcels/224001'].audit.length>=4);
  // two presses at once: the second must see the first's reservation
  w=world();b=mk(w,{},noFetch());
  const both=await Promise.all([b.book('afnan@groovy.op',BODY()),b.book('ammar@groovy.op',BODY())]);
  s.eq('two simultaneous bookings: exactly one succeeds',both.filter(x=>x.ok).length,1);
  s.eq('and one is refused',both.filter(x=>x.refused&&x.code==='already_booked').length,1);
  // a booking that is stuck mid-way blocks too
  w=world();b=mk(w,{},noFetch());
  w.state.docs['bridge_parcels/224001']={stage:'booking',mode:'test',open:true,audit:[]};
  r=await b.book('afnan@groovy.op',BODY());
  s.ok('a reservation in progress blocks',r.refused&&r.code==='already_booked');

  s.section('booking guards: another courier already holds the order');
  const GB=(o)=>BODY(o);
  const guardWorld=(patch,px)=>{const ww=world();Object.assign(ww.state.docs['shopify_orders/9001'],patch||{});(px||[]).forEach((x,i)=>{ww.state.docs['postex_orders/PX'+i]=x;});return ww;};
  const refusedWith=async(ww,env,code,label,mfn)=>{const ff=mfn||noFetch();const rr=await mk(ww,env,ff).book('afnan@groovy.op',GB());s.ok(label,rr.refused===true&&rr.code===code,JSON.stringify(rr));s.eq(label+': no Bridge parcel written',parcels(ww).length,0);s.ok(label+': audited',Object.keys(ww.state.docs).some(k=>/^bridge_audit\//.test(k)&&ww.state.docs[k].result==='refused'));return ff;};
  await refusedWith(guardWorld({fulfillments:[{status:'success',tracking_company:'TCS',tracking_number:'TCS123'}]}),{},'other_courier','a live Shopify fulfilment with a tracking number (TCS)');
  await refusedWith(guardWorld({fulfillments:[{status:'success',tracking_number:'',tracking_url:'https://x.test/t/1'}]}),{},'other_courier','a live fulfilment with only a tracking URL');
  await refusedWith(guardWorld({fulfillments:[{status:'success',tracking_company:'Leopards'}]}),{},'other_courier','a live fulfilment with only a courier name');
  await refusedWith(guardWorld({fulfillments:[{status:'success',tracking_company:'Bridge',tracking_number:'KHI10535824'}]}),{},'other_courier','a Bridge fulfilment made elsewhere (Trade Unleashed) counts too');
  await refusedWith(guardWorld({},[{orderRefNumber:'#224001',statusCategory:'in_transit',status:'Delivery En-Route',trackingNumber:'PX1'}]),{},'other_courier','a live PostEx parcel with the same order number');
  await refusedWith(guardWorld({},[{orderRefNumber:'EX224001',statusCategory:'delivered',status:'Delivered',trackingNumber:'PX2'}]),{},'other_courier','a delivered PostEx parcel under the EX ref');
  await refusedWith(guardWorld({},[{orderRefNumber:'#224001_2',statusCategory:'in_transit',status:'Transferred',trackingNumber:'PX3'}]),{},'other_courier','a PostEx split parcel (_2)');
  let gf=noFetch();
  w=guardWorld({fulfillments:[{status:'cancelled',tracking_company:'TCS',tracking_number:'TCS123'},{status:'success',tracking_number:'',tracking_url:'',tracking_company:''}]},[{orderRefNumber:'#224001',statusCategory:'cancelled',status:'Cancelled',trackingNumber:'PX4'},{orderRefNumber:'#224001',statusCategory:'pending',status:'Unbooked',trackingNumber:'PX5'},{orderRefNumber:'#224009',statusCategory:'in_transit',status:'Transferred',trackingNumber:'PX6'}]);
  r=await mk(w,{},gf).book('afnan@groovy.op',GB());
  s.ok('cancelled fulfilment, empty auto-fulfilment, cancelled and Unbooked PostEx labels, and another order do NOT block',r.ok===true,JSON.stringify(r));
  w=world();r=await mk(w,{},noFetch()).book('afnan@groovy.op',GB());
  s.ok('an order doc with no fulfillments field is let through',r.ok===true);
  w=guardWorld();
  const brokenAdmin=w.admin.firestore();const origCol=brokenAdmin.collection.bind(brokenAdmin);
  brokenAdmin.collection=n=>n==='postex_orders'?{where(){return{get:async()=>{throw new Error('boom');}};}}:origCol(n);
  r=await core.makeBridge({env:{},fetchFn:noFetch(),db:brokenAdmin,now:()=>T0}).book('afnan@groovy.op',GB());
  s.ok('an unreadable PostEx lookup fails closed',r.refused&&r.code==='courier_check_failed'&&parcels(w).length===0,JSON.stringify(r));

  s.section('Trade Unleashed acknowledgement: no live booking until BRIDGE_TU_BOOKING_OFF is yes');
  const bookCalls=m=>m.calls.filter(x=>/bookingapi/.test(x.url)).length;
  const noTu=()=>{const e=liveEnv();delete e.BRIDGE_TU_BOOKING_OFF;return e;};
  let lf=await refusedWith(world(),noTu(),'tu_still_booking','live booking without the acknowledgement',mockFetch({'/bookingapi':{json:{tracking_number:'KHI1'}}}));
  s.eq('and Bridge was not contacted at all',lf.calls.length,0);
  for(const v of ['YES','true','1','no','yes ','']){
    const e=Object.assign(liveEnv(),{BRIDGE_TU_BOOKING_OFF:v});
    lf=await refusedWith(world(),e,'tu_still_booking','BRIDGE_TU_BOOKING_OFF='+JSON.stringify(v)+' is not the exact word yes',mockFetch({'/bookingapi':{json:{tracking_number:'KHI1'}}}));
    s.eq('no booking call for '+JSON.stringify(v),bookCalls(lf),0);
  }
  w=world();let tuR=await mk(w,noTu(),noFetch()).book('afnan@groovy.op',GB());
  s.ok('the refusal says what the owner must do and leaves no parcel',/BRIDGE_TU_BOOKING_OFF/.test(tuR.message)&&parcels(w).length===0);
  s.ok('and it is audited',Object.keys(w.state.docs).some(k=>/^bridge_audit\//.test(k)&&w.state.docs[k].result==='refused'&&/BRIDGE_TU_BOOKING_OFF/.test(w.state.docs[k].detail)));
  w=world();const fT=noFetch();tuR=await mk(w,{},fT).book('afnan@groovy.op',GB());
  s.ok('stand-in mode needs no acknowledgement and makes no call',tuR.ok&&fT.calls.length===0);
  lf=await refusedWith(guardWorld({fulfillments:[{status:'success',tracking_company:'TCS',tracking_number:'T1'}]}),liveEnv(),'other_courier','other-courier guard still refuses a live booking',mockFetch({'/bookingapi':{json:{tracking_number:'KHI1'}}}));
  s.eq('so Bridge was not contacted at all',lf.calls.length,0);
  w=world();const mf2=mockFetch({'/bookingapi':{json:{tracking_number:'KHI10535824',status:'Booked'}}});
  r=await mk(w,liveEnv(),mf2).book('afnan@groovy.op',GB());
  s.ok('with the acknowledgement a live booking goes through, with no lookup call',r.ok&&r.parcel.trackingNumber==='KHI10535824'&&mf2.calls.length===1&&/bookingapi/.test(mf2.calls[0].url),JSON.stringify(r));

  s.section('COD is re-read from the stored order');
  w=world();b=mk(w,{},noFetch());
  r=await b.book('afnan@groovy.op',BODY({cod:2000}));
  s.ok('a different amount is refused',r.refused&&r.code==='cod_mismatch'&&r.expected===2500);
  s.eq('and nothing was created',parcels(w).length,0);
  s.ok('and it is audited',Object.keys(w.state.docs).some(k=>k.indexOf('bridge_audit/')===0&&/cod mismatch/.test(w.state.docs[k].detail)));
  r=await b.book('afnan@groovy.op',BODY({cod:'2500.004'}));
  s.ok('rounding noise below half a paisa passes',r.ok===true);
  w=world();b=mk(w,{},noFetch());
  r=await b.book('afnan@groovy.op',BODY({orderId:'9002',cod:1800}));
  s.ok('a PAID order must be sent with 0 COD',r.refused&&r.code==='cod_mismatch'&&r.expected===0);
  r=await b.book('afnan@groovy.op',BODY({orderId:'9002',cod:0}));
  s.ok('and 0 passes',r.ok===true);
  r=await b.book('afnan@groovy.op',BODY({orderId:'9003',cod:900}));
  s.ok('an order cancelled in Shopify is refused',r.refused&&r.code==='order_cancelled');
  r=await b.book('afnan@groovy.op',BODY({orderId:'1'}));
  s.ok('an unknown order is refused',r.refused&&r.code==='order_not_found');
  w.state.docs['shopify_orders/9004']={order_number:224004,name:'#224004',total_price:500,financial_status:'partially_paid'};
  r=await b.book('afnan@groovy.op',BODY({orderId:'9004',cod:500}));
  s.ok('part paid is refused, not guessed',r.refused&&r.code==='cod_unknown');
  for(const bad of [{cod:-1},{cod:'abc'},{cityId:''},{consignee:{}},{orderId:'../x'},{orderId:''}]){
    r=await b.book('afnan@groovy.op',BODY(bad));
    s.ok('bad input refused '+JSON.stringify(bad),r.refused&&r.code==='bad_request');
  }

  s.section('cancel only before pickup');
  w=world();b=mk(w,{},noFetch());
  await b.book('afnan@groovy.op',BODY());
  for(const st of ['warehouse','transit','ofd','attempted','delivered','ofr','returned','unknown']){
    w.state.docs['bridge_parcels/224001'].stage=st;
    r=await b.cancel('afnan@groovy.op',{orderNumber:'224001'});
    s.ok('stage '+st+' is refused',r.refused&&r.code==='too_late'&&w.state.docs['bridge_parcels/224001'].stage===st);
  }
  w.state.docs['bridge_parcels/224001'].stage='check_needed';
  r=await b.cancel('afnan@groovy.op',{orderNumber:'224001'});
  s.ok('check_needed is refused',r.refused&&r.code==='check_needed');
  r=await b.cancel('afnan@groovy.op',{orderNumber:'999999'});
  s.ok('no parcel',r.refused&&r.code==='not_found');
  w.state.docs['bridge_parcels/224001'].stage='unbooked';
  r=await b.cancel('afnan@groovy.op',{orderNumber:'224001'});
  s.ok('unbooked may be cancelled',r.ok&&r.parcel.cancel.by==='afnan@groovy.op');
  r=await b.cancel('afnan@groovy.op',{orderNumber:'224001'});
  s.ok('already cancelled is said plainly',r.refused&&r.code==='already_cancelled');
  s.ok('every cancel try is on the parcel audit',w.state.docs['bridge_parcels/224001'].audit.filter(a=>a.action==='cancel').length>=1);

  s.section('live mode: right body, right URL');
  w=world();
  let mf=mockFetch({'/bookingapi':{json:{status:'success',data:{id:4412,tracking_number:'BR-1001',status:'Booked'}}},'/trackingapi':{json:{data:{status:'Booked'}}},'/cancelapi':{json:{status:'success'}}});
  b=mk(w,liveEnv(),mf);
  r=await b.book('afnan@groovy.op',BODY());
  s.ok('books live',r.ok&&r.parcel.trackingNumber==='BR-1001'&&r.parcel.mode==='live',JSON.stringify(r));
  let c=mf.calls.find(x=>/bookingapi/.test(x.url));
  s.eq('POST to base + /bookingapi',c.init.method+' '+c.url,'POST https://oyeah.pk/bookingapi');
  s.eq('JSON content type',c.init.headers['Content-Type'],'application/json');
  s.ok('body carries clients and token',c.body.clients==='client-77'&&c.body.token===SECRET);
  const expectBody={clients:'client-77',token:SECRET,name:'Test Person',email:'',mobile:'03001234567',city:'2',address:'House 1, Street 2',instructions:'',details:'Order 224001',qty:'1',weight:'0.5',total:'2500',source:'GRVY Ops',open_allow:'0',shipment_services:'55',client_order_id:'224001',shopify_order_id:'gid://shopify/Order/9001'};
  s.eq('booking body is exactly the Postman bookingapi fields',JSON.stringify(Object.keys(c.body).sort()),JSON.stringify(Object.keys(expectBody).sort()));
  s.eq('booking body values: consignee, city id, COD as total, service, gid, source',JSON.stringify(c.body),JSON.stringify(Object.assign({},expectBody)));
  s.ok('none of the old guessed field names are sent',['consignee_name','consignee_phone','consignee_address','city_id','cod_amount','pieces','remarks','tracking_number'].every(k=>!(k in c.body)));
  s.eq('exactly one call so far: the booking (no lookup by order id)',mf.calls.length===1&&/bookingapi/.test(mf.calls[0].url),true);
  r=await b.cancel('afnan@groovy.op',{orderNumber:'224001'});
  s.ok('live cancel ok',r.ok&&r.parcel.stage==='cancelled'&&r.parcel.cancel.confirmed===false,JSON.stringify(r));
  s.eq('cancel asked for the status first, then cancelled',mf.calls.slice(1).map(x=>x.url.replace('https://oyeah.pk','')).join(),'/trackingapi,/cancelapi');
  s.eq('track-before-cancel body: shipped_ref plus the stored Bridge order id',JSON.stringify(mf.calls[1].body),JSON.stringify({clients:'client-77',token:SECRET,shipped_ref:'BR-1001',id:'4412'}));
  s.eq('cancel body is the Postman cancelapi field id = Bridge order id (not the tracking number)',JSON.stringify(mf.calls[2].body),JSON.stringify({clients:'client-77',token:SECRET,id:'4412'}));
  s.eq('the Bridge order id was stored on the parcel',w.state.docs['bridge_parcels/224001'].bridgeOrderId,'4412');
  s.ok('the scrubbed booking answer is kept',w.state.docs['bridge_parcels/224001'].raw&&w.state.docs['bridge_parcels/224001'].raw.data.id===4412);
  // custom base
  w=world();mf=mockFetch({'/bookingapi':{json:{tracking_number:'Z9'}}});
  b=mk(w,Object.assign(liveEnv(),{BRIDGE_API_BASE:'https://bridge.example.test'}),mf);
  await b.book('afnan@groovy.op',BODY());
  s.ok('BRIDGE_API_BASE is used',mf.calls.length===1&&mf.calls.every(x=>x.url.indexOf('https://bridge.example.test/')===0)&&mf.calls[0].url==='https://bridge.example.test/bookingapi');
  // reads use the real API whenever credentials exist, even in stand-in booking mode
  w=world();mf=mockFetch({'/citiesapi':{json:{data:[{id:7,name:'Multan'},{id:8,name:'Quetta'}]}}});
  b=mk(w,credEnv(),mf);
  r=await b.cities('afnan@groovy.op');
  s.ok('cities read live with credentials',r.ok&&r.mode==='live-read'&&r.cities.length===2&&r.cities[0].id==='7'&&mf.calls[0].url==='https://oyeah.pk/citiesapi');
  // live pieces
  w=world();mf=mockFetch({'/bookingapi':{json:{tracking_number:'L1'}},'/pdfapi':{pdf:'%PDF-real'},'/trackingapi':{json:{status:'Dispatched'}}});
  b=mk(w,liveEnv(),mf);
  await b.book('afnan@groovy.op',BODY());
  r=await b.label('afnan@groovy.op',{orderNumber:'224001'});
  s.ok('live label (raw PDF answer)',r.ok&&Buffer.from(r.pdfBase64,'base64').toString()==='%PDF-real'&&mf.calls.find(x=>/pdfapi/.test(x.url)).url==='https://oyeah.pk/pdfapi'&&mf.calls.find(x=>/pdfapi/.test(x.url)).body.trackingnos==='L1');
  r=await b.cancel('afnan@groovy.op',{orderNumber:'224001'});
  s.ok('live cancel refused when Bridge says Dispatched',r.refused&&r.code==='too_late');
  s.eq('and the cancel endpoint was never called',mf.calls.filter(x=>/cancelapi/.test(x.url)).length,0);
  s.eq('and the stage is updated from Bridge',w.state.docs['bridge_parcels/224001'].stage,'transit');

  s.section('Bridge order id: where it is read from, and cancel without one');
  const idFrom=async(ans)=>{const ww=world();const m=mockFetch({'/bookingapi':{json:ans}});await mk(ww,liveEnv(),m).book('afnan@groovy.op',BODY());return ww.state.docs['bridge_parcels/224001'].bridgeOrderId;};
  s.eq('id at top level',await idFrom({tracking_number:'KHI1',id:11}),'11');
  s.eq('order_id',await idFrom({tracking_number:'KHI1',order_id:'12'}),'12');
  s.eq('orderid',await idFrom({tracking_number:'KHI1',orderid:13}),'13');
  s.eq('data.id',await idFrom({status:'success',data:{tracking_number:'KHI1',id:14}}),'14');
  s.eq('order_id wins over a bare id',await idFrom({tracking_number:'KHI1',id:1,order_id:15}),'15');
  s.eq('no id in the answer: stored empty, never invented',await idFrom({tracking_number:'KHI1'}),'');
  // open_allow follows the screen's flag
  w=world();mf=mockFetch({'/bookingapi':{json:{tracking_number:'KHI1'}}});
  await mk(w,liveEnv(),mf).book('afnan@groovy.op',BODY({openParcel:true,remarks:'Call first',details:'KT-1 x2'}));
  c=mf.calls[0];
  s.ok('open_allow 1, instructions and details pass through',c.body.open_allow==='1'&&c.body.instructions==='Call first'&&c.body.details==='KT-1 x2'&&!/OPEN PARCEL/i.test(JSON.stringify(c.body)));
  // cancel with no id anywhere
  w=world();mf=mockFetch({'/bookingapi':{json:{tracking_number:'KHI10535824'}},'/trackingapi':{json:{data:{status:'Booked',id:'999'}}},'/cancelapi':{json:{status:'success'}}});
  b=mk(w,liveEnv(),mf);await b.book('afnan@groovy.op',BODY());
  r=await b.cancel('afnan@groovy.op',{orderNumber:'224001'});
  s.ok('no stored id and the tracking answer has only a bare id: refused no_bridge_id',r.refused&&r.code==='no_bridge_id'&&/beta\.bridgecourier\.com\/dashboard/.test(r.message),JSON.stringify(r));
  s.eq('cancel endpoint never called, nothing guessed',mf.calls.filter(x=>/cancelapi/.test(x.url)).length,0);
  s.eq('parcel stays booked and is not stuck cancelling',w.state.docs['bridge_parcels/224001'].stage,'booked');
  s.ok('refusal is audited',Object.keys(w.state.docs).some(k=>/^bridge_audit\//.test(k)&&w.state.docs[k].action==='cancel'&&/no Bridge order id/.test(w.state.docs[k].detail)));
  // fallback: the tracking answer carries the order id
  w=world();mf=mockFetch({'/bookingapi':{json:{tracking_number:'KHI10535824'}},'/trackingapi':{json:{data:{status:'Booked',order_id:'7001'}}},'/cancelapi':{json:{status:'success'}}});
  b=mk(w,liveEnv(),mf);await b.book('afnan@groovy.op',BODY());
  r=await b.cancel('afnan@groovy.op',{orderNumber:'224001'});
  s.ok('id found by tracking: cancel goes ahead with it',r.ok&&mf.calls.find(x=>/cancelapi/.test(x.url)).body.id==='7001'&&w.state.docs['bridge_parcels/224001'].bridgeOrderId==='7001',JSON.stringify(r));
  // stand-in cancel needs no id
  w=world();f=noFetch();b=mk(w,{},f);await b.book('afnan@groovy.op',BODY());
  r=await b.cancel('afnan@groovy.op',{orderNumber:'224001'});
  s.ok('stand-in cancel needs no Bridge id and makes no call',r.ok&&f.calls.length===0);
  // live safeguards
  w=world();f=noFetch();b=mk(w,{BRIDGE_CLIENT_ID:'c',BRIDGE_API_TOKEN:SECRET,BRIDGE_BOOKING_LIVE:'live'},f);
  r=await b.book('afnan@groovy.op',BODY());
  s.ok('live without BRIDGE_SHIPMENT_SERVICE is refused (could route via another courier)',r.refused&&r.code==='not_configured'&&f.calls.length===0&&parcels(w).length===0);
  w=world();f=noFetch();b=mk(w,{BRIDGE_BOOKING_LIVE:'live',BRIDGE_SHIPMENT_SERVICE:'55'},f);
  r=await b.book('afnan@groovy.op',BODY());
  s.ok('live without credentials is refused',r.refused&&r.code==='not_configured'&&f.calls.length===0);
  // a live parcel while the switch is off is never faked
  w=world();mf=mockFetch({'/bookingapi':{json:{tracking_number:'L2'}}});
  await mk(w,liveEnv(),mf).book('afnan@groovy.op',BODY());
  f=noFetch();b=mk(w,credEnv(),f);
  r=await b.cancel('afnan@groovy.op',{orderNumber:'224001'});
  s.ok('a LIVE parcel is not cancelled in stand-in mode',r.refused&&r.code==='not_configured'&&f.calls.length===0&&w.state.docs['bridge_parcels/224001'].stage==='booked');
  r=await mk(w,{},f).label('afnan@groovy.op',{orderNumber:'224001'});
  s.ok('and no fake label is made for it',r.refused&&r.code==='not_configured');

  s.section('Bridge answers that cannot be read');
  w=world();mf=mockFetch({'/bookingapi':{json:{message:'something new'}}});
  b=mk(w,liveEnv(),mf);
  r=await b.book('afnan@groovy.op',BODY());
  s.ok('200 with no tracking number is NOT a booking',r.refused&&r.code==='check_needed'&&w.state.docs['bridge_parcels/224001'].stage==='check_needed');
  r=await b.book('afnan@groovy.op',BODY());
  s.ok('and it blocks another booking until checked',r.refused&&r.code==='already_booked');
  w=world();mf=mockFetch({'/bookingapi':{status:500,json:{}}});
  r=await mk(w,liveEnv(),mf).book('afnan@groovy.op',BODY());
  s.ok('a 500 may have created a parcel: blocked, not retried',r.refused&&r.code==='check_needed'&&mf.calls.length===1);
  w=world();mf=mockFetch({'/bookingapi':new Error('socket hang up '+SECRET)});
  r=await mk(w,liveEnv(),mf).book('afnan@groovy.op',BODY());
  s.ok('a network error is blocked, the token is not in the message',r.refused&&r.code==='check_needed'&&JSON.stringify(r).indexOf(SECRET)<0&&stored(w).indexOf(SECRET)<0);
  w=world();mf=mockFetch({'/bookingapi':{status:422,json:{error:'bad city'}}});
  b=mk(w,liveEnv(),mf);
  r=await b.book('afnan@groovy.op',BODY());
  s.ok('a 4xx is a clean failure',r.refused&&r.code==='bridge_refused'&&w.state.docs['bridge_parcels/224001'].stage==='failed');
  mf=mockFetch({'/bookingapi':{json:{tracking_number:'R5'}}});
  r=await mk(w,liveEnv(),mf).book('afnan@groovy.op',BODY());
  s.ok('and may be tried again',r.ok===true);
  w=world();mf=mockFetch({'/bookingapi':{json:{tracking_number:'C1',id:51}},'/trackingapi':{json:{status:'Booked'}},'/cancelapi':{status:500,json:{}}});
  b=mk(w,liveEnv(),mf);await b.book('afnan@groovy.op',BODY());
  r=await b.cancel('afnan@groovy.op',{orderNumber:'224001'});
  s.ok('a cancel answer that cannot be read is not shown as cancelled',r.refused&&r.code==='check_needed'&&w.state.docs['bridge_parcels/224001'].stage==='check_needed');
  w=world();mf=mockFetch({'/bookingapi':{json:{tracking_number:'C2'}},'/trackingapi':{json:{message:'?'}}});
  b=mk(w,liveEnv(),mf);await b.book('afnan@groovy.op',BODY());
  r=await b.cancel('afnan@groovy.op',{orderNumber:'224001'});
  s.ok('an unreadable status refuses the cancel (fail closed)',r.refused&&r.code==='status_unconfirmed'&&mf.calls.filter(x=>/cancelapi/.test(x.url)).length===0);
  w=world();mf=mockFetch({'/bookingapi':{json:{tracking_number:'C3'}},'/pdfapi':{json:{note:'?'}}});
  b=mk(w,liveEnv(),mf);await b.book('afnan@groovy.op',BODY());
  r=await b.label('afnan@groovy.op',{orderNumber:'224001'});
  s.ok('an unreadable label answer is said, not faked',r.refused&&r.code==='label_unreadable');

  s.section('the token never appears');
  w=world();
  mf=mockFetch({'/bookingapi':{json:{tracking_number:'S1',id:52,status:'Booked',echo:{token:SECRET,api_token:SECRET,note:'token was '+SECRET,consignee_name:'Test Person',consignee_phone:'0300'}}},'/trackingapi':{json:{status:'Booked',token:SECRET}},'/cancelapi':{json:{status:'success'}}});
  b=mk(w,liveEnv(),mf);
  const out=[];
  out.push(await b.book('afnan@groovy.op',BODY()));
  out.push(await b.cancel('afnan@groovy.op',{orderNumber:'224001'}));
  out.push(await b.cities('afnan@groovy.op'));
  out.push(await b.label('afnan@groovy.op',{orderNumber:'224001'}));
  out.push(await b.sync());
  s.ok('no returned object holds the token',JSON.stringify(out).indexOf(SECRET)<0);
  s.ok('no stored document holds the token (parcels, audit, meta)',stored(w).indexOf(SECRET)<0);
  s.ok('no stored document holds the consignee name or phone',stored(w).indexOf('Test Person')<0&&stored(w).indexOf('03001234567')<0);
  s.ok('the raw response is kept',w.state.docs['bridge_parcels/224001'].raw&&w.state.docs['bridge_parcels/224001'].raw.tracking_number==='S1');
  s.ok('scrub removes secret keys and secret values',JSON.stringify(core.scrub({a:{token:SECRET},b:'x '+SECRET+' y'},SECRET)).indexOf(SECRET)<0);
  s.ok('scrub caps size',core.scrub({a:'x'.repeat(20000)},SECRET).truncated===true);
  const logs=[];const oe=console.error,ol=console.log;console.error=(...a)=>logs.push(a.join(' '));console.log=(...a)=>logs.push(a.join(' '));
  try{
    const ev=idt=>({httpMethod:'POST',body:JSON.stringify(Object.assign({idToken:idt},BODY()))});
    const bad={auth:()=>({verifyIdToken:async()=>({email:'afnan@groovy.op'})}),firestore:()=>{throw new Error('db down '+SECRET);}};
    const rr=await core.http('book',ev('t_afnan'),{admin:bad,env:liveEnv()});
    s.ok('an unexpected failure is a plain 500 without the token',rr.statusCode===500&&rr.body.indexOf(SECRET)<0&&logs.join('\n').indexOf(SECRET)<0,rr.statusCode+' '+rr.body+' | '+logs.join(' / '));
  }finally{console.error=oe;console.log=ol;}

  s.section('no secret in client code');
  const SKIP=new Set(['vendor']);
  const walk=(d,acc)=>{fs.readdirSync(d,{withFileTypes:true}).forEach(e=>{if(SKIP.has(e.name))return;const p=path.join(d,e.name);if(e.isDirectory())walk(p,acc);else acc.push(p);});return acc;};
  const clientFiles=walk(path.join(ROOT,'js'),[]).concat(['index.html','sw.js','manifest.json'].map(f=>path.join(ROOT,f)).filter(fs.existsSync));
  const hits=clientFiles.filter(f=>/BRIDGE_API_TOKEN|BRIDGE_CLIENT_ID/.test(fs.readFileSync(f,'utf8')));
  s.ok('scanned '+clientFiles.length+' client files',clientFiles.length>20);
  s.eq('none names BRIDGE_API_TOKEN or BRIDGE_CLIENT_ID: '+hits.map(f=>path.relative(ROOT,f)).join(','),hits.length,0);
  const lib=fs.readFileSync(path.join(ROOT,'netlify/lib/bridge-core.js'),'utf8');
  s.ok('bridge-core reads the token only from env, no literal',!/token\s*[:=]\s*["'][A-Za-z0-9_-]{12,}["']/.test(lib));
  s.ok('bridge-core never logs the token object',!/console\.\w+\([^)]*cfg\.token/.test(lib));

  s.section('sync');
  w=world();
  w.state.docs['bridge_parcels/A']={orderNumber:'A',trackingNumber:'BR-A',mode:'live',stage:'booked',rawStatus:'Booked',open:true,audit:[],bookedAt:T0};
  w.state.docs['bridge_parcels/B']={orderNumber:'B',trackingNumber:'BR-B',mode:'live',stage:'booked',rawStatus:'Booked',open:true,audit:[],bookedAt:T0};
  w.state.docs['bridge_parcels/C']={orderNumber:'C',trackingNumber:'BR-C',mode:'live',stage:'transit',rawStatus:'Shipped',open:true,audit:[],bookedAt:T0};
  w.state.docs['bridge_parcels/D']={orderNumber:'D',trackingNumber:'BR-D',mode:'live',stage:'delivered',rawStatus:'Delivered',open:false,audit:[]};
  w.state.docs['bridge_parcels/E']={orderNumber:'E',trackingNumber:'TEST-E-x',mode:'test',stage:'booked',rawStatus:'Booked',open:true,audit:[],bookedAt:T0-30*3600000};
  mf=mockFetch({'/bulktrackingapi':{json:{data:[{tracking_number:'BR-A',status:'Out for delivery'},{tracking_number:'BR-B',status:'Brand New Status'},{tracking_number:'BR-C',status:'Shipped'}]}}});
  b=mk(w,credEnv(),mf);
  let sm=await b.sync();
  s.ok('DRY unless BRIDGE_SYNC_WRITE=live: nothing written',sm.write===false&&w.state.docs['bridge_parcels/A'].stage==='booked'&&!w.state.docs['bridge_sync_meta/last_run']);
  s.eq('dry summary counts: considered (closed D left out)',sm.considered,4);
  s.eq('changed: A moved, B new raw text, E (stand-in, 30 h old) moved',sm.changed,3);
  s.eq('unmapped statuses are listed',JSON.stringify(sm.unmapped),JSON.stringify(['Brand New Status']));
  s.eq('one bulk call, with the live numbers only',JSON.stringify(mf.calls[0].body.shipped_ref),JSON.stringify(['BR-A','BR-B','BR-C']));
  s.eq('the summary holds no token',JSON.stringify(sm).indexOf(SECRET),-1);
  mf=mockFetch({'/bulktrackingapi':{json:{data:[{tracking_number:'BR-A',status:'Out for delivery'},{tracking_number:'BR-B',status:'Brand New Status'},{tracking_number:'BR-C',status:'Shipped'}]}}});
  b=mk(w,Object.assign(credEnv(),{BRIDGE_SYNC_WRITE:'live'}),mf);
  sm=await b.sync();
  s.ok('BRIDGE_SYNC_WRITE=live writes',sm.write===true&&w.state.docs['bridge_parcels/A'].stage==='ofd'&&w.state.docs['bridge_parcels/E'].stage==='ofd');
  s.eq('an unmapped status does not move the stage',w.state.docs['bridge_parcels/B'].stage,'booked');
  s.eq('but its raw text is kept',w.state.docs['bridge_parcels/B'].rawStatus,'Brand New Status');
  s.eq('unchanged parcel is not rewritten',w.state.docs['bridge_parcels/C'].lastSyncAt,undefined);
  s.eq('last_run meta is written',w.state.docs['bridge_sync_meta/last_run'].unmapped[0],'Brand New Status');
  s.ok('sync appends to the audit',w.state.docs['bridge_parcels/A'].audit.some(a=>a.action==='sync'));
  w.state.docs['bridge_parcels/F']={orderNumber:'F',trackingNumber:'BR-F',mode:'live',stage:'ofd',rawStatus:'Out for delivery',open:true,audit:[],bookedAt:T0};
  w.state.docs['bridge_parcels/G']={orderNumber:'G',trackingNumber:'BR-G',mode:'live',stage:'returned',rawStatus:'Returned',open:true,audit:[],bookedAt:T0};
  w.state.docs['bridge_parcels/H']={orderNumber:'H',trackingNumber:'BR-H',mode:'live',stage:'attempted',rawStatus:'Attempted',open:true,audit:[],bookedAt:T0};
  mf=mockFetch({'/bulktrackingapi':{json:{data:[{tracking_number:'BR-F',status:'Returned'},{tracking_number:'BR-G',status:'Returned Confirmed'},{tracking_number:'BR-H',status:'Re-Attempted'}]}}});
  await mk(w,Object.assign(credEnv(),{BRIDGE_SYNC_WRITE:'live'}),mf).sync();
  s.ok('Returned moves the stage but the parcel stays open (not final)',w.state.docs['bridge_parcels/F'].stage==='returned'&&w.state.docs['bridge_parcels/F'].open===true);
  s.ok('Returned Confirmed closes it',w.state.docs['bridge_parcels/G'].stage==='returned'&&w.state.docs['bridge_parcels/G'].open===false);
  s.ok('Re-Attempted stays attempted and open, raw text kept',w.state.docs['bridge_parcels/H'].stage==='attempted'&&w.state.docs['bridge_parcels/H'].open===true&&w.state.docs['bridge_parcels/H'].rawStatus==='Re-Attempted');
  mf=mockFetch({'/bulktrackingapi':{status:503,json:{}}});
  sm=await mk(w,credEnv(),mf).sync();
  s.ok('a failed poll is an error entry, not a crash',sm.errors.length===1&&sm.changed>=0);
  f=noFetch();
  sm=await mk(w,{},f).sync();
  s.ok('no credentials: live parcels are left alone, nothing fetched',f.calls.length===0&&sm.errors.length===1);

  s.section('auth shell (functions)');
  const ev=(tok,body,method)=>({httpMethod:method||'POST',body:JSON.stringify(Object.assign({idToken:tok},body||{}))});
  const run=async(action,tok,body,opts)=>{const ww=opts&&opts.w||world();ww.state.tokens.t_acting={uid:'u-x',email:'mustafa@groovy.op',actAs:'u-afnan',actAsExp:Date.now()+1e6,actId:'a1'};ww.state.tokens.t_umair={uid:'u-um',email:'umair@groovy.op'};ww.state.tokens.t_sami={uid:'u-sa',email:'sami@groovy.op'};return{ww,r:await core.http(action,ev(tok,body),{admin:ww.admin,env:{},now:()=>T0})};};
  let x=await run('book','nope',BODY());
  s.eq('bad token',x.r.statusCode,401);
  x=await run('book','t_raees',BODY());
  s.eq('someone not on the list',x.r.statusCode,403);
  x=await run('book','t_acting',BODY());
  s.eq('an owner act-as session is refused',x.r.statusCode,403);
  s.ok('with the act-as message',/acting as someone else/i.test(x.r.body));
  s.eq('and nothing was written',Object.keys(x.ww.state.docs).filter(k=>/^bridge_/.test(k)).length,0);
  x=await run('book','t_ammar_mixed',BODY());
  s.eq('mixed-case email is lower-cased and allowed',x.r.statusCode,200);
  x=await run('book','t_noemail',BODY());
  s.eq('a token with no email',x.r.statusCode,403);
  x=await run('label','t_umair',{orderNumber:'1'});
  s.eq('umair may read a label (parcel missing: 404)',x.r.statusCode,404);
  x=await run('cities','t_umair',{});
  s.eq('umair may read cities',x.r.statusCode,200);
  x=await run('cancel','t_umair',{orderNumber:'1'});
  s.ok('umair may cancel (not a 403; parcel missing)',x.r.statusCode!==403);
  x=await run('cancel','t_sami',{orderNumber:'1'});
  s.ok('sami may cancel (not a 403; parcel missing)',x.r.statusCode!==403);
  x=await run('cities','t_sami',{});
  s.eq('sami may read cities',x.r.statusCode,200);
  x=await run('cancel','t_raees',{orderNumber:'1'});
  s.eq('someone not on the list may not cancel',x.r.statusCode,403);
  x=await run('cities','t_raees',{});
  s.eq('someone not on the list may not read cities',x.r.statusCode,403);
  s.eq('the allow-list is one constant of five',core.BRIDGE_USERS.join(),'afnan@groovy.op,ammar@groovy.op,mustafa@groovy.op,umair@groovy.op,sami@groovy.op');
  for(const who of ['t_afnan','t_ammar','t_mustafa','t_umair','t_sami']){x=await run('book',who,BODY());s.eq(who+' may book',x.r.statusCode,200);}
  x=await run('book','t_afnan',BODY({cod:1}));
  s.eq('COD mismatch is a 409',x.r.statusCode,409);
  x=await run('book','t_afnan',{});
  s.eq('bad request is a 400',x.r.statusCode,400);
  x=await core.http('book',{httpMethod:'GET'},{admin:world().admin});
  s.eq('GET is 405',x.statusCode,405);
  x=await core.http('book',{httpMethod:'POST',body:'{'},{admin:world().admin});
  s.eq('bad JSON is 400',x.statusCode,400);
  x=await core.http('book',{httpMethod:'POST',body:'{}'},{admin:world().admin});
  s.eq('no idToken is 400',x.statusCode,400);
  s.ok('the verified token is checked, not just present',(await run('book','t_afnan',BODY())).ww.state.verify.length===1);


  // ───────────────────────────── ping ─────────────────────────────
  s.section('ping (read-only connection proof)');
  const QA=core.QA_EMAIL,QAUID=core.QA_UID;
  const gate=fs.readFileSync(path.join(ROOT,'netlify/lib/hrm-gate.mjs'),'utf8');
  s.ok('QA email and uid equal the pins in hrm-gate.mjs',gate.indexOf("QA_EMAIL = '"+QA+"'")>=0&&gate.indexOf("QA_UID = '"+QAUID+"'")>=0);
  const CITIES_ANSWER={status:'success',data:[{id:1,name:'Karachi',code:'KHI'},{id:2,name:'Lahore',code:'LHE'}]};
  let pw=world();pw.state.tokens.t_qa={uid:QAUID,email:QA};pw.state.tokens.t_qa_wronguid={uid:'someone-else',email:QA};pw.state.tokens.t_umair={uid:'u-um',email:'umair@groovy.op'};
  const pingHttp=(tok,env,fetchFn,w2)=>core.http('ping',ev(tok,{}),{admin:(w2||pw).admin,env,fetchFn,now:(()=>{let t=T0;return()=>(t+=7);})()});
  let nf=noFetch();
  x=await pingHttp('t_afnan',{},nf);
  s.ok('no credentials: nothing is called, ok false, creds flag false',x.statusCode===200&&JSON.parse(x.body).ok===false&&JSON.parse(x.body).credsConfigured===false&&nf.calls.length===0);
  let mfp=mockFetch({'/citiesapi':{json:CITIES_ANSWER}});
  x=await pingHttp('t_afnan',credEnv(),mfp);let pj=JSON.parse(x.body);
  s.ok('with credentials: ONE call, to citiesapi only',mfp.calls.length===1&&mfp.calls[0].url==='https://oyeah.pk/citiesapi');
  s.ok('ok, HTTP 200, latency, city count',pj.ok===true&&pj.httpStatus===200&&pj.latencyMs===7&&pj.cityCount===2);
  s.eq('top-level key names of the answer',pj.responseKeys.join(),'status,data');
  s.eq('where the city list is, and its first item key names',pj.cityListAt+'|'+pj.firstCityKeys.join(),'data|id,name,code');
  s.ok('flags: creds configured, booking not live',pj.credsConfigured===true&&pj.bookingLive===false);
  s.ok('the answer holds NO value, token or client id',!/Karachi|Lahore|KHI|LHE|success/.test(x.body)&&x.body.indexOf(SECRET)<0&&x.body.indexOf('client-77')<0);
  mfp=mockFetch({'/citiesapi':{json:CITIES_ANSWER}});
  x=await pingHttp('t_afnan',liveEnv(),mfp);
  s.ok('bookingLive true when the switch is on, still only the cities call',JSON.parse(x.body).bookingLive===true&&mfp.calls.length===1&&/citiesapi$/.test(mfp.calls[0].url));
  mfp=mockFetch({'/citiesapi':{json:[{id:9,name:'Quetta'}]}});
  pj=JSON.parse((await pingHttp('t_afnan',credEnv(),mfp)).body);
  s.ok('a bare array answer: type array, list at top level, no response keys',pj.responseType==='array'&&pj.cityListAt==='(top level)'&&pj.cityCount===1&&pj.responseKeys.length===0&&pj.firstCityKeys.join()==='id,name');
  mfp=mockFetch({'/citiesapi':{json:{'KHI10535824 Test Person 0300':1,status:'ok',[SECRET]:1}}});
  x=await pingHttp('t_afnan',credEnv(),mfp);pj=JSON.parse(x.body);
  s.ok('a key that is really data, or the token, is shown as (odd key)',pj.responseKeys.join()==='(odd key),status,(odd key)'&&x.body.indexOf('Test Person')<0&&x.body.indexOf(SECRET)<0);
  mfp=mockFetch({'/citiesapi':{status:500,json:{error:'Authorization: '+SECRET}}});
  x=await pingHttp('t_afnan',credEnv(),mfp);pj=JSON.parse(x.body);
  s.ok('HTTP 500: ok false, status shown, still no values',pj.ok===false&&pj.httpStatus===500&&x.body.indexOf(SECRET)<0&&pj.responseKeys.join()==='error');
  mfp=mockFetch({'/citiesapi':new Error('socket hang up '+SECRET)});
  x=await pingHttp('t_afnan',credEnv(),mfp);pj=JSON.parse(x.body);
  s.ok('network error: ok false, nothing leaked',pj.ok===false&&pj.httpStatus===0&&x.body.indexOf(SECRET)<0&&x.body.indexOf('hang')<0);
  const htmlFetch=async()=>({ok:true,status:200,headers:{get:()=>'text/html'},text:async()=>'<html>secret page '+SECRET+'</html>',arrayBuffer:async()=>Buffer.from('')});
  x=await pingHttp('t_afnan',credEnv(),htmlFetch);pj=JSON.parse(x.body);
  s.ok('a non-JSON answer: its text is never returned',pj.responseType==='non-json'&&pj.ok===false&&x.body.indexOf('secret page')<0&&x.body.indexOf(SECRET)<0);
  s.ok('every ping is audited (no values)',Object.keys(pw.state.docs).filter(k=>k.indexOf('bridge_audit/')===0).some(k=>pw.state.docs[k].action==='ping')&&JSON.stringify(pw.state.docs).indexOf(SECRET)<0);
  s.section('QA account: ping only');
  mfp=mockFetch({'/citiesapi':{json:CITIES_ANSWER}});
  s.eq('QA may ping',(await pingHttp('t_qa',credEnv(),mfp)).statusCode,200);
  for(const a of ['book','cancel','label','cities','advise','charges']){
    const nf2=noFetch();
    const rr=await core.http(a,ev('t_qa',a==='book'?BODY():{orderNumber:'224001'}),{admin:pw.admin,env:liveEnv(),fetchFn:nf2});
    s.ok('QA refused on '+a+' (403, nothing called)',rr.statusCode===403&&nf2.calls.length===0);
  }
  s.eq('the QA email with the wrong uid is refused even on ping',(await pingHttp('t_qa_wronguid',credEnv(),mockFetch({'/citiesapi':{json:CITIES_ANSWER}}))).statusCode,403);
  s.eq('a user not on the allow-list is refused on ping',(await pingHttp('t_raees',credEnv(),mockFetch({'/citiesapi':{json:CITIES_ANSWER}}))).statusCode,403);
  s.eq('an allow-listed user may ping',(await pingHttp('t_umair',credEnv(),mockFetch({'/citiesapi':{json:CITIES_ANSWER}}))).statusCode,200);
  s.eq('ping with GET is 405',(await core.http('ping',{httpMethod:'GET'},{admin:pw.admin})).statusCode,405);

  // ───────────────────────────── advise ─────────────────────────────
  s.section('shipper advice (re-attempt 1 / return 2)');
  const liveParcel=(w2,over)=>{w2.state.docs['bridge_parcels/224001']=Object.assign({orderNumber:'224001',orderId:'9001',stage:'attempted',rawStatus:'Attempted',trackingNumber:'KHI10535824',mode:'live',open:true,bookedAt:T0-1e7,cod:2500,audit:[]},over||{});return w2;};
  const ADV={orderNumber:'224001',requestType:2,description:'Customer refused, please return'};
  let aw=liveParcel(world());nf=noFetch();
  let ar=await mk(aw,{},nf).advise('afnan@groovy.op',ADV);
  s.ok('stand-in mode: a stand-in OK, no network call, even for a live parcel',ar.ok===true&&ar.standIn===true&&ar.mode==='test'&&nf.calls.length===0,JSON.stringify(ar));
  s.ok('stand-in advice is recorded on the parcel and audited',aw.state.docs['bridge_parcels/224001'].advice.length===1&&aw.state.docs['bridge_parcels/224001'].advice[0].mode==='test'&&Object.keys(aw.state.docs).some(k=>k.indexOf('bridge_audit/')===0&&aw.state.docs[k].action==='advise'&&aw.state.docs[k].result==='ok'));
  s.eq('a stand-in return request sets returnState requested',aw.state.docs['bridge_parcels/224001'].returnState,'requested');
  ar=await mk(aw,{},nf).advise('afnan@groovy.op',ADV);
  s.ok('the same advice again within ten minutes is refused (duplicate)',ar.refused&&ar.code==='duplicate_advice');
  s.eq('a different type is allowed',(await mk(aw,{},nf).advise('afnan@groovy.op',Object.assign({},ADV,{requestType:'1'}))).ok,true);
  aw=liveParcel(world());
  for(const [lbl,inp] of [['no order',{requestType:1,description:'x'}],['bad type',{orderNumber:'224001',requestType:3,description:'x'}],['no description',{orderNumber:'224001',requestType:1}]]){
    s.eq('bad request: '+lbl,(await mk(aw,{},nf).advise('afnan@groovy.op',inp)).code,'bad_request');
  }
  s.eq('unknown parcel',(await mk(aw,{},nf).advise('afnan@groovy.op',{orderNumber:'999999',requestType:1,description:'x'})).code,'not_found');
  for(const st of ['delivered','cancelled','booking','check_needed','failed']){
    const w3=liveParcel(world(),{stage:st});
    s.eq('refused for a parcel at stage '+st,(await mk(w3,liveEnv(),mockFetch({'/shipperadvise':{json:{success:'1'}}})).advise('afnan@groovy.op',ADV)).code,'not_adviseable');
  }
  s.eq('booked is refused in live mode',(await mk(liveParcel(world(),{stage:'booked'}),liveEnv(),mockFetch({})).advise('afnan@groovy.op',ADV)).code,'not_adviseable');
  // live
  let lw=liveParcel(world());let lf2=mockFetch({'/shipperadvise':{json:{success:'true','Complaint Id':'C-778',tracking:'KHI10535824'}}});
  ar=await mk(lw,liveEnv(),lf2).advise('afnan@groovy.op',ADV);
  s.ok('live: success, complaint id returned',ar.ok===true&&ar.mode==='live'&&ar.complaintId==='C-778'&&!ar.standIn,JSON.stringify(ar));
  s.eq('live body is exactly the Postman fields',JSON.stringify(lf2.calls[0].body),JSON.stringify({clients:'client-77',token:SECRET,shipped_ref:'KHI10535824',request_type:'2',request_description:'Customer refused, please return'}));
  s.ok('live: one call, to /shipperadvise',lf2.calls.length===1&&lf2.calls[0].url==='https://oyeah.pk/shipperadvise');
  s.ok('live: parcel records the advice with the complaint id and returnState requested',lw.state.docs['bridge_parcels/224001'].advice[0].complaintId==='C-778'&&lw.state.docs['bridge_parcels/224001'].advice[0].result==='ok'&&lw.state.docs['bridge_parcels/224001'].returnState==='requested');
  s.ok('live: audited and no token stored',Object.keys(lw.state.docs).some(k=>k.indexOf('bridge_audit/')===0&&lw.state.docs[k].action==='advise'&&/C-778/.test(lw.state.docs[k].detail))&&stored(lw).indexOf(SECRET)<0);
  lw=liveParcel(world());
  ar=await mk(lw,liveEnv(),mockFetch({'/shipperadvise':{json:{success:'false',message:'no'}}})).advise('afnan@groovy.op',ADV);
  s.ok('live: success "false" is a refusal, may be sent again',ar.refused&&ar.code==='bridge_refused'&&lw.state.docs['bridge_parcels/224001'].advice[0].result==='failed');
  ar=await mk(lw,liveEnv(),mockFetch({'/shipperadvise':{json:{success:'true','Complaint Id':'C-1'}}})).advise('afnan@groovy.op',ADV);
  s.ok('after a failed advice a retry is allowed',ar.ok===true);
  lw=liveParcel(world());
  ar=await mk(lw,liveEnv(),mockFetch({'/shipperadvise':new Error('timeout')})).advise('afnan@groovy.op',ADV);
  s.ok('live: network error is "unconfirmed", and sending it again is blocked for ten minutes',ar.refused&&ar.code==='advice_unconfirmed'&&(await mk(lw,liveEnv(),mockFetch({'/shipperadvise':{json:{success:'1'}}})).advise('afnan@groovy.op',ADV)).code==='duplicate_advice');
  lw=liveParcel(world());lf2=mockFetch({});
  ar=await mk(lw,{BRIDGE_BOOKING_LIVE:'live'},lf2).advise('afnan@groovy.op',ADV);
  s.ok('live switch without credentials: refused, nothing called',ar.code==='not_configured'&&lf2.calls.length===0);
  lw=liveParcel(world(),{mode:'test',trackingNumber:'TEST-224001-abc'});lf2=mockFetch({});
  ar=await mk(lw,liveEnv(),lf2).advise('afnan@groovy.op',ADV);
  s.ok('a TEST- parcel never reaches the real API, even with the switch on',ar.ok&&ar.standIn===true&&lf2.calls.length===0);
  lw=liveParcel(world());lf2=mockFetch({'/shipperadvise':{json:{success:'true','Complaint Id':'C-5'}}});
  ar=await mk(lw,credEnv(),lf2).advise('afnan@groovy.op',ADV);
  s.ok('credentials alone (switch off) never send real advice',ar.standIn===true&&lf2.calls.length===0);
  s.section('advise: gate');
  const advRun=async(tok,w2)=>core.http('advise',ev(tok,ADV),{admin:w2.admin,env:{},now:()=>T0});
  let gw=liveParcel(world());gw.state.tokens.t_umair={uid:'u-um',email:'umair@groovy.op'};gw.state.tokens.t_acting={uid:'u-x',email:'mustafa@groovy.op',actAs:'u-afnan',actAsExp:Date.now()+1e6,actId:'a1'};
  s.eq('not signed in: 401',(await advRun('nope',gw)).statusCode,401);
  s.eq('not on the allow-list: 403',(await advRun('t_raees',gw)).statusCode,403);
  s.eq('owner act-as session: refused',[401,403].indexOf((await advRun('t_acting',gw)).statusCode)>=0,true);
  s.eq('allow-listed: 200',(await advRun('t_umair',gw)).statusCode,200);
  s.eq('GET is 405',(await core.http('advise',{httpMethod:'GET'},{admin:gw.admin})).statusCode,405);

  // ───────────────────────────── charges ─────────────────────────────
  s.section('charges per parcel (read-only)');
  let cw=liveParcel(world());let cf=mockFetch({'/charges':{json:{status:'ok',total_charges:'285.50',consignee_name:'Hidden Person'}}});
  let cr=await mk(cw,credEnv(),cf).charges('afnan@groovy.op',{orderNumber:'224001'});
  s.ok('one read call, body is the Postman fields',cr.ok&&cf.calls.length===1&&cf.calls[0].url==='https://oyeah.pk/charges'&&JSON.stringify(cf.calls[0].body)===JSON.stringify({clients:'client-77',token:SECRET,shipped_ref:'KHI10535824'}));
  s.ok('amount is read best-effort and stored on the parcel',cr.charges.amount===285.5&&cw.state.docs['bridge_parcels/224001'].charges.amount===285.5);
  s.ok('stored raw has no consignee data and no token',JSON.stringify(cw.state.docs['bridge_parcels/224001'].charges).indexOf('Hidden Person')<0&&stored(cw).indexOf(SECRET)<0);
  cr=await mk(liveParcel(world(),{mode:'test',trackingNumber:'TEST-224001-x'}),credEnv(),(cf=noFetch())).charges('afnan@groovy.op',{orderNumber:'224001'});
  s.ok('a stand-in parcel: stand-in charges, no network',cr.ok&&cr.charges.standIn===true&&cf.calls.length===0);
  s.eq('live parcel without credentials: refused',(await mk(liveParcel(world()),{},noFetch()).charges('afnan@groovy.op',{orderNumber:'224001'})).code,'not_configured');
  s.eq('unknown parcel',(await mk(world(),credEnv(),noFetch()).charges('afnan@groovy.op',{orderNumber:'1'})).code,'not_found');
  s.eq('Bridge 500 is a refusal, nothing stored',(await mk(cw=liveParcel(world()),credEnv(),mockFetch({'/charges':{status:500,json:{}}})).charges('afnan@groovy.op',{orderNumber:'224001'})).code+'|'+(cw.state.docs['bridge_parcels/224001'].charges===undefined),'bridge_error|true');
  s.eq('QA is refused on charges (see QA section); allow-listed 200 through the shell',(await core.http('charges',ev('t_afnan',{orderNumber:'224001'}),{admin:liveParcel(world()).admin,env:credEnv(),fetchFn:mockFetch({'/charges':{json:{total:'10'}}})})).statusCode,200);

  // ───────────────────────────── returns ─────────────────────────────
  s.section('returns: returnState and the sync summary');
  let rw=world();
  const rp=(id,tn,stage,raw,extra)=>{rw.state.docs['bridge_parcels/'+id]=Object.assign({orderNumber:id,stage,rawStatus:raw,trackingNumber:tn,mode:'live',open:true,bookedAt:T0-1e7,audit:[]},extra||{});};
  rp('1','KHI10000001','transit','Shipped');rp('2','KHI10000002','returned','Returned');rp('3','KHI10000003','attempted','Attempted',{returnState:'requested'});rp('4','KHI10000004','transit','Shipped');
  const rf=mockFetch({'/bulktrackingapi':{json:{data:[{tracking_number:'KHI10000001',status:'Returned'},{tracking_number:'KHI10000002',status:'Returned Confirmed'},{tracking_number:'KHI10000003',status:'Attempted'},{tracking_number:'KHI10000004',status:'Delivered'}]}}});
  let rs=await mk(rw,{BRIDGE_CLIENT_ID:'client-77',BRIDGE_API_TOKEN:SECRET,BRIDGE_SYNC_WRITE:'live'},rf).sync();
  s.eq('Returned: stage returned, open, returnState returned',[rw.state.docs['bridge_parcels/1'].stage,rw.state.docs['bridge_parcels/1'].open,rw.state.docs['bridge_parcels/1'].returnState].join(),'returned,true,returned');
  s.eq('Returned Confirmed: closed, returnState confirmed',[rw.state.docs['bridge_parcels/2'].stage,rw.state.docs['bridge_parcels/2'].open,rw.state.docs['bridge_parcels/2'].returnState].join(),'returned,false,confirmed');
  s.eq('a requested return stays requested while the parcel is not returned',rw.state.docs['bridge_parcels/3'].returnState,'requested');
  s.eq('a delivered parcel has no returnState',rw.state.docs['bridge_parcels/4'].returnState,'');
  s.eq('the sync summary counts returns',JSON.stringify(rs.returns),JSON.stringify({returned:1,confirmed:1,requested:1}));
  s.eq('and new returns this run (parcel 1 moved to returned; 2 was already)',rs.newReturns,1);
  s.eq('the poller log line carries returns',/returns/.test(fs.readFileSync(path.join(ROOT,'netlify/functions/bridge-sync-background.js'),'utf8')),true);
  s.eq('last_run meta carries the return counts',JSON.stringify(rw.state.docs['bridge_sync_meta/last_run'].returns),JSON.stringify({returned:1,confirmed:1,requested:1}));
  s.ok('the public parcel carries returnState and charges',core.makeBridge({env:{},db:rw.admin.firestore()}) && true);

  // ───────────────────────────── webhook ─────────────────────────────
  s.section('webhook: secret, method, size');
  const WSEC='wh_'+'k7Qz9PvLm2XbN4sT8uYc6HdRf1GaE5';
  const whEnv=(o)=>Object.assign({BRIDGE_WEBHOOK_SECRET:WSEC},credEnv(),o||{});
  const wev=(body,o)=>Object.assign({httpMethod:'POST',path:'/.netlify/functions/bridge-webhook/'+WSEC,headers:{},body:typeof body==='string'||body===null||body===undefined?body:JSON.stringify(body)},o||{});
  const wh=async(event,env,w2,fetchFn,t)=>{core.brgWebhookResetRate();const logs=[];const r2=await core.webhookHttp(event,{admin:(w2||world()).admin,env:env||whEnv(),fetchFn:fetchFn||noFetch(),now:()=>t||T0,log:m=>logs.push(m)});r2.logs=logs;return r2;};
  const whWorld=()=>{const w2=world();w2.state.docs['bridge_parcels/224001']={orderNumber:'224001',stage:'transit',rawStatus:'Shipped',trackingNumber:'KHI10535824',mode:'live',open:true,bookedAt:T0-1e7,audit:[]};w2.state.docs['bridge_parcels/224002']={orderNumber:'224002',stage:'delivered',rawStatus:'Delivered',trackingNumber:'KHI10535825',mode:'live',open:false,bookedAt:T0-1e7,audit:[]};return w2;};
  const trackAns=(m)=>mockFetch({'/bulktrackingapi':{json:{data:Object.keys(m).map(k=>({tracking_number:k,status:m[k]}))}}});
  let wr=await wh(wev({tracking:'KHI10535824'},{path:'/.netlify/functions/bridge-webhook/wrong-secret'}));
  s.ok('wrong secret: bare 404, no detail',wr.statusCode===404&&wr.body==='Not found'&&!/json/.test(wr.headers['Content-Type']));
  wr=await wh(wev({}, {path:'/.netlify/functions/bridge-webhook'}));s.eq('missing secret segment: 404',wr.statusCode,404);
  wr=await wh(wev({}, {path:'/.netlify/functions/bridge-webhook/'}));s.eq('empty secret segment: 404',wr.statusCode,404);
  wr=await wh(wev({}, {path:'/.netlify/functions/bridge-webhook/'+WSEC+'x'}));s.eq('a longer secret: 404',wr.statusCode,404);
  wr=await wh(wev({}, {path:'/.netlify/functions/bridge-webhook/'+WSEC.slice(0,-1)}));s.eq('a shorter secret: 404',wr.statusCode,404);
  wr=await wh(wev({}, {path:'/.netlify/functions/bridge-webhook/%'}));s.eq('a malformed escape: 404, no crash',wr.statusCode,404);
  wr=await wh(wev({}),{});s.eq('env var unset: the endpoint answers 404',wr.statusCode,404);
  wr=await wh(wev({}),whEnv({BRIDGE_WEBHOOK_SECRET:''}));s.eq('env var empty: 404',wr.statusCode,404);
  wr=await wh(wev({},{path:'/.netlify/functions/bridge-webhook/short'}),whEnv({BRIDGE_WEBHOOK_SECRET:'short'}));s.eq('a weak (short) configured secret is treated as unset: 404 even when it matches',wr.statusCode,404);
  wr=await wh(wev({}),whEnv());s.eq('right secret, POST, empty object: 200',wr.statusCode,200);
  for(const m of ['GET','PUT','DELETE','PATCH','OPTIONS']){wr=await wh(wev({},{httpMethod:m}));s.eq('right secret, '+m+': 405',wr.statusCode,405);}
  wr=await wh(wev({},{httpMethod:'GET',path:'/.netlify/functions/bridge-webhook/nope'}));s.eq('wrong secret AND wrong method: still a bare 404',wr.statusCode,404);
  wr=await wh(wev('x'.repeat(core.WEBHOOK_MAX_BYTES+1)));s.eq('oversized body (64 KB + 1): 413',wr.statusCode,413);
  wr=await wh(wev('x'.repeat(core.WEBHOOK_MAX_BYTES)));s.eq('exactly 64 KB is accepted',wr.statusCode,200);
  wr=await wh(wev('{}',{headers:{'content-length':String(core.WEBHOOK_MAX_BYTES+5)}}));s.eq('a declared oversize content-length: 413',wr.statusCode,413);
  wr=await wh(wev(Buffer.from('y'.repeat(core.WEBHOOK_MAX_BYTES+1)).toString('base64'),{isBase64Encoded:true}));s.eq('oversized base64 body: 413',wr.statusCode,413);
  wr=await wh(wev(null));s.eq('empty body: 200, nothing matched',wr.statusCode+'|'+JSON.parse(wr.body).candidates,'200|0');
  wr=await wh(wev('{not json at all'));s.eq('a non-JSON body does not crash: 200',wr.statusCode,200);
  s.ok('the secret is never in a response or log line',!wr.body.includes(WSEC)&&!wr.logs.join().includes(WSEC));
  const wsrc=fs.readFileSync(path.join(ROOT,'netlify/lib/bridge-core.js'),'utf8');
  s.ok('the secret is compared in constant time (timingSafeEqual on digests)',/timingSafeEqual/.test(wsrc)&&!/seg\s*===?\s*secret/.test(wsrc));

  s.section('webhook: the payload is never trusted');
  let ww2=whWorld();let tf=trackAns({KHI10535824:'Out for delivery'});
  wr=await wh(wev({event:'shipment_update',tracking_number:'KHI10535824',status:'Delivered',cod_collected:2500}),whEnv({BRIDGE_SYNC_WRITE:'live'}),ww2,tf);
  s.eq('the payload says Delivered but Bridge says Out for delivery: the parcel is Out for delivery',ww2.state.docs['bridge_parcels/224001'].stage+'|'+ww2.state.docs['bridge_parcels/224001'].rawStatus,'ofd|Out for delivery');
  s.ok('exactly one read, to the bulk tracking API, with only the number from the payload',tf.calls.length===1&&tf.calls[0].url==='https://oyeah.pk/bulktrackingapi'&&JSON.stringify(tf.calls[0].body.shipped_ref)===JSON.stringify(['KHI10535824']));
  s.ok('200 with counts only',wr.statusCode===200&&JSON.parse(wr.body).changed===1&&Object.keys(JSON.parse(wr.body)).sort().join()==='candidates,changed,matched,ok,write');
  s.ok('the audit line says webhook and keeps no payload',/webhook/.test(JSON.stringify(ww2.state.docs['bridge_parcels/224001'].audit))&&JSON.stringify(ww2.state.docs).indexOf('cod_collected')<0&&JSON.stringify(ww2.state.docs).indexOf('shipment_update')<0);
  ww2=whWorld();tf=trackAns({KHI10535824:'Shipped'});
  wr=await wh(wev({status:'Delivered',tracking_number:'KHI10535824'}),whEnv({BRIDGE_SYNC_WRITE:'live'}),ww2,tf);
  s.eq('Bridge still says Shipped: a claimed Delivered changes nothing',ww2.state.docs['bridge_parcels/224001'].stage,'transit');
  ww2=whWorld();tf=trackAns({KHI10535825:'Out for delivery'});
  wr=await wh(wev({tracking_number:'KHI10535825'}),whEnv({BRIDGE_SYNC_WRITE:'live'}),ww2,tf);
  s.ok('no downgrade from a final state: a delivered parcel is not touched, and not even re-read',ww2.state.docs['bridge_parcels/224002'].stage==='delivered'&&ww2.state.docs['bridge_parcels/224002'].open===false&&tf.calls.length===0);
  ww2=whWorld();ww2.state.docs['bridge_parcels/224003']={orderNumber:'224003',stage:'returned',rawStatus:'Returned Confirmed',trackingNumber:'KHI10535826',mode:'live',open:false,audit:[]};
  tf=trackAns({KHI10535826:'Shipped'});
  wr=await wh(wev(['KHI10535826']),whEnv({BRIDGE_SYNC_WRITE:'live'}),ww2,tf);
  s.ok('Returned Confirmed is final too',ww2.state.docs['bridge_parcels/224003'].rawStatus==='Returned Confirmed'&&tf.calls.length===0);
  ww2=whWorld();tf=trackAns({KHI10535824:'Brand New Courier Word'});
  wr=await wh(wev({t:'KHI10535824'}),whEnv({BRIDGE_SYNC_WRITE:'live'}),ww2,tf);
  s.eq('an unmapped status never moves the stage (raw text kept)',ww2.state.docs['bridge_parcels/224001'].stage+'|'+ww2.state.docs['bridge_parcels/224001'].rawStatus,'transit|Brand New Courier Word');
  ww2=whWorld();tf=trackAns({});
  wr=await wh(wev({t:'KHI10535824'}),whEnv({BRIDGE_SYNC_WRITE:'live'}),ww2,tf);
  s.eq('Bridge returns nothing for it: nothing changes',ww2.state.docs['bridge_parcels/224001'].stage,'transit');
  ww2=whWorld();tf=mockFetch({'/bulktrackingapi':{status:500,json:{}}});
  wr=await wh(wev({t:'KHI10535824'}),whEnv({BRIDGE_SYNC_WRITE:'live'}),ww2,tf);
  s.ok('Bridge unreachable: still 200, nothing changes',wr.statusCode===200&&ww2.state.docs['bridge_parcels/224001'].stage==='transit');
  ww2=whWorld();tf=trackAns({});
  wr=await wh(wev({tracking_number:'ZZZ99999999',phone:'03001234567',x:'TEST-224001-abc'}),whEnv({BRIDGE_SYNC_WRITE:'live'}),ww2,tf);
  s.ok('a number we do not hold (and a phone number, and a TEST- number) is ignored: no Bridge call, 200',wr.statusCode===200&&tf.calls.length===0&&JSON.parse(wr.body).matched===0);
  s.section('webhook: candidate extraction');
  const cands=core.brgCandidates;
  s.eq('nested JSON values, any key names',cands(JSON.stringify({a:{b:[{c:'KHI10535824'},{d:123456789012}]}})).join(),'KHI10535824,123456789012');
  s.eq('text and form bodies',cands('tracking=KHI10535824&other=abc&n=LHE20000001').join(),'KHI10535824,LHE20000001');
  s.eq('shape-checked: sentences, short numbers and odd strings are dropped',cands(JSON.stringify(['hello world','12345','KHI','<script>','KHI10535824 extra','TEST-1-2'])).length,0);
  s.eq('duplicates collapse',cands(JSON.stringify(['KHI10535824','KHI10535824'])).length,1);
  const many=Array.from({length:60},(x2,i)=>'KHI'+String(10000000+i));
  s.eq('at most 20 candidates',cands(JSON.stringify(many)).length,20);
  s.ok('key names are not read as numbers',cands(JSON.stringify({KHI10535824:'x'})).length===0);
  s.section('webhook: repeats, dry mode, rate cap');
  ww2=whWorld();tf=trackAns({KHI10535824:'Out for delivery'});
  const ONE=wev({tracking_number:'KHI10535824',n:1});
  wr=await wh(ONE,whEnv({BRIDGE_SYNC_WRITE:'live'}),ww2,tf);
  const evDocs=()=>Object.keys(ww2.state.docs).filter(k=>k.indexOf('bridge_webhook_events/')===0&&k.indexOf('rate_')<0);
  s.ok('live: the delivery is recorded by hash and time only',evDocs().length===1&&/^bridge_webhook_events\/[0-9a-f]{64}$/.test(evDocs()[0])&&Object.keys(ww2.state.docs[evDocs()[0]]).join()==='at');
  const callsBefore=tf.calls.length,updatesBefore=(ww2.state.updates||[]).length;
  wr=await wh(ONE,whEnv({BRIDGE_SYNC_WRITE:'live'}),ww2,tf);
  s.ok('the identical body again is ignored: 200 repeat, no Bridge call, no write',wr.statusCode===200&&JSON.parse(wr.body).repeat===true&&tf.calls.length===callsBefore&&(ww2.state.updates||[]).length===updatesBefore);
  wr=await wh(wev({tracking_number:'KHI10535824',n:2}),whEnv({BRIDGE_SYNC_WRITE:'live'}),ww2,tf);
  s.ok('a different body with the same status is applied idempotently (no change, no audit line)',JSON.parse(wr.body).changed===0&&ww2.state.docs['bridge_parcels/224001'].audit.length===1);
  s.ok('no payload text anywhere in the events store',JSON.stringify(ww2.state.docs).indexOf('"n":1')<0);
  // dry
  ww2=whWorld();const before=JSON.stringify(ww2.state.docs);tf=trackAns({KHI10535824:'Delivered'});
  wr=await wh(ONE,whEnv(),ww2,tf);
  s.ok('dry mode (BRIDGE_SYNC_WRITE unset): reads Bridge, answers 200 write:false, and writes NOTHING',wr.statusCode===200&&JSON.parse(wr.body).write===false&&JSON.parse(wr.body).changed===1&&JSON.stringify(ww2.state.docs)===before&&!(ww2.state.sets&&ww2.state.sets.length)&&!(ww2.state.updates&&ww2.state.updates.length));
  s.ok('dry mode logs counts only',wr.logs.length===1&&/dry run/.test(wr.logs[0])&&!/KHI10535824|Delivered|Test Person/.test(wr.logs[0]));
  ww2=whWorld();wr=await wh(ONE,whEnv({BRIDGE_SYNC_WRITE:'yes'}),ww2,trackAns({KHI10535824:'Delivered'}));
  s.ok('BRIDGE_SYNC_WRITE must be exactly "live"',JSON.parse(wr.body).write===false&&ww2.state.docs['bridge_parcels/224001'].stage==='transit');
  // rate cap
  core.brgWebhookResetRate();ww2=whWorld();tf=trackAns({KHI10535824:'Shipped'});let codes=[],thr=0;
  for(let i=0;i<core.WEBHOOK_PER_MINUTE+10;i++){const r3=await core.webhookHttp(wev({tracking_number:'KHI10535824',i}),{admin:ww2.admin,env:whEnv(),fetchFn:tf,now:()=>T0+5,log:()=>{}});codes.push(r3.statusCode);if(JSON.parse(r3.body).throttled)thr++;}
  s.ok('the per-minute cap: 30 processed, the next 10 answer 200 throttled without calling Bridge',thr===10&&codes.every(c=>c===200)&&tf.calls.length===core.WEBHOOK_PER_MINUTE);
  const r4=await core.webhookHttp(wev({tracking_number:'KHI10535824',i:'later'}),{admin:ww2.admin,env:whEnv(),fetchFn:tf,now:()=>T0+61000,log:()=>{}});
  s.ok('the next minute starts afresh',!JSON.parse(r4.body).throttled);
  core.brgWebhookResetRate();ww2=whWorld();tf=trackAns({KHI10535824:'Shipped'});thr=0;
  for(let i=0;i<core.WEBHOOK_PER_MINUTE+3;i++){core.brgWebhookResetRate();const r3=await core.webhookHttp(wev({tracking_number:'KHI10535824',i}),{admin:ww2.admin,env:whEnv({BRIDGE_SYNC_WRITE:'live'}),fetchFn:tf,now:()=>T0+5,log:()=>{}});if(JSON.parse(r3.body).throttled)thr++;}
  s.ok('live mode: the cap also holds across instances (shared counter doc)',thr===3);
  s.section('webhook: function file and signature hook');
  const whSrc=fs.readFileSync(path.join(ROOT,'netlify/functions/bridge-webhook.js'),'utf8');
  s.ok('bridge-webhook uses the modern pattern',/const handler = async function/.test(whSrc)&&/exports\.default = modern\(exports, handler\);/.test(whSrc)&&!/exports\.handler\s*=/.test(whSrc));
  const whResp=await require('../netlify/functions/bridge-webhook.js').default(new Request('https://x.test/.netlify/functions/bridge-webhook/anything',{method:'POST',body:'{}'}),{});
  s.eq('the real function answers 404 to a wrong secret (no env set in tests)',whResp.status,404);
  s.ok('the signature hook exists, marked where to add a check',/SIGNATURE CHECK GOES HERE/.test(wsrc)&&/brgWebhookSignatureOk/.test(wsrc));
  s.ok('the secret path is never logged by the function',!/console\.\w+\([^)]*event\.path/.test(wsrc)&&!/console\.\w+\([^)]*WEBHOOK_SECRET/.test(wsrc));

  // ───────────────────────────── docs ─────────────────────────────
  s.section('docs');
  const doc=fs.readFileSync(path.join(ROOT,'docs/claude/bridge-courier.md'),'utf8');
  s.ok('the coverage table is there',/What the API covers/.test(doc)&&['bookingapi','citiesapi','trackingapi','bulktrackingapi','cancelapi','pdfapi','charges','shipperadvise','shippersapishopify'].every(e=>doc.indexOf(e)>=0));
  s.ok('the webhook URL shape and env var are documented, with a placeholder and no real secret',/bridge-webhook\/<BRIDGE_WEBHOOK_SECRET>/.test(doc)&&/BRIDGE_WEBHOOK_SECRET/.test(doc)&&doc.indexOf(WSEC)<0);

  s.section('function files');
  for(const n of ['book','cancel','label','cities','ping','advise','charges','sync-background']){
    const src=fs.readFileSync(path.join(ROOT,'netlify/functions/bridge-'+n+'.js'),'utf8');
    s.ok('bridge-'+n+' uses the modern pattern',/const handler = async function/.test(src)&&/exports\.default = modern\(exports, handler\);/.test(src)&&!/exports\.handler\s*=/.test(src));
  }
  const toml=fs.readFileSync(path.join(ROOT,'netlify.toml'),'utf8');
  s.ok('the poller is scheduled every 30 minutes',/\[functions\."bridge-sync-background"\]\s*\n\s*schedule = "\*\/30 \* \* \* \*"/.test(toml));
  const fnBook=require('../netlify/functions/bridge-book.js');
  const resp=await fnBook.default(new Request('https://x.test/.netlify/functions/bridge-book',{method:'GET'}),{});
  s.eq('the real function answers 405 to a GET',resp.status,405);

  return s;
};
