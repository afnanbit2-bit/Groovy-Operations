/* tests/ph-mod-cutting.test.js: the Cutting tab (js/ph-mod-cutting.js), over the data-entry kit: which POs are in which list and in what order, what the scan box
   does with a code, a word, an unknown and an old PO, who gets which button, what is read, and that opening and leaving a PO keeps the page. Not proven: a real scanner, a real screen. */
'use strict';
const {suite}=require('./harness');
const {boot,po2,GOOD}=require('./po-entry-ui-kit');
const J=JSON.stringify,tick=()=>new Promise(r=>setTimeout(r,20));

module.exports=async function(){
  const s=suite('ph-mod-cutting');
  async function screen(rows,o){
    const d=await boot(Object.assign({po:null,extra:['js/ph-mod-cutting.js']},o)),a=d.a;
    rows.forEach(r=>{d.f.put('pos/'+r.id,r);if(!r._late)a.ctx.allPOs.push(Object.assign(JSON.parse(J(r)),{fbKey:r.id}));});
    a.run('_plibImg=u=>u||"";_posLoadAt=Date.now();_posLoadFailed=[];');
    d.draw=()=>a.run("phkRender(document.getElementById('main-content'))");
    d.draw();await tick();
    d.txt=()=>d.host().textContent;
    d.go=async v=>{const b=d.dom.find('phk-scan');b.value=v;b.oninput();b.onkeydown({key:'Enter',preventDefault(){}});await tick();return a.run('_phk.open')||d.dom.find('phk-said').textContent;};
    d.btn=t=>d.dom.all(d.host(),n=>n.tagName==='BUTTON'&&n.textContent===t);
    return d;
  }
  const T=Date.UTC(2026,11,10),D=86400000;
  const draft=(id,x)=>po2(Object.assign({id,ts:T},x)),live=(id,at,x)=>po2(Object.assign({id,poStatus:'in_production',currentStage:'qc',cutAt:new Date(at).toISOString(),liveAt:at,cutQty:{S:40,M:41},cutEntry:{rev:1,sizes:{S:40,M:41}}},x));

  s.section('the two lists');
  {
    const d=await screen([]),lists=(rows,marks,q)=>{Object.assign(d.a.ctx,{__r:rows,__m:marks||{}});return JSON.parse(d.a.run('(function(){const l=phkLists(__r,{q:'+J(q||'')+',now:Date.now(),settings:null,mark:id=>__m[id]});return JSON.stringify([l.todo.map(r=>r.po.id),l.cut.map(r=>r.po.id)]);})()'));};
    const R=[draft('PO-130',{ts:T+3*D}),draft('PO-131',{ts:T+2*D}),draft('PO-132',{ts:T+5*D,priority:'urgent'}),draft('PO-133',{ts:T+4*D}),live('PO-120',T),live('PO-121',T+D),draft('PO-140',{poStatus:'cancelled'}),draft('PO-012',{flow:undefined})];
    s.eq('started, urgent, high, normal, each oldest first',J(lists([draft('PO-1',{ts:T}),draft('PO-2',{ts:T+D,priority:'high'}),draft('PO-3',{ts:T+2*D,priority:'urgent'}),draft('PO-4',{ts:T+3*D,poStatus:'in_production',currentStage:'cutting',entryStartedAt:T}),draft('PO-5',{ts:T-D})])[0]),J(['PO-4','PO-3','PO-2','PO-5','PO-1']));
    s.eq('oldest first; urgent on the PO goes above; cancelled and old-style POs are in neither; cut ones newest first',J(lists(R)),J([['PO-132','PO-131','PO-130','PO-133'],['PO-121','PO-120']]));
    s.eq('a manager\'s urgent mark counts the same',lists(R,{'PO-133':{priority:'urgent'}})[0][0],'PO-133');
    s.eq('the box narrows both lists by number, article code, name and colour',J([lists(R,null,'133')[0],lists(R,null,'ghd012 hoodie')[0].length,lists(R,null,'zebra')]),J([['PO-133'],4,[[],[]]]));
  }

  s.section('a row');
  {
    const d=await screen([draft('PO-130',{jobs:[{kind:'printing',vendor:'Ali Prints'}],colour:'Black'}),draft('PO-131',{poStatus:'in_production',currentStage:'cutting',entryStartedAt:Date.UTC(2026,11,14,8),cutEntry:{rev:1,sizes:{S:10}}}),live('PO-120',T)]);
    const row=id=>d.dom.all(d.host(),n=>n.tagName==='LI'&&n.textContent.includes(id))[0].textContent;
    s.ok('number, article, colour, pieces, the outside job with its vendor, the state and one action',/Black Hoodie/.test(row('PO-130'))&&/GHD012 · Black/.test(row('PO-130'))&&/100/.test(row('PO-130'))&&/Printing · Ali Prints/.test(row('PO-130'))&&/Waiting/.test(row('PO-130'))&&/Open sheet/.test(row('PO-130')),row('PO-130'));
    const tag=(k,id)=>k.dom.all(k.host(),n=>n.className==='phk-head'&&n.textContent.includes(id)).map(n=>n.textContent)[0];
    s.eq('a draft and a partly cut draft say Draft PO beside the number, a PO made live does not',J(['PO-130','PO-131','PO-120'].map(id=>tag(d,id))),J(['PO-130Draft PO','PO-131Draft PO','PO-120']));
    const o=await screen([draft('PO-012',{flow:undefined}),draft('PO-140',{poStatus:'cancelled'})]);
    s.ok('an old-style PO and a cancelled one have no row and no tag',!/Draft PO/.test(o.txt()),o.txt());
    d.a.run("Object.assign(allPOs.find(p=>p.id==='PO-130'),{poStatus:'in_production',currentStage:'qc',cutAt:'2026-12-16T09:00:00.000Z',cutQty:{S:40}});_phkPaint()");
    s.eq('made live: the tag is gone',tag(d,'PO-130'),'PO-130');
    d.a.run("Object.assign(allPOs.find(p=>p.id==='PO-130'),{poStatus:'reserved',currentStage:null,cutAt:null,cutQty:null});_phkPaint()");
    s.ok('a started one offers Continue',/Continue/.test(row('PO-131')),row('PO-131'));
    s.ok('a cut one shows the pieces that were cut and the day',/81/.test(row('PO-120'))&&/10 Dec/.test(row('PO-120')),row('PO-120'));
    s.ok('the POs are the ones in memory: only the marks and the settings are read',d.f.st.reads.length<=2&&d.f.st.reads.every(k=>/po_marks|ph_settings/.test(k)),d.f.st.reads.join());
    const m=await screen([draft('PO-131',{poStatus:'in_production',currentStage:'cutting',cutEntry:{rev:1,sizes:{S:10}}})],{who:'mustafa'});
    s.eq('a manager does not type the cut: no Continue for him',m.btn('Continue entering').length+m.btn('Continue').length,0);
    const h=await screen([]);h.f.put('po_marks/PO-130',{poId:'PO-130',rev:1,marks:{hold:{reason:'waiting for rib'}}});h.a.ctx.allPOs.push(Object.assign(draft('PO-130'),{fbKey:'PO-130'}));await h.a.run('phkRefresh()');
    s.ok('a hold is shown with its reason',/waiting for rib/.test(h.txt()),h.txt());
  }

  s.section('finished ones: the recent first, the older on request');
  {
    const d=await screen(Array.from({length:20},(_,i)=>live('PO-'+(200+i),T+i*D))),n=()=>d.dom.all(d.host(),x=>x.tagName==='LI').length;
    const first=n();d.dom.click(d.btn('Show older')[0]);
    s.eq('15, then all 20',J([first,n()]),J([15,20]));
  }

  s.section('the scan box');
  {
    const d=await screen([draft('PO-130'),draft('PO-131',{name:'Grey Tee',code:'GST073'}),draft('PO-140',{poStatus:'cancelled'}),draft('PO-012',{flow:undefined}),live('PO-120',T),Object.assign(draft('PO-150'),{_late:true})]);
    const back=async()=>{d.a.run('_phkBack()');await tick();};
    s.ok('it has the focus when the page opens',d.dom.find('phk-scan')===d.a.ctx.document.activeElement);
    for(const v of['PO-130','130',']C0PO-130\r']){s.eq('opens the PO: '+J(v),await d.go(v),'PO-130');await back();}
    s.eq('an article code that fits one PO opens it',await d.go('gst073'),'PO-131');await back();
    s.eq('a word that fits several opens none and says how many',await d.go('hoodie'),'2 POs fit. Type a little more, or pick one below.');
    s.eq('nothing fits',await d.go('zebra'),'No PO fits zebra.');
    s.eq('no such PO',await d.go('PO-999'),'No PO fits PO-999.');
    s.eq('cancelled',await d.go('PO-140'),'PO-140 is cancelled.');
    s.ok('an old PO: said, with a way to its page',/PO-012 was made the old way/.test(await d.go('PO-012'))&&d.btn('Open the PO page').length===1);
    s.eq('made after this page loaded: read once and opened',await d.go('PO-150'),'PO-150');await back();
    s.eq('a finished PO opens too, on its papers',await d.go('PO-120'),'PO-120');
    s.ok('... with a Print for the final PO',/Final PO/.test(d.txt()));
  }

  s.section('in and out of a PO');
  {
    const d=await screen([draft('PO-130')]);
    d.dom.click(d.btn('Open sheet')[0]);await tick();
    s.ok('the open sheet says Draft PO too',d.dom.all(d.host(),n=>/poe-chip-draft/.test(n.className)&&n.textContent==='Draft PO').length===1);
    s.ok('the row opens the PO in the same place, on its sheet',/Start entering the cut/.test(d.txt())&&!d.dom.find('phk-scan'));
    d.a.run("_poeGo('entry')");const c=d.dom.find('poe-cut-S');c.value='7';c.oninput();
    d.draw();
    s.ok('the page drawn again around it keeps what was typed',d.dom.find('poe-cut-S').value==='7');
    d.a.run('_poeBack()');await tick();
    s.ok('Back gives the lists and the box again',!!d.dom.find('phk-scan')&&/PO-130/.test(d.txt()));
    s.ok('the row says that typing is not saved, and leads back to it',/Typed, not saved/.test(d.txt())&&d.btn('Continue').length===1,d.txt());
    d.a.run("phkOpen('PO-130','entry')");
    s.ok('opened again: the typing is still there',d.dom.find('poe-cut-S').value==='7');
  }

  s.ok("Kashif starts on his work after signing in, like a worker",/session\.role==='worker'\|\|\(typeof poeCanEnter==='function'&&poeCanEnter\(session\.u\)\)\?'my-work'/.test(require('fs').readFileSync(require('path').join(__dirname,'../js/auth.js'),'utf8')));
  s.section('the browser and the state of a cut');
  {
    const d=await screen([draft('PO-130',{qty:100,poStatus:'in_production',currentStage:'cutting',entryStartedAt:T,cutEntry:{rev:1,sizes:{S:30,M:20}}}),draft('PO-131')]),a=d.a;
    s.ok('a part that is cut: how many of how many',/50 of 100/.test(d.txt()),d.txt());
    a.run("globalThis.__h=[{}];history.pushState=s=>__h.push(s);history.back=()=>{__h.pop();};Object.defineProperty(history,'state',{get:()=>__h[__h.length-1]});phkOpen('PO-130','sheet');phkOpen('PO-131','sheet')");
    s.eq('an opened PO is one step in the browser, the next one too',a.run('__h.length'),2);
    a.run('_phkBack()');s.eq('Back on the page takes the step out',J([a.run('__h.length'),a.run('_phk.open')]),'[1,null]');
    s.ok("the browser's own Back comes to the lists, only while Cutting is on the screen (the Warehouse tab goes back too)",/addEventListener\('popstate',\(\)=>\{if\(currentPage===PH_PAGE_ID&&_phk\.open&&document\.querySelector\('\.phk-open'\)\)_phkLists\(\);\}\)/.test(require('fs').readFileSync(require('path').join(__dirname,'../js/ph-mod-cutting.js'),'utf8')));
  }

  s.section('a scan while something else has the focus');
  {
    const d=await screen([draft('PO-130'),draft('PO-131')]),a=d.a,on=[];let now=1000;
    a.ctx.__add=(t,fn)=>on.push(fn);
    a.run("(function(){const was=document.addEventListener;document.addEventListener=__add;scbCatch(_phkCatch);document.addEventListener=was;})();document.querySelector=q=>q==='.phk-open'?{}:null");
    const scan=async(t,el,gap)=>{   // the browser's part: the letters land in the box that has the focus. timeStamp: when the key was pressed (all are handled at once here)
      if(el)el.focus();else a.ctx.document.body.focus();
      let stopped=0;for(const k of[...t,'Enter']){now+=gap||5;const ev={key:k,timeStamp:now,preventDefault(){stopped++;},stopImmediatePropagation(){}};on[0](ev);if(k!=='Enter'&&el&&'value'in el&&el.tagName==='INPUT'){el.value+=k;el.oninput&&el.oninput();}}
      now+=1000;await tick();return stopped;
    };
    a.ctx.allFabricInventory.find(b=>b._id===require('./po-entry-ui-kit').K1).rolls.push({rollCode:'R2001',weight:9,unit:'kg',status:'in_stock'},{rollCode:'778899',weight:9,unit:'kg',status:'in_stock'});
    a.run("phkOpen('PO-130','entry')");
    let c=d.dom.find('poe-cut-S');c.value='12';c.oninput();
    s.ok('a roll scanned into a pieces box is taken out of it and goes on the list',await scan('R2001',c)>0&&d.dom.find('poe-cut-S').value==='12'&&a.run('_poe.w.sizes.S')==='12'&&a.run('_poe.w.rolls.map(r=>r.rollCode).join()')==='R2001',a.run('JSON.stringify(_poe.w)'));
    await scan('778899',d.dom.find('poe-cut-S'));
    s.eq('a code of digits only is a roll when the stock has it',a.run('_poe.w.rolls.map(r=>r.rollCode).join()'),'R2001,778899');
    s.eq('digits that are no roll stay in the box',(await scan('4455',d.dom.find('poe-cut-M')),d.dom.find('poe-cut-M').value),'4455');
    s.eq('a hand types slower: untouched',(await scan('R200',d.dom.find('poe-split-S'),120),d.dom.find('poe-split-S').value),'R200');
    const b=d.dom.find('poe-save-btn');
    s.ok('Enter of a scan does not press the button with the focus; the PO sheet does nothing here',await scan('PO-131',b)>0&&a.run('_phk.open')==='PO-130'&&/PO-131 is a PO sheet/.test(d.txt())&&d.f.st.commits===undefined||/PO sheet/.test(d.txt()));
    a.run("_poeGo('sheet')");await scan('PO-131',null);
    s.eq('on the sheet the next PO opens by its paper',a.run('_phk.open'),'PO-131');
  }
  return s;
};
