/* vendor-pass.js: the gate pass of a PO's pieces at an outside vendor (printing, embroidery, sublimation). Prefix vgp.
   The first pass is made by poeMakeLive (js/po-entry.js) in the same transaction as the PO going live. Each next one is made here, on the pass that came back,
   with the count that returned. A pass belongs to a PO by its poId only, and its job is its purpose. Garment dye is not here: it leaves after stitching, from QC.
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
/* The pass of one job of a PO that counts (not removed, not cancelled), or null. */
function vgpPassOf(po,kind,passes){return(passes||[]).find(p=>p&&p.poId===po.id&&!p.voided&&!p.cancelled&&vgpKindOf(p)===kind)||null;}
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
/* What can be made from pass p now: {job,max} or null. The next job after its pieces came back (or it was closed short), or the same job again when the pass was removed. */
function vgpAfter(p,po,passes){
  const kind=vgpKindOf(p),next=kind&&!p.cancelled&&po&&po.poStatus!=='cancelled'?vgpNext(po,passes):null;if(!next)return null;
  if(p.voided)return next.kind===kind?{job:next,max:p.totalUnits}:null;
  const jobs=vgpJobs(po),max=Math.min(p.returnedQty||0,p.totalUnits);
  return jobs[jobs.findIndex(j=>j.kind===next.kind)-1]?.kind===kind&&!p.expectReturn&&max>0?{job:next,max}:null;
}
/* The typed pieces: {rows} or {error}. q: {size: text}. A size left as it was keeps its bundles; a changed one is one bundle. */
function vgpRows(p,q,max){
  let error='';const rows=(p.items||[]).map(i=>{
    const t=String(q[i.size]===undefined?i.units:q[i.size]).trim()||'0',n=/^\d+$/.test(t)?Number(t):-1;
    if(n<0)error=error||`Size ${i.size}: use whole numbers only.`;
    else if(n>i.units)error=error||`Size ${i.size}: only ${i.units} went out.`;
    return{size:i.size,bundles:n===i.units?i.bundles:n>0?[n]:[]};
  }).filter(r=>r.bundles.length),sum=rows.reduce((a,r)=>a+r.bundles.reduce((x,y)=>x+y,0),0);
  if(!error&&sum>max)error=`The sizes add up to ${sum}, but only ${max} came back. Take off ${sum-max}.`;
  if(!error&&!sum)error='Write the pieces for at least one size.';
  return error?{error}:{rows,sum};
}

/* ── on the page ── */
// The pass document for a job, with the vendor's own days when the parties are in memory.
function vgpBuild(po,job,rows){
  const partyId=typeof gpnPartyIdFor==='function'?gpnPartyIdFor(job.vendor):'',rec=typeof _gpnPartySaved==='function'?_gpnPartySaved(partyId):null;
  const days=rec&&rec.expectedBackDays||(typeof gppSettings==='function'?gppSettings().expectedBackDays:21);
  return vgpPassFields(po,job,rows,{now:Date.now(),name:session.name,partyId,days});
}
function vgpCanMake(){const u=typeof session!=='undefined'&&session?session.u:'';return VGP_MAKERS.includes(u)||typeof phCanQc==='function'&&phCanQc(u);}
let _vgpF=null;   // the open form: {id,q:{size:text},err,busy}
function _vgpNow(p){const po=allPOs.find(x=>x&&x.id===p.poId);return vgpCanMake()?vgpAfter(p,po,allPasses):null;}
function vgpNextHtml(p){
  const a=_vgpNow(p),E=_gpEsc,f=_vgpF&&_vgpF.id===p.id?_vgpF:null;if(!a)return'';
  const name=`${E(a.job.vendor)} (${E(a.job.label)})`,go=`<button type="button" class="gpn-btn gpn-primary" onclick="window.vgp`;
  if(!f)return`<section class="gpn-sec vgp-next"><h3 class="gpn-h3">${p.voided?'This pass was removed':a.max+' pieces came back'}</h3>${go}Open('${E(p.id)}')"><span>Make gate pass for ${name}</span></button></section>`;
  const r=vgpRows(p,f.q,a.max);
  return`<section class="gpn-sec vgp-next"><h3 class="gpn-h3">Gate pass for ${name}</h3><p>Write the pieces that leave now. ${p.voided?'At most':'Came back:'} ${a.max}.</p><div class="vgp-sizes">`
    +(p.items||[]).map((i,n)=>`<label>${E(i.size)}<input id="vgp-q${n}" type="text" inputmode="numeric" value="${E(f.q[i.size]===undefined?i.units:f.q[i.size])}" oninput="window.vgpType(${n},this.value)"></label>`).join('')
    +`</div><p id="vgp-sum" role="status">${E(r.error||r.sum+' pieces')}</p>${f.err?`<div class="gpn-alert" role="alert">${E(f.err)}</div>`:''}
    <div class="gpn-d-btns">${go}NextGo()"${f.busy?' disabled':''}><span>${f.busy?'Saving…':'Make gate pass'}</span></button><button type="button" class="gpn-btn" onclick="window.vgpOpen('')"><span>Cancel</span></button></div></section>`;
}
/* Make the next pass from pass id, for the job that was on the screen. Everything is judged on the server's copies INSIDE the transaction, after it read the number counter: every new pass moves that
   counter, so a pass somebody else makes meanwhile runs this again and is seen. Resolves {ok,pass} or {ok:false,error}. */
async function vgpMakeNext(id,q,job){
  if(!vgpCanMake())return{ok:false,error:'Only Afnan, Ammar, Mustafa and QC can make this gate pass.'};
  const stop=t=>{throw Object.assign(new Error(t+' Nothing was saved.'),{vgp:true});};
  try{
    const made=await createWithNextId({field:'gatepasses',collection:'gatepasses',floor:await _gpFloorNow(),idFor:_gpIdFor,build:(n,gp,pre)=>({id:gp,...pre}),reads:async tx=>{
      const p=(await tx.get(doc(db,'gatepasses',id))).data(),po=p&&p.poId?(await tx.get(doc(db,'pos',p.poId))).data():null;
      if(!po)stop('The PO of this pass was not found.');
      const s=await getDocs(query(collection(db,'gatepasses'),where('poId','==',p.poId)));
      if(s.metadata&&s.metadata.fromCache)stop('No connection.');
      const all=s.docs.map(d=>d.data()),a=vgpAfter(p,po,all);
      if(!a||a.job.kind!==job.kind||a.job.vendor!==job.vendor){const was=vgpPassOf(po,job.kind,all);stop(was?`${was.id} is already made for ${was.dest}.`:'This pass or its PO was changed a moment ago. Reload the page.');}
      const r=vgpRows(p,q,a.max);if(r.error)stop(r.error);
      return vgpBuild(po,a.job,r.rows);
    }});
    gplAfterIssue(made.record);
    try{await logActivity('Gate pass issued',`${made.id} — ${made.record.article} · ${made.record.purpose} → ${made.record.dest} · ${made.record.poId} · ${made.record.totalUnits} pcs`);}catch(e){}
    return{ok:true,pass:made.record};
  }catch(e){return{ok:false,error:e&&e.vgp?e.message:'Not saved: '+(e&&e.message||e)};}
}
if(typeof window!=='undefined'){
  window.vgpOpen=id=>{const p=allPasses.find(x=>x&&x.id===id),a=p&&_vgpNow(p);_vgpF=a?{id,job:a.job,q:{},err:'',busy:false}:null;gpnPaintDetail();};
  window.vgpType=(n,v)=>{   // the boxes stay as they are, so the cursor does too
    const p=_vgpF&&allPasses.find(x=>x&&x.id===_vgpF.id),a=p&&_vgpNow(p);if(!a)return;
    _vgpF.q[p.items[n].size]=v;const r=vgpRows(p,_vgpF.q,a.max),el=document.getElementById('vgp-sum');if(el)el.textContent=r.error||r.sum+' pieces';
  };
  window.vgpNextGo=async()=>{
    const f=_vgpF;if(!f||f.busy)return;
    f.busy=true;f.err='';gpnPaintDetail();
    const r=await vgpMakeNext(f.id,f.q,f.job);f.busy=false;
    if(r.ok){_vgpF=null;showToast(r.pass.id+' issued ✓');gpnRepaintAll();window.gpnOpen(r.pass.id);}
    else{f.err=r.error;gpnPaintDetail();}
  };
  if(typeof gplWrapWrites==='function')gplWrapWrites();
}
if(typeof module!=='undefined'&&module.exports)module.exports={VGP_JOBS,vgpJobs,vgpKindOf,vgpPassOf,vgpNext,vgpPassFields,vgpAfter,vgpRows};
