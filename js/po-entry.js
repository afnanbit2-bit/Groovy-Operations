/* ─────────────────────────────────────────────────────────────────────────
   js/po-entry.js — PO flow redesign, Phase 3: the data-entry screen and its writers for a flow:2 PO.

   A flow:2 PO is a draft (created in Phase 4, not here). Kashif (login `uzaib`) ALONE types its data, on a PC:
   fabric from the SYSTEM INVENTORY ROLLS only, the weight used per roll, pieces cut per size, one cutting master and
   the bundle split per size. Everything he types lives on the pos document as `cutEntry`
     {rev, sizes{size:qty}, split{size:[bundle qtys]}, master, rolls:[{rollCode,invKey,weight,useWeight,unit}], unit,
      days:[{at,by,sizes{size:qty}}] (only for a cut entered day by day; `sizes` is then always their sum),
      updatedAt, updatedBy, (at make-live) committedAt, committedBy, passId}
   plus entryStartedAt / entryStartedBy on the first save, which moves the PO to 'in progress' and starts the 48 working-hour
   clock (phEntryDue). While a PO is in progress its rolls are HELD for it (engine reserve, strict). Nothing else is written to
   stock until the PO goes live: 'Data complete: make PO live' is ONE transaction that mints the gate pass (fabIssueCommit,
   rolls must be held for exactly this PO), records the cut (poCutTxPlan, the same code the legacy cutting screen uses, so the
   70-130 % gate and the manager's override apply unchanged), makes the bundles, moves the PO to QC (currentStage 'qc', QC Department Phase 1; it was 'bundling') and appends the
   `po_live` history row. A manager's hold (po_marks) blocks make-live; it never stops typing and never pauses the clock.

   The screen has three views in one frame (_poe.view): 'sheet' (the printed sheet, js/po-sheet.js), 'entry' (the typing, here) and 'done' (the finished
   PO with its papers, js/po-sheet.js). It draws into the element it is given (the Cutting tab, js/ph-mod-cutting.js) or into #main-content. What is typed is
   also kept on this device until it is saved (_poeKeep*), so a reload loses nothing.

   Names: poe* / _poe* / POE_* / .poe-. Classic script; the pure half (poeEntryClean, poeCheck, ...) has a guarded
   module.exports so node can test it. Everything that touches other files is reached at call time behind typeof.
   Phase 4 must let the rules admit these writes (see CLAUDE.md, "PO flow redesign, Phase 3"): nothing here edits firestore.rules.
   ───────────────────────────────────────────────────────────────────────── */

const POE_SIZES=['XS','S','M','L','XL','2XL'];       // the cutting screen's fixed set (poCutInputProblem): waist sizes cannot be cut on a PO yet
const POE_ENTRY_USERS=['uzaib'];                      // by USERNAME: the only person who types the data
const POE_MANAGERS=['afnan','ammar','mustafa'];       // hold / variance, never data entry, never make-live
const POE_MAX_ROLLS=120;
const POE_WEIGHT_EPS=0.005;
const POE_ID_RE=/^PO-[0-9]{3,}$/;

/* ═══ Pure core ═══════════════════════════════════════════════════════════ */
// '9-8-6' -> [9,8,6] (js/po-flow.js poEntrySplitParse, the one parser); the fallback below is only for a build without that file.
function _poeSplit(t){
  if(typeof poEntrySplitParse==='function')return poEntrySplitParse(t);
  const parts=String(t==null?'':t).split(/[^0-9]+/).filter(function(x){return x!=='';}).map(Number);
  if(!parts.length)return{error:'No numbers found.'};
  return parts.some(function(n){return n<1;})?{error:'A bundle cannot be 0.'}:parts;
}
function _poeObj(x){return x!==null&&typeof x==='object'&&!Array.isArray(x);}
function _poeWhole(v){return typeof v==='number'&&isFinite(v)&&Math.floor(v)===v;}
function _poeNum(v){
  if(typeof v==='number')return isFinite(v)?v:null;
  if(typeof v==='string'){const t=v.trim().replace(/,/g,'');if(t===''||!/^-?[0-9]*\.?[0-9]+$/.test(t))return null;const n=Number(t);return isFinite(n)?n:null;}
  return null;
}
function _poeUnit(u){
  if(typeof _fabUnitNorm==='function')return _fabUnitNorm(u);
  const s=String(u==null?'':u).trim().toLowerCase();
  return(s==='m'||s==='meter'||s==='meters'||s==='metre'||s==='metres')?'m':'kg';
}
/** May this username type the data? */
function poeCanEnter(u){return typeof u==='string'&&POE_ENTRY_USERS.indexOf(u)>=0;}
function poeIsManager(u){return typeof u==='string'&&POE_MANAGERS.indexOf(u)>=0;}

/**
 * Clean what was typed into the shape that is stored. Never throws. Returns {entry, problems[]}: a value that is not valid is a problem
 * (and is left out of `entry`), never stored.
 * input: {sizes:{XS:'20'}, split:{XS:[12,6]}, master:'Alam', rolls:[{rollCode,invKey,weight,useWeight,unit}]}
 */
function poeEntryClean(input){
  const inp=_poeObj(input)?input:{};
  const problems=[];
  const entry={sizes:{},split:{},master:'',rolls:[],unit:'kg'};
  const sz=_poeObj(inp.sizes)?inp.sizes:{};
  Object.keys(sz).forEach(function(k){
    if(POE_SIZES.indexOf(k)<0){problems.push('Size '+k+' is not a size that can be cut.');return;}
    const raw=sz[k];
    if(raw===''||raw===null||raw===undefined)return;
    const n=_poeNum(raw);
    if(n===null||!_poeWhole(n)||n<0)problems.push('Size '+k+': pieces must be a whole number, 0 or more.');
    else entry.sizes[k]=n;
  });
  const sp=_poeObj(inp.split)?inp.split:{};
  Object.keys(sp).forEach(function(k){
    if(POE_SIZES.indexOf(k)<0){problems.push('Bundles for '+k+': not a size that can be cut.');return;}
    const arr=sp[k];
    if(arr===null||arr===undefined)return;
    if(!Array.isArray(arr)){problems.push('Size '+k+': the bundles must be a list.');return;}
    if(!arr.length)return;
    const nums=[];let bad=false;
    arr.forEach(function(v){const n=_poeNum(v);if(n===null||!_poeWhole(n)||n<1)bad=true;else nums.push(n);});
    if(bad){problems.push('Size '+k+': every bundle must be a whole number above 0.');return;}
    const sum=nums.reduce(function(a,b){return a+b;},0);
    const q=entry.sizes[k];
    if(q===undefined){problems.push('Size '+k+': bundles were typed but the pieces cut were not.');return;}
    if(sum!==q){problems.push('Size '+k+': the bundles add up to '+sum+' but '+q+' were cut. They must match exactly.');return;}
    entry.split[k]=nums;
  });
  const days=(Array.isArray(inp.days)?inp.days:[]).filter(_poeObj).map(function(d){
    const sizes={};
    Object.keys(_poeObj(d.sizes)?d.sizes:{}).forEach(function(k){const v=d.sizes[k],n=_poeNum(v);if(v===''||v===null||v===undefined||POE_SIZES.indexOf(k)<0)return;if(n===null||!_poeWhole(n)||n<0)problems.push('Size '+k+': pieces must be a whole number, 0 or more.');else sizes[k]=n;});
    return{at:_poeNum(d.at)||0,by:typeof d.by==='string'?d.by.slice(0,40):'',sizes:sizes};
  }).filter(function(d){return Object.keys(d.sizes).length;});
  if(days.length){
    entry.days=days;
    const sum=poeDaySum(days);
    if(POE_SIZES.some(function(k){return sum[k]!==entry.sizes[k];})&&!problems.length)problems.push('The days do not add up to the pieces cut.');
  }
  const m=typeof inp.master==='string'?inp.master.trim():'';
  if(m.length>80)problems.push('The cutting master name is too long (80 characters at most).');
  else entry.master=m;
  const rl=Array.isArray(inp.rolls)?inp.rolls:[];
  if(rl.length>POE_MAX_ROLLS)problems.push('At most '+POE_MAX_ROLLS+' rolls fit on one PO.');
  const seen={};
  rl.slice(0,POE_MAX_ROLLS).forEach(function(r,i){
    if(!_poeObj(r)){problems.push('Roll '+(i+1)+' is not readable.');return;}
    const code=typeof r.rollCode==='string'?r.rollCode.trim():'';
    const key=typeof r.invKey==='string'?r.invKey.trim():'';
    if(!code||code.length>40){problems.push('Roll '+(i+1)+': the roll code is missing or too long.');return;}
    if(!key||key.length>120){problems.push('Roll '+code+': the fabric it belongs to is missing.');return;}
    if(seen[code]){problems.push('Roll '+code+' is listed twice.');return;}
    seen[code]=true;
    const w=_poeNum(r.weight);
    if(w===null||!(w>0)){problems.push('Roll '+code+': its stock weight is not a number above 0.');return;}
    const u=r.useWeight===undefined||r.useWeight===null||r.useWeight===''?w:_poeNum(r.useWeight);
    if(u===null||!(u>0)){problems.push('Roll '+code+': the weight used must be a number above 0.');return;}
    if(u>w+POE_WEIGHT_EPS){problems.push('Roll '+code+': the weight used ('+u+') is more than the roll weighs ('+w+').');return;}
    entry.rolls.push({rollCode:code,invKey:key,weight:Math.round(w*100)/100,useWeight:Math.round(u*100)/100,unit:_poeUnit(r.unit)});
  });
  if(entry.rolls.length)entry.unit=entry.rolls[0].unit;
  return{entry:entry,problems:problems};
}
/** The pieces of all days together, by size. A size that no day names is left out. */
function poeDaySum(days){
  const o={};days.forEach(function(d){POE_SIZES.forEach(function(k){const n=_poeNum(d.sizes[k]);if(n!==null)o[k]=(o[k]||0)+n;});});return o;
}
/** Pieces still to cut while the cut is below what may go live and no manager opened it; 0 otherwise. T: poeCheck().totals */
function poePart(T){return T.gate&&!T.gate.open&&T.pieces>0&&T.pieces<T.gate.min?Math.max(0,T.ordered-T.pieces):0;}
const POE_G=[80,1500];   // grams of fabric in one piece that are believable when the article was never cut here before
/** The weight for one piece, when it is hard to believe: {g,avg} (avg: grams of this article's earlier cuts, 0 = none known), or null. Asked before going live, never a block.
 *  An earlier cut counts when its weight is surely in kg and is itself believable. T: poeCheck().totals, pos: the POs in memory. */
function poeOddWeight(po,T,pos){
  if(T.avgG===null||!po)return null;
  let kg=0,n=0;const code=String(po.code||'').toUpperCase();
  (code?pos||[]:[]).forEach(function(p){
    if(!p||p.id===po.id||String(p.code||'').toUpperCase()!==code||p.poStatus==='cancelled')return;
    const w=Number(p.fabricConsumed&&p.fabricConsumed.qty)||parseFloat(p.totalWeight)||0,q=Object.values(p.cutQty||{}).reduce(function(a,v){return a+(Number(v)||0);},0),g=w*1000/q;
    if(!(p.flow===2?p.cutEntry&&p.cutEntry.committedAt&&p.cutEntry.unit==='kg':/kg/i.test(p.totalWeight||''))||!(g>=POE_G[0]&&g<=POE_G[1]))return;
    kg+=w;n+=q;
  });
  const avg=n?Math.round(kg*1000/n):0,lo=avg?avg/2:POE_G[0],hi=avg?avg*2:POE_G[1];
  return T.avgG<lo||T.avgG>hi?{g:T.avgG,avg:avg}:null;
}
/** True when a cleaned entry holds nothing at all (nothing to save yet). */
function poeEntryEmpty(e){
  return!e||(!Object.keys(e.sizes||{}).length&&!Object.keys(e.split||{}).length&&!(e.master||'')&&!(e.rolls||[]).length);
}
/**
 * What is missing, in words, and the totals. po = the PO document (ordered sizes, qty), entry = a CLEANED entry.
 * opts: {gate:{min,max}|{open:true}|null, rangeFn}  (the PO page's own gate, so the screen and the transaction agree)
 * @returns {{fields:object, complete:boolean, missing:string[], totals:object}}
 */
function poeCheck(po,entry,opts){
  const o=_poeObj(opts)?opts:{};
  const e=_poeObj(entry)?entry:{sizes:{},split:{},master:'',rolls:[]};
  const ordered=_poeObj(po)&&_poeObj(po.sizes)?po.sizes:{};
  const orderedSizes=POE_SIZES.filter(function(s){return(Number(ordered[s])||0)>0;});
  const rolls=e.rolls||[];
  const used=Math.round(rolls.reduce(function(a,r){return a+(r.useWeight||0);},0)*100)/100;
  const pieces=POE_SIZES.reduce(function(a,s){return a+(e.sizes&&e.sizes[s]>0?e.sizes[s]:0);},0);
  const typed=POE_SIZES.filter(function(s){return e.sizes&&e.sizes[s]!==undefined;});
  const needSplit=POE_SIZES.filter(function(s){return e.sizes&&e.sizes[s]>0;});
  const splitOk=needSplit.length>0&&needSplit.every(function(s){return Array.isArray(e.split&&e.split[s])&&e.split[s].length>0;});
  const bundles=POE_SIZES.reduce(function(a,s){return a+(e.split&&Array.isArray(e.split[s])?e.split[s].length:0);},0);
  const sizesMissing=orderedSizes.filter(function(s){return!(e.sizes&&e.sizes[s]!==undefined);});
  const f={
    fabric:{ok:rolls.length>0},
    weight:{ok:rolls.length>0&&used>0},
    pieces:{ok:pieces>0},
    sizes:{ok:typed.length>0&&sizesMissing.length===0,missing:sizesMissing},
    bundles:{ok:splitOk},
    master:{ok:!!(e.master&&e.master.length)}
  };
  const missing=Object.keys(f).filter(function(k){return!f[k].ok;});
  const qty=Number(po&&po.qty)||0;
  let gate=null;
  if(o.gate){
    if(o.gate.open)gate={open:true,inside:true,min:0,max:Infinity};
    else{
      const mn=Math.ceil(qty*o.gate.min),mx=Math.floor(qty*o.gate.max);
      gate={open:false,min:mn,max:mx,inside:pieces===0?true:(pieces>=mn&&pieces<=mx)};
    }
  }
  const unit=e.unit||'kg';
  return{fields:f,complete:missing.length===0,missing:missing,
    totals:{pieces:pieces,used:used,unit:unit,bundles:bundles,ordered:qty,
      avgG:(unit==='kg'&&pieces>0&&used>0)?Math.round(used*1000/pieces):null,
      avgM:(unit==='m'&&pieces>0&&used>0)?Math.round(used*100/pieces)/100:null,
      pct:qty>0&&pieces>0?Math.round(pieces/qty*100):null,gate:gate}};
}
/** The PO as the make-live transaction needs it: fabricIssueCommit groups, the cut and the bundles. Pure. */
function poeBuildCommitPlan(po,entry,buckets){
  const e=entry,groups=[];
  const idx={};
  const unread=[];
  (e.rolls||[]).forEach(function(r){
    const st=buckets&&buckets[r.invKey];
    if(!st){if(unread.indexOf(r.invKey)<0)unread.push(r.invKey);return;}
    if(idx[r.invKey]===undefined){idx[r.invKey]=groups.length;groups.push({key:r.invKey,stock:st,rolls:[],weight:0});}
    const g=groups[idx[r.invKey]];
    g.rolls.push({rollCode:r.rollCode,weight:r.weight,useWeight:r.useWeight});
  });
  if(unread.length)return{error:'The stock record of '+unread.join(', ')+' is not loaded, so the rolls cannot be checked. Reload the page.'};
  const issuedW=function(r){return typeof _fabRollIssuedWeight==='function'?_fabRollIssuedWeight(r):r.useWeight;};
  const partialUse={},partialRolls=[];
  groups.forEach(function(g){
    g.rolls.forEach(function(r){
      const rem=typeof _fabRollRemnant==='function'?_fabRollRemnant(r):0;
      if(rem>0){const use=typeof _fabRollUse==='function'?_fabRollUse(r):r.useWeight;partialUse[r.rollCode]=use;partialRolls.push({rollCode:r.rollCode,weightBefore:r.weight,usedWeight:use,weightAfter:Math.round((r.weight-use)*100)/100,unit:g.stock.unit||'kg'});}
    });
    g.weight=Math.round(g.rolls.reduce(function(a,r){return a+issuedW(r);},0)*100)/100;
  });
  const fabQty=Math.round(groups.reduce(function(a,g){return a+g.weight;},0)*100)/100;
  const rollCodes=[];groups.forEach(function(g){g.rolls.forEach(function(r){rollCodes.push(r.rollCode);});});
  const sizeBreakdown=[],pend=[],actual={};
  POE_SIZES.forEach(function(s){
    actual[s]=e.sizes&&e.sizes[s]>0?e.sizes[s]:0;
    const sp=e.split&&e.split[s];
    if(actual[s]>0&&Array.isArray(sp)){
      sizeBreakdown.push({size:s,bundles:sp.slice(),bundleCount:sp.length,qty:sp.reduce(function(a,b){return a+b;},0)});
      sp.forEach(function(u){pend.push({size:s,units:u});});
    }
  });
  const cutQty=POE_SIZES.reduce(function(a,s){return a+actual[s];},0);
  const primary=groups[0]?groups[0].stock:null;
  const fabrics=groups.map(function(g){return{inventoryKey:g.key,fabType:g.stock.fabType,gsm:g.stock.gsm||0,color:g.stock.color,unit:g.stock.unit||'kg',rollCodes:g.rolls.map(function(r){return r.rollCode;}),rollsCount:g.rolls.length,weight:g.weight,avgConsumption:cutQty>0?parseFloat((g.weight/cutQty).toFixed(4)):0};});
  return{groups:groups,primary:primary,rollCodes:rollCodes,fabQty:fabQty,partialUse:partialUse,partialRolls:partialRolls,fabrics:fabrics,
    sizeBreakdown:sizeBreakdown,pend:pend,actual:actual,cutQty:cutQty,totalBundles:pend.length,
    avgConsumption:cutQty>0?parseFloat((fabQty/cutQty).toFixed(4)):0,
    consumed:primary?{fabType:primary.fabType,gsm:primary.gsm,color:primary.color,rollCodes:rollCodes.slice(),qty:fabQty}:null};
}
/** What stage of the screen a PO document is in: 'draft' | 'in_progress' | 'live' | 'cancelled' | 'other' | 'legacy'. Reads the document only. */
function poeStageOf(po){
  if(!_poeObj(po)||po.flow!==2)return'legacy';
  if(po.poStatus==='cancelled')return'cancelled';
  const c=_poeObj(po.stages)&&_poeObj(po.stages.cutting)?po.stages.cutting:null;
  if((c&&c.done===true)||(po.cutAt!==undefined&&po.cutAt!==null&&po.cutAt!=='')||(_poeObj(po.cutEntry)&&po.cutEntry.committedAt))return'live';
  const st=po.currentStage;
  if(po.poStatus==='in_production'&&st==='cutting')return'in_progress';
  if(po.poStatus==='reserved'&&(st===undefined||st===null||st===''))return'draft';
  return'other';
}
/** May this PO document take data right now? {ok:true,stage} or {ok:false,code,error}. */
function poeWritable(po,expectedRev){
  if(!_poeObj(po))return{ok:false,code:'missing',error:'That PO could not be found.'};
  const stage=poeStageOf(po);
  if(stage==='legacy')return{ok:false,code:'notflow2',error:po.id+' is not a data-entry PO. It is not changed here.'};
  if(stage==='live')return{ok:false,code:'live',error:po.id+' is already live. Its data can no longer be changed here.'};
  if(stage==='cancelled')return{ok:false,code:'cancelled',error:po.id+' is cancelled.'};
  if(stage!=='draft'&&stage!=='in_progress')return{ok:false,code:'wrongstate',error:po.id+' is not waiting for data entry (it is at '+(po.currentStage||po.poStatus||'an unknown step')+').'};
  const rev=_poeObj(po.cutEntry)&&_poeWhole(po.cutEntry.rev)?po.cutEntry.rev:0;
  if(!_poeWhole(expectedRev))return{ok:false,code:'invalid',error:'The revision the screen was opened at is required.'};
  if(rev!==expectedRev)return{ok:false,code:'stale',error:'Someone saved changes to '+po.id+' after this screen was opened. Reload it to see them. Nothing was saved.'};
  return{ok:true,stage:stage,rev:rev};
}

/* ═══ Writers ═════════════════════════════════════════════════════════════ */
function _poeFail(code,error,extra){return Object.assign({ok:false,code:code,error:error},extra||{});}
function _poeWho(){
  try{if(typeof session!=='undefined'&&session&&session.u)return{u:session.u,name:session.name||session.u};}catch(e){}
  return null;
}
function _poeOffline(){try{return typeof navigator!=='undefined'&&navigator&&navigator.onLine===false;}catch(e){return false;}}
function _poeErr(code,msg,extra){const e=new Error(msg);e.poe=code;if(extra)Object.assign(e,extra);return e;}
// An error thrown out of the engine / a transaction -> {ok:false,...}
function _poeFromError(e){
  if(e&&e.poe)return _poeFail(e.poe,e.message,e.rollCodes?{rollCodes:e.rollCodes}:e.po?{po:e.po}:null);
  if(e&&e.code==='fabric/rolls-unavailable'){const l=e.rollCodes||[];return _poeFail('rolls',(l.length>1?'Rolls ':'Roll ')+l.join(', ')+' cannot be used any more: somebody took or changed '+(l.length>1?'them':'it')+'. Take '+(l.length>1?'them':'it')+' off the list and pick another roll. Nothing was saved.',{rollCodes:l});}
  const m=String(e&&e.message||e);
  if(/permission|insufficient/i.test(m))return _poeFail('permission','The server refused this write ('+m+'). The rules for data entry may not be published yet. Nothing was saved.');
  if(/offline|network|unavailable/i.test(m))return _poeFail('offline','No connection. Nothing was saved. Try again when the connection is back.');
  return _poeFail('failed',m);
}
async function _poeReadPo(poId){
  try{
    const snap=await getDoc(doc(db,'pos',poId));
    if(snap&&snap.metadata&&snap.metadata.fromCache)return{err:_poeFail('unread','This PO could only be read from this device\'s saved copy, not from the server. Nothing was saved. Reload and try again.')};
    return{po:snap&&snap.exists()?snap.data():null};
  }catch(e){return{err:_poeFromError(e).code==='offline'?_poeFail('offline','No connection. Nothing was saved.'):_poeFail('unread','The PO could not be read ('+String(e&&e.message||e)+'). Nothing was saved.')};}
}
function _poeBuckets(){
  const out={};
  try{(typeof allFabricInventory!=='undefined'&&Array.isArray(allFabricInventory)?allFabricInventory:[]).forEach(function(s){if(s&&s._id)out[s._id]=s;});}catch(e){}
  return out;
}
function _poeHistory(spec,who,now){
  if(typeof phBuildHistoryRow!=='function')return{error:'The history writer is not loaded.'};
  return phBuildHistoryRow(spec,{u:who.u,name:who.name,now:now});
}
// Group roll codes by fabric: [{key,stock,codes}]. error = the stock record of one is not loaded.
function _poeGroupCodes(rolls,buckets){
  const idx={},out=[];
  for(const r of rolls){
    const st=buckets[r.invKey];
    if(!st)return{error:'The stock record of '+r.invKey+' is not loaded. Reload the page.'};
    if(idx[r.invKey]===undefined){idx[r.invKey]=out.length;out.push({key:r.invKey,stock:st,codes:[]});}
    out[idx[r.invKey]].codes.push(r.rollCode);
  }
  return{groups:out};
}
function _poeEngineOp(kind,groups,poId,hooks){
  const [main,...more]=groups;
  const base={fabType:main.stock.fabType,gsm:main.stock.gsm,color:main.stock.color,unit:main.stock.unit||'kg',sourceCol:'pos',sourceId:poId,reservePO:poId,txReads:hooks.txReads,txWrites:hooks.txWrites};
  if(kind==='reserve'){
    return _fabInvUpsert(Object.assign(base,{reserveRollCodes:main.codes,strictReserve:true,note:'Held for '+poId+' (data entry)',
      moreBuckets:more.map(function(g){return{fabType:g.stock.fabType,gsm:g.stock.gsm,color:g.stock.color,unit:g.stock.unit||'kg',reserveRollCodes:g.codes};})}));
  }
  return _fabInvUpsert(Object.assign(base,{releaseRollCodes:main.codes,strictRelease:true,requireReservedFor:poId,note:'Hold on '+poId+' released (data entry)',
    moreBuckets:more.map(function(g){return{fabType:g.stock.fabType,gsm:g.stock.gsm,color:g.stock.color,unit:g.stock.unit||'kg',releaseRollCodes:g.codes};})}));
}

/**
 * Save what Kashif typed. input = {sizes,split,master,rolls}; expectedRev = cutEntry.rev the screen was opened at (0 = none yet).
 * The first save of a draft moves it to in-progress (in_production / cutting), stamps entryStartedAt and writes the entry_started
 * history row. Rolls are held for the PO with the engine's STRICT reserve; rolls taken off the list are released. A save that
 * both adds and removes rolls is two steps (release first), because the engine does one kind of stock operation per call: if the
 * second fails, the PO still lists the old rolls and the next save repairs it.
 * Never throws.
 */
async function poeSaveEntry(poId,o){
  try{
    o=o||{};
    const who=_poeWho();
    if(!who||!poeCanEnter(who.u))return _poeFail('forbidden','Only Kashif enters data on a PO. Nothing was saved.');
    if(typeof poId!=='string'||!POE_ID_RE.test(poId))return _poeFail('invalid','That is not a PO number.');
    if(_poeOffline())return _poeFail('offline','No connection. Data entry needs a connection (the stock hold is a transaction), so nothing was saved.');
    const cl=poeEntryClean(o.input);
    if(cl.problems.length)return _poeFail('invalid',cl.problems[0]+(cl.problems.length>1?' (and '+(cl.problems.length-1)+' more)':'')+' Nothing was saved.',{problems:cl.problems});
    const rd=await _poeReadPo(poId);
    if(rd.err)return rd.err;
    const live=rd.po;
    if(poeEntryEmpty(cl.entry)&&poeEntryEmpty(live&&live.cutEntry))return _poeFail('invalid','There is nothing to save yet.');   // saved data can be cleared: the rolls go back and the PO can be cancelled
    const g=poeWritable(live,o.expectedRev);
    if(!g.ok)return _poeFail(g.code,g.error);
    // the first save starts cutting: only from the version of the PO that is on the screen
    const moved=function(p){return !p.entryStartedAt&&typeof o.sheetVersion==='number'&&(p.sheetVersion||0)!==o.sheetVersion;};
    if(moved(live))return _poeFail('changed',poId+' was changed after you opened it. Nothing was saved.',{po:live});
    const buckets=_poeBuckets();
    const prevRolls=_poeObj(live.cutEntry)&&Array.isArray(live.cutEntry.rolls)?live.cutEntry.rolls:[];
    const newCodes={};cl.entry.rolls.forEach(function(r){newCodes[r.rollCode]=true;});
    const removed=prevRolls.filter(function(r){return r&&!newCodes[r.rollCode];});
    const nowMs=Date.now();
    const rev=g.rev+1;
    const entry=Object.assign({},cl.entry,{rev:rev,updatedAt:nowMs,updatedBy:who.u});
    const first=!live.entryStartedAt;
    const update={cutEntry:entry};
    if(first){update.entryStartedAt=nowMs;update.entryStartedBy=who.u;}
    if(g.stage==='draft'){update.poStatus='in_production';update.currentStage='cutting';if(live.releasedAt===undefined||live.releasedAt===null||live.releasedAt==='')update.releasedAt=nowMs;}
    let hist=null;
    if(first){
      hist=_poeHistory({type:'entry_started',from:g.stage==='draft'?'draft':'in_progress',to:'in_progress',data:{rev:rev}},who,nowMs);
      if(hist.error)return _poeFail('failed',hist.error);
    }
    const poRef=doc(db,'pos',poId);
    const txReads=async function(tx){
      const ps=await tx.get(poRef);
      const l2=ps&&ps.exists()?ps.data():null;
      const w2=poeWritable(l2,o.expectedRev);
      if(!w2.ok)throw _poeErr(w2.code,w2.error);
      if(moved(l2))throw Object.assign(_poeErr('changed',poId+' was changed after you opened it. Nothing was saved.'),{po:l2});
      return{live:l2};
    };
    const txWrites=function(tx){
      tx.update(poRef,update);
      if(hist)tx.set(doc(db,'pos',poId,'history',hist.id),hist.data);
    };
    // 1. rolls taken off the list: release only the ones the stock still shows as held for this PO (an owner may have freed one by hand)
    if(removed.length){
      const heldNow=removed.filter(function(r){const st=buckets[r.invKey];const x=st&&(st.rolls||[]).find(function(y){return y.rollCode===r.rollCode;});return x&&x.status==='reserved'&&x.reservedPO===poId;});
      if(heldNow.length){
        const gr=_poeGroupCodes(heldNow,buckets);
        if(gr.error)return _poeFail('unread',gr.error+' Nothing was saved.');
        // the pos write rides with this call only when nothing is left to add afterwards
        const withPos=cl.entry.rolls.length===0;
        await _poeEngineOp('release',gr.groups,poId,withPos?{txReads:txReads,txWrites:txWrites}:{});
        if(withPos)return _poeSaved(poId,update,entry,rev,'release');
      }
    }
    // 2. every roll on the list is held for the PO (a roll already held for it is a no-op), and the pos write rides along
    if(cl.entry.rolls.length){
      const gr=_poeGroupCodes(cl.entry.rolls,buckets);
      if(gr.error)return _poeFail('unread',gr.error+' Nothing was saved.');
      await _poeEngineOp('reserve',gr.groups,poId,{txReads:txReads,txWrites:txWrites});
      return _poeSaved(poId,update,entry,rev,'reserve');
    }
    // 3. no rolls and nothing to release: a plain transaction
    await runTransaction(db,async function(tx){const pre=await txReads(tx);void pre;txWrites(tx);});
    return _poeSaved(poId,update,entry,rev,'plain');
  }catch(e){return _poeFromError(e);}
}
function _poeSaved(poId,update,entry,rev,how){
  try{
    const mem=typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs.find(function(p){return p&&(p.id===poId||p.fbKey===poId);}):null;
    if(mem)Object.assign(mem,update);
  }catch(e){}
  return{ok:true,rev:rev,entry:entry,how:how,startedNow:!!update.entryStartedAt};
}

async function _poeReadHold(poId){
  try{
    const s=await getDoc(doc(db,'po_marks',poId));
    if(s&&s.metadata&&s.metadata.fromCache)return{unread:true};
    const row=s&&s.exists()?s.data():null;
    return{hold:typeof phMarkOnHold==='function'?phMarkOnHold(row):!!(row&&row.marks&&row.marks.hold),row:row};
  }catch(e){return{unread:true};}
}
// The words for a cut the live document refuses (poCutTxPlan's {state}).
function _poeBlockedText(b,po){
  const id=po&&po.id||'This PO';
  if(!b)return'The cut could not be recorded.';
  if(b.state==='range')return b.total+' pcs is outside the '+b.rng.min+'–'+b.rng.max+' allowed for '+b.qty+' ordered. A manager (Afnan, Ammar or Mustafa) must approve a cut variance on the PO page first. Nothing was saved.';
  if(b.state==='done')return id+' is already live. Nothing was changed.';
  if(b.state==='input')return(b.msg||'The numbers are not valid.')+' Nothing was saved.';
  if(b.state==='reserved')return id+' is not in progress yet. Nothing was saved.';
  if(b.state==='wrongStage')return id+' is no longer at cutting. Nothing was saved.';
  return id+' could not be found. Nothing was saved.';
}
/**
 * 'Data complete: make PO live'. Kashif only. ONE transaction: the gate pass (number minted inside it, every roll must be held for
 * exactly this PO), the roll takes, the cut, the bundles and their counter, the PO's move to QC and the po_live history row.
 * When the PO has outside work, the gate pass for the FIRST vendor (js/vendor-pass.js) is written in it too, with the next number.
 * Refused, with nothing written and no number spent, when: the data is incomplete, a manager's hold is on, the cut is outside the
 * gate and no variance is approved, a roll is gone or no longer held for this PO, a roll's weight changed, or anyone saved the entry
 * since expectedRev.
 */
async function poeMakeLive(poId,o){
  try{
    o=o||{};
    const who=_poeWho();
    if(!who||!poeCanEnter(who.u))return _poeFail('forbidden','Only Kashif makes a PO live. Nothing was saved.');
    if(typeof poId!=='string'||!POE_ID_RE.test(poId))return _poeFail('invalid','That is not a PO number.');
    if(_poeOffline())return _poeFail('offline','No connection. Going live needs a connection, so nothing was saved.');
    if(typeof fabIssueCommit!=='function'||typeof poCutTxPlan!=='function'||typeof vgpBuild!=='function')return _poeFail('unavailable','The stock and cutting code is not loaded. Reload the page. Nothing was saved.');
    const rd=await _poeReadPo(poId);
    if(rd.err)return rd.err;
    const live=rd.po;
    const g=poeWritable(live,o.expectedRev);
    if(!g.ok)return await _poeWasLive(live,o.expectedRev,who)||_poeFail(g.code,g.error);
    if(g.stage!=='in_progress')return _poeFail('incomplete',poId+' has no data entered yet.');
    const cl=poeEntryClean(live.cutEntry);
    if(cl.problems.length)return _poeFail('invalid','The saved entry has a problem: '+cl.problems[0]+' Fix it and save again. Nothing was changed.');
    const gateNow=typeof poCutGateFor==='function'?poCutGateFor(live):null;
    const chk=poeCheck(live,cl.entry,{gate:gateNow});
    if(!chk.complete)return _poeFail('incomplete','Not everything is entered yet (missing: '+chk.missing.join(', ')+'). Nothing was changed.',{missing:chk.missing});
    const hold=await _poeReadHold(poId);
    if(hold.unread)return _poeFail('unread','The manager marks could not be read from the server, so a hold cannot be ruled out. Nothing was changed. Try again.');
    if(hold.hold)return _poeFail('hold',poId+' is on hold by a manager'+(hold.row&&hold.row.marks&&hold.row.marks.hold&&hold.row.marks.hold.reason?' ("'+hold.row.marks.hold.reason+'")':'')+'. It cannot go live until the hold is lifted. Nothing was changed.');
    if(chk.totals.gate&&!chk.totals.gate.inside)return _poeFail('gate',_poeBlockedText({state:'range',total:chk.totals.pieces,rng:{min:chk.totals.gate.min,max:chk.totals.gate.max},qty:chk.totals.ordered},live));
    const plan=poeBuildCommitPlan(live,cl.entry,_poeBuckets());
    if(plan.error)return _poeFail('unread',plan.error+' Nothing was changed.');
    const poRef=doc(db,'pos',poId);
    const nowMs=Date.now();
    const entryRev=g.rev;
    const job=vgpFirst(live);let vendorPass=null;   // the vendor the cut goes to first: its gate pass is made in this same commit. None on a PO that is stitched first (garment dye)
    const follow=job&&!(await vgpReady()).ok?['vendor']:[];   // the day the pieces are expected back is the vendor's own; not read: the usual days are used, and it is said
    const txReads=async function(tx){
      const ps=await tx.get(poRef);
      const l2=ps&&ps.exists()?ps.data():null;
      const w2=poeWritable(l2,entryRev);
      if(!w2.ok)throw _poeErr(w2.code,w2.error);
      if(JSON.stringify(vgpFirst(l2))!==JSON.stringify(job))throw _poeErr('stale',poId+' was changed a moment ago (its outside work). Reload it. Nothing was changed.');
      const ms=await tx.get(doc(db,'po_marks',poId));
      const row=ms&&ms.exists()?ms.data():null;
      if(typeof phMarkOnHold==='function'&&phMarkOnHold(row))throw _poeErr('hold',poId+' was put on hold by a manager a moment ago. Nothing was changed.');
      // each roll's weight on the shelf must still be the weight the entry was typed against
      for(const grp of plan.groups){
        const is=await tx.get(doc(db,'fabric_inventory',grp.key));
        const rolls=is&&is.exists()&&Array.isArray(is.data().rolls)?is.data().rolls:[];
        for(const r of grp.rolls){
          const x=rolls.find(function(y){return y.rollCode===r.rollCode;});
          if(!x)throw _poeErr('rolls','Roll '+r.rollCode+' is not in the stock record any more. Nothing was changed.',{rollCodes:[r.rollCode]});
          if(Math.abs((x.weight||0)-r.weight)>POE_WEIGHT_EPS)throw _poeErr('weight','Roll '+r.rollCode+' now weighs '+x.weight+', not '+r.weight+' (it changed after the entry was typed). Open the entry, pick the roll again and save. Nothing was changed.',{rollCodes:[r.rollCode]});
        }
      }
      const cp=await poCutTxPlan(tx,{fbKey:poId,po:{id:l2.id||poId},actual:plan.actual,pend:plan.pend,cutWt:plan.fabQty,cutRolls:String(plan.rollCodes.length),reuse:null,entry:true,nextStage:'qc',
        extraPo:null,history:null,consumedFromInv:plan.consumed,fabricFail:null,nowMs:nowMs,fabUnit:cl.entry.unit});
      if(cp.blocked)throw _poeErr(cp.blocked.state==='range'?'gate':(cp.blocked.state==='done'?'live':'blocked'),_poeBlockedText(cp.blocked,l2));
      return{plan:cp,live:l2};
    };
    const txWrites=function(tx,ctx){
      const gpId=ctx.mint.id;
      const h=_poeHistory({type:'po_live',from:'in_progress',to:'live',data:{gpId:gpId,pieces:plan.cutQty,bundles:plan.totalBundles,entryRev:entryRev}},who,nowMs);
      if(h.error)throw _poeErr('failed',h.error);
      const extraPo={'cutEntry.committedAt':nowMs,'cutEntry.committedBy':who.u,'cutEntry.passId':gpId,'cutEntry.committedRev':entryRev,'cutMaster':cl.entry.master,'liveAt':nowMs,'liveBy':who.u};
      ctx.pre.plan.write(tx,{extraPo:extraPo,history:{id:h.id,data:h.data}});
      if(job){const v=ctx.mint.more[0];vendorPass=Object.assign({id:v.id},vgpBuild(live,job,plan.sizeBreakdown));tx.set(v.dref,vendorPass);}
    };
    let done;
    try{done=await fabIssueCommit({po:poId,articleName:live.name||'',articleCode:live.code||'',dest:'Factory',date:typeof _fabToday==='function'?_fabToday():new Date(nowMs+5*3600000).toISOString().slice(0,10),
      groups:plan.groups,primary:plan.primary,rollCodes:plan.rollCodes,fabUnit:cl.entry.unit,fabQty:plan.fabQty,partialUse:plan.partialUse,partialRolls:plan.partialRolls,fabrics:plan.fabrics,
      ribStock:null,ribCodes:[],ribData:{},sizeBreakdown:plan.sizeBreakdown,cutQty:plan.cutQty,totalBundles:plan.totalBundles,avgConsumption:plan.avgConsumption,consumptionUnit:cl.entry.unit,
      cutMaster:cl.entry.master,requireReservedFor:poId,mintCount:job?2:1,txReads:txReads,txWrites:txWrites});}
    catch(e){   // the answer can be lost after the server did it: look before saying that it failed
      const again=e&&e.poe&&e.poe!=='live'?{}:await _poeReadPo(poId),was=again.po?await _poeWasLive(again.po,entryRev,who):null;
      if(was)return was;
      throw e;
    }
    const late=await _poeAfterLive(poId,entryRev,done.payload,{actual:plan.actual,cutQty:plan.cutQty,totalBundles:plan.totalBundles},who,vendorPass);
    return{ok:true,gpId:done.gpId,vendorPass:vendorPass,pieces:plan.cutQty,bundles:plan.totalBundles,followUps:follow.concat(late)};
  }catch(e){return _poeFromError(e);}
}
/* The PO is live already: by this person, from this very entry? Then an earlier press did it and only its answer was lost. The follow-ups run now (each is safe to run twice). */
async function _poeWasLive(po,rev,who){
  const e=po&&poeStageOf(po)==='live'&&_poeObj(po.cutEntry)?po.cutEntry:null;
  if(!e||e.committedBy!==who.u||e.committedRev!==rev)return null;
  let rows=[];const notes=[];
  try{rows=await _poeReadPasses(po.id);}catch(x){notes.push('passes');}
  const pass=rows.find(function(p){return p.id===e.passId;})||null,job=vgpFirst(po),vendorPass=job?vgpPassOf(po,job.kind,rows):null,t=poeCheck(po,e).totals,actual={};
  POE_SIZES.forEach(function(z){actual[z]=e.sizes&&e.sizes[z]||0;});
  const follow=pass?await _poeAfterLive(po.id,rev,pass,{actual:actual,cutQty:t.pieces,totalBundles:t.bundles},who,vendorPass):[];
  return{ok:true,gpId:e.passId,vendorPass:vendorPass,pieces:t.pieces,bundles:t.bundles,followUps:notes.concat(follow)};
}
/* The gate passes of one PO as the server has them. They replace the copies on this page. */
async function _poeReadPasses(poId){
  const s=await getDocs(query(collection(db,'gatepasses'),where('poId','==',poId)));
  if(s.metadata&&s.metadata.fromCache)throw new Error('no connection');
  const rows=s.docs.map(function(d){return d.data();}),on={};
  rows.forEach(function(p){on[p.id]=true;});
  if(typeof allPasses!=='undefined'&&Array.isArray(allPasses))allPasses=rows.concat(allPasses.filter(function(p){return p&&!on[p.id];})).sort(function(a,b){return(b.ts||0)-(a.ts||0);});
  return rows;
}
// After the commit, best effort, never undoing the PO: the PO and its passes in memory, the activity row, and the embellishment chain the legacy flow tops up. Gives back what failed: a name, or {k:name,why}.
async function _poeAfterLive(poId,rev,pass,cut,who,vendorPass){
  const notes=[],now=Date.now();
  if(typeof gplAfterIssue==='function')[pass,vendorPass].filter(Boolean).forEach(gplAfterIssue);
  const po=typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs.find(function(p){return p&&(p.id===poId||p.fbKey===poId);}):null;
  if(po&&poeStageOf(po)!=='live')Object.assign(po,{currentStage:'qc',cutAt:new Date(now).toISOString(),cutQty:Object.assign({},cut.actual),liveAt:now,liveBy:who.u,
    stages:Object.assign({},po.stages||{},{cutting:Object.assign({},(po.stages||{}).cutting,{done:true})}),cutEntry:Object.assign({},po.cutEntry,{committedAt:now,committedBy:who.u,committedRev:rev,passId:pass.id})});
  try{if(typeof logActivity==='function')await logActivity('PO made live',poId+' · '+pass.id+' · '+cut.cutQty+' pcs in '+cut.totalBundles+' bundles by '+who.name+(vendorPass?' · '+vendorPass.id+' to '+vendorPass.dest+' ('+vendorPass.purpose+')':''));}catch(e){notes.push('activity');}
  for(const job of[function(){return embOnFabricIssued(po,pass);},function(){return embOnCuttingDone(po,Object.assign({},cut.actual));}]){   // each gives null (no job needed) or {ok,error}, and does not reject
    const r=po?await job():null;
    if(r&&r.ok===false){notes.push({k:'embellishment',why:r.error});break;}
  }
  return notes;
}
/* May these be the same colour? No only when both name colours we know and none of them is close: "Jet Black" is Black, "Navy" is a Blue, "Raw White" is not "Caramel Brown". */
const POE_TINT_NEAR=['NVY BLU','ROY BLU','SKY BLU','TEL BLU','TEL GRN','MOC BRN','MOC BEG','BEG WHT','RED MRN','YEL GLD'];
function poeTintSame(a,b){
  const of=function(t){
    t=String(t||'').trim();const l=FABRIC_COLOR_MAP.filter(function(m){return m[0].test(t);}).map(function(m){return m[1];});
    if(/black/i.test(t))l.push('BLK');if(/white|ecru/i.test(t))l.push('WHT');if(/charcoal/i.test(t))l.push('GRY','BLK');if(/caramel/i.test(t))l.push('BRN');
    return l.filter(function(c){return c!=='BLU'||!l.some(function(x){return/NVY|ROY|SKY/.test(x);});});   // "Navy Blue" is navy, not any blue
  },x=of(a),y=of(b);
  return!x.length||!y.length||x.some(function(p){return y.some(function(q){return p===q||POE_TINT_NEAR.indexOf(p+' '+q)>=0||POE_TINT_NEAR.indexOf(q+' '+p)>=0;});});
}
/* The words on a roll that is not the fabric (or not the colour) the PO asks for: 'fabric', 'colour' or ''. A warning only. Rib is a trim of any PO, and what is not written is never a warning. */
function poeRollOdd(po,b){
  const known=function(map,t){const m=map.find(function(x){return x[0].test(String(t||'').trim());});return m?m[1]:'';},gsm=function(t){const m=/(\d{2,3})\s*gsm/i.exec(t);return m?Number(m[1]):0;};
  if(!b||typeof FABRIC_TYPE_MAP==='undefined'||/rib/i.test(b.fabType))return'';
  const want=[[po.fabric,po.colour],po.fabric2?[po.fabric2.type,po.fabric2.colour||po.colour]:null].filter(function(w){return w&&w[0];}),have=known(FABRIC_TYPE_MAP,b.fabType),dyed=po.work&&po.work.dye&&!po.finishedColour;
  const same=want.filter(function(w){const k=known(FABRIC_TYPE_MAP,w[0]),g=gsm(w[0]);return(!k||!have||k===have)&&(!g||!b.gsm||Math.abs(g-b.gsm)<=g*0.1);});
  if(want.length&&!same.length)return'fabric';
  return same.length&&!dyed&&!same.some(function(w){return poeTintSame(w[1],b.color);})?'colour':'';
}
/** Kashif asks for a cut variance: a bell row to each manager (the manager approves on the PO page, the existing override). Never throws. */
async function poeRequestVariance(poId,o){
  try{
    const who=_poeWho();
    if(!who||!poeCanEnter(who.u))return _poeFail('forbidden','Only Kashif asks for a cut variance here.');
    if(typeof poId!=='string'||!POE_ID_RE.test(poId))return _poeFail('invalid','That is not a PO number.');
    if(_poeOffline())return _poeFail('offline','No connection. The request was not sent.');
    const esc=function(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');};
    const pieces=Number(o&&o.pieces)||0,ordered=Number(o&&o.ordered)||0;
    const day=new Date(Date.now()+5*3600000).toISOString().slice(0,10);
    const sent=[];
    for(const m of POE_MANAGERS){
      const id='poe_var_'+poId+'_'+m+'_'+day;
      await setDoc(doc(db,'hrm_notifications',id),{id:id,type:'po_cut_variance_request',source:'po_entry',title:esc('Cut variance needed: '+poId),
        message:esc(who.name+' cut '+pieces+' pcs against '+ordered+' ordered on '+poId+'. Approve a cut variance on the PO page so it can go live.'),
        forUser:m,forRole:'',relatedTo:poId,createdAt:Date.now(),readBy:[],priority:'high',actionRequired:true,actionUrl:'po-entry:'+poId});
      sent.push(m);
    }
    return{ok:true,sent:sent};
  }catch(e){return _poeFromError(e);}
}

/* ═══ Screen ══════════════════════════════════════════════════════════════ */
const _poe={active:null,po:null,w:null,host:null,back:null,view:'entry',msg:null,busy:false,dirty:false,typed:0,summary:0,pick:{key:'',sel:{}},scan:'',variance:false,newer:false,keep:null,passes:'',late:[]};
function _poeE(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined&&text!==null)n.textContent=text;return n;}
function _poeD(key,params){return typeof phI18nD==='function'?phI18nD(key,params):String(key);}
function _poeT(node,key,params){if(typeof phI18nSet==='function')phI18nSet(node,_poeD(key,params));else node.textContent=String(key);return node;}
function _poeTE(tag,cls,key,params){return _poeT(_poeE(tag,cls),key,params);}
function _poeAttr(key,params){return typeof phI18nAttr==='function'?phI18nAttr(_poeD(key,params)):String(key);}
function _poeBtn(cls,key,onclick,opts){
  const b=_poeE('button','wb-btn wb-press '+cls);b.type='button';_poeT(b,key,opts&&opts.params);
  if(opts&&opts.disabled){b.disabled=true;b.setAttribute('aria-disabled','true');}
  if(onclick&&!(opts&&opts.disabled))b.onclick=onclick;
  return b;
}
function _poeUser(){const w=_poeWho();return w?w.u:'';}
function _poeIsPc(){try{return typeof poFlowIsPc==='function'&&poFlowIsPc()===true;}catch(e){return false;}}
function _poeEditable(){
  if(!_poe.po)return false;
  const st=poeStageOf(_poe.po);
  return poeCanEnter(_poeUser())&&_poeIsPc()&&(st==='draft'||st==='in_progress');
}
function _poeFmtDue(ms){
  if(typeof ms!=='number'||!isFinite(ms))return'';
  const d=new Date(ms+5*3600000),p=function(n){return n<10?'0'+n:''+n;};
  return['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d.getUTCDay()]+' '+d.getUTCDate()+' '+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getUTCMonth()]+' '+p(d.getUTCHours())+':'+p(d.getUTCMinutes())+' PKT';
}
const _poeDayTyped=function(d){const o={};Object.keys(d.sizes).forEach(function(k){o[k]=String(d.sizes[k]);});return{at:d.at,by:d.by,sizes:o};};
function _poeWorkingFrom(po){
  const ce=_poeObj(po.cutEntry)?po.cutEntry:{};
  const w={sizes:{},splitText:{},days:(ce.days||[]).map(_poeDayTyped),master:ce.master||'',rolls:[]};
  POE_SIZES.forEach(function(s){if(ce.sizes&&ce.sizes[s]!==undefined)w.sizes[s]=String(ce.sizes[s]);if(ce.split&&Array.isArray(ce.split[s]))w.splitText[s]=ce.split[s].join(' ');});
  w.rolls=(Array.isArray(ce.rolls)?ce.rolls:[]).map(function(r){return{rollCode:r.rollCode,invKey:r.invKey,weight:r.weight,useWeight:String(r.useWeight),unit:r.unit||'kg'};});
  return w;
}
// The typed state -> the writer's input. A bundle list that does not add up is LEFT OUT of the save (and named), never stored.
// Every roll and number of a saved cut is taken out (it was a mistake): its bundle texts go with it.
function _poeTakenOut(w){return!!_poe.po&&!poeEntryEmpty(_poe.po.cutEntry)&&!w.rolls.length&&!POE_SIZES.some(function(s){return String(w.sizes[s]===undefined?'':w.sizes[s]).trim()!=='';});}
function _poeInputFromWorking(){
  const w=_poe.w,out=_poeTakenOut(w),input={sizes:{},split:{},days:w.days,master:w.master,rolls:w.rolls.map(function(r){return{rollCode:r.rollCode,invKey:r.invKey,weight:r.weight,useWeight:r.useWeight,unit:r.unit};})};
  const dropped=[],errors=[];
  POE_SIZES.forEach(function(s){
    const raw=w.sizes[s];
    if(raw!==undefined&&String(raw).trim()!=='')input.sizes[s]=raw;
    const t=w.splitText[s];
    if(!out&&t!==undefined&&String(t).trim()!==''){
      const p=_poeSplit(t);
      if(p&&p.error){dropped.push(s);return;}
      const q=_poeNum(raw);
      if(q===null||p.reduce(function(a,b){return a+b;},0)!==q){dropped.push(s);return;}
      input.split[s]=p;
    }
  });
  return{input:input,dropped:dropped,errors:errors};
}
function _poeWorkingCheck(){
  const r=_poeInputFromWorking();
  const cl=poeEntryClean(r.input);
  const gate=typeof poCutGateFor==='function'?poCutGateFor(_poe.po):null;
  const chk=poeCheck(_poe.po,cl.entry,{gate:gate});
  if(_poe.w.rolls.some(_poeRollBad)){chk.fields.fabric.ok=true;chk.fields.weight.ok=false;chk.complete=false;}   // such a roll is left out of cl.entry
  return{cl:cl,chk:chk,dropped:r.dropped};
}
/* What is wrong with the weight typed on a roll, as [key,params], or null. An empty box means the whole roll. */
function _poeRollBad(r){
  const u=_poeNum(r.useWeight);
  if(String(r.useWeight).trim()==='')return null;
  return!(u>0)?['poe.use_bad']:u>r.weight+POE_WEIGHT_EPS?['poe.use_big',{w:r.weight,unit:r.unit}]:null;
}
function _poeMsg(kind,text,key,params){_poe.msg=text||key?{kind:kind,text:text||'',key:key||null,params:params||null}:null;}

/* ── typing that is not saved yet, kept on this device: one copy per person and PO, with the revision it was typed on ── */
const _poeMem={};   // the same copies, for a browser that keeps nothing: they last until the page is loaded again
function _poeKeepKey(key){return'groovy-poe-'+_poeUser()+'-'+(key||_poe.active);}
function _poeKeepRead(key){const k=_poeKeepKey(key);let t=_poeMem[k];try{t=localStorage.getItem(k)||t;return JSON.parse(t||'null');}catch(e){return null;}}
/** Numbers of this PO are typed on this computer and not saved. */
function poeKept(po){return poeCanEnter(_poeUser())&&!!_poeKeepRead(po.fbKey||po.id);}
/** Unsaved numbers are on the screen: the app does not reload itself now (js/shared.js _gvUpdDecide). */
function poeTyping(){return!!_poe.active&&_poe.dirty;}
function _poeRev(){return _poeNum(_poe.po.cutEntry&&_poe.po.cutEntry.rev)||0;}
function _poeKeepStore(o){const k=_poeKeepKey(),t=JSON.stringify(o);try{localStorage.setItem(k,t);delete _poeMem[k];}catch(e){_poeMem[k]=t;}}
/* An older copy that was offered and not answered yet (_poe.keep) goes along as `old`, so the next key does not write over it. */
function _poeKeepWrite(){_poeKeepStore({rev:_poeRev(),w:_poe.w,at:Date.now(),old:_poe.keep||undefined});}
function _poeKeepDrop(){_poe.keep=null;delete _poeMem[_poeKeepKey()];try{localStorage.removeItem(_poeKeepKey());}catch(e){}}
/* What is on the screen is saved, or the offered copy was thrown away: only what is still open stays. */
function _poeKeepSettle(){if(_poe.dirty)_poeKeepWrite();else if(_poe.keep)_poeKeepStore(_poe.keep);else _poeKeepDrop();}
/* On opening: typing from the same revision comes back by itself. Typing on an older one is only offered, it never replaces what was saved after it. */
function _poeKeepTake(){
  const k=_poeKeepRead();
  if(!k||!_poeObj(k.w)||!Array.isArray(k.w.rolls)||!_poeObj(k.w.sizes)||!_poeObj(k.w.splitText)||!_poeEditable())return;
  for(let x=k;x;x=x.old)if(!Array.isArray(x.w.days))x.w.days=[];   // kept before cuts had days
  if(k.rev===_poeRev()){_poe.w=k.w;_poe.keep=k.old||null;_poe.dirty=true;_poeMsg('warn',null,'poe.m_kept',{when:_poeFmtDue(k.at)});}
  else _poe.keep=k;
}

/**
 * Open a new-style PO (by PO number or document key). o.host: the element to draw into (else the page itself), o.back(): what Back does,
 * o.view: 'sheet' | 'entry' | 'done'. Without a view: a live PO opens finished, a started one in its entry, a draft on its sheet.
 */
function poeOpen(id,o){
  o=o||{};
  const sid=String(id==null?'':id);
  const list=typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs:[];
  const po=list.find(function(p){return p&&(p.fbKey===sid||p.id===sid);});
  if(!po){if(typeof showToast==='function')showToast('That PO is not loaded. Reload the page.',true);return false;}
  if(po.flow!==2){if(typeof showToast==='function')showToast(po.id+' is not a data-entry PO.',true);return false;}
  if(!o.host&&typeof _phUiOn!=='undefined'&&_phUiOn){if(_phUiTab!=='cutting'&&!phGoTab('cutting'))return false;phkOpen(po.id,o.view);return true;}   // from the PO screen inside Production Ops: its Cutting tab
  const key=po.fbKey||po.id,st=poeStageOf(po);
  Object.assign(_poe,{active:key,po:po,host:o.host||null,back:o.back||null,view:st==='live'?'done':o.view||(st==='in_progress'?'entry':'sheet'),msg:null,dirty:false,summary:0,busy:false,variance:false,newer:false,keep:null,passes:'',late:[],pick:{key:'',sel:{}},scan:''});
  _poe.w=_poeWorkingFrom(po);_poeKeepTake();
  if(!o.host){
    try{viewingPO=key;currentPage='po-detail';}catch(e){}
    try{document.querySelectorAll('.nav-item,.mob-nav-item').forEach(function(n){n.classList.remove('on');});}catch(e){}
  }
  _poeRender();
  _poeScan.reset();_poeFocusScan();
  _poeFresh();
  // the masters, the marks (a hold, the comments) and the settings (the working days of "Due") when this page does not have them yet
  if(typeof phLoadAll==='function'&&typeof phCanSee==='function'&&phCanSee()&&['masters','marks','settings'].some(function(x){return!phGet(x).ok;}))
    phLoadAll({only:['masters','marks','settings']}).then(function(){if(_poe.active===key&&!_poe.busy)_poeRender();});
  if(poeCanEnter(_poeUser())&&vgpFirst(po))vgpReady();   // read ahead; going live waits for it
  return true;
}
/* The same PO in a new element: the page around it was drawn again. What was typed stays. */
function poeHost(host){if(!_poe.active)return false;_poe.host=host;_poeTakeMem();_poeRender();return true;}
function poeClose(){_poe.active=null;_poe.host=null;_pcuKitDrop();_pcuKitFell=false;}
// pos.js renderDetailPage asks first: true = this screen owns the page for that PO (so a background refresh does not replace it).
function poeDetailOverride(po){
  if(!_poe.active||_poe.host||!po||(po.fbKey!==_poe.active&&po.id!==_poe.active))return false;
  _poeTakeMem();_poeRender();
  return true;
}
/* The PO as this page holds it now, unless there is unsaved typing on the screen. */
function _poeTakeMem(){
  const fresh=typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs.find(function(p){return p&&(p.fbKey===_poe.active||p.id===_poe.active);}):null;
  if(!fresh||_poe.dirty||_poe.busy)return;
  _poe.po=fresh;_poe.w=_poeWorkingFrom(fresh);
  if(poeStageOf(fresh)==='live')_poe.view='done';
}
/* One read of this PO when it is opened: somebody may have changed it since the page loaded. A finished one reads its gate passes too. Unsaved typing is never replaced: it is said, with a button. */
async function _poeFresh(){
  const key=_poe.active,was=_poeRev(),r=await _poeReadPo(key),here=function(){return _poe.active===key;};
  if(!here()||_poe.busy)return;
  if(r.err){if(!_poe.msg)_poeMsg('warn',null,'poe.m_old_copy');}
  else if(!r.po)_poeMsg('bad',null,'poe.m_gone');
  else{
    const po=Object.assign({},r.po,{fbKey:key});_ponHold(po);
    if(_poe.dirty&&(_poeNum(po.cutEntry&&po.cutEntry.rev)||0)!==was)_poe.newer=true;
    else{const w=_poe.dirty?_poe.w:null;_poe.po=po;_poe.w=w||_poeWorkingFrom(po);if(poeStageOf(po)==='live')_poe.view='done';}
  }
  _poeRender();
  if(poeStageOf(_poe.po)!=='live')return;
  _poe.passes='loading';
  try{await _poeReadPasses(_poe.po.id);if(here())_poe.passes='ok';}catch(e){if(here())_poe.passes='error';}
  if(here())_poeRender();
}
/* The newest saved version on the screen. What was typed is offered, not thrown away. */
async function _poeTakeNewest(){
  const mine={rev:_poeRev(),w:_poe.w,at:Date.now(),old:_poe.keep||undefined},key=_poe.active,r=await _poeReadPo(key);
  if(_poe.active!==key)return;
  if(!r.po){_poeMsg('bad',r.err?r.err.error:null,r.err?null:'poe.m_gone');_poeRender();return;}
  const po=Object.assign({},r.po,{fbKey:key});_ponHold(po);
  Object.assign(_poe,{po:po,w:_poeWorkingFrom(po),newer:false,dirty:false,summary:0,msg:null,keep:mine});
  if(poeStageOf(po)==='live')_poe.view='done';
  _poeRender();
}
function _poeGo(view){_poe.view=view;_poe.summary=0;_poeRender();if(view==='entry')_poeFocusScan();try{(_poe.host?document.getElementById('main-content'):window).scrollTo(0,0);}catch(e){}}
function _poeBack(){
  const k=_poe.active,back=_poe.back;poeClose();
  if(back)back();else if(typeof window.openPODetail==='function'&&k)window.openPODetail(k);
}
function _poeFlowState(){
  if(typeof poFlowState!=='function')return null;
  let settings=null,hold=false,passes=null;
  try{if(typeof phSettingsInfo==='function'){const i=phSettingsInfo();settings=i&&i.known?i.settings:null;}}catch(e){}
  try{hold=typeof phPoOnHold==='function'&&phPoOnHold(_poe.po.id)===true;}catch(e){}
  try{if(typeof allPasses!=='undefined'&&Array.isArray(allPasses))passes=allPasses;}catch(e){}
  try{const s=poFlowState(_poe.po,{passes:passes,now:Date.now(),settings:settings,onHold:hold});return s&&s.model==='flow2'?s:null;}catch(e){return null;}
}
function _poePrintSheet(b){b.disabled=true;return ponPrint(_poe.active).then(function(){b.disabled=false;_poeTakeMem();_poeRender();});}
/* The one bar of the three views: Back, the PO, its state, and what can be done next. */
function _poeBar(po,st,fs){
  const bar=_poeE('div','poe-bar'),on=st==='draft'||st==='in_progress',sheet=on&&(ponOwns(po)||ponOldToCut(po));
  bar.appendChild(_poeBtn('poe-back',_poe.back?'poe.back_list':'poe.back',function(){_poeBack();}));
  bar.appendChild(_poeE('h1','poe-title',po.id+(po.name?' · '+po.name:'')));
  const chips=_poeE('span','poe-chips');
  chips.appendChild(_poeTE('span','poe-chip poe-chip-'+st,st==='live'?'poe.s_live':(st==='in_progress'?'poe.s_progress':(st==='cancelled'?'poe.s_cancelled':'poe.s_draft'))));
  if(fs&&fs.overdue)chips.appendChild(_poeTE('span','poe-chip poe-chip-over','poe.c_overdue'));
  if(fs&&fs.onHold)chips.appendChild(_poeTE('span','poe-chip poe-chip-hold','poe.c_hold'));
  bar.appendChild(chips);
  if(fs&&fs.due&&st==='in_progress')bar.appendChild(_poeTE('span','poe-due','poe.due',{when:_poeFmtDue(fs.due)}));
  if(_poe.view==='entry'){const save=_poeE('span','poe-save');save.id='poe-save-state';bar.appendChild(save);}
  const act=_poeE('span','poe-act');bar.appendChild(act);
  if(_poe.view==='entry')act.appendChild(_poeBtn('','poe.see_sheet',function(){_poeGo('sheet');}));
  if(sheet){const pr=_poeBtn('poe-print','poe.print_sheet',function(){_poePrintSheet(pr);});act.appendChild(pr);}
  if(_poe.view==='sheet'&&on){
    if(_poeEditable())act.appendChild(_poeBtn('key poe-start',st==='draft'?'poe.start':'poe.continue',function(){_poeGo('entry');}));
    else if(st==='in_progress')act.appendChild(_poeBtn('poe-start','poe.see_entry',function(){_poeGo('entry');}));
  }
  return bar;
}
/* What is wrong or new, above every view, each with its way out. */
function _poeNotices(){
  const box=_poeE('div','poe-notices'),line=function(cls,key,params,btns){const n=_poeE('div','wb-note '+cls);n.setAttribute('role',cls==='bad'?'alert':'status');n.appendChild(_poeTE('span','',key,params));(btns||[]).forEach(function(b){n.appendChild(b);});box.appendChild(n);};
  if(_poe.newer)line('bad','poe.m_newer',null,[_poeBtn('','poe.show_newest',function(){_poeTakeNewest();})]);
  if(_poe.keep)line('warn','poe.m_keep_old',{when:_poeFmtDue(_poe.keep.at)},[
    _poeBtn('','poe.keep_use',function(){_poe.w=_poe.keep.w;_poe.keep=_poe.keep.old||null;_poeTouched();_poeRender();}),_poeBtn('','poe.keep_drop',function(){_poe.keep=_poe.keep.old||null;_poeKeepSettle();_poeRender();})]);
  const st=poeStageOf(_poe.po),old=_poe.view!=='done'&&(st==='draft'||st==='in_progress')&&ponOwns(_poe.po)?povOld(_poe.po):null;
  if(old){const b=_poeBtn('key','poe.print_sheet',function(){_poePrintSheet(b);});line('bad poe-old',old.key,old.params,[b]);if(old.change)box.lastChild.insertBefore(_poeE('small','',old.change),b);}
  _poe.late.forEach(function(k){line('warn','poe.late_'+(k.k||k),k);});
  if(_poe.view!=='entry'&&_poe.msg){const n=_poeE('div','wb-note '+({bad:'bad',warn:'warn'}[_poe.msg.kind]||'')),m=_poe.msg;if(m.key)_poeT(n,m.key,m.params);else n.textContent=m.text;n.setAttribute('role',m.kind==='bad'?'alert':'status');box.appendChild(n);}
  return box.firstChild?box:null;
}
/* Draw again, and leave the caret where it was. */
function _poeRender(){
  const host=_poe.host||document.getElementById('main-content');
  if(!host||!_poe.po)return;
  if(_pcuKitTry(host))return;   // the new look has this view (below); else today's drawing follows
  const po=_poe.po,st=poeStageOf(po),fs=_poeFlowState(),was=document.activeElement,id=was&&was.id&&/^poe-/.test(was.id)?was.id:'',at=id&&typeof was.selectionStart==='number'?[was.selectionStart,was.selectionEnd]:null;
  const page=_poeE('div','wb poe-page');page.id='poe-page';
  page.appendChild(_poeBar(po,st,fs));
  const notices=_poeNotices();if(notices)page.appendChild(notices);
  page.appendChild(_poe.view==='done'?povDone(po,_poe.passes):_poe.view==='sheet'?povSheet(po):_poeEntry(po,st));
  while(host.firstChild)host.removeChild(host.firstChild);
  host.appendChild(page);
  if(_poe.view==='entry')_poeLive();
  const now=id?document.getElementById(id):null;
  if(now&&now.focus){now.focus();if(at&&now.setSelectionRange)try{now.setSelectionRange(at[0],at[1]);}catch(e){}}
}
/* The manager's marks (a hold with its reason, priority, colour) and every comment on the PO. */
function _poeMarks(id){
  const box=_poeE('div','poe-marks');
  if(typeof phmkSummaryNode==='function')[phmkSummaryNode(id,{noComments:true}),phmkThreadNode(id)].forEach(function(n){if(n)box.appendChild(n);});
  return box.firstChild?box:null;
}
function _poeEntry(po,st){
  const edit=_poeEditable(),wc=_poeWorkingCheck(),grid=_poeE('div','poe-grid'),left=_poeE('div','poe-doc');
  if(!edit&&(st==='draft'||st==='in_progress'))left.appendChild(_poeTE('div','poe-note poe-ro',poeCanEnter(_poeUser())?'poe.ro_phone':(poeIsManager(_poeUser())?'poe.ro_manager':'poe.ro_viewer')));
  const notes=_poeNotes(po);if(notes)left.appendChild(notes);
  left.appendChild(_poeCutBlock(po,st,edit,wc));
  left.appendChild(_poeInfoGrid(po,wc));
  const rail=_poeE('div','poe-rail');rail.id='poe-rail';
  grid.appendChild(left);grid.appendChild(rail);
  return grid;
}
function _poeInfoGrid(po,wc){
  const g=_poeE('div','poe-info');
  const cell=function(lk,val){const c=_poeE('div','poe-cell');c.appendChild(_poeTE('span','poe-k',lk));c.appendChild(_poeE('span','poe-v',val===undefined||val===null||val===''?'—':String(val)));g.appendChild(c);};
  cell('poe.k_po',po.id);cell('poe.k_issuedby',po.createdBy||'—');
  cell('poe.k_pattern',_poPattern(po));cell('poe.k_article',po.name||'');cell('poe.k_code',po.code||'');cell('poe.k_fabric',po.fabric||'');
  const sizes=POE_SIZES.filter(function(s){return(Number(po.sizes&&po.sizes[s])||0)>0;}).map(function(s){return s+' '+po.sizes[s];}).join('   ');
  cell('poe.k_sizes',sizes);
  cell('poe.k_qty',po.qty);
  cell('poe.k_ratio',po.layers>0?_ponRatioOf(po):po.ratio||'');
  if(typeof ponOwns==='function'&&ponOwns(po)){
    if(po.layers>0)cell('poe.k_layers',po.layers);
    cell('poe.k_colour',po.colour||'');
    if(po.finishedColour)cell('poe.k_finished',po.finishedColour);
    if(_ponTwo(po))cell('poe.k_fabric2',_ponTwo(po));
    const tr=function(k){return k.key?_poeTE('span','poe-v',k.key,k.params):_poeTE('span','poe-v',k);},put=function(lk,ks){const c=_poeE('div','poe-cell');c.appendChild(_poeTE('span','poe-k',lk));ks.forEach(function(k){c.appendChild(tr(k));});g.appendChild(c);};
    const w=vgpJobs(po).map(function(j){return{key:'poe.job_at',params:{job:_poeD('poe.job_'+j.kind),vendor:j.vendor}};});
    put('poe.k_work',w.length?w:['poe.w_none']);
    put('poe.k_prio',['poe.p_'+(PON_PRIO[po.priority]?po.priority:'normal')]);
  }
  const t=wc.chk.totals;
  cell('poe.k_weight',t.used>0?t.used+' '+t.unit:'');
  cell('poe.k_avg',t.avgG!==null?t.avgG+' g':t.avgM!==null?t.avgM+' m':'');
  return g;
}
/* The notes of the PO, and those added after cutting started. */
function _poeNotes(po){
  const added=Array.isArray(po.addNotes)?po.addNotes:[],d=_poeE('div','poe-notes');
  if(!po.notes&&!added.length)return null;
  d.appendChild(_poeTE('div','poe-k','poe.k_notes'));
  if(po.notes)d.appendChild(_poeE('div','poe-note-t',po.notes));
  added.forEach(function(n){const p=_poeE('div','poe-note-t poe-note-add');p.appendChild(_poeE('b','',n.byName+', '+_poeFmtDue(n.at)+': '));p.appendChild(document.createTextNode(n.text));d.appendChild(p);});
  return d;
}
// who started the entry, for the cut heading (one place, so today's screen and the new look say the same)
function _poeStartedBy(po){return po.entryStartedBy?(poeCanEnter(po.entryStartedBy)?'Kashif':po.entryStartedBy):'Kashif';}
// ── the cut block: 1 fabric, 2 master, 3 sizes ──
function _poeCutBlock(po,st,edit,wc){
  const blk=_poeE('section','poe-cut');
  const by=_poeStartedBy(po);
  blk.appendChild(_poeTE('div','poe-cut-head','poe.cut_head',{by:by}));

  const a=_poeE('div','poe-sec');a.appendChild(_poeSecTitle('1','poe.fabric_used'));
  a.appendChild(_poeRollsTable(edit));
  if(edit)a.appendChild(_poeRollPicker());
  blk.appendChild(a);

  const b=_poeE('div','poe-sec');b.appendChild(_poeSecTitle('2','poe.master'));
  b.appendChild(_poeMasterField(edit));blk.appendChild(b);

  const c=_poeE('div','poe-sec');c.appendChild(_poeSecTitle('3','poe.pieces_by_size'));
  c.appendChild(_poeSizesTable(po,edit,wc));blk.appendChild(c);
  return blk;
}
function _poeSecTitle(no,key){const t=_poeE('div','poe-sec-t');t.appendChild(_poeE('span','poe-no',no));t.appendChild(_poeTE('span','poe-sec-name',key));return t;}
function _poeRollState(r){
  const st=_poeBucketRoll(r);
  if(!st)return{key:'poe.roll_unknown',cls:'bad'};
  const s=st.status||'in_stock';
  if(s==='reserved'&&st.reservedPO===_poe.po.id)return{key:'poe.roll_held',cls:'ok'};
  if(s==='in_stock')return{key:'poe.roll_will_hold',cls:'warn'};
  if(s==='reserved')return{key:'poe.roll_other_po',cls:'bad'};
  return{key:'poe.roll_gone',cls:'bad'};
}
function _poeBucketRoll(r){
  const b=_poeBuckets()[r.invKey];
  return b&&Array.isArray(b.rolls)?b.rolls.find(function(x){return x.rollCode===r.rollCode;})||null:null;
}
function _poeRollsTable(edit){
  const wrap=_poeE('div','poe-tablewrap');
  const t=_poeE('table','poe-table poe-rolls');
  const hr=_poeE('tr');['poe.th_code','poe.th_fabric','poe.th_full','poe.th_used','poe.th_left','poe.th_status',''].forEach(function(k){const th=_poeE('th');if(k)_poeT(th,k);hr.appendChild(th);});
  const th=_poeE('thead');th.appendChild(hr);t.appendChild(th);
  const tb=_poeE('tbody');
  const rolls=_poe.w.rolls;
  if(!rolls.length){const tr=_poeE('tr');const td=_poeE('td','poe-empty');td.colSpan=7;_poeT(td,'poe.no_rolls');tr.appendChild(td);tb.appendChild(tr);}
  rolls.forEach(function(r,i){
    const tr=_poeE('tr');
    tr.appendChild(_poeE('td','poe-b',r.rollCode));
    const bk=_poeBuckets()[r.invKey];
    tr.appendChild(_poeE('td','',bk?(bk.fabType+' '+(bk.gsm||0)+'gsm '+bk.color):r.invKey));
    tr.appendChild(_poeE('td','poe-n',String(r.weight)));
    const tdu=_poeE('td','poe-n');
    if(edit){
      const inp=_poeE('input','poe-in poe-use');inp.type='text';inp.inputMode='decimal';inp.value=r.useWeight;inp.setAttribute('aria-label',_poeAttr('poe.th_used'));inp.id='poe-use-'+i;
      inp.oninput=function(){r.useWeight=inp.value;_poeTouched();_poeLive();};
      tdu.appendChild(inp);const er=_poeE('div','poe-use-err');er.id='poe-use-err-'+i;tdu.appendChild(er);
    }else tdu.textContent=String(r.useWeight);
    tr.appendChild(tdu);
    const left=_poeE('td','poe-n');left.id='poe-left-'+i;left.textContent=_poeLeft(r);tr.appendChild(left);
    const stt=_poeRollState(r);const tds=_poeE('td');tds.appendChild(_poeTE('span','poe-pill poe-pill-'+stt.cls,stt.key));
    const odd=poeRollOdd(_poe.po,bk);if(odd)tds.appendChild(_poeTE('span','poe-pill poe-pill-warn','poe.odd_'+odd));
    tr.appendChild(tds);
    const rm=_poeE('td');
    if(edit){const b=_poeE('button','wb-btn poe-x');b.type='button';b.textContent='×';b.setAttribute('aria-label',_poeAttr('poe.remove_roll',{code:r.rollCode}));b.onclick=function(){_poe.w.rolls.splice(i,1);_poeTouched();_poeRender();};rm.appendChild(b);}
    tr.appendChild(rm);
    tb.appendChild(tr);
  });
  t.appendChild(tb);
  const tf=_poeE('tfoot');const fr=_poeE('tr');
  fr.appendChild(_poeTE('td','poe-b','poe.total'));fr.appendChild(_poeE('td',''));fr.appendChild(_poeE('td'));
  const tu=_poeE('td','poe-n poe-b');tu.id='poe-total-used';fr.appendChild(tu);
  const tc=_poeE('td','poe-b');tc.id='poe-total-rolls';tc.colSpan=3;fr.appendChild(tc);
  tf.appendChild(fr);t.appendChild(tf);
  wrap.appendChild(t);
  return wrap;
}
function _poeLeft(r){const w=_poeNum(r.weight),u=_poeNum(r.useWeight);return w!==null&&u!==null?String(Math.round((w-u)*100)/100):'—';}
function _poeRollPicker(){
  const box=_poeE('div','poe-picker');
  const scan=_poeE('div','poe-scan');
  const lab=_poeE('label','poe-k');lab.setAttribute('for','poe-scan');_poeT(lab,'poe.scan_label');scan.appendChild(lab);
  const row=_poeE('div','poe-row');
  const inp=_poeE('input','poe-in poe-scan-in');inp.id='poe-scan';inp.type='text';inp.autocomplete='off';inp.value=_poe.scan;inp.placeholder=_poeAttr('poe.scan_ph');
  inp.oninput=function(){_poeScan.input(inp);};
  inp.onkeydown=function(ev){_poeScan.key(ev,inp);};
  inp.onblur=function(){_poeScan.cancel();};
  row.appendChild(inp);
  row.appendChild(_poeBtn('poe-add','poe.add',function(){_poeAddScanned();}));
  scan.appendChild(row);box.appendChild(scan);
  // pick from stock
  const bk=_poeBuckets();
  const keys=Object.keys(bk).filter(function(k){return _poeAvailable(bk[k]).length>0;}).sort();
  const pk=_poeE('div','poe-pickstock');
  const sl=_poeE('label','poe-k');sl.setAttribute('for','poe-fabsel');_poeT(sl,'poe.pick_fabric');pk.appendChild(sl);
  const sel=_poeE('select','poe-in');sel.id='poe-fabsel';
  const o0=_poeE('option','','');o0.value='';o0.textContent=_poeAttr('poe.pick_none');sel.appendChild(o0);
  keys.forEach(function(k){const o=_poeE('option','',bk[k].fabType+' · '+(bk[k].gsm||0)+'gsm · '+bk[k].color+' ('+_poeAvailable(bk[k]).length+')');o.value=k;if(_poe.pick.key===k)o.selected=true;sel.appendChild(o);});
  sel.onchange=function(){_poe.pick={key:sel.value,sel:{}};_poeRender();};
  pk.appendChild(sel);
  if(_poe.pick.key&&bk[_poe.pick.key]){
    const list=_poeE('div','poe-rolllist');
    _poeAvailable(bk[_poe.pick.key]).forEach(function(r){
      const l=_poeE('label','poe-roll');
      const cb=_poeE('input');cb.type='checkbox';cb.checked=!!_poe.pick.sel[r.rollCode];
      cb.onchange=function(){_poe.pick.sel[r.rollCode]=cb.checked;};
      l.appendChild(cb);l.appendChild(_poeE('span','poe-b',r.rollCode));l.appendChild(_poeE('span','poe-muted',r.weight+' '+(bk[_poe.pick.key].unit||'kg')));
      list.appendChild(l);
    });
    pk.appendChild(list);
    pk.appendChild(_poeBtn('poe-add','poe.add_selected',_poeAddPicked));
  }
  box.appendChild(pk);
  return box;
}
/* The ticked rolls of the fabric picked from stock go on the list. */
function _poeAddPicked(){
  const bk=_poeBuckets(),chosen=Object.keys(_poe.pick.sel).filter(function(c){return _poe.pick.sel[c];});
  if(bk[_poe.pick.key])chosen.forEach(function(c){const r=_poeAvailable(bk[_poe.pick.key]).find(function(x){return x.rollCode===c;});if(r)_poeAddRoll(bk[_poe.pick.key],r);});
  _poe.pick.sel={};_poeTouched();_poeRender();
}
// the rolls of a bucket this PO may take: in stock, or already held for THIS PO; not already on the list
function _poeAvailable(b){
  const on={};_poe.w.rolls.forEach(function(r){on[r.rollCode]=true;});
  return(b&&Array.isArray(b.rolls)?b.rolls:[]).filter(function(r){
    if(on[r.rollCode])return false;
    const s=r.status||'in_stock';
    return s==='in_stock'||(s==='reserved'&&r.reservedPO===_poe.po.id);
  });
}
function _poeAddRoll(bucket,r){
  _poe.w.rolls.push({rollCode:r.rollCode,invKey:bucket._id,weight:r.weight,useWeight:String(r.weight),unit:bucket.unit||'kg'});
}
// ---- the roll scan box (js/scan-box.js) ----
const _poeScan=typeof scbBox==='function'?scbBox({id:'poe-scan',get:function(){return _poe.scan;},set:function(v){_poe.scan=v;},on:function(){return _poeEditable();},go:function(){_poeAddScanned();}}):null;   // null only where node requires this file for its pure half
function _poeFocusScan(){
  if(_pcuKitLater(_poeFocusScan))return;
  try{if(!_poeEditable())return;const n=document.getElementById('poe-scan');if(n&&n.focus)n.focus();}catch(e){}
}
/* The next thing to fill in, after a button did its part, so a scan or a key never lands on that button again. */
function _poeFocusNext(){
  if(_pcuKitLater(_poeFocusNext))return;
  const w=_poe.w,f=_poeWorkingCheck().chk.fields,need=function(id){return POE_SIZES.find(function(s){const n=document.getElementById(id+s);return n&&(Number(_poe.po.sizes&&_poe.po.sizes[s])||0)>0&&!n.value.trim();});};
  const bad=w.rolls.findIndex(_poeRollBad),cut=w.days.length?'':need('poe-cut-'),split=POE_SIZES.find(_poeSplitOpen);
  const id=!w.rolls.length?'poe-scan':bad>=0?'poe-use-'+bad:cut?'poe-cut-'+cut:split?'poe-split-'+split:!f.master.ok?'poe-master':_poe.dirty?'poe-save-btn':'poe-live-btn',n=document.getElementById(id);
  if(n&&n.focus)n.focus();
}
// roll lookup: exact (case-insensitive) first, then the same code ignoring spaces / dashes / underscores, only when that names exactly one roll
function _poeScanFind(code){
  const bk=_poeBuckets(),low=code.toLowerCase(),key=low.replace(/[^0-9a-z]/g,'');
  let hit=null;const loose=[];
  Object.keys(bk).forEach(function(k){(bk[k].rolls||[]).forEach(function(r){
    const rc=String(r.rollCode).toLowerCase();
    if(!hit&&rc===low)hit={b:bk[k],r:r};
    if(key&&rc.replace(/[^0-9a-z]/g,'')===key)loose.push({b:bk[k],r:r});
  });});
  if(hit)return{hit:hit};
  if(loose.length===1)return{hit:loose[0]};
  if(loose.length>1)return{ambiguous:loose.length};
  return{};
}
function _poeAddScanned(){
  _poeScan.reset();
  const code=scbNormalise(_poe.scan);
  _poe.scan='';
  if(!code){_poeRender();_poeFocusScan();return;}
  const f=_poeScanFind(code);
  const done=function(kind,key,params){_poeMsg(kind,null,key,params);_poeRender();_poeFocusScan();};
  if(f.ambiguous)return done('bad','poe.m_scan_ambig',{code:code,n:f.ambiguous});
  if(!f.hit)return/^po/i.test(code)&&phPoKey(code)?done('warn','poe.m_scan_po',{po:phPoKey(code)}):done('bad','poe.m_scan_none',{code:code});
  const hit=f.hit;
  if(_poe.w.rolls.some(function(x){return x.rollCode===hit.r.rollCode;}))return done('warn','poe.m_scan_dup',{code:hit.r.rollCode});
  const s=hit.r.status||'in_stock';
  if(!(s==='in_stock'||(s==='reserved'&&hit.r.reservedPO===_poe.po.id)))return done('bad','poe.m_scan_unavail',{code:hit.r.rollCode});
  _poeAddRoll(hit.b,hit.r);_poeTouched();
  _poeMsg('ok',null,'poe.m_scan_ok',{code:hit.r.rollCode});_poeRender();_poeFocusScan();
}
function _poeMasters(){
  let list=[];
  try{if(typeof _fabCutMasters==='function')list=_fabCutMasters('').slice();}catch(e){}
  try{if(typeof phGet==='function'){const g=phGet('masters');if(g&&g.ok&&Array.isArray(g.rows))g.rows.forEach(function(m){if(m&&m.active!==false&&typeof m.name==='string')list.push(m.name);});}}catch(e){}
  const seen={},out=[];
  list.concat(_poe.w.master?[_poe.w.master]:[]).forEach(function(n){const k=String(n).trim().toLowerCase();if(n&&!seen[k]){seen[k]=true;out.push(String(n).trim());}});
  return out.filter(function(n){return n!=='__new'&&n.indexOf('+ Add')!==0;}).sort(function(a,b){return a.localeCompare(b);});
}
function _poeMasterField(edit){
  const f=_poeE('div','poe-field');
  if(!edit){f.appendChild(_poeE('div','poe-v',_poe.w.master||'—'));return f;}
  const lab=_poeE('label','poe-k');lab.setAttribute('for','poe-master');_poeT(lab,'poe.master_label');f.appendChild(lab);
  const sel=_poeE('select','poe-in');sel.id='poe-master';
  const o0=_poeE('option','','');o0.value='';o0.textContent=_poeAttr('poe.master_pick');sel.appendChild(o0);
  _poeMasters().forEach(function(n){const o=_poeE('option','',n);o.value=n;if(n===_poe.w.master)o.selected=true;sel.appendChild(o);});
  sel.onchange=function(){_poe.w.master=sel.value;_poeTouched();_poeLive();};
  f.appendChild(sel);
  return f;
}
/* ── the cut of each day: rows of w.days, one for each day. Without a row the totals are typed straight into the table. ── */
const _poeDayNo=function(ms){return Math.floor((ms+5*3600000)/86400000);};
/* "Add today's cut". Totals typed without rows become the row of the day they were saved (today when they were not saved, or changed after it). */
function _poeDayAdd(){
  const w=_poe.w,ce=_poe.po.cutEntry||{},now=Date.now(),typed=POE_SIZES.some(function(s){return String(w.sizes[s]||'').trim()!=='';});
  const saved=POE_SIZES.every(function(s){return(_poeNum(w.sizes[s])||0)===(_poeNum(ce.sizes&&ce.sizes[s])||0);});   // changed since the save: it was cut today
  if(!w.days.length&&typed)w.days.push({at:saved&&ce.updatedAt||now,by:saved&&ce.updatedBy||_poeUser(),sizes:Object.assign({},w.sizes)});
  if(!w.days.some(function(d){return _poeDayNo(d.at)===_poeDayNo(now);}))w.days.push({at:now,by:_poeUser(),sizes:{}});
  _poeDaysTyped();_poeRender();
  const n=document.getElementById('poe-day-'+(w.days.length-1)+'-'+(POE_SIZES.find(function(s){return(Number(_poe.po.sizes&&_poe.po.sizes[s])||0)>0;})||'S'));if(n&&n.focus)n.focus();
}
function _poeDaysTyped(){const sum=poeDaySum(_poe.w.days);_poe.w.sizes={};Object.keys(sum).forEach(function(s){_poe.w.sizes[s]=String(sum[s]);});_poeTouched();}
function _poeDaysTable(edit){
  const wrap=_poeE('div','poe-tablewrap poe-days'),t=_poeE('table','poe-table'),hr=_poeE('tr'),tb=_poeE('tbody'),h=_poeE('thead');
  hr.appendChild(_poeTE('th','','poe.day'));POE_SIZES.forEach(function(s){hr.appendChild(_poeE('th','poe-n',s));});hr.appendChild(_poeTE('th','poe-n','poe.total'));hr.appendChild(_poeTE('th','','poe.day_by'));hr.appendChild(_poeE('th'));
  _poe.w.days.forEach(function(d,i){
    const tr=_poeE('tr'),day=_poeFmtDue(d.at).replace(/ \d\d:.*/,'');tr.appendChild(_poeE('td','poe-b',day));
    POE_SIZES.forEach(function(s){
      const td=_poeE('td','poe-n'),v=d.sizes[s]===undefined?'':d.sizes[s];
      if(edit){const n=_poeE('input','poe-in poe-cutq');n.type='text';n.inputMode='numeric';n.id='poe-day-'+i+'-'+s;n.value=v;n.setAttribute('aria-label',day+', '+_poeAttr('poe.cut_aria',{size:s}));n.oninput=function(){d.sizes[s]=n.value;_poeDaysTyped();_poeLive();};n.onkeydown=function(ev){_poeEnter(ev,'poe-day-'+i+'-',s);};td.appendChild(n);}
      else td.textContent=v;
      tr.appendChild(td);
    });
    const sum=_poeE('td','poe-n poe-b');sum.id='poe-day-sum-'+i;tr.appendChild(sum);tr.appendChild(_poeE('td','',_povWho(d.by)));
    const x=_poeE('td');if(edit){const b=_poeE('button','wb-btn poe-x','×');b.type='button';b.setAttribute('aria-label',_poeAttr('poe.day_remove',{day:day}));b.onclick=function(){_poe.w.days.splice(i,1);_poeDaysTyped();_poeRender();};x.appendChild(b);}
    tr.appendChild(x);tb.appendChild(tr);
  });
  h.appendChild(hr);t.appendChild(h);t.appendChild(tb);wrap.appendChild(t);
  return wrap;
}
/* The bundles of a size, as typed: {p: the pieces of each, or {error}, sum, q: the pieces cut (null: not typed)}. How many pieces go in a bundle is decided at the cutting table, never here. */
function _poeSplitNow(s){
  const p=_poeSplit(_poe.w.splitText[s]),q=_poeNum(_poe.w.sizes[s]);
  return{p:p,sum:p.error?0:p.reduce(function(a,b){return a+b;},0),q:q};
}
function _poeSplitOpen(s){const n=_poeSplitNow(s);return n.q>0&&(!!n.p.error||n.sum!==n.q);}
/* The text of a bundle list without its last bundle. */
function _poeSplitCut(text){return String(text==null?'':text).replace(/\d+\D*$/,'');}
/* A column copied from a list: a text box would join its lines into one number. true when it was a column (and is laid in as one list). */
function _poeSplitPaste(ev,i,s){
  const t=ev.clipboardData?ev.clipboardData.getData('text'):'',v=i.value,a=i.selectionStart,b=i.selectionEnd;
  if(!/[\r\n]/.test(t))return false;
  ev.preventDefault();_poeSplitSet(i,s,(v.slice(0,a)+' '+t+' '+v.slice(b)).replace(/\s+/g,' ').trim());
  return true;
}
function _poeSplitSet(i,s,text){i.value=text;_poe.w.splitText[s]=text;_poeTouched();_poeLive();}
/* The box of one size: "20 20 15". Going into it, by Tab or by Enter, puts the caret behind what is there, so the cut of the next day is typed after the bundles of the day before. */
function _poeSplitBox(s){
  const i=_poeE('input','poe-in poe-split');i.type='text';i.inputMode='numeric';i.id='poe-split-'+s;i.value=_poe.w.splitText[s]===undefined?'':_poe.w.splitText[s];i.setAttribute('aria-label',_poeAttr('poe.split_aria',{size:s}));i.setAttribute('autocomplete','off');
  i.oninput=function(){_poeSplitSet(i,s,i.value);};
  i.onkeydown=function(ev){_poeEnter(ev,'poe-split-',s);};
  i.onfocus=function(){
    const n=_poeSplitNow(s);if(n.sum<n.q&&/\d$/.test(i.value))i.value+=' ';
    setTimeout(function(){const e=i.value.length;if(e&&i.selectionStart===0&&i.selectionEnd===e)i.setSelectionRange(e,e);},0);   // Tab marks the whole text: the next key would replace it
  };
  i.onpaste=function(ev){_poeSplitPaste(ev,i,s);};
  return i;
}
/* Enter in a pieces box: the same box of the next size that is ordered or typed, then the bundles. Enter in a bundles box: room for the next bundle while pieces are left; when all are in bundles, or on
   an empty place, the next size. More pieces than were cut: it stays, the words are beside it. The Enter of a scanner never comes here: scbCatch and the roll box take it first. */
function _poeEnter(ev,pre,s){
  if(ev.key!=='Enter'||ev.ctrlKey||ev.metaKey||ev.altKey)return;
  ev.preventDefault();
  const after=POE_SIZES.slice(POE_SIZES.indexOf(s)+1),box=function(z){return document.getElementById(pre+z);};
  let next=null;
  if(pre==='poe-split-'){
    const i=box(s),n=_poeSplitNow(s);
    if(i.value.trim()){
      if(n.p.error||n.q!==null&&n.sum>n.q)return;
      if(n.sum!==n.q&&/\d$/.test(i.value)){_poeSplitSet(i,s,i.value+' ');return;}
    }
    next=box(after.find(_poeSplitOpen));
  }else{
    next=after.map(box).find(function(n,k){return n&&((Number(_poe.po.sizes&&_poe.po.sizes[after[k]])||0)>0||n.value.trim());});
    if(next){next.focus();if(next.select)next.select();return;}
    next=document.getElementById('poe-split-'+POE_SIZES.find(_poeSplitOpen));
  }
  if(next)next.focus();else _poeFocusNext();
}
function _poeSizesTable(po,edit,wc){
  const wrap=_poeE('div','poe-tablewrap'),byDay=_poe.w.days.length>0;
  if(byDay)wrap.appendChild(_poeDaysTable(edit));
  if(edit){
    const bs=_poeE('div','poe-cutbar');
    const add=_poeBtn('poe-day-add','poe.day_add',_poeDayAdd);add.id='poe-day-add';bs.appendChild(add);
    bs.appendChild(_poeTE('span','poe-k','poe.split_hint'));
    wrap.appendChild(bs);
  }
  const t=_poeE('table','poe-table poe-sizes');
  const hr=_poeE('tr');['poe.th_size','poe.th_ordered','poe.th_cut','poe.th_bundles','poe.th_check',''].forEach(function(k){const th=_poeE('th');if(k)_poeT(th,k);hr.appendChild(th);});
  const th=_poeE('thead');th.appendChild(hr);t.appendChild(th);
  const tb=_poeE('tbody');
  POE_SIZES.forEach(function(s){
    const ord=Number(po.sizes&&po.sizes[s])||0;
    const tr=_poeE('tr');
    tr.appendChild(_poeE('td','poe-b',s));tr.appendChild(_poeE('td','poe-n',ord?String(ord):'—'));
    const tc=_poeE('td','poe-n');
    tc.id='poe-cut-cell-'+s;
    if(edit&&!byDay){const i=_poeE('input','poe-in poe-cutq');i.type='text';i.inputMode='numeric';i.id='poe-cut-'+s;i.value=_poe.w.sizes[s]===undefined?'':_poe.w.sizes[s];i.setAttribute('aria-label',_poeAttr('poe.cut_aria',{size:s}));
      i.oninput=function(){_poe.w.sizes[s]=i.value;_poeTouched();_poeLive();};i.onkeydown=function(ev){_poeEnter(ev,'poe-cut-',s);};tc.appendChild(i);}
    else tc.textContent=_poe.w.sizes[s]===undefined?'—':_poe.w.sizes[s];
    tr.appendChild(tc);
    const tbn=_poeE('td');
    if(edit)tbn.appendChild(_poeSplitBox(s));
    else tbn.textContent=_poe.w.splitText[s]===undefined?'—':_poe.w.splitText[s];
    tr.appendChild(tbn);
    const ck=_poeE('td');ck.id='poe-check-'+s;tr.appendChild(ck);
    const ac=_poeE('td');
    if(edit){const b=_poeE('button','wb-btn poe-lastoff');b.type='button';b.id='poe-last-'+s;_poeT(b,'poe.last_off');b.setAttribute('aria-label',_poeAttr('poe.last_off_aria',{size:s}));
      b.onclick=function(){const i=document.getElementById('poe-split-'+s);_poeSplitSet(i,s,_poeSplitCut(i.value));i.focus();};ac.appendChild(b);}
    tr.appendChild(ac);
    tb.appendChild(tr);
  });
  t.appendChild(tb);
  const tf=_poeE('tfoot');const fr=_poeE('tr');
  fr.appendChild(_poeTE('td','poe-b','poe.total'));
  const o=_poeE('td','poe-n poe-b');o.textContent=String(Number(po.qty)||0);fr.appendChild(o);
  const c=_poeE('td','poe-n poe-b');c.id='poe-total-pieces';fr.appendChild(c);
  const p=_poeE('td','poe-b');p.id='poe-total-pct';p.colSpan=3;fr.appendChild(p);
  tf.appendChild(fr);t.appendChild(tf);
  wrap.appendChild(t);
  return wrap;
}
function _poeTouched(){_poe.dirty=true;_poe.typed++;_poe.msg=null;_poe.summary=0;_poeKeepWrite();}
// Recompute everything that depends on typed numbers without rebuilding the inputs (the caret stays where it is).
function _poeLive(){
  if(_pcuKit){_pcuKit.draw();return;}
  const wc=_poeWorkingCheck();
  const set=function(id,txt){const n=document.getElementById(id);if(n)n.textContent=txt;};
  const used=wc.chk.totals;
  set('poe-total-used',used.used?used.used+' '+used.unit:'—');
  const say=function(id,key,params){const n=document.getElementById(id);if(n){if(key)_poeT(n,key,params);else n.textContent='';}};
  say('poe-total-rolls',_poe.w.rolls.length===1?'poe.roll_1':'poe.roll_n',{n:_poe.w.rolls.length});
  _poe.w.rolls.forEach(function(r,i){const bad=_poeRollBad(r);set('poe-left-'+i,bad?'—':_poeLeft(r));say('poe-use-err-'+i,bad&&bad[0],bad&&bad[1]);});
  _poe.w.days.forEach(function(d,i){const o=poeDaySum([d]);set('poe-day-sum-'+i,String(Object.keys(o).reduce(function(a,s){return a+o[s];},0)));});
  if(_poe.w.days.length)POE_SIZES.forEach(function(s){set('poe-cut-cell-'+s,_poe.w.sizes[s]===undefined?'—':_poe.w.sizes[s]);});
  set('poe-total-pieces',String(used.pieces));
  if(used.pct===null)set('poe-total-pct','—');else say('poe-total-pct',used.gate&&!used.gate.open?'poe.pct_range':'poe.pct',{pct:used.pct,min:used.gate&&used.gate.min,max:used.gate&&used.gate.max});
  POE_SIZES.forEach(function(s){
    const n=document.getElementById('poe-check-'+s);if(!n)return;
    while(n.firstChild)n.removeChild(n.firstChild);
    const t=String(_poe.w.splitText[s]||'').trim(),v=_poeSplitNow(s),a=v.sum,b=v.q,pill=function(cls,key,p){n.appendChild(_poeTE('span','poe-pill poe-pill-'+cls,key,p));};
    const off=document.getElementById('poe-last-'+s);if(off)off.disabled=!t;
    if(!t)pill('warn',b>0?'poe.chk_need_split':'poe.chk_none');
    else if(v.p.error)pill('bad','poe.chk_bad');
    else if(b===null)pill('warn','poe.chk_need_pieces');
    else if(a===b)pill('ok','poe.chk_ok',{a:a,b:b,n:v.p.length});
    else pill(a<b?'warn':'bad',a<b?'poe.chk_left':'poe.chk_over',{a:a,b:b,d:Math.abs(b-a)});
  });
  const st=document.getElementById('poe-save-state');
  if(st){_poeT(st,_poe.dirty?'poe.unsaved':'poe.saved');st.className='poe-save'+(_poe.dirty?' poe-save-dirty':'');}
  _poePaintRail();
}
const _POE_GUIDE=[['fabric','poe.g_fabric'],['weight','poe.g_weight'],['pieces','poe.g_pieces'],['sizes','poe.g_sizes'],['bundles','poe.g_bundles'],['master','poe.g_master']];
function _poePaintRail(){
  if(_pcuKit){_pcuKit.draw();return;}
  const rail=document.getElementById('poe-rail');if(!rail||!_poe.po)return;
  while(rail.firstChild)rail.removeChild(rail.firstChild);
  const po=_poe.po,st=poeStageOf(po),edit=_poeEditable(),wc=_poeWorkingCheck(),chk=wc.chk,fs=_poeFlowState();
  const sv=document.getElementById('poe-save-state');if(sv&&!sv.textContent){_poeT(sv,_poe.dirty?'poe.unsaved':'poe.saved');}
  // cutting goes on: fewer pieces than may go live, and no manager let it end there
  const part=poePart(chk.totals);
  // guide
  const g=_poeE('div','card poe-guide');g.appendChild(_poeTE('h3','poe-h','poe.guide'));
  const ul=_poeE('ul','poe-checks');
  _POE_GUIDE.forEach(function(x,i){
    const f=x[0]==='pieces'&&part?{ok:false,togo:part}:chk.fields[x[0]];const li=_poeE('li','poe-check '+(f.ok?'poe-done':'poe-todo'));
    li.appendChild(_poeE('span','poe-glyph',f.ok?'✓':'○'));
    li.appendChild(_poeE('span','poe-ck-n',String(i+1)));
    li.appendChild(_poeTE('span','poe-ck-l',x[1]));
    li.appendChild(_poeTE('span','poe-ck-s',f.ok?'poe.done':f.togo?'poe.togo':'poe.missing',{n:f.togo}));
    if(x[0]==='sizes'&&!f.ok&&f.missing&&f.missing.length)li.appendChild(_poeE('span','poe-muted',' ('+f.missing.join(', ')+')'));
    ul.appendChild(li);
  });
  g.appendChild(ul);
  // totals
  const t=_poeE('div','card poe-totals');
  const T=chk.totals;
  const tile=function(lk,v){const d=_poeE('div','poe-tile');d.appendChild(_poeTE('small','poe-k',lk));d.appendChild(_poeE('b','poe-v',v));t.appendChild(d);};
  tile('poe.t_ordered',String(T.ordered));tile('poe.t_cut',String(T.pieces));tile('poe.t_used',T.used?T.used+' '+T.unit:'—');tile('poe.t_avg',T.avgG!==null?T.avgG+' g':T.avgM!==null?T.avgM+' m':'—');
  if(T.gate&&T.pieces>0){
    const gl=T.gate.open?_poeTE('div','poe-gate poe-gate-ok','poe.gate_open'):(T.gate.inside?_poeTE('div','poe-gate poe-gate-ok','poe.gate_in',{min:T.gate.min,max:T.gate.max,pct:T.pct}):part?_poeTE('div','poe-gate poe-gate-part','poe.part',{a:T.pieces,b:T.ordered,n:part}):_poeTE('div','poe-gate poe-gate-bad','poe.gate_out',{min:T.gate.min,max:T.gate.max,pct:T.pct}));
    t.appendChild(gl);
  }
  // messages, then what can be pressed, so Save is always in sight; the guide and the totals below (the summary replaces both)
  if(_poe.msg){const m=_poe.msg;const n=_poeE('div','card poe-msg poe-msg-'+m.kind);if(m.key)_poeT(n,m.key,m.params);else n.textContent=m.text;n.setAttribute('role',m.kind==='bad'?'alert':'status');rail.appendChild(n);}
  if(wc.dropped.length)rail.appendChild(_poeTE('div','card poe-msg poe-msg-warn','poe.m_dropped',{sizes:wc.dropped.join(', ')}));
  if(wc.cl.problems.length)rail.appendChild(_poeE('div','card poe-msg poe-msg-bad',wc.cl.problems[0]));
  const held=fs&&fs.onHold,marks=_poe.summary===0&&_poeMarks(po.id);if(marks)rail.appendChild(marks);
  // actions
  const a=_poeE('div','card poe-actions');
  if(edit){
    if(_poe.summary===0)vgpJobs(po).forEach(function(j,i){a.appendChild(_poeTE('div','poe-note poe-job',j.at==='qc'?'poe.job_dye_after':j.at==='dye'?'poe.job_after_dye':i?'poe.job_next':'poe.job_will',{vendor:j.vendor,job:_poeD('poe.job_'+j.kind)}));});   // what going live will make
    const busy=_poe.busy;
    const sb=_poeBtn('key poe-primary poe-save-btn','poe.save',function(){_poeDoSave();},{disabled:busy||!_poe.dirty});sb.id='poe-save-btn';if(_poe.summary===0)a.appendChild(sb);
    const ready=chk.complete&&!_poe.dirty&&!held&&!busy&&!(T.gate&&!T.gate.inside&&!T.gate.open);
    if(_poe.summary===0){
      const lb=_poeBtn('key poe-primary poe-live-btn','poe.make_live',function(){_poe.summary=1;_poePaintRail();_poeFocusSummary();},{disabled:!ready});lb.id='poe-live-btn';a.appendChild(lb);
      a.appendChild(_poeTE('p','poe-muted poe-help',held?'poe.why_hold':(_poe.dirty?'poe.why_unsaved':(!chk.complete?'poe.why_incomplete':(part?'poe.part':T.gate&&!T.gate.inside&&!T.gate.open?'poe.why_gate':'poe.live_help'))),{a:T.pieces,b:T.ordered,n:part}));
      if(T.gate&&!T.gate.inside&&!T.gate.open&&chk.complete)a.appendChild(_poeBtn('poe-req',part?'poe.ask_short':'poe.ask_variance',function(){_poeDoVariance();},{disabled:_poe.variance}));
    }else{
      a.appendChild(_poeSummaryNode(chk,wc));
      if(_poe.summary===1){
        const odd=poeOddWeight(po,T,typeof allPOs!=='undefined'?allPOs:[]);
        if(odd){const q=_poeE('div','poe-odd');q.setAttribute('role','alert');q.appendChild(_poeTE('b','','poe.odd_weight',{g:odd.g}));q.appendChild(_poeTE('span','',odd.avg?'poe.odd_avg':'poe.odd_first',{g:odd.avg,kg:T.used,n:T.pieces}));a.appendChild(q);}
        a.appendChild(_poeBtn('key poe-primary poe-confirm1',odd?'poe.odd_yes':'poe.confirm_make',function(){_poe.summary=2;_poePaintRail();_poeFocusSummary();},{disabled:busy}));
        a.appendChild(_poeBtn('poe-back2','poe.back_edit',function(){_poe.summary=0;_poePaintRail();}));
      }else{
        const c=_poeTE('div','poe-confirm','poe.confirm_text',{po:po.id});c.setAttribute('role','group');a.appendChild(c);
        a.appendChild(_poeBtn('key poe-primary poe-confirm2','poe.yes_live',function(){_poeDoLive();},{disabled:busy}));
        a.appendChild(_poeBtn('poe-back2','poe.back_edit',function(){_poe.summary=0;_poePaintRail();},{disabled:busy}));
      }
    }
  }else{
    if(poeIsManager(_poeUser())&&(st==='in_progress'||st==='draft')){
      a.appendChild(_poeTE('div','poe-note','poe.mgr_note'));
      if(typeof window.poCutOverride==='function'&&st==='in_progress'&&typeof _poCutCanOverride==='function'&&_poCutCanOverride()&&!(po.cutOverride&&po.cutOverride.by)){
        a.appendChild(_poeTE('div','poe-note poe-b','poe.var_n',{a:T.pieces,b:T.ordered,pct:T.pct||0}));
        const r=_poeE('div','poe-row');const inp=_poeE('input','poe-in');inp.id='poe-var-reason';inp.type='text';inp.placeholder=_poeAttr('poe.var_reason_ph');r.appendChild(inp);
        r.appendChild(_poeBtn('poe-req','poe.approve_variance',function(){
          const v=document.getElementById('poe-var-reason');
          Promise.resolve(window.poCutOverride(po.fbKey||po.id,v?v.value:'')).then(function(){_poeFresh();});
        }));
        a.appendChild(r);
      }
    }
  }
  if(a.firstChild)rail.appendChild(a);
  if(_poe.summary===0){rail.appendChild(g);rail.appendChild(t);}
}
/* The question before going live is in sight and has the focus. The box, not its button: a key that is still held down must not answer it. */
function _poeFocusSummary(){const n=document.getElementById('poe-summary');if(!n)return;n.focus({preventScroll:true});const a=n.closest('.poe-actions');if(a&&a.scrollIntoView)a.scrollIntoView({block:'nearest'});}
function _poeSummaryNode(chk,wc){
  const T=chk.totals;
  const d=_poeE('div','poe-summary');d.id='poe-summary';d.tabIndex=-1;
  d.appendChild(_poeTE('h3','poe-h','poe.sum_title'));
  const grid=_poeE('div','poe-sumgrid');
  const tile=function(lk,v){const x=_poeE('div','poe-tile');x.appendChild(_poeTE('small','poe-k',lk));x.appendChild(_poeE('b','poe-v',v));grid.appendChild(x);};
  tile('poe.sum_rolls',_poe.w.rolls.length+' · '+(T.used?T.used+' '+T.unit:'—'));
  tile('poe.sum_master',_poe.w.master||'—');
  tile('poe.sum_pieces',T.pieces+(T.pct!==null?' ('+T.pct+'%)':''));
  tile('poe.sum_bundles',String(T.bundles));
  d.appendChild(grid);
  const tb=_poeE('table','poe-table poe-sumtable');
  POE_SIZES.forEach(function(s){const q=wc.cl.entry.sizes[s];if(!(q>0))return;const tr=_poeE('tr');tr.appendChild(_poeE('td','poe-b',s));tr.appendChild(_poeE('td','poe-n',String(q)));tr.appendChild(_poeE('td','',(wc.cl.entry.split[s]||[]).join('-')+' ('+(wc.cl.entry.split[s]||[]).length+')'));tb.appendChild(tr);});
  d.appendChild(tb);
  return d;
}
async function _poeDoSave(){
  if(_poe.busy||!_poeEditable())return;
  const r=_poeInputFromWorking(),key=_poe.active,typed=_poe.typed;if(_poeTakenOut(_poe.w))_poe.w.splitText={};
  _poe.busy=true;_poeMsg('info',null,'poe.m_saving');_poePaintRail();
  const res=await poeSaveEntry(key,{input:r.input,expectedRev:_poeRev(),sheetVersion:_poe.po.sheetVersion||0});
  _poe.busy=false;
  if(_poe.active!==key)return;   // another PO is on the screen now
  if(res.ok){
    const fresh=typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs.find(function(p){return p&&(p.id===_poe.po.id);}):null;
    if(fresh)_poe.po=fresh;else _poe.po=Object.assign({},_poe.po,{cutEntry:res.entry});
    _poe.newer=false;
    if(_poe.typed!==typed){_poeKeepWrite();_poeMsg('warn',null,'poe.m_saved_more');}   // typed while it was saving: that part is not saved
    else if(r.dropped.length){_poeKeepWrite();_poeMsg('warn',null,'poe.m_saved_dropped',{sizes:r.dropped.join(', ')});}   // the bundles that do not add up stay typed, not saved
    else{_poe.dirty=false;_poeKeepSettle();_poeMsg('ok',null,_poe.w.rolls.length?'poe.m_saved':'poe.m_saved_norolls');}
    _poeRender();_poeFocusNext();
  }else if(res.code==='changed'){   // the new version on the screen; what was typed (_poe.w) stays
    const p=Object.assign({},res.po,{fbKey:key});_ponHold(p);
    _poe.po=p;
    _poeMsg('bad',null,'poe.m_changed',{po:p.id,by:p.editedBy||'—',v:p.sheetVersion||1,n:p.qty});
    _poeRender();
  }else{
    _poeMsg('bad',res.error);
    if(res.code==='stale'||res.code==='live'){_poe.newer=true;_poe.msg=null;_poeRender();}else _poePaintRail();
  }
}
async function _poeDoLive(){
  if(_poe.busy||!_poeEditable())return;
  const key=_poe.active,id=_poe.po.id;
  _poe.busy=true;_poeMsg('info',null,'poe.m_going_live');_poePaintRail();
  const res=await poeMakeLive(key,{expectedRev:_poeRev()});
  _poe.busy=false;
  if(!res.ok){if(_poe.active===key){_poe.summary=0;_poeMsg('bad',res.error);if(res.code==='stale'||res.code==='live'){_poe.newer=true;_poe.msg=null;_poeRender();}else _poePaintRail();}return;}
  try{if(typeof showToast==='function')showToast(id+' is live · '+res.gpId+(res.vendorPass?' · '+res.vendorPass.id:''));}catch(e){}
  if(_poe.active!==key)return;
  _poeKeepDrop();
  // one read of this PO; its passes and the rolls are in memory already
  const r=await _poeReadPo(key);if(r.po)_ponHold(Object.assign({},r.po,{fbKey:key}));
  if(_poe.active!==key)return;
  Object.assign(_poe,{dirty:false,summary:0,late:res.followUps,passes:res.followUps.includes('passes')?'error':'ok'});_poeTakeMem();
  _poeMsg('ok',null,'poe.m_live',{gp:res.gpId});_poeGo('done');
  const all=document.getElementById('poe-print-all');if(all&&all.focus)all.focus();
}
async function _poeDoVariance(){
  if(_poe.variance)return;
  const wc=_poeWorkingCheck();
  _poe.variance=true;
  const res=await poeRequestVariance(_poe.po.id,{pieces:wc.chk.totals.pieces,ordered:wc.chk.totals.ordered});
  _poeMsg(res.ok?'ok':'bad',res.ok?null:res.error,res.ok?'poe.m_variance_sent':null);
  _poePaintRail();
}

/* ═══ The new look (ui-kit, screens 'CuttingSheet' and 'CuttingEntry') ═══════════════════════════════════
   Off for everyone: kitEnabled('CuttingEntry'), js/kit-mount.js (and never with the Urdu-first view on). The PO page with its printed sheet ('sheet') and the entry ('entry') are then kit screens; the
   list is the other one (js/ph-mod-cutting.js, 'CuttingList'). Nothing above changes: what is typed goes through the same _poe.w and _poeTouched, every press through the same functions
   (_poeDoSave, _poeDoLive, _poeDoVariance, poeSaveEntry, poeMakeLive, poeRequestVariance, poCutOverride), and the model below (_pcuKitVm) only reads what the old screen reads. The rules (poeCheck, poePart,
   poeEntryClean, the 70-130 % gate) stay in this file; ui-kit/src/logic/cutting.js decides what the screen shows of them. The finished PO ('done') is still drawn by today's povDone.
   When the kit is off, slow or fails, today's drawing below _poeRender comes back with everything that was typed. Names: _pcuKit*. */
let _pcuKit=null,_pcuKitFell=false,_pcuKitBusy=false;
const _pcuKitD=function(key,params){return _poeD(key,params).toString();};   // the words, in the language of the screen, as plain text
const _pcuKitWant=()=>!_pcuKitFell&&typeof kitEnabled==='function'&&typeof kitMount==='function'&&kitEnabled('CuttingEntry')===true&&!(typeof phI18nUrduOn==='function'&&phI18nUrduOn());
function _pcuKitDrop(){if(_pcuKit){clearTimeout(_pcuKit.t);if(typeof kitUnmount==='function')kitUnmount(_pcuKit.host);}_pcuKit=null;}
/* The kit draws a moment after the store changes, so a focus by id waits for it. true = it was put off (it runs again in a moment). */
function _pcuKitLater(f){if(!_pcuKit||_pcuKitBusy)return false;setTimeout(function(){_pcuKitBusy=true;try{f();}finally{_pcuKitBusy=false;}},0);return true;}
function _pcuKitDrawn(){if(_pcuKit)_pcuKit.draw();}   // the sheet's drawing arrived (js/po-sheet.js)
function _pcuKitFailed(po){if(!_pcuKit||_pcuKit.name!=='CuttingSheet')return false;_pcuKit.failed=_povKey(po);_pcuKit.draw();return true;}   // the sheet could not be drawn: its facts are shown in words (js/po-sheet.js)
function _pcuKitTry(host){
  const view=_poe.view,name=view==='sheet'?'CuttingSheet':view==='entry'?'CuttingEntry':'';
  if(!name||!_pcuKitWant()){_pcuKitDrop();return false;}
  if(_pcuKit&&_pcuKit.name!==name)_pcuKitDrop();
  let K=_pcuKit;
  if(!K){
    K=_pcuKit=_pcuKitMake(name);while(host.firstChild)host.removeChild(host.firstChild);host.appendChild(K.host);
    kitMount(K.host,name,{store:{get:function(){return K.snap;},subscribe:function(f){K.subs.add(f);return function(){K.subs.delete(f);};}},actions:_pcuKitActs},function(){_pcuKitDrop();_pcuKitFell=true;if(_poe.active)_poeRender();},'CuttingEntry');
  }else if(K.host.parentNode!==host){while(host.firstChild)host.removeChild(host.firstChild);host.appendChild(K.host);}
  K.draw();return true;
}
function _pcuKitMake(name){
  const K={name:name,host:document.createElement('div'),subs:new Set(),snap:null,t:0};
  K.host.textContent='Opening the PO.';
  K.draw=function(){
    if(!_poe.active||!_poe.po)return;
    K.snap=_pcuKitVm(name);K.subs.forEach(function(f){f();});
    setTimeout(function(){const m=document.getElementById('pcu-marks');if(m&&_pcuKit===K){while(m.firstChild)m.removeChild(m.firstChild);const n=_poeMarks(_poe.po.id);if(n)m.appendChild(n);}},0);   // the managers' marks and comments: today's own parts, put into the screen
  };
  return K;
}
function _pcuKitBar(po,st,fs){
  const on=st==='draft'||st==='in_progress',view=_poe.view;
  const bar={back:_pcuKitD(_poe.back?'poe.back_list':'poe.back').replace(/^←\s*/,''),id:po.id,name:po.name||'',st:st,
    stText:_pcuKitD(st==='live'?'poe.s_live':(st==='in_progress'?'poe.s_progress':(st==='cancelled'?'poe.s_cancelled':'poe.s_draft'))),
    overdue:fs&&fs.overdue?_pcuKitD('poe.c_overdue'):'',hold:fs&&fs.onHold?_pcuKitD('poe.c_hold'):'',due:fs&&fs.due&&st==='in_progress'?_pcuKitD('poe.due',{when:_poeFmtDue(fs.due)}):'',
    save:view==='entry'?_pcuKitD(_poe.dirty?'poe.unsaved':'poe.saved'):'',dirty:!!_poe.dirty,seeSheet:view==='entry'?_pcuKitD('poe.see_sheet'):'',
    print:on&&(ponOwns(po)||ponOldToCut(po))?_pcuKitD('poe.print_sheet'):'',start:null};
  if(view==='sheet'&&on){
    if(_poeEditable())bar.start={label:_pcuKitD(st==='draft'?'poe.start':'poe.continue'),key:true};
    else if(st==='in_progress')bar.start={label:_pcuKitD('poe.see_entry'),key:false};
  }
  return bar;
}
/* What is wrong or new above the view, as _poeNotices has it: {id, tone, text, extra, btns:[{act, label, key}]}. */
function _pcuKitNotices(){
  const out=[],add=function(id,tone,key,params,btns,extra){out.push({id:id,tone:tone,text:_pcuKitD(key,params),extra:extra||'',btns:btns||[]});};
  if(_poe.newer)add('newer','bad','poe.m_newer',null,[{act:'showNewest',label:_pcuKitD('poe.show_newest')}]);
  if(_poe.keep)add('keep','warn','poe.m_keep_old',{when:_poeFmtDue(_poe.keep.at)},[{act:'keepUse',label:_pcuKitD('poe.keep_use')},{act:'keepDrop',label:_pcuKitD('poe.keep_drop')}]);
  const st=poeStageOf(_poe.po),old=_poe.view!=='done'&&(st==='draft'||st==='in_progress')&&ponOwns(_poe.po)?povOld(_poe.po):null;
  if(old)add('old','bad',old.key,old.params,[{act:'print',label:_pcuKitD('poe.print_sheet'),key:true}],old.change||'');
  _poe.late.forEach(function(k){add('late','warn','poe.late_'+(k.k||k),k);});
  if(_poe.view!=='entry'&&_poe.msg){const m=_poe.msg;out.push({id:'msg',tone:m.kind==='bad'?'bad':m.kind==='warn'?'warn':'plain',text:m.key?_pcuKitD(m.key,m.params).toString():m.text,extra:'',btns:[]});}
  return out;
}
/* The facts of the PO, the same cells and the same order as _poeInfoGrid: [label, value]. */
function _pcuKitInfo(po,wc){
  const rows=[],cell=function(lk,v){rows.push([_pcuKitD(lk).toString(),v===undefined||v===null||v===''?'—':String(v)]);};
  cell('poe.k_po',po.id);cell('poe.k_issuedby',po.createdBy||'—');
  cell('poe.k_pattern',_poPattern(po));cell('poe.k_article',po.name||'');cell('poe.k_code',po.code||'');cell('poe.k_fabric',po.fabric||'');
  cell('poe.k_sizes',POE_SIZES.filter(function(s){return(Number(po.sizes&&po.sizes[s])||0)>0;}).map(function(s){return s+' '+po.sizes[s];}).join('   '));
  cell('poe.k_qty',po.qty);
  cell('poe.k_ratio',po.layers>0?_ponRatioOf(po):po.ratio||'');
  if(typeof ponOwns==='function'&&ponOwns(po)){
    if(po.layers>0)cell('poe.k_layers',po.layers);
    cell('poe.k_colour',po.colour||'');
    if(po.finishedColour)cell('poe.k_finished',po.finishedColour);
    if(_ponTwo(po))cell('poe.k_fabric2',_ponTwo(po));
    const w=vgpJobs(po).map(function(j){return _pcuKitD('poe.job_at',{job:_pcuKitD('poe.job_'+j.kind),vendor:j.vendor}).toString();});
    cell('poe.k_work',w.length?w.join(', '):_pcuKitD('poe.w_none').toString());
    cell('poe.k_prio',_pcuKitD('poe.p_'+(PON_PRIO[po.priority]?po.priority:'normal')).toString());
  }
  const t=wc.chk.totals;
  cell('poe.k_weight',t.used>0?t.used+' '+t.unit:'');
  cell('poe.k_avg',t.avgG!==null?t.avgG+' g':t.avgM!==null?t.avgM+' m':'');
  return rows;
}
function _pcuKitNotes(po){
  const added=Array.isArray(po.addNotes)?po.addNotes:[];
  if(!po.notes&&!added.length)return null;
  return{title:_pcuKitD('poe.k_notes').toString(),text:po.notes||'',added:added.map(function(n){return{by:n.byName+', '+_poeFmtDue(n.at)+': ',text:n.text};})};
}
function _pcuKitVm(name){
  const po=_poe.po,st=poeStageOf(po),fs=_poeFlowState(),edit=_poeEditable(),on=st==='draft'||st==='in_progress';
  const base={key:po.id,name:name,edit:edit,bar:_pcuKitBar(po,st,fs),notices:_pcuKitNotices(),ro:'',notes:_pcuKitNotes(po),busy:!!_poe.busy};
  if(!edit&&on)base.ro={canEnter:poeCanEnter(_poeUser()),manager:poeIsManager(_poeUser())};
  if(name==='CuttingSheet')return Object.assign(base,_pcuKitSheet(po,st,on));
  const wc=_poeWorkingCheck(),chk=wc.chk,T=chk.totals,w=_poe.w,bk=_poeBuckets(),A=function(key,params){return _pcuKitD(key,params).toString();};
  const ordered=function(s){return Number(po.sizes&&po.sizes[s])||0;};
  const by=_poeStartedBy(po);
  const byDay=w.days.length>0;
  const keys=Object.keys(bk).filter(function(k){return _poeAvailable(bk[k]).length>0;}).sort();
  const fs2=fs||{};
  return Object.assign(base,{
    cutHead:A('poe.cut_head',{by:by}),info:_pcuKitInfo(po,wc),
    rolls:w.rolls.map(function(r,i){
      const b=bk[r.invKey],stt=_poeRollState(r),bad=_poeRollBad(r),odd=poeRollOdd(po,b);
      return{i:i,code:r.rollCode,fabric:b?b.fabType+' '+(b.gsm||0)+'gsm '+b.color:r.invKey,full:r.weight+' '+(r.unit||'kg'),used:String(r.useWeight),err:bad?A(bad[0],bad[1]):'',left:bad?'—':_poeLeft(r),
        state:{text:A(stt.key),cls:stt.cls},odd:odd?A('poe.odd_'+odd):''};
    }),
    usedText:T.used?T.used+' '+T.unit:'—',rollsText:A(w.rolls.length===1?'poe.roll_1':'poe.roll_n',{n:w.rolls.length}),
    scan:_poe.scan,fabs:keys.map(function(k){return{k:k,t:bk[k].fabType+' · '+(bk[k].gsm||0)+'gsm · '+bk[k].color+' ('+_poeAvailable(bk[k]).length+')'};}),pickKey:bk[_poe.pick.key]?_poe.pick.key:'',
    avail:bk[_poe.pick.key]?_poeAvailable(bk[_poe.pick.key]).map(function(r){return{code:r.rollCode,w:r.weight+' '+(bk[_poe.pick.key].unit||'kg'),on:!!_poe.pick.sel[r.rollCode]};}):[],
    master:w.master,masters:edit?_poeMasters():[],
    days:w.days.map(function(d,i){const o=poeDaySum([d]),day=_poeFmtDue(d.at).replace(/ \d\d:.*/,'');return{i:i,day:day,vals:POE_SIZES.map(function(s){return d.sizes[s]===undefined?'':d.sizes[s];}),sum:Object.keys(o).reduce(function(a,s){return a+o[s];},0),by:_povWho(d.by)};}),
    sizes:POE_SIZES.map(function(s){
      const v=_poeSplitNow(s);
      return{z:s,ord:ordered(s),orderedText:ordered(s)?String(ordered(s)):'—',cut:w.sizes[s]===undefined?'':String(w.sizes[s]),split:w.splitText[s]===undefined?'':String(w.splitText[s]),
        n:{text:w.splitText[s]===undefined?'':String(w.splitText[s]),bad:!!(v.p&&v.p.error),sum:v.sum,count:v.p&&!v.p.error?v.p.length:0,q:v.q}};
    }),
    byDay:byDay,ordTotal:Number(po.qty)||0,pieces:T.pieces,
    T:{pieces:T.pieces,used:T.used,unit:T.unit,ordered:T.ordered,avgG:T.avgG,avgM:T.avgM,pct:T.pct,bundles:T.bundles,gate:T.gate?{open:!!T.gate.open,inside:!!T.gate.inside,min:T.gate.min,max:T.gate.open?null:T.gate.max}:null},
    fields:chk.fields,complete:chk.complete,part:poePart(T),held:!!fs2.onHold,dirty:!!_poe.dirty,
    msg:_poe.msg?{kind:_poe.msg.kind,text:_poe.msg.key?A(_poe.msg.key,_poe.msg.params):_poe.msg.text}:null,
    dropped:wc.dropped.length?A('poe.m_dropped',{sizes:wc.dropped.join(', ')}):'',problem:wc.cl.problems.length?wc.cl.problems[0]:'',
    jobs:edit&&_poe.summary===0?vgpJobs(po).map(function(j,i){return A(j.at==='qc'?'poe.job_dye_after':j.at==='dye'?'poe.job_after_dye':i?'poe.job_next':'poe.job_will',{vendor:j.vendor,job:_pcuKitD('poe.job_'+j.kind).toString()});}):[],
    variance:!!_poe.variance,summary:_poe.summary,sum:edit&&_poe.summary>0?_pcuKitSummary(po,chk,wc):null,
    mgr:_pcuKitMgr(po,st,T)
  });
}
/* The question before going live: the facts of _poeSummaryNode, and the odd-weight question of the first step. */
function _pcuKitSummary(po,chk,wc){
  const T=chk.totals,A=function(key,params){return _pcuKitD(key,params).toString();},odd=poeOddWeight(po,T,typeof allPOs!=='undefined'?allPOs:[]);
  return{title:A('poe.sum_title'),
    tiles:[[A('poe.sum_rolls'),_poe.w.rolls.length+' · '+(T.used?T.used+' '+T.unit:'—')],[A('poe.sum_master'),_poe.w.master||'—'],[A('poe.sum_pieces'),T.pieces+(T.pct!==null?' ('+T.pct+'%)':'')],[A('poe.sum_bundles'),String(T.bundles)]],
    rows:POE_SIZES.filter(function(s){return wc.cl.entry.sizes[s]>0;}).map(function(s){const sp=wc.cl.entry.split[s]||[];return[s,String(wc.cl.entry.sizes[s]),sp.join('-')+' ('+sp.length+')'];}),
    odd:odd?{head:A('poe.odd_weight',{g:odd.g}),text:A(odd.avg?'poe.odd_avg':'poe.odd_first',{g:odd.avg,kg:T.used,n:T.pieces})}:null,
    yes:A(odd?'poe.odd_yes':'poe.yes_live'),confirm:A('poe.confirm_text',{po:po.id})};
}
/* A manager looking at a PO that is not live: today's note, and the approval of a cut variance (poCutOverride) where it is allowed. */
function _pcuKitMgr(po,st,T){
  if(_poeEditable()||!poeIsManager(_poeUser())||!(st==='in_progress'||st==='draft'))return null;
  const A=function(key,params){return _pcuKitD(key,params).toString();};
  const can=typeof window!=='undefined'&&typeof window.poCutOverride==='function'&&st==='in_progress'&&typeof _poCutCanOverride==='function'&&_poCutCanOverride()&&!(po.cutOverride&&po.cutOverride.by);
  return{note:A('poe.mgr_note'),var:can?A('poe.var_n',{a:T.pieces,b:T.ordered,pct:T.pct||0}):'',ph:A('poe.var_reason_ph'),btn:A('poe.approve_variance')};
}
/* The PO page: the sheet as it prints (the engine's drawing goes into #pov-paper), the notes beside it. */
function _pcuKitSheet(po,st,on){
  const own=ponOwns(po),sheet=own||ponOldToCut(po),A=function(key,params){return _pcuKitD(key,params).toString();};
  const failed=!!_pcuKit&&_pcuKit.failed===_povKey(po),out={sheet:!!sheet&&!failed,paperKey:_povKey(po),drawn:!!_pov.svg&&_pov.key===_povKey(po),printed:'',phone:'',work:null,plain:null};
  if(sheet&&!failed)setTimeout(function(){_povDraw(po);},0);
  else out.plain={text:A(sheet?'pov.no_draw':'pov.no_sheet'),info:_pcuKitInfo(po,_poeWorkingCheck())};
  if(own){const p=povPrinted(po);if(p.state!=='old')out.printed=A('pov.print_'+p.state,{when:_poeFmtDue(p.at),by:p.by});}
  if(poeCanEnter(_poeUser())&&!_poeIsPc())out.phone=A('poe.ro_phone');
  if(sheet&&!own&&typeof pwoMay==='function'&&pwoMay())out.work={text:'Outside work: '+(pwoKnown(po)?pwoText(pwoOf(po)):'not written on this PO'),known:!!pwoKnown(po),btn:pwoKnown(po)?'Change':'Write it'};
  return out;
}
/* ── what the screen says and does: every one is today's own function ── */
const _pcuKitActs={
  say:function(key,params){return _pcuKitD(key,params).toString();},
  back:function(){_poeBack();},
  go:function(view){_poeGo(view);},
  print:function(){return _poePrintSheet({});},
  showNewest:function(){_poeTakeNewest();},
  keepUse:function(){_poe.w=_poe.keep.w;_poe.keep=_poe.keep.old||null;_poeTouched();_poeRender();},
  keepDrop:function(){_poe.keep=_poe.keep.old||null;_poeKeepSettle();_poeRender();},
  work:function(){window.pwoOpen(_poe.po.id,{onDone:function(){if(_poe.active)_poeRender();}});},
  /* typing: d = {k:'use',i} | {k:'cut',z} | {k:'day',i,z} | {k:'split',z} | {k:'master'} | {k:'scan'} */
  type:function(d,v){
    const w=_poe.w;
    if(d.k==='use'){w.rolls[d.i].useWeight=v;}
    else if(d.k==='cut'){w.sizes[d.z]=v;}
    else if(d.k==='day'){w.days[d.i].sizes[d.z]=v;_poeDaysTyped();_poeLive();return;}
    else if(d.k==='split'){w.splitText[d.z]=v;}
    else if(d.k==='master'){w.master=v;}
    else return;
    _poeTouched();_poeLive();
  },
  scanInput:function(el){_poeScan.input(el);_pcuKitDrawn();},
  scanKey:function(ev,el){_poeScan.key(ev,el);},
  scanBlur:function(){_poeScan.cancel();},
  add:function(){_poeAddScanned();},
  pickFabric:function(k){_poe.pick={key:k,sel:{}};_poeRender();},
  pickRoll:function(code,on){_poe.pick.sel[code]=on;_pcuKitDrawn();},
  addPicked:function(){_poeAddPicked();},
  removeRoll:function(i){_poe.w.rolls.splice(i,1);_poeTouched();_poeRender();},
  dayAdd:function(){
    _poeDayAdd();
    const f=POE_SIZES.find(function(s){return(Number(_poe.po.sizes&&_poe.po.sizes[s])||0)>0;})||'S',n=_poe.w.days.length-1;
    setTimeout(function(){const e=document.getElementById('poe-day-'+n+'-'+f);if(e&&e.focus)e.focus();},0);
  },
  dayRemove:function(i){_poe.w.days.splice(i,1);_poeDaysTyped();_poeRender();},
  enter:function(ev,pre,z){_poeEnter(ev,pre,z);},
  splitFocus:function(z,el){   // going into the box puts the caret behind what is there, so the next bundle is typed after the last
    const n=_poeSplitNow(z);let v=el.value;
    if(n.sum<n.q&&/\d$/.test(v)){v+=' ';_poe.w.splitText[z]=v;_pcuKitDrawn();}
    setTimeout(function(){const e=el.value.length;try{if(e&&el.selectionStart===0&&el.selectionEnd===e)el.setSelectionRange(e,e);}catch(x){}},0);
  },
  splitPaste:function(ev,z,el){_poeSplitPaste(ev,el,z);},
  lastOff:function(z){_poe.w.splitText[z]=_poeSplitCut(_poe.w.splitText[z]);_poeTouched();_poeLive();setTimeout(function(){const e=document.getElementById('poe-split-'+z);if(e&&e.focus)e.focus();},0);},
  save:function(){_poeDoSave();},
  openSummary:function(){_poe.summary=1;_poePaintRail();},
  closeSummary:function(){if(_poe.busy)return;_poe.summary=0;_poePaintRail();},
  live:function(){_poe.summary=2;_poePaintRail();_poeDoLive();},
  ask:function(){_poeDoVariance();},
  approve:function(reason){Promise.resolve(window.poCutOverride(_poe.po.fbKey||_poe.po.id,reason||'')).then(function(){_poeFresh();});}
};

if(typeof window!=='undefined'){
  window.addEventListener('beforeunload',function(e){if(poeTyping()&&_poeMem[_poeKeepKey()]){e.preventDefault();e.returnValue='';}});   // only when this browser could not keep the typing
  window.poeOpen=poeOpen;window.poeHost=poeHost;window.poeClose=poeClose;window.poeSaveEntry=poeSaveEntry;window.poeMakeLive=poeMakeLive;window.poeRequestVariance=poeRequestVariance;window.poeDetailOverride=poeDetailOverride;
}
if(typeof module!=='undefined'&&module.exports){
  module.exports={POE_SIZES,POE_ENTRY_USERS,POE_MANAGERS,poeCanEnter,poeIsManager,poeEntryClean,poeEntryEmpty,poeCheck,poeBuildCommitPlan,poeStageOf,poeWritable,poeRollOdd,poeDaySum,poeOddWeight,poePart};
}
