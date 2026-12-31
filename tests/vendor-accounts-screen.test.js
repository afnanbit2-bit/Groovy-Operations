/* Accounts > Vendors, the screen (js/vendor-accounts.js): who opens it, what each person sees, the flows, typed text. The sums are in vendor-accounts-core.test.js, the saves in vendor-accounts-data.test.js. */
'use strict';
const fs=require('fs'),path=require('path'),harness=require('./harness'),mk=require('./vendor-accounts-seed');
const J=JSON.stringify,ROOT=path.join(__dirname,'..');

module.exports=async function(){
  const s=harness.suite('vendor-accounts-screen'),eq=(n,a,b)=>s.eq(n,J(a),J(b));
  const plain=h=>h.replace(/&nbsp;|\u00a0/g,' ').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ');
  const page=a=>a.app.run('_vnaHTML()'),dlg=a=>a.app.run('_vnaDlgHTML()'),open=async(a,v)=>{await a.app.run('_vnaOpen()');a.app.run(`_vna.view='vendor';_vna.vendor='${v||'V-asg01'}'`);};
  const type=(a,k,id,d,more)=>a.app.run(`_vna.dlg={type:'${k}',id:'${id||''}',d:Object.assign((_VNA_NEW['${k}']||(()=>({})))('${id||''}'),${J(d||{})}),start:'',err:'',field:''};${more||''}`),err=a=>a.app.run('_vna.dlg&&[_vna.dlg.field,_vna.dlg.err]');
  const FILE="_vna.dlg.file={name:'r.jpg',type:'image/jpeg',size:900}";

  const MOVED=['pos?ts','pos?editedAt','pos?cutAt','pos?cancelledAt','gatepasses?ts','gatepasses?closedAt','returns?ts'];

  s.section('who opens it');
  for(const [u,see,led] of [['mustafa',1,0],['afnan',1,1],['ammar',1,1],['claude',1,1],['raees',0,0],['umair',0,0],['arfat',0,0],['uzaib',0,0]]){
    const a=mk(u),m={innerHTML:''};a.app.ctx.M=m;eq(u+' '+(see?'sees it':'does not'),a.app.run('vnaCanSee()'),!!see);
    if(see){await open(a);eq(u+(led?' has':' has no')+' ledger and set-up',[/<h2>Ledger/.test(page(a)),(a.app.run("_vna.view='list'"),/data-a="setup"/.test(page(a)))],[!!led,!!led]);}
    else{a.app.run('vnaRenderPage(M)');s.ok('… and is refused, nothing is read',/Accounts are for Afnan, Ammar and Mustafa/.test(m.innerHTML)&&!a.reads.length);eq('… nor any price in the Product Library',[a.app.run("vnaLibHTML({code:'T0',name:'x'})"),a.reads.length],['',0]);}
  }
  {
    const a=mk('claude');await open(a);type(a,'pay','',{amount:'500',method:'cash'});await a.app.run('_vnaSave()');
    s.ok('the test login looks only: nothing is saved',!a.ctl.saves&&/Only Afnan/.test(err(a)[1]));
  }

  s.section('before the set-up');
  {
    const a=mk('mustafa',{bare:true});await a.app.run('_vnaOpen()');s.ok('Mustafa: who does it, no button',/Afnan or Ammar sets this up first/.test(page(a))&&!/data-a="setup"/.test(page(a)));
    const b=mk('afnan',{bare:true});await b.app.run('_vnaOpen()');s.ok('Afnan: the button',/Set up the four vendors/.test(page(b)));eq('nothing is saved by itself',[a.ctl.saves,b.ctl.saves],[undefined,undefined]);
    await b.app.run('_vnaSetOpen()');const h=plain(page(b));s.ok('the four, and what the store owes',['Asghar Printing','Nisa Embroidery','Aqib Sublimation','Febknit','The store owes Rs 800 today'].every(x=>h.includes(x)),h);
    b.app.run("_vna.set.d.dye.opening='abc'");await b.app.run("_vnaSetSave('dye')");eq('letters are refused at the box',[b.app.run('_vna.set.err.dye.field'),b.ctl.saves],['opening',undefined]);
    b.app.run("_vna.set.d.dye.opening='800'");await b.app.run("_vnaSetSave('dye')");s.ok('one is set up, the others wait',b.app.run('vacVendors(vadData.book).length')===1&&(plain(page(b)).match(/Not set up/g)||[]).length===3);
    const typed=(j,f,v)=>b.app.run(`_vnaTyped({dataset:{f:'set.${j}.${f}'},value:'${v}'})`),box=j=>b.app.run(`_vna.set.d.${j}.opening`);
    typed('printing','day','2026-01-02');eq('another day: what is owed is empty until it is typed',box('printing'),'');b.app.run("_vna.set.open.dye=true");s.ok('a correction shows what it does',(typed('dye','opening','1000'),/Left to pay today: now Rs 800, after this Rs 1,000\./.test(plain(page(b)))));typed('dye','day','2026-01-02');eq('… also there',box('dye'),'');
    b.app.run("_vna.view='list'");s.ok('the list names the ones that are missing',/not set up yet/.test(page(b)));
  }

  s.section('reads');
  {
    const a=mk('mustafa');await open(a);eq('opening reads the book once and no PO',a.reads,['vendor_book']);await a.app.run('_vnaOpen()');eq('opening again soon reads nothing',a.reads.length,1);
    await a.app.run('_vnaOpen(true)');eq('"Read again" reads the book, the POs of the new form, and what moved',a.reads.slice(1),['pos?flow',...MOVED,'vendor_book']);
    const c=mk('mustafa');c.app.run('_posLoadAt=Date.now()-3600000');await c.app.run('_vnaOpen()');eq('POs that were read an hour ago: what moved since then is read, not every PO',c.reads,[...MOVED,'vendor_book']);
    c.app.run('_vna.posAt=_vna.at=Date.now()-400000');c.reads.length=0;await c.app.run('_vnaOpen()');eq('… and again after 5 minutes, with the book',c.reads,[...MOVED,'vendor_book']);
    a.ctl.noRead=true;await a.app.run('_vnaOpen(true)');s.ok('a refused read is said, with Try again',/did not let this login read/.test(page(a))&&/Try again/.test(page(a)));
    const b=mk('mustafa');b.app.run("_posLoadFailed=['pos']");await b.app.run('_vnaOpen()');s.ok('no accounts without the POs',/The POs could not be read/.test(page(b))&&!/Left to pay/.test(page(b)));
  }

  s.section('without internet: the device’s own copy is never shown as today’s');
  {
    const a=mk('mustafa');a.db.pos=JSON.parse(a.app.run('JSON.stringify(Object.fromEntries(allPOs.map(p=>[p.fbKey,p])))'));a.ctl.off=true;await a.app.run('_vnaOpen()');
    s.ok('the first read: a plain message with Try again, no figure',/could not be read\. Check the internet/.test(page(a))&&/Try again/.test(page(a))&&!/Rs/.test(plain(page(a)))&&!a.app.run('vadData'));
    a.ctl.off=false;await a.app.run('_vnaOpen(true)');s.ok('then the figures, without the note',/Left to pay/.test(page(a))&&!/Not updated/.test(page(a)));
    const id='PO-1404-printing',bill=J(a.db.vendor_book);a.app.run(`_vna.view='vendor';_vna.vendor='V-asg01';_vna.price['${id}']='52.5';_vna.at=Date.now()-86400000`);const at=a.app.run('_vna.at');
    a.db.vendor_book['V-asg01'].amount=5;a.ctl.off=true;await a.app.run('_vnaOpen(true)');const h=plain(page(a));
    s.ok('"Read again" fails: the last figures stay, with the note, their day and time',/Not updated\. .*Check the internet\. These figures are from \d+ [A-Z][a-z]+( \d+)?, \d\d:\d\d\. Try again/.test(h)&&/Rs 900/.test(h)&&a.app.run('_vna.at')===at,h.slice(0,300));
    s.ok('typed text stays',/value="52\.5"/.test(page(a)));
    a.app.run('showToast=t=>{TOAST=t;};TOAST=""');await a.app.run('_vnaExcel()');s.ok('no Excel file of them',/Not updated/.test(a.app.run('TOAST')));
    a.ctl.off=false;await a.app.run('_vnaOpen()');s.ok('coming back reads again, also within 5 minutes',!/Not updated/.test(page(a))&&a.app.run('vadData.book.find(d=>d.no==="V-asg01").amount')===5);
    s.ok('nothing was saved by the app meanwhile',!a.ctl.saves&&J(Object.assign({},a.db.vendor_book))===bill.replace('"amount":900','"amount":5'));

    const b=mk('mustafa');b.app.run("_POS_LOADS[0].cached=true;_posLoadAt=Date.now()");await b.app.run('_vnaOpen()');
    eq('the app holds the POs of the device: they are read again, once',b.reads,['pos?flow',...MOVED,'vendor_book']);await b.app.run('_vnaOpen()');eq('… and not a second time',b.reads.length,9);
    const c=mk('afnan',{bare:true});await c.app.run('_vnaOpen()');c.ctl.off=true;await c.app.run('_vnaSetOpen()');s.ok('the set-up step: the message, no balance to start from',/Check the internet/.test(page(c))&&/Try again/.test(page(c))&&!/The store owes/.test(page(c)));
    const d=mk('mustafa');await open(d);d.ctl.off=true;await d.app.run("_vna.tab='old';_vnaOld()");s.ok('the store book: the same',/Check the internet/.test(d.app.run("_vna.old['V-asg01'].error")));
  }

  s.section('price');
  {
    const a=mk('mustafa'),id='PO-1404-printing';await open(a);s.ok('a name with HTML is shown as text',!/<img/.test(page(a))&&/&#60;img/.test(page(a)));
    for(const v of ['','abc','0','-5']){a.app.run(`_vna.price['${id}']='${v}'`);await a.app.run(`_vnaPrice('${id}')`);s.ok('refused: "'+v+'"',!!a.app.run(`_vna.perr['${id}']`)&&!a.ctl.saves&&/aria-invalid/.test(page(a)));}
    a.app.run(`_vna.price['${id}']='52.5'`);s.ok('the bill is shown before it is saved',/Rs 6,300/.test(plain(page(a))));await a.app.run('_vnaCalc()');s.ok('typed text is still there after the numbers were worked out again',/value="52\.5"/.test(page(a)));
    await a.app.run(`Promise.all([_vnaPrice('${id}'),_vnaPrice('${id}')])`);eq('a double click saves once',[a.ctl.saves,a.db.vendor_book[id].amount,a.db.vendor_book[id].by],[1,6300,'mustafa']);
    s.ok('the log has no amount',a.logs.length===1&&/PO-1404 printing/.test(a.logs[0])&&!/6,?300|52/.test(a.logs[0]),a.logs);
    const c='PO-1408-printing';a.app.run(`_vna.price['${c}']='30'`);a.ctl.before=()=>{a.ctl.before=null;a.db.vendor_book[c]=JSON.parse(a.app.run(`JSON.stringify(vacSetPrice(_vnaLine('${c}'),40,{by:'ammar',at:Date.now()}).data)`));};await a.app.run(`_vnaPrice('${c}')`);
    eq('somebody was first: that price stays',[a.db.vendor_book[c].rate,a.db.vendor_book[c].by,a.app.run(`_vna.price['${c}']`)],[40,'ammar',undefined]);
  }

  s.section('one product, two POs: the second is billed at once');
  {
    const a=mk('mustafa'),id='PO-1404-printing';await open(a);a.app.run("allPOs.push(Object.assign({},allPOs[0],{id:'PO-1420',fbKey:'PO-1420'}));_vnaCalc()");a.db.pos={'PO-1420':JSON.parse(a.app.run("JSON.stringify(allPOs.find(p=>p.id==='PO-1420'))"))};
    a.app.run(`_vna.price['${id}']='50'`);await a.app.run(`_vnaPrice('${id}')`);await a.app.run('_vadAutoRun');await a.app.run('0');
    eq('by the remembered price, without opening the page again',a.db.vendor_book['PO-1420-printing']&&a.db.vendor_book['PO-1420-printing'].amount,6000);
  }

  s.section('To check, one list on the front page');
  {
    const po=(n,vendor,x)=>Object.assign({id:'PO-'+n,fbKey:'PO-'+n,flow:2,code:'C'+n,name:'Tee '+n,createdAt:new Date().toISOString().slice(0,10),ts:Date.now(),qty:100,jobs:[{kind:'printing',vendor}]},x),pos=[po(1,'Asghar Printing'),po(2,'Asghar Printing'),po(3,'Star Prints'),po(4,'Asghar Printing')],a=mk('mustafa',{pos});a.db.pos=Object.fromEntries(pos.map(p=>[p.id,p]));await open(a);
    for(const n of ['001','002','004']){a.app.run(`_vna.price['PO-${n}-printing']='10'`);await a.app.run(`_vnaPrice('PO-${n}-printing')`);}
    await a.app.run("vadPay({vendor:'V-asg01',bill:'PO-004-printing',amount:'400',method:'cash',date:vacToday()})");
    a.db.pos['PO-2'].poStatus='cancelled';delete a.db.pos['PO-1'];a.db.pos['PO-4'].poStatus='cancelled';
    // the ids of these POs are short here; the server is asked by the number the bill keeps
    await a.app.run("_vnaOpen(true)");a.app.run("_vna.view='list';_vna.checks=true");const h=plain(page(a));
    s.ok('a deleted PO, two cancelled ones, a vendor nobody knows',/To check: 4/.test(h)&&/PO-001 was deleted\. Its printing bill of Rs 1,000 still counts\./.test(h)&&/PO-002 is cancelled/.test(h)&&/PO-003 printing is in no account\. The PO says Star Prints/.test(h),h.slice(0,900));
    s.ok('Void bill only where nothing is paid',/data-a="void" data-id="PO-001-printing"/.test(page(a))&&/data-a="void" data-id="PO-002-printing"/.test(page(a))&&!/data-a="void" data-id="PO-004-printing"/.test(page(a))&&/Rs 400 is paid on it/.test(h));
    a.app.run('_vna.checks=false');s.ok('three first, then all',/Show all 4/.test(plain(page(a))));
    eq('nothing is voided by itself',Object.values(a.db.vendor_book).filter(d=>d.status==='void').length,0);
    type(a,'move','PO-003-printing',{who:'V-nis01',reason:'He did it'});await a.app.run('_vnaSave()');eq('a vendor is chosen: it has an account',[a.db.vendor_book['PO-003-printing'].vendor,a.app.run("_vnaLine('PO-003-printing').warn")],['V-nis01','']);
  }

  s.section('what others did is said before money is saved');
  {
    const a=mk('mustafa'),id='PO-1404-printing';await open(a);a.app.run(`_vna.price['${id}']='50'`);await a.app.run(`_vnaPrice('${id}')`);await a.app.run('_vadAutoRun');type(a,'mark',id,{method:'cash',amount:'1000'});
    const w=JSON.parse(a.app.run(`JSON.stringify(vacPayment({vendor:'V-asg01',bill:'${id}',line:_vnaLine('${id}'),amount:1000,method:'cash',date:vacToday()},{by:'ammar',at:Date.now()},vadData.book))`));a.db.vendor_book[w.id]=w.data;a.db.vendor_book[id]=w.touch.data;
    const pays=()=>Object.values(a.db.vendor_book).filter(d=>d.kind==='payment').length;await a.app.run('_vnaSave()');
    s.ok('who paid, how much, when; nothing is saved',/Ammar paid Rs 1,000 on PO-1404 printing, \d+ [A-Z]\w+ at \d\d:\d\d\. Yours is not saved/.test(plain(err(a)[1]))&&pays()===1,err(a));
    await a.app.run('_vnaSave()');s.ok('then: is it a second payment?',/is there already, by Ammar, saved .* Is this a second payment\?/.test(plain(dlg(a)))&&/Yes, save it/.test(dlg(a))&&pays()===1);
    a.app.run('_vnaTouched()');s.ok('typing takes the question away',!/second payment/.test(dlg(a)));await a.app.run('_vnaSave()');await a.app.run('_vnaSave()');eq('yes: saved',[pays(),a.app.run('_vna.dlg')],[2,null]);
    type(a,'pay','',{method:'cash',amount:'5',date:'2025-11-01'});await a.app.run('_vnaSave()');s.ok('a day before the account starts is asked',/The day is before 1 January/.test(plain(dlg(a)).replace('1 Jan,','1 January,'))&&pays()===2,plain(dlg(a)));
  }

  s.section('damaged pieces, To pay, dates');
  {
    const a=mk('mustafa'),id='PO-1406-printing';await open(a);a.app.run(`allPasses=[{id:'GP-1',poId:'PO-1406',gpType:'garments',gpReason:'process',purpose:'Printing',totalUnits:118,returnedQty:111,expectReturn:false,closedShort:true,ts:1,log:[{action:'close-short',damaged:4,missing:3}]}];_vna.price['${id}']='62.5';_vnaCalc()`);await a.app.run(`_vnaPrice('${id}')`);
    s.ok('the pass on the line, and the offer',/118 sent, 111 back, 4 damaged, 3 missing/.test(plain(page(a)))&&/7 x Rs 62\.5 = Rs 438, take off\?/.test(plain(page(a))),plain(page(a)).slice(0,1800));
    a.app.run(`_vnaDlgOpen=(t,i,e,f)=>{_vna.dlg={type:t,id:i,d:Object.assign(_VNA_NEW[t](i),f),start:'',err:'',field:''};}`);a.app.run(`_VNA_DO.take('${id}')`);eq('it opens filled in',a.app.run('(d=>[d.amount,d.note,d.short])(_vna.dlg.d)'),['438','4 damaged, 3 missing',true]);
    await a.app.run('_vnaSave()');s.ok('saved: not offered again',!/take off\?/.test(plain(page(a)))&&Object.values(a.db.vendor_book).some(d=>d.kind==='adjust'&&d.amount===-438&&d.pieces===7));
    s.ok('left to pay in parts: work back, old balance',/Left to pay: Rs 6,937 work is back, Rs 900 old balance\./.test(plain(page(a))),plain(page(a)).slice(0,900));
    a.app.run("_vna.only='pay'");const h=plain(page(a));s.ok('To pay: only what is left, with the old balance as its own line',/1 PO, Rs 7,837 to pay/.test(h)&&/Old balance Owed on 1 Jan: Rs 900/.test(h)&&!/PO-1408/.test(h),h.slice(0,1500));
    a.app.run("_vna.range={key:'month',from:'2020-01-01',to:'2020-01-02'}");eq('"This month" is counted when it is looked at, not when it was chosen',a.app.run('_vnaRange()'),a.app.run("vacRange('month',vacToday())"));
    s.ok('"Read" says the day too',/Read \d+ [A-Z]\w+( \d{4})?, \d\d:\d\d/.test(plain(page(a))));
    s.ok('a refused save speaks of the clock',/clock/.test(a.app.run("_vnaWhy({code:'permission-denied'})")));
  }

  s.section('payments');
  {
    const a=mk('mustafa'),id='PO-1404-printing';await open(a);a.app.run(`_vna.price['${id}']='50'`);await a.app.run(`_vnaPrice('${id}')`);a.ctl.saves=0;
    type(a,'mark',id);await a.app.run('_vnaSave()');s.ok('the way of paying is asked',err(a)[0]==='method'&&!a.ctl.saves,err(a));
    for(const m of ['bank','other']){type(a,'mark',id,{method:m});s.ok(m+': the proof box is there',/type="file"/.test(dlg(a)));await a.app.run('_vnaSave()');s.ok(m+' without a proof is refused',err(a)[0]==='proof'&&!a.ctl.saves,err(a));}
    a.ctl.noUp=true;type(a,'mark',id,{method:'bank'},FILE);await a.app.run('_vnaSave()');s.ok('a failed upload saves nothing, the dialog and the file stay',!a.ctl.saves&&/did not go up/.test(err(a)[1])&&a.app.run('_vna.dlg.file.name')==='r.jpg');
    a.ctl.noUp=false;await a.app.run('Promise.all([_vnaSave(),_vnaSave()])');const P=()=>Object.values(a.db.vendor_book).filter(d=>d.kind==='payment');eq('then it is saved once',[P().length,P()[0].bill,!!P()[0].proof,a.app.run('_vna.dlg')],[1,id,true,null]);
    type(a,'pay','',{amount:'700',method:'cash'});s.ok('cash: no proof box',!/type="file"/.test(dlg(a)));await a.app.run('_vnaSave()');eq('saved as cash without a proof',[P().length,P()[1].method,P()[1].proof],[2,'cash',null]);
    a.app.run("_vna.tab='payments'");s.ok('"Paid in cash" in the list',/Paid in cash/.test(page(a)));s.ok('no amount in the log',!a.logs.some(l=>/\d,\d{3}|700/.test(l.replace(/VP-\S+/g,''))),a.logs);
  }

  s.section('adjust, void, add, unsaved');
  {
    const a=mk('mustafa'),id='PO-1404-printing',left=()=>a.app.run('_vnaAcc(_vna.vendor,{from:"",to:""}).balance');await open(a);a.app.run(`_vna.price['${id}']='50'`);await a.app.run(`_vnaPrice('${id}')`);const b=left();
    type(a,'adjust',id,{amount:'225',note:'5 damaged'});a.ctl.before=()=>{a.ctl.before=null;throw new Error('offline');};await a.app.run('_vnaSave()');const n=a.app.run('_vna.dlg.w.id');await a.app.run('_vnaSave()');
    eq('tried again after a lost line: one adjustment, the same number',[Object.values(a.db.vendor_book).filter(d=>d.kind==='adjust').map(d=>[d.no,d.amount,d.bill]),left()],[[[n,-225,id]],b-225]);
    type(a,'void',id,{reason:' '});await a.app.run('_vnaSave()');eq('a void needs a reason',err(a)[0],'reason');
    type(a,'add','',{mode:'hand',po:'1200',pieces:'50',articleName:'Old bag',rate:''});await a.app.run('_vnaSave()');s.ok('a PO that is not in the app: here, and it waits for a price',a.app.run("_vnaLine('PO-1200-printing').state")==='price'&&/Typed by hand/.test(page(a)));
    type(a,'add','',{mode:'hand',po:'1200',pieces:'50',articleName:'Old bag'});await a.app.run('_vnaSave()');s.ok('not twice',!!err(a)[1]);
    const src=fs.readFileSync(path.join(ROOT,'js/vendor-accounts.js'),'utf8');s.ok('closing with typed text asks first',/if\(!sure&&\(D\.file\|\|JSON\.stringify\(D\.d\)!==D\.start\)\)\{D\.leave=true/.test(src));s.ok('no em-dash and no inline handler',!/—/.test(src)&&!/\son[a-z]+="/.test(src));
  }

  s.section('wired in');
  {
    const R=f=>fs.readFileSync(path.join(ROOT,f),'utf8'),sh=R('js/shared.js');
    for(const f of ['js/vendor-accounts.js','css/vendor-accounts.css','css/grvy-studio.css'])s.ok(f+' is loaded and kept for offline',R('index.html').includes(f)&&R('sw.js').includes(f));
    s.ok('menu, phone menu and page',/nav-vendor-accounts/.test(sh)&&/vnaRenderPage\(/.test(sh)&&/Accounts, Vendors/.test(sh));
    const css=R('css/vendor-accounts.css').replace(/\/\*[^]*?\*\//g,'');s.ok('the styles name no colour of their own',!/#[0-9a-f]{3,8}\b(?![^{]*\{)|rgba?\(/i.test(css));
  }
  return s;
};
