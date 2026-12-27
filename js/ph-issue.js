/* ─────────────────────────────────────────────────────────────────�
   js/ph-issue.js — Production Ops (`ph`): PO INSTRUCTION SNAPSHOT REFRESH (kept; Phase 5, Dec 2026)

   Until Phase 5 this file also held phIssueDraft (issue a READY po_drafts draft as a legacy-shaped PO), its builder
   phBuildIssuedPo and the follow-ups. A new PO is now a flow:2 draft made on the PO page (js/po-flow-create.js), so that
   path was removed with the Drafts panel; po_drafts documents stay readable (js/ph-data.js) and the rules are unchanged.

   What is left is WP3b's manager refresh of a PO's instruction snapshot: phPoInstructionsRefresh and the PO detail page
   card (phPoDetailCardSlot / Fill, phPoInstructionsAsk / Do).
   Loaded after js/ph-write.js. Globals are ph / _phi / PH_ISSUE_ prefixed.
   ─────────────────────────────────────────────────────────────────�*/

// WP3b: the snapshot of the product's standing instructions, appended AFTER the keys above and only when the article has any.
const PH_ISSUE_INSTR_KEYS=Object.freeze(['instructions','instructionsRev','instructionsAt']);

function _phiStr(x,max){return typeof x==='string'?x.trim().slice(0,max):'';}

// PURE. {instructions, instructionsRev, instructionsAt} from a stored instruction doc, or null when there is nothing to copy.
function phInstrSnapshot(instr,now){
  if(!instr||typeof instr!=='object'||typeof phInstructionsClean!=='function')return null;
  const d=instr.doc&&typeof instr.doc==='object'?instr.doc:null;
  if(!d)return null;
  const v=phInstructionsClean(d).value;
  if(phInstructionsEmpty(v))return null;
  const rev=typeof instr.rev==='number'&&isFinite(instr.rev)?instr.rev:(typeof d.rev==='number'?d.rev:0);
  return{instructions:v,instructionsRev:rev,instructionsAt:now};
}

/* ── WP3b: deliberately refresh a PO's instruction snapshot (managers) ─────────────────────────────
   phPoInstructionsRefresh(poId,{expectedRev}) copies the article's CURRENT product instructions onto an existing PO.
   expectedRev = the instructionsRev the caller sees on the PO (0 when it has no snapshot); a different stored value is refused (stale).
   One transaction: reads pos/{id} and ph_article_instructions/{CODE}; tx.update(pos) with EXACTLY instructions, instructionsRev,
   instructionsAt (PH_ISSUE_INSTR_KEYS); one append-only pos/{id}/history row of type instructions_refreshed.
   RULES: no firestore.rules change. The pos rule is `allow write: if signedIn()` with no field list, so the manager gate here
   (phCanManage) is the ONLY guard on this field, exactly as for every other pos field; the history row is covered by the existing
   isProdOps() history rule. Never touches any other field of the PO. */
async function phPoInstructionsRefresh(poId,opts){
  const o=opts||{},a=_phActor(o);
  if(!phCanManage(a.u))return _phFail('forbidden','Only a manager (Afnan, Ammar, Mustafa) can refresh a PO\'s instructions.');
  if(!PH_PO_ID_RE.test(String(poId)))return _phFail('invalid','Not a PO id: '+poId);
  if(!(typeof o.expectedRev==='number'&&isFinite(o.expectedRev)&&Math.floor(o.expectedRev)===o.expectedRev&&o.expectedRev>=0))return _phFail('invalid','The instruction revision you are looking at is needed (0 when the PO has none). Reload the PO and retry.');
  if(typeof runTransaction!=='function')return _phFail('failed','The transaction API is not loaded. Reload the page.');
  if(_phOffline())return _phFail('offline','No connection. Refreshing the instructions is one transaction and cannot be queued - nothing was changed.');
  try{
    const now=_phNowOf(o);
    const hist=phBuildHistoryRow({type:'instructions_refreshed',from:'',to:'',data:{}},{u:a.u,name:a.name,now:now,rand:o.rand});
    if(hist.error)return _phFail('invalid',hist.error);
    let snapOut=null,fromRev=0;
    const res=await _phSilent(false,async function(){
      const pref=doc(db,'pos',poId);
      await runTransaction(db,async function(tx){
        snapOut=null;
        const ps=await tx.get(pref);
        if(!ps||!ps.exists())throw _phRefuse('missing','PO '+poId+' does not exist.');
        const po=ps.data()||{};
        const have=typeof po.instructionsRev==='number'?po.instructionsRev:0;
        if(have!==o.expectedRev)throw _phRefuse('stale','PO '+poId+' instructions were changed by someone else (revision '+have+', yours was '+o.expectedRev+'). Reload it.',{rev:have});
        const code=_phiStr(po.code,40).toUpperCase();
        if(!code)throw _phRefuse('refused','PO '+poId+' has no article code, so there are no instructions to copy.');
        let isn;
        try{isn=await tx.get(doc(db,'ph_article_instructions',code));}
        catch(e){throw _phRefuse('unread','The product instructions of '+code+' could not be read ('+((e&&e.message)||e)+'). Nothing was changed.');}
        if(!isn||!isn.exists())throw _phRefuse('refused','Article '+code+' has no saved product instructions, so there is nothing to copy.');
        const snap=phInstrSnapshot({rev:(isn.data()||{}).rev,doc:isn.data()},now);
        if(!snap)throw _phRefuse('refused','The saved instructions of '+code+' are empty, so there is nothing to copy.');
        if(snap.instructionsRev===have&&po.instructions)throw _phRefuse('refused','PO '+poId+' already holds revision '+have+' of the instructions. Nothing changed.');
        fromRev=have;
        tx.update(pref,snap);
        tx.set(doc(db,'pos',poId,'history',hist.id),Object.assign({},hist.data,{from:'rev '+have,to:'rev '+snap.instructionsRev,data:{code:code,fromRev:have,toRev:snap.instructionsRev}}));
        snapOut=snap;
      });
      return true;
    });
    if(res!==true||!snapOut)return _phFail('failed','The refresh was not confirmed.');
    try{if(typeof allPOs!=='undefined'&&Array.isArray(allPOs)){const p=allPOs.find(function(x){return x&&(x.fbKey===poId||x.id===poId);});if(p)Object.assign(p,snapOut);}}catch(e){}
    if(typeof phHistoryForget==='function')phHistoryForget(poId);
    return{ok:true,poId:poId,fromRev:fromRev,rev:snapOut.instructionsRev,snapshot:snapOut};
  }catch(e){return _phFromError(e);}
}

/* ── the product instructions on the PO page (js/pos.js): one card for everybody, with a manager's "Refresh instructions" inside it ─────────────
   Read from the PO's own snapshot (po.instructions), never from the product-instructions collection: no read, no write. pos.js puts the empty slot in the page
   (phPoDetailCardSlot) and fills it once it is in the DOM (phPoDetailCardFill). The refresh is two steps: the button shows the revision the PO holds now (0 = none);
   "Yes, refresh" calls phPoInstructionsRefresh(poId,{expectedRev}). Stored text goes in with textContent only. */
function _phiSwatchHex(p){
  let hex='';
  try{if(typeof phPantoneHex==='function'){const libs=typeof _phiLibs==='function'?_phiLibs():undefined;hex=phPantoneHex(p.code,p.system,libs)||'';}}catch(e){}
  if(!hex&&typeof phHexOk==='function'&&phHexOk(String(p.hex||'')))hex=String(p.hex).trim();
  return hex&&typeof phHexOk==='function'&&phHexOk(hex)?hex:'';
}
function _phiCardRow(parts,ur,lead){
  const li=phEl('li','phi-ins-row'),t=parts.filter(Boolean).join(' · ');
  if(lead)li.appendChild(lead);
  if(t)li.appendChild(phEl('span','phi-ins-t',t));
  if(ur){const u=phEl('span','phi-ins-ur',ur);u.setAttribute('lang','ur');u.setAttribute('dir','rtl');li.appendChild(u);}
  return li;
}
function _phiCardSection(key,rows){return rows.length?phEl('div','phi-ins-sec',null,[phEl('h4','phi-ins-h',phI18nD(key)),phEl('ul','phi-ins-list',null,rows)]):null;}
function phiInstructionsCard(po){
  const card=phEl('section','phi-ins',null,[phEl('h3','phi-ins-title',phI18nD('instr.title'))]),say=function(key,bad){if(bad)card.classList.add('phi-ins-bad');card.appendChild(phEl('p','phi-ins-msg',phI18nD(key)));return card;};
  card.setAttribute('data-phi-instructions','1');
  const raw=po&&po.instructions,map=raw&&typeof raw==='object'&&!Array.isArray(raw);
  if(raw!==undefined&&raw!==null&&!map)return say('instr.malformed',true);
  const v=map?phInstructionsClean(raw).value:null;
  if(!v||phInstructionsEmpty(v))return say('instr.none');
  [_phiCardSection('instr.placement',v.placements.map(function(r){return _phiCardRow([r.side,r.en],r.ur);})),
    _phiCardSection('instr.pantone',v.pantones.map(function(r){
      const hex=_phiSwatchHex(r),sw=hex?phEl('i','phi-ins-sw'):null;
      if(sw){sw.style.background=hex;sw.setAttribute('aria-hidden','true');}
      return _phiCardRow([r.code+' '+r.system,r.name,r.use],'',sw);})),
    _phiCardSection('instr.embroidery',v.embroidery.map(function(r){return _phiCardRow([r.code,r.candle&&('candle '+r.candle),r.shade&&('shade '+r.shade),r.position,r.note]);})),
    v.notes.en||v.notes.ur?_phiCardSection('instr.notes',[_phiCardRow([v.notes.en],v.notes.ur)]):null].forEach(function(n){if(n)card.appendChild(n);});
  if(typeof po.instructionsRev==='number')card.appendChild(phEl('p','phi-ins-rev',phI18nD('instr.rev',{n:po.instructionsRev})));
  return card;
}
function _phiSlotId(po){const k=po&&(po.fbKey||po.id);return typeof k==='string'&&PH_PO_ID_RE.test(k)?k:null;}
function _phiSlotRev(po){return po&&typeof po.instructionsRev==='number'&&isFinite(po.instructionsRev)&&po.instructionsRev>=0?Math.floor(po.instructionsRev):0;}
function _phiRefreshBox(po){
  const id=_phiSlotId(po);if(!id||phCanManage()!==true)return null;
  const btn=phEl('button','btn-outline phi-ins-refresh-btn',phI18nD('instr.refresh')),body=phEl('div','',null,[btn]),box=phEl('div','phi-ins-refresh',null,[body]);
  btn.id='ph-instr-slot-btn';btn.setAttribute('type','button');btn.addEventListener('click',function(){window.phPoInstructionsAsk(id);});
  body.id='ph-instr-slot-body';box.id='ph-instr-slot';box.setAttribute('data-po',id);
  return box;
}
window.phPoDetailCardSlot=function(){return'<div id="ph-detail-instr" data-ph-detail-instr="1" style="margin-bottom:12px"></div>';};
window.phPoDetailCardFill=function(po){
  try{
    const host=document.getElementById('ph-detail-instr');if(!host)return false;
    const card=phiInstructionsCard(po),rf=_phiRefreshBox(po);
    if(rf)card.appendChild(rf);
    phClear(host).appendChild(card);
    return true;
  }catch(e){return false;}
};
window.phPoInstructionsAsk=function(id){
  const body=document.getElementById('ph-instr-slot-body');if(!body||!PH_PO_ID_RE.test(String(id)))return false;
  const po=(typeof allPOs!=='undefined'&&Array.isArray(allPOs))?allPOs.find(function(x){return x&&(x.fbKey===id||x.id===id);}):null;
  const rev=_phiSlotRev(po);
  body.innerHTML='<p id="ph-instr-slot-q" style="margin:0 0 8px"></p><button class="btn-outline" style="font-size:13px" id="ph-instr-slot-yes">Yes, refresh</button> <button class="btn-outline" style="font-size:13px" id="ph-instr-slot-no">No</button><p id="ph-instr-slot-msg" role="status" style="margin:8px 0 0"></p>';
  document.getElementById('ph-instr-slot-q').textContent='Copy the article\'s CURRENT product instructions onto '+id+'? This PO holds '+(rev?'revision '+rev:'no snapshot')+' now. The old snapshot is replaced; the change is recorded in the PO history.';
  document.getElementById('ph-instr-slot-no').onclick=function(){if(typeof renderDetailPage==='function')renderDetailPage();};
  document.getElementById('ph-instr-slot-yes').onclick=function(){window.phPoInstructionsDo(id,rev);};
  return true;
};
window.phPoInstructionsDo=async function(id,expectedRev){
  const msg=document.getElementById('ph-instr-slot-msg'),yes=document.getElementById('ph-instr-slot-yes');
  if(yes)yes.disabled=true;
  const r=await phPoInstructionsRefresh(id,{expectedRev:expectedRev});
  if(r&&r.ok){if(typeof showToast==='function')showToast('Instructions refreshed to revision '+r.rev);if(typeof renderDetailPage==='function')renderDetailPage();return r;}
  if(msg)msg.textContent='Not refreshed: '+((r&&r.error)||'unknown error');
  if(yes)yes.disabled=false;
  return r;
};
