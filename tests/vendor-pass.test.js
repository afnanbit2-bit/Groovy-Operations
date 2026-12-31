/* tests/vendor-pass.test.js: the gate pass for a PO's outside vendor (js/vendor-pass.js), end to end over the in-memory Firestore of
   tests/po-entry-ui-kit.js: the pure rules, the first pass made in the same transaction as make-live, the exact piece count, the next
   vendor's pass, the PO scan box of Today's Cutting (js/scan-box.js, js/ph-mod-cutting.js) and the vendor page of Store Accounts.
   Proves logic only, never the live rules (tests/rules-emulator-gatepass.js does those). */
'use strict';
const fs=require('fs'),path=require('path');
const {suite,ROOT,loadApp}=require('./harness');
const {boot,po2,GOOD}=require('./po-entry-ui-kit');
const V=require('../js/vendor-pass.js'),B=require('../js/scan-box.js');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify,clone=x=>JSON.parse(J(x));
const JOBS=[{kind:'embroidery',vendor:'Nisa Embroidery'},{kind:'sublimation',vendor:'Aqib Sublimation'}];
const gp=(id,po,purpose,x)=>Object.assign({id,poId:po,gpType:'garments',gpReason:'process',purpose,dest:'X',expectReturn:true,totalUnits:100,items:[{size:'S',bundles:[25,25],bundleCount:2,units:50},{size:'M',bundles:[30,20],bundleCount:2,units:50}]},x||{});
const lead=l=>l.map(j=>j.kind+'='+j.vendor).join('; ');

module.exports=async function(){
  const s=suite('vendor-pass');

  s.section('the jobs of a PO');
  {
    s.eq('po.jobs is used as written, in its own order',lead(V.vgpJobs({flow:2,jobs:JOBS,work:{printing:true}})),'embroidery=Nisa Embroidery; sublimation=Aqib Sublimation');
    s.eq('no po.jobs: from po.work, in the order printing, embroidery, sublimation, with the usual vendors',lead(V.vgpJobs({flow:2,work:{sublimation:true,embroidery:true,printing:true}})),'printing=Asghar Printing; embroidery=Nisa Embroidery; sublimation=Aqib Sublimation');
    s.eq('an empty po.jobs also falls back to po.work',lead(V.vgpJobs({flow:2,jobs:[],work:{printing:true}})),'printing=Asghar Printing');
    const at=p=>V.vgpJobs(Object.assign({flow:2},p)).map(j=>j.kind+':'+j.at).join(' '),f1=p=>(V.vgpFirst(Object.assign({flow:2},p))||{}).kind||'';
    s.eq('garment dye: after QC, with the jobs that have no mark behind it',at({work:{dye:true},jobs:JOBS}),'dye:qc embroidery:dye sublimation:dye');
    s.eq("a job marked after:'cut' stays before stitching",at({work:{dye:true},jobs:[JOBS[0],Object.assign({after:'cut'},JOBS[1])]}),'sublimation:cut dye:qc embroidery:dye');
    s.eq('without garment dye every job starts from the cut, whatever its mark',at({work:{},jobs:[Object.assign({after:'dye'},JOBS[0])]}),'embroidery:cut');
    s.eq('the pass at going live: only a job that starts from the cut',J([f1({jobs:JOBS}),f1({work:{dye:true},jobs:JOBS}),f1({work:{dye:true},jobs:[Object.assign({after:'cut'},JOBS[1])]}),f1({work:{dye:true}})]),J(['embroidery','','sublimation','']));
    s.eq('Febknit, unless the PO names another',J([V.vgpJobs({flow:2,work:{dye:true}})[0].vendor,V.vgpJobs({flow:2,work:{dye:{vendor:'Dyer B'}}})[0].vendor]),'["Febknit","Dyer B"]');
    s.eq('an old-style PO has none',J([V.vgpJobs({jobs:JOBS,work:{printing:true}}),V.vgpJobs(null)]),'[[],[]]');
    s.eq('an unknown, empty or missing vendor becomes the usual one',lead(V.vgpJobs({flow:2,jobs:[{kind:'printing',vendor:'unknown'},{kind:'embroidery',vendor:'  '},{kind:'sublimation'}]})),'printing=Asghar Printing; embroidery=Nisa Embroidery; sublimation=Aqib Sublimation');
    s.eq('a job listed twice counts once',V.vgpJobs({flow:2,jobs:[JOBS[0],JOBS[0]]}).length,1);
    const lib=/_PLIB_WORK=[\s\S]*?\];/.exec(read('js/product-library.js'))[0];
    s.ok('the usual printing and embroidery vendors are the ones the Product Library uses',lib.includes('Asghar Printing')&&lib.includes('Nisa Embroidery'));
    const po={id:'PO-120',flow:2,jobs:JOBS};
    s.eq('next: the first job without a pass',V.vgpNext(po,[]).kind,'embroidery');
    s.eq('next: a removed or cancelled pass does not count',V.vgpNext(po,[gp('GP-1','PO-120','Embroidery',{voided:true}),gp('GP-2','PO-120','Embroidery',{cancelled:true})]).kind,'embroidery');
    s.eq('next: a pass of another PO and the fabric pass do not count',V.vgpNext(po,[gp('GP-1','PO-121','Embroidery'),{id:'GP-2',poId:'PO-120',gpType:'fabric'}]).kind,'embroidery');
    s.eq('next: the second after the first, then none',J([V.vgpNext(po,[gp('GP-1','PO-120','Embroidery')]).kind,V.vgpNext(po,[gp('GP-1','PO-120','Embroidery'),gp('GP-2','PO-120','Sublimation')])]),'["sublimation",null]');
    s.eq('a hand-written "Sublimation print" pass is sublimation',V.vgpKindOf(gp('x','PO-1','Sublimation print')),'sublimation');
  }

  s.section('going live: the fabric pass and the vendor pass in one commit');
  const ready=o=>boot(Object.assign({entry:GOOD,po:po2({jobs:JOBS})},o||{}));
  const live=(d,rev)=>d.a.run("poeMakeLive('PO-120',{expectedRev:"+(rev||1)+"})");
  {
    const d=await ready();const n=d.f.st.commits.length;
    d.a.run("globalThis.__mem=[];gplAfterIssue=function(p){__mem.push(p.id+':'+p.gpType);return true;}");
    const r=await live(d),c=d.f.st.commits.slice(n),p=d.f.store.get('gatepasses/GP-302');
    s.ok('live, and it says which vendor pass was made',r.ok&&r.gpId==='GP-301'&&r.vendorPass.id==='GP-302',J(r));
    s.ok('ONE commit holds both passes, the PO and one counter write',c.filter(x=>x.some(y=>y.startsWith('set:gatepasses/'))).length===1&&c[0].filter(y=>/gatepasses\/GP-30[12]$/.test(y)).length===2&&c[0].includes('update:pos/PO-120')&&d.f.st.commitsFull[n].filter(w=>w.path==='counters/main'&&'gatepasses'in w.data).length===1,J(c));
    s.eq('the counter moved by two',d.f.store.get('counters/main').gatepasses,302);
    s.eq('the pass: every field',J(p),J({id:'GP-302',ts:p.ts,name:'Kashif',issuer:'Kashif',article:'Black Hoodie',articleName:'Black Hoodie',articleCode:'GHD012',spec:'PO-120 · GHD012 · Embroidery',dest:'Nisa Embroidery',date:'2026-12-14',time:'14:00',purpose:'Embroidery',gpReason:'process',willComeBack:true,expectedBack:'2026-12-21',expectReturn:true,gpType:'garments',boras:'0',
      items:[{size:'S',bundles:[25,25],bundleCount:2,units:50},{size:'M',bundles:[30,20],bundleCount:2,units:50}],totalUnits:100,totalBundles:4,totalWeight:0,qtyUnit:'pcs',poId:'PO-120'}));
    const allowed=/function gpPassCreateKeys\(\)[\s\S]*?\}/.exec(read('firestore.rules'))[0];
    s.ok('every field is one the live rules let a pass carry',Object.keys(p).every(k=>allowed.includes("'"+k+"'")),Object.keys(p).filter(k=>!allowed.includes("'"+k+"'")).join());
    s.ok('no money on it',!/cost|rate|price|sale|amount/i.test(Object.keys(p).join()));
    s.ok('the PO got no field about it (it is found by its poId)',!J(d.f.store.get('pos/PO-120')).includes('GP-302'));
    s.eq('both passes are put in memory',d.a.run('__mem.join()'),'GP-301:fabric,GP-302:garments');
    const again=await live(d);
    s.ok('a second press (the answer was lost) names the same two passes and makes nothing',again.ok&&again.gpId==='GP-301'&&again.vendorPass.id==='GP-302'&&!d.f.store.has('gatepasses/GP-303')&&d.f.store.get('counters/main').gatepasses===302,J(again));
  }
  {
    const d=await ready();const [x,y]=await Promise.all([live(d),live(d)]);
    s.ok('two presses at once: two passes in all, both hear about the same ones',x.ok&&y.ok&&x.vendorPass.id===y.vendorPass.id&&d.f.keys('gatepasses/').length===2,J([x.ok,y.ok,d.f.keys('gatepasses/')]));
  }
  {
    const d=await ready();d.f.put('gatepasses/GP-302',{id:'GP-302',dest:'Someone'});
    const r=await live(d);
    s.ok('the second number is taken: nobody\'s pass is written over',d.f.store.get('gatepasses/GP-302').dest==='Someone'&&(!r.ok||(r.vendorPass.id!=='GP-302'&&r.gpId!=='GP-302')),J(r));
    if(r.ok)s.ok('both moved past it',d.f.store.has('gatepasses/'+r.gpId)&&d.f.store.has('gatepasses/'+r.vendorPass.id)&&d.f.store.get('counters/main').gatepasses===Number(r.vendorPass.id.slice(3)),J([r.gpId,r.vendorPass.id]));
    else s.ok('refused with nothing written',d.f.store.get('pos/PO-120').cutAt===undefined&&d.f.store.get('counters/main').gatepasses===300);
  }
  for(const why of ['the vendor pass is refused by the server','the commit fails']){
    const d=await ready();if(why[4]==='v')d.f.st.rejectPaths.push('gatepasses/GP-302');else d.f.st.failCommit='network lost';
    const before=J(d.f.dump()),r=await live(d);
    s.ok(why+': nothing at all is saved',!r.ok&&J(d.f.dump())===before,J(r));
    d.f.st.rejectPaths.length=0;const r2=await live(d);
    s.ok(why+': the next try works with the same numbers',r2.ok&&r2.gpId==='GP-301'&&r2.vendorPass.id==='GP-302',J(r2));
  }
  {
    const d=await ready();d.f.st.beforeCommit=()=>{const p=clone(d.f.store.get('pos/PO-120'));p.jobs=[JOBS[1]];d.f.put('pos/PO-120',p);};
    const r=await live(d);
    s.ok('the outside work was changed meanwhile: refused, nothing made',!r.ok&&r.code==='stale'&&!d.f.store.has('gatepasses/GP-301'),J(r));
  }
  {
    // no job: exactly the writes a PO without the feature makes
    const shape=async po=>{const d=await boot({entry:GOOD,po}),n=d.f.st.commits.length,r=await live(d);return{r,w:d.f.st.commits.slice(n),c:d.f.store.get('counters/main').gatepasses,all:J(d.f.dump())};};
    const a=await shape(po2()),b=await shape(po2({work:{dye:true}}));
    s.ok('no outside work: one pass, one number, no vendor pass',a.r.ok&&a.r.vendorPass===null&&a.c===301&&a.w[0].filter(x=>x.includes('gatepasses/')).length===1,J(a.w));
    const plain=w=>J(w).replace(/(history\/\d+)-\w+/g,'$1');
    s.eq('dye only: the same writes',plain(b.w),plain(a.w));
  }

  s.section('the data entry screen');
  {
    const text=d=>d.dom.text?d.dom.text(d.host()):d.host().textContent;
    let d=await ready();d.open();let t=text(d);
    s.ok('before live: which pass will be made, and what is next',t.includes('A gate pass for Nisa Embroidery (Embroidery) will be made.')&&t.includes('Aqib Sublimation (Sublimation): next, after these come back.'),t.slice(-900));
    d=await boot({entry:GOOD,po:po2()});d.open();
    s.ok('no outside work: no such line',!/gate pass for|next, after/i.test(text(d)));
    d=await ready({live:true});d.a.ctx.allPasses.push(clone(d.f.store.get('gatepasses/GP-302')));d.open();await new Promise(r=>setTimeout(r,20));t=text(d);
    s.ok('after live: every paper with its number, then the next one',/Embroidery gate pass · Nisa Embroidery/.test(t)&&/GP-302 · 100 pcs/.test(t)&&/Sublimation gate pass · Aqib Sublimation.*After these come back from Nisa Embroidery/.test(t),t.slice(-700));
    d.a.run("globalThis.__pr=[];window.generatePOPdf=function(x){__pr.push('po '+x);};window.generateGPPdf=function(x){__pr.push('gp '+x);};");
    d.dom.all(d.host(),n=>n.tagName==='BUTTON'&&n.textContent==='Print').forEach(n=>n.onclick());
    s.eq('one Print button each: the final PO, the fabric pass, the vendor pass',d.a.run('__pr.join()'),'po PO-120,gp GP-301,gp GP-302');
    d=await ready();d.open();const before=J(d.a.run('_poe.w.rolls'));
    d.a.run("_poe.scan='PO-120';_poeAddScanned()");
    s.ok('a PO sheet scanned into the roll box: says so, changes nothing',text(d).includes('PO-120 is a PO sheet, not a roll. Scan the label on the roll.')&&J(d.a.run('_poe.w.rolls'))===before);
  }

  s.section('back from the vendor: the exact count');
  {
    const a=loadApp({files:['js/gatepass.js'],globals:{allPasses:[],allReturns:[]}});
    const st=(p,b)=>{a.ctx.__p=p;return a.run('_gpBackState(__p,'+b+').status');};
    const p=gp('GP-1','PO-120','Embroidery',{totalUnits:480,items:[{size:'S',bundles:[480],bundleCount:1,units:480}]});
    s.eq('a PO pass: 479 of 480 is Partial, 480 is Complete, 481 is too many',[479,480,481].map(b=>st(p,b)).join(),'Partial,Complete,Overage');
    const q=clone(p);delete q.poId;
    s.eq('a pass without a PO keeps its allowance',st(q,479),'Complete');
  }

  s.section('the next vendor');
  const second=async o=>{
    const d=await ready({live:true}),x=o||{};
    d.a.run('_gpFloorNow=async()=>0;gplAfterIssue=function(p){allPasses.unshift(p);return true;};');
    d.a.ctx.session={uid:'u',u:x.u||'faizan',name:'Faizan',role:'viewer'};
    d.f.put('gatepasses/GP-302',Object.assign(clone(d.f.store.get('gatepasses/GP-302')),{expectReturn:false,returnedQty:100},x.pass));
    d.a.ctx.allPasses.length=0;d.a.ctx.allPasses.push(clone(d.f.store.get('gatepasses/GP-302')));
    d.make=(q,job)=>{d.a.ctx.__q=q||{};d.a.ctx.__j=job||{kind:'sublimation',vendor:'Aqib Sublimation'};return d.a.run("vgpMake('PO-120',__j,__q)");};
    d.set=(id,x)=>{d.f.put('gatepasses/'+id,Object.assign(clone(d.f.store.get('gatepasses/'+id)),x));const m=d.a.ctx.allPasses,i=m.findIndex(p=>p.id===id),v=clone(d.f.store.get('gatepasses/'+id));if(i<0)m.unshift(v);else m[i]=v;};
    d.html=()=>d.a.run('vgpNextHtml(allPasses.find(p=>p.id==="GP-302"))');
    return d;
  };
  {
    let d=await second();
    s.ok('the pass page offers the next vendor',d.html().includes('Make gate pass for Aqib Sublimation (Sublimation)'),d.html());
    const r=await d.make();
    s.ok('made with the same sizes and bundles, the next number, QC\'s name',r.ok&&r.pass.id==='GP-303'&&r.pass.dest==='Aqib Sublimation'&&r.pass.totalUnits===100&&r.pass.issuer==='Faizan'&&J(r.pass.items)===J(d.f.store.get('gatepasses/GP-302').items),J(r));
    s.eq('then it is not offered again',d.html(),'');
    const r2=await d.make();
    s.ok('and a second one is refused by name',!r2.ok&&/GP-303 is already made for Aqib Sublimation/.test(r2.error)&&d.f.store.get('counters/main').gatepasses===303,J(r2));
    d=await second();const both=await Promise.all([d.make(),d.make()]);
    s.ok('two people at once: one pass',both.filter(x=>x.ok).length===1&&d.f.keys('gatepasses/').length===3,J(both));
    d=await second();d.f.st.beforeCommit=()=>{d.f.put('gatepasses/GP-303',gp('GP-303','PO-120','Sublimation',{dest:'Aqib Sublimation'}));d.f.put('counters/main',Object.assign(clone(d.f.store.get('counters/main')),{gatepasses:303}));};
    const r3=await d.make();
    s.ok('one made from another screen a moment before the save: seen, refused',!r3.ok&&/GP-303 is already made/.test(r3.error)&&!d.f.store.has('gatepasses/GP-304'),J(r3));
    d=await second({pass:{expectReturn:true,returnedQty:60}});
    s.ok('not all back yet: not offered, and refused',d.html()===''&&!(await d.make()).ok);
    d=await second({pass:{returnedQty:90}});
    const over=await d.make(),ok=await d.make({S:'45',M:'45'});
    s.ok('closed with 90 back: 100 is refused, 90 is made',!over.ok&&/only 90 came back/.test(over.error)&&ok.ok&&ok.pass.totalUnits===90&&J(ok.pass.items[0].bundles)==='[]',J([over,ok]));
    d=await second();
    s.ok('a size above what went out, or a word, is refused',/Size S: only 50/.test((await d.make({S:'51'})).error)&&/whole numbers/.test((await d.make({S:'ten'})).error)&&!d.f.store.has('gatepasses/GP-303'));
    for(const u of ['afnan','ammar','mustafa','haris'])s.ok(u+' may make it',(await second({u})).html().includes('Make gate pass'));
    for(const u of ['uzaib','abbas'])s.ok(u+' may not',(await second({u})).html()===''&&!(await (await second({u})).make()).ok);
    d=await second({pass:{voided:true,expectReturn:false,returnedQty:0}});
    const again=await d.make({}, {kind:'embroidery',vendor:'Nisa Embroidery'});
    s.ok('a removed pass can be made again, for the same vendor',again.ok&&again.pass.dest==='Nisa Embroidery'&&again.pass.totalUnits===100,J(again));
  }

  s.section('garment dye: made by QC, once, with what QC received');
  {
    const boot2=async(x,u)=>{
      const d=await boot({po:po2({work:{dye:true},jobs:[JOBS[0]]}),entry:GOOD,live:true});d.a.run('_gpFloorNow=async()=>0;gplAfterIssue=function(p){allPasses.unshift(p);return true;};');
      d.a.ctx.session={uid:'u',u:u||'faizan',name:'Faizan',role:'viewer'};d.put=x=>{const p=Object.assign(clone(d.f.store.get('pos/PO-120')),x);d.f.put('pos/PO-120',p);Object.assign(d.a.ctx.allPOs[0],clone(p));};d.put(x);
      d.due=k=>JSON.parse(d.a.run("JSON.stringify(vgpDue(allPOs[0],"+J(k||'dye')+",allPasses))"));d.make=(q,k,v)=>{d.a.ctx.__q=q||{};return d.a.run("vgpMake('PO-120',{kind:'"+(k||'dye')+"',vendor:'"+(v||'Febknit')+"'},__q)");};return d;};
    const rec=l=>({packingReceipts:Object.entries(l).map(([size,qty])=>({size,qty,by:'Faizan'}))});
    let d=await boot2({});
    s.ok('at going live no vendor pass is made; before QC counts nothing can go',!d.f.keys('gatepasses/').some(k=>d.f.store.get(k).gpType==='garments')&&d.due()===null&&!(await d.make()).ok);
    d=await boot2(rec({S:50,M:47}));const a=d.due();
    s.eq('QC received 97 of 100: 97 can go, 3 are named as missing',J([a.max,a.short,a.rows.map(r=>r.size+r.units).join()]),J([97,3,'S50,M47']));
    const over=await d.make({M:'50'}),r=await d.make(),p=r.pass||{};
    s.ok('more than received is refused; the pass is for Febknit, 10 days, with the shortfall noted',!over.ok&&r.ok&&p.dest==='Febknit'&&p.purpose==='Garment dye'&&p.totalUnits===97&&p.expectedBack==='2026-12-24'&&/3/.test(p.notes),J([over,r]));
    const allowed=/function gpPassCreateKeys\(\)[\s\S]*?\}/.exec(read('firestore.rules'))[0];s.ok('its fields are ones the live rules let a pass carry',Object.keys(p).every(k=>allowed.includes("'"+k+"'")));
    s.ok('one pass for a PO, no second lot; the job behind it waits',d.due()===null&&!(await d.make()).ok&&d.due('embroidery')===null);
    s.ok('pieces at Febknit were received before: QC may still receive the last 3',d.a.run('vgpQcWhy(allPOs[0],allPasses,3,97)')===''&&/still at Febknit/.test(d.a.run('vgpQcWhy(allPOs[0],allPasses,null)')));
    Object.assign(d.a.ctx.allPasses.find(x=>x.id===p.id),{returnedQty:96,expectReturn:false,closedShort:true});
    s.eq('back with 1 lost: embroidery can go with 96; that loss does not change what QC expected from stitching',J([d.due('embroidery').max,d.a.run('vgpLost(allPOs[0])'),d.a.run('vgpOutside(allPOs[0],allPasses).lostLate')]),'[96,0,1]');
    for(const [u,want]of[['uzaib',false],['faizan',true],['mustafa',true],['abbas',false]])s.eq(u+(want?' may':' may not')+' make the dye pass',(await boot2(rec({S:50,M:50}),u)).a.run("vgpCanMake(allPOs[0],'dye')"),want);
  }

  s.section('pieces that come late');
  {
    const d=await second({pass:{returnedQty:90,closedShort:true}});
    const r=await d.make({S:'45',M:'45'});
    s.ok('90 went on; nothing more is offered',r.ok&&d.html()==='',J(r));
    d.set('GP-302',{expectReturn:true,closedShort:false,returnedQty:97});
    s.ok('7 of the missing 10 came: a further pass for the same job, before the first is finished',d.html().includes('7 more pieces came back')&&d.html().includes('Make gate pass for Aqib Sublimation'),d.html());
    const over=await d.make(),big=await d.make({S:'6',M:'1'}),ok=await d.make({S:'5',M:'2'});
    s.ok('never more than the 7, and never more of a size than is missing',!over.ok&&/only 7 more came back/.test(over.error)&&/Size S: only 5 can go/.test(big.error)&&ok.ok&&ok.pass.totalUnits===7,J([over,ok]));
    d.set('GP-302',{expectReturn:false,returnedQty:100});
    const last=await d.make();
    s.ok('the last 3 fit the missing sizes exactly, so nothing has to be typed',last.ok&&last.pass.totalUnits===3&&J(last.pass.items)==='[{"size":"M","bundles":[],"bundleCount":0,"units":3}]',J(last));
    s.eq('three passes of one job, the first one first',d.a.run("vgpPassesOf(allPOs[0],'sublimation',allPasses).map(p=>p.id).join()+' '+vgpPassOf(allPOs[0],'sublimation',allPasses).id"),'GP-303,GP-304,GP-305 GP-303');
    s.ok('all gone: refused',!(await d.make()).ok&&d.html()==='');
  }

  s.section('a lost answer');
  {
    // the pass is saved, but the answer never arrives: Firestore runs the callback again, or the call fails
    for(const how of ['again','fails']){
      const d=await second(),real=d.a.ctx.runTransaction;let n=0;
      d.a.ctx.runTransaction=async(db,fn)=>{n++;await real(db,fn);if(how==='again')return real(db,fn);throw new Error('network lost');};
      const r=await d.make();
      s.ok(how+': reported as made, once, and put in memory',r.ok&&r.pass.id==='GP-303'&&d.f.keys('gatepasses/').length===3&&d.a.run('allPasses.filter(p=>p.id==="GP-303").length')===1,J([r,n]));
    }
    const d=await second(),real=d.a.ctx.runTransaction,read=d.a.ctx.getDocs;
    d.a.ctx.runTransaction=async(db,fn)=>{await real(db,fn);d.a.ctx.getDocs=async()=>{throw new Error('offline');};throw new Error('network lost');};
    d.a.ctx.__t=[];const go=()=>d.a.run("vgpMake('PO-120',{kind:'sublimation',vendor:'Aqib Sublimation'},{S:'30',M:'10'},__t)");
    const r=await go();
    s.ok('it cannot look either: says so, never "nothing was saved"',!r.ok&&/answer of the server was lost/.test(r.error)&&!/Nothing was saved/.test(r.error),J(r));
    d.a.ctx.runTransaction=real;d.a.ctx.getDocs=read;const r2=await go();
    s.ok('the next press of the same form finds it: no second pass although pieces are left',r2.ok&&r2.pass.id==='GP-303'&&d.f.keys('gatepasses/').length===3,J(r2));
  }

  s.section('window.vgpOpenMake: from any page');
  {
    const open=async(o,po)=>{
      const d=await second(o);
      d.a.run("globalThis.__sh=[];_gpRetModalShell=function(t,s,b){__sh.push(t+'|'+s+'|'+b);};globalThis.__el={value:''};document.getElementById=function(id){return id==='hrm-modal-back'||id==='vgp-sum'?__el:null;};");
      if(po)d.f.put('pos/PO-120',Object.assign(clone(d.f.store.get('pos/PO-120')),po));
      d.open2=()=>d.a.run("window.vgpOpenMake('PO-120',{onDone:function(p){globalThis.__done=p.id;}})");
      d.last=()=>d.a.run('__sh[__sh.length-1]||""');return d;
    };
    let d=await open();let r=await d.open2();
    s.ok('the next vendor of a PO whose pieces are back',r.ok&&/Gate pass for Aqib Sublimation \(Sublimation\)\|PO-120/.test(d.last())&&d.last().includes('Came back: 100.'),d.last());
    await d.a.run('window.vgpNextGo()');
    s.ok('made, said with a print button, and the caller is told',d.f.store.get('gatepasses/GP-303').totalUnits===100&&/GP-303 is made\|100 pieces to Aqib Sublimation/.test(d.last())&&d.a.run('__done')==='GP-303',d.last());
    r=await d.open2();s.ok('then nothing is left to make',!r.ok&&/Nothing can go out now/.test(r.error),J(r));
    d=await open({pass:{voided:{by:'afnan'},expectReturn:false},u:'uzaib'});r=await d.open2();
    s.ok('Kashif: the first job when its pass was removed, with the pieces of the cut and their bundles',r.ok&&d.last().includes('Gate pass for Nisa Embroidery')&&d.last().includes('Not sent yet: 100.'),d.last());
    d.a.run("window.vgpType(0,'40')");await d.a.run('window.vgpNextGo()');
    s.eq('what he typed is made',J(d.f.store.get('gatepasses/GP-303').items),J([{size:'S',bundles:[],bundleCount:0,units:40},{size:'M',bundles:[30,20],bundleCount:2,units:50}]));
    r=await d.open2();s.ok('the 10 that stayed can go on another pass of the same job',r.ok&&d.last().includes('Not sent yet: 10.')&&!d.last().includes('>M<'),d.last());
    d=await open({u:'uzaib'});r=await d.open2();
    s.ok('Kashif may not make the second one, in the window or past it',!r.ok&&!(await d.make()).ok&&!d.f.store.has('gatepasses/GP-303'),J(r));
    d=await open({u:'abbas'});s.ok('others may not at all',/Only Afnan, Ammar, Mustafa and QC/.test((await d.open2()).error));
    d=await open();d.f.store.delete('gatepasses/GP-302');r=await d.open2();
    s.ok('a PO that went live before the vendor passes: its first job',r.ok&&d.last().includes('Nisa Embroidery')&&d.last().includes('100.'),d.last());
    for(const [n,po,t] of [['cancelled',{poStatus:'cancelled'},/cancelled/],['no outside work',{jobs:[],work:{}},/no outside work/],['not live',{cutQty:{}},/not live yet/],['completed',{currentStage:'completed'},/is closed. Afnan or Ammar can reopen/]]){
      d=await open(null,po);r=await d.open2();s.ok(n+': refused in words',!r.ok&&t.test(r.error),J(r));}
    d=await open();d.a.ctx.getDocs=async()=>({metadata:{fromCache:true},docs:[]});r=await d.open2();s.ok('offline: refused',!r.ok&&/Could not read PO-120/.test(r.error),J(r));
  }

  s.section('a change to the first pass after the next one is made');
  const chain=async(back,sent)=>{
    const d=await second({pass:{returnedQty:back,returnStatus:back===100?'Complete':'Closed short',closedShort:back<100},u:'faizan'});
    d.f.put('returns/RET-001',{id:'RET-001',ts:5,gpNum:'GP-302',unit:'pcs',returnedQty:back,cumulative:back,date:'2026-12-14',receivedBy:'Haris'});
    if(sent){const r=await d.make(sent);if(!r.ok)throw new Error(r.error);}
    d.a.ctx.session={uid:'u',u:'afnan',name:'Afnan',role:'owner'};
    d.ret=(k,x)=>{d.a.ctx.__x=Object.assign({retId:'RET-001',reason:'wrong count',date:'2026-12-14',notes:''},x);return d.a.run("_gpReturnOp('"+k+"','GP-302',__x)");};
    d.edit=(id,x)=>{d.a.ctx.__x=Object.assign({reason:'plan changed'},x);return d.a.run("gpeEdit('"+id+"',__x)");};
    return d;
  };
  {
    let d=await chain(100,{}),before=J(d.f.dump()),r=await d.ret('void');
    s.ok('voiding the return is refused and says which pass to remove first',!r.ok&&r.code==='chain'&&/already went on to Aqib Sublimation \(GP-303\)/.test(r.error)&&/Remove GP-303 first/.test(r.error)&&J(d.f.dump())===before,J(r));
    r=await d.ret('edit',{qty:80});s.ok('lowering it too',!r.ok&&r.code==='chain'&&/only 80 would be back/.test(r.error),J(r));
    d.f.put('gatepasses/GP-303',Object.assign(clone(d.f.store.get('gatepasses/GP-303')),{voided:{by:'afnan'}}));
    s.ok('once the later pass is removed it can be voided',(await d.ret('void')).ok);
    d=await chain(100,{S:'30',M:'30'});r=await d.ret('edit',{qty:60});s.ok('down to what went on is allowed',r.ok,J(r));
    d=await chain(100,null);
    const gp3=Object.assign(gp('GP-303','PO-120','Sublimation',{dest:'Aqib Sublimation'}));
    d.f.st.beforeCommit=()=>{d.f.put('gatepasses/GP-303',gp3);d.f.put('counters/main',Object.assign(clone(d.f.store.get('counters/main')),{gatepasses:303}));};
    r=await d.ret('void');s.ok('the next pass is made while the void is being saved: seen, refused',!r.ok&&r.code==='chain'&&!d.f.store.get('returns/RET-001').voided,J(r));
    d=await chain(90,{S:'45',M:'45'});r=await d.a.run("(allPasses.find(p=>p.id==='GP-302').closedShort=true,window.gpReopen('GP-302','found some'))");
    s.ok('reopening is allowed: the total stays, and late pieces need it',r.ok,J(r));
  }

  s.section('editing a pass of the chain');
  {
    let d=await chain(100,{});
    let r=await d.edit('GP-303',{fields:{purpose:'Printing'}});s.ok('the job cannot be changed',!r.ok&&r.code==='locked'&&/remove this pass and make it again/.test(r.error),J(r));
    s.ok('the sheet shows it locked, with the reason',(h=>!h.includes('id="gpe-f-purpose"')&&h.includes('next vendor depends on it')&&h.includes('id="gpe-f-dest"'))(d.a.run('gpeEditHtml(allPasses.find(p=>p.id==="GP-303"),"direct")')));
    r=await d.edit('GP-302',{fields:{dest:'Other Embroidery'}});
    s.ok('the vendor can be changed, and the chain holds',r.ok&&d.html()===''&&d.a.run("vgpPassOf(allPOs[0],'embroidery',allPasses).dest")==='Other Embroidery'&&!(await d.make()).ok,J(r));
    const items=(a,b)=>({items:[{size:'S',bundles:[a],units:a},{size:'M',bundles:[b],units:b}]});
    r=await d.edit('GP-303',items(51,49));s.ok('a size above what came through is refused',!r.ok&&r.code==='too-many'&&/Size S: 51 is too many/.test(r.error),J(r));
    r=await d.edit('GP-303',items(40,50));s.ok('fewer is fine',r.ok,J(r));
    r=await d.edit('GP-303',items(50,50));s.ok('and back up to what came back',r.ok,J(r));
    d=await chain(90,{S:'45',M:'45'});r=await d.edit('GP-303',items(50,45));s.ok('95 when 90 came back is refused',!r.ok&&/at most 90, because only that many came back/.test(r.error),J(r));
    d=await ready({live:true});d.a.ctx.session={uid:'u',u:'mustafa',name:'Mustafa',role:'manager'};d.a.ctx.allPasses.push(clone(d.f.store.get('gatepasses/GP-302')));
    d.a.ctx.__x=Object.assign({reason:'miscount'},items(60,50));r=await d.a.run("gpeEdit('GP-302',__x)");
    s.ok('the first pass: never above the cut',!r.ok&&/Size S: 60 is too many. This pass can carry at most 50/.test(r.error),J(r));
    d.a.run("gpnPartyIdFor=x=>x==='New Mill'?'new_mill':'';");d.f.put('gatepasses/GP-302',Object.assign(clone(d.f.store.get('gatepasses/GP-302')),{partyId:'nisa_embroidery'}));
    d.a.ctx.__x={reason:'other vendor',fields:{dest:'New Mill'}};r=await d.a.run("gpeEdit('GP-302',__x)");
    s.eq('a new vendor: the pass moves to that vendor\'s page too',d.f.store.get('gatepasses/GP-302').partyId,'new_mill');
  }

  s.section('the vendor\'s own days');
  {
    const d=await second();
    d.a.run("globalThis._gpp={parties:null,partiesErr:''};globalThis.gppLoad=async()=>{_gpp.parties=[{key:'aqib',name:'Aqib Sublimation',expectedBackDays:7}];};gpnPartyIdFor=()=>_gpp.parties?'aqib':'';_gpnPartySaved=k=>(_gpp.parties||[]).find(x=>x.key===k)||null;gppSettings=()=>({expectedBackDays:21});");
    const r=await d.make();s.eq('read before the pass is made: 7 days, not 21',r.pass.expectedBack+' '+r.pass.partyId,'2026-12-21 aqib');
    s.eq('vgpReady says it',J(await d.a.run('vgpReady()')),'{"ok":true,"error":""}');
    d.a.run("_gpp.parties=null;_gpp.partiesErr='Could not read gp_parties';gppLoad=async()=>{throw new Error('x');}");
    s.eq('and never rejects',J(await d.a.run('vgpReady()')),'{"ok":false,"error":"Could not read gp_parties"}');
  }

  s.section('the vendor\'s own pages');
  {
    const a=loadApp({files:['js/store-stock-core.js','js/store.js','js/gatepass.js','js/gp-core.js','js/gp-parties.js','js/store-accounts.js'],session:{uid:'u',u:'afnan',name:'Afnan',role:'owner'},currentPage:'acct-vendor',globals:{allReturns:[],allPasses:[],_posLoadFailed:[],_gpEsc:x=>String(x)}});
    a.ctx.allPasses.push(gp('GP-301','PO-120','Embroidery',{dest:'Nisa Embroidery',ts:2,date:'2026-12-14'}),gp('GP-290','PO-110','Embroidery',{dest:'NISA',ts:1,date:'2026-12-01',expectReturn:false}),gp('GP-300','PO-120','Printing',{dest:'Asghar Printing',ts:3}));
    a.ctx.allReturns.push({id:'RET-1',gpNum:'GP-301',returnedQty:40,qty:40,unit:'pcs',items:[{size:'S',qty:40}],ts:3});
    a.run("_gpp.parties=[{key:'nisa_embroidery',name:'Nisa Embroidery',aliases:['nisa']}]");
    const h=a.run("_acctVendorPasses({_id:'v1',name:'Nisa Embroidery'})");
    s.ok('Store Accounts: this vendor\'s passes, newest first, under every name it has',h.includes('Gate passes (2)')&&h.indexOf('GP-301')<h.indexOf('GP-290')&&h.indexOf('GP-301')>0&&!h.includes('GP-300'),h);
    s.ok('with PO, job and pieces by size, and no money',/PO-120<\/td><td>Embroidery/.test(h)&&h.includes('S 50, M 50')&&!/PKR|Rs/.test(h));
    s.ok('an empty list is said',a.run("_acctVendorPasses({_id:'v2',name:'New Vendor'})").includes('No gate passes for New Vendor yet.'));
    a.run("_posLoadFailed=['returns']");
    s.ok('passes that did not load are said, never shown as none',!a.run("_acctVendorPasses({_id:'v1',name:'Nisa Embroidery'})").includes('No gate passes')&&a.run("_acctVendorPasses({_id:'v1',name:'Nisa Embroidery'})").includes('Could not read returns'));
    // the store login: loadData() never runs for it, so nobody else reads the passes
    const f=require('./gp-fs').makeFs();f.put('gatepasses/GP-301',a.ctx.allPasses[0]);
    const b=loadApp({files:['js/store-stock-core.js','js/store.js','js/gatepass.js','js/gp-core.js','js/gp-parties.js','js/gp-load.js','js/gp-nav.js','js/store-accounts.js'],session:{uid:'u',u:'raees',name:'Raees',role:'store'},currentPage:'acct-vendor',globals:Object.assign({},f.api,{allReturns:[],allPasses:[],allGPEditRequests:[],_posLoadFailed:null,_posLoadAt:null,_gpEsc:x=>String(x)})});
    b.run("globalThis.__n=0;_acctRerender=function(){__n++;};_acctVendorId='v1'");
    const see=()=>b.run("_acctVendorPasses({_id:'v1',name:'Nisa Embroidery'})");
    s.ok('Raees: loading at first',see().includes('Loading gate passes'));
    s.eq('the Gate Pass page says loading too, not "nothing is out"',b.run('_gpnLoadState().state'),'loading');
    await b.run('gplEnsureLoaded()||_gpl.busy');await new Promise(r=>setTimeout(r,20));
    s.ok('then his passes show, on both pages',see().includes('GP-301')&&b.run('__n')>0&&b.run('_gpnLoadState().state')==='ok',see());
    s.ok('and are read once',(see(),see(),f.st.reads.filter(x=>x==='getDocs gatepasses').length===1),J(f.st.reads));
    b.run("allPasses=[];_gpl.passes.at=_gpl.returns.at=0;_gpl.lastTry=0;_posLoadFailed=null");f.st.offline=true;see();await b.run('_gpl.busy');
    s.ok('a failed read is said, and not tried again at once',/Could not read gatepasses/.test(see())&&b.run('gplEnsureLoaded()')===null,see());
    const row=a.run("_gppPassRow({id:'GP-301',live:true,date:'2026-12-14',sent:100,unit:'pcs',outstanding:true,expectReturn:true},allPasses[0])");
    s.ok('Parties: a pass row says PO, job and pieces by size',row.includes('PO-120 · Embroidery · S 50, M 50'),row);
  }

  s.section('pieces that did not come back, and QC');
  {
    const po={id:'PO-120',flow:2,cutQty:{S:60,M:60}},V1=x=>gp('GP-1','PO-120','Sublimation',Object.assign({dest:'Aqib Sublimation',totalUnits:120},x)),short=x=>V1(Object.assign({returnedQty:117,expectReturn:false,closedShort:true,log:[{action:'close-short',damaged:1,missing:2}]},x));
    s.eq('damaged and missing must add up, and be whole',J([['1','2'],['',''],['3',''],['1','1'],['1.5','1.5']].map(x=>{const r=V.vgpSplit(3,{damaged:x[0],missing:x[1]});return r.error||r;})),
      J([{damaged:1,missing:2},'Write how many of the 3 pieces are damaged and how many are missing.',{damaged:3,missing:0},'Damaged and missing must add up to 3. Now they add up to 2.','Damaged and missing: use whole numbers only.']));
    s.eq('in words, from the log of the pass',V.vgpShortText(short(),' (',')'),' (1 damaged, 2 missing)');
    s.eq('an older record, a reopened pass, or pieces that came after it: nothing is claimed',J([short({log:[{action:'close-short'}]}),short({closedShort:false}),short({returnedQty:118})].map(p=>V.vgpShort(p))),'[null,null,null]');
    s.eq('outside: still waited for, and lost',J(V.vgpOutside(po,[V1({returnedQty:20}),V1({id:'GP-2',voided:true}),gp('GP-3','PO-121','Printing')]))+J(V.vgpOutside(po,[short()])),J({open:[{id:'GP-1',dest:'Aqib Sublimation',left:100,late:false}],out:100,lost:0,lostLate:0})+J({open:[],out:0,lost:3,lostLate:0}));
    s.eq('QC cannot close while pieces are out',V.vgpQcWhy(po,[V1()],null),'GP-1: 120 pieces are still at Aqib Sublimation. Record their return, or close the gate pass short, first.');
    s.eq('QC receives only what is not at a vendor',J([V.vgpQcWhy(po,[V1()],1,0),V.vgpQcWhy(po,[V1({returnedQty:20})],20,0),V.vgpQcWhy(po,[V1({returnedQty:20})],5,16)]),J(['GP-1: 120 pieces are still at Aqib Sublimation. No more pieces can be received now.','','GP-1: 100 pieces are still at Aqib Sublimation. Only 4 more pieces can be received now.']));
    s.eq('all back, closed short, or an old-style PO: QC is free',J([V.vgpQcWhy(po,[V1({returnedQty:120,expectReturn:false})],null),V.vgpQcWhy(po,[short()],null),V.vgpQcWhy({id:'PO-120',cutQty:{S:120}},[V1()],null)]),'["","",""]');
    const a=loadApp({files:['js/vendor-pass.js'],currentPage:'x'}),ask=async(cache)=>{a.run("globalThis.__r=[];db={};collection=(d,c)=>c;where=(...w)=>w;query=(...x)=>x;doc=(d,c,i)=>c+'/'+i;getDocs=async q=>{__r.push(q);return{docs:[{id:'GP-1',data:()=>({old:1})}],metadata:{fromCache:"+cache+"}};}");
      return a.run("vgpTxPasses({get:async r=>{__r.push(r);return{data:()=>({id:'GP-1',now:1})};}},'PO-120').catch(e=>e.message)");};
    s.eq('inside the transaction: the counter first, then the passes of the PO, each as it is now',J([await ask(false),a.run('__r')]),J([[{id:'GP-1',now:1}],['counters/main',['gatepasses',['poId','==','PO-120']],'gatepasses/GP-1']]));
    s.eq('only this device\'s copy: refused, and it says why',await ask(true),'No connection, so the gate passes of PO-120 could not be checked. Nothing was saved.');
    a.run("allPasses=[{id:'GP-1',poId:'PO-120',gpType:'garments',gpReason:'process',closedShort:true,expectReturn:false,totalUnits:120,returnedQty:117}]");
    s.eq('lost, by the passes in memory; an old-style PO has none',J([a.run("vgpLost({id:'PO-120',flow:2})"),a.run("vgpLost({id:'PO-120'})")]),'[3,0]');
  }

  s.section('the PO number as a barcode on the vendor pass');
  {
    const a=loadApp({files:['js/shared.js','js/gatepass.js','js/gp-core.js','js/gp-parties.js','js/gp-extras.js','js/vendor-pass.js'],currentPage:'x'});
    a.run("gpxBarcodeBars=t=>['bars of',t];allPOs=[{id:'PO-120',flow:2},{id:'PO-9'}]");
    const x=p=>a.run('(function(){const o=gpxPdfExtras('+J(p)+')||{};return [o.barcode,o.barcodeText]})()');
    s.eq('a vendor pass of a new-style PO carries the PO number',J(x(gp('GP-1','PO-120','Printing'))),J([['bars of','PO-120'],'PO-120']));
    s.ok('the pass of an old-style PO, and a fabric pass, do not',x(gp('GP-1','PO-9','Printing'))[1]!=='PO-9'&&x({id:'GP-2',poId:'PO-120',gpType:'fabric'})[1]!=='PO-120');
    s.ok('scanning it finds the pass in the Returns form',a.run('_gpRetMatches('+J(gp('GP-1','PO-120','Printing'))+",'po120')")===true);
    const st=p=>a.run('_gppPassRow('+J({id:p.id,live:true,date:'',sent:100,back:p.returnedQty||0,unit:'pcs',outstanding:!!p.expectReturn,expectReturn:!!p.expectReturn})+','+J(p)+')');
    s.ok('Parties: fully back says Returned',st(gp('GP-1','PO-120','Printing',{returnedQty:100,expectReturn:false})).includes('Returned'));
    s.ok('Parties: closed short says how much, and why',st(gp('GP-1','PO-120','Printing',{returnedQty:99,expectReturn:false,closedShort:true,log:[{action:'close-short',damaged:1,missing:0}]})).includes('Closed short, 99 of 100 (1 damaged)'));
    s.ok('Parties: a pass that never waited is still One way',st({id:'GP-5',gpType:'garments',totalUnits:100}).includes('One way'));
  }

  s.section('files');
  {
    const html=read('index.html'),sw=read('sw.js');
    ['vendor-pass','scan-box'].forEach(f=>s.ok(f+'.js: one script tag before the screens that use it, and precached',html.split('/js/'+f+'.js').length===2&&html.indexOf('/js/'+f+'.js')<html.indexOf('/js/ph-mod-cutting.js')&&html.indexOf('/js/'+f+'.js')<html.indexOf('/js/po-entry.js')&&sw.includes("'/js/"+f+".js'")));
  }
  return s;
};
