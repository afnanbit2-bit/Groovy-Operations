/* The three screens of the PO Registry (js/por-screens.js): stuck now, one place, one PO; dates, search, old POs, moving through the list, saving, waiting words, the scanner,
   Refresh and Back. The real modules over a stub document (tests/prs-app.js) and, for the saves, the in-memory Firestore of tests/po-entry-fs.js. Made-up POs; ages are
   counted from the clock. Each guard is undone once and a named check must fail. The look and real clicks: smoke-layout. */
'use strict';
const {suite}=require('./harness');
const {boot,words,read,FILES}=require('./prs-app');
const {makeFs}=require('./po-entry-fs');
const J=JSON.stringify,DAY=86400000,NOW=Date.now();
const day=n=>new Date(NOW-n*DAY+5*3600000).toISOString().slice(0,10),short=n=>{const d=new Date(NOW-n*DAY+5*3600000);return d.getUTCDate()+' '+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getUTCMonth()];};
const wait=ms=>new Promise(r=>setTimeout(r,ms||0));
function po(n,o){const id='PO-'+String(n).padStart(3,'0');return Object.assign({fbKey:id,id:id,name:'Tee '+n,code:'GT'+n,flow:2,poStatus:'reserved',currentStage:null,ts:NOW-n*DAY,createdAt:day(n),createdBy:'Afnan',qty:10,sizes:{M:10},imgFront:'https://res.cloudinary.com/x/'+n+'.jpg'},o);}
const cut=(n,d,o)=>po(n,Object.assign({ts:NOW-(d+1)*DAY,createdAt:day(d+1),poStatus:'in_production',currentStage:'qc',cutAt:new Date(NOW-d*DAY).toISOString(),cutQty:{M:12},stages:{cutting:{done:true}}},o));
const at=(to,d)=>({to:to,day:day(d),at:NOW-d*DAY,by:'ammar',byName:'Ammar'}),got=(d,q)=>({receiptId:'r'+d,size:'M',qty:q,ts:new Date(NOW-d*DAY).toISOString(),by:'QC'});
const LIVE=[po(9,{name:'Polo draft'}),po(0,{priority:'urgent',sheetVersion:1}),cut(70,5),cut(71,1),cut(72,6,{packingReceipts:[got(2,5)]}),cut(73,8,{name:'<svg onload=alert(2)>',moves:[at('stitching',6)]}),
  cut(74,9,{cutQty:{M:40},moves:[at('printing',7)]})];
const legacy=(n,o)=>po(n,Object.assign({flow:undefined,poStatus:'in_production',currentStage:'cutting',releasedAt:new Date(NOW-n*DAY).toISOString()},o));
const OLD=[legacy(120,{name:'<img src=x onerror=alert(1)>'}),legacy(130,{currentStage:'completed',poStatus:'complete'}),legacy(140,{poStatus:'cancelled',currentStage:null,cancelledReason:'wrong fabric'}),legacy(150,{name:'Raw City Polo',code:'GP098'})];
const ids=h=>(h.match(/data-do="(?:open|hit)" data-v="([^"]+)"/g)||[]).map(x=>/data-v="([^"]+)"/.exec(x)[1]);
const many=(n,d,o)=>Array.from({length:n},(x,i)=>cut(200+i,d+i%30,o&&o(i)));

function fsBoot(o){
  const f=makeFs();(o.pos||LIVE).forEach(p=>{f.put('pos/'+p.id,p);});
  const a=boot(Object.assign({pos:LIVE},o,{globals:Object.assign({},f.api,{navigator:o.nav||{onLine:true}})}));
  a.f=f;a.doc=id=>f.store.get('pos/'+id);a.said=()=>words(a.el('prs-said').innerHTML);return a;
}
async function checks(src){
  const out={},R=(k,v)=>{out[k]=v===true;};
  {const a=boot({src,pos:LIVE.concat(OLD)}),h=a.home(),w=words(h);
    R('the first line: how many are stuck, how many pieces',/3 POs are stuck 64 of 108 pieces are not moving/.test(w));
    R('one group for each place, the most stuck pieces first, with whom to ask',J((h.match(/<h2>[^<]+<\/h2><p>[^<]+/g)||[]).map(words))===J(['When is it done? Ask Asghar. 1 PO, 40 pieces','Where did these go? Ask Mustafa. 1 PO, 12 pieces','When is it done? Ask Stitching. 1 PO, 12 pieces']));
    R('all ten places with their numbers (Warehouse is one), an empty one cannot be pressed',(h.match(/class="prs-pl/g)||[]).length===10&&/Draft 2 1 waiting, 1 urgent/.test(w)&&/After the cut 2 1 stuck/.test(w)&&/QC 1 None stuck/.test(w)&&/class="prs-pl nil" data-do="place" data-v="dye" disabled/.test(h));
    R('no old PO on the first screen',!/PO-120|PO-130/.test(h));
    R('every picture has alt text',(h.match(/<img /g)||[]).length>0&&(h.match(/<img /g)||[]).length===(h.match(/<img [^>]*alt="[^"]+"/g)||[]).length);
    a.act('walk');const o=[];for(let i=0;i<3;i++){o.push(a.run('_prs.list[_prs.i]'));if(i<2)a.act('step','1');}
    R('one by one: the same order as the groups',J(o)===J(['PO-074','PO-070','PO-073'])&&/3 of 3/.test(words(a.html())));
    a.act('up');R('Close goes back to the first screen',a.run('_prs.view')==='floor');}
  {const a=boot({src,pos:LIVE});a.home();a.act('place','cut');const h=a.html(),w=words(h);
    R('a place: the stuck ones, then the others, each opens in its own list',/After the cut 2 POs, 24 pieces\. Ask Mustafa: where did they go\?/.test(w)&&/1 stuck .*PO-070.*1 not stuck .*PO-071/.test(w));
    a.act('open','PO-071','ok');R('a PO opened from a list: its place in the list',/1 of 1/.test(words(a.html()))&&J(a.run('_prs.list'))===J(['PO-071']));
    a.act('up');R('and Close goes back to that place',a.run('_prs.view+_prs.place')==='floor'===false&&a.run('_prs.view+_prs.place')==='placecut');}
  {const a=boot({src,pos:LIVE}),h=a.open('PO-073');
    R('a hostile name reaches the page as text',h.indexOf('<svg onload')<0&&h.indexOf('&lt;svg onload=alert(2)&gt;')>=0);}
  {const a=boot({src,pos:LIVE}),h=words(a.open('PO-072'));
    R('5 of 12 at QC: it is at QC since that day, and the missing ones are said',/2 days at QC, since /.test(h)&&/12 cut of 10\. QC has 5 of 12/.test(h));}
  {const a=boot({src,pos:LIVE,failed:['pos'],loadAt:null}),h=a.home();
    R('the POs could not be read: said, no numbers',/PO list could not be read/.test(h)&&!/prs-pl|are stuck/.test(h));}
  {const a=boot({src,pos:many(30,0,i=>({name:'Tee '+i})).concat(many(2,1).map((p,i)=>Object.assign(p,{id:'PO-30'+i,fbKey:'PO-30'+i,priority:'urgent',sheetVersion:1})))});a.home();const L=a.html();a.act('walk');
    R('over 20 stuck: the 10 worst first',/Start with the 10 worst/.test(L)&&a.run('_prs.list.length')===10);
    a.home();a.act('place','cut');const h=a.html(),n=ids(h);a.act('page','1');
    R('over 24 in one place: rows, 24 a page, longest first, with filters',n.length===24&&/24 of 26/.test(words(h))&&n[0]==='PO-229'&&/All stuck 26/.test(words(h))&&/Urgent 2/.test(words(h))&&ids(a.html()).length===2);
    a.act('chip','urgent');a.act('open','PO-301','tab');R('a PO from a filter walks through that filter',a.run('_prs.list.length')===2);}
  {const a=boot({src,pos:LIVE});a.home();a.act('span',day(5)+' '+day(0));a.act('by','cut');const w=words(a.html());
    R('dates: the live POs of those days, what happened in them, what is left out',/Cut [^:]+: 2 live POs/.test(w)&&/In these dates: 2 made, 2 cut, 1 came to QC/.test(w)&&/2 stuck POs are outside these dates/.test(w));
    a.act('nodates');R('and all dates again',!/In these dates/.test(a.html()));}
  {const a=boot({src,pos:LIVE.concat(OLD)});a.home();const find=q=>{a.ctx.__q=q;a.run('_prs.q=__q');return a.run('_prsFoundHTML()');};
    R('a search: live first, then those not on the screens',/PO-009 Polo draft Draft, 9 days Not on the screens PO-150 Raw City Polo Old PO/.test(words(find('polo'))));
    R('nothing found is said',/No live PO matches that/.test(find('nothing like it')));
    R('a hostile name in the results is text',find('PO-120').indexOf('<img src=x')<0);
    a.act('old');const w=words(a.html());R('Old POs on their own screen, the newest first',/4 POs nobody follows now/.test(w)&&w.indexOf('PO-120')<w.indexOf('PO-150')&&!/PO-070/.test(w));}
  {const a=boot({src,pos:Array.from({length:50},(x,i)=>legacy(100+i))});a.home();a.act('old');R('never more than 40 old rows at once',(a.html().match(/class="por-row"/g)||[]).length===40&&/Show 10 more of 10</.test(a.html()));}
  // the saves
  {const a=fsBoot({src});a.home();a.act('walk');a.act('to','stitching');R('a place picked: Today stands, Save says both',/aria-pressed="true"[^>]*>Today|Today/.test(a.html())&&new RegExp('Save: Stitching, '+short(0)).test(a.html())&&!a.doc('PO-074').moves[1]);
    await a.act('save');R('Save: written, said with Undo, and the next PO is on the screen',a.doc('PO-074').moves.length===2&&/PO-074 is at Stitching Undo/.test(a.said())&&a.run('_prs.list[_prs.i]')==='PO-070');
    await a.run('_prsUndo()');R('Undo: an entry is added, the old place is back',a.doc('PO-074').moves.length===3&&/taken back/.test(a.said())&&a.run('_porOf(_potPo("PO-074")).mile.id')==='printing');}
  {const a=fsBoot({src});a.open('PO-070');a.act('to','qc');const p1=a.act('save'),p2=a.act('save');await p1;await p2;R('Save pressed twice: one word',a.doc('PO-070').moves.length===1);}
  {const a=fsBoot({src});a.open('PO-072');a.act('to','done');await a.act('save');const asked=/QC has counted 5 of 12\. 7 pieces not counted\. Finished anyway\?/.test(a.html())&&/Yes, finished/.test(a.html())&&!a.doc('PO-072').moves;
    await a.act('save');const twice=!a.doc('PO-072').moves;a.run('_prs.ask-=1000');await a.act('save');
    R('Finished with pieces not counted: asked first, a double press is no answer, then saved',asked&&twice&&(a.doc('PO-072').moves||[]).length===1);}
  {const a=fsBoot({src});a.open('PO-070');a.act('to','stitching');a.f.put('pos/PO-070',Object.assign({},a.doc('PO-070'),{moves:[at('dye',0)]}));await a.act('save');const w=words(a.html());
    R('somebody was faster: said, nothing written over',/Ammar already said Garment dye, [^.]+\. Look again/.test(w)&&a.doc('PO-070').moves.length===1);
    await a.act('save');R('looked and pressed again: saved',a.doc('PO-070').moves.length===2);}
  {const nav={onLine:false},a=fsBoot({src,nav});a.open('PO-070');a.act('to','stitching');await a.act('save');a.home();
    R('no internet: kept, never called saved, and the first screen says it waits',/kept on this device, not sent yet/.test(a.said())&&/Not sent yet, 1 waiting/.test(words(a.html()))&&!a.doc('PO-070').moves);
    R('the PO says so too',/You said Stitching, [^.]+\. It is on this device and not sent yet/.test(words(a.open('PO-070'))));
    a.f.put('pos/PO-070',Object.assign({},a.doc('PO-070'),{moves:[at('dye',0)]}));nav.onLine=true;await a.run('potSend()');a.home();
    R('overtaken meanwhile: the person is asked',/PO-070: not saved\. Ammar already said Garment dye, [^.]+\. You said Stitching, [^.]+\. Look and say again Forget mine/.test(words(a.html())));
    a.act('drop',a.run('potWaiting()[0].n'));R('Forget mine: gone',!/not saved/.test(a.html())&&a.doc('PO-070').moves.length===1);}
  return out;
}

module.exports=async function(){
  const s=suite('po-registry');
  s.section('the screens and the saves');
  const ck=await checks();Object.keys(ck).forEach(k=>s.ok(k,ck[k]));
  s.section('the words of one PO');
  {
    const a=boot({pos:LIVE.concat([cut(75,3,{priority:'high',sheetVersion:1,moves:[at('qc',1)],packingReceipts:[]})])}),W=id=>words(a.open(id)),b=boot({pos:LIVE,globals:{_plibD:{art:{GT70:{code:'GT70',name:'Other name',tags:{method:['Puff print']}}}}}});
    s.ok('who has it, since when, whom to ask, what is next',/7 days at Printing, Asghar, since/.test(W('PO-074'))&&/Ask Asghar: when is it done\?/.test(W('PO-074')),W('PO-074'));
    s.ok('after the cut: nobody said where',/since the cut on [^.]+\. Nobody said where it went/.test(W('PO-070'))&&/Ask Mustafa: where did it go\?/.test(W('PO-070')));
    s.ok('a draft: no place buttons, in words',/Still a draft/.test(W('PO-009'))&&!/Where is it now/.test(W('PO-009')));
    const w=words(b.open('PO-070'));s.ok('the shop has another name for the code: it is the name, and the written one is said',/GT70 Other name Written on the PO as: /.test(w)&&!/Written on the PO/.test(W('PO-070'))&&!/not in Shopify/.test(w),w);
    const c=boot({pos:LIVE,globals:{_plibD:{art:{},shop:{}}}});s.ok('a code the shop does not have: said',/GT70 is not in Shopify\. Check the code\./.test(words(c.open('PO-070'))));
    s.ok('likely next from the tags',/Next Printing, likely/.test(w)&&/Printing Asghar, likely next/.test(w),w);
    s.ok('not known is said as not known',/Next Not known/.test(W('PO-070')));
    s.ok('no em dash on any screen',!/\u2014/.test(['PO-070','PO-009','PO-072'].map(W).join()+words(a.home())));
    s.ok('no PO at all: said, with New PO',/No POs yet/.test(boot({pos:[]}).home())&&/data-do="newpo"/.test(boot({pos:[]}).home()));
    s.ok('nothing stuck: said, no main button',/No POs are stuck/.test(words(boot({pos:[LIVE[1],LIVE[3]]}).home()))&&!/data-do="walk"/.test(boot({pos:[LIVE[1],LIVE[3]]}).home()));
    s.ok('the ready spans',J(a.run('prsSpans("2027-01-10")'))===J([['Last 7 days','2027-01-04','2027-01-10'],['Last 30 days','2026-12-12','2027-01-10'],['This month','2027-01-01','2027-01-10'],['Last month','2026-12-01','2026-12-31']]));
  }
  s.section('more: the track, the old records');
  {
    const moved=legacy(75,{moves:[at('stitching',1)]}),H=(p,se)=>boot({pos:[p],session:se}).run('porDetailBodyHTML(allPOs[0])'),h=H(moved),h0=H(legacy(75));
    const det=(/<details class="card por-card"><summary class="card-title">Old records, from before somebody said where it is<\/summary>[\s\S]*?<\/details>/.exec(h)||[''])[0];
    s.ok('an old PO that was moved: its old stages are closed away and mark no "now"',!!det&&!/ cur"|>now</i.test(det)&&!/Old stage list/.test(h)&&/Old stage list/.test(h0));
    s.ok('the last word can be taken back later too, only by those who say it',/id="por-u-PO-075"[^>]*>Undo: Stitching, told by Ammar</.test(h)&&!/id="por-u-/.test(h0)&&!/id="por-u-/.test(H(moved,{uid:'u2',name:'U',u:'uzaib',role:'manager',canPO:true})));
  }
  {
    const b=boot({pos:[legacy(75)]});b.run('prsDraw=()=>{globalThis.__kept=_prsMore;};_prsMore=allPOs[0];_prs.view="po";prsShow("PO-075")');
    s.ok('a PO changed in place by another screen (a note, a print): More is drawn fresh, not kept',b.run('__kept===null'));
  }
  s.section('who sees what');
  {
    const A=(u,r)=>boot({pos:LIVE,session:{u:u,role:r,name:u}});
    const f=A('faizan','packing').home();s.ok('packing is pointed at the QC Department, no POs',/data-por-restricted="1"/.test(f)&&/QC Department/.test(f)&&!/prs-pl/.test(f));
    for(const h of [f,A('faizan','packing').open('PO-070')])s.ok('and packing is not locked in: the menu button is there, no PO is shown',/data-do="menu"/.test(h)&&!/PO-070/.test(h));
    const h=A('arfat','manager').open('PO-070');s.ok('Arfat sees the PO, not the buttons',/PO-070/.test(h)&&!/data-do="to"/.test(h));
    for(const u of ['afnan','ammar','mustafa'])s.ok(u+' may say it',/data-do="to"/.test(A(u,'manager').open('PO-070')));
  }
  s.section('Scan');
  {
    const a=boot({pos:LIVE});a.home();a.el('prs').getClientRects=()=>[1];
    let T=1000;const keys=(txt,gap,target,o)=>{const e={target:target||{tagName:'BODY'},stopped:0,preventDefault(){this.stopped++;},stopPropagation(){}};for(const k of [...txt,'Enter']){T+=gap;a.ctx.__e=Object.assign(e,{key:k,timeStamp:T},o);a.run('_porScanKey(__e)');}T+=5000;return e;};
    const opened=(...x)=>{a.home();const e=keys(...x);return(a.run('_prs.view==="po"?_prs.list[_prs.i]:""'))+(e.stopped?'!':'');};
    s.ok('two in a row, with the cursor nowhere: both open',opened('PO-070',8)==='PO-070!'&&opened('071',8)==='PO-071!');
    keys('PO-072',8);s.eq('also from the screen of another PO',a.run('_prs.list[_prs.i]'),'PO-072');
    s.ok('the cursor on a button: the PO opens, the button is not pressed',opened('PO-070',8,{tagName:'BUTTON'})==='PO-070!');
    s.ok('typing slowly is no scan; a scan into another field is left alone',opened('PO-070',250)===''&&opened('PO-070',8,{tagName:'INPUT',type:'date',id:'prs-day'})===''&&opened('PO-070',8,{tagName:'TEXTAREA'})==='');
    s.ok('into the scan box: opens',opened('PO-070',8,{tagName:'INPUT',type:'text',id:'prs-q',select(){}})==='PO-070!');
    s.ok('a number that is not on file is said',opened('PO-999',8)==='!'&&/PO-999 is not on file/.test(a.run('__said.join()')));
    s.ok('letters that are no PO number do nothing',opened('hello',8)==='');
  }
  s.section('a vendor\'s gate pass, and Refresh');
  {
    const G=o=>Object.assign({id:'GP-7',poId:'PO-070',gpType:'garments',gpReason:'process',purpose:'Printing',dest:'Vendor <A>',ts:NOW-2*DAY,date:day(2),totalUnits:12,returnedQty:0,expectReturn:true,expectedBack:'2027-01-20'},o),r=g=>words(boot({pos:LIVE,passes:[g]}).open('PO-070'));
    s.ok('at the vendor since the pass day, with the pass and the day it is due',/2 days at Printing, Vendor &lt;A&gt;, since [^,]+ gate pass GP-7, due back 20 Jan/.test(r(G())),r(G()));
    s.ok('partly back: it stays, 8 of 12 back',/at Printing.*8 of 12 back/.test(r(G({returnedQty:8}))));
    s.ok('all back: from whom, nobody said where; damage never written as 0',/back from Vendor &lt;A&gt;, since [^.]+\. Nobody said where it went .*12 of 12 back, damage not counted/.test(r(G({returnedQty:12,expectReturn:false,closedAt:NOW-DAY,returnStatus:'Complete'}))));
    s.ok('closed short: 2 missing with the reason',/10 of 12 back, 2 missing \(burnt\)/.test(r(G({returnedQty:10,expectReturn:false,closedAt:NOW,closedShort:true,closeReason:'burnt'}))));
    const F=makeFs(),a=boot({pos:LIVE,passes:[G(),{id:'GP-9',poId:'PO-500',gpType:'garments',ts:5},{id:'GP-8',poId:'PO-071',gpType:'garments',ts:6}]});a.ctx.__f=F.api;
    LIVE.forEach(p=>F.put('pos/'+p.id,p));F.put('gatepasses/GP-7',G({returnedQty:5}));F.put('gatepasses/GP-10',G({id:'GP-10',poId:'PO-073',ts:NOW}));F.put('gatepasses/GP-9',{id:'GP-9',poId:'PO-500',ts:5});
    a.run('for(const k of ["db","collection","query","where","getDocs","getDoc","doc"])globalThis[k]=__f[k];');await a.run('_porReadAgain()');
    s.eq('Refresh reads the passes of the live POs only: new ones come, changed ones change, deleted ones go, the others stay',J(a.run('allPasses.map(g=>g.id+":"+(g.returnedQty||0))')),J(['GP-10:0','GP-7:5','GP-9:0']));
    s.ok('in one query for up to 30 POs',F.st.reads.filter(x=>/gatepasses/.test(x)).length===1);
  }
  s.section('the phone\'s own Back button');
  {
    const a=boot({pos:LIVE}),pop=d=>{a.run('history.state='+J(d?{prs:d}:null));a.state.listeners['window:popstate'].forEach(f=>f({}));return a.run('_prs.view');};
    a.el('prs').getClientRects=()=>[1];a.home();a.act('place','cut');a.act('open','PO-070','late');s.ok('each screen is one step',a.run('history.n')===2);
    s.eq('Back: the place',pop(1),'place');s.eq('Back: the first screen',pop(0),'floor');s.eq('Back at the first screen is left alone',pop(0),'floor');
    a.act('dates');const n=a.run('history.n');pop(0);s.ok('an open date box is closed first',a.run('_prs.dates')===false&&a.run('history.n')===n+1);
  }
  s.section('wiring');
  {
    const IX=read('index.html'),SW=read('sw.js');
    for(const f of ['po-registry','por-screens'])s.ok('js/'+f+'.js is loaded once and precached once',IX.split('/js/'+f+'.js?v=').length===2&&SW.split("'/js/"+f+".js'").length===2);
    s.ok('the screens come after the parts they use',['po-registry','po-track','po-marks'].every(f=>IX.indexOf('/js/'+f+'.js?v=')<IX.indexOf('/js/por-screens.js?v=')));
    for(const [f,re] of [['po-registry',/^(por|_por|POR_)/],['por-screens',/^(prs|_prs|PRS_|_PRS_)/]]){const src=read('js/'+f+'.js'),names=[];src.replace(/^(?:async )?(?:const|let|var|function)\s+([A-Za-z_$][\w$]*)/gm,(x,n)=>names.push(n));
      s.ok(f+': every top-level name has its prefix, none is written again on window',names.length>10&&names.every(n=>re.test(n))&&!names.some(n=>new RegExp('window\\.'+n+'\\s*=').test(src)),J(names.filter(n=>!re.test(n))));}
    s.ok('the screens write nothing themselves',!/updateDoc|setDoc|addDoc|deleteDoc|runTransaction/.test(read('js/por-screens.js')+read('js/po-registry.js')));
    const src=read('js/por-screens.js'),acts=new Set([...src.matchAll(/_prsBtn\('(\w+)'/g)].map(m=>m[1])),a=boot({});
    s.ok('every button has something to do, and nothing is left without a button',[...acts].every(x=>a.run('typeof _PRS_DO['+J(x)+']')==='function')&&a.run('Object.keys(_PRS_DO)').every(x=>acts.has(x)||new RegExp("pick\\('"+x+"'").test(src)),J([...acts]));
  }
  s.section('a PO that Production Ops opened in one of its tabs');
  {
    const a=boot({pos:[{id:'PO-7',fbKey:'PO-7',name:'Tee',qty:5,ts:Date.now(),flow:2,poStatus:'reserved'}]});
    a.run('globalThis.__out=0;');a.open('PO-7');a.run('_prs.out=()=>{__out++;};_prsUp(true)');
    s.ok('Close goes back to the tab, not to the first screen of the registry, and only once',a.run('__out')===1&&a.run('_prs.view')==='floor'&&a.run('_prs.out')===null);
    a.ctx.document.getElementById('prs').parentElement=a.el('box');a.run('currentPage="prod-ops"');a.open('PO-7');a.run('renderDetailPage=()=>{throw new Error("the page");};_poRedraw()');
    s.ok('after a save it is drawn again where it stands',/PO-7/.test(a.html())&&a.run('currentPage')==='prod-ops');
  }
  s.section('each guard undone once: a named check fails');
  for(const b of [
    ['the first line: how many are stuck, how many pieces','por-screens',"f.stuck==='stuck'","!!f.stuck"],
    ['one group for each place, the most stuck pieces first, with whom to ask','por-screens',"_prsPcs(b.l)-_prsPcs(a.l)","0"],
    ['a hostile name reaches the page as text','por-screens',"${E(f.name||'No name')}","${f.name||'No name'}"],
    ['a hostile name in the results is text','por-screens',"${_porEsc(f.name||f.code)}","${f.name||f.code}"],
    ['every picture has alt text','po-registry',"alt=\"'+_porEsc(alt)+'\" ",""],
    ['the POs could not be read: said, no numbers','po-registry',"  if(failed&&failed.indexOf('pos')>=0)return'error';",""],
    ['over 20 stuck: the 10 worst first','por-screens',"lots=red.length>PRS_LOTS,u","lots=false,u"],
    ['dates: the live POs of those days, what happened in them, what is left out','por-screens',"_prs.range?m.live.filter(f=>prsIn(f,_prs.range)):m.live","m.live"],
    ['never more than 40 old rows at once','por-screens',"rows.slice(0,S.shown)","rows"],
    ['Finished with pieces not counted: asked first, a double press is no answer, then saved','por-screens',"if(lack&&!S.ask)","if(false)"],
    ['somebody was faster: said, nothing written over','po-track',"if(last&&last.at!==was.at){","if(false){"],
    ['no internet: kept, never called saved, and the first screen says it waits','por-screens',"const l=potWaiting(),n=","const l=[],n="],
    ['5 of 12 at QC: it is at QC since that day, and the missing ones are said','por-screens',"${Q.rec>0?'. '+_porQcOf(f):''}",""]
  ]){
    const S0=read('js/'+b[1]+'.js');if(S0.indexOf(b[2])<0){s.ok('"'+b[0]+'": the source line is there',false);continue;}
    let r;try{r=await checks({[b[1]]:S0.split(b[2]).join(b[3])});}catch(e){r={};}
    s.ok('undone, "'+b[0]+'" fails',r[b[0]]!==true);
  }
  return s;
};
