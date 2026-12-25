/* A small fake Shopify (raw GraphQL answers) and a small fake Firestore for tests/shopify-live-sync.test.js.
   Made-up sizes and orders only. The fake Firestore keeps what matters here: all-or-nothing batches, the lastUpdateTime guard
   (code 9), create on an existing record (6), update on a missing one (5), a number filter that skips fields of another type, no
   undefined and no list inside a list. */
'use strict';
const {Q}=require('../netlify/lib/shopify-gql.js');
const iso=t=>new Date(t*1000).toISOString(),last=g=>String(g).split('/').pop();
const err=(code,m)=>Object.assign(new Error(m),{code});

function fakeDb(){
  const D=new Map(),log=[];let ver=0;
  const check=(v,inList)=>{if(v===undefined)throw new Error('undefined value');if(Array.isArray(v)){if(inList)throw new Error('a list inside a list');v.forEach(x=>check(x,true));}
    else if(v&&typeof v==='object'&&!(v instanceof Uint8Array))Object.values(v).forEach(x=>check(x,false));};
  const map=v=>v&&typeof v==='object'&&!Array.isArray(v)&&!(v instanceof Uint8Array);
  const merge=(a,b)=>{const o=Object.assign({},a);for(const k in b)o[k]=map(o[k])&&map(b[k])?merge(o[k],b[k]):b[k];return o;};
  const snap=p=>{const x=D.get(p);return{id:p.split('/')[1],exists:!!x,updateTime:x&&x.ver,data:()=>x?structuredClone(x.data):undefined};};
  const test=o=>{check(o.data);const x=D.get(o.p);
    if(o.k==='create'&&x)throw err(6,'ALREADY_EXISTS');if(o.k==='update'&&!x)throw err(5,'NOT_FOUND');
    if(o.guard!==undefined&&x.ver!==o.guard)throw err(9,'FAILED_PRECONDITION');};
  const put=o=>{const x=D.get(o.p),d=structuredClone(o.data);log.push(o.p);D.set(o.p,{ver:++ver,data:o.k==='update'?Object.assign(x.data,d):o.merge&&x?merge(x.data,d):d});return{writeTime:ver};};
  const one=async o=>{test(o);return put(o);};
  const op=(k,p,data,opt)=>({k,p,data,merge:!!(opt&&opt.merge),guard:k==='update'&&opt?opt.lastUpdateTime:undefined});
  const ref=p=>({p,get:async()=>snap(p),set:(d,o)=>one(op('set',p,d,o)),create:d=>one(op('create',p,d)),update:(d,o)=>one(op('update',p,d,o))});
  const query=(c,fs=[],sort)=>({where:(f,o,v)=>query(c,[...fs,[f,o,v]],sort),orderBy:f=>query(c,fs,f),async get(){
    const ok=(x,[f,o,v])=>o==='in'?v.includes(x[f]):typeof x[f]===typeof v&&(o==='>'?x[f]>v:o==='>='?x[f]>=v:x[f]===v);
    let docs=[...D.keys()].filter(p=>p.startsWith(c+'/')).map(snap).filter(s=>fs.every(q=>ok(s.data(),q)));
    if(sort)docs.sort((a,b)=>a.data()[sort]-b.data()[sort]);return{docs,size:docs.length};}});
  const db={D,log,hook:null,doc:ref,collection:c=>query(c),getAll:async(...r)=>r.map(x=>snap(x.p)),
    batch(){const ops=[];const b={};for(const k of['set','create','update'])b[k]=(r,d,o)=>{ops.push(op(k,r.p,d,o));return b;};
      b.commit=async()=>{if(db.hook)await db.hook('before',ops);ops.forEach(test);const res=ops.map(put);if(db.hook)await db.hook('after',ops);return res;};return b;},
    data:p=>{const x=D.get(p);return x&&x.data;}};
  return db;
}

function fakeShop(now){
  const S={sizes:new Map(),orders:new Map(),hide:new Set(),hideById:new Set(),calls:[],fail:null,places:1,pageLines:15};let n=0;
  const size=s=>({legacyResourceId:s.id,product:{legacyResourceId:s.p},inventoryItem:{tracked:s.tracked!==false,inventoryLevels:{nodes:Array.from({length:S.places},(_,i)=>({quantities:[{name:'available',quantity:i?0:s.a},{name:'committed',quantity:i?0:s.c}]}))}}});
  const cut=(a,k)=>({nodes:a.slice(0,k),pageInfo:{hasNextPage:a.length>k}});
  const order=(o,L)=>({legacyResourceId:o.id,name:o.name||'#'+o.id,createdAt:iso(o.made),updatedAt:iso(o.updated),cancelledAt:o.cancelled?iso(o.cancelled):null,edited:!!o.edited,tags:o.tags||[],sourceName:o.source||'web',
    lineItems:cut(o.lines.map((l,i)=>({id:'L/'+i,quantity:l.q,currentQuantity:l.q-o.refunds.reduce((s,r)=>s+r.items.reduce((t,x)=>t+(x[0]===i?x[1]:0),0),0)+(l.odd||0),variant:l.v?{legacyResourceId:l.v}:null,originalUnitPriceSet:{shopMoney:{amount:'1500.0'}},discountedUnitPriceAfterAllDiscountsSet:{shopMoney:{amount:l.paid||'1500.0'}}})),L),
    refunds:o.refunds.map(r=>({createdAt:iso(r.at),processedAt:iso(r.at),refundLineItems:cut(r.items.map(([i,q,ty])=>({quantity:q,restockType:ty,lineItem:{id:'L/'+i}})),50)}))});
  const page=(list,v)=>{const i=v.after?+v.after:0;return{nodes:list.slice(i,i+v.first),pageInfo:{hasNextPage:i+v.first<list.length,endCursor:String(i+v.first)}};};
  const times=q=>[...q.matchAll(/'([^']+)'/g)].map(m=>Date.parse(m[1])/1000);
  S.add=(id,a,p,x)=>S.sizes.set(id,Object.assign({id,a,c:0,p:p||'8001'},x));
  // a sale: stock falls at once, as on Shopify. `shows` = the search knows the order only from then on; `slow` {until, was} = the
  // search still has the old "updated" time of a changed order
  S.sell=(lines,x)=>{const o=Object.assign({id:String(9000+ ++n),made:now(),updated:now(),refunds:[]},x,{lines:lines.map(([v,q])=>({v,q}))});S.orders.set(o.id,o);for(const l of o.lines)if(S.sizes.has(l.v))S.sizes.get(l.v).a-=l.q;return o;};
  S.refund=(o,items)=>{o.refunds.push({at:now(),items});o.updated=now();for(const[i,q,ty]of items)if(ty==='RETURN'||ty==='CANCEL')S.sizes.get(o.lines[i].v).a+=q;};
  // an edit in Shopify: [variant, pieces] adds a new line, [line number, pieces] more or fewer pieces of a line. As seen on the live
  // store: taking off is a refund CANCEL, and the edit is an "agreement" with its own time
  S.edit=(o,items)=>{const sales=[],off=[];o.edited=1;for(let[i,q]of items){if(typeof i==='string'){o.lines.push({v:i,q:0});i=o.lines.length-1;}
      if(q>0){o.lines[i].q+=q;S.sizes.get(o.lines[i].v).a-=q;}else off.push([i,-q,'CANCEL']);sales.push([i,q]);}
    if(off.length)S.refund(o,off);o.updated=now();(o.edits=o.edits||[]).push({at:now(),sales});};
  const agree=(o,v)=>{const sale=([i,q])=>({quantity:q,actionType:q>0?'ORDER':'RETURN',lineType:'PRODUCT',lineItem:{id:'L/'+i}}),ed=o.edits||[];
    const first=o.lines.map((l,i)=>[i,l.q-ed.reduce((s,e)=>s+e.sales.reduce((t,x)=>t+(x[0]===i&&x[1]>0?x[1]:0),0),0)]).filter(x=>x[1]>0).map(sale);
    return cut([{happenedAt:iso(o.made),reason:'ORDER',sales:cut([...first,{quantity:null,actionType:'ORDER',lineType:'SHIPPING'}],v.s)},...ed.map(e=>({happenedAt:iso(e.at),reason:'ORDER_EDIT',sales:cut(e.sales.map(sale),v.s)}))],v.a);};
  S.post=async(query,v)=>{
    const op=/query (\w+)/.exec(query)[1];S.calls.push([op,JSON.parse(JSON.stringify(v))]);
    if(Q[op]&&Q[op]!==query)throw new Error('changed query '+op);
    const f=S.fail&&await S.fail(op,v);if(f)return f;
    const seen=[...S.orders.values()].filter(o=>!(o.shows>now()));let data;
    if(op==='sxSizes')data={productVariants:page([...S.sizes.values()].filter(s=>!S.hide.has(s.id)).map(size),v)};
    else if(op==='sxSizesById')data={nodes:v.ids.map(last).map(id=>S.sizes.has(id)&&!S.hideById.has(id)?size(S.sizes.get(id)):null)};
    else if(op==='sxOrdersUpdated')data={orders:page(seen.filter(o=>(o.slow&&now()<o.slow.until?o.slow.was:o.updated)>=times(v.q)[0]).sort((a,b)=>a.updated-b.updated).map(o=>order(o,S.pageLines)),v)};
    else if(op==='sxOrdersMade')data={orders:page(seen.filter(o=>o.made>=times(v.q)[0]&&o.made<times(v.q)[1]).map(o=>order(o,S.pageLines)),v)};
    else if(op==='sxOrder')data={order:S.orders.has(last(v.id))?order(S.orders.get(last(v.id)),100):null};
    else if(op==='sxEdits')data={order:S.orders.has(last(v.id))?{agreements:agree(S.orders.get(last(v.id)),v)}:null};
    else if(op==='sxOrdersCount')data={ordersCount:{count:seen.filter(o=>o.made>=times(v.q)[0]&&o.made<times(v.q)[1]).length}};
    else if(op==='sxScopes')data={currentAppInstallation:{accessScopes:[{handle:'read_products'},{handle:'read_orders'}]}};
    else if(op==='sxChanged')data={orders:{nodes:seen.filter(o=>o.updated>=Math.floor(times(v.q)[0])).map(o=>({legacyResourceId:o.id,updatedAt:iso(o.updated)}))}};
    else throw new Error('unknown query '+op);
    return{data,extensions:{cost:{requestedQueryCost:50,actualQueryCost:40,throttleStatus:{maximumAvailable:2000,currentlyAvailable:1500,restoreRate:100}}}};
  };
  return S;
}
module.exports={fakeDb,fakeShop};
