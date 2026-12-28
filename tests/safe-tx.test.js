/* gvSafeTx (js/shared.js): a transaction whose answer is lost on a weak connection is looked up before it is run again. */
'use strict';
const {loadApp,suite}=require('./harness');
module.exports=async function(){
  const s=suite('safe-tx'),a=loadApp({files:['js/shared.js'],session:{u:'raees',name:'Raees',role:'store'}});
  const E=code=>Object.assign(new Error(code),{name:'FirebaseError',code});
  // a small server: `lose` drops the answer of the next saves, after ('done') or before ('not') they are applied
  const world=o=>{
    const W=Object.assign({db:{'i/A':{balance:100,sizes:{S:4}}},lose:[],runs:0,reads:0,deny:()=>false,offline:false},o);
    const snap=p=>({exists:()=>p in W.db,data:()=>W.db[p]&&JSON.parse(JSON.stringify(W.db[p])),metadata:{fromCache:W.offline}});
    W.run=async(d,fn,opts)=>{
      if(!opts||opts.maxAttempts!==1)throw new Error('the SDK must not retry by itself');
      const w=[],tx={get:async r=>snap(r),set:(r,x)=>{w.push(()=>{W.db[r]=x;});},update:(r,x)=>{w.push(()=>{const t=W.db[r]=Object.assign({},W.db[r]);Object.keys(x).forEach(k=>{const p=k.split('.');if(p.length>1)t[p[0]]=Object.assign({},t[p[0]],{[p[1]]:x[k]});else t[k]=x[k];});});},delete:r=>{w.push(()=>{delete W.db[r];});}};
      W.runs++;const out=await fn(tx),l=W.lose.shift();
      if(l&&l[0]==='not')throw E(l[1]);
      w.forEach(f=>f());
      if(l)throw E(l[1]);
      return out;
    };
    W.tx=a.run('gvSafeTx')(W.run,async r=>{W.reads++;if(W.deny(r))throw E('permission-denied');return snap(r);},async()=>{});
    return W;
  };
  let id=0;
  const issue=W=>W.tx({},async tx=>{const d=(await tx.get('i/A')).data();tx.update('i/A',{balance:d.balance-5});tx.set('m/'+(++id),{qty:5,at:id});return d.balance-5;});
  const moves=W=>Object.keys(W.db).filter(k=>/^m\//.test(k)).length;

  s.section('a lost answer');
  let W=world({lose:[['done','unavailable']]});
  s.eq('saved, answer lost: not saved twice, and the caller gets its result',JSON.stringify([await issue(W),W.db['i/A'].balance,moves(W),W.runs]),'[95,95,1,1]');
  W=world({lose:[['not','unavailable']]});await issue(W);
  s.eq('not saved: run again, once',JSON.stringify([W.db['i/A'].balance,moves(W),W.runs]),'[95,1,2]');
  W=world({lose:[['done','deadline-exceeded']],deny:r=>/^m/.test(r)});await issue(W);
  s.eq('a new record this person may not read: judged by the item',JSON.stringify([W.db['i/A'].balance,moves(W)]),'[95,1]');
  W=world({lose:[['done','unavailable']]});W.db.x=1;let err=null;W.offline=true;try{await issue(W);}catch(e){err=e;}
  s.ok('cannot be looked up: it says so and does not save again',!!err&&/not known if it was saved/.test(err.message)&&W.runs===1&&W.db['i/A'].balance===95);
  W=world({lose:[['done','unavailable']]});await W.tx({},async tx=>{await tx.get('i/A');tx.update('i/A',{'sizes.S':3});});
  s.eq('a field inside a field is found again',JSON.stringify([W.db['i/A'].sizes.S,W.runs]),'[3,1]');
  W=world({lose:[['done','unavailable']]});await W.tx({},async tx=>{tx.delete('i/A');});
  s.eq('a removal too',JSON.stringify(['i/A' in W.db,W.runs]),'[false,1]');

  s.section('everything else is as before');
  W=world({lose:[['not','aborted'],['not','failed-precondition']]});await issue(W);
  s.eq('two people at once: tried again without a look-up',JSON.stringify([W.db['i/A'].balance,moves(W),W.runs,W.reads]),'[95,1,3,0]');
  W=world({lose:Array(9).fill(['not','aborted'])});err=null;try{await issue(W);}catch(e){err=e;}
  s.eq('five tries, then the error',JSON.stringify([W.runs,err&&err.code]),'[5,"aborted"]');
  W=world({lose:Array(9).fill(['not','permission-denied'])});err=null;try{await issue(W);}catch(e){err=e;}
  s.eq('a refusal is looked at once more, then told',JSON.stringify([W.runs,err&&err.code]),'[2,"permission-denied"]');
  W=world();const pay=W.tx({},async tx=>{const d=(await tx.get('i/A')).data();if(d.paid)throw new Error('Already paid.');tx.update('i/A',{paid:true});if(W.runs===1){W.db['i/A'].paid=true;W.lose=[['not','permission-denied']];}});
  err=null;try{await pay;}catch(e){err=e;}s.eq('somebody was a moment earlier: the app says so',err&&err.message,'Already paid.');
  W=world();err=null;try{await W.tx({},async()=>{throw new Error('Only 4 left');});}catch(e){err=e;}
  s.eq("the app's own words reach the screen",JSON.stringify([W.runs,err&&err.message]),'[1,"Only 4 left"]');
  s.ok('index.html uses it',/runTransaction:typeof gvSafeTx==='function'\?gvSafeTx\(runTransaction,getDoc\)/.test(require('fs').readFileSync(require('path').join(__dirname,'..','index.html'),'utf8')));
  return s;
};
