/* po-outside.js: the outside work of a PO of the older New PO form (flow 2, no sheetVersion). That form did not ask for it as today's does, so Afnan, Ammar or Mustafa say it here: which jobs,
   in which order, at which vendor, or none. Prefix pwo. Opened from PO Registry, More, and from the sheet in Cutting; js/older-pos.js uses the same writer.
   It writes what New PO writes about extra work and nothing else: jobs, work, jobCopies, embellishment.required. A job of a cut PO that left before the app made its pass is noted in
   jobsBefore (read by vgpBefore, js/vendor-pass.js). The fields as they were are kept in the history row. docs/claude/po-flow.md, "Outside work of an older PO". */
const PWO_FIELDS=['jobs','work','jobCopies','embellishment','jobsBefore'];

/* ── rules (pure) ── */
const pwoIs=po=>!!po&&po.flow===2&&!(po.sheetVersion>0);                      // only these; a PO of today's form is changed with Edit PO
const pwoMay=()=>poCanCreateNow();                                              // Afnan, Ammar, Mustafa; the test login looks
const pwoKnown=po=>Array.isArray(po.jobs);                                     // somebody said it already, jobs or none
/* Where it is for this question: 'cancelled' | 'closed' | 'cut' | 'uncut'. */
const pwoAt=po=>po.poStatus==='cancelled'?'cancelled':po.currentStage==='completed'||po.poStatus==='complete'?'closed':po.liveAt||po.cutAt?'cut':'uncut';
const _pwoStr=x=>JSON.stringify(x===undefined?null:x,(k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort()):v);
/* What a screen showed: another one on the server means that somebody changed it. */
const pwoSeen=po=>_pwoStr([po.code,pwoAt(po),PWO_FIELDS.map(k=>po[k]===undefined?null:po[k])]);
/* The jobs of a PO in the shape of the question: {jobs:[{kind,vendor}], dye, before:{kind:{was,pass}}}. */
function pwoOf(po){
  return{jobs:(po.jobs||[]).map(j=>Object.assign({},j)),dye:!!(po.work&&po.work.dye),before:Object.fromEntries(Object.entries(po.jobsBefore||{}).map(([k,b])=>[k,{was:b.was,pass:b.pass||''}]))};
}
const pwoText=w=>w.jobs.map(j=>PON_WORK.find(x=>x[0]===j.kind)[1]+' at '+j.vendor).concat(w.dye?['Garment dye at Febknit']:[]).join(', then ')||'None';
/* The fields to write. now, who: for jobsBefore. */
function pwoFields(po,w,now,who){
  const has=k=>k==='dye'?w.dye:w.jobs.some(j=>j.kind===k),old=po.jobsBefore||{},bf=Object.fromEntries(Object.entries(w.before||{}).filter(([k,b])=>b&&b.was&&has(k)).map(([k,b])=>
    [k,old[k]&&old[k].was===b.was&&(old[k].pass||'')===(b.pass||'')?old[k]:{was:b.was,pass:b.pass||'',at:now,by:who}]));
  return Object.assign({jobs:w.jobs.map(j=>Object.assign({},j,{vendor:j.vendor.trim().slice(0,120)})),work:Object.fromEntries(PON_WORK.map(([k])=>[k,has(k)])),jobCopies:{embroidery:has('embroidery'),printing:has('printing'),washing:has('dye')},
    'embellishment.required':w.jobs.length>0},Object.keys(bf).length||po.jobsBefore?{jobsBefore:bf}:{});
}
/* Why this cannot be saved, or ''. passes: every pass of the PO, and those that w.before names. */
function pwoWhy(po,w,passes){
  const at=pwoAt(po),kinds=w.jobs.map(j=>j.kind);
  if(!pwoIs(po))return po.id+' is a PO of the new form. Use Edit PO.';
  if(at==='cancelled')return po.id+' is cancelled.';
  if(at==='closed')return po.id+' is closed. It stays as it is.';
  if(kinds.some((k,i)=>!PON_JOBS.includes(k)||kinds.indexOf(k)!==i))return'Each job can be there once.';
  if(w.jobs.some(j=>!String(j.vendor||'').trim()))return'Write the vendor of every job.';
  // a job that has a gate pass keeps its vendor and what comes before it
  const was=vgpJobs(po),will=vgpJobs(Object.assign({},po,pwoFields(po,w,0,''))),row=(l,k)=>{const i=l.findIndex(j=>j.kind===k);return i<0?'':_pwoStr([l[i].vendor,l.slice(0,i).map(j=>j.kind)]);};
  for(const d of VGP_JOBS){
    const p=vgpPassOf(po,d[0],passes),b=(w.before||{})[d[0]];
    if(p&&(!row(will,d[0])||row(was,d[0])&&row(was,d[0])!==row(will,d[0])))return`${p.id} is made for ${d[1].toLowerCase()} at ${p.dest}, so that job cannot be changed. Remove the gate pass first.`;
    if(!b||!b.was)continue;
    if(at!=='cut')return'This PO is not cut yet, so nothing went out.';
    if(!['out','back'].includes(b.was))return'Say if the pieces are back.';
    if(p)return`${p.id} is already made for ${d[1].toLowerCase()}.`;
    if(b.pass&&!/^GP-\d+$/.test(b.pass))return'A gate pass number looks like GP-1234.';
    const x=b.pass&&passes.find(y=>y.id===b.pass);
    if(b.pass&&!x)return b.pass+' was not found. Check the number, or leave it empty.';
    if(x&&x.poId&&x.poId!==po.id)return`${b.pass} belongs to ${x.poId}.`;
    if(x&&(x.voided||x.cancelled))return b.pass+' was removed or cancelled. Check the number, or leave it empty.';
  }
  return'';
}

/* ── writing ── */
/* One PO, in one transaction, judged on the server's copy. o: {seen: pwoSeen of the PO on the screen, type and word of the history row, check(po) -> why not}.
   {ok, po, same} (same: it says this already) or {ok:false, error, code: 'changed'|'no'|'lost'}. Never throws. */
async function pwoSave(id,w,o){
  o=o||{};const no=(error,code)=>({ok:false,error:error+' Nothing was saved.',code:code||'no'}),stop=(t,c)=>{throw Object.assign(new Error(t),{pwo:c||'no'});};
  if(typeof qaCanLook==='function'&&qaCanLook()||!poCanCreateNow())return no('Only Afnan, Ammar and Mustafa can say the outside work.');
  if(typeof navigator!=='undefined'&&navigator.onLine===false)return no('No connection.');
  const says=po=>pwoKnown(po)&&_pwoStr(pwoOf(po))===_pwoStr(pwoOf(Object.assign({},po,pwoFields(po,w,0,''))));
  const hold=po=>{const h=allPOs.find(p=>(p.fbKey||p.id)===id);if(h)Object.assign(h,po);};
  let out=null;
  try{
    await runTransaction(db,async tx=>{
      out=null;const ref=doc(db,'pos',id),s=await tx.get(ref),po=s.exists()?s.data():null;if(!po)stop('This PO is not there any more.');
      if(says(po)){out={po,same:true};return;}
      const why0=o.check&&o.check(po);if(why0)stop(why0);
      if(o.seen!==undefined&&pwoSeen(po)!==o.seen)stop(id+' was changed by somebody else a moment ago.','changed');
      const passes=pwoAt(po)==='uncut'?[]:await vgpTxPasses(tx,id,{jobsBefore:w.before}),why=pwoWhy(po,w,passes);if(why)stop(why);
      // (nothing of a PO that is not cut can be at a vendor, so it does not wait for the gate passes)
      const now=Date.now(),f=pwoFields(po,w,now,session.u),was=Object.fromEntries(PWO_FIELDS.map(k=>[k,po[k]===undefined?null:po[k]]));
      const h=phBuildHistoryRow({type:o.type||'po_outside_work',from:pwoKnown(po)?pwoText(pwoOf(po)):'not written',to:pwoText(w),reason:o.word||'',data:{was,set:f}},{u:session.u,name:session.name,now});
      if(h.error)stop(h.error);
      tx.update(ref,f);tx.set(doc(db,'pos',id,'history',h.id),h.data);
      const e=Object.assign({},po.embellishment,{required:f['embellishment.required']});out={po:Object.assign({},po,f,{embellishment:e})};delete out.po['embellishment.required'];
    });
    hold(out.po);return Object.assign({ok:true},out);
  }catch(e){
    if(e&&(e.pwo||e.vgp))return e.vgp?{ok:false,error:e.message,code:'no'}:no(e.message,e.pwo);
    console.warn('[outside work]',id,e);
    if(e&&e.code==='permission-denied')return no('The app did not allow this change.');
    try{const s=await getDoc(doc(db,'pos',id));if(!(s.metadata&&s.metadata.fromCache)&&s.exists()&&says(s.data())){hold(s.data());return{ok:true,po:s.data(),same:true};}}catch(x){}   // the answer can be lost after it was saved
    return{ok:false,code:'lost',error:'The answer did not come back, so it is not known if it was saved. Press it again: it is not saved twice.'};
  }
}

/* ── the window ── */
let _pwoF=null;   // {id, po, passes, w, sel (order of the ticks), vendor:{}, before:{}, err, busy, done}
const _PWO_IN='border:1px solid var(--border);min-height:38px;font-size:15px;padding:4px 8px;margin-top:4px;border-radius:8px';
const _PWO_WAS=[['','Not sent yet'],['out','Sent, not back'],['back','Sent and back']];
/* The three choices and the number of the hand-typed pass. on: name of the window handler, called (key, 'was'|'pass', value). */
function pwoWasHtml(key,b,on,off){
  const E=_gpEsc,d=off?' disabled':'';b=b||{};
  return`<select style="${_PWO_IN}" aria-label="Is it sent?" onchange="window.${on}('${E(key)}','was',this.value)"${d}>${b.was===undefined?'<option value="?" selected>Choose</option>':''}${_PWO_WAS.map(x=>`<option value="${x[0]}"${b.was===x[0]?' selected':''}>${x[1]}</option>`).join('')}</select>`
    +(b.was?` <input type="text" aria-label="Gate pass number" placeholder="GP number, if any" value="${E(b.pass||'')}" oninput="window.${on}('${E(key)}','pass',this.value)" style="width:150px;${_PWO_IN}"${d}>`:'');
}
function _pwoWant(){
  const f=_pwoF,b=Object.fromEntries(Object.entries(f.before).filter(([k,x])=>x&&x.was&&f.sel.includes(k)));
  return{jobs:f.sel.filter(k=>k!=='dye').map(kind=>Object.assign({},(f.po.jobs||[]).find(j=>j.kind===kind),{kind,vendor:f.vendor[kind]})),dye:f.sel.includes('dye'),before:b};
}
function _pwoPaint(){
  const f=_pwoF,E=_gpEsc,cut=pwoAt(f.po)==='cut',look=typeof qaCanLook==='function'&&qaCanLook();if(!f)return;
  const rows=PON_WORK.map(([k,label])=>{
    const on=f.sel.includes(k),p=vgpPassOf(f.po,k,f.passes);
    return`<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:9px 0;border-bottom:1px solid var(--border)"><label style="display:flex;gap:8px;align-items:center;min-width:130px"><input type="checkbox"${on?' checked':''}${p&&on?' disabled':''} onchange="window.pwoTick('${k}',this.checked)">${label}</label>`
      +(on?(k==='dye'?'<span>Febknit</span>':`<input type="text" aria-label="Vendor of ${label}" value="${E(f.vendor[k])}" oninput="window.pwoVendor('${k}',this.value)" style="width:170px;${_PWO_IN}"${p?' disabled':''}>`)+(p?`<span class="sub">${E(p.id)} is made</span>`:cut?pwoWasHtml(k,f.before[k]||{was:''},'pwoBefore'):''):'')+'</div>';
  }).join('');
  _gpRetModalShell('Outside work of '+E(f.id),E(f.po.name||''),`<div style="margin-top:8px">${rows}<p id="pwo-say" style="margin:12px 0">${E(_pwoSay())}</p>${f.err?`<div class="gpn-alert" role="alert">${E(f.err)}</div>`:''}
    <div class="gpn-d-btns"><button type="button" class="gpn-btn gpn-primary" onclick="window.pwoGo()"${f.busy||look?' disabled':''}><span>${f.busy?'Saving…':f.sel.length?'Save':'Save: no outside work'}</span></button><button type="button" class="gpn-btn" onclick="window._gpCloseRetModal()"><span>Cancel</span></button></div></div>`);
}
const _pwoSay=()=>_pwoF.sel.length?'In this order: '+pwoText(_pwoWant())+'. Tick them in the order the pieces go.':'Nothing is ticked: this PO has no outside work.';
if(typeof window!=='undefined'){
  window.pwoOpen=async(id,o)=>{
    if(!poCanCreateNow())return;
    let c;try{c=await vgpChain(id);}catch(e){return showToast(`Could not read ${id}. Check the connection and try again.`,true);}
    if(!c.po)return showToast(id+' was not found.',true);
    const why=pwoWhy(c.po,{jobs:[],dye:false,before:{}},[]);if(why)return showToast(why,true);
    const w=pwoOf(c.po),lib=k=>_vgpLibVendor(c.po.code,k);
    _pwoF={id,po:c.po,passes:c.passes,seen:pwoSeen(c.po),sel:vgpJobs(c.po).map(j=>j.kind),vendor:Object.fromEntries(PON_WORK.map(x=>[x[0],(w.jobs.find(j=>j.kind===x[0])||{}).vendor||lib(x[0])||x[2]])),before:w.before,err:'',busy:false,done:o&&o.onDone};
    _pwoPaint();
  };
  window.pwoTick=(k,on)=>{const f=_pwoF;f.sel=f.sel.filter(x=>x!==k).concat(on?[k]:[]);_pwoPaint();};
  window.pwoVendor=(k,v)=>{_pwoF.vendor[k]=v;const e=document.getElementById('pwo-say');if(e)e.textContent=_pwoSay();};
  window.pwoBefore=(k,what,v)=>{const b=_pwoF.before[k]=Object.assign({was:'',pass:''},_pwoF.before[k]);b[what]=what==='pass'?v.trim().toUpperCase():v;if(what==='was')_pwoPaint();};
  window.pwoGo=async()=>{
    const f=_pwoF;if(!f||f.busy)return;
    f.busy=true;f.err='';_pwoPaint();
    const r=await pwoSave(f.id,_pwoWant(),{seen:f.seen});f.busy=false;
    if(!r.ok){f.err=r.error+(r.code==='changed'?' Close this window and open it again.':'');if(document.getElementById('hrm-modal-back')&&_pwoF===f)_pwoPaint();else showToast(r.error,true);return;}
    window._gpCloseRetModal();showToast(f.id+': outside work saved');
    if(!r.same)try{await logActivity('Outside work',f.id+': '+pwoText(_pwoWant()));}catch(e){}
    if(f.done)f.done(r.po);
  };
  window.pwoFromRegistry=id=>window.pwoOpen(id,{onDone:()=>prsShow(id)});   // the PO's page is drawn again
}
if(typeof module!=='undefined'&&module.exports)module.exports={pwoIs};
