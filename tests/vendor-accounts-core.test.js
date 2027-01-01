/* The vendor accounts' arithmetic (js/vendor-accounts-core.js): lines from POs, prices, bills, payments, ledger, Excel rows. The rule itself: tests/rules-emulator-vendor-book.js. */
'use strict';
const harness=require('./harness');
const J=v=>JSON.stringify(v);

module.exports=async function(){
  const s=harness.suite('vendor-accounts-core');
  const app=harness.loadApp({files:['js/store-accounts.js','js/ma-core.js','js/vendor-pass.js','js/vendor-accounts-core.js','js/vendor-invoices.js']});
  const eq=(n,a,b)=>s.eq(n,J(a),J(b));
  // Values cross into the app as JSON; `was` rows come back equal, not identical.
  const call=(fn,...a)=>{const r=app.run('JSON.stringify('+fn+'('+a.map(x=>x===undefined?'undefined':J(x)).join(',')+'))');return r===undefined?undefined:JSON.parse(r);};
  const AT=Date.UTC(2026,11,30,8),mus={by:'mustafa',at:AT},own=(n)=>({by:'afnan',at:AT+n});
  const vr=(no,name,x)=>Object.assign({kind:'vendor',no,vendor:no,date:'2026-12-01',amount:0,note:'',status:'posted',by:'afnan',ts:1,rev:1,edits:[],name,names:[],stores:[]},x),VS=[vr('asg','Asghar Printing'),vr('nis','Nisa Embroidery'),vr('feb','Febknit')];
  const nb=()=>JSON.parse(J(VS)),rows=book=>book.filter(d=>d.kind!=='vendor');
  const file=n=>({publicId:'ma/'+String(n||'a').repeat(64),format:'jpg',resourceType:'image',type:'authenticated',version:1,bytes:1000,name:'slip.jpg',mime:'image/jpeg'});
  const po=(n,x)=>Object.assign({id:'PO-'+n,flow:2,code:'TEE-'+n,name:'Tee '+n,createdAt:'2026-12-10',qty:120,jobs:[{kind:'printing',vendor:'Asghar Printing'}]},x||{});
  const lines=(pos,book)=>call('vacLines',{pos,book:book||VS});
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
  eq('the first day of a year: this month, last month, three months',['month','last','three'].map(k=>call('vacRange',k,'2027-01-01')),[{from:'2027-01-01',to:'2027-01-01'},{from:'2026-12-01',to:'2026-12-31'},{from:'2026-11-01',to:'2027-01-01'}]);
  eq('... and of March',call('vacRange','last','2027-03-01'),{from:'2027-02-01',to:'2027-02-28'});
  eq('invoice numbers start again with the month, also over a year end',['2026-12-31','2027-01-01','2027-02-01'].map(d=>call('vinNo',[{kind:'invoice',no:'AP-2612-007'},{kind:'invoice',no:'AP-2702-002'}],'Asghar Printing',d)),['AP-2612-008','AP-2701-001','AP-2702-003']);
  eq('three months',call('vacRange','three','2027-01-05'),{from:'2026-11-01',to:'2027-01-05'});

  s.section('lines come from the POs');
  {
    const l=lines([po(1404,{jobs:[{kind:'printing',vendor:'asghar  printing'},{kind:'embroidery',vendor:'Nisa Embroidery'}],work:{dye:{vendor:'Febknit'}}}),po(1300,{createdAt:'2026-11-30'}),po(1405,{poStatus:'cancelled'}),po(1406,{jobs:[{kind:'printing',vendor:'Somebody else'}]}),{id:'PO-9',createdAt:'2026-12-10',qty:5}]);
    eq('one line per job; older than the start day, cancelled and old-style POs give none',l.map(x=>x.id).sort(),['PO-1404-dye','PO-1404-embroidery','PO-1404-printing','PO-1406-printing']);
    eq('each at its vendor, a name matched whatever its spacing',l.filter(x=>x.po==='PO-1404').map(x=>x.vendor).sort(),['asg','feb','nis']);
    eq('a vendor not kept here has no account',l.find(x=>x.po==='PO-1406').vendor,'');
    eq('… and cannot be billed',call('vacSetPrice',l.find(x=>x.po==='PO-1406'),45,mus).error,'Somebody else is not in Vendors yet.');
    eq('ordered pieces until the cut is final',[l[0].pieces,l[0].cut,l[0].state],[120,null,'price']);
    eq('a cut that is not final changes nothing',lines([po(1,{cutQty:{S:50,M:60}})])[0].pieces,120);
    eq('… a final one does',lines([po(1,{cutQty:{S:50,M:68},cutAt:'2026-12-12'})])[0].pieces,118);
  }

  s.section('a price makes the bill, and is remembered for the product and process');
  {
    const book=nb(),p1=po(1404),p2=po(1410,{code:'TEE-1404',createdAt:'2026-12-20',qty:50});
    save(book,call('vacSetPrice',lines([p1])[0],'82.5',mus));
    const b=rows(book)[0];
    eq('the bill',[b.no,b.amount,b.rate,b.pieces,b.status,b.by,b.date,b.vendor,b.rev,b.edits.length],['PO-1404-printing',9900,82.5,120,'posted','mustafa','2026-12-10','asg',1,0]);
    const l=lines([p1,p2],book),auto=call('vacAutoBills',l,own(1));
    eq('the next PO of the product is billed by itself',auto.map(r=>[r.id,r.data.amount,r.data.auto]),[['PO-1410-printing',4125,true]]);
    eq('another process has no price',call('vacPrice',book,'TEE-1404','embroidery'),null);
    save(book,auto[0]);
    eq('nothing is billed twice',call('vacAutoBills',lines([p1,p2],book),own(2)),[]);
    const l2=lines([p1,p2],book).find(x=>x.po==='PO-1410');
    eq('a change needs a reason',call('vacSetPrice',l2,90,own(3)).error,'Say why it is changed.');
    save(book,call('vacSetPrice',l2,90,own(3),{reason:'New rate'}));
    eq('a new price leaves the old bill alone',rows(book).map(x=>x.amount),[9900,4500]);
    eq('… is the one remembered now, with who set it',[call('vacPrice',book,'TEE-1404','printing').rate,call('vacPrice',book,'TEE-1404','printing').by],[90,'afnan']);
    eq('… and its history says from what to what',call('vacHistory',rows(book)[1]).map(e=>[e.before.rate,e.after.rate,e.reason]),[[82.5,90,'New rate']]);
  }

  s.section('the cut becomes final after the bill');
  {
    const book=nb(),p=po(1404);
    save(book,call('vacSetPrice',lines([p])[0],100,mus));
    const cut=po(1404,{cutQty:{S:118},cutAt:'2026-12-20'});
    let r=call('vacPieceEdits',lines([cut],book),mus);
    eq('one traced change to save',[r.length,r[0].data.amount,r[0].data.edits[0].reason,r[0].data.edits[0].before.pieces],[1,11800,'Cutting is final',120]);
    eq('the line keeps the saved bill until then',lines([cut],book)[0].amount,12000);
    const l=lines([p],book)[0];
    save(book,call('vacPayment',{vendor:'asg',amount:12000,method:'cash',bill:l.id,line:l},own(1),book));
    r=call('vacPieceEdits',lines([cut],book),mus);
    eq('paid above the new amount: nobody is asked, the reason says where it goes',[r.length,r[0].data.edits[0].reason],[1,'Cutting is final. ₨200 more was paid: it goes to the oldest bill, or stays paid ahead']);
    save(book,r[0]);
    eq('… listed as done by the app, not as a decision',[call('vacAppDid',book,'asg').map(x=>[x.row.po,x.edit.before.pieces,x.edit.after.pieces]),call('vacChecks',lines([cut],book),[],true)],[[['PO-1404',120,118]],[]]);
    eq('… which then shows as paid ahead, never lost',call('vacAccount',{book,lines:lines([cut],book),vendor:'asg'}).advance,200);
    eq('done: nothing more to change',call('vacPieceEdits',lines([cut],book),mus),[]);
  }

  s.section('payments: one bill, or the oldest first');
  {
    const book=nb(),ps=[po(1,{code:'A'}),po(2,{code:'B'}),po(3,{code:'C'})];
    ['2026-12-11','2026-12-12','2026-12-13'].forEach((d,i)=>save(book,call('vacSetPrice',lines(ps,book).find(l=>l.po==='PO-00'+(i+1)),10,own(i),{date:d})));
    const pay=(x,n)=>call('vacPayment',Object.assign({vendor:'asg',method:'cash'},x),own(10+n),book);
    const st=()=>lines(ps,book).sort((a,b)=>a.id<b.id?-1:1).map(l=>l.paid+l.state);
    const l3=lines(ps,book).find(l=>l.po==='PO-003');
    eq('Mark paid never pays more than is left',pay({bill:l3.id,line:l3,amount:1201},0).error,'Only ₨1,200 is left on this bill.');
    save(book,pay({bill:l3.id,line:l3,amount:1200},0));
    save(book,pay({amount:'1,500'},1));
    eq('a plain one clears the oldest, round the bill already paid',st(),['1200paid','300part','1200paid']);
    const adv=pay({amount:1000},2);
    eq('above everything owed: said first',adv.advance,100);
    save(book,adv);
    eq('… kept as paid ahead',[call('vacAccount',{book,lines:[],vendor:'asg'}).balance,call('vacAllocate',book,'asg').advance],[-100,100]);
    eq('how it was paid is needed',pay({amount:5,method:'cheque'},3).field,'method');
    ['0','-5','10.5','abc',''].forEach(a=>eq('amount refused: '+J(a),pay({amount:a},3).field,'amount'));
    eq('not a future day',pay({amount:5,date:'2027-01-02'},3).field,'date');
    eq('not a vendor without an account',pay({amount:5,vendor:'mill'},3).field,'vendor');
    const b3=book.find(b=>b.no==='PO-003-printing');
    save(book,call('vacVoid',b3,'Wrong PO',own(20),book));
    eq('a paid bill made void: its money moves to what is owed, nothing is lost',[st().slice(0,2),call('vacAllocate',book,'asg').advance],[['1200paid','1200paid'],1300]);
    const again=lines(ps,book).find(l=>l.po==='PO-003');
    eq('a void bill is never made again by itself',[again.state,!!again.voided,call('vacAutoBills',[again],mus)],['price',true,[]]);
    save(book,call('vacSetPrice',again,10,mus));
    eq('… but by hand: the same row, traced',[book.filter(b=>b.no==='PO-003-printing').length,call('vacHistory',book.find(b=>b.no==='PO-003-printing'))[0].before.status],[1,'void']);
  }

  s.section('a PO added by hand');
  {
    const book=nb(),o={pos:[po(1404)],book},x={po:'77',job:'printing',vendor:'asg',articleName:'Old tee',pieces:'1,000'};
    eq('no price yet: it waits, and counts for nothing',(r=>[r.id,r.data.status,r.data.amount,r.data.hand])(call('vacAddPo',x,mus,o)),['PO-077-printing','open',0,true]);
    save(book,call('vacAddPo',x,mus,o));
    eq('twice is refused',call('vacAddPo',Object.assign({},x,{po:'po-77'}),mus,o).error,'PO-077 printing is already with Asghar Printing.');
    const l=lines([],book)[0];
    eq('it is a line that needs a price',[l.state,l.pieces,l.hand],['price',1000,true]);
    save(book,call('vacSetPrice',l,5,mus));
    eq('priced: a bill',[rows(book)[0].status,rows(book)[0].amount],['posted',5000]);
    eq('an app PO brings its own product and pieces',(r=>[r.data.article,r.data.pieces])(call('vacAddPo',{po:1404,job:'embroidery',vendor:'nis',pieces:3},mus,o)),['TEE-1404',120]);
    [[{po:'x'},'po'],[{job:'sewing'},'job'],[{vendor:'mill'},'vendor'],[{po:'78',articleName:''},'articleName'],[{po:'78',pieces:'2.5'},'pieces'],[{po:'78',rate:'x'},'rate']].forEach(([c,f])=>eq('refused: '+f,call('vacAddPo',Object.assign({},x,c),mus,o).field,f));
  }

  s.section('payments: cash or with proof');
  {
    const book=nb(),pay=x=>call('vacPayment',Object.assign({vendor:'asg',amount:2000},x),mus,book);
    ['bank','other'].forEach(m=>eq(m+' without proof is refused',pay({method:m}).field,'proof'));
    const b=pay({method:'bank',proof:file()});
    eq('with it, it is saved with the file and who added it',[b.data.method,b.data.proof.publicId,b.data.proof.by,b.data.proof.at],['bank',file().publicId,'mustafa',AT]);
    [['a file over 10 MB',{bytes:10485761}],['of no known size',{bytes:null}],['a public file',{type:'upload'}],['a Word file',{format:'doc'}],['an address',{publicId:'https://x.test/a.jpg'}]].forEach(([n,x])=>eq('refused as proof: '+n,pay({method:'cash',proof:Object.assign(file(),x)}).field,'proof'));
    const p=save(book,pay({method:'cash'}));
    eq('cash needs none',[p.method,p.proof],['cash',null]);
    eq('the ledger says how',call('vacLedger',book,'asg').rows[0].what,'Paid in cash');
    const a=save(book,call('vacProof',p,file('b'),own(1))),c=save(book,call('vacProof',a,file('c'),own(2)));
    eq('proof later, then another: the first stays in the history',[c.proof.publicId[3],c.rev,c.edits.map(e=>[e.reason,e.fields.join(),e.before.proof&&e.before.proof.publicId[3]])],['c',3,[['Proof added','proof',null],['Another proof','proof','b']]]);
    eq('nothing else moved',[c.amount,c.method,c.by],[2000,'cash','mustafa']);
    eq('Mustafa voids his own payment',call('vacCanVoid',c,'mustafa'),true);
    eq('… never an owner’s; and nobody voids a vendor',[call('vacCanVoid',Object.assign({},c,{by:'afnan'}),'mustafa'),call('vacCanVoid',book[0],'afnan')],[false,false]);
    eq('a void needs a reason',call('vacVoid',c,' ',mus,book).error,'Say why it is voided.');
    save(book,call('vacVoid',c,'Typed twice',mus,book));
    s.ok('no proof on a void one',/that counts/.test(call('vacProof',rows(book)[0],file(),mus).error));
    eq('the same payment tried again keeps its number',pay({method:'cash',no:'VP-261230-AAAAAA'}).id,'VP-261230-AAAAAA');
  }

  s.section('dashboard, ledger, search and Excel agree');
  {
    const book=nb(),ps=[po(1,{code:'A'}),po(2,{code:'B',jobs:[{kind:'embroidery',vendor:'Nisa Embroidery'}]}),po(3,{code:'C'})];
    Object.assign(book[0],{amount:1000,date:'2026-11-30'});
    save(book,call('vacSetPrice',lines(ps,book).find(l=>l.po==='PO-001'),10,own(1),{date:'2026-12-10'}));
    save(book,call('vacPayment',{vendor:'asg',amount:700,method:'cash',date:'2026-12-15',note:'Cash'},mus,book));
    save(book,call('vacAdjust',{line:lines(ps,book).find(l=>l.po==='PO-001'),amount:'-150',note:'Late',date:'2026-12-20'},mus));
    const l=lines(ps,book),range={from:'2026-12-01',to:'2026-12-30'},o={lines:l,book,vendor:'asg',range};
    const a=call('vacAccount',o),g=call('vacLedger',book,'asg',range),x=call('vacExport',Object.assign({name:'Asghar Printing'},o));
    eq('figures',[a.balance,a.billed,a.paid,a.pieces,a.needPrice,a.unpaid,a.lines.length,a.adjusted,a.months.reduce((n,m)=>n+m.adjusted,0)],[1350,1200,700,120,1,1,2,-150,-150]);
    eq('ledger: brought forward, then a running balance',[g.forward,g.rows.map(r=>r.balance),g.closing],[1000,[2200,1500,1350],1350]);
    eq('closing is what is owed',g.closing,a.balance);
    eq('Excel: five sheets',x.map(y=>y.name),['Summary','POs','Adjustments','Ledger','Payments']);
    const sheet=n=>x.find(y=>y.name===n).rows,last=n=>sheet(n)[sheet(n).length-1],row=n=>(sheet('Summary').find(z=>z[0].startsWith(n))||[])[1];
    eq('… the summary adds up: owed at the start, plus billed and adjusted, less paid, is owed at the end',[row('Owed at the start'),row('Billed'),row('Adjustments'),row('Paid'),row('Owed at the end')],[1000,1200,-150,700,1350]);
    const jan=call('vacExport',Object.assign({name:'A',today:'2026-12-30'},o,{range:{from:'2026-12-01',to:'2026-12-12'}}))[0].rows.map(z=>z[1]);
    eq('… a part of the month closes on its own last day, and today is said apart',[jan[3],jan[7],jan[9]],[1000,2200,1350]);
    eq('… every list has its total',[last('POs').slice(9,14),last('Adjustments')[4],last('Payments')[2]],[[1200,-150,1050,0,1050],-150,700]);
    eq('… the adjustments, each with its PO, reason and who',sheet('Adjustments')[1],['2026-12-20','PO-001','Printing','Tee 1',-150,'Late','mustafa']);
    eq('… the ledger sheet closes on the same figure',last('Ledger'),['','Total','',1200,-150,700,1350]);
    eq('all vendors together',call('vacAccount',{lines:l,book,vendor:'',range:{}}).lines.length,3);
    eq('… the POs sheet: bill, adjusted, to pay, and why',(r=>[r[9],r[10],r[11],r[r.length-2]])(x[1].rows.find(r=>r.includes('PO-001'))),[1200,-150,1050,call('maRsSigned',-150)+' Late']);
    const find=q=>call('vacSearch',l,q).map(y=>y.po);
    eq('search by number in any spelling',[find('po-001'),find('PO 3')],[['PO-001'],['PO-003']]);
    eq('… by words',find('nisa tee'),['PO-002']);
  }

  s.section('adjustments: plus or minus, on a bill');
  {
    const book=nb(),p=po(1404),L=()=>lines([p],book)[0],adj=(amount,n,x)=>call('vacAdjust',Object.assign({line:L(),amount,note:'Ten spoiled'},x),n===undefined?mus:own(n));
    eq('needs a bill',adj(5).field,'line');
    save(book,call('vacSetPrice',L(),100,mus));
    [['0','amount'],['1.5','amount'],['abc','amount'],['-12001','amount']].forEach(([a,f])=>eq('refused: '+a,adj(a).field,f));
    eq('needs a reason',adj(5,0,{note:' '}).field,'note');
    eq('no future day',adj(5,0,{date:'2027-01-02'}).field,'date');
    const minus=save(book,adj('-2,000'));
    eq('the bill stays, what is to be paid moves',(l=>[l.amount,l.adjust,l.total,l.left,l.state,l.adjusts.length,rows(book)[0].rev])(L()),[12000,-2000,10000,10000,'unpaid',1,1]);
    save(book,call('vacPayment',{vendor:'asg',amount:9000,method:'cash',bill:L().id,line:L()},own(1),book));
    eq('more off than is left: said, and allowed up to the whole bill',(x=>[x.error,x.over,x.data.amount])(adj('-1001')),[undefined,1,-1001].map(x=>x===undefined?null:x));
    eq('… never more than the bill',adj('-10001').error,'This bill is ₨10,000 after its adjustments, so no more can be taken off.');
    const plus=save(book,adj(500,2));
    eq('several on one bill',(l=>[l.total,l.left])(L()),[10500,1500]);
    eq('Mark paid takes the whole of it',call('vacPayment',{vendor:'asg',amount:1501,method:'cash',bill:L().id,line:L()},own(3),book).error,'Only ₨1,500 is left on this bill.');
    save(book,call('vacPayment',{vendor:'asg',amount:1500,method:'cash',bill:L().id,line:L()},own(3),book));
    eq('paid',[L().state,L().left],['paid',0]);
    eq('the bill is not voided under them',call('vacVoid',rows(book)[0],'x',mus,book).error,'Cancel its 2 adjustments first.');
    eq('any of the three cancels one',call('vacCanVoid',plus,'mustafa'),true);
    const c=call('vacVoid',plus,'Agreed otherwise',mus,book);
    eq('… and is told what is then paid too much',c.over,500);
    save(book,c);
    const a=call('vacAccount',{book,lines:[L()],vendor:'asg',range:{}}),x=call('vacExport',{name:'Asghar',lines:[L()],book,vendor:'asg',range:{}});
    eq('… which is paid ahead; the cancelled row stays to be seen',[a.advance,a.balance,a.billed,a.adjusted,L().adjusts.map(d=>d.status)],[500,-500,12000,-2000,['posted','void']]);
    eq('a change of price that the adjustments would push below zero',call('vacSetPrice',L(),10,own(4),{reason:'x'}).error,'The adjustments would take off more than this bill. Cancel one first.');
    s.ok('Excel: a cancelled one is not in the figures',x[1].rows.some(r=>r.includes(10000)));
  }
  {
    const book=nb(),p=po(1404),L=q=>lines([q||p],book)[0];
    save(book,call('vacSetPrice',L(),100,mus));
    save(book,call('vacAdjust',{line:L(),amount:-11900,note:'x'},mus));
    const r=call('vacPieceEdits',[L(po(1404,{cutQty:{S:118},cutAt:'2026-12-20'}))],mus);
    eq('a cut that takes the bill below its adjustments waits for a person',[r,call('vacChecks',[L(po(1404,{cutQty:{S:118},cutAt:'2026-12-20'}))],[]).map(x=>x.kind)],[[],['below']]);
    const orphan=book.concat([Object.assign({},rows(book)[1],{no:'VA-X',bill:'PO-9-printing',amount:70})]);
    eq('one whose bill is not there still counts, as in the owners’ books',[call('vacAccount',{book:orphan,lines:[],vendor:'asg',range:{}}).balance,call('vacAllocate',orphan,'asg').advance],[170,0]);
  }

  s.section('the day of a bill: the day of its PO, never before the vendor starts');
  {
    const book=nb();book[0].date='2026-12-05';
    eq('the PO’s day',call('vacSetPrice',lines([po(1)],book)[0],10,mus).data.date,'2026-12-10');
    eq('one function says it',[call('vacBillDay',{day:'2026-12-10',start:'2026-12-05'}),call('vacBillDay',{day:'2026-12-01',start:'2026-12-05'})],['2026-12-10','2026-12-05']);
    const old=po(2,{createdAt:'2026-11-20'}),a=call('vacAddPo',{po:2,job:'printing',vendor:'asg',rate:5},mus,{pos:[old],book});
    eq('an older PO added by hand gets the start day',a.data.date,'2026-12-05');
    eq('… typed before it is refused',call('vacAddPo',{po:'77',job:'printing',vendor:'asg',articleName:'x',pieces:5,date:'2026-12-04'},mus,{pos:[],book}).field,'date');
    const b=save(book,call('vacSetPrice',lines([po(1)],book)[0],10,mus)),l=lines([po(1)],book)[0],d=call('vacSetDay',l,'2026-12-20','Came late',own(1));
    eq('changed with a trace',[d.data.date,d.data.amount,d.data.edits[0].before.date,d.data.edits[0].reason],['2026-12-20',b.amount,'2026-12-10','Came late']);
    eq('… not without a reason, not before the start, not in the future',[call('vacSetDay',l,'2026-12-20',' ',own(1)).field,call('vacSetDay',l,'2026-12-04','x',own(1)).field,call('vacSetDay',l,'2027-02-01','x',own(1)).field],['reason','date','date']);
  }

  s.section('a price for this bill only');
  {
    const book=nb(),p1=po(1,{code:'T',createdAt:'2026-12-08'}),p2=po(2,{code:'T',createdAt:'2026-12-20'}),L=n=>lines([p1,p2],book).find(l=>l.po==='PO-00'+n);
    save(book,call('vacSetPrice',L(2),50,mus));save(book,call('vacAutoBills',lines([p1,p2],book),own(1))[0]);
    eq('offered for the next POs on the newer one, not on the older one',[call('vacNextOn',L(2)),call('vacNextOn',L(1))],[true,false]);
    save(book,call('vacSetPrice',L(1),65,own(2),{reason:'Old rate'}));
    eq('an old bill corrected: the newer price stays the one remembered',[call('vacPrice',book,'T','printing').rate,L(1).rate],[50,65]);
    save(book,call('vacSetPrice',L(1),65,own(3),{reason:'It is the price now',once:false}));
    eq('… unless the person says so',call('vacPrice',book,'T','printing').rate,65);
    save(book,call('vacSetPrice',L(2),70,own(4),{reason:'Rush',once:true}));
    eq('a price for one bill hides nothing: the one before it is remembered',call('vacPrice',book,'T','printing').rate,65);
    save(book,call('vacPieceEdits',[Object.assign(L(2),{pieces:100})],own(5))[0]);
    eq('a change of pieces leaves that as it is',[rows(book).find(b=>b.no==='PO-002-printing').once,call('vacPrice',book,'T','printing').rate],[true,65]);
  }

  s.section('no charge, and another vendor did it');
  {
    const book=nb(),p=po(1,{code:'T'}),L=()=>lines([p],book)[0];
    save(book,call('vacSetPrice',L(),40,mus));save(book,call('vacPayment',{vendor:'asg',amount:1000,method:'cash',bill:L().id,line:L()},own(1),book));
    eq('no charge needs a reason',call('vacFree',L(),' ',own(2)).field,'reason');
    const f=call('vacFree',L(),'Done again for free',own(2));eq('what was paid is said',f.over,1000);save(book,f);
    eq('it costs nothing, waits for nothing, and the price stays remembered',[L().state,L().amount,call('vacAccount',{lines:[L()],book,vendor:'asg'}).needPrice,call('vacPrice',book,'T','printing').rate,call('vacAccount',{lines:[],book,vendor:'asg'}).balance],['free',0,0,40,-1000]);
    save(book,call('vacSetPrice',L(),45,own(3)));eq('a price later',[L().state,L().amount],['part',5400]);
    eq('on a line without a bill: never remembered',(r=>[r.data.status,r.data.amount,r.data.note,call('vacPrice',nb().concat(r.data),'T','printing')])(call('vacFree',lines([p])[0],'Sample',mus)),['free',0,'Sample',null]);
    eq('moving needs a reason and another vendor',[call('vacMove',L(),'nis','',own(4),book).field,call('vacMove',L(),'asg','x',own(4),book).field],['reason','vendor']);
    save(book,call('vacAdjust',{line:L(),amount:-10,note:'x'},own(4)));eq('… and no live adjustment',call('vacMove',L(),'nis','x',own(5),book).error,'Cancel its adjustments first.');
    const a=book.find(d=>d.kind==='adjust');a.status='void';
    const m=call('vacMove',L(),'nis','Asghar was full',own(6),book);eq('the bill goes over as it is; the money paid stays with the first',[m.data.vendor,m.data.amount,m.over],['nis',5400,1000]);save(book,m);
    eq('no advice to void it afterwards',[L().vendor,L().warn],['nis','']);
    eq('… but a new vendor on the PO is said',lines([po(1,{code:'T',jobs:[{kind:'printing',vendor:'Febknit'}]})],book)[0].warn,'vendor');
    const n=call('vacMove',lines([po(9,{jobs:[{kind:'printing',vendor:'Star'}]})])[0],'feb','He did it',mus,VS);eq('a PO with a vendor nobody knows gets one',[n.data.vendor,n.data.status,n.data.hand,n.data.note],['feb','open',true,'He did it']);
  }

  s.section('a product that gets its code later keeps its price');
  {
    const book=nb(),old=po(1,{code:'',name:'Tee'}),now=po(2,{code:'T1',name:'Tee'});save(book,call('vacSetPrice',lines([old],book)[0],40,mus));
    eq('the price of the name is the price of the code',lines([now],book)[0].price.rate,40);
    save(book,call('vacSetPrice',lines([now],book)[0],45,own(1)));eq('… and the newest counts for both',[call('vacPrice',book,'T1','printing','Tee').rate,call('vacPrice',book,'TEE','printing','Tee').rate],[45,45]);
    eq('two codes with one name stay two products',lines([po(3,{code:'T2',name:'Tee'})],nb().concat(rows(book).find(b=>b.article==='T1')))[0].price,null);
  }

  s.section('invoices');
  const invoice=n=>{   // n POs with a bill of 1,000 each, and an invoice of all of them
    const book=nb(),pos=Array.from({length:n},(_,i)=>po(1+i,{qty:10,createdAt:'2026-12-'+String(1+i%20).padStart(2,'0')})),L=()=>lines(pos,book),put=w=>{const all=[].concat(w,w.touch||[]);if(w.error)throw new Error(w.error);all.forEach(x=>save(book,x));return w.data;};
    L().forEach(l=>put(call('vacSetPrice',l,100,mus)));
    const o=()=>({book,lines:L()}),make=(ids,x)=>call('vinMake',Object.assign({vendor:'asg',range:{from:'2026-12-01',to:'2026-12-31'},ids:ids||L().map(l=>l.id)},x),own(9),o());
    const pay=(u,no,x)=>call('vacPayment',Object.assign({vendor:'asg',bill:no,inv:book.find(d=>d.no===no),lines:L(),method:'cash'},x),{by:u,at:AT+50},book);
    return{book,pos,L,put,o,make,pay};
  };
  ['Asghar Printing','Febknit','Al Nisa Embroidery House','X'].forEach((n,i)=>eq('short name of '+n,call('vinCode',n),['AP','FEB','ANE','XX'][i]));
  {
    const x=invoice(3),{book,L,put,make,pay}=x;put(call('vacAdjust',{line:L()[2],amount:-200,note:'2 damaged'},mus));put(call('vacPayment',{vendor:'asg',amount:300,method:'cash'},own(1),book));
    eq('all that is left, oldest first; a PO without a price is named',(p=>[p.lines.map(l=>[l.po,l.left]),p.left.map(l=>l.po)])(call('vinPick',lines(x.pos.concat(po(9)),book),'asg',{from:'',to:''})),[[['PO-001',500],['PO-002',1000],['PO-003',1000]],['PO-009']]);
    eq('nothing ticked',make([]).error,'Tick at least one PO.');
    const i1=put(make(['PO-001-printing','PO-002-printing']));
    eq('number, state, total, and the bills hold it',[i1.no,i1.status,i1.amount,rows(book).filter(d=>d.inv==='AP-2612-001').length,i1.lines['PO-001-printing'].paid],['AP-2612-001','open',1500,2,300]);
    eq('it is no money by itself',call('vacAccount',{book,lines:[],vendor:'asg'}).balance,2500);
    eq('a bill is on one live invoice only',[call('vinPick',L(),'asg',{}).lines.map(l=>l.po),!!make(['PO-001-printing']).error],[['PO-003'],true]);
    const i2=put(make(['PO-003-printing']));eq('the next number',i2.no,'AP-2612-002');put(call('vacVoid',i2,'Wrong dates',mus,book));eq('cancelled: its bill is free, the number is not used again',[call('vinPick',L(),'asg',{}).lines.map(l=>l.po),make(['PO-003-printing']).id],[['PO-003'],'AP-2612-003']);
    eq('nothing changed yet',call('vinStale',i1,L()),[]);
    put(call('vacSetPrice',L().find(l=>l.po==='PO-002'),110,mus,{reason:'New rate'}));
    eq('a bill changed: it says so, and is not paid on old figures',[call('vinStale',i1,L()),/Press Update first/.test(pay('mustafa',i1.no).error)],[['PO-002-printing'],true]);
    const up=put(call('vinUpdate',i1,mus,x.o()));eq('updated: version 2, the old figures stay in the history',[up.amount,call('vinVersion',up),up.edits[0].before.amount,call('vinStale',up,L())],[1600,2,1500,[]]);
    const p=pay('mustafa',i1.no,{amount:5});eq('the payment is exactly what is due, whatever is typed',[p.data.amount,p.data.bill,p.touch.data.status,p.same.length],[1600,'AP-2612-001','paid',2]);put(p);
    eq('its bills are paid and locked, the third is not',L().map(l=>[l.po,l.state,l.locked]),[['PO-003','unpaid',false],['PO-002','paid',true],['PO-001','paid',true]]);
    eq('paid again',pay('mustafa',i1.no).error,'Invoice AP-2612-001 is paid already.');
    const l=L()[2],inv=book.find(d=>d.no===i1.no),no=/^Paid on invoice AP-2612-001\. Only Afnan or Ammar/,old=book.find(d=>d.amount===300&&d.kind==='payment');
    for(const [n,w] of [['price',call('vacSetPrice',l,1,mus,{reason:'x'})],['no charge',call('vacFree',l,'x',mus)],['date',call('vacSetDay',l,'2026-12-05','x',mus)],['another vendor',call('vacMove',l,'nis','x',mus,book)],['adjustment',call('vacAdjust',{line:l,amount:-1,note:'x'},mus)]])s.ok('Mustafa, locked: '+n,no.test(w.error),J(w));
    for(const [n,w] of [['void',call('vacVoid',l.row,'x',mus,book)],['void of its payment',call('vacVoid',p.data,'x',mus,book)],['another proof',call('vacProof',p.data,file(),mus,book)],['cancel the adjustment of a locked bill',call('vacCanVoid',{kind:'adjust',status:'posted',bill:l.id},'mustafa',book)||{error:'paid invoice'}]])s.ok('Mustafa, locked: '+n,/paid invoice/.test(w.error),J(w));
    eq('the paid invoice itself is not cancelled',call('vacCanVoid',inv,'afnan',book),false);
    s.ok('a plain payment that paid a part of a locked bill is not voided by Mustafa',/paid invoice/.test(call('vacVoid',Object.assign({},old,{by:'mustafa'}),'x',mus,book).error));
    put(call('vacVoid',old,'Typed twice',own(60),book));eq('… which an owner can: that money is then owed again',L().map(l=>[l.po,l.left]),[['PO-003',1000],['PO-002',0],['PO-001',300]]);
    const cut=x.pos.map(q=>q.id==='PO-1'?Object.assign({},q,{cutAt:'x',cutQty:{S:9}}):q),C=()=>lines(cut,book);
    eq('the cut never touches a locked bill: the owners decide',[call('vacPieceEdits',C(),mus),call('vacChecks',C(),[],false),call('vacChecks',C(),[],true).map(c=>[c.kind,c.line.po])],[[],[],[['locked','PO-001']]]);
    eq('nothing was changed after it was paid',call('vinLater',inv,book.filter(d=>d!==old&&d.no!==old.no)),null);
    put(call('vacKeep',C()[2],'Agreed',own(70),'locked'));eq('left as it is: decided, traced',[call('vacChecks',C(),[],true),book.find(d=>d.no==='PO-001-printing').edits.pop().reason],[[],'Agreed']);
    put(call('vacSetPrice',L()[1],120,own(80),{reason:'Agreed later'}));eq('an owner can, the invoice stays as it was paid and names him',[book.find(d=>d.no===i1.no).amount,call('vinLater',inv,book).by,L()[1].left],[1600,'afnan',100]);
    put(call('vacVoid',p.data,'Bounced',own(90),book));eq('its payment is void: the invoice is cancelled, the bills are open and free',[book.find(d=>d.no===i1.no).status,L().map(l=>l.locked),L()[1].left],['void',[false,false,false],1200]);
  }
  {
    const x=invoice(4),i=x.put(x.make());x.put(call('vacVoid',x.L()[0].row,'Not done',mus,x.book));x.put(call('vacPayment',{vendor:'asg',amount:1000,method:'cash',bill:x.L()[3].id,line:x.L()[3]},mus,x.book));
    const up=x.put(call('vinUpdate',i,mus,x.o()));eq('a void bill and a paid one go off it',Object.keys(up.lines).length,2);
    x.put(x.pay('mustafa',i.no));eq('… and are not locked by it',x.L().map(l=>l.locked),[false,true,true,false]);
    const pdf=app.run(`JSON.stringify(vinPdf(${J(x.book.find(d=>d.no===i.no))},{book:${J(x.book)},who:u=>u}))`),d=JSON.parse(pdf);
    eq('the paper',[d.version.slice(0,9),d.range,d.count,d.total,d.rows[0].rate,d.sums],['Version 2','1 Dec to 31 Dec 2026',2,'Rs 2,000','100',[['Bills','Rs 2,000']]]);
  }
  eq('the dates in words',[{from:'2026-12-01',to:'2026-12-31'},{from:'2026-12-20',to:'2027-01-05'},{from:'',to:''},{from:'2026-12-01',to:''},{from:'2026-12-03',to:'2026-12-03'}].map(r=>call('vinDates',r)),['1 Dec to 31 Dec 2026','20 Dec 2026 to 5 Jan 2027','All dates','From 1 Dec 2026','3 Dec 2026']);

  s.section('invoices: work that is not back, POs that are gone, older ones');
  {
    const x=invoice(6),{book,put}=x,gp=(n,o)=>Object.assign({id:'GP-'+n,poId:'PO-'+n,gpType:'garments',gpReason:'process',purpose:'Printing',totalUnits:10,returnedQty:0,expectReturn:true,ts:n},o),short={returnedQty:7,expectReturn:false,closedShort:true,closedAt:5,log:[{action:'close-short',damaged:2,missing:1}]};
    // 1: no pass, cut. 2: not cut. 3: out, nothing back. 4: 6 of 10 back. 5: all back. 6: cut, cancelled
    let pos=x.pos.map((p,i)=>i===1?p:Object.assign({},p,{cutAt:'x',cutQty:{S:10}})),passes=[gp(3),gp(4,{returnedQty:6}),gp(5,{returnedQty:10,expectReturn:false})];
    const at=n=>pos.findIndex(p=>p.id==='PO-'+n),set=(n,o)=>{const i=at(n);pos=pos.slice();pos[i]=Object.assign({},pos[i],o);},L=gone=>call('vacLines',{pos,book,passes,gone}),l=n=>L().find(q=>q.po==='PO-00'+n),o=()=>({book,lines:L()}),make=ids=>call('vinMake',{vendor:'asg',range:{from:'',to:''},ids:ids.map(n=>'PO-00'+n+'-printing')},own(9),o());
    set(6,{poStatus:'cancelled'});
    eq('how far each is',[1,2,3,4,5].map(n=>(w=>[w.text,w.wait,w.left])(call('vacWork',l(n)))),[['No gate pass','',0],['Not cut yet','all',1000],['0 of 10 back','all',1000],['6 of 10 back','part',400],['10 of 10 back','',0]]);
    eq('without a tick: not cut, not back, cancelled',[1,2,3,4,5,6].map(n=>call('vinWait',l(n))),[null,{work:'Not cut yet'},{work:'0 of 10 back'},null,null,{warn:'cancelled'}]);
    eq('a typed PO that is not in the app is not called uncut',call('vacWork',{inApp:false,cut:null,out:null,left:5,rate:1}).wait,'');
    const i=put(make([2,3,4,5,6])),inv=()=>book.find(d=>d.no===i.no),pdf=()=>app.run(`JSON.stringify(vinPdf(${J(inv())},{book:${J(book)},who:u=>u,lines:${J(L())}}))`);
    eq('the paper: for work not back, and what is older',JSON.parse(pdf()).under,['Of this total, Rs 2,400 is for work that is not back yet.','Older unpaid POs, not on this invoice: Rs 1,000.']);
    eq('a PO that was cancelled when it was ticked: known, so no warning',[call('vinStale',inv(),L()),JSON.parse(pdf()).rows[4].notes],[[],['The PO is cancelled']]);
    set(4,{poStatus:'cancelled'});
    eq('cancelled after it was made: said',[call('vinStale',inv(),L()),call('vinGone',inv(),L())],[['PO-004-printing'],['PO-004 is cancelled.']]);
    s.ok('… and not paid before Update',/PO-004 is cancelled\. Press Update to take it off, then pay\./.test(call('vinPayErr',inv(),L()).error));
    const gone=L({'PO-005':true}),noPo=call('vacLines',{pos:pos.filter(p=>p.id!=='PO-5'),book,passes,gone:{'PO-005':true}});s.ok('deleted: the same',call('vinGone',inv(),noPo).includes('PO-005 was deleted.')&&gone.length===6);
    put(call('vinUpdate',inv(),mus,o()));eq('Update takes it off, the one that was known stays',[Object.keys(inv().lines).map(k=>k.slice(0,6)),inv().amount],[['PO-002','PO-003','PO-005','PO-006'],4000]);
    eq('its bill is still to decide',call('vacChecks',L(),[],false).map(c=>[c.kind,c.line.po]),[['cancelled','PO-004'],['cancelled','PO-006']]);
    put(call('vacPayment',{vendor:'asg',bill:i.no,inv:inv(),lines:L(),method:'cash'},{by:'ammar',at:AT+50},book));
    const chk=owner=>call('vacChecks',L(),[],owner).map(c=>c.kind+' '+c.line.po);
    eq('paid: the owners still see the cancelled one, Mustafa does not',[chk(true),chk(false)],[['cancelled PO-004','cancelled PO-006'],['cancelled PO-004']]);
    put(call('vacKeep',l(6),'He did the work',own(60),'gone'));eq('left as it is, with a reason: gone',chk(true),['cancelled PO-004']);
    passes=[gp(3,short),passes[1],passes[2]];
    eq('found damaged after it was paid: for the owners, with the amount',[chk(true).filter(k=>/short/.test(k)),chk(false).filter(k=>/short/.test(k)),l(3).offer],[['short PO-003'],[],{pieces:3,amount:300}]);
    const kept=JSON.parse(J(book));put(call('vacKeep',l(3),'Agreed',own(61),'short'));eq('left as it is: gone',chk(true).filter(k=>/short/.test(k)),[]);
    passes=[gp(3,Object.assign({},short,{returnedQty:6,log:[{action:'close-short',damaged:3,missing:1}]})),passes[1],passes[2]];eq('… until another number is found',chk(true).filter(k=>/short/.test(k)),['short PO-003']);
    book.splice(0,book.length,...kept);put(call('vacAdjust',{line:l(3),amount:-400,note:'3 damaged, 1 missing',pieces:4},own(62)));eq('or taken off: gone too',chk(true).filter(k=>/short/.test(k)),[]);
  }
  {
    // the rules read the earlier invoice of each bill, 20 rows at most in one save
    const x=invoice(18),{book,put}=x;x.L().forEach((l,i)=>{const n=put(x.make([l.id]));put(call('vacVoid',n,'Again',own(i),book));});
    s.ok('bills from 18 different cancelled invoices: a clear message',/more than 17 different cancelled invoices/.test(x.make().error));eq('17 go',!!x.make(x.L().slice(0,17).map(l=>l.id)).data,true);
  }

  s.section('damage that was typed before the pass is closed');
  {
    eq('the pieces are read from the reason',['4 damaged, 3 missing','5 pcs damaged','2 pieces lost','Late by 3 days','',null].map(t=>call('vacShortIn',t)),[7,5,2,0,0,0]);
    const book=nb(),p=po(1,{cutAt:'x',cutQty:{S:120}}),gp=x=>Object.assign({id:'GP-1',poId:'PO-1',gpType:'garments',gpReason:'process',purpose:'Printing',totalUnits:120,returnedQty:0,expectReturn:true,ts:1},x),L=x=>call('vacLines',{pos:[p],book,passes:[gp(x)]})[0];
    save(book,call('vacSetPrice',L(),50,mus));const adj=(note,pieces)=>call('vacAdjust',{line:L(),amount:-250,note,pieces},mus);
    eq('typed pieces win; a wrong number is refused',[adj('5 damaged','').data.pieces,adj('5 damaged','4').data.pieces,adj('x','4.5').field],[5,4,'pieces']);
    save(book,adj('5 damaged'));const short={returnedQty:113,expectReturn:false,closedShort:true,closedAt:5,log:[{action:'close-short',damaged:4,missing:3}]};
    eq('only the two that are new are offered',L(short).offer,{pieces:2,amount:100});
  }

  s.section('more than is owed');
  {
    const book=nb();save(book,call('vacSetPrice',lines([po(1)],book)[0],10,mus));const ask=x=>call('vacPayAsk',Object.assign({vendor:'asg',amount:'1500'},x),mus,book);
    eq('how much over, and what is owed',ask().ahead,{over:300,owed:1200});eq('exactly what is owed: no question',ask({amount:'1200'}),null);
    save(book,call('vacPayment',{vendor:'asg',amount:1500,method:'cash'},own(1),book));eq('paid ahead already: all of it is over',ask({amount:'200'}).ahead,{over:200,owed:0});
  }

  s.section('the price of many lines at once is the price of one');
  {
    const book=nb(),pos=[po(1,{code:'A',name:'Tee | Black'}),po(2,{code:'',name:'Tee | Black',createdAt:'2026-12-12'}),po(3,{code:'A',name:'Tee | Black',createdAt:'2026-12-14'}),po(4,{code:'B',name:'Tee | Black',createdAt:'2026-12-15'}),po(5,{code:'B',name:'Bag',createdAt:'2026-12-16'})];
    [[1,10],[2,12],[4,14]].forEach(([n,rate],i)=>save(book,call('vacSetPrice',lines(pos,book).find(l=>l.po==='PO-00'+n),rate,own(i),{reason:'x'})));
    lines(pos,book).forEach(l=>eq(l.po,l.price,call('vacPrice',book,l.article,l.job,l.articleName)));
    s.ok('… and there are some',lines(pos,book).filter(l=>l.price).length>2);
  }

  s.section('nothing falls out of the page');
  {
    const book=nb(),star=po(5,{jobs:[{kind:'printing',vendor:'Star Prints'}]}),chk=(pos,o)=>{const l=call('vacLines',Object.assign({pos,book},o));return call('vacChecks',l,call('vacSetupPlan',{pos,book,stores:[],today:'2026-12-30'})).map(x=>[x.kind,x.line.po]);};
    eq('a vendor nobody knows is listed',chk([star]),[['vendor','PO-005']]);
    eq('… not one from before every account',chk([Object.assign({},star,{createdAt:'2026-11-01'})]),[]);
    const p=po(6,{ts:5});save(book,call('vacSetPrice',lines([p],book)[0],10,mus));
    eq('a PO that is not in the list is no deleted PO',lines([],book)[0].warn,'missing');
    eq('… only when the server said so',[call('vacLines',{pos:[],book,gone:{'PO-006':true}})[0].warn,chk([],{gone:{'PO-006':true}})],['deleted',[['deleted','PO-006']]]);
    eq('cancelled with a bill',chk([Object.assign({},p,{poStatus:'cancelled'})]),[['cancelled','PO-006']]);
    save(book,call('vacPayment',{vendor:'asg',amount:1200,method:'cash',bill:'PO-006-printing',line:lines([p],book)[0]},own(1),book));
    eq('… paid in full: only its line says it',chk([Object.assign({},p,{poStatus:'cancelled'})]),[]);
    const hand=nb();save(hand,call('vacAddPo',{po:'1500',job:'printing',vendor:'asg',articleName:'Canvas bag',pieces:50,rate:20},mus,{pos:[],book:hand}));
    const app=po(1500,{ts:AT+9e5,qty:300}),same=po(1500,{ts:AT+9e5,name:'Canvas Bag',qty:60}),c=lines([app],hand)[0];
    eq('the number of another product: a clash, nothing changes',[c.warn,c.pieces,c.articleName,c.app.pieces,call('vacPieceEdits',[c],mus)],['clash',50,'Canvas bag',300,[]]);
    eq('the same product and vendor: the PO it was meant for',[lines([same],hand)[0].warn,lines([same],hand)[0].pieces],['',60]);
    eq('another vendor on the PO: a clash too',lines([po(1500,{ts:AT+9e5,name:'Canvas bag',jobs:[{kind:'printing',vendor:'Febknit'}]})],hand)[0].warn,'clash');
    const o={pos:[app],book:hand},y=call('vacClash',c,{how:'same'},own(1),o),z=call('vacClash',c,{how:'other',no:'1500-A'},own(1),o);
    eq('it is that PO: its product and pieces, the price stays',[y.data.article,y.data.pieces,y.data.rate,y.data.hand,y.data.edits[0].before.article],['TEE-1500',300,20,false,'CANVAS BAG']);
    eq('it is not: a number of its own, the old row is void',z.writes.map(w=>[w.id,w.data.status,w.data.amount]),[['1500-A-printing','posted',1000],['PO-1500-printing','void',1000]]);
    eq('… not a number that is taken',[call('vacClash',c,{how:'other',no:'1500'},own(1),o).field,call('vacClash',c,{how:'other',no:'x'},own(1),o).field],['no','no']);
  }

  s.section('garment dye: the vendor by the PO, never by what the library holds');
  {
    const d=po(1,{code:'GP1',jobs:[],work:{dye:true}});app.run("_plibD={art:{GP1:{work:{dye:{vendor:'Other Dyers'}}}}}");
    eq('an older PO that names none',[lines([d])[0].vendorName,call('vgpJobs',d)[0].vendor],['Febknit','Other Dyers']);
    eq('the vendor that New PO saved',[lines([Object.assign({},d,{dyeVendor:'Nisa Embroidery'})])[0].vendor,call('vgpJobs',Object.assign({},d,{dyeVendor:'X Dyers'}))[0].vendor],['nis','X Dyers']);
    app.run('_plibD=null');
  }

  s.section('gate passes: sent, back, damaged, missing');
  {
    const book=nb(),p=po(1,{qty:160,cutAt:'x',cutQty:{S:160}}),gp=x=>Object.assign({id:'GP-1',poId:'PO-1',gpType:'garments',gpReason:'process',purpose:'Printing',totalUnits:160,returnedQty:0,expectReturn:true,ts:1},x);
    const short=gp({returnedQty:153,expectReturn:false,closedShort:true,closedAt:5,log:[{action:'close-short',damaged:4,missing:3}]}),L=l=>call('vacLines',{pos:[p],book,passes:l})[0];
    eq('no pass: not known',L([]).out,null);
    eq('out',(o=>[o.sent,o.back,o.done])(L([gp({returnedQty:100})]).out),[160,100,false]);
    save(book,call('vacSetPrice',L([short]),62.5,mus));const l=L([short]);
    eq('closed short: how many, and what to take off',[[l.out.sent,l.out.back,l.out.damaged,l.out.missing,l.out.done],l.offer],[[160,153,4,3,true],{pieces:7,amount:438}]);
    const a=save(book,call('vacAdjust',{line:l,amount:-438,note:'4 damaged, 3 missing',pieces:7},own(1)));
    eq('taken off: not offered again',[a.pieces,L([short]).offer],[7,null]);
    const i=book.indexOf(a);book[i]=Object.assign({},a,{status:'void'});eq('… until it is cancelled',L([short]).offer.pieces,7);
    book[0]=Object.assign({},book[0],{amount:900});const p2=po(2,{createdAt:'2026-12-20'}),two=()=>call('vacLines',{pos:[p,p2],book,passes:[short]});save(book,call('vacSetPrice',two().find(x=>x.po==='PO-002'),10,own(2)));
    const left=()=>call('vacLeft',two(),book,'asg');eq('left to pay: work back, not back or not known, old balance',(x=>[x.left,x.back,x.out,x.old.left])(left()),[12100,10000,1200,900]);
    save(book,call('vacPayment',{vendor:'asg',amount:700,method:'cash'},own(3),book));eq('… the parts always add up',(x=>[x.left,x.back+x.out+x.old.left,x.old.left])(left()),[11400,11400,200]);
    save(book,call('vacPayment',{vendor:'asg',amount:20000,method:'cash'},own(4),book));eq('… also when more is paid than owed',(x=>[x.left,x.back,x.out,x.old.left])(left()),[0,0,0,0]);
    eq('all vendors together',call('vacLeft',two(),book,'').left,0);
  }

  s.section('two people, one bill');
  {
    const book=nb(),p=po(1);save(book,call('vacSetPrice',lines([p],book)[0],10,mus));const l=lines([p],book)[0],row=l.row;
    const w=[call('vacPayment',{vendor:'asg',amount:500,method:'cash',bill:l.id,line:l},own(1),book),call('vacAdjust',{line:l,amount:-5,note:'x'},own(1))];
    w.forEach(x=>eq('the bill goes up by one rev and nothing else',[x.touch.id,x.touch.data,x.touch.was],[row.no,Object.assign({},row,{rev:2}),row]));
    eq('a payment for the oldest bill touches none',call('vacPayment',{vendor:'asg',amount:500,method:'cash'},own(1),book).touch,null);
    const after=book.concat(w[0].data).map(d=>d.no===row.no?w[0].touch.data:d);
    eq('what others did: the payment, not the new rev',call('vacNews',book,after,{vendor:'asg',bill:l.id}).map(d=>d.kind),['payment']);
    eq('nothing new',call('vacNews',after,after,{vendor:'asg',bill:l.id}),[]);
    const ask=x=>call('vacPayAsk',Object.assign({vendor:'asg',amount:'500',date:w[0].data.date},x),own(2),after);
    eq('the same amount on the same day is asked',ask().same.no,w[0].id);
    eq('another amount is not',ask({amount:501}),null);
    eq('a day before the start, and an old one',[ask({date:'2026-11-30'}).early,call('vacPayAsk',{vendor:'asg',amount:1,date:'2026-12-02'},{by:'afnan',at:AT+70*864e5},after).old],['2026-12-01',98]);
  }

  s.section('setting the four vendors up');
  {
    [['Al-Nisa','Nisa Embroidery',true],['Feb Knit','Febknit',true],['Asghar Printing','Asghar',true],['Star Printing','Asghar Printing',false],['Printing','Embroidery House',false],['','Aqib',false]].forEach(([a,b,w])=>eq(`${a} / ${b}`,call('vacAlike',a,b),w));
    const pos=[po(1),po(2),po(3,{jobs:[{kind:'printing',vendor:'Asghar Prints'}]}),po(4,{jobs:[{kind:'embroidery',vendor:'Nisa Embroidery'}]})];
    const o={pos,stores:[{id:'s1',name:'Asghar Printing',balance:4000,moved:null},{id:'s2',name:'Thread shop',balance:9,moved:null}],book:[],today:'2026-12-30'};
    const row=j=>call('vacSetupPlan',o).find(r=>r.job===j),su=(j,x,who)=>call('vacSetup',Object.assign({row:row(j),day:'2026-12-30',opening:0,stores:row(j).stores.map(v=>v.id)},x),who||own(1),o);
    eq('one row per process',call('vacSetupPlan',o).length,4);
    eq('names as the POs write them, the usual first; what the store owes is offered',[row('printing').name,row('printing').names,row('printing').stores.map(v=>v.id),row('printing').opening,row('printing').vendor],['Asghar Printing',['Asghar Printing','Asghar Prints'],['s1'],4000,null]);
    s.ok('Mustafa cannot',/Only Afnan/.test(su('printing',{},mus).error));
    [[{day:''},'day'],[{day:'2027-05-01'},'day'],[{opening:'x'},'opening']].forEach(([x,f])=>eq('refused: '+J(x),su('printing',x).field,f));
    const store=r=>r.writes.forEach(w=>{const l=w.col?o.stores:o.book,k=w.col?'id':'no',i=l.findIndex(d=>d[k]===w.id),d=Object.assign({},w.merge?l[i]:null,{[k]:w.id},w.data);if(i<0)l.push(d);else l[i]=d;});
    let r=su('printing',{opening:4000});
    eq('one save: the vendor’s row and the store’s mark',r.writes.map(w=>w.col||'vendor_book'),['vendor_book','acct_vendors']);
    eq('the mark holds no money',Object.keys(r.writes[1].data.moved),['day','at','by']);
    store(r);
    const v=r.vendor;
    eq('its row',[v.kind,v.vendor===v.no,v.date,v.amount,v.name,v.names,v.stores],['vendor',true,'2026-12-30',4000,'Asghar Printing',['Asghar Prints'],['s1']]);
    eq('POs in either spelling reach it',call('vacLines',{pos:[po(3,{createdAt:'2026-12-30',jobs:[{kind:'printing',vendor:'asghar prints'}]})],book:o.book})[0].vendor,v.no);
    eq('what was owed at the start is in its balance, and the oldest to be paid',[call('vacAccount',{book:o.book,lines:[],vendor:v.no,range:{}}).balance,call('vacLedger',o.book,v.no).rows[0].what],[4000,'Owed at the start']);
    eq('the step then shows its figures',[row('printing').vendor.no,row('printing').day,row('printing').opening],[v.no,'2026-12-30',4000]);
    eq('corrected later: with a reason',su('printing',{opening:4100}).field,'reason');
    r=su('printing',{opening:4100,reason:'Counted again'});
    eq('… a traced change of the same row',[r.vendor.no,r.vendor.rev,r.vendor.edits[0].fields,r.vendor.edits[0].before.amount],[v.no,2,['amount'],4000]);
    eq('the same again changes nothing',su('printing',{opening:4000,reason:'x'}).error,'Nothing is changed.');
    eq('what a correction does to what is owed, before it is saved',call('vacSetupLeft',row('printing'),'5,000',o.book),{now:4000,after:5000});
    o.book.push({kind:'bill',no:'b',vendor:v.no,date:'2026-12-10',status:'posted',amount:5,edits:[]});v.date='2026-12-01';o.book.find(d=>d.no===v.no).date='2026-12-01';
    eq('a start day after the first bill is refused',su('printing',{day:'2026-12-20',reason:'x'}).field,'day');
    eq('… up to it is fine',su('printing',{day:'2026-12-10',reason:'x'}).error,undefined);o.book.pop();
    r=su('embroidery',{});
    eq('nothing owed: 0; and the store gets a closed record so nobody starts a second one',[r.vendor.amount,r.writes[1].data.active,!!r.writes[1].data.moved,r.writes[1].was],[0,false,true,null]);
    o.book.push(vr('other','Al Nisa',{names:['Nisa Embroidery']}));
    eq('a vendor that is there with that spelling is found, not made again',row('embroidery').vendor.no,'other');
  }
  return s;
};
