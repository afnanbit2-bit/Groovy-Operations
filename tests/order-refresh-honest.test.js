/* ─────────────────────────────────────────────────────────────────────────
   netlify/lib/shopify-order-refresh.js: honest completion (complete_short), scope recording, restart from a finished doc.
   Offline: in-memory Firestore with the one ordered limit-1 query, scripted Shopify fetch. Nothing live is called.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const path=require('path');
const Module=require('module');
const {suite,ROOT}=require('./harness');
const J=v=>JSON.stringify(v);
const NOW=Date.parse('2027-01-01T16:00:00Z');
const DAY=86400000;

function makeAdmin(state){
  const ref=(col,id)=>({id,path:col+'/'+id,
    async get(){const d=state.docs[col+'/'+id];return{id,exists:!!d,data:()=>d};},
    async set(data,opt){state.docs[col+'/'+id]=Object.assign(opt&&opt.merge?(state.docs[col+'/'+id]||{}):{},JSON.parse(J(data)));}});
  const db={
    collection(col){return{doc:id=>ref(col,id),
      where(f,op,v){this._q={f,op,v};return this;},orderBy(){return this;},limit(){return this;},
      async get(){if(state.queryFails)throw new Error('index missing');
        const q=this._q;const rows=Object.keys(state.docs).filter(k=>k.indexOf(col+'/')===0).map(k=>state.docs[k]).filter(d=>d[q.f]>=q.v).sort((a,b)=>a[q.f]<b[q.f]?-1:1).slice(0,1);
        return{forEach(fn){rows.forEach(r=>fn({data:()=>r}));}};}};},
    async getAll(...refs){return Promise.all(refs.map(r=>r.get()));},
    bulkWriter(){const ops=[];return{update(r,d){ops.push([r,d]);},async close(){for(const [r,d] of ops)Object.assign(state.docs[r.path],JSON.parse(J(d)));}};}
  };
  return{apps:[1],initializeApp(){},credential:{cert:()=>({})},firestore:Object.assign(()=>db,{FieldValue:{serverTimestamp:()=>'TS'}})};
}
function loadLib(state){
  const admin=makeAdmin(state);const orig=Module._load;
  Module._load=function(req,...rest){if(req==='firebase-admin')return admin;return orig.call(this,req,...rest);};
  try{for(const f of ['lib/shopify-order-refresh.js','lib/shopify-order-status.js'])delete require.cache[path.join(ROOT,'netlify',f)];
    return{lib:require(path.join(ROOT,'netlify','lib','shopify-order-refresh.js')),db:admin.firestore()};}
  finally{Module._load=orig;}
}
const H=h=>({get:k=>h[k.toLowerCase()]||null});
const ord=(id,created)=>({id,created_at:created,financial_status:'paid',cancelled_at:null,line_items:[],refunds:[]});
// scopes: array | 'forbidden' | 'throw'
function shop(state,pages,scopes){
  return async(url,opt)=>{
    state.urls.push(String(url));
    state.tokenSent=state.tokenSent||[];state.tokenSent.push(opt&&opt.headers&&opt.headers['X-Shopify-Access-Token']);
    if(/access_scopes\.json/.test(url)){
      if(scopes==='throw')throw new Error('network down');
      if(scopes==='forbidden')return{ok:false,status:403,json:async()=>({})};
      return{ok:true,status:200,json:async()=>({access_scopes:scopes.map(h=>({handle:h}))})};
    }
    const i=state.page++;
    const link=i<pages.length-1?{link:'<https://shop/admin/api/2026-04/orders.json?page_info=P'+(i+2)+'>; rel="next"'}:{};
    return{ok:true,status:200,headers:H(link),json:async()=>({orders:pages[i]}),text:async()=>''};
  };
}
const mk=(docs)=>{const st={docs:docs||{},writes:[],urls:[],page:0};Object.assign(st,loadLib(st));return st;};
const opts=(st,fetchFn,o)=>Object.assign({db:st.db,token:'SECRET-TOKEN',store:'shop',metaDoc:'order_refresh_now',mode:'manual',days:365,now:()=>NOW,fetchFn,budgetMs:600000,sleep:async()=>{}},o||{});
// Orders the app already holds: oldest 2026-03-26 (as in production).
const held=()=>({'shopify_orders/1':{created_at:'2026-03-26T00:00:00Z'},'shopify_orders/2':{created_at:'2026-11-05T00:00:00Z'}});
const META='shopify_sync_meta/order_refresh_now';

module.exports=async function(){
  const s=suite('order-refresh-honest');

  s.section('short window: Shopify shows only ~60 days while older orders are held');
  let st=mk(held());
  let r=await st.lib.refreshOrders(opts(st,shop(st,[[ord(2,'2026-11-05T00:00:00Z'),ord(3,'2026-12-20T00:00:00Z')]],['read_orders'])));
  let m=st.docs[META];
  s.eq('status is complete_short, not complete',J([r.status,m.status]),J(['complete_short','complete_short']));
  s.eq('reached_back_to / requested_from / days / reason recorded',J([m.reached_back_to,m.requested_from,m.days,m.short_reason]),J(['2026-11-05T00:00:00Z',new Date(NOW-365*DAY).toISOString(),365,'window_cut_short']));
  s.eq('no last_success_at for a short run',m.last_success_at,undefined);
  s.eq('scopes recorded, has_read_all_orders false',J([m.scopes,m.has_read_all_orders,!!m.scopes_checked_at]),J([['read_orders'],false,true]));
  s.ok('token is never stored or logged in the doc',!J(m).includes('SECRET-TOKEN'));
  s.ok('scope call sent the token only as the header on the shop host',st.urls[0]==='https://shop/admin/oauth/access_scopes.json'&&st.tokenSent[0]==='SECRET-TOKEN');

  s.section('reached back: same data, scope granted -> complete (legacy behaviour)');
  st=mk(held());
  r=await st.lib.refreshOrders(opts(st,shop(st,[[ord(1,'2026-03-26T00:00:00Z'),ord(2,'2026-11-05T00:00:00Z')]],['read_orders','read_all_orders'])));
  m=st.docs[META];
  s.eq('complete, has_read_all_orders true, no short_reason',J([m.status,m.has_read_all_orders,m.short_reason,!!m.last_success_at]),J(['complete',true,null,true]));
  s.eq('reached_back_to is the oldest seen',m.reached_back_to,'2026-03-26T00:00:00Z');

  s.section('a shop that truly has nothing older is complete, not short');
  st=mk({'shopify_orders/2':{created_at:'2026-11-05T00:00:00Z'}});
  r=await st.lib.refreshOrders(opts(st,shop(st,[[ord(2,'2026-11-05T00:00:00Z'),ord(3,'2026-12-20T00:00:00Z')]],['read_orders'])));
  s.eq('oldest stored == oldest seen -> complete',r.status,'complete');
  st=mk({});
  r=await st.lib.refreshOrders(opts(st,shop(st,[[ord(3,'2026-12-20T00:00:00Z')]],['read_orders'])));
  s.eq('nothing stored -> complete',r.status,'complete');
  st=mk({'shopify_orders/1':{created_at:'2026-11-01T00:00:00Z'}});
  r=await st.lib.refreshOrders(opts(st,shop(st,[[ord(3,'2026-11-10T00:00:00Z')]],['read_orders'])));
  s.eq('gap of 9 days is inside the 14-day tolerance -> complete',r.status,'complete');
  s.eq('tolerance is a named constant of 14 days',st.lib.REACH_TOLERANCE_DAYS,14);
  st=mk({'shopify_orders/1':{created_at:'2026-03-26T00:00:00Z'}});
  r=await st.lib.refreshOrders(opts(st,shop(st,[[ord(3,'2026-12-20T00:00:00Z')]],['read_orders']),{days:30}));
  s.eq('stored order older than the 30-day window is ignored -> complete',r.status,'complete');
  st=mk(held());st.queryFails=true;
  r=await st.lib.refreshOrders(opts(st,shop(st,[[ord(3,'2026-12-20T00:00:00Z')]],['read_orders'])));
  s.eq('if the stored-orders query fails no judgement is made -> complete',r.status,'complete');
  st=mk(held());
  r=await st.lib.refreshOrders(opts(st,shop(st,[[ord(3,'2026-12-20T00:00:00Z')]],['read_orders']),{mode:'scheduled',days:7}));
  s.eq('scheduled runs keep the old behaviour (no reach check)',r.status,'complete');

  s.section('scope check never fails the run');
  for(const [label,sc,err] of [['403 from Shopify','forbidden','http_403'],['network error','throw','network down']]){
    st=mk({});
    r=await st.lib.refreshOrders(opts(st,shop(st,[[ord(3,'2026-12-20T00:00:00Z')]],sc)));
    m=st.docs[META];
    s.eq(label+': run still completes, has_read_all_orders null, scopes_error set',J([r.status,m.has_read_all_orders,m.scopes_error]),J(['complete',null,err]));
  }

  s.section('resume keeps the oldest seen across a checkpoint');
  st=mk(held());
  const pages=[[ord(1,'2026-03-26T00:00:00Z')],[ord(3,'2026-12-20T00:00:00Z')]];
  let f=shop(st,pages,['read_all_orders']);
  let calls=0;
  const stop=async(u,o)=>{if(/orders\.json/.test(u)&&++calls===2){return{ok:false,status:500,text:async()=>'boom'};}return f(u,o);};
  await st.lib.refreshOrders(opts(st,stop)).catch(()=>{});
  // checkpoint after page 1 carries the oldest seen, the error handler keeps it
  s.eq('checkpoint after page 1 stored oldest_created_seen',st.docs[META].oldest_created_seen,'2026-03-26T00:00:00Z');
  st.docs[META].status='partial';st.docs[META].resume_url='https://shop/admin/api/2026-04/orders.json?page_info=P2';st.docs[META].window_start=new Date(NOW-365*DAY).toISOString();
  st.page=1;
  r=await st.lib.refreshOrders(opts(st,shop(st,pages,['read_all_orders'])));
  s.eq('resumed run ends complete (oldest from page 1 remembered, so it is not judged short)',r.status,'complete');

  s.section('RESTART: a finished doc is not resumed, a new manual run starts a fresh window and overwrites the status');
  for(const fin of ['complete','complete_short']){
    st=mk(Object.assign(held(),{[META]:{status:fin,resume_url:'https://shop/STALE',window_start:'2020-01-01T00:00:00Z',days:365,reached_back_to:'2026-11-05T00:00:00Z',short_reason:fin==='complete_short'?'window_cut_short':null}}));
    r=await st.lib.refreshOrders(opts(st,shop(st,[[ord(1,'2026-03-26T00:00:00Z')]],['read_all_orders'])));
    m=st.docs[META];
    s.ok(fin+': first orders call is a fresh window url, not the stored resume_url',st.urls.filter(u=>/orders\.json/.test(u))[0]===`https://shop/admin/api/2026-04/orders.json?limit=100&status=any&updated_at_min=${encodeURIComponent(new Date(NOW-365*DAY).toISOString())}`);
    s.eq(fin+': window_start is new, not the stored one',m.window_start,new Date(NOW-365*DAY).toISOString());
    s.eq(fin+': status overwritten to complete, short fields cleared',J([m.status,m.short_reason,m.reached_back_to]),J(['complete',null,'2026-03-26T00:00:00Z']));
  }
  st=mk(Object.assign(held(),{[META]:{status:'complete_short',days:365}}));
  r=await st.lib.refreshOrders(opts(st,shop(st,[[ord(3,'2026-12-20T00:00:00Z')]],['read_orders'])));
  s.eq('a complete_short doc can be re-run and is judged again (still short -> complete_short)',r.status,'complete_short');
  return s;
};
