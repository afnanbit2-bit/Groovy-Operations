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
    b.app.run("_vna.view='setup'");s.ok('the set-up while it is read',/Reading the store accounts/.test(page(b)));b.app.run("_vna.view='list'");await b.app.run('_vnaSetOpen()');const h=plain(page(b));s.ok('the four, and what the store owes',['Asghar Printing','Nisa Embroidery','Aqib Sublimation','Febknit','The store owes Rs 800 today'].every(x=>h.includes(x)),h);
    b.app.run("_vna.set.d.dye.opening='abc'");await b.app.run("_vnaSetSave('dye')");eq('letters are refused at the box',[b.app.run('_vna.set.err.dye.field'),b.ctl.saves],['opening',undefined]);
    b.app.run("_vna.set.d.dye.opening='800'");await b.app.run("_vnaSetSave('dye')");s.ok('one is set up, the others wait',b.app.run('vacVendors(vadData.book).length')===1&&(plain(page(b)).match(/Not set up/g)||[]).length===3);
    const typed=(j,f,v)=>b.app.run(`_vnaTyped({dataset:{f:'set.${j}.${f}'},value:'${v}'})`),box=j=>b.app.run(`_vna.set.d.${j}.opening`);
    typed('printing','day','2026-01-02');eq('another day: what is owed is empty until it is typed',box('printing'),'');b.app.run("_vna.set.open.dye=true");s.ok('a correction shows what it does',(typed('dye','opening','1000'),/Left to pay today: now Rs 800, after this Rs 1,000\./.test(plain(page(b)))));typed('dye','day','2026-01-02');eq('… also there',box('dye'),'');
    b.app.run("_vna.view='list'");s.ok('the ones that are missing are to decide',/to decide/.test(page(b))&&(b.app.run("_VNA_DO.decide('')"),/not set up yet/.test(page(b))));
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

  s.section('decisions: one line on the page, the rest in its own view');
  {
    const po=(n,vendor,x)=>Object.assign({id:'PO-'+n,fbKey:'PO-'+n,flow:2,code:'C'+n,name:'Tee '+n,createdAt:new Date().toISOString().slice(0,10),ts:Date.now(),qty:100,jobs:[{kind:'printing',vendor}]},x),pos=[1,2,4,5].map(n=>po(n,'Asghar Printing')).concat(po(3,'Star Prints'),po(6,'Star Prints'),po(7,'Febknit',{jobs:[{kind:'printing',vendor:'Febknit'}]})),a=mk('mustafa',{pos});a.db.pos=Object.fromEntries(pos.map(p=>[p.id,p]));await open(a);
    for(const n of ['001','002','004','005']){a.app.run(`_vna.price['PO-${n}-printing']='10'`);await a.app.run(`_vnaPrice('PO-${n}-printing')`);}
    await a.app.run("vadPay({vendor:'V-asg01',bill:'PO-004-printing',amount:'400',method:'cash',date:vacToday()})");
    ['PO-2','PO-4','PO-5'].forEach(k=>{a.db.pos[k].poStatus='cancelled';});delete a.db.pos['PO-1'];
    // the ids of these POs are short here; the server is asked by the number the bill keeps
    await a.app.run("_vnaOpen(true)");a.app.run("_vna.view='list'");const line=h=>(plain(h).match(/\d+ to decide/g)||[]).join();
    const all=a.app.run('_vnaDecisions("").length');eq('the front page says how many, in one line, and nothing of them',[line(page(a)),/was deleted|is cancelled|still counts/.test(plain(page(a)))],[all+' to decide',false]);
    a.app.run("_vna.view='vendor'");eq('the vendor page: its own, one line',line(page(a)),'4 to decide');
    a.app.run("_VNA_DO.decide('')");const h=plain(page(a));s.ok('the view: kinds and vendors with counts',/PO cancelled 3/.test(h)&&/PO deleted 1/.test(h)&&/No vendor 2/.test(h)&&/Asghar Printing 4/.test(h),h.slice(0,900));
    s.ok('Void bill only where nothing is paid',/data-a="void" data-id="PO-001-printing"/.test(page(a))&&/data-a="void" data-id="PO-002-printing"/.test(page(a))&&!/data-a="void" data-id="PO-004-printing"/.test(page(a))&&/Rs 400 is paid on it/.test(h));
    s.ok('each PO opens',/data-a="see" data-id="PO-001-printing"/.test(page(a)));
    a.app.run("_VNA_DO.dkind('deleted')");s.ok('one kind only',/PO-001/.test(page(a))&&!/PO-002/.test(page(a)));a.app.run("_VNA_DO.dkind('');_VNA_DO.dv('V-nis01')");s.ok('another vendor: nothing',/Nothing to decide/.test(page(a)));a.app.run("_VNA_DO.dv('')");
    eq('nothing is voided by itself',Object.values(a.db.vendor_book).filter(d=>d.status==='void').length,0);
    a.app.run("_vnaDlgOpen=(t,i,e,f,many)=>{_vna.dlg={type:t,id:i,d:_VNA_NEW[t](i),start:'',err:'',field:'',many};};_vna.tick={'PO-002-printing':true,'PO-005-printing':true,'PO-004-printing':true};_VNA_DO.voidmany('cancelled')");
    s.ok('several at once: one question with the POs in it, the paid one is not among them',/Void 2 bills/.test(plain(dlg(a)))&&/PO-002/.test(dlg(a))&&/PO-005/.test(dlg(a))&&!/PO-004/.test(dlg(a)),plain(dlg(a)));
    await a.app.run('_vnaSave()');eq('both void, and gone from the list',[['002','005','004'].map(n=>a.db.vendor_book['PO-'+n+'-printing'].status),a.app.run("_vnaDecisions('').filter(x=>x.kind==='cancelled').length"),a.app.run('_vna.dlg')],[['void','void','posted'],1,null]);
    a.app.run("_vna.tick={'PO-003-printing':true,'PO-006-printing':true};_VNA_DO.movemany('vendor');_vna.dlg.d.who='V-nis01';_vna.dlg.d.reason='They did it'");await a.app.run('_vnaSave()');eq('a vendor for several',['003','006'].map(n=>a.db.vendor_book['PO-'+n+'-printing'].vendor),['V-nis01','V-nis01']);
    // many of them: 25 at a time
    a.app.run("allPOs=Array.from({length:60},(_,i)=>Object.assign({},allPOs[0],{id:'PO-'+(2000+i),fbKey:'PO-'+(2000+i),poStatus:'',jobs:[{kind:'printing',vendor:'Nobody'}]}));_vnaCalc();_VNA_DO.decide('');_VNA_DO.dkind('vendor')");
    const rows=()=>(page(a).match(/data-a="move"/g)||[]).length;eq('60: 25 are drawn, then 50, then all',[rows(),(a.app.run("_VNA_DO.nextdec()"),rows()),(a.app.run("_VNA_DO.nextdec()"),rows())],[25,50,60]);
  }
  {
    const a=mk('mustafa'),id='PO-1406-printing';a.db.pos=JSON.parse(a.app.run('JSON.stringify(Object.fromEntries(allPOs.map(p=>[p.fbKey,p])))'));await open(a);a.app.run(`_vna.price['${id}']='50'`);await a.app.run(`_vnaPrice('${id}')`);await a.app.run(`vadPay({vendor:'V-asg01',bill:'${id}',amount:'5900',method:'cash',date:vacToday()})`);
    a.db.pos['PO-1406'].cutQty={S:100};a.app.run("allPOs.find(p=>p.id==='PO-1406').cutQty={S:100};_vnaCalc()");await a.app.run('_vnaAuto()');
    eq('fewer pieces than were paid: the app takes them, nobody is asked',[a.db.vendor_book[id].amount,a.app.run("_vnaDecisions('').length")],[5000,0]);
    a.app.run("_VNA_DO.decide('');_VNA_DO.did('1')");const h=plain(page(a));s.ok('"Changed by the app" says it, with the day and the reason',/PO-1406 printing \d+ [A-Z]\w+.*118 to 100 pieces, bill Rs 5,900 to Rs 5,000\..*900/.test(h),h.slice(0,900));
  }

  s.section('dates');
  {
    const a=mk('mustafa');await open(a);const h=page(a);s.ok('one tap each, no long text',['All','This month','Last month','Last 3 months','Pick dates'].every(x=>h.includes(x))&&!/count by their own date/.test(h)&&!/<select/.test(h));
    a.app.run("_vna.range={key:'custom',from:'2026-12-01',to:'2026-12-31'}");s.ok('the dates in words, with a cross',/1 Dec to 31 Dec 2026/.test(page(a))&&/aria-label="Clear the dates"/.test(page(a)));
    a.app.run("_VNA_DO.vendor('V-nis01')");eq('another vendor and another tab: the same dates',[a.app.run('_vnaRange()'),(a.app.run("_VNA_DO.tab('payments')"),a.app.run('_vnaRange().from'))],[{from:'2026-12-01',to:'2026-12-31'},'2026-12-01']);
    a.app.run("_VNA_DO.range('all')");s.ok('the cross clears them',!/Clear the dates/.test(page(a)));a.app.run("_VNA_DO.datehelp()");s.ok('the "?" says what they mean',/count by their own date/.test(page(a)));
  }

  s.section('back, path, full screen');
  {
    const a=mk('afnan');await a.app.run('_vnaOpen()');a.app.run("_vnaMark();_VNA_DO.range('month');_VNA_DO.vendor('V-asg01');_VNA_DO.tab('payments')");
    s.ok('the way back and the path',/Back to all vendors/.test(plain(page(a)))&&/Accounts \/ Vendors \/ Asghar Printing/.test(plain(page(a))),plain(page(a)).slice(0,200));
    a.app.run("_VNA_DO.decide('V-asg01')");s.ok('from Decisions: to the vendor',/Back to Asghar Printing/.test(plain(page(a))));const steps=a.steps.length;
    a.app.run('_VNA_DO.back()');eq('the same tab and dates, and no new step',[a.app.run('[_vna.view,_vna.vendor,_vna.tab,_vna.range.key]'),a.steps.length],[['vendor','V-asg01','payments','month'],steps-1]);
    a.app.ctx.history.back();eq('Back of the browser: the front page, not another page of the app',a.app.run('[_vna.view,_vna.range.key]'),['list','month']);
    a.app.run("_VNA_DO.vendor('V-asg01')");type(a,'pay','',{amount:'5'});a.app.run("_vnaDlgShut=()=>{SHUT=1;};SHUT=0");a.app.ctx.history.back();eq('Back with a dialog open: the dialog, and the page stays',[a.app.run('SHUT'),a.app.run('_vna.view')],[1,'vendor']);
    a.app.run('_vna.dlg=null;_VNA_DO.full()');s.ok('the first view: no bar, full screen beside the title',(a.app.run("_vna.view='list'"),h=>!/vna-bar/.test(h)&&/vna-fullbtn/.test(h))(page(a)));a.app.run("_vna.view='vendor'");s.ok('full screen, and the way out',/Exit full screen/.test(page(a)));a.app.run('_VNA_DO.full()');s.ok('… and back',!/Exit full screen/.test(page(a)));
  }

  s.section('invoices');
  {
    const a=mk('mustafa'),I=()=>Object.values(a.db.vendor_book).filter(d=>d.kind==='invoice'),P=u=>a.app.run(`session.u='${u}'`);a.db.pos=JSON.parse(a.app.run('JSON.stringify(Object.fromEntries(allPOs.map(p=>[p.fbKey,p])))'));await open(a);
    for(const n of [1404,1406]){a.app.run(`_vna.price['PO-${n}-printing']='50'`);await a.app.run(`_vnaPrice('PO-${n}-printing')`);}
    a.app.run('_VNA_DO.make()');const h=plain(page(a));s.ok('every bill that is left; not cut yet: said, and without a tick; the one without a price is named, with a link',/PO-1404/.test(h)&&/PO-1406/.test(h)&&/Left out, no price yet: PO-1408/.test(h)&&/data-a="see" data-id="PO-1408-printing"/.test(page(a))&&(page(a).match(/vna-box[^>]* checked/g)||[]).length===1&&/Not cut yet/.test(h)&&/No gate pass/.test(h)&&/Make invoice for 1 PO, Rs 5,900/.test(h),h.slice(0,900));
    s.ok('the old balance is said apart',/Not in this total: Rs 900/.test(h));
    const tick=(n,on)=>a.app.run(`_vnaTyped({dataset:{f:'off.PO-${n}-printing'},checked:${on}})`);tick(1404,true);s.ok('ticked anyway: in the total, and how much of it is for work not back',/Make invoice for 2 POs, Rs 11,900/.test(plain(page(a)))&&/Rs 6,000 of this total is for work that is not back yet/.test(plain(page(a))));
    tick(1406,false);s.ok('unticked: not in the total',/Make invoice for 1 PO, Rs 6,000/.test(plain(page(a))));tick(1406,true);
    await a.app.run('Promise.all([_vnaInvSave(),_vnaInvSave()])');const no=I()[0].no;eq('a double click makes one, with a number, and it opens',[I().length,/^AP-\d{4}-001$/.test(no),a.app.run('[_vna.view,_vna.inv]')],[1,true,['invoice',no]]);
    s.ok('the paper on the screen: open, print, pay, cancel',/Open/.test(plain(page(a)))&&['print','payinv','void'].every(x=>page(a).includes(`data-a="${x}" data-id="${no}"`)));
    a.app.run('_VNA_DO.back()');s.ok('back is the Invoices tab of the vendor',a.app.run('_vna.tab')==='invoices'&&page(a).includes(`data-a="invoice" data-id="${no}"`));
    type(a,'adjust','PO-1404-printing',{amount:'100',note:'late'});await a.app.run('_vnaSave()');a.app.run(`_VNA_DO.invoice('${no}')`);s.ok('a bill changed: it says so, and only Update is there',/Changed since it was made/.test(plain(page(a)))&&/data-a="invupdate"/.test(page(a))&&!/data-a="payinv"/.test(page(a)));
    type(a,'payinv',no,{method:'cash'});await a.app.run('_vnaSave()');s.ok('and it cannot be paid with the old figures',/Update/.test(err(a)[1])&&I()[0].status==='open',err(a));a.app.run('_vna.dlg=null');
    await a.app.run(`_vnaInvUpdate('${no}')`);s.ok('Update: version 2, the new total',/version 2/.test(plain(page(a)))&&I()[0].amount===11800,plain(page(a)).slice(0,300));
    type(a,'payinv',no,{method:'bank'});s.ok('the pay box says it too',/Rs 5,900 of this is for work that is not back yet/.test(plain(dlg(a))),plain(dlg(a)));await a.app.run('_vnaSave()');eq('bank without a proof is refused',err(a)[0],'proof');type(a,'payinv',no,{method:'cash'});s.ok('the amount is fixed',!/data-f="d.amount"/.test(dlg(a))&&/Rs 11,800/.test(plain(dlg(a))));await a.app.run('_vnaSave()');
    eq('paid, by one payment',[I()[0].status,Object.values(a.db.vendor_book).filter(d=>d.kind==='payment').map(p=>[p.amount,p.bill])],['paid',[[11800,no]]]);
    const row=()=>{a.app.run("Object.assign(_vna,{view:'vendor',tab:'pos',q:'1404',only:''})");return page(a).split('<tbody>')[1].split('</tbody>')[0];};
    s.ok('Mustafa: Paid on invoice, who can change it, no menu',/Paid on invoice/.test(row())&&/Only Afnan or Ammar can change this/.test(row())&&!/data-a="(menu|mark|change|adjust|void|day|move)"/.test(row()),plain(row()));
    a.app.run("_vna.tab='payments'");s.ok('… and no void of its payment',!/data-a="void"/.test(page(a)));type(a,'change','PO-1404-printing',{rate:'60',reason:'x'});await a.app.run('_vnaSave()');s.ok('… a change is refused also when it is tried',/Only Afnan or Ammar/.test(err(a)[1])&&a.db.vendor_book['PO-1404-printing'].rate===50,err(a));
    P('afnan');a.app.run('_vna.dlg=null');s.ok('Afnan has the menu',/data-a="menu"/.test(row()));type(a,'change','PO-1404-printing',{rate:'60',reason:'agreed later'});await a.app.run('_vnaSave()');a.app.run(`_VNA_DO.invoice('${no}')`);
    s.ok('Afnan changes it: the invoice keeps its figures and names him',a.db.vendor_book['PO-1404-printing'].rate===60&&I()[0].amount===11800&&/Changed later by Afnan/.test(plain(page(a))),plain(page(a)).slice(0,500));
    // pieces of a locked bill change: a question for the owners only
    a.db.pos['PO-1406'].cutQty={S:100};a.app.run("allPOs.find(p=>p.id==='PO-1406').cutQty={S:100};_vnaCalc()");await a.app.run('_vnaAuto()');eq('the app leaves a paid invoice alone and asks the owners',[a.db.vendor_book['PO-1406-printing'].pieces,a.app.run("_vnaDecisions('').map(x=>x.kind)"),(P('mustafa'),a.app.run("_vnaDecisions('').length"))],[118,['locked'],0]);
    P('ammar');type(a,'keep','PO-1406-printing',{reason:'He printed 118'});await a.app.run('_vnaSave()');eq('leave it, with a reason: settled',[a.db.vendor_book['PO-1406-printing'].pieces,a.app.run("_vnaDecisions('').length")],[118,0]);
    a.app.run('printDocument=null;window.printDocument=x=>{PR=x;}');a.app.run(`_vnaPrint('${no}')`);eq('print: the app’s print engine',a.app.run('[PR.type,PR.data.number,PR.data.rows.length]'),['vendor-invoice',no,2]);
  }

  s.section('invoices: a PO that is cancelled, damage found later, paying from Record payment');
  {
    const a=mk('mustafa'),I=()=>Object.values(a.db.vendor_book).find(d=>d.kind==='invoice'),P=u=>a.app.run(`session.u='${u}'`),set=(n,x)=>{Object.assign(a.db.pos['PO-'+n],x);a.app.run(`Object.assign(allPOs.find(p=>p.id==='PO-${n}'),${J(x)});_vnaCalc()`);};
    a.db.pos=JSON.parse(a.app.run('JSON.stringify(Object.fromEntries(allPOs.map(p=>[p.fbKey,p])))'));await open(a);set(1404,{cutAt:'x',cutQty:{S:120}});
    for(const n of [1404,1406,1408]){a.app.run(`_vna.price['PO-${n}-printing']='50'`);await a.app.run(`_vnaPrice('PO-${n}-printing')`);}
    type(a,'pay','',{});s.ok('Record payment without an invoice: to the oldest bills',/Pays the oldest bills first/.test(plain(dlg(a)))&&!/Pay invoice/.test(dlg(a)));
    a.app.run("_vna.dlg=null;_VNA_DO.make()");await a.app.run('_vnaInvSave()');const no=I().no;eq('the uncut one stayed off',Object.keys(I().lines),['PO-1404-printing','PO-1406-printing']);
    s.ok('Read again on the invoice',/data-a="again"/.test(page(a))&&/Read again/.test(page(a)));
    type(a,'pay','',{});s.ok('with an open invoice: that one first, and where other money goes',new RegExp('data-a="payinv" data-id="'+no+'"').test(dlg(a))&&new RegExp('Pay invoice '+no+', Rs 11,900').test(plain(dlg(a)))&&/It goes to the oldest bills, not to this invoice/.test(plain(dlg(a))),plain(dlg(a)));
    type(a,'payinv',no,{method:'cash'});a.db.pos['PO-1406'].poStatus='cancelled';await a.app.run('_vnaSave()');s.ok('cancelled on another computer a moment ago: not paid',/PO-1406 is cancelled/.test(err(a)[1])&&I().status==='open',err(a));
    a.app.run(`_vna.dlg=null;_VNA_DO.invoice('${no}')`);s.ok('the invoice says it, and offers only Update',/PO-1406 is cancelled\. Update takes it off/.test(plain(page(a)))&&!/data-a="payinv"/.test(page(a)));
    type(a,'pay','',{});s.ok('Record payment sends to the invoice first',/it changed, update it first/.test(dlg(a))&&!/data-a="payinv"/.test(dlg(a)));a.app.run('_vna.dlg=null');
    await a.app.run(`_vnaInvUpdate('${no}')`);eq('Update takes it off; it is still to decide',[Object.keys(I().lines),a.app.run("_vnaDecisions('').map(x=>x.kind)")],[['PO-1404-printing'],['cancelled']]);
    type(a,'payinv',no,{method:'cash'});await a.app.run('_vnaSave()');eq('paid',I().status,'paid');
    a.app.run("allPasses=[{id:'GP-1',poId:'PO-1404',gpType:'garments',gpReason:'process',purpose:'Printing',totalUnits:120,returnedQty:117,expectReturn:false,closedShort:true,ts:1,log:[{action:'close-short',damaged:2,missing:1}]}];_vnaCalc()");
    eq('damage found after it was paid: Mustafa is not asked',a.app.run("_vnaDecisions('').some(x=>x.kind==='short')"),false);P('afnan');a.app.run("_VNA_DO.decide('')");
    s.ok('the owners are, with the amount',/2 damaged, 1 missing, found after invoice \S+ was paid\. 3 x Rs 50 = Rs 150/.test(plain(page(a)))&&/Take off Rs 150/.test(page(a).replace(/\u00a0/g,' ')),plain(page(a)));
    a.app.run(`_vnaDlgOpen=(t,i,e,f)=>{_vna.dlg={type:t,id:i,d:Object.assign(_VNA_NEW[t](i),f),start:'',err:'',field:''};}`);
    const w=J(a.db.vendor_book);type(a,'keepshort','PO-1404-printing',{reason:''});await a.app.run('_vnaSave()');s.ok('leaving it needs a reason',err(a)[0]==='reason'&&J(a.db.vendor_book)===w,err(a));
    a.app.run("_VNA_DO.take('PO-1404-printing')");eq('take off: filled in',a.app.run('(d=>[d.amount,d.note,d.pieces])(_vna.dlg.d)'),['150','2 damaged, 1 missing','3']);await a.app.run('_vnaSave()');eq('done: out of the list',a.app.run("_vnaDecisions('').some(x=>x.kind==='short')"),false);
    set(1404,{poStatus:'cancelled'});eq('a paid PO that is cancelled: for the owners',a.app.run("_vnaDecisions('').filter(x=>x.kind==='cancelled').map(x=>x.line.po)").sort(),['PO-1404','PO-1406']);
    type(a,'keepgone','PO-1404-printing',{reason:'He had done it'});await a.app.run('_vnaSave()');eq('left as it is, with a reason',a.app.run("_vnaDecisions('').filter(x=>x.kind==='cancelled').map(x=>x.line.po)"),['PO-1406']);
  }

  s.section('more than is owed is asked');
  {
    const a=mk('mustafa'),pays=()=>Object.values(a.db.vendor_book).filter(d=>d.kind==='payment').length;await open(a);type(a,'pay','',{method:'cash',amount:'1000'});await a.app.run('_vnaSave()');
    s.ok('in plain words, nothing saved yet',/Rs 100 more than the Rs 900 you owe\. Pay ahead\?/.test(plain(dlg(a)))&&/Yes, pay ahead/.test(dlg(a))&&!pays(),plain(dlg(a)));await a.app.run('_vnaSave()');eq('yes: saved',pays(),1);
  }

  s.section('on a phone');
  {
    const a=mk('mustafa');await a.app.run('_vnaOpen()');a.app.run("window.innerWidth=390;_VNA_DO.vendor('V-asg01')");eq('the list starts on what is to pay',a.app.run('_vna.only'),'pay');
    a.app.run("window.innerWidth=1366;_VNA_DO.vendor('V-nis01')");eq('not on a computer',a.app.run('_vna.only'),'');const h=page(a);
    s.ok('Excel, Add PO and Make invoice stand in "More" too',['excel','add','make'].every(k=>new RegExp(`role="menuitem"[^>]*`).test(h)&&h.split('vna-narrow')[1].split('</span>')[0].includes(`data-a="${k}"`)),h.split('vna-narrow')[1].slice(0,900));
    s.ok('the switch stands in the row of the tabs',/vna-top.*data-a="tab".*vna-paysw.*data-a="only"[^]*?vna-find/.test(h.replace(/\n/g,'')));
    s.ok('dates: one button that opens the choices',/Dates: All/.test(plain(h))&&!/vna-dates open/.test(h)&&(a.app.run('_VNA_DO.dates()'),/vna-dates open/.test(page(a)))&&(a.app.run("_VNA_DO.range('month')"),!/vna-dates open/.test(page(a))));
    s.ok('the figures: "Show more", then "Show less"',/Show more/.test(h)&&(a.app.run('_VNA_DO.more()'),/Show less/.test(page(a))));
  }

  s.section('remembered price: with the code, and on the product page');
  {
    const a=mk('mustafa'),id='PO-1404-printing';await open(a);a.app.run(`_vna.price['${id}']='52.5'`);await a.app.run(`_vnaPrice('${id}')`);a.app.run("_vna.tab='prices'");
    s.ok('the row has the code, a link to the product',/data-a="lib" data-id="T0"/.test(page(a))&&/>Code</.test(page(a)));s.ok('found by the code',(a.app.run("_vna.q='t0'"),/data-a="lib"/.test(page(a)))&&(a.app.run("_vna.q='zz'"),/No product has this/.test(page(a))));
    const lib=()=>plain(a.app.run("vnaLibHTML({code:'T0',name:'Tee'})"));s.ok('the product page: the price of each work, from which PO, and the way back',/Printing Rs 52\.5 a piece from PO-1404, Mustafa/.test(lib())&&/data-vna-price="V-asg01" data-q="T0"/.test(a.app.run("vnaLibHTML({code:'T0',name:'Tee'})")),lib());
    type(a,'change',id,{rate:'55',reason:'x',next:true});await a.app.run('_vnaSave()');s.ok('a new price is there at once',/Rs 55 a piece/.test(lib()));
    a.app.run("_vnaFromLib('V-asg01','T0')");eq('from there to its row',a.app.run('[_vna.view,_vna.tab,_vna.q]'),['vendor','prices','T0']);
    eq('nothing of it is written to the products',Object.keys(a.db).filter(k=>k!=='vendor_book'&&k!=='acct_vendors'),[]);
  }

  s.section('dialogs: a cross, no Cancel button');
  {
    const a=mk('afnan'),id='PO-1404-printing';await open(a);a.app.run(`_vna.price['${id}']='50'`);await a.app.run(`_vnaPrice('${id}')`);
    for(const [k,i] of [['pay',''],['mark',id],['change',id],['day',id],['move',id],['free',id],['adjust',id],['void',id],['add','']]){type(a,k,i);const h=dlg(a);s.ok(k,/vna-dh.*data-a="close"[^>]*aria-label="Close"/.test(h)&&(h.match(/data-a="close"/g)||[]).length===1&&!/>Cancel</.test(h));}
    type(a,'pay','',{amount:'5'});a.app.run('_vna.dlg.leave=true');s.ok('typed work: it asks, with two clear answers',/Close without saving\?.*Keep it open.*Close, do not save/.test(plain(dlg(a))));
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
    a.app.run(`_vnaDlgOpen=(t,i,e,f)=>{_vna.dlg={type:t,id:i,d:Object.assign(_VNA_NEW[t](i),f),start:'',err:'',field:''};}`);a.app.run(`_VNA_DO.take('${id}')`);eq('it opens filled in',a.app.run('(d=>[d.amount,d.note,d.pieces])(_vna.dlg.d)'),['438','4 damaged, 3 missing','7']);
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
    const src=['js/vendor-accounts.js','js/vendor-accounts-views.js','js/vendor-invoices.js'].map(f=>fs.readFileSync(path.join(ROOT,f),'utf8')).join('');s.ok('closing with typed text asks first',/if\(!sure&&\(D\.file\|\|JSON\.stringify\(D\.d\)!==D\.start\)\)\{D\.leave=true/.test(src));s.ok('no em-dash and no inline handler',!/—/.test(src)&&!/\son[a-z]+="/.test(src));
  }

  s.section('wired in');
  {
    const R=f=>fs.readFileSync(path.join(ROOT,f),'utf8'),sh=R('js/shared.js');
    for(const f of ['js/vendor-accounts.js','js/vendor-accounts-views.js','js/vendor-invoices.js','css/vendor-accounts.css','css/grvy-studio.css'])s.ok(f+' is loaded and kept for offline',R('index.html').includes(f)&&R('sw.js').includes(f));
    s.ok('menu, phone menu and page',/'vendor-accounts','Vendors'/.test(R('js/accounts.js'))&&/vnaRenderPage\(/.test(sh)&&/Accounts, Vendors/.test(sh));
    const css=R('css/vendor-accounts.css').replace(/\/\*[^]*?\*\//g,'');s.ok('the styles name no colour of their own',!/#[0-9a-f]{3,8}\b(?![^{]*\{)|rgba?\(/i.test(css));
  }
  return s;
};
