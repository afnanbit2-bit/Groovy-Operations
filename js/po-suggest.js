/* po-suggest.js: the suggestions of New PO, what to make next, late products first, and the search over every product. While a PO is open it is the narrow list beside the form.
   The page, the form and what is typed belong to js/po-new.js, which calls spoShell, spoStart, spoSide, spoFind, spoMode and spoStop. A phone shows the list only. Prefix: spo.
   Counts nothing: the numbers are the plan of Inventory Intel's "Make next" (ponSellLoad, js/po-new.js), the order, the lateness and the words are in js/po-work-core.js.
   Reads nothing by itself but what the form reads. Look: css/workbench.css. docs/claude/po-flow.md, "New PO". */
const _SPO_SPEED=42,_SPO_MORE=30,_SPO_TICK=2000;   // pixels a second, rows, ms between two looks at the POs in memory
const _SPO_SHOW=[['all','All'],['late','Late'],['soon','Soon'],['ok','Enough'],['small','Small top-ups'],['draft','Draft already made'],['none','No numbers']];
/* q: what is searched. mode: the next pick is the product of a 'sample', or takes the place of the product of the open draft ('swap'). side: the form is open, the list is the rail.
   rows: what is on the screen. gone: the open product just became a draft. hold: why the train stands still; user = the Pause button. kit: the new look's list, set while it is on the screen */
let _spo={show:'all',n:_SPO_MORE,q:'',mode:'',side:false,gone:false,rows:[],from:null,G:null,key:'',timer:0,off:null,eye:null,anim:null,w:0,sig:'',hold:{},kit:null};
const _spoE=k=>document.getElementById('spo-'+k),_spoHere=()=>currentPage==='po-create'&&!!document.getElementById('spo');
const _spoN=(n,one)=>Math.round(n).toLocaleString('en-US')+' '+one+(n===1?'':'s');

/* ── the frame ── */
const spoShell=()=>_spoKitWant()?'<section id="spo" class="spo-kit" aria-label="Suggestions"></section>':`<section id="spo" aria-label="Suggestions">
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
  const off=_spo.off=new AbortController(),o={signal:off.signal},R=document.getElementById('spo');
  R.addEventListener('keydown',_spoKeys);
  document.addEventListener('visibilitychange',()=>{_spoHold('hidden',document.hidden);if(!document.hidden)_spoTick();},o);
  if(!_spo.kit)_spoHear(R,o);
  _spo.hold={user:_spo.hold.user,hidden:document.hidden};_spo.key=_spoKey();_spo.timer=setInterval(_spoTick,_SPO_TICK);
  spoPaint();_plibLoad().then(spoLoad);spoLoad();
}
function _spoHear(R,o){   // today's list: its presses, its boxes and the moving row
  const vp=_spoE('vp');
  R.addEventListener('click',_spoClick);
  R.addEventListener('input',e=>{if(e.target.id==='spo-q')spoFind(e.target.value);});R.addEventListener('change',e=>{if(e.target.id==='spo-sel')_spoShow(e.target.value);});
  vp.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse')_spoHold('over',true);});vp.addEventListener('pointerleave',()=>_spoHold('over',false));
  let x0=0;vp.addEventListener('pointerdown',e=>{x0=e.clientX;if(e.pointerType!=='mouse')_spoHold('user',true);});
  vp.addEventListener('pointerup',e=>{const d=e.clientX-x0;if(_spo.anim&&e.pointerType!=='mouse'&&Math.abs(d)>40)_spoHop(d<0?1:-1);});
  vp.addEventListener('focusin',e=>{_spoHold('focus',true);const b=e.target.closest('.spo-card');if(!_spo.anim||!b||!b.matches(':focus-visible'))return;const r=b.getBoundingClientRect(),v=vp.getBoundingClientRect();vp.scrollLeft=0;if(r.left<v.left||r.right>v.right)_spoGo(b.offsetLeft-20,true);});
  vp.addEventListener('focusout',()=>_spoHold('focus',false));
  matchMedia('(prefers-reduced-motion:reduce)').addEventListener('change',()=>{_spo.sig='';_spoPaint();},o);
  window.addEventListener('resize',()=>{_spo.sig='';if(_spo.G)_spoTrain();},o);
  _spo.eye=new IntersectionObserver(l=>l.forEach(e=>{if(e.target===vp)_spoHold('away',!e.isIntersecting);else e.target.classList.toggle('live',e.isIntersecting);}));_spo.eye.observe(vp);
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
  if(gone){Object.assign(S,{q:'',mode:''});_spoBox('');}
  if(on&&S.q&&L.length<2){S.q='';_spoBox('');}                      // the only one found is open now: the list shows the suggestions again
  const to=!on&&(gone&&i>=0?L[i+1]||L[i-1]:L[i]);if(gone&&i>=S.n-1)S.n+=_SPO_MORE;
  S.side=on;_spoPaint();_spoThen(()=>_spoSight(on,opened,was,to));
}
function _spoSight(on,opened,was,to){   // what comes into sight, and what takes the focus
  const l=_spoE('list');if(!l)return;                                        // the kit is still loading, or the page was left
  if(on){const e=l.querySelector('[aria-current]');if(e&&opened){l.scrollTop=0;l.scrollTop=e.getBoundingClientRect().top-l.getBoundingClientRect().top-e.offsetHeight-(l.querySelector('.spo-bar')||{offsetHeight:0}).offsetHeight;}return;}
  if(!was)return;                                                            // the page was just opened: nothing takes the focus
  const e=to&&_spoE('r-'+to.code);if(!e){window.scrollTo(0,0);_spoE('q').focus({preventScroll:true});return;}
  e.focus({preventScroll:true});window.scrollTo(0,0);if(e.getBoundingClientRect().bottom>innerHeight-60)e.scrollIntoView({block:'center'});
}
function spoFind(q){Object.assign(_spo,{q,n:_SPO_MORE});_spoBox(q);_spoPaint();_spoTop();}
function spoMode(k){_spo.mode=k;_spoPaint();if(k)_spoToBox();}
function _spoShow(k){Object.assign(_spo,{show:k,n:_SPO_MORE});_spoPaint();_spoTop();}
const _spoThen=f=>{if(_spo.kit)setTimeout(f,0);else f();};                   // the new look draws a moment after it is told
const _spoBox=q=>{const e=!_spo.kit&&_spoE('q');if(e&&e.value!==q)e.value=q;};   // its search box is drawn from _spo.q
const _spoToBox=()=>_spoThen(()=>{const e=_spoE('q');if(e)e.focus({preventScroll:true});});
const _spoTop=()=>{const l=_spo.side&&_spoE('list');if(l)l.scrollTop=0;};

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
/* The rows on the screen (_spo.rows). Gives back how many there are in all. */
function _spoPick(){
  const S=_spo,G=S.G,q=S.q.trim().toLowerCase(),D=_plibD||{};
  if(q){const hits=D.art||D.shop?_spoHits(q):[];S.rows=hits.slice(0,S.n).map(i=>i.code?powRowOf(G,G&&_ponSellR.plan,_spoOf(i)):{code:i.id,F:_spoOf(i),m:{why:''}});return hits.length;}
  const L=G?powShow(G,S.show):[];S.rows=L.slice(0,S.n);return L.length;
}
const _spoModeSay=()=>_spo.mode==='swap'?`Pick the new product of ${_ponS.edit}.`:_spo.mode?'Pick the product of the sample.':'';
const _spoSum=(G,R)=>!G?R.wait?'Reading the stock and the sales. You can search already.':'':!G.n.all?'Nothing needs a PO today.':`${_spoN(G.n.all,'product')} to make, ${G.n.late} already late.`;
const _spoFound=(ok,n)=>ok?n?_spoN(n,'product')+' found':'No product found':_plibRun?'Loading the Product Library':'The products could not be loaded';
const _spoHint=()=>_spo.side||!poFlowIsPc()?'Find any product':'Find any product by name, code or colour';
function _spoPaint(){
  if(!_spoHere())return;if(_spo.kit){_spo.kit.draw();return;}
  const S=_spo,R=_ponSellR,G=S.G,E=_ponEsc,P=G&&R.plan,q=S.q.trim().toLowerCase(),side=S.side,smp=_spoE('smp'),N=_spoPick();
  _spoE('q').placeholder=_spoHint();if(smp)smp.setAttribute('aria-pressed',S.mode==='sample');
  _spoPut('mode',S.mode?`<p class="wb-note"><b>${E(_spoModeSay())}</b> <button type="button" class="wb-link" id="spo-off" data-do="off">Cancel</button></p>`:'');
  if(!side){_spoPut('fresh',ponFreshHtml(Date.now(),'spo-again'));_spoPut('sum',_spoSum(G,R));_spoPut('notes',G?_spoNotes(G,P):'');}
  _spoTrain();
  if(q){
    const D=_plibD||{},ok=D.art||D.shop;
    _spoPut('list',`<div class="spo-bar"><h2><span role="status">${_spoFound(ok,N)}</span></h2></div>${N?_spoRows(P,S.rows):ok?'<p class="spo-none">Try fewer words.</p>':_plibRun?'':'<div class="spo-none"><button type="button" class="wb-btn wb-press" id="spo-lib" data-do="lib">Try again</button></div>'}${_spoMore(N)}${ok&&poFlowIsPc()&&S.mode!=='swap'?'<p class="spo-none">Not in the list? <button type="button" class="wb-link" id="spo-new" data-do="new">Make a new product</button></p>':''}`);
  }else if(!G){
    _spoPut('list',R.wait?`<p class="wb-note spo-slow" role="status"${ponSlow()?'':' hidden'}>${_ponEsc(ponSlow())}</p><div class="spo-skel" role="status" aria-label="Reading the numbers">${'<i></i>'.repeat(7)}</div>`:`<div class="spo-none" role="alert"><p><b>The list cannot be made now.</b> ${E(R.why)}</p><p>Search still works.</p>${R.again?'<button type="button" class="wb-btn wb-press" id="spo-retry" data-do="again">Try again</button>':''}</div>`);
  }else{
    const opt=_SPO_SHOW.map(([k,t])=>[k,`${t} ${G.n[k]}`]);
    _spoPut('list',(side?`<div class="spo-bar"><label class="spo-sel"><span>Show</span> <select class="wb-in" id="spo-sel">${opt.map(([k,t])=>`<option value="${k}"${S.show===k?' selected':''}>${t}</option>`).join('')}</select></label><div class="spo-sh" aria-hidden="true"><span>Product</span><span>Pieces</span></div></div>`
      :`<div class="spo-bar"><h2>All products by priority</h2><div class="spo-flt" role="group" aria-label="Show">${opt.map(([k,t])=>`<button type="button" id="spo-f-${k}" data-f="${k}" aria-pressed="${S.show===k}">${t}</button>`).join('')}</div></div>`)
      +(N?_spoRows(P,S.rows):`<p class="spo-none">${S.show==='all'?'Nothing needs a PO today.':'Nothing here now.'}</p>`)+_spoMore(N));
  }
  if(S.eye)document.querySelectorAll('#spo-list .spo-row .wb-dot.red').forEach(e=>S.eye.observe(e));
}
const _spoMore=n=>n>_spo.rows.length?`<button type="button" class="wb-btn wb-press" id="spo-more" data-do="more">Show 30 more of ${n}</button>`:'';
/* What the numbers do not tell: b in bold, then t, then a link or a button. */
function _spoNotesSay(G,P){
  const s=P.state,one=G.noSeason===1;
  return[G.noSeason&&{warn:true,b:`${_spoN(G.noSeason,'product')} ${one?'has':'have'} no season yet, so ${one?'it is':'they are'} not counted here.`,link:'Set the seasons in the Product Library'},
    _ponSellR.part&&(_siFull.st==='loading'?{t:'Reading the older sales.'}:{b:_siFull.st==='failed'?'The older sales could not be read.':'Only the last 90 days of sales are read.',t:'Some products are not counted yet.',older:'Read the older sales'}),
    !(_plibPosOk()&&s.pos==='ok')&&{warn:true,t:'The POs did not load. Pieces that are already on order are not taken off, and a product with a draft can still be on this list.'},
    s.ignore==='error'&&{warn:true,t:'The ignore list could not be read, so ignored products are shown too.'}].filter(Boolean);
}
const _spoLib=()=>stkpLibLink(_plibOwner()?'tags/load':'');
const _spoNotes=(G,P)=>_spoNotesSay(G,P).map(n=>`<p class="wb-note${n.warn?' warn':''}">${[n.b?`<b>${n.b}</b>`:'',n.t||'',n.link?`<a class="wb-link" ${_spoLib()}>${n.link}</a>`:'',n.older?`<button type="button" class="wb-link" id="spo-older" data-do="older">${n.older}</button>`:''].filter(Boolean).join(' ')}</p>`).join('');
function _spoRows(P,L){
  const slim=_spo.side,all=_spo.show==='all'&&!_spo.q.trim();
  return(!slim&&L.some(r=>r.it)?'<div class="spo-lh" aria-hidden="true"><span></span><span></span><span>Product</span><span>Why</span><span class="fx"><span>Sells a day</span><span>Lasts</span><span>Making</span><span>On order</span></span><span>Stock, and pieces to make</span></div>':'')
    +`<ol class="spo-rows">${L.map((r,i)=>(all&&powSmall(r)&&(!i||!powSmall(L[i-1]))?`<li class="spo-grp"><b>Small top-ups</b> <span class="wb-mute">Under ${STK.minPO} pieces counted, too few for a PO of their own.</span></li>`:'')+(slim?_spoSlim(P,r):_spoRow(P,r))).join('')}</ol>`;
}
const _spoDot=r=>`<i class="wb-dot ${{late:'red',soon:'amber'}[r.it&&!powSmall(r)?r.late.level:'']||(r.it&&!powSmall(r)?'green':'')}"></i>`;
const _spoPic=r=>{const u=r.F&&_plibImg(r.F.img,160);return`<span class="wb-pic">${u?`<img src="${_ponEsc(u)}" alt="" loading="lazy" decoding="async">`:''}</span>`;};
const _spoName=r=>r.F?r.F.name:r.it?r.it.name:r.m.name||r.code;
/* What a press does: an open draft on the list opens its PO; a searched product, and any pick for a sample or a change, always goes into the form. */
const _spoPo=r=>r.d&&!_spo.q.trim()&&!_spo.mode?r.d[0].fbKey||r.d[0].id:'';
const _spoTo=r=>_spoPo(r)?`data-po="${_ponEsc(_spoPo(r))}"`:`data-go="${_ponEsc(r.code)}"`;
const _spoWhat=(r,w)=>_ponEsc(`${r.rank?'Number '+r.rank+', ':''}${_spoName(r)}${r.F&&r.F.colour?', '+r.F.colour:''}. ${w?w+'. ':''}${_spoPo(r)?'See '+r.d[0].id:_spo.mode?'Pick it':!r.F||r.F.code?'Make a PO':'Open it in the Product Library'}`);
/* One row in words. The same for today's list and for the new look. */
function _spoSay(r){
  const it=r.it,F=r.F,d=r.d,w=powWhy(r,_ponSellR.part),lost=it&&it.lostDay>0&&!_siMoneyHidden()?`Losing up to ${_stkpRs(it.lostDay)} a day`:'',more=[...w[1],lost].filter(Boolean).join('. ');
  return{sub:[F&&F.colour,F?F.code:r.code].filter(Boolean).join(', '),head:w[0]||'',more:more&&more+'.',note:_spoNote(F),small:powSmall(r),draft:d?d.map(p=>p.id).join(', '):'',
    drafted:d?`${d[0].id} has ${_spoN(_ponNum(d[0].qty),'piece')}. It is counted as on order when cutting starts.`:'',old:F&&F.oldies.length?`Old PO still moving: ${F.oldies.slice(0,3).map(p=>p.id).join(', ')}. Not counted.`:'',
    season:r.m&&r.m.why==='No season yet'?'Set its season under "Product details" to get a number.':''};
}
function _spoSlim(P,r){   // beside the form: rank, picture, name and colour, reason, pieces
  const w=powWhy(r,_ponSellR.part)[0]||'',n=r.d?_ponNum(r.d[0].qty):r.fit?r.fit.total:0,on=_spoCode(r)===_ponS.code;
  return`<li class="spo-slim"${on?' aria-current="true"':''}><button type="button" class="spo-go" id="spo-r-${_ponEsc(r.code)}" ${_spoTo(r)} aria-label="${_spoWhat(r,w+(n?`. ${_spoN(n,'piece')}`:''))}"><span class="rk">${r.rank||''}</span>${_spoPic(r)}<span class="nm"><b>${_ponEsc(_spoName(r))}</b> ${_ponEsc(r.F&&r.F.colour||'')}</span><small>${r.d?'Draft '+_ponEsc(r.d[0].id):`${_spoDot(r)}${_ponEsc(w||_spoNote(r.F)||_spoCode(r))}`}</small><span class="q">${n?n.toLocaleString('en-US'):''}</span></button></li>`;
}
function _spoRow(P,r){
  const E=_ponEsc,X=_spoSay(r),id=E(r.code),go=poFlowIsPc()||_spoPo(r),small=t=>t?`<small>${E(t)}</small>`:'',nm=`<b>${E(_spoName(r))}</b><small>${E(X.sub)}</small>`;
  const tags=small(X.note)+(X.small?'<span class="wb-tag">Small top-up</span>':'')+(X.draft?`<span class="wb-tag">Draft ${E(X.draft)}</span>`:'');
  return`<li class="spo-row${r.it?'':' nonum'}"><span class="rk">${r.rank?'#'+r.rank:''}</span>${_spoPic(r)}<div class="nm">${go?`<button type="button" class="spo-go" id="spo-r-${id}" ${_spoTo(r)} aria-label="${_spoWhat(r,X.head)}">${nm}</button>`:`<span>${nm}</span>`}${tags}${small(X.old)}${go?'':'<small class="spo-pc">Make it on a PC</small>'}</div>
    <div class="why">${X.head?`${_spoDot(r)}<div><b>${E(X.head)}</b>${small(X.more)}${small(X.drafted)}${small(X.season)}</div>`:''}</div>${r.it?_spoNums(r):''}</li>`;
}
/* What the app knows of a product. order: '' = none */
function _spoNumSay(r){
  const it=r.it,f=r.fit,mk=it.making,z=it.sizes.filter(x=>!x.off),n=x=>x==null?'?':Math.round(x).toLocaleString('en-US');
  const lasts=it.stock===0?'Sold out':r.late.none?r.late.none.length>2?r.late.none.length+' sizes out':r.late.none.join(', ')+' out':r.late.low?`${r.late.low[0]?r.late.low[0]+', ':''}${_powDays(r.late.low[1])}`:'Not known';
  return{pace:_stkpD1(it.pace),lasts,making:(mk.sure?'':'About ')+_powDays(mk.days),order:it.p.pos===null?'Not known':it.onOrder>0?n(it.onOrder):'',
    sizes:z.map(x=>({z:x.z,q:n(x.q),out:x.q!=null&&x.q<=0,make:f&&f.sizes[x.z]||''})),all:{q:n(it.stock),out:it.stock===0,make:f?n(f.total):'None'},fit:f?powFitSay(f).join('. ')+'.':''};
}
function _spoNums(r){   // without a click
  const E=_ponEsc,X=_spoNumSay(r),c=(t,v)=>`<div class="c"><small>${t}</small> ${v}</div>`,td=x=>`<td${x.out?' class="out"':''}>${x.q}</td>`;
  return`<div class="fx">${c('Sells a day',X.pace)}${c('Lasts',E(X.lasts))}${c('Making',X.making)}${c('On order',X.order||'<span class="wb-mute">None</span>')}</div>
    <table class="spo-z" aria-label="Stock and pieces to make by size"><thead><tr><td></td>${X.sizes.map(x=>`<th scope="col">${E(x.z)}</th>`).join('')}<th scope="col">All</th></tr></thead><tbody><tr><th scope="row">Stock</th>${X.sizes.map(td).join('')}${td(X.all)}</tr><tr class="mk"><th scope="row">Make</th>${X.sizes.map(x=>`<td>${x.make}</td>`).join('')}<td>${X.all.make}</td></tr></tbody>${X.fit?`<caption>${E(X.fit)}</caption>`:''}</table>`;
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
const _SPO_GO='#spo-list [id^="spo-r-"]';                                   // the buttons of the rows, in both looks
function _spoKeys(e){   // from the search into the list, and along it
  const q=e.target.id==='spo-q',L=[...document.querySelectorAll(_SPO_GO)],i=L.indexOf(e.target),d={ArrowDown:1,ArrowUp:-1}[e.key];
  if(q&&e.key==='Enter'&&_spo.q.trim()&&L[0]){e.preventDefault();L[0].click();}
  else if(d&&(q||i>=0)){e.preventDefault();const n=q?d>0&&L[0]:i+d<0?_spoE('q'):L[i+d];if(n){n.focus({preventScroll:true});n.scrollIntoView({block:'nearest'});}}
}
function _spoClick(e){
  const b=e.target.closest('button');if(!b||b.getAttribute('aria-disabled')==='true')return;
  _spoPress(b.dataset,b);
}
function _spoPress(d,b){   // d: what the button is for. b: the button of today's list
  const G=_spo.G;
  if(d.t!==undefined){if(d.t==='0')_spoHold('user',!_spo.hold.user);else _spoHop(Number(d.t));return;}
  if(d.f){_spoShow(d.f);return;}
  if(d.po){window.openPODetail(d.po);return;}
  if(d.go){const r=[..._spo.rows,...G?G.train:[]].find(x=>x.code===d.go);if(r){_spo.from=b?b.closest('li')||b:null;ponTake(r,_spo.mode);}return;}
  if(d.do==='more'){const n=_spo.n;_spo.n+=_SPO_MORE;_spoPaint();_spoThen(()=>{const x=document.querySelectorAll(_SPO_GO)[n];if(x)x.focus({preventScroll:true});});}
  if(d.do==='sample')spoMode(_spo.mode==='sample'?'':'sample');
  if(d.do==='new')_ponMake('',_spo.mode);
  if(d.do==='off'){spoMode('');_spoToBox();}
  if(d.do==='fresh')ponRefresh();
  if(d.do==='lib'){const p=_plibLoad('failed');_spoPaint();p.then(spoLoad);}
  if(d.do==='older'){_siFullStart(true);_spoPaint();}   // the same read that "Make next" does when it is opened
  if(d.do==='again'){const p=ponSellAgain();_ponSellR={st:'load',wait:true,why:''};_spoPaint();Promise.all([p,_plibLoad('failed')]).then(spoLoad);}
}

/* ── the new look (ui-kit, screen 'NewPOList') ──
   On together with the form (kitEnabled('NewPO')). The rows, their order, the words and the numbers are made above; the kit draws one plain object (_spoKitVm), and its presses come back to _spoPress.
   Without the moving row: its products are the first ones of the list, and the filter Late. When the kit does not load, today's list is drawn. */
let _spoKitNow=null,_spoKitFell=false;                                       // Now: the mounted screen, kept when the page is drawn again. Fell: today's list for the rest of this visit
const _spoKitWant=()=>!_spoKitFell&&_ponKitWant();
function spoKitDrop(){if(_spoKitNow)kitUnmount(_spoKitNow.host);_spoKitNow=_spo.kit=null;_spoKitFell=false;}
function spoPlace(){const R=document.getElementById('spo');_spo.kit=R&&R.classList.contains('spo-kit')?_spoKitPlace(R):null;}   // before anything is drawn into the page (ponStart)
function _spoKitPlace(R){
  if(_spoKitNow){R.append(_spoKitNow.host);return _spoKitNow;}
  const subs=new Set(),K=_spoKitNow={host:document.createElement('div'),snap:_spoKitVm(),draw(){K.snap=_spoKitVm();subs.forEach(f=>f());}};
  K.host.innerHTML='<p class="pon-wait">Opening the list.</p>';R.append(K.host);
  kitMount(K.host,'NewPOList',{store:{get:()=>K.snap,subscribe:f=>{subs.add(f);return()=>subs.delete(f);}},actions:{press:d=>_spoPress(d),find:spoFind,page:d=>_ponPress(d,d.do)}},()=>{spoKitDrop();_spoKitFell=true;if(_spoHere())renderPage('po-create');},'NewPO');
  return K;
}
function _spoKitVm(){
  const S=_spo,R=_ponSellR,G=S.G,D=_plibD||{},q=!!S.q.trim(),ok=!!(D.art||D.shop),pc=poFlowIsPc(),n=_spoPick(),F=_ponS,all=S.show==='all'&&!q;
  return{side:S.side,pc,q:S.q,hint:_spoHint(),mode:_spoModeSay(),sample:S.mode==='sample',sum:_spoSum(G,R),fresh:ponFresh(),rest:F&&!F.on&&F.dirty?ponRest(F):'',owed:F?ponOwedNow():{news:'',lib:''},
    notes:G?_spoNotesSay(G,R.plan):[],lib:_spoLib().slice(6,-1),state:q?ok?'found':_plibRun?'libwait':'libfail':G?'rows':R.wait?'wait':'fail',found:q?_spoFound(ok,n):'',why:R.why||'',again:!!R.again,slow:ponSlow()||'',
    show:S.show,shows:G?_SPO_SHOW.map(([k,t])=>({k,t,n:G.n[k]})):[],none:S.show==='all'?'Nothing needs a PO today.':'Nothing here now.',more:n>S.rows.length?n:0,add:q&&ok&&pc&&S.mode!=='swap',
    rows:S.rows.map((r,i)=>{
      const X=_spoSay(r),po=_spoPo(r),name=_spoName(r),colour=r.F&&r.F.colour||'',make=r.fit?r.fit.total:0,go=!po&&!pc?'':po?'See '+r.d[0].id:S.mode?'Pick it':r.F&&!r.F.code?'Open in the library':make?'Make '+make.toLocaleString('en-US'):'Make a PO';
      return Object.assign(X,{code:r.code,po,go,say:[go,name,colour].filter(Boolean).join(', '),rank:r.rank||0,img:r.F&&_plibImg(r.F.img,160)||'',name,colour,cur:!!(S.side&&F&&_spoCode(r)===F.code),level:!r.it?'none':X.small?'small':r.late.level==='next'?'ok':r.late.level,
        first:all&&X.small&&(!i||!powSmall(S.rows[i-1])),short:r.d?'Draft '+r.d[0].id:X.head||X.note||_spoCode(r),pieces:(r.d?_ponNum(r.d[0].qty):make)||0,n:r.it&&!S.side?_spoNumSay(r):null});
    })};
}
