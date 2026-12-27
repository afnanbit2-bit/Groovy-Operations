/* tests/vendor-pass.test.js: the gate pass for a PO's outside vendor (js/vendor-pass.js), end to end over the in-memory Firestore of
   tests/po-entry-ui-kit.js: the pure rules, the first pass made in the same transaction as make-live, the exact piece count, the next
   vendor's pass, the PO scan box of Today's Cutting (js/scan-box.js, js/ph-mod-cutting.js) and the vendor page of Store Accounts.
   Proves logic only, never the live rules (tests/rules-emulator-gatepass.js does those). */
'use strict';
const fs=require('fs'),path=require('path');
const {suite,ROOT,loadApp}=require('./harness');
const {boot,po2,GOOD}=require('./po-entry-ui-kit');
const domkit=require('./ph-dom');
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
    s.eq('garment dye is never a job here',J(V.vgpJobs({flow:2,work:{dye:true},jobs:[{kind:'dye',vendor:'D'}]})),'[]');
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
    s.eq('the pass: every field',J(p),J({id:'GP-302',ts:p.ts,name:'Kashif',issuer:'Kashif',article:'Black Hoodie',articleName:'Black Hoodie',articleCode:'GHD012',spec:'PO-120 · GHD012 · Embroidery',dest:'Nisa Embroidery',date:'2026-12-14',time:'14:00',purpose:'Embroidery',gpReason:'process',willComeBack:true,expectedBack:'2027-01-04',expectReturn:true,gpType:'garments',boras:'0',
      items:[{size:'S',bundles:[25,25],bundleCount:2,units:50},{size:'M',bundles:[30,20],bundleCount:2,units:50}],totalUnits:100,totalBundles:4,totalWeight:0,qtyUnit:'pcs',poId:'PO-120'}));
    const allowed=/function gpPassCreateKeys\(\)[\s\S]*?\}/.exec(read('firestore.rules'))[0];
    s.ok('every field is one the live rules let a pass carry',Object.keys(p).every(k=>allowed.includes("'"+k+"'")),Object.keys(p).filter(k=>!allowed.includes("'"+k+"'")).join());
    s.ok('no money on it',!/cost|rate|price|sale|amount/i.test(Object.keys(p).join()));
    s.ok('the PO got no field about it (it is found by its poId)',!J(d.f.store.get('pos/PO-120')).includes('GP-302'));
    s.eq('both passes are put in memory',d.a.run('__mem.join()'),'GP-301:fabric,GP-302:garments');
    const again=await live(d);
    s.ok('a second press is refused and makes nothing',!again.ok&&!d.f.store.has('gatepasses/GP-303')&&d.f.store.get('counters/main').gatepasses===302,J(again));
  }
  {
    const d=await ready();const [x,y]=await Promise.all([live(d),live(d)]);
    s.ok('two presses at once: one goes live, two passes in all',[x,y].filter(r=>r.ok).length===1&&d.f.keys('gatepasses/').length===2,J([x.ok,y.ok,d.f.keys('gatepasses/')]));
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
    d=await ready({live:true});d.a.ctx.allPasses.push(clone(d.f.store.get('gatepasses/GP-302')));d.open();t=text(d);
    s.ok('after live: the pass with its number, pieces and vendor, then the next one',t.includes('GP-302: 100 pieces to Nisa Embroidery (Embroidery).')&&t.includes('Aqib Sublimation (Sublimation): next'),t.slice(-900));
    d.a.run("globalThis.__pr=[];window.generatePOPdf=function(x){__pr.push('po '+x);};window.generateGPPdf=function(x){__pr.push('gp '+x);};");
    const btn=l=>d.dom.all(d.host(),n=>n.tagName==='BUTTON'&&n.textContent===l)[0];
    btn('Print PO').onclick?btn('Print PO').onclick({}):btn('Print PO').click();
    btn('Print gate pass GP-302').onclick?btn('Print gate pass GP-302').onclick({}):btn('Print gate pass GP-302').click();
    s.eq('Print PO and Print gate pass each print their own paper',d.a.run('__pr.join()'),'po PO-120,gp GP-302');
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
    d.make=(q,job,id)=>{d.a.ctx.__q=q||{};d.a.ctx.__j=job||{kind:'sublimation',vendor:'Aqib Sublimation'};return d.a.run("vgpMakeNext('"+(id||'GP-302')+"',__q,__j)");};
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
    s.ok('closed with 90 back: 100 is refused, 90 is made',!over.ok&&/only 90 came back/.test(over.error)&&ok.ok&&ok.pass.totalUnits===90&&J(ok.pass.items[0].bundles)==='[45]',J([over,ok]));
    d=await second();
    s.ok('a size above what went out, or a word, is refused',/Size S: only 50/.test((await d.make({S:'51'})).error)&&/whole numbers/.test((await d.make({S:'ten'})).error)&&!d.f.store.has('gatepasses/GP-303'));
    for(const u of ['afnan','ammar','mustafa','haris'])s.ok(u+' may make it',(await second({u})).html().includes('Make gate pass'));
    for(const u of ['uzaib','abbas'])s.ok(u+' may not',(await second({u})).html()===''&&!(await (await second({u})).make()).ok);
    d=await second({pass:{voided:true,expectReturn:false,returnedQty:0}});
    const again=await d.make({}, {kind:'embroidery',vendor:'Nisa Embroidery'});
    s.ok('a removed pass can be made again, for the same vendor',again.ok&&again.pass.dest==='Nisa Embroidery'&&again.pass.totalUnits===100,J(again));
  }

  s.section('the PO box of Today\'s Cutting');
  {
    s.eq('scanner wrapping is removed',B.scbNormalise('\u0000]C0PO-120\r\n'),'PO-120');
    const a=loadApp({files:['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/po-flow.js','js/ph-i18n.js','js/ph-ui.js','js/ph-mod-queue.js','js/ph-mod-cutting.js','js/scan-box.js'],session:{uid:'u',u:'uzaib',name:'Kashif',role:'viewer'},currentPage:'dashboard',globals:{localStorage:{getItem:()=>null,setItem(){}},allPOs:[],allPasses:[],poeStageOf:require('../js/po-entry.js').poeStageOf}});
    domkit.install(a.ctx);a.run("phI18nSetLang('en')");
    a.ctx.__rows=[po2({id:'PO-120'}),po2({id:'PO-121',cutAt:'x'}),po2({id:'PO-122',poStatus:'cancelled'}),po2({id:'PO-012',flow:undefined}),po2({id:'PO-124',poStatus:'in_production',currentStage:'qc'})].map(p=>Object.assign(p,{fbKey:p.id}));
    a.run("_phqPos={state:'ok',rows:__rows,at:Date.now(),err:null,truncated:false,stale:false};globalThis.__open=[];window.poeOpen=function(id){__open.push(id);return true;};globalThis.__reads=[];_phkReadPo=async function(id){__reads.push(id);return id==='PO-130'?{state:'ok',data:{id:'PO-130',flow:2,poStatus:'reserved'}}:id==='PO-131'?{state:'error',text:'no connection'}:{state:'missing'};};");
    const go=async v=>{a.ctx.__v=v;await a.run('_phkScan.v=__v;phkScanGo()');return a.run('_phkScan.msg?phI18nStr(_phkScan.msg):""');};
    s.eq('a draft opens its data entry, typed or scanned',J([await go('PO-120'),await go('120'),await go(']C0PO-120'),a.run('__open.join()')]),J(['','','','PO-120,PO-120,PO-120']));
    s.eq('live',await go('PO-121'),'PO-121 is already live. Its data entry is finished.');
    s.eq('cancelled',await go('PO-122'),'PO-122 is cancelled.');
    s.eq('old-style',await go('12'),'PO-012 is an old PO. It does not use this screen.');
    s.eq('another state',await go('PO-124'),'PO-124 is not waiting for data entry.');
    s.eq('not a PO number',await go('BLK-R01'),'BLK-R01 is not a PO number.');
    s.eq('unknown',await go('PO-999'),'PO-999 was not found.');
    s.eq('the read failed',await go('PO-131'),'Could not check: no connection');
    s.eq('one made a minute ago, not in the list yet, is read and opened',J([await go('PO-130'),a.run('__open.slice(3).join()')]),J(['','PO-130']));
    s.eq('only the ones not in memory were read',a.run('__reads.join()'),'PO-999,PO-131,PO-130');
  }

  s.section('the vendor\'s own pages');
  {
    const a=loadApp({files:['js/store.js','js/gatepass.js','js/gp-core.js','js/gp-parties.js','js/store-accounts.js'],session:{uid:'u',u:'afnan',name:'Afnan',role:'owner'},currentPage:'acct-vendor',globals:{allReturns:[],allPasses:[],_posLoadFailed:[],_gpEsc:x=>String(x)}});
    a.ctx.allPasses.push(gp('GP-301','PO-120','Embroidery',{dest:'Nisa Embroidery',ts:2,date:'2026-12-14'}),gp('GP-290','PO-110','Embroidery',{dest:'NISA',ts:1,date:'2026-12-01',expectReturn:false}),gp('GP-300','PO-120','Printing',{dest:'Asghar Printing',ts:3}));
    a.ctx.allReturns.push({id:'RET-1',gpNum:'GP-301',returnedQty:40,qty:40,unit:'pcs',items:[{size:'S',qty:40}],ts:3});
    a.run("_gpp.parties=[{key:'nisa_embroidery',name:'Nisa Embroidery',aliases:['nisa']}]");
    const h=a.run("_acctVendorPasses({_id:'v1',name:'Nisa Embroidery'})");
    s.ok('Store Accounts: this vendor\'s passes, newest first, under every name it has',h.includes('Gate passes (2)')&&h.indexOf('GP-301')<h.indexOf('GP-290')&&h.indexOf('GP-301')>0&&!h.includes('GP-300'),h);
    s.ok('with PO, job and pieces by size, and no money',/PO-120<\/td><td>Embroidery/.test(h)&&h.includes('S 50, M 50')&&!/PKR|Rs/.test(h));
    s.ok('an empty list is said',a.run("_acctVendorPasses({_id:'v2',name:'New Vendor'})").includes('No gate passes for New Vendor yet.'));
    a.run("_posLoadFailed=['returns']");
    s.ok('passes that did not load are said, never shown as none',!a.run("_acctVendorPasses({_id:'v1',name:'Nisa Embroidery'})").includes('No gate passes')&&a.run("_acctVendorPasses({_id:'v1',name:'Nisa Embroidery'})").includes('Could not read returns'));
    const row=a.run("_gppPassRow({id:'GP-301',live:true,date:'2026-12-14',sent:100,unit:'pcs',outstanding:true,expectReturn:true},allPasses[0])");
    s.ok('Parties: a pass row says PO, job and pieces by size',row.includes('PO-120 · Embroidery · S 50, M 50'),row);
  }

  s.section('files');
  {
    const html=read('index.html'),sw=read('sw.js');
    ['vendor-pass','scan-box'].forEach(f=>s.ok(f+'.js: one script tag before the screens that use it, and precached',html.split('/js/'+f+'.js').length===2&&html.indexOf('/js/'+f+'.js')<html.indexOf('/js/ph-mod-cutting.js')&&html.indexOf('/js/'+f+'.js')<html.indexOf('/js/po-entry.js')&&sw.includes("'/js/"+f+".js'")));
  }
  return s;
};
