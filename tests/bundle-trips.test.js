/* Printing handoff scans (28 Dec 2026): js/bundle-trips.js (the pure trip logic and its two writers), the QC bundle table's At printing / Late
   states in js/qc-dept.js, and the rules facts that mean no rules change is needed.
   Held: a trip is appended and never overwrites an earlier one; a bundle already out cannot go out again; back then out again is a second trip;
   Late only after the expected-back day; a legacy PO and a PO without printing work get nothing; a refused scan-out writes NOTHING (one
   transaction); old bundles are only ever written when somebody scans; the QC table's expected / received numbers and the total math do not
   move when bundles are out; every new Urdu string is flagged review:true.
   NOT proved here: a real screen (tests/e2e-style browser walk in the build report), real Firestore, the rules engine. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const {suite}=require('./harness');
const ROOT=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const NOW=Date.UTC(2026,11,28,7,0,0);

function world(opts){
  opts=opts||{};
  const store={};   // 'col/id' -> data
  const writes=[];
  const sb={console,Date,Math,JSON,Object,Array,String,Number,isFinite,parseInt,Promise,setTimeout,document:{},navigator:{onLine:true}};
  sb.window=sb;
  sb.db={};
  sb.doc=(db,col,id)=>({col,id,k:col+'/'+id});
  sb.session=opts.session===undefined?{u:'uzaib',name:'Kashif'}:opts.session;
  sb.hrmServerNow=()=>NOW;
  sb.runTransaction=async(db,fn)=>{
    const pend=[];
    const tx={get:async r=>({exists:()=>store[r.k]!==undefined,data:()=>JSON.parse(JSON.stringify(store[r.k]))}),update:(r,d)=>{pend.push([r,d]);}};
    const out=await fn(tx);
    pend.forEach(([r,d])=>{store[r.k]=Object.assign({},store[r.k],JSON.parse(JSON.stringify(d)));writes.push(r.k);});
    return out;
  };
  vm.createContext(sb);
  vm.runInContext(read('js/bundle-trips.js'),sb,{filename:'js/bundle-trips.js'});
  vm.runInContext(read('js/qc-dept.js'),sb,{filename:'js/qc-dept.js'});
  vm.runInContext(read('js/ph-i18n.js'),sb,{filename:'js/ph-i18n.js'});
  return{sb,store,writes};
}
const bundle=(n,po,extra)=>Object.assign({bundleId:'B-000'+n,bundleNumber:n,poId:po||'PO-202',size:'M',units:10},extra||{});
const GOOD={partner:'Asghar Printing',process:'rubber',expectedBack:'2027-01-03',gpNum:'GP-641'};

module.exports=async function(){
  const s=suite('bundle-trips');const o=new Proxy({},{set(_,k,v){s.ok(k,!!v);return true;}});
  const {sb,store,writes}=world();
  const S=sb;
  // ── pure logic ──
  const fresh=bundle(1);
  const p1=S.btSendPatch(fresh,GOOD,{at:NOW,by:'uzaib',jobId:'J1'});
  o['a fresh bundle can go out: one trip n=1, status out']=p1.ok&&p1.patch.vendorTrips.length===1&&p1.patch.vendorTrips[0].n===1&&p1.patch.vendorStatus==='out'&&p1.trip.status==='out';
  o['the trip carries process, partner, outAt, outBy, expectedBack, gpNum, jobId']=(t=>t.process==='rubber'&&t.partner==='Asghar Printing'&&t.outAt===NOW&&t.outBy==='uzaib'&&t.expectedBack==='2027-01-03'&&t.gpNum==='GP-641'&&t.jobId==='J1')(p1.trip);
  const out1=Object.assign({},fresh,p1.patch);
  const dbl=S.btSendPatch(out1,GOOD,{at:NOW,by:'uzaib'});
  o['a bundle already out cannot be sent again']=!dbl.ok&&dbl.code==='already-out';
  const back=S.btBackPatch(out1,{at:NOW+86400000,by:'haris',damagedQty:'2'});
  o['back: latest trip gets backAt/backBy/damagedQty, status back']=back.ok&&back.patch.vendorStatus==='back'&&back.trip.status==='back'&&back.trip.backBy==='haris'&&back.trip.damagedQty===2&&back.patch.vendorTrips.length===1;
  o['back twice is refused']=!S.btBackPatch(Object.assign({},out1,back.patch),{at:NOW,by:'haris'}).ok;
  o['back for a never-scanned bundle is refused']=S.btBackPatch(fresh,{at:NOW,by:'haris'}).code==='not-out';
  o['a bad damaged count is refused']=S.btBackPatch(out1,{at:NOW,by:'haris',damagedQty:'-1'}).code==='damaged'&&S.btBackPatch(out1,{at:NOW,by:'haris',damagedQty:'1.5'}).code==='damaged';
  const again=S.btSendPatch(Object.assign({},out1,back.patch),Object.assign({},GOOD,{process:'puff'}),{at:NOW+2*86400000,by:'uzaib'});
  o['back then out again: a second trip, the first stays whole']=again.ok&&again.patch.vendorTrips.length===2&&again.patch.vendorTrips[1].n===2&&again.patch.vendorTrips[0].status==='back'&&again.patch.vendorTrips[0].backBy==='haris'&&again.patch.vendorStatus==='out';
  o['sending does not change the bundle it was given']=JSON.stringify(fresh)===JSON.stringify(bundle(1));
  o['late: only after the expected day, only while out']=!S.btIsLate(out1,'2027-01-03')&&S.btIsLate(out1,'2027-01-04')&&!S.btIsLate(Object.assign({},out1,back.patch),'2027-02-01')&&!S.btIsLate(fresh,'2027-02-01');
  o['no expected date is never late']=!S.btIsLate(Object.assign({},out1,{vendorTrips:[Object.assign({},p1.trip,{expectedBack:''})]}),'2030-01-01');
  o['PKT day of a time']=S.btPktDay(Date.UTC(2026,11,28,20,0,0))==='2026-12-29';
  const live={flow:2,id:'PO-202',embellishment:{required:true},cutEntry:{committedAt:1}};
  o['eligible: live flow:2 with printing work']=S.btPoEligible(live).ok;
  o['legacy PO (no flow) gets nothing']=S.btPoEligible({id:'PO-1',embellishment:{required:true},cutEntry:{committedAt:1}}).why==='legacy';
  o['live PO without printing work gets nothing']=S.btPoEligible(Object.assign({},live,{embellishment:{required:false}})).why==='no-printing'&&S.btPoEligible(Object.assign({},live,{embellishment:undefined})).why==='no-printing';
  o['a PO not live gets nothing']=S.btPoEligible({flow:2,id:'PO-3',embellishment:{required:true},cutEntry:{}}).why==='not-live';
  o['clean: partner and process are required, bad dates / pass numbers are named']=S.btCleanOut({partner:'',process:'rubber'},'2026-12-28').problems.includes('partner')&&S.btCleanOut({partner:'A',process:''},'2026-12-28').problems.includes('process')&&S.btCleanOut(Object.assign({},GOOD,{expectedBack:'3 Jan'}),'2026-12-28').problems.includes('expectedBack')&&S.btCleanOut(Object.assign({},GOOD,{expectedBack:'2026-12-01'}),'2026-12-28').problems.includes('expectedBackPast')&&S.btCleanOut(Object.assign({},GOOD,{gpNum:'<b>'}),'2026-12-28').problems.includes('gpNum');
  o['clean: expected back and gate pass are optional']=S.btCleanOut({partner:'A',process:'puff'},'2026-12-28').ok;
  o['job summary: sorted unique union, lastOutAt']=(p=>JSON.stringify(p.bundleTripsOut)==='["1","2","3","10"]'&&p.lastOutAt===5)(S.btJobPatch({bundleTripsOut:['10','2']},['3','2','1'],5));
  o['pass choices: only open returnable garment passes for that party']=(c=>c.length===1&&c[0].id==='GP-641')(S.btPassChoices([{id:'GP-641',expectReturn:true,gpType:'garments',dest:'Asghar Printing Works'},{id:'GP-1',expectReturn:false,gpType:'garments',dest:'Asghar'},{id:'GP-2',expectReturn:true,closedAt:1,gpType:'garments',dest:'Asghar'},{id:'GP-3',expectReturn:true,gpType:'garments',dest:'Other'},{id:'GP-4',expectReturn:true,gpType:'fabric',dest:'Asghar'}],'asghar printing'));

  // ── the writers, one transaction each ──
  store['bundles/B-0001']=bundle(1);store['bundles/B-0002']=bundle(2);store['bundles/B-0003']=bundle(3);store['bundles/B-0009']=bundle(9,'PO-999');
  store['printing_jobs/J1']={poNumber:'PO-202',vendorName:'Asghar Printing',updatedAt:'x'};
  const old9=JSON.stringify(store['bundles/B-0009']);
  const r1=await S.btScanOut(Object.assign({poId:'PO-202',bundleKeys:['B-0001','B-0002'],jobId:'J1'},GOOD));
  o['scan out writes both bundles and the job summary']=r1.ok&&r1.sent.join()==='1,2'&&r1.jobWritten&&store['bundles/B-0001'].vendorStatus==='out'&&store['bundles/B-0002'].vendorTrips[0].outAt===NOW&&JSON.stringify(store['printing_jobs/J1'].bundleTripsOut)==='["1","2"]'&&store['printing_jobs/J1'].lastOutAt===NOW;
  o['an untouched bundle has no vendor fields at all']=store['bundles/B-0003'].vendorTrips===undefined&&store['bundles/B-0003'].vendorStatus===undefined;
  o['the job keeps its other fields']=store['printing_jobs/J1'].vendorName==='Asghar Printing'&&store['printing_jobs/J1'].updatedAt==='x';
  const before=JSON.stringify(store),n0=writes.length;
  const r2=await S.btScanOut(Object.assign({poId:'PO-202',bundleKeys:['B-0003','B-0001'],jobId:'J1'},GOOD));
  o['one bundle already out refuses the whole scan and writes NOTHING']=!r2.ok&&r2.code==='already-out'&&JSON.stringify(store)===before&&writes.length===n0;
  const r3=await S.btScanOut(Object.assign({poId:'PO-202',bundleKeys:['B-0009'],jobId:'J1'},GOOD));
  o['a bundle of another PO is refused']=!r3.ok&&r3.code==='mismatch'&&JSON.stringify(store['bundles/B-0009'])===old9;
  const r4=await S.btScanOut(Object.assign({poId:'PO-202',bundleKeys:['B-0003'],jobId:''},GOOD));
  o['no print job: the bundle is still noted, jobWritten false']=r4.ok&&!r4.jobWritten&&store['bundles/B-0003'].vendorStatus==='out'&&JSON.stringify(store['printing_jobs/J1'].bundleTripsOut)==='["1","2"]';
  o['no bundle ticked: refused']=(await S.btScanOut(Object.assign({poId:'PO-202',bundleKeys:[]},GOOD))).code==='none';
  o['a bad partner is refused before any write']=(await S.btScanOut({poId:'PO-202',bundleKeys:['B-0003'],partner:'',process:'rubber'})).code==='invalid';
  S.navigator.onLine=false;
  const off=await S.btScanOut(Object.assign({poId:'PO-202',bundleKeys:['B-0001']},GOOD));
  o['offline: a plain message, nothing written']=!off.ok&&off.code==='offline'&&/Nothing was saved/.test(off.error);
  S.navigator.onLine=true;
  S.session={u:'haris',name:'Haris'};
  o['only cutting (uzaib) scans out']=(await S.btScanOut(Object.assign({poId:'PO-202',bundleKeys:['B-0002']},GOOD))).code==='forbidden';
  const i1=await S.btScanIn({poId:'PO-202',bundleKey:'B-0001',damagedQty:'1'});
  o['scan in: bundle back, trip stamped by Haris, damaged kept as a note']=i1.ok&&store['bundles/B-0001'].vendorStatus==='back'&&store['bundles/B-0001'].vendorTrips[0].backBy==='haris'&&store['bundles/B-0001'].vendorTrips[0].backAt===NOW&&store['bundles/B-0001'].vendorTrips[0].damagedQty===1;
  o['scan in twice: refused, trip unchanged']=await(async()=>{const s=JSON.stringify(store['bundles/B-0001']);const r=await S.btScanIn({poId:'PO-202',bundleKey:'B-0001'});return!r.ok&&r.code==='not-out'&&JSON.stringify(store['bundles/B-0001'])===s;})();
  o['scan in with a bad damaged count writes nothing']=await(async()=>{const s=JSON.stringify(store['bundles/B-0002']);const r=await S.btScanIn({poId:'PO-202',bundleKey:'B-0002',damagedQty:'x'});return!r.ok&&JSON.stringify(store['bundles/B-0002'])===s;})();
  o['scan in on another PO bundle is refused']=(await S.btScanIn({poId:'PO-202',bundleKey:'B-0009'})).code==='mismatch';
  S.session={u:'uzaib',name:'Kashif'};
  const r5=await S.btScanOut(Object.assign({poId:'PO-202',bundleKeys:['B-0001'],jobId:'J1'},GOOD));
  o['a bundle that came back can go out again: two trips on one record']=r5.ok&&store['bundles/B-0001'].vendorTrips.length===2&&store['bundles/B-0001'].vendorTrips[0].status==='back'&&store['bundles/B-0001'].vendorStatus==='out';

  // ── the QC bundle table ──
  const rowsIn=[Object.assign(bundle(1),{fbKey:'B-0001',vendorStatus:'out',vendorTrips:[{n:1,expectedBack:'2026-12-20',status:'out'}]}),
    Object.assign(bundle(2),{fbKey:'B-0002',vendorStatus:'out',vendorTrips:[{n:1,expectedBack:'2027-01-05',status:'out'}]}),
    Object.assign(bundle(3),{fbKey:'B-0003'}),
    Object.assign(bundle(4),{fbKey:'B-0004',vendorStatus:'back',vendorTrips:[{n:1,status:'back'}]})];
  const plain=rowsIn.map(b=>{const c=Object.assign({},b);delete c.vendorStatus;delete c.vendorTrips;return c;});
  const lots=[{status:'live',bundles:[{id:'4',qty:10}],total:10}];
  const t=S.qcdBundleTable(rowsIn,lots,'2026-12-28'),tp=S.qcdBundleTable(plain,lots,'2026-12-28');
  const st=n=>t.rows.find(r=>r.id===String(n)).status;
  o['QC table: out and past its day = Late (yellow), carries the doc key']=st(1).text==='Late'&&st(1).tone==='warn'&&t.rows[0].fbKey==='B-0001'&&t.rows[0].out===true;
  o['QC table: out and inside its day = At printing (grey), not "Not received yet"']=st(2).text==='At printing'&&st(2).tone==='wait';
  o['QC table: a never-scanned bundle still says Not received yet; a back one too until received']=st(3).text==='Not received yet'&&!t.rows[2].out&&st(4).text==='Received';
  o['QC table: expected and received numbers are identical with and without vendor fields']=JSON.stringify(t.rows.map(r=>[r.id,r.exp,r.recv,r.gap]))===JSON.stringify(tp.rows.map(r=>[r.id,r.exp,r.recv,r.gap]))&&t.loose===tp.loose&&JSON.stringify(t.unknown)===JSON.stringify(tp.unknown);
  const sm=S.btOutSummary(rowsIn,'2026-12-28');
  o['still-at-printing summary: 2 bundles, 20 pcs, 1 late']=sm.bundles===2&&sm.pcs===20&&sm.late===1;
  const cm=read('js/qc-dept.js'),fn=cm.slice(cm.indexOf('function qcdCloseMath'),cm.indexOf('function',cm.indexOf('function qcdCloseMath')+10));
  o['the total math (qcdCloseMath) does not read any vendor field']=fn.length>50&&!/bt[A-Z]|vendor/.test(fn);
  o['the 2% tolerance helper was not touched by this change']=!/vendor|btStatus/.test(read('js/ph-core.js'));

  // ── i18n and rules facts ──
  const strs=vm.runInContext('PH_I18N_STR',sb),keys=Object.keys(strs).filter(k=>k.indexOf('bt.')===0);
  const used=[...read('js/bundle-trips.js').matchAll(/'(bt\.[a-z_]+)'/g)].map(m=>m[1]).filter((k,i,a)=>a.indexOf(k)===i&&!/bt\.p_$/.test(k));
  o['every bt.* key used exists, with English and Urdu']=used.every(k=>strs[k]&&strs[k].en&&strs[k].ur);
  o['every new Urdu string is flagged review:true']=keys.length>=25&&keys.every(k=>strs[k].review===true);
  o['every process has a label key']=vm.runInContext('BT_PROCESSES',sb).every(p=>strs['bt.p_'+p[0]]);
  const rules=read('firestore.rules');
  o['rules: bundles and printing_jobs are plain signedIn writes (no field list, no role check): no rules change']=/match \/bundles\/\{doc\}\s*\{ allow read: if isQaRead\(\) \|\| signedIn\(\); allow write: if signedIn\(\); \}/.test(rules)&&/match \/printing_jobs\/\{doc\}\s*\{ allow read: if isQaRead\(\) \|\| signedIn\(\); allow write: if signedIn\(\); \}/.test(rules);
  o['no gatepasses write anywhere in the module']=!/gatepasses/.test(read('js/bundle-trips.js').replace(/\/\*[\s\S]*?\*\//g,''));
  o['the module is in index.html and the precache']=/bundle-trips\.js/.test(read('index.html'))&&/'\/js\/bundle-trips\.js'/.test(read('sw.js'));
  return s;
};
