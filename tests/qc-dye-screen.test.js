/* tests/qc-dye-screen.test.js: js/qc-dye.js (the Garment dye tab, the scan box, "Count this batch") driven through the REAL screen and writers over tests/qc-dye-kit.js with tests/ph-dom.js as the
   document, the QC check sheet through the REAL print engine, and the words of the PO Registry. Geometry and colours are looked at in a browser, not here. */
'use strict';
const fs=require('fs'),path=require('path');
const {suite,loadApp,ROOT}=require('./harness');
const {world,person,PO,domkit,J}=require('./qc-dye-kit');
const Q=require('../js/qc-steps.js');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8'),sleep=n=>new Promise(r=>setTimeout(r,n||30));

async function page(S,u,store){
  store=store||{};const d=await person(S,u),c=d.app.ctx;c.localStorage={getItem:k=>k in store?store[k]:null,setItem(k,v){store[k]=String(v);},removeItem(k){delete store[k];}};
  const dom=domkit.install(c);d.app.run("phI18nSetLang('en');currentPage='qc-dept';_gppPassState=()=>({ok:true});phqcLoadPos=async()=>({state:'ok',rows:allPOs});_qcd.pos={state:'ok',rows:allPOs};povPapers=()=>[];_gpeNotify=async(l,m)=>{(globalThis.__told=globalThis.__told||[]).push({l,m});};");
  const all=f=>dom.all(dom.body,f),P={d,dom,store,run:x=>d.app.run(x),txt:()=>dom.body.textContent,act:a=>all(n=>n.getAttribute&&n.getAttribute('data-qdy')===a)[0]||null,
    async press(a){const b=P.act(a);if(!b)throw new Error('no button '+a+' in '+P.txt().slice(0,300));dom.click(b);await sleep();await sleep();},type(id,v){const n=c.document.getElementById(id);if(!n)throw new Error('no box '+id);n.value=v;dom.dispatch(n,'input');},
    async tab(){d.app.run("_qcd.detail='';_qcd.tab='dye';qcdRenderPage(document.getElementById('main-content'))");await sleep();},async fresh(){await d.sync();d.app.run('_qcd.pos={state:"ok",rows:allPOs};qdyPaint()');}};
  return P;
}
module.exports=async function(){
  const s=suite('qc-dye-screen');
  s.section('the page');
  {
    const html=read('index.html'),sw=read('sw.js');
    s.ok('both files are on the page, in order, and precached; the Studio colours too',html.indexOf('/js/vendor-pass.js')<html.indexOf('/js/qc-steps.js')&&html.indexOf('/js/qc-steps.js')<html.indexOf('/js/production.js')&&html.indexOf('/js/qc-dept.js')<html.indexOf('/js/qc-dye.js')&&['/js/qc-steps.js','/js/qc-dye.js','/css/grvy-studio.css'].every(f=>sw.includes("'"+f+"'")&&html.includes('"'+f+'?v=')));
    const css=read('css/main.css'),b=css.slice(css.indexOf('/* qc-dye START'),css.indexOf('/* qc-dye END'));
    s.ok('its colours are the Studio variables, no hex of its own',b.length>500&&!/#[0-9a-f]{3,8}\b(?!-content)/i.test(b.replace(/#main-content/g,'')));
    s.ok('typed text never goes in as HTML',!/innerHTML|insertAdjacentHTML/.test(read('js/qc-dye.js')));
  }
  s.section('the PO page: the same rule for the gate pass');
  {
    const S=world(),p=await page(S,'haris');p.run("povPapers=(po,l,k)=>[null,{job:{kind:'dye',label:'Garment dye',vendor:'Febknit'},pass:undefined,due:{max:100},mine:k.includes('dye')}];gpnStatus=()=>({label:''});");
    const btn=()=>p.dom.all(p.run("_qcdVendorCard(allPOs.find(x=>x.id==='"+PO+"'))"),n=>n.tagName==='BUTTON').map(b=>b.textContent).join();
    await p.d.lot({S:80,M:20});await p.d.sync();s.eq('no gate pass button while the lot is not full: it leads to the tab',btn(),'Open in Garment dye');
    await p.d.lot({M:60,L:40});await p.d.sync();s.eq('a full lot can go from there too',btn(),'Make gate pass for Febknit');
    s.eq('the B-Stock tab counts the POs with pieces to box, before the boxes are read and after',J([p.run('_bstockLoaded=false;allPOs[0].qcDispositions=[{id:"b",size:"S",kind:"bstock",qty:3,ts:"2026-12-16T05:00:00Z"}];_qcdTabCount("bstock")'),p.run('_bstockLoaded=true;_qcdTabCount("bstock")'),p.run('_bstockLoaded=false;allPOs[0].bsBoxed={S:3};_qcdTabCount("bstock")')]),'[1,1,0]');
  }
  s.section('from the first count to the sorting, on the screen');
  {
    const S=world(),p=await page(S,'haris'),sel=()=>p.run("qdyOpen('"+PO+"')");
    await p.tab();s.ok('the tab lists the PO',/PO-501/.test(p.txt())&&!!p.act('open-'+PO));sel();
    s.ok('ten steps, and what stitching sent with its difference open',p.dom.all(p.dom.body,n=>n.tagName==='OL').length===1&&/From stitching/.test(p.txt())&&/Not counted yet/.test(p.txt()));
    await p.press('batch-ST-1');s.ok('"Count this batch" opens the receive sheet filled with what stitching said',p.d.app.ctx.document.getElementById('qdy-b-S').value==='80'&&p.d.app.ctx.document.getElementById('qdy-b-M').value==='20');
    p.type('qdy-b-M','19');s.ok('the difference is said while typing',/99 counted\. 1 fewer than stitching said/.test(p.txt()));
    const b=p.act('batch-save');p.dom.click(b);p.dom.click(b);await sleep(120);
    s.ok('two quick presses: one receipt with its link',S.colKeys('po_qc_lots').length===1&&S.get('pos/'+PO).qcLog.length===1&&S.get('pos/'+PO).qcLog[0].stitchIds[0]==='ST-1',p.txt().slice(0,400));
    await p.d.lot({M:61,L:40},['ST-2']);await p.d.sync();await p.tab();sel();await p.fresh();
    s.ok('the lot is full: make the gate pass',/The lot is full/.test(p.txt())&&!!p.act('pass')&&!p.act('lotdone'),p.txt().slice(0,500));
    const r=await p.d.makePass({S:'80',M:'80',L:'40'});await p.fresh();
    s.ok('with the dyer: count, print and a late piece only if there is one',!!p.act('back-in')&&!!p.act('print-back')&&!p.act('late')&&!p.act('close'));
    await p.press('back-in');p.type('qdy-i-g-S','70');p.type('qdy-i-b-S','1');await p.press('save');
    s.ok('a damaged piece needs its fault',/what is wrong/i.test(p.txt())&&!S.colKeys('returns').length);
    p.type('qdy-i-fault','<b>Hole</b>');const keep=p.store['groovy-qcs-draft:haris']||'';s.ok('what is typed stays on this device',/"g-S":"70"/.test(keep));
    p.d.offline(true);await p.press('save');s.ok('no internet: nothing saved, the numbers stay',/No internet/.test(p.txt())&&p.d.app.ctx.document.getElementById('qdy-i-g-S').value==='70'&&!S.colKeys('returns').length);p.d.offline(false);
    const id=p.run('_qdy.form.id'),q=await page(S,'haris',p.store);await q.tab();q.run("qdyOpen('"+PO+"')");await q.press('back-in');
    s.ok('after a reload the form comes back with the numbers and the same id',q.d.app.ctx.document.getElementById('qdy-i-g-S').value==='70'&&q.run('_qdy.form.id')===id&&/not saved yet/.test(q.txt()));
    await p.press('save');await sleep(80);await p.fresh();
    s.ok('saved: 71 on the pass, one line on the PO',S.get('gatepasses/'+r.pass.id).returnedQty===71&&S.get('pos/'+PO).qcLog.filter(x=>x.what==='dyeback').length===1&&/71 of 200 back/.test(p.txt()),p.txt().slice(0,500));
    await q.press('save');await sleep(80);s.ok('the other tab sends the same form: nothing twice',S.get('gatepasses/'+r.pass.id).returnedQty===71&&S.colKeys('returns').length===1);
    s.ok('the fault is text on the screen',/\(B hole \/b\)/.test(p.txt()));
    await p.press('miss');p.type('qdy-i-qty','129');await p.press('save');await sleep(80);await p.fresh();
    s.ok('missing pieces: the three managers are told once',p.run('__told.length')===1&&J(p.run('__told[0].l'))==='["afnan","ammar","mustafa"]'&&/129 missing/.test(p.txt()));
    const m=await page(S,'mustafa');await m.tab();m.run("qdyOpen('"+PO+"')");s.ok('a manager can close the pass short here, QC cannot',!!m.act('close')&&!p.act('close'));
    await m.press('close');p.d.app.ctx;m.type('qdy-i-why','lost at the dyer');await m.press('save');await sleep(120);await m.fresh();
    s.ok('closed short',S.get('gatepasses/'+r.pass.id).closedShort===true&&/129 lost at Febknit \(GP-951\)/.test(m.txt()),m.txt().slice(0,600));
    await p.fresh();await p.press('route-labels');await p.fresh();await p.press('after');p.type('qdy-i-n-S','70');await p.press('save');await sleep(80);await p.fresh();
    s.ok('counted again: they can be sorted',!!p.act('sort')&&/Counted again: S 70/.test(p.txt()),p.txt().slice(0,700));
    p.run("qdyOpenForm('undo',{},{key:'x',undo:"+J(S.get('pos/'+PO).qcLog.find(x=>x.what==='after').id)+",says:'x'})");p.type('qdy-i-why','wrong');await p.press('save');await sleep(80);await p.fresh();
    s.ok('taken back: the line stays, marked',/taken back/.test(p.txt())&&S.get('pos/'+PO).qcLog.some(x=>x.what==='undo')&&S.get('pos/'+PO).qcLog.some(x=>x.what==='after')&&!p.act('sort'));
  }
  s.section('the test login, the scan box, the check sheet, the PO Registry');
  {
    const S=world(),p=await page(S,'claude');await p.tab();p.run("qdyOpen('"+PO+"')");
    s.ok('the test login sees the tab and has nothing that writes',/View only/.test(p.txt())&&/PO-501/.test(p.txt())&&!['count','lotdone','pass','batch-ST-1','mended','save'].some(a=>p.act(a))&&!!p.act('print-ST-1'));
    const h=await page(S,'haris');await h.tab();
    s.eq('scan: the bare number, an unknown PO',J([h.run("qdyScan('501')"),h.run('_qdy.sel'),h.run("qdyScan('PO-999')")]),J(['',PO,'PO-999 was not found.']));
    h.run("_qcd.tab='live';_qcd.detail=''");s.eq('scan from Live POs opens the receiving of the PO',J([h.run("qdyScan('po-501')"),h.run('_qcd.detail')]),J(['',PO]));
    const po=S.get('pos/'+PO),sh=Q.qcsSheet(po,'batch',Q.qcsBatches(po)[1],{faults:['Hole','Open seam'],sentOn:'16 Dec',by:'Haris'}),bk=Q.qcsSheet(po,'back',{id:'GP-1',dest:'Febknit',purpose:'Garment dye',items:[{size:'S',units:80}]},{});
    s.eq('the sheet: sizes and counts of the batch',J([sh.rows,sh.total,sh.tail]),J([[{size:'M',sent:'60'},{size:'L',sent:'40'}],'100',['Repair','B-stock']]));
    s.eq('from a vendor: shade, damaged, missing',J([bk.tail,bk.total]),J([['Wrong shade','Damaged','Missing'],'80']));
    const pe=loadApp({files:['js/print-engine.js']}),src=read('js/print-engine.js');s.ok('the engine knows the sheet',/'qc-check'/.test(src)&&/_renderQcCheck/.test(src)&&!!pe);
    const fn=src.slice(src.indexOf('_renderQcCheck'));const body=fn.slice(0,fn.search(/\n(?:async )?function |\nconst /));s.ok('no money word on the sheet',!/cost|price|rate\b/i.test(body));
    const R=loadApp({files:['js/ph-core.js','js/po-flow.js','js/vendor-pass.js','js/qc-steps.js','js/stitch-core.js','js/po-registry.js'],globals:{Date,_porNum:n=>String(n)}});
    const f={live:true,flow:{},fabric:{state:'ok'},qc:{rec:10,cut:12},out:[],po:{id:'PO-1',flow:2,poStatus:'in_production',currentStage:'qc',cutQty:{S:12},work:{dye:{vendor:'Febknit'}},packingReceipts:[{receiptId:'R',size:'S',qty:10,ts:'2026-12-20'}],stitch:[{id:'A',what:'out',sizes:{S:12},at:1}],qcLog:[{id:'1',what:'batch',lotId:'R',stitchIds:['A']}]}};R.ctx.__f=f;
    s.eq('the Registry: the shortfall beside "QC has"',R.run('_porQcOf(__f)'),'QC has 10 of 12, 2 short');
    s.ok('and the step of the garment dye',/^Garment dye, step 4 of 10: Can go forward/.test(R.run('_porDyeText(__f)')),R.run('_porDyeText(__f)'));
    f.po.work={};s.eq('none for a PO without it',R.run('_porDyeText(__f)'),'');
    f.po.flow=undefined;f.flow=null;s.eq('an old-style PO reads as before',R.run('_porQcOf(__f)'),'QC has 10 of 12');
  }
  return s;
};
