/* ─────────────────────────────────────────────────────────────────────────
   netlify/functions/shopify-article-rollup-background.js (+ the -now wrapper)
   — the server-side article rollup for Inventory Intel (plan 10, P0).

   Everything runs against an in-memory Firestore and hand-made fixtures; the
   live Shopify store and Firestore are never touched. Expected values are
   worked out BY HAND in the comments of FIXTURE (today = Wed 30 Sep 2026,
   12:00 PKT; the first counted sale is 25 Sep, so 25 Sep 2026 is day-of-year
   index 267: Jan 31 + Feb 28 + Mar 31 + Apr 30 + May 31 + Jun 30 + Jul 31 +
   Aug 31 = 243 days before 1 Sep, + 25 = the 268th day, index 267).

   What is held: the cleaning rules (voided / refunded / partial refund / tip /
   no-SKU / duplicate SKU / swapped and numeric sizes / negative stock), the
   timing shift (a snapshot before 18:00 PKT is the previous day's close), a
   collision, a partial snapshot, inferred receipts with the max(5, 10%) floor,
   stock-outs, history that starts part-way (null, never zero), the per-size
   arrays, the summary numbers, an idempotent rerun, a nightly recompute that
   picks up a changed status and writes ONLY what changed, the 1 MiB guard, the
   shadow compare (and that it catches a tampered doc), the owner gate on the
   -now wrapper, the schedule and the three rules blocks.
   Cannot prove: that the live line items / snapshots look like these, the
   Netlify run time on 51k rows, or what the Console has published.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const {suite,ROOT}=require('./harness');
const {makeAdmin,loadFn,TOKENS,FAKE_SA,withEnv}=require('./ma-fake-admin');
const R=require('../netlify/functions/shopify-article-rollup-background.js');
const J=v=>JSON.stringify(v);
const clone=v=>JSON.parse(J(v));

// ── a small in-memory Firestore with where(>=, ==) and batches ───────────
const leaves=v=>v===null||typeof v!=='object'?1:Object.keys(v).reduce((n,k)=>n+leaves(v[k]),1);   // values in a doc: what a commit costs in memory
function makeDb(docs){
  const state={docs:docs||{},writes:[],batches:[],batchLog:[],pageBy:{},onOp:null,reads:0,queries:0,perCol:{},maxPage:0,failOn:null,deletes:[],statusLog:[]};
  const guard=(d,p)=>{if(d===undefined)throw new Error('undefined in '+p);if(d&&typeof d==='object')for(const k of Object.keys(d))guard(d[k],p+'.'+k);};
  const op=(what)=>{if(state.onOp)state.onOp(what);};   // called before every query, write, delete and batch
  const ref=(col,id)=>({id,path:col+'/'+id,
    async get(){state.reads++;const d=state.docs[col+'/'+id];return{id,exists:!!d,data:()=>clone(d)};},
    async set(data){guard(data,col+'/'+id);op('set '+col+'/'+id);state.docs[col+'/'+id]=clone(data);state.writes.push(col+'/'+id);if(col+'/'+id==='shopify_rollup_meta/status')state.statusLog.push(clone(data));},
    async delete(){op('delete '+col+'/'+id);delete state.docs[col+'/'+id];state.deletes.push(col+'/'+id);}});
  // Real Firestore ordering: the range field first (when a >= filter is used), then document id.
  // limit() / startAfter(snapshot) page through it; state.queries counts every get(), state.maxPage the largest page returned.
  const query=(col,filters,lim,after)=>({
    where(f,op,v){return query(col,filters.concat([[f,op,v]]),lim,after);},
    limit(n){return query(col,filters,n,after);},
    startAfter(snap){return query(col,filters,lim,snap);},
    async get(){
      op('query '+col);state.queries++;state.perCol[col]=(state.perCol[col]||0)+1;
      if(state.failOn&&state.failOn(col,state.perCol[col]))throw new Error('8 RESOURCE_EXHAUSTED: Quota exceeded.');
      if(state.hangOn&&state.hangOn(col,state.perCol[col]))await new Promise(()=>{});
      const rng=filters.filter(f=>f[1]==='>=').map(f=>f[0])[0];
      let out=Object.keys(state.docs).filter(k=>k.indexOf(col+'/')===0).map(k=>({id:k.slice(col.length+1),d:state.docs[k]}))
        .filter(x=>filters.every(([f,op,v])=>op==='>='?x.d[f]>=v:x.d[f]===v));
      const key=x=>(rng?String(x.d[rng])+'\u0000':'')+x.id;
      out.sort((a,b)=>key(a)<key(b)?-1:key(a)>key(b)?1:0);
      if(after){const ak=key({id:after.id,d:after.data()});out=out.filter(x=>key(x)>ak);}
      if(lim)out=out.slice(0,lim);
      state.reads+=out.length;state.maxPage=Math.max(state.maxPage,out.length);state.pageBy[col]=Math.max(state.pageBy[col]||0,out.length);
      const snaps=out.map(x=>({id:x.id,_key:key(x),data:()=>{const o=clone(x.d);if(state.onData)state.onData(col,o);return o;}}));
      return{docs:snaps,size:snaps.length,forEach:cb=>snaps.forEach(cb)};
    }});
  const db={collection(col){const q=query(col,[]);return Object.assign(q,{doc:id=>ref(col,id)});},
    batch(){const ops=[];return{set(r,d){ops.push([r,d]);},async commit(){op('commit');state.batches.push(ops.length);state.batchLog.push(ops.map(([r,d])=>({path:r.path,values:leaves(d)})));for(const [r,d] of ops)await r.set(d);}};}};
  return{db,state};
}

// ── FIXTURE ──────────────────────────────────────────────────────────────
const NOW=Date.UTC(2026,8,30,7,0,0);            // 30 Sep 2026 12:00 PKT
const TODAY='2026-09-30';
const I=267;                                    // day-of-year index of 2026-09-25
const P=(sku,color,size,extra)=>Object.assign({sku,product_title:'T '+sku.split('-')[0],color,size,product_type:'Tee'},extra||{});
const PRODUCTS=[
  P('GST001-S','Black','S',{published_at:'2026-09-05T09:00:00+05:00',created_at:'2026-09-01T09:00:00+05:00'}),
  P('GST001-M','Black','M',{published_at:'2026-09-05T09:00:00+05:00'}),
  P('GST001-M','Black','M'),                                    // duplicate SKU (a second variant row)
  P('GST001-L','Black','L'),
  P('GD007-28','28','',{product_type:'Denim',created_at:'2026-08-20T00:00:00+05:00'}),   // waist in the colour option
  P('GD007-30','30','',{product_type:'Denim'}),
  P('GSW001-M','M','Olive',{product_type:'Sweat'}),             // options swapped
  P('GHW001','Green','',{product_type:'Cap'}),
  P('GBIG001-M','Red','M')
];
const L=(day,sku,qty,price,status,extra)=>Object.assign({sku,quantity:qty,price,order_created_at:day+'T14:00:00+05:00',financial_status:status||'paid'},extra||{});
const LINES=[
  L('2026-09-25','GST001-S',2,1000),L('2026-09-25','GST001-S',1,1000),      // duplicate SKU, same day: S = 3
  L('2026-09-25','GST001-M',1,1000),
  L('2026-09-26','GST001-M',3,1000,'voided'),                               // voided 3
  L('2026-09-26','GST001-L',2,1000,'refunded'),                             // refunded 2
  L('2026-09-27','GST001-M',4,1000,'partially_refunded',{refunded_quantity:1}), // net 3, refunded 1
  L('2026-09-27','GST001-S',1,1000),
  L('2026-09-25','TIP',1,0.01),                                             // tip: non-merchandise
  L('2026-09-25','',2,500),L('2026-09-26','NO-SKU',3,500),                  // no SKU
  L('2026-09-28','GD007-28',2,3000),
  L('2026-09-29','GSW001-M',1,2000)
];
const at=(day,h)=>day+'T'+h+':00:00+05:00';
const SNAPS=[
  // 10:00 PKT on 26 Sep = the CLOSE of 25 Sep. Negative L clamped, M has a duplicate entry (8+2), one entry has no SKU.
  {id:'2026-09-26',data:{date:'2026-09-26',snapshot_at:at('2026-09-26','10'),items:{
    a:{sku:'GST001-S',available:10},b:{sku:'GST001-M',available:8},c:{sku:'GST001-L',available:-3},d:{sku:'GD007-28',available:5},
    e:{sku:'GD007-30',available:5},f:{sku:'GST001-M',available:2},g:{sku:'GSW001-M',available:4},h:{sku:'',available:3},
    i:{sku:'GHW001',available:2},j:{sku:'GBIG001-M',available:100}}}},
  // 22:00 on 25 Sep also = close of 25 Sep; the LATER snapshot (A) wins, this one is discarded
  {id:'2026-09-25',data:{date:'2026-09-25',variant_count:10,snapshot_at:at('2026-09-25','22'),items:{a:{sku:'GST001-S',available:99}}}},
  // 22:00 27 Sep = close of 27 Sep. GST001 restocked (L 0 -> 15)
  {id:'2026-09-27',data:{date:'2026-09-27',variant_count:10,snapshot_at:at('2026-09-27','22'),items:{
    a:{sku:'GST001-S',available:7},b:{sku:'GST001-M',available:6},c:{sku:'GST001-L',available:15},d:{sku:'GD007-28',available:5},
    e:{sku:'GD007-30',available:5},g:{sku:'GSW001-M',available:4},i:{sku:'GHW001',available:0},j:{sku:'GBIG001-M',available:108}}}},
  // a truncated snapshot (1 of ~10 variants) must not count as a day of truth
  {id:'2026-09-28',data:{date:'2026-09-28',variant_count:1,snapshot_at:at('2026-09-28','22'),items:{a:{sku:'GST001-S',available:1}}}},
  // 22:00 29 Sep
  {id:'2026-09-29',data:{date:'2026-09-29',variant_count:10,snapshot_at:at('2026-09-29','22'),items:{
    a:{sku:'GST001-S',available:6},b:{sku:'GST001-M',available:6},c:{sku:'GST001-L',available:14},d:{sku:'GD007-28',available:3},
    e:{sku:'GD007-30',available:5},g:{sku:'GSW001-M',available:7},i:{sku:'GHW001',available:0},j:{sku:'GBIG001-M',available:130}}}}
];
function seed(lines,snaps,prods){
  const docs={};
  (lines||LINES).forEach((l,i)=>{docs['shopify_line_items/o'+i+'_'+i]=clone(l);});
  (prods||PRODUCTS).forEach((p,i)=>{docs['shopify_products/'+(1000+i)]=clone(p);});
  (snaps||SNAPS).forEach(s=>{docs['shopify_inventory_snapshots/'+s.id]=clone(s.data);});
  return docs;
}
const slice=(a,from,n)=>a.slice(from,from+n);

module.exports=async function(){
  const s=suite('shopify-article-rollup');

  // ── units ────────────────────────────────────────────────────
  s.section('size estimate (the documented Firestore rule)');
  s.eq('path 3 + 1 + 16 + 32, key x (1+1), array 8 + 1 (null) + 3 (\'ab\')',R.estimateDocSize('a/b',{x:[1,null,'ab']}),66);

  s.section('cleaning rules, one row at a time');
  const C=R.cleanLineItem;
  s.eq('a paid row counts',J([C(L('2026-09-25','GST001-S',2,1000)).net,C(L('2026-09-25','GST001-S',2,1000)).code]),J([2,'GST001']));
  s.eq('a tip (Rs 0.01) is non-merchandise',C(L('2026-09-25','TIP',1,0.01)).rule,'non_merch');
  s.eq('Rs 0.99 is still under Rs 1',C(L('2026-09-25','GST001-S',1,0.99)).rule,'non_merch');
  s.eq('Rs 1 is merchandise',C(L('2026-09-25','GST001-S',1,1)).rule,undefined);
  s.eq('no SKU',C(L('2026-09-25','',1,500)).rule,'no_sku');
  s.eq('NO-SKU',C(L('2026-09-25','no-sku',1,500)).rule,'no_sku');
  s.eq('voided goes to vd, not sold',J([C(L('2026-09-25','GST001-S',3,1000,'voided')).voided,C(L('2026-09-25','GST001-S',3,1000,'voided')).net]),J([3,0]));
  s.eq('a cancelled_at voids it too',C(L('2026-09-25','GST001-S',3,1000,'paid',{cancelled_at:'2026-09-26'})).status,'voided');
  s.eq('refunded goes to rf',J([C(L('2026-09-25','GST001-S',2,1000,'refunded')).refunded,C(L('2026-09-25','GST001-S',2,1000,'refunded')).net]),J([2,0]));
  s.eq('refunded_quantity on a partial refund',J([C(L('2026-09-25','GST001-S',4,1000,'partially_refunded',{refunded_quantity:1})).refunded,C(L('2026-09-25','GST001-S',4,1000,'partially_refunded',{refunded_quantity:1})).net]),J([1,3]));
  s.eq('a partial refund with the field ABSENT is just sold (tolerated)',C(L('2026-09-25','GST001-S',4,1000,'partially_refunded')).net,4);
  s.eq('refunded_quantity above quantity is capped',C(L('2026-09-25','GST001-S',2,1000,'paid',{refunded_quantity:9})).net,0);
  s.eq('a bad date is excluded',C(L('soon','GST001-S',2,1000)).rule,'bad_day');
  s.eq('quantity 0 is excluded',C(L('2026-09-25','GST001-S',0,1000)).rule,'zero_qty');

  s.section('size reader');
  const SF=R.sizeFor;
  s.eq('plain size',SF('GST001-S',{size:'S',color:'Black'}).size,'S');
  s.eq('swapped: size in the colour option',J(SF('GSW001-M',{size:'Olive',color:'M'})),J({size:'M',swapped:true}));
  s.eq('numeric waist in the colour option (only a Size option)',J(SF('GD007-28',{size:'',color:'28'})),J({size:'28',swapped:true}));
  s.eq('numeric waist in the size option',SF('GD007-30',{size:'30',color:'Blue'}).size,'30');
  s.eq('a line item\'s own size is the fallback when there is no product',SF('GST001-XL',null,{size:'xl'}).size,'XL');
  s.eq('SKU suffix when no option is a size',SF('GST009-2XL',{size:'Big',color:'Red'}).size,'2XL');
  s.eq('nothing readable is Unknown',SF('GHW001',{size:'',color:'Green'}).size,'Unknown');

  s.section('timing: before 18:00 PKT is the previous day\'s close');
  const ms=(d,h)=>Date.parse(d+'T'+h+':00:00+05:00');
  s.eq('10:00 on the 26th is the 25th',R.effectiveDay(ms('2026-09-26','10'),'x').day,'2026-09-25');
  s.eq('17:59 is still the day before',R.effectiveDay(ms('2026-09-26','17')+59*60000,'x').day,'2026-09-25');
  s.eq('18:00 is the same day',R.effectiveDay(ms('2026-09-26','18'),'x').day,'2026-09-26');
  s.eq('22:00 is the same day',R.effectiveDay(ms('2026-09-26','22'),'x').day,'2026-09-26');
  s.eq('00:30 on 1 Oct is 30 Sep',R.effectiveDay(ms('2026-10-01','00')+30*60000,'x').day,'2026-09-30');
  s.eq('no time at all falls back to the id and says so',J(R.effectiveDay(null,'2026-09-26')),J({day:'2026-09-26',noTime:true,shifted:false}));

  // ── the full run over the fixture ────────────────────────────
  s.section('a first run with no meta rebuilds in full');
  const {db,state}=makeDb(seed());
  const rep=await R.runRollup({db,nowMs:NOW,triggeredBy:'test'});
  const D=state.docs;
  s.eq('state done',rep.state,'done');
  s.eq('mode full (upgraded — there was no meta)',J([rep.mode,rep.upgraded_to_full]),J(['full',true]));
  s.eq('coverage starts at the first counted sale',rep.coverage_from,'2026-09-25');
  s.eq('5 articles (TIP and the no-SKU rows are not one)',rep.articles,5);
  s.ok('no doc for TIP or for an empty code',!Object.keys(D).some(k=>/shopify_article_daily\/(TIP|_)/.test(k)));
  s.eq('5 year docs, all 2026',J(Object.keys(D).filter(k=>/shopify_article_daily/.test(k)).sort()),
    J(['GBIG001_2026','GD007_2026','GHW001_2026','GSW001_2026','GST001_2026'].map(x=>'shopify_article_daily/'+x).sort().concat([]).filter(x=>true)));
  const g=D['shopify_article_daily/GST001_2026'];

  s.section('GST001 — hand-computed days 25..30 Sep');
  s.eq('n = 273 days so far (idx 0..272)',g.n,273);
  s.eq('every array is n long',J([g.u.length,g.rev.length,g.vd.length,g.rf.length,g.st.length,g.ins.length,g.rc.length]),J([273,273,273,273,273,273,273]));
  s.eq('net units: 25th 4 (dup SKU rows summed 3 S + 1 M), 26th 0, 27th 4 (3 M + 1 S), then 0',J(slice(g.u,I,6)),J([4,0,4,0,0,0]));
  s.eq('revenue = net units x price',J(slice(g.rev,I,6)),J([4000,0,4000,0,0,0]));
  s.eq('voided units on the 26th',J(slice(g.vd,I,6)),J([0,3,0,0,0,0]));
  s.eq('refunded units: 2 on the 26th (whole row), 1 on the 27th (partial)',J(slice(g.rf,I,6)),J([0,2,1,0,0,0]));
  s.eq('stock: only days with a usable snapshot (25, 27, 29); 28th partial snapshot ignored',J(slice(g.st,I,6)),J([20,null,28,null,26,null]));
  s.eq('in-stock flags',J(slice(g.ins,I,6)),J([1,null,1,null,1,null]));
  s.eq('inferred receipt: 28 - 20 + 4 sold = 12 (>= max(5, 10% of 20) = 5) on the 27th; 29th -2 -> 0',J(slice(g.rc,I,6)),J([0,null,12,null,0,null]));
  s.eq('literal index check: u[267] is the 25th',g.u[267],4);
  s.eq('history before the synced sales is null, never zero',J([g.u[I-1],g.rev[I-1],g.vd[I-1],g.rf[I-1],g.st[I-1],g.u[0]]),J([null,null,null,null,null,null]));
  s.eq('sizes kept',J(Object.keys(g.sz).sort()),J(['L','M','S']));
  s.eq('size S units (3 on the 25th, 1 on the 27th)',J(slice(g.sz.S.u,I,6)),J([3,0,1,0,0,0]));
  s.eq('size M units (1, then 3 net of the refund)',J(slice(g.sz.M.u,I,6)),J([1,0,3,0,0,0]));
  s.eq('size L units: the refunded row sold nothing',J(slice(g.sz.L.u,I,6)),J([0,0,0,0,0,0]));
  s.eq('size S stock',J(slice(g.sz.S.st,I,6)),J([10,null,7,null,6,null]));
  s.eq('size M stock: 8 + the duplicate entry 2 = 10',J(slice(g.sz.M.st,I,6)),J([10,null,6,null,6,null]));
  s.eq('size L stock: -3 clamped to 0',J(slice(g.sz.L.st,I,6)),J([0,null,15,null,14,null]));

  s.section('other articles');
  const dn=D['shopify_article_daily/GD007_2026'],sw=D['shopify_article_daily/GSW001_2026'],hw=D['shopify_article_daily/GHW001_2026'],bg=D['shopify_article_daily/GBIG001_2026'];
  s.eq('GD007: waist sizes 28 and 30, from the colour option',J(Object.keys(dn.sz).sort()),J(['28','30']));
  s.eq('GD007 units on the 28th',J(slice(dn.u,I,6)),J([0,0,0,2,0,0]));
  s.eq('GD007 revenue 2 x 3000',dn.rev[I+3],6000);
  s.eq('GD007 stock 10, 10, 8 (5+5, 5+5, 3+5)',J([dn.st[I],dn.st[I+2],dn.st[I+4]]),J([10,10,8]));
  s.eq('GD007: sold 2, closed 2 lower: no receipt',J(slice(dn.rc,I,6)),J([0,null,0,null,0,null]));
  s.eq('GSW001: swapped options read as size M',J(Object.keys(sw.sz)),J(['M']));
  s.eq('GSW001: 7 - 4 + 1 sold = 4, under the floor of 5: not a receipt',sw.rc[I+4],0);
  s.eq('GHW001: stock-out — in stock, then out, out',J(slice(hw.ins,I,6)),J([1,null,0,null,0,null]));
  s.eq('GHW001: a cap has no size',J(Object.keys(hw.sz)),J(['Unknown']));
  s.eq('GBIG001: 100 -> 108 is under 10% of 100 (8 < 10): not a receipt',bg.rc[I+2],0);
  s.eq('GBIG001: 108 -> 130 = 22 >= 10% of 108: a receipt',bg.rc[I+4],22);

  s.section('the summary (compact list)');
  const sum=D['shopify_article_summary/all'];
  const a=sum.articles.find(x=>x.code==='GST001');
  s.eq('header',J([sum.version,sum.as_of,sum.coverage_from,sum.count]),J([1,TODAY,'2026-09-25',5]));
  s.eq('units 7/28/90 and lifetime',J([a.u7,a.u28,a.u90,a.ut]),J([8,8,8,8]));
  s.eq('revenue 28d',a.r28,8000);
  s.eq('stock is the latest snapshot (29th)',a.st,26);
  s.eq('first and last sale, receipt',J([a.fs,a.ll,a.lr]),J(['2026-09-25','2026-09-27','2026-09-27']));
  s.eq('live = published_at, labelled p',J([a.lv,a.ls]),J(['2026-09-05','p']));
  s.eq('in-stock rate over snapshot days 1, stock-out days 0',J([a.ins28,a.so28]),J([1,0]));
  s.eq('cover 26 / (8/28) = 91 days; sell-through 8/34',J([a.cov,a.stp]),J([91,0.235]));
  s.eq('avg price 1000; void rate 3/11; refund rate 3/11',J([a.ap,a.vr,a.rr]),J([1000,0.273,0.273]));
  s.eq('per-size latest stock and 28d units',J([a.ss,a.su]),J([{L:14,M:6,S:6},{M:4,S:4}]));
  s.eq('GD007 live falls back to created_at (c)',J([sum.articles.find(x=>x.code==='GD007').lv,sum.articles.find(x=>x.code==='GD007').ls]),J(['2026-08-20','c']));
  s.eq('GHW001 has no price and no sales: nulls, not zeros',J([sum.articles.find(x=>x.code==='GHW001').ap,sum.articles.find(x=>x.code==='GHW001').cov]),J([null,null]));
  s.eq('sorted by 28-day units, then code',J(sum.articles.map(x=>x.code)),J(['GST001','GD007','GSW001','GBIG001','GHW001']));

  s.section('meta: version, window, counters, data quality by rule');
  const m=D['shopify_rollup_meta/status'];
  s.eq('version and window',J([m.version,m.window.to,m.state]),J([1,TODAY,'done']));
  s.eq('rows read 12 (incl. the excluded ones)',m.counts.line_items_read,12);
  s.eq('excluded rows by rule',J(m.quality.excluded),J({no_sku:2,bad_day:0,zero_qty:0,non_merch:1,voided:1,refunded:1}));
  s.eq('excluded units by rule (no_sku 2+3, tip 1, voided 3, refunded 2 + 1 partial)',J(m.quality.excluded_units),J({no_sku:5,non_merch:1,voided:3,refunded:3}));
  s.eq('one partial-refund row',m.quality.partial_refund_rows,1);
  s.eq('negative stock: 1 entry, min -3',J([m.quality.negative_stock_entries,m.quality.negative_stock_min]),J([1,-3]));
  s.eq('duplicates: 1 product SKU, 1 snapshot entry; 1 stock row without a SKU',J([m.quality.duplicate_sku_products,m.quality.duplicate_sku_snapshot_rows,m.quality.no_sku_stock_rows]),J([1,1,1]));
  s.eq('snapshots: 5 read, 1 partial, 1 shifted, 1 collided',J([m.quality.snapshots_read,m.quality.snapshots_partial,m.quality.snapshots_shifted,m.quality.snapshots_collided]),J([5,1,1,1]));
  s.eq('size read from the colour option on 3 SKUs (GD007-28, GD007-30, GSW001-M)',m.quality.swapped_size_products,3);
  s.eq('sizes measured',J([m.sizes.summary_bytes>0,m.sizes.max_year_doc_bytes>0]),J([true,true]));
  s.eq('shadow compare agrees',J([m.shadow.mismatches,m.shadow.checked>0]),J([0,true]));

  // ── idempotence and the nightly recompute ────────────────────
  s.section('a rerun over the same data writes nothing new');
  const before=clone(D);
  state.writes.length=0;
  const rep2=await R.runRollup({db,nowMs:NOW});
  s.eq('now a nightly run (meta exists)',J([rep2.mode,rep2.upgraded_to_full]),J(['nightly',false]));
  s.eq('0 year docs written, all unchanged',J([rep2.counts.year_docs_written,rep2.counts.year_docs_unchanged]),J([0,5]));
  s.ok('no shopify_article_daily write at all',!state.writes.some(w=>/shopify_article_daily/.test(w)));
  s.ok('the article docs are identical',J(Object.keys(before).filter(k=>/article_daily/.test(k)).map(k=>before[k]))===J(Object.keys(D).filter(k=>/article_daily/.test(k)).map(k=>D[k])));
  s.ok('the summary is identical',J(before['shopify_article_summary/all'])===J(D['shopify_article_summary/all']));
  s.eq('coverage_from is carried, not recomputed from the window',rep2.coverage_from,'2026-09-25');

  s.section('a previous failure (quota) does not force a full rebuild: no death spiral');
  {
    const M='shopify_rollup_meta/status';
    const good=clone(D[M]);
    D[M]=Object.assign(clone(good),{state:'failed',error:'8 RESOURCE_EXHAUSTED: Quota exceeded.'});
    const rf=await R.runRollup({db,nowMs:NOW});
    s.eq('failed + valid coverage_from + current version: nightly, not upgraded',J([rf.mode,rf.upgraded_to_full,rf.state]),J(['nightly',false,'done']));
    s.eq('coverage_from is kept',rf.coverage_from,good.coverage_from);
    D[M]=Object.assign(clone(good),{state:'failed',error:'x',coverage_from:null});
    const rn=await R.runRollup({db,nowMs:NOW});
    s.eq('failed and no coverage_from: still a full rebuild',J([rn.mode,rn.upgraded_to_full]),J(['full',true]));
    D[M]=Object.assign(clone(good),{state:'failed',error:'x',version:0});
    const rv=await R.runRollup({db,nowMs:NOW});
    s.eq('failed and an old version: still a full rebuild',J([rv.mode,rv.upgraded_to_full]),J(['full',true]));
  }

  s.section('a status change inside the window is picked up, and only that article is rewritten');
  const lines2=clone(LINES);lines2[0].financial_status='refunded';           // GST001-S 2 units, 25 Sep
  Object.keys(D).filter(k=>/shopify_line_items/.test(k)).forEach(k=>delete D[k]);
  lines2.forEach((l,i)=>{D['shopify_line_items/o'+i+'_'+i]=clone(l);});
  state.writes.length=0;
  const rep3=await R.runRollup({db,nowMs:NOW});
  s.eq('one doc changed',J([rep3.counts.year_docs_written,rep3.counts.year_docs_unchanged]),J([1,4]));
  s.eq('it is GST001',J(state.writes.filter(w=>/article_daily/.test(w))),J(['shopify_article_daily/GST001_2026']));
  const g3=D['shopify_article_daily/GST001_2026'];
  s.eq('25 Sep units 4 -> 2, refunded 0 -> 2',J([g3.u[I],g3.rf[I]]),J([2,2]));
  s.eq('days outside the row are untouched',J([g3.u[I+2],g3.st[I+2]]),J([4,28]));

  s.section('an incremental run equals a full rebuild');
  const fresh=makeDb(seed(lines2));
  await R.runRollup({db:fresh.db,nowMs:NOW});
  const fullDocs=Object.keys(fresh.state.docs).filter(k=>/article_daily|article_summary/.test(k)).sort().map(k=>[k,fresh.state.docs[k]]);
  const incDocs=Object.keys(D).filter(k=>/article_daily|article_summary/.test(k)).sort().map(k=>[k,D[k]]);
  s.ok('same docs, byte for byte',J(incDocs)===J(fullDocs));

  s.section('the 1 MiB guard');
  const tiny=makeDb(seed());
  const repBig=await R.runRollup({db:tiny.db,nowMs:NOW,limits:{doc:1000}});
  s.eq('a year doc over the limit: state partial, not done',repBig.state,'partial');
  s.ok('no oversize year doc was written',!Object.keys(tiny.state.docs).some(k=>/article_daily/.test(k)));
  s.ok('the error names the doc and its size',repBig.errors.some(e=>/^year doc GST001_2026 \d+ B exceeds 1000/.test(e)));
  s.eq('the failed run still records itself',tiny.state.docs['shopify_rollup_meta/status'].state,'partial');
  const tiny2=makeDb(seed());
  const repBig2=await R.runRollup({db:tiny2.db,nowMs:NOW,limits:{summary:1000}});
  s.eq('a summary over the limit: partial',repBig2.state,'partial');
  s.ok('the summary was not written, the article docs were',!tiny2.state.docs['shopify_article_summary/all']&&Object.keys(tiny2.state.docs).filter(k=>/article_daily/.test(k)).length===5);
  s.ok('the error names the summary and its size',repBig2.errors.some(e=>/^summary \d+ B exceeds 1000/.test(e)));

  // ── shadow compare ───────────────────────────────────────────
  s.section('shadow compare catches a doc that disagrees with the raw rows');
  const good=new Map([['GST001',[clone(g)]]]);
  const sh0=R.shadowCompare(LINES,'2026-09-24',TODAY,good,dayNum('2026-09-25'));
  s.eq('GST001 alone: only it is checked against the rows that exist for the other codes (they differ: no doc)',sh0.mismatches>0,true);
  const all=new Map();
  Object.keys(D).filter(k=>/article_daily/.test(k)).forEach(k=>{const d=D[k];if(!all.has(d.code))all.set(d.code,[]);all.get(d.code).push(clone(d));});
  const okSh=R.shadowCompare(LINES.map((l,i)=>i===0?lines2[0]:l),'2026-09-24',TODAY,all,dayNum('2026-09-25'));
  s.eq('untouched docs: 0 mismatches',okSh.mismatches,0);
  all.get('GST001')[0].u[I+2]+=7;
  const badSh=R.shadowCompare(LINES.map((l,i)=>i===0?lines2[0]:l),'2026-09-24',TODAY,all,dayNum('2026-09-25'));
  s.eq('a tampered day: 1 mismatch, the code and both totals named',J([badSh.mismatches,badSh.sample[0]]),J([1,{code:'GST001',expected:6,got:13}]));
  all.get('GST001')[0].u[I+2]-=7;
  all.set('GZZ999',[{code:'GZZ999',year:2026,u:[0,0,5]}]);
  const extra=R.shadowCompare(LINES,'2026-01-01',TODAY,all,0);
  s.ok('a doc for an article with no sales rows is a mismatch too',extra.sample.some(x=>x.code==='GZZ999'&&x.expected===0&&x.got===5));

  // ── scale: measured sizes ────────────────────────────────────
  s.section('measured sizes at the real scale (366 articles, 6 sizes, 190 days of sales, 128 snapshots)');
  {
    const SZ=['XS','S','M','L','XL','2XL'],prods=[],lines=[],snaps=[];
    const N=366,DAYS=190,start=Date.UTC(2026,2,26);
    for(let a=0;a<N;a++)for(const z of SZ)prods.push({sku:'GT'+String(a).padStart(3,'0')+'-'+z,product_title:'Article '+a,color:'Black',size:z,product_type:'Tee',published_at:'2026-03-20T00:00:00+05:00'});
    let seq=0;
    for(let d=0;d<DAYS;d++){const day=new Date(start+d*86400000).toISOString().slice(0,10);
      for(let a=0;a<N;a++){const z=SZ[(a+d)%6];lines.push({sku:'GT'+String(a).padStart(3,'0')+'-'+z,quantity:1+(a+d)%3,price:1500,order_created_at:day+'T12:00:00+05:00',financial_status:'paid'});seq++;}}
    for(let d=DAYS-128;d<DAYS;d++){const day=new Date(start+d*86400000).toISOString().slice(0,10);const items={};
      for(let a=0;a<N;a++)for(let zi=0;zi<6;zi++)items[a+'_'+zi]={sku:'GT'+String(a).padStart(3,'0')+'-'+SZ[zi],available:(a*7+zi*3+d)%40};
      snaps.push({id:day,data:{date:day,snapshot_at:day+'T22:00:00+05:00',items}});}
    const big=makeDb(seed(lines,snaps,prods));
    const t0=Date.now();
    const repS=await R.runRollup({db:big.db,nowMs:Date.UTC(2026,8,30,7,0,0)});
    const secs=(Date.now()-t0)/1000;
    const yearDocs=Object.keys(big.state.docs).filter(k=>/article_daily/.test(k));
    const sizes=yearDocs.map(k=>R.estimateDocSize(k,big.state.docs[k]));
    const maxY=Math.max(...sizes),sumB=repS.sizes.summary_bytes;
    console.log('    [measured] '+yearDocs.length+' year docs, largest '+(maxY/1024).toFixed(1)+' KB, mean '+(sizes.reduce((x,y)=>x+y,0)/sizes.length/1024).toFixed(1)+' KB; summary '+(sumB/1024).toFixed(1)+' KB; '+lines.length+' rows + '+snaps.length+' snapshots in '+secs.toFixed(1)+' s');
    s.eq('state done at scale',repS.state,'done');
    s.eq('366 year docs',yearDocs.length,366);
    s.ok('every year doc is far under the 700 KB guard (<150 KB)',maxY<150*1024);
    s.ok('the summary is under 900 KB and under 1 MiB (measured '+(sumB/1024).toFixed(0)+' KB)',sumB<900*1024&&sumB<1048576);
    s.eq('shadow agrees over 69k rows',repS.shadow.mismatches,0);
    // the 30 Dec 2026 crash: every year doc in ONE commit needs over 900 MB in the real client (tests/article-rollup-emulator.js)
    const per=big.state.batchLog.map(b=>b.reduce((n,x)=>n+x.values,0)),all=per.reduce((x,y)=>x+y,0);
    s.ok('no commit holds more than 100,000 values ('+per.length+' commits, largest '+Math.max(...per)+', '+all+' in all)',all>1000000&&Math.max(...per)<=100000);
    const order=[].concat(...big.state.batchLog).map(x=>x.path);
    s.eq('every doc is written once, the summary last',J([order.length,new Set(order).size,order[order.length-1]]),J([367,367,'shopify_article_summary/all']));
    const nightly=makeDb(clone(big.state.docs));
    await R.runRollup({db:nightly.db,nowMs:Date.UTC(2026,9,1,7,0,0),sleep:async()=>{},pauseMs:0,log:()=>{}});
    s.ok('the next night rewrites every year doc too, in bounded commits',nightly.state.batches.reduce((x,y)=>x+y,0)===367&&nightly.state.batchLog.every(b=>b.reduce((n,x)=>n+x.values,0)<=100000));
    s.ok('and reads the stored year docs at most 10 at a time',nightly.state.pageBy.shopify_article_daily<=10);
  }

  // ── the wrapper, the schedule, the rules ─────────────────────
  s.section('the -now wrapper: owners only');
  {
    const st={tokens:TOKENS,docs:{}};
    const fn=withEnv({FIREBASE_SERVICE_ACCOUNT:FAKE_SA},()=>loadFn('netlify/functions/shopify-article-rollup-now-background.js',st));
    const core=require('../netlify/functions/shopify-article-rollup-background.js');
    const real=core.runRollup;const calls=[];
    core.runRollup=async(o)=>{calls.push({mode:o.mode,by:o.triggeredBy});return{state:'done',mode:o.mode};};
    const call=(method,token,body)=>withEnv({FIREBASE_SERVICE_ACCOUNT:FAKE_SA},()=>fn.handler({httpMethod:method,headers:token?{authorization:'Bearer '+token}:{},body}));
    try{
      s.eq('GET is refused',(await call('GET','t_afnan')).statusCode,405);
      s.eq('no token: 401',(await call('POST',null,'{}')).statusCode,401);
      s.eq('a manager is refused: 403',(await call('POST','t_mustafa','{}')).statusCode,403);
      s.eq('Raees is refused: 403',(await call('POST','t_raees','{}')).statusCode,403);
      s.eq('a mixed-case owner email is refused (the rules compare exactly)',(await call('POST','t_ammar_mixed','{}')).statusCode,403);
      s.eq('nothing ran for any refusal',calls.length,0);
      s.eq('bad JSON: 400',(await call('POST','t_afnan','{')).statusCode,400);
      const r1=await call('POST','t_afnan','{"mode":"full"}');
      s.eq('an owner gets 200 and mode full',J([r1.statusCode,JSON.parse(r1.body).mode]),J([200,'full']));
      await call('POST','t_ammar','{}');
      s.eq('the runs: full by afnan, nightly by ammar',J(calls),J([{mode:'full',by:'afnan@groovy.op'},{mode:'nightly',by:'ammar@groovy.op'}]));
    }finally{core.runRollup=real;}
  }

  // ── paged reads: totals identical to the ORIGINAL unpaged implementation ──
  s.section('paged reads give the same totals as the unpaged original');
  {
    const cp=require('child_process'),os=require('os');
    const fnDir=path.join(ROOT,'netlify','functions');
    // The unpaged original is frozen verbatim in tests/fixtures/shopify-article-rollup-unpaged.js (it was read from the remote branch origin/claude/fix-article-rollup, commit 50edce5d; that ref is gone once the branch is deleted, which killed a CI shard).
    const oldSrc=fs.readFileSync(path.join(ROOT,'tests','fixtures','shopify-article-rollup-unpaged.js'),'utf8');
    const oldPath=path.join(fnDir,'.rollup-frozen-'+process.pid+'.js');
    fs.writeFileSync(oldPath,oldSrc);
    let OLD;
    try{OLD=require(oldPath);}finally{fs.unlinkSync(oldPath);}
    s.ok('the frozen original has no pagedGet (it is the unpaged loader)',typeof OLD.runRollup==='function'&&OLD.pagedGet===undefined);
    s.ok('the new module exports pagedGet and a read budget',typeof R.pagedGet==='function'&&R.READ_BUDGET.nightly>0&&R.READ_BUDGET.full>R.READ_BUDGET.nightly);

    // deterministic generated data: n line items over 60 days, one snapshot a day
    let seedN=12345;const rnd=m=>{seedN=(seedN*1103515245+12345)&0x7fffffff;return seedN%m;};
    const SKUS=['GST001-S','GST001-M','GST001-L','GD007-28','GD007-30','GSW001-M','GHW001','GBIG001-M'];
    const STAT=['paid','paid','paid','refunded','voided','partially_refunded'];
    const genDay=k=>{const d=new Date(Date.UTC(2026,7,1+k));return d.toISOString().slice(0,10);};
    const genLines=(n,from)=>{const o=[];for(let i=0;i<n;i++){const st=STAT[rnd(STAT.length)];o.push(L(genDay(from+rnd(60)),SKUS[rnd(SKUS.length)],1+rnd(4),500+rnd(3000),st,st==='partially_refunded'?{refunded_quantity:1}:{}));}return o;};
    const genSnaps=()=>{const o=[];for(let k=0;k<60;k++){const items={};SKUS.forEach((sk,j)=>{items['i'+j]={sku:sk,available:rnd(40)};});const day=genDay(k);o.push({id:day,data:{date:day,variant_count:SKUS.length,snapshot_at:at(day,'22'),items}});}return o;};
    const seedBig=(n)=>{seedN=12345;return seed(genLines(n,0),genSnaps(),PRODUCTS);};
    const T=(docs)=>{const o={};for(const k of Object.keys(docs))if(/^shopify_article_(daily|summary)\//.test(k))o[k]=docs[k];return o;};
    const NOWB=Date.UTC(2026,9,1,7,0,0);
    const fast={sleep:async()=>{},pauseMs:0};

    // old vs new, same data, one mode. Returns both states so the caller can look at reads.
    const both=async(docs,runOpts,mkMeta)=>{
      const a=makeDb(clone(docs)),b=makeDb(clone(docs));
      const ra=await OLD.runRollup(Object.assign({db:a.db,nowMs:NOWB},runOpts.old||{}));
      const rb=await R.runRollup(Object.assign({db:b.db,nowMs:NOWB},fast,runOpts.pg||{}));
      return{a,b,ra,rb};
    };
    const same=(label,x)=>{
      s.eq(label+': year docs and summary deep-equal the original',J(T(x.b.state.docs)),J(T(x.a.state.docs)));
      s.eq(label+': same state, same article count',J([x.rb.state,x.rb.articles,x.rb.shadow]),J([x.ra.state,x.ra.articles,x.ra.shadow]));
      s.eq(label+': same year docs written / unchanged / quality',J([x.rb.counts.year_docs_written,x.rb.counts.year_docs_unchanged,x.rb.quality]),J([x.ra.counts.year_docs_written,x.ra.counts.year_docs_unchanged,x.ra.quality]));
    };

    const N=137;                               // not a multiple of 7, 20 or 25
    const docsBig=seedBig(N);
    const nDocs=Object.keys(docsBig).length;
    for(const ps of [7,1,25,500]){
      const x=await both(docsBig,{pg:{pageSize:ps}});
      same('full, page size '+ps,x);
      s.ok('full, page size '+ps+': no query returned more than a page',x.b.state.maxPage<=ps);
      s.eq('full, page size '+ps+': same docs read as the original (status-doc get aside)',x.rb.counts.docs_read_total,x.a.state.reads-1);   // -1: the original's one status-doc get
    }
    {
      const x=await both(docsBig,{pg:{pageSize:7}});
      s.ok('reads per run (full, '+nDocs+' docs): original 1 query per collection returned '+x.a.state.maxPage+' docs at once; paged '+x.b.state.queries+' queries of at most '+x.b.state.maxPage+' docs, '+x.b.state.reads+' docs total',x.a.state.queries<x.b.state.queries&&x.b.state.maxPage===7);
      s.eq('same total docs read, old vs paged (meta reads aside)',x.b.state.reads,x.a.state.reads);
    }
    // page-multiple: 60 line items, 60 snapshots, 9 products -> page size 20 divides 60 exactly
    {
      const d=seedBig(60);
      const x=await both(d,{pg:{pageSize:20}});
      same('dataset exactly a page multiple (60 line items / 20)',x);
      const x2=await both(d,{pg:{pageSize:60}});
      same('dataset exactly one full page (60 / 60)',x2);
      s.ok('an exact multiple costs one extra empty query, not a lost doc',x.b.state.perCol.shopify_line_items===4&&x.rb.counts.line_items_read===60);
    }
    // empty and tiny
    {
      const x=await both({},{pg:{pageSize:5}});
      same('empty collections',x);
      const one=await both(seed([LINES[0]],[],[]),{pg:{pageSize:5}});
      same('one doc',one);
      const one1=await both(seed([LINES[0]],[],[]),{pg:{pageSize:1}});
      same('one doc, page size 1',one1);
    }
    // nightly: a full run first (so meta and year docs exist), then more orders arrive, then a nightly run on both
    {
      const first=makeDb(clone(docsBig));
      await R.runRollup({db:first.db,nowMs:NOWB,...fast,pageSize:9});
      const extra=genLines(80,20);extra.forEach((l,i)=>{first.state.docs['shopify_line_items/zz'+i]=l;});
      const docs2=clone(first.state.docs);
      const x=await both(docs2,{pg:{pageSize:7}});
      same('nightly after a full run, page size 7',x);
      s.eq('nightly mode on both',J([x.ra.mode,x.rb.mode]),J(['nightly','nightly']));
      s.ok('nightly: the prior year docs were read in pages too',x.rb.counts.prior_docs_read>0&&x.b.state.maxPage<=7);
      const x1=await both(docs2,{pg:{pageSize:1}});
      same('nightly, page size 1',x1);
    }
    // quota error on page 3 of the line items: nothing is written, the failure is recorded, coverage_from survives
    {
      const base=makeDb(clone(docsBig));
      await R.runRollup({db:base.db,nowMs:NOWB,...fast,pageSize:9});
      const prevMeta=clone(base.state.docs['shopify_rollup_meta/status']);
      const docs3=clone(base.state.docs);
      for(let i=0;i<40;i++)docs3['shopify_line_items/qq'+i]=L(genDay(30+(i%25)),SKUS[i%SKUS.length],1,900);
      const f=makeDb(clone(docs3));
      f.state.failOn=(col,n)=>col==='shopify_line_items'&&n===3;
      const rf=await R.runRollup({db:f.db,nowMs:NOWB,...fast,pageSize:10});
      s.eq('a quota error on page 3 is recorded as failed',rf.state,'failed');
      s.ok('with the quota text',/Quota exceeded/.test(rf.error||''));
      s.eq('coverage_from is preserved',rf.coverage_from,prevMeta.coverage_from);
      s.eq('no year doc and no summary written',J(f.state.writes.filter(w=>/article_(daily|summary)/.test(w))),'[]');
      s.eq('the year docs and summary are byte-identical to before',J(T(f.state.docs)),J(T(docs3)));
      s.eq('only the status doc and its checkpoint were written',J([...new Set(f.state.writes)]),J(['shopify_rollup_meta/status','shopify_rollup_meta/ckpt_1_0']));
      s.eq('status doc state failed',f.state.docs['shopify_rollup_meta/status'].state,'failed');
      s.eq('it stopped after page 3 (no more line-item queries)',f.state.perCol.shopify_line_items,3);
      // same, but the quota error comes on the prior-year-docs read (the last read)
      const g=makeDb(clone(docs3));g.state.failOn=(col,n)=>col==='shopify_article_daily'&&n===2;
      const rg=await R.runRollup({db:g.db,nowMs:NOWB,...fast,pageSize:2});
      s.eq('a quota error while reading the prior year docs also writes nothing',J([rg.state,g.state.writes.filter(w=>/article_(daily|summary)/.test(w)).length]),J(['failed',0]));
    }
    // budget: hitting it fails loudly, never a truncated total
    {
      const b=makeDb(clone(docsBig));
      const rb=await R.runRollup({db:b.db,nowMs:NOWB,...fast,pageSize:10,readBudget:50});
      s.eq('a read budget overrun fails the run',rb.state,'failed');
      s.ok('and says so',/read budget of 50 docs exceeded/.test(rb.error||''));
      s.eq('nothing but the status doc and the checkpoint written',J([...new Set(b.state.writes)]),J(['shopify_rollup_meta/status','shopify_rollup_meta/ckpt_1_0']));
      const ok=makeDb(clone(docsBig));
      const rok=await R.runRollup({db:ok.db,nowMs:NOWB,...fast,pageSize:10,readBudget:nDocs});
      s.eq('a budget exactly equal to the docs read passes',rok.state,'done');
    }
    // pauses: one between pages, none after the last
    {
      const waits=[];const p=makeDb(clone(docsBig));
      await R.runRollup({db:p.db,nowMs:NOWB,pageSize:50,pauseMs:123,sleep:async(m)=>{waits.push(m);}});
      s.ok('a pause between pages, using the injected sleep',waits.length>0&&waits.every(m=>m===123));
      s.eq('one pause per full page (137 line items at 50 a page = 2; 60 snapshots at 8 a page = 7; 9 products = 0)',waits.length,9);
    }
    // ── resumable: stop at a deadline, carry on from the checkpoint ─────────
    {
      const STEP=1000, T0=NOWB;
      const mkClk=()=>({t:T0});
      const iso=ms=>new Date(ms).toISOString();
      const drive=async(dbh,clk,opts,maxRuns)=>{
        const log=[];
        for(let i=0;i<(maxRuns||600);i++){
          const r=await R.runRollup(Object.assign({db:dbh.db,nowMs:NOWB,clock:()=>clk.t,sleep:async()=>{clk.t+=STEP;},pauseMs:0},opts));
          log.push(r.state+(r.partial_reason?':'+r.partial_reason:''));
          if(!(r.state==='partial'&&r.partial_reason==='deadline'))return{r,log};
          clk.t+=60000;
        }
        throw new Error('did not finish');
      };
      const art=w=>/article_(daily|summary)/.test(w);
      const ckptDocs=st=>Object.keys(st.docs).filter(k=>/shopify_rollup_meta\/ckpt_/.test(k));
      const sameAsOld=(label,x,rb)=>{
        s.eq(label+': year docs and summary byte-identical to the frozen original',J(T(x.b.state.docs)),J(T(x.a.state.docs)));
        s.eq(label+': same state / article count / shadow / quality / written counts',J([rb.state,rb.articles,rb.shadow,rb.quality,rb.counts.year_docs_written,rb.counts.year_docs_unchanged,rb.coverage_from,rb.window]),J([x.ra.state,x.ra.articles,x.ra.shadow,x.ra.quality,x.ra.counts.year_docs_written,x.ra.counts.year_docs_unchanged,x.ra.coverage_from,x.ra.window]));
        s.eq(label+': the checkpoint is gone after the success',J([ckptDocs(x.b.state),x.b.state.docs['shopify_rollup_meta/status'].checkpoint]),J([[],undefined]));
      };
      const ref=async(docs)=>{const a=makeDb(clone(docs));const ra=await OLD.runRollup({db:a.db,nowMs:NOWB});return{a,ra};};

      // (a) full rebuild interrupted at several points, resumed to the end
      {
        const {a,ra}=await ref(docsBig);
        for(const [ps,dl,cb] of [[10,2*STEP,0],[10,5*STEP,0],[25,STEP,0],[500,0,0],[10,3*STEP,3000]]){
          const b=makeDb(clone(docsBig)),clk=mkClk();
          const {r,log}=await drive(b,clk,{pageSize:ps,deadlineMs:dl,ckptChunkBytes:cb||undefined});
          const label='full, page '+ps+', deadline '+dl/STEP+' pages'+(cb?', 3 KB chunks':'');
          sameAsOld(label,{a,ra,b},r);
          s.ok(label+': it really was interrupted ('+log.length+' invocations: '+log.slice(0,3).join(', ')+' ...)',ps===500&&dl===0?log.length>=1:log.length>2&&log[0]==='partial:deadline');
        }
      }
      // (a2) nightly interrupted
      {
        const first=makeDb(clone(docsBig));await R.runRollup({db:first.db,nowMs:NOWB,...fast,pageSize:9});
        const extra=genLines(80,20);extra.forEach((l,i)=>{first.state.docs['shopify_line_items/zz'+i]=l;});
        const docs2=clone(first.state.docs);delete docs2['shopify_rollup_meta/checkpoint'];
        const {a,ra}=await ref(docs2);
        const b=makeDb(clone(docs2)),clk=mkClk();
        const {r,log}=await drive(b,clk,{pageSize:7,deadlineMs:2*STEP});
        sameAsOld('nightly, page 7, deadline 2 pages',{a,ra,b},r);
        s.ok('nightly was interrupted too',log.length>2&&r.mode==='nightly');
      }
      // (b) the interruption: partial, a checkpoint, and not one summary / year-doc write
      {
        const b=makeDb(clone(docsBig)),clk=mkClk();
        const r=await R.runRollup({db:b.db,nowMs:NOWB,clock:()=>clk.t,sleep:async()=>{clk.t+=STEP;},pauseMs:0,pageSize:10,deadlineMs:3*STEP});
        const st=b.state.docs['shopify_rollup_meta/status'];
        s.eq('state partial, reason deadline',J([r.state,st.state,st.partial_reason]),J(['partial','partial','deadline']));
        s.ok('the checkpoint manifest holds the cursor, the generation and the counters',!!st.checkpoint&&!!st.checkpoint.li_cursor&&st.checkpoint.li_done===false&&st.checkpoint.gen===1&&st.checkpoint.chunks>=1&&st.checkpoint.reads>0);
        s.ok('progress counters are on the status doc',st.progress&&st.progress.phase==='line_items'&&st.progress.docs_read_total>0&&st.progress.line_items_read>0);
        s.eq('the chunk docs exist as the manifest says',ckptDocs(b.state).length,st.checkpoint.chunks);
        s.eq('NO year doc and NO summary write',J(b.state.writes.filter(art)),'[]');
        s.ok('no coverage_from / finished_at invented by a partial run',st.coverage_from===undefined&&st.finished_at===undefined);
        // the next run continues from the cursor: its first line-item page starts after the saved doc
        const before=b.state.perCol.shopify_line_items;
        const cur=st.checkpoint.li_cursor;
        const r2=await R.runRollup({db:b.db,nowMs:NOWB,clock:()=>clk.t,sleep:async()=>{clk.t+=STEP;},pauseMs:0,pageSize:10,deadlineMs:3*STEP});
        const st2=b.state.docs['shopify_rollup_meta/status'];
        s.ok('the second invocation resumed: flag set, cursor moved on, generation 2, the old chunks deleted',st2.resumed===true&&st2.checkpoint.li_cursor!==cur&&st2.checkpoint.gen===2&&b.state.deletes.some(d=>/ckpt_1_/.test(d)));
        s.ok('and did not re-read the first pages (line-item queries so far < a from-scratch pass)',b.state.perCol.shopify_line_items-before<=4&&r2.state==='partial');
        // heartbeat while running: the status doc was rewritten with moving heartbeats
        const hbs=new Set(b.state.statusLog.map(x=>x.heartbeat_at));
        s.ok('heartbeat_at moves while the run reads ('+hbs.size+' distinct values over two invocations)',hbs.size>=3);
      }
      // (c) a dead 'running' status is recorded as failed, then resumed; a live one blocks a second run
      {
        const {a,ra}=await ref(docsBig);
        // partial first, so there is a checkpoint; then pretend the process died: state back to 'running' with an old heartbeat
        const b=makeDb(clone(docsBig)),clk=mkClk();
        await R.runRollup({db:b.db,nowMs:NOWB,clock:()=>clk.t,sleep:async()=>{clk.t+=STEP;},pauseMs:0,pageSize:10,deadlineMs:3*STEP});
        const dead=b.state.docs['shopify_rollup_meta/status'];
        const hbOld=iso(clk.t-25*60000);
        b.state.docs['shopify_rollup_meta/status']=Object.assign({},dead,{state:'running',heartbeat_at:hbOld,last_success_at:'2026-09-01T00:00:00.000Z',coverage_from:'2026-01-01',finished_at:'2026-09-01T00:10:00.000Z'});
        delete b.state.docs['shopify_rollup_meta/status'].partial_reason;
        b.state.statusLog.length=0;
        const {r}=await drive(b,clk,{pageSize:10,deadlineMs:5*STEP});
        const failedRec=b.state.statusLog.find(x=>x.state==='failed');
        s.ok('the dead run was recorded as failed with the timeout text and its heartbeat',!!failedRec&&failedRec.error==='timed out: previous run did not finish (no heartbeat since '+hbOld+')');
        s.ok('the record kept coverage_from, finished_at, last_success_at and the checkpoint',failedRec&&failedRec.coverage_from==='2026-01-01'&&failedRec.finished_at==='2026-09-01T00:10:00.000Z'&&failedRec.last_success_at==='2026-09-01T00:00:00.000Z'&&!!failedRec.checkpoint);
        s.ok('the failure is on the status doc for the watchdog while the run goes on (running / partial entries carry last_failure_at)',b.state.statusLog.filter(x=>x.state==='running'||x.state==='partial').every(x=>!!x.last_failure_at));
        s.eq('and it then finished: done, from the checkpoint',J([r.state,r.last_failure_at]),J(['done',undefined]));
        // the dead run had a nightly-mode doc (coverage_from) so mode was nightly there; compare the data only through the finished state
        s.eq('the failure history is cleared by the success',b.state.docs['shopify_rollup_meta/status'].last_failure_at,undefined);
      }
      {
        const {a,ra}=await ref(docsBig);
        const b=makeDb(clone(docsBig)),clk=mkClk();
        await R.runRollup({db:b.db,nowMs:NOWB,clock:()=>clk.t,sleep:async()=>{clk.t+=STEP;},pauseMs:0,pageSize:10,deadlineMs:3*STEP});
        const st=b.state.docs['shopify_rollup_meta/status'];
        b.state.docs['shopify_rollup_meta/status']=Object.assign({},st,{state:'running',heartbeat_at:iso(clk.t-5*60000)});
        const w0=b.state.writes.length,q0=b.state.queries;
        const r=await R.runRollup({db:b.db,nowMs:NOWB,clock:()=>clk.t,sleep:async()=>{},pauseMs:0,pageSize:10});
        s.ok('a fresh heartbeat (5 min old): the second invocation exits and says why',r.state==='skipped'&&/another run is in progress/.test(r.reason));
        s.eq('without a single write or query',J([b.state.writes.length-w0,b.state.queries-q0]),J([0,0]));
        // a run with no heartbeat but a recent started_at counts as alive too; one 21 minutes old is dead
        b.state.docs['shopify_rollup_meta/status']=Object.assign({},st,{state:'running',heartbeat_at:iso(clk.t-21*60000)});
        const r2=await drive(b,clk,{pageSize:10,deadlineMs:5*STEP});
        s.ok('at 21 minutes the run is taken over and finishes',r2.r.state==='done'&&b.state.statusLog.some(x=>x.state==='failed'));
        // the resumed full rebuild equals the original
        sameAsOld('after the takeover',{a,ra,b},r2.r);
      }
      // (d) a quota error keeps the checkpoint, sets a back-off, and the retry continues instead of restarting
      {
        const {a,ra}=await ref(docsBig);
        const b=makeDb(clone(docsBig)),clk=mkClk();
        const o={pageSize:10,deadlineMs:3*STEP};
        await R.runRollup(Object.assign({db:b.db,nowMs:NOWB,clock:()=>clk.t,sleep:async()=>{clk.t+=STEP;},pauseMs:0},o));
        const cur1=b.state.docs['shopify_rollup_meta/status'].checkpoint.li_cursor;
        b.state.perCol.shopify_line_items=0;
        b.state.failOn=(col,n)=>col==='shopify_line_items'&&n===3;
        clk.t+=60000;
        const rq=await R.runRollup(Object.assign({db:b.db,nowMs:NOWB,clock:()=>clk.t,sleep:async()=>{clk.t+=STEP;},pauseMs:0},o,{deadlineMs:60*STEP}));
        const sq=b.state.docs['shopify_rollup_meta/status'];
        s.ok('the quota error is recorded as failed with its text',rq.state==='failed'&&/RESOURCE_EXHAUSTED/.test(sq.error));
        s.ok('the checkpoint was kept and moved forward (2 more pages), not reset',!!sq.checkpoint&&sq.checkpoint.li_cursor>cur1&&sq.checkpoint.li_done===false&&sq.checkpoint.gen===2);
        s.eq('a back-off of one hour is set',Date.parse(sq.retry_after)-clk.t<=3600000&&Date.parse(sq.retry_after)>clk.t,true);
        s.eq('no year doc / summary written',J(b.state.writes.filter(art)),'[]');
        b.state.failOn=null;
        const w0=b.state.writes.length;
        const rs=await R.runRollup(Object.assign({db:b.db,nowMs:NOWB,clock:()=>clk.t+10*60000,sleep:async()=>{},pauseMs:0},o));
        s.ok('an automatic run inside the back-off does nothing',rs.state==='skipped'&&/backing off/.test(rs.reason)&&b.state.writes.length===w0);
        clk.t+=61*60000;
        b.state.perCol.shopify_line_items=0;
        const {r,log}=await drive(b,clk,{pageSize:10,deadlineMs:50*STEP});
        s.ok('after the back-off it resumed ('+log.join(', ')+') and did not read the first line-item pages again',r.state==='done'&&r.runs===3&&b.state.perCol.shopify_line_items<=8);
        sameAsOld('after a quota error and a back-off',{a,ra,b},r);
        s.eq('the retry_after / failure history are gone after the success',J([b.state.docs['shopify_rollup_meta/status'].retry_after,b.state.docs['shopify_rollup_meta/status'].last_failure_at]),J([undefined,undefined]));
        // an owner's run (force) goes straight through the back-off
        const c=makeDb(clone(b.state.docs));c.state.docs['shopify_rollup_meta/status']=Object.assign({},c.state.docs['shopify_rollup_meta/status'],{state:'failed',retry_after:iso(clk.t+3600000),error:'8 RESOURCE_EXHAUSTED: Quota exceeded.'});
        const rf=await R.runRollup({db:c.db,nowMs:NOWB,clock:()=>clk.t,...fast,pageSize:10,force:true});
        s.ok('force:true (the owners\' button) ignores the back-off',rf.state!=='skipped');
      }
      // (e) page size 1, interrupted after every single page
      {
        const small=seedBig(23);
        const {a,ra}=await ref(small);
        const b=makeDb(clone(small)),clk=mkClk();
        const {r,log}=await drive(b,clk,{pageSize:1,deadlineMs:0},900);
        sameAsOld('page size 1, stopped after every page',{a,ra,b},r);
        s.ok('it took one invocation per page ('+log.length+' invocations, all partial:deadline but the last)',log.length>=23+60&&log.slice(0,-1).every(x=>x==='partial:deadline')&&log[log.length-1]==='done');
        s.eq('the cumulative page count survives the interruptions',r.counts.docs_read_total>=23+60+9,true);
      }
      // a checkpoint whose cursor doc has vanished is dropped whole, never half used
      {
        const {a,ra}=await ref(docsBig);
        const b=makeDb(clone(docsBig)),clk=mkClk();
        await R.runRollup({db:b.db,nowMs:NOWB,clock:()=>clk.t,sleep:async()=>{clk.t+=STEP;},pauseMs:0,pageSize:10,deadlineMs:3*STEP});
        delete b.state.docs[b.state.docs['shopify_rollup_meta/status'].checkpoint.li_cursor ? 'shopify_line_items/'+b.state.docs['shopify_rollup_meta/status'].checkpoint.li_cursor : ''];
        const r=await R.runRollup({db:b.db,nowMs:NOWB,clock:()=>clk.t,...fast,pageSize:10});
        s.ok('the run started over (resumed false) and finished',r.state==='done'&&b.state.docs['shopify_rollup_meta/status'].resumed===false);
      }
      // a checkpoint of another kind (mode) is not used
      {
        const b=makeDb(clone(docsBig)),clk=mkClk();
        await R.runRollup({db:b.db,nowMs:NOWB,mode:'full',clock:()=>clk.t,sleep:async()=>{clk.t+=STEP;},pauseMs:0,pageSize:10,deadlineMs:3*STEP});
        const st=b.state.docs['shopify_rollup_meta/status'];
        b.state.docs['shopify_rollup_meta/status']=Object.assign({},st,{checkpoint:Object.assign({},st.checkpoint,{version:0})});
        await R.runRollup({db:b.db,nowMs:NOWB,mode:'full',clock:()=>clk.t,...fast,pageSize:10});
        s.eq('a checkpoint of an older ROLLUP_VERSION is ignored',b.state.docs['shopify_rollup_meta/status'].resumed,false);
      }
      // (f) killed at EVERY query (a non-quota error thrown from the fake db), resumed: byte-identical to the frozen original
      {
        const {a,ra}=await ref(docsBig);
        const probe=makeDb(clone(docsBig));
        await R.runRollup({db:probe.db,nowMs:NOWB,...fast,pageSize:10,log:()=>{}});
        const total=probe.state.queries;
        let allSame=true,bad='',killedAtCkpt=0;
        for(let k=1;k<=total;k++){
          const b=makeDb(clone(docsBig)),clk=mkClk();let n=0;
          b.state.failOn=()=>{n++;if(n===k)throw new Error('killed at query '+k);return false;};
          const r1=await R.runRollup({db:b.db,nowMs:NOWB,clock:()=>clk.t,sleep:async()=>{clk.t+=STEP;},pauseMs:0,pageSize:10,ckptEveryPages:2,log:()=>{}});
          if(r1.state!=='failed'||!/killed at query/.test(r1.error||'')){allSame=false;bad='no failure at '+k;break;}
          if(b.state.docs['shopify_rollup_meta/status'].checkpoint)killedAtCkpt++;
          b.state.failOn=null;clk.t+=60000;
          const {r}=await drive(b,clk,{pageSize:10,ckptEveryPages:2,log:()=>{}});
          if(J(T(b.state.docs))!==J(T(a.state.docs))||r.state!==ra.state||J(r.shadow)!==J(ra.shadow)||J(r.quality)!==J(ra.quality)||ckptDocs(b.state).length){allSame=false;bad='differs after a kill at query '+k;break;}
        }
        s.ok('killed at each of the '+total+' queries in turn and resumed: year docs, summary, shadow and quality byte-identical to the frozen original, checkpoint cleaned up'+(bad?' ('+bad+')':''),allSame);
        s.ok('most kills left a checkpoint to resume from ('+killedAtCkpt+' of '+total+')',killedAtCkpt>=total-4);
      }
      // (g) checkpoint by work done: every 10 pages of line items, every 4 pages of snapshots; heapUsed is logged each time
      {
        const lines=[];const b=makeDb(clone(docsBig)),clk=mkClk();
        // the fake clock stands still (no pause adds time), so only the page count can trigger a checkpoint
        await R.runRollup({db:b.db,nowMs:NOWB,clock:()=>clk.t,sleep:async()=>{},pauseMs:0,pageSize:10,log:m=>lines.push(m)});
        const parsed=lines.map(l=>/phase (\w+) pages (\d+) docs (\d+) heapUsed (\d+) MB/.exec(l)).filter(Boolean).map(m=>({phase:m[1],pages:+m[2],heap:+m[4]}));
        s.ok('checkpoints were written without any time passing ('+parsed.length+')',parsed.length>=3);
        s.eq('the first one comes after 10 pages (1 products page + 9 line-item pages)',parsed[0].pages,10);
        const li=parsed.filter(x=>x.phase==='line_items'),sn=parsed.filter(x=>x.phase==='snapshots');
        s.ok('line-item checkpoints are 10 pages apart',li.every((x,i)=>i===0||x.pages-li[i-1].pages===10));
        s.ok('snapshot checkpoints are at most 4 pages apart once that phase starts',sn.length>=2&&sn.every((x,i)=>i===0||x.pages-sn[i-1].pages===4));
        s.ok('every checkpoint line carries a heapUsed MB figure',parsed.length>0&&parsed.every(x=>x.heap>0)&&lines.every(l=>/^\[article-rollup\]/.test(l)));
        const off=makeDb(clone(docsBig));const ln2=[];
        await R.runRollup({db:off.db,nowMs:NOWB,clock:()=>clk.t,sleep:async()=>{},pauseMs:0,pageSize:10,ckptEveryPages:0,log:m=>ln2.push(m)});
        s.eq('ckptEveryPages:0 turns the page rule off (time only)',ln2.length,0);
      }
      // (h) fatal handlers: an unhandled rejection / uncaught exception writes 'failed' with the text and the progress
      {
        const {EventEmitter}=require('events');
        for(const kind of ['unhandledRejection','uncaughtException']){
          const b=makeDb(clone(docsBig)),clk=mkClk();const proc=new EventEmitter();const exits=[];proc.exit=c=>exits.push(c);
          let n=0;
          b.state.failOn=(col)=>{if(col==='shopify_line_items'){n++;if(n===4)proc.emit(kind,new Error('stream blew up'));}return false;};
          // the first write of the failure state fails once: it is retried
          const origColl=b.db.collection;let failedOnce=false;
          b.db.collection=(c)=>{const q=origColl(c);const d=q.doc;q.doc=(id)=>{const r=d(id);const set=r.set;r.set=async(data)=>{if(data&&data.state==='failed'&&id==='status'&&!failedOnce){failedOnce=true;throw new Error('write hiccup');}return set(data);};return r;};return q;};
          const r=await R.runRollup({db:b.db,nowMs:NOWB,clock:()=>clk.t,sleep:async()=>{clk.t+=STEP;},pauseMs:0,pageSize:10,proc,exitOnFatal:true,log:()=>{}});
          const st=b.state.docs['shopify_rollup_meta/status'];
          s.ok(kind+': status is failed with the error text',st.state==='failed'&&new RegExp(kind+': Error: stream blew up').test(st.error)&&st.last_failure_error===st.error);
          s.ok(kind+': the last progress is on it (phase, pages, line items)',st.progress&&st.progress.phase==='line_items'&&st.progress.pages_read>=3&&st.progress.line_items_read>0);
          s.ok(kind+': the failure write was retried after one hiccup',failedOnce&&st.state==='failed');
          s.ok(kind+': what was read is kept as a checkpoint',!!st.checkpoint&&st.checkpoint.li_cursor&&ckptDocs(b.state).length>=1);
          s.eq(kind+': the run stopped and exits like node would (exit 1)',J([r.state,exits]),J(['failed',[1]]));
          s.eq(kind+': the listeners are removed after the run',J([proc.listenerCount('unhandledRejection'),proc.listenerCount('uncaughtException')]),J([0,0]));
          s.eq(kind+': no year doc / summary was written',J(b.state.writes.filter(art)),'[]');
          // the next run resumes from that checkpoint to the same bytes
          const {a,ra}=await ref(docsBig);
          clk.t+=60000;b.state.failOn=null;b.db.collection=origColl;
          const {r:r2}=await drive(b,clk,{pageSize:10,log:()=>{}});
          sameAsOld('after '+kind,{a,ra,b},r2);
        }
        // ordinary runs leave no listeners behind
        const before=[process.listenerCount('unhandledRejection'),process.listenerCount('uncaughtException')];
        const c=makeDb(clone(docsBig));await R.runRollup({db:c.db,nowMs:NOWB,...fast,pageSize:10,log:()=>{}});
        s.eq('a normal run leaves the process listeners as they were',J([process.listenerCount('unhandledRejection'),process.listenerCount('uncaughtException')]),J(before));
      }
      // (i) memory: the raw docs of a page are dropped once folded (WeakRef: none of the earlier pages survive a GC)
      {
        require('v8').setFlagsFromString('--expose-gc');const gc=require('vm').runInNewContext('gc');
        const b=makeDb(clone(docsBig));const refs={shopify_line_items:[],shopify_inventory_snapshots:[],shopify_products:[]};
        b.state.onData=(col,o)=>{if(refs[col])refs[col].push(new WeakRef(o));};
        const seen={};let alive=null;
        b.state.failOn=(col)=>{seen[col]=(seen[col]||0)+1;
          if(col==='shopify_inventory_snapshots'&&seen[col]===6){gc();alive={li:refs.shopify_line_items.filter(r=>r.deref()).length,liTotal:refs.shopify_line_items.length,sn:refs.shopify_inventory_snapshots.filter(r=>r.deref()).length,snTotal:refs.shopify_inventory_snapshots.length,pr:refs.shopify_products.filter(r=>r.deref()).length,prTotal:refs.shopify_products.length};}
          return false;};
        // a real macrotask between pages: WeakRef targets stay alive until the current job ends, and an all-microtask run is ONE job
        await R.runRollup({db:b.db,nowMs:NOWB,sleep:()=>new Promise(r=>setImmediate(r)),pauseMs:0,pageSize:10,log:()=>{}});
        s.ok('the probe ran (a GC was forced mid-run)',!!alive&&alive.liTotal>=N&&alive.snTotal>=40);
        s.eq('no line-item doc object is still referenced after its page was folded ('+(alive&&alive.li)+' of '+(alive&&alive.liTotal)+')',alive&&alive.li,0);
        s.ok('at most the page being read is alive among the snapshots ('+(alive&&alive.sn)+' of '+(alive&&alive.snTotal)+', page size 8)',alive&&alive.sn<=8);
      }
      // (j) a SIGKILL (out of memory) runs no code: the database simply stays as it was at that instant. Frozen before EVERY
      // query, write, delete and commit in turn, then a new run 25 minutes later: same bytes, nothing counted twice.
      for(const kind of ['full','nightly']){
        let start=docsBig;
        if(kind==='nightly'){const first=makeDb(clone(docsBig));await R.runRollup({db:first.db,nowMs:NOWB,...fast,pageSize:9,log:()=>{}});genLines(80,20).forEach((l,i)=>{first.state.docs['shopify_line_items/zz'+i]=l;});start=clone(first.state.docs);}
        const {a,ra}=await ref(start);
        const o={pageSize:10,ckptEveryPages:3,batchValues:4000,log:()=>{}};
        const frozen=[];const p=makeDb(clone(start));p.state.onOp=what=>frozen.push([what,clone(p.state.docs)]);
        await R.runRollup(Object.assign({db:p.db,nowMs:NOWB,clock:()=>NOWB,...fast},o));
        let bad='',reread=0;const seen=new Set();
        for(const [what,docs] of frozen){
          const clk={t:NOWB+25*60000},b=makeDb(docs);
          const st0=docs['shopify_rollup_meta/status'],wasRunning=!!st0&&st0.state==='running';
          const {r}=await drive(b,clk,o);
          seen.add(what.split(' ')[0]);
          if(J(T(b.state.docs))!==J(T(a.state.docs))||J(r.shadow)!==J(ra.shadow)||(wasRunning&&J(r.quality)!==J(ra.quality))||ckptDocs(b.state).some(k=>st0&&st0.checkpoint&&k.indexOf('ckpt_'+st0.checkpoint.gen+'_')>0)){bad='killed before: '+what;break;}
          if(what==='commit'&&b.state.perCol.shopify_line_items)reread++;
        }
        s.ok(kind+': killed before each of '+frozen.length+' operations in turn ('+[...seen].join(', ')+') and restarted: identical year docs, summary, shadow and quality'+(bad?' ('+bad+')':''),!bad&&frozen.length>40&&seen.has('commit'));
        s.eq(kind+': a kill during the writes re-reads no line item',reread,0);
      }
      // (k) what a killed run leaves behind says where it died; the next run records it
      {
        const phases=[];const b=makeDb(clone(docsBig));
        b.state.onOp=what=>{const st=b.state.docs['shopify_rollup_meta/status'];phases.push([what,st&&st.progress&&st.progress.phase]);};
        await R.runRollup({db:b.db,nowMs:NOWB,...fast,pageSize:10,log:()=>{}});
        const on=re=>[...new Set(phases.filter(x=>re.test(x[0])).map(x=>x[1]))];
        s.eq('the status names the step BEFORE it starts: products / line items / snapshots / writes',J([on(/query shopify_products/),on(/query shopify_line_items/),on(/query shopify_inventory/),on(/^commit/)]),J([['products'],['line_items'],['snapshots'],['writes']]));
        const c=makeDb(clone(docsBig));let dead=null;c.state.onOp=what=>{if(what==='commit'&&!dead)dead=clone(c.state.docs);};
        await R.runRollup({db:c.db,nowMs:NOWB,clock:()=>NOWB,...fast,pageSize:10,log:()=>{}});
        const d=makeDb(dead);await R.runRollup({db:d.db,nowMs:NOWB+25*60000,clock:()=>NOWB+25*60000,...fast,pageSize:10,log:()=>{}});
        const rec=d.state.statusLog.find(x=>x.state==='failed')||{};
        s.ok('the killed run is recorded as failed with its last step and memory ('+rec.last_failure_step+')',/^writes, memory \d+ MB, peak \d+ MB$/.test(rec.last_failure_step||''));
        s.eq('and an old status without a recorded step says so',J([await (async()=>{const o=makeDb(clone(docsBig));o.state.docs['shopify_rollup_meta/status']={version:1,state:'running',started_at:iso(NOWB-3600000)};await R.runRollup({db:o.db,nowMs:NOWB,clock:()=>NOWB,...fast,pageSize:10,log:()=>{}});return o.state.statusLog[0].last_failure_step;})()]),J(['not recorded']));
        const e=makeDb(clone(docsBig));e.state.onOp=what=>{if(what==='commit')throw new Error('3 INVALID_ARGUMENT: made up');};
        const re=await R.runRollup({db:e.db,nowMs:NOWB,...fast,pageSize:10,log:()=>{}});const se=e.state.docs['shopify_rollup_meta/status'];
        s.ok('an error while writing is recorded as failed: text, step and memory in the status doc',re.state==='failed'&&se.state==='failed'&&/INVALID_ARGUMENT/.test(se.error)&&/^writes, memory \d+ MB/.test(se.last_failure_step)&&se.progress.phase==='writes'&&se.progress.memory.rss_mb>0&&se.progress.memory.heap_mb>0&&se.progress.memory.peak_rss_mb>=se.progress.memory.rss_mb);
        s.ok('a successful run reports its memory too',b.state.docs['shopify_rollup_meta/status'].memory.peak_rss_mb>0);
      }
      // (l) an error while the checkpoint is being restored must not replace it with an empty one
      {
        const b=makeDb(clone(docsBig));
        await R.runRollup({db:b.db,nowMs:NOWB,clock:(()=>{let t=NOWB;return()=>t+=100;})(),...fast,pageSize:10,deadlineMs:1500,log:()=>{}});
        const M='shopify_rollup_meta/status',ck=clone(b.state.docs[M].checkpoint);
        const origColl=b.db.collection;b.db.collection=c=>{const q=origColl(c),d=q.doc;q.doc=id=>{const r=d(id);if(/^ckpt_/.test(id))r.get=async()=>{throw new Error('read hiccup');};return r;};return q;};
        const r=await R.runRollup({db:b.db,nowMs:NOWB,...fast,pageSize:10,log:()=>{}});
        s.ok('the restore failed and is recorded',r.state==='failed'&&/read hiccup/.test(r.error));
        s.eq('the good checkpoint is still the one on the status doc',J(b.state.docs[M].checkpoint),J(ck));
      }
      // (m) the retry cap: hourly automatic tries of a run that keeps dying
      {
        const M='shopify_rollup_meta/status';
        for(const how of ['killed','error']){
          let docs=clone(docsBig),ran=[],line=0;const H=3600000;
          const go=async(t,x)=>{const b=makeDb(docs);let dead=null;b.state.onOp=what=>{if(what==='commit'){if(how==='error')throw new Error('made up');if(!dead)dead=clone(b.state.docs);}};
            const r=await R.runRollup(Object.assign({db:b.db,nowMs:t,clock:()=>t,...fast,pageSize:10,log:()=>{}},x||{}));docs=dead||clone(b.state.docs);line+=b.state.perCol.shopify_line_items||0;return r;};
          for(let h=0;h<24;h++){const r=await go(NOWB+h*H);if(r.state!=='skipped')ran.push(h);}
          s.eq(how+': 24 hourly tries: three run, then one more 20 h after the last',J(ran),J([0,1,2,22]));
          s.ok(how+': the line items were read once, not at every try ('+line+' queries)',line<=15);
          const st=docs[M];
          s.ok(how+': the status stays readable: '+st.state+', attempts '+st.auto_attempts,st.auto_attempts===4);
          s.ok(how+': a skipped try says why',/retry cap/.test((await go(NOWB+24*H)).reason));
          const b=makeDb(docs);const r=await R.runRollup({db:b.db,nowMs:NOWB+24*H,clock:()=>NOWB+24*H,force:true,...fast,pageSize:10,log:()=>{}});
          s.eq(how+': an owner\'s button ignores the cap, and a success clears the count',J([r.state,b.state.docs[M].auto_attempts]),J(['done',0]));
        }
        {
          const b=makeDb(clone(docsBig));const st=[];
          for(let h=0;h<6;h++)st.push((await R.runRollup({db:b.db,nowMs:NOWB+h*3600000,clock:()=>NOWB+h*3600000,...fast,limits:{summary:100},log:()=>{}})).state);
          s.eq('a run that ends without its summary (too big) is capped too',J(st),J(['partial','partial','partial','skipped','skipped','skipped']));
        }
        const p=makeDb(clone(docsBig)),clk=mkClk();const {log}=await drive(p,clk,{pageSize:10,deadlineMs:2*STEP,log:()=>{}});
        s.ok('planned stops at the deadline are not failures: '+log.length+' slices ran to the end',log.length>R.MAX_AUTO_ATTEMPTS+1&&log[log.length-1]==='done');
      }
      // (k) a hung read is a recorded failure, not a silent death: the run stops saying where, keeps its checkpoint, and the next run resumes to the same bytes
      {
        const b=makeDb(clone(docsBig)),clk=mkClk();
        b.state.hangOn=(col,n)=>col==='shopify_line_items'&&n===6;
        const r=await R.runRollup({db:b.db,nowMs:NOWB,clock:()=>clk.t,sleep:async()=>{clk.t+=STEP;},pauseMs:0,pageSize:10,stallMs:40,log:()=>{}});
        const st=b.state.docs['shopify_rollup_meta/status'];
        s.ok('state failed with a "stalled" text naming the collection and page',r.state==='failed'&&st.state==='failed'&&/stalled: no answer after .* reading shopify_line_items page \d+/.test(st.error));
        s.ok('what was read is kept as a checkpoint',!!st.checkpoint&&ckptDocs(b.state).length>=1);
        const {a,ra}=await ref(docsBig);
        b.state.hangOn=null;clk.t+=60000;
        const {r:r2}=await drive(b,clk,{pageSize:10,log:()=>{}});
        sameAsOld('after a stalled read',{a,ra,b},r2);
      }
      // (n) a fatal error while a page is loading, above all the LAST page: the saved totals, the position and the "all read" flags
      // must describe the same moment, or the resumed run skips that page (its line items are missing from the totals) or adds one twice
      {
        const {EventEmitter}=require('events');
        const {a,ra}=await ref(docsBig);
        const count=makeDb(clone(docsBig));await R.runRollup({db:count.db,nowMs:NOWB,...fast,pageSize:10,log:()=>{}});
        const pagesOf={shopify_line_items:count.state.perCol.shopify_line_items,shopify_inventory_snapshots:count.state.perCol.shopify_inventory_snapshots};
        s.ok('the last page of both collections is a part-filled one (line items '+N%10+' of 10, snapshots '+60%8+' of 8)',N%10>0&&60%8>0&&pagesOf.shopify_line_items===Math.ceil(N/10)&&pagesOf.shopify_inventory_snapshots===Math.ceil(60/8));
        // slow: how many turns of the event loop each write takes, so that the checkpoint is being written while the page arrives, or after
        const crash=async(col,page,slow,late)=>{
          const b=makeDb(clone(docsBig)),clk=mkClk(),proc=new EventEmitter();proc.exit=()=>{};
          const orig=b.db.collection;
          b.db.collection=c=>{const q=orig(c),d=q.doc;q.doc=id=>{const r=d(id),set=r.set;r.set=async x=>{const copy=clone(x);for(let i=0;i<slow;i++)await new Promise(z=>setImmediate(z));return set(copy);};return r;};return q;};
          b.state.failOn=(c,n)=>{if(c===col&&n===page){const go=()=>proc.emit('uncaughtException',new Error('stray error'));if(late)setImmediate(go);else go();}return false;};
          const r=await R.runRollup({db:b.db,nowMs:NOWB,clock:()=>clk.t,sleep:()=>new Promise(z=>setImmediate(z)),pauseMs:0,pageSize:10,ckptChunkBytes:3000,proc,exitOnFatal:true,log:()=>{}});
          const saved=clone(b.state.docs['shopify_rollup_meta/status']);
          b.state.failOn=null;b.db.collection=orig;clk.t+=60000;
          const {r:r2}=await drive(b,clk,{pageSize:10,log:()=>{}});
          return{r,saved,b,r2,same:J(T(b.state.docs))===J(T(a.state.docs))&&J(r2.shadow)===J(ra.shadow)&&J(r2.quality)===J(ra.quality)};
        };
        for(const [col,name] of [['shopify_line_items','line items'],['shopify_inventory_snapshots','snapshots']]){
          const x=await crash(col,pagesOf[col],0,false);
          s.eq('a fatal error while the last page of '+name+' loads is recorded',x.saved.state,'failed');
          s.eq('last page of '+name+': the checkpoint does not say "all read" for a page it does not hold',J(col==='shopify_line_items'?x.saved.checkpoint.li_done:x.saved.checkpoint.snap_done),J(false));
          s.eq('last page of '+name+': the resumed run counts every row',J([x.r2.counts.line_items_read,x.r2.counts.snapshots_read]),J([N,60]));
          sameAsOld('fatal error on the last page of '+name+', resumed',{a,ra,b:x.b},x.r2);
          let bad='',tries=0;
          for(let p=1;p<=pagesOf[col];p++)for(const slow of [0,1,3])for(const late of [false,true]){tries++;if(!bad&&!(await crash(col,p,slow,late)).same)bad='page '+p+', writes '+slow+' turns, '+(late?'just after':'before')+' the read';}
          s.ok(name+': the same at every page, with fast and slow writes ('+tries+' crashes): identical totals after the resume'+(bad?' ('+bad+')':''),!bad);
        }
      }
      // the watchdog's reading of these states
      {
        const W=require('../netlify/functions/shopify-sync-watchdog-background.js');
        const m=W.SOURCES.article_rollup.toSyncMeta;
        s.eq('partial (deadline) is not an error',m({state:'partial',partial_reason:'deadline',started_at:'x',last_success_at:null}).last_status,'partial');
        s.eq('failed is an error, with its text',J([m({state:'failed',error:'timed out'}).last_status,m({state:'failed',error:'timed out'}).last_error]),J(['error','timed out']));
        s.eq('a recorded failure stays an error while the resumed run is running / partial',J([m({state:'running',last_failure_at:'2026-10-01T00:00:00Z',last_failure_error:'timed out'}).last_status,m({state:'partial',last_failure_at:'2026-10-01T00:00:00Z',last_failure_error:'t'}).last_status]),J(['error','error']));
        s.eq('but not once a later success exists',m({state:'running',last_failure_at:'2026-10-01T00:00:00Z',last_success_at:'2026-10-02T00:00:00Z'}).last_status,'running');
      }
    }
  }
  s.section('schedule and rules');
  {
    const toml=fs.readFileSync(path.join(ROOT,'netlify.toml'),'utf8');
    s.ok('scheduled 06:15 UTC',/\[functions\."shopify-article-rollup-background"\]\s*\n\s*schedule = "15 6 \* \* \*"/.test(toml));
    s.ok('after the 04:00 catalog sync and the 05:00 snapshot',/"shopify-catalog-sync"\]\s*\n\s*schedule = "0 4 /.test(toml)&&/"shopify-inventory-snapshot"\]\s*\n\s*schedule = "0 5,17 /.test(toml));
    s.ok('the -now wrapper has no schedule (Netlify answers 403 to a scheduled one)',!/functions\."shopify-article-rollup-now-background"/.test(toml));
    const rules=fs.readFileSync(path.join(ROOT,'firestore.rules'),'utf8');
    for(const c of ['shopify_article_daily','shopify_article_summary','shopify_rollup_meta']){
      const mm=new RegExp('match /'+c+'/\\{id\\} \\{([\\s\\S]*?)\\n    \\}').exec(rules);
      s.ok(c+': a match block, read isQaRead() || signedIn(), write false',!!mm&&/allow read: if isQaRead\(\) \|\| \(signedIn\(\)\);/.test(mm[1])&&/allow write: if false;/.test(mm[1]));
    }
  }
  return s;
};
function dayNum(d){const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(d);return Math.floor(Date.UTC(+m[1],+m[2]-1,+m[3])/86400000);}
