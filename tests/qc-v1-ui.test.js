/* QC flow v1, the shared base of the new screens (js/qc-v1-ui.js) and its hooks in js/qc-dept.js. Made-up data, a fake PIN server.
   Holds: the PIN is forgotten before every ask; a double click saves once; cancel / Escape save nothing; wrong then right; locked; offline; the test login;
   which role opens which screen; who is on the list; and that with the switch off every hook is today's code. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness.js'),domkit=require('./ph-dom.js');
const {fixture,makeStore,NOW}=require('./qc-dept-fixture.js');
const {suite}=harness;
const ROOT=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify,tick=(n)=>new Promise(r=>setTimeout(r,n||0));
class FixedDate extends Date{constructor(...a){if(a.length)super(...a);else super(NOW);}static now(){return NOW;}}
const L=u=>({uid:'u-'+u,u:u,name:u.charAt(0).toUpperCase()+u.slice(1),role:'worker',email:u+'@groovy.op'});
const STORE=()=>{const m={};return{getItem:k=>k in m?m[k]:null,setItem(k,v){m[k]=String(v);},removeItem(k){delete m[k];},clear(){Object.keys(m).forEach(k=>delete m[k]);},m};};

// on: the switch. ui: load the base at all. pins: {employeeId: pin}; srv: a fixed answer {status, body} | 'down' | a function.
function load(user,o){
  o=Object.assign({on:true,ui:true,pins:{}},o);
  const rnd=Math.random;let sd=0;Math.random=()=>(sd=(sd+0.1234567)%1);let fx;try{fx=fixture();}finally{Math.random=rnd;}   // the same lot ids in every page
  const st=makeStore(fx),toasts=[],posts=[],shown=[],hist=[],ss=STORE();
  const app=harness.loadApp({files:['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-i18n.js'],session:L(user),globals:Object.assign({},st.api,{
    Date:FixedDate,currentPage:'qc-dept',allPOs:[],localStorage:STORE(),sessionStorage:o.ss||ss,location:{hash:o.hash||''},history:{replaceState(a,b,u){hist.push(u);}},setInterval,clearInterval,setTimeout,clearTimeout,
    navigator:{onLine:true},auth:{currentUser:{getIdToken:async()=>'tok'}},USER_DEFS:[],showToast:(m,e)=>{toasts.push({m:String(m),e:e});}})});
  const ctx=app.ctx,dom=domkit.install(ctx);
  const mk=ctx.document.createElement;
  const grow=t=>{const n=mk(t);n.contains=x=>{for(let p=x;p;p=p.parentNode)if(p===n)return true;return false;};
    Object.defineProperty(n,'isConnected',{get(){return dom.body===n||(()=>{for(let p=n;p;p=p.parentNode)if(p===dom.body)return true;return false;})();}});return n;};
  ctx.document.createElement=grow;
  const ls={};ctx.document.addEventListener=(t,f)=>{(ls[t]=ls[t]||[]).push(f);};ctx.document.removeEventListener=(t,f)=>{ls[t]=(ls[t]||[]).filter(x=>x!==f);};
  ctx.console={warn(){},log(){},error(){}};
  ctx.fetch=async(url,q)=>{
    const b=JSON.parse(q.body);posts.push({action:b.action,employeeId:b.employeeId,ok:b.pin===o.pins[b.employeeId]});
    if(o.hold)await o.hold;
    const a=typeof o.srv==='function'?o.srv(posts.length):o.srv;
    if(a==='down')throw new Error('net');
    if(a)return{ok:false,status:a.status,json:async()=>a.body};
    return b.pin&&b.pin===o.pins[b.employeeId]?{ok:true,status:200,json:async()=>({ok:true,stamp:'stamp-'+posts.length,expiresAt:NOW+300000})}:{ok:false,status:401,json:async()=>({code:'wrong'})};
  };
  let f0=false;const run=f=>{let s=read(f);if(f==='js/qc-v1-write.js'&&o.on){if(!s.includes('const QCV1_ALL=false;'))throw new Error('the switch moved');s=s.replace('const QCV1_ALL=false;','const QCV1_ALL=true;');}
    if(f==='js/qc-dept.js'&&o.strip)s=s.split('\n').filter(l=>!/qcsOn==='function'&&qcsOn\(\)/.test(l)).join('\n');
    if(f==='js/qc-v1-ui.js'&&o.limits)s=s.replace('const QCS_LIMIT_MS=30000,QCS_CHECK_MS=15000,QCS_GONE_MS=120000;',()=>{f0=true;return'const QCS_LIMIT_MS='+o.limits[0]+',QCS_CHECK_MS='+o.limits[1]+',QCS_GONE_MS='+o.limits[2]+';';});
    if(f==='js/qc-v1-ui.js'&&o.limits&&!f0)throw new Error('the time limits moved');
    vm.runInContext(s,ctx,{filename:f});};
  ['js/qc-shared.js','js/qc-confirms.js','js/vendor-pass.js','js/ph-qc-write.js','js/qc-write.js','js/qc-flow.js','js/qc-v1-write.js','js/qc-v1-pin.js'].forEach(run);
  ctx.window.showPage=function(id){shown.push(id);ctx.currentPage=id;if(id==='qc-dept')ctx.qcdRenderPage(dom.main);return'shown';};
  run('js/qc-dept.js');
  if(o.ui)run('js/qc-v1-ui.js');
  const key=k=>{const e={key:k,prevented:false,preventDefault(){this.prevented=true;},stopPropagation(){}};(ls.keydown||[]).slice().forEach(f=>f(e));return e;};
  const btns=t=>dom.all(dom.body,n=>n.tagName==='BUTTON'&&n.textContent===t);
  const R=c=>app.run(c);
  return{ctx,dom,R,toasts,posts,shown,hist,ss,st,ls,key,btns,o,type:s=>String(s).split('').forEach(key),
    press:t=>{const b=btns(t)[0];if(!b)throw new Error('no button "'+t+'" in: '+dom.body.textContent.slice(0,300));if(!b.disabled)dom.click(b);return b;},
    text:()=>dom.body.textContent,box:()=>dom.byClass(dom.body,'qcs-pin').length,cls:c=>dom.byClass(dom.body,c),
    open(){dom.main.textContent='';ctx.qcdRenderPage(dom.main);},
    // a save button on the page: runs counts the writer's calls and the pin each got
    saver(x){const s={runs:[],done:0,fails:[]};ctx.__s=s;
      ctx.__run=async pin=>{s.runs.push(pin?pin.employeeId+':'+pin.stamp:'no pin');if(x&&x.throws)throw new Error('boom');if(x&&x.wait)await x.wait;return x&&x.res||{ok:true};};
      R("var __b=qcsBtn('Save it',{big:true});document.getElementById('main-content').appendChild(qcsSaveRow(__b,'k'));__b.addEventListener('click',function(){__p=qcsSave({btn:__b,key:'k',label:'To save bundle 5',run:__run,done:function(){__s.done++;},fail:function(r){__s.fails.push(r.code);}});});var __p;");
      s.btn=R('__b');return s;}
  };
}
const until=async(f,what)=>{for(let i=0;i<200;i++){if(f())return true;await tick(2);}throw new Error('waited too long for '+what);};

module.exports=async function(){
  const s=suite('qc-v1-ui'),eq0=s.eq.bind(s);
  s.eq=(n,a,b)=>eq0(n,a===undefined?a:J(a),b===undefined?b:J(b));   // compared as text: arrays and sandbox values are never the same object
  const src=read('js/qc-v1-ui.js');

  s.section('roles and screens');
  {
    const a=load('ammar');const role=u=>a.R('qcsRole('+J(u)+')');
    s.eq('checkers',[role('haris'),role('qcteam')],['checker','checker']);
    s.eq('packing: the station and the login whose only person packs',[role('packing'),role('faizan')],['packer','packer']);
    s.eq('managers, owners, the test login, a stranger',[role('shahmeer'),role('mustafa'),role('afnan'),role('ammar'),role('claude'),role('saim'),role('')],['manager','opsmgr','owner','owner','viewer',null,null]);
    const menu=u=>a.R('qcsMenu('+J(u)+')').join(' ');
    s.eq('checker menu, in order',menu('qcteam'),'ck-home station ck-recv ck-sort ck-rework older po');
    s.eq('a checker\'s own login needs a PIN, so it has the sign-in too',menu('haris'),menu('qcteam'));
    s.eq('packing menu',menu('packing'),'pk-home station');
    s.eq('manager, ops manager and owner menu (the supplier claims: the QC side for the manager and the Operations Manager, the owner side for an owner)',[menu('shahmeer'),menu('mustafa'),menu('ammar')],['mg-home mg-claims older po','mg-home mg-claims older po','mg-home ow-claims older po']);
    s.eq('the test login sees all 18 (the three claim screens came with the supplier claims)',a.R('qcsMenu("claude")').length,18);
    const can=(u,id)=>a.R('qcsCanOpen('+J(id)+','+J(u)+')');
    s.ok('each role opens only its own screens',can('qcteam','ck-bundle')&&!can('qcteam','mg-short')&&!can('qcteam','pk-stn')&&can('packing','pk-bstock')&&!can('packing','po')&&can('ammar','mg-pins')&&!can('shahmeer','ck-sort')&&!can('shahmeer','station'));
    const names=u=>a.R('qcsPeople('+J(u)+')').map(p=>p.name);
    s.ok('the PIN list has people, and Fawad is not one of them',names('qcteam').length>=3&&names('packing').length>=2&&!['qcteam','haris','shahmeer','packing','faizan'].some(u=>names(u).some(n=>/fawad/i.test(n))),J(names('qcteam')));
    s.ok('no person is named in the shell\'s code',!/'(haris|qcteam|faizan|shahmeer|mustafa|ammar|afnan|claude)'/.test(src));
    s.ok('no em dash in the text or the styles',!/\u2014/.test(src+read('css/qc-v1.css')));
  }

  s.section('routing');
  {
    const a=load('qcteam');a.open();
    s.ok('opens on the role\'s home, with a menu',/Work for you now/.test(a.text())&&a.cls('qcs-tab').length===7);
    s.ok('a screen nobody built says so, never blank',/Not ready yet/.test(a.text()));
    a.R("qcsGo('ck-bundle','PO-366/B-05')");
    s.eq('the address keeps the screen and its argument',a.hist[a.hist.length-1],'/#qc/ck-bundle/PO-366%2FB-05');
    s.eq('and reads back',a.R("_qcsParse('#qc/ck-bundle/PO-366%2FB-05')"),{id:'ck-bundle',arg:'PO-366/B-05'});
    s.eq('the old PO address still works',a.R("_qcsParse('#qc/PO-366')"),{id:'po',arg:'PO-366'});
    s.eq('the parent is the lit menu item',a.cls('qcs-tab').filter(b=>b.getAttribute('aria-current')).map(b=>b.textContent),['Bundles in']);
    a.R('qcsBack()');s.ok('back',a.R("qcsHere('ck-home')"));
    a.R("qcsGo('mg-pins')");s.ok('not allowed: a sentence and a way home',/not part of your work/.test(a.text())&&a.btns('Go to Work for you now').length===1);
    a.R("qcsGo('nope')");s.ok('unknown: a sentence and a way home',/does not exist/.test(a.text())&&a.btns('Go to Work for you now').length===1);
    a.press('Go to Work for you now');s.ok('home again',a.R("qcsHere('ck-home')"));
    a.R("qcdOpenPO('PO-366')");s.ok('a bell\'s PO opens the new PO screen',a.R("qcsHere('po')"));
    a.R("qcdSetTab('disposition')");s.ok('the old sort tab opens Sort',a.R("qcsHere('ck-sort')"));
    a.R("qcsRegister({id:'ck-home',render:function(h,x){throw new Error('bad draw');}});qcsGo('ck-home')");
    s.ok('a screen that throws says so and offers a retry',/could not be drawn/.test(a.text())&&a.btns('Try again').length===1);
    const m=load('shahmeer');m.open();m.R("qcdOpenPO('PO-367',{close:true})");s.ok('the manager\'s close bell opens the short count',m.R("qcsHere('mg-short')&&_qcs.arg==='PO-367'"));
    const b=load('shahmeer',{hash:'#qc/mg-pins'});b.ctx.currentPage='';b.ctx.window.showPage('dashboard');
    s.ok('a reload comes back to the screen, not the dashboard',b.R("currentPage==='qc-dept'&&qcsHere('mg-pins')"));
    b.ctx.window.showPage('dashboard');s.eq('once only',b.ctx.currentPage,'dashboard');
  }

  s.section('data');
  {
    const a=load('qcteam');a.open();
    s.eq('before the reads: loading, no rows',[a.R('qcsData().state'),a.R('qcsData().rows.length')],['loading',0]);
    await until(()=>a.R('qcsData().state')==='ok','the reads');
    s.eq('a PO row',a.R("(function(r){return[r.cut,r.recv,r.left,r.group,r.closed];})(qcsData().get('PO-367'))"),[120,84,36,'receiving',false]);
    s.ok('the due date has a sentence',/^(Due|Late: was due|No due date)/.test(a.R("qcsDueText(qcsData().get('PO-367').due)")));
    s.eq('no lot, no due date',a.R("qcsDueText(qcsData().get('PO-368').due)"),'No due date until the first lot arrives.');
    await until(()=>a.R("qcsPo('PO-367').tickets.state")!=='loading','tickets');
    s.eq('one PO',a.R("(function(p){return[p.state,p.live.length,p.rc.received!==undefined||p.rc.ok];})(qcsPo('PO-367'))"),['ok',1,true]);
    s.eq('a PO that is not there is an error, not zero',a.R("qcsPo('PO-999').state"),'error');
  }

  s.section('saving: the PIN');
  {
    const ids=load('ammar').R("qcsPeople('qcteam').map(function(p){return p.employeeId;})");
    const names=load('ammar').R("qcsPeople('qcteam').map(function(p){return p.name;})");
    const PINS={};ids.forEach((id,i)=>{PINS[id]='12'+(34+i);});
    const fresh=(o)=>{const a=load('qcteam',Object.assign({pins:PINS},o));a.open();return a;};
    const nm=(a,i)=>{if(a.btns(names[i||0]).length)a.press(names[i||0]);};   // review 7, C3: every save starts at the names
    {
      const a=fresh(),v=a.saver();
      s.ok('nobody yet: the row says the PIN comes with the save',/You type your PIN when you save\./.test(a.text()));
      a.dom.click(v.btn);a.dom.click(v.btn);await until(a.box,'the box');a.dom.click(v.btn);
      s.eq('a double click opens one box',a.box(),1);
      s.ok('the name comes first, no keypad yet',/Who is saving\?/.test(a.text())&&a.cls('qcs-pinpad').length===0);
      a.press(names[0]);
      a.type('9999');s.ok('the digits are never in the page',!/9999/.test(a.text())&&!/9999/.test(domkit.toHtml(a.dom.body))&&a.cls('qcs-dots')[0].children.length===4);
      a.key('Backspace');s.eq('Backspace',a.cls('qcs-dots')[0].children.length,3);a.type('9');
      a.key('Enter');await until(()=>/Wrong PIN/.test(a.text()),'wrong');
      s.ok('wrong: the box stays, goes back to the names (review 7, C3), and nothing ran',a.box()===1&&/Who is saving\?/.test(a.text())&&a.cls('qcs-dots').length===0&&v.runs.length===0);
      a.press(names[0]);a.type('1234');a.press('Check PIN');await until(()=>v.done,'done');
      s.eq('right: saved once, as that person',v.runs.map(x=>x.split(':')[0]),[ids[0]]);
      s.ok('the box is gone and the toast came',a.box()===0&&a.toasts.some(t=>t.m==='Saved.'));
      s.ok('only the person is remembered, not the PIN check',!/stamp/.test(J(a.ss.m)));
      s.ok('no PIN in storage',!/1234/.test(J(a.ss.m)));
      const v2=a.saver();s.ok('the row now names the person',a.text().indexOf('Saving as '+names[0]+'.')>-1);
      a.dom.click(v2.btn);await until(a.box,'second box');
      s.ok('the PIN is asked again, from the names: the last person is not kept (review 7, C3)',/Who is saving\?/.test(a.text())&&a.cls('qcs-pinpad').length===0&&v2.runs.length===0);
      a.press(names[0]);a.dom.click(a.cls('qcs-pinwho')[0].children.filter(n=>n.tagName==='BUTTON')[0]);
      s.ok('"Not you?" on the keypad goes back to the names',/Who is saving\?/.test(a.text()));
      a.press(names[1]);a.type('1235');a.key('Enter');await until(()=>v2.done,'done 2');
      s.eq('the other person saved',v2.runs[0].split(':')[0],ids[1]);
      a.R("session.u='haris'");s.eq('another login: nobody is working',a.R('qcsWho()'),null);
    }
    {
      // Ammar's rule: the server is asked at EVERY save, also seconds after a right PIN of the same person
      const a=fresh();a.R('_qcsSetWho('+J(ids[0])+')');
      for(let i=1;i<4;i++){const w=a.saver();a.dom.click(w.btn);await until(a.box,'box '+i);s.eq('save '+i+': nothing runs before the PIN',w.runs.length,0);nm(a);a.type('1234');a.key('Enter');await until(()=>w.done,'save '+i);s.eq('save '+i+': the server was asked',a.posts.length,i);}
      const wr=a.saver();a.dom.click(wr.btn);await until(a.box,'box');nm(a);a.type('9998');a.key('Enter');await until(()=>/Wrong PIN/.test(a.text()),'wrong');
      s.ok('a wrong PIN right after a right one saves nothing',wr.runs.length===0);s.ok('the wrong-try rule is the real one',/6 wrong tries in 15 minutes lock it for 15 minutes, also with right ones in between/.test(a.text()));a.key('Escape');await tick(5);a.posts.length=0;a.toasts.length=0;
      const v=a.saver();a.dom.click(v.btn);await until(a.box,'box');
      a.key('Escape');await tick(5);
      s.eq('Escape: no box, no request, no save, no complaint',[a.box(),a.posts.length,v.runs.length,v.fails.length,a.cls('qcs-alert').length],[0,0,0,0,0]);
      s.ok('and the button is back',v.btn.disabled===false&&v.btn.textContent==='Save it');
      a.dom.click(v.btn);await until(a.box,'box');nm(a);a.type('1234');a.press('Cancel');await tick(5);
      s.eq('Cancel saves nothing',[a.box(),a.posts.length,v.runs.length],[0,0,0]);
    }
    {
      let go;const a=fresh({hold:new Promise(r=>{go=r;})});a.R('_qcsSetWho('+J(ids[0])+')');const v=a.saver();
      a.dom.click(v.btn);await until(a.box,'box');nm(a);a.type('1234');a.key('Enter');await until(()=>a.posts.length,'request');
      s.ok('it says Checking while the server answers',/Checking…/.test(a.text()));
      a.key('Escape');go();await tick(10);
      s.eq('cancelled while checking: nothing is saved, even with a right PIN',[v.runs.length,a.box()],[0,0]);
    }
    {
      let go;const a=fresh({hold:new Promise(r=>{go=r;})});a.R('_qcsSetWho('+J(ids[0])+')');const v=a.saver();
      a.dom.click(v.btn);await until(a.box,'box');nm(a);a.type('1234');a.key('Enter');await until(()=>a.posts.length,'request');
      a.R("session=Object.assign({},session,{u:'packing'})");go();await tick(10);
      s.eq('the login changed under the box: nothing is saved',[v.runs.length,a.box()],[0,0]);
    }
    for(const [name,srv,re] of [['a timed lock: until when',{status:423,body:{code:'locked',until:1}},/locked for 15 minutes\..* It opens by itself at \d\d:\d\d at the latest\./],['tries left',{status:401,body:{code:'wrong',triesLeft:3}},/Wrong PIN\. 3 tries left before it locks\./],['the last try',{status:401,body:{code:'wrong',triesLeft:1}},/Wrong PIN\. 1 try left before it locks\./],['a timed lock with its end time',{status:423,body:{code:'locked',until:Date.now()+600000,lockedUntil:Date.now()+600000}},/locked for 15 minutes\..* It opens by itself at \d\d:\d\d\. Someone else/],['locked',{status:423,body:{code:'locked'}},/locked after too many wrong tries\. Ask the QC manager/],['no PIN',{status:409,body:{code:'no_pin'}},/No PIN is set .* Ask the QC manager/],
      ['too many tries',{status:429,body:{}},/Wait a minute/],['network down','down',/No connection\..*type your PIN again/]]){
      const a=fresh({srv:srv});a.R('_qcsSetWho('+J(ids[0])+')');const v=a.saver();
      a.dom.click(v.btn);await until(a.box,'box');nm(a);a.type('1234');a.key('Enter');await until(()=>re.test(a.text()),name);
      s.ok(name+': a sentence with the next step, box open, nothing saved',a.box()===1&&v.runs.length===0&&a.cls('qcs-pinmsg')[0].getAttribute('role')==='alert');
      a.key('Escape');await tick(3);
    }
  }

  s.section('saving: refusals and results');
  {
    const a=load('qcteam');a.open();a.ctx.navigator.onLine=false;const v=a.saver();a.dom.click(v.btn);await tick(5);
    s.ok('offline: refused before the PIN, next to the button',a.box()===0&&v.runs.length===0&&/No connection\. Nothing was saved\./.test(a.cls('qcs-say')[0].textContent)&&a.cls('qcs-alert').some(n=>n.getAttribute('role')==='alert'));
    const q=load('claude');q.open();const w=q.saver();q.dom.click(w.btn);await tick(5);
    s.ok('the test login: refused plainly',w.runs.length===0&&/looks only/.test(q.text())&&/Look only/.test(q.text()));
    const m=load('shahmeer');m.open();const g=m.saver();m.dom.click(g.btn);await until(()=>g.done,'manager save');
    s.eq('a manager\'s own login: no PIN, pin is undefined',[g.runs,m.posts.length],[['no pin'],0]);
    const t=m.saver({throws:true});m.dom.click(t.btn);await until(()=>t.fails.length,'throw');
    s.ok('a writer that throws: not known, never "Not saved", and the button works again',/It is not known if this was saved\. The save stopped: boom\. Saving it again is safe\./.test(m.text())&&!/Not saved\. The save/.test(m.text())&&t.btn.disabled===false&&t.done===0);
    const f=m.saver({res:{ok:false,code:'refused',error:'The count is over the cut.'}});m.dom.click(f.btn);await until(()=>f.fails.length,'refusal');
    s.ok('a refusal shows its sentence and no success',/Not saved\. The count is over the cut\./.test(m.text())&&f.done===0);
    let go;const d=m.saver({wait:new Promise(r=>{go=r;})}),e=m.saver();   // two buttons, one save at a time
    d.btn&&m.dom.click(e.btn);await until(()=>e.done,'e');go();
  }

  s.section('saving: saved, refused, or not known');
  {
    // a manager's login (no PIN). srv.a: what the server answers to the question; res: what the writer answers
    const mk=(o)=>{const a=load('shahmeer',Object.assign({limits:[40,40,120000]},o));a.open();const c=a.ctx;c.__srv=o&&o.srv||{asked:[]};c.__srv.asked=[];c.__w={runs:0,done:0,saved:0,held:[],res:{ok:false,code:'failed',error:'Could not save (net).'}};
      a.R("qcsCheck('t',async function(d){__srv.asked.push(d);if(__srv.wait)await __srv.wait;if(__srv.a==='down')throw new Error('net');return __srv.a;});"
        +"function __row(){__b=qcsBtn('Save it',{big:true});document.getElementById('main-content').appendChild(qcsSaveRow(__b,'k'));__b.addEventListener('click',function(){qcsSave({btn:__b,key:'k',label:'x',check:{kind:'t',id:7},run:function(){__w.runs++;return __w.run?__w.run():Promise.resolve(__w.res);},saved:function(){__w.saved++;},done:function(){__w.held.push(_qcs.saving);__w.done++;},toast:function(r){return r.already?'It was there.':'New.';}});});}var __b;__row();");
      a.w=c.__w;a.srv=c.__srv;a.save=()=>a.dom.click(a.R('__b'));a.idle=()=>until(()=>!a.R('_qcs.saving'),'the save to end');return a;};
    let a=mk();a.srv.a={saved:true};a.save();await until(()=>a.w.done,'done');await a.idle();
    s.ok('the answer is lost but it is there: told as saved, run once',a.w.runs===1&&a.w.saved===1&&a.toasts.some(t=>t.m==='It was there.')&&!/not known|Not saved/.test(a.text()));
    s.eq('the question carries the start of the save and the login, no PIN',Object.keys(a.srv.asked[0]).sort(),['emp','id','kind','local','name','since','u']);
    s.eq('saving is held until done has run',a.w.held,[true]);

    a=mk();a.srv.a={saved:false};a.save();await until(()=>/Not saved/.test(a.text()),'the refusal');await a.idle();
    s.ok('the server does not have it: Not saved, and it may be saved again',/The server was asked and it is not there/.test(a.text())&&!a.btns('Check again').length);
    a.w.res={ok:true};a.save();await until(()=>a.w.done,'the second save');s.eq('the second press runs',a.w.runs,2);

    a=mk();a.srv.a='down';a.save();await until(()=>a.btns('Check again').length,'not known');await a.idle();
    s.ok('not known: said so, never "Not saved"',/It is not known if this was saved/.test(a.text())&&!/Not saved/.test(a.text()));
    a.save();await tick(5);await a.idle();s.eq('a second press does not run the writer',a.w.runs,1);
    const ss=a.ss,keep=J(ss.m);s.ok('kept for a reload, without a PIN or stamp',/"kind":"t"/.test(ss.m.grvy_qcs_unsure)&&!/stamp|pin/i.test(ss.m.grvy_qcs_unsure),keep);
    a.ctx.navigator.onLine=false;a.press('Check again');await tick(5);s.eq('offline: it does not ask',a.srv.asked.length,1);a.ctx.navigator.onLine=true;
    a.press('Check again');await tick(5);await a.idle();s.ok('still down: still not known, still locked',a.srv.asked.length===2&&a.btns('Check again').length===1);
    a.srv.a={saved:true};a.press('Check again');await until(()=>a.w.done,'done');await a.idle();s.ok('then it is there: done, once, and the lock is gone',a.w.runs===1&&!a.R("_qcsUnsure('k')"));

    const b=mk({ss});ss.m.grvy_qcs_unsure=JSON.parse(keep).grvy_qcs_unsure;b.R('__row()');
    s.ok('after a reload the row still says it, with the way out',b.btns('Check again').length===1);b.save();await tick(5);s.eq('and is still locked',b.w.runs,0);
    b.srv.a={saved:false};b.press('Check again');await until(()=>/Not saved/.test(b.text()),'the answer');await b.idle();b.w.res={ok:true};b.save();await until(()=>b.w.runs===1,'the save');s.ok('the check opens it',true);
    await b.idle();

    let go;a=mk();a.w.run=()=>new Promise(r=>{go=r;});a.srv.a={saved:false};a.save();await until(()=>a.btns('Check again').length,'the limit');await a.idle();
    s.ok('no answer in time: the page is free, the save stays locked while the first try may still arrive',!a.R('_qcs.saving')&&a.R("qcsGo('mg-home')")===true&&!!a.R("_qcsUnsure('k')"));
    go({ok:true});await until(()=>a.w.done,'the late answer');s.ok('the late answer is told as saved and unlocks',a.toasts.some(t=>t.m==='New.')&&!a.R("_qcsUnsure('k')"));
    a=mk();a.w.run=()=>new Promise(r=>{go=r;});a.srv.a={saved:false};a.save();await until(()=>a.btns('Check again').length,'the limit');await a.idle();go({ok:false,code:'refused',error:'Over the cut.'});await until(()=>!a.R("_qcsUnsure('k')"),'the late refusal');s.eq('a late refusal is kept for the row',a.R('_qcs.errs.k'),'Not saved. Over the cut.');
    a=mk({limits:[20,40,0]});a.w.run=()=>new Promise(()=>{});a.srv.a={saved:false};a.save();await until(()=>/Not saved/.test(a.text()),'the end');s.ok('a try that never ends is given up once the server says it is not there',!a.R("_qcsUnsure('k')"));
    a=mk();a.w.run=()=>new Promise(()=>{});a.srv.wait=new Promise(()=>{});a.save();await until(()=>a.btns('Check again').length,'both limits');await a.idle();s.ok('a question that hangs has a limit too',true);
    a=mk();a.R('qcv1ClockReady=function(){return new Promise(function(r){__tick=r;});};');a.save();await until(()=>/Nothing was saved/.test(a.text()),'the clock limit');a.R('__tick()');await tick(5);
    s.eq('the clock never came: nothing ran, also not later',a.w.runs,0);

    a=mk();a.w.res={ok:true,already:true};a.srv.a={saved:false,text:'It was taken back.'};a.save();await until(()=>/It was taken back/.test(a.text()),'gone');await a.idle();
    s.ok('"already saved" of a save that was taken back is not a success',a.w.done===0&&/Nothing was saved now/.test(a.text()));
    a.srv.a={saved:true};a.save();await until(()=>a.w.done,'done');s.ok('and one that stands is',a.toasts.some(t=>t.m==='It was there.'));
    a=mk();a.w.res={ok:false,code:'refused',error:'Over the cut.'};a.save();await until(()=>/Not saved\. Over the cut/.test(a.text()),'refused');s.eq('a refusal asks nothing',a.srv.asked.length,0);

    a=mk();a.R("var D={};__o1=qcsOp(D,[1]);__o2=qcsOp(D,[1]);__o3=qcsOp(D,[2])");s.ok('the id of a save: kept for the same contents, new for others',a.R('__o1===__o2&&__o3!==__o1&&__o3.rand!==__o1.rand'));

    // the ear on the toast writers
    const ear=async(code,x)=>{const e=load('shahmeer');e.open();e.ctx.__r=null;e.R("qcsEar(async function(){"+code+"},{ok:/^(STN-\\d+) (was already )?booked/,already:/already/}).then(function(r){__r=r;})");await until(()=>e.ctx.__r,'the ear');return[e.ctx.__r,e];};
    let [r,e]=await ear("showToast('STN-7 booked ok');");s.ok('booked',r.ok&&!r.already&&r.m[1]==='STN-7');
    [r]=await ear("showToast('STN-7 was already booked, nothing more');");s.ok('already booked counts as saved',r.ok&&r.already&&r.m[1]==='STN-7');
    [r]=await ear("showToast('Error: net',true);");s.eq('an Error is not a refusal',[r.ok,r.code],[false,'failed']);
    [r]=await ear("showToast('The connection dropped or the server was busy, so it is not certain this was saved. Check the list, then press Save again if it is not there.',true);");s.eq('the writers\' own busy sentence is not a refusal',[r.ok,r.code],[false,'failed']);
    [r]=await ear("showToast('Only 3 are ready.',true);");s.eq('a refusal is',[r.ok,r.code,r.error],[false,'refused','Only 3 are ready.']);
    [r,e]=await ear("showToast('hello');");s.ok('silence is unclear, other toasts pass, and the toast is put back',r.code==='unclear'&&e.toasts.some(t=>t.m==='hello')&&e.R('_qcsEar')===null);
    e=load('shahmeer');e.open();e.ctx.__r=null;e.R("qcsEar(function(){return new Promise(function(){});},{ok:/^a/});_qcsEar.off();qcsEar(async function(){showToast('a');},{ok:/^a/}).then(function(r){__r=r;})");await until(()=>e.ctx.__r,'two');s.eq('while an older writer still runs, a toast proves nothing',e.ctx.__r.code,'unclear');

    for(const f of ['checker','manager','po','packing','receive']){const t=read('js/qc-v1-'+f+'.js');let i=-1;const bad=[];while((i=t.indexOf('qcsSave({',i+1))>-1||false){let d=0,j=i+8;for(;j<t.length;j++){if(t[j]==='{')d++;if(t[j]==='}'&&--d===0)break;}const c=t.slice(i,j);if(!/\bcheck:/.test(c)&&!/PinAdmin|qcv1RecvCount/.test(c))bad.push(c.slice(0,80));}
      s.eq(f+': every save says how to ask the server about it',bad,[]);}
  }

  s.section('station sign-in, faults, drafts, repaint');
  {
    const ids=load('ammar').R("qcsPeople('qcteam').map(function(p){return p.employeeId;})"),pins={};pins[ids[0]]='4321';
    const a=load('qcteam',{pins});a.open();a.R("qcsGo('station')");
    s.ok('the station screen',/Nobody is working on this station/.test(a.text())&&/Every save still asks for the PIN/.test(a.text()));
    a.press('Type your PIN اپنا پن لکھیں');await until(a.box,'box');a.press(a.R('qcsPeople()[0].name'));a.type('4321');a.key('Enter');
    await until(()=>/is working now$/.test((a.cls('qcs-pinwho')[0]||{textContent:''}).textContent)&&!a.box(),'signed in');
    s.eq('it only remembers who: no stamp is kept',[a.R('qcsWho().employeeId'),/stamp/.test(J(a.ss.m))],[ids[0],false]);
    a.press('Change person بندہ بدلیں');s.eq('change person clears it',a.R('qcsWho()'),null);
    a.ss.clear();

    a.R("var __f=qcsFaultPicker({});document.getElementById('main-content').appendChild(__f.el);");
    const opts=a.dom.all(a.R('__f.el'),n=>n.tagName==='OPTION').map(n=>n.value);
    s.eq('every fault type of the flow, no other',opts.slice(1),a.R('Array.from(QCF_FAULT_TYPES)'));
    s.ok('nothing chosen is not a value',a.R('__f.value()')===null&&a.R('__f.check()')===false);
    a.R("__f2=qcsFaultPicker({value:{type:'other',text:'ab'}})");s.ok('Other with 2 characters is refused, with the rule in words',a.R('__f2.check()')===false&&/3 to 60 characters/.test(a.R('__f2.el').textContent)&&a.R('__f2.value()')===null);
    s.eq('Other with a text',a.R("qcsFaultPicker({value:{type:'other',text:'oil mark'}}).value()"),a.R("qcfFaultNormalize({type:'other',text:'oil mark'}).value"));
    s.ok('a plain type',a.R("qcsFaultPicker({value:'fabric'}).value()")!==null);
    a.R("qcsDraft('x',{n:1}).n=5");s.eq('a draft stays',a.R("qcsDraft('x',{n:1}).n"),5);a.R("qcsDraftClear('x')");s.eq('until it is cleared',a.R("qcsDraft('x',{n:1}).n"),1);

    a.R("var __n=0;qcsRegister({id:'ck-recv',draft:true,render:function(h){__n++;const i=qcsInput({value:''});i.id='typed';h.appendChild(i);}});qcsGo('ck-recv')");
    const n0=a.R('__n');a.R("document.getElementById('typed').focus()");
    s.ok('a live update waits while a field has the focus',a.R('qcdLiveRepaint()')===false&&a.R('__n')===n0);
    a.ctx.document.__active=null;s.ok('and draws when it has not',a.R('qcdLiveRepaint()')!==false&&a.R('__n')===n0+1);
    a.R("__d=qcsDialog({title:'Sure?',body:qcsEl('p','','text')})");s.ok('or while a dialog is open',a.R('qcdLiveRepaint()')===false);
    a.key('Escape');s.eq('Escape closes the dialog',a.cls('qcs-ov').length,0);
  }

  s.section('with the switch off it is today\'s department');
  {
    const tree=async o=>{const a=load(o.u,o);a.open();await tick(30);const out=[domkit.toHtml(a.dom.body)];
      for(const c of ["qcdSetTab('older')","qcdSetTab('live')","qcdOpenPO('PO-367')","qcdLiveRepaint()","qcdBack()","qcdHostsPage('packing')","qcdAliasPrepare('barcode')","qcdPaintTabs()","qcdPaintBody()","_qcdRepaintDetail()","_qcdRepaintLive()"]){let r;try{r=a.R(c);}catch(e){r='threw '+e.message;}await tick(5);out.push(c+' '+J(r===undefined?null:typeof r==='object'?'obj':r));out.push(domkit.toHtml(a.dom.body));}
      out.push(J(a.hist),J(a.st.log.reads),J(a.st.log.writes),J(a.ss.m));return{a,out};};
    for(const u of ['shahmeer','ammar','haris']){
      const now=await tree({u,on:false}),was=await tree({u,on:false,ui:false,strip:true});
      const i=now.out.findIndex((x,k)=>x!==was.out[k]);
      s.ok(u+': same page, answers, address, reads and storage as without the new files',i<0&&now.out.length===was.out.length,i<0?'':'step '+i+': '+now.out[i].slice(0,200));
      s.ok(u+': none of the new DOM',!/qcs-/.test(now.out.join('')));
    }
    const off=load('shahmeer',{on:false,hash:'#qc/mg-pins'});off.ctx.currentPage='';
    s.eq('showPage passes through untouched',[off.ctx.window.showPage('dashboard'),off.ctx.currentPage,off.shown.join()],['shown','dashboard','dashboard']);
    const hooks=read('js/qc-dept.js').split('\n').filter(l=>/qcs[A-Z]\w*\(/.test(l));
    s.ok('every hook in qc-dept.js asks qcsOn() behind a typeof, on its own line',hooks.length===12&&hooks.every(l=>l.trim().indexOf("if(typeof qcsOn==='function'&&qcsOn())")===0),String(hooks.length));
  }

  s.section('registered once');
  {
    const html=read('index.html'),sw=read('sw.js'),at=f=>html.indexOf('<script src="/js/'+f+'.js');
    const fs5=['qc-v1-ui','qc-v1-checker','qc-v1-manager','qc-v1-packing','qc-v1-po'];
    s.ok('index.html: after the PIN client, in order',fs5.every((f,i)=>at(f)>at(i?fs5[i-1]:'qc-flow-recv')&&html.split('/js/'+f+'.js').length===2)&&at('qc-flow-recv')>at('qc-v1-pin'));
    s.ok('sw.js and the stylesheet',fs5.every(f=>sw.includes("'/js/"+f+".js'"))&&sw.includes("'/css/qc-v1.css'")&&html.includes('/css/qc-v1.css?v='));
    const css=read('css/qc-v1.css').replace(/\/\*[\s\S]*?\*\//g,'');
    const sels=[];css.replace(/([^{}]+)\{/g,(m,x)=>{x=x.trim();if(x&&!x.startsWith('@')&&!/^(from|to|[\d.%,\s]+)$/.test(x))sels.push(x);});
    const loose=sels.filter(x=>!/\.qcs\b|\.qcs-/.test(x));
    s.eq('every rule is under .qcs',loose,[]);
    const cls=new Set();css.replace(/\.([a-zA-Z][\w-]*)(?=[^{}]*\{)/g,(m,c)=>{cls.add(c);});
    s.eq('every class is ours',[...cls].filter(c=>c!=='qcs'&&c.indexOf('qcs-')!==0),[]);
  }
  return s;
};
module.exports.load=load;module.exports.until=until;
