/* tests/stitch-book.test.js: the saves of Stitching > Accounts (js/stitch-book.js) over the in-memory Firestore of tests/po-entry-fs.js: two people at once, one article in two groups, a save pressed twice,
   a lost answer, no internet, the server says no, who may save. The live rules have their own suite: tests/rules-emulator-stitch-book.js. */
'use strict';
const {suite}=require('./harness');
const {kit,live,ev,both,OTHERS,OWNER,QA,NOW,J}=require('./stitch-kit');

const OPS={overlock:1000,singer:500,kansai:0,flatlock:0,labels:200},DAY='2026-12-14';
// the articles of a group, as `codes` keeps them
const inn=o=>Object.fromEntries(Object.entries(o).map(([c,l])=>[c,[].concat(l).map(g=>({g,at:NOW}))]));
module.exports=async function(){
  const s=suite('stitch-book');
  async function book(who,rows){
    const d=await kit([],{who:'waqas'});if(who)d.a.ctx.session=who;
    Object.entries(rows||{}).forEach(([k,v])=>d.f.put('stitch_book/'+k,v));
    d.get=id=>d.f.store.get('stitch_book/'+id);d.all=()=>d.f.keys('stitch_book/').length;
    d.save=x=>d.later('stbSaveGroup',Object.assign({id:'g-1',rev:0,name:'Tees',ops:OPS,add:{},drop:[]},x));
    d.a.run("function __lock(id){return stbLock(stbBook().groups.find(g=>g.id===id));}");
    await d.later('stbLoad');return d;
  }
  const W={uid:'u12',u:'waqas',name:'Waqas',role:'worker',email:'waqas@groovy.op',stages:['stitching']},M={uid:'u1',u:'mustafa',name:'Mustafa',role:'manager',email:'mustafa@groovy.op',stages:null};
  const pay=x=>Object.assign({id:'pay-1',t:'pay',day:DAY,paisa:500000,how:'cash',note:' week '},x);

  s.section('a group');
  {
    const d=await book(W),r=await d.save({add:{GP001:'',GP002:''}});
    s.eq('saved as waiting: the group and the list of articles in one save',J([r.ok,d.get('g-1'),d.get('codes')]),J([true,{t:'group',name:'Tees',draft:{ops:OPS,by:'waqas',byName:'Waqas',at:NOW},locked:[],rev:1,byName:'Waqas'},{t:'codes',of:inn({GP001:'g-1',GP002:'g-1'}),open:'',rev:1}]));
    s.eq('it is on this page without another read',J(d.a.run("stbBook().groups.map(g=>[g.name,g.state,g.codes.length])")),J([['Tees','wait',2]]));
    const n=d.f.st.commitsFull.length;s.eq('the same again (only the answer was lost): yes, and nothing is written',J([(await d.save({add:{GP001:'',GP002:''}})).ok,d.get('g-1').rev,d.f.st.commitsFull.slice(n).flat().length]),'[true,1,0]');
    s.eq('Waqas cannot lock',J([(await d.later('__lock','g-1')).code,d.get('g-1').locked.length]),'["forbidden",0]');
    d.a.ctx.session=OWNER;await d.later('stbLoad');
    s.eq('an owner locks: a version with its rates and articles, no draft left',J([(await d.later('__lock','g-1')).ok,d.get('g-1')]),J([true,{t:'group',name:'Tees',draft:null,locked:[{ops:OPS,codes:['GP001','GP002'],by:'afnan',byName:'Afnan',at:NOW}],rev:2,byName:'Afnan'}]));
    const first=J(d.get('g-1').locked[0]);d.a.ctx.session=M;await d.later('stbLoad');
    await d.save({rev:2,ops:Object.assign({},OPS,{singer:700})});
    s.eq('changed after that: a draft again, the locked version stays as it was',J([d.get('g-1').draft.ops.singer,J(d.get('g-1').locked)===`[${first}]`,d.a.run("stbBook().groups[0].state")]),'[700,true,"wait"]');
    await d.save({rev:3,ops:OPS});s.eq('typed back to the locked rates: nothing waits',J([d.get('g-1').draft,d.a.run("stbBook().groups[0].state")]),'[null,"locked"]');
    s.eq('a group without a name',(await d.save({rev:4,name:' '})).key,'sta.no_name');
  }

  s.section('two people at once');
  {
    const d=await book(W);await d.save({add:{GP001:''}});
    const other=Object.assign(d.get('g-1'),{rev:2,byName:'Mustafa',draft:{ops:Object.assign({},OPS,{overlock:1}),by:'mustafa',byName:'Mustafa',at:NOW}});d.f.put('stitch_book/g-1',other);
    const r=await d.save({rev:1,ops:Object.assign({},OPS,{overlock:2})});
    s.eq('the second one is told who was quicker, nothing is overwritten, and this page has the newer rates',J([r.ok,r.code,r.p.who,d.get('g-1').draft.ops.overlock,d.a.run("stbBook().groups[0].ops.overlock")]),J([false,'stale','Mustafa',1,1]));
    d.f.st.beforeCommit=n=>{d.f.st.beforeCommit=null;d.f.put('stitch_book/g-1',Object.assign({},other,{rev:3}));};
    s.eq('also when it happens while the save is on its way',(await d.save({rev:2,ops:Object.assign({},OPS,{overlock:2})})).code,'stale');
  }
  {
    const d=await book(W);await d.save({add:{GP001:''}});
    const r=await d.save({id:'g-2',name:'Hoodies',add:{GP001:''}});
    s.eq('an article that got into another group meanwhile: refused, with the name of that group',J([r.ok,r.key,r.p,d.get('g-2')||null]),J([false,'sta.in_other',{code:'GP001',group:'Tees'},null]));
    d.f.st.beforeCommit=()=>{d.f.st.beforeCommit=null;d.f.put('stitch_book/g-8',{t:'group',name:'Shirts',draft:null,locked:[],rev:1});d.f.put('stitch_book/codes',{t:'codes',of:inn({GP001:'g-1',GP005:'g-8'}),open:'',rev:2});};
    const x=await d.save({id:'g-3',name:'Polos',add:{GP005:''}});
    s.eq('two people put it in two groups in the same second: one is refused',J([x.key,x.p.group,d.get('codes').of.GP005.length,d.get('g-3')||null]),J(['sta.in_other','Shirts',1,null]));
    s.eq('told once, the next save moves it: it is in one group only',J([(await d.save({id:'g-3',name:'Polos',add:{GP005:'g-8'}})).ok,d.get('codes').of,d.a.run('JSON.stringify(stbBook().of)')]),J([true,inn({GP001:'g-1',GP005:['g-8','g-3']}),J({GP001:'g-1',GP005:'g-3'})]));
    s.eq('taken out of a group: that is a move too',J([(await d.save({id:'g-3',rev:1,name:'Polos',drop:['GP005']})).ok,d.get('codes').of.GP005.map(x=>x.g),d.a.run('JSON.stringify(stbBook().of)')]),J([true,['g-8','g-3',''],J({GP001:'g-1'})]));
  }
  {
    const d=await book(OWNER);await d.save({add:{GP001:''}});
    d.f.put('stitch_book/codes',{t:'codes',of:inn({GP001:'g-1',GP002:'g-1'}),open:'',rev:2});
    s.eq('a lock is for what the owner saw: an article was added meanwhile',J([(await d.later('__lock','g-1')).code,d.get('g-1').locked.length]),'["stale",0]');
    s.eq('now he sees it, and locks',J([(await d.later('__lock','g-1')).ok,d.get('g-1').locked[0].codes]),'[true,["GP001","GP002"]]');
    await d.save({id:'g-2',name:'Half',ops:{overlock:5},add:{GP007:''}});
    s.eq('a missing rate cannot be locked',(await d.later('__lock','g-2')).key,'sta.no_full');
  }

  s.section('payments and corrections');
  {
    const d=await book(M),r=await d.later('stbEntry',pay());
    s.eq('saved with who and when',J([r.ok,d.get('pay-1')]),J([true,{t:'pay',day:DAY,paisa:500000,how:'cash',note:'week',by:'mustafa',byName:'Mustafa',at:NOW}]));
    s.eq('pressed twice is saved once',J([(await d.later('stbEntry',pay())).ok,d.get('pay-1').paisa,d.all()]),'[true,500000,1]');
    s.eq('the same form with another amount: not said to be saved, it says what is',J([(r=>[r.ok,r.code,r.key,r.p])(await d.later('stbEntry',pay({paisa:1}))),d.get('pay-1').paisa,d.all()]),J([[false,'was','sta.was',{rs:'Rs 5,000',day:'14 Dec'}],500000,1]));
    s.eq('taken back needs a reason, and keeps the payment',J([(await d.later('stbBack',pay(),' ')).key,(await d.later('stbBack',pay(),'wrong day')).ok,d.get('pay-1').paisa,d.get('pay-1').back.why]),J(['stc.no_why',true,500000,'wrong day']));
    s.eq('twice: told who did it',J([(r=>[r.key,r.p])(await d.later('stbBack',pay(),'x')),d.get('pay-1').back.why]),J([['sta.back_already',{who:'Mustafa'}],'wrong day']));
    s.eq('a wrong amount or day',J([(await d.later('stbEntry',pay({id:'pay-2',paisa:0}))).key,(await d.later('stbEntry',pay({id:'pay-2',day:'2026-12-15'}))).key,d.all()]),'["sta.no_amount","sta.no_day",1]');
    s.eq('Mustafa corrects nothing',(await d.later('stbEntry',pay({id:'adj-1',t:'adj',note:'x'}))).code,'forbidden');
    d.a.ctx.session=OWNER;await d.later('stbLoad');s.eq('an owner does, and sets the opening balance once',J([(await d.later('stbEntry',{id:'adj-1',t:'adj',day:DAY,paisa:-500,note:'x'})).ok,(await d.later('stbEntry',{id:'adj-2',t:'adj',open:true,day:DAY,paisa:0})).ok,(await d.later('stbEntry',{id:'adj-3',t:'adj',open:true,day:DAY,paisa:5})).key]),J([true,true,'sta.no_open_twice']));
    s.eq('the book names the opening balance, in the same save',J([d.get('codes').open,d.a.run('stbBook().open.id')]),'["adj-2","adj-2"]');
    await d.later('stbBack',{id:'adj-2',t:'adj'},'x');s.eq('taken back: the next one can be set',J([(await d.later('stbEntry',{id:'adj-4',t:'adj',open:true,day:DAY,paisa:7})).ok,d.a.run('stbBook().open.id')]),'[true,"adj-4"]');
    d.a.ctx.session=W;await d.later('stbLoad');s.eq('Waqas pays nobody and takes nothing back',J([(await d.later('stbEntry',pay({id:'pay-9'}))).code,(await d.later('stbBack',pay(),'x')).code]),'["forbidden","forbidden"]');
  }

  s.section('this page is old: the server decides');
  {
    const OPEN={t:'adj',open:true,day:DAY,paisa:100000,note:'',at:NOW,by:'ammar',byName:'Ammar'},named={t:'codes',of:{},open:'adj-0',rev:1};
    const d=await book(OWNER);d.f.put('stitch_book/adj-0',OPEN);d.f.put('stitch_book/codes',named);
    s.eq('a payment from before the opening balance that this page does not know: refused, with its day',J((r=>[r.key,r.p])(await d.later('stbEntry',pay({day:'2026-12-12'})))),J(['sta.no_before_open',{day:'14 Dec'}]));
    s.eq('a second opening balance: refused',(await d.later('stbEntry',{id:'adj-9',t:'adj',open:true,day:DAY,paisa:1})).key,'sta.no_open_twice');
    const e=await book(OWNER);e.f.st.beforeCommit=()=>{e.f.put('stitch_book/adj-0',OPEN);e.f.put('stitch_book/codes',named);};
    s.eq('two owners in the same second: one',J([(await e.later('stbEntry',{id:'adj-9',t:'adj',open:true,day:DAY,paisa:1})).key,e.get('adj-9')||null]),'["sta.no_open_twice",null]');
  }

  s.section('the accounts: only from the server, and not old');
  {
    const P=[live('PO-130',{stitch:[ev('in','sew',{S:60}),...both('sew',{S:10})]}),live('PO-131',{stitch:[ev('in','sew',{S:60}),...both('sew',{S:40})]})],n=d=>d.a.run('(stbMoney()||{pos:[]}).pos.length'),d=await kit(P,{who:'waqas'});d.a.ctx.session=M;
    s.eq('not read: no accounts',n(d),0);d.a.run('allPOs=allPOs.slice(0,1)');await d.later('stbRead');
    s.eq('read: every PO of the server, also when this page holds fewer, and the moment of it',J([n(d),d.a.run('stbMoney().at')]),J([2,NOW]));
    const r=d.f.st.reads.length;await d.later('stbRead');s.eq('again at once: nothing is read',d.f.st.reads.length,r);
    d.a.run('allPOs[0]=Object.assign({},allPOs[0],{stitch:allPOs[0].stitch.concat({id:"new",what:"stop"})})');await d.later('stbRead');s.ok('this page has a newer entry: read again',d.f.st.reads.length>r);d.a.run('allPOs=[]');
    const q=d.f.st.reads.length;d.a.run('stbMoney();_stb.at-=130000');await d.later('stbRead');s.ok('older than two minutes: read again',d.f.st.reads.length>q);
    d.f.st.cacheOnly=true;await d.later('stbRead',true);s.eq('only the device answered: no accounts, and it says so',J([n(d),d.a.run('stbWhy()')]),'[0,"no"]');
    d.f.st.cacheOnly=false;await d.later('stbRead',true);s.eq('the server again: back',J([n(d),d.a.run('stbWhy()')]),'[2,""]');
  }

  s.section('no internet, a lost answer, the server says no');
  {
    const d=await book(M);
    d.a.run('navigator.onLine=false');s.eq('the browser knows it is offline',J([(await d.later('stbEntry',pay())).key,d.all()]),'["sta.no_net",0]');d.a.run('navigator.onLine=true');
    d.f.st.offline=true;const t0=d.f.st.runs;s.eq('the connection is lost on the way: nobody knows if it is saved, and it says so',J((r=>[r.key,r.code])(await d.later('stbEntry',pay()))),'["sta.unsure","unsure"]');
    await d.later('stbLoad',true);s.ok('a read without the server: the old book stays, and it is said',d.call('stbFailed')&&d.a.run('!!stbBook()')&&d.f.st.runs>t0);d.f.st.offline=false;
    d.f.st.rejectPaths=['stitch_book/pay-1'];s.eq('the rules refuse it',J([(await d.later('stbEntry',pay())).key,d.all()]),'["sta.no_rule",0]');
    d.f.st.rejectPaths=[];s.ok('later the same one is saved',(await d.later('stbEntry',pay())).ok&&d.all()===1);
    const lose=()=>d.a.run("(()=>{const t=runTransaction;runTransaction=async(...a)=>{runTransaction=t;await t(...a);throw new Error('network error, no answer');};})()");
    lose();const a=await d.later('stbEntry',pay({id:'pay-5'})),b=await d.later('stbEntry',pay({id:'pay-5'}));s.eq('saved, but the answer was lost; pressed again: saved, and it is on this page',J([a.key,b.ok,d.a.run("stbBook().pays.map(p=>p.id).join()")]),'["sta.unsure",true,"pay-1,pay-5"]');
    lose();const g={id:'g-7',add:{GP007:''}};await d.save(g);s.eq('a new group the same way',J([(await d.save(g)).ok,d.a.run("stbBook().groups.map(x=>x.id+x.codes).join()")]),'[true,"g-7GP007"]');
  }

  s.section('who');
  for(const u of [...OTHERS,QA]){
    const d=await book(u,{'g-1':{t:'group',name:'Tees',draft:{ops:OPS,by:'waqas',at:1},locked:[],rev:1},codes:{t:'codes',of:inn({GP001:'g-1'}),open:'',rev:1}}),look=u===QA;
    const c=[await d.save({rev:1}),await d.later('stbEntry',pay()),await d.later('stbEntry',pay({t:'adj',note:'x'})),await d.later('stbBack',pay(),'x')].map(r=>r.code);
    s.eq(u.u+(look?' (the test login) looks':' reads nothing')+' and saves nothing',J([d.a.run('!!stbBook()'),d.f.st.reads.some(k=>/stitch_book/.test(k)),new Set(c).size===1&&c[0],d.all(),d.f.st.commitsFull.length]),J([look,look,'forbidden',2,0]));
  }
  {
    const d=await book(M,{'pay-1':Object.assign(pay(),{by:'mustafa',at:1})});d.a.run('__was=!!stbBook()');d.a.ctx.session=OTHERS[0];
    s.eq('another login on the same page: the book is gone from memory',J([d.a.run('__was'),d.a.run('!!stbBook()'),d.a.run('_stb.rows')]),'[true,false,null]');
  }
  return s;
};
