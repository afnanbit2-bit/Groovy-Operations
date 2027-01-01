/* ─────────────────────────────────────────────────────────────────────────
   A stand-in for firebase-admin, for the Master Accounts function suites
   (ma-server, ma-attach, ma-share, ma-backup) and the PostEx enrichment
   suite (postex-core). Not a *.test.js — a helper.

   CI installs nothing, so the real SDK is never loaded: `firebase-admin` is
   replaced through Module._load (the marketing-codes / passkey pattern) with
   an in-memory Firestore that behaves like the real one where it matters to
   these functions:
   - a write carrying `undefined` anywhere is REFUSED (the real SDK's default
     — a function that would crash in production crashes here too);
   - create() — on a ref, a batch or a transaction — refuses a document that
     already exists;
   - FieldValue.increment() adds; transactions apply their writes only after
     the body resolves, and re-run the body when a document they read was
     written meanwhile (optimistic, like the real one); every batch and
     transaction is recorded in order;
   - verifyIdToken records whether checkRevoked was asked for;
   - a query's select(...) is a real projection: its documents carry only
     the selected top-level fields, so code that reads a field its scan did
     not select sees it missing here exactly as it would in production; a
     query result has forEach, like the real QuerySnapshot; every query run
     is recorded in `state.queries` ({collection, filters, fields});
   - set(data, {merge:true}) — on a ref, a batch or a transaction — writes
     the fields given (a map merged into a map) and leaves every other field
     alone; without it, set replaces the document as before. Every ref.set
     is recorded in `state.sets` ({path, data, merge}).
   - a query's where() takes ==, in and array-contains, on a top-level field or
     a dotted path ("refs.cprNos"); a query may be read INSIDE a transaction
     (tx.get(query), the Admin SDK's own shape): the transaction remembers
     which documents it returned and re-runs its body when that set — or one
     of them — changed before the commit, a phantom included;
   - opt-in `state.strictTx`: a transaction that reads after it has written
     fails the way Firestore's does ("all reads … before all writes");
   - test hooks, all optional and all left to the test to switch off again:
     `state.txBefore({n})` runs before a transaction's body starts,
     `state.txAfterBody({n,attempt,writes,paths})` after the body resolved and before
     the commit is validated (a write made there is a write that landed
     between the body's reads and its commit), `state.batchBefore({n})` before
     a batch is committed; `state.poke(path,doc|null)` replaces (or removes) a
     document and `state.patch(path,fields)` merges fields into one, both the
     way a concurrent writer would — bumping the version a transaction checks.
   `state.failRead` / `state.failWrite` make the next reads or commits throw;
   `state.reads` counts every read (a get, a query, a transaction's get);
   `state.initError` makes the Admin SDK fail to START (no app yet, and
   credential.cert throws that message — firebase-admin's own shape when a
   service account's key will not parse).
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const path=require('path');
const Module=require('module');
const ROOT=path.join(__dirname,'..');

const clone=v=>v===undefined?undefined:JSON.parse(JSON.stringify(v));
function undefinedAt(v,p){
  if(v===undefined)return p||'(root)';
  if(v&&typeof v==='object'&&!v.__op){
    for(const k of Object.keys(v)){const r=undefinedAt(v[k],(p?p+'.':'')+k);if(r)return r;}
  }
  return null;
}
function guard(data,where){
  const u=undefinedAt(data,'');
  if(u)throw new Error('Cannot use "undefined" as a Firestore value (found in field "'+u+'") — '+where);
}

function makeAdmin(state){
  state.docs=state.docs||{};
  state.batches=state.batches||[];
  state.txs=state.txs||[];
  state.verify=state.verify||[];
  state.tokens=state.tokens||{};
  const INC=n=>({__op:'inc',n});
  const apply=(target,data)=>{
    for(const [k,v] of Object.entries(data)){
      if(v&&v.__op==='inc')target[k]=(Number(target[k])||0)+v.n;
      else target[k]=clone(v);
    }
  };
  // set(..., {merge:true}): the fields given are written (a map merged into a
  // map, as the real SDK does), every other field is left alone.
  const mergeInto=(target,data)=>{
    for(const [k,v] of Object.entries(data)){
      if(v&&v.__op==='inc')target[k]=(Number(target[k])||0)+v.n;
      else if(v&&typeof v==='object'&&!Array.isArray(v)&&target[k]&&typeof target[k]==='object'&&!Array.isArray(target[k]))mergeInto(target[k],v);
      else target[k]=clone(v);
    }
  };
  const key=(c,id)=>c+'/'+id;
  // A query's select() keeps only those top-level fields; without one the
  // whole document comes back.
  const pick=(d,fields)=>{
    if(d===undefined||!fields)return clone(d);
    const o={};fields.forEach(f=>{if(Object.prototype.hasOwnProperty.call(d,f))o[f]=clone(d[f]);});return o;
  };
  const snap=(c,id,fields)=>{const d=state.docs[key(c,id)];return{id,exists:d!==undefined,ref:ref(c,id),data:()=>pick(d,fields)};};
  const readFail=()=>{state.reads=(state.reads||0)+1;if(state.failRead){const e=state.failRead;if(!state.failReadSticky)state.failRead=null;throw typeof e==='string'?new Error(e):e;}};
  const writeFail=()=>{if(state.failWrite){const e=state.failWrite;if(!state.failWriteSticky)state.failWrite=null;throw typeof e==='string'?new Error(e):e;}};
  state.ver=state.ver||{};
  const bump=k=>{state.ver[k]=(state.ver[k]||0)+1;};
  const ops={
    set:(c,id,d,o)=>{
      guard(d,'set '+key(c,id));
      if(o&&o.merge){const t=state.docs[key(c,id)]!==undefined?clone(state.docs[key(c,id)]):{};mergeInto(t,d);state.docs[key(c,id)]=t;}
      else state.docs[key(c,id)]=clone(d);
      bump(key(c,id));
    },
    create:(c,id,d)=>{guard(d,'create '+key(c,id));if(state.docs[key(c,id)]!==undefined)throw Object.assign(new Error('ALREADY_EXISTS: '+key(c,id)),{code:6});state.docs[key(c,id)]=clone(d);bump(key(c,id));},
    update:(c,id,d)=>{guard(d,'update '+key(c,id));const t=state.docs[key(c,id)];if(t===undefined)throw Object.assign(new Error('NOT_FOUND: '+key(c,id)),{code:5});apply(t,d);bump(key(c,id));}
  };
  function ref(c,id){
    return{
      id,path:key(c,id),
      async get(){readFail();return snap(c,id);},
      async set(d,o){writeFail();state.sets=(state.sets||[]);state.sets.push({path:key(c,id),data:clone(d),merge:!!(o&&o.merge)});ops.set(c,id,d,o);},
      async create(d){writeFail();ops.create(c,id,d);},
      async delete(){writeFail();if(state.docs[key(c,id)]!==undefined){delete state.docs[key(c,id)];bump(key(c,id));}},
      async update(d){writeFail();state.updates=(state.updates||[]);state.updates.push({path:key(c,id),data:clone(d)});ops.update(c,id,d);}
    };
  }
  const getPath=(d,f)=>String(f).split('.').reduce((o,k)=>o!==null&&typeof o==='object'?o[k]:undefined,d);
  const matches=(d,f,op,v)=>{
    const x=getPath(d,f);
    if(op==='==')return x===v;
    if(op==='in')return Array.isArray(v)&&v.indexOf(x)>=0;
    if(op==='array-contains')return Array.isArray(x)&&x.indexOf(v)>=0;
    throw new Error('the fake supports ==, in and array-contains, not '+op);
  };
  // One run of a query, with no recording — the caller records what it wants.
  const runQ=(c,filters,fields)=>{
    const ids=Object.keys(state.docs).filter(k=>k.indexOf(c+'/')===0&&k.slice(c.length+1).indexOf('/')<0)
      .map(k=>k.slice(c.length+1))
      .filter(id=>filters.every(([f,op,v])=>matches(state.docs[key(c,id)],f,op,v)));
    const docs=ids.map(id=>snap(c,id,fields));
    return{docs,size:ids.length,empty:!ids.length,forEach:cb=>docs.forEach(cb)};
  };
  const recordQ=(c,filters,fields,tx)=>{
    state.queries=(state.queries||[]);
    const e={collection:c,filters:clone(filters),fields:fields?fields.slice():null};
    if(tx)e.tx=true;
    state.queries.push(e);
  };
  // What a transaction saw of a query: every returned document and its version.
  const sigOfQ=(c,filters)=>runQ(c,filters,null).docs.map(d=>d.id+'@'+(state.ver[key(c,d.id)]||0)).join('|');
  const db={
    collection(c){
      const q=(filters,fields)=>({
        _q:{c,filters,fields},
        where(f,op,v){return q(filters.concat([[f,op,v]]),fields);},
        select(...fs){return q(filters,fs);},
        async get(){
          readFail();
          recordQ(c,filters,fields,false);
          return runQ(c,filters,fields);
        }
      });
      // The real client refuses a document path with the wrong number of segments (a slash in an id makes a
      // sub-path): calling doc('a/b') on a collection throws before anything is sent.
      return Object.assign(q([]),{doc:id=>{
        if(typeof id!=='string'||!id||id.indexOf('/')>=0)throw new Error('Value for argument "documentPath" must point to a document, but was "'+id+'". Your path does not contain an even number of components.');
        return ref(c,id);}});
    },
    batch(){
      const w=[];
      const b={
        set(r,d,o){w.push(['set',r,clone(d),d,o]);return b;},
        create(r,d){w.push(['create',r,clone(d),d]);return b;},
        update(r,d){w.push(['update',r,d,d]);return b;},
        async commit(){
          state.batchCount=(state.batchCount||0)+1;
          if(typeof state.batchBefore==='function')state.batchBefore({n:state.batchCount});
          writeFail();
          w.forEach(([op,,,raw])=>guard(raw,'batch '+op));
          // all-or-nothing, like the real commit
          const before=clone(state.docs);
          try{for(const [op,r,d,,o] of w){const [c,id]=r.path.split('/');ops[op](c,id,d,o);}}
          catch(e){state.docs=before;throw e;}
          state.batches.push(w.map(([op,r,d])=>({op,path:r.path,data:op==='update'?d:clone(d)})));
        }
      };
      return b;
    },
    // Optimistic, like the real one: a document read in the transaction and
    // written by someone else before it commits makes the body run again.
    async runTransaction(fn){
      state.txCount=(state.txCount||0)+1;
      const n=state.txCount;
      if(typeof state.txBefore==='function')state.txBefore({n});
      for(let attempt=0;attempt<5;attempt++){
        const w=[];const seen={};const qseen=[];
        const tx={
          get:async r=>{
            if(state.strictTx&&w.length)throw new Error('Firestore transactions require all reads to be executed before all writes.');
            readFail();
            if(r&&r._q){                                   // a query, read inside the transaction
              const {c,filters,fields}=r._q;
              recordQ(c,filters,fields,true);
              qseen.push({c,filters,sig:sigOfQ(c,filters)});
              return runQ(c,filters,fields);
            }
            if(seen[r.path]===undefined)seen[r.path]=state.ver[r.path]||0;
            const [c,id]=r.path.split('/');return snap(c,id);
          },
          set:(r,d,o)=>{w.push(['set',r,d,o]);return tx;},
          create:(r,d)=>{w.push(['create',r,d]);return tx;},
          update:(r,d)=>{w.push(['update',r,d]);return tx;}
        };
        const out=await fn(tx);
        if(typeof state.txAfterBody==='function')state.txAfterBody({n,attempt,writes:w.length,paths:w.map(x=>x[1].path)});
        if(Object.keys(seen).some(k=>(state.ver[k]||0)!==seen[k])||qseen.some(x=>sigOfQ(x.c,x.filters)!==x.sig)){state.txRetries=(state.txRetries||0)+1;continue;}
        writeFail();
        const before=clone(state.docs);
        try{for(const [op,r,d,o] of w){const [c,id]=r.path.split('/');ops[op](c,id,d,o);}}
        catch(e){state.docs=before;throw e;}
        state.txs.push(w.map(([op,r,d])=>({op,path:r.path,data:op==='update'?d:clone(d)})));
        return out;
      }
      throw new Error('ABORTED: too much contention');
    }
  };
  // A concurrent writer, for the tests: replace (or, given null, remove) a
  // document, or merge fields into it — either way the version moves.
  state.poke=(p,d)=>{
    const [c,id]=p.split('/');
    if(d===null||d===undefined){delete state.docs[p];bump(p);}
    else ops.set(c,id,d);
  };
  state.patch=(p,d)=>{const [c,id]=p.split('/');ops.set(c,id,d,{merge:true});};
  const firestore=Object.assign(()=>db,{FieldValue:{increment:INC}});
  return{
    apps:state.initError?[]:[1],initializeApp(){state.inits=(state.inits||0)+1;},
    credential:{cert:()=>{if(state.initError)throw new Error(state.initError);return {};}},
    app:()=>({options:{credential:{getAccessToken:async()=>{
      state.tokenCalls=(state.tokenCalls||0)+1;
      if(state.tokenError)throw new Error(state.tokenError);
      return{access_token:state.accessToken||'ya29.test-token-not-real',expires_in:3600};
    }}}}),
    firestore,
    auth:()=>({verifyIdToken:async(t,checkRevoked)=>{
      state.verify.push({t,checkRevoked});
      if(!state.tokens[t])throw Object.assign(new Error('Decoding Firebase ID token failed.'),{code:'auth/argument-error'});
      return state.tokens[t];
    }})
  };
}

// Load one function (and the lib and the core it bundles) fresh, with
// firebase-admin replaced. Every call gets its own state.
function loadFn(rel,state){
  const admin=makeAdmin(state);
  const orig=Module._load;
  Module._load=function(req,...rest){if(req==='firebase-admin')return admin;return orig.call(this,req,...rest);};
  const files=[rel,'netlify/lib/ma-server.js'].map(f=>path.join(ROOT,f));
  files.forEach(f=>{delete require.cache[f];});
  try{return require(path.join(ROOT,rel));}finally{Module._load=orig;}
}

const TOKENS={
  t_afnan:{uid:'u-afnan',email:'afnan@groovy.op'},
  t_ammar:{uid:'u-ammar',email:'ammar@groovy.op'},
  // The owners' addresses in another case. firestore.rules compare the
  // token's email EXACTLY (isMasterAccounts: `userEmail() in [...]`), and so
  // does the server since M1.6c — both are refused.
  t_ammar_mixed:{uid:'u-ammar-x',email:'Ammar@groovy.op'},
  t_afnan_caps:{uid:'u-afnan-x',email:'AFNAN@groovy.op'},
  t_mustafa:{uid:'u-must',email:'mustafa@groovy.op'},
  t_raees:{uid:'u-raees',email:'raees@groovy.op'},
  t_noemail:{uid:'u-phone'}
};
// A service account that parses — never a real key.
const FAKE_SA=JSON.stringify({type:'service_account',project_id:'groovy-gatepass',client_email:'backup@groovy-gatepass.iam.gserviceaccount.com',private_key:'not-a-real-key'});

function withEnv(env,fn){
  const saved={};
  Object.keys(env).forEach(k=>{saved[k]=process.env[k];if(env[k]===undefined)delete process.env[k];else process.env[k]=env[k];});
  const restore=()=>Object.keys(saved).forEach(k=>{if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k];});
  let out;
  try{out=fn();}catch(e){restore();throw e;}
  if(out&&typeof out.then==='function')return out.then(v=>{restore();return v;},e=>{restore();throw e;});
  restore();return out;
}

module.exports={makeAdmin,loadFn,TOKENS,FAKE_SA,withEnv,clone,ROOT};
