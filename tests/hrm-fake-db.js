/* An in-memory Firestore and Realtime Database for the HRM payroll tests (Dec 2026). NOT a test: tests/run.js only
   picks `*.test.js`. Everything here is fake — people, amounts, ids. Nothing talks to a real project.

   makeDb(seed, o)   Firestore. Documents are kept as `path -> {v, data}` (v counts the writes). It has the calls the
                     app uses through the window bridge: doc / collection / query(where ==) / getDoc / getDocs /
                     setDoc / updateDoc / deleteDoc / addDoc, a REAL writeBatch (all writes land at commit or none),
                     and an OPTIMISTIC runTransaction like the SDK's: every read carries the version it saw, a commit
                     whose reads moved is retried (the callback runs again), every read must come before every write,
                     all writes land or none.
                     o.allow(op, path) -> false refuses that write with the SDK's own message, so a refusal INSIDE a
                     batch or a transaction rolls the whole thing back (this is how the rules are simulated).
   hrmAllow(user)    the `allow` function for the real rules of the payroll collections, read from firestore.rules
                     (lines 482-540 at e00b0ed): payroll_runs owners only; payslips owners + mustafa; employees
                     owners + mustafa + arfat; loans owners + mustafa; advance_requests owners + mustafa + arfat.
                     Collections not listed are open (reads are never refused here).
   makeRtdb(days, o) the attendance tree: days = { 'YYYY-MM-DD': { '<k40 id>': { <pushKey>: {time,type,timestamp} } } };
                     gives rtdb / rtdbRef / rtdbGet. o.failDays = ['YYYY-MM-DD'] makes a read of that day reject.
   fixedDate(ms)     a Date class whose "now" is ms (new Date() and Date.now()) and which is a real Date otherwise. */
'use strict';
const clone=x=>x===undefined?x:JSON.parse(JSON.stringify(x));
const tick=()=>new Promise(r=>setImmediate(r));
const DENIED='Missing or insufficient permissions.';

function hrmAllow(user){
  const owners=['afnan','ammar'];
  const table={
    payroll_runs:()=>owners.includes(user()),
    payslips:()=>owners.includes(user())||user()==='mustafa',
    employees:()=>owners.includes(user())||['mustafa','arfat'].includes(user()),
    loans:()=>owners.includes(user())||user()==='mustafa',
    advance_requests:()=>owners.includes(user())||['mustafa','arfat'].includes(user())
  };
  return(op,path)=>{const col=String(path).split('/')[0];return table[col]?!!table[col]():true;};
}

function makeDb(seed,o){
  o=o||{};
  const docs=new Map();
  Object.keys(seed||{}).forEach(k=>docs.set(k,{v:1,data:clone(seed[k])}));
  const log={commits:0,attempts:0,writes:[],plain:[],batches:0,txCommits:0};
  const fail={commit:null,getDocs:null,fromCache:false};
  const allow=o.allow||(()=>true);
  let auto=0;
  const snap=p=>{const d=docs.get(p);return{id:p.split('/').pop(),exists:()=>!!d,data:()=>d?clone(d.data):undefined,metadata:{fromCache:false}};};
  const direct=col=>[...docs.keys()].filter(k=>k.indexOf(col+'/')===0&&k.slice(col.length+1).indexOf('/')===-1).sort();
  const check=w=>{if(!allow(w.op,w.path))throw new Error(DENIED);};
  const apply=w=>{
    const prev=docs.get(w.path);
    if(w.op==='set')docs.set(w.path,{v:(prev?prev.v:0)+1,data:clone(w.data)});
    else if(w.op==='update'){
      if(!prev)throw new Error('NOT_FOUND: No document to update: '+w.path);
      docs.set(w.path,{v:prev.v+1,data:Object.assign({},prev.data,clone(w.data))});
    }else if(w.op==='delete')docs.delete(w.path);
  };
  const applyAll=ws=>{ // all or none
    ws.forEach(check);
    ws.forEach(w=>{if(w.op==='update'&&!docs.has(w.path)&&!ws.some(x=>x!==w&&x.path===w.path&&x.op==='set'))throw new Error('NOT_FOUND: No document to update: '+w.path);});
    ws.forEach(apply);
  };
  const api={
    db:{},
    doc:(a,...s)=>a&&a.path!==undefined&&!s.length?{path:a.path+'/auto'+(++auto),id:'auto'+auto}:{path:s.join('/'),id:s[s.length-1]},
    collection:(db,...s)=>({path:s.join('/')}),
    query:(c,...cons)=>({path:c.path,wh:cons.filter(x=>x&&x.where).map(x=>x.where)}),
    orderBy:()=>({}),limit:()=>({}),where:(...a)=>({where:a}),
    getDoc:async r=>snap(r.path),
    getDocs:async q=>{
      const f=fail.getDocs&&fail.getDocs(q.path);if(f)throw f;
      let ks=direct(q.path);
      (q.wh||[]).forEach(w=>{ks=ks.filter(k=>{
        const v=docs.get(k).data[w[0]],op=w[1]||'==';
        // '==' (all the earlier suites) plus the range operators a day-range read needs (strings compare as text, which is how days sort)
        return op==='>='?v>=w[2]:op==='<='?v<=w[2]:op==='>'?v>w[2]:op==='<'?v<w[2]:v===w[2];
      });});
      const found=ks.map(snap);
      return{docs:found,empty:ks.length===0,forEach:fn=>found.forEach(fn),metadata:{fromCache:!!fail.fromCache}};
    },
    setDoc:async(r,d)=>{log.plain.push({op:'set',path:r.path});applyAll([{op:'set',path:r.path,data:d}]);},
    updateDoc:async(r,d)=>{log.plain.push({op:'update',path:r.path});applyAll([{op:'update',path:r.path,data:d}]);},
    deleteDoc:async r=>{log.plain.push({op:'delete',path:r.path});applyAll([{op:'delete',path:r.path}]);},
    addDoc:async(c,d)=>{const id='auto'+(++auto);log.plain.push({op:'add',path:c.path+'/'+id});applyAll([{op:'set',path:c.path+'/'+id,data:d}]);return{id};},
    writeBatch:()=>{
      const buf=[];
      const b={
        set(r,d){buf.push({op:'set',path:r.path,data:clone(d)});return b;},
        update(r,d){buf.push({op:'update',path:r.path,data:clone(d)});return b;},
        delete(r){buf.push({op:'delete',path:r.path});return b;},
        async commit(){
          await tick();
          if(fail.commit){const e=fail.commit(buf);if(e)throw e;}
          applyAll(buf);log.batches++;log.commits++;buf.forEach(w=>log.writes.push(Object.assign({commit:log.commits,via:'batch'},w)));
        }
      };
      return b;
    },
    runTransaction:async(db,fn)=>{
      for(let attempt=1;attempt<=6;attempt++){
        log.attempts++;
        const seen=new Map(),buf=[];
        const tx={
          get:async r=>{
            if(buf.length)throw new Error('Firestore transactions require all reads to be executed before all writes.');
            await tick();
            seen.set(r.path,docs.has(r.path)?docs.get(r.path).v:0);
            return snap(r.path);
          },
          set(r,d){buf.push({op:'set',path:r.path,data:clone(d)});return tx;},
          update(r,d){buf.push({op:'update',path:r.path,data:clone(d)});return tx;},
          delete(r){buf.push({op:'delete',path:r.path});return tx;}
        };
        const res=await fn(tx);
        await tick();
        let moved=false;seen.forEach((v,p)=>{const cur=docs.has(p)?docs.get(p).v:0;if(cur!==v)moved=true;});
        if(moved)continue;                                   // contention: the callback runs again
        if(fail.commit){const e=fail.commit(buf);if(e)throw e;}
        applyAll(buf);                                       // a refused write rolls back the whole transaction
        log.commits++;log.txCommits++;buf.forEach(w=>log.writes.push(Object.assign({commit:log.commits,via:'tx'},w)));
        return res;
      }
      throw new Error('too much contention on this transaction');
    }
  };
  return{docs,log,fail,api,
    get:p=>docs.has(p)?clone(docs.get(p).data):undefined,
    put:(p,d)=>{const prev=docs.get(p);docs.set(p,{v:(prev?prev.v:0)+1,data:clone(d)});},
    ids:col=>direct(col).map(k=>k.slice(col.length+1)),
    dump:()=>JSON.stringify([...docs.keys()].sort().map(k=>[k,docs.get(k).v,docs.get(k).data]))};
}

function makeRtdb(days,o){
  o=o||{};
  const reads=[];
  return{
    reads,
    rtdb:{},
    rtdbRef:(r,p)=>({path:p}),
    rtdbGet:async ref=>{
      const m=/^attendance\/(\d{4}-\d{2}-\d{2})$/.exec(ref.path);
      reads.push(ref.path);
      if(m&&(o.failDays||[]).includes(m[1]))throw new Error('rtdb: permission denied');
      const d=m?(days||{})[m[1]]:undefined;
      return{exists:()=>!!d,val:()=>clone(d)};
    }
  };
}

function fixedDate(ms){
  const Real=Date;
  class FixedDate extends Real{
    constructor(...a){if(a.length===0)super(ms);else super(...a);}
    static now(){return ms;}
  }
  return FixedDate;
}

module.exports={makeDb,makeRtdb,fixedDate,hrmAllow,clone,DENIED};
