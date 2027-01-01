/* The cutting screens in the new look (kit screens 'CuttingList', 'CuttingSheet', 'CuttingEntry', task 14, part A): the end of js/ph-mod-cutting.js (_pcuList...) and js/po-entry.js (_pcuKit...) over the
   same in-memory Firestore as the old suites. Off by default; the model says what today's screens say on the same data (the gate, the guide, the sum checks, the totals); every typed value and every press
   changes the same state and calls today's function (save, make live, ask for a variance); the screen only draws. The drawing, the focus and the dialogs: dev/emulator/cutting-screen.js. */
'use strict';
const fs=require('fs'),path=require('path');
const {suite,ROOT}=require('./harness');
const K=require('./po-entry-ui-kit');
const J=JSON.stringify,read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const tick=()=>new Promise(r=>setTimeout(r,20));

module.exports=async function(){
  const s=suite('kit-cutting'),eq=(a,b,n)=>s.eq(n,J(a),J(b)),ok=(v,n,d)=>s.ok(n,!!v,d);
  const L=await import(path.join(ROOT,'ui-kit/src/logic/cutting.js'));
  const entrySrc=read('js/po-entry.js'),listSrc=read('js/ph-mod-cutting.js'),mount=read('js/kit-mount.js'),ui=['CuttingEntry','CuttingSheet','CuttingList','cutting-parts'].map(n=>read('ui-kit/src/screens/po/'+n+'.tsx')).join('\n');
  const po=require('../js/po-entry.js');

  s.section('off by default');
  ok(!/Cutting/.test(mount),'nobody is on a list in js/kit-mount.js');
  eq(po.POE_SIZES,L.SIZES,'the sizes of the screen are the sizes of the cutting entry');
  {const d=await K.boot({});d.open('entry');
   eq(d.a.run('_pcuKitWant()'),false,'no kit on the page: today\'s screen');
   d.a.ctx.kitEnabled=()=>false;d.a.ctx.kitMount=()=>Promise.resolve(true);eq(d.a.run('_pcuKitWant()'),false,'switched off: today\'s screen');
   d.a.ctx.kitEnabled=k=>k==='CuttingEntry';eq(d.a.run('_pcuKitWant()'),true,'switched on by its own key');
   d.a.ctx.kitEnabled=k=>k==='CuttingList';eq(d.a.run('_pcuKitWant()'),false,'the list\'s key does not switch the entry');
   d.a.ctx.kitEnabled=k=>k==='CuttingEntry';d.a.ctx.phI18nUrduOn=()=>true;eq(d.a.run('_pcuKitWant()'),false,'Urdu-first: today\'s screen');
   ok(/kitEnabled\('CuttingEntry'\)/.test(entrySrc)&&/kitEnabled\('CuttingList'\)/.test(listSrc),'the keys are CuttingEntry and CuttingList');}

  s.section('the logic: sum checks, guide, range, buttons');
  {const c=n=>L.sumChip(n);
   eq(c({text:'',q:50}),{tone:'pending',key:'poe.chk_need_split'},'pieces cut, no bundles yet');
   eq(c({text:'',q:null}).tone,'none','nothing typed, nothing to say');
   eq(c({text:'x',bad:true,q:5}).tone,'uncleared','not a bundle list is red');
   eq(c({text:'20 20',sum:40,count:2,q:null}).key,'poe.chk_need_pieces','bundles before pieces');
   eq(c({text:'25 25',sum:50,count:2,q:50}),{tone:'cleared',key:'poe.chk_ok',params:{a:50,b:50,n:2}},'the bundles add up: green');
   eq(c({text:'25',sum:25,count:1,q:50}),{tone:'pending',key:'poe.chk_left',params:{a:25,b:50,d:25}},'fewer: yellow, how many are left');
   eq(c({text:'30 30',sum:60,count:2,q:50}),{tone:'uncleared',key:'poe.chk_over',params:{a:60,b:50,d:10}},'more than were cut: red');
   const f={fabric:{ok:true},weight:{ok:true},pieces:{ok:true},sizes:{ok:false,missing:['M']},bundles:{ok:false},master:{ok:true}};
   eq(L.guideRows(f,0).map(r=>[r.k,r.ok]),[['fabric',true],['weight',true],['pieces',true],['sizes',false],['bundles',false],['master',true]],'six rows in today\'s order');
   eq(L.guideRows(f,0)[3].missing,['M'],'the sizes still missing are named');
   eq(L.guideRows(f,12)[2],{k:'pieces',key:'poe.g_pieces',no:3,ok:false,togo:12,missing:[],tone:'pending'},'a short cut: how many to go');
   eq(L.gateLine({pieces:0,gate:{inside:true}},0),null,'nothing cut: no line');
   eq(L.gateLine({pieces:50,gate:{open:true}},0).kind,'open','a manager opened it');
   eq(L.gateLine({pieces:90,pct:90,gate:{inside:true,min:70,max:130}},0).tone,'cleared','inside: green');
   eq(L.gateLine({pieces:50,ordered:100,pct:50,gate:{inside:false,min:70,max:130}},50),{kind:'part',tone:'pending',key:'poe.part',params:{a:50,b:100,n:50}},'short: yellow, to go');
   eq(L.gateLine({pieces:200,pct:200,gate:{inside:false,min:70,max:130}},0).tone,'uncleared','over: red');
   const base={held:false,dirty:false,complete:true,busy:false,part:0,gate:{inside:true}};
   eq([L.liveState(base).ready,L.liveState(base).help],[true,'poe.live_help'],'ready');
   eq(L.liveState({...base,dirty:true}).help,'poe.why_unsaved','unsaved first');
   eq(L.liveState({...base,held:true,dirty:true}).help,'poe.why_hold','a hold before everything');
   eq(L.liveState({...base,complete:false}).help,'poe.why_incomplete','something missing');
   eq([L.liveState({...base,gate:{inside:false}}).ready,L.liveState({...base,gate:{inside:false}}).ask,L.liveState({...base,gate:{inside:false},part:5}).ask],[false,'poe.ask_variance','poe.ask_short'],'out of the range: the ask is "variance", or "finish short" when pieces are still to cut');
   eq(L.liveState({...base,gate:{inside:false},complete:false}).ask,null,'no ask while something is missing');
   eq(L.liveState({...base,gate:{inside:false,open:true}}).ready,true,'an approved variance goes through');
   eq([L.rollTone('ok'),L.rollTone('warn'),L.rollTone('bad')],['cleared','pending','uncleared'],'green cleared, yellow pending, red uncleared');
   eq([L.rowTone({live:true}),L.rowTone({late:true}),L.rowTone({})],['cleared','uncleared','pending'],'a list row');
   eq([L.rowButton({live:true}).view,L.rowButton({started:true,canEnter:true}).key,L.rowButton({started:true,canEnter:false}).key,L.rowButton({canEnter:true}).primary],['','poe.continue','cutting.sheet',true],'the buttons of today\'s row');
   eq(L.readOnlyKey({canEnter:true}),'poe.ro_phone','a phone');}

  s.section('the model says what today\'s entry screen says');
  const typeOld=(d,id,v)=>{const n=d.dom.find(id);n.value=v;n.oninput();};
  const txt=(d,id)=>d.dom.find(id).textContent;
  const compare=async(name,pre)=>{
    const d=await K.boot({entry:pre&&pre.entry});d.open('entry');
    if(pre&&pre.go)await pre.go(d);
    const vm=d.a.run('JSON.stringify(_pcuKitVm("CuttingEntry"))'),v=JSON.parse(vm),say=(k,p)=>d.a.run('_pcuKitActs.say('+J(k)+','+J(p||{})+')');
    // sum-check chip of every size
    const chips=po.POE_SIZES.map(z=>{const c=L.sumChip(v.sizes.find(x=>x.z===z).n);return say(c.key,c.params);});
    eq(chips,po.POE_SIZES.map(z=>txt(d,'poe-check-'+z)),name+': the sum check of every size');
    // guide
    const rail=d.dom.find('poe-rail'),old=d.dom.all(rail,n=>/poe-check /.test(n.className+' ')).map(n=>/poe-done/.test(n.className));
    eq(L.guideRows(v.fields,v.part).map(r=>r.ok),old,name+': the guide of six');
    // totals and the range
    eq([String(v.T.pieces),txt(d,'poe-total-pieces')],[txt(d,'poe-total-pieces'),txt(d,'poe-total-pieces')],name+': pieces');
    const pc=L.pctLine(v.T);eq(pc.key?say(pc.key,pc.params):'—',txt(d,'poe-total-pct'),name+': the share of the order');
    eq(v.usedText,txt(d,'poe-total-used'),name+': the fabric used');
    const g=L.gateLine(v.T,v.part),railText=rail.textContent;
    ok(!g||railText.includes(say(g.key,g.params)),name+': the line about the range',g&&say(g.key,g.params));
    // the buttons
    const ls=L.liveState({held:v.held,dirty:v.dirty,complete:v.complete,busy:v.busy,part:v.part,gate:v.T.gate}),live=d.dom.find('poe-live-btn');
    eq([!ls.ready,ls.ready?'':true],[!!live.disabled,ls.ready?'':true],name+': Make live may be pressed exactly when today\'s may');
    ok(railText.includes(say(ls.help,{a:v.T.pieces,b:v.T.ordered,n:v.part})),name+': the same reason under it',say(ls.help,{a:v.T.pieces,b:v.T.ordered,n:v.part}));
    eq(!!ls.ask,!!d.dom.all(rail,n=>/poe-req/.test(n.className)&&n.tagName==='BUTTON').length,name+': the ask button is there exactly when today\'s is');
    // facts
    const info=v.info.map(x=>x[0]);ok(info.every(k=>d.host().textContent.includes(k)),name+': every fact of the info card is on today\'s screen',info.join('|'));
    eq(v.rolls.map(r=>[r.code,r.used,r.left]),v.rolls.map(r=>[r.code,d.dom.find('poe-use-'+r.i).value,txt(d,'poe-left-'+r.i)]),name+': used and left per roll');
    return{d,v};
  };
  {const {v}=await compare('a new PO');eq([v.fields.fabric.ok,v.complete,v.T.gate&&v.T.gate.inside],[false,false,true],'(nothing is entered)');}
  {const {v}=await compare('a short cut',{go:async d=>{d.a.run("_poe.w.rolls.push({rollCode:'A1',invKey:'"+K.K1+"',weight:20,useWeight:'20',unit:'kg'})");d.a.run('_poeRender()');typeOld(d,'poe-cut-S','50');typeOld(d,'poe-split-S','25 25');typeOld(d,'poe-split-M','30');}});eq(v.part>0,true,'(the cut is short)');}
  {await compare('a cut over the range',{go:async d=>{typeOld(d,'poe-cut-S','90');typeOld(d,'poe-cut-M','90');typeOld(d,'poe-split-S','90');typeOld(d,'poe-split-M','100');}});}
  {const {v}=await compare('a saved, complete entry',{entry:K.GOOD});eq([v.complete,v.dirty],[true,false],'(complete, saved)');}
  {await compare('a bundle list that is wrong',{entry:K.GOOD,go:async d=>{typeOld(d,'poe-split-S','x y');typeOld(d,'poe-split-M','30 30');}});}

  s.section('typing and pressing change the same state and call today\'s functions');
  {const d=await K.boot({});d.open('entry');
   const act=(n,...a)=>{d.a.ctx.__a=a;return d.a.run('_pcuKitActs.'+n+'(...__a)');};
   act('type',{k:'cut',z:'S'},'50');act('type',{k:'cut',z:'M'},'50');act('type',{k:'split',z:'S'},'25 25');act('type',{k:'split',z:'M'},'30 20');act('type',{k:'master'},'Alam');
   eq([d.a.run('_poe.w.sizes.S'),d.a.run('_poe.w.splitText.M'),d.a.run('_poe.w.master'),d.a.run('_poe.dirty')],['50','30 20','Alam',true],'a typed value lands in the working copy and marks it unsaved');
   d.a.run("_poeAddScanned=_poeAddScanned");d.a.run("_poe.scan='a1'");act('add');
   eq(d.a.run('_poe.w.rolls.map(r=>r.rollCode)'),['A1'],'a roll scanned: today\'s scan, the same list');
   d.a.run("_poe.scan='zz9'");act('add');eq(d.a.run('_poe.msg.key'),'poe.m_scan_none','a code that is not in stock: today\'s error');
   d.a.run("_poe.scan='A1'");act('add');eq(d.a.run('_poe.msg.key'),'poe.m_scan_dup','a roll twice: today\'s error');
   act('pickFabric',K.K2);act('pickRoll','B1',true);act('addPicked');eq(d.a.run('_poe.w.rolls.map(r=>r.rollCode)'),['A1','B1'],'a roll picked from stock');
   act('type',{k:'use',i:1},'999');eq(d.a.run('_poeRollBad(_poe.w.rolls[1])[0]'),'poe.use_big','more than the roll weighs: today\'s message');
   act('type',{k:'use',i:1},'10');act('removeRoll',1);eq(d.a.run('_poe.w.rolls.length'),1,'a roll taken off');
   act('save');await tick();await tick();
   const saved=d.f.store.get('pos/PO-120');
   eq([saved.cutEntry.sizes,saved.cutEntry.split,saved.cutEntry.master,saved.poStatus],[{S:50,M:50},{S:[25,25],M:[30,20]},'Alam','in_production'],'Save went through poeSaveEntry: the same document');
   eq(d.a.run('_poe.dirty'),false,'(and it says saved)');
   eq(d.a.run('_poeEditable()'),true,'(still editable)');
   // make live: the summary is the first step, the hold the second; one transaction as today
   act('type',{k:'use',i:0},'20');act('save');await tick();await tick();
   act('openSummary');eq(d.a.run('_poe.summary'),1,'the summary opens');
   act('closeSummary');eq(d.a.run('_poe.summary'),0,'Back to editing closes it');
   act('openSummary');act('live');await tick();await tick();await tick();
   const lv=d.f.store.get('pos/PO-120');eq([lv.currentStage,!!lv.cutEntry.committedAt,!!lv.cutEntry.passId],['qc',true,true],'the hold went through poeMakeLive: live, gate pass minted');
   eq(d.a.run('_poe.view'),'done','today\'s finished page follows');}

  s.section('the ask for a short cut and the manager\'s approval stay as today');
  {const d=await K.boot({entry:{sizes:{S:'20',M:'20'},split:{S:[20],M:[20]},master:'Alam',rolls:[K.GOOD.rolls[0]]}});d.open('entry');
   const vm=()=>JSON.parse(d.a.run('JSON.stringify(_pcuKitVm("CuttingEntry"))'));
   const v=vm();eq([v.part,L.liveState({held:v.held,dirty:v.dirty,complete:v.complete,busy:v.busy,part:v.part,gate:v.T.gate}).ask],[60,'poe.ask_short'],'40 of 100: "Ask for approval to finish short"');
   d.a.run('_pcuKitActs.ask()');await tick();await tick();
   const notes=[...d.f.store.keys()].filter(k=>/^hrm_notifications\/poe_var_PO-120_/.test(k));
   eq(notes.map(k=>/PO-120_(\w+)_/.exec(k)[1]).sort(),['afnan','ammar','mustafa'],'a bell row to each manager, by poeRequestVariance');
   eq(d.a.run('_poe.variance'),true,'and the button is off after');
   const m=await K.boot({who:'mustafa',entry:{sizes:{S:'20'},split:{S:[20]},master:'A',rolls:[K.GOOD.rolls[0]]}});m.open('entry');
   const mv=JSON.parse(m.a.run('JSON.stringify(_pcuKitVm("CuttingEntry"))'));
   eq([mv.edit,!!mv.mgr&&mv.mgr.btn],[false,'Approve this cut quantity'],'a manager sees the note and "Approve this cut quantity", never the entry');
   m.a.run("window.poCutOverride=(id,why)=>{window.__ov=[id,why];return Promise.resolve();};_poCutCanOverride=()=>true");
   m.a.run("_pcuKitActs.approve('count was right')");eq(m.a.run('window.__ov'),['PO-120','count was right'],'the approval is today\'s poCutOverride');}

  s.section('a phone: read-only');
  {const d=await K.boot({ua:K.PHONE,width:360});d.open('entry');
   const v=JSON.parse(d.a.run('JSON.stringify(_pcuKitVm("CuttingEntry"))'));
   eq([v.edit,L.readOnlyKey(v.ro),d.a.run("_pcuKitActs.say('poe.ro_phone')")],[false,'poe.ro_phone','Data entry is done on a PC. On a phone this PO is read-only.'],'Kashif on a phone: the words of today');
   ok(/!s\.edit|s\.edit \?/.test(ui),'the screen draws no box and no button of the entry when it is read-only');}

  s.section('the kit on: mounted once, drawn from the model, and today\'s screen when it fails');
  {const d=await K.boot({}),calls=[];
   Object.assign(d.a.ctx,{kitEnabled:k=>k==='CuttingEntry',kitMount:(h,n,p,fb,key)=>{calls.push({n,p,fb,key});return Promise.resolve(true);},kitUnmount:()=>{calls.push('unmount');}});
   d.open('sheet');
   eq([calls.length,calls[0].n,calls[0].key],[1,'CuttingSheet','CuttingEntry'],'the PO page is the sheet screen under the entry key');
   const snap=()=>calls[calls.length-1].p.store.get();
   ok(snap().sheet&&snap().bar.start&&snap().bar.start.label==='Start entering the cut','"Start entering the cut" is on it',J(snap().bar));
   d.a.run('_poeGo("entry")');
   eq(calls.filter(c=>c.n).map(c=>c.n),['CuttingSheet','CuttingEntry'],'going to the entry mounts the entry screen (and takes the sheet away)');
   ok(calls.includes('unmount'),'(the sheet screen was unmounted)');
   const e=calls[calls.length-1],before=e.p.store.get();let heard=0;e.p.store.subscribe(()=>heard++);
   e.p.actions.type({k:'cut',z:'S'},'7');
   ok(heard>0&&e.p.store.get()!==before&&e.p.store.get().sizes.find(x=>x.z==='S').cut==='7','a typed number changes the model and tells the screen');
   d.a.run('_poeGo("entry")');eq(calls.filter(c=>c.n).length,2,'drawing again does not mount again');
   e.fb();
   eq([d.a.run('_pcuKitFell'),d.a.run('_pcuKit'),!!d.dom.find('poe-cut-S')],[true,null,true],'the kit failed: today\'s screen is drawn, with what was typed');
   eq(d.dom.find('poe-cut-S').value,'7','(the typed number is still there)');
   d.a.run('poeClose()');eq(d.a.run('_pcuKitFell'),false,'leaving the PO forgets the failure');}

  s.section('the list says what today\'s list says');
  {const d=await K.boot({po:null,extra:['js/ph-mod-cutting.js']}),T=Date.UTC(2026,11,10),D=86400000;
   const draft=(id,x)=>K.po2(Object.assign({id,ts:T},x)),live=(id,at,x)=>K.po2(Object.assign({id,poStatus:'in_production',currentStage:'qc',cutAt:new Date(at).toISOString(),liveAt:at,cutQty:{S:40,M:41},cutEntry:{rev:1,sizes:{S:40,M:41}}},x));
   [draft('PO-130',{ts:T+3*D,jobs:[{kind:'printing',vendor:'Ali Prints'}]}),draft('PO-132',{ts:T+5*D,priority:'urgent'}),draft('PO-131',{poStatus:'in_production',currentStage:'cutting',entryStartedAt:T,cutEntry:{rev:1,sizes:{S:10}}}),live('PO-120',T),live('PO-121',T+D)].forEach(r=>{d.f.put('pos/'+r.id,r);d.a.ctx.allPOs.push(Object.assign(JSON.parse(J(r)),{fbKey:r.id}));});
   d.a.run('_plibImg=u=>u||"";_posLoadAt=Date.now();_posLoadFailed=[];');
   d.a.run("phkRender(document.getElementById('main-content'))");await tick();
   const vm=JSON.parse(d.a.run('JSON.stringify(_pcuListVm())')),old=d.dom.all(d.host(),n=>n.tagName==='LI').map(n=>n.textContent);
   eq([vm.todo.rows.map(r=>r.id),vm.cut.rows.map(r=>r.id)],[['PO-131','PO-132','PO-130'],['PO-121','PO-120']],'the same POs in the same order: started, urgent, the rest; the cut ones newest first');
   eq([vm.todo.title,vm.cut.title],['To cut · 3','Cut · 2'],'the headings');
   ok(vm.todo.rows.every(r=>old.some(t=>t.includes(r.id)&&t.includes(r.state)&&t.includes(r.btn.text))),'every row says today\'s state and has today\'s button',J(vm.todo.rows.map(r=>[r.state,r.btn.text])));
   eq(vm.todo.rows.map(r=>r.btn.text),['Continue','Open sheet','Open sheet'],'Continue for the started one');
   eq(vm.todo.rows.map(r=>L.rowTone(r)),vm.todo.rows.map(r=>r.late?'uncleared':'pending'),'late is red, waiting and started are yellow');
   eq([vm.todo.rows[1].urgent,vm.todo.rows[2].jobs],['Urgent',['Printing · Ali Prints']],'urgent and the outside work');
   // the kit on: one screen, today's functions behind it
   const calls=[];Object.assign(d.a.ctx,{kitEnabled:k=>k==='CuttingList',kitMount:(h,n,p,fb,key)=>{calls.push({n,p,fb,key});return Promise.resolve(true);},kitUnmount:()=>{calls.push('unmount');}});
   d.a.run("phkRender(document.getElementById('main-content'))");
   eq([calls.length,calls[0].n,calls[0].key],[1,'CuttingList','CuttingList'],'mounted once, under its own key');
   const A=calls[0].p.actions;A.open('PO-130','sheet');eq([d.a.run('_phk.open'),d.a.run('_phk.view')],['PO-130','sheet'],'a row opens the PO page through phkOpen');
   ok(calls.includes('unmount'),'(the list screen was unmounted when a PO opened)');
   d.a.run('_phkBack=_phkBack;_phkLists()');
   calls[0].fb();eq([d.a.run('_pcuListFell'),d.a.run('_pcuList')],[true,null],'the list screen failed: today\'s list is drawn');}

  s.section('the screens only draw');
  {const acts=[...entrySrc.matchAll(/^  (\w+):function/gm)].map(m=>m[1]);
   const used=new Set([...ui.matchAll(/\ba\.(\w+)\b/g)].map(m=>m[1]));
   const known=new Set([...acts,'say','back','go','print','showNewest','keepUse','keepDrop','work','open','scanInput','scanKey','scanBlur','refresh','older','openOld']);
   eq([...used].filter(k=>!known.has(k)&&!new RegExp('\\b'+k+':').test(listSrc)),[],'every action the screens use exists in js/po-entry.js or js/ph-mod-cutting.js');
   ok(![ui].some(t=>/\b(fetch|localStorage|window\.|firebase|runTransaction|setDoc|getDoc|document\.)/.test(t.replace(/^\s*\/\/.*$/gm,''))),'no reading, writing or globals in the screens');
   ok(!/#[0-9a-f]{3,8}\b|\b(?:alert|confirm|prompt)\(|box-shadow|rounded-\[/i.test(ui.replace(/^\s*\/\/.*$/gm,'')),'no colour of its own, no shadow or radius of its own, no browser dialog');
   ok(/HoldToConfirmButton/.test(ui)&&/AlertDialog/.test(ui),'going live asks with the shared hold-to-confirm');
   ok(/'Yes, make it live\. This cannot be undone\.'/.test(ui),'the words of the confirmation');
   ok(!/Decline|trims|Trims/.test(ui),'nothing that is not on today\'s screens: no Decline, no trims warning');
   const imp=[...ui.matchAll(/from '(@\/[^']+)'/g)].map(m=>m[1]);ok(imp.every(i=>/^@\/(components|lib|logic|screens\/po)\//.test(i)),'only the kit\'s parts and its own files are imported',imp.join());
   ok(!/export function (rowTone|sumChip)/.test(ui),'no rule inside the screens');
   ok(!/\bPO_ENTRY\b|uzaib|kashif|afnan|ammar|mustafa/i.test((read('ui-kit/src/logic/cutting.js')+ui).replace(/^\s*\/\/.*$/gm,'')),'no login or person\'s name in the logic or the screens');}
  return s;
};
