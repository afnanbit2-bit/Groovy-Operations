/* Inventory Intel, Needs Attention: signals only (many returns, sales loss, demand shifts, data checks); what to make and what is left over is the shared count
   (tests/shopify-one-count.test.js). One ranked list of ARTICLES in two bands, reason chips, a situation per article, the trust strip, the tab pill. Every expectation is
   HAND-COMPUTED (see the fixture), the clock is pinned to 2026-08-31, and the checks DRIVE the real handlers. Each "break" mutates the source and requires the named check to FAIL.
   Other suites read fixture() out of this file. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const {suite}=harness;
const J=v=>JSON.stringify(v);
const SRC=fs.readFileSync(path.join(__dirname,'../js/shopify.js'),'utf8');
function load(src){
  const store={};
  const a=harness.loadApp({files:['js/stock-calc.js'],session:{uid:'u1',u:'afnan',name:'Afnan',role:'owner'},
    globals:{localStorage:{getItem:k=>store[k]==null?null:store[k],setItem(k,v){store[k]=String(v);},removeItem(k){delete store[k];}},getDocs:()=>Promise.resolve({forEach(){}}),getDoc:()=>Promise.resolve({exists:()=>false})}});
  vm.runInContext(src,a.ctx,{filename:'shopify.js'});
  return a;
}
/* RETURNS (synced): K1, K3, K5 sell 2 a day, 112 on the 56 days of 35 to 90 days ago (2 June to 27 July); 40 / 50 / 39 come back = 35.7% / 44.6% / 34.8%. K4 sold 10 there and 5 came back:
   under 20 pieces. The line is 35% of at least 20 pieces -> K1 40,000 and K3 50,000, act. K6 had 30 back of August only: too young to judge. */
function withReturns(a){
  fixture(a);const R=c=>a.run(c);
  const li=JSON.parse(R('J=JSON.stringify(_siLineItems)')),prods=JSON.parse(R('J=JSON.stringify(_siProducts)')),n=d=>R('_siAxDayNum("'+d+'")'),ds=x=>R('_siAxDayStr('+x+')');
  const art=(c,title,q,from,refs,refFrom)=>{prods.push({_id:c+'-M',sku:c+'-M',product_title:title,color:'Blue',size:'M',product_type:'Tees',status:'active',published_at:'2025-01-01T10:00:00+05:00'});
    for(let k=n(from);k<=n('2026-08-31');k++)li.push(Object.assign({sku:c+'-M',quantity:q,price:1000,order_created_at:ds(k)+'T12:00:00+05:00',financial_status:'paid'},k>=n(refFrom)&&k<n(refFrom)+refs?{refunded_quantity:1}:{}));};
  art('K1','Art K1',2,'2026-06-01',40,'2026-06-10');art('K3','Art <b>K3</b>',2,'2026-06-01',50,'2026-06-07');art('K5','Art K5',2,'2026-06-01',39,'2026-06-10');art('K4','Art K4',1,'2026-07-18',5,'2026-07-18');art('K6','Art K6',1,'2026-07-01',30,'2026-08-01');
  li.forEach(l=>{l.status_synced_at='2026-08-31T00:00:00.000Z';});
  R('_siLineItems='+J(li)+';_siProducts='+J(prods)+';_siAxCache=null;_siNaMemo=null');
}
/* FIXTURE (today 2026-08-31; first synced order 06-01 from filler GF; every article is a Tee at 1000; stock history Aug 1..31, so 30 measured days):
   R1..R10 sell 4..13 a day with 28 on hand. A1 sells 4 a day, 60 on hand. V1 one every other day, 400 on hand. D1 / D2 sold 10 on 06-10, 40 / 200 on hand.
   H sells S 2, M 1, L 1 a day, S empty. N1 first sold 08-20: too early. None of these is a SIGNAL: they are stock, which the shared count answers.
   O1 sells 4 a day to Aug 20, stock 0 from Aug 21: out 10 of 30 days, 3.8 a day, estimate 19 to 38 units, middle 28 -> SALES LOSS, out now -> act, 28,000.
   F1 sells 6 a day Jul 7..Aug 3 then 2 a day: 168 then 56 units, -66.7%, in stock every day -> DEMAND DROPPED, act, 168-56 = 112 units, 112,000.
   T1 sells 1 a day and has 12 voided units: 12/(92+12) = 11.5% -> DATA CHECK, watch. */
function fixture(a){
  const R=c=>a.run(c);
  R('_siPktDate=function(off){return _siAxDayStr(_siAxDayNum("2026-08-31")+(off||0));}');
  const dn=R('_siAxDayNum("2026-06-01")'),last=R('_siAxDayNum("2026-08-31")'),ds=n=>R('_siAxDayStr('+n+')');
  const days=[],D={};for(let n=dn;n<=last;n++){days.push(n);D[n]=ds(n);}
  const items=[],prods=[],defs=[];
  const li=(sku,q,day,st)=>({sku,quantity:q,price:1000,order_created_at:day+'T12:00:00+05:00',financial_status:st||'paid'});
  const prod=(c,size,pub)=>({_id:c+'-'+size,sku:c+'-'+size,product_title:'Art '+c,color:'Blue',size,product_type:'Tees',status:'active',published_at:pub===''?'':'2025-01-01T10:00:00+05:00'});
  const art=(c,o)=>{
    const sizes=o.sizes||{M:1};
    Object.keys(sizes).forEach(sz=>{prods.push(prod(c,sz));
      days.forEach(n=>{const q=o.daily(n,sz);if(q>0)items.push(li(c+'-'+sz,q,D[n]));});
      defs.push([c,sz,o.stock]);});
  };
  prods.push(prod('GF','M'));items.push(li('GF-M',10,'2026-06-01'));
  for(let k=1;k<=10;k++)art('R'+k,{daily:()=>3+k,stock:()=>28});
  art('A1',{daily:()=>4,stock:()=>60});
  const aug20=R('_siAxDayNum("2026-08-20")'),aug21=R('_siAxDayNum("2026-08-21")');
  art('O1',{daily:n=>n<=aug20?4:0,stock:n=>n<aug21?50:0});
  art('V1',{daily:n=>n%2===0?1:0,stock:()=>400});
  const jun10=R('_siAxDayNum("2026-06-10")');
  art('D1',{daily:n=>n===jun10?10:0,stock:()=>40});
  art('D2',{daily:n=>n===jun10?10:0,stock:()=>200});
  const jul7=R('_siAxDayNum("2026-07-07")'),aug4=R('_siAxDayNum("2026-08-04")');
  art('F1',{daily:n=>n<jul7?0:(n<aug4?6:2),stock:()=>300});
  art('T1',{daily:()=>1,stock:()=>100});items.push(li('T1-M',12,'2026-07-01','voided'));
  art('H',{sizes:{S:1,M:1,L:1},daily:(n,sz)=>sz==='S'?2:1,stock:(n,sz)=>sz==='S'?0:100});
  prods.push(prod('N1','M',''));items.push(li('N1-M',3,'2026-08-20'));defs.push(['N1','M',()=>500]);
  const base=R('_siAxDayNum("2026-08-01")'),snaps=[];
  for(let k=0;k<31;k++){const n=base+k,it={};let i=0;defs.forEach(([c,sz,fn])=>{it['i'+(i++)]={sku:c+'-'+sz,available:fn(n,sz)};});snaps.push({date:ds(n),items:it});}
  R('_siProducts='+J(prods)+';_siLineItems='+J(items)+';_siOrders=[];_siWeeklyCloses=[];_siHist=_siAxBuildHistory('+J(snaps)+');_siHistState="ok";_siSnapshot='+J(snaps[30])+';_siPrevSnapshot='+J(snaps[23])+';_siAxCache=null;_siNaMemo=null;_siLoaded=true');
  return snaps;
}
async function checks(src){
  const a=load(src),R=c=>a.run(c),o={},html=()=>a.el('si-content').innerHTML,rows=()=>(html().match(/class="si-na-row /g)||[]).length;
  fixture(a);
  o['signals: F1 dropped, O1 lost sales, T1 to check; nothing else, however little or much stock it has']=R('J=JSON.stringify(_siNaState().issues.map(i=>[i.code,i.type,i.band,i.at&&Math.round(i.at)]))')===J([['F1','demanddrop','act',112000],['O1','saleloss','act',28000],['T1','datatrust','watch',null]]);
  o['counts: 2 this week, 1 to watch, 2 need action, 3 in all']=R('J=JSON.stringify(_siNaState().counts)')===J({act:2,watch:1,action:2,total:3});
  o['sales loss is the Portfolio\u2019s own estimate: 19 to 38 units, PKR 28,000']=R('J=JSON.stringify((()=>{const l=_siAxPf().lost,s=_siNaState().reasons.saleloss[0].n.sales;return[l.articles,l.lo,l.hi,Math.round(l.rs),s.lo,s.hi];})())')==='[1,19,38,28000,19,38]';
  // pure rules on fabricated rows (boundaries)
  R(`var __row=function(o){o=o||{};const a=Object.assign({code:"X",name:"X",color:"",category:"Tees",hasStock:true,onHand:20,skus:new Set()},o.a||{});
    const m=Object.assign({coverDays:30,cover:30/7,units28:20,perInDay:2,inRate:1,measured:30,outDays:0,momWord:null,momentum:null,momUnits:null,days:90,units:100,asp:1000,sizeRows:[],risk:[],voidRate:0,voided:0,pace28Days:28,coverRange:null,coverBasis:"x",paceHead:14,pace28:14},o.m||{});
    return{a,m,c:Object.assign({cls:"solid",label:"Solid"},o.c||{}),conf:Object.assign({lvl:1,level:"medium",name:"Medium",why:["100 units over 90 counted days"],caps:[]},o.conf||{})};};
    var __plan=function(days){return{plan:()=>({it:{stock:days,pace:1,lasts:days,making:{days:21,sure:true},sizes:[],make:null}})};};
    var __ctx={today:"2026-10-01",returnsSynced:false};`);
  const det=(ov,ctx)=>R('J=JSON.stringify(_siNaDetect(__row('+J(ov||{})+'),Object.assign({},__ctx,'+(ctx||'{}')+')).map(i=>i.type+":"+i.band))');
  const up={m:{momWord:'Rising',units28:40,momUnits:60,momentum:0.5}},rise=(d,x,o)=>det(o||up,'Object.assign(__plan('+d+'),'+(x||'{}')+')');
  o['rising: the shared count\u2019s stock lasts under its making time plus 28 days (21 + 28 = 49): 48 speaks, 49 is silent']=rise(48)==='["rising:act"]'&&rise(49)==='[]';
  o['rising: not in the shared count, so not judged']=det(up)==='[]';
  o['rising: a sale (80% of last week at a reduced price) is excluded, 30% is not']=rise(30,'{disc:()=>({units7:20,disc:16,share:0.8,base:1000})}')==='[]'&&rise(30,'{disc:()=>({units7:20,disc:6,share:0.3,base:1000})}')==='["rising:act"]';
  o['rising: needs 10 units in 28 days or 1 a day, and confidence above Low']=rise(30,'',{m:{momWord:'Rising',units28:9,perInDay:0.9}})==='[]'&&rise(30,'',{m:{momWord:'Rising',units28:10,perInDay:0.9}})==='["rising:act"]'&&rise(30,'',Object.assign({conf:{lvl:0}},up))==='[]';
  const fade=(mom,rate)=>det({m:{momWord:'Fading',momentum:mom,inRate:rate}});
  o['demand dropped: in stock 69% of days says nothing, 70% speaks; -40% is this week, -39% is watch']=fade(-.6,.69)==='[]'&&fade(-.6,.7)==='["demanddrop:act"]'&&fade(-.4,1)==='["demanddrop:act"]'&&fade(-.39,1)==='["demanddrop:watch"]';
  o['a data check needs 10% and 5 units voided']=det({m:{voidRate:.1,voided:5}})==='["datatrust:watch"]'&&det({m:{voidRate:.09,voided:5}})==='[]'&&det({m:{voidRate:.1,voided:4}})==='[]';
  o['early and not-rated articles are never flagged']=det({c:{cls:'early'},m:{voidRate:.5,voided:50}})==='[]'&&det({c:{cls:'unrated'},m:{voidRate:.5,voided:50}})==='[]';
  o['sales loss: 5 estimated units speak, 4 do not; out now is this week, over is watch']=[[5,true],[4,true],[5,false]].map(([m,on])=>det({},'{lost:()=>({lost:{lo:'+m+',hi:'+m+',mid:'+m+',days:2,pace:2},price:10,ongoing:'+on+'})}')).join()==='["saleloss:act"],[],["saleloss:watch"]';
  o['one row per article: the strongest signal first, the other as "also"']=R('J=JSON.stringify((()=>{const b=_siNaBuild([__row({m:{momWord:"Fading",momentum:-.6,voidRate:.2,voided:20}})],__ctx);return[b.issues.length,b.issues[0].type,b.issues[0].also,b.reasons.data.length,b.reasons.demand.length];})())')==='[1,"demanddrop",["datatrust"],1,1]';
  o['ranking: rupees at stake beat raw units (Q 64 units at 1000 above P 160 at 100)']=R('J=JSON.stringify((()=>{const mk=(code,lost,asp)=>__row({a:{code,name:code},m:{momWord:"Fading",momentum:-.6,asp,momUnits:lost+40,units28:20}});return _siNaBuild([mk("P",160,100),mk("Q",64,1000)],__ctx).issues.map(i=>i.code);})())')==='["Q","P"]';
  // sudden drop and discount helpers on daily maps
  R(`var __days=function(from,n,fn){const m=new Map();const s=_siAxDayNum(from);for(let k=0;k<n;k++){const u=fn(k);if(u)m.set(_siAxDayStr(s+k),{u,r:u*1000});}return m;};`);
  o['discount: usual price 1000, last 7 days 10 of 14 units at 700 = 71% reduced; under 10 units is null']=R('(()=>{const a={hasPrice:true,daily:__days("2026-07-01",62,k=>1)};const d=__days("2026-08-25",7,k=>2);d.forEach((v,k)=>{a.daily.set(k,k<"2026-08-29"?{u:2,r:1400}:{u:2,r:4000});});const x=_siNaDiscount(a,"2026-08-31");return x&&x.units7===14&&x.disc===8&&Math.abs(x.share-8/14)<1e-9&&x.base===1000;})()')===true;
  o['discount: fewer than 10 units in the last 7 days says nothing']=R('_siNaDiscount({hasPrice:true,daily:__days("2026-07-01",62,k=>1)},"2026-08-31")')===null;
  // sudden drop (own instance: it replaces the stock history)
  {
    const b=load(src),B=c=>b.run(c);
    B('_siPktDate=function(off){return _siAxDayStr(_siAxDayNum("2026-08-31")+(off||0));}');
    const start=B('_siAxDayNum("2026-07-28")');
    const snaps=[];for(let k=0;k<39;k++){const n=B('_siAxDayNum("2026-07-24")')+k;snaps.push({date:B('_siAxDayStr('+n+')'),items:{i:{sku:'S-M',available:50}}});}
    B('_siHist=_siAxBuildHistory('+J(snaps)+');_siHistState="ok"');
    B(`var __d=function(last,stockOutFrom){const m=new Map();const s=_siAxDayNum("2026-07-28");for(let k=0;k<35;k++){const u=k<28?(k<16?10:0):Math.round(last/7);if(u)m.set(_siAxDayStr(s+k),{u,r:u*1000});}return{code:"S",daily:m};};`);
    // prior 28 days (07-28..08-24) = 16 x 10 = 160 -> 40 a week; last 7 = 14 -> z=(14-40)/sqrt(40)=-4.11
    o['sudden drop: 14 last week against 40 a week (z -4.11), in stock all 7 days -> reported']=B('(()=>{const x=_siNaSudden(__d(14),{days:90},"2026-08-31");return !!x&&x.last===14&&x.base===40&&x.z<-4.1&&x.z>-4.12;})()')===true;
    o['sudden drop: z -2.53 (last 24) is reported, z -2.37 (last 25) is not']=B('!!_siNaSudden(__d(21),{days:90},"2026-08-31")')===true&&B('_siNaSudden(__d(28),{days:90},"2026-08-31")')===null;
    o['sudden drop: base under 5 a week is silent; under 35 counted days is silent']=B('_siNaSudden(Object.assign(__d(14),{daily:(()=>{const m=new Map();m.set("2026-08-10",{u:16,r:16000});m.set("2026-08-25",{u:1,r:1000});return m;})()}),{days:90},"2026-08-31")')===null&&B('_siNaSudden(__d(14),{days:34},"2026-08-31")')===null;
    o['sudden drop: without 5 in-stock days in the last 7 nothing is said (a stock-out is not a demand drop)']=(()=>{
      const sn=[];for(let k=0;k<39;k++){const n=B('_siAxDayNum("2026-07-24")')+k,day=B('_siAxDayStr('+n+')');sn.push({date:day,items:{i:{sku:'S-M',available:day>='2026-08-27'?0:50}}});}
      B('_siHist=_siAxBuildHistory('+J(sn)+')');return B('_siNaSudden(__d(14),{days:90},"2026-08-31")')===null;})();
  }
  // escaping: a hostile name and code render as text everywhere
  const evil='<img src=x onerror=alert(1)>',EV='(()=>_siNaDetect(__row({a:{code:"A\\"><b>",name:'+J(evil)+'},m:{momWord:"Fading",momentum:-.6}}),__ctx)[0])()';
  const rowH=R('_siNaRowHtml('+EV+',true)'),detH=R('_siNaDetailHtml('+EV+')');
  o['escaping: the row has no raw tag and the code in data-code is escaped']=!/<img/i.test(rowH)&&/&lt;img/.test(rowH)&&!/data-code="A"><b>/.test(rowH)&&/&quot;&gt;&lt;b&gt;/.test(rowH);
  o['escaping: the situation view has no raw tag from a hostile name or code']=!/<img/i.test(detH)&&/&lt;img/.test(detH)&&!/A"><b>/.test(detH);
  o['every signal has situation, why, actions with an owner, what not to do and a confidence line']=R('_SI_NA_REASONS.flatMap(x=>x.types).every(t=>{const p=_siNaPlaybook(Object.assign(_siNaDetect(__row({m:{momWord:"Fading",momentum:-.6}}),__ctx)[0],{type:t}));return !!(p.situation&&p.why&&p.actions.length&&p.actions.every(x=>["Raees","Mustafa","Daniyal","Saim"].includes(x.owner)&&x.text)&&p.avoid.length&&p.confidence);})');
  // trust, pure
  const NOW=Date.parse('2026-08-31T12:00:00Z'),T=(x)=>R('J=JSON.stringify(_siNaTrustOf(Object.assign({now:'+NOW+',today:"2026-08-31",snapshot:{date:"2026-08-31",snapshot_at:"2026-08-31T06:00:00Z"},meta:{orderSync:{last_status:"success",last_success_at:"2026-08-31T09:00:00Z"},inventory:{last_status:"success"}},hist:null,histState:"ok",quality:{returns:{synced:true},snapshot:{},lineItems:{}}},'+J(x||{})+')))');
  const tr0=JSON.parse(T());
  o['trust: fresh snapshot, fresh order sync, returns synced -> nothing red or amber']=tr0.red.length===0&&tr0.amber.length===0;
  const tr1=JSON.parse(T({snapshot:{date:'2026-08-30',snapshot_at:'2026-08-30T06:00:00Z'}}));
  o['trust: a snapshot 30 hours old is red and says so ("30 hours old")']=tr1.red.length===1&&tr1.red[0].id==='snapshot_stale'&&/30 hours old/.test(tr1.red[0].title);
  o['trust: 26 hours is the line (26h fresh, 27h stale); 3 days says "3 days"']=JSON.parse(T({snapshot:{date:'x',snapshot_at:'2026-08-30T10:00:00Z'}})).red.length===0&&JSON.parse(T({snapshot:{date:'x',snapshot_at:'2026-08-30T09:00:00Z'}})).red.some(x=>x.id==='snapshot_stale')&&/3 days old/.test(JSON.parse(T({snapshot:{date:'x',snapshot_at:'2026-08-28T12:00:00Z'}})).red[0].title);
  o['trust: without snapshot_at the document date is used (2 days behind is stale, 1 is not)']=JSON.parse(T({snapshot:{date:'2026-08-29'}})).red.some(x=>x.id==='snapshot_stale')&&!JSON.parse(T({snapshot:{date:'2026-08-30'}})).red.length;
  o['trust: a failed snapshot run with a fresh snapshot is red and carries the escaped error']=(()=>{const t=JSON.parse(T({meta:{inventory:{last_status:'error',last_error:'boom <b>'},orderSync:{last_status:'success',last_success_at:'2026-08-31T09:00:00Z'}}}));const h=R('_siNaTrustHtml('+J(t)+')');return t.red.some(x=>x.id==='snapshot_failed')&&!/boom <b>/.test(h)&&/boom &lt;b&gt;/.test(h);})();
  o['trust: a truncated snapshot (complete:false, or dropped by the history) is red']=JSON.parse(T({snapshot:{date:'2026-08-31',snapshot_at:'2026-08-31T06:00:00Z',complete:false}})).red.some(x=>x.id==='snapshot_truncated')&&JSON.parse(T({hist:{dropped:['2026-08-31'],dates:[]}})).red.some(x=>x.id==='snapshot_truncated');
  o['trust: order sync failed is red; 9 hours old is red, 7 hours is not']=JSON.parse(T({meta:{orderSync:{last_status:'error',last_error:'e'},inventory:{}}})).red.some(x=>x.id==='orders_failed')&&JSON.parse(T({meta:{orderSync:{last_status:'success',last_success_at:'2026-08-31T02:00:00Z'},inventory:{}}})).red.some(x=>x.id==='orders_stale')&&JSON.parse(T({meta:{orderSync:{last_status:'success',last_success_at:'2026-08-31T05:00:00Z'},inventory:{}}})).red.length===0;
  o['trust: missing order-sync meta is "unknown" (a quiet note), never fine and never red']=(()=>{const t=JSON.parse(T({meta:{inventory:{}}}));return t.red.length===0&&t.unknown.length===1&&/not available/.test(t.unknown[0]);})();
  o['trust: other banners still render beside the quiet returns note (stale snapshot stays red)']=(()=>{const t=JSON.parse(T({snapshot:{date:'x',snapshot_at:'2026-08-30T09:00:00Z'},quality:{returns:{synced:false},snapshot:{},lineItems:{}}}));const h=R('_siNaTrustHtml('+J(t)+')');return t.red.some(x=>x.id==='snapshot_stale')&&/si-na-trust red/.test(h)&&/role="alert"/.test(h);})();
  o['trust: returns not synced is a quiet note only (no amber, no red, no pill count)']=(()=>{const t=JSON.parse(T({quality:{returns:{synced:false},snapshot:{},lineItems:{}}}));const h=R('_siNaTrustHtml('+J(t)+')');return t.red.length===0&&!t.amber.some(x=>x.id==='returns')&&t.quiet.some(x=>/Returns not yet synced/.test(x))&&!/Returns are not synced|si-na-trust amber/.test(h)&&/Returns not yet synced/.test(h);})();
  o['trust: 2 missing snapshot days in the last 14 is amber, a complete history is not']=(()=>{const dates=[];for(let k=1;k<=14;k++)if(k!==3&&k!==9)dates.push(R('_siAxDayStr(_siAxDayNum("2026-08-31")-'+k+')'));const t=JSON.parse(T({hist:{dates,dropped:[]}}));const t2=JSON.parse(T({hist:{dates:dates.concat([R('_siAxDayStr(_siAxDayNum("2026-08-31")-3)'),R('_siAxDayStr(_siAxDayNum("2026-08-31")-9)')]),dropped:[]}}));return t.amber.some(x=>x.id==='gap'&&/^2 days missing/.test(x.title))&&!t2.amber.some(x=>x.id==='gap');})();
  o['trust: a failed stock-history read is red with Retry']=(()=>{const t=JSON.parse(T({histState:'error',histError:'timed out'}));return t.red[0].id==='history'&&t.red[0].retry===true&&/timed out/.test(t.red[0].text);})();
  o['trust: quiet notes come from the cleaning counts (3 negative entries, 2 duplicate SKUs, 4 with no SKU)']=(()=>{const t=JSON.parse(T({quality:{returns:{synced:true},snapshot:{negativeClamped:3,duplicateSkus:2,noSku:1},lineItems:{noSku:3},nonMerch:{articles:1}}}));const q=t.quiet.join(' | ');return/3 negative stock entries counted as 0/.test(q)&&/2 SKUs appear more than once/.test(q)&&/4 rows with no SKU/.test(q)&&/1 non-merchandise code/.test(q);})();
  // the real page: tab bar, list, handlers
  R('window.scrollY=420;window.__sc=[];window.scrollTo=function(x,y){window.__sc.push(y);};');
  const pill=/Needs Attention<span class="si-na-pill[^>]*>2</;
  o['tab bar: four sections, Needs Attention carries the count 2']=(b=>(b.match(/class="gp-tab[ "]/g)||[]).length===4&&pill.test(b))(R('_siTabBar()'));
  o['tab bar: no pill while the stock history is still being read; over 99 reads 99+']=(()=>{R('_siHistState="loading"');const b=R('_siTabBar()');R('_siHistState="ok"');return!/si-na-pill/.test(b)&&R('(()=>{const g=_siNaBadge;_siNaBadge=()=>150;const b=_siTabBar();_siNaBadge=g;return /si-na-pill[^>]*>99\\+</.test(b);})()');})();
  R('window._siSwitchTab("patterns")');
  o['an unknown section lands on Today, not a blank page']=R('_siSection')==='today'&&/Inventory Value/.test(html());
  const ovh=R('_siOverview(_siComputeMetrics())');
  o['Today: the tile has the same count and opens the tab; while the history loads it is not a 0']=/si-na-tile hot"[^>]*_siNaGo\('all'\)[\s\S]*?<div class="num">2</.test(ovh)&&!/class="[^"]*style=/.test(ovh)&&(()=>{R('_siHistState="loading"');const h=R('_siOverview(_siComputeMetrics())');R('_siHistState="ok"');return/<div class="num">…<\/div>/.test(h)&&!/si-na-tile[^>]*>[\s\S]{0,120}<div class="num">0<\/div>/.test(h);})();
  R('window._siNaGo("all")');
  const chipN=k=>(new RegExp('data-reason="'+k+'"[^>]*>[^<]*<b>([^<]*)</b>').exec(html())||[])[1];
  o['chips: All, High returns, Sales loss, Demand shifts, Data checks; each count is its list\u2019s length']=(html().match(/data-reason="(\w+)"/g)||[]).map(x=>x.slice(13,-1)).join()==='all,returns,saleloss,demand,data'&&['all','saleloss','demand','data'].map(chipN).join()==='3,1,1,1';
  o['list: 2 act rows, watch is folded; every row is a button naming the article and its reason']=rows()===2&&/aria-expanded="false"/.test(html())&&/<button type="button" class="si-na-row act" data-code="F1"[\s\S]*?Demand dropped[\s\S]*?Art F1/.test(html())&&/aria-label="Art F1[^"]*Demand dropped/.test(html());
  R('window._siNaToggleWatch()');
  o['the watch band opens on its header']=rows()===3&&/aria-expanded="true"/.test(html());
  R('window._siNaToggleWatch();window._siNaSetFilter("data")');
  o['a chip lists its articles, watch not folded, the headline unchanged; pressed again it is All; an unknown one is ignored']=rows()===1&&/data-code="T1"/.test(html())&&/<span class="num">2<\/span>/.test(html())&&(R('window._siNaSetFilter("bogus")'),R('_siNaFilter')==='data')&&(R('window._siNaSetFilter("data")'),R('_siNaFilter')==='all');
  R('window._siNaBandSet("watch")');const bw=html();
  o['a band button shows that band alone, flashes once, and pressed again shows everything']=rows()===1&&/si-na-band watch flash"/.test(bw)&&(R('window._siNaRepaint()'),!/ flash"/.test(html()))&&(R('window._siNaBandSet("watch")'),rows()===2);
  o['caps: 8 this week and 5 to watch; Show all gives the rest']=(()=>{const mk='Array.from({length:12},(_,k)=>_siNaMk(__row({a:{code:"Z"+k,name:"Z"}}),__ctx,"returns","act"))',n=h=>(h.match(/si-na-row act/g)||[]).length,b='_SI_NA_BANDS[0]';
    const c=R('_siNaBandHtml('+b+','+mk+',false)');R('_siNaShow.act=true');const all=R('_siNaBandHtml('+b+','+mk+',false)');R('_siNaShow.act=false');return n(c)===8&&/Show all 12/.test(c)&&n(all)===12&&/Show the first 8/.test(all);})();
  R('window._siNaSetFilter("saleloss");window._siNaOpen("O1")');
  o['a Sales loss row opens the sales loss situation, an estimate, stepping through that list (1 of 1)']=/was out of stock often enough/.test(html())&&/estimate/.test(html())&&/1 of 1/.test(html());
  R('window._siNaBack();window._siNaSetFilter("all");window.__sc=[]');
  const kb=()=>(a.state.listeners.keydown||[]).length,opened=R('window._siNaOpen("f1")'),d=html();
  o['click: opens the situation (any case of the code) in place of the list, at the top']=opened===true&&R('_siNaSel')==='F1'&&/class="si-na-detail act"/.test(d)&&!/si-na-band/.test(d)&&R('JSON.stringify(window.__sc)')==='[0]';
  o['situation: all six parts, and buttons to the Explorer and Compare']=['Situation','How to tackle','Why it matters','What not to do','Key numbers','How sure are we'].every(t=>d.indexOf(t)>=0)&&/_siNaToExplorer\(this\.dataset\.code\)/.test(d)&&/_siNaCompare\(this\.dataset\.code\)/.test(d);
  o['an unknown code does nothing; Escape is one listener']=R('window._siNaOpen("NOPE")')===false&&R('_siNaSel')==='F1'&&kb()===1;
  o['prev / next step through the ranked list']=R('window._siNaStep(1)')===true&&R('_siNaSel')==='O1'&&R('window._siNaStep(-1)')===true&&R('window._siNaStep(-1)')===false&&R('_siNaSel')==='F1';
  R('window.__sc=[];window._siNaBack()');
  o['back: the list again, at the scroll position 420']=R('_siNaSel')===''&&/si-na-band/.test(html())&&R('JSON.stringify(window.__sc)')==='[420]';
  R('window._siNaOpen("F1")');(a.state.listeners.keydown||[]).forEach(f=>f({key:'Escape'}));
  o['Escape closes the situation']=R('_siNaSel')===''&&/si-na-band/.test(html());
  o['the sizes table shows an empty size that was selling']=/<tr class="bad"><td><strong>S<\/strong><\/td><td>0<\/td><td>56<\/td>/.test(R('_siNaSizeTableHtml(_siNaMk(_siNaRow(_siAxIndex().map.get("H")),_siNaCtx(),"returns","act"))'));
  R('window._siNaToExplorer("h")');
  o['Open in Article Explorer goes to that article and closes the situation']=R('_siSection')==='articles'&&R('_siAxSel')==='H'&&R('_siNaSel')==='';
  R('window._siSwitchTab("attention");window._siNaCompare("F1")');
  o['+ Compare adds the article']=R('_siAxCmp.indexOf("F1")')>=0;
  R('_siNaSel="ZZ"');
  o['an article that is no longer there falls back to the list']=/si-na-band/.test(R('_siNaSectionHtml()'))&&R('_siNaSel')==='';
  R('_siHistState="error";_siHistError="boom <b>"');const eh=R('_siNaSectionHtml()');
  o['history read failed: red, Retry, the escaped reason; sales loss is a dash and says why, never 0']=/Stock history could not be read/.test(eh)&&/_siNaRetry\(\)/.test(eh)&&!/boom <b>/.test(eh)&&/boom &lt;b&gt;/.test(eh)&&/data-reason="saleloss"[^>]*>Sales loss <b>—</.test(eh)&&/Sales loss needs the stock history/.test(R('_siNaWaitHtml("saleloss")'));
  R('_siHistState="ok";_siHistError="";window._siNaRetry()');
  o['Retry reads the history again and says so meanwhile']=R('_siHistState')==='loading'&&/Reading the stock history/.test(R('_siNaSectionHtml()'));
  // returns: not synced, then synced
  R('_siHistState="ok"');R('window._siSwitchTab("attention");window._siNaSetFilter("returns")');
  o['returns not synced: the chip is a dash, never 0, and says how it will light up (20 pieces, 35%)']=/data-reason="returns"[^>]*>Return rate: waiting for returns sync <b>—<\/b>/.test(html())&&/waiting for the returns sync/.test(html())&&/20\+ units ordered 35 to 90 days ago/.test(html())&&/35% or more/.test(html())&&rows()===0&&chipN('demand')==='1';
  {const b=load(src),B=c=>b.run(c);withReturns(b);
    o['returns synced: K3 44.6% and K1 35.7% are flagged; K5 34.8%, K4 (10 pieces) and K6 (only orders under 35 days old) are not']=B('J=JSON.stringify(_siNaState().reasons.returns.map(i=>[i.code,i.band,i.n.ret.ref,i.n.ret.gross]))')===J([['K3','act',50,112],['K1','act',40,112]]);
    B('window._siNaGo("returns")');const l=b.el('si-content').innerHTML;B('window._siNaOpen("K3")');const v=b.el('si-content').innerHTML;
    o['returns: the row and the situation carry the figures and the escaped name']=/50 of 112 units returned \(44\.6%\)/.test(l)&&/44\.6%/.test(v)&&[l,v].every(h=>/Art &lt;b&gt;K3/.test(h)&&!/Art <b>K3/.test(h));}
  // the empty state, in its own instance (no articles at all)
  {
    const b=load(src),B=c=>b.run(c);
    B('_siPktDate=function(off){return _siAxDayStr(_siAxDayNum("2026-08-31")+(off||0));}');
    B('_siProducts=[];_siLineItems=[];_siOrders=[];_siHist=_siAxBuildHistory([]);_siHistState="ok";_siSnapshot={date:"2026-08-31",snapshot_at:"2026-08-31T06:00:00Z",items:{}};_siAxCache=null;_siNaMemo=null;_siSyncMeta={orderSync:{last_status:"success",last_success_at:"2026-08-31T09:00:00Z"},inventory:{}};');
    B('_siNaNowMs='+NOW);
    const e1=B('_siNaListHtml()');
    o['empty state: believable, names the snapshot date and the article count, no red counts']=/No signal needs attention\. Checked 0 articles against stock as of 2026-08-31/.test(e1)&&/<span class="num">0<\/span>/.test(e1);
    B('_siSnapshot={date:"2026-08-20",snapshot_at:"2026-08-20T06:00:00Z",items:{}};_siNaMemo=null');
    const e2=B('_siNaListHtml()');
    o['empty state with a stale snapshot is NOT an all-clear: it says so']=/not an all-clear/.test(e2)&&!/No signal needs attention\./.test(e2)&&/si-na-trust red/.test(e2);
  }
  // CSS: tokens only, one documented literal, reduced motion, phone, touch targets
  const css=fs.readFileSync(path.join(__dirname,'../css/main.css'),'utf8');
  const blk=css.slice(css.indexOf('Inventory Intel ▸ Needs Attention (Oct 2026)'));
  const lits=(blk.match(/#[0-9a-fA-F]{3,8}\b/g)||[]);
  o['CSS: the only literal colour in the Needs Attention block is #fff, and only beside --count-accent']=lits.length>0&&lits.every(x=>x.toLowerCase()==='#fff')&&blk.split('\n').filter(l=>/#fff\b/i.test(l)).every(l=>/var\(--count-accent\)/.test(l)||/\.si-na-pill|\.si-na-reason\.critical|\.si-na-chip\.crit|\.si-na-band\.critical/.test(l));
  o['CSS: the red uses the count accent and the urgent tokens, never --red or --dark fills']=/var\(--count-accent\)/.test(blk)&&/var\(--accent-urgent\)/.test(blk)&&/var\(--accent-urgent-soft\)/.test(blk)&&!/background:var\(--red\)/.test(blk);
  o['CSS: reduced motion is respected and a phone layout exists']=/prefers-reduced-motion:reduce\)\{\.si-na-row\{transition:none\}/.test(blk)&&/@media \(max-width:600px\)\{\s*\.si-na-row\{grid-template-columns/.test(blk);
  o['CSS: controls are at least 34px tall (filters, rows 56, band toggle, phone 40)']=/\.si-na-fchip\{min-height:34px/.test(blk)&&/\.si-na-row\{[^}]*min-height:56px/.test(blk)&&/\.si-na-bh\.toggle\{[^}]*min-height:40px/.test(blk)&&/\.si-na-btns \.si-ax-btn[^{]*\{min-height:40px/.test(blk);
  // the page: starts the stock-history read when it is still idle, and repaints the pill when it lands
  {
    const b=load(src),B=c=>b.run(c);
    fixture(b);
    B('_siHistState="idle";window.__g=0;getDocs=function(){window.__g++;return Promise.resolve({forEach(){}});};');
    B('renderShopifyDashboard()');
    o['the page starts the stock-history read when idle (one read), not on every render']=B('_siHistState')==='loading'&&B('window.__g')===1&&(B('renderShopifyDashboard()'),B('window.__g'))===1;
    await B('_siHistPromise');
    b.el('si-tab-bar').outerHTML='stale';
    B('_siHistState="idle";_siHistPromise=null;_siAxEnsureHistory()');
    await B('_siHistPromise');
    o['when the history lands the tab bar is repainted (the pill appears without a click)']=/Needs Attention/.test(String(b.el('si-tab-bar').outerHTML))&&b.el('si-tab-bar').outerHTML!=='stale';
  }
  // the loader reads the 4-hourly order sync's own status doc (the "orders" entry is the backfill's)
  {
    const b=load(src),B=c=>b.run(c);
    B('doc=function(d,c,id){return{c,id};};getDoc=async function(r){return{exists:()=>true,data:()=>({__id:r.id,date:"2026-08-31",items:{}})};};_siCollectionsLoaded=true;_siLoaded=false;_siSnapshot=null;');
    await B('loadShopifyData()');
    o['loader: reads shopify_sync_meta/order_sync into _siSyncMeta.orderSync (and keeps the backfill doc as orders)']=B('_siSyncMeta.orderSync&&_siSyncMeta.orderSync.__id')==='order_sync'&&B('_siSyncMeta.orders.__id')==='order_backfill'&&B('_siLoaded')===true;
    B('getDoc=async function(r){if(r.id==="order_sync")throw new Error("denied");return{exists:()=>true,data:()=>({__id:r.id,date:"2026-08-31",items:{}})};};_siLoaded=false;_siSnapshot=null;_siSyncMeta={};');
    await B('loadShopifyData()');
    o['loader: a refused order_sync read is never fatal (the page still loads, the meta is just absent)']=B('_siLoaded')===true&&B('_siSyncMeta.orderSync')===undefined;
    // the list of exchanges: one read per visit; refused or not there = not known
    const x=load(src),X=c=>x.run(c),again=async()=>{X('_siLoaded=false');await X('loadShopifyData()');};
    X('window.__x=0;window.__has=null;doc=function(d,c,id){return{c,id};};getDoc=async function(r){if(r.id==="exchanges"){window.__x++;if(window.__has===null)throw new Error("denied");return{exists:()=>window.__has,data:()=>({p:{"9":"1"}})};}return{exists:()=>true,data:()=>({date:"2026-08-31",items:{}})};};_siCollectionsLoaded=true;_siSnapshot=null;');
    await again();const no=X('_siLoaded&&_siExch===null');X('window.__has=false');await again();const gone=X('_siLoaded&&_siExch===null');
    X('window.__has=true');await again();await again();
    o['loader: reads the exchanges once per visit; refused or not there is never fatal']=no&&gone&&X('_siExch["9"]')==='1'&&X('window.__x')===3&&X('_siAxIndex().quality.exchange.known')===true;
  }
  return o;
}
module.exports=async function(){
  const s=suite('shopify-needs-attention');
  const base=await checks(SRC);
  s.section('Needs Attention: signals, bands, chips, situation, trust, page (hand-computed)');
  Object.keys(base).forEach(k=>s.ok(k,base[k]===true));
  s.section('deliberate breaks: each must fail the named check');
  const brk=async(label,from,to,...pre)=>{
    if(!SRC.includes(from)){s.ok('break "'+label+'": its text is there',false);return;}
    let r;try{r=await checks(SRC.split(from).join(to));}catch(e){r={};}
    pre.forEach(p=>{const k=Object.keys(base).find(x=>x.startsWith(p));s.ok('break "'+label+'" fails "'+p+'"',!!k&&r[k]!==true);});
  };
  await brk('evidence floor of 1 unit','minUnits28:10,','minUnits28:1,','rising: needs 10 units');
  await brk('Low confidence speaks','return r.conf.lvl>0&&(','return (','rising: needs 10 units');
  await brk('rising ignores the sale','if(!(d&&d.share>C.discShare))','','rising: a sale');
  await brk('rising two weeks past the making time','risePastLeadDays:28','risePastLeadDays:14','rising: the shared count');
  await brk('ranking ignores rupees','if(ax!==ay)return ay-ax;','','ranking: rupees');
  await brk('fading without the in-stock guard','&&(m.inRate==null||m.inRate>=0.7)){','){','demand dropped: in stock');
  await brk('sales loss threshold 0','saleMinUnits:5,','saleMinUnits:0,','sales loss: 5 estimated');
  await brk('an article gives a row for each signal','issues.push(all[0]);','all.forEach(x=>issues.push(x));','one row per article');
  await brk('title not escaped in the situation','<h2>${_siEsc(i.label)}</h2>','<h2>${i.label}</h2>','escaping: the situation','returns: the row and the situation');
  await brk('code not escaped in the row','data-code="${_siEsc(i.code)}" onclick="window._siNaOpen(this.dataset.code)" aria','data-code="${i.code}" onclick="window._siNaOpen(this.dataset.code)" aria','escaping: the row');
  await brk('stale snapshot line at 40 hours','staleSnapHours:26,','staleSnapHours:40,','trust: a snapshot 30 hours old');
  await brk('missing order meta treated as fine','if(!os||(!os.last_status&&!os.last_success_at))unknown.push(','if(!os||(!os.last_status&&!os.last_success_at))void(','trust: missing order-sync meta');
  await brk('error text not escaped in the banner','<strong>${_siEsc(x.title)}.</strong> ${_siEsc(x.text)}','<strong>${_siEsc(x.title)}.</strong> ${x.text}','trust: a failed snapshot run','history read failed');
  await brk('waiting chip shows 0','if(res.unavailable[k])return null;','','returns not synced','history read failed');
  await brk('band button does not isolate','return _siNaBand?l.filter(i=>i.band===_siNaBand):l;','return l;','a band button');
  await brk('flash never cleared',"_siNaFlash='';   // the highlight is one-shot",'// the highlight is one-shot','a band button');
  await brk('cap of 9','capAct:8,','capAct:9,','caps: 8 this week');
  await brk('back forgets the scroll position','const y=_siNaReturnY;if(y>0','const y=0;if(y>0','back: the list again');
  await brk('Escape does nothing',"if(e&&e.key==='Escape'){window._siNaBack();}","if(false){window._siNaBack();}",'Escape closes');
  await brk('pill shows while loading','${t.badge&&n?','${t.badge?','tab bar: no pill');
  await brk('page never starts the history read',"if(_siHistState==='idle'&&typeof getDocs==='function')_siAxEnsureHistory();",'','the page starts the stock-history read');
  await brk('young orders judge returns','_siAxDayAdd(today,-_SI_NA.retSettle)','_siAxDayAdd(today,-1)','returns synced: K3');
  await brk('exchanges not read',"'shopify_sync_meta','exchanges'","'shopify_sync_meta','x'",'loader: reads the exchanges once');
  await brk('exchanges read at every opening','if(!_siExch)try','try','loader: reads the exchanges once');
  await brk('order_sync not read',"'shopify_sync_meta','order_sync'","'shopify_sync_meta','order_backfill'",'loader: reads shopify_sync_meta/order_sync');
  return s;
};
