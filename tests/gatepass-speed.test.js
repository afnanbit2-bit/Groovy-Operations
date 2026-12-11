/* Gate Pass Stage 5: loading, freshness, speed, PKT days (js/gp-load.js and its hooks in js/gatepass.js).
   Plain node over an in-memory Firestore with real transaction semantics and a READ COUNTER. It proves
   the logic and the counts; it does not prove how a phone paints. Fake fixtures only.
   Measured on the live volumes (536 passes, 25 returns, 10 requests, 211 fabricin, 336 pos, 214 inventory
   buckets, 919 movements): loadData() reads 2,251 documents; a refresh here reads 571. */
'use strict';
const {loadApp,suite,ROOT}=require('./harness');
const {installMint}=require('./mint-helper');
const cp=require('child_process');
const fsx=require('fs');
const path=require('path');
const clone=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));
const J=JSON.stringify;

// ── a counting, failable, in-memory Firestore ────────────────────────────
function makeFs(){
  const store=new Map();
  const st={reads:{},tx:0,plain:[],fail:{},fromCache:{},delay:{},getDocsCalls:0,tokenRefreshes:0};
  const ref=p=>({path:p,id:p.split('/').pop()});
  const api={
    db:{__db:1},
    collection:(_d,n)=>({__coll:n}),
    query:c=>({__coll:c.__coll}),orderBy:()=>({}),where:()=>({}),limit:()=>({}),
    doc:(a,...segs)=>(a&&a.__coll)?ref(a.__coll+'/auto'):ref(segs.join('/')),
    runTransaction:async(_d,fn)=>{
      st.tx++;const buf=[];
      const tx={get:async r=>({exists:()=>store.has(r.path),data:()=>clone(store.get(r.path))}),
        set(r,d,o){buf.push({op:'set',ref:r,data:clone(d),merge:!!(o&&o.merge)});return tx;},
        update(r,d){buf.push({op:'update',ref:r,data:clone(d)});return tx;},
        delete(r){buf.push({op:'delete',ref:r});return tx;}};
      await fn(tx);
      buf.forEach(b=>{const p=b.ref.path;if(b.op==='delete')store.delete(p);else if(b.op==='update'||(b.op==='set'&&b.merge))store.set(p,Object.assign({},store.get(p)||{},b.data));else store.set(p,b.data);});
    },
    setDoc:async(r,d)=>{st.plain.push(r.path);store.set(r.path,clone(d));},
    updateDoc:async(r,d)=>{st.plain.push(r.path);store.set(r.path,Object.assign({},store.get(r.path),clone(d)));},
    getDocs:async c=>{
      st.getDocsCalls++;
      const n=c.__coll;
      if(st.delay[n])await st.delay[n];
      if(st.fail[n]){const e=new Error(st.fail[n].message||'boom');if(st.fail[n].code)e.code=st.fail[n].code;if(st.fail[n].once)delete st.fail[n];throw e;}
      const docs=[...store.keys()].filter(k=>k.startsWith(n+'/')).map(k=>({id:k.split('/').pop(),data:()=>clone(store.get(k))}));
      st.reads[n]=(st.reads[n]||0)+docs.length;
      return{metadata:{fromCache:!!st.fromCache[n]},docs};
    }
  };
  return{store,st,api,seed:(coll,id,d)=>store.set(coll+'/'+id,clone(d)),keys:p=>[...store.keys()].filter(k=>k.startsWith(p))};
}
const U=(u,role)=>({uid:'x-'+u,name:u[0].toUpperCase()+u.slice(1),u,role:role||'owner',email:u+'@groovy.op'});
const fixPass=(i,o)=>Object.assign({id:'GP-'+String(100+i),ts:2e12-i*1e6,gpType:'garments',article:'Art '+i,spec:'s',dest:'Party '+(i%7),date:'2026-11-'+String(1+i%28).padStart(2,'0'),time:'10:00',gpReason:'process',expectReturn:i%17===0,expectedBack:'2026-11-20',totalUnits:100+i,name:'X',issuer:'X',items:[{size:'M',units:10,bundles:[5,5]}],willComeBack:i%17===0},o||{});
function app(user,o){
  o=o||{};
  const fs=makeFs();
  const g=Object.assign({},fs.api,{
    allPasses:[],allReturns:[],allGPEditRequests:[],allFabricInventory:[],allFabricMovements:[],allFabricIn:[],
    gpActiveTab:'outward',gpPage:1,gpRowIdx:0,currentPage:o.currentPage||'board-canvas',
    _posLoadFailed:o.posFailed===undefined?null:o.posFailed,_posLoadAt:o.posAt===undefined?null:o.posAt,
    loadData:async()=>{g.__loads=(g.__loads||0)+1;},
    auth:{currentUser:{getIdToken:async()=>{fs.st.tokenRefreshes++;return'tok';}}}
  },o.globals||{});
  const a=loadApp({files:['js/gatepass.js'].concat(o.noLoad?[]:['js/gp-load.js','js/gp-edit.js']),session:user||U('afnan'),globals:g});
  a.fs=fs;a.g=g;installMint(a);
  return a;
}
function seed(a,np,nr){
  for(let i=0;i<np;i++){const p=fixPass(i);a.fs.seed('gatepasses',p.id,p);}
  for(let i=0;i<nr;i++){const r={id:'RET-'+String(100+i),ts:1.9e12-i*1e6,gpNum:'GP-'+String(100+i*17),returnedQty:5,unit:'pcs',sentQty:50,status:'Partial',date:'2026-11-12',receivedBy:'X'};a.fs.seed('returns',r.id,r);}
}
const reads=a=>Object.values(a.fs.st.reads).reduce((s,x)=>s+x,0);
const lastToast=a=>a.state.toasts[a.state.toasts.length-1]||'';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function fillGarments(a,o){
  o=o||{};
  a.el('gp-article').value='GST077 trousers';a.el('gp-dest').value='FebKnit';a.el('gp-spec').value='blue';
  a.el('gp-date').value='2026-12-11';a.el('gp-time').value='09:00';a.el('gp-type').value='garments';
  a.el('gp-sale-cust').value='';a.el('gp-sale-rate').value='';
  a.run("_gpSizes=[{size:'M',bundles:'10-10'}]");
  a.run("_gpWillBack='yes';_gpReason='process'");
}

// the pure helpers, run under four device zones in CHILD processes (TZ is read at process start)
function childDays(tz){
  const script=`
    const {loadApp}=require(${J(path.join(ROOT,'tests/harness'))});
    const g=require(${J(path.join(ROOT,'js/gp-load.js'))});
    const T=[Date.parse('2026-12-10T18:59:00Z'),Date.parse('2026-12-10T19:01:00Z'),Date.parse('2026-12-11T00:30:00Z'),Date.parse('2026-12-10T23:30:00Z')];
    const out={days:T.map(t=>g.gplDayOfMs(t)),times:T.map(t=>g.gplTimePkt(t)),
      over:T.map(t=>g.gplIsOverdue('2026-12-10',g.gplTodayPkt(t))),add:g.gplAddDays('2026-12-31',1)};
    const now=T[1];
    class FD extends Date{constructor(...x){super(...(x.length?x:[now]));}static now(){return now;}}
    const a=loadApp({files:['js/gatepass.js','js/gp-load.js'],globals:{Date:FD,allPasses:[],allReturns:[],allGPEditRequests:[]}});
    out.gpDayStr=a.run('_gpDayStr()');out.gpDayStrMs=a.run('_gpDayStr('+T[0]+')');
    out.gpOver=a.run("_gpIsOverdue({expectedBack:'2026-12-10'})");out.gpNotOver=a.run("_gpIsOverdue({expectedBack:'2026-12-11'})");
    out.tz=new Date(T[0]).getTimezoneOffset();
    console.log(JSON.stringify(out));process.exit(0);`;
  const r=cp.spawnSync(process.execPath,['-e',script],{env:Object.assign({},process.env,{TZ:tz}),encoding:'utf8',timeout:60000});
  try{return JSON.parse(String(r.stdout).trim().split('\n').pop());}catch(e){return{error:r.stderr||r.stdout||String(e)};}
}

module.exports=async function(){
  const s=suite('gatepass-speed');

  s.section('PKT days: the same answer under four device zones');
  {
    const want={days:['2026-12-10','2026-12-11','2026-12-11','2026-12-11'],times:['23:59','00:01','05:30','04:30'],over:[false,true,true,true],add:'2027-01-01'};
    const zones=['Asia/Karachi','UTC','America/Los_Angeles','Pacific/Kiritimati'];
    const res=zones.map(childDays);
    zones.forEach((z,i)=>{
      const r=res[i];
      s.ok(z+': the child ran ('+(r.error?String(r.error).slice(0,80):'tz offset '+r.tz)+')',!r.error);
      s.eq(z+': PKT day of four instants',J(r.days),J(want.days));
      s.eq(z+': PKT clock time',J(r.times),J(want.times));
      s.eq(z+': overdue against PKT today',J(r.over),J(want.over));
      s.eq(z+': add a day across a year end',r.add,want.add);
      s.eq(z+': _gpDayStr() is the PKT day (19:01 UTC is already the 11th)',r.gpDayStr,'2026-12-11');
      s.eq(z+': _gpDayStr(ms) of 18:59 UTC is still the 10th',r.gpDayStrMs,'2026-12-10');
      s.ok(z+': a pass expected back on the 10th is overdue on the 11th, one on the 11th is not',r.gpOver===true&&r.gpNotOver===false);
    });
    s.ok('the four zones really differ on this machine',new Set(res.map(r=>r.tz)).size>=3,res.map(r=>r.tz).join(','));
    const g=require(path.join(ROOT,'js/gp-load.js'));
    s.eq('junk in, nothing out',[g.gplDayOfMs('x'),g.gplDayOfMs(NaN),g.gplAddDays('2026-02-30',1),g.gplAddDays('nope',1)].join('|'),'|||');
    s.ok('overdue needs a real day string',!g.gplIsOverdue('garbage','2026-12-11')&&!g.gplIsOverdue('','2026-12-11')&&!g.gplIsOverdue('2026-1-5','2026-12-11'));
    s.eq('a month-end addition',g.gplAddDays('2026-02-28',1),'2026-03-01');
    s.eq('the age words',[g.gplAgeText(10000),g.gplAgeText(50000),g.gplAgeText(4*60000),g.gplAgeText(75*60000),g.gplAgeText(26*3600000),g.gplAgeText(3*86400000)].join(' | '),'just now | 1 min ago | 4 min ago | 1 h 15 min ago | 1 day ago | 3 days ago');
    const a=app(U('afnan'));
    a.run("window.switchGPTab('outward')");
    s.ok('the form time defaults to the PKT clock (HH:MM)',/id="gp-time" type="time" value="\d\d:\d\d"/.test(a.run('renderOutward()')));
    a.run("_gpWillBack='yes'");a.run("window.gpSetWillBack('yes')");
    const eb=a.el('gp-exp-back').value;
    s.eq('"expected back" defaults to seven PKT days ahead',eb,a.run('gplAddDays(gplTodayPkt(),7)'));
  }

  s.section('the line under the title: every state, honest');
  {
    const t0=2e12;
    const a=app(U('afnan'),{posAt:t0,posFailed:[]});
    const H=(now)=>a.run('gplStripHtml('+now+')');
    let h=H(t0+4*60000);
    s.ok('young copy: time and age, a Refresh button, no warning',/Updated \d\d:\d\d &middot; 4 min ago/.test(h)&&/Refresh<\/button>/.test(h)&&!/gpl-warn|gpl-err/.test(h),h);
    s.ok('the button is a labelled button',/<button type="button" class="gpl-btn" onclick="window\.gplRefresh\(\)" aria-label="Refresh gate pass data">/.test(h));
    h=H(t0+14*60000);
    s.ok('10 minutes or more: amber, says how old, Refresh stays',/gpl-warn/.test(h)&&/Data is 14 min old/.test(h)&&/Refresh<\/button>/.test(h),h);
    h=H(t0+9*60000+59000);
    s.ok('just under 10 minutes is still the quiet line',!/gpl-warn/.test(h));
    // a failed refresh with a copy in hand
    a.run("_gpl.returns.err='returns did not answer in 20 s'");
    h=H(t0+3*60000);
    s.ok('failed refresh with a copy: red alert naming it, the copy kept and dated, Retry',/role="alert"/.test(h)&&/Could not refresh returns \(returns did not answer in 20 s\)\. Showing the copy from \d\d:\d\d \(3 min ago\)\./.test(h)&&/Retry<\/button>/.test(h),h);
    a.run("_gpl.returns.err=''");
    // never loaded and failed
    const b=app(U('afnan'),{posAt:null,posFailed:['gatepasses','returns']});
    h=b.run('gplStripHtml(5)');
    s.ok('never loaded and failed: says nothing is shown, Retry, not "0 passes"',/Could not read gatepasses and returns\. Nothing is shown from it until it loads\./.test(h)&&/Retry<\/button>/.test(h)&&!/Updated/.test(h),h);
    const c=app(U('afnan'));
    s.ok('nothing loaded yet and nothing failed: "Loading", never an age',/Loading gate pass data/.test(c.run('gplStripHtml(5)'))&&!/Updated/.test(c.run('gplStripHtml(5)')));
    // offline and refreshing
    a.run('_gpl.offline=true');
    s.ok('offline: amber, says the copy is the one saved on this device',/Offline\. Showing the copy saved on this device/.test(H(t0+60000)));
    a.run('_gpl.offline=false;_gpl.busy=Promise.resolve()');
    h=H(t0+60000);
    s.ok('refreshing: the button stays (disabled, aria-disabled) so focus is not lost',/Refreshing&hellip;/.test(h)&&/aria-disabled="true" disabled/.test(h),h);
    a.run('_gpl.busy=null');
    // hostile text
    a.run("_gpl.passes.err='<img src=x onerror=alert(1)>'");
    h=H(t0+1000);
    s.ok('an error message is escaped',!/<img/.test(h)&&/&lt;img/.test(h),h);
    a.run("_gpl.passes.err=''");
    // the page head hosts it
    a.run("currentPage='gatepass'");
    s.ok('renderGatePass() carries #gp-fresh in the head and the four panes',/id="gp-fresh" class="gpl-fresh"/.test(a.run('renderGatePass()'))&&/id="gp-pane-outward"/.test(a.run('renderGatePass()'))&&/id="gp-pane-registry"/.test(a.run('renderGatePass()')));
    a.run('window.switchGPTab("outward")');
    s.ok('switching a tab paints the line',/gpl-age|gpl-note/.test(a.el('gp-fresh').innerHTML),a.el('gp-fresh').innerHTML);
  }

  s.section('gplReload reads three collections, not seven');
  {
    const a=app(U('afnan'));
    seed(a,536,25);
    for(let i=0;i<10;i++)a.fs.seed('gatepass_edit_requests','R'+i,{id:'R'+i,ts:1e12+i,status:'pending',type:'gp',targetId:'GP-100',action:'edit'});
    // other collections a loadData() would also read
    for(let i=0;i<336;i++)a.fs.seed('pos','PO-'+i,{id:'PO-'+i});
    for(let i=0;i<919;i++)a.fs.seed('fabric_movements','M'+i,{id:'M'+i});
    for(let i=0;i<214;i++)a.fs.seed('fabric_inventory','B'+i,{id:'B'+i});
    const r=await a.run('gplReload({})');
    s.ok('ok',r.ok===true,J(r));
    s.eq('exactly 571 documents (536 + 25 + 10), not the 2,251 of loadData()',reads(a),571);
    s.eq('only those three collections',Object.keys(a.fs.st.reads).sort().join(),'gatepass_edit_requests,gatepasses,returns');
    s.eq('allPasses replaced',a.run('allPasses.length'),536);
    s.eq('allReturns replaced',a.run('allReturns.length'),25);
    s.eq('the requests too',a.run('allGPEditRequests.length'),10);
    s.ok('the stamp moved to now',Math.abs(a.run('_gpl.passes.at')-Date.now())<5000);
    s.eq('no write of any kind',a.fs.st.plain.length+a.fs.st.tx,0);
    const before=reads(a);
    await a.run('gplReload({force:true,inventory:true})');
    s.eq('an explicit Refresh also reads the 214 fabric buckets (the roll picker needs them)',reads(a)-before,571+214);
    s.eq('allFabricInventory carries _id',a.run('allFabricInventory[0]._id!=null'),true);
  }

  s.section('it never rejects, names what failed, and a failed refresh keeps the old list');
  {
    const a=app(U('afnan'),{posAt:null,posFailed:null});
    seed(a,3,1);
    a.fs.st.fail.gatepasses={message:'boom'};a.fs.st.fail.returns={message:'nope'};
    let threw=false,r;try{r=await a.run('gplReload({})');}catch(e){threw=true;}
    s.ok('did not reject',!threw);
    s.ok('reports not ok and names both',r&&r.ok===false&&r.failed.join()==='gatepasses,returns',J(r));
    s.eq('nothing was ever loaded, so the names are recorded where the list cards read them',J(a.run('_posLoadFailed')),'["gatepasses","returns"]');
    s.eq('the lists were not blanked or filled',a.run('allPasses.length'),0);
    s.ok('the strip says could not read',/Could not read gatepasses and returns/.test(a.run('gplStripHtml()')),a.run('gplStripHtml()'));
    a.fs.st.fail={};
    const r2=await a.run('gplReload({})');
    s.ok('a later success clears the failure',r2.ok===true&&a.run('_posLoadFailed.length')===0,J(a.run('_posLoadFailed')));
    s.eq('and loads',a.run('allPasses.length'),3);
    // a failed REFRESH with a copy in hand
    a.fs.st.fail.gatepasses={message:'offline blip'};
    a.run('_gpl.lastTry=0');
    const r3=await a.run('gplReload({})');
    s.ok('failed refresh is not ok',r3.ok===false);
    s.eq('the old list is kept',a.run('allPasses.length'),3);
    s.eq('and _posLoadFailed is NOT filled (the lists keep showing the copy; the strip carries the news)',a.run('_posLoadFailed.length'),0);
    s.ok('the strip says could not refresh and keeps the time',/Could not refresh gatepasses/.test(a.run('gplStripHtml()')),a.run('gplStripHtml()'));
    // permission: one retry behind a token refresh
    const b=app(U('afnan'),{posAt:null,posFailed:null});seed(b,2,0);
    b.fs.st.fail.gatepasses={message:'Missing or insufficient permissions.',code:'permission-denied',once:true};
    const rb=await b.run('gplReload({})');
    s.ok('a permission refusal is retried once after refreshing the token, then succeeds',rb.ok===true&&b.fs.st.tokenRefreshes===1&&b.run('allPasses.length')===2,J(rb)+' tokens '+b.fs.st.tokenRefreshes);
    const c=app(U('afnan'),{posAt:null,posFailed:null});seed(c,2,0);
    c.fs.st.fail.gatepasses={message:'Missing or insufficient permissions.',code:'permission-denied'};
    const rc=await c.run('gplReload({})');
    s.ok('a permanent refusal says so in words the rules owner can act on',!rc.ok&&/permission denied: check that the published firestore\.rules/.test(c.run('_gpl.passes.err')),c.run('_gpl.passes.err'));
    // a read that never answers
    const d=app(U('afnan'),{posAt:null,posFailed:null});seed(d,2,0);
    d.run('_gpl.readMs=40');d.fs.st.delay.gatepasses=new Promise(()=>{});
    const rd=await d.run('gplReload({})');
    s.ok('a read that never answers gives up (bounded) and is named',!rd.ok&&/gatepasses did not answer in 0 s/.test(d.run('_gpl.passes.err')),d.run('_gpl.passes.err'));
    s.eq('and the page still resolved',d.run('_gpl.busy'),null);
  }

  s.section('an offline-cache answer never replaces a copy read from the server');
  {
    const a=app(U('afnan'),{posAt:null,posFailed:null});seed(a,5,0);
    await a.run('gplReload({})');
    s.eq('server copy loaded',a.run('allPasses.length'),5);
    a.fs.seed('gatepasses','GP-999',fixPass(99,{id:'GP-999'}));
    a.fs.st.fromCache.gatepasses=true;a.run('_gpl.lastTry=0');
    await a.run('gplReload({})');
    s.eq('the device copy was ignored (memory is at least as new)',a.run('allPasses.length'),5);
    s.ok('and the strip says offline',/Offline\. Showing the copy saved on this device/.test(a.run('gplStripHtml()')));
    const b=app(U('afnan'),{posAt:null,posFailed:null});seed(b,4,0);b.fs.st.fromCache.gatepasses=true;b.fs.st.fromCache.returns=true;
    await b.run('gplReload({})');
    s.eq('with nothing loaded yet, the device copy is better than nothing',b.run('allPasses.length'),4);
    s.eq('but it is never stamped as a fresh read',b.run('_gpl.passes.at'),0);
    s.ok('and the page says offline, not "Updated just now"',/Offline/.test(b.run('gplStripHtml()'))&&!/Updated/.test(b.run('gplStripHtml()')),b.run('gplStripHtml()'));
    const c=app(U('afnan'),{posAt:Date.now()-5000,posFailed:[]});
    c.run('navigator.onLine=false');
    const rc=await c.run('gplReload({})');
    s.ok('offline: no read is attempted',rc.offline===true&&c.fs.st.getDocsCalls===0);
  }

  s.section('overlapping a write: the answer is dropped, not applied over it');
  {
    const a=app(U('afnan'),{posAt:null,posFailed:null});seed(a,3,0);
    let release;a.fs.st.delay.gatepasses=new Promise(r=>{release=r;});
    const p=a.run('gplReload({})');
    a.run('gplMarkWrite()');           // a write started while the read was in flight
    a.run("allPasses=[{id:'GP-NEW',ts:9e12}]");
    release();
    const r=await p;
    s.ok('skipped as a write overlap',r.skipped==='write-overlap',J(r));
    s.eq('the page copy (with the new pass) was NOT overwritten by the older answer',a.run('allPasses.map(p=>p.id).join()'),'GP-NEW');
    s.ok('and one more read is queued for when the write has settled',a.run('_gpl.rerun')===true);
    const b=app(U('afnan'),{posAt:null,posFailed:null});seed(b,3,0);
    b.run('_gpl.writing=1');
    const rb=await b.run('gplReload({})');
    s.ok('a reload requested while a write is running does not read at all',rb.skipped==='writing'&&b.fs.st.getDocsCalls===0);
    const c=app(U('afnan'),{posAt:null,posFailed:null});seed(c,3,0);
    const pp=c.run('gplReload({})'),qq=c.run('gplReload({})');
    s.ok('two callers share one read (single flight)',pp===qq);
    await pp;
    s.eq('three collections once',c.fs.st.getDocsCalls,3);
  }

  s.section('when does the page re-read? never at first paint, only when old');
  {
    const now=Date.now();
    const a=app(U('afnan'),{currentPage:'gatepass',posAt:now-5000,posFailed:[]});seed(a,3,0);
    s.eq('a 5 s old copy: nothing is read',a.run('gplEnsureFresh()'),null);
    a.run('_gpl.passes.at=0;_gpl.returns.at=0;_gpl.seeded=true');
    a.g._posLoadAt=null;a.run('_posLoadAt=null');
    s.ok('nothing loaded: it reads',a.run('gplEnsureFresh()')!==null);
    await a.run('gplReload({})');
    const b=app(U('afnan'),{currentPage:'gatepass',posAt:now-61000,posFailed:[]});seed(b,3,0);
    const pb=b.run('gplEnsureFresh()');
    s.ok('a copy older than 60 s: it reads (in the background, after the paint)',pb!==null);
    await pb;
    s.eq('and only the three collections',Object.keys(b.fs.st.reads).sort().join(),'gatepass_edit_requests,gatepasses,returns');
    s.eq('right after a try, no second read within a minute',b.run('gplEnsureFresh()'),null);
    const c=app(U('afnan'),{currentPage:'dashboard',posAt:now-9e6,posFailed:[]});
    s.eq('on another page it does nothing',c.run('gplEnsureFresh()'),null);
    const d=app(U('afnan'),{currentPage:'gatepass',posAt:now-9e6,posFailed:[]});
    d.run('gplMarkWrite()');
    s.eq('right after a local write it waits (the copy was just patched)',d.run('gplEnsureFresh()'),null);
    // opening the page (renderPage -> switchGPTab) paints before any read
    const e=app(U('afnan'),{currentPage:'gatepass',posAt:now-9e6,posFailed:[]});seed(e,3,0);
    e.run("window.switchGPTab('outward')");
    s.eq('switchGPTab paints synchronously, with no read yet',e.fs.st.getDocsCalls,0);
    s.ok('and the first paint already shows the old-copy warning',/Data is .* old/.test(e.el('gp-fresh').innerHTML),e.el('gp-fresh').innerHTML);
    await sleep(30);
    s.ok('the background read follows',e.fs.st.getDocsCalls>=3,'calls '+e.fs.st.getDocsCalls);
    s.eq('opening the page wrote nothing',e.fs.st.plain.length+e.fs.st.tx,0);
    // after a FAILED read it does not hammer: one try a minute, then it tries again
    const f=app(U('afnan'),{currentPage:'gatepass',posAt:null,posFailed:null});seed(f,2,0);
    f.fs.st.fail.gatepasses={message:'down'};
    await f.run('gplReload({})');
    s.eq('state after a failed first read is error',f.run('gplFreshness().state'),'error');
    s.eq('a tab switch right after the failure does not read again',f.run('gplEnsureFresh()'),null);
    s.eq('the failed read was tried once, not hammered',f.fs.st.getDocsCalls,3);
    f.run('_gpl.lastTry=Date.now()-61000');f.fs.st.fail={};
    const pf=f.run('gplEnsureFresh()');
    s.ok('a minute later it tries again',pf!==null);
    await pf;
    s.eq('and recovers',f.run('allPasses.length')+':'+f.run('gplFreshness().state'),'2:ok');
    // the Retry button of a list error card re-reads only what this page needs
    const g2=app(U('afnan'),{currentPage:'gatepass',posAt:null,posFailed:['gatepasses']});seed(g2,2,0);
    g2.run('window.gpRetryLoad=async()=>{window.__old=1}');g2.run('gplInit()');
    await g2.run('window.gpRetryLoad()');
    s.ok('the list-card Retry no longer reloads everything',(g2.g.__loads||0)===0&&g2.fs.st.getDocsCalls===3&&g2.run('window.__old')!==1);
    s.eq('and the failure name is cleared once it loaded',a.run('1')===1&&g2.run('_posLoadFailed.length'),0);
  }

  s.section('issuing a pass: zero reads afterwards, the new pass is first');
  {
    const a=app(U('afnan'),{currentPage:'gatepass',posAt:Date.now(),posFailed:[]});
    seed(a,5,0);
    await a.run('gplReload({})');
    a.fs.st.reads={};a.fs.st.getDocsCalls=0;
    a.run("window.switchGPTab('outward')");
    fillGarments(a);
    await a.run('window.submitGP()');
    const ids=a.fs.keys('gatepasses/').map(k=>k.split('/')[1]);
    s.eq('a new pass was written',ids.length,6);
    s.eq('no collection was re-read after the write',a.fs.st.getDocsCalls,0);
    s.eq('loadData() (seven collections, HRM, products) did not run',a.g.__loads||0,0);
    s.eq('the new pass is first in the page copy',a.run('allPasses[0].id'),'GP-105');
    s.eq('and equals what was stored',J(a.run('allPasses[0]')),J(a.fs.store.get('gatepasses/GP-105')));
    s.eq('exactly one copy of it',a.run('allPasses.filter(p=>p.id==="GP-105").length'),1);
    s.eq('the next number is floored above it with no reload',a.run('(function(){return _gpNumberOf(allPasses[0].id)})()'),105);
    s.eq('one transaction, no stray writes',a.fs.st.tx+':'+a.fs.st.plain.length,'1:0');
    s.ok('the toast says issued',/GP-105 issued/.test(lastToast(a)),lastToast(a));
    // the old build, for contrast (no gp-load.js): loadData runs
    const b=app(U('afnan'),{noLoad:true});seed(b,5,0);
    b.run("window.switchGPTab('outward')");fillGarments(b);
    b.ctx.allPasses.push(...[...b.fs.store.keys()].map(k=>b.fs.store.get(k)));
    await b.run('window.submitGP()');
    s.eq('without the module the old reload still runs (fallback)',b.g.__loads||0,1);
  }

  s.section('recording a return (Stage 4 path): no reload, only the pass\'s own documents are read');
  {
    const {makeFs:makeFs4}=require('./gp-fs');
    const f=makeFs4();
    const p={id:'GP-300',ts:1,gpType:'garments',gpReason:'process',expectReturn:true,totalUnits:100,items:[],dest:'FebKnit',article:'Tee',date:'2026-12-01'};
    f.put('counters/main',{pos:1,gatepasses:300,bundles:1,returns:50});
    f.put('gatepasses/GP-300',p);f.put('returns/RET-050',{id:'RET-050',ts:1e12,gpNum:'GP-299',returnedQty:1,unit:'pcs',sentQty:1,status:'Complete'});
    const a=loadApp({files:['js/gatepass.js','js/gp-load.js'],session:U('afnan'),globals:Object.assign({},f.api,{
      allPasses:[clone(p)],allReturns:[{id:'RET-050',ts:1e12,gpNum:'GP-299',returnedQty:1,unit:'pcs',sentQty:1,status:'Complete'}],allGPEditRequests:[],allFabricInventory:[],allFabricMovements:[],allFabricIn:[],
      gpActiveTab:'returns',gpPage:1,gpRowIdx:0,currentPage:'gatepass',_posLoadAt:Date.now(),_posLoadFailed:[],loadData:async()=>{a.g=(a.g||0)+1;}})});
    installMint(a);
    const gebi=a.ctx.document.getElementById.bind(a.ctx.document);
    a.ctx.document.getElementById=id=>{const n=gebi(id);if(n&&!n.scrollIntoView)n.scrollIntoView=()=>{};return n;};
    a.run("window.switchGPTab('returns')");
    a.run("window.gpPickReturn('GP-300')");
    a.el('ret2-qty').value='40';a.el('ret2-date').value='2026-12-11';a.el('ret2-notes').value='';
    f.st.reads.length=0;
    await a.run('window.submitReturn()');
    s.eq('one new return exists in the store',f.keys('returns/').length,2);
    s.eq('loadData() did not run',a.g||0,0);
    s.ok('no broad collection read: only the pass and a filtered read of its own returns ('+f.st.reads.join(' | ')+')',f.st.reads.every(r=>/^getDoc |where$/.test(r)),f.st.reads.join(' | '));
    s.eq('allReturns has it first',a.run('allReturns.length+":"+allReturns[0].gpNum'),'2:GP-300');
    s.eq('the pass copy follows (40 back, Partial, still expecting)',J(a.run('(({returnedQty,returnStatus,expectReturn})=>({returnedQty,returnStatus,expectReturn}))(allPasses[0])')),J({returnedQty:40,returnStatus:'Partial',expectReturn:true}));
    a.run("window.gpPickReturn('GP-300')");
    a.el('ret2-qty').value='60';a.el('ret2-date').value='2026-12-11';
    await a.run('window.submitReturn()');
    s.eq('the second load completes it in memory',J(a.run('(({returnedQty,returnStatus,expectReturn})=>({returnedQty,returnStatus,expectReturn}))(allPasses[0])')),J({returnedQty:100,returnStatus:'Complete',expectReturn:false}));
    s.ok('and it leaves Outstanding on screen',/Nothing outstanding/.test(a.el('gp-outstanding').innerHTML),a.el('gp-outstanding').innerHTML.slice(0,80));
    s.eq('the stored pass agrees',f.store.get('gatepasses/GP-300').returnStatus,'Complete');
    s.eq('no reload at all',a.g||0,0);
    // the write guard counted it and let go
    s.eq('write counter back to 0',a.run('_gpl.writing'),0);
    a.run('navigator.onLine=false');
    await a.run('window.submitReturn()');
    s.ok('offline: the same handler refuses before anything is attempted',/You are offline\. Recording a return needs a connection/.test(lastToast(a)),lastToast(a));
  }

  s.section('tabs: the Outward form is kept, the other tabs rebuild as before');
  {
    const a=app(U('afnan'),{currentPage:'gatepass',posAt:Date.now(),posFailed:[]});
    seed(a,20,3);
    await a.run('gplReload({})');
    a.run("window.__ro=0;window.__rg=0;var __o=renderOutward;renderOutward=function(){window.__ro++;return __o();};var __g=renderGPPage;renderGPPage=function(){window.__rg++;return __g();};");
    a.run("window.switchGPTab('outward')");
    s.eq('first visit builds the form',a.run('window.__ro'),1);
    a.run("window.switchGPTab('returns')");
    s.eq('Outward pane hidden while on Returns',a.el('gp-pane-outward').style.display,'none');
    s.eq('Returns pane shown',a.el('gp-pane-returns').style.display,'');
    a.run("window.switchGPTab('registry')");
    s.eq('Registry pane shown, Returns hidden',a.el('gp-pane-registry').style.display+'|'+a.el('gp-pane-returns').style.display,'|none');
    a.run("window.switchGPTab('outward')");
    s.eq('coming back does NOT rebuild the form (what was typed is still there)',a.run('window.__ro'),1);
    s.eq('Outward pane shown again',a.el('gp-pane-outward').style.display,'');
    s.eq('the list was not redrawn either (nothing changed)',a.run('window.__rg'),1);
    // data changes while away
    a.run("window.switchGPTab('returns')");
    a.run("allPasses=[Object.assign({},allPasses[0],{id:'GP-777',ts:9e12})].concat(allPasses)");
    a.run("window.switchGPTab('outward')");
    s.eq('data changed while away: the LIST is redrawn, the form is not',a.run('window.__ro+":"+window.__rg'),'1:2');
    s.ok('and the new pass is in it',/GP-777/.test(a.el('gp-list-body').innerHTML));
    // Returns starts clean every time
    a.run("window.switchGPTab('returns')");a.run("window.gpFindReturn('GP-1')");
    a.run("window.switchGPTab('outward')");a.run("window.switchGPTab('returns')");
    s.eq('Returns still starts with no filter each visit',a.run('_gpRetFind'),'');
    // without the module every visit builds
    const b=app(U('afnan'),{noLoad:true});seed(b,3,0);
    b.run("window.__ro=0;var __o=renderOutward;renderOutward=function(){window.__ro++;return __o();};");
    b.run("window.switchGPTab('outward')");b.run("window.switchGPTab('returns')");b.run("window.switchGPTab('outward')");
    s.eq('(for contrast) without the module the form is rebuilt on every visit',b.run('window.__ro'),2);
    // a background reload repaints bodies only
    const c=app(U('afnan'),{currentPage:'gatepass',posAt:Date.now(),posFailed:[]});seed(c,6,0);
    c.run("window.switchGPTab('registry')");
    c.run("window.__rs=0;var __r=renderGPRegistry;renderGPRegistry=function(){window.__rs++;return __r();};");
    c.fs.seed('gatepasses','GP-555',fixPass(55,{id:'GP-555'}));
    await c.run('gplReload({force:true})');
    s.eq('a background answer redraws the registry LIST, never its search box and filters',c.run('window.__rs'),0);
    s.ok('the list shows the new pass',/GP-555/.test(c.el('gp-reg-body').innerHTML));
  }

  s.section('50 rows, then Show more');
  {
    const a=app(U('afnan'),{noLoad:true});
    for(let i=0;i<120;i++){const r={id:'RET-'+String(100+i),ts:2e12-i*1e6,gpNum:'GP-X',returnedQty:1,unit:'pcs',sentQty:9,status:'Partial',date:'2026-11-12',receivedBy:'X'};a.ctx.allReturns.push(r);}
    a.run("window.switchGPTab('returns')");
    const rows=()=>(a.el('ret-list-body').innerHTML.match(/class="gp-ret-row"/g)||[]).length;
    s.eq('120 returns draw 50',rows(),50);
    s.ok('with a button saying how many more',/Show more \(70 more of 120\)/.test(a.el('ret-list-body').innerHTML));
    a.run('window.gpRetMore()');
    s.eq('Show more adds 50',rows(),100);
    a.run('window.gpRetMore()');
    s.eq('and then the rest, with no button',rows()+':'+/Show more/.test(a.el('ret-list-body').innerHTML),'120:false');
    a.run("window.switchGPTab('outward')");a.run("window.switchGPTab('returns')");
    s.eq('leaving and coming back starts at 50 again',rows(),50);
    const b=app(U('afnan'),{noLoad:true});
    for(let i=0;i<70;i++){b.ctx.allPasses.push(fixPass(i,{id:'GP-'+(200+i),expectReturn:true,totalUnits:100,items:[]}));}
    b.run("window.switchGPTab('returns')");
    const cards=()=>(b.el('gp-outstanding').innerHTML.match(/window\.gpPickReturn\(/g)||[]).length;
    s.eq('70 outstanding passes draw 50 cards',cards(),50);
    s.ok('and offer the other 20',/Show more \(20 more of 70\)/.test(b.el('gp-outstanding').innerHTML));
    b.run('window.gpOutMore()');
    s.eq('Show more draws them all',cards(),70);
  }

  s.section('offline: said before anything is attempted, and the handler is not run');
  {
    const a=app(U('afnan'),{currentPage:'gatepass',posAt:Date.now(),posFailed:[]});
    seed(a,2,0);
    a.run("window.switchGPTab('outward')");fillGarments(a);
    a.run('navigator.onLine=false');
    await a.run('window.submitGP()');
    s.ok('the toast names the action and says nothing was saved',/You are offline\. Issuing a pass needs a connection, so nothing was saved\. What you entered is kept\./.test(lastToast(a)),lastToast(a));
    s.eq('no transaction was started',a.fs.st.tx,0);
    s.eq('and no pass written',a.fs.keys('gatepasses/').length,2);
    s.eq('the write counter is untouched (it never started)',a.run('_gpl.writing'),0);
    const r=await a.run("window.gpTrackReturn('GP-100')");
    s.ok('a manage action gets an object back, like the real one',r&&r.ok===false&&r.code==='offline',J(r));
    a.run('navigator.onLine=true');
    await a.run('window.submitGP()');
    s.eq('online again, the same form saves',a.fs.keys('gatepasses/').length,3);
    s.eq('and the counter went back to 0',a.run('_gpl.writing'),0);
    s.ok('the wrap keeps the return value of a manage action',(await a.run("window.gpTrackReturn('GP-NOPE')")).code==='missing');
    s.ok('every write handler is wrapped exactly once',['submitGP','submitReturn','gpActConfirm','gpTrackReturn','gpCloseShort','gpReopen','gpeEditGo','gpeRemoveGo','gpeDeleteGo','gpeReturnRequestGo','gpeRejectGo','gpRetModalGo','gpApproveRequest','gpRejectRequest'].every(n=>a.run('window.'+n+'&&window.'+n+'.__gpl===true')));
  }

  s.section('source rules');
  {
    const gp=fsx.readFileSync(path.join(ROOT,'js/gatepass.js'),'utf8');
    const gl=fsx.readFileSync(path.join(ROOT,'js/gp-load.js'),'utf8');
    const css=fsx.readFileSync(path.join(ROOT,'css/main.css'),'utf8');
    const idx=fsx.readFileSync(path.join(ROOT,'index.html'),'utf8');
    const sw=fsx.readFileSync(path.join(ROOT,'sw.js'),'utf8');
    s.ok('no UTC day slice anywhere in the gate pass files',!/toISOString\(\)\s*\.\s*(slice|split)/.test(gp.split('\n').filter(l=>!/^\s*\/\//.test(l)).join('\n'))&&(gl.match(/toISOString\(\)\.slice\(0,10\)/g)||[]).length===2,String((gl.match(/toISOString\(\)\.slice\(0,10\)/g)||[]).length));
    const gpp=fsx.readFileSync(path.join(ROOT,'js/gp-parties.js'),'utf8');
    s.ok('the settings change log (Stage 6) shows the PKT day of a change, not the UTC day',/gplDayOfMs\(x\.at \|\| 0\)/.test(gpp));
    s.ok('the form no longer reads the device clock for its default time',!/new Date\(\)\.toTimeString\(\)/.test(gp.replace(/typeof gplTimePkt==='function'\?gplTimePkt\(\):new Date\(\)\.toTimeString\(\)\.slice\(0,5\)/,'')));
    const loads=(gp.match(/await loadData\(\)/g)||[]);
    const guarded=(gp.match(/if\(!\(typeof gplAfterIssue==='function'[^\n]*\)\)await loadData\(\)/g)||[]);
    s.eq('the only loadData() calls left in the module are the issue fallback and the Retry of a list error card',loads.length+':'+guarded.length,'2:1');
    s.ok('index.html loads gp-load.js after gatepass.js, gp-core.js and gp-parties.js, once',idx.indexOf('/js/gp-load.js')>idx.indexOf('/js/gp-parties.js')&&idx.indexOf('/js/gp-parties.js')>idx.indexOf('/js/gp-core.js')&&idx.indexOf('/js/gp-core.js')>idx.indexOf('/js/gatepass.js')&&(idx.match(/gp-load\.js/g)||[]).length===1);
    s.ok('and the service worker precaches it',/'\/js\/gp-load\.js'/.test(sw));
    const blk=(css.match(/\/\* gate-pass-stage5 START \*\/([\s\S]*?)\/\* gate-pass-stage5 END \*\//)||[])[1]||'';
    s.ok('the CSS block exists, is tokens only (no literal colour)',blk.length>200&&!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(blk));
    s.ok('background timers cannot keep a node process alive (the layout probe once hung on the 30 s age timer)',/function _gplT\(fn,ms\)\{const t=setTimeout\(fn,ms\);if\(t&&typeof t==='object'&&typeof t\.unref==='function'\)t\.unref\(\)/.test(gl)&&/_gpl\.tick=_gplT\(/.test(gl));
    s.ok('no emoji in the new module',!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(gl));
    s.ok('no native dialog in the new module',!/\b(confirm|alert|prompt)\(/.test(gl.replace(/alert\(1\)/g,'')));
    s.ok('every name is gpl/_gpl/GPL_ prefixed (one lexical scope with every other file)',(gl.match(/^(?:const|let|var|function|async function)\s+([A-Za-z_$][\w$]*)/gm)||[]).every(m=>/\s_?(gpl|GPL_)/i.test(m)||/\s_gplEsc|\s_GPL|\s_gpl/.test(m)),(gl.match(/^(?:const|let|var|function|async function)\s+([A-Za-z_$][\w$]*)/gm)||[]).filter(m=>!/\s_?(gpl|GPL_)/i.test(m)).join());
    s.ok('_fabToday uses the PKT day when the module is present',/function _fabToday\(\)\{return typeof gplTodayPkt==='function'\?gplTodayPkt\(\):/.test(fsx.readFileSync(path.join(ROOT,'js/fabric.js'),'utf8')));
    s.ok('the strip button is labelled and 40px tall',/aria-label="/.test(gl)&&/\.gpl-btn\{min-height:40px/.test(blk));
  }

  return s;
};
