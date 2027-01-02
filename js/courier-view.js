/* js/courier-view.js: the "Couriers" section of Courier Performance (js/fulfillment.js). PostEx and Bridge side by side, parcels with no update, refusals by city. Prefix crv.
   It only shows what the nightly count saved (netlify/lib/courier-core.js): ONE document, postex_sync_meta/couriers, read when the section opens and by Refresh. It saves nothing.
   docs/claude/courier-performance.md */
const CRV_ON=false;   // false: Courier Performance as it was, no Couriers section
const _CRV_BOTH=['PostEx','Bridge'],_CRV_SETTLE=35,_CRV_FEW=20,_CRV_OLD_MS=36*3600000,_CRV_KEEP_MS=30*60000,_CRV_PAGE=100,_CRV_DAY=86400000;
const _CRV_OUT=[['delivered','Delivered',1],['later','Delivered, then sent back later',3],['refused','Refused',2],['back','On the way back',4],['moving','Still moving',5]];   // the word, and its place in a day's numbers
const _CRV_RANGES=[['30','30 settled days'],['90','90 settled days'],['this','This month'],['last','Last month'],['dates','Dates']];
let _crv={tab:'compare',at:0,doc:null,data:null,err:'',busy:false,range:'90',from:'',to:'',who:'',q:'',shown:_CRV_PAGE,month:'',say:''};

function crvCanSee(){return CRV_ON===true&&(!!_canViewFulfillment()||(typeof qaCanLook==='function'&&qaCanLook()));}   // the test login looks; there is nothing to save here

/* ── days and numbers. Pure ── */
const _crvEsc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const _crvN=n=>Number(n).toLocaleString('en-US');
const _crvOf=(n,one,many)=>_crvN(n)+' '+(n===1?one:many||one+'s');
const _crvYmd=ms=>new Date(ms+5*3600000).toISOString().slice(0,10);
const _crvAdd=(d,n)=>new Date(Date.parse(d)+n*_CRV_DAY).toISOString().slice(0,10);
const _crvGap=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/_CRV_DAY);
const _crvDate=d=>new Date(Date.parse(d)).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const _crvWhen=ms=>_crvDate(_crvYmd(ms))+', '+new Date(ms).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Karachi'});
const _crvMonth=m=>new Date(Date.parse(m+'-01')).toLocaleDateString('en-GB',{month:'long',year:'numeric',timeZone:'UTC'});
const _crvMonthEnd=m=>_crvAdd(_crvAdd(m+'-01',31).slice(0,7)+'-01',-1);
/* The chosen dates, and the last day whose parcels have had time to come back. */
function crvRange(key,today,from,to){
  const settled=_crvAdd(today,-_CRV_SETTLE),first=today.slice(0,7)+'-01';
  const r=key==='30'||key==='90'?[_crvAdd(settled,1-key),settled]:key==='this'?[first,today]:key==='last'?[_crvAdd(first,-1).slice(0,7)+'-01',_crvAdd(first,-1)]:[from,to].sort();
  return{from:r[0],to:r[1],settled};
}
/* One courier in these dates. The return rate takes only parcels sent 35 days ago or more that have a result. */
function crvSum(days,who,r){
  const a=[],old=[],weeks={};
  Object.keys(days).sort().forEach(d=>{
    const x=d>=r.from&&d<=r.to&&days[d][who];if(!x)return;
    x.forEach((n,i)=>{a[i]=(a[i]||0)+n;});if(d>r.settled)return;
    x.forEach((n,i)=>{old[i]=(old[i]||0)+n;});
    const w=_crvAdd(d,-((new Date(Date.parse(d)).getUTCDay()+6)%7)),k=weeks[w]=weeks[w]||{w,done:0,ref:0};k.done+=x[1]+x[2]+x[3];k.ref+=x[2];   // weeks start on Monday
  });
  const n=i=>a[i]||0,o=i=>old[i]||0,done=o(1)+o(2)+o(3),times=a.slice(7),all=times.reduce((t,v)=>t+v,0);
  let mid=null,t=0;for(let i=0;all&&i<times.length&&mid===null;i++){t+=times[i];if(t*2>=all)mid=i;}
  return{who,n,sent:n(0),done,ref:o(2),rate:crvRate(o(2),done),young:n(0)-o(0),open:o(4)+o(5),mid,weeks:Object.values(weeks)};
}
const crvRate=(ref,done)=>done<_CRV_FEW?null:ref/done*100;   // null: too few to say
const _crvPc=r=>r===null?'Too few to say':r.toFixed(1)+'%';
function crvCities(cities,months){   // the worst first
  const t={};months.forEach(m=>Object.keys(cities[m]||{}).forEach(c=>{const x=cities[m][c],k=t[c]=t[c]||[0,0,0];x.forEach((n,i)=>{k[i]+=n;});}));
  return Object.keys(t).map(c=>({c,sent:t[c][0],del:t[c][1],ref:t[c][2],rate:crvRate(t[c][2],t[c][1]+t[c][2])})).sort((a,b)=>b.ref-a.ref||b.sent-a.sent||(a.c<b.c?-1:1));
}
function crvFind(still,who,q){   // a part of the parcel number, the order or the city
  const k=s=>String(s).toLowerCase().replace(/[\s#]+/g,''),w=k(q);
  return still.filter(p=>(!who||p.c===who)&&(!w||[p.n,p.o,p.city].some(s=>k(s).includes(w))));
}

/* ── reading ── */
const _crvToday=()=>_crvYmd(_crv.doc.at);   // ages are as of the count, not of the clock
async function crvLoad(){
  if(_crv.busy)return;
  _crv.busy=true;_crv.say='';_crvPaint();
  try{
    const s=await Promise.race([getDoc(doc(db,'postex_sync_meta','couriers')),new Promise((ok,no)=>setTimeout(()=>no(Object.assign(new Error('timeout'),{code:'unavailable'})),20000))]);
    const d=s.exists()?s.data():null,far=s.metadata&&s.metadata.fromCache;
    if(!d&&far)throw Object.assign(new Error('not on this device'),{code:'unavailable'});
    const data=d&&d.data?JSON.parse(d.data):null;
    _crv.doc=d;_crv.data=data;_crv.at=Date.now();_crv.err=far?'No internet. This is the last count this device has.':'';
  }catch(e){
    const t=String(e&&(e.code||'')+' '+(e.message||e));console.warn('[couriers]',t);
    _crv.err=/permission/i.test(t)?'Your login may not read the courier count. Tell Afnan.':navigator.onLine===false||/offline|unavailable|timeout/i.test(t)?'No internet. The courier count could not be read.':'The courier count could not be read. Press Refresh to try again.';
  }
  _crv.busy=false;_crvPaint();
}

/* ── drawing ── */
const _crvBtn=(k,v,text,o)=>`<button type="button" class="crv-btn ${o&&o.cls||''}" data-k="${k}" data-v="${v}"${o&&'on'in o?` aria-pressed="${o.on}"`:''}${o&&o.off?' disabled':''}>${text}</button>`;
const _crvNote=(kind,text)=>`<p class="crv-note ${kind}">${text}</p>`;
function crvSectionHTML(){
  Promise.resolve().then(()=>{const el=document.getElementById('crv');if(!el)return;el.onclick=_crvClick;el.onchange=_crvChange;if(!_crv.data||Date.now()-_crv.at>_CRV_KEEP_MS)crvLoad();else _crvPaint();});
  return'<div id="crv" class="grvy-studio crv"></div>';
}
function _crvPaint(){
  const el=document.getElementById('crv');if(!el)return;
  const a=document.activeElement,was=a&&el.contains(a)?a.id?'#'+a.id:`[data-k="${a.dataset.k}"][data-v="${a.dataset.v}"]`:'';
  el.innerHTML=crvHTML();
  const inp=document.getElementById('crv-q');
  if(inp){
    const box=scbBox({id:'crv-q',get:()=>_crv.q,set:v=>{_crv.q=v;_crv.shown=_CRV_PAGE;_crvList();},on:()=>true,go:()=>{inp.value=_crv.q=scbNormalise(_crv.q);_crvList();inp.select();}});   // the next scan writes over this one
    inp.oninput=()=>box.input(inp);inp.onkeydown=e=>box.key(e,inp);inp.onblur=()=>box.cancel();
  }
  const f=was&&el.querySelector(was);if(f)f.focus();
}
function crvHTML(){
  const d=_crv.doc,x=_crv.data,tabs=[['compare','Compare'],['still','No update'],['cities','Cities']];
  const count=x?`<span class="crv-count">${_crvN(x.still.length+x.stillMore)}</span>`:'';
  let h=`<div class="crv-top"><div class="crv-tabs">${tabs.map(t=>_crvBtn('tab',t[0],t[1]+(t[0]==='still'?count:''),{on:_crv.tab===t[0],cls:'tog'})).join('')}</div>
    <div class="crv-when"><span>${x?'Counted '+_crvWhen(d.at):''}</span>${_crvBtn('load','',_crv.busy?'Reading...':'Refresh',{off:_crv.busy})}</div></div><div class="crv-body">`;
  if(_crv.err)h+=_crvNote('bad',_crv.err);
  if(!x){
    if(_crv.busy)return h+'<p class="crv-empty" role="status">Reading the count...</p></div>';
    if(_crv.err)return h+'</div>';
    return h+(d&&d.error?_crvNote('bad','The first count failed on '+_crvWhen(d.errorAt)+'. It tries again tonight.'):'')+'<div class="crv-empty"><h2>Nothing has been counted yet</h2><p>The parcels are counted once a day, at about 10:40 in the morning. Come back after that.</p></div></div>';
  }
  const old=Date.now()-d.at>_CRV_OLD_MS;
  if(old||d.error)h+=_crvNote('bad',(d.error?'The last count failed on '+_crvWhen(d.errorAt)+'. ':'')+`These numbers are ${old?'old: they are ':''}from ${_crvWhen(d.at)}.`);
  return h+(_crv.tab==='still'?_crvStill():_crv.tab==='cities'?_crvCity():_crvCompare())+'</div>';
}

/* Compare */
function _crvCompare(){
  const x=_crv.data,today=_crvToday(),r=crvRange(_crv.range,today,_crv.from,_crv.to),first=Object.keys(x.days).sort()[0]||x.from;
  const sums=_CRV_BOTH.map(w=>crvSum(x.days,w,r)),top=Math.max(...sums.flatMap(s=>s.weeks.map(w=>crvRate(w.ref,w.done)||0)),1);
  let h=`<div class="crv-bar">${_CRV_RANGES.map(k=>_crvBtn('range',k[0],k[1],{on:_crv.range===k[0],cls:'tog'})).join('')}${_crv.range==='dates'?`<label>From <input type="date" id="crv-from" class="crv-in" value="${r.from}" max="${today}"></label><label>To <input type="date" id="crv-to" class="crv-in" value="${r.to}" max="${today}"></label>`:''}</div>
    <p class="crv-mute">Parcels sent ${_crvDate(r.from)} to ${_crvDate(r.to)}. A parcel can take ${_CRV_SETTLE} days to come back, so the return rate uses only parcels sent ${_crvDate(r.settled)} or earlier.</p>`;
  if(r.from<first)h+=_crvNote('warn',`The count starts on ${_crvDate(first)}. Earlier days are not in it.`);
  h+=`<div class="crv-two">${sums.map(s=>_crvCard(s,top)).join('')}</div>`;
  const gaps=[x.noCourier?_crvOf(x.noCourier,'order has','orders have')+' no courier data in our copy of Shopify':'',x.missing?_crvOf(x.missing,'PostEx parcel in Shopify is','PostEx parcels in Shopify are')+' not in our PostEx copy':''].filter(Boolean);
  return h+(gaps.length?_crvNote('warn',`Not counted, since ${_crvDate(x.start)}: ${gaps.join(', and ')}.`):'');
}
function _crvCard(s,top){
  if(!s.sent)return`<section class="crv-card"><h2>${s.who}</h2><p class="crv-mute">No ${s.who} parcel was sent in these dates.</p></section>`;
  const parts=_CRV_OUT.map(o=>({k:o[0],t:o[1],n:s.n(o[2])})),weeks=s.weeks.map(w=>({w:w.w,done:w.done,ref:w.ref,rate:crvRate(w.ref,w.done)})),high=Math.max(...weeks.map(w=>w.rate||0));
  return`<section class="crv-card"><h2>${s.who}</h2>
    <div class="crv-rate"><span>Return rate</span><b class="${s.rate===null?'few':''}">${s.done?_crvPc(s.rate):'Not known yet'}</b>
      <p class="crv-mute">${s.done?`${_crvN(s.ref)} refused of ${_crvOf(s.done,'parcel')} with a result.`:'No parcel in these dates is old enough and has a result.'}</p>
      ${s.young?`<p class="crv-tag warn">${_crvOf(s.young,'newer parcel')} still on the way to a result</p>`:''}${s.open?`<p class="crv-tag warn">${_crvOf(s.open,'old parcel')} with no result</p>`:''}</div>
    <div class="crv-parts"><p class="crv-sent"><b>${_crvN(s.sent)}</b> sent</p><div class="crv-strip" aria-hidden="true">${parts.filter(p=>p.n).map(p=>`<i class="${p.k}" style="flex-grow:${p.n}"></i>`).join('')}</div>
      <dl>${parts.map(p=>`<div><dt><i class="crv-dot ${p.k}"></i>${p.t}</dt><dd>${_crvN(p.n)}</dd></div>`).join('')}
      <div class="line"><dt>No update for 14 days or more</dt><dd>${_crvN(s.n(6))}</dd></div><div><dt>Middle delivery time</dt><dd>${s.mid===null?'Not known':s.mid>=20?'20 days or more':_crvOf(s.mid,'day')}</dd></div></dl></div>
    <div class="crv-trend"><h3>Return rate by week</h3>${weeks.length?`<div class="crv-weeks" aria-hidden="true">${weeks.map(w=>`<span title="Week of ${_crvDate(w.w)}: ${_crvPc(w.rate)}, ${_crvN(w.ref)} refused of ${_crvN(w.done)}"><i style="height:${w.rate===null?0:Math.max(1.5,w.rate/top*100)}%"></i></span>`).join('')}</div>
      <div class="crv-ends"><span>${_crvDate(weeks[0].w)}</span><span>${weeks.length>1?_crvDate(weeks[weeks.length-1].w):''}</span></div>
      <p class="crv-mute">${high?'Highest week: '+_crvPc(high)+'. ':''}${weeks.some(w=>w.rate===null)?'A gap is a week with too few parcels to say.':''}</p>
      <details><summary>The numbers</summary><table><thead><tr><th scope="col">Week of</th><th scope="col">Refused</th><th scope="col">With a result</th><th scope="col">Rate</th></tr></thead><tbody>${weeks.map(w=>`<tr><td>${_crvDate(w.w)}</td><td>${_crvN(w.ref)}</td><td>${_crvN(w.done)}</td><td>${_crvPc(w.rate)}</td></tr>`).join('')}</tbody></table></details>`:'<p class="crv-mute">No week in these dates is old enough yet.</p>'}</div></section>`;
}

/* No update */
const _crvRows=who=>crvFind(_crv.data.still,who===undefined?_crv.who:who,_crv.q);
const _crvSince=p=>_crvGap(p.u,_crvToday());
function _crvStill(){
  const all=_crv.data.still,ret=typeof _fulfillCanReturns==='function'&&_fulfillCanReturns();
  return`<p class="crv-mute">Sent since ${_crvDate(_crv.data.start)}, not delivered, and the courier has said nothing new for 14 days or more. Oldest first.</p>
    ${_crv.data.stillMore?_crvNote('warn',`The list holds the oldest ${_crvN(all.length)}. ${_crvOf(_crv.data.stillMore,'more parcel is','more parcels are')} not shown.`):''}
    <div class="crv-bar">${[['','Both'],['PostEx','PostEx'],['Bridge','Bridge']].map(w=>_crvBtn('who',w[0],`${w[1]}<span class="crv-count">${_crvN(crvFind(all,w[0],'').length)}</span>`,{on:_crv.who===w[0],cls:'tog'})).join('')}
      <label class="crv-find"><span class="crv-sr">Scan or search</span><input id="crv-q" class="crv-in" type="search" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Scan, or type a parcel, order or city" value="${_crvEsc(_crv.q)}"></label></div>
    <div id="crv-list">${_crvListHTML()}</div>
    <div class="crv-note"><b>Back at the warehouse?</b> A parcel that is here but on this list was never scanned in by the courier. ${ret?_crvBtn('returns','','Open Returns',{cls:'quiet'}):'Umair scans it in Returns.'}</div>`;
}
function _crvList(){const el=document.getElementById('crv-list');if(el)el.innerHTML=_crvListHTML();}
function _crvListHTML(){
  const rows=_crvRows(),open=typeof olkCanSee==='function'&&olkCanSee();
  if(!_crv.data.still.length)return'<div class="crv-empty"><h2>Nothing is stuck</h2><p>Every parcel on its way had an update in the last 14 days.</p></div>';
  if(!rows.length)return'<div class="crv-empty" role="status"><h2>Not on this list</h2><p>It had an update in the last 14 days, or it is finished.</p></div>';
  const c=(l,t,x)=>`<td role="cell" data-l="${l}" class="${x||''}">${t}</td>`;
  return`<div class="crv-acts">${_CRV_BOTH.map(w=>{const n=_crvRows(w).length;return(_crv.who&&_crv.who!==w)||!n?'':_crvBtn('copy',w,`Copy ${_crvN(n)} ${w} ${n===1?'number':'numbers'}`)+_crvBtn('print',w,`Print ${w} list`);}).join('')}<span class="crv-say" role="status">${_crvEsc(_crv.say)}</span></div>
    <table class="crv-t still" role="table"><thead role="rowgroup"><tr role="row">${['No update for','Courier','Parcel','Order','City','Sent','Last update'].map(t=>`<th role="columnheader" scope="col">${t}</th>`).join('')}</tr></thead><tbody role="rowgroup">${rows.slice(0,_crv.shown).map(p=>`<tr role="row"${open?' class="go"':''}>
      ${c('No update for',`<b>${_crvOf(_crvSince(p),'day')}</b>`,'big')}${c('Courier',p.c+(p.b?' <span class="crv-tag bad">On the way back</span>':''))}${c('Parcel',`<span class="crv-no">${_crvEsc(p.n)}</span>`)}${c('Order',open?_crvBtn('order',_crvEsc(p.o),_crvEsc(p.o),{cls:'quiet'}):_crvEsc(p.o))}${c('City',_crvEsc(p.city||'Not given'))}${c('Sent',_crvDate(p.s))}${c('Last update',_crvDate(p.u))}</tr>`).join('')}</tbody></table>${rows.length>_crv.shown?_crvBtn('more','',`Show ${_crvN(Math.min(_CRV_PAGE,rows.length-_crv.shown))} more of ${_crvN(rows.length)}`):''}`;
}

/* Cities */
function _crvCity(){
  const x=_crv.data,months=Object.keys(x.cities).sort().reverse(),settled=_crvAdd(_crvToday(),-_CRV_SETTLE),ready=months.filter(m=>_crvMonthEnd(m)<=settled);
  if(!months.length)return'<div class="crv-empty"><h2>No month is counted yet</h2></div>';
  const pick=months.includes(_crv.month)?_crv.month:ready.length?'':months[0],rows=crvCities(x.cities,pick?[pick]:ready),top=Math.max(...rows.map(r=>r.rate||0),1);
  const c=(l,t,k)=>`<td role="cell" data-l="${l}" class="${k||''}">${t}</td>`;
  return`<div class="crv-bar"><label>Parcels sent in <select id="crv-month" class="crv-in">${ready.length?`<option value="">All settled months (${ready.length})</option>`:''}${months.map(m=>`<option value="${m}"${m===pick?' selected':''}>${_crvMonth(m)}</option>`).join('')}</select></label></div>
    <p class="crv-mute">PostEx only: Bridge gives no city. The cities with the most refused parcels come first. Under ${_CRV_FEW} parcels with a result is too few to say.</p>
    ${pick&&!ready.includes(pick)?_crvNote('warn',`${_crvMonth(pick)} is not settled yet. Its rates will still change until ${_crvDate(_crvAdd(_crvMonthEnd(pick),_CRV_SETTLE))}.`):''}
    <table class="crv-t city" role="table"><thead role="rowgroup"><tr role="row">${['City','Sent','Delivered','Refused','No result yet','Return rate'].map((t,i)=>`<th role="columnheader" scope="col"${i&&i<5?' class="num"':''}>${t}</th>`).join('')}</tr></thead><tbody role="rowgroup">${rows.slice(0,_crv.shown).map(r=>`<tr role="row">${c('City',`<b>${_crvEsc(r.c)}</b>`)}${c('Sent',_crvN(r.sent),'num')}${c('Delivered',_crvN(r.del),'num')}${c('Refused',_crvN(r.ref),'num')}${c('No result yet',_crvN(r.sent-r.del-r.ref),'num')}${c('Return rate',r.rate===null?'<span class="crv-mute">Too few to say</span>':`<span class="crv-pc">${_crvPc(r.rate)}</span><i class="crv-line" aria-hidden="true"><i style="width:${r.rate/top*100}%"></i></i>`,'rate')}</tr>`).join('')}</tbody></table>${rows.length>_crv.shown?_crvBtn('more','',`Show ${_crvN(Math.min(_CRV_PAGE,rows.length-_crv.shown))} more of ${_crvN(rows.length)}`):''}`;
}

/* ── what the buttons do ── */
function _crvClick(e){
  const b=e.target.closest('[data-k]');if(!b||b.disabled)return;
  const k=b.dataset.k,v=b.dataset.v;
  if(k==='load')return void crvLoad();
  if(k==='copy')return void _crvCopy(v);
  if(k==='print')return void _crvPrint(v);
  if(k==='order')return void olkOpen(v);
  if(k==='returns')return window.switchFulfillSection('returns');
  if(k==='more')_crv.shown+=_CRV_PAGE;
  else{_crv.shown=_CRV_PAGE;_crv.say='';if(k==='range'&&v==='dates'&&_crv.range!=='dates'){const r=crvRange(_crv.range,_crvToday());_crv.from=r.from;_crv.to=r.to;}_crv[k]=v;}
  _crvPaint();
}
function _crvChange(e){
  const t=e.target,k={'crv-from':'from','crv-to':'to','crv-month':'month'}[t.id];if(!k)return;
  if(k!=='month'&&!t.value)return;   // a half typed date: wait for the rest
  _crv[k]=t.value;_crv.shown=_CRV_PAGE;_crvPaint();
}
async function _crvCopy(who){
  const l=_crvRows(who).map(p=>p.n);
  try{await navigator.clipboard.writeText(l.join('\n'));_crv.say=`${_crvOf(l.length,who+' number')} copied.`;}catch(e){_crv.say='This browser did not allow the copy. Print the list instead.';}
  _crvList();
}
/* One courier on a paper: nobody at PostEx reads about Bridge. */
function _crvPrint(who){
  const l=_crvRows(who),px=who==='PostEx',day=_crvToday();
  return window.printDocument({type:'courier-list',filename:`${who}-no-update-${day}.pdf`,data:{documentNumber:who,title:`${who}: ${_crvOf(l.length,'parcel')} with no update`,subtitle:`No news for 14 days or more, counted ${_crvWhen(_crv.doc.at)}`,issuedBy:session.name,
    cols:px?[['Parcel',.24],['Order',.16],['City',.2],['Sent',.14],['Last update',.15],['Days',.11]]:[['Parcel',.3],['Order',.2],['Sent',.18],['Last update',.19],['Days',.13]],
    rows:l.map(p=>[p.n,p.o].concat(px?[p.city]:[],[_crvDate(p.s),_crvDate(p.u),_crvSince(p)]))}});
}
