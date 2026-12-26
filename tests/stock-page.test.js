/* The hidden stock page (stock/): the pure functions of its first script (in index.html) and of stock/app.js, run in node, and the rules its files must keep.
   Also the start of the page on a stand-in screen. What a real browser does with it (slow lines, Firebase itself) is not tested here. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),crypto=require('crypto');
const {suite}=require('./harness');
const ROOT=path.join(__dirname,'..'),rd=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const BOOT=/<script>([\s\S]*?)<\/script>/.exec(rd('stock/index.html'))[1];
const load=(more)=>{const c={module:{exports:{}},atob,btoa,URLSearchParams,Uint8Array,Date,JSON,Object,Promise,Error,...more};
  vm.runInNewContext(BOOT+'\n'+rd('stock/app.js')+'\nObject.assign(module.exports,{sxGate,sxKept,sxKeyOk,sxFields,sxReader,SX_FIRST,SX_DUE,SX_SPARE})',c);return c.module.exports;}; // as in the browser: both in one scope
const A=load();
const at=t=>Date.parse(t)/1000;

module.exports=async function(){
  const s=suite('stock page');s.no=(n,c)=>s.ok(n,!c);

  s.section('sxHealth, 14 states');
  const now=at('2026-12-25T10:00:00Z'),night=at('2026-12-24T19:50:20Z'); // 15:00 PKT; the last night job was due 00:50 PKT
  const N={last:night,bal:1,gaps:[]};
  const sy=(min,o)=>Object.assign({stock_at:now-min*60,orders_to:now-min*60,ready:true,bad:[],bell:false,gone:null},o);
  const h=(a,e,n,t)=>A.sxHealth(a,e===undefined?null:e,n===undefined?N:n,t||now);
  const is=(name,got,color,word)=>s.ok(name+' = '+color,got.color===color&&(!word||got.reasons.join(' ').includes(word)),JSON.stringify(got));
  is('1 fine',h(sy(3)),'green');
  is('2 stock 19 min old',h(sy(19)),'green');
  is('3 stock 21 min old',h(sy(21)),'amber','21 minutes');
  is('4 stock 44 min old',h(sy(44)),'amber','44 minutes');
  is('5 stock 46 min old',h(sy(46)),'red','46 minutes');
  is('6 stock 61 min old',h(sy(61)),'red','61 minutes');
  is('7 orders old, stock fresh',h(sy(3,{orders_to:now-50*60})),'red','Orders');
  is('8 night job missed',h(sy(3),null,{last:night-86400,gaps:[]}),'amber','night job');
  is('9 names not renewed',A.sxHealth(sy(3),null,N,now,{err:'x',err_at:now-3600}),'amber','names');
  is('10 error after the last good run',h(sy(3),{err:'Shopify said no',err_at:now-60}),'amber','Shopify said no');
  is('11 orders that do not add up',h(sy(3,{bad:['1','2']})),'amber','2 orders');
  is('12 second stock location',h(sy(3,{bell:true})),'amber','second stock location');
  is('13 a day without a closing',h(sy(3),null,{last:night,gaps:['2026-12-22']}),'amber','2026-12-22');
  is('14 clock jump: stock from the future',h(sy(-60)),'amber','future');
  s.section('sxHealth, the edges');
  is('no record = cannot see, never fine',h(null),'grey','Cannot see');
  is('unreadable',A.sxHealth(undefined,undefined,undefined,now),'grey','Cannot see');
  is('broken record',h({ready:true,stock_at:'x'}),'grey','Cannot see');
  is('error record not readable',A.sxHealth(sy(3),undefined,N,now),'grey','Cannot see');
  is('night record not readable',A.sxHealth(sy(3),null,undefined,now),'grey','Cannot see');
  is('first fill not finished',h({ready:false,stock_at:0,orders_to:0}),'amber','first fill');
  is('an old error is old news',h(sy(3),{err:'x',err_at:now-3600}),'green');
  is('a gap of last month is old news',h(sy(3),null,{last:night,gaps:['2026-11-20']}),'green');
  is('night job never ran',h(sy(3),null,null),'amber','night job');
  const t2=at('2026-12-25T20:20:00Z'),s2=o=>({stock_at:t2-60,orders_to:t2-60,ready:true});
  is('01:20 PKT: tonight\'s job may still be running',h(s2(),null,N,t2),'green');
  is('01:55 PKT: now it is missed',h({stock_at:t2+2100,orders_to:t2+2100,ready:true},null,N,t2+2100),'amber','night job');
  is('red says the amber reasons too',h(sy(50,{bell:true})),'red','second stock location');

  s.section('who may see it');
  const own={uid:'U1',email:'afnan@groovy.op'},env=o=>Object.assign({lock:null,keep:'1',remembered:'afnan',tab:null},o);
  s.eq('owner, kept',A.sxGate(own,env()),'ok');
  s.eq('the other owner, capitals in the email',A.sxGate({uid:'U2',email:'Ammar@Groovy.op'},env()),'ok');
  s.eq('nobody',A.sxGate(null,env()),'signin');
  for(const e of['mustafa@groovy.op','claude@groovy.op','xafnan@groovy.op','afnan@groovy.op.evil.com','',undefined])s.eq('not an owner: '+e,A.sxGate({uid:'U1',email:e},env()),'owner');
  s.eq('app lock on for this person',A.sxGate(own,env({lock:'{"U1":{"id":"x"}}'})),'lock');
  s.eq('app lock on for somebody else',A.sxGate(own,env({lock:'{"U9":{"id":"x"}}'})),'ok');
  s.eq('lock record not readable = closed',A.sxGate(own,env({lock:'{'})),'lock');
  s.eq('"Remember me" off, new tab',A.sxGate(own,env({keep:'0'})),'signin');
  s.eq('"Remember me" off, the tab that signed in',A.sxGate(own,env({keep:'0',tab:'afnan'})),'ok');
  s.eq('the tab of another person',A.sxGate(own,env({keep:'0',tab:'ammar'})),'signin');

  s.section('the first read with the kept key');
  const jwt=o=>'x.'+Buffer.from(JSON.stringify(o)).toString('base64url')+'.y';
  s.ok('key of the same owner',A.sxKeyOk(jwt({sub:'U1',email:'afnan@groovy.op'}),own));
  s.no('key of another uid',A.sxKeyOk(jwt({sub:'U2',email:'afnan@groovy.op'}),own));
  s.no('key of staff, device says owner',A.sxKeyOk(jwt({sub:'U1',email:'mustafa@groovy.op'}),own));
  s.no('key of the other owner',A.sxKeyOk(jwt({sub:'U1',email:'ammar@groovy.op'}),own));
  for(const k of['',null,'a.b.c','x'])s.no('broken key: '+k,A.sxKeyOk(k,own));
  s.eq('a record as Firestore sends it',JSON.stringify(A.sxFields({n:{integerValue:'7'},d:{doubleValue:1.5},s:{stringValue:'a'},b:{booleanValue:false},z:{nullValue:null},l:{arrayValue:{values:[{integerValue:'1'}]}},e:{arrayValue:{}},m:{mapValue:{fields:{x:{integerValue:'2'}}}},em:{mapValue:{}}})),'{"n":7,"d":1.5,"s":"a","b":false,"z":null,"l":[1],"e":[],"m":{"x":2},"em":{}}');
  s.eq('packed bytes',Buffer.from(A.sxFields({z:{bytesValue:'H4sI/w=='}}).z).toString('hex'),'1f8b08ff');

  s.section('the reader with the kept key');
  const reader=async(user,answer)=>{const calls=[];const R=load({fetch:async(u,o)=>{calls.push({u,o});return answer(u,o)}});let r=null,err=null;try{r=await R.sxReader(user);}catch(e){err=e;}return{r,err,calls};};
  const js=(o,st)=>({ok:!st,status:st||200,json:async()=>o});
  const good=jwt({sub:'U1',email:'afnan@groovy.op'}),K=(mins,k)=>Object.assign({},own,{keys:{accessToken:k||good,refreshToken:'R&1',expirationTime:Date.now()+mins*60000}});
  const base='projects/groovy-gatepass/databases/(default)/documents/',docs=[{found:{name:base+'b/2',fields:{n:{integerValue:'2'}}}},{found:{name:base+'a/1',fields:{n:{integerValue:'1'}}}},{missing:base+'c/3'}];
  let r=await reader(K(30),u=>js(u.includes('batchGet')?docs:{users:[{}]}));
  let head=0;s.eq('records in the order asked for, whatever the order of the answer; null = there is none',JSON.stringify(await r.r.ask(['a/1','b/2','c/3'],()=>{head++;})),'[{"n":1},{"n":2},null]');
  s.eq('tells when the answer begins',head,1);
  s.ok('a key that is still good is used as it is',!r.calls.some(c=>c.u.includes('securetoken')));
  s.eq('the account is checked at the same moment',[r.calls[0].u.includes('accounts:lookup'),JSON.parse(r.calls[0].o.body).idToken===good,await r.r.refused].join(),'true,true,false');
  s.ok('no request makes the browser ask for permission first (no headers, a text or form body)',r.calls.every(c=>!c.o.headers&&(typeof c.o.body==='string'||c.o.body instanceof URLSearchParams)));
  s.eq('the key goes to Google only, https',[...new Set(r.calls.map(c=>new URL(c.u).origin))].sort().join(),'https://firestore.googleapis.com,https://identitytoolkit.googleapis.com');
  s.eq('the key as the database reads it',new URL(r.calls[1].u).searchParams.get('$httpHeaders'),`Authorization:Bearer ${good}\r\n`);
  r=await reader(K(30),u=>u.includes('lookup')?js({},400):js(docs));s.eq('closed account: refused',await r.r.refused,true);
  r=await reader(K(30),u=>u.includes('lookup')?js({},503):js(docs));s.eq('the check itself is down: not refused, Firebase decides',await r.r.refused,false);
  r=await reader(K(-20),u=>js(u.includes('securetoken')?{id_token:good}:docs));
  s.eq('an old key is changed first, with the kept refresh token',[r.calls.length,r.calls[0].u.includes('securetoken'),r.calls[0].o.body.get('refresh_token')].join(),'1,true,R&1');
  r=await reader(K(-20),()=>js({},400));s.ok('no new key: no reader',!r.r&&!!r.err&&r.calls.length===1);
  r=await reader(K(30,jwt({sub:'U1',email:'mustafa@groovy.op'})),u=>js(docs));let no='';try{await r.r.ask(['a/1']);}catch(e){no=e.message;}
  s.eq('the key names somebody else: no records',no,'not the same person');
  // the whole first script on a device: what does it ask for?
  const boot=async(user,o)=>{const calls=[];const req=res=>{const q={result:res};setImmediate(()=>q.onsuccess&&q.onsuccess());return q;};
    const store=k=>({getItem:x=>x in k?k[x]:null}),d={transaction:()=>({objectStore:()=>({get:()=>req(user&&{value:Object.assign({},K(30),{uid:user.uid,email:user.email,stsTokenManager:K(30).keys})})})}),close(){}};
    const c={atob,URLSearchParams,Uint8Array,document:{},location:{pathname:(o&&o.path)||'/stock/'},localStorage:store(Object.assign({'groovy-keep-signed-in':'1'},o&&o.ls)),sessionStorage:store((o&&o.ss)||{}),indexedDB:{open:()=>req(d)},DecompressionStream:o&&o.old?undefined:function(){},setImmediate,fetch:async u=>{calls.push(u);return js(docs)}};
    vm.runInNewContext(BOOT+';this.boot=sxBoot',c);if(c.boot)await c.boot.first.catch(()=>{});await new Promise(r=>setImmediate(r));return calls.filter(u=>!u.endsWith('/generate_204')).map(u=>/lookup|batchGet|token/.exec(u.split('?')[0])[0]).sort().join();};
  s.eq('owner: the account and the first records',await boot(own),'batchGet,lookup');
  s.eq('nobody: nothing',await boot(null),'');
  s.eq('staff: nothing',await boot({uid:'U1',email:'mustafa@groovy.op'}),'');
  s.eq('app lock on: nothing',await boot(own,{ls:{'groovy-applock':'{"U1":{}}'}}),'');
  s.eq('"Remember me" off: nothing',await boot(own,{ls:{'groovy-keep-signed-in':'0'}}),'');
  s.eq('"Remember me" off, the tab that signed in: nothing yet, Firebase decides',await boot(own,{ls:{'groovy-keep-signed-in':'0'},ss:{u:'afnan'}}),'');
  s.eq('a browser that cannot unpack: nothing',await boot(own,{old:true}),'');
  s.eq('/stock without the last sign: nothing',await boot(own,{path:'/stock'}),'');

  s.section('the saved list');
  const L=o=>Object.assign({uid:'U1',at:now-3600,rows:[['T','M',1]]},o);
  s.ok('same person, 1 h old: may be drawn',A.sxSavedOk(L(),own,env(),now));
  s.no('nobody signed in',A.sxSavedOk(L(),null,env(),now));
  s.no('list of another person',A.sxSavedOk(L({uid:'U2'}),own,env(),now));
  s.no('not an owner',A.sxSavedOk(L(),{uid:'U1',email:'mustafa@groovy.op'},env(),now));
  s.no('app lock on',A.sxSavedOk(L(),own,env({lock:'{"U1":{"id":"x"}}'}),now));
  s.no('12 h old',A.sxSavedOk(L({at:now-12*3600}),own,env(),now));
  s.ok('11 h 59 old',A.sxSavedOk(L({at:now-12*3600+60}),own,env(),now));
  s.no('from the future',A.sxSavedOk(L({at:now+3600}),own,env(),now));
  s.no('without a time',A.sxSavedOk(L({at:undefined}),own,env(),now));
  s.no('sign-in not kept, even in the tab that signed in',A.sxSavedOk(L(),own,env({keep:'0',tab:'afnan'}),now));
  s.no('no list',A.sxSavedOk(null,own,env(),now));

  s.section('the start of the page: hidden and shown again, signed out, locked');
  // the real scripts on a small stand-in screen. The device answers a question only when the test lets it: go('user'), go('list'), go('names')
  const tick=async()=>{for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r));};
  const start=async(o={})=>{
    const T=Math.floor(Date.now()/1000),els={},on={},gates={},kv={list:{uid:'U1',at:T-60,off:0,stock_at:T-120,rows:[['Alpha','M',5],['Beta','S',3]]},names:null},ls=Object.assign({'groovy-keep-signed-in':'1'},o.ls);if(o.nolist)kv.list=null;
    const node=()=>({hidden:false,textContent:'',value:'',childNodes:[],attrs:{},dataset:{},setAttribute(k,v){this.attrs[k]=v;},addEventListener(){},append(...x){for(const c of x)if(c&&c.frag)this.append(...c.childNodes);else{if(c&&typeof c==='object')c.up=this;this.childNodes.push(c);}},remove(){if(this.up)this.up.childNodes=this.up.childNodes.filter(c=>c!==this);},focus(){},closest(){return null;}});
    const by=id=>els[id]||(els[id]=node());const L=by('list');let own='';Object.defineProperty(L,'textContent',{get:()=>own,set(v){own=v;L.childNodes=[];}});
    const wait=k=>(gates[k]=gates[k]||(()=>{let f;const p=new Promise(r=>{f=r;});return{p,f};})()),go=async k=>{wait(k).f();await tick();};
    const user=o.user===undefined?own1:o.user,rec=user&&{value:{uid:user.uid,email:user.email,stsTokenManager:{accessToken:good,refreshToken:'r',expirationTime:Date.now()+36e5}}};
    const db=name=>({close(){},transaction(){const t={},st={get(k){const q={},v=kv[k];(name==='stock-page'?wait(k):wait('user')).p.then(()=>{q.result=name==='stock-page'?v:rec;if(q.onsuccess)q.onsuccess();if(t.oncomplete)t.oncomplete();});return q;},put(v,k){kv[k]=v;setImmediate(()=>t.oncomplete());return{};},clear(){for(const k in kv)delete kv[k];setImmediate(()=>t.oncomplete());return{};}};t.objectStore=()=>st;return t;}});
    const doc={hidden:false,getElementById:by,createElement:node,createDocumentFragment:()=>Object.assign(node(),{frag:true}),querySelector:by,head:node(),addEventListener:(k,f)=>{on[k]=f;}};
    const c={document:doc,location:{pathname:'/stock/',reload(){c.reloads=(c.reloads||0)+1;}},navigator:{},localStorage:{getItem:k=>k in ls?ls[k]:null},sessionStorage:{getItem:k=>o.tab&&k==='u'?o.tab:null},indexedDB:{open:n=>{const q={result:db(n)};setImmediate(()=>q.onsuccess());return q;}},
      performance,Intl,atob,btoa,URLSearchParams,Response,Blob,DecompressionStream,IntersectionObserver:class{observe(){}unobserve(){}},requestAnimationFrame(){},scrollY:0,scrollTo(){},addEventListener:(k,f)=>{on[k]=f;},setTimeout:()=>0,clearTimeout(){},setInterval(){},fetch:u=>o.net&&u.includes('batchGet')?Promise.resolve(js(o.net)):new Promise(()=>{})}; // without o.net the network never answers
    c.window=c;vm.runInNewContext(BOOT+'\n'+rd('stock/app.js'),c);await tick();
    return{go,kv,ls,c,show:async()=>{doc.hidden=true;on.visibilitychange();doc.hidden=false;on.visibilitychange();await tick();},storage:async()=>{on.storage();await tick();},scroll:async y=>{c.scrollY=y;on.scroll();await tick();},
      see:()=>[L.childNodes.length+' rows',by('age').textContent==='Closed.'?'closed':'open',by('msg').hidden?'':by('msg').textContent,kv.list?'list kept':'no list'].join('|')};};
  const own1={uid:'U1',email:'afnan@groovy.op'},OPEN='2 rows|open||list kept',shutBy=w=>`0 rows|closed|${w}|no list`,SIGNIN='Sign in in Groovy Ops first, then open this page again.',LOCK='The fingerprint lock is on for this device, so this page stays closed. Use Groovy Ops.';
  const steps=['user','list','names'];
  let p=await start();for(const k of steps)await p.go(k);s.eq('owner, never hidden: the saved rows',p.see(),OPEN);
  for(let n=0;n<=3;n++){p=await start();for(const k of steps.slice(0,n))await p.go(k);await p.show();for(const k of steps.slice(n))await p.go(k);
    s.eq(`owner, hidden and shown after ${n} of 3 answers of the device: the page stays open`,p.see(),OPEN);}
  p=await start({ls:{'groovy-keep-signed-in':'0'},tab:'afnan',nolist:true});for(const k of steps)await p.go(k);await p.show();s.eq('"Remember me" off, the tab that signed in, Firebase has not answered yet: open',p.see(),'0 rows|open||no list');
  for(const[n,user,ls,why]of[['nobody',null,{},SIGNIN],['staff',{uid:'U1',email:'mustafa@groovy.op'},{},'This page is for the owners only.'],['lock on',own1,{'groovy-applock':'{"U1":{}}'},LOCK]])for(const hide of[false,true]){
    p=await start({user,ls});if(hide)await p.show();for(const k of steps)await p.go(k);s.eq(`${n}${hide?', hidden and shown at the start':''}: closed, nothing stays`,p.see(),shutBy(why));}
  for(const[n,ls,why]of[['signed out',{'groovy-keep-signed-in':'0'},SIGNIN],['the lock put on',{'groovy-applock':'{"U1":{}}'},LOCK]])for(let k=0;k<=3;k++)for(const how of['storage','show']){
    p=await start();for(const x of steps.slice(0,k))await p.go(x);Object.assign(p.ls,ls);await p[how]();if(k>=2)s.eq(`${n} in another tab after ${k} answers (${how}): closed at once`,p.see(),shutBy(why));
    for(const x of steps.slice(k))await p.go(x);s.eq(`${n} in another tab after ${k} answers (${how}): closed at the end`,p.see(),shutBy(why));}

  const gz=o=>({bytesValue:require('zlib').gzipSync(JSON.stringify(o)).toString('base64')}),T1=String(Math.floor(Date.now()/1000)-60),found=(n,fields)=>({found:{name:base+n,fields}});
  p=await start({net:[found('shopify_sync_meta/sync',{stock_at:{integerValue:T1},orders_to:{integerValue:T1},ready:{booleanValue:true}}),found('shopify_article_summary/stock',{v:{integerValue:'1'},z:gz({a:[5],b:[3]})}),found('shopify_article_summary/first',{z:gz([['a','Alpha','M'],['b','Beta','S']])}),found('shopify_article_summary/names',{z:gz({a:['Alpha','M','A'],b:['Beta','S','B']})})]});
  await p.go('user');await p.go('list');await p.scroll(50);await p.go('names');await new Promise(r=>setTimeout(r,200));
  s.eq('new numbers while somebody reads further down',p.see(),OPEN);
  Object.assign(p.ls,{'groovy-applock':'{"U1":{}}'});await p.storage();await p.scroll(0);s.eq('then the lock: the empty list jumps to the top, the reason stays on the page',p.see(),shutBy(LOCK));

  s.section('when it asks again');
  const d=(st,t,r)=>A.sxPollDelay(st,t,r===undefined?0:r);
  let st=A.sxPollNext(null,{stock_at:1000,rev:5},1100);
  s.eq('first question 945 s after the stock',1100+d(st,1100),1945);
  s.eq('up to 30 s later by chance',d(st,1100,1),845+30);
  st=A.sxPollNext(st,{stock_at:1000,rev:5},1950);s.eq('nothing new: 60 s',d(st,1950),60);
  st=A.sxPollNext(st,{stock_at:1900,rev:6},2700);s.eq('new stock: from the start again',d(st,2700),145);
  s.eq('opened when the stock is already old: 60 s, not at once',d(A.sxPollNext(null,{stock_at:1000,rev:5},9000),9000),60);
  s.eq('orders saved without new stock is not new stock',A.sxPollNext({stock_at:1000,rev:5,tries:2,was:[0,0,0],late:0,n:0},{stock_at:1000,rev:6},2000).tries,3);
  s.eq('a stock time in the future never waits longer than 945 s',d({stock_at:99999,rev:1,tries:0,late:0,n:0},1000),945);

  // one screen, from `open`, against saves; gives the slowest look and the reads of `sync` (rnd: 0 or 1 = the ends of the chance)
  const screen=(saves,open,end,rnd)=>{let t=open,q=null,worst=0,asks=0;const seen=new Set();while(t<end){const have=saves.filter(x=>x.save<=t).pop();asks++;for(const x of saves)if(x.save<=t&&!seen.has(x)){seen.add(x);if(x.save>open)worst=Math.max(worst,t-x.save);}
    q=A.sxPollNext(q,{stock_at:have.at,rev:have.at},t);t+=A.sxPollDelay(q,t,rnd());}return{worst,asks};};
  const T0=1800000000,day=(skip,late)=>{const o=[];for(let k=0;k<=40;k++)if(!skip(k))o.push({at:T0+k*900+(k*7%17),save:T0+k*900+(k*7%17)+15+(k*11%28)+(late?late(k):0)});return o;}; // starts 37 to 54 s after the quarter, as seen live on 26 Dec 2026
  const W={'every run':[()=>false],'one run skipped':[k=>k===5],'eight skipped':[k=>k%5===4],'every second skipped':[k=>k%2===1],'five hours nothing':[k=>k>5&&k<27],'nothing all day':[k=>k>0],'some runs 5 minutes late':[()=>false,k=>k%10===5?300:0],'every run 5 minutes late':[()=>false,k=>k?300:0],'on time, then 5 minutes late from the middle':[()=>false,k=>k<20?0:300]};
  for(const n in W){let worst=0,asks=0;for(let i=0;i<60;i++){const x=screen(day(...W[n]),T0+60+i*14,T0+36000,i===0?()=>0:i===1?()=>1:()=>((i*7919+asks*104729)%1000)/1000);worst=Math.max(worst,x.worst);asks=Math.max(asks,x.asks);}
    s.ok(`${n}: new stock on the screen within 120 s`,worst<=120,worst);
    const runs=day(...W[n]).length,reads=asks+runs-1+7+3*10; // + stock once a run, the rest of the first open, the health records once an hour
    s.ok(`${n}: at most 150 reads for one screen in 10 hours (6,000 for 40)`,reads<=150,reads);}
  // the real lateness is learned from three runs in a row, and forgotten when the runs are on time again
  const learn=late=>{let t=T0+100,q=null;const S=day(()=>false,late);const o=[];let k=-1;while(t<T0+18000){const have=S.filter(x=>x.save<=t).pop();q=Object.assign(A.sxPollNext(q,{stock_at:have.at,rev:1},t),{t});if(S.indexOf(have)!==k){k=S.indexOf(have);o[k]=q.late;}t+=A.sxPollDelay(q,t,.5);q.t=t;}return o;};
  let le=learn(k=>k?300:0);s.ok('two late runs change nothing, after three it waits as long as the stock was late',!le[1]&&!le[2]&&le[3]>250&&le[3]<350,le.slice(0,5).join());
  le=learn(k=>k===4||k===5?300:0);s.ok('two late runs alone: never',le.every(x=>!x),le.join());
  le=learn(k=>k&&k<8?300:0);s.ok('on time again: noticed within 4 runs',le[7]>250&&!le[12],le.join());
  s.eq('a long time without a question says nothing about lateness',A.sxPollNext({stock_at:T0,tries:3,spare:9,asked:T0+950,was:[0,0,0],late:0,n:3},{stock_at:T0+900},T0+1700).was.join(),'0,0,0');
  s.eq('without spare questions: twice around the time a run is due, then not before the next',[0,59,60,500].map(p=>d({stock_at:0,tries:9,spare:0,late:0,n:0},1845+p)).join(),'60,60,840,400');
  let sp=A.sxPollNext(null,{stock_at:T0},T0+2000);for(let i=0;i<60;i++)sp=A.sxPollNext(sp,{stock_at:T0},T0+2000+i);
  s.eq('spare questions are used up',sp.spare,0);
  s.eq('and given back the next day (PKT)',A.sxPollNext(sp,{stock_at:T0},T0+88000).spare>=A.SX_SPARE-1,true);
  s.eq('new stock gives none back',A.sxPollNext(sp,{stock_at:T0+1800},T0+2100).spare,0);
  s.eq('health records: at the start, then hourly, only while not green',[[0,5,'green'],[100,3699,'red'],[100,3700,'red'],[100,9000,'green']].map(x=>A.sxSideDue(...x)).join(),'true,false,true,false');

  s.section('the list');
  const stock={a:[5,1,2],b:[0,0],c:[9,0]},names={a:['Alpha','M','AL-M'],b:['Beta','S','BE-S'],gone:['Gone','S','G']},first=[['b','Beta','S'],['zz','Not in stock','S'],['a','Alpha','M']],pace={a:[1,2,30],b:[1,2,90],c:[0,0,10]};
  const ids=r=>r.map(x=>x.id).join();
  const rows=A.sxRows(stock,names,first,pace);
  s.eq('only sizes in stock; the unnamed one is there',ids(A.sxSort(rows,'fast')),'b,a,c');
  s.eq('unnamed = New size with its number',rows.find(r=>r.id==='c').title+' '+rows.find(r=>r.id==='c').size,'New size, or not on sale c');
  s.eq('before the names are in: only the first ones',ids(A.sxSort(A.sxRows(stock,null,first,null),'fast')),'b,a');
  s.eq('before the pace is in: by rank, then as they come, unnamed last',ids(A.sxSort(A.sxRows(Object.assign({n:[1,0]},stock),Object.assign({n:['New','S','N']},names),first,null),'fast')),'b,a,n,c');
  s.eq('low stock first',ids(A.sxSort(rows,'low')),'b,a,c');
  s.eq('by name',ids(A.sxSort(rows,'name')),'a,b,c');
  // the orders as they were before each was made once: every comparison down to the name
  const big=[];for(let i=0;i<900;i++)big.push([String(5000+(i*7919)%900),(i*31)%7,(i*17)%5?[0,0,(i*13)%11*100]:null,i%50?['T'+(i*37)%60,'M','K'+i]:null]);
  const bs={},bn={},bp={};for(const[id,av,p,n]of big){bs[id]=[av];if(n)bn[id]=n;if(p)bp[id]=p;}const bf=big.filter(b=>b[3]).slice(0,40).map(b=>[b[0],b[3][0],b[3][1]]);
  const br=A.sxRows(bs,bn,bf,bp),bN=A.sxSort(br,'name'),k=r=>`${r.title} ${r.size} ${r.sku} ${r.id}`.toLowerCase(),pc=r=>r.p?r.p[2]:0,nm=(a,b)=>(b.named-a.named)||(k(a)<k(b)?-1:1);
  s.eq('900 sizes, many equal: by name',ids(bN),ids(br.slice().sort(nm)));
  s.eq('low stock: then the faster one, then the name',ids(A.sxSort(bN,'low')),ids(br.slice().sort((a,b)=>(b.named-a.named)||(a.av-b.av)||(pc(b)-pc(a))||nm(a,b))));
  s.eq('fast: the first ones, then the pace, then the name',ids(A.sxSort(bN,'fast')),ids(br.slice().sort((a,b)=>(a.rank-b.rank)||(pc(b)-pc(a))||nm(a,b))));
  s.section('new stock on an open page');
  const old=A.sxRows(stock,names,first,pace),was=old.slice();
  s.ok('same sizes: the same rows get the new numbers',A.sxRenew(old,{a:[1,2,3],b:[4],c:[0,0]})&&old.every((r,i)=>r===was[i]));
  s.eq('all three numbers',old.map(r=>[r.id,r.av,r.held,r.sold].join(' ')).join(),'a 1 2 3,b 4 0 0,c 0 0 0');
  s.no('one size more: the rows are made new',A.sxRenew(old,{a:[1],b:[1],c:[1],d:[1]}));
  s.no('one size less',A.sxRenew(old,{a:[1],b:[1]}));
  s.no('one size in place of another',A.sxRenew(old,{a:[9],b:[9],d:[9]}));
  s.eq('and nothing was changed then',old.map(r=>r.av).join(),'1,4,0');
  s.no('no rows yet',A.sxRenew([],{}));
  const R5=['a','b','c','d','e'].map(id=>({id}));
  s.eq('somebody reads c, a: they stay, the others follow in the new order',ids(A.sxHold(R5,['c','a'])),'c,a,b,d,e');
  s.eq('a size that is gone leaves no hole',ids(A.sxHold(R5,['c','x','a'])),'c,a,b,d,e');
  const src=rd('stock/app.js'),sorts=src.split(/[^\w]sxSort\(/).length-1;
  s.eq('sorted in one place only, and kept there',[sorts,/orders\[how\] \|\| \(orders\[how\] = sxSort\(/.test(src)].join(),'2,true'); // 2 = the function and order()
  s.eq('search: all words, any order, SKU too',[ids(A.sxFind(rows,' m ALPHA')),ids(A.sxFind(rows,'be-s')),ids(A.sxFind(rows,'xx')),A.sxFind(rows,'  ').length].join('|'),'a|b||3');

  s.section('how fast a size sells');
  const B=(p,d)=>JSON.stringify(A.sxBand(p,d));
  s.eq('the range, worked out by hand (returns report, 26 Dec 2026)',[B(133,30),B(134,30),B(26,30),B(200,7),B(0,0),B(-5,30)].join(),'[115,151],[119,149],null,[164,236],null,null');
  const P=(pace,days,first)=>[1,2,pace,days,134,first===undefined?20700:first,20810,0,0];
  s.eq('always from and to, rounded outwards',[A.sxSells(P(133,30)),A.sxSells(P(27,30)),A.sxSells(P(900,30))].join('|'),'sells 1.1 to 1.6 a day|sells 0.2 to 0.4 a day|sells 8.0 to 10.0 a day');
  s.eq('fewer than 8 pieces',A.sxSells(P(26,30)),'too few sales to say');
  s.eq('no pace record, no line in it, no sale: nothing',[A.sxSells(null),A.sxSells(undefined),A.sxSells(P(0,30,null))].join('|'),'||');
  let one=0;for(let p=1;p<3000;p+=7)for(const n of[1,7,30]){const m=/^sells (\d+\.\d) to (\d+\.\d) a day$/.exec(A.sxSells(P(p,n)));if(m?!(+m[1]<p/100&&p/100<+m[2]):p*n>=800)one++;}
  s.eq('the middle is inside, low is under high',one,0);
  s.eq('the saved list holds title, size and stock, no pace',JSON.stringify(A.sxSaveRows(A.sxSort(rows,'fast'))),'[["Beta","S",0],["Alpha","M",5],["New size, or not on sale","c",9]]');

  s.ok('and it is taken from the order of the fastest',rd('stock/app.js').includes("sxSaveRows(order('fast'))"));

  s.section('files');
  const html=rd('stock/index.html'),app=rd('stock/app.js'),fb=rd('stock/fb.js'),sw=rd('stock/sw.js');
  const swFiles=JSON.parse(/const FILES = (\[[^\]]*\])/.exec(sw)[1].replace(/'/g,'"'));
  const sum=x=>crypto.createHash('sha256').update(x).digest('hex').slice(0,12),app0=app.replace(/SX_BUILD = '[^']*'/,"SX_BUILD = ''"),VA='/stock/app.js?v='+sum(app0),VF='/stock/fb.js?v='+sum(fb);
  const refs=[...html.matchAll(/(?:src|href)="(\/[^"]*)"/g)].map(m=>m[1]).concat(swFiles,[...app.matchAll(/'(\/stock\/[^']*)'/g)].map(m=>m[1])).map(u=>u.split('?')[0]);
  s.ok('the page asks for app.js by the version it has',html.includes(`src="${VA}"`));
  s.ok('app.js asks for fb.js by the version it has',app.includes(`'${VF}'`));
  s.eq('the worker keeps these two, and the page last',swFiles.join(),[VA,VF,'/stock/'].join());
  for(const u of new Set(refs))s.ok('is a file in the repo: '+u,fs.existsSync(path.join(ROOT,u.endsWith('/')?u+'index.html':u)));
  const hash=sum(html+app0+fb);
  s.eq('BUILD in stock/app.js is the hash of the files (else phones keep the old page)',A.SX_BUILD,hash);
  s.eq('BUILD in stock/sw.js is the same',/const BUILD = '([^']*)'/.exec(sw)[1],hash);
  s.ok('Firebase version of the app in fb.js',fb.includes('firebase@10.12.2')&&/registerVersion|"10\.12\.2"/.test(fb)&&rd('index.html').includes('/assets/vendor/firebase-app-10.12.2.js'));
  s.no('fb.js holds no full Firestore: no device copy, no listener',/persistentLocalCache|IndexedDbPersistence|onSnapshot/.test(fb.replace(/^\/\*[\s\S]*?\*\//,'')));
  s.eq('the same Firebase project as the app',/apiKey: '([^']+)'/.exec(html)[1],/apiKey:'(AIza[^']+)'/.exec(rd('index.html'))[1]);
  s.no('text only: nothing is put on the page as HTML',/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/.test(app+html));
  s.no('the pace is not asked for with the first rows',A.SX_FIRST.join().includes('pace'));
  const up=app.slice(app.indexOf('async function update()'));s.ok('it is read after the first rows and all names are on the page',up.indexOf("mark('fresh')")>0&&up.indexOf('await readPace()')>up.indexOf("mark('all')"));
  const block=/\[\[headers\]\]\s+for = "\/stock\/\*"\s+\[headers\.values\]\n((?:    .*\n)+)/.exec(rd('netlify.toml'));
  s.eq('headers of /stock/*',block&&block[1].trim().split(/\n\s*/).join('|'),'X-Frame-Options = "DENY"|Referrer-Policy = "no-referrer"|X-Content-Type-Options = "nosniff"');
  s.no('the page has no sign-in form',/type="password"|<form/.test(html)||/signInWith/.test(app+html));
  const main=[rd('index.html'),rd('sw.js').replace(/function isStockPage\(url\) \{[\s\S]*?\n\}/,''),rd('netlify.toml'),...fs.readdirSync(path.join(ROOT,'js')).filter(f=>f.endsWith('.js')).map(f=>rd('js/'+f))].join('\n');
  s.no('no link and no script tag in the main app, not in its precache',/["'`(]\/?stock\/(?:index|app|fb|sw|["'`])/.test(main));

  s.section('the worker');
  // store = {cache name: {path: text}}, oldest first, as the browser keeps them
  const run=async(store,answer)=>{
    const on={},put=[],net=[],told=[];const get=(k,f)=>store[k]&&store[k][f]!=null?new Response(store[k][f]):undefined;
    const caches={keys:async()=>Object.keys(store),delete:async k=>delete store[k],open:async k=>({put:async(f,r)=>{put.push(k+' '+f);(store[k]=store[k]||{})[f]=await r.text();}}),match:async(f,o)=>get(o.cacheName,f)};
    vm.runInNewContext(sw,{self:{addEventListener:(k,f)=>{on[k]=f;},skipWaiting(){told.push('skip');},clients:{claim(){}},location:{origin:'https://x'}},caches,URL,Response,TextEncoder,Uint8Array,crypto:crypto.webcrypto,fetch:async f=>{net.push(f.url||f);return answer?answer(f):new Response(f==='/stock/'?html:f===VF?fb:'var a');},Promise,Error});
    const fire=async k=>{let p;on[k]({waitUntil:x=>{p=x;}});await p;};
    const ask=async(u,m)=>{let p=null;on.fetch({request:{url:u,method:m||'GET'},respondWith(x){p=x;}});return p&&(await p).text();};
    return{on,put,net,told,fire,ask,store};
  };
  const others=()=>({'groovy-ops-static-v515':{'/stock/':'main'},'groovy-ops-runtime-v515':{},'groovy-ops-images':{},'groovy-share-inbox':{}}),mine='stock-'+hash;
  let w=await run(Object.assign(others(),{'stock-old':{},[mine]:{}}));await w.fire('activate');
  s.eq('deletes only its own old cache, never a groovy-ops- one',Object.keys(w.store).join(),Object.keys(others()).concat(mine).join());
  w=await run(others());await w.fire('install');s.eq('keeps exactly its three files, the page last',w.put.join(),swFiles.map(f=>mine+' '+f).join());
  s.eq('does not take over by itself: Chrome would hold the next load back for a second',w.told.length,0);
  w.on.message({data:'other'});s.eq('nor on any other word',w.told.length,0);w.on.message({data:'take over'});s.eq('takes over when the page says so',w.told.join(),'skip');
  w=await run({'stock-old':{[VF]:fb,'/stock/':'old'}});await w.fire('install');s.eq('fb.js of the last build is used again',w.net.join(),[VA,'/stock/'].join());s.ok('with its bytes',(w.store[mine]||{})[VF]===fb);
  w=await run({'stock-old':{[VF]:fb+' ','/stock/':'old'}});await w.fire('install');s.ok('but not when its bytes are not right',w.net.includes(VF));
  w=await run({'groovy-ops-static-v515':{[VF]:fb}});await w.fire('install');s.ok('and never out of a cache of the main app',w.net.includes(VF));
  for(const bad of swFiles){w=await run({'stock-old':{'/stock/':'old'}},async f=>new Response(f===bad?rd('index.html'):f==='/stock/'?html:'var a'));let err='';try{await w.fire('install');}catch(e){err=e.message;}
    s.ok('the app shell in place of '+bad.split('?')[0]+' (netlify.toml catch-all) is refused, nothing is saved',/not the stock page/.test(err)&&!w.put.length,err);}
  w=await run(Object.assign(others(),{'stock-1':{'/stock/':'page 1','/stock/app.js?v=1':'app 1'},'stock-2':{'/stock/':'page 2','/stock/app.js?v=2':'app 2'},'stock-3':{'/stock/app.js?v=3':'app 3'}}),async()=>new Response('network'));
  for(const u of['https://x/version.json','https://x/','https://x/js/auth.js','https://firestore.googleapis.com/stock/app.js','https://x/stock/other'])s.eq('leaves alone: '+u,await w.ask(u),null);
  s.eq('leaves alone: a POST',await w.ask('https://x/stock/app.js?v=1','POST'),null);
  s.eq('serves the page of the newest WHOLE build',await w.ask('https://x/stock/?a=1'),'page 2');
  s.eq('a page of build 1 gets the js of build 1',await w.ask('https://x/stock/app.js?v=1'),'app 1');
  s.eq('js of an unknown version: from the network, never another build',await w.ask('https://x/stock/app.js?v=9'),'network');
  return s;
};
