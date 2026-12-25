/* ─────────────────────────────────────────────────────────────────────────
   Courier Performance > Settings tab (js/fulfillment.js, Dec 2026).
   Drives the real functions from fulfillment.js in the node harness against an
   in-memory fulfillment_settings doc and a recording fake jsPDF. Nothing here
   proves what the page looks like (tests/smoke-layout.js) or what the Console
   has published; the rules half is held as text and, where the emulator exists,
   by tests/rules-emulator-*.js.
   ───────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const harness=require('./harness');
const {suite}=harness;
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const FUL_SRC=read('js/fulfillment.js');
const ENGINE_SRC=read('js/print-engine.js');
const mut=(src,from,to)=>{if(!src.includes(from))throw new Error('mutation target missing: '+from);return src.replace(from,to);};
const U=(u,role)=>({uid:'x-'+u,u,name:u,role:role||'owner',email:u+'@groovy.op'});
let M={};

function mk(o){
  o=Object.assign({},M,o||{});
  const store={doc:o.doc===undefined?null:o.doc,writes:[],reads:0};
  const ref={_ref:'rows'};
  const globals={
    db:{},
    doc:(d,c,i)=>({c,i}),
    getDoc:async()=>{store.reads++;if(o.readThrows)throw new Error('read failed');const remote=store.remote!==undefined?store.remote:store.doc;return {exists:()=>remote!=null,data:()=>remote};},
    runTransaction:async(d,fn)=>{
      const tx={get:async r=>{if(r&&r.c==='fulfillment_reports')return {exists:()=>!!store.day,data:()=>store.day};const remote=store.remote!==undefined?store.remote:store.doc;return {exists:()=>remote!=null,data:()=>remote};},
        set:(r,p)=>{if(r&&r.c==='fulfillment_reports'){store.fdocs=(store.fdocs||[]);store.fdocs.push(p);store.day=p;return;}store.writes.push(p);store.doc=p;}};
      if(o.denied){const e=new Error('Missing or insufficient permissions');e.code='permission-denied';throw e;}
      return fn(tx);
    },
    getDocs:async()=>({docs:[]}),
    query:()=>({}),collection:()=>({}),orderBy:()=>({}),limit:()=>({}),
    setDoc:async(r,p)=>{store.fdocs=(store.fdocs||[]);store.fdocs.push(p);},
    logActivity(){}
  };
  const a=harness.loadApp({files:[],currentPage:'fulfillment',globals});
  a.run('session='+JSON.stringify(o.user===undefined?U('afnan'):o.user));
  a.run((o.mutFul||(x=>x))(FUL_SRC));
  a.store=store;
  a.setDoc=d=>{store.doc=d;a.run('_fulfillSettings={doc:'+JSON.stringify(d)+',loaded:true,error:null};1');};
  a.toasts=()=>a.state.toasts.slice();
  return a;
}
const row=(id,brand,courier,active)=>({id,brand,courier,active:active!==false});
const DOC=(extra)=>Object.assign({v:1,rev:3,dispatched:[row('d1','GROOVY','TCS'),row('d2','AGAINST','LEOPARDS'),row('d3','Old','POST-EX',false)],
  returns:[row('r1','GROOVY','TCS'),row('r2','AGAINST','LEOPARDS')],aliases:{brand:{},courier:{}}},extra||{});

async function body(s){
  s.section('defaults: no doc / read throws / malformed / list without an active row');
  {
    const a=mk();
    const def=a.run('_fulfillCfg()');
    s.ok('no doc: built-in dispatch (4) and returns (4) rows, ids d1..d4 r1..r4',def.dispatched.length===4&&def.returns.length===4&&def.dispatched[0].id==='d1'&&def.returns[3].id==='r4'&&def.rev===0);
    s.ok('template equals the old constants',JSON.stringify(a.run("fulfillTemplate(_fulfillCfg(),'d')"))===JSON.stringify(a.run('FULFILL_DISPATCH_ROWS')));
    const b=mk({readThrows:true});
    await b.run('_fulfillLoadSettings()');
    s.ok('a read that throws is caught and the defaults are used',b.run('_fulfillSettings.error')==='read failed'&&b.run('_fulfillCfg().dispatched.length')===4);
    for(const [n,raw] of [['a string',"'junk'"],['an array',"[]"],['no id',JSON.stringify({dispatched:[{brand:'A',courier:'B'}]})],['an id with a quote',JSON.stringify({dispatched:[{id:"x'y",brand:'A',courier:'B',active:true}]})],['an empty brand',JSON.stringify({dispatched:[{id:'a',brand:' ',courier:'B',active:true}]})],['two duplicate-id rows only',JSON.stringify({dispatched:[{id:'a',brand:' ',courier:'B'},{id:'a',brand:'C',courier:' '}]})]]){
      const c=mk();c.run('_fulfillSettings={doc:'+(raw[0]==="'"||raw[0]==='['?raw:raw)+',loaded:true};1');
      s.ok('malformed ('+n+') dispatch list falls back to the built-in rows',c.run('_fulfillCfg().dispatched.length')===4);
    }
    const d=mk();d.setDoc(DOC({dispatched:[row('d1','A','B',false)]}));
    s.ok('a list with no active row falls back (dispatch) while the other list is kept',d.run('_fulfillCfg().dispatched.length')===4&&d.run('_fulfillCfg().returns.length')===2);
    const e=mk();e.setDoc(DOC());
    s.ok('a good doc is used as stored, in order, rev carried',JSON.stringify(e.run("fulfillTemplate(_fulfillCfg(),'d')"))===JSON.stringify([{brand:'GROOVY',courier:'TCS'},{brand:'AGAINST',courier:'LEOPARDS'}])&&e.run('_fulfillCfg().rev')===3);
    s.ok('Record Day uses the settings rows, not the constants',(()=>{e.run("fulfillReports=[];_fulfillEntryDate='2026-12-01';_renderFulfillEntry();1");return e.run('_fulfillActiveRows.d.length')===2&&e.run('_fulfillActiveRows.r.length')===2;})());
  }

  s.section('merge: an old day keeps its own rows first, archived rows are not appended, a rename is not duplicated');
  {
    const a=mk();a.setDoc(DOC({dispatched:[row('d1','GROOVY','TCS'),row('d2','AGAINST','LEOPARDS'),row('d3','Old','POST-EX',false)],aliases:{brand:{},courier:{'BLUE-EX':'LEOPARDS'}}}));
    a.run("fulfillReports=[{date:'2026-11-01',dispatched:[{brand:'Old',courier:'POST-EX',shipments:5,amount:50},{brand:'AGAINST',courier:'BLUE-EX',shipments:2,amount:20}],returns:[]}];_fulfillEntryDate='2026-11-01';_renderFulfillEntry();1");
    const d=a.run('_fulfillActiveRows.d');
    s.ok('its own rows come first, as recorded (archived Old/POST-EX and old courier name shown)',d[0].brand==='Old'&&d[1].courier==='BLUE-EX');
    s.ok('archived rows are not appended; the renamed courier is not added twice; the missing active row is',d.length===3&&d[2].brand==='GROOVY'&&d[2].courier==='TCS'&&!d.some(r=>r.courier==='LEOPARDS'));
    s.ok('an existing day captures no revision (no stale check)',a.run('_fulfillEntryRev')===null);
  }

  s.section('gate: only afnan, ammar, mustafa; fails closed');
  {
    for(const u of ['afnan','ammar','mustafa'])s.ok(u+' may',mk({user:U(u,u==='mustafa'?'manager':'owner')}).run('_fulfillCanSettings()')===true);
    for(const [u,r] of [['umair','fulfillment'],['arfat','manager'],['raees','store'],['sami','csr_lead'],['umair ','fulfillment']])s.ok(u+' may not',mk({user:U(u,r)}).run('_fulfillCanSettings()')===false);
    s.ok('the gate trims and folds case ("  Afnan " may)',mk({user:U('  Afnan ','owner')}).run('_fulfillCanSettings()')===true);
    s.ok('no session may not',mk({user:null}).run('_fulfillCanSettings()')===false);
    s.ok('JS gate list equals the rules email list',(()=>{const js=FUL_SRC.match(/FULFILL_SETTINGS_USERS=\[([^\]]*)\]/)[1].match(/'([a-z]+)'/g).map(x=>x.slice(1,-1)+'@groovy.op').sort();const rl=read('firestore.rules');const m=rl.match(/match \/fulfillment_settings\/\{doc\}[\s\S]*?userEmail\(\) in \[([^\]]*)\]/)[1].match(/'([^']+)'/g).map(x=>x.slice(1,-1)).sort();return JSON.stringify(js)===JSON.stringify(m);})());
    const u=mk({user:U('umair','fulfillment')});
    u.run("_fulfillSection='reporting';_fulfillTab='analytics';1");
    u.run("window.showFulfillTab('settings')");
    s.ok('showFulfillTab(settings) falls back to analytics for Umair',u.run('_fulfillTab')==='analytics');
    u.run("_fulfillTab='settings';1");
    u.run('_fulfillBody()');
    s.ok('_fulfillBody resets a forced settings tab for Umair',u.run('_fulfillTab')==='analytics');
    s.ok('the tab button is absent from the page for Umair',!/switchFulfillTab\('settings'\)/.test(u.run('_renderFulfillmentPage()')));
    const o=mk();
    s.ok('the tab button is present for afnan',/switchFulfillTab\('settings'\)/.test(o.run('_renderFulfillmentPage()')));
    u.run("window.fulfillSetAdd('dispatched');1");
    s.ok('Umair calling a handler directly changes nothing',u.run('_fulfillSetWork')===null);
  }

  s.section('validation (pure)');
  {
    const a=mk();
    const V=w=>a.run('fulfillSettingsValidate('+JSON.stringify(w)+')');
    const ok={dispatched:[row('a','  GROOVY ',' TCS ')],returns:[row('b','A','B')]};
    const r=V(ok);
    s.ok('valid lists pass and are trimmed',r.ok&&r.value.dispatched[0].brand==='GROOVY'&&r.value.dispatched[0].courier==='TCS');
    s.ok('empty brand refused',!V({dispatched:[row('a',' ','X')],returns:ok.returns}).ok);
    s.ok('empty courier refused',!V({dispatched:[row('a','X','')],returns:ok.returns}).ok);
    s.ok('case-insensitive duplicate refused',!V({dispatched:[row('a','groovy','tcs'),row('b','GROOVY ','TCS')],returns:ok.returns}).ok);
    s.ok('an archived duplicate is not a conflict',V({dispatched:[row('a','groovy','tcs'),row('b','GROOVY','TCS',false)],returns:ok.returns}).ok);
    s.ok('no active row refused',!V({dispatched:[row('a','X','Y',false)],returns:ok.returns}).ok);
    s.ok('brand over 28 refused, 28 allowed',!V({dispatched:[row('a','x'.repeat(29),'Y')],returns:ok.returns}).ok&&V({dispatched:[row('a','x'.repeat(28),'Y')],returns:ok.returns}).ok);
    s.ok('courier over 14 refused, 14 allowed',!V({dispatched:[row('a','X','y'.repeat(15))],returns:ok.returns}).ok&&V({dispatched:[row('a','X','y'.repeat(14))],returns:ok.returns}).ok);
  }

  s.section('working copy: add, move up/down at the boundaries, ids stay stable, archive, restore, rename');
  {
    const a=mk();a.setDoc(DOC());a.run("_fulfillTab='settings';1");
    a.run("_fulfillSetStart();1");
    const ids=()=>a.run("_fulfillSetWork.dispatched.map(r=>r.id).join(',')");
    a.run("window.fulfillSetMove('dispatched','d1',-1);1");
    s.ok('moving the first row up does nothing',ids()==='d1,d2,d3');
    a.run("window.fulfillSetMove('dispatched','d3',1);1");
    s.ok('moving the last row down does nothing',ids()==='d1,d2,d3');
    a.run("window.fulfillSetMove('dispatched','d1',1);1");
    s.ok('moving down swaps; ids unchanged',ids()==='d2,d1,d3'&&a.run("_fulfillSetWork.dispatched[1].brand")==='GROOVY');
    a.run("window.fulfillSetAdd('dispatched');1");
    s.ok('Add row appends a blank row with a new id (r + base36)',a.run('_fulfillSetWork.dispatched.length')===4&&/^r[a-z0-9]{6,}$/.test(a.run('_fulfillSetWork.dispatched[3].id')));
    a.run("window.fulfillSetAdd('dispatched','d2');1");
    s.ok('"+ Courier for this brand" inserts a row below, brand prefilled',a.run('_fulfillSetWork.dispatched[1].brand')==='AGAINST'&&a.run('_fulfillSetWork.dispatched[1].courier')==='');
    a.run("window.fulfillSetArchive('dispatched','d2');1");
    s.ok('archive sets active:false',a.run("_fulfillSetWork.dispatched.find(r=>r.id==='d2').active")===false);
    a.run("window.fulfillSetRestore('dispatched','d2');1");
    s.ok('restore sets it active again',a.run("_fulfillSetWork.dispatched.find(r=>r.id==='d2').active")===true);
    s.ok('the dirty flag is on after edits',a.run('_fulfillSetDirty()')===true);
    a.run("window.fulfillSetReset(true);1");
    s.ok('Reset drops the edits (working copy equals the saved rows again)',a.run('_fulfillSetDirty()')===false&&a.run('_fulfillSetWork.dispatched.length')===3&&a.run('_fulfillSetConfirm')===null);
  }

  s.section('delete: first-class on every row, inline confirm, last active row refused');
  {
    const a=mk();a.setDoc(DOC());a.run("_fulfillTab='settings';_fulfillSetStart();1");
    a.run("window.fulfillSetDelete('dispatched','d1');1");
    s.ok('Delete asks first (the strip is armed, nothing removed)',a.run('_fulfillSetConfirm')&&a.run('_fulfillSetWork.dispatched.length')===3);
    s.ok('the strip says "Delete this row? Saved days keep it."',/Delete this row\? Saved days keep it\./.test(a.run('_renderFulfillSettings()')));
    a.run("window.fulfillSetDelete('dispatched','d1',false);1");
    s.ok('Keep it cancels',a.run('_fulfillSetConfirm')===null&&a.run('_fulfillSetWork.dispatched.length')===3);
    a.run("window.fulfillSetDelete('dispatched','d1');window.fulfillSetDelete('dispatched','d1',true);1");
    s.ok('delete of an ACTIVE row removes it from the working copy',a.run("_fulfillSetWork.dispatched.map(r=>r.id).join(',')")==='d2,d3');
    a.run("window.fulfillSetDelete('dispatched','d3');window.fulfillSetDelete('dispatched','d3',true);1");
    s.ok('delete of an ARCHIVED row works',a.run("_fulfillSetWork.dispatched.map(r=>r.id).join(',')")==='d2');
    const before=a.toasts().length;
    a.run("window.fulfillSetDelete('dispatched','d2');1");
    s.ok('the last active row cannot be deleted (toast, no strip)',a.toasts().length===before+1&&a.run('_fulfillSetConfirm')===null&&a.run('_fulfillSetWork.dispatched.length')===1);
    const b=mk();b.setDoc(DOC());b.run("_fulfillTab='settings';_fulfillSetStart();1");
    b.run("window.fulfillSetArchive('returns','r2');window.fulfillSetArchive('returns','r1');1");
    s.ok('the last active row cannot be archived either',b.run("_fulfillSetWork.returns.filter(r=>r.active).length")===1);
    s.ok('a save with no active row is refused by validation',!b.run("fulfillSettingsValidate({dispatched:[{id:'a',brand:'A',courier:'B',active:false}],returns:[{id:'b',brand:'A',courier:'B'}]})").ok);
    // Save really deletes: the stored doc no longer has the row, and a day recorded with it can still be edited.
    const c=mk();c.setDoc(DOC());c.run("_fulfillTab='settings';_fulfillSetStart();1");
    c.run("window.fulfillSetDelete('dispatched','d2');window.fulfillSetDelete('dispatched','d2',true);1");
    await c.run('window.fulfillSetSave()');
    s.ok('after Save the deleted row is gone from the stored doc',c.store.writes.length===1&&!c.store.writes[0].dispatched.some(r=>r.id==='d2'));
    c.run("fulfillReports=[{date:'2026-11-02',dispatched:[{brand:'AGAINST',courier:'LEOPARDS',shipments:9,amount:90}],returns:[]}];_fulfillEntryDate='2026-11-02';_renderFulfillEntry();1");
    s.ok('an old day still shows (and can edit) the deleted row it recorded',c.run('_fulfillActiveRows.d[0].courier')==='LEOPARDS'&&c.run('_fulfillActiveRows.d.length')===2);
    s.ok('deleting never writes a saved day document',!c.store.fdocs);
  }

  s.section('save: rev, stale refusal with no write, permission error keeps the working copy');
  {
    const a=mk();a.setDoc(DOC());a.run("_fulfillTab='settings';_fulfillSetStart();1");
    a.run("_fulfillSetWork.dispatched[0].courier='LEOPARDS 2';1");
    await a.run('window.fulfillSetSave()');
    const w=a.store.writes[0];
    s.ok('writes rev+1, v:1, updatedBy/updatedByU, both lists, aliases',w&&w.rev===4&&w.v===1&&w.updatedByU==='afnan'&&w.dispatched.length===3&&w.returns.length===2&&w.aliases&&w.aliases.courier);
    s.ok('local state is replaced and the working copy cleared',a.run('_fulfillCfg().rev')===4&&a.run('_fulfillSetDirty()')===false);
    const b=mk();b.setDoc(DOC());b.store.remote=DOC({rev:9});b.run("_fulfillTab='settings';_fulfillSetStart();_fulfillSetWork.dispatched[0].courier='ZZ';1");
    await b.run('window.fulfillSetSave()');
    s.ok('a stale rev is refused: nothing written, working copy kept, user told',b.store.writes.length===0&&b.run('_fulfillSetWork')!==null&&b.toasts().some(t=>/Someone else changed/.test(t)));
    const c=mk({denied:true});c.setDoc(DOC());c.run("_fulfillTab='settings';_fulfillSetStart();_fulfillSetWork.dispatched[0].courier='ZZ';1");
    await c.run('window.fulfillSetSave()');
    s.ok('permission-denied says the rules are not published and keeps the working copy',c.toasts().some(t=>/not published/i.test(t))&&c.run('_fulfillSetWork')!==null);
    const d=mk();d.setDoc(DOC());d.run("_fulfillTab='settings';_fulfillSetStart();_fulfillSetWork.dispatched[0].brand='';1");
    await d.run('window.fulfillSetSave()');
    s.ok('an invalid working copy never reaches the database',d.store.writes.length===0&&d.toasts().length>0);
    const e=mk({user:U('umair','fulfillment')});e.setDoc(DOC());
    await e.run('window.fulfillSetSave()');
    s.ok('Umair calling save directly writes nothing',e.store.writes.length===0);
  }

  s.section('record day: new-day save refuses when the rows changed since the form was drawn');
  {
    const a=mk();a.setDoc(DOC());
    a.run("fulfillReports=[];_fulfillEntryDate='2026-12-03';_renderFulfillEntry();1");
    s.ok('a new day captures the settings rev',a.run('_fulfillEntryRev')===3);
    a.store.remote=DOC({rev:4});
    a.run("document.getElementById('fd-date').value='2026-12-03';document.getElementById('fd-d-0-ship').value='5';1");
    await a.run('window.saveFulfillReport()');
    s.ok('refused with "Rows changed, reopen Record Day", nothing written',a.toasts().some(t=>/Rows changed, reopen Record Day/.test(t))&&!a.store.fdocs);
  }

  s.section('record day: a second person never wipes the first one silently');
  {
    const a=mk({user:U('mustafa','manager')});a.setDoc(DOC());
    a.run("fulfillReports=[];_fulfillEntryDate='2026-12-03';_renderFulfillEntry();1");
    a.store.day={date:'2026-12-03',updatedAt:1000,updatedBy:'Umair <b>',enteredBy:'Umair <b>',enteredByU:'umair',enteredAt:900,dispatched:[{brand:'GROOVY',courier:'POST-EX',shipments:50,amount:90000}],returns:[],dispatchedTotal:{shipments:50,amount:90000},returnsTotal:{shipments:0,amount:0}};
    a.run("document.getElementById('fd-date').value='2026-12-03';document.getElementById('fd-d-0-ship').value='4';document.getElementById('fd-d-0-amt').value='7000';1");
    await a.run('window.saveFulfillReport()');
    const box=()=>a.run("document.getElementById('fd-clash').innerHTML");
    s.ok('nothing is written over the first save',!a.store.fdocs&&a.store.day.dispatchedTotal.shipments===50);
    s.ok('it shows who saved, their numbers and yours, escaped',/has already saved this day/.test(box())&&/50 · Rs 90,000/.test(box())&&/4 · Rs 7,000/.test(box())&&/Umair &lt;b&gt;/.test(box())&&!/<b>/.test(box()),box());
    await a.run("window.fulfillClashPick('mine')");
    s.ok('Save mine instead writes, and keeps who recorded the day first',a.store.fdocs.length===1&&a.store.day.dispatchedTotal.shipments===4&&a.store.day.enteredBy==='Umair <b>'&&a.store.day.enteredAt===900&&/mustafa/i.test(a.store.day.updatedByU||''),JSON.stringify(a.store.day));
    const b=mk();b.setDoc(DOC());
    b.run("fulfillReports=[];_fulfillEntryDate='2026-12-03';_renderFulfillEntry();1");
    b.store.day=Object.assign({},a.store.day,{updatedAt:2000});
    b.run("document.getElementById('fd-date').value='2026-12-03';document.getElementById('fd-d-0-ship').value='9';1");
    await b.run('window.saveFulfillReport()');
    b.store.day=Object.assign({},b.store.day,{updatedAt:3000});
    await b.run("window.fulfillClashPick('mine')");
    s.ok('if it changed again after you looked, you are asked again',!b.store.fdocs);
    b.run("window.fulfillClashPick('theirs');1");
    s.ok('Keep theirs loads the saved day and writes nothing',!b.store.fdocs&&b.run("fulfillReports.find(x=>x.date==='2026-12-03').updatedAt")===3000&&b.run('_fulfillEntryBase.at')===3000);
    b.run("document.getElementById('fd-d-0-ship').value='11';1");
    await b.run('window.saveFulfillReport()');
    s.ok('an ordinary edit of the day you have open saves straight away',(b.store.fdocs||[]).length===1&&b.store.day.dispatchedTotal.shipments===11);
  }

  s.section('record day: minus numbers and days that have not come are refused');
  {
    const a=mk();a.setDoc(DOC());
    a.run("fulfillReports=[];_fulfillEntryDate='2026-12-03';_renderFulfillEntry();1");
    const tryIt=async(date,ship,amt)=>{a.run('document.getElementById("fd-date").value='+JSON.stringify(date)+';document.getElementById("fd-d-0-ship").value='+JSON.stringify(ship)+';document.getElementById("fd-d-0-amt").value='+JSON.stringify(amt)+';1');await a.run('window.saveFulfillReport()');return a.toasts().pop();};
    s.ok('-5 parcels',/cannot be a minus/.test(await tryIt('2026-12-03','-5','100')));
    s.ok('a minus amount',/amount cannot be a minus/.test(await tryIt('2026-12-03','5','-100')));
    s.ok('half a parcel',/whole number/.test(await tryIt('2026-12-03','2.5','100')));
    s.ok('a day in the future',/has not come yet/.test(await tryIt('2099-03-01','5','100')));
    s.ok('nothing was written',!a.store.fdocs);
    await tryIt('2026-12-03','5','100.50');
    s.ok('a normal day with paisas still saves',(a.store.fdocs||[]).length===1);
  }

  s.section('aliases: chain, rename back, and _sumFulfill merging old and new names');
  {
    const a=mk();
    const A=(o,k,x,y)=>a.run('fulfillRecordRename('+JSON.stringify(o)+',"'+k+'",'+JSON.stringify(x)+','+JSON.stringify(y)+')');
    let al=A({brand:{},courier:{}},'courier','BLUE-EX','LEOPARDS');
    al=A(al,'courier','LEOPARDS','TRAX');
    s.ok('a chain OLD→NEW→NEWER resolves to the latest',a.run('fulfillResolve('+JSON.stringify(al)+',"courier"," blue-ex ")')==='TRAX'&&a.run('fulfillResolve('+JSON.stringify(al)+',"courier","leopards")')==='TRAX');
    const back=A(al,'courier','TRAX','LEOPARDS');
    s.ok('renaming back clears the alias that pointed away',!('LEOPARDS' in back.courier)&&a.run('fulfillResolve('+JSON.stringify(back)+',"courier","BLUE-EX")')==='LEOPARDS'&&a.run('fulfillResolve('+JSON.stringify(back)+',"courier","LEOPARDS")')==='LEOPARDS'&&a.run('fulfillResolve('+JSON.stringify(back)+',"courier","TRAX")')==='LEOPARDS');
    s.ok('resolve is loop-safe',a.run('fulfillResolve({courier:{A:"B",B:"A"}},"courier","A")')!==undefined);
    const cs=A({brand:{},courier:{}},'brand','Groovy','GROOVY');
    s.ok('a case-only rename resolves to the new spelling',a.run('fulfillResolve('+JSON.stringify(cs)+',"brand","groovy")')==='GROOVY');
    // computeAliases from a diff
    const base={dispatched:[row('d1','GROOVY','POST-EX'),row('d2','AGAINST','POST-EX')],returns:[row('r1','GROOVY','POST-EX')]};
    const work={dispatched:[row('d1','GROOVY','PX'),row('d2','AGAINST','PX')],returns:[row('r1','GROOVY','PX')]};
    const ca=a.run('fulfillComputeAliases('+JSON.stringify(base)+','+JSON.stringify(work)+',{brand:{},courier:{}})');
    s.ok('a courier renamed everywhere records old→new',ca.courier['POST-EX']==='PX');
    const work2={dispatched:[row('d1','GROOVY','PX'),row('d2','AGAINST','POST-EX')],returns:base.returns};
    const ca2=a.run('fulfillComputeAliases('+JSON.stringify(base)+','+JSON.stringify(work2)+',{brand:{},courier:{}})');
    s.ok('no alias when another row still uses the old courier (history would be merged wrongly)',!ca2.courier['POST-EX']);
    // _sumFulfill
    a.setDoc(DOC({aliases:{brand:{GROOVY:'GROOVY STORE'},courier:{'POST-EX':'PX'}}}));
    const sum=a.run("_sumFulfill([{dispatched:[{brand:'GROOVY',courier:'POST-EX',shipments:10,amount:100}],returns:[{brand:'GROOVY',courier:'POST-EX',shipments:1,amount:5}]},{dispatched:[{brand:'GROOVY STORE',courier:'PX',shipments:5,amount:50}],returns:[]}])");
    s.ok('old and new names merge into one brand and one courier bucket',Object.keys(sum.brand).join()==='GROOVY STORE'&&sum.brand['GROOVY STORE'].dShip===15&&sum.brand['GROOVY STORE'].rShip===1&&Object.keys(sum.courier).join()==='PX'&&sum.dShip===15);
    const tr=a.run("_fulfillCourierTrend([{date:'2026-12-01',dispatched:[{courier:'POST-EX',shipments:10}],returns:[]},{date:'2026-12-09',dispatched:[{courier:'PX',shipments:10}],returns:[{courier:'PX',shipments:1}]}])");
    s.ok('the courier trend merges too (one series)',tr.series.length===1&&tr.series[0].key==='c:PX');
    const saved={brand:'GROOVY',courier:'POST-EX'};
    s.ok('stored day rows are left exactly as recorded (no rewrite)',a.run("fulfillReports=[{date:'2026-12-01',dispatched:[{brand:'GROOVY',courier:'POST-EX'}]}];fulfillReports[0].dispatched[0].courier")===saved.courier&&!a.store.fdocs);
  }

  s.section('courier colours: known keep theirs, others stable');
  {
    const a=mk();
    s.ok('POST-EX keeps its colour',a.run("fulfillCourierColor('POST-EX')")==='#7B1F2A'&&a.run("fulfillCourierColor('tcs')")==='#B47512');
    const c1=a.run("fulfillCourierColor('LEOPARDS')"),c2=a.run("fulfillCourierColor(' leopards ')");
    s.ok('an unknown courier gets a deterministic palette colour (case/space-insensitive)',c1===c2&&/^#[0-9A-F]{6}$/i.test(c1)&&a.run('_FULFILL_COURIER_PALETTE').includes(c1));
    s.ok('different names spread over the palette',new Set(['TRAX','M&P','CALL','SWIFT','KANGAROO','DAEWOO','FEDEX'].map(n=>a.run("fulfillCourierColor('"+n+"')"))).size>=3);
  }

  s.section('Excel import: brand spellings come from the active rows, aliases and the old five');
  {
    const a=mk();a.setDoc(DOC({dispatched:[row('d1','Groovy Store','TCS'),row('d2','Zed Brand','PX')],aliases:{brand:{Against:'AGAINST X'},courier:{'POST-EX':'PX'}}}));
    const C=(x)=>a.run('fulfillCanonBrand('+JSON.stringify(x)+',_fulfillCfg())');
    s.ok('an active row spelling is matched case-insensitively',C('  zed brand')==='Zed Brand'&&C('GROOVY STORE')==='Groovy Store');
    s.ok('the old five still work',C('cultured legacy')==='Cultured Legacy'&&C('groovy/culture')==='Groovy/Culture');
    s.ok('an alias wins and an unknown brand is kept as typed (trimmed)',C('against')==='AGAINST X'&&C(' Mystery ')==='Mystery');
    s.ok('courier text goes through aliases',a.run("fulfillCanonCourier('post-ex',_fulfillCfg())")==='PX'&&a.run("fulfillCanonCourier(' TCS ',_fulfillCfg())")==='TCS');
    s.ok('the parser uses them',/fulfillCanonBrand\(b,cfg\)/.test(FUL_SRC)&&/fulfillCanonCourier\(r\[2\],cfg\)/.test(FUL_SRC));
  }

  s.section('hostile strings are only ever text');
  {
    const bad='<img src=x onerror=alert(1)>"\'';
    const a=mk();a.setDoc(DOC({dispatched:[row('d1',bad,bad)]}));
    a.run("_fulfillTab='settings';1");
    const h=a.run('_renderFulfillSettings()');
    s.ok('Settings markup carries no raw tag from a stored name',h.indexOf('<img')<0&&h.indexOf('&lt;img')>0);
    a.run("fulfillReports=[];_fulfillEntryDate='2026-12-05';1");
    const e=a.run('_renderFulfillEntry()');
    s.ok('Record Day escapes brand and courier',e.indexOf('<img')<0&&e.indexOf('&lt;img')>0);
    const sum=a.run("_sumFulfill([{dispatched:[{brand:'"+'X'+"',courier:'Y',shipments:1,amount:1}]}]).brand");
    s.ok('an id that could break an onclick is refused at load',a.run("fulfillNormSettings({dispatched:[{id:\"a');alert(1);('\",brand:'A',courier:'B'}]}).dispatched.length")===4);
  }

  s.section('source rules for the new UI code');
  {
    const i=FUL_SRC.indexOf('// ── Settings tab UI'),j=FUL_SRC.indexOf('//  PART 2 — PostEx');
    const ui=FUL_SRC.slice(i,j);
    s.ok('no confirm / alert / prompt',!/\b(confirm|alert|prompt)\s*\(/.test(ui.replace(/confirm\)/g,'').replace(/function\(list,id,confirm\)/,'')));
    s.ok('no literal hex colour in the Settings UI',!/#[0-9a-fA-F]{3,6}\b/.test(ui.replace(/&#39;/g,'')));
    s.ok('inputs are 16px and 44px tall',/font-size:16px/.test(ui)&&/min-height:44px/.test(ui));
    s.ok('the rules mirror: write needs the three emails and the doc id',/match \/fulfillment_settings\/\{doc\}[\s\S]*?doc == 'rows'[\s\S]*?afnan@groovy\.op/.test(read('firestore.rules')));
  }

  s.section('edge cases: object keys, XSS everywhere, index alignment, cycles, stale tab, offline, repaired lists, trend, colours');
  {
    const a=mk();
    const odd=['constructor','__proto__','label','toString','hasOwnProperty'];
    const rows=odd.map(n=>({brand:n,courier:n,shipments:2,amount:20}));
    const sum=a.run('_sumFulfill('+JSON.stringify([{dispatched:rows,returns:[]}])+')');
    s.ok('_sumFulfill keeps couriers named constructor / __proto__ / label as ordinary keys',odd.every(n=>sum.courier[n]&&sum.courier[n].dShip===2&&sum.brand[n].dShip===2)&&sum.dShip===10);
    const reps=[{date:'2026-12-01',dispatched:rows,returns:[]},{date:'2026-12-08',dispatched:rows,returns:[]}];
    const tr=a.run('_fulfillCourierTrend('+JSON.stringify(reps)+')');
    s.ok('_fulfillCourierTrend keeps them too (one series each, nothing crashes)',tr.series.length===5&&odd.every(n=>tr.series.some(x=>x.key==='c:'+n&&x.label===n))&&tr.points.every(p=>typeof p.label==='string'&&odd.every(n=>p['c:'+n]===0)));
    const ab=mk();ab.run('_fulfillSettings={loaded:true,doc:JSON.parse(\'{"dispatched":[],"aliases":{"courier":{"__proto__":"X","constructor":"Y"},"brand":{}}}\')};1');
    s.ok('a stored alias key __proto__ does not poison anything',ab.run("({}).X===undefined&&({}).Y===undefined")&&ab.run("fulfillResolve(_fulfillCfg().aliases,'courier','__proto__')")==='X');

    // XSS everywhere a name is drawn
    const bad='<img src=x onerror=alert(1)>';
    const x=mk();x.setDoc(DOC({dispatched:[row('d1',bad,bad)]}));
    x.run("fulfillReports=[{date:'2026-12-01',dispatched:[{brand:'"+bad.replace(/'/g,"")+"',courier:'"+bad+"',shipments:3,amount:30}],returns:[]},{date:'2026-12-08',dispatched:[{brand:'B',courier:'"+bad+"',shipments:3,amount:30}],returns:[]}];_fulfillRangeKey='all';1");
    let an='';try{an=x.run('_renderFulfillAnalytics()');}catch(e){an='THREW '+e.message;}
    s.ok('Analytics tables and legend carry no raw tag from a name ('+an.slice(0,40).replace(/\n/g,' ')+')',an.indexOf('<img')<0&&an.indexOf('THREW')<0);
    s.ok('Settings inputs, preview and strip escape names',(()=>{x.run("_fulfillTab='settings';1");const h=x.run('_renderFulfillSettings()');return h.indexOf('<img')<0&&h.indexOf('&lt;img')>0;})());

    // index alignment: a template reorder never moves an existing day's values
    const r1=mk();r1.setDoc(DOC());
    r1.run("fulfillReports=[{date:'2026-11-05',dispatched:[{brand:'AGAINST',courier:'LEOPARDS',shipments:7,amount:70},{brand:'GROOVY',courier:'TCS',shipments:9,amount:90}],returns:[]}];_fulfillEntryDate='2026-11-05';_renderFulfillEntry();1");
    const before=JSON.stringify(r1.run('_fulfillActiveRows.d'));
    r1.setDoc(DOC({rev:4,dispatched:[row('d2','AGAINST','LEOPARDS'),row('d1','GROOVY','TCS')]}));
    r1.run("_renderFulfillEntry();1");
    s.ok('a saved day renders its rows in its own order after the template is reordered (values stay on their labels)',JSON.stringify(r1.run('_fulfillActiveRows.d'))===before&&r1.run('_fulfillActiveRows.d[0].brand')==='AGAINST');
    s.ok('and the inputs are prefilled by that same position',/id="fd-d-0-ship"\s+value="7"/.test(r1.run('_renderFulfillEntry()')));

    // alias cycle, chain of three, rename to an existing name
    const c=mk();
    s.ok('an alias cycle A<->B resolves without hanging or throwing',(()=>{const t=Date.now();const v=c.run("fulfillResolve({courier:{A:'B',B:'A'}},'courier','A')");return typeof v==='string'&&Date.now()-t<500;})());
    s.ok('a three-step chain A->B->C resolves to C',c.run("fulfillResolve({courier:{A:'B',B:'C'}},'courier','a')")==='C');
    const dupW={dispatched:[row('a','GROOVY','TCS'),row('b','GROOVY','BYKIA')],returns:[row('r','X','Y')]};
    dupW.dispatched[1].courier='tcs';
    s.ok('renaming a row to a name that already exists in its list is refused (duplicate)',!c.run('fulfillSettingsValidate('+JSON.stringify(dupW)+')').ok);

    // stale tab: page and body never expose the editor to a non-permitted user
    const u=mk({user:U('mustafa2','manager')});
    u.run("_fulfillSection='reporting';_fulfillTab='settings';1");
    const pg=u.run('_renderFulfillmentPage()');
    s.ok('a stale settings tab is dropped before the page is drawn (no editor, no settings tab button)',u.run('_fulfillTab')==='analytics'&&pg.indexOf('fs-grid')<0&&pg.indexOf("switchFulfillTab('settings')")<0&&/tab-btn active" onclick="window.switchFulfillTab\('analytics'\)/.test(pg));
    u.run("window.switchFulfillTab('settings');1");
    s.ok('switchFulfillTab(settings) is refused for them too',u.run('_fulfillTab')==='analytics');

    // repaired lists are said, not silent; a failed read is said; permission denied does not break Record Day / Analytics
    const rp=mk();rp.setDoc(DOC({returns:[row('r1','A','B',false)]}));rp.run("_fulfillTab='settings';1");
    s.ok('a repaired list shows a visible notice on the Settings tab',/Returns rows: the stored list was missing, damaged or had no active row/.test(rp.run('_renderFulfillSettings()')));
    const nl=mk({readThrows:true});await nl.run('_fulfillLoadSettings()');nl.run("_fulfillTab='settings';1");
    s.ok('a failed read is shown on the Settings tab and Record Day still renders the built-in rows',/could not be read/.test(nl.run('_renderFulfillSettings()'))&&(()=>{nl.run("fulfillReports=[];_fulfillEntryDate='2026-12-01';1");const e=nl.run('_renderFulfillEntry()');return /fd-d-3-ship/.test(e)&&/fd-r-3-ship/.test(e)&&!/fd-d-4-ship/.test(e)&&!/fd-r-4-ship/.test(e);})());
    s.ok('Analytics renders with the built-in aliases-free config when the read failed',(()=>{nl.run("fulfillReports=[{date:'2026-12-01',dispatched:[{brand:'GROOVY',courier:'POST-EX',shipments:3,amount:30}],returns:[]}];_fulfillRangeKey='all';1");return nl.run('_renderFulfillAnalytics()').length>100;})());
    const off=mk({user:U('afnan')});off.setDoc(DOC());off.run("_fulfillTab='settings';_fulfillSetStart();_fulfillSetWork.dispatched[0].courier='ZZ';1");
    off.run("navigator={onLine:false};1");
    await off.run('window.fulfillSetSave()');
    s.ok('an offline save says it needs a connection, writes nothing, and keeps the edit',off.toasts().some(t=>/needs a connection/.test(t))&&off.store.writes.length===0&&off.run('_fulfillSetDirty()')===true);

    // trend: an un-merged old name would show a false dip; with the alias it is one series, no zero week
    const t2=mk();t2.setDoc(DOC({aliases:{brand:{},courier:{'POST-EX':'PX'}}}));
    const T=t2.run("_fulfillCourierTrend([{date:'2026-12-01',dispatched:[{courier:'POST-EX',shipments:10}],returns:[{courier:'POST-EX',shipments:2}]},{date:'2026-12-08',dispatched:[{courier:'PX',shipments:10}],returns:[{courier:'PX',shipments:2}]}])");
    s.ok('the renamed courier is ONE series with both weeks at 20% (no 0% dip)',T.series.length===1&&T.points.length===2&&T.points.every(p=>p['c:PX']===20));

    // colours: deterministic, never one of the four fixed colours, spread apart
    const fixed=['#7B1F2A','#185FA5','#B47512','#0E7C7B'];
    const pal=c.run('_FULFILL_COURIER_PALETTE');
    const dist=(h,k)=>{const f=q=>[1,3,5].map(i=>parseInt(q.slice(i,i+2),16));const A=f(h),B=f(k);return Math.sqrt(A.reduce((t,v,i)=>t+(v-B[i])**2,0));};
    s.ok('no palette colour equals or sits near a fixed courier colour (distance >= 60)',pal.every(p=>fixed.every(f=>dist(p,f)>=60)));
    s.ok('palette colours are spread apart (pairwise distance >= 45)',pal.every((p,i)=>pal.every((q,j)=>i===j||dist(p,q)>=45)));
    s.ok('unknown couriers never get a fixed colour or the old grey',['TRAX','M&P','CALL','SWIFT','x','constructor'].every(n=>{const v=c.run("fulfillCourierColor("+JSON.stringify(n)+")");return fixed.indexOf(v)<0&&v!=='#6B6B6B';}));
    s.ok('the colour belongs to the FINAL name (rename keeps the courier\'s colour from its new name)',t2.run("fulfillCourierColor(fulfillResolve(_fulfillCfg().aliases,'courier','POST-EX'))")===t2.run("fulfillCourierColor('PX')"));

    // settings never write saved days; stored days are untouched
    const w=mk();w.setDoc(DOC());w.run("_fulfillTab='settings';_fulfillSetStart();_fulfillSetWork.dispatched[0].courier='RENAMED';window.fulfillSetArchive('dispatched','d2');window.fulfillSetDelete('dispatched','d2',true);1");
    await w.run('window.fulfillSetSave()');
    s.ok('rename / archive / delete write only fulfillment_settings (no setDoc of a day)',w.store.writes.length===1&&!w.store.fdocs);
  }

  s.section('follow-ups: skipped renames, tap targets, salvage, reset confirm, palette contrast, export');
  {
    // 1. a rename that cannot be aliased is SAID (notice + toast) and can be applied to the other rows
    const a=mk();a.setDoc(DOC({dispatched:[row('d1','GROOVY','TCS'),row('d2','AGAINST','TCS')],returns:[row('r1','GROOVY','TCS')]}));
    a.run("_fulfillTab='settings';_fulfillSetStart();_fulfillSetWork.dispatched[0].courier='TCS2';1");
    await a.run('window.fulfillSetSave()');
    const nt=a.run('_fulfillSetNotice');
    s.ok('the save records a skipped-rename notice for TCS -> TCS2',nt&&nt.length===1&&nt[0].from==='TCS'&&nt[0].to==='TCS2'&&nt[0].why==='used');
    s.ok('the toast carries the plain-language message',a.toasts().some(t=>/'TCS' was renamed to 'TCS2' here, but another row still uses 'TCS', so Analytics will show them as separate lines\. Rename the other row too to merge them\./.test(t)));
    s.ok('no alias was recorded for it',!a.store.writes[0].aliases.courier.TCS);
    const h=a.run('_renderFulfillSettings()');
    s.ok('the Settings tab shows it with the rows that still use the old name and an explicit button',/id="fs-notice"/.test(h)&&/Dispatched row 2, Returns row 1/.test(h)&&/Rename those rows to TCS2/.test(h));
    a.run('window.fulfillSetApplyRename(0);1');
    s.ok('the button renames EVERY other row in the working copy (not saved yet)',a.run("_fulfillSetWork.dispatched[1].courier")==='TCS2'&&a.run("_fulfillSetWork.returns[0].courier")==='TCS2'&&a.run('_fulfillSetNotice')===null&&a.store.writes.length===1);
    await a.run('window.fulfillSetSave()');
    s.ok('saving then records the alias, so history merges',a.store.writes[1]&&a.store.writes[1].aliases.courier.TCS==='TCS2'&&a.run('_fulfillSetNotice')===null);
    const b=mk();b.setDoc(DOC({dispatched:[row('d1','GROOVY','TCS'),row('d2','AGAINST','TCS')]}));
    b.run("_fulfillTab='settings';_fulfillSetStart();_fulfillSetWork.dispatched[0].courier='A1';_fulfillSetWork.dispatched[1].courier='B1';1");
    await b.run('window.fulfillSetSave()');
    s.ok('a rename to two different names says so (conflict)',(b.run('_fulfillSetNotice')||[]).some(n=>n.why==='conflict')&&b.toasts().some(t=>/different names in different rows/.test(t)));
    const c=mk();c.setDoc(DOC({dispatched:[row('d1','GROOVY','TCS'),row('d2','AGAINST','TCS')]}));
    c.run("_fulfillTab='settings';_fulfillSetStart();_fulfillSetWork.dispatched[0].courier='TCS2';1");await c.run('window.fulfillSetSave()');
    c.run("window.fulfillSetInput('dispatched','d1','brand',{value:'GROOVY X'});1");
    s.ok('the next edit clears the notice',c.run('_fulfillSetNotice')===null);
    const d=mk();d.setDoc(DOC({dispatched:[row('d1','GROOVY','TCS'),row('d2','AGAINST','TCS')]}));
    d.run("_fulfillTab='settings';_fulfillSetStart();_fulfillSetWork.dispatched[0].courier='TCS2';1");await d.run('window.fulfillSetSave()');
    d.run('window.fulfillSetDismissNotice();1');
    s.ok('Dismiss clears it',d.run('_fulfillSetNotice')===null&&d.run('_renderFulfillSettings()').indexOf('fs-notice')<0);

    // 2. every Settings button is at least 44px tall
    const e=mk();e.setDoc(DOC());e.run("_fulfillTab='settings';_fulfillSetStart();window.fulfillSetDelete('dispatched','d1');1");
    const html=e.run('_renderFulfillSettings()');
    const btns=html.match(/<button[^>]*>/g)||[];
    const small=btns.filter(x=>/class="btn-sm"/.test(x)&&!/min-height:44px/.test(x));
    s.ok('every btn-sm in Settings (arrows, Archive, Delete, strip, notice, discard) has min-height:44px ('+small.length+' small)',btns.length>10&&small.length===0);

    // 4. salvage
    const f=mk();
    f.run('_fulfillSettings={loaded:true,doc:'+JSON.stringify({dispatched:[row('d1','GROOVY','TCS'),{id:'bad id',brand:'X',courier:'Y'},row('d2','A','B'),{id:'d3',brand:'',courier:'Z'}],returns:[row('r1','R','S')]})+'};1');
    const cf=f.run('_fulfillCfg()');
    s.ok('bad rows are dropped, the valid ones kept in order (not the built-in rows)',cf.dispatched.map(r=>r.id).join()==='d1,d2'&&cf.repaired.dispatched===false&&cf.dropped.dispatched===2&&cf.dropped.returns===0);
    s.ok('Record Day warns the permitted user in one line',/Row settings: 2 damaged saved row\(s\) were ignored/.test((f.run("fulfillReports=[];_fulfillEntryDate='2026-12-02';1"),f.run('_renderFulfillEntry()'))));
    const g=mk({user:U('umair','fulfillment')});
    g.run('_fulfillSettings={loaded:true,doc:'+JSON.stringify({dispatched:[row('d1','GROOVY','TCS'),{id:'x y',brand:'X',courier:'Y'}]})+'};fulfillReports=[];_fulfillEntryDate="2026-12-02";1');
    s.ok('nobody else sees that line (Umair)',g.run('_renderFulfillEntry()').indexOf('Row settings:')<0);
    const hh=mk();hh.run('_fulfillSettings={loaded:true,doc:'+JSON.stringify({dispatched:[{id:'a b',brand:'X',courier:'Y'}]})+'};fulfillReports=[];_fulfillEntryDate="2026-12-02";1');
    s.ok('a list with no valid active row uses defaults and the line says so',/built-in rows are used/.test(hh.run('_renderFulfillEntry()')));

    // 5. reset confirm
    const r=mk();r.setDoc(DOC());r.run("_fulfillTab='settings';_fulfillSetStart();_fulfillSetWork.dispatched[0].courier='ZZ';1");
    r.run('window.fulfillSetReset();1');
    s.ok('Reset with unsaved edits asks first and discards nothing',r.run('_fulfillSetResetAsk')===true&&r.run('_fulfillSetWork.dispatched[0].courier')==='ZZ'&&/Discard unsaved changes\?/.test(r.run('_renderFulfillSettings()')));
    r.run('window.fulfillSetResetCancel();1');
    s.ok('Keep editing keeps them',r.run('_fulfillSetResetAsk')===false&&r.run('_fulfillSetWork.dispatched[0].courier')==='ZZ');
    r.run('window.fulfillSetReset();window.fulfillSetReset(true);1');
    s.ok('Discard drops them',r.run('_fulfillSetDirty()')===false&&r.run('_fulfillSetWork.dispatched[0].courier')==='TCS');
    r.run('window.fulfillSetReset();1');
    s.ok('Reset with nothing to lose does not ask',r.run('_fulfillSetResetAsk')===false);

    // 6. palette contrast against both chart backgrounds (card surface #FFF light, #17171A dark)
    const lum=h=>{const c=[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255).map(v=>v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4));return .2126*c[0]+.7152*c[1]+.0722*c[2];};
    const cr=(x,y)=>{const A=lum(x),B=lum(y);return (Math.max(A,B)+.05)/(Math.min(A,B)+.05);};
    const pal=a.run('_FULFILL_COURIER_PALETTE');
    s.ok('every palette colour is >= 3:1 on the light surface and on the dark surface',pal.every(p=>cr(p,'#FFFFFF')>=3&&cr(p,'#17171A')>=3));

    // 7. the Excel export keeps the names exactly as recorded
    const x=mk();x.setDoc(DOC({aliases:{brand:{},courier:{'POST-EX':'PX'}}}));
    x.run("XLSX={utils:{book_new:()=>({}),book_append_sheet:(w,sh,n)=>{(XLSX.sheets=XLSX.sheets||{})[n]=sh;},json_to_sheet:r=>r},writeFile(){}};fulfillReports=[{date:'2026-12-01',dispatched:[{brand:'GROOVY',courier:'POST-EX',shipments:1,amount:1}],returns:[]}];window.fulfillExport();1");
    s.ok('export Detail has the stored courier (POST-EX), not the alias (PX)',x.run("XLSX.sheets.Detail[0].Courier")==='POST-EX');
    s.ok('the Settings note says so',/Excel export of the Log keeps the names exactly as they were recorded/.test(x.run('_renderFulfillSettings()')));
  }

  s.section('PDF: names are clamped for the paper copy only (the real engine, a recording fake jsPDF)');
  {
    const a=mk();
    const longC='Leopards Courier Services Pakistan',longB='Groovy Against Culture Pakistan Limited Edition';
    const rep={date:'2026-12-01',enteredBy:'U',dispatched:[{brand:longB,courier:longC,shipments:12345,amount:99999}],returns:[],dispatchedTotal:{shipments:12345,amount:99999},returnsTotal:{shipments:0,amount:0}};
    const data=a.run('_fulfillPdfData('+JSON.stringify(rep)+',"2026-12-01")');
    s.ok('the PDF data clamps courier to 14 and brand to 30 with dots; short names are untouched',data.dispatched[0].courier.length===14&&data.dispatched[0].courier.endsWith('...')&&data.dispatched[0].brand.length===30&&a.run("fulfillPdfClamp('TCS',14)")==='TCS');
    s.ok('the stored day is not changed by building the PDF data',rep.dispatched[0].courier===longC);
    const FAKE=`__docs=[];FakePDF=function(){let size=16;const texts=[];const d={texts,internal:{pageSize:{getWidth:()=>595.28,getHeight:()=>841.89}}};d.setFontSize=z=>{size=z;return d;};d.getNumberOfPages=()=>1;d.getTextWidth=t=>String(t).length*size*0.5;d.splitTextToSize=(t)=>[String(t)];d.text=function(t,x,y,o){(Array.isArray(t)?t:[t]).forEach(q=>texts.push({t:String(q),x,y,size,align:o&&o.align||null}));return d;};d.output=()=>({size:1,fake:true});d.save=()=>{};d.getFontList=()=>({});const p=new Proxy(d,{get(tg,k){if(k in tg)return tg[k];if(typeof k!=='string'||k==='then')return undefined;return function(){return p;};}});__docs.push(d);return p;};window.jspdf={jsPDF:function(o){return new FakePDF(o);}};window.open=()=>({closed:false,document:{open(){},write(){},close(){}},close(){}});`;
    const e=harness.loadApp({files:['js/print-engine.js'],currentPage:'dashboard',globals:{console:{log(){},info(){},error(){},warn(){}},URL:{createObjectURL(){throw new TypeError('x');},revokeObjectURL(){}}}});
    e.run(FAKE);
    await e.run('window.printDocument('+JSON.stringify({type:'daily-performance',filename:'t.pdf',deliver:'blob',data})+')');
    const texts=e.run('__docs[0].texts');
    s.ok('the engine drew the clamped names, never the long ones',texts.some(t=>t.t===data.dispatched[0].courier)&&!texts.some(t=>t.t===longC||t.t===longB));
    const jspdf=require(path.join(__dirname,'..','assets/vendor/jspdf-2.5.1.umd.min.js'));const J=jspdf.jsPDF||(jspdf.jspdf&&jspdf.jspdf.jsPDF);
    if(typeof J==='function'){
      const doc=new J({unit:'pt',format:'a4'});doc.setFont('helvetica','normal');doc.setFontSize(11);
      s.ok('the clamped courier ends before the right-aligned 12,345 starts (205+95+108-6 edge)',205+6+doc.getTextWidth(data.dispatched[0].courier)<205+95+108-6-doc.getTextWidth('12,345'));
      s.ok('the clamped brand stays inside its 205pt column',doc.getTextWidth(data.dispatched[0].brand)<199);
    }
  }

  s.section('print engine: a 22-character brand and a 14-character courier stay inside their columns');
  {
    const jspdf=require(path.join(__dirname,'..','assets/vendor/jspdf-2.5.1.umd.min.js'));
    const J=(jspdf.jsPDF||(jspdf.jspdf&&jspdf.jspdf.jsPDF));
    s.ok('the vendored jsPDF loads in node',typeof J==='function');
    if(typeof J==='function'){
      const doc=new J({unit:'pt',format:'a4'});
      doc.setFont('helvetica','bold');doc.setFontSize(11); // _dpTable: body 11pt, bold on the total row (the widest case)
      const w=t=>doc.getTextWidth(t);
      const brand22=w('GROOVY AGAINST CULTURE'),brand28=w('GROOVY AGAINST CULTURE PAKISTAN');
      s.ok('a realistic 22-character brand fits the 205pt brand column (199pt of text room)',brand22<199);
      const cour14=w('LEOPARDS COURI');
      // columns: brand 205, courier 95, shipments 108 (right-aligned, ends at +6 padding), amount 115
      const courierEnd=205+6+cour14,shipStart=205+95+108-6-w('99,999');
      s.ok('a 14-character uppercase courier may be wider than its 95pt column ('+cour14.toFixed(0)+'pt) but ends before a 5-digit shipments figure starts',courierEnd<shipStart);
      s.ok('the all-W worst case does overflow (so the caps are a guard for normal names, not a clip)',w('W'.repeat(22))>199);
    }
    s.ok('the engine draws cells with doc.text and no clipping (so the caps are what protect the table)',/doc\.text\(String\(txt\)/.test(ENGINE_SRC)&&!/_dpTable[\s\S]{0,1800}clip\(/.test(ENGINE_SRC));
  }
}

const REVERTS=[
  ['skipped notice recorded',{mutFul:x=>mut(x,"if(stillUsed){if(skipped)skipped.push({kind,from:p.from,to:p.to,why:'used'});continue;}","if(stillUsed){continue;}")}],
  ['apply rename button',{mutFul:x=>mut(x,"if(fulfillKey(r[n.kind])===fulfillKey(n.from)){r[n.kind]=n.to;c++;}","if(false){c++;}")}],
  ['notice cleared on next edit',{mutFul:x=>mut(x,"(field!=='brand'&&field!=='courier'))return;\n  _fulfillTouch();","(field!=='brand'&&field!=='courier'))return;")}],
  ['tap target 44',{mutFul:x=>mut(x,"const btn=(label,fn,dis,extra)=>`<button class=\"btn-sm\" style=\"min-height:44px;","const btn=(label,fn,dis,extra)=>`<button class=\"btn-sm\" style=\"min-height:36px;")}],
  ['salvage valid rows',{mutFul:x=>mut(x,"||!r.brand.trim()||!r.courier.trim()){bad++;continue;}","||!r.brand.trim()||!r.courier.trim()){return def;}")}],
  ['record day warning',{mutFul:x=>mut(x,"  return bits.length?`<div role=\"status\"","  return false?`<div role=\"status\"")}],
  ['reset confirm',{mutFul:x=>mut(x,"if(confirm!==true&&_fulfillSetDirty()){","if(false){")}],
  ['trend key prefix',{mutFul:x=>mut(x,"p['c:'+c]=cc.d","p[c]=cc.d")}],
  ['palette contrast',{mutFul:x=>mut(x,"'#9569D3'","'#5B3FA0'")}],
  ['export raw names',{mutFul:x=>mut(x,"Type:'Dispatched',Brand:row.brand,Courier:row.courier","Type:'Dispatched',Brand:row.brand,Courier:_resolveCourier(row.courier)")}],

  ['null-proto maps in _sumFulfill',{mutFul:x=>mut(x,"const brand=_fulfillNM(),courier=_fulfillNM();","const brand={},courier={};")}],
  ['null-proto maps in trend',{mutFul:x=>mut(x,"const totals=_fulfillNM();","const totals={};")}],
  ['gate trim / case fold',{mutFul:x=>mut(x,"FULFILL_SETTINGS_USERS.indexOf(session.u.trim().toLowerCase())>=0","FULFILL_SETTINGS_USERS.indexOf(session.u)>=0")}],
  ['stale tab reset on page render',{mutFul:x=>mut(x,"  if(_fulfillTab==='settings'&&!_fulfillCanSettings())_fulfillTab='analytics'; // a stale tab never exposes the editor\n","")}],
  ['PDF clamp',{mutFul:x=>mut(x,"dispatched:_fulfillPdfRows(r.dispatched),","dispatched:r.dispatched||[],")}],
  ['offline message',{mutFul:x=>mut(x,"navigator.onLine===false)return showToast(","navigator.onLine===1)return showToast(")}],
  ['repaired notice',{mutFul:x=>mut(x,"if(cfgNow.repaired[l])notice.push(","if(false)notice.push(")}],
  ['escape in Analytics',{mutFul:x=>mut(x,"${td(_fulfillEsc(name),'left'","${td(name,'left'")}],
  ['palette collides with a fixed colour',{mutFul:x=>mut(x,"'#5B3FA0','#2F7D32'","'#7B1F2B','#2F7D32'")}],

  ['gate list',{mutFul:x=>mut(x,"const FULFILL_SETTINGS_USERS=['afnan','ammar','mustafa'];","const FULFILL_SETTINGS_USERS=['afnan','ammar','mustafa','umair'];")}],
  ['gate in showFulfillTab',{mutFul:x=>mut(x,"(tab==='settings'&&_fulfillCanSettings())?tab:'analytics'","(tab==='settings')?tab:'analytics'")}],
  ['alias in _sumFulfill',{mutFul:x=>mut(x,"bump(brand,rb(row.brand),o=>{o.dShip","bump(brand,row.brand,o=>{o.dShip")}],
  ['alias in trend',{mutFul:x=>mut(x,"const c=_resolveCourier(row.courier);(w[c]=w[c]||{d:0,r:0}).d","const c=row.courier;(w[c]=w[c]||{d:0,r:0}).d")}],
  ['stale rev check',{mutFul:x=>mut(x,"if(remote!==cfg.rev){","if(false){")}],
  ['last active row on delete',{mutFul:x=>mut(x,"if(l[i].active!==false&&l.filter(r=>r.active!==false).length<=1)return showToast('Keep at least one active row in this list.',true);\n  if(confirm","if(confirm")}],
  ['delete confirm strip',{mutFul:x=>mut(x,"if(confirm!==true){_fulfillSetConfirm={list:L,id};return _fulfillSetRerender();}","")}],
  ['merge dedupe by alias',{mutFul:x=>mut(x,"const k=r=>fulfillKey(fulfillResolve(aliases,'brand',r.brand))+'|'+fulfillKey(fulfillResolve(aliases,'courier',r.courier));","const k=r=>fulfillKey(r.brand)+'|'+fulfillKey(r.courier);")}],
  ['active-only template',{mutFul:x=>mut(x,"cfg[list==='r'?'returns':'dispatched'].filter(r=>r.active)","cfg[list==='r'?'returns':'dispatched']")}],
  ['defaults when no active row',{mutFul:x=>mut(x,"return out.some(r=>r.active)?out:def;","return out;")}],
  ['validation: no active',{mutFul:x=>mut(x,"if(!rows.some(r=>r.active))errors.push","if(false)errors.push")}],
  ['validation: duplicates',{mutFul:x=>mut(x,"if(seen.has(k))errors.push","if(false)errors.push")}],
  ['validation: brand cap',{mutFul:x=>mut(x,"r.brand.length>FULFILL_BRAND_MAX","false")}],
  ['escape on Record Day',{mutFul:x=>mut(x,"${_fulfillEsc(r.brand)}</td>","${r.brand}</td>")}],
  ['id pattern at load',{mutFul:x=>mut(x,"!/^[A-Za-z0-9_-]{1,40}$/.test(r.id)||","")}],
  ['new-day rev refusal',{mutFul:x=>mut(x,"if(_fulfillCfg().rev!==_fulfillEntryRev)return","if(false)return")}],
  ['rename-back clears alias',{mutFul:x=>mut(x,"for(const k of Object.keys(m))if(fulfillKey(k)===nk)delete m[k];","")}],
  ['colour determinism',{mutFul:x=>mut(x,"return _FULFILL_COURIER_PALETTE[h%_FULFILL_COURIER_PALETTE.length];","return _FULFILL_COURIER_PALETTE[(globalThis.__fulfillMutTick=(globalThis.__fulfillMutTick|0)+1)%_FULFILL_COURIER_PALETTE.length];")}],
  ['import canon from settings',{mutFul:x=>mut(x,"cfg.dispatched.concat(cfg.returns).forEach(r=>{if(r.active)map[fulfillKey(r.brand)]=r.brand;});","")}],
  ['permission message',{mutFul:x=>mut(x,"showToast('Settings are not published yet — ask an owner to republish firestore.rules.',true)","showToast('Save failed',true)")}],
  ['save gate',{mutFul:x=>mut(x,"window.fulfillSetSave=async function(){\n  if(!_fulfillCanSettings())return showToast('Not allowed.',true);","window.fulfillSetSave=async function(){")}]
];

module.exports=async function(){
  const s=suite('fulfill-settings');
  M={};
  await body(s);
  s.section('revert checks: each guard, undone, fails at least one named assertion');
  for(const [name,m] of REVERTS){
    const fails=[];
    const fake={section(){},ok(n,c){if(!c)fails.push(n);}};
    M=m;
    try{await body(fake);}catch(e){fails.push('threw: '+(e.message||e).toString().split('\n')[0]);}
    M={};
    s.ok('REVERT '+name+' -> caught by: '+(fails[0]||'(nothing)'),fails.length>0);
  }
  return s;
};
