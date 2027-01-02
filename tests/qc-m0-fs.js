/* tests/qc-m0-fs.js (test helper; from the QC simulation) - ONE shared in-memory Firestore for several simulated devices.
   - optimistic transactions: every tx.get records the document VERSION; at commit, if any read version moved, the callback is
     RE-RUN (what the real SDK does, up to 5 attempts). Writes are buffered and applied all-or-nothing.
   - every async call yields to the event loop first, so two devices started with Promise.all really interleave.
   - dotted-path update ('stages.qc.done'), sub-collections, where(==,in)/limit queries, per-device offline / cache-only /
     refused paths, onSnapshot (doc + query) for the PROPOSED design, a read counter per device (cost model).
   Proves LOGIC only. It is not Firestore: no rules, no real latency, no real contention back-off. */
'use strict';
const clone=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));
const tick=()=>new Promise(r=>setImmediate(r));
/* Real Firestore refuses an array inside an array ("Nested arrays are not supported"): the fake does too, so that class of bug is caught here (found by tests/e2e-qc, 1 Jan 2027). */
function noNested(v,where){if(Array.isArray(v)){v.forEach(x=>{if(Array.isArray(x))throw new Error('Nested arrays are not supported (found in document '+where+')');noNested(x,where);});}else if(v&&typeof v==='object'){Object.keys(v).forEach(k=>noNested(v[k],where));}return v;}
function makeStore(){
  const docs=new Map(),ver=new Map(),listeners=new Set();
  const S={docs,ver,commits:0,txRuns:0,log:[],hooks:{beforeCommit:null,lostAck:false,ackError:null,commitRule:null}};
  const bump=p=>ver.set(p,(ver.get(p)||0)+1);
  function setPath(obj,k,v){const parts=k.split('.');let o=obj;for(let i=0;i<parts.length-1;i++){if(!o[parts[i]]||typeof o[parts[i]]!=='object'||Array.isArray(o[parts[i]]))o[parts[i]]={};o=o[parts[i]];}o[parts[parts.length-1]]=v;}
  S.apply=function(w){
    if(w.op==='delete'){docs.delete(w.path);}
    else if(w.op==='set'){docs.set(w.path,clone(w.data));}
    else{const cur=clone(docs.get(w.path))||{};Object.keys(w.data).forEach(k=>setPath(cur,k,clone(w.data[k])));docs.set(w.path,cur);}
    bump(w.path);
  };
  S.notify=function(paths){listeners.forEach(l=>{try{l.check(paths);}catch(e){}});};
  S.put=function(p,d){S.apply({op:'set',path:p,data:d});S.notify([p]);};
  S.get=p=>clone(docs.get(p));
  S.colKeys=function(col){return[...docs.keys()].filter(k=>k.startsWith(col+'/')&&k.slice(col.length+1).indexOf('/')===-1).sort();};
  S.query=function(q){
    let keys=S.colKeys(q.path);
    (q.wheres||[]).forEach(([f,op,v])=>{keys=keys.filter(k=>{const x=(docs.get(k)||{})[f];return op==='=='?x===v:op==='in'?v.indexOf(x)>-1:op==='>='?x>=v:op==='>'?x>v:false;});});
    if(q.lim)keys=keys.slice(0,q.lim);
    return keys;
  };
  S.listeners=listeners;
  return S;
}
/* A device's view of the store: its own offline switch, refused paths and read counter. */
function deviceApi(S,name){
  const st={name,offline:false,cacheOnly:false,rejectPaths:[],reads:0,readLog:{},writes:0,snapReads:0};
  const count=(col,n)=>{st.reads+=n;st.readLog[col]=(st.readLog[col]||0)+n;};
  const ref=p=>({path:p,id:p.split('/').pop()});
  const snap=p=>({id:p.split('/').pop(),ref:ref(p),exists:()=>S.docs.has(p),data:()=>clone(S.docs.get(p)),metadata:{fromCache:!!st.cacheOnly}});
  const refuse=ws=>{const bad=ws.find(w=>st.rejectPaths.some(r=>w.path===r||w.path.startsWith(r+'/')));if(bad)throw Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'});};
  const off=()=>{if(st.offline)throw Object.assign(new Error('Failed to get document because the client is offline.'),{code:'unavailable'});};
  const api={
    db:{__db:1},
    doc:(a,...s)=>ref(s.join('/')),
    collection:(a,...s)=>({path:s.join('/'),isCol:true}),
    where:(f,op,v)=>({__w:[f,op,v]}),limit:n=>({__l:n}),orderBy:(f,d)=>({__o:[f,d]}),
    query:(c,...cons)=>({path:c.path,isCol:true,wheres:(c.wheres||[]).concat(cons.filter(x=>x&&x.__w).map(x=>x.__w)),lim:(cons.find(x=>x&&x.__l!==undefined)||{}).__l||c.lim,ord:(cons.find(x=>x&&x.__o)||{}).__o}),
    getDoc:async r=>{await tick();if(!st.cacheOnly)off();count(r.path.split('/')[0],1);return snap(r.path);},
    getDocs:async q=>{await tick();if(!st.cacheOnly)off();const keys=S.query(q);count(q.path,Math.max(1,keys.length));return{docs:keys.map(snap),size:keys.length,empty:!keys.length,metadata:{fromCache:!!st.cacheOnly}};},
    setDoc:async(r,d,o)=>{noNested(d,r.path);await tick();refuse([r]);if(st.offline){st.queued=(st.queued||[]).concat([{op:o&&o.merge?'update':'set',path:r.path,data:clone(d)}]);st.parked=(st.parked||0)+1;return new Promise(()=>{});}
      S.apply({op:o&&o.merge?'update':'set',path:r.path,data:d});st.writes++;S.commits++;S.notify([r.path]);},
    updateDoc:async(r,d)=>{noNested(d,r.path);await tick();refuse([r]);if(st.offline){st.queued=(st.queued||[]).concat([{op:'update',path:r.path,data:clone(d)}]);st.parked=(st.parked||0)+1;return new Promise(()=>{});}
      if(!S.docs.has(r.path))throw new Error('No document to update: '+r.path);S.apply({op:'update',path:r.path,data:d});st.writes++;S.commits++;S.notify([r.path]);},
    deleteDoc:async r=>{await tick();refuse([r]);S.apply({op:'delete',path:r.path});S.notify([r.path]);},
    runTransaction:async(db,fn)=>{
      let lastErr=null;
      for(let attempt=0;attempt<5;attempt++){
        S.txRuns++;
        await tick();off();
        const buf=[],seen=new Map();let wrote=false;
        const tx={
          get:async r=>{if(wrote)throw new Error('Firestore transactions require all reads to be executed before all writes.');await tick();off();seen.set(r.path,S.ver.get(r.path)||0);count(r.path.split('/')[0],1);return snap(r.path);},
          set(r,d,o){noNested(d,r.path);wrote=true;buf.push({op:o&&o.merge?'update':'set',path:r.path,data:clone(d)});return tx;},
          update(r,d){noNested(d,r.path);wrote=true;buf.push({op:'update',path:r.path,data:clone(d),needs:true});return tx;},
          delete(r){wrote=true;buf.push({op:'delete',path:r.path});return tx;}
        };
        const res=await fn(tx);
        if(S.hooks.beforeCommit){const h=S.hooks.beforeCommit;S.hooks.beforeCommit=null;await h(attempt);}
        await tick();
        let moved=false;seen.forEach((v,p)=>{if((S.ver.get(p)||0)!==v)moved=true;});
        /* a rule that compares the write with the document AS IT IS NOW (get()): the real rules do (po_qc_entries: getAfter(pos).qcEntryCount == get(pos).qcEntryCount + 1). The emulator judges the rules BEFORE the
           contention check, so a commit computed from a stale read is answered permission-denied, not aborted (proved in tests/rules-emulator-qc-v1-stress.js). S.hooks.commitRule(buf,S) -> true = refuse. */
        if(S.hooks.commitRule&&S.hooks.commitRule(buf,S))throw Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'});
        if(moved){lastErr=Object.assign(new Error('transaction contention: too many attempts'),{code:'aborted'});continue;}
        refuse(buf);
        const missing=buf.find(w=>w.needs&&!S.docs.has(w.path)&&!buf.some(b=>b.op==='set'&&b.path===w.path));
        if(missing)throw new Error('No document to update: '+missing.path);
        buf.forEach(S.apply);st.writes+=buf.length;S.commits++;S.log.push({by:name,paths:buf.map(b=>b.path)});
        S.notify(buf.map(b=>b.path));
        /* a dropped connection AFTER the commit reached the server (review 2, finding 1): lostAck = the answer is lost and the SDK runs the callback again on fresh reads;
           ackError = the call ends with an error although the write is saved (the person sees an error and presses Save again). One shot each. */
        if(S.hooks.lostAck){S.hooks.lostAck=false;lastErr=Object.assign(new Error('connection lost'),{code:'unavailable'});continue;}
        if(S.hooks.ackError){const e=S.hooks.ackError;S.hooks.ackError=null;throw e;}
        return res;
      }
      throw lastErr;
    },
    /* live listeners (proposed design only; the current QC code uses none) */
    onSnapshot:(target,cb)=>{
      const isDoc=!target.isCol;let last=null;
      const fire=()=>{
        if(st.offline)return;                       // offline: nothing arrives; a catch-up fire happens on reconnect (st.goOnline)
        if(isDoc){const v=S.ver.get(target.path)||0;if(v===last)return;last=v;count(target.path.split('/')[0],1);st.snapReads++;cb(snap(target.path));}
        else{const keys=S.query(target);const sig=keys.map(k=>k+'@'+(S.ver.get(k)||0)).join('|');if(sig===last)return;
          const prev=last===null?new Map():new Map(String(last).split('|').filter(Boolean).map(s=>{const i=s.lastIndexOf('@');return[s.slice(0,i),s.slice(i+1)];}));
          let changed=0;keys.forEach(k=>{if(prev.get(k)!==String(S.ver.get(k)||0))changed++;});
          last=sig;count(target.path,Math.max(1,changed));st.snapReads+=Math.max(1,changed);cb({docs:keys.map(snap),size:keys.length,metadata:{fromCache:false}});}
      };
      const l={check:()=>setImmediate(fire),fire};S.listeners.add(l);(st.listeners=st.listeners||[]).push(l);setImmediate(fire);
      return()=>{S.listeners.delete(l);};
    }
  };
  st.goOnline=function(){st.offline=false;(st.queued||[]).forEach(w=>{if(w.op==='update'&&!S.docs.has(w.path))return;S.apply(w);S.commits++;S.notify([w.path]);});st.queued=[];(st.listeners||[]).forEach(l=>l.fire());};
  return{api,st};
}
module.exports={makeStore,deviceApi,clone,tick};
