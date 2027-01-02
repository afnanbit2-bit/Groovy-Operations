/* receive-stock.js: Receive stock, a section of the fulfilment page. Umair's team scans finished stock as it arrives. Prefix whr. The counting is js/receive-core.js.
   One Save writes ONE document, warehouse_receipts/{id}, and nothing else: no booking, PO, stock figure, Shopify or Trade Unleashed.
   The barcode table is the Product Library's own (plibBars, js/product-library.js), so old and duplicate barcodes behave the same in both places.
   Scanning comes first: the scan box keeps the focus, and a scan that lands in another box or on a button is taken out of it again (scbCatch, js/scan-box.js).
   What is counted is kept on this device after every change, so a reload or a lost signal loses nothing.
   Off until WHR_PILOT_USERS has names in it. The rules decide who may write: the login umair and the owners. */
// DO NOT ADD A NAME HERE while the QC flow's "Receive from QC" (js/qc-v1-receive.js) exists: this screen and the new count both accept the SAME arrival, so one arrival could be received twice
// (review 8, B8). Nobody is named now, so it cannot happen; tests/qc-v1-review8.test.js fails when a name is added. A login that should see this screen again needs the two fixed together first.
const WHR_PILOT_USERS=[];   // sign-in names that get the screen. Empty = nobody
const WHR_KEY='groovy-whr-draft-';
const _whr={d:null,last:null,prev:null,open:'',sure:null,need:false,fail:'',said:'',busy:false,bars:'',M:null,find:null,edit:null,recs:null,recErr:'',openRec:'',audio:null,box:null};

const _whrMayWrite=()=>typeof session!=='undefined'&&!!session&&(session.role==='owner'||session.role==='fulfillment');   // as isOwner() || isFulfil() in firestore.rules
function whrCanSave(){return _whrMayWrite()&&WHR_PILOT_USERS.includes(session.u);}
const _whrLook=()=>whrCanSave()||(typeof qaCanLook==='function'&&qaCanLook());   // the test login looks only
const _whrQc=()=>typeof qcsrOn==='function'&&qcsrOn();   // QC flow v1: Receive from QC (js/qc-v1-receive.js) is a view of this section; false while its switch is off
function whrCanLook(){return _whrLook()||_whrQc();}
const _whrOwner=()=>whrCanSave()&&session.role==='owner';
const _whrE=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const _whr$=id=>document.getElementById(id);
const _whrPcs=n=>Number(n).toLocaleString('en-US')+(n===1?' piece':' pieces');
const _whrId=()=>Date.now().toString(36)+'-'+[...crypto.getRandomValues(new Uint8Array(8))].map(x=>x.toString(16).padStart(2,'0')).join('');
const _whrName=a=>{const p=_whr.M&&_whr.M.byCode.get(a);return p?p.name:a;};

/* ── kept on this device ── */
function _whrKeep(){
  if(_whr.edit)return;   // a correction is not a count: it is not kept
  try{localStorage.setItem(WHR_KEY+session.u,JSON.stringify(_whr.d));_whr.noKeep=false;}catch(e){_whr.noKeep=true;}
}
function _whrRead(){let raw=null;try{raw=localStorage.getItem(WHR_KEY+session.u);}catch(e){/* no storage here: the page says so once something is counted */}return whrRestore(raw)||whrNew(_whrId());}

/* ── the page ── */
function whrSectionHTML(){return _whrQc()?qcsrSectionHTML():_whrSectionHTML();}
function _whrSectionHTML(){
  if(!_whrLook())return'<div class="empty">Receive stock is for the warehouse and the owners.</div>';
  const cmp=typeof whrCanCompare==='function'&&whrCanCompare(),on=cmp&&_whr.view==='cmp';
  Promise.resolve().then(on?whrCompareMount:whrMount);
  return(cmp?whrTabsHTML(on):'')+`<div id="${on?'whr-cmp':'whr'}" class="whr"></div>`;
}
function whrMount(){
  const root=_whr$('whr');if(!root||!_whrLook())return;
  if(!_whr.d||_whr.of!==session.u){_whr.d=_whrRead();_whr.of=session.u;_whr.last=_whr.sure=_whr.edit=null;_whr.fail=_whr.said='';_whr.open=(whrGroups(_whr.d)[0]||{}).a||'';}
  const look=!whrCanSave();
  root.innerHTML=`<div class="whr-col"><div id="whr-top"></div><section class="whr-card"><label for="whr-scan">Scan here</label><input id="whr-scan" class="whr-inp whr-scan" autocomplete="off" autocapitalize="off" spellcheck="false" inputmode="none" placeholder="Ready to scan" ${look?'disabled':''}><div id="whr-last" class="whr-last" role="status" aria-live="polite"></div>
<div class="whr-row whr-acts"><button type="button" class="whr-btn" data-k="undo" id="whr-undo">Undo last scan</button><button type="button" class="whr-btn" data-k="find" ${look?'disabled':''}>No tag? Search</button></div><div id="whr-find"></div></section>
<section class="whr-card"><div id="whr-say" role="status" aria-live="polite"></div><div id="whr-list"></div></section></div>
<div class="whr-side"><section class="whr-card"><div class="whr-tot"><span>Total pieces</span><span class="whr-big" data-tot></span></div><div class="whr-how" data-how></div>
<div class="whr-gap"><span id="whr-who-l">Counted by *</span><div class="whr-seg" id="whr-who" role="group" aria-labelledby="whr-who-l">${WHR_COUNTERS.map(w=>`<button type="button" data-k="who" data-v="${w}" ${look?'disabled':''}>${w}</button>`).join('')}</div><div class="whr-need" id="whr-need" role="alert"></div></div>
<div class="whr-gap"><label for="whr-note">Note</label><input id="whr-note" class="whr-inp" placeholder="Optional" maxlength="${WHR_NOTE_MAX}" ${look?'disabled':''}></div><div id="whr-why"></div>
<div class="whr-bar"><div id="whr-fail"></div><div class="whr-t2"><div class="whr-how">Total</div><b data-tot></b></div><button type="button" class="whr-btn whr-pri" id="whr-save" data-k="save"></button></div>
<div class="whr-how whr-gap" id="whr-kept"></div></section>
<section class="whr-card"><h2>Today's receipts</h2><div id="whr-recs"></div></section></div>`;
  const inp=_whr$('whr-scan'),note=_whr$('whr-note');
  note.value=_whr.d.note;note.oninput=()=>{_whr.d.note=note.value;_whrKeep();};
  _whr.box=scbBox({id:'whr-scan',get:()=>inp.value,set:()=>{},on:()=>whrCanSave(),go:()=>{const v=inp.value;inp.value='';_whrGo(scbNormalise(v));}});
  inp.oninput=()=>_whr.box.input(inp);inp.onkeydown=ev=>_whr.box.key(ev,inp);inp.onblur=()=>_whr.box.cancel();
  root.onclick=ev=>{const b=ev.target.closest('[data-k]');if(b&&!b.disabled&&root.contains(b))_whrClick(b.dataset.k,b.dataset);};
  root.onchange=ev=>{if(ev.target.dataset.q!==undefined)_whrQtyBox(ev.target);};
  root.addEventListener('focusin',ev=>{if(ev.target.dataset.q!==undefined)ev.target.select();});
  root.addEventListener('keydown',ev=>{if(ev.key==='Enter'&&(ev.target.dataset.q!==undefined))ev.target.blur();else if(ev.key==='Enter'&&ev.target.id==='whr-pieces')_whrClick('fadd',{});});
  const nav=_whr$('mob-nav');document.body.style.setProperty('--w-nav',(nav?nav.offsetHeight:0)+'px');   // on a phone the Save bar sits above the app's own menu
  _whr.find=null;_whrReason();_whrDraw();_whrFocus();_whrBars();_whrRecs();
}
const _whrFocus=()=>{const i=_whr$('whr-scan');if(i&&!i.disabled)i.focus({preventScroll:true});};

async function _whrBars(){
  if(!_whr.M)_whr.M=plibBars();
  _whr.bars=_whr.M?'ok':'loading';_whrDrawLast();
  let bad=false;try{await plibBarsLoad();}catch(e){bad=true;}
  _whr.M=plibBars()||_whr.M;_whr.bars=_whr.M?'ok':'failed';
  if(bad)console.warn('[receive] the product list could not be read');
  if(_whr$('whr')){_whrDrawLast();if(_whr.find)_whrFindPaint();}
}

/* ── a scan ── */
function _whrBeep(good){
  try{
    const A=_whr.audio=_whr.audio||new(window.AudioContext||window.webkitAudioContext)(),o=A.createOscillator(),g=A.createGain();
    if(A.state==='suspended')A.resume();
    o.type=good?'sine':'square';o.frequency.value=good?1250:220;g.gain.value=.08;o.connect(g).connect(A.destination);o.start();o.stop(A.currentTime+(good?.09:.4));
  }catch(e){/* no sound on this device: the page still says what happened */}
}
/** Every scan ends here, whichever box it landed in. at: made up in tests. */
function _whrGo(raw,at){
  if(!whrCanSave()||_whr.busy)return _whr.busy&&raw?_whrRefuse('Saving. Scan that piece again in a moment.'):undefined;
  const box=document.activeElement;if(box&&box.dataset&&box.dataset.q!==undefined)_whrQtyBox(box,true);   // a number typed just before the scan counts, as when the box is left
  const f=whrFind(_whr.M&&_whr.M.bars,raw);if(!f.code)return;
  const t=at===undefined?performance.now():at,twice=whrIsDouble(_whr.prev,f.code,t);_whr.prev={code:f.code,at:t};
  if(twice){_whrFocus();return;}
  if(!_whr.M)_whrRefuse('The product list is not here yet. Nothing was added. Scan it again in a moment.');
  else if(!f.hits.length){_whr.last={k:'bad',code:f.code};_whrBeep(false);_whrDraw();}
  else if(f.hits.length>1){_whr.last={k:'ask',hits:f.hits};_whrBeep(false);_whrDraw();}
  else _whrAdd(f.hits[0]);
  _whrFocus();_whrSee();
}
// Somebody who scrolled down to a line must still see what the scan did. Nothing moves when it is on the screen already.
function _whrSee(){
  const b=_whr$('whr-last').getBoundingClientRect(),bar=document.querySelector('.whr-bar').getBoundingClientRect(),end=getComputedStyle(document.querySelector('.whr-bar')).position==='fixed'?bar.top:innerHeight;
  if(b.top<60||b.bottom>end)_whr$('whr-last').scrollIntoView({block:'center'});
}
function _whrRefuse(text){_whr.last={k:'no',text};_whrBeep(false);_whrDraw();}
function _whrAdd(h){
  const l=whrScan(_whr.d,h.a,h.z,h.name);
  if(!l)return _whrRefuse('Not added: this receipt is full. Save it, then scan the rest in a new one.');
  _whr.last={k:'ok',a:h.a,z:h.z};_whr.open=h.a;_whr.said='';_whrChanged();_whrBeep(true);
}
function _whrChanged(){_whr.fail='';_whrKeep();_whrDraw();}

/* ── typing ── */
/** The number box of a size. quiet: a scan came in while it was open, so nothing takes the focus. */
function _whrQtyBox(el,quiet){
  const a=el.dataset.a,z=el.dataset.q,l=whrLine(_whr.d,a,z);if(!l)return;
  const n=whrNum(el.value);
  if(n===null){el.value=whrQty(l);if(!quiet)showToast('Type a whole number of pieces.',true);return;}
  if(n===whrQty(l))return;
  _whrAsk(l,n);
  if(!quiet)_whrFocus();
}
/** Sets the total of a size. Asks first when that takes scanned pieces away, or is a lot of typed ones. */
function _whrAsk(l,n){
  const typed=whrTypedFor(l,n);
  if(n<l.s){_whr.sure={a:l.a,name:l.name,z:l.z,n,cut:l.s-n};_whrDraw();return;}
  if(whrMustAsk(l.t,typed)){_whr.sure={a:l.a,name:l.name,z:l.z,n,typed};_whrDraw();return;}
  _whrSet(l.a,l.z,n,l.name);
}
function _whrSet(a,z,n,name){
  const l=whrLine(_whr.d,a,z);
  if(l&&n<whrQty(l))return _whrTake(a,z,n);
  if(!whrSetTotal(_whr.d,a,z,n,name))return _whrRefuse('Not added: this receipt is full. Save it, then add the rest in a new one.');
  _whr.sure=null;_whr.said='';_whr.last={k:'ok',a,z};_whr.open=a;_whrChanged();
}
function _whrTake(a,z,n,same){whrTake(_whr.d,a,z,n,same);_whr.sure=null;_whr.said='';_whr.last=n?{k:'ok',a,z}:_whr.last&&_whr.last.a===a&&_whr.last.z===z?null:_whr.last;_whrChanged();}

const _WHR_CLICK={
  undo(){const l=whrUndo(_whr.d);if(!l)return;_whr.last=whrQty(l)?{k:'ok',a:l.a,z:l.z}:null;_whrChanged();_whrFocus();},
  step(v){   // minus: typed pieces quietly, a scanned one with an Undo
    const l=whrLine(_whr.d,v.a,v.z);if(!l)return;const n=whrQty(l)+Number(v.d);
    if(v.d==='1'){if(n<=WHR_MAX_QTY)_whrAsk(l,n);}
    else if(l.t){whrSetTotal(_whr.d,v.a,v.z,n);_whr.last=n?{k:'ok',a:v.a,z:v.z}:null;_whrChanged();}
    else _whrTake(v.a,v.z,n,true);
  },
  drop(v){_whrTake(v.a,v.z,0);_whrFocus();},
  back(){const l=whrBack(_whr.d);if(!l)return _whrRefuse('This receipt is full. Save it first.');_whr.open=l.a;_whr.last={k:'ok',a:l.a,z:l.z};_whrChanged();_whrFocus();},
  open(v){_whr.open=v.a;_whrDraw();_whrFocus();},
  pick(v){const h=_whr.last&&_whr.last.k==='ask'&&_whr.last.hits[Number(v.i)];if(h)_whrAdd(h);_whrFocus();},
  yes(){const s=_whr.sure;if(s)_whrSet(s.a,s.z,s.n,s.name);_whrFocus();},
  no(){const s=_whr.sure;_whr.sure=null;_whrDraw();const q=s&&[..._whr$('whr-list').querySelectorAll('[data-q]')].find(x=>x.dataset.a===s.a&&x.dataset.q===s.z);if(q)q.focus();else _whrFocus();},
  who(v){_whr.d.who=v.v;_whr.need=false;_whrKeep();_whrDraw();_whrFocus();},
  find(){_whr.find=_whr.find?null:{q:'',a:'',z:''};if(_whr.last&&_whr.last.k!=='ok')_whr.last=null;_whrDraw();_whrFindOpen();},
  fart(v){_whr.find.a=v.a;_whr.find.z='';_whrFindPaint();},
  fz(v){_whr.find.z=v.z;_whrFindPaint();_whr$('whr-pieces').focus();},
  fadd(){
    const f=_whr.find,n=f&&f.z&&whrNum(_whr$('whr-pieces').value);if(!n)return showToast('Type how many pieces.',true);
    const l=whrLine(_whr.d,f.a,f.z)||{a:f.a,name:_whrName(f.a),z:f.z,s:0,t:0};
    if(whrQty(l)+n>WHR_MAX_QTY)return showToast('That is more than one receipt can hold for a size.',true);
    _whr.find=null;_whrFindOpen();_whrAsk(l,whrQty(l)+n);_whrFocus();
  },
  save(){whrSave();},
  bars(){_whrBars();},
  recs(){_whrRecs();},
  rec(v){_whr.openRec=_whr.openRec===v.id?'':v.id;_whrDrawRecs();},
  edit(v){_whrEditStart(v.id);},
  stop(){_whrEditStop();}
};
function _whrClick(k,v){if(!_WHR_CLICK[k]||_whr.busy)return;if(!whrCanSave()&&!['open','bars','recs','rec'].includes(k))return;_WHR_CLICK[k](v);}

/* ── no tag: search, size, pieces ── */
function _whrFindOpen(){
  const e=_whr$('whr-find');if(!_whr.find){e.innerHTML='';return;}
  e.innerHTML='<div class="whr-gap"><label for="whr-q">Article name or code</label><input id="whr-q" class="whr-inp" autocomplete="off"><div id="whr-found" class="whr-pick"></div></div>';
  const q=_whr$('whr-q');q.oninput=()=>{_whr.find={q:q.value,a:'',z:''};_whrFindPaint();};
  _whrFindPaint();q.focus();
}
function _whrFindPaint(){
  const e=_whr$('whr-found'),f=_whr.find;if(!e||!f)return;
  if(!_whr.M){e.innerHTML=`<div class="whr-how">${_whr.bars==='failed'?'The product list could not be read.':'Loading the product list.'}</div>`;return;}
  if(f.a){
    const p=_whr.M.byCode.get(f.a),sizes=p?p.sizes:[];
    e.innerHTML=`<div><b>${_whrE(p&&p.name)}</b> <span class="whr-how">${_whrE(f.a)}</span></div>`+(sizes.length?`<div class="whr-row">${sizes.map(z=>`<button type="button" class="whr-btn${z===f.z?' whr-pri':''}" data-k="fz" data-z="${_whrE(z)}" aria-pressed="${z===f.z}">${_whrE(z)}</button>`).join('')}</div>`:'<div class="whr-how">No sizes are known for this article. Add them in the Product Library first.</div>')
      +(f.z?`<div class="whr-row"><input id="whr-pieces" class="whr-inp whr-pcs" inputmode="numeric" maxlength="4" placeholder="Pieces" aria-label="Pieces of size ${_whrE(f.z)}"><button type="button" class="whr-btn whr-pri" data-k="fadd">Add, marked as typed</button></div>`:'');
    return;
  }
  const w=f.q.trim().toLowerCase().split(/\s+/).filter(Boolean),all=w.length?_whr.M.list.filter(p=>w.every(x=>p.text.includes(x))):[],show=all.slice(0,8);
  e.innerHTML=!w.length?'<div class="whr-how">Type part of the name or the code.</div>':!all.length?'<div class="whr-how">No article matches.</div>'
    :show.map(p=>`<button type="button" class="whr-btn" data-k="fart" data-a="${_whrE(p.a)}">${_whrE(p.name)}<br><span class="whr-how">${_whrE(p.a)}</span></button>`).join('')+(all.length>show.length?`<div class="whr-how">${all.length-show.length} more. Type more of the name.</div>`:'');
}

/* ── drawing ── */
function _whrDraw(){
  const root=_whr$('whr');if(!root)return;
  const d=_whr.d,sum=whrTotal(d),typed=whrTyped(d),look=!whrCanSave();
  root.querySelectorAll('[data-tot]').forEach(e=>{e.textContent=sum.toLocaleString('en-US');});
  root.querySelector('[data-how]').textContent=(sum-typed)+' scanned, '+typed+' typed';
  _whrDrawLast();_whrDrawList();_whrDrawSay();
  _whr$('whr-undo').disabled=look||!d.hist.length;
  root.querySelectorAll('[data-k=who]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.v===d.who)));
  _whr$('whr-who').classList.toggle('need',_whr.need);_whr$('whr-need').textContent=_whr.need?'Pick who counted.':'';
  const s=_whr$('whr-save');s.disabled=look||_whr.busy||!sum;
  s.textContent=_whr.busy?'Saving':!sum?'Nothing to save':_whr.edit?'Save correction, '+_whrPcs(sum):(_whr.fail?'Try again, ':'Save ')+_whrPcs(sum);
  _whr$('whr-fail').innerHTML=_whr.fail?`<div class="whr-say bad" role="alert"><div><b>${_whrE(_whr.fail)}</b><br>${_whr.edit?'Your correction is still here.':`${sum===1?'The piece is':'All '+sum.toLocaleString('en-US')+' pieces are'} still here. Trying again can't save it twice.`}</div></div>`:'';
  _whr$('whr-kept').textContent=_whr.edit||!sum?'':_whr.noKeep?'Not saved yet. This device can not keep your scans: do not close or reload the page before you save.':'Not saved yet. Your scans stay on this device if the signal drops or the page reloads.';
  _whr$('whr-top').innerHTML=_whr.edit?`<div class="whr-say ask"><div><b>Correcting the receipt of ${_whrE(_whrClock(_whr.edit.rec.at))}.</b><br>The old numbers and your reason stay on it.</div><button type="button" class="whr-btn" data-k="stop">Cancel</button></div>`:look?'<div class="whr-say">Look only. This login can not save a receipt.</div>':'';
}
function _whrDrawLast(){
  const e=_whr$('whr-last');if(!e)return;
  const x=_whr.last,l=x&&x.k==='ok'&&whrLine(_whr.d,x.a,x.z);
  e.className='whr-last '+(l?'ok':x&&x.k==='ask'?'ask':x&&x.k!=='ok'?'bad':'');
  if(l)e.innerHTML=`<div class="whr-r"><div><b>${_whrE(l.name)}</b><div>${_whrE(l.a)}, size <b>${_whrE(l.z)}</b></div></div><div class="whr-n"><div class="whr-big">${whrQty(l)}</div><div>in this size</div></div></div>`;
  else if(x&&x.k==='bad')e.innerHTML=`<b>Barcode not known. Nothing was added.</b><div class="whr-code">${_whrE(x.code)}</div><div class="whr-row"><button type="button" class="whr-btn" data-k="find">Search for the article</button></div>`;
  else if(x&&x.k==='ask')e.innerHTML=`<b>This barcode is on ${x.hits.length===2?'two':x.hits.length} sizes. Nothing was added.</b><div>Which one is in your hand?</div><div class="whr-pick">${x.hits.map((h,i)=>`<button type="button" class="whr-btn" data-k="pick" data-i="${i}">${_whrE(h.name)}, size <b>${_whrE(h.z)}</b><br><span class="whr-how">${_whrE(h.a)}</span></button>`).join('')}</div>`;
  else if(x&&x.k==='no')e.innerHTML=`<b>${_whrE(x.text)}</b>`;
  else if(_whr.bars==='failed')e.innerHTML='<b>The product list could not be read.</b><div>Scanning needs it. Check the connection.</div><div class="whr-row"><button type="button" class="whr-btn" data-k="bars">Try again</button></div>';
  else e.textContent=_whr.bars==='loading'?'Loading the product list.':whrTotal(_whr.d)?'Ready for the next scan.':'Nothing scanned yet.';
}
function _whrDrawList(){
  const G=whrGroups(_whr.d),look=whrCanSave()?'':'disabled';
  const how=l=>[l.s?l.s+' scanned':'',l.t?l.t+' typed':''].filter(Boolean).join(', ');
  _whr$('whr-list').innerHTML=!G.length?'<div class="whr-mut">Scanned pieces show here, grouped by article and size.</div>':G.map(g=>g.a!==_whr.open
    ?`<button type="button" class="whr-fold" aria-expanded="false" data-k="open" data-a="${_whrE(g.a)}"><span>${_whrE(g.name)}</span><span>${g.n} pcs ▾</span></button>`
    :`<div class="whr-art"><header><div>${_whrE(g.name)}<div class="whr-how">${_whrE(g.a)}</div></div><span>${g.n} pcs</span></header>${g.lines.map(l=>{const k=`data-a="${_whrE(l.a)}" data-z="${_whrE(l.z)}"`,z=_whrE(l.z);
      return`<div class="whr-ln${l.at===_whr.d.n?' new':''}"><b>${z}</b><span class="whr-how">${how(l)}</span><button type="button" class="whr-rm" aria-label="Remove size ${z}" data-k="drop" ${k} ${look}>× Remove</button><span class="whr-q"><button type="button" class="whr-btn" aria-label="One less, size ${z}" data-k="step" data-d="-1" ${k} ${look}>−</button><input aria-label="Total for size ${z}" data-q="${z}" data-a="${_whrE(l.a)}" inputmode="numeric" maxlength="4" value="${whrQty(l)}" ${look}><button type="button" class="whr-btn" aria-label="One more, size ${z}" data-k="step" data-d="1" ${k} ${look}>+</button></span></div>`;}).join('')}</div>`).join('')
    +'<div class="whr-how whr-gap">Big stack? Scan one piece, tap its number and type the total for that size. Pieces added with + count as typed.</div>';
}
function _whrDrawSay(){
  const s=_whr.sure,g=_whr.d.gone[_whr.d.gone.length-1];
  _whr$('whr-say').innerHTML=(s?`<div class="whr-say ask" role="alert"><div>${s.cut?`<b>This removes ${s.cut} scanned ${s.cut===1?'piece':'pieces'}. Are you sure?</b><br>`:`<b>Are you sure?</b><br>${s.typed} typed pieces for `}${_whrE(s.name)}, size ${_whrE(s.z)}.</div><div class="whr-row"><button type="button" class="whr-btn" data-k="no">No, change it</button><button type="button" class="whr-btn whr-pri" data-k="yes">Yes, ${s.cut?'make it '+s.n:s.typed}</button></div></div>`:'')
    +(g?`<div class="whr-say"><span>Removed ${_whrPcs(whrQty(g))}, <span class="whr-how">${_whrE(g.name)}, size ${_whrE(g.z)}</span></span><button type="button" class="whr-btn" data-k="back">Undo</button></div>`:'')
    +(_whr.said?`<div class="whr-say">${_whrE(_whr.said)}</div>`:'');
}

/* ── saving ── */
// A write that never answers (weak signal) must not hold the page: after this the person is told and can try again. The id makes a late arrival harmless.
const _whrWait=(p,ms)=>new Promise((ok,no)=>{const t=setTimeout(()=>no(new Error('timeout')),ms);p.then(v=>{clearTimeout(t);ok(v);},e=>{clearTimeout(t);no(e);});});
const _whrWhy=e=>{const c=String(e&&(e.code||e.message)||'');return/permission-denied/.test(c)?'Not saved. This login is not allowed to save it.':/unavailable|offline|timeout|deadline|network/i.test(c)||navigator.onLine===false?'Not saved. There is no connection.':'Not saved. Something went wrong.';};
async function whrSave(){
  if(_whr.busy||!whrCanSave())return;
  if(_whr.sure){_whrDraw();_whr$('whr-say').scrollIntoView({block:'center'});return;}
  const why=whrProblem(_whr.d);
  if(why==='who'){_whr.need=true;_whrDraw();_whr$('whr-who').scrollIntoView({block:'center'});return;}
  if(why)return;
  const by={uid:auth.currentUser.uid,name:session.name};
  if(_whr.edit)return _whrEditSave(by);
  const d=_whr.d,data=whrDoc(d,by),ref=doc(db,'warehouse_receipts',d.id);
  _whr.busy=true;_whr.fail='';_whrDraw();
  try{
    const old=await _whrWait(runTransaction(db,async tx=>{
      const s=await tx.get(ref);if(s.exists())return s.data();
      tx.set(ref,Object.assign({at:serverTimestamp()},data));return null;
    }),20000);
    _whr.busy=false;_whrSaved(d,data,old);
  }catch(e){
    _whr.busy=false;_whr.fail=_whrWhy(e);console.warn('[receive] save:',e&&(e.code||e.message));
    _whrDraw();return;
  }
  _whrFocus();_whrRecs();
}
/** old: what an earlier try had already saved, when this one found it there. */
function _whrSaved(d,data,old){
  const next=whrNew(_whrId());let said='Saved '+_whrPcs(data.total)+'.';
  if(old&&whrTexts(d.lines).join()!==[...old.lines].join()){
    const e=whrAfterEarlier(d,old.lines);next.lines=e.rest;next.n=d.n;next.who=e.rest.length?d.who:'';
    said='An earlier try had already saved '+_whrPcs(old.total)+'.'+(e.rest.length?' The '+_whrPcs(whrTotal(next))+' counted after it are still here.':'')+(e.less?' You took some off after it. An owner has to correct that on the receipt.':'');
  }
  _whr.d=next;_whr.last=_whr.sure=null;_whr.need=false;_whr.said=said;_whr.open=(whrGroups(next)[0]||{}).a||'';
  _whrKeep();if(_whr$('whr-note'))_whr$('whr-note').value=next.note;_whrDraw();showToast('Saved');
}

/* ── today's receipts, and an owner's correction ── */
const _whrMs=at=>at&&at.toMillis?at.toMillis():0;
const _whrClock=at=>{const ms=_whrMs(at);return ms?new Date(ms).toLocaleTimeString('en-GB',{hour:'numeric',minute:'2-digit',hour12:true,timeZone:'Asia/Karachi'}):'just now';};
const _whrDayStart=now=>new Date(Math.floor((now+5*3600000)/86400000)*86400000-5*3600000);   // midnight in Pakistan
async function _whrRecs(){
  _whr.recErr='';_whrDrawRecs();
  try{
    const s=await _whrWait(getDocs(query(collection(db,'warehouse_receipts'),where('at','>=',_whrDayStart(Date.now())),orderBy('at','desc'),limit(100))),20000);
    if(s.metadata&&s.metadata.fromCache)throw new Error('no connection');   // the device's own copy can be a few of them, which must not look like all
    _whr.recs=s.docs.map(x=>Object.assign({},x.data(),{id:x.id}));
  }catch(e){_whr.recErr='Today\'s receipts could not be read.';console.warn('[receive] list:',e&&(e.code||e.message));}
  _whrDrawRecs();
}
function _whrDrawRecs(){
  const e=_whr$('whr-recs');if(!e)return;
  const names=r=>{const L=whrParse(r.lines),by=new Map();L.forEach(l=>{if(!by.has(l.a))by.set(l.a,[]);by.get(l.a).push(l);});return[...by];};
  e.innerHTML=(_whr.recErr?`<div class="whr-say bad" role="alert"><span>${_whrE(_whr.recErr)}</span><button type="button" class="whr-btn" data-k="recs">Try again</button></div>`:'')
    +(_whr.recs?_whr.recs.map(r=>{const G=names(r),on=_whr.openRec===r.id,n=(r.edits||[]).length;
      return`<div class="whr-rec"><button type="button" class="whr-rec-b" data-k="rec" data-id="${_whrE(r.id)}" aria-expanded="${on}"><span><b>${G.map(([a])=>_whrE(_whrName(a))).slice(0,2).join(', ')}${G.length>2?' and '+(G.length-2)+' more':''}</b><span class="whr-how">${_whrE(_whrClock(r.at))}, counted by ${_whrE(r.countedBy)}${n?', corrected':''}</span></span><b>${Number(r.total).toLocaleString('en-US')} ${on?'▴':'▾'}</b></button>${on
        ?`<div class="whr-rec-in">${G.map(([a,L])=>`<div><b>${_whrE(_whrName(a))}</b> <span class="whr-how">${_whrE(a)}</span><div>${L.map(l=>_whrE(l.z)+': '+whrQty(l)).join(', ')}</div></div>`).join('')}${r.note?`<div>Note: ${_whrE(r.note)}</div>`:''}<div class="whr-how">Saved by ${_whrE(r.byName)}</div>${(r.edits||[]).map(x=>`<div class="whr-how">Corrected${x.byName?' by '+_whrE(x.byName):''}: was ${_whrPcs(x.total)}. ${_whrE(x.reason)}</div>`).join('')}${_whrOwner()&&!_whr.edit?`<button type="button" class="whr-btn" data-k="edit" data-id="${_whrE(r.id)}">Correct this receipt</button>`:''}</div>`:''}</div>`;}).join('')
      +(_whr.recs.length>=100?'<div class="whr-how">Only the newest 100 are shown.</div>':!_whr.recs.length&&!_whr.recErr?'<div class="whr-mut">Nothing received yet today.</div>':''):_whr.recErr?'':'<div class="whr-mut">Loading.</div>');
}
/** The receipt opens in the same page, so scanning, searching and removing all work on it. The owner's own count waits. */
function _whrEditStart(id){
  const r=(_whr.recs||[]).find(x=>x.id===id);if(!r||!_whrOwner()||_whr.edit)return;
  const d=whrNew(id);whrParse(r.lines).forEach(l=>{d.lines.push(Object.assign(l,{name:_whrName(l.a),at:++d.n}));});d.who=r.countedBy;d.note=r.note||'';
  _whr.edit={rec:r,mine:_whr.d,reason:''};_whrEditShow(d);
  _whrReason();_whr$('whr').scrollIntoView({block:'start'});
}
function _whrReason(){
  const e=_whr$('whr-why'),x=_whr.edit;if(!x){e.innerHTML='';return;}
  e.innerHTML='<div class="whr-gap"><label for="whr-reason">Reason for the correction *</label><input id="whr-reason" class="whr-inp" maxlength="299" autocomplete="off"></div>';
  const i=_whr$('whr-reason');i.value=x.reason;i.oninput=()=>{x.reason=i.value;};
}
function _whrEditShow(d){
  _whr.d=d;_whr.last=_whr.sure=null;_whr.fail=_whr.said='';_whr.need=false;_whr.open=(whrGroups(d)[0]||{}).a||'';
  _whr$('whr-note').value=d.note;_whrDraw();_whrDrawRecs();
}
function _whrEditStop(said){const mine=_whr.edit.mine;_whr.edit=null;_whrReason();_whrEditShow(mine);if(said){_whr.said=said;_whrDraw();}_whrFocus();}
async function _whrEditSave(by){
  const d=_whr.d,was=_whr.edit.rec;by.reason=_whr.edit.reason.trim();
  if(!by.reason){_whr$('whr-reason').focus();showToast('Write the reason.',true);return;}
  if(whrTexts(d.lines).join()===[...was.lines].join()&&d.who===was.countedBy&&d.note.trim()===was.note)return showToast('Nothing was changed.',true);
  by.at=Date.now();_whr.busy=true;_whr.fail='';_whrDraw();
  const ref=doc(db,'warehouse_receipts',was.id);
  try{
    await _whrWait(runTransaction(db,async tx=>{
      const s=await tx.get(ref),live=s.exists()&&s.data();
      if(!live||(live.edits||[]).length!==(was.edits||[]).length)throw new Error('changed-meanwhile');
      tx.update(ref,Object.assign({editedAt:serverTimestamp()},whrEdit(live,d,by)));
    }),20000);
    _whr.busy=false;if(_whr$('whr'))_whrEditStop('The receipt is corrected.');else{_whr.d=_whr.edit.mine;_whr.edit=null;}
  }catch(e){
    _whr.busy=false;_whr.fail=/changed-meanwhile/.test(String(e&&e.message))?'Not saved. This receipt was corrected already. Cancel, and open it again.':_whrWhy(e);
    console.warn('[receive] correction:',e&&(e.code||e.message));_whrDraw();return;
  }
  _whrRecs();
}
// The same login in a second tab counts into the same draft: a change there shows here, so the two can never save different halves of it.
if(typeof window!=='undefined'&&window.addEventListener)window.addEventListener('storage',ev=>{
  if(!_whr.d||_whr.busy||_whr.edit||ev.key!==WHR_KEY+_whr.of)return;
  _whr.d=_whrRead();_whr.last=_whr.sure=null;_whrDraw();const n=_whr$('whr-note');if(n)n.value=_whr.d.note;
});
if(typeof document!=='undefined'&&typeof scbCatch==='function')scbCatch({takes:(code,el)=>!!_whr$('whr')&&whrCanSave()&&el.id!=='whr-scan',go:code=>_whrGo(code)});
if(typeof module!=='undefined'&&module.exports)module.exports={WHR_PILOT_USERS,whrCanSave,whrCanLook};
