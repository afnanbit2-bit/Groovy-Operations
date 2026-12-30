/* vendor-accounts-data.js: reads and saves the vendor accounts for the screen (rules and arithmetic: js/vendor-accounts-core.js). Prefix vad. The three people of the vendor accounts use it, Mustafa too, so it reads only what
   his login may: the marked vendors, the book, and POs the app holds already. Never maLoad. A read or a save that fails throws, with a text for the person; e.stale means somebody else saved first and the book was read again. */
let vadData=null;   // {parties, book}, or null: not read yet
const vadCanWrite=()=>['afnan','ammar','mustafa'].includes(session&&session.u);
const vadMeta=()=>({by:session.u,at:Date.now()});
const _vadAll=async q=>(await getDocs(q)).docs.map(d=>Object.assign({},d.data(),{id:d.id}));
const _vadBook=()=>getDocs(collection(db,'ma_vendor_book')).then(r=>r.docs.map(d=>d.data()));
async function vadLoad(){
  const [parties,book]=await Promise.all([_vadAll(query(collection(db,'ma_parties'),where('desk','==',true))),_vadBook()]);
  return vadData={parties,book};
}
const vadLines=()=>vacLines({pos:allPOs,parties:vadData.parties,book:vadData.book});

/* Saves one answer of the core, or several {col,id,data,was,merge} together: all or nothing, and only where the stored document is still the one the person saw. Returns the first document. */
const _vadMark=d=>d?JSON.stringify([d.rev||0,d.status||'',(d.attachments||[]).length,d.updatedAt||0]):'';
async function vadSave(w){
  if(w.error)throw new Error(w.error);
  if(!vadCanWrite())throw new Error('Only Afnan, Ammar and Mustafa record here.');
  const writes=[].concat(w).map(x=>Object.assign({col:'ma_vendor_book'},x,{ref:doc(db,x.col||'ma_vendor_book',x.id)}));
  try{
    await runTransaction(db,async tx=>{
      for(const x of writes){
        const now=await tx.get(x.ref),d=now.exists()?now.data():null;
        if(x.merge?!d:_vadMark(d)!==_vadMark(x.was))throw Object.assign(new Error('Somebody else changed this a moment ago. Look at it again, then save.'),{stale:true});
      }
      writes.forEach(x=>{const d=JSON.parse(JSON.stringify(x.data));if(x.merge)tx.set(x.ref,d,{merge:true});else tx.set(x.ref,d);});
    });
  }catch(e){if(e.stale)await vadLoad();throw e;}
  const put=(list,d,is)=>{const i=list.findIndex(is);if(i<0)list.push(d);else list[i]=d;};
  if(vadData)writes.forEach(x=>{if(x.col==='ma_vendor_book')put(vadData.book,x.data,b=>b.no===x.id);if(x.col==='ma_parties')put(vadData.parties,x.data,p=>p.id===x.id);});
  maLoaded=false;   // the owners' books read again when they are next opened
  return writes[0].data;
}
/* What needs no person, saved when one of the three opens the page: bills with a remembered price, and pieces after cutting. {saved: how many, failed:[{id,error}], ask: the changes that need a yes, see vacPieceEdits} */
let _vadAutoRun=null;
function vadAuto(){
  return _vadAutoRun=_vadAutoRun||(async()=>{
    const out={saved:0,failed:[],ask:[]};
    try{
      const l=vadLines(),e=vacPieceEdits(l,vadMeta());out.ask=e.ask;
      if(vadCanWrite())for(const w of vacAutoBills(l,vadMeta()).concat(e.save))try{await vadSave(w);out.saved++;}catch(x){if(!x.stale)out.failed.push({id:w.id,error:x.message});}   // stale: another phone saved the same
    }finally{_vadAutoRun=null;}
    return out;
  })();
}

/* ── Set up the four vendors (Afnan and Ammar). vadSetupRead reads fresh and gives the rows of vacSetupPlan; vadSetup saves one of them, x as vacSetup takes it. ── */
let _vadPlan=null;
async function vadSetupRead(){
  _vadPlan=null;
  const [parties,book,docs,settings,stores]=await Promise.all([_vadAll(collection(db,'ma_parties')),_vadBook(),_vadAll(query(collection(db,'ma_journal'),where('kind','==','opening'))).then(l=>l.map(d=>Object.assign({dt:'journal'},d))),_vadAll(collection(db,'ma_settings')),acctStoreVendors()]);
  _vadPlan={pos:allPOs,parties,book,docs,settings:settings.find(x=>x.id==='main')||null,stores,today:vacToday()};
  return vacSetupPlan(_vadPlan);
}
async function vadSetup(x){
  const r=vacSetup(x,vadMeta(),_vadPlan);
  if(r.error)return r;
  await vadSave(r.writes);
  _acctLoaded=false;await vadLoad();   // Store Accounts reads again too, and shows the vendor no more
  return{party:r.party};
}
/* The old rows of a vendor in Store Accounts, to look at only ("Before <day>, store book"): {rows, balance} of acctStoreBook. */
async function vadStoreBook(party){
  const ids=party.deskStores||[],[lists,marks]=await Promise.all([Promise.all(ids.map(id=>fsQueryWhere('acct_entries','vendorId',id,5000))),Promise.all(ids.map(id=>getDoc(doc(db,'acct_vendors',id))))]);
  return acctStoreBook([].concat(...lists),Math.min(...marks.map(m=>m.exists()&&m.data().moved?m.data().moved.at:Infinity)));
}
