/* A stand-in for Firestore's onSnapshot, for the suites of the live open POs (js/shopify.js _siPoSync). Not a suite itself.
   subs = every listener ever started ({q,on}); open() = how many stand now; send(docs) = the server's answer to the standing ones; cache() = the device's own copy, not the server. */
'use strict';
module.exports=function fakeSnapshot(){
  const F={subs:[],docs:[]};
  F.onSnapshot=(q,o,next,err)=>{const s={q,o,next,err,on:true};F.subs.push(s);return()=>{s.on=false;};};
  F.open=()=>F.subs.filter(s=>s.on).length;
  const snap=(docs,fromCache)=>({metadata:{fromCache},forEach(f){docs.forEach((d,i)=>f({id:d.id||'k'+i,data:()=>d}));}});
  F.send=docs=>{F.docs=docs||F.docs;F.subs.filter(s=>s.on).forEach(s=>s.next(snap(F.docs,false)));};
  F.cache=docs=>F.subs.filter(s=>s.on).forEach(s=>s.next(snap(docs||[],true)));
  F.fail=e=>F.subs.filter(s=>s.on).forEach(s=>{s.on=false;s.err(e);});
  return F;
};
