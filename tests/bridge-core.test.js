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
const liveEnv=()=>({BRIDGE_CLIENT_ID:'client-77',BRIDGE_API_TOKEN:SECRET,BRIDGE_BOOKING_LIVE:'live',BRIDGE_SHIPMENT_SERVICE:'55'});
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
  r=await b.advise('afnan@groovy.op',{x:1});
  s.ok('advice is stand-in too',r.ok&&r.standIn===true&&f.calls.length===0);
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

  s.section('booking guards: Bridge lookup by order id just before a live booking (UNVERIFIED that Bridge supports it)');
  const bookCalls=m=>m.calls.filter(x=>/bookingapi/.test(x.url)).length;
  let lf=await refusedWith(world(),liveEnv(),'bridge_has_parcel','Bridge already has a parcel for this order id',mockFetch({'/bulktrackingapi':{json:{data:[{tracking_number:'KHI10535824',status:'Booked'}]}},'/bookingapi':{json:{tracking_number:'KHI1'}}}));
  s.eq('and the booking call was never made',bookCalls(lf),0);
  lf=await refusedWith(world(),liveEnv(),'bridge_lookup_unreadable','lookup answers 500',mockFetch({'/bulktrackingapi':{status:500,json:{}},'/bookingapi':{json:{tracking_number:'KHI1'}}}));
  s.eq('500: booking call never made',bookCalls(lf),0);
  lf=await refusedWith(world(),liveEnv(),'bridge_lookup_unreadable','lookup answers 404 (path or field not supported)',mockFetch({'/bookingapi':{json:{tracking_number:'KHI1'}}}));
  s.eq('404: booking call never made',bookCalls(lf),0);
  lf=await refusedWith(world(),liveEnv(),'bridge_lookup_unreadable','lookup network error',mockFetch({'/bulktrackingapi':new Error('socket hang up'),'/bookingapi':{json:{tracking_number:'KHI1'}}}));
  s.eq('network error: booking call never made',bookCalls(lf),0);
  lf=await refusedWith(world(),liveEnv(),'bridge_lookup_unreadable','lookup answers an explicit failure',mockFetch({'/bulktrackingapi':{json:{success:false,error:'bad request'}},'/bookingapi':{json:{tracking_number:'KHI1'}}}));
  s.eq('explicit failure: booking call never made',bookCalls(lf),0);
  lf=await refusedWith(world(),liveEnv(),'bridge_lookup_unreadable','lookup answers a bare string',mockFetch({'/bulktrackingapi':{json:'ok'},'/bookingapi':{json:{tracking_number:'KHI1'}}}));
  s.eq('bare string: booking call never made',bookCalls(lf),0);
  lf=await refusedWith(guardWorld({fulfillments:[{status:'success',tracking_company:'TCS',tracking_number:'T1'}]}),liveEnv(),'other_courier','other-courier guard runs before any Bridge call',mockFetch({'/bulktrackingapi':{json:{data:[]}},'/bookingapi':{json:{tracking_number:'KHI1'}}}));
  s.eq('so Bridge was not contacted at all',lf.calls.length,0);
  w=world();const mf2=mockFetch({'/bulktrackingapi':{json:{data:[]}},'/bookingapi':{json:{tracking_number:'KHI10535824',status:'Booked'}}});
  r=await mk(w,liveEnv(),mf2).book('afnan@groovy.op',GB());
  s.ok('a clear lookup lets the live booking through',r.ok&&r.parcel.trackingNumber==='KHI10535824',JSON.stringify(r));
  w=world();const f2=noFetch();await mk(w,{},f2).book('afnan@groovy.op',GB());
  s.eq('stand-in mode makes no lookup call',f2.calls.length,0);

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
  let mf=mockFetch({'/bulktrackingapi':{json:{data:[]}},'/bookingapi':{json:{status:'success',data:{tracking_number:'BR-1001',status:'Booked'}}},'/trackingapi':{json:{data:{status:'Booked'}}},'/cancelapi':{json:{status:'success'}}});
  b=mk(w,liveEnv(),mf);
  r=await b.book('afnan@groovy.op',BODY());
  s.ok('books live',r.ok&&r.parcel.trackingNumber==='BR-1001'&&r.parcel.mode==='live',JSON.stringify(r));
  let c=mf.calls.find(x=>/bookingapi/.test(x.url));
  s.eq('POST to base + /bookingapi',c.init.method+' '+c.url,'POST https://oyeah.pk/bookingapi');
  s.eq('JSON content type',c.init.headers['Content-Type'],'application/json');
  s.ok('body carries clients and token',c.body.clients==='client-77'&&c.body.token===SECRET);
  s.ok('body carries order, COD, city and service',c.body.client_order_id==='224001'&&c.body.cod_amount===2500&&c.body.city_id==='2'&&c.body.shipment_services==='55'&&c.body.consignee_phone==='03001234567');
  s.eq('one booking call, preceded by the lookup of this order id',mf.calls.length===2&&/bulktrackingapi/.test(mf.calls[0].url)&&mf.calls[0].body.client_order_id==='224001'&&/bookingapi/.test(mf.calls[1].url),true);
  r=await b.cancel('afnan@groovy.op',{orderNumber:'224001'});
  s.ok('live cancel ok',r.ok&&r.parcel.stage==='cancelled'&&r.parcel.cancel.confirmed===false,JSON.stringify(r));
  s.eq('cancel asked for the status first, then cancelled',mf.calls.slice(2).map(x=>x.url.replace('https://oyeah.pk','')).join(),'/trackingapi,/cancelapi');
  s.eq('cancel body',JSON.stringify(mf.calls[2].body),JSON.stringify({clients:'client-77',token:SECRET,tracking_number:'BR-1001'}));
  // custom base
  w=world();mf=mockFetch({'/bulktrackingapi':{json:{data:[]}},'/bookingapi':{json:{tracking_number:'Z9'}}});
  b=mk(w,Object.assign(liveEnv(),{BRIDGE_API_BASE:'https://bridge.example.test'}),mf);
  await b.book('afnan@groovy.op',BODY());
  s.ok('BRIDGE_API_BASE is used',mf.calls.length===2&&mf.calls.every(x=>x.url.indexOf('https://bridge.example.test/')===0)&&mf.calls[1].url==='https://bridge.example.test/bookingapi');
  // reads use the real API whenever credentials exist, even in stand-in booking mode
  w=world();mf=mockFetch({'/citiesapi':{json:{data:[{id:7,name:'Multan'},{id:8,name:'Quetta'}]}}});
  b=mk(w,credEnv(),mf);
  r=await b.cities('afnan@groovy.op');
  s.ok('cities read live with credentials',r.ok&&r.mode==='live-read'&&r.cities.length===2&&r.cities[0].id==='7'&&mf.calls[0].url==='https://oyeah.pk/citiesapi');
  // live pieces
  w=world();mf=mockFetch({'/bulktrackingapi':{json:{data:[]}},'/bookingapi':{json:{tracking_number:'L1'}},'/pdfapi':{pdf:'%PDF-real'},'/trackingapi':{json:{status:'Dispatched'}}});
  b=mk(w,liveEnv(),mf);
  await b.book('afnan@groovy.op',BODY());
  r=await b.label('afnan@groovy.op',{orderNumber:'224001'});
  s.ok('live label (raw PDF answer)',r.ok&&Buffer.from(r.pdfBase64,'base64').toString()==='%PDF-real'&&mf.calls.find(x=>/pdfapi/.test(x.url)).url==='https://oyeah.pk/pdfapi'&&mf.calls.find(x=>/pdfapi/.test(x.url)).body.tracking_number==='L1');
  r=await b.cancel('afnan@groovy.op',{orderNumber:'224001'});
  s.ok('live cancel refused when Bridge says Dispatched',r.refused&&r.code==='too_late');
  s.eq('and the cancel endpoint was never called',mf.calls.filter(x=>/cancelapi/.test(x.url)).length,0);
  s.eq('and the stage is updated from Bridge',w.state.docs['bridge_parcels/224001'].stage,'transit');
  // live safeguards
  w=world();f=noFetch();b=mk(w,{BRIDGE_CLIENT_ID:'c',BRIDGE_API_TOKEN:SECRET,BRIDGE_BOOKING_LIVE:'live'},f);
  r=await b.book('afnan@groovy.op',BODY());
  s.ok('live without BRIDGE_SHIPMENT_SERVICE is refused (could route via another courier)',r.refused&&r.code==='not_configured'&&f.calls.length===0&&parcels(w).length===0);
  w=world();f=noFetch();b=mk(w,{BRIDGE_BOOKING_LIVE:'live',BRIDGE_SHIPMENT_SERVICE:'55'},f);
  r=await b.book('afnan@groovy.op',BODY());
  s.ok('live without credentials is refused',r.refused&&r.code==='not_configured'&&f.calls.length===0);
  // a live parcel while the switch is off is never faked
  w=world();mf=mockFetch({'/bulktrackingapi':{json:{data:[]}},'/bookingapi':{json:{tracking_number:'L2'}}});
  await mk(w,liveEnv(),mf).book('afnan@groovy.op',BODY());
  f=noFetch();b=mk(w,credEnv(),f);
  r=await b.cancel('afnan@groovy.op',{orderNumber:'224001'});
  s.ok('a LIVE parcel is not cancelled in stand-in mode',r.refused&&r.code==='not_configured'&&f.calls.length===0&&w.state.docs['bridge_parcels/224001'].stage==='booked');
  r=await mk(w,{},f).label('afnan@groovy.op',{orderNumber:'224001'});
  s.ok('and no fake label is made for it',r.refused&&r.code==='not_configured');

  s.section('Bridge answers that cannot be read');
  w=world();mf=mockFetch({'/bulktrackingapi':{json:{data:[]}},'/bookingapi':{json:{message:'something new'}}});
  b=mk(w,liveEnv(),mf);
  r=await b.book('afnan@groovy.op',BODY());
  s.ok('200 with no tracking number is NOT a booking',r.refused&&r.code==='check_needed'&&w.state.docs['bridge_parcels/224001'].stage==='check_needed');
  r=await b.book('afnan@groovy.op',BODY());
  s.ok('and it blocks another booking until checked',r.refused&&r.code==='already_booked');
  w=world();mf=mockFetch({'/bulktrackingapi':{json:{data:[]}},'/bookingapi':{status:500,json:{}}});
  r=await mk(w,liveEnv(),mf).book('afnan@groovy.op',BODY());
  s.ok('a 500 may have created a parcel: blocked, not retried',r.refused&&r.code==='check_needed'&&mf.calls.length===2);
  w=world();mf=mockFetch({'/bulktrackingapi':{json:{data:[]}},'/bookingapi':new Error('socket hang up '+SECRET)});
  r=await mk(w,liveEnv(),mf).book('afnan@groovy.op',BODY());
  s.ok('a network error is blocked, the token is not in the message',r.refused&&r.code==='check_needed'&&JSON.stringify(r).indexOf(SECRET)<0&&stored(w).indexOf(SECRET)<0);
  w=world();mf=mockFetch({'/bulktrackingapi':{json:{data:[]}},'/bookingapi':{status:422,json:{error:'bad city'}}});
  b=mk(w,liveEnv(),mf);
  r=await b.book('afnan@groovy.op',BODY());
  s.ok('a 4xx is a clean failure',r.refused&&r.code==='bridge_refused'&&w.state.docs['bridge_parcels/224001'].stage==='failed');
  mf=mockFetch({'/bulktrackingapi':{json:{data:[]}},'/bookingapi':{json:{tracking_number:'R5'}}});
  r=await mk(w,liveEnv(),mf).book('afnan@groovy.op',BODY());
  s.ok('and may be tried again',r.ok===true);
  w=world();mf=mockFetch({'/bulktrackingapi':{json:{data:[]}},'/bookingapi':{json:{tracking_number:'C1'}},'/trackingapi':{json:{status:'Booked'}},'/cancelapi':{status:500,json:{}}});
  b=mk(w,liveEnv(),mf);await b.book('afnan@groovy.op',BODY());
  r=await b.cancel('afnan@groovy.op',{orderNumber:'224001'});
  s.ok('a cancel answer that cannot be read is not shown as cancelled',r.refused&&r.code==='check_needed'&&w.state.docs['bridge_parcels/224001'].stage==='check_needed');
  w=world();mf=mockFetch({'/bulktrackingapi':{json:{data:[]}},'/bookingapi':{json:{tracking_number:'C2'}},'/trackingapi':{json:{message:'?'}}});
  b=mk(w,liveEnv(),mf);await b.book('afnan@groovy.op',BODY());
  r=await b.cancel('afnan@groovy.op',{orderNumber:'224001'});
  s.ok('an unreadable status refuses the cancel (fail closed)',r.refused&&r.code==='status_unconfirmed'&&mf.calls.filter(x=>/cancelapi/.test(x.url)).length===0);
  w=world();mf=mockFetch({'/bulktrackingapi':{json:{data:[]}},'/bookingapi':{json:{tracking_number:'C3'}},'/pdfapi':{json:{note:'?'}}});
  b=mk(w,liveEnv(),mf);await b.book('afnan@groovy.op',BODY());
  r=await b.label('afnan@groovy.op',{orderNumber:'224001'});
  s.ok('an unreadable label answer is said, not faked',r.refused&&r.code==='label_unreadable');

  s.section('the token never appears');
  w=world();
  mf=mockFetch({'/bulktrackingapi':{json:{data:[]}},'/bookingapi':{json:{tracking_number:'S1',status:'Booked',echo:{token:SECRET,api_token:SECRET,note:'token was '+SECRET,consignee_name:'Test Person',consignee_phone:'0300'}}},'/trackingapi':{json:{status:'Booked',token:SECRET}}});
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
  s.eq('one bulk call, with the live numbers only',JSON.stringify(mf.calls[0].body.tracking_numbers),JSON.stringify(['BR-A','BR-B','BR-C']));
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

  s.section('function files');
  for(const n of ['book','cancel','label','cities','sync-background']){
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
