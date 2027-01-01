/* Test helper (not a suite): tests/gp-fs.js plus dotted-path update() (what poCutTxPlan and the flow:2 make-live write: 'stages.cutting.done'), for
   the PO data-entry tests (tests/po-entry-writers.test.js). A copy, so the Gate Pass tests that use gp-fs.js are untouched.

   Original header: an in-memory Firestore with OPTIMISTIC transactions
   for the Gate Pass returns tests (tests/gatepass-returns.test.js).

   Why not tests/number-burn.test.js's stand-in: that one applies a transaction's
   writes all-or-nothing but never notices that a document it READ changed
   before the commit. A race between two returns on one pass is exactly that, so
   this one keeps a version per document, remembers which versions the callback
   read, and at commit RE-RUNS the callback if any of them moved (what the real
   SDK does on contention, up to five times). `st.beforeCommit(n)` is a hook that
   runs after the callback and before the check, so a test can commit "someone
   else's" write in that window.

   Also: getDoc, query/where (equality, 'in' and '>='), a metadata.fromCache flag, an
   offline switch, rejected paths. Proves LOGIC only, never real Firestore. */
'use strict';
const clone=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));

function makeFs(){
  const store=new Map(),ver=new Map();
  const st={tx:0,runs:0,commits:[],commitsFull:[],plain:[],offline:false,cacheOnly:false,rejectPaths:[],failCommit:null,beforeCommit:null,reads:[]};
  let auto=0;
  const ref=p=>({path:p,id:p.split('/').pop()});
  const bump=p=>ver.set(p,(ver.get(p)||0)+1);
  const put=(p,d)=>{store.set(p,clone(d));bump(p);};
  const apply=b=>{
    const p=b.ref.path;
    if(b.op==='delete'){store.delete(p);bump(p);return;}
    if(b.op==='update'){
      const cur=clone(store.get(p))||{};
      Object.keys(b.data).forEach(k=>{const ks=k.split('.');let o=cur;for(let i=0;i<ks.length-1;i++){if(typeof o[ks[i]]!=='object'||o[ks[i]]===null)o[ks[i]]={};o=o[ks[i]];}o[ks[ks.length-1]]=clone(b.data[k]);});
      store.set(p,cur);
    }
    else if(b.op==='set'&&b.merge)store.set(p,Object.assign({},store.get(p)||{},b.data));
    else store.set(p,b.data);
    bump(p);
  };
  const refuse=ws=>{const bad=ws.find(w=>st.rejectPaths.indexOf(w.ref.path)>-1);if(bad)throw new Error('Missing or insufficient permissions ('+bad.ref.path+')');};
  const api={
    db:{__db:1},
    collection:(_d,...p)=>({__coll:p.join("/")}),
    doc:(a,...segs)=>(a&&a.__coll)?ref(a.__coll+'/auto'+(++auto)):ref(segs.join('/')),
    where:(f,op,v)=>({__w:[f,op,v]}),
    orderBy:()=>({}),limit:()=>({}),
    query:(c,...cons)=>({__coll:c.__coll,wheres:cons.filter(x=>x&&x.__w).map(x=>x.__w)}),
    runTransaction:async(_d,fn)=>{
      st.tx++;
      let lastErr=null;
      for(let attempt=0;attempt<5;attempt++){
        st.runs++;
        if(st.offline)throw new Error('Failed to get document because the client is offline.');
        const buf=[],seen=new Map();let wrote=false;
        const tx={
          get:async r=>{
            if(wrote)throw new Error('Firestore transactions require all reads to be executed before all writes.');
            seen.set(r.path,ver.get(r.path)||0);
            return{exists:()=>store.has(r.path),data:()=>clone(store.get(r.path))};
          },
          set(r,d,o){wrote=true;buf.push({op:'set',ref:r,data:clone(d),merge:!!(o&&o.merge)});return tx;},
          update(r,d){wrote=true;buf.push({op:'update',ref:r,data:clone(d),needs:true});return tx;},
          delete(r){wrote=true;buf.push({op:'delete',ref:r});return tx;}
        };
        await fn(tx);
        if(st.beforeCommit){const h=st.beforeCommit;st.beforeCommit=null;h(attempt);}
        let moved=false;seen.forEach((v,p)=>{if((ver.get(p)||0)!==v)moved=true;});
        if(moved){lastErr=new Error('contention');continue;}   // the SDK re-runs the callback
        if(st.failCommit){const m=st.failCommit;st.failCommit=null;throw new Error(m);}
        refuse(buf);
        const missing=buf.find(w=>w.needs&&!store.has(w.ref.path));
        if(missing)throw new Error('No document to update: '+missing.ref.path);
        st.commits.push(buf.map(w=>w.op+':'+w.ref.path));
        st.commitsFull.push(buf.map(w=>({op:w.op,path:w.ref.path,data:clone(w.data),merge:!!w.merge})));   // the raw writes (dotted keys kept), for the emulator replay (tests/rules-emulator-poflow.js)
        buf.forEach(apply);
        return;
      }
      throw lastErr||new Error('transaction failed');
    },
    getDoc:async r=>{
      st.reads.push('getDoc '+r.path);
      if(st.offline&&!st.cacheOnly)throw new Error('offline');
      return{metadata:{fromCache:!!(st.cacheOnly||st.offline)},exists:()=>store.has(r.path),data:()=>clone(store.get(r.path)),id:r.id};
    },
    getDocs:async c=>{
      st.reads.push('getDocs '+c.__coll+(c.wheres&&c.wheres.length?' where':''));
      if(st.offline&&!st.cacheOnly)throw new Error('offline');
      let keys=[...store.keys()].filter(k=>k.startsWith(c.__coll+'/')&&k.split('/').length===c.__coll.split('/').length+1);
      (c.wheres||[]).forEach(([f,op,v])=>{keys=keys.filter(k=>{const x=f.split('.').reduce((o,n)=>(o||{})[n],store.get(k));return op==='in'?v.includes(x):op==='>='?x>=v:op==='>'?x>v:op==='=='&&x===v;});});
      return{metadata:{fromCache:!!(st.cacheOnly||st.offline)},docs:keys.map(k=>({id:k.split('/').pop(),data:()=>clone(store.get(k))}))};
    },
    setDoc:async(r,d)=>{refuse([{ref:r}]);st.plain.push('set '+r.path);put(r.path,d);},
    updateDoc:async(r,d)=>{refuse([{ref:r}]);st.plain.push('update '+r.path);if(!store.has(r.path))throw new Error('No document to update: '+r.path);store.set(r.path,Object.assign({},store.get(r.path),clone(d)));bump(r.path);},
    deleteDoc:async r=>{st.plain.push('delete '+r.path);store.delete(r.path);bump(r.path);}
  };
  const dump=()=>{const o={};[...store.keys()].sort().forEach(k=>{o[k]=clone(store.get(k));});return o;};
  return{store,st,api,dump,put,keys:p=>[...store.keys()].filter(k=>k.startsWith(p)),counters:()=>clone(store.get('counters/main'))};
}
module.exports={makeFs,clone};
