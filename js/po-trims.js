/* js/po-trims.js: Trims for POs, the Store's screen (pages po-issue-list and po-issue-detail). Prefix: trp. The rules are in js/po-trims-core.js, the reads and saves in js/po-trims-save.js,
   the look in css/po-trims.css. trpRender(page, box) draws it: a scan box, four lists (To prepare, Ready, Given, To buy) and one PO with its bags. What is typed is kept in _trp until it is saved. docs/claude/po-trims.md */
const _trp={tab:'prepare',open:null,q:'',msg:null,saving:false,busy:false,line:null,back:false,typed:{},list:{},old:null,top:0,turn:0,soft:{}};
const TRP_TABS=Object.freeze({prepare:'To prepare',ready:'Ready',given:'Given',buy:'To buy'});

/* ── small parts ── */
const _trpRoot=()=>document.getElementById('trp-body');
const _trpBtn=(cls,act,text,data)=>`<button type="button" class="trp-btn ${cls}" data-do="${act}"${Object.entries(data||{}).map(([k,v])=>` data-${k}="${_ilEsc(v)}"`).join('')}${_trp.saving?' disabled':''}>${text}</button>`;
const _trpTag=(kind,text)=>`<span class="trp-tag ${kind}">${_ilEsc(text)}</span>`;
const _trpNote=(kind,html)=>`<div class="trp-note ${kind}">${html}</div>`;
const _trpItems=n=>n+(n===1?' item':' items');
const _trpDay=d=>{const m=/^(\d{4})-(\d\d)-(\d\d)/.exec(d||'');return m?m[3]+'/'+m[2]+'/'+m[1]:'';};
const _trpWhen=ms=>new Date(ms).toLocaleString('en-GB',{timeZone:'Asia/Karachi',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const _trpPic=(po,w)=>{const s=_plibImg(po.imgFront,w||160);return`<span class="trp-pic">${s?`<img src="${_ilEsc(s)}" alt="" loading="lazy">`:''}</span>`;};
const _trpIn1=(id,label,more)=>`<label class="trp-box"><span>${_ilEsc(label)}</span><input class="trp-in" id="${_ilEsc(id)}" value="${_ilEsc(_trp.typed[id]||'')}" autocomplete="off" ${more||''}></label>`;
const _trpNum=v=>{const s=String(v||'').trim().replace(',','.');return s===''?0:/^\d+(\.\d+)?$/.test(s)?Number(s):NaN;};
// How much of a line the shelf has now, and what stays short.
function _trpStock(l,po){
  const it=_findItem(l.itemCode),c=JSON.parse(JSON.stringify([it||{},l])),can=it?trpTake(c[0],c[1],po):0;
  return{it,can,short:_trpN(trpGap(l).more-can)};
}
/* The request of the PO on the screen. Not counted yet, or counted from other pieces: what it will be, for who only looks (who may change gets it saved: _trpFresh). */
function _trpReqNow(po){
  const q=trpReq(po.id),tpl=trpTpl(po.code);
  if(!trpDue(q,po,tpl))return q;
  let n=0;return Object.assign({id:'PIR-'+po.id,poId:po.id},q,trpCount(q,po,trpTrimsOf(q,po,tpl),_findItem,()=>'new'+n++),{preview:true});
}

/* ── the lists ── */
function _trpTags(r){
  const po=r.po,h=trpOpts().high(po),t=[];                                              // one red tag, never two
  if(r.stop)t.push(_trpTag('bad','Stitching stopped: trims missing'));
  else if(r.urgent)t.push(_trpTag('bad',r.state==='list'?'Urgent: no trims list':r.state==='count'?'Urgent: live, not counted':r.bag==='labels'?'Urgent: labels, sent to garment dye':'Urgent: live, not ready'));
  t.push(trpOff(po)?_trpTag('warn','Cancelled'):_trpTag('',r.live?'Live':'Draft'));
  if(h<2&&!(t.length>1&&!h))t.push(_trpTag(h?'warn':'bad',h?'High priority PO':'Urgent PO'));
  if(trpDye(po)&&r.lines.length)t.push(_trpTag('',TRP_BAGS[r.bag]));
  return t.join('');
}
function _trpSays(r){
  const back=r.over?_trpItems(r.over)+' to put back':'';
  if(r.state==='list'||r.state==='count')return[r.state==='list'?'Make the trims list':'Open it to count the trims',back].filter(Boolean).join(', ');
  if(r.state==='back')return'Put its trims back';
  if(r.state==='given')return'Given '+_trpWhen(r.given.at)+' by '+r.given.byName;
  if(r.state==='ready')return r.live?'Give it to stitching':'Bag is ready. Waits for the cut';
  const S=r.lines.map(l=>_trpStock(l,r.po)),n=S.filter(s=>s.can>0).length,b=S.filter(s=>s.short>0).length,t=[n?_trpItems(n)+' to set aside':'',back,b?'buy '+_trpItems(b):''].filter(Boolean).join(', ');
  return t?t[0].toUpperCase()+t.slice(1):r.given?'All given. Now stitching presses “Work goes on”':'Give the bag to stitching. Then they press “Work goes on”';
}
function _trpRow(r){
  const po=r.po,new1=r.live&&_trpSoft(po.id);
  return`<li class="trp-row${r.urgent?' urgent':''}${new1?' trp-new':''}">${_trpPic(po)}<span class="trp-id"><button type="button" class="trp-no" data-do="open" data-po="${_ilEsc(po.id)}">${_ilEsc(po.id)}</button><span class="trp-tags">${_trpTags(r)}</span></span>
    <span class="trp-name"><b>${_ilEsc(po.name||'')}</b><span class="trp-mute">${_ilEsc([po.code,po.colour].filter(Boolean).join(' · '))}</span></span>
    <span class="trp-name"><b>${_ilEsc(_trpSays(r))}</b><span class="trp-mute">${_trpPcs(po)} pieces${po.dueDate?', due '+_trpDay(po.dueDate):''}</span></span>${_trpBtn(r.urgent?'key':'','open','Open',{po:po.id})}</li>`;
}
const _trpPcs=po=>trpCut(po)?_trpSum(po.cutQty):parseInt(po.qty)||0;
/* One soft movement for a PO that went live, once for each person and PO. */
function _trpSoft(id){
  const k='trpSeen:'+session.u,now=Date.now();
  if(_trp.soft[id])return now-_trp.soft[id]<1500;
  let l=[];try{l=JSON.parse(localStorage.getItem(k)||'[]');}catch(e){}
  if(l.includes(id)){_trp.soft[id]=1;return false;}
  _trp.soft[id]=now;try{localStorage.setItem(k,JSON.stringify([id].concat(l).slice(0,400)));}catch(e){}
  return true;
}
const _trpFits=(q,...t)=>t.join(' ').toLowerCase().includes(q);
function _trpLists(){
  const L=trpList(),q=_trp.q.trim().toLowerCase(),buy=trpBuy(L.prepare,_findItem),n={prepare:L.prepare.length,ready:L.ready.length,given:L.given.length,buy:buy.length},t=_trp.tab;
  const tabs=Object.keys(TRP_TABS).map(k=>`<button type="button" class="trp-tog" data-do="tab" data-tab="${k}" aria-pressed="${t===k}">${TRP_TABS[k]}<b class="trp-count">${n[k]}</b></button>`).join('')+`<button type="button" class="trp-btn quiet" data-do="tab" data-tab="old" aria-pressed="${t==='old'}">Older POs</button>`;
  const none=x=>_trpNote('',q?'Nothing here fits what you typed.':x);let h='';
  if(!_trpD.at&&!L.prepare.length&&!L.ready.length)h=_trpNote('','Loading the POs…');
  else if(t==='buy'){
    const l=buy.filter(b=>!q||_trpFits(q,b.code,b.name,b.pos.join(' ')));
    h=l.length?`<div class="trp-wrap"><table class="trp-table"><thead><tr><th>Item</th><th class="n">Needed</th><th class="n">In stock</th><th class="n">To buy</th><th>For</th></tr></thead><tbody>${l.map(b=>`<tr><td><b>${_ilEsc(b.name)}</b> <span class="trp-mute">${_ilEsc(b.code)}</span></td><td class="n">${b.need}</td><td class="n">${b.stock}</td><td class="n"><b>${b.short}</b> ${_ilEsc(b.unit)}${Object.keys(b.sizes).length?`<span class="trp-mute">${_ilEsc(trimSizesText(b.sizes))}</span>`:''}</td><td class="trp-pos">${b.pos.map(p=>`<button type="button" class="trp-no small" data-do="open" data-po="${_ilEsc(p)}">${_ilEsc(p)}</button>`).join('')}</td></tr>`).join('')}</tbody></table></div>`:none('Nothing is short. The shelf has enough for every PO here.');
  }else if(t==='old'){
    const l=(_trp.old||[]).filter(r=>!q||_trpFits(q,r.poId,r.poName));
    h=_trp.old===null?_trpNote('','Loading…'):l.length?`<ul>${l.map(r=>`<li class="trp-row old"><span class="trp-id"><button type="button" class="trp-no" data-do="open" data-po="${_ilEsc(r.poId)}">${_ilEsc(r.poId)}</button></span><span class="trp-name"><b>${_ilEsc(r.poName||'')}</b><span class="trp-mute">${r.poQty||0} pieces</span></span><b>${_trpItems((r.snapshot||[]).filter(x=>x.issued<x.required).length)} to give out</b>${_trpBtn('','open','Open',{po:r.poId})}</li>`).join('')}</ul>`:none('No open request of an older PO.');
  }else{
    const l=L[t].filter(r=>!q||_trpFits(q,r.po.id,r.po.name,r.po.code)),max=100;
    h=l.length?`<ul>${l.slice(0,max).map(_trpRow).join('')}</ul>${l.length>max?_trpNote('',`The first ${max} of ${l.length}. Scan or type a PO to find another one.`):''}`:none({prepare:'All trims are set aside.',ready:'No bag waits for stitching.',given:'No bag was given yet.'}[t]);
  }
  return[tabs,h];
}

/* ── one PO ── */
function _trpLineHtml(l,po,req,can){
  const g=trpGap(l),s=_trpStock(l,po),wait=_pirLineHasOpenEdit(req.id,l.lineId),open=_trp.line===l.lineId,act=can&&!wait&&!req.preview,off=trpOff(po),d={line:l.lineId};
  const hand={qty:'Amount changed by hand, approved',swap:'Item changed by hand, approved',add:'Added by hand, approved',remove:l.issued>0?'Taken off, approved':''}[l.hand]||'';
  const tags=[wait?_trpTag('warn','Waits for an approval'):'',hand?_trpTag('',hand):'',s.short&&!off?_trpTag('bad','Short '+s.short):!g.more&&!g.over&&l.required>0?_trpTag('ok','Set aside'):''].join('');
  const nums=[off?null:['Needed',l.required],['Set aside',l.issued||0],['In stock',s.it?gvdBalance(s.it):0]].filter(Boolean).map(([k,v])=>`<span class="trp-num"><b>${v}</b><span>${k}</span></span>`).join('');
  let btn='';
  if(act){
    if(off){if(l.issued>0)btn=_trpBtn('','type-back','Put back…',d);}
    else btn=[s.can?_trpBtn('','set','Set aside '+s.can,d):'',g.over?_trpBtn('bad','put','Put back '+g.over,d):'',_trpBtn('quiet',open?'type-off':'type',open?'Close':'More',d)].join('');
  }
  const more=act&&open?_trpTyping(l,po,s.it,off):'',by=l.bySize||l.took||l.issuedBySize;
  return`<li class="trp-line"><span class="trp-name"><b>${_ilEsc(l.itemName||l.itemCode)}</b><span class="trp-mute">${_ilEsc(l.itemCode)}${l.qtyPerPiece&&!/\|z/.test(l.k||(l.bySize?'|z':''))?` · ${l.qtyPerPiece} a piece`:''}</span>${by?`<span class="trp-mute">${l.bySize?'Needed '+_ilEsc(trimSizesText(l.bySize)):''}${_trpSum(_trpTook(l))?`${l.bySize?'. ':''}Set aside ${_ilEsc(trimSizesText(_trpObj(_trpTook(l),(z,v)=>v)))}`:''}</span>`:''}<span class="trp-tags">${tags}</span></span><span class="trp-nums">${nums}</span><span class="trp-acts">${btn}</span>${more}</li>`;
}
/* A line that is open: other amounts, and what else can be done with it. */
function _trpTyping(l,po,it,off){
  const back=off||_trp.back,g=trpGap(l),d={line:l.lineId},dye=trpDye(po),bag=trpBagOf(l,it),num='inputmode="decimal"';
  const zs=!it||!it.sizeSpecific?null:back?(_trpSum(_trpTook(l))?_trimZs(_trpObj(_trpTook(l),(z,v)=>v)):Object.keys(it.sizes||{})):l.bySize&&!l.took&&trimTake(it,l)?_trimZs(l.bySize):null;
  const boxes=zs?zs.map(z=>_trpIn1('trp-n-'+z,z||'No size',num)).join(''):_trpIn1('trp-n',back?'How many go back':'How many',num);
  const mode=!off&&g.more>0&&l.issued>0?`<span class="trp-bar"><button type="button" class="trp-tog" data-do="type" data-line="${_ilEsc(l.lineId)}" aria-pressed="${!back}">Set aside</button><button type="button" class="trp-tog" data-do="type-back" data-line="${_ilEsc(l.lineId)}" aria-pressed="${back}">Put back</button></span>`:'';
  const show=back?l.issued>0:g.more>0;
  return`<div class="trp-more">${mode}${show?`<span class="trp-bar trp-boxes">${boxes}${_trpBtn('key',back?'put-n':'set-n',back?'Put back':'Set aside',d)}</span>`:''}${off?'':`<span class="trp-bar">${dye?_trpBtn('','bag','Move to: '+TRP_BAGS[bag==='sew'?'labels':'sew'],{line:l.lineId,bag:bag==='sew'?'labels':'sew'}):''}${_trpBtn('','edit','Ask to change this line',d)}</span>`}</div>`;
}
function _trpBagHtml(po,req,r,can){
  const act=can&&!req.preview,w=r.given?_trpTag('ok','Given to stitching'):r.state==='ready'?_trpTag('ok','Ready'):'',all=r.lines.reduce((a,l)=>a+(_trpStock(l,po).can>0?1:0),0),had=r.lines.some(l=>l.issued>0),d={bag:r.bag};
  const btns=!act?'':r.state==='back'?_trpBtn('key','put-all','Put everything back',d):[all?_trpBtn('key','set','Set aside all in stock',d):'',r.over&&!all?_trpBtn('key','put','Put back what is too many',d):'',r.live&&had&&!r.given?_trpBtn(all?'':'key','give','Give to stitching',d):'',r.given?_trpBtn('quiet','ungive','It was not given',d):''].join('');
  const stop=!r.stop?'':`<p class="trp-mute">Stitching stopped because trims are missing. ${r.more?'Set them aside and give them. ':r.given?'':'Give them the bag. '}When the trims are there, stitching presses “Work goes on”.</p>`;
  return`<section class="trp-panel"><div class="trp-phead"><h2>${trpDye(po)?TRP_BAGS[r.bag]:'Trims'}</h2><span class="trp-tags">${r.stop?_trpTag('bad','Stitching stopped: trims missing'):''}${w}</span><span class="trp-acts">${btns}${r.lines.length&&!req.preview?_trpBtn('','print','Print the bag slip',d):''}</span></div>
    ${r.given?`<p class="trp-mute">Given ${_trpWhen(r.given.at)} by ${_ilEsc(r.given.byName)}</p>`:!r.live&&r.state==='ready'?'<p class="trp-mute">The bag stays in the Store until the PO is live.</p>':''}${stop}
    ${r.lines.length?`<ul>${r.lines.map(l=>_trpLineHtml(l,po,req,can)).join('')}</ul>`:'<p class="trp-mute">No trims in this bag.</p>'}</section>`;
}
function _trpOne(po){
  const can=trpCan(),req=_trpReqNow(po),o=trpOpts(),bags=trpNew(po)?trpBags(po).map(b=>trpBag(po,req,b,o)):[trpBag(po,req,'sew',o)],red=bags.filter(b=>b.urgent),first=red[0]||bags.find(b=>b.state)||bags[0],run=trimRun(_trpPo(po)).n;
  const facts=[[trpCut(po)?'Cut pieces':'Pieces',_trpPcs(po)],['Sizes',trimSizesText(Object.keys(run).some(Boolean)?run:{})],...(trpNew(po)?ponSheetWork(po,po.jobs||[]):[]),['Due',_trpDay(po.dueDate)]].filter(x=>x[1]);
  const say=req&&req.preview?_trpNote('','This is a preview. It is saved when the Store opens this PO.'):req&&req.recountedAt&&trpLive(po)?_trpNote('','Counted from the cut pieces.'+(req.snapshot.some(l=>l.hand)?' What was changed by hand stayed.':'')):'';
  const empty=!req||!(req.snapshot||[]).length,list=bags[0].state==='list'&&_trpD.asked.has(po.id),panels=l=>l.map(b=>_trpBagHtml(po,req,b,can)).join('');
  return`<div class="trp-head">${_trpPic(po,240)}<div><h1>${_ilEsc(po.id)}</h1><span class="trp-name"><b>${_ilEsc(po.name||'')}</b><span class="trp-mute">${_ilEsc([po.code,po.colour].filter(Boolean).join(' · '))}</span></span><span class="trp-tags">${_trpTags({...first,lines:[]})}${red.slice(1).map(b=>_trpTag('bad',b.stop?'Stitching stopped: '+TRP_BAGS[b.bag]:'Urgent: labels, sent to garment dye')).join('')}</span></div>
    <span class="trp-acts">${_trpBtn('','back','Back')}</span><dl>${facts.map(([k,v])=>`<div><dt>${_ilEsc(k)}</dt><dd>${_ilEsc(v)}</dd></div>`).join('')}</dl></div>${say}${req&&req.note?_trpNote('warn',_ilEsc(req.note)):''}
    ${trpOff(po)?panels(bags.filter(b=>b.state==='back'))||_trpNote('','Cancelled, nothing left to do.'):list?_trpMaker(po,can)+panels(bags.filter(b=>b.lines.length)):empty?!_trpD.asked.has(po.id)?_trpNote('','Loading the trims…'):trpPast(po,'sew')?_trpNote('','This PO is sewn already. No trims were listed for it.'):_trpMaker(po,can):panels(bags)+((can||_canApproveEdits()&&!qaCanLook())&&!req.preview?`<div class="trp-bar">${_trpBtn('','add','Ask to add a trim')}</div>`:'')}`;
}

/* ── the trims list of a product that has none ── */
const _trpDraft=po=>_trp.list[po.id]||(_trp.list[po.id]=[{}]);
function _trpMaker(po,can){
  if(!can)return _trpNote('warn','This product has no trims list yet. The Store makes it here.');
  if(!po.code)return _trpNote('bad','This PO has no product code, so its trims cannot be listed.');
  const zs=_trimZs(trimRun(_trpPo(po)).n).filter(Boolean),box=(i,z,w,label,more)=>`<label class="trp-box ${w}"><span>${_ilEsc(label)}</span><input class="trp-in" id="trp-l-${i}-${z}-${w}" data-i="${i}" data-z="${z}" data-w="${w}" value="${_ilEsc(((z?(_trpDraft(po)[i].by||{})[z]:_trpDraft(po)[i])||{})[w]||'')}" autocomplete="off" ${more||''}></label>`;
  const L=_trpDraft(po).map((t,i)=>`<li class="trp-mk"><span class="trp-bar">${box(i,'','item','Trim','list="trp-items" placeholder="Name or code"')}${box(i,'','qty','On one piece','inputmode="decimal"')}${zs.length?_trpBtn('quiet','mk-size',t.by?'Same for all sizes':'Different by size',{i}):''}${_trpBtn('quiet','mk-off','Remove',{i})}</span>
    ${t.by?`<div class="trp-more"><p class="trp-mute">Fill only the sizes that are different. Type 0 when a size does not use it.</p>${zs.map(z=>`<span class="trp-bar"><b class="trp-z">${_ilEsc(z)}</b>${box(i,z,'item','Trim for '+z,'list="trp-items" placeholder="Same"')}${box(i,z,'qty','On one piece','inputmode="decimal" placeholder="Same"')}</span>`).join('')}</div>`:''}</li>`).join('');
  return`<section class="trp-panel"><div class="trp-phead"><h2>Make the trims list</h2></div><p class="trp-mute">This product has no trims list. List what goes on ONE piece. It is saved on the product, and used for its next POs too.</p>
    <datalist id="trp-items">${allItems.map(i=>`<option value="${_ilEsc(i.name+' ('+i.code+')')}">`).join('')}</datalist><ul>${L}</ul><div class="trp-bar">${_trpBtn('','mk-add','Add a trim')}${_trpBtn('key','mk-save','Save the list')}</div></section>`;
}
// A typed item: "Name (CODE)", a code, or a name that only one item has.
function _trpPick(t){
  const q=String(t||'').trim().toLowerCase(),same=allItems.filter(i=>i.name.toLowerCase()===q);if(!q)return null;
  const hit=allItems.find(i=>(i.name+' ('+i.code+')').toLowerCase()===q)||allItems.find(i=>i.code.toLowerCase()===q)||(same.length===1?same[0]:null);
  return hit?{itemCode:hit.code,itemName:hit.name}:{itemCode:'',itemName:String(t).trim()};
}
function _trpMade(po){
  return _trpDraft(po).filter(t=>t.item||t.qty||t.by).map(t=>{
    const one=x=>({...(_trpPick(x.item)||{}),...(String(x.qty||'').trim()?{qtyPerPiece:_trpNum(x.qty)}:{})}),o={itemCode:'',itemName:'',qtyPerPiece:0,...one(t)};
    const by=Object.entries(t.by||{}).map(([z,x])=>[z,one(x)]).filter(e=>Object.keys(e[1]).length);if(by.length)o.bySize=Object.fromEntries(by);
    return o;
  });
}

/* ── the page ── */
function _trpPaint(){
  const box=_trpRoot();if(!box)return;
  const at=document.activeElement,was=at&&at.id&&box.contains(at)?{id:at.id,a:at.selectionStart,b:at.selectionEnd}:null,po=_trp.open&&_trpPoNow(),ref=document.getElementById('trp-refresh');
  ref.disabled=_trp.busy;ref.textContent=_trp.busy?'Reading…':'Refresh';
  document.getElementById('trp-said').innerHTML=(_trpD.failed?_trpNote('bad','The POs could not be read. What you see may be old. Press Refresh.'):'')+(trpCan()?'':_trpNote('','You can look. The Store sets the trims aside.'))+(_trp.msg?_trpNote(_trp.msg.kind,_ilEsc(_trp.msg.text)):'');
  const[tabs,h]=_trp.open?['',po?_trpOne(po):_trpNote('',_trp.gone?`${_ilEsc(_trp.open)} was not found.`:'Loading…')+`<div class="trp-bar">${_trpBtn('','back','Back')}</div>`]:_trpLists();
  document.getElementById('trp-tabs').innerHTML=tabs;box.innerHTML=h;
  const el=was&&document.getElementById(was.id);if(el){el.focus();if(was.a!=null&&el.setSelectionRange)el.setSelectionRange(was.a,was.b);}
}
// The PO on the screen. A request of an older PO that is not there any more is shown from what the request says.
const _trpPoNow=()=>trpPo(_trp.open)||(_trp.gone&&trpReq(_trp.open)?(q=>({id:q.poId,name:q.poName,qty:q.poQty}))(trpReq(_trp.open)):null);
/* The open PO, its request, its gate passes and the stock of its trims as the server has them now. Who may change also gets the count saved: the first one, or after the cut. */
async function _trpFresh(id){
  const turn=++_trp.turn;
  try{
    let po=null;const held=trpPo(id);
    if(held)po=await _ponLive(held.fbKey||held.id);else{const l=await _trpGet(query(collection(db,'pos'),where('id','==',id)));po=l[0]?Object.assign({},l[0].data(),{fbKey:l[0].id}):null;}
    _ponHold(po,held?held.fbKey||held.id:id);
    const[,asks]=await Promise.all([trpNeed([id],true),_trpIn('po_edit_requests',['PIR-'+id],'issueRequestId'),po&&po.code?_trpTplRead([po.code]):null]);   // the list may be made, and a change approved, on another device
    allPoEditRequests=allPoEditRequests.filter(e=>e.issueRequestId!=='PIR-'+id).concat(asks);
    if(trpDye(po)){const l=await _trpIn('gatepasses',[id]);_trpD.passes=_trpD.passes.filter(g=>g.poId!==id).concat(l);}
    const q=trpReq(id);await Promise.all([...new Set((q&&q.snapshot||[]).map(l=>l.itemCode))].map(async c=>{const s=await getDoc(doc(db,'store_items',c));if(s.exists()&&!(s.metadata&&s.metadata.fromCache))_storeHold(c,s.data());}));
    if(turn===_trp.turn){_trp.gone=!po;_trpPaint();}
    if(!po||!trpCan()||!_trpD.asked.has(id))return;
    const tpl=trpTpl(po.code),now=trpReq(id);
    if(trpDue(now,po,tpl)){trpStale(now,po)?await trpRecount(id):await trpMake(po,tpl);_trpCounts();_trpPaint();}
  }catch(e){console.warn('[po-trims] open:',e);if(turn===_trp.turn&&_trp.open===id){_trp.msg={kind:'warn',text:'The server gave no answer. This is what this page had before. Press Refresh.'};_trpPaint();}}
}
function trpOpen(id){
  if(!_trp.open)_trp.top=window.scrollY||0;
  if(!(history.state&&history.state.trp))history.pushState({trp:1},'');               // the browser's Back comes back to the lists
  Object.assign(_trp,{open:id,q:'',msg:null,line:null,back:false,typed:{},gone:false});_issueViewingId='PIR-'+id;
  const s=document.getElementById('trp-scan');if(s)s.value='';
  _trpPaint();window.scrollTo(0,0);
  return _trpFresh(id);
}
function _trpClose(){Object.assign(_trp,{open:null,msg:null,line:null,typed:{}});_issueViewingId=null;_trp.turn++;_trpPaint();window.scrollTo(0,_trp.top);}
/* What the scanner or a hand put in the box. */
async function trpFind(){
  const q=scbNormalise(_trp.q),id=phPoKey(q);_trpScan.reset();if(!q)return;
  const inp=document.getElementById('trp-scan'),say=(text,keep)=>{if(!keep){_trp.q='';if(inp)inp.value='';}else if(inp&&document.activeElement===inp)inp.select();_trp.msg={kind:'warn',text};_trpPaint();};   // the next scan must not join this one
  if(!id){const L=trpList(),fit=k=>L[k].filter(r=>_trpFits(q.toLowerCase(),r.po.id,r.po.name,r.po.code)).map(r=>r.po.id),on=['prepare','ready','given'].filter(k=>fit(k).length),ids=[...new Set(on.flatMap(fit))];
    if(ids.length>1){Object.assign(_trp,{open:null,q,tab:on.includes(_trp.tab)?_trp.tab:on[0]});_issueViewingId=null;}         // the list shows them, also when a PO was open
    return ids.length===1?trpOpen(ids[0]):ids.length?say(`${ids.length} POs fit "${q}". Press one, or type a longer name.`,true):say(`No PO here fits "${q}".`);}
  let po=trpPo(id);
  if(!po){
    try{po=await _ponLive(id);if(po)_ponHold(po,id);}catch(e){return say('No answer from the server, so '+id+' could not be opened.');}
    if(!po&&!trpReq(id))return say(id+' was not found.');
  }
  if(po&&!trpNew(po)&&!trpReq(id)&&!(await trpNeed([id],true)&&trpReq(id)))return say(id+' is an older PO without a trims request. Use Issue Stock for it.');
  return trpOpen(id);
}
async function trpRefresh(){
  if(_trp.busy)return;
  Object.assign(_trp,{busy:true,msg:null,old:_trp.tab==='old'&&!_trp.open?null:_trp.old});_trpPaint();
  await trpLoad(true);if(_trp.open)await _trpFresh(_trp.open);else if(_trp.tab==='old')await _trpOld();
  _trp.busy=false;_trpPaint();
}
/* Open requests of older POs. Their POs are read here only, and only the ones this page does not hold. */
async function _trpOld(){
  try{
    const l=allPoIssueRequests.filter(r=>(r.snapshot||[]).some(x=>x.issued<x.required)),ids=[...new Set(l.map(r=>r.poId))].filter(i=>i&&!trpPo(i)),got=[];
    for(let i=0;i<ids.length;i+=30)got.push(...await _trpGet(query(collection(db,'pos'),where('id','in',ids.slice(i,i+30)))));
    got.forEach(d=>_ponHold(Object.assign({},d.data(),{fbKey:d.id})));
    _trp.old=l.filter(r=>_pirOpen(r)&&!trpNew(trpPo(r.poId)));
  }catch(e){_trp.old=[];_trp.msg={kind:'bad',text:'The older POs could not be read. Press Refresh.'};}
  _trpPaint();
}
/* One save: the buttons rest, then the screen says what happened. */
async function _trpRun(job,done){
  if(_trp.saving)return;
  Object.assign(_trp,{saving:true,msg:null});_trpPaint();
  const r=await job();
  _trp.saving=false;_trp.msg=r.ok?{kind:'ok',text:done(r)}:{kind:'bad',text:r.error};
  if(r.ok)_trp.typed={};
  _trpCounts();_trpPaint();
  return r;
}
function _trpTyped(l,back){
  const one=_trp.typed['trp-n'],n=Object.fromEntries(Object.entries(_trp.typed).filter(e=>e[0].startsWith('trp-n-')).map(e=>[e[0].slice(6),_trpNum(e[1])]));
  const what=one!==undefined?_trpNum(one):Object.fromEntries(Object.entries(n).filter(e=>e[1]!==0)),t=typeof what==='object'?_trpSum(what):what;
  if(!(t>0)||Object.values(n).some(isNaN))return{bad:'Type how many, in numbers.'};
  const g=trpGap(l);
  if(!back&&t>g.more)return{bad:`Only ${g.more} more ${g.more===1?'is':'are'} needed. To set aside more, ask to change this line.`};
  return{what};
}
const _trpMoved=back=>r=>r.dup?'It was saved by your first press. Nothing was counted twice.':`${_trpItems(r.n)} ${back?'put back on the shelf':'set aside'}.${r.left&&r.left.length?` ${r.left.join(', ')} is not in the Store any more, so it was not put back.`:''}`;
async function _trpGiveAsk(d){
  const po=trpPo(_trp.open),r=trpBag(po,trpReq(po.id),d.bag,trpOpts());
  if(r.more&&!await poAsk(`${_trpItems(r.more)} of this bag ${r.more===1?'is':'are'} not all set aside. Give the bag without ${r.more===1?'it':'them'}?`,{ok:'Give it',no:'Not yet'}))return;
  return _trpRun(()=>trpGive(po.id,d.bag,true),()=>'The bag was given to stitching.');
}
const _trpDo={
  open:d=>trpOpen(d.po),back:()=>{if(history.state&&history.state.trp)history.back();else _trpClose();},
  tab:d=>{Object.assign(_trp,{tab:d.tab,msg:null});_trpPaint();if(d.tab==='old'&&!_trp.old)return _trpOld();},
  set:d=>_trpRun(()=>trpMove(_trp.open,d.line?{line:d.line}:{bag:d.bag}),_trpMoved()),
  put:async d=>_trpSized(await _trpRun(()=>trpMove(_trp.open,{back:true,...(d.line?{line:d.line}:{bag:d.bag})}),_trpMoved(1)),d),
  'put-all':async d=>{if(await poAsk('Put all trims of this bag back on the shelf?',{ok:'Put back',no:'No'}))_trpSized(await _trpRun(()=>trpMove(_trp.open,{back:true,all:true,bag:d.bag}),_trpMoved(1)),d);},
  type:d=>{Object.assign(_trp,{line:d.line,back:false,typed:{},msg:null});_trpPaint();},'type-back':d=>{Object.assign(_trp,{line:d.line,back:true,typed:{},msg:null});_trpPaint();},'type-off':()=>{Object.assign(_trp,{line:null,typed:{}});_trpPaint();},
  'set-n':d=>_trpAmount(d,false),'put-n':d=>_trpAmount(d,true),
  give:_trpGiveAsk,ungive:d=>_trpRun(()=>trpGive(_trp.open,d.bag,false),()=>'The bag is in the Store again.'),
  bag:d=>_trpRun(()=>trpToBag(_trp.open,d.line,d.bag),r=>r.tpl===false?'Moved on this PO. The product could not be changed, so its next PO may ask again.':'Moved. The next PO of this product does the same.'),
  edit:d=>window.openLineEditModal('PIR-'+_trp.open,d.line),add:()=>window.openAddLineModal('PIR-'+_trp.open),print:d=>trpSlip(_trp.open,d.bag),
  'mk-add':()=>{const l=_trpDraft(trpPo(_trp.open));l.push({});_trpPaint();const e=document.getElementById(`trp-l-${l.length-1}--item`);if(e)e.focus();},
  'mk-off':d=>{const l=_trpDraft(trpPo(_trp.open));l.splice(d.i,1);if(!l.length)l.push({});_trpPaint();},
  'mk-size':d=>{const t=_trpDraft(trpPo(_trp.open))[d.i];if(t.by)delete t.by;else t.by={};_trpPaint();},
  'mk-save':async()=>{const id=_trp.open,r=await _trpRun(()=>trpSaveList(id,_trpMade(trpPo(id))),()=>'The list is saved on the product. Now set the trims aside.');if(r&&r.ok)delete _trp.list[id];}
};
function _trpAmount(d,back){
  const l=trpReq(_trp.open).snapshot.find(x=>x.lineId===d.line),t=_trpTyped(l,back);
  if(t.bad){_trp.msg={kind:'warn',text:t.bad};return _trpPaint();}
  return _trpRun(()=>trpMove(_trp.open,{line:d.line,back,what:t.what}),_trpMoved(back));
}
// Nobody knows from which sizes it came: that line opens, to type them.
function _trpSized(r,d){
  if(!r||r.code!=='sizes')return;
  const q=trpReq(_trp.open),po=trpPo(_trp.open),l=q.snapshot.find(x=>d.line?x.lineId===d.line:x.issued>0&&trpBackPlan(_findItem(x.itemCode),x,po,trpOff(po))===null);
  if(l){Object.assign(_trp,{line:l.lineId,back:true,typed:{}});_trpPaint();}
}
/* The A4 slip that goes into the bag (js/print-engine.js, type 'trims-slip'). */
function trpSlip(poId,bag){
  const po=trpPo(poId),q=trpReq(poId),r=trpBag(po,q,bag,trpOpts()),m=trpOpts().high(po);
  return window.printDocument({type:'trims-slip',filename:`${poId}-trims${trpDye(po)?'-'+bag:''}.pdf`,data:{id:poId,documentNumber:poId,barcode:_bscBars(poId),priority:m===0?'urgent':m===1?'high':'normal',mono:true,state:r.live?'LIVE':trpOff(po)?'CANCELLED':'DRAFT',printed:_trpDay(todayStr()),by:session.name,
    name:po.name||'',code:po.code||'',colour:po.colour||'',pieces:_trpPcs(po),sizes:trimSizesText(trimRun(_trpPo(po)).n),bag:trpDye(po)?TRP_BAGS[bag]:'All trims',due:_trpDay(po.dueDate),productImage:po.imgFront||'',articleCode:po.code||'',
    lines:r.lines.filter(l=>l.required>0).map(l=>({name:l.itemName||l.itemCode,code:l.itemCode,by:trimSizesText(l.bySize||_trpObj(l.took,(z,v)=>v)),need:l.required,set:l.issued||0}))}});
}

/* ── the count on the menu and the dashboard ── */
const trpMenu=()=>`Trims for POs <b class="trp-badge"${trpUrgent()?'':' hidden'}>${trpUrgent()}</b>`;
function _trpCounts(){
  const n=trpUrgent();
  document.querySelectorAll('.trp-badge').forEach(b=>{b.textContent=n;b.hidden=!n;b.title=n+(n===1?' PO needs':' POs need')+' trims now';});
  const d=document.getElementById('trp-dash');if(d)d.innerHTML=trpDash();
  const l=document.getElementById('store-pirs');if(l)l.innerHTML=_storePirHtml();
}
/* What the Store dashboard lists: every PO in To prepare once, urgent first, also one with no trims list. null: not read yet, or not for this login. */
function trpDashRows(){
  if(!_trpD.at)return null;
  const by=new Map();trpList().prepare.forEach(r=>{const b=by.get(r.po.id);if(b){b.remaining+=r.more;return;}by.set(r.po.id,{id:'PIR-'+r.po.id,poId:r.po.id,poName:r.po.name||'',poQty:_trpPcs(r.po),remaining:r.more,say:(r.urgent?'Urgent. ':'')+_trpSays(r)});});
  return[...by.values()];
}
/* The line on the Store dashboard. */
function trpDash(){
  const n=trpUrgent();if(!_trpD.at)return'';
  return n?`<button type="button" class="alert-banner alert-red trp-dashbtn" onclick="window.showPage('po-issue-list')"><b>${n===1?'1 PO needs':n+' POs need'} trims now.</b> Open Trims for POs</button>`:'';
}
function trpLoaded(){_trpCounts();_trpPaint();if(currentPage==='store-dashboard'&&_storeKitOn())_storeKitMount('dashboard');}

const _trpScan=typeof scbBox==='function'?scbBox({id:'trp-scan',get:()=>_trp.q,set:v=>{_trp.q=v;},on:()=>true,go:()=>trpFind()}):null;
const _trpTypingNow=()=>/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement||{}).tagName||'');
function trpRender(page,m){
  const id=page==='po-issue-detail'&&_issueViewingId?String(_issueViewingId).replace(/^PIR-/,''):null;
  m.innerHTML=`<div class="trp grvy-studio" id="trp"><div class="trp-top"><input class="trp-in" id="trp-scan" type="text" autocomplete="off" placeholder="Scan or type a PO" aria-label="Scan or type a PO"><button type="button" class="trp-btn" id="trp-refresh">Refresh</button><div class="trp-said" id="trp-said" role="status"></div></div><div class="trp-tabs" id="trp-tabs"></div><div class="trp-body" id="trp-body"></div></div>`;
  const root=document.getElementById('trp'),inp=document.getElementById('trp-scan');
  inp.oninput=()=>{_trpScan.input(inp);if(!_trp.open)_trpPaint();};inp.onkeydown=ev=>_trpScan.key(ev,inp);inp.onblur=()=>_trpScan.cancel();
  document.getElementById('trp-refresh').onclick=trpRefresh;
  root.onclick=ev=>{const b=ev.target.closest('[data-do]');if(b&&!b.disabled)_trpDo[b.dataset.do](Object.assign({},b.dataset));};
  root.oninput=ev=>{
    const e=ev.target,d=e.dataset;if(e.id==='trp-scan')return;
    if(d.w){const t=_trpDraft(trpPo(_trp.open))[d.i],o=d.z?(t.by[d.z]=t.by[d.z]||{}):t;o[d.w]=e.value;}else if(e.id)_trp.typed[e.id]=e.value;
  };
  root.onkeydown=ev=>{if(ev.key!=='Enter'||ev.target.id==='trp-scan'||ev.target.tagName!=='INPUT')return;const b=ev.target.closest('.trp-boxes');if(b){ev.preventDefault();b.querySelector('.trp-btn').click();}};
  _trp.q='';
  const load=trpLoad();                                                               // at most once a minute
  if(id){trpOpen(id);_trp.top=0;}else{_trp.open=null;_trpPaint();}
  if(typeof poFlowIsPc==='function'&&poFlowIsPc()&&!_trpTypingNow())inp.focus();
  return load;
}
if(typeof document!=='undefined'&&document.addEventListener&&typeof window!=='undefined'&&window.addEventListener){
  const on=()=>!!_trpRoot(),box=()=>document.getElementById('_pe-modal')||document.getElementById('po-dlg');
  window.addEventListener('popstate',()=>{if(_trp.open&&on())_trpClose();});
  document.addEventListener('keydown',ev=>{
    if(!on()||box()||ev.defaultPrevented)return;
    if(ev.key==='Escape'&&_trp.open){ev.preventDefault();if(_trp.line)_trpDo['type-off']();else _trpDo.back();}
    else if(!_trpTypingNow()&&ev.key&&ev.key.length===1&&ev.key!==' '&&!ev.ctrlKey&&!ev.metaKey&&!ev.altKey)document.getElementById('trp-scan').focus();   // a scanner types wherever the page is
  });
  if(typeof scbCatch==='function')scbCatch({takes:code=>on()&&!box()&&/^PO/i.test(code)&&!!phPoKey(code),go:code=>{_trp.q=code;trpFind();}});
}
