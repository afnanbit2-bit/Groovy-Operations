/* Project Denim v2 phase 5 (Dec 2026): the payments LEDGER, owed-to-Babar, ROI and the computed RTO rate, js/pdv2-ledger.js, over the Stage 2 harness.
   Held: payment form rules (whole rupees, no future date, method, lengths), the void patch, owed math with voids / overpaid / settled / unknown, earned = the statement's own "Babar receives" per month,
   ROI to date and projected (zero sold, absent or short supply = honest null, never a guess), RTO rate windows (day 0 and day 89 in, day 90 out, in-flight, all-time), units supplied (void rows ignored),
   the Ledger tab (owner sees Add, Mustafa read-only, unreadable ledger = rules banner, a denied write = rules banner and nothing shown as saved, offline refused), the writes (exactly one setDoc / updateDoc on
   project_denim_payments, amounts never updated), the Overview card, and the rules text for project_denim_payments / project_denim_intake.
   NOT proved: the real Firestore or the rules in the emulator (tests/rules-emulator-denim.js does that, by hand), a real screen (Playwright shots). */
'use strict';
const fs=require('fs'),path=require('path');
const harness=require('./harness');
const {suite,ROOT}=harness;
const P=require('./project-denim-parcels.test.js');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const SRC=read('js/pdv2-ledger.js'),RULES=read('firestore.rules');
const J=JSON.stringify;
const AF={u:'afnan',name:'Afnan',role:'owner'},MU={u:'mustafa',name:'Mustafa',role:'manager'};
// a sold parcel by hand: qty units of one article at 4,200 COD on a settled CPR dated `day`
const sold=(n,qty,day,price)=>({orderId:String(n),orderNumber:String(n),cn:'CN'+n,bucket:'delivered',babarQty:qty,total:(price||4200)*qty,codes:[],mixed:false,day,pxDay:day,
  items:[{title:'Classic Straight Leg | Raw Black',size:'30',qty,price:price||4200,sku:'GD017-30',refunded:0}],pay:{cod:(price||4200)*qty,c1:'C'+n,d1:day,settle:true,fee:0,tax:0}});
const par=(n,bucket,qty,day)=>({orderId:String(n),orderNumber:String(n),cn:'CN'+n,bucket,babarQty:qty,day,pxDay:day,items:[],pay:null});
const row=(amount,status,id)=>({_id:id||('r'+amount),amount,status:status||'posted',paidOn:'2026-12-01',at:1});
function rulesBlock(name){const i=RULES.indexOf('match /'+name+'/'),j=RULES.indexOf('// END '+name,i);return RULES.slice(i,j);}
function quiet(f){return f.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/.*$/gm,'');}

async function checks(){
  const s=suite('project-denim-ledger');
  const E=P._mkEnv({view:'ledger'});E.a.ctx.requestAnimationFrame=null;
  const R=c=>E.R(c);
  E.a.ctx.__rows=null;
  const call=(fn,...a)=>{E.a.ctx.__a=a;return JSON.parse(J(R(fn+'(...__a)')===undefined?null:R(fn+'(...__a)')));};

  s.section('payment form');
  const ok=call('pdv2lgBuild',{amount:'25,000',paidOn:'2026-12-10',method:'bank',reference:'TX1',note:' Dec part '},'afnan','Afnan',1000,'2026-12-10');
  s.ok('a good form builds exactly the rules\' nine fields, whole rupees, posted',ok.ok&&J(Object.keys(ok.doc).sort())===J(['amount','paidOn','method','reference','note','by','byName','at','status'].sort())&&ok.doc.amount===25000&&ok.doc.status==='posted'&&ok.doc.note==='Dec part');
  const bad=f=>call('pdv2lgBuild',Object.assign({amount:'100',paidOn:'2026-12-10',method:'bank'},f),'afnan','Afnan',1,'2026-12-10');
  s.ok('amount: zero, decimals, negative, text, empty and above the cap are refused',['0','10.5','-5','abc','','100000001'].every(a=>!bad({amount:a}).ok)&&bad({amount:'100000000'}).ok);
  s.ok('date: future, impossible and missing are refused; today is fine',!bad({paidOn:'2026-12-11'}).ok&&!bad({paidOn:'2026-02-30'}).ok&&!bad({paidOn:''}).ok&&bad({paidOn:'2026-12-10'}).ok);
  s.ok('method must be bank, cash or other; reference <= 60, note <= 200',!bad({method:'crypto'}).ok&&bad({method:'cash'}).ok&&!bad({reference:'x'.repeat(61)}).ok&&!bad({note:'x'.repeat(201)}).ok);
  const v=call('pdv2lgVoidPatch','  double entry ','afnan','Afnan',5);
  s.ok('void patch: exactly the void keys, trimmed reason, status void',v.ok&&J(Object.keys(v.patch))===J(['status','voidedAt','voidedBy','voidedByName','voidReason'])&&v.patch.voidReason==='double entry'&&v.patch.status==='void');
  s.ok('void patch: a reason under 3 characters is refused',!call('pdv2lgVoidPatch','ab','afnan','A',5).ok&&!call('pdv2lgVoidPatch','','afnan','A',5).ok);

  s.section('owed to Babar');
  const o1=call('pdv2lgOwed',10000,[row(3000),row(2000),row(9999,'void')]);
  s.ok('owed = earned - posted payments; a void row is not paid',o1.owed===5000&&o1.paid===5000&&o1.state==='owed'&&o1.posted===2&&o1.voided===1);
  s.ok('equal = settled; more paid than earned = overpaid, negative, not hidden',call('pdv2lgOwed',5000,[row(5000)]).state==='settled'&&call('pdv2lgOwed',5000,[row(6000)]).owed===-1000&&call('pdv2lgOwed',5000,[row(6000)]).state==='overpaid');
  s.ok('earned unknown (parcels not loaded) = owed null, not 0',call('pdv2lgOwed',null,[row(1)]).owed===null&&call('pdv2lgOwed',null,[row(1)]).state==='unknown');
  s.ok('bad rows are never summed (fraction, negative, string, missing)',call('pdv2lgPaid',[row(100),{amount:1.5,status:'posted'},{amount:-5,status:'posted'},{amount:'9',status:'posted'},null,{status:'posted'}])===100);
  const cl=call('pdv2lgClean',[row(1),{amount:2,status:'weird'},{amount:0,status:'posted'},null]);
  s.ok('clean: malformed rows are left out and counted',cl.rows.length===1&&cl.bad===3);

  s.section('earned = the statement');
  E.a.ctx.__p=[sold(1,2,'2026-11-20'),sold(2,1,'2026-12-03'),par(3,'returned',1,'2026-12-01'),par(4,'dispatched',1,'2026-12-02')];
  const e=JSON.parse(J(R('pdv2lgEarned(__p,null)')));
  // one unit at 4,200 COD: receives 2,346 (recovery 1,500 + share 846) with the default settings; the order's 22 polybag is split over the order's units
  const one=JSON.parse(J(R('pdStmtBuild({parcels:[__p[1]],month:"2026-12",raw:null}).totals')));
  s.ok('a unit at 4,200 COD earns 2,346 (term sheet p5 rows, polybag deducted)',one.receives===2346&&one.recovery===1500&&one.babar===846);
  const nov=JSON.parse(J(R('pdStmtBuild({parcels:[__p[0]],month:"2026-11",raw:null}).totals')));
  s.ok('earned = the months added up; units and share too; returned and in-flight units earn nothing',e.units===3&&e.months===2&&e.earned===one.receives+nov.receives&&e.share===one.babar+nov.babar&&e.recovery===4500);
  s.ok('no sold parcel: earned 0 over 0 months (not null)',JSON.parse(J(R('pdv2lgEarned([],null)'))).earned===0);

  s.section('ROI');
  const roi=x=>call('pdv2lgRoi',x);
  const r1=roi({share:150000,unitsSold:100,unitsSupplied:500});
  s.ok('to date = share / (1,500 x sold) = 1.0 for 150,000 / 150,000',Math.abs(r1.toDate-1)<1e-9);
  s.ok('projected = (share + avg x unsold supplied) / (1,500 x supplied): 150,000 + 1,500 x 400 over 750,000 = 1.0',Math.abs(r1.projected-1)<1e-9&&r1.capitalSupplied===750000);
  const r2=roi({share:60000,unitsSold:100,unitsSupplied:400});
  s.ok('a lower margin: to date 0.4, projected (60,000 + 600 x 300) / 600,000 = 0.4',Math.abs(r2.toDate-0.4)<1e-9&&Math.abs(r2.projected-0.4)<1e-9);
  const r3=roi({share:60000,unitsSold:100,unitsSupplied:null});
  s.ok('supply absent: to date works, projected is null and says "Awaiting units supplied" (never invented)',r3.toDate!==null&&r3.projected===null&&/Awaiting units supplied/.test(r3.why.projected));
  s.ok('supply 0 is the same as absent',roi({share:1,unitsSold:1,unitsSupplied:0}).projected===null);
  s.ok('nothing sold: both null with a reason, no division by zero',roi({share:0,unitsSold:0,unitsSupplied:10}).toDate===null&&roi({share:0,unitsSold:0,unitsSupplied:10}).projected===null&&/No unit is sold/.test(roi({share:0,unitsSold:0}).why.toDate));
  s.ok('supplied below sold is flagged, projected null',roi({share:100,unitsSold:10,unitsSupplied:5}).projected===null&&/below units sold/.test(roi({share:100,unitsSold:10,unitsSupplied:5}).why.projected));
  s.ok('a negative share is a negative ROI, not clamped',roi({share:-300,unitsSold:1,unitsSupplied:1}).toDate===-0.2);
  s.ok('supplied: void rows and bad quantities are ignored; none usable = null',call('pdv2lgSupplied',[{qty:10},{qty:5,status:'void'},{qty:1.5},{qty:-2},null])===10&&call('pdv2lgSupplied',[])===null&&call('pdv2lgSupplied',[{qty:0}])===null);

  s.section('RTO rate');
  const T='2026-12-31';
  const day=n=>{const d=new Date(Date.parse(T+'T00:00:00Z')-n*86400000);return d.toISOString().slice(0,10);};
  E.a.ctx.__r=[par(1,'delivered',8,day(0)),par(2,'returned',2,day(89)),par(3,'returned',5,day(90)),par(4,'delivered',5,day(91)),par(5,'dispatched',3,day(5)),par(6,'other',9,day(1)),par(7,'norecord',9,day(1)),par(8,'returned',0,day(1))];
  const rt=JSON.parse(J(R('pdv2lgRto(__r,"'+T+'")')));
  s.ok('90 days: day 0 and day 89 are in, day 90 and 91 are out',rt.d90.dispatched===8+2+3&&rt.d90.returned===2);
  s.ok('rate = returned / dispatched (2 / 13), in-flight share 3 / 13',Math.abs(rt.d90.rate-2/13)<1e-9&&Math.abs(rt.d90.inflightShare-3/13)<1e-9);
  s.ok('all time counts every dispatched parcel (8+2+5+5+3 = 23), returned 7',rt.all.dispatched===23&&rt.all.returned===7&&Math.abs(rt.all.rate-7/23)<1e-9);
  s.ok('not dispatched (other, no courier record) and zero-unit parcels are not counted',rt.all.dispatched===23);
  s.ok('no dispatched unit = rate null (not 0%)',JSON.parse(J(R('pdv2lgRto([],"'+T+'")'))).d90.rate===null);
  E.a.ctx.__r2=[{bucket:'returned',babarQty:2,day:'2026-12-30',pxDay:''},{bucket:'delivered',babarQty:2,day:'',pxDay:''}];
  const rt2=JSON.parse(J(R('pdv2lgRto(__r2,"'+T+'")')));
  s.ok('window date = booking day, else order day; no date at all counts all-time only',rt2.d90.dispatched===2&&rt2.all.dispatched===4);

  s.section('unusual payments are asked about, never refused');
  s.ok('more than owed is asked; owed or less, and owed unknown, are not',/Owed now is Rs 5,248/.test(call('pdv2lgAsk',9000000,'',5248,[]))&&call('pdv2lgAsk',5248,'',5248,[])===''&&call('pdv2lgAsk',9000000,'',null,[])==='');
  s.ok('a reference already on a posted payment is asked, whatever its capitals; a void one is free again',/"TX1" is already on a payment of Rs 700/.test(call('pdv2lgAsk',10,' tx1 ',5000,[Object.assign(row(700),{reference:'TX1'})]))&&call('pdv2lgAsk',10,'TX1',5000,[Object.assign(row(700,'void'),{reference:'TX1'})])===''&&call('pdv2lgAsk',10,'',5000,[row(700)])==='');
  {const sets=[];const E7=P._mkEnv({view:'ledger',globals:{setDoc:async(r,d)=>{sets.push(d);}}});E7.a.ctx.requestAnimationFrame=null;await E7.page();await E7.wait();
    E7.R('pdv2lgAddSheet()');const form=E7.dom.byClass(E7.dom.body,'pdv2-form')[0];
    const find=(n,name)=>{if(n.getAttribute&&n.getAttribute('name')===name)return n;for(const c of n.children||[]){const x=find(c,name);if(x)return x;}return null;};
    const press=async()=>{await Promise.all(form._ls.submit.map(h=>h({preventDefault(){}})));await E7.wait();};
    find(form,'amount').value='9000000';await press();
    s.ok('the form asks in place and writes nothing yet',sets.length===0&&/Owed now is/.test(form.textContent)&&/Add anyway/.test(form.textContent),form.textContent);
    find(form,'amount').value='8000000';await press();
    s.ok('a changed amount asks again',sets.length===0&&/8,000,000/.test(form.textContent));
    await press();s.ok('"Add anyway" writes it, once',sets.length===1&&sets[0].amount===8000000);}

  s.section('the Ledger tab');
  {const E1=P._mkEnv({view:'ledger',store:Object.assign(P._fixture(),{'project_denim_payments/1000000000001-aaaa':{amount:3000,paidOn:'2026-12-01',method:'bank',reference:'',note:'First',by:'afnan',byName:'Afnan',at:1,status:'posted'},
      'project_denim_payments/1000000000002-bbbb':{amount:700,paidOn:'2026-12-02',method:'cash',reference:'',note:'Wrong',by:'afnan',byName:'Afnan',at:2,status:'void',voidedAt:3,voidedBy:'afnan',voidedByName:'Afnan',voidReason:'typo'}})});
    E1.a.ctx.requestAnimationFrame=null;await E1.page();await E1.wait();
    const t=E1.text();
    s.ok('hero (nothing earned yet, so Overpaid to Babar) shows paid 3,000 in 1 payment (the void is listed, not counted)',/Overpaid to Babar/.test(t)&&/paid Rs 3,000 in 1 payment \(1 voided, not counted\)/.test(t));
    s.ok('rows: the posted one, and the void one with its reason',/First/.test(t)&&/Void: typo/.test(t));
    s.ok('the owner gets Add payment and a Void button on the posted row only',!!E1.btn('Add payment')&&E1.dom.byClass(E1.dom.main,'pdv2-lg-void').length===1);
    s.ok('the ledger and intake were each read once',E1.log.reads.project_denim_payments===1&&E1.log.reads.project_denim_intake===1);
    s.ok('opening the tab wrote nothing',E1.log.writes===0);
    s.ok('the Overview card shows owed, ROI awaiting units supplied and both RTO rates',(()=>{E1.a.ctx.pdSetView('overview');const x=E1.text();return/Money, return and RTO/.test(x)&&/Awaiting units supplied/.test(x)&&/RTO rate, last 90 days/.test(x)&&/RTO rate, all time/.test(x);})());}
  {const E2=P._mkEnv({view:'ledger',session:MU});E2.a.ctx.requestAnimationFrame=null;await E2.page();await E2.wait();
    s.ok('Mustafa reads the ledger but has no Add and no Void',!E2.btn('Add payment')&&/Read-only for you/.test(E2.text()));}
  {const E3=P._mkEnv({view:'ledger',fail:{project_denim_payments:true}});E3.a.ctx.requestAnimationFrame=null;await E3.page();await E3.wait();
    s.ok('an unreadable ledger (rules not published) is a calm banner, and the owed figure is "unavailable", never 0',/This needs the Firestore rules update \(owner publishes from the Console\)/.test(E3.text())&&/unavailable/.test(E3.text())&&!/Owed to Babar now\s*Rs 0/.test(E3.text()));}

  s.section('writes');
  const mkW=(extra)=>{const w={sets:[],updates:[]};const g=Object.assign({setDoc:async(r,d)=>{w.sets.push([r.path,d]);},updateDoc:async(r,d)=>{w.updates.push([r.path,d]);}},extra||{});return{w,g};};
  {const {w,g}=mkW();const E4=P._mkEnv({view:'ledger',globals:g});E4.a.ctx.requestAnimationFrame=null;await E4.page();await E4.wait();
    E4.a.ctx.__f={amount:'12000',paidOn:'2026-01-05',method:'bank',reference:'R1',note:'Part'};
    const r=await E4.R('pdv2lgAdd(__f)');
    s.ok('add: one setDoc on project_denim_payments/<ts-rand>, posted, by afnan',r.ok&&w.sets.length===1&&/^project_denim_payments\/\d{13}-[a-z0-9]{4}$/.test(w.sets[0][0])&&w.sets[0][1].status==='posted'&&w.sets[0][1].by==='afnan'&&w.updates.length===0);
    s.ok('add: the row is in the ledger now and counts as paid',E4.R('pdv2lgPaid(_pdv2lg.pay.rows)')===12000);
    const id=E4.R('_pdv2lg.pay.rows[0]._id');
    const bad=await E4.R('pdv2lgVoid('+J(id)+',"x")');
    s.ok('void without a reason: refused, nothing written',!bad.ok&&w.updates.length===0);
    const vr=await E4.R('pdv2lgVoid('+J(id)+',"entered twice")');
    s.ok('void: ONE updateDoc touching exactly the void keys; the amount is never in the patch',vr.ok&&w.updates.length===1&&J(Object.keys(w.updates[0][1]))===J(['status','voidedAt','voidedBy','voidedByName','voidReason'])&&w.updates[0][0]===w.sets[0][0]);
    s.ok('void: paid is 0 again, the row stays listed as void',E4.R('pdv2lgPaid(_pdv2lg.pay.rows)')===0&&E4.R('_pdv2lg.pay.rows.length')===1&&E4.R('_pdv2lg.pay.rows[0].status')==='void');
    const again=await E4.R('pdv2lgVoid('+J(id)+',"again")');
    s.ok('a void row cannot be voided again',!again.ok&&w.updates.length===1);
    s.ok('an invalid form writes nothing',!(await E4.R('pdv2lgAdd({amount:"0",paidOn:"2026-01-05",method:"bank"})')).ok&&w.sets.length===1);}
  {const {w,g}=mkW({setDoc:async()=>{const e=new Error('denied');e.code='permission-denied';throw e;}});const E5=P._mkEnv({view:'ledger',globals:g});E5.a.ctx.requestAnimationFrame=null;await E5.page();await E5.wait();
    const r=await E5.R('pdv2lgAdd({amount:"500",paidOn:"2026-01-05",method:"cash"})');
    s.ok('a denied write: not ok, the rules message, and no row appears as saved',!r.ok&&r.code==='denied'&&/This needs the Firestore rules update/.test(r.problems[0])&&E5.R('_pdv2lg.pay.rows.length')===0&&E5.R('_pdv2lg.busy')===false);}
  {const {w,g}=mkW();const E6=P._mkEnv({view:'ledger',session:MU,globals:g});await E6.page();await E6.wait();
    const r=await E6.R('pdv2lgAdd({amount:"500",paidOn:"2026-01-05",method:"cash"})');
    s.ok('Mustafa cannot add: forbidden, nothing written',!r.ok&&r.code==='forbidden'&&w.sets.length===0);}
  {const {w,g}=mkW();const E7=P._mkEnv({view:'ledger',globals:Object.assign(g,{navigator:{onLine:false}})});await E7.page();await E7.wait();
    const r=await E7.R('pdv2lgAdd({amount:"500",paidOn:"2026-01-05",method:"cash"})');
    s.ok('offline: refused out loud, nothing written',!r.ok&&r.code==='offline'&&w.sets.length===0);}

  s.section('rules text (project_denim_payments, project_denim_intake)');
  const pb=rulesBlock('project_denim_payments'),F=J(['amount','paidOn','method','reference','note','by','byName','at','status']);
  const listIn=(blk,key)=>{const m=new RegExp(key+'\\.hasOnly\\((\\[[^\\]]*\\])\\)').exec(blk);return m?m[1].replace(/'/g,'"'):'';};
  s.ok('create keys == PDV2LG_FIELDS',listIn(pb,'keys\\(\\)')===F&&E.R('PDV2LG_FIELDS.join()')===JSON.parse(F).join());
  s.ok('no delete, and update only moves the void keys from posted',/allow delete: if false/.test(pb)&&/resource\.data\.status == 'posted'/.test(pb)&&listIn(pb,'affectedKeys\\(\\)')===J(E.R('PDV2LG_VOID_KEYS')).replace(/"/g,'"'));
  s.ok('create is owners (afnan, ammar) or the accounts login, amount an int >= 1, posted only, by bound to the caller',/allow create: if \(isDenimOwner\(\) \|\| isDenimAccounts\(\)\)/.test(pb)&&/amount is int/.test(pb)&&/status == 'posted'/.test(pb)&&/denimBy\(request\.resource\.data\.by\)/.test(pb)&&/function isDenimOwner\(\)[^}]*'afnan@groovy\.op','ammar@groovy\.op'/.test(RULES));
  s.ok('the amount is never an updatable key',!/affectedKeys\(\)\.hasOnly\([^)]*amount/.test(pb));
  s.ok('the intake collection still has no delete (Phase 10 holds its own create/void rules in tests/project-denim-intake.test.js)',/match \/project_denim_intake\/\{iid\}[\s\S]*?allow delete: if false/.test(RULES));

  s.section('source rules (js/pdv2-ledger.js)');
  const q=quiet(SRC);
  s.ok('no innerHTML / dialogs / document.write',!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\b(alert|confirm|prompt)\(/.test(q));
  s.ok('every top-level name is prefixed pdv2lg / _pdv2lg / PDV2LG',(SRC.match(/^(?:function|const|let|var)\s+([A-Za-z_$][\w$]*)/gm)||[]).every(l=>/\s(pdv2lg|_pdv2lg|PDV2LG)/.test(l)));
  s.ok('only project_denim_payments is written; project_denim_intake only read; no deleteDoc, no write to the settings or returns',/setDoc\(doc\(db,PDV2LG_COLLECTION/.test(q)&&/updateDoc\(doc\(db,PDV2LG_COLLECTION/.test(q)&&!/deleteDoc|runTransaction|writeBatch/.test(q)&&(q.match(/\b(setDoc|updateDoc|addDoc)\(/g)||[]).length===2);
  s.ok('amount and voidedAt are never patched on an existing row (no spread of the form into updateDoc)',/updateDoc\(doc\(db,PDV2LG_COLLECTION,id\),v\.patch\)/.test(q));
  s.ok('script tag after pdv2-parcels.js, before project-denim.js, precached',/pdv2-parcels\.js[^>]*><\/script>(?:\s*<script src="\/js\/pdv2-[a-z]+\.js[^>]*><\/script>)*\s*<script src="\/js\/pdv2-ledger\.js[^>]*><\/script>/.test(read('index.html'))&&/'\/js\/pdv2-ledger\.js'/.test(read('sw.js')));
  s.ok('the Babar login is the only partner (costDecide), only owners void, owners and accounts add: js/pdv2-roles.js, not a stub',E.R('pdv2rlCan("costDecide","babar")')===true&&E.R('pdv2rlCan("costDecide","afnan")')===false&&E.R('pdv2rlCan("paymentVoid","denim_accounts")')===false&&E.R('pdv2rlCan("paymentAdd","denim_accounts")')===true&&/function isDenimPartner\(\) \{ return isDenimExternal\(\) && userEmail\(\) in \['baberb26@gmail\.com','takhlique@baberenterprises\.biz'\]; \}/.test(RULES));
  return s;
}
module.exports=async function(){return checks();};
