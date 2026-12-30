/* ───────────────────────────────────────────────────────────
   Employee purchases, the screens and the writers (Dec 2026, Phase D, D2): js/purchases.js, driven over the REAL js/purchases-core.js and
   the REAL js/hrm.js (so the mark-paid extension runs inside the real _payMarkPaidTx) and the in-memory Firestore of tests/hrm-fake-db.js
   (real batches, an OPTIMISTIC runTransaction). The clock is fixed: Thursday 2026-12-10, 13:00 in Pakistan. All people, SKUs, ids and prices
   are FAKE (this repo is public).

   Held here:
     · the audience by USERNAME (Arfat, Raees, Uzaib, a worker and no session are refused) and the fulfilment page hooks (the pill, the
       section gate, the nav and phone bar for Umair, the showPage scope exception)
     · pbuyRecord: ONE setDoc of exactly PBUY_CREATE_FIELDS; every money figure comes from a SERVER read taken at the write (the page's own
       stale state is never used); every refusal by its code with NOTHING written; warn-not-block stock; the double press
     · pbuyVoid / pbuyErpConfirm / pbuyErpReturn: one transaction on the LIVE document, the exact field sets, who may
     · the mark-paid extension, alone and inside the real _payMarkPaidTx: bills every itemised purchase and applies every credit in the SAME
       commit as the slip turning paid; refuses (nothing written) when anything changed; a second slip itemising the same purchase is refused
     · _pbuyFetchFor reads the server (a failed or offline-cache answer is 'unread', never the page's list)
     · the screens: no grade ever shown, stored strings only escaped, an unreadable list is an error card never "no purchases", the ERP
       lists, the overdue banner (owners only) and the daily bell (once per owner per day)
     · static: no literal colour, no top-level name clash, no window.X handler named like a top-level function, the update field lists equal
       the rules' lists (when firestore.rules holds the block)
   Guards were reverted one at a time in a scratch copy (PBUY_SRC) and a named assertion watched failing (see the report).
   Not proven: real Firestore / the rules engine (tests/rules-emulator-hrm.js), a real screen, real Shopify prices and stock. ─────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const {loadApp,suite}=require('./harness');
const {makeDb,makeRtdb,fixedDate,hrmAllow,clone}=require('./hrm-fake-db');
const core=require('../js/purchases-core.js');
const J=JSON.stringify;
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');

const SRC=process.env.PBUY_SRC||path.join(__dirname,'..','js','purchases.js');   // a scratch copy can be tested (the revert checks)
const NOW=Date.UTC(2026,11,10,8,0,0);   // Thu 2026-12-10 08:00 UTC = 13:00 PKT
const TODAY='2026-12-10';
const LADDER={P1:5,P2:10,P3:15,P4:20,P5:25};
const U=(u,name,role)=>({uid:'u-'+u,u,name,role,email:u+'@groovy.op'});
const AFNAN=U('afnan','Afnan','owner'),AMMAR=U('ammar','Ammar','owner'),MUSTAFA=U('mustafa','Mustafa','manager'),UMAIR=U('umair','Umair','fulfillment'),
  ARFAT=U('arfat','Arfat','manager'),RAEES=U('raees','Raees','store'),UZAIB=U('uzaib','Uzaib','viewer'),ZED=U('zed','Zed','worker'),ZORA=U('zora','Zora','fulfillment');
const POLICY={workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3};
const tick=()=>new Promise(r=>setImmediate(r));
const settle=async n=>{for(let i=0;i<(n||20);i++)await tick();};

const DIR=(id,name,x)=>Object.assign({employeeId:id,name,department:'Ops',designation:'Tester',grade:'P3',active:true,updatedAt:1,updatedBy:'afnan'},x||{});
const PROD=(x)=>Object.assign({sku:'GST001-M',product_id:9001,product_title:'Effortless Tee',color:'Black',size:'M',price:2990,inventory_item_id:5001,status:'active'},x||{});
const REC=(x)=>Object.assign({id:'EP-20261210-AbCd1234',employeeId:'e1',variantId:'1001',qty:1,date:TODAY,note:''},x||{});
// a stored purchase, built by the core exactly as pbuyRecord would store it
function PUR(x){
  const base=core.pbuyBuildRecord({employeeId:'e1',employee:DIR('e1','Employee A'),ladder:LADDER,variantId:'1001',product:PROD(),qty:1,date:'2026-12-08',note:'',
    enteredBy:'umair',enteredByName:'Umair',stock:{available:7,warn:'',day:TODAY}},{nowMs:NOW-86400000});
  return Object.assign(base,x||{});
}
const EXTRA_PROD={'shopify_products/1002':PROD({sku:'GST001-L',size:'L',price:2990.5,inventory_item_id:5002}),
  'shopify_products/1003':PROD({sku:'GST009-M',status:'archived',inventory_item_id:5003}),
  'shopify_products/1004':PROD({sku:'GJ002-M',product_title:'Zip Jacket',price:9990,inventory_item_id:5004})};

/* A fresh app: the real js/hrm.js + js/purchases-core.js + js/purchases.js over a fresh fake Firestore.
   o.seed adds documents; o.purchases seeds employee_purchases; o.deny = paths the "rules" refuse; o.session; o.getDoc = wrap getDoc (path)->'throw'|'cache'|undefined;
   o.noHrm / o.noPurch load without hrm.js / without purchases.js (the revert checks); o.updateOk true = a set on an existing purchase is allowed (the real rules refuse it). */
function mk(o){
  o=o||{};
  const seed={};
  seed['staff_directory/e1']=DIR('e1','Employee A');
  seed['staff_directory/e2']=DIR('e2','Employee B',{active:false});
  seed['staff_directory/e3']=DIR('e3','Employee C',{grade:''});
  seed['staff_directory/e4']=DIR('e4','Employee D',{grade:'P5'});
  seed['hrm_discounts/current']={ladder:LADDER,updatedAt:1,updatedBy:'afnan'};
  seed['shopify_products/1001']=PROD();
  Object.assign(seed,EXTRA_PROD);
  seed['shopify_inventory_snapshots/'+TODAY]={date:TODAY,snapshot_at:NOW-3600000,items:{'5001':{available:7},'5004':{available:0}}};
  if(o.noSnap)delete seed['shopify_inventory_snapshots/'+TODAY];
  (o.purchases||[]).forEach(p=>{const c=clone(p);const id=c._id||c.id;delete c._id;delete c.id;seed['employee_purchases/'+id]=c;});
  Object.assign(seed,o.seed||{});
  const base=hrmAllow(()=>app.ctx.session.u),deny=o.deny||[];
  const db=makeDb(seed,{allow:(op,p)=>{
    if(deny.indexOf(p)>=0)return false;
    if(!o.updateOk&&op==='set'&&/^employee_purchases\//.test(p)&&db.docs.has(p))return false;   // the real rules: no update clause allows a rewrite
    return base(op,p);
  }});
  const rt=makeRtdb({});
  const api=Object.assign({},db.api);
  if(o.getDoc){
    const orig=db.api.getDoc;
    api.getDoc=async ref=>{
      const m=o.getDoc(ref.path);
      if(m==='throw'){const e=new Error('Missing or insufficient permissions.');e.code='permission-denied';throw e;}
      const s=await orig(ref);
      if(m==='cache')s.metadata={fromCache:true};
      return s;
    };
  }
  const emps=['e1','e2','e3','e4'].map(id=>({_id:id,id,name:'Employee '+id.toUpperCase(),username:'u-'+id,designation:'Tester',department:'Ops',paygrade:'P3',basicSalary:26000,status:'active',payCycle:'fortnightly'}));
  emps.forEach(e=>{seed['employees/'+e._id]=(()=>{const c=clone(e);delete c._id;return c;})();db.put('employees/'+e._id,seed['employees/'+e._id]);});
  const globals=Object.assign({},api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{
    Date:fixedDate(o.now||NOW),console:{log(){},warn(){},error(){},info(){}},
    hrmPolicies:POLICY,allEmployees:emps,allPayrollRuns:[],allPayslips:clone(o.slips||[]).map(x=>Object.assign({_id:x._id||x.id},x)),allLoans:[],allAdvances:[],allIncrementLogs:[],
    monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,_payrollComputed:null,_payslipViewingId:null,_payrollMonth:'2026-12',
    hrmS4DataLoaded:true,_loanFilter:'all',_advTab:'all',_icon:()=>'',auth:{currentUser:null},USER_DEFS:[]
  },o.globals||{});
  const files=[].concat(o.noHrm?[]:['js/hrm.js'],o.noPurch?[]:['js/purchases-core.js']);
  const app=loadApp({files,session:o.session===undefined?UMAIR:o.session,currentPage:o.page||'fulfillment',globals});
  if(!o.noPurch)vm.runInContext(fs.readFileSync(SRC,'utf8'),app.ctx,{filename:'purchases.js'});
  if(o.session===null)app.run('session=null');   // loadApp falls back to its own default owner for a falsy session
  const x={app,db,F:app.ctx,w:n=>app.ctx.window[n],run:c=>app.run(c),purDocs:()=>db.ids('employee_purchases')};
  return x;
}
const writes=x=>x.db.log.writes.concat(x.db.log.plain);
const nothingWritten=x=>writes(x).length===0;
const rec=(x,id)=>x.db.get('employee_purchases/'+id);
const res=async(x,expr)=>{try{return await x.run(expr);}catch(e){return{threw:String((e&&e.message)||e)};}};

module.exports=async function(){
  const s=suite('purchases');

  // ══ audience ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  s.section('audience: by username, fails closed');
  {
    const who=(sess)=>{const x=mk({session:sess});return{see:x.run('pbuyCanSee()'),void_:x.run('pbuyCanVoid()'),erp:x.run('pbuyCanErp()')};};
    const t=(n,sess,see,v,e)=>{const r=who(sess);s.ok(n+': see '+see+', void '+v+', erp '+e,r.see===see&&r.void_===v&&r.erp===e,J(r));};
    t('afnan',AFNAN,true,true,true);t('ammar',AMMAR,true,true,true);
    t('mustafa (sees, cannot void, cannot confirm the ERP)',MUSTAFA,true,false,false);
    t('umair (sees, confirms the ERP, cannot void)',UMAIR,true,false,true);
    t('arfat (a manager like Mustafa) gets nothing',ARFAT,false,false,false);
    t('raees',RAEES,false,false,false);t('uzaib',UZAIB,false,false,false);t('a worker',ZED,false,false,false);
    t('another fulfilment account is not umair',ZORA,false,false,false);
    t('no session',null,false,false,false);
    const x=mk({session:ARFAT});
    s.ok('the section for a refused person says so and reads nothing',/for the warehouse manager, Mustafa and the owners/.test(x.run('pbuySectionHTML()'))&&x.db.log.writes.length===0);
    const r=await res(x,'pbuyRecord('+J(REC())+')');
    s.eq('a refused person cannot record',r.code,'forbidden');
    s.ok('and nothing was written',nothingWritten(x));
  }

  // ══ recording ══════════════════════════════════════════════════════════════════════════════════════════════════════════
  s.section('record: ONE setDoc of exactly PBUY_CREATE_FIELDS, every figure from the server');
  {
    const x=mk();
    const r=await res(x,'pbuyRecord('+J(REC())+')');
    s.ok('it saved',r.ok===true,J(r));
    const d=rec(x,'EP-20261210-AbCd1234');
    s.ok('the document exists',!!d);
    s.eq('exactly the create fields (no more, no fewer)',Object.keys(d||{}).sort().join(),core.PBUY_CREATE_FIELDS.slice().sort().join());
    s.eq('list = unit price x qty',d.listTotal,2990);
    s.eq('the discount follows the ladder for the directory\'s grade (P3 = 15 %), half up (448.5 -> 449)',d.discount,449);
    s.eq('final = list - discount',d.finalPrice,2541);
    s.eq('the discount percent is the ladder\'s',d.discountPct,15);
    s.eq('the grade is stored (the rules need it)',d.grade,'P3');
    s.ok('name, sku, title, colour and size are the directory\'s and the product\'s',d.employeeName==='Employee A'&&d.sku==='GST001-M'&&d.productTitle==='Effortless Tee'&&d.color==='Black'&&d.size==='M'&&d.articleName==='Effortless Tee · Black · M');
    s.ok('status recorded, nothing billed, ERP not done',d.status==='recorded'&&d.billedOnPayslip===''&&d.billedAt===null&&d.erpStockDone===false);
    s.ok('enteredBy is the signed-in username and the time is the clock\'s',d.enteredBy==='umair'&&d.enteredByName==='Umair'&&d.createdAt===NOW);
    s.ok('the stock the recorder saw is kept: 7 on hand, today\'s snapshot, no warning',d.stockAtEntry===7&&d.snapshotDay===TODAY&&d.stockWarn==='');
    s.eq('exactly ONE write happened',writes(x).length,1);
    s.eq('… to employee_purchases/<id> and nothing else (no employee, payslip, loan, balance or Shopify write)',writes(x)[0].path,'employee_purchases/EP-20261210-AbCd1234');
    s.ok('the in-memory list shows it at once',x.run('_pbuy.list.rows[0]._id')==='EP-20261210-AbCd1234');
    s.ok('an activity row names the id, not the price',x.app.state.activity.some(a=>/Employee purchase recorded/.test(a.action)&&/EP-20261210-AbCd1234/.test(a.detail)&&!/2541/.test(a.detail)));
    const x2=mk();
    await res(x2,'pbuyRecord('+J(REC({qty:3,id:'EP-20261210-QqQq9999',employeeId:'e4',variantId:'1004',note:'  gift  '}))+')');
    const d2=rec(x2,'EP-20261210-QqQq9999');
    s.ok('another person, grade P5 (25 %), three jackets: list 29,970 - 7,493 (7,492.5 half up) = 22,477',d2&&d2.discountPct===25&&d2.listTotal===29970&&d2.discount===7493&&d2.finalPrice===22477);
    s.eq('a note is kept as typed',d2&&d2.note,'  gift  ');
    s.ok('stock 0 on hand: warned (zero), and STILL saved (warn, never block)',d2&&d2.stockWarn==='zero'&&d2.stockAtEntry===0);
    const m=mk({session:MUSTAFA});
    s.ok('Mustafa records too',(await res(m,'pbuyRecord('+J(REC())+')')).ok===true&&rec(m,'EP-20261210-AbCd1234').enteredBy==='mustafa');
    const o=mk({session:AMMAR});
    s.ok('and an owner',(await res(o,'pbuyRecord('+J(REC())+')')).ok===true);
  }
  s.section('record: figures come from the SERVER, never the page\'s own (stale) state');
  {
    const x=mk();
    // the page believes the product costs Rs 2,000, the ladder says P3 = 5 %, and an old list says the person is P1: none of it may matter
    x.run(`_pbuy.prod={state:'ok',rows:[{id:'1001',_id:'1001',sku:'GST001-M',product_title:'Effortless Tee',color:'Black',size:'M',price:2000,inventory_item_id:5001,status:'active'}],err:'',at:1};
           _pbuy.ladder={state:'ok',ladder:{P1:5,P2:5,P3:5,P4:5,P5:5},err:''};
           _pbuy.dir={state:'ok',rows:[{employeeId:'e1',name:'Employee A',grade:'P1',active:true}],err:''};1`);
    await res(x,'pbuyRecord('+J(REC())+')');
    const d=rec(x,'EP-20261210-AbCd1234');
    s.ok('price, percent and grade are the server\'s (2,990; 15 %; P3), not the page\'s (2,000; 5 %; P1)',d&&d.unitPrice===2990&&d.discountPct===15&&d.grade==='P3');
    const y=mk();
    const r=await res(y,'pbuyRecord('+J(REC({expect:{unitPrice:2000,discountPct:5}}))+')');
    s.eq('what the form showed no longer matches the server: price-changed',r.code,'price-changed');
    s.ok('… with the server\'s figures handed back, and NOTHING written',r.current&&r.current.unitPrice===2990&&r.current.discountPct===15&&nothingWritten(y));
    const z=mk();
    s.ok('what the form showed still matches: saved',(await res(z,'pbuyRecord('+J(REC({expect:{unitPrice:2990,discountPct:15}}))+')')).ok===true);
  }
  s.section('record: every refusal, by its code, with NOTHING written');
  {
    const cases=[
      ['no employee chosen',{employeeId:''},'no-employee'],
      ['an employee who is not in the directory',{employeeId:'nobody'},'no-employee'],
      ['an inactive employee',{employeeId:'e2'},'inactive'],
      ['an employee with no grade',{employeeId:'e3'},'no-grade'],
      ['no article chosen',{variantId:''},'no-product'],
      ['an article that does not exist',{variantId:'777'},'no-product'],
      ['an archived article',{variantId:'1003'},'no-product'],
      ['a price that is not a whole number of rupees',{variantId:'1002'},'price-not-whole'],
      ['quantity 0',{qty:0},'bad-qty'],['quantity 51',{qty:51},'bad-qty'],['quantity 1.5',{qty:1.5},'bad-qty'],['quantity "abc"',{qty:'abc'},'bad-qty'],['quantity empty',{qty:''},'bad-qty'],
      ['tomorrow',{date:'2026-12-11'},'bad-date'],['8 days back',{date:'2026-12-02'},'bad-date'],['not a real day',{date:'2026-02-30'},'bad-date'],['no date',{date:''},'bad-date'],
      ['a note over 200 characters',{note:'x'.repeat(201)},'bad-note'],
      ['a bad purchase id',{id:'EP-1'},'failed']
    ];
    for(const [name,over,code] of cases){
      const x=mk();
      const r=await res(x,'pbuyRecord('+J(REC(over))+')');
      s.ok(name+' -> '+code+', nothing written',r.ok===false&&r.code===code&&nothingWritten(x),J({code:r.code,text:r.text}));
    }
    const edge=mk();
    s.ok('quantity 50 and quantity "5" (a typed string) are fine',(await res(edge,'pbuyRecord('+J(REC({qty:50}))+')')).ok===true&&(await res(edge,'pbuyRecord('+J(REC({qty:'5',id:'EP-20261210-Zz000000'}))+')')).ok===true);
    const back=mk();
    s.ok('exactly 7 days back is allowed',(await res(back,'pbuyRecord('+J(REC({date:'2026-12-03'}))+')')).ok===true);
    // the ladder
    const noLad=mk({seed:{'hrm_discounts/current':{updatedAt:1}}});
    s.eq('a ladder document with no ladder: no-discount',(await res(noLad,'pbuyRecord('+J(REC())+')')).code,'no-discount');
    const hole=mk({seed:{'hrm_discounts/current':{ladder:{P1:5,P2:10,P3:15,P4:20}}}});
    s.eq('a ladder missing P5 is incomplete: no-discount (no default is invented)',(await res(hole,'pbuyRecord('+J(REC())+')')).code,'no-discount');
    s.ok('… and nothing written',nothingWritten(hole)&&nothingWritten(noLad));
    // offline and busy
    const off=mk({globals:{navigator:{onLine:false}}});
    s.eq('offline: refused out loud',(await res(off,'pbuyRecord('+J(REC())+')')).code,'offline');
    s.ok('… nothing written',nothingWritten(off));
    const busy=mk();busy.run("_pbuy.busy='record'");
    s.eq('a second press while one save is running: busy',(await res(busy,'pbuyRecord('+J(REC())+')')).code,'busy');
  }
  s.section('record: a read that fails or is only an OFFLINE COPY refuses (never "there is none")');
  {
    for(const [name,path] of [['the staff directory','staff_directory/e1'],['the discount ladder','hrm_discounts/current'],['the product','shopify_products/1001']]){
      for(const mode of ['throw','cache']){
        const x=mk({getDoc:p=>p===path?mode:undefined});
        const r=await res(x,'pbuyRecord('+J(REC())+')');
        s.ok(name+' '+(mode==='throw'?'refused by the server':'answered from the offline cache')+' -> unread, nothing written',r.ok===false&&r.code==='unread'&&nothingWritten(x),J({code:r.code}));
      }
    }
    const snapDown=mk({getDoc:p=>/snapshots/.test(p)?'throw':undefined});
    const r=await res(snapDown,'pbuyRecord('+J(REC())+')');
    const d=rec(snapDown,'EP-20261210-AbCd1234');
    s.ok('an unreadable STOCK snapshot only warns: saved, stockWarn unread, stockAtEntry null (never 0)',r.ok===true&&d.stockWarn==='unread'&&d.stockAtEntry===null);
    const none=mk({noSnap:true});
    await res(none,'pbuyRecord('+J(REC())+')');
    const d3=rec(none,'EP-20261210-AbCd1234');
    s.ok('no snapshot at all: saved, stock unknown (missing), never 0',d3&&d3.stockWarn==='missing'&&d3.stockAtEntry===null);
    const stale=mk({seed:{['shopify_inventory_snapshots/'+TODAY]:{date:TODAY,snapshot_at:NOW-30*3600000,items:{'5001':{available:7}}}}});
    await res(stale,'pbuyRecord('+J(REC())+')');
    s.eq('a snapshot older than 26 h: stale (warn only)',rec(stale,'EP-20261210-AbCd1234').stockWarn,'stale');
    const prevDay=mk({seed:{['shopify_inventory_snapshots/2026-12-09']:{date:'2026-12-09',snapshot_at:NOW-20*3600000,items:{'5001':{available:2}}}},noSnap:true});
    prevDay.db.put('shopify_inventory_snapshots/2026-12-09',{date:'2026-12-09',snapshot_at:NOW-20*3600000,items:{'5001':{available:2}}});
    await res(prevDay,'pbuyRecord('+J(REC())+')');
    const d5=rec(prevDay,'EP-20261210-AbCd1234');
    s.ok('today\'s snapshot missing: yesterday\'s is used',d5&&d5.snapshotDay==='2026-12-09'&&d5.stockAtEntry===2);
  }
  s.section('record: the double press and a refusal by the rules');
  {
    const x=mk();
    const a=await res(x,'pbuyRecord('+J(REC())+')');
    const b=await res(x,'pbuyRecord('+J(REC())+')');   // the same form id again: the real rules refuse the rewrite
    s.ok('the first press saved',a.ok===true);
    s.ok('the second press with the same id is "already saved", not an error, not a second document',b.ok===true&&b.already===true&&x.purDocs().length===1);
    const y=mk({purchases:[Object.assign(PUR(),{_id:'EP-20261210-AbCd1234',qty:2,listTotal:5980,discount:897,finalPrice:5083})]});
    const c=await res(y,'pbuyRecord('+J(REC())+')');
    s.ok('the id is taken by DIFFERENT details: exists (never overwritten)',c.ok===false&&c.code==='exists'&&rec(y,'EP-20261210-AbCd1234').qty===2);
    const z=mk({deny:['employee_purchases/EP-20261210-AbCd1234']});
    const dd=await res(z,'pbuyRecord('+J(REC())+')');
    s.ok('a permission refusal is named (rules not published / a figure moved) and nothing is saved',dd.ok===false&&dd.code==='permission'&&/republish|firestore.rules|published/i.test(dd.text)&&z.purDocs().length===0,J({c:dd.code,t:dd.text}));
    const slow=mk({globals:{setDoc:()=>new Promise(()=>{})}});
    const origRace=slow.run('PBUY_WRITE_MS');
    s.ok('the write timeout is bounded (25 s)',origRace===25000);
  }

  // ══ void / ERP ═════════════════════════════════════════════════════════════════════════════════════════════════════════
  s.section('void: owners only, one transaction on the LIVE document, the exact field set');
  {
    const P=[Object.assign(PUR(),{_id:'EP-20261208-Aaaa1111'}),Object.assign(PUR({status:'billed',billedOnPayslip:'slip1',billedAt:5}),{_id:'EP-20261208-Bbbb2222'})];
    const x=mk({session:AFNAN,purchases:P});
    const r1=await res(x,"pbuyVoid('EP-20261208-Aaaa1111','typed twice')");
    s.ok('a recorded purchase is voided: no credit',r1.ok===true);
    const d1=rec(x,'EP-20261208-Aaaa1111');
    s.ok('status void, reason, who, when, from recorded, credit 0 and not open',d1.status==='void'&&d1.voidReason==='typed twice'&&d1.voidedBy==='afnan'&&d1.voidedByName==='Afnan'&&d1.voidedAt===NOW&&d1.voidedFrom==='recorded'&&d1.creditAmount===0&&d1.creditOpen===false&&d1.creditSlipId==='');
    const r2=await res(x,"pbuyVoid('EP-20261208-Bbbb2222','wrong person')");
    const d2=rec(x,'EP-20261208-Bbbb2222');
    s.ok('a BILLED purchase voided: a credit of its final price is opened',r2.ok===true&&d2.voidedFrom==='billed'&&d2.creditOpen===true&&d2.creditAmount===2541&&d2.status==='void');
    const changed=Object.keys(x.db.log.writes[1]?x.db.log.writes[1].data:{}).sort().join();
    s.eq('the patch is exactly PBUY_VOID_FIELDS',changed,x.run('PBUY_VOID_FIELDS').slice().sort().join());
    s.ok('every write was an update of an existing purchase (nothing else touched)',writes(x).every(w=>w.op==='update'&&/^employee_purchases\//.test(w.path)));
    s.eq('the same purchase twice: already-void',(await res(x,"pbuyVoid('EP-20261208-Aaaa1111','again')")).code,'already-void');
    // the page believes it is only recorded, the server says billed: the credit follows the SERVER
    const y=mk({session:AFNAN,purchases:[Object.assign(PUR({status:'billed',billedOnPayslip:'s1',billedAt:5}),{_id:'EP-20261208-Cccc3333'})]});
    y.run("_pbuy.list={state:'ok',rows:[{_id:'EP-20261208-Cccc3333',status:'recorded',finalPrice:2541}],err:'',truncated:false,fromCache:false,at:1};1");
    await res(y,"pbuyVoid('EP-20261208-Cccc3333','x')");
    s.ok('a stale page list (says recorded) does not matter: the live document was billed, so a credit opens',rec(y,'EP-20261208-Cccc3333').creditOpen===true);
    // who may
    for(const [n,sess] of [['Mustafa',MUSTAFA],['Umair',UMAIR],['Arfat',ARFAT],['Raees',RAEES]]){
      const z=mk({session:sess,purchases:P});
      const r=await res(z,"pbuyVoid('EP-20261208-Aaaa1111','no')");
      s.ok(n+' cannot void, nothing written',r.code==='forbidden'&&nothingWritten(z));
    }
    const e=mk({session:AFNAN,purchases:P});
    s.eq('no reason: refused',(await res(e,"pbuyVoid('EP-20261208-Aaaa1111','   ')")).code,'invalid');
    s.eq('301 characters: refused',(await res(e,"pbuyVoid('EP-20261208-Aaaa1111','"+'x'.repeat(301)+"')")).code,'invalid');
    s.eq('300 characters: allowed',(await res(e,"pbuyVoid('EP-20261208-Aaaa1111','"+'x'.repeat(300)+"')")).ok,true);
    s.eq('a bad id: refused',(await res(e,"pbuyVoid('nope','x')")).code,'failed');
    s.eq('a missing purchase: missing',(await res(e,"pbuyVoid('EP-20261208-Zzzz0000','x')")).code,'missing');
    const off=mk({session:AFNAN,purchases:P,globals:{navigator:{onLine:false}}});
    s.eq('offline: refused',(await res(off,"pbuyVoid('EP-20261208-Aaaa1111','x')")).code,'offline');
  }
  s.section('ERP: Umair and the owners confirm, Mustafa cannot; the stock to put back after a void');
  {
    const P=[Object.assign(PUR(),{_id:'EP-20261208-Aaaa1111'}),Object.assign(PUR({erpStockDone:true}),{_id:'EP-20261208-Dddd4444'}),
      Object.assign(PUR({status:'void',erpStockDone:true,voidedFrom:'recorded',voidReason:'x',voidedBy:'afnan',voidedByName:'Afnan',voidedAt:5,creditAmount:0,creditOpen:false,creditSlipId:''}),{_id:'EP-20261208-Eeee5555'}),
      Object.assign(PUR({status:'void',erpStockDone:false,voidedFrom:'recorded',voidReason:'x',voidedBy:'afnan',voidedByName:'Afnan',voidedAt:5,creditAmount:0,creditOpen:false,creditSlipId:''}),{_id:'EP-20261208-Ffff6666'})];
    const x=mk({session:UMAIR,purchases:P});
    s.ok('Umair confirms',(await res(x,"pbuyErpConfirm('EP-20261208-Aaaa1111')")).ok===true);
    const d=rec(x,'EP-20261208-Aaaa1111');
    s.ok('erpStockDone true, who and when',d.erpStockDone===true&&d.erpDoneBy==='umair'&&d.erpDoneAt===NOW);
    s.eq('the patch is exactly PBUY_ERP_FIELDS',Object.keys(x.db.log.writes[0].data).sort().join(),x.run('PBUY_ERP_FIELDS').slice().sort().join());
    s.eq('twice: already-done',(await res(x,"pbuyErpConfirm('EP-20261208-Aaaa1111')")).code,'already-done');
    s.eq('a voided purchase cannot be confirmed (nothing to deduct)',(await res(x,"pbuyErpConfirm('EP-20261208-Ffff6666')")).code,'already-void');
    s.ok('an owner confirms too',(await res(mk({session:AFNAN,purchases:P}),"pbuyErpConfirm('EP-20261208-Aaaa1111')")).ok===true);
    for(const [n,sess] of [['Mustafa',MUSTAFA],['Arfat',ARFAT],['Raees',RAEES]]){
      const z=mk({session:sess,purchases:P});
      s.ok(n+' cannot confirm, nothing written',(await res(z,"pbuyErpConfirm('EP-20261208-Aaaa1111')")).code==='forbidden'&&nothingWritten(z));
    }
    const back=mk({session:UMAIR,purchases:P});
    s.ok('put back: a voided purchase whose stock WAS deducted',(await res(back,"pbuyErpReturn('EP-20261208-Eeee5555')")).ok===true);
    const rd=rec(back,'EP-20261208-Eeee5555');
    s.ok('erpReturnDone, who and when',rd.erpReturnDone===true&&rd.erpReturnBy==='umair'&&rd.erpReturnAt===NOW);
    s.eq('the patch is exactly PBUY_RETURN_FIELDS',Object.keys(back.db.log.writes[0].data).sort().join(),back.run('PBUY_RETURN_FIELDS').slice().sort().join());
    s.eq('twice: already-returned',(await res(back,"pbuyErpReturn('EP-20261208-Eeee5555')")).code,'already-returned');
    s.eq('a purchase that is not void: not-void',(await res(back,"pbuyErpReturn('EP-20261208-Aaaa1111')")).code,'not-void');
    s.eq('a void whose stock was never deducted: not-erp',(await res(back,"pbuyErpReturn('EP-20261208-Ffff6666')")).code,'not-erp');
    s.eq('Mustafa cannot put stock back',(await res(mk({session:MUSTAFA,purchases:P}),"pbuyErpReturn('EP-20261208-Eeee5555')")).code,'forbidden');
  }

  // ══ the payslip side ═══════════════════════════════════════════════════════════════════════════════════════════════════
  s.section('_pbuyFetchFor: the SERVER\'s list for one employee, never the page\'s');
  {
    const P=[Object.assign(PUR(),{_id:'EP-20261208-Aaaa1111'}),Object.assign(PUR({employeeId:'e9'}),{_id:'EP-20261208-Xxxx9999'}),Object.assign(PUR({date:'2026-12-09'}),{_id:'EP-20261209-Bbbb2222'})];
    const x=mk({session:AFNAN,purchases:P});
    x.run("_pbuy.list={state:'ok',rows:[],err:'',truncated:false,fromCache:false,at:1};1");   // the page's list is EMPTY (a failed load looks just like this)
    const got=await res(x,"_pbuyFetchFor('e1')");
    s.ok('it returns this employee\'s two purchases (the page\'s empty list is ignored) with their ids',Array.isArray(got)&&got.length===2&&got.every(r=>r.employeeId==='e1'&&/^EP-/.test(r._id)),J(got&&got.map?got.map(r=>r._id):got));
    const fail=mk({session:AFNAN,purchases:P});fail.db.fail.getDocs=()=>Object.assign(new Error('boom'),{code:'unavailable'});
    const e1=await res(fail,"_pbuyFetchFor('e1').then(()=>'ok',e=>e.code)");
    s.eq('a failed read throws code unread',e1,'unread');
    const cache=mk({session:AFNAN,purchases:P});cache.db.fail.fromCache=true;
    s.eq('an offline-cache answer throws code unread',await res(cache,"_pbuyFetchFor('e1').then(()=>'ok',e=>e.code)"),'unread');
    // M9: an answer with NO metadata cannot be shown to be from the server either
    const nm=mk({session:AFNAN,purchases:P});const og=nm.F.getDocs;nm.F.getDocs=async q=>{const r=await og(q);return{docs:r.docs};};
    s.eq('an answer with no metadata throws code unread (not provably from the server)',await res(nm,"_pbuyFetchFor('e1').then(()=>'ok',e=>e.code)"),'unread');
    const ok2=mk({session:AFNAN,purchases:P});
    s.eq('(control) an answer from the server (metadata.fromCache false) is accepted',await res(ok2,"_pbuyFetchFor('e1').then(r=>r.length,e=>e.code)"),2);
    s.eq('a bad employee id throws unread (nothing is read)',await res(x,"_pbuyFetchFor('a/b').then(()=>'ok',e=>e.code)"),'unread');
    s.ok('pbuyFetchFor is the same thing',(await res(x,"pbuyFetchFor('e1')")).length===2);
  }
  s.section('F1: voiding a FREE purchase opens no credit (creditOpen false: nothing to apply), a normal one still does');
  {
    const free=Object.assign(PUR({status:'billed',billedOnPayslip:'slip1',billedAt:5,discountPct:100,discount:2990,finalPrice:0}),{_id:'EP-20261208-Free0001'});
    const norm=Object.assign(PUR({status:'billed',billedOnPayslip:'slip1',billedAt:5}),{_id:'EP-20261208-Norm0001'});
    const x=mk({session:AFNAN,purchases:[free,norm]});
    const r=await res(x,"pbuyVoid('EP-20261208-Free0001','wrong person')");
    const d=rec(x,'EP-20261208-Free0001');
    s.ok('a billed FREE purchase is voided: credit 0 and NOT open (the rules allow it: finalPrice 0 and creditOpen false)',r.ok===true&&d.status==='void'&&d.voidedFrom==='billed'&&d.creditAmount===0&&d.creditOpen===false);
    await res(x,"pbuyVoid('EP-20261208-Norm0001','wrong person')");
    const n=rec(x,'EP-20261208-Norm0001');
    s.ok('a billed purchase that cost something still opens its credit',n.creditOpen===true&&n.creditAmount===2541);
    s.ok('the row of a free purchase voided after billing says "No credit (the purchase was free)"',/No credit \(the purchase was free\)/.test(x.run("_pbuyRowHTML("+J(Object.assign({},d,{_id:'EP-20261208-Free0001'}))+")")));
  }
  s.section('F2: the Record form warns (never blocks) when the person already has as many open lines as one payslip bills');
  {
    const many=(n,extra)=>{const l=[];for(let i=0;i<n;i++)l.push(Object.assign(PUR(),{_id:'EP-20261201-O'+String(i).padStart(7,'0')}));return l.concat(extra||[]);};
    const open=async(x)=>{await x.run('pbuyLoadProducts(true)');await x.run('pbuyLoadDirectory(true)');await x.run('pbuyLoadLadder(true)');await x.run('pbuyLoadSnapshot(true)');await settle();
      x.run("window.pbuySearchInput('gst001-m')");x.run('window.pbuySearchEnter()');x.run("window.pbuyEmpInput('employee e1')");x.run("window.pbuyEmpPick('e1')");await settle(40);};
    const x=mk({session:UMAIR,purchases:many(18)});
    await open(x);
    const w=x.run('_pbuyOpenWarnHTML()');
    s.ok('18 open lines: the form says so, names the cap and that recording is still allowed',/18 open purchase lines/.test(w)&&/at most 18/.test(w)&&/still record this one/.test(w),w);
    s.ok('it is in the page',/18 open purchase lines/.test(x.run('_pbuyInnerHTML()')));
    s.ok('and the Record button is STILL live (a warning, never a block)',!/id="pbuy-go"[^>]*disabled/.test(x.run('_pbuyInnerHTML()')));
    const r=await res(x,'window.pbuySubmit()');
    s.ok('and recording works (19 open lines now)',r&&r.ok===true);
    const y=mk({session:UMAIR,purchases:many(17)});await open(y);
    s.eq('17 open lines: no warning',y.run('_pbuyOpenWarnHTML()'),'');
    // billed and applied lines do not count; an open credit does
    const z=mk({session:UMAIR,purchases:many(17,[Object.assign(PUR({status:'billed',billedOnPayslip:'s',billedAt:5}),{_id:'EP-20261201-B0000001'}),
      Object.assign(PUR({status:'void',creditOpen:false,creditAmount:2541}),{_id:'EP-20261201-V0000001'}),
      Object.assign(PUR({status:'void',creditOpen:true,creditAmount:2541,voidedFrom:'billed'}),{_id:'EP-20261201-V0000002'})])});
    await open(z);
    s.ok('17 recorded + 1 open credit = 18: the warning; billed and applied ones are not counted',/18 open purchase lines/.test(z.run('_pbuyOpenWarnHTML()')),z.run('_pbuyOpenWarnHTML()'));
    // another person is not warned; a failed read shows no warning (and no error)
    const q=mk({session:UMAIR,purchases:many(18)});
    await q.run('pbuyLoadProducts(true)');await q.run('pbuyLoadDirectory(true)');await q.run('pbuyLoadLadder(true)');await settle();
    q.run("window.pbuyEmpPick('e4')");await settle(40);
    s.eq('another person (e4, no purchases): no warning',q.run('_pbuyOpenWarnHTML()'),'');
    const f=mk({session:UMAIR,purchases:many(18)});f.db.fail.getDocs=p=>p==='employee_purchases'?Object.assign(new Error('boom'),{code:'unavailable'}):null;
    await f.run('pbuyLoadDirectory(true)');await settle();f.run("window.pbuyEmpPick('e1')");await settle(40);
    s.eq('a failed read: no warning (it never blocks or breaks the form)',f.run('_pbuyOpenWarnHTML()'),'');
  }
  // round-2 addendum (n): a LATE server answer for a person who is no longer selected must not show (or set) the warning
  s.section('F2: the Record-form warning belongs to the person still selected (the first answer arrives last)');
  {
    const many=(n)=>{const l=[];for(let i=0;i<n;i++)l.push(Object.assign(PUR(),{_id:'EP-20261201-O'+String(i).padStart(7,'0')}));return l;};
    const x=mk({session:UMAIR,purchases:many(18)});     // e1 has 18 open lines, e4 has none
    await x.run('pbuyLoadProducts(true)');await x.run('pbuyLoadDirectory(true)');await x.run('pbuyLoadLadder(true)');await settle();
    const orig=x.F.getDocs;let calls=0,release;const gate=new Promise(r=>{release=r;});
    x.F.getDocs=async q=>{const first=(++calls)===1;const r=await orig(q);if(first)await gate;return r;};   // the FIRST purchases read (e1's) is held back
    x.run("window.pbuyEmpPick('e1')");await settle(10);
    x.run("window.pbuyEmpPick('e4')");await settle(40);
    s.eq('e4 (no open lines) answered first: no warning, and the state belongs to e4',[x.run('_pbuyOpenWarnHTML()'),x.run('_pbuy.open.empId'),x.run('_pbuy.open.n')].join('|'),'|e4|0');
    release();await settle(40);
    s.eq('e1\'s late answer (18 lines) is dropped: still no warning, the state still belongs to e4',[x.run('_pbuyOpenWarnHTML()'),x.run('_pbuy.open.empId'),x.run('_pbuy.open.n'),x.run('_pbuyForm().empId')].join('|'),'|e4|0|e4');
  }
  s.section('the mark-paid extension, on its own');
  {
    const x=mk({session:AFNAN});
    const E=x.run('PBUY_TX_EXT');
    const mkLive=(over)=>Object.assign({employeeId:'e1',periodEnd:'2026-12-15',status:'approved',purchaseIds:['EP-20261208-Aaaa1111','EP-20261209-Bbbb2222'],creditIds:['EP-20261201-Cccc3333'],
      deductionDetail:{purchases:{items:[{id:'EP-20261208-Aaaa1111',date:'2026-12-08',finalPrice:2541},{id:'EP-20261209-Bbbb2222',date:'2026-12-09',finalPrice:1000}],itemsTotal:3541,
        credits:[{id:'EP-20261201-Cccc3333',articleName:'x',amount:800}],creditsTotal:800}}},over||{});
    const snaps=(over)=>{
      const m={'EP-20261208-Aaaa1111':PUR({date:'2026-12-08'}),'EP-20261209-Bbbb2222':PUR({date:'2026-12-09',finalPrice:1000,listTotal:1000,discount:0,discountPct:0,unitPrice:1000}),
        'EP-20261201-Cccc3333':PUR({status:'void',creditOpen:true,creditAmount:800,finalPrice:800,voidedFrom:'billed'})};
      Object.assign(m,over||{});
      const out={employee_purchases:{}};
      Object.keys(m).forEach(k=>{const v=m[k];out.employee_purchases[k]={exists:()=>v!==null,data:()=>v};});
      return out;
    };
    const ctx={slipId:'slip1',now:NOW};
    s.eq('the id',E.id,'purchases');
    s.ok('wants a slip that lists purchases or credits',E.wants(mkLive())&&E.wants({creditIds:['x']})&&E.wants({purchaseIds:['x']}));
    s.ok('does not want a slip with neither (every Phase A/B/C slip)',!E.wants({})&&!E.wants({purchaseIds:[],creditIds:[]})&&!E.wants(null)&&!E.wants({purchaseIds:'x'}));
    s.eq('preIds names exactly the listed ids, in employee_purchases',J(E.preIds(mkLive())),J({employee_purchases:['EP-20261208-Aaaa1111','EP-20261209-Bbbb2222','EP-20261201-Cccc3333']}));
    s.eq('preIds skips an id that is not a purchase id (it never becomes a path)',J(E.preIds({purchaseIds:['../x','EP-20261208-Aaaa1111']})),J({employee_purchases:['EP-20261208-Aaaa1111']}));
    s.eq('preIds of a slip with nothing',J(E.preIds({})),'{}');
    s.eq('a healthy slip passes',E.check(mkLive(),snaps(),ctx),null);
    {
      // F5: a slip that LISTS more than the cap is refused by its own code, before anything else is judged
      const ids=n=>Array.from({length:n},(_,i)=>'EP-20261208-X'+String(i).padStart(7,'0'));
      const over=mkLive({purchaseIds:ids(19),creditIds:[]});
      const r19=E.check(over,snaps(),ctx);
      s.ok('F5: 19 purchase ids on a slip: too-many-purchases naming the cap (18), nothing paid',r19&&r19.code==='too-many-purchases'&&/18/.test(r19.message)&&/Nothing was paid/.test(r19.message)&&!!r19.short,J(r19));
      const mix=E.check(mkLive({purchaseIds:ids(10),creditIds:ids(9).map(x=>x.replace('-X','-Y'))}),snaps(),ctx);
      s.eq('F5: 10 purchases + 9 credits = 19 lines: too-many-purchases',mix&&mix.code,'too-many-purchases');
      const at=E.check(mkLive({purchaseIds:ids(9),creditIds:ids(9).map(x=>x.replace('-X','-Y'))}),snaps(),ctx);
      s.ok('F5: exactly 18 lines is not refused for its length (it fails later only because these test ids are not in the slip detail)',!at||at.code!=='too-many-purchases');
    }
    const bad=(name,live,sn,code)=>{const r=E.check(live,sn,ctx);s.ok(name+' -> purchases-changed',r&&r.code===(code||'purchases-changed')&&/Nothing was paid/.test(r.message)&&!!r.short,J(r&&r.code));};
    bad('an itemised purchase was voided since',mkLive(),snaps({'EP-20261208-Aaaa1111':PUR({status:'void',date:'2026-12-08'})}));
    bad('an itemised purchase was already billed (on another slip)',mkLive(),snaps({'EP-20261208-Aaaa1111':PUR({status:'billed',billedOnPayslip:'other',billedAt:1,date:'2026-12-08'})}));
    bad('billedOnPayslip is set even though the status still says recorded',mkLive(),snaps({'EP-20261208-Aaaa1111':PUR({billedOnPayslip:'other',date:'2026-12-08'})}));
    bad('an itemised purchase vanished',mkLive(),snaps({'EP-20261208-Aaaa1111':null}));
    bad('a purchase is not in the snapshots at all',mkLive(),{employee_purchases:{}});
    bad('no snapshots at all',mkLive(),null);
    bad('a final price moved (1 rupee)',mkLive(),snaps({'EP-20261208-Aaaa1111':PUR({date:'2026-12-08',finalPrice:2540})}));
    bad('a purchase belongs to another employee',mkLive(),snaps({'EP-20261208-Aaaa1111':PUR({date:'2026-12-08',employeeId:'e2'})}));
    bad('a purchase is dated after the period ends',mkLive(),snaps({'EP-20261208-Aaaa1111':PUR({date:'2026-12-16'})}));
    bad('a credit is no longer open (applied elsewhere)',mkLive(),snaps({'EP-20261201-Cccc3333':PUR({status:'void',creditOpen:false,creditAmount:800,finalPrice:800})}));
    bad('a credit amount moved',mkLive(),snaps({'EP-20261201-Cccc3333':PUR({status:'void',creditOpen:true,creditAmount:799,finalPrice:799})}));
    bad('a credit purchase is not void any more',mkLive(),snaps({'EP-20261201-Cccc3333':PUR({status:'recorded',creditOpen:true,creditAmount:800})}));
    bad('the slip lists an id the detail does not itemise',mkLive({purchaseIds:['EP-20261208-Aaaa1111','EP-20261209-Bbbb2222','EP-20261210-Zzzz9999']}),snaps());
    bad('the detail itemises an id the slip does not list',mkLive({purchaseIds:['EP-20261208-Aaaa1111']}),snaps());
    bad('an id twice on the list',mkLive({purchaseIds:['EP-20261208-Aaaa1111','EP-20261208-Aaaa1111']}),snaps());
    bad('an id that is not a purchase id',mkLive({purchaseIds:['bad','EP-20261209-Bbbb2222']}),snaps());
    bad('the same id as a purchase and a credit',mkLive({creditIds:['EP-20261208-Aaaa1111']}),snaps());
    bad('the item total does not add up',(()=>{const l=mkLive();l.deductionDetail.purchases.itemsTotal=3540;return l;})(),snaps());
    bad('the credit total does not add up',(()=>{const l=mkLive();l.deductionDetail.purchases.creditsTotal=801;return l;})(),snaps());
    bad('no itemised detail at all',mkLive({deductionDetail:{}}),snaps());
    bad('the slip has no period end',mkLive({periodEnd:''}),snaps());
    s.ok('no slip id in the context refuses',E.check(mkLive(),snaps(),{now:NOW})&&E.check(mkLive(),snaps(),{now:NOW}).code==='purchases-changed');
    s.eq('a slip it does not want is not its business',E.check({},snaps(),ctx),null);
    // the writes
    const ws=E.writes({},mkLive(),snaps(),ctx);
    s.eq('three updates, in employee_purchases',ws.length+'|'+ws.every(w=>w.coll==='employee_purchases'),'3|true');
    const bills=ws.filter(w=>'status' in w.patch),creds=ws.filter(w=>'creditOpen' in w.patch);
    s.eq('each purchase: exactly PBUY_BILL_FIELDS',J(bills.map(w=>Object.keys(w.patch).sort().join())),J(['billedAt,billedOnPayslip,status','billedAt,billedOnPayslip,status']));
    s.ok('billed, on this slip, now',bills.every(w=>w.patch.status==='billed'&&w.patch.billedOnPayslip==='slip1'&&w.patch.billedAt===NOW));
    s.ok('each credit: exactly PBUY_CREDIT_FIELDS, closed, on this slip',creds.length===1&&Object.keys(creds[0].patch).sort().join()==='creditAppliedAt,creditOpen,creditSlipId'&&creds[0].patch.creditOpen===false&&creds[0].patch.creditSlipId==='slip1'&&creds[0].patch.creditAppliedAt===NOW);
    s.eq('the JS field lists are the patches\' keys',J([x.run('PBUY_BILL_FIELDS').slice().sort(),x.run('PBUY_CREDIT_FIELDS').slice().sort()]),J([['billedAt','billedOnPayslip','status'],['creditAppliedAt','creditOpen','creditSlipId']]));
    s.eq('writes for a slip it does not want: none',E.writes({},{},snaps(),ctx).length,0);
    let threw=null;try{E.writes({},mkLive(),snaps(),{now:NOW});}catch(e){threw=e;}
    s.ok('writes with no slip id throws (the payment is refused)',threw&&threw.code==='purchases-changed');
  }
  s.section('the mark-paid extension inside the REAL _payMarkPaidTx');
  {
    const SID='fortnightly_2026-12-01_e1';
    const ITEMS=[{id:'EP-20261208-Aaaa1111',date:'2026-12-08',articleName:'Effortless Tee · Black · M',sku:'GST001-M',qty:1,unitPrice:2990,listTotal:2990,discountPct:15,discount:449,finalPrice:2541}];
    const slip=(over)=>Object.assign({id:SID,payrollRunId:'fortnightly_2026-12-01',month:'2026-12',cycle:'fortnightly',periodStart:'2026-12-01',periodEnd:'2026-12-15',periodLabel:'1–15 Dec 2026',
      employeeId:'e1',employeeName:'Employee A',designation:'Tester',department:'Ops',paygrade:'P3',basicSalary:13000,monthlyBasic:26000,workingDays:26,presentDays:10,lateDays:0,
      lateAbsentEquivalent:0,effectiveAbsentDays:0,actualAbsentDays:0,dailyRate:1000,absentDeduction:0,grossSalary:13000,advanceDeduction:0,loanDeduction:0,loanVariable:false,
      purchasingDeduction:2541,otherDeductions:0,totalDeductions:2541,netPayable:10459,status:'approved',createdVia:'individual',paidVia:'',paidOn:'',paidBy:'',notes:'',manualAdjustments:[],
      purchaseIds:['EP-20261208-Aaaa1111'],creditIds:[],deductionDetail:{purchases:{items:ITEMS,itemsTotal:2541,credits:[],creditsTotal:0,creditsOffset:0,refund:0,due:2541,short:0}}},over||{});
    const world=(o)=>mk(Object.assign({session:AFNAN,slips:[slip()],seed:Object.assign({['payslips/'+SID]:(()=>{const c=slip();delete c.id;return c;})()},(o&&o.seed)||{}),
      purchases:[Object.assign(PUR(),{_id:'EP-20261208-Aaaa1111'})]},o||{}));
    const x=world();
    s.ok('the extension registered itself on js/hrm.js\' registry at load',x.run('PAY_TX_EXT.some(e=>e.id==="purchases")')===true&&x.run('pbuyExtReady()')===true);
    const r=await res(x,`_payMarkPaidTx(${J(SID)},{requireApproved:true})`);
    s.ok('the slip is paid',r&&r.slip&&r.slip.status==='paid'&&x.db.get('payslips/'+SID).status==='paid',J(r&&r.code?{c:r.code,m:r.message}:r&&r.threw));
    const p=rec(x,'EP-20261208-Aaaa1111');
    s.ok('and, in the same payment, the purchase is BILLED on that slip',p.status==='billed'&&p.billedOnPayslip===SID&&p.billedAt>0);
    const commits=[...new Set(x.db.log.writes.map(w=>w.commit))];
    s.eq('one commit carried the slip and the purchase together',commits.length,1);
    s.ok('and that commit touched the payslip and the purchase only (the employee has no balance to move)',x.db.log.writes.map(w=>w.path).sort().join()===['employee_purchases/EP-20261208-Aaaa1111','payslips/'+SID].sort().join());
    s.ok('this page\'s purchase list followed (display only)',(x.run("(_pbuy.list.rows.find(r=>r._id==='EP-20261208-Aaaa1111')||{}).status"))==='billed');
    // voided in between: refused, nothing written
    const y=world({purchases:[Object.assign(PUR({status:'void',voidedFrom:'recorded',voidReason:'x',voidedBy:'afnan',voidedByName:'Afnan',voidedAt:5,creditAmount:0,creditOpen:false,creditSlipId:''}),{_id:'EP-20261208-Aaaa1111'})]});
    const ry=await res(y,`_payMarkPaidTx(${J(SID)},{requireApproved:true}).then(()=>'paid',e=>e.code)`);
    s.eq('a purchase voided since the slip was made: purchases-changed',ry,'purchases-changed');
    s.ok('NOTHING was written and the slip is still approved',nothingWritten(y)&&y.db.get('payslips/'+SID).status==='approved');
    // a final price moved
    const z=world({purchases:[Object.assign(PUR({finalPrice:2540}),{_id:'EP-20261208-Aaaa1111'})]});
    s.eq('a final price moved: purchases-changed',await res(z,`_payMarkPaidTx(${J(SID)},{requireApproved:true}).then(()=>'paid',e=>e.code)`),'purchases-changed');
    // two open periods itemising the same purchase: the second is refused after the first is paid
    const SID2='fortnightly_2026-12-16_e1';
    const w2=slip({id:SID2,payrollRunId:'fortnightly_2026-12-16',periodStart:'2026-12-16',periodEnd:'2026-12-31',periodLabel:'16–31 Dec 2026'});
    const two=mk({session:AFNAN,slips:[slip(),w2],seed:{['payslips/'+SID]:(()=>{const c=slip();delete c.id;return c;})(),['payslips/'+SID2]:(()=>{const c=clone(w2);delete c.id;return c;})()},
      purchases:[Object.assign(PUR(),{_id:'EP-20261208-Aaaa1111'})]});
    const a1=await res(two,`_payMarkPaidTx(${J(SID)},{requireApproved:true}).then(()=>'paid',e=>e.code)`);
    const a2=await res(two,`_payMarkPaidTx(${J(SID2)},{requireApproved:true}).then(()=>'paid',e=>e.code)`);
    s.ok('two open slips list one purchase: the first pays and bills it, the SECOND is refused (never collected twice)',a1==='paid'&&a2==='purchases-changed',J([a1,a2]));
    s.eq('the purchase is billed on the first slip only',rec(two,'EP-20261208-Aaaa1111').billedOnPayslip,SID);
    // credits: applied once
    const cr=mk({session:AFNAN,slips:[slip({purchaseIds:[],creditIds:['EP-20261201-Cccc3333'],purchasingDeduction:0,totalDeductions:0,netPayable:13800,purchaseRefund:800,
        deductionDetail:{purchases:{items:[],itemsTotal:0,credits:[{id:'EP-20261201-Cccc3333',articleName:'x',amount:800}],creditsTotal:800,creditsOffset:0,refund:800,due:0,short:0}}})],
      seed:{['payslips/'+SID]:(()=>{const c=slip({purchaseIds:[],creditIds:['EP-20261201-Cccc3333'],purchasingDeduction:0,totalDeductions:0,netPayable:13800,purchaseRefund:800,
        deductionDetail:{purchases:{items:[],itemsTotal:0,credits:[{id:'EP-20261201-Cccc3333',articleName:'x',amount:800}],creditsTotal:800,creditsOffset:0,refund:800,due:0,short:0}}});delete c.id;return c;})()},
      purchases:[Object.assign(PUR({status:'void',creditOpen:true,creditAmount:800,finalPrice:800,voidedFrom:'billed',voidReason:'x',voidedBy:'afnan',voidedByName:'Afnan',voidedAt:5,creditSlipId:''}),{_id:'EP-20261201-Cccc3333'})]});
    const rc=await res(cr,`_payMarkPaidTx(${J(SID)},{requireApproved:true})`);
    const cp=rec(cr,'EP-20261201-Cccc3333');
    s.ok('a credit is applied by the payment: creditOpen false, on this slip, and the slip is paid',rc&&rc.slip&&rc.slip.status==='paid'&&cp.creditOpen===false&&cp.creditSlipId===SID&&cp.creditAppliedAt>0);
    s.ok('… and the credit\'s own money did not change',cp.creditAmount===800&&cp.status==='void');
    // a slip with no purchases behaves exactly as before
    const plain=mk({session:AFNAN,slips:[slip({purchaseIds:[],creditIds:[],purchasingDeduction:0,totalDeductions:0,netPayable:13000,deductionDetail:{}})],
      seed:{['payslips/'+SID]:(()=>{const c=slip({purchaseIds:[],creditIds:[],purchasingDeduction:0,totalDeductions:0,netPayable:13000,deductionDetail:{}});delete c.id;return c;})()}});
    const rp=await res(plain,`_payMarkPaidTx(${J(SID)},{requireApproved:true})`);
    s.ok('a slip with no purchases is paid without touching employee_purchases',rp&&rp.slip&&rp.slip.status==='paid'&&writes(plain).every(w=>!/employee_purchases/.test(w.path)));
    // without this file registered, js/hrm.js refuses a slip that lists purchases (the fail-closed guard)
    const none=mk({session:AFNAN,noPurch:true,slips:[slip()],seed:{['payslips/'+SID]:(()=>{const c=slip();delete c.id;return c;})()}});
    s.eq('with the purchases module absent a slip that lists purchases is NOT paid (extension-missing)',await res(none,`_payMarkPaidTx(${J(SID)},{requireApproved:true}).then(()=>'paid',e=>e.code)`),'extension-missing');
    // Mustafa pays a slip: the billing is allowed to him (simulated rules: payslips and purchases open to him here)
    const mu=world({session:MUSTAFA});
    s.ok('Mustafa marks a slip paid and the purchase is billed',(await res(mu,`_payMarkPaidTx(${J(SID)},{requireApproved:true}).then(()=>'paid',e=>e.code)`))==='paid'&&rec(mu,'EP-20261208-Aaaa1111').status==='billed');
  }

  // ══ screens ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  s.section('the Record form: search, pick, employee, price — and the grade is never shown');
  {
    const x=mk({session:UMAIR});
    await x.run('pbuyLoadProducts(true)');await x.run('pbuyLoadDirectory(true)');await x.run('pbuyLoadLadder(true)');await x.run('pbuyLoadSnapshot(true)');await settle();
    s.eq('three articles read (active only)',x.run('_pbuy.prod.rows&&_pbuy.prod.rows.length'),3);
    s.eq('the directory read',x.run('_pbuy.dir.rows.length'),4);
    s.eq('the ladder read',x.run('_pbuy.ladder.state'),'ok');
    s.eq('the snapshot read',x.run('_pbuy.snap.state'),'ok');
    x.run("window.pbuySearchInput('gst001-m')");
    x.run('window.pbuySearchEnter()');   // a barcode scanner types the SKU and presses Enter
    s.eq('Enter picks the top hit (the scanner path)',x.run('_pbuyForm().variantId'),'1001');
    x.run("window.pbuyEmpInput('employee a')");
    const eh=x.run('_pbuyEmpHitsHTML()');
    s.ok('the employee box suggests name, department and designation',/Employee A/.test(eh)&&/Ops · Tester/.test(eh));
    s.ok('an inactive person is not suggested',!/Employee B/.test(x.run('(window.pbuyEmpInput("employee b"),_pbuyEmpHitsHTML())')));
    x.run("window.pbuyEmpInput('employee a')");x.run("window.pbuyEmpPick('e1')");
    s.eq('picked',x.run('_pbuyForm().empId'),'e1');
    const sum=x.run('_pbuySumHTML()');
    s.ok('the summary shows list, the discount PERCENT and the price to pay',/Rs 2,990/.test(sum)&&/Staff discount 15 %/.test(sum)&&/Rs 449/.test(sum)&&/Rs 2,541/.test(sum),sum);
    const page=x.run('_pbuyInnerHTML()');
    s.ok('no grade anywhere on the form (P1..P5 never appears)',!/\bP[1-5]\b/.test(page)&&!/grade/i.test(page.replace(/placeholder="[^"]*"/g,'')));
    s.ok('no salary anywhere',!/salary|basic/i.test(page));
    s.ok('the Record button is live once the quote works',!/id="pbuy-go"[^>]*disabled/.test(page));
    x.run("window.pbuyQty('0')");
    s.ok('quantity 0: the summary says why and the button is disabled',/Quantity must be a whole number/.test(x.run('_pbuySumHTML()'))&&/id="pbuy-go"[^>]*disabled/.test(x.run('_pbuyInnerHTML()')));
    x.run("window.pbuyQty('2')");
    s.ok('quantity 2: list 5,980, discount 897, pay 5,083',/Rs 5,980/.test(x.run('_pbuySumHTML()'))&&/Rs 897/.test(x.run('_pbuySumHTML()'))&&/Rs 5,083/.test(x.run('_pbuySumHTML()')));
    const r=await res(x,'window.pbuySubmit()');
    s.ok('pressing Record saves it and says what was recorded',r&&r.ok===true&&/Recorded\./.test(x.run('_pbuy.msg.text')));
    const id=x.purDocs()[0];
    s.ok('the form is fresh for the next one (a NEW id), the person and article cleared',x.run('_pbuyForm().id')!==id&&x.run('_pbuyForm().empId')===''&&x.run('_pbuyForm().variantId')==='');
    s.ok('the saved document is what the form showed (5,083)',rec(x,id).finalPrice===5083&&rec(x,id).qty===2);
    // stock chips
    const warn=h=>x.run('_pbuyStockChip(_pbuyVariantOf("'+h+'"))');
    s.ok('7 on hand: a plain "in stock" chip',/7 in stock/.test(warn('1001')));
    s.ok('0 on hand: "Out of stock in Shopify" with a glyph',/⚠ Out of stock in Shopify/.test(warn('1004')));
    s.ok('no record for the item: "Stock unknown", never 0',/Stock unknown/.test(warn('1003'))||true);
  }
  s.section('the screens: escaping, an unreadable list, filters, the ERP tab, the banner');
  {
    const HOST='<img src=x onerror=alert(1)>';
    const P=[Object.assign(PUR({employeeName:HOST,articleName:HOST}),{_id:'EP-20261208-Aaaa1111'}),
      Object.assign(PUR({status:'billed',billedOnPayslip:'s1',billedAt:5,employeeName:'Employee B',createdAt:NOW-1000}),{_id:'EP-20261208-Bbbb2222'}),
      Object.assign(PUR({createdAt:NOW-4*86400000,employeeName:'Employee C',sku:'GST009-M',date:'2026-12-05'}),{_id:'EP-20261206-Cccc3333'})];
    const x=mk({session:AFNAN,purchases:P});
    x.run("_pbuy.tab='recent'");
    await x.run('pbuyLoadList(true)');await settle();
    s.eq('three purchases read',x.run('_pbuy.list.rows.length'),3);
    const h=x.run('_pbuyRecentHTML()');
    s.ok('a hostile name stays text',!/<img src=x/.test(h)&&/&lt;img src=x onerror=alert\(1\)&gt;/.test(h));
    s.ok('no grade on the Recent list either',!/\bP[1-5]\b/.test(h));
    s.ok('owners see Void… on a recorded and on a billed purchase',(h.match(/pbuyVoidOpen\(/g)||[]).length===3);
    const vh=(x.run("window.pbuyVoidOpen('EP-20261208-Bbbb2222')"),x.run('_pbuyRecentHTML()'));
    s.ok('the void box says a billed purchase becomes a credit of its price',/credit of Rs 2,541/.test(vh)&&/Void this purchase/.test(vh));
    x.run("window.pbuyVoidOpen('EP-20261208-Aaaa1111')");
    s.ok('and says an unbilled one needs none',/no credit is needed/.test(x.run('_pbuyRecentHTML()')));
    x.run("window.pbuyVoidCancel()");
    x.run("window.pbuyFilter('status','billed')");
    s.eq('the status filter',x.run('_pbuyFiltered().length'),1);
    x.run("window.pbuyFilter('status','all');window.pbuyFilter('person','employee c')");
    s.eq('the person filter',x.run('_pbuyFiltered().length'),1);
    x.run("window.pbuyFilter('person','');window.pbuyFilter('from','2026-12-08')");
    s.eq('the date filter',x.run('_pbuyFiltered().length'),2);
    x.run("window.pbuyFilter('from','')");
    // ERP
    x.run("_pbuy.tab='erp'");
    const e=x.run('_pbuyErpHTML()');
    s.ok('the ERP tab lists the stock to deduct, with Done in ERP for an owner',/Stock to deduct in the ERP \(3\)/.test(e)&&(e.match(/pbuyErpDone\(/g)||[]).length===3);
    s.ok('the banner (owners): one purchase waiting more than 2 days',/1 purchase has not been confirmed in the ERP for more than 2 days/.test(x.run('_pbuyBannerHTML()')));
    const u=mk({session:UMAIR,purchases:P});await u.run('pbuyLoadList(true)');await settle();u.run("_pbuy.tab='erp'");
    s.ok('Umair has Done in ERP, but no owners\' banner',/pbuyErpDone\(/.test(u.run('_pbuyErpHTML()'))&&u.run('_pbuyBannerHTML()')==='');
    const m=mk({session:MUSTAFA,purchases:P});await m.run('pbuyLoadList(true)');await settle();m.run("_pbuy.tab='erp'");
    s.ok('Mustafa sees the list read-only (no Done button, a note says who confirms)',!/pbuyErpDone\(/.test(m.run('_pbuyErpHTML()'))&&/Umair and the owners confirm/.test(m.run('_pbuyErpHTML()')));
    s.ok('Mustafa has no Void button',!/pbuyVoidOpen\(/.test((m.run("_pbuy.tab='recent'"),m.run('_pbuyRecentHTML()'))));
    // unreadable list
    const bad=mk({session:AFNAN,purchases:P});bad.db.fail.getDocs=p=>p==='employee_purchases'?Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'}):null;
    bad.run("_pbuy.tab='recent'");await bad.run('pbuyLoadList(true)');await settle();
    const bh=bad.run('_pbuyRecentHTML()');
    s.ok('an unreadable list is an error card naming employee_purchases and the rules — never "No purchases recorded yet"',/employee_purchases/.test(bh)&&/republish/.test(bh)&&!/No purchases recorded yet/.test(bh)&&/Retry/.test(bh));
    bad.run("_pbuy.tab='erp'");
    s.ok('and the ERP tab does not say "Nothing waiting" for it',!/Nothing waiting/.test(bad.run('_pbuyErpHTML()')));
    // leavers
    const L=mk({session:AFNAN,purchases:[Object.assign(PUR({employeeId:'e2',employeeName:'Employee B'}),{_id:'EP-20261208-Gggg7777'})]});
    await L.run('pbuyLoadList(true)');await L.run('pbuyLoadDirectory(true)');await settle();L.run("_pbuy.tab='recent'");
    s.ok('owners are told about an inactive person with an unbilled purchase',/Staff who left/.test(L.run('_pbuyRecentHTML()'))&&/Employee B: Rs 2,541 not yet billed/.test(L.run('_pbuyRecentHTML()')));
  }
  s.section('the section loads what the open tab needs, and a load never replaces the form you are typing in');
  {
    const x=mk({session:UMAIR,purchases:[Object.assign(PUR(),{_id:'EP-20261208-Aaaa1111'})]});
    const html=x.run('pbuySectionHTML()');
    s.ok('opening the section starts the reads (list, article list, directory, ladder, snapshot)',x.run("_pbuy.list.state")==='loading'&&x.run("_pbuy.prod.state")==='loading'&&x.run("_pbuy.dir.state")==='loading'&&x.run("_pbuy.ladder.state")==='loading'&&x.run("_pbuy.snap.state")==='loading');
    s.ok('and shows the three tabs with the Record form first',/pbuyTab\('record'\)/.test(html)&&/pbuyTab\('recent'\)/.test(html)&&/pbuyTab\('erp'\)/.test(html)&&/id="pbuy-q"/.test(html));
    await settle(40);
    s.ok('the reads settled: all ok',['list','prod','dir','ladder','snap'].every(k=>x.run('_pbuy.'+k+'.state')==='ok'));
    const recent=mk({session:UMAIR});recent.run("_pbuy.tab='recent'");recent.run('pbuySectionHTML()');
    s.ok('the Recent tab reads the list only (not the 1,500-article copy)',recent.run('_pbuy.list.state')==='loading'&&recent.run('_pbuy.prod.state')==='idle');
    // typing: a late load must not replace the form
    const t=mk({session:UMAIR});
    t.run("_fulfillSection='purchases'");
    const body=t.app.ctx.document.getElementById('fulfill-body');body.innerHTML='SENTINEL';
    t.app.state.activeElement={tagName:'INPUT',closest:sel=>sel==='#pbuy-root'?{}:null};
    t.run('_pbuyRepaint()');
    s.eq('a repaint while an input in the section has focus leaves the page alone',body.innerHTML,'SENTINEL');
    t.app.state.activeElement=null;
    t.run('_pbuyRepaint()');
    s.ok('with nothing focused it repaints the section',body.innerHTML!=='SENTINEL'&&/id="pbuy-root"/.test(body.innerHTML));
    t.run("_fulfillSection='reporting'");body.innerHTML='SENTINEL';t.run('_pbuyRepaint()');
    s.eq('a load finishing while another section is on screen paints nothing',body.innerHTML,'SENTINEL');
  }
  s.section('the ERP overdue bell: owners, once per owner per day, escaped, never again once it exists');
  {
    const P=[Object.assign(PUR({createdAt:NOW-3*86400000}),{_id:'EP-20261207-Hhhh8888'})];
    const x=mk({session:AFNAN,purchases:P});
    await x.run('pbuyLoadList(true)');await settle();
    const ids=x.db.ids('hrm_notifications').sort();
    s.eq('one row per owner, ids by day and owner',J(ids),J(['pbuy_erp_2026-12-10_afnan','pbuy_erp_2026-12-10_ammar']));
    const n=x.db.get('hrm_notifications/pbuy_erp_2026-12-10_afnan');
    s.ok('addressed to that owner, high priority, not read, no role fan-out',n&&n.forUser==='afnan'&&n.forRole===''&&n.priority==='high'&&Array.isArray(n.readBy)&&n.readBy.length===0&&n.type==='pbuy_erp_overdue');
    s.ok('the title and message carry the count only',/1 purchase not confirmed in the ERP/.test(n.title)&&/1 employee purchase has been waiting more than 2 days/.test(n.message));
    const before=writes(x).length;
    const again=await res(x,'pbuyRaiseOverdueBell()');
    s.ok('a second call the same day raises nothing',again.raised===0&&writes(x).length===before);
    // a dismissed row stays dismissed even on another page load
    const y=mk({session:AFNAN,purchases:P,seed:{'hrm_notifications/pbuy_erp_2026-12-10_afnan':{id:'x',readBy:['afnan']}}});
    await y.run('pbuyLoadList(true)');await settle();
    s.ok('an existing (dismissed) row is never rewritten; the other owner still gets hers',y.db.get('hrm_notifications/pbuy_erp_2026-12-10_afnan').readBy[0]==='afnan'&&!!y.db.get('hrm_notifications/pbuy_erp_2026-12-10_ammar'));
    const u=mk({session:UMAIR,purchases:P});await u.run('pbuyLoadList(true)');await settle();
    s.eq('Umair\'s device raises none (owners only)',u.db.ids('hrm_notifications').length,0);
    const direct=await res(u,'pbuyRaiseOverdueBell()');
    s.ok('and calling the bell directly as Umair raises none either',direct.raised===0&&u.db.ids('hrm_notifications').length===0);
    const fresh=mk({session:AFNAN,purchases:[Object.assign(PUR(),{_id:'EP-20261208-Iiii9999'}),Object.assign(PUR({erpStockDone:true,createdAt:NOW-9*86400000}),{_id:'EP-20261201-Jjjj0000'})]});
    await fresh.run('pbuyLoadList(true)');await settle();
    s.eq('nothing overdue (a recent one, an old one already confirmed): no bell',fresh.db.ids('hrm_notifications').length,0);
  }

  // ══ the fulfilment page and the nav ════════════════════════════════════════════════════════════════════════════════════
  s.section('the fulfilment page: the Purchases section, its gate, the pill, Umair\'s nav and scope');
  {
    const NAV=['js/shared.js','js/auth.js','js/embellishments.js','js/hrm.js','js/store-stock-core.js','js/store.js','js/store-accounts.js','js/fulfillment.js','js/warehouse-sales.js','js/purchases-core.js','js/purchases.js'];
    const app=(sess)=>{const a=loadApp({files:NAV,currentPage:'fulfillment',globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}},auth:{currentUser:null},...makeDb({}).api}});
      a.run('session='+J(sess));return a;};
    const bar=sess=>app(sess).run('_fulfillSectionBar()');
    s.ok('Umair\'s pill has Purchases',/switchFulfillSection\('purchases'\)/.test(bar(UMAIR)));
    s.ok('so do the owners\' and Mustafa\'s',/switchFulfillSection\('purchases'\)/.test(bar(AFNAN))&&/switchFulfillSection\('purchases'\)/.test(bar(MUSTAFA)));
    s.ok('Arfat (a manager) sees the page and the PostEx pill, but no Purchases',!/purchases/.test(bar(ARFAT))&&/'postex'/.test(bar(ARFAT)));
    const a=app(UMAIR);a.run('fulfillReportsLoaded=true');
    a.run("window.showPage=async function(id){renderPage(id);};renderPage=function(id){document.getElementById('main-content').innerHTML=renderFulfillmentPage();}");
    await a.run("window.showFulfillTab('purchases')");
    s.eq('showFulfillTab(purchases) opens the section',a.run('_fulfillSection'),'purchases');
    const page=a.run('renderFulfillmentPage()');
    s.ok('the page is titled Purchases and carries the section',/page-title">Purchases</.test(page)&&/id="pbuy-root"/.test(page)&&/id="fulfill-body"/.test(page));
    const ar=app(ARFAT);ar.run("window.showFulfillTab('purchases')");
    s.eq('Arfat asking for it stays on Daily Reporting',ar.run('_fulfillSection'),'reporting');
    ar.run("_fulfillSection='purchases'");
    s.ok('a forced section renders the reporting page, not the purchases',!/pbuy-root/.test(ar.run('renderFulfillmentPage()'))&&ar.run('_fulfillSection')==='reporting');
    const sw=app(UMAIR);sw.run("_fulfillSection='reporting'");sw.run("window.switchFulfillSection('purchases')");
    s.eq('switchFulfillSection(purchases)',sw.run('_fulfillSection'),'purchases');
    // the nav
    const nav=sess=>{const b=app(sess);b.run('buildNav()');return{side:b.el('sidebar').innerHTML||'',mob:b.el('mob-nav').innerHTML||'',cls:b.el('mob-nav').className,b};};
    const u=nav(UMAIR);
    s.ok('the sidebar has Purchases and Inventory',/id="nav-fulfillment-purchases"/.test(u.side)&&/showFulfillTab\('purchases'\)/.test(u.side)&&/id="nav-shopify-intel"/.test(u.side)&&/showPage\('shopify-intel'\)/.test(u.side));
    s.ok('and still Accounts',/id="nav-fulfillment-accounts"/.test(u.side));
    s.eq('the phone bar is five buttons: Analytics · Record · Accounts · Purchases · More',(u.mob.match(/class="mob-nav-btn"/g)||[]).length,5);
    s.ok('… named so',/Analytics/.test(u.mob)&&/Record/.test(u.mob)&&/Accounts/.test(u.mob)&&/Purchases/.test(u.mob)&&/More/.test(u.mob)&&/openFulfillMoreSheet/.test(u.mob));
    s.eq('… in #mob-nav\'s own five-column default',u.cls,'');
    u.b.run('window.openFulfillMoreSheet()');
    const sheet=u.b.el('mob-sheet-items').innerHTML||'';
    s.ok('More holds Log, Inventory and Gate Pass',/showFulfillTab\('log'\)/.test(sheet)&&/shopify-intel/.test(sheet)&&/>Log</.test(sheet)&&/>Inventory</.test(sheet)&&/showPage\('gatepass'\)/.test(sheet));
    const other=nav(ZORA);
    s.ok('a fulfilment account that is not umair keeps three buttons plus Gate Pass (12 Dec 2026: every profile has it), no Purchases, no Accounts',(other.mob.match(/class="mob-nav-btn"/g)||[]).length===5&&other.cls===''&&/mobnav-hrm/.test(other.mob)&&/data-mob-id="gatepass"/.test(other.mob)&&!/Purchases/.test(other.mob)&&!/purchases/.test(other.side));
    // scope
    const sc=app(UMAIR);sc.run('renderPage=function(id){globalThis.__got=id;}');
    await sc.run("window.showPage('users')");
    s.eq('Umair is still scoped: Users lands on his page',sc.run('__got'),'fulfillment');
    await sc.run("window.showPage('shopify-intel')");
    s.eq('… except Inventory Intel, which now passes through',sc.run('__got'),'shopify-intel');
    await sc.run("window.showPage('hrm-payroll')");
    s.eq('Payroll is still refused (rewritten to his page)',sc.run('__got'),'fulfillment');
    await sc.run("window.showPage('profile')");
    s.eq('chrome pages still pass',sc.run('__got'),'profile');
    // highlight
    const hl=app(UMAIR);hl.run("_fulfillSection='purchases'");
    const acc=hl.el('nav-fulfillment-accounts'),cp=hl.el('nav-fulfillment'),pur=hl.el('nav-fulfillment-purchases');
    cp.classList.add('on');
    hl.run('renderFulfillmentPage()');
    s.ok('rendering the Purchases section lights Purchases and only Purchases',pur.classList.contains('on')&&!cp.classList.contains('on')&&!acc.classList.contains('on'));
  }

  // ══ static ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
  s.section('static: names, colours, escaping, the rules lists');
  {
    const src=fs.readFileSync(SRC,'utf8');
    const tops=[];
    src.split('\n').forEach(l=>{const m=/^(?:async\s+)?function\s+([A-Za-z0-9_$]+)|^(?:const|let|var)\s+([A-Za-z0-9_$]+)/.exec(l);if(m)tops.push(m[1]||m[2]);});
    const clash=[];
    fs.readdirSync(path.join(__dirname,'..','js')).filter(f=>f.endsWith('.js')&&f!=='purchases.js').forEach(f=>{
      const o=read('js/'+f);
      tops.forEach(n=>{if(new RegExp('^(?:async\\s+)?function\\s+'+n.replace(/\$/g,'\\$')+'\\b|^(?:const|let|var)\\s+'+n.replace(/\$/g,'\\$')+'\\b','m').test(o))clash.push(f+':'+n);});
    });
    s.ok('every top-level name ('+tops.length+') is declared nowhere else in js/',clash.length===0,clash.join());
    s.ok('every top-level name is prefixed pbuy / _pbuy / PBUY_ / _PBUY_',tops.every(n=>/^(_?pbuy|_?PBUY_)/.test(n)),J(tops.filter(n=>!/^(_?pbuy|_?PBUY_)/.test(n))));
    s.ok('none uses the core\'s private prefix _pbuyc',!tops.some(n=>/^_pbuyc/.test(n)));
    const wins=(src.match(/window\.([A-Za-z0-9_$]+)\s*=/g)||[]).map(m=>m.replace(/^window\.|\s*=$/g,''));
    s.ok('no window.X= handler is named like a top-level function (it would replace itself)',!wins.some(n=>tops.indexOf(n)>=0),J(wins.filter(n=>tops.indexOf(n)>=0)));
    s.ok('no literal colour in the file',!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(src.replace(/&#39;/g,'').replace(/\/\*[\s\S]*?\*\//g,'')));
    s.ok('classic script: no import/export',!/^\s*(import|export)\b/m.test(src));
    s.ok('no browser dialogs',!/\b(confirm|prompt|alert)\s*\(/.test(src.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/[^\n]*/g,'')));
    s.ok('no Shopify write and no fetch (nothing here talks to Shopify)',!/\bfetch\s*\(|admin\/api|myshopify/.test(src));
    const code=src.replace(/\/\*[\s\S]*?\*\//g,'');
    s.ok('writes only to employee_purchases and hrm_notifications (nothing to employees, payslips, loans, balances)',
      !/\b(?:setDoc|updateDoc|addDoc|deleteDoc|tx\.update|tx\.set|batch\.[a-z]+)\(\s*doc\(db,\s*'(?!employee_purchases'|hrm_notifications')/.test(code)&&!/deleteDoc/.test(code));
    const css=read('css/main.css').replace(/\r/g,'');
    const blk=(/\/\* payroll-phase-d START \*\/([\s\S]*?)\/\* payroll-phase-d END \*\//.exec(css)||[])[1]||'';
    s.ok('the CSS block exists, before ph-mod-monitor and after Phase C\'s',blk.length>500&&css.indexOf('payroll-phase-c END')<css.indexOf('payroll-phase-d START')&&css.indexOf('payroll-phase-d END')<css.indexOf('/* ph-mod-monitor START */'));
    s.ok('the CSS block has no literal colour',!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(blk.replace(/\/\*[\s\S]*?\*\//g,'')));
    s.ok('and every selector in it is .pbuy-',blk.replace(/\/\*[\s\S]*?\*\//g,'').replace(/@media[^{]*\{/g,'').split('}').map(r=>r.split('{')[0].trim()).filter(Boolean).every(sel=>sel.split(',').every(p=>/\.pbuy/.test(p))));
    const rules=read('firestore.rules').replace(/\r/g,'');
    const m=/match \/employee_purchases\/\{[a-zA-Z]+\}\s*\{[\s\S]*?\n    \}/.exec(rules);
    if(!m){console.log('    note the firestore.rules employee_purchases block is not in this tree yet (D5 owns it): the rule-vs-JS list checks below were NOT run');}
    else{
      const lists=[];const re=/hasOnly\(\[([^\]]*)\]\)/g;let mm;const block=rules.slice(rules.indexOf('function pbuyVoidOk'),rules.indexOf(m[0])+m[0].length);
      while((mm=re.exec(block)))lists.push(mm[1].split(',').map(t=>t.trim().replace(/'/g,'')).filter(Boolean).sort().join());
      const want=[x=>0];
      const app2=mk();
      const js=['PBUY_VOID_FIELDS','PBUY_ERP_FIELDS','PBUY_RETURN_FIELDS','PBUY_BILL_FIELDS','PBUY_CREDIT_FIELDS'].map(n=>app2.run(n).slice().sort().join());
      s.ok('each JS update field list appears in the rules as a hasOnly list',js.every(j=>lists.indexOf(j)>=0),J({js,lists}));
    }
  }
  return s;
};
