/* The nightly courier count: netlify/lib/courier-core.js and netlify/functions/courier-count-background.js. Every order, number and date here is made up. */
'use strict';
const path=require('path'),{suite,ROOT}=require('./harness');
const C=require('../netlify/lib/courier-core.js');
const {run}=require('../netlify/functions/courier-count-background.js')._test;

const DAY=86400000,NOW=Date.parse('2026-03-31T10:40:00+05:00'),START='2026-01-10';
const at=(day,h)=>day+'T'+(h||'12:00:00')+'+05:00';
const px=(n,day,status,o)=>Object.assign({id:n,trackingNumber:n,orderRefNumber:'#'+n.replace(/\D/g,''),status,transactionDate:day+' 11:00:00',cityName:'Lahore'},o);
const ful=(n,day,o)=>Object.assign({id:'f'+n,status:'success',shipment_status:'',tracking_company:'Bridge',tracking_number:n,tracking_url:'',created_at:at(day),updated_at:at(day),events:[]},o);
const ord=(no,o)=>Object.assign({id:'9'+no,order_number:no,name:'#'+no,cancelled_at:null,refunded_at:null,exchange_of:'',fulfillments:[]},o);
const ev=(status,day)=>({status,at:at(day)});
const count=(x,start)=>C.crcCount(Object.assign({now:NOW,start:start||START,postex:[],orders:[],bridge:[]},x));
const parcels=x=>C.crcParcels(Object.assign({now:NOW,start:START,postex:[],orders:[],bridge:[]},x));
const outs=x=>parcels(x).list.map(p=>p.n+':'+p.out).sort().join(' ');

/* A Firestore in memory with the few calls the job makes. */
function fakeDb(cols,o){
  o=o||{};const st={writes:[],reads:0,batches:0};
  const snap=(c,id)=>({id,exists:!!(cols[c]||{})[id],data:()=>(cols[c]||{})[id]});
  const q=(c,f)=>({
    where:(k,op,v)=>q(c,Object.assign({},f,{w:(f.w||[]).concat([[k,op,v]])})),orderBy:k=>q(c,Object.assign({},f,{by:k})),
    select:(...s)=>q(c,Object.assign({},f,{s})),limit:n=>q(c,Object.assign({},f,{n})),
    startAfter:d=>{if(d.data()[f.by]===undefined)throw new Error('startAfter: the page does not hold '+f.by);return q(c,Object.assign({},f,{after:d}));},
    rows(){return Object.keys(cols[c]||{}).filter(id=>(f.w||[]).every(([k,op,v])=>{const x=cols[c][id][k];return op==='>='?x>=v:op==='in'?v.includes(x):x===v;}))
      .sort((a,b)=>{const x=f.by?[cols[c][a][f.by],cols[c][b][f.by]]:[0,0];return x[0]<x[1]?-1:x[0]>x[1]?1:a<b?-1:1;});},
    count(){return{get:async()=>({data:()=>({count:this.rows().length})})};},
    async get(){
      if(o.fail===c)throw new Error('the database did not answer');
      let l=this.rows();if(f.after)l=l.slice(l.indexOf(f.after.id)+1);l=l.slice(0,f.n||1e9);if(o.short===c)l=l.slice(0,-1);
      st.reads+=l.length;
      return{docs:l.map(id=>({id,data:()=>f.s?Object.fromEntries(f.s.filter(k=>cols[c][id][k]!==undefined).map(k=>[k,cols[c][id][k]])):cols[c][id]}))};
    }
  });
  const put=(c,id,d,m)=>{cols[c]=cols[c]||{};cols[c][id]=m&&m.merge?Object.assign({},cols[c][id],d):d;st.writes.push(c+'/'+id);};
  const db={collection:c=>Object.assign(q(c,{}),{doc:id=>({c,id,get:async()=>snap(c,id),set:async(d,m)=>put(c,id,d,m)})}),
    batch(){const l=[];return{set:(r,d)=>l.push([r,d]),commit:async()=>{if(o.fail==='commit')throw new Error('not saved');st.batches++;l.forEach(([r,d])=>put(r.c,r.id,d));}};}};
  return{db,st,cols};
}

module.exports=async function(){
  const s=suite('courier-count');

  s.section('PostEx: one outcome each');
  s.eq('every stage',outs({postex:[px('1','2026-02-01','Delivered',{orderDeliveryDate:'2026-02-04'}),px('2','2026-02-01','Return'),px('3','2026-02-01','Out For Return'),px('4','2026-02-01','Attempted'),px('5','2026-02-01','Unbooked'),px('6','2026-02-01','Cancelled')]}),
    '1:delivered 2:refused 3:back 4:moving');
  s.eq('sent = the pickup, else the booking',parcels({postex:[px('1','2026-02-01','Booked'),px('2','2026-02-01','Picked',{orderPickupDate:'2026-02-03 09:00:00'})]}).list.map(p=>C.crcDay(p.sent)).join(),'2026-02-01,2026-02-03');
  s.eq('a delivery date on a returned parcel is not a delivery',parcels({postex:[px('1','2026-02-01','Return',{orderDeliveryDate:'2026-02-04'})]}).list[0].done,null);

  s.section('Bridge, as Shopify has it');
  const br=(o,f)=>outs({orders:[ord(7,Object.assign({fulfillments:[ful('B7','2026-02-01',f)]},o))]});
  s.eq('delivered',br({},{shipment_status:'delivered'}),'B7:delivered');
  s.eq('delivered by its events',br({},{shipment_status:'out_for_delivery',events:[ev('delivered','2026-02-04')]}),'B7:delivered');
  s.eq('a delivered cash order is still "pending" in Shopify',br({financial_status:'pending'},{shipment_status:'delivered'}),'B7:delivered');
  s.eq('refused: voided, refunded after sending, stuck on attempted delivery',br({financial_status:'voided',refunded_at:at('2026-02-15')},{shipment_status:'attempted_delivery'}),'B7:refused');
  s.eq('refused exchange: stays "paid"',br({name:'EX7',exchange_of:'#5',financial_status:'paid',refunded_at:at('2026-02-15')},{}),'B7:refused');
  s.eq('sent back later',br({refunded_at:at('2026-02-20')},{shipment_status:'delivered',events:[ev('delivered','2026-02-04')]}),'B7:later');
  s.eq('an edit before sending leaves an older refund: still moving',br({refunded_at:at('2026-01-30')},{}),'B7:moving');
  s.eq('an edit before sending, then delivered: delivered',br({refunded_at:at('2026-01-30')},{shipment_status:'delivered',events:[ev('delivered','2026-02-04')]}),'B7:delivered');
  s.eq('cancelled after dispatch: the fulfilment is cancelled, no parcel',br({cancelled_at:at('2026-02-05'),refunded_at:at('2026-02-05')},{status:'cancelled'}),'');
  s.eq('an order cancelled while the fulfilment stays open is not a refusal',br({cancelled_at:at('2026-02-05'),refunded_at:at('2026-02-05')},{}),'');
  s.eq('a cancelled fulfilment beside a live one',outs({orders:[ord(7,{fulfillments:[ful('B1','2026-02-01',{status:'cancelled'}),ful('B2','2026-02-02')]})]}),'B2:moving');
  s.eq('neither delivered nor returned: still moving',br({},{shipment_status:'out_for_delivery'}),'B7:moving');
  {const r=parcels({orders:[ord(1,{fulfillments:undefined}),ord(2),ord(3,{fulfillments:undefined,cancelled_at:at('2026-02-01')}),ord(4,{fulfillments:[ful('P9','2026-02-01',{tracking_company:'PostEx Groovy'})]})]});
    s.eq('no fulfillments field = not known, and it is said',r.noCourier,1);s.eq('a PostEx parcel our PostEx copy does not have is said, not counted',[r.missing,r.list.length].join(),'1,0');}

  s.section('one parcel, one return');
  s.eq('a cancelled order with money given back is not a refusal: PostEx still says moving',outs({postex:[px('8','2026-02-01','Booked')],orders:[ord(8,{cancelled_at:at('2026-02-05'),refunded_at:at('2026-02-05')})]}),'8:moving');
  s.eq('a PostEx parcel in both sources is not "missing"',parcels({postex:[px('8','2026-02-01','Booked')],orders:[ord(8,{fulfillments:[ful('8','2026-02-01',{tracking_company:'PostEx Groovy'})]})]}).missing,0);
  s.eq('the same number in both sources is one parcel, and PostEx decides',outs({postex:[px('8','2026-02-01','Return')],orders:[ord(8,{refunded_at:at('2026-02-20'),fulfillments:[ful('8','2026-02-01',{tracking_company:'PostEx Groovy'})]})]}),'8:refused');
  s.eq('cancelled at PostEx, live in Shopify: no parcel',outs({postex:[px('8','2026-02-01','Cancelled')],orders:[ord(8,{fulfillments:[ful('8','2026-02-01',{tracking_company:'PostEx Groovy'})]})]}),'');
  s.eq('two open parcels, one refund: only the newest is refused',outs({orders:[ord(8,{refunded_at:at('2026-02-20'),fulfillments:[ful('B1','2026-02-01'),ful('B2','2026-02-02')]})]}),'B1:moving B2:refused');
  s.eq('one came back at the courier: the refund is that one',outs({postex:[px('8','2026-02-01','Return',{orderRefNumber:'#8_1'}),px('9','2026-02-03','Booked',{orderRefNumber:'#8_2'})],orders:[ord(8,{refunded_at:at('2026-02-20')})]}),'8:refused 9:moving');
  s.eq('one delivered, one open: the open one',outs({orders:[ord(8,{refunded_at:at('2026-02-20'),fulfillments:[ful('B1','2026-02-01',{shipment_status:'delivered',events:[ev('delivered','2026-02-03')]}),ful('B2','2026-02-02')]})]}),'B1:delivered B2:refused');
  s.eq('two delivered, one refund: one came back later',outs({orders:[ord(8,{refunded_at:at('2026-02-20'),fulfillments:['B1','B2'].map((n,i)=>ful(n,'2026-02-01',{events:[ev('delivered','2026-02-0'+(3+i))]}))})]}),'B1:delivered B2:later');

  s.section('Bridge parcels booked in the app');
  const bp=(stage,o)=>Object.assign({id:'8',orderNumber:'8',trackingNumber:'B1',mode:'live',stage,bookedAt:Date.parse(at('2026-02-01')),audit:[{at:Date.parse(at('2026-02-01')),detail:'cod'},{at:Date.parse(at('2026-02-06')),detail:'transit -> x'}]},o);
  s.eq('stages',['delivered','returned','ofr','transit','unbooked','failed','cancelled'].map(k=>outs({bridge:[bp(k)]})||'-').join(),'B1:delivered,B1:refused,B1:back,B1:moving,-,-,-');
  s.eq('also in Shopify: one parcel, and Bridge says it came back',outs({bridge:[bp('returned')],orders:[ord(8,{refunded_at:at('2026-02-20'),fulfillments:[ful('B1','2026-02-01')]})]}),'B1:refused');
  s.eq('older than the days read: left out',outs({bridge:[bp('transit',{bookedAt:Date.parse(at('2025-12-01'))})]}),'');

  s.section('no update for 14 days');
  const quiet=x=>count(x).still.map(p=>p.n+' '+p.u).join();
  const ago=d=>C.crcDay(NOW-d*DAY);
  s.eq('13 days: no. 14 days: yes',quiet({postex:[px('1',ago(13),'Booked'),px('2',ago(15),'Booked')]}),'2 '+ago(15));
  s.eq('the last status change counts',quiet({postex:[px('1',ago(40),'Attempted',{statusHistory:[{at:NOW-39*DAY},{at:NOW-5*DAY}]})]}),'');
  s.eq('our own check does not: first line of the history, statusCheckedAt, syncedAt',quiet({postex:[px('1',ago(40),'Attempted',{statusHistory:[{at:NOW-2*DAY}],statusCheckedAt:NOW,syncedAt:NOW})]}),'1 '+ago(40));
  s.eq('Bridge: its last event',quiet({orders:[ord(1,{fulfillments:[ful('B1',ago(40),{updated_at:at(ago(1)),events:[ev('in_transit',ago(30))]}),ful('B2',ago(40),{events:[ev('in_transit',ago(3))]})]})]}),'B1 '+ago(30));
  s.eq('finished parcels are never on it',quiet({postex:[px('1',ago(40),'Delivered'),px('2',ago(40),'Return')]}),'');
  {const many=count({postex:Array.from({length:640},(_,i)=>px('N'+(1000+i),ago(20+i%40),'Booked'))});s.eq('600 at most, oldest first, the rest is said',[many.still.length,many.stillMore,many.still[0].u===ago(59)].join(),'600,40,true');}

  s.section('days and cities');
  {const r=count({postex:[px('1','2026-02-01','Delivered',{orderDeliveryDate:'2026-02-04',cityName:' LAHORE '}),px('2','2026-02-01','Return',{cityName:'lahore'}),px('3','2026-01-12','Delivered'),px('4','2026-02-01','Booked',{cityName:'d.i.  khan'})],orders:[ord(5,{fulfillments:[ful('B5','2026-02-01')]})]});
    s.eq('a day: sent, delivered, refused, later, back, moving, no update',r.days['2026-02-01'].PostEx.slice(0,7).join(),'3,1,1,0,0,1,1');
    s.eq('delivered after 3 days',r.days['2026-02-01'].PostEx[7+3],1);s.eq('Bridge has its own line',r.days['2026-02-01'].Bridge[0],1);
    s.eq('one spelling of a city, PostEx only',JSON.stringify(r.cities['2026-02']),'{"Lahore":[2,1,1],"D.I. Khan":[1,0,0]}');
    s.ok('the first 14 days read are not counted: orders placed before them are missing',!r.days['2026-01-12']&&r.from==='2026-01-24');
    s.ok('no money, name or address in the result',!/cod|phone|address|customer/i.test(JSON.stringify(r)));}
  s.ok('a month is settled at its last count: 35 days old at least',C.CRC_READ-C.CRC_MARGIN-30>=35);
  s.ok('the first count holds 90 settled days',C.CRC_READ_FIRST-C.CRC_MARGIN>=90+35);

  s.section('old days and months are kept');
  {const old={days:{'2024-01-01':{PostEx:[9]},'2026-01-05':{PostEx:[5]},'2026-02-01':{PostEx:[7]},'2026-02-09':{PostEx:[8]}},cities:{'2024-01':{X:[1,1,0]},'2026-01':{Lahore:[50,40,5]},'2026-02':{Lahore:[9,9,0]}}};
    const m=C.crcMerge(old,NOW,count({postex:[px('1','2026-02-01','Return'),px('2','2026-01-28','Return')]}));
    s.eq('a day out of the window keeps its count',m.days['2026-01-05'].PostEx[0],5);s.eq('a day in the window is new',m.days['2026-02-01'].PostEx[0],1);
    s.ok('a day in the window with no parcel any more goes',!m.days['2026-02-09']);s.ok('over 400 days goes',!m.days['2024-01-01']&&!m.cities['2024-01']);
    s.eq('a month read only in part keeps its count',m.cities['2026-01'].Lahore.join(),'50,40,5');s.eq('a whole month is new',m.cities['2026-02'].Lahore.join(),'1,0,1');}

  s.section('size');
  {const r={days:{},cities:{},still:Array.from({length:600},(_,i)=>({c:'PostEx',n:'12345678901234'+i,o:'#1234567_2',city:'Some Long City Name Here',s:'2026-01-01',u:'2026-01-01',b:1}))};
    for(let i=0;i<401;i++)r.days[C.crcAdd('2026-01-01',-i)]={PostEx:new Array(28).fill(1234),Bridge:new Array(28).fill(1234)};
    for(let m=10;m<24;m++){r.cities['20'+m+'-01']={};for(let c=0;c<500;c++)r.cities['20'+m+'-01']['City With A Name '+c]=[1234,1234,1234];}
    const d=C.crcPack(NOW,r);s.ok('a full year, 500 cities a month, 600 rows: under 1 MB ('+d.data.length+' bytes)',d.data.length<C.CRC_MAX_BYTES);
    s.ok('few fields, so the limit on index entries is far',Object.keys(d).length===3);
    let t='';try{C.crcPack(NOW,{a:'x'.repeat(900000)});}catch(e){t=e.message;}s.ok('too big is refused, not saved',/too big/.test(t));}

  s.section('exchanges');
  {const os=[ord(50),ord(60,{name:'EX60',exchange_of:'#50'}),ord(61,{name:'EX61',exchange_of:'#12'}),ord(62,{name:'EX62',exchange_of:'#13'})];
    s.eq('pairs, and the originals to look up',JSON.stringify(C.crcPairs(os,{'962':'913'})),'{"p":{"960":"950"},"need":[12]}');
    s.eq('at most '+C.CRC_PAIRS_MAX+', the newest stay',Object.keys(C.crcPairsKeep(Object.fromEntries(Array.from({length:C.CRC_PAIRS_MAX+5},(_,i)=>[1000+i,'1'])),{})).length+','+(C.crcPairsKeep({'1000':'1'},{'1001':'2'})['1001']),C.CRC_PAIRS_MAX+',2');}

  s.section('the job');
  const seed=()=>({postex_orders:{a:px('a1','2026-03-01','Delivered'),b:px('b1','2026-03-05','Booked'),old:px('z','2025-01-01','Delivered')},
    shopify_orders:{'970':Object.assign(ord(70),{created_at:at('2026-03-04')}),'950':Object.assign(ord(50),{created_at:at('2025-06-01')}),'960':Object.assign(ord(60,{exchange_of:'#50',fulfillments:[ful('B60','2026-03-02')]}),{created_at:at('2026-03-01')})},
    bridge_parcels:{'8':{mode:'test',trackingNumber:'T',stage:'transit',bookedAt:NOW}},shopify_sync_meta:{exchanges:{at:1,p:{'5':'4'}}}});
  const good={days:{'2025-10-01':{PostEx:[1,1]}},cities:{},still:[]};
  {const f=fakeDb(seed()),r=await run(f.db,NOW);
    s.ok('it runs',r.ok,r.error);s.eq('it writes these two and nothing else',f.st.writes.join(),'postex_sync_meta/couriers,shopify_sync_meta/exchanges');s.eq('in one go',f.st.batches,1);
    s.eq('an original from before the window is looked up, old pairs stay',JSON.stringify(f.cols.shopify_sync_meta.exchanges),JSON.stringify({at:NOW,p:{'5':'4','960':'950'}}));
    s.eq('first time: 140 days',r.start,C.crcAdd(C.crcDay(NOW),-140));s.ok('test parcels of Bridge are not read',r.read.bridge===0);
    const d=JSON.parse(f.cols.postex_sync_meta.couriers.data);s.ok('both couriers are counted',d.days['2026-03-01'].PostEx[1]===1&&d.days['2026-03-02'].Bridge[0]===1);}
  {const c=seed();c.postex_sync_meta={couriers:Object.assign(C.crcPack(1,good),{error:'x',errorAt:1})};const f=fakeDb(c),r=await run(f.db,NOW),d=f.cols.postex_sync_meta.couriers;
    s.eq('later nights: 80 days',r.start,C.crcAdd(C.crcDay(NOW),-80));s.ok('the old day is still there, the old error is gone',JSON.parse(d.data).days['2025-10-01']&&!d.error);}
  for(const [name,o] of [['PostEx does not answer',{fail:'postex_orders'}],['Shopify orders do not answer',{fail:'shopify_orders'}],['Bridge does not answer',{fail:'bridge_parcels'}],['a short read',{short:'postex_orders'}],['a short read of orders',{short:'shopify_orders'}],['the save fails',{fail:'commit'}]]){
    const c=seed();c.postex_sync_meta={couriers:C.crcPack(1,good)};const before=c.postex_sync_meta.couriers.data,f=fakeDb(c,o),r=await run(f.db,NOW),d=f.cols.postex_sync_meta.couriers;
    s.ok(name+': the error and nothing else',!r.ok&&d.data===before&&d.at===1&&!!d.error&&d.errorAt===NOW&&f.cols.shopify_sync_meta.exchanges.at===1&&f.st.writes.length===1,JSON.stringify(r));}
  {const c=seed();c.postex_orders={};const f=fakeDb(c),r=await run(f.db,NOW);s.ok('no parcel at all is a failed read, never a count of zero',!r.ok&&!f.cols.postex_sync_meta.couriers.data);}
  {const c=seed();c.postex_sync_meta={couriers:{v:1,at:1,data:'{"days":'}};const f=fakeDb(c),r=await run(f.db,NOW);s.ok('a damaged count is not replaced by an empty start',!r.ok&&f.cols.postex_sync_meta.couriers.data==='{"days":');}
  {const c=seed();for(let i=0;i<5003;i++){c.postex_orders['p'+i]=px('p'+i,'2026-03-0'+(1+i%9),'Delivered');c.shopify_orders['x'+i]=Object.assign(ord(100000+i),{created_at:at('2026-03-0'+(1+i%9))});}const f=fakeDb(c),r=await run(f.db,NOW);s.eq('page by page: every parcel and order once',r.ok&&[r.read.postex,r.read.orders].join(),'5005,5005');}
  {const fs=require('fs'),t=fs.readFileSync(path.join(ROOT,'netlify.toml'),'utf8');s.ok('once a night, 05:40 UTC',/\[functions\."courier-count-background"\]\s*\n\s*schedule = "40 5 \* \* \*"/.test(t));
    const src=fs.readFileSync(path.join(ROOT,'netlify/lib/courier-core.js'),'utf8');s.ok('the core touches no database',!/firebase|collection\(|Date\.now/.test(src));}
  return s;
};
