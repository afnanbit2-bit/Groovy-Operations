/* qc-dye.js: the QC Department's "Garment dye" tab, its scan box, the stitching batches on the PO page and the check sheet. Prefix qdy / _qdy / QDY_, CSS .qdy- (css/main.css, Studio colours).
   Loaded after js/qc-dept.js. It decides nothing: where a PO is, what may be done and every save come from js/qc-steps.js; the gate pass is made, changed, returned and closed by its own functions
   (js/vendor-pass.js, js/gatepass.js, js/gp-edit.js). What is typed stays on this device until the server has it. Text goes in as text, never as HTML. No cost anywhere. */
const QDY_VIEWS=Object.freeze([['todo','To do'],['before','Before the dye'],['away','At the dyer'],['after','After the dye'],['all','All']]);
let _qdy={sel:'',view:'todo',q:'',form:null,busy:false,said:'',scan:'',scanSay:'',asked:false};
const _qdyCan=()=>qcdCan('receive');

/* ── what is typed and not saved: one list for each user on this device ── */
const _qdyKey=()=>'groovy-qcs-draft:'+_qcdWho();
function _qdyDrafts(){try{const o=JSON.parse(localStorage.getItem(_qdyKey())||'{}');return o&&typeof o==='object'?o:{};}catch(e){return{};}}
function _qdyKeep(f,gone){try{const o=_qdyDrafts(),k=f.po+'|'+f.kind+'|'+(f.key||'');if(gone)delete o[k];else o[k]={id:f.id,v:f.v,at:Date.now()};localStorage.setItem(_qdyKey(),JSON.stringify(o));}catch(e){/* the numbers are still on the screen */}}
/* Opens a form of a PO. first: what the boxes hold when nothing was typed before. The id of the entry is made here, once, and kept with the numbers: a second press can never save twice. */
function _qdyForm(po,kind,first,x){
  const f=Object.assign({po,kind,id:qcsNewId(),v:Object.assign({},first),msg:''},x||{}),old=_qdyDrafts()[po+'|'+kind+'|'+(f.key||'')];
  if(old&&old.id&&old.v){f.id=old.id;f.v=Object.assign(f.v,old.v);f.kept=true;}
  return f;
}
function qdyOpenForm(kind,first,x){_qdy.form=_qdyForm(_qdy.sel,kind,first,x);_qdy.said='';qdyPaint();const e=document.querySelector&&document.querySelector('.qdy-form input');if(e&&e.focus)e.focus();}
function _qdyCloseForm(drop){if(_qdy.form&&drop)_qdyKeep(_qdy.form,true);_qdy.form=null;qdyPaint();}

/* ── small parts ── */
function _qdyE(tag,cls,text,kids){const e=_qcdEl(tag,cls,text);(kids||[]).forEach(k=>{if(k)e.appendChild(k);});return e;}
function _qdyBtn(text,go,o){
  const b=_qdyE('button','qdy-btn'+(o&&o.main?' qdy-main':'')+(o&&o.small?' qdy-small':''),text);b.type='button';if(o&&o.act)b.setAttribute('data-qdy',o.act);if(o&&o.off)b.disabled=true;
  b.addEventListener('click',()=>go(b));return b;
}
const _QDY_ICON={ok:'✓',wait:'◷',bad:'⚠',info:'●'};
function _qdyChip(tone,text){const c=_qdyE('span','qdy-chip qdy-'+tone);const g=_qdyE('span','qdy-g',_QDY_ICON[tone]);g.setAttribute('aria-hidden','true');c.appendChild(g);c.appendChild(document.createTextNode(' '+text));return c;}
function _qdyPic(po){const p=_qdyE('div','qdy-pic');if(po.imgFront){const i=document.createElement('img');i.src=po.imgFront;i.alt=po.name||po.id;i.loading='lazy';i.addEventListener('error',()=>{if(i.parentNode)i.parentNode.removeChild(i);p.textContent='No picture';});p.appendChild(i);}else p.textContent='No picture';return p;}
const _qdyDay=ms=>_qcdStamp(typeof ms==='number'?ms:Date.parse(ms));
const _qdyMap=m=>qcsSizes(m).map(k=>k+' '+m[k]).join(' · ');

/* ── the data ── */
function _qdyRows(){const l=_qcd.pos&&Array.isArray(_qcd.pos.rows)?_qcd.pos.rows:typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs:[];return l.filter(p=>qcsIsDye(p)&&p.poStatus!=='cancelled'&&p.currentStage!=='completed');}
const _qdyPassOk=()=>typeof _gppPassState==='function'&&_gppPassState().ok===true;
const _qdyPasses=()=>typeof allPasses!=='undefined'&&Array.isArray(allPasses)?allPasses:[];
const _qdyOf=po=>qcsDye(Object.assign({},po,{id:po.id||po.fbKey}),_qdyPasses(),Date.now());
const _qdyIn=(d,view)=>view==='todo'?d.need:view==='before'?d.step<=5:view==='away'?d.step===6||d.step===7:view==='after'?d.step>=8:true;
function qdyCount(){try{return _qdyPassOk()?_qdyRows().map(_qdyOf).filter(d=>d.need).length:null;}catch(e){return null;}}
function _qdyChips(d){
  const c=[];
  if(d.wait.over)c.push(_qdyChip('wait','Can go forward'));
  if(d.late)c.push(_qdyChip(d.late==='late'?'bad':'wait',d.late==='late'?'Late at '+d.vendor:'Due from '+d.vendor));
  if(d.miss)c.push(_qdyChip('bad',d.miss.qty+' reported missing'));
  if(!c.length)c.push(d.step===10?_qdyChip('ok','Can be sorted'):d.step===5?_qdyChip('ok',d.full?'Lot full':'Lot complete'):d.step===9&&d.next.length&&!d.here?_qdyChip('info','At '+d.next[0].dest):_qdyChip(d.step<3?'info':'wait',QCS_STEPS[d.step-1]));
  return c;
}

/* ── drawing ── */
function qdyRender(host){
  if(typeof phqcLoadPos==='function'&&!(_qcd.pos&&Array.isArray(_qcd.pos.rows)))phqcLoadPos(false).then(s=>{_qcd.pos=s;qdyPaint();});
  if(!_qdyPassOk()&&typeof gplEnsureLoaded==='function'){const w=gplEnsureLoaded();if(w)w.then(qdyPaint);}
  const box=_qdyE('div','qdy grvy-studio');box.id='qdy';host.appendChild(box);qdyPaint();
}
function qdyPaint(){
  const box=typeof document!=='undefined'?document.getElementById('qdy'):null;if(!box||!_qcdStillHere('dye'))return;
  const top=box.querySelector?box.querySelector('.qdy-list'):null,at=top?top.scrollTop:0,ae=document.activeElement,id=ae&&box.contains&&box.contains(ae)?ae.id:'',pos=id&&typeof ae.selectionStart==='number'?ae.selectionStart:null;
  while(box.firstChild)box.removeChild(box.firstChild);
  const err=_qcd.pos&&_qcd.pos.state==='error'&&!Array.isArray(_qcd.pos.rows);
  if(err){box.appendChild(_qcdBanner('err','The POs could not be read. Check the internet.',true));return;}
  if(!_qcd.pos||!Array.isArray(_qcd.pos.rows)){box.appendChild(_qdyE('p','qdy-mute','Reading the POs'));return;}
  if(!_qdyPassOk()){box.appendChild(_qdyE('p','qdy-mute',_gppPassState().why||'Reading the gate passes'));box.appendChild(_qdyBtn('Try again',_qdyRefresh));return;}
  const all=_qdyRows().map(_qdyOf).sort((a,b)=>(b.need-a.need)||(a.po.priority==='urgent'?0:1)-(b.po.priority==='urgent'?0:1)||b.step-a.step||String(a.po.id).localeCompare(String(b.po.id),'en',{numeric:true}));
  const sel=_qdy.sel&&all.find(d=>d.po.id===_qdy.sel);if(!sel)_qdy.sel='';
  box.setAttribute('data-open',sel?'1':'0');
  box.appendChild(_qdyListEl(all));box.appendChild(sel?_qdyPoEl(sel):_qdyE('div','qdy-po qdy-none',all.length?'Pick a PO, or scan it.':'No open PO has a garment dye.'));
  const l=box.querySelector?box.querySelector('.qdy-list'):null;if(l)l.scrollTop=at;
  const n=id&&document.getElementById(id);if(n&&n.focus){n.focus({preventScroll:true});if(pos!==null&&n.setSelectionRange)try{n.setSelectionRange(pos,pos);}catch(e){}}
}
function _qdyListEl(all){
  const L=_qdyE('div','qdy-list'),head=_qdyE('div','qdy-views');
  QDY_VIEWS.forEach(v=>{const n=all.filter(d=>_qdyIn(d,v[0])).length,on=_qdy.view===v[0],b=_qdyBtn((on?'✓ ':'')+v[1]+' '+n,()=>{_qdy.view=v[0];qdyPaint();},{act:'view-'+v[0]});b.className='qdy-view'+(on?' on':'');b.setAttribute('aria-pressed',on?'true':'false');head.appendChild(b);});
  head.appendChild(_qdyBtn('Refresh',_qdyRefresh,{act:'refresh',small:true,off:_qdy.busy}));L.appendChild(head);
  const rows=all.filter(d=>_qdyIn(d,_qdy.view));
  if(!rows.length)L.appendChild(_qdyE('p','qdy-mute',all.length?'Nothing here now.':'No open PO has a garment dye.'));
  rows.forEach(d=>{
    const b=_qdyBtn('',()=>qdyOpen(d.po.id),{act:'open-'+d.po.id});b.className='qdy-row'+(_qdy.sel===d.po.id?' on':'');b.id='qdy-r-'+d.po.id;
    b.appendChild(_qdyPic(d.po));
    b.appendChild(_qdyE('span','qdy-rt','',[_qdyE('b','',d.po.id),_qdyE('span','qdy-name',[d.po.code,d.po.name].filter(Boolean).join(' · ')),_qdyE('span','qdy-chips','',_qdyChips(d).concat(d.po.priority==='urgent'?_qdyChip('bad','Urgent'):null)),_qdyE('span','qdy-say',d.say)]));
    L.appendChild(b);
  });
  return L;
}
function qdyShow(id){qcdSetTab('dye');_qdy.view='all';qdyOpen(id);}   // from the PO page
function qdyOpen(id){if(_qdy.sel!==id)Object.assign(_qdy,{sel:id,form:null,said:''});qdyPaint();const p=document.querySelector&&document.querySelector('.qdy-po');if(p&&p.scrollIntoView&&typeof window.innerWidth==='number'&&window.innerWidth<1100)p.scrollIntoView();}
async function _qdyRefresh(){
  if(_qdy.busy)return;_qdy.busy=true;qdyPaint();
  try{const r=await Promise.all([phqcLoadPos(true),gplReload({})]);_qcd.pos=r[0];if(r[0].state==='error'||!r[1].ok)showToast('Could not read everything. Check the internet.',true);}catch(e){showToast('Could not refresh. Check the internet.',true);}
  _qdy.busy=false;qdyPaint();qcdPaintTabs();
}
function _qdyPoEl(d){
  const po=d.po,W=_qdyE('div','qdy-po');W.setAttribute('data-po',po.id);
  W.appendChild(_qdyE('div','qdy-top','',[_qdyBtn('← All POs',()=>{Object.assign(_qdy,{sel:'',form:null});qdyPaint();},{act:'back',small:true}),_qdyPic(po),
    _qdyE('div','qdy-tt','',[_qdyE('h2','qdy-h',po.id),_qdyE('p','qdy-name',[po.code,po.name].filter(Boolean).join(' · ')),_qdyE('span','qdy-chips','',_qdyChips(d))]),
    d.cutN?_qdyBtn('Open receiving',()=>qcdOpenPO(po.id),{act:'receiving',small:true}):null]));
  const ol=_qdyE('ol','qdy-steps');
  QCS_STEPS.forEach((t,i)=>{const n=i+1,st=n<d.step?'done':n===d.step?'now':'todo',li=_qdyE('li',st);li.appendChild(_qdyE('i','',st==='done'?'✓':String(n)));li.appendChild(_qdyE('span','',i===5?'At '+d.vendor:t));if(st==='now')li.setAttribute('aria-current','step');ol.appendChild(li);});
  W.appendChild(ol);
  const now=_qdyE('section','qdy-card qdy-now');now.appendChild(_qdyE('p','qdy-big',d.say));
  if(_qdy.said)now.appendChild(_qdyE('p','qdy-okay','✓ '+_qdy.said));
  _qdyNotes(d).forEach(t=>now.appendChild(_qdyE('p','qdy-mute',t)));
  if(_qdyCan()){const act=_qdyActs(d);if(act.length)now.appendChild(_qdyE('div','qdy-acts','',act));}
  else now.appendChild(_qdyE('p','qdy-mute','View only.'));
  W.appendChild(now);
  if(_qdy.form&&_qdy.form.po===po.id&&_qdyCan())W.appendChild(_qdyFormEl(d));
  if(d.cutN)W.appendChild(_qdyTable(d));
  if(d.step>=5&&(d.pass||d.homeN))W.appendChild(_qdyNextEl(d));
  const b=qdyBatchesEl(po,_qdyCan()&&!d.pass?bt=>{if(qcdOpenPO(po.id))qdyCountBatch(bt.id);}:null);if(b)W.appendChild(b);
  if(d.reps.some(g=>g.open)&&!d.pass)W.appendChild(_qdyRepairEl(d));
  W.appendChild(_qdyLogEl(d));
  return W;
}
function _qdyNotes(d){
  const t=[];
  if(d.step<=4&&d.lotdone===null&&d.wait.over)t.push(`The last good piece was stitched on ${_qdyDay(d.wait.from)}. The lot does not have to wait longer. QC decides.`);
  if(d.lotdone&&!d.pass)t.push(`${d.lotdone.byName} marked the lot complete with ${d.lotdone.have} of ${d.lotdone.want}: ${d.lotdone.why}`);
  if(d.pass)t.push(`${d.pass.id}, ${d.sent} pieces, sent ${_qdyDay(d.pass.ts)}${d.pass.expectedBack&&!d.over?', expected back '+_qcdDay(d.pass.expectedBack):''}`);
  if(d.unseen<0)t.push(`QC counted ${d.seen} back, but the gate pass says ${d.back}. Look at the returns on ${d.pass.id}.`);
  if(d.out&&d.shadeN)t.push(`Wrong shade, sent back: ${_qdyMap(d.shade)}. They stay on the same gate pass.`);
  if(d.miss)t.push(`${d.miss.byName} reported ${d.miss.qty} missing on ${_qcdDay(d.miss.day)}. Afnan, Ammar or Mustafa confirms it.`);
  if(d.lost)t.push(`Closed short: ${qcsLostText(qcsLost(d.po,_qdyPasses())).join('; ')||d.lost+' did not come back'}${vgpShortText(d.pass,'. The vendor side: ','')}.`);
  if(d.pass&&typeof _gpPendingFor==='function'&&_gpPendingFor('gp',d.pass.id))t.push('A change of '+d.pass.id+' waits for a manager.');
  const few=qcsFewer(d.po,_qdyPasses());if(few&&_qcdIsManager())t.push(`Fewer passed than on Shopify: ${few.passed} of ${few.ordered}, ${few.fewer} too few.`);
  return t;
}
const _qdyLateRoom=d=>{const o={};d.sizes.forEach(k=>{const n=(d.got[k]||0)-(d.on[k]||0);if(n>0)o[k]=n;});return o;};
function _qdyActs(d){
  const a=[],po=d.po,add=(t,go,o)=>a.push(_qdyBtn(t,go,o));
  if(d.step<=4){
    if(d.cutN)add('Count pieces from stitching',()=>qcdOpenPO(po.id),{act:'count',main:!d.wait.over});
    if(d.haveN&&!d.full&&!d.lotdone&&!d.before)add('Mark lot complete',()=>qdyOpenForm('lotdone'),{act:'lotdone',main:d.wait.over});
  }
  if(d.step===5&&vgpSeesMake(po,'dye'))add('Make gate pass for '+d.vendor,()=>window.vgpOpenMake(po.id,{q:Object.fromEntries(d.sizes.map(k=>[k,String(d.have[k]||0)])),onDone:p=>{_qdy.said=p.id+' is made';qdyPaint();qcdPaintTabs();}}),{act:'pass',main:true});
  if(d.pass&&(d.out||d.unseen>0))add('Count what came back',()=>qdyOpenForm('back'),{act:'back-in',main:true});
  if(d.pass&&(d.out||d.unseen>0))add('Print check sheet',b=>qdyPrintBack(d,b),{act:'print-back'});
  if(d.pass&&d.out&&!d.back&&!d.seen&&_qdyTot(_qdyLateRoom(d)))add('Add a late piece',()=>qdyOpenForm('late'),{act:'late'});
  if(d.pass&&d.out&&(d.back||d.seen||d.late)){
    if(!d.miss)add('Report missing',()=>qdyOpenForm('miss',{qty:String(d.out)}),{act:'miss'});
    if(_qcdIsManager())add('Close the pass short',()=>qdyOpenForm('close',{damaged:'',missing:String(d.out)}),{act:'close',main:!!d.miss});
  }
  if(d.here&&_qdyTot(d.afterMax)&&(d.routes.length||d.afterN)){const lb=d.labels.filter(b=>!b.linked);add(lb.length?'Count what stitching sent':'Count again',()=>qdyOpenForm('after',lb.length?Object.fromEntries(Object.entries(lb.reduce((o,b)=>{Object.keys(b.all).forEach(k=>{o[k]=(o[k]||0)+b.all[k];});return o;},{})).map(e=>['n-'+e[0],String(e[1])])):{},{stitchIds:lb.map(b=>b.id),key:lb.map(b=>b.id).join()}),{act:'after',main:!d.out});}
  if(d.afterN>d.readyN&&qcdCan('disposition-record'))add('Sort the pieces',()=>{qcdSetTab('disposition');window.qcOpen(po.fbKey||po.id);},{act:'sort',main:d.step===10});
  return a;
}
const _qdyTot=m=>Object.values(m||{}).reduce((a,n)=>a+n,0);
// Sizes across, one row for each count.
function _qdyTable(d){
  const rows=[['Cut',d.cut],['QC counted',d.got]];
  if(!d.pass){if(_qdyTot(d.repair))rows.push(['In repair',d.repair]);rows.push(['Can go now',d.have,1]);}
  else{rows.push(['On '+d.pass.id,d.on],['Back, good',d.good]);if(d.badN)rows.push(['Back, damaged',d.bad]);if(d.shadeN)rows.push(['Wrong shade, sent back',d.shade]);}
  if(d.homeN)rows.push(['Counted again',d.after,1],['Passed',d.ready]);
  const t=_qdyE('table','qdy-t'),h=_qdyE('tr','','',[_qdyE('th','','Pieces')].concat(d.sizes.map(k=>_qdyE('th','qdy-n',k)),_qdyE('th','qdy-n','Total')));t.appendChild(_qdyE('thead','','',[h]));
  t.appendChild(_qdyE('tbody','','',rows.map(r=>_qdyE('tr',r[2]?'qdy-strong':'','',[_qdyE('th','',r[0])].concat(d.sizes.map(k=>_qdyE('td','qdy-n'+(r[1][k]?'':' qdy-zero'),String(r[1][k]||0))),_qdyE('td','qdy-n qdy-sum',String(_qdyTot(r[1]))))))));
  return _qdyE('section','qdy-card','',[_qdyE('h3','qdy-h3','Pieces by size'),_qdyE('div','qdy-scroll','',[t])]);
}
/* Where the pieces go after the dye: to stitching for the labels, to a printer, or both, in any order. */
function _qdyNextEl(d){
  const S=_qdyE('section','qdy-card'),can=_qdyCan(),said=to=>d.routes.find(r=>r.to===to),line=(t,sub,btn)=>S.appendChild(_qdyE('div','qdy-line','',[_qdyE('div','','',[_qdyE('b','',t),_qdyE('span','qdy-mute',sub)]),btn||null]));
  S.appendChild(_qdyE('h3','qdy-h3','After the dye'));
  const send=(to,t)=>can&&d.homeN&&!said(to)?_qdyBtn(t,b=>_qdySave(b,{id:_qdyRouteId(d.po.id,to),what:'route',to},'Saved'),{act:'route-'+to,small:d.step!==8,main:d.step===8}):null;
  const lab=_qdyTot(d.labels.reduce((o,b)=>{o[b.id]=b.total;return o;},{}));
  line('Labels at stitching',said('labels')?`Given to stitching ${_qdyDay(said('labels').at)} by ${said('labels').byName}${lab?', '+lab+' sent back to QC':''}`:d.homeN?'Not given yet':'After the pieces are back',send('labels','Give to stitching'));
  d.jobs.forEach(j=>{
    const p=j.passes[j.passes.length-1],due=d.homeN&&vgpDue(d.po,j.kind,_qdyPasses());
    line(`${j.label} at ${j.vendor}`,p?`${p.id}, ${p.totalUnits} pieces, ${p.expectReturn?(p.returnedQty||0)+' back':'back'}`:j.before?vgpBeforeText(j.before):due?due.max+' can go':d.homeN?'After everything is back from '+d.vendor:'After the pieces are back',
      p?_qdyBtn('Open '+p.id,()=>qdyOpenPass(p.id),{small:true}):due&&vgpSeesMake(d.po,j.kind)&&can?_qdyBtn('Make gate pass',async()=>{if(!said(j.kind)){const r=await qcsSave(d.po.id,{id:_qdyRouteId(d.po.id,j.kind),what:'route',to:j.kind});if(!r.ok)return showToast('Not saved. '+r.error,true);_qdyIdDone(r.entry.id);}window.vgpOpenMake(d.po.id,{onDone:x=>{_qdy.said=x.id+' is made';qdyPaint();}});},{act:'route-'+j.kind,main:d.step===8,small:d.step!==8}):send(j.kind,'Goes here next'));
  });
  if(d.pass)line('Garment dye at '+d.vendor,`${d.pass.id}, ${d.back} of ${d.sent} back`,_qdyBtn('Open '+d.pass.id,()=>qdyOpenPass(d.pass.id),{small:true}));
  return S;
}
const _qdyIds={};
const _qdyRouteId=(po,to)=>_qdyIds[po+to]||(_qdyIds[po+to]=qcsNewId());   // one id for every press of the same button, until it is saved
const _qdyIdDone=id=>Object.keys(_qdyIds).forEach(k=>{if(_qdyIds[k]===id)delete _qdyIds[k];});
async function qdyOpenPass(id){await window.showPage('gatepass');if(typeof window.gpnOpen==='function')window.gpnOpen(id);}
function _qdyRepairEl(d){
  const S=_qdyE('section','qdy-card','',[_qdyE('h3','qdy-h3','Repairs before the dye')]);
  d.reps.filter(g=>g.open).forEach(g=>{
    const n=g.open-g.mended,id=_qdyRouteId(d.po.id,g.id+g.size+g.mended);
    S.appendChild(_qdyE('div','qdy-line','',[_qdyE('div','','',[_qdyE('b','',`Size ${g.size}, ${g.open} ${g.open===1?'piece':'pieces'}`),_qdyE('span','qdy-mute',[_qcbKind(g.kind),g.faults.map(f=>f.f).join(', '),g.round>1?'second repair':'',g.mended?g.mended+' repaired, in the lot':''].filter(Boolean).join(', '))]),
      n>0&&_qdyCan()?_qdyBtn(n===1?'Repaired, joins the lot':'All '+n+' repaired, join the lot',b=>_qdySave(b,{id,what:'mended',src:g.id,size:g.size,qty:n},'They are in the lot'),{small:true,act:'mended'}):null]));
  });
  return S;
}
// The log: who, when, what. Entries that were taken back stay, struck through.
const _QDY_SAYS={batch:'Counted a batch from stitching',lotdone:e=>`Lot complete with ${e.have} of ${e.want}: ${e.why}`,dyeback:e=>`Back from the dye: ${_qdyTot(e.good)} good${_qdyTot(e.bad)?', '+_qdyTot(e.bad)+' damaged'+(e.faults?' ('+e.faults.map(f=>f.f).join(', ')+')':''):''}${_qdyTot(e.shade)?', '+_qdyTot(e.shade)+' sent back for the shade':''}`,
  route:e=>e.to==='labels'?'Given to stitching for labels':'Goes to '+e.to+' next',after:e=>'Counted again: '+_qdyMap(e.sizes),late:e=>`${e.passId}: late piece added, ${e.from} before, ${e.to} now${e.asked?', asked by '+e.asked:''}`,miss:e=>`${e.qty} reported missing on ${e.passId}`,mended:e=>`Repaired, in the lot: ${e.size} ${e.qty}`,again:e=>`Second repair: ${e.size} ${e.qty}`,undo:e=>'Taken back: '+(e.why||'')};
const _qdySays=e=>{const s=_QDY_SAYS[e.what];return typeof s==='function'?s(e):s||e.what;};
function _qdyLogEl(d){
  const S=_qdyE('section','qdy-card','',[_qdyE('h3','qdy-h3','What was done')]),l=(Array.isArray(d.po.qcLog)?d.po.qcLog:[]).filter(e=>e&&e.id),gone=new Set(l.filter(e=>e.what==='undo').map(e=>e.undo)),pl=d.pass&&Array.isArray(d.pass.log)?d.pass.log:[];
  const all=l.map(e=>({at:e.at,who:e.byName||e.by,t:_qdySays(e),off:gone.has(e.id),e:!gone.has(e.id)&&!['undo','late','batch'].includes(e.what)?e:null}))
    .concat(pl.filter(x=>(x.changes||[]).some(c=>c.f==='items')&&!l.some(e=>e.what==='late'&&Math.abs(e.at-x.at)<120000)).map(x=>({at:x.at,who:x.byName||x.by,t:`${d.pass.id} changed: ${x.changes.filter(c=>c.f==='items').map(c=>c.from+' before, '+c.to+' now').join()}`})));
  if(!all.length)S.appendChild(_qdyE('p','qdy-mute','Nothing yet.'));
  all.sort((a,b)=>b.at-a.at).forEach(x=>S.appendChild(_qdyE('div','qdy-line'+(x.off?' qdy-off':''),'',[_qdyE('div','','',[_qdyE('span','qdy-lt',x.t),_qdyE('span','qdy-mute',`${x.who||''} ${_qdyDay(x.at)}${x.off?', taken back':''}`)]),x.e&&_qdyCan()?_qdyBtn('Take back',()=>qdyOpenForm('undo',{},{key:x.e.id,undo:x.e.id,says:_qdySays(x.e)}),{small:true}):null])));
  return S;
}

/* ── the forms ── */
const _QDY_TITLE={lotdone:'Mark lot complete',back:'Count what came back',late:'Add a late piece',miss:'Report missing pieces',close:'Close the gate pass short',after:'Count again',undo:'Take back'};
const _qdyNum=t=>{t=String(t==null?'':t).trim();return t===''?0:/^\d{1,6}$/.test(t)?Number(t):NaN;};
// The boxes n-<size> (or a prefix of its own) as {S:n}, or null when one is not a whole number.
function _qdyRead(f,pre,sizes){const o={};for(const k of sizes){const n=_qdyNum(f.v[pre+k]);if(n!==n)return null;if(n)o[k]=n;}return o;}
function _qdyFormEl(d){
  const f=_qdy.form,F=_qdyE('form','qdy-card qdy-form');F.setAttribute('aria-label',_QDY_TITLE[f.kind]);F.addEventListener('submit',ev=>{ev.preventDefault();});
  F.appendChild(_qdyE('h3','qdy-h3',_QDY_TITLE[f.kind]));
  const sum=_qdyE('p','qdy-total','');sum.setAttribute('role','status');
  const said=()=>{const w=_qdySum(d,f);sum.textContent=w.text;sum.className='qdy-total'+(w.bad?' qdy-badt':'');};
  const input=(key,label,num,o)=>{
    const i=document.createElement('input');i.id='qdy-i-'+key;i.className='qdy-in'+(num?' qdy-num':'');i.type='text';if(num)i.inputMode='numeric';i.autocomplete='off';i.value=f.v[key]||'';i.setAttribute('aria-label',label);if(o&&o.list)i.setAttribute('list',o.list);if(o&&o.ph)i.placeholder=o.ph;
    i.addEventListener('input',()=>{f.v[key]=i.value;_qdyKeep(f);said();});
    i.addEventListener('keydown',ev=>{if(ev.key!=='Enter')return;ev.preventDefault();const l=[...F.querySelectorAll('input')],n=l[l.indexOf(i)+1];if(n){n.focus();if(n.select)n.select();}else save.focus();});
    return i;
  };
  const field=(key,label,num,o)=>F.appendChild(_qdyE('label','qdy-field','',[_qdyE('span','',label),input(key,label,num,o)]));
  const grid=rows=>{
    const sizes=rows.sizes,t=_qdyE('table','qdy-t'),head=_qdyE('tr','','',[_qdyE('th','','')].concat(sizes.map(k=>_qdyE('th','qdy-n',k))));t.appendChild(_qdyE('thead','','',[head]));
    t.appendChild(_qdyE('tbody','','',rows.list.map(r=>_qdyE('tr','','',[_qdyE('th','',r[0])].concat(sizes.map(k=>r[1]?_qdyE('td','qdy-n','',[input(r[1]+k,r[0]+', size '+k,true)]):_qdyE('td','qdy-n',String(r[2][k]||0))))))));
    F.appendChild(_qdyE('div','qdy-scroll','',[t]));
  };
  if(f.kind==='lotdone'){F.appendChild(_qdyE('p','',`QC has ${d.haveN} of ${d.want}${d.boxN?', '+d.boxN+' are B-stock':''}. ${d.short} will not go. The garment dye has one gate pass for the whole PO.`));field('why','Why does it go without them?');}
  if(f.kind==='back'){
    const can={};d.sizes.forEach(k=>{const n=(d.on[k]||0)-(d.good[k]||0)-(d.bad[k]||0);if(n>0)can[k]=n;});
    if(d.unseen>0)F.appendChild(_qdyE('p','qdy-mute',`${d.unseen} pieces are written as back on ${d.pass.id} already. They are only counted here, not twice.`));
    grid({sizes:qcsSizes(can),list:[['Still to come',null,can],['Good','g-'],['Damaged','b-'],['Wrong shade, send back','s-']]});
    field('fault','What is wrong with the damaged ones? (if any)',false,{list:'qdy-faults'});
    const dl=document.createElement('datalist');dl.id='qdy-faults';qcbFaultLabels(_qcd.pos.rows,typeof allBstockItems!=='undefined'?allBstockItems:[]).slice(0,60).forEach(n=>{const o=document.createElement('option');o.value=n;dl.appendChild(o);});F.appendChild(dl);
  }
  if(f.kind==='late'){const room=_qdyLateRoom(d);F.appendChild(_qdyE('p','',`They go on ${d.pass.id}, the same gate pass. ${gpeIsManager(_qcdWho())?'':'A manager has to say yes: this sends the request.'}`));grid({sizes:qcsSizes(room),list:[['Not on the pass',null,room],['Add now','n-']]});}
  if(f.kind==='miss'){F.appendChild(_qdyE('p','',`${d.out} did not come back on ${d.pass.id}. Afnan, Ammar and Mustafa are told, one of them confirms it.`));field('qty','Missing pieces',true);}
  if(f.kind==='close'){F.appendChild(_qdyE('p','',`${d.out} did not come back on ${d.pass.id}. After this nobody waits for them.`));field('damaged','Damaged at '+d.vendor,true);field('missing','Missing',true);field('why','Why?');}
  if(f.kind==='after'){if((f.stitchIds||[]).length)F.appendChild(_qdyE('p','qdy-mute','The boxes hold what stitching sent. Change them to what you count.'));grid({sizes:qcsSizes(d.afterMax),list:[['Not counted again yet',null,d.afterMax],['Counted now','n-']]});}
  if(f.kind==='undo'){F.appendChild(_qdyE('p','',f.says));field('why','Why?');}
  if(f.kept)F.appendChild(_qdyE('p','qdy-mute','These numbers were typed before and are not saved yet.'));
  F.appendChild(sum);
  const msg=_qdyE('p','qdy-err',f.msg);msg.id='qdy-msg';msg.setAttribute('role','alert');F.appendChild(msg);
  const save=_qdyBtn(f.kind==='late'&&!gpeIsManager(_qcdWho())?'Ask a manager':'Save',b=>qdyFormSave(b),{main:true,act:'save',off:_qdy.busy});
  F.appendChild(_qdyE('div','qdy-acts','',[save,_qdyBtn('Cancel',()=>_qdyCloseForm(true),{act:'cancel'})]));said();
  return F;
}
// The line under the boxes: what they add up to.
function _qdySum(d,f){
  const no={text:'Use whole numbers only.',bad:true},p=n=>n+(n===1?' piece':' pieces');
  if(f.kind==='back'){const g=_qdyRead(f,'g-',d.sizes),b=_qdyRead(f,'b-',d.sizes),s=_qdyRead(f,'s-',d.sizes);if(!g||!b||!s)return no;const n=_qdyTot(g)+_qdyTot(b),left=d.sent-d.seen-n;return{text:`${p(n)} back${_qdyTot(s)?', '+_qdyTot(s)+' sent back for the shade':''}. ${left} still at ${d.vendor}.`,bad:left<0};}
  if(f.kind==='late'||f.kind==='after'){const m=_qdyRead(f,'n-',d.sizes);if(!m)return no;return{text:f.kind==='late'?`${d.pass.id}: ${d.sent} now, ${d.sent+_qdyTot(m)} after.`:p(_qdyTot(m))+' counted.'};}
  return{text:''};
}
function _qdyEntry(d,f){   // the entry, or a text that says what is wrong
  const e={id:f.id},no='Use whole numbers only.';
  if(f.kind==='lotdone')return Object.assign(e,{what:'lotdone',have:d.haveN,want:d.want,why:f.v.why||''});
  if(f.kind==='undo')return Object.assign(e,{what:'undo',undo:f.undo,why:f.v.why||''});
  if(f.kind==='miss'){const n=_qdyNum(f.v.qty);return n!==n?no:Object.assign(e,{what:'miss',passId:d.pass.id,qty:n});}
  if(f.kind==='after'){const m=_qdyRead(f,'n-',d.sizes);return!m?no:Object.assign(e,{what:'after',sizes:m,stitchIds:f.stitchIds||[]});}
  const g=_qdyRead(f,'g-',d.sizes),b=_qdyRead(f,'b-',d.sizes),s=_qdyRead(f,'s-',d.sizes);if(!g||!b||!s)return no;
  const n=_qdyTot(b);let w=qcbFaultWord(f.v.fault);if(n&&!w)return'Write what is wrong with the damaged pieces.';
  if(n){   // one list of labels for the whole department (js/qc-bstock.js): the same word in another spelling is used as it is, a near one is asked about once
    const N=qcbFaultNear(w,qcbFaultLabels(_qcd.pos.rows,typeof allBstockItems!=='undefined'?allBstockItems:[]));
    if(N.same)w=N.same;else if(N.near.length&&f.asked!==w){f.asked=w;return`Did you mean ${N.near.join(' or ')}? Change the word, or press Save again to keep "${w}".`;}
  }
  return Object.assign(e,{what:'dyeback',passId:d.pass.id,good:g,bad:b,shade:s},n?{faults:[{f:w,n}]}:{});
}
async function qdyFormSave(btn){
  const f=_qdy.form,row=f&&_qdyRows().find(p=>(p.id||p.fbKey)===f.po);if(!f||!row||_qdy.busy)return{ok:false,code:'busy'};
  const d=_qdyOf(row),stop=t=>{f.msg=t;const m=document.getElementById('qdy-msg');if(m)m.textContent=t;return{ok:false,code:'invalid',error:t};};
  let go;
  if(f.kind==='late'){const m=_qdyRead(f,'n-',d.sizes);if(!m)return stop('Use whole numbers only.');go=()=>qcsAddLate(f.po,d.pass,m,'Late piece',f.id);}
  else if(f.kind==='close'){const why=String(f.v.why||'').trim();if(why.length<3)return stop('Write why, at least 3 letters.');go=()=>window.gpCloseShort(d.pass.id,why,{damaged:f.v.damaged,missing:f.v.missing});}
  else{const e=_qdyEntry(d,f);if(typeof e==='string')return stop(e);go=()=>f.kind==='back'?qcsSaveBack(f.po,e):qcsSave(f.po,e);}
  f.msg='';_qdy.busy=true;if(btn){btn.disabled=true;btn.textContent='Saving';}
  let r;try{r=await go();}catch(x){r={ok:false,error:String(x&&x.message||x)};}
  _qdy.busy=false;
  if(!r.ok){if(btn){btn.disabled=false;btn.textContent='Save';}f.msg='Not saved. '+(r.error||'');qdyPaint();return r;}
  _qdyKeep(f,true);if(_qdy.form===f)_qdy.form=null;
  _qdy.said=r.asked?'The managers are asked':f.kind==='undo'?'Taken back':'Saved';
  if(f.kind==='miss'&&!r.already)_gpeNotify(PHQC_BELL_MANAGERS.slice(),{type:'info',title:`${f.po}: ${r.entry.qty} pieces missing from ${d.vendor}`,message:`${session.name} counted what came back on ${d.pass.id}: ${r.entry.qty} are missing. Open QC Department, Garment dye, and close the pass short.`,relatedTo:f.po,actionUrl:'qc-dept'});
  qdyPaint();qcdPaintTabs();return r;
}
// A button that saves one entry with nothing to type.
async function _qdySave(btn,e,said){
  if(_qdy.busy)return;_qdy.busy=true;btn.disabled=true;const r=await qcsSave(_qdy.sel,e);_qdy.busy=false;
  if(r.ok){_qdy.said=said;_qdyIdDone(e.id);}else showToast('Not saved. '+r.error,true);qdyPaint();qcdPaintTabs();return r;
}
/* Called by qcdLiveRepaint: false = somebody is typing here, try again later. A form keeps its numbers in _qdy.form, so only a box with the cursor in it stops the drawing. */
function qdyLive(){const b=document.getElementById('qdy');if(b&&_qcdFocused(b))return false;qdyPaint();return true;}

/* ── the stitching batches: on the PO page (js/qc-dept.js) and in the tab ── */
function qdyBatchesEl(po,count){
  const h=qcsHandover(po),l=qcsBatches(po);if(!l.length)return null;
  const S=_qdyE('section','qdy-card qdy-batches','',[_qdyE('h3','qdy-h3','From stitching'),_qdyE('p','',`Stitching sent ${h.sent}, ${h.damaged} damaged. QC counted ${h.counted}.${h.short?` ${h.short} short.`:''}`)]);
  l.slice().reverse().forEach(b=>{
    const t=b.linked?b.diff===null?'Counted before':b.diff?`Counted ${_qdyTot(b.counted)}, ${b.diff>0?b.diff+' more':-b.diff+' fewer'} than stitching said (${Object.keys(b.sizes).map(k=>k+' '+(b.sizes[k]>0?'+':'')+b.sizes[k]).join(', ')})`:`Counted ${_qdyTot(b.counted)}, the same`:'Not counted yet';
    S.appendChild(_qdyE('div','qdy-line','',[_qdyE('div','','',[_qdyE('b','',`${b.sent} good${b.damaged?', '+b.damaged+' damaged':''}`),_qdyE('span','qdy-mute',`${_qdyMap(b.good)}${b.damaged?'. Damaged: '+_qdyMap(b.bad):''}. ${b.by} ${_qdyDay(b.at)}`),_qdyChip(!b.linked?'wait':b.diff?'bad':'ok',t)]),
      _qdyE('div','qdy-acts','',[!b.linked&&count?_qdyBtn('Count this batch',()=>count(b),{main:true,small:true,act:'batch-'+b.id}):null,_qdyBtn('Print check sheet',x=>qdyPrint(po,'batch',b,x),{small:true,act:'print-'+b.id})])]));
  });
  return S;
}
/* "Count this batch": the receive sheet of the PO page with one box for each size, filled with what stitching said (good and damaged: QC decides what becomes of the damaged ones). */
function qdyCountBatch(id){
  if(!_qdyCan())return false;const po=_qcdPoOf(_qcd.detail),b=po&&qcsBatches(po).find(x=>x.id===id);if(!b||b.linked)return false;
  const cut=qcsSizes(po.cutQty,b.all).filter(k=>(po.cutQty||{})[k]||b.all[k]),f=_qdyForm(_qcd.detail,'batch',Object.fromEntries(cut.map(k=>['n-'+k,String(b.all[k]||0)])),{key:id});
  if(qcsV1()&&!f.v.bn){const had=cut.filter(k=>b.all[k]);f.v.bn=String(had.length);had.forEach((k,i)=>Object.assign(f.v,{['b-'+i]:'',['z-'+i]:k,['q-'+i]:f.v['n-'+k]}));}   // one line for each bundle, first one for each size
  _qcdUi.dlg=null;_phqcDlg=null;_qcdUi.sheet={batch:b,sizes:cut,f,bundle:'',size:'',pcs:'',note:'',msg:''};_qcdRepaintDetail();return true;
}
function qdySheetEl(d){
  const S=_qcdUi.sheet,f=S.f,sh=_qdyE('div','qcd-sheet grvy-studio');sh.id='qcd-sheet';sh.setAttribute('role','dialog');sh.setAttribute('aria-label','Count a batch from stitching');
  sh.appendChild(_qdyE('div','qcd-sh-title','Count this batch'));sh.appendChild(_qdyE('p','qdy-mute',`Stitching sent ${S.batch.sent}, ${S.batch.damaged} damaged. The boxes hold both. Change them to what you count.`));
  const diff=_qdyE('p','qdy-total','');diff.setAttribute('role','status');const say=()=>{const m=_qdyRead(f,'n-',S.sizes);if(!m){diff.textContent='Use whole numbers only.';return;}const n=_qdyTot(m),x=n-S.batch.total;diff.textContent=`${n} counted. ${x?`${Math.abs(x)} ${x>0?'more':'fewer'} than stitching said. It can still be saved.`:'The same as stitching said.'}`;};
  const t=_qdyE('table','qdy-t'),ins=[];t.appendChild(_qdyE('thead','','',[_qdyE('tr','','',[_qdyE('th','','')].concat(S.sizes.map(k=>_qdyE('th','qdy-n',k))))]));
  const many=qcsV1();
  const row=(l,m)=>_qdyE('tr','','',[_qdyE('th','',l)].concat(S.sizes.map(k=>_qdyE('td','qdy-n',String(m[k]||0)))));
  const cells=many?[]:S.sizes.map(k=>{const i=document.createElement('input');i.className='qdy-in qdy-num';i.id='qdy-b-'+k;i.type='text';i.inputMode='numeric';i.autocomplete='off';i.value=f.v['n-'+k]||'';i.setAttribute('aria-label','Counted, size '+k);ins.push(i);
    i.addEventListener('input',()=>{f.v['n-'+k]=i.value;_qdyKeep(f);say();});i.addEventListener('keydown',ev=>{if(ev.key!=='Enter')return;ev.preventDefault();const n=ins[ins.indexOf(i)+1];if(n){n.focus();n.select();}else sv.focus();});return _qdyE('td','qdy-n','',[i]);});
  t.appendChild(_qdyE('tbody','','',[row('Good',S.batch.good),S.batch.damaged?row('Damaged',S.batch.bad):null,many?null:_qdyE('tr','','',[_qdyE('th','','QC counts')].concat(cells))]));
  sh.appendChild(_qdyE('div','qdy-scroll','',[t]));if(many)sh.appendChild(_qdyBundlesEl(S,say));sh.appendChild(diff);
  const msg=_qdyE('div','qcd-msg'+(S.msg?' qcd-msg-err':''),S.msg);msg.id='qcd-rs-msg';msg.setAttribute('role','alert');sh.appendChild(msg);
  const sv=_qdyBtn('Save count',b=>qdyBatchSave(b),{main:true,act:'batch-save'});sh.appendChild(_qdyE('div','qdy-acts','',[sv,_qdyBtn('Cancel',()=>{_qdyKeep(f,true);qcdSheetClose();},{act:'batch-cancel'})]));say();
  return _qdyE('div','qcd-sheetwrap','',[sh]);
}
/* QC flow v1 takes a count by bundle (js/qc-flow.js qcfLotBundlesOk), and stitching writes only sizes: so the person writes the number that is on each bundle. The pieces for each size are the sum of its lines. */
function _qdyBundles(S){const o=[];for(let i=0;i<Number(S.f.v.bn);i++){const n=_qdyNum(S.f.v['q-'+i]),id=String(S.f.v['b-'+i]||'').trim();if(n||id||n!==n)o.push({id,size:S.f.v['z-'+i],qty:n});}return o;}
function _qdyBundleSum(S){const m={};_qdyBundles(S).forEach(b=>{m[b.size]=(m[b.size]||0)+b.qty;});S.sizes.forEach(k=>{S.f.v['n-'+k]=String(m[k]===undefined?0:m[k]);});}
function _qdyBundlesEl(S,say){
  const f=S.f,box=_qdyE('div','qdy-bundles','',[_qdyE('h3','qdy-h3','What you count, bundle by bundle')]);
  const field=(i,k,label,num)=>{const e=document.createElement('input');e.className='qdy-in'+(num?' qdy-num':'');e.id='qdy-b'+k+'-'+i;e.type='text';if(num)e.inputMode='numeric';e.autocomplete='off';e.value=f.v[k+'-'+i]||'';e.addEventListener('input',()=>{f.v[k+'-'+i]=e.value;_qdyBundleSum(S);_qdyKeep(f);say();});return _qdyE('label','','',[_qdyE('span','qdy-mute',label),e]);};
  for(let i=0;i<Number(f.v.bn);i++){
    const z=document.createElement('select');z.className='qdy-in';z.id='qdy-bz-'+i;const now=f.v['z-'+i];   // the chosen size is the first option, as _qcdDirty wants it
    [now].concat(S.sizes.filter(k=>k!==now)).forEach(k=>{const o=_qdyE('option','',k);o.value=k;z.appendChild(o);});
    z.addEventListener('change',()=>{f.v['z-'+i]=z.value;z.insertBefore(z.options[z.selectedIndex],z.firstChild);z.selectedIndex=0;_qdyBundleSum(S);_qdyKeep(f);say();});
    box.appendChild(_qdyE('div','qdy-bline','',[field(i,'b','Bundle number'),_qdyE('label','','',[_qdyE('span','qdy-mute','Size'),z]),field(i,'q','Pieces',true)]));
  }
  box.appendChild(_qdyBtn('Another bundle',()=>{const n=Number(f.v.bn);if(n>=60)return;Object.assign(f.v,{bn:String(n+1),['b-'+n]:'',['z-'+n]:S.sizes[0],['q-'+n]:''});_qdyKeep(f);_qcdRepaintDetail();},{small:true,act:'batch-more'}));
  _qdyBundleSum(S);return box;
}
async function qdyBatchSave(btn){
  const S=_qcdUi.sheet,id=_qcd.detail,key='lot:'+id;if(!_qdyCan()||!S||!S.batch||_qcd.busy[key])return{ok:false,code:'busy'};
  const say=t=>{S.msg=t;const m=document.getElementById('qcd-rs-msg');if(m){m.textContent=t;m.className='qcd-msg qcd-msg-err';}return{ok:false,code:'invalid',error:t};},sizes=_qdyRead(S.f,'n-',S.sizes);
  if(!sizes)return say('Use whole numbers only.');if(!_qdyTot(sizes))return say('Write the pieces you counted.');
  const d=_qcdDetailData(id);if(!d||!d.po)return say('This PO is not loaded.');
  const bundles=qcsV1()?_qdyBundles(S):null,bad=bundles&&bundles.find(b=>!b.id||!b.qty);if(bad)return say(bad.id?`Bundle ${bad.id}: write its pieces.`:`Write the bundle number of the ${bad.qty} pieces, size ${bad.size}.`);
  const pin=await qcsPin();if(pin===null)return say('Not saved. '+_QCS_NOPIN);
  _qcd.busy[key]=true;btn.disabled=true;btn.textContent='Saving';
  const m=/^QF-(\d+)-(\w{4})$/.exec(S.f.id);   // the receipt gets the time and letters of the form, kept with its numbers: pressing again finds the same receipt
  if(pin&&!S.at)S.at=Date.now();   // the PIN stamp may not be newer than the receipt
  if(!S.at||Date.now()-S.at>240000)S.at=pin?Date.now():Math.abs(Date.now()-Number(m[1]))<240000?Number(m[1]):Date.now();   // the rules refuse a time older than 5 minutes; the batch itself is counted once in any case
  let r;try{r=await phQcAddLot(id,bundles?{sizes,bundles}:{sizes},{expectedRev:d.recon&&typeof d.recon.rev==='number'?d.recon.rev:0,now:S.at,rand:m[2],pin,batch:{id:S.f.id,stitchIds:[S.batch.id]}});}catch(e){r={ok:false,error:String(e&&e.message||e)};}
  delete _qcd.busy[key];
  if(!r.ok){btn.disabled=false;btn.textContent='Save count';say('Not saved. '+r.error);if(r.code==='stale')_qcdReloadQc();if(r.code==='pin'){qcsPinForget();S.at=0;}return r;}
  _qdyKeep(S.f,true);_qcdUi.sheet=null;showToast(r.already?'Saved already.':`Counted ${_qdyTot(sizes)} on ${id}.`);await _qcdAfterSave();_qcdRepaintDetail();return r;
}

/* ── the check sheet ── */
async function qdyPrint(po,kind,x,btn){
  if(btn)btn.disabled=true;
  try{return await window.printDocument({type:'qc-check',filename:`check-${po.id}-${kind==='back'?x.id:'batch'}.pdf`,data:qcsSheet(po,kind,x,{faults:qcbFaultTop(_qcd.pos&&_qcd.pos.rows||[],typeof allBstockItems!=='undefined'?allBstockItems:[],5),barcode:_bscBars(po.id),sentOn:_qdyDay(kind==='back'?x.ts:x.at),printedAt:_qcdStamp(Date.now()),by:session.name})});}
  catch(e){showToast('The sheet could not be printed: '+(e&&e.message||e),true);return false;}
  finally{if(btn)btn.disabled=false;}
}
const qdyPrintBack=(d,btn)=>qdyPrint(d.po,'back',d.pass,btn);

/* ── the scan box, above every view of the department (js/scan-box.js) ── */
function qdyScanEl(){
  const W=_qdyE('div','qdy-scan grvy-studio'),i=document.createElement('input');i.id='qdy-scan';i.type='text';i.className='qdy-in';i.autocomplete='off';i.placeholder='Scan or type a PO number';i.setAttribute('aria-label','Scan or type a PO number');i.value=_qdy.scan;
  const say=_qdyE('span','qdy-mute',_qdy.scanSay);say.id='qdy-scan-say';say.setAttribute('role','status');
  const box=scbBox({id:'qdy-scan',get:()=>_qdy.scan,set:v=>{_qdy.scan=v;},on:()=>currentPage==='qc-dept',go:()=>{const t=scbNormalise(_qdy.scan);_qdy.scan='';i.value='';_qdy.scanSay=t?qdyScan(t):'';say.textContent=_qdy.scanSay;}});
  i.addEventListener('input',()=>box.input(i));i.addEventListener('keydown',ev=>box.key(ev,i));i.addEventListener('blur',()=>box.cancel());
  W.appendChild(i);W.appendChild(say);return W;
}
/* A PO number (or the number of a gate pass of a PO) opens the PO in the view that is open: its dye, its sorting, its barcodes, else receiving. Gives back the line to show ('' = opened). */
function qdyScan(t){
  const code=String(t).trim().toUpperCase(),all=[].concat(_qcd.pos&&_qcd.pos.rows||[],typeof allPOs!=='undefined'&&Array.isArray(allPOs)?allPOs:[]),gp=/^GP-\d+$/.test(code)?_qdyPasses().find(p=>p&&p.id===code):null;
  const id=gp?gp.poId||'':/^\d{1,6}$/.test(code)?'PO-'+code.padStart(3,'0'):code,po=all.find(p=>p&&String(p.id||p.fbKey).toUpperCase()===id);
  if(!po)return code+(gp?' has no PO.':' was not found.');
  const tab=_qcd.tab,key=po.fbKey||po.id;
  if(tab==='dye'&&qcsIsDye(po)&&_qdyRows().includes(po)){if(!_qdyIn(_qdyOf(po),_qdy.view))_qdy.view='all';qdyOpen(po.id);return'';}
  if(tab==='disposition'&&_qcd.detail===''&&_qcOpenPOs().some(p=>(p.fbKey||p.id)===key)){window.qcOpen(key);return'';}
  if(tab==='barcode'&&_qcd.detail===''&&_bcOpenPOs().some(p=>(p.fbKey||p.id)===key)){window.bcOpen(key);return'';}
  if(po.flow!==2)return po.id+' is an older PO. It is in the tab Older POs.';
  if(!po.cutAt)return po.id+' is not cut yet.';
  return qcdOpenPO(po.id)?'':po.id+' could not be opened.';
}
