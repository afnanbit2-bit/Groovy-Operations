/* The vendor accounts' arithmetic (js/vendor-accounts-core.js): lines from POs, prices, bills, payments, ledger, Excel rows. The rule itself: tests/rules-emulator-vendor-book.js. */
'use strict';
const harness=require('./harness');
const J=v=>JSON.stringify(v);

module.exports=async function(){
  const s=harness.suite('vendor-accounts-core');
  const app=harness.loadApp({files:['js/ma-core.js','js/vendor-pass.js','js/vendor-accounts-core.js']});
  const eq=(n,a,b)=>s.eq(n,J(a),J(b));
  // Values cross into the app as JSON; `was` rows come back equal, not identical.
  const call=(fn,...a)=>{const r=app.run('JSON.stringify('+fn+'('+a.map(x=>x===undefined?'undefined':J(x)).join(',')+'))');return r===undefined?undefined:JSON.parse(r);};
  const AT=Date.UTC(2026,11,30,8),mus={by:'mustafa',at:AT},own=(n)=>({by:'afnan',at:AT+n});
  const parties=[
    {id:'asg',kind:'vendor',name:'Asghar Printing',desk:true,deskFrom:'2026-12-01'},
    {id:'nis',kind:'vendor',name:'Nisa Embroidery',desk:true,deskFrom:'2026-12-01'},
    {id:'feb',kind:'vendor',name:'Febknit',desk:true,deskFrom:'2026-12-01'},
    {id:'mill',kind:'vendor',name:'A mill'}];
  const po=(n,x)=>Object.assign({id:'PO-'+n,flow:2,code:'TEE-'+n,name:'Tee '+n,createdAt:'2026-12-10',qty:120,jobs:[{kind:'printing',vendor:'Asghar Printing'}]},x||{});
  const lines=(pos,book)=>call('vacLines',{pos,parties,book:book||[]});
  // Saves an answer the way the screen will: refuses one whose `was` is not what is stored.
  const save=(book,r)=>{
    if(r.error)throw new Error(r.error);
    const i=book.findIndex(b=>b.no===r.id);
    if(J(i<0?null:book[i])!==J(r.was))throw new Error('stale '+r.id);
    if(i<0)book.push(r.data);else book[i]=r.data;
    return r.data;
  };

  s.section('one id per PO and job, however the number is typed');
  ['PO-1404','1404','po 1404','PO_01404','po1404'].forEach(x=>eq(x,call('vacBillId',x,'printing'),'PO-1404-printing'));
  eq('17 is PO-017, as the app numbers it',call('vacPoKey',17),'PO-017');
  eq('a vendor’s own number stays',call('vacPoKey','ab-12'),'AB-12');
  ['','abc','PO-','0','12-3',null].forEach(x=>eq('not a number: '+J(x),call('vacPoKey',x),''));

  s.section('prices and amounts');
  eq('82.50 x 3',call('vacAmount',3,82.5),248);
  eq('1.15 x 100 has no float slip',call('vacAmount',100,1.15),115);
  eq('two decimals',call('vacRate','82.55'),82.55);
  ['82.555','0','-4','abc',''].forEach(x=>eq('refused: '+J(x),call('vacRate',x),null));

  s.section('the day is Pakistan’s');
  eq('20:00 UTC is already the next day',call('vacToday',Date.UTC(2026,11,31,20)),'2027-01-01');
  eq('last month over a year end',call('vacRange','last','2027-01-05'),{from:'2026-12-01',to:'2026-12-31'});
  eq('three months',call('vacRange','three','2027-01-05'),{from:'2026-11-01',to:'2027-01-05'});

  s.section('lines come from the POs');
  {
    const l=lines([po(1404,{jobs:[{kind:'printing',vendor:'asghar  printing'},{kind:'embroidery',vendor:'Nisa Embroidery'}],work:{dye:{vendor:'Febknit'}}}),po(1300,{createdAt:'2026-11-30'}),po(1405,{poStatus:'cancelled'}),po(1406,{jobs:[{kind:'printing',vendor:'Somebody else'}]}),{id:'PO-9',createdAt:'2026-12-10',qty:5}]);
    eq('one line per job; older than the start day, cancelled and old-style POs give none',l.map(x=>x.id).sort(),['PO-1404-dye','PO-1404-embroidery','PO-1404-printing','PO-1406-printing']);
    eq('each at its vendor, a name matched whatever its spacing',l.filter(x=>x.po==='PO-1404').map(x=>x.party).sort(),['asg','feb','nis']);
    eq('a vendor not kept here has no account',l.find(x=>x.po==='PO-1406').party,'');
    eq('… and cannot be billed',call('vacSetPrice',l.find(x=>x.po==='PO-1406'),45,mus).error,'Somebody else is not in Vendors yet.');
    eq('ordered pieces until the cut is final',[l[0].pieces,l[0].cut,l[0].state],[120,null,'price']);
    eq('a cut that is not final changes nothing',lines([po(1,{cutQty:{S:50,M:60}})])[0].pieces,120);
    eq('… a final one does',lines([po(1,{cutQty:{S:50,M:68},cutAt:'2026-12-12'})])[0].pieces,118);
  }

  s.section('a price makes the bill, and is remembered for the product and process');
  {
    const book=[],p1=po(1404),p2=po(1410,{code:'TEE-1404',createdAt:'2026-12-20',qty:50});
    save(book,call('vacSetPrice',lines([p1])[0],'82.5',mus));
    const b=book[0];
    eq('the bill',[b.no,b.amount,b.rate,b.pieces,b.status,b.by,b.date,b.quarter,b.rev,b.edits.length],['PO-1404-printing',9900,82.5,120,'posted','mustafa','2026-12-30',b.quarter,1,0]);
    const l=lines([p1,p2],book),auto=call('vacAutoBills',l,own(1));
    eq('the next PO of the product is billed by itself',auto.map(r=>[r.id,r.data.amount,r.data.auto]),[['PO-1410-printing',4125,true]]);
    eq('another process has no price',call('vacPrice',book,'TEE-1404','embroidery'),null);
    save(book,auto[0]);
    eq('nothing is billed twice',call('vacAutoBills',lines([p1,p2],book),own(2)),[]);
    const l2=lines([p1,p2],book).find(x=>x.po==='PO-1410');
    eq('a change needs a reason',call('vacSetPrice',l2,90,own(3)).error,'Say why it is changed.');
    save(book,call('vacSetPrice',l2,90,own(3),{reason:'New rate'}));
    eq('a new price leaves the old bill alone',book.map(x=>x.amount),[9900,4500]);
    eq('… is the one remembered now, with who set it',[call('vacPrice',book,'TEE-1404','printing').rate,call('vacPrice',book,'TEE-1404','printing').by],[90,'afnan']);
    eq('… and its history says from what to what',call('vacHistory',book[1]).map(e=>[e.before.rate,e.after.rate,e.reason]),[[82.5,90,'New rate']]);
  }

  s.section('the cut becomes final after the bill');
  {
    const book=[],p=po(1404);
    save(book,call('vacSetPrice',lines([p])[0],100,mus));
    const cut=po(1404,{cutQty:{S:118},cutAt:'2026-12-20'});
    let r=call('vacPieceEdits',lines([cut],book),mus);
    eq('one traced change to save',[r.save.length,r.ask.length,r.save[0].data.amount,r.save[0].data.edits[0].reason,r.save[0].data.edits[0].before.pieces],[1,0,11800,'The cut is final: 118 pieces, was 120',120]);
    eq('the line keeps the saved bill until then',lines([cut],book)[0].amount,12000);
    const l=lines([p],book)[0];
    save(book,call('vacPayment',{party:'asg',amount:12000,holder:'1011',bill:l.id,line:l},own(1),{parties,book}));
    r=call('vacPieceEdits',lines([cut],book),mus);
    eq('paid above the new amount: a person is asked, nothing is saved by itself',[r.save.length,r.ask.length,r.ask[0].over],[0,1,200]);
    const yes=call('vacSetPrice',r.ask[0].line,100,own(2),{reason:'The cut is final'});
    eq('… the yes says how much is over',yes.over,200);
    save(book,yes);
    eq('… which then shows as paid ahead, never lost',call('vacAccount',{book,lines:lines([cut],book),party:'asg'}).advance,200);
    eq('done: nothing more to change',call('vacPieceEdits',lines([cut],book),mus),{save:[],ask:[]});
  }

  s.section('payments: one bill, or the oldest first');
  {
    const book=[],ps=[po(1,{code:'A'}),po(2,{code:'B'}),po(3,{code:'C'})];
    ['2026-12-11','2026-12-12','2026-12-13'].forEach((d,i)=>save(book,call('vacSetPrice',lines(ps,book).find(l=>l.po==='PO-00'+(i+1)),10,own(i),{date:d})));
    const pay=(x,n)=>call('vacPayment',Object.assign({party:'asg',holder:'1020'},x),own(10+n),{parties,book});
    const st=()=>lines(ps,book).sort((a,b)=>a.id<b.id?-1:1).map(l=>l.paid+l.state);
    const l3=lines(ps,book).find(l=>l.po==='PO-003');
    eq('Mark paid never pays more than is left',pay({bill:l3.id,line:l3,amount:1201},0).error,'Only ₨1,200 is left on this bill.');
    save(book,pay({bill:l3.id,line:l3,amount:1200},0));
    save(book,pay({amount:'1,500'},1));
    eq('a plain one clears the oldest, round the bill already paid',st(),['1200paid','300part','1200paid']);
    const adv=pay({amount:1000},2);
    eq('above everything owed: said first',adv.advance,100);
    save(book,adv);
    eq('… kept as paid ahead',[call('vacAccount',{book,lines:[],party:'asg'}).balance,call('vacAllocate',book,'asg').advance],[-100,100]);
    eq('holder: not the store’s drawer',pay({amount:5,holder:'1010'},3).field,'holder');
    ['0','-5','10.5','abc',''].forEach(a=>eq('amount refused: '+J(a),pay({amount:a},3).field,'amount'));
    eq('not a future day',pay({amount:5,date:'2027-01-02'},3).field,'date');
    eq('not a vendor without an account',pay({amount:5,party:'mill'},3).field,'party');
    const b3=book.find(b=>b.no==='PO-003-printing');
    save(book,call('vacVoid',b3,'Wrong PO',own(20)));
    eq('a paid bill made void: its money moves to what is owed, nothing is lost',[st().slice(0,2),call('vacAllocate',book,'asg').advance],[['1200paid','1200paid'],1300]);
    const again=lines(ps,book).find(l=>l.po==='PO-003');
    eq('a void bill is never made again by itself',[again.state,!!again.voided,call('vacAutoBills',[again],mus)],['price',true,[]]);
    save(book,call('vacSetPrice',again,10,mus));
    eq('… but by hand: the same row, traced',[book.filter(b=>b.no==='PO-003-printing').length,call('vacHistory',book.find(b=>b.no==='PO-003-printing'))[0].before.status],[1,'void']);
  }

  s.section('a PO added by hand');
  {
    const book=[],o={pos:[po(1404)],parties,book},x={po:'77',job:'printing',party:'asg',articleName:'Old tee',pieces:'1,000'};
    eq('no price yet: it waits, and counts for nothing',(r=>[r.id,r.data.status,r.data.amount,r.data.hand])(call('vacAddPo',x,mus,o)),['PO-077-printing','open',0,true]);
    save(book,call('vacAddPo',x,mus,o));
    eq('twice is refused',call('vacAddPo',Object.assign({},x,{po:'po-77'}),mus,o).error,'PO-077 printing is already with Asghar Printing.');
    const l=lines([],book)[0];
    eq('it is a line that needs a price',[l.state,l.pieces,l.hand],['price',1000,true]);
    save(book,call('vacSetPrice',l,5,mus));
    eq('priced: a bill',[book[0].status,book[0].amount],['posted',5000]);
    eq('an app PO brings its own product and pieces',(r=>[r.data.article,r.data.pieces])(call('vacAddPo',{po:1404,job:'embroidery',party:'nis',pieces:3},mus,o)),['TEE-1404',120]);
    [[{po:'x'},'po'],[{job:'sewing'},'job'],[{party:'mill'},'party'],[{po:'78',articleName:''},'articleName'],[{po:'78',pieces:'2.5'},'pieces'],[{po:'78',rate:'x'},'rate']].forEach(([c,f])=>eq('refused: '+f,call('vacAddPo',Object.assign({},x,c),mus,o).field,f));
  }

  s.section('opening balance, proof, void');
  {
    const book=[];
    save(book,call('vacOpening',{party:'asg',amount:5000,date:'2026-12-01'},own(0),book));
    eq('one per vendor: the second is a traced change',call('vacOpening',{party:'asg',amount:6000,date:'2026-12-01',reason:'Counted again'},own(1),book).data.rev,2);
    eq('… with a reason',call('vacOpening',{party:'asg',amount:6000,date:'2026-12-01'},own(1),book).error,'Say why it is changed.');
    const p=save(book,call('vacPayment',{party:'asg',amount:2000,holder:'1011'},mus,{parties,book}));
    const att={publicId:'ma/'+'a'.repeat(64),format:'jpg',resourceType:'image',type:'authenticated',version:1,bytes:10,name:'slip.jpg',mime:'image/jpeg',by:'mustafa',at:AT};
    const a=call('vacProof',p,att);
    s.ok('proof later adds the file and nothing else',!a.error&&a.data.attachments.length===1&&J(Object.assign({},a.data,{attachments:[]}))===J(p),J(a));
    eq('Mustafa voids his own payment',call('vacCanVoid',p,'mustafa'),true);
    eq('… never an owner’s, nor the opening',[call('vacCanVoid',Object.assign({},p,{by:'afnan'}),'mustafa'),call('vacCanVoid',book[0],'mustafa')],[false,false]);
    eq('a void needs a reason',call('vacVoid',p,' ',mus).error,'Say why it is voided.');
    eq('an opening journal already holding the debt is named',call('vacOpeningClash','asg',[{no:'JV-1',dt:'journal',kind:'opening',lines:[{account:'2010',party:'asg',side:'cr',amount:5}]}]),['JV-1']);
  }

  s.section('dashboard, ledger, search and Excel agree');
  {
    const book=[],ps=[po(1,{code:'A'}),po(2,{code:'B',jobs:[{kind:'embroidery',vendor:'Nisa Embroidery'}]}),po(3,{code:'C'})];
    save(book,call('vacOpening',{party:'asg',amount:1000,date:'2026-11-30'},own(0),book));
    save(book,call('vacSetPrice',lines(ps,book).find(l=>l.po==='PO-001'),10,own(1),{date:'2026-12-10'}));
    save(book,call('vacPayment',{party:'asg',amount:700,holder:'1011',date:'2026-12-15',note:'Cash'},mus,{parties,book}));
    const l=lines(ps,book),range={from:'2026-12-01',to:'2026-12-30'},o={lines:l,book,party:'asg',range};
    const a=call('vacAccount',o),g=call('vacLedger',book,'asg',range),x=call('vacExport',Object.assign({vendor:'Asghar Printing'},o));
    eq('figures',[a.balance,a.billed,a.paid,a.pieces,a.needPrice,a.unpaid,a.lines.length],[1500,1200,700,120,1,1,2]);
    eq('ledger: brought forward, then a running balance',[g.forward,g.rows.map(r=>r.balance),g.closing],[1000,[2200,1500],1500]);
    eq('closing is what is owed',g.closing,a.balance);
    eq('Excel: four sheets',x.map(y=>y.name),['Summary','POs','Ledger','Payments']);
    eq('… the ledger sheet closes on the same figure',x[2].rows[x[2].rows.length-1],['','Total','',1200,700,1500]);
    eq('all vendors together',call('vacAccount',{lines:l,book,party:'',range:{}}).lines.length,3);
    const find=q=>call('vacSearch',l,q).map(y=>y.po);
    eq('search by number in any spelling',[find('po-001'),find('PO 3')],[['PO-001'],['PO-003']]);
    eq('… by words',find('nisa tee'),['PO-002']);
  }
  return s;
};
