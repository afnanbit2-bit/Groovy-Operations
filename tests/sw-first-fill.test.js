/* The service worker's first fill (sw.js 'install'), run in a vm with a fake fetch and Cache Storage: every precached
   file is asked for at the address the page uses (?v=…), always with the server asked (no-cache), and stored under its
   plain path. What this cannot prove: that the browser's HTTP cache then answers from its own copy. That was measured in
   Chromium on 26 Dec 2026 (NOTES.md, "Speed work 26 Dec"). */
'use strict';
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const {suite,ROOT}=require('./harness');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');

async function install(answer){
  const asked=[],stored=new Map(),names=[],hooks={};
  let skipped=0,waited;
  const cache={async put(k,res){if(stored.has(k))throw new Error('stored twice: '+k);stored.set(k,res.from);}};
  const ctx={
    self:{addEventListener(t,fn){hooks[t]=fn;},async skipWaiting(){skipped++;},location:{origin:'https://x'}},
    caches:{async open(n){names.push(n);return cache;}},
    fetch:async(url,o)=>{asked.push({url,cache:o&&o.cache});return answer(url);},
    console:{warn(){}},URL
  };
  vm.createContext(ctx);
  vm.runInContext(read('sw.js')+'\n;globalThis.__list=PRECACHE_URLS;globalThis.__name=STATIC_CACHE;',ctx);
  hooks.install({waitUntil:p=>{waited=p;}});
  await waited;
  return{asked,stored,skipped,names,list:[...ctx.__list],name:ctx.__name};
}

module.exports=async function(){
  const s=suite('sw-first-fill');
  const html=read('index.html');
  const ok=url=>({ok:true,from:url,text:async()=>html});

  s.section('a normal install');
  let r=await install(ok);
  const files=r.asked.slice(1).map(a=>a.url);
  const versioned=[...html.matchAll(/(?:src|href)="(\/(?:js|css)\/[^"]+\?v=[^"]+)"/g)].map(m=>m[1]);
  s.eq('index.html is read first',r.asked[0].url,'/index.html');
  s.eq('the server is asked for every file: no-cache only',[...new Set(r.asked.map(a=>a.cache))].join(),'no-cache');
  s.ok('index.html names versioned files',versioned.length>90,versioned.length);
  s.eq('each is asked for at the page\'s own address',versioned.filter(u=>files.filter(f=>f===u).length!==1).join(),'');
  s.eq('and none a second time without its ?v=',versioned.filter(u=>files.includes(u.split('?')[0])).join(),'');
  s.eq('every precached file is stored, under its plain path, once',[...r.stored.keys()].sort().join(),[...r.list].sort().join());
  s.eq('what is stored is that file',[...r.stored].filter(([k,from])=>from.split('?')[0]!==k).join(),'');
  s.eq('in this version\'s cache',r.names.join(),r.name);
  s.eq('the worker takes over at once',r.skipped,1);

  s.section('index.html cannot be read: plain addresses');
  for(const [why,bad] of [['offline',()=>{throw new Error('offline');}],['a 503',()=>({ok:false,text:async()=>html})]]){
    let first=true;
    r=await install(url=>{if(first){first=false;return bad();}return ok(url);});
    s.eq(why+': every file is asked for by its plain path',r.asked.slice(1).map(a=>a.url).join(),r.list.join());
    s.eq(why+': still with no-cache',[...new Set(r.asked.map(a=>a.cache))].join(),'no-cache');
    s.eq(why+': all stored',r.stored.size,r.list.length);
  }

  s.section('one file fails: the rest is stored and the install succeeds');
  r=await install(url=>{
    if(url.startsWith('/js/hrm.js'))throw new Error('reset');
    if(url.startsWith('/js/pos.js'))return{ok:false,from:url};
    return ok(url);
  });
  s.eq('only the two are missing',r.list.filter(u=>!r.stored.has(u)).join(),'/js/pos.js,/js/hrm.js');
  s.eq('the worker still takes over',r.skipped,1);
  return s;
};
