/* js/po-trims-save.js: the reads and the saves of a PO's trims. Prefix: trp. Loaded after js/po-trims-core.js (the rules); it uses _storeStockTx and _storeOnce of js/store.js.
   Every save is one transaction that judges the request again as it is on the server. What takes or gives stock carries a key (js/store-stock-core.js, ssAttempt): the same press after a lost
   answer finds its own movement and does nothing. Nobody is told "saved" before the server said so. docs/claude/po-trims.md */
const TRP_USERS=Object.freeze(['raees','afnan','ammar','mustafa']);                  // who changes. The other Store logins and the test login look
const trpCan=()=>typeof session!=='undefined'&&!!session&&TRP_USERS.includes(session.u);
const _trpD={at:0,run:null,asked:new Set(),done:new Set(),tries:{},passes:[],high:{},failed:false};
const _trpStop=t=>Object.assign(new Error(t),{say:t});
const trpUnknown='The server gave no answer, so it is not known if this was saved. Press the same button again: it does not count twice.';
const _trpSay=e=>e&&(e.say||/ is cancelled\. /.test(e.message)&&e.message)||(e&&(e.code==='permission-denied'||/insufficient permissions/i.test(e.message||''))?'The app did not allow this. Nothing was saved.':trpUnknown);
const trpPo=id=>allPOs.find(p=>p.id===id||p.fbKey===id)||null;
const trpReq=id=>allPoIssueRequests.find(r=>r.poId===id)||null;
const trpTpl=code=>code&&allTemplates.find(t=>t.productCode===code)||null;                // the first by id, as New PO takes it
const _trpGet=async q=>{const s=await getDocs(q);if(s.metadata&&s.metadata.fromCache)throw new Error('no answer from the server');return s.docs;};
const _trpIn=async(col,ids,field,...more)=>{const out=[];for(let i=0;i<ids.length;i+=30)out.push(_trpGet(query(collection(db,col),where(field||'poId','in',ids.slice(i,i+30)),...more)));return(await Promise.all(out)).flat().map(d=>Object.assign({},d.data(),{_id:d.id}));};
function _trpHold(r){const i=allPoIssueRequests.findIndex(x=>x.id===r.id);if(i>=0)allPoIssueRequests[i]=r;else allPoIssueRequests.unshift(r);_trpD.asked.add(r.poId);}
// The trims lists of these products as the server has them now.
async function _trpTplRead(codes){
  const l=await _trpIn('trim_templates',codes,'productCode');
  allTemplates=allTemplates.filter(t=>!codes.includes(t.productCode)).concat(l).sort((a,b)=>a._id<b._id?-1:1);
}
const trpOpts=()=>({find:_findItem,passes:_trpD.passes,tpl:trpTpl,high:po=>{const m=_trpD.high[po.id],p=po.priority;return p==='urgent'||m==='urgent'?0:p==='high'||m==='high'?1:2;}});
const trpList=()=>trpRows(allPOs,trpReq,trpOpts());
const trpUrgent=()=>_trpD.at?new Set(trpList().prepare.filter(r=>r.urgent).map(r=>r.po.id)).size:0;

/* The open new-style POs with their requests, the cancelled ones that still hold pieces, the gate passes of the garment dye POs that are cut, and the POs a manager marked. One read for each. At most once a minute. */
function trpLoad(force){
  if(_trpD.run)return _trpD.run;
  if(!force&&Date.now()-_trpD.at<60000)return Promise.resolve();
  _trpD.run=(async()=>{
    const open=['reserved','in_production'],key=p=>p.fbKey||p.id,docs=await _trpGet(query(collection(db,'pos'),where('flow','==',2),where('poStatus','in',open))),on=new Set(docs.map(d=>d.id));
    const gone=allPOs.filter(p=>p.flow===2&&open.includes(p.poStatus)&&!on.has(key(p))).map(key),now=await Promise.all(gone.map(_ponLive));
    // Never all cancelled POs: only those cancelled since the last look, and those whose request (all are in memory) still holds pieces. A PO that is found to be none of them is finished, and is not asked for again
    const held=[...new Set(allPoIssueRequests.filter(r=>(r.snapshot||[]).some(l=>l.issued>0)&&!trpPo(r.poId)&&!on.has(r.poId)&&!_trpD.done.has(r.poId)).map(r=>r.poId))].filter(Boolean),since=new Date((_trpD.at||Date.now())-864e5).toISOString();
    const[old,late]=await Promise.all([_trpIn('pos',held,'id',where('poStatus','==','cancelled')),_trpGet(query(collection(db,'pos'),where('cancelledAt','>=',since)))]);
    held.forEach(i=>_trpD.done.add(i));
    const back=old.concat(late.map(d=>Object.assign({},d.data(),{_id:d.id}))).filter(p=>trpNew(p)&&trpOff(p));back.forEach(({_id,...p})=>{_ponHold({...p,fbKey:_id});_trpD.done.delete(p.id);});
    docs.forEach(d=>_ponHold(Object.assign({},d.data(),{fbKey:d.id})));gone.forEach((k,i)=>_ponHold(now[i],k));
    const run=allPOs.filter(p=>p.flow===2&&open.includes(p.poStatus)),off=allPOs.filter(p=>p.flow===2&&trpOff(p)&&(gone.includes(key(p))||back.some(b=>b.id===p.id)||(q=>q&&(q.snapshot||[]).some(l=>l.issued>0))(trpReq(p.id)))),ids=run.concat(off).map(p=>p.id);
    const marks=_trpGet(query(collection(db,'po_marks'),where('marks.priority','in',['urgent','high']))).then(l=>{_trpD.high=Object.fromEntries(l.map(d=>[d.id,(d.data().marks||{}).priority]));}).catch(e=>console.warn('[po-trims] marks:',e&&e.message));
    const[reqs,passes]=await Promise.all([_trpIn('po_issue_requests',ids),_trpIn('gatepasses',run.filter(p=>trpDye(p)&&trpLive(p)).map(p=>p.id)),marks]);
    const got=new Set(reqs.map(r=>r.poId));ids.forEach(i=>_trpD.asked.add(i));
    allPoIssueRequests=allPoIssueRequests.filter(r=>got.has(r.poId)||!ids.includes(r.poId));reqs.forEach(_trpHold);_trpD.tries={};
    const none=run.filter(p=>p.code&&!((trpTpl(p.code)||{}).items||[]).length&&!trpTrimsOf(trpReq(p.id),p,null).length).map(p=>p.code);if(none.length)await _trpTplRead([...new Set(none)]);   // somebody may have made the list
    Object.assign(_trpD,{passes,at:Date.now(),failed:false});
  })().catch(e=>{console.warn('[po-trims] could not be read:',e);_trpD.failed=true;}).finally(()=>{_trpD.run=null;if(typeof trpLoaded==='function')trpLoaded();});
  return _trpD.run;
}
/* The requests of these POs, once: for Stitching and the PO Registry. True when something new came. force: again. */
async function trpNeed(ids,force){
  const l=[...new Set(ids)].filter(i=>i&&(force||!_trpD.asked.has(i)));if(!l.length)return false;
  try{const r=await _trpIn('po_issue_requests',l);l.forEach(i=>_trpD.asked.add(i));allPoIssueRequests=allPoIssueRequests.filter(x=>!l.includes(x.poId));r.forEach(_trpHold);l.forEach(i=>delete _trpD.tries[i]);return true;}   // the page shows what is true now: a lost answer is settled
  catch(e){console.warn('[po-trims] requests:',e&&e.message);return false;}
}
const trpKnown=id=>_trpD.asked.has(id)||!!trpReq(id);

/* ── the count ── */
/* The trims a PO needs, as one request for the Store. New PO asks for it (js/po-new.js ponTell), again after a change of the draft, and this page when the list was made here. What is set aside
   and what was changed by hand stays. {id,state,items,short,note}: state 'made', 'recounted', or 'issued' (counted again while trims are set aside). Tells nobody. */
async function trpMake(po,tpl){
  if(!Array.isArray(allItems)||!allItems.length){try{await loadStoreData();}catch(_){}}
  const id='PIR-'+po.id,ref=doc(db,'po_issue_requests',id);let rec=null,state='';
  await runTransaction(db,async tx=>{
    const s=await tx.get(ref),old=s.exists()?s.data():null,c=trpCount(old,po,trpTrimsOf(old,po,tpl),_findItem,_lineId);
    state=!old?'made':(old.snapshot||[]).some(l=>Number(l.issued)>0)?'issued':'recounted';
    rec={...(old||{}),id,poId:po.id,poName:po.name||po.id,templateId:tpl._id||old&&old.templateId||'',templateName:tpl.productName||tpl.productType||po.code,...c,createdBy:old&&old.createdBy||session.name,createdAt:old&&old.createdAt||Date.now(),...(old?{recountedBy:session.name,recountedAt:Date.now()}:{})};
    if(!rec.note)delete rec.note;
    tx.set(ref,_storeClean(rec));
  });
  _trpHold({...rec});
  return{id,state,items:rec.snapshot.filter(l=>l.required>0).length,short:rec.snapshot.filter(l=>l.shortfall>0).length,note:rec.note||''};
}
/* Count a request again from the pieces the PO has now: the cut, or the changed draft. Safe from the go-live save (Kashif's login) and from this page, in any order: the second one finds it done.
   -> 'none' (no request), 'same', 'counted' */
async function trpRecount(poId){
  const po=trpPo(poId),key=po&&(po.fbKey||po.id)||poId;let rec=null,state='none',now=null;
  await runTransaction(db,async tx=>{
    const ref=doc(db,'po_issue_requests','PIR-'+(po?po.id:poId)),p=await tx.get(doc(db,'pos',key)),s=await tx.get(ref);
    rec=s.exists()?s.data():null;now=p.exists()?Object.assign({},p.data(),{fbKey:key}):null;state=!rec||!now?'none':'same';
    if(!rec||!now||!trpStale(rec,now))return;
    const up={...trpCount(rec,now,trpTrimsOf(rec,now,trpTpl(now.code)),_findItem,_lineId),recountedBy:session.name,recountedAt:Date.now()};
    tx.update(ref,_storeClean(up));rec={...rec,...up};state='counted';
  });
  if(now)_ponHold(now,key);
  if(rec)_trpHold(rec);
  return state;
}
/* The PO is live (js/po-entry.js, after that save has succeeded): count from the cut and ring Raees. Never throws, waits 8 seconds at most for the count and 8 for the bell. '' or why he could not be told. */
async function trpAfterLive(poId){
  const wait=p=>{let t;return Promise.race([p,new Promise((_,no)=>{t=setTimeout(()=>no(new Error('no answer')),8000);})]).finally(()=>clearTimeout(t));};
  try{
    let st='';try{st=await wait(trpRecount(poId));}catch(e){console.warn('[po-trims] count after the cut:',e&&e.message);}
    const po=trpPo(poId)||{id:poId},r=trpReq(po.id),n=r?r.snapshot.filter(l=>trpGap(l).more).length:0,b=r?r.snapshot.filter(l=>trpGap(l).over).length:0,words=k=>k+(k===1?' item':' items');
    const say=!st?'Open it to count the trims from the cut pieces.':st==='none'?'Its trims are not listed yet. Open it: the list is made there.':n||b?[n?words(n)+' still to set aside.':'',b?words(b)+' to put back.':''].filter(Boolean).join(' '):'All trims are set aside. Give the bag to stitching.';
    await wait(_ponBell(po,'raees','live',`${po.id} is live: ${st&&st!=='none'&&!n&&!b?'give its trims to stitching':'its trims are needed now'}`,`${[po.name,po.code&&'('+po.code+')'].filter(Boolean).join(' ')||po.id}. ${say}`,'po-issue-detail:PIR-'+po.id,!st||st==='none'||n>0));
    return'';
  }catch(e){console.warn('[po-trims] live bell:',e&&e.message);return e&&e.message||'no answer';}
}

/* ── set aside and put back: they move the shelf stock ── */
/* One press. x: {line} one line, {bag} one bag, or nothing: the whole PO; most: a typed amount, a number or {size:n} (only with line). back: true puts back (what: a number, {size:n}; all: everything).
   Never throws: {ok, n (lines), dup} or {ok:false, error, code}. code 'sizes': nobody knows from which boxes it came, so it must be typed. */
async function trpMove(poId,x){
  x=x||{};
  if(!trpCan())return{ok:false,error:'This login can look, but cannot change trims.'};
  const page=trpReq(poId),po=trpPo(poId),reqId=page&&page.id;if(!page)return{ok:false,error:'This PO has no trims counted yet.'};
  const pick=(q,p)=>q.snapshot.filter(l=>x.line?l.lineId===x.line:!x.bag||trpBagOf(l,_findItem(l.itemCode))===x.bag||!trpDye(p)),mine=pick(page,po),seen=Object.fromEntries(page.snapshot.map(l=>[l.lineId,l.issued||0]));
  const intent=[x.back?'trp-back':'trp-set',poId,x.line||'',x.bag||'',x.what==null?null:x.what,!!x.all,mine.map(l=>[l.lineId,l.issued||0,l.required])],book=_trpD.tries[poId]=_trpD.tries[poId]||{},opKey=ssOpKey(x.back?'trpb':'trps',ssAttempt(book,intent));let left=[];
  const move=(l,it,qty,more)=>({type:'issued',itemCode:it.code,itemName:it.name,issuedTo:'PO: '+poId,purpose:x.back?'PO trims put back':'PO trim issue',date:todayStr(),by:session.name,ts:Date.now(),qty,unit:it.unit||'pcs',poRef:poId,...more});
  const out=await _storeOnce(async()=>{
    try{
      const r=await _storeStockTx(mine.map(l=>l.itemCode).filter(_findItem),x.back?{reqId,opKey}:{reqId,opKey,poId,poKey:po&&po.fbKey},live=>{
        const q=live.req;if(!q)throw _trpStop('The trims of this PO are not there any more. Nothing was saved.');
        const p=live.po||po,L=q.snapshot.map(l=>({...l})),l=pick({snapshot:L},p),moves=[],short=[],lost=[],bags={...(q.bags||{})};
        if((x.line||x.back)&&l.some(y=>(y.issued||0)!==(seen[y.lineId]||0)))throw _trpStop('Somebody changed the trims of this PO a moment ago. Look again. Nothing was saved.');
        if(!x.back&&trpStale(q,p))throw _trpStop('The pieces of this PO changed. Open it again to count its trims. Nothing was saved.');
        for(const y of l){
          if(_pirLineHasOpenEdit(reqId,y.lineId)){if(x.line)throw _trpStop('This line waits for an approval. Nothing was saved.');continue;}
          const it=live.items[y.itemCode];
          if(x.back){
            const n=x.what!=null?x.what:trpBackPlan(it,y,p,x.all);
            if(n===0)continue;
            if(!it){lost.push(y.itemCode);continue;}                                                  // deleted from the Store: the other trims go back all the same
            if(n===null)throw Object.assign(_trpStop(`${y.itemName||y.itemCode} is kept by size. Type how many of each size go back.`),{code:'sizes'});
            const got=trpPut(it,y,n);moves.push(move(y,it,-got,{putBack:true,...(typeof n==='object'?{bySize:n}:{})}));
          }else{
            const got=it?trpTake(it,y,p,x.what):0,left=trpGap(y).more;
            if(got){moves.push(move(y,it,got));bags[trpDye(p)?trpBagOf(y,it):'sew']=null;}                  // the bag that was given has more to come: it is given again
            if(left&&it&&!x.what)short.push({poId,issueRequestId:reqId,lineId:y.lineId,itemCode:y.itemCode,itemName:y.itemName,shortfall:left,createdAt:Date.now(),status:'open'});
          }
        }
        if(!moves.length&&lost.length)throw _trpStop(`${lost.join(', ')} is not in the Store any more. Nothing was put back.`);
        left=lost;
        if(!moves.length)throw Object.assign(_trpStop(x.back?'There is nothing to put back.':'Nothing was set aside: all is done already, or the Store has none of it.'),{code:'nothing'});
        const again=new Set(q.snapshot.map(o=>o.lineId));
        return{moves,short:short.filter(s=>again.has(s.lineId)&&!allPoShortfalls.some(o=>o.lineId===s.lineId&&o.status==='open')),req:{snapshot:L.filter(o=>o.required>0||o.issued>0||o.hand),status:trpStatus(L),bags}};
      });
      ssAttemptDone(book,intent);
      if(r.dup)await trpNeed([poId],true);
      return{ok:true,n:r.moves.length,dup:!!r.dup,left};
    }catch(e){
      if(e&&e.say){ssAttemptDone(book,intent);if(e.code!=='sizes')await trpNeed([poId],true);}         // it was read and refused: nothing is on its way
      return{ok:false,error:_trpSay(e),code:e&&e.code||''};
    }
  });
  return out||{ok:false,error:'Still saving. Please wait.'};
}

/* ── the bags ── */
/* One change of a request that moves no stock. change(request, PO) gives the fields, or null for nothing. */
async function _trpWrite(poId,change){
  if(!trpCan())return{ok:false,error:'This login can look, but cannot change trims.'};
  const po=trpPo(poId),out=await _storeOnce(async()=>{
    try{
      let rec=null;
      await runTransaction(db,async tx=>{
        const ref=doc(db,'po_issue_requests','PIR-'+poId),p=await tx.get(doc(db,'pos',po&&po.fbKey||poId)),s=await tx.get(ref);
        if(!s.exists()||!p.exists())throw _trpStop('This PO is not there any more. Nothing was saved.');
        const up=change(s.data(),p.data());rec={...s.data(),...(up||{})};
        if(up)tx.update(ref,_storeClean(up));
      });
      _trpHold(rec);return{ok:true};
    }catch(e){return{ok:false,error:_trpSay(e)};}
  });
  return out||{ok:false,error:'Still saving. Please wait.'};
}
/* The bag went to stitching (on: false takes it back: it did not). */
const trpGive=(poId,bag,on)=>_trpWrite(poId,(q,p)=>{
  if(!on)return q.bags&&q.bags[bag]?{bags:{...q.bags,[bag]:null}}:null;
  if(trpOff(p))throw _trpStop(poId+' is cancelled. Nothing was saved.');
  if(!trpLive(p))throw _trpStop(poId+' is not cut yet. The bag stays in the Store until it is live.');
  if(q.bags&&q.bags[bag])return null;                                                // given already: the first one stands
  if(!_trpLines(q,p,bag,_findItem).some(l=>l.issued>0))throw _trpStop('Nothing is set aside for this bag. Nothing was saved.');
  return{bags:{...(q.bags||{}),[bag]:{at:Date.now(),by:session.u,byName:session.name}}};
});
/* Move a line to the other bag. The choice is kept on this PO and on the product, for its next PO. {ok, tpl:false when the product could not be changed} */
async function trpToBag(poId,lineId,bag){
  let code='',tid='';
  const r=await _trpWrite(poId,q=>{
    const L=q.snapshot.map(l=>l.lineId===lineId?{...l,bag}:l),l=L.find(y=>y.lineId===lineId);if(!l)throw _trpStop('This line is not there any more. Nothing was saved.');
    code=l.itemCode;tid=q.templateId;return{snapshot:L,bags:{...(q.bags||{}),[bag]:null}};
  });
  if(!r.ok||!tid)return r;
  try{
    let rec=null;const has=t=>t.itemCode===code||Object.values(t.bySize||{}).some(x=>x.itemCode===code);
    await runTransaction(db,async tx=>{
      const ref=doc(db,'trim_templates',tid),s=await tx.get(ref);if(!s.exists()||!(s.data().items||[]).some(has))return;
      const up={items:s.data().items.map(t=>has(t)?{...t,bag}:t),updatedBy:session.name,updatedAt:Date.now()};rec={...s.data(),...up};tx.update(ref,up);
    });
    if(rec)trimTplHeld(tid,rec);
    return r;
  }catch(e){return{...r,tpl:false};}
}

/* ── a product without a trims list: the list is made here ── */
// The last price of a store item on any product, so the cost of a piece stays known. It is not shown here.
function _trpPrice(code){
  let at=-1,p=0;
  allTemplates.forEach(t=>(t.items||[]).flatMap(l=>[l,...Object.values(l.bySize||{})]).forEach(x=>{if(x.itemCode===code&&x.pricePerUnit>0&&(Number(t.updatedAt)||0)>at){at=Number(t.updatedAt)||0;p=x.pricePerUnit;}}));
  return p;
}
/* items: as typed, {itemCode,itemName,qtyPerPiece,bySize?}. The same rules as the Trims box of a product (_plibTrimBad), without the price: that is typed in the Product Library when no product has one.
   {ok}, or {ok:false,error,saved:true when the list is on the product and only the count of this PO is missing} */
async function trpSaveList(poId,items){
  const po=trpPo(poId);
  if(!trpCan())return{ok:false,error:'This login can look, but cannot change trims.'};
  if(!po||!po.code)return{ok:false,error:'This PO has no product code, so its trims cannot be saved on a product.'};
  if(!items.length)return{ok:false,error:'Add at least one trim.'};
  const one=t=>({...t,...(t.itemCode?{pricePerUnit:_trpPrice(t.itemCode)}:{})}),raw=items.map(t=>({...one(t),...(t.bySize?{bySize:Object.fromEntries(Object.entries(t.bySize).map(([z,x])=>[z,one(x)]))}:{})}));
  const priced=t=>({...t,pricePerUnit:t.pricePerUnit||1}),bad=_plibTrimBad(raw.map(t=>({...priced(t),...(t.bySize?{bySize:Object.fromEntries(Object.entries(t.bySize).map(([z,x])=>[z,priced(x)]))}:{})})));
  if(bad)return{ok:false,error:bad};
  const clean=_plibTrimClean(raw),out=await _storeOnce(async()=>{
    let rec=null,saved=false;
    try{
      const id=(await trimTplIds(po.code))[0]||trimTplId(po.code);
      rec=await trimTplWrite(id,was=>{
        const now=was&&was.items||[];if(trimKey(now)===trimKey(clean))return null;            // saved by the first try, only its answer was lost
        if(now.length)throw _trpStop('Somebody made a trims list for this product a moment ago. It is used now. Nothing of yours was saved.');
        return[clean,{productCode:po.code,productName:po.name||po.code,productType:po.name||po.code}];
      });
      saved=true;await trpMake(po,{...rec,_id:id});
      return{ok:true};
    }catch(e){return{ok:false,saved,error:saved?'The list is saved on the product. The count for this PO did not get an answer: open the PO again.':_trpSay(e)};}
  });
  return out||{ok:false,error:'Still saving. Please wait.'};
}
