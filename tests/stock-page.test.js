/* The hidden stock page (stock/): the pure functions of stock/app.js, run in node, and the rules its files must keep.
   What a real browser does with it (sign-out, lock, slow lines) is not tested here. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),crypto=require('crypto');
const {suite}=require('./harness');
const ROOT=path.join(__dirname,'..'),rd=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const A=require('../stock/app.js');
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

  s.section('when it asks again');
  const d=(st,t,r)=>A.sxPollDelay(st,t,r===undefined?0:r);
  let st=A.sxPollNext(null,{stock_at:1000,rev:5},1100);
  s.eq('first question 945 s after the stock',1100+d(st,1100),1945);
  s.eq('up to 30 s later by chance',d(st,1100,1),845+30);
  for(let i=1;i<=10;i++){st=A.sxPollNext(st,{stock_at:1000,rev:5},1945);s.eq('try '+i+': 60 s',d(st,1945),60);}
  st=A.sxPollNext(st,{stock_at:1000,rev:5},1945);s.eq('then every 300 s',d(st,1945),300);
  st=A.sxPollNext(st,{stock_at:1900,rev:6},2700);s.eq('new stock: from the start again',d(st,2700),145);
  s.eq('opened when the stock is already old: 60 s, not at once',d(A.sxPollNext(null,{stock_at:1000,rev:5},9000),9000),60);
  s.eq('orders saved without new stock is not new stock',A.sxPollNext({stock_at:1000,rev:5,tries:2},{stock_at:1000,rev:6},2000).tries,3);
  s.eq('a stock time in the future never waits longer than 945 s',d({stock_at:99999,rev:1,tries:0},1000),945);

  s.section('the list');
  const stock={a:[5,1,2],b:[0,0],c:[9,0]},names={a:['Alpha','M','AL-M'],b:['Beta','S','BE-S'],gone:['Gone','S','G']},first=[['b','Beta','S'],['zz','Not in stock','S'],['a','Alpha','M']],pace={a:[1,2,30],b:[1,2,90],c:[0,0,10]};
  const ids=r=>r.map(x=>x.id).join();
  const rows=A.sxRows(stock,names,first,pace);
  s.eq('only sizes in stock; the unnamed one is there',ids(A.sxSort(rows,'fast')),'b,a,c');
  s.eq('unnamed = New size with its number',rows.find(r=>r.id==='c').title+' '+rows.find(r=>r.id==='c').size,'New size, or not on sale c');
  s.eq('before the names are in: only the first ones',ids(A.sxSort(A.sxRows(stock,null,first,null),'fast')),'b,a');
  s.eq('low stock first',ids(A.sxSort(rows,'low')),'b,a,c');
  s.eq('by name',ids(A.sxSort(rows,'name')),'a,b,c');
  s.eq('search: all words, any order, SKU too',[ids(A.sxFind(rows,' m ALPHA')),ids(A.sxFind(rows,'be-s')),ids(A.sxFind(rows,'xx')),A.sxFind(rows,'  ').length].join('|'),'a|b||3');

  s.section('files');
  const html=rd('stock/index.html'),app=rd('stock/app.js'),fb=rd('stock/fb.js'),sw=rd('stock/sw.js');
  const swFiles=JSON.parse(/const FILES = (\[[^\]]*\])/.exec(sw)[1].replace(/'/g,'"'));
  const refs=[...html.matchAll(/(?:src|href)="(\/[^"]*)"/g)].map(m=>m[1]).concat(swFiles,[...app.matchAll(/'(\/stock\/[^']*)'/g)].map(m=>m[1]));
  for(const u of new Set(refs))s.ok('is a file in the repo: '+u,fs.existsSync(path.join(ROOT,u.endsWith('/')?u+'index.html':u)));
  const hash=crypto.createHash('sha256').update(html).update(app.replace(/SX_BUILD = '[^']*'/,"SX_BUILD = ''")).update(fb).digest('hex').slice(0,12);
  s.eq('BUILD in stock/app.js is the hash of the files (else phones keep the old page)',A.SX_BUILD,hash);
  s.eq('BUILD in stock/sw.js is the same',/const BUILD = '([^']*)'/.exec(sw)[1],hash);
  s.ok('Firebase version of the app in fb.js',fb.includes('firebase@10.12.2')&&/registerVersion|"10\.12\.2"/.test(fb)&&rd('index.html').includes('firebasejs/10.12.2/'));
  s.no('fb.js holds no full Firestore: no device copy, no listener',/persistentLocalCache|IndexedDbPersistence|onSnapshot/.test(fb.replace(/^\/\*[\s\S]*?\*\//,'')));
  s.eq('the same Firebase project as the app',/apiKey: '([^']+)'/.exec(app)[1],/apiKey:'(AIza[^']+)'/.exec(rd('index.html'))[1]);
  s.no('text only: nothing is put on the page as HTML',/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/.test(app));
  s.no('the page has no sign-in form',/type="password"|<form/.test(html)||/signInWith/.test(app));
  const main=[rd('index.html'),rd('sw.js'),rd('netlify.toml'),...fs.readdirSync(path.join(ROOT,'js')).filter(f=>f.endsWith('.js')).map(f=>rd('js/'+f))].join('\n');
  s.no('no link and no script tag in the main app, not in its precache',/["'`(]\/?stock\/(?:index|app|fb|sw|["'`])/.test(main));

  s.section('the worker');
  const run=async(names,answer)=>{
    const on={},del=[],put=[];
    const caches={keys:async()=>names,delete:async k=>{del.push(k);},open:async k=>({put:async f=>put.push(k+' '+f)}),match:async()=>null};
    vm.runInNewContext(sw,{self:{addEventListener:(k,f)=>{on[k]=f;},skipWaiting(){},clients:{claim(){}},location:{origin:'https://x'}},caches,URL,Response,fetch:answer||(async f=>new Response(f==='/stock/'?html:'var a')),Promise,Error});
    const fire=async k=>{let p;on[k]({waitUntil:x=>{p=x;}});await p;};
    return{on,del,put,fire};
  };
  const names2=['groovy-ops-static-v515','groovy-ops-runtime-v515','groovy-ops-images','groovy-share-inbox','stock-old','stock-'+hash];
  let w=await run(names2);await w.fire('activate');
  s.eq('deletes only its own old cache, never a groovy-ops- one',w.del.join(),'stock-old');
  await w.fire('install');s.eq('keeps exactly its three files',w.put.join(),swFiles.map(f=>'stock-'+hash+' '+f).join());
  w=await run([],async()=>new Response(rd('index.html')));let err='';try{await w.fire('install');}catch(e){err=e.message;}
  s.ok('the app shell in place of a file (netlify.toml catch-all) is refused',/not the stock page/.test(err)&&!w.put.length,err);
  const asked=[];const ev=(u,m)=>({request:{url:u,method:m||'GET'},respondWith(){asked.push(u);}});
  for(const u of['https://x/version.json','https://x/','https://x/js/auth.js','https://firestore.googleapis.com/stock/app.js','https://x/stock/other'])w.on.fetch(ev(u));w.on.fetch(ev('https://x/stock/app.js','POST'));
  s.eq('leaves everything else alone',asked.length,0);
  w.on.fetch(ev('https://x/stock/?a=1'));s.eq('serves its page',asked.length,1);
  return s;
};
