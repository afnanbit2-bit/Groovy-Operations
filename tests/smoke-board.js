#!/usr/bin/env node
/* ─────────────────────────────────────────────────────────────────────────
   The Board smoke test.  `node tests/smoke-board.js`

   WHY THIS EXISTS. The calendar shipped FROZEN: clicking it locked the tab
   for ~17 seconds until the stack overflowed. js/theboard.js declared the
   pure filter `function tbCalFilter(items,o)` and later assigned the
   dropdown handler to `window.tbCalFilter` — and in a browser a classic
   script's top-level function IS that window property, so the handler
   replaced the filter and the calendar recursed into its own repaint.
   5,466 logic assertions stayed green, because the node harness gives each
   script its own `window`, and the layout probe renders the calendar in
   node before serving it.

   So this serves the REAL index.html shell and the real scripts in real
   Chromium, swaps only the Firebase module for an in-memory Firestore
   (seeded with the Winter Drop 2027 milestones and all five Board users),
   signs in, and then DRIVES the Board: every page, and every control on
   the calendar's toolbar — each button clicked, each dropdown walked
   through every option, each checkbox toggled — timing each one. An action
   that takes longer than a second and a half, throws, or leaves the page
   without a Board on it is a failure.

   It also opens the calendar with the freeze's leftover — a 1.36 MB junk
   filter in localStorage — and requires it to be thrown away.

   The stub and the driver are real functions serialised with toString(),
   never template literals: a backtick in a comment inside a template
   closes it (the trap CLAUDE.md records for smoke-layout's probe).

   Skips cleanly (exit 0) when no browser is available — but it must pass
   locally before any Board change is pushed.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const http=require('http');
const os=require('os');
const {execFile}=require('child_process');
const ROOT=path.join(__dirname,'..');
const seed=require(path.join(ROOT,'scripts','seed-board.js'));

function findBrowser(){
  if(process.env.CHROME_BIN&&fs.existsSync(process.env.CHROME_BIN))return process.env.CHROME_BIN;
  const c=['/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium','/usr/bin/chromium-browser'];
  for(const p of c)if(fs.existsSync(p))return p;
  try{
    for(const d of fs.readdirSync('/opt/pw-browsers')){
      const p=path.join('/opt/pw-browsers',d,'chrome-linux','chrome');
      if(fs.existsSync(p))return p;
    }
  }catch(e){}
  return null;
}

// ── The data: what the seed writes, for five real-shaped users ──────────
const uidOf=h=>'u-'+h;
function seedCols(){
  const now=Date.now();
  const cols={user_profiles:{},board_items:{},board_lists:{},board_config:{},hrm_notifications:{}};
  seed.MEMBERS.forEach(h=>{cols.user_profiles[uidOf(h)]={uid:uidOf(h),username:h,updatedAt:now};});
  cols.board_config.markers={markers:seed.MARKERS};
  cols.board_lists[seed.LIST_ID]={title:'Winter Drop 2027',kind:'shared',adminUid:uidOf('ammar'),
    memberUids:seed.MEMBERS.map(uidOf),color:'moss',archived:false,sort:0,createdAt:now,updatedAt:now};
  seed.ITEMS.forEach(r=>{
    const [date,lane,title,who,kind,locked]=r;
    cols.board_items[seed.seedId(lane,title)]={title,notes:'',listId:seed.LIST_ID,ownerUid:uidOf(who[0]),
      assigneeUids:who.map(uidOf),visibility:'shared',kind,date,datePlanned:date,dateHistory:[],
      lane,priority:0,locked:!!locked,lockedBy:locked?uidOf('ammar'):null,status:'open',steps:[],
      attachments:[],myDay:{},commentCount:0,createdAt:now,updatedAt:now};
  });
  return cols;
}

// ── In-page: an in-memory Firestore with LIVE listeners ─────────────────
// Runs in the browser. Mirrors exactly the surface index.html bridges onto
// window. A write re-runs every listener on that collection, so a live
// board can be proven here without a network.
// THE PAGE'S CLOCK IS PINNED to Saturday 26 Sep 2026, 09:00 PKT — the day
// the seed was written for. Every date in the seed is fixed (Sep 25 to
// Nov 20 2026), so a test that read the real clock would stop finding them:
// the adversarial review of c06ad14 proved that from 1 Dec 2026 the month
// grid holds no seeded item and every push goes red with no code change.
// Only `new Date()` / `Date.now()` move; timers run in real time.
function CLOCK(){
  var Real=Date,off=Date.UTC(2026,8,26,4,0,0)-Real.now();
  function D(){
    if(!(this instanceof D))return new Real(Real.now()+off).toString();
    var a=[].slice.call(arguments);
    return a.length?new(Function.prototype.bind.apply(Real,[null].concat(a)))():new Real(Real.now()+off);
  }
  D.prototype=Real.prototype;
  D.now=function(){return Real.now()+off;};
  D.UTC=Real.UTC;D.parse=Real.parse;
  window.Date=D;
}
function STUB(){
  var S=window.__FS={cols:window.__SEED||{},writes:0,reads:0,listeners:[]};
  var n=0;
  function col(p){return(S.cols[p]=S.cols[p]||{});}
  function get(o,f){return String(f).split('.').reduce(function(a,k){return a==null?a:a[k];},o);}
  function clone(x){return x==null?x:JSON.parse(JSON.stringify(x));}
  function snapDoc(p,id,d){return{id:id,ref:{type:'doc',path:p+'/'+id,id:id,col:p},
    exists:function(){return d!=null;},data:function(){return clone(d);}};}
  function run(q){
    var m=col(q.path);
    var rows=Object.keys(m).map(function(id){return{id:id,d:m[id]};});
    (q.cons||[]).forEach(function(c){
      if(c.k!=='where')return;
      rows=rows.filter(function(r){var v=get(r.d,c.f);
        if(c.op==='==')return v===c.v;
        if(c.op==='array-contains')return Array.isArray(v)&&v.indexOf(c.v)>-1;
        if(c.op==='in')return(c.v||[]).indexOf(v)>-1;
        if(c.op==='>=')return v>=c.v;if(c.op==='<=')return v<=c.v;
        if(c.op==='>')return v>c.v;if(c.op==='<')return v<c.v;return true;});
    });
    var docs=rows.map(function(r){return snapDoc(q.path,r.id,r.d);});
    return{docs:docs,size:docs.length,empty:!docs.length,forEach:function(f){docs.forEach(f);},
      docChanges:function(){return docs.map(function(d){return{type:'added',doc:d};});}};
  }
  function notify(p){
    S.listeners.forEach(function(l){
      if(l.dead||l.q.path!==p)return;
      setTimeout(function(){ if(!l.dead)try{l.next(l.q.type==='doc'?snapDoc(l.q.col,l.q.id,col(l.q.col)[l.q.id]):run(l.q));}catch(e){console.error(e);} },5);
    });
  }
  function write(ref,fn){S.writes++;fn(col(ref.col));notify(ref.col);}
  var api={
    db:{},rtdb:{},
    auth:{currentUser:{uid:window.__UID,email:window.__EMAIL,getIdToken:function(){return Promise.resolve('t');}}},
    collection:function(db){var segs=[].slice.call(arguments,1);
      if(db&&db.type==='doc')segs.unshift(db.path);
      return{type:'col',path:segs.join('/')};},
    doc:function(a){var segs=[].slice.call(arguments,1);
      if(a&&a.type==='col'){var id=segs[0]||('auto'+(++n));return{type:'doc',path:a.path+'/'+id,id:id,col:a.path};}
      var parts=segs.join('/').split('/');var id2=parts.pop();
      return{type:'doc',path:segs.join('/'),id:id2,col:parts.join('/')};},
    where:function(f,op,v){return{k:'where',f:f,op:op,v:v};},
    orderBy:function(f,d){return{k:'orderBy',f:f,d:d};},limit:function(x){return{k:'limit',x:x};},
    query:function(c){return{type:'query',path:c.path,cons:[].slice.call(arguments,1)};},
    getDoc:function(ref){S.reads++;return Promise.resolve(snapDoc(ref.col,ref.id,col(ref.col)[ref.id]));},
    getDocs:function(q){S.reads++;return Promise.resolve(run(q));},
    setDoc:function(ref,d,o){write(ref,function(m){m[ref.id]=(o&&o.merge)?Object.assign({},m[ref.id]||{},clone(d)):clone(d);});return Promise.resolve();},
    updateDoc:function(ref,d){write(ref,function(m){m[ref.id]=Object.assign({},m[ref.id]||{},clone(d));});return Promise.resolve();},
    addDoc:function(c,d){var r=api.doc(c);return api.setDoc(r,d).then(function(){return r;});},
    deleteDoc:function(ref){write(ref,function(m){delete m[ref.id];});return Promise.resolve();},
    writeBatch:function(){var ops=[];return{
      set:function(r,d,o){ops.push(function(){return api.setDoc(r,d,o);});},
      update:function(r,d){ops.push(function(){return api.updateDoc(r,d);});},
      delete:function(r){ops.push(function(){return api.deleteDoc(r);});},
      commit:function(){return ops.reduce(function(p,f){return p.then(f);},Promise.resolve());}};},
    runTransaction:function(db,fn){return fn({get:api.getDoc,set:api.setDoc,update:api.updateDoc,delete:api.deleteDoc});},
    onSnapshot:function(q,next,err){
      if(typeof next!=='function'){next=arguments[2];err=arguments[3];}   // onSnapshot(q, options, next, err): js/qc-live.js passes options
      var l={q:q,next:next,err:err,dead:false};S.listeners.push(l);
      setTimeout(function(){ if(!l.dead)try{next(q.type==='doc'?snapDoc(q.col,q.id,col(q.col)[q.id]):run(q));}catch(e){console.error(e);} },5);
      return function(){l.dead=true;};},
    signInWithEmailAndPassword:function(){return Promise.resolve({user:{uid:window.__UID}});},
    signOut:function(){return Promise.resolve();},
    onAuthStateChanged:function(){return function(){};},
    updatePassword:function(){return Promise.resolve();},
    reauthenticateWithCredential:function(){return Promise.resolve();},
    EmailAuthProvider:{credential:function(){return{};}},
    rtdbRef:function(){return{};},
    rtdbGet:function(){return Promise.resolve({val:function(){return null;},exists:function(){return false;}});},
    rtdbChild:function(){return{};},rtdbOnValue:function(){},rtdbOff:function(){}
  };
  // tests/e2e/board.e2e.js --stub sets __QA_UID: the QA account's rules
  // (firestore.rules isQa()), imitated closely enough for its containment
  // gate and its fenced writes to mean something. Unset, nothing changes.
  if(window.__QA_UID){
    var QA=window.__QA_UID;
    var deny=function(){var e=new Error('Missing or insufficient permissions.');e.code='permission-denied';return Promise.reject(e);};
    var top=function(p){return String(p||'').split('/')[0];};
    var NO_READ=[]; // QA reads everything since 29 Sept 2026 (isQaRead); only its writes are fenced
    var canWrite=function(ref,d,del){
      var c=ref.col,prev=col(c)[ref.id],next=del?null:Object.assign({},prev||{},d||{});
      var t=top(c),parts=String(c).split('/');
      if(t==='board_lists')return !!(prev?prev.qa===true&&prev.adminUid===QA:next.qa===true&&next.adminUid===QA);
      if(c==='board_items')return !!(prev?prev.qa===true:(next.qa===true&&JSON.stringify(next.assigneeUids)===JSON.stringify([QA])));
      if(t==='board_items')return !!(col('board_items')[parts[1]]||{}).qa;
      if(t==='hrm_notifications')return !!(next||prev)&&(next||prev).forUser==='claude'&&!(next||prev).forRole;
      if(c==='user_profiles')return ref.id===QA;
      if(c==='mood_boards'){var b=prev||next;return !!b&&b.ownerUid===QA&&(b.visibility||'personal')==='personal'&&!(b.sharedWith||[]).length;}
      if(t==='mood_boards')return (col('mood_boards')[parts[1]]||{}).ownerUid===QA;
      return false;
    };
    var r0=api.getDoc,rq=api.getDocs,w1=api.setDoc,w2=api.updateDoc,w3=api.deleteDoc;
    api.getDoc=function(ref){return NO_READ.indexOf(top(ref.col))>-1?deny():r0(ref);};
    api.getDocs=function(q){return NO_READ.indexOf(top(q.path))>-1?deny():rq(q);};
    api.setDoc=function(ref,d,o){return canWrite(ref,d)?w1(ref,d,o):deny();};
    api.updateDoc=function(ref,d){return canWrite(ref,d)?w2(ref,d):deny();};
    api.deleteDoc=function(ref){return canWrite(ref,null,true)?w3(ref):deny();};
  }
  // F4 (Phase D review): window.__DENY_READ = ['employees','payslips',...] makes reads of those top-level collections fail like the rules do
  // for the fulfilment account (firestore.rules: employees and payslips read is `signedIn() && !isFulfil()`). Unset, nothing changes.
  if(window.__DENY_READ&&window.__DENY_READ.length){
    var DR=window.__DENY_READ;
    var dn=function(){var e=new Error('Missing or insufficient permissions.');e.code='permission-denied';return Promise.reject(e);};
    var tp=function(p){return String(p||'').split('/')[0];};
    var g0=api.getDoc,g1=api.getDocs;
    api.getDoc=function(ref){return DR.indexOf(tp(ref.col))>-1?dn():g0(ref);};
    api.getDocs=function(q){return DR.indexOf(tp(q.path))>-1?dn():g1(q);};
  }
  Object.assign(window,api);
  // No service worker in a test: a registered one would serve its own
  // precache over the files under test.
  try{Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:{
    controller:null,register:function(){return new Promise(function(){});},
    getRegistrations:function(){return Promise.resolve([]);},addEventListener:function(){}}});}catch(e){}
  window.prompt=function(){return window.__PROMPT||'';};
  window.confirm=function(){return true;};
  window.__errs=[];
  window.addEventListener('error',function(e){window.__errs.push(String(e.message||e));});
  window.addEventListener('unhandledrejection',function(e){window.__errs.push('unhandled: '+String(e.reason&&e.reason.message||e.reason));});
}

// ── In-page: sign in and DRIVE the Board ────────────────────────────────
function DRIVE(){
  var out=[];
  function L(ok,m){out.push((ok?'OK   ':'FAIL ')+m);}
  function show(){var el=document.getElementById('__out');if(el)el.textContent=out.join('\n');}
  function wait(ms){return new Promise(function(r){setTimeout(r,ms);});}
  var MAX_MS=1500;
  function onBoard(){return!!document.querySelector('#main-content .tb-wrap');}
  // THE FREEZE IS MEASURED STRUCTURALLY, NOT BY THE CLOCK. Under
  // --virtual-time-budget performance.now() does not advance while script
  // runs, so a timer here reads 0ms even for a 17-second lock. What the
  // freeze really was is a repaint nested inside a repaint, thousands deep
  // — so every _tbRepaint is counted and its nesting depth tracked. One
  // action may repaint a few times; it may never repaint INSIDE a repaint.
  var R={calls:0,depth:0,max:0};
  function instrument(){
    if(typeof _tbRepaint!=='function'||_tbRepaint.__smoke)return;
    var orig=_tbRepaint;
    _tbRepaint=function(){
      R.calls++;R.depth++;if(R.depth>R.max)R.max=R.depth;
      try{return orig.apply(this,arguments);}finally{R.depth--;}
    };
    _tbRepaint.__smoke=true;
    // Every icon name asked for while the driver walks the Board. _tbIcon
    // draws nothing for a name it does not list, so a miss is an icon that
    // is silently not there; the static check in invariants.test.js reads
    // the source, this reads what really ran.
    if(typeof _tbIcon==='function'&&!_tbIcon.__smoke){
      var icon0=_tbIcon;
      _tbIcon=function(n){
        ICONS.seen[n]=1;
        if(TB_ICONS.indexOf(n)<0)ICONS.missing[n]=1;
        return icon0.apply(this,arguments);
      };
      _tbIcon.__smoke=true;
    }
  }
  var ICONS={seen:{},missing:{}};
  var MAX_REPAINTS=4;
  // `exact`, when given, is the number of full repaints the action must
  // cause -- 0 for a chip click, which repaints the chip row alone. Without
  // it the label printed "(0 repaints)" and failed only above four, so a
  // chip click rebuilding the whole Dashboard passed (review of 05431c2).
  function act(name,fn,exact){
    instrument();
    R.calls=0;R.max=0;R.depth=0;
    var errs0=(window.__errs||[]).length;
    var t=performance.now(),err=null;
    try{fn();}catch(e){err=e;}
    var d=Math.round(performance.now()-t);
    var newErr=(window.__errs||[]).slice(errs0).filter(function(e){return!/ERR_|Failed to load resource/.test(e);})[0];
    var nested=R.max>1,many=R.calls>MAX_REPAINTS;
    var wrong=exact!=null&&R.calls!==exact;
    var bad=err||newErr||d>MAX_MS||nested||many||wrong;
    L(!bad,name+' ('+R.calls+' repaint'+(R.calls===1?'':'s')+')'
      +(err?' threw: '+err.message:'')+(newErr?' raised: '+newErr:'')
      +(nested?' — a repaint NESTED '+R.max+' deep: the freeze':'')
      +(many?' — '+R.calls+' repaints for one action':'')
      +(wrong?' — expected exactly '+exact:'')
      +(d>MAX_MS?' — '+d+'ms, the tab would feel frozen':''));
    return!bad;
  }
  // Re-query each time: every action repaints #main-content wholesale.
  function nth(sel,i){return document.querySelectorAll(sel)[i];}
  function label(el){return(el.tagName+' '+(el.textContent||el.getAttribute('onchange')||'').replace(/\s+/g,' ').trim()).slice(0,48);}

  async function go(){
    try{
      if(typeof window.__bootApp==='function')window.__bootApp();
      session=window.__SESSION;
      window.startApp();
      await wait(400);
      L(currentPage==='tb-dash','a Board user lands on The Board ('+currentPage+')');

      // ── every page ──
      var pages=['tb-dash','tb-calendar','tb-lists','tb-inbox'];
      for(var p=0;p<pages.length;p++){
        act('open '+pages[p],function(){window.showPage(pages[p]);});
        await wait(300);
        L(onBoard(),pages[p]+' renders a Board screen');
      }

      L(_tbToday()==='2026-09-26','the page clock is pinned to 26 Sep 2026 ('+_tbToday()+')');
      L(/The Board/.test((document.getElementById('sidebar')||{}).textContent||''),'the sidebar says The Board');
      L(((document.querySelector('.tb-rail')||{}).textContent||'').indexOf('Dashboard')>-1,'the rail says Dashboard');

      // ── the rail (session 2, P1.2): icons draw, lists open, the header ──
      window.showPage('tb-dash');
      await wait(300);
      var ic=document.querySelector('.tb-rail svg.tb-ic use');
      var icb=ic&&ic.getBBox?ic.getBBox():{width:0};
      L(!!ic&&icb.width>0,'a rail icon draws from the vendored sprite ('+(icb.width||0)+'px)');
      L(!!document.querySelector('.tb-head .tb-h1'),'the screen opens with its header row');
      // innerText, not textContent: it is what is ON SCREEN, after CSS. A
      // text-transform once undid P0.6's Title Case and textContent never saw it.
      var hs=[].slice.call(document.querySelectorAll('.tb-cardh')).map(function(h){return(h.innerText||'').trim();});
      var lower=hs.filter(function(t){return /^[a-z]/.test(t);});
      L(hs.length>0&&!lower.length,'every card title is on screen in Title Case ('+(lower[0]||hs.slice(0,3).join(', '))+')');
      L(/^[A-Z]/.test(((document.querySelector('.tb-stripday')||{}).innerText||'').trim()),'the day heading is Title Case');
      L(!document.querySelector('.tb-rail #tb-search')&&!!document.querySelector('.tb-head #tb-search'),'the search box lives in the header, not the rail');
      var rl=document.querySelector('.tb-rail .tb-raillist');
      L(!!rl,'the rail lists the lists');
      if(rl){
        act('open a list from the rail',function(){document.querySelector('.tb-rail .tb-raillist').click();});
        await wait(300);
        L(currentPage==='tb-lists'&&!!_tbListId,'a rail list opens that list ('+currentPage+', '+_tbListId+')');
        L(!!document.querySelector('.tb-rail .tb-raillist.on'),'and is the current rail entry');
        act('the Lists header',function(){document.getElementById('tb-rail-tb-lists').click();});
        await wait(300);
        L(!_tbListId&&!!document.querySelector('.tb-listcard'),'the Lists header opens the overview');
      }

      // ── people: the whole team resolves (session 2, P0.2) ──
      window.showPage('tb-dash');
      await wait(300);
      var main=document.getElementById('main-content');
      // ── the Dashboard's groups fold, and remember it (P1.5) ──
      var gh=document.querySelector('.tb-group .tb-grouph');
      L(!!gh,'the Dashboard has a group header');
      if(gh){
        var gk=gh.closest('.tb-group').getAttribute('data-group');
        act('fold a group',function(){document.querySelector('.tb-group[data-group="'+gk+'"] .tb-grouph').click();});
        await wait(200);
        var g2=document.querySelector('.tb-group[data-group="'+gk+'"]');
        L(!!g2&&!g2.querySelector('.tb-row'),'the header folded its group ('+gk+')');
        L((localStorage.getItem('tb-dash-fold')||'').indexOf('"'+gk+'"')>-1,'and the fold is remembered');
        act('unfold it',function(){document.querySelector('.tb-group[data-group="'+gk+'"] .tb-grouph').click();});
        await wait(200);
        L(!!document.querySelector('.tb-group[data-group="'+gk+'"] .tb-row'),'and unfolds again');
      }
      L(!document.querySelector('.tb-listchip'),'no list chips on the Dashboard (the rail has the lists)');
      L(document.querySelectorAll('.tb-teamrow').length===5,'Team today lists all five ('+document.querySelectorAll('.tb-teamrow').length+')');
      L(!/\bsomeone\b/.test(main.innerText||''),'nobody on the Dashboard renders as "someone"');
      var before=(typeof tbItems!=='undefined'?tbItems.length:0);
      await window.tbCreateFromQuick('smoke follow up @afnan',false);
      await wait(100);
      var made=tbItems[tbItems.length-1]||{};
      L(tbItems.length===before+1,'quick add created an item');
      L((made.assigneeUids||[]).indexOf('u-afnan')>-1,'@afnan became an assignee');
      L(String(made.title||'').indexOf('@afnan')<0,'and is not title text ('+made.title+')');

      // ── live: another person's write lands without a reload (P0.3) ──
      window.showPage('tb-dash');
      await wait(300);
      var remoteRef=doc(db,'board_items','smoke_remote');
      await setDoc(remoteRef,{title:'SMOKE REMOTE ITEM',visibility:'shared',ownerUid:'u-afnan',
        assigneeUids:[window.__UID,'u-afnan'],date:null,status:'open',kind:'task',steps:[],myDay:{},createdAt:Date.now()});
      await wait(200);
      L(tbItems.some(function(i){return i.id==='smoke_remote';}),'a colleague\u2019s new item is in memory without a reload');
      L(/SMOKE REMOTE ITEM/.test(document.getElementById('main-content').innerText||''),'and on screen');
      // While typing, it waits.
      var qa=document.getElementById('tb-qa');
      if(qa){
        qa.focus();qa.value='half typed';
        await updateDoc(remoteRef,{title:'SMOKE RENAMED'});
        await wait(200);
        var qa2=document.getElementById('tb-qa');
        L(qa2===qa&&qa2.value==='half typed'&&document.activeElement===qa2,'a remote change does not repaint under the caret');
        L(tbItems.some(function(i){return i.title==='SMOKE RENAMED';}),'but the data is already current');
        qa.value='';qa.blur();
        await wait(900);
        L(/SMOKE RENAMED/.test(document.getElementById('main-content').innerText||''),'and it lands once typing stops');
      }
      await deleteDoc(remoteRef);
      await wait(200);
      L(!tbItems.some(function(i){return i.id==='smoke_remote';}),'a remote delete takes it off');

      // ── the composer (P0.5) ──
      // From a CLOSED composer: the P0.3 section above left it open, and the
      // check then passed on that state rather than on the focus (review of
      // 05431c2).
      if(document.activeElement&&document.activeElement.blur)document.activeElement.blur();
      _tbQaReset(false);
      window.showPage('tb-dash');
      await wait(300);
      L(!document.querySelector('#tb-quick.open'),'the composer starts closed');
      var qin=document.getElementById('tb-qa');
      qin.focus();
      await wait(50);
      L(!!document.querySelector('#tb-quick.open .tb-qarow'),'focusing quick add opens the composer');
      var btns=[].slice.call(document.querySelectorAll('#tb-qa-chips .tb-qachip'));
      var tomorrow=btns.filter(function(b){return(b.textContent||'').trim()==='Tomorrow';})[0];
      var dani=btns.filter(function(b){return/Daniyal/.test(b.textContent||'');})[0];
      act('pick tomorrow',function(){tomorrow.click();},0);
      act('pick Daniyal',function(){[].slice.call(document.querySelectorAll('#tb-qa-chips .tb-qachip')).filter(function(b){return/Daniyal/.test(b.textContent||'');})[0].click();},0);
      qin=document.getElementById('tb-qa');
      qin.value='smoke composer item';qin.dispatchEvent(new Event('input',{bubbles:true}));
      var n0=tbItems.length;
      qin.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
      await wait(300);
      var c=tbItems[tbItems.length-1]||{};
      L(tbItems.length===n0+1&&c.title==='smoke composer item','Enter created it');
      L(c.date===_tbDayAdd(_tbToday(),1),'with the picked date (tomorrow)');
      L((c.assigneeUids||[]).indexOf('u-daniyal')>-1,'and the picked person');
      var q2=document.getElementById('tb-qa');
      L(!!q2&&q2.value===''&&document.activeElement===q2,'the composer is cleared, caret back in it');
      q2.value='smoke undated item';q2.dispatchEvent(new Event('input',{bubbles:true}));
      q2.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
      await wait(300);
      var u=tbItems[tbItems.length-1]||{};
      L(u.title==='smoke undated item'&&u.date===null,'a bare title is created with NO date');

      // ── the calendar, every control ──
      window.showPage('tb-calendar');
      await wait(300);
      var CTRL='.tb-calbar button, .tb-calbar select, .tb-calbar input[type=checkbox], .tb-trayhead';
      var n=document.querySelectorAll(CTRL).length;
      L(n>=8,'the calendar toolbar has its controls ('+n+')');
      for(var i=0;i<n;i++){
        var el=nth(CTRL,i);
        if(!el)continue;
        var name='calendar control '+label(el);
        if(el.tagName==='SELECT'){
          var opts=el.options.length;
          for(var j=0;j<opts;j++){
            (function(ii,jj){
              act(name+' → option '+jj,function(){
                var s=nth(CTRL,ii);s.selectedIndex=jj;s.dispatchEvent(new Event('change',{bubbles:true}));
              });
            })(i,j);
            await wait(20);
          }
          // put it back to "any", so the rest of the run sees items
          (function(ii){act(name+' → reset',function(){var s=nth(CTRL,ii);s.selectedIndex=0;s.dispatchEvent(new Event('change',{bubbles:true}));});})(i);
        }else{
          (function(ii){act(name,function(){nth(CTRL,ii).click();});})(i);
          await wait(20);
          if(el.type==='checkbox')(function(ii){act(name+' (again)',function(){nth(CTRL,ii).click();});})(i);
        }
        await wait(20);
        L(onBoard()&&!!document.querySelector('.tb-calbar'),'still on the calendar after '+name);
      }
      // The loop above taps every face in the avatar row, so a person
      // filter is left on; clear it so the rest of the run sees the items.
      act('clear the filters',function(){window.tbCalClear();});
      // ── the calendar (P1.6): a face is "whose calendar" ──
      var av=document.querySelector('.tb-calav');
      L(!!av,'the toolbar has a row of faces');
      if(av){
        act('tap a face',function(){document.querySelector('.tb-calav').click();});
        await wait(100);
        L(!!_tbCalFilters.person&&_tbCalFilters.scope==='all'&&!!document.querySelector('.tb-calav.on'),'a face shows that person, across Everyone');
        act('tap it again',function(){document.querySelector('.tb-calav.on').click();});
        await wait(100);
        L(!_tbCalFilters.person,'and again shows everyone');
      }
      // ── Placement (change order, 26 Sept 2026): "Samad onboarding" was
      // seeded on Sun 27 Sep and reported on Mon 28. Sunday is the LAST
      // column of a Monday-first grid, so a week-boundary slip would look
      // exactly like that. Every drawn cell must sit under its own weekday
      // and print its own number, and every pill must be in the cell of
      // its own date -- in the month AND the week, checked by geometry,
      // not by reading the markup back.
      async function placement(view){
        // One act per control: the instrument allows one repaint per action.
        act('clear',function(){window.tbCalClear();});
        act('scope all',function(){window.tbCalScope('all');});
        act('by person off',function(){window.tbCalRows(false);});
        act('view '+view,function(){window.tbCalView(view);});
        act('today',function(){window.tbCalToday();});
        await wait(200);
        var heads=[].slice.call(document.querySelectorAll('.tb-dowrow .tb-dow'));
        var cells=[].slice.call(document.querySelectorAll('.tb-monthgrid .tb-day,.tb-weekgrid .tb-day'));
        var bad=[],pills=0;
        cells.forEach(function(c,ix){
          var d=c.getAttribute('data-day'),col=(_tbDow(d)+6)%7;
          if(ix%7!==col)bad.push(d+' drawn in column '+(ix%7)+', belongs in '+col);
          var num=c.querySelector('.tb-daynum');
          if(num&&Number(num.textContent.trim())!==Number(d.slice(8)))bad.push(d+' prints '+num.textContent.trim());
          var r=c.getBoundingClientRect(),h=heads[col]&&heads[col].getBoundingClientRect();
          if(h&&Math.abs((r.left+r.width/2)-(h.left+h.width/2))>2)bad.push(d+' is not under '+heads[col].textContent.trim());
          c.querySelectorAll('.tb-pill').forEach(function(p){
            pills++;
            var it=tbItems.filter(function(x){return x.id===p.getAttribute('data-id');})[0];
            if(!it||it.date!==d)bad.push((it?it.title.slice(0,24)+' ('+it.date+')':'?')+' drawn on '+d);
          });
        });
        L(cells.length>=7&&pills>0&&!bad.length,view+': '+cells.length+' cells and '+pills+' pills each sit on their own date and weekday'+(bad.length?' — '+bad.slice(0,4).join('; '):''));
        var sam=tbItems.filter(function(x){return /^Samad onboarding/.test(x.title||'');})[0];
        var sp=sam&&document.querySelector('.tb-pill[data-id="'+sam.id+'"]');
        var sc=sp&&sp.closest('.tb-day');
        L(!!sc&&sc.getAttribute('data-day')==='2026-09-27'&&(_tbDow('2026-09-27')===0),
          view+': the Samad onboarding pill is in the Sunday 27 Sep cell ('+(sc?sc.getAttribute('data-day'):'not drawn')+')');
      }
      await placement('month');
      await placement('week');
      act('back to me',function(){window.tbCalClear();window.tbCalScope('me');});
      // ── "+N more": four on one day, and the month shows two and the rest ──
      for(var k=0;k<4;k++){await window.tbCreateOn('smoke more '+k,'2026-09-30');}
      act('scope me, month',function(){window.tbCalClear();window.tbCalView('month');window.tbCalToday();});
      await wait(200);
      var cell=document.querySelector('.tb-day[data-day="2026-09-30"]');
      var more=cell&&cell.querySelector('.tb-daymore');
      L(!!more&&/^\+\d+ more$/.test(more.textContent.trim()),'a crowded month day says "+N more" ('+(more?more.textContent.trim():'none')+')');
      L(!!cell&&cell.querySelectorAll('.tb-pill').length===2,'and shows two pills ('+(cell?cell.querySelectorAll('.tb-pill').length:0)+')');
      if(more){
        act('+N more',function(){document.querySelector('.tb-day[data-day="2026-09-30"] .tb-daymore').click();});
        await wait(200);
        var c2=document.querySelector('.tb-day[data-day="2026-09-30"]');
        L(!!c2&&c2.querySelectorAll('.tb-pill').length>=4,'and opens to show them all');
      }
      // both views, both scopes, stepping, by-person
      ['month','week'].forEach(function(v){act('view '+v,function(){window.tbCalView(v);});});
      ['all','me'].forEach(function(v){act('scope '+v,function(){window.tbCalScope(v);});});
      act('step back',function(){window.tbCalStep(-1);});
      act('step forward',function(){window.tbCalStep(1);});
      act('today',function(){window.tbCalToday();});
      act('week',function(){window.tbCalView('week');});
      act('by person on',function(){window.tbCalRows(true);});
      act('by person off',function(){window.tbCalRows(false);});
      act('month',function(){window.tbCalView('month');});
      var grid=document.querySelector('.tb-monthgrid,.tb-weekgrid');
      L(!!grid,'the month grid is drawn');
      L(document.querySelectorAll('.tb-day').length>=28,'with its days ('+document.querySelectorAll('.tb-day').length+')');
      L(document.querySelectorAll('.tb-pill').length>0,'and pills on them ('+document.querySelectorAll('.tb-pill').length+')');
      // a pill opens the drawer and it closes again
      var pill=document.querySelector('.tb-pill');
      L(!!pill,'there is a pill to click (none means the checks below would not run)');
      if(pill){
        act('click a pill',function(){document.querySelector('.tb-pill').click();});
        await wait(200);
        L(!!document.querySelector('.tb-drawer'),'the pill opened its drawer');
        act('close the drawer',function(){window.tbCloseItem();});
      }
      // the stored prefs are small and carry only known keys
      var raw='';try{raw=localStorage.getItem('groovy-tb-cal')||'';}catch(e){}
      L(raw.length<4096,'the saved calendar prefs stay small ('+raw.length+' bytes)');
      var keys=[];try{keys=Object.keys((JSON.parse(raw)||{}).filters||{});}catch(e){}
      var known=['scope','person','list','lane','color','hideDone'];
      L(keys.every(function(k){return known.indexOf(k)>-1;}),'and only known filter keys ('+keys.join(',')+')');

      // ── Board settings (P0.4): owners only; a function that is not
      // there says so rather than failing silently ──
      window.showPage('tb-dash');await wait(200);
      var sb=document.getElementById('tb-settings-btn');
      if(window.__SESSION.u==='ammar'){
        L(!!sb,'a Board owner has Board settings');
        act('open Board settings',function(){document.getElementById('tb-settings-btn').click();});
        L(!!document.querySelector('.tb-setcard #tb-seed-run'),'with Run seed in it');
        await window.tbRunSeed(true);
        await wait(100);
        L(/not on this site yet/.test(_tbSeedState.error||''),'a preview with no function deployed says so ('+(_tbSeedState.error||'nothing')+')');
        L(/not on this site yet/.test((document.querySelector('.tb-setresult')||{}).textContent||''),'on screen, as text');
        act('close Board settings',function(){window.tbToggleSettings();});
      }else{
        L(!sb,'a member has no Board settings');
      }

      // ── the rest of the Board ──
      window.showPage('tb-dash');await wait(200);
      var row=document.querySelector('.tb-rowmain');
      L(!!row,'there is a Dashboard row to open');
      if(row){act('open an item from the Dashboard',function(){document.querySelector('.tb-rowmain').click();});await wait(200);
        L(!!document.querySelector('.tb-drawer'),'the Dashboard row opened its drawer');
        // P1.4: at 1440 the detail is the frame's third column -- the list
        // stays on screen beside it, and the open row is marked.
        var pane=document.querySelector('.tb-wrap.has-pane > .tb-drawer');
        var pr=pane?pane.getBoundingClientRect():{width:0,left:0};
        var mr=(document.querySelector('.tb-wrap.has-pane > .tb-main')||{getBoundingClientRect:function(){return{right:0,width:0};}}).getBoundingClientRect();
        L(!!pane&&getComputedStyle(pane).position==='sticky','the detail is a column of the frame, not an overlay');
        L(mr.width>300&&mr.right<=pr.left,'the list stays on screen beside it ('+Math.round(mr.width)+'px, ends '+Math.round(mr.right)+' < '+Math.round(pr.left)+')');
        L(!!document.querySelector('.tb-row.tb-sel'),'the open row is marked in the list');
        var ta=document.getElementById('tb-d-title');
        L(!!ta&&ta.tagName==='TEXTAREA'&&ta.getBoundingClientRect().height>=40,'the title is a textarea that shows it whole');
        document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
        await wait(200);
        L(!document.querySelector('.tb-drawer')&&!document.querySelector('.tb-wrap.has-pane'),'Escape closes the pane and the frame goes back to two columns');
        act('close it',function(){window.tbCloseItem();});}
      // ── the row (P1.3): the star puts it in My Day, without opening it ──
      var star=document.querySelector('.tb-row .tb-star:not(.on)');
      L(!!star,'a Dashboard row carries a star');
      if(star){
        var sid=star.closest('.tb-row').getAttribute('data-id');
        star.click();
        await wait(300);
        var sit=tbItems.filter(function(i){return i.id===sid;})[0]||{};
        L(((sit.myDay||{})[_tbMe()])===_tbToday(),'the star put the item in My Day');
        L(!document.querySelector('.tb-drawer'),'and did not open it');
      }
      // ── date pickers (P1.7): the vendored flatpickr, Monday first, markers ──
      // "Can re-date" is BOTH halves: on the item (tbCanEdit, the rules'
      // first clause) and not held by someone else's lock.
      var mv=tbItems.filter(function(i){return i.status!=='done'&&_tbCanEditIt(i)&&tbCanMoveDate(i,_tbMe(),_tbIsBoardOwner());})[0];
      L(!!mv,'there is an item this person can re-date');
      if(mv){
        act('open it',function(){window.tbOpenItem(mv.id);});
        await wait(300);
        var alt=document.querySelector('#tb-drawer .tb-fpalt');
        L(!!alt&&typeof flatpickr==='function','the pane’s date field is a picker');
        if(alt){
          alt.click();await wait(200);
          var cal=document.querySelector('.flatpickr-calendar.open');
          L(!!cal,'it opens a calendar');
          var wd=cal&&cal.querySelector('.flatpickr-weekday');
          L(!!wd&&/Mon/.test(wd.textContent),'that starts on Monday ('+(wd?wd.textContent.trim():'')+')');
          var mk=((tbConfig&&tbConfig.markers)||[])[0];
          var el1=document.getElementById('tb-d-date');var fpi=el1&&el1._flatpickr;
          if(mk&&fpi){fpi.jumpToDate(mk.date);await wait(100);}
          L(!!mk&&!!document.querySelector('.flatpickr-calendar.open .flatpickr-day.tb-fp-marker'),'and shows the drop’s markers ('+(mk?mk.label+' '+mk.date:'none')+')');
          // Escape closes the calendar, not the pane under it.
          document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
          await wait(150);
          L(!!document.querySelector('.tb-drawer'),'Escape with the calendar open keeps the pane');
          // Pick a day.
          var alt2=document.querySelector('#tb-drawer .tb-fpalt');
          if(alt2){alt2.click();await wait(150);}
          var el2=document.getElementById('tb-d-date');var fp2=el2&&el2._flatpickr;
          if(fp2){fp2.jumpToDate('2026-10-20');await wait(100);}
          var d20=document.querySelector('.flatpickr-calendar.open .flatpickr-day[aria-label="October 20, 2026"]');
          L(!!d20,'the picker shows 20 October');
          if(d20){d20.click();await wait(300);}
          var after=tbItems.filter(function(i){return i.id===mv.id;})[0]||{};
          L(after.date==='2026-10-20','a picked day re-dates the item ('+after.date+')');
          L(document.querySelectorAll('.flatpickr-calendar').length<=2,'and repaints leave no calendars behind ('+document.querySelectorAll('.flatpickr-calendar').length+')');
        }
        act('close it',function(){window.tbCloseItem();});
        await wait(100);
      }
      // ── the picker in BOTH themes (review, 26 Sept 2026) ──
      // flatpickr's own sheet carries literal colours on rules MORE specific
      // than the restyle in css/main.css, so a state could slip through in
      // its blue, its greys or its black arrows -- invisible on the dark
      // surface. No logic suite and no contrast bar sees that (the blue is
      // 2.7:1 under white). So: put a real picker in each state and require
      // that no computed colour, on any element or its ::before/::after, is
      // one of flatpickr's. Hover-only rules (the month and year hover
      // washes) cannot be driven here and are held by nothing.
      var FPV=['rgb(86, 159, 247)','rgb(230, 230, 230)','rgb(149, 158, 169)','rgb(246, 71, 71)','rgb(57, 57, 57)'];
      var fpVendor=function(c){
        if(!c||c==='none')return false;
        if(FPV.indexOf(c)>=0)return true;
        var m=/^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(c);if(!m||!(+m[4]>0))return false;
        return (m[1]==='57'&&m[2]==='57'&&m[3]==='57')||(m[1]==='0'&&m[2]==='0'&&m[3]==='0'&&+m[4]>=0.5);
      };
      var fpProps=['color','backgroundColor','borderTopColor','borderRightColor','borderBottomColor','borderLeftColor','fill'];
      var fpSweep=function(root){
        var hit='';
        [root].concat([].slice.call(root.querySelectorAll('*'))).some(function(el){
          return [null,'::before','::after'].some(function(ps){
            var cs=getComputedStyle(el,ps);
            if(ps&&(cs.content==='none'||cs.content===''))return false;
            return fpProps.some(function(pr){
              if(fpVendor(cs[pr])){hit=(el.className&&el.className.baseVal!=null?el.tagName:(el.tagName+'.'+String(el.className).split(' ').join('.')))+(ps||'')+' '+pr+' '+cs[pr];return true;}
              return false;
            });
          });
        });
        return hit;
      };
      var fpTok=function(v){var t=document.createElement('i');t.style.color='var('+v+')';document.body.appendChild(t);var c=getComputedStyle(t).color;t.remove();return c;};
      var theme0=document.documentElement.getAttribute('data-theme');
      ['light','dark'].forEach(function(th){
        document.documentElement.setAttribute('data-theme',th);
        var host=document.createElement('div');document.body.appendChild(host);
        var inp=document.createElement('input');host.appendChild(inp);
        var fpx=flatpickr(inp,{inline:true,dateFormat:'Y-m-d',locale:{firstDayOfWeek:1},defaultDate:'2026-10-31'});
        fpx.changeMonth(1);
        var outSel=fpx.calendarContainer.querySelector('.flatpickr-day.selected.prevMonthDay');
        L(!!outSel,th+': the picked 31st shows in November’s grid as a day from October');
        var nx=fpx.calendarContainer.querySelector('.flatpickr-day.nextMonthDay');
        if(nx)nx.focus();
        var cs=outSel&&getComputedStyle(outSel);
        L(!!cs&&cs.backgroundColor===fpTok('--tb-accent')&&cs.opacity==='1',
          th+': a picked day outside its month keeps the accent ('+(cs?cs.backgroundColor+' at '+cs.opacity:'none')+')');
        var up=fpx.calendarContainer.querySelector('.flatpickr-current-month .numInputWrapper span.arrowUp');
        var upc=up&&getComputedStyle(up,'::after').borderBottomColor;
        L(upc===fpTok('--text'),th+': the year arrows take the text colour ('+upc+')');
        var hit1=fpSweep(fpx.calendarContainer);
        L(!hit1,th+': no flatpickr colour on a picker with a focused outside day'+(hit1?' -- '+hit1:''));
        fpx.jumpToDate(new Date());
        var td=fpx.calendarContainer.querySelector('.flatpickr-day.today');
        if(td)td.focus();
        var hit2=fpSweep(fpx.calendarContainer);
        L(!!td&&!hit2,th+': nor with today focused'+(hit2?' -- '+hit2:''));
        fpx.destroy();host.remove();
      });
      if(theme0==null)document.documentElement.removeAttribute('data-theme');else document.documentElement.setAttribute('data-theme',theme0);
      window.showPage('tb-lists');await wait(200);
      var list=document.querySelector('[onclick^="window.tbOpenList"]');
      L(!!list,'there is a list to open');
      if(list){act('open a list',function(){document.querySelector('[onclick^="window.tbOpenList"]').click();});
        act('close it',function(){window.tbCloseList();});}
      act('search',function(){window.tbSearchInput('shoot');});
      await wait(400);
      act('clear search',function(){window.tbSearchClear();});
      act('help on',function(){window.tbToggleHelp();});
      act('help off',function(){window.tbToggleHelp();});

      L(onBoard(),'the Board is still on screen at the end');
      var iconSeen=Object.keys(ICONS.seen).length,iconMiss=Object.keys(ICONS.missing);
      L(iconSeen>10&&!iconMiss.length,'every icon asked for is in the sprite ('+iconSeen+' names'
        +(iconMiss.length?'; missing: '+iconMiss.join(', '):'')+')');
      var errs=(window.__errs||[]).filter(function(e){return!/ERR_|Failed to load resource/.test(e);});
      L(!errs.length,'no JavaScript errors'+(errs.length?': '+errs.slice(0,3).join(' | '):''));
    }catch(e){L(false,'the driver threw: '+e.message);}
    out.push('DONE');show();
  }
  go();
}

// ── Serving ─────────────────────────────────────────────────────────────
const TYPES={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json',
  '.png':'image/png','.ttf':'font/ttf','.svg':'image/svg+xml','.jpg':'image/jpeg','.woff2':'font/woff2'};

const USERS={
  ammar:{uid:uidOf('ammar'),u:'ammar',name:'Ammar',role:'owner',email:'ammar@groovy.op',canPO:true,canFabric:true},
  saim:{uid:uidOf('saim'),u:'saim',name:'Saim',role:'designer',email:'saim@groovy.op',canPO:false,canFabric:false,stages:[]}
};
// A freeze leaves a junk filter behind: this is its shape, at its size.
function poison(){
  let nest={uid:'u-ammar',scope:'me'};
  for(let i=0;i<400;i++)nest={uid:'u-ammar',scope:'me','[object Object],[object Object]':nest};
  const s=JSON.stringify({view:'month',filters:Object.assign({scope:'me',person:'',list:'',lane:'',color:'',hideDone:false},
    {'[object Object],[object Object]':nest}),tray:true,rows:false});
  return s+' '.repeat(Math.max(0,1400000-s.length));
}
const MODES=[
  // Asia/Karachi is where the Board is used; the others keep the runner's
  // own zone (UTC on CI), so a date that only goes wrong in one shows up.
  {id:'ammar',label:'Ammar (Board owner), desktop, Asia/Karachi',user:'ammar',tz:'Asia/Karachi'},
  {id:'saim',label:'Saim (designer), desktop',user:'saim'},
  {id:'poisoned',label:'Ammar, with the freeze’s 1.36 MB junk filter in localStorage',user:'ammar',poison:true}
];

function pageFor(mode){
  const idx=fs.readFileSync(path.join(ROOT,'index.html'),'utf8');
  // The Firebase module (live project) must not run here and is
  // replaced by the stub; everything else is the real shell.
  const noModule=idx.replace(/<script type="module">[\s\S]*?<\/script>/,'');
  const u=USERS[mode.user];
  const pre='<script>window.__SEED='+JSON.stringify(seedCols())+';window.__UID='+JSON.stringify(u.uid)
    +';window.__EMAIL='+JSON.stringify(u.email)+';window.__SESSION='+JSON.stringify(u)
    +';window.__PROMPT="smoke test item";'
    +(mode.poison?'try{localStorage.setItem("groovy-tb-cal",'+JSON.stringify(poison())+');}catch(e){}':'try{localStorage.removeItem("groovy-tb-cal");}catch(e){}')
    +'</script><script>('+CLOCK.toString()+')();('+STUB.toString()+')();</script>';
  return noModule.replace('<head>','<head>'+pre)
    .replace('</body>','<pre id="__out">running</pre><script>('+DRIVE.toString()+')();</script></body>');
}

// Required rather than run (tests/e2e/stub-site.js): hand over the stub and
// the seed, start nothing.
if(require.main!==module){module.exports={STUB,CLOCK,seedCols,USERS,TYPES,uidOf};return;}
const browser=findBrowser();
if(!browser){
  console.log('smoke-board: no Chrome/Chromium found — SKIPPING. This test must pass locally before a Board change is pushed.');
  process.exit(0);
}
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'groovy-board-'));
const server=http.createServer((req,res)=>{
  const url=decodeURIComponent(req.url.split('?')[0]);
  const m=/^\/__board\/(\w+)$/.exec(url);
  if(m){const mode=MODES.find(x=>x.id===m[1]);if(!mode){res.writeHead(404);return res.end();}
    res.writeHead(200,{'Content-Type':'text/html'});return res.end(pageFor(mode));}
  const file=path.join(ROOT,url.replace(/^\/+/,''));
  if(!file.startsWith(ROOT)||!fs.existsSync(file)||fs.statSync(file).isDirectory()){res.writeHead(404);return res.end();}
  res.writeHead(200,{'Content-Type':TYPES[path.extname(file)]||'application/octet-stream'});
  fs.createReadStream(file).pipe(res);
});

let failed=0,done=0;
server.listen(0,'127.0.0.1',()=>{
  const port=server.address().port;
  console.log('smoke-board: '+path.basename(browser)+'\n');
  MODES.forEach(mode=>runMode(port,mode));
});

function runMode(port,mode){
  // Async on purpose: this process is also the web server (a synchronous
  // spawn deadlocks it — see tests/smoke-browser.js).
  execFile(browser,['--headless=new','--no-sandbox','--disable-gpu','--disable-dev-shm-usage',
    '--no-first-run','--no-default-browser-check','--disable-background-networking',
    '--disable-component-update','--disable-sync','--disable-default-apps','--disable-extensions',
    '--metrics-recording-only','--mute-audio','--no-proxy-server','--window-size=1440,900',
    '--user-data-dir='+profile+'-'+mode.id,'--virtual-time-budget=60000','--dump-dom',
    'http://127.0.0.1:'+port+'/__board/'+mode.id],
    {encoding:'utf8',maxBuffer:64*1024*1024,timeout:150000,
     env:Object.assign({},process.env,mode.tz?{TZ:mode.tz}:{})},
    (err,stdout)=>report(mode,err,stdout||''));
}

function report(mode,err,dom){
  const m=/<pre id="__out">([\s\S]*?)<\/pre>/.exec(dom);
  const raw=m?m[1].replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'"):'';
  const lines=raw.split('\n').filter(l=>l.trim()&&l.trim()!=='running');
  console.log('  '+mode.label);
  if(err&&!dom){console.log('    FAIL the browser did not finish — a frozen tab looks exactly like this ('+(err.killed?'killed after timeout':(err.message||err))+')');failed++;}
  else if(!lines.length){console.log('    FAIL the driver never reported — the page is stuck');failed++;}
  else{
    if(lines[lines.length-1]!=='DONE'){console.log('    FAIL the driver did not finish');failed++;}
    const quiet=process.env.SMOKE_BOARD_VERBOSE?lines:lines.filter(l=>l.indexOf('OK')!==0);
    const oks=lines.filter(l=>l.indexOf('OK')===0).length;
    quiet.forEach(l=>{if(l==='DONE')return;console.log('    '+l);if(l.indexOf('FAIL')===0)failed++;});
    console.log('    '+oks+' checks ok');
  }
  console.log('');
  if(++done===MODES.length)finish();
}

function finish(){
  server.close();
  MODES.forEach(m=>{try{fs.rmSync(profile+'-'+m.id,{recursive:true,force:true});}catch(e){}});
  try{fs.rmSync(profile,{recursive:true,force:true});}catch(e){}
  if(failed){
    console.error('\x1b[31m'+failed+' failed\x1b[0m\n');
    process.exit(1);
  }
  console.log('\x1b[32mevery Board page and calendar control answers in real Chromium\x1b[0m\n');
}
