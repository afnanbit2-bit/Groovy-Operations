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
    b.app.run("_vna.view='list'");s.ok('the list names the ones that are missing',/not set up yet/.test(page(b)));
  }

  s.section('reads');
  {
    const a=mk('mustafa');await open(a);eq('opening reads the book once and no PO',a.reads,['vendor_book']);await a.app.run('_vnaOpen()');eq('opening again soon reads nothing',a.reads.length,1);
    await a.app.run('_vnaOpen(true)');eq('"Read again" reads the book and the POs of the new form',a.reads.slice(1),['pos?flow','vendor_book']);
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
    eq('the app holds the POs of the device: they are read again, once',b.reads,['pos?flow','vendor_book']);await b.app.run('_vnaOpen()');eq('… and not a second time',b.reads.length,2);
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
