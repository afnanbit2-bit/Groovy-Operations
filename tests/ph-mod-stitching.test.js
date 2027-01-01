/* tests/ph-mod-stitching.test.js: the Stitching tab (js/ph-mod-stitching.js) over tests/ph-dom.js: the sub-tabs, a row, the scan box, receiving, finishing, stopping, taking back, who sees buttons,
   and that text of a PO is never read as HTML. Not proven here: a real scanner, Enter from box to box, the look (the test copy was walked in Chromium for those). */
'use strict';
const fs=require('fs'),path=require('path');
const {suite,ROOT}=require('./harness');
const {kit,live,pass,back,ev,both,T,DAY,J}=require('./stitch-kit');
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
      live('PO-138',{stitch:[ev('in','sew',{S:60,M:60},{day:'2026-12-05'}),...both('sew',{S:60,M:60},{},{day:'2026-12-10'})]}),
      live('PO-135',{qcDispositions:[{id:'a',kind:'rafu',size:'S',qty:4,ts:T}],packingReceipts:[{receiptId:'r',size:'S',qty:60,ts:T,by:'faizan'}]})];
    const d=await screen(all,{passes:[pass('G1','PO-132','Printing'),pass('G2','PO-133','Garment dye',Object.assign({dest:'Febknit'},back()))]});
    s.eq('the sub-tabs with their counts',J(d.dom.byClass(d.host(),'phs-tog').map(b=>b.textContent)),J(['Urgent units0','To sew3','Labels1','Repairs1','At QC1','Output','Accounts']));
    const row=id=>d.dom.all(d.host(),n=>n.tagName==='LI'&&n.textContent.includes(id)).map(n=>n.textContent)[0]||'';
    s.ok('a row: urgent, the reason of the stop, the numbers, the days',/Stopped: Machine down/.test(row('PO-131'))&&/Urgent/.test(row('PO-131'))&&/60 short/.test(row('PO-131'))&&/120Sent here60Received60Still sewing0Stitched, waiting0Handed to QC/.test(row('PO-131'))&&/Since today/.test(row('PO-131'))&&/10 days here/.test(row('PO-130')),row('PO-131'));
    s.ok('at a vendor: under "Not here yet", with where it is',/Not here yet \(1\)/.test(d.txt())&&/120 still at Asghar Printing \(Printing\)/.test(row('PO-132')),row('PO-132'));
    s.ok('an old-style PO and one QC counted are not in it',!/PO-134|PO-135/.test(d.txt()));
    await d.press(/^Labels/);s.ok('Labels: the garment dye PO',/PO-133/.test(d.txt())&&!/PO-130/.test(d.txt())&&/Still here/.test(d.txt())&&!/Still sewing/.test(d.txt()));
    await d.press(/^Repairs/);s.ok('Repairs: what QC marked, and that QC writes the return',/PO-135Rafu/.test(d.txt())&&/QC writes/.test(d.txt()),d.txt());
    await d.press(/^At QC/);s.ok('At QC: handed over in full, with start, last drop, days and pieces a day',/PO-138/.test(d.txt())&&/120Handed to QC5 DecStart10 DecLast to QC5Work days24Pieces a day/.test(d.txt())&&!/PO-131/.test(d.txt()),d.txt());
    const pick=v=>{const p=d.dom.find('phs-when-pick');p.value=v;p.onchange();};
    s.eq('it starts with this month',d.dom.find('phs-when-pick').value,'month');pick('today');s.ok('another choice',!/PO-138/.test(d.txt()));
    await d.press('Output');s.eq('Output has its own choice: 7 days',d.dom.find('phs-when-pick').value,'week');
    s.ok('by day and by PO, with start, last drop, days, pieces a day',/14 Dec60000/.test(d.txt())&&/10 Dec01200120/.test(d.txt())&&/PO-138Black Hoodie012001205 Dec10 Dec524/.test(d.txt()),d.txt());
    pick('dates');s.eq('two dates, filled with the days that were shown',J(['from','to'].map(k=>d.dom.find('phs-'+k).value)),'["2026-12-08","2026-12-14"]');
    const f=d.dom.find('phs-from');f.value='2026-12-11';f.onchange();s.ok('they narrow it',!/PO-138/.test(d.txt())&&/PO-131/.test(d.txt()));
    await d.press(/^To sew/);s.eq('To sew shows all',d.dom.find('phs-when-pick').value,'all');pick('week');s.ok('with days: by start, and how many have none yet',/PO-131/.test(d.txt())&&!/PO-130/.test(d.txt())&&/3 not received yet/.test(d.txt()),d.txt());
    await d.press(/^At QC/);s.eq('each tab kept its choice',d.dom.find('phs-when-pick').value,'today');await d.press(/^Repairs/);s.ok('Repairs has none',!d.dom.find('phs-when-pick'));
    s.eq('read: the marks, the open urgent units, the work days of stitching',J(d.f.st.reads.slice().sort()),J(['getDoc hrm_public/shifts','getDocs po_marks','getDocs urgent_units where']));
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
    s.eq('one PO, its passes and its bundles, nothing else',J(d.f.st.reads.slice().sort()),'["getDoc pos/PO-132","getDocs bundles where","getDocs gatepasses where"]');
    const e=live('PO-130',{stitch:[ev('in','sew',{S:20},{byName:'Mustafa'})]});d.f.put('pos/PO-130',e);
    d.a.ctx.__live=d.f.api.getDoc;d.a.run('var __let;getDoc=async r=>{await new Promise(x=>{__let=x;});return __live(r);}');await d.go('PO-130');
    s.ok('shown at once from memory',d.a.run('_phs.open')==='PO-130'&&d.dom.find('phs-in-S').value==='60');
    d.type('phs-in-S','33');d.a.run('__let()');await tick();
    s.ok('the answer comes: the new numbers, and the typed ones stay',/Received 20: S 20/.test(d.txt())&&d.dom.find('phs-in-S').value==='33',d.txt());
    const q=await screen([live('PO-130',{cutAt:null,cutEntry:null})]);q.f.put('pos/PO-130',live('PO-130'));
    s.eq('a draft in memory that was cut meanwhile opens',await q.go('PO-130'),'PO-130');
    const o=await screen([live('PO-130')]);o.f.st.offline=true;s.eq('no internet: from memory',await o.go('PO-130'),'PO-130');
  }

  s.section('what is known of the PO, and its bundles');
  {
    const P=live('PO-130',{imgFront:'https://x.test/f.jpg',imgBack:'https://x.test/b.jpg',colour:'Black',cutDate:'2026-12-04',cutMaster:'Alam',dueDate:'2026-12-20',notes:'Thick thread',createdBy:'Mustafa',priority:'high',jobs:PR.jobs,rate:55,cost:99}),B=(n,size,units)=>({id:'BND-'+n,poId:'PO-130',bundleNumber:n,size,units});
    const G=pass('G1','PO-130','Printing',Object.assign({},back(118),{closedAt:Date.parse('2026-12-12T07:00:00Z')})),d=await kit([P],{passes:[G]});d.f.put('gatepasses/G1',G);for(let n=1;n<=24;n++)d.f.put('bundles/BND-'+(5000+n),B(5000+n,n<=2?'S':'M',n<=2?30:3));
    d.a.run("phsRender(document.getElementById('main-content'));phsOpen('PO-130')");const txt=()=>d.dom.find('phs-body').textContent;
    s.ok('before the bundles are read: the pieces of the cut',/Bundles6060/.test(txt()),txt());await tick();
    s.ok('code, colour, fabric, pieces, cut, outside work, maker, due day, notes',['GHD012 · Black','120 ordered, 120 cut','4 Dec, Alam','Printing, Asghar Printing: back 12 Dec','Mustafa','20 Dec','Thick thread','High'].every(x=>txt().includes(x)),txt());
    s.ok('no cost of the PO',!/55|99|rate|cost/i.test(txt()));
    s.ok('each size has its bundles, many are shown short',/#5001 30#5002 30/.test(txt())&&/#5003 3#5004 320 more/.test(txt())&&/All 24 bundles/.test(txt())&&!/#5009/.test(txt()),txt());
    s.ok('pieces lost outside: the bundles say more',/2 did not come back from outside/.test(txt()));
    d.dom.click(d.dom.find('phs-bun'));s.ok('all of them on request',/M: 22/.test(txt())&&/#5024 3/.test(txt()));d.dom.click(d.dom.find('phs-shut'));s.ok('and closed again',!/#5024/.test(txt()));
    d.dom.click(d.dom.find('phs-pic'));s.eq('both pictures, large',d.dom.all(d.dom.byClass(d.host(),'phs-big')[0],n=>n.tagName==='IMG').length,2);
    const n=d.f.st.reads.filter(k=>/bundles/.test(k)).length;d.a.run("_phsBack();phsOpen('PO-130')");await tick();s.eq('the bundles are read once',d.f.st.reads.filter(k=>/bundles/.test(k)).length,n);
    const q=await screen([live('PO-131')]);q.a.ctx.__get=q.f.api.getDocs;q.a.run("getDocs=async x=>{throw new Error('no');}");await q.go('PO-131');
    s.ok('bundles that cannot be read stop nothing',/Bundles6060/.test(q.txt())&&!q.said());await q.press('Received: 120');s.eq('it is saved',q.log('PO-131').length,1);
    s.ok('what is not recorded is not there',!/Notes|Due|Outside|unknown/i.test(q.txt()),q.txt());
  }

  s.section('one PO: received, stitched, handed over, stopped, taken back');
  {
    const d=await screen([live('PO-130')]);await d.go('PO-130');
    s.eq('the boxes are filled with what can come',J(['S','M'].map(z=>d.dom.find('phs-in-'+z).value)),'["60","60"]');
    s.ok('nothing can be stitched before it is received, or handed over before it is stitched',!d.dom.find('phs-made-S')&&!d.dom.find('phs-out-S')&&/First write what you received/.test(d.txt())&&/As soon as 1 piece/.test(d.txt()));
    d.type('phs-in-M','58');s.eq('the button says the sum',d.btn(/^Received: /)[0].textContent,'Received: 118');
    d.a.run('phsRender(_phs.host)');s.eq('typed numbers are still there after a new drawing',d.dom.find('phs-in-M').value,'58');
    const day=d.dom.find('phs-day-in');s.eq('the day is today',J([day.value,day.max]),'["2026-12-14","2026-12-14"]');day.value='2026-12-08';day.onchange();
    await d.press('Received: 118');
    s.eq('saved, for that day',J([d.log('PO-130').map(e=>[e.what,e.sizes,e.day]),d.said()]),J([[['in',{S:60,M:58},'2026-12-08']],'Saved.']));
    s.ok('the start date, the days, and the log says which day',/Received 8 DecWork day 6/.test(d.txt())&&/For 8 Dec/.test(d.txt()),d.txt());s.eq('the next entry is for today again',d.dom.find('phs-day-made').value,'2026-12-14');
    s.ok('the difference is shown at once',/2 short/.test(d.txt()));
    d.type('phs-made-S','30');d.type('phs-bad-S','2');await d.press('Stitched: 32');
    s.eq('stitched, with damaged ones',J([d.log('PO-130')[1].what,d.log('PO-130')[1].sizes,d.log('PO-130')[1].bad]),'["made",{"S":30},{"S":2}]');
    s.eq('its boxes are empty again',d.dom.find('phs-made-S').value+d.dom.find('phs-bad-S').value,'');
    s.eq('the hand-over is filled with everything stitched, damaged too',J([d.dom.find('phs-out-S').value,d.dom.find('phs-obad-S').value,d.dom.find('phs-out-M')]),'["30","2",null]');
    d.type('phs-out-S','20');await d.press('Hand over to QC: 22');
    s.eq('fewer may go: one batch for QC, in the shape QC reads',J([d.log('PO-130')[2].what,d.log('PO-130')[2].sizes,d.log('PO-130')[2].bad,d.call('stcSentWords',d.f.store.get('pos/PO-130'))]),'["out",{"S":20},{"S":2},"sent 22 pieces, 2 of them damaged"]');
    s.ok('the numbers: still sewing, waiting, handed, damaged',/Still sewing285886/.test(d.txt())&&/Stitched, waiting10010/.test(d.txt())&&/Handed to QC22022/.test(d.txt())&&/Damaged202/.test(d.txt())&&/First to QC 14 Dec/.test(d.txt()),d.txt());
    d.type('phs-made-M','5');s.eq('typed, not saved yet, while',J(d.call('stcTyped','PO-130','sew')),'{"made":{"M":"5"}}');await d.press('Stitched: 5');s.eq('the hand-over takes the new ones too',J([d.dom.find('phs-out-S').value,d.dom.find('phs-out-M').value]),'["10","5"]');
    d.type('phs-out-S','11');await d.press('Hand over to QC: 16');s.ok('more than is stitched is refused, the typed number stays',/only 10 stitched pieces wait/.test(d.said())&&d.dom.find('phs-out-S').value==='11',d.said());
    d.type('phs-made-S','abc');s.eq('a word is no number',d.btn(/^Stitched: /)[0].textContent,'Stitched: ?');
    await d.press('Stitched: ?');s.ok('it says so and saves nothing',/whole numbers/.test(d.said())&&d.log('PO-130').length===4);
    d.type('phs-made-S','99');await d.press('Stitched: 99');s.ok('more than is being sewn is refused, the typed number stays',/only 28 are still here/.test(d.said())&&d.dom.find('phs-made-S').value==='99',d.said());
    d.type('phs-in-M','5');await d.press('Received: 5');s.ok('more than came: asked',/123 received, but only 120 were sent here/.test(d.said())&&d.log('PO-130').length===4,d.said());
    await d.press('Yes, save it');s.eq('after the yes',d.log('PO-130')[4].extra,true);
    await d.press('Work stopped');await d.press('Trims missing');s.ok('stopped, with the reason',d.log('PO-130')[5].why==='trims'&&/Stopped: Trims missing/.test(d.txt()));
    await d.press('Work goes on');s.ok('goes on',!/Stopped:/.test(d.txt())&&d.log('PO-130')[6].what==='go');
    await d.press('Work stopped');d.dom.find('phs-why').value='needle broke';await d.press('Save this reason');s.eq('a typed reason',d.log('PO-130')[7].why,'needle broke');
    await d.press('Take back');d.dom.find('phs-undo').value='';await d.press('Take back');s.ok('taking back wants a reason',/Write the reason/.test(d.said())&&d.log('PO-130').length===8);
    d.dom.find('phs-undo').value='wrong size';await d.press('Take back');s.ok('then it is taken back, and both stay in the log',d.log('PO-130')[8].what==='undo'&&/Taken back/.test(d.txt()));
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
      s.eq(who+(can?' has the buttons':' only looks'),J([!!d.dom.find('phs-made-S'),d.btn('Take back').length,d.btn('Work stopped').length,d.btn('Print final PO').length]),J(can?[true,1,1,1]:[false,0,0,1]));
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
    s.eq('and every word there is used',J(named.filter(k=>!new RegExp("'(stc\\.)?"+k+"'").test(src)&&!/^(tab|lot|k|why|p|none|when|day_before|log_made|log_out)_|^(in|made|out)_n$|^log_(made|out)$/.test(k))),'[]');
    s.ok('each has its Urdu',T.length>80&&T.every(x=>/[\u0600-\u06FF]/.test(x[1])||x[0]==='stc.p_week'));
    const IX=read('index.html'),SW=read('sw.js'),at=f=>IX.indexOf('/js/'+f+'.js?v=');
    s.ok('the files are loaded in order and precached, the stylesheets too',at('vendor-pass')<at('stitch-core')&&at('por-core')<at('stitch-core')&&at('stitch-core')<at('stitch-save')&&at('ph-ui')<at('ph-mod-stitching')&&['/js/stitch-core.js','/js/stitch-save.js','/js/ph-mod-stitching.js','/css/stitching.css','/css/grvy-studio.css'].every(f=>SW.split("'"+f+"'").length===2&&IX.split(f+'?v=').length===2));
    const css=read('css/stitching.css').replace(/url\([^)]*\)/g,'');s.ok('the stylesheet types no colour of its own',!/#[0-9a-f]{3,8}\b|rgba?\(|hsl|oklch/i.test(css.replace(/#(main-content|phs-[a-z]+|bug-report-fab)/g,'')));
  }

  s.section('the whole window, and the menu');
  {
    const d=await screen([live('PO-130')]),on=()=>d.a.run("document.body.classList.contains('phs-menu')");
    s.eq('off at first; Menu brings it, Menu takes it away',J([on(),(d.dom.click(d.dom.find('phs-menu')),on()),(d.dom.click(d.dom.find('phs-menu')),on())]),'[false,true,false]');
  }

  s.section('Refresh, and gate passes that did not load');
  {
    const d=await screen([live('PO-132',PR)]);
    d.f.put('gatepasses/G1',pass('G1','PO-132','Printing',back()));d.f.put('pos/PO-141',live('PO-141'));d.f.st.reads.length=0;await d.a.run('phsRefresh()');
    s.ok('the POs, their gate passes and the marks and the urgent units again, nothing else',/PO-141/.test(d.txt())&&!/Not here yet/.test(d.txt())&&d.f.st.reads.every(k=>/^getDocs? (pos|gatepasses|po_marks|urgent_units)/.test(k)),d.f.st.reads.join()+d.txt());
    d.f.st.offline=true;await d.a.run('phsRefresh()');s.ok('no internet: the old list stays and it says so',/list from before/.test(d.said())&&/PO-141/.test(d.txt()));
    d.a.run("_posLoadFailed=['gatepasses'];_phsPaint()");s.ok('gate passes unread: said',/gate passes could not be read/i.test(d.said()));
  }
  return s;
};
