/* vendor-accounts-data.js: reads and saves the vendor accounts for the screen (rules and arithmetic: js/vendor-accounts-core.js). Prefix vad. For Afnan, Ammar and Mustafa; the test login looks only. It reads one collection, vendor_book, and
   the POs and gate passes the app holds already; nothing of Master Accounts. A read or a save that fails throws, with a text for the person; e.stale means somebody else saved first and the book was read again (e.changed: what they did).
   What a person typed wrong is not thrown: vadPay, vadProof and vadSetup give {error,field} back. */
let vadData=null;   // {book, gone: POs with a bill that the server does not have any more, {"PO-1404":true}, null: not asked yet}, or null: not read yet
const vadCanWrite=()=>['afnan','ammar','mustafa'].includes(session&&session.u);
const vadMeta=()=>({by:session.u,at:Date.now()});
/* Without internet Firestore answers from the copy kept on the device, which may be days old. Money is never read from that. */
const _vadServer=s=>{if(s.metadata&&s.metadata.fromCache)throw Object.assign(new Error('offline'),{code:'unavailable'});return s;};
const vadLoad=async()=>vadData={book:_vadServer(await getDocs(collection(db,'vendor_book'))).docs.map(d=>d.data()),gone:vadData&&vadData.gone};
const vadLines=()=>vacLines({pos:allPOs,book:vadData.book,passes:allPasses,gone:vadData.gone});
/* What moved since a time, without reading every PO again: new POs, and the ones that were changed, cut or cancelled; new gate passes, and the ones with a return or closed. One read for each of the 7 questions, and one for each document that did move.
   A PO that was deleted is not among them: vadGone, _vadFresh and "Read again" see that. */
async function vadChanged(since){
  const iso=new Date(since).toISOString(),ask=async(c,f,v)=>_vadServer(await getDocs(query(collection(db,c),where(f,'>',v)))).docs,put=(all,k,d)=>{const i=all.findIndex(x=>x&&x[k]===d[k]);if(i<0)all.unshift(d);else all[i]=d;};
  const [p1,p2,p3,p4,g1,g2,back]=await Promise.all([ask('pos','ts',since),ask('pos','editedAt',iso),ask('pos','cutAt',iso),ask('pos','cancelledAt',iso),ask('gatepasses','ts',since),ask('gatepasses','closedAt',since),ask('returns','ts',since)]);
  const seen=new Set(g1.concat(g2).map(d=>d.id)),more=await Promise.all([...new Set(back.map(d=>d.data().gpNum))].filter(id=>id&&!seen.has(id)).map(id=>getDoc(doc(db,'gatepasses',id))));
  p1.concat(p2,p3,p4).forEach(d=>put(allPOs,'fbKey',Object.assign({},d.data(),{fbKey:d.id})));
  g1.concat(g2,more.map(_vadServer).filter(d=>d.exists())).forEach(d=>put(allPasses,'id',d.data()));
}
/* Bills made from a PO that is not in the app's list: the server is asked for each one (one read), and only its own answer counts as deleted. */
async function vadGone(){
  const has=new Set(allPOs.map(p=>p&&vacPoKey(p.id))),ids=[...new Set(vadData.book.filter(b=>b.kind==='bill'&&!b.hand&&b.status!=='void'&&!has.has(b.po)).map(b=>b.po))],gone={};
  (await Promise.all(ids.map(id=>getDoc(doc(db,'pos',id))))).map(_vadServer).forEach((d,i)=>{if(d.exists())allPOs.push(Object.assign({},d.data(),{fbKey:ids[i]}));else gone[ids[i]]=true;});
  vadData.gone=gone;
}
/* The rows of one vendor as they are now, right before money is saved (one read for each row of that vendor). What others changed meanwhile: vacNews. x: {vendor,bill}. */
async function vadNews(x){
  const was=vadData.book,now=_vadServer(await getDocs(query(collection(db,'vendor_book'),where('vendor','==',x.vendor)))).docs.map(d=>d.data()),has=new Set(now.map(d=>d.no));
  if(was.some(d=>d.vendor===x.vendor&&!has.has(d.no)))await vadLoad();   // a bill went to another vendor
  else vadData.book=was.filter(d=>!has.has(d.no)).concat(now);
  return vacNews(was,vadData.book,x);
}

/* Saves one answer of the core with its touch, or several {col,id,data,was,merge} together: all or nothing (w.same: rows that must not have changed either), and only where the stored document is still the one the person saw. Returns the first document. */
const _vadMark=d=>d?JSON.stringify([d.rev,d.status]):'';
async function vadSave(w){
  if(w.error)throw new Error(w.error);
  if(!vadCanWrite())throw new Error('Only Afnan, Ammar and Mustafa record here.');
  const writes=[].concat(...[].concat(w).map(x=>[].concat(x,x.touch||[]))).map(x=>Object.assign({col:'vendor_book'},x));
  try{await vadCommit(writes,w.same);}catch(e){if(e.stale){const was=vadData.book;await vadLoad();e.changed=vacNews(was,vadData.book,writes[0].data);}throw e;}
  if(vadData)writes.filter(x=>x.col==='vendor_book').forEach(x=>vadPut(vadData.book,x.data));
  return writes[0].data;
}
/* The transaction itself, also for the fabric book. */
const vadCommit=(writes,same)=>runTransaction(db,async tx=>{
  const kept=await Promise.all((same||[]).map(d=>tx.get(doc(db,'vendor_book',d.no)))),refs=writes.map(x=>doc(db,x.col,x.id));
  if(kept.some((s,i)=>_vadMark(s.exists()?s.data():null)!==_vadMark(same[i])))throw Object.assign(new Error('A bill on this invoice changed a moment ago. Press Update first, then pay.'),{stale:true});
  for(const [i,x] of writes.entries()){
    const now=await tx.get(refs[i]),d=now.exists()?now.data():null;
    if(x.merge?!d:_vadMark(d)!==_vadMark(x.was))throw Object.assign(new Error('Somebody else changed this a moment ago. Look at it again, then save.'),{stale:true});
  }
  writes.forEach((x,i)=>{const d=JSON.parse(JSON.stringify(x.data));if(x.merge)tx.set(refs[i],d,{merge:true});else tx.set(refs[i],d);});
});
const vadPut=(book,row)=>{const i=book.findIndex(d=>d.no===row.no);if(i<0)book.push(row);else book[i]=row;};
/* What needs no person, saved when one of the three opens the page: bills with a remembered price, and pieces after cutting. {saved: how many, failed:[{id,error}]}
   The POs it is about are read again first (one read each): a page that is open since the morning may hold them as they were before cutting, and would take a bill back to the old pieces. */
let _vadAutoRun=Promise.resolve();
const _vadDue=()=>{const l=vadLines();return vacAutoBills(l,vadMeta()).concat(vacPieceEdits(l,vadMeta()));};
async function _vadFresh(keys){
  const old=allPOs.filter(p=>p&&p.fbKey&&keys.includes(vacPoKey(p.id)));
  (await Promise.all(old.map(p=>getDoc(doc(db,'pos',p.fbKey))))).map(_vadServer).forEach((d,i)=>{const at=allPOs.indexOf(old[i]);if(at>=0)allPOs.splice(at,1,...d.exists()?[Object.assign({},d.data(),{fbKey:old[i].fbKey})]:[]);});
  if(old.some(p=>!allPOs.some(q=>q.fbKey===p.fbKey)))await vadGone();
}
function vadAuto(){   // one after the other: a run that was asked for while another is on sees what it left
  return _vadAutoRun=_vadAutoRun.catch(()=>{}).then(async()=>{
    const out={saved:0,failed:[]};let due=_vadDue();
    if(vadCanWrite()&&due.length){await _vadFresh(due.map(w=>w.data.po));due=_vadDue();}
    if(vadCanWrite())for(const w of due)try{await vadSave(w);out.saved++;}catch(x){if(!x.stale)out.failed.push({id:w.id,error:x.message});}   // stale: another phone saved the same
    return out;
  });
}

/* ── Payments. The proof goes up first and the payment is saved with it: a failed upload saves nothing, and a file whose payment was not saved is private and on no payment, so nobody can open it.
   vadPay(x,file): x as vacPayment takes it, without its line; for an invoice x.bill is its number; file: the picked File, or null for cash. The same payment tried again keeps its number and its file, so it is saved once.
   The payment, or {error,field}, or nothing saved and {changed: what others did meanwhile, vacNews} or {ask: vacPayAsk}. x.sure: the person said yes to that. ── */
let _vadTry=null;   // the payment being saved: {key, file, no, proof}
async function vadPay(x,file){
  const key=JSON.stringify([x.vendor,x.amount,x.date,x.method,x.bill,x.note]),t=_vadTry&&_vadTry.key===key&&_vadTry.file===file?_vadTry:_vadTry={key,file,no:null,proof:null};
  const make=()=>{const lines=vadLines(),inv=vadData.book.find(d=>d.no===x.bill&&d.kind==='invoice');return vacPayment(Object.assign({},x,{no:t.no,proof:t.proof,inv,lines,line:x.bill&&lines.find(l=>l.id===x.bill)}),vadMeta(),vadData.book);},saved=()=>vadData.book.find(d=>d.no===t.no);
  const changed=await vadNews(x),paper=vadData.book.find(d=>d.no===x.bill&&d.kind==='invoice');
  if(paper&&!saved()){await _vadFresh(Object.values(paper.lines).map(l=>l.po));await vadAuto();}   // a PO on it may be cancelled, deleted or cut since: then the invoice is out of date and is not paid
  if(saved()){_vadTry=null;return saved();}   // the first press did save it
  if(changed.length)return{changed};
  let w=make();if(w.error&&!(file&&w.field==='proof'))return w;
  const ask=!x.sure&&vacPayAsk(x,vadMeta(),vadData.book);if(ask)return{ask};
  if(file&&!t.proof){const u=await _vadUpload(file);if(u.error)return u;t.proof=u;}
  if(t.proof)w=make();
  if(w.error)return w;
  t.no=w.id;
  try{await vadSave(w);}catch(e){if(!e.stale||!saved())throw e;}
  _vadTry=null;
  return saved();
}
/* ── Invoices. Made on figures read a moment ago. When somebody else took the number or touched a bill in between, it is tried again on what is there now, so no number is given twice and no bill is on two. x as vinMake. ── */
async function vadInvoice(x){
  await vadNews(x);
  for(let i=0;;i++){
    const w=vinMake(x,vadMeta(),{book:vadData.book,lines:vadLines()});
    if(w.error)return w;
    try{return await vadSave(w);}catch(e){if(!e.stale||i>3)throw e;}
  }
}
/* The new figures on an open invoice. */
async function vadInvoiceUpdate(no){
  await vadNews(vadData.book.find(d=>d.no===no));
  const w=vinUpdate(vadData.book.find(d=>d.no===no),vadMeta(),{book:vadData.book,lines:vadLines()});
  return w.error?w:vadSave(w);
}
/* Proof on a payment that is there, or another one in its place. The payment, or {error,field}. */
async function vadProof(row,file){
  const u=await _vadUpload(file);if(u.error)return u;
  const w=vacProof(row,u,vadMeta(),vadData.book);
  return w.error?w:vadSave(w);
}
/* A big photo is made smaller first: 2,400 pixels on its long side are enough to read a slip. A picture that this browser cannot open goes up as it is. */
async function _vadSmall(file){
  if(!/^image\//.test(file.type)||file.size<2097152)return file;
  try{
    const img=await createImageBitmap(file),k=Math.min(1,2400/Math.max(img.width,img.height)),c=document.createElement('canvas');c.width=Math.round(img.width*k);c.height=Math.round(img.height*k);
    c.getContext('2d').drawImage(img,0,0,c.width,c.height);const b=await new Promise(ok=>c.toBlob(ok,'image/jpeg',.85));
    return b&&b.size<file.size?new File([b],file.name.replace(/\.[^.]*$/,'')+'.jpg',{type:'image/jpeg'}):file;
  }catch(e){return file;}
}
async function _vadUpload(picked){
  if(!vadCanWrite())throw new Error('Only Afnan, Ammar and Mustafa record here.');
  const file=await _vadSmall(picked);
  if(!/^image\/|^application\/pdf$/.test(file.type)&&!/\.(heic|heif|pdf)$/i.test(file.name)||file.size>VAC_PROOF_MAX)return{error:_VAC_NOFILE,field:'proof'};
  const signed=await _maFn('vendor-proof',{action:'sign',file:{name:file.name,type:file.type,size:file.size}}),r=maAttachFromUpload(signed,await _maCloudUpload(signed,file,signed.name),vadMeta());
  return r.att||{error:r.error,field:'proof'};
}
/* A link to a proof of this payment, now or an earlier one (row.edits[i].before.proof). It works for 5 minutes. */
const vadProofUrl=async(row,proof,book)=>(await _maFn('vendor-proof',{action:'url',book:book||'vendor_book',payment:row.no,file:maAttachRef(proof||row.proof)})).url;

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
