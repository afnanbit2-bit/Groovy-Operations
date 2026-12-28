// PO data entry and make-live of the new kit: the plain logic. No React, no DOM, no Firebase
// (tests/kit-po-entry.test.js imports this under node and compares it with today's js/po-entry.js pure half on the same input).
// A mechanical port of poeEntryClean / poeEntryEmpty / poeCheck / poeBuildCommitPlan / poeStageOf / poeWritable: what is typed is cleaned, what is
// missing is said, and the make-live plan is built. The make-live TRANSACTION (gate pass, stock takes, the cut, QC move) is poeMakeLive in js/po-entry.js and
// stays the only writer; the stock-save thread owns how the rolls are taken. poeBuildCommitPlan takes the fabric roll rules as `hooks`
// ({issuedWeight, remnant, use}: today's _fabRollIssuedWeight / _fabRollRemnant / _fabRollUse); without hooks it uses the entered weights, as today's node fallback does.

export const POE_SIZES=['XS','S','M','L','XL','2XL'];
export const POE_ENTRY_USERS=['uzaib'];
export const POE_MANAGERS=['afnan','ammar','mustafa'];
const POE_MAX_ROLLS=120;
const POE_WEIGHT_EPS=0.005;

/** Bundles typed as "9-8-6" (today's poEntrySplitParse in js/po-flow.js): [] for empty, a list of whole numbers above 0, or {error}. */
export function poeSplitText(text){
  if(text===null||text===undefined)return[];
  const t=String(text).trim();
  if(t==='')return[];
  const parts=t.split(/[^0-9]+/).filter(function(x){return x!=='';});
  if(!parts.length)return{error:'No numbers found. Type the bundle sizes like 9-8-6.'};
  const out=[];
  for(let i=0;i<parts.length;i++){
    const n=Number(parts[i]);
    if(!isFinite(n)||n>9007199254740991)return{error:'A bundle is too large.'};
    if(n<1)return{error:'A bundle cannot be 0.'};
    out.push(n);
  }
  return out;
}
function _poeObj(x){return x!==null&&typeof x==='object'&&!Array.isArray(x);}
function _poeWhole(v){return typeof v==='number'&&isFinite(v)&&Math.floor(v)===v;}
function _poeNum(v){
  if(typeof v==='number')return isFinite(v)?v:null;
  if(typeof v==='string'){const t=v.trim().replace(/,/g,'');if(t===''||!/^-?[0-9]*\.?[0-9]+$/.test(t))return null;const n=Number(t);return isFinite(n)?n:null;}
  return null;
}
function _poeUnit(u){   // today's _fabUnitNorm, which js/po-entry.js uses in the browser
  const v=String(u==null?'':u).trim().toLowerCase();
  if(!v||v==='kg'||v==='kgs')return'kg';
  if(v==='m'||v==='meter'||v==='meters'||v==='metre'||v==='metres')return'm';
  return v;
}
/** May this username type the data? */
export function poeCanEnter(u){return typeof u==='string'&&POE_ENTRY_USERS.indexOf(u)>=0;}
export function poeIsManager(u){return typeof u==='string'&&POE_MANAGERS.indexOf(u)>=0;}

/**
 * Clean what was typed into the shape that is stored. Never throws. Returns {entry, problems[]}: a value that is not valid is a problem
 * (and is left out of `entry`), never stored.
 * input: {sizes:{XS:'20'}, split:{XS:[12,6]}, master:'Alam', rolls:[{rollCode,invKey,weight,useWeight,unit}]}
 */
export function poeEntryClean(input){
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
/** True when a cleaned entry holds nothing at all (nothing to save yet). */
export function poeEntryEmpty(e){
  return!e||(!Object.keys(e.sizes||{}).length&&!Object.keys(e.split||{}).length&&!(e.master||'')&&!(e.rolls||[]).length);
}
/**
 * What is missing, in words, and the totals. po = the PO document (ordered sizes, qty), entry = a CLEANED entry.
 * opts: {gate:{min,max}|{open:true}|null, rangeFn}  (the PO page's own gate, so the screen and the transaction agree)
 * @returns {{fields:object, complete:boolean, missing:string[], totals:object}}
 */
export function poeCheck(po,entry,opts){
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
export function poeBuildCommitPlan(po,entry,buckets,hooks){
  const H=hooks||{};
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
  const issuedW=function(r){return H.issuedWeight?H.issuedWeight(r):r.useWeight;};
  const partialUse={},partialRolls=[];
  groups.forEach(function(g){
    g.rolls.forEach(function(r){
      const rem=H.remnant?H.remnant(r):0;
      if(rem>0){const use=H.use?H.use(r):r.useWeight;partialUse[r.rollCode]=use;partialRolls.push({rollCode:r.rollCode,weightBefore:r.weight,usedWeight:use,weightAfter:Math.round((r.weight-use)*100)/100,unit:g.stock.unit||'kg'});}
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
export function poeStageOf(po){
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
export function poeWritable(po,expectedRev){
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

