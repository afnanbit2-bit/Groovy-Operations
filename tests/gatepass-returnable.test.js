/* Gate Pass Phase 1: returnability (js/gatepass.js).
   Root cause (GP-300: garments, reason "Other", purpose DYING, expectReturn false):
   the Outward form started on "Other / permanent out" and expectReturn was INFERRED
   from the reason, so a returnable pass saved with the default could never be
   returned. Now "Will this come back?" is a required first choice and expectReturn
   is SET from it. Also: why a pass is not outstanding, the Not tracked list, and the
   manager-only Track return / Close short / Reopen transactions.
   Plain node, an in-memory Firestore with real transaction semantics (writes are
   buffered and applied only if the callback resolves). It proves the LOGIC, not what
   a phone shows. */
'use strict';
const {loadApp,suite}=require('./harness');
const {installMint}=require('./mint-helper');
const clone=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));
const J=JSON.stringify;

function makeFs(){
  const store=new Map(),stats={tx:0,plain:[]};
  const ref=path=>({path,id:path.split('/').pop()});
  const hooks={beforeCommit:null};
  const api={
    db:{__db:1},collection:(_d,n)=>({__coll:n}),
    doc:(a,...segs)=>(a&&a.__coll)?ref(a.__coll+'/auto'):ref(segs.join('/')),
    runTransaction:async(_d,fn)=>{
      stats.tx++;const buf=[];
      const tx={get:async r=>({exists:()=>store.has(r.path),data:()=>clone(store.get(r.path))}),
        set(r,d,o){buf.push({op:'set',ref:r,data:clone(d),merge:!!(o&&o.merge)});return tx;},
        update(r,d){buf.push({op:'update',ref:r,data:clone(d)});return tx;},
        delete(r){buf.push({op:'delete',ref:r});return tx;}};
      await fn(tx);
      if(hooks.beforeCommit){const h=hooks.beforeCommit;hooks.beforeCommit=null;h();}
      buf.forEach(b=>{const p=b.ref.path;if(b.op==='delete')store.delete(p);else if(b.op==='update'||(b.op==='set'&&b.merge))store.set(p,Object.assign({},store.get(p)||{},b.data));else store.set(p,b.data);});
    },
    setDoc:async(r,d)=>{stats.plain.push(r.path);store.set(r.path,clone(d));},
    updateDoc:async(r,d)=>{stats.plain.push(r.path);store.set(r.path,Object.assign({},store.get(r.path),clone(d)));},
    getDocs:async c=>({metadata:{fromCache:false},docs:[...store.keys()].filter(k=>k.startsWith(c.__coll+'/')).map(k=>({id:k.split('/').pop(),data:()=>clone(store.get(k))}))})
  };
  return{store,stats,api,hooks,keys:p=>[...store.keys()].filter(k=>k.startsWith(p))};
}
function app(user,passes,returns){
  const fs=makeFs();
  const a=loadApp({files:['js/gatepass.js','js/gp-edit.js'],session:user,globals:Object.assign({},fs.api,{
    allPasses:[],allFabricInventory:[],allFabricMovements:[],allReturns:[],allGPEditRequests:[],allFabricIn:[],
    gpActiveTab:'returns',gpPage:1,gpRowIdx:0,loadData:async()=>{}})});
  a.fs=fs;installMint(a);
  (passes||[]).forEach(p=>{fs.store.set('gatepasses/'+p.id,clone(p));a.ctx.allPasses.push(clone(p));});
  (returns||[]).forEach(r=>a.ctx.allReturns.push(clone(r)));
  a.el('gp-ret-form-card').scrollIntoView=()=>{};
  return a;
}
const U=(u,role)=>({uid:'x-'+u,name:u[0].toUpperCase()+u.slice(1),u,role:role||'worker',email:u+'@groovy.op'});
const lastToast=a=>a.state.toasts[a.state.toasts.length-1]||'';
const gp300=()=>({id:'GP-300',ts:5000,gpType:'garments',gpReason:'other',expectReturn:false,purpose:'DYING',dest:'FebKnit',article:'GST077 - tinted blue trousers',totalUnits:120,date:'2026-08-31',items:[]});

function fillGarments(a,o){
  o=o||{};
  a.el('gp-article').value='GST077 trousers';a.el('gp-dest').value='FebKnit';a.el('gp-spec').value='blue';
  a.el('gp-date').value='2026-12-11';a.el('gp-time').value='09:00';a.el('gp-type').value='garments';
  a.el('gp-sale-cust').value='';a.el('gp-sale-rate').value='';
  a.run("_gpSizes=[{size:'M',bundles:'10-10'}]");
  a.run("_gpWillBack="+J(o.will===undefined?'':o.will)+";_gpReason="+J(o.reason===undefined?'':o.reason));
}

module.exports=async function(){
  const s=suite('gatepass-returnable');

  s.section('the form starts with NO choice and no reason (the root cause)');
  {
    const a=app(U('afnan','owner'));
    s.eq('no reason is preselected',a.run('_gpReason'),'');
    s.eq('no come-back answer is preselected',a.run('_gpWillBack'),'');
    a.run("window.switchGPTab('outward')");
    const html=a.run('renderOutward()');
    s.ok('the form asks "Will this come back?" as required',/Will this come back\? \*/.test(html));
    s.ok('and its chips host exists',/id="gp-willback-chips"/.test(html));
    const chips=a.el('gp-willback-chips').innerHTML;
    s.ok('both answers are offered',/Will come back/.test(chips)&&/Will not come back/.test(chips));
    s.ok('neither is pressed',(chips.match(/aria-pressed="false"/g)||[]).length===2&&!/aria-pressed="true"/.test(chips));
    s.ok('the reason row waits for the answer',/Choose whether it will come back first/.test(a.el('gp-reason-chips').innerHTML));
    s.ok('no Urdu on the form',!/[؀-ۿ]/.test(html));
    a.run("window.gpSetWillBack('yes')");
    s.eq('"Will come back" selects For process',a.run('_gpReason'),'process');
    a.run("window.gpSetWillBack('no')");
    s.eq('switching to "Will not come back" drops For process (it is not offered)',a.run('_gpReason'),'');
    s.ok('and "Sale" and "Other" are offered',/Sale/.test(a.el('gp-reason-chips').innerHTML)&&/will not come back/.test(a.el('gp-reason-chips').innerHTML));
    a.run("_gpType='item';window.gpSetWillBack('no')");
    s.eq('an item that will not come back has one reason and takes it',a.run('_gpReason'),'other');
    a.run("window.switchGPTab('outward')");
    s.eq('re-opening the tab starts blank again (answer)',a.run('_gpWillBack'),'');
    s.eq('and the reason',a.run('_gpReason'),'');
  }

  s.section('submit is refused without the choice, and nothing is written or minted');
  {
    const a=app(U('afnan','owner'));
    fillGarments(a,{will:'',reason:'other'});
    await a.run('window.submitGP()');
    s.ok('refused with a message naming the field',/Choose whether this will come back/.test(lastToast(a)),lastToast(a));
    s.eq('no pass',a.fs.keys('gatepasses/').length,0);
    s.ok('no counter',!a.fs.store.has('counters/main'));
    s.eq('the field is flagged',a.el('gp-willback-field').style.outline,'2px solid var(--accent-urgent)');
    fillGarments(a,{will:'yes',reason:''});
    await a.run('window.submitGP()');
    s.ok('an answer without a reason is refused too',/Choose the reason/.test(lastToast(a)),lastToast(a));
    s.eq('still nothing written',a.fs.keys('gatepasses/').length,0);
    fillGarments(a,{will:'no',reason:'process'});
    await a.run('window.submitGP()');
    s.ok('a reason that does not fit the answer (will not come back + process) is refused',/Choose the reason/.test(lastToast(a)),lastToast(a));
    s.eq('still nothing written',a.fs.keys('gatepasses/').length,0);
  }

  s.section('expectReturn is SET from the explicit answer');
  {
    const a=app(U('afnan','owner'));
    fillGarments(a,{will:'yes',reason:'process'});
    await a.run('window.submitGP()');
    const p=a.fs.store.get('gatepasses/GP-001');
    s.ok('"Will come back" saves expectReturn true',p&&p.expectReturn===true,J(p));
    s.eq('and records the answer',p&&p.willComeBack,true);
    fillGarments(a,{will:'yes',reason:'other'});
    await a.run('window.submitGP()');
    const p2=a.fs.store.get('gatepasses/GP-002');
    s.ok('"Other" + will come back is returnable too (the GP-300 shape, now expressible)',p2&&p2.expectReturn===true&&p2.gpReason==='other',J(p2));
    fillGarments(a,{will:'no',reason:'other'});
    await a.run('window.submitGP()');
    const p3=a.fs.store.get('gatepasses/GP-003');
    s.ok('"Will not come back" saves expectReturn false',p3&&p3.expectReturn===false&&p3.willComeBack===false,J(p3));
    a.run("_gpSizes=[{size:'M',bundles:'10-10'}]");
    a.el('gp-sale-cust').value='Walk-in';a.el('gp-sale-rate').value='5';
    a.run("_gpWillBack='no';_gpReason='sale'");
    await a.run('window.submitGP()');
    const p4=a.fs.store.get('gatepasses/GP-004');
    s.ok('a sale is never returnable',p4&&p4.expectReturn===false&&p4.sale,J(p4));
    const pass=a.ctx.allPasses;
    a.ctx.allPasses.push(Object.assign({},p));
    s.ok('the yes pass is outstanding in Returns',a.run("_gpIsOutstanding(allPasses[allPasses.length-1])"));
  }

  s.section('item passes: the answer and the Returnable ticks must agree');
  {
    const a=app(U('afnan','owner'));
    const item=(will,reason,ticked,qty='1')=>{
      a.el('gp-article').value='Sewing machine';a.el('gp-dest').value='Repair shop';a.el('gp-spec').value='';
      a.el('gp-date').value='2026-12-11';a.el('gp-time').value='09:00';a.el('gp-type').value='item';
      a.run("_gpWillBack="+J(will)+";_gpReason="+J(reason));
      const row={querySelectorAll:()=>[{value:'Machine'},{value:qty}],querySelector:()=>({checked:ticked})};
      a.ctx.document.querySelectorAll=sel=>sel==='#gp-item-body tr'?[row]:[];
    };
    item('yes','process',false);
    await a.run('window.submitGP()');
    s.ok('"Will come back" with nothing ticked Returnable is refused',/tick Returnable/.test(lastToast(a)),lastToast(a));
    s.eq('nothing written',a.fs.keys('gatepasses/').length,0);
    item('no','other',true);
    await a.run('window.submitGP()');
    s.ok('"Will not come back" with a Returnable line is refused',/Untick it/.test(lastToast(a)),lastToast(a));
    s.eq('nothing written',a.fs.keys('gatepasses/').length,0);
    item('yes','process',true,'');
    await a.run('window.submitGP()');
    s.ok('a returnable item with no quantity is refused, naming it',/Write how many of "Machine" must come back/.test(lastToast(a)),lastToast(a));
    s.eq('nothing written',a.fs.keys('gatepasses/').length,0);
    s.eq('an old pass saved that way is called out, not "no returnable items"',a.run("gpWhyNotOutstanding({id:'GP-9',gpType:'item',expectReturn:true,assetItems:[{name:'Drum',qty:0,returnable:true}]}).code"),'zero-qty');
    s.eq('and its badge is not "Complete"',a.run("_gpReturnStatus({id:'GP-9',gpType:'item',expectReturn:true,assetItems:[{name:'Drum',qty:0,returnable:true}]})"),'No quantity');
    item('yes','process',true);
    await a.run('window.submitGP()');
    const p=a.fs.store.get('gatepasses/GP-001');
    s.ok('"Will come back" + a returnable line is saved returnable',p&&p.expectReturn===true&&p.gpType==='item',J(p));
  }

  s.section('why a pass is not outstanding (one sentence from the same fields)');
  {
    const a=app(U('afnan','owner'),[],[{gpNum:'GP-301',returnedQty:120,unit:'pcs'},{gpNum:'GP-305',returnedQty:40,unit:'pcs'}]);
    const w=(p)=>a.run('gpWhyNotOutstanding('+J(p)+')');
    const g=gp300();
    s.eq('GP-300: reason Other, not tracked',w(g).text,'Reason is Other, not tracked for return.');
    s.ok('and it can be tracked',w(g).canTrack===true&&w(g).code==='not-tracked');
    s.eq('fully returned: back X of Y',w({id:'GP-301',gpType:'garments',totalUnits:120,expectReturn:false,returnStatus:'Complete'}).text,'Fully returned: back 120 of 120 pcs.');
    s.eq('an item pass with no returnable lines',w({id:'GP-302',gpType:'item',assetItems:[{name:'x',qty:2,returnable:false}],expectReturn:false}).text,'No returnable items on this pass.');
    s.eq('sent quantity 0',w({id:'GP-303',gpType:'garments',totalUnits:0,expectReturn:false}).text,'Sent quantity is 0.');
    s.eq('a sale',w({id:'GP-304',gpType:'garments',totalUnits:5,sale:{amount:5},expectReturn:false}).code,'sale');
    s.eq('a fabric issue to a PO is not trackable',w({id:'GP-306',gpType:'fabric',poId:'PO-1',fabricQty:10,expectReturn:false}).canTrack,false);
    s.eq('a partial return with tracking off',w({id:'GP-305',gpType:'garments',totalUnits:120,expectReturn:false}).code,'stopped-partial');
    s.eq('an outstanding pass says so',w({id:'GP-307',gpType:'garments',totalUnits:10,expectReturn:true}).code,'outstanding');
    const cs=w({id:'GP-308',gpType:'garments',totalUnits:10,expectReturn:false,closedShort:true,closedAt:Date.parse('2026-12-01T10:00:00'),closedByName:'Abbas',closeReason:'lost at vendor'});
    s.ok('closed short names who and why, and can be reopened',/Closed short.*Abbas.*lost at vendor/.test(cs.text)&&cs.canReopen===true,J(cs));
    s.eq('no reason recorded reads honestly',w({id:'GP-309',gpType:'garments',totalUnits:10,expectReturn:false}).text,'Not tracked for return (no reason was recorded).');
  }

  s.section('Find by GP number shows a "Not outstanding" section with the reason');
  {
    const a=app(U('mustafa','manager'),[gp300(),{id:'GP-301',ts:4000,gpType:'garments',expectReturn:false,returnStatus:'Complete',totalUnits:10,article:'Done',dest:'X'},{id:'GP-310',ts:6000,gpType:'garments',expectReturn:true,totalUnits:50,article:'Open',dest:'Y'}],[{gpNum:'GP-301',returnedQty:10,unit:'pcs'}]);
    const notout=()=>a.el('gp-notout').innerHTML;
    a.run("window.gpFindReturn('GP-300')");
    s.ok('typing GP-300 shows the explanation',/Not outstanding \(1\)/.test(notout())&&/Reason is Other, not tracked for return\./.test(notout()),notout());
    s.ok('and a Track return button for a manager',/Track return/.test(notout()));
    a.run("window.gpFindReturn('301')");
    s.ok('a fully returned pass says back 10 of 10',/Fully returned: back 10 of 10 pcs\./.test(notout()),notout());
    s.ok('no button where nothing can be done',!/Track return|Close short|Reopen/.test(notout()));
    a.run("window.gpFindReturn('')");
    s.eq('with no search the section is empty',notout(),'');
    a.run("window.gpFindReturn('<img src=x>')");
    s.ok('hostile search text is never markup',!/<img/.test(a.el('gp-outstanding').innerHTML+notout()));
    const b=app(U('raees','store'),[gp300()]);
    b.run("window.gpFindReturn('GP-300')");
    s.ok('the explanation is visible to everyone',/Reason is Other/.test(b.el('gp-notout').innerHTML));
    s.ok('but a non-manager gets no Track return button',!/Track return/.test(b.el('gp-notout').innerHTML));
  }

  s.section('Not tracked list: membership, nothing automatic');
  {
    const mk=(id,purpose,o)=>Object.assign({id,ts:Number(id.slice(3)),gpType:'garments',gpReason:'other',expectReturn:false,purpose,totalUnits:10,article:'A',dest:'D'},o||{});
    const passes=[mk('GP-401','DYING'),mk('GP-402','Embroidery'),mk('GP-403','embriodery'),mk('GP-404','dyeing'),mk('GP-405','wash'),mk('GP-406','printing'),mk('GP-407','sample for buyer'),
      mk('GP-408','DYING',{expectReturn:true}),mk('GP-409','DYING',{returnStatus:'Complete'}),mk('GP-410','DYING',{sale:{amount:1}}),mk('GP-411','DYING',{gpType:'fabric',poId:'PO-1',fabricQty:5}),mk('GP-412','DYING',{totalUnits:0}),mk('GP-413','DYING',{closedShort:true,closedAt:1}),mk('GP-414','stitching',{cancelled:true})];
    const before=J(passes);
    const a=app(U('abbas','worker'),passes);
    const ids=a.run('gpNotTrackedList(allPasses).map(p=>p.id)');
    s.eq('exactly the process-like, untracked, untouched passes, newest first',J(ids),J(['GP-406','GP-405','GP-404','GP-403','GP-402','GP-401']));
    s.eq('listing changes nothing (pure read)',J(a.ctx.allPasses.map(p=>({...p}))),before);
    a.run("window.switchGPTab('returns')");
    s.ok('the count shows on the Returns tab',/\(6\)/.test(a.el('gp-nt-count').textContent||a.el('gp-nt-count').innerHTML||''),a.el('gp-nt-count').textContent);
    s.eq('the list is closed until opened',a.el('gp-nottracked').innerHTML,'');
    a.run('window.gpNtToggle()');
    s.ok('opened: rows with Track return for Abbas',(a.el('gp-nottracked').innerHTML.match(/gp-nt-row/g)||[]).length===6&&/Track return/.test(a.el('gp-nottracked').innerHTML));
    s.eq('opening wrote nothing',a.fs.stats.tx+a.fs.stats.plain.length,0);
    const b=app(U('arfat','manager'),passes);
    b.run("window.switchGPTab('returns');window.gpNtToggle()");
    s.ok('Arfat sees the list but not the button',/gp-nt-row/.test(b.el('gp-nottracked').innerHTML)&&!/Track return/.test(b.el('gp-nottracked').innerHTML)&&/Only Abbas, Mustafa and the owners/.test(b.el('gp-nottracked').innerHTML));
  }

  s.section('who may manage: by username, fail closed');
  {
    const can=u=>app(u&&U(u,u==='mustafa'||u==='arfat'?'manager':(u==='afnan'||u==='ammar'?'owner':'worker'))).run('_gpCanManage()');
    ['afnan','ammar','mustafa','abbas'].forEach(u=>s.ok(u+' may',can(u)===true));
    ['arfat','raees','umair','asghar','haris'].forEach(u=>s.ok(u+' may not',can(u)===false));
    const a=app(U('afnan','owner'));a.run('session=null');
    s.eq('no session fails closed',a.run('_gpCanManage()'),false);
    const b=app(U('Afnan ','owner'));
    s.eq('case and spaces do not widen or narrow it',b.run('_gpCanManage()'),true);
    const c=app({uid:'z',name:'Z',u:'zed',role:'owner'});
    s.eq('an owner ROLE under another username gets nothing',c.run('_gpCanManage()'),false);
  }

  s.section('Track return: one transaction, live re-read, who/when recorded');
  {
    const a=app(U('abbas','worker'),[gp300()]);
    const r=await a.run("window.gpTrackReturn('GP-300')");
    s.ok('ok',r.ok===true,J(r));
    const p=a.fs.store.get('gatepasses/GP-300');
    s.eq('expectReturn is on',p.expectReturn,true);
    s.ok('who and when are recorded',p.trackedBy==='abbas'&&p.trackedByName==='Abbas'&&typeof p.trackedAt==='number');
    s.eq('rev went 0 to 1',p.rev,1);
    s.ok('a log entry was appended',Array.isArray(p.log)&&p.log.length===1&&p.log[0].action==='track-return'&&p.log[0].by==='abbas',J(p.log));
    s.eq('one transaction, no plain write',a.fs.stats.tx+'|'+a.fs.stats.plain.length,'1|0');
    s.eq('nothing else on the pass moved',[p.gpReason,p.purpose,p.totalUnits,p.dest].join('|'),'other|DYING|120|FebKnit');
    s.ok('the page copy follows',a.ctx.allPasses[0].expectReturn===true);
    s.ok('it is now outstanding',a.run('_gpIsOutstanding(allPasses[0])'));
    const r2=await a.run("window.gpTrackReturn('GP-300')");
    s.ok('a second press is refused (already tracked)',r2.ok===false&&r2.code==='already',J(r2));
    // refusals
    const nope=async(u,id)=>{const x=app(U(u,u==='mustafa'||u==='arfat'?'manager':'worker'),[gp300(),Object.assign(gp300(),{id:'GP-901',sale:{amount:1}}),Object.assign(gp300(),{id:'GP-902',gpType:'fabric',poId:'PO-1',fabricQty:4}),Object.assign(gp300(),{id:'GP-903',cancelled:true}),Object.assign(gp300(),{id:'GP-904',totalUnits:0})]);const r=await x.run("window.gpTrackReturn('"+id+"')");return{r,x};};
    for(const u of ['arfat','raees','umair']){const o=await nope(u,'GP-300');s.ok(u+' is refused and nothing is written',o.r.ok===false&&o.r.code==='forbidden'&&o.x.fs.stats.tx===0&&o.x.fs.store.get('gatepasses/GP-300').expectReturn===false,J(o.r));}
    for(const [id,code] of [['GP-901','sale'],['GP-902','fabric-issue'],['GP-903','cancelled'],['GP-904','nothing-to-return']]){const o=await nope('abbas',id);s.ok(id+' is refused: '+code,o.r.ok===false&&o.r.code===code&&o.x.fs.store.get('gatepasses/'+id).expectReturn===false,J(o.r));}
    // stale
    const st=app(U('mustafa','manager'),[gp300()]);
    st.fs.store.set('gatepasses/GP-300',Object.assign(gp300(),{rev:3}));          // someone else changed it since the page loaded
    const rs=await st.run("window.gpTrackReturn('GP-300')");
    s.ok('a pass changed since the page loaded is refused',rs.ok===false&&rs.code==='stale'&&st.fs.store.get('gatepasses/GP-300').expectReturn===false,J(rs));
    // fully returned
    const fr=app(U('mustafa','manager'),[Object.assign(gp300(),{returnedQty:120})]);
    const rf=await fr.run("window.gpTrackReturn('GP-300')");
    s.ok('a pass already fully back is refused',rf.ok===false&&rf.code==='full',J(rf));
    // double press
    const dp=app(U('afnan','owner'),[gp300()]);
    const rr=await Promise.all([dp.run("window.gpTrackReturn('GP-300')"),dp.run("window.gpTrackReturn('GP-300')")]);
    s.eq('two presses at once: one succeeds',rr.filter(x=>x.ok).length,1);
    s.eq('and the pass has rev 1 and one log row',dp.fs.store.get('gatepasses/GP-300').rev+'|'+dp.fs.store.get('gatepasses/GP-300').log.length,'1|1');
  }

  s.section('Close short and Reopen');
  {
    const open=()=>({id:'GP-500',ts:1,gpType:'garments',gpReason:'process',expectReturn:true,totalUnits:100,article:'A',dest:'D',purpose:'wash',rev:2,log:[{action:'x'}]});
    const a=app(U('mustafa','manager'),[open()],[{gpNum:'GP-500',returnedQty:30,unit:'pcs'}]);
    const r0=await a.run("window.gpCloseShort('GP-500','  ')");
    s.ok('a reason is required',r0.ok===false&&r0.code==='reason'&&a.fs.stats.tx===0,J(r0));
    const r=await a.run("window.gpCloseShort('GP-500','vendor lost 70 pcs')");
    const p=a.fs.store.get('gatepasses/GP-500');
    s.ok('closed short',r.ok&&p.expectReturn===false&&p.closedShort===true&&p.returnStatus==='Closed short'&&p.closeReason==='vendor lost 70 pcs'&&p.closedBy==='mustafa'&&typeof p.closedAt==='number',J(p));
    s.eq('rev and log grew by one, old log kept',p.rev+'|'+p.log.length+'|'+p.log[0].action,'3|2|x');
    s.eq('nothing deleted, returns untouched, no stock write',a.fs.keys('fabric_inventory/').length+a.ctx.allReturns.length,1);
    s.ok('no longer outstanding',!a.run('_gpIsOutstanding(allPasses[0])'));
    s.ok('the row says Closed short',/Closed short/.test(a.run('_gpPassRowHtml(allPasses[0])')));
    const again=await a.run("window.gpCloseShort('GP-500','again')");
    s.ok('closing twice is refused',again.ok===false&&again.code==='not-outstanding',J(again));
    const ro=await a.run("window.gpReopen('GP-500','found them')");
    const q=a.fs.store.get('gatepasses/GP-500');
    s.ok('reopened: expecting again, closedAt cleared, who/why recorded',ro.ok&&q.expectReturn===true&&q.closedAt===null&&q.closedShort===false&&q.reopenedBy==='mustafa'&&q.reopenReason==='found them'&&q.returnStatus==='Partial',J(q));
    s.ok('and it is outstanding again',a.run('_gpIsOutstanding(allPasses[0])'));
    const noReason=await a.run("window.gpReopen('GP-500','')");
    s.ok('reopen also needs a reason (and is refused as already open)',noReason.ok===false);
    // stale
    const b=app(U('abbas','worker'),[open()]);
    b.fs.store.set('gatepasses/GP-500',Object.assign(open(),{rev:9}));
    const rs=await b.run("window.gpCloseShort('GP-500','x y z')");
    s.ok('stale state is refused and nothing written',rs.ok===false&&rs.code==='stale'&&b.fs.store.get('gatepasses/GP-500').expectReturn===true,J(rs));
    // concurrent change between read and commit is the SDK's job (optimistic); the live-state check:
    const c=app(U('abbas','worker'),[open()]);
    c.fs.store.set('gatepasses/GP-500',Object.assign(open(),{expectReturn:false,rev:2}));
    const rc=await c.run("window.gpCloseShort('GP-500','x y z')");
    s.ok('live state not outstanding is refused',rc.ok===false&&rc.code==='not-outstanding',J(rc));
    const fb=app(U('afnan','owner'),[Object.assign(open(),{returnedQty:100})]);
    const rfb=await fb.run("window.gpCloseShort('GP-500','all back')");
    s.ok('a pass that is already fully back cannot be closed short',rfb.ok===false&&rfb.code==='full'&&fb.fs.store.get('gatepasses/GP-500').expectReturn===true,J(rfb));
    // fully returned cannot be reopened
    const d=app(U('afnan','owner'),[Object.assign(open(),{expectReturn:false,closedAt:5,returnStatus:'Complete',returnedQty:100})]);
    const rd=await d.run("window.gpReopen('GP-500','oops')");
    s.ok('a fully returned pass cannot be reopened: it would change nothing',rd.ok===false&&rd.code==='full',J(rd));
    // never-closed pass
    const e2=app(U('afnan','owner'),[Object.assign(open(),{expectReturn:false})]);
    const re=await e2.run("window.gpReopen('GP-500','why')");
    s.ok('a pass that was never closed points at Track return',re.ok===false&&re.code==='not-closed',J(re));
    // forbidden
    for(const u of ['arfat','raees','umair']){const x=app(U(u,u==='arfat'?'manager':'worker'),[open()]);const r1=await x.run("window.gpCloseShort('GP-500','nope nope')");s.ok(u+' cannot close short',r1.ok===false&&r1.code==='forbidden'&&x.fs.stats.tx===0);}
    // fabric pass: stock never touched
    const f=app(U('abbas','worker'),[{id:'GP-600',ts:1,gpType:'fabric',gpReason:'process',expectReturn:true,fabricQty:50,fabricUnit:'kg',fabricType:'Jersey',fabricGsm:220,fabricColor:'Black',article:'F',dest:'Dye'}]);
    const rf=await f.run("window.gpCloseShort('GP-600','kept by dyer')");
    s.ok('a fabric pass closes short with no stock or roll write',rf.ok&&f.fs.keys('fabric_inventory/').length===0&&f.fs.keys('fabric_movements/').length===0&&f.fs.stats.tx===1,J(rf));
  }

  s.section('the on-screen panel: one open at a time, a reason box, error stays visible');
  {
    const a=app(U('abbas','worker'),[{id:'GP-700',ts:1,gpType:'garments',gpReason:'process',expectReturn:true,totalUnits:10,article:'A',dest:'D'}]);
    a.run("window.switchGPTab('returns')");
    s.ok('an outstanding card carries Close short for Abbas',/Close short/.test(a.el('gp-outstanding').innerHTML));
    a.run("window.gpActStart('GP-700','close')");
    const h=a.el('gp-outstanding').innerHTML;
    s.ok('the panel asks for a reason',/class="gp-act-reason"/.test(h)&&/Confirm: close short/.test(h));
    s.ok('the buttons do not trigger the card (stopPropagation)',/class="gp-acts" onclick="event.stopPropagation\(\)"/.test(h));
    a.run("window.gpActType('reason','')");
    await a.run('window.gpActConfirm()');
    s.ok('an empty reason shows the error inside the panel',/at least 3 characters/.test(a.el('gp-outstanding').innerHTML));
    a.run("window.gpActType('reason','stuck at vendor')");
    await a.run('window.gpActConfirm()');
    s.ok('then it closes and the card leaves Outstanding',!/GP-700/.test(a.el('gp-outstanding').innerHTML));
    // pieces of a PO at a vendor: how many are damaged, how many missing. The box may be drawn twice: no id twice, and what is typed is what counts.
    const V={id:'GP-701',ts:1,poId:'PO-1',purpose:'Printing',gpType:'garments',gpReason:'process',expectReturn:true,totalUnits:10,article:'A',dest:'D'},v=app(U('mustafa','manager'),[V]);
    v.run(require('fs').readFileSync(require('path').join(__dirname,'../js/vendor-pass.js'),'utf8'));
    v.run("window.switchGPTab('returns');window.gpActStart('GP-701','close')");
    const two=v.run('_gpActionsHtml(allPasses[0])+_gpActionsHtml(allPasses[0])'),ids=(two.match(/ id="[^"]+"/g)||[]);
    s.ok('drawn twice, no box shares an id',ids.length>=6&&new Set(ids).size===ids.length,J(ids));
    v.run("window.gpActType('reason','one was torn');window.gpActType('damaged','4');window.gpActType('missing','5')");
    await v.run('window.gpActConfirm()');
    s.ok('they must add up to the pieces that did not come back; what was typed stays',/must add up to 10/.test(v.el('gp-outstanding').innerHTML)&&/value="one was torn"/.test(v.el('gp-outstanding').innerHTML)&&v.fs.store.get('gatepasses/GP-701').expectReturn===true);
    v.run("window.gpActType('missing','6')");
    await v.run('window.gpActConfirm()');
    const l=(v.fs.store.get('gatepasses/GP-701').log||[]).pop()||{};
    s.eq('saved in the log of the pass, for code to read',J([l.action,l.reason,l.damaged,l.missing]),J(['close-short','one was torn',4,6]));
    const b=app(U('raees','store'),[{id:'GP-700',ts:1,gpType:'garments',gpReason:'process',expectReturn:true,totalUnits:10,article:'A',dest:'D'}]);
    b.run("window.switchGPTab('returns')");
    s.ok('Raees sees no Close short',!/Close short/.test(b.el('gp-outstanding').innerHTML));
    s.eq('and gpActStart does nothing for him',(b.run("window.gpActStart('GP-700','close');_gpAct")),null);
    const reg=app(U('arfat','manager'),[gp300()]);
    s.ok('Edit is hidden from Arfat in the registry row',!/window.editGP/.test(reg.run('_gpPassRowHtml(allPasses[0])')));
    reg.run("window.editGP('GP-300')");
    s.ok('and editGP itself refuses Arfat (no edit dialog opens)',/Only Abbas, Mustafa and the owners can edit/.test(lastToast(reg)),lastToast(reg));
    const reg2=app(U('abbas','worker'),[gp300()]);
    s.ok('and shown to Abbas, with Track return',/window.editGP/.test(reg2.run('_gpPassRowHtml(allPasses[0])'))&&/Track return/.test(reg2.run('_gpPassRowHtml(allPasses[0])')));
  }

  s.section('nothing changes by itself');
  {
    const a=app(U('afnan','owner'),[gp300(),Object.assign(gp300(),{id:'GP-301',purpose:'wash'})]);
    ['switchGPTab("returns")','gpNtToggle()','gpFindReturn("GP-300")','switchGPTab("registry")','switchGPTab("outward")'].forEach(c=>a.run('window.'+c));
    s.eq('no write of any kind after opening every view',a.fs.stats.tx+a.fs.stats.plain.length,0);
    s.eq('passes are byte-identical',J(a.fs.store.get('gatepasses/GP-300')),J(gp300()));
  }
  return s;
};
