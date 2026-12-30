/* po-suggest.js: the suggestions of New PO, what to make next, late products first, and the search over every product. While a PO is open it is the narrow list beside the form.
   The page, the form and what is typed belong to js/po-new.js, which calls spoShell, spoStart, spoSide, spoFind, spoMode and spoStop. A phone shows the list only. Prefix: spo.
   Counts nothing: the numbers are the plan of Inventory Intel's "Make next" (ponSellLoad, js/po-new.js), the order, the lateness and the words are in js/po-work-core.js.
   Reads nothing by itself but what the form reads. Look: css/workbench.css. docs/claude/po-flow.md, "New PO". */
const _SPO_SPEED=42,_SPO_MORE=30,_SPO_TICK=2000;   // pixels a second, rows, ms between two looks at the POs in memory
const _SPO_SHOW=[['all','All'],['late','Late'],['soon','Soon'],['ok','Enough'],['small','Small top-ups'],['draft','Draft already made'],['none','No numbers']];
/* q: what is searched. mode: the next pick is the product of a 'sample', or takes the place of the product of the open draft ('swap'). side: the form is open, the list is the rail.
   rows: what is on the screen. gone: the open product just became a draft. hold: why the train stands still; user = the Pause button */
let _spo={show:'all',n:_SPO_MORE,q:'',mode:'',side:false,gone:false,rows:[],from:null,G:null,key:'',timer:0,off:null,eye:null,anim:null,w:0,sig:'',hold:{}};
const _spoE=k=>document.getElementById('spo-'+k),_spoHere=()=>currentPage==='po-create'&&!!document.getElementById('spo');
const _spoN=(n,one)=>Math.round(n).toLocaleString('en-US')+' '+one+(n===1?'':'s');

/* ── the frame ── */
const spoShell=()=>`<section id="spo" aria-label="Suggestions">
  <div class="spo-head"><div><h1>New PO</h1><p class="wb-mute" id="spo-sum"></p></div><div id="spo-fresh"></div></div>
  <div class="spo-find"><input class="wb-in" id="spo-q" type="search" aria-label="Find any product by name, code or colour" placeholder="Find any product by name, code or colour" autocomplete="off" spellcheck="false" value="${_ponEsc(_spo.q)}">${poFlowIsPc()?'<button type="button" class="wb-btn wb-press" id="spo-smp" data-do="sample" aria-pressed="false">Make a sample</button>':''}</div>
  <div id="spo-mode" role="status"></div><div id="pon-rest"></div><div id="pon-owed"></div>
  <div class="wb-notes" id="spo-notes"></div>
  <section id="spo-train" aria-label="Late now" hidden><div class="spo-bar"><h2>Late now</h2><div id="spo-tb"><button type="button" class="wb-btn wb-press" data-t="-1" aria-label="Previous">‹</button><button type="button" class="wb-btn wb-press" id="spo-pause" data-t="0">Pause</button><button type="button" class="wb-btn wb-press" data-t="1" aria-label="Next">›</button></div></div>
    <div class="spo-vp" id="spo-vp" role="region" aria-label="Moving row of late products"></div></section>
  <div id="spo-list"></div></section>`;
function spoStart(){
  spoStop();if(!_spoHere())return;
  _spo.sig='';
  const off=_spo.off=new AbortController(),o={signal:off.signal},vp=_spoE('vp'),R=document.getElementById('spo');
  R.addEventListener('click',_spoClick);R.addEventListener('keydown',_spoKeys);
  R.addEventListener('input',e=>{if(e.target.id==='spo-q')spoFind(e.target.value);});R.addEventListener('change',e=>{if(e.target.id==='spo-sel')_spoShow(e.target.value);});
  vp.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse')_spoHold('over',true);});vp.addEventListener('pointerleave',()=>_spoHold('over',false));
  let x0=0;vp.addEventListener('pointerdown',e=>{x0=e.clientX;if(e.pointerType!=='mouse')_spoHold('user',true);});
  vp.addEventListener('pointerup',e=>{const d=e.clientX-x0;if(_spo.anim&&e.pointerType!=='mouse'&&Math.abs(d)>40)_spoHop(d<0?1:-1);});
  vp.addEventListener('focusin',e=>{_spoHold('focus',true);const b=e.target.closest('.spo-card');if(!_spo.anim||!b||!b.matches(':focus-visible'))return;const r=b.getBoundingClientRect(),v=vp.getBoundingClientRect();vp.scrollLeft=0;if(r.left<v.left||r.right>v.right)_spoGo(b.offsetLeft-20,true);});
  vp.addEventListener('focusout',()=>_spoHold('focus',false));
  document.addEventListener('visibilitychange',()=>{_spoHold('hidden',document.hidden);if(!document.hidden)_spoTick();},o);
  matchMedia('(prefers-reduced-motion:reduce)').addEventListener('change',()=>{_spo.sig='';_spoPaint();},o);
  window.addEventListener('resize',()=>{_spo.sig='';if(_spo.G)_spoTrain();},o);
  _spo.eye=new IntersectionObserver(l=>l.forEach(e=>{if(e.target===vp)_spoHold('away',!e.isIntersecting);else e.target.classList.toggle('live',e.isIntersecting);}));_spo.eye.observe(vp);
  _spo.hold={user:_spo.hold.user,hidden:document.hidden};_spo.key=_spoKey();_spo.timer=setInterval(_spoTick,_SPO_TICK);
  spoPaint();_plibLoad().then(spoLoad);spoLoad();
}
function spoStop(){   // the page was left, or is drawn again: nothing goes on running
  const S=_spo;clearInterval(S.timer);S.timer=0;if(S.off)S.off.abort();if(S.eye)S.eye.disconnect();if(S.anim)S.anim.cancel();S.off=S.eye=S.anim=null;
}
const spoReset=()=>{Object.assign(_spo,{show:'all',n:_SPO_MORE,q:'',mode:'',side:false,gone:false,from:null});};   // the next visit starts with the whole list
/* What can change under the page without a word: a PO in memory, the library, the day, the age of the numbers. Looked at, never read from the database. */
const _spoKey=()=>{const t=ponStockAt();return[_plibPosOk()?powPoSig(allPOs):'-',_siPktDate(0),_siLinesPartial()+_siFull.st,t&&t[0],!!t&&powOld(t[0],Date.now())].join('|');};
function _spoTick(){if(!_spoHere()){ponLeave();return;}if(document.hidden)return;if(_ponSellRun&&ponSlow()&&!_spo.G)_spoPaint();const k=_spoKey();if(k!==_spo.key){_spo.key=k;spoLoad();}}
function spoLoad(){if(!_spoHere())return Promise.resolve();const p=ponSellLoad();return p.then(()=>{_spo.key=_spoKey();spoPaint();});}
/* The form opened (on), or the whole list is back. code: the product of the form. Back on the list the focus is on its row, or on the next one when it just became a draft. */
function spoSide(on,code){
  const S=_spo,L=S.gone&&S.G?powShow(S.G,S.show):S.rows,i=L.findIndex(r=>_spoCode(r)===code),gone=S.gone,was=S.side,opened=on&&!was;S.gone=false;if(!on)S.sig='';
  if(gone){Object.assign(S,{q:'',mode:''});_spoE('q').value='';}
  if(on&&S.q&&L.length<2){S.q='';_spoE('q').value='';}                      // the only one found is open now: the list shows the suggestions again
  const to=!on&&(gone&&i>=0?L[i+1]||L[i-1]:L[i]);if(gone&&i>=S.n-1)S.n+=_SPO_MORE;
  S.side=on;_spoPaint();
  if(on){const e=_spoE('list').querySelector('[aria-current]');const l=_spoE('list');if(e&&opened){l.scrollTop=0;l.scrollTop=e.getBoundingClientRect().top-l.getBoundingClientRect().top-e.offsetHeight-l.querySelector('.spo-bar').offsetHeight;}return;}
  if(!was)return;                                                            // the page was just opened: nothing takes the focus
  const e=to&&_spoE('r-'+to.code);if(!e){window.scrollTo(0,0);_spoE('q').focus({preventScroll:true});return;}
  e.focus({preventScroll:true});window.scrollTo(0,0);if(e.getBoundingClientRect().bottom>innerHeight-60)e.scrollIntoView({block:'center'});
}
function spoFind(q){Object.assign(_spo,{q,n:_SPO_MORE});const e=_spoE('q');if(e.value!==q)e.value=q;_spoPaint();if(_spo.side)_spoE('list').scrollTop=0;}
function spoMode(k){_spo.mode=k;_spoPaint();if(k)_spoE('q').focus({preventScroll:true});}
function _spoShow(k){Object.assign(_spo,{show:k,n:_SPO_MORE});_spoPaint();if(_spo.side)_spoE('list').scrollTop=0;}

/* ── what is on it ── */
const _spoCode=r=>r.F&&r.F.code||r.code;
/* What a product is before it can be on a PO, in quiet words: no code, retired, or how many details are missing. The form asks for them. */
const _spoNote=F=>!F?'':!F.code?'Needs a code first':F.retired?'Retired':F.miss.length?`${F.miss.length} ${F.miss.length===1?'detail':'details'} missing`:'';
function _spoFact(code){   // the product in the library, the way the form sees it
  const M=_plibModel(),it=M.by.get(code)||M.by.get(code+'-T');return it?_spoOf(it):null;
}
function _spoOf(it){
  const F=ponFacts(it,{pos:_plibPosOk(),now:Date.now()});return Object.assign(F,{name:_plibBase(F.name),img:F.imgs[0]||''});
}
function _spoSkip(code){   // no PO is ever made of it: a cap, a retired product, jeans and waist sizes
  const M=_plibModel(),it=M.by.get(code)||M.by.get(code+'-T');return it?it.ret||_plibCap(it)||STK.noMake.includes(it.group):STK.noMake.includes(_plibKind(code,'',false)[0]);
}
function spoPaint(){
  if(!_spoHere())return;
  const R=_ponSellR;_spo.G=R.st==='ok'?powSuggest(R.plan,_spoFact,_spoSkip):null;
  _spoPaint();
}
function _spoPut(k,h){   // only what differs, and the focus stays where it was
  const e=_spoE(k),a=document.activeElement,f=e&&a&&e.contains(a)?a.id:'';if(!e||e._h===h)return false;
  e._h=h;e.innerHTML=h;const b=f&&document.getElementById(f);if(b)b.focus({preventScroll:true});return true;
}
/* Every product of the library that has all the words, the exact code first, then the best sellers. */
function _spoHits(q){
  const w=q.split(/\s+/);return _plibBest(_ponPool()).filter(i=>w.every(x=>i.text.includes(x))).sort((a,b)=>(b.code.toLowerCase()===q)-(a.code.toLowerCase()===q)||(a.ret||!a.code)-(b.ret||!b.code));   // retired ones and those without a code come last
}
function _spoPaint(){
  if(!_spoHere())return;
  const S=_spo,R=_ponSellR,G=S.G,E=_ponEsc,P=G&&R.plan,q=S.q.trim().toLowerCase(),side=S.side,smp=_spoE('smp');
  _spoE('q').placeholder=side||!poFlowIsPc()?'Find any product':'Find any product by name, code or colour';if(smp)smp.setAttribute('aria-pressed',S.mode==='sample');
  _spoPut('mode',S.mode?`<p class="wb-note"><b>${S.mode==='swap'?`Pick the new product of ${E(_ponS.edit)}.`:'Pick the product of the sample.'}</b> <button type="button" class="wb-link" id="spo-off" data-do="off">Cancel</button></p>`:'');
  if(!side){_spoPut('fresh',ponFreshHtml(Date.now(),'spo-again'));_spoPut('sum',!G?R.wait?'Reading the stock and the sales. You can search already.':'':!G.n.all?'Nothing needs a PO today.':`${_spoN(G.n.all,'product')} to make, ${G.n.late} already late.`);_spoPut('notes',G?_spoNotes(G,P):'');}
  _spoTrain();
  if(q){
    const D=_plibD||{},ok=D.art||D.shop,hits=ok?_spoHits(q):[];S.rows=hits.slice(0,S.n).map(i=>i.code?powRowOf(G,P,_spoOf(i)):{code:i.id,F:_spoOf(i),m:{why:''}});
    _spoPut('list',`<div class="spo-bar"><h2><span role="status">${ok?hits.length?_spoN(hits.length,'product')+' found':'No product found':_plibRun?'Loading the Product Library':'The products could not be loaded'}</span></h2></div>${hits.length?_spoRows(P,S.rows):ok?'<p class="spo-none">Try fewer words.</p>':_plibRun?'':'<div class="spo-none"><button type="button" class="wb-btn wb-press" id="spo-lib" data-do="lib">Try again</button></div>'}${_spoMore(hits.length)}${ok&&poFlowIsPc()&&S.mode!=='swap'?'<p class="spo-none">Not in the list? <button type="button" class="wb-link" id="spo-new" data-do="new">Make a new product</button></p>':''}`);
  }else if(!G){
    S.rows=[];_spoPut('list',R.wait?`<p class="wb-note spo-slow" role="status"${ponSlow()?'':' hidden'}>${_ponEsc(ponSlow())}</p><div class="spo-skel" role="status" aria-label="Reading the numbers">${'<i></i>'.repeat(7)}</div>`:`<div class="spo-none" role="alert"><p><b>The list cannot be made now.</b> ${E(R.why)}</p><p>Search still works.</p>${R.again?'<button type="button" class="wb-btn wb-press" id="spo-retry" data-do="again">Try again</button>':''}</div>`);
  }else{
    const L=powShow(G,S.show),opt=_SPO_SHOW.map(([k,t])=>[k,`${t} ${G.n[k]}`]);S.rows=L.slice(0,S.n);
    _spoPut('list',(side?`<div class="spo-bar"><label class="spo-sel"><span>Show</span> <select class="wb-in" id="spo-sel">${opt.map(([k,t])=>`<option value="${k}"${S.show===k?' selected':''}>${t}</option>`).join('')}</select></label><div class="spo-sh" aria-hidden="true"><span>Product</span><span>Pieces</span></div></div>`
      :`<div class="spo-bar"><h2>All products by priority</h2><div class="spo-flt" role="group" aria-label="Show">${opt.map(([k,t])=>`<button type="button" id="spo-f-${k}" data-f="${k}" aria-pressed="${S.show===k}">${t}</button>`).join('')}</div></div>`)
      +(L.length?_spoRows(P,S.rows):`<p class="spo-none">${S.show==='all'?'Nothing needs a PO today.':'Nothing here now.'}</p>`)+_spoMore(L.length));
  }
  if(S.eye)document.querySelectorAll('#spo-list .spo-row .wb-dot.red').forEach(e=>S.eye.observe(e));
}
const _spoMore=n=>n>_spo.rows.length?`<button type="button" class="wb-btn wb-press" id="spo-more" data-do="more">Show 30 more of ${n}</button>`:'';
function _spoNotes(G,P){
  const s=P.state,note=(t,c)=>`<p class="wb-note${c?' '+c:''}">${t}</p>`,one=G.noSeason===1;
  return(G.noSeason?note(`<b>${_spoN(G.noSeason,'product')} ${one?'has':'have'} no season yet, so ${one?'it is':'they are'} not counted here.</b> <a class="wb-link" ${stkpLibLink(_plibOwner()?'tags/load':'')}>Set the seasons in the Product Library</a>`,'warn'):'')
    +(!_ponSellR.part?'':_siFull.st==='loading'?note('Reading the older sales.'):note(`<b>${_siFull.st==='failed'?'The older sales could not be read.':'Only the last 90 days of sales are read.'}</b> Some products are not counted yet. <button type="button" class="wb-link" id="spo-older" data-do="older">Read the older sales</button>`))
    +(_plibPosOk()&&s.pos==='ok'?'':note('The POs did not load. Pieces that are already on order are not taken off, and a product with a draft can still be on this list.','warn'))
    +(s.ignore==='error'?note('The ignore list could not be read, so ignored products are shown too.','warn'):'');
}
function _spoRows(P,L){
  const slim=_spo.side,all=_spo.show==='all'&&!_spo.q.trim();
  return(!slim&&L.some(r=>r.it)?'<div class="spo-lh" aria-hidden="true"><span></span><span></span><span>Product</span><span>Why</span><span class="fx"><span>Sells a day</span><span>Lasts</span><span>Making</span><span>On order</span></span><span>Stock, and pieces to make</span></div>':'')
    +`<ol class="spo-rows">${L.map((r,i)=>(all&&powSmall(r)&&(!i||!powSmall(L[i-1]))?`<li class="spo-grp"><b>Small top-ups</b> <span class="wb-mute">Under ${STK.minPO} pieces counted, too few for a PO of their own.</span></li>`:'')+(slim?_spoSlim(P,r):_spoRow(P,r))).join('')}</ol>`;
}
const _spoDot=r=>`<i class="wb-dot ${{late:'red',soon:'amber'}[r.it&&!powSmall(r)?r.late.level:'']||(r.it&&!powSmall(r)?'green':'')}"></i>`;
const _spoPic=r=>{const u=r.F&&_plibImg(r.F.img,160);return`<span class="wb-pic">${u?`<img src="${_ponEsc(u)}" alt="" loading="lazy" decoding="async">`:''}</span>`;};
const _spoName=r=>r.F?r.F.name:r.it?r.it.name:r.m.name||r.code;
/* What a press does: an open draft on the list opens its PO; a searched product, and any pick for a sample or a change, always goes into the form. */
const _spoTo=r=>r.d&&!_spo.q.trim()&&!_spo.mode?`data-po="${_ponEsc(r.d[0].fbKey||r.d[0].id)}"`:`data-go="${_ponEsc(r.code)}"`;
const _spoWhat=(r,w)=>_ponEsc(`${r.rank?'Number '+r.rank+', ':''}${_spoName(r)}${r.F&&r.F.colour?', '+r.F.colour:''}. ${w?w+'. ':''}${/^data-po/.test(_spoTo(r))?'See '+r.d[0].id:_spo.mode?'Pick it':!r.F||r.F.code?'Make a PO':'Open it in the Product Library'}`);
function _spoSlim(P,r){   // beside the form: rank, picture, name and colour, reason, pieces
  const w=powWhy(r,_ponSellR.part)[0]||'',n=r.d?_ponNum(r.d[0].qty):r.fit?r.fit.total:0,on=_spoCode(r)===_ponS.code;
  return`<li class="spo-slim"${on?' aria-current="true"':''}><button type="button" class="spo-go" id="spo-r-${_ponEsc(r.code)}" ${_spoTo(r)} aria-label="${_spoWhat(r,w+(n?`. ${_spoN(n,'piece')}`:''))}"><span class="rk">${r.rank||''}</span>${_spoPic(r)}<span class="nm"><b>${_ponEsc(_spoName(r))}</b> ${_ponEsc(r.F&&r.F.colour||'')}</span><small>${r.d?'Draft '+_ponEsc(r.d[0].id):`${_spoDot(r)}${_ponEsc(w||_spoNote(r.F)||_spoCode(r))}`}</small><span class="q">${n?n.toLocaleString('en-US'):''}</span></button></li>`;
}
function _spoRow(P,r){
  const E=_ponEsc,it=r.it,F=r.F,id=E(r.code),pc=poFlowIsPc(),d=r.d,w=powWhy(r,_ponSellR.part),lost=it&&it.lostDay>0&&!_siMoneyHidden()?`Losing up to ${_stkpRs(it.lostDay)} a day`:'',more=[...w[1],lost].filter(Boolean);
  const nm=`<b>${E(_spoName(r))}</b><small>${E([F&&F.colour,F?F.code:r.code].filter(Boolean).join(', '))}</small>`,go=pc||/^data-po/.test(_spoTo(r));
  const tags=(_spoNote(F)?`<small>${_spoNote(F)}</small>`:'')+(powSmall(r)?'<span class="wb-tag">Small top-up</span>':'')+(d?`<span class="wb-tag">Draft ${E(d.map(p=>p.id).join(', '))}</span>`:'');
  const old=F&&F.oldies.length?`<small>Old PO still moving: ${F.oldies.slice(0,3).map(p=>E(p.id)).join(', ')}. Not counted.</small>`:'';
  return`<li class="spo-row${it?'':' nonum'}"><span class="rk">${r.rank?'#'+r.rank:''}</span>${_spoPic(r)}<div class="nm">${go?`<button type="button" class="spo-go" id="spo-r-${id}" ${_spoTo(r)} aria-label="${_spoWhat(r,w[0])}">${nm}</button>`:`<span>${nm}</span>`}${tags}${old}${go?'':'<small class="spo-pc">Make it on a PC</small>'}</div>
    <div class="why">${w[0]?`${_spoDot(r)}<div><b>${E(w[0])}</b>${more.length?`<small>${E(more.join('. '))}.</small>`:''}${d?`<small>${E(d[0].id)} has ${_spoN(_ponNum(d[0].qty),'piece')}. It is counted as on order when cutting starts.</small>`:''}${r.m&&r.m.why==='No season yet'?'<small>Set its season under "Product details" to get a number.</small>':''}</div>`:''}</div>${it?_spoNums(r):''}</li>`;
}
function _spoNums(r){   // what the app knows of a product, without a click
  const it=r.it,f=r.fit,mk=it.making,z=it.sizes.filter(x=>!x.off),n=x=>x==null?'?':Math.round(x).toLocaleString('en-US'),none='<span class="wb-mute">None</span>',c=(t,v)=>`<div class="c"><small>${t}</small> ${v}</div>`;
  const lasts=it.stock===0?'Sold out':r.late.none?r.late.none.length>2?r.late.none.length+' sizes out':_ponEsc(r.late.none.join(', '))+' out':r.late.low?`${r.late.low[0]?_ponEsc(r.late.low[0])+', ':''}${_powDays(r.late.low[1])}`:'Not known';
  return`<div class="fx">${c('Sells a day',_stkpD1(it.pace))}${c('Lasts',lasts)}${c('Making',(mk.sure?'':'About ')+_powDays(mk.days))}${c('On order',it.p.pos===null?'Not known':it.onOrder>0?n(it.onOrder):none)}</div>
    <table class="spo-z" aria-label="Stock and pieces to make by size"><thead><tr><td></td>${z.map(x=>`<th scope="col">${_ponEsc(x.z)}</th>`).join('')}<th scope="col">All</th></tr></thead><tbody><tr><th scope="row">Stock</th>${z.map(x=>`<td${x.q!=null&&x.q<=0?' class="out"':''}>${n(x.q)}</td>`).join('')}<td${it.stock===0?' class="out"':''}>${n(it.stock)}</td></tr><tr class="mk"><th scope="row">Make</th>${z.map(x=>`<td>${f&&f.sizes[x.z]||''}</td>`).join('')}<td>${f?n(f.total):'None'}</td></tr></tbody>${f?`<caption>${_ponEsc(powFitSay(f).join('. '))}.</caption>`:''}</table>`;
}

/* ── the train: one row moved by one transform, so the browser moves it without drawing it again ── */
const _spoStill=()=>matchMedia('(prefers-reduced-motion:reduce)').matches;
function _spoCard(r,copy){
  const E=_ponEsc,pc=poFlowIsPc(),t=pc?'button':'div';
  return`<${t} class="spo-card"${pc?` type="button" data-go="${E(r.code)}"${copy?' tabindex="-1"':` id="spo-c-${E(r.code)}" aria-label="${E(`Number ${r.rank}, ${_spoName(r)}. ${r.late.head}. ${r.fit?`Make ${_spoN(r.fit.total,'piece')}. `:''}Make a PO`)}"`}`:''}><span class="rk">#${r.rank}</span>${_spoPic(r)}<span class="nm"><b>${E(_spoName(r))}</b> ${E(r.F&&r.F.colour||'')}</span><span class="why">${_spoDot(r)}<b>${E(r.late.head)}</b></span>${pc?'':'<small class="spo-pc">Make it on a PC</small>'}</${t}>`;
}
function _spoTrain(){
  const S=_spo;if(S.side)return;                                             // hidden beside the form: it has no width there
  const L=S.G&&!S.q.trim()&&!S.mode?S.G.train:[],t=ponStockAt(),still=_spoStill()||L.length<4||!t||powOld(t[0],Date.now()),vp=_spoE('vp'),cards=L.map(r=>_spoCard(r)).join(''),sig=still+cards;
  _spoE('train').hidden=!L.length;if(sig===S.sig)return;
  const was=S.anim&&S.sig?_spoPos():0,a=document.activeElement,f=vp.contains(a)?a.id:'';if(S.anim)S.anim.cancel();S.anim=null;S.sig=sig;
  vp.classList.toggle('still',still);_spoE('pause').hidden=still;
  if(still)vp.innerHTML=`<div class="spo-track">${cards}</div>`;
  else{
    const back='<span class="again">Back to<b>#1</b></span>',set=c=>`<div class="spo-set"${c?' aria-hidden="true"':''}>${c?L.map(r=>_spoCard(r,true)).join(''):cards}${back}</div>`;
    vp.innerHTML=`<div class="spo-track">${set(false)}${set(true)}</div>`;const k=vp.firstElementChild,w=S.w=k.children[1].offsetLeft-k.children[0].offsetLeft,n=Math.ceil(Math.max(screen.width,innerWidth)/w);
    if(n>1)k.insertAdjacentHTML('beforeend',set(true).repeat(n-1));
    S.anim=k.animate([{transform:'translateX(0)'},{transform:`translateX(${-w}px)`}],{duration:w/_SPO_SPEED*1000,iterations:Infinity});if(was)S.anim.currentTime=was%w/_SPO_SPEED*1000;_spoRun();
  }
  _spoE('tb').hidden=still&&vp.scrollWidth<=vp.clientWidth+1;
  const b=f&&document.getElementById(f);if(b)b.focus({preventScroll:true});
}
function _spoRun(){const S=_spo,p=_spoE('pause');if(!S.anim)return;if(Object.values(S.hold).some(Boolean))S.anim.pause();else S.anim.play();if(p)p.textContent=S.hold.user?'Play':'Pause';}
function _spoHold(k,v){_spo.hold[k]=v;_spoRun();}
const _spoPos=()=>{const w=_spo.w;return((_spo.anim.currentTime/1000*_SPO_SPEED)%w+w)%w;};
function _spoGo(x,fast){   // to a place on the row, the short way
  const a=_spo.anim,w=_spo.w,from=_spoPos(),t0=performance.now(),f=t=>{const k=fast?1:Math.min(1,Math.max(0,(t-t0)/260)),e=1-(1-k)**3;if(a!==_spo.anim||!a)return;a.currentTime=(((from+(x-from)*e)%w+w)%w)/_SPO_SPEED*1000;if(k<1)requestAnimationFrame(f);};
  f(fast?0:t0);
}
function _spoHop(d){   // one card on, or one back; round the end
  const vp=_spoE('vp'),c=vp.querySelectorAll('.spo-card'),step=c.length>1?c[1].offsetLeft-c[0].offsetLeft:0;
  if(!_spo.anim){vp.scrollBy({left:d*step,behavior:_spoStill()?'auto':'smooth'});return;}
  const n=_spo.G.train.length,x=_spoPos();_spoGo(d>0?(x>=(n-1)*step-1?_spo.w:(Math.floor((x+1)/step)+1)*step):x<1?(n-1)*step-_spo.w:(Math.ceil((x-1)/step)-1)*step);
}

/* ── pressing ── */
function _spoKeys(e){   // from the search into the list, and along it
  const q=e.target.id==='spo-q',L=[...document.querySelectorAll('#spo-list .spo-go')],i=L.indexOf(e.target),d={ArrowDown:1,ArrowUp:-1}[e.key];
  if(q&&e.key==='Enter'&&_spo.q.trim()&&L[0]){e.preventDefault();L[0].click();}
  else if(d&&(q||i>=0)){e.preventDefault();const n=q?d>0&&L[0]:i+d<0?_spoE('q'):L[i+d];if(n){n.focus({preventScroll:true});n.scrollIntoView({block:'nearest'});}}
}
function _spoClick(e){
  const b=e.target.closest('button');if(!b||b.getAttribute('aria-disabled')==='true')return;
  const d=b.dataset,G=_spo.G;
  if(d.t!==undefined){if(d.t==='0')_spoHold('user',!_spo.hold.user);else _spoHop(Number(d.t));return;}
  if(d.f){_spoShow(d.f);return;}
  if(d.po){window.openPODetail(d.po);return;}
  if(d.go){const r=[..._spo.rows,...G?G.train:[]].find(x=>x.code===d.go);if(r){_spo.from=b.closest('li')||b;ponTake(r,_spo.mode);}return;}
  if(d.do==='more'){const n=_spo.n;_spo.n+=_SPO_MORE;_spoPaint();const x=document.querySelectorAll('#spo-list .spo-go')[n];if(x)x.focus({preventScroll:true});}
  if(d.do==='sample')spoMode(_spo.mode==='sample'?'':'sample');
  if(d.do==='new')_ponMake('',_spo.mode);
  if(d.do==='off'){spoMode('');_spoE('q').focus({preventScroll:true});}
  if(d.do==='fresh')ponRefresh();
  if(d.do==='lib'){const p=_plibLoad('failed');_spoPaint();p.then(spoLoad);}
  if(d.do==='older'){_siFullStart(true);_spoPaint();}   // the same read that "Make next" does when it is opened
  if(d.do==='again'){const p=ponSellAgain();_ponSellR={st:'load',wait:true,why:''};_spoPaint();Promise.all([p,_plibLoad('failed')]).then(spoLoad);}
}
