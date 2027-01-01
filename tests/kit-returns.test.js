/* Returns scan, the new look (kit screen 'ReturnsScan', task 08): js/warehouse-returns.js + ui-kit/src/logic/returns.js.
   The same work is done twice over the same made-up data: once by pressing today's buttons, once through the actions the new screen's buttons run. Both must call the same
   functions with the same arguments and leave the same documents. Also: the look-only login never reaches a save, a scan is never left in another box, the restock choice
   is only text in the note, and today's screen comes back when the kit does not load. NOT proved here: the drawing itself, sound, a real scanner, a real phone. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),url=require('url');
const {suite,ROOT}=require('./harness');
const old=require('./warehouse-returns.test.js');
const CN=old._CN,J=JSON.stringify,read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const settle=async()=>{for(let i=0;i<14;i++)await new Promise(r=>setTimeout(r,0));};
const SPIED=['wrtScan','wrtSave','wrtVoid','wrtClear','wrtRecordUnmatched','wrtConfirmMismatch','wrtFormSet','wrtReload','wrtLoadAwaiting','wrtLoadReceived','wrtLoadDenim'];

function env(kit,o){
  o=o||{};
  const cap={},g=Object.assign({matchMedia:()=>({matches:false}),performance},o.globals||{});
  if(kit)Object.assign(g,{kitEnabled:k=>k==='ReturnsScan',kitMount:(host,name,props,fall,key)=>{Object.assign(cap,{host,name,props,fall,key});return Promise.resolve(true);}});
  const E=old._mkEnv(Object.assign({},o,{globals:g}));
  E.calls=[];E.cap=cap;
  const w=E.a.ctx.window;if(w&&!w.addEventListener)w.addEventListener=()=>{};
  vm.runInContext(read('js/scan-box.js').replace(/if\(typeof module[\s\S]*$/,''),E.a.ctx);
  E.a.ctx.__calls=E.calls;
  SPIED.forEach(f=>E.R(`{const real=${f};${f}=function(){__calls.push(['${f}',Array.from(arguments)]);return real.apply(this,arguments);};}`));
  E.open=async()=>{
    if(!kit)return E.mount();
    const d=E.a.ctx.document,h=d.createElement('div');h.id='wrt-kit';E.dom.main.appendChild(h);
    E.R('_wrtKitMount()');await settle();
  };
  E.A=()=>cap.props.actions;E.S=()=>cap.props.store.get();
  return E;
}
// what is on file, without the clock and the random event ids
const onFile=E=>Object.keys(E.store).filter(k=>/^(courier_returns|project_denim_returns)\//.test(k)).map(k=>[k.replace(/events\/.*/,'events/*'),J(E.store[k],(n,v)=>/At$|^at$/.test(n)?0:v)]).sort((a,b)=>J(a)<J(b)?-1:1);
const said=E=>E.calls.filter(c=>c[0]!=='wrtFormSet').map(c=>[c[0],c[1].filter(x=>x!==undefined&&typeof x!=='object')]);   // a click event passed along by today's buttons is not an argument

module.exports=async function(){
  const s=suite('kit-returns');
  const L=await import(url.pathToFileURL(path.join(ROOT,'ui-kit/src/logic/returns.js')).href);

  // name -> [today's presses, the new screen's presses]. scan = the scan box + Enter in both.
  const type=(E,id,v,ev)=>{const n=E.id(id);n.value=v;E.dom.dispatch(n,ev);};
  const click=(E,l)=>{const b=E.btn(l);if(!b)throw new Error('no button '+l);E.dom.click(b);};
  const PAIRS={
    'an ordinary parcel: Receive':[async E=>{await E.scan(CN.CN_ORD);click(E,'Receive (Enter)');},async E=>{E.A().scan(CN.CN_ORD);await settle();E.A().save();}],
    'an ordinary parcel: an empty Enter receives it':[async E=>{await E.scan(CN.CN_ORD);await E.scan('');},async E=>{E.A().scan(CN.CN_ORD);await settle();E.A().scan('');}],
    'damaged, with a note':[async E=>{await E.scan(CN.CN_ORD);type(E,'wrt-cond','damaged','change');type(E,'wrt-note','Torn box','input');click(E,'Receive (Enter)');},
      async E=>{E.A().scan(CN.CN_ORD);await settle();E.A().form(-1,'cond','damaged');E.A().form(0,'note','Torn box');E.A().save();}],
    'a denim parcel, counted per line':[async E=>{await E.scan(CN.CN_MIX);type(E,'wrt-q-1','1','change');type(E,'wrt-c-0','damaged','change');click(E,'Receive');},
      async E=>{E.A().scan(CN.CN_MIX);await settle();E.A().form(1,'qty','1');E.A().form(0,'lcond','damaged');E.A().save();}],
    'PostEx does not say returned: confirm, then Receive':[async E=>{await E.scan(CN.CN_DELIV);click(E,'Yes, the box is here');await settle();click(E,'Receive (Enter)');},
      async E=>{E.A().scan(CN.CN_DELIV);await settle();E.A().confirm();await settle();E.A().save();}],
    'not on PostEx: record it with a note':[async E=>{await E.scan('99999999999999');click(E,'Record anyway');await settle();type(E,'wrt-note','A box without a label','input');click(E,'Receive');},
      async E=>{E.A().scan('99999999999999');await settle();E.A().record();await settle();E.A().form(0,'note','A box without a label');E.A().save();}],
    'not on PostEx: no note, so nothing is saved':[async E=>{await E.scan('99999999999999');click(E,'Record anyway');await settle();click(E,'Receive');},
      async E=>{E.A().scan('99999999999999');await settle();E.A().record();await settle();E.A().save();}],
    'a split order: pick the box':[async E=>{await E.scan('6020');click(E,'This one');await settle();},async E=>{E.A().scan('6020');await settle();E.A().pick(E.S().card.cands[0].cn);await settle();}],
    'a split order: Cancel':[async E=>{await E.scan('6020');click(E,'Cancel');},async E=>{E.A().scan('6020');await settle();E.A().unpick();}],
    'Cancel a parcel that is ready':[async E=>{await E.scan(CN.CN_ORD);click(E,'Cancel');},async E=>{E.A().scan(CN.CN_ORD);await settle();E.A().clear();}],
    'void with a reason, then receive again':[async E=>{await E.scan(CN.CN_ORD);click(E,'Receive (Enter)');await settle();E.R('_wrt.tab="recv"');E.R('_wrtPaint()');click(E,'Void...');type(E,'wrt-void-reason','Wrong box','input');click(E,'Void receipt');await settle();click(E,'Receive again');await settle();click(E,'Receive (Enter)');},
      async E=>{E.A().scan(CN.CN_ORD);await settle();E.A().save();await settle();E.A().void(CN.CN_ORD,'Wrong box');await settle();E.A().scan(CN.CN_ORD);await settle();E.A().save();}],
    'Refresh':[async E=>click(E,'Refresh'),async E=>E.A().refresh()],
  };
  s.section('the same buttons, the same functions, the same documents');
  for(const [name,[a,b]] of Object.entries(PAIRS)){
    const X=env(false),Y=env(true);await X.open();await Y.open();X.calls.length=0;Y.calls.length=0;
    try{await a(X);await settle();await b(Y);await settle();}catch(e){s.ok(name+' ran',false,String(e&&e.stack||e).slice(0,300));continue;}
    s.eq(name+': the same calls with the same arguments',J(said(Y)),J(said(X)));
    s.eq(name+': the same documents',J(onFile(Y)),J(onFile(X)));
    s.eq(name+': as many saves',Y.hook.commits,X.hook.commits);
  }
  {const X=env(false,{fail:{courier_returns:true,project_denim_products:true}}),Y=env(true,{fail:{courier_returns:true,project_denim_products:true}});await X.open();await Y.open();X.calls.length=0;Y.calls.length=0;
    s.ok('unreadable receipts are named on the new screen too',Y.S().await.state==='error'&&/courier_returns/.test(Y.S().await.err)&&Y.S().tiles.await===''&&!!Y.S().denimErr);
    X.dom.all(X.dom.main,n=>n.tagName==='BUTTON'&&n.textContent==='Retry').forEach(b=>X.dom.click(b));Y.A().loadDenim();Y.A().loadAwaiting(Y.S().await.all);await settle();
    s.eq('Try again reads what today\'s Retry reads',J(said(Y).sort()),J(said(X).sort()));}
  {const X=env(false,{autoDefault:true}),Y=env(true,{autoDefault:true});await X.open();await Y.open();await X.scan(CN.CN_ORD);Y.A().scan(CN.CN_ORD);await settle();
    s.ok('straight away: one scan saves an ordinary parcel in both',X.hook.commits===1&&Y.hook.commits===1&&J(onFile(X))===J(onFile(Y))&&Y.S().card.kind==='saved');
    Y.A().auto(false);s.eq('the switch is the one today\'s screen keeps on this device',Y.ls['groovy-wrt-auto'],'0');}

  s.section('who may do what');
  for(const u of ['claude','arfat','raees']){
    const E=env(true,{session:{u,name:u,role:'manager'},globals:{qaCanLook:()=>u==='claude'}});await E.open();
    const A=E.A(),n=E.hook.runs;A.scan(CN.CN_ORD);await settle();A.scan('');A.save();A.record();A.confirm();A.void(CN.CN_ORD,'a reason');A.pick(CN.CN_ORD);await settle();
    s.ok(u+': no button reaches a save',E.hook.runs===n&&E.hook.commits===0&&onFile(E).length===0);
    s.ok(u+(u==='claude'?' may look, and the screen says it is view only':' sees "No access" and nothing is read'),u==='claude'?E.S().look===true&&E.S().denied===false&&E.S().await.rows.length>0&&L.statusLine(E.S()).text.indexOf('View only')===0:E.S().denied===true&&!E.log.reads.postex_orders);
  }

  s.section('the session list');
  {const E=env(true);await E.open();const A=E.A();
    A.scan(CN.CN_ORD);await settle();A.save();await settle();A.scan(CN.CN_ORD);await settle();
    s.eq('the second scan of a box says it was scanned twice, and when',E.S().card.kind+' '+/^\d\d:\d\d$/.test(E.S().card.twice),'already true');
    A.scan('AB');await settle();
    s.eq('received, already received and not valid all land in it, newest first',E.S().session.rows.map(r=>r.state).join(),'invalid,already,received');
    A.void(CN.CN_ORD,'Wrong box');await settle();
    s.eq('a receipt voided later says so',E.S().session.rows[2].state,'voided');
    for(let i=0;i<9;i++){A.scan('X'+i);await settle();}
    s.ok('ten at a time, then Show more',E.S().session.total===12&&E.S().session.rows.length===10&&(A.more('session'),await settle(),E.S().session.rows.length===12)&&A.allSession().length===12);}

  s.section('restock is a note, nothing else');
  {const X=env(true),Y=env(true);for(const E of [X,Y]){await E.open();E.A().scan(CN.CN_ORD);await settle();E.A().form(0,'note','Torn box');}
    Y.A().restock('stock');await settle();X.A().save();Y.A().save();await settle();
    const x=X.store['courier_returns/'+CN.CN_ORD],y=Y.store['courier_returns/'+CN.CN_ORD];
    s.eq('the choice is added to the note',y.note,'Torn box [Restock: put back in stock]');
    s.ok('and nothing else differs: same fields, no other document',J(Object.keys(x))===J(Object.keys(y))&&Object.keys(X.store).length===Object.keys(Y.store).length&&Object.keys(x).filter(k=>!/At$|^note$/.test(k)).every(k=>J(x[k])===J(y[k])));
    s.eq('Decide later writes nothing',x.note,'Torn box');}
  {const E=env(true);await E.open();E.A().scan('99999999999999');await settle();E.A().record();E.A().restock('no');await settle();E.A().save();await settle();
    s.ok('the choice does not stand in for the note an unmatched box needs',E.hook.commits===0&&/note is required/.test(E.S().card.msg));}

  s.section('another courier');
  {const St=old._fixture();St['bridge_parcels/7001']={orderNumber:'7001',trackingNumber:'BRG00012345',stage:'returned'};
    const E=env(true,{store:St});await E.open();E.A().scan('BRG00012345');await settle();
    s.eq('a Bridge parcel is named',J(E.S().card.other),J({courier:'Bridge',order:'#7001'}));
    s.ok('nothing is saved, and it can still be recorded after a note',E.hook.commits===0&&E.S().card.kind==='notfound');
    E.A().record();E.A().form(0,'note','Bridge box left here');E.A().save();await settle();
    s.eq('recording it adds no field',J(Object.keys(E.store['courier_returns/BRG00012345']).sort()),J(E.R('WRT_FIELDS').slice().sort()));}
  {const E=env(true,{fail:{bridge_parcels:true}});await E.open();E.A().scan('99999999999999');await settle();
    s.ok('Bridge unreadable: it stays "not found", as today',E.S().card.kind==='notfound'&&E.S().card.other===null);}

  s.section('a scan never stays in another box');
  {const E=env(true);let down=null;const d=E.a.ctx.document,real=d.addEventListener;d.addEventListener=function(t,f){if(t==='keydown')down=f;if(real)return real.apply(this,arguments);};
    await E.open();E.calls.length=0;
    const note={id:'wrt-note',tagName:'TEXTAREA',value:'half a no',oninput(){note.said=note.value;}};
    const t0=1000,typeIn=(el,txt,gap)=>{Object.defineProperty(d,'activeElement',{configurable:true,get:()=>el});let t=t0;for(const k of txt){down({key:k,timeStamp:t+=gap,preventDefault(){},stopImmediatePropagation(){}});if('value' in el)el.value+=k;}let stopped=false;down({key:'Enter',timeStamp:t+=gap,preventDefault(){stopped=true;},stopImmediatePropagation(){}});return stopped;};
    s.ok('the scanner\'s Enter presses nothing',typeIn(note,CN.CN_ORD,5));await settle();
    s.eq('the note is as it was',note.value+'|'+note.said,'half a no|half a no');
    s.eq('and the parcel was looked up',J(E.calls.filter(c=>c[0]==='wrtScan')),J([['wrtScan',[CN.CN_ORD]]]));
    E.calls.length=0;typeIn(note,'slow hand 1234',120);await settle();
    s.ok('typing by hand is left alone',note.value==='half a noslow hand 1234'&&!E.calls.length);
    E.calls.length=0;typeIn({id:'wrt-scan',tagName:'INPUT',value:''},CN.CN_ORD,5);await settle();
    s.ok('the scan box handles its own',!E.calls.length);
    E.dom.main.textContent='';typeIn(note,CN.CN_ORD,5);await settle();
    s.ok('and nothing is caught on another page',!E.calls.length);}
  {const E=env(true);await E.open();const inp={value:'',focus(){}};E.A().scanBox(inp);E.calls.length=0;
    inp.value=']C1'+CN.CN_ORD+'\r';inp.onkeydown({key:'Enter',preventDefault(){}});await settle();
    s.ok('the scan box: Enter takes the code, without what the scanner put around it, and is empty at once',inp.value===''&&J(E.calls[0])===J(['wrtScan',[CN.CN_ORD]]));
    E.calls.length=0;inp.onkeydown({key:'Enter',preventDefault(){}});await settle();
    s.ok('a second Enter right behind the code does not receive the parcel',!E.calls.length&&E.hook.commits===0);}

  s.section('the words and the exported list');
  {const base={offline:false,look:false,card:null};
    s.eq('ready',L.statusLine(base).text,'Ready to scan.');
    s.eq('no connection comes first',L.statusLine(Object.assign({},base,{offline:true,card:{kind:'saved',cn:'1'}})).tone,'problem');
    const tones={loading:'wait',saved:'ok',already:'check',choose:'check',notfound:'check',ready:'wait',invalid:'problem',badcn:'problem',error:'problem'};
    for(const k in tones)s.eq('a '+k+' result reads '+tones[k],L.statusLine(Object.assign({},base,{card:{kind:k,cn:'123456'}})).tone,tones[k]);
    const csv=L.sessionCsv([{when:'2026-12-10 09:00',cn:'20550870009100',order:'#6010',city:'=HYPERLINK("x")',what:'1 x Tee, black',state:'received',damaged:true}]);
    s.ok('commas are quoted and a formula is shown as text',csv.split('\r\n')[1]==='2026-12-10 09:00,20550870009100,#6010,"\'=HYPERLINK(""x"")","1 x Tee, black",Received,Damaged');}

  s.section('off, and back to today\'s screen');
  {const E=env(false);s.ok('without the kit the section is today\'s',E.R('wrtSectionHTML()').indexOf('id="wrt-root"')>-1);
    const K=env(true);s.ok('with it, the kit\'s place',K.R('wrtSectionHTML()').indexOf('id="wrt-kit"')>-1);await settle();await K.open();
    s.ok('its own switch',K.cap.name==='ReturnsScan'&&K.cap.key==='ReturnsScan');
    K.A().scan(CN.CN_ORD);await settle();K.cap.fall();await settle();
    s.ok('the kit fails: today\'s screen is drawn with the parcel still on it',K.cap.host.id==='wrt-root'&&K.text().indexOf(CN.CN_ORD)>-1&&!!K.btn('Receive (Enter)'));
    const km=read('js/kit-mount.js');s.ok('no name is listed for it',!/ReturnsScan/.test(km));}
  return s;
};
