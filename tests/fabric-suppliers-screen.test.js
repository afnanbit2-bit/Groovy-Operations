/* Accounts > Fabric suppliers, the screen and its saves (js/fabric-suppliers.js): who opens it, reads, one save per press, stale rows, the flows. The sums are in fabric-suppliers-core.test.js. */
'use strict';
const fs=require('fs'),path=require('path'),harness=require('./harness'),mk=require('./fabric-suppliers-seed');
const J=JSON.stringify,ROOT=path.join(__dirname,'..'),{day}=mk;

module.exports=async function(){
  const s=harness.suite('fabric-suppliers-screen'),eq=(n,a,b)=>s.eq(n,J(a),J(b));
  const plain=h=>h.replace(/&nbsp;|\u00a0/g,' ').replace(/<[^>]+>/g,' ').replace(/\s+/g,' '),page=a=>a.run('_fspHTML()'),dlg=a=>a.run('_vnaDlgHTML()'),rows=(a,k)=>Object.values(a.db.fabric_book).filter(d=>d.kind===k);
  const type=(a,k,id,d)=>a.run(`_vna.dlg={type:'${k}',id:${J(id||'')},d:Object.assign(_VNA_NEW['${k}'](${J(id||'')}),${J(d||{})}),start:'',err:'',field:''}`),save=a=>a.run('_vnaSave()'),err=a=>a.run('_vna.dlg&&[_vna.dlg.field,_vna.dlg.err]');
  const open=async(u,o)=>{const a=mk(u,o);await a.run('_fspOpen()');return a;};
  /* Three suppliers set up by Afnan through the dialog, then the book is given to whoever looks. */
  const A=await open('afnan');type(A,'fsup','JR Trader',{name:'JR Traders',names:['JR Trader'],date:day(60),amount:'5000'});await save(A);type(A,'fsup','Daniyal Twill',{date:day(60),amount:'-2000'});await save(A);type(A,'fsup','Akhlaq',{date:day(60),amount:'0'});await save(A);
  const BOOK=()=>JSON.parse(J(Object.values(A.db.fabric_book)));

  s.section('who opens it');
  for(const [u,see,nav] of [['afnan',1,1],['ammar',1,1],['claude',0,1],['mustafa',0,0],['raees',0,0],['uzaib',0,0],['sami',0,0]]){
    const a=mk(u,{world:{fabric_book:BOOK()}}),m={innerHTML:''};a.app.ctx.M=m;eq(u+(nav?' has':' has no')+' menu line',a.run('fspCanSee()'),!!nav);a.run('fspRenderPage(M)');for(let i=0;i<20;i++)await null;await new Promise(r=>setImmediate(r));
    if(see)s.ok('... and the figures',/We owe, today/.test(page(a))&&/Rs 5,000/.test(plain(page(a))));
    else{eq('... nothing is read',a.reads,[]);s.ok('... no figure',!/Rs|JR|Fabric worth/.test(plain(nav?page(a):m.innerHTML))&&(nav?/This login can't see fabric costs/.test(page(a)):/for Afnan and Ammar/.test(m.innerHTML)));
      let no='';await a.run("_fspSave({id:'x',data:{kind:'payment',no:'x'},was:null})").catch(e=>{no=e.message;});eq('... and no save',[!!no,a.ctl.saves],[true,undefined]);}
  }
  {
    const sh=harness.loadApp({files:['js/shared.js'],session:{u:'x'},currentPage:'home'}),nav=(v,f)=>{sh.ctx.vnaCanSee=()=>v;sh.ctx.fspCanSee=()=>f;return sh.run('_vnaNavSectionHTML()');};
    eq('the submenu is as high as its lines',[nav(true,true),nav(true,false),nav(false,false)].map(h=>[(/data-h="(\d+)"/.exec(h)||[])[1]||'',/nav-vendor-accounts/.test(h),/nav-fabric-suppliers/.test(h)]),[['96',true,true],['48',true,false],['',false,false]]);
  }

  s.section('setting up');
  eq('three suppliers, each saved once',[rows(A,'supplier').length,A.ctl.saves],[3,3]);
  type(A,'fsup','',{name:'Another',names:['jr trader'],amount:'0'});await save(A);s.ok('a spelling that belongs to another is refused',/belongs to JR Traders/.test(err(A)[1])&&A.ctl.saves===3);
  {const b=await open('ammar');s.ok('Ammar: who does it, no button',/Afnan does this first/.test(page(b))&&!/data-a="fsup"/.test(page(b)));type(b,'fsup','',{name:'X',amount:'0'});await save(b);s.ok('... nor a save',/Only Afnan enters this/.test(err(b)[1])&&!b.ctl.saves);}

  s.section('reads: small, by themselves after 12 hours, and only this page');
  {
    const a=await open('afnan',{world:{fabric_book:BOOK()}});eq('opening: the book and the returns; receipts and rolls are in the app',a.reads,['fabric_book 3','fabric_movements?subtype 1','gatepasses?gpReason 1']);
    await a.run('_fspOpen()');eq('again: nothing',a.reads.length,3);a.run('_fsp.at-=12*3600000');await a.run('_fspOpen()');eq('the book is 12 hours old: it is read again',a.reads.length,6);
    a.run('_posLoadAt-=13*3600000;_fsp.recAt=_posLoadAt');await a.run('_fspOpen()');eq('the rolls are 12 hours old: they too',a.reads.slice(6).sort(),['fabric_book 3','fabric_inventory 5','fabric_movements?subtype 1','fabricin 5','gatepasses?gpReason 1']);
    a.reads.length=0;a.run("_fsp.view='price'");page(a);a.run("_FSP_PG.typed({value:'77'},'fp','FAB-004')");a.db.fabricin['FAB-006']=mk.rec('FAB-006','Akhlaq',1,'Fleece',320,'Navy','kg',9,1);await a.run('_fspOpen(true)');
    s.ok('Refresh reads only these five, brings what is new, and keeps typed text',a.reads.length===5&&/FAB-006/.test(page(a))&&/value="77"/.test(page(a)),a.reads);s.ok('the time is shown',/Updated \d\d:\d\d/.test(plain(page(a))));
    a.ctl.noRead=true;await a.run('_fspOpen(true)');s.ok('a refused read is said; the last figures stay',/did not let this login read/.test(page(a))&&/Could not refresh/.test(page(a))&&/These are the figures of \d\d:\d\d/.test(page(a))&&/FAB-006/.test(page(a)));
    const b=mk('afnan',{world:{fabric_book:BOOK()}});b.ctl.reading=async q=>{if(q.col==='fabric_book'){b.ctl.reading=null;b.run("_fsp.mine.push({kind:'adjust',no:'A-x',rev:1})");}};await b.run('_fspOpen()');eq('saved while it was being read: still there',b.run("_fsp.book.some(d=>d.no==='A-x')"),true);
    const c=mk('afnan');c.run('_posLoadAt=null');await c.run('_fspOpen()');eq('the app is still reading its rolls: wait, read nothing twice',c.reads,[]);
  }

  s.section('entering a price');
  {
    const a=await open('afnan',{world:{fabric_book:BOOK()}});a.run("_fsp.view='price'");s.ok('the receipts that need one',/FAB-004/.test(page(a))&&/value=""/.test(page(a)));
    const put=v=>{a.run("_FSP_PG.typed({value:'"+v+"'},'fp','FAB-004')");return a.run("Promise.all([_fspPrice('FAB-004'),_fspPrice('FAB-004')])");};
    for(const v of ['','abc','-4']){await put(v);s.ok('refused: "'+v+'"',!!a.run("_fsp.row['FAB-004'].err")&&!a.ctl.saves&&/aria-invalid/.test(page(a)));}
    a.ctl.after=()=>{a.ctl.after=null;throw new Error('offline');};await put('700.50');s.ok('the answer was lost: the text stays',a.ctl.saves===1&&a.run("_fsp.row['FAB-004'].d.rate")==='700.50');
    await a.run("_fspPrice('FAB-004')");eq('pressed again: saved once',[a.ctl.saves,a.db.fabric_book['P-FAB-004'].amount,a.run("!!_fsp.row['FAB-004']")],[1,56040,false]);
    s.ok('no amount in the log',a.logs.length===1&&/Akhlaq, FAB-004/.test(a.logs[0])&&!/56|700/.test(a.logs[0]),a.logs);
    eq('no price on the records everybody reads',['fabricin','fabric_inventory','fabric_movements'].some(c=>/rate|price|amount|cost/i.test(J(a.db[c]))),false);
    await a.run("_fspPrice('FAB-002')");a.run("_FSP_PG.typed({value:'500'},'fp','FAB-002')");await a.run("_fspPrice('FAB-002')");s.ok('the next receipt of this supplier and fabric has the last price in its box',/id="fsp-p-FAB-001"[^>]*value="500"/.test((a.run('_fsp.all=true'),page(a))));eq('... and is not saved by itself',a.db.fabric_book['P-FAB-001'],undefined);
    a.db.fabric_book['P-FAB-005']=JSON.parse(J(a.db.fabric_book['P-FAB-002']).replace(/FAB-002/g,'FAB-005'));a.run("_FSP_PG.typed({value:'600'},'fp','FAB-005')");await a.run("_fspPrice('FAB-005')");eq('somebody was first: that price stays',a.db.fabric_book['P-FAB-005'].rate,500);
    type(a,'fbuy','FAB-003',{unit:'kg',qty:'120',rate:'900'});s.ok('billed in kilos, kept in metres: the cost of a metre is shown',/In stock that is Rs 360 a metre/.test(plain(dlg(a))),plain(dlg(a)));await save(a);eq('saved',[a.db.fabric_book['P-FAB-003'].amount,a.db.fabric_book['P-FAB-003'].recv],[108000,300]);
    type(a,'fbuy','P-FAB-004',{rate:'650'});await save(a);eq('an edit needs a reason',err(a)[0],'reason');type(a,'fbuy','P-FAB-004',{rate:'650',reason:'Discount'});a.db.fabric_book['P-FAB-004'].rev=5;await save(a);s.ok('a stale row is refused, and read again',/Somebody else changed this/.test(err(a)[1])&&a.run("_fsp.book.find(d=>d.no==='P-FAB-004').rev")===5);
    await save(a);eq('then saved over the new one',[a.db.fabric_book['P-FAB-004'].rev,a.db.fabric_book['P-FAB-004'].amount],[6,52000]);type(a,'fhist','P-FAB-004');s.ok('the change is in its history',/Price: Rs 700.5 to Rs 650/.test(plain(dlg(a)))&&/Discount/.test(dlg(a)),plain(dlg(a)));
  }

  s.section('returns, payments, adjustments, void');
  {
    const a=await open('afnan',{world:{fabric_book:BOOK()}}),jr=a.run("fscSuppliers(_fsp.book).find(x=>x.name==='JR Traders').no");a.run("_fsp.view='price'");s.ok('both returns wait',/Gate pass GP-7/.test(page(a))&&/Returns tab/.test(page(a)));
    type(a,'fback','R-mv1-FAB-001',{rate:'400'});s.ok('what it takes off',/Takes Rs 24,000 off/.test(plain(dlg(a))));await Promise.all([save(a),save(a)]);eq('credited once, and no longer waiting',[rows(a,'back').length,a.run('_fsp.C.wait.length'),a.run(`fscBalance(_fsp.book,'${jr}')`)],[1,1,-19000]);
    a.run(`_fsp.view='supplier';_fsp.supplier='${jr}'`);for(const t of ['ledger','unpaid','off']){a.run(`_fsp.tab='${t}'`);s.ok(t+' draws',/<table/.test(page(a)));}
    type(a,'fpay','',{amount:'700',method:'bank'});await save(a);eq('by bank without a proof is refused',err(a)[0],'proof');a.run("_vna.dlg.file={name:'r.jpg',type:'image/jpeg',size:900}");a.ctl.before=()=>{a.ctl.before=null;throw new Error('offline');};await save(a);s.ok('the line was lost after the upload: the dialog stays',!!a.run('_vna.dlg')&&a.ctl.ups===1);
    await save(a);eq('again: one payment, the file went up once',[rows(a,'payment').length,a.ctl.ups,rows(a,'payment')[0].proof.format],[1,1,'jpg']);const p=rows(a,'payment')[0].no;await a.run(`_vnaPg.proofUrl(_vnaRowOf('${p}'))`);eq('its proof is asked from the fabric book',a.ctl.fn.book,'fabric_book');
    type(a,'fpay',p,{amount:'800',reason:'Typed wrong'});await save(a);eq('edited, the proof stays',[a.db.fabric_book[p].amount,!!a.db.fabric_book[p].proof,a.db.fabric_book[p].edits[0].before.amount],[800,true,700]);
    type(a,'fadj','',{kind:'off',amount:'50',note:'Short'});await save(a);eq('an adjustment, less',rows(a,'adjust').map(d=>d.amount),[-50]);type(a,'fvoid',rows(a,'adjust')[0].no,{reason:' '});await save(a);eq('a void needs a reason',err(a)[0],'reason');
    type(a,'fvoid',rows(a,'adjust')[0].no,{reason:'Twice'});await save(a);eq('void, still there',rows(a,'adjust').map(d=>[d.status,d.voidReason]),[['void','Twice']]);
    const key='drill__260gsm__olive';type(a,'frate',key,{rate:'300'});await save(a);eq('a typed price gives worth to a roll without a receipt',a.run(`_fsp.C.worth.fabrics.find(f=>f.key==='${key}').worth`),9000);a.run(`_fsp.view='worth';_fsp.open['${key}']=true`);s.ok('fabric worth draws, with its rolls',/D1/.test(page(a))&&/Typed price/.test(page(a)));
    eq('Excel: the ledger ends at the balance',a.run(`fscExport({book:_fsp.book,supplier:_fspS('${jr}'),range:{},who:_vnaWho,what:_fspWhat})[1].rows.pop()[9]`),a.run(`fscBalance(_fsp.book,'${jr}')`));
    const b=await open('ammar',{world:{fabric_book:JSON.parse(J(Object.values(a.db.fabric_book)))}});b.run(`_fsp.view='supplier';_fsp.supplier='${jr}'`);s.ok('Ammar pays, and enters nothing else',/data-a="fpay"/.test(page(b))&&!/data-a="(fsup|fadj|fbuy|fback)"/.test(page(b)));
    type(b,'fpay','',{amount:'100',method:'cash'});await save(b);eq('... his payment is saved',rows(b,'payment').length,2);type(b,'fadj','',{amount:'1',note:'x'});await save(b);s.ok('... his adjustment is not',/Only Afnan/.test(err(b)[1]));
    a.db.gatepasses['GP-7'].voided=true;type(a,'fback','R-GP-7-FAB-004',{rate:'100'});await save(a);await a.run('_fspOpen(true)');a.run("_fsp.view='over'");s.ok('a voided pass with a credit is flagged, with one tap',/GP-7 was voided/.test(plain(page(a)))&&/Take the credit off/.test(page(a)));await a.run("_fspFixIt('R-GP-7-FAB-004')");eq('... which takes the credit off',a.db.fabric_book['R-GP-7-FAB-004'].status,'void');
  }

  s.section('one part of a read fails, or the device answers for the server: nothing is worked out from it');
  const jrOf=a=>a.run("fscSuppliers(_fsp.book).find(x=>x.name==='JR Traders').no"),flags=a=>JSON.parse(a.run('JSON.stringify(_fsp.C.flags.map(f=>f.why.join()))'));
  const K=await open('afnan',{world:{fabric_book:BOOK()}});type(K,'fback','R-mv1-FAB-001',{rate:'400'});await save(K);type(K,'fbuy','FAB-002',{rate:'500'});await save(K);
  const FULL=()=>JSON.parse(J(Object.values(K.db.fabric_book)));
  for(const col of ['fabric_book','fabric_movements','gatepasses','fabricin','fabric_inventory'])for(const how of ['reading','cache']){
    const set=a=>{if(how==='cache')a.ctl.cache=q=>q.col===col;else a.ctl.reading=async q=>{if(q.col===col)throw new Error('offline');};};
    const a=mk('afnan',{world:{fabric_book:FULL()}});a.run("_posLoadFailed=['fabricin']");set(a);await a.run('_fspOpen()');
    s.ok(`${col}, ${how}: first time, no figure and no flag`,a.run('!_fsp.C&&!_fsp.book&&!_fsp.at')&&/Try again/.test(page(a))&&!/Take the credit off|Void this price/.test(page(a)));
    a.ctl.cache=a.ctl.reading=null;await a.run('_fspOpen()');eq('... the next opening heals it',[flags(a),a.run('_fsp.fail')],[[],'']);
    const at=a.run('_fsp.at-=20*3600000');set(a);a.db.fabric_movements={};await a.run('_fspOpen(true)');s.ok('... later: the old figures with their own time',a.run('_fsp.at')===at&&!flags(a).length&&/Could not refresh/.test(page(a))&&a.run('_fspDue()'));
  }
  {
    const a=mk('afnan',{world:{fabric_book:FULL()}});a.run("allFabricIn=[];_POS_LOADS.find(j=>j.name==='fabricin').cached=true");await a.run('_fspOpen()');eq('the app started with no internet: its receipts are read from the server',[flags(a),a.run('allFabricIn.length')],[[],5]);
    a.run("allFabricIn=[];_POS_LOADS.find(j=>j.name==='fabricin').cached=true;_fspCalc()");eq('the app took a device copy later: the last good receipts stay',flags(a),[]);
    const p=harness.loadApp({files:['js/pos.js'],session:{u:'x'},currentPage:'x'});p.ctx.L=[{name:'a',run:async()=>({metadata:{fromCache:true}}),apply(){}},{name:'b',run:async()=>({metadata:{fromCache:false}}),apply(){}}];await p.run('_posRunLoads(L)');eq('the app marks what the device answered',p.ctx.L.map(j=>j.cached),[true,false]);
    const b=await open('afnan',{world:{fabric_book:FULL()}});b.run('_fsp.at-=11*3600000');b.db.fabric_movements={};b.db.fabric_book['P-FAB-002'].rev=5;type(b,'fbuy','P-FAB-002',{rate:'1',reason:'x'});await save(b);s.ok('somebody else was first: the returns are read again too, not only the book',/Somebody else/.test(err(b)[1])&&flags(b).length===1&&b.run('Date.now()-_fsp.at')<60000);
    const v=await open('afnan',{world:{fabric_book:FULL()}});v.ctl.reading=async q=>{if(q.col==='gatepasses'){v.ctl.reading=null;v.run("_fsp.mine.push(Object.assign({},_fsp.book.find(d=>d.no==='P-FAB-002'),{status:'void'}))");}};await v.run('_fspOpen(true)');eq('voided here while it was being read: stays void',v.run("_fsp.book.find(d=>d.no==='P-FAB-002').status"),'void');
  }

  s.section('a credit is compared with the return as it was seen');
  {
    const ret=(a,x)=>{Object.assign(a.db.fabric_inventory['jersey__220gsm__black'].rolls[1],x);return a.run('_fspOpen(true)');},ak=a=>a.run("fscSuppliers(_fsp.book).find(x=>x.name==='Akhlaq').no"),row=a=>a.db.fabric_book['R-mv1-FAB-001'];
    const a=await open('afnan',{world:{fabric_book:BOOK()}});type(a,'fback','R-mv1-FAB-001');s.ok('no price known: said',/What was paid for it is not known/.test(dlg(a)));{const k=await open('afnan',{world:{fabric_book:FULL()}});type(k,'fback','R-GP-7-FAB-004');k.run("_fsp.C.returns.find(r=>r.fab==='FAB-004').rate=700");s.ok('... known: said too',/The price is what was paid/.test(dlg(k)));}
    type(a,'fback','R-mv1-FAB-001',{rate:'400',qty:'55',vendor:ak(a)});await save(a);eq('less, and to another supplier, on purpose: no flag',flags(a),[]);
    type(a,'fback','R-mv1-FAB-001',{rate:'410',reason:'x'});await save(a);eq('edited: still none',[flags(a),row(a).qty,row(a).rcpt.qty],[[],55,60]);
    await ret(a,{weight:58});s.ok('the return says 58 now: flagged, with both answers',/60 kg then, 58 kg now/.test(flags(a)[0])&&/Use the new details/.test(page(a))&&/Keep the credit/.test(page(a)));
    await a.run("_fspFixIt('R-mv1-FAB-001',true)");eq('Keep the credit',[row(a).qty,row(a).rcpt.qty,row(a).vendor===ak(a),flags(a)],[55,58,true,[]]);
    await ret(a,{weight:50});await a.run("_fspFixIt('R-mv1-FAB-001')");eq('Use the new details: the quantity follows, the chosen supplier stays',[row(a).qty,row(a).amount,row(a).vendor===ak(a),flags(a)],[50,20500,true,[]]);
  }

  s.section('suppliers: an old name, two open pages, a table that adds up');
  {
    const a=await open('afnan',{world:{fabric_book:BOOK()}}),jr=jrOf(a);type(a,'fsup',jr,{name:'Junaid Fabrics',reason:'Full name'});await save(a);s.ok('the old name stays as a spelling',a.db.fabric_book[jr].names.includes('JR Traders')&&a.run("fscSupplierOf(_fsp.book,'jr traders').name")==='Junaid Fabrics');
    const d={date:day(60),amount:'9000'},x=mk('afnan'),y=mk('afnan');await x.run('_fspOpen()');await y.run('_fspOpen()');type(x,'fsup','Akhlaq',d);await save(x);y.db.fabric_book=x.db.fabric_book;type(y,'fsup','',Object.assign({name:' AKHLAQ '},d,{amount:'1'}));await new Promise(r=>setTimeout(r,5));await save(y);
    s.ok('made in a second page: refused, one supplier',/Somebody else/.test(err(y)[1])&&Object.keys(y.db.fabric_book).length===1);await save(y);s.ok('... and then said by name',/belongs to Akhlaq/.test(err(y)[1]));
    const b=await open('afnan',{world:{fabric_book:FULL()}}),n=t=>Number(t.replace(/[^\d-]/g,'')),sums=()=>[...page(b).matchAll(/<tr class="go" data-k="S-[\s\S]*?<\/tr>/g)].map(m=>{const c=l=>{const v=new RegExp('data-l="'+l+'[^"]*">([^<]*)(<span class="vna-sub">paid ahead)?').exec(m[0]);return v?n(v[1])*(v[2]?-1:1):0;};return[c('Owed before')+c('Bought')-c('Went back')+c('Adjusted')-c('Paid'),c('Left to pay')];});
    type(b,'fpay','',{amount:'700',method:'cash'});b.run(`_fsp.supplier='${jr}'`);await save(b);b.run("_fsp.view='over'");
    for(const r of ["{key:'all',from:'',to:''}",`{key:'custom',from:'${day(20)}',to:''}`,`{key:'custom',from:'${day(20)}',to:'${day(7)}'}`]){b.run('_vna.range='+r);const L=sums();s.ok('every row adds up, '+r,L.length===3&&L.every(([p,q])=>p===q)&&L.some(([p])=>p),L);}
    const S=(no,am)=>({kind:'supplier',no,vendor:no,name:no,names:[],date:day(60),amount:am,status:'posted',edits:[]}),B=[S('S-a',0),S('S-b',500),{kind:'purchase',no:'P-1',fab:'1',vendor:'S-a',date:day(9),amount:1000,status:'posted',ts:1},{kind:'back',no:'R-1',src:'m',fab:'1',vendor:'S-b',date:day(5),amount:300,status:'posted',ts:2}];
    eq('a credit to another supplier: "Not paid yet" adds up to the balance',['S-a','S-b'].map(k=>[b.V('fscUnpaid',B,k).reduce((t,q)=>t+q.left,0),b.V('fscBalance',B,k)]),[[1000,1000],[200,200]]);
  }

  s.section('returns that returned nothing');
  {
    const a=mk('afnan',{world:{fabric_book:BOOK()}}),up="_fabInvUpsert({fabType:'Jersey',gsm:220,color:'Black',unit:'kg',supplierReturnRollCodes:['J2'],reason:'x'}).then(()=>'saved',e=>e.message)";s.ok('the same roll again: refused, nothing written',/J2 \(returned supplier\)/.test(await a.run(up))&&!a.ctl.saves);
    a.db.fabric_movements.old={type:'out',subtype:'return_out',fabType:'Jersey',gsm:220,color:'Black',unit:'kg',qty:0,rollCodes:[],ts:mk.ts(1)};await a.run('_fspOpen()');eq('an old empty one is not offered for a credit',a.run('_fsp.C.returns.length'),2);
  }

  s.section('Back, the bar, full screen and closing a dialog, as in Vendors');
  {
    const T=mk.tab(),a=mk('afnan',{tab:T,world:{fabric_book:FULL()}});await a.run('_fspOpen()');const back=()=>a.app.ctx.history.back(),at=()=>JSON.parse(a.run('JSON.stringify([_fsp.view,_fsp.tab,_vna.q,_vna.range.key])')),jr=jrOf(a),go=x=>a.run('_VNA_DO.'+x),n=()=>a.ctl.steps.length;
    s.ok('the first view: where we are and full screen, no Back',/Accounts \/ Fabric suppliers/.test(plain(page(a)))&&/data-a="full"/.test(page(a))&&!/data-a="back"/.test(page(a)));
    go("range('month')");go("fgo('price')");a.run("_vna.q='flee'");go(`fopen('${jr}')`);s.ok('a supplier: back to where we came from',/Back to Prices to enter/.test(plain(page(a)))&&/Accounts \/ Fabric suppliers \/ JR Traders/.test(plain(page(a))),plain(page(a)).slice(0,200));eq('its page starts without the search',at(),['supplier','ledger','','month']);
    go("ftab('unpaid')");const k=n();go("fgo('worth')");go('back()');eq('Back: the same tab and dates, no new step',[at(),n()],[['supplier','unpaid','','month'],k]);back();eq('Back of the browser: the prices, with the search',at(),['price','ledger','flee','month']);back();eq('... then the overview',at(),['over','ledger','','month']);
    a.ctl.steps.length=0;a.ctl.steps.push({state:null});a.run(`_fsp.view='supplier';_fsp.supplier='${jr}'`);s.ok('no step before it (after a reload): Back goes to the overview',/Back to Overview/.test(plain(page(a))));go('back()');eq('... it does',at()[0],'over');
    go('full()');s.ok('full screen has a way out',/Exit full screen/.test(plain(page(a))));go("fgo('worth')");s.ok('... and stays on the next view',/Exit full screen/.test(plain(page(a))));
    for(const [t,id] of [['fsup','Akhlaq'],['fsup',jr],['fbuy','P-FAB-002'],['fback','R-mv1-FAB-001'],['fpay',''],['fadj',''],['frate','drill__260gsm__olive'],['fvoid','P-FAB-002'],['fhist','P-FAB-002']]){a.run(`_fsp.supplier='${jr}'`);type(a,t,id);s.ok(t+': a cross, no Cancel, nothing about invoices',/data-a="close"[^>]*aria-label="Close"/.test(dlg(a))&&!/>(Cancel|Close)</.test(dlg(a))&&!/invoice/i.test(dlg(a)));}
    const start=()=>a.run('_vna.dlg.start=JSON.stringify(_vna.dlg.d);_fsp.back=true'),keep=()=>a.run('_FSP_PG.keep()');type(a,'fpay','');start();go('close()');eq('nothing typed: the cross closes it',a.run('!!_vna.dlg'),false);
    type(a,'fpay','');start();a.run("_vna.dlg.d.amount='700'");keep();const m=n();back();eq('typed, then Back: asked first, the page stays',[a.run('_vna.dlg.leave'),a.run('_vna.dlg.d.amount'),at()[0],n(),!!T.getItem('gv-fsp-afnan')],[true,'700','worth',m,true]);s.ok('... with both answers',/Close without saving\?/.test(plain(dlg(a)))&&/data-a="stay"/.test(dlg(a))&&/data-a="leave"/.test(dlg(a)));
    go('stay()');eq('Keep it open',[a.run('_vna.dlg.leave'),a.run('_vna.dlg.d.amount')],[false,'700']);go('leave()');keep();eq('do not save: closed, and not kept',[a.run('!!_vna.dlg'),T.getItem('gv-fsp-afnan')],[false,null]);
    a.ctl.steps.length=0;a.ctl.steps.push({state:null});a.run("_vnaMark();_vna.q='jers';_vna.range.key='last';currentPage='vendor-accounts';_vnaTurn(_VNA_PG);_vnaMark()");eq('Vendors has its own search and dates, and its own step',[a.run('[_vna.q,_vna.range.key].join()'),n()],[',all',2]);
    a.run("currentPage='fabric-suppliers';_vnaTurn(_FSP_PG)");eq('... and here they are as they were',a.run('[_vna.q,_vna.range.key].join()'),'jers,last');
    a.app.ctx.M={innerHTML:''};a.run('document.body.classList.toggle("vna-full",true);_vnaMount(M,_FCT_PG)');eq('the roll count has no button for it, so full screen ends there',a.run('document.body.classList.contains("vna-full")'),false);
  }

  s.section('typed and not saved: a reload brings it back');
  {
    const T=mk.tab(),again=async(book,u)=>{const a=mk(u||'afnan',{tab:T,world:{fabric_book:book||BOOK()}});a.run('_fsp.back=false');await a.run('_fspOpen()');return a;},keep=a=>a.run('_FSP_PG.keep()'),key='gv-fsp-afnan';
    let a=await again();a.run("_fsp.view='price'");page(a);a.run("_FSP_PG.typed({value:'77'},'fp','FAB-004')");keep(a);a=await again();s.ok('a price on its line',/value="77"/.test((a.run("_fsp.view='price'"),page(a))));
    const jr=jrOf(a);a.run(`_fsp.view='supplier';_fsp.supplier='${jr}'`);type(a,'fpay','',{amount:'700',method:'cash'});keep(a);
    const o=await again(null,'ammar');eq('not shown to another login',[o.run('!!_vna.dlg'),o.run('Object.keys(_fsp.row).length')],[false,0]);
    a=await again();eq('a payment, on the page of its supplier',[a.run('_vna.dlg.d.amount'),a.run('_fsp.supplier')===jr],['700',true]);
    a.ctl.after=()=>{throw new Error('offline');};await save(a);keep(a);const book=JSON.parse(J(Object.values(a.db.fabric_book)));a=await again(book);s.ok('it was saved, only the answer was lost: said so, not offered twice',!a.run('_vna.dlg')&&a.toasts.some(t=>/is saved/.test(t))&&rows(a,'payment').length===1);
    await a.run("_fspPrice('FAB-004')");keep(a);eq('all saved: nothing is kept',T.getItem(key),null);
    type(a,'fadj','',{amount:'5'});keep(a);s.ok('kept',!!T.getItem(key));a.run('_vna.dlg=null');keep(a);eq('closing clears it',T.getItem(key),null);
    a=await again();type(a,'fbuy','FAB-002',{rate:'9'});keep(a);a=await again(FULL());s.ok('somebody else entered it: closed, and said',!a.run('_vna.dlg')&&a.toasts.some(t=>/somebody else/.test(t)));
    type(a,'fbuy','P-FAB-002',{rate:'9',reason:'x'});keep(a);const c=FULL();c.find(d=>d.no==='P-FAB-002').rev=2;a=await again(c);s.ok('an edit of a row that changed: back, with a warning',a.run('_vna.dlg.d.rate')==='9'&&/Somebody else changed/.test(err(a)[1]));
    T.removeItem('u');mk('afnan',{tab:T});eq('signed out: gone',T.getItem(key),null);s.ok('never in localStorage',!/localStorage[.[]/.test(fs.readFileSync(path.join(ROOT,'js/fabric-suppliers.js'),'utf8')));
  }

  s.section('wired in');
  {
    const R=f=>fs.readFileSync(path.join(ROOT,f),'utf8'),sh=R('js/shared.js');
    for(const f of ['js/fabric-suppliers-core.js','js/fabric-suppliers.js','js/fabric-count.js','css/fabric-suppliers.css'])s.ok(f+' is loaded and kept for offline',R('index.html').includes(f)&&R('sw.js').includes(f));
    s.ok('page, bug report name, phone menu',/fspRenderPage\(m\)/.test(sh)&&/'Accounts, Fabric suppliers'/.test(sh)&&/'fabric-suppliers':'more'/.test(sh));
    for(const f of ['js/fabric-suppliers.js','js/fabric-count.js'])s.ok(f+': no em-dash, no inline handler',!/—/.test(R(f))&&!/\son[a-z]+="/.test(R(f)));
    s.ok('the styles name no colour of their own',!/#[0-9a-f]{3,8}\b(?![^{]*\{)|rgba?\(/i.test(R('css/fabric-suppliers.css').replace(/\/\*[^]*?\*\//g,'')));
    s.ok('the private backup keeps the book',/'fabric_book'/.test(R('netlify/functions/ma-backup.js')));
  }
  return s;
};
