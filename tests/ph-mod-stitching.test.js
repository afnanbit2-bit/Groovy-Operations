/* tests/ph-mod-stitching.test.js: the Stitching tab (js/ph-mod-stitching.js) over tests/ph-dom.js: the sub-tabs, a row, the scan box, receiving, finishing, stopping, taking back, who sees buttons,
   and that text of a PO is never read as HTML. Not proven here: a real scanner, Enter from box to box, the look (the test copy was walked in Chromium for those). */
'use strict';
const fs=require('fs'),path=require('path');
const {suite,ROOT}=require('./harness');
const {kit,live,pass,back,ev,T,DAY,J}=require('./stitch-kit');
const {toHtml}=require('./ph-dom');
const tick=()=>new Promise(r=>setTimeout(r,20));

module.exports=async function(){
  const s=suite('ph-mod-stitching');
  async function screen(pos,o){
    const d=await kit(pos,o),a=d.a;
    a.run("phsRender(document.getElementById('main-content'))");await tick();
    d.txt=()=>d.dom.find('phs-body').textContent;d.said=()=>d.dom.find('phs-said').textContent;
    d.btn=t=>d.dom.all(d.host(),n=>n.tagName==='BUTTON'&&(t instanceof RegExp?t.test(n.textContent):n.textContent===t));
    d.press=async t=>{const b=d.btn(t)[0];if(!b)throw new Error('no button '+t);d.dom.click(b);await tick();};
    d.type=(id,v)=>{const b=d.dom.find(id);b.value=v;b.oninput();};
    d.go=async v=>{const b=d.dom.find('phs-scan');b.value=v;b.oninput();b.onkeydown({key:'Enter',preventDefault(){}});await tick();return a.run('_phs.open')||d.said();};
    d.log=id=>d.f.store.get('pos/'+id).stitch||[];
    return d;
  }
  const PR={jobs:[{kind:'printing',vendor:'Asghar Printing'}]},DYE={work:{dye:true}};

  s.section('the lists');
  {
    const all=[live('PO-130'),live('PO-131',{priority:'urgent',stitch:[ev('in','sew',{S:60}),ev('stop','sew',null,{why:'machine'})]}),live('PO-132',PR),live('PO-133',DYE),live('PO-134',{flow:undefined}),
      live('PO-135',{qcDispositions:[{id:'a',kind:'rafu',size:'S',qty:4,ts:T}],packingReceipts:[{receiptId:'r',size:'S',qty:60,ts:T,by:'faizan'}]})];
    const d=await screen(all,{passes:[pass('G1','PO-132','Printing'),pass('G2','PO-133','Garment dye',Object.assign({dest:'Febknit'},back()))]});
    s.eq('four sub-tabs with their counts',J(d.dom.byClass(d.host(),'phs-tog').map(b=>b.textContent)),J(['To sew3','Labels1','Repairs1','Output']));
    const row=id=>d.dom.all(d.host(),n=>n.tagName==='LI'&&n.textContent.includes(id)).map(n=>n.textContent)[0]||'';
    s.ok('a row: urgent, the reason of the stop, the numbers, the days',/Stopped: Machine down/.test(row('PO-131'))&&/Urgent/.test(row('PO-131'))&&/60 short/.test(row('PO-131'))&&/120Sent here60Received0Finished60Still sewing/.test(row('PO-131'))&&/Since today/.test(row('PO-131'))&&/10 days here/.test(row('PO-130')),row('PO-131'));
    s.ok('at a vendor: under "Not here yet", with where it is',/Not here yet \(1\)/.test(d.txt())&&/120 still at Asghar Printing \(Printing\)/.test(row('PO-132')),row('PO-132'));
    s.ok('an old-style PO and one QC counted are not in it',!/PO-134|PO-135/.test(d.txt()));
    await d.press(/^Labels/);s.ok('Labels: the garment dye PO',/PO-133/.test(d.txt())&&!/PO-130/.test(d.txt())&&/Still here/.test(d.txt())&&!/Still sewing/.test(d.txt()));
    await d.press(/^Repairs/);s.ok('Repairs: what QC marked, and that QC writes the return',/PO-135Rafu/.test(d.txt())&&/QC writes/.test(d.txt()),d.txt());
    d.a.run("allPOs.forEach(p=>(p.stitch||[]).forEach(e=>{e.day=porDay(Date.now());}))");await d.press('Output');
    s.ok('Output: today, by day and by PO',/60/.test(d.txt())&&/PO-131/.test(d.txt()),d.txt());
    await d.press('Choose dates');s.ok('any two dates',!!d.dom.find('phs-from')&&!!d.dom.find('phs-to'));
    s.ok('only the marks were read',d.f.st.reads.every(k=>/po_marks/.test(k)),d.f.st.reads.join());
  }

  s.section('the scan box');
  {
    const d=await screen([live('PO-130'),live('PO-131',{name:'Blue Shirt'}),live('PO-134',{flow:undefined}),live('PO-136',{poStatus:'cancelled'}),live('PO-137',PR)]);
    s.eq('a PO number opens it',await d.go('PO-130'),'PO-130');
    s.eq('the box is still there, and the next scan opens the next PO',await d.go('131'),'PO-131');
    s.eq('one that has not come opens too',await d.go('PO-137'),'PO-137');
    d.a.run('_phsBack()');
    s.eq('a word that fits one PO opens it',await d.go('blue'),'PO-131');d.a.run('_phsBack()');
    s.ok('unknown, old, cancelled: said in words',/No PO fits PO-999/.test(await d.go('PO-999'))&&/made the old way/.test(await d.go('PO-134'))&&/cancelled/.test(await d.go('PO-136')));
    s.eq('an old one leads to its page',d.btn('Open the PO page').length+(await d.go('PO-134'),d.btn('Open the PO page').length),1);
    d.f.put('pos/PO-140',live('PO-140'));s.eq('a PO made after this page loaded is read',await d.go('PO-140'),'PO-140');
  }

  s.section('a scan reads that PO and its gate passes again');
  {
    const d=await screen([live('PO-132',PR),live('PO-130')],{passes:[pass('G1','PO-132','Printing')]});d.f.put('gatepasses/G1',pass('G1','PO-132','Printing',back()));
    d.f.st.reads.length=0;await d.go('PO-132');await tick();
    s.ok('what came back since is there',d.dom.find('phs-in-S').value==='60'&&/120 sent here/.test(d.txt()),d.txt());
    s.eq('one PO and its passes, nothing else',J(d.f.st.reads),'["getDoc pos/PO-132","getDocs gatepasses where"]');
    const e=live('PO-130',{stitch:[ev('in','sew',{S:20},{byName:'Mustafa'})]});d.f.put('pos/PO-130',e);
    d.a.ctx.__live=d.f.api.getDoc;d.a.run('var __let;getDoc=async r=>{await new Promise(x=>{__let=x;});return __live(r);}');await d.go('PO-130');
    s.ok('shown at once from memory',d.a.run('_phs.open')==='PO-130'&&d.dom.find('phs-in-S').value==='60');
    d.type('phs-in-S','33');d.a.run('__let()');await tick();
    s.ok('the answer comes: the new numbers, and the typed ones stay',/Received 20: S 20/.test(d.txt())&&d.dom.find('phs-in-S').value==='33',d.txt());
    const q=await screen([live('PO-130',{cutAt:null,cutEntry:null})]);q.f.put('pos/PO-130',live('PO-130'));
    s.eq('a draft in memory that was cut meanwhile opens',await q.go('PO-130'),'PO-130');
    const o=await screen([live('PO-130')]);o.f.st.offline=true;s.eq('no internet: from memory',await o.go('PO-130'),'PO-130');
  }

  s.section('one PO: received, finished, stopped, taken back');
  {
    const d=await screen([live('PO-130')]);await d.go('PO-130');
    s.eq('the boxes are filled with what can come',J(['S','M'].map(z=>d.dom.find('phs-in-'+z).value)),'["60","60"]');
    s.ok('nothing can be finished before it is received',!d.dom.find('phs-out-S')&&/First write what you received/.test(d.txt()));
    d.type('phs-in-M','58');s.eq('the button says the sum',d.btn(/^Received: /)[0].textContent,'Received: 118');
    d.a.run('phsRender(_phs.host)');s.eq('typed numbers are still there after a new drawing',d.dom.find('phs-in-M').value,'58');
    await d.press('Received: 118');
    s.eq('saved',J([d.log('PO-130').map(e=>[e.what,e.sizes]),d.said()]),J([[['in',{S:60,M:58}]],'Saved.']));
    s.ok('the difference is shown at once',/2 short/.test(d.txt()));
    d.type('phs-out-S','30');d.type('phs-bad-S','2');await d.press('Finished, to QC: 32');
    s.eq('a batch with damaged ones',J([d.log('PO-130')[1].sizes,d.log('PO-130')[1].bad]),'[{"S":30},{"S":2}]');
    s.eq('its boxes are empty again',d.dom.find('phs-out-S').value+d.dom.find('phs-bad-S').value,'');
    d.type('phs-out-S','abc');s.eq('a word is no number',d.btn(/^Finished, to QC: /)[0].textContent,'Finished, to QC: ?');
    await d.press('Finished, to QC: ?');s.ok('it says so and saves nothing',/whole numbers/.test(d.said())&&d.log('PO-130').length===2);
    d.type('phs-out-S','99');await d.press('Finished, to QC: 99');s.ok('more than is being sewn is refused, the typed number stays',/only 28 are still here/.test(d.said())&&d.dom.find('phs-out-S').value==='99',d.said());
    d.type('phs-in-M','5');await d.press('Received: 5');s.ok('more than came: asked',/123 received, but only 120 were sent here/.test(d.said())&&d.log('PO-130').length===2,d.said());
    await d.press('Yes, save it');s.eq('after the yes',d.log('PO-130')[2].extra,true);
    await d.press('Work stopped');await d.press('Trims missing');s.ok('stopped, with the reason',d.log('PO-130')[3].why==='trims'&&/Stopped: Trims missing/.test(d.txt()));
    await d.press('Work goes on');s.ok('goes on',!/Stopped:/.test(d.txt())&&d.log('PO-130')[4].what==='go');
    await d.press('Work stopped');d.dom.find('phs-why').value='needle broke';await d.press('Save this reason');s.eq('a typed reason',d.log('PO-130')[5].why,'needle broke');
    await d.press('Take back');d.dom.find('phs-undo').value='';await d.press('Take back');s.ok('taking back wants a reason',/Write the reason/.test(d.said())&&d.log('PO-130').length===6);
    d.dom.find('phs-undo').value='wrong size';await d.press('Take back');s.ok('then it is taken back, and both stay in the log',d.log('PO-130')[6].what==='undo'&&/Taken back/.test(d.txt()));
    let printed='';d.a.ctx.window.generatePOPdf=k=>{printed=k;};await d.press('Print final PO');s.eq('the print of the final PO',printed,'PO-130');
  }

  s.section('no internet');
  {
    const d=await screen([live('PO-130')]);await d.go('PO-130');d.f.st.offline=true;await d.press('Received: 120');
    s.ok('it says that it is not saved yet, and where it waits',/not saved yet/i.test(d.said())&&/Not sent yet/.test(d.txt())&&!/Saved\./.test(d.said())&&!d.log('PO-130').length,d.said());
    d.f.st.offline=false;await d.press('Send now');s.ok('sent by hand: the notice goes',d.log('PO-130').length===1&&!/waiting on this device/.test(d.said()),d.said());
  }

  {
    const d=await screen([live('PO-132',PR)]);d.a.run("_posLoadFailed=['gatepasses']");await d.go('PO-132');d.type('phs-in-S','60');await d.press('Received: 60');
    s.ok('gate passes unread: it waits and says so, not "no internet"',/gate passes are not read yet/.test(d.said())&&!/No internet/.test(d.said())&&!d.log('PO-132').length&&d.call('stcWaiting').length===1,d.said());
    const e=await screen([live('PO-130')]);await e.go('PO-130');e.a.run("runTransaction=async()=>{throw Object.assign(new Error('Quota exceeded'),{code:'resource-exhausted'});}");await e.press('Received: 120');
    s.ok('a server error: its reason, once, with Save it again',/PO-130 was not saved/.test(e.said())&&e.said().split('Quota exceeded').length===2&&!/No internet/.test(e.said())&&e.btn('Save it again').length===1,e.said());
  }

  s.section('who, and text that is no HTML');
  {
    for(const who of['waqas','mustafa','faizan']){
      const d=await screen([live('PO-130',{stitch:[ev('in','sew',{S:60,M:60})]})],{who}),can=who!=='faizan';await d.go('PO-130');
      s.eq(who+(can?' has the buttons':' only looks'),J([!!d.dom.find('phs-out-S'),d.btn('Take back').length,d.btn('Work stopped').length,d.btn('Print final PO').length]),J(can?[true,1,1,1]:[false,0,0,1]));
      s.eq(who+': no cost anywhere',/Rs|PKR|cost/i.test(d.host().textContent),false);
    }
    const x='<img src=x onerror=alert(1)>',d=await screen([live('PO-130',{name:x,colour:x,priority:'urgent',stitch:[ev('stop','sew',null,{why:x,byName:x})]})]);
    s.ok('in the list',!toHtml(d.host()).includes('<img src=x'));await d.go('PO-130');
    s.ok('and on the PO: it is text',!toHtml(d.host()).includes('<img src=x')&&d.txt().includes(x));
  }

  s.section('words and wiring');
  {
    const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8'),d=await kit([]),src=['js/ph-mod-stitching.js','js/stitch-core.js','js/stitch-save.js'].map(read).join('\n'),has=k=>d.call('phI18nHas',k);
    const T=JSON.parse(d.a.run('JSON.stringify(Object.keys(PH_I18N_STR).filter(k=>/^stc\\./.test(k)).map(k=>[k,PH_I18N_STR[k].ur]))')),named=T.map(x=>x[0].slice(4));
    const lit=[...src.matchAll(/_phsD\('([a-z_0-9]+)'\s*[,)]/g),...src.matchAll(/_phsBtn\('[^']*','([a-z_0-9]+)'/g),...src.matchAll(/'stc\.([a-z_0-9]+)'\s*[^+\sa-z_0-9]/g)].map(x=>x[1]).filter(k=>!/_$/.test(k));
    s.eq('every word the files name is in js/ph-i18n.js',J(lit.filter(k=>!has('stc.'+k))),'[]');
    s.eq('and every word there is used',J(named.filter(k=>!new RegExp("'(stc\\.)?"+k+"'").test(src)&&!/^(tab|lot|k|why|p|none|trims)_/.test(k))),'[]');
    s.ok('each has its Urdu',T.length>80&&T.every(x=>/[\u0600-\u06FF]/.test(x[1])||x[0]==='stc.p_week'));
    const IX=read('index.html'),SW=read('sw.js'),at=f=>IX.indexOf('/js/'+f+'.js?v=');
    s.ok('the files are loaded in order and precached, the stylesheets too',at('vendor-pass')<at('stitch-core')&&at('por-core')<at('stitch-core')&&at('stitch-core')<at('stitch-save')&&at('ph-ui')<at('ph-mod-stitching')&&['/js/stitch-core.js','/js/stitch-save.js','/js/ph-mod-stitching.js','/css/stitching.css','/css/grvy-studio.css'].every(f=>SW.split("'"+f+"'").length===2&&IX.split(f+'?v=').length===2));
    const css=read('css/stitching.css').replace(/url\([^)]*\)/g,'');s.ok('the stylesheet types no colour of its own',!/#[0-9a-f]{3,8}\b|rgba?\(|hsl|oklch/i.test(css.replace(/#(main-content|phs-scan)/g,'')));
  }

  s.section('Refresh, and gate passes that did not load');
  {
    const d=await screen([live('PO-132',PR)]);
    d.f.put('gatepasses/G1',pass('G1','PO-132','Printing',back()));d.f.put('pos/PO-141',live('PO-141'));d.f.st.reads.length=0;await d.a.run('phsRefresh()');
    s.ok('the POs, their gate passes and the marks again, nothing else',/PO-141/.test(d.txt())&&!/Not here yet/.test(d.txt())&&d.f.st.reads.every(k=>/^getDocs? (pos|gatepasses|po_marks)/.test(k)),d.f.st.reads.join()+d.txt());
    d.f.st.offline=true;await d.a.run('phsRefresh()');s.ok('no internet: the old list stays and it says so',/list from before/.test(d.said())&&/PO-141/.test(d.txt()));
    d.a.run("_posLoadFailed=['gatepasses'];_phsPaint()");s.ok('gate passes unread: said',/gate passes could not be read/i.test(d.said()));
  }
  return s;
};
