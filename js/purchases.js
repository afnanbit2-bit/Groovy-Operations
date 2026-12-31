/* Groovy Operations — purchases.js (Dec 2026, Phase D, D2)
   Employee purchases: the screens, the writers and the mark-paid extension. The decisions are in js/purchases-core.js (pure); this file
   reads and writes Firestore and paints. Plain classic script, no import/export. Everything is prefixed `pbuy` / `_pbuy` / `PBUY_`
   (top-level names are shared by every classic script; js/purchases-core.js keeps `_pbuyc…` for its own private helpers, so none of
   those names is used here). Cross-file calls are typeof-guarded at CALL time; a missing core fails CLOSED (nothing is written).

   WHAT IT IS. A SECTION of the fulfilment page (Courier Performance ▸ Purchases), the Accounts precedent (js/warehouse-sales.js): Umair
   (the warehouse manager), Mustafa and the owners record what an employee buys at the staff price. Three sub-tabs: Record · Recent ·
   ERP stock. The audience is by USERNAME and fails closed with no session; Arfat (a manager) is NOT in it.

   WRITERS (none throws; each resolves {ok,code,text,…}). EVERY money decision is made from a SERVER read taken at the moment of the
   write (never the page's list, never an offline-cache answer — that is 'unread' and nothing is written):
     pbuyRecord(input)          create employee_purchases/{id}: ONE setDoc of exactly PBUY_CREATE_FIELDS (js/purchases-core.js). The
                                employee comes from staff_directory/{id}, the discount from hrm_discounts/current, the price from
                                shopify_products/{variantId}, all re-read from the server; the rules re-check every one of them.
     pbuyVoid(id,reason)        owners only. One transaction: reads the purchase, writes the void fields; a purchase voided after it was
                                BILLED opens a credit (creditOpen true, creditAmount = finalPrice) that a later payslip applies.
     pbuyErpConfirm(id)         Umair and the owners: erpStockDone true (one transaction, from the live document).
     pbuyErpReturn(id)          a voided purchase whose stock had already been deducted: erpReturnDone true.
   MARK PAID (js/hrm.js, Phase D's registry): PBUY_TX_EXT is registered with payTxRegister. Inside the mark-paid transaction it re-reads
   every itemised purchase and every credit of the payslip and REFUSES ('purchases-changed', nothing written) when one was voided,
   billed or changed since the payslip was made; otherwise it bills them (status 'billed', billedOnPayslip, billedAt) and applies the
   credits (creditOpen false, creditSlipId, creditAppliedAt) in the SAME commit as the slip turning paid.
   The payslip's save reads the person's purchases through _pbuyFetchFor(empId) (a SERVER read; a failed or offline-cache answer
   throws an Error with code 'unread').

   Nothing in this file writes to Shopify, to employees, to payslips, to loans or to any balance. */

// ── audience ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// By USERNAME (never a role): Arfat holds the manager role and gets none of this. Mirrors firestore.rules (isFulfil / owners / isMustafa).
const _PBUY_USERS=['afnan','ammar','mustafa','umair'];
const _PBUY_VOID_USERS=['afnan','ammar'];           // owners: void
const _PBUY_ERP_USERS=['afnan','ammar','umair'];    // the ERP confirmation (not Mustafa: decision D13)
const _PBUY_ID_RE=/^EP-[0-9]{8}-[A-Za-z0-9]{8}$/;
const _PBUY_EMP_RE=/^[A-Za-z0-9_-]{1,64}$/;
const _PBUY_VAR_RE=/^[0-9]{1,24}$/;
const PBUY_READ_MS=20000;
const PBUY_WRITE_MS=25000;
const PBUY_LIST_CAP=2000;
const PBUY_VOID_REASON_MAX=300;
const PBUY_EXT_ID='purchases';
// The fields each later update may change (held equal to firestore.rules' pbuyChanged lists by a test).
const PBUY_VOID_FIELDS=['status','voidReason','voidedBy','voidedByName','voidedAt','voidedFrom','creditAmount','creditOpen','creditSlipId'];
const PBUY_ERP_FIELDS=['erpStockDone','erpDoneAt','erpDoneBy'];
const PBUY_RETURN_FIELDS=['erpReturnDone','erpReturnAt','erpReturnBy'];
const PBUY_BILL_FIELDS=['status','billedOnPayslip','billedAt'];
const PBUY_CREDIT_FIELDS=['creditOpen','creditSlipId','creditAppliedAt'];

function _pbuySess(){return (typeof session!=='undefined'&&session)?session:null;}
function _pbuyU(){const s=_pbuySess();return s&&typeof s.u==='string'?s.u:'';}
function pbuyCanSee(){return _PBUY_USERS.indexOf(_pbuyU())>=0||gvHasRole('own','opm','ffl');}
/** View only (28 Dec 2026): the QA harness LOOKS at Purchases (qaCanLook, js/shared.js); recording and voiding still ask pbuyCanSee() and are refused. */
function pbuyCanLook(){return pbuyCanSee()||(typeof qaCanLook==='function'&&qaCanLook());}
function pbuyCanVoid(){return _PBUY_VOID_USERS.indexOf(_pbuyU())>=0||gvHasRole('own');}
function pbuyCanErp(){return _PBUY_ERP_USERS.indexOf(_pbuyU())>=0||gvHasRole('own','ffl');}
function _pbuyIsOwner(){return _PBUY_VOID_USERS.indexOf(_pbuyU())>=0||gvHasRole('own');}

// ── small helpers ────────────────────────────────────────────────────────────────────────────────────────────────────────
function _pbuyEsc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');}
function _pbuyRs(n){const v=Math.round(Number(n)||0);return (v<0?'−':'')+'Rs '+Math.abs(v).toLocaleString('en-US');}
function _pbuyPktDay(ms){return new Date((typeof ms==='number'?ms:Date.now())+5*3600000).toISOString().slice(0,10);}
function _pbuyFmtDay(d){
  if(typeof d!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d))return String(d||'');
  const t=new Date(d+'T00:00:00Z');if(isNaN(t))return d;
  return t.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
}
function _pbuyMs(v){
  if(typeof v==='number'&&isFinite(v))return v;
  if(v&&typeof v.toMillis==='function'){try{return v.toMillis();}catch(_){return null;}}
  return null;
}
function _pbuyOffline(){return typeof navigator!=='undefined'&&navigator&&navigator.onLine===false;}
function _pbuyRace(p,ms){let t;return Promise.race([p,new Promise((_,rj)=>{t=setTimeout(()=>rj({code:'timeout',message:'timeout'}),ms);})]).then(v=>{clearTimeout(t);return v;},e=>{clearTimeout(t);throw e;});}
function _pbuyErr(code,message,short){const e=new Error(message);e.code=code;if(short)e.short=short;return e;}
function _pbuyHaveCore(){
  return typeof pbuyBuildRecord==='function'&&typeof pbuyRecordProblems==='function'&&typeof pbuyPricing==='function'&&typeof pbuyStock==='function'&&
    typeof pbuySearch==='function'&&typeof pbuyErpLists==='function'&&typeof pbuySnapDay==='function'&&typeof PBUY_CREATE_FIELDS!=='undefined';
}
function _pbuyErrText(col,e){
  const code=e&&(e.code||'');const msg=String((e&&e.message)||e||'');
  if(/permission/i.test(code+msg))return col+': could not be read or written — republish firestore.rules from the repo file (the Phase D block), then retry.';
  if(/quota|resource-exhausted/i.test(code+msg))return col+': the Firestore read quota is used up — retry later.';
  if(code==='timeout')return col+': the read did not finish in time — check the connection and retry.';
  return col+': failed ('+(msg||code||'unknown')+').';
}
// A server read of ONE document: {ok:true,exists,data} or {ok:false}. An offline-cache answer, a throw and a missing `metadata` are ALL "not read".
async function _pbuyServerDoc(col,id){
  let s;
  try{s=await _pbuyRace(getDoc(doc(db,col,id)),PBUY_READ_MS);}catch(e){return{ok:false,err:e};}
  if(!s||!s.metadata||s.metadata.fromCache!==false)return{ok:false,err:{code:'cache',message:'offline copy'}};
  return s.exists()?{ok:true,exists:true,data:s.data()}:{ok:true,exists:false,data:null};
}
function _pbuyNewId(now){
  const day=_pbuyPktDay(now).replace(/-/g,'');
  const A='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let r='';
  try{
    if(typeof crypto!=='undefined'&&crypto&&typeof crypto.getRandomValues==='function'){
      const b=new Uint8Array(8);crypto.getRandomValues(b);
      for(let i=0;i<8;i++)r+=A.charAt(b[i]%A.length);
    }
  }catch(_){r='';}
  while(r.length<8)r+=A.charAt(Math.floor(Math.random()*A.length));
  return 'EP-'+day+'-'+r;
}

// ── state ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
let _pbuy={
  tab:'record',
  prod:{state:'idle',rows:null,err:'',at:0},       // shopify_products where status == 'active'
  snap:{state:'idle',doc:null,day:'',err:''},        // the latest inventory snapshot (state: idle | loading | ok | none | error)
  dir:{state:'idle',rows:null,err:'',fromCache:false}, // staff_directory (fromCache: only an offline copy answered, so the list may be incomplete)
  ladder:{state:'idle',ladder:null,err:''},          // hrm_discounts/current
  list:{state:'idle',rows:[],err:'',truncated:false,fromCache:false,at:0},
  form:null,hits:[],ehits:[],   // ehits is no longer read: the employee list is derived at every paint (a list cached while the directory was still loading read 'Nobody matches')
  open:{empId:'',n:null,state:'idle'},                // how many open lines the chosen person already has (the cap warning; never blocks)
  filt:{person:'',status:'all',from:'',to:''},
  voidId:'',voidReason:'',busy:'',msg:null,
  loading:{},bellDay:''
};
function _pbuyNewForm(){return{id:_pbuyNewId(Date.now()),variantId:'',pickPrice:null,q:'',qty:'1',empId:'',empQ:'',date:_pbuyPktDay(Date.now()),note:''};}
function _pbuyForm(){if(!_pbuy.form)_pbuy.form=_pbuyNewForm();return _pbuy.form;}

// ── loaders (none can reject) ────────────────────────────────────────────────────────────────────────────────────────────
function _pbuyOnce(key,fn){
  if(_pbuy.loading[key])return _pbuy.loading[key];
  const p=(async()=>{try{await fn();}catch(e){try{console.warn('[purchases] load failed',key,e);}catch(_){}}_pbuy.loading[key]=null;_pbuyRepaint();})();
  _pbuy.loading[key]=p;
  return p;
}
function pbuyLoadProducts(force){
  if(!force&&(_pbuy.prod.state==='ok'||_pbuy.prod.state==='loading'))return Promise.resolve();
  _pbuy.prod.state='loading';
  return _pbuyOnce('prod',async()=>{
    try{
      const snap=await _pbuyRace(getDocs(query(collection(db,'shopify_products'),where('status','==','active'))),PBUY_READ_MS*2);
      const rows=[];snap.docs.forEach(d=>{const x=d.data();if(x&&typeof x==='object')rows.push(Object.assign({},x,{id:d.id,_id:d.id}));});
      _pbuy.prod={state:'ok',rows,err:'',at:Date.now()};
    }catch(e){_pbuy.prod={state:'error',rows:null,err:_pbuyErrText('shopify_products',e),at:0};}
  });
}
function pbuyLoadDirectory(force){
  if(!force&&(_pbuy.dir.state==='ok'||_pbuy.dir.state==='loading'))return Promise.resolve();
  _pbuy.dir.state='loading';
  return _pbuyOnce('dir',async()=>{
    try{
      const snap=await _pbuyRace(getDocs(collection(db,'staff_directory')),PBUY_READ_MS);
      const rows=[];snap.docs.forEach(d=>{const x=d.data();if(x&&typeof x==='object')rows.push(Object.assign({},x,{employeeId:String(x.employeeId||d.id),_id:d.id}));});
      _pbuy.dir={state:'ok',rows,err:'',fromCache:!!(snap&&snap.metadata&&snap.metadata.fromCache)};
    }catch(e){_pbuy.dir={state:'error',rows:null,err:_pbuyErrText('staff_directory',e)};}
  });
}
function pbuyLoadLadder(force){
  if(!force&&(_pbuy.ladder.state==='ok'||_pbuy.ladder.state==='loading'))return Promise.resolve();
  _pbuy.ladder.state='loading';
  return _pbuyOnce('ladder',async()=>{
    const r=await _pbuyServerDoc('hrm_discounts','current');
    if(!r.ok)_pbuy.ladder={state:'error',ladder:null,err:_pbuyErrText('hrm_discounts/current',r.err)};
    else if(!r.exists||!r.data||!r.data.ladder||typeof r.data.ladder!=='object')_pbuy.ladder={state:'none',ladder:null,err:'The staff discount ladder has not been published yet — an owner publishes it from Policy.'};
    else _pbuy.ladder={state:'ok',ladder:r.data.ladder,err:''};
  });
}
// Today's snapshot, else yesterday's. A failed read is 'error' (shown as "stock could not be read"), never "out of stock".
function pbuyLoadSnapshot(force){
  if(!force&&(_pbuy.snap.state==='ok'||_pbuy.snap.state==='none'||_pbuy.snap.state==='loading'))return Promise.resolve();
  _pbuy.snap.state='loading';
  return _pbuyOnce('snap',async()=>{
    try{
      const sd=typeof pbuySnapDay==='function'?pbuySnapDay(Date.now()):null;
      if(!sd)throw new Error('no usable clock');
      let day=sd.today,r=await _pbuyServerDoc('shopify_inventory_snapshots',day);
      if(!r.ok)throw r.err||new Error('not read');
      if(!r.exists){day=sd.yesterday;r=await _pbuyServerDoc('shopify_inventory_snapshots',day);if(!r.ok)throw r.err||new Error('not read');}
      _pbuy.snap=r.exists?{state:'ok',doc:Object.assign({},r.data,{_id:day}),day,err:''}:{state:'none',doc:null,day:'',err:'No stock snapshot exists for today or yesterday.'};
    }catch(e){_pbuy.snap={state:'error',doc:null,day:'',err:_pbuyErrText('shopify_inventory_snapshots',e)};}
  });
}
function pbuyLoadList(force){
  if(!force&&_pbuy.list.state==='loading')return Promise.resolve();
  _pbuy.list.state='loading';
  return _pbuyOnce('list',async()=>{
    try{
      const snap=await _pbuyRace(getDocs(query(collection(db,'employee_purchases'),orderBy('createdAt','desc'),limit(PBUY_LIST_CAP))),PBUY_READ_MS*2);
      const rows=[];snap.docs.forEach(d=>{const x=d.data();if(x&&typeof x==='object')rows.push(Object.assign({},x,{_id:d.id}));});
      _pbuy.list={state:'ok',rows,err:'',truncated:rows.length>=PBUY_LIST_CAP,fromCache:!!(snap.metadata&&snap.metadata.fromCache),at:Date.now()};
    }catch(e){_pbuy.list={state:'error',rows:[],err:_pbuyErrText('employee_purchases',e),truncated:false,fromCache:false,at:0};}
    try{if(_pbuy.list.state==='ok'&&_pbuyIsOwner())pbuyRaiseOverdueBell();}catch(_){}
  });
}
function pbuyReloadAll(){
  pbuyLoadList(true);
  if(_pbuy.tab==='record'){pbuyLoadProducts(true);pbuyLoadDirectory(true);pbuyLoadLadder(true);pbuyLoadSnapshot(true);}
  else if(_pbuyIsOwner())pbuyLoadDirectory(true);
}
// What the open tab needs, read when the section opens (the list again when it is older than a minute).
function _pbuyEnsure(){
  if(_pbuy.list.state==='idle'||(_pbuy.list.state!=='loading'&&Date.now()-_pbuy.list.at>60000))pbuyLoadList(true);
  if(_pbuy.tab==='record'){pbuyLoadProducts(false);pbuyLoadDirectory(false);pbuyLoadLadder(false);pbuyLoadSnapshot(false);}
  else if(_pbuyIsOwner())pbuyLoadDirectory(false);
}

// The purchases of ONE employee as the SERVER has them now: one single-field query. This is what a payslip's save and its approval read
// (never a page's list: a failed or slow load looks exactly like "no purchases"). Throws an Error with code 'unread' for a failed read
// or an offline-cache answer — the caller writes nothing.
async function _pbuyFetchFor(empId){
  if(typeof empId!=='string'||!_PBUY_EMP_RE.test(empId))throw _pbuyErr('unread',"This payslip has no employee, so the person's purchases could not be read — nothing was changed.");
  let snap;
  try{snap=await getDocs(query(collection(db,'employee_purchases'),where('employeeId','==',empId)));}
  catch(e){throw _pbuyErr('unread',"Could not read this person's purchases ("+((e&&e.message)||'read failed')+') — nothing was changed.');}
  if(!snap||!snap.metadata||snap.metadata.fromCache!==false)throw _pbuyErr('unread',"Could not read this person's purchases (offline?) — nothing was changed. Try again once you're connected.");
  return snap.docs.map(d=>({...d.data(),_id:d.id}));
}
async function pbuyFetchFor(empId){return _pbuyFetchFor(empId);}

// ── pure builders of the update patches (the exact field sets the rules allow) ───────────────────────────────────────────
function pbuyVoidPatch(rec,reason,user,userName,now){
  const billed=!!rec&&rec.status==='billed';
  return{status:'void',voidReason:String(reason),voidedBy:String(user),voidedByName:String(userName||'').slice(0,60),voidedAt:now,voidedFrom:rec.status,
    creditAmount:billed?rec.finalPrice:0,creditOpen:billed&&rec.finalPrice>0,creditSlipId:''};   // a FREE purchase (finalPrice 0) opens no credit: nothing to apply (the rules allow it)
}
function pbuyErpPatch(user,now){return{erpStockDone:true,erpDoneAt:now,erpDoneBy:String(user)};}
function pbuyReturnPatch(user,now){return{erpReturnDone:true,erpReturnAt:now,erpReturnBy:String(user)};}
function pbuyBillPatch(slipId,now){return{status:'billed',billedOnPayslip:String(slipId),billedAt:now};}
function pbuyCreditPatch(slipId,now){return{creditOpen:false,creditSlipId:String(slipId),creditAppliedAt:now};}

// ── the writers ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const _PBUY_MSG={
  forbidden:'Employee purchases are for the warehouse manager, Mustafa and the owners.',
  nocore:'The purchases module did not load completely — reload the page. Nothing was saved.',
  offline:'No connection. A purchase needs one — nothing was saved.',
  busy:'Still saving the last one — wait a moment.',
  unread:'Something needed for this purchase could not be read from the server (offline copy or a failed read) — nothing was saved. Try again.',
  'price-changed':'The price or the discount changed a moment ago — check the new figures and press Record again. Nothing was saved.',
  exists:'That purchase id already exists with different details — nothing was saved. Reload the form and try again.',
  permission:'The server refused this purchase. If the price, the grade or the discount changed a moment ago, press Record again; otherwise firestore.rules may not be published yet. Nothing was saved.',
  timeout:'The save did not finish in time. It may still arrive — check Recent before recording it again.',
  failed:'The purchase could not be saved. Nothing was recorded.'
};
function _pbuyRes(code,text,extra){return Object.assign({ok:false,code,text:text||_PBUY_MSG[code]||code},extra||{});}
function _pbuyIsPermission(e){return /permission|insufficient/i.test(String((e&&e.code)||'')+' '+String((e&&e.message)||''));}

/* input: {id, employeeId, variantId, qty (whole number or numeric string), date, note, expect:{unitPrice,discountPct} (what the form showed)}.
   Resolves {ok:true,id,record,already?} or {ok:false,code,text,…}. */
async function pbuyRecord(input){
  if(!pbuyCanSee())return _pbuyRes('forbidden');
  if(!_pbuyHaveCore())return _pbuyRes('nocore');
  if(_pbuy.busy)return _pbuyRes('busy');
  if(_pbuyOffline())return _pbuyRes('offline');
  const i=(input&&typeof input==='object')?input:{};
  const id=typeof i.id==='string'?i.id:'';
  if(!_PBUY_ID_RE.test(id))return _pbuyRes('failed','This form has no valid purchase id — reload the page.');
  const qty=typeof i.qty==='number'?i.qty:(typeof i.qty==='string'&&/^[0-9]{1,3}$/.test(i.qty.trim())?Number(i.qty.trim()):NaN);
  _pbuy.busy='record';
  try{
    const empId=typeof i.employeeId==='string'&&_PBUY_EMP_RE.test(i.employeeId)?i.employeeId:'';
    const varId=typeof i.variantId==='string'&&_PBUY_VAR_RE.test(i.variantId)?i.variantId:'';
    // every read from the SERVER, at once
    const [eR,lR,pR]=await Promise.all([
      empId?_pbuyServerDoc('staff_directory',empId):Promise.resolve({ok:true,exists:false}),
      _pbuyServerDoc('hrm_discounts','current'),
      varId?_pbuyServerDoc('shopify_products',varId):Promise.resolve({ok:true,exists:false})
    ]);
    const employee=!eR.ok?undefined:(eR.exists?eR.data:null);
    const ladder=!lR.ok?undefined:(lR.exists&&lR.data&&lR.data.ladder!==undefined?lR.data.ladder:null);
    const product=!pR.ok?undefined:(pR.exists?pR.data:null);
    const now=Date.now();
    const pin={employeeId:empId,employee,ladder,variantId:varId,product,qty,date:i.date,note:i.note===undefined||i.note===null?'':i.note};
    // a product that is not 'active' is not for sale; refused with the same words as a missing one
    if(product&&typeof product==='object'&&product.status!=='active')pin.product=null;
    const problems=pbuyRecordProblems(pin,{nowMs:now});
    if(problems.length){
      const p=problems[0];
      return _pbuyRes(p.code,p.text,{problems});
    }
    // stock: warn only (the snapshot comes from this page's own read; a failed one is 'unread', never 0)
    if(_pbuy.snap.state==='idle'||_pbuy.snap.state==='error')await pbuyLoadSnapshot(true);
    const snapDoc=(_pbuy.snap.state==='ok'&&_pbuy.snap.doc)?_pbuy.snap.doc:(_pbuy.snap.state==='none'?{}:null);
    const stock=pbuyStock(snapDoc,product.inventory_item_id,now);
    const u=_pbuyU(),s=_pbuySess();
    const rec=pbuyBuildRecord(Object.assign({},pin,{enteredBy:u,enteredByName:(s&&s.name)||u,stock}),{nowMs:now});
    if(!rec)return _pbuyRes('failed','The purchase could not be worked out from what was read — nothing was saved.');
    // what the form showed must still be true
    const ex=i.expect;
    if(ex&&typeof ex==='object'&&(ex.unitPrice!==rec.unitPrice||ex.discountPct!==rec.discountPct)){
      const row=(_pbuy.prod.rows||[]).find(r=>r.id===varId);if(row&&typeof product.price==='number')row.price=product.price;
      return _pbuyRes('price-changed',null,{current:{unitPrice:rec.unitPrice,discountPct:rec.discountPct,finalPrice:rec.finalPrice}});
    }
    const ref=doc(db,'employee_purchases',id);
    try{
      await _pbuyRace(setDoc(ref,rec),PBUY_WRITE_MS);
    }catch(e){
      if(e&&e.code==='timeout')return _pbuyRes('timeout');
      // A double press writes the same id twice: the second is an UPDATE no clause allows. If the document is already there with these
      // details, the first press worked.
      const ex2=await _pbuyServerDoc('employee_purchases',id);
      if(ex2.ok&&ex2.exists){
        const d=ex2.data||{};
        const same=d.employeeId===rec.employeeId&&d.variantId===rec.variantId&&d.qty===rec.qty&&d.date===rec.date&&d.enteredBy===u;
        if(same){_pbuyRemember(Object.assign({},d,{_id:id}));return{ok:true,id,record:d,already:true,text:'Already saved.'};}
        return _pbuyRes('exists');
      }
      return _pbuyIsPermission(e)?_pbuyRes('permission'):_pbuyRes('failed',_PBUY_MSG.failed+' ('+String((e&&e.message)||'error').slice(0,120)+')');
    }
    _pbuyRemember(Object.assign({},rec,{_id:id}));
    try{if(typeof logActivity==='function')logActivity('Employee purchase recorded',id+' · '+rec.sku+' × '+rec.qty);}catch(_){}
    return{ok:true,id,record:rec};
  }catch(e){
    return _pbuyRes('failed',_PBUY_MSG.failed+' ('+String((e&&e.message)||'error').slice(0,120)+')');
  }finally{_pbuy.busy='';}
}
/* The printed bill (print type 'employee-purchase-bill', js/print-engine.js). Everything on it is STORED: js/purchases-core.js pbuyBillData
   reads the purchase document and refuses (null) a record whose money does not follow from its own price, quantity and percent. Called
   automatically once pbuyRecord succeeds and by each row's Bill button. `src` is a purchase id (found in the loaded list) or a record.
   Resolves {ok,id?,text?}; never throws, and a print failure never touches the saved purchase. */
async function _pbuyBillPrint(src){
  if(!pbuyCanSee())return{ok:false,text:'Not allowed.'};
  let rec=null;
  if(typeof src==='string')rec=(_pbuy.list.rows||[]).find(r=>String(r._id)===src)||null;
  else if(src&&typeof src==='object')rec=src;
  const say=t=>{try{if(typeof showToast==='function')showToast(t);}catch(_){}};
  if(!rec){say('That purchase is not loaded, so no bill was made.');return{ok:false,text:'not-loaded'};}
  if(typeof pbuyBillData!=='function'||typeof window.printDocument!=='function'){say('The bill printer is not ready, retry in a moment.');return{ok:false,text:'not-ready'};}
  const data=pbuyBillData(rec);
  if(!data){say('This purchase has figures that do not add up, so no bill was made.');return{ok:false,text:'bad-record'};}
  try{
    if(await window.printDocument({type:'employee-purchase-bill',filename:'Purchase-Bill-'+data.billNumber+'.pdf',data:data})===false)return{ok:false,text:'print-failed'};
    return{ok:true,id:data.billNumber};
  }catch(e){say('The bill could not be made.');return{ok:false,text:'print-failed'};}
}
window.pbuyPrintBill=_pbuyBillPrint;
function _pbuyRemember(row){
  const rows=_pbuy.list.rows||[];
  const k=rows.findIndex(r=>r._id===row._id);
  if(k>=0)rows[k]=Object.assign({},rows[k],row);else rows.unshift(row);
  _pbuy.list.rows=rows;
}

// One transaction over one purchase: read it, let `decide(rec)` refuse or return the patch, write the patch. Never throws.
async function _pbuyTxPatch(id,gate,decide){
  if(!gate())return _pbuyRes('forbidden');
  if(typeof id!=='string'||!_PBUY_ID_RE.test(id))return _pbuyRes('failed','That is not a purchase id.');
  if(_pbuyOffline())return _pbuyRes('offline');
  if(_pbuy.busy)return _pbuyRes('busy');
  _pbuy.busy='tx';
  try{
    const ref=doc(db,'employee_purchases',id);
    let out=null;
    try{
      await _pbuyRace(runTransaction(hdb,async tx=>{
        const s=await tx.get(ref);
        if(!s.exists())throw _pbuyErr('missing','That purchase no longer exists. Reload the page.');
        const rec=s.data();
        const d=decide(rec);       // throws an Error with a code to refuse
        tx.update(ref,d.patch);
        out={patch:d.patch,rec,note:d.note};
      }),PBUY_WRITE_MS);
    }catch(e){
      if(e&&e.code==='timeout')return _pbuyRes('timeout');
      if(e&&e.code&&e.message&&/^(missing|already-void|already-done|not-void|not-erp|already-returned|invalid)$/.test(e.code))return _pbuyRes(e.code,e.message);
      return _pbuyIsPermission(e)?_pbuyRes('permission','The server refused this change (rules not published yet, or the purchase changed). Nothing was changed.'):_pbuyRes('failed','The change could not be saved ('+String((e&&e.message)||'error').slice(0,120)+'). Nothing was changed.');
    }
    if(out)_pbuyRemember(Object.assign({},out.rec,out.patch,{_id:id}));
    return{ok:true,id,patch:out&&out.patch,note:out&&out.note};
  }finally{_pbuy.busy='';}
}
async function pbuyVoid(id,reason){
  if(!pbuyCanVoid())return _pbuyRes('forbidden');
  const why=typeof reason==='string'?reason.trim():'';
  if(!why||why.length>PBUY_VOID_REASON_MAX)return _pbuyRes('invalid','Give a reason (1 to '+PBUY_VOID_REASON_MAX+' characters).');
  const s=_pbuySess(),now=Date.now();
  const r=await _pbuyTxPatch(id,pbuyCanVoid,rec=>{
    if(rec.status==='void')throw _pbuyErr('already-void','That purchase is already void.');
    if(rec.status!=='recorded'&&rec.status!=='billed')throw _pbuyErr('invalid','That purchase cannot be voided.');
    if(rec.status==='billed'&&!(Number.isSafeInteger(rec.finalPrice)&&rec.finalPrice>=0))throw _pbuyErr('invalid','That purchase has no valid final price, so no credit can be worked out.');
    return{patch:pbuyVoidPatch(rec,why,_pbuyU(),(s&&s.name)||_pbuyU(),now),note:rec.status==='billed'?'billed':'recorded'};
  });
  if(r.ok){try{if(typeof logActivity==='function')logActivity('Employee purchase voided',id+' · '+r.note);}catch(_){}}
  return r;
}
async function pbuyErpConfirm(id){
  const now=Date.now();
  return _pbuyTxPatch(id,pbuyCanErp,rec=>{
    if(rec.status==='void')throw _pbuyErr('already-void','That purchase was voided — there is nothing to deduct.');
    if(rec.erpStockDone===true)throw _pbuyErr('already-done','That purchase is already confirmed in the ERP.');
    return{patch:pbuyErpPatch(_pbuyU(),now)};
  });
}
async function pbuyErpReturn(id){
  const now=Date.now();
  return _pbuyTxPatch(id,pbuyCanErp,rec=>{
    if(rec.status!=='void')throw _pbuyErr('not-void','That purchase is not voided.');
    if(rec.erpStockDone!==true)throw _pbuyErr('not-erp','That purchase was never deducted in the ERP, so there is nothing to put back.');
    if(rec.erpReturnDone===true)throw _pbuyErr('already-returned','That stock is already put back in the ERP.');
    return{patch:pbuyReturnPatch(_pbuyU(),now)};
  });
}

// ── the mark-paid extension (registered on js/hrm.js' PAY_TX_EXT) ────────────────────────────────────────────────────────
/* Contract (js/hrm.js payTxRegister): {id, wants(live)->bool, preIds(live)->{collection:[ids]}, check(live,snaps,ctx)->null|{code,message,short},
   writes(tx,live,snaps,ctx)->[{coll,id,patch}], after(writes,ctx)}. ctx = {slipId,empId,period,now,paidOn,emp,mem}. snaps[collection][id] is the
   document snapshot read inside the transaction (or its data); a missing one REFUSES. js/hrm.js applies the writes in the same commit as
   the slip turning paid, and refuses ('extension-missing') a slip that lists purchases when nothing registered here wants it. */
function _pbuyList(v){return Array.isArray(v)?v:[];}
function _pbuyIdsOf(live){
  const p=_pbuyList(live&&live.purchaseIds),c=_pbuyList(live&&live.creditIds);
  const all=[];p.concat(c).forEach(x=>{if(typeof x==='string'&&all.indexOf(x)<0)all.push(x);});
  return all;
}
function _pbuySnapData(snaps,coll,id){
  let s;
  if(snaps){
    if(snaps instanceof Map)s=snaps.get(coll+'/'+id);
    else if(snaps[coll]!==undefined&&snaps[coll]!==null)s=(snaps[coll] instanceof Map)?snaps[coll].get(id):snaps[coll][id];
    else s=snaps[coll+'/'+id];
  }
  if(s&&typeof s.exists==='function')return s.exists()?s.data():null;
  return(s&&typeof s==='object')?s:null;
}
const PBUY_CHANGED={code:'purchases-changed',
  message:'A purchase on this payslip was voided, billed or changed since it was made — set it back to a draft, recalculate and approve again. Nothing was paid.',
  short:'a purchase on this payslip changed — recalculate it'};
function _pbuyChanged(why){return Object.assign({},PBUY_CHANGED,why?{why}:{});}
function _pbuyIsInt(n){return typeof n==='number'&&Number.isSafeInteger(n);}
const PBUY_TX_EXT={
  id:PBUY_EXT_ID,
  wants(live){return !!live&&typeof live==='object'&&(_pbuyList(live.purchaseIds).length>0||_pbuyList(live.creditIds).length>0);},
  preIds(live){
    const ids=_pbuyIdsOf(live).filter(x=>_PBUY_ID_RE.test(x));
    return ids.length?{employee_purchases:ids}:{};
  },
  check(live,snaps,ctx){
    if(!PBUY_TX_EXT.wants(live))return null;
    const slipId=ctx&&typeof ctx.slipId==='string'?ctx.slipId:'';
    if(!slipId)return _pbuyChanged('no slip id');
    const pIds=_pbuyList(live.purchaseIds),cIds=_pbuyList(live.creditIds);
    // F5: one payment bills at most PBUY_MAX_ITEMS_PER_SLIP lines. The app never builds a longer slip (pindPurPlan stops at the cap); a hand-built or
    // older-build one is refused by its own code here, before anything is read or written.
    if(typeof pbuyTooMany==='function'&&pbuyTooMany(pIds,cIds)){
      return{code:'too-many-purchases',
        message:'This payslip lists '+(pIds.length+cIds.length)+' purchase lines, more than one payment can bill ('+(typeof PBUY_MAX_ITEMS_PER_SLIP!=='undefined'?PBUY_MAX_ITEMS_PER_SLIP:18)+'). Nothing was paid. Set it back to a draft and recalculate it: the rest will wait for the next payslip.',
        short:'too many purchase lines on this payslip — set it back to a draft and recalculate'};
    }
    // the lists must be clean: strings, the id pattern, no repeat, nothing on both lists
    const seen={};
    for(const id of pIds.concat(cIds)){
      if(typeof id!=='string'||!_PBUY_ID_RE.test(id)||seen[id])return _pbuyChanged('bad id list');
      seen[id]=true;
    }
    if(!_pbuyIsDay(live.periodEnd)||typeof live.employeeId!=='string'||!live.employeeId)return _pbuyChanged('no period');
    const dd=live.deductionDetail&&live.deductionDetail.purchases;
    const items=dd&&Array.isArray(dd.items)?dd.items:[],credits=dd&&Array.isArray(dd.credits)?dd.credits:[];
    // what the slip lists and what the detail itemises must be the same set, with the same total
    if(items.length!==pIds.length||credits.length!==cIds.length)return _pbuyChanged('items differ');
    let sumI=0,sumC=0;
    for(const it of items){
      if(!it||typeof it.id!=='string'||pIds.indexOf(it.id)<0||!_pbuyIsInt(it.finalPrice)||it.finalPrice<0)return _pbuyChanged('item');
      sumI+=it.finalPrice;
    }
    for(const cr of credits){
      if(!cr||typeof cr.id!=='string'||cIds.indexOf(cr.id)<0||!_pbuyIsInt(cr.amount)||cr.amount<1)return _pbuyChanged('credit');
      sumC+=cr.amount;
    }
    if(items.some((a,k)=>items.findIndex(b=>b.id===a.id)!==k)||credits.some((a,k)=>credits.findIndex(b=>b.id===a.id)!==k))return _pbuyChanged('repeat');
    if(dd.itemsTotal!==sumI||(dd.creditsTotal!==undefined&&dd.creditsTotal!==sumC))return _pbuyChanged('total');
    for(const it of items){
      const rec=_pbuySnapData(snaps,'employee_purchases',it.id);
      if(!rec||rec.employeeId!==live.employeeId||rec.status!=='recorded')return _pbuyChanged(it.id);
      if(rec.billedOnPayslip!==''&&rec.billedOnPayslip!==undefined&&rec.billedOnPayslip!==null)return _pbuyChanged(it.id);
      if(rec.finalPrice!==it.finalPrice)return _pbuyChanged(it.id);
      if(typeof rec.date!=='string'||rec.date>live.periodEnd)return _pbuyChanged(it.id);
    }
    for(const cr of credits){
      const rec=_pbuySnapData(snaps,'employee_purchases',cr.id);
      if(!rec||rec.employeeId!==live.employeeId||rec.status!=='void'||rec.creditOpen!==true||rec.creditAmount!==cr.amount)return _pbuyChanged(cr.id);
    }
    return null;
  },
  writes(tx,live,snaps,ctx){
    if(!PBUY_TX_EXT.wants(live))return[];
    const slipId=ctx&&typeof ctx.slipId==='string'?ctx.slipId:'';
    const now=ctx&&_pbuyIsInt(ctx.now)?ctx.now:Date.now();
    if(!slipId)throw _pbuyErr('purchases-changed','The payslip id is missing, so its purchases cannot be billed. Nothing was paid.');
    const out=[];
    _pbuyList(live.purchaseIds).forEach(id=>out.push({coll:'employee_purchases',id,patch:pbuyBillPatch(slipId,now)}));
    _pbuyList(live.creditIds).forEach(id=>out.push({coll:'employee_purchases',id,patch:pbuyCreditPatch(slipId,now)}));
    return out;
  },
  // after the transaction committed (js/hrm.js calls it with the writes this extension made and the context): move this page's own list
  // (display only; the next read of the list is the truth)
  after(writes,ctx){
    try{(writes||[]).forEach(w=>{if(w&&w.coll==='employee_purchases')_pbuyRemember(Object.assign({},w.patch,{_id:w.id}));});}catch(_){}
  }
};
function _pbuyIsDay(s){return typeof s==='string'&&typeof pbuyDayOk==='function'&&pbuyDayOk(s);}
let _pbuyExtDone=false;
function _pbuyRegisterExt(){
  if(_pbuyExtDone)return true;
  if(typeof payTxRegister!=='function')return false;
  try{payTxRegister(PBUY_TX_EXT);_pbuyExtDone=true;return true;}catch(e){try{console.error('[purchases] could not register the mark-paid extension',e);}catch(_){}return false;}
}
function pbuyExtReady(){return _pbuyExtDone||_pbuyRegisterExt();}
_pbuyRegisterExt();

// ── the ERP overdue bell (owners; once per owner per PKT day) ────────────────────────────────────────────────────────────
// Raised from an OWNER's device when the list is read (the Purchases section on the fulfilment page only: nothing in the payroll Due tab calls it). The bell prints
// title and message raw, so both are escaped; ids are deterministic and a row that exists (even a dismissed one) is never raised again.
async function pbuyRaiseOverdueBell(){
  try{
    if(!_pbuyIsOwner()||!_pbuyHaveCore()||_pbuy.list.state!=='ok')return{raised:0};
    const now=Date.now(),day=_pbuyPktDay(now);
    if(_pbuy.bellDay===day)return{raised:0};
    const er=pbuyErpLists(_pbuy.list.rows,now);
    if(!er.overdue.length){_pbuy.bellDay=day;return{raised:0};}
    _pbuy.bellDay=day;
    const n=er.overdue.length;
    const known=new Set((typeof allHRMNotifs!=='undefined'&&Array.isArray(allHRMNotifs)?allHRMNotifs:[]).map(x=>x._id||x.id));
    let raised=0;
    for(const u of _PBUY_VOID_USERS){
      const id='pbuy_erp_'+day+'_'+u;
      if(known.has(id))continue;
      try{
        const ref=doc(db,'hrm_notifications',id);
        const s=await getDoc(ref);
        if(s&&s.exists())continue;
        const data={id,type:'pbuy_erp_overdue',title:_pbuyEsc(n+' purchase'+(n===1?'':'s')+' not confirmed in the ERP'),
          message:_pbuyEsc(n+' employee purchase'+(n===1?' has':'s have')+' been waiting more than 2 days for the stock to be deducted in the ERP.'),
          forUser:u,forRole:'',relatedTo:'',createdAt:now,readBy:[],priority:'high',actionRequired:false,actionUrl:'fulfillment'};
        await setDoc(ref,data);raised++;
        if(typeof allHRMNotifs!=='undefined'&&Array.isArray(allHRMNotifs))allHRMNotifs.unshift(Object.assign({},data,{_id:id}));
      }catch(e){try{console.warn('[purchases] bell failed',id,e&&e.message);}catch(_){}}
    }
    if(raised&&typeof _renderHRMNotifBadge==='function'){try{_renderHRMNotifBadge();}catch(_){}}
    return{raised};
  }catch(e){return{raised:0};}
}

// ── rendering ────────────────────────────────────────────────────────────────────────────────────────────────────────────
function _pbuyShown(){return typeof _fulfillSection!=='undefined'&&_fulfillSection==='purchases'&&(typeof currentPage==='undefined'||currentPage==='fulfillment');}
function _pbuyTyping(){
  try{
    const a=document.activeElement;
    return !!(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(String(a.tagName||''))&&typeof a.closest==='function'&&a.closest('#pbuy-root'));
  }catch(_){return false;}
}
function _pbuySet(id,html){const el=document.getElementById(id);if(el)el.innerHTML=html;}
function _pbuyRepaint(){
  if(!_pbuyShown())return;
  if(_pbuy.tab==='record'&&_pbuyTyping()){_pbuyPaintRecordBits();return;}
  const b=document.getElementById('fulfill-body');
  if(b)b.innerHTML=_pbuyInnerHTML();
}
function _pbuyPaintRecordBits(){
  _pbuySet('pbuy-notes',_pbuyNotesHTML());_pbuySet('pbuy-hits',_pbuyHitsHTML());_pbuySet('pbuy-picked',_pbuyPickedHTML());
  _pbuySet('pbuy-ehits',_pbuyEmpHitsHTML());_pbuySet('pbuy-sum',_pbuySumHTML());_pbuySet('pbuy-msg',_pbuyMsgHTML());_pbuyGoState();
}
function _pbuyStockOf(v){
  if(!_pbuyHaveCore()||!v)return null;
  const s=_pbuy.snap;
  if(s.state==='loading'||s.state==='idle')return{loading:true};
  const d=s.state==='ok'?s.doc:(s.state==='none'?{}:null);
  return pbuyStock(d,v.inventory_item_id,Date.now());
}
function _pbuyStockChip(v){
  const st=_pbuyStockOf(v);
  if(!st)return '';
  if(st.loading)return '<span class="acct-chip">checking stock…</span>';
  const age=st.ageH===null||st.ageH===undefined?'age unknown':(st.ageH<48?Math.round(st.ageH)+' h old':Math.round(st.ageH/24)+' days old');
  switch(st.warn){
    case 'zero':return '<span class="acct-chip warn">⚠ Out of stock in Shopify</span>';
    case 'negative':return '<span class="acct-chip warn">⚠ Oversold in Shopify ('+_pbuyEsc(st.available)+')</span>';
    case 'stale':return '<span class="acct-chip warn">⚠ Stock '+_pbuyEsc(age)+' · '+_pbuyEsc(st.available)+' on hand</span>';
    case 'missing':return '<span class="acct-chip warn">⚠ Stock unknown</span>';
    case 'unread':return '<span class="acct-chip warn">⚠ Stock could not be read</span>';
    default:return '<span class="acct-chip ok">'+_pbuyEsc(st.available)+' in stock</span>';
  }
}
function _pbuyVariantOf(id){return (_pbuy.prod.rows||[]).find(r=>r.id===String(id))||null;}
function _pbuyEmpOf(id){return (_pbuy.dir.rows||[]).find(r=>r.employeeId===String(id))||null;}
function _pbuyHitsHTML(){
  const f=_pbuyForm();
  if(!f.q.trim())return '';
  if(_pbuy.prod.state!=='ok')return '';
  if(!_pbuy.hits.length)return '<div class="pbuy-nohit">No article matches “'+_pbuyEsc(f.q)+'”.</div>';
  return _pbuy.hits.map((v,i)=>{
    if(!_PBUY_VAR_RE.test(String(v.id)))return '';
    return '<button type="button" class="pbuy-hit'+(i===0?' first':'')+'" onclick="window.pbuyPick(\''+_pbuyEsc(v.id)+'\')">'
      +'<span class="pbuy-hit-t"><b>'+_pbuyEsc(v.product_title||'')+'</b><small>'+_pbuyEsc([v.color,v.size].filter(Boolean).join(' · '))+' · <span class="pbuy-sku">'+_pbuyEsc(v.sku||'')+'</span></small></span>'
      +'<span class="pbuy-hit-m"><span>'+_pbuyRs(v.price)+'</span>'+_pbuyStockChip(v)+'</span></button>';
  }).join('');
}
function _pbuyPickedHTML(){
  const f=_pbuyForm(),v=f.variantId?_pbuyVariantOf(f.variantId):null;
  if(!v)return '<div class="pbuy-none">No article chosen yet.</div>';
  return '<div class="pbuy-picked"><div class="pbuy-picked-t"><b>'+_pbuyEsc(v.product_title||'')+'</b><small>'+_pbuyEsc([v.color,v.size].filter(Boolean).join(' · '))+' · '+_pbuyEsc(v.sku||'')+'</small></div>'
    +'<div class="pbuy-picked-m">'+_pbuyRs(v.price)+' '+_pbuyStockChip(v)+'</div>'
    +'<button type="button" class="btn-outline pbuy-small" onclick="window.pbuyPick(\'\')">Change</button></div>';
}
// ── the employee picker ───────────────────────────────────────────────────────────────────────────────────────────────────
// Everything is DERIVED from the directory at every paint: nothing is cached, so typing before the directory finished loading, or a reload
// while the box holds text, can never leave a stale "Nobody matches". Who is listed: every ACTIVE entry of staff_directory (nobody is dropped
// silently: the count line, and a line for each kind of exclusion, say how many and why). Who can be picked: those with a grade the discount
// ladder knows (P1..P5); the others are shown disabled with the reason. The grade itself is never printed.
const PBUY_DIR_FEW=10;        // a directory with fewer active people than this is probably not complete (a hint, not a rule)
const PBUY_EMP_LIST_CAP=120;  // rows drawn at most (the list scrolls); the count line still says how many matched
function _pbuyGradeOk(e){
  if(!e||typeof e.grade!=='string'||!e.grade)return false;
  return typeof PBUY_GRADES!=='undefined'?PBUY_GRADES.indexOf(e.grade)>=0:true;
}
function _pbuyNorm(x){return String(x==null?'':x).toLowerCase().replace(/\s+/g,' ').trim();}
function _pbuyEmpPool(){
  const all=Array.isArray(_pbuy.dir.rows)?_pbuy.dir.rows:[];
  const usable=all.filter(e=>e&&typeof e.employeeId==='string'&&_PBUY_EMP_RE.test(e.employeeId));
  const active=usable.filter(e=>e.active===true);
  return{total:all.length,active,former:usable.length-active.length,noGrade:active.filter(e=>!_pbuyGradeOk(e)).length};
}
// Every word typed must be found somewhere in name, department or designation, in any case. Names that contain the whole text come first.
function _pbuyEmpMatches(pool,qRaw){
  const q=_pbuyNorm(qRaw),words=q?q.split(' '):[];
  const hit=pool.active.filter(e=>{
    if(!words.length)return true;
    const hay=_pbuyNorm([e.name,e.department,e.designation].join(' '));
    return words.every(w=>hay.indexOf(w)>=0);
  });
  const nm=e=>_pbuyNorm(e.name);
  return hit.sort((a,b)=>{
    const ra=q&&nm(a).indexOf(q)>=0?0:1,rb=q&&nm(b).indexOf(q)>=0?0:1;
    return ra-rb||String(a.name||'').localeCompare(String(b.name||''));
  });
}
const _PBUY_NOGRADE_WHY='No grade set, so no staff price. Set a grade in Employees > Pay structure.';
function _pbuyEmpHitsHTML(){
  const f=_pbuyForm();
  if(f.empId)return '';
  if(_pbuy.dir.state==='idle'||_pbuy.dir.state==='loading')return '<div class="pbuy-muted">Loading the staff directory…</div>';
  if(_pbuy.dir.state!=='ok')return '<div class="pbuy-nohit">The staff list could not be read, so nobody can be chosen yet. Press Retry above.</div>';
  const pool=_pbuyEmpPool(),hits=_pbuyEmpMatches(pool,f.empQ),q=f.empQ.trim();
  const out=[];
  out.push('<div class="pbuy-count" role="status">'+hits.length+' of '+pool.active.length+' staff'+(q?' match “'+_pbuyEsc(f.empQ.trim())+'”':'')+'</div>');
  if(!hits.length)out.push('<div class="pbuy-nohit">'+(q?'Nobody matches “'+_pbuyEsc(f.empQ)+'”.':'Nobody is listed in the staff directory.')+'</div>');
  else out.push('<div class="pbuy-emplist">'+hits.slice(0,PBUY_EMP_LIST_CAP).map(e=>{
    const sub=_pbuyEsc([e.department,e.designation].filter(Boolean).join(' · '));
    if(!_pbuyGradeOk(e))return '<button type="button" class="pbuy-hit pbuy-hit-off" disabled aria-disabled="true" title="'+_pbuyEsc(_PBUY_NOGRADE_WHY)+'"><span class="pbuy-hit-t"><b>'+_pbuyEsc(e.name||'')+'</b><small>'+sub
      +'</small><small class="pbuy-why-row">'+_pbuyEsc(_PBUY_NOGRADE_WHY)+'</small></span><span class="pbuy-hit-m"><span class="acct-chip warn">⚠ No grade</span></span></button>';
    return '<button type="button" class="pbuy-hit" onclick="window.pbuyEmpPick(\''+_pbuyEsc(e.employeeId)+'\')"><span class="pbuy-hit-t"><b>'+_pbuyEsc(e.name||'')+'</b><small>'+sub+'</small></span></button>';
  }).join('')+'</div>');
  if(hits.length>PBUY_EMP_LIST_CAP)out.push('<div class="pbuy-muted">Only the first '+PBUY_EMP_LIST_CAP+' are drawn: type more of the name.</div>');
  if(pool.noGrade>0)out.push('<div class="pbuy-muted">'+pool.noGrade+(pool.noGrade===1?' person has':' staff have')+' no grade, so no staff price: set a grade in Employees &gt; Pay structure.</div>');
  if(pool.former>0)out.push('<div class="pbuy-muted">'+pool.former+(pool.former===1?' former employee is':' former employees are')+' not listed (no longer active).</div>');
  if(_pbuy.dir.fromCache)out.push('<div class="pbuy-muted">This list came from a saved copy on this device and may be missing people. <button type="button" class="btn-sm" onclick="window.pbuyReload()">Reload</button></div>');
  if(pool.active.length<PBUY_DIR_FEW){
    const own=typeof sdCanRebuild==='function'&&sdCanRebuild()&&typeof window!=='undefined'&&typeof window.sdRebuildOpen==='function';
    out.push('<div class="pbuy-muted">The staff directory has only '+pool.active.length+(pool.active.length===1?' person':' people')+'. If others are missing, owners rebuild it in Employees &gt; Rebuild staff directory.'
      +(own?' <button type="button" class="btn-sm" onclick="window.sdRebuildOpen()">Rebuild now</button>':'')+' <button type="button" class="btn-sm" onclick="window.pbuyReload()">Reload</button></div>');
  }
  return out.join('');
}
// The quote the form shows: list price, the staff discount in percent (never the grade) and what the person pays. null = cannot be worked out (and why).
function _pbuyQuote(){
  const f=_pbuyForm(),v=f.variantId?_pbuyVariantOf(f.variantId):null,e=f.empId?_pbuyEmpOf(f.empId):null;
  if(!v&&!e)return{why:'Choose an article (step 1) and an employee (step 3) to see the staff price.'};
  if(!v)return{why:'Choose an article (step 1) to see the staff price.'};
  if(!e)return{why:'Pick an employee (step 3) to see the staff price.'};
  if(e.active!==true)return{why:'This person is no longer active — a purchase cannot be recorded for them.'};
  if(_pbuy.ladder.state==='loading'||_pbuy.ladder.state==='idle')return{why:'Reading the staff discount…'};
  if(_pbuy.ladder.state!=='ok')return{why:_pbuy.ladder.err||'The staff discount could not be read.'};
  if(!_pbuyHaveCore())return{why:_PBUY_MSG.nocore};
  const qMax=typeof PBUY_QTY_MAX!=='undefined'?PBUY_QTY_MAX:50;
  const qty=/^[0-9]{1,3}$/.test(String(f.qty).trim())?Number(String(f.qty).trim()):NaN;
  if(!(qty>=1&&qty<=qMax))return{why:'Quantity must be a whole number from 1 to '+qMax+'.'};
  if(typeof v.price==='number'&&Math.floor(v.price)!==v.price)return{why:"This article's price is not a whole number of rupees, so it cannot be recorded."};
  if(!_pbuyGradeOk(e))return{why:(e.name||'This person')+' has no grade set, so no staff price: set it in Employees > Pay structure.'};
  const m=pbuyPricing(v.price,qty,e.grade,_pbuy.ladder.ladder);
  if(!m)return{why:'The price could not be worked out (check the quantity and that a staff discount is set for this person).'};
  return{m,qty,unitPrice:v.price};
}
// Why the Record button is off, in one line under it (empty while it is live).
function _pbuyGoWhyHTML(){
  if(_pbuy.busy)return 'Saving…';
  const q=_pbuyQuote();
  return q.m?'':'Record purchase is off: '+_pbuyEsc(q.why);
}
function _pbuySumHTML(){
  const q=_pbuyQuote();
  if(!q.m)return '<div class="pbuy-sum muted">'+_pbuyEsc(q.why)+'</div>';
  const m=q.m,f=_pbuyForm();
  const moved=(typeof f.pickPrice==='number'&&typeof q.unitPrice==='number'&&f.pickPrice!==q.unitPrice)
    ?'<div class="pbuy-err" role="status">The list price changed from '+_pbuyRs(f.pickPrice)+' to '+_pbuyRs(q.unitPrice)+' since you chose this article. The price below is the new one.</div>':'';
  return moved+'<div class="pbuy-sum"><div class="pbuy-sum-r"><span>List price</span><b>'+_pbuyRs(m.listTotal)+'</b></div>'
    +'<div class="pbuy-sum-r"><span>Staff discount '+_pbuyEsc(m.discountPct)+' %</span><b>− '+_pbuyRs(m.discount)+'</b></div>'
    +'<div class="pbuy-sum-r pbuy-sum-t"><span>Employee pays</span><b>'+_pbuyRs(m.finalPrice)+'</b></div></div>';
}
function _pbuyNotesHTML(){
  const out=[];
  const bad=(label,st)=>'<div class="acct-alert urgent" style="cursor:default"><b>'+_pbuyEsc(label)+'</b> '+_pbuyEsc(st.err)+' <button class="btn-sm" onclick="window.pbuyReload()">Retry</button></div>';
  if(_pbuy.prod.state==='error')out.push(bad('The article list could not be read.',_pbuy.prod));
  if(_pbuy.dir.state==='error')out.push(bad('The staff directory could not be read.',_pbuy.dir));
  if(_pbuy.ladder.state==='error'||_pbuy.ladder.state==='none')out.push(bad('The staff discount could not be read.',_pbuy.ladder));
  if(_pbuy.snap.state==='error')out.push('<div class="pbuy-muted">'+_pbuyEsc(_pbuy.snap.err)+' Stock will show as “could not be read” — it never blocks a purchase.</div>');
  else if(_pbuy.snap.state==='none')out.push('<div class="pbuy-muted">'+_pbuyEsc(_pbuy.snap.err)+'</div>');
  if(_pbuy.prod.state==='loading'||_pbuy.dir.state==='loading')out.push('<div class="pbuy-muted">Loading the article list and the staff directory…</div>');
  else if(_pbuy.prod.state==='ok')out.push('<div class="pbuy-muted">'+_pbuy.prod.rows.length+' articles, copied from Shopify each morning (the price is the one from that copy).</div>');
  return out.join('');
}
function _pbuyMsgHTML(){
  const m=_pbuy.msg;
  if(!m)return '';
  return '<div class="'+(m.kind==='ok'?'pbuy-ok':'pbuy-err')+'" role="'+(m.kind==='ok'?'status':'alert')+'">'+_pbuyEsc(m.text)+'</div>';
}
function _pbuyRecordHTML(){
  const f=_pbuyForm(),today=_pbuyPktDay(Date.now());
  const min=typeof pbuyAddDays==='function'?pbuyAddDays(today,-(typeof PBUY_BACKDATE_DAYS!=='undefined'?PBUY_BACKDATE_DAYS:7)):'';
  const emp=f.empId?_pbuyEmpOf(f.empId):null;
  const q=_pbuyQuote();
  return '<div class="pbuy-form">'
    +'<div id="pbuy-notes">'+_pbuyNotesHTML()+'</div>'
    +'<div class="pbuy-h">1 · Article</div>'
    +'<input id="pbuy-q" class="pbuy-in" type="search" autocomplete="off" placeholder="Search by name, colour, size or SKU — or scan the barcode" value="'+_pbuyEsc(f.q)+'" '
      +'oninput="window.pbuySearchInput(this.value)" onkeydown="if(event.key===\'Enter\'){event.preventDefault();window.pbuySearchEnter();}">'
    +'<div id="pbuy-hits" class="pbuy-hits">'+_pbuyHitsHTML()+'</div>'
    +'<div id="pbuy-picked">'+_pbuyPickedHTML()+'</div>'
    +'<div class="pbuy-h">2 · Quantity</div>'
    +'<input id="pbuy-qty" class="pbuy-in pbuy-qty" type="number" inputmode="numeric" min="1" max="50" step="1" value="'+_pbuyEsc(f.qty)+'" oninput="window.pbuyQty(this.value)">'
    +'<div class="pbuy-h">3 · Employee</div>'
    +(emp?'<div class="pbuy-picked"><div class="pbuy-picked-t"><b>'+_pbuyEsc(emp.name||'')+'</b><small>'+_pbuyEsc([emp.department,emp.designation].filter(Boolean).join(' · '))+'</small></div>'
        +'<button type="button" class="btn-outline pbuy-small" onclick="window.pbuyEmpPick(\'\')">Change</button></div>'
      :'<input id="pbuy-e" class="pbuy-in" type="search" autocomplete="off" placeholder="Type part of the employee\'s name" value="'+_pbuyEsc(f.empQ)+'" oninput="window.pbuyEmpInput(this.value)" '
        +'onkeydown="if(event.key===\'Enter\'){event.preventDefault();window.pbuyEmpEnter();}">')
    +'<div id="pbuy-ehits" class="pbuy-hits">'+_pbuyEmpHitsHTML()+'</div>'
    +'<div id="pbuy-open">'+_pbuyOpenWarnHTML()+'</div>'
    +'<div class="pbuy-h">4 · Price</div>'
    +'<div id="pbuy-sum">'+_pbuySumHTML()+'</div>'
    +'<div class="pbuy-h">5 · Date and note</div>'
    +'<div class="pbuy-row2"><label class="pbuy-lab">Date<input id="pbuy-date" class="pbuy-in" type="date" min="'+_pbuyEsc(min)+'" max="'+_pbuyEsc(today)+'" value="'+_pbuyEsc(f.date)+'" oninput="window.pbuyDate(this.value)"></label>'
    +'<label class="pbuy-lab">Note (optional)<input id="pbuy-note" class="pbuy-in" type="text" maxlength="200" value="'+_pbuyEsc(f.note)+'" oninput="window.pbuyNote(this.value)"></label></div>'
    +'<div id="pbuy-msg" role="status">'+_pbuyMsgHTML()+'</div>'
    +'<button type="button" id="pbuy-go" class="btn-primary pbuy-go" '+(q.m&&!_pbuy.busy?'':'disabled')+' onclick="window.pbuySubmit()">Record purchase</button>'
    +'<div id="pbuy-why" class="pbuy-why" role="status">'+_pbuyGoWhyHTML()+'</div>'
    +'<div class="pbuy-foot">Stock is only a warning: nothing here updates Shopify or the ERP. After recording, Umair deducts the stock in the ERP and confirms it under “ERP stock”.</div>'
    +'</div>';
}
function _pbuyStatusChip(p){
  if(p.status==='void')return '<span class="acct-chip urgent">Void</span>';
  if(p.status==='billed')return '<span class="acct-chip ok">On payslip</span>';
  return '<span class="acct-chip warn">Waiting for payslip</span>';
}
function _pbuyErpChip(p){
  if(p.status==='void')return p.erpStockDone===true&&p.erpReturnDone!==true?'<span class="acct-chip warn">Put stock back in ERP</span>':'';
  return p.erpStockDone===true?'<span class="acct-chip ok">ERP ✓</span>':'<span class="acct-chip">ERP pending</span>';
}
function _pbuyRowHTML(p){
  const id=String(p._id||'');
  const credit=p.status==='void'&&p.voidedFrom==='billed'
    ?('<div class="pbuy-sub">'+(p.creditOpen===true?(p.creditAmount>0?'Credit '+_pbuyRs(p.creditAmount)+' — open, applied on the next payslip':'No credit (the purchase was free)'):(p.creditAmount>0?'Credit '+_pbuyRs(p.creditAmount)+' — applied on payslip '+_pbuyEsc(p.creditSlipId||''):'No credit (the purchase was free)'))+'</div>'):'';
  const why=p.status==='void'?'<div class="pbuy-sub">Voided: '+_pbuyEsc(p.voidReason||'')+(p.voidedByName?' — '+_pbuyEsc(p.voidedByName):'')+'</div>':'';
  const warn=p.stockWarn?'<span class="acct-chip warn" title="What the recorder was shown">stock: '+_pbuyEsc(p.stockWarn)+'</span>':'';
  let act='';
  if(_PBUY_ID_RE.test(id)){
    if(pbuyCanVoid()&&(p.status==='recorded'||p.status==='billed'))act='<button type="button" class="btn-outline pbuy-small" onclick="window.pbuyVoidOpen(\''+_pbuyEsc(id)+'\')">Void…</button>';
  }
  if(_PBUY_ID_RE.test(id))act+=' <button type="button" class="btn-outline pbuy-small" onclick="window.pbuyPrintBill(\''+_pbuyEsc(id)+'\')">Bill</button>';
  let box='';
  if(_pbuy.voidId===id&&_PBUY_ID_RE.test(id)){
    box='<div class="pbuy-void"><div class="pbuy-sub">'+(p.status==='billed'
      ?'This purchase is already on a payslip. Voiding it creates a credit of '+_pbuyRs(p.finalPrice)+' that the next payslip applies.'
      :'This purchase has not been billed yet, so no credit is needed: it simply leaves the next payslip.')+'</div>'
      +'<textarea id="pbuy-void-reason" class="pbuy-in" maxlength="300" rows="2" placeholder="Reason (required)" oninput="window.pbuyVoidReason(this.value)">'+_pbuyEsc(_pbuy.voidReason)+'</textarea>'
      +'<div class="pbuy-actions"><button type="button" class="btn-primary pbuy-small" '+(_pbuy.busy?'disabled':'')+' onclick="window.pbuyVoidGo()">Void this purchase</button>'
      +'<button type="button" class="btn-outline pbuy-small" onclick="window.pbuyVoidCancel()">Cancel</button></div></div>';
  }
  return '<div class="pbuy-rowc'+(p.status==='void'?' void':'')+'"><div class="pbuy-rowm"><div class="pbuy-top"><b>'+_pbuyEsc(p.employeeName||'')+'</b><span>'+_pbuyEsc(_pbuyFmtDay(p.date))+'</span></div>'
    +'<div class="pbuy-art">'+_pbuyEsc(p.articleName||'')+' × '+_pbuyEsc(p.qty)+'</div>'
    +'<div class="pbuy-sub">'+_pbuyEsc(p.sku||'')+' · list '+_pbuyRs(p.listTotal)+' − '+_pbuyEsc(p.discountPct)+' % · by '+_pbuyEsc(p.enteredByName||p.enteredBy||'')+'</div>'
    +credit+why+'</div>'
    +'<div class="pbuy-side"><div class="pbuy-amt">'+_pbuyRs(p.finalPrice)+'</div><div class="pbuy-badges">'+_pbuyStatusChip(p)+' '+_pbuyErpChip(p)+' '+warn+'</div>'+act+'</div>'+box+'</div>';
}
function _pbuyLoadCard(){
  const L=_pbuy.list;
  if(L.state==='error')return '<div class="acct-alert urgent" style="cursor:default"><b>The purchases could not be read.</b> '+_pbuyEsc(L.err)
    +' Nothing is shown below because nothing was read, not because there are none. <button class="btn-sm" onclick="window.pbuyReload()">Retry</button></div>';
  if(L.state!=='ok')return typeof gvSkeleton==='function'?gvSkeleton(4):'<div class="empty">Loading…</div>';
  return '';
}
function _pbuyFiltered(){
  const f=_pbuy.filt,q=f.person.trim().toLowerCase();
  return (_pbuy.list.rows||[]).filter(p=>{
    if(f.status!=='all'&&p.status!==f.status)return false;
    if(q&&String(p.employeeName||'').toLowerCase().indexOf(q)<0)return false;
    if(f.from&&String(p.date||'')<f.from)return false;
    if(f.to&&String(p.date||'')>f.to)return false;
    return true;
  });
}
function _pbuyLeaversHTML(){
  if(!_pbuyIsOwner())return '';
  if(_pbuy.dir.state!=='ok')return '<div class="pbuy-muted">Staff who left cannot be checked: '+_pbuyEsc(_pbuy.dir.state==='error'?_pbuy.dir.err:'the staff directory has not been read.')+'</div>';
  const gone={};(_pbuy.dir.rows||[]).forEach(e=>{if(e.active===false)gone[e.employeeId]=true;});
  const rows=(_pbuy.list.rows||[]).filter(p=>gone[p.employeeId]&&(p.status==='recorded'||(p.status==='void'&&p.creditOpen===true)));
  if(!rows.length)return '';
  const sum={};rows.forEach(p=>{const k=p.employeeId;sum[k]=sum[k]||{name:p.employeeName||'',owed:0,credit:0};if(p.status==='recorded')sum[k].owed+=Number(p.finalPrice)||0;else sum[k].credit+=Number(p.creditAmount)||0;});
  return '<div class="acct-alert warn" style="cursor:default"><b>Staff who left, with purchases still open</b><ul class="pbuy-ul">'
    +Object.keys(sum).map(k=>'<li>'+_pbuyEsc(sum[k].name)+': '+(sum[k].owed?_pbuyRs(sum[k].owed)+' not yet billed':'')+(sum[k].owed&&sum[k].credit?' · ':'')+(sum[k].credit?_pbuyRs(sum[k].credit)+' credit not applied':'')+'</li>').join('')
    +'</ul>Nothing happens automatically — settle these by hand.</div>';
}
function _pbuyRecentHTML(){
  const c=_pbuyLoadCard();if(c)return c;
  const all=_pbuy.list.rows||[],f=_pbuy.filt;
  const rows=_pbuyFiltered();
  const sel=(v,l)=>'<option value="'+v+'"'+(f.status===v?' selected':'')+'>'+l+'</option>';
  return (_pbuy.list.fromCache?'<div class="acct-alert warn" style="cursor:default">This is an offline copy — it may be out of date.</div>':'')
    +(_pbuy.list.truncated?'<div class="acct-alert warn" style="cursor:default">Only the newest '+PBUY_LIST_CAP+' purchases are shown.</div>':'')
    +_pbuyLeaversHTML()
    +'<div class="pbuy-filters"><input id="pbuy-fp" class="pbuy-in" type="search" placeholder="Person" value="'+_pbuyEsc(f.person)+'" oninput="window.pbuyFilter(\'person\',this.value)">'
    +'<select class="pbuy-in" onchange="window.pbuyFilter(\'status\',this.value)">'+sel('all','All')+sel('recorded','Waiting for payslip')+sel('billed','On payslip')+sel('void','Void')+'</select>'
    +'<label class="pbuy-lab">From<input class="pbuy-in" type="date" value="'+_pbuyEsc(f.from)+'" onchange="window.pbuyFilter(\'from\',this.value)"></label>'
    +'<label class="pbuy-lab">To<input class="pbuy-in" type="date" value="'+_pbuyEsc(f.to)+'" onchange="window.pbuyFilter(\'to\',this.value)"></label></div>'
    +(rows.length?'<div class="pbuy-list">'+rows.slice(0,200).map(_pbuyRowHTML).join('')+'</div>'+(rows.length>200?'<div class="pbuy-muted">Showing the newest 200 of '+rows.length+'.</div>':'')
      :'<div class="empty">'+(all.length?'No purchase matches these filters.':'No purchases recorded yet.')+'</div>');
}
function _pbuyErpRow(p,kind){
  const id=String(p._id||'');
  const ok=_PBUY_ID_RE.test(id)&&pbuyCanErp();
  const act=ok?('<button type="button" class="btn-primary pbuy-small" '+(_pbuy.busy?'disabled':'')+' onclick="window.'+(kind==='back'?'pbuyErpBack':'pbuyErpDone')+'(\''+_pbuyEsc(id)+'\')">'+(kind==='back'?'Put back in ERP':'Done in ERP')+'</button>'):'';
  return '<div class="pbuy-rowc"><div class="pbuy-rowm"><div class="pbuy-top"><b>'+_pbuyEsc(p.sku||'')+' × '+_pbuyEsc(p.qty)+'</b><span>'+_pbuyEsc(_pbuyFmtDay(p.date))+'</span></div>'
    +'<div class="pbuy-art">'+_pbuyEsc(p.articleName||'')+'</div><div class="pbuy-sub">'+_pbuyEsc(p.employeeName||'')+' · by '+_pbuyEsc(p.enteredByName||p.enteredBy||'')+'</div></div><div class="pbuy-side">'+act+'</div></div>';
}
function _pbuyErpHTML(){
  const c=_pbuyLoadCard();if(c)return c;
  if(!_pbuyHaveCore())return '<div class="acct-alert urgent" style="cursor:default">'+_pbuyEsc(_PBUY_MSG.nocore)+'</div>';
  const er=pbuyErpLists(_pbuy.list.rows,Date.now());
  const note=pbuyCanErp()?'':'<div class="pbuy-muted">Umair and the owners confirm these in the ERP; this is a read-only view.</div>';
  return note
    +'<div class="pbuy-h">Stock to deduct in the ERP ('+er.todo.length+')</div>'
    +(er.todo.length?'<div class="pbuy-list">'+er.todo.map(p=>_pbuyErpRow(p,'done')).join('')+'</div>':'<div class="empty">Nothing waiting.</div>')
    +'<div class="pbuy-h">Stock to put back in the ERP ('+er.returns.length+')</div>'
    +(er.returns.length?'<div class="pbuy-list">'+er.returns.map(p=>_pbuyErpRow(p,'back')).join('')+'</div>':'<div class="empty">Nothing to put back.</div>')
    +'<div class="pbuy-foot">The ERP is not updated by this app. Deduct the stock there yourself, then press “Done in ERP”.</div>';
}
function _pbuyBannerHTML(){
  if(!_pbuyIsOwner()||_pbuy.list.state!=='ok'||!_pbuyHaveCore())return '';
  const er=pbuyErpLists(_pbuy.list.rows,Date.now());
  if(!er.overdue.length)return '';
  const n=er.overdue.length;
  return '<div class="acct-alert urgent" role="alert" onclick="window.pbuyTab(\'erp\')">'+n+' purchase'+(n===1?' has':'s have')+' not been confirmed in the ERP for more than 2 days. Tap to see them.</div>';
}
function _pbuyInnerHTML(){
  const t=_pbuy.tab;
  const todo=_pbuy.list.state==='ok'&&_pbuyHaveCore()?pbuyErpLists(_pbuy.list.rows,Date.now()).todo.length:0;
  const tab=(id,l,n)=>'<button type="button" class="tab-btn'+(t===id?' active':'')+'" onclick="window.pbuyTab(\''+id+'\')">'+l+(n?' <span class="acct-chip warn">'+n+'</span>':'')+'</button>';
  return '<div class="pbuy" id="pbuy-root">'+_pbuyBannerHTML()
    +'<div class="tab-bar">'+tab('record','Record')+tab('recent','Recent')+tab('erp','ERP stock',todo)+'</div>'
    +(t==='recent'?_pbuyRecentHTML():t==='erp'?_pbuyErpHTML():_pbuyRecordHTML())+'</div>';
}
function pbuySectionHTML(){
  if(!pbuyCanLook())return '<div class="empty">Employee Purchases is for the warehouse manager, Mustafa and the owners.</div>';
  _pbuyRegisterExt();
  _pbuyEnsure();
  return _pbuyInnerHTML();
}

// ── handlers ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
let _pbuySearchTimer=null;
window.pbuyTab=function(t){
  if(!pbuyCanLook())return;
  _pbuy.tab=(t==='recent'||t==='erp')?t:'record';_pbuy.msg=null;_pbuy.voidId='';
  _pbuyEnsure();
  const b=document.getElementById('fulfill-body');if(b)b.innerHTML=_pbuyInnerHTML();
};
window.pbuyReload=function(){pbuyReloadAll();_pbuyRepaint();};   // (never the same name as a top-level function: that would replace itself)
window.pbuySearchInput=function(v){
  const f=_pbuyForm();f.q=String(v==null?'':v);
  clearTimeout(_pbuySearchTimer);
  _pbuySearchTimer=setTimeout(()=>{
    _pbuy.hits=(_pbuyHaveCore()&&_pbuy.prod.state==='ok'&&f.q.trim())?pbuySearch(_pbuy.prod.rows,f.q,{limit:8}):[];
    _pbuySet('pbuy-hits',_pbuyHitsHTML());
  },150);
};
window.pbuySearchEnter=function(){
  const f=_pbuyForm();
  if(_pbuyHaveCore()&&_pbuy.prod.state==='ok'&&f.q.trim())_pbuy.hits=pbuySearch(_pbuy.prod.rows,f.q,{limit:8});
  if(_pbuy.hits[0])window.pbuyPick(String(_pbuy.hits[0].id));
};
window.pbuyPick=function(id){
  const f=_pbuyForm();
  f.variantId=(typeof id==='string'&&_PBUY_VAR_RE.test(id)&&_pbuyVariantOf(id))?id:'';
  const pv=f.variantId?_pbuyVariantOf(f.variantId):null;
  f.pickPrice=pv&&typeof pv.price==='number'?pv.price:null;
  if(f.variantId){f.q='';_pbuy.hits=[];}
  _pbuy.msg=null;
  _pbuyRepaintForm();
};
function _pbuyRepaintForm(){const b=document.getElementById('fulfill-body');if(b&&_pbuy.tab==='record')b.innerHTML=_pbuyInnerHTML();}
window.pbuyQty=function(v){_pbuyForm().qty=String(v==null?'':v);_pbuy.msg=null;_pbuySet('pbuy-sum',_pbuySumHTML());_pbuyGoState();};
window.pbuyEmpInput=function(v){
  const f=_pbuyForm();f.empQ=String(v==null?'':v);
  _pbuySet('pbuy-ehits',_pbuyEmpHitsHTML());
};
window.pbuyEmpPick=function(id){
  const f=_pbuyForm();
  const e=(typeof id==='string'&&_PBUY_EMP_RE.test(id))?_pbuyEmpOf(id):null;
  _pbuy.msg=null;
  if(e&&e.active===true&&!_pbuyGradeOk(e)){   // shown in the list but disabled: a call that gets here anyway is refused out loud
    _pbuy.msg={kind:'err',text:(e.name||'This person')+': '+_PBUY_NOGRADE_WHY};
    _pbuySet('pbuy-msg',_pbuyMsgHTML());
    return;
  }
  f.empId=e&&e.active===true?id:'';f.empQ='';
  _pbuy.open={empId:'',n:null,state:'idle'};
  _pbuyRepaintForm();
  if(f.empId)_pbuyLoadOpenFor(f.empId);
};
// Enter in the employee box picks the person when exactly ONE can be picked; with several it does nothing (it never chooses for you).
window.pbuyEmpEnter=function(){
  const f=_pbuyForm();
  if(f.empId||_pbuy.dir.state!=='ok'||!f.empQ.trim())return;
  const hits=_pbuyEmpMatches(_pbuyEmpPool(),f.empQ);
  if(hits.length===1)window.pbuyEmpPick(String(hits[0].employeeId));
};
// F2: warn on the Record form when the person already has as many open lines (recorded purchases + unapplied credits) as one payslip can bill.
// A SERVER read, never blocks and never fails the form: a failed read simply shows no warning.
async function _pbuyLoadOpenFor(empId){
  if(typeof pbuyOpenLines!=='function')return;
  _pbuy.open={empId,n:null,state:'loading'};
  let n=null;
  try{n=pbuyOpenLines(await _pbuyFetchFor(empId),empId);}catch(_){n=null;}
  if(_pbuy.open.empId!==empId||_pbuyForm().empId!==empId)return;      // the person changed while it was reading
  _pbuy.open={empId,n,state:n===null?'error':'ok'};
  _pbuySet('pbuy-open',_pbuyOpenWarnHTML());
}
function _pbuyOpenWarnHTML(){
  const o=_pbuy.open,cap=typeof PBUY_MAX_ITEMS_PER_SLIP!=='undefined'?PBUY_MAX_ITEMS_PER_SLIP:18;
  if(!o||o.state!=='ok'||typeof o.n!=='number'||o.n<cap||_pbuyForm().empId!==o.empId)return '';
  return '<div class="pbuy-err" role="status">This person already has '+_pbuyEsc(o.n)+' open purchase lines. One payslip bills at most '+_pbuyEsc(cap)+', so the newest ones will wait for the next payslip. You can still record this one.</div>';
}
window.pbuyDate=function(v){_pbuyForm().date=String(v==null?'':v);_pbuy.msg=null;_pbuySet('pbuy-msg','');};
window.pbuyNote=function(v){_pbuyForm().note=String(v==null?'':v);};
function _pbuyGoState(){const b=document.getElementById('pbuy-go');if(b)b.disabled=!(_pbuyQuote().m&&!_pbuy.busy);_pbuySet('pbuy-why',_pbuyGoWhyHTML());}
window.pbuySubmit=async function(){
  if(!pbuyCanSee()||_pbuy.busy)return null;
  const f=_pbuyForm(),q=_pbuyQuote();
  if(!q.m){_pbuy.msg={kind:'err',text:q.why};_pbuySet('pbuy-msg',_pbuyMsgHTML());return null;}
  const b=document.getElementById('pbuy-go');if(b)b.disabled=true;
  const r=await pbuyRecord({id:f.id,employeeId:f.empId,variantId:f.variantId,qty:f.qty.trim(),date:f.date,note:f.note,expect:{unitPrice:q.unitPrice,discountPct:q.m.discountPct}});
  if(r.ok){
    const rec=r.record||{};
    _pbuy.msg={kind:'ok',text:(r.already?'Already saved. ':'Recorded. ')+(rec.employeeName||'')+' — '+(rec.articleName||'')+' × '+(rec.qty||'')+': employee pays '+_pbuyRs(rec.finalPrice)+'. The stock still has to be deducted in the ERP.'};
    _pbuy.form=_pbuyNewForm();_pbuy.hits=[];_pbuy.ehits=[];
    if(!r.already)window.pbuyPrintBill(Object.assign({},rec,{_id:r.id}));   // the bill opens by itself; Recent has a Bill button to reprint
  }else{
    _pbuy.msg={kind:'err',text:r.text||_PBUY_MSG[r.code]||'Not saved.'};
    if(r.code==='price-changed'){_pbuy.msg.text=_PBUY_MSG['price-changed']+' Now: '+_pbuyRs(r.current&&r.current.finalPrice)+' ('+(r.current?r.current.discountPct:'')+' % off).';}
  }
  _pbuyRepaintForm();
  return r;
};
window.pbuyFilter=function(k,v){
  if(k!=='person'&&k!=='status'&&k!=='from'&&k!=='to')return;
  _pbuy.filt[k]=String(v==null?'':v);
  const b=document.getElementById('fulfill-body');
  if(!b)return;
  b.innerHTML=_pbuyInnerHTML();
  if(k==='person'){   // the list repaints, so give the text box (and its caret) back
    const e=document.getElementById('pbuy-fp');
    if(e&&typeof e.focus==='function'){e.focus();try{e.setSelectionRange(e.value.length,e.value.length);}catch(_){}}
  }
};
window.pbuyVoidOpen=function(id){if(!pbuyCanVoid()||!_PBUY_ID_RE.test(String(id)))return;_pbuy.voidId=id;_pbuy.voidReason='';_pbuyRepaintList();};
window.pbuyVoidReason=function(v){_pbuy.voidReason=String(v==null?'':v);};
window.pbuyVoidCancel=function(){_pbuy.voidId='';_pbuy.voidReason='';_pbuyRepaintList();};
function _pbuyRepaintList(){const b=document.getElementById('fulfill-body');if(b)b.innerHTML=_pbuyInnerHTML();}
window.pbuyVoidGo=async function(){
  const id=_pbuy.voidId;if(!id)return null;
  const r=await pbuyVoid(id,_pbuy.voidReason);
  if(r.ok){_pbuy.voidId='';_pbuy.voidReason='';if(typeof showToast==='function')showToast('Purchase voided'+(r.note==='billed'?' — a credit was created for the next payslip.':'.'));}
  else if(typeof showToast==='function')showToast(r.text||'Not voided.');
  _pbuyRepaintList();
  return r;
};
window.pbuyErpDone=async function(id){
  const r=await pbuyErpConfirm(id);
  if(!r.ok&&typeof showToast==='function')showToast(r.text||'Not confirmed.');
  _pbuyRepaintList();return r;
};
window.pbuyErpBack=async function(id){
  const r=await pbuyErpReturn(id);
  if(!r.ok&&typeof showToast==='function')showToast(r.text||'Not saved.');
  _pbuyRepaintList();return r;
};
