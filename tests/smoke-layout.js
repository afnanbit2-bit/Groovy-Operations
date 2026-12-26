#!/usr/bin/env node
/* ─────────────────────────────────────────────────────────────────────────
   Layout smoke test.  `node tests/smoke-layout.js`

   Renders real markup from the real modules, puts it in a real browser with
   the real stylesheet, and MEASURES it. Everything else in tests/ proves
   logic; this is the first thing here that can see a layout.

   It exists because of a bug that shipped: the Team directory on the
   Profile page put the person's name and the action buttons in one flex row
   inside a 220px grid tile. The buttons are flex-shrink:0 and the name is
   flex:1;min-width:0, so the name was squeezed to EXACTLY ZERO WIDTH and
   every row rendered anonymously — you could not tell whose profile was
   whose. Measured after the fix: 0px → 177px at the same window width. The
   assertion suites were all green through the whole thing, because the name
   was in the DOM the entire time; it just had nowhere to go.

   The same class of failure has bitten this app repeatedly — the board's
   entire top bar invisible for weeks behind a wrong z-index, the delete X
   whose click was retargeted by a pointer capture, the profile photo that
   was a plain <img> with no handler. So the checks are written generally:
   render a fragment, then fail on any element that carries text but
   occupies no width, any container that overflows itself, and any
   CLICKABLE element that is zero-sized, pointer-events:none, or covered by
   something else when the browser hit-tests its centre. Add fragments to
   FRAGMENTS as pages grow.

   Checks each fragment at desktop, laptop and phone widths — a tile that
   fits at 1900px can still collapse at 1280px, which is the width most
   people actually use.

   Skips cleanly (exit 0) when no browser is available.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const http=require('http');
const os=require('os');
const {execFile}=require('child_process');
const ROOT=path.join(__dirname,'..');
const {loadApp}=require('./harness');

function findBrowser(){
  if(process.env.CHROME_BIN&&fs.existsSync(process.env.CHROME_BIN))return process.env.CHROME_BIN;
  const candidates=['/usr/bin/google-chrome','/usr/bin/google-chrome-stable',
    '/usr/bin/chromium','/usr/bin/chromium-browser'];
  for(const c of candidates)if(fs.existsSync(c))return c;
  try{
    const base='/opt/pw-browsers';
    for(const d of fs.readdirSync(base)){
      const p=path.join(base,d,'chrome-linux','chrome');
      if(fs.existsSync(p))return p;
    }
  }catch(e){}
  return null;
}


// Store Accounts fixture: a small, realistic ledger — an overdue credit
// vendor, a cash-terms walk-in, a consumable (gas) vendor, an aged runner
// float, a void row, a pending cash-in and a review flag.
function _acctFixture(){
  const LS={getItem:()=>null,setItem(){},removeItem(){}};
  const pad=n=>String(n).padStart(2,'0');
  const day=n=>{const d=new Date();d.setDate(d.getDate()-n);return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());};
  let seq=0;
  const E=(type,o)=>Object.assign({_id:'e'+(++seq),type,date:day(0),month:day(0).slice(0,7),ts:1000+seq,by:'raees',byName:'Raees',vendorId:null,vendorName:'',person:'',account:null,toAccount:null,source:null,floatId:null,amount:0,lines:[],category:'',ref:'',note:'',photo:null,status:'posted',needsReview:false,reviewFlags:[]},o||{});
  const V=(id,o)=>Object.assign({_id:id,name:id,kind:'goods',terms:{mode:'credit',creditDays:30,creditLimit:0,billDay:0,expectedAmount:0},meter:null,contact:{person:'',phone:'',address:''},supplies:[],notes:'',active:true,openingBalance:0},o||{});
  const app=loadApp({files:['js/store.js','js/store-accounts.js'],currentPage:'acct-ledger',globals:{
    allItems:[{code:'TH1',name:'Thread white 40/2',unit:'cone',balance:20,sizeSpecific:false,_id:'TH1'}],allTransactions:[],allTemplates:[],allRequests:[],allActivePOs:[],
    allStoreCategories:[],allPoIssueRequests:[],allPoEditRequests:[],allPoShortfalls:[],
    auth:{currentUser:{getIdToken:async()=>'tok'}},localStorage:LS,
    _ilPage:1,_ilQ:'',_ilPO:'',_ilDir:'',IL_PER:15,IL_MAX_PAGES:1000,_invFilterCat:'all',_invSearchQ:'',_invSort:'category'}});
  const entries=[
    E('cash_in',{account:'cash',amount:40000,date:day(40),via:'cash',person:'Afnan'}),
    E('cash_in',{account:'mcb',amount:150000,date:day(40),via:'mcb',person:'Ammar',ref:'TRX-88121'}),
    E('purchase',{source:'credit',amount:18000,vendorId:'thread',vendorName:'Karachi Thread House',date:day(38),ref:'INV-2291',category:'Store purchase',lines:[{itemCode:'TH1',desc:'Thread white 40/2',qty:60,unit:'cone',rate:210,total:12600},{itemCode:'TH2',desc:'Thread black 40/2',qty:24,unit:'cone',rate:225,total:5400}],photo:'https://res.cloudinary.com/x/y.jpg',stockPosted:true}),
    E('payment',{account:'mcb',amount:13000,vendorId:'thread',vendorName:'Karachi Thread House',date:day(20),ref:'TRX-88400',photo:'https://res.cloudinary.com/x/z.jpg'}),
    E('purchase',{source:'cash',account:'cash',amount:1450,vendorId:'walk',vendorName:'Walk-in / direct',date:day(6),category:'Maintenance & repairs',lines:[{itemCode:'',desc:'Plumber — washroom tap',qty:1,unit:'',rate:1450,total:1450}]}),
    E('float_out',{_id:'flt1',account:'cash',amount:5000,person:'Noman',date:day(9),note:'packing + thread run'}),
    // a float Abbas OVERSPENT — the excess is owed to him until settled — and
    // a bill with no vendor account at all, paid to a named person
    E('float_out',{_id:'flt2',account:'cash',amount:2000,person:'Abbas',date:day(4),category:'Fuel & transport',note:'petrol for the Shershah run'}),
    E('purchase',{source:'float',floatId:'flt2',person:'Abbas',amount:2600,payee:'PSO pump, Korangi',date:day(3),category:'Fuel & transport',expense:true,photo:'https://res.cloudinary.com/x/z.jpg',lines:[{itemCode:'',desc:'Petrol — 2 round trips',qty:1,unit:'',rate:2600,total:2600}]}),
    E('purchase',{source:'cash',account:'cash',amount:900,payee:'Ali electrician',date:day(1),category:'Maintenance & repairs',expense:true,lines:[{itemCode:'',desc:'Fan rewiring, cutting hall',qty:1,unit:'',rate:900,total:900}]}),
    E('purchase',{source:'float',floatId:'flt1',person:'Noman',amount:3200,vendorId:'walk',vendorName:'Walk-in / direct',date:day(8),category:'Store purchase',lines:[{itemCode:'',desc:'Packing tape ×24',qty:24,unit:'roll',rate:133.33,total:3200}]}),
    E('purchase',{source:'cash',account:'cash',amount:800,vendorId:'walk',vendorName:'Walk-in / direct',date:day(5),status:'void',voidReason:'entered twice',voidedBy:'raees',lines:[{itemCode:'',desc:'Tea & biscuits',qty:1,unit:'',rate:800,total:800}]}),
    E('transfer',{account:'mcb',toAccount:'cash',amount:20000,date:day(3),note:'ATM withdrawal for the drawer'}),
    // the two banks added in Oct 2026: GROOVY MCB (the second MCB account) and UBL
    E('cash_in',{account:'groovymcb',amount:85000,date:day(12),via:'groovymcb',person:'Ammar',ref:'TRX-99001'}),
    E('cash_in',{account:'ubl',amount:64000,date:day(11),via:'ubl',person:'Afnan',ref:'UBL-5521'}),
    E('transfer',{account:'groovymcb',toAccount:'ubl',amount:15000,date:day(7),note:'top-up for the UBL standing order'}),
    E('payment',{account:'ubl',amount:4500,vendorId:'thread',vendorName:'Karachi Thread House',date:day(5),ref:'UBL-5560',photo:'https://res.cloudinary.com/x/z.jpg'}),
    E('purchase',{source:'cash',account:'cash',amount:12500,vendorId:'walk',vendorName:'Walk-in / direct',date:day(2),category:'Maintenance & repairs',needsReview:true,reviewFlags:['over limit','no receipt'],lines:[{itemCode:'',desc:'Generator service',qty:1,unit:'',rate:12500,total:12500}]}),
    E('cash_in',{account:'cash',amount:10000,status:'pending',date:day(1),via:'cash',person:'Afnan',by:'afnan',byName:'Afnan'})
  ];
  const vendors=[
    V('thread',{name:'Karachi Thread House',contact:{person:'Bilal',phone:'0300-1234567',address:'Shershah, Karachi'},supplies:['Thread','Elastic'],terms:{mode:'credit',creditDays:30,creditLimit:50000,billDay:0,expectedAmount:0}}),
    V('walk',{name:'Walk-in / direct',terms:{mode:'cash',creditDays:0,creditLimit:0,billDay:0,expectedAmount:0}}),
    V('net',{name:'Nayatel',kind:'utility',terms:{mode:'weekly',creditDays:0,creditLimit:0,billDay:0,billWeekdays:[3,6],expectedAmount:2500},contact:{person:'',phone:'',address:''}}),
    V('gas',{name:'Pak Gas Agency',kind:'consumable',terms:{mode:'monthly',creditDays:0,creditLimit:0,billDay:5,expectedAmount:30000},meter:{type:'weighed',unit:'kg',rate:300,label:'Gas'},contact:{person:'',phone:'021-1234567',address:''}})
  ];
  const seed=a=>a.run(`acctEntries=${JSON.stringify(entries)};acctVendors=${JSON.stringify(vendors)};acctCloses=[];acctSettings={approvalLimit:10000,receiptRequiredAbove:2000,floatWarnDays:3,floatRedDays:7,categories:ACCT_DEFAULTS.categories,runners:['Noman']};_acctLoaded=true;_storeLoadAttempted=true;_acctSort(acctEntries);1`);
  return {app,seed};
}

// ── the fragments under test ─────────────────────────────────────────────
// Each returns real HTML from the real module. Names are filled in here
// because the modules hydrate them with textContent at runtime, which the
// node harness's stub DOM records but does not put into the markup — the
// hydration itself is covered by tests/profile.test.js.
// The calendar's week, built once for two fragments (session 2, P1.6).
function tbWeekFragment(byPerson){
  const app=loadApp({
    files:['js/shared.js','js/auth.js','js/theboard.js'],currentPage:'tb-calendar',
    globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}
  });
  app.run("session={uid:'u-ammar',u:'ammar',name:'Ammar',role:'owner',email:'ammar@groovy.op'}");
  app.run("userProfiles=[{uid:'u-ammar',username:'ammar',displayName:'Ammar'},{uid:'u-afnan',username:'afnan',displayName:'Afnan'},{uid:'u-dani',username:'daniyal',displayName:'Daniyal Tufail'},{uid:'u-must',username:'mustafa',displayName:'Mustafa'},{uid:'u-saim',username:'saim',displayName:'Saim'}]");
  app.run("tbLists=[];tbLoaded=true;_tbLoadErrors=[];tbConfig={markers:[{label:'launch',date:'2026-10-30'}]}");
  app.run("tbItems=[tbDecodeItem({id:'g1',title:'ALL ASSETS IN',kind:'gate',locked:true,lockedBy:'u-ammar',status:'open',visibility:'shared',ownerUid:'u-ammar',assigneeUids:['u-dani'],date:'2026-10-15'}),"
    +"tbDecodeItem({id:'i2',title:'shoot 2 — knit + outerwear',status:'open',visibility:'shared',ownerUid:'u-ammar',assigneeUids:['u-ammar'],date:'2026-10-16'}),"
    +"tbDecodeItem({id:'u1',title:'denim bulk lands — no date yet, and the title runs on',status:'open',visibility:'shared',ownerUid:'u-ammar',assigneeUids:['u-ammar']}),"
    +"tbDecodeItem({id:'u2',title:'knit bulk lands',status:'open',visibility:'shared',ownerUid:'u-ammar',assigneeUids:['u-ammar']})]");
  app.run("_tbCalAnchor='2026-10-15';_tbCalView='week';_tbCalFilters.scope='all';_tbTrayOpen=true;_tbCalRows="+(byPerson?'true':'false')+";_tbHydrateQueue=[]");
  let out=app.run('_tbCalendar()');
  app.run('_tbHydrateQueue').forEach(x=>{ out=out.replace(new RegExp('(id="'+x.id+'"[^>]*>)'),'$1'+String(x.text).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))); });
  return out;
}

// Board fragments hydrate every user string with textContent, so a fragment
// that did not fill them in would measure EMPTY boxes and prove nothing.
function tbFillSlots(app,html){
  let out=html;
  app.run('_tbHydrateQueue').forEach(x=>{
    out=out.replace(new RegExp('(id="'+x.id+'"[^>]*>)'),'$1'+String(x.text).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c])));
  });
  return out;
}
function tbBoardApp(page){
  const app=loadApp({
    files:['js/shared.js','js/auth.js','js/theboard.js'],currentPage:page,
    globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}
  });
  // js/auth.js declares `session` at top level and clobbers the option.
  app.run("session={uid:'u-ammar',u:'ammar',name:'Ammar',role:'owner',email:'ammar@groovy.op'}");
  app.run("userProfiles=[{uid:'u-ammar',username:'ammar',displayName:'Ammar'},{uid:'u-afnan',username:'afnan',displayName:'Afnan'},{uid:'u-dani',username:'daniyal',displayName:'Daniyal Tufail'},{uid:'u-must',username:'mustafa',displayName:'Mustafa'},{uid:'u-saim',username:'saim',displayName:'Saim'}]");
  app.run("tbLists=[{id:'l1',title:'Winter Drop 2027',kind:'shared',adminUid:'u-ammar',memberUids:['u-ammar'],color:'moss'}]");
  app.run("tbLoaded=true;_tbLoadErrors=[];tbConfig={markers:[{label:'launch',date:'2026-10-30'},{label:'founders out',date:'2026-11-01'}]}");
  return app;
}

// Master Accounts (js/master-accounts.js): a small, realistic book built by
// the core itself — an opening, a rent payment against the cost register, a
// flagged fabric bill, a courier collection, an Unlabelled spend, a drawing,
// a void, an edited one, a transfer waiting for Ammar, a count that came up
// short — and the drawer mirrored from Store Accounts.
function _maFixture(){
  const LS={getItem:()=>null,setItem(){},removeItem(){}};
  const app=loadApp({files:['js/ma-core.js','js/master-accounts.js'],currentPage:'ma-overview',
    session:{uid:'u-afnan',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'},globals:{localStorage:LS}});
  app.run(`(()=>{
    const IDX=maChartIndex(maChart('groovy')),S=MA_DEFAULT_SETTINGS,T=Date.UTC(2026,8,20,6);
    const n={journal:0,transfer:0,count:0};
    const add=(dt,i,by,x)=>{const m={by:by||'afnan',byName:by==='ammar'?'Ammar':'Afnan',ts:T+(n[dt]+1)*60000};if(dt==='count')m.bookBalance=x.book;
      const d=maBuildDoc(dt,i,m,IDX,S);n[dt]++;d.no=maDocNo(dt,d.fy,n[dt]);d.id=d.no;Object.assign(d,(x&&x.doc)||{});maData[_MA_DOC_KEY[dt]].push(d);return d;};
    maData.parties=[
      {id:'p1',kind:'vendor',name:'Al-Karam Textiles',code:'ALKA',active:true,costCentre:'factory',contact:{person:'Bilal',phone:'0300-1234567'},notes:'Fabric mill in Faisalabad; bills monthly',vendor:{roles:['fabric_mill'],tax:{regime:'sales'},terms:{mode:'credit',creditDays:30,creditLimit:750000,from:'2026-08-01'},termsHistory:[{mode:'cash',from:'2026-07-01',to:'2026-07-31',by:'afnan',reason:'Moved to credit after the first three orders'}],rateCard:[{id:'r1',item:'Single jersey 180 GSM',unit:'kg',rate:1180,validFrom:'2026-07-01',validTo:'2026-08-31',by:'afnan'},{id:'r2',item:'Single jersey 180 GSM',unit:'kg',rate:1240,validFrom:'2026-09-01',by:'afnan'}]}},
      {id:'p2',kind:'vendor',name:'Al-Hamd Washing',code:'ALHA',active:true,vendor:{roles:['washing'],tax:{regime:'none'},terms:{mode:'weekly',billWeekdays:[3,6],from:'2026-07-01'},termsHistory:[],rateCard:[]}},
      {id:'p3',kind:'vendor',name:'Iqbal Estates (factory landlord, Korangi Industrial Area)',code:'IQBA',active:true,vendor:{roles:['rent'],tax:{regime:'none'},terms:{mode:'monthly',billDay:5,from:'2026-07-01'},termsHistory:[],rateCard:[]}},
      {id:'p4',kind:'courier',name:'PostEx',code:'POST',active:true}];
    maData.commitments=[
      {id:'c1',name:'Rent — factory',kind:'fixed',cadence:'monthly',dueDay:5,amountExpected:150000,account:'6040',holder:'1020',party:'p3',costCentre:'factory',active:true},
      {id:'c2',name:'Electricity — K-Electric, the cutting hall and the stitching floor',kind:'fixed',cadence:'monthly',dueDay:12,amountExpected:62000,account:'6030',holder:'1020',costCentre:'factory',active:true},
      {id:'c3',name:'Shopify subscription',kind:'fixed',cadence:'monthly',dueDay:28,amountExpected:11500,account:'6100',holder:'1020',costCentre:'online',active:true}];
    add('journal',{kind:'opening',date:'2026-07-01',lines:[{account:'1020',side:'dr',amount:1850000},{account:'1011',side:'dr',amount:220000},{account:'1012',side:'dr',amount:145000},{account:'2110',side:'cr',amount:1500000}]});
    add('journal',{kind:'money_out',date:'2026-09-05',holder:'1020',account:'6040',party:'p3',partyKind:'vendor',amount:150000,commitmentId:'c1',commitmentPeriod:'2026-09',costCentre:'factory',tax:{kind:'none'}});
    add('journal',{kind:'money_out',date:'2026-09-09',holder:'1020',account:'5010',party:'p1',partyKind:'vendor',amount:412000,tax:{kind:'sales',rate:18,inclusive:true,claimable:true},costCentre:'factory',po:'PO-1043'},'afnan',{doc:{flags:[{rule:'evidence.missing',message:'No bill or receipt attached (₨4,12,000).',field:'attachments'}]}});
    const e=add('journal',{kind:'money_out',date:'2026-09-14',holder:'1011',account:'5050',party:'p2',partyKind:'vendor',amount:38500,tax:{kind:'none'},costCentre:'factory'});
    e.rev=2;e.edits=[{at:T+5000,by:'ammar',byName:'Ammar',reason:'The washing bill said 38,500',fields:['amount'],before:{amount:36500},after:{amount:38500}}];
    add('journal',{kind:'money_in',date:'2026-09-16',holder:'1011',account:'4010',party:'p4',partyKind:'courier',amount:486200,tax:{kind:'none'},channel:'online_cod',note:'CPR collected by hand'});
    add('journal',{kind:'money_out',date:'2026-09-18',holder:'1012',account:'9020',payee:'Cash — not sure yet',amount:6500,tax:{kind:'none'},note:'Receipt lost'},'ammar');
    add('journal',{kind:'drawing',date:'2026-09-22',holder:'1012',owner:'ammar',amount:40000},'ammar');
    const v=add('journal',{kind:'money_out',date:'2026-09-19',holder:'1011',account:'6070',payee:'Stationers',amount:1200,tax:{kind:'none'}});
    Object.assign(v,{status:'void',voidedAt:T,voidedBy:'afnan',voidedByName:'Afnan',voidReason:'Entered twice'});
    add('transfer',{date:'2026-09-17',from:'1011',to:'1020',amount:400000,note:'Deposited'});
    add('transfer',{date:'2026-09-23',from:'1011',to:'1012',amount:25000,note:'For the Saturday pay run'});
    add('count',{date:'2026-09-15',holder:'1012',counted:144000},'ammar',{book:145000,doc:{note:'Short by a thousand'}});
    maData.audit=[{action:'post',target:{dt:'journal',id:'JV-27-0002',no:'JV-27-0002'},detail:'Money out ₨1,50,000',by:'afnan',byName:'Afnan',at:T},{action:'edit',target:{dt:'journal',id:'JV-27-0004',no:'JV-27-0004'},detail:'rev 2 · amount — The washing bill said 38,500',by:'ammar',byName:'Ammar',at:T+5000}];
    _maMirror={ok:true,cash:52000,why:'',at:Date.now()};maLoaded=true;_maLoadErrs=[];_maInvalidate();
    // A session in use: since M1.6b a form, like every paint, asks the idle
    // re-lock first, and this fixture has no signed-in account to vouch for
    // it — without a touch every form here would silently not open.
    _maTouch();
    return 1;})()`);
  return app;
}

// Master Accounts M2 — the courier book on top of _maFixture(): PostEx's
// derived receipts (one flagged, one late, one from before the books), a TCS
// statement, a Bykea one, a collection that differs and has no receipt, one
// that waits for Raees on paper, one voided, and the rollup's last run.
function _maCourierFixture(){
  const app=_maFixture();
  const MAC=require('../js/ma-core.js');
  const S=MAC.maSettings(null),IDX=MAC.maChartIndex(MAC.maChart('groovy',[]));
  let n=0;
  const px=o=>{n++;return Object.assign({trackingNumber:'PX'+String(n).padStart(5,'0'),status:'Delivered',statusCategory:'delivered',dispatched:true,
    transactionDate:'2026-07-08T10:00:00',orderPickupDate:'2026-07-09T09:00:00',orderDeliveryDate:'2026-07-10T16:00:00',cod:3000,transactionFee:180,transactionTax:28.8,
    reversalFee:0,reversalTax:0,upfrontPayment:0,reservePayment:0,balancePayment:0,syncedAt:1790000000000,cprCheckedAt:1790100000000},o);};
  const parcels=[
    px({trackingNumber:'PA',cod:3000,cprNumber_1:'CPR-2026-00417',cpr1Date:'2026-09-08',upfrontPayment:2400,orderDeliveryDate:'2026-09-03T12:00:00'}),
    px({trackingNumber:'PB',cod:2000,cprNumber_1:'CPR-2026-00417',cpr1Date:'2026-09-08',upfrontPayment:1500,cprNumber_2:'CPR-2026-00431',cpr2Date:'2026-09-15',reservePayment:200,orderDeliveryDate:'2026-09-04T12:00:00'}),
    px({trackingNumber:'PC',cod:1000,transactionFee:100,transactionTax:16,cprNumber_1:'CPR-2026-00452',cpr1Date:'2026-09-25',upfrontPayment:800,orderDeliveryDate:'2026-09-22T12:00:00'}),
    px({trackingNumber:'PD',status:'En-Route',statusCategory:'in_transit',orderDeliveryDate:null,cod:1800,transactionDate:'2026-09-27T10:00:00',orderPickupDate:'2026-09-28T09:00:00'})];
  const der=MAC.maCprDerive(parcels,{from:'2026-07-01',today:'2026-09-29'});
  const docs=MAC.maCourierDocs(der,S);
  docs.forEach(d=>{if(d.id==='postex-CPR-2026-00452')d.flags=[{rule:'cpr.split_mismatch',message:'PostEx paid ₨800 on it where its parcels come to ₨884.',field:null}];});
  const ATT={publicId:'ma/'+'a'.repeat(64),format:'jpg',type:'authenticated',resourceType:'image'};
  const tcs=MAC.maBuildDoc('cpr',{courier:'tcs',date:'2026-07-31',ref:'TCS-JUL-2026-STATEMENT-OF-ACCOUNT',attachments:[ATT],lines:[{date:'2026-07-10',parcels:12,cod:35000,fee:1750,tax:280}]},{by:'afnan',byName:'Afnan',ts:1790000000000},IDX,S);
  tcs.id='CS-27-0001';tcs.no='CS-27-0001';
  const byk=MAC.maBuildDoc('cpr',{courier:'bykea',date:'2026-09-20',ref:'BY-0920',attachments:[ATT],lines:[{date:'2026-09-19',parcels:3,cod:9000,fee:450,tax:72}]},{by:'afnan',byName:'Afnan',ts:1790000000000},IDX,S);
  byk.id='CS-27-0002';byk.no='CS-27-0002';
  const all=docs.concat([tcs,byk]);
  const col=(inp,by,no,x)=>{const d=MAC.maBuildDoc('collection',inp,{by:by||'afnan',byName:by==='ammar'?'Ammar':'Afnan',ts:1790000000000,cprs:all},IDX,S);d.no=no;d.id=no;return Object.assign(d,x||{});};
  const cl=[
    col({courier:'postex',holder:'1011',amount:3850,date:'2026-09-09',cprNos:['postex-CPR-2026-00417'],collectedBy:'Noman (rider) and a very long second name to see it wrap',note:'Rider kept 50 for fuel',attachments:[]},'afnan','CL-27-0001'),
    col({courier:'postex',holder:'1010',amount:200,date:'2026-09-16',cprNos:['postex-CPR-2026-00431'],attachments:[ATT]},'afnan','CL-27-0002'),
    col({courier:'postex',holder:'1011',amount:100,date:'2026-09-16',cprNos:[],attachments:[]},'afnan','CL-27-0003',{status:'void',voidedAt:1790000000000,voidedBy:'afnan',voidedByName:'Afnan',voidReason:'Entered twice'})];
  cl[2].refs={cprNos:[]};
  app.run('(()=>{maData.cpr='+JSON.stringify(all)+';maData.collection='+JSON.stringify(cl)+';maData.runs=[{id:"rollup",state:"done",ok:true,at:Date.UTC(2026,8,29,3,45),day:"2026-09-29",parcels:4,created:6,updated:1,voided:0,transit:'+JSON.stringify(der.transit)+',issueCount:1,issues:[{rule:"cpr.split_mismatch",message:"PostEx paid ₨800 on CPR-2026-00452 where its parcels come to ₨884."}],checks:{}}];_maInvalidate();return 1;})()');
  return app;
}


// Seeds the Article Explorer fragments: five articles with weekly sales over ~40 weeks.
function _axSeed(app){
  const arts=[['GST073','Effortless Tee','Deep Blue','Tees',280],['GD007','Denim Jort With A Very Long Name Indeed','Indigo','Jorts',400],
    ['GHW001','Trucker Cap','Black','Caps',120],['GJ014','Zip Hoodie','Charcoal','Hoodies',200],['GCO001','Co-ord Set','Sand','Sets',90]];
  const prods=[],lis=[];
  arts.forEach(([code,title,color,cat,live],ai)=>{
    ['S','M','L'].forEach((sz,k)=>prods.push({_id:code+sz,sku:code+'-'+sz,product_title:title,color,size:sz,product_type:cat,status:'active',published_at:new Date(Date.now()-live*86400000).toISOString(),image_url:ai===2?'':'https://cdn.shopify.com/s/files/1/0001/files/'+code+'.jpg?v=1'}));
    for(let w=0;w<40;w++){
      const ago=w*7+1;if(ago>live)continue;
      const q=Math.max(0,Math.round(6+5*Math.sin((w+ai*3)/4)+ai*2-(w>30?4:0)));
      if(q)lis.push({sku:code+'-'+['S','M','L'][w%3],quantity:q,price:1800+ai*400,order_created_at:new Date(Date.now()-ago*86400000).toISOString(),financial_status:'paid'});
    }
  });
  app.run('_siProducts='+JSON.stringify(prods));
  app.run('_siLineItems='+JSON.stringify(lis));
  app.run('_siSnapshot={items:{a:{sku:"GST073-S",available:12},b:{sku:"GST073-M",available:0},c:{sku:"GST073-L",available:5}}}');
  // 70 daily snapshots (the exposure metrics and the scorecard read them). Five stock shapes:
  // steady, runs out 20 days ago, always low, plenty and never selling, no stock rows at all (GCO001).
  app.run('(()=>{const t=_siAxDayNum(_siPktDate(0)),docs=[];for(let k=69;k>=0;k--){const date=_siAxDayStr(t-k),it={};'+
    'it.a={sku:"GST073-S",available:40+(k%9)};it.b={sku:"GST073-M",available:k<20?0:30};it.c={sku:"GST073-L",available:8};'+
    'it.d={sku:"GD007-28",available:k<20?0:25};it.e={sku:"GHW001",available:k%13};it.f={sku:"GJ014-S",available:300};it.g={sku:"GJ014-M",available:200};'+
    'docs.push({date,items:it});}_siHist=_siAxBuildHistory(docs);_siHistState="ok";_siAxCache=null;})()');
  app.run('_siWeeklyCloses=[{week_ending:"2026-09-26",week_starting:"2026-09-20",top_sku:{sku:"GST073-S",quantity:11}}]');
}

// Needs Attention seed (Oct 2026): ~14 articles over the last 90 days (relative to today, so the weekly shapes always exist), with every
// issue type: run-outs (critical and act), a stock-out, a size hole, an overstock, dead stock, a fading seller and a voided-unit data check.
// Inventory Intel ▸ Make next and Sell off (js/stock-plan.js, 26 Dec 2026): the real section markup inside the takeover (bar, rail with counts), from the invented shop
// of tests/stock-plan-screens.test.js. Line tabs, the careful-count boxes, the order-by row, size boxes, rows, a product's table by size, and the plain states.
// Every control must be reachable at 44 px, the red and amber inks must read on their grounds in both themes, and nothing may be wider than a 360 px phone.
const _STKP_POS='{const P=(id,n,x)=>Object.assign({id,code:"GT901",qty:30,sizes:{M:30},createdAt:_siPktDate(n),flow:2,poStatus:"in_production",currentStage:"cutting"},x),C={cutAt:_siPktDate(-2)+"T10:00:00Z",cutQty:{M:28}};'
  +'const L=[P("PO-1",0,{poStatus:"reserved",currentStage:null}),P("PO-2",-2),P("PO-3",-14,Object.assign({},C,{currentStage:"stitching"})),P("PO-4",-20,Object.assign({},C,{currentStage:"completed",stages:{qc:{doneAt:_siPktDate(-1)+"T10:00:00Z"}}})),P("PO-5",-6,{poStatus:"cancelled"}),P("PO-6",-60),P("PO-7",-12,{flow:undefined,qty:150,sizes:{M:150}})];'
  +'_siPoGot({forEach(f){L.forEach(d=>f({id:d.id,data:()=>d}));}});}';
function _stkpFragment(o){
  const a=require('./stock-plan-screens.test.js').app(o.app||{});
  return a.ready().then(()=>o.hash?a.go(o.hash):null).then(()=>{
    if(o.run)a.R(o.run);
    const html=a.html(),chrome=a.R('_siTkChromeHtml()');
    (o.need||[]).forEach(re=>{if(!re.test(html))throw new Error('stock plan fragment: '+re+' is not in the markup');});
    const script='<script>(function(){var b=document.body,m=document.getElementById("main-content");b.classList.add("si-fullscreen");document.documentElement.classList.add("si-fullscreen");m.classList.add("si-takeover");m.style.padding="";})();<\/script>';
    return{html:'<div id="si-content">'+html+'</div>'+chrome+script};
  });
}
// Inventory Intel ▸ Money (js/stock-money.js, 26 Dec 2026), owners only: the real section markup inside the takeover, from the invented shop and the stand-in database of
// tests/stock-money.test.js with a few invented costs typed. The costing table, the chain with a what-if, the tables that fold on a phone, and the refused-database note.
function _stkmFragment(o){
  const m=require('./stock-money.test.js').money(o.app||{});
  return m.a.ready().then(()=>m.open('costs')).then(async()=>{
    if(o.type){const hood=m.R('_stkmC().rowBy.GH901.par.key');m.type(hood,'tot','900');m.type(hood,'sti','300');m.type('shop','run','12');m.type('shop','del','250');m.type('shop','ads','600000');m.type('shop','tgt','25');await m.tick(40);}
    if(o.run)m.R(o.run);
    const html=await m.open(o.sub||'costs'),chrome=m.R('_siTkChromeHtml()');
    (o.need||[]).forEach(re=>{if(!re.test(html))throw new Error('money fragment: '+re+' is not in the markup');});
    const script='<script>(function(){var b=document.body,m=document.getElementById("main-content");b.classList.add("si-fullscreen");document.documentElement.classList.add("si-fullscreen");m.classList.add("si-takeover");m.style.padding="";})();<\/script>';
    return{html:'<div id="si-content">'+html+'</div>'+chrome+script};
  });
}
function _tkFragment(min,inBody){
  const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
    globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
  _naSeed(app);
  app.run('_siSection="attention";_siNaSel="";_siNaFilter="all";_siNaWatchOpen=true;_siNaShow={critical:false,act:false,watch:false};_siTkMin='+(min?'true':'false'));
  const chrome=app.run('_siTkChromeHtml()'),na=app.run('_siNaSectionHtml()');
  const script='<script>(function(){var b=document.body,m=document.getElementById("main-content");b.classList.add("si-fullscreen");'+(min?'b.classList.add("si-rail-min");':'')
    +'document.documentElement.classList.add("si-fullscreen");m.classList.add("si-takeover");m.style.padding="";'
    +(inBody?'["si-tk-bar","si-tk-rail"].forEach(function(i){b.appendChild(document.getElementById(i));});':'')+'})();<\/script>';
  const out={html:'<button class="btn-sm" onclick="void 0">First control in the content</button><div id="si-content">'+na+'</div>'+chrome+script};
  if(min)out.widths=[1900,1280];
  return Promise.resolve(out);
}
// Production Ops shell (12 Oct 2026): the REAL js/ph-ui.js run over tests/ph-dom.js's small DOM, with js/ph-core.js + js/ph-data.js reading a
// fake Firestore (one collection refused, one with a long hostile-ish name), then SERIALISED to markup. Variants: manager / Uzaib (view only),
// rail expanded / collapsed, and (inBody) the bar and rail moved to <body> as _phTkMount does, so the probe hit-tests the CONTENT against them.
async function _phFragment(o){
  o=o||{};
  const vm=require('vm'),domkit=require('./ph-dom');
  const bad=()=>Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'});
  const DATA={po_drafts:[{id:'DRAFT-1'},{id:'DRAFT-2'}],po_cut_jobs:[],cutting_masters:[{id:'CM-001',name:'Hassan'},{id:'CM-002',name:'Alam With A Very Long Name That Must Wrap Onto Several Lines Instead Of Clipping'}],ph_standards:[{id:'GST073'}],'ph_settings/main':{capacity:1}};
  const rows=p=>(DATA[p]||[]).map(r=>({id:r.id,data:()=>{const c=Object.assign({},r);delete c.id;return c;}}));
  const app=loadApp({files:['js/ph-core.js','js/ph-data.js','js/ph-i18n.js'],currentPage:'prod-ops',session:o.floor?{uid:'u-uzaib',u:'uzaib',name:'Uzaib',role:'viewer'}:{uid:'u-afnan',u:'afnan',name:'Afnan',role:'owner'},globals:{
    localStorage:{getItem:()=>null,setItem(){},removeItem(){}},
    collection:(db,...p)=>({path:p.join('/')}),doc:(db,...p)=>({path:p.join('/')}),query:c=>c,orderBy:()=>({}),limit:()=>({}),
    getDocs:async q=>{if(o.fail&&q.path==='ph_standards')throw new Error('ph_standards could not be read: '+'a long reason that has to wrap inside the card and never push the page sideways '.repeat(3));if(o.fail&&q.path==='cutting_masters')throw bad();return{docs:rows(q.path),metadata:{fromCache:false}};},
    getDoc:async r=>({exists:()=>!!DATA[r.path],data:()=>Object.assign({},DATA[r.path]),metadata:{fromCache:false}})}});
  const dom=domkit.install(app.ctx);
  app.ctx.console={warn(){},log(){},error(){}};
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js/ph-ui.js'),'utf8'),app.ctx,{filename:'ph-ui.js'});
  if(o.ur)app.run("phI18nSetLang('ur-first')");
  app.ctx.currentPage='prod-ops';
  app.ctx.phRenderPage('prod-ops');
  if(o.tab)app.run('_phUiTab='+JSON.stringify(o.tab));
  app.run('_phTkOnPage()');
  await app.run('phUiLoad()');
  if(o.min)app.run('phToggleRail()');
  app.run('_phUiPaintData();_phTkSync()');
  const canvas=dom.byClass(dom.main,'ph-canvas')[0];
  const chrome=domkit.toHtml(dom.find('ph-tk-bar'))+domkit.toHtml(dom.find('ph-tk-rail'));
  const ur=app.run('phI18nUrduOn()')===true;
  const script='<script>(function(){var b=document.body,m=document.getElementById("main-content");b.classList.add("ph-fullscreen");'+(ur?'b.classList.add("ph-ur");':'')+(o.min?'b.classList.add("ph-rail-min");':'')
    +'document.documentElement.classList.add("ph-fullscreen");m.classList.add("ph-takeover");m.style.padding="";'
    // the bar sits above the scroller's box: without this the probe reads Exit and the toggle as "scrolled away" and never hit-tests them
    +(o.inBody?'':'m.style.overflow="visible";')
    +(o.inBody?'["ph-tk-bar","ph-tk-rail"].forEach(function(i){b.appendChild(document.getElementById(i));});':'')+'})();<\/script>';
  // data-ph-ur-chrome opts into the probe's Urdu-first bar/dock check (68px bar, 76px dock, nothing hanging out of them)
  const out={html:(o.ur&&o.inBody?'<i data-ph-ur-chrome="1" hidden></i>':'')+'<button class="btn-sm" onclick="void 0">First control in the content</button>'+domkit.toHtml(canvas)+chrome+script};
  if(o.min)out.widths=[1900,1280];
  if(o.widths)out.widths=o.widths;
  if(o.heights)out.heights=o.heights;
  if(o.titleMin)out.html='<i data-ph-title-min="1" hidden></i>'+out.html;
  return out;
}
// Production Ops ▸ the three classic pages hosted as rail tabs for the cutting floor (WP-15, Oct 2026): the REAL js/ph-ui.js + js/ph-mod-classic.js over
// tests/ph-dom.js, with stand-in classic markup (long names, a tab strip, rows, a form) in the panel. The bar (note + Refresh), the hosted markup's controls,
// the rail with six items and the dock must be reachable, readable and clear of the content; nothing may overflow sideways.
async function _phclFragment(o){
  o=o||{};
  const vm=require('vm'),domkit=require('./ph-dom');
  const app=loadApp({files:['js/ph-core.js','js/ph-data.js','js/ph-i18n.js'],currentPage:'prod-ops',session:{uid:'u-uzaib',u:'uzaib',name:'Uzaib',role:'viewer'},globals:{
    localStorage:{getItem:()=>null,setItem(){},removeItem(){}},
    collection:(db,...p)=>({path:p.join('/')}),doc:(db,...p)=>({path:p.join('/')}),query:c=>c,orderBy:()=>({}),limit:()=>({}),
    getDocs:async q=>({docs:[],metadata:{fromCache:false}}),getDoc:async r=>({exists:()=>false,data:()=>({}),metadata:{fromCache:false}})}});
  const dom=domkit.install(app.ctx);
  app.ctx.console={warn(){},log(){},error(){}};
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js/ph-ui.js'),'utf8'),app.ctx,{filename:'ph-ui.js'});
  const LONG='A Very Long Article Name That Must Wrap Onto Several Lines Instead Of Clipping Or Pushing The Row Sideways';
  vm.runInContext(`
    var _poRegTab='orders',_fabInvDrillKey=null,patternsLoaded=true,_ptnShopifyLoaded=true,_ptnBlocksLoaded=true,_ptnPomsLoaded=true,_ptnNoticesLoaded=true,_ptnSettingsLoaded=true;
    function renderRegistry(){return '<div class="page-head"><div class="page-title">PO Registry</div><div class="page-sub">12 production orders</div></div><div class="gp-tabs"><button class="gp-tab active" onclick="void 0">Orders</button><button class="gp-tab" onclick="void 0">Cutting / Issue Registry</button></div><div><input placeholder="Search name, code, fabric" style="width:100%"><div class="empty">${LONG}</div></div>';}
    function renderPatternHub(){return '<div class="page-head"><div><h2 style="margin:0">Pattern updates</h2><div style="color:var(--muted);font-size:13px">What changed on a pattern</div></div></div><div style="display:flex;gap:6px;margin-bottom:12px"><button class="btn-sm">Open</button><button class="btn-sm">Acknowledged</button></div><div class="empty">${LONG}</div>';}
    function renderFabricPage(){return '<div class="page-head"><div class="page-title">Fabric Inventory</div></div><div class="gp-tabs"><button class="gp-tab active" onclick="void 0">Stock</button><button class="gp-tab" onclick="void 0">Fabric In</button><button class="gp-tab" onclick="void 0">Issue</button><button class="gp-tab" onclick="void 0">Issue Registry</button></div><div id="fab-tab-content"><div class="empty">${LONG}</div></div>';}
    window.switchFabTab=function(){};`,app.ctx,{filename:'fakes.js'});
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js/ph-mod-classic.js'),'utf8'),app.ctx,{filename:'ph-mod-classic.js'});
  app.ctx.currentPage='prod-ops';
  app.ctx.phRenderPage('prod-ops');
  app.run('_phUiTab='+JSON.stringify(o.tab));
  app.run('_phTkOnPage()');
  await app.run('phUiLoad()');
  app.run('_phUiPaintData();_phTkSync()');
  const canvas=dom.byClass(dom.main,'ph-canvas')[0];
  const chrome=domkit.toHtml(dom.find('ph-tk-bar'))+domkit.toHtml(dom.find('ph-tk-rail'));
  const script='<script>(function(){var b=document.body,m=document.getElementById("main-content");b.classList.add("ph-fullscreen");document.documentElement.classList.add("ph-fullscreen");m.classList.add("ph-takeover");m.style.padding="";["ph-tk-bar","ph-tk-rail"].forEach(function(i){b.appendChild(document.getElementById(i));});})();<\/script>';
  // the panel's string is "existing code" markup: the DOM stub keeps it in innerHTML, so the serialiser needs it spliced in
  const inner=dom.all(canvas,n=>typeof n.innerHTML==='string'&&n.innerHTML!=='')[0];
  let html=domkit.toHtml(canvas);
  if(inner)html=html.replace('<div class="ph-cl-body"></div>','<div class="ph-cl-body">'+inner.innerHTML+'</div>');
  return{html:'<button class="btn-sm" onclick="void 0">First control in the content</button>'+html+chrome+script};
}
// Production Ops ▸ PO Queue (12 Oct 2026): the REAL js/ph-ui.js + js/ph-mod-queue.js (+ pos.js for the Force-advance gate) over tests/ph-dom.js's
// small DOM, with ~14 POs (a hostile-ish long name, an overdue plan, a capacity-late plan, a guessed season, a long master name), serialised to
// markup. Variants: manager board (reserved lane opened), the cutting floor's READ-ONLY board, the Plan dialog (rendered flat), a refused pos read,
// and refused plans/masters. Every control must be reachable, every badge / chip must read on its ground, nothing may overflow sideways.
async function _phqFragment(o){
  o=o||{};
  const vm=require('vm'),domkit=require('./ph-dom');
  const NOW=Date.UTC(2026,9,12,5,0,0),DAYMS=86400000;
  class FixedDate extends Date{constructor(...a){if(a.length===0)super(NOW);else super(...a);}static now(){return NOW;}}
  const bad=()=>Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'});
  const st={};['cutting','bundling','stitching','printing','washing','qc'].forEach(k=>{st[k]={done:false,doneAt:null,doneBy:null};});
  const mk=(id,x)=>[ 'pos/'+id,Object.assign({id:id,flow:2,name:'Effortless Tee',code:'GST073',qty:300,sizes:{S:100,M:200},poStatus:'in_production',currentStage:'cutting',stages:JSON.parse(JSON.stringify(st)),ts:NOW-30*DAYMS,createdAt:'2026-09-12',entryStartedAt:NOW-DAYMS,releasedAt:NOW-DAYMS},x||{})];
  const bundled=JSON.parse(JSON.stringify(st));bundled.cutting={done:true,doneAt:new Date(NOW-4*DAYMS).toISOString(),doneBy:'Uzaib'};
  const closed=JSON.parse(JSON.stringify(bundled));closed.qc={done:true,doneAt:new Date(NOW-3*DAYMS).toISOString(),doneBy:'Faizan'};   // QC Department phase 4: the board is the five-step lifecycle
  const LONG='A Very Long Article Name That Must Wrap Onto Several Lines Instead Of Clipping Or Pushing The Tile Sideways';
  const DATA=Object.fromEntries([
    mk('PO-101'),mk('PO-102',{code:'GD007',name:'Live In Pants',qty:200,ts:NOW-20*DAYMS}),
    mk('PO-103',{code:'GHW001',name:LONG,qty:6000,season:'winter',seasonYear:2026,ts:NOW-10*DAYMS}),
    mk('PO-104',{currentStage:'qc',stages:bundled,cutAt:new Date(NOW-4*DAYMS).toISOString(),cutQty:{S:100,M:195},ts:NOW-25*DAYMS}),
    mk('PO-105',{code:'GD009',name:'Baggy Denim',currentStage:'qc',stages:bundled,cutAt:new Date(NOW-4*DAYMS).toISOString(),cutQty:{S:100,M:200},qcStartedAt:NOW-2*DAYMS,ts:NOW-40*DAYMS}),
    mk('PO-106',{code:'GST100',name:'Draft Tee',poStatus:'reserved',currentStage:undefined,entryStartedAt:undefined,releasedAt:undefined,ts:NOW-2*DAYMS}),
    mk('PO-107',{code:'GST101',name:'Cancelled Tee',poStatus:'cancelled',currentStage:null}),
    mk('PO-108',{code:'GST102',name:'Done Tee',poStatus:'complete',currentStage:'completed',stages:closed,cutAt:new Date(NOW-6*DAYMS).toISOString(),cutQty:{S:100,M:200},qcStartedAt:NOW-5*DAYMS,ts:NOW-90*DAYMS}),
    mk('PO-109',{code:'GX<b>1-VERYLONGCODEWITHOUTANYBREAKSATALLTOPROVEWRAPPING',name:'<img src=x onerror=alert(1)> '+LONG,qty:50,ts:NOW-1*DAYMS}),
    mk('PO-110',{code:'GZZ',name:'Odd Stage',currentStage:'zzz'}),
    mk('PO-111',{code:'GST200',name:'Live Tee',currentStage:'qc',stages:bundled,cutAt:new Date(NOW-2*DAYMS).toISOString(),cutQty:{S:100,M:200},ts:NOW-33*DAYMS}),
    mk('PO-112',{code:'GST201',name:'Overdue Entry Tee',entryStartedAt:NOW-10*DAYMS,ts:NOW-35*DAYMS}),
    mk('PO-113',{code:'GST202',name:'Draft Two',poStatus:'reserved',currentStage:undefined,entryStartedAt:undefined,releasedAt:undefined,ts:NOW-9*DAYMS}),
    mk('PO-114',{code:'GST203',name:'Planned Tee',ts:NOW-5*DAYMS}),
    ['po_cut_jobs/PO-102',{poId:'PO-102',status:'open',rev:1,plannedCutDate:'2026-10-09',masterId:'CM-001',masterName:'Hassan'}],
    ['po_cut_jobs/PO-103',{poId:'PO-103',status:o.locked?'overridden':'open',rev:3,plannedCutDate:'2026-10-20',masterId:'CM-002',masterName:'Alam With A Very Long Name That Must Wrap Onto Several Lines Instead Of Clipping'}],
    ['po_cut_jobs/PO-114',{poId:'PO-114',status:'open',rev:1,plannedCutDate:'2027-01-05',masterId:null,masterName:''}],
    ['cutting_masters/CM-001',{id:'CM-001',name:'Hassan',nameKey:'hassan',kind:'inhouse',active:true}],
    ['cutting_masters/CM-002',{id:'CM-002',name:'Alam With A Very Long Name That Must Wrap Onto Several Lines Instead Of Clipping',nameKey:'alam',kind:'inhouse',active:true}],
    ['ph_settings/main',{dailyCapacity:400}]
  ]);
  const colOf=p=>p.split('/').slice(0,-1).join('/');
  const snap=p=>({id:p.split('/').pop(),exists:()=>p in DATA,data:()=>JSON.parse(JSON.stringify(DATA[p])),metadata:{fromCache:false}});
  const app=loadApp({files:['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-i18n.js','js/po-flow.js','js/pos.js'],currentPage:'prod-ops',
    session:o.floor?{uid:'u-uzaib',u:'uzaib',name:'Uzaib',role:'viewer',email:'uzaib@groovy.op'}:(o.locked?{uid:'u-mustafa',u:'mustafa',name:'Mustafa',role:'manager',email:'mustafa@groovy.op'}:{uid:'u-afnan',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'}),
    globals:{Date:FixedDate,allPOs:[],allPasses:[],allReturns:[],allFabricIn:[],allGPEditRequests:[],allFabricMovements:[],allFabricInventory:[],currentBundles:[],viewingPO:null,
      localStorage:{getItem:()=>null,setItem(){},removeItem(){}},
      collection:(db,...p)=>({path:p.join('/')}),doc:(db,...p)=>({path:p.join('/')}),query:c=>c,orderBy:()=>({}),limit:()=>({}),
      getDocs:async q=>{
        if(o.failPos&&q.path==='pos')throw bad();
        if(o.failPlans&&(q.path==='po_cut_jobs'||q.path==='cutting_masters'))throw bad();
        return{docs:Object.keys(DATA).filter(p=>colOf(p)===q.path).sort().map(snap),metadata:{fromCache:false}};
      },
      getDoc:async r=>snap(r.path)}});
  app.ctx.allPOs=Object.keys(DATA).filter(p=>/^pos\/[^/]+$/.test(p)).map(p=>Object.assign({},DATA[p],{fbKey:p.slice(4)}));
  const dom=domkit.install(app.ctx);
  app.ctx.console={warn(){},log(){},error(){}};
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js/ph-ui.js'),'utf8'),app.ctx,{filename:'ph-ui.js'});
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js/ph-mod-queue.js'),'utf8'),app.ctx,{filename:'ph-mod-queue.js'});
  app.ctx.window.openPODetail=function(){};   // the Open button is drawn for managers only when the app has this function
  app.ctx.currentPage='prod-ops';
  app.run('_phUiTab="queue"');
  app.ctx.phRenderPage('prod-ops');
  await app.run('phUiLoad()');
  await new Promise(r=>setTimeout(r,80));
  const canvas=dom.byClass(dom.main,'ph-canvas')[0];
  if(!o.failPos){const lanes=dom.all(canvas,n=>n.getAttribute&&String(n.className).split(/\s+/).indexOf('phq-lane')>=0).map(n=>n.getAttribute('data-lane')).join();if(!/^draft,inprogress,live,qc,done/.test(lanes)||!dom.all(canvas,n=>/\bphq-lane-sub\b/.test(n.className)).length)throw new Error('the five-step lifecycle board is not on the page ('+lanes+'), so this fragment would measure nothing');}   // QC Department phase 4
  let extra='';
  if(o.dialog){
    const btn=dom.all(dom.main,n=>n.tagName==='BUTTON'&&/Plan cut|Change plan/.test(n.textContent))[0];
    if(btn)dom.click(btn);
    const dlg=dom.all(dom.body,n=>/\bphq-ov\b/.test(n.className))[0];
    if(dlg){extra='<div style="position:relative;height:520px"><div class="phq-ov" style="position:absolute">'+domkit.toHtml(dlg.children[0])+'</div></div>';dlg.parentNode.removeChild(dlg);}
  }
  return{html:'<button class="btn-sm" onclick="void 0">First control in the content</button>'+domkit.toHtml(canvas)+extra};
}
// Production Ops ▸ Afloat POs (QC5, 15 Oct 2026): the REAL js/ph-mod-afloat.js inside the REAL shell, over tests/ph-mod-afloat.test.js's scenario
// (the 120-piece 20/40/40/20 PO at every state), serialised to markup. Each variant keeps to a handful of tiles so it fits the window it is
// measured in (the probe does not hit-test below the window). Pictures: a Cloudinary photo is swapped for a solid stand-in picture (the probe
// has no network; Shopify CDN URLs are swapped by the runner below), a BROKEN one is the tile the module draws after the <img> errors, and
// "no photo" is the code / name tile. A long article name and a hostile one are in the list. The lightbox is laid in the flow (static) so it
// does not cover the rest of the fragment.
const LONG_QC7='The carton with the last two pieces of size M was opened at the line and the pieces were damaged beyond repair; the line supervisor confirmed it in writing on the floor.';
async function _phafFragment(o){
  o=o||{};
  const domkit=require('./ph-dom');
  const K=require('./ph-mod-afloat.test.js').kit;
  const all=K.fixture();
  const LONG='A Very Long Article Name That Must Wrap Onto Two Lines Inside The Tile Instead Of Pushing It Sideways';
  all['pos/PO-107'].name=LONG;
  if(o.broken)all['pos/PO-105'].imgFront=K.CLD+'broken105.jpg';
  if(o.mutate)o.mutate(all,K);
  const pick=ids=>{const out={};Object.keys(all).forEach(k=>{const m=/^(?:pos|po_qc_recon|po_cut_jobs)\/(PO-\d+)$|^po_qc_lots\/(PO-\d+)-/.exec(k);const id=m&&(m[1]||m[2]);if(!m||ids.indexOf(id)>-1)out[k]=all[k];});return out;};
  const seed=o.ids?pick(o.ids):all;
  const fail={};(o.fail||[]).forEach(c=>{fail[c]={err:()=>Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'})};});
  if(o.longBy)Object.keys(seed).forEach(k=>{if(k.indexOf('po_qc_lots/')===0)seed[k].byName=o.longBy;});
  const T=K.load({session:K.USERS[o.user||'afnan'],seed:seed,fail:fail});
  await T.show();
  if(o.closedOpen){const t=T.cls('phaf-gtog')[0];if(t)T.dom.click(t);}
  if(o.open){T.dom.click(T.card(o.open));await K.settle(80);}
  // QC6: the receive sheet (typed numbers, optionally the Review step) and the confirms, through the module's own handlers
  if(o.sheet){const b=T.dom.find('phaf-recv-btn');if(b){T.dom.click(b);await K.settle(40);}
    Object.keys(o.sheet.vals||{}).forEach(k=>{const n=T.dom.find('phaf-rx-in-'+k);if(n){n.value=String(o.sheet.vals[k]);T.dom.dispatch(n,'input');}});
    if(o.sheet.review){const r=T.dom.find('phaf-rx-review');if(r){T.dom.click(r);await K.settle(40);}}}
  let dl='';
  if(o.dlg){const btn={void:(T.cls('phaf-void')[0]||{}).id,close:'phaf-close-btn',short:'phaf-close-btn',relock:'phaf-relock-btn',reopen:'phaf-reopen-btn',adopt:'phaf-adopt-btn'}[o.dlg];const b=T.dom.find(btn);if(b){T.dom.click(b);await K.settle(40);}
    // QC7: fill the override dialog through its own boxes, optionally press Continue (step 2)
    if(o.fill){const c=T.dom.find('phaf-dlg-cause');if(c&&o.fill.cause!==undefined){c.value=o.fill.cause;T.dom.dispatch(c,'change');}
      const r=T.dom.find('phaf-dlg-reason');if(r&&o.fill.reason!==undefined){r.value=o.fill.reason;T.dom.dispatch(r,'input');}}
    if(o.step2){await T.R('phqcDlgGo()');await K.settle(40);}
    const node=T.dom.find('phaf-dlg-back');if(node){dl='<div style="position:relative;height:'+(o.dlgH||420)+'px;margin-top:12px">'+domkit.toHtml(node)+'</div>';node.parentNode.removeChild(node);}}
  if(o.broken){const c=T.card('PO-105');const im=c&&T.dom.all(c,n=>n.tagName==='IMG')[0];if(im)T.dom.dispatch(im,'error');}
  let lb='';
  if(o.lightbox){const pb=T.cls('phaf-picbtn')[0];if(pb)T.dom.click(pb);const node=T.dom.find('phaf-lightbox');if(node){lb='<div style="position:relative;height:460px;margin-top:12px">'+domkit.toHtml(node)+'</div>';node.parentNode.removeChild(node);}}
  // the src of every <img> is a DOM property (never an attribute); give the static markup a picture the probe can load
  const STAND='data:image/svg+xml;utf8,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2780%27 height=%27100%27%3E%3Crect width=%2780%27 height=%27100%27 fill=%27%23999%27/%3E%3C/svg%3E';
  T.dom.all(T.dom.body,n=>n.tagName==='IMG').forEach(n=>n.setAttribute('src',/^https:\/\/cdn\.shopify\.com\//.test(n.src||'')?n.src:STAND));
  const canvas=T.dom.byClass(T.dom.main,'ph-canvas')[0];
  let html='<button class="btn-sm" onclick="void 0">First control in the content</button>'+domkit.toHtml(canvas)+lb+dl;
  if(o.dlg)html='<style>.phaf-dlg-back{position:absolute}</style>'+html;
  if(o.lightbox)html='<style>.phaf-lightbox{position:absolute;inset:0;height:100%}</style>'+html;
  const out={html:html};
  if(o.heights)out.heights=o.heights;
  if(o.widths)out.widths=o.widths;
  return out;
}
// Production Ops ▸ Calendar (12 Oct 2026): the REAL js/ph-mod-calendar.js over tests/ph-mod-calendar.test.js's scenario (Monday 12 Oct, capacity 400,
// Sundays off, 16 Oct a skip day: an over-full day, a spilling chip, a done / overridden / already-cut locked chip, a hostile article name, a
// reserved PO that must NOT be in the tray), serialised to markup. Variants: month, week, a day with SIX chips, the phone week list, the Move menu
// (its scrim laid in the flow so it does not cover everything), and the failure card. Every control must be reachable, the over-capacity text
// and the tags must read on their grounds, and no chip text may be crushed.
async function _phCalFragment(o){
  o=o||{};
  const domkit=require('./ph-dom');
  const T=require('./ph-mod-calendar.test.js').load(fs.readFileSync(path.join(ROOT,'js/ph-mod-calendar.js'),'utf8'),{phone:!!o.phone,fail:o.fail?{po_cut_jobs:1}:undefined,mutate:o.six?(st=>{
    ['PO-211','PO-212','PO-213','PO-214'].forEach((id,i)=>{
      st['pos/'+id]={id,name:i===0?'A Very Long Article Name That Has To Be Clipped Inside The Chip Instead Of Pushing The Cell Wider':'Article '+i,code:'GX'+i,qty:40+i,poStatus:'in_production',currentStage:'cutting'};
      st['po_cut_jobs/'+id]={poId:id,status:'open',rev:1,plannedCutDate:'2026-10-14',masterName:i===1?'A Master With A Long Name Indeed':'Alam',createdAt:1,createdBy:'afnan',updatedAt:1,updatedBy:'afnan'};
    });
  }):undefined});
  await T.open('calendar');
  if(o.week){T.R('_phcView="week"');T.R('_phUiPaintPanel()');}
  if(o.dialog){T.dom.click(T.chip('PO-103'));}
  const canvas=T.dom.byClass(T.dom.main,'ph-canvas')[0];
  let html=domkit.toHtml(canvas);
  if(o.dialog)html='<style>.phc-dialog-back{position:static;display:block;padding:0}.phc-dialog-back::before{display:none}</style>'+html;
  const out={html:html};
  if(o.widths)out.widths=o.widths;
  return out;
}
// Production Ops > Today's Cutting (12 Oct 2026): the REAL js/ph-mod-cutting.js inside the REAL shell (js/ph-ui.js), serialised to markup.
// Variants: a manager (Record the cut, scan state with a mismatch, the gate preview open, an overdue card expanded), the cutting floor (Uzaib),
// count-only mode, and the failure states (a refused PO read, a refused fabric-issue read with a long error). Long names must wrap, every
// control must be reachable (48px buttons, roll rows), the mismatch / ok boxes must read, nothing may sit over the content's first row.
async function _phkFragment(o){
  o=o||{};
  const vm=require('vm'),domkit=require('./ph-dom');
  const bad=()=>Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'});
  const DATA={};
  const rows=(p,q)=>{let r=DATA[p]||[];((q&&q.w)||[]).forEach(w=>{r=r.filter(x=>x[w[0]]===w[2]);});return r.map(x=>({id:x.id,data:()=>{const c=Object.assign({},x);delete c.id;return c;}}));};
  const app=loadApp({files:['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-i18n.js'],currentPage:'prod-ops',session:o.floor?{uid:'u-uzaib',u:'uzaib',name:'Uzaib',role:'viewer'}:{uid:'u-afnan',u:'afnan',name:'Afnan',role:'owner'},globals:{
    localStorage:{getItem:()=>null,setItem(){},removeItem(){}},
    allPOs:[{fbKey:'PO-001',currentStage:'cutting'}],
    collection:(db,...p)=>({path:p.join('/')}),doc:(db,...p)=>({path:p.join('/')}),query:(c,...cs)=>({path:c.path,w:cs.filter(x=>x&&x.w).map(x=>x.w)}),where:(f,op,v)=>({w:[f,op,v]}),orderBy:()=>({}),limit:()=>({}),
    getDocs:async q=>{
      if(o.fail&&q.path==='gatepasses'&&(q.w||[]).some(w=>w[2]==='PO-002'))throw new Error('gatepasses read failed: '+'a long reason that has to wrap inside the card and never push the page sideways '.repeat(3));
      return{docs:rows(q.path,q),metadata:{fromCache:false}};},
    getDoc:async r=>{
      if(o.fail&&r.path==='pos/PO-001')throw bad();
      const d=DATA[r.path];return{exists:()=>!!d,data:()=>Object.assign({},d),metadata:{fromCache:false}};}}});
  const dom=domkit.install(app.ctx);
  app.ctx.console={warn(){},log(){},error(){}};
  const today=app.run('phDay(Date.now())'),old=app.run('phDayAdd(phDay(Date.now()),-6)');
  const job=(id,x)=>Object.assign({id,poId:id,status:'open',rev:2,plannedCutDate:today,masterId:'CM-001',masterName:'Hassan',plannedFabric:{qty:310.4,unit:'kg',note:''},rollsChecklist:null,note:'',createdAt:1,createdBy:'afnan',createdByName:'Afnan',updatedAt:1,updatedBy:'afnan'},x||{});
  const codes=[];for(let i=1;i<=9;i++)codes.push('JER-180-BLK-000'+i);
  DATA.po_drafts=[];DATA.cutting_masters=[{id:'CM-001',name:'Hassan'}];DATA.ph_standards=[];DATA['ph_settings/main']={};
  DATA.po_cut_jobs=[job('PO-001',{masterName:'Hassan With A Long Master Name That Must Wrap Onto Several Lines Instead Of Clipping',note:'Start with the black, keep the navy rolls apart. A long note that must wrap inside the card too.'}),
    job('PO-002',{status:'complete',rollsChecklist:{total:60,verified:10,short:1,missing:50,extra:2,missingCodes:Array.from({length:45},(_,i)=>'JER-180-BLK-0'+(100+i)),extraCodes:['STRAY-ROLL-WITH-A-LONG-CODE-0099-ABCDEFGH','X-2']}}),
    job('PO-003',{plannedCutDate:old}),job('PO-004',{plannedCutDate:old}),job('PO-005',{plannedCutDate:app.run('phDayAdd(phDay(Date.now()),-2)')})];
  DATA['pos/PO-001']={id:'PO-001',name:'Superman Full Sleeves Tee With A Very Long Article Name That Has To Wrap Properly',code:'GST073',qty:240,sizes:{XS:20,S:40,M:80,L:60,XL:30,'2XL':10},currentStage:'cutting',instructionsRev:4,
    instructions:{placements:[{en:'Left chest, 8 cm below the shoulder seam, centred on the pocket line and never over the seam allowance',ur:'بائیں سینہ، کندھے کی سلائی سے آٹھ سینٹی میٹر نیچے',side:'Front'},{en:'Back neck',ur:'',side:'Back'}],
      pantones:[{system:'C',code:'485',name:'Bright Red With A Long Colour Name',hex:'#DA291C',use:'logo outline'},{system:'TCX',code:'19-1664',name:'True Red',hex:'#BE2D3B',use:''},{system:'C',code:'1795',name:'Light on white',hex:'#FFFFFF',use:''}],
      embroidery:[{code:'EMB-12',candle:'C-204',shade:'Navy 3 (thread book page 4, second row from the left)',position:'Left chest',note:'4 cm tall, satin stitch'}],
      notes:{en:'Match the approved sample. Keep the thread tension loose on the fleece panels and check the first piece before the full run.',ur:'منظور شدہ نمونے کے مطابق بنائیں۔'}}};
  DATA['pos/PO-002']={id:'PO-002',name:'Core Tee',code:'GCT002',qty:120,sizes:{M:60,L:60},currentStage:'cutting'};
  DATA['pos/PO-003']={id:'PO-003',name:'Late Hoodie',code:'GHD011',qty:100,sizes:{M:50,L:50},currentStage:'cutting'};
  DATA['pos/PO-004']={id:'PO-004',name:'Denim Jort',code:'GJO001',qty:90,sizes:{'30':45,'32':45},currentStage:'cutting'};
  DATA['pos/PO-005']={id:'PO-005',name:'Trouser',code:'GTR001',qty:60,sizes:{M:30,L:30},currentStage:'cutting'};
  DATA.gatepasses=[
    {id:'GP-0101',gpType:'fabric',poId:'PO-001',dest:'Factory',fabricUnit:'kg',fabricQty:310.4,rollCodes:codes,
      fabrics:[{fabType:'Single Jersey Combed Cotton',gsm:180,color:'Black With A Long Colour Name',unit:'kg',rollCodes:codes.slice(0,6),rollsCount:6,weight:200.4},
               {fabType:'Fleece',gsm:260,color:'Navy',unit:'kg',rollCodes:codes.slice(6),rollsCount:3,weight:105}],
      ribType:'Rib',ribGsm:220,ribColor:'Black',ribRollCodes:['RIB-BLK-0001'],ribWeight:5},
    {id:'GP-0102',gpType:'fabric',poId:'PO-002',dest:'Factory',fabricUnit:'kg',fabricQty:50,rollCodes:['K-1','K-2'],fabrics:[{fabType:'Rib',gsm:200,color:'Navy',unit:'kg',rollCodes:['K-1','K-2'],weight:50}]},
    {id:'GP-0103',gpType:'fabric',poId:'PO-003',dest:'Factory',fabricUnit:'kg',fabricQty:30,rollCodes:['Q-1','Q-2'],fabrics:[{fabType:'Rib',gsm:200,color:'Navy',unit:'kg',rollCodes:['Q-1','Q-2'],weight:30}]}];
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js/ph-ui.js'),'utf8'),app.ctx,{filename:'ph-ui.js'});
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js/ph-mod-cutting.js'),'utf8'),app.ctx,{filename:'ph-mod-cutting.js'});
  app.ctx.currentPage='prod-ops';
  app.ctx.phRenderPage('prod-ops');
  app.run('_phUiTab="cutting"');
  app.run('_phTkOnPage()');
  await app.run('phUiLoad()');
  app.run('_phUiPaintData();_phTkSync()');
  app.run('_phkOpen["PO-003"]=true;_phkCtx.repaint()');
  await app.run('Promise.all(["PO-001","PO-002","PO-003","PO-004","PO-005"].map(function(i){return phkLoadPO(i,false);}))');
  if(!o.fail){
    if(o.tally){app.run('phkSetMode("PO-001","tally");phkSetTally("PO-001","tallyRolls","8");phkSetTally("PO-001","tallyWeight","301")');}
    else{
      codes.slice(0,6).forEach(c=>app.run('phkScan("PO-001",'+JSON.stringify(c)+')'));
      app.run('phkScan("PO-001","RIB-BLK-0001");phkScan("PO-001","STRAY-ROLL-WITH-A-LONG-CODE-0099");phkScan("PO-001","JER-180-BLK-0001");phkSetTally("PO-001","weighed","318")');
    }
    app.run('phkWork("PO-001").previewOpen=true;phkWork("PO-001").cut={S:"30",M:"70",L:"50",XL:"20"};_phkRepaintCard("PO-001")');
    app.run('phkWork("PO-003").mode="scan";phkScan("PO-003","Q-1")');
  }
  const canvas=dom.byClass(dom.main,'ph-canvas')[0];
  const chrome=domkit.toHtml(dom.find('ph-tk-bar'))+domkit.toHtml(dom.find('ph-tk-rail'));
  const script='<script>(function(){var b=document.body,m=document.getElementById("main-content");b.classList.add("ph-fullscreen");'
    +'document.documentElement.classList.add("ph-fullscreen");m.classList.add("ph-takeover");m.style.padding="";m.style.overflow="visible";})();<\/script>';
  return{html:'<button class="btn-sm" onclick="void 0">First control in the content</button>'+domkit.toHtml(canvas)+chrome+script};
}
// WP7: the read-only instruction card on the PO DETAIL page (js/ph-mod-cutting.js phPoDetailCardSlot/Fill), real card builder over tests/ph-dom.js.
// Variants: a full snapshot (long strings, swatches), none saved, malformed. Card sits in a plain page column, as in renderDetailPage.
async function _phDetailCardFragment(o){
  o=o||{};
  const vm=require('vm'),domkit=require('./ph-dom');
  const app=loadApp({files:['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-i18n.js'],currentPage:'dashboard',session:{uid:'u-umair',u:'umair',name:'Umair',role:'worker'},globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
  const dom=domkit.install(app.ctx);
  app.ctx.console={warn(){},log(){},error(){}};
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js/ph-ui.js'),'utf8'),app.ctx,{filename:'ph-ui.js'});
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js/ph-mod-cutting.js'),'utf8'),app.ctx,{filename:'ph-mod-cutting.js'});
  const mk=()=>{const h=dom.mk('div');h.id='ph-detail-instr';dom.body.appendChild(h);return h;};
  const full={placements:[{en:'Left chest, 8 cm below the shoulder seam, centred on the pocket line and never over the seam allowance',ur:'بائیں سینہ، کندھے کی سلائی سے آٹھ سینٹی میٹر نیچے',side:'Front'}],
    pantones:[{system:'C',code:'485',name:'Bright Red With A Long Colour Name',hex:'#DA291C',use:'logo outline'},{system:'TCX',code:'19-1664',name:'True Red',hex:'#BE2D3B',use:''},{system:'C',code:'1795',name:'Light on white',hex:'#FFFFFF',use:''}],
    embroidery:[{code:'EMB-12',candle:'C-204',shade:'Navy 3 (thread book page 4, second row from the left)',position:'Left chest',note:'4 cm tall, satin stitch'}],
    notes:{en:'Match the approved sample. Keep the thread tension loose on the fleece panels and check the first piece before the full run.',ur:'منظور شدہ نمونے کے مطابق بنائیں۔'}};
  const po=o.none?{id:'PO-009'}:o.bad?{id:'PO-009',instructions:'oops'}:{id:'PO-009',instructions:full,instructionsRev:3};
  app.ctx.__po=po;
  const host=mk();
  vm.runInContext('window.phPoDetailCardFill(__po)',app.ctx);
  return{html:'<div style="max-width:720px;padding:12px"><div class="card-title">Product</div>'+domkit.toHtml(host)+'</div>'};
}
// QC wave 2 (QC9): the READ-ONLY QC reconciliation card on the classic PO DETAIL page (js/ph-mod-afloat.js phPoQcCardSlot/Fill), the real
// builder over tests/ph-mod-afloat-write.test.js's fake Firestore: a receiving PO with two live lots and a void one (a long byName), and the
// failed-read card. Sits in a plain page column, as in renderDetailPage.
async function _phPoQcCardFragment(o){
  o=o||{};
  const domkit=require('./ph-dom');
  const W=require('./ph-mod-afloat-write.test.js').kit;
  W.CLK.now=W.THU_NOON;
  const LONG='Faizan Ahmed Khan Siddiqui (QC Ops, Warehouse Receiving Desk)';
  const seed={'pos/PO-501':W.cutPo('PO-501','qc'),'po_qc_recon/PO-501':W.recon('PO-501',{lotCount:3,voidCount:1,rev:5}),
    'po_qc_lots/PO-501-1792000000001-aaaa':W.lotRow('PO-501',1,{S:10,M:15,L:10,XL:5},{at:W.MON_4PM,day:'2026-10-12',byName:LONG,note:'first rack, two bundles open'}),
    'po_qc_lots/PO-501-1792000000002-bbbb':W.lotRow('PO-501',2,{S:5,M:15,L:20},{at:W.WED_905,day:'2026-10-14'}),
    'po_qc_lots/PO-501-1792000000003-cccc':W.lotRow('PO-501',3,{XL:15},{at:W.THU_0005,day:'2026-10-15',status:'void',voidedAt:W.THU_NOON,voidedBy:'faizan',voidReason:'wrong size typed on the phone'})};
  const fk=W.makeFake(seed,o.fail?{getDocErr:{'po_qc_recon/PO-501':()=>Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'})}}:{});
  const T=W.mk(o.user||'afnan',{fk:fk});
  T.R('(function(){const h=document.createElement("div");h.id="ph-detail-qc";document.body.appendChild(h);})()');
  await T.R('window.phPoQcCardFill('+JSON.stringify(fk.store['pos/PO-501'])+')');
  const host=T.ctx.document.getElementById('ph-detail-qc');
  return{html:'<div style="max-width:720px;padding:12px"><div class="card-title">Product</div>'+domkit.toHtml(host)+'</div>'};
}
// WP11 (16 Dec 2026): the flow:2 POs waiting for DATA ENTRY - Kashif's Overview, Today's Cutting, a manager's compact line and the PO Queue's
// "Data entry" lane. The REAL modules over tests/ph-dom.js, the queue's state set directly (no Firestore). Rows: an overdue in-progress PO with a long
// name, a held draft with a long reason, a fresh one, and an old draft. `phone` makes the buttons disabled with the note visible text.
async function _phEntryFragment(o){
  o=o||{};
  const vm=require('vm'),domkit=require('./ph-dom');
  const NOW=Date.now(),HOUR=3600000,DAY=86400000;
  const stg=()=>{const x={};['cutting','bundling','stitching','printing','washing','qc'].forEach(k=>{x[k]={done:false,doneAt:null,doneBy:null};});return x;};
  const base=(id,x)=>Object.assign({id:id,fbKey:id,name:'Tee '+id,code:'GST0'+id.slice(-2),qty:120,sizes:{S:120},stages:stg(),ts:NOW-2*DAY,createdAt:'2026-12-14'},x||{});
  const LONG='Superman Full Sleeves Tee With A Very Long Article Name That Has To Wrap Properly Inside The Card';
  const pos=[base('PO-202',{flow:2,name:LONG,poStatus:'in_production',currentStage:'cutting',entryStartedAt:NOW-10*DAY,releasedAt:NOW-10*DAY}),
    base('PO-204',{flow:2,poStatus:'reserved',ts:NOW-DAY}),base('PO-203',{flow:2,poStatus:'in_production',currentStage:'cutting',entryStartedAt:NOW-HOUR,releasedAt:NOW-HOUR}),
    base('PO-201',{flow:2,poStatus:'reserved',ts:NOW-12*DAY}),base('PO-101',{poStatus:'reserved'})];
  const U=o.manager?{uid:'u-afnan',u:'afnan',name:'Afnan',role:'owner'}:{uid:'u-uzaib',u:'uzaib',name:'Uzaib',role:'viewer'};
  const app=loadApp({files:['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/po-flow.js','js/ph-i18n.js'],currentPage:'prod-ops',session:U,globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}},allPOs:[]}});
  const dom=domkit.install(app.ctx);app.ctx.console={warn(){},log(){},error(){}};
  ['ph-ui','ph-mod-queue','ph-mod-marks','ph-mod-cutting','ph-mod-monitor'].forEach(f=>vm.runInContext(fs.readFileSync(path.join(ROOT,'js/'+f+'.js'),'utf8'),app.ctx,{filename:f+'.js'}));
  app.ctx.__pos=pos;
  app.run("_phqPos={state:'ok',rows:__pos,at:Date.now(),err:null,truncated:false,stale:false}");
  app.run("phMarksState=function(){return{ok:true,failed:false,state:'ok',text:null,truncated:false};};phMarkOf=function(id){return id==='PO-204'?{fbKey:id,marks:{hold:{reason:'Waiting for the trim to arrive from the vendor, expected after the weekend, do not make live before that'}},updatedAt:Date.now()}:null;};phPoOnHold=function(id){return id==='PO-204';};");
  app.run('poFlowIsPc=function(){return '+(o.phone?'false':'true')+';}');
  app.ctx.__c={canManage:!!o.manager,readOnly:!o.manager,user:U.u,get:s=>s==='jobs'?{ok:true,rows:[],truncated:false}:{ok:true,rows:[]},el:app.ctx.phEl,clear:app.ctx.phClear,status:{stages:[],failed:[]},tab:{id:'overview'},repaint(){},reload(){return Promise.resolve();}};
  const host=dom.mk('div');app.ctx.__h=host;
  if(o.view==='cutting')app.run('phkRenderTab(__h,__c)');
  else if(o.view==='queue'){
    app.run("_phqBoardEl=__h;_phqCountEl=null;phqCanPlan=function(){return "+(o.manager?'true':'false')+";};_phqPaintBoard(phqModel(__pos,[],{now:Date.now(),settings:{},jobsLoaded:true}),__c,"+(o.manager?'true':'false')+",true)");
  }else{
    app.run("_phmPos={state:'ok',rows:__pos,at:Date.now(),err:null,errText:'',truncated:false,p:null,refreshing:false}");
    app.run('_phmRenderOverview(__h,__c)');
  }
  if(!dom.all(host,n=>n.getAttribute&&(n.getAttribute('data-entry-section')==='1'||n.getAttribute('data-entry-compact')==='1'||n.getAttribute('data-lane')==='inprogress'||n.getAttribute('data-lane')==='draft')).length)throw new Error('the data-entry markup is not on the page, so this fragment would measure nothing');
  return'<div class="ph-canvas" style="max-width:1100px">'+domkit.toHtml(host)+'</div>';
}
// Production Ops ▸ Monitor and Overview (12 Oct 2026): the REAL js/ph-ui.js + js/ph-mod-monitor.js over tests/ph-dom.js's small DOM, with the
// shared fifteen-PO fixture (tests/ph-mod-monitor-fixture.js, clock pinned to Mon 12 Oct 2026), then SERIALISED to markup. Variants: the Monitor
// tab with every tile / the range bar / the stage bars / the attention list / the settings card; the same with po_cut_jobs refused and the range
// set to Today (so the `unavailable —` and `no data yet` tiles are measured); the Overview as a manager and as Uzaib (view only); and the list
// drawer open (flattened with a style override, because a fixed overlay would read every control under it as covered: the documented false hit).
async function _phmFragment(o){
  o=o||{};
  const vm=require('vm'),domkit=require('./ph-dom'),fx=require('./ph-mod-monitor-fixture');
  const bad=()=>Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'});
  const DATA=fx.dbData();
  // Production Ops monitors new-style POs only (flow 2): the fixture rows are marked flow 2 so the fragments keep measuring real tiles and lists;
  // o.legacy adds three older POs (no flow key) that must appear ONLY in the "not monitored" line
  DATA.pos=DATA.pos.map(p=>Object.assign({flow:2},p));
  if(o.legacy)DATA.pos=DATA.pos.concat([1,2,3].map(i=>({id:'PO-9'+i+'0',name:'Older PO '+i,code:'GOLD'+i,qty:100,poStatus:'in_production',currentStage:'cutting',ts:1})));
  DATA.pos=DATA.pos.map(p=>p.id==='PO-103'?Object.assign(p,{name:'A very long article name that has to wrap onto several lines instead of clipping or pushing the page sideways at any width at all'}):p);
  // two fabric passes for the Data health section (14 Oct 2026): one that points at no PO (free text), one with a master
  DATA.gatepasses=[{id:'GP-9001',gpType:'fabric',poId:'Sample',date:'2026-10-01',fabricType:'Jersey Heavy',fabricQty:33.9,fabricUnit:'kg',rollCodes:['R-1'],ts:2},{id:'GP-9002',gpType:'fabric',poId:'101',date:'2026-10-02',cutMaster:'Hassan',ts:1}];
  // QC wave 2: the four QC checks (a manager's), with a reconciliation closed with a shortfall (118 of 120, a long cause) and one whose
  // locked cut has drifted, so the qc_closed_short and qc_cut_drift drill lists are measured
  if(o.qc){
    const qp=DATA.pos.filter(p=>p.cutQty&&typeof p.cutQty==='object').slice(0,2);
    const lk=c=>({sizes:Object.assign({},c),total:Object.values(c).reduce((a,b)=>a+(+b||0),0),cutAt:'2026-10-10T05:00:00.000Z',cutBy:'Uzaib',lockedAt:1,lockedBy:'faizan',source:'first_lot'});
    DATA.po_qc_recon=qp.map((p,i)=>Object.assign({id:p.id,fbKey:p.id,poId:p.id,status:i===0?'closed':'locked',rev:3,cutLock:i===0?lk(p.cutQty):lk(Object.assign({},p.cutQty,{ZZ:5})),lotCount:1,voidCount:0,lastLotAt:2,overrides:[],legacyIds:[],createdAt:Date.UTC(2026,9,10,5,0),createdBy:'faizan',updatedAt:2,updatedBy:'faizan'},
      i===0?{closedAt:3,closedBy:'mustafa',closeVerdict:{state:'short',phase:'short',total:{cut:120,recv:118,diff:-2}},overrides:[{kind:'close_short',cause:'lost_in_the_line_between_stitching_and_washing_two_pieces',reason:'two lost'}]}:{}));
    DATA.po_qc_lots=[];
  }
  const rows=p=>(DATA[p]||[]).map(r=>({id:r.id,data:()=>Object.assign({},r)}));
  const app=loadApp({files:['js/ph-core.js','js/ph-data.js','js/ph-i18n.js'],currentPage:'prod-ops',session:o.floor?{uid:'u-uzaib',u:'uzaib',name:'Uzaib',role:'viewer'}:{uid:'u-afnan',u:'afnan',name:'Afnan',role:'owner'},globals:{
    localStorage:{getItem:k=>(k==='groovy-si-restock-last'&&o.restock!==undefined)?o.restock:null,setItem(){},removeItem(){}},
    collection:(db,...p)=>({path:p.join('/')}),doc:(db,...p)=>({path:p.join('/')}),query:c=>c,orderBy:()=>({}),limit:()=>({}),
    getDocs:async q=>{if(o.jobsFail&&q.path==='po_cut_jobs')throw bad();return{docs:rows(q.path),metadata:{fromCache:false}};},
    getDoc:async r=>({exists:()=>!!DATA[r.path],data:()=>Object.assign({},DATA[r.path]),metadata:{fromCache:false}})}});
  const dom=domkit.install(app.ctx);
  const RealDate=Date;
  app.ctx.Date=class extends RealDate{constructor(...x){if(x.length===0)super(fx.NOW);else super(...x);}static now(){return fx.NOW;}};
  app.ctx.console={warn(){},log(){},error(){}};
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js/ph-ui.js'),'utf8'),app.ctx,{filename:'ph-ui.js'});
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js/ph-mod-health.js'),'utf8'),app.ctx,{filename:'ph-mod-health.js'});
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js/ph-mod-monitor.js'),'utf8'),app.ctx,{filename:'ph-mod-monitor.js'});
  app.ctx.window.openPODetail=function(){};   // managers get an Open button on every attention row when the app has this function
  app.ctx.currentPage='prod-ops';
  app.ctx.phRenderPage('prod-ops');
  app.run('_phUiTab='+JSON.stringify(o.tab||'monitor'));
  if(o.range)app.run('_phmRange.preset='+JSON.stringify(o.range));
  app.run('_phTkOnPage()');
  await app.run('phUiLoad()');
  await app.run('phmLoadPos()');
  await app.run(o.qc?'phhEnsure(false,{qc:true})':'phhEnsure(false)');
  if(o.health)app.run(o.qc?'_phhOpen={qc_closed_short:true,qc_cut_drift:true}':'_phhOpen={orphan_passes:true,qty_mismatch:true,cutting_no_pass:true}');
  app.run('_phUiPaintData();_phTkSync()');
  if(o.drawer){
    const tile=dom.all(dom.find('ph-panel'),n=>n.getAttribute&&n.getAttribute('data-tile')===o.drawer)[0];
    dom.click(tile.children[0]);
  }
  const canvas=dom.byClass(dom.main,'ph-canvas')[0];
  if(o.needLegacyLine&&!/3 older POs are not monitored here/.test(domkit.toHtml(canvas)))throw new Error('fragment: the older-POs line is not on the Overview');
  const chrome=domkit.toHtml(dom.find('ph-tk-bar'))+domkit.toHtml(dom.find('ph-tk-rail'));
  const script='<script>(function(){var b=document.body,m=document.getElementById("main-content");b.classList.add("ph-fullscreen");'
    +'document.documentElement.classList.add("ph-fullscreen");m.classList.add("ph-takeover");m.style.padding="";m.style.overflow="visible";})();<\/script>';
  const flat=o.drawer?'<style>.phm-drawer-wrap{position:static!important;display:block!important;height:auto!important}.phm-scrim{display:none!important}.phm-drawer{height:auto!important;width:100%!important;max-width:520px;overflow:visible!important}.phm-drawer-head{position:static!important}</style>':(o.tab==='overview'?'<style>@media (max-width:600px){body.ph-fullscreen .ph-tk-rail{position:static!important;height:auto!important;width:auto!important}}</style>':'');
  return{html:'<button class="btn-sm" onclick="void 0">First control in the content</button>'+flat+domkit.toHtml(canvas)+chrome+script};
}
// Production Ops admin tabs (12 Oct 2026): the REAL tab renders (js/ph-mod-admin.js) over the real core/data/write layers and an in-memory Firestore,
// serialised to markup for the probe. Inputs carry their value / checked / selected as attributes (the DOM stand-in keeps them as properties).
async function _phAdminPanel(o){
  const vm=require('vm'),domkit=require('./ph-dom');
  const bad=()=>Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'});
  const M=(id,name,extra)=>Object.assign({id:id,name:name,nameKey:name.toLowerCase(),kind:'unset',active:true,aliases:[],notes:'',createdAt:1,createdBy:'afnan',updatedAt:1,updatedBy:'afnan',retiredAt:null,retiredBy:null,retiredReason:''},extra||{});
  const S=Object.assign({},o.store||{});
  const keysUnder=pre=>Object.keys(S).filter(k=>k.indexOf(pre+'/')===0&&k.slice(pre.length+1).indexOf('/')===-1).sort();
  const U=o.user==='mustafa'?{uid:'u-mustafa',u:'mustafa',name:'Mustafa',role:'manager'}:{uid:'u-afnan',u:'afnan',name:'Afnan',role:'owner'};
  const app=loadApp({files:['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-i18n.js'],currentPage:'prod-ops',session:U,globals:Object.assign({
    localStorage:{getItem:()=>null,setItem(){},removeItem(){}},
    navigator:{onLine:true},auth:{currentUser:{getIdToken:async()=>{}}},
    collection:(db,...p)=>({path:p.join('/')}),doc:(db,...p)=>({path:p.join('/')}),query:c=>c,orderBy:()=>({}),limit:()=>({}),
    getDocs:async q=>{if(o.fail&&o.fail.indexOf(q.path)>-1)throw bad();return{docs:keysUnder(q.path).map(k=>({id:k.split('/').pop(),data:()=>Object.assign({},S[k])})),metadata:{fromCache:false}};},
    getDoc:async r=>{if(o.fail&&o.fail.indexOf(r.path)>-1)throw bad();return{exists:()=>!!S[r.path],data:()=>Object.assign({},S[r.path]),metadata:{fromCache:false}};}
  },o.globals||{})});
  const dom=domkit.install(app.ctx);
  app.ctx.console={warn(){},log(){},error(){}};
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js/ph-ui.js'),'utf8'),app.ctx,{filename:'ph-ui.js'});
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js/ph-mod-admin.js'),'utf8'),app.ctx,{filename:'ph-mod-admin.js'});
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js/ph-mod-instructions.js'),'utf8'),app.ctx,{filename:'ph-mod-instructions.js'});
  app.ctx.currentPage='prod-ops';
  app.ctx.phRenderPage('prod-ops');
  await app.run('phUiLoad()');
  app.run('_phUiTab='+JSON.stringify(o.tab));
  if(o.setup)app.run(o.setup);
  app.run('_phUiPaintPanel()');
  const root=dom.find('ph-panel');
  dom.walk(root,n=>{
    if(n.tagName==='INPUT'){
      if(n.value!==undefined&&n.value!=='')n.setAttribute('value',n.value);
      if(n.checked)n.setAttribute('checked','');
    }
    if(n.tagName==='OPTION'&&n.selected)n.setAttribute('selected','');
  });
  return'<div class="ph-canvas">'+domkit.toHtml(root)+'</div>';
}
// Production Ops ▸ manager marks (WP2, 18 Oct 2026): the REAL js/ph-mod-marks.js badges, the cutting-card summary and the manager panel over
// tests/ph-dom.js's DOM and an in-memory marks list, serialised for the probe. Every highlight colour, a hold, both priorities, a text mark and a
// comment count appear, so contrast and overflow are measured for each (colour AND glyph AND word).
async function _phMarksFragment(o){
  const vm=require('vm'),domkit=require('./ph-dom');
  const GOOD={priority:'urgent',hold:{reason:'Waiting for the rib to arrive from the dyer'},highlight:'amber',label:'Rush for the Eid drop - check the print placement twice'};
  const S={};
  ['amber','red','green','blue','purple','teal'].forEach((c,i)=>{S['po_marks/PO-10'+(i+1)]={poId:'PO-10'+(i+1),rev:1,marks:{highlight:c,priority:i%2?'high':'urgent'},noteCount:i,lastNote:i?'Please push this one':'',lastNoteBy:'Mustafa',lastNoteAt:1};});
  S['po_marks/PO-110']={poId:'PO-110',rev:1,marks:GOOD,noteCount:2,lastNote:'Second comment from a manager with a rather long sentence that must wrap inside the card',lastNoteBy:'Mustafa',lastNoteAt:1};
  S['po_marks/PO-111']={poId:'PO-111',rev:1,marks:{},noteCount:1,lastNote:'Only a comment',lastNoteBy:'Afnan',lastNoteAt:1};
  const U=o.floor?{uid:'u-uzaib',u:'uzaib',name:'Uzaib',role:'viewer'}:{uid:'u-afnan',u:'afnan',name:'Afnan',role:'owner'};
  const keysUnder=pre=>Object.keys(S).filter(k=>k.indexOf(pre+'/')===0&&k.slice(pre.length+1).indexOf('/')===-1).sort();
  const app=loadApp({files:['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-i18n.js'],currentPage:'prod-ops',session:U,globals:{
    localStorage:{getItem:()=>null,setItem(){},removeItem(){}},navigator:{onLine:true},auth:{currentUser:{getIdToken:async()=>{}}},
    collection:(db,...p)=>({path:p.join('/')}),doc:(db,...p)=>({path:p.join('/')}),query:c=>c,orderBy:()=>({}),limit:()=>({}),
    getDocs:async q=>({docs:keysUnder(q.path).map(k=>({id:k.split('/').pop(),data:()=>Object.assign({},S[k])})),metadata:{fromCache:false}}),
    getDoc:async r=>({exists:()=>!!S[r.path],data:()=>Object.assign({},S[r.path]),metadata:{fromCache:false}})
  }});
  const dom=domkit.install(app.ctx);
  app.ctx.console={warn(){},log(){},error(){}};
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js/ph-ui.js'),'utf8'),app.ctx,{filename:'ph-ui.js'});
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js/ph-mod-marks.js'),'utf8'),app.ctx,{filename:'ph-mod-marks.js'});
  await app.run('phLoadStage("marks")');
  const wrap=dom.mk('div');wrap.className='ph-canvas';
  const ul=dom.mk('ul');ul.className='phq-tiles';
  const ids=['PO-101','PO-102','PO-103','PO-104','PO-105','PO-106','PO-110','PO-111'];
  ids.forEach(id=>{
    const li=dom.mk('li');li.className='phq-tile phq-lvl-none';
    const top=dom.mk('div');top.className='phq-t-top';const po=dom.mk('span');po.className='phq-po';po.textContent=id;top.appendChild(po);li.appendChild(top);
    app.run('phmkApply')(li,id);
    ul.appendChild(li);
  });
  wrap.appendChild(ul);
  const card=dom.mk('section');card.className='phk-card';
  const sum=app.run('phmkSummaryNode("PO-110")');if(sum)card.appendChild(sum);
  wrap.appendChild(card);
  const cal=dom.mk('button');cal.className='phc-chip';cal.setAttribute('type','button');
  const ct=dom.mk('span');ct.className='phc-chip-po';ct.textContent='PO-110';cal.appendChild(ct);
  app.run('phmkApply')(cal,'PO-110',{compact:true});wrap.appendChild(cal);
  if(!o.floor){
    const tile=dom.mk('li');tile.className='phq-tile phq-lvl-none';
    const tt=dom.mk('span');tt.className='phq-po';tt.textContent='PO-110';tile.appendChild(tt);
    const ctl=app.run('phmkTileControls("PO-110",{repaint(){}},true)');if(ctl)tile.appendChild(ctl);
    app.run('phmkTogglePanel("PO-110",{repaint(){}})');
    app.run('_phmkNotes["PO-110"]={state:"ok",rows:[{byName:"Mustafa",by:"mustafa",at:1790000000000,text:"Second comment from a manager"},{byName:"Afnan",by:"afnan",at:1789999000000,text:"First comment"}],text:""}');
    const pn=app.run('phmkTilePanel("PO-110",{repaint(){}},true)');if(pn)tile.appendChild(pn);
    const ul2=dom.mk('ul');ul2.className='phq-tiles';ul2.appendChild(tile);wrap.appendChild(ul2);
  }
  dom.walk(wrap,n=>{
    if(n.tagName==='INPUT'){if(n.value!==undefined&&n.value!=='')n.setAttribute('value',n.value);if(n.checked)n.setAttribute('checked','');}
    if(n.tagName==='OPTION'&&n.selected)n.setAttribute('selected','');
  });
  return{html:domkit.toHtml(wrap)};
}

// PO flow Phase 3: the data-entry screen (js/po-entry.js) in its states, over the REAL module, an in-memory Firestore and tests/ph-dom.js.
async function _poEntryFragment(o){
  const K=require('./po-entry-ui-kit'),domkit=require('./ph-dom');
  const d=await K.boot({who:o.who,ua:o.phone?K.PHONE:undefined,width:o.phone?390:1400,entry:o.entry,live:o.live,marks:o.marks});
  if(o.overdue){d.f.store.get('pos/PO-120').entryStartedAt=K.NOW-5*86400000;d.pushPo();}
  if(o.marks)await d.a.run("phLoadStage('marks')");
  d.open();
  const type=(id,v)=>{const n=d.dom.find(id);if(n){n.value=v;n.oninput&&n.oninput();}};
  if(o.type)Object.keys(o.type).forEach(k=>type(k,o.type[k]));
  if(o.summary){const b=d.dom.all(d.host(),n=>n.tagName==='BUTTON'&&/Data complete: make PO live/.test(n.textContent))[0];if(b&&!b.disabled)b.onclick();const c=d.dom.all(d.host(),n=>n.tagName==='BUTTON'&&/^Make it live$/.test(n.textContent))[0];if(o.summary===2&&c)c.onclick();}
  d.dom.walk(d.host(),n=>{
    if(n.tagName==='INPUT'){if(n.value!==undefined&&n.value!=='')n.setAttribute('value',n.value);if(n.checked)n.setAttribute('checked','');}
    if(n.tagName==='OPTION'&&n.selected)n.setAttribute('selected','');
  });
  const html=domkit.toHtml(d.host());
  (o.need||[]).forEach(function(rx){if(!rx.test(html))throw new Error('po entry fragment: the markup lacks '+rx+' (so a measurement of it would prove nothing)');});
  return{html:'<div class="poe-fragment-wrap">'+html+'</div>',widths:o.widths};
}
function _naSeed(app,opts){
  opts=opts||{};
  const prods=[],lis=[],defs=[];
  const mk=(code,title,cat,sizes,daily,stock)=>{
    Object.keys(sizes).forEach(sz=>{
      prods.push({_id:code+sz,sku:code+'-'+sz,product_title:title,color:'Black',size:sz,product_type:cat,status:'active',published_at:new Date(Date.now()-400*86400000).toISOString(),image_url:/(2|5)$/.test(code)?'':'https://cdn.shopify.com/s/files/1/0001/files/'+code+'.jpg?v=1'});
      for(let k=0;k<90;k++){const q=daily(k,sz);if(q>0)lis.push({sku:code+'-'+sz,quantity:q,price:2400,order_created_at:new Date(Date.now()-k*86400000).toISOString(),financial_status:'paid'});}
      defs.push([code+'-'+sz,stock]);
    });
  };
  const M={M:1};
  ['Effortless Tee','Denim Jort With A Very Long Name Indeed Because Titles Wrap','Zip Hoodie Charcoal','Baggy Trousers Slate Blue','Superman Full Sleeves Tee Frost','Core Tee Raglan'].forEach((t,i)=>mk('GNA0'+(i+1),t,i===1?'Jorts':(i===2?'Hoodies':'Tees'),M,()=>4+i,(k)=>i<4?26:60));
  mk('GNO001','Classic Cap Stone','Caps',M,k=>k>=10?3:0,k=>k>=9?30:0);
  mk('GNH001','Live In Pants Arctyc White','Pants',{S:1,M:1,L:1},(k,sz)=>sz==='S'?2:1,(k,sz)=>sz==='S'?0:100);
  mk('GNV001','Mint Chalk Cargo','Cargo',M,k=>k%2===0?1:0,()=>400);
  mk('GND001','Electric Blue Raglan Tee','Tees',M,k=>k===60?10:0,()=>120);
  mk('GNF001','Allstars Basketball Jersey','Tees',M,k=>k<28?2:6,()=>300);
  mk('GNT001','Voided Heavy Tee','Tees',M,()=>1,()=>100);
  lis.push({sku:'GNT001-M',quantity:12,price:2400,order_created_at:new Date(Date.now()-30*86400000).toISOString(),financial_status:'voided'});
  app.run('_siProducts='+JSON.stringify(prods)+';_siLineItems='+JSON.stringify(lis)+';_siOrders=[];_siLoaded=true');
  app.run('(()=>{const t=_siAxDayNum(_siPktDate(0)),defs='+JSON.stringify(defs.map(d=>d[0]))+',docs=[];const stk={};'+
    'for(let k=69;k>=0;k--){const date=_siAxDayStr(t-k),it={};defs.forEach((sku,i)=>{it["i"+i]={sku,available:0};});docs.push({date,items:it,k});}'+
    'window.__docs=docs;})()');
  // stock per size per day from the definitions (functions cannot cross JSON, so evaluate here)
  const docs=app.run('window.__docs'),byKey={};defs.forEach((d,i)=>{byKey['i'+i]=d;});
  const rebuilt=docs.map(d=>{const it={};Object.keys(byKey).forEach(key=>{const sku=byKey[key][0],fn=byKey[key][1];const sz=sku.split('-').pop();it[key]={sku,available:fn(d.k,sz)};});return{date:d.date,items:it};});
  app.run('(()=>{const docs='+JSON.stringify(rebuilt)+';_siHist=_siAxBuildHistory(docs);_siHistState="ok";_siSnapshot=Object.assign({},docs[docs.length-1],{snapshot_at:'+JSON.stringify(opts.snapAt||new Date().toISOString())+'});_siPrevSnapshot=docs[docs.length-8];_siAxCache=null;_siNaMemo=null;_siSyncMeta={orderSync:{last_status:"success",last_success_at:new Date().toISOString()},inventory:{last_status:"success"}};})()');
}

// Production Ops ▸ Reports (12 Oct 2026): the REAL js/ph-mod-reports.js over tests/ph-dom.js's DOM, rendered from the SAME fixture as
// tests/ph-mod-reports.test.js, then serialised. Variants: the full report with one row's POs open (tables, bars, chips, flagged rows, the
// filter bar), and the honest-state report (no cut record, a refused standards read, a refused gate-pass read, the red notices).
async function _phrFragment(o){
  o=o||{};
  const domkit=require('./ph-dom'),T=require('./ph-mod-reports.test.js');
  const fx=T.fixture();
  if(o.nocut)fx.pos.forEach(p=>{delete p.cutAt;delete p.cutQty;delete p.cutOverride;});
  if(o.long){fx.passes.push({gpType:'fabric',poId:'PO-006',cutMaster:'Master With A Very Long Name That Must Wrap Onto Several Lines And Never Push The Page Sideways',date:'2026-10-08',fabricUsed:10,fabricUnit:'kg'});fx.pos[5].name='A purchase order name that is far too long for any one table cell and has to wrap inside it without clipping';}
  const fail={};
  if(o.fail)fail.ph_standards=()=>T.PERM();
  if(o.posfail){fail.pos=()=>T.PERM();fail.gatepasses=()=>T.PERM();}
  const R=T.load({fx,db:{fail},noApp:!!o.posfail});
  R.R('_phrF='+JSON.stringify(T.RANGE));
  await R.show('reports');
  if(o.posfail)await new Promise(r=>setTimeout(r,60));
  if(o.open){const cm=R.cards()[2];R.dom.click(R.dom.byClass(cm,'phr-row-tr')[0]);}
  const canvas=R.dom.byClass(R.dom.main,'ph-canvas')[0];
  return{html:'<button class="btn-sm" onclick="void 0">First control in the content</button>'+domkit.toHtml(canvas)};
}


// PO Registry fragments (RG3/RG4): the REAL js/shared.js + js/pos.js + ph-core + por-core + po-registry, a hand fixture.
function _porFragment(o){
  const DAY=86400000,NOW=Date.parse('2026-10-15T12:00:00+05:00');
  const mk=(n,over)=>Object.assign({fbKey:'PO-'+n,id:'PO-'+n,name:'Tee '+n,code:'GST'+n,fabric:'Single Jersey 180',createdBy:'Mustafa',ts:NOW-(n-100)*DAY,
    createdAt:new Date(NOW-(n-100)*DAY+5*3600000).toISOString().slice(0,10),poStatus:'in_production',currentStage:'cutting',
    releasedAt:new Date(NOW-(n-100)*DAY).toISOString(),qty:120,sizes:{XS:0,S:20,M:40,L:40,XL:20,'2XL':0}},over||{});
  const pos=[
    mk(140,{name:'COMBAT HOODIE | BLACK — HEAVYWEIGHT FLEECE 420',code:'GHZ004'}),
    mk(125,{currentStage:'stitching',cutAt:'2026-09-09T06:00:00.000Z',cutQty:{XS:0,S:20,M:39,L:40,XL:20,'2XL':0},packingReceipts:[{size:'S',qty:20},{size:'M',qty:35}],
      stages:{bundling:{done:true,doneAt:'2026-09-14T06:00:00.000Z'}},damageFlagged:true,damageSummary:{total:3,bySize:{M:2,L:1}},damagePercent:2.5,
      notes:'Buyer wants the hood lining in the same fabric; check the rib colour against the approved swatch before cutting the second lot.',imgFront:'https://res.cloudinary.com/x/f.jpg',bundleIds:['B-1','B-2']}),
    mk(152,{qty:100,sizes:{S:30,M:30,L:30},name:'MF Shorts - Arctyc White'}),
    mk(161,{poStatus:'reserved',currentStage:null,releasedAt:null}),
    mk(160,{poStatus:'cancelled',currentStage:null,cancelledReason:'wrong fabric'}),
    mk(170,{currentStage:'completed',stages:{qc:{done:true,doneAt:'2026-10-10T06:00:00.000Z'}}})
  ];
  const passes=[{id:'GP-312',gpType:'fabric',poId:'125',date:'2026-09-07',cutMaster:'Alam',totalWeight:40.1},{id:'GP-315',gpType:'fabric',poId:'152',date:'2026-10-13',cutMaster:'Hassan Ahmed Khan'}];
  const app=loadApp({files:['js/shared.js','js/pos.js','js/ph-core.js','js/por-core.js','js/po-registry.js'],currentPage:'po-registry',
    session:{u:'afnan',name:'Afnan',role:'owner',canPO:true}});
  app.run('session='+JSON.stringify({u:'afnan',name:'Afnan',role:'owner',canPO:true}));
  app.run('loadData=async function(){};');
  app.run(fs.readFileSync(path.join(ROOT,'js/gatepass.js'),'utf8').match(/function _gpEsc\(s\)\{[^\n]*\}/)[0]);
  app.run('allPOs='+JSON.stringify(o.empty?[]:pos)+';allPasses='+JSON.stringify(passes)+';_posLoadAt='+NOW+';_posLoadFailed='+JSON.stringify(o.failed?['pos']:[])+';');
  app.run('phCanSee=function(){return true;};phLoadStage=function(){return Promise.resolve({ok:true});};phGet=function(s){return s==="marks"?{ok:true,rows:[{fbKey:"PO-140",marks:{hold:{reason:"waiting for rib"},priority:"urgent"}}]}:{ok:true,rows:[]};};');
  if(o.acts)app.run('window.generatePOPdf=function(){};_porActOpen='+JSON.stringify(o.acts)+';');
  if(o.group)app.run('_porState.group='+JSON.stringify(o.group)+';_porState.view="all";');
  if(o.detail){
    const ids=Array.isArray(o.detail)?o.detail:[o.detail];
    return Promise.resolve(ids.map(function(id){app.run('viewingPO='+JSON.stringify(id)+';renderDetailPage();');return app.el('main-content').innerHTML;}).join('<hr>'));
  }
  let html=app.run('renderRegistry()');
  if(o.failed){app.run('_posLoadFailed=[];allPOs=[];');html+='<hr>'+app.run('porRegistryHTML()');}
  return Promise.resolve(html);
}
// PO flow redesign, Phase 2 (flow:2 readers): the REAL js/shared.js + pos.js + po-print.js + por-core + po-registry + ph-core + po-flow over a hand fixture of
// flow:2 POs (draft, over-a-week draft, in progress, in progress overdue + on hold, live, cancelled before it went live) and a legacy PO beside them.
// Times are relative to the real clock (the page asks Date.now()): "5 days ago" is overdue on every day of the week (Sundays are skipped, 2 working days remain at most).
function _poflApp(){
  const DAY=86400000,NOW=Date.now();
  const mk=(n,over)=>Object.assign({fbKey:'PO-'+n,id:'PO-'+n,name:'Tee '+n,code:'GST'+n,fabric:'Single Jersey 180',createdBy:'Afnan',ts:NOW-2*DAY,
    createdAt:new Date(NOW-2*DAY+5*3600000).toISOString().slice(0,10),poStatus:'reserved',qty:120,sizes:{S:20,M:40,L:40,XL:20},imgFront:'https://res.cloudinary.com/x/f.jpg',
    jobCopies:{embroidery:true,printing:true,washing:true}},over||{});
  const cutDone={done:true,doneAt:new Date(NOW-DAY).toISOString(),doneBy:'Kashif'};
  const pos=[
    mk(201,{flow:2,name:'Draft Tee With A Rather Long Article Name That Has To Wrap'}),
    mk(202,{flow:2,ts:NOW-9*DAY,createdAt:new Date(NOW-9*DAY+5*3600000).toISOString().slice(0,10)}),
    mk(203,{flow:2,poStatus:'in_production',currentStage:'cutting',entryStartedAt:NOW-3600000,releasedAt:new Date(NOW-3600000).toISOString()}),
    mk(204,{flow:2,poStatus:'in_production',currentStage:'cutting',entryStartedAt:NOW-5*DAY,releasedAt:new Date(NOW-5*DAY).toISOString()}),
    mk(205,{flow:2,poStatus:'in_production',currentStage:'bundling',releasedAt:new Date(NOW-2*DAY).toISOString(),cutAt:new Date(NOW-DAY).toISOString(),cutBy:'Kashif',cutQty:{S:20,M:40,L:40,XL:20},stages:{cutting:cutDone},bundleIds:['B-1']}),
    mk(206,{flow:2,poStatus:'cancelled',cancelledReason:'wrong article'}),
    mk(301,{poStatus:'reserved'})
  ];
  const app=loadApp({files:['js/shared.js','js/pos.js','js/po-print.js','js/por-core.js','js/po-registry.js','js/ph-core.js','js/po-flow.js'],currentPage:'po-registry',
    session:{u:'afnan',name:'Afnan',role:'owner',canPO:true}});
  app.run('session='+JSON.stringify({u:'afnan',name:'Afnan',role:'owner',canPO:true}));
  app.run('loadData=async function(){};');
  app.run(fs.readFileSync(path.join(ROOT,'js/gatepass.js'),'utf8').match(/function _gpEsc\(s\)\{[^\n]*\}/)[0]);
  app.run('allPOs='+JSON.stringify(pos)+';allPasses=[];_posLoadAt='+NOW+';_posLoadFailed=[];');
  app.run('phCanSee=function(){return true;};phLoadStage=function(){return Promise.resolve({ok:true});};phGet=function(s){return s==="marks"?{ok:true,rows:[{fbKey:"PO-204",marks:{hold:{reason:"waiting for the trims to arrive"}}}]}:{ok:true,rows:[]};};phPoOnHold=function(id){return id==="PO-204";};');
  app.run('window.generatePOPdf=function(){};');
  return app;
}
function _poflFragment(kind){
  const need=(html,list,what)=>{list.forEach(function(re){if(!re.test(html))throw new Error('po flow fragment ('+what+'): the markup lacks '+re+' so it would measure nothing');});return html;};
  const app=_poflApp();
  if(kind==='rows'){
    app.run('_porState.view="all";_porState.group="stage";');
    let html=app.run('renderRegistry()');
    // the opened actions of a draft (entry item switched off WITH its reason) and of an in-progress PO, drawn under their own rows
    const acts=['PO-201','PO-204'].map(function(id){return app.run('porActionsHTML(Object.assign(porFacts(allPOs.filter(function(p){return p.id==="'+id+'";})[0],porIndexCached({passes:[],marks:[],jobs:[]}),{now:Date.now()}),{}))');}).join('<hr>');
    html+='<hr>'+acts+'<hr>'+app.run('(function(){_porState.view="stale_drafts";return renderRegistry();})()');
    return Promise.resolve(need(html,[/>Draft</,/>In progress</,/data-flow-chip="Overdue"/,/data-flow-chip="On hold"/,/Live · (Bundling|Final QC)/,/Cancelled/,/pofl-gated/,/Data entry screen not available yet/,/Drafts waiting over a week/,/data entry not started/,/por-st-draft/,/por-st-inprog/],'rows'));
  }
  if(kind==='print'){
    const out=['PO-201','PO-203','PO-205','PO-301'].map(function(id){app.run('viewingPO='+JSON.stringify(id)+';renderDetailPage();');return app.el('main-content').innerHTML;});
    return Promise.resolve(need(out.join('<hr>'),[/pofl-banner/,/Draft — data entry not started/,/Data entry in progress/,/Printing opens when the data is complete and the PO is live\./,/pofl-jobcopies/,/<button[^>]*id="po-print-btn"[^>]*disabled/,/Print PO - after cut/,/Print PO \(before cut\)/,/Print all selected/],'print'));
  }
  throw new Error('unknown po flow fragment');
}
// PO flow Phase 4: the New PO form for a creator on a PC, and the read-only message on a phone. The REAL renderPOCreate (js/pos.js) over the real
// poCanCreateNow / poFlowIsPc (js/po-flow.js); the device is stood in for by reassigning poFlowIsPc (the heuristic reads navigator).
function _pocrFragment(kind){
  const need=(html,list,what)=>{list.forEach(function(re){if(!re.test(html))throw new Error('po create fragment ('+what+'): the markup lacks '+re+' so it would measure nothing');});return html;};
  const app=loadApp({files:['js/shared.js','js/pos.js','js/ph-core.js','js/po-flow.js','js/po-flow-create.js'],currentPage:'po-create',session:{u:'mustafa',name:'Mustafa',role:'manager',canPO:true}});
  app.run('session='+JSON.stringify({u:'mustafa',name:'Mustafa',role:'manager',canPO:true}));
  app.run('poFlowIsPc=function(){return '+(kind==='pc'?'true':'false')+';};');
  const html=app.run('renderPOCreate()');
  if(kind==='pc')return Promise.resolve(need(html,[/New Production Order/,/Create PO draft/,/id="po-search"/,/Size breakdown/,/Fabric &amp; supply/,/nothing is reserved or taken from stock/,/Kashif enters the fabric, rolls, sizes cut and bundles/],'pc'));
  return Promise.resolve(need(html,[/Creating a PO needs a computer/,/Nothing can be saved from this screen on a phone or tablet/,/po-create-pc-note/],'phone'));
}
// HRM payroll with pay cycles (Dec 2026): the REAL js/hrm.js over a tiny in-memory Firestore and attendance tree
// (tests/hrm-fake-db.js), the clock fixed at Thursday 2026-12-10 13:00 in Pakistan, and the real handlers driven to get
// the states a page can be in (a preview, a processed run, a payslip paid with loan and advance records). Every name,
// id and amount is FAKE (the repo is public). `stage` picks how far to drive it: 'preview' (nothing processed),
// 'processed' (a 15-day run processed, one payslip paid).
async function _hrmPayApp(stage,cycle,periodKey){
  const {makeDb,makeRtdb,fixedDate,hrmAllow}=require('./hrm-fake-db');
  const NOW=Date.UTC(2026,11,10,8,0,0);
  const emp=(id,name,x)=>Object.assign({_id:id,id,name,username:id.toLowerCase(),designation:'Packer',department:'Operations',paygrade:'P1',basicSalary:26000,status:'active',
    k40UserId:'',payCycle:'fortnightly',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0},x||{});
  const emps=[
    emp('E1','Fake Alpha Clerk',{k40UserId:'101',advanceBalance:3000,loanBalance:8000,loanMonthlyDeduction:0}),                                  // a variable loan
    emp('E2','Fake Bravo Packer With A Rather Long Name To Wrap Onto Two Lines',{k40UserId:'102',advanceBalance:1000,loanBalance:4000,loanMonthlyDeduction:600}),
    emp('E3','Fake Charlie Runner',{k40UserId:'103'}),                                                                                          // already paid for the whole month: skipped
    emp('E4','Fake Delta Monthly',{k40UserId:'104',payCycle:'monthly'}),
    emp('E5','Fake Echo Weekly',{k40UserId:'105',payCycle:'weekly'}),
    emp('E6','Fake Foxtrot Often Absent',{k40UserId:'106'})
  ];
  const punch=(t,i,d)=>({['p'+i]:{time:t,type:'in',timestamp:d+'T'+t+':00'}});
  const day=(d,ids)=>{const o={};ids.forEach((k,i)=>{o[k]=punch('08:50',i,d);});return o;};
  const days={'2026-12-01':day('2026-12-01',['101','102','103','104','105']),'2026-12-02':day('2026-12-02',['101','102','103','104','105']),
    '2026-12-04':day('2026-12-04',['101','102','104','105']),'2026-12-08':day('2026-12-08',['101','102','103','104','105']),
    '2026-11-30':day('2026-11-30',['105']),'2026-12-03':day('2026-12-03',['105'])};
  const loans=[{_id:'L1',id:'L1',employeeId:'E1',employeeName:emps[0].name,totalAmount:8000,monthlyDeduction:0,startMonth:'',endMonth:'',totalMonths:0,status:'active',remainingBalance:8000,paymentHistory:[],approvedAt:100},
    {_id:'L2',id:'L2',employeeId:'E2',employeeName:emps[1].name,totalAmount:4000,monthlyDeduction:600,startMonth:'2026-10',endMonth:'2027-05',totalMonths:7,status:'active',remainingBalance:4000,
      paymentHistory:[{month:'2026-11',period:'November 2026',slipId:'old',amountDeducted:600,remainingAfter:4000}],approvedAt:200}];
  const advances=[{_id:'R1',id:'R1',employeeId:'E1',employeeName:emps[0].name,amount:3000,reason:'Eid advance',status:'approved',approvedAt:100,remainingBalance:3000,paidOn:''},
    {_id:'R2',id:'R2',employeeId:'E2',employeeName:emps[1].name,amount:1000,reason:'Medical',status:'approved',approvedAt:100,remainingBalance:1000,paidOn:''}];
  // Fake Charlie was paid for the whole of December before pay cycles existed (a monthly payslip with a random id)
  const legacy={id:'LS1',payrollRunId:'LR1',month:'2026-12',employeeId:'E3',employeeName:'Fake Charlie Runner',designation:'Packer',department:'Operations',paygrade:'P1',
    basicSalary:26000,workingDays:26,presentDays:20,grossSalary:26000,totalDeductions:0,netPayable:26000,status:'paid',paidOn:'2026-12-09',paidBy:'Afnan'};
  const seed={};
  emps.forEach(e=>{const c=JSON.parse(JSON.stringify(e));delete c._id;seed['employees/'+e._id]=c;});
  loans.forEach(l=>{const c=JSON.parse(JSON.stringify(l));delete c._id;seed['loans/'+l._id]=c;});
  advances.forEach(a=>{const c=JSON.parse(JSON.stringify(a));delete c._id;seed['advance_requests/'+a._id]=c;});
  seed['payslips/LS1']=legacy;
  const db=makeDb(seed,{allow:hrmAllow(()=>'afnan')});
  // the PREVIEW has one attendance day that fails to read (5 Dec), so the warnings block carries the "could not be read" line beside the others (review M3)
  const rt=makeRtdb(days,{failDays:stage==='preview'?['2026-12-05']:[]});
  const app=loadApp({files:['js/hrm.js'],currentPage:'hrm-payroll',session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'},
    globals:Object.assign({},db.api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{Date:fixedDate(NOW),console:{log(){},warn(){},error(){},info(){}},
      hrmPolicies:{workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3},allEmployees:emps,
      allPayrollRuns:[],allPayslips:[Object.assign({_id:'LS1'},legacy)],allLoans:loans,allAdvances:advances,allIncrementLogs:[],monthlyAttendanceCache:{},
      payrollDataLoaded:true,hrmDataLoaded:true,hrmS4DataLoaded:true,_payrollComputed:null,_payslipViewingId:null,_payrollMonth:'2026-12',_loanFilter:'all',_advTab:'all',
      _icon:()=>''})});
  const W=app.ctx.window;
  app.run(`_payrollView='sheet';_payrollCycle=${JSON.stringify(cycle||'fortnightly')};_payrollPeriodKey=${JSON.stringify(periodKey||'')}`);
  if(stage==='processed'){
    await W.processPayroll();                                   // the real owner path: one transaction, drafts for the people on this cycle
    const slip=app.ctx.allPayslips.find(sl=>sl.employeeId==='E2'&&sl.cycle);
    if(slip)await W.markPayslipPaid(slip._id);                   // the real single payment: balances, a loan record and an advance request move
  }
  return app;
}
// the page for a state: the real markup, with what _payrollAfterRender writes into it carried over (the harness's elements are stubs)
async function _hrmPayPage(app){
  let page=app.run('renderPayrollPage()');
  await app.run('_payrollAfterRender()');
  const inner=id=>app.el(id).innerHTML,txt=id=>String(app.el(id).textContent);
  page=page.replace('<div id="payroll-warnings"></div>','<div id="payroll-warnings">'+inner('payroll-warnings')+'</div>');
  ['count','gross','deduct','net'].forEach(k=>{page=page.replace(new RegExp('(id="pr-sum-'+k+'">)—<'),'$1'+txt('pr-sum-'+k).replace(/&/g,'&amp;')+'<');});
  page=page.replace(/(<tbody id="payroll-tbody">)[\s\S]*?(<\/tbody>)/,'$1'+inner('payroll-tbody')+'$2').replace('<tfoot id="payroll-tfoot"></tfoot>','<tfoot id="payroll-tfoot">'+inner('payroll-tfoot')+'</tfoot>');
  return page;
}
const _hrmPayWrap=h=>'<div style="max-width:520px;margin:16px 0;background:var(--surface);border-radius:14px">'+h+'</div>';
// ── Phase A (Dec 2026): the History tab, the cleanup tool, the staff-directory rebuild and the Employees-page owner buttons ──────────────────────────
// js/payroll-history.js, js/hrm-cleanup.js and js/staff-directory.js build their DOM with createElement/textContent, so these fragments run the REAL
// modules over tests/ph-dom.js's small DOM (and the real js/hrm.js over the in-memory Firestore of tests/hrm-fake-db.js) and serialise the result.
// tests/ph-dom.js's own toHtml drops inline styles and form properties (type, value, disabled, selected), and two of the three modules lay their
// controls out with inline styles, so _paHtml below keeps them. Every name, id and amount is FAKE (the repo is public).
function _paEsc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
function _paHtml(n,sel){
  if(n.nodeType===3)return _paEsc(n.nodeValue);
  const t=n.tagName.toLowerCase();
  let a='';
  if(n.id)a+=' id="'+_paEsc(n.id)+'"';
  if(n.className)a+=' class="'+_paEsc(n.className)+'"';
  Object.keys(n._attrs||{}).forEach(k=>{if(k!=='id'&&k!=='class'&&k!=='style')a+=' '+k+'="'+_paEsc(n._attrs[k])+'"';});
  if(typeof n.type==='string'&&n.type&&!(n._attrs&&n._attrs.type))a+=' type="'+_paEsc(n.type)+'"';
  if(t==='option'){
    if(n.value!=null)a+=' value="'+_paEsc(n.value)+'"';
    if(n.selected||(sel!=null&&String(n.value)===String(sel)))a+=' selected';
  }
  if(t==='input'&&n.value)a+=' value="'+_paEsc(n.value)+'"';
  if(typeof n.placeholder==='string'&&n.placeholder)a+=' placeholder="'+_paEsc(n.placeholder)+'"';
  if(n.rows)a+=' rows="'+_paEsc(n.rows)+'"';
  if(n.disabled)a+=' disabled';
  const st=n.style||{};
  const css=(st.cssText||'')+Object.keys(st).filter(k=>k!=='cssText'&&typeof st[k]==='string'&&st[k]).map(k=>';'+k.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())+':'+st[k]).join('');
  if(css)a+=' style="'+_paEsc(css)+'"';
  const own=_paEsc(n._text||'')+(t==='textarea'&&n.value?_paEsc(n.value):'');
  return'<'+t+a+'>'+own+n.children.map(c=>_paHtml(c,t==='select'?n.value:null)).join('')+'</'+t+'>';
}
// the in-flow copy of a position:fixed dialog: only its card (the .hrm-modal), the way the other hrm fragments draw theirs
const _paCard=(dom,backId)=>{const b=dom.find(backId);return b?_hrmPayWrap(_paHtml(b.children[0])):'';};
// The History tab's app: the real hrm.js over the processed 15-day fixture of _hrmPayApp, plus an earlier payment paid outside the app (with a long
// note and a long name), the real js/payroll-history.js, and ph-dom.js installed as the document.
async function _paHistApp(){
  const vm=require('vm'),domkit=require('./ph-dom');
  const app=await _hrmPayApp('processed');
  app.run('allPayslips.push('+JSON.stringify({_id:'monthly_2026-11-01_E2',id:'monthly_2026-11-01_E2',payrollRunId:'monthly_2026-11-01',employeeId:'E2',
    employeeName:'Fake Bravo Packer With A Rather Long Name To Wrap Onto Two Lines',designation:'Packer',department:'Operations',paygrade:'P1',cycle:'monthly',
    periodStart:'2026-11-01',periodEnd:'2026-11-30',periodLabel:'November 2026',month:'2026-11',basicSalary:26000,monthlyBasic:26000,workingDays:null,presentDays:null,
    lateDays:null,lateAbsentEquivalent:null,effectiveAbsentDays:null,actualAbsentDays:null,dailyRate:null,absentDeduction:0,grossSalary:26000,advanceDeduction:0,
    loanDeduction:0,loanVariable:false,purchasingDeduction:0,otherDeductions:0,totalDeductions:0,netPayable:26000,status:'paid',paidVia:'outside',paidExternally:true,
    paidOn:'2026-11-30',paidBy:'',recordedBy:'afnan',paidAt:Date.UTC(2026,10,30),recordedAt:Date.UTC(2026,11,10),
    notes:'Paid by hand in November and signed for. This note is deliberately long so it has to wrap onto several lines inside the status column of the table.'})+')');
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js/payroll-history.js'),'utf8'),app.ctx,{filename:'payroll-history.js'});
  const dom=domkit.install(app.ctx);
  // hrm.js's own tab strip (always on the page in the app) carries #payroll-earlier-btn, which stops the History view drawing a second button
  const strip=dom.mk('button');strip.id='payroll-earlier-btn';dom.body.appendChild(strip);
  return{app,dom};
}
// A snapshot of the eight collections for the cleanup tool: seed copies of two people (one with a payslip pointing at a copy, one holding notes), a
// person whose copies carry a different name, a lone former employee and the active records. Everything FAKE.
function _paCleanSnapshot(){
  const base=Date.UTC(2026,5,3,6,0,0),dayOf=ms=>new Date(ms).toISOString().slice(0,10);
  const act=(id,u,name)=>({id,name,username:u,designation:'Packer',department:'Operations',paygrade:'P1',basicSalary:25000,joinDate:'2025-01-15',phone:'0000-0000001',
    cnic:'00000-0000000-0',address:'Fake Street 1',bankAccount:'FAKE0001',status:'active',k40UserId:'',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,
    purchasingDeduction:0,notes:'',payCycle:'monthly',shiftStart:'09:00',shiftEnd:'17:00',createdBy:'Owner One',createdAt:Date.UTC(2026,4,1),updatedAt:Date.UTC(2026,5,1)});
  const cp=(id,u,name,b,x)=>Object.assign({id,name,username:u,designation:'Packer',department:'Operations',paygrade:'P1',basicSalary:20000,joinDate:dayOf(b),phone:'',cnic:'',
    address:'',bankAccount:'',status:'inactive',k40UserId:'',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0,notes:'',createdBy:'system',
    createdAt:b,updatedAt:b},x||{});
  const emps=[],E=(id,d)=>emps.push({id,data:d});
  E('ACT000000000000000001',act('ACT000000000000000001','emp-p','Employee P'));
  for(let n=1;n<=6;n++)E('CPY0000000000000000P'+n,cp('CPY0000000000000000P'+n,'emp-p','Employee P',base+n*60000,n===6?{notes:'kept for the file'}:{}));
  E('ACT000000000000000002',act('ACT000000000000000002','emp-q','Employee Q With A Rather Long Name That Has To Wrap Onto Several Lines Of The List'));
  E('CPY0000000000000000Q1',cp('CPY0000000000000000Q1','emp-q','Employee Q',base+700000));
  E('CPY0000000000000000Q2',cp('CPY0000000000000000Q2','emp-q','Employee Q',base+800000));
  E('LON0000000000000000L1',cp('LON0000000000000000L1','emp-l','Employee L',base+900000));
  const cols={employees:emps,payslips:[{id:'PS1',data:{employeeId:'CPY0000000000000000P5',employeeName:'Employee P',status:'paid'}}],loans:[],advance_requests:[],
    increment_logs:[],payroll_runs:[],hrm_notifications:[],policy_change_log:[]};
  return{ok:true,cols,failed:[],readAt:base};
}

// ── Payroll Phase B (Dec 2026): the Due and All staff tabs, the paid-through strip and the payslip screen ─────────────────────────────────────────────
// The REAL js/hrm.js + js/payroll-core.js + js/payroll-individual.js + js/payslip-screen.js over the in-memory Firestore of tests/hrm-fake-db.js and
// tests/ph-dom.js's DOM, the clock fixed at Thursday 2026-12-10 13:00 in Pakistan. The draft / approved / paid payslips are made by the REAL writers
// (pindSaveSlip, pindApprove, pindMarkPaid), so the markup is what the app draws for them. Every name, id and amount is FAKE (the repo is public).
async function _pbApp(){
  const vm=require('vm'),domkit=require('./ph-dom');
  const {makeDb,makeRtdb,fixedDate,hrmAllow}=require('./hrm-fake-db');
  const NOW=Date.UTC(2026,11,10,8,0,0);
  const emp=(id,name,x)=>Object.assign({_id:id,id,name,username:'user-'+id.toLowerCase(),designation:'Packer',department:'Operations',paygrade:'P1',basicSalary:26000,status:'active',
    k40UserId:'',payCycle:'monthly',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0,payType:'fixed'},x||{});
  const emps=[
    emp('E1','Employee A',{payCycle:'fortnightly',advanceBalance:3000,loanBalance:8000,loanMonthlyDeduction:2000,k40UserId:'11'}),
    emp('E2','Employee B With A Rather Long Name That Has To Wrap Onto Several Lines Of The List',{payCycle:'fortnightly',advanceBalance:1000}),
    emp('E3','Employee C',{payCycle:'monthly'}),
    emp('E4','Employee D',{payCycle:'weekly'}),
    emp('E5','Employee E Off Payroll',{payCycle:'monthly',onPayroll:false}),
    emp('E6','Employee F Zero Basic',{payCycle:'monthly',basicSalary:0}),
    emp('E7','Employee G Piece Rate',{payCycle:'monthly',payType:'piece'}),
    emp('E8','Employee H Former',{payCycle:'monthly',status:'inactive'})
  ];
  const seed={};
  emps.forEach(e=>{const c=JSON.parse(JSON.stringify(e));delete c._id;seed['employees/'+e._id]=c;});
  const db=makeDb(seed,{allow:hrmAllow(()=>'afnan')});
  const days={};
  for(let d=1;d<=30;d++){const k='2026-11-'+String(d).padStart(2,'0');if(new Date(Date.UTC(2026,10,d)).getUTCDay()===0||d===12||d===13)continue;days[k]={'11':{p1:{time:'09:00',type:'in',timestamp:k+'T09:00:00'}}};}
  const rt=makeRtdb(days,{});
  const app=loadApp({files:['js/hrm.js','js/payroll-core.js','js/payroll-individual.js','js/payslip-screen.js'],currentPage:'hrm-payroll',
    session:{uid:'u1',u:'afnan',name:'Owner One',role:'owner',email:'afnan@groovy.op'},
    globals:Object.assign({},db.api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{Date:fixedDate(NOW),console:{log(){},warn(){},error(){},info(){}},
      hrmPolicies:{workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3},allEmployees:emps,allPayrollRuns:[],
      allPayslips:[],allLoans:[],allAdvances:[],allIncrementLogs:[],USER_DEFS:[{u:'afnan',name:'Owner One',role:'owner'}],monthlyAttendanceCache:{},payrollDataLoaded:true,
      hrmDataLoaded:true,hrmS4DataLoaded:true,_payrollComputed:null,_payslipViewingId:null,_payrollMonth:'2026-12',_loanFilter:'all',_advTab:'all',_icon:()=>'',auth:{currentUser:null}})});
  const dom=domkit.install(app.ctx);
  const rm=app.ctx.document.createElement;
  app.ctx.document.createElement=t=>{const n=rm(t);n.remove=function(){if(this.parentNode)this.parentNode.removeChild(this);};return n;};
  const settle=async n=>{for(let i=0;i<(n||25);i++)await new Promise(r=>setImmediate(r));};
  return{app,dom,settle,W:app.ctx.window,F:app.ctx};
}
// the Payroll page's real markup (strip + tab strip) with the host filled from the real tab renderer
async function _pbPage(x,view,after){
  x.app.run("_payrollView='"+view+"'");
  const page=x.app.run('renderPayrollPage()');
  const host=x.dom.mk('div');x.dom.body.appendChild(host);
  if(view==='due')await x.F.pindRenderDue(host);else await x.F.pindRenderStaff(host);
  await x.settle(5);
  if(after){await after(host);await x.settle(5);}
  x.dom.walk(host,n=>{if(n.tagName==='INPUT'&&n.checked)n.setAttribute('checked','');});
  const id=view==='due'?'payroll-due-host':'payroll-staff-host';
  return page.replace('<div id="'+id+'"><div class="empty">Loading…</div></div>','<div id="'+id+'">'+_paHtml(host)+'</div>');
}
// one payslip screen drawn in flow (the real thing is a position:fixed modal), with every <details> opened
async function _pbSlip(x,slipId,empId,periodStart){
  await x.W.pslipOpen({slipId:slipId||'',employeeId:empId,periodStart:periodStart||''});
  await x.settle();
  const back=x.dom.find('hrm-modal-back');
  if(!back)return'';
  x.dom.walk(back,n=>{if(n.tagName==='DETAILS')n.setAttribute('open','');});
  const h=_paHtml(back.children[0]);
  x.W.hrmCloseModal();
  return _hrmPayWrap(h);
}

// ── Payroll Phase C (Dec 2026): the Policy Engine page, the re-grade dialog, the new-loan panel, policy loan cards and the payslip's deduction lines ──────
// The REAL js/hrm.js + payroll-core + payroll-individual + payslip-screen + payroll-policy + policy-engine-c + loans-policy over the in-memory Firestore of
// tests/hrm-fake-db.js and tests/ph-dom.js's DOM, the clock fixed at Thursday 2026-12-10 13:00 in Pakistan. Every name, id and amount is FAKE (the repo is
// public). The slips are made by the REAL writer (pindSaveSlip) so the deduction lines are what the app draws.
const _PC_FILES=['js/hrm.js','js/payroll-core.js','js/payroll-individual.js','js/payslip-screen.js','js/payroll-policy.js','js/policy-engine-c.js','js/loans-policy.js'];
async function _pcApp(o){
  o=o||{};
  const domkit=require('./ph-dom');
  const {makeDb,makeRtdb,fixedDate,hrmAllow}=require('./hrm-fake-db');
  const NOW=Date.UTC(2026,11,10,8,0,0);
  const emp=(id,name,x)=>Object.assign({_id:id,id,name,username:'user-'+id.toLowerCase(),designation:'Packer',department:'Operations',paygrade:'P1',basicSalary:26000,status:'active',
    k40UserId:'',payCycle:'monthly',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0,payType:'fixed',joinDate:'2024-01-01'},x||{});
  const emps=[
    emp('E1','Employee A',{payCycle:'fortnightly',advanceBalance:3000,loanBalance:20000,loanMonthlyDeduction:4000,purchasingDeduction:1500}),               // flat figure still stored (retired list)
    emp('E2','Employee B With A Rather Long Name That Has To Wrap Onto Several Lines Of The Re-grade List',{basicSalary:45000,paygrade:'P1',purchasingDeduction:800}), // P1 but 45,000: moves to P2
    emp('E3','Employee C',{basicSalary:120000,paygrade:'P5'}),
    emp('E4','Employee D Piece Rate',{payType:'piece',basicSalary:0,paygrade:'P3'}),
    emp('E5','Employee E',{basicSalary:60000,paygrade:'P2',loanBalance:30000,loanMonthlyDeduction:9000}),                                                       // P2 but 60,000: moves to P3, has an active loan
    emp('E6','Employee F Short Pay',{payCycle:'fortnightly',basicSalary:4000,advanceBalance:500,loanBalance:12000,loanMonthlyDeduction:6000}),
    emp('E7','Employee G Former',{status:'inactive',basicSalary:60000,paygrade:'P2'})
  ];
  const L=(id,e,x)=>Object.assign({_id:id,id,employeeId:e,employeeName:(emps.find(q=>q._id===e)||{}).name,totalAmount:20000,monthlyDeduction:0,startMonth:'',endMonth:'',totalMonths:0,
    status:'active',remainingBalance:20000,paymentHistory:[],approvedAt:100,approvedBy:'Owner One'},x||{});
  const loans=[
    L('L1','E1',{monthlyDeduction:4000,totalMonths:5,startMonth:'2026-10',endMonth:'2027-02',remainingBalance:20000}),                                           // legacy with an installment: policy suggestion shown
    L('L2','E5',{monthlyDeduction:0,remainingBalance:30000,totalAmount:30000}),                                                                                   // legacy, no installment
    L('L3','E6',{totalAmount:12000,remainingBalance:12000,monthlyDeduction:6000,totalMonths:2,calcInstallment:6000,calcMonths:2,gradeAtApproval:'P1',principal:12000,interestAmount:0,
      override:{by:'afnan',byName:'Owner One',reason:'Repaid a previous loan late but has a medical bill'}}),                                                     // calculated, approved with an override
    L('L4','E3',{status:'pending',approvedAt:null,approvedBy:'',totalAmount:90000,remainingBalance:90000,monthlyDeduction:30000,totalMonths:3,calcInstallment:30000,calcMonths:3,gradeAtApproval:'P5',
      principal:90000,interestAmount:0,requestedBy:'mustafa',requestedByName:'Manager One',requestedAt:Date.UTC(2026,11,9,8,0,0),reason:'Family wedding in the village',
      eligibility:{ok:false,reasons:[{code:'service',text:'Needs 6 months of service; Employee C has 2.'},{code:'existing-loan',text:'Has an active loan of PKR 5,000.'}]},requestNote:'Long-standing employee, rejoined in October.'}),
    L('L5','E2',{status:'pending',approvedAt:null,approvedBy:'',totalAmount:20000,remainingBalance:20000,monthlyDeduction:5000,totalMonths:4,calcInstallment:5000,calcMonths:4,gradeAtApproval:'P2',
      principal:20000,interestAmount:0,requestedBy:'mustafa',requestedByName:'Manager One',requestedAt:Date.UTC(2026,11,8,8,0,0),eligibility:{ok:true,reasons:[]}}),
    L('L6','E5',{status:'rejected',approvedAt:null,approvedBy:'',totalAmount:50000,remainingBalance:50000,rejectedBy:'ammar',rejectedByName:'Owner Two',rejectedAt:Date.UTC(2026,11,7,8,0,0),
      rejectReason:'Not now — wait for the current loan to finish.',requestedBy:'mustafa',requestedByName:'Manager One',calcInstallment:10000,calcMonths:5,gradeAtApproval:'P2'})
  ];
  const seed={};
  emps.forEach(e=>{const c=JSON.parse(JSON.stringify(e));delete c._id;seed['employees/'+e._id]=c;});
  loans.forEach(l=>{const c=JSON.parse(JSON.stringify(l));delete c._id;seed['loans/'+l._id]=c;});
  // Employee F was paid for 1-15 Nov with PKR 500 of the loan not taken (the shortfall carried in to 16-30 Nov)
  const prior={id:'fortnightly_2026-11-01_E6',payrollRunId:'fortnightly_2026-11-01',month:'2026-11',cycle:'fortnightly',periodStart:'2026-11-01',periodEnd:'2026-11-15',employeeId:'E6',
    employeeName:emps[5].name,status:'paid',paidOn:'2026-11-20',paidBy:'Owner One',netPayable:0,deductionDetail:{loan:{short:500},purchases:{short:0}}};
  seed['payslips/'+prior.id]=JSON.parse(JSON.stringify(prior));
  Object.keys(o.seed||{}).forEach(k=>{seed[k]=JSON.parse(JSON.stringify(o.seed[k]));});   // Phase D: extra documents (employee purchases)
  const db=makeDb(seed,{allow:hrmAllow(()=>'afnan')});
  const rt=makeRtdb({},{});
  const polDoc={workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3,payrollStartDate:'2026-11-01',attendanceCountsFrom:'',
    payDayMonthly:5,payDayFortnightlyFirst:15,payDayFortnightlySecond:5,payDayWeeklyWeekday:2,regradeLastRunAt:o.regraded?Date.UTC(2026,11,9,8,0,0):0,regradeLastRunBy:o.regraded?'Owner One':''};
  const app=loadApp({files:o.files||_PC_FILES,currentPage:o.page||'hrm-policy',
    session:o.session||{uid:'u1',u:'afnan',name:'Owner One',role:'owner',email:'afnan@groovy.op'},
    globals:Object.assign({},db.api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{Date:fixedDate(NOW),console:{log(){},warn(){},error(){},info(){}},
      hrmPolicies:polDoc,allEmployees:emps,allPayrollRuns:[],allPayslips:[Object.assign({_id:prior.id},prior)],allLoans:loans,allAdvances:[],allIncrementLogs:[],allPolicyChanges:[],allHRMNotifs:[],
      USER_DEFS:[{u:'afnan',name:'Owner One',role:'owner'}],monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,hrmS4DataLoaded:true,_payrollComputed:null,
      _payslipViewingId:null,_payrollMonth:'2026-12',_loanFilter:'all',_advTab:'all',_icon:()=>'',auth:{currentUser:null}})});
  const dom=domkit.install(app.ctx);
  const rm=app.ctx.document.createElement;
  app.ctx.document.createElement=t=>{const n=rm(t);n.remove=function(){if(this.parentNode)this.parentNode.removeChild(this);};return n;};
  const settle=async n=>{for(let i=0;i<(n||25);i++)await new Promise(r=>setImmediate(r));};
  // js/payroll-individual.js ships the piece rate engine OFF (owner request, #138); the piece payslip layout is still measured, with the engine switched ON
  // here exactly as tests/payroll-phasee.test.js does. The flag is a `var`, so the shared scope lets a test set it.
  app.run("if(typeof PIND_PIECE_ENGINE_ON!=='undefined')PIND_PIECE_ENGINE_ON=true");
  return{app,dom,settle,W:app.ctx.window,F:app.ctx,emps,loans,db};
}
// a fragment that measured an EMPTY or wrong page would pass for the wrong reason: throw when what the fragment is about is not in its markup
function _pcNeed(html,res,what){res.forEach(r=>{if(!r.test(html))throw new Error(what+': the markup does not contain '+r);});return html;}
// the modal the page just opened (the harness captures its innerHTML), drawn in flow
const _pcModalHtml=x=>{const b=x.dom.find('hrm-modal-back');return b&&typeof b.innerHTML==='string'?b.innerHTML:'';};
const _pcModal=x=>{const h=_pcModalHtml(x);return h?_hrmPayWrap(h):'';};

// ── Payroll Phase D (Dec 2026): employee purchases ─────────────────────────────────────────────────────────────────────────────────────────────────
// The REAL js/fulfillment.js + js/purchases-core.js + js/purchases.js: the Purchases section of the fulfilment page (Record · Recent · ERP stock) as
// Umair (fulfilment), an owner and Mustafa see it. The loaders are never run: each state is put straight into the module's `_pbuy` object and the
// page is drawn by the app's own renderFulfillmentPage(). Every name, SKU, id and amount is FAKE (the repo is public).
const _PBUY_SESS={
  umair:"{uid:'u-umair',u:'umair',name:'Umair',role:'fulfillment',email:'umair@groovy.op'}",
  afnan:"{uid:'u1',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'}",
  mustafa:"{uid:'u3',u:'mustafa',name:'Mustafa',role:'manager',email:'mustafa@groovy.op'}"
};
function _pbuyApp(who){
  const LS={getItem:()=>null,setItem(){},removeItem(){}};
  const app=loadApp({files:['js/store.js','js/store-accounts.js','js/fulfillment.js','js/purchases-core.js','js/purchases.js'],currentPage:'fulfillment',globals:{localStorage:LS,auth:{currentUser:null}}});
  app.run('session='+_PBUY_SESS[who||'umair']);
  return app;
}
// state for the Record form: articles (a long title, four stock states), a directory (a long name, a long department) and the staff-discount ladder
function _pbuySeedForm(app,o){
  o=o||{};
  const P=(id,sku,t,c,s,pr,inv)=>({id,_id:id,sku,product_title:t,color:c,size:s,price:pr,inventory_item_id:inv,status:'active'});
  const prods=[P('101','GST001-M','Effortless Tee','Deep Blue','M',2990,5001),P('102','GST001-L','Effortless Tee','Deep Blue','L',2990,5002),P('103','GST001-XL','Effortless Tee','Deep Blue','XL',2990,5003),
    P('104','GST001-S','Effortless Tee','Deep Blue','S',2990,5004),
    P('105','GHZ004-M','COMBAT HOODIE | BLACK — HEAVYWEIGHT FLEECE 420 WITH AN EXTREMELY LONG PRODUCT TITLE THAT MUST WRAP ONTO SEVERAL LINES','Black','M',9990,5005)];
  const dir=[{employeeId:'e1',name:'Employee A',department:'Operations',designation:'Packer',grade:'P3',active:true},
    {employeeId:'e2',name:'Employee B With A Rather Long Name That Has To Wrap Onto Several Lines Of The Suggestion List',department:'Stitching And Finishing Department Of The Main Factory',designation:'Senior Quality Controller (Night Shift)',grade:'P2',active:true},
    {employeeId:'e3',name:'Employee C',department:'Packing',designation:'Packer',grade:'P1',active:true}];
  const snapAge=o.snapAgeH==null?1:o.snapAgeH;
  app.run("_pbuy.prod={state:'ok',rows:"+JSON.stringify(prods)+",err:'',at:Date.now()};_pbuy.dir={state:'ok',rows:"+JSON.stringify(dir)+",err:''};"
    +"_pbuy.ladder={state:'ok',ladder:{P1:5,P2:10,P3:15,P4:20,P5:25},err:''};"
    +"_pbuy.snap={state:'ok',doc:{snapshot_at:Date.now()-"+(snapAge*3600000)+",items:{'5001':{available:7},'5002':{available:0},'5003':{available:-2},'5005':{available:3}}},day:'2026-12-08',err:''};"
    +"_pbuy.list={state:'ok',rows:[],err:'',truncated:false,fromCache:false,at:Date.now()};_fulfillSection='purchases';_pbuy.tab='record';_pbuy.msg=null;_pbuy.busy='';_pbuy.hits=[];_pbuy.ehits=[];1");
  return{prods,dir};
}
// ONE stored purchase, in the shape the app stores it (the ids match the app's own EP-YYYYMMDD-xxxxxxxx pattern)
function _pbuyRow(n,o){
  const pad=n.toString(36).padStart(8,'0');
  return Object.assign({_id:'EP-20261208-'+pad,employeeId:'e1',employeeName:'Employee A',grade:'P3',discountPct:15,variantId:'101',sku:'GST001-M',productTitle:'Effortless Tee',color:'Deep Blue',size:'M',
    articleName:'Effortless Tee · Deep Blue · M',qty:1,unitPrice:2990,listTotal:2990,discount:449,finalPrice:2541,date:'2026-12-08',createdAt:Date.now()-3*3600000,enteredBy:'umair',enteredByName:'Umair',
    status:'recorded',billedOnPayslip:'',billedAt:null,erpStockDone:false,stockWarn:'',note:''},o||{});
}
function _pbuyRows(){
  const long='Employee B With A Rather Long Name That Has To Wrap Onto Several Lines Of The Recent List';
  return [
    _pbuyRow(1,{stockWarn:'zero'}),
    _pbuyRow(2,{employeeId:'e3',employeeName:'Employee C',articleName:'Effortless Tee · Deep Blue · L',sku:'GST001-L',qty:3,listTotal:8970,discountPct:5,discount:449,finalPrice:8521,erpStockDone:true,date:'2026-12-07'}),
    _pbuyRow(3,{status:'billed',billedOnPayslip:'fortnightly_2026-12-01_e1',billedAt:Date.now()-86400000,erpStockDone:true,date:'2026-11-20'}),
    _pbuyRow(4,{employeeId:'e2',employeeName:long,articleName:'COMBAT HOODIE | BLACK — HEAVYWEIGHT FLEECE 420 WITH AN EXTREMELY LONG PRODUCT TITLE THAT MUST WRAP ONTO SEVERAL LINES · Black · M',sku:'GHZ004-M',unitPrice:9990,listTotal:9990,discountPct:10,discount:999,finalPrice:8991,
      enteredByName:'Umair With A Long Name Too',status:'void',voidedFrom:'recorded',voidReason:'entered for the wrong person — the bill says Employee C, not Employee B',voidedByName:'Afnan',creditOpen:false,creditAmount:0,date:'2026-12-04'}),
    _pbuyRow(5,{status:'void',voidedFrom:'billed',voidReason:'returned by the employee, unworn',voidedByName:'Ammar',billedOnPayslip:'fortnightly_2026-11-16_e1',creditOpen:true,creditAmount:2541,erpStockDone:true,date:'2026-11-18'}),
    _pbuyRow(6,{status:'void',voidedFrom:'billed',voidReason:'wrong size, exchanged',voidedByName:'Afnan',billedOnPayslip:'fortnightly_2026-11-01_e1',creditOpen:false,creditAmount:2541,creditSlipId:'fortnightly_2026-12-01_e1',date:'2026-11-09'}),
    _pbuyRow(7,{employeeId:'e9',employeeName:'Employee Z Former',createdAt:Date.now()-60*3600000,date:'2026-12-02'})   // a leaver; also the ERP overdue one
  ];
}
function _pbuySeedList(app,rows,extra){
  app.run("_pbuy.list=Object.assign({state:'ok',rows:"+JSON.stringify(rows)+",err:'',truncated:false,fromCache:false,at:Date.now()},"+JSON.stringify(extra||{})+");1");
}
// the page as the app draws it for the current state, plus a marker so the probe also measures the form fields
const _pbuyPage=app=>app.run('renderFulfillmentPage()');
// the section body alone: used for the ERROR states, because the full page runs the section's loaders (which would replace an error state with "loading")
const _pbuyInner=app=>'<div id="fulfill-body">'+app.run('_pbuyInnerHTML()')+'</div>';
const _pbuyNeed=(html,res,what)=>_pcNeed(html,res,what);

// ── Payroll Phase E (Dec 2026): piece rate for cutting masters ─────────────────────────────────────────────────────────────────────────────────────
// The REAL js/piece-core.js + js/piece-weekly.js (the weekly view in the Cutting / Issue Registry), js/piece-rates.js (the rate card and its dialogs, the
// employee form's piece fields) and the piece payslip of js/payroll-individual.js + js/payslip-screen.js, over the in-memory Firestore of tests/hrm-fake-db.js
// and tests/ph-dom.js's DOM, the clock fixed at Thursday 2026-12-10 13:00 in Pakistan. Every name, id and amount is FAKE (the repo is public).
const _PE_USER={u:'afnan',name:'Owner One',role:'owner',uid:'u1',email:'afnan@groovy.op'};
const _PE_LONG='A Cutting Master Whose Name Is Far Too Long For Any One Cell And Has To Wrap Onto Several Lines Without Pushing The Page Sideways';
const _PE_HOSTILE='<img src=x onerror=alert(1)> Master "Quote"';
// the weekly view for one world; the panel is opened through the real handlers and read back from the page's own host element
function _peWeeklyApp(o){
  o=o||{};
  const {fixedDate}=require('./hrm-fake-db');
  const NOW=Date.UTC(2026,11,10,8,0,0);
  const GP=(id,date,master,po,qty,x)=>Object.assign({id,gpType:'fabric',date,cutMaster:master,poId:po,cutQty:qty,articleCode:'ART-1',articleName:'Tee',ts:0},x||{});
  const passes=o.passes||[
    GP('GP-101','2026-12-07','Master B','PO-201',100),
    GP('GP-102','2026-12-08','master  b','PO-202',50,{articleCode:'ART-2'}),
    GP('GP-103','2026-12-09','Master C','203',70,{articleCode:'ART-3'}),
    GP('GP-104','2026-12-09','Master D','PO-204',30),
    GP('GP-105','2026-12-10',_PE_LONG,'PO-205',40),
    GP('GP-106','2026-12-08','','PO-206',10),                              // attention: no master
    GP('GP-107','',_PE_LONG,'PO-206',11),                                  // attention: no date
    GP('GP-108','2026-12-09','Master B','PO-206','abc'),                   // attention: bad quantity
    GP('GP-109','2026-12-09','Master B','PO-207',60),                      // attention: cancelled PO
    GP('GP-110','2026-12-11','Master B','PO-209',12500),                   // a 12.5k day cell
    GP('GP-111','2026-12-11',_PE_HOSTILE,'PO-<script>x</script>',25,{articleCode:'A"><b>',articleName:'x'}),
    GP('GP-201','2026-12-01','Master B','PO-210',80),
    GP('GP-202','2026-12-02','Master C','PO-210',5)
  ];
  const pos=o.pos||[
    {id:'PO-201',cutAt:'2026-12-08T10:00:00',cutQty:{S:50,M:50},poStatus:'in_production',currentStage:'bundling'},
    {id:'PO-202',cutAt:'2026-12-08T10:00:00',cutQty:{M:48},poStatus:'in_production',currentStage:'stitching'},
    {id:'PO-207',poStatus:'cancelled',currentStage:'cutting'}
  ];
  const emp=(id,name,alias,x)=>Object.assign({_id:id,name,payType:'piece',status:'active',cutMasterAlias:alias},x||{});
  const emps=o.emps||[emp('e-a','Employee A With A Long Enough Name To Test The Linked Badge Wrapping','Master B'),emp('e-c','Employee C','Master C'),
    emp('e-d1','Employee D1','Master D'),emp('e-d2','Employee D2','master d')];                        // Master D: two people share the name
  const failed=o.failed===undefined?[]:o.failed;
  const app=loadApp({files:['js/ph-core.js','js/piece-core.js','js/piece-weekly.js'],session:o.session||_PE_USER,currentPage:'fabric-issue',
    globals:Object.assign({Date:fixedDate(NOW),allPasses:o.noPasses?[]:passes,allPOs:pos,_posLoadFailed:failed,hrmDataLoaded:o.noEmps?false:true,allEmployees:emps,
      _canViewPayroll:()=>true,console:{log(){},warn(){},error(){},info(){}}},o.offline?{navigator:{onLine:false}}:{})});
  const E={app,R:c=>app.run(c)};
  E.open=()=>{E.R('pwkEntryHTML()');E.R('window.pwkToggle()');return app.el('pwk-host').innerHTML;};
  E.html=()=>app.el('pwk-host').innerHTML;
  return E;
}

// Project Denim stage 1 (Dec 2026): the REAL js/project-denim.js over tests/ph-dom.js's DOM and an in-memory Firestore: registry cards with seven waist
// sizes and a negative (oversold) cell, a long title, a product not found in the catalog, the import panel with matched / possible badges, and the alerts.
async function _pdFragment(o){
  o=o||{};
  const vm=require('vm'),domkit=require('./ph-dom');
  const T=['Shibuya Chino Pants | Tobacco Brown','Classic Straight Leg | Vintage Light Blue','Relaxed Wide Leg | Heritage Blue Extra Long Title That Has To Wrap Inside The Card Cleanly'];
  const S={};let vid=100,inv=500;
  T.forEach((t,i)=>[26,28,30,32,34,36,38].forEach(sz=>{vid++;inv++;S['shopify_products/'+vid]={product_id:8000+i,product_title:t,product_type:'Denim',status:'active',size:String(sz),sku:i===1?'':'GD0'+(16+i)+'-'+sz,inventory_item_id:inv,price:'6990',image_url:''};}));
  S['shopify_products/900']={product_id:9002,product_title:'Relaxed Wide Leg | Coffee',product_type:'Denim',status:'active',size:'28',sku:'GD022-28',inventory_item_id:900,price:'6990',image_url:''};
  const items={};Object.keys(S).forEach((k,i)=>{items[String(S[k].inventory_item_id)]={available:i===3?-2:(i%7===5?0:(i%9)+1),sku:S[k].sku};});
  S['shopify_inventory_snapshots/2026-12-07']={snapshot_at:{toMillis:()=>Date.now()-7200000},items};
  [8000,8001,8002,8888].forEach(id=>{S['project_denim_products/'+id]={productId:String(id),title:'x'+id,supplier:'Babar Enterprise',active:true,addedAt:1,addedBy:'afnan',updatedAt:1,updatedBy:'afnan'};});
  const fail=o.fail||{};
  const col=r=>r.path.split('/')[0];
  const app=loadApp({files:[],currentPage:'project-denim',session:{u:'afnan',name:'Afnan',role:'owner'},globals:{
    db:{},collection:(db,c)=>({path:c}),doc:(db,c,id)=>({path:c+'/'+id}),where:(f,op,v)=>({where:[f,op,v]}),orderBy:()=>({}),limit:()=>({}),query:(c,...q)=>Object.assign({},c,{q}),
    getDocs:async q=>{const c=col(q);if(fail[c])throw new Error('Missing or insufficient permissions');const ks=Object.keys(S).filter(k=>k.split('/')[0]===c);const docs=ks.map(k=>({id:k.split('/')[1],data:()=>Object.assign({},S[k])}));return{forEach:f=>docs.forEach(f),docs,metadata:{fromCache:false}};},
    getDoc:async r=>({exists:()=>!!S[r.path],data:()=>Object.assign({},S[r.path])}),navigator:{onLine:true}}});
  const dom=domkit.install(app.ctx);
  app.ctx.console={warn(){},log(){},error(){}};
  // the real page is the whole pdv2-* family in index.html's order (project-denim.js calls into every one of them, pdCanSee asks pdv2rlCan)
  ['pdv2-roles','pdv2-partner','pdv2-ui','pdv2-overview','pdv2-parcels','pdv2-money','pdv2-restock','pdv2-ledger','pdv2-costs','pdv2-intake','project-denim','pdv2-chat'].forEach(f=>vm.runInContext(fs.readFileSync(path.join(ROOT,'js/'+f+'.js'),'utf8'),app.ctx,{filename:f+'.js'}));
  app.run('pdPktDay=function(){return "2026-12-07"}');
  app.run("_pdView='stock'"); // stage 2 opens on Parcels; this fragment measures the stock view
  app.ctx.pdRenderPage('project-denim');
  for(let i=0;i<10;i++)await new Promise(r=>setTimeout(r,0));
  if(o.imp){app.run('pdToggleImport()');for(let i=0;i<6;i++)await new Promise(r=>setTimeout(r,0));}
  dom.walk(dom.main,n=>{if(n.tagName==='INPUT'){if(n.checked)n.setAttribute('checked','');if(n.disabled)n.setAttribute('disabled','');}});
  return{html:domkit.toHtml(dom.main)};
}
// Project Denim stage 2 (Dec 2026): the parcel board. The REAL js/project-denim.js over the parcel test's in-memory Firestore (every status bucket, a mixed parcel,
// an unmapped PostEx status, a long CN / title, the reconciliation panel), with a row's detail open; and the named alert when a collection cannot be read.
async function _pdParcelFragment(o){
  o=o||{};
  const t=require('./project-denim-parcels.test.js'),domkit=require('./ph-dom');
  const S=t._fixture(function(S,h){
    h.prod(8800,'Relaxed Wide Leg | Heritage Blue Extra Long Title That Has To Wrap Inside The Row Cleanly','GD019',[28,30,32]);
    S['project_denim_products/8800']={productId:'8800',title:'x',supplier:'Babar Enterprise',active:true,addedAt:1,addedBy:'afnan',updatedAt:1,updatedBy:'afnan'};
    h.line(2001,1,{sku:'GD019-28',product_title:'Relaxed Wide Leg | Heritage Blue',color:'28',quantity:3});h.line(2001,2,{sku:'GD019-30',product_title:'Relaxed Wide Leg | Heritage Blue',color:'30',quantity:2});
    h.order(2001,5100,{line_item_count:4,created_at:'2026-12-05T10:00:00+05:00'});h.px('PXLONG0123456789ABCDEF','#5100','Delivery Under Review',{cod:123456});
  });
  const E=t._mkEnv({store:S,fail:o.fail||{}});
  await E.page();
  if(o.open)E.a.run('pdv2pcDetailOpen(_pdPar.data.parcels.filter(p=>p.orderId==="2001")[0])');
  E.dom.walk(E.dom.main,n=>{if(n.tagName==='INPUT'){if(n.checked)n.setAttribute('checked','');if(n.value)n.setAttribute('value',n.value);}});
  // the open detail is a modal sheet: its scrim is MEANT to cover the page behind it (the nav 'Home' control), so it is switched off here and the sheet itself is what is measured
  return{html:(o.open?'<style>.pdv2-scrim{display:none!important}</style>':'')+domkit.toHtml(o.open?E.dom.body:E.dom.main)};
}
// Project Denim stage 4 (Dec 2026): payments and CPR numbers. The REAL js/project-denim.js over the payments test's in-memory Firestore: the state tiles, the By CPR list with one group
// open (a group that mixes dates, a returned parcel, a parcel on two receipts, a very long CPR number), the By parcel list, and the named alert when the courier records cannot be read.
async function _pdPaymentsFragment(o){
  o=o||{};
  const t=require('./project-denim-payments.test.js'),P=require('./project-denim-parcels.test.js'),domkit=require('./ph-dom');
  const tick=async n=>{for(let i=0;i<(n||10);i++)await new Promise(r=>setTimeout(r,0));};
  const S=t._fixture();
  S['shopify_line_items/6200_1']={order_id:6200,line_item_id:1,sku:'GD017-30',product_title:'Classic Straight Leg | Raw Black',color:'30',size:'',product_type:'Denim',quantity:2,price:4200,order_created_at:'2026-11-27T10:00:00+05:00',financial_status:'pending'};
  S['shopify_orders/6200']={order_number:6200,created_at:'2026-11-27T10:00:00+05:00',total_price:8400,financial_status:'pending',cancelled_at:null,fulfillment_status:'fulfilled',line_item_count:1};
  S['postex_orders/PXLONGCN0123456789ABCDEFGHIJ']={trackingNumber:'PXLONGCN0123456789ABCDEFGHIJ',orderRefNumber:'#6200',status:'Delivered',transactionDate:'2026-11-28T10:00:00.000+0500',orderDeliveryDate:'2026-12-01T10:00:00.000+0500',cod:8400,transactionFee:219.2,transactionTax:32.88,cprNumber_1:'CPR-WITH-A-VERY-LONG-RECEIPT-NUMBER-0123456789-0123456789',cpr1Date:'2026-12-03T10:00:00.000+0500',settle:true};
  const E=P._mkEnv({store:S,fail:o.fail||{}});
  await E.page();E.R('pdSetView("payments")');await tick();
  if(o.parcel){E.R('pdPaySet("mode","parcel")');await tick();}
  else if(o.open){E.R('_pdPay.open="CPR-A1"');E.R('_pdPayRepaint()');await tick();}
  E.dom.walk(E.dom.main,n=>{if(n.tagName==='INPUT'){if(n.checked)n.setAttribute('checked','');if(n.value)n.setAttribute('value',n.value);}});
  const html=domkit.toHtml(E.dom.main);
  const need=o.fail?['could not be read']:o.parcel?['pd-payrow','pd-pay-remitted','two parts']:o.open?['not its total','pd-cprg open','CPR-WITH-A-VERY-LONG']:['pd-cprg','pd-pay-notremitted','pd-paytiles'];
  need.forEach(x=>{if(html.indexOf(x)<0)throw new Error('payments fragment lacks "'+x+'": it would measure nothing');});
  return{html};
}
// Project Denim stage 5 (Dec 2026): the Babar statement. The REAL js/project-denim.js over the statement test's in-memory Firestore: the settings card, the tiles, the reconciliation,
// needs-attention and per-article lists, unit rows with every deduction and flag chip (a long CPR number, a quantity-3 order of Rs 10,000 or more), the excluded list open, a month with
// no sales, and the named alert when the saved settings cannot be read.
async function _pdStatementFragment(o){
  o=o||{};
  const t=require('./project-denim-statement.test.js'),P=require('./project-denim-parcels.test.js'),domkit=require('./ph-dom');
  const tick=async n=>{for(let i=0;i<(n||10);i++)await new Promise(r=>setTimeout(r,0));};
  const S=t._fixture();
  S['shopify_line_items/6300_1']={order_id:6300,line_item_id:1,sku:'GD017-30',product_title:'Classic Straight Leg | Raw Black',color:'30',size:'',product_type:'Denim',quantity:3,price:4200,order_created_at:'2026-11-27T10:00:00+05:00',financial_status:'pending'};
  S['shopify_orders/6300']={order_number:6300,created_at:'2026-11-27T10:00:00+05:00',total_price:12600,financial_status:'pending',cancelled_at:null,fulfillment_status:'fulfilled',line_item_count:1};
  S['postex_orders/PXLONGSTMT0123456789ABCDEFGH']={trackingNumber:'PXLONGSTMT0123456789ABCDEFGH',orderRefNumber:'#6300',status:'Delivered',transactionDate:'2026-11-28T10:00:00.000+0500',orderDeliveryDate:'2026-12-01T10:00:00.000+0500',cod:12600,cprNumber_1:'CPR-WITH-A-VERY-LONG-RECEIPT-NUMBER-0123456789',cpr1Date:'2026-12-14T10:00:00.000+0500',settle:true};
  const E=P._mkEnv({store:S,fail:o.fail||{}});
  await E.page();E.R('pdSetView("statement")');await tick();
  if(o.nov){E.R('pdStSet("month","2026-10")');await tick();}
  if(o.excl){E.R('pdStToggleExcl()');await tick();}
  E.dom.walk(E.dom.main,n=>{if(n.tagName==='INPUT'){if(n.checked)n.setAttribute('checked','');if(n.value)n.setAttribute('value',n.value);}});
  const html=domkit.toHtml(E.dom.main);
  const need=o.fail?['could not be read','built-in defaults']:o.nov?['No Babar unit has a settled courier receipt']:o.excl?['payment method unknown','pd-attn-l']:['pd-srow','pd-sttiles','pd-scard','Reconciliation','Needs attention','pd-sinfo','CPR-WITH-A-VERY-LONG','What the flags mean'];
  need.forEach(x=>{if(html.indexOf(x)<0)throw new Error('statement fragment lacks "'+x+'": it would measure nothing');});
  return{html};
}
// Project Denim stage 3 (Dec 2026): returns received at the warehouse. The REAL js/project-denim.js over the returns test's in-memory Firestore: the scan box and the
// receive form (a mixed parcel, a partial line, a long note), an "already received" card with the void box open, the Received list with a flagged / unmatched row and
// a long CN, and the named alert when the receipts cannot be read.
async function _pdReturnsFragment(o){
  o=o||{};
  const t=require('./project-denim-returns.test.js'),domkit=require('./ph-dom');
  const tick=async n=>{for(let i=0;i<(n||10);i++)await new Promise(r=>setTimeout(r,0));};
  const S=t._fixture();
  S['shopify_line_items/6100_1']={order_id:6100,line_item_id:1,sku:'GD017-30',product_title:'Classic Straight Leg | Raw Black',color:'30',size:'',product_type:'Denim',quantity:1,price:4200,order_created_at:'2026-11-27T10:00:00+05:00',financial_status:'pending',cancelled_at:null,refunded_quantity:0};
  S['shopify_orders/6100']={order_number:6100,created_at:'2026-11-27T10:00:00+05:00',total_price:4200,financial_status:'pending',cancelled_at:null,fulfillment_status:'fulfilled',line_item_count:1};
  S['postex_orders/PXLONGCN0123456789ABCDEFGHIJ']={trackingNumber:'PXLONGCN0123456789ABCDEFGHIJ',orderRefNumber:'#6100',status:'Return',transactionDate:'2026-12-02T10:00:00.000+0500',orderDeliveryDate:null,cod:4200};
  const E=t._mkEnv({store:S,fail:o.fail||{}});
  await E.page();E.R('pdSetView("returns")');await tick();
  if(o.form){await E.scan('PXRET00002');await E.setQty(1,1);await E.setCond(1,'damaged');const ta=E.byId('pd-rcv-note');ta.value='One pair has a torn hem and the box was wet on arrival - photographed and kept aside for Babar to inspect before any decision.';E.dom.dispatch(ta,'input');E.R('_pdRs.msg="Rust 30: some came back, so choose good or damaged."');E.R('_pdPaint()');await tick();}
  if(o.mismatch){await E.scan('PXDEL00003');}
  if(o.already){await E.scan('PXRET00001');await E.R('pdSaveReceipt()');await tick();await E.scan('PXRET00001');E.R('pdAskVoid("PXRET00001")');await tick();}
  if(o.lists){
    await E.scan('PXRET00001');await E.R('pdSaveReceipt()');await tick();
    await E.scan('PXLONGCN0123456789ABCDEFGHIJ');await E.R('pdSaveReceipt()');await tick();
    await E.scan('NOSUCHCN123');E.dom.click(E.rcvBtn('Record anyway'));const ta=E.byId('pd-rcv-note');ta.value='A box from a customer with a torn label';E.dom.dispatch(ta,'input');await E.R('pdSaveReceipt()');await tick();
    await E.scan('PXDEL00003');E.dom.click(E.rcvBtn('Yes, the box is here'));await E.R('pdSaveReceipt()');await tick();
    E.R('pdSetRcvFilter("received")');E.R('pdAskVoid("PXRET00001")');await tick();
  }
  E.dom.walk(E.dom.main,n=>{
    if(n.tagName==='INPUT'){if(n.value)n.setAttribute('value',n.value);}
    if(n.tagName==='TEXTAREA'&&n.value)n.textContent=n.value;
    if(n.tagName==='SELECT'&&n.value)n.children.forEach(c=>{if(c.getAttribute('value')===n.value)c.setAttribute('selected','');else c.removeAttribute('selected');});
    if(n.tagName==='BUTTON'&&n.disabled)n.setAttribute('disabled','');
  });
  const html=domkit.toHtml(E.dom.main);
  const need=o.form?['Receive back','torn hem','choose good or damaged','Rust']:o.mismatch?['does not show this parcel as returned','Yes, the box is here']:o.already?['Already received','Void receipt','pd-voidbox']:o.lists?['Not on PostEx','PostEx not returned','PXLONGCN0123456789ABCDEFGHIJ','pd-voidbox','Void…']:o.fail?['Receipt records could not be read','project_denim_returns','Retry']:['Not received yet','pd-scan','Find','Receive'];
  need.forEach(x=>{if(html.indexOf(x)<0)throw new Error('the returns fragment does not contain "'+x+'", so it would measure the wrong page');});
  return{html};
}
// Warehouse returns (Dec 2026): the Returns section of Umair's fulfilment page. The REAL js/warehouse-returns.js over the Project Denim in-memory Firestore: the scan box,
// tiles and the awaiting list (denim chips, a long hostile city), the ordinary fast-path card, the success and "already received" banners, the denim per-line form (a mixed
// parcel, a partial damaged line, a long note), the PostEx-not-returned warning, the Received list (chips, a void box open) and the named alerts (receipts unreadable, index missing).
async function _wrtFragment(o){
  o=o||{};
  const t=require('./warehouse-returns.test.js'),domkit=require('./ph-dom'),CN=t._CN;
  const tick=async n=>{for(let i=0;i<(n||12);i++)await new Promise(r=>setTimeout(r,0));};
  const St=t._fixture();
  St['postex_orders/'+CN.CN_HOST].cityName='A very long city name that must wrap inside its cell without pushing the Receive button out of the row <b>x</b>';
  const E=t._mkEnv({store:St,fail:o.fail||{},autoDefault:!!o.fast});
  if(o.noindex){const real=E.a.ctx.getDocs;E.a.ctx.getDocs=async q=>{if((q.q||[]).some(f=>f.orderBy)&&q.path==='postex_orders'){const e=new Error('The query requires an index.');e.code='failed-precondition';throw e;}return real(q);};}
  await E.mount();
  if(o.ready){await E.scan(CN.CN_ORD);}
  if(o.saved){await E.scan(CN.CN_ORD);await E.R('wrtSave()');await tick();}
  if(o.already){await E.scan(CN.CN_ORD);await E.R('wrtSave()');await tick();await E.scan(CN.CN_ORD);}
  if(o.denim){await E.scan(CN.CN_MIX);const q=E.id('wrt-q-1');q.value='1';E.dom.dispatch(q,'change');await tick();const c=E.id('wrt-c-1');c.value='damaged';E.dom.dispatch(c,'change');await tick();
    const ta=E.id('wrt-note');ta.value='One pair has a torn hem and the box was wet on arrival - photographed and kept aside for Babar to inspect before any decision is taken.';E.dom.dispatch(ta,'input');E.R('_wrt.rs.msg="Rust 30: some came back, so choose good or damaged."');E.R('_wrtPaint()');await tick();}
  if(o.mismatch){await E.scan(CN.CN_DELIV);}
  if(o.fast){ // auto-receive on (the default): two boxes received, then a card that needs a decision, with the running list under the scan box
    await E.scan(CN.CN_ORD);await E.scan(CN.CN_6DIG);
    if(o.fast==='saved'){/* the banner with the items stays on screen */}
    if(o.fast==='mismatch'){await E.scan(CN.CN_DELIV);}
    if(o.fast==='denim'){await E.scan(CN.CN_MIX);}
    if(o.fast==='choose'){await E.scan('6020');}
    await tick();
  }
  if(o.recv){
    await E.scan(CN.CN_ORD);await E.R('wrtSave()');await tick();
    await E.scan(CN.CN_DEN);await E.R('wrtSave()');await tick();
    await E.scan('99999999999999');E.dom.click(E.btn('Record anyway'));await tick();const ta=E.id('wrt-note');ta.value='A box from a customer with a torn label';E.dom.dispatch(ta,'input');await E.R('wrtSave()');await tick();
    await E.scan(CN.CN_DELIV);E.dom.click(E.btn('Yes, the box is here'));await tick();await E.R('wrtSave()');await tick();
    await E.scan(CN.CN_NOSHOP);await E.R('wrtSave()');await tick();await E.R('wrtVoid("'+CN.CN_NOSHOP+'","entered by mistake, the box was another customer\'s")');await tick();
    E.R('_wrt.tab="recv"');E.R('_wrt.rf="all"');E.R('_wrt.voidFor="'+CN.CN_ORD+'"');E.R('_wrtPaint()');await tick();
  }
  if(o.recv||o.fail&&o.fail.courier_returns&&o.tabRecv){E.R('_wrt.tab="recv"');E.R('_wrtPaint()');await tick();}
  E.dom.walk(E.dom.main,n=>{
    if(n.tagName==='INPUT'){if(n.value)n.setAttribute('value',n.value);if(n.checked)n.setAttribute('checked','');}
    if(n.tagName==='TEXTAREA'&&n.value)n.textContent=n.value;
    if(n.tagName==='SELECT'&&n.value)n.children.forEach(c=>{if(c.getAttribute('value')===n.value)c.setAttribute('selected','');else c.removeAttribute('selected');});
    if(n.tagName==='BUTTON'&&n.disabled)n.setAttribute('disabled','');
  });
  const html=domkit.toHtml(E.dom.main);
  const need=o.fast==='saved'?['Received '+CN.CN_6DIG,'In the parcel','GST073-S','Just received',CN.CN_ORD]:o.fast==='mismatch'?['does not show this parcel as returned','Yes, the box is here','In the parcel','Just received']:o.fast==='denim'?['Return with Project Denim (Babar) units','In the parcel','Only the items PostEx lists','Just received']:o.fast==='choose'?['More than one parcel has this order number','This one','Just received']:o.ready?['Return from the courier','Receive (Enter)','Damaged, or a note']:o.saved?['Received '+CN.CN_ORD,'Scan the next box']:o.already?['Already received','Void this receipt']:o.denim?['Return with Project Denim (Babar) units','torn hem','choose good or damaged','Only the Babar lines']:o.mismatch?['does not show this parcel as returned','Yes, the box is here']:o.recv?['wrt-voidbox','Not on PostEx','PostEx not returned','Denim (Babar)','Voided']:o.fail?['courier_returns','Retry']:o.noindex?['not published yet','Load all returned parcels']:['Awaiting','wrt-scan','Receive','Denim (Babar)','Booked'];
  need.forEach(x=>{if(html.indexOf(x)<0)throw new Error('the warehouse returns fragment does not contain "'+x+'", so it would measure the wrong page');});
  return o.widths?{html,widths:o.widths}:{html};
}

// QC Department phase 2 (js/qc-dept.js): the REAL page over the real core / loaders and an in-memory Firestore, serialised for the probe.
async function _qcdFragment(o){
  o=o||{};
  const vm=require('vm'),domkit=require('./ph-dom'),fx=require('./qc-dept-fixture');
  const F=fx.fixture();
  // a long name and a hostile one, so wrapping and escaping are measured on real rows
  F.pos.find(p=>p.id==='PO-367').name='A very long article name that has to wrap onto several lines instead of clipping or pushing the page sideways at any width at all';
  F.pos.find(p=>p.id==='PO-368').name='<img src=x onerror=alert(1)> Sand Linen Shirt';
  const st=fx.makeStore(F);
  const U={faizan:{uid:'u-f',u:'faizan',name:'Faizan',role:'packing'},haris:{uid:'u-h',u:'haris',name:'Haris',role:'worker'},afnan:{uid:'u-a',u:'afnan',name:'Afnan',role:'owner'}}[o.user||'faizan'];
  const app=loadApp({files:['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-i18n.js'],currentPage:'qc-dept',session:U,globals:Object.assign({},st.api,{
    localStorage:{getItem:()=>null,setItem(){},removeItem(){}},history:{replaceState(){}},auth:{currentUser:{getIdToken:async()=>{}}},
    USER_DEFS:[{u:'faizan',name:'Faizan'},{u:'afnan',name:'Afnan'}],showToast(){}})});
  const dom=domkit.install(app.ctx);
  const RealDate=Date;
  app.ctx.Date=class extends RealDate{constructor(...x){if(x.length===0)super(fx.NOW);else super(...x);}static now(){return fx.NOW;}};
  app.ctx.console={warn(){},log(){},error(){}};
  if(typeof app.ctx.phI18nSetLang==='function')app.ctx.phI18nSetLang('en');
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js/ph-mod-afloat.js'),'utf8'),app.ctx,{filename:'ph-mod-afloat.js'});
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js/qc-dept.js'),'utf8'),app.ctx,{filename:'qc-dept.js'});
  if(o.live)vm.runInContext(fs.readFileSync(path.join(ROOT,'js/qc-live.js'),'utf8'),app.ctx,{filename:'qc-live.js'});
  if(o.failLots){const g=app.ctx.getDocs;app.ctx.getDocs=async q=>{if(q.path==='po_qc_lots')throw Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'});return g(q);};}
  app.run('session='+JSON.stringify(U));
  if(o.bundleSearch)app.run("_phqcBundles['PO-368']={state:'ok',rows:[{bundleNumber:401},{bundleNumber:4020}],err:null,p:Promise.resolve()}");
  app.ctx.qcdRenderPage(app.ctx.document.getElementById('main-content'));
  if(o.tab)app.run('qcdSetTab('+JSON.stringify(o.tab)+')');
  if(o.live){   // QC M1: the indicator, its banner and the conflict line in each state (the listeners themselves are tests/qc-m1.test.js's)
    app.ctx.navigator={onLine:o.live!=='offline'};
    const lv=JSON.stringify(o.live);
    app.run('(function(){var s={server:'+lv+'!=="connecting",first:true,err:null,refused:'+lv+'==="refused"};_qcl.on=true;_qcl.everLive=true;_qcl.lastServerAt='+fx.NOW+';_qcl.subs={a:s,b:s};_qcl.parked='+(o.live==='parked'?'true':'false')+';})()');
    if(o.live==='conflict')app.run('qclConflict("Only 15 pcs of size S are waiting for QC now (you entered 30). Last entry: Haris at 04:00. Your numbers are kept: change them and save again.")');
    app.run('qclPaintStatus()');
  }
  const t0=Date.now();
  while(Date.now()-t0<2500){if(dom.byClass(dom.main,'qcd-row').length||(o.failLots&&/po_qc_lots/.test(domkit.toHtml(dom.main))))break;await new Promise(r=>setTimeout(r,10));}
  await new Promise(r=>setTimeout(r,60));
  if(o.bundleSearch){const inp=app.ctx.document.getElementById('qcd-search');inp.value='401';dom.dispatch(inp,'input');await new Promise(r=>setTimeout(r,250));}
  const html=domkit.toHtml(dom.main);
  if(o.live&&o.liveNeed)o.liveNeed.forEach(x=>{if(html.indexOf(x)<0)throw new Error('the QC live fragment does not contain "'+x+'"');});
  const need=o.bundleSearch?['Bundle #401','Sand Linen Shirt']:o.failLots?['po_qc_lots','Retry','unread']:o.user==='haris'?['Disposition','Ready to Barcode','PO-366','Within tolerance']:['Ready to close','Receiving','To receive','Closed last 7 days','Start receiving','Within tolerance: 69 of 70','Not started: under 40, exact match','Short by'].filter(x=>x!=='Short by');
  need.forEach(x=>{if(html.indexOf(x)<0)throw new Error('the QC Department fragment does not contain "'+x+'", so it would measure the wrong page');});
  return{html:html};
}

// QC Department phase 3: the receiving screen (#qc/PO-nnn), the Receive sheet and the three close dialogs. The REAL screen and the real
// phQc* core over the QC fixture; the bundles are served by a wrapper on getDocs. Each dialog is its own fragment (a dialog is a
// fixed overlay: two at once would cover each other and the probe would report the lower one as covered).
async function _qcdcFragment(o){
  o=o||{};
  const vm=require('vm'),domkit=require('./ph-dom');
  const T0=Date.UTC(2026,11,10,8,0,0);
  const hostile='<img src=x onerror=alert(1)> A very long article name that has to wrap instead of clipping or pushing the page sideways at any width';
  const pos=[{id:'PO-100',packingReceipts:[],stockTransfers:[],qcDispositions:[]},{id:'PO-101',packingReceipts:[{id:'a',size:'S',qty:20,ts:new Date(T0).toISOString()}],stockTransfers:[],qcDispositions:[]}];
  const acts=[{action:'Packing receipt',detail:'PO-100 — S×20, M×10, L×5 received by '+hostile,ts:T0,user:hostile},{action:'QC disposition',detail:'PO-100 2XL — passed×12, rafu×3 by Haris',ts:T0+60000,user:'Haris'},
    {action:'Packing receipt',detail:'PO-101 — S×20 received by Faizan',ts:T0,user:'Faizan'},{action:'Packing receipt',detail:'garbled text',ts:T0,user:'Faizan'}];
  const U={uid:'u-a',u:'afnan',name:'Afnan',role:'owner'};
  const G={db:{},collection:(d,n)=>({path:n}),query:(c,...cl)=>({path:c.path,cl}),orderBy:()=>({}),limit:()=>({}),
    getDocs:async q=>{if(o.fail&&q.path==='activity')throw new Error('Missing or insufficient permissions.');return{metadata:{fromCache:false},docs:(q.path==='activity'?acts:[]).map((r,i)=>({id:'d'+i,data:()=>r}))};},
    allPOs:pos,showToast(){},localStorage:{getItem:()=>null,setItem(){},removeItem(){}}};
  const app=loadApp({files:[],session:U,globals:G});
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js/qc-datacheck.js'),'utf8'),app.ctx,{filename:'qc-datacheck.js'});
  const dom=domkit.install(app.ctx);
  app.run('session='+JSON.stringify(U));
  const st=await app.ctx.qcdcLoad();
  app.ctx.qcdcPaintInto(app.ctx.document.getElementById('main-content'),st);
  const html=domkit.toHtml(dom.main);
  const need=o.fail?['Could not check','Retry','nothing was compared']:['Looks fine','Suspected lost','Could not check','Why flagged','Export to Excel','PO-100','rows could not be checked'];
  need.forEach(x=>{if(html.indexOf(x)<0)throw new Error('the QC data check fragment lacks "'+x+'", so it would measure the wrong page');});
  return{html:html};
}
async function _qcdRcvFragment(o){
  o=o||{};
  const vm=require('vm'),domkit=require('./ph-dom'),fx=require('./qc-dept-fixture');
  const F=fx.fixture();
  const poId=o.po||'PO-366';
  if(o.hostile)F.pos.find(p=>p.id===poId).name='<img src=x onerror=alert(1)> A very long article name that must wrap instead of clipping or pushing the page sideways';
  if(o.under40){F.lots.push(fx.lot('PO-372',{S:10,M:10,L:9}));}
  if(o.over){F.lots.push(fx.lot('PO-367',{S:40},{bundles:[{id:'401',size:'S',qty:40}]}));}   // 124 of 120: over by 4 (limit 2); bundle #401 over by 10, size S over by 30
  const st=fx.makeStore(F);
  const bundles={'PO-366':[[329,'S',20],[330,'M',30],[331,'L',20]],'PO-367':[[401,'S',30],[402,'M',50],[403,'L',40]],'PO-372':[[501,'S',10],[502,'M',10],[503,'L',10]]}[poId];
  const rows=bundles.map(b=>({fbKey:'B'+b[0],bundleNumber:b[0],poId:poId,size:b[1],units:b[2]}));
  const U={faizan:{uid:'u-f',u:'faizan',name:'Faizan',role:'packing'},haris:{uid:'u-h',u:'haris',name:'Haris',role:'worker'},afnan:{uid:'u-a',u:'afnan',name:'Afnan',role:'owner'},mustafa:{uid:'u-m',u:'mustafa',name:'Mustafa',role:'manager'}}[o.user||'faizan'];
  const api=Object.assign({},st.api);
  const g0=api.getDocs;
  api.getDocs=async q=>q.path==='bundles'?{docs:rows.map(r=>({id:r.fbKey,data:()=>JSON.parse(JSON.stringify(r))})),metadata:{fromCache:false}}:g0(q);
  const app=loadApp({files:['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-qc-write.js','js/ph-i18n.js'],currentPage:'qc-dept',session:U,globals:Object.assign({},api,{
    localStorage:{getItem:()=>null,setItem(){},removeItem(){}},history:{replaceState(){}},location:{hash:'#qc/'+poId,pathname:'/',search:''},auth:{currentUser:{getIdToken:async()=>{}}},
    USER_DEFS:[{u:'faizan',name:'Faizan'},{u:'afnan',name:'Afnan'}],showToast(){}})});
  const dom=domkit.install(app.ctx);
  const RealDate=Date;
  app.ctx.Date=class extends RealDate{constructor(...x){if(x.length===0)super(fx.NOW);else super(...x);}static now(){return fx.NOW;}};
  app.ctx.console={warn(){},log(){},error(){}};
  if(typeof app.ctx.phI18nSetLang==='function')app.ctx.phI18nSetLang('en');
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js/ph-mod-afloat.js'),'utf8'),app.ctx,{filename:'ph-mod-afloat.js'});
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js/qc-dept.js'),'utf8'),app.ctx,{filename:'qc-dept.js'});
  app.run('session='+JSON.stringify(U));
  app.ctx.qcdRenderPage(app.ctx.document.getElementById('main-content'));
  const t0=Date.now();
  while(Date.now()-t0<2500){if(dom.byClass(dom.main,'qcd-rcv').length)break;await new Promise(r=>setTimeout(r,10));}
  await new Promise(r=>setTimeout(r,60));
  if(o.sheet){app.run('qcdSheetOpen('+JSON.stringify(o.sheet)+')');if(o.pcs)app.run('_qcdUi.sheet.pcs='+JSON.stringify(o.pcs)+';_qcdRepaintDetail();1');}
  if(o.dlg)app.run('qcdDlgOpen({kind:"close",reason:'+JSON.stringify(o.reason||'')+',cause:"",msg:'+JSON.stringify(o.msg||'')+'})');
  await new Promise(r=>setTimeout(r,40));
  const html=domkit.toHtml(dom.main);
  const need=o.need||['Printed cut data','Running total','Receipts (lots)'];
  need.forEach(x=>{if(html.indexOf(x)<0)throw new Error('the QC receiving fragment does not contain "'+x+'", so it would measure the wrong page');});
  // a dialog and a phone sheet are fixed overlays whose backdrop would cover the page's own controls (a false hit of the probe); the
  // probe measures them in normal flow (same widths and paddings, no backdrop)
  const flat=o.dlg||o.sheet?'<style>.qcd-dlg-back,.qcd-sheetwrap{position:static!important;background:none!important;display:block!important;padding:0!important;inset:auto!important}</style>':'';
  return{html:flat+html};
}

// Gate Pass Phase 6: Parties and Settings (js/gp-parties.js). The REAL renderers over the real gp-core, fake party names (one hostile, one very long).
function _gppFragment(kind){
  const day=n=>new Date(Date.now()+5*3600000-n*86400000).toISOString().slice(0,10);
  const P=(id,dest,ago,o)=>Object.assign({id,dest,date:day(ago),gpType:'garments',gpReason:'process',expectReturn:true,totalUnits:120,ts:Date.now()-ago*86400000,article:'Straight Leg Raw Black 2K27',name:'Abbas',issuer:'Abbas'},o||{});
  const LONG='Al-Mukarram Brothers Embroidery and Finishing Works (Private) Limited, Industrial Estate Phase Two';
  const passes=[P('GP-101','Mill A',40,{expectedBack:day(33)}),P('GP-102','Mill A',12,{totalUnits:75}),P('GP-103','MILL A',60,{expectReturn:false}),P('GP-104','Mill A',20,{gpType:'fabric',fabricQty:48.5,fabricUnit:'kg',expectedBack:day(5)}),
    P('GP-105','Kilo Works',3),P('GP-106',LONG,9),P('GP-107','<img src=x onerror=alert(1)>',2),P('GP-108','Shopper',4,{gpReason:'sale',sale:true,expectReturn:false}),P('GP-109','Lima Traders',15,{totalUnits:60}),P('GP-110','Quiet Mills',90,{expectReturn:false})];
  const parties=[{key:'kilo_works',name:'Kilo Works',aliases:['Kilo'],contact:'A contact person with a long name that must wrap',phone:'0300 0000000',address:'Plot 12, Industrial Area, a very long address line that has to wrap inside its cell on a phone',processTypes:['dyeing','wash'],notes:'Pays on time. Call before sending.',expectedBackDays:14,active:true,createdBy:'abbas',createdAt:1,updatedBy:'abbas',updatedAt:1,rev:1},
    {key:'quiet_mills',name:'Quiet Mills',aliases:[],contact:'',phone:'',address:'',processTypes:[],notes:'',expectedBackDays:null,active:false,createdBy:'abbas',createdAt:1,updatedBy:'abbas',updatedAt:1,rev:1}];
  const who=kind==='settings'||kind==='settings-bad'?{uid:'u1',u:'afnan',name:'Afnan',role:'owner'}:{uid:'u0',u:'abbas',name:'Abbas',role:'worker'};
  const app=loadApp({files:['js/gp-core.js','js/gatepass.js','js/gp-parties.js'],currentPage:'gatepass',session:who,globals:{db:{},allPasses:passes,allReturns:[{id:'RET-1',gpNum:'GP-101',returnedQty:40,date:day(10),unit:'pcs',status:'Incomplete Lot',ts:Date.now()-10*86400000}],allGPEditRequests:[],allFabricIn:[],allFabricInventory:[],allFabricMovements:[],gpActiveTab:'parties',gpPage:1,gpRowIdx:0,_posLoadFailed:[]}});
  app.run('_gpp.parties='+JSON.stringify(parties)+';_gpp.settingsLoaded=true;_gpp.settingsDoc=null;1');
  if(kind==='list')app.run("_gpp.customers=true;_gpp.filter='all';gppPaint();1");
  else if(kind==='error')app.run("_gpp.parties=null;_gpp.partiesErr=_gppReadErr('gp_parties',{code:'permission-denied'});_gpp.settingsLoaded=false;_gpp.settingsErr=_gppReadErr('gp_settings',{code:'permission-denied'});gppPaint();1");
  else if(kind==='party-derived')app.run("_gpp.view='party';_gpp.key='mill_a';gppPaint();1");
  else if(kind==='party-saved')app.run("_gpp.view='party';_gpp.key='kilo_works';gppPaint();1");
  else if(kind==='party-long')app.run("_gpp.view='party';_gpp.key=gpcPartyKey("+JSON.stringify(LONG)+");gppPaint();1");
  else if(kind==='form')app.run("_gpp.view='party';_gpp.key='mill_a';window.gppEdit();_gpp.form.name='';_gpp.form.phone='call me';_gpp.errors={name:'A name is needed.',phone:'Digits, spaces, + ( ) and - only.'};_gpp.msg='Check the highlighted fields.';_gpp.msgErr=true;gppPaint();1");
  else if(kind==='settings'||kind==='settings-bad'){
    app.run("_gpp.settingsDoc={schema:1,rev:3,expectedBackDays:30,units:['pcs','m'],updatedBy:'mustafa',updatedAt:1,log:[{at:Date.now(),by:'mustafa',byName:'Mustafa',reason:'Washing jobs now take longer than a month, so a longer default.',fields:['expectedBackDays','units'],rev:3},{at:Date.now()-86400000*3,by:'afnan',byName:'Afnan',reason:'first change',fields:['pdfOnePageLines'],rev:2}]};_gpp.view='settings';gppPaint();1");
    if(kind==='settings-bad')app.run("_gpp.sform={reason:''};_gpp.errors={units:'Between 1 and 8 short units (up to 10 letters or digits each), no repeats.',reason:'Give a reason of 3 or more characters.'};_gpp.msg='Check the highlighted fields.';_gpp.msgErr=true;gppPaint();1");
  }
  const html=app.el('gp-tab-content').innerHTML;
  const need={list:['Not set up yet','Customer','Inactive','overdue','Mill A'],error:['Could not read gp_parties','Retry','Mill A'],'party-derived':['Set up this party','Still out','All passes','Overdue'],'party-saved':['Edit details','tel:','Expected back','Returns (0)'],
    'party-long':['Still out','Set up this party'],form:['Set up party','A name is needed.','Save party','Active'],settings:['Back to default','Reason for this change','Recent changes','Changed'],'settings-bad':['Back to default','Give a reason of 3 or more characters.']}[kind];
  need.forEach(x=>{if(html.indexOf(x)<0)throw new Error('the gate pass parties fragment ("'+kind+'") does not contain "'+x+'", so it would measure the wrong page');});
  return '<div id="gp-tab-content">'+html+'</div>';
}



// QC M0.7: the B-Stock Cartons tab: the BOX NUMBER in each card header and the Print PDF button, over the real production.js (fake names, one hostile, one very long).
function _bscFragment(){
  const LONG='GBH398 Black Copper Hoodie with a very long article name that has to wrap inside its cell on a phone '.repeat(2);
  const cartons=[{_id:'CTN-012',id:'CTN-012',no:12,status:'open'},{_id:'CTN-011',id:'CTN-011',no:11,status:'transferred',transferredAt:'2026-12-16T10:00:00.000Z',transferBy:'Faizan'},{_id:'CTN-010',id:'CTN-010',no:10,status:'open'}];
  const L=(i,c,po,code,size,qty,by)=>({_id:'i'+i,cartonId:c,poId:po,poName:'Tee',productCode:code,article:code,size,qty,assignedBy:by});
  const items=[L(1,'CTN-012','PO-398','GBH398','L',6,'Faizan'),L(2,'CTN-012','PO-398','GBH398','XL',2,'Haris'),L(3,'CTN-012','PO-401',LONG,'M',10,'Faizan'),L(4,'CTN-011','PO-300','<img src=x onerror=alert(1)>','S',4,'Haris')];
  const app=loadApp({files:['js/gatepass.js','js/production.js'],currentPage:'qc-disposition',session:{uid:'u1',u:'faizan',name:'Faizan',role:'packing'},globals:{db:{},isPacking:()=>true}});
  app.run('allBstockCartons='+JSON.stringify(cartons)+';allBstockItems='+JSON.stringify(items)+';1');
  const html=app.run('_bstockCartonsHTML()');
  ['bsc-boxno','CTN-012','CTN-011','CTN-010','Print PDF (box CTN-012)','Print PDF (box CTN-011)','bstockPrintCarton(\'CTN-010\')','Transferred','Empty carton'].forEach(x=>{if(html.indexOf(x)<0)throw new Error('the b-stock carton fragment does not contain "'+x+'", so it would measure the wrong page');});
  return '<div id="bstock-tab-content">'+html+'</div>';
}

// Gate Pass Stage 7 (js/gp-nav.js): the REAL renderers over the real modules, fake names (one hostile, one very long).
function _gpnFragment(kind){
  const day=n=>new Date(Date.now()+5*3600000-n*86400000).toISOString().slice(0,10);
  const HOSTILE='<img src=x onerror=alert(1)>';
  const LONG='Al-Mukarram Brothers Embroidery and Finishing Works (Private) Limited, Industrial Estate Phase Two';
  const P=(id,dest,ago,o)=>Object.assign({id,dest,date:day(ago),gpType:'garments',gpReason:'process',expectReturn:true,totalUnits:120,ts:Date.now()-ago*86400000,article:'Straight Leg Raw Black 2K27',spec:'32 inch, wash 4',name:'Abbas',issuer:'Abbas',items:[{size:'M',bundles:[40,40,40],bundleCount:3,units:120}]},o||{});
  const passes=[P('GP-101','Mill A',40,{expectedBack:day(33)}),P('GP-102','Mill A',12,{totalUnits:75,items:[{size:'M',bundles:[40,35],bundleCount:2,units:75}]}),P('GP-103','Kilo Works',5,{expectReturn:false}),
    P('GP-104','Kilo Works',9,{gpType:'fabric',gpReason:'return_vendor',fabricQty:40.5,fabricUnit:'kg',rollsCount:2,rollCodes:['R-77','R-78'],ribRollCodes:['RR-1'],fabricType:'Jersey',fabricGsm:180,fabricColor:'Black',items:[],totalUnits:0,notes:'Handle with care',vehicleNo:'LEA 1234'}),
    P('GP-105','Mill A',20,{voided:{at:Date.now(),by:'afnan',byName:'Afnan',reason:'entered twice'}}),P('GP-106',LONG,3,{qtyUnit:'m',totalUnits:60,poId:'PO-118'}),
    P('GP-107',HOSTILE,2,{article:HOSTILE+' with a very long article name that has to wrap inside its card on a phone'}),
    P('GP-108','Lima',15,{gpType:'item',assetItems:[{name:'Sewing machine (a long description of the item that wraps)',qty:1,returnable:true}],items:[],totalUnits:1}),
    P('GP-109','Lima',6,{totalUnits:100}),P('GP-110','Factory',1,{gpType:'fabric',poId:'PO-120',fabrics:[{fabType:'Jersey',qty:20}],gpReason:'',expectReturn:false,cutMaster:'Hassan',items:[]})];
  const returns=[{id:'RET-1',gpNum:'GP-109',returnedQty:40,unit:'pcs',date:day(2),ts:Date.now()-2*86400000,receivedBy:'Abbas',status:'Partial',notes:'first lot'},{id:'RET-2',gpNum:'GP-109',returnedQty:10,unit:'pcs',date:day(1),ts:Date.now()-86400000,receivedBy:'Abbas',status:'Partial',voided:{at:1}}];
  passes.find(p=>p.id==='GP-109').log=[{at:Date.now()-3*86400000,by:'abbas',byName:'Abbas',act:'edit',note:'fixed the spec',changes:[{f:'spec',from:'wash 3',to:'wash 4'}]}];
  passes.find(p=>p.id==='GP-109').weirdStoredField={a:1,b:'x'};
  const who=kind==='detail-uzaib'?{uid:'u2',u:'uzaib',name:'Uzaib',role:'worker'}:{uid:'u0',u:'abbas',name:'Abbas',role:'worker'};
  const app=loadApp({files:['js/gp-core.js','js/gatepass.js','js/gp-parties.js','js/gp-edit.js','js/gp-load.js','js/gp-nav.js'],currentPage:'gatepass',session:who,globals:{db:{},allPasses:passes,allReturns:returns,allGPEditRequests:[],allFabricIn:[],allFabricInventory:[],allFabricMovements:[],gpActiveTab:'out',gpPage:1,gpRowIdx:0,_posLoadFailed:[]}});
  const flat=h=>h.replace(/<div class="gpn-drawer"/,'<div class="gpn-drawer" style="position:static;width:auto;max-height:none;box-shadow:none;border:1px solid var(--border);border-radius:12px"');
  let html='';
  if(kind==='page'){
    html='<div id="main-content-frag">'+app.run('gpnPage()')+'</div>';
    app.run("document.getElementById('gp-tab-content')");
  }
  if(kind==='out'||kind==='page'){
    app.run("window.switchGPTab('out')");
    const host=app.el('gp-pane-other').innerHTML||app.el('gp-tab-content').innerHTML;
    html=(kind==='page'?html:'')+'<div id="gp-tab-content">'+host+'</div>';
    ['Overdue 33 d','Record return','still to come back','Mill A'].forEach(x=>{if(html.indexOf(x)<0)throw new Error('the gate pass nav fragment ("'+kind+'") lacks "'+x+'"');});
  }else if(kind==='find'){
    html='<div class="gpn-find"><div class="gpn-find-box"><input value="mill"></div><div class="gpn-find-res" style="position:static;display:block">'+app.run('gpnFindHtml("mill")')+app.run('gpnFindHtml("GP-103")')+app.run('gpnFindHtml("zzzzz")')+'</div></div>';
    ['Party','One way','Open it to turn tracking on','Nothing found'].forEach(x=>{if(html.indexOf(x)<0)throw new Error('the gate pass nav fragment ("find") lacks "'+x+'"');});
  }else if(kind==='detail'||kind==='detail-uzaib'){
    const one=id=>{const p=passes.find(x=>x.id===id);return '<div class="gpn-drawer" style="position:static"><div class="gpn-d-head"><div class="gpn-d-headtxt"><div class="gpn-d-title">'+p.id+'</div><div class="gpn-d-sub">'+(p.article||'').replace(/</g,'&lt;')+'</div></div><button type="button" class="gpn-iconbtn" aria-label="Close details" title="Close details">'+app.run('gpnIcon("close",20)')+'</button></div><div class="gpn-d-body">'+app.run('gpnDetailBodyHtml(allPasses.find(p=>p.id==='+JSON.stringify(id)+'))')+'</div><div class="gpn-d-foot">'+app.run('gpnDetailFootHtml(allPasses.find(p=>p.id==='+JSON.stringify(id)+'))')+'</div></div>';};
    html=flat(['GP-109','GP-104','GP-108','GP-105','GP-106','GP-107'].map(one).join('<div style="height:14px"></div>')).replace(/<div class="gpn-drawer" style="position:static"/g,'<div class="gpn-drawer" style="position:static;width:auto;max-height:none;box-shadow:none;border:1px solid var(--border);border-radius:12px"');
    ['Other recorded fields','weirdStoredField','Returns','History','Print PDF','Removed (void)','R-77, R-78','Sewing machine','first lot'].forEach(x=>{if(html.indexOf(x)<0)throw new Error('the gate pass nav fragment ("'+kind+'") lacks "'+x+'"');});
  }else if(kind==='form'){
    app.run("window.switchGPTab('outward')");
    const f=app.run('renderOutward()');
    html='<div id="gp-tab-content"><div class="gpn-done"><div class="gpn-done-head">'+app.run('gpnIcon("check",20)')+'<span>GP-111 issued</span></div><div class="gpn-done-btns">'+app.run("_gpnBtn('copy','Add another article for FebKnit','',{cls:'gpn-primary'})")+app.run("_gpnBtn('list','View GP-111','')")+app.run("_gpnBtn('printer','Print','')")+app.run("_gpnBtn('check','Done','')")+'</div></div>'+f+'</div>';
    html=html.replace('<div id="gpn-party-hint" class="gpn-party-hint" aria-live="polite"></div>','<div id="gpn-party-hint" class="gpn-party-hint">'+app.run('gpnPartyHint("Mill A").html')+'</div><div id="gpn-party-hint2" class="gpn-party-hint">'+app.run('gpnPartyHint("gb023").html')+'</div>');
    ['Add another article','Transport and notes','id="gp-qty-unit"','gpn-submitbar','Recent parties'].forEach(x=>{if(html.indexOf(x)<0)throw new Error('the gate pass nav fragment ("form") lacks "'+x+'"');});
    html=html.replace('<div class="gpn-submitbar">','<div class="gpn-submitbar" style="position:static">');   // sticky is measured by smoke-app-phone; here it would cover the chips scrolled under it (the documented false hit)
    html=html.replace('<details class="gpn-more-details" id="gpn-transport">','<details class="gpn-more-details" id="gpn-transport" open>');
  }else if(kind==='registry'){
    app.run("_gpRegType='fabric';_gpRegIssuer='Abbas';_gpRegFrom='"+day(60)+"';_gpRegQ='mill'");
    app.run("_gpRegType='all'");
    const rows=app.run('_gpRegFiltered().slice(0,5).map(_gpPassRowHtml).join("")');
    app.run("_gpRegType='fabric'");
    html='<div id="gp-tab-content">'+app.run('renderGPRegistry()').replace('<div id="gp-reg-chips"></div>','<div id="gp-reg-chips">'+app.run('gpnRegChipsHtml()')+'</div>').replace('<div id="gp-reg-body"></div>','<div id="gp-reg-body">'+rows+'</div>')+'</div>';
    ['gpn-removable','Remove filter'].forEach(x=>{if(html.indexOf(x)<0)throw new Error('the gate pass nav fragment ("registry") lacks "'+x+'"');});
  }
  return html;
}
const FRAGMENTS={
  'qc department — Live POs as Faizan: every group, tabs, a long and a hostile name':()=>_qcdFragment({user:'faizan'}),
  'qc department — Live POs as Haris (equal rights since M2: all five tabs)':()=>_qcdFragment({user:'haris',tab:'live'}),
  'qc department — a PO found by its own cut bundle number shows the matched bundle':()=>_qcdFragment({user:'faizan',bundleSearch:true}),
  'qc department — M1 live indicator: Live':()=>_qcdFragment({user:'faizan',live:'live',liveNeed:['Live']}),
  'qc department — M1 live indicator: Offline with its banner':()=>_qcdFragment({user:'faizan',live:'offline',liveNeed:['Offline - numbers as of','saving needs a connection']}),
  'qc department — M1 live indicator: refused':()=>_qcdFragment({user:'afnan',live:'refused',liveNeed:['Not live - this account is refused','Live updates are off']}),
  'qc department — M1 live indicator: updates waiting, and a conflict line with the live figures':()=>_qcdFragment({user:'haris',tab:'live',live:'conflict',liveNeed:['Live','Only 15 pcs of size S','Dismiss']}),
  'qc department — a failed read is named, received is never shown as 0':()=>_qcdFragment({user:'afnan',failLots:true}),
  'qc department — receiving screen as Faizan: cut data, bundle table, running total, lots (a long hostile name)':()=>_qcdRcvFragment({user:'faizan',hostile:true,need:['Printed cut data','#329','Within tolerance: can close as Ready','Close PO as Ready','Void']}),
  'qc department — receiving screen as Haris (equal rights since M2: can receive and close)':()=>_qcdRcvFragment({user:'haris',need:['Close PO as Ready','Running total']}),
  'qc department — the Receive sheet (desktop inline, phone bottom sheet)':()=>_qcdRcvFragment({user:'faizan',sheet:'330',need:['Receive pieces','Save receipt','Pieces received']}),
  'qc data check — panel: tiles, suspected losses with a long hostile name, could-not-check list':()=>_qcdcFragment({}),
  'qc data check — a failed read is named and says nothing was compared':()=>_qcdcFragment({fail:true}),
  'qc department — close dialog A: ready within tolerance':()=>_qcdRcvFragment({user:'faizan',dlg:true,need:['Close PO-366 as Ready','Tolerance (rounded to nearest, half up)','Close as Ready']}),
  'qc department — close dialog B: short, owner or Mustafa with a reason':()=>_qcdRcvFragment({user:'mustafa',po:'PO-367',dlg:true,msg:'Enter a reason of at least 5 characters.',need:['Reason (required)','Close short','Only owners (Afnan, Ammar) and Mustafa can close short']}),
  'qc department — close dialog B as Faizan: disabled, ask an owner or Mustafa':()=>_qcdRcvFragment({user:'faizan',po:'PO-367',dlg:true,need:['Close short: ask an owner or Mustafa']}),
  'qc department — over-received PO (124 of 120): Over by chips on the total, the size and the bundle row, owner closes':()=>_qcdRcvFragment({user:'mustafa',po:'PO-367',over:true,need:['Over by 4 pcs, beyond the tolerance (limit 2)','Over by 10 pcs','Close PO over','Size S: over by 30 pcs']}),
  'qc department — Receive sheet warning: Over by on the bundle, the size and the PO total':()=>_qcdRcvFragment({user:'faizan',po:'PO-367',over:true,sheet:'401',pcs:'5',need:['Over by 15 pcs on bundle #401','on the PO total','This is a warning: the receipt can still be saved.']}),
  'qc department — close dialog: over beyond the tolerance, owner or Mustafa with a reason':()=>_qcdRcvFragment({user:'mustafa',po:'PO-367',over:true,dlg:true,need:['Close PO-367 over','Over by','Only owners (Afnan, Ammar) and Mustafa can close a PO that is over beyond the tolerance.','Close over']}),
  'qc department — close dialog: over as Faizan is disabled, ask an owner or Mustafa':()=>_qcdRcvFragment({user:'faizan',po:'PO-367',over:true,dlg:true,need:['Close over: ask an owner or Mustafa']}),
  'qc department — close dialog C: under 40 units, exact match needed':()=>_qcdRcvFragment({user:'faizan',po:'PO-372',under40:true,dlg:true,need:['under 40 units: exact match','Close as Ready (not allowed)']}),
  'gate pass parties — the directory (derived, saved, inactive, customer, overdue, a hostile and a very long name)':()=>_gppFragment('list'),
  'gate pass parties — a failed read is named (and the derived list stays)':()=>_gppFragment('error'),
  'gate pass parties — a party with no saved record (set up offered)':()=>_gppFragment('party-derived'),
  'gate pass parties — a saved party (details, tel link, returns)':()=>_gppFragment('party-saved'),
  'gate pass parties — a very long party name':()=>_gppFragment('party-long'),
  'gate pass parties — the edit form with errors':()=>_gppFragment('form'),
  'gate pass settings — the page with a log and a changed value':()=>_gppFragment('settings'),
  'gate pass settings — a refused save (errors shown)':()=>_gppFragment('settings-bad'),
  // Gate Pass Stage 7 (js/gp-nav.js): the page shell, Out now, the find results, the pass detail per type, the New pass form, the filter chips.
  'gate pass nav — the page head, find box, tabs with counts and Out now (overdue, partial, hostile and very long names)':()=>_gpnFragment('page'),
  'gate pass nav — find results (party, not tracked, nothing found)':()=>_gpnFragment('find'),
  'gate pass nav — the pass detail (garments with returns and log, fabric, item, void, long party, hostile) as Abbas':()=>_gpnFragment('detail'),
  'gate pass nav — the pass detail as Uzaib (request buttons only)':()=>_gpnFragment('detail-uzaib'),
  'gate pass nav — the New pass form (done panel, party hints, unit, transport open, sticky submit)':()=>_gpnFragment('form'),
  'gate pass nav — All passes with removable filter chips':()=>_gpnFragment('registry'),
  // Courier Performance > Settings (js/fulfillment.js): both lists with an active, an archived, a brand-new and a long-named row, and the
  // inline "Delete this row?" strip armed on one. The REAL _renderFulfillSettings over the real working-copy handlers.
  'courier performance — the Settings tab (rows, archived, delete confirm, preview)':()=>{
    const app=loadApp({files:['js/fulfillment.js'],currentPage:'fulfillment',session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'},globals:{db:{},localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    app.run("session={uid:'u1',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'}");
    app.run(`_fulfillSettings={loaded:true,doc:{v:1,rev:2,aliases:{brand:{},courier:{}},
      dispatched:[{id:'d1',brand:'GROOVY',courier:'POST-EX',active:true},{id:'d2',brand:'Groovy/Against/Culture Pakistan',courier:'LEOPARDS COURI',active:true},{id:'d3',brand:'Cultured Legacy',courier:'BLUE-EX',active:false}],
      returns:[{id:'r1',brand:'AGAINST',courier:'TCS',active:true},{id:'r2',brand:'GROOVY',courier:'TRAX',active:true}]}};_fulfillTab='settings';1`);
    app.run("_fulfillSetStart();window.fulfillSetAdd('dispatched','d1');window.fulfillSetDelete('returns','r2');1");
    app.run("_fulfillSetNotice=[{kind:'courier',from:'POST-EX',to:'PX',why:'used'}];_fulfillSetResetAsk=true;1");
    const html=app.run('_renderFulfillSettings()');
    ['Some renames were not merged','Discard unsaved changes?','Delete this row? Saved days keep it.','Archived','New','Record Day preview','Unsaved changes','+ Add row','Restore'].forEach(x=>{if(html.indexOf(x)<0)throw new Error('the settings fragment does not contain "'+x+'", so it would measure the wrong page');});
    return Promise.resolve('<div id="fulfill-body">'+html+'</div>');
  },
  'b-stock cartons — the box number in each card header and the Print PDF button (open, transferred, empty, hostile and very long names)':()=>_bscFragment(),
  'warehouse returns — awaiting list, scan box and tiles':()=>_wrtFragment({}),
  'warehouse returns — an ordinary parcel ready on the fast path':()=>_wrtFragment({ready:true}),
  'warehouse returns — received banner (scan the next box)':()=>_wrtFragment({saved:true}),
  'warehouse returns — already received (void offered)':()=>_wrtFragment({already:true}),
  'warehouse returns — a denim parcel (mixed order, partial damaged line, long note)':()=>_wrtFragment({denim:true}),
  'warehouse returns — PostEx does not show it as returned (warning and confirm)':()=>_wrtFragment({mismatch:true}),
  'warehouse returns — the Received list (chips, a void box open)':()=>_wrtFragment({recv:true}),
  'warehouse returns — fast scan: the received card with its items and the Just received list':()=>_wrtFragment({fast:'saved',widths:[1366,1024,420]}),
  'warehouse returns — fast scan: PostEx-not-returned warning, confirm button reachable, items and the list':()=>_wrtFragment({fast:'mismatch',widths:[1366,1024,420]}),
  'warehouse returns — fast scan: a denim card (items of this CN only) with the list under the scan box':()=>_wrtFragment({fast:'denim',widths:[1366,1024,420]}),
  'warehouse returns — fast scan: an order with two parcels to pick from':()=>_wrtFragment({fast:'choose',widths:[1366,1024,420]}),
  'warehouse returns — receipts unreadable (named alert)':()=>_wrtFragment({fail:{courier_returns:true}}),
  'warehouse returns — the index is not published (explicit big read)':()=>_wrtFragment({noindex:true}),
  'project denim — registry cards, seven sizes, an oversold cell, a missing product':()=>_pdFragment({}),
  'project denim — import panel (matched, possible, in project)':()=>_pdFragment({imp:true}),
  'project denim — registry unreadable (alert)':()=>_pdFragment({fail:{project_denim_products:true,shopify_inventory_snapshots:true}}),
  'project denim — parcels: tiles, filters, rows, a mixed parcel':()=>_pdParcelFragment({}),
  'project denim — parcels: a row opened (detail, items, whole-parcel COD)':()=>_pdParcelFragment({open:true}),
  'project denim — parcels: a collection unreadable (alert)':()=>_pdParcelFragment({fail:{postex_orders:true}}),
  'project denim — returns: scan box, tiles and the Not received yet list':()=>_pdReturnsFragment({}),
  'project denim — returns: the receive form (mixed parcel, partial line, long note)':()=>_pdReturnsFragment({form:true}),
  'project denim — returns: a PostEx-not-returned parcel (warning and confirm)':()=>_pdReturnsFragment({mismatch:true}),
  'project denim — returns: already received (void box open)':()=>_pdReturnsFragment({already:true}),
  'project denim — returns: the Received list (flagged, unmatched, long CN, void box)':()=>_pdReturnsFragment({lists:true}),
  'project denim — returns: receipts unreadable (alert)':()=>_pdReturnsFragment({fail:{project_denim_returns:true}}),
  'project denim — payments: state tiles and the By CPR list':()=>_pdPaymentsFragment({}),
  'project denim — payments: a CPR group open (dates differ, a return, a long number)':()=>_pdPaymentsFragment({open:true}),
  'project denim — payments: By parcel rows (chips, flags, whole-parcel net)':()=>_pdPaymentsFragment({parcel:true}),
  'project denim — payments: courier records unreadable (alert)':()=>_pdPaymentsFragment({fail:{postex_orders:true}}),
  'project denim — statement: settings card, tiles, reconciliation, per-article and unit rows':()=>_pdStatementFragment({}),
  'project denim — statement: excluded lines and needs attention open':()=>_pdStatementFragment({excl:true}),
  'project denim — statement: a month with no sales':()=>_pdStatementFragment({nov:true}),
  'project denim — statement: saved settings unreadable (alert, defaults in use)':()=>_pdStatementFragment({fail:{project_denim_settings:true}}),
  // Master Accounts (MASTER_ACCOUNTS_PLAN.md §16.4): Today, Money and a
  // holder, the Ledger with the review queue, a party page, and the Record
  // picker with a form. The rail is NOT opened here: up to 1440px it is a
  // fixed slide-over that would sit on the page's own controls (the
  // documented false hit); its own fragment runs at 1900 only.
  'master accounts — Today':()=>{
    const app=_maFixture();
    return Promise.resolve(app.run("_maPageHTML('ma-overview')"));
  },
  // QA F25: a book with NO opening balance — every other fragment opens on
  // the fixture's, so this is the one that renders an empty book. Needs
  // attention leads with "No opening balance yet" and its Record it button,
  // over the watch that no backup has run.
  'master accounts — Today on an empty book':()=>{
    const app=loadApp({files:['js/ma-core.js','js/master-accounts.js'],currentPage:'ma-overview',
      session:{uid:'u-afnan',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'},globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    app.run("_maMirror={ok:true,cash:0,why:'',at:Date.now()};maLoaded=true;_maLoadErrs=[];_maInvalidate();_maTouch();1");
    return Promise.resolve(app.run("_maPageHTML('ma-overview')"));
  },
  // M2 — Money in ▸ Couriers: four sections with their summary lines, the
  // transit block, the tick table (a flagged, a late and a from-before-the-
  // books receipt), the recent collections (a difference, no receipt, a
  // waiting one, a void) and Run now. The same page again with a filter on
  // and with the collections unreadable (the incomplete banner).
  'master accounts — Money in, Couriers':()=>{
    const app=_maCourierFixture();
    app.run("window.maCourierTick('postex','postex-CPR-2026-00452',true)");
    const a=app.run("_maPageHTML('ma-in')");
    app.run("_maCourierFilter='noreceipt'");
    const b=app.run("_maPageHTML('ma-in')");
    app.run("_maCourierFilter='';_maLoadErrs=[{key:'collection',col:'ma_collection',core:false,message:'Missing or insufficient permissions.',code:'permission-denied'},{key:'runs',col:'ma_runs',core:false,message:'Missing or insufficient permissions.',code:'permission-denied'}];_maInvalidate()");
    const c=app.run("_maPageHTML('ma-in')");
    return Promise.resolve(a+b+c);
  },
  // M2 screens review, finding 1: Today (and Money in) in the state the owners
  // see while the courier rules are NOT published — every one of the three
  // reads refused, so "incomplete — ma_cpr and ma_collection could not be
  // read" is on the page in its real words, in the narrow stat tiles and the
  // definition list. It was nowrap: 313px of text in a ~170px tile, running
  // 126px past a 390px screen. The check named in the probe as
  // data-ma-past-edge makes this fragment FAIL on that CSS (the stock checks
  // did not: the overflow lands inside #main-content, which scrolls).
  'master accounts — Today with the courier reads refused':()=>{
    const app=_maCourierFixture();
    app.run("_maLoadErrs=['cpr','collection','runs'].map(k=>({key:k,col:'ma_'+(k==='runs'?'runs':k),core:false,message:'Missing or insufficient permissions.',code:'permission-denied'}));_maInvalidate()");
    const a=app.run("_maPageHTML('ma-overview')"),b=app.run("_maPageHTML('ma-in')");
    return Promise.resolve('<i data-ma-past-edge="1" hidden></i>'+a+b);
  },
  // Finding 5: the TCS account (1060) is a WALLET — money that sits at TCS —
  // so after a TCS credit it is listed under Cash in hand on a line of its own
  // that says it is not counted, with no "Can pay", and it is not "in this
  // month". Today, Money (the holders table with Can pay) and the wallet's
  // own page.
  'master accounts — the TCS account is held, not counted':()=>{
    const app=_maCourierFixture();
    app.run(`(()=>{const IDX=maChartIndex(maChart('groovy',[])),S=maSettings(null);
      const t=maData.cpr.find(d=>d.id==='CS-27-0001');
      const d=maBuildDoc('collection',{courier:'tcs',holder:'1060',amount:t.net,date:'2026-09-10',cprNos:['CS-27-0001'],attachments:[]},{by:'afnan',byName:'Afnan',ts:1790000000000,cprs:maData.cpr},IDX,S);
      d.no='CL-27-0004';d.id='CL-27-0004';maData.collection.push(d);_maInvalidate();return 1;})()`);
    const a=app.run("_maPageHTML('ma-overview')"),b=app.run("_maPageHTML('ma-money')");
    app.run("_maHolderCode='1060';_maPeriod='quarter'");
    return Promise.resolve(a+b+app.run("_maPageHTML('ma-holder')"));
  },
  // The rail beside a CPR (1900 only: up to 1440 it is a slide-over that
  // would sit on the page's own controls — the documented false hit). Its
  // parcels are what the rail reads on demand; one with a very long number.
  'master accounts — a CPR on the rail':()=>{
    const app=_maCourierFixture();
    app.run(`_maParcels={'postex-CPR-2026-00417':{state:'done',rows:[{_id:'a',trackingNumber:'PX12345678901234567890123456',statusCategory:'delivered',orderDeliveryDate:'2026-09-03',cod:3000,cprNumber_1:'CPR-2026-00417',upfrontPayment:2400},{_id:'b',trackingNumber:'PX2',statusCategory:'delivered',orderDeliveryDate:'2026-09-04',cod:2000,cprNumber_1:'CPR-2026-00417',cprNumber_2:'CPR-2026-00431',upfrontPayment:1500,reservePayment:200}]}};_maRail={kind:'doc',dt:'cpr',id:'postex-CPR-2026-00417'}`);
    return Promise.resolve({widths:[1900],html:app.run("_maPageHTML('ma-in')")});
  },
  // A typed statement on the rail: its lines, its reference (long on
  // purpose), the file it was recorded from, Edit and Void.
  'master accounts — a courier statement on the rail':()=>{
    const app=_maCourierFixture();
    app.run("_maRail={kind:'doc',dt:'cpr',id:'CS-27-0001'}");
    return Promise.resolve({widths:[1900],html:app.run("_maPageHTML('ma-in')")});
  },
  'master accounts — a collection on the rail':()=>{
    const app=_maCourierFixture();
    app.run("_maRail={kind:'doc',dt:'collection',id:'CL-27-0002'}");
    return Promise.resolve({widths:[1900],html:app.run("_maPageHTML('ma-in')")});
  },
  // The Collection form: the tick list with a receipt already collected, the
  // preview (a difference above tolerance, and who confirms), the drawer as
  // the holder; and the same form for TCS (its own account) and for Blue-Ex
  // (no statements).
  // The Courier statement form: the lines (one returned, one with a long
  // memo), the totals and TCS's credit day; and a recorded statement opened
  // to be edited.
  'master accounts — the Courier statement form':()=>{
    const app=_maCourierFixture();
    const wrap=(t,b,f)=>'<div class="ma-modal wide" style="position:static;max-height:none;margin-bottom:16px"><div class="ma-modal-head"><h2>'+t+'</h2><button class="ma-x" aria-label="Close">×</button></div><div class="ma-modal-body">'+b+'</div>'+(f?'<div class="ma-modal-foot">'+f+'</div>':'')+'</div>';
    const foot='<button class="ma-btn">Cancel</button><button class="ma-btn primary">Record</button>';
    const body=()=>(app.bodyHtml('ma-modal-back').match(/<div class="ma-modal-body"[^>]*>([\s\S]*)<\/div>\s*<div class="ma-modal-foot">/)||[])[1]||'';
    app.run("window.maRecordKind('statement',{courier:'tcs',ref:'TCS-SEP-2026-STATEMENT-OF-ACCOUNT',lines:[{date:'2026-09-10',parcels:12,cod:35000,fee:1750,tax:280,memo:'A long memo about the first week, the manual adjustment TCS made and why'},{date:'2026-09-12',parcels:2,returned:true,cod:0,fee:200,tax:30},{}]})");
    const one=body();
    app.run("window.maCloseModal();window.maEditDoc('cpr','CS-27-0001')");
    const two=body().replace(/id="ma-/g,'id="ma-b-').replace(/for="ma-/g,'for="ma-b-');
    return Promise.resolve(wrap('Record a courier statement',one,foot)+wrap('Edit CS-27-0001',two,foot));
  },
  'master accounts — the Collection form':()=>{
    const app=_maCourierFixture();
    const wrap=(t,b,f)=>'<div class="ma-modal wide" style="position:static;max-height:none;margin-bottom:16px"><div class="ma-modal-head"><h2>'+t+'</h2><button class="ma-x" aria-label="Close">×</button></div><div class="ma-modal-body">'+b+'</div>'+(f?'<div class="ma-modal-foot">'+f+'</div>':'')+'</div>';
    const foot='<button class="ma-btn">Cancel</button><button class="ma-btn primary">Record</button>';
    const body=()=>(app.bodyHtml('ma-modal-back').match(/<div class="ma-modal-body"[^>]*>([\s\S]*)<\/div>\s*<div class="ma-modal-foot">/)||[])[1]||'';
    app.run("window.maRecordKind('collection',{courier:'postex',cprNos:['postex-CPR-2026-00452','postex-CPR-2026-00417'],holder:'1010',amount:'900',note:'The rider kept some for fuel'})");
    // The preview is written into the live element; carry its text over.
    const prev=app.el('ma-f-prev').innerHTML;
    const one=body().replace('<div class="ma-prev" id="ma-f-prev" role="status"></div>','<div class="ma-prev" role="status">'+prev+'</div>');
    app.run("window.maCloseModal();window.maRecordKind('collection',{courier:'tcs',cprNos:['CS-27-0001']})");
    const prev2=app.el('ma-f-prev').innerHTML;
    const two=body().replace('<div class="ma-prev" id="ma-f-prev" role="status"></div>','<div class="ma-prev" role="status">'+prev2+'</div>').replace(/id="ma-/g,'id="ma-b-').replace(/for="ma-/g,'for="ma-b-');
    app.run("window.maCloseModal();window.maRecordKind('collection',{courier:'bluex'})");
    const three=body().replace('<div class="ma-prev" id="ma-f-prev" role="status"></div>','<div class="ma-prev" role="status">'+app.el('ma-f-prev').innerHTML+'</div>').replace(/id="ma-/g,'id="ma-c-').replace(/for="ma-/g,'for="ma-c-');
    return Promise.resolve(wrap('Record a collection',one,foot)+wrap('Record a collection — TCS',two,foot)+wrap('Record a collection — Blue-Ex',three,foot));
  },
  'master accounts — Money and a holder':()=>{
    const app=_maFixture();
    const money=app.run("_maPageHTML('ma-money')");
    app.run("_maHolderCode='1011';_maPeriod='quarter'");
    return Promise.resolve(money+app.run("_maPageHTML('ma-holder')"));
  },
  'master accounts — Ledger, documents and review':()=>{
    const app=_maFixture();
    app.run("_maPeriod='quarter';_maLedgerTab='postings'");
    const a=app.run("_maPageHTML('ma-ledger')");
    app.run("_maLedgerTab='documents'");const b=app.run("_maPageHTML('ma-ledger')");
    app.run("_maLedgerTab='review'");const c=app.run("_maPageHTML('ma-ledger')");
    return Promise.resolve(a+b+c);
  },
  'master accounts — a party page and the cost register':()=>{
    const app=_maFixture();
    app.run("_maPartyId='p1';_maPeriod='quarter'");
    return Promise.resolve(app.run("_maPageHTML('ma-party')")+app.run("_maPageHTML('ma-out')"));
  },
  'master accounts — the document rail':()=>{
    const app=_maFixture();
    app.run("_maRail={kind:'doc',dt:'journal',id:'JV-27-0004'};_maPeriod='quarter'");
    return Promise.resolve({widths:[1900],html:app.run("_maPageHTML('ma-ledger')")});
  },
  'master accounts — the Record picker and a form':()=>{
    const app=_maFixture();
    const wrap=(t,b,f)=>'<div class="ma-modal wide" style="position:static;max-height:none;margin-bottom:16px"><div class="ma-modal-head"><h2>'+t+'</h2><button class="ma-x" aria-label="Close">×</button></div><div class="ma-modal-body">'+b+'</div>'+(f?'<div class="ma-modal-foot">'+f+'</div>':'')+'</div>';
    const pick=app.run('_maPickerHTML()');
    // The later kinds UNFOLDED as well (QA F26), so the eight named tiles
    // are measured, not only the folded line. Its own ids, so nothing in
    // the page is named twice.
    app.run('_maSoonOpen=true');
    const open=app.run('_maPickerHTML()').replace('id="ma-soon-fold"','id="ma-soon-fold-2"').replace('aria-controls="ma-soon"','aria-controls="ma-soon-2"').replace('id="ma-soon"','id="ma-soon-2"');
    app.run('_maSoonOpen=false');
    app.run("window.maRecordKind('money_out',{party:'p1',commitmentId:'c2',tax:{kind:'sales',rate:18,inclusive:true}})");
    const form=(app.bodyHtml('ma-modal-back').match(/<div class="ma-modal-body"[^>]*>([\s\S]*)<\/div>\s*<div class="ma-modal-foot">/)||[])[1]||'';
    const foot='<button class="ma-btn">Cancel</button><button class="ma-btn primary">Record</button>';
    app.run("window.maRecordKind('general')");
    const jv=(app.bodyHtml('ma-modal-back').match(/<div class="ma-modal-body"[^>]*>([\s\S]*)<\/div>\s*<div class="ma-modal-foot">/)||[])[1]||'';
    return Promise.resolve(wrap('Record',pick,'')+wrap('Record — later kinds open',open,'')+wrap('Money out',form,foot)+wrap('Journal',jv,foot));
  },
  // M1.5b: a bill or receipt on a document, a share link, the backups. A
  // file NAME is the one thing that says which file it is, so it wraps and
  // is never ellipsized away — the rail and the form both carry a long one.
  'master accounts — a document\'s files on the rail':()=>{
    const app=_maFixture();
    app.run(`(()=>{const d=maData.journal.find(x=>x.id==='JV-27-0003');const T=Date.UTC(2026,8,20,6);
      d.attachments=maAttachList([{publicId:'ma/'+'1'.repeat(64),format:'pdf',type:'authenticated',version:1790000001,bytes:2411520,mime:'application/pdf',by:'afnan',at:T,
          name:'Al-Karam Textiles — tax invoice INV-2026-09-0417, single jersey 180 GSM, 350 kg (scanned on the phone, page 1 of 3).pdf'},
        {publicId:'ma/'+'2'.repeat(64),format:'jpg',type:'authenticated',version:1790000002,bytes:318000,mime:'image/jpeg',by:'ammar',at:T+60000,name:'delivery-challan.jpg'}]);
      _maInvalidate();_maRail={kind:'doc',dt:'journal',id:'JV-27-0003'};_maPeriod='quarter';})()`);
    // heights: the rail is a sticky column 100vh tall that scrolls inside
    // itself, and this page is ~1,220px; in a 1000px window the file list
    // could sit in the rail's scrolled-away part, which the probe reads as
    // covered. A 1400px viewport shows the whole rail. Nothing here keys off
    // the viewport height except that box.
    return Promise.resolve({widths:[1900],heights:[1400],html:app.run("_maPageHTML('ma-ledger')")});
  },
  'master accounts — the file field on a form':()=>{
    const app=_maFixture();
    const wrap=(t,b)=>'<div class="ma-modal wide" style="position:static;max-height:none;margin-bottom:16px"><div class="ma-modal-head"><h2>'+t+'</h2><button class="ma-x" aria-label="Close">×</button></div><div class="ma-modal-body">'+b+'</div></div>';
    app.run("window.maRecordKind('money_out',{party:'p1'})");
    app.run(`_maF.atts=maAttachList([{publicId:'ma/'+'3'.repeat(64),format:'pdf',type:'upload',bytes:2411520,mime:'application/pdf',by:'afnan',at:Date.UTC(2026,8,20,6),
        name:'Al-Karam Textiles — tax invoice INV-2026-09-0417, single jersey 180 GSM, 350 kg (scanned on the phone, page 1 of 3).pdf'},
      {publicId:'ma/'+'4'.repeat(64),format:'heic',type:'upload',bytes:1843200,mime:'image/heic',by:'afnan',at:Date.UTC(2026,8,20,7),name:'IMG_4471.HEIC'}]);
      _maF.attErr='quote.docx did not upload: Only images (JPG, PNG, WebP, HEIC) and PDFs can be attached — not .docx files. · big.pdf did not upload: Cloudinary refused the file: File size too large. Got 11000000. Maximum is 10485760.';
      _maF.attNote=_MA_PUBLIC_NOTE;`);
    const full=app.run('_maAttFieldHTML()');
    app.run("_maF.atts=[];_maF.attErr='';_maF.attNote='';_maF.attBusy=2");
    const busy=app.run('_maAttFieldHTML()');
    return Promise.resolve(wrap('Money out — two files, two refused, public mode',full)+wrap('Money out — uploading',busy));
  },
  'master accounts — the share panel':()=>{
    const app=_maFixture();
    const wrap=(t,b,f)=>'<div class="ma-modal wide" style="position:static;max-height:none;margin-bottom:16px"><div class="ma-modal-head"><h2>'+t+'</h2><button class="ma-x" aria-label="Close">×</button></div><div class="ma-modal-body">'+b+'</div>'+(f?'<div class="ma-modal-foot">'+f+'</div>':'')+'</div>';
    const now=Date.now(),D=86400000,tok=c=>c.repeat(43);
    app.run(`_maAttachSt={configured:true,mode:'unsigned',missing:['CLOUDINARY_API_KEY','CLOUDINARY_API_SECRET'],maxBytes:26214400,urlSeconds:300};
      _maShare={spec:_maShareSpec('journal','JV-27-0003'),busy:false,step:'',err:'',
        made:{token:'${tok('k')}',link:'https://groovyoperations.netlify.app/.netlify/functions/ma-share?t=${tok('k')}',expiresAt:${now+7*D},to:{party:'Al-Karam Textiles',phone:'+923001234567'}},
        list:{state:'ok',rows:[],err:''}};`);
    const panel=app.run('_maShareBodyHTML()');
    const foot='<button class="ma-btn">Close</button><button class="ma-btn primary">Make a link</button>';
    return Promise.resolve(wrap('Share · Voucher JV-27-0003',panel,foot));
  },
  'master accounts — the links already made':()=>{
    const app=_maFixture();
    const wrap=(t,b)=>'<div class="ma-modal wide" style="position:static;max-height:none;margin-bottom:16px"><div class="ma-modal-head"><h2>'+t+'</h2></div><div class="ma-modal-body">'+b+'</div></div>';
    const now=Date.now(),D=86400000,tok=c=>c.repeat(43);
    // The record ma-share writes (M1.6b: the page calls a link live only
    // when the function would serve it, so the file reference is here too).
    const base={docKind:'journal',docId:'JV-27-0003',docNo:'JV-27-0003 · rev 1',pdfPublicId:'ma/'+'5'.repeat(64),format:'pdf',resourceType:'image',deliveryType:'authenticated',createdBy:'afnan',createdAt:now-2*D,days:7,revoked:false,opens:0,previews:0};
    const rows=[
      Object.assign({},base,{token:tok('a'),filename:'Voucher-JV-27-0003 — Al-Karam Textiles, tax invoice INV-2026-09-0417, single jersey 180 GSM.pdf',to:{party:'Al-Karam Textiles (Faisalabad mill, accounts office)',phone:'+923001234567'},expiresAt:now+5*D,opens:12,lastOpenedAt:now-3600000,previews:3,lastPreviewAt:now-7200000}),
      Object.assign({},base,{token:tok('b'),filename:'Voucher-JV-27-0003.pdf',createdAt:now-20*D,expiresAt:now-13*D,opens:1,lastOpenedAt:now-19*D}),
      Object.assign({},base,{token:tok('c'),filename:'Voucher-JV-27-0003.pdf',createdBy:'ammar',expiresAt:now+5*D,revoked:true,revokedAt:now-D,revokedBy:'ammar'}),
      Object.assign({},base,{token:tok('d'),filename:'Voucher-JV-27-0003.pdf',revoked:'no',expiresAt:now+5*D})];
    app.run(`_maShare={spec:_maShareSpec('journal','JV-27-0003'),busy:false,step:'',err:'',made:null,list:{state:'ok',rows:${JSON.stringify(rows)},err:''}}`);
    const list=app.run('_maShareListHTML()');
    app.run("_maShare.list={state:'error',rows:[],err:'Missing or insufficient permissions.'}");
    const err=app.run('_maShareListHTML()');
    // M1.6b: a live link to a document edited since it was made says so.
    const stale=[Object.assign({},base,{token:tok('e'),docId:'JV-27-0004',docNo:'JV-27-0004 · rev 1',filename:'Voucher-JV-27-0004 — Al-Hamd Washing, the September wash.pdf',expiresAt:now+5*D,opens:2,lastOpenedAt:now-3600000})];
    app.run(`_maShare={spec:_maShareSpec('journal','JV-27-0004'),busy:false,step:'',err:'',made:null,list:{state:'ok',rows:${JSON.stringify(stale)},err:''}}`);
    const moved=app.run('_maShareListHTML()');
    return Promise.resolve(wrap('Links to this voucher — live, expired, withdrawn, not valid',list)+wrap('Links — a refused read',err)+wrap('Links — the document changed since',moved));
  },
  // M1.6b: the drawer could not be read and the backups could not be read —
  // "incomplete" wherever cash in hand is shown, the 30 days not judged, the
  // Money page's holder table — and the Ledger's running balance hidden
  // under a party filter and for the drawer, said in words.
  'master accounts — the drawer not read, and the backups not read':()=>{
    const app=_maFixture();
    // A loom instalment the holders cannot meet: without the drawer that
    // day cannot be judged, and the page says so instead of "runs short".
    app.run("maData.commitments.push({id:'c9',name:'Loom instalment',kind:'financing',cadence:'monthly',dueDay:10,amountExpected:9000000,account:'2140',holder:'1020',costCentre:'factory',active:true})");
    app.run("_maMirror={ok:false,cash:null,why:'Missing or insufficient permissions.',at:Date.now()};_maLoadErrs=[{key:'backups',col:'ma_backups',core:false,message:'Missing or insufficient permissions.',code:'permission-denied'}];_maInvalidate()");
    return Promise.resolve(app.run("_maPageHTML('ma-overview')")+app.run("_maPageHTML('ma-money')"));
  },
  'master accounts — a ledger with no running balance':()=>{
    const app=_maFixture();
    app.run("_maPeriod='quarter';_maLedgerTab='postings';_maLF=Object.assign(_maLFBlank(),{holder:'1020',party:'p3'})");
    const filtered=app.run("_maPageHTML('ma-ledger')");
    app.run("_maLF=Object.assign(_maLFBlank(),{holder:'1010'})");
    const drawer=app.run("_maPageHTML('ma-ledger')");
    return Promise.resolve(filtered+drawer);
  },
  // The Dashboard card: locked (it reads nothing), and with the drawer and
  // the backups unread — two warning words that must wrap at phone width.
  'master accounts — the Dashboard card, locked and incomplete':()=>{
    const app=_maFixture();
    return (async()=>{
      const card=()=>{const b=app.el('ma-dash-body');return app.run('renderMasterAccountsDashboardWidget()').replace('Loading…',b.innerHTML||app.run('maEsc('+JSON.stringify(b.textContent)+')'));};
      app.run('_maNeedsRelock=()=>true');
      await app.run('_maPopulateDashboard()');
      const locked=card();
      app.run('_maNeedsRelock=()=>false');
      app.run("_maMirror={ok:false,cash:null,why:'Missing or insufficient permissions.',at:Date.now()};_maLoadErrs=[{key:'backups',col:'ma_backups',core:false,message:'Missing or insufficient permissions.',code:'permission-denied'}];_maInvalidate()");
      const b=app.el('ma-dash-body');b.innerHTML='';b.textContent='';
      await app.run('_maPopulateDashboard()');
      return locked+card();
    })();
  },
  'master accounts — backups in every state, and the attachment mode':()=>{
    const app=_maFixture();
    const now=Date.now(),H=3600000;
    const runs=[{id:'nightly-2026-09-28',state:'running',ok:null,at:now-30*60000,operationState:'PROCESSING',collections:25},
      {id:'nightly-2026-09-27',state:'not_configured',ok:false,configured:false,missing:['MA_BACKUP_BUCKET','FIREBASE_SERVICE_ACCOUNT'],error:'Backups are not set up yet — MA_BACKUP_BUCKET and FIREBASE_SERVICE_ACCOUNT are not set in Netlify',at:now-24*H},
      {id:'nightly-2026-09-26',state:'failed',ok:false,error:'Firestore refused the export (HTTP 403): The caller does not have permission to export groovy-gatepass to gs://groovy-ma-backups/nightly-2026-09-26',at:now-48*H},
      {id:'nightly-2026-09-25',state:'done',ok:true,collections:25,size:'12.3 MB',documents:123456,at:now-72*H},
      {id:'nightly-2026-09-24',state:'starting',ok:null,at:now-96*H,lastCheckError:'operations.get answered HTTP 503'},
      {id:'nightly-2026-09-23',ok:null,at:now-120*H}];
    app.run('maData.backups='+JSON.stringify(runs)+';_maInvalidate();_maCloseTab="overview"');
    const close=app.run("_maCloseOverviewHTML(_maCtx())");
    app.run("_maAttachSt={configured:true,mode:'authenticated',missing:[],maxBytes:26214400,urlSeconds:300}");
    const priv=app.run("_maSec('Attachments and share links — private','','',_maAttachModeHTML())");
    app.run("_maAttachSt={configured:false,state:'public',publicOptIn:true,mode:'unsigned',missing:['CLOUDINARY_API_KEY','CLOUDINARY_API_SECRET'],maxBytes:26214400,urlSeconds:300}");
    const pub=app.run("_maSec('Attachments and share links — public, on purpose','','',_maAttachModeHTML())");
    // M1.6c: no key and no opt-in — the server's 503 status, as the loader
    // keeps it (its sentence is attachNotSetUp's, word for word).
    app.run("_maAttachSt={error:'Attachments are not set up: CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET are not set in Netlify. Without the key a file would go up public — open, for good, to anyone who has its link — so nothing is uploaded. Set CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET in Netlify to keep files private, or set MA_ALLOW_PUBLIC_ATTACH to 1 to allow public files on purpose.',code:'not_configured',state:'not_configured'}");
    const off=app.run("_maSec('Attachments and share links — off, not set up','','',_maAttachModeHTML())");
    // heights: the probe does not hit-test below the window, so the viewport
    // must hold the whole of it at 420 wide (it was ~1,410px there before the
    // switched-off card was added; 1,000 at 1900). These pages do not key off
    // the viewport height.
    return Promise.resolve({heights:[1900],html:close+priv+pub+off});
  },
  // The login screen and the app lock, straight out of index.html (the
  // markup lives there, not in a module). Measured with the forgot-password
  // note OPEN, so its text is checked too. The lock's card is taken out of
  // #scr-lock, which is position:fixed at z 10000 and would sit over the
  // login copy and report every control on it as covered.
  'login — the sign-in screen and the fingerprint lock':()=>{
    const idx=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
    const login=idx.slice(idx.indexOf('<div id="scr-login"'),idx.indexOf('<!-- ══ APP LOCK'))
      .replace(/<div id="scr-login"([^>]*)>/,'<div id="scr-login"$1 style="display:flex;position:relative;height:auto">')
      
      .replace('id="login-finger" onclick="window.loginWithFingerprint()" hidden','id="login-finger" onclick="window.loginWithFingerprint()"')
      .replace('title="Use a saved password" hidden','title="Use a saved password"');
    const lockAt=idx.indexOf('<div class="login-box lock-box">');
    const lock=idx.slice(lockAt,idx.indexOf('<!-- ══ APP ══ -->'));
    const lockBox=lock.slice(0,lock.lastIndexOf('</div>'))
      .replace('<div class="lock-msg" id="lock-msg" role="status"></div>','<div class="lock-msg" id="lock-msg" role="status">Not unlocked. Tap the fingerprint to try again.</div>');
    // The forgot-password sheet is position:fixed in the app; here it is
    // taken OUT of #scr-login (a flex row, where it would squeeze the form)
    // and laid out in flow, open, so its text is measured too.
    const sheetAt=login.indexOf('<div class="login-sheet"');
    const sheet=login.slice(sheetAt,login.lastIndexOf('</div>'))
      .replace('class="login-sheet" id="login-help" hidden','class="login-sheet open" id="login-help" style="position:relative;inset:auto;z-index:auto;background:none"');
    const loginOnly=login.slice(0,sheetAt)+'</div>';
    return loginOnly+sheet+'<div style="display:flex;justify-content:center;padding:20px 0">'+lockBox+'</div>';
  },
  // The Board's shell. The rail is NAVIGATION CHROME and the only route
  // between the four screens, so every button has to be reachable at every
  // width -- the lesson the Mood Boards tool rail cost. At phone width it
  // docks as a HORIZONTAL scroller, which is why the rail check in this
  // file is scoped to the vertical axis: a scrollable axis has moved a
  // control, not hidden it.
  // The Dashboard as five people will actually see it: the row is a flexing
  // title beside fixed meta, which is the Profile-directory shape that
  // shipped every name at exactly 0px. Long titles on purpose.
  // The calendar is the densest grid in the app: seven columns of pills,
  // each a flexing title beside fixed meta, at every width. A day square
  // at 420px is ~50px wide, which is exactly where a pill title gets
  // crushed to nothing if its min-width:0 is missing.
  'the board — calendar':()=>{
    const app=loadApp({
      files:['js/shared.js','js/auth.js','js/theboard.js'],currentPage:'tb-calendar',
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}
    });
    app.run("session={uid:'u-ammar',u:'ammar',name:'Ammar',role:'owner',email:'ammar@groovy.op'}");
    app.run("userProfiles=[{uid:'u-ammar',username:'ammar',displayName:'Ammar'},{uid:'u-dani',username:'daniyal',displayName:'Daniyal Tufail'},{uid:'u-must',username:'mustafa',displayName:'Mustafa'}]");
    app.run("tbLists=[{id:'l1',title:'Winter Drop 2027',kind:'shared',adminUid:'u-ammar',memberUids:['u-ammar'],color:'moss'}]");
    app.run("tbConfig={markers:[{label:'launch',date:'2026-10-30'},{label:'founders out',date:'2026-11-01'}]}");
    app.run("tbLoaded=true;_tbLoadErrors=[];_tbCalAnchor='2026-10-15';_tbCalView='month';_tbCalFilters={scope:'all',person:'',list:'',lane:'',color:'',hideDone:false}");
    // The real seed's longest titles, a locked gate, a done one, and FIVE
    // pills on one day — the square that has to hold the most.
    app.run("tbItems=[" +
      "tbDecodeItem({id:'a',title:'ALL ASSETS IN — including website UI assets',date:'2026-10-25',kind:'gate',locked:true,lockedBy:'u-ammar',status:'open',ownerUid:'u-ammar',assigneeUids:['u-ammar'],visibility:'shared',listId:'l1'})," +
      "tbDecodeItem({id:'b',title:'First run complete + Haris QC',date:'2026-10-25',kind:'gate',locked:true,lockedBy:'u-ammar',status:'open',ownerUid:'u-must',assigneeUids:['u-must'],visibility:'shared',listId:'l1'})," +
      "tbDecodeItem({id:'c',title:'November runbook signed: restock triggers, daily report, cash authority',date:'2026-10-25',kind:'gate',status:'open',ownerUid:'u-must',assigneeUids:['u-must','u-ammar'],visibility:'shared',listId:'l1'})," +
      "tbDecodeItem({id:'d',title:'Ad copy + headlines',date:'2026-10-25',status:'open',ownerUid:'u-ammar',assigneeUids:['u-ammar'],visibility:'shared',listId:'l1'})," +
      "tbDecodeItem({id:'e',title:'done already',date:'2026-10-25',status:'done',ownerUid:'u-ammar',assigneeUids:['u-ammar'],visibility:'shared'})," +
      "tbDecodeItem({id:'f',title:'LAUNCH',date:'2026-10-30',kind:'gate',locked:true,lockedBy:'u-ammar',status:'open',ownerUid:'u-ammar',assigneeUids:['u-ammar'],visibility:'shared',listId:'l1'})," +
      "tbDecodeItem({id:'g',title:'Launch rehearsal: theme preview, stock count, CSR scripts, courier',date:'2026-10-29',kind:'event',status:'open',ownerUid:'u-ammar',assigneeUids:['u-ammar'],visibility:'shared',listId:'l1'})]");
    app.run('_tbHydrateQueue=[]');
    const html=app.run('_tbCalendar()');
    // Every pill title is hydrated with textContent, so a fragment that did
    // not fill them in would measure EMPTY boxes and prove nothing — the
    // trap the rail fragment walked into once already.
    const q=app.run('_tbHydrateQueue');
    let out=html;
    q.forEach(x=>{ out=out.replace(new RegExp('(id="'+x.id+'"[^>]*>)'),
      '$1'+String(x.text).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))); });
    return out;
  },

  'the board — dashboard':()=>{
    const app=loadApp({
      files:['js/shared.js','js/auth.js','js/theboard.js'],currentPage:'tb-dash',
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}
    });
    app.run("session={uid:'u-ammar',u:'ammar',name:'Ammar',role:'owner',email:'ammar@groovy.op'}");
    app.run("userProfiles=[{uid:'u-ammar',username:'ammar',displayName:'Ammar'},{uid:'u-afnan',username:'afnan',displayName:'Afnan'},{uid:'u-must',username:'mustafa',displayName:'Mustafa'}]");
    app.run("tbLists=[{id:'l1',title:'Winter Drop 2027',kind:'shared',adminUid:'u-ammar',memberUids:['u-ammar'],color:'moss'}]");
    app.run("tbConfig={markers:[{label:'launch',date:'2026-10-30'},{label:'founders out',date:'2026-11-01'}]}");
    app.run("tbLoaded=true;_tbLoadErrors=[]");
    // The real seed's longest title, an overdue row, a locked gate, a row
    // with every piece of meta at once, and a critical one.
    app.run("tbItems=[" +
      "tbDecodeItem({id:'a',title:'Hyderabad supplier in Karachi: lock sample date + bulk date (bulk must land by Oct 24)',status:'open',kind:'gate',locked:true,lockedBy:'u-afnan',visibility:'shared',ownerUid:'u-afnan',assigneeUids:['u-ammar','u-afnan','u-must'],date:'2026-09-20',listId:'l1',commentCount:12,steps:[{id:'1',done:true},{id:'2',done:false},{id:'3',done:false}]})," +
      "tbDecodeItem({id:'b',title:'ALL ASSETS IN — including website UI assets',status:'open',kind:'gate',locked:true,lockedBy:'u-ammar',visibility:'shared',ownerUid:'u-ammar',assigneeUids:['u-ammar'],date:'2026-09-24',listId:'l1',priority:2})," +
      "tbDecodeItem({id:'c',title:'Walika visit → Jibran procures → dye orders placed (200 kg MOQ per shade)',status:'open',visibility:'shared',ownerUid:'u-afnan',assigneeUids:['u-ammar'],date:'2026-09-28',listId:'l1'})," +
      "tbDecodeItem({id:'d',title:'Denim bulk lands → Mustafa QC',status:'open',kind:'gate',visibility:'shared',ownerUid:'u-ammar',assigneeUids:['u-ammar','u-must'],date:null,listId:'l1'})," +
      "tbDecodeItem({id:'e',title:'done already',status:'done',visibility:'shared',ownerUid:'u-ammar',assigneeUids:['u-ammar'],date:'2026-09-24'})]");
    app.run("_tbHydrateQueue=[]");
    const html=app.run('_tbDashboard()');
    // The module hydrates every title with textContent, so a fragment that
    // did not fill them in would measure EMPTY boxes and prove nothing —
    // the trap the rail fragment already walked into once. Fill them here,
    // in the markup, the way the link-preview fragment does.
    const q=app.run('_tbHydrateQueue');
    let out=html;
    q.forEach(x=>{ out=out.replace('id="'+x.id+'"','id="'+x.id+'"')
      .replace(new RegExp('(id="'+x.id+'"[^>]*>)'),'$1'+String(x.text).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))); });
    return out;
  },

  // A list's own screen (session 2, P1.3): the densest rows the Board
  // draws -- a gate with three other people, steps, comments, a lock and a
  // long title; a starred row; and the Completed group open, with a done
  // item's struck-through title. The meta line has to WRAP at 420px.
  'the board — a list, its rows and Completed':()=>{
    const app=loadApp({
      files:['js/shared.js','js/auth.js','js/theboard.js'],currentPage:'tb-lists',
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}
    });
    app.run("session={uid:'u-ammar',u:'ammar',name:'Ammar',role:'owner',email:'ammar@groovy.op'}");
    app.run("userProfiles=[{uid:'u-ammar',username:'ammar',displayName:'Ammar'},{uid:'u-afnan',username:'afnan',displayName:'Afnan'},{uid:'u-must',username:'mustafa',displayName:'Mustafa'},{uid:'u-dani',username:'daniyal',displayName:'Daniyal Tufail'},{uid:'u-saim',username:'saim',displayName:'Saim'}]");
    app.run("tbLists=[{id:'l1',title:'Winter Drop 2027 — denim, knits and the Karachi suppliers',kind:'shared',adminUid:'u-ammar',memberUids:['u-ammar'],color:'moss'}]");
    app.run("tbConfig={markers:[]};tbLoaded=true;_tbLoadErrors=[];_tbListId='l1';_tbDoneOpen={}");
    app.run("tbItems=[" +
      "tbDecodeItem({id:'a',title:'Hyderabad supplier in Karachi: lock sample date + bulk date (bulk must land by Oct 24)',status:'open',kind:'gate',locked:true,lockedBy:'u-afnan',visibility:'shared',ownerUid:'u-afnan',assigneeUids:['u-ammar','u-afnan','u-must','u-dani','u-saim'],date:'2026-09-20',listId:'l1',commentCount:128,steps:[{id:'1',done:true},{id:'2',done:false},{id:'3',done:false}],priority:2})," +
      "tbDecodeItem({id:'b',title:'Walika visit',status:'open',visibility:'shared',ownerUid:'u-ammar',assigneeUids:['u-ammar'],date:_tbToday(),listId:'l1',myDay:{'u-ammar':_tbToday()}})," +
      "tbDecodeItem({id:'c',title:'Denim bulk lands → Mustafa QC',status:'open',kind:'deadline',visibility:'shared',ownerUid:'u-ammar',assigneeUids:['u-ammar','u-must'],date:null,listId:'l1'})," +
      "tbDecodeItem({id:'d',title:'Trims ordered: zips, rivets, the woven labels and the care labels for every size',status:'done',completedAt:5,visibility:'shared',ownerUid:'u-ammar',assigneeUids:['u-ammar','u-afnan'],date:'2026-09-10',listId:'l1'})]");
    app.run("_tbHydrateQueue=[]");
    // The same gate OFF its list (a Dashboard card), where the meta line
    // also names the list: the longest meta line the Board draws.
    const html=app.run('_tbListsScreen()')+app.run("_tbCard('Assigned to Me',[_tbRow(tbItems[0],_tbToday())])");
    let out=html;
    app.run('_tbHydrateQueue').forEach(x=>{
      out=out.replace(new RegExp('(id="'+x.id+'"[^>]*>)'),'$1'+String(x.text).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c])));
    });
    // .tb-main ALONE, not inside .tb-wrap: the frame is a grid since P1.2,
    // and a .tb-wrap without its rail puts the content in the 240px rail
    // column -- which is how this fragment first measured a 136px row.
    return '<div class="tb-main">'+out+'</div>';
  },

  // The whole frame with an item open (session 2, P1.4): rail | list |
  // detail pane. At 1900 the pane is the third column beside a full rail;
  // at 1280 (the 1024-1439 band) the rail folds to its icons so the list
  // keeps its room. Below 1024 the pane is a panel OVER the page, so a
  // narrower width would measure the pane covering the list on purpose --
  // the fragment measuring itself -- and those widths are the drawer
  // fragment's (the pane's own content) and smoke-board's (it opens).
  'the board — the frame with the detail pane open':()=>{
    const app=loadApp({
      files:['js/shared.js','js/auth.js','js/theboard.js'],currentPage:'tb-lists',
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}
    });
    app.run("session={uid:'u-ammar',u:'ammar',name:'Ammar',role:'owner',email:'ammar@groovy.op'}");
    app.run("userProfiles=[{uid:'u-ammar',username:'ammar',displayName:'Ammar'},{uid:'u-afnan',username:'afnan',displayName:'Afnan'},{uid:'u-must',username:'mustafa',displayName:'Mustafa'},{uid:'u-dani',username:'daniyal',displayName:'Daniyal Tufail'},{uid:'u-saim',username:'saim',displayName:'Saim'}]");
    app.run("tbLists=[{id:'l1',title:'Winter Drop 2027',kind:'shared',adminUid:'u-ammar',memberUids:['u-ammar'],color:'moss'},{id:'l2',title:'Errands',kind:'private',adminUid:'u-ammar',memberUids:['u-ammar']}]");
    app.run("tbConfig={markers:[]};tbLoaded=true;_tbLoadErrors=[];_tbListId='l1';_tbDoneOpen={};_tbOpenItemId='a'");
    app.run("tbItems=[" +
      "tbDecodeItem({id:'a',title:'Hyderabad supplier in Karachi: lock sample date + bulk date (bulk must land by Oct 24)',status:'open',kind:'gate',locked:true,lockedBy:'u-afnan',visibility:'shared',ownerUid:'u-afnan',assigneeUids:['u-ammar','u-afnan','u-must'],date:'2026-09-20',datePlanned:'2026-09-18',listId:'l1',lane:'denim',commentCount:3,createdAt:Date.now()-86400000*6,steps:[{id:'1',title:'call the supplier',done:true},{id:'2',title:'confirm the sample date in writing',done:false}]})," +
      "tbDecodeItem({id:'b',title:'Walika visit',status:'open',visibility:'shared',ownerUid:'u-ammar',assigneeUids:['u-ammar'],date:_tbToday(),listId:'l1'})]");
    app.run("_tbHydrateQueue=[]");
    const body=app.run('_tbListsScreen()');
    let out=app.run("_tbShell('tb-lists',"+JSON.stringify(body)+",_tbDrawer())");
    app.run('_tbHydrateQueue').forEach(x=>{
      out=out.replace(new RegExp('(id="'+x.id+'"[^>]*>)'),'$1'+String(x.text).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c])));
    });
    // The pane scrolls on its own in the app (a max-height off 100dvh);
    // here it is laid out at full height so every control in it is
    // measured, rather than reported "covered" for sitting below its own
    // scroll -- the documented false hit.
    return {widths:[1900,1280],html:'<style>.tb-drawer{max-height:none;position:static}</style>'+out};
  },

  // The quick-add composer OPEN (session 2, P0.5): three rows of chips that
  // must wrap at phone width rather than push the page sideways, a date
  // field, two selects, a picked date with its clear button, a picked
  // person, and one person not set up yet (dashed, disabled).
  'the board — the quick-add composer':()=>{
    const app=loadApp({
      files:['js/shared.js','js/auth.js','js/theboard.js'],currentPage:'tb-dash',
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}
    });
    app.run("session={uid:'u-ammar',u:'ammar',name:'Ammar',role:'owner',email:'ammar@groovy.op'}");
    app.run("userProfiles=[{uid:'u-ammar',username:'ammar',displayName:'Ammar'},{uid:'u-afnan',username:'afnan',displayName:'Afnan'},{uid:'u-dani',username:'daniyal',displayName:'Daniyal Tufail'},{uid:'u-must',username:'mustafa',displayName:'Mustafa'}]");
    app.run("tbLists=[{id:'l1',title:'Winter Drop 2027',kind:'shared',adminUid:'u-ammar',memberUids:['u-ammar'],color:'moss'}]");
    app.run("tbConfig={markers:[]};tbLoaded=true;_tbLoadErrors=[];tbItems=[];_tbListId=null");
    app.run("_tbQaReset(true);_tbQa.text='denim samples @afnan';_tbQa.dateSet=true;_tbQa.date='2026-10-05';_tbQa.assign=['u-dani'];_tbQa.lane='denim'");
    return '<div class="tb-main">'+app.run("_tbComposer('add something — try: denim samples @afnan #denim oct 5 !')")+'</div>';
  },

  // The drawer: a fixed panel over the page, with a disabled date field
  // (someone else holds the lock) and the "was" date beside it.
  'the board — item drawer':()=>{
    const app=loadApp({
      files:['js/shared.js','js/auth.js','js/theboard.js'],currentPage:'tb-dash',
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}
    });
    app.run("session={uid:'u-dani',u:'daniyal',name:'Daniyal',role:'creator_content_ops_lead',email:'daniyal@groovy.op'}");
    app.run("userProfiles=[{uid:'u-ammar',username:'ammar',displayName:'Ammar'},{uid:'u-afnan',username:'afnan',displayName:'Afnan'},{uid:'u-dani',username:'daniyal',displayName:'Daniyal Tufail'},{uid:'u-must',username:'mustafa',displayName:'Mustafa'},{uid:'u-saim',username:'saim',displayName:'Saim'}]");
    app.run("tbLists=[{id:'l1',title:'Winter Drop 2027',kind:'shared',adminUid:'u-ammar',memberUids:['u-dani'],color:'moss'}]");
    app.run("tbLoaded=true;_tbLoadErrors=[];tbConfig=null");
    app.run("tbItems=[tbDecodeItem({id:'i1',title:'Shoot 2: knit + outerwear + henley + washed (Oct 15–16)',status:'open',kind:'gate',locked:true,lockedBy:'u-ammar',visibility:'shared',ownerUid:'u-ammar',assigneeUids:['u-dani','u-ammar'],date:'2026-10-16',datePlanned:'2026-10-15',listId:'l1',lane:'shoot',notes:'CYC must be wired by the 5th.',steps:[{id:'1',title:'confirm models',done:true},{id:'2',title:'shot list to Saim',done:false}]})]");
    app.run("_tbOpenItemId='i1';_tbHydrateQueue=[]");
    const html=app.run('_tbDrawer()');
    const q=app.run('_tbHydrateQueue');
    // Laid out at full height, like the frame fragment above. Since P1.4 the
    // drawer is a sticky pane that scrolls inside its own box, and with the
    // CI runner's fonts the Files '+ add' fell below that box: the hit-test
    // then reads a control scrolled away inside a scroller as covered by
    // BODY - the documented false hit, not a layout fault.
    let out='<style>.tb-drawer{max-height:none;position:static}</style>'+html;
    q.forEach(x=>{ out=out.replace(new RegExp('(id="'+x.id+'"[^>]*>)'),'$1'+String(x.text).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))); });
    return out;
  },

  // Phase 4. DELIBERATELY NOT folded into the drawer fragment above: the
  // drawer is already ~900px of content, and the probe SKIPS hit-testing
  // anything below the window, so a longer one would stop testing partway
  // down (the lesson the Mood Boards frame fragment records).
  'the board — thread, files and mentions':()=>{
    const app=loadApp({
      files:['js/shared.js','js/auth.js','js/theboard.js'],currentPage:'tb-dash',
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}
    });
    app.run("session={uid:'u-dani',u:'daniyal',name:'Daniyal',role:'creator_content_ops_lead',email:'daniyal@groovy.op'}");
    app.run("userProfiles=[{uid:'u-ammar',username:'ammar',displayName:'Ammar'},{uid:'u-afnan',username:'afnan',displayName:'Afnan'},{uid:'u-dani',username:'daniyal',displayName:'Daniyal Tufail'},{uid:'u-must',username:'mustafa',displayName:'Mustafa'},{uid:'u-saim',username:'saim',displayName:'Saim'}]");
    app.run("tbLists=[];tbLoaded=true;_tbLoadErrors=[];tbConfig=null");
    app.run("tbItems=[tbDecodeItem({id:'i1',title:'Shoot 2 — knit + outerwear',status:'open',kind:'gate',locked:true,lockedBy:'u-ammar',visibility:'shared',ownerUid:'u-ammar',assigneeUids:['u-dani'],date:'2026-10-16',attachments:[{id:'f1',name:'winter-drop-2027-shot-list-final-v3.pdf',url:'https://res.cloudinary.com/deww4lpym/raw/upload/v1/a.pdf',mime:'application/pdf',size:2411724},{id:'f2',name:'ref.jpg',url:'https://res.cloudinary.com/deww4lpym/image/upload/v1/a.jpg',mime:'image/jpeg',size:81920}]})]");
    app.run("_tbOpenItemId='i1';_tbMoveReqOpen=true;_tbShowActivity=true");
    app.run("_tbThreads={i1:{err:false,comments:["
      +"{_id:'c1',authorUid:'u-ammar',body:'@[daniyal] the CYC has to be wired by the 5th — see **section 2** of `shot-list.pdf`, and https://groovypakistan.com/pages/lookbook for the reference.',createdAt:Date.now()-7200000,attachments:[]},"
      +"{_id:'c2',authorUid:'u-dani',body:'on it',createdAt:Date.now()-600000,attachments:[{id:'f3',name:'proof.jpg',url:'https://res.cloudinary.com/deww4lpym/image/upload/v1/b.jpg',mime:'image/jpeg',size:40960}]}"
      +"],activity:[{_id:'a1',type:'moved',byUid:'u-ammar',at:Date.now()-86400000,payload:{from:'2026-10-15',to:'2026-10-16',override:true}},{_id:'a2',type:'locked',byUid:'u-ammar',at:Date.now()-90000000,payload:{}}]}}");
    app.run('_tbHydrateQueue=[]');
    const parts=[app.run('_tbMoveReqSection(tbItems[0])'),
                 app.run('_tbFilesSection(tbItems[0])'),
                 app.run('_tbThreadSection(tbItems[0])'),
                 app.run('_tbActivitySection(tbItems[0])')].join('');
    // The popover's OPEN state is a class _tbPaintMentions toggles at
    // runtime, and the probe cannot type — so the markup below is the
    // real builder's output with that one class applied by hand. It goes
    // LAST, over its own spacer: a popover genuinely covers what is under
    // it, and covering the thread would be the fragment measuring itself.
    app.run("_tbMentionList=[{uid:'u-afnan',handle:'afnan',name:'Afnan',initial:'A'},{uid:'u-ammar',handle:'ammar',name:'Ammar',initial:'A'},{uid:'u-must',handle:'mustafa',name:'Mustafa',initial:'M'}];_tbMentionIdx=1");
    const pop='<div class="tb-comp"><textarea class="tb-compin" rows="2">@a</textarea>'
      +'<div class="tb-mentions on">'+app.run('_tbMentionHTML()')+'</div></div>'
      +'<div style="height:260px"></div>';
    const q=app.run('_tbHydrateQueue');
    let out=parts;
    q.forEach(x=>{ out=out.replace(new RegExp('(id="'+x.id+'"[^>]*>)'),'$1'+String(x.text).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))); });
    return '<div class="tb-drawer" style="position:static;width:auto;height:auto">'+out+pop+'</div>';
  },

  'the board — inbox':()=>{
    const app=loadApp({
      files:['js/shared.js','js/auth.js','js/theboard.js'],currentPage:'tb-inbox',
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}
    });
    app.run("session={uid:'u-dani',u:'daniyal',name:'Daniyal',role:'creator_content_ops_lead',email:'daniyal@groovy.op'}");
    app.run("userProfiles=[{uid:'u-ammar',username:'ammar',displayName:'Ammar'},{uid:'u-dani',username:'daniyal',displayName:'Daniyal Tufail'},{uid:'u-must',username:'mustafa',displayName:'Mustafa'}]");
    app.run("tbLists=[];tbLoaded=true;_tbLoadErrors=[];tbConfig=null;_tbNotifSeeded=true");
    app.run("tbItems=[tbDecodeItem({id:'i1',title:'Shoot 2 — knit + outerwear + henley + washed',ownerUid:'u-ammar',assigneeUids:['u-dani'],visibility:'shared'})]");
    const n=(id,type,item,read,msg,ago)=>"{_id:'"+id+"',source:'tb',forUser:'daniyal',type:'"+type
      +"',itemId:'"+item+"',fromUid:'u-ammar',createdAt:Date.now()-"+ago+",readBy:"+(read?"['daniyal']":"[]")
      +",message:'"+msg+"'}";
    app.run('tbNotifs=['+[
      n('n1','mention','i1',false,'Ammar mentioned you on “Shoot 2” — @Daniyal the CYC has to be wired by the 5th',300000),
      n('n2','comment','i1',false,'Ammar commented on “Shoot 2” — on it',900000),
      n('n3','move_request','i2',true,'Ammar asks to move “ALL ASSETS IN” to 2026-10-28 — shoot slipped',86400000)
    ].join(',')+']');
    app.run('_tbHydrateQueue=[]');
    const body=app.run('_tbShell("tb-inbox",_tbInboxScreen())')+app.run('_tbDashboard()');
    const q=app.run('_tbHydrateQueue');
    let out=body;
    q.forEach(x=>{ out=out.replace(new RegExp('(id="'+x.id+'"[^>]*>)'),'$1'+String(x.text).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))); });
    return out;
  },

  // Phase 5. Three fragments rather than one: the search screen and the
  // last three cards are ordinary flow, the calendar is its own shape, and
  // the two overlays are position:fixed and would report every control
  // under them as covered if they shared a page with anything.
  'the board — search and the last cards':()=>{
    const app=loadApp({
      files:['js/shared.js','js/auth.js','js/theboard.js'],currentPage:'tb-dash',
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}
    });
    app.run("session={uid:'u-ammar',u:'ammar',name:'Ammar',role:'owner',email:'ammar@groovy.op'}");
    app.run("userProfiles=[{uid:'u-ammar',username:'ammar',displayName:'Ammar',boardLastSeenAt:Date.now()},{uid:'u-afnan',username:'afnan',displayName:'Afnan',boardLastSeenAt:1},{uid:'u-dani',username:'daniyal',displayName:'Daniyal Tufail'},{uid:'u-must',username:'mustafa',displayName:'Mustafa'},{uid:'u-saim',username:'saim',displayName:'Saim'}]");
    app.run("tbLists=[{id:'l1',title:'Winter Drop 2027',kind:'shared',adminUid:'u-ammar',memberUids:['u-ammar'],color:'moss'},{id:'l2',title:'a much longer private list name',kind:'private',adminUid:'u-ammar',color:'clay'}]");
    app.run("tbLoaded=true;_tbLoadErrors=[];tbConfig={markers:[{label:'launch',date:'2026-10-30'}]}");
    const T=app.run('_tbToday()');
    app.run("tbItems=[tbDecodeItem({id:'i1',title:'Shoot 2 — knit + outerwear + henley + washed (Oct 15–16)',status:'open',visibility:'shared',ownerUid:'u-ammar',assigneeUids:['u-ammar','u-dani'],date:'"+T+"',listId:'l1',lane:'shoot',notes:'CYC must be wired by the 5th.',createdAt:Date.now()-86400000,dateHistory:[{from:'2026-10-15',to:'"+T+"',byUid:'u-afnan',at:Date.now()-3600000}]}),"
      +"tbDecodeItem({id:'i2',title:'pricing tiers',status:'open',visibility:'shared',ownerUid:'u-afnan',assigneeUids:['u-afnan'],date:'2026-01-02',listId:'l1',createdAt:Date.now()-172800000}),"
      +"tbDecodeItem({id:'i3',title:'earmark KG',status:'done',visibility:'shared',ownerUid:'u-must',assigneeUids:['u-must'],listId:'l2',completedAt:Date.now()-7200000,completedByUid:'u-must',createdAt:Date.now()-200000000})]");
    app.run('_tbHydrateQueue=[]');
    // The rail carries the search box and the ? button; the dashboard
    // carries cards 10-12; a query takes the screen over.
    const dash=app.run('_tbShell("tb-dash",_tbDashboard())');
    app.run("_tbQuery='pricing'");
    const found=app.run('_tbSearchScreen()');
    app.run("_tbQuery='zzzz'");
    const none=app.run('_tbSearchScreen()');
    const q=app.run('_tbHydrateQueue');
    let out=dash+found+none;
    q.forEach(x=>{ out=out.replace(new RegExp('(id="'+x.id+'"[^>]*>)'),'$1'+String(x.text).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))); });
    return out;
  },

  'the board — the tray and the week':()=>tbWeekFragment(false),
  // SESSION 2, P1.6: the week BY PERSON has its own fragment, measured at
  // the widths that draw it. It is never drawn on a phone (_tbCalendar
  // guards it with !_tbIsPhone()), and at 420 the harness -- which cannot
  // know the viewport -- rendered it anyway, crushing a locked gate's title
  // in a 34px day column: a state the app never reaches, measured.
  'the board — the week by person':()=>({widths:[1900,1280,800],html:tbWeekFragment(true)}),

  'the board — the shortcut list and the move sheet':()=>{
    const app=loadApp({
      files:['js/shared.js','js/auth.js','js/theboard.js'],currentPage:'tb-calendar',
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}
    });
    app.run("session={uid:'u-ammar',u:'ammar',name:'Ammar',role:'owner',email:'ammar@groovy.op'}");
    app.run("userProfiles=[{uid:'u-ammar',username:'ammar',displayName:'Ammar'}]");
    app.run("tbLists=[];tbLoaded=true;_tbLoadErrors=[];tbConfig=null");
    app.run("tbItems=[tbDecodeItem({id:'i1',title:'Shoot 2 — knit + outerwear + henley + washed',status:'open',visibility:'shared',ownerUid:'u-ammar',assigneeUids:['u-ammar'],date:'2026-10-16'})]");
    app.run('_tbHelpOpen=true;_tbMoveId="i1";_tbHydrateQueue=[]');
    const help=app.run('_tbHelpOverlay()');
    const sheet=app.run('_tbMoveSheet()');
    const q=app.run('_tbHydrateQueue');
    let out=help+sheet;
    q.forEach(x=>{ out=out.replace(new RegExp('(id="'+x.id+'"[^>]*>)'),'$1'+String(x.text).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))); });
    // Both backdrops are position:fixed;inset:0 in the app, so side by
    // side each would report every control under the other as covered --
    // the documented false hit. The CARDS are what is being measured, so
    // the backdrops are laid out in flow here and nothing else changes.
    return '<style>.tb-help,.tb-sheet{position:relative;inset:auto;margin-bottom:12px}</style>'+out;
  },

  // Board Settings, open (P0.4), as an owner sees it after a Preview: the
  // seed's longest real summary AND an error line, since both can show.
  // Measured at every width: at 420 the card is a sheet over the page.
  'the board — settings and a seed result':()=>{
    const app=tbBoardApp('tb-dash');
    // P2: the admin sections -- a marker whose name is the longest the
    // field takes, and a pinned item with a long real title.
    app.run("tbConfig={markers:[{label:'launch',date:'2026-10-30'},{label:'Founders to Islamabad; Ammar remote 1-5',date:'2026-11-01'}]};"
      +"tbItems=[tbDecodeItem({id:'p1',title:'Restock order #2 placed (on 9 days of sell-through)',status:'open',visibility:'shared',"
      +"pinned:true,date:'2026-11-09',ownerUid:'u-must',assigneeUids:['u-must']})]");
    app.run("_tbSettingsOpen=true;_tbHydrateQueue=[];_tbSeedState={busy:false,dry:true,error:'Refused — the seed function answered 403: only a Board owner may run it.',"
      +"result:tbSeedSummary({created:40,alreadySeeded:2,listCreated:true,profilesCreated:['afnan','daniyal','mustafa'],skippedUsers:['saim'],"
      +"skippedItems:['Saim: lookbook retouch — every hero frame','Saim: size-chart graphics'],listMembersAdded:['saim'],markersWritten:true,"
      +"deletedSince:['Shoot 2: knit + outerwear + henley + washed (Oct 15–16)'],"
      +"peopleAdded:[{title:'Launch rehearsal: theme preview, stock count, CSR scripts, courier',who:['saim']}]},true)}");
    return tbFillSlots(app,app.run('_tbSettingsOverlay()'));
  },

  // A date picker OPEN (P1.7): the vendored flatpickr, drawn inline so the
  // probe can see it, restyled by css/main.css -- so main.css is linked
  // AGAIN after flatpickr's own sheet, the order index.html uses. A marker
  // day and the picked day are both on screen; both themes.
  'the board — a date picker, open':()=>{
    const fs=require('fs');
    const js=fs.readFileSync(path.join(ROOT,'assets/vendor/flatpickr-4.6.13.min.js'),'utf8');
    return '<link rel="stylesheet" href="/assets/vendor/flatpickr-4.6.13.min.css">'
      +'<link rel="stylesheet" href="/css/main.css">'
      +'<div class="tb-pane" style="max-width:380px"><div class="tb-prop"><span class="tb-proplabel">Date</span>'
      +'<input id="fp" data-tb-fp class="tb-qadate" value="2026-10-20"></div></div>'
      +'<script>'+js.replace(/<\/script/gi,'<\\/script')+'<\/script>'
      +'<script>flatpickr(document.getElementById("fp"),{inline:true,dateFormat:"Y-m-d",altInput:true,altFormat:"D j M Y",'
      +'altInputClass:"tb-qadate tb-fpalt",locale:{firstDayOfWeek:1},defaultDate:"2026-10-20",'
      +'onDayCreate:function(d,s,fp,el){var t=fp.formatDate(el.dateObj,"Y-m-d");'
      +'if(t==="2026-10-30"){el.classList.add("tb-fp-marker");el.title="launch";}}});<\/script>';
  },

  // The calendar with ONE FACE CHOSEN and a day OPENED past its cap (P1.6):
  // four of Ammar's items on the 25th, so the day carries "Show less" and
  // every pill it was hiding.
  'the board — calendar, a face chosen and a day opened':()=>{
    const app=tbBoardApp('tb-calendar');
    app.run("_tbCalAnchor='2026-10-15';_tbCalView='month';_tbCalFilters={scope:'all',person:'u-ammar',list:'',lane:'',color:'',hideDone:false};_tbCalMore='2026-10-25'");
    app.run("tbItems=[" +
      "tbDecodeItem({id:'a',title:'ALL ASSETS IN — including website UI assets',date:'2026-10-25',kind:'gate',locked:true,lockedBy:'u-ammar',status:'open',ownerUid:'u-ammar',assigneeUids:['u-ammar'],visibility:'shared',listId:'l1'})," +
      "tbDecodeItem({id:'c',title:'November runbook signed: restock triggers, daily report, cash authority',date:'2026-10-25',kind:'gate',status:'open',ownerUid:'u-must',assigneeUids:['u-must','u-ammar'],visibility:'shared',listId:'l1'})," +
      "tbDecodeItem({id:'d',title:'Ad copy + headlines',date:'2026-10-25',status:'open',ownerUid:'u-ammar',assigneeUids:['u-ammar'],visibility:'shared',listId:'l1'})," +
      "tbDecodeItem({id:'e',title:'done already',date:'2026-10-25',status:'done',ownerUid:'u-ammar',assigneeUids:['u-ammar'],visibility:'shared'})," +
      "tbDecodeItem({id:'f',title:'LAUNCH',date:'2026-10-30',kind:'gate',locked:true,lockedBy:'u-ammar',status:'open',ownerUid:'u-ammar',assigneeUids:['u-ammar'],visibility:'shared',listId:'l1'})," +
      "tbDecodeItem({id:'m',title:'Mustafa only — hidden by the face',date:'2026-10-26',status:'open',ownerUid:'u-must',assigneeUids:['u-must'],visibility:'shared'})]");
    app.run('_tbHydrateQueue=[]');
    return tbFillSlots(app,app.run('_tbCalendar()'));
  },

  // The DASHBOARD BESIDE THE PANE (P1.5 + P1.4). Its two columns sit side by
  // side while .tb-main is wide, and STACK (a container query, not a media
  // query) once the pane leaves it under 720px -- at 1100 here. The pane is
  // laid out at full height, as in the frame fragment, so nothing is
  // "covered" for sitting below its own scroll. Below 1024 the pane is an
  // overlay on purpose, so narrower widths would measure it covering.
  // The same, on a TABLET, where the pane is a fixed overlay and the frame
  // must stay two columns. An unscoped three-column rule reserved an empty
  // 380px track there and left the list 116px wide at 800 (review of
  // d38b96c). The overlay itself is hidden: it covers the page by design,
  // and this measures the frame under it.
  // The RAIL with more lists than fit, on a short screen (review of
  // f256c83). The lists are meant to scroll INSIDE their group while the
  // nav above and the foot below stay put; with the nav allowed to shrink,
  // a long list squeezed it and Calendar and Inbox sat under the lists.
  // Only >=1440 shows lists in the rail, and a short window is the case.
  'the board — the rail with many lists, on a short screen':()=>{
    const app=tbBoardApp('tb-lists');
    app.run("tbLists=[];for(var i=0;i<20;i++)tbLists.push({id:'l'+i,title:'Capsule list number '+(i+1),kind:i%2?'shared':'private',"
      +"adminUid:'u-ammar',memberUids:['u-ammar'],color:'moss',sort:i});tbItems=[];_tbListId=null");
    app.run("_tbHydrateQueue=[]");
    const out=tbFillSlots(app,app.run("_tbShell('tb-lists','<div class=\"tb-empty\">x</div>','')"));
    return {widths:[1900],heights:[700],html:out};
  },

  'the board — the Dashboard with the pane open, on a tablet':()=>{
    const app=tbBoardApp('tb-dash');
    app.run("_tbOpenItemId='a'");
    app.run("tbItems=[" +
      "tbDecodeItem({id:'a',title:'Hyderabad supplier in Karachi: lock sample date + bulk date (bulk must land by Oct 24)',status:'open',kind:'gate',visibility:'shared',ownerUid:'u-afnan',assigneeUids:['u-ammar','u-afnan'],date:'2020-01-20',listId:'l1'})," +
      "tbDecodeItem({id:'b',title:'Walika visit → Jibran procures → dye orders placed (200 kg MOQ per shade)',status:'open',visibility:'shared',ownerUid:'u-afnan',assigneeUids:['u-ammar'],date:_tbToday(),listId:'l1'})]");
    app.run("_tbHydrateQueue=[]");
    const body=app.run('_tbDashboard()');
    const out=tbFillSlots(app,app.run("_tbShell('tb-dash',"+JSON.stringify(body)+",_tbDrawer())"));
    return {widths:[800],html:'<style>.tb-drawer{display:none!important}</style>'+out};
  },

  'the board — the Dashboard beside the pane':()=>{
    const app=tbBoardApp('tb-dash');
    app.run("_tbOpenItemId='a'");
    app.run("tbItems=[" +
      "tbDecodeItem({id:'a',title:'Hyderabad supplier in Karachi: lock sample date + bulk date (bulk must land by Oct 24)',status:'open',kind:'gate',locked:true,lockedBy:'u-afnan',visibility:'shared',ownerUid:'u-afnan',assigneeUids:['u-ammar','u-afnan','u-must'],date:'2020-01-20',listId:'l1',commentCount:12,steps:[{id:'1',title:'call the supplier',done:true},{id:'2',title:'confirm the sample date in writing',done:false}]})," +
      "tbDecodeItem({id:'b',title:'Walika visit → Jibran procures → dye orders placed (200 kg MOQ per shade)',status:'open',visibility:'shared',ownerUid:'u-afnan',assigneeUids:['u-ammar'],date:_tbToday(),listId:'l1'})," +
      "tbDecodeItem({id:'c',title:'Denim bulk lands → Mustafa QC',status:'open',kind:'gate',visibility:'shared',ownerUid:'u-ammar',assigneeUids:['u-ammar','u-must'],date:null,listId:'l1'})," +
      "tbDecodeItem({id:'h',title:'Handed to Daniyal: the lookbook captions',status:'open',visibility:'shared',ownerUid:'u-ammar',assigneeUids:['u-dani'],date:_tbDayAdd(_tbToday(),3)})]");
    app.run("_tbHydrateQueue=[]");
    const body=app.run('_tbDashboard()');
    const out=tbFillSlots(app,app.run("_tbShell('tb-dash',"+JSON.stringify(body)+",_tbDrawer())"));
    return {widths:[1900,1280,1100],html:'<style>.tb-drawer{max-height:none;position:static}</style>'+out};
  },

  'the board — shell and rail':()=>{
    const app=loadApp({
      files:['js/shared.js','js/auth.js','js/theboard.js'],currentPage:'tb-dash',
      session:{uid:'uid-ammar',u:'ammar',name:'Ammar',role:'owner',
               title:'Co-founder',email:'ammar@groovy.op'},
      // js/auth.js reads localStorage at load time (the remembered user).
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}
    });
    // js/auth.js declares `session` at top level, so it CLOBBERS the
    // harness's session option when it loads. Set it after, the way every
    // logic suite does -- without this the fragment renders the module's
    // "you do not have access" message and measures a single div, which
    // passes every check while proving nothing.
    app.run("session={uid:'uid-ammar',u:'ammar',name:'Ammar',role:'owner',email:'ammar@groovy.op'}");
    // Session 2, P1.2: the rail as the team will see it -- LOADED, with a
    // count on every entry, an open list, a list whose title is too long
    // for the rail, and the inbox count the listener paints. Measured at a
    // tablet width too, where the rail is 56px and icon-only.
    app.run("tbLoaded=true;_tbLoadErrors=[];tbConfig={markers:[]};_tbListId='l1'");
    app.run("tbLists=[{id:'l1',title:'Winter Drop 2027',kind:'shared',adminUid:'uid-ammar',memberUids:['uid-ammar']},"+
      "{id:'l2',title:'Denim sampling, trims and the Karachi supplier follow-ups',kind:'private',adminUid:'uid-ammar',memberUids:['uid-ammar']},"+
      "{id:'l3',title:'Studio',kind:'private',adminUid:'uid-ammar',memberUids:['uid-ammar']}]");
    app.run("tbItems=[{id:'a',title:'x',status:'open',visibility:'shared',ownerUid:'uid-ammar',assigneeUids:['uid-ammar'],date:'2020-01-01',listId:'l1'},"+
      "{id:'b',title:'y',status:'open',visibility:'shared',ownerUid:'uid-ammar',assigneeUids:['uid-ammar'],date:_tbToday(),listId:'l2'},"+
      "{id:'c',title:'z',status:'open',visibility:'shared',ownerUid:'uid-ammar',assigneeUids:['uid-ammar'],date:null,listId:'l2'}]");
    app.run("_tbHydrateQueue=[]");
    let out=app.run("_tbShell('tb-lists','<div class=\"tb-empty\"><div class=\"tb-empty-h\">content</div></div>')");
    app.run('_tbHydrateQueue').forEach(x=>{
      out=out.replace(new RegExp('(id="'+x.id+'"[^>]*>)'),'$1'+String(x.text).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c])));
    });
    out=out.replace('id="tb-rail-n"></span>','id="tb-rail-n">12</span>');
    return {widths:[1900,1280,800,420],html:out};
  },
  'profile page (owner, mixed profiles)':()=>{
    const app=loadApp({
      files:['js/boards.js','js/profile.js'],currentPage:'profile',
      session:{uid:'uid-afnan',u:'afnan',name:'Afnan',role:'owner',
               title:'Co-founder',email:'afnan@groovy.op'},
      globals:{getDocs:async()=>({docs:[{id:'uid-afnan',data:()=>({
        uid:'uid-afnan',username:'afnan',displayName:'Afnan',
        jobTitle:'Co-founder',department:'Operations',nameColor:'#7B1F2A'})}]})}
    });
    return app.run('loadProfiles(true)').then(()=>{
      let html=app.run('renderProfilePage()');
      // Longest real names in USER_DEFS, so the measurement is the worst case.
      ['Afnan','Ammar','Mustafa','Uzaib'].forEach((n,i)=>{
        html=html.replace(new RegExp('(id="prof-dir-n-'+i+'"[^>]*>)'),'$1'+n);
        html=html.replace(new RegExp('(id="prof-dir-s-'+i+'"[^>]*>)'),
          '$1Printing &amp; Embellishments');
      });
      return html;
    });
  },
  // A 280px column with a 2-up grid of thumbnails and wrapping labels —
  // precisely the shape that crushed the Profile directory. Rendered inside
  // a stand-in for the canvas wrap, since the real one is position:fixed.
  'boards — Unsorted tray':()=>{
    const app=loadApp({files:['js/boards.js']});
    app.run(`_editBoard={id:'b1',zoom:1,panX:0,panY:0,visibility:'shared',ownerUid:'u1',title:'T'}`);
    app.run(`_boardsTrayOpen=true`);
    app.run(`_editUnsorted=[
      {id:'u1',kind:'text',text:'A note with a fairly long first line that has to wrap somewhere'},
      {id:'u2',kind:'file',fileName:'winter-sequence-2026-techpack-final-v3.pdf',fileSize:2400000},
      {id:'u3',kind:'link',linkUrl:'https://www.pinterest.com/pin/1234567890123456789/',linkTitle:'Wide leg washed denim with a raw hem, styled for the winter drop lookbook',linkSite:'Pinterest',text:'Saved from a stylist board — the wash and the rise we want for the next run'},
      {id:'u4',kind:'file',fileName:'a.pdf'},
      {id:'u5',kind:'cards',name:'FABRIC & TRIMS FOR WINTER · 12 cards',
        cards:[{id:'c1',type:'column',title:'FABRIC & TRIMS FOR WINTER'}]},
      {id:'u6',kind:'cards',name:'Table',cards:[{id:'c2',type:'table'}]},
      {id:'u7',kind:'cards',name:'Launch checklist',cards:[{id:'t1',type:'todo',title:'Launch checklist for the winter drop',
        items:[{text:'Trace the pattern for every size in the bundle',done:true},{text:'Cut'},{text:'Bundle'},{text:'Print'},{text:'Stitch'},{text:'QC'}]}]},
      {id:'u8',kind:'cards',name:'Colour',cards:[{id:'w1',type:'swatch',hex:'#F2E6C9'}]},
      {id:'u9',kind:'cards',name:'Denim · 3 cards',cards:[{id:'k',type:'column',title:'Denim washes and trims for the drop'},
        {id:'k1',type:'text',text:'Stone wash, medium blue',columnId:'k',y:10},
        {id:'k2',type:'swatch',hex:'#1F3A5F',columnId:'k',y:20},
        {id:'k3',type:'todo',items:[{text:'order rivets'}],columnId:'k',y:30},
        {id:'k4',type:'text',text:'Acid wash test',columnId:'k',y:40}]}
    ]`);
    let html=app.run('_boardsTrayHTML(true)');
    app.run('_boardsTrayHydrate()');
    // Same reason as above: hydration goes into the harness's stub nodes, so
    // the labels are written in here for the measurement.
    ['A note with a fairly long first line that has to wrap somewhere',
     'winter-sequence-2026-techpack-final-v3.pdf','example.test','a.pdf',
     'FABRIC & TRIMS FOR WINTER · 12 cards','Table','Launch checklist','Colour','Denim · 3 cards'].forEach((t,i)=>{
      html=html.replace(new RegExp('(id="board-tray-l-'+i+'"[^>]*>)'),'$1'+t);
    });
    // The previews' text slots, filled the same way (the builder says what
    // goes where, so this cannot drift from the hydrate).
    JSON.parse(app.run('JSON.stringify(_editUnsorted.map((u,i)=>{const p=_boardsTrayPreview(u,i);return p?p.texts:[];}))'))
      .forEach((texts,i)=>texts.forEach((t,k)=>{
        const esc=String(t).replace(/&/g,'&amp;').replace(/</g,'&lt;');
        html=html.replace(new RegExp('(id="board-tray-p-'+i+'-'+k+'"[^>]*>)'),'$1'+esc);
      }));
    // The tray is position:absolute against the canvas wrap; give it one.
    return Promise.resolve(
      '<div style="position:relative;height:1400px;width:100%">'+html+'</div>');
  },
  /* ── THE UNSORTED PEEK ZONE ──────────────────────────────────────────
     Built by _boardsStashZone only while a card is being dragged and the
     tray is shut, so the probe cannot reach it through the module — it is
     composed here from the same markup that function writes. Worth
     measuring because its whole job is to be READ mid-gesture: the idle
     label is --muted on --surface and the armed one is --text on --hover,
     and both have to hold in either theme. */
  /* The drag ghost. It is built with createElement at drag time, so no
     fragment can render the REAL builder — what is measured here is the
     CSS, and the class names are pinned on the other side by
     tests/boards.test.js, which asserts the builder emits exactly these.
     That is the same division the trash ramp uses: the colours are this
     probe's, the mechanism is the suite's.

     The picture is a solid WHITE stand-in, so ink that stops reading over
     a light photograph shows up rather than hiding behind a dark sample.
     Each ghost is given its own left/top because the real thing is
     position:fixed and they would otherwise stack at 0,0 and report each
     other as covering — the documented false hit. */
  /* The RAIL's drag ghost — the card each placing tool will drop, at the
     board's zoom. Drawn at zoom 1 with the real birth sizes, so what is
     measured is the footprint a drop really lands. Same division as the
     tray ghost: the CSS is this probe's, the class names and the sizes are
     pinned in tests/boards.test.js against _boardsNewCardSize.

     Each is position:fixed with its own left/top, because that is what the
     real one is and they would otherwise stack at 0,0 and report each
     other as covering — the documented false hit. */
  /* The selection rail with its counts. The button is built inside
     _boardsRenderRail's own map, so this renders the real rail through the
     real module rather than a hand-written copy — which also makes it the
     only place that can check a ZERO paints no badge at all.

     The badge chip is var(--red) with var(--on-dark) ink: both invert
     together, which is the documented correct pair, and this fragment is
     what proves it rather than the arithmetic. */
  'boards — the selection rail counts':()=>{
    const app=loadApp({files:['js/boards.js']});
    app.run(`_editBoard={id:'b1',title:'T',ownerUid:'u1',visibility:'shared',zoom:1,panX:0,panY:0};
      moodBoards=[{id:'b1',ownerUid:'u1',visibility:'shared',title:'T',cards:[]}];
      _editConnectors=[];_boardsConnSel=null;_boardsDrawOn=null;
      _boardsComments=[{id:'m1',cardId:'a'},{id:'m2',cardId:'a'},{id:'m3',cardId:'a',resolved:true}];
      _editCards=[{id:'a',type:'text',x:0,y:0,w:220,h:100,
         labels:[{t:'See this',c:'green'},{t:'Fabric',c:'blue'}],
         reactions:{'👍':['u1','u2'],'🔥':['u3']}},
        {id:'z',type:'text',x:300,y:0,w:220,h:100}];`);
    const rail=who=>{
      app.run(`_boardsSelection=new Set(['${who}'])`);
      const items=JSON.parse(app.run(`JSON.stringify(_boardsRailItems().filter(i=>i&&i.act))`));
      return items.map(it=>
        '<button class="rail-btn" data-act="'+it.act+'" title="'+it.label+'">'+
        '<span class="rail-glyph">•</span><span>'+it.label+'</span>'+
        (it.count?'<span class="board-rail-badge">'+(it.count>99?'99+':it.count)+'</span>':'')+
        '</button>').join('');
    };
    return Promise.resolve({widths:[1900,1280],html:
      '<div style="display:flex;gap:24px;align-items:flex-start">'+
      '<div class="board-rail" style="position:relative">'+rail('a')+'</div>'+
      '<div class="board-rail" style="position:relative">'+rail('z')+'</div>'+
      '</div>'});
  },
  'boards — the rail drag ghost':()=>{
    const G=(x,y,w,h,type,inner)=>
      '<div class="board-rail-ghost card type-'+type+'" style="left:'+x+'px;top:'+y+'px;'+
        'width:'+w+'px;height:'+h+'px;font-size:15px">'+
        '<div class="ghost-in">'+inner+'</div></div>';
    const head=(name)=>'<div class="ghost-head"><div class="ghost-name">'+name+'</div>'+
      '<div class="ghost-sub">0 cards</div></div>';
    let cells='';for(let i=0;i<12;i++)cells+='<div class="ghost-cell"></div>';
    return Promise.resolve(
      '<div style="position:relative;height:640px">'+
      G(30,40,220,100,'text','<div class="ghost-ph">Double-click to type…</div>')+
      G(280,40,170,120,'link','<div class="ghost-field">Enter a link URL</div>')+
      G(480,40,240,170,'todo',
        '<div class="ghost-row"><div class="ghost-check"></div>'+
        '<div class="ghost-item">To-do</div></div>'+
        '<div class="ghost-ph">Add a task…</div>')+
      G(760,40,340,136,'board','<div class="ghost-spine"></div>'+
        '<div class="ghost-info"><div class="ghost-name">New board</div>'+
        '<div class="ghost-sub">PRIVATE</div></div>')+
      G(30,240,440,58,'heading','<div class="ghost-band">Section title</div>')+
      G(500,240,280,160,'column',head('New Column')+
        '<div class="ghost-panel">Drag cards here</div>')+
      G(810,240,360,200,'table','<div class="ghost-grid">'+cells+'</div>')+
      G(30,330,440,320,'frame',head('New Frame')+'<div class="ghost-panel"></div>')+
      '</div>');
  },
  'boards — the drag ghost':()=>{
    const WHITE="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='8'%3E%3Crect width='8' height='8' fill='%23fff'/%3E%3C/svg%3E";
    const ghost=(x,y,inner,label)=>
      '<div class="board-tray-ghost" style="left:'+x+'px;top:'+y+'px">'+
        '<div class="board-tray-ghost-pic">'+inner+'</div>'+
        '<div class="board-tray-ghost-label">'+label+'</div>'+
      '</div>';
    const badge=w=>'<div class="board-tray-ghost-badge">'+w+'</div>';
    return Promise.resolve(
      '<div style="position:relative;height:420px">'+
      // A photograph, with the name under it.
      ghost(90,110,'<img src="'+WHITE+'" alt="">','Model REF 1')+
      // No picture: the word carries it, on the default --soft box.
      ghost(260,110,badge('COLUMN'),'FABRIC &amp; TRIMS FOR WINTER')+
      ghost(430,110,badge('PDF'),'winter-sequence-2026-techpack-final-v3.pdf')+
      // A board with no cover paints its own literal colour, with the ink
      // _boardsInkOn computes — light and dark case, both measured.
      ghost(600,110,'<div class="board-tray-ghost-badge" style="background:#1A1A2E;color:#fff;width:100%;height:100%;display:flex;align-items:center;justify-content:center">W</div>','WINTER DUMP 2K27')+
      ghost(770,110,'<div class="board-tray-ghost-badge" style="background:#F2E8C9;color:#111;width:100%;height:100%;display:flex;align-items:center;justify-content:center">D</div>','DENIM DUMP 2K27')+
      '</div>');
  },
  'boards — the Unsorted peek zone':()=>{
    const zone=on=>'<div style="position:relative;height:170px;width:100%;'+
      'background:var(--bg);border:1px solid var(--border);margin-bottom:10px">'+
      '<div class="board-stash-zone'+(on?' panel-drop':'')+'">'+
      '<span class="board-stash-zone-label">Unsorted</span></div></div>';
    return Promise.resolve(zone(false)+zone(true));
  },
  // Cards carrying every piece of chrome at once — the shape QA reported
  // twice: a label and a reaction row stealing the body's height until the
  // sub-board card's own title was gone, and a file card whose Open and
  // Download buttons sit inside a body that is also a drag handle. The
  // hit-test is the real value here: these two buttons are the exact
  // pattern (a control inside a drag surface) that made the delete X inert.
  // A column and its children: the derived layout, measured. Guards the
  // geometry (nothing clipped out of view, every control reachable) and
  // the header strip, which is the only interactive part of the container.
  //
  // What it does NOT prove, checked by deliberately removing the rule: the
  // column's `pointer-events:none`. The children are painted ABOVE the
  // column as later siblings, so elementFromPoint reaches them either way.
  // That rule is there so panning and marquee-select work THROUGH the
  // column's background, which is behaviour no layout measurement sees.
  // The store category chips — the control Afnan reported as unreadable in
  // dark mode, and the shape the same bug took in eight other files.
  // Store Accounts (js/store-accounts.js): the KPI tiles, the alert strip,
  // the ledger toolbar and the books table with a running balance, the
  // vendor profile, the consumables grid and the purchase form. The table
  // is allowed to scroll sideways inside its own wrapper on a phone (the
  // Marketing rule), so the table fragments opt out of 420px, where the
  // probe would read a row scrolled out of the wrapper as covered; the
  // tiles and the form are measured at every width.
  'store accounts — ledger, vendor, consumables':()=>{
    const {app,seed}=_acctFixture();
    seed(app);
    app.run("currentPage='acct-ledger';_acctView='cash';_acctPeriod={preset:'all'}");
    const ledger=app.run("_acctPageHead('acct-ledger')+_acctLedgerPage()");
    app.run("_acctVendorId='thread';_acctVendorTab='aging';currentPage='acct-vendor'");
    const vendor=app.run("_acctVendorPage()");
    // the Runners and Categories cards on the Vendors tab, and a page of each
    const cards=app.run("_acctRunnersCard()+_acctCategoriesCard()");
    const pages=app.run("(()=>{_acctCategoryId=_acctCategoryStats()[0].name;_acctRunnerId=_acctRunners()[0];return _acctCategoryPage()+_acctRunnerPage();})()");
    const m=app.run('_acctThisMonth()');
    const logs=[{date:m+'-01',qty:45,residual:5,byName:'Raees'},{date:m+'-02',qty:45,residual:7,byName:'Raees',note:'late delivery'}];
    const cons=app.run(`(()=>{const v=_acctVendor('gas');return '<div class="card" style="padding:0;overflow:hidden">'+_acctConsGrid(v,'${m}',${JSON.stringify(logs)})+_acctConsFoot(v,'${m}',${JSON.stringify(logs)})+'</div>';})()`);
    return Promise.resolve({widths:[1900,1280],html:ledger+vendor+cards+pages+cons});
  },
  'store accounts — tiles, alerts and the purchase form':()=>{
    const {app,seed}=_acctFixture();
    seed(app);
    app.run("currentPage='acct-ledger';_acctModal=function(t,b,f){window.__cap={t,b,f};}");
    const tiles=app.run("_acctPageHead('acct-ledger')+(()=>{const b=_acctBalances();const f=_acctOpenFloats();return '<div class=\"acct-tiles\">'+ACCT_ACCOUNTS.map(a=>_acctTile(a.label,b[a.key])).join('')+_acctTile('Owed to vendors',_acctTotalPayables(),{danger:true,sub:'₨5,000 overdue'})+_acctTile('With runners',f.reduce((s,x)=>s+x.left,0),{danger:true,sub:'1 open float'})+'</div>'+_acctAlerts(f);})()");
    app.run("window.acctForm('purchase',{vendorId:'thread'})");
    app.run("_acctFormLines=[{itemCode:'TH1',desc:'Thread white 40/2',qty:'12',unit:'cone',rate:'210',hint:'Last bought @ ₨210 on 01 Sep 26 from Karachi Thread House · in stock now: 20 cone'},{itemCode:'',desc:'Rickshaw to Shershah',qty:'1',unit:'',rate:'300',hint:''},_acctNewLine()]");
    const body=app.run('window.__cap.b');
    // The REAL row (`_acctLineHTML`), placeholders included — a hand-rolled copy
    // here once measured a shorter placeholder than the one that shipped.
    const lines=app.run("_acctFormLines.map((l,i)=>_acctLineHTML(l,i)).join('')");
    // max-height:none — the real modal is a 92dvh scroll box, and a control
    // scrolled out of its body reads as "covered by the foot" (the documented
    // false hit); it flipped between passing and failing with font timing
    const modal=(b)=>'<div class="acct-modal" style="position:static;max-width:720px;margin-top:14px;max-height:none"><div class="acct-modal-head"><span>Record purchase</span><button class="acct-x">×</button></div><div class="acct-modal-body">'+b+'</div><div class="acct-modal-foot"><button class="btn-outline">Cancel</button><button class="btn-primary" style="width:auto;margin:0;padding:10px 18px">Record purchase</button></div></div>';
    // the same form opened for a service vendor: Expense mode, the stock block hidden
    app.run("window.acctForm('purchase',{vendorId:'net'})");
    const expBody=app.run('window.__cap.b');
    // and the payment form with its third Paid-from chip, OTHER, selected —
    // the hint under it is shown, since the chip is what reveals it
    app.run("window.acctForm('payment',{vendorId:'thread'})");
    const payBody=(app.run('window.__cap.b')||'').replace('class="acct-chipbtn on" data-v="cash"','class="acct-chipbtn" data-v="cash"').replace('class="acct-chipbtn" data-v="other"','class="acct-chipbtn on" data-v="other"').replace('id="f-acc-hint" style="font-size:13px;color:var(--muted);margin-top:4px;display:none"','id="f-acc-hint" style="font-size:13px;color:var(--muted);margin-top:4px;display:block"');
    // the same form with NO vendor: "Paid to" shown, the vendor select and the
    // On-credit chip hidden, the ₨1,000 photo rule under the label
    app.run("window.acctForm('purchase',{category:'Maintenance & repairs',desc:'Fan rewiring, cutting hall',amount:900})");
    const noVendorBody=app.run('window.__cap.b');
    // and settling with a runner who spent over the float, Other selected
    app.run("window.acctForm('runner_pay',{person:'Abbas'})");
    const settleBody=(app.run('window.__cap.b')||'').replace('class="acct-chipbtn on" data-v="cash"','class="acct-chipbtn" data-v="cash"').replace('class="acct-chipbtn" data-v="other"','class="acct-chipbtn on" data-v="other"').replace('id="f-acc-hint" style="font-size:13px;color:var(--muted);margin-top:4px;display:none"','id="f-acc-hint" style="font-size:13px;color:var(--muted);margin-top:4px;display:block"');
    const form=modal(body.replace('<div id="acct-lines"></div>','<div id="acct-lines">'+lines+'</div>'))+modal(expBody)+modal(payBody)+modal(noVendorBody)+modal(settleBody);
    return Promise.resolve(tiles+form);
  },
  // Warehouse sales — the Accounts section on Umair's page (js/warehouse-
  // sales.js): the tiles and the list as he reads them on his phone at the
  // warehouse, the new-sale form with every branch showing (a bill
  // attached, search hits, a catalog line, a line whose price was changed
  // and one not in the catalog, a discount, pay later with its due date) and
  // one sale opened. The list is flex cards, not a table, precisely so it
  // holds at 420px — so this runs at every width.
  'warehouse sales — the Accounts list, the new-sale form and a sale':()=>{
    const LS={getItem:()=>null,setItem(){},removeItem(){}};
    const app=loadApp({files:['js/store.js','js/store-accounts.js','js/fulfillment.js','js/warehouse-sales.js'],currentPage:'fulfillment',globals:{localStorage:LS,auth:{currentUser:null}}});
    const pad=n=>String(n).padStart(2,'0');
    const day=n=>{const d=new Date();d.setDate(d.getDate()-n);return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());};
    const bill='https://res.cloudinary.com/deww4lpym/image/upload/v1/so0334.jpg';
    const L=(t,v,sku,q,p,o)=>Object.assign({title:t,variant:v,sku,code:sku.split('-')[0],qty:q,price:p,total:q*p,catalogPrice:p},o||{});
    const S=(id,o)=>Object.assign({_id:id,orderNo:id,date:day(0),customerName:'Walk-in',customerPhone:'03001112222',lines:[L('EFFORTLESS TEE | DEEP BLUE','Mint Green / M','GP092-M',1,3490)],qtyTotal:1,subtotal:3490,discount:0,discountPct:0,total:3490,terms:'paid',paidVia:'cash',dueDate:null,status:'active',needsReview:false,reviewFlags:[],billUrl:bill,billKind:'image',createdAt:1,createdByName:'Umair'},o||{});
    const sales=[
      S('SO0334',{customerName:'Sheikh Bilal (Rare Project)',customerPhone:'03009225227',terms:'later',paidVia:null,dueDate:day(-7),note:'Awaiting Payment'}),
      S('SO0335',{customerName:'Ayesha Khan',lines:[L('EFFORTLESS TEE | DEEP BLUE','Mint Green / L','GP092-L',2,3490),L('LIVE IN PANTS | CHARCOAL','Charcoal / 32','GLP004-32',1,4990)],qtyTotal:3,subtotal:11970,discount:1197,discountPct:10,total:10773,paidVia:'bank'}),
      S('SO0321',{date:day(12),customerName:'Muhammad Abdullah Siddiqui, for the Karachi Streetwear Collective pop-up at Dolmen Mall Clifton',terms:'later',paidVia:null,dueDate:day(3),total:21940,subtotal:21940,qtyTotal:6}),
      S('SO0330',{date:day(2),customerName:'Hamza',needsReview:true,reviewFlags:['price changed on 1 article'],lines:[L('EFFORTLESS TEE | CLOUD','White / M','GP090-M',1,3000,{catalogPrice:3290,priceEdited:true})],subtotal:3000,total:3000}),
      S('SO0310',{date:day(9),customerName:'Bilal',status:'void',voidReason:'entered twice',voidedBy:'umair',voidedByName:'Umair',voidedAt:Date.now()}),
      // a bill recorded again over a voided entry: its history is drawn
      S('SO0340',{date:day(1),customerName:'Zainab',priorVoids:[{date:day(1),customerName:'Zainab',customerPhone:'03001112222',total:10470,qtyTotal:3,createdAt:Date.now()-7200000,createdByU:'umair',createdByName:'Umair',voidedAt:Date.now()-3600000,voidedBy:'umair',voidedByName:'Umair',voidReason:'the bill says one tee, not three — entered the quantity wrong',billUrl:bill}]})
    ];
    const catalog=[
      {id:'v1',sku:'GP092-M',title:'EFFORTLESS TEE | DEEP BLUE',variant:'Mint Green / M',price:3490,status:'active'},
      {id:'v2',sku:'GP092-L',title:'EFFORTLESS TEE | DEEP BLUE',variant:'Mint Green / L',price:3490,status:'active'},
      {id:'v3',sku:'GP092-XL',title:'EFFORTLESS TEE | DEEP BLUE',variant:'Mint Green / XL',price:3490,status:'active'}
    ];
    app.run("session={uid:'u-umair',u:'umair',name:'Umair',role:'fulfillment',email:'umair@groovy.op'}");
    app.run(`whSales=${JSON.stringify(sales)};_whsSort();whSalesLoaded=true;_whsCatalog=${JSON.stringify(catalog)};_whsCatalogAt=Date.now();_fulfillSection='accounts';1`);
    const page=app.run('renderFulfillmentPage()');
    // the form, as the modal would draw it
    app.run("window.whsNewSale()");
    app.run(`_whsDraft.bill={url:'${bill}',kind:'image',name:'so0334.jpg'};_whsDraft.discMode='pct';_whsDraft.terms='later';`+
      `_whsDraft.lines=[whsLineFromVariant(_whsCatalog[0]),Object.assign(whsLineFromVariant(_whsCatalog[1]),{qty:'2',price:'3200'}),Object.assign(whsManualLine(),{title:'B-stock hoodie, washed black',price:'1500'})];1`);
    app.el('whs-q').value='GP092';
    app.run('_whsPaintSearch()');
    const hits=app.el('whs-results').innerHTML;
    const body=app.run('_whsFormHTML()')
      .replace('<div id="whs-results" class="whs-results"></div>','<div id="whs-results" class="whs-results">'+hits+'</div>')
      .replace('class="acct-chipbtn" data-v="pct"','class="acct-chipbtn on" data-v="pct"');
    const modal=(title,b,foot)=>'<div class="acct-modal" style="position:static;max-width:760px;margin-top:14px;max-height:none"><div class="acct-modal-head"><span>'+title+'</span><button class="acct-x">×</button></div><div class="acct-modal-body">'+b+'</div><div class="acct-modal-foot">'+foot+'</div></div>';
    const form=modal('Record a customer purchase',body,'<button class="btn-outline">Cancel</button><button class="btn-primary" style="width:auto;margin:0;padding:10px 18px">Save sale</button>');
    // one sale opened: two lines, a discount, paid by bank
    const opened=id=>{app.run(`window.whsOpen('${id}')`);return app.bodyHtml('whs-modal').replace('class="acct-modal"','class="acct-modal" style="position:static;max-width:680px;margin-top:14px;max-height:none"');};
    // one sale opened: two lines, a discount, paid by bank; a voided one
    // (its banner and "Record this bill again"); and one recorded again,
    // carrying the voided entry in its history
    return Promise.resolve(page+form+opened('SO0335')+opened('SO0310')+opened('SO0340'));
  },
  // The warehouse → Raees handover (26 Sept 2026). Both ends, on the phone
  // widths too — Raees confirms at the store and Umair collects at the
  // warehouse: Raees's alert strip and the "From the warehouse" queue (a day
  // with cash AND an MCB transfer, a collected pay-later bill with the
  // longest customer name the list produces, and a payment received whose
  // sale was voided afterwards), then Umair's list carrying the new badges,
  // a collected sale opened, and the Mark collected form.
  // The bank books (Oct 2026): the page head naming every balance, a tile
  // per account, the ledger's book tabs (All · Cash · MCB · GROOVY MCB · UBL ·
  // Payables — they WRAP, at every width, never clip or hide behind a
  // scroll), the cash-in and transfer forms with a chip per account, and the
  // month-close card with a statement field per bank. No table here, so it
  // runs at all three widths (the ledger table is the fragment above's).
  'store accounts — the bank books, tabs and forms':()=>{
    const {app,seed}=_acctFixture();
    seed(app);
    app.run("currentPage='acct-ledger';_acctView='groovymcb';_acctPeriod={preset:'all'};_acctModal=function(t,b,f){window.__cap={t,b,f};}");
    const page=app.run("_acctPageHead('acct-ledger')+_acctLedgerPage()");
    const top=page.split('<div class="acct-table-wrap">')[0]+'</div>';
    const modal=(t,b)=>'<div class="acct-modal" style="position:static;max-width:620px;margin-top:14px;max-height:none"><div class="acct-modal-head"><span>'+t+'</span><button class="acct-x">×</button></div><div class="acct-modal-body">'+b+'</div><div class="acct-modal-foot"><button class="btn-outline">Cancel</button><button class="btn-primary" style="width:auto;margin:0;padding:10px 18px">Record</button></div></div>';
    app.run("window.acctForm('cash_in',{})");const ci=app.run('window.__cap.b');
    app.run("window.acctForm('transfer',{})");const tr=app.run('window.__cap.b');
    app.run("session={uid:'u1',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'}");
    const rev=app.run('_acctReviewPage()');
    const i=rev.indexOf('<div class="card-title">Month close</div>');
    const start=rev.lastIndexOf('<div class="card">',i);
    const end=rev.indexOf('<div class="card',i+10);
    const close=start>-1&&i>-1?rev.slice(start,end>-1?end:undefined):'';
    return Promise.resolve(top+modal('Cash in (Cash / bank)',ci)+modal('Transfer between accounts',tr)+close);
  },
  'store accounts — from the warehouse (both ends)':()=>{
    const LS={getItem:()=>null,setItem(){},removeItem(){}};
    const pad=n=>String(n).padStart(2,'0');
    const day=n=>{const d=new Date();d.setDate(d.getDate()-n);return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());};
    const bill='https://res.cloudinary.com/deww4lpym/image/upload/v1/so0351.jpg';
    const L=(t,v,sku,q,p)=>({title:t,variant:v,sku,code:sku.split('-')[0],qty:q,price:p,total:q*p,catalogPrice:p});
    const S=(id,o)=>Object.assign({_id:id,orderNo:id,date:day(0),customerName:'Walk-in',customerPhone:'03001112222',lines:[L('EFFORTLESS TEE | DEEP BLUE','Mint Green / M','GP092-M',1,3490)],qtyTotal:1,subtotal:3490,discount:0,discountPct:0,total:3490,terms:'paid',paidVia:'cash',dueDate:null,status:'active',needsReview:false,reviewFlags:[],billUrl:bill,billKind:'image',createdAt:1,createdByU:'umair',createdByName:'Umair'},o||{});
    const sales=[
      S('SO0351',{customerName:'Saad Hussain'}),
      S('SO0352',{customerName:'Ayesha Khan',paidVia:'bank',total:10773,subtotal:10773}),
      S('SO0321',{date:day(12),customerName:'Muhammad Abdullah Siddiqui, for the Karachi Streetwear Collective pop-up at Dolmen Mall Clifton',terms:'later',paidVia:null,dueDate:day(3),total:21940,subtotal:21940,qtyTotal:6,collectedAt:Date.now(),collectedVia:'bank',collectedDate:day(1),collectedBy:'umair',collectedByName:'Umair'}),
      S('SO0334',{date:day(6),customerName:'Sheikh Bilal (Rare Project)',terms:'later',paidVia:null,dueDate:day(-7)}),
      S('SO0340',{date:day(3),customerName:'Zainab',total:6980,subtotal:6980}),
      S('SO0310',{date:day(9),customerName:'Bilal',status:'void',voidReason:'entered twice',voidedBy:'umair',voidedByName:'Umair',voidedAt:Date.now()}),
      // recorded again after Raees received it, with another total: CHANGED
      S('SO0345',{date:day(4),customerName:'Hamza Tariq, collecting for the whole Clifton Block 5 order',total:4990,subtotal:4990,priorVoids:[{total:3490,voidReason:'wrong size'}]})
    ];
    const conf=(id,sale,amt,acc,o)=>Object.assign({_id:id,type:'cash_in',src:'wh',whSale:sale+'#0',whOrder:sale,date:day(2),month:day(2).slice(0,7),ts:1,by:'raees',byName:'Raees',person:'',account:acc,amount:amt,source:'Warehouse sale',category:'Warehouse sale',ref:sale,note:'',status:'posted',lines:[],reviewFlags:[]},o||{});
    const confs=[conf('whs_SO0340_0','SO0340',6980,'cash',{person:'Zainab',whSaleTotal:6980}),conf('whs_SO0310_0','SO0310',3490,'cash',{person:'Bilal',whSaleTotal:3490}),
      conf('whs_SO0345_0','SO0345',3490,'cash',{person:'Hamza Tariq',whSaleTotal:3490})];
    const app=loadApp({files:['js/store.js','js/store-accounts.js','js/warehouse-sales.js','js/fulfillment.js'],currentPage:'acct-ledger',globals:{
      allItems:[],allTransactions:[],allTemplates:[],allRequests:[],allActivePOs:[],allStoreCategories:[],allPoIssueRequests:[],allPoEditRequests:[],allPoShortfalls:[],
      auth:{currentUser:{getIdToken:async()=>'tok'}},localStorage:LS}});
    app.run("session={uid:'u-raees',u:'raees',name:'Raees',role:'store',email:'raees@groovy.op'}");
    app.run(`whSales=${JSON.stringify(sales)};_whsSort();whSalesLoaded=true;whsConfirmations=${JSON.stringify(confs)};whsConfLoaded=true;_whsConfAt=Date.now();_whsSalesAt=Date.now();acctEntries=${JSON.stringify(confs)};acctLoaded=true;1`);
    app.run("_acctModal=function(t,b,f){window.__cap={t,b,f};}");
    const alerts=app.run('_acctAlerts(_acctOpenFloats())');
    app.run('window.acctWarehouse()');
    const modal=(title,b,foot)=>'<div class="acct-modal" style="position:static;max-width:720px;margin-top:14px;max-height:none"><div class="acct-modal-head"><span>'+title+'</span><button class="acct-x">×</button></div><div class="acct-modal-body">'+b+'</div><div class="acct-modal-foot">'+(foot||'')+'</div></div>';
    const queue=modal('From the warehouse',app.run('window.__cap.b'),app.run('window.__cap.f'));
    // Umair's end
    app.run("session={uid:'u-umair',u:'umair',name:'Umair',role:'fulfillment',email:'umair@groovy.op'};currentPage='fulfillment';_fulfillSection='accounts';1");
    const page=app.run('renderFulfillmentPage()');
    const opened=id=>{app.run(`window.whsOpen('${id}')`);return app.bodyHtml('whs-modal').replace('class="acct-modal"','class="acct-modal" style="position:static;max-width:680px;margin-top:14px;max-height:none"');};
    const collectForm=()=>{app.run("window.whsCollect('SO0334')");return app.bodyHtml('whs-modal').replace('class="acct-modal"','class="acct-modal" style="position:static;max-width:680px;margin-top:14px;max-height:none"');};
    return Promise.resolve('<div>'+alerts+'</div>'+queue+page+opened('SO0321')+opened('SO0340')+collectForm());
  },
  // Afnan's correction tools: the Admin tools card on the review page (the
  // whole page, which had never been measured), the admin edit modal and
  // the reset modal. The fixture's session is made afnan by name — the card
  // and the buttons are gated on the username, not the owner role.
  // Raees editing his own entries (Sept 2026): the edit banner and its reason
  // field over the REAL recording forms, a purchase whose sized line went into
  // inventory and is locked, and an entry detail carrying an edit history and
  // one carrying the line that says why it cannot be edited.
  'store accounts — editing an entry and its history':()=>{
    const {app,seed}=_acctFixture();
    seed(app);
    app.run("session.u='raees';session.role='store';session.name='Raees';currentPage='acct-ledger';_acctModal=function(t,b,f){window.__cap={t,b,f};}");
    app.run("allItems.push({code:'NL1',name:'Neck label woven',unit:'pcs',sizeSpecific:true,sizes:{S:10,M:10,L:5},_id:'NL1'});const p=acctEntries.find(e=>e.vendorId==='thread'&&e.type==='purchase');p.lines.push({itemCode:'NL1',desc:'Neck label woven',qty:30,unit:'pcs',rate:2.5,total:75,sizes:{S:10,M:20}});p.amount+=75;");
    const pid=app.run("acctEntries.find(e=>e.vendorId==='thread'&&e.type==='purchase')._id");
    app.run(`window.acctEditEntry('${pid}')`);
    const pc=JSON.parse(app.run('JSON.stringify(window.__cap)'));
    const lines=app.run("_acctFormLines.map((l,i)=>_acctLineHTML(l,i)).join('')");
    app.run('_acctEditId=null');
    const payId=app.run("acctEntries.find(e=>e.type==='payment')._id");
    app.run(`window.acctEditEntry('${payId}')`);
    const pay=JSON.parse(app.run('JSON.stringify(window.__cap)'));
    app.run('_acctEditId=null');
    // the payment, now carrying two edits (one from an owner) and the review flag they raised
    app.run(`(()=>{const e=_acctById('${payId}');e.edits=[{at:Date.now()-86400000,by:'raees',byName:'Raees',reason:'typed 13,000 — the bank transfer was 13,500',fields:['amount','ref'],before:{amount:13000,ref:'TRX-884'},after:{amount:13500,ref:'TRX-88400'}},{at:Date.now()-3600000,by:'afnan',byName:'Afnan',admin:true,reason:'Admin correction',fields:['account','date'],before:{account:'cash',date:'2026-09-01'},after:{account:'mcb',date:'2026-09-02'}}];e.needsReview=true;e.reviewFlags=['edited'];})()`);
    app.run(`window.acctOpenEntry('${payId}')`);
    const det=JSON.parse(app.run('JSON.stringify(window.__cap)'));
    // an entry an owner has reviewed: no Edit… button, one line saying why
    app.run(`(()=>{const e=acctEntries.find(x=>x.reviewFlags&&x.reviewFlags.includes('over limit'));e.reviewedAt=Date.now();e.reviewedBy='afnan';window.__rid=e._id;})()`);
    app.run('window.acctOpenEntry(window.__rid)');
    const locked=JSON.parse(app.run('JSON.stringify(window.__cap)'));
    const modal=(c,w)=>'<div class="acct-modal" style="position:static;max-width:'+(w||640)+'px;margin-top:14px;max-height:none"><div class="acct-modal-head"><span>'+c.t+'</span><button class="acct-x">×</button></div><div class="acct-modal-body">'+c.b+'</div><div class="acct-modal-foot">'+c.f+'</div></div>';
    return Promise.resolve(modal({t:pc.t,b:pc.b.replace('<div id="acct-lines"></div>','<div id="acct-lines">'+lines+'</div>'),f:pc.f},720)+modal(pay)+modal(det,620)+modal(locked,620));
  },
  'store accounts — admin tools, edit and reset':()=>{
    const {app,seed}=_acctFixture();
    seed(app);
    app.run("session.u='afnan';session.role='owner';currentPage='acct-review';acctCloses=[{_id:'2026-08',month:'2026-08',cashBook:12000,cashCounted:12000,variance:0,closedByName:'Afnan'}];_acctModal=function(t,b,f){window.__cap={t,b,f};}");
    const review=app.run("_acctReviewPage()");
    // the vendor page's HEAD card as afnan carries the Delete vendor button the other
    // fragment never sees; the statement table under it is that fragment's, and it
    // opts out of 420px (it scrolls inside its wrapper), so only the head is taken here
    const vendor=app.run("(()=>{const h=_acctVendorId='gas',p=(_acctVendorTab='statement',_acctVendorPage());const i=p.indexOf('<div class=\"card\"',10);return i>0?p.slice(0,i):p;})()");
    const modal=(t,b,f)=>'<div class="acct-modal" style="position:static;max-width:640px;margin-top:14px"><div class="acct-modal-head"><span>'+t+'</span><button class="acct-x">×</button></div><div class="acct-modal-body">'+b+'</div><div class="acct-modal-foot">'+f+'</div></div>';
    app.run("window.acctAdminEdit(acctEntries.find(e=>e.type==='purchase')._id)");
    const edit=app.run("modal=window.__cap;JSON.stringify(modal)");
    app.run("window.acctAdminResetPrompt()");
    const reset=app.run("JSON.stringify(window.__cap)");
    const e=JSON.parse(edit),r=JSON.parse(reset);
    return Promise.resolve(review+vendor+modal(e.t,e.b,e.f)+modal(r.t,r.b,r.f));
  },
  'store — inventory category chips':()=>{
    const app=loadApp({files:['js/store.js'],globals:{
      allItems:[],_invFilterCat:'all',_invSearchQ:'',_invSort:'category',
      _catLabel:k=>k.replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase()),
      getStatus:()=>'ok',getBal:()=>0
    }});
    // Only the chip row is under test; renderInventory pulls in far more.
    const html=app.run(`(()=>{
      const chip=(key,label,count,active)=>\`<button style="padding:6px 12px;border:1px solid \${active?'var(--dark)':'var(--border)'};border-radius:999px;background:\${active?'var(--dark)':'var(--surface)'};color:\${active?'var(--on-dark)':'var(--text)'};font-size:12px;cursor:pointer;font-family:inherit;font-weight:\${active?'600':'500'}">\${label}\${count!=null?\` <span style="opacity:.7;font-weight:400">\${count}</span>\`:''}</button>\`;
      const cats=[['all','All',300,true],['neck','Neck Labels',19,false],['sleeve','Sleeve & Hem Labels',6,false],['patches','Patches',7,false]];
      return '<div class="card" style="padding:12px"><div style="display:flex;gap:6px;flex-wrap:wrap">'+
        cats.map(c=>chip(c[0],c[1],c[2],c[3])).join('')+'</div></div>';
    })()`);
    return Promise.resolve(html);
  },
  // The embellishments track's SLA panel, priority chip and PP-attempt rows.
  // Every one of these used to pair a FIXED light background with a
  // foreground that follows the theme (var(--green), var(--amber),
  // var(--muted)), so in dark mode they rendered light-on-light. The
  // contrast check below is what actually proves this; the geometry checks
  // would pass either way.
  'embellishments — SLA panel, priority chip, PP attempts':()=>{
    const app=loadApp({files:['js/embellishments.js'],
      session:{u:'ammar',name:'Ammar',role:'owner'},
      globals:{allRecipes:[],allPOs:[],allPrintingJobs:[],allQCReports:[],
               allPrintBilling:[]}});
    const mk=(pri,dueOffsetMs)=>({
      _id:'j-'+pri,poNumber:'PO-2041',articleCode:'GRV-HD-114',
      articleName:'Oversized hoodie — winter drop',priority:pri,
      currentStage:'printing',processType:'screen_print',
      slaCurrentDue:new Date(Date.now()+dueOffsetMs).toISOString(),
      sizeBreakdown:{S:10,M:24,L:18},
      ppAttempts:[
        {attemptNo:1,status:'approved',by:'Ammar',at:new Date().toISOString()},
        {attemptNo:2,status:'rejected',by:'Ammar',at:new Date().toISOString(),
         rejectionReason:'Pantone 185 C came out too warm'},
        {attemptNo:3,status:'pending',by:'Ammar',at:new Date().toISOString()}
      ]});
    // ok / near / over / critical all at once — each has its own tint.
    const jobs=[mk('urgent',-9e6),mk('normal',36e5),mk('flexible',864e5)];
    const html=jobs.map(j=>app.run('printWorkerCardHTML('+JSON.stringify(j)+')')).join('')
      +app.run('renderPPAttemptsCard('+JSON.stringify(jobs[0])+')')
      +app.run('renderTowerSwimlane("printing",[])');
    return Promise.resolve(html);
  },
  // Recipe Embroidery Codes: the edit-form rows (code/candle/shade/position/
  // note, remove button) and the worker card's list, with long values.
  // PO Registry (js/po-registry.js, RG3): the real body through the real js/pos.js renderRegistry() hand-over, over a hand fixture.
  'po registry — the list (Active, long name, on hold, qty mismatch, no fabric)':()=>_porFragment({}),
  'po registry — grouped by stage with a collapsed reserved group':()=>_porFragment({group:'stage'}),
  'po registry — failed read and empty':()=>_porFragment({failed:true}),
  'po registry — a row with its quick actions open (owner)':()=>_porFragment({acts:'PO-161'}),
  'po registry — the detail timeline (stitching, damage, on hold, photos)':()=>_porFragment({detail:'PO-125'}),
  'po registry — the detail on a reserved and a cancelled PO':()=>_porFragment({detail:['PO-161','PO-160']}),
  'po flow - registry rows: draft, in progress with Overdue and On hold chips, live':()=>_poflFragment('rows'),
  'po flow - gated print header and job-copy buttons':()=>_poflFragment('print'),
  'po create - the New PO form on a PC (draft wording, reference fabric card)':()=>_pocrFragment('pc'),
  'po create - the New PO form on a phone is read-only with a clear message':()=>_pocrFragment('phone'),
  'embellishments — embroidery codes (form rows and worker card)':()=>{
    const long='ThreadBook-LONG-CODE-123456789012345678';
    const rec={_id:'r1',articleCode:'GP020',articleName:'Bird patch',status:'locked',
      printing:{processTypes:['embroidery'],pantones:[],placements:[{templateNameEn:'Left chest'}]},
      embroideryCodes:[{code:long,candle:'Candle 22',shade:'Navy blue deep',position:'Left chest',note:'Double pass, keep tension low on the cuff area'},
        {code:'T-2',candle:'',shade:'',position:'',note:''}]};
    const app=loadApp({files:['js/embellishments.js'],
      session:{u:'ammar',name:'Ammar',role:'owner'},
      globals:{allRecipes:[rec],allPOs:[],allPrintingJobs:[],allQCReports:[],allPrintBilling:[],allColors:[],viewingRecipe:'r1'}});
    const form=app.run('renderRecipeCreatePage()');
    const i=form.indexOf('id="rc-emb-card"');
    const card=form.slice(form.lastIndexOf('<div',i),form.indexOf('Product Images'));
    const worker=app.run('printWorkerCardHTML('+JSON.stringify({_id:'j1',recipeId:'r1',currentStage:'po_received',totalQty:1,sizeBreakdown:{}})+')');
    return Promise.resolve(card+worker);
  },
  // A table carrying cell attributes — bold, sized, aligned and coloured —
  // with one cell focused. The contrast check is the point: a cell colour
  // is a palette NAME painted by a class precisely so it reads in BOTH
  // themes, which a stored hex could not do.
  'boards — a table with styled cells':()=>{
    const app=loadApp({files:['js/boards.js']});
    app.run(`_editBoard={id:'b1',zoom:1,panX:0,panY:0,visibility:'shared',ownerUid:'u1',title:'T'};
      _editConnectors=[];_boardsSelection=new Set(['t']);moodBoards=[];
      _editCards=[{id:'t',type:'table',x:20,y:20,w:360,h:460,head:true,rows:[
        ['Fabric','Qty','Status'],
        [{v:'Cotton drill 8.5oz',b:true},'120',{v:'Cleared',bg:'green'}],
        [{v:'Fleece 320gsm',sz:'l'},{v:'40',al:'r'},{v:'Rework',bg:'red'}],
        ['Rib 2x1',{v:'8',al:'c',i:true,bg:'purple'},{v:'Pending',bg:'blue'}],
        [{v:'1',t:'check'},{v:'45000',t:'currency'},{v:'twelve',t:'number'}],
        [{v:'',t:'check'},{v:'12',t:'percent'},{v:'2026-09-15',t:'date'}],
        ['Total',{v:'=SUM(B2:B4)',t:'currency'},{v:'=NOPE(1)'}]
      ]}];
      _boardsCellFocus={id:'t',r:1,i:0};`);
    let html=app.run(`_boardCardHTML(_editCards[0],true)`);
    // Hydration writes into the harness's stub nodes, so the text is put
    // back here for the measurement — same as every other fragment.
    app.run(`_editCards[0].rows`).forEach((row,r)=>row.forEach((cell,i)=>{
      const v=app.run(`_boardsCellDisplay(_editCards[0].rows[${r}][${i}])`);
      html=html.replace(new RegExp('(id="board-td-t-'+r+'-'+i+'"[^>]*>)'),'$1'+v);
    }));
    return Promise.resolve(
      '<div style="position:relative;overflow:hidden;height:580px;width:100%">'+html+'</div>');
  },
  /* A FRAME wears the column's title block now, so it is measured beside
     it rather than trusted to inherit it: same head, same count, same
     corner buttons. Its count is GEOMETRY (the cards whose centres fall
     inside) and its region stays see-through, which is the one place the
     two deliberately differ.
     ITS OWN FRAGMENT, not more rows on the column one: the probe SKIPS
     hit-testing anything below the window, so a 1500px stack quietly stops
     being checked at all — found by breaking the frame body to cover its
     own header and watching the probe pass. */
  'boards — frames wear the column title block':()=>{
    const app=loadApp({files:['js/boards.js']});
    app.run(`_editBoard={id:'b1',zoom:1,panX:0,panY:0,visibility:'shared',ownerUid:'u1',title:'T'};
      _editConnectors=[];moodBoards=[];
      _editCards=[
        {id:'fr',type:'frame',title:'Winter Drop 2027 — cut and sew',x:20,y:20,w:380,h:230},
        {id:'fk',type:'text',text:'Lab dip approved',x:40,y:130,w:170,h:80},
        {id:'frempty',type:'frame',title:'',x:20,y:280,w:380,h:190},
        {id:'frfold',type:'frame',title:'Archived section',x:20,y:500,w:380,h:190,collapsed:true,openH:190},
        {id:'hid',type:'text',text:'hidden by the fold',x:40,y:590,w:170,h:80}
      ];
      _boardsSelection=new Set(['fr']);`);
    let html=app.run(`_boardsRenderOrder().map(c=>_boardCardHTML(c,true)).join('')`);
    html=html.replace(/(id="board-txt-fk"[^>]*>)/,'$1Lab dip approved');
    return Promise.resolve(
      '<div style="position:relative;overflow:hidden;height:720px;width:100%">'+html+'</div>');
  },
  'boards — a column and its cards':()=>{
    const app=loadApp({files:['js/boards.js']});
    app.run(`_editBoard={id:'b1',zoom:1,panX:0,panY:0,visibility:'shared',ownerUid:'u1',title:'T'};
      _editConnectors=[];_boardsSelection=new Set();moodBoards=[];
      _editCards=[
        {id:'col',type:'column',title:'Winter fabric',x:20,y:20,w:260,h:160},
        {id:'a',type:'text',text:'Cotton drill 8.5oz',x:0,y:0,w:170,h:90,columnId:'col'},
        {id:'b',type:'file',fileName:'swatch-card.pdf',fileSize:20480,
         fileUrl:'https://res.cloudinary.com/x/raw/upload/v1/s.pdf',x:0,y:0,w:170,h:130,columnId:'col'},
        // The header Afnan drew: the name centred with the count under it
        // and a collapse minus in the corner. An EMPTY column is the one
        // that matters here — it is the drop target, and its whole body is
        // the "Drag cards here" panel, so a title block that overran it
        // would cover the thing you are aiming at. One selected (the ✕
        // shows beside the minus only then, or on hover), one collapsed to
        // its header, one with a name long enough to need the room.
        // ONE COLUMN of columns, and that is not cosmetic: a 280px column
        // at x=300 sits past the right edge of the 420px viewport, where
        // the wrapper clips it and the hit-test then reports its own
        // buttons as unreachable — the fragment measuring itself. Same
        // reason the board-card fragment stacked.
        {id:'empty',type:'column',title:'',x:20,y:360,w:280,h:150},
        {id:'sel',type:'column',title:'Lowkey Heat drop — sampling',x:20,y:530,w:280,h:150},
        {id:'fold',type:'column',title:'Archived',x:20,y:700,w:280,h:150,collapsed:true},
        {id:'f1',type:'text',text:'hidden by the fold',x:0,y:0,w:256,h:90,columnId:'fold'}
      ];
      _boardsSelection=new Set(['sel']);
      _boardsLayoutColumns();`);
    let html=app.run(`_boardsRenderOrder().map(c=>_boardCardHTML(c,true)).join('')`);
    html=html.replace(/(id="board-txt-a"[^>]*>)/,'$1Cotton drill 8.5oz');
    // A second copy of the EMPTY column with the drop highlight forced on.
    // The probe cannot drag, and that highlight is the only feedback a
    // person gets while aiming a card at a column, so it would otherwise
    // never be measured. Only the empty one, re-homed to the top-left: a
    // copy of the whole set needs a wrapper as tall as the first, and a
    // column hanging past a clipping wrapper reports its own controls as
    // covered — the fragment measuring itself rather than the layout.
    const empty=/(<div class="board-column[^]*?)(?=<div class="board-column|$)/;
    const one=(html.match(/<div class="board-column"[^>]*id="board-card-empty"[^]*?<\/div>\s*(?=<div class="board-card-el|<div class="board-column|$)/)||[''])[0];
    const lit=one.replace('class="board-column"','class="board-column drop-into"')
                 .replace(/id="board-card-empty"/,'id="board-card-lit"')
                 .replace(/left:\d+px;top:\d+px/,'left:20px;top:20px');
    return Promise.resolve(
      '<div style="position:relative;overflow:hidden;height:800px;width:100%">'+html+'</div>'+
      '<div style="position:relative;overflow:hidden;height:200px;width:100%">'+lit+'</div>');
  },
  // The trash panel is a list of rows that each pair a long, unbounded
  // string (the card preview) with fixed-width chrome and two buttons —
  // the exact shape that crushed the Profile directory's names to 0px.
  // Both tabs' buttons must also be genuinely clickable: the panel sits
  // beside the rail and a z-index a step out would bury it, which is how
  // the board's whole top bar was invisible for weeks.
  //
  // VERIFIED BOTH WAYS, and worth recording WHICH way: recolouring the day
  // header to its own background fails this fragment at 1:1 in both themes,
  // so the contrast and text checks genuinely reach it. The "overflows its
  // own box" check does NOT bite here, and that is correct rather than a
  // gap — the panel is overflow:hidden, so a too-wide row is clipped and
  // cannot push the page around. A 2000px flex child and a 3000px row were
  // both tried and both passed for that reason. What protects a clipped
  // panel is the "text laid out entirely outside its clipping ancestor"
  // check, not the overflow one.
  // The rail went from a floating pill to a full-height column. MEASURED,
  // rather than argued: the rail's content is ~616px tall, and the old pill
  // was capped at calc(100% - 40px), so it overflowed on any stage shorter
  // than ~656px — a 720p laptop once the browser chrome and the board's own
  // top bar are taken off. Trash, pinned last, was the entry that fell off.
  //
  // 640px here is that laptop. VERIFIED BOTH WAYS at this height: the old
  // pill reports 616 > 598 and fails, the column passes. At 660px BOTH pass
  // (620 of room for 611 of tools, a 9px margin) — which is why the first
  // version of this fragment proved nothing and was rewritten rather than
  // kept green.
  // The regrouped top bar. Seven controls where there were thirteen, and
  // the hit-test is the point: the View button is the only way to reach
  // zoom, Fit, Snap and the minimap now, so a View button the browser
  // cannot actually click takes all four down with it.
  // Level of detail. The same three cards rendered twice - once at NEAR and
  // once at FAR - so the probe measures what each zoom actually paints.
  // What this holds: the far board must still be free of clipped text and
  // unreachable controls once the chrome is hidden, which is the risk in
  // hiding a flex sibling (the body grows into its space).
  /* A board card is a SPINE now (option D): the board's face down the left
     edge, the whole name and meta on the CARD SURFACE beside it, and a strip
     of the board's own thumbnails at the foot. Three things this has to
     hold, and none of them is visible to a logic suite:

     - the name and meta take their ink from tokens now (they used to sit on
       a literal black scrim), so the contrast check has to see them in BOTH
       themes — a literal white left behind would be white-on-white in light;
     - the long-name card wraps to the clamped two lines rather than
       overflowing. Note what this does NOT prove, checked by removing it:
       the info column's min-width:0. The title carries word-break, so it
       shrinks either way — that rule is a guard for whatever is added to
       the column next, not something a measurement here can hold;
     - the thumbnail strip and the phone Open pill share the foot of the
       card, and the pill is hit-tested.

     The covers are swapped for a solid WHITE image: the probe has no
     network, and an <img> that never loads measures as nothing. */
  'boards — a board card wears the board’s face':()=>{
    const app=loadApp({files:['js/boards.js'],session:{u:'afnan',name:'Afnan',role:'owner',uid:'u1'}});
    const COVER='https://res.cloudinary.com/deww4lpym/image/upload/v1/cover.jpg';
    app.run(`_editBoard={id:'H',isHome:true,title:'Home',ownerUid:'u1',visibility:'personal',zoom:1,panX:0,panY:0};
      _editConnectors=[];_boardsSelection=new Set();_editUnsorted=[];
      moodBoards=[
        {id:'B1',title:'WINTER DUMP 2K27',ownerUid:'u1',visibility:'personal',coverUrl:'${COVER}',
         color:'#C2410C',icon:'W',cards:[{id:'a',type:'image',imageUrl:'${COVER}'},{id:'b',type:'file',fileUrl:'x'}]},
        {id:'B2',title:'A board with a deliberately long name that has to wrap',ownerUid:'u1',
         visibility:'shared',color:'#35507A',icon:'L',cards:[{id:'c'}]},
        {id:'B3',title:'Untitled board',ownerUid:'u1',visibility:'personal',cards:[]},
        {id:'B4',title:'Old card, never resized',ownerUid:'u1',visibility:'personal',color:'#14532D',cards:[{id:'d'}]}
      ];
      _editCards=[
        // ONE COLUMN, and that is not cosmetic. A card laid out past the
        // right edge is CLIPPED, and the hit-test then reports its own
        // controls as covered by whatever the probe finds at that point —
        // a false failure of the fragment, not of the layout. The narrowest
        // width checked is 420px, i.e. 388px of content, so every card has
        // to fit inside that. It cost two rows when a board card was 260
        // wide; at 340 it costs a column.
        // The birth size: a wide rectangle, 340x136.
        {id:'k1',type:'board',boardId:'B1',x:10,y:10,w:340,h:136},
        {id:'k2',type:'board',boardId:'B2',x:10,y:200,w:340,h:136},
        {id:'k3',type:'board',boardId:'B3',x:10,y:390,w:340,h:136},
        // The sizes board cards were written at before the redesign and
        // before the rectangle — not migrated, so the render has to grow
        // them rather than clip them.
        {id:'k4',type:'board',boardId:'B4',x:10,y:580,w:200,h:124},
        {id:'k7',type:'board',boardId:'B2',x:10,y:770,w:260,h:172},
        // A board this viewer cannot read, and an orphan with no boardId.
        {id:'k5',type:'board',boardId:'GONE',x:10,y:990,w:340,h:136},
        {id:'k6',type:'board',boardId:'',x:10,y:1180,w:340,h:136}
      ];`);
    const cards=app.run(`_boardsRenderOrder().map(c=>_boardCardHTML(c,true)).join('')`)
      // A solid WHITE stand-in for every picture: the probe has no network,
      // and an <img> that never loads measures as nothing at all.
      .replace(/src="[^"]*cloudinary[^"]*"/g,
        'src="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'4\' height=\'3\'%3E%3Crect width=\'4\' height=\'3\' fill=\'%23ffffff\'/%3E%3C/svg%3E"');
    // The hover line is opacity:0 until :hover, and the probe cannot hover —
    // so a second copy is rendered with it forced visible. Without this the
    // most legible thing on the card (white on a dark wash over an unknown
    // photograph) would never be measured at all.
    return Promise.resolve(
      '<div style="position:relative;overflow:hidden;height:1350px;width:100%">'+
        '<div class="board-world" data-lod="near">'+cards+'</div></div>'+
      '<div style="position:relative;overflow:hidden;height:1350px;width:100%;margin-top:12px">'+
        '<div class="board-world" data-lod="near" id="hovered">'+cards+'</div></div>'+
      '<style>#hovered .board-subboard-cta{opacity:1}</style>');
  },
  /* The "Preparing to download…" cover. It carries text on a literal dark
     wash, so the contrast check applies; and because it is
     pointer-events:none, every control under it must still be reachable —
     which is the hit-test's whole job, and the reason the cover explains
     rather than blocks. */
  'boards — preparing to download':()=>{
    const app=loadApp({files:['js/boards.js'],session:{u:'afnan',name:'Afnan',role:'owner',uid:'u1'}});
    app.run(`_editBoard={id:'b1',title:'T',ownerUid:'u1',visibility:'shared',zoom:1,panX:0,panY:0};
      _editConnectors=[];_boardsSelection=new Set();moodBoards=[];
      _editCards=[
        {id:'f1',type:'file',fileUrl:'https://res.cloudinary.com/x/raw/upload/v1/brief.pdf',
         fileName:'brief.pdf',name:'ARTICLE #1',x:10,y:10,w:240,h:220},
        {id:'i1',type:'image',name:'BACK VIEW',
         imageUrl:'https://res.cloudinary.com/x/image/upload/v1/back.jpg',x:280,y:10,w:240,h:220}
      ];`);
    const cards=app.run(`_boardsRenderOrder().map(c=>_boardCardHTML(c,true)).join('')`);
    // The cover is built by _boardsBusyStart with createElement, which the
    // node harness stubs out — so it is built here the way the browser
    // really builds it, on the card that is downloading.
    return Promise.resolve(
      '<div style="position:relative;overflow:hidden;height:270px;width:100%">'+
        '<div class="board-world" data-lod="near">'+cards+'</div></div>'+
      '<script>' +
      '(function(){var el=document.getElementById("board-card-f1");if(!el)return;' +
      'var o=document.createElement("div");o.className="board-card-busy";' +
      'var t=document.createElement("div");t.className="board-card-busy-text";' +
      't.textContent="Preparing to download… 42%";o.appendChild(t);el.appendChild(o);})();' +
      '<\/script>');
  },
  'boards — cards at far zoom (level of detail)':()=>{
    const app=loadApp({files:['js/boards.js'],session:{u:'afnan',name:'Afnan',role:'owner',uid:'u1'}});
    app.run(`_editBoard={id:'b1',title:'T',ownerUid:'u1',visibility:'shared',zoom:1,panX:0,panY:0};
      _editConnectors=[];_boardsSelection=new Set();moodBoards=[];
      _editCards=[
        {id:'n',type:'text',text:'Winter fleece weights',name:'Fleece',x:10,y:10,w:220,h:150,
         labels:[{t:'REF',c:'blue'}],reactions:{'👍':['u2']}},
        {id:'p',type:'image',imageUrl:'https://res.cloudinary.com/x/image/upload/v1/a.jpg',
         name:'Hoodie',caption:'Front',x:250,y:10,w:220,h:200},
        {id:'l',type:'link',linkUrl:'https://example.test',linkTitle:'example.test',
         linkDesc:'A reference',linkSite:'example.test',
         linkImage:'https://res.cloudinary.com/x/image/upload/v1/hero.jpg',x:490,y:10,w:220,h:200},
        {id:'sb',type:'board',boardId:'CH',boardTitle:'WINTER 2K27',name:'WINTER 2K27',
         color:'green',x:730,y:10,w:200,h:130}
      ];
      moodBoards=[{id:'CH',title:'Untitled board',cards:[{id:'z'}],visibility:'personal',ownerUid:'u1'}];`)
    const cards=app.run(`_boardsRenderOrder().map(c=>_boardCardHTML(c,true)).join('')`);
    // Link cards hydrate their text with textContent, so an un-hydrated one
    // leaves an EMPTY <a> — which is a real 0x0 box and reports as an
    // unclickable control. That is the fragment measuring itself, not the
    // app, so fill them the way the canvas does. Both worlds share the ids,
    // so this fills the near one; the far one is display:none there anyway.
    const linkFill=app.run(`JSON.stringify(_editCards.filter(c=>c.type==='link')
      .map(c=>({id:c.id,t:c.linkTitle||'',u:c.linkUrl||'',d:c.linkDesc||''})))`);
    // Two worlds side by side, each stamped the way _boardsApplyTransform
    // stamps the real one. No transform: the probe measures layout, and a
    // scale() would shrink everything below its own size thresholds.
    return Promise.resolve(
      '<div style="position:relative;overflow:hidden;height:300px;width:100%">'+
        '<div class="board-world" data-lod="near">'+cards+'</div></div>'+
      '<div style="position:relative;overflow:hidden;height:300px;width:100%;margin-top:12px">'+
        '<div class="board-world" data-lod="far">'+cards+'</div></div>'+
      '<script>' +
      'JSON.parse(' + JSON.stringify(linkFill) + ').forEach(function(c){' +
      'document.querySelectorAll("#board-linkt-"+c.id).forEach(function(e){e.textContent=c.t;});' +
      'document.querySelectorAll("#board-linku-"+c.id).forEach(function(e){e.textContent=c.u;});' +
      'document.querySelectorAll("#board-linkd-"+c.id).forEach(function(e){e.textContent=c.d;});});' +
      '<\/script>');
  },
  // The top bar with the Unsorted tray OPEN. Reported from a screenshot in
  // which the word "Comments" was cut off mid-word: the tray, the comments
  // drawer and the card trash are all position:absolute with top:0, and
  // their containing block was .board-canvas-wrap, which starts at the
  // VIEWPORT top — so each of them painted over the bar. The hit-test is
  // what holds this: a control the browser cannot reach because a panel is
  // sitting on it is exactly what that check was written for.
  'boards — the top bar with the tray open':()=>{
    const app=loadApp({files:['js/boards.js'],session:{u:'afnan',name:'Afnan',role:'owner',uid:'u1'}});
    app.run(`_editBoard={id:'b1',title:'Winter Drop 2027',ownerUid:'u1',visibility:'shared',zoom:1,panX:0,panY:0};
      _editCards=[];_editConnectors=[];_boardsSelection=new Set();_editUnsorted=[];moodBoards=[];
      _boardsMenuOpen=false;_boardsViewOpen=false;_boardsTrayOpen=true;`);
    const full=app.run(`_renderBoardCanvasHTML()`);
    // The real wrap, so the tray resolves against the real containing block.
    return Promise.resolve({widths:[1900,1280],html:
      '<div style="position:relative;height:620px;width:100%;overflow:hidden">'+
      full.replace('class="board-canvas-wrap"','class="board-canvas-wrap" style="position:absolute;height:100%"')+
      '</div>'});
  },
  'boards — the board top bar':()=>{
    const app=loadApp({files:['js/boards.js'],session:{u:'afnan',name:'Afnan',role:'owner',uid:'u1'}});
    app.run(`_editBoard={id:'b1',title:'Winter Drop 2027',ownerUid:'u1',visibility:'shared',zoom:1,panX:0,panY:0};
      _editCards=[];_editConnectors=[];_boardsSelection=new Set();_editUnsorted=[];moodBoards=[];
      _boardsMenuOpen=false;_boardsViewOpen=false;`);
    const full=app.run(`_renderBoardCanvasHTML()`);
    // Just the bar: the stage below it is a pan/zoom surface with no
    // intrinsic height, and pulling it in measures nothing useful.
    const i=full.indexOf('<div class="board-topbar">');
    const j=full.indexOf('<div class="board-stage"');
    return Promise.resolve({widths:[1900,1280],html:
      '<div style="position:relative;width:100%">'+full.slice(i,j)+'</div>'});
  },
  // Home's top bar is a DIFFERENT bar — it drops share/rename/template and
  // grows the Boards button, which is the one route to the panel. Its count
  // is the red the panel tabs use, and it sits on .tool-btn.on's var(--dark)
  // chip, which INVERTS: black in light, near-white in dark. Neither bar
  // fragment above is on Home, so nothing measured this button at all.
  'boards — Home’s top bar':()=>{
    const app=loadApp({files:['js/boards.js'],session:{u:'afnan',name:'Afnan',role:'owner',uid:'u1'}});
    app.run(`_editBoard={id:'H',isHome:true,title:'Home',ownerUid:'u1',visibility:'personal',zoom:.84,panX:0,panY:0};
      _editCards=[];_editConnectors=[];_boardsSelection=new Set();_editUnsorted=[];
      _boardsMenuOpen=false;_boardsViewOpen=false;_boardsHomePanelCollapsed=false;
      moodBoards=[
        {id:'H',isHome:true,ownerUid:'u1',title:'Home',cards:[],visibility:'personal'},
        {id:'B',title:'WINTER DUMP 2K27',ownerUid:'u1',visibility:'personal',updatedAt:5,cards:[]}
      ];`);
    const full=app.run(`_renderBoardCanvasHTML()`);
    const i=full.indexOf('<div class="board-topbar">');
    const j=full.indexOf('<div class="board-stage"');
    return Promise.resolve({widths:[1900,1280],html:
      '<div style="position:relative;width:100%">'+full.slice(i,j)+'</div>'});
  },
  /* The trash badge's fill ramp. The whole point of four DISCRETE phases
     rather than a per-count colour is that they can be measured: this puts
     the badge on the real rail button at every phase, so the contrast check
     reads each one against the chip it actually sits on, in BOTH themes.
     The chip is var(--red), which INVERTS, so a ramp that only worked in
     light mode would fail here rather than in production.
     The panel's ask is rendered beside it for the same reason. */
  'boards — the trash badge fills up':()=>{
    const app=loadApp({files:['js/boards.js'],session:{u:'afnan',name:'Afnan',role:'owner',uid:'u1'}});
    app.run(`_editBoard={id:'b1',title:'T',ownerUid:'u1',visibility:'personal'};
      _editCards=[];_editConnectors=[];_boardsSelection=new Set();
      _boardsCardTrash=[];_boardsConnSel=null;_boardsCellFocus=null;
      _boardsRenderRail();`);
    const inner=app.run(`document.getElementById('board-rail').innerHTML`);
    // The real trash button, lifted out of the real rail, once per phase.
    const btn=(inner.match(/<button[^>]*data-act="trash"[\s\S]*?<\/button>/)||[])[0]||'';
    const counts=[3,12,24,30];
    const cells=counts.map(n=>{
      const cls=app.run(`_boardsTrashPhase(${n})`);
      const one=btn.replace(/<span class="board-rail-badge"[^>]*><\/span>/,
        `<span class="board-rail-badge ${cls}">${n}</span>`);
      return '<div style="position:relative;width:58px">'+one+'</div>';
    }).join('');
    const nag=app.run(`_boardsTrashNagHTML(30)`);
    return Promise.resolve(
      '<div class="board-rail" style="position:relative;inset:auto;height:auto;'+
      'flex-direction:row;width:auto;display:flex;gap:6px">'+cells+'</div>'+
      '<div class="board-ctrash-panel" style="position:relative;display:flex;'+
      'inset:auto;width:320px;margin-top:14px">'+nag+'</div>');
  },
  /* The colour panel and a card on each BACKGROUND (Sept 2026). A
     background is the one place a card's own ink sits on a coloured
     surface, so every palette entry is rendered with real text in both
     themes and measured — a soft token that read in light only would fail
     here by name. The panel's tabs and swatches are hit-tested too. */
  'boards — card backgrounds and the colour panel':()=>{
    const app=loadApp({files:['js/boards.js'],session:{u:'afnan',name:'Afnan',role:'owner',uid:'u1'}});
    app.run(`_editBoard={id:'b1',title:'T',ownerUid:'u1',visibility:'personal'};
      _editCards=[];_editConnectors=[];_boardsSelection=new Set();_boardsCardTrash=[];_boardsConnSel=null;_boardsCellFocus=null;`);
    const names=app.run(`_BOARDS_COLORS.slice(1)`);
    const themes=app.run(`JSON.stringify(_BOARDS_CARD_THEMES)`);
    // Every palette name as paper AND strip, every paper-and-ink preset, a
    // literal paper and a literal strip — five to a row, so no card is
    // laid out past the right edge of a 1280px window and reported as
    // covered by whatever the hit-test finds there.
    const specs=names.map(n=>({bg:n,color:n,label:n}))
      .concat(JSON.parse(themes).map(th=>({bg:th.bg,ink:th.ink,label:th.ink+' ink on '+th.bg})))
      .concat([{bg:'#C8102E',label:'a literal paper'},{color:'#0F766E',label:'a literal strip'}]);
    const cards=specs.map((sp,i)=>app.run(`(function(){const c=Object.assign(_boardsNewCard('text'),{id:'bg${i}',x:${20+(i%5)*240},y:${20+Math.floor(i/5)*130},text:'Dye lot ${i}'});
      ${sp.bg?`c.bg='${sp.bg}';`:''}${sp.color?`c.color='${sp.color}';`:''}${sp.ink?`c.ink='${sp.ink}';`:''}if(${i}===${names.length-1})c.locked=true;_editCards.push(c);return _boardCardHTML(c,true);})()`)
      // The body is hydrated with textContent at runtime, so the fragment
      // fills it here. NOTE the real class list is "board-card-body
      // board-text-body" — a match on the bare "board-text-body" never
      // fired, and every paper was measured with an EMPTY body until Sept
      // 2026 (found by breaking a token and watching only the A tile fail).
      .replace('<div class="board-card-body board-text-body"','<div class="board-card-body board-text-body" data-fill="Dye lot and rib order — '+sp.label+'"'));
    const stageH=20+Math.ceil(specs.length/5)*130;
    // The last card is LOCKED, so the padlock beside its name is measured
    // against the locked head strip in both themes.
    app.run(`_boardsSelection=new Set(['bg0']);_boardsColorTab='bg'`);
    const panel=app.run(`_boardsCtxHTML(_boardsColorPanelItems())`);
    // The ⋯ menu, with its provenance footer (avatar on a --cat-* token).
    const more=app.run(`_editCards[0].by='Afnan';_editCards[0].at=Date.now();_boardsCtxHTML(_boardsMoreItems(true))`);
    const rail=app.run(`_boardsRenderRail();document.getElementById('board-rail').innerHTML`);
    return Promise.resolve({widths:[1900,1280],html:
      '<div class="board-stage" style="position:relative;height:'+stageH+'px;width:100%;overflow:hidden">'+
      '<div class="board-world" data-lod="near" style="position:absolute;left:0;top:0">'+cards.join('')+'</div></div>'+
      '<script>document.querySelectorAll("[data-fill]").forEach(function(e){e.textContent=e.getAttribute("data-fill")})</script>'+
      '<div style="display:flex;gap:24px;align-items:flex-start;margin-top:14px">'+
      // The selection rail is 7 buttons since the ⋯ round (Back · Color ·
      // Labels · Reactions · Comment · Rename · ⋯); 520px holds it in the
      // large tier, and the fragment must stay inside a 1000px window's
      // viewport for the hit-test to reach every control.
      '<div style="position:relative;height:520px;width:100px"><div class="board-rail" id="board-rail">'+rail+'</div></div>'+
      '<div class="board-ctx" style="position:relative">'+panel+'</div>'+
      '<div class="board-ctx" style="position:relative">'+more+'</div></div>'});
  },
  /* The image card, like Milanote's (Sept 2026): a photo is the whole
     card, its head strip an overlay that shows only on hover or selection.
     The probe cannot hover, so the strip is measured on SELECTED cards
     (the same class the app sets): a plain photo (literal white ink on the
     literal scrim), a photo with a Top strip colour (theme ink on the
     tint), a locked one (the amber pair), plus an unselected photo wearing
     a comment badge painted onto the picture, a photo at h:0 with caption,
     label and reaction (the minimum height the render grows it to), and
     an EMPTY image card, which keeps the ordinary strip. Pictures are a
     solid WHITE stand-in, so a scrim that ever faded to transparent would
     read as white-on-white and fail. */
  /* The second Milanote video's round (Sept 2026): no card has a header
     strip, so every type is measured at REST (the head is a hover overlay
     and the probe cannot hover) and again SELECTED, which is the state
     that shows the strip. The dark scrim carries literal white ink, so it
     is measured on a to-do, a link and a table — three different papers
     under it. The to-do's own additions (title, nested task, due chip,
     assignee, the "Add a title" prompt) and the link card's one field and
     in-card error are here too, plus a card at h:0 so the render draws it
     at exactly the minimum the new chrome asks for. */
  'boards — cards without a header':()=>{
    const app=loadApp({files:['js/boards.js'],session:{u:'afnan',name:'Afnan',role:'owner',uid:'u1'}});
    app.run(`_editBoard={id:'b1',title:'T',ownerUid:'u1',visibility:'personal'};
      _editConnectors=[];_boardsCardTrash=[];_boardsConnSel=null;_boardsCellFocus=null;
      _editCards=[
        // Explicit heights, not h:0. _boardsTodoMinH counts ONE-LINE tasks —
        // it cannot know that "Send the tech pack" wraps at this width, and
        // the body scrolls when it does. The minimum-height contract is
        // asserted in tests/boards.test.js instead; this fragment is here
        // for the chrome, the contrast and the hit-testing. Same division
        // the +Row/+Col strip settled on.
        {id:'td',type:'todo',title:'MILE STONE',color:'red',x:10,y:10,w:300,h:200,
         items:[{text:'Cut the fleece'},{text:'Rib order',depth:1,due:'2020-01-01',who:'Ammar Shah'},
                {text:'Send the tech pack',done:true,depth:1,due:'2099-01-01',who:'Afnan'}]},
        {id:'ta',type:'todo',x:330,y:10,w:300,h:200,items:[{text:'one'},{text:'two'},{text:'three'}]},
        {id:'lk',type:'link',x:650,y:10,w:340,h:0},
        {id:'le',type:'link',linkTitle:'ASHI',x:650,y:150,w:340,h:0,_linkErr:'Sorry, something went wrong. The page could not be read — the link still works.'},
        {id:'im',type:'image',imageUrl:'https://res.cloudinary.com/x/image/upload/v1/a.jpg',
         sourceUrl:'https://www.pinterest.com/pin/1/',name:'FLEECE',x:10,y:260,w:240,h:300},
        {id:'nt',type:'text',text:'x',name:'WINTER NOTE',locked:true,color:'green',x:270,y:260,w:240,h:150},
        {id:'tb',type:'table',rows:[['Fabric','GSM'],['Drill','245']],head:true,color:'blue',x:530,y:260,w:280,h:150}
      ];
      _boardsSelection=new Set(['td','im','nt','tb']);`);
    const cards=app.run(`_boardsRenderOrder().map(c=>_boardCardHTML(c,true)).join('')`)
      .replace(/src="[^"]*cloudinary[^"]*"/g,
        'src="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'4\' height=\'3\'%3E%3Crect width=\'4\' height=\'3\' fill=\'%23ffffff\'/%3E%3C/svg%3E"')
      // Everything this module hydrates with textContent has to be filled in
      // the REAL browser, or the fragment measures empty boxes — the defect
      // the Home panel's rows hid for weeks.
      .replace(/(id="board-tdtitle-td"[^>]*>)/,'$1MILE STONE')
      .replace(/(id="board-todo-td-0"[^>]*>)/,'$1Cut the fleece')
      .replace(/(id="board-todo-td-1"[^>]*>)/,'$1Rib order')
      .replace(/(id="board-todo-td-2"[^>]*>)/,'$1Send the tech pack')
      .replace(/(id="board-todo-ta-0"[^>]*>)/,'$1one').replace(/(id="board-todo-ta-1"[^>]*>)/,'$1two').replace(/(id="board-todo-ta-2"[^>]*>)/,'$1three')
      .replace(/(id="board-linkt-le"[^>]*>)/,'$1ASHI')
      .replace(/(id="board-name-im"[^>]*>)/,'$1FLEECE').replace(/(id="board-name-nt"[^>]*>)/,'$1WINTER NOTE')
      .replace(/(id="board-txt-nt"[^>]*>)/,'$1Fleece weights for the winter drop');
    return Promise.resolve({widths:[1900,1280],html:
      '<div class="board-stage" style="position:relative;height:600px;width:100%;overflow:hidden">'+
      '<div class="board-world" data-lod="near" style="position:absolute;left:0;top:0">'+cards+'</div></div>'+
      // The head is opacity:0/visibility:hidden until hover, and the probe
      // cannot hover — so a second copy is forced visible. Without it the
      // literal white ink on the literal scrim would never be measured.
      '<style>#hovered .board-card-head{opacity:1!important;visibility:visible!important}</style>'+
      '<div id="hovered" style="position:relative;height:600px;width:100%;overflow:hidden;margin-top:14px">'+
      '<div class="board-world" data-lod="near" style="position:absolute;left:0;top:0">'+cards+'</div></div>'});
  },
  /* Draw on · Edit · Background (Sept 2026). Three things no logic suite
     can see: that the drawing overlay lands on the body rather than over
     the card foot, that a cropped or rotated picture actually covers its
     card, and that the pen rail and the Background menu can be clicked.
     The pictures are a solid WHITE image, so a stroke or a scrim that ever
     went white would read as white-on-white. */
  'boards — drawing, a cropped picture and the Background menu':()=>{
    const app=loadApp({files:['js/boards.js'],session:{u:'afnan',name:'Afnan',role:'owner',uid:'u1'}});
    app.run(`_editBoard={id:'b1',title:'T',ownerUid:'u1',visibility:'personal'};
      _editConnectors=[];_boardsCardTrash=[];_boardsConnSel=null;_boardsCellFocus=null;
      const PIC='https://res.cloudinary.com/x/image/upload/v1/a.jpg';
      _editCards=[
        {id:'d1',type:'image',imageUrl:PIC,x:10,y:10,w:240,h:360,imgW:1000,imgH:1500,
         strokes:[{c:'red',w:4,p:[10,12,40,55,72,30,90,80]},{c:'blue',w:8,p:[20,80,80,20]}]},
        {id:'d2',type:'image',imageUrl:PIC,x:270,y:10,w:240,h:240,imgW:1000,imgH:1500,
         crop:{x:0.25,y:0.25,w:0.5,h:0.5},caption:'Middle half'},
        {id:'d3',type:'image',imageUrl:PIC,x:530,y:10,w:360,h:240,imgW:1000,imgH:1500,rotate:90},
        {id:'d4',type:'image',imageUrl:PIC,x:910,y:10,w:240,h:200,imgW:1000,imgH:1500,
         strokes:[{c:'green',w:2,p:[5,5,95,95]}],labels:[{t:'marked up',c:'green'}],reactions:{'👍':['u1']}}
      ];
      _boardsSelection=new Set(['d1']);_boardsDrawOn='d1';`);
    const cards=app.run(`_boardsRenderOrder().map(c=>_boardCardHTML(c,true)).join('')`)
      .replace(/src="[^"]*cloudinary[^"]*"/g,
        'src="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'4\' height=\'3\'%3E%3Crect width=\'4\' height=\'3\' fill=\'%23ffffff\'/%3E%3C/svg%3E"')
      .replace(/(id="board-cap-d2"[^>]*>)/,'$1Middle half')
      .replace(/(id="board-label-d4-0"[^>]*>)/,'$1marked up');
    // The pen's own rail, and the Background menu, both rendered where
    // they really open. A .board-ctx is position:fixed, so it is given a
    // static position here or it would sit over the cards.
    const rail=app.run(`_boardsRailItems()`);
    const railHtml=app.run(`(function(){const items=_boardsRailItems();return items.map(it=>{
      if(it.drawSwatches)return '<div class="rail-swatches">'+_BOARDS_DRAW_COLORS.map(c=>'<button class="board-swatch sw-'+c+(c===_boardsDrawColor?' on':'')+'" data-act="draw:color:'+c+'" title="'+c+'"></button>').join('')+'</div>';
      if(it.drawWidths)return '<div class="rail-fmt-row">'+_BOARDS_DRAW_WIDTHS.map(x=>'<button class="board-pen-w'+(x.w===_boardsDrawWidth?' on':'')+'" data-act="draw:width:'+x.w+'" title="'+x.label+'"><span style="height:'+x.w+'px"></span></button>').join('')+'</div>';
      return '<button class="rail-btn'+(it.off?' off':'')+(it.done?' rail-done':'')+'" data-act="'+(it.off?'':it.act)+'" title="'+it.label+'">'+_boardsIcon(it.icon)+'<span>'+it.label+'</span></button>';
    }).join('');})()`);
    const bgMenu=app.run(`_boardsCtxHTML(_boardsImgBgItems('d1'))`);
    return Promise.resolve({widths:[1900,1280],html:
      '<div class="board-stage" style="position:relative;height:430px;width:100%;overflow:hidden">'+
      '<div class="board-world" data-lod="near" style="position:absolute;left:0;top:0">'+cards+'</div></div>'+
      '<div style="display:flex;gap:20px;align-items:flex-start;margin-top:16px">'+
      '<div class="board-rail selecting" style="position:relative;left:auto;top:auto;transform:none">'+railHtml+'</div>'+
      '<div class="board-ctx" style="position:relative;left:auto;top:auto;max-height:none">'+bgMenu+'</div></div>'});
  },
  /* The crop editor is a fixed full-viewport takeover, so it gets a
     fragment to itself — dropped into another one it would cover every
     control there and every hit-test would name it. */
  'boards — the crop and rotate editor':()=>{
    const app=loadApp({files:['js/boards.js'],session:{u:'afnan',name:'Afnan',role:'owner',uid:'u1'}});
    app.run(`_editBoard={id:'b1',title:'T',ownerUid:'u1',visibility:'personal'};
      _editCards=[{id:'p',type:'image',imageUrl:'https://res.cloudinary.com/x/image/upload/v1/a.jpg',x:0,y:0,w:240,h:360}];
      _boardsSelection=new Set(['p']);
      _boardsEdit={id:'p',rot:90,crop:{x:0.2,y:0.15,w:0.55,h:0.6},nat:{w:1000,h:1500},url:'x'};`);
    // The overlay is built with createElement, which the node harness
    // stubs, so the markup is composed here exactly as _boardsRenderImgEditor
    // writes it and then MEASURED for real.
    const rn={w:1500,h:1000};
    const q={x:0.2,y:0.15,w:0.55,h:0.6};
    const poly='polygon(0% 0%,100% 0%,100% 100%,0% 100%,0% 0%,'+(q.x*100)+'% '+(q.y*100)+'%,'+(q.x*100)+'% '+((q.y+q.h)*100)+'%,'+((q.x+q.w)*100)+'% '+((q.y+q.h)*100)+'%,'+((q.x+q.w)*100)+'% '+(q.y*100)+'%,'+(q.x*100)+'% '+(q.y*100)+'%)';
    const pic='data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'4\' height=\'3\'%3E%3Crect width=\'4\' height=\'3\' fill=\'%23ffffff\'/%3E%3C/svg%3E';
    return Promise.resolve({widths:[1900,1280,420],html:
      '<div class="board-imgedit" style="position:relative;height:520px">'+
      '<div class="board-imgedit-bar"><strong>Crop and rotate</strong>'+
      '<span class="board-imgedit-dims">825 × 600 px</span><span style="flex:1"></span>'+
      '<button class="tool-btn" title="Rotate left">↺</button><button class="tool-btn" title="Rotate right">↻</button>'+
      '<button class="tool-btn">Reset</button><button class="tool-btn">Cancel</button>'+
      '<button class="tool-btn primary">Apply</button></div>'+
      '<div class="board-imgedit-body"><div class="board-imgedit-pic" style="aspect-ratio:'+rn.w+' / '+rn.h+'">'+
      '<img src="'+pic+'" alt="" style="transform:rotate(90deg);width:'+(rn.h/rn.w*100).toFixed(4)+'%;height:'+(rn.w/rn.h*100).toFixed(4)+'%;left:'+((1-rn.h/rn.w)*50).toFixed(4)+'%;top:'+((1-rn.w/rn.h)*50).toFixed(4)+'%">'+
      '<div class="board-imgedit-shade" style="clip-path:'+poly+'"></div>'+
      '<div class="board-imgedit-rect" style="left:'+(q.x*100)+'%;top:'+(q.y*100)+'%;width:'+(q.w*100)+'%;height:'+(q.h*100)+'%">'+
      '<span class="board-imgedit-h nw"></span><span class="board-imgedit-h ne"></span>'+
      '<span class="board-imgedit-h sw"></span><span class="board-imgedit-h se"></span></div></div></div>'+
      '<div class="board-imgedit-foot">Drag inside the picture to choose what the card shows. Esc closes without changing anything.</div></div>'});
  },
  /* ── EVERY CARD TYPE CAN BE GRABBED BY ITS OWN HEAD STRIP ────────────
     The strip is what a person aims at: it carries the card's name, the
     delete ✕ and a grab cursor. It is also an absolute overlay over the
     card's first row and is pointer-events:none, so what a press on it
     really reaches is that row — and if the row guards its own pointerdown,
     the card does not move. That is what Afnan reported for the to-do card
     ("to do not moving properly"), and the link card was worse: no drag
     surface anywhere on it at all. Every type is rendered SELECTED here, so
     the strip is painted and the probe can hit-test it. */
  'boards — every card type can be grabbed':()=>{
    const app=loadApp({files:['js/boards.js'],session:{u:'afnan',name:'Afnan',role:'owner',uid:'u1'}});
    app.run(`_editBoard={id:'b1',title:'T',ownerUid:'u1',visibility:'personal'};
      _editConnectors=[];_boardsCardTrash=[];_boardsConnSel=null;_boardsCellFocus=null;
      const PIC='https://res.cloudinary.com/x/image/upload/v1/a.jpg';
      _editCards=[
        {id:'c1',type:'todo',x:10,y:10,w:240,h:150,items:[{text:'Trace the pattern'},{text:'Cut the denim'}]},
        {id:'c2',type:'text',text:'a note',x:270,y:10,w:220,h:110},
        {id:'c3',type:'link',x:510,y:10,w:220,h:100},
        {id:'c4',type:'link',linkUrl:'https://x.test',linkTitle:'T',_linkEdit:true,x:750,y:10,w:220,h:150},
        {id:'c5',type:'table',rows:[['Size','Qty'],['M','40']],x:10,y:190,w:240,h:150},
        {id:'c6',type:'image',imageUrl:PIC,x:270,y:190,w:220,h:150},
        {id:'c7',type:'board',boardId:'B',x:510,y:190,w:240,h:150},
        {id:'c8',type:'heading',text:'SECTION',x:750,y:190,w:220,h:80}
      ];
      _boardsSelection=new Set(_editCards.map(c=>c.id));`);
    const cards=app.run(`_boardsRenderOrder().map(c=>_boardCardHTML(c,true)).join('')`)
      .replace(/src="[^"]*cloudinary[^"]*"/g,
        'src="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'4\' height=\'3\'%3E%3Crect width=\'4\' height=\'3\' fill=\'%23ffffff\'/%3E%3C/svg%3E"');
    return Promise.resolve({widths:[1900,1280],html:
      '<div class="board-stage" style="position:relative;height:400px;width:100%;overflow:hidden">'+
      '<div class="board-world" data-lod="near" style="position:absolute;left:0;top:0">'+cards+'</div></div>'});
  },
  // The share sheet with a role per person (Sept 2026). The row is a name
  // beside a fixed control — the shape that crushed every Profile directory
  // name to 0px — so it is measured with a long name, a disabled picker and
  // an enabled one, at every width.
  'boards — the share sheet with roles':()=>{
    const app=loadApp({files:['js/boards.js']});
    app.run(`session={uid:'u-mustafa',u:'mustafa',name:'Mustafa',role:'manager',email:'mustafa@groovy.op'};
      USER_DEFS=[
        {u:'mustafa',name:'Mustafa',email:'mustafa@groovy.op'},
        {u:'daniyal',name:'Daniyal Tufail — Creator & Content Operations Lead',email:'daniyal@groovy.op'},
        {u:'saim',name:'Saim',email:'saim@groovy.op'},
        {u:'umair',name:'Umair',email:'umair@groovy.op'},
        {u:'abbas',name:'Abbas',email:'abbas@groovy.op'}];
      _editBoard={id:'B',title:'Winter',visibility:'personal',ownerUid:'u-mustafa',
        sharedWith:['daniyal@groovy.op','saim@groovy.op','umair@groovy.op'],
        sharedView:['umair@groovy.op'],sharedComment:['saim@groovy.op']};
      window.boardsOpenShare();`);
    const box=app.el('board-share-modal').innerHTML;
    return Promise.resolve('<div class="board-share-modal" style="display:flex;position:relative;min-height:560px">'+box+'</div>');
  },
  // A YouTube link card (Sept 2026, from the Milanote study #94 §12): the
  // 16:9 area with its play button, and the URL and title under it, at the
  // size a video card is born. Measured over a WHITE stand-in thumbnail, so
  // a play circle that stopped being opaque enough would show. The play
  // button is the control inside a drag surface — the shape this module has
  // lost clicks to five times — so its hit-test is the point.
  'boards — video, audio and map link cards':()=>{
    const app=loadApp({files:['js/boards.js'],session:{u:'afnan',name:'Afnan',role:'owner',uid:'u1'}});
    app.run(`_editBoard={id:'b1',title:'T',ownerUid:'u1',visibility:'personal'};
      _editConnectors=[];_boardsCardTrash=[];_boardsConnSel=null;_boardsCellFocus=null;
      _editCards=[
        {id:'v1',type:'link',linkUrl:'https://www.youtube.com/watch?v=aqz-KE-bpKQ',linkTitle:'Big Buck Bunny 60fps 4K – Official Blender Foundation Short Film',x:10,y:10,w:_BOARDS_VIDEO_W,h:_BOARDS_VIDEO_H},
        {id:'v2',type:'link',linkUrl:'https://vimeo.com/76979871',linkTitle:'The New Vimeo Player',x:370,y:10,w:_BOARDS_VIDEO_W,h:_BOARDS_VIDEO_H},
        {id:'a1',type:'link',linkUrl:'https://open.spotify.com/track/4PTG3Z6ehGkBFwjybzWkR8',linkTitle:'Never Gonna Give You Up',x:730,y:10,w:340,h:190},
        {id:'a2',type:'link',linkUrl:'https://soundcloud.com/forss/flickermood',linkTitle:'Flickermood by Forss',x:1090,y:10,w:340,h:255},
        {id:'m1',type:'link',linkUrl:'https://www.google.com/maps/place/Eiffel+Tower/@48.8583701,2.2944813,17z',linkTitle:'Eiffel Tower',x:1450,y:10,w:340,h:333}];
      _boardsSelection=new Set();`);
    const white='src="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'4\' height=\'3\'%3E%3Crect width=\'4\' height=\'3\' fill=\'%23ffffff\'/%3E%3C/svg%3E"';
    const cards=app.run(`_boardsRenderOrder().map(c=>_boardCardHTML(c,true)).join('')`)
      .replace(/src="https:\/\/i\.ytimg\.com[^"]*"/g,white)
      .replace(/(id="board-linku-v1"[^>]*>)/,'$1youtube.com/watch?v=aqz-KE-bpKQ')
      .replace(/(id="board-linkt-v1"[^>]*>)/,'$1Big Buck Bunny 60fps 4K – Official Blender Foundation Short Film')
      .replace(/(id="board-linku-v2"[^>]*>)/,'$1vimeo.com/76979871')
      .replace(/(id="board-linkt-v2"[^>]*>)/,'$1The New Vimeo Player')
      .replace(/(id="board-linku-a1"[^>]*>)/,'$1open.spotify.com/track/4PTG3Z6ehGkBFwjybzWkR8').replace(/(id="board-linkt-a1"[^>]*>)/,'$1Never Gonna Give You Up')
      .replace(/(id="board-linku-a2"[^>]*>)/,'$1soundcloud.com/forss/flickermood').replace(/(id="board-linkt-a2"[^>]*>)/,'$1Flickermood by Forss')
      .replace(/(id="board-linku-m1"[^>]*>)/,'$1google.com/maps/place/Eiffel+Tower').replace(/(id="board-linkt-m1"[^>]*>)/,'$1Eiffel Tower')
      // The live players point at hosts the sandbox cannot reach; the probe
      // measures the boxes, not their contents.
      .replace(/<iframe class="board-video-frame" src="[^"]*"/g,'<iframe class="board-video-frame" src="about:blank"');
    return Promise.resolve({widths:[1900],html:
      '<div class="board-stage" style="position:relative;height:360px;width:100%;overflow:hidden">'+
      '<div class="board-world" data-lod="near" style="position:absolute;left:0;top:0">'+cards+'</div></div>'});
  },
  'boards — photo cards':()=>{
    const app=loadApp({files:['js/boards.js'],session:{u:'afnan',name:'Afnan',role:'owner',uid:'u1'}});
    app.run(`_editBoard={id:'b1',title:'T',ownerUid:'u1',visibility:'personal'};
      _editConnectors=[];_boardsCardTrash=[];_boardsConnSel=null;_boardsCellFocus=null;
      const PIC='https://res.cloudinary.com/x/image/upload/v1/a.jpg';
      _editCards=[
        {id:'p1',type:'image',imageUrl:PIC,name:'FRONT',x:10,y:10,w:240,h:180},
        {id:'p2',type:'image',imageUrl:PIC,name:'BACK',color:'green',x:270,y:10,w:240,h:180},
        {id:'p3',type:'image',imageUrl:PIC,name:'LOCKED',locked:true,x:530,y:10,w:240,h:180},
        {id:'p4',type:'image',imageUrl:PIC,x:790,y:10,w:240,h:180},
        {id:'p5',type:'image',imageUrl:PIC,caption:'Rib order',labels:[{t:'approved',c:'green'}],reactions:{'👍':['u1']},x:10,y:210,w:240,h:0},
        {id:'p6',type:'image',x:270,y:210,w:170,h:120}
      ];
      _boardsSelection=new Set(['p1','p2','p3']);`);
    const cards=app.run(`_boardsRenderOrder().map(c=>_boardCardHTML(c,true)).join('')`)
      .replace(/src="[^"]*cloudinary[^"]*"/g,
        'src="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'4\' height=\'3\'%3E%3Crect width=\'4\' height=\'3\' fill=\'%23ffffff\'/%3E%3C/svg%3E"')
      // The badge is filled by _boardsPaintCommentBadges, which needs the
      // DOM; painted here the way it would be, on the unselected photo.
      .replace(/(id="board-cmt-p4"[^>]*style=")display:none/,'$1display:inline-flex').replace(/(id="board-cmt-p4"[^>]*>)/,'$12')
      .replace(/(id="board-cap-p5"[^>]*>)/,'$1Rib order').replace(/(id="board-label-p5-0"[^>]*>)/,'$1approved');
    return Promise.resolve({widths:[1900,1280],html:
      '<div class="board-stage" style="position:relative;height:460px;width:100%;overflow:hidden">'+
      '<div class="board-world" data-lod="near" style="position:absolute;left:0;top:0">'+cards+'</div></div>'});
  },
  /* The colour swatch (28 Sept 2026): a light and a dark colour in each
     display format, one with a label, and the picker. The value ink is
     computed per colour and the name bar is --dark/--on-dark, so both are
     measured in both themes. Names are filled in here the way the hydrate
     fills them in the app (textContent). */
  'boards — colour swatches':()=>{
    const app=loadApp({files:['js/boards.js'],session:{u:'afnan',name:'Afnan',role:'owner',uid:'u1'}});
    app.run(`_editBoard={id:'b1',title:'T',ownerUid:'u1',visibility:'personal'};
      _editConnectors=[];_boardsCardTrash=[];_boardsConnSel=null;_boardsCellFocus=null;
      _editCards=[
        {id:'w1',type:'swatch',hex:'#F5DEB3',x:10,y:10,w:220,h:230},
        {id:'w2',type:'swatch',hex:'#1B1B2F',fmt:'rgb',x:250,y:10,w:220,h:230},
        {id:'w3',type:'swatch',hex:'#75AE76',fmt:'hsl',name:'Brand leaf green for the winter drop',x:490,y:10,w:220,h:230},
        {id:'w4',type:'swatch',hex:'#FFFF00',fmt:'off',labels:[{t:'approved',c:'green'}],x:730,y:10,w:220,h:230}
      ];
      _boardsSelection=new Set(['w1']);window.boardsSwatchPicker('w1');`);
    let cards=app.run(`_boardsRenderOrder().map(c=>_boardCardHTML(c,true)).join('')`)
      .replace(/(id="board-label-w4-0"[^>]*>)/,'$1approved');
    ['w1','w2','w3','w4'].forEach(id=>{
      const nm=app.run(`_boardsSwatchLabel(_editCards.find(c=>c.id==='${id}'))`);
      cards=cards.replace(new RegExp('(id="board-swname-'+id+'"[^>]*>)'),'$1'+nm);
    });
    const picker=app.run(`document.getElementById('board-sheet').innerHTML`);
    return Promise.resolve({widths:[1900,1280],html:
      '<div class="board-stage" style="position:relative;height:280px;width:100%;overflow:hidden">'+
      '<div class="board-world" data-lod="near" style="position:absolute;left:0;top:0">'+cards+'</div></div>'+
      '<div class="board-sheet board-pop" style="position:relative;left:auto;top:auto;width:264px;max-height:none;overflow:visible">'+picker+'</div>'});
  },
  /* Pick colour's panel (29 Sept 2026): the sampled colour, the TCX and
     Pantone C tabs and the closest codes, with their Swatch buttons — both
     tabs rendered, since the probe cannot click one, plus the TCX tab with
     nothing loaded, which is what a fresh install shows. */
  'boards — Pick colour and the TCX / C tabs':()=>{
    const app=loadApp({files:['js/boards.js'],session:{u:'afnan',name:'Afnan',role:'owner',uid:'u1'}});
    app.run(`_editBoard={id:'b1',title:'T',ownerUid:'u1',visibility:'personal'};_editConnectors=[];
      _editCards=[{id:'ph',type:'image',imageUrl:'https://res.cloudinary.com/x/image/upload/a.jpg',x:0,y:0,w:200,h:200}];
      _BOARDS_PANTONE_EXTRA['19-1664 TCX']='#9E2A2B';_BOARDS_PANTONE_EXTRA['18-1662 TCX']='#C3202F';
      _BOARDS_PANTONE_EXTRA['11-0601 TCX']='#F4F5F0';_BOARDS_PANTONE_EXTRA['485 C']='#DA291C';
      _BOARDS_PANTONE_EXTRA['Cool Gray 11 C']='#53565A';
      _boardsTcxNames['19-1664 TCX']='True Red';_boardsTcxNames['18-1662 TCX']='Flame Scarlet with a longer name than fits';
      _boardsPickLast={hex:'#A02A2C',cardId:'ph',rect:{left:10,right:11,top:10,bottom:11,width:1,height:1}};`);
    const panel=sys=>{app.run(`_boardsPickSys='${sys}';_boardsPickShow();`);
      return '<div class="board-sheet board-pop" style="position:relative;left:auto;top:auto;width:300px;max-height:none;overflow:visible;margin-bottom:16px">'+
        app.run(`document.getElementById('board-sheet').innerHTML`)+'</div>';};
    const a=panel('TCX'),b=panel('C');
    app.run(`for(const k in _BOARDS_PANTONE_EXTRA)if(/TCX$/.test(k))delete _BOARDS_PANTONE_EXTRA[k];`);
    const empty=panel('TCX');
    return Promise.resolve({widths:[1900,420],html:a+b+empty});
  },
  // Product Library (js/product-library.js): the cards and filters, one product (two names, a barcode used twice, an open PO), the web of products, missing details, and the tabs of js/product-library-edit.js.
  ...Object.fromEntries([['the products','products',[],'_plib.fo=false'],['one product','p',['GP001','M']],['the web of products','web',[]],['missing details','missing',['fab']],['to approve','approve',[]],['the seasons','seasons',[]],['making time','time',[]],['the changes','changes',[]],['a new product','new',[]],['the tag lists','tags',['fabric']],['the web by tag','web',['Tops'],"_plib.r.by='design'"],['the filters','products',[],"_plib.fo=1;_plib.f.color=['Navy']"],['changing several','products',[],"_plib.fo=false;_PLIB_DO.bulk();_plib.bk.ids.add('GP001')"],['tags from a file','tags',['load'],"_plibD.sea={list:null};_plibD.tg={lists:{}};_plibD.P={};_plibD.art.GH002.seasons=['winter'];_plib.ld={name:'sample-tags-with-a-long-file-name-2026-12-25.json',use:new Set(),end:{ok:12,left:3,bad:['Sample Averyveryverylongunbrokenproductname (GH002): someone changed season meanwhile. Nothing was saved.']},list:['GP001','GH002','GSW003','GP005','GP404'].map((c,i)=>({id:'1000'+i,code:c,title:i===1?'Sample Averyveryverylongunbrokenproductname Hoodie | Heather Grey':'Sample Orbit Lantern Graphic Tee',set:{seasons:['spring','summer','autumn'],colour:'Slate','tags.fabric':'Cotton'}}))}"],['the trims','trims',['LBL']],['trims by size','p',['GH002','trims'],"_plibSet(_plibModel().by.get('GH002'),'trims',_plibD.trims.GH002.items.concat({itemCode:'',itemName:'',qtyPerPiece:1,pricePerUnit:null}))"],['a product for Raees','p',['GH002'],"session={u:'raees',name:'Raees',role:'store'}"],['the trims for Raees','trims',[],"session={u:'raees',name:'Raees',role:'store'}"]].map(([n,tab,a,more])=>['product library — '+n,()=>{
    const app=loadApp({files:['js/shared.js','js/ph-core.js','js/por-core.js','js/trims.js','js/product-library.js','js/product-library-edit.js','js/product-library-new.js','js/product-library-trims.js','js/product-library-load.js']});
    app.ctx.__a=a;app.ctx.__tab=tab;
    app.run(`session={uid:'u-afnan',u:'afnan',name:'Afnan',role:'owner'};currentPage='library';_posLoadAt=1;_posLoadFailed=[];allCustomProducts=[];
      allPOs=[{id:'PO-901',ts:2,code:'GP001',name:'Sample Orbit Lantern Graphic Tee',qty:1240,fabric:'Sample Jersey 220 combed, two sided',currentStage:'cutting',jobCopies:{printing:true,washing:true}}];
      _plibD={P:{art:{at:1,err:'unavailable'}},shopAt:1,noCode:[],art:{},shop:{},season:{GP001:'summer'},trims:{GP001:{name:'Another Product Entirely',items:[{itemName:'Sample main label with a long name',qtyPerPiece:1}]}},stock:{day:'2026-12-25',by:{GP001:{S:12,M:-3}},rest:{x:4}},sold:{GP001:{n:144,colour:'Slate'}}};
      ['GP001','GH002','GSW003','GD004','GP005'].forEach((c,i)=>{const n=i===1?'Sample Averyveryverylongunbrokenproductname Hoodie | Heather Grey':'Sample Orbit Lantern Graphic Tee';_plibD.art[c]={code:c,name:n,active:i!==4};
        _plibD.shop[c]={status:i===2?'draft':'active',img:'',titles:[i?n:'Sample Orbit Lantern Graphic Tee | Slate',...(i?[]:['Quartz Falcon'])],sizes:['S','M'],v:{S:{barcode:'891000000001',price:2490},M:{barcode:i?'':'891000000001',price:2990}}};});
      Object.assign(_plibD.art.GP001,{sizeChart:{img:'',rows:[{m:'Chest',v:{S:'20',M:'21'}}]},work:{printing:{vendor:'Asghar Printing'}},log:[{at:'2026-12-20T09:00:00.000Z',by:'ammar',f:'work',from:'empty',to:'Printing (Asghar Printing)'}]});
      Object.assign(_plibD.art.GP001,{family:'F1',colour:'Slate',group:'Tops',kind:'T-shirts',style:'Round neck',tags:{color:['Grey','Navy'],design:'Printed',fabric:'Cotton'}});Object.assign(_plibD.art.GP005,{family:'F1',active:true,colour:'Averyverylongcolourname'});
      Object.assign(_plibD,{items:{at:Date.now(),list:[{code:'LBL',name:'Sample main label with a long name',unit:'pcs',balance:12400}]}});Object.assign(_plibD.trims.GP001.items[0],{itemCode:'LBL',pricePerUnit:4});
      Object.assign(_plibD.trims.GP001,{id:'s',up:1,log:[]});_plibD.trims.GH002={name:_plibD.art.GH002.name,id:'t',up:1,log:[{at:'2026-12-20T09:00:00.000Z',by:'raees',f:'trims',from:'empty',to:'1 Sample main label'}],items:[{itemCode:'LBL',itemName:'Sample main label with a long name',qtyPerPiece:1,pricePerUnit:4,bySize:{M:{itemCode:'LBL-LARGE-EXTRA',itemName:'Sampleaveryverylongunbrokenlabelname',qtyPerPiece:2,pricePerUnit:6.5}}},{itemCode:'ZIP-60',itemName:'Sample metal zip 60 cm',qtyPerPiece:1,pricePerUnit:85}]};
      _plib.r={tab:__tab,a:__a};${more||''}`);
    app.run('_plibPaint()');   // the harness document hands out each part by id; the frame is the one plibRenderPage writes
    let h=`<div id="plib"><header class="plib-head"><h1>Product Library</h1><input type="search" id="plib-q" aria-label="Search products"><div id="plib-st"></div><nav id="plib-tabs"></nav></header><div id="plib-err"></div><div id="plib-body"></div>${app.run('_PLIB_BAR').replace(' hidden','')}</div>`;
    ['plib-st','plib-tabs','plib-err','plib-body','plib-save-t'].forEach(id=>{h=h.replace(new RegExp('(id="'+id+'"[^>]*>)'),(x)=>x+app.el(id).innerHTML);});
    return Promise.resolve({widths:n==='the filters'?[1900,1280]:[1900,1280,420],html:'<div id="main-content">'+h+'</div>'});   // on a phone the open filter panel covers the page on purpose
  }])),
  // The Store: a PO whose trims differ by size, on the Issue Stock screen and on the request (js/store.js with js/trims.js).
  ...Object.fromEntries(['the issue screen','the request'].map(n=>['store trims by size — '+n,()=>{
    const app=loadApp({files:['js/trims.js','js/store.js'],session:{u:'raees',name:'Raees',role:'store'},globals:{allItems:[{code:'NL4',name:'Sample tops label black with a long name',unit:'pcs',sizeSpecific:true,sizes:{S:3000,M:20,L:900,XL:12}},{code:'ZIP-60',name:'Sample zip',unit:'pcs',balance:40}],allTemplates:[],allPoEditRequests:[],allPoIssueRequests:[],allActivePOs:[],_issueViewingId:'R'}});
    app.run(`const __po={id:'PO-120',qty:200,sizes:{S:30,M:60,L:60,XL:40}},__t=[{itemCode:'NL4',itemName:'Sample tops label black with a long name',qtyPerPiece:1,bySize:{XL:{itemCode:'NL4',itemName:'x',qtyPerPiece:2}}},{itemCode:'ZIP-60',itemName:'Sample zip',qtyPerPiece:1}],__n=trimNeed(__t,__po);
      renderPoIssueBody(__po,{items:__t});allPoIssueRequests=[{id:'R',poId:'PO-120',poName:'Sample Orbit Tee',poQty:200,status:'pending',note:__n.note,snapshot:__n.lines.map((l,i)=>({...l,lineId:'L'+i,issued:0}))}]`);
    return Promise.resolve({widths:[1280,420],html:'<div id="main-content"><div class="card">'+(n==='the request'?app.run('renderPoIssuePickList()'):app.el('iss-po-body').innerHTML)+'</div></div>'});
  }])),
  /* Color Library ▸ TCX codes (29 Sept 2026): the tabs, the search box and
     the grid of reference rows, one of them already in the library and one
     with a name too long for its row. The real book file is parsed. */
  'color library — the TCX codes tab':()=>{
    const app=loadApp({files:['js/shared.js','js/auth.js','js/embellishments.js']});
    const book=JSON.parse(require('fs').readFileSync(require('path').join(__dirname,'..','assets','data','pantone-tcx.json'),'utf8'));
    book.colors.unshift(['99-9999','An unusually long colour name that must ellipsize, not push','#123456']);
    app.run(`session={uid:'u1',u:'ammar',name:'Ammar',role:'owner'};currentPage='color-library';
      allColors=[{_id:'a',colorName:'True Red',pantoneCode:'19-1664 TCX',hexApprox:'#BF1932',status:'active'}];
      _colorLibTab='tcx';_tcxBook=_tcxParse(${JSON.stringify({colors:book.colors.slice(0,40).concat(book.colors.filter(r=>r[0]==='19-1664'))})});_tcxState='ok';_tcxShown=41;`);
    return Promise.resolve('<div id="main-content">'+app.run(`renderColorLibraryPage()`)+'</div>');
  },
  /* The Pantone C codes tab (29 Sept 2026): the same row as TCX, derived from
     the app's built-in C list plus the library. */
  'color library — the Pantone C codes tab':()=>{
    const app=loadApp({files:['js/shared.js','js/auth.js','js/embellishments.js']});
    app.run(`session={uid:'u1',u:'ammar',name:'Ammar',role:'owner'};currentPage='color-library';
      allColors=[{_id:'a',colorName:'An unusually long colour name that must ellipsize, not push',pantoneCode:'PANTONE 438 C',hexApprox:'#5C3317',status:'active'}];
      _colorLibTab='c';`);
    return Promise.resolve('<div id="main-content">'+app.run(`renderColorLibraryPage()`)+'</div>');
  },
  /* Labels, Reactions and Comments as popovers (Sept 2026). The comment
     rows put literal initials on --cat-* tokens with --on-dark ink, in both
     themes — the one place an avatar's ink could go unreadable — and every
     checkbox row, category button and emoji is hit-tested. The label
     text and comment bodies are hydrated in the browser, since the module
     writes them with textContent. */
  'boards — labels, reactions and comment panels':()=>{
    const app=loadApp({files:['js/boards.js'],session:{u:'afnan',name:'Afnan Bhatti',role:'owner',uid:'u1'}});
    app.run(`_editBoard={id:'b1',title:'Winter Drop',ownerUid:'u1',visibility:'shared'};
      _editCards=[Object.assign(_boardsNewCard('text'),{id:'n1',text:'a',labels:[{t:'Ready for printing',c:'green'},{t:'Pattern done',c:'blue'},{t:'Needs review',c:'red'}],reactions:{'🔥':['u1']}})];
      _editConnectors=[];_boardsSelection=new Set(['n1']);_boardsCardTrash=[];_boardsConnSel=null;_boardsCellFocus=null;
      _boardsComments=[{id:'c1',cardId:'n1',ts:Date.now()-60000,text:'follow this one',byName:'Afnan Bhatti',byUid:'u1'},{id:'c2',cardId:'n1',ts:Date.now(),replyTo:'c1',text:'on it',byName:'Daniyal Tufail',byUid:'u2'},{id:'c3',cardId:'n1',ts:Date.now(),text:'ok',byName:'Sami',byUid:'u3'},{id:'c4',cardId:'n1',ts:Date.now(),text:'x',byName:'Mustafa Khan',byUid:'u4'},{id:'c5',cardId:'n1',ts:Date.now(),text:'y',byName:'Ammar Shah',byUid:'u5'},{id:'c6',cardId:'n1',ts:Date.now(),text:'z',byName:'Umair',byUid:'u6'}];`);
    const grab=()=>app.run(`document.getElementById('board-sheet').innerHTML`);
    app.run(`_boardsRenderLabelSheet('n1','')`);const labels=grab();
    app.run(`_boardsRenderReactionSheet('n1','')`);const reacts=grab();
    app.run(`_boardsCommentPopCard='n1';_boardsRenderCommentPop()`);const cmts=grab();
    const pop=(inner,w)=>'<div class="board-sheet board-pop" style="position:relative;left:auto;top:auto;width:'+w+'px;max-height:none;overflow:visible">'+inner+'</div>';
    return Promise.resolve({widths:[1900,1280],html:
      // The panes scroll in the app; here everything is laid out flat, or a
      // scrolled-away emoji reads as "covered" (the documented false hit).
      '<style>.board-emoji-pane{height:auto}.board-emoji-scroll,.board-emoji-cats,.board-cpop-list,.board-label-list{overflow:visible;max-height:none}</style>'+
      // Stacked, not side by side: the app never shows two at once, and a
      // row of three lets one panel's rows sit under another's emoji.
      '<div style="display:flex;flex-direction:column;gap:28px;align-items:flex-start">'+pop(labels,330)+pop(reacts,380)+pop(cmts,320)+'</div>'+
      '<script>'+
      '["Ready for printing","Pattern done","Needs review"].forEach(function(t,i){var e=document.getElementById("board-lrow-"+i);if(e)e.textContent=t});'+
      'var bn=document.getElementById("board-label-boardname");if(bn)bn.textContent="Winter Drop";'+
      '[["c1","Afnan Bhatti","follow this one"],["c2","Daniyal Tufail","on it"],["c3","Sami","ok"],["c4","Mustafa Khan","x"],["c5","Ammar Shah","y"],["c6","Umair","z"]].forEach(function(c){var n=document.getElementById("board-cpop-name-"+c[0]);if(n)n.textContent=c[1];var t=document.getElementById("board-cpop-text-"+c[0]);if(t)t.textContent=c[2]});'+
      '</script>'});
  },
  'boards — the tool rail':()=>{
    const app=loadApp({files:['js/boards.js'],session:{u:'afnan',name:'Afnan',role:'owner',uid:'u1'}});
    app.run(`_editBoard={id:'b1',title:'T',ownerUid:'u1',visibility:'personal'};
      _editCards=[];_editConnectors=[];_boardsSelection=new Set();
      _boardsCardTrash=[];_boardsConnSel=null;_boardsCellFocus=null;
      _boardsRenderRail();`);
    const inner=app.run(`document.getElementById('board-rail').innerHTML`);
    // 660px is a 768px-tall laptop minus the app top bar — the height at
    // which the old pill clipped.
    /* THE HOVER CUE IS DELIBERATELY NOT MEASURED HERE, and the attempt is
       worth recording. A second copy with .cue-on forced was tried: it
       proves nothing, because the cue is an ::after and this probe
       enumerates ELEMENTS, and at 420px the rail docks to the bottom of its
       wrapper so two copies reported each other as covering the Image tool —
       a false failure of the fragment, not of the layout. The cue's geometry
       is a one-off measurement recorded in css/main.css; its SCOPE is held
       by tests/invariants.test.js. */
    /* TWO TIERS, TWO VIEWPORTS (Sept 2026). The rail is sized by a
       min-height media query — 22px icons and a 61px pitch from 880px of
       viewport up, the compact rail below — so the wrapper is sized like
       the real stage (the viewport minus the board's own top bar; the
       canvas is a fixed takeover, so the app bar is not above it) and the
       fragment is run at a 1000px viewport (large tier, ~808px of rail) AND
       a 768px viewport (compact tier, ~623px of rail). Each tier was
       measured once with scratchpad/measure-rail.js.

       THE HEIGHTS ARE VIEWPORT HEIGHTS, AND THAT TOOK A CI FAILURE TO GET
       RIGHT. A fragment declaring heights is served inside an iframe of
       exactly that box (see the server below), because --window-size sets
       the WINDOW and the browser keeps an unpredictable slice of it: this
       machine left 100vh at 681 for a 768px window and the CI runner left
       647, so the same rail reported client:631 here and client:575 there
       and failed only on CI — the probe measuring the runner's chrome.
       Framed, the stage is exactly h-50: 950 and 718, everywhere.

       What that costs, stated rather than buried: the old 631 was smaller
       than the truth, so the check used to fire at 13 tools (673 compact)
       and now fires at 14. The guard is still real — the rail must not
       scroll — it is just no longer accidentally strict.

       STILL OPEN, and deliberately not decided here: what a 768px-tall
       LAPTOP really leaves. CLAUDE.md puts a 900px screen at ~790px of
       viewport, i.e. ~110px of OS and browser chrome; the same subtraction
       makes a 768px screen ~658px of viewport and a ~608px stage, which
       the 623px compact rail would NOT fit. That is a product question
       about the shortest screen we support, not a probe setting, so it is
       flagged for a human rather than answered by choosing a number.
       NOT at 420px: a wrapper one viewport tall plus the probe's own output
       block overflows the page, the vertical scrollbar takes 15px off the
       phone dock, and the Image tool then sits 4px past its right edge —
       reported as "covered" by the wrapper. That dock scrolls sideways by
       design and is measured at REAL phone widths (this probe's 420 is a
       clamped 500) by tests/smoke-phone.js, the same reason the top-bar
       fragments opt out. */
    return Promise.resolve({widths:[1900,1280],heights:[1000,768],html:
      '<div style="position:relative;height:calc(100vh - 50px);width:100%;overflow:hidden">'+
      '<div class="board-rail" id="board-rail">'+inner+'</div></div>'});
  },
  // Home's Boards panel: a row is a tile, a name that must ellipsize rather
  // than collapse, a meta line, a state word and an Open button — the exact
  // shape that crushed the Profile directory's names to 0px when the name
  // shared a flex row with fixed-width actions.
  // A link preview is a picture above two clamped text rows inside a fixed
  // height card — the exact shape that erased a sub-board card's title when
  // labels and reactions took the room. Rendered at the birth size too, so
  // a card somebody shrank still shows its title rather than nothing.
  'boards — link preview cards':()=>{
    const app=loadApp({files:['js/boards.js'],session:{u:'afnan',name:'Afnan',role:'owner',uid:'u1'}});
    app.run(`_editBoard={id:'b1',zoom:1,panX:0,panY:0,visibility:'shared',ownerUid:'u1',title:'T'};
      _editConnectors=[];_boardsSelection=new Set();_editUnsorted=[];moodBoards=[];
      _editCards=[
        {id:'lp',type:'link',x:10,y:10,w:250,h:280,
         linkUrl:'https://scuffers.com/collections/hoodies/products/club-navy-zipper',
         linkTitle:'Club Navy Zipper — heavyweight rugby stripe hoodie, navy/ecru',
         linkDesc:'Scuffers® Official Website. Everyday Urban Aesthetics. As Always, With Love',
         linkSite:'scuffers.com',
         linkImage:'https://res.cloudinary.com/deww4lpym/image/upload/v1/hero.jpg'},
        {id:'ln',type:'link',x:280,y:10,w:250,h:150,
         linkUrl:'https://example.com/a',linkTitle:'A page with no picture at all',
         linkDesc:'And a description long enough to need the second line it is given',
         linkSite:'example.com'},
        {id:'lt',type:'link',x:550,y:10,w:170,h:120,
         // The SMALLEST a link card gets, WITH a picture — so the show/hide
         // toggle is rendered on the card whose resize grip is nearest it.
         // A control tucked into a corner another control already owns is
         // this module's most repeated bug.
         linkUrl:'https://example.com/b',linkTitle:'Still at the birth size',linkSite:'example.com',
         linkImage:'https://res.cloudinary.com/deww4lpym/image/upload/v1/hero.jpg'},
        {id:'lo',type:'link',x:740,y:10,w:250,h:150,linkPreviewOff:true,
         linkUrl:'https://scuffers.com/collections/hoodies/products/club-navy-zipper',
         linkTitle:'Preview turned off — still a link',
         linkDesc:'The picture is hidden and the three rows keep their room',
         linkSite:'scuffers.com',
         linkImage:'https://res.cloudinary.com/deww4lpym/image/upload/v1/hero.jpg'}
      ];`);
    const html=app.run(`_editCards.map(c=>_boardCardHTML(c,true)).join('')`);
    // The text is hydrated with textContent, so it has to be put back the
    // same way the canvas does it or the fragment measures empty boxes.
    const fill=app.run(`JSON.stringify(_editCards.map(c=>({id:c.id,t:c.linkTitle||'',u:c.linkUrl||'',d:c.linkDesc||''})))`);
    return Promise.resolve(
      '<div class="board-world" data-lod="near" style="position:relative;height:420px">'+html+'</div>'+
      '<script>' +
      'JSON.parse(' + JSON.stringify(fill) + ').forEach(function(c){' +
      'var t=document.getElementById("board-linkt-"+c.id);if(t)t.textContent=c.t;' +
      'var u=document.getElementById("board-linku-"+c.id);if(u)u.textContent=c.u;' +
      'var d=document.getElementById("board-linkd-"+c.id);if(d)d.textContent=c.d;});' +
      '<\/script>');
  },
  'boards — Home’s Boards panel':()=>{
    const app=loadApp({files:['js/boards.js'],session:{u:'afnan',name:'Afnan',role:'owner',uid:'u1'}});
    app.run(`_editBoard={id:'H',isHome:true,title:'Home',ownerUid:'u1',visibility:'personal',zoom:1,panX:0,panY:0};
      _editConnectors=[];_boardsSelection=new Set();_editUnsorted=[];
      _boardsTrayOpen=true;_boardsPanelQuery='';_boardsPanelFilter='all';
      _boardsHomePanelCollapsed=false;
      moodBoards=[
        {id:'H',isHome:true,ownerUid:'u1',title:'Home',cards:[],visibility:'personal'},
        // The name Afnan's panel truncated to "WINTER D…", plus a longer one
        // still, so the two-line clamp is measured rather than assumed.
        {id:'A',title:'Winter Drop 2027 — fleece, outerwear and the full tech-pack reference dump',
         ownerUid:'u1',ownerName:'Afnan',visibility:'shared',updatedAt:9,color:'#7C3AED',icon:'W',
         cards:[{id:'i1',type:'image',imageUrl:'https://res.cloudinary.com/x/image/upload/a.jpg',x:0,y:0,w:170,h:120},
                {id:'f1',type:'file',fileUrl:'https://res.cloudinary.com/x/raw/upload/t.pdf',x:0,y:0,w:200,h:110}]},
        {id:'B',title:'WINTER DUMP 2K27',ownerUid:'u2',ownerName:'Ammar',visibility:'personal',updatedAt:5,cards:[]},
        // A board wearing an uploaded PICTURE rather than a letter.
        {id:'C',title:'Lowkey Heat ’26',ownerUid:'u1',visibility:'shared',updatedAt:3,color:'#C2410C',
         coverUrl:'https://res.cloudinary.com/deww4lpym/image/upload/v1/cover.jpg',cards:[]}
      ];
      _editCards=[{id:'c1',type:'board',boardId:'B',x:0,y:0,w:200,h:124}];`);
    app.run(`_editBoard.isHome=true;(function(){
      const host=document.createElement('div');
      host.id='board-panel-host';
      host.innerHTML=_boardsTrayHTML(true);
      document.body.appendChild(host);
      _boardsPanelHydrate();
      return true;})()`);
    const inner=app.run(`document.getElementById('board-panel-host').innerHTML`);
    // THE NAMES HAVE TO BE FILLED HERE. _boardsPanelHydrate walks
    // document.getElementById, and the harness's DOM does not parse an
    // innerHTML string into findable elements — so calling it above does
    // nothing and every row measured EMPTY. This fragment claimed to prove
    // "the whole name is visible" and was measuring blank boxes until the
    // name became clickable and the probe reported it as a zero-size
    // control. Filled in the real browser instead, like the link-preview
    // and far-zoom fragments already are.
    const names=app.run(`JSON.stringify(_boardsHomeList().map(b=>({id:b.id,t:b.title||''})))`);
    // .board-tray is position:absolute inside the canvas wrap, so the
    // fragment supplies that containing block rather than letting it escape
    // to the page and measure nothing.
    return Promise.resolve(
      '<div style="position:relative;height:620px;width:100%;overflow:hidden">'+inner+'</div>'+
      '<script>' +
      'JSON.parse(' + JSON.stringify(names) + ').forEach(function(b){' +
      'var e=document.getElementById("board-panel-n-"+b.id);if(e)e.textContent=b.t;});' +
      '<\/script>');
  },
  'boards — the trash panel':()=>{
    const app=loadApp({files:['js/boards.js'],session:{u:'afnan',name:'Afnan',role:'owner',uid:'u1'}});
    app.run(`_editBoard={id:'b1',title:'T',ownerUid:'u1',visibility:'personal'};
      _editCards=[];_editConnectors=[];_boardsSelection=new Set();
      _boardsCardTrashOpen=true;_boardsCardTrashTab='mine';
      const now=Date.now();
      _boardsCardTrash=[
        {id:'e1',card:{id:'g1',type:'text',text:'Winter Drop 2027 — fleece weight comparison against last season, full tech pack notes'},
         conns:[],byUid:'u1',byName:'Afnan',at:now},
        {id:'e2',card:{id:'g2',type:'file',fileName:'swatch-card.pdf'},conns:[],byUid:'u1',byName:'Afnan',at:now},
        {id:'e3',card:{id:'g3',type:'table',rows:[['A']]},conns:[],byUid:'u1',byName:'Afnan',at:now-86400000}
      ];`);
    // Render through the real function into the real host, then hand back
    // what it produced — the panel hydrates its text with textContent, so
    // reading innerHTML after the call is the only way to see the rows.
    app.run(`(function(){
      const host=document.createElement('div');
      host.id='board-ctrash-panel';host.className='board-ctrash-panel';
      document.body.appendChild(host);
      _boardsRenderTrash();
      return true;})()`);
    const inner=app.run(`document.getElementById('board-ctrash-panel').innerHTML`);
    // The host itself is position:absolute inside the canvas wrap, so the
    // fragment supplies that containing block rather than letting it
    // escape to the page and measure nothing.
    return Promise.resolve(
      '<div style="position:relative;height:620px;width:100%">'+
      '<div class="board-ctrash-panel" style="display:flex">'+inner+'</div></div>');
  },
  'boards — a card wearing labels, reactions and captions':()=>{
    const app=loadApp({files:['js/boards.js']});
    app.run(`_editBoard={id:'b1',zoom:1,panX:0,panY:0,visibility:'shared',ownerUid:'u1',title:'T'};
      _editConnectors=[];_boardsSelection=new Set();
      moodBoards=[{id:'CHILD',title:'Winter Drop 2027',cards:[{id:'x'}],visibility:'shared',ownerUid:'u1'}];
      _editCards=[
        {id:'sb',type:'board',boardId:'CHILD',x:10,y:10,w:200,h:104,
         labels:[{t:'QA-LABEL',c:'grey'}],reactions:{'A':['u2']}},
        {id:'fl',type:'file',x:10,y:210,w:200,h:140,caption:'Approved 12 Sep',
         fileUrl:'https://res.cloudinary.com/x/raw/upload/v1/t.pdf',
         fileName:'winter-techpack-v4.pdf',fileSize:2841193},
        {id:'or',type:'board',boardId:'',x:10,y:420,w:200,h:104},
        // A note at EXACTLY its minimum height wearing a label and two
        // reactions: the foot's chips have to fit under the text at that
        // height, so a chrome constant that under-counts the foot clips them
        // here (the note is placed at h:0 and grown by the render).
        {id:'mn',type:'text',x:230,y:10,w:220,h:0,text:'Dye lot 4 — rib order',
         labels:[{t:'see this',c:'green'}],reactions:{'A':['u2'],'B':['u1','u2']}}
      ];`);
    let html=app.run(`_editCards.map(c=>_boardCardHTML(c,true)).join('')`);
    // Hydrated at runtime with textContent; written in here so it can be measured.
    html=html.replace(/(id="board-label-sb-0"[^>]*>)/,'$1QA-LABEL')
             .replace(/(id="board-label-mn-0"[^>]*>)/,'$1see this')
             .replace(/(<div class="board-card-body board-text-body"[^>]*id="board-txt-mn"[^>]*>)/,'$1Dye lot 4 — rib order')
             .replace(/(id="board-cap-fl"[^>]*>)/,'$1Approved 12 Sep');
    return Promise.resolve(
      '<div style="position:relative;overflow:hidden;height:600px;width:100%">'+html+'</div>');
  },
  // The Cutting / Issue Registry's filter bar: a wrapping row of six preset
  // buttons with an inline CUT DATE label, the range caption under the stat
  // tiles, and the day headers in the list — each of which puts a label and
  // a number in one justify-between row, the shape that crushed the Profile
  // directory's names to 0px. Both date-bar states are rendered so the
  // custom from/to inputs are measured too. The hit-test matters here: the
  // presets are the controls the whole feature is operated with.
  'cutting registry — cut-date filter':()=>{
    const esc=x=>String(x==null?'':x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const day=n=>{const d=new Date();d.setDate(d.getDate()-n);
      const p=v=>String(v).padStart(2,'0');
      return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`;};
    const iss=(i,date,ts)=>({gpType:'fabric',id:'GP-34'+i,ts,date,poId:'PO-1'+i,
      articleName:'EFFORTLESS TEE — FADED OLIVE',articleCode:'GP09'+i,
      fabricType:'Jersey Heavy',fabricGsm:248,fabricColor:'Slate Grey',fabricUnit:'kg',
      plannedQty:90+i,totalBundles:4,fabricQty:26.9,rollsCount:1,avgConsumption:0.2989,
      sizeBreakdown:[{size:'S',qty:15,bundles:[15]},{size:'M',qty:30,bundles:[30]},
                     {size:'L',qty:30,bundles:[30]},{size:'XL',qty:15,bundles:[15]}],
      issuer:'Uzaib',cutMaster:'Hassan',regIncomplete:i===2,
      regLabels:i===1?[{text:'PRINTING',bg:'#ede9fe',fg:'#5b21b6'}]:[]});
    const app=loadApp({files:['js/fabric.js'],currentPage:'',globals:{
      allPasses:[iss(1,day(0),5e3),iss(2,day(0),4e3),iss(3,day(1),3e3),iss(4,day(4),2e3)],
      allFabricInventory:[],allFabricMovements:[],allPOs:[],_gpEsc:esc}});
    const card=app.run('renderFabricIssueRegistry()');
    // …and the same bar in its custom state, which the reset above clears.
    app.run(`(_fabRegDate={preset:'custom',from:'${day(7)}',to:'${day(0)}'},1)`);
    const custom=app.run('_fabRegDateBarHTML()');
    return Promise.resolve(card+'<div class="card">'+custom+'</div>');
  },

  // The Creator Database (Marketing M1): stat tiles, filter bar, a table
  // carrying every tier chip (including the "manual" badge and an unscored
  // row) and the Needs completion column. The table is allowed to scroll
  // sideways inside its own wrapper at 420px; the page must not.
  // The Pattern Hub measurement grid. The size headers must sit over their
  // own input boxes: they were right-aligned in a column stretched to the
  // full card width while the 64px input sat at its left edge, so every
  // label drifted ~135px right — the XS label landed over the S box.
  // NOTE: this probe does not measure ALIGNMENT, only zero-width text,
  // overflow, hit-testing and contrast. The alignment itself is a one-off
  // Chromium measurement (135px drift before, 0px after) and is held here
  // only as the markup rule, in tests/patterns.test.js.
  'pattern hub — measurement grid':()=>{
    const LS={getItem:()=>null,setItem(){},removeItem(){}};
    const tpl={id:'pant',label:'Pants & trousers',poms:[
      {key:'waist_relaxed',label:'Waist (relaxed)',howTo:'Lay flat. Across the top of the waistband, edge to edge, without stretching.'},
      {key:'hip',label:'Hip',howTo:'Across the widest point of the seat, lying flat, at the crotch line.'},
      {key:'inseam',label:'Inseam',howTo:'From the crotch seam down to the bottom of the leg, along the inner seam.'}]};
    const block={id:'ptn_0004',code:'PTN-0004',name:'LIVE IN PANTS',category:'GST',status:'active',
      sizeAxis:'alpha',sizes:['XS','S','M','L','XL','2XL'],sampleSize:'M',pomTemplate:'pant',
      extraPoms:[{key:'cuff',label:'Cuff'}],grid:{M:{hip:22.5}},hook:null,slot:null,
      fit:'Baggy',tracedBy:'Hassan',createdAt:'2026-09-17'};
    const mk=session=>{
      const app=loadApp({files:['js/patterns.js'],currentPage:'pattern-block',session,globals:{localStorage:LS}});
      app.run('pomTemplates='+JSON.stringify([tpl])+';_ptnPomsLoaded=true;patterns=['+JSON.stringify(block)+'];_ptnBlocksLoaded=true;');
      return app.run('_ptnGridCardHTML(_ptnBlock("ptn_0004"))');
    };
    // The editable grid (an admin) and the read-only one (cutting), since
    // they build different cells and both have to line up.
    return mk({uid:'u1',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'})
         + mk({uid:'u2',u:'uzaib',name:'Uzaib',role:'viewer',email:'uzaib@groovy.op'});
  },

  // The Pattern Hub card on the Dashboard (M7). Four stat tiles in one flex
  // row plus a two-line caption — the same justify/flex shape that crushed
  // the Profile directory's names to 0px, and it has to survive 420px.
  // Rendered twice: populated, and in its failed-read state, whose message
  // is the longest string the card can carry.
  'pattern hub — dashboard card':()=>{
    const LS={getItem:()=>null,setItem(){},removeItem(){}};
    const data={
      articles:[
        {id:'GST060',code:'GST060',name:'Live in Pants | Ash',brand:'groovy',category:'GST',needsPattern:true,active:true,patternId:'ptn_0007'},
        {id:'GST062',code:'GST062',name:'Live in Pants | Cool',brand:'groovy',category:'GST',needsPattern:true,active:true,patternId:null},
        {id:'GHW001',code:'GHW001',name:'Cap',brand:'groovy',category:'GHW',needsPattern:false,active:true,patternId:null}
      ],
      patterns:[
        {id:'ptn_0007',code:'PTN-0007',name:'Live In Pants block',category:'GST',status:'active',sizeAxis:'alpha',sizes:['S','M'],hook:3,slot:2,extraPoms:[{key:'hem',label:'Hem'}],grid:{S:{hem:22},M:{hem:23}},labelPrinted:{S:{at:'2030-01-01'},M:{at:'2030-01-01'}}},
        {id:'ptn_0011',code:'PTN-0011',name:'Half-done block',category:'GST',status:'active',sizeAxis:'alpha',sizes:['S','M'],extraPoms:[{key:'hem',label:'Hem'}],grid:{S:{hem:22}},labelPrinted:{}}
      ],
      pattern_slots:[],
      pattern_notices:[{id:'n1',patternId:'ptn_0007',patternCode:'PTN-0007',revisionN:2,summary:'Hem shortened',lines:[],articleCodes:['GST060'],status:'open',raisedAt:'2026-09-17'}]
    };
    const app=loadApp({files:['js/patterns.js'],currentPage:'dashboard',
      session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'},
      globals:{localStorage:LS,
        doc:(db,...rest)=>({key:rest.join('/')}),
        collection:(db,...rest)=>({name:rest.join('/')}),
        getDoc:async()=>({exists:()=>false,data:()=>({})}),
        getDocs:async ref=>({docs:(data[String(ref&&ref.name||'')]||[]).map(r=>({id:r.id,data:()=>r}))})}});
    return app.run('_ptnPoEnsure()').then(()=>{
      const card=app.run('renderPatternDashboardWidget()');
      const ok=card.replace('Loading…',app.run('_ptnDashBodyHTML()'));
      const bad=card.replace('Loading…',app.run("_ptnFailed.articles=true;_ptnDashBodyHTML()"));
      return ok+bad;
    });
  },

  'marketing — creator database':()=>{
    const LS={getItem:()=>null,setItem(){},removeItem(){}};
    const rows=[
      {ig_handle:'saritasangrez',name:'Sarita Sangrez',tier:'A',score:82,follower_count:128000,engagement_rate:0.052,city:'Lahore',niche:['Fashion Creator','Content Creator'],status:'active'},
      {ig_handle:'night_flarz',name:'Night Flarz',tier:'B',score:61,follower_count:42000,engagement_rate:0.031,city:'Karachi',niche:['Content Creator'],status:'active',tier_is_override:true,tier_formula:'C',tier_override_reason:'Strong past sales',avg_likes:1200,avg_comments:100,avg_views:30000,data_source:'api',api_fetched_at:Date.now()-3600000},
      {ig_handle:'st4rr.doll',name:'',tier:'C',score:35,follower_count:12000,engagement_rate:0.02,city:'Islamabad',niche:['Blogger','Meme/Comedy','Fitness'],status:'do_not_use'},
      {ig_handle:'shoaibkhn.t',name:'Shoaib Khan',tier:'below_threshold',score:60,follower_count:500000,engagement_rate:0.005,city:'Rahim Yar Khan',niche:[],status:'blacklisted'},
      {ig_handle:'shadysaidthat',name:'',tier:null,score:null,follower_count:null,engagement_rate:null,city:'',niche:[],status:'active'}
    ].map((r,i)=>Object.assign({id:'cr_'+i},r));
    const app=loadApp({files:['js/auth.js','js/marketing.js'],currentPage:'mkt-creators',
      session:{uid:'u1',u:'ammar',name:'Ammar',role:'owner',email:'ammar@groovy.op'},
      globals:{localStorage:LS,getDocs:async()=>({docs:rows.map(r=>({id:r.id,data:()=>r}))})}});
    return app.run('loadMarketingCreators()').then(()=>{
      const page=app.run('renderMarketingCreators()');
      app.run("_mktFilter.view='incomplete'");
      const incomplete=app.run('_mktListHTML()');
      // The creator form: the "Fetch from Instagram" row sits beside the
      // Source picker and must stay reachable at phone width.
      app.run("window.mktOpenCreator('cr_1')");
      const fetched=app.bodyHtml('mkt-modal-back');
      app.run("window.mktOpenCreator('')");
      const blank=app.bodyHtml('mkt-modal-back');
      // The niche tag screen. A row is a flexing name beside fixed-width
      // buttons inside a modal — the exact shape that rendered every name
      // in the Profile directory at 0px. The messy tag is in the fragment
      // so the "needs tidying" chip is measured too.
      app.run('mktNicheTags=["Streetwear"];mktNicheTagsLoaded=true');
      app.run('mktCreators=mktCreators.concat([{id:"cr_messy",ig_handle:"x",niche:[String.fromCharCode(34)+"Blogger"+String.fromCharCode(34)]}])');
      app.run('window.mktOpenNicheTags()');
      const tags=app.bodyHtml('mkt-modal-back');
      return page+incomplete+fetched+blank+tags;
    });
  },

  // The Dispatch Log (Marketing M2): the list with every status and Day-7
  // state, plus the log form with a creator and two products picked, and
  // the Day-7 capture form. Modals are rendered as their inner card only —
  // the fixed backdrop is shared app chrome, not this page's layout.
  // Paid PR Approvals (Marketing M3): the page, a pending request as the
  // APPROVER sees it (Approve / Reject reachable), and an approved one with
  // the payment form. The approve/reject buttons are the gate's only UI, so
  // the hit-test matters most here.
  'marketing — paid PR approvals':()=>{
    const LS={getItem:()=>null,setItem(){},removeItem(){}};
    const now=Date.now(),DAY=86400000;
    const creators=[
      {id:'cr_a',ig_handle:'saritasangrez',name:'Sarita Sangrez',city:'Lahore',status:'active',tier:'A',address:'House 3, Gulberg III',phone:'0300 7654321'},
      {id:'cr_b',ig_handle:'night_flarz',name:'Night Flarz',status:'active',tier:'B'}
    ];
    const reqs=[
      {id:'p1',creator_id:'cr_a',status:'pending',deliverable:'1 Reel + 3 story frames, tagged, link in bio for 48h',proposed_amount_pkr:45000,timeline:'Posts within 10 days of receipt',rationale:'Top engagement in the Lahore set; last organic post drove 38 coded orders.',requested_by_user_id:'u2',created_at:now-2*DAY,payment_status:'unpaid'},
      {id:'p2',creator_id:'cr_b',status:'approved',deliverable:'2 Reels',proposed_amount_pkr:120000,requested_by_user_id:'u2',created_at:now-9*DAY,decided_by_user_id:'u1',decided_at:now-8*DAY,dispatch_id:'dx',payment_status:'unpaid'},
      {id:'p3',creator_id:'cr_b',status:'rejected',deliverable:'Account takeover for a week',proposed_amount_pkr:350000,requested_by_user_id:'u2',created_at:now-20*DAY,decided_by_user_id:'u1',decided_at:now-19*DAY,rejection_reason:'Out of budget this quarter'}
    ];
    const dispatches=[{id:'dx',creator_id:'cr_b',type:'paid_pr',paid_pr_request_id:'p2',status:'confirmed',date_of_dispatch:'',products:[]}];
    const app=loadApp({files:['js/auth.js','js/marketing.js'],currentPage:'mkt-paid-pr',
      session:{uid:'u1',u:'ammar',name:'Ammar',role:'owner',email:'ammar@groovy.op',canApprovePaidPR:true},
      globals:{localStorage:LS,
        collection:(db,name)=>({name}),
        getDocs:async ref=>({docs:(ref.name==='creators'?creators:ref.name==='dispatches'?dispatches:ref.name==='paid_pr_requests'?reqs:[]).map(r=>({id:r.id,data:()=>r}))})}});
    return app.run('loadMarketingCreators()').then(()=>{
      const page=app.run('renderMarketingPaidPR()');
      app.run("_mktPrFilter.status='all'");
      const all=app.run('_mktPrListHTML()');
      app.run("window.mktOpenPaidPR('p1')");
      const pending=app.bodyHtml('mkt-modal-back');
      app.run("window.mktOpenPaidPR('p2')");
      const approved=app.bodyHtml('mkt-modal-back');
      return page+all+'<div class="card">'+pending+'</div><div class="card">'+approved+'</div>';
    });
  },

  // Reports and the sheet importer (Marketing M6/M7). Reports carry four
  // tables and three explanatory strips; the importer carries the long
  // preview lists, the duplicate radios and the Name-column checkboxes.
  'marketing — reports and importer':()=>{
    const LS={getItem:()=>null,setItem(){},removeItem(){}};
    const DAY=86400000,now=Date.now();
    const day=n=>{const d=new Date(now-n*DAY);const p=v=>String(v).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());};
    const creators=[
      {id:'cr_a',ig_handle:'saritasangrez',name:'Sarita Sangrez',status:'active'},
      {id:'cr_b',ig_handle:'night_flarz',name:'Night Flarz',status:'active'}
    ];
    const dispatches=[
      {id:'d1',creator_id:'cr_a',type:'organic',date_of_dispatch:day(40),status:'content_received',link_to_post:'https://x',performance_captured_at:1,performance_views:18400,performance_likes:1200,performance_comments:80,performance_saves:64,products:[{variant_id:'v1',product_title:'Effortless Tee',variant_title:'Rust / M',sku:'GP01-R-M'}]},
      {id:'d2',creator_id:'cr_b',type:'organic',date_of_dispatch:day(5),status:'shipped',products:[{variant_id:'v2',product_title:'Love Hurts Hoodie',variant_title:'Black / L'}]}
    ];
    const reqs=[
      {id:'p1',creator_id:'cr_a',status:'approved',proposed_amount_pkr:45000,decided_at:now-20*DAY,payment_status:'paid'},
      {id:'p2',creator_id:'cr_b',status:'approved',proposed_amount_pkr:120000,decided_at:now-50*DAY,payment_status:'unpaid'}
    ];
    const lines=[{sku:'GP01-R-M',quantity:3,order_created_at:new Date(now-45*DAY).toISOString()},{sku:'GP01-R-M',quantity:11,order_created_at:new Date(now-35*DAY).toISOString()}];
    const sheet={SheetNames:['Master List','Sep 2026'],Sheets:{
      'Master List':[['Tier','Name','IG Handle','Niche','City','Address','Phone #','Top Size','Bottom Size'],
        ['A','Sarita','saritasangrez','Fashion Creator','lahore','','','small','medium'],
        ['A','','a.very.long.handle.name_2026','Content Creator, Meme/Comedy','taxila','House 14, Street 9, Sector F-7/2, Islamabad Capital Territory','0300 1234567','large/xl','34/medium'],
        ['B','_kinzaa11','','','','','','',''],
        ['','One','shadysaidthat','','','','','',''],['','Two','shadysaidthat','','','','','',''],
        ['A','','','','','','','','']],
      'Sep 2026':[['Date of Dispatch','IG Handle','Collection Sent','Products sent','Status','Link to Post'],
        ['','st4rr.doll','Lowkey Heat','rust effortless, love hurts, ','',''],['','shadysaidthat','Live In Pants','','','']]
    }};
    const app=loadApp({files:['js/auth.js','js/marketing.js'],currentPage:'mkt-reports',
      session:{uid:'u1',u:'ammar',name:'Ammar',role:'owner',email:'ammar@groovy.op',canApprovePaidPR:true},
      globals:{localStorage:LS,XLSX:{utils:{sheet_to_json:sh=>sh}},
        collection:(db,name)=>({name}),
        getDoc:async()=>({exists:()=>false}),
        getDocs:async ref=>({docs:(ref.name==='creators'?creators:ref.name==='dispatches'?dispatches:ref.name==='paid_pr_requests'?reqs:ref.name==='shopify_line_items'?lines:[]).map(r=>({id:r.id||'x',data:()=>r}))})}});
    return app.run('loadMarketingCreators()').then(()=>app.run('Promise.all([_mktLoadLineItems(),_mktLoadCatalog()])')).then(()=>{
      const reports=app.run('renderMarketingReports()');
      app.run('mktImportFromWorkbook('+JSON.stringify(sheet)+',"Final_Content_Tracker_2026.xlsx")');
      const imp=app.run('renderMarketingImport()');
      return reports+imp;
    });
  },

  'marketing — dispatch log':()=>{
    const LS={getItem:()=>null,setItem(){},removeItem(){}};
    const DAY=86400000,now=Date.now();
    const day=n=>{const d=new Date(now-n*DAY);const p=v=>String(v).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());};
    const creators=[
      {id:'cr_a',ig_handle:'st4rr.doll',name:'Starr Doll',city:'Lahore',address:'House 12, Street 4, DHA Phase 5',phone:'0300 1234567',top_size:'M',bottom_size:'30',status:'active',tier:'B'},
      {id:'cr_b',ig_handle:'shoaibkhn.t',name:'Shoaib Khan',status:'active',tier:'A'},
      {id:'cr_c',ig_handle:'shadysaidthat',name:'',status:'active'}
    ];
    const P=(t,v)=>({product_id:'1',variant_id:t+v,product_title:t,variant_title:v});
    const dispatches=[
      {id:'d1',creator_id:'cr_a',type:'organic',date_of_dispatch:day(1),collection_sent:'Lowkey Heat',status:'confirmed',products:[P('Effortless Tee','Rust / M'),P('Love Hurts Hoodie','Black / L'),P('Tinted Denim','Blue / 30')]},
      {id:'d2',creator_id:'cr_b',type:'organic',date_of_dispatch:day(3),collection_sent:'Lowkey Heat',status:'in_transit',products:[P('Essential 2.0','Black / M')]},
      {id:'d3',creator_id:'cr_c',type:'organic',date_of_dispatch:day(12),collection_sent:'Live In Pants',status:'shipped',shipped_at:now-10*DAY,products:[P('Live In Pants','Grey / 32')]},
      {id:'d4',creator_id:'cr_a',type:'organic',date_of_dispatch:day(20),collection_sent:'Lowkey Heat',status:'content_received',shipped_at:now-18*DAY,content_received_at:now-15*DAY,link_to_post:'https://www.instagram.com/p/abc/',products:[P('Script Tee','Blue / M')],performance_captured_at:now-8*DAY,performance_views:12500,performance_likes:900,performance_comments:40,performance_saves:31,performance_story_replies:5},
      {id:'d5',creator_id:'cr_b',type:'organic',date_of_dispatch:'',collection_sent:'',status:'confirmed',products:[],products_note:'rust effortless, love hurts'}
    ];
    const app=loadApp({files:['js/auth.js','js/marketing.js'],currentPage:'mkt-dispatches',
      session:{uid:'u1',u:'ammar',name:'Ammar',role:'owner',email:'ammar@groovy.op'},
      globals:{localStorage:LS,
        collection:(db,name)=>({name}),
        getDocs:async ref=>({docs:(ref.name==='creators'?creators:ref.name==='dispatches'?dispatches:[
          {id:'v1',product_title:'Effortless Tee',color:'Rust',size:'M',sku:'GP01-R-M',status:'active'},
          {id:'v2',product_title:'Effortless Tee',color:'Blue',size:'M',sku:'GP01-B-M',status:'draft'}
        ]).map(r=>({id:r.id,data:()=>r}))}),
        getDoc:async()=>({exists:()=>true,data:()=>({last_success_at:{seconds:Math.floor((now-3*3600000)/1000)}})})}});
    return app.run('loadMarketingCreators()').then(()=>app.run('_mktLoadCatalog()')).then(()=>{
      const page=app.run('renderMarketingDispatches()');
      app.run("window.mktOpenDispatch('d1')");
      const form=app.bodyHtml('mkt-modal-back');
      app.run("window.mktOpenDispatch('')");
      const blank=app.bodyHtml('mkt-modal-back');
      app.run("window.mktOpenPerformance('d3')");
      const perf=app.bodyHtml('mkt-modal-back');
      return page+'<div class="card">'+form+'</div><div class="card">'+blank+'</div><div class="card">'+perf+'</div>';
    });
  },
  // The Inventory Intel SKU table, reported unreadable in dark mode and
  // measured at 1.1:1 before the fix. `.cut-table th` painted a white-alpha
  // ink on `background:var(--dark)` — and --dark INVERTS, so in dark mode
  // that is near-white text on a near-white bar. Every .cut-table in the app
  // had it; this is the page it was reported on, and the one that puts the
  // most numbers on screen at once.
  //
  // Verified both ways: restoring `color:rgba(255,255,255,.6)` on
  // `.cut-table th` fails this fragment in dark and names every header cell.
  // The tinted cells below it cover the other half of the same bug — a
  // literal ink (#111, #dc2626) or a literal light chip on a row background
  // that follows the theme.
  'inventory intel — SKU table':()=>{
    const app=loadApp({files:['js/shopify.js']});
    const rows=[
      {sku:'LIP-CG-XS',title:'Live in Pants',color:'Cool Grey',productType:'Live In Pants',
       size:'XS',onHand:58,s7:62,s30:242,daysLeft:0,dailyRate:8.8,sellThrough:0.81,
       reorderPoint:120,suggestedQty:200,season:'winter',garmentType:'bottom'},
      {sku:'LIP-CG-S',title:'Live in Pants',color:'Cool Grey',productType:'Live In Pants',
       size:'S',onHand:0,s7:20,s30:90,daysLeft:0,dailyRate:3,sellThrough:1,
       reorderPoint:60,suggestedQty:90,season:'winter',garmentType:'bottom'},
      {sku:'LIP-CG-M',title:'Live in Pants',color:'Cool Grey',productType:'Live In Pants',
       size:'M',onHand:9,s7:14,s30:60,daysLeft:5,dailyRate:2,sellThrough:0.6,
       reorderPoint:40,suggestedQty:70,season:'winter',garmentType:'bottom'},
      {sku:'CT-MR-M',title:'CORE Tees',color:'Maroon',productType:'Basic Tee',
       size:'M',onHand:367,s7:31,s30:98,daysLeft:44,dailyRate:3.3,sellThrough:0.2,
       reorderPoint:80,suggestedQty:0,season:'summer',garmentType:'top'},
      // A variant Shopify has not reported inventory for. onHand is undefined,
      // so BOTH `every(onHand>0)` and `some(onHand<=0)` are false and the
      // group total takes the third branch — the one that used to be a
      // literal near-black on a row background that follows the theme
      // (measured 1.02:1). It is the only way to reach that branch, which is
      // why a table of ordinary rows does not cover it.
      {sku:'TC-DI-OS',title:'Classic Denim',color:'Iced',productType:'Trucker Cap',
       size:'OS',s7:25,s30:89,daysLeft:5,dailyRate:1.2,season:'all-season'}
    ];
    // Expand the first group so the per-variant child rows are measured too —
    // those carry the sold-out ink and the striped --surface-2 background.
    app.run("_siSkuExpanded.add('Live in Pants|||Cool Grey')");
    const html=app.run('_siSkuTableSection('+JSON.stringify(rows)+')');
    return Promise.resolve('<div class="card">'+html+'</div>');
  },
  // Inventory Intel ▸ Article Explorer: one article's page, and Compare with the
  // maximum five series. The chart's text is HTML; its lines are tokens
  // (--si-s0..4) that must read on --surface in both themes. Data is built
  // relative to today so the weekly axis always has a shape.
  // Inventory Intel ▸ Needs Attention (Oct 2026): the red list with a stale-snapshot banner, the returns line, all three bands (watch opened),
  // the tab bar with its red pill, and the two Overview tiles. Red ink on the soft red panel, white on the count accent, in both themes.
  'inventory intel — Needs Attention list':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    _naSeed(app,{snapAt:new Date(Date.now()-40*3600000).toISOString()});
    app.run('_siSection="attention";_siNaSel="";_siNaFilter="all";_siNaWatchOpen=true;_siNaShow={critical:false,act:false,watch:false}');
    return Promise.resolve('<div id="si-content">'+app.run('_siTabBar()')+app.run('_siOverviewAttnTiles()')+app.run('_siNaSectionHtml()')+'</div>');
  },
  'inventory intel — Needs Attention list expanded':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    _naSeed(app);
    app.run('_siSection="attention";_siNaSel="";_siNaFilter="all";_siNaWatchOpen=true;_siNaShow={critical:true,act:true,watch:true}');
    return Promise.resolve('<div id="si-content">'+app.run('_siNaSectionHtml()')+'</div>');
  },
  'inventory intel — Needs Attention situation view':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    _naSeed(app);
    app.run('_siSection="attention";_siNaFilter="all"');
    const pick=t=>app.run('(()=>{const i=_siNaState().issues.find(x=>x.type==="'+t+'");return i?i.code:"";})()');
    const out=['runout','sizehole','overstock'].map(t=>{const c=pick(t);if(!c)return'';app.run('_siNaSel='+JSON.stringify(c));return'<div class="si-na-frag">'+app.run('_siNaSectionHtml()')+'</div>';}).join('');
    return Promise.resolve('<div id="si-content">'+out+'</div>');
  },
  // Reason chips (with the returns-waiting chip), the isolated band and its flash, a reason's list, and the clickable Overview tiles.
  // Already on order (Oct 2026): the open-PO chip on rows (single PO, several POs, a long PO id), "moved down: PO covers it", the situation
  // view of a covered and a partial reorder, the Overview reorder row and the Explorer verdict, and the unavailable note. Chip ink is
  // --text on --surface with a --cat-notes edge, so both themes must read it at every width.
  'inventory intel — on order chip, rows, situation and unavailable note':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    _naSeed(app);
    app.run('_siSection="attention";_siNaSel="";_siNaFilter="all";_siNaWatchOpen=true;_siNaShow={critical:true,act:true,watch:true}');
    const codes=JSON.parse(app.run('J=JSON.stringify(_siNaState().issues.filter(i=>i.n.qty).slice(0,3).map(i=>i.code))'));
    const today=app.run('_siPktDate(0)'),d=n=>app.run('_siAxDayStr(_siAxDayNum("'+today+'")-'+n+')');
    const m={};
    if(codes[0])m[codes[0]]=[{id:'PO-176 with a long reference number',code:codes[0],qty:5000,day:d(5)}];
    if(codes[1])m[codes[1]]=[{id:'PO-170',code:codes[1],qty:12,day:d(12)},{id:'PO-171',code:codes[1],qty:12,day:d(3)}];
    app.run('_siPoByCode=new Map(Object.entries('+JSON.stringify(m)+'));_siPoState="ok";_siPoVer++;_siPoMemo=null');
    const list=app.run('_siNaListHtml()');
    const view=codes.slice(0,2).map(c=>{app.run('_siNaSel='+JSON.stringify(c));return'<div class="si-na-frag">'+app.run('_siNaSectionHtml()')+'</div>';}).join('');
    app.run('_siNaSel="";_siPoState="error"');
    const note=app.run('_siPoNote()');
    app.run('_siPoState="ok"');
    return Promise.resolve('<div id="si-content"><div class="si-na-frag">'+list+'</div>'+view+'<div class="si-na-frag">'+note+'</div></div>');
  },
  'inventory intel — Needs Attention reason chips and isolated band':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    _naSeed(app);
    app.run('_siSection="attention";_siNaSel="";_siNaWatchOpen=false;_siNaShow={critical:false,act:false,watch:false}');
    const one=(f,b,flash)=>{app.run('_siNaFilter='+JSON.stringify(f)+';_siNaBand='+JSON.stringify(b)+';_siNaFlash='+JSON.stringify(flash||''));return'<div class="si-na-frag">'+app.run('_siNaListHtml()')+'</div>';};
    return Promise.resolve('<div id="si-content">'+one('all','')+one('all','critical','critical')+one('urgent','')+one('returns','')+one('saleloss','')+'</div>');
  },
  'inventory intel — Needs Attention new situation views':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    _naSeed(app);
    app.run('_siSection="attention";_siNaFilter="all"');
    const code=app.run('_siNaState().issues[0].code');
    const mk=(type,band,extra)=>app.run('(()=>{const a=_siAxIndex().map.get('+JSON.stringify(code)+');const r=_siNaRow(a);const x=_siNaMk(r,_siNaCtx(),"'+type+'","'+band+'",{at:240000,atKind:"x"});'+extra+';return _siNaDetailHtml(x,{order:[{code:x.code}]});})()');
    const out=[
      mk('returns','act','x.n.ret={ref:50,gross:180,rate:50/180,median:0.02,days:90,z:9,eligible:40}'),
      mk('saleloss','act','x.n.sales={lo:19,hi:38,mid:28,days:10,pace:2.85,price:1000,ongoing:true,notEstimated:1,windowDays:90}'),
      mk('winner','watch','')
    ].map(h=>'<div class="si-na-frag">'+h+'</div>').join('');
    return Promise.resolve('<div id="si-content">'+out+'</div>');
  },
  'inventory intel — Article Explorer overview situation view':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    _axSeed(app);
    app.run('_siAxModeSel="overview";_siAxOvTile="reorder";_siAxOvAll=false;_siAxOvCat="";_siAxQuery="";_siAxOvSit=""');
    const code=app.run('(()=>{const r=_siAxOvRows().filter(r=>_siAxOvIn(r,"reorder"))[0];return r?r.a.code:"";})()');
    let sit='';
    if(code){app.run('_siAxOvSit='+JSON.stringify(code));sit=app.run('_siAxOverviewBody()');}
    return Promise.resolve('<div id="si-content">'+sit+'</div>');
  },
  // Inventory Intel ▸ Ignore (shared list): the tab bar with the Ignored count, a Needs Attention list whose rows each carry an Ignore button,
  // the Ignored tab (a long hostile-ish name, a dated ignore and a "never"), an ignored article's search row with its chip, the article page
  // header with Restore, and the "Remind me in…" dialog (rendered flat, not fixed, so the probe can hit-test it).
  'inventory intel — Ignore: tab, rows, Ignored tab, chip and dialog':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    _naSeed(app);
    app.run('_siMetaState="ok";_siMeta=new Map([["GNA02",_siMetaClean("GNA02",{ignoredUntil:"2099-01-31",ignoredAt:1790000000000,ignoredBy:"ammar"})],["GNA04",_siMetaClean("GNA04",{ignoreForever:true,ignoredAt:1790000000000,ignoredBy:"afnan"})]]);_siIgVer++;_siSection="attention";_siNaSel="";_siNaFilter="all";_siNaWatchOpen=true;_siNaShow={critical:true,act:true,watch:true}');
    const tabs=app.run('_siTabBar()'),na=app.run('_siNaSectionHtml()');
    app.run('_siSection="ignored"');const tab=app.run('_siIgnoredSectionHtml()');
    app.run('_siAxModeSel="search";_siAxQuery="GNA0";_siAxSel=""');const hits=app.run('_siAxResultsHtml()');
    app.run('_siAxSel="GNA02"');const page=app.run('_siAxSearchBody()');
    const dlg=app.run('_siIgDlgHtml("GNA02","Denim Jort With A Very Long Name Indeed Because Titles Wrap Onto Several Lines")');
    return Promise.resolve('<div id="si-content">'+tabs+'<div class="si-frag">'+na+'</div><div class="si-frag">'+tab+'</div><div class="si-frag">'+hits+'</div><div class="si-frag">'+page+'</div><div class="si-frag" style="position:relative;height:420px"><div class="si-ig-ov" style="position:absolute">'+dlg+'</div></div></div>');
  },
  // Inventory Intel ▸ season and type set ON the article: the single-article header and the Needs Attention situation header, with a saved value
  // and "saved by", with a suggestion only, and with the saved list unreadable (buttons disabled + Retry). Every control must be reachable.
  'inventory intel — season and type on the article headers':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    _naSeed(app);
    app.run('_siMetaState="ok";_siMeta=new Map([["GNA02",_siMetaClean("GNA02",{type:"bottom",season:"summer",updatedBy:"afnan",updatedAt:'+Date.now()+'})]]);_siIgVer++;_siSection="articles";_siSub="search";_siAxModeSel="search";_siAxQuery=""');
    const art=c=>{app.run('_siAxSel='+JSON.stringify(c));return'<div class="si-frag">'+app.run('_siAxSearchBody()')+'</div>';};
    const sit=c=>'<div class="si-na-frag">'+app.run('(()=>{const a=_siAxIndex().map.get('+JSON.stringify(c)+');const r=_siNaRow(a);const x=_siNaMk(r,_siNaCtx(),"winner","watch",{at:240000,atKind:"x"});return _siNaDetailHtml(x,{order:[{code:x.code}]});})()')+'</div>';
    const saved=art('GNA02')+sit('GNA02');
    const sugg=art('GNA01')+sit('GNA01');
    app.run('_siMetaState="error"');
    const bad=art('GNA03')+sit('GNA03');
    app.run('_siMetaState="ok"');
    return Promise.resolve('<div id="si-content">'+saved+sugg+bad+'</div>');
  },
  // Inventory Intel ▸ Type & season (sub-phase 2): the ice-cube progress bar (partial, and unreadable), the fill queue rows with
  // pressed options and suggestion buttons (a long name wraps), the filter chips. Rows are read flat; every control must be reachable.
  'inventory intel — Type & season: bar, queue and suggestions':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    _naSeed(app);
    app.run('_siMetaState="ok";_siMeta=new Map([["GNA01",_siMetaClean("GNA01",{type:"top",season:"summer"})],["GNA03",_siMetaClean("GNA03",{type:"top"})],["GNA04",_siMetaClean("GNA04",{type:"bottom",season:"winter"})],["GNH001",_siMetaClean("GNH001",{season:"all"})]]);_siIgVer++;_siSection="articles";_siSub="typeseason";_siTsFilter="all";_siTsLimit=20;_siTsPrev=-1');
    const part=app.run('_siTsSectionHtml()');
    app.run('_siTsFilter="season";_siTsPrev=0');const f2=app.run('_siTsBodyHtml()');
    app.run('_siMetaState="error"');const bad=app.run('_siTsSectionHtml()');
    app.run('_siMetaState="ok";_siMeta=new Map();_siTsFilter="all";_siIgVer++;_siProducts.forEach(p=>{p.published_at=""});_siAxCache=null');
    const none=app.run('_siTsBodyHtml()');
    return Promise.resolve('<div id="si-content">'+app.run('_siTabBar()')+'<div class="si-frag">'+part+'</div><div class="si-frag">'+f2+'</div><div class="si-frag">'+bad+'</div><div class="si-frag">'+none+'</div></div>');
  },
  // Inventory Intel ▸ full-view takeover (Oct 2026): the fixed bar (Exit) and the left rail (desktop column / phone dock) over a real section.
  // The fragment applies the same classes js/shopify.js sets (body/html .si-fullscreen, #main-content.si-takeover) and leaves the two chrome
  // nodes INSIDE #main-content (the probe only walks that subtree; they are position:fixed, so they lay out exactly as <body> children do), so Exit, every rail item and the toggle must be reachable,
  // the pill must read on its chip, and nothing may sit over the content's first row. Collapsed variant: desktop only (phone ignores it).
  // Production Ops shell (12 Oct 2026): the fixed bar (Exit, title, View only chip, menu toggle), the left rail / phone dock with its monogram
  // items, the failure banner (a permission refusal and a long error text) and the Overview lines. Every control must be reachable, the chips
  // and rail ink must read on their grounds, nothing may sit over the content's first row. The probe walks #main-content only, so the chrome
  // is placed inside it and laid out as the fixed elements it is; the last variant moves it to <body> as the app does.
  'production ops — shell: rail, top bar, banner and Overview':()=>_phFragment({fail:true}),
  'production ops — shell in Urdu-first (Kashif: Overview, two-line bar and dock, language box, review notice)':()=>_phFragment({floor:true,tab:'overview',ur:true}),
  'production ops — shell in Urdu-first with failed reads (an owner who switched the language on)':()=>_phFragment({fail:true,ur:true}),
  'production ops — shell in Urdu-first, content clear of the taller bar and dock':()=>_phFragment({floor:true,inBody:true,tab:'overview',ur:true}),
  // WP10: on a 390px phone the top-bar title must not be crushed (it was 24px wide with the role chip beside it); the chip leaves the bar under 481px.
  'production ops — phone top bar keeps a readable title (Kashif, Urdu-first, 390px)':()=>_phFragment({floor:true,inBody:true,tab:'cutting',ur:true,widths:[390],heights:[844],titleMin:true}),
  'production ops — phone top bar keeps a readable title (Kashif, English, 390px)':()=>_phFragment({floor:true,inBody:true,tab:'overview',widths:[390],heights:[844],titleMin:true}),
  'production ops — shell collapsed':()=>_phFragment({fail:true,min:true}),
  'production ops — shell for the cutting floor (view only)':()=>_phFragment({floor:true,tab:'cutting'}),
  'production ops — shell content clear of the bar and rail':()=>_phFragment({fail:true,inBody:true,tab:'masters'}),
  // Production Ops ▸ PO Queue (12 Oct 2026): see _phqFragment.
  'production ops — marks and comments (manager: badges, summary, panel open)':()=>_phMarksFragment({}),
  'po entry — in progress on a PC: rolls, sizes, a mismatch, outside the gate':()=>_poEntryFragment({entry:{master:'Alam',sizes:{S:'20',M:'20'},rolls:[{rollCode:'A1',invKey:'jersey__220gsm__black',weight:20,useWeight:20,unit:'kg'},{rollCode:'A2',invKey:'jersey__220gsm__black',weight:30,useWeight:25.5,unit:'kg'}]},type:{'poe-split-S':'10-9'},widths:[1900,1280],need:[/poe-cutq/,/poe-guide/,/poe-pill-bad/,/poe-gate-bad/]}),
  'po entry — complete but outside the gate: the ask-a-manager button':()=>_poEntryFragment({entry:{master:'Alam',sizes:{S:'20',M:'20'},split:{S:[20],M:[20]},rolls:[{rollCode:'A1',invKey:'jersey__220gsm__black',weight:20,useWeight:20,unit:'kg'}]},widths:[1900,1280],need:[/poe-gate-bad/,/Ask a manager to approve this cut/,/poe-done/]}),
  'po entry — ready: summary open, and the second confirm':()=>_poEntryFragment({entry:require('./po-entry-ui-kit').GOOD,summary:2,widths:[1900,1280],need:[/Summary: check before going live/,/cannot be undone/,/poe-done/,/poe-gate-ok/]}),
  'po entry — overdue and on hold (a manager\'s hold, read in words)':()=>_poEntryFragment({entry:require('./po-entry-ui-kit').GOOD,overdue:true,marks:{marks:{hold:{reason:'Waiting for the rib to arrive'}}},widths:[1900,1280],need:[/poe-chip-over/,/poe-chip-hold/,/A manager has put this PO on hold/]}),
  'po entry — live: read-only for everyone':()=>_poEntryFragment({entry:require('./po-entry-ui-kit').GOOD,live:true,need:[/poe-chip-live/,/This PO is live/,/25-25/]}),
  'po entry — a phone: read-only, not hidden':()=>_poEntryFragment({phone:true,entry:require('./po-entry-ui-kit').GOOD,widths:[420],need:[/On a phone this PO is read-only/,/poe-guide/,/GROOVY/]}),
  'production ops — marks and comments (the cutting floor, read-only)':()=>_phMarksFragment({floor:true}),
  'production ops — hosted PO Registry (the cutting floor)':()=>_phclFragment({tab:'registry'}),
  'production ops — hosted Pattern updates (the cutting floor)':()=>_phclFragment({tab:'patterns'}),
  'production ops — hosted Fabric Inventory (the cutting floor)':()=>_phclFragment({tab:'fabric'}),
  'production ops — afloat: the board (manager: Cutting, Finishing, Ready with within / over / short, Closed open)':()=>_phafFragment({ids:['PO-101','PO-103','PO-104','PO-106','PO-107','PO-108'],closedOpen:true,heights:[2200]}),
  'production ops — afloat for QC receiving (Faizan: In the line, the hostile name, a reopened PO)':()=>_phafFragment({user:'faizan',ids:['PO-102','PO-113','PO-116','PO-117'],heights:[1700]}),
  'production ops — afloat: detail of a short PO (manager, the long name, disabled close-short)':()=>_phafFragment({ids:['PO-107'],open:'PO-107',heights:[1700]}),
  'production ops — afloat: detail with a void lot, legacy receipts and the drift band':()=>_phafFragment({ids:['PO-115','PO-114'],open:'PO-115',heights:[1900]}),
  'production ops — afloat: failed reads (pos)':()=>_phafFragment({fail:['pos']}),
  'production ops — afloat: failed reads (lots and recon)':()=>_phafFragment({ids:['PO-101','PO-103','PO-104'],fail:['po_qc_lots','po_qc_recon'],heights:[1700]}),
  'production ops — afloat: images (photo, Shopify photo, no photo, a broken photo swapped to the tile)':()=>_phafFragment({ids:['PO-101','PO-103','PO-104','PO-105'],broken:true,heights:[1700]}),
  'production ops — afloat QC6: the receive sheet (Faizan, a size over its allowance, the red hint and the inline refusal)':()=>_phafFragment({user:'faizan',ids:['PO-103'],open:'PO-103',sheet:{vals:{S:1,M:5,XL:5}},longBy:'Faizan Ahmed Khan Siddiqui (QC Ops, Warehouse Receiving Desk)',heights:[1700]}),
  'production ops — afloat QC6: Review and save (the per-size numbers once more)':()=>_phafFragment({user:'faizan',ids:['PO-103'],open:'PO-103',sheet:{vals:{XL:20},review:true},heights:[1700]}),
  'production ops — afloat QC6: the Close PO confirm (exact, Faizan)':()=>_phafFragment({user:'faizan',ids:['PO-105'],open:'PO-105',dlg:'close',heights:[1700]}),
  'production ops — afloat QC6: the lots list with long 12-hour stamps and a long name, Void and the no-edit line':()=>_phafFragment({user:'mustafa',ids:['PO-103','PO-115'],open:'PO-103',longBy:'Faizan Ahmed Khan Siddiqui (QC Ops, Warehouse Receiving Desk)',heights:[1700]}),
  'production ops — afloat QC6: the Void confirm (a manager, reason box)':()=>_phafFragment({user:'mustafa',ids:['PO-103'],open:'PO-103',dlg:'void',heights:[1700]}),
  // QC7: the manager overrides (two-step dialogs) and the read-only overrides list
  'production ops — afloat QC7: Close with a shortfall (a manager, step 1: the per-size words, cause and reason)':()=>_phafFragment({ids:['PO-107'],open:'PO-107',dlg:'short',dlgH:900,fill:{cause:'lost_in_line',reason:LONG_QC7},heights:[2200]}),
  'production ops — afloat QC7: Close with a shortfall, step 2 (the final confirm, the long reason read back)':()=>_phafFragment({ids:['PO-107'],open:'PO-107',dlg:'short',dlgH:900,fill:{cause:'damaged_before_qc',reason:LONG_QC7},step2:true,heights:[2200]}),
  'production ops — afloat QC7: Replace the cut snapshot (an owner; the before / after table and the verdict effect)':()=>_phafFragment({ids:['PO-114'],open:'PO-114',dlg:'relock',dlgH:1100,fill:{cause:'cutting_miscount',reason:'M recounted at the cutting table'},heights:[2600]}),
  'production ops — afloat QC7: Reopen (an owner; what it writes, the PO document untouched)':()=>_phafFragment({ids:['PO-108'],closedOpen:true,open:'PO-108',dlg:'reopen',dlgH:900,fill:{reason:'one carton found in the store'},heights:[2400]}),
  'production ops — afloat QC7: Adopt old receipts (a manager; the units, the permanence)':()=>_phafFragment({user:'mustafa',ids:['PO-115'],open:'PO-115',dlg:'adopt',dlgH:1000,fill:{reason:'received before QC Ops existed'},
    mutate:all=>{all['pos/PO-115'].packingReceipts=[{id:'RCV-1-L',size:'L',qty:5,by:'Faizan'},{id:'RCV-2-L',size:'L',qty:7,by:'Faizan'}];},heights:[2600]}),
  'production ops — afloat QC7: the overrides list (Faizan, read-only: close short, relock, reopen; long reasons, a long name)':()=>_phafFragment({user:'faizan',ids:['PO-108'],closedOpen:true,open:'PO-108',
    mutate:(all)=>{const r=all['po_qc_recon/PO-108'],at=r.closedAt;r.overrides=[
      {kind:'relock',at:at-7200000,by:'afnan',byName:'Afnan',reason:'Cause: Cutting miscount. M recounted at the cutting table',before:{S:20,M:40,L:40,XL:20},after:{S:20,M:38,L:40,XL:20}},
      {kind:'close_short',at:at,by:'mustafa',byName:'Mustafa Ahmed Khan Siddiqui (Production Manager, Main Floor)',reason:LONG_QC7,cause:'damaged_before_qc'}];},heights:[1900]}),
  'production ops — afloat: detail picture and the lightbox open':()=>_phafFragment({ids:['PO-101'],open:'PO-101',lightbox:true,heights:[1700]}),
  'production ops — po queue':()=>_phqFragment({}),
  'production ops — po queue for the cutting floor (read-only board)':()=>_phqFragment({floor:true}),
  'production ops — po queue plan dialog':()=>_phqFragment({dialog:true}),
  'production ops — po queue a locked (overridden) plan for a manager who is not an owner':()=>_phqFragment({locked:true}),
  'production ops — po queue failed reads':()=>_phqFragment({failPlans:true}).then(a=>_phqFragment({failPos:true}).then(b=>({html:a.html+b.html}))),
  // Production Ops PO Drafts (12 Oct 2026): the list and an editable, incomplete form on a PC (long hostile-ish article name, the live completeness panel,
  // the print-ready summary, the disabled Issue control, search results), then the same module off a PC (the soft banner, a read-only form) and a ready draft.
  'production ops — calendar':()=>_phCalFragment({}),
  'production ops — calendar week':()=>_phCalFragment({week:true}),
  'production ops — calendar a day with six chips':()=>_phCalFragment({six:true}),
  'production ops — calendar phone week list':()=>_phCalFragment({phone:true,six:true,widths:[420]}),
  'production ops — calendar Move menu':()=>_phCalFragment({dialog:true,widths:[1280,420]}),
  'production ops — calendar jobs unreadable':()=>_phCalFragment({fail:true}),
  "production ops — todays cutting (manager: scan, mismatch, preview, overdue)":()=>_phkFragment({}),
  "production ops — todays cutting (count only)":()=>_phkFragment({tally:true}),
  "production ops — todays cutting (the cutting floor, view only)":()=>_phkFragment({floor:true}),
  "production ops — todays cutting (refused reads)":()=>_phkFragment({fail:true}),
  "production ops — po detail instruction card":()=>_phDetailCardFragment({}),
  "production ops — po detail instruction card (none saved)":()=>_phDetailCardFragment({none:true}),
  "production ops — po detail instruction card (malformed)":()=>_phDetailCardFragment({bad:true}),
  "production ops — po detail QC reconciliation card":()=>_phPoQcCardFragment({}),
  "production ops — po detail QC reconciliation card (failed read)":()=>_phPoQcCardFragment({fail:true}),
  'production ops — monitor':()=>_phmFragment({tab:'monitor'}),
  'production ops — monitor: unavailable and no-data states':()=>_phmFragment({tab:'monitor',jobsFail:true,range:'today'}),
  'production ops — overview: the "older POs are not monitored" line':()=>_phmFragment({tab:'overview',legacy:true,needLegacyLine:true}),
  'production ops — overview: restock card':()=>_phmFragment({tab:'overview',restock:JSON.stringify({day:'2026-10-13',n:9,critical:3,rows:[{code:'GST073',label:'Effortless Tee With A Very Long Article Name That Has To Wrap — Deep Blue Colourway',lo:528,hi:888,band:'critical'},{code:'GD007',label:'Denim',lo:24,hi:60,band:'act'},{code:'GHZ012',label:'Hoodie',lo:12,hi:36,band:'act'}]})}),
  'production ops — data entry list: Kashif\'s Overview':()=>_phEntryFragment({view:'overview'}),
  'production ops — data entry list: Kashif\'s Overview on a phone (buttons disabled, note shown)':()=>_phEntryFragment({view:'overview',phone:true}),
  'production ops — data entry list: Today\'s Cutting':()=>_phEntryFragment({view:'cutting'}),
  'production ops — data entry list: manager Overview (compact line)':()=>_phEntryFragment({view:'overview',manager:true}),
  'production ops — data entry list: PO Queue lane':()=>_phEntryFragment({view:'queue',manager:true}),
  'production ops — overview: restock card, unreadable':()=>_phmFragment({tab:'overview',restock:'{broken'}),
  'production ops — monitor: the list drawer':()=>_phmFragment({tab:'monitor',drawer:'stuck'}),
  'production ops — monitor: data health with the drill lists open':()=>_phmFragment({tab:'monitor',health:true}),
  'production ops — monitor: data health, the QC checks with closed-short and drift lists open':()=>_phmFragment({tab:'monitor',health:true,qc:true}),
  'production ops — overview':()=>_phmFragment({tab:'overview'}),
  'production ops — overview for the cutting floor (view only)':()=>_phmFragment({tab:'overview',floor:true}),
  'production ops — reports':()=>_phrFragment({open:true,long:true}),
  'production ops — reports, no data and unavailable':()=>_phrFragment({nocut:true,fail:true}),
  'production ops — reports, pos unavailable':()=>_phrFragment({posfail:true}),
  // Production Ops admin tabs (12 Oct 2026): Masters, Standards, Settings, each in the states that stress the layout - a long name, an
  // open inline edit, a retired row, a suggestion, a flash, a stale refusal, an empty/no-data/failed state, a disabled owner-only switch.
  'production ops — admin tabs — Masters':async()=>{
    const mast=(id,name,e)=>Object.assign({id:id,name:name,nameKey:name.toLowerCase(),kind:'inhouse',active:true,aliases:[],notes:'',createdAt:1,createdBy:'afnan',updatedAt:1,updatedBy:'afnan',retiredAt:null,retiredBy:null,retiredReason:''},e||{});
    const store={'cutting_masters/CM-001':mast('CM-001','Hassan'),'cutting_masters/CM-002':mast('CM-002','Muhammad Abdul Rehman Qureshi Al Hashmi'),
      'cutting_masters/CM-003':mast('CM-003','Alam',{active:false,retiredAt:1790000000000,retiredBy:'afnan',retiredReason:'left the company and the reason is long enough to wrap onto a second line on a phone'}),
      'ph_settings/counters':{cutting_masters:3,updatedAt:1,updatedBy:'afnan'}};
    const pos=[{fbKey:'PO-001',code:'GST073',cutAt:'2026-10-05T09:00:00+05:00',cutQty:{S:50,M:50}},{fbKey:'PO-002',code:'GST073',cutAt:'2026-10-08T10:00:00+05:00',cutQty:{M:30}},{fbKey:'PO-003',code:'GST073',cutAt:'2026-10-14T10:00:00+05:00',cutQty:{L:12}}];
    const passes=[{gpType:'fabric',poId:'PO-001',cutMaster:'Hassan',ts:1},{gpType:'fabric',poId:'PO-002',cutMaster:'Muhammad Abdul Rehman Qureshi Al Hashmi',ts:2},{gpType:'fabric',poId:'PO-003',cutMaster:'Unregistered Cutter With A Long Name',ts:3}];
    const g={allPOs:pos,allPasses:passes};
    const a=await _phAdminPanel({tab:'masters',store,globals:g,setup:"_phaM.month='2026-10';_phaM.edit={id:'CM-001',kind:'rename',text:'Hasan Khan'};_phaM.showRetired=true;_phaFlash={tab:'masters',kind:'ok',text:'Zaheer added (CM-004).'}"});
    const week=await _phAdminPanel({tab:'masters',store,globals:g,setup:"_phaM.mode='week';_phaM.week='2026-10-08';_phaM.master='hassan';_phaM.edit={id:'CM-002',kind:'retire',text:''};_phaFlash={tab:'masters',kind:'bad',text:'A reason is required to retire a master.'}"});
    const empty=await _phAdminPanel({tab:'masters',store:{},globals:{allPOs:[{fbKey:'PO-001',code:'GST073'}],allPasses:[]},setup:"_phaM.month='2026-10'"});
    const failed=await _phAdminPanel({tab:'masters',store:{},fail:['cutting_masters'],globals:{allPOs:pos,allPasses:passes},setup:"_phaM.month='2026-10'"});
    const kind=await _phAdminPanel({tab:'masters',store,globals:g,setup:"_phaM.month='2026-10';_phaM.edit={id:'CM-002',kind:'kind',text:'outsource'};_phaFlash={tab:'masters',kind:'ok',text:'Hassan is now Outsourced.'}"});
    return{html:'<button class="btn-sm" onclick="void 0">First control in the content</button>'+[a,week,empty,failed,kind].join('')};
  },
  'production ops — admin tabs — Standards':async()=>{
    const std=(code,e)=>Object.assign({code:code,unit:'kg',grossPerPiece:0.31,tolerancePct:null,sizes:null,sizeModel:'alpha',reason:'first cut',rev:2,createdAt:1,createdBy:'afnan',updatedAt:1,updatedBy:'afnan'},e||{});
    const store={'ph_standards/GST073':std('GST073'),'ph_standards/GD007':std('GD007',{sizeModel:'waist',sizes:{'30':0.62,'32':0.66},grossPerPiece:0.64,tolerancePct:4,rev:5}),'ph_standards/ZZ999':std('ZZ999',{rev:1}),
      'cutting_masters/CM-001':{id:'CM-001',name:'Hassan',nameKey:'hassan',active:true,aliases:[]}};
    const arts=[{code:'GST073',name:'Effortless Tee With A Rather Long Descriptive Name That Must Wrap Inside Its Row',brand:'groovy',active:true},{code:'GD007',name:'Straight Denim',brand:'groovy',active:true},{code:'GHW001',name:'Classic Cap',brand:'groovy'},{code:'GP123',name:'Graphic Tee',brand:'groovy',active:true}];
    const g={tacArticles:arts,patternsLoaded:true,_ptnLoadFailed:()=>false};
    const edit=await _phAdminPanel({tab:'standards',store,globals:g,user:'mustafa',setup:"_phaS.edit='GD007';_phaS.form=_phaStdBlank('GD007','Straight Denim',phStandardFor('GD007'));_phaS.form.reason='re-weighed on the table';_phaFlash={tab:'standards',kind:'bad',text:'The standard of GD007 was changed by someone else (revision 7, yours was 5). Reload it.',stale:true}"});
    const fresh=await _phAdminPanel({tab:'standards',store,globals:g,setup:"_phaS.edit='GP123';_phaS.form=_phaStdBlank('GP123','Graphic Tee',null);_phaS.form.model='alpha';_phaS.form.sizes={XS:'0.28',S:'0.30',XL:'0.36'};_phaFlash={tab:'standards',kind:'ok',text:'Saved the standard of GD007 (revision 6).'}"});
    const noreg=await _phAdminPanel({tab:'standards',store,globals:{tacArticles:[],patternsLoaded:true,_ptnLoadFailed:c=>c==='articles'},setup:"_phaS.q=''"});
    const nostd=await _phAdminPanel({tab:'standards',store:{},fail:['ph_standards'],globals:g});
    return{html:'<button class="btn-sm" onclick="void 0">First control in the content</button>'+[edit,fresh,noreg,nostd].join('')};
  },
  // Production Ops Instructions tab (WP3a, 14 Oct 2026): the editor with rows in every section (long Urdu text, a swatch with and without a hex, an
  // embroidery row, an import note), the saved list, a flash, and the failed-read state.
  'production ops — admin tabs — Instructions':async()=>{
    const row=(code,e)=>Object.assign({code:code,rev:3,placements:[{en:'Front centre',ur:'',side:'front',templateId:''}],pantones:[{system:'C',code:'485',name:'Red',hex:'#DA291C',use:'logo'}],embroidery:[],notes:{en:'',ur:''},reason:'x',createdAt:1,createdBy:'afnan',createdByName:'Afnan',updatedAt:1,updatedBy:'afnan'},e||{});
    const store={'ph_article_instructions/GP042':row('GP042'),'ph_article_instructions/GST073':row('GST073',{rev:1})};
    const edit=await _phAdminPanel({tab:'instructions',store,globals:{},setup:"_phiS.form=_phiFormFrom('GP042',phInstructionsFor('GP042'));_phiS.form.placements.push({en:'Left sleeve, 2 in above the hem, centred on the seam with a very long description that must wrap on a phone',ur:'بائیں آستین کے نیچے سے دو انچ اوپر درمیان میں',side:'left',templateId:''});_phiS.form.pantones.push({system:'TCX',code:'19-1664',name:'Fiery Red',hex:'',use:''});_phiS.form.embroidery.push({code:'E-12',candle:'C-44',shade:'S-9',position:'left chest',note:'soft backing'});_phiS.form.notesEn='Use the soft backing';_phiS.form.reason='re-checked against the sample';_phiS.importNote='Copied from the recipe. Review it, then save - the recipe is not changed and nothing syncs.';_phaFlash={tab:'instructions',kind:'ok',text:'Saved the instructions of GP042 (revision 3).'}"});
    const fresh=await _phAdminPanel({tab:'instructions',store,globals:{},user:'mustafa',setup:"_phiS.form=_phiFormFrom('GP123',null);_phaFlash={tab:'instructions',kind:'bad',text:'A reason is required for a new revision.'}"});
    const failed=await _phAdminPanel({tab:'instructions',store:{},fail:['ph_article_instructions'],globals:{}});
    return{html:'<button class="btn-sm" onclick="void 0">First control in the content</button>'+[edit,fresh,failed].join('')};
  },
  // Instructions tab article picker (14 Oct 2026): the open dropdown with a highlighted row, a very long name and a hostile name; the no-match note; the unavailable note.
  'production ops — admin tabs — Instructions article picker':async()=>{
    const cat="function getProductCatalog(){return [{code:'GST073',name:'Superman Full Sleeves Tee With A Very Long Article Name That Has To Wrap Properly On A Phone'},{code:'GST074',name:'Batman Tee'},{code:'GST075',name:'<img src=x onerror=1>'},{code:'GH001',name:'Black Hoodie'}];}var _productsLoaded=true;";
    const g={getProductCatalog:undefined};
    const open=await _phAdminPanel({tab:'instructions',store:{},globals:{},pre:cat,setup:cat+";_phiS.q='gst';_phiS.pickOpen=true;_phiS.hi=1;"});
    const none=await _phAdminPanel({tab:'instructions',store:{},globals:{},setup:cat+";_phiS.q='zzz';_phiS.pickOpen=true;"});
    const unavail=await _phAdminPanel({tab:'instructions',store:{},globals:{},setup:"var _productsLoaded=true;_phiS.q='gst';_phiS.pickOpen=true;"});
    return{html:'<button class="btn-sm" onclick="void 0">First control in the content</button>'+[open,none,unavail].join('')};
  },
  'production ops — admin tabs — Settings':async()=>{
    const saved={dailyCapacity:420,skipDays:['2026-10-20','2026-11-14','2026-12-25','2027-01-01','2027-03-23'],offWeekdays:[0],delayTargetDays:3,stuckDays:7,grossOverTolPct:3,grossUnderTolPct:5,cutGate:[70,130],pcOnlyHard:true,rev:4,updatedAt:1790000000000,updatedBy:'afnan'};
    const defaults=await _phAdminPanel({tab:'settings',store:{},user:'mustafa',globals:{},setup:"_phaFlash={tab:'settings',kind:'bad',text:'The stuck limit must be above the delay target.'}"});
    const owner=await _phAdminPanel({tab:'settings',store:{'ph_settings/main':saved},user:'afnan',globals:{},setup:"_phaFlash={tab:'settings',kind:'bad',text:'Settings were changed by someone else (revision 5). Reload them.',stale:true}"});
    const mus=await _phAdminPanel({tab:'settings',store:{'ph_settings/main':saved},user:'mustafa',globals:{}});
    const failed=await _phAdminPanel({tab:'settings',store:{},fail:['ph_settings/main'],globals:{}});
    return{html:'<button class="btn-sm" onclick="void 0">First control in the content</button>'+[defaults,owner,mus,failed].join('')};
  },
  'inventory intel — takeover and rail':()=>_tkFragment(false),
  'inventory intel — takeover and rail collapsed':()=>_tkFragment(true),
  // The same page with the chrome moved to <body> as _siTkMount does: the probe then hit-tests the CONTENT's controls against the fixed bar and
  // rail, so a scroller that started under the bar (top:0) reports its first row as covered.
  'inventory intel — takeover content clear of the bar and rail':()=>_tkFragment(false,true),
  'inventory intel — make next: this season, with an unread PO note':()=>_stkpFragment({hash:'#inventory/make/now',app:{po:'error'},need:[/stkp-tabs/,/stkp-care/,/id="stkp-nopo"/]}),
  'inventory intel — make next: small top-ups, the what-if careful count':()=>_stkpFragment({hash:'#inventory/make/small',run:'window.stkpNum("slow","40")',need:[/stkp-tabs/]}),
  'inventory intel — sell off: left at season end, how it is counted open':()=>_stkpFragment({hash:'#inventory/sell/end',run:'window.stkpOpenHow(true);window.stkpOpenMiss(true)',need:[/stkp-row/,/stkp-szs/,/<details class="stkp-how" id="stkp-how" open/]}),
  'inventory intel — sell off: a product with its table by size':()=>_stkpFragment({hash:'#inventory/sell/end/p/GH901',need:[/stkp-t"/,/stkp-prev/,/stkp-ignore/]}),
  // the live open POs: every state on the product page, then the list with the old POs open
  'inventory intel — make next: a product with POs in several states':()=>_stkpFragment({hash:'#inventory/make/small/p/GT901',run:_STKP_POS,need:[/stkp-live on/,/id="stkp-po-PO-3"/,/Late by/,/Too old, not counted/,/Old PO, not counted/]}),
  'inventory intel — make next: open POs live, the old POs open':()=>_stkpFragment({hash:'#inventory/make/now',run:_STKP_POS+';window.stkpOpenOld(true)',need:[/3 POs, taken off/,/id="stkp-old" open/,/Also 1 old PO, 150 pieces, not counted/,/1 old style, 1 raised 45 days ago/]}),
  'inventory intel — money: the costing table with costs typed, every row open':()=>_stkmFragment({type:1,run:'window.stkmGrid("open",4)',need:[/stkm-grid/,/class="c own/,/data-how="whole"/,/stkm-cover/]}),
  'inventory intel — money: margin, the chain and a what-if':()=>_stkmFragment({type:1,sub:'margin',run:'_stkm.wi.dp=10;_stkm.wi.del="300"',need:[/stkm-chain/,/Example, not saved/,/stkm-t-margin/]}),
  'inventory intel — money: return on money':()=>_stkmFragment({type:1,sub:'return',need:[/stkm-kpis/,/stkm-t-asleep/]}),
  'inventory intel — money: ads with a target ad cost':()=>_stkmFragment({type:1,sub:'ads',need:[/stkm-t-ads/,/keeps 25% as profit/]}),
  'inventory intel — money: loose ends':()=>_stkmFragment({sub:'ends',need:[/stkm-t-ends/]}),
  'inventory intel — money: the database rule is not published':()=>_stkmFragment({app:{store:{docs:{},mode:'refuse'}},need:[/id="stkm-norule"/]}),
  'inventory intel — make next: seasons are not in the library':()=>_stkpFragment({app:{lib:false},run:'window.stkpOpenMiss(true)',need:[/Seasons are not in the library yet/]}),
  'inventory intel — make next: the stock history could not be read':()=>_stkpFragment({app:{hist:'idle',fail:true},hash:'#inventory/make/now',need:[/stkp-retry-hist|Counting days/]}),
  'inventory intel — Needs Attention empty and failed states':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    app.run('_siProducts=[];_siLineItems=[];_siOrders=[];_siLoaded=true;_siHist=_siAxBuildHistory([]);_siHistState="ok";_siSnapshot={date:_siPktDate(0),snapshot_at:new Date().toISOString(),items:{}};_siAxCache=null;_siNaMemo=null;_siSyncMeta={orderSync:{last_status:"success",last_success_at:new Date().toISOString()},inventory:{}};_siSection="attention";_siNaSel=""');
    const empty=app.run('_siNaSectionHtml()');
    app.run('_siHistState="error";_siHistError="timed out after 90s";_siNaMemo=null;_siSyncMeta={orderSync:{last_status:"error",last_error:"HTTP 429 from Shopify"},inventory:{last_status:"error",last_error:"Inventory paging incomplete"}}');
    const failed=app.run('_siNaSectionHtml()');
    return Promise.resolve('<div id="si-content">'+empty+failed+'</div>');
  },
  // Stock history pending and failed (load-time stage 1): the quiet "Stock history: loading…" line over the two Overview tiles that show …, and the failed line with its Retry.
  'inventory intel — stock history pending and failed':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    app.run('_siProducts=[];_siLineItems=[];_siOrders=[];_siLoaded=true;_siHist=null;_siHistState="loading";_siSnapshot={date:_siPktDate(0),snapshot_at:new Date().toISOString(),items:{}};_siAxCache=null;_siNaMemo=null;_siSyncMeta={orderSync:{last_status:"success",last_success_at:new Date().toISOString()},inventory:{}}');
    const pending=app.run('_siOverviewAttnTiles()');
    app.run('_siHistState="error";_siHistError="snapshot read refused by the server (permission-denied)";_siHist=null;_siAxCache=null;_siNaMemo=null');
    const failed=app.run('_siHistStrip()');
    return Promise.resolve('<div id="si-content">'+pending+'<div style="height:16px"></div>'+failed+'</div>');
  },
  // Freshness strip (Oct 2026): normal, stale + failed run, refresh in progress, refresh failed, new data waiting. Tokens only; the Refresh
  // button must be reachable and every line readable in both themes. Details forced open so the per-source list is measured too.
  // Restock card (Oct 2026): the five rows with a long name, the stale line and the unavailable PO note, plus the other honest states.
  // Tokens only; every control reachable (hit-tested) and every line readable in both themes. Verified by painting the meta ink in --surface.
  'inventory intel — restock card':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    _naSeed(app);
    app.run('_siNaNowMs=Date.parse(_siPktDate(0)+"T12:00:00Z");_siSnapshot.snapshot_at=new Date(_siNaNowMs-40*3600000).toISOString();_siSyncMeta={};_siPoState="error"');
    const ok='<div id="rs-a">'+app.run('_siRestockCardHtml()')+'</div>';
    app.run('_siSnapshot.snapshot_at=new Date(_siNaNowMs-1*3600000).toISOString();_siPoState="ok";_siPoByCode=new Map();_siPoVer++;_siPoMemo=null');
    const clean='<div id="rs-b">'+app.run('_siRestockCardHtml()')+'</div>';
    app.run('_siRestockPickKeep=_siRestockPick;_siRestockPick=function(){return false}');
    const empty=app.run('_siRestockCardHtml()');
    app.run('_siRestockPick=_siRestockPickKeep;_siHistState="error"');
    const err=app.run('_siRestockCardHtml()');
    app.run('_siHistState="loading"');
    const load=app.run('_siRestockCardHtml()');
    app.run('_siHistState="ok";_siLinesScope="window"');
    const need=app.run('_siRestockCardHtml()');
    return Promise.resolve('<div id="si-content">'+ok+clean+empty+err+load+need+'</div>');
  },
  'inventory intel — freshness strip':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    app.run('_siLoaded=true;_siFr.detOpen=true;var N=Date.now();_siSnapshot={snapshot_at:new Date(N-2*3600000).toISOString(),items:{}};_siSyncMeta={};_siFr.seen={products:{catalog:N-3600000},orders:{orders:N-3600000,refresh:N-3600000},lines:{orders:N-3600000,refresh:N-3600000},snap:{inventory:N-2*3600000}};_siFr.readAt={closes:N-3600000}');
    const ok=app.run('_siFrHtml()');
    app.run('_siFr.seen.orders.orders=N-9*3600000;_siFr.seen.lines.orders=N-9*3600000;_siFr.docs={inventory:{last_status:"error",last_error:"Shopify 502"}}');
    const stale=app.run('_siFrHtml()');
    app.run('_siFr.busy=true;_siFr.stages=[{id:"meta",w:3},{id:"orders",w:10},{id:"lines",w:50}];_siFr.state={meta:"done",orders:"done",lines:"active"};_siFr.pct=20');
    const busy=app.run('_siFrHtml()');
    app.run('_siFr.busy=false;_siFr.fails={lines:{msg:"HTTP 429 quota exceeded",cls:"quota"}}');
    const err=app.run('_siFrHtml()');
    app.run('_siFr.fails={};_siFr.pending=true');
    const pend=app.run('_siFrHtml()');
    return Promise.resolve([ok,stale,busy,err,pend].map(h=>'<div class="si-fr">'+h+'</div>').join(''));
  },
  // Two-phase line items (load-time stage 2): the strip in its three states, the gate card (loading and failed), the "needs full history" cell
  // and the dashed placeholder cards. Tokens only; the buttons must be reachable and every line readable in both themes.
  'inventory intel — full history strip, gate and labelled partial figures':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    app.run('_siLinesScope="window";_siLinesCut="2026-07-08"');
    const idle=app.run('_siFullStripHtml()');
    app.run('_siFull.st="loading"');
    const loading=app.run('_siFullStripHtml()')+app.run('_siFullGateHtml("The Article Explorer")');
    app.run('_siFull.st="failed";_siFull.err={msg:"older read refused",code:"",cls:"quota",at:0}');
    const failed=app.run('_siFullStripHtml()')+app.run('_siFullGateHtml("Needs Attention")');
    const cells='<div class="card"><div class="card-title">Sold since live</div>'+app.run('_siSoldSinceLiveCell(5,"2026-01-01T00:00:00Z",true)')+'</div>'
      +'<div class="card si-full-need-card"><div class="card-title">Variant Aging (first / last sold)</div><div style="font-size:13px;color:var(--muted)">'+app.run('_siFullNeedsCell()')+' — it reads each product\'s first sale, last sale or lifetime total, which the loaded 90 days cannot give.</div></div>';
    return Promise.resolve('<div id="si-content">'+idle+'<div style="height:12px"></div>'+loading+'<div style="height:12px"></div>'+failed+'<div style="height:12px"></div>'+cells+'</div>');
  },
  // The loader (Oct 2026): the card over the page skeleton mid-way, the stalled countdown, and the final error card. Tokens only; every
  // control must be reachable (hit-tested) and every line readable in both themes. Verified by painting the stage line in --surface.
  'inventory intel — loading mid-way':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    app.run('_siProducts=new Array(2126).fill({});_siColl.products=true;_siLoad=_siLoadFresh();["products","orders","closes","snap","meta"].forEach(i=>_siLoad.state[i]="done");_siLoad.state.lines="active";_siLoad.pct=32;_siLoad.shown=true;_siLoaded=false');
    return Promise.resolve(app.run('_siLoadingSkeleton().replace(\'<div id="si-load-host"></div>\',\'<div id="si-load-host">\'+_siLoaderHTML(true)+\'</div>\')'));
  },
  'inventory intel — loading failed, counting down':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    app.run('_siLoad=_siLoadFresh();["products","orders","closes","snap","meta"].forEach(i=>_siLoad.state[i]="done");_siLoad.state.lines="failed";_siLoad.fails.lines={msg:"network lost",code:"unavailable",cls:"network",at:0};_siLoad.attempts.lines=1;_siLoad.pct=32;_siLoad.shown=true;_siLoad.wait={until:_siNow()+5000,total:5000,ids:["lines"],k:2};_siLoaded=false');
    return Promise.resolve(app.run('_siLoadingSkeleton().replace(\'<div id="si-load-host"></div>\',\'<div id="si-load-host">\'+_siLoaderHTML(true)+\'</div>\')'));
  },
  'inventory intel — loading error card':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    app.run('_siLoad=_siLoadFresh();["products","closes","snap","meta"].forEach(i=>_siLoad.state[i]="done");["orders","lines"].forEach(i=>{_siLoad.state[i]="failed";_siLoad.fails[i]={msg:i==="lines"?"HTTP 429 quota exceeded":"Missing or insufficient permissions.",code:i==="lines"?"resource-exhausted":"permission-denied",cls:i==="lines"?"quota":"permission",at:0};_siLoad.attempts[i]=i==="lines"?2:1;});_siLoad.pct=19;_siLoad.shown=true;_siLoad.final=true;_siLoaded=false;_siLoadError="Orders: Missing or insufficient permissions.; Line items: HTTP 429 quota exceeded"');
    return Promise.resolve(app.run('renderShopifyDashboard()'));
  },
  'inventory intel — Article Explorer search':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    _axSeed(app);
    app.run('_siAxModeSel="search";_siAxSel="GST073";_siAxQuery=""');
    return Promise.resolve('<div id="si-content">'+app.run('_siArticleExplorerSection()')+'</div>');
  },
  // The stock vs sales timeline card: a stock-out stretch (labelled), a restock marker, a missing snapshot, days before the
  // stock history (hatched), the lead-time marker, the read-out, the stretches table. Shown daily and weekly, and over 30 days
  // (where the stretch is wide enough to carry its "Out N d" label).
  'inventory intel — Article Explorer stock vs sales timeline':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    _axSeed(app);
    app.run('(()=>{const t=_siAxDayNum(_siPktDate(0)),docs=[];for(let k=59;k>=0;k--){if(k===20)continue;const date=_siAxDayStr(t-k),it={};'+
      'const s=k>=45?30:(k>=25?0:(k===24?90:90-(24-k)*3));it.a={sku:"GST073-M",available:s};it.b={sku:"GST073-L",available:k===50?-2:0};'+
      'docs.push({date,items:it,locations_seen:k<30?2:undefined});}_siHist=_siAxBuildHistory(docs);_siHistState="ok";_siAxCache=null;})()');
    app.run('_siAxModeSel="search";_siAxSel="GST073";_siAxQuery="";_siAxTlRes="day";_siAxTlRange="all"');
    const a=app.run('_siAxTlCardHtml(_siAxIndex().map.get("GST073"))');
    app.run('_siAxTlRange="30"');
    const b=app.run('_siAxTlCardHtml(_siAxIndex().map.get("GST073"))');
    app.run('_siAxTlRes="week";_siAxTlRange="all"');
    const c=app.run('_siAxTlCardHtml(_siAxIndex().map.get("GST073"))');
    app.run('_siAxTlRes="day";_siAxTlRange="90"');
    return Promise.resolve('<div id="si-content">'+a+b+c+'</div>');
  },
  // The Portfolio sub-view: readout, tiles, class mix bars, category / season / concentration / cash tables, filters, scatter and ranked list.
  'inventory intel — Article Explorer portfolio':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    _axSeed(app);
    return Promise.resolve('<div id="si-content">'+app.run('(()=>{_siAxModeSel="portfolio";_siAxPfMemo=null;_siAxPfAll=true;_siAxPfConcAll=true;return _siAxPortfolioBody();})()')+'</div>');
  },
  // Product-data sub-phase 3: the Season and Type filter bars over the Explorer (chips with counts and an active filter, the unavailable line, the reading
  // line), and the Portfolio's "by saved type / by saved season" rollups (with an Unclassified row, and the unavailable note). Chips must be reachable.
  'inventory intel — Article Explorer type and season filter':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    _axSeed(app);
    app.run('(()=>{const L=_siAxIndex().list,m=new Map();L.forEach((a,i)=>{const t=["top","bottom","other",null][i%4],s=["winter","summer","all",null][i%3];m.set(a.code,_siMetaClean(a.code,{type:t,season:s}));});_siMeta=m;_siMetaState="ok";_siIgVer++;_siAxModeSel="overview";_siAxOvTile="reorder";_siAxOvAll=false;_siAxOvCat="";_siAxQuery="";_siAxFSeason="winter";_siAxFType="";})()');
    return Promise.resolve('<div id="si-content">'+app.run('_siArticleExplorerSection()')+'</div>');
  },
  // the same bars on their own: two filters set (Unclassified + top), the unavailable line with Retry, and the reading line
  'inventory intel — Article Explorer type and season filter states':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    _axSeed(app);
    app.run('(()=>{const L=_siAxIndex().list,m=new Map();L.forEach((a,i)=>{const t=["top","bottom","other",null][i%4],s=["winter","summer","all",null][i%3];m.set(a.code,_siMetaClean(a.code,{type:t,season:s}));});_siMeta=m;_siMetaState="ok";_siIgVer++;_siAxModeSel="overview";_siAxFSeason="none";_siAxFType="top";})()');
    const b=app.run('_siAxFilterBarHtml()');
    app.run('_siAxFSeason="";_siAxFType="";_siMetaState="error"');
    const bad=app.run('_siAxFilterBarHtml()');
    app.run('_siMetaState="loading"');
    const load=app.run('_siAxFilterBarHtml()');
    return Promise.resolve('<div id="si-content"><div class="si-frag">'+b+'</div><div class="si-frag">'+bad+'</div><div class="si-frag">'+load+'</div></div>');
  },
  'inventory intel — Article Explorer portfolio by saved type and season':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    _axSeed(app);
    app.run('(()=>{const L=_siAxIndex().list,m=new Map();L.forEach((a,i)=>{const t=["top","bottom","other",null][i%4],s=["winter","summer","all",null][i%3];m.set(a.code,_siMetaClean(a.code,{type:t,season:s}));});_siMeta=m;_siMetaState="ok";_siIgVer++;_siAxModeSel="portfolio";_siAxPfMemo=null;_siAxFSeason="";_siAxFType="";})()');
    const a=app.run('_siAxPfFeedHtml(_siAxPf())');
    app.run('_siMetaState="error";_siIgVer++;_siAxPfMemo=null');
    const bad=app.run('_siAxPfFeedHtml(_siAxPf())');
    return Promise.resolve('<div id="si-content"><div class="card si-pf"><div class="card-title">By saved type and saved season</div>'+a+'</div><div class="card si-pf">'+bad+'</div></div>');
  },
  // The Sizes card: the sales-vs-stock bars, every status chip (out, thin, fine, over, no sales, no stock data), the readout and the
  // suggested split, for a seeded article and for a synthetic run covering every chip and a long hostile-length size label.
  'inventory intel — Article Explorer sizes card':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    _axSeed(app);
    const real=app.run('_siAxSizesCardHtml(_siAxIndex().map.get("GST073"))');
    const syn=app.run('(()=>{const keep=[_siAxStats,_siAxActionOf];_siAxStats=()=>({sizeRows:[{size:"S",sold:60,stock:3,prev:4,recent:12},{size:"M",sold:80,stock:5,prev:9,recent:16},{size:"L",sold:50,stock:60,prev:60,recent:2},'+
      '{size:"XL",sold:20,stock:30,prev:30,recent:0},{size:"XXL",sold:30,stock:0,prev:6,recent:8},{size:"28",sold:9,stock:null,prev:null,recent:1},{size:"VERYLONGSIZELABELTHATKEEPSGOINGANDGOING",sold:4,stock:50,prev:50,recent:4}]});'+
      '_siAxActionOf=()=>({key:"reorder",label:"Reorder now"});const h=_siAxSizesCardHtml({hasStock:true,onHand:148,code:"SYN",category:"Tees"});[_siAxStats,_siAxActionOf]=keep;return h;})()');
    return Promise.resolve('<div id="si-content">'+real+syn+'</div>');
  },
  'inventory intel — Article Explorer overview':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    _axSeed(app);
    app.run('_siAxModeSel="overview";_siAxOvTile="reorder";_siAxOvAll=false;_siAxOvCat="";_siAxQuery=""');
    return Promise.resolve('<div id="si-content">'+app.run('_siArticleExplorerSection()')+'</div>');
  },
  'inventory intel — Article Explorer overview lead time editor':()=>{
    // one row with its own (custom) lead time, one row with the inline editor open, and the article page verdict
    const store={'groovy-si-leadtimes-article':'{"GST073":35}'};
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:k=>store[k]==null?null:store[k],setItem(){},removeItem(){}}}});
    _axSeed(app);
    app.run('_siAxModeSel="overview";_siAxOvTile="reorder";_siAxOvAll=true;_siAxOvCat="";_siAxQuery=""');
    const codes=app.run('_siAxOvRows().filter(r=>_siAxOvIn(r,"reorder")||_siAxOvIn(r,"risk")).map(r=>r.a.code)');
    app.run('_siAxOvTile=_siAxOvRows().some(r=>_siAxOvIn(r,"reorder"))?"reorder":"risk";_siAxLtEdit='+JSON.stringify(codes[0]||'GST073')+';_siAxLtErr="Enter a whole number of days from 1 to 365."');
    const ov=app.run('_siArticleExplorerSection()');
    return Promise.resolve('<div id="si-content">'+ov+'</div>');
  },
  'inventory intel — Article Explorer verdict lead time editor':()=>{
    const store={'groovy-si-leadtimes-article':'{"GST073":35}'};
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:k=>store[k]==null?null:store[k],setItem(){},removeItem(){}}}});
    _axSeed(app);
    app.run('_siAxModeSel="search";_siAxSel="GST073";_siAxQuery="";_siAxLtEdit=null;_siAxLtErr=""');
    return Promise.resolve('<div id="si-content">'+app.run('_siArticleExplorerSection()')+'</div>');
  },
  // The Compare flow: the sticky navigation search box with its results (one already chosen, shown as Added), and the
  // Selected tray of picture cards with the Compare button. A long title proves the card wraps rather than overflows.
  'inventory intel — Article Explorer compare tray and search':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    _axSeed(app);
    app.run('_siAxModeSel="compare";_siAxQuery="G";_siAxCmp=["GST073","GD007"];_siAxMetric="units_week";_siAxBasis="calendar"');
    return Promise.resolve('<div id="si-content">'+app.run('_siArticleExplorerSection()')+'</div>');
  },
  'inventory intel — Article Explorer compare tray at the maximum':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    _axSeed(app);
    app.run('_siAxModeSel="compare";_siAxQuery="";_siAxCmp=["GST073","GD007","GHW001","GJ014","GCO001"];_siAxMsg="You can compare at most 5 articles - remove one first.";_siAxMetric="units_week";_siAxBasis="calendar"');
    return Promise.resolve('<div id="si-content">'+app.run('_siAxTrayHtml()')+'</div>');
  },
  'inventory intel — Article Explorer compare':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    _axSeed(app);
    app.run('_siAxModeSel="compare";_siAxQuery="";_siAxCmp=["GST073","GD007","GHW001","GJ014","GCO001"];_siAxMetric="units_week";_siAxBasis="calendar"');
    return Promise.resolve('<div id="si-content">'+app.run('_siArticleExplorerSection()')+'</div>');
  },
  // Calendar window states: the winter frame with the previous-year overlay, and the twelve month tiles
  // (October first) where the five winter months carry the frost. Frost text must read on its gradient in both themes.
  'inventory intel — Article Explorer winter window and frosted months':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    _axSeed(app);
    app.run('_siAxModeSel="compare";_siAxQuery="";_siAxCmp=["GST073","GD007"];_siAxMetric="units_month";_siAxBasis="calendar";_siAxWin="winter";_siAxWinYear=null;_siAxPrev=true');
    const a=app.run('_siArticleExplorerSection()');
    app.run('_siAxWin="months"');
    const b=app.run('_siAxCompareBody()');
    return Promise.resolve('<div id="si-content">'+a+'</div><div id="si-content-2">'+b+'</div>');
  },
  // One article chosen: the red "1" on the Compare tab and the transient alert (host + alert, as the app inserts it).
  'inventory intel — Article Explorer one chosen (badge, alert)':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    _axSeed(app);
    app.run('_siAxModeSel="compare";_siAxQuery="";_siAxCmp=["GST073"];_siAxMetric="units_week";_siAxBasis="calendar"');
    const bar='<div class="si-ax-bar" id="si-ax-modebar">'+app.run('_siAxModeBtnHtml("overview","Overview")+_siAxModeBtnHtml("search","Search")+_siAxModeBtnHtml("compare","Compare")')+'</div>';
    const alert='<div class="si-ax-live" role="status" aria-live="polite"><div class="si-ax-flash">Choose another product to compare — add up to 5</div></div>';
    return Promise.resolve('<div id="si-content">'+bar+'<div style="height:60px">'+alert+'</div><div class="card">after the alert</div></div>');
  },
  // The article page with the attention pulse on "+ Compare" and the Compare tab (class present; the animation is CSS).
  'inventory intel — Article Explorer article page hint':()=>{
    const app=loadApp({files:['js/shopify.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    _axSeed(app);
    app.run('_siAxModeSel="search";_siAxSel="GST073";_siAxQuery="";_siAxCmpSeen=false;_siAxCmp=[]');
    return Promise.resolve('<div id="si-content">'+app.run('_siArticleExplorerSection()')+'</div>');
  },
  // The other shape of the same bug, and the one that hid longest: a label
  // whose ink is a literal white-alpha sitting on a `background:var(--dark)`
  // panel. --dark is the app's "strong contrast chip" and inverts, so these
  // read at ~1.08:1 in dark mode while the value beside them (which already
  // used --on-dark) stayed perfectly legible. Gate Pass has six of them.
  // The bell's cards at each priority. Their message text follows the theme,
  // so a card background that did not would be unreadable in dark mode —
  // which is exactly how they shipped until Sept 2026.
  'hrm — notification cards':()=>{
    const app=loadApp({files:['js/hrm.js'],
      session:{uid:'u9',u:'daniyal',name:'Daniyal Tufail',role:'creator_content_ops_lead'}});
    const n=(id,priority,title,message,actionUrl)=>({_id:id,priority,title,message,actionUrl,createdAt:Date.now()-86400000*3});
    const cards=[
      n('a','normal','Advance approved','PKR 50,000 approved. Will be deducted from your next payroll.'),
      n('b','high','No post yet: @st4rr.doll','Shipped 14 days ago and nothing is posted.','mkt-dispatches'),
      n('c','low','Policy updated','lateGraceMinutes changed from 15 to 14.')
    ].map(x=>app.run('_hrmNotifCardHTML('+JSON.stringify(x)+')')).join('');
    return Promise.resolve('<div style="max-width:360px;background:var(--surface);color:var(--text);border:1px solid var(--border);border-radius:12px">'+cards+'</div>');
  },
  // HRM soft remove (Dec 2026): the Loans page with Remove Loan on each card and a removed loan's card (badge, who,
  // when, reason), the Advances page with its Clear active advances button, and both dialogs. The dialogs are
  // position:fixed overlays in the app, so their .hrm-modal card is drawn in flow here — as overlays they would cover
  // the pages and report each other as covering. The Clear dialog is drawn twice: as it opens (button disabled) and as
  // it is once a reason and CLEAR are typed (button enabled), the only two states it has. FAKE names and amounts only.
  'hrm — loans, advances and the soft-remove dialogs':()=>{
    const emps=[
      {_id:'E1',name:'Fake Alpha Loanee',username:'e1',status:'active',designation:'Stitching Supervisor',paygrade:'P2',advanceBalance:10000,loanBalance:20000,loanMonthlyDeduction:5000},
      {_id:'E2',name:'Fake Bravo Loanee With A Rather Long Name To Wrap',username:'e2',status:'active',designation:'QC',paygrade:'P1',advanceBalance:5000,loanBalance:0,loanMonthlyDeduction:0},
      {_id:'E3',name:'Fake Dup Copy',username:'e3',status:'inactive',designation:'QC',paygrade:'P1',advanceBalance:20000,loanBalance:0,loanMonthlyDeduction:0}
    ];
    const loan=(id,emp,name,status,total,monthly,extra)=>Object.assign({_id:id,employeeId:emp,employeeName:name,totalAmount:total,monthlyDeduction:monthly,
      startMonth:'2026-05',endMonth:'2027-03',totalMonths:Math.ceil(total/monthly),status,remainingBalance:total,paymentHistory:[],approvedAt:5000},extra||{});
    const loans=[
      loan('L1','E1','Fake Alpha Loanee','active',20000,5000),
      loan('L2','E2','Fake Bravo Loanee With A Rather Long Name To Wrap','paused',8000,2000),
      loan('L3','E1','Fake Alpha Loanee','removed',15000,3000,{removedBy:'afnan',removedByName:'Afnan',removedAt:1790000000000,removedFromStatus:'active',
        removeReason:'Entered by mistake while testing the loans page; the reason is deliberately long enough to wrap onto a second line on a phone.'})
    ];
    const app=loadApp({files:['js/hrm.js'],currentPage:'hrm-loans',session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'},
      globals:{hrmPolicies:null,_advTab:'all',_loanFilter:'all',_icon:()=> '',allEmployees:emps,allLoans:loans,
        allAdvances:[{_id:'R1',employeeId:'E1',employeeName:'Fake Alpha Loanee',amount:5000,status:'approved',requestedAt:Date.now(),reason:'Test',requestedBy:'Afnan',monthDeductionPlan:1}]}});
    const loansPage=app.run('renderLoansPage()');
    const advPage=app.run('renderAdvancesPage()');
    app.run("window.loanRemove('L1')");
    const rmDialog=app.bodyHtml('hrm-modal-back');
    app.run('window.hrmCloseModal()');
    app.run('window.advClearOpen()');
    const clearDialog=app.bodyHtml('hrm-modal-back');
    const clearEnabled=clearDialog.replace(/(id="adv-clear-go"[^>]*?)\sdisabled/,'$1');
    const wrap=h=>'<div style="max-width:520px;margin:16px 0;background:var(--surface);border-radius:14px">'+h+'</div>';
    return Promise.resolve(loansPage+advPage+wrap(rmDialog)+wrap(clearDialog)+wrap(clearEnabled));
  },
  // Notes: the page with its gutter, plus the / menu and the block menu drawn
  // flat (the real popover is position:fixed, so two of them would land on
  // top of each other and report each other as covering). The block bodies
  // are hydrated with textContent in the app, which the harness cannot do,
  // so the text is written into the markup here -- an EMPTY body is a
  // zero-height box and measures nothing.
  'notes — the page, the / menu and the block menu':()=>{
    const app=loadApp({files:['js/notes.js'],currentPage:'note-detail',
      session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'}});
    const T=[['h1','Cutting room SOP'],['paragraph','Relax the fabric for 24 hours before it goes on the table, and log the roll code on the gate pass.'],
      ['h2','Checks'],['checklist','Marker length matches the PO'],['bullet','Grain line straight'],['numbered','Count bundles per size'],
      ['quote','If in doubt, ask the cutting master before you cut.'],['paragraph','']];
    app.run("window._gvSilentSaveStart=()=>{};_notesEditPage={id:'P',title:'Cutting room SOP',visibility:'shared',ownerUid:'u1',ownerName:'Afnan',updatedAt:Date.now()};"
      +"_notesEditBlocks="+JSON.stringify(T.map((t,i)=>({id:'b'+i,type:t[0],text:t[1],checked:false,imageUrl:''}))));
    let page=app.run('renderNoteDetailPage()');
    T.forEach((t,i)=>{page=page.replace(new RegExp('(id="nb-'+i+'"[^>]*>)</div>'),'$1'+t[1].replace(/&/g,'&amp;').replace(/</g,'&lt;')+'</div>');});
    const pop=(rows,selIdx)=>'<div class="notes-pop open" style="position:static;margin:12px 0">'+rows.map((r,k)=>'<div class="notes-pop-row'+(k===selIdx?' sel':'')+(r.danger?' danger':'')+'"><span class="notes-pop-label">'+r.label+'</span>'+(r.hint?'<span class="notes-pop-hint">'+r.hint+'</span>':'')+'</div>').join('')+'</div>';
    app.run("_notesSlashOpen(1,'','slash')");
    const slash=JSON.parse(app.run('JSON.stringify(_notesPopState.rows.map(r=>({label:r.label,hint:r.hint})))'));
    app.run("window.notesOpenBlockMenu(1,null)");
    const menu=JSON.parse(app.run('JSON.stringify(_notesPopState.rows.map(r=>({label:r.label,danger:!!r.danger})))'));
    return Promise.resolve(page+pop(slash,2)+pop(menu,0));
  },
  // HRM payroll pay cycles (Dec 2026), step 3. The payroll PAGE: the cycle and period selectors, the "Check before processing" block (days
  // nobody punched, a period that is not over, who was skipped because a paid payslip overlaps) and the five summary cards, as a PREVIEW
  // (nothing processed yet). The table is cut out here — it has a 1,000px minimum width and scrolls inside its card, so at 420px its right-hand
  // buttons are legitimately off-screen (a documented false hit); the next fragment measures it at the two desktop widths.
  'hrm payroll — the page: cycle and period selectors, warnings and summary':async()=>{
    const app=await _hrmPayApp('preview');
    const page=await _hrmPayPage(app);
    return '<i data-hrm-fields="1" hidden></i>'+page.replace(/<div class="card" style="padding:0;overflow:auto">[\s\S]*?<\/table>\s*<\/div>/,'');
  },
  // ...and the table of a processed 15-day run, one payslip paid (the PAID badge), a variable loan ("variable" under the loan figure), Mark Period as Paid.
  'hrm payroll — the table of a processed 15-day run':async()=>{
    const app=await _hrmPayApp('processed');
    return{widths:[1900,1280],html:await _hrmPayPage(app)};
  },
  // The payslip modal of a 15-day payslip with a VARIABLE loan installment (the note), the same payslip as a PAID one carrying the "applied
  // when paid" block (loan and advance records), a weekly payslip across a month end ("30 Nov – 6 Dec 2026"), and the edit form with its variable note
  // and balances. .hrm-modal is a position:fixed overlay in the app, so each card is drawn in flow here.
  'hrm payroll — payslip modals: period, variable installment, applied when paid, edit form':async()=>{
    const app=await _hrmPayApp('processed');
    const W=app.ctx.window,slips=app.ctx.allPayslips;
    const draft=slips.find(sl=>sl.employeeId==='E1'&&sl.cycle==='fortnightly'),paid=slips.find(sl=>sl.employeeId==='E2'&&sl.cycle==='fortnightly');
    const show=(id,emp)=>{W.openPayslip(id,emp);const h=app.bodyHtml('hrm-modal-back');W.hrmCloseModal();return _hrmPayWrap(h);};
    const a=show(draft._id,'E1'),b=show(paid._id,'E2');
    W.editPayslip(draft._id);const edit=_hrmPayWrap(app.bodyHtml('hrm-modal-back'));W.hrmCloseModal();
    // a weekly payslip across a month end: process 30 Nov – 6 Dec for the weekly employee
    app.run("_payrollCycle='weekly';_payrollPeriodKey='2026-11-30'");
    await W.processPayroll();
    const wk=app.ctx.allPayslips.find(sl=>sl.employeeId==='E5'&&sl.cycle==='weekly');
    const c=wk?show(wk._id,'E5'):'';
    return '<i data-hrm-fields="1" hidden></i>'+a+b+c+edit;
  },
  // The employee form with the Pay Cycle select (an existing 15-day employee, then a new one: Monthly), and the profile view that names the cycle.
  'hrm payroll — the employee form: Pay Cycle':async()=>{
    const app=await _hrmPayApp('preview');
    const W=app.ctx.window;
    W.hrmEditEmployee('E2');const edit=_hrmPayWrap(app.bodyHtml('hrm-modal-back'));W.hrmCloseModal();
    W.hrmAddEmployee();const add=_hrmPayWrap(app.bodyHtml('hrm-modal-back'));W.hrmCloseModal();
    W.hrmViewEmployee('E5');const view=_hrmPayWrap(app.bodyHtml('hrm-modal-back'));W.hrmCloseModal();
    return '<i data-hrm-fields="1" hidden></i>'+edit+add+view;
  },
  // The Loans page with a VARIABLE loan ("Installment: variable", "N payments · PKR X repaid of PKR Y", no empty dates) beside a fixed one, the New Loan
  // dialog with its optional monthly deduction, and a loan's payment history with its period column.
  'hrm payroll — loans: Installment variable beside a fixed one':async()=>{
    const app=await _hrmPayApp('processed');
    const W=app.ctx.window;
    // Fake Alpha's loan gets a payment with a typed installment, so the variable card has a history to show
    const slip=app.ctx.allPayslips.find(sl=>sl.employeeId==='E1'&&sl.cycle==='fortnightly');
    app.run("document.getElementById('hrm-modal-back')&&0");
    W.editPayslip(slip._id);
    app.el('ps-loan').value='1500';app.el('ps-reason').value='installment typed in';
    await W.savePayslipEdit(slip._id);
    await W.markPayslipPaid(slip._id);
    const page=app.run('renderLoansPage()');
    W.loanNew();const neu=_hrmPayWrap(app.bodyHtml('hrm-modal-back'));W.hrmCloseModal();
    W.loanShowHistory('L1');const hist=_hrmPayWrap(app.bodyHtml('hrm-modal-back'));W.hrmCloseModal();
    return '<i data-hrm-fields="1" hidden></i>'+page+neu+hist;
  },
  // Phase A (Dec 2026), payroll History: the Payroll page's Pay run / History tab strip (with the owners' "Record earlier payment"), the filters and the
  // table of js/payroll-history.js — a 15-day payslip, a paid one, a legacy monthly slip with no cycle fields and an EARLIER PAYMENT paid outside the app
  // (the amber "Paid outside the app" badge, a long note, a long name). The table has a 980px minimum width and scrolls inside its card, so at 420px
  // its right-hand Reprint buttons are legitimately off-screen (the documented false hit): this one runs at the two desktop widths, the next fragment
  // measures the rest of the view at all three.
  'hrm payroll — History tab: tab strip, filters and the table with an outside payment':async()=>{
    const {app,dom}=await _paHistApp();
    app.run("_payrollView='history'");
    const page=app.run('renderPayrollPage()');
    const host=dom.mk('div');dom.body.appendChild(host);
    app.ctx.phistRender(host);
    return{widths:[1900,1280],html:'<i data-hrm-fields="1" hidden></i>'+page.replace('<div id="payroll-history-host"><div class="empty">Loading history…</div></div>','<div id="payroll-history-host">'+_paHtml(host)+'</div>')};
  },
  // ...and what the rest of the History view can say, at 420px as well: the tab strip, a failed read with its Retry (never "No payslips yet"), an
  // offline copy, a filter that matches nothing, and the "record an earlier payment" dialog with an employee chosen and a refusal showing.
  'hrm payroll — History tab: read error, offline copy, an empty filter and the earlier-payment dialog':async()=>{
    const {app,dom}=await _paHistApp();
    const rm=app.ctx.document.createElement;
    app.ctx.document.createElement=t=>{const n=rm(t);n.remove=function(){if(this.parentNode)this.parentNode.removeChild(this);};return n;};
    app.run("_payrollView='history'");
    const page=app.run('renderPayrollPage()');
    const strip=page.replace(/<div id="payroll-history-host">[\s\S]*$/,'');
    const part=()=>{const h=dom.mk('div');dom.body.appendChild(h);app.ctx.phistRender(h);return'<div class="ph-canvas">'+_paHtml(h)+'</div>';};
    app.run("payslipsLoadError='Missing or insufficient permissions'");
    const err=part();
    app.run("payslipsLoadError=null;payslipsFromCache=true;_phistState.cycle='weekly';_phistState.status='paid'");
    const none=part();
    app.run("payslipsFromCache=false;_phistState.cycle='';_phistState.status=''");
    app.ctx.payRecordEarlierPayment();
    const back=dom.find('phist-earlier-back'),ins=dom.byClass(back,'phist-in');
    ins[0].value='E2';dom.dispatch(ins[0],'change');         // employee: Fake Bravo, so the cycle follows the person and a period line shows
    ins[2].value='2026-12-05';dom.dispatch(ins[2],'change');
    const save=dom.byClass(back,'phist-save')[0];
    dom.click(save);                                          // net left empty: the dialog refuses and says why
    for(let i=0;i<20;i++)await new Promise(r=>setImmediate(r));
    return'<i data-hrm-fields="1" hidden></i>'+strip+err+none+_paCard(dom,'phist-earlier-back');
  },
  // Payroll Phase B (Dec 2026), the Due tab: the paid-through strip with its date, the four-tab strip, the summary, a person with no payslip / a draft /
  // an approved one, a weekly person with "+N more due", an overdue pay day, and the Pay selected form open (two people ticked). js/payroll-individual.js over
  // the real writers. Its rows are flex rows that wrap on a phone, so this one runs at all three widths.
  'hrm payroll — Phase B: the Due tab, with the strip and the Pay selected form':async()=>{
    const x=await _pbApp();
    await x.F.pindSaveSlip('E1','2026-11-01',{});                                   // a draft
    await x.F.pindSaveSlip('E2','2026-11-01',{},{approve:true});                    // an approved one
    await x.settle();
    // tick two people and open the form (the real handlers)
    const page=await _pbPage(x,'due',async host=>{
      const checks=x.dom.all(host,n=>n.className==='pind-check');
      checks.slice(0,2).forEach(c=>{c.checked=true;x.dom.dispatch(c,'change');});
      const pay=x.dom.find('pind-pay-selected');
      if(pay)x.dom.click(pay);
    });
    return{html:'<i data-hrm-fields="1" hidden></i>'+page};
  },
  // ...the All staff tab: every active person with the cycle, pay type, "Can be paid" chip (Yes / not on payroll / basic is 0 / piece rate), paid-through
  // date, gaps and the next unpaid period with its Due / Upcoming and Draft / Approved chips.
  'hrm payroll — Phase B: the All staff tab':async()=>{
    const x=await _pbApp();
    await x.F.pindSaveSlip('E1','2026-11-01',{});
    await x.F.pindSaveSlip('E2','2026-11-01',{},{approve:true});
    await x.settle();
    return{html:'<i data-hrm-fields="1" hidden></i>'+await _pbPage(x,'staff')};
  },
  // The Payroll name search (Dec 2026): the one box drawn by the Due, All staff and History tabs, with a search active (the count line "N of M match" and the
  // matching rows, a ticked row and the Pay selected button), and the no-match line with a long search that has to wrap. js/hrm.js paySearchBox over the
  // real tab renderers. The Period sheet's rows and count line are inline-styled and measured by the next fragment.
  'hrm payroll — name search: the box, the count line and the no-match line on Due, All staff and History':async()=>{
    const x=await _pbApp();
    await x.F.pindSaveSlip('E1','2026-11-01',{});
    await x.F.pindSaveSlip('E2','2026-11-01',{},{approve:true});
    await x.settle();
    x.app.run("_paySearchText='employee b'");
    const dueFound=await _pbPage(x,'due',async host=>{
      const cb=x.dom.all(host,n=>n.className==='pind-check')[0];
      if(cb){cb.checked=true;x.dom.dispatch(cb,'change');}
    });
    x.app.run("_paySearchText='"+'zz-a-rather-long-search-text-that-matches-nobody-and-has-to-wrap-onto-a-second-line-'.repeat(1)+"'");
    const dueNone=await _pbPage(x,'due');
    x.app.run("_paySearchText='employee a'");
    const staff=await _pbPage(x,'staff');
    const h=await _paHistApp();
    h.app.run("_payrollView='history';_paySearchText='nobody-called-this'");
    const hostN=h.dom.mk('div');h.dom.body.appendChild(hostN);h.app.ctx.phistRender(hostN);
    const histNone='<div id="payroll-history-host">'+_paHtml(hostN)+'</div>';
    return{html:'<i data-hrm-fields="1" hidden></i><i data-pay-search="1" hidden></i>'+dueFound+dueNone+staff+histNone};
  },
  // ...the History tab with a search: the box above the filters, "N of M match" over the table of matching payslips. The table has a 980px minimum width and
  // scrolls inside its card (the documented false hit at 420px), so this one runs at the two desktop widths.
  'hrm payroll — name search: the History tab with a search':async()=>{
    const h=await _paHistApp();
    h.app.run("_payrollView='history';_paySearchText='fake bravo'");
    const hp=h.app.run('renderPayrollPage()').replace(/<div id="payroll-history-host">[\s\S]*$/,'');
    const hostH=h.dom.mk('div');h.dom.body.appendChild(hostH);h.app.ctx.phistRender(hostH);
    return{widths:[1900,1280],html:'<i data-hrm-fields="1" hidden></i><i data-pay-search="1" hidden></i>'+hp+'<div id="payroll-history-host">'+_paHtml(hostH)+'</div>'};
  },
  // ...and the Period sheet: the box and the count line above the table, the matching rows, and the no-match row. The table has a 1,000px minimum width and
  // scrolls inside its card, so this one runs at the two desktop widths.
  'hrm payroll — name search: the Period sheet with a search and with no match':async()=>{
    const app=await _hrmPayApp('processed');
    app.run("_paySearchText='fake bravo'");
    const found=await _hrmPayPage(app);
    app.run("_paySearchText='nobody-called-this'");
    app.run('_paySheetPaint()');
    const none=app.el('payroll-tbody').innerHTML;
    return{widths:[1900,1280],html:'<i data-hrm-fields="1" hidden></i>'+found+'<div class="card" style="padding:0;overflow:auto"><table class="payroll-table" style="width:100%;border-collapse:collapse;font-size:13px"><tbody>'+none+'</tbody></table></div>'};
  },
  // ...the payslip screen of a DRAFT, an APPROVED and a PAID payslip with attendance ignored (the Time block says so, no tiles) and every <details>
  // (deductions, other amount, unpaid days) opened. The real modal is position:fixed, so each card is drawn in flow.
  'hrm payroll — Phase B: the payslip screen (draft, approved, paid; attendance ignored)':async()=>{
    const x=await _pbApp();
    await x.F.pindSaveSlip('E1','2026-11-01',{});                                         // draft
    await x.F.pindSaveSlip('E2','2026-11-01',{},{approve:true});                          // approved
    await x.F.pindSaveSlip('E3','2026-11-01',{},{approve:true});
    const id3=x.F.allPayslips.find(sl=>sl.employeeId==='E3').id||x.F.allPayslips.find(sl=>sl.employeeId==='E3')._id;
    await x.F.pindMarkPaid(id3,{paidOn:'2026-12-09',handedOverBy:'Owner One'});           // paid
    await x.settle();
    const draft=await _pbSlip(x,'','E1','2026-11-01');
    const appr=await _pbSlip(x,'','E2','2026-11-01');
    const paid=await _pbSlip(x,'','E3','2026-11-01');
    return{html:'<i data-hrm-fields="1" hidden></i>'+draft+appr+paid};
  },
  // ...and the same screen with attendance COUNTED from 1 Nov (tiles, an absent deduction, the unpaid-days field), and a preview of a person who has no
  // payslip yet.
  'hrm payroll — Phase B: the payslip screen (attendance counted; a preview)':async()=>{
    const x=await _pbApp();
    x.app.run("hrmPolicies.attendanceCountsFrom='2026-11-01'");
    x.F.pindAttendanceCacheClear&&x.F.pindAttendanceCacheClear();
    const counted=await _pbSlip(x,'','E1','2026-11-01');
    const prev=await _pbSlip(x,'','E2','2026-11-16');
    return{html:'<i data-hrm-fields="1" hidden></i>'+counted+prev};
  },
  // Payroll Phase C (Dec 2026), the Policy Engine page as an OWNER sees it: the first-run re-grade banner, the five blocks (grade bands, loan table and rules,
  // deduction order with the retired flat-purchasing list, discount ladder with its publish line, pay days and attendance). js/policy-engine-c.js over the real hrm.js.
  'hrm payroll — Phase C: the Policy Engine page (owner)':async()=>{
    const x=await _pcApp({});
    return{html:'<i data-hrm-fields="1" hidden></i>'+_pcNeed(x.app.run('renderPolicyEnginePage()'),[/id="ppe-firstrun"/,/id="ppe-sec-grades"/,/id="ppe-sec-loans"/,/id="ppe-sec-deductions"/,/id="ppe-flat"/,/id="ppe-sec-discounts"/,/id="ppe-sec-pay"/,/Employee A/],'policy page (owner)')};
  },
  // ...as MUSTAFA sees it: the same sections read-only (every input disabled, no Save buttons), the grades already checked (the "last checked" line instead of the banner).
  'hrm payroll — Phase C: the Policy Engine page (read-only, grades checked)':async()=>{
    const x=await _pcApp({regraded:true,session:{uid:'u3',u:'mustafa',name:'Manager One',role:'manager',email:'mustafa@groovy.op'}});
    return{html:'<i data-hrm-fields="1" hidden></i>'+_pcNeed(x.app.run('renderPolicyEnginePage()'),[/id="ppe-lastrun"/,/id="ppe-sec-grades"/,/disabled/,/id="ppe-sec-pay"/],'policy page (read-only)')};
  },
  // The re-grade preview dialog: a first-run check (who moves, loan limit / installment cap / discount before and after, a warning for an active loan over the new
  // cap), then the same dialog for a band save (the Now / New band lines). The real dialog is position:fixed, so each card is drawn in flow.
  'hrm payroll — Phase C: the re-grade preview dialog':async()=>{
    const x=await _pcApp({});
    x.W.ppeRegradeFirstRun();
    const a=_pcModal(x);x.W.hrmCloseModal();
    const pg=JSON.parse(x.app.run('JSON.stringify(_ppeEffPaygrades(hrmPolicies))'));
    pg.P1.salaryMax=40000;pg.P2.salaryMin=40001;
    x.F.__pv=x.app.run('ppeRegradePreview('+JSON.stringify({paygrades:pg})+',"bands")');
    x.app.run('_ppeOpenRegrade(__pv)');
    const b=_pcModal(x);x.W.hrmCloseModal();
    _pcNeed(a,[/ppe-mover/,/Loan limit/,/Employee B/],'re-grade first run');_pcNeed(b,[/ppe-bands/,/ppe-mover/],'re-grade band save');
    return{html:'<i data-hrm-fields="1" hidden></i>'+a+b};
  },
  // The New Loan dialog as an OWNER sees it with a person who is NOT eligible (the figures, the eligibility list and the override box), then an eligible request
  // from MUSTAFA's side ("Send to an owner for approval", "Eligible."). The harness cannot type, so the figures panel is filled with the real plnPanelHTML.
  'hrm payroll — Phase C: the new-loan panel (not eligible, then eligible)':async()=>{
    const x=await _pcApp({page:'hrm-loans'});
    const draw=(empId,amount,months,asOwner)=>{
      if(!asOwner){x.F.session.u='mustafa';x.F.session.name='Manager One';x.F.session.role='manager';x.F.session.email='mustafa@groovy.op';}
      x.F.plnOpenNew();
      let h=_pcModalHtml(x);
      const v=x.F.plnPreview(empId,String(amount),String(months));
      const panel=x.F.plnPanelHTML(v.emp,v.plan,v.pol,{hasAmount:true});
      h=h.replace(/(<div id="pln-panel" class="pln-panel" aria-live="polite">)[\s\S]*?(<\/div>\s*<div id="pln-ovbox")/,(m,a,b)=>a+panel+b);
      if(v.plan&&v.plan.reasons.length)h=h.replace('<div id="pln-ovbox" class="pln-ovbox" style="display:none">','<div id="pln-ovbox" class="pln-ovbox">').replace('<label id="pln-ovlabel" for="pln-override"></label>','<label id="pln-ovlabel" for="pln-override">'+(asOwner?'Override — why this loan should go ahead anyway (required, kept on the loan) *':'Note for the owner — why this request should go ahead (required) *')+'</label>');
      if(v.plan&&v.plan.approvable)h=h.replace('<button id="pln-go" class="btn-primary" style="width:auto;padding:8px 16px;margin-top:0" disabled','<button id="pln-go" class="btn-primary" style="width:auto;padding:8px 16px;margin-top:0"');
      x.W.hrmCloseModal();
      return _hrmPayWrap(h);
    };
    const a=_pcNeed(draw('E3',90000,3,true),[/pln-grade/,/Calculated installment/,/pln-reasons/],'new loan, owner, not eligible');
    const b=_pcNeed(draw('E2',20000,4,false),[/pln-grade/,/Calculated installment/,/Send to an owner for approval/],'new loan, manager');
    return{html:'<i data-hrm-fields="1" hidden></i>'+a+b};
  },
  // The Loans page as an OWNER sees it: a PENDING request that was not eligible (reasons, the requester's note, Approve / Reject), a pending one that was eligible,
  // a CALCULATED loan approved with an override, a REJECTED one, and two LEGACY loans (one with the policy's suggested installment and "Set installment", one with
  // no installment yet). Then the approve, reject and set-installment dialogs.
  'hrm payroll — Phase C: the Loans page with policy loan cards (owner)':async()=>{
    const x=await _pcApp({page:'hrm-loans'});
    const page=_pcNeed(x.app.run('renderLoansPage()'),[/pln-tag-pending/,/Not eligible when requested/,/pln-actions/,/Approved with an override/,/pln-tag-rejected/,/Policy-suggested installment/,/pln-tag-legacy/],'loans page (owner)');
    x.W.plnUiApprove('L4');const appr=_pcModal(x);x.W.hrmCloseModal();
    x.W.plnUiReject('L5');const rej=_pcModal(x);x.W.hrmCloseModal();
    x.W.plnUiSetInstallment('L2');const inst=_pcModal(x);x.W.hrmCloseModal();
    return{html:'<i data-hrm-fields="1" hidden></i>'+page+appr+rej+inst};
  },
  // ...and as MUSTAFA sees it: the same cards with "Waiting for an owner to approve." instead of the buttons and no Set installment.
  'hrm payroll — Phase C: the Loans page with policy loan cards (manager, no approve)':async()=>{
    const x=await _pcApp({page:'hrm-loans',session:{uid:'u3',u:'mustafa',name:'Manager One',role:'manager',email:'mustafa@groovy.op'}});
    return{html:'<i data-hrm-fields="1" hidden></i>'+_pcNeed(x.app.run('renderLoansPage()'),[/pln-tag-pending/,/Waiting for an owner to approve/],'loans page (manager)')};
  },
  // The payslip screen's Phase C deduction lines for a SHORT pay: Employee F's fortnightly pay is PKR 2,000, but an advance, the loan installment and the PKR 500 the
  // last paid payslip could not take are all due, so the order note, "Carried in from the last payslip", the loan "could not be taken ... carried" line and the
  // carry note show. Then a person with a stored flat purchasing figure (the "retired" line). Draft slips made by the REAL writer.
  'hrm payroll — Phase C: the payslip screen deduction lines (carried in, short, retired purchasing)':async()=>{
    const x=await _pcApp({page:'hrm-payroll'});
    const r=await x.F.pindSaveSlip('E6','2026-11-16',{});
    if(!r||!r.ok)throw new Error('the short-pay slip was not saved: '+JSON.stringify(r&&(r.message||r.code)));
    await x.F.pindSaveSlip('E1','2026-11-16',{});
    await x.settle();
    const a=await _pbSlip(x,'','E6','2026-11-16');
    const b=await _pbSlip(x,'','E1','2026-11-16');
    _pcNeed(a,[/Carried in from the last payslip/,/ps-loan-short|could not be taken/,/ps-carry-note|carried to the next payslip/i,/Taken in this order/],'short-pay payslip');
    _pcNeed(b,[/retired/i],'payslip with the retired flat purchasing figure');
    return{html:'<i data-hrm-fields="1" hidden></i>'+a+b};
  },
  // Payroll Phase D (Dec 2026): the payslip screen's ITEMISED PURCHASES. Slips made by the REAL writer (pindSaveSlip, then approve and mark paid) over the
  // real js/purchases-core.js + js/purchases.js: Employee A's fortnightly pay cannot cover everything, so two items (one with a very long article name)
  // and a credit for a voided purchase are listed and part of the purchases is carried; Employee C has only a credit, so a REFUND is paid on top of the net;
  // Employee E's slip is PAID and says which purchases it billed. The long article name must wrap inside the row, never push the amount off the card.
  'payroll — Phase D: the payslip with items bought, a credit and a refund':async()=>{
    const LINE=(unit,qty,pct)=>{const l=unit*qty,d=Math.floor((l*pct+50)/100);return{unitPrice:unit,qty,listTotal:l,discountPct:pct,discount:d,finalPrice:l-d};};
    const PUR=(e,name,date,unit,qty,pct,x)=>Object.assign({employeeId:e,employeeName:name,grade:'P1',variantId:'111',sku:'GST001-M',productTitle:'Tee',color:'Black',size:'M',articleName:'Tee · Black · M',date,status:'recorded',
      billedOnPayslip:'',billedAt:null,erpStockDone:false,createdAt:Date.UTC(2026,11,9,8,0,0),enteredBy:'umair',enteredByName:'Umair'},LINE(unit,qty,pct),x||{});
    const seed={};
    seed['employee_purchases/EP-20261118-aaaaaaaa']=PUR('E1','Employee A','2026-11-18',2990,2,15,{articleName:'Effortless Tee · Deep Blue · M'});
    seed['employee_purchases/EP-20261125-bbbbbbbb']=PUR('E1','Employee A','2026-11-25',9990,1,25,{sku:'GHZ004-M',articleName:'COMBAT HOODIE | BLACK — HEAVYWEIGHT FLEECE 420 WITH AN EXTREMELY LONG PRODUCT TITLE THAT MUST WRAP ONTO SEVERAL LINES · Black · M'});
    seed['employee_purchases/EP-20261120-cccccccc']=PUR('E1','Employee A','2026-11-20',2990,1,15,{status:'void',voidedFrom:'billed',creditOpen:true,creditAmount:2541,billedOnPayslip:'old',articleName:'Effortless Tee · Mint · L'});
    seed['employee_purchases/EP-20261015-dddddddd']=PUR('E3','Employee C','2026-10-15',2990,1,15,{status:'void',voidedFrom:'billed',creditOpen:true,creditAmount:2541,billedOnPayslip:'old',articleName:'Effortless Tee · Deep Blue · L'});
    seed['employee_purchases/EP-20261112-eeeeeeee']=PUR('E5','Employee E','2026-11-12',4990,1,10,{sku:'GJ002-M',articleName:'Zip Jacket · Slate · M'});
    const x=await _pcApp({page:'hrm-payroll',files:_PC_FILES.concat(['js/purchases-core.js','js/purchases.js']),seed});
    const r1=await x.F.pindSaveSlip('E1','2026-11-16',{});
    if(!r1||!r1.ok)throw new Error('the short-pay purchases slip was not saved: '+JSON.stringify(r1&&(r1.message||r1.code)));
    const r3=await x.F.pindSaveSlip('E3','2026-11-01',{});
    if(!r3||!r3.ok)throw new Error('the refund slip was not saved: '+JSON.stringify(r3&&(r3.message||r3.code)));
    const r5=await x.F.pindSaveSlip('E5','2026-11-01',{},{approve:true});
    if(!r5||!r5.ok)throw new Error('the paid slip was not saved: '+JSON.stringify(r5&&(r5.message||r5.code)));
    const s5=x.F.allPayslips.find(sl=>sl.employeeId==='E5');
    const pr=await x.F.pindMarkPaid(s5.id||s5._id,{paidOn:'2026-12-09',handedOverBy:'Owner One'});
    if(!pr||!pr.ok)throw new Error('the slip was not marked paid: '+JSON.stringify(pr&&(pr.message||pr.code)));
    await x.settle();
    const a=await _pbSlip(x,'','E1','2026-11-16');
    const b=await _pbSlip(x,'','E3','2026-11-01');
    const c=await _pbSlip(x,'','E5','2026-11-01');
    _pcNeed(a,[/ps-pur-item-0/,/ps-pur-item-1/,/ps-pur-credit-0/,/EXTREMELY LONG PRODUCT TITLE/,/carried to the next payslip/i],'short-pay payslip with items');
    _pcNeed(b,[/ps-pur-credit-0/,/[Rr]efund/],'payslip with a refund');
    _pcNeed(c,[/ps-pur-item-0/,/Zip Jacket/],'paid payslip with an item');
    return{html:'<i data-hrm-fields="1" hidden></i>'+a+b+c};
  },
  // Payroll Phase E: the weekly-by-master view in the Cutting / Issue Registry (js/piece-weekly.js), the REAL panel drawn through its own handlers. State A: the full
  // panel for the current week: the loud basis line, the week bar (a select), a master with a LONG name, the longest badge ("Two people share this name - nobody
  // is linked"), a 12.5k day cell, three attention kinds with the Edit button, and one master's detail opened (POs, articles, actual cut). State B: a master named
  // with markup (it must stay text). State C: the honest failures (fabric issues not readable, not loaded) and the notes (offline, POs unreadable, employees not
  // loaded). State D: an empty week.
  'piece pay — the weekly view by master (panel, detail, attention, failures, empty week)':()=>{
    const A=_peWeeklyApp();
    const entry=A.R('pwkEntryHTML()');
    _pcNeed(entry,[/id="pwk-open-btn"/,/id="pwk-host"/,/Weekly by master/],'weekly entry');
    A.R('window.pwkToggle()');
    const a0=A.html();
    _pcNeed(a0,[/pwk-basis/,/FABRIC ISSUE/,/pwk-weekbar/,/pwk-select/,/pwk-weeksum/,/class="pwk-master"/,/pwk-day-n">12\.5k</,/Two people share this name - nobody is linked/,/Linked to Employee A/,
      /Unlinked - no employee has this name/,/pwk-atth/,/pwk-att\b/,/pwk-edit/],'weekly panel');
    const iB=A.R('_pwk.view.masters.findIndex(m=>m.key==="master b")');
    A.R('window.pwkMaster('+iB+')');
    const a1=A.html();
    _pcNeed(a1,[/class="pwk-po"/,/pwk-gp/,/Actual cut recorded on the PO/,/aria-expanded="true"/],'weekly detail (Master B)');
    const iL=A.R('_pwk.view.masters.findIndex(m=>m.key===('+JSON.stringify(_PE_LONG.toLowerCase().slice(0,40))+'))');
    if(iL<0)throw new Error('the long-named master is not in the panel');
    A.R('window.pwkMaster('+iL+')');
    const a2=A.html();
    _pcNeed(a2,[/A Cutting Master Whose Name Is Far Too L/,/class="pwk-po"/,/aria-expanded="true"/],'weekly detail (long name)');
    // the master named with markup stays text
    const iH=A.R('_pwk.view.masters.findIndex(m=>m.name.indexOf("<img")>=0)');
    if(iH<0)throw new Error('the hostile master is not in the panel');
    A.R('window.pwkMaster('+iH+')');
    const b=A.html();
    _pcNeed(b,[/&lt;img src=x onerror=alert\(1\)&gt;/,/class="pwk-po"/],'weekly detail (hostile name)');
    if(/<img src=x|<script>x/.test(b))throw new Error('a tag from data reached the weekly view as markup');
    const F=_peWeeklyApp({failed:['gatepasses']});F.R('pwkEntryHTML()');F.R('window.pwkToggle()');
    const c1=F.html();_pcNeed(c1,[/pwk-msg-bad/,/could not be read/],'weekly view with the fabric issues unreadable');
    const N=_peWeeklyApp({noPasses:true,failed:null});N.R('pwkEntryHTML()');N.R('window.pwkToggle()');
    const c2=N.html();_pcNeed(c2,[/pwk-msg-warn/,/not finished loading/],'weekly view with the fabric issues not loaded');
    const P=_peWeeklyApp({failed:['pos'],noEmps:true,offline:true});P.R('pwkEntryHTML()');P.R('window.pwkToggle()');
    const c3=P.html();_pcNeed(c3,[/You are offline/,/Purchase orders could not be read/,/employee list has not loaded/,/class="pwk-master"/],'weekly view with offline, pos and employees notes');
    const old=[{id:'GP-401',gpType:'fabric',date:'2026-11-03',cutMaster:'Master B',poId:'PO-1',cutQty:40,articleCode:'ART-1',ts:0}];
    const Z=_peWeeklyApp({passes:old,pos:[]});Z.R('pwkEntryHTML()');Z.R('window.pwkToggle()');
    const d=Z.html();_pcNeed(d,[/pwk-empty/,/No fabric issues counted for this week/,/Nothing in this week needs a fix/],'weekly view of an empty week');
    const wrap=h=>'<div class="pwk-entry">'+h+'</div>';
    return Promise.resolve('<i data-hrm-fields="1" hidden></i>'+entry+'<div id="pwk-host" class="pwk-host">'+a0+'</div><hr><div class="pwk-host">'+a1+'</div><hr><div class="pwk-host">'+a2+'</div><hr><div class="pwk-host">'+b+'</div><hr>'
      +wrap(c1)+'<hr>'+wrap(c2)+'<hr>'+wrap(c3)+'<hr>'+wrap(d));
  },
  // Payroll Phase E: the rate card (Payroll > Policy Engine, js/piece-rates.js) as the OWNER sees it with every row state (in force, starts later, replaced, void, a
  // tie, a very long hostile note, a dozen rate, an article with an unusually long code), as MUSTAFA sees it (read-only), with the read failing, and empty. Then
  // the three dialogs (new rate, void a rate, reference income for a person with weeks to average and for one without) and the employee form's piece fields as an
  // owner and as a manager. At 420px every dialog input must be full width and nothing may clip; the rows scroll inside their own wrapper.
  'piece pay — the rate card, its dialogs and the employee form (owner, manager, errors)':async()=>{
    const R=(id,art,paisa,unit,eff,x)=>Object.assign({operation:'cutting',articleCode:art,unit:unit||'piece',ratePaisa:paisa,effectiveFrom:eff,status:'active',createdAt:1000+(x&&x.n||0),
      createdBy:'afnan',createdByName:'Owner One',note:''},x||{});
    const rates={
      'pay_rates/r1':R('r1','',200,'piece','2026-11-01',{n:1}),
      'pay_rates/r2':R('r2','',250,'piece','2026-12-01',{n:2,note:'Raised for winter'}),
      'pay_rates/r3':R('r3','',275,'piece','2026-12-20',{n:3}),
      'pay_rates/r4':R('r4','GST001',3000,'dozen','2026-11-15',{n:4,note:'<img src=x onerror=alert(1)> an extremely long note about why this article has a rate of its own that must wrap inside the card and never push the table sideways '+'x'.repeat(60)}),
      'pay_rates/r5':R('r5','GST001',2800,'dozen','2026-10-01',{n:5,status:'void',voidReason:'typed on the wrong article',voidedBy:'ammar',voidedAt:2000}),
      'pay_rates/r6':R('r6','GD005',225,'piece','2026-12-01',{n:6}),
      'pay_rates/r7':R('r7','GD005',230,'piece','2026-12-01',{n:7,createdByName:'Owner Two A Rather Long Display Name That Must Wrap'}),     // a tie
      'pay_rates/r8':R('r8','GHZ0042-LONG-CODE',1999,'piece','2026-12-09',{n:8})
    };
    const files=_PC_FILES.concat(['js/piece-core.js','js/piece-rates.js']);
    const seedEmp=(id,name,x)=>({name,username:'user-'+id.toLowerCase(),designation:'Cutter',department:'Cutting',paygrade:'P1',basicSalary:0,status:'active',k40UserId:'',payCycle:'weekly',
      advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0,payType:'piece',joinDate:'2025-01-01',cutMasterAlias:'Master B',...(x||{})});
    const slip=(n,gross)=>{const s=new Date(Date.UTC(2026,10,2+7*n)),e=new Date(Date.UTC(2026,10,8+7*n)),f=d=>d.toISOString().slice(0,10);
      return{id:'weekly_'+f(s)+'_E4',payrollRunId:'weekly_'+f(s),month:f(s).slice(0,7),cycle:'weekly',payType:'piece',periodStart:f(s),periodEnd:f(e),employeeId:'E4',employeeName:'Employee D Piece Rate',
        status:'paid',paidOn:f(new Date(e.getTime()+2*86400000)),grossSalary:gross,netPayable:gross};};
    const GR=(a,b,i)=>({label:'',salaryMin:a,salaryMax:b,incrementPercent:i,active:false});
    const polDoc={workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3,payrollStartDate:'2026-11-01',attendanceCountsFrom:'',payDayMonthly:5,
      payDayFortnightlyFirst:15,payDayFortnightlySecond:5,payDayWeeklyWeekday:2,autoIncrementActive:false,lateCutoffActive:true,lastUpdatedBy:'seed',lastUpdatedAt:1,
      paygrades:{P1:Object.assign(GR(0,35000,8),{label:'P1'}),P2:Object.assign(GR(35001,50000,10),{label:'P2'}),P3:Object.assign(GR(50001,70000,12),{label:'P3'}),P4:Object.assign(GR(70001,100000,15),{label:'P4'}),P5:Object.assign(GR(100001,999999,20),{label:'P5'})}};
    const seed=Object.assign({},rates,{'hrm_policies/main':polDoc,'employees/E4':seedEmp('E4','Employee D Piece Rate',{referenceIncome:60000,referenceIncomeBasis:'auto8',referenceIncomeWeeks:6}),
      'employees/E8':seedEmp('E8','Employee H No Weeks Yet',{cutMasterAlias:''})});
    [0,1,2,3,4].forEach(n=>{const s=slip(n,[14000,15500,16000,14500,15000][n]);seed['payslips/'+s.id]=s;});
    const mk=async(session)=>{const x=await _pcApp({page:'hrm-policy',files,seed,session});await x.F.ppieceRatesLoad();return x;};
    const OWNER=_PE_USER,MGR={uid:'u3',u:'mustafa',name:'Manager One',role:'manager',email:'mustafa@groovy.op'};
    const o=await mk(OWNER);
    const card=o.F.ppieceRatesSectionHTML();
    _pcNeed(card,[/id="prate-sec"/,/prate-group-h/,/All articles/,/prate-chip-inforce/,/prate-chip-scheduled/,/prate-chip-earlier/,/prate-chip-void/,/prate-s-void/,/prate-tie/,/Another rate has the same article and day/,
      /prate-void-btn/,/New rate/,/&lt;img src=x onerror=alert\(1\)&gt;/,/GHZ0042-LONG-CODE/,/Voided: typed on the wrong article/],'owner rate card');
    if(/<img src=x/.test(card))throw new Error('a note from data reached the rate card as markup');
    const m=await mk(MGR);
    const mcard=m.F.ppieceRatesSectionHTML();
    _pcNeed(mcard,[/id="prate-sec"/,/Only an owner can change rates/,/prate-chip-inforce/],'manager rate card');
    if(/prate-void-btn|prateAddOpen/.test(mcard))throw new Error('a manager is offered New rate or Void');
    const e=await _pcApp({page:'hrm-policy',files,seed:{},session:OWNER});await e.F.ppieceRatesLoad();
    const empty=e.F.ppieceRatesSectionHTML();_pcNeed(empty,[/id="prate-empty"/,/No rates yet/],'empty rate card');
    const f=await _pcApp({page:'hrm-policy',files,seed,session:OWNER});
    f.F.getDocs=async()=>{throw new Error('Missing or insufficient permissions');};
    await f.F.ppieceRatesLoad();
    const err=f.F.ppieceRatesSectionHTML();_pcNeed(err,[/id="prate-err"/,/role="alert"/,/Retry/],'rate card with the read failing');
    // the dialogs, as the owner opens them
    o.W.prateAddOpen();
    const add=_pcModal(o);_pcNeed(add,[/New piece rate/,/prate-f-article/,/prate-f-unit/,/prate-f-rate/,/prate-f-from/,/prate-f-note/,/prate-go/],'new rate dialog');
    o.W.prateCancel();
    o.W.prateVoidOpen('r6');
    const vd=_pcModal(o);_pcNeed(vd,[/Void this rate/,/prate-v-reason/,/prate-vgo/,/GD005/],'void dialog');
    o.W.prateCancel();
    await o.W.prateRefOpen('E4');await o.settle();
    const rf=_pcModal(o);_pcNeed(rf,[/Reference income/,/prate-r-go/],'reference income dialog (weeks to average)');
    o.W.prateCancel();
    await o.W.prateRefOpen('E8');await o.settle();
    const rf2=_pcModal(o);_pcNeed(rf2,[/Reference income/,/prate-r-amount/,/prate-r-reason/],'reference income dialog (owner types a value)');
    o.W.prateCancel();
    // the employee form's piece fields and the profile lines
    const ownerForm=o.F.ppieceProfileFormHTML({_id:'E4',payType:'piece',cutMasterAlias:_PE_LONG});
    _pcNeed(ownerForm,[/id="ef-cutalias-wrap"/,/id="ef-cutalias"/,/prate-in/,/ef-cutalias-status/],'owner employee form fields');
    const mgrForm=m.F.ppieceProfileFormHTML({_id:'E4',payType:'piece',cutMasterAlias:'Master B'});
    _pcNeed(mgrForm,[/id="ef-cutalias-ro"/,/Only an owner can change this/],'manager employee form fields');
    const view='<div class="hrm-kv-grid">'+o.F.ppieceAliasViewHTML({cutMasterAlias:_PE_LONG})+'<div class="hrm-kv"><span class="k">Reference income</span><span class="v">'+o.F.ppieceReferenceViewHTML({_id:'E4',payType:'piece',referenceIncome:60000,referenceIncomeBasis:'auto8',referenceIncomeWeeks:6})+'</span></div></div>';
    _pcNeed(view,[/Cutting master name/,/emp-refincome-text/,/prate-ref-btn/],'profile alias and reference lines');
    const wrapForm=h=>'<div class="card" style="max-width:520px;padding:14px"><div class="grid2" style="display:grid;grid-template-columns:minmax(0,1fr);gap:10px">'+h+'</div></div>';
    return'<i data-hrm-fields="1" hidden></i>'+card+'<hr>'+mcard+'<hr>'+empty+'<hr>'+err+'<hr>'+_hrmPayWrap(add)+_hrmPayWrap(vd)+_hrmPayWrap(rf)+_hrmPayWrap(rf2)+'<hr>'+wrapForm(ownerForm)+'<hr>'+wrapForm(mgrForm)+'<hr>'+view;
  },
  // Payroll Phase E: the PIECE PAYSLIP (js/payslip-screen.js over js/payroll-individual.js's writers; the slips are made by the REAL writers). One person, one week:
  // a preview with TWO lines (a piece rate and a dozen rate, one with a long hostile article code), the gate passes expanded under each line, a pass with no rate
  // ("not paid"), passes not counted (a cancelled PO, a bad quantity), two rates sharing a start day, the "changed since it was paid" suggestion (an earlier week was
  // paid, then a pass was edited), the owner's adjustment fields; then the same week SAVED with an adjustment, then as MUSTAFA (read-only, no fields), then a person with
  // no passes at all. A person's name with markup in it must stay text.
  'piece pay — the piece payslip (preview, passes, unrated, attention, rate tie, since paid, adjustment, read-only)':async()=>{
    const GP=(id,day,qty,x)=>Object.assign({id,gpType:'fabric',cutMaster:'Master B',date:day,cutQty:qty,articleCode:'GST001',poId:'PO-101',ts:Date.parse(day+'T05:00:00Z')},x||{});
    const R=(art,paisa,unit,eff,n)=>({operation:'cutting',articleCode:art,unit,ratePaisa:paisa,effectiveFrom:eff,status:'active',createdAt:1000+n,createdBy:'afnan',createdByName:'Owner One',note:''});
    const LONGART='GHZ0042-LONG-CODE-ARTICLE';
    const NAME='Employee D <b>Piece</b> Rate With A Very Long Display Name That Has To Wrap Inside The Payslip Header';
    const seed={
      'employees/E4':{name:NAME,username:'user-e4',designation:'Cutter',department:'Cutting',paygrade:'P3',basicSalary:0,status:'active',k40UserId:'',payCycle:'weekly',advanceBalance:0,loanBalance:0,
        loanMonthlyDeduction:0,purchasingDeduction:0,payType:'piece',joinDate:'2025-01-01',cutMasterAlias:'Master B'},
      'employees/E9':{name:'Employee I No Passes',username:'user-e9',designation:'Cutter',department:'Cutting',paygrade:'P1',basicSalary:0,status:'active',k40UserId:'',payCycle:'weekly',advanceBalance:0,
        loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0,payType:'piece',joinDate:'2025-01-01',cutMasterAlias:'Master Z'},
      'pay_rates/r1':R('GST001',200,'piece','2026-11-01',1),'pay_rates/r2':R('GD005',3000,'dozen','2026-11-01',2),'pay_rates/r3':R('GD005',3100,'dozen','2026-11-01',3),
      ['pay_rates/r4']:R(LONGART,1999,'piece','2026-11-01',4),
      'pos/PO-101':{poStatus:'in_production',currentStage:'cutting',code:'GST001',cutQty:{M:100},cutAt:'2026-12-02T10:00:00'},
      'pos/PO-103':{poStatus:'cancelled',currentStage:'cutting',code:'GST001'}
    };
    const passes=[GP('GP-0','2026-11-24',50),                                                    // the week that is paid first
      GP('GP-1','2026-12-01',100),GP('GP-2','2026-12-02',36,{articleCode:'GD005',poId:'PO-102'}),GP('GP-3','2026-12-03',40,{articleCode:LONGART,poId:'PO-<script>x</script>'}),
      GP('GP-4','2026-12-04',12,{articleCode:'GX999',poId:'PO-104'}),                            // no rate in force
      GP('GP-5','2026-12-04',30,{poId:'PO-103'}),                                                 // a cancelled PO
      GP('GP-6','2026-12-05','abc',{poId:'PO-105'})];                                             // a bad quantity
    passes.forEach(g=>{const c=Object.assign({},g);delete c.id;seed['gatepasses/'+g.id]=c;});
    const files=_PC_FILES.concat(['js/piece-core.js','js/piece-rates.js']);
    const x=await _pcApp({page:'hrm-payroll',files,seed});
    x.F.hrmPolicies.payrollStartDate='2026-11-23';
    const E4=x.F.allEmployees.find(e=>e._id==='E4');Object.assign(E4,seed['employees/E4']);
    x.F.allEmployees.push(Object.assign({_id:'E9',id:'E9'},seed['employees/E9']));
    const reload=()=>{x.F.allPayslips.length=0;x.db.ids('payslips').forEach(id=>x.F.allPayslips.push(Object.assign({_id:id},x.db.get('payslips/'+id))));};
    // the first week is saved, approved and PAID (the real writers), then one of its passes is edited
    const r0=await x.F.pindSaveSlip('E4','2026-11-23',{},{approve:true});
    if(!r0||!r0.ok)throw new Error('the paid piece week was not saved: '+JSON.stringify(r0&&(r0.message||r0.code)));
    reload();
    const p0=await x.F.pindMarkPaid('weekly_2026-11-23_E4',{paidOn:'2026-12-02',handedOverBy:'Cashier One'});
    if(!p0||!p0.ok)throw new Error('the piece week was not marked paid: '+JSON.stringify(p0&&(p0.message||p0.code)));
    x.db.put('gatepasses/GP-0',Object.assign({},x.db.get('gatepasses/GP-0'),{cutQty:65}));
    reload();
    const a=await _pbSlip(x,'','E4','2026-11-30');                                              // the PREVIEW, owner, with the adjustment fields
    _pcNeed(a,[/ps-piece-basis/,/ps-piece-line-0/,/ps-piece-line-1/,/ps-piece-passes-0/,/ps-piece-gross/,/ps-piece-unrated-0/,/ps-piece-attention/,/ps-piece-rate-tie/,/ps-piece-since/,
      /pslip-piece-adj/,/pslip-piece-adj-reason/,/Paid by piece/,/pslip-time-piece/,/GHZ0042-LONG-CODE-ARTICLE/,/&lt;b&gt;Piece&lt;\/b&gt;/],'piece payslip preview (owner)');
    if(/<b>Piece<\/b>|<script>x/.test(a))throw new Error('a name from data reached the piece payslip as markup');
    const sv=await x.F.pindSaveSlip('E4','2026-11-30',{pieceAdjustment:{amount:-150,reason:'two cut panels rejected and re-cut on the supplier\'s account, so the pay is reduced by an equal amount'}});
    if(!sv||!sv.ok)throw new Error('the piece draft with an adjustment was not saved: '+JSON.stringify(sv&&(sv.message||sv.code)));
    reload();
    const b=await _pbSlip(x,'weekly_2026-11-30_E4','E4','2026-11-30');
    _pcNeed(b,[/ps-piece-adj/,/Adjustment/,/Reason:/,/ps-piece-line-0/],'saved piece payslip with an adjustment');
    const sess=x.F.session;
    x.F.session=Object.assign({},sess,{u:'mustafa',name:'Manager One',role:'manager',email:'mustafa@groovy.op'});
    const c=await _pbSlip(x,'weekly_2026-11-30_E4','E4','2026-11-30');                          // the same slip as MUSTAFA: no adjustment fields
    _pcNeed(c,[/ps-piece-adj/,/ps-piece-line-0/],'piece payslip (manager)');
    if(/pslip-piece-adj-reason|pslip-piece-adj"/.test(c))throw new Error('Mustafa is offered the owner-only adjustment fields');
    x.F.session=sess;
    const d=await _pbSlip(x,'','E9','2026-11-30');                                              // a week with no passes at all
    _pcNeed(d,[/ps-piece-empty/,/No gate passes were found for this week/,/Paid by piece/],'piece payslip with no passes');
    return{html:'<i data-hrm-fields="1" hidden></i>'+a+b+c+d};
  },
  // Payroll Phase D: Employee Purchases, the Record form as UMAIR sees it (the fulfilment page's Purchases section). State A: an article picked, an employee picked,
  // the quote ("List price / Staff discount / Employee pays", never the grade), hits with every stock warning (7 in stock, out of stock, oversold, unknown) and a long
  // title. State B: a stale snapshot, no article picked, employee suggestions with a long name and department, and a refusal shown. State C: the read errors
  // (articles, directory, discount) with their Retry buttons, and "no article matches".
  'employee purchases — the Record form (Umair)':()=>{
    const app=_pbuyApp('umair');
    _pbuySeedForm(app);
    app.run("_pbuy.form=Object.assign(_pbuyNewForm(),{variantId:'101',q:'tee',qty:'2',empId:'e1',note:'for his brother'});_pbuy.hits=pbuySearch(_pbuy.prod.rows,'tee');1");
    const a=_pbuyPage(app);
    _pbuyNeed(a,[/pbuy-hit/,/Out of stock in Shopify/,/Oversold in Shopify/,/Stock unknown/,/Staff discount 15 %/,/Employee pays/,/Record purchase/,/Employee A/],'Record form (picked)');
    if(/P3/.test(a.replace(/GST001|GHZ004/g,'')))throw new Error('the grade P3 is on the Record form: the recorder must never see a grade');
    _pbuySeedForm(app,{snapAgeH:40});
    app.run("_pbuy.form=Object.assign(_pbuyNewForm(),{q:'hood',qty:'1',empQ:'employee'});_pbuy.hits=pbuySearch(_pbuy.prod.rows,'hood');_pbuy.ehits=_pbuy.dir.rows.slice();"
      +"_pbuy.msg={kind:'err',text:'The price changed while you were recording: the article now costs Rs 3,490. Pick it again to see the new price.'};1");
    const b=_pbuyPage(app);
    _pbuyNeed(b,[/Stock \d+ (h|days) old/,/Stitching And Finishing/,/pbuy-err/],'Record form (stale stock, suggestions, refusal)');
    _pbuySeedForm(app);
    app.run("_pbuy.prod.state='error';_pbuy.prod.err='shopify_products: could not be read or written — republish firestore.rules from the repo file (the Phase D block), then retry.';"
      +"_pbuy.dir={state:'error',rows:null,err:'staff_directory: failed (offline).'};_pbuy.ladder={state:'none',ladder:null,err:'The staff discount list has not been published yet.'};"
      +"_pbuy.form=Object.assign(_pbuyNewForm(),{q:'zzz'});1");
    const c=_pbuyInner(app);
    _pbuyNeed(c,[/could not be read/,/Retry/],'Record form (read errors)');
    _pbuySeedForm(app);
    app.run("_pbuy.form=Object.assign(_pbuyNewForm(),{q:'zzzz'});_pbuy.hits=[];_pbuy.ehits=[];1");
    const d=_pbuyPage(app);
    _pbuyNeed(d,[/No article matches/],'Record form (no hit)');
    return Promise.resolve('<i data-hrm-fields="1" hidden></i>'+a+'<hr>'+b+'<hr>'+c+'<hr>'+d);
  },
  // Employee purchases fix round (Dec 2026): the EMPLOYEE PICKER as Umair sees it: the whole active directory in a scrolling list with its "N of M staff" count line,
  // people without a grade shown DISABLED with the reason (one with a very long name), the exclusion lines (no grade, former staff, a small directory), a search
  // with a match count and a "nobody matches" line, the Price step saying WHY (no grade) and the reason written under the disabled Record button.
  'employee purchases — the employee picker, disabled rows and reasons':()=>{
    const app=_pbuyApp('umair');
    _pbuySeedForm(app);
    const D=(id,name,dep,des,g,act)=>({employeeId:id,name,department:dep,designation:des,grade:g,active:act!==false});
    const dir=[D('p1','Alamgir Hussain','Cutting','Master Cutting','P2'),D('p2','Muhammad Kashif','Operations','Cutting Incharge','P3'),D('p3','Abdul Hameed','Stitching','Operator','P1'),
      D('p4','Ghulam Mustafa Khan','Packing','Packer','P4'),D('p5','Ayan Farhan','Store','Helper',''),
      D('p6','Zainab With A Very Long Name That Has To Wrap Onto Several Lines Of The Disabled Row Without Pushing Anything Sideways','Stitching And Finishing Department Of The Main Factory','Senior Quality Controller (Night Shift)','Grade 3'),
      D('p7','Former Person','Ops','Packer','P3',false),D('p8','Daniyal Tufail','Marketing','Lead','P5')];
    for(let i=0;i<8;i++)dir.push(D('q'+i,'Staff Member '+String.fromCharCode(65+i),'Ops','Packer','P3'));
    app.run("_pbuy.dir={state:'ok',rows:"+JSON.stringify(dir)+",err:''};_pbuy.form=Object.assign(_pbuyNewForm(),{variantId:'101',qty:'1',empQ:''});1");
    const a=_pbuyPage(app);
    _pbuyNeed(a,[/pbuy-count/,/15 of 15 staff/,/pbuy-hit-off/,/disabled/,/No grade set, so no staff price/,/2 staff have no grade, so no staff price/,/1 former employee is not listed/,/Pick an employee/,/Record purchase is off/],'employee picker (everyone)');
    app.run("_pbuy.form=Object.assign(_pbuyNewForm(),{variantId:'101',qty:'1',empQ:'h'});1");
    const b=_pbuyPage(app);
    _pbuyNeed(b,[/of 15 staff match “h”/,/Hameed/],'employee picker (searched)');
    app.run("_pbuy.form=Object.assign(_pbuyNewForm(),{variantId:'101',qty:'1',empQ:'zzzz'});1");
    const c=_pbuyPage(app);
    _pbuyNeed(c,[/Nobody matches “zzzz”/,/0 of 15 staff match/],'employee picker (no match)');
    app.run("_pbuy.form=Object.assign(_pbuyNewForm(),{variantId:'101',qty:'2',empId:'p6'});1");
    const d=_pbuyPage(app);
    _pbuyNeed(d,[/has no grade set, so no staff price: set it in Employees &gt; Pay structure|has no grade set, so no staff price: set it in Employees > Pay structure/,/Record purchase is off/],'price step without a grade');
    app.run("_pbuy.dir={state:'ok',rows:"+JSON.stringify(dir.slice(0,3))+",err:''};_pbuy.form=Object.assign(_pbuyNewForm(),{variantId:'101',qty:'1',empQ:''});1");
    const e=_pbuyPage(app);
    _pbuyNeed(e,[/has only 3 people/,/Rebuild staff directory/],'a small directory');
    return Promise.resolve('<i data-hrm-fields="1" hidden></i>'+a+'<hr>'+b+'<hr>'+c+'<hr>'+d+'<hr>'+e);
  },
  // ...the Recent tab as an OWNER: every status chip, a credit open and one applied, the "Put stock back in ERP" chip, a long name wrapped, the leavers' warning, the
  // offline-copy and capped warnings, the Void box open on a purchase (with the credit text for a billed one), a refused read, and an empty list.
  'employee purchases — Recent purchases (owner)':()=>{
    const app=_pbuyApp('afnan');
    _pbuySeedForm(app);
    const rows=_pbuyRows();
    _pbuySeedList(app,rows,{fromCache:true,truncated:true});
    app.run("_pbuy.tab='recent';_pbuy.dir.rows=_pbuy.dir.rows.concat([{employeeId:'e9',name:'Employee Z Former',department:'Packing',designation:'Packer',grade:'P1',active:false}]);1");
    const a=_pbuyPage(app);
    _pbuyNeed(a,[/Waiting for payslip/,/On payslip/,/Void<\/span>/,/Credit .*open/,/Credit .*applied/,/Put stock back in ERP/,/Staff who left/,/offline copy/,/Only the newest/,/Void…/],'Recent (owner)');
    _pbuySeedList(app,rows);
    app.run("_pbuy.voidId="+JSON.stringify(rows[2]._id)+";_pbuy.voidReason='returned by the employee, unworn — a long reason that has to wrap inside the box without pushing anything off the card';1");
    const b=_pbuyPage(app);
    _pbuyNeed(b,[/already on a payslip/,/pbuy-void-reason/,/Void this purchase/],'Recent (void box, billed)');
    app.run("_pbuy.voidId="+JSON.stringify(rows[0]._id)+";1");
    const b2=_pbuyPage(app);
    _pbuyNeed(b2,[/has not been billed yet/],'Recent (void box, not billed)');
    app.run("_pbuy.voidId='';_pbuy.list={state:'error',rows:[],err:'employee_purchases: could not be read or written — republish firestore.rules from the repo file (the Phase D block), then retry.',truncated:false,fromCache:false,at:Date.now()};1");
    const c=_pbuyInner(app);
    _pbuyNeed(c,[/could not be read/,/Retry/],'Recent (read error)');
    _pbuySeedList(app,[]);
    const d=_pbuyPage(app);
    _pbuyNeed(d,[/No purchases recorded yet/],'Recent (empty)');
    return Promise.resolve('<i data-hrm-fields="1" hidden></i>'+a+'<hr>'+b+'<hr>'+b2+'<hr>'+c+'<hr>'+d);
  },
  // ...the ERP stock tab: as an OWNER (the red "not confirmed for more than 2 days" banner, the to-do list with an overdue one, the put-back list), as UMAIR (the same lists
  // with the Done in ERP buttons) and as MUSTAFA (a read-only note: he sees the lists but cannot confirm).
  'employee purchases — ERP stock lists and the overdue banner':()=>{
    const rows=_pbuyRows();
    const out=['afnan','umair','mustafa'].map(who=>{
      const app=_pbuyApp(who);
      _pbuySeedForm(app);
      _pbuySeedList(app,rows);
      app.run("_pbuy.tab='erp';1");
      const h=_pbuyPage(app);
      _pbuyNeed(h,[/Stock to deduct in the ERP/,/Stock to put back in the ERP/,/pbuy-rowc/],'ERP stock ('+who+')');
      if(who==='afnan')_pbuyNeed(h,[/not been confirmed in the ERP for more than 2 days/,/window\.pbuyErpDone/,/window\.pbuyErpBack/],'ERP stock (owner)');
      if(who==='umair')_pbuyNeed(h,[/window\.pbuyErpDone/],'ERP stock (Umair)');
      if(who==='mustafa'){_pbuyNeed(h,[/read-only view/],'ERP stock (Mustafa)');if(/window\.pbuyErp(Done|Back)/.test(h))throw new Error('Mustafa is offered a Done in ERP button: only Umair and the owners confirm');}
      return h;
    });
    return Promise.resolve('<i data-hrm-fields="1" hidden></i>'+out.join('<hr>'));
  },
  // Payroll Phase D (D15 / D16): Inventory Intel as the FULFILMENT role (Umair): units only. The tab bar (no Weekly Close / Advanced / Ignored), Today, Needs Attention
  // (a row opened: its situation view), the Articles explorer and the SKU table. NOT ONE rupee figure or revenue word is drawn; the same seed as an owner draws them.
  'inventory intel — as the fulfilment role (units only, no money)':()=>{
    const mkApp=(role,u)=>{const app=loadApp({files:['js/shopify.js'],session:{uid:'u9',u,name:u,role},globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});_naSeed(app);return app;};
    const reset='_siNaSel="";_siNaBand="";_siNaFilter="all";_siNaWatchOpen=true;_siNaShow={critical:true,act:true,watch:true};_siAxOvSit="";_siAxModeSel="overview";_siAxSel="";_siAxCmp=[];';
    const MONEY=/PKR|\bRs[ .\d]|[Rr]evenue|[Cc]ash tied|at stake|[Ii]nventory [Vv]alue/;
    const app=mkApp('fulfillment','umair'),own=mkApp('owner','afnan');
    const draw=(a,sec,sub)=>{a.run(reset+'_siSection='+JSON.stringify(sec)+';_siSub='+JSON.stringify(sub||'')+';1');return a.run('_siTabBar()+_siRenderSection(_siComputeMetrics(),_siComputeSkuTable())');};
    let html='';
    [['today',''],['attention',''],['articles',''],['skutable',''],['today','weekly'],['today','advanced'],['today','ignored']].forEach(([sec,sub])=>{
      const h=draw(app,sec,sub);
      if(MONEY.test(h))throw new Error('the fulfilment role is shown money on '+sec+(sub?' / '+sub:'')+': '+(MONEY.exec(h)||[''])[0]);
      html+='<div id="si-content" class="si-ful-frag">'+h+'</div>';
    });
    // a Needs Attention row opened: its situation view
    app.run(reset+'_siSection="attention"');
    const code=app.run('(()=>{const i=_siNaState().issues[0];return i?i.code:"";})()');
    if(code){app.run('_siNaSel='+JSON.stringify(code));const h=app.run('_siNaSectionHtml()');if(MONEY.test(h))throw new Error('the fulfilment role is shown money in a situation view: '+(MONEY.exec(h)||[''])[0]);html+='<div id="si-content">'+h+'</div>';}
    if(!MONEY.test(draw(own,'today',''))&&!MONEY.test(draw(own,'attention','')))throw new Error('the owner view of the same seed shows no money: this fragment would prove nothing');
    return Promise.resolve(html);
  },
  // Phase A (Dec 2026), the duplicate-record cleanup tool (js/hrm-cleanup.js): the modal's three steps. The real module over ph-dom.js; the plan is the
  // real hclPlan over a fake snapshot. States: the dry run with its counts, the lists and the confirm step (button off); the confirm step with the
  // phrase typed exactly (button on); a read that failed ("Cannot decide", no confirm step); and a run that stopped, with its skipped list.
  'hrm — Clean up duplicate records: dry run, confirm step, a failed read and a finished run':async()=>{
    const domkit=require('./ph-dom');
    const app=loadApp({files:['js/hrm-cleanup.js'],currentPage:'hrm-employees',session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'}});
    const dom=domkit.install(app.ctx);
    const rm=app.ctx.document.createElement;
    app.ctx.document.createElement=t=>{const n=rm(t);n.remove=function(){if(this.parentNode)this.parentNode.removeChild(this);};return n;};
    const snap=_paCleanSnapshot();
    app.ctx.__snap=snap;
    app.run("window.hclOpen();_hclS.snapshot=__snap;_hclS.exportInfo={name:'groovy-employees-export-2026-12-10-1300-PKT.json',hash:'1a2b3c4d5e6f7',count:__snap.cols.employees.length,saved:true};"
      +"_hclS.plan=hclPlan(__snap);_hclS.note='Dry run done. Nothing has been changed.';_hclRender()");
    const n=app.run('_hclS.plan.deletable.length');
    if(!(n>0&&app.run('_hclS.plan.refused.length')>0))throw new Error('the cleanup fixture must have deletable and refused records, got '+n);
    const grab=()=>_paCard(dom,'hcl-back').replace(/<details class="hcl-list">/g,'<details class="hcl-list" open>');   // the lists are drawn open: closed, their rows are not laid out and nothing measures them
    const a=grab();
    app.run('_hclS.phrase=hclPhrase(_hclS.plan.deletable.length);_hclRender()');
    const b=grab();
    const bad=_paCleanSnapshot();bad.failed=[{col:'payslips',message:'answered from this device\'s offline copy, not the server'}];delete bad.cols.payslips;
    app.ctx.__bad=bad;
    app.run("_hclS.snapshot=__bad;_hclS.plan=hclPlan(__bad);_hclS.phrase='';_hclS.note='Exported — but payslips could not be read, so the next step cannot decide anything.';_hclRender()");
    const c=grab();
    app.run("_hclS.plan=null;_hclS.snapshot=null;_hclS.exportInfo=null;_hclS.note='';_hclS.result={ok:false,code:'stopped',message:'Stopped after 1 of 2 chunks: the second chunk was refused (permission). 100 deleted.',"
      +"deleted:[],skipped:[{id:'CPY0000000000000000P3',reason:'changed since the export (a person edited it)'},{id:'CPY0000000000000000Q1',reason:'its keeper is no longer there'}],directoryFailed:2,receipt:{}};_hclRender()");
    const d=grab();
    return'<i data-hrm-fields="1" hidden></i>'+a+b+c+d;
  },
  // Phase A (Dec 2026), the staff-directory rebuild (js/staff-directory.js): the owners' modal as it opens (with the "could not be updated this session"
  // line), after a Check (the seven count lines and "Apply 7 changes" on), and when a batch was refused (the red status). The real module over ph-dom.js.
  'hrm — Rebuild staff directory: the dialog, after a check and after a refused batch':async()=>{
    const domkit=require('./ph-dom');
    const app=loadApp({files:['js/staff-directory.js'],currentPage:'hrm-employees',session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'}});
    const dom=domkit.install(app.ctx);
    const rm=app.ctx.document.createElement;
    app.ctx.document.createElement=t=>{const n=rm(t);n.remove=function(){if(this.parentNode)this.parentNode.removeChild(this);};return n;};
    app.run("sdStale.add('E1');sdStale.add('E2');window.sdRebuildOpen()");
    const grab=()=>_paCard(dom,'sd-modal-back');
    const a=grab();
    app.run("_sdRbPaint({counts:{missing:3,drift:2,deactivate:1,orphans:1,unchanged:40,inactiveNoEntry:12,skipped:1}});_sdRb.btnApply.disabled=false;_sdRb.btnApply.textContent='Apply 7 changes';"
      +"_sdRbSay('Checked. Nothing has been written yet.')");
    const b=grab();
    app.run("_sdRbSay('Stopped at batch 2 of 3: Missing or insufficient permissions. Nothing after it was written. (10 written, 0 removed so far.)',true)");
    const c=grab();
    return'<i data-hrm-fields="1" hidden></i>'+a+b+c;
  },
  // Phase A (Dec 2026), the Employees page: the owners' two buttons ("Clean up duplicate records", "Rebuild staff directory") beside + Add Employee, under
  // the duplicate banner, as afnan — and as Mustafa (a manager), who must see neither. The real hrm.js with the cleanup and directory modules loaded so the
  // buttons exist. The grid of employees is the app's own.
  'hrm — Employees page: the owner buttons beside Add Employee':()=>{
    const emp=(id,name,u,x)=>Object.assign({_id:id,id,name,username:u,designation:'Packer',department:'Operations',paygrade:'P1',basicSalary:25000,joinDate:'2025-01-15',status:'active',
      k40UserId:'',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0,payCycle:'monthly'},x||{});
    const emps=[emp('E1','Fake Alpha Clerk','e1'),emp('E2','Fake Bravo Packer With A Rather Long Name To Wrap Onto Two Lines','e2'),emp('E3','Fake Bravo Packer With A Rather Long Name To Wrap Onto Two Lines','e2',{status:'inactive'})];
    const make=(u,role)=>loadApp({files:['js/hrm.js','js/hrm-cleanup.js','js/staff-directory.js'],currentPage:'hrm-employees',session:{uid:'u1',u,name:u,role,email:u+'@groovy.op'},
      globals:{hrmPolicies:null,_icon:()=> '',allEmployees:emps,allPayslips:[],hrmDataLoaded:true,_empFilterQ:'',_empFilterDept:'',_empFilterPay:'',_empFilterPending:false}}).run('renderHRMEmployeesPage()');
    return Promise.resolve('<i data-hrm-fields="1" hidden></i>'+make('afnan','owner')+'<hr>'+make('mustafa','manager'));
  },
  'gate pass — returnability: come-back choice, not outstanding, Not tracked and the manager panel':()=>{
    const mk=(id,o)=>Object.assign({id,ts:Number(id.slice(3)),gpType:'garments',gpReason:'other',expectReturn:false,purpose:'DYING',dest:'FebKnit',article:'GST077 — tinted blue trousers with a rather long article name to wrap',totalUnits:120,date:'2026-08-31',items:[]},o||{});
    const passes=[mk('GP-300'),mk('GP-301',{purpose:'Embroidery'}),mk('GP-310',{expectReturn:true,gpReason:'process',purpose:'wash'}),mk('GP-311',{expectReturn:false,returnStatus:'Complete'})];
    const app=loadApp({files:['js/gatepass.js'],currentPage:'gate-pass',session:{uid:'u1',u:'abbas',name:'Abbas',role:'worker',email:'abbas@groovy.op'},
      globals:{allPasses:passes,allReturns:[{gpNum:'GP-311',returnedQty:120,unit:'pcs'}],allGPEditRequests:[],allFabricInventory:[],gpActiveTab:'returns',gpPage:1,loadData:async()=>{}}});
    app.run("_gpType='garments';_gpWillBack='yes';_gpReason='process';_gpRenderReasonChips()");
    const chips='<div class="card"><div class="field"><label>Will this come back? *</label><div style="display:flex;gap:6px;flex-wrap:wrap">'+app.el('gp-willback-chips').innerHTML+'</div></div><div class="field"><label>Reason *</label><div style="display:flex;gap:6px;flex-wrap:wrap">'+app.el('gp-reason-chips').innerHTML+'</div></div></div>';
    app.run("_gpRetFind='GP-300';_gpNtOpen=true;_gpAct={id:'GP-300',kind:'close',err:'Write the reason (at least 3 characters).'};_gpRenderOutstanding()");
    const host=app.el('gp-outstanding').innerHTML,notout=app.el('gp-notout').innerHTML,nt=app.el('gp-nottracked').innerHTML;
    app.run("_gpRetFind='';_gpAct={id:'GP-310',kind:'close',err:''};_gpRenderOutstanding()");
    const host2=app.el('gp-outstanding').innerHTML;
    [['Will come back',chips],['Will not come back',chips],['Not outstanding',notout],['Reason is Other, not tracked',notout],['Track return',notout],['gp-nt-row',nt],['Embroidery',nt],['gp-act-panel',notout+nt+host2],['Confirm: close short',host2],['at least 3 characters',notout+nt]].forEach(([w,h])=>{if(h.indexOf(w)<0)throw new Error('gate pass returnability fragment: markup lacks "'+w+'"');});
    return Promise.resolve(chips+'<div class="card"><div class="card-title">Outstanding</div>'+host2+'<div>'+notout+'</div></div><div class="card"><div class="card-title">Not tracked</div>'+nt+'</div>');
  },
  // Gate Pass Stage 5 (Dec 2026): the freshness line under the title in every state it can be in (young, ten minutes old, a failed refresh
  // that kept its copy, never loaded and failed, offline, refreshing, an error text full of markup) and the "Show more" row under a paged list.
  // The real js/gatepass.js + js/gp-load.js render it; each state is stacked in its own page head, as the page draws it.
  'gate pass — freshness line: every state, and the Show more row':()=>{
    const t0=2e12;
    const mk=(o)=>loadApp({files:['js/gatepass.js','js/gp-load.js'],currentPage:'gatepass',session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'},
      globals:Object.assign({allPasses:[],allReturns:[],allGPEditRequests:[],allFabricInventory:[],gpActiveTab:'returns',gpPage:1,loadData:async()=>{},_posLoadAt:t0,_posLoadFailed:[]},o||{})});
    const head=(h)=>'<div class="page-head"><div class="page-title">Gate Pass</div><div id="gp-fresh" class="gpl-fresh">'+h+'</div></div>';
    const a=mk();
    const states=[
      a.run('gplStripHtml('+(t0+4*60000)+')'),
      a.run('gplStripHtml('+(t0+14*60000)+')'),
      (a.run("_gpl.returns.err='returns did not answer in 20 s'"),a.run('gplStripHtml('+(t0+3*60000)+')')),
      (a.run("_gpl.returns.err='<img src=x onerror=alert(1)> and a very long reason that has to wrap on a narrow phone screen without pushing the Retry button out'"),a.run('gplStripHtml('+(t0+3*60000)+')')),
      (a.run("_gpl.returns.err='';_gpl.offline=true"),a.run('gplStripHtml('+(t0+60000)+')')),
      (a.run("_gpl.offline=false;_gpl.busy=Promise.resolve()"),a.run('gplStripHtml('+(t0+60000)+')'))
    ];
    a.run('_gpl.busy=null');
    const b=mk({_posLoadAt:null,_posLoadFailed:['gatepasses','returns']});
    states.push(b.run('gplStripHtml(5)'));
    ['Updated','Data is 14 min old','Could not refresh returns','Showing the copy from','Offline. Showing the copy','Refreshing','Could not read gatepasses and returns','&lt;img'].forEach((w,i)=>{if(states.join('').indexOf(w)<0)throw new Error('gate pass freshness fragment: markup lacks "'+w+'"');});
    const c=loadApp({files:['js/gatepass.js','js/gp-load.js'],currentPage:'gatepass',session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'},
      globals:{allPasses:[],allReturns:[],allGPEditRequests:[],allFabricInventory:[],gpActiveTab:'returns',gpPage:1,loadData:async()=>{}}});
    for(let i=0;i<60;i++)c.ctx.allPasses.push({id:'GP-'+(200+i),ts:2e12-i,gpType:'garments',gpReason:'process',expectReturn:true,totalUnits:100,items:[],article:'Art '+i,dest:'FebKnit',date:'2026-11-12'});
    c.run("window.switchGPTab('returns')");
    const more=c.el('gp-outstanding').innerHTML;
    if(more.indexOf('Show more (10 more of 60)')<0)throw new Error('gate pass freshness fragment: the Show more row is missing');
    const tail=more.slice(more.lastIndexOf('<div style="text-align:center'));
    return Promise.resolve(states.map(head).join('<hr>')+'<div class="card"><div class="card-title">Outstanding</div>'+tail+'</div>');
  },
  // Gate Pass Stage 4 (Dec 2026): the Returns tab as an owner sees it: a live return, a voided one (struck through, who/when/why), an edited one, an OLD-shape entry
  // that contradicts its pass (the "Unverified old entry" marker) and one that fits; the record-return card with its "Too much" preview; the Edit and Void dialogs;
  // and the load-error card with Retry. The real module. Each part throws if its markup lacks what it measures, so none can pass on an empty page.
  'gate pass — returns: history with void and old entries, record sheet, edit and void dialogs, load error':()=>{
    const long='GST077 — tinted blue trousers with a rather long article name that has to wrap inside the row on a phone';
    const gp=(id,o)=>Object.assign({id,ts:Number(id.slice(3)),gpType:'garments',gpReason:'process',expectReturn:true,dest:'FebKnit Dyers and Finishers',article:long,totalUnits:100,date:'2026-10-01',items:[]},o||{});
    const passes=[gp('GP-410'),gp('GP-411',{totalUnits:50,expectReturn:false}),gp('GP-412',{totalUnits:0,expectReturn:false})];
    const r=(id,gpn,q,o)=>Object.assign({id,ts:Number(id.slice(4))*10,gpNum:gpn,vendor:'FebKnit Dyers and Finishers',article:long,unit:'pcs',sentQty:100,returnedQty:q,cumulative:q,shortage:100-q,status:'Partial',date:'2026-10-05',receivedBy:'Abbas'},o||{});
    const returns=[r('RET-030','GP-410',40),
      r('RET-031','GP-410',20,{voided:{at:1790000000000,by:'afnan',byName:'Afnan',reason:'entered twice by mistake, the same load was counted on both days'}}),
      r('RET-032','GP-410',10,{log:[{action:'edit',at:1,by:'afnan'}],rev:1}),
      {id:'RET-001',gpNum:'GP-411',returnedQty:80,sentQty:50,status:'Complete',date:'2026-04-20',receivedBy:'Abbas',ts:5,vendor:'Old Dyer',article:'Tee'},
      {id:'RET-002',gpNum:'GP-412',returnedQty:207,sentQty:0,status:'Overage',date:'2026-05-20',receivedBy:'Abbas',ts:6,vendor:'Old Dyer',article:'Hoodie'},
      {id:'RET-003',gpNum:'GP-999',returnedQty:5,sentQty:5,status:'Complete',date:'2026-05-21',receivedBy:'Abbas',ts:7,vendor:'Ghost',article:'?'}];
    const mk=(u,role,o)=>{
      const app=loadApp({files:['js/gatepass.js'],currentPage:'gate-pass',session:{uid:'u1',u,name:u,role,email:u+'@groovy.op'},
        globals:Object.assign({allPasses:passes.map(x=>JSON.parse(JSON.stringify(x))),allReturns:returns.map(x=>JSON.parse(JSON.stringify(x))),allGPEditRequests:[],allFabricInventory:[],allFabricMovements:[],gpActiveTab:'returns',gpPage:1,loadData:async()=>{}},o||{})});
      return app;
    };
    const owner=mk('afnan','owner'),mustafa=mk('mustafa','manager');
    const made=[];const ce=owner.ctx.document.createElement.bind(owner.ctx.document);owner.ctx.document.createElement=t=>{const n=ce(t);made.push(n);return n;};
    owner.ctx.document.getElementById('gp-ret-form-card').scrollIntoView=()=>{};
    owner.run('renderReturnsList()');const hist=owner.el('ret-list-body').innerHTML;
    mustafa.run('renderReturnsList()');const hist2=mustafa.el('ret-list-body').innerHTML;
    owner.run('_gpRetSelGp="GP-410";window.gpPickReturn("GP-410");');
    owner.el('ret2-qty').value='80';owner.run('window.gpRetPreview()');
    const card=owner.el('gp-ret-form-card').innerHTML,prev=owner.el('ret2-preview').innerHTML;
    owner.run('window.gpRetEdit("RET-030")');const em=made.filter(n=>n.id==='hrm-modal-back').pop();
    owner.run('window.gpRetVoid("RET-030")');const vm=made.filter(n=>n.id==='hrm-modal-back').pop();
    const failed=mk('afnan','owner',{_posLoadFailed:['returns']});failed.run('renderReturnsList()');const err=failed.el('ret-list-body').innerHTML;
    [['gp-ret-void',hist],['gp-ret-edit',hist],['Voided by',hist],['line-through',hist],['Unverified old entry',hist],['more came back than was sent',hist],['the pass shows nothing sent',hist],
     ['names a pass that is not on file',hist],['Old entry, not counted',hist],['Edited',hist],['Only Afnan and Ammar can edit or void one',hist2],['Too much',prev],['Record return',card],
     ['Save changes',em&&em.innerHTML],['rete-reason',em&&em.innerHTML],['Void this return',vm&&vm.innerHTML],['retv-reason',vm&&vm.innerHTML],['gp-retry-btn',err],['Could not load returns',err]]
      .forEach(([w,h])=>{if(!h||h.indexOf(w)<0)throw new Error('gate pass returns fragment: markup lacks "'+w+'"');});
    const wrap=x=>'<div class="card" style="position:relative">'+x+'</div>';
    return Promise.resolve(wrap('<div class="card-title">Returns history (owner)</div>'+hist)+wrap('<div class="card-title">Returns history (not an owner)</div>'+hist2)+wrap(card)+wrap(em.innerHTML)+wrap(vm.innerHTML)+wrap(err));
  },
  // Gate Pass Stage 3 (Dec 2026): the edit sheet per kind of pass (garments with bundles, a fabric pass with its quantity locked and why, a fabric issue, the request
  // version), the Remove dialog with the owner's force box open, the pending-requests card (an edit, a stale edit, a removal, an old-shaped edit) and the registry rows
  // (a live one for a manager, one for a non-manager, and a VOID one struck through with who / when / why). The real module; each part throws if its markup lacks what it measures.
  'gate pass — edit sheet, remove dialog, requests card and a void row':()=>{
    const long='GST077 — tinted blue trousers with a rather long article name that has to wrap inside the row on a phone';
    const garm=(o)=>Object.assign({id:'GP-410',ts:410,gpType:'garments',gpReason:'process',expectReturn:true,expectedBack:'2026-10-30',dest:'FebKnit Dyers and Finishers',article:long,spec:'Navy / rib collar',date:'2026-10-01',time:'10:30',name:'Abbas',purpose:'Dyeing',
      items:[{size:'S',bundles:[10,10,10],bundleCount:3,units:30},{size:'M',bundles:[20,20],bundleCount:2,units:40},{size:'L',units:12,weight:2}],totalUnits:82,totalBundles:5,rev:3},o||{});
    const fab=(o)=>Object.assign({id:'GP-411',ts:411,gpType:'fabric',gpReason:'process',expectReturn:true,fabricType:'Jersey',fabricGsm:220,fabricColor:'Black',fabricUnit:'kg',fabricQty:50,rollsCount:2,rollCodes:['R1','R2'],dest:'Dyer',article:'Jersey 220 Black',spec:'lot 4',date:'2026-10-02',rev:1},o||{});
    const issue=(o)=>Object.assign({id:'GP-412',ts:412,gpType:'fabric',poId:'PO-7',fabricUnit:'kg',fabricQty:20,rollsCount:1,fabricType:'Jersey',fabricGsm:220,fabricColor:'Black',rollCodes:['R3'],fabrics:[{fabType:'Jersey',gsm:220,color:'Black',unit:'kg',rollCodes:['R3']}],article:'Jersey',dest:'Cutting',date:'2026-10-03',cutMaster:'Alam',rev:0},o||{});
    const voidp=garm({id:'GP-413',ts:413,article:long,voided:{at:1790000000000,by:'afnan',byName:'Afnan',reason:'issued twice by mistake, the same goods went out on both days'}});
    const reqs=[{id:'R1',type:'gp',action:'edit',kind:'edit',v:3,targetId:'GP-410',status:'pending',requestedBy:'uzaib',requestedByName:'Uzaib',targetRev:3,reason:'the colour on the pass is wrong, it is navy not blue',proposedData:{article:'GST077 navy',spec:'Navy'},currentData:{article:long,spec:'Navy / rib collar'},ts:1790000000000},
      {id:'R2',type:'gp',action:'edit',kind:'edit',v:3,targetId:'GP-414',status:'pending',requestedBy:'uzaib',requestedByName:'Uzaib',targetRev:1,reason:'dest typo',proposedData:{dest:'FebKnit'},currentData:{dest:'FebKnitt'},ts:1790000000001},
      {id:'R3',type:'gp',action:'delete',kind:'void',v:3,targetId:'GP-411',status:'pending',requestedBy:'uzaib',requestedByName:'Uzaib',targetRev:1,reason:'issued to the wrong dyer, a replacement pass was made',currentData:{id:'GP-411'},ts:1790000000002},
      {id:'R4',type:'gp',action:'edit',targetId:'GP-410',status:'pending',requestedBy:'uzaib',requestedByName:'Uzaib',reason:'old form',currentData:{article:long},proposedData:{article:'x',items:[{size:'S',units:1}]},ts:1790000000003}];
    const passes=[garm(),fab(),issue(),voidp,garm({id:'GP-414',dest:'FebKnitt',rev:5})];
    const mk=(u,role)=>loadApp({files:['js/gatepass.js','js/gp-edit.js'],currentPage:'gate-pass',session:{uid:'u-'+u,u,name:u,role,email:u+'@groovy.op'},
      globals:{allPasses:passes.map(x=>JSON.parse(JSON.stringify(x))),allReturns:[],allGPEditRequests:reqs.map(x=>JSON.parse(JSON.stringify(x))),allFabricInventory:[],gpActiveTab:'registry',gpPage:1,loadData:async()=>{}}});
    const owner=mk('afnan','owner'),worker=mk('uzaib','viewer');
    const sheets=[
      ['edit — garments (bundles and a unit-only row)',owner.run('gpeEditHtml('+JSON.stringify(passes[0])+',"direct")'),['Save changes','gpe-qbody','Bundles of size S','gpe-f-expectedBack','for="gpe-reason"']],
      ['edit — fabric pass (quantity locked)',owner.run('gpeEditHtml('+JSON.stringify(passes[1])+',"direct")'),['gpe-lockedrow','remove this pass and issue a new one']],
      ['edit — fabric issue (only purpose and notes)',owner.run('gpeEditHtml('+JSON.stringify(passes[2])+',"direct")'),['gpe-lockedall','Fabric page','id="gpe-f-notes"']],
      ['request an edit',worker.run('gpeEditHtml('+JSON.stringify(passes[0])+',"request")'),['Send request','Nothing changes until one of them approves']],
      ['remove — owner',owner.run('gpeRemoveHtml('+JSON.stringify(passes[1])+',"owner",{returns:0})'),['Remove this pass','struck through','gpe-force']],
      ['remove — a request',worker.run('gpeRemoveHtml('+JSON.stringify(passes[0])+',"request",{returns:2})'),['Send request','Void those first']]
    ];
    const force=sheets[4][1].replace(' hidden>','>').replace('<div id="gpe-force" class="gpe-forcebox">','<div id="gpe-force" class="gpe-forcebox"><div class="gpe-forcetext">Remove it anyway? The rolls R2 will NOT be put back into stock, and any weight drawn from them will not be restored. This is logged with the roll names.</div><button type="button" class="btn-outline gpe-danger gpe-force-btn">Remove anyway, rolls not restored</button>');
    sheets.forEach(([n,h,need])=>need.forEach(w=>{if(!h||h.indexOf(w)<0)throw new Error('gate pass stage 3 fragment ("'+n+'") lacks "'+w+'"');}));
    const card=mk('afnan','owner').run('gpeRequestsHtml()');
    ['Waiting for a decision','gpe-stale','Reject','Quantity changes in it are ignored','Remove','Sale: refused'].slice(0,5).forEach(w=>{if(card.indexOf(w)<0)throw new Error('gate pass stage 3 fragment: the requests card lacks "'+w+'"');});
    const rows=owner.run('allPasses.map(_gpPassRowHtml).join("")'),rows2=worker.run('allPasses.map(_gpPassRowHtml).join("")');
    [['gpe-void',rows],['gpe-chip-void',rows],['gpe-voidline',rows],['Delete for good',rows],['Remove',rows],['Request removal',rows2],['Request edit',rows2]].forEach(([w,h])=>{if(h.indexOf(w)<0)throw new Error('gate pass stage 3 fragment: the registry rows lack "'+w+'"');});
    const wrap=(t,x)=>'<div class="card" style="position:relative"><div class="card-title">'+t+'</div>'+x+'</div>';
    const modal=x=>'<div class="hrm-modal" style="position:static;margin:0 auto">'+x+'</div>';
    return Promise.resolve(sheets.slice(0,4).map(([n,h])=>wrap(n,modal(h))).join('')+wrap('remove — owner, force box open',modal(force))+wrap('remove — a request',modal(sheets[5][1]))+card+wrap('registry rows (owner)',rows)+wrap('registry rows (not a manager)',rows2));
  },
  // Gate Pass Stage 8 (Dec 2026): the Reports tab as a manager sees it (every section, a long hostile party name, more than 15 parties so "Show all" is drawn, the
  // custom period inputs, the Excel buttons and the party picker) and its two honest states (a failed read, a book with nothing in it). The real module.
  'gate pass — reports tab: every section, the failed-read alert and the empty book':()=>{
    const mkApp=(passes,returns,o)=>{
      const a=loadApp({files:['js/ph-core.js','js/gp-core.js','js/gatepass.js','js/gp-reports.js'],currentPage:'gatepass',session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'},
        globals:Object.assign({allPasses:[],allReturns:[],allGPEditRequests:[],allFabricInventory:[],allHRMNotifs:[],gpActiveTab:'reports',gpPage:1,loadData:async()=>{},_posLoadFailed:[]},o||{})});
      passes.forEach(p=>a.ctx.allPasses.push(p));returns.forEach(r=>a.ctx.allReturns.push(r));return a;
    };
    const ms=d=>Date.parse(d+'T12:00:00+05:00');
    const P=(id,dest,date,o)=>Object.assign({id,dest,date,gpType:'garments',gpReason:'process',expectReturn:true,totalUnits:100,ts:ms(date),article:'Art '+id,expectedBack:'2026-11-20'},o||{});
    const long='<img src=x onerror=alert(1)> Al-Nisa Stitching and Finishing Works (Private) Limited, Industrial Estate Phase Two Block C';
    const passes=[P('GP-1',long,'2026-11-01'),P('GP-2','Mill A','2026-12-05',{totalUnits:50,expectedBack:'2026-12-20'}),P('GP-3','Dye B','2026-09-01',{gpType:'fabric',fabricQty:40,fabricUnit:'kg',totalUnits:0}),
      P('GP-4','Mill A','2026-12-01',{totalUnits:10}),P('GP-5','Mill A','2026-12-02',{voided:{at:ms('2026-12-03'),reason:'wrong'}}),
      P('GP-8','','2026-12-02',{gpType:'fabric',gpReason:undefined,poId:'125',cutMaster:'Master X and a very long master name that has to wrap on a phone',fabricQty:25,fabricUnit:'kg',totalUnits:0,expectReturn:false}),
      P('GP-10','Mill A','2026-12-06',{totalUnits:7,expectReturn:false,purpose:'dyeing'})];
    for(let i=0;i<20;i++)passes.push(P('GP-'+(30+i),'Party number '+i,'2026-12-0'+(1+i%8)));
    const returns=[{id:'RET-2',gpNum:'GP-2',date:'2026-12-08',ts:ms('2026-12-08'),returnedQty:20,unit:'pcs',status:'Partial'},{id:'RET-4',gpNum:'GP-4',date:'2026-12-04',ts:ms('2026-12-04'),returnedQty:10,unit:'pcs',status:'Complete'}];
    const a=mkApp(passes,returns);
    a.run("_gpr.preset='custom';_gpr.from='2026-11-11';_gpr.to='2026-12-10'");
    a.run("gprRenderTab(document.getElementById('gp-tab-content'))");
    const full=a.el('gp-tab-content').innerHTML;
    ['Passes out now','Out now, by party','Age of what is out','What went out','Returns in this period','Short and over','Fabric issues to cutting','Data checks','Show all','From <input','Download statement','&lt;img src=x'].forEach(w=>{if(full.indexOf(w)<0)throw new Error('gate pass reports fragment: the markup lacks "'+w+'"');});
    const bad=mkApp([],[],{_posLoadFailed:['gatepasses','returns']});bad.run("gprRenderTab(document.getElementById('gp-tab-content'))");
    const bh=bad.el('gp-tab-content').innerHTML;if(bh.indexOf('Could not read gatepasses and returns')<0)throw new Error('gate pass reports fragment: the failed-read alert is missing');
    const empty=mkApp([],[]);empty.run("gprRenderTab(document.getElementById('gp-tab-content'))");
    const eh=empty.el('gp-tab-content').innerHTML;if(eh.indexOf('Nothing is out.')<0)throw new Error('gate pass reports fragment: the empty book is not said in words');
    return Promise.resolve('<div id="gp-tab-content">'+full+'</div><hr><div>'+bh+'</div><hr><div>'+eh+'</div>');
  },
  'gate pass extras — the pass detail sections (gate out, photos), the Out-now chip and the settings tick boxes':()=>{
    const long='A rather long note typed by the guard that has to wrap inside its own row on a phone without pushing anything out of the screen';
    const url=n=>'https://res.cloudinary.com/demo/image/upload/v1/probe-'+n+'.jpg';
    const photos=[1,2,3,4,5,6].map(n=>({url:url(n),at:1790000000000,by:'abbas'}));
    const base={id:'GP-410',ts:410,gpType:'garments',gpReason:'process',expectReturn:true,dest:'FebKnit Dyers and Finishers',article:'GST077',date:'2026-12-10',rev:3};
    const gone=Object.assign({},base,{gateOut:{at:1790000000000,by:'abbas',byName:'Abbas Muhammad Khan Durrani Sahib',note:long},photos:photos});
    const fresh=Object.assign({},base,{id:'GP-411',photos:photos.slice(0,2)});
    const mk=(u,role)=>loadApp({files:['assets/vendor/qrcode-generator-2.0.4.js','js/gp-core.js','js/gatepass.js','js/gp-parties.js','js/gp-edit.js','js/gp-extras.js'],currentPage:'gatepass',session:{uid:'u-'+u,u,name:u,role,email:u+'@groovy.op'},globals:{db:{},allPasses:[JSON.parse(JSON.stringify(gone)),JSON.parse(JSON.stringify(fresh))],allReturns:[]}});
    const prep=a=>{a.run("_gpp.settingsLoaded=true;_gpp.settingsDoc={extraQr:true,extraGateOut:true,extraPhotos:true,extraBarcode:true};_gpx.open['gc:GP-410']=true;_gpx.open['pr:GP-410']=1;_gpx.msg['ph:GP-410']={text:'1 photo added.',err:false};_gpx.msg['go:GP-411']={text:'GP-411 was already marked as gone by Abbas at 2026-12-10 10:00. Nothing was changed.',err:true};1");return a;};
    const owner=prep(mk('afnan','owner')),store=prep(mk('raees','store'));
    const secOwner=owner.run('allPasses.map(p=>gpxDetailHtml(p)).join("")'),secStore=store.run('allPasses.map(p=>gpxDetailHtml(p)).join("")');
    const chip=owner.run('gpxOutChipHtml(allPasses[0])');
    const sett=owner.run('gpxSettingsHtml({extraQr:true,extraBarcode:true},{},{extraPhotos:"Either on or off."})');
    [['Left the gate',secOwner],['Clear the mark',secOwner],['Photos (6 of 6)',secOwner],['Remove photo 2',secOwner],['The limit of 6 photos',secOwner],['Mark as gone',secOwner],['Take a photo',secOwner],['Choose pictures',secStore],['Reason for removing photo 2',secOwner],['gpx-chip',chip],['Optional extras',sett],['id="gpp-s-extraBarcode"',sett]].forEach(([w,h])=>{if(!h||h.indexOf(w)<0)throw new Error('gate pass extras fragment: markup lacks "'+w+'"');});
    const wrap=(t,x)=>'<div class="card" style="position:relative;max-width:520px"><div class="card-title">'+t+'</div>'+x+'</div>';
    return Promise.resolve(wrap('owner - the drawer sections',secOwner)+wrap('store - the drawer sections',secStore)+wrap('Out now chip',chip)+wrap('settings tick boxes (with an error)','<div class="gpp-field">'+sett+'</div>'));
  },
  'gate pass — dark summary panels':()=>{
    const app=loadApp({files:['js/gatepass.js'],currentPage:'gate-pass',
      session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'}});
    const html=app.run('renderOutward()');
    return Promise.resolve(html);
  }
};

const WIDTHS=[1900,1280,420];

const browser=findBrowser();
if(!browser){
  console.log('smoke-layout: no browser found — skipping.');
  console.log('  (set CHROME_BIN to run it)');
  process.exit(0);
}

// The measuring script. Anything with its own text that ends up zero-wide
// or zero-high is invisible to a human no matter what the DOM says.
const PROBE=`
// Measure the STEADY state. A CSS transition still running when this runs
// is read at its start value: on the CI runner the Board composer's chips
// were caught mid-way (their text colour, which does not transition, was
// already final) and reported 1.03:1 for chips that read fine at rest, on
// four pushes running, while every local run passed. Finishing each
// transition jumps it to its end value, so a steady-state failure still
// fails (checked by painting the chip ink its own background) and only the
// in-flight frame is skipped. Animations, the infinite ones included, are
// left alone.
try{(document.getAnimations?document.getAnimations():[]).forEach(function(a){
  if(typeof CSSTransition!=='undefined'&&a instanceof CSSTransition){try{a.finish();}catch(e){}}
});}catch(e){}
const bad=[];
// An element's class as a STRING. .className on an SVG element is an
// SVGAnimatedString, which stringifies to "[object SVGAnimatedString]" and
// names nothing - the exact defect already fixed for the coverer report,
// still live everywhere else until Sept 2026. getAttribute is the one form
// that works on both HTML and SVG.
function clsOf(el,max){
  if(!el)return '';
  var c=(el.getAttribute&&el.getAttribute('class'))||'';
  if(!c&&typeof el.className==='string')c=el.className;
  return String(c).slice(0,max||50);
}

function textOfOwn(el){
  let t='';
  el.childNodes.forEach(n=>{if(n.nodeType===3)t+=n.textContent;});
  return t.trim();
}
// display:none on an ANCESTOR does not show up in a descendant's own
// computed style — the child keeps whatever display it specified, so every
// collapsible form in this app (the delay-reason textarea, the QC defect
// rows) reported as zero-size invisible text. Walk up instead.
function hiddenEl(el){
  for(let n=el;n&&n.id!=='main-content';n=n.parentElement){
    const s=getComputedStyle(n);
    if(s.display==='none'||s.visibility==='hidden')return true;
  }
  return false;
}
// An <option> is never laid out — Chromium renders a select's list itself,
// so every option in the document reports a 0x0 rect. Reporting them is a
// false positive that would block any fragment containing a dropdown, and
// it says nothing about whether the select is readable. The select ITSELF
// is still measured, which is the part a human sees.
// An ARRAY, not a comma-joined string: 'OPTION,OPTGROUP'.indexOf('P') is 1,
// so a string membership test would silently exempt every <p> in the app.
const UNLAID=['OPTION','OPTGROUP'];
document.querySelectorAll('#main-content *').forEach(el=>{
  const cs=getComputedStyle(el);
  if(hiddenEl(el)||cs.position==='fixed'||UNLAID.indexOf(el.tagName)>-1)return;
  const own=textOfOwn(el);
  if(!own)return;
  const r=el.getBoundingClientRect();
  if(r.width<1||r.height<1){
    bad.push({why:'invisible text',text:own.slice(0,40),
      cls:clsOf(el,60),
      w:Math.round(r.width),h:Math.round(r.height)});
  }
});
// Text that is laid out but painted NOWHERE: its box falls entirely outside
// the nearest clipping ancestor. This is what "the label sits on top of the
// title" actually was — a flex body with justify-content:center whose
// content was taller than the box spills equally out of BOTH ends, and the
// card's overflow:hidden erases the top one. Zero-size checks miss it
// completely: the element has a perfectly good rect, just not one anybody
// can see. Deliberately requires NO intersection at all, so a long note
// whose last lines are cut off is not a finding.
document.querySelectorAll('#main-content *').forEach(el=>{
  if(!textOfOwn(el))return;
  const cs=getComputedStyle(el);
  if(hiddenEl(el))return;
  let p=el.parentElement,clip=null,clipX=false,clipY=false;
  while(p&&p.id!=='main-content'){
    const pcs=getComputedStyle(p);
    const hx=pcs.overflowX==='hidden',hy=pcs.overflowY==='hidden';
    if(hx||hy){clip=p;clipX=hx;clipY=hy;break;}
    p=p.parentElement;
  }
  if(!clip)return;
  const r=el.getBoundingClientRect(),c=clip.getBoundingClientRect();
  if(r.width<1||r.height<1)return;
  // PER AXIS, and only an axis that is genuinely hidden. An axis that
  // SCROLLS has not hidden anything - it has moved it off-screen, and it
  // comes back when you scroll. Judging both axes against a box that
  // scrolls on one of them reports every horizontally-docked phone rail and
  // every tall scrolling card body as broken; that exact false positive is
  // why the +Row/+Col strip could not be held by a fragment. A box hidden
  // on BOTH axes is unchanged, which is the case the check was written for
  // (a centred flex body spilling out of both ends).
  // NOTE: no backticks in this comment - the PROBE is a template literal.
  const outX=clipX&&(r.right<=c.left||r.left>=c.right);
  const outY=clipY&&(r.bottom<=c.top||r.top>=c.bottom);
  if(outX||outY){
    bad.push({why:'text is clipped completely out of view',
      text:textOfOwn(el).slice(0,40),
      cls:clsOf(el,50),
      clippedBy:(clsOf(clip,50)||String(clip.tagName)).slice(0,50)});
  }
});
// Text you cannot READ because it is nearly the same colour as what is
// behind it. This is the class of bug the dark-mode sweep was always going
// to leave behind, and CLAUDE.md predicted it: the property-qualified sweep
// converted a plain background:#fff but not one built inside a template
// ternary, where the literal survives in the inactive branch — so toggle
// chips across the app kept a hardcoded white under near-white text.
// Worse in the other direction: --dark and --red INVERT, so an active chip
// painted var(--dark) with a hardcoded color:#fff turns into white on
// light. Both states of the same control, invisible.
//
// The threshold is deliberately LOW (2.2:1). This is not a WCAG audit — a
// stricter bar would flag every piece of muted helper text in the app and
// drown the real finding. 2.2 is "a human cannot read this at all".
function lum(c){
  const v=rgbaOf(c);
  if(!v)return null;
  if(v.length>3&&v[3]===0)return null;          // fully transparent
  return lumRgb(v[0],v[1],v[2]);
}
// The colour a piece of text really sits on: the ancestors' backgrounds composited, nearest first, until one is opaque. A translucent fill (a
// 12% grey tint behind a segmented control) is NOT the grey itself: reading its RGB and ignoring its alpha reported 1.2:1 for 14px text on a
// near-white pill.
function rgbaOf(c){
  const m=String(c).match(/[\\d.]+/g);
  if(!m||m.length<3)return null;
  // color-mix() computes to color(srgb 0.97 0.72 0.42 / 0.15): channels 0-1, not 0-255
  const k=/^color\\(/.test(String(c))?255:1;
  return[parseFloat(m[0])*k,parseFloat(m[1])*k,parseFloat(m[2])*k,m.length>3?parseFloat(m[3]):1];
}
function lumRgb(r,g,b){
  const f=v=>{v=v/255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);};
  return 0.2126*f(r)+0.7152*f(g)+0.0722*f(b);
}
function bgOf(el){
  const layers=[];
  let n=el,opaque=false;
  while(n){   // up to and including <html>
    const c=rgbaOf(getComputedStyle(n).backgroundColor);
    if(c&&c[3]>0){layers.push(c);if(c[3]>=1){opaque=true;break;}}
    n=n.parentElement;
  }
  if(!opaque)layers.push([255,255,255,1]);   // nothing opaque up the chain: the browser's white canvas
  // paint from the farthest layer toward the element
  let r=layers[layers.length-1][0],g=layers[layers.length-1][1],b=layers[layers.length-1][2];
  for(let i=layers.length-2;i>=0;i--){const L=layers[i],a=L[3];r=L[0]*a+r*(1-a);g=L[1]*a+g*(1-a);b=L[2]*a+b*(1-a);}
  return lumRgb(r,g,b);
}
document.querySelectorAll('#main-content *').forEach(el=>{
  const own=textOfOwn(el);
  if(!own)return;
  const cs=getComputedStyle(el);
  if(hiddenEl(el))return;
  const r=el.getBoundingClientRect();
  if(r.width<1||r.height<1)return;
  const fg=lum(cs.color),bg=bgOf(el);
  if(fg===null||bg===null)return;
  const ratio=(Math.max(fg,bg)+0.05)/(Math.min(fg,bg)+0.05);
  if(ratio<2.2){
    bad.push({why:'text is unreadable against its background',
      text:own.slice(0,34),ratio:Math.round(ratio*100)/100,
      color:cs.color,bg:getComputedStyle(el).backgroundColor,
      cls:clsOf(el,50)});
  }
});
// At FAR zoom a card paints its content and nothing else. This is the
// contract the level-of-detail rules exist to keep: at 22% a header strip
// is ~5 physical px of grey and its text is under 3px, so painting it is
// worse than painting nothing. Asserted rather than assumed, because the
// rules are pure CSS and a renamed class would silently stop applying them
// with no other symptom.
document.querySelectorAll('.board-world[data-lod="far"]').forEach(world=>{
  ['.board-card-kind','.board-card-name','.board-card-del','.board-resize-handle',
   '.board-labels','.board-reactions',
   '.board-link-img+.board-link-meta'].forEach(sel=>{
    world.querySelectorAll(sel).forEach(el=>{
      if(getComputedStyle(el).display!=='none'){
        bad.push({why:'card chrome is still painted at far zoom',sel:sel,
          display:getComputedStyle(el).display});
      }
    });
  });
  world.querySelectorAll('.board-card-head').forEach(el=>{
    const h=el.getBoundingClientRect().height;
    if(h>12)bad.push({why:'the card header is still a full strip at far zoom',h:Math.round(h)});
    // A TINTED card kept its coloured banding, because .tint-* .board-card-head
    // sits later in the file at the same specificity and was winning.
    const bg=getComputedStyle(el).backgroundColor;
    if(bg&&bg!=='rgba(0, 0, 0, 0)'&&bg!=='transparent'){
      bad.push({why:'a card header still paints a background at far zoom',bg:bg,
        cls:clsOf(el.parentElement,40)});
    }
  });
});
// The tool rail must never need VERTICAL scrolling. It is navigation
// chrome: a tool you have to discover by scrolling a column is, in
// practice, a tool nobody finds - and the rail was a vertically-scrolling
// pill until Sept 2026, with Trash the entry most likely to fall off a
// short laptop viewport. Scoped to the vertical axis on purpose, so the
// phone dock (which scrolls sideways by design) is naturally exempt.
document.querySelectorAll('#main-content .board-rail').forEach(el=>{
  if(el.scrollHeight>el.clientHeight+2){
    bad.push({why:'the tool rail cannot show all its tools without scrolling',
      scroll:el.scrollHeight,client:el.clientHeight});
  }
});
document.querySelectorAll('#main-content .card, #main-content [class*="-row"], #main-content [class*="-tile"]').forEach(el=>{
  // a strip that scrolls sideways ON PURPOSE (overflow-x:auto|scroll, e.g. the Denim parcel tiles) is meant to be wider than its box
  const _ox=getComputedStyle(el).overflowX;
  if(_ox==='auto'||_ox==='scroll')return;
  if(el.scrollWidth>el.clientWidth+2){
    bad.push({why:'overflows its own box',
      cls:clsOf(el,60),
      scroll:el.scrollWidth,client:el.clientWidth});
  }
});
// OPT-IN (a fragment marks itself with data-ma-past-edge): text that runs
// OUT OF THE BOX THAT HOLDS IT. The stock checks above cannot see it on a
// Master Accounts page: #main-content there is the scroll container (auto on
// a phone, clip from 601px up), so text pushed 126px past a 390px screen
// lengthens #main-content's own scroll area and never the document's, and a
// stat tile does not match [class*="-tile"]. This walks every text leaf to
// the block that holds it (the nearest ancestor that is not an inline box)
// and fails when the text's right edge is past that block's - or, for text
// held straight by #main-content, past the window's. A holder that scrolls
// or clips on purpose (a table wrapper, an ellipsis) keeps what it holds.
// OPT-IN (data-ph-ur-chrome): the Urdu-first takeover bar is 68px and the phone dock 76px (body.ph-ur sets
// --ph-tk-bar / --ph-tk-dock). Everything else keys off those two tokens, so a bar that lost them would still be
// self-consistent and no stock check would notice; this holds the numbers and that no control hangs out of the bar or dock.
if(document.querySelector('[data-ph-ur-chrome]')){
  const bar=document.getElementById('ph-tk-bar'),rail=document.getElementById('ph-tk-rail');
  const inside=(box,why)=>{if(!box)return;const br=box.getBoundingClientRect();
    box.querySelectorAll('button,a,[role="tab"],[role="button"]').forEach(c=>{const r=c.getBoundingClientRect();if(r.width<1||hiddenEl(c))return;
      if(r.top<br.top-1||r.bottom>br.bottom+1)bad.push({why:why,cls:clsOf(c,40),top:Math.round(r.top),bottom:Math.round(r.bottom),boxTop:Math.round(br.top),boxBottom:Math.round(br.bottom)});});};
  if(!bar)bad.push({why:'the Urdu-first top bar is missing'});
  else{
    const h=Math.round(bar.getBoundingClientRect().height);
    if(h!==68)bad.push({why:'the Urdu-first top bar is not 68px tall',height:h});
    inside(bar,'a control hangs out of the Urdu-first top bar');
  }
  if(rail&&innerWidth<=600){
    const h=Math.round(rail.getBoundingClientRect().height);
    if(h!==76)bad.push({why:'the Urdu-first phone dock is not 76px tall',height:h});
    inside(rail,'a control hangs out of the Urdu-first dock');
  }
}
// OPT-IN (data-ph-title-min): the takeover bar's title keeps a readable width on a phone, and the role chip is not squeezed in beside it.
if(document.querySelector('[data-ph-title-min]')){
  const t=document.getElementById('ph-tk-title'),chip=document.getElementById('ph-tk-chip');
  if(!t)bad.push({why:'the top bar has no title'});
  else{
    const w=Math.round(t.getBoundingClientRect().width);
    if(w<110)bad.push({why:'the top-bar title is squeezed below 110px',width:w,viewport:innerWidth});
    if(t.scrollWidth>t.clientWidth+1&&w<150)bad.push({why:'the top-bar title is cut to a stub',width:w,scroll:t.scrollWidth});
  }
  if(chip&&innerWidth<=480&&getComputedStyle(chip).display!=='none')bad.push({why:'the role chip is still in the bar on a narrow phone',viewport:innerWidth});
}
// OPT-IN (data-hrm-fields): the payroll page's cycle and period selectors, the employee form's Pay Cycle select and the payslip edit form's
// inputs are FORM FIELDS, which the stock checks skip (they hit-test buttons, onclick elements and links only, and a select carries no
// text of its own). A field the browser lays out at no size, or too narrow to show its value, is a control nobody can use.
if(document.querySelector('[data-hrm-fields]')){
  document.querySelectorAll('#main-content select, #main-content input, #main-content textarea').forEach(el=>{
    if(hiddenEl(el)||el.type==='hidden')return;
    const r=el.getBoundingClientRect();
    // a checkbox or radio is a small box by nature (its label or cell is the target): it must still be drawn, at 16px or more each way
    if(el.type==='checkbox'||el.type==='radio'){if(r.width<16||r.height<16)bad.push({why:'a checkbox is too small to use',id:el.id||clsOf(el,30),width:Math.round(r.width),height:Math.round(r.height)});return;}
    if(r.width<60||r.height<24)bad.push({why:'a form field is too small to use',id:el.id||clsOf(el,30),width:Math.round(r.width),height:Math.round(r.height)});
  });
}
// OPT-IN (data-pay-search): the Payroll name search box (js/hrm.js paySearchBox) is a field people type into on a phone: at least 40px tall, wholly on
// the screen and, at phone width, spanning the width the page leaves it (not a stub in a corner).
if(document.querySelector('[data-pay-search]')){
  const boxes=document.querySelectorAll('#payroll-search');
  if(!boxes.length)bad.push({why:'the payroll search box is missing'});
  boxes.forEach(el=>{
    if(hiddenEl(el))return;
    const r=el.getBoundingClientRect();
    if(r.height<40)bad.push({why:'the payroll search box is shorter than 40px',height:Math.round(r.height)});
    if(r.right>innerWidth+1||r.left<-1)bad.push({why:'the payroll search box runs off the screen',left:Math.round(r.left),right:Math.round(r.right),viewport:innerWidth});
    if(innerWidth<=480&&r.width<innerWidth-80)bad.push({why:'the payroll search box is not full width on a phone',width:Math.round(r.width),viewport:innerWidth});
  });
}
if(document.querySelector('[data-ma-past-edge]')){
  document.querySelectorAll('#main-content *').forEach(el=>{
    if(el.children.length||!textOfOwn(el)||hiddenEl(el))return;
    const r=el.getBoundingClientRect();
    if(r.width<1)return;
    let h=el.parentElement;
    while(h&&h.id!=='main-content'&&getComputedStyle(h).display.indexOf('inline')===0)h=h.parentElement;
    if(!h)return;
    const top=h.id==='main-content';
    if(!top&&getComputedStyle(h).overflowX!=='visible')return;
    const limit=top?innerWidth:h.getBoundingClientRect().right;
    if(r.right>limit+1){
      bad.push({why:'text runs out of the box that holds it',
        text:textOfOwn(el).slice(0,60),cls:clsOf(el,40),holder:clsOf(h,40)||h.tagName,
        past:Math.round(r.right-limit)});
    }
  });
}
if(document.documentElement.scrollWidth>innerWidth+2){
  bad.push({why:'the page scrolls sideways',
    scroll:document.documentElement.scrollWidth,viewport:innerWidth});
}
// A tick cell (a courier's uncollected receipts) IS the target, not the 18px
// box in it (M2 screens review, finding 5): every point of the cell must land
// on its own label - which ticks the box and stops the click - and never on the
// cell itself or the row, whose click opens the sheet. Nine points, the corners
// included; a cell below the window is a layout question, checked above.
document.querySelectorAll('td.ma-chkcol').forEach(td=>{
  if(!td.querySelector('input')||hiddenEl(td))return;   // the total row's cell in that column holds no box
  const r=td.getBoundingClientRect();
  if(r.width<1||r.height<1||r.bottom<0||r.top>=innerHeight)return;
  let miss=0,n=0,at=null;
  for(let i=0;i<3;i++)for(let j=0;j<3;j++){
    const x=r.left+1+(r.width-2)*i/2,y=r.top+1+(r.height-2)*j/2;
    if(y<0||y>=innerHeight)continue;
    n++;
    const e=document.elementFromPoint(x,y);
    if(!e||!e.closest||!e.closest('label.ma-tick')){miss++;if(!at)at=e?(e.tagName+'.'+clsOf(e,30)):'nothing';}
  }
  const lab=td.querySelector('label.ma-tick'),lr=lab?lab.getBoundingClientRect():null;
  if(miss)bad.push({why:'a tap in a tick cell would open the sheet, not tick the box',
    cell:Math.round(r.width)+'x'+Math.round(r.height),miss:miss+' of '+n,hit:at,
    label:lab?(Math.round(lr.width)+'x'+Math.round(lr.height)+' '+getComputedStyle(lab).display):'none'});
  if(r.width<43||r.height<43)bad.push({why:'a tick cell is under 44px',cell:Math.round(r.width)+'x'+Math.round(r.height)});
});
// A control that exists but cannot be clicked. This is the shape of nearly
// every UI bug this app has had: the board's whole top bar behind a wrong
// z-index, the delete X retargeted by a pointer capture, the profile photo
// with no handler at all. Hit-test the centre of everything clickable and
// make sure the browser would actually reach it.
document.querySelectorAll('#main-content button, #main-content [onclick], #main-content a[href]').forEach(el=>{
  const cs=getComputedStyle(el);
  if(hiddenEl(el))return;
  if(el.disabled)return;
  const r=el.getBoundingClientRect();
  if(r.width<1||r.height<1){
    bad.push({why:'clickable but has no size',
      text:(el.textContent||'').trim().slice(0,30),
      cls:clsOf(el,50)});
    return;
  }
  if(cs.pointerEvents==='none'){
    bad.push({why:'clickable but pointer-events:none',
      text:(el.textContent||'').trim().slice(0,30)});
    return;
  }
  // Off-screen at this width is a layout question, already covered above.
  if(r.bottom<0||r.top>innerHeight||r.right<0||r.left>innerWidth)return;
  // SCROLLED AWAY is not covered. A control whose centre lies outside the
  // visible box of a SCROLLABLE ancestor (overflow auto or scroll on that
  // axis) is one scroll from reachable, and hit-testing it reported the
  // scroller as the coverer -- the false hit several fragments here had to
  // work around. An overflow:hidden ancestor still counts: nothing brings
  // that control back.
  const cx=r.left+r.width/2,cy=r.top+r.height/2;
  let scrolledAway=false;
  for(let p=el.parentElement;p&&p!==document.body;p=p.parentElement){
    const ps=getComputedStyle(p),pr=p.getBoundingClientRect();
    // The Production Ops takeover (#main-content.ph-takeover) IS the scroller in the real app, with a box that stops above the phone dock; the fragments
    // force it overflow:visible only so the fixed bar above it is still hit-tested. Its box is still the real one, so a control that lies below it
    // (under the dock) is one scroll away exactly as in the app, not covered.
    const sy=ps.overflowY==='auto'||ps.overflowY==='scroll'||(p.classList.contains('ph-takeover')&&ps.position==='fixed');
    const sx=ps.overflowX==='auto'||ps.overflowX==='scroll';
    if((sy&&(cy<pr.top||cy>pr.bottom))||(sx&&(cx<pr.left||cx>pr.right))){ scrolledAway=true; break; }
  }
  if(scrolledAway)return;
  const hit=document.elementFromPoint(cx,cy);
  // The click reaches the control if the hit IS the control, or a
  // descendant of it (it still bubbles). Anything else means something is
  // painted on top — INCLUDING an ancestor, which is how an ::after
  // overlay or a mispositioned z-index swallows its own children. An
  // earlier version of this check exempted ancestors and therefore caught
  // nothing; it was verified by deliberately covering a button.
  if(hit&&hit!==el&&!el.contains(hit)){
    bad.push({why:'something else is covering this control',
      text:(el.textContent||'').trim().slice(0,30),
      // Naming the coverer is the whole value of this finding, and
      // hit.className gave up on both counts: on an SVG it is an
      // SVGAnimatedString that stringifies to "[object SVGAnimatedString]",
      // and the thing on top is often an unclassed svg or path inside a
      // classed wrapper. So: the tag, then the nearest ancestor that has a
      // class - which is what a person would call it.
      // (No backticks in this comment: the PROBE is a template literal and
      // one would close it. Documented in CLAUDE.md, and hit anyway.)
      coveredBy:(hit.tagName+'.'+
        (clsOf(hit,70)||
         (hit.closest&&clsOf(hit.closest('[class]'),70))||'?')
        ).slice(0,70)});
  }
});
// A CARD THAT SAYS GRAB ME AND THEN DOES NOT MOVE.
// The rule is exact: wherever a card paints cursor:grab, a press there has
// to start the drag. Nothing else on a card is allowed to claim that
// cursor, so this needs no list of card types and no threshold.
//
// It is the shape of what Afnan reported as "to do not moving properly".
// The head strip is an absolute overlay across the card's first row and it
// is pointer-events:none, so both the CURSOR and the press come from
// whatever sits underneath. On a to-do card that is the task text, which
// inherits grab from .board-card-body and carried a stopPropagation guard
// of its own - so the strip showed a grab hand over 58% of itself and the
// card would not move. Every logic suite was green: the drag handler was
// in the DOM the whole time.
// A link card's form is correctly NOT flagged: its fields paint a text
// caret, so they promise nothing.
document.querySelectorAll('#main-content .board-card-el').forEach(card=>{
  if(hiddenEl(card))return;
  const r=card.getBoundingClientRect();
  if(r.width<8||r.height<8)return;
  if(r.bottom<0||r.top>innerHeight||r.right<0||r.left>innerWidth)return;
  function reaches(el){
    let n=el;
    while(n&&n!==document.body){
      const h=n.getAttribute&&n.getAttribute('onpointerdown');
      if(h){
        if(h.indexOf('stopPropagation')>=0)return false;
        if(h.indexOf('DragStart')>=0)return true;
      }
      if(n===card)return false;
      n=n.parentElement;
    }
    return false;
  }
  let lying=0,tot=0,worst='';
  for(let dy=2;dy<r.height-2;dy+=4)for(let dx=3;dx<r.width-3;dx+=4){
    const x=r.left+dx,y=r.top+dy;
    if(x<0||y<0||x>=innerWidth||y>=innerHeight)continue;
    const n=document.elementFromPoint(x,y);
    if(!n||!card.contains(n))continue;
    if(getComputedStyle(n).cursor!=='grab')continue;
    tot++;
    if(!reaches(n)){lying++;if(!worst)worst=clsOf(n,50)||n.tagName;}
  }
  if(lying>2){
    bad.push({why:'the card paints a grab cursor where a press will not drag it',
      card:clsOf(card,50),
      points:lying+' of '+tot,
      saysGrab:worst});
  }
});
(window.parent!==window?window.parent.document:document).getElementById('__out').textContent=JSON.stringify(bad);
`;

(async function main(){
  const cases=[];
  // SMOKE_LAYOUT_ONLY=<text> measures only the fragments whose name contains
  // it — for checking one fragment, or breaking it on purpose to confirm it
  // has teeth, without waiting on all of them. CI never sets it.
  const only=String(process.env.SMOKE_LAYOUT_ONLY||'').toLowerCase();
  for(const [name,build] of Object.entries(FRAGMENTS)){
    if(only&&name.toLowerCase().indexOf(only)<0)continue;
    const built=await build();
    // The probe has no network: a real picture URL (Shopify's CDN) is swapped for a solid stand-in picture so the thumbnails are measured at their real size.
    const _stand=h=>typeof h==='string'?h.replace(/https:\/\/cdn\.shopify\.com\/[^"]*/g,'data:image/svg+xml;utf8,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%27100%27 height=%27100%27%3E%3Crect width=%27100%27 height=%27100%27 fill=%27%23888%27/%3E%3C/svg%3E'):h;
    if(built&&typeof built==='object')built.html=_stand(built.html);
    // A builder may return {html,widths} to opt out of a width. The board
    // TOP BAR fragments do: they render the DESKTOP markup (seven controls),
    // and at 420px the phone CSS lays the bar out as ONE non-wrapping row
    // for the PHONE markup — which the real app renders there, since
    // _boardsIsPhone() is true. The phone bar is measured, comprehensively,
    // by tests/smoke-phone.js instead.
    if(built&&typeof built==='object')cases.push({name,html:built.html,widths:built.widths,heights:built.heights});
    else cases.push({name,html:_stand(built)});
  }

  const server=http.createServer((req,res)=>{
    const url=decodeURIComponent(req.url.split('?')[0]);
    const m=/^\/__frag\/(\d+)$/.exec(url);
    if(m){
      const c=cases[Number(m[1])];
      const q=new URLSearchParams(req.url.split('?')[1]||'');
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
      // A fragment that declares heights is measured INSIDE AN IFRAME of
      // exactly that viewport, the same device tests/smoke-phone.js uses and
      // for the same reason: --window-size sets the WINDOW, not the viewport,
      // and how much of it the browser keeps for itself differs per Chrome
      // build. The tool rail is sized by a min-height media query and its
      // wrapper is a calc() off 100vh, so on the CI runner both resolved
      // ~120px shorter than here and the rail reported that it had to scroll
      // - a measurement of the runner's chrome, not of the app. An iframe has
      // a viewport of exactly its own box, so 100vh and the tier query are
      // the numbers the fragment asks for, on every machine. The inner page
      // is served byte-identical to the unframed one so nothing else moves,
      // and the probe writes its result up into the shell's own __out.
      if(c.heights&&q.get('vh')&&!q.get('inner')){
        return res.end(`<!doctype html><html><body style="margin:0">`+
          `<iframe src="/__frag/${Number(m[1])}?t=${q.get('t')==='dark'?'dark':'light'}&inner=1" `+
          `style="border:0;display:block;width:${Number(q.get('vw'))||1280}px;`+
          `height:${Number(q.get('vh'))}px"></iframe>`+
          `<pre id="__out">running</pre></body></html>`);
      }
      return res.end(`<!doctype html><html><head>
<script>document.documentElement.setAttribute('data-theme',new URL(location).searchParams.get('t')||'light');<\/script>
<link rel="stylesheet" href="/css/main.css"></head><body>
<div id="main-content" style="padding:18px 16px">${c.html}</div>
<pre id="__out">running</pre>
<script>${PROBE}<\/script></body></html>`);
    }
    const file=path.join(ROOT,url.replace(/^\/+/,''));
    if(!file.startsWith(ROOT)||!fs.existsSync(file)||fs.statSync(file).isDirectory()){
      res.writeHead(404);return res.end('not found');
    }
    res.writeHead(200,{'Content-Type':url.endsWith('.css')?'text/css':'application/octet-stream'});
    fs.createReadStream(file).pipe(res);
  });

  const profileDir=fs.mkdtempSync(path.join(os.tmpdir(),'groovy-layout-'));
  let failures=0,checks=0,pending=0;

  // Launched asynchronously on purpose: this process is also the web server,
  // and a synchronous spawn deadlocks the loop that has to answer the
  // browser's requests — see the same note in tests/smoke-browser.js.
  server.listen(0,'127.0.0.1',()=>{
    const port=server.address().port;
    console.log('smoke-layout: '+path.basename(browser)+', '+cases.length+
      ' fragment(s) × '+WIDTHS.length+' widths × 2 themes\n');
    const jobs=[];
    // A builder may also return {heights}: extra WINDOW heights to measure
    // at, for markup whose CSS keys off the viewport height (the tool rail
    // has two tiers). The default is the one height every fragment gets.
    cases.forEach((c,i)=>(c.widths||WIDTHS).forEach(w=>(c.heights||[1000]).forEach(h=>['light','dark'].forEach(t=>
      jobs.push({c,i,w,h,t,dir:profileDir+'-'+i+'-'+w+'-'+h+'-'+t})))));
    pending=jobs.length;
    // A bounded pool, not all at once: with 14 fragments that is 84 Chromes,
    // and on a developer's Windows machine most of them blew the 120s
    // timeout and reported "the probe never ran" — a failure of the runner,
    // not of any layout. SMOKE_LAYOUT_CONCURRENCY overrides the default.
    const LIMIT=Math.max(1,Number(process.env.SMOKE_LAYOUT_CONCURRENCY)||Math.min(8,Math.max(2,os.cpus().length)));
    let next=0;
    const launch=()=>{
      if(next>=jobs.length)return;
      run(jobs[next++]);
    };
    // A job whose probe NEVER RAN (no result, or still "running" when the
    // virtual-time budget ran out) is retried ONCE with double the budget.
    // That is the runner not finishing, not a layout finding — seen on CI
    // on 27 Sept 2026 (the Board drawer @1280 light, green on the branch
    // run of the same commit and 5/5 locally). A probe that RAN and reported
    // a problem is never retried: only a missing answer is.
    const run=(j,attempt)=>{
      attempt=attempt||1;
      execFile(browser,['--headless=new','--no-sandbox','--disable-gpu',
        '--disable-dev-shm-usage','--no-first-run','--no-default-browser-check',
        '--disable-background-networking','--disable-component-update','--disable-sync',
        '--disable-default-apps','--disable-extensions','--metrics-recording-only',
        '--mute-audio','--no-proxy-server',
        '--window-size='+j.w+','+j.h,
        '--user-data-dir='+j.dir,
        '--virtual-time-budget='+(8000*attempt),'--dump-dom',
        'http://127.0.0.1:'+port+'/__frag/'+j.i+'?t='+j.t+
         (j.c.heights?'&vw='+j.w+'&vh='+j.h:'')],
        {encoding:'utf8',maxBuffer:32*1024*1024,timeout:120000},
        (err,stdout)=>{
          const label=j.c.name+' @ '+j.w+'px '+(j.h!==1000?j.h+'px tall ':'')+j.t;
          const m=/<pre id="__out">([\s\S]*?)<\/pre>/.exec(stdout||'');
          if((!m||m[1].trim()==='running')&&attempt===1){
            console.log('  ..   '+label+' — the probe never ran, retrying once');
            return run(j,2);
          }
          checks++;
          if(!m||m[1].trim()==='running'){
            failures++;
            console.log('  FAIL '+label+' — the probe never ran'+(err?' ('+err.message+')':''));
          }else{
            let bad=[];
            try{bad=JSON.parse(m[1].replace(/&quot;/g,'"').replace(/&amp;/g,'&')
                                   .replace(/&lt;/g,'<').replace(/&gt;/g,'>'));}catch(e){}
            if(bad.length){
              failures++;
              console.log('  FAIL '+label);
              bad.slice(0,6).forEach(b=>console.log('       '+JSON.stringify(b)));
            }else{
              console.log('  OK   '+label);
            }
          }
          if(--pending===0)finish();else launch();
        });
    };
    for(let k=0;k<Math.min(LIMIT,jobs.length);k++)launch();
  });

  function finish(){
    server.close();
    /* SWEEP BY PREFIX, because reconstructing the paths is what was broken.
       This used to rebuild them from WIDTHS/cases/themes and LEFT OUT THE
       HEIGHT, so it matched nothing: every ~8MB Chrome profile was orphaned
       in /tmp, roughly 900MB per run. That is what exhausted this sandbox's
       disk allowance mid-session, and the symptom was the probe reporting
       "the probe never ran" — a disk failure wearing a browser failure's
       clothes.

       The second attempt read the job list, and could not work either:
       `jobs` lives inside the server.listen callback and finish() is
       declared outside it, so it threw a ReferenceError straight into this
       catch and stayed silent. Reading the DIRECTORY is what removes both
       failure modes — it needs nothing in scope but `profileDir`, it takes
       the mkdtemp base as well as the per-job siblings, and no future
       change to the job path can desync it. */
    try{
      const base=path.basename(profileDir),parent=path.dirname(profileDir);
      fs.readdirSync(parent).forEach(n=>{
        if(n===base||n.indexOf(base+'-')===0)fs.rmSync(path.join(parent,n),{recursive:true,force:true});
      });
    }catch(e){}
    console.log('');
    if(failures){
      console.log('\x1b[31m'+failures+' of '+checks+' layout checks failed\x1b[0m');
      process.exit(1);
    }
    console.log('\x1b[32mall '+checks+' layout checks passed\x1b[0m');
  }
})().catch(e=>{console.error('smoke-layout: '+(e&&e.stack||e));process.exit(1);});
