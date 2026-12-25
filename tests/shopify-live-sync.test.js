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
  s.eq('flags: EX number, exchange tags, draft order, edited',J([await fl({name:'EX2240'}),await fl({tags:['Exchange']}),await fl({tags:['Exchange_order']}),await fl({source:'shopify_draft_order'}),await fl({edited:1})]),J([2,2,2,4,8]));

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
  s.eq('5xx: waits 2 and 4 s and halves the page',J([r.stockOk,w.t-t0,w.shop.calls.slice(0,3).map(x=>x[1].first)]),J([true,6,[100,50,25]]));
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

  s.section('schedules');
  const toml=fs.readFileSync(path.join(ROOT,'netlify.toml'),'utf8');
  s.ok('run every 15 minutes, night every hour at :50, repair not scheduled',/\[functions\."shopify-sync-background"\]\n\s*schedule = "\*\/15 \* \* \* \*"/.test(toml)&&/\[functions\."shopify-sync-night-background"\]\n\s*schedule = "50 \* \* \* \*"/.test(toml)&&!/shopify-sync-repair/.test(toml));
  return s;
};
