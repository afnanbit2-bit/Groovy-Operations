/* fabric-count.js: Fabric Inventory > Count. One count of every roll in the store: scan it, weigh it, Same or the real weight. Prefix fct. No price is on it: the fabric team uses it.
   Kept on the roll itself, inside fabric_inventory: count {state: 'ok' | 'look' (not found once or twice) | 'found' (back again, not weighed yet), at, by, was: the weight before, weight, looks, first: when it was first counted}. Each save is one transaction that refuses when the roll is not as the person saw it.
   A weight that differs is weighed twice; the second one is taken, and the log (fabric_movements, "edit") keeps the old and the new one. The receipt keeps its own quantity.
   Not found twice, and Afnan, Ammar or Mustafa confirm: status 'missing'. Nothing offers or counts such a roll (they all ask for in_stock or reserved); "Found" puts it back. Nothing is deleted.
   A roll held for a PO keeps its weight and cannot be missing until it is released: the entry of that PO holds the weight (js/po-entry.js).
   The page frame is the one of js/vendor-accounts.js. docs/claude/fabric-suppliers.md */
const _fct={q:'',S:null,open:{}};   // S: the roll in hand {key,code,mark,step: 1 | 2 | 'no',w1,w,at,err}
const _fctOff=()=>_fabReadOnly()||_vnaQa();
const _fctUnit=(s,r)=>_fabUnitNorm(r.unit||s.unit);
const _fctMark=r=>JSON.stringify([r.status||'in_stock',Number(r.weight)||0,r.reservedPO||'',r.count?r.count.at:0]);
/* PURE. {list:[{key,name,rolls:[{s,r}] to count,left,done}], total, done, left, look: not found, waiting, missing, changed}. A roll that came in after the first one was counted needs no count. */
function fctModel(stocks){
  const all=[];(stocks||[]).forEach(s=>(s.rolls||[]).forEach(r=>{const st=r.status||'in_stock';if(st==='missing'||['in_stock','reserved'].includes(st)&&Number(r.weight)>0)all.push({s,r});}));
  const start=Math.min(...(stocks||[]).flatMap(s=>(s.rolls||[]).filter(r=>r.count).map(r=>r.count.first||r.count.at))),rolls=all.filter(({r})=>r.count||!((r.addedAt||0)>start)),done=({r})=>r.status==='missing'||!!r.count&&r.count.state==='ok';
  const by=new Map();rolls.forEach(x=>{const f=by.get(x.s._id)||{key:x.s._id,name:fscFabric(x.s),rolls:[],done:0};if(done(x))f.done++;else f.rolls.push(x);by.set(x.s._id,f);});
  const list=[...by.values()].filter(f=>f.rolls.length).sort((a,b)=>a.name.localeCompare(b.name)),n=rolls.filter(done).length;
  return{list,total:rolls.length,done:n,left:rolls.length-n,look:rolls.filter(({r})=>r.status!=='missing'&&r.count&&r.count.state==='look'),missing:rolls.filter(({r})=>r.status==='missing'),changed:rolls.filter(({r})=>r.count&&r.count.state==='ok'&&r.count.weight!==r.count.was)};
}

/* ── saving. x: {key, code, mark: the roll as it was seen, at}. change(roll, at) changes the copy and gives the line for the log, or '' ── */
async function _fctPut(x,change){
  if(_fctOff())throw new Error('This login looks only.');
  const ref=doc(db,'fabric_inventory',x.key),mov=doc(collection(db,'fabric_movements'));let out;
  await runTransaction(db,async tx=>{
    const s=(await tx.get(ref)).data()||{},rolls=(s.rolls||[]).map(r=>Object.assign({},r)),r=rolls.find(y=>y.rollCode===x.code);
    out={live:s,done:!!r&&!!r.count&&r.count.at===x.at&&r.count.by===session.name&&_fctMark(r)!==x.mark};
    if(out.done)return;   // the first press did save it
    if(!r||_fctMark(r)!==x.mark){out.stale=true;return;}
    const note=change(r,x.at);r.count.first=r.count.first||x.at;
    out.live=Object.assign({},s,_fabInvBucketPayload(x.key,s.fabType,s.gsm,s.color,s.unit||'kg',rolls));
    tx.set(ref,JSON.parse(JSON.stringify(out.live)),{merge:true});
    if(note){out.mov={id:mov.id,ts:x.at,type:'adjust',subtype:'edit',fabType:s.fabType,gsm:Number(s.gsm)||0,color:s.color,unit:_fctUnit(s,r),qty:Number(r.weight)||0,rollCodes:[x.code],sourceCollection:'fabric_inventory',sourceId:x.key,by:session.name,note};tx.set(mov,out.mov);}
  });
  const i=allFabricInventory.findIndex(s=>s._id===x.key);if(i>=0)Object.assign(allFabricInventory[i],out.live);
  if(out.stale)throw Object.assign(new Error('This roll changed a moment ago. Start this roll again.'),{stale:true});
  if(out.mov)allFabricMovements.unshift(Object.assign({_id:out.mov.id},out.mov));
}
const _fctCount=(r,at,x)=>Object.assign(r.count&&r.count.first?{first:r.count.first}:{},{state:'ok',at,by:session.name,was:Number(r.weight)||0,weight:Number(r.weight)||0,looks:0},x);
const _fctSaved=(note,say)=>{if(note)Promise.resolve(logActivity('Fabric roll count',note)).catch(()=>{});showToast(say);};

/* ── the screen ── */
const _fctQ=(s,r)=>`${fscQty(r.weight)} ${_fctUnit(s,r)}`;
const _fctGot=code=>{const f=code&&_fabFindRoll(code);return f?{s:f.stock,r:f.roll}:null;};
const _fctDay=t=>_vnaDay(vacToday(t));
const _fctLine=({s,r},btns,sub)=>`<li data-k="${_vnaEsc(r.rollCode)}"><span><b>${_vnaEsc(r.rollCode)}</b><span class="vna-sub">${_vnaEsc(sub||fscFabric(s))}</span></span><span>${_fctQ(s,r)}</span><span>${btns}</span></li>`;
function _fctRollHTML(){
  const S=_fct.S,x=S&&_fctGot(S.code),busy=_vna.busy?' disabled':'';
  if(!x){
    const q=maNorm(_fct.q),hit=q?allFabricInventory.flatMap(s=>(s.rolls||[]).filter(r=>['in_stock','reserved','missing'].includes(r.status||'in_stock')&&maNorm(r.rollCode+' '+fscFabric(s)).includes(q)).map(r=>({s,r}))):[];
    return`<div class="vna-field"><label for="fct-scan">Scan the roll, or type its code or fabric</label><input type="text" id="fct-scan" data-f="fc.q" data-go="fctgo" value="${_vnaEsc(_fct.q)}" autocomplete="off" autocapitalize="characters"${busy}></div>${_fct.err?`<p class="vna-err" role="alert">${_vnaEsc(_fct.err)}</p>`:''}
      ${hit.length?`<div class="vna-pick">${hit.slice(0,8).map(({s,r})=>_vnaB('fctgo',r.rollCode,`<span><b>${_vnaEsc(r.rollCode)}</b> ${_vnaEsc(fscFabric(s))}</span><span class="vna-grow"></span><span class="vna-mute">${r.count&&r.count.state==='ok'?'Counted':_fctQ(s,r)}</span>`,'vna-item',` data-k="${_vnaEsc(r.rollCode)}"`)).join('')}${hit.length>8?`<p class="vna-small vna-mute" data-k="more">${hit.length-8} more. Type more to find them.</p>`:''}</div>`:q?'<p class="vna-small vna-mute">No such roll in the app.</p>':''}`;
  }
  const {s,r}=x,held=r.status==='reserved',u=_fctUnit(s,r),name=u==='m'?'metres':'kg',done=r.count&&r.count.state==='ok';
  return`<div><p class="fsp-big">${_vnaEsc(r.rollCode)}</p><p>${_vnaEsc(fscFabric(s))}</p><p>In the app: <b>${_fctQ(s,r)}</b>${held?`. Held for ${_vnaEsc(r.reservedPO||'a PO')}`:''}</p>${done?`<p class="vna-small vna-mute">Counted by ${_vnaEsc(r.count.by)}, ${_fctDay(r.count.at)}. You can count it again.</p>`:''}</div>
    ${S.step===2?`<div class="vna-pays" role="status"><p><b>${S.w1} ${u} is not what the app says.</b> Put it on the scale once more and write what it shows.</p></div>`:''}
    <div class="vna-field"><label for="fct-w">${S.step===2?'Second weight':'Real weight'}, ${name}</label><input type="text" inputmode="decimal" id="fct-w" data-f="fc.w" data-go="fctsave" value="${_vnaEsc(S.w)}" autocomplete="off"${S.err?' aria-invalid="true" aria-describedby="fct-e"':''}${busy}></div>${S.err?`<p class="vna-err" id="fct-e" role="alert">${_vnaEsc(S.err)}</p>`:''}
    <div class="vna-acts2">${S.step===2?'':_vnaB('fctsame','','Same','vna-btn'+(S.w?'':' vna-main'),busy)}${_vnaB('fctsave','',_vna.busy?'Saving':S.step===2?'Save this weight':'Save weight','vna-btn'+(S.w||S.step===2?' vna-main':''),busy)}${_vnaB('fctback','','Another roll','vna-btn',busy)}</div>`;
}
function _fctHTML(){
  if(_posLoadAt===null&&!allFabricInventory.length)return'<div class="vna-card vna-pad vna-wait" role="status" aria-label="Reading the rolls"><i></i><i></i><i></i></div>';
  if((_posOptFailed||[]).some(f=>f.name==='fabric_inventory'))return`<div class="vna-card vna-pad vna-stop" role="alert"><p>The rolls could not be read, so they cannot be counted now.</p>${_vnaB('pos','','Try again')}</div>`;
  const M=fctModel(allFabricInventory),off=_fctOff(),sure=_fabCanDelete()&&!off,acts=(...b)=>off?'':b.join(' ');
  const look=M.look.map(x=>_fctLine(x,x.r.status==='reserved'?`Held for ${_vnaEsc(x.r.reservedPO||'a PO')}. Release it first.`:acts(_vnaB('fctgo',x.r.rollCode,'Found'),x.r.count.looks<2?_vnaB('fctno',x.r.rollCode,'Looked again, not here'):sure?_vnaB('fctgone',x.r.rollCode,'Confirm: not found','vna-btn vna-bad'):'<span class="vna-mute">Waits for Afnan, Ammar or Mustafa</span>'),`${fscFabric(x.s)}. Not found ${x.r.count.looks<2?'once':'twice'}, ${x.r.count.by}`)).join('');
  return`<div class="vna-card fsp-tiles">${_fspTile('Counted',`${maGroup(M.done)} of ${_vnaMany(M.total,'roll')}`,'','','lead')}${_fspTile('Left to count',maGroup(M.left))}${_fspTile('Weight was different',maGroup(M.changed.length))}${_fspTile('Not found',maGroup(M.missing.length))}</div>
    <div class="fsp-bar" role="progressbar" aria-label="Rolls counted" aria-valuemin="0" aria-valuemax="${M.total}" aria-valuenow="${M.done}"><i style="width:${M.total?Math.round(M.done/M.total*100):0}%"></i></div>
    ${off?'':`<div class="vna-card vna-pad fct-hand">${_fctRollHTML()}</div>`}
    ${look?`<div class="vna-card"><div class="vna-top"><h2>Look for these</h2></div><ul class="fct-list">${look}</ul></div>`:''}
    <div class="vna-card"><div class="vna-top"><h2>Left to count</h2></div>${M.list.length?`<ul class="fct-list">${M.list.map(f=>`<li data-k="${_vnaEsc(f.key)}"><span>${_vnaB('fctopen',f.key,_vnaEsc(f.name),'vna-open',` aria-expanded="${!!_fct.open[f.key]}"`)}</span><span>${_vnaMany(f.rolls.length,'roll')} left</span><span class="vna-mute">${f.done?maGroup(f.done)+' counted':'None counted'}</span></li>${_fct.open[f.key]?f.rolls.filter(x=>!(x.r.count&&x.r.count.state==='look')).map(x=>_fctLine(x,acts(_vnaB('fctgo',x.r.rollCode,'Count'),x.r.status==='reserved'?'':_vnaB('fctno',x.r.rollCode,'Not here')),x.r.status==='reserved'?'Held for '+(x.r.reservedPO||'a PO'):' ')).join(''):''}`).join('')}</ul>`:`<p class="vna-pad">${M.total?'Every roll is counted.':'No rolls in stock.'}</p>`}</div>
    ${M.missing.length?`<div class="vna-card"><div class="vna-top"><h2>Not found</h2><span class="vna-small vna-mute">They are in no total and cannot be issued.</span></div><ul class="fct-list">${M.missing.map(x=>_fctLine(x,acts(_vnaB('fctfound',x.r.rollCode,'Found')),`${fscFabric(x.s)}. Confirmed by ${x.r.missingBy}, ${_fctDay(x.r.missingAt)}`)).join('')}</ul></div>`:''}
    ${off?'':`<p class="vna-mute">A roll is here but not in the app? ${_vnaB('fctin','','Enter it in Fabric In','fsp-in')}</p>`}`;
}
const _FCT_PG={id:'fabric-count',what:'rolls',can:()=>true,html:()=>_fctHTML(),calc:()=>{},typed:(el,a,b)=>{if(b==='q'){_fct.q=el.value;_fct.err='';}else{_fct.S.w=el.value;_fct.S.err='';}}};
/* js/fabric.js switchFabTab. What was typed and the roll in hand stay when the tab is left and opened again. */
function fctRender(el){_vnaMount(el,_FCT_PG);_vnaPaint();if(!_fctOff())_fabFocusScan(_fct.S?'fct-w':'fct-scan');}
const _fctFocus=id=>{_vnaPaint();const x=_vnaEl(id);if(x){x.focus();if(x.select)x.select();}};
const _fctStart=x=>{_fct.S={key:x.s._id,code:x.r.rollCode,mark:_fctMark(x.r),step:1,w1:0,w:'',at:0,err:''};_fct.q='';_fct.err='';};
/* One save. x: the roll as it was seen. at stays with the same try, so a second press after a lost answer saves nothing again. */
async function _fctRun(x,change,say,note){
  const S=x.S||{};S.at=S.at||Date.now();   // only a weight is typed, so only that one is tried again with the same time
  const r=await _vnaRun('count',async()=>{await _fctPut({key:x.key,code:x.code,mark:x.mark,at:S.at},change);return{ok:true};});
  if(!r)return false;
  if(r.error){
    if(r.stale){S.at=0;_fct.S=null;const y=_fctGot(x.code);if(x.S&&y&&['in_stock','reserved'].includes(y.r.status||'in_stock')){_fctStart(y);_fct.S.err=_vnaTxt(r.error);_fctFocus('fct-w');}else{showToast(_vnaTxt(r.error),true);_vnaPaint();}}
    else if(x.S){S.err=_vnaTxt(r.error);_fctFocus('fct-w');}else{showToast(_vnaTxt(r.error),true);_vnaPaint();}
    return false;
  }
  _fctSaved(note,say);return true;
}
async function _fctWeigh(same){
  const S=_fct.S,x=S&&_fctGot(S.code);if(!x||_vna.busy)return;
  const was=Number(x.r.weight)||0,u=_fctUnit(x.s,x.r),bad=t=>{S.err=t;_fctFocus('fct-w');};
  let w=was;
  if(!same){
    w=Number(String(S.w).replace(/,/g,'').trim()||NaN);
    if(!(w>0&&w<=100000))return bad(`Write what the scale shows, like ${fscQty(was)}.`);
    w=fscQty(w);
    if(Math.abs(w-was)<0.005)w=was;
    else if(x.r.status==='reserved')return bad(`It is held for ${x.r.reservedPO||'a PO'}, which uses ${fscQty(was)} ${u}. Release it there first, then count it.`);
    else if(S.step===1){S.step=2;S.w1=w;S.w='';return _fctFocus('fct-w');}
  }
  const ok=await _fctRun({S,key:S.key,code:S.code,mark:S.mark},(r,at)=>{
    r.count=_fctCount(r,at,{weight:w});if(w===was)return'';
    r.weight=w;r.labelStale=true;return`Roll ${S.code} counted: ${fscQty(was)} ${u} to ${w} ${u}, weighed twice`;
  },`${S.code}: ${w} ${u}. Counted.`,w===was?'':`${S.code}: ${fscQty(was)} ${u} to ${w} ${u}`);
  if(ok){_fct.S=null;_fctFocus('fct-scan');}
}
const _fctSeen=code=>{const x=_fctGot(code);return x?{x,at:{key:x.s._id,code:x.r.rollCode,mark:_fctMark(x.r)}}:null;};
Object.assign(_VNA_DO,{
  fctgo:id=>{
    const code=id||_fct.q,x=_fctGot(code),st=x&&(x.r.status||'in_stock'),no={issued:'is issued. Issued rolls are not counted.',returned_supplier:'went back to the supplier.',consumed:'is used up.'}[st];
    if(!String(code).trim())return;
    if(st==='missing')return _VNA_DO.fctfound(x.r.rollCode);
    if(!x||no){_fct.err=x?x.r.rollCode+' '+no:`${String(code).trim()} is not in the app.`;return _fctFocus('fct-scan');}
    _fctStart(x);_fctFocus('fct-w');const p=document.querySelector('.fct-hand');if(p)p.scrollIntoView({block:'nearest'});
  },
  fctback:()=>{_fct.S=null;_fctFocus('fct-scan');},fctsame:()=>_fctWeigh(true),fctsave:()=>_fctWeigh(),fctopen:id=>{_fct.open[id]=!_fct.open[id];_vnaPaint();},fctin:()=>window.switchFabTab('fabricin'),
  fctno:async code=>{
    const f=_fctSeen(code);if(!f)return;const S={},n=f.x.r.count&&f.x.r.count.state==='look'?2:1;
    if(f.x.r.status==='reserved')return showToast(`It is held for ${f.x.r.reservedPO||'a PO'}. Release it first.`,true);
    if(await _fctRun(f.at,(r,at)=>{r.count=_fctCount(r,at,{state:'look',looks:n});return'';},n<2?`${code}: look for it once more.`:`${code}: waits for Afnan, Ammar or Mustafa.`))_vnaPaint();
  },
  fctgone:async code=>{
    const f=_fctSeen(code);if(!f)return;if(!_fabCanDelete())return showToast('Only Afnan, Ammar or Mustafa confirm it.',true);
    if(await _fctRun(f.at,(r,at)=>{r.count=_fctCount(r,at,{state:'look',looks:2});r.status='missing';r.missingAt=at;r.missingBy=session.name;return`Roll ${code} not found at the count: ${_fctQ(f.x.s,r)} out of stock`;},`${code} is out of the stock.`,`${code} not found`))_vnaPaint();
  },
  fctfound:async code=>{
    const f=_fctSeen(code);if(!f||_fctOff())return;
    if(await _fctRun(f.at,(r,at)=>{r.status='in_stock';delete r.missingAt;delete r.missingBy;r.count=_fctCount(r,at,{state:'found'});return`Roll ${code} found: ${_fctQ(f.x.s,r)} back in stock`;},`${code} is back in stock. Weigh it now.`,`${code} found`))_VNA_DO.fctgo(code);
  }
});
