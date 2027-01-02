/* QC Department, M3 (18 Dec 2026): the ENTRY LOG. Names: qcw / _qcw / QCW_. Classic script, loaded after js/production.js and js/ph-qc-write.js
   (every cross-file call happens at call time and is typeof-guarded: without this file the writers save exactly what they saved before).

   WHAT: every QC save on a NEW-STYLE (flow:2) PO also writes ONE immutable document po_qc_entries/{PO-nnn}-{R|D}-{13-digit ms}-{4 chars} in the
   SAME transaction as the PO / lot write, and moves pos.qcEntryCount up by exactly one (the rules bind the two: firestore.rules qcEntryCreateOk).
     type 'receive'  one per received lot (phQcAddLot); lotId + sizes + total
     type 'disp'     one per disposition save (window.qcRecord); size + buckets{passed,rafu,washing,alteration,bstock} + total
   Other entry types (transfer, box, rework, close) are NOT logged yet (deferred; NOTES.md Next).
   "VERIFIED STAMP" = the server-bound audit stamp: `by` is the signed-in caller (rules phBy), `byUid` is the caller's uid, `at` is the client clock
   within 5 minutes of the server clock, `day` / `month` are the PKT calendar day / month of `at`, `dev` is free text. It is NOT a second person's sign-off.
   LEGACY POs (no `flow` key, or flow != 2) get NO entry and their PO rows are written byte-for-byte as before. People who are not QC ops
   (rules isQcOps = afnan, ammar, mustafa, faizan, haris) save the PO as before and write no entry (the rules would refuse the entry).
   VOID: an entry is never edited or deleted; a void changes only status / voidedAt / voidedBy / voidReason. Own entry within 24 hours, a manager any
   time, reason of 3+ characters. Guard order lot <- disposition <- (transfer | boxing | rework resolution): a disposition cannot be voided while pieces
   it produced are already transferred, boxed or resolved in rework; a lot cannot be voided while sorted / transferred pieces depend on it (the
   existing phQcVoidLot guard, a manager can override with a reason). A voided disposition appends NEGATIVE compensating rows to qcDispositions
   (voidOf = the disposition id; the same shape the data check already reads as a void row); a voided lot appends negative receipts (existing). */

const QCW_AT_WINDOW_MS=300000;            // the rules bind `at` to +-5 minutes of the server clock (qcEntryAtOk)
const QCW_VOID_WINDOW_MS=86400000;        // own entry, 24 hours; a manager any time
const QCW_REASON_MIN=3;
const QCW_TAG=Object.freeze({receive:'R',disp:'D'});
const QCW_ENTRY_RE=/^(PO-\d{3,})-(R|D)-(\d{13})-([A-Za-z0-9]{4})$/;
const QCW_LOT_RE=/^(PO-\d{3,})-(\d{13})-([A-Za-z0-9]{4})$/;
const QCW_BUCKETS=Object.freeze(['passed','rafu','washing','alteration','bstock']);   // the disposition buckets an entry may name (the rules allow 1..5 keys)

function _qcwStr(x,max){return typeof x==='string'?x.trim().slice(0,max):'';}
function _qcwUid(){
  try{return(typeof session!=='undefined'&&session&&session.uid)||(typeof auth!=='undefined'&&auth&&auth.currentUser&&auth.currentUser.uid)||'';}catch(e){return'';}
}
function _qcwDev(){
  const w=typeof innerWidth==='number'?innerWidth:1200;
  return((w<768?'phone':'pc')+' '+(typeof currentPage==='string'?currentPage:'')).trim().slice(0,60);
}
// Does a save by `u` on `po` write an entry? flow:2 only, and only the people the rules let write one (isQcOps).
function qcwLogs(po,u){
  return!!po&&po.flow===2&&typeof phCanQcOps==='function'&&phCanQcOps(u)===true;
}
// PO-nnn-R-<ms>-<rand4>; null when a part is malformed
function qcwEntryId(poId,type,now,rand){
  const tag=QCW_TAG[type];
  if(!tag||!/^PO-\d{3,}$/.test(String(poId))||!/^\d{13}$/.test(String(now))||!/^[A-Za-z0-9]{4}$/.test(String(rand)))return null;
  return poId+'-'+tag+'-'+now+'-'+rand;
}
function qcwParseEntryId(id){
  const m=QCW_ENTRY_RE.exec(String(id==null?'':id));
  return m?{poId:m[1],type:m[2]==='R'?'receive':'disp',now:m[3],rand:m[4]}:null;
}
// the lot a 'receive' entry belongs to, and the entry of a lot (same ms + rand): PO-nnn-<ms>-<rand4> <-> PO-nnn-R-<ms>-<rand4>
function qcwLotIdOf(entryId){const p=qcwParseEntryId(entryId);return p&&p.type==='receive'?p.poId+'-'+p.now+'-'+p.rand:null;}
function qcwLotEntryId(lotId){const m=QCW_LOT_RE.exec(String(lotId==null?'':lotId));return m?m[1]+'-R-'+m[2]+'-'+m[3]:null;}
// the classic disposition id (QCD-<ms>-<rand>) the rows of a 'disp' entry carry
function qcwDispIdOf(entryId){const p=qcwParseEntryId(entryId);return p&&p.type==='disp'?'QCD-'+p.now+'-'+p.rand:null;}

function _qcwPkt(now){
  const day=typeof phDay==='function'?phDay(now):null;
  return day?{day:day,month:day.slice(0,7)}:null;
}
/* The entry document of one save, or {error}. po = the LIVE PO (read inside the transaction). ctx {u,name,now,uid?}.
   f = {type:'receive', id, lotId, sizes, total} | {type:'disp', id, size, buckets, total}. */
function qcwBuild(poId,po,ctx,f){
  const type=f&&f.type;
  if(!QCW_TAG[type])return{error:'unknown QC entry type'};
  if(!f.id||qcwParseEntryId(f.id)===null||qcwParseEntryId(f.id).poId!==poId||qcwParseEntryId(f.id).type!==type)return{error:'bad QC entry id'};
  const uid=ctx.uid||_qcwUid();
  if(!uid)return{error:'This device does not know who is signed in (no user id), so the entry cannot be stamped. Reload and sign in again.'};
  const pk=_qcwPkt(ctx.now);if(!pk)return{error:'bad time for the QC entry'};
  const total=Number(f.total);
  if(!(total>=1)||Math.floor(total)!==total)return{error:'a QC entry needs a whole number of pieces'};
  const d={poId:poId,type:type,status:'live',flow:2,by:ctx.u,byName:_qcwStr(ctx.name||ctx.u,60),byUid:uid,at:ctx.now,day:pk.day,month:pk.month,dev:_qcwDev(),total:total};
  if(typeof po.code==='string'&&po.code)d.code=po.code.slice(0,60);
  if(typeof po.name==='string'&&po.name)d.article=po.name.slice(0,120);
  const cm=po.cutMaster||(po.cutEntry&&po.cutEntry.master)||'';
  if(typeof cm==='string'&&cm)d.cutMaster=cm.slice(0,60);
  d.firstRecvAt=typeof po.qcStartedAt==='number'?po.qcStartedAt:(f.firstRecvAt||ctx.now);
  if(type==='receive'){d.lotId=f.lotId;d.sizes=JSON.parse(JSON.stringify(f.sizes||{}));
    if(Array.isArray(f.bundles)&&f.bundles.length)d.bundles=JSON.parse(JSON.stringify(f.bundles));}   // QC flow v1: a new lot's bundle numbers (the v2 rules: a list of at most 60)
  else{
    const bk=Object.keys(f.buckets||{});
    if(!bk.length||bk.some(function(k){return QCW_BUCKETS.indexOf(k)<0;}))return{error:'a disposition entry names only the five buckets'};
    d.size=f.size;d.buckets=JSON.parse(JSON.stringify(f.buckets));
    if(typeof f.fault==='string'&&f.fault)d.fault=f.fault.slice(0,40);   // QC flow v1: the fault type of a sort (the one type, or 'mixed'); the v2 rules allow fault (1 to 40 characters)
  }
  if(typeof f.note==='string'&&f.note.trim())d.note=f.note.trim().slice(0,200);   // QC flow v1: the person's tag "[emp ...]" (the v2 rules: note up to 200)
  return{id:f.id,data:d};
}
// the PO's qcEntryCount after one more entry
function qcwNextCount(po){return(Number(po&&po.qcEntryCount)||0)+1;}

/* ── void ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────── */
// Who may void: a manager any time; the person who made it within 24 hours. -> '' or a sentence.
function qcwVoidWho(entry,u,now,pin){
  if(typeof phCanManage==='function'&&phCanManage(u)===true)return'';
  if(pin!==false&&typeof qcv1VoidAnyOk==='function'&&qcv1VoidAnyOk(u,pin,now))return'';   // QC flow v1 (switch on, review 3 item 4): the QC manager's chain may void a sort someone else made (false with the switch off)
  // QC flow v1 (review 6): a SHARED station login is one login for every checker (entry.by === u for all of them), so the PERSON of the PIN is judged: a checker's PIN takes back only THEIR OWN entry
  // (byName carries the person); someone else's needs the QC manager's PIN (above) or an owner / the Operations Manager on their own login. pin === false (a screen asking, an undo) skips this.
  if(pin&&typeof pin==='object'&&typeof qcfStampRequired==='function'&&qcfStampRequired(u)===true&&typeof qcv1Who==='function'){
    const w=qcv1Who(u,pin,now);
    if(!w.error&&w.employeeId&&entry.byName!==w.byName)return'Only the QC manager can void an entry someone else made. Ask them.';
  }
  if(entry.by!==u)return'Only a manager can void an entry someone else made.';
  if(now-(typeof entry.at==='number'?entry.at:0)>QCW_VOID_WINDOW_MS)return'Your entry is more than 24 hours old; only a manager can void it now.';
  return'';
}
// The negative rows that take a disposition back (one per row of the entry). The id of a row = the id of the row it cancels, with QCV- in front.
function qcwDispVoidRows(po,dispId,stamp,ts,by){
  const rows=[];
  (Array.isArray(po.qcDispositions)?po.qcDispositions:[]).forEach(function(e){
    if(!e||e.dispId!==dispId||e.voidOf||!(Number(e.qty)>0))return;
    rows.push(Object.assign({id:'QCV-'+e.id,dispId:dispId,voidOf:dispId,src:e.id,size:e.size,kind:e.kind,qty:-Number(e.qty),ts:ts,by:by},stamp||{}));
  });
  return rows;
}
// What voiding a disposition would leave behind on the LIVE PO -> '' or a sentence naming the size, the figures and what to undo first.
// Guard order lot <- disposition <- (transfer | boxing | rework resolution): the three are checked on the PO as it would be AFTER the void.
function qcwDispVoidProblem(po,rows){
  if(typeof qcBarcodeReadyBySize!=='function'||typeof qcBstockBySize!=='function'||typeof poTransferredBySize!=='function'||typeof _qcSum!=='function')return'The QC page code did not load, so a disposition cannot be checked. Reload the page.';
  if(!rows.length)return'This disposition has no rows left on the PO (it may already be cancelled).';
  const after=Object.assign({},po,{qcDispositions:(Array.isArray(po.qcDispositions)?po.qcDispositions:[]).concat(rows)});
  const sizes=[];rows.forEach(function(r){if(sizes.indexOf(r.size)<0)sizes.push(r.size);});
  const rw=['rafu','washing','alteration'];
  for(let i=0;i<sizes.length;i++){
    const sz=sizes[i];
    const ready=qcBarcodeReadyBySize(after)[sz]||0,tr=poTransferredBySize(after)[sz]||0;
    if(tr>ready)return tr+' pcs of size '+sz+' are already on a stock transfer; voiding this disposition would leave only '+ready+' ready. '+(typeof qcv1On==='function'&&typeof session!=='undefined'&&session&&qcv1On(session.u)?'A transfer cannot be cancelled in the app yet. Ask the QC manager.':'Undo the transfer first.');
    const bs=qcBstockBySize(after)[sz]||0,boxed=Number(po.bsBoxed&&po.bsBoxed[sz])||0;
    if(boxed>bs)return boxed+' pcs of size '+sz+' are already in B-stock cartons; voiding this disposition would leave only '+bs+' B-stock pieces. Take them out of the carton first.';
    const m=_qcSum(after),z=function(k){return(m[sz]&&m[sz][k])||0;};
    const init=z('rafu')+z('washing')+z('alteration'),res=z('rework_to_barcode')+z('rework_to_bstock');
    if(res>init)return'Rework of size '+sz+' has already been resolved ('+res+' pcs); voiding this disposition would leave only '+init+' in rework. Undo the rework resolution first.';
    const grp=typeof _qcReworkGroups==='function'?_qcReworkGroups(po,sz):[];
    for(let j=0;j<rows.length;j++){
      const r=rows[j];
      if(r.size!==sz||rw.indexOf(r.kind)<0)continue;
      const g=grp.filter(function(x){return x.id===r.src;})[0];
      if(g&&g.tagged>0)return g.tagged+' pcs of the '+r.kind+' group of size '+sz+' have already been resolved. Undo the rework resolution first.';
    }
  }
  return'';
}
/* Void one entry. 'receive' = void the lot (phQcVoidLot voids the entry in its own transaction); 'disp' = a transaction that marks the entry void and
   appends the compensating rows to the PO. opts {now, actor, override} (override is for the lot of a receive entry: a manager with a reason).
   -> {ok:true,...} | {ok:false,code,error} */
async function qcwVoidEntry(entryId,reason,opts){
  const o=opts||{},a=typeof _phActor==='function'?_phActor(o):{u:(typeof session!=='undefined'&&session&&session.u)||'',name:(typeof session!=='undefined'&&session&&session.name)||''};
  const fail=function(code,error){return{ok:false,code:code,error:error};};
  const P=qcwParseEntryId(entryId);
  if(!P)return fail('invalid','Not a QC entry id: '+entryId);
  if(typeof phCanQcOps!=='function'||phCanQcOps(a.u)!==true)return fail('forbidden','Your account cannot void QC entries.');
  const why=_qcwStr(reason,500);
  if(why.length<QCW_REASON_MIN)return fail('invalid','A reason of at least '+QCW_REASON_MIN+' characters is needed to void an entry.');
  if(P.type==='receive'){
    if(typeof phQcVoidLot!=='function')return fail('missing','The lot void writer did not load.');
    return phQcVoidLot(qcwLotIdOf(entryId),why,o);
  }
  if(typeof navigator!=='undefined'&&navigator&&navigator.onLine===false)return fail('offline','No connection. Voiding is a transaction, which cannot be queued - nothing was changed.');
  {const cr=typeof qcv1ClockReady==='function'?qcv1ClockReady(a.u):null;if(cr)await cr;}   // QC flow v1 (switch on): the server-synced clock is read before the time of this save is taken (outside review 3, finding 7)
  const poId=P.poId,dispId=qcwDispIdOf(entryId);
  try{
    const eref=doc(db,'po_qc_entries',entryId),pref=doc(db,'pos',poId);
    let out=null;
    await runTransaction(db,async function(tx){
      out=null;
      // the time of THIS attempt: the server-synced time with the switch on (the rules hold voidedAt within 5 minutes of the server), else what it always was
      const now=typeof _phQcwNowOf==='function'?_phQcwNowOf(o,a.u):(typeof _phNowOf==='function'?_phNowOf(o):Date.now());
      const es=await tx.get(eref);
      if(!es||!es.exists())throw _qcwRefuse('missing','QC entry '+entryId+' does not exist.');
      const E=es.data()||{};
      if(E.poId!==poId||E.type!=='disp')throw _qcwRefuse('refused','QC entry '+entryId+' is not a disposition of '+poId+'.');
      if(E.status!=='live')throw _qcwRefuse('refused','QC entry '+entryId+' is already void.');
      const w=qcwVoidWho(E,a.u,now,o.pin);if(w)throw _qcwRefuse('forbidden',w);
      const ps=await tx.get(pref);
      if(!ps||!ps.exists())throw _qcwRefuse('missing','PO '+poId+' does not exist.');
      const po=ps.data()||{};
      if(po.flow!==2)throw _qcwRefuse('refused','PO '+poId+' is not a new-style PO.');
      // QC flow v1 (switch off = null, nothing changes): a void is a save too, so it needs the PIN of the person who does it (outside review 3, finding 7)
      const sg=typeof qcv1StampFor==='function'?qcv1StampFor(po,a.u,o.pin,now):null;
      if(sg&&sg.error)throw _qcwRefuse('pin',sg.error);
      const stamp=Object.assign(typeof _qcRowStamp==='function'?_qcRowStamp(po,now):{},sg&&sg.employeeId?qcv1RowExtra(sg):{});
      const rows=qcwDispVoidRows(po,dispId,stamp,new Date(now).toISOString(),(sg&&sg.byName)||a.name||a.u);
      const pr=qcwDispVoidProblem(po,rows);if(pr)throw _qcwRefuse('refused',pr);
      const merged=(Array.isArray(po.qcDispositions)?po.qcDispositions:[]).concat(rows);
      const epatch={status:'void',voidedAt:now,voidedBy:a.u,voidReason:why};
      tx.update(eref,epatch);
      tx.update(pref,{qcDispositions:merged});
      out={merged:merged,entry:Object.assign({},E,epatch),rows:rows};
    });
    if(typeof _qcPatchPo==='function')_qcPatchPo(poId,{qcDispositions:out.merged});
    if(typeof logActivity==='function'){try{Promise.resolve(logActivity('QC disposition voided',poId+' '+out.rows.map(function(r){return r.size+' '+r.kind+'×'+(-r.qty);}).join(', ')+' by '+(a.name||a.u)+' - '+why)).catch(function(){});}catch(e){}}
    return{ok:true,id:poId,entryId:entryId,entry:out.entry,rows:out.rows};
  }catch(e){
    if(e&&e.qcwRefusal)return fail(e.qcwRefusal.code,e.qcwRefusal.error);
    const code=e&&e.code,msg=String(e&&e.message||e);
    if(code==='permission-denied')return fail('permission','Refused by the database rules. The po_qc_entries rules need publishing by the rules publisher (Afnan\'s session); tell them, then retry. If they are published, check this device\'s clock (an entry is refused when the clock is more than '+Math.round(QCW_AT_WINDOW_MS/60000)+' minutes off).');
    return fail('failed','Could not save ('+msg+').');
  }
}
function _qcwRefuse(code,error){const e=new Error(error);e.qcwRefusal={code:code,error:error};return e;}
