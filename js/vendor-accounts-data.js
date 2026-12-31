/* vendor-accounts-data.js: reads and saves the vendor accounts for the screen (rules and arithmetic: js/vendor-accounts-core.js). Prefix vad. For Afnan, Ammar and Mustafa; the test login looks only. It reads one collection, vendor_book, and
   the POs the app holds already; nothing of Master Accounts. A read or a save that fails throws, with a text for the person; e.stale means somebody else saved first and the book was read again.
   What a person typed wrong is not thrown: vadPay, vadProof and vadSetup give {error,field} back. */
let vadData=null;   // {book}, or null: not read yet
const vadCanWrite=()=>['afnan','ammar','mustafa'].includes(session&&session.u);
const vadMeta=()=>({by:session.u,at:Date.now()});
/* Without internet Firestore answers from the copy kept on the device, which may be days old. Money is never read from that. */
const _vadServer=s=>{if(s.metadata&&s.metadata.fromCache)throw Object.assign(new Error('offline'),{code:'unavailable'});return s;};
const vadLoad=async()=>vadData={book:_vadServer(await getDocs(collection(db,'vendor_book'))).docs.map(d=>d.data())};
const vadLines=()=>vacLines({pos:allPOs,book:vadData.book});

/* Saves one answer of the core, or several {col,id,data,was,merge} together: all or nothing, and only where the stored document is still the one the person saw. Returns the first document. */
const _vadMark=d=>d?JSON.stringify([d.rev,d.status]):'';
async function vadSave(w){
  if(w.error)throw new Error(w.error);
  if(!vadCanWrite())throw new Error('Only Afnan, Ammar and Mustafa record here.');
  const writes=[].concat(w).map(x=>Object.assign({col:'vendor_book'},x,{ref:doc(db,x.col||'vendor_book',x.id)}));
  try{
    await runTransaction(db,async tx=>{
      for(const x of writes){
        const now=await tx.get(x.ref),d=now.exists()?now.data():null;
        if(x.merge?!d:_vadMark(d)!==_vadMark(x.was))throw Object.assign(new Error('Somebody else changed this a moment ago. Look at it again, then save.'),{stale:true});
      }
      writes.forEach(x=>{const d=JSON.parse(JSON.stringify(x.data));if(x.merge)tx.set(x.ref,d,{merge:true});else tx.set(x.ref,d);});
    });
  }catch(e){if(e.stale)await vadLoad();throw e;}
  if(vadData)writes.filter(x=>x.col==='vendor_book').forEach(x=>{const b=vadData.book,i=b.findIndex(d=>d.no===x.id);if(i<0)b.push(x.data);else b[i]=x.data;});
  return writes[0].data;
}
/* What needs no person, saved when one of the three opens the page: bills with a remembered price, and pieces after cutting. {saved: how many, failed:[{id,error}], ask: the changes that need a yes, see vacPieceEdits}
   The POs it is about are read again first (one read each): a page that is open since the morning may hold them as they were before cutting, and would take a bill back to the old pieces. */
let _vadAutoRun=null;
const _vadDue=()=>{const l=vadLines(),e=vacPieceEdits(l,vadMeta());return{ask:e.ask,save:vacAutoBills(l,vadMeta()).concat(e.save)};};
async function _vadFresh(keys){
  const old=allPOs.filter(p=>p&&p.fbKey&&keys.includes(vacPoKey(p.id)));
  (await Promise.all(old.map(p=>getDoc(doc(db,'pos',p.fbKey))))).map(_vadServer).forEach((d,i)=>{const at=allPOs.indexOf(old[i]);if(at>=0&&d.exists())allPOs[at]=Object.assign({},d.data(),{fbKey:old[i].fbKey});});
}
function vadAuto(){
  return _vadAutoRun=_vadAutoRun||(async()=>{
    const out={saved:0,failed:[],ask:[]};
    try{
      let due=_vadDue();
      if(vadCanWrite()&&due.save.length+due.ask.length){await _vadFresh(due.save.map(w=>w.data.po).concat(due.ask.map(x=>x.line.po)));due=_vadDue();}
      out.ask=due.ask;
      if(vadCanWrite())for(const w of due.save)try{await vadSave(w);out.saved++;}catch(x){if(!x.stale)out.failed.push({id:w.id,error:x.message});}   // stale: another phone saved the same
    }finally{_vadAutoRun=null;}
    return out;
  })();
}

/* ── Payments. The proof goes up first and the payment is saved with it: a failed upload saves nothing, and a file whose payment was not saved is private and on no payment, so nobody can open it.
   vadPay(x,file): x as vacPayment takes it, file: the picked File, or null for cash. The same payment tried again keeps its number and its file, so it is saved once. The payment, or {error,field}. ── */
let _vadTry=null;   // the payment being saved: {key, file, no, proof}
async function vadPay(x,file){
  const key=JSON.stringify([x.vendor,x.amount,x.date,x.method,x.bill,x.note]),t=_vadTry&&_vadTry.key===key&&_vadTry.file===file?_vadTry:_vadTry={key,file,no:null,proof:null};
  const make=()=>vacPayment(Object.assign({},x,{no:t.no,proof:t.proof}),vadMeta(),vadData.book);
  const saved=()=>vadData.book.find(d=>d.no===t.no);
  if(saved()){_vadTry=null;return saved();}   // the first press did save it
  let w=make();
  if(file&&!t.proof&&(!w.error||w.field==='proof')){
    const u=await _vadUpload(file);if(u.error)return u;
    t.proof=u;w=make();
  }
  if(w.error)return w;
  t.no=w.id;
  try{await vadSave(w);}catch(e){if(!e.stale||!saved())throw e;}
  _vadTry=null;
  return saved();
}
/* Proof on a payment that is there, or another one in its place. The payment, or {error,field}. */
async function vadProof(row,file){
  const u=await _vadUpload(file);if(u.error)return u;
  const w=vacProof(row,u,vadMeta());
  return w.error?w:vadSave(w);
}
async function _vadUpload(file){
  if(!vadCanWrite())throw new Error('Only Afnan, Ammar and Mustafa record here.');
  if(!/^image\/|^application\/pdf$/.test(file.type)&&!/\.(heic|heif|pdf)$/i.test(file.name)||file.size>VAC_PROOF_MAX)return{error:_VAC_NOFILE,field:'proof'};
  const signed=await _maFn('vendor-proof',{action:'sign',file:{name:file.name,type:file.type,size:file.size}}),r=maAttachFromUpload(signed,await _maCloudUpload(signed,file,signed.name),vadMeta());
  return r.att||{error:r.error,field:'proof'};
}
/* A link to a proof of this payment, now or an earlier one (row.edits[i].before.proof). It works for 5 minutes. */
const vadProofUrl=async(row,proof)=>(await _maFn('vendor-proof',{action:'url',payment:row.no,file:maAttachRef(proof||row.proof)})).url;

/* ── Set up the four vendors (Afnan and Ammar). vadSetupRead reads fresh and gives the rows of vacSetupPlan; vadSetup saves one of them, x as vacSetup takes it: the vendor's row, or {error,field}. ── */
let _vadPlan=null;
async function vadSetupRead(){
  const [d,stores]=await Promise.all([vadLoad(),acctStoreVendors()]);
  return vacSetupPlan(_vadPlan={pos:allPOs,book:d.book,stores,today:vacToday()});
}
async function vadSetup(x){
  const r=vacSetup(x,vadMeta(),_vadPlan);
  if(r.error)return r;
  await vadSave(r.writes);
  _vadPlan.stores.forEach(v=>{if(r.vendor.stores.includes(v.id))v.moved=v.moved||{day:x.day};});   // not offered to the next vendor of the step
  _acctLoaded=false;   // Store Accounts reads again, and shows the vendor no more
  return r.vendor;
}
/* The old rows of a vendor in Store Accounts, to look at only ("Before <day>, store book"). vendor: its row: {rows, balance} of acctStoreBook. */
async function vadStoreBook(vendor){
  const ids=vendor.stores,[lists,marks]=await Promise.all([Promise.all(ids.map(id=>fsQueryWhere('acct_entries','vendorId',id,5000))),Promise.all(ids.map(id=>getDoc(doc(db,'acct_vendors',id))))]);
  return acctStoreBook([].concat(...lists),Math.min(...marks.map(_vadServer).map(m=>m.exists()&&m.data().moved?m.data().moved.at:Infinity)));
}
