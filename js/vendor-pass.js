/* vendor-pass.js: the gate pass of a PO's pieces at an outside vendor (printing, embroidery, sublimation). Prefix vgp.
   The first pass is made by poeMakeLive (js/po-entry.js) in the same transaction as the PO going live. Each next one is made here, on the pass that came back or from any page
   (window.vgpOpenMake), with the count that returned. A pass belongs to a PO by its poId only, and its job is its purpose. Garment dye is not here: it leaves after stitching, from QC.
   No cost anywhere. The rules (above the page part) are pure and run in node. docs/claude/gate-pass.md, "Gate pass for an outside vendor". */
// kind, label, usual vendor (the first two as in _PLIB_WORK, js/product-library.js), how the job reads in a purpose. Sublimation first when reading: "Sublimation print" is one.
const VGP_JOBS=[['printing','Printing','Asghar Printing',/print/i],['embroidery','Embroidery','Nisa Embroidery',/emb/i],['sublimation','Sublimation','Aqib Sublimation',/subl/i]];
const VGP_MAKERS=['afnan','ammar','mustafa'];   // and the QC logins (phCanQc, js/ph-data.js)

/* The outside jobs of a PO in the order the pieces travel: [{kind,label,vendor}]. */
function vgpJobs(po){
  if(!po||po.flow!==2)return[];
  const own=Array.isArray(po.jobs)&&po.jobs.length?po.jobs:VGP_JOBS.filter(j=>po.work&&po.work[j[0]]).map(j=>({kind:j[0],vendor:_vgpLibVendor(po.code,j[0])})),seen={};
  return own.filter(j=>j&&VGP_JOBS.some(d=>d[0]===j.kind)&&!seen[j.kind]&&(seen[j.kind]=true)).map(j=>{
    const d=VGP_JOBS.find(x=>x[0]===j.kind),v=typeof j.vendor==='string'?j.vendor.trim().slice(0,120):'';
    return{kind:j.kind,label:d[1],vendor:v&&!/^(unknown|not known|none|-+)$/i.test(v)?v:d[2]};
  });
}
// The vendor saved on the product, when the Product Library is in memory already (never a read of its own).
function _vgpLibVendor(code,kind){
  const a=typeof _plibD!=='undefined'&&_plibD&&_plibD.art&&_plibD.art[String(code||'').toUpperCase()],w=a&&a.work&&a.work[kind];
  return w&&w.vendor||'';
}
function vgpKindOf(p){
  if(!p||!p.poId||p.gpType!=='garments'||p.gpReason!=='process')return'';
  const j=[VGP_JOBS[2],VGP_JOBS[0],VGP_JOBS[1]].find(d=>d[3].test(String(p.purpose||'')));return j?j[0]:'';
}
/* The passes of one job of a PO that count (not removed, not cancelled), the first one made first. More than one when pieces came late. */
function vgpPassesOf(po,kind,passes){return(passes||[]).filter(p=>p&&p.poId===po.id&&!p.voided&&!p.cancelled&&vgpKindOf(p)===kind).sort((a,b)=>(a.ts||0)-(b.ts||0)||String(a.id).localeCompare(String(b.id),'en',{numeric:true}));}
function vgpPassOf(po,kind,passes){return vgpPassesOf(po,kind,passes)[0]||null;}
/* The next job without a pass, or null. */
function vgpNext(po,passes){return vgpJobs(po).find(j=>!vgpPassOf(po,j.kind,passes))||null;}

/* One garments pass, without its number. rows: [{size,bundles:[..]}] of pieces that really leave. o: {now,name,partyId,days} */
function vgpPassFields(po,job,rows,o){
  const items=rows.map(r=>({size:r.size,bundles:r.bundles.slice(),bundleCount:r.bundles.length,units:r.bundles.reduce((a,b)=>a+b,0)})).filter(i=>i.units>0);
  const pkt=ms=>new Date(ms+5*3600000).toISOString(),sum=k=>items.reduce((a,i)=>a+i[k],0);
  return Object.assign({ts:o.now,name:o.name,issuer:o.name,article:po.name||po.code||po.id,articleName:po.name||'',articleCode:po.code||'',spec:[po.id,po.code,job.label].filter(Boolean).join(' · '),
    dest:job.vendor,date:pkt(o.now).slice(0,10),time:pkt(o.now).slice(11,16),purpose:job.label,gpReason:'process',willComeBack:true,expectedBack:pkt(o.now+o.days*864e5).slice(0,10),expectReturn:true,
    gpType:'garments',boras:'0',items,totalUnits:sum('units'),totalBundles:sum('bundleCount'),totalWeight:0,qtyUnit:'pcs',poId:po.id},o.partyId?{partyId:o.partyId}:{});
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
/* Pieces of a PO outside the factory: {open:[{id,dest,left}], out, lost}. open: still waited for. lost: never came back from a pass that was closed short. */
function vgpOutside(po,passes){
  const l=(passes||[]).filter(p=>p&&p.poId===po.id&&!p.voided&&!p.cancelled&&p.gpType==='garments'&&p.gpReason==='process'),sum=(a,f)=>a.reduce((n,x)=>n+f(x),0);
  const open=l.filter(p=>p.expectReturn&&_vgpLeft(p)>0).map(p=>({id:p.id,dest:p.dest||'the vendor',left:_vgpLeft(p)}));
  return{open,out:sum(open,x=>x.left),lost:sum(l.filter(p=>p.closedShort&&!p.expectReturn),_vgpLeft)};
}
/* "GP-1286: 120 pieces are still at Aqib Sublimation." for every open pass. */
const vgpOutText=o=>o.open.map(x=>`${x.id}: ${x.left} ${x.left===1?'piece is':'pieces are'} still at ${x.dest}.`).join(' ');
/* Why QC cannot close a new-style PO (add null), or cannot receive add more pieces on top of recv: '' = it can. */
function vgpQcWhy(po,passes,add,recv){
  const o=vgpOutside(po,passes);if(po.flow!==2||!o.open.length)return'';
  if(add==null)return vgpOutText(o)+' Record their return, or close the gate pass short, first.';
  const cut=Object.values(po.cutQty||{}).reduce((a,v)=>a+(Number(v)||0),0),free=Math.max(0,cut-o.out-o.lost-recv);
  return add<=free?'':`${vgpOutText(o)} ${free?'Only '+free+(free===1?' more piece':' more pieces')+' can be received now.':'No more pieces can be received now.'}`;
}
// Pieces of a new-style PO confirmed lost at its vendors, by the passes in memory: QC does not expect them any more.
const vgpLost=po=>po&&po.flow===2?vgpOutside(po,typeof allPasses==='undefined'?[]:allPasses).lost:0;
/* Every gate pass of a PO as the server has it, read inside a transaction. The number counter is read first: every new pass moves it, so a pass made meanwhile runs the transaction again and is seen. */
async function vgpTxPasses(tx,poId){
  await tx.get(doc(db,'counters','main'));
  const s=await getDocs(query(collection(db,'gatepasses'),where('poId','==',poId))),all=[];
  if(s.metadata&&s.metadata.fromCache)throw Object.assign(new Error(`No connection, so the gate passes of ${poId} could not be checked. Nothing was saved.`),{vgp:true});
  for(const d of s.docs){const x=(await tx.get(doc(db,'gatepasses',d.id))).data();if(x)all.push(x);}
  return all;
}
const _vgpSent=l=>l.reduce((a,p)=>a+(Number(p.totalUnits)||0),0),_vgpBack=l=>l.reduce((a,p)=>a+Math.min(Number(p.returnedQty)||0,Number(p.totalUnits)||0),0);
// {size:{units,bundles}} added up over the sizes of some passes.
function _vgpSizes(l){
  const o={};l.forEach(p=>(p.items||[]).forEach(i=>{const x=o[i.size]=o[i.size]||{units:0,bundles:[]};x.units+=Number(i.units)||0;x.bundles.push(...(Array.isArray(i.bundles)?i.bundles:[Number(i.units)||0]));}));return o;
}
// What was really cut, with the bundles of the data entry when they add up to it.
function _vgpCut(po){
  const split=po.cutEntry&&po.cutEntry.split||{},o={};
  Object.entries(po.cutQty||{}).forEach(([z,v])=>{const n=Number(v)||0,b=Array.isArray(split[z])?split[z].map(Number):[];if(n>0)o[z]={units:n,bundles:b.reduce((x,y)=>x+y,0)===n?b:[n]};});
  return o;
}
/* What can go to one job of a PO now: {job,max,more,first,rows:[{size,units,bundles}]}, or null. The first job takes what was cut, a later one what came back from the job before it;
   both less what its own passes already carry. A return has no sizes, so max can be below the sum of the rows: the person writes the sizes. The first pass of a later job waits until the
   passes before it are finished (all back, or closed short); pieces that come after that can follow at once. all: count every returned piece, finished or not. */
function vgpDue(po,kind,passes,all){
  const jobs=vgpJobs(po),i=jobs.findIndex(j=>j.kind===kind);
  if(i<0||po.poStatus==='cancelled'||po.currentStage==='completed')return null;
  const own=vgpPassesOf(po,kind,passes),before=i?vgpPassesOf(po,jobs[i-1].kind,passes):[],from=i?_vgpSizes(before):_vgpCut(po),gone=_vgpSizes(own);
  const rows=Object.keys(from).map(z=>{const units=from[z].units-(gone[z]?gone[z].units:0);return{size:z,units,bundles:gone[z]?[units]:from[z].bundles};}).filter(r=>r.units>0);
  let max=rows.reduce((a,r)=>a+r.units,0);
  if(i)max=Math.min(max,_vgpBack(before.filter(p=>all||own.length||!p.expectReturn))-_vgpSent(own));
  return max>0?{job:jobs[i],max,more:own.length>0,first:i===0,rows}:null;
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
/* The typed pieces: {rows,sum} or {error}. due: vgpDue. q: {size: text}. A size left as it was keeps its bundles; a changed one is one bundle. */
function vgpRows(due,q){
  let error='';const rows=due.rows.map(i=>{
    const t=String(q[i.size]===undefined?i.units:q[i.size]).trim()||'0',n=/^\d+$/.test(t)?Number(t):-1;
    if(n<0)error=error||`Size ${i.size}: use whole numbers only.`;
    else if(n>i.units)error=error||`Size ${i.size}: only ${i.units} can go.`;
    return{size:i.size,bundles:n===i.units?i.bundles:n>0?[n]:[]};
  }).filter(r=>r.bundles.length),sum=rows.reduce((a,r)=>a+r.bundles.reduce((x,y)=>x+y,0),0);
  if(!error&&sum>due.max)error=`The sizes add up to ${sum}, but only ${due.max} ${due.more?'more ':''}came back. Take off ${sum-due.max}.`;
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
  return sum>due.max&&sum>(Number(p.totalUnits)||0)?`${sum} pieces is too many. This pass can carry at most ${due.max}, because ${i?'only that many came back':'that is what was cut'}.`:'';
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
const VGP_DAYS=7;   // "expected back" when the vendor has no days of its own
// The pass document for a job, with the vendor's own days when the parties are in memory (vgpReady).
function vgpBuild(po,job,rows,now){
  const partyId=typeof gpnPartyIdFor==='function'?gpnPartyIdFor(job.vendor):'',rec=typeof _gpnPartySaved==='function'?_gpnPartySaved(partyId):null;
  return vgpPassFields(po,job,rows,{now:now||Date.now(),name:session.name,partyId,days:rec&&rec.expectedBackDays||VGP_DAYS});
}
/* Who may make the pass of this job: the three managers and QC; Kashif (uzaib) the first job only. */
function vgpCanMake(po,kind){
  const u=typeof session!=='undefined'&&session?session.u:'';
  return VGP_MAKERS.includes(u)||typeof phCanQc==='function'&&phCanQc(u)||u==='uzaib'&&!!po&&(vgpJobs(po)[0]||{}).kind===kind;
}
/* The open form. On the page of a pass: {passId}. In its own window (vgpOpenMake): {po,passes,onDone}. Both: {poId,job,q:{size:text},err,busy,tries:[ms]} */
let _vgpF=null;
function _vgpNow(p){const po=allPOs.find(x=>x&&x.id===p.poId),a=vgpAfter(p,po,allPasses);return a&&vgpCanMake(po,a.job.kind)?a:null;}
function _vgpDueF(){const f=_vgpF,p=f&&f.passId&&allPasses.find(x=>x&&x.id===f.passId);return!f?null:f.passId?p&&_vgpNow(p):vgpDue(f.po,f.job.kind,f.passes);}
const _vgpName=j=>`${_gpEsc(j.vendor)} (${_gpEsc(j.label)})`;
function _vgpFormHtml(a,f){
  const E=_gpEsc,r=vgpRows(a,f.q);
  return`<p>Write the pieces that leave now. ${a.first?'Not sent yet:':a.more?'Came back later:':'Came back:'} ${a.max}.</p><div class="vgp-sizes">`
    +a.rows.map((i,n)=>`<label>${E(i.size)}<input id="vgp-q${n}" type="text" inputmode="numeric" value="${E(f.q[i.size]===undefined?i.units:f.q[i.size])}" oninput="window.vgpType(${n},this.value)"></label>`).join('')
    +`</div><p id="vgp-sum" role="status">${E(r.error||r.sum+' pieces')}</p>${f.err?`<div class="gpn-alert" role="alert">${E(f.err)}</div>`:''}
    <div class="gpn-d-btns"><button type="button" class="gpn-btn gpn-primary" onclick="window.vgpNextGo()"${f.busy?' disabled':''}><span>${f.busy?'Saving…':'Make gate pass'}</span></button><button type="button" class="gpn-btn" onclick="window.vgpOpen('')"><span>Cancel</span></button></div>`;
}
function vgpNextHtml(p){
  const a=_vgpNow(p),f=_vgpF&&_vgpF.passId===p.id?_vgpF:null;if(!a)return'';
  if(!f)return`<section class="gpn-sec vgp-next"><h3 class="gpn-h3">${p.voided?'This pass was removed':a.max+(a.more?' more':'')+' pieces came back'}</h3><button type="button" class="gpn-btn gpn-primary" onclick="window.vgpOpen('${_gpEsc(p.id)}')"><span>Make gate pass for ${_vgpName(a.job)}</span></button></section>`;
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
      const all=await vgpTxPasses(tx,poId);
      if(saved(all))stop('It is made already.');   // by an earlier press of this form: found again below
      const a=vgpDue(po,job.kind,all);
      if(!a||a.job.vendor!==job.vendor){const was=vgpPassesOf(po,job.kind,all).pop();stop(was&&!a?`${was.id} is already made for ${was.dest}.`:'This pass or its PO was changed a moment ago. Reload the page.');}
      const r=vgpRows(a,q);if(r.error)stop(r.error);
      return vgpBuild(po,a.job,r.rows,now);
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
     o.onDone(pass) runs after it is made. Resolves {ok:true} when the form is open, or {ok:false,error}, which was shown already. */
  window.vgpOpenMake=async(poId,o)=>{
    const no=t=>{showToast(t,true);return{ok:false,error:t};};
    let c;try{c=await vgpChain(poId);}catch(e){return no(`Could not read ${poId} and its gate passes. Check the connection and try again.`);}
    const po=c.po,jobs=vgpJobs(po);
    if(!po)return no(poId+' was not found.');
    if(po.poStatus==='cancelled')return no(poId+' is cancelled.');
    if(!jobs.length)return no(poId+' has no outside work.');
    if(!Object.keys(_vgpCut(po)).length)return no(poId+' is not live yet. The gate pass is made when it goes live.');
    const mine=jobs.map(j=>j.kind).filter(k=>vgpCanMake(po,k));if(!mine.length)return no('Only Afnan, Ammar, Mustafa and QC can make this gate pass.');
    const a=vgpDueNow(po,c.passes,mine.length===jobs.length?null:mine);
    if(!a)return no('Nothing can go out now. Every piece has its gate pass, or is not back yet.');
    _vgpF={po,passes:c.passes,poId,job:a.job,q:{},err:'',busy:false,tries:[],onDone:o&&o.onDone};_vgpPaint();
    return{ok:true};
  };
  window.vgpOpen=id=>{
    const win=_vgpF&&!_vgpF.passId,p=allPasses.find(x=>x&&x.id===id),a=p&&_vgpNow(p);
    _vgpF=a?{passId:id,poId:p.poId,job:a.job,q:{},err:'',busy:false,tries:[]}:null;
    if(win&&!a)_gpCloseRetModal();else gpnPaintDetail();
  };
  window.vgpType=(n,v)=>{   // the boxes stay as they are, so the cursor does too
    const a=_vgpDueF();if(!a)return;
    _vgpF.q[a.rows[n].size]=v;const r=vgpRows(a,_vgpF.q),el=document.getElementById('vgp-sum');if(el)el.textContent=r.error||r.sum+' pieces';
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
if(typeof module!=='undefined'&&module.exports)module.exports={VGP_JOBS,vgpJobs,vgpKindOf,vgpPassesOf,vgpPassOf,vgpNext,vgpPassFields,vgpDue,vgpDueNow,vgpAfter,vgpRows,vgpReturnBlock,vgpEditBlock,vgpSplit,vgpShort,vgpShortText,vgpOutside,vgpQcWhy};
