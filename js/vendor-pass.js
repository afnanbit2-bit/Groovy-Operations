/* vendor-pass.js: the gate pass of a PO's pieces at an outside vendor (printing, embroidery, sublimation, garment dye). Prefix vgp.
   The pass of a job that starts from the cut is made by poeMakeLive (js/po-entry.js) in the same transaction as the PO going live. Each next one is made here, on the pass that came back or
   from any page (window.vgpOpenMake), with the count that returned. A pass belongs to a PO by its poId only, and its job is its purpose.
   Garment dye (work.dye): stitching, QC counts, QC makes ONE pass for the whole PO, it comes back, then the jobs that wait for it. vgpJobs says where each job starts (`at`).
   No cost anywhere. The rules (above the page part) are pure and run in node. docs/claude/gate-pass.md, "Gate pass for an outside vendor". */
// kind, label, usual vendor (the first two as in _PLIB_WORK, js/product-library.js), how the job reads in a purpose. Sublimation first when reading: "Sublimation print" is one.
const VGP_JOBS=[['printing','Printing','Asghar Printing',/print/i],['embroidery','Embroidery','Nisa Embroidery',/emb/i],['sublimation','Sublimation','Aqib Sublimation',/subl/i],['dye','Garment dye','Febknit',/\bdy(e|ing)/i]];
const VGP_MAKERS=['afnan','ammar','mustafa'];   // and the QC logins (phCanQc, js/ph-data.js)

/* The outside jobs of a PO in the order the pieces travel: [{kind,label,vendor,at}]. at: 'cut' = it takes the cut pieces, before stitching; 'qc' = the garment dye, it takes what QC received;
   'dye' = it waits until the garment dye is back. On a garment dye PO a job is 'dye' unless New PO marked it after:'cut'. plain: the vendors by the PO alone, whatever the Product Library holds in memory (the vendor accounts). */
function vgpJobs(po,plain){
  if(!po||po.flow!==2)return[];
  const lib=kind=>plain?'':_vgpLibVendor(po.code,kind),dye=po.work&&po.work.dye,own=Array.isArray(po.jobs)&&po.jobs.length?po.jobs:VGP_JOBS.filter(j=>j[0]!=='dye'&&po.work&&po.work[j[0]]).map(j=>({kind:j[0],vendor:lib(j[0])})),seen={dye:true};
  const one=(j,at)=>{
    const d=VGP_JOBS.find(x=>x[0]===j.kind),v=typeof j.vendor==='string'?j.vendor.trim().slice(0,120):'';
    return{kind:j.kind,label:d[1],vendor:v&&!/^(unknown|not known|none|-+)$/i.test(v)?v:d[2],at};
  };
  const l=own.filter(j=>j&&VGP_JOBS.some(d=>d[0]===j.kind)&&!seen[j.kind]&&(seen[j.kind]=true)).map(j=>one(j,dye&&j.after!=='cut'?'dye':'cut'));
  return dye?[...l.filter(j=>j.at==='cut'),one({kind:'dye',vendor:po.dyeVendor||dye.vendor||lib('dye')},'qc'),...l.filter(j=>j.at==='dye')]:l;
}
/* The job whose pass is made when the PO goes live, or null: only one that starts from the cut. */
function vgpFirst(po){const j=vgpJobs(po)[0];return j&&j.at==='cut'?j:null;}
/* Does this pass carry pieces that QC had counted already (garment dye and every job after it)? */
function _vgpLate(po){const k=vgpJobs(po).filter(j=>j.at!=='cut').map(j=>j.kind);return p=>k.includes(vgpKindOf(p));}
// The vendor saved on the product, when the Product Library is in memory already (never a read of its own).
function _vgpLibVendor(code,kind){
  const a=typeof _plibD!=='undefined'&&_plibD&&_plibD.art&&_plibD.art[String(code||'').toUpperCase()],w=a&&a.work&&a.work[kind];
  return w&&w.vendor||'';
}
function vgpKindOf(p){
  if(!p||!p.poId||p.gpType!=='garments'||p.gpReason!=='process')return'';
  const j=[VGP_JOBS[2],VGP_JOBS[0],VGP_JOBS[1],VGP_JOBS[3]].find(d=>d[3].test(String(p.purpose||'')));return j?j[0]:'';
}
/* The passes of one job of a PO that count (not removed, not cancelled), the first one made first. More than one when pieces came late. */
function vgpPassesOf(po,kind,passes){return(passes||[]).filter(p=>p&&p.poId===po.id&&!p.voided&&!p.cancelled&&vgpKindOf(p)===kind).sort((a,b)=>(a.ts||0)-(b.ts||0)||String(a.id).localeCompare(String(b.id),'en',{numeric:true}));}
function vgpPassOf(po,kind,passes){return vgpPassesOf(po,kind,passes)[0]||null;}
/* A job of an older PO that went to its vendor before this app made the pass (po.jobsBefore, written by js/po-outside.js): {was:'out'|'back', pass, p}, or null. pass: the number of a gate pass typed by hand,
   or ''; p: that pass, when it is in passes. Nobody has to say "back" a second time when that pass itself came back. No other pass is ever made for such a job. */
function vgpBefore(po,kind,passes){
  const b=po&&po.jobsBefore&&po.jobsBefore[kind];if(!b||b.was!=='out'&&b.was!=='back')return null;
  const p=b.pass&&(passes||[]).find(x=>x&&x.id===b.pass&&!x.voided&&!x.cancelled)||null;
  return{was:p&&vgpCameBack(p)?'back':b.was,pass:b.pass||'',p,at:b.at};
}
const vgpCameBack=p=>p.expectReturn!==true&&!!(p.closedAt||p.closedShort||p.returnStatus==='Complete');
const vgpBeforeText=b=>(b.was==='back'?'Sent before, back':'Sent before, not back yet')+(b.pass?', '+b.pass:'');
/* The next job without a pass, or null. */
function vgpNext(po,passes){return vgpUndone(po,passes)[0]||null;}

/* One garments pass, without its number. rows: [{size,bundles:[..],units}] of pieces that really leave; no units: the bundles say it. Bundles that are not known stay empty, only the count is
   written. o: {now,name,partyId,days,note} */
function vgpPassFields(po,job,rows,o){
  const items=rows.map(r=>({size:r.size,bundles:r.bundles.slice(),bundleCount:r.bundles.length,units:r.units===undefined?r.bundles.reduce((a,b)=>a+b,0):r.units})).filter(i=>i.units>0);
  const pkt=ms=>new Date(ms+5*3600000).toISOString(),sum=k=>items.reduce((a,i)=>a+i[k],0);
  return Object.assign({ts:o.now,name:o.name,issuer:o.name,article:po.name||po.code||po.id,articleName:po.name||'',articleCode:po.code||'',spec:[po.id,po.code,job.label].filter(Boolean).join(' · '),
    dest:job.vendor,date:pkt(o.now).slice(0,10),time:pkt(o.now).slice(11,16),purpose:job.label,gpReason:'process',willComeBack:true,expectedBack:pkt(o.now+o.days*864e5).slice(0,10),expectReturn:true,
    gpType:'garments',boras:'0',items,totalUnits:sum('units'),totalBundles:items.every(i=>i.bundleCount)?sum('bundleCount'):0,totalWeight:0,qtyUnit:'pcs',poId:po.id},o.partyId?{partyId:o.partyId}:{},o.note?{notes:o.note}:{});
}
/* Pieces that did not come back, when a pass is closed short: {damaged,missing} (typed) must add up to left. {damaged,missing} or {error}. */
function vgpSplit(left,x){
  const n=v=>{const t=String(v==null?'':v).trim();return t===''?null:/^\d+$/.test(t)?Number(t):NaN;},d=n(x&&x.damaged),m=n(x&&x.missing);
  if(d===null&&m===null)return{error:`Write how many of the ${left} pieces are damaged and how many are missing.`};
  if(Number.isNaN(d)||Number.isNaN(m))return{error:'Damaged and missing: use whole numbers only.'};
  return(d||0)+(m||0)===left?{damaged:d||0,missing:m||0}:{error:`Damaged and missing must add up to ${left}. Now they add up to ${(d||0)+(m||0)}.`};
}
/* What was said when pass p was closed short: {damaged,missing} from its log, or null (not closed short, an older record, or pieces came back after it). */
function vgpShort(p){
  const e=p&&p.closedShort&&Array.isArray(p.log)?p.log.filter(l=>l&&l.action==='close-short').pop():null;
  return e&&Number.isInteger(e.damaged)&&Number.isInteger(e.missing)&&e.damaged+e.missing===_vgpLeft(p)?{damaged:e.damaged,missing:e.missing}:null;
}
/* "1 damaged, 2 missing" between two texts, or ''. */
function vgpShortText(p,before,after){const s=vgpShort(p);return s?(before||'')+[s.damaged?s.damaged+' damaged':'',s.missing?s.missing+' missing':''].filter(Boolean).join(', ')+(after||''):'';}
const _vgpLeft=p=>Math.max(0,(Number(p.totalUnits)||0)-(Number(p.returnedQty)||0));
/* Pieces of a PO outside the factory: {open:[{id,dest,left,late}], out, lost, lostLate}. open: still waited for. lost: never came back from a pass that was closed short, before QC counted;
   late / lostLate: the same of the garment dye and the jobs after it, whose pieces QC had received already. */
function vgpOutside(po,passes){
  const l=(passes||[]).filter(p=>p&&p.poId===po.id&&!p.voided&&!p.cancelled&&p.gpType==='garments'&&p.gpReason==='process'),sum=(a,f)=>a.reduce((n,x)=>n+f(x),0),late=_vgpLate(po);
  const open=l.filter(p=>p.expectReturn&&_vgpLeft(p)>0).map(p=>({id:p.id,dest:p.dest||'the vendor',left:_vgpLeft(p),late:late(p)})),gone=l.filter(p=>p.closedShort&&!p.expectReturn);
  return{open,out:sum(open,x=>x.left),lost:sum(gone.filter(p=>!late(p)),_vgpLeft),lostLate:sum(gone.filter(late),_vgpLeft)};
}
/* "3 lost at Asghar Printing, GP-1274" for every pass closed short before QC counted: the reason of a close that is short only because of them. */
function vgpLostText(po,passes){
  const late=_vgpLate(po);
  return(passes||[]).filter(p=>p&&p.poId===po.id&&!p.voided&&!p.cancelled&&p.gpType==='garments'&&p.gpReason==='process'&&p.closedShort&&!p.expectReturn&&_vgpLeft(p)>0&&!late(p))
    .map(p=>`${_vgpLeft(p)} lost at ${p.dest||'the vendor'}, ${p.id}`).join('; ').slice(0,400);
}
/* "GP-1286: 120 pieces are still at Aqib Sublimation." for every open pass. */
const vgpOutText=o=>o.open.map(x=>`${x.id}: ${x.left} ${x.left===1?'piece is':'pieces are'} still at ${x.dest}.`).join(' ');
/* Why QC cannot close a new-style PO (add null), or cannot receive add more pieces on top of recv: '' = it can. Pieces at the garment dye were received before, so they never stop a receipt. */
function vgpQcWhy(po,passes,add,recv){
  const o=vgpOutside(po,passes);if(add!=null)o.open=o.open.filter(x=>!x.late);
  const gone=add==null?vgpJobs(po).filter(j=>(vgpBefore(po,j.kind,passes)||{}).was==='out'):[];   // how many pieces is not known, so only the close waits for them
  if(gone.length)return gone.map(j=>`${j.label} at ${j.vendor}: sent before, not back yet${vgpBefore(po,j.kind,passes).pass?', '+vgpBefore(po,j.kind,passes).pass:''}.`).join(' ')+' Afnan, Ammar or Mustafa says that it is back first: PO Registry, More, Outside work.';
  if(po.flow!==2||!o.open.length)return'';
  if(add==null)return vgpOutText(o)+' Record their return, or close the gate pass short, first.';
  const cut=_vgpCutSum(po),free=Math.max(0,cut-o.open.reduce((n,x)=>n+x.left,0)-o.lost-recv);
  return add<=free?'':`${vgpOutText(o)} ${free?'Only '+free+(free===1?' more piece':' more pieces')+' can be received now.':'No more pieces can be received now.'}`;
}
/* The outside jobs of a PO that have no gate pass (never made, removed or cancelled), in order. While there is one, only a manager closes the PO, with a reason. */
const vgpUndone=(po,passes)=>vgpJobs(po).filter(j=>!vgpPassOf(po,j.kind,passes)&&!vgpBefore(po,j.kind,passes));
// What a close would leave undone: outside jobs without a pass, and the count after the garment dye (js/qc-steps.js). Asked by the close button and inside its save.
const vgpNotDone=(po,passes)=>vgpUndone(po,passes).concat(typeof qcsUndone==='function'?qcsUndone(po,passes):[]);
const vgpNames=l=>l.map(j=>j.label).join(' and ');
/* Which job is not done and what to do next, or ''. */
function vgpUndoneWhy(po,passes){
  const l=vgpUndone(po,passes),j=l[0],jobs=vgpJobs(po);if(!j)return typeof qcsUndoneWhy==='function'?qcsUndoneWhy(po,passes):'';
  const prev=jobs[jobs.findIndex(x=>x.kind===j.kind)-1],can=vgpDue(po,j.kind,passes),lot=can&&j.kind==='dye'?_vgpLotStop(po,passes):'',wait=can?'':j.kind==='dye'?'QC receives the pieces first. Then ':prev?`${prev.label} has to come back first. Then `:'';
  return`${l.length>1?vgpNames(l)+' are':(j.kind==='dye'?'The garment dye':j.label)+' is'} not done. ${lot||`${wait?wait+'make':'Make'} the gate pass for ${j.vendor}${wait?', and record its return.':' and record the return first.'}`}`;
}
const _vgpCutSum=po=>Object.values(po.cutQty||{}).reduce((a,v)=>a+(Number(v)||0),0);
// Pieces of a new-style PO confirmed lost at its vendors before QC counted, by the passes in memory: QC does not expect them any more.
const vgpLost=po=>po&&po.flow===2?vgpOutside(po,typeof allPasses==='undefined'?[]:allPasses).lost:0;
/* Every gate pass of a PO as the server has it, with those typed by hand that it names (po.jobsBefore), read inside a transaction. The number counter is read first: every new pass moves it, so a pass made meanwhile runs the transaction again and is seen. */
async function vgpTxPasses(tx,poId,po){
  await tx.get(doc(db,'counters','main'));
  const s=await getDocs(query(collection(db,'gatepasses'),where('poId','==',poId))),all=[];
  if(s.metadata&&s.metadata.fromCache)throw Object.assign(new Error(`No connection, so the gate passes of ${poId} could not be checked. Nothing was saved.`),{vgp:true});
  const old=Object.values(po&&po.jobsBefore||{}).map(b=>b&&b.pass).filter(id=>id&&!s.docs.some(d=>d.id===id));   // the passes typed by hand that this PO names
  for(const id of s.docs.map(d=>d.id).concat(old)){const x=(await tx.get(doc(db,'gatepasses',id))).data();if(x)all.push(x);}
  return all;
}
const _vgpSent=l=>l.reduce((a,p)=>a+(Number(p.totalUnits)||0),0),_vgpBack=l=>l.reduce((a,p)=>a+Math.min(Number(p.returnedQty)||0,Number(p.totalUnits)||0),0);
// {size:{units,bundles}} added up over the sizes of some passes. Bundles that do not add up to the pieces are not known: [].
function _vgpSizes(l){
  const o={};l.forEach(p=>(p.items||[]).forEach(i=>{const x=o[i.size]=o[i.size]||{units:0,bundles:[]};x.units+=Number(i.units)||0;x.bundles.push(...(Array.isArray(i.bundles)?i.bundles:[]));}));
  Object.values(o).forEach(x=>{if(x.bundles.reduce((a,b)=>a+(Number(b)||0),0)!==x.units)x.bundles=[];});return o;
}
// What was really cut, with the bundles of the data entry when they add up to it.
function _vgpCut(po){
  const split=po.cutEntry&&po.cutEntry.split||{},o={};
  Object.entries(po.cutQty||{}).forEach(([z,v])=>{const n=Number(v)||0,b=Array.isArray(split[z])?split[z].map(Number):[];if(n>0)o[z]={units:n,bundles:b.reduce((x,y)=>x+y,0)===n?b:[]};});
  return o;
}
// What QC received from stitching, by size (po.packingReceipts: every receipt, and a minus line for one that was cancelled). A whole size keeps the bundles of the cut.
function _vgpQcGot(po){
  const o={},cut=_vgpCut(po);(Array.isArray(po.packingReceipts)?po.packingReceipts:[]).forEach(e=>{if(e&&e.size)o[e.size]=(o[e.size]||0)+(Number(e.qty)||0);});
  return Object.fromEntries(Object.keys(o).filter(z=>o[z]>0).map(z=>[z,{units:o[z],bundles:cut[z]&&cut[z].units===o[z]?cut[z].bundles:[]}]));
}
/* What can go to one job of a PO now: {job,max,more,first,short,rows:[{size,units,bundles}]}, or null. A job before stitching takes what was cut, the garment dye what QC received (never more than
   the cut less the losses), every other one what came back from the job before it; all less what its own passes already carry. A return has no sizes, so max can be below the sum of the rows:
   the person writes the sizes. The first pass of a later job waits until the passes before it are finished (all back, or closed short); pieces that come after that can follow at once.
   The garment dye has one pass for the whole PO, never a second lot; short: pieces QC still expects and that would not be on it. all: count every returned piece, finished or not. */
function vgpDue(po,kind,passes,all){
  const jobs=vgpJobs(po),i=jobs.findIndex(j=>j.kind===kind),dye=kind==='dye';
  if(i<0||po.poStatus==='cancelled'||po.currentStage==='completed'||vgpBefore(po,kind,passes))return null;
  let k=i-1,b=null;while(!dye&&k>=0&&(b=vgpBefore(po,jobs[k].kind,passes))&&b.was==='back'&&jobs[k].kind!=='dye')k--;   // a job done before the app made passes left no count: the pieces are those of the step before it
  if(b&&b.was==='out')return null;
  const qc=dye||!!b&&k>=0,first=!qc&&k<0;                                      // qc: the pieces QC received (for the garment dye, or after one that came back before)
  const own=vgpPassesOf(po,kind,passes);if(dye&&own.length)return null;
  const before=first||qc?[]:vgpPassesOf(po,jobs[k].kind,passes),from=qc?_vgpQcGot(po):first?_vgpCut(po):_vgpSizes(before),gone=_vgpSizes(own);
  const rows=Object.keys(from).map(z=>({size:z,units:from[z].units-(gone[z]?gone[z].units:0),bundles:gone[z]?[]:from[z].bundles})).filter(r=>r.units>0);
  let max=rows.reduce((a,r)=>a+r.units,0),short=0;
  if(dye){const want=_vgpCutSum(po)-vgpOutside(po,passes).lost;max=Math.min(max,want);short=want-max;}
  else if(!first&&!qc)max=Math.min(max,_vgpBack(before.filter(p=>all||own.length||!p.expectReturn))-_vgpSent(own));
  return max>0?{job:jobs[i],max,more:own.length>0,first:first||qc&&!dye,short,rows}:null;
}
/* What to make now for a PO: the first job without a pass, else pieces that came late. */
function vgpDueNow(po,passes,kinds){
  const n=vgpNext(po,passes),order=kinds||[n&&n.kind].concat(vgpJobs(po).map(j=>j.kind));
  for(const k of order){const d=k&&vgpDue(po,k,passes);if(d)return d;}
  return null;
}
/* What can be made from the page of pass p: the job after it, or its own job again when it was removed. */
function vgpAfter(p,po,passes){
  const kind=vgpKindOf(p);if(!kind||p.cancelled||!po||p.poId!==po.id)return null;
  const jobs=vgpJobs(po),next=jobs[jobs.findIndex(j=>j.kind===kind)+1];
  return p.voided?vgpDue(po,kind,passes):next&&jobs.some(j=>j.kind===kind)?vgpDue(po,next.kind,passes):null;
}
/* The typed pieces: {rows,sum} or {error}. due: vgpDue. q: {size: text}. A size left as it was keeps its bundles; of a changed one only the count is known. */
function vgpRows(due,q){
  let error='';const rows=due.rows.map(i=>{
    const t=String(q[i.size]===undefined?i.units:q[i.size]).trim()||'0',n=/^\d+$/.test(t)?Number(t):-1;
    if(n<0)error=error||`Size ${i.size}: use whole numbers only.`;
    else if(n>i.units)error=error||`Size ${i.size}: only ${i.units} can go.`;
    return{size:i.size,units:n,bundles:n===i.units?i.bundles:[]};
  }).filter(r=>r.units>0),sum=rows.reduce((a,r)=>a+r.units,0);
  if(!error&&sum>due.max)error=`The sizes add up to ${sum}, but only ${due.max} ${due.job&&due.job.kind==='dye'?'can go':due.more?'more came back':'came back'}. Take off ${sum-due.max}.`;
  if(!error&&!sum)error='Write the pieces for at least one size.';
  return error?{error}:{rows,sum};
}
/* Why the returned total of pass p cannot go down to newBack ('' = it can): the next vendor already has those pieces. */
function vgpReturnBlock(p,newBack,po,passes){
  const kind=vgpKindOf(p),jobs=vgpJobs(po),i=jobs.findIndex(j=>j.kind===kind),next=i>=0&&jobs[i+1];
  if(!next||newBack>=(Number(p.returnedQty)||0))return'';
  const later=vgpPassesOf(po,next.kind,passes),sent=_vgpSent(later),back=_vgpBack(vgpPassesOf(po,kind,passes).map(x=>x.id===p.id?Object.assign({},x,{returnedQty:newBack}):x)),l=later[later.length-1];
  return !l||back>=sent?'':`${sent} of these pieces already went on to ${l.dest} (${later.map(x=>x.id).join(', ')}), but only ${back} would be back. Remove ${l.id} first, then change this return.`;
}
/* Why the sizes of pass p cannot become rows [{size,units}] ('' = they can): more than was cut, or than came back for a later job. Making a pass smaller is always allowed. */
function vgpEditBlock(p,rows,po,passes){
  const kind=vgpKindOf(p),i=vgpJobs(po).findIndex(j=>j.kind===kind);if(i<0||!i&&!Object.keys(_vgpCut(po)).length)return'';
  const due=vgpDue(po,kind,(passes||[]).filter(x=>x.id!==p.id),true)||{max:0,rows:[]},was=_vgpSizes([p]);
  for(const r of rows){const cap=(due.rows.find(x=>x.size===r.size)||{units:0}).units;if(r.units>cap&&r.units>(was[r.size]?was[r.size].units:0))return`Size ${r.size}: ${r.units} is too many. This pass can carry at most ${cap}.`;}
  const sum=rows.reduce((a,r)=>a+r.units,0);
  return sum>due.max&&sum>(Number(p.totalUnits)||0)?`${sum} pieces is too many. This pass can carry at most ${due.max}, because ${kind==='dye'?'QC received only that many':i?'only that many came back':'that is what was cut'}.`:'';
}

/* ── on the server: the PO, its passes and the pass number counter, for a change that must not break the chain ── */
const _vgpStamp=p=>p?JSON.stringify([p.totalUnits,p.returnedQty||0,!!p.expectReturn,!!p.voided,!!p.cancelled]):'';
async function vgpChain(poId){
  const c=await getDoc(doc(db,'counters','main')),s=await getDoc(doc(db,'pos',poId)),q=await getDocs(query(collection(db,'gatepasses'),where('poId','==',poId)));   // the counter first: a pass made after it moves it
  if([c,s,q].some(x=>x.metadata&&x.metadata.fromCache))throw new Error('No connection.');
  return{n:c.exists()?c.data().gatepasses:0,po:s.exists()?s.data():null,passes:q.docs.map(d=>d.data())};
}
/* Inside a transaction, before its first write: nothing in the chain moved since vgpChain read it (a new pass moves the counter). */
async function vgpChainSame(tx,chain){
  const c=await tx.get(doc(db,'counters','main'));let same=(c.exists()?c.data().gatepasses:0)===chain.n;
  for(const p of chain.passes){const s=await tx.get(doc(db,'gatepasses',p.id));if(_vgpStamp(s.exists()?s.data():null)!==_vgpStamp(p))same=false;}
  return same;
}

/* ── on the page ── */
/* Reads the vendors (their own days for "expected back") when they are not in memory yet. Await it before making a pass. Never rejects, at most 12 s: {ok,error}. */
async function vgpReady(){
  if(typeof gppLoad!=='function')return{ok:false,error:'The vendor list is not loaded.'};
  try{await gppLoad(false);}catch(e){}
  return _gpp.parties?{ok:true,error:''}:{ok:false,error:_gpp.partiesErr||'The vendor list did not load.'};
}
const VGP_DAYS=7,VGP_DYE_DAYS=10;   // "expected back" when the vendor has no days of its own
// The pass document for a job, with the vendor's own days when the parties are in memory (vgpReady).
function vgpBuild(po,job,rows,now,note){
  const partyId=typeof gpnPartyIdFor==='function'?gpnPartyIdFor(job.vendor):'',rec=typeof _gpnPartySaved==='function'?_gpnPartySaved(partyId):null;
  return vgpPassFields(po,job,rows,{now:now||Date.now(),name:session.name,partyId,days:rec&&rec.expectedBackDays||(job.kind==='dye'?VGP_DYE_DAYS:VGP_DAYS),note});
}
/* Who may make the pass of this job: the three managers and QC; Kashif (uzaib) only the one that is made at the cut. */
function vgpCanMake(po,kind){
  const u=typeof session!=='undefined'&&session?session.u:'';
  return VGP_MAKERS.includes(u)||typeof phCanQc==='function'&&phCanQc(u)||u==='uzaib'&&!!po&&(vgpFirst(po)||{}).kind===kind;
}
// The button and the form also open for the test login (qaCanLook, js/shared.js): it looks, vgpMake refuses it.
function vgpSeesMake(po,kind){return(vgpCanMake(po,kind)||typeof qaCanLook==='function'&&qaCanLook())&&!(kind==='dye'&&_vgpLotStop(po,typeof allPasses==='undefined'?[]:allPasses));}
// The garment dye pass waits until the lot is full or marked complete (js/qc-steps.js qcsLotStop): '' = it can be made. One rule for every button and for the save.
const _vgpLotStop=(po,passes,rows)=>typeof qcsLotStop==='function'&&po?qcsLotStop(po,passes,rows&&Object.fromEntries(rows.map(r=>[r.size,r.units]))):'';
/* The open form. On the page of a pass: {passId}. In its own window (vgpOpenMake): {po,passes,onDone}. Both: {poId,job,q:{size:text},err,busy,tries:[ms]} */
let _vgpF=null;
function _vgpNow(p){const po=allPOs.find(x=>x&&x.id===p.poId),a=vgpAfter(p,po,allPasses);return a&&vgpSeesMake(po,a.job.kind)?a:null;}
function _vgpDueF(){const f=_vgpF,p=f&&f.passId&&allPasses.find(x=>x&&x.id===f.passId);return!f?null:f.passId?p&&_vgpNow(p):vgpDue(f.po,f.job.kind,f.passes);}
// What the boxes of the garment dye hold at first: the pieces that can go, without those in repair and B-stock.
const _vgpLotFill=(po,passes,a)=>{const h=qcsDye(po,passes,Date.now()).have;return Object.fromEntries(a.rows.map(r=>[r.size,String(h[r.size]||0)]));};
const _vgpShortNote=n=>`${n} ${n===1?'piece':'pieces'} of the cut ${n===1?'is':'are'} not on this pass.`;
/* The line under the sizes; on the garment dye also what this one pass would leave out. */
const _vgpSumText=(a,r)=>{const n=a.short+a.max-(r.sum||0);return r.error||r.sum+' pieces'+(a.job.kind==='dye'&&n>0?'. '+_vgpShortNote(n):'');};
const _vgpName=j=>`${_gpEsc(j.vendor)} (${_gpEsc(j.label)})`;
function _vgpFormHtml(a,f){
  const E=_gpEsc,r=vgpRows(a,f.q);
  return`<p>Write the pieces that leave now. ${a.first?'Not sent yet:':a.job.kind==='dye'?'QC received:':a.more?'Came back later:':'Came back:'} ${a.max}.</p>${a.short?`<div class="gpn-alert" role="note">${E(_vgpShortNote(a.short))} The garment dye has one gate pass for the whole PO. Make it now only if the rest never comes.</div>`:''}<div class="vgp-sizes">`
    +a.rows.map((i,n)=>`<label>${E(i.size)}<input id="vgp-q${n}" type="text" inputmode="numeric" value="${E(f.q[i.size]===undefined?i.units:f.q[i.size])}" oninput="window.vgpType(${n},this.value)"></label>`).join('')
    +`</div><p id="vgp-sum" role="status">${E(_vgpSumText(a,r))}</p>${f.err?`<div class="gpn-alert" role="alert">${E(f.err)}</div>`:''}
    <div class="gpn-d-btns"><button type="button" class="gpn-btn gpn-primary" onclick="window.vgpNextGo()"${f.busy?' disabled':''}><span>${f.busy?'Saving…':a.short?`Make gate pass, ${a.short} short`:'Make gate pass'}</span></button><button type="button" class="gpn-btn" onclick="window.vgpOpen('')"><span>Cancel</span></button></div>`;
}
function vgpNextHtml(p){
  const a=_vgpNow(p),f=_vgpF&&_vgpF.passId===p.id?_vgpF:null;if(!a)return'';
  if(!f)return`<section class="gpn-sec vgp-next"><h3 class="gpn-h3">${p.voided?'This pass was removed':a.job.kind==='dye'?'QC received '+a.max+' pieces':a.max+(a.more?' more':'')+' pieces came back'}</h3><button type="button" class="gpn-btn gpn-primary" onclick="window.vgpOpen('${_gpEsc(p.id)}')"><span>Make gate pass for ${_vgpName(a.job)}</span></button></section>`;
  return`<section class="gpn-sec vgp-next"><h3 class="gpn-h3">Gate pass for ${_vgpName(a.job)}</h3>${_vgpFormHtml(a,f)}</section>`;
}
function _vgpPaint(){
  if(_vgpF&&!_vgpF.passId){
    const a=_vgpDueF();
    _gpRetModalShell('Gate pass for '+_vgpName(_vgpF.job),_gpEsc(_vgpF.poId+' · '+(_vgpF.po.name||'')),`<div class="vgp-next">${a?_vgpFormHtml(a,_vgpF):''}</div>`);
  }else gpnPaintDetail();
}
let _vgpLast=0;   // every try has its own time, also two in one millisecond
/* Make the pass of one job of a PO. Everything is judged on the server's copies INSIDE the transaction, after it read the number counter: every new pass moves that counter, so a pass somebody
   else makes meanwhile runs this again and is seen; every pass of the chain is read in it too, so a return changed meanwhile is seen as well. tries: the times of the earlier presses of the same
   form, so a pass that was saved while its answer got lost is found and is not made again. Resolves {ok,pass} or {ok:false,error}. */
async function vgpMake(poId,job,q,tries){
  tries=tries||[];const me=session.name,now=Math.max(Date.now(),_vgpLast+1);_vgpLast=now;tries.push(now);
  const stop=t=>{throw Object.assign(new Error(t+' Nothing was saved.'),{vgp:true});};
  const saved=l=>l.find(p=>tries.includes(p.ts)&&p.issuer===me&&vgpKindOf(p)===job.kind&&!p.voided);
  const done=async pass=>{
    gplAfterIssue(pass);
    try{await logActivity('Gate pass issued',`${pass.id} — ${pass.article} · ${pass.purpose} → ${pass.dest} · ${pass.poId} · ${pass.totalUnits} pcs`);}catch(e){}
    return{ok:true,pass};
  };
  try{
    await vgpReady();
    const made=await createWithNextId({field:'gatepasses',collection:'gatepasses',floor:await _gpFloorNow(),idFor:_gpIdFor,build:(n,gp,pre)=>({id:gp,...pre}),reads:async tx=>{
      const po=(await tx.get(doc(db,'pos',poId))).data();
      if(!po)stop('The PO of this pass was not found.');
      if(!vgpCanMake(po,job.kind))stop('Only Afnan, Ammar, Mustafa and QC can make this gate pass.');
      const all=await vgpTxPasses(tx,poId,po);
      if(saved(all))stop('It is made already.');   // by an earlier press of this form: found again below
      const a=vgpDue(po,job.kind,all);
      if(!a||a.job.vendor!==job.vendor){const was=vgpPassesOf(po,job.kind,all).pop();stop(was&&!a?`${was.id} is already made for ${was.dest}.`:'This pass or its PO was changed a moment ago. Reload the page.');}
      const r=vgpRows(a,q);if(r.error)stop(r.error);
      const wait=job.kind==='dye'?_vgpLotStop(po,all,r.rows):'';if(wait)stop(wait);
      const miss=job.kind==='dye'?a.short+a.max-r.sum:0;
      return vgpBuild(po,a.job,r.rows,now,miss>0?_vgpShortNote(miss):'');
    }});
    return await done(made.record);
  }catch(e){
    try{
      const l=saved((await vgpChain(poId)).passes);
      if(l)return await done(l);
    }catch(x){if(!(e&&e.vgp))return{ok:false,error:`The answer of the server was lost. Look at the gate passes of ${poId} before you try again.`};}
    return{ok:false,error:e&&e.vgp?e.message:'Not saved: '+(e&&e.message||e)};
  }
}
if(typeof window!=='undefined'){
  /* Opens the form for the next pass of a live PO in its own window, from any page: the first job too, when it has no pass (removed, or the PO is from before the vendor passes).
     o.q {size: text}: what the boxes hold at first. o.onDone(pass) runs after it is made. Resolves {ok:true} when the form is open, or {ok:false,error}, which was shown already. */
  window.vgpOpenMake=async(poId,o)=>{
    const no=t=>{showToast(t,true);return{ok:false,error:t};};
    let c;try{c=await vgpChain(poId);}catch(e){return no(`Could not read ${poId} and its gate passes. Check the connection and try again.`);}
    const po=c.po,jobs=vgpJobs(po);
    if(!po)return no(poId+' was not found.');
    if(po.poStatus==='cancelled')return no(poId+' is cancelled.');
    if(po.currentStage==='completed')return no(poId+' is closed. Afnan or Ammar can reopen it in the QC Department, then the gate pass can be made.');
    if(!jobs.length)return no(poId+' has no outside work.');
    if(!Object.keys(_vgpCut(po)).length)return no(poId+' is not live yet. The gate pass is made when it goes live.');
    const wait=jobs.some(j=>j.kind==='dye')&&vgpSeesMake(Object.assign({},po,{work:{}}),'dye')?_vgpLotStop(po,c.passes):'',mine=jobs.map(j=>j.kind).filter(k=>vgpSeesMake(po,k));if(!mine.length)return no(wait||'Only Afnan, Ammar, Mustafa and QC can make this gate pass.');
    const a=vgpDueNow(po,c.passes,mine.length===jobs.length?null:mine);
    if(!a)return no(wait||'Nothing can go out now. Every piece has its gate pass, or is not back yet.');
    _vgpF={po,passes:c.passes,poId,job:a.job,q:Object.assign(a.job.kind==='dye'&&typeof qcsDye==='function'?_vgpLotFill(po,c.passes,a):{},o&&o.q),err:'',busy:false,tries:[],onDone:o&&o.onDone};_vgpPaint();
    return{ok:true};
  };
  window.vgpOpen=id=>{
    const win=_vgpF&&!_vgpF.passId,p=allPasses.find(x=>x&&x.id===id),a=p&&_vgpNow(p);
    _vgpF=a?{passId:id,poId:p.poId,job:a.job,q:{},err:'',busy:false,tries:[]}:null;
    if(win&&!a)_gpCloseRetModal();else gpnPaintDetail();
  };
  window.vgpType=(n,v)=>{   // the boxes stay as they are, so the cursor does too
    const a=_vgpDueF();if(!a)return;
    _vgpF.q[a.rows[n].size]=v;const el=document.getElementById('vgp-sum');if(el)el.textContent=_vgpSumText(a,vgpRows(a,_vgpF.q));
  };
  window.vgpNextGo=async()=>{
    const f=_vgpF;if(!f||f.busy)return;
    f.busy=true;f.err='';_vgpPaint();
    const r=await vgpMake(f.poId,f.job,f.q,f.tries);f.busy=false;
    if(!r.ok){f.err=r.error;if(_vgpF===f&&(f.passId||document.getElementById('hrm-modal-back')))_vgpPaint();else showToast(r.error,true);return;}
    const p=r.pass;if(_vgpF===f)_vgpF=null;
    showToast(p.id+' issued ✓');
    if(f.passId){gpnRepaintAll();window.gpnOpen(p.id);return;}
    _gpRetModalShell(_gpEsc(p.id)+' is made',_gpEsc(`${p.totalUnits} pieces to ${p.dest} (${p.purpose})`),`<div class="gpn-d-btns"><button type="button" class="gpn-btn gpn-primary" onclick="window.generateGPPdf('${_gpEsc(p.id)}')"><span>Print gate pass</span></button><button type="button" class="gpn-btn" onclick="window._gpCloseRetModal()"><span>Close</span></button></div>`);
    if(f.onDone)try{f.onDone(p);}catch(e){console.warn('[vgpOpenMake]',e);}
  };
  if(typeof gplWrapWrites==='function')gplWrapWrites();
}
if(typeof module!=='undefined'&&module.exports)module.exports={VGP_JOBS,vgpBefore,vgpBeforeText,vgpCameBack,vgpJobs,vgpKindOf,vgpPassesOf,vgpPassOf,vgpNext,vgpPassFields,vgpDue,vgpDueNow,vgpAfter,vgpRows,vgpReturnBlock,vgpEditBlock,vgpSplit,vgpShort,vgpShortText,vgpOutside,vgpQcWhy,vgpFirst,vgpUndone,vgpNotDone,vgpNames,vgpUndoneWhy,vgpLostText};
