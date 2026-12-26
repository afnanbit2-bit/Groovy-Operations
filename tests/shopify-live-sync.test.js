/* The hidden Shopify live sync (docs/claude/shopify-live-sync.md): netlify/lib/shopify-gql.js, sx-count.js, sx-sync.js, sx-probe.js
   and the three functions. The shipped code runs against tests/sx-fake.js with a made-up clock and made-up orders.
   NOT proven here: real Shopify costs and speed, real Firestore, Netlify (that is what SX_RUN=probe is for). */
'use strict';
const path=require('path'),fs=require('fs'),Module=require('module');
const {suite,ROOT}=require('./harness');
const J=JSON.stringify,lib=f=>path.join(ROOT,'netlify',f);
// firebase-admin is not installed in CI: a stand-in that hands out whatever `cur` holds, and complains when nothing should touch it
const cur={db:null,tokens:{}};
const admin={apps:[1],initializeApp(){},credential:{cert:()=>({})},auth:()=>({verifyIdToken:async t=>{if(!cur.tokens[t])throw new Error('bad token');return cur.tokens[t];}}),
  firestore:Object.assign(()=>{if(!cur.db)throw new Error('TOUCHED FIRESTORE');return cur.db;},{FieldValue:{serverTimestamp:()=>'TS'}})};
const load0=Module._load;Module._load=function(r,...a){return r==='firebase-admin'?admin:load0.call(this,r,...a);};
let S,C,G,P,F,fn={};
for(const k of Object.keys(require.cache))if(/netlify[\\/](lib|functions)[\\/](shopify|sx)-/.test(k))delete require.cache[k]; // another suite may have loaded them with its own stand-in
try{
  G=require(lib('lib/shopify-gql.js'));C=require(lib('lib/sx-count.js'));S=require(lib('lib/sx-sync.js'));P=require(lib('lib/sx-probe.js'));F=require('./sx-fake.js');
  for(const f of['shopify-sync-background','shopify-sync-night-background','shopify-sync-repair-background'])fn[f]=require(lib('functions/'+f+'.js'));
}finally{Module._load=load0;}
const at=s=>Date.parse(s)/1000; // UTC
const A='101',B='102',X='103'; // sizes of product 8001; X belongs to 8002

function world(start,firstDay){
  const w={t:at(start)};w.clock={now:()=>w.t,sleep:async s=>{w.t+=s;}};
  w.db=F.fakeDb();w.shop=F.fakeShop(()=>w.t);w.stats={};w.cfg={firstDay:firstDay||C.addDays(C.dayOf(w.t),-1)};
  w.env=()=>({fs:S.store(w.db),clock:w.clock,cfg:w.cfg,sh:G.shopify({post:w.shop.post,clock:w.clock,stats:w.stats})});
  w.run=()=>S.run(w.env());w.night=()=>S.night(w.env());
  w.at=s=>{w.t=at(s);return w;};
  w.sync=()=>w.db.data(S.SYNC);w.stock=()=>C.unpack(w.db.data(S.STOCK).z);w.pace=()=>C.unpack(w.db.data(S.PACE).z);
  w.day=d=>w.db.data(S.DAILY+'/day_'+d);w.cells=d=>C.cells(w.day(d));w.year=(p,y)=>{const d=w.db.data(S.DAILY+'/'+p+'_'+y);return d&&C.unpack(d.z);};
  w.sum=()=>J([...w.db.D].filter(([p])=>/day_|close_|stock$/.test(p)).sort().map(([p,x])=>[p,x.data.o,x.data.r,x.data.z&&C.text(C.unpack(x.data.z))]));
  w.shop.add(A,10);w.shop.add(B,5);w.shop.add(X,3,'8002');
  return w;
}
const cell=(c,v)=>c[v]?J(c[v]):null,row=(s,c,r,n,b)=>J({s,c:c||0,r:r||0,n:n||0,b:b||0});

module.exports=async function(){
  const s=suite('shopify-live-sync');const D='2026-12-10';let w,r;

  s.section('off switch: nothing is touched');
  const env0=process.env.SX_RUN,f0=global.fetch;let fetched=0;global.fetch=async()=>{fetched++;throw new Error('TOUCHED SHOPIFY');};
  const errLog=console.error,outLog=console.log;console.error=()=>{};
  try{
    for(const v of[undefined,'','0','true','on',' 1']){
      if(v===undefined)delete process.env.SX_RUN;else process.env.SX_RUN=v;cur.db=null;
      const out=[];for(const f in fn)out.push((await fn[f].handler({httpMethod:'POST',body:J({idToken:'o',from:D})})).statusCode);
      s.eq('SX_RUN='+J(v)+': run, night and repair return, repair refuses',J([out,fetched]),J([[200,200,409],0]));
    }
    process.env.SX_RUN='probe';cur.db=null;
    s.eq('probe mode: the night job and the repair stay off',J([(await fn['shopify-sync-night-background'].handler()).statusCode,(await fn['shopify-sync-repair-background'].handler({httpMethod:'POST',body:'{}'})).statusCode,fetched]),J([200,409,0]));

    s.section('repair: owners only');
    process.env.SX_RUN='1';const sv=process.env.FIREBASE_SERVICE_ACCOUNT;process.env.FIREBASE_SERVICE_ACCOUNT='{}';
    w=world('2026-12-10T10:00:00Z');await w.run();cur.db=w.db;cur.tokens={o:{email:'Afnan@groovy.op'},m:{email:'mustafa@groovy.op'}};
    const rep=async b=>(await fn['shopify-sync-repair-background'].handler({httpMethod:'POST',body:J(b)})).statusCode;const before=w.db.log.length;
    s.eq('no token, bad token, not an owner, bad day, future day',J([await rep({}),await rep({idToken:'zz',from:D}),await rep({idToken:'m',from:D}),await rep({idToken:'o',from:'2026-02-30'}),await rep({idToken:'o',from:'2099-01-01'})]),J([400,401,403,400,400]));
    s.eq('none of them wrote',w.db.log.length,before);
    s.eq('an owner: only the marker moves',J([await rep({idToken:'o',from:D}),w.db.log.slice(before),w.sync().redo]),J([200,[S.SYNC],C.dayStart(D)]));
    if(sv===undefined)delete process.env.FIREBASE_SERVICE_ACCOUNT;else process.env.FIREBASE_SERVICE_ACCOUNT=sv;

    s.section('a scheduled run that cannot start says so and does not throw');
    w=world('2026-12-10T10:00:00Z');cur.db=w.db;
    await fn['shopify-sync-background'].handler();
    s.ok('the error is in sync_err only',/TOUCHED SHOPIFY/.test(w.db.data(S.ERR).err)&&J([...w.db.D.keys()])===J([S.ERR]));
  }finally{if(env0===undefined)delete process.env.SX_RUN;else process.env.SX_RUN=env0;global.fetch=f0;cur.db=null;console.error=errLog;console.log=outLog;}

  s.section('first fill, then replace and never add');
  w=world('2026-12-10T10:00:00Z');w.shop.add(C.TIP,-11300,'8009');let o=w.shop.sell([[A,2]]);
  r=await w.run();
  s.eq('stock, committed, net sold today',J(w.stock()),J({[A]:[8,0,2],[B]:[5,0],[X]:[3,0]}));
  s.ok('ready, 1 page, stock ok',w.sync().ready===true&&r.stockOk&&r.full&&r.pages===1);
  s.eq('the picture holds numbers only',w.day(D).o[o.id],J([o.made,o.updated,0,[[A,2,1500,[],1500,[]]]]));
  let was=w.sum(),rev=w.sync().rev;
  for(let i=0;i<4;i++){w.t+=900;await w.run();}
  s.eq('read 4 more times: the same records',w.sum(),was);
  s.ok('and the stock record was not written again',w.db.log.filter(p=>p===S.STOCK).length===1&&w.sync().rev===rev+4);

  s.section('swap, cancel, return, restock types');
  w=world('2026-12-10T10:00:00Z');await w.run();w.t+=60;
  const swap=w.shop.sell([[A,1]]),can=w.shop.sell([[A,1]]),ret=w.shop.sell([[B,2]]),del=w.shop.sell([[null,1]]),tip=w.shop.sell([[C.TIP,1],[X,1]]);
  w.at('2026-12-10T10:15:00Z');await w.run();
  w.t+=60;swap.lines.push({v:B,q:1});w.shop.sizes.get(B).a--;swap.edited=1;w.shop.refund(swap,[[0,1,'CANCEL']]);can.cancelled=w.t;w.shop.refund(can,[[0,1,'CANCEL']]);
  w.at('2026-12-10T10:30:00Z');await w.run();
  s.eq('swap A to B and one cancel: A sold 2, 2 gone',cell(w.cells(D),A),row(2,2));
  s.eq('OTHER is empty: every move is explained',w.day(D).x,'{}');
  w.at('2026-12-10T19:00:00Z');await w.run();                                         // midnight PKT
  w.at('2026-12-11T06:00:00Z');w.shop.refund(ret,[[0,1,'RETURN']]);w.t+=5;w.shop.refund(ret,[[0,1,'NO_RESTOCK']]);
  const odd=w.shop.sell([[X,1]]);w.shop.refund(odd,[[0,1,'LEGACY_RESTOCK']]);
  w.at('2026-12-11T06:15:00Z');await w.run();
  s.eq('B: 3 sold; 1 returned and 1 not put back, on the ORDER day',cell(w.cells(D),B),row(3,0,1,1));
  s.eq('B came back on its own day',cell(w.cells('2026-12-11'),B),row(0,0,0,0,1));
  s.eq('an unknown restock type lowers the sale and explains no stock',cell(w.cells('2026-12-11'),X),row(1,0,0,1));
  s.eq('an unknown type leaves nothing in OTHER (stock did not move)',w.day('2026-12-11').x,'{}');
  s.ok('a line of a deleted item counts only in the total',cell(w.cells(D),'none')===row(1)&&!!del);
  s.ok('the tip item is nowhere',!J([...w.db.D]).includes(C.TIP)&&w.cells(D)[X].s===1&&!!tip);
  const fl=async(x)=>{const q=w.shop.sell([[A,1]],x);w.t+=60;await w.run();return JSON.parse(w.day('2026-12-11').o[q.id])[2];};
  s.eq('flags: replacement by EX number or tag Exchange_order (2), original by tag Exchange (16), draft order, edited',J([await fl({name:'EX2240'}),await fl({tags:['Exchange']}),await fl({tags:['Exchange_order']}),await fl({source:'shopify_draft_order'}),await fl({edited:1})]),J([2,16,2,4,8]));

  s.section('midnight PKT and the night job');
  const c=w.db.data(S.DAILY+'/close_'+D);
  s.eq('the day closed once, at the first run after midnight',J([c.cut,w.sync().day,C.unpack(c.z)]),J([at('2026-12-10T19:00:00Z'),'2026-12-11',{[A]:10,[B]:2,[X]:2}]));
  w.at('2026-12-11T10:00:00Z');w.shop.sizes.get(A).a+=40;await w.run();                // a PO load: no order explains it
  s.eq('a load shows as OTHER today',JSON.parse(w.day('2026-12-11').x)[A],40);
  w.at('2026-12-11T19:00:00Z');await w.run();w.at('2026-12-11T19:50:00Z');r=await w.night();
  const y=w.year('8001','2026'),i=C.doy('2026-12-11');
  s.eq('year record: sold, came back, OTHER, closing',J([y[A].s[i-1],y[A].s[i],y[B].b[i],y[A].o[i],y[A].k[i]]),J([2,5,1,40,45]));
  s.eq('X and the deleted item sit in their own records',J([w.year('8002','2026')[X].s[i-1],w.year('none','2026').none.s[i-1]]),J([1,1]));
  const p1=J(w.pace()),n1=w.db.log.length;w.t+=30;r=await w.night();
  s.eq('run twice: no year record and no pace written again',J([r.yearWrites,J(w.pace())===p1,w.db.log.slice(n1).every(p=>/sync$|night$|day_/.test(p))]),J([0,true,true]));
  s.ok('the pace of 1 day found is marked too few',w.pace()[A][8]===1);
  for(const d of['14','15']){w.at('2026-12-'+d+'T19:00:00Z');await w.run();w.at('2026-12-'+d+'T19:50:00Z');await w.night();} // no run on 13 and 14 Dec (PKT)
  const gp=w.db.data(S.NIGHT).gaps,kk=C.closings(w.year('8001','2026')[A].k,gp,'2026');
  s.eq('days without a closing are unknown, the ones around them known',J([gp,kk.slice(i,i+5)]),J([['2026-12-13','2026-12-14'],[45,45,null,null,45]]));

  s.section('crash before and after every save; two runs; a slow old run');
  const crash=async(kind,after,job)=>{ // die at the first save, then let the next run come
    const z=world('2026-12-10T18:40:00Z');await z.run();z.t+=100;const q=z.shop.sell([[A,1],[X,1]]);z.at('2026-12-10T18:50:00Z');z.shop.refund(q,[[0,1,'CANCEL']]);z.at('2026-12-10T19:00:00Z');
    if(job==='night'){await z.run();z.at('2026-12-10T19:50:00Z');}
    const go=()=>job==='night'?z.night():z.run();
    if(kind){z.db.hook=async w1=>{if(w1===kind){z.db.hook=async()=>{throw new Error('dead');};throw new Error('dead');}};await go().catch(()=>{});z.db.hook=null;if(after)z.t+=after;}
    await go();z.t+=900;if(job!=='night')await z.run();else await z.night();
    return z.sum()+J(z.year('8001','2026')||0);};
  for(const job of['run','night']){const want=await crash(null,0,job);for(const k of['before','after'])s.eq(job+' killed '+k+' its save, then run again = a clean run',await crash(k,60,job),want);}
  w=world('2026-12-10T10:00:00Z');await w.run();
  let open;const gate=new Promise(f=>{open=f;});let held=false;w.at('2026-12-10T10:15:00Z');
  w.db.hook=async k=>{if(k==='before'&&!held){held=true;await gate;}};
  const slow=w.run();while(!held)await new Promise(f=>setImmediate(f));
  w.at('2026-12-10T10:30:00Z');w.shop.sell([[A,4]]);const quick=await w.run();open();const old=await slow;w.db.hook=null;
  s.ok('the slow old run is thrown away, the newer one stays',!quick.error&&/PRECONDITION/.test(old.error)&&w.stock()[A][0]===6&&w.sync().stock_at===at('2026-12-10T10:30:00Z'));
  s.ok('its error is in its own record',/PRECONDITION/.test(w.db.data(S.ERR).err)&&!('err' in w.sync()));
  const pair=await Promise.all([w.run(),w.run()]);
  s.eq('two at the same moment: one is saved',pair.filter(x=>!x.error).length,1);
  w=world('2026-12-10T10:00:00Z');const cre=await Promise.all([w.run(),w.run()]);
  s.eq('also on the very first run',cre.filter(x=>!x.error).length,1);

  s.section('broken stock reads');
  w=world('2026-12-10T10:00:00Z');for(let k=0;k<100;k++)w.shop.add(String(200+k),7);w.cfg.stockPage=25;await w.run();
  const step=async()=>{w.t+=900;return w.run();},n=()=>Object.keys(w.stock()).length;
  w.shop.hide.add(A);await step();s.eq('missing on the pages, found by id: no change',J([n(),w.stock()[A][0]]),J([103,10]));
  w.shop.hideById.add(A);r=await step();s.eq('not found at all: kept once',J([n(),r.note]),J([103,['not found, kept: 1 sizes']]));
  await step();s.eq('missing twice: dropped',J([n(),A in w.stock()]),J([102,false]));
  w.shop.hide.clear();w.shop.hideById.clear();await step();s.eq('back again',J([n(),w.stock()[A][0]]),J([103,10]));
  for(let k=0;k<20;k++){w.shop.hide.add(String(200+k));w.shop.hideById.add(String(200+k));}
  const st0=w.sync().stock_at;o=w.shop.sell([[B,1]]);r=await step();
  s.eq('over 5% missing: refused, the stock age stays, the order is saved',J([r.stockOk,n(),w.sync().stock_at===st0,!!w.day(D).o[o.id]]),J([false,103,true,true]));
  await step();await step();r=await step();s.eq('the same sizes missing 4 times: accepted, so it never freezes',J([r.stockOk,n()]),J([true,83]));
  w.shop.fail=(q,v)=>q==='sxSizes'&&v.after?{data:{productVariants:{nodes:[],pageInfo:{hasNextPage:false,endCursor:null}}}}:null;
  r=await step();s.eq('an empty page is never a short list',J([r.stockOk,n(),r.note]),J([false,83,['stock: empty page']]));
  w.shop.fail=null;w.shop.sizes.get(B).tracked=false;r=await step();s.eq('no number: the old one stays',J([w.stock()[B][0],r.note]),J([4,['no number: 1 sizes']]));
  w.shop.places=2;await step();s.eq('a second location rings',w.sync().bell,true);

  s.section('throttling, server errors, cut answers');
  w=world('2026-12-10T10:00:00Z');let k=0;w.shop.fail=()=>++k%2?{errors:[{message:'Throttled',extensions:{code:'THROTTLED'}}],extensions:{cost:{requestedQueryCost:60,throttleStatus:{maximumAvailable:2000,currentlyAvailable:0,restoreRate:100}}}}:null;
  let t0=w.t;r=await w.run();s.ok('throttled every other call: waits and finishes',!r.error&&r.stockOk&&w.stats.waits>=2&&w.t>t0);
  k=0;w.shop.calls.length=0;w.shop.fail=()=>{if(k++<2)throw Object.assign(new Error('HTTP 502'),{retry:true});};w.t+=900;t0=w.t;r=await w.run();
  s.eq('5xx: waits 2 and 4 s and halves the page',J([r.stockOk,w.t-t0,w.shop.calls.slice(0,3).map(x=>x[1].first)]),J([true,6,[250,125,62]]));
  w.shop.fail=q=>{if(q==='sxSizes')throw Object.assign(new Error('HTTP 502'),{retry:true});};w.t+=900;r=await w.run();s.ok('5xx for ever: no stock this run, orders still read',!r.error&&!r.stockOk&&r.full);
  w.shop.fail=q=>{if(q==='sxOrdersUpdated')throw new Error('HTTP 401');};w.t+=900;r=await w.run();s.ok('any other error: nothing saved but sync_err',r.error==='HTTP 401'&&w.db.log[w.db.log.length-1]===S.ERR);
  w.shop.fail=q=>q==='sxOrdersUpdated'?{data:{orders:{nodes:[],pageInfo:{}}},extensions:{search:[{warnings:[{message:'Invalid value'}]}]}}:null;w.t+=900;r=await w.run();s.ok('a filter Shopify ignored is an error, not an answer',/filter ignored/.test(r.error));
  w.shop.fail=null;w.shop.pageLines=1;w.t+=60;const long=w.shop.sell([[A,1],[B,1],[X,1]]);w.t+=900;await w.run();
  s.eq('an order cut on the page is read again whole',JSON.parse(w.day(D).o[long.id])[3].length,3);
  long.lines[0].odd=1;long.updated=w.t;w.t+=900;await w.run();const kept=w.day(D).o[long.id];
  s.eq('an order that does not add up is listed, the old picture stays',J([w.sync().bad,JSON.parse(kept)[1]<long.updated]),J([[long.id],true]));
  long.lines[0].odd=0;w.t+=900;await w.run();s.eq('and leaves the list when it does',J([w.sync().bad,JSON.parse(w.day(D).o[long.id])[1]===long.updated]),J([[],true]));
  w=world('2026-12-10T10:00:00Z');for(let q=0;q<130;q++)w.shop.sell([[B,0]],{made:w.t-3000+q,updated:w.t-3000+q});
  r=await w.run();s.eq('130 orders: 3 pages, all saved',J([r.pages,Object.keys(w.day(D).o).length]),J([3,130]));

  s.section('the HTTP client');
  const post=(st,body)=>G.httpPost({store:'shop.test',token:'tok',fetchFn:async(u,q)=>{post.u=u;post.q=q;if(st===0)throw new Error('socket');return{ok:st<300,status:st,json:async()=>{if(body===undefined)throw new Error('not json');return body;}};}})('query a{b}',{}).then(x=>x,e=>[e.message,!!e.retry]);
  s.eq('200, 429, 503, network, 200 without JSON, 401',J([await post(200,{data:1}),await post(429),await post(503,{}),await post(0),await post(200),await post(401,{})]),J([{data:1},['shopify: HTTP 429',true],['shopify: HTTP 503',true],['shopify: socket',true],['shopify: not json',true],['shopify: HTTP 401',false]]));
  s.ok('POST with the token to the GraphQL address',post.u==='https://shop.test/admin/api/'+G.API_VERSION+'/graphql.json'&&post.q.headers['X-Shopify-Access-Token']==='tok');
  const src=['shopify-gql','sx-probe'].map(f=>fs.readFileSync(lib('lib/'+f+'.js'),'utf8')).join('');
  s.ok('no customer field and no mutation in any query',Object.values(G.Q).every(q=>/^query /.test(q)&&!/customer|email|phone|address|firstName|lastName|note|displayName/i.test(q))&&!/["`]mutation/.test(src));

  s.section('late orders, short days, the repair');
  w=world('2026-12-10T10:00:00Z');await w.run();w.t+=60;o=w.shop.sell([[A,1]],{shows:at('2026-12-10T15:00:00Z')});
  for(const h of['11:00','15:15','19:00']){w.at('2026-12-10T'+h+':00Z');await w.run();}
  s.ok('an order that shows 5 hours late is missed by the runs',!w.day(D).o||!w.day(D).o[o.id]);
  w.at('2026-12-10T19:50:00Z');await w.night();s.eq('and saved by the night job, with no false OTHER',J([!!w.day(D).o[o.id],w.year('8001','2026')[A].s[C.doy(D)]]),J([true,1]));
  w.at('2026-12-11T05:00:00Z');await w.run();w.at('2026-12-11T05:10:00Z');w.shop.refund(o,[[0,1,'CANCEL']]);const real=o.updated;o.updated-=3600; // a change whose stamp is already behind the marker
  w.at('2026-12-11T05:30:00Z');await w.run();w.at('2026-12-11T19:00:00Z');await w.run();const miss=cell(w.cells(D),A);
  w.at('2026-12-11T19:50:00Z');await w.night();s.eq('a change with a late stamp: missed by the runs, saved by the 26-hour read',J([miss,cell(w.cells(D),A),real>o.updated]),J([row(1),row(1,1),true]));
  // plant a wrong picture of an old order, as a counting fault would have left it
  w.at('2026-12-19T19:00:00Z');await w.run();w.at('2026-12-19T19:50:00Z');await w.night();
  const dd=w.db.D.get(S.DAILY+'/day_'+D).data;dd.o[o.id]=dd.o[o.id].replace('['+J(A)+',1','['+J(A)+',9');dd.u=w.t+10;w.at('2026-12-20T19:00:00Z');await w.run();w.at('2026-12-20T19:50:00Z');await w.night();
  s.eq('the fault is in the year record',w.year('8001','2026')[A].s[C.doy(D)],9);
  await S.repair(w.env(),C.dayStart(D));await S.repair(w.env(),C.dayStart('2026-12-12'));
  s.eq('a second, later repair does not shorten the first',w.sync().redo,C.dayStart(D));
  w.t+=900;await w.run();w.at('2026-12-21T19:00:00Z');await w.run();w.at('2026-12-21T19:50:00Z');await w.night();
  s.eq('repair: right again, marker cleared',J([w.year('8001','2026')[A].s[C.doy(D)],w.sync().redo]),J([1,null]));

  s.section('review of 25 Dec 2026: repair and night races, orders that do not add up');
  w=world('2026-12-10T10:00:00Z');await w.run();for(const d of['10','11','12']){w.at('2026-12-'+d+'T19:00:00Z');await w.run();w.at('2026-12-'+d+'T19:50:00Z');await w.night();}
  w.at('2026-12-13T19:46:00Z');await w.run();w.t+=60;await S.repair(w.env(),C.dayStart('2026-12-11'));w.at('2026-12-13T19:50:00Z');await w.night();
  s.eq('a repair asked just before the night job waits: the runs have not read again yet',w.sync().redo,C.dayStart('2026-12-11'));
  w.at('2026-12-13T20:00:00Z');await w.run();w.at('2026-12-14T19:00:00Z');await w.run();w.at('2026-12-14T19:50:00Z');await w.night();s.eq('and is done the next night',w.sync().redo,null);
  w=world('2026-12-10T10:00:00Z');for(let q=0;q<45;q++)w.shop.sell([[A,1]]).lines[0].odd=1;await w.run();
  s.eq('45 orders that do not add up: all are remembered',w.sync().bad.length,45);
  for(const q of w.shop.orders.values())q.lines[0].odd=0;w.shop.calls.length=0;w.t+=900;await w.run();s.eq('20 are asked for in a run',w.shop.calls.filter(x=>x[0]==='sxOrder').length,20);
  for(let q=0;q<2;q++){w.t+=900;await w.run();}s.eq('all are saved in the end',J([Object.keys(w.day(D).o).length,w.sync().bad]),J([45,[]]));
  w=world('2026-12-10T10:00:00Z');await w.run();o=w.shop.sell([[A,1]],{shows:at('2026-12-10T19:30:00Z')});o.lines[0].odd=1;w.at('2026-12-10T19:00:00Z');await w.run();w.at('2026-12-10T19:50:00Z');await w.night();
  s.eq('one first met by the night job is listed too',J(w.sync().bad),J([o.id]));
  w=world('2026-12-10T10:00:00Z');await w.run();w.t+=900;o=w.shop.sell([[A,2]]);await w.run();w.shop.refund(o,[[0,1,'CANCEL']]);w.t+=900;await w.run();
  s.eq('changed again in the second it was read: the next run sees it',cell(w.cells(D),A),row(2,1));
  // 59 order days, 3 pages of 10 s each: the reading alone is longer than Netlify's 900 s; a run saves every 15 minutes
  w=world('2026-12-24T10:00:00Z','2026-10-26');for(let q=0;q<59;q++)for(let h=0;h<101;h++){const t1=C.dayStart('2026-10-26')+q*86400+h*400;w.shop.sell([[A,0]],{made:t1,updated:t1});}
  await w.run();w.at('2026-12-24T19:46:00Z');await w.run();await S.repair(w.env(),C.dayStart('2026-10-28'));const fast=w.shop.post,tries=[];
  for(const d of['24','25','26','27']){let nx=at('2026-12-'+d+'T20:00:00Z');w.at('2026-12-'+d+'T19:45:00Z');await w.run();w.at('2026-12-'+d+'T19:50:00Z');const t1=w.t;
    w.shop.post=async(q,v)=>{w.t+=10;if(w.t>t1+900)throw new Error('killed');if(w.t>=nx){nx+=900;await w.db.doc(S.SYNC).update({rev:w.sync().rev+1,oc:w.t});}return fast(q,v);};
    await w.night().catch(()=>{});w.shop.post=fast;tries.push(w.sync().redo?'':'done');}
  s.ok('a long repair goes on where it stopped and ends within 4 nights',tries.includes('done'));

  s.section('New Year');
  w=world('2026-12-29T10:00:00Z');await w.run();
  const oldY={};oldY[A]=C.newRow();oldY[A].s[C.doy('2027-01-02')]=7;oldY[A].o[C.doy('2027-01-02')]=3; // sales a year earlier, same day of the year
  w.db.D.set(S.DAILY+'/8001_2026',{ver:0,data:{folded:1,yr:2026,z:C.pack(C.text(C.tidy(oldY)))}});
  for(const d of['2026-12-30','2026-12-31','2027-01-01','2027-01-02','2027-01-03']){w.at(d+'T08:00:00Z');w.shop.sell([[A,1]]);await w.run();w.at(d+'T19:00:00Z');await w.run();w.at(d+'T19:50:00Z');await w.night();}
  s.eq('pace counts back over 1 January',J(w.pace()[A].slice(0,1).concat(w.pace()[A][3])),J([4.3,6])); // 5 sold in 7 days, less the usual 13.4% returns
  s.eq('the year records hold their own days',J([w.year('8001','2026')[A].s[C.doy('2026-12-31')],w.year('8001','2027')[A].s[0],w.year('8001','2027')[A].s[1]]),J([1,1,1]));
  s.eq('and last year keeps the same day of the year',J([w.year('8001','2026')[A].s[1],w.year('8001','2026')[A].o[1]]),J([7,3]));

  s.section('it lives beside the old article rollup');
  w=world('2026-12-10T10:00:00Z');const legacy={code:'GST001',year:2026,u:[1,2],rev:[3]};
  for(const p of['shopify_article_daily/GST001_2026','shopify_article_summary/all'])await w.db.doc(p).set(legacy);w.db.log.length=0;
  w.shop.sell([[A,1]]);await w.run();w.at('2026-12-10T19:00:00Z');await w.run();w.at('2026-12-10T19:50:00Z');await w.night();
  s.ok('only its own records are written',w.db.log.every(p=>S.WRITES.some(re=>re.test(p)))&&w.db.log.length>5);
  s.eq('the old documents are as they were',J([w.db.data('shopify_article_daily/GST001_2026'),w.db.data('shopify_article_summary/all')]),J([legacy,legacy]));
  s.ok('no new record has a field `year` (the old rollup reads where year >= ...)',[...w.db.D].every(([,x])=>x.data===undefined||!('year' in x.data)||x.data.code==='GST001'));
  s.eq('a write anywhere else is refused',J(['shopify_article_daily/GST001_2026','shopify_article_summary/all','shopify_orders/1','shopify_sync_meta/order_sync'].map(p=>{try{S.store(w.db).commit([{p,set:{}}]);return'written';}catch(e){return'refused';}})),J(Array(4).fill('refused')));

  s.section('probe');
  w=world('2026-12-10T10:00:00Z');for(let q=0;q<300;q++)w.shop.add(String(500+q),1);
  const late=w.shop.sell([[A,1]],{updated:w.t+100,shows:w.t+130});w.t=at('2026-12-10T10:00:00Z');
  r=await P.probe(w.env());const pd=w.db.data(P.PROBE);
  s.eq('it writes its scratch document and nothing else',J([...new Set(w.db.log)]),J([P.PROBE]));
  s.ok('done, with pages of 100 and 250, scopes and time',pd.stage==='done'&&pd.page_100.out===100&&pd.page_250.out===250&&pd.all_sizes_250.out.sizes===303&&pd.all_sizes_100.calls===4&&pd.scopes.out.length===2&&pd.elapsed>=480&&pd.page_100.last_requested===50);
  s.eq('packed record and guard',J([pd.firestore.out.read_back_same,pd.firestore.out.guard]),J([true,'works']));
  s.ok('the search delay is measured',pd.order_search_delay.out.orders_changed===1&&pd.order_search_delay.out.latest>=30&&pd.order_search_delay.out.latest<=45&&!J(pd).includes(late.id));
  s.ok('the big test fields are gone again',!('o' in pd)&&!('z' in pd));
  const calls=w.shop.calls.length;w.t+=900;r=await P.probe(w.env());s.ok('15 minutes later: skipped, Shopify not asked',/24 hours/.test(r.skipped)&&w.shop.calls.length===calls);
  w.t+=86400;r=await P.probe(w.env());s.eq('a day later: runs again',r.stage,'done');

  // ── gap tests of 26 Dec 2026 (test numbers of the plan in brackets) ──
  const dayS=d=>C.dayStart(d),YR='2026';
  const everything=z=>z.sum()+J([z.year('8001',YR),z.year('8002',YR),z.db.data(S.PACE)&&z.pace()]);
  const others=z=>{const l=[];for(const p of['8001','8002']){const y1=z.year(p,YR)||{};for(const v in y1)y1[v].o.forEach((n,k1)=>{if(n)l.push([v,k1-C.doy(D),n]);});}return l;};
  // runs every hour from `from` to `to`, the night job when it is due; `steps` {time: act} happen on their minute
  const play=async(z,to,steps)=>{const ks=Object.keys(steps||{}).map(k1=>[at(k1),steps[k1]]).sort((p,q)=>p[0]-q[0]);
    for(let t1=Math.ceil(z.t/3600)*3600;t1<=at(to);t1+=3600){while(ks.length&&ks[0][0]<=t1){z.t=ks[0][0];ks.shift()[1](z);}z.t=t1;await z.run();if(t1%86400===19*3600){z.t=t1+3000;await z.night();}}};

  s.section('real orders of the shop [N5]: price paid and edit times as the stock history has them');
  const real20=require('./fixtures/sx-real-orders.json').orders,okReal=[],vid=x=>x&&x.id.split('/').pop();
  const cutTo=(c1,n1)=>({nodes:c1.nodes.slice(0,n1),pageInfo:{hasNextPage:c1.nodes.length>n1||c1.pageInfo.hasNextPage}});
  const node=r1=>Object.assign({name:'#1',tags:[],sourceName:'web'},r1,{legacyResourceId:vid(r1),lineItems:{nodes:r1.lineItems.nodes.map(l=>Object.assign({},l,{variant:l.variant&&{legacyResourceId:vid(l.variant)}})),pageInfo:r1.lineItems.pageInfo},
    refunds:r1.refunds.map(x=>Object.assign({},x,{refundLineItems:Object.assign({pageInfo:{hasNextPage:false}},x.refundLineItems)}))});
  const asked=[],raw={post:async(q,v)=>{const op=/query (\w+)/.exec(q)[1];asked.push(op+(v.a||''));
    if(op==='sxOrdersUpdated')return{data:{orders:{nodes:real20.map(x=>node(x.raw)),pageInfo:{hasNextPage:false}}}};
    if(op!=='sxEdits')throw new Error('not expected: '+op);
    const a1=real20.find(x=>x.raw.id===v.id).raw.agreements;return{data:{order:{agreements:Object.assign(cutTo(a1,v.a),{nodes:cutTo(a1,v.a).nodes.map(x=>Object.assign({},x,{sales:cutTo(x.sales,v.s)}))})}}};}};
  const readReal=(await G.shopify({post:raw.post,clock:{now:()=>0,sleep:async()=>{}}}).ordersUpdated(0,null)).list;
  real20.forEach((x,k1)=>{const p=C.picture(readReal[k1]),[made,,fl,lines]=JSON.parse(p.text),e=x.expect,got={};
    for(const[v,q,,,paid,adds]of lines)if(v){const g=got[v]=got[v]||{pieces:0,added:[],paid};g.pieces+=q;g.added.push(...adds);if(g.paid!==paid)g.paid='two prices';}
    const same=!readReal[k1].partial&&p.day===e.day&&Math.abs(made-e.made)<=5&&!!(fl&8)===e.edited&&!!(fl&1)===e.cancelled&&J(Object.keys(got).sort())===J(Object.keys(e.sizes).sort())
      &&Object.keys(got).every(v=>got[v].pieces===e.sizes[v].pieces&&got[v].paid===e.sizes[v].paid&&got[v].added.length===e.sizes[v].added.length&&got[v].added.every((q,j)=>q[0]===e.sizes[v].added[j][0]&&Math.abs(q[1]-e.sizes[v].added[j][1])<=5));
    // the stock: at the order only what was ordered then, at the edit what the edit added; both as the stock history has it
    const docs={[p.day]:{o:{1:p.text},r:{}}};for(const d in p.byDay)(docs[d]=docs[d]||{o:{},r:{}}).r[1]=J(p.byDay[d]);
    const moved=(from,to,skip)=>{const ev={};for(const d in docs)C.events(docs[d],from,to,ev);for(const r1 of readReal[k1].lines)for(const[ty,q,t1]of r1.refunds)if(skip&&ty!=='NO_RESTOCK'&&t1>from&&t1<=to)ev[r1.v]-=q;return ev;};
    const first=moved(made-9,made+9,true),addT=[...new Set(Object.values(e.sizes).flatMap(v=>v.added.map(q=>q[1])))];let stock=Object.keys(e.sizes).every(v=>-(first[v]||0)===e.sizes[v].pieces-e.sizes[v].added.reduce((n2,q)=>n2+q[0],0));
    for(const t1 of addT){const ev=moved(t1-9,t1+9,true);for(const v in e.sizes)if(-(ev[v]||0)!==e.sizes[v].added.filter(q=>q[1]===t1).reduce((n2,q)=>n2+q[0],0))stock=false;}
    const sold=C.cells(docs[p.day]);if(!Object.keys(e.sizes).every(v=>sold[v].s===e.sizes[v].pieces))stock=false;
    okReal.push(same&&stock?'ok':x.id+': '+x.why);});
  s.eq('20 orders: size, pieces, paid, edit time, stock at the right moment, sold on the order day',J(okReal),J(Array(20).fill('ok')));
  s.eq('edits are asked for the edited ones only, once each',J([asked.length,asked.filter(x=>x==='sxEdits10').length]),J([12,11]));

  s.section('edits [7.4]: sold on the order day, stock on the edit day, OTHER stays empty');
  const O0='2026-12-10T07:00:00Z';
  const editCase=async(steps,o0)=>{const z=world('2026-12-10T05:00:00Z');z.shop.add(A,50);z.shop.add(B,50);z.shop.add(X,50,'8002');let q;
    const st={[o0||O0]:()=>{q=z.shop.sell([[A,2]],steps.ex&&{name:'EX1'});}};for(const k1 in steps)if(k1!=='ex')st[k1]=()=>steps[k1](z,q);
    await play(z,'2026-12-17T19:00:00Z',st);
    const n1=C.dayNo(at(o0||O0))-C.dayNo(at(O0)),day=C.dayOf(at(o0||O0)),l=c1=>[c1.s,c1.c,c1.r],c1=z.cells(day);
    const ys=['8001','8002'].flatMap(p=>Object.entries(z.year(p,YR)||{}).flatMap(([v,y1])=>y1.s.map((n2,k1)=>n2&&[v,k1-C.doy(D)-n1,n2]).filter(Boolean)));
    return J([others(z),z.sync().bad,Object.fromEntries([A,B,X].filter(v=>c1[v]).map(v=>[v,l(c1[v])])),ys.every(x=>x[1]===0),JSON.parse(z.day(day).o[q.id])[2],[A,B,X].map(v=>z.stock()[v][0])]);};
  const want=(c1,fl,st)=>J([[],[],c1,true,fl,st]),add1=(z,q)=>z.shop.edit(q,[[B,1]]);
  s.eq('same day',await editCase({'2026-12-10T09:20:00Z':add1}),want({[A]:[2,0,0],[B]:[1,0,0]},8,[48,49,50]));
  s.eq('next day',await editCase({'2026-12-11T09:20:00Z':add1}),want({[A]:[2,0,0],[B]:[1,0,0]},8,[48,49,50]));
  s.eq('5 days later',await editCase({'2026-12-15T09:20:00Z':add1}),want({[A]:[2,0,0],[B]:[1,0,0]},8,[48,49,50]));
  s.eq('over midnight: ordered 23:50, edited 00:05',await editCase({'2026-12-10T19:05:00Z':add1},'2026-12-10T18:50:00Z'),want({[A]:[2,0,0],[B]:[1,0,0]},8,[48,49,50]));
  s.eq('twice, on two days',await editCase({'2026-12-11T09:20:00Z':add1,'2026-12-13T09:20:00Z':(z,q)=>z.shop.edit(q,[[X,2]])}),want({[A]:[2,0,0],[B]:[1,0,0],[X]:[2,0,0]},8,[48,49,48]));
  s.eq('more pieces on the same line, twice',await editCase({'2026-12-11T09:20:00Z':(z,q)=>z.shop.edit(q,[[0,3]]),'2026-12-12T09:20:00Z':(z,q)=>z.shop.edit(q,[[0,1]])}),want({[A]:[6,0,0]},8,[44,50,50]));
  s.eq('a piece taken off',await editCase({'2026-12-12T09:20:00Z':(z,q)=>z.shop.edit(q,[[0,-1]])}),want({[A]:[2,1,0]},8,[49,50,50]));
  s.eq('a swap, then the new piece comes back',await editCase({'2026-12-12T09:20:00Z':(z,q)=>z.shop.edit(q,[[0,-1],[B,1]]),'2026-12-15T09:20:00Z':(z,q)=>z.shop.refund(q,[[1,1,'RETURN']])}),want({[A]:[2,1,0],[B]:[1,0,1]},8,[49,50,50]));
  s.eq('an exchange order that was edited',await editCase({ex:1,'2026-12-12T09:20:00Z':add1}),want({[A]:[2,0,0],[B]:[1,0,0]},10,[48,49,50]));

  s.section('the edit times do not come, or are cut [7.5, N6]');
  w=world('2026-12-10T10:00:00Z');await w.run();w.t+=60;o=w.shop.sell([[A,1]]);const calm=w.shop.sell([[X,1]]);w.t+=600;w.shop.edit(o,[[B,1]]);
  for(const[name,bad1]of[['a GraphQL error',()=>({errors:[{message:"Field 'agreements' doesn't exist"}]})],['no order in the answer',()=>({data:{order:null}})],['the server is down',()=>{throw Object.assign(new Error('HTTP 502'),{retry:true});}],
    ['a cut list, also at 50',()=>({data:{order:{agreements:{nodes:[],pageInfo:{hasNextPage:true}}}}})],['a cut list of pieces',()=>({data:{order:{agreements:{nodes:[{happenedAt:'2026-12-10T10:10:00Z',reason:'ORDER_EDIT',sales:{nodes:[],pageInfo:{hasNextPage:true}}}],pageInfo:{hasNextPage:false}}}}})]]){
    w.shop.fail=op=>op==='sxEdits'?bad1():null;w.t+=300;r=await w.run();
    s.eq(name+': the run is saved, this one order waits',J([r.error,w.sync().bad,!!(w.day(D).o||{})[o.id],!!w.day(D).o[calm.id],w.sync().stock_at===r.T]),J([undefined,[o.id],false,true,true]));}
  w.shop.fail=null;w.shop.calls.length=0;w.t+=900;await w.run();w.t+=900;await w.run();
  s.eq('it is asked again and counted once when it works',J([w.sync().bad,cell(w.cells(D),A),cell(w.cells(D),B),w.day(D).x,JSON.parse(w.day(D).r[o.id]).length]),J([[],row(1),row(1),'{}',1]));
  const many=w.shop.sell([[A,0]]);for(let q=0;q<12;q++)w.shop.edit(many,[[B,q%2?-1:1]].map(x=>x[1]>0?x:[many.lines.length-1,-1]));w.shop.calls.length=0;w.t+=900;await w.run();
  s.eq('12 edits: cut at 10, asked once more with 50',J([w.shop.calls.filter(x=>x[0]==='sxEdits'&&x[1].id.endsWith(many.id)).map(x=>[x[1].a,x[1].s]),w.sync().bad]),J([[[10,10],[50,50]],[]]));
  w=world('2026-12-10T10:00:00Z');for(let q=0;q<100;q++){const e=w.shop.sell([[A,0]]);e.edited=1;}w.shop.fail=op=>{if(op==='sxEdits')throw Object.assign(new Error('HTTP 502'),{retry:true});};
  t0=w.t;r=await w.run();s.ok('100 edited orders and the server down: the run still ends in time, all wait',!r.error&&w.t-t0<300&&w.sync().bad.length===100);

  s.section('only what an edit ORDERED is an added piece');
  const sale=(actionType,quantity)=>({quantity,actionType,lineType:'PRODUCT',lineItem:{id:'L/0'}}),deal=(...n1)=>({nodes:[{happenedAt:'2026-12-10T10:00:00Z',reason:'ORDER_EDIT',sales:{nodes:n1,pageInfo:{hasNextPage:false}}}],pageInfo:{hasNextPage:false}});
  s.eq('ORDER counts; RETURN, UPDATE and UNKNOWN do not, whatever their sign',J(G.toEdits(deal(sale('ORDER',2),sale('RETURN',-1),sale('RETURN',1),sale('UPDATE',3),sale('UNKNOWN',4)))),J({'L/0':[[2,at('2026-12-10T10:00:00Z')]]}));

  s.section('older formats [N1, N2]');
  const f1={o:{1:J([at('2026-12-10T08:00:00Z'),1,8,[[A,3,1500,[['C',1,at('2026-12-10T09:00:00Z')],['R',1,at('2026-12-12T09:00:00Z')]]]]])},r:{1:J([[A,1,'C',at('2026-12-10T09:00:00Z'),D]])}};
  s.eq('a line of 4 parts: pieces as before, paid not there',J([C.cells(f1)[A],C.dayNet(f1),C.events(f1,dayS(D),dayS(D)+86400),JSON.parse(f1.o[1])[3][0][4]]),J([{s:3,c:1,r:1,n:0,b:0},{[A]:1},{[A]:-2},undefined]));
  const old1=z=>{const m=z.db.D.get(S.SYNC).data;delete m.fmt;delete m.seen_full; // as the first version left it: no fmt, 4 parts, no A, a wrong OTHER for the edited piece
    for(const[p,x]of z.db.D)if(/day_/.test(p)){for(const k1 in x.data.o){const q=JSON.parse(x.data.o[k1]);q[3]=q[3].map(l=>l.slice(0,4));x.data.o[k1]=J(q);}for(const k1 in x.data.r||{})x.data.r[k1]=J(JSON.parse(x.data.r[k1]).filter(e=>e[2]!=='A'));}
    const y1=z.db.D.get(S.DAILY+'/8001_2026');if(y1){const g=C.unpack(y1.data.z);g[B].o[C.doy('2026-12-11')]=-1;y1.data.z=C.pack(C.text(g));}};
  const migr=async(down,days)=>{const z=world('2026-12-10T05:00:00Z');let q;await play(z,days?'2026-12-13T19:00:00Z':'2026-12-10T10:00:00Z',{'2026-12-10T06:10:00Z':()=>{q=z.shop.sell([[A,2]]);z.shop.sell([[X,1]]);},[days?'2026-12-11T06:10:00Z':'2026-12-10T08:10:00Z']:()=>z.shop.edit(q,[[B,1]])});
    if(down)old1(z);z.shop.calls.length=0;z.t=at(days?'2026-12-14T05:00:00Z':'2026-12-10T10:15:00Z');await z.run();z.first=z.shop.calls.filter(x=>x[0]==='sxOrdersUpdated')[0][1].q;z.fmt=z.sync().fmt;
    z.t+=900;z.shop.calls.length=0;await z.run();z.second=z.shop.calls.filter(x=>x[0]==='sxOrdersUpdated')[0][1].q;if(days)await play(z,'2026-12-15T19:00:00Z');return z;};
  const m1=await migr(true),m0=await migr(false);
  s.eq('a marker without `fmt`: one full read from the first day, then the normal reach',J([m1.first,m1.fmt,m1.second===m0.second]),J(["updated_at:>='"+G.iso(dayS('2026-12-09')-600)+"'",2,true]));
  s.eq('and the same bytes as a clean fill',everything(m1),everything(m0));
  const m3=await migr(true,1),m2=await migr(false,1);
  s.eq('also when nights have run: year records, OTHER and pace of the days already closed',J([everything(m3)===everything(m2),others(m3),m3.sync().redo]),J([true,[],null]));

  s.section('exchanges: the replacement parcel takes stock as a TU correction, the original is a normal order');
  // as in the stock history: a price-0 order EX..., and 2 to 10 s later the stock falls without an order number
  const swapDay=async(took,x)=>{const z=world('2026-12-09T05:00:00Z');z.shop.add(A,50);z.shop.add(B,50);await z.run();let q,g;
    await play(z,'2026-12-11T19:00:00Z',{'2026-12-10T07:00:00Z':()=>{g=z.shop.sell([[A,1]],{tags:['Exchange']});},'2026-12-10T09:59:57Z':()=>{q=z.shop.sell([[B,1]],Object.assign({name:'EX220079',tags:['EXC2519','Exchange_order']},x));z.shop.sizes.get(B).a+=1;},
      '2026-12-10T10:20:00Z':()=>{z.shop.sizes.get(B).a-=took;},'2026-12-11T08:00:00Z':()=>z.shop.refund(q,[[0,1,'RETURN']])});
    const y1=z.year('8001',YR),d0=C.doy(D),f=t1=>JSON.parse(z.day(D).o[t1.id])[2];
    return J([[f(g),f(q)],y1[B].o[d0]||0,y1[B].o[d0+1]||0,[y1[A].s[d0],y1[B].s[d0],y1[B].r[d0],y1[B].b[d0+1]]]);};
  s.eq('1 piece taken: nothing in OTHER; both sizes sold; the return of the parcel balances too',await swapDay(1),J([[16,2],0,0,[1,1,1,1]]));
  s.eq('made again by staff as a draft order: the same',await swapDay(1,{name:'#220057',source:'shopify_draft_order'}),J([[16,6],0,0,[1,1,1,1]]));
  s.eq('the correction took 3 pieces for 1 on the order (seen on 1 Dec): 2 stay visible in OTHER',await swapDay(3),J([[16,2],-2,0,[1,1,1,1]]));
  s.eq('a parcel whose stock never fell is shown (+1), not hidden',await swapDay(0),J([[16,2],1,0,[1,1,1,1]]));

  s.section('an answer with a part missing: the order does not add up, nothing throws');
  const okNode=()=>({legacyResourceId:'1',name:'#1',createdAt:'2026-12-10T07:00:00Z',updatedAt:'2026-12-10T07:00:00Z',cancelledAt:null,edited:false,tags:[],sourceName:'web',lineItems:{nodes:[{id:'L/0',quantity:1,currentQuantity:0,variant:{legacyResourceId:A},originalUnitPriceSet:{shopMoney:{amount:'1'}},discountedUnitPriceAfterAllDiscountsSet:{shopMoney:{amount:'1'}}}],pageInfo:{hasNextPage:false}},
    refunds:[{createdAt:'2026-12-10T08:00:00Z',refundLineItems:{nodes:[{quantity:1,restockType:'RETURN',lineItem:{id:'L/0'}}],pageInfo:{hasNextPage:false}}}]});
  const part=f=>{const q=okNode();f(q);try{return G.toOrder(q).partial;}catch(e){return e.message;}};
  s.eq('whole; no pageInfo of the refund lines; empty pageInfo; no refund lines; no pageInfo of the order lines',J([part(()=>{}),part(q=>{delete q.refunds[0].refundLineItems.pageInfo;}),part(q=>{q.refunds[0].refundLineItems.pageInfo={};}),part(q=>{q.refunds[0].refundLineItems=null;}),part(q=>{delete q.lineItems.pageInfo;})]),J([false,true,true,true,true]));

  s.section('how late Shopify shows an order [4.2a, 4.2b]');
  // stamped `min` minutes before 10:00, first shown at 10:05 (or later)
  const lateBy=async(stamp,shows)=>{const z=world('2026-12-10T05:00:00Z');const sum={n:0,worst:0,seen:0};let done=false;
    for(let t1=at('2026-12-10T05:00:00Z');t1<=at('2026-12-10T19:45:00Z');t1+=900){if(!done&&t1>at(stamp)){z.t=at(stamp);z.shop.sell([[A,1]],{shows:at(shows)});done=true;}z.t=t1;const x=await z.run();sum.n+=x.late_n;sum.worst=Math.max(sum.worst,x.late_worst);sum.seen+=x.orders_seen;}
    z.at('2026-12-10T19:50:00Z');await z.night();const l=z.db.data(S.NIGHT).late;return J([sum,l.n,l.worst,l.seen]);};
  s.eq('9 min late: the run counts it, 540 s; the night has nothing to add',await lateBy('2026-12-10T09:51:00Z','2026-12-10T10:05:00Z'),J([{n:1,worst:540,seen:1},0,0,1]));
  s.eq('20 min late: no run can see it, the night counts it',await lateBy('2026-12-10T09:40:00Z','2026-12-10T10:01:00Z'),J([{n:0,worst:0,seen:0},1,at('2026-12-10T19:45:00Z')-at('2026-12-10T09:40:00Z'),1]));
  s.eq('3 h late: the same',await lateBy('2026-12-10T09:40:00Z','2026-12-10T12:40:00Z'),J([{n:0,worst:0,seen:0},1,at('2026-12-10T19:45:00Z')-at('2026-12-10T09:40:00Z'),1]));
  s.eq('on time: 0 and 0',await lateBy('2026-12-10T09:40:00Z','2026-12-10T09:40:00Z'),J([{n:0,worst:0,seen:1},0,0,1]));
  const burst=async n1=>{const z=world('2026-12-10T10:00:00Z');await z.run();z.t+=600;for(let q=0;q<n1;q++)z.shop.sell([[A,0]],{updated:z.t-(q%6)});z.t+=100;const l=[];for(let q=0;q<4;q++){const x=await z.run();l.push(x.late_n);z.full=z.full||z.sync().seen_full;z.t+=200;}z.at('2026-12-10T19:50:00Z');await z.night();return J([l,z.full,z.db.data(S.NIGHT).late.n]);};
  s.eq('400 orders in 6 seconds: 0 false lates, and the list says it was full',await burst(400),J([[0,0,0,0],true,0]));
  s.eq('300 fit',await burst(300),J([[0,0,0,0],false,0]));
  w=world('2026-12-10T05:00:00Z');for(let q=0;q<9;q++)w.shop.sell([[X,0]]);await w.run();w.at('2026-12-10T10:00:00Z');await w.run();await S.repair(w.env(),dayS(D));w.t+=900;r=await w.run();s.eq('orders read again for a repair are not late',J([r.late_n,r.orders_seen]),J([0,9]));
  w=world('2026-12-10T05:00:00Z');await w.run();w.at('2026-12-10T10:00:00Z');await w.run();o=w.shop.sell([[A,1]]);o.lines[0].odd=1;w.t+=900;await w.run();w.shop.sell([[A,1]],{made:dayS('2026-12-01'),updated:w.t-3000});w.at('2026-12-10T19:45:00Z');await w.run();o.lines[0].odd=0;w.at('2026-12-10T19:50:00Z');await w.night();
  s.eq('an order that waits in `bad`, or from before the first day, is not counted',J([w.db.data(S.NIGHT).late.n,!!w.day(D).o[o.id]]),J([0,true]));
  w=world('2026-12-10T05:00:00Z');await w.run();w.shop.sell([[A,1]],{shows:at('2026-12-10T12:00:00Z')});w.at('2026-12-10T10:00:00Z');await w.run();w.at('2026-12-10T19:45:00Z');await w.run();w.at('2026-12-10T19:50:00Z');k=0;
  w.db.hook=async when=>{if(when==='after'&&!k++)throw new Error('dead');};await w.night().catch(()=>{});w.db.hook=null;w.at('2026-12-10T20:50:00Z');await w.night();
  s.eq('a night killed after its first save does not lose the count',w.db.data(S.NIGHT).late.n,1);

  s.section('lags of 9 min to 27 h [4.5]: checked against the shop, not against the job');
  const lagRun=async(lags,seed,nights)=>{const z=world('2026-12-10T05:00:00Z');z.shop.add(A,9000);z.shop.add(B,9000);z.shop.add(X,9000,'8002');let x=seed;const rnd=n1=>{x=(x*1103515245+12345)%2147483648;return Math.floor(x/65536)%n1;},ev=[],open1=[];const res={run:0,night:0,n:0};let changes=0;
    const wrong=(lag)=>ev.filter(([q,vis,l])=>l<=lag&&vis<=z.t&&(!q.slow||z.t>=q.slow.until)&&(()=>{const d=z.day(C.dayOf(q.made)),t1=d&&d.o&&d.o[q.id];if(!t1)return true;const gone=JSON.parse(t1)[3][0][3].reduce((n1,e)=>n1+e[1],0);return gone!==q.refunds.length;})()).length;
    for(let t1=z.t;t1<=at('2026-12-10T05:00:00Z')+nights*86400;t1+=900){
      if(t1<at('2026-12-12T12:00:00Z')&&rnd(3)===0){z.t=t1-rnd(900);const l=lags[rnd(lags.length)]*60,q=open1.length&&rnd(2)?open1.splice(rnd(open1.length),1)[0]:null;
        if(q){const was=q.updated;z.shop.refund(q,[[0,1,'CANCEL']]);q.slow={was,until:z.t+l};ev.splice(ev.findIndex(e=>e[0]===q),1,[q,z.t+l,l]);changes++;} // an order counts with its newest change
        else{const v=[A,B,X][rnd(3)],n1=z.shop.sell([[v,2]],{shows:z.t+l});ev.push([n1,z.t+l,l]);if(l<=1200)setLater.push([n1,z.t+l]);}}
      while(setLater.length&&setLater[0][1]<t1){open1.push(setLater.shift()[0]);}
      z.t=t1;await z.run();res.run+=wrong(600);if(t1%86400===71100){z.t+=300;await z.night();res.night+=wrong(26*3600);}}
    res.n=ev.length+changes;res.end=wrong(1e9);return res;},setLater=[];
  for(const[seed,lags]of[[7,[0,9,10]],[11,[9,11,20,180]],[23,[0,9,11,20,180,1500,1560]]]){setLater.length=0;const x=await lagRun(lags,seed,5);
    s.eq('lags '+lags.join(', ')+' min: '+x.n+' orders and changes; wrong at the next run (up to 10 min), after the night (up to 26 h), at the end',J([x.n>50,x.run,x.night,x.end]),J([true,0,0,0]));}
  // 27 h, so placed that no night can meet it: ordered on the 8th, cancelled on the 10th at 16:55, shown at 19:55 on the 11th
  w=world('2026-12-08T05:00:00Z');await w.run();o=w.shop.sell([[A,1]]);const D8='2026-12-08';await play(w,'2026-12-10T16:00:00Z');w.at('2026-12-10T16:55:00Z');{const was=o.updated;w.shop.refund(o,[[0,1,'CANCEL']]);o.slow={was,until:w.t+27*3600};}
  await play(w,'2026-12-14T19:00:00Z');const n27=[cell(w.cells(D8),A),w.db.data(S.NIGHT).late.n];await play(w,'2026-12-15T19:00:00Z');
  s.eq('27 h late: wrong until day 8, then right and reported as late',J([...n27,cell(w.cells(D8),A),w.db.data(S.NIGHT).late.n]),J([row(1),0,row(1,1),1]));

  s.section('days already balanced get their labels right when an order becomes readable late [4.5]');
  // a copy of a module with one text changed: the test must notice it
  const broken=(f,from,to)=>{const file=lib('lib/'+f+'.js'),src1=fs.readFileSync(file,'utf8');if(src1.split(from).length!==2)throw new Error('break not placed: '+from);
    const mo=new Module(file,null);mo.filename=file;mo.paths=[];Module._load=function(q,...a){return q==='firebase-admin'?admin:load0.call(this,q,...a);};try{mo._compile(src1.replace(from,()=>to),file);}finally{Module._load=load0;}return mo.exports;};
  const NO_AGAIN=broken('sx-sync','closes.push(...oldCloses);',''),NO_KEEP=broken('sx-sync','if (there[ids.indexOf(v)]) ',''),NO_WALK=broken('sx-sync','while (gaps.has(d)) d = addDays(d, -1); ','');
  const using=(M,z)=>{if(M){z.run=()=>M.run(z.env());z.night=()=>M.night(z.env());}return z;};
  // 2 of A and 1 of X sold on 10 Dec, seen by nobody before `shows`; a load of 40 on the same day is the only real OTHER
  const lateSale=async(shows,to,M)=>{const z=using(M,world('2026-12-09T05:00:00Z'));z.shop.add(A,50);z.shop.add(X,50,'8002');
    await play(z,to,{'2026-12-10T07:10:00Z':()=>{z.shop.sell([[A,2],[X,1]],{shows:at(shows)});z.shop.sizes.get(A).a+=40;}});return J([others(z),z.cells(D)[A]?z.cells(D)[A].s:0]);};
  const load40=J([[[A,0,40]],2]);
  for(const[name,shows,to]of[['3 h (after the closing)','2026-12-10T21:00:00Z','2026-12-12T19:00:00Z'],['25 h','2026-12-11T08:10:00Z','2026-12-12T19:00:00Z'],['27 h, past the reach of two nights: from day 8 on','2026-12-11T20:10:00Z','2026-12-17T19:00:00Z'],
    ['read again on day 8','2026-12-15T07:10:00Z','2026-12-17T19:00:00Z'],['read again on day 35','2026-12-30T07:10:00Z','2027-01-13T19:00:00Z']])s.eq(name+': only the load is left in OTHER',await lateSale(shows,to),load40);
  s.ok('planted break (old days not balanced again): seen',await lateSale('2026-12-15T07:10:00Z','2026-12-17T19:00:00Z',NO_AGAIN)!==load40);
  // no run from the 11th to the 12th (PKT): the closing of the 10th covers three days; an order of the 12th shows a week later
  const inGap=async M=>{const z=using(M,world('2026-12-09T05:00:00Z'));await play(z,'2026-12-10T10:00:00Z');z.at('2026-12-12T08:00:00Z');z.shop.sell([[A,3]],{shows:at('2026-12-18T05:00:00Z')});z.at('2026-12-13T05:00:00Z');await play(z,'2026-12-19T19:00:00Z');return J([others(z),z.db.data(S.NIGHT).gaps]);};
  const gapOk=J([[],['2026-12-11','2026-12-12']]);s.eq('an order of a day without a closing: the closing before it is put right',await inGap(),gapOk);s.ok('planted break (gap not walked back): seen',await inGap(NO_WALK)!==gapOk);
  // order just after midnight, before the first run of the day: it lies in the window of the day before
  w=world('2026-12-09T05:00:00Z');await play(w,'2026-12-10T18:00:00Z');w.at('2026-12-10T19:05:00Z');w.shop.sell([[B,2]],{shows:at('2026-12-13T05:00:00Z')});w.at('2026-12-10T19:15:00Z');await w.run();await play(w,'2026-12-18T19:00:00Z');
  s.eq('an order between midnight and the closing: the day before is put right',J([w.db.data(S.DAILY+'/close_'+D).cut>w.t-9e5&&w.year('8001',YR)[B].s[C.doy('2026-12-11')],others(w)]),J([2,[]]));
  // 66 false rows of the first simulator: a piece added by an edit 2 days later was counted as gone on the order's day when that day was balanced again
  const editLate=async()=>{const z=world('2026-12-09T05:00:00Z');let q;await play(z,'2026-12-14T19:00:00Z',{'2026-12-10T07:10:00Z':()=>{q=z.shop.sell([[A,1]]);},'2026-12-12T07:10:00Z':()=>z.shop.edit(q,[[B,1]])});return J(others(z));};
  s.eq('a day balanced again after a later edit keeps its rows',await editLate(),'[]');
  {const ev0=C.events;C.events=(doc,from,to,ev={})=>{for(const t1 of Object.values(doc.o||{})){const[made,,,ls]=JSON.parse(t1);if(made>from&&made<=to)for(const[v,q]of ls)ev[v]=(ev[v]||0)-q;}return ev;};try{s.eq('planted break (added pieces counted at the time of the order, as then): a false row',await editLate(),J([[B,0,1],[B,2,-1]]));}finally{C.events=ev0;}}
  // Shopify takes a deleted size out of its orders: an order read again after that must not spoil the old rows
  const gone1=async M=>{const z=using(M,world('2026-12-09T05:00:00Z'));let q;await play(z,'2026-12-15T19:00:00Z',{'2026-12-10T07:10:00Z':()=>{q=z.shop.sell([[X,1],[A,1]]);},'2026-12-12T07:10:00Z':()=>{z.shop.sizes.delete(X);q.lines[0].v=null;},'2026-12-13T07:10:00Z':()=>z.shop.refund(q,[[1,1,'CANCEL']])});return J(others(z));};
  s.eq('a deleted size: its old day keeps its row, only the pieces lost at the deletion are OTHER',await gone1(),J([[X,2,-2]]));s.ok('planted break (labels of deleted sizes made again): seen',await gone1(NO_KEEP)!==J([[X,2,-2]]));
  // deleted at 00:46, after the last run and before the night reads the orders: the saved stock still holds the size
  const goneLate=async(M,when)=>{const z=using(M,world('2026-12-09T05:00:00Z'));let q;await play(z,'2026-12-12T19:00:00Z',{'2026-12-10T07:10:00Z':()=>{q=z.shop.sell([[X,1],[A,1]]);}});
    const kill=()=>{z.shop.sizes.delete(X);q.lines[0].v=null;z.shop.refund(q,[[1,1,'CANCEL']]);};z.at('2026-12-13T19:45:00Z');await z.run();
    if(when)z.shop.fail=op=>{if(op===when){z.shop.fail=null;kill();}};else{z.t+=60;kill();} // `when` = in the middle of the night, at its first such question
    const held=X in z.stock();z.at('2026-12-13T19:50:00Z');await z.night();const o1=J(others(z));await play(z,'2026-12-16T19:00:00Z');return J([held,o1,others(z)]);};
  const lateOk=J([true,'[]',[[X,4,-2]]]);s.eq('deleted between the last run and the night: the old day keeps its row',await goneLate(),lateOk);
  s.eq('deleted while the night runs',await goneLate(null,'sxOrdersUpdated'),lateOk);s.ok('planted break (not asked): seen',await goneLate(NO_KEEP)!==lateOk);
  // over New Year: sold on 31 Dec and on 1 Jan before the first run, shown 3 days later
  w=world('2026-12-29T05:00:00Z');await play(w,'2026-12-31T18:00:00Z',{'2026-12-31T07:10:00Z':()=>w.shop.sell([[A,2]],{shows:at('2027-01-03T05:00:00Z')})});w.at('2026-12-31T19:05:00Z');w.shop.sell([[B,1]],{shows:at('2027-01-03T05:00:00Z')});w.at('2026-12-31T19:15:00Z');await w.run();
  await play(w,'2027-01-02T19:00:00Z');const nyO=()=>['2026','2027'].map(y1=>[A,B].map(v=>w.year('8001',y1)[v].o.filter(Boolean)));const ny0=J(nyO());await play(w,'2027-01-09T19:00:00Z');
  s.eq('late orders over New Year: false before they show, then right in both years',J([ny0,nyO()]),J([J([[[-2],[-1]],[[],[]]]),[[[],[]],[[],[]]]]));
  // stopped before or after any save of the night that puts old days right; the next call ends with the same bytes, and nothing equal is written again
  const stopAt=async(nth,when)=>{const z=world('2026-12-09T05:00:00Z');z.cfg.partBytes=1;await play(z,'2026-12-12T19:00:00Z',{'2026-12-10T07:10:00Z':()=>z.shop.sell([[A,2],[X,1]],{shows:at('2026-12-13T05:00:00Z'),updated:at('2026-12-13T04:00:00Z')})});
    z.at('2026-12-13T19:00:00Z');await z.run();z.at('2026-12-13T19:50:00Z');let n1=0;if(nth)z.db.hook=async wh=>{if(wh===when&&++n1===nth){z.db.hook=async()=>{throw new Error('dead');};throw new Error('dead');}};else z.db.hook=async wh=>{if(wh==='before')n1++;};
    z.r1=await z.night().catch(()=>null);z.db.hook=null;z.saves=n1;if(nth){z.at('2026-12-13T20:50:00Z');z.r1=await z.night();}z.wrong=others(z).length;return z;};
  const st1=await stopAt(0),stop=[];for(const wh of['before','after'])for(let q=1;q<=st1.saves;q++){const z=await stopAt(q,wh);stop.push(everything(z)===everything(st1)&&!z.wrong);}
  s.ok('stopped at each of '+stop.length+' places: the next call ends with the same bytes',st1.saves>=4&&!st1.wrong&&st1.r1.again>=1&&stop.every(Boolean));
  await st1.db.doc(S.NIGHT).update({last:at('2026-12-12T19:50:00Z')});st1.t+=60;r=await st1.night();s.eq('worked again by force: old days balanced again, no year record written',J([r.again>0,r.yearWrites]),J([true,0]));

  s.section('600 edited orders while the edit question is refused: none is lost, the stock is saved, it heals');
  const CUT=broken('sx-sync','list: [...bad],','list: [...bad].slice(0, 500),'),REFUSED={errors:[{message:'Access denied for agreements field'}]};
  // where: 'first' fill, a 'run', or the 'night' (nobody sees the orders before it). kill = [which save, before or after it]
  const many6=async(where,M,kill)=>{const z=using(M,world('2026-12-10T05:00:00Z')),out={};z.shop.add(A,5000);z.shop.add(B,5000);if(where!=='first')await z.run();
    z.at('2026-12-10T10:00:00Z');const list=[];for(let q=0;q<600;q++){const e=z.shop.sell([[A,1]],Object.assign({made:z.t-9000+q*10},where==='night'?{shows:at('2026-12-10T19:46:00Z')}:{}));e.updated=e.made;list.push(e);}
    const t1=z.t;for(const e of list){z.t=e.made+3;z.shop.edit(e,[[B,1]]);}z.t=t1;z.shop.fail=op=>op==='sxEdits'?REFUSED:null;
    const saved=e=>{const x=z.day(D);return!!(x&&x.o&&x.o[e.id]);},lost=()=>list.filter(e=>!saved(e)&&!((z.sync()||{}).bad||[]).includes(e.id)).length;
    if(where==='night'){z.at('2026-12-10T19:45:00Z');await z.run();z.at('2026-12-10T19:50:00Z');}
    const job=()=>where==='night'?z.night():z.run();let n1=0;
    if(kill){z.db.hook=async wh=>{if(wh===kill[1]&&++n1===kill[0]){z.db.hook=async()=>{throw new Error('dead');};throw new Error('dead');}};await job().catch(()=>{});z.db.hook=null;out.hit=n1===kill[0];z.t+=where==='night'?3600:900;}
    out.x=await job();out.lost=lost();out.bad=z.sync().bad.length;out.err=(z.db.data(S.ERR)||{}).err||'';out.age=z.sync().stock_at-z.t;out.a=z.stock()[A][0];
    if(kill)return out;
    z.t+=900;const calm1=z.shop.sell([[X,1]]);z.t+=900;const x1=await z.run();out.next=[!x1.error,z.sync().stock_at===x1.T,!!z.day(C.dayOf(calm1.made)).o[calm1.id],z.db.data(S.ERR).err_at>=z.sync().stock_at];
    await play(z,'2026-12-13T19:00:00Z');out.days=[lost(),z.sync().bad.length,z.t-z.sync().stock_at<=3000]; // refused for 3 days, nights too
    z.shop.fail=null;let runs=0;while(z.sync().bad.length&&runs<60){z.t+=900;await z.run();runs++;}out.heal=[runs,list.every(saved)];
    await play(z,'2026-12-16T19:00:00Z');const c1=z.cells(D);out.end=[(c1[A]||{}).s,(c1[B]||{}).s,others(z),z.db.data(S.ERR).err_at<z.sync().stock_at];return out;};
  for(const where of['first','run','night']){const x=await many6(where);
    s.eq(where+': all 600 kept, sync_err says why',J([x.lost,x.bad,/^600 orders do not add up.*Access denied/.test(x.err),x.x.error]),J([0,600,true,undefined]));
    if(where!=='night')s.eq(where+': the stock is saved in that very run',J([x.x.stockOk,x.age,x.a]),J([true,0,4400]));
    s.eq(where+': the next run has stock and new orders, and still says it',J(x.next),J([true,true,true,true]));
    s.eq(where+': refused for 3 days: still all kept, the stock goes on',J(x.days),J([0,600,true]));
    s.eq(where+': Shopify answers: 30 runs, all saved; counts right, OTHER empty, the error is old news',J([x.heal,x.end]),J([[30,true],[600,600,[],true]]));
    s.ok(where+': planted break (list cut at 500): seen',(await many6(where,CUT,[99,'before'])).lost===100);
    const kills=[];for(const wh of['before','after'])for(const nth of where==='night'?[1,2]:where==='first'?[1,5,12]:[1,5])kills.push(await many6(where,null,[nth,wh]));
    s.ok(where+': killed at '+kills.length+' places, then once more: none lost, 600 wait',kills.every(q=>q.hit&&!q.lost&&q.bad===600));}

  s.section('returns: kept pieces of a young day [K4]');
  const netRows=(M)=>J([M.netOf(100,.134,5),M.netOf(100,.134,35),M.netOf(100,.134,400),M.netOf(0,.134,10),M.netOf(-2,.134,10)].map(x=>Math.round(x*10)/10));
  s.eq('100 pieces: 86.6 at age 5, the real count from day 35; 0 stays 0; never under 0',netRows(C),J([86.6,100,100,0,0]));
  s.ok('never over what is seen, at any age',Array.from({length:60},(_,a)=>a).every(a=>[1,7,100].every(n1=>C.netOf(n1,C.STORE_RETURN_RATE,a)<=n1+1e-9&&C.netOf(n1,C.STORE_RETURN_RATE,a)>0)));
  s.ok('planted break (under 0 let through): seen',netRows(broken('sx-count','Math.max(0, seen)','seen'))!==netRows(C));

  s.section('the night job, called every hour [N3, N4]');
  w=world('2026-12-10T10:00:00Z');await w.run();r=await w.night();s.ok('first fill done at noon: the next call runs it at once, not only at 00:50',r.changed>0&&w.db.data(S.NIGHT).last===w.t);
  w.at('2026-12-10T18:50:00Z');r=await w.night();s.eq('23:50 PKT: still done',r.skipped,'done');
  w.at('2026-12-10T19:00:00Z');await w.run();w.at('2026-12-10T19:50:00Z');r=await w.night();s.ok('00:50 PKT: due',!r.skipped&&w.year('8001','2026')[A].k.length>0);
  const n3=[w.db.log.length,w.shop.calls.length];for(let h=1;h<24;h++){w.t+=3600;r=await w.night();}
  s.eq('23 more calls: no question to Shopify, nothing written',J([r.skipped,w.db.log.length,w.shop.calls.length]),J(['done',...n3]));
  w.at('2026-12-11T19:50:00Z');w.shop.fail=()=>{throw new Error('HTTP 401');};await w.night().catch(()=>{});w.shop.fail=null;w.at('2026-12-11T20:50:00Z');r=await w.night();s.ok('a night that failed is made good an hour later',!r.skipped);
  await w.db.doc(S.NIGHT).update({last:0});w.t+=60;r=await w.night();s.eq('worked a second time by force: no year record written again',r.yearWrites,0);
  // a run that saves just before or just after each save of the night job
  const mix=async(nth,when)=>{const z=world('2026-12-10T05:00:00Z');z.cfg.partBytes=1;let q;await play(z,'2026-12-10T18:00:00Z',{'2026-12-10T07:10:00Z':()=>{q=z.shop.sell([[A,2],[X,1]]);}});z.at('2026-12-10T19:00:00Z');await z.run();
    z.at('2026-12-10T19:40:00Z');z.shop.edit(q,[[B,1]]);z.at('2026-12-10T19:50:00Z');let n1=0,busy=false,ran=0;const go=async()=>{busy=true;const x=await z.run();if(x.error)throw new Error(x.error);ran++;busy=false;};
    if(!nth)await go();else z.db.hook=async(wh,ops)=>{if(busy||wh!==when)return;if(++n1===nth)await go();};
    await z.night();z.db.hook=null;z.saves=n1;z.ran=ran;return z;};
  const plain=everything(await mix(0)),mixed=[];let saves=0;
  for(const when of['before','after'])for(let q=1;q<=5;q++){const z=await mix(q,when);saves=Math.max(saves,z.saves);if(z.ran)mixed.push(everything(z)===plain);}
  s.ok('a run between any two saves of the night: the same bytes as one after the other ('+mixed.length+' places)',saves>=4&&mixed.length>=8&&mixed.every(Boolean));

  s.section('two owners press repair during a run and the night job [3.7]; log lines; the names job; off switch [F1]');
  const envs=['SX_RUN','FIREBASE_SERVICE_ACCOUNT','SHOPIFY_STORE_DOMAIN'].map(k1=>[k1,process.env[k1]]),load1=Module._load,f1x=global.fetch,said=[];
  const nightFn=fn['shopify-sync-night-background'].handler,say=console.log,sayE=console.error;let nameRuns=0,nameJob=async()=>({n:3});
  console.log=(...a)=>/^\[?shopify-sync/.test(a[0])?said.push(a.join(' ')):say(...a);console.error=(...a)=>said.push(a.join(' '));
  Module._load=function(q,...a){return /sx-catalog/.test(q)?{names:async e=>{nameRuns++;return nameJob(e);}}:load1.call(this,q,...a);};
  process.env.SX_RUN='1';process.env.FIREBASE_SERVICE_ACCOUNT='{}';process.env.SHOPIFY_STORE_DOMAIN='shop.test';cur.tokens={o:{email:'afnan@groovy.op'},p:{email:'ammar@groovy.op'}};
  try{
    const press=(t1,from)=>fn['shopify-sync-repair-background'].handler({httpMethod:'POST',body:J({idToken:t1,from})}).then(x=>x.statusCode);
    const both=async(order,during)=>{const z=world('2026-12-10T05:00:00Z');let q;await play(z,'2026-12-13T19:00:00Z',{'2026-12-10T07:10:00Z':()=>{q=z.shop.sell([[A,2]]);},'2026-12-11T07:10:00Z':()=>z.shop.edit(q,[[B,1]])});
      const d=z.db.D.get(S.DAILY+'/day_'+D).data;if(order){d.o[q.id]=d.o[q.id].replace('['+J(A)+',2','['+J(A)+',9');d.u=z.t+10;} // the fault to repair
      z.at('2026-12-14T19:00:00Z');z.cur=cur.db=z.db;let hit=false,codes=[];
      const pressBoth=async()=>{hit=true;codes=await Promise.all(order.map(([t1,from])=>press(t1,from)));};
      if(order)z.db.hook=async when=>{if(!hit&&when==='before')await pressBoth();};
      if(during==='night'){z.db.hook=null;await z.run();if(order)z.db.hook=async when=>{if(!hit&&when==='before')await pressBoth();};z.at('2026-12-14T19:50:00Z');await z.night();z.db.hook=null;z.redo=z.sync().redo;}
      else{const x=await z.run();z.db.hook=null;z.redo=z.sync().redo;z.lost=x.error;z.t+=900;await z.run();z.at('2026-12-14T19:50:00Z');await z.night();}
      z.t+=600;await play(z,'2026-12-16T19:00:00Z');z.codes=codes;return z;};
    const clean=everything(await both(null,'run'));
    for(const during of['run','night'])for(const order of[[['o',D],['p','2026-12-12']],[['p','2026-12-12'],['o',D]]]){const z=await both(order,during);
      s.eq('during the '+during+', '+order.map(x=>x[1].slice(-2)).join(' then ')+' Dec: one marker with the earlier day, and in the end as if nothing had happened',J([z.codes,z.redo,z.sync().redo,everything(z)===clean]),J([[200,200],dayS(D),null,true]));}

    // the shipped entry: real clock, token by fetch
    w=world('2026-12-10T10:00:00Z');w.t=Math.floor(Date.now()/1000)-60;w.cfg.firstDay=undefined;cur.db=w.db;let oauth=0;w.shop.sell([[A,1]],{updated:w.t-9999});
    global.fetch=async(u,q)=>{if(/oauth/.test(u)){oauth++;return{ok:true,status:200,json:async()=>({access_token:'secret-token'})};}const b=JSON.parse(q.body);return{ok:true,status:200,json:async()=>w.shop.post(b.query,b.variables)};};
    said.length=0;await fn['shopify-sync-background'].handler();const endLine=JSON.parse((said[1]||'').replace(/^\[shopify-sync\] end /,'')||'{}');
    s.eq('one start line, one end line',J(said.map(x=>x.split(' ').slice(0,2).join(' '))),J(['[shopify-sync] start','[shopify-sync] end']));
    s.ok('the end line has seconds, calls, points, waits, pages, Firestore seconds and the late count',['secs','calls','points','waits','pages','late_n','late_worst','orders_seen','bad'].every(k1=>typeof endLine[k1]==='number')&&endLine.calls===w.shop.calls.length&&endLine.points>0&&endLine.orders_seen===1&&typeof endLine.fs_secs.read==='number'&&typeof endLine.fs_secs.save==='number');
    s.ok('no price, no token, no order number in the log',!/1500|secret|9001/.test(said.join()));
    said.length=0;await nightFn();s.eq('the night, then the names job, each with its own lines',J([nameRuns,said.filter(x=>/ (start|end)/.test(x)).length]),J([1,4]));
    const q0=[oauth,w.shop.calls.length,w.db.log.length];await nightFn();s.eq('an hour later: no token asked, no question, no write, no names job',J([oauth,w.shop.calls.length,w.db.log.length,nameRuns]),J([...q0,1]));
    const nightWas=J(w.db.data(S.NIGHT));await w.db.doc(S.NIGHT).update({last:0});nameJob=async()=>{throw new Error('names broke');};await nightFn();
    s.ok('a names job that breaks has its own error record; the night and sync_err are untouched',/names broke/.test(w.db.data('shopify_sync_meta/names_err').err)&&!w.db.data(S.ERR)&&w.db.data(S.NIGHT).last>0&&nightWas.length>10);
    // the names alone failed: only they are tried again, by the hourly calls, never two within 50 minutes
    const E1='shopify_sync_meta/names_err',err1=()=>w.db.data(E1),now0=Date.now,at9=(Math.floor(now0()/864e5)+2)*864e5+4*36e5-now0();let skew=0;Date.now=()=>now0()+at9+skew*1000; // from 09:00 PKT on, so 00:50 never falls into this test
    try{
      const call=async min=>{skew+=min*60;const n1=nameRuns,k1=w.db.data(S.NIGHT).last,c1=w.shop.calls.length;await nightFn();return[nameRuns-n1,w.db.data(S.NIGHT).last===k1&&w.shop.calls.length===c1];};
      await w.db.doc(S.NIGHT).update({last:Math.floor(Date.now()/1000)});await w.db.doc(E1).update({try_at:Math.floor(Date.now()/1000)}); // the night stays done, whatever the hour of this test
      s.eq('10 min later: not yet; an hour later: the names only, the night and Shopify orders untouched',J([await call(10),await call(50)]),J([[0,true],[1,true]]));
      s.eq('called twice at once: one try',J([(skew+=3600,nameRuns),(await Promise.all([nightFn(),nightFn()]),nameRuns)].reduce((x,y1)=>y1-x)),J(1));
      nameJob=async()=>({skipped:'no stock record yet'});await call(60);s.ok('skipped is not done',!(err1().ok_at>=err1().try_at));
      nameJob=async()=>({n:3});await w.db.doc(S.NIGHT).update({last:Math.floor(Date.now()/1000)});
      s.eq('it works: marked, and not tried again',J([await call(60),err1().ok_at>=err1().try_at,...[await call(1),await call(59)].map(x=>x[0])]),J([[1,true],true,0,0]));
      await w.db.doc(E1).update({ok_at:1,try_at:Math.floor(Date.now()/1000)-3600});const err0=err1().err_at;s.eq('a names job that Netlify stopped leaves no error, and is tried again too',J([await call(0),err1().err_at===err0]),J([[1,true],true]));
      await w.db.doc(S.SYNC).update({ready:false});await w.db.doc(E1).update({ok_at:1,try_at:1});s.eq('first fill not finished: no names job',J(await call(60)),J([0,true]));await w.db.doc(S.SYNC).update({ready:true});
    }finally{Date.now=now0;}
    nameRuns=0;for(const v of['','probe']){process.env.SX_RUN=v;cur.db=null;global.fetch=async()=>{throw new Error('TOUCHED SHOPIFY');};said.length=0;await nightFn();s.eq('SX_RUN='+J(v)+': the hourly call does nothing, says nothing, runs no names job',J([nameRuns,said]),J([0,[]]));}
  }finally{Module._load=load1;global.fetch=f1x;console.log=say;console.error=sayE;cur.db=null;for(const[k1,v]of envs)if(v===undefined)delete process.env[k1];else process.env[k1]=v;}
  s.eq('names and first may be written, nothing beside them',J(['names','first','names2','xnames','all','catalog'].map(k1=>S.WRITES.some(re=>re.test('shopify_article_summary/'+k1)))),J([true,true,false,false,false,false]));

  s.section('probe of the new version [B3]');
  w=world('2026-12-10T10:00:00Z');o=w.shop.sell([[A,1]]);w.shop.sell([[A,1]]);w.shop.edit(o,[[B,1]]);w.t+=5;await w.db.doc(P.PROBE).set({at:w.t-600,stage:'done'}); // left by the first version 10 minutes ago
  r=await P.probe(w.env());s.eq('a record of another version does not block it; order_v2 and agree say ok',J([r.stage,r.v,r.order_v2.out,r.agree.out,w.shop.calls.filter(x=>x[0]==='sxEdits').map(x=>[x[1].id.endsWith(o.id),x[1].a]).slice(0,2)]),J(['done',P.PROBE_V,'ok','ok',[[true,10],[true,50]]]));
  w.t+=900;r=await P.probe(w.env());s.ok('its own record does',/24 hours/.test(r.skipped));
  await w.db.doc(P.PROBE).update({v:P.PROBE_V+1});r=await P.probe(w.env());s.eq('nor does one of a later version',r.stage,'done');
  await w.db.doc(P.PROBE).update({v:1});w.shop.fail=(op,v)=>op==='sxEdits'?{errors:[{message:'Access denied for agreements field'}]}:op==='sxOrdersUpdated'&&v.first===5?{errors:[{message:"Field 'discountedUnitPriceAfterAllDiscountsSet' doesn't exist"}]}:null;r=await P.probe(w.env());
  s.ok('a field it may not read: the error text, and the check goes on',/doesn't exist/.test(r.order_v2.error)&&/no order/.test(r.agree.error)&&r.stage==='done');
  await w.db.doc(P.PROBE).update({v:1});w.shop.fail=op=>op==='sxEdits'?{errors:[{message:'Access denied for agreements field'}]}:null;r=await P.probe(w.env());s.eq('also for the edit times alone',J([r.order_v2.out,r.agree.error]),J(['ok','shopify: Access denied for agreements field']));

  w=world('2026-12-10T10:00:00Z');r=await P.probe(w.env());s.eq('a shop without an order in 2 days proves nothing: no ok',J([r.order_v2.error,r.agree.error,r.stage]),J(['no order to look at','no order to look at','done']));

  s.section('schedules');
  const toml=fs.readFileSync(path.join(ROOT,'netlify.toml'),'utf8');
  s.ok('run every 15 minutes, night every hour at :50, repair not scheduled',/\[functions\."shopify-sync-background"\]\n\s*schedule = "\*\/15 \* \* \* \*"/.test(toml)&&/\[functions\."shopify-sync-night-background"\]\n\s*schedule = "50 \* \* \* \*"/.test(toml)&&!/shopify-sync-repair/.test(toml));
  return s;
};
