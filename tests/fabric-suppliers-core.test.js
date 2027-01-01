/* The sums of the fabric suppliers (js/fabric-suppliers-core.js): ledger, prices, returns, roll cost, moving and dead. Made-up numbers. The saves are in fabric-suppliers-data.test.js, the screen in fabric-suppliers-screen.test.js. */
'use strict';
const harness=require('./harness'),mk=require('./fabric-suppliers-seed');
const J=JSON.stringify,{day,ts,roll,stock,rec,world}=mk;

module.exports=async function(){
  const s=harness.suite('fabric-suppliers-core'),eq=(n,a,b)=>s.eq(n,J(a),J(b)),{V,run}=mk('afnan'),me=u=>({by:u||'afnan',at:Date.now()}),today=day(0);
  const W=(world_,book)=>({book,receipts:world_.fabricin.map(f=>V('fscReceipt',f)),stocks:world_.fabric_inventory,moves:world_.fabric_movements,passes:world_.gatepasses,today}),w0=world();
  const sup=(name,x,book)=>V('fscSupplier',Object.assign({name,names:[],date:day(60),amount:'0'},x),me(),book||[]),JR=sup('JR Traders',{names:['JR Trader','jr trader'],amount:'5,000'}).data,DT=sup('Daniyal Twill',{amount:'-2000'}).data,AK=sup('Akhlaq').data;
  const base=[JR,DT,AK],price=(id,x,book,was)=>{const o=W(w0,book),r=V('fscToPrice',o).find(l=>l.id===id)||V('fscOfRow',was,book);return V('fscPurchase',r,Object.assign({qty:r.qty,unit:r.unit,rate:'500'},x),me(),book,was);};

  const as=(u,f)=>{run(`session.u='${u}'`);const r=f();run("session.u='afnan'");return r;};

  s.section('suppliers and spellings');
  eq('one supplier for three spellings, any case',['JR Trader','jr  traders','JR TRADERS','Al-Hamd',''].map(n=>(V('fscSupplierOf',base,n)||{}).name||null),['JR Traders','JR Traders','JR Traders',null,null]);
  eq('the names kept once',JR.names,['JR Trader']);
  s.ok('a spelling belongs to one supplier',/belongs to JR Traders/.test(sup('New one',{names:['jr trader']},base).error));
  eq('refused: no name, no number, a day to come',[sup(' ').field,sup('A',{amount:'abc'}).field,sup('A',{date:day(-2)}).field],['name','amount','date']);
  eq('names on receipts without a supplier, most used first',V('fscLoose',[AK],W(w0,[]).receipts).map(x=>[x.name,x.receipts]),[['JR Trader',2],['Daniyal Twill',1],['JR Traders',1]]);
  const fixd=V('fscSupplier',{name:'JR Traders',names:[],date:day(60),amount:'6000',reason:'Slip found'},me(),base,JR);eq('a correction is traced',[fixd.data.amount,fixd.data.rev,fixd.data.edits[0].before.amount,fixd.data.edits[0].reason,fixd.data.edits[0].fields],[6000,2,5000,'Slip found',['amount','names']]);

  s.section('a price');
  const p2=price('FAB-002',{rate:'512.50'},base).data;eq('50 kg at 512.50',[p2.no,p2.amount,p2.vendor,p2.recv,p2.date],['P-FAB-002',25625,JR.no,50,day(10)]);
  eq('refused: no price, words, minus, no quantity',[{rate:''},{rate:'abc'},{rate:'-5'},{qty:'0'},{qty:'x'}].map(x=>price('FAB-002',x,base).field),['rate','rate','rate','qty','qty']);
  s.ok('one receipt, one price',/has a price already/.test(V('fscPurchase',Object.assign({},V('fscToPrice',W(w0,base)).find(l=>l.id==='FAB-002')),{qty:50,unit:'kg',rate:5},me(),base.concat(p2)).error));
  s.ok('no supplier: said',/under a supplier first/.test(price('FAB-004',{},[JR]).error));
  const m4=price('FAB-004',{qty:'200',unit:'m',rate:'300'},base).data;eq('weighed 80 kg, billed 200 metres: the cost of a kilo',[m4.amount,m4.unit,m4.recv,V('fscCosts',[m4]).fab['FAB-004'].cost],[60000,'m',80,750]);
  const L=V('fscToPrice',W(w0,base.concat(p2)));eq('what waits, newest first: a supplier, the last price, needed',L.map(r=>[r.id,r.supplier.name,r.last&&r.last.rate,r.before,r.need]),[['FAB-004','Akhlaq',null,false,true],['FAB-005','JR Traders',null,false,true],['FAB-003','Daniyal Twill',null,true,true],['FAB-001','JR Traders',512.5,true,true]]);
  const typed=V('fscRate',{key:'twill__240gsm__khaki',name:'Twill',unit:'m'},{rate:'90'},me(),base).data;eq('an old receipt whose rolls have a typed price needs none',V('fscToPrice',W(w0,base.concat(typed))).find(r=>r.id==='FAB-003').need,false);
  const vd=V('fscVoid',p2,'Typed wrong',me()).data;eq('void, then priced again: the next id',[vd.status,price('FAB-002',{},base.concat(vd)).id],['void','P-FAB-002-2']);

  s.section('the account');
  const p1=price('FAB-001',{rate:'400'},base).data,p5=price('FAB-005',{rate:'600'},base).data,bk=V('fscBack',V('fscReturns',W(w0,base.concat(p1)))[1],{vendor:JR.no,qty:'60',rate:'400'},me(),base.concat(p1)).data;
  const pay=(x,u)=>V('fscPayment',Object.assign({vendor:JR.no,amount:'10000',date:today,method:'cash'},x),me(u),base).data||V('fscPayment',Object.assign({vendor:JR.no,amount:'10000',date:today,method:'cash'},x),me(u),base);
  const pd=pay(),ad=V('fscAdjust',{vendor:JR.no,amount:'-625',note:'Short weight',date:today},me(),base).data,B=base.concat(p1,p2,p5,bk,pd,ad),bal=V('fscBalance',B,JR.no);
  eq('a receipt up to the opening day is in the opening balance: not owed again',[p1.amount,bal],[40000,5000+25625+12000-24000-10000-625]);
  const g=V('fscLedger',B,JR.no,{from:day(9),to:day(0)});eq('a range: forward, the sides, closing',[g.forward,g.bought,g.back,g.adjust,g.paid,g.closing],[30625,12000,24000,-625,10000,bal]);
  eq('the running balance ends at the closing',g.rows[g.rows.length-1].balance,bal);
  const U=V('fscUnpaid',B,JR.no);eq('oldest first: what is left adds up to the balance',U.reduce((n,x)=>n+x.left,0),bal);
  const big=V('fscBalance',B.concat(pay({amount:'100000'})),JR.no);s.ok('paying more shows as paid ahead',big<0);
  eq('paid ahead at the start',V('fscBalance',B,DT.no),-2000);
  eq('refused: a bank payment without proof, a payment before the opening day, an adjustment without why',[pay({method:'bank'}).field,pay({date:day(61)}).field,V('fscAdjust',{vendor:JR.no,amount:'5',date:today},me(),base).field],['proof','date','note']);
  eq('who may',[['purchase','afnan'],['purchase','ammar'],['payment','ammar'],['payment','mustafa'],['payment','claude'],['back','ammar']].map(([k,u])=>as(u,()=>V('fscMay',k))),[true,false,true,false,false,false]);
  s.ok('Ammar voids a payment, not a price',as('ammar',()=>!!V('fscVoid',pd,'x',me('ammar')).data&&/Only Afnan/.test(V('fscVoid',p2,'x',me('ammar')).error)));
  s.ok('a supplier is not voided, a void needs a reason',!!V('fscVoid',JR,'x',me()).error&&V('fscVoid',p2,' ',me()).field==='reason');

  s.section('returns, both ways out');
  const R=V('fscReturns',W(w0,base.concat(p1)));eq('the gate pass and the Returns tab, each by its receipt',R.map(r=>[r.id,r.supplier.name,r.qty,r.rate]),[['R-GP-7-FAB-004','Akhlaq',40,0],['R-mv1-FAB-001','JR Traders',60,400]]);
  eq('its credit is found again, so it is not offered twice',[V('fscReturns',W(w0,B))[1].row.no,V('fscBack',V('fscReturns',W(w0,B))[1],{vendor:JR.no,qty:60,rate:400},me(),B).error],['R-mv1-FAB-001','This return has its credit already.']);
  const two=world();two.fabric_inventory[0].rolls[2]=roll('J3',50,{sourceFabId:'FAB-002',status:'returned_supplier'});two.fabric_movements[0].rollCodes=['J2','J3'];two.fabric_movements[0].qty=110;
  const akJ=[sup('JR One',{names:['JR Trader']}).data,sup('JR Two',{names:['JR Traders']}).data];eq('one return, two suppliers: two lines',V('fscReturns',W(two,akJ)).filter(r=>r.src==='mv1').map(r=>[r.supplier.name,r.qty]),[['JR One',60],['JR Two',50]]);
  const late=[sup('Akhlaq',{date:day(1)}).data];eq('back before the opening day: no credit',[V('fscReturns',W(w0,late))[0].before,/opening balance has it/.test(V('fscBack',V('fscReturns',W(w0,late))[0],{vendor:late[0].no,qty:1,rate:1},me(),late).error)],[true,true]);
  const gone=world();gone.gatepasses[0].voided=true;const c7=V('fscBack',V('fscReturns',W(w0,base))[0],{vendor:AK.no,qty:40,rate:100},me(),base).data,fl=V('fscFlags',W(gone,base.concat(c7)),V('fscReturns',W(gone,base.concat(c7))));eq('a voided pass whose credit exists is flagged',[fl.length,fl[0].gone,/GP-7 was voided/.test(fl[0].why[0]),V('fscFix',fl[0],false,me(),base.concat(c7)).data.status],[1,true,true,'void']);

  s.section('the receipt changed after the price');
  const ch=world();ch.fabricin[1].totalWeight=48;const bo=base.concat(p2),fg=()=>V('fscFlags',W(ch,bo),[]);eq('flagged, nothing changed by itself',[fg().length,fg()[0].why],[1,['Received 50 kg then, 48 kg now']]);
  const fx=V('fscFix',fg()[0],false,me(),bo).data,kp=V('fscFix',fg()[0],true,me(),bo).data;eq('one tap: the bill follows',[fx.qty,fx.amount,fx.recv,fx.rcpt.qty],[48,24600,48,48]);eq('or the bill stays',[kp.qty,kp.amount,kp.recv,kp.rcpt.qty],[50,25625,50,48]);
  eq('after either, no flag',[fx,kp].map(d=>V('fscFlags',W(ch,base.concat(d)),[]).length),[0,0]);
  const un=world();un.fabricin[3].totalWeight=75;eq('billed in metres: the metres stay, the kilo cost follows',(d=>[d.qty,d.amount,d.recv])(V('fscFix',V('fscFlags',W(un,base.concat(m4)),[])[0],false,me(),base.concat(m4)).data),[200,60000,75]);
  ch.fabricin.splice(1,1);eq('a deleted receipt',[fg()[0].gone,V('fscFix',fg()[0],false,me(),bo).data.status],[true,'void']);
  const mv=world();mv.fabricin[1].supplier='Akhlaq';mv.fabricin[1].color='Grey';eq('another supplier and fabric',(d=>[d.vendor,d.fabric])(V('fscFix',V('fscFlags',W(mv,bo),[])[0],false,me(),bo).data),[AK.no,'Jersey 220 gsm Grey']);

  s.section('fabric worth');
  const wo=(b,w1)=>V('fscWorth',W(w1||w0,b)),F=(x,n)=>x.fabrics.find(f=>f.name.startsWith(n));
  let x=wo(base.concat(p2));eq('its own receipt, else the last purchase as an estimate',F(x,'Jersey').rolls.map(r=>[r.code,r.how,r.worth]),[['J1','estimate',20500],['J3','receipt',25625]]);
  const tj=V('fscRate',{key:'jersey__220gsm__black',name:'Jersey',unit:'kg'},{rate:'100'},me(),base).data;x=wo(base.concat(p2,tj));eq('a typed price goes before an estimate, after the receipt',F(x,'Jersey').rolls.map(r=>[r.how,r.worth]),[['typed',4000],['receipt',25625]]);
  eq('a price per kilo never values metres',F(wo(base.concat(Object.assign({},tj,{key:'twill__240gsm__khaki'}))),'Twill').none,2);
  eq('no price: counted apart, kg and metres never added',x.sum.none,{rolls:5,kg:90,m:300});eq('held rolls count, issued and returned do not',[F(x,'Twill').rolls.length,F(x,'Fleece').rolls.length,F(x,'Twill').rolls.find(r=>r.held).held],[2,1,'PO-9']);
  eq('the parts add up',x.sum.worth,x.sum.moving+x.sum.dead+x.sum.unknown);
  const ms=world();ms.fabric_inventory[0].rolls[0].status='missing';eq('a roll that was not found is in no worth',F(wo(base,ms),'Jersey').rolls.map(r=>r.code),['J3']);

  s.section('moving and dead');
  const one=(r,recs)=>V('fscWorth',{book:[],receipts:(recs||[]).map(f=>V('fscReceipt',f)),stocks:[stock('Jersey',220,'Black','kg',r)],today}).fabrics[0],st=(n,f)=>one([roll('A',5,{sourceFabId:'FAB-1',[f||'lastDrawAt']:ts(n)})],[rec('FAB-1','X',n,'Jersey',220,'Black','kg',5,1)]);
  eq('59 days moves, 60 is dead',[st(59),st(60)].map(f=>[f.days,f.state]),[[59,'moving'],[60,'dead']]);
  for(const f of ['issuedAt','lastDrawAt','returnedAt','lastRestoreAt','returnedToSupplierAt'])eq(f+' is a move',one([roll('A',5,{sourceFabId:'FAB-1'}),roll('Z',0,{status:'issued',[f]:ts(3)})],[rec('FAB-1','X',90,'Jersey',220,'Black','kg',5,1)]).days,3);
  for(const f of ['reservedAt','relabeledAt','qcAt'])eq(f+' is not',one([roll('A',5,{sourceFabId:'FAB-1',[f]:ts(3)})],[rec('FAB-1','X',90,'Jersey',220,'Black','kg',5,1)]).state,'dead');
  eq('a count is not',one([roll('A',5,{sourceFabId:'FAB-1',count:{state:'ok',at:ts(1)}})],[rec('FAB-1','X',90,'Jersey',220,'Black','kg',5,1)]).state,'dead');
  eq('a corrected fabric has a new addedAt: the receipt tells',one([roll('A',5,{sourceFabId:'FAB-1',addedAt:ts(1)})],[rec('FAB-1','X',90,'Jersey',220,'Black','kg',5,1)]).days,90);eq('no receipt: addedAt',one([roll('A',5,{sourceFabId:'FAB-9',addedAt:ts(70)})]).state,'dead');
  eq('nothing known',(f=>[f.state,f.days])(one([roll('A',5,{addedAt:0})])),['unknown',null]);
  const mx=one([roll('A',5,{sourceFabId:'FAB-1'}),roll('B',5,{sourceFabId:'FAB-2'})],[rec('FAB-1','X',90,'Jersey',220,'Black','kg',5,1),rec('FAB-2','X',2,'Jersey',220,'Black','kg',5,1)]);eq('the fabric moves; its own old roll is named',[mx.state,mx.still.n],['moving',1]);
  return s;
};
