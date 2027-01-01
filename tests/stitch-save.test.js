/* tests/stitch-save.test.js: the saves of Stitching (js/stitch-save.js) over the in-memory Firestore of tests/po-entry-fs.js: one more entry and nothing else on the PO, the same entry twice,
   somebody else in between, no internet, a lost answer, who may save. Never the live rules. */
'use strict';
const {suite}=require('./harness');
const {kit,live,pass,back,ev,J}=require('./stitch-kit');

module.exports=async function(){
  const s=suite('stitch-save');
  const log=(d,id)=>(d.f.store.get('pos/'+(id||'PO-120')).stitch||[]);
  const IN={what:'in',lot:'sew',sizes:{S:60,M:60}};

  s.section('one save');
  {
    const d=await kit([live('PO-120')]),was=J(d.f.store.get('pos/PO-120'));
    const r=await d.later('stcTell','PO-120',IN),l=log(d);
    s.ok('it is saved',r.ok&&!r.kept,J(r));
    s.eq('the entry: what, lot, sizes, the day in Pakistan, who',J([l.length,l[0].what,l[0].lot,l[0].sizes,l[0].day,l[0].by,l[0].byName,typeof l[0].at]),J([1,'in','sew',{S:60,M:60},'2026-12-14','waqas','Waqas','number']));
    s.eq('nothing else on the PO changed',J(Object.assign({},d.f.store.get('pos/PO-120'),{stitch:undefined})),was);
    s.eq('one document, one field, no history row',J([d.f.st.commitsFull.length,d.f.st.commitsFull[0].map(w=>w.op+' '+w.path+' '+Object.keys(w.data)),d.f.keys('pos/PO-120/').length]),J([1,['update pos/PO-120 stitch'],0]));
    s.eq('this page has it',d.a.run("allPOs[0].stitch.length"),1);
    s.eq('a stop, going on, stitched and a batch with damaged ones',J([await d.later('stcTell','PO-120',{what:'stop',lot:'sew',why:'power'}),await d.later('stcTell','PO-120',{what:'go',lot:'sew'}),await d.later('stcTell','PO-120',{what:'made',lot:'sew',sizes:{S:10},bad:{S:1}}),await d.later('stcTell','PO-120',{what:'out',lot:'sew',sizes:{S:10},bad:{S:1}})].map(x=>x.ok)),'[true,true,true,true]');
    const u=await d.later('stcTell','PO-120',{what:'undo',lot:'sew',undo:log(d)[4].id,why:'wrong PO'});
    s.eq('taken back: one more entry, nothing dropped',J([u.ok,log(d).length,log(d)[5].undo===log(d)[4].id]),'[true,6,true]');
    const no=await d.later('stcTell','PO-120',{what:'out',lot:'sew',sizes:{S:61},bad:{}});
    s.eq('a refusal saves nothing',J([no.ok,no.code,no.key,log(d).length]),J([false,'refused','stc.no_more_out',6]));
    const ask=await d.later('stcTell','PO-120',{what:'in',lot:'sew',sizes:{S:1}});
    s.eq('more than came is asked first, then saved with extra',J([ask.code,(await d.later('stcTell','PO-120',{what:'in',lot:'sew',sizes:{S:1},extra:true})).ok,log(d)[6].extra]),'["ask",true,true]');
  }

  s.section('work typed in late');
  {
    const d=await kit([live('PO-120')]),now=d.a.run('Date.now()'),r=await d.later('stcTell','PO-120',Object.assign({day:'2026-12-10'},IN)),e=log(d)[0];
    s.eq('the day it was for, and the real moment',J([r.ok,e.day,e.at===now]),'[true,"2026-12-10",true]');
    s.eq('no day typed: today',J([(await d.later('stcTell','PO-120',{what:'made',lot:'sew',sizes:{S:1},day:''})).ok,log(d)[1].day]),'[true,"2026-12-14"]');
    s.eq('a day before the receipt is refused, nothing is saved or kept',J([(await d.later('stcTell','PO-120',{what:'made',lot:'sew',sizes:{S:1},day:'2026-12-09'})).key,log(d).length,d.call('stcWaiting').length]),'["stc.day_before_made",2,0]');
  }

  s.section('the same entry twice, and somebody else in between');
  {
    const d=await kit([live('PO-120')]),e=ev('in','sew',{S:10},{id:'same'});
    s.eq('sent twice, saved once',J([(await d.later('stcSave','PO-120',e,null)).ok,(await d.later('stcSave','PO-120',e,null)).ok,log(d).length]),'[true,true,1]');
    d.f.put('pos/PO-120',Object.assign(live('PO-120'),{stitch:[e,ev('in','sew',{S:50},{id:'other',by:'mustafa',byName:'Mustafa'})]}));
    const r=await d.later('stcTell','PO-120',{what:'in',lot:'sew',sizes:{S:50}});
    s.eq('somebody wrote in between: nothing is saved, he is named, the page gets the new entry',J([r.code,r.key,r.p.who,log(d).length,d.a.run('allPOs[0].stitch.length')]),J(['stale','stc.stale','Mustafa',2,2]));
    const q=await kit([live('PO-120')]);q.f.st.beforeCommit=()=>q.f.put('pos/PO-120',Object.assign(live('PO-120'),{stitch:[ev('in','sew',{S:60,M:60},{id:'race'})]}));
    s.eq('at the very same moment too',J([(await q.later('stcTell','PO-120',IN)).code,log(q).map(x=>x.id)]),'["stale",["race"]]');
  }

  s.section('no internet: it waits on this device');
  {
    const d=await kit([live('PO-120')]);d.f.st.offline=true;
    const r=await d.later('stcTell','PO-120',IN),r1=await d.later('stcTell','PO-120',{what:'made',lot:'sew',sizes:{S:25},bad:{S:1}}),r2=await d.later('stcTell','PO-120',{what:'out',lot:'sew',sizes:{S:20},bad:{S:1}}),no=await d.later('stcTell','PO-120',{what:'out',lot:'sew',sizes:{S:6},bad:{}});
    s.eq('kept, never called saved; each one builds on the one before, and is judged with it',J([r.ok,r.kept,r1.kept,r2.kept,no.key,log(d).length,d.call('stcWaiting').length]),'[true,true,true,true,"stc.no_more_out",0,3]');
    s.eq('the page counts with them',J((x=>[x.rec,x.fin,x.sent])(d.st(d.call('stcView',d.a.run('allPOs[0]'))))),'[120,25,21]');
    s.eq('they are kept for this login only',J(Object.keys(d.store).filter(k=>/stc/.test(k))),'["groovy-stc-wait:waqas"]');
    await d.later('stcSend');d.f.st.offline=false;await d.later('stcSend');       // the first call is the try that is still running without internet
    s.eq('back on: all are sent in order and the list is empty',J([log(d).map(e=>e.what),d.call('stcWaiting').length]),'[["in","made","out"],0]');
  }
  {
    const d=await kit([live('PO-120')]),run=d.f.api.runTransaction;let lose=true;
    d.a.ctx.runTransaction=async(db,fn)=>{await run(db,fn);if(lose){lose=false;throw new Error('network error');}};
    const r=await d.later('stcTell','PO-120',IN);
    s.eq('saved, but the answer was lost: it says it waits',J([r.kept,log(d).length]),'[true,1]');
    await d.later('stcSend');
    s.eq('sent again: still one entry, nothing waits',J([log(d).length,d.call('stcWaiting').length]),'[1,0]');
  }
  {
    const d=await kit([live('PO-120')]);d.f.st.offline=true;await d.later('stcTell','PO-120',IN);
    d.f.put('pos/PO-120',Object.assign(live('PO-120'),{stitch:[ev('in','sew',{S:60,M:60},{id:'other',byName:'Mustafa'})]}));d.f.st.offline=false;await d.later('stcSend');
    const w=d.call('stcWaiting');
    s.eq('somebody else wrote it meanwhile: it is not saved, and stays with its reason',J([log(d).length,w.length,w[0].bad.key]),'[1,1,"stc.stale"]');
    s.eq('a refused one is not counted',d.st(d.call('stcView',d.a.run('allPOs[0]'))).rec,120);
    await d.later('stcAgain',w[0].entry.id);
    s.eq('said again: now it is more than came, so it asks',J([log(d).length,d.call('stcWaiting')[0].bad.code==='ask',d.call('stcWaiting')[0].bad.key]),'[1,true,"stc.ask_more"]');
    await d.later('stcAgain',w[0].entry.id);
    s.eq('and with that yes it is saved',J([log(d).length,log(d)[1].extra,d.call('stcWaiting').length]),'[2,true,0]');
  }
  {
    const d=await kit([live('PO-120')]);d.f.st.offline=true;d.a.ctx.localStorage.setItem=()=>{throw new Error('full');};
    const r=await d.later('stcTell','PO-120',IN);
    s.eq('no internet and the device keeps nothing: it says so',J([r.ok,r.key]),'[false,"stc.no_keep"]');
  }
  {
    const d=await kit([live('PO-120')]);d.call('stcType','PO-120','sew','in',{S:'12'});
    s.eq('typed numbers stay on the device, until they are saved',J([d.call('stcTyped','PO-120','sew'),(d.call('stcType','PO-120','sew','in',null),d.call('stcTyped','PO-120','sew'))]),'[{"in":{"S":"12"}},{}]');
  }

  s.section('the answer never comes, and the page is opened again');
  {
    const store={},P=live('PO-120',{stitch:[ev('in','sew',{S:60,M:60},{id:'i1'}),ev('made','sew',{S:20},{id:'m1'})]}),OUT={what:'out',lot:'sew',sizes:{S:20},bad:{}};
    const d=await kit([P],{store});d.call('stcType','PO-120','sew','out',{S:'20'});d.a.ctx.__real=d.f.api.runTransaction;d.a.run('runTransaction=async(...x)=>{await __real(...x);return new Promise(()=>{});}');
    d.later('stcTell','PO-120',OUT);await new Promise(r=>setTimeout(r,30));
    s.eq('it is on the server, and still on this device',J([log(d).length,d.call('stcWaiting').map(x=>x.entry.sizes)]),'[3,[{"S":20}]]');
    const e=await kit([d.f.store.get('pos/PO-120')],{store});
    s.eq('opened again: the boxes do not offer it a second time',J(e.call('stcTyped','PO-120','sew')),'{}');
    await e.later('stcSend');s.eq('counted once, nothing waits',J([log(e).length,e.st(e.f.store.get('pos/PO-120')).sent,e.call('stcWaiting').length]),'[3,20,0]');
    const n=await kit([live('PO-120')],{store:{}});n.call('stcType','PO-120','sew','in',{S:'9'});n.f.st.rejectPaths=['pos/PO-120'];await n.later('stcTell','PO-120',{what:'in',lot:'sew',sizes:{S:9}});
    s.eq('a refusal brings the typed numbers back',J([n.call('stcTyped','PO-120','sew'),n.call('stcWaiting').length]),'[{"in":{"S":"9"}},0]');
  }

  s.section('gate passes that are not read, or old');
  {
    const PR={jobs:[{kind:'printing',vendor:'Asghar Printing'}]},G=pass('G1','PO-120','Printing',back());
    for(const how of['_posLoadAt=null;_posLoadFailed=null',"_posLoadFailed=['gatepasses']"]){
      const d=await kit([live('PO-120',PR),live('PO-121')]);d.a.run(how);
      const r=await d.later('stcTell','PO-120',IN),o=await d.later('stcTell','PO-121',IN);
      s.eq(how+': it waits, is not judged, and it says why; a PO that never went out is saved',J([r.kept,r.why,log(d).length,d.call('stcWaiting').map(x=>[x.id,!!x.bad]),o.ok&&!o.kept,log(d,'PO-121').length]),'[true,"stc.kept_passes",0,[["PO-120",false]],true,1]');
      d.a.ctx.__g=[G];d.a.run('allPasses=__g;_posLoadAt=Date.now();_posLoadFailed=[]');await d.later('stcSend');
      s.eq('read: it is saved, nothing was asked',J([log(d).length,d.call('stcWaiting').length]),'[1,0]');
    }
    const d=await kit([live('PO-120',PR)],{passes:[pass('G1','PO-120','Printing')]});d.f.put('gatepasses/G1',G);
    const r=await d.later('stcTell','PO-120',IN);s.eq('it came back after this page was loaded: read again, not asked',J([r.ok,r.code||'',log(d).length]),'[true,"",1]');
    const h=await kit([live('PO-120',{jobs:PR.jobs,jobsBefore:{printing:{was:'out',pass:'H1',at:1}}})],{passes:[pass('H1','','Printing')]});h.f.put('gatepasses/H1',pass('H1','','Printing',back()));
    s.eq('a pass typed by hand too',(await h.later('stcTell','PO-120',IN)).ok,true);
  }

  s.section('a server error is no lost connection');
  {
    const store={},d=await kit([live('PO-120'),live('PO-121')],{store}),real=d.f.api.runTransaction;
    d.f.st.offline=true;await d.later('stcTell','PO-120',IN);await d.later('stcTell','PO-120',{what:'made',lot:'sew',sizes:{S:10},bad:{}});await d.later('stcTell','PO-121',IN);d.f.st.offline=false;
    let first=true;d.a.ctx.runTransaction=async(db,fn)=>{if(first){first=false;throw Object.assign(new Error('Request contains an invalid argument'),{code:'invalid-argument'});}return real(db,fn);};
    await d.later('stcSend');const w=d.call('stcWaiting');
    s.eq('its reason stays with it, the other PO goes, the next entry of the same PO waits behind it',J([log(d,'PO-121').length,log(d).length,w.map(x=>[x.id,x.entry.what,x.bad?/invalid argument/.test(x.bad.error):null])]),'[1,0,[["PO-120","in",true],["PO-120","made",null]]]');
    s.eq('neither is counted, and nothing new is written on that PO before somebody decides',J([d.st(d.call('stcView',d.a.run('allPOs[0]'))).rec,(await d.later('stcTell','PO-120',{what:'stop',lot:'sew',why:'x'})).key]),'[0,"stc.first"]');
    await d.later('stcAgain',w[0].entry.id);s.eq('again: both go, in order',J([log(d).map(e=>e.what),d.call('stcWaiting').length]),'[["in","made"],0]');
    first=true;const r=await d.later('stcTell','PO-121',{what:'made',lot:'sew',sizes:{S:5},bad:{}});
    s.eq('straight away: the reason, and it stays with the same id, so again is safe',J([r.ok,r.code,/invalid argument/.test(r.error),d.call('stcWaiting').length]),'[false,"failed",true,1]');
    await d.later('stcForget',d.call('stcWaiting')[0].entry.id);s.eq('or forgotten',J([d.call('stcWaiting').length,log(d,'PO-121').length]),'[0,1]');
  }

  s.section('who');
  {
    for(const[who,ok]of[['waqas',true],['mustafa',true],['kashif',false],['faizan',false],['arfat',false]]){
      const d=await kit([live('PO-120')],{who}),r=await d.later('stcTell','PO-120',IN),direct=await d.later('stcSave','PO-120',ev('in','sew',{S:1}),r.ok?log(d)[0].id:null);
      s.eq(who+(ok?' can save':' cannot save'),J([r.ok,r.code||'',direct.code||'',log(d).length>0]),J([ok,ok?'':'forbidden',ok?'ask':'forbidden',ok]));
    }
    const q=await kit([live('PO-120')],{who:'faizan'});q.a.run('qaCanLook=()=>true');
    s.eq('the test login looks and cannot save',J([q.call('phSeesStitch'),q.call('phCanStitch'),(await q.later('stcTell','PO-120',IN)).code]),'[true,false,"forbidden"]');
    s.eq('who sees the tab',J(['waqas','afnan','ammar','mustafa','faizan','haris','uzaib','arfat','asghar'].filter(u=>q.call('phCanStitch',u)||q.call('phCanQc',u))),J(['waqas','afnan','ammar','mustafa','faizan','haris']));
    const p=await kit([live('PO-120')]);p.f.st.rejectPaths=['pos/PO-120'];
    const r=await p.later('stcTell','PO-120',IN);
    s.eq('the server says no: a refusal, not kept',J([r.ok,r.code,p.call('stcWaiting').length]),'[false,"permission",0]');
  }
  return s;
};
