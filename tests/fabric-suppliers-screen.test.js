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
    a.run('_posLoadAt-=13*3600000');await a.run('_fspOpen()');eq('the rolls are 12 hours old: they too',a.reads.slice(6).sort(),['fabric_book 3','fabric_inventory 5','fabric_movements?subtype 1','fabricin 5','gatepasses?gpReason 1']);
    a.reads.length=0;a.run("_fsp.view='price'");page(a);a.run("_FSP_PG.typed({value:'77'},'fp','FAB-004')");a.db.fabricin['FAB-006']=mk.rec('FAB-006','Akhlaq',1,'Fleece',320,'Navy','kg',9,1);await a.run('_fspOpen(true)');
    s.ok('Refresh reads only these five, brings what is new, and keeps typed text',a.reads.length===5&&/FAB-006/.test(page(a))&&/value="77"/.test(page(a)),a.reads);s.ok('the time is shown',/Updated \d\d:\d\d/.test(plain(page(a))));
    a.ctl.noRead=true;await a.run('_fspOpen(true)');s.ok('a refused read is said; the last figures stay',/did not let this login read/.test(page(a))&&/last ones that were read/.test(page(a))&&/FAB-006/.test(page(a)));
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
