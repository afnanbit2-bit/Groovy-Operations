/* js/gvd-io.js with a fake Firestore (every function takes its Firestore functions from `env`).
   Held: a read never says ok with nothing when it failed or came from the cache only; truncated is set at the limit; gvdSave refuses a stale rev / changed field and writes NOTHING;
   it writes patch + history together (one commit, rev+1, reads before writes); permission and network errors come back as 'blocked' / 'offline'; the product/PO/stock/fabric readers sit on gvdRead and the pure core.
   NOT proved: real Firestore transaction retry/contention behaviour (the fake commits once), real error codes beyond the ones the fake throws. */
'use strict';
const path=require('path');
const {suite,ROOT}=require('./harness');
const IO=require(path.join(ROOT,'js/gvd-io.js'));

function mkFake(seed){
  const data=JSON.parse(JSON.stringify(seed||{}));   // {col:{id:doc}}
  const f={data,fromCache:false,failRead:null,failCommit:null,log:[],commits:[],autoN:0,queries:[]};
  const ref=(col,id)=>({_col:col,_id:id});
  const snapOf=(col,id)=>({id,exists:()=>!!(data[col]&&data[col][id]),data:()=>JSON.parse(JSON.stringify((data[col]||{})[id])),metadata:{fromCache:f.fromCache}});
  const env={
    db:{_db:1},now:()=>5000,
    collection:(db,col)=>({_coll:col}),
    doc:(a,b,c)=>a&&a._coll?ref(a._coll,'auto'+(++f.autoN)):ref(b,c),
    where:(fl,op,v)=>({k:'where',fl,op,v}),orderBy:(fl,d)=>({k:'orderBy',fl,d}),limit:n=>({k:'limit',n}),
    query:(c,...parts)=>({_coll:c._coll,parts}),
    getDoc:async r=>{f.log.push('getDoc '+r._col+'/'+r._id);if(f.failRead)throw f.failRead;return snapOf(r._col,r._id);},
    getDocs:async q=>{
      f.queries.push(q);if(f.failRead)throw f.failRead;
      let ids=Object.keys(data[q._coll]||{});const lim=(q.parts||[]).find(p=>p.k==='limit');
      if(lim)ids=ids.slice(0,lim.n);
      return{docs:ids.map(id=>snapOf(q._coll,id)),metadata:{fromCache:f.fromCache}};
    },
    runTransaction:async(db,fn)=>{
      const writes=[];let wrote=false;
      const tx={
        get:async r=>{if(wrote)throw new Error('read after write');f.log.push('tx.get '+r._col+'/'+r._id);if(f.failRead)throw f.failRead;return snapOf(r._col,r._id);},
        set:(r,d,o)=>{wrote=true;f.log.push('tx.set '+r._col+'/'+r._id);writes.push([r,d,o]);}
      };
      const out=await fn(tx);
      if(f.failCommit)throw f.failCommit;
      const batch=[];
      writes.forEach(([r,d,o])=>{data[r._col]=data[r._col]||{};data[r._col][r._id]=o&&o.merge?Object.assign({},data[r._col][r._id]||{},d):d;batch.push(r._col+'/'+r._id);});
      f.commits.push(batch);
      return out;
    }
  };
  f.env=env;return f;
}
const snapshot=f=>JSON.stringify(f.data);

module.exports=async function(){
  const s=suite('gvd-io');

  s.section('gvdRead: never an empty ok for an unread collection');
  let f=mkFake({articles:{A1:{name:'a'},A2:{name:'b'}}});
  let r=await IO.gvdRead('articles',{},f.env);
  s.ok('collection read ok',r.ok&&r.rows.length===2&&r.err===null&&r.fromCache===false);
  s.eq('rows carry id',r.rows[0].id,'A1');
  s.eq('not truncated without a limit',r.truncated,false);
  f.fromCache=true;r=await IO.gvdRead('articles',{},f.env);
  s.ok('cache-only answer is refused by default',r.ok===false&&r.rows===null&&r.fromCache===true&&/connection/.test(r.err));
  r=await IO.gvdRead('articles',{serverOnly:false},f.env);
  s.ok('cache accepted only when asked, and marked',r.ok&&r.fromCache===true&&r.rows.length===2);
  f.fromCache=false;f.failRead=Object.assign(new Error('boom'),{code:'unavailable'});
  r=await IO.gvdRead('articles',{},f.env);
  s.ok('a throw is ok:false with rows null (not [])',r.ok===false&&r.rows===null&&r.err==='boom');
  r=await IO.gvdRead('articles',{id:'A1'},f.env);
  s.ok('a failed single read is ok:false',r.ok===false&&r.rows===null);
  f.failRead=null;
  f=mkFake({});r=await IO.gvdRead('articles',{},f.env);
  s.ok('a truly empty collection from the server is ok with []',r.ok===true&&Array.isArray(r.rows)&&r.rows.length===0);
  f.fromCache=true;r=await IO.gvdRead('articles',{},f.env);
  s.ok('an empty CACHE answer is not ok',r.ok===false&&r.rows===null);
  r=await IO.gvdRead('articles',{},{db:null});
  s.ok('no database is not an empty list',r.ok===false&&r.rows===null);
  r=await IO.gvdRead('',{},f.env);
  s.ok('no collection name fails',r.ok===false);

  s.section('gvdRead: single doc, query parts, truncated');
  f=mkFake({articles:{A1:{name:'a'},A2:{name:'b'},A3:{name:'c'}}});
  r=await IO.gvdRead('articles',{id:'A2'},f.env);
  s.ok('one doc by id',r.ok&&r.rows.length===1&&r.rows[0].id==='A2'&&r.rows[0].name==='b');
  r=await IO.gvdRead('articles',{id:'NOPE'},f.env);
  s.ok('a missing doc, server-confirmed, is ok with []',r.ok&&r.rows.length===0);
  r=await IO.gvdRead('articles',{limit:3},f.env);
  s.ok('limit == rows is truncated',r.ok&&r.rows.length===3&&r.truncated===true);
  r=await IO.gvdRead('articles',{limit:2},f.env);
  s.ok('limit < rows is truncated',r.rows.length===2&&r.truncated===true);
  r=await IO.gvdRead('articles',{limit:4},f.env);
  s.ok('limit > rows is not truncated',r.rows.length===3&&r.truncated===false);
  await IO.gvdRead('articles',{where:[['updatedAt','>','x']],orderBy:['ts','desc'],limit:5},f.env);
  const q=f.queries[f.queries.length-1];
  s.eq('query got where, orderBy, limit in order',(q.parts||[]).map(p=>p.k).join(','),'where,orderBy,limit');
  await IO.gvdRead('articles',{orderBy:[['a'],['b','desc']]},f.env);
  s.eq('several orderBy',f.queries[f.queries.length-1].parts.length,2);

  s.section('gvdGetProducts');
  f=mkFake({articles:{GB001:{code:'GB001',name:'Lib',images:['i.jpg']}},shopify_articles:{GB001:{title:'Shop'},GB002:{title:'Shop two'}},products:{ZZ9:{code:'ZZ9',name:'Custom'}}});
  f.env.catalog=[{code:'GB003',name:'Static'},{code:'GB001',name:'Static one'}];
  let p=await IO.gvdGetProducts({},f.env);
  s.ok('ok, merged and sorted by code',p.ok&&p.products.map(x=>x.code).join(',')==='GB001,GB002,GB003,ZZ9',p.products&&p.products.map(x=>x.code).join(','));
  s.eq('article beats shop and static',p.products[0].name,'Lib');
  s.eq('shop only',p.products[1].name,'Shop two');
  s.eq('static only',p.products[2].name,'Static');
  s.eq('custom product',p.products[3].custom,true);
  s.eq('nothing missing',p.missing.length,0);
  const origGet=f.env.getDocs;
  f.env.getDocs=async q=>{if(q._coll==='shopify_articles')throw new Error('shopify down');return origGet(q);};
  p=await IO.gvdGetProducts({},f.env);
  s.ok('a required source failing is ok:false, products null',p.ok===false&&p.products===null&&p.failed.join()==='shopify_articles');
  f.env.getDocs=async q=>{if(q._coll==='products')throw new Error('denied');return origGet(q);};
  p=await IO.gvdGetProducts({},f.env);
  s.ok('the optional old products failing is named, not hidden',p.ok===true&&p.missing.join()==='products');
  f.env.getDocs=origGet;f.fromCache=true;
  p=await IO.gvdGetProducts({},f.env);
  s.ok('cache-only answers: not ok, products null',p.ok===false&&p.products===null);
  f.fromCache=false;p=await IO.gvdGetProducts({limit:1},f.env);
  s.eq('truncated carried up',p.truncated,true);

  s.section('gvdGetPos / gvdGetStockSnapshot / gvdGetFabric');
  f=mkFake({pos:{P1:{currentStage:'cutting',ts:2},P2:{poStatus:'cancelled',ts:1}},
    store_items:{S1:{code:'S1',balance:150},S2:{code:'S2',balance:900,lowStockThreshold:1000},S3:{code:'S3',sizeSpecific:true,sizes:{S:0}}},
    fabric_inventory:{F1:{rolls:[{weight:30},{weight:5,status:'reserved'}],thresholds:{t1:100,t2:60,t3:40}},F2:{totalWeight:80}}});
  const ps=await IO.gvdGetPos({},f.env);
  s.ok('pos with their stage',ps.ok&&ps.pos[0].gvdStage==='cutting'&&ps.pos[1].gvdStage==='cancelled');
  const qpos=f.queries[f.queries.length-1];
  s.eq('pos read newest first',qpos.parts[0].fl+' '+qpos.parts[0].d,'ts desc');
  const st=await IO.gvdGetStockSnapshot({},f.env);
  s.ok('stock statuses from the core (default 200)',st.ok&&st.items.map(i=>i.gvdStatus).join()==='amber,amber,red');
  s.eq('threshold exposed',st.items[0].gvdThreshold,200);
  const fb=await IO.gvdGetFabric({},f.env);
  s.ok('fabric totals recomputed from rolls',fb.ok&&fb.fabrics[0].gvdTotals.totalWeight===30&&fb.fabrics[0].gvdTotals.reservedWeight===5);
  s.eq('level uses the doc thresholds',fb.fabrics[0].gvdLevel.label,'Critical');
  s.ok('a doc with no rolls keeps its own totalWeight',fb.fabrics[1].gvdTotals.totalWeight===80&&fb.fabrics[1].gvdLevel.label==='OK');
  f.fromCache=true;
  s.ok('pos cache-only: ok:false, pos null',(await IO.gvdGetPos({},f.env)).ok===false&&(await IO.gvdGetPos({},f.env)).pos===null);
  s.ok('stock cache-only: ok:false',(await IO.gvdGetStockSnapshot({},f.env)).items===null);
  s.ok('fabric cache-only: ok:false',(await IO.gvdGetFabric({},f.env)).fabrics===null);

  s.section('gvdSave: stale refused, nothing written');
  f=mkFake({store_items:{S1:{code:'S1',balance:10,rev:3,name:'old'}}});
  let before=snapshot(f);
  let w=await IO.gvdSave({col:'store_items',id:'S1',patch:{balance:20},expect:{rev:2},history:{col:'store_history',row:{why:'x'}}},f.env);
  s.ok('stale rev refused with code, field and current',w.ok===false&&w.code==='stale'&&w.field==='rev'&&w.current.rev===3&&w.current.id==='S1');
  s.eq('the database is byte-identical (patch and history not written)',snapshot(f),before);
  s.eq('no commit happened',f.commits.length,0);
  w=await IO.gvdSave({col:'store_items',id:'S1',patch:{balance:20},expect:{fields:{balance:11}}},f.env);
  s.ok('a changed field is stale on that field',w.ok===false&&w.code==='stale'&&w.field==='balance');
  s.eq('still untouched',snapshot(f),before);
  w=await IO.gvdSave({col:'store_items',id:'GONE',patch:{balance:1},expect:{rev:1}},f.env);
  s.ok('a vanished doc is stale (_exists), not recreated',w.ok===false&&w.code==='stale'&&w.field==='_exists'&&w.current===null&&!f.data.store_items.GONE);

  s.section('gvdSave: patch + history together');
  f.log.length=0;
  w=await IO.gvdSave({col:'store_items',id:'S1',patch:{balance:20},expect:{rev:3},history:{col:'store_history',id:'H1',row:{why:'receive',by:'ann'}}},f.env);
  s.ok('ok with the new rev',w.ok===true&&w.rev===4);
  s.ok('patch merged, other fields kept, rev and updatedAt set',f.data.store_items.S1.balance===20&&f.data.store_items.S1.name==='old'&&f.data.store_items.S1.rev===4&&f.data.store_items.S1.updatedAt===5000);
  s.ok('history row written with doc link and the same rev',f.data.store_history.H1.why==='receive'&&f.data.store_history.H1.docCol==='store_items'&&f.data.store_history.H1.docId==='S1'&&f.data.store_history.H1.rev===4);
  s.ok('both in ONE commit',f.commits.length===1&&f.commits[0].join()==='store_items/S1,store_history/H1',JSON.stringify(f.commits));
  const li=f.log.filter(x=>/^tx\./.test(x));
  s.eq('all reads before any write',li.map(x=>x.split(' ')[0]).join(),'tx.get,tx.set,tx.set');
  w=await IO.gvdSave({col:'store_items',id:'S1',patch:{balance:30},history:{col:'store_history',row:{why:'auto id'}}},f.env);
  s.ok('no expect: last write wins, rev still steps; history gets an auto id',w.ok&&w.rev===5&&Object.keys(f.data.store_history).length===2);
  w=await IO.gvdSave({col:'store_items',id:'NEW',patch:{balance:1}},f.env);
  s.ok('create without expect: rev 1',w.ok&&w.rev===1&&f.data.store_items.NEW.rev===1);
  f.data.store_items.OLD={balance:2};
  w=await IO.gvdSave({col:'store_items',id:'OLD',patch:{balance:3},expect:{rev:0}},f.env);
  s.ok('a legacy doc with no rev is rev 0 and gets rev 1',w.ok&&w.rev===1);
  w=await IO.gvdSave({col:'store_items',id:'OLD',patch:{balance:4},expect:{updatedAt:5000,fields:{balance:3}}},f.env);
  s.ok('updatedAt + fields expect pass together',w.ok&&w.rev===2);

  s.section('gvdSave: blocked, offline, bad input');
  f=mkFake({c:{a:{rev:1,v:1}}});before=snapshot(f);
  f.failCommit=Object.assign(new Error('Missing or insufficient permissions'),{code:'permission-denied'});
  w=await IO.gvdSave({col:'c',id:'a',patch:{v:2},expect:{rev:1}},f.env);
  s.ok('permission-denied -> blocked',w.ok===false&&w.code==='blocked'&&/permissions/.test(w.err));
  f.failCommit=Object.assign(new Error('Failed to get document because the client is offline.'),{code:'unavailable'});
  w=await IO.gvdSave({col:'c',id:'a',patch:{v:2}},f.env);
  s.ok('unavailable -> offline',w.ok===false&&w.code==='offline');
  f.failCommit=null;f.failRead=Object.assign(new Error('x'),{code:'unavailable'});
  w=await IO.gvdSave({col:'c',id:'a',patch:{v:2}},f.env);
  s.ok('a failed read inside the transaction -> offline, nothing written',w.code==='offline'&&snapshot(f)===before);
  f.failRead=null;
  s.ok('no patch -> blocked',(await IO.gvdSave({col:'c',id:'a'},f.env)).code==='blocked');
  s.ok('array patch -> blocked',(await IO.gvdSave({col:'c',id:'a',patch:[1]},f.env)).code==='blocked');
  s.ok('patch with rev -> blocked',(await IO.gvdSave({col:'c',id:'a',patch:{rev:9}},f.env)).code==='blocked');
  s.ok('patch with updatedAt -> blocked',(await IO.gvdSave({col:'c',id:'a',patch:{updatedAt:9}},f.env)).code==='blocked');
  s.ok('no database -> offline',(await IO.gvdSave({col:'c',id:'a',patch:{v:1}},{db:null})).code==='offline');
  s.eq('nothing was ever written by the failures',snapshot(f),before);

  s.section('two writers on the same rev: the second is refused');
  f=mkFake({c:{a:{rev:1,v:1}}});
  const one=await IO.gvdSave({col:'c',id:'a',patch:{v:2},expect:{rev:1}},f.env);
  const two=await IO.gvdSave({col:'c',id:'a',patch:{v:3},expect:{rev:1}},f.env);
  s.ok('first wins, second is stale and sees the first one',one.ok&&two.ok===false&&two.code==='stale'&&two.current.v===2&&f.data.c.a.v===2);

  s.section('the file touches Firestore only through env');
  const src=require('fs').readFileSync(path.join(ROOT,'js/gvd-io.js'),'utf8').replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/.*$/gm,'');
  s.ok('no direct Firebase calls: every one goes through e.',!/(^|[^.\w])(getDocs?|setDoc|runTransaction|collection|query|where|orderBy|limit)\(/.test(src.replace(/typeof \w+!=='undefined'\?\w+:undefined/g,'')));
  s.ok('no DOM, localStorage, eval',!/\b(document|window|localStorage|eval)\b/.test(src));
  return s;
};
