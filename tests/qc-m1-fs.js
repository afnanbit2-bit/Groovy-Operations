/* tests/qc-m1-fs.js (test helper, not a suite; the runner skips it): what QC M1 (live sync) needs on top of tests/qc-m0-fs.js.
     · installLive(S, st, ctx): a fake `onSnapshot(query, [options], next, [error])` over the SHARED store, the way the Firestore SDK calls it:
       the first snapshot arrives asynchronously with every matching document as `added`; each later change arrives as `docChanges()`
       (added / modified / removed, where "removed" also means "no longer matches the query"); a device that is offline gets its
       cached copy with metadata.fromCache === true and nothing new until it is back; metadata-only events carry no docChanges.
       Counters: how many listeners were attached / detached / are active, and how many documents were DELIVERED (the read cost).
     · fakeTimers(ctx): setTimeout / setInterval / clear* in the page's context under the test's control (advance(ms)).
     · richDom(dom): the few DOM methods the page's form-safety check uses that tests/ph-dom.js does not have.
   Proves LOGIC only: it is not Firestore (no latency, no real back-off, no billing). */
'use strict';
const {clone}=require('./qc-m0-fs');

function installLive(S,st,ctx){
  const L={attached:0,detached:0,active:new Set(),delivered:{},deliveredTotal:0,events:0};
  const recs=[];
  ctx.onSnapshot=function(target,a,b,c){
    const next=typeof a==='function'?a:b,err=typeof a==='function'?b:c;
    const rec={target,next,err,prev:new Map(),dead:false,lastCache:null,first:true};
    const snapDoc=k=>({id:k.split('/').pop(),data:()=>clone(S.docs.get(k)),exists:()=>true});
    rec.fire=function(){
      if(rec.dead)return;
      const fromCache=!!st.offline||!!st.cacheOnly;
      const keys=S.query(target);
      const cur=new Map(keys.map(k=>[k,S.ver.get(k)||0]));
      const changes=[];
      if(!fromCache||rec.first){
        keys.forEach(k=>{
          if(!rec.prev.has(k))changes.push({type:'added',doc:snapDoc(k)});
          else if(rec.prev.get(k)!==cur.get(k))changes.push({type:'modified',doc:snapDoc(k)});
        });
        rec.prev.forEach((v,k)=>{if(!cur.has(k))changes.push({type:'removed',doc:{id:k.split('/').pop(),data:()=>({})}});});
        rec.prev=cur;
      }
      const metaChanged=fromCache!==rec.lastCache;
      if(!rec.first&&!changes.length&&!metaChanged)return;
      rec.first=false;rec.lastCache=fromCache;
      L.events++;
      L.delivered[target.path]=(L.delivered[target.path]||0)+changes.length;L.deliveredTotal+=changes.length;
      next({docs:keys.map(snapDoc),size:keys.length,docChanges:()=>changes.slice(),metadata:{fromCache,hasPendingWrites:false}});
    };
    const l={check:()=>setImmediate(rec.fire),fire:rec.fire};
    S.listeners.add(l);L.attached++;L.active.add(rec);recs.push(rec);
    setImmediate(rec.fire);
    return function unsub(){if(rec.dead)return;rec.dead=true;S.listeners.delete(l);L.detached++;L.active.delete(rec);};
  };
  L.fireAll=()=>{recs.filter(r=>!r.dead).forEach(r=>r.fire());};
  L.fail=function(code){recs.filter(r=>!r.dead).forEach(r=>{r.dead=true;S.listeners.forEach(l=>{if(l.fire===r.fire)S.listeners.delete(l);});L.active.delete(r);if(r.err)r.err({code:code||'unavailable',message:'listener failed: '+(code||'unavailable')});});};
  L.activePaths=()=>[...L.active].map(r=>r.target.path).sort();
  return L;
}
const settle=async n=>{for(let i=0;i<(n||6);i++)await new Promise(r=>setImmediate(r));};

function fakeTimers(ctx){
  let now=0,seq=0;const q=[];
  const T={pending:()=>q.filter(x=>!x.dead).length,intervals:()=>q.filter(x=>!x.dead&&x.every).length,now:()=>now};
  ctx.setTimeout=(fn,ms)=>{const t={id:++seq,fn,at:now+(ms||0),every:0,dead:false};q.push(t);return t.id;};
  ctx.setInterval=(fn,ms)=>{const t={id:++seq,fn,at:now+(ms||0),every:ms||1,dead:false};q.push(t);return t.id;};
  const clear=id=>{const t=q.find(x=>x.id===id);if(t)t.dead=true;};
  ctx.clearTimeout=clear;ctx.clearInterval=clear;
  T.advance=function(ms){
    const end=now+ms;
    for(;;){
      const due=q.filter(x=>!x.dead&&x.at<=end).sort((a,b)=>a.at-b.at||a.id-b.id)[0];
      if(!due)break;
      now=Math.max(now,due.at);
      if(due.every)due.at=now+due.every;else due.dead=true;
      try{due.fn();}catch(e){}
    }
    now=end;
  };
  return T;
}

/* the DOM methods qc-dept.js's form-safety check uses (tests/ph-dom.js has no querySelectorAll / contains / defaultValue) */
function richDom(dom,doc){
  const mk=doc.createElement;
  doc.createElement=function(tag){
    const n=mk(tag);
    n.contains=function(x){for(let p=x;p;p=p.parentNode)if(p===n)return true;return false;};
    n.querySelectorAll=function(sel){
      const tags=String(sel).split(',').map(s=>s.trim().toUpperCase());
      const out=[];(function w(c){c.children.forEach(k=>{if(k.nodeType===1){if(tags.indexOf(k.tagName)>-1)out.push(k);w(k);}});})(n);return out;
    };
    if(/^(input|textarea)$/i.test(tag)){n.defaultValue='';n.value='';n.type='text';}
    if(/^select$/i.test(tag)){n.selectedIndex=0;n.value='';}
    return n;
  };
  const b=dom.body;
  b.contains=function(x){for(let p=x;p;p=p.parentNode)if(p===b)return true;return false;};
  b.querySelectorAll=function(sel){const tags=String(sel).split(',').map(s=>s.trim().toUpperCase());const out=[];(function w(c){c.children.forEach(k=>{if(k.nodeType===1){if(tags.indexOf(k.tagName)>-1)out.push(k);w(k);}});})(b);return out;};
  const m=dom.main;
  [m].forEach(n=>{n.contains=b.contains;n.querySelectorAll=b.querySelectorAll;});
}
module.exports={installLive,fakeTimers,richDom,settle};
