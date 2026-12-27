/* po-suggest.js: Suggested POs, what to make next, late products first. For the three who make POs (poCanCreateNow); a phone shows it, the PO itself is made on a PC. Prefix: spo.
   Counts nothing: the numbers are the plan of Inventory Intel's "Make next" (ponSellLoad, js/po-new.js), the order, the lateness and the words are in js/po-work-core.js, a click opens New PO filled in (ponOpen).
   Reads nothing by itself but what New PO reads. Look: css/workbench.css. docs/claude/po-flow.md, "Suggested POs". */
const _SPO_SPEED=42,_SPO_MORE=30,_SPO_TICK=2000;   // pixels a second, rows, ms between two looks at the POs in memory
const _SPO_SHOW=[['all','All'],['late','Late'],['soon','Soon'],['ok','Enough'],['small','Small top-ups'],['draft','Draft already made'],['none','No numbers']];
let _spo={show:'all',n:_SPO_MORE,open:'',G:null,key:'',timer:0,off:null,anim:null,w:0,sig:'',hold:{}};   // hold: why the train stands still. user = the Pause button
const _spoE=k=>document.getElementById('spo-'+k),_spoHere=()=>currentPage==='po-suggest'&&!!document.getElementById('spo');
const _spoN=(n,one)=>Math.round(n).toLocaleString('en-US')+' '+one+(n===1?'':'s');

/* ── the page ── */
function spoRenderPage(m){
  spoStop();
  if(!poCanCreateNow()){m.innerHTML='<div class="empty">Only Afnan, Ammar and Mustafa can see the suggested POs.</div>';return;}
  m.innerHTML=`<div class="wb" id="spo"><div class="wb-page spo-page">
  <div class="spo-head"><div><h1>Make these next</h1><p class="wb-mute" id="spo-sum"></p></div><div id="spo-fresh"></div></div>
  <div class="wb-notes" id="spo-notes"></div>
  <section id="spo-train" aria-label="Late now" hidden><div class="spo-bar"><h2>Late now</h2><div id="spo-tb"><button type="button" class="wb-btn wb-press" data-t="-1" aria-label="Previous">‹</button><button type="button" class="wb-btn wb-press" id="spo-pause" data-t="0">Pause</button><button type="button" class="wb-btn wb-press" data-t="1" aria-label="Next">›</button></div></div>
    <div class="spo-vp" id="spo-vp" role="region" aria-label="Moving row of late products"></div></section>
  <div id="spo-list"></div></div></div>`;
  _spo.sig='';if(!_ponFresh.run)_ponFresh.say='';
  const off=_spo.off=new AbortController(),o={signal:off.signal},vp=_spoE('vp'),R=document.getElementById('spo');
  R.addEventListener('click',_spoClick);R.addEventListener('keydown',e=>{if(e.key==='Escape'&&_spo.open){_spo.open='';_spoPaint();}});
  vp.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse')_spoHold('over',true);});vp.addEventListener('pointerleave',()=>_spoHold('over',false));
  let x0=0;vp.addEventListener('pointerdown',e=>{x0=e.clientX;if(e.pointerType!=='mouse')_spoHold('user',true);});
  vp.addEventListener('pointerup',e=>{const d=e.clientX-x0;if(_spo.anim&&e.pointerType!=='mouse'&&Math.abs(d)>40)_spoHop(d<0?1:-1);});
  vp.addEventListener('focusin',e=>{_spoHold('focus',true);const b=e.target.closest('.spo-card');if(!_spo.anim||!b||!b.matches(':focus-visible'))return;const r=b.getBoundingClientRect(),v=vp.getBoundingClientRect();vp.scrollLeft=0;if(r.left<v.left||r.right>v.right)_spoGo(b.offsetLeft-20,true);});
  vp.addEventListener('focusout',()=>_spoHold('focus',false));
  document.addEventListener('visibilitychange',()=>{_spoHold('hidden',document.hidden);if(!document.hidden)_spoTick();},o);
  matchMedia('(prefers-reduced-motion:reduce)').addEventListener('change',()=>{_spo.sig='';_spoPaint();},o);
  window.addEventListener('resize',()=>{if(_spo.G){_spo.sig='';_spoTrain();}},o);
  _spo.eye=new IntersectionObserver(l=>l.forEach(e=>{if(e.target===vp)_spoHold('away',!e.isIntersecting);else e.target.classList.toggle('live',e.isIntersecting);}));_spo.eye.observe(vp);
  _spo.hold={user:_spo.hold.user,hidden:document.hidden};_spo.key=_spoKey();_spo.timer=setInterval(_spoTick,_SPO_TICK);
  spoPaint();_plibLoad().then(_spoLoad);_spoLoad();
}
function spoStop(){   // the page was left, or is drawn again: nothing goes on running
  const S=_spo;clearInterval(S.timer);S.timer=0;if(S.off)S.off.abort();if(S.eye)S.eye.disconnect();if(S.anim)S.anim.cancel();S.off=S.eye=S.anim=null;
}
/* What can change under the page without a word: a PO in memory, the library, the day, the age of the numbers. Looked at, never read from the database. */
const _spoKey=()=>{const t=ponStockAt();return[_plibPosOk()?powPoSig(allPOs):'-',_siPktDate(0),_siLinesPartial()+_siFull.st,t&&t[0],!!t&&powOld(t[0],Date.now())].join('|');};
function _spoTick(){if(!_spoHere()){spoStop();return;}if(document.hidden)return;const k=_spoKey();if(k!==_spo.key){_spo.key=k;_spoLoad();}}
function _spoLoad(){if(!_spoHere())return Promise.resolve();const p=ponSellLoad();return p.then(()=>{_spo.key=_spoKey();spoPaint();});}

/* ── what is on it ── */
function _spoFact(code){   // the product in the library, the way New PO sees it
  const M=_plibModel(),it=M.by.get(code)||M.by.get(code+'-T');if(!it)return null;
  const F=ponFacts(it,{pos:_plibPosOk(),now:Date.now()});return Object.assign(F,{name:_plibBase(F.name),img:F.imgs[0]||''});
}
function _spoSkip(code){   // no PO is ever made of it: a cap, a retired product, jeans and waist sizes
  const M=_plibModel(),it=M.by.get(code)||M.by.get(code+'-T');return it?it.ret||_plibCap(it)||STK.noMake.includes(it.group):STK.noMake.includes(_plibKind(code,'',false)[0]);
}
function spoPaint(){
  if(!_spoHere())return;
  const R=_ponSellR,ok=R.st==='ok',G=_spo.G=ok?powSuggest(R.plan,_spoFact,_spoSkip):null;
  _spoPut('fresh',ponFreshHtml(Date.now()));_spoPaint();
}
function _spoPut(k,h){   // only what differs, and the focus stays where it was
  const e=_spoE(k),a=document.activeElement,f=e&&a&&e.contains(a)?a.id:'';if(!e||e._h===h)return false;
  e._h=h;e.innerHTML=h;const b=f&&document.getElementById(f);if(b)b.focus({preventScroll:true});return true;
}
function _spoPaint(){
  if(!_spoHere())return;
  const R=_ponSellR,G=_spo.G,E=_ponEsc;
  if(!G){
    _spoPut('sum',R.wait?'Reading the stock and the sales.':'');_spoPut('notes','');_spoE('train').hidden=true;
    _spoPut('list',R.wait?`<div class="spo-skel" aria-hidden="true">${'<i></i>'.repeat(7)}</div>`:`<div class="spo-none" role="alert"><p><b>The list cannot be made now.</b> ${E(R.why)}</p>${R.again?'<button type="button" class="wb-btn wb-press" id="spo-again" data-do="again">Try again</button>':''}</div>`);
    return;
  }
  const P=R.plan,s=P.state,n=G.n,lib=t=>`<a class="wb-link" ${stkpLibLink(_plibOwner()?'tags/load':'')}>${t}</a>`,note=(t,c)=>`<p class="wb-note${c?' '+c:''}">${t}</p>`;
  _spoPut('sum',!n.all?'Nothing needs a PO today.':`${_spoN(n.all,'product')} to make, ${n.late} already late.`);
  _spoPut('notes',(G.noSeason?note(`<b>${_spoN(G.noSeason,'product')} ${G.noSeason===1?'has':'have'} no season yet, so ${G.noSeason===1?'it is':'they are'} not counted here.</b> ${lib('Set the seasons in the Product Library')}`,'warn'):'')
    +(!R.part?'':_siFull.st==='loading'?note('Reading the older sales.'):note(`<b>${_siFull.st==='failed'?'The older sales could not be read.':'Only the last 90 days of sales are read.'}</b> Some products are not counted yet. <button type="button" class="wb-link" id="spo-older" data-do="older">Read the older sales</button>`))
    +(_plibPosOk()&&s.pos==='ok'?'':note('The POs did not load. Pieces that are already on order are not taken off, and a product with a draft can still be on this list.','warn'))
    +(s.ignore==='error'?note('The ignore list could not be read, so ignored products are shown too.','warn'):''));
  _spoTrain();
  const L=powShow(G,_spo.show),show=L.slice(0,_spo.n),none=_spo.show==='none';
  _spoPut('list',`<div class="spo-bar"><h2>All products by priority</h2><div class="spo-flt" role="group" aria-label="Show">${_SPO_SHOW.map(([k,t])=>`<button type="button" id="spo-f-${k}" data-f="${k}" aria-pressed="${_spo.show===k}">${t} ${n[k]}</button>`).join('')}</div></div>
    ${show.length&&!none?'<div class="spo-lh" aria-hidden="true"><span></span><span></span><span>Product</span><span>Why</span><span>Sells a day</span><span>Lasts</span><span>Make</span></div>':''}
    ${show.length?`<ol class="spo-rows">${show.map((r,i)=>(_spo.show==='all'&&powSmall(r)&&(!i||!powSmall(show[i-1]))?`<li class="spo-grp"><b>Small top-ups</b> <span class="wb-mute">Under ${STK.minPO} pieces, too few for a PO of their own.</span></li>`:'')+_spoRow(P,r)).join('')}</ol>`:`<p class="spo-none">${_spo.show==='all'?'Nothing needs a PO today.':'Nothing here now.'}</p>`}
    ${L.length>show.length?`<button type="button" class="wb-btn wb-press" id="spo-more" data-do="more">Show 30 more of ${L.length}</button>`:''}`);
  if(_spo.eye)document.querySelectorAll('#spo-list .wb-dot.red').forEach(e=>_spo.eye.observe(e));
}
const _spoDot=r=>`<i class="wb-dot ${{late:'red',soon:'amber'}[r.it&&!powSmall(r)?r.late.level:'']||(r.it&&!powSmall(r)?'green':'')}"></i>`;
const _spoPic=r=>{const u=r.F&&_plibImg(r.F.img,160);return`<span class="wb-pic">${u?`<img src="${_ponEsc(u)}" alt="" loading="lazy" decoding="async">`:''}</span>`;};
const _spoName=r=>r.F?r.F.name:r.it?r.it.name:r.m.name||r.code;
function _spoRow(P,r){
  const E=_ponEsc,it=r.it,F=r.F,id=E(r.code),pc=poFlowIsPc(),d=r.d,w=powWhy(r,_ponSellR.part),z=it?Object.entries(powSizes(it)):[],lost=it&&it.lostDay>0&&!_siMoneyHidden()?`Losing up to ${_stkpRs(it.lostDay)} a day`:'';
  const nm=`<b>${E(_spoName(r))}</b><small>${E([F&&F.colour,r.code].filter(Boolean).join(', '))}</small>`,go=d?`data-po="${E(d[0].fbKey||d[0].id)}"`:`data-go="${id}"`;
  const tags=(F&&!F.approved?'<span class="wb-tag">To approve</span>':'')+(powSmall(r)?'<span class="wb-tag">Small top-up</span>':'')+(d?`<span class="wb-tag">Draft ${E(d.map(p=>p.id).join(', '))}</span>`:'');
  const old=F&&F.oldies.length?`<small>Old PO still moving: ${F.oldies.slice(0,3).map(p=>E(p.id)).join(', ')}. Not counted.</small>`:'',lasts=!it?'':r.late.none?`${E(r.late.none.join(', '))} empty`:it.stock===0?'Sold out':r.late.low?`${r.late.low[0]?E(r.late.low[0])+', ':''}${_powDays(r.late.low[1])}`:'Not known';
  return`<li class="spo-row${it?'':' nonum'}"><span class="rk">${r.rank?'#'+r.rank:''}</span>${_spoPic(r)}<div class="nm">${pc||d?`<button type="button" class="spo-go" id="spo-r-${id}" ${go} aria-label="${E(`${r.rank?'Number '+r.rank+', ':''}${_spoName(r)}. ${w[0]}. ${d?'See '+d[0].id:'Open New PO'}`)}">${nm}</button>`:`<span>${nm}</span>`}${tags}${old}${pc||d?'':'<small class="spo-pc">Make it on a PC</small>'}</div>
    <div class="why">${_spoDot(r)}<div><b>${E(w[0])}</b>${w[1].length||lost?`<small>${E([...w[1],lost].filter(Boolean).join('. '))}.</small>`:''}${d?`<small>${E(d[0].id)} has ${_spoN(_ponNum(d[0].qty),'piece')}. It is counted as on order when cutting starts.</small>`:''}${r.m&&r.m.why==='No season yet'?'<small>Set its season in the Product Library to get a number.</small>':''}</div></div>`
    +(it?`<div class="c"><small>Sells a day</small>${_stkpD1(it.pace)}</div><div class="c"><small>Lasts</small>${lasts}</div><div class="c mk"><small>Make</small>${z.length?`<button type="button" id="spo-z-${id}" data-z="${id}" aria-expanded="${_spo.open===r.code}" aria-describedby="spo-p-${id}">${_spoN(it.make,'piece')}</button><span class="spo-pop" id="spo-p-${id}">${z.map(([k,q])=>`<span><b>${E(k)}</b>${q}</span>`).join('')}</span>`:_spoN(it.make,'piece')}</div>`:'')+'</li>';
}

/* ── the train: one row moved by one transform, so the browser moves it without drawing it again ── */
const _spoStill=()=>matchMedia('(prefers-reduced-motion:reduce)').matches;
function _spoCard(r,copy){
  const E=_ponEsc,pc=poFlowIsPc(),t=pc?'button':'div';
  return`<${t} class="spo-card"${pc?` type="button" data-go="${E(r.code)}"${copy?' tabindex="-1"':` id="spo-c-${E(r.code)}" aria-label="${E(`Number ${r.rank}, ${_spoName(r)}. ${r.late.head}. Make ${_spoN(r.it.make,'piece')}. Open New PO`)}"`}`:''}><span class="rk">#${r.rank}</span>${_spoPic(r)}<span class="nm"><b>${E(_spoName(r))}</b> ${E(r.F&&r.F.colour||'')}</span><span class="why">${_spoDot(r)}<b>${E(r.late.head)}</b></span>${pc?'':'<small class="spo-pc">Make it on a PC</small>'}</${t}>`;
}
function _spoTrain(){
  const S=_spo,L=S.G?S.G.train:[],t=ponStockAt(),still=_spoStill()||L.length<4||!t||powOld(t[0],Date.now()),vp=_spoE('vp'),cards=L.map(r=>_spoCard(r)).join(''),sig=still+cards;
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
function _spoClick(e){
  const b=e.target.closest('button');if(!b||b.getAttribute('aria-disabled')==='true')return;
  const d=b.dataset,G=_spo.G;
  if(d.t!==undefined){if(d.t==='0')_spoHold('user',!_spo.hold.user);else _spoHop(Number(d.t));return;}
  if(d.f){Object.assign(_spo,{show:d.f,n:_SPO_MORE});_spoPaint();return;}
  if(d.z){_spo.open=_spo.open===d.z?'':d.z;_spoPaint();return;}
  if(d.po){spoStop();window.openPODetail(d.po);return;}
  if(d.go){const r=G&&[...G.rows,...G.none].find(x=>x.code===d.go);if(r)ponOpen(powPrefill(r,_ponSellR.plan.today));return;}
  if(d.do==='more'){const n=_spo.n;_spo.n+=_SPO_MORE;_spoPaint();const x=document.querySelectorAll('#spo-list .spo-go')[n];if(x)x.focus({preventScroll:true});}
  if(d.do==='fresh')ponRefresh();
  if(d.do==='older'){_siFullStart(true);_spoPaint();}   // the same read that "Make next" does when it is opened
  if(d.do==='again'){const p=ponSellAgain();_ponSellR={st:'load',wait:true,why:''};_spoPaint();Promise.all([p,_plibLoad('failed')]).then(_spoLoad);}
}
