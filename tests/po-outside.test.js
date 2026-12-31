/* js/po-outside.js: the outside work of a PO of the older New PO form, said by hand; and how the gate passes, QC, the Registry and the final PO treat a job that went out before the app
   made its pass (po.jobsBefore, vgpBefore in js/vendor-pass.js). The writer runs on the file's own Firestore stub with real transactions. */
'use strict';
const harness=require('./harness'),K=require('./po-entry-ui-kit'),J=JSON.stringify;
const OLD=o=>K.po2(Object.assign({jobCopies:{embroidery:false,printing:false,washing:false},embellishment:{required:true,recipeId:null,articleCode:'GHD012',recipeStatus:'missing'},notes:'Keep me'},o));
const CUT={poStatus:'in_production',currentStage:'qc',cutAt:'2026-12-10T09:00:00.000Z',cutDate:'2026-12-10',liveAt:Date.UTC(2026,11,10,9),cutQty:{S:50,M:50},cutEntry:{rev:1,sizes:{S:50,M:50},split:{S:[25,25],M:[30,20]},committedAt:1}};
const PR={jobs:[{kind:'printing',vendor:'Asghar Printing'}],dye:false,before:{}},NONE={jobs:[],dye:false,before:{}},DYE={jobs:[],dye:true,before:{}};
async function boot(po,o){
  const d=await K.boot(Object.assign({who:'mustafa',po:OLD(po),extra:['js/po-outside.js','js/por-core.js']},o));
  d.run=(c,...x)=>{d.a.ctx.__x=x;return d.a.run(c);};d.j=async(c,...x)=>JSON.parse(await d.run(`(async()=>JSON.stringify(await(${c})))()`,...x));
  d.save=(w,q)=>d.j("pwoSave('PO-120',__x[0],__x[1])",w,q);d.doc=()=>JSON.parse(J(d.f.store.get('pos/PO-120')));d.hist=()=>d.f.keys('pos/PO-120/history').map(k=>d.f.store.get(k));return d;
}
const pass=(id,o)=>Object.assign({id,ts:Date.UTC(2026,11,11),gpType:'garments',gpReason:'process',purpose:'Printing',dest:'Asghar Printing',date:'2026-12-11',totalUnits:100,expectReturn:true,items:[]},o);
module.exports=async function(){
  const s=harness.suite('po-outside');let d,r;
  s.section('what is written');
  d=await boot();const was=d.doc();r=await d.save(PR);const now=d.doc();
  s.ok('saved',r.ok&&!r.same,J(r));
  s.eq('exactly the four fields of New PO',J(Object.keys(now).filter(k=>J(now[k])!==J(was[k])).sort()),J(['jobCopies','jobs','work']));
  s.eq('the job with its vendor, the ticks, the copies',J([now.jobs,now.work,now.jobCopies,now.embellishment]),J([PR.jobs,{printing:true,embroidery:false,sublimation:false,dye:false},{embroidery:false,printing:true,washing:false},was.embellishment]));
  s.ok('no version, no layers, no priority, no print note',['sheetVersion','layers','priority','printLog','colour','jobsBefore'].every(k=>!(k in now)));
  const h=d.hist()[0];s.eq('the history keeps the fields as they were, and what was not there',J([h.type,h.from,h.to,h.by,h.data.was]),J(['po_outside_work','not written','Printing at Asghar Printing','mustafa',{jobs:null,work:null,jobCopies:was.jobCopies,embellishment:was.embellishment,jobsBefore:null}]));
  s.eq('the page has it too',d.run("J=JSON.stringify(allPOs[0].jobs)"),J(PR.jobs));
  r=await d.save(PR);s.ok('the same again writes nothing',r.ok&&r.same&&d.hist().length===1);
  d=await boot();await d.save(NONE);s.eq('none is stored as New PO stores it',J([d.doc().jobs,d.doc().work,d.doc().embellishment.required,d.doc().embellishment.recipeStatus]),J([[],{printing:false,embroidery:false,sublimation:false,dye:false},false,'missing']));
  d.run("var PROCESS_TYPES={}");s.ok('and the sheet says None',J(JSON.parse(d.run('JSON.stringify(_ponOldLines(allPOs[0]))'))).includes('["Extra work","None"]'));
  s.eq('the Registry knows it as said, not as worked out',J([JSON.parse(d.run('JSON.stringify(porDue(allPOs[0],{}))')).how,JSON.parse(d.run('JSON.stringify(porDue(allPOs[0],{}))')).jobs]),J(['tick',[]]));
  d=await boot();await d.save(DYE);s.eq('garment dye: the tick, no vendor job, and Febknit after QC',J([d.doc().jobs,d.doc().work.dye,d.doc().jobCopies.washing,JSON.parse(d.run('JSON.stringify(vgpJobs(allPOs[0]))'))]),J([[],true,true,[{kind:'dye',label:'Garment dye',vendor:'Febknit',at:'qc'}]]));
  d=await boot({embellishment:undefined});await d.save(PR);s.eq('a PO without that part gets only the flag',J(d.doc().embellishment),J({required:true}));
  s.section('what is refused');
  const no=async(po,w,o,who)=>{const x=await boot(po,who?{who}:{});if(o&&o.pass)[].concat(o.pass).forEach(p=>x.f.put('gatepasses/'+p.id,p));if(o&&o.pre)o.pre(x);const a=J(x.f.dump()),r=await x.save(w,o&&o.q);return[r.ok,J(x.f.dump())===a,r.error||'',r.code];};
  const bad=(n,x,rx)=>s.ok(n,x[0]===false&&x[1]&&rx.test(x[2]),J(x));
  bad('a PO of the form of today',await no({sheetVersion:1},PR),/Edit PO/);
  bad('cancelled',await no({poStatus:'cancelled'},PR),/cancelled/);
  bad('closed',await no(Object.assign({},CUT,{currentStage:'completed'}),PR),/closed/);
  bad('an old-style PO',await no({flow:undefined},PR),/new form/);
  bad('Kashif',await no({},PR,null,'kashif'),/Only Afnan, Ammar and Mustafa/);
  bad('no vendor',await no({},{jobs:[{kind:'printing',vendor:' '}],dye:false,before:{}}),/vendor/);
  bad('changed since it was shown',await no({},PR,{q:{seen:'old'}}),/changed by somebody else/);
  bad('offline',await no({},PR,{pre:x=>{x.a.ctx.navigator.onLine=false;}}),/No connection/);
  bad('sent before, on a PO that is not cut',await no({},Object.assign({},PR,{before:{printing:{was:'out'}}})),/not cut yet/);
  bad('a pass number that does not exist',await no(CUT,Object.assign({},PR,{before:{printing:{was:'out',pass:'GP-9'}}})),/GP-9 was not found/);
  bad('a pass of another PO',await no(CUT,Object.assign({},PR,{before:{printing:{was:'out',pass:'GP-9'}}}),{pass:pass('GP-9',{poId:'PO-7'})}),/belongs to PO-7/);
  const JOB={jobs:PR.jobs,work:{printing:true}},GP={pass:pass('GP-9',{poId:'PO-120'})};
  bad('a job whose gate pass exists cannot be taken off',await no(Object.assign({},CUT,JOB),NONE,GP),/GP-9 is made/);
  bad('nor get another vendor',await no(Object.assign({},CUT,JOB),{jobs:[{kind:'printing',vendor:'Else'}],dye:false,before:{}},GP),/GP-9 is made/);
  bad('nor a job before it',await no(Object.assign({},CUT,JOB),{jobs:[{kind:'embroidery',vendor:'Nisa Embroidery'},PR.jobs[0]],dye:false,before:{}},GP),/GP-9 is made/);
  d=await boot(Object.assign({},CUT,JOB));d.f.put('gatepasses/GP-9',GP.pass);r=await d.save({jobs:[PR.jobs[0],{kind:'embroidery',vendor:'Nisa Embroidery'}],dye:false,before:{}});s.ok('a job after it can be added',r.ok,J(r));
  d=await boot({},{who:'mustafa'});d.a.ctx.qaCanLook=()=>true;r=await d.save(PR);s.ok('the test login only looks',!r.ok&&!d.f.st.commits.length);
  s.section('the answer got lost, and two people at once');
  d=await boot();d.f.st.failCommit='network';r=await d.save(PR);s.ok('a save that did not arrive says so, and pressed again it is saved once',r.code==='lost'&&(await d.save(PR)).ok&&d.hist().length===1);
  d=await boot();const seen=d.run('pwoSeen(allPOs[0])'),two=await Promise.all([d.save(PR,{seen}),d.save(NONE,{seen})]);
  s.ok('two different answers at once: one is saved, the other is told',two.filter(x=>x.ok).length===1&&two.some(x=>x.code==='changed')&&d.hist().length===1,J(two));
  s.section('a job that went out before the app made its pass');
  const V=(po,w,passes)=>{d.a.ctx.__p=Object.assign(OLD(CUT),d.run('JSON.stringify(1)')&&JSON.parse(d.run('JSON.stringify(pwoFields(__x[0],__x[1],1000,"mustafa"))',OLD(CUT),w)),po);d.a.ctx.__l=passes||[];return JSON.parse(d.run("JSON.stringify({next:vgpNext(__p,__l),due:vgpDueNow(__p,__l),undone:vgpUndone(__p,__l).map(j=>j.kind),close:vgpQcWhy(__p,__l,null),recv:vgpQcWhy(__p,__l,5,0),papers:povPapers(__p,__l,['printing','embroidery','dye']).slice(1).map(x=>Object.keys(x))})"));};
  const B=(w,was,p)=>Object.assign({},w,{before:{[w.dye?'dye':w.jobs[0].kind]:{was,pass:p||''}}});
  d=await boot(CUT);let v=V({},PR);s.ok('not sent yet: the pass is offered',v.next.kind==='printing'&&v.due.max===100&&/due/.test(J(v.papers)));
  v=V({},B(PR,'out'));s.ok('sent, not back: no pass is offered, pieces can be received, the close waits',!v.next&&!v.due&&!v.undone.length&&/Printing at Asghar Printing: sent before, not back yet.*says that it is back/.test(v.close)&&v.recv===''&&J(v.papers)===J([['job','before']]),J(v));
  v=V({},B(PR,'back'));s.ok('sent and back: no pass, nothing in the way of QC',!v.next&&!v.due&&!v.undone.length&&v.close==='',J(v));
  v=V({},B(PR,'out','GP-9'),[pass('GP-9',{returnedQty:100,expectReturn:false,returnStatus:'Complete',closedAt:5})]);s.ok('its own old pass came back: nobody says it twice',v.close===''&&!v.due,J(v));
  v=V({},B(PR,'out','GP-9'),[pass('GP-9')]);s.ok('its old pass is still out',/not back yet, GP-9/.test(v.close)&&!v.due,J(v));
  const REC={packingReceipts:[{size:'S',qty:50},{size:'M',qty:50}]};
  v=V(REC,DYE);s.ok('garment dye not sent: offered with what QC received',v.due&&v.due.max===100);
  v=V(REC,B(DYE,'out'));s.ok('garment dye sent before: never a second one',!v.due&&!v.undone.length&&/Garment dye at Febknit/.test(v.close),J(v));
  v=V(REC,B(DYE,'back'));s.ok('garment dye back',!v.due&&v.close==='');
  const PE={jobs:[PR.jobs[0],{kind:'embroidery',vendor:'Nisa Embroidery'}],dye:false};
  v=V({},Object.assign({before:{printing:{was:'back'}}},PE));s.ok('the job after one that came back takes the cut pieces',v.due.job.kind==='embroidery'&&v.due.max===100&&v.due.first,J(v));
  v=V({},Object.assign({before:{printing:{was:'out'}}},PE));s.ok('and waits while it is out',!v.due&&v.next.kind==='embroidery');
  d=await boot(Object.assign({},CUT));r=await d.save(B(PR,'out','GP-9'));s.ok('refused without the pass',!r.ok);d.f.put('gatepasses/GP-9',pass('GP-9',{notes:'PO-120'}));const gp=J(d.f.store.get('gatepasses/GP-9'));r=await d.save(B(PR,'out','GP-9'));
  s.ok('noted on the PO: who, when, which pass. The old pass is not touched and no new one is made',r.ok&&J(d.doc().jobsBefore)===J({printing:{was:'out',pass:'GP-9',at:K.NOW,by:'mustafa'}})&&J(d.f.store.get('gatepasses/GP-9'))===gp&&d.f.keys('gatepasses/').length===1,J(d.doc().jobsBefore));
  r=await d.j("vgpMake('PO-120',{kind:'printing',vendor:'Asghar Printing'},{},[])");s.ok('and one that is asked for all the same is refused on the server',!r.ok&&d.f.keys('gatepasses/').length===1,J(r));
  const all=await d.j("runTransaction(db,async tx=>{__all=await vgpTxPasses(tx,'PO-120',{jobsBefore:{printing:{pass:'GP-9'}}});}).then(()=>__all.map(p=>p.id))");s.eq('QC reads that pass in its own transaction',J(all),J(['GP-9']));
  r=await d.save(B(PR,'back','GP-9'));s.ok('later: it is back',r.ok&&d.doc().jobsBefore.printing.was==='back'&&d.hist().length===2);
  s.section('the place in the Registry, and the final PO');
  const place=(w,o,passes)=>{d.a.ctx.__p=Object.assign(OLD(CUT),JSON.parse(d.run('JSON.stringify(pwoFields(__x[0],__x[1],__x[2],"mustafa"))',OLD(CUT),w,Date.UTC(2026,11,13))),{fbKey:'PO-120'},o);d.a.ctx.allPasses.splice(0,99,...passes||[]);const f=JSON.parse(d.run("JSON.stringify((function(){const f=porFull(__p,porIndex({passes:[],bundles:[],marks:[],jobs:[],recon:[]}),{now:Date.UTC(2026,11,14)});return{mile:f.mile,next:f.next};})())"));return[f.mile.id,f.mile.label,f.next&&f.next.id];};
  s.eq('not sent: cut, next printing',J(place(PR)),J(['cut','After the cut','printing']));
  s.eq('sent: at printing',J(place(B(PR,'out'))[0]),J('printing'));
  s.eq('back: after the cut, next stitching',J([place(B(PR,'back'))[0],place(B(PR,'back'))[2]]),J(['cut','stitching']));
  const Q={packingReceipts:[{receiptId:'r1',size:'S',qty:50,ts:'2026-12-12T09:00:00.000Z'}]};
  s.eq('QC counted after the print: at QC',place(B(PR,'out'),Q)[0],'qc');
  s.eq('garment dye out, after QC counted: at the dye',place(B(DYE,'out'),Q)[0],'dye');
  s.eq('garment dye back: at QC, next nothing more outside',J([place(B(DYE,'back'),Q)[0],place(B(DYE,'back'),Q)[2]]),J(['qc',null]));
  const fin=(w,l)=>{d.a.ctx.__p=Object.assign(OLD(CUT),JSON.parse(d.run('JSON.stringify(pwoFields(__x[0],__x[1],1000,"mustafa"))',OLD(CUT),w)));d.a.ctx.__l=l||[];return d.run("JSON.stringify(poPrintFinal(__p,[],__l,true,{now:1,by:'x'}).jobs)");};
  s.eq('final PO: sent before, with and without a number',J([fin(B(PR,'out','GP-9')),fin(B(PR,'back')),fin(NONE)]),J([J([['Printing','Asghar Printing','GP-9','Before the app','Not back yet']]),J([['Printing','Asghar Printing','No number','Before the app','Back']]),'[]']));
  s.section('the POs that were updated on 30 Dec 2026, in the shape they have now');
  // typed here, not made by pwoFields: the records on the server must go on working whatever the writer does later
  const W0={printing:false,embroidery:false,sublimation:false,dye:false},C0={embroidery:false,printing:false,washing:false},SET={
    none:{jobs:[],work:W0,jobCopies:C0,embellishment:{required:false,recipeId:null,recipeStatus:'missing'}},
    print:{jobs:[{kind:'printing',vendor:'Asghar Printing'}],work:Object.assign({},W0,{printing:true}),jobCopies:Object.assign({},C0,{printing:true})},
    emb:{jobs:[{kind:'embroidery',vendor:'Nisa Embroidery'}],work:Object.assign({},W0,{embroidery:true}),jobCopies:Object.assign({},C0,{embroidery:true})},
    dye:{jobs:[],work:Object.assign({},W0,{dye:true}),jobCopies:Object.assign({},C0,{washing:true}),embellishment:{required:false}}},left=(k,w,p)=>({jobsBefore:{[k]:{was:w,pass:p||'',at:Date.UTC(2026,11,30,11),by:'afnan'}}});
  const up=async(o,who)=>{const x=await boot(Object.assign({},o),{who:who||'mustafa',extra:['js/po-outside.js','js/por-core.js','js/ph-mod-cutting.js']});x.run("var PROCESS_TYPES={};_plibImg=u=>u||'';_posLoadAt=Date.now();_posLoadFailed=[];");return x;};
  const draw=async x=>{x.run("phkRender(document.getElementById('main-content'))");await new Promise(r=>setTimeout(r,10));return x.host().textContent;};
  let x=await up(SET.none),t=await draw(x);s.ok('none: a row in Cutting without a job, and no panel above it',/PO-120/.test(t)&&!/Printing|Embroidery|older POs/i.test(t),t.slice(0,300));
  const lines=y=>y.run('JSON.stringify(_ponOldLines(allPOs[0]))');s.ok('its sheet says None',lines(x).includes('["Extra work","None"]'));
  for(const[k,v]of[['print','Printing · Asghar Printing'],['emb','Embroidery · Nisa Embroidery']]){
    x=await up(SET[k],'kashif');t=await draw(x);s.ok(k+', not cut: the job is on its row in Cutting and on its sheet',t.includes(v.replace(' · ',''))||t.includes(v),t.slice(0,300));s.ok('and the sheet names the vendor',lines(x).includes(v.split(' · ')[1]),lines(x));
    x.a.ctx.__in=K.GOOD;let q=await x.j("poeSaveEntry('PO-120',{input:__in,expectedRev:0})");q=await x.j("poeMakeLive('PO-120',{expectedRev:1})");const l=x.f.keys('gatepasses/').map(y=>x.f.store.get(y)).filter(p=>p.gpType==='garments');
    s.ok('Kashif confirms the cut: one pass to that vendor with the cut pieces',q.ok&&l.length===1&&l[0].dest===v.split(' · ')[1]&&l[0].poId==='PO-120'&&l[0].totalUnits===100,J(q.error||l));
    x.a.ctx.__p=x.doc();x.a.ctx.__l=l;s.ok('and no second one is offered',x.run('vgpDueNow(__p,__l)===null&&vgpUndone(__p,__l).length===0'));
  }
  x=await up(SET.none,'kashif');x.a.ctx.__in=K.GOOD;await x.j("poeSaveEntry('PO-120',{input:__in,expectedRev:0})");r=await x.j("poeMakeLive('PO-120',{expectedRev:1})");s.ok('none: the cut is confirmed and no vendor pass is made',r.ok&&!r.vendorPass&&x.f.keys('gatepasses/').length===1);
  const look=async(o,passes)=>{const y=await up(Object.assign({},CUT,o));y.a.ctx.__p=Object.assign(y.doc(),{fbKey:'PO-120'});y.a.ctx.__l=passes||[];return JSON.parse(y.run("JSON.stringify((function(){const f=porFull(__p,porIndex({passes:[],bundles:[],marks:[],jobs:[],recon:[]}),{now:Date.UTC(2026,11,31)});return[!!vgpDueNow(__p,__l),vgpQcWhy(__p,__l,null)==='',vgpQcWhy(__p,__l,5,0)==='',f.mile.id,f.next&&f.next.id];})())"));};
  s.eq('cut, none: no pass, QC can receive and close',J(await look(SET.none)),J([false,true,true,'cut','stitching']));
  s.eq('cut, not sent yet: the pass is offered',J(await look(SET.print)),J([true,true,true,'cut','printing']));
  s.eq('cut, sent and back: no pass, QC goes on, stitching is next',J(await look(Object.assign({},SET.print,left('printing','back')))),J([false,true,true,'cut','stitching']));
  s.eq('cut, sent and not back: no pass, QC receives and does not close, at printing',J(await look(Object.assign({},SET.print,left('printing','out','GP-9')))),J([false,false,true,'printing','stitching']));
  s.eq('garment dye, sent and back',J((await look(Object.assign({packingReceipts:[{receiptId:'r1',size:'S',qty:50,ts:'2026-12-12T09:00:00.000Z'}]},SET.dye,left('dye','back')))).slice(0,4)),J([false,true,true,'qc']));
  r=await (x=await up(Object.assign({},CUT,SET.print,left('printing','out')))).save(B(PR,'back'));s.ok('a sent one is said to be back by hand',r.ok&&x.doc().jobsBefore.printing.was==='back');
  s.section('a PO the list left as it was');
  x=await up({code:'OTHER 1'});r=await x.save(PR);s.ok('another product code: its outside work can be said by hand',r.ok&&x.doc().jobs.length===1);
  x=await up(Object.assign({},CUT,{code:'OTHER 1'}));r=await x.save(NONE);s.ok('also none, on a cut one',r.ok&&x.doc().jobs.length===0);
  return s;
};
