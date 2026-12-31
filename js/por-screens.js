/* js/por-screens.js: the three screens of the PO Registry (28 Dec 2026): how many POs are stuck, one place, one PO. Prefix: prs. Loaded after js/po-track.js and js/po-marks.js.
   Everything is drawn into ONE box, <div id="prs">: in the page (full screen, the app's menu behind the menu button) or inside Production Ops (js/ph-mod-classic.js).
   The facts come from js/por-core.js, the words, rows and the "More" part from js/po-registry.js, the saves from js/po-track.js. Nothing here writes by itself.
   Every click goes through data-do on the button and _PRS_DO; stored values go through _porEsc. Look: css/workbench.css, ".prs". docs/claude/po-flow.md. */
const _PRS_DONE='When is it done?';
// For each place: whom to ask and what. who: the name that stands with the place.
const PRS_ASK=Object.freeze({draft:{ask:'Whoever made it',q:'Start or stop?'},cutting:{ask:'Kashif',q:'Is it cut?'},cut:{ask:'Mustafa',q:'Where did these go?'},printing:{who:'Asghar',ask:'Asghar',q:_PRS_DONE},
  embroidery:{who:'Nisa',ask:'Nisa',q:_PRS_DONE},sublimation:{who:'Aqib',ask:'Aqib',q:_PRS_DONE},stitching:{ask:'Stitching',q:_PRS_DONE},dye:{who:'Febknit',ask:'Febknit',q:_PRS_DONE},
  qc:{ask:'QC',q:'What is missing?'},unknown:{ask:'Mustafa',q:'Where is it?'}});
const PRS_LOTS=20,PRS_BIG=24;       // over 20 stuck: the 10 worst first. Over 24 in one place: rows
const _prsPcs=l=>l.reduce((t,f)=>t+porPieces(f),0);
const _prsIsStuck=f=>f.stuck==='stuck';

/* ── what the screens show (no DOM) ── */
// The day a PO was made, cut, last moved, or first counted by QC ('' = never).
function prsWhen(f,by){
  if(by==='made')return f.createdDay||'';
  const q=f.visits.find(v=>v.id==='qc');
  return porDay(by==='cut'?f.cutMs:by==='qc'?q&&q.sinceMs:f.mile.sinceMs)||'';
}
const prsIn=(f,R,by)=>{const d=prsWhen(f,by||R.by);return!!d&&d>=R.from&&d<=R.to;};
// The stuck POs by place, the most stuck pieces first.
function prsGroups(L){
  return Object.keys(PRS_ASK).map(id=>({id:id,l:L.filter(f=>_prsIsStuck(f)&&f.mile.id===id)})).filter(g=>g.l.length).sort((a,b)=>_prsPcs(b.l)-_prsPcs(a.l));
}
// The POs of the main button: up to 20 group by group; more: the 10 worst (urgent, then longest, then most pieces).
function prsWalk(L){
  const red=L.filter(_prsIsStuck),lots=red.length>PRS_LOTS,u=f=>f.priority==='urgent'?1:0;
  return{lots:lots,l:lots?red.slice().sort((a,b)=>u(b)-u(a)||porFirst(a,b)).slice(0,10):prsGroups(L).flatMap(g=>g.l)};
}
// The filter buttons of a full place. Empty ones are not there.
function prsTabs(id,l){
  const late=l.filter(f=>f.stuck),dr=id==='draft';
  return[['late',dr?'Waiting':'All stuck',late],['urgent','Urgent',l.filter(f=>f.priority==='urgent')],['old','Over 14 days',late.filter(f=>f.days>14)],['mid','8 to 14 days',late.filter(f=>f.days>7&&f.days<=14)],
    ['new','Up to 7 days',late.filter(f=>f.days<=7)],['ok',dr?'New':'Not stuck',l.filter(f=>!f.stuck)]].filter(x=>x[2].length).map(x=>({id:x[0],label:x[1],l:x[2]}));
}
// The ready spans of the date button: both ends count.
function prsSpans(today){
  const d=n=>porDay(porMs(today)+n*86400000),m=today.slice(0,8)+'01',end=porDay(porMs(m)-86400000);
  return[['Last 7 days',d(-6),today],['Last 30 days',d(-29),today],['This month',m,today],['Last month',end.slice(0,8)+'01',end]];
}
// Live first; finished, cancelled and old ones apart. Every word must be found. n: how many there are.
function prsFind(model,q){
  const by=l=>l.filter(f=>porMatches(f,q)),live=by(model.live),old=by(model.old).sort((a,b)=>(b.num||0)-(a.num||0));
  return{live:live,old:old};
}

/* ── the state ── */
const _prsClean=()=>({view:'floor',place:'',list:[],i:0,from:'floor',chip:'',page:0,range:null,tops:{},out:null});   // out(): what Close does when Production Ops opened the PO in one of its tabs
const _prsNoPick=()=>({pick:'',day:'',ask:false,err:'',more:false,q:'',dates:false});
let _prs=Object.assign(_prsClean(),_prsNoPick()),_prsBusy=false,_prsSeen=null,_prsMore=null;
const _prsRoot=()=>document.getElementById('prs');
const _prsInPage=()=>{const r=_prsRoot();return!!r&&r.parentElement.id==='main-content';};
const _prsToday=()=>porDay(Date.now());
const _prsNar=()=>{const r=_prsRoot();return(r&&r.clientWidth||window.innerWidth||1440)<760;};
const _prsPo=()=>_potPo(_prs.list[_prs.i]);
function _prsLive(){const m=porBuild(),L=_prs.range?m.live.filter(f=>prsIn(f,_prs.range)):m.live;return{m:m,all:m.live,L:L};}
// The menu opens the registry: always at its first screen. A refresh of the page keeps the screen that is there.
function prsHome(){Object.assign(_prs,_prsClean(),_prsNoPick());_prsMenu(false);}
// A PO from anywhere in the app. The list it was opened from stays, so the arrows go on.
function prsPick(fb){
  const S=_prs,i=S.list.indexOf(fb);
  if(S.view!=='po')Object.assign(S,{from:S.view});
  if(S.view!=='po'||S.list[S.i]!==fb)Object.assign(S,_prsNoPick(),i<0?{list:[fb],i:0}:{i:i});
  S.view='po';
}
function _prsMenu(on){document.body.classList.toggle('prs-menu',on);}

/* ── parts ── */
const _prsDays=n=>n===null?'Day not known':n===0?'Today':_porCount(n,'day');
const _prsIcon=(d,n)=>`<svg aria-hidden="true" width="${n||20}" height="${n||20}" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
const _PRS_L='M11 3L5 9l6 6',_PRS_R='M7 3l6 6-6 6';
const _prsBtn=(act,v,cls,inner,x)=>`<button type="button" class="${cls}" data-do="${act}"${v===null?'':` data-v="${_porEsc(v)}"`}${x||''}>${inner}</button>`;
const _prsCap=f=>{const Q=f.qc;return Q.rec>0&&(Q.cut===null||Q.rec<Q.cut)?_porQcOf(f):_porCount(porPieces(f),'piece');};
function _prsTile(f,key,small){
  return _prsBtn('open',f.fb,'prs-tile',`${porImageHTML(f.po,'tile')}<span class="cap"><b>${_porEsc(f.id)}</b><${small?'span':'b class="d"'}>${_prsDays(f.days)}</${small?'span':'b'}></span>`
    +(small?'':`<span class="nm">${_porEsc(f.name)}</span><span class="pc">${_porEsc(_prsCap(f))}</span>${f.priority==='urgent'?'<span class="u">Urgent</span>':''}`),
    ` id="prs-o-${_porEsc(f.fb)}" data-list="${key}" aria-label="${_porEsc(`Open ${f.id}, ${f.name}, ${_prsDays(f.days)}`)}"`);
}
const _prsScanBox=()=>`<div class="prs-scan"><svg aria-hidden="true" width="26" height="20" viewBox="0 0 30 22"><path d="M2 2v18M6 2v18M9 2v18M14 2v18M17 2v18M21 2v18M24 2v18M28 2v18" stroke="currentColor" stroke-width="2"/></svg>
  <input id="prs-q" type="text" aria-label="Scan or type a PO number or name" placeholder="${_prs.view==='po'?'Scan or type a PO':'Scan or type a PO number or name'}" autocomplete="off" enterkeyhint="go" value="${_porEsc(_prs.q)}"><div id="prs-found">${_prsFoundHTML()}</div></div>`;
function _prsFoundHTML(){
  const q=_prs.q.trim();if(!q)return'';
  const r=prsFind(porBuild(),q),live=r.live.slice(0,6),old=r.old.slice(0,Math.max(3,6-live.length)),left=r.live.length+r.old.length-live.length-old.length;
  const row=(f,w)=>_prsBtn('hit',f.fb,'',`<b>${_porEsc(f.id)}</b><span class="n">${_porEsc(f.name||f.code)}</span><span class="w">${_porEsc(w)}</span>`);
  return`<div class="prs-found">${live.map(f=>row(f,f.mile.label+', '+_prsDays(f.days).toLowerCase())).join('')}${live.length?'':'<p>No live PO matches that.</p>'}
    ${old.length?`<p class="h">Not on the screens</p>${old.map(f=>row(f,_prsOldWord(f))).join('')}`:''}${left?`<p>${_porNum(left)} more. Type more to find it.</p>`:''}</div>`;
}
const _prsOldWord=f=>f.mile.id==='done'?'Finished':f.mile.id==='cancelled'?'Cancelled':'Old PO';
const _prsSpan=R=>R.from===R.to?_porDayShort(R.from):_porDayShort(R.from)+' to '+_porDayShort(R.to);
const _PRS_BY=[['made','Made'],['cut','Cut'],['moved','Last moved']],_prsByWord=by=>_PRS_BY.find(x=>x[0]===by)[1];
const _prsDateLabel=()=>_prs.range?_prsByWord(_prs.range.by)+' '+_prsSpan(_prs.range):'All dates';
function _prsDatesHTML(n){
  const R=_prs.range,t=_prsToday(),pick=(act,v,label,on)=>_prsBtn(act,v,'prs-pill',label,` aria-pressed="${on}"`);
  return`<div class="prs-pop" id="prs-pop"><div><b>Show POs that were</b><div class="g3">${_PRS_BY.map(x=>pick('by',x[0],x[1],(R?R.by:'made')===x[0])).join('')}</div></div>
    <div><b>When</b><div class="g2">${prsSpans(t).map(x=>pick('span',x[1]+' '+x[2],x[0],!!R&&R.from===x[1]&&R.to===x[2])).join('')}</div></div>
    <div class="g2"><label>From<input type="date" id="prs-from" max="${R?R.to:t}" value="${R?R.from:''}"></label><label>To<input type="date" id="prs-to" max="${t}" value="${R?R.to:''}"></label></div>
    ${_prsBtn('dates',null,'prs-key',`Show <span id="prs-n">${_porCount(n,'PO')}</span>`)}</div>`;
}
function _prsRangeHTML(D){
  const R=_prs.range;if(!R)return'';
  const n=by=>D.all.filter(f=>prsIn(f,R,by)).length,out=D.all.filter(_prsIsStuck).length-D.L.filter(_prsIsStuck).length;
  return`<div class="prs-range"><b>${_porEsc(_prsDateLabel())}: ${_porCount(D.L.length,'live PO')}</b><span>In these dates: ${n('made')} made, ${n('cut')} cut, ${n('qc')} came to QC</span>${out?`<span class="bad">${_porCount(out,'stuck PO')} ${out===1?'is':'are'} outside these dates</span>`:''}${_prsBtn('nodates',null,'prs-a','Show all dates')}</div>`;
}
const _prsDayOf=d=>_porDayShort(d)||d;
// Words that were said without the internet, and those somebody else overtook.
function _prsWaitHTML(){
  const l=potWaiting(),n=l.filter(x=>!x.bad).length;if(!l.length)return'';
  return`<div class="prs-wait" role="status">${n?`<p><b>Not sent yet, ${n} waiting.</b> <span>Kept on this device. ${n===1?'It goes':'They go'} by itself when the internet is back.</span>${_prsBtn('send',null,'prs-a','Send now')}</p>`:''}
    ${l.filter(x=>x.bad).map(x=>`<p><b>${_porEsc(x.id)}: not saved.</b> <span>${_porEsc(x.bad)} You said ${porMileLabel(x.to)}, ${_porEsc(_prsDayOf(x.day))}.</span>${_prsBtn('hit',x.id,'prs-a','Look and say again')}${_prsBtn('drop',x.n,'prs-a','Forget mine')}</p>`).join('')}</div>`;
}
function _prsFootHTML(xl){
  return`<footer class="prs-foot">${_porNotesHTML()}<span id="por-at">${_porAtText()}</span>${_prsBtn('refresh',null,'prs-a',_porFresh.run?'Reading':'Refresh',_porFresh.run?' disabled':'')}${xl?_prsBtn('excel',null,'prs-a',`Excel (${xl})`):''}${_prs.view==='floor'?_prsBtn('old',null,'prs-a','Old POs'):''}</footer>`;
}

/* ── screen 1: how many are stuck ── */
function _prsFloorHTML(D){
  const L=D.L,red=L.filter(_prsIsStuck),W=prsWalk(L),nar=_prsNar(),R=_prs.range;
  if(!D.m.total)return`<main><h1>No POs yet</h1>${typeof session!=='undefined'&&session&&session.canPO?`<div>${_prsBtn('newpo',null,'prs-key','New PO')}</div>`:''}</main>`;
  const groups=prsGroups(L).slice(0,3).map(g=>{
    const show=g.l.slice(0,7),rest=L.filter(f=>f.mile.id===g.id).length-show.length,c=nar?3:Math.min(4,Math.ceil((show.length+(rest?1:0))/2)),A=PRS_ASK[g.id];
    return`<section style="--c:${c}"><div class="top"><h2>${A.q}</h2><p>Ask ${A.ask}. ${_porCount(g.l.length,'PO')}, ${_porCount(_prsPcs(g.l),'piece')}</p></div><div class="tiles">${show.map(f=>_prsTile(f,W.lots?g.id:'walk',true)).join('')}${rest?_prsBtn('place',g.id,'prs-more',`<b>+${rest}</b><span>${g.l.length>show.length?'more here':'not stuck'}</span>`):''}</div></section>`;
  }).join('');
  const places=Object.keys(PRS_ASK).map(id=>{
    const l=L.filter(f=>f.mile.id===id),late=l.filter(f=>f.stuck).length,urg=l.filter(f=>f.priority==='urgent').length,dr=id==='draft';
    if(id==='unknown'&&!l.length)return'';
    return _prsBtn('place',id,'prs-pl'+(!l.length?' nil':late?dr?' amb':' bad':''),`<span class="t">${porMileLabel(id)}</span><b>${l.length}</b><span class="s">${!l.length?R?'None in these dates':'None reported':(late?late+(dr?' waiting':' stuck'):'None stuck')+(urg?', '+urg+' urgent':'')}</span>`,l.length?'':' disabled');
  }).join('');
  return`<main class="floor"><div class="prs-head"><div><h1><span${red.length?' class="bad"':''}>${red.length||'No'}</span> ${red.length===1?'PO is':'POs are'} stuck</h1>
    <p>${red.length?`${_porNum(_prsPcs(red))} of ${_porNum(_prsPcs(L))} pieces are not moving`:R?'Nothing from these dates is stuck':'Nothing past the draft stage is waiting too long'}</p></div>
    ${red.length?_prsBtn('walk',null,'prs-key',W.lots?'Start with the 10 worst':'Go through them one by one'):''}</div>
    ${groups?`<div class="prs-groups">${groups}</div>`:''}<nav class="prs-strip" aria-label="All places">${places}</nav>${_prsFootHTML(D.L.length)}</main>`;
}

/* ── screen 2: one place ── */
const _prsAt=D=>D.L.filter(f=>f.mile.id===_prs.place);
function _prsTab(l){const T=prsTabs(_prs.place,l);return{all:T,on:T.find(t=>t.id===_prs.chip)||T[0]||{id:'',l:[]}};}
function _prsPlaceHTML(D){
  const S=_prs,A=PRS_ASK[S.place]||PRS_ASK.unknown,l=_prsAt(D),late=l.filter(f=>f.stuck),ok=l.filter(f=>!f.stuck),dr=S.place==='draft',lots=late.length>PRS_LOTS;
  let body='';
  if(l.length>PRS_BIG){
    const T=_prsTab(l),on=T.on,per=_prsNar()?12:24,pg=S.page=Math.max(0,Math.min(S.page,Math.ceil(on.l.length/per)-1)),to=Math.min(on.l.length,pg*per+per);
    body=`<section><div class="prs-chips" role="group" aria-label="Which POs">${T.all.map(t=>_prsBtn('chip',t.id,'prs-pill',`${t.label}<b>${t.l.length}</b>`,` aria-pressed="${t===on}"`)).join('')}</div>
      <div class="prs-rows${dr?' dr':''}">${on.l.slice(pg*per,to).map(f=>_prsBtn('open',f.fb,'prs-row',`${porImageHTML(f.po,'tile')}<span class="m"><span><b>${_porEsc(f.id)}</b>${f.priority==='urgent'?' <b class="u">Urgent</b>':''}</span><span class="n">${_porEsc(f.name)}</span></span><span class="r"><b${f.stuck?' class="l"':''}>${_prsDays(f.days)}</b><span>${_porEsc(_prsCap(f))}</span></span>`,` id="prs-o-${_porEsc(f.fb)}" data-list="tab"`)).join('')}</div>
      <div class="prs-pager">${_prsBtn('page','-1','prs-sq',_prsIcon(_PRS_L),' aria-label="Previous page"'+(pg<1?' disabled':''))}${_prsBtn('page','1','prs-sq',_prsIcon(_PRS_R),' aria-label="Next page"'+(to>=on.l.length?' disabled':''))}<span>${pg*per+1} to ${to} of ${on.l.length}, longest here first</span></div></section>`;
  }else body=[[late,dr?' waiting 7 days or more':' stuck',dr?'amb':'bad','late'],[ok,dr?' new':' not stuck','','ok']].filter(x=>x[0].length).map(x=>`<section class="prs-sec ${x[2]}"><h2>${x[0].length}${x[1]}</h2><div class="tiles">${x[0].map(f=>_prsTile(f,x[3])).join('')}</div></section>`).join('');
  return`<main><div class="prs-head"><div>${_prsBtn('up',null,'prs-back',_prsIcon(_PRS_L,18)+'All places')}<h1>${porMileLabel(S.place)}</h1>
    <p>${_porCount(l.length,'PO')}, ${_porCount(_prsPcs(l),'piece')}${late.length?`. Ask ${A.ask.replace('Whoever','whoever')}: ${_prsQ(A,'they')}`:''}</p></div>
    ${late.length>1?_prsBtn('walkhere',null,'prs-key',lots?'Start with the 10 longest':'Go through these '+late.length):''}</div>${body}${_prsFootHTML(l.length)}</main>`;
}
const _prsQ=(A,one)=>{const q=A.q.toLowerCase();return one==='it'?q.replace('did these','did it'):q.replace('these',one);};

/* ── the old POs: the list as it was ── */
function _prsOldHTML(D){
  const S=_porState,rows=porSelect(D.m,S),more=rows.length-S.shown;
  return`<main><div class="prs-head"><div>${_prsBtn('up',null,'prs-back',_prsIcon(_PRS_L,18)+'All places')}<h1>Old POs</h1><p>${_porCount(D.m.old.length,'PO')} nobody follows now, and the finished ones. To follow one again, open it and say where it is.</p></div></div>
    <div class="prs-chips" role="group" aria-label="Which POs">${POR_VIEWS.map(v=>_prsBtn('view',v.id,'prs-pill',`${v.label}<b>${_porNum(D.m.counts[v.id])}</b>`,` aria-pressed="${S.view===v.id}"`)).join('')}<label class="prs-sel">Sort<select id="prs-sort">${POR_SORTS.map(o=>`<option value="${o.id}"${o.id===S.sort?' selected':''}>${o.label}</option>`).join('')}</select></label></div>
    <div class="wb prs-old">${rows.slice(0,S.shown).map(f=>porRowHTML(f)).join('')||'<p class="por-empty">No PO here.</p>'}</div>${more>0?`<div>${_prsBtn('older',null,'prs-btn',`Show ${Math.min(POR_PAGE,more)} more of ${_porNum(more)}`)}</div>`:''}${_prsFootHTML(rows.length)}</main>`;
}

/* ── screen 3: one PO ── */
function _prsWhere(f){
  const m=f.mile,d=_porMsDay(m.sinceMs),since=d?', since '+d:'',who=f.vendor&&m.how==='pass'&&f.vendor.dest||(PRS_ASK[m.id]||{}).who;
  if(!f.live||m.id==='unknown')return _porSay(f);
  if(m.how==='back'&&m.id==='qc')return`at QC, back from ${f.vendor&&f.vendor.dest||'the vendor'}${since}. QC has to count it again`;
  if(m.how==='back')return`back from ${f.vendor&&f.vendor.dest||'the vendor'}${since}. Nobody said where it went`;
  if(m.id==='cut')return`since the cut${d?' on '+d:''}. Nobody said where it went`;
  return(m.id==='draft'?'in Draft':'at '+m.label+(who?', '+who:''))+since;
}
function _prsNextText(f){
  const n=f.next,at=f.mile.id;if(!f.live)return'Nothing';
  if(at==='draft')return'Cutting';
  if(!n)return at==='qc'?'Warehouse':'QC';
  return n.id?n.label+(f.due.vendor&&f.due.vendor[n.id]?', '+f.due.vendor[n.id]:'')+(n.sure?'':', likely'):'Not known';
}
// Finished with pieces nobody counted: what is missing, in words, or ''.
function _prsLack(f){const all=porPieces(f),got=Math.max(0,f.qc.rec),n=all-got;return n>0?`QC has counted ${_porNum(got)} of ${_porNum(all)}. ${_porCount(n,'piece')} not counted. Finished anyway?`:'';}
function _prsMovesHTML(f){
  const S=_prs,E=_porEsc,w=potWaitOf(f.fb),t=_prsToday(),y=porDay(Date.now()-86400000),min=potMinDay(f);
  if(w&&!w.bad)return`<div class="prs-mv"><p>You said <b>${porMileLabel(w.to)}, ${E(_prsDayOf(w.day))}</b>. It is on this device and not sent yet.</p><div>${_prsBtn('drop',w.n,'prs-btn','Take it back')}</div></div>`;
  if(typeof poCanCreateNow!=='function'||!poCanCreateNow())return'';
  const no=potWhyNot(f.po);if(no)return`<p class="mute">${E(no)}</p>`;
  return`<div class="prs-mv"><h2>Where is it now?</h2>${w?`<p class="bad">${E(w.bad)} You said ${porMileLabel(w.to)}, ${E(_prsDayOf(w.day))}. Say it again if it is still right.</p>`:''}<div class="g">${POR_MOVE_TO.filter(id=>id!==f.mile.id).map(id=>{
      const who=f.due.vendor&&f.due.vendor[id]||(PRS_ASK[id]||{}).who||'',nx=f.live&&f.next&&f.next.id===id?f.next.sure?'next':'likely next':'';
      return _prsBtn('to',id,'prs-to',`<b>${porMileLabel(id)}</b><span>${E([who,nx].filter(Boolean).join(', '))}</span>`,` id="prs-to-${id}" aria-pressed="${S.pick===id}"`);
    }).join('')}</div>${S.pick?`<div class="day">${[['Today',t],['Yesterday',y]].map(x=>_prsBtn('day',x[1],'prs-pill',x[0],` aria-pressed="${S.day===x[1]}"${min&&x[1]<min?' disabled':''}`)).join('')}
      <label>or <input type="date" id="prs-day" aria-label="Another day" min="${min}" max="${t}" value="${S.day}"></label>${_prsBtn('save',null,'prs-key',`<span id="prs-save">${E(_prsSaveText())}</span>`,_prsBusy?' disabled':'')}</div>`:''}${S.err?`<p class="bad" role="alert">${E(S.err)}</p>`:''}</div>`;
}
const _prsSaveText=()=>_prsBusy?'Saving':_prs.ask?'Yes, finished':`Save: ${porMileLabel(_prs.pick)}, ${_prsDayOf(_prs.day)}`;
// Many modules hang something there: when one of them fails, the place and its buttons above stay.
function _prsMoreHTML(po){try{return poMoreHTML(po);}catch(e){console.warn('[por-screens] More could not be drawn:',e);return'<p class="bad">This part could not be drawn. Reload the app. Nothing is lost.</p>';}}
function _prsPoHTML(){
  const S=_prs,E=_porEsc,po=_prsPo();
  if(!po)return`<main><h1>This PO is not on file</h1><div>${_prsBtn('up',null,'prs-btn','Close')}</div></main>`;
  const f=_porOf(po),m=f.mile,art=f.article,A=PRS_ASK[m.id],n=S.list.length,Q=f.qc,tags=[f.priority==='urgent'?'Urgent':f.priority==='high'?'High':'',f.held?'On hold'+(f.mark.hold.reason?': '+f.mark.hold.reason:''):''].filter(Boolean).join(', ');
  const trail=porSteps(f,Date.now()).filter(x=>x.state==='done'&&x.days>0).map(x=>x.label+' '+_porCount(x.days,'day')).join(', ');
  const fl=f.flow&&f.flow.state,enter=(fl==='draft'||fl==='in_progress')&&!(typeof poCanCreateNow==='function'&&poCanCreateNow())&&Array.isArray(session.stages)&&session.stages.indexOf('cutting')>=0&&typeof window.poeOpen==='function';
  _prsSeen=potSeen(po);
  const fact=(k,v)=>`<div><dt>${k}</dt><dd>${E(v)}</dd></div>`;
  return`<main class="po"><div class="photo">${porImageHTML(po,'head')}</div><div class="side">
    <div class="bar">${_prsBtn('step','-1','prs-sq',_prsIcon(_PRS_L),' aria-label="Previous PO"'+(S.i<1?' disabled':''))}${_prsBtn('step','1','prs-sq',_prsIcon(_PRS_R),' aria-label="Next PO"'+(S.i>=n-1?' disabled':''))}<span class="pos">${S.i+1} of ${n}</span>${_prsScanBox()}${_prsBtn('up',null,'prs-btn','Close')}</div>
    ${_prsWaitHTML()}
    <div><p class="id"><b>${E(f.id)}</b> <span>${E(f.code)}</span> <b class="bad">${E(tags)}</b></p><h1>${E(f.name||'No name')}</h1>${art.written?`<p class="mute">Written on the PO as: ${E(art.written)}</p>`:''}${f.live&&art.missing?`<p class="amb">${E(f.code)} is not in Shopify. Check the code.</p>`:''}</div>
    <div><p class="big ${f.live?f.stuck==='stuck'?'bad':f.stuck?'amb':'':''}">${f.live?_prsDays(f.days):_prsOldWord(f)}</p><p class="where">${E(_prsWhere(f))}</p>${f.vendor?`<p class="mute">${E(_porVendorText(f))}</p>`:''}</div>
    <dl>${fact('Ask',f.held?'Nobody, it is on hold':f.stuck&&A?`${A.ask}: ${_prsQ(A,'it')}`:'Nothing to ask yet')}${fact('Next',_prsNextText(f))}${fact('Pieces',f.cut!==null?`${_porNum(f.cut)} cut of ${_porNum(f.ordered)}${Q.rec>0?'. '+_porQcOf(f):''}`:_porNum(f.ordered)+' ordered, no cut entered')}</dl>
    ${_prsMovesHTML(f)}${enter?`<div>${_prsBtn('entry',po.fbKey,'prs-key','Open data entry (PC)')}</div>`:''}
    <div class="end"><p class="mute">${trail?'Before this: '+E(trail):''}</p>${_prsBtn('more',null,'prs-a','More',` aria-expanded="${S.more}"`)}</div>
    ${S.more?`<div class="moreb">${_prsMoreHTML(po)}</div>`:''}</div></main>`;
}

/* ── drawing ── */
function _prsInner(){
  const st=_porPosState(),S=_prs;
  if(st==='ok'&&S.view==='po'&&!porRestricted())return _prsPoHTML();
  const head=`<header>${_prsBtn('menu',null,'prs-sq prs-mb',_prsIcon('M2 4.5h14M2 9h14M2 13.5h14',22),' aria-label="Open the app menu"')}<div class="ttl">PO Registry</div>`;
  if(porRestricted())return head+'</header><main><p data-por-restricted="1">The PO Registry is not on your account. Your POs are in the <b>QC Department</b>.</p></main>';   // with the menu button: the page covers the app's own menu
  if(st!=='ok')return head+`</header><main>${st==='error'?_porErrorHTML():'<p>Loading the POs</p>'}</main>`;
  const D=_prsLive();
  return head+(S.view==='old'?'':`<div class="prs-date">${_prsBtn('dates',null,'prs-btn',`<svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 5h14v12H3zM3 9h14M7 3v4M13 3v4"/></svg><span id="prs-dl">${_porEsc(_prsDateLabel())}</span>`,` aria-expanded="${S.dates}" aria-pressed="${!!S.range}"`)}${S.dates?_prsDatesHTML(D.L.length):''}</div>`)
    +_prsScanBox()+'</header>'+_prsWaitHTML()+(S.view==='old'?'':`<div id="prs-rl">${_prsRangeHTML(D)}</div>`)+`<div id="prs-main">${_prsMainHTML(D)}</div>`;
}
const _prsMainHTML=D=>_prs.view==='old'?_prsOldHTML(D):_prs.view==='place'?_prsPlaceHTML(D):_prsFloorHTML(D);
function _prsTry(){try{return _prsInner();}catch(e){console.warn('[por-screens] could not draw:',e);return'<main><h1>This screen could not be drawn</h1><p>Reload the app. Nothing is lost.</p></main>';}}
// The whole box as a string: js/shared.js and Production Ops put it where they want it.
function prsHTML(){
  _porRestore();_prsMenu(false);setTimeout(prsAfter,0);
  if(_prgKitWant())return'<div id="prs"><p>Opening the PO Registry.</p></div>';       // the new look: no .prs class, so none of today\'s styles reach it (see "the new look" below)
  return`<div id="prs" class="prs">${_prsTry()}</div>`;
}
function prsAfter(){
  if(!_prsRoot()){_prgKitDrop();return;}
  if(_prgKitWant()&&!_prgKitHere(_prsRoot()))_prgKitPlace(_prsRoot());
  _porSideEnsure();const po=_prs.view==='po'&&_prs.more&&_prsPo();if(po){_prsMore=po;poMoreAfter(po);}
  if(potWaiting().some(x=>!x.bad))potSend();
}
// Draws again in place. The focus stays where it was.
function prsDraw(){
  const r=typeof document==='undefined'?null:_prsRoot();if(!r){_prgKitDrop();return;}
  if(_prgKitWant()||_prgKit){if(_prgKitHere(r)){_prgKit.draw();return;}if(_prgKitWant()){_prgKitPlace(r);return;}}
  const o=document.activeElement,id=o&&r.contains(o)?o.id:'',at=id&&typeof o.selectionStart==='number'?[o.selectionStart,o.selectionEnd]:null;
  const photo=r.querySelector('.photo'),more=r.querySelector('.moreb');
  r.innerHTML=_prsTry();
  const p2=r.querySelector('.photo'),m2=r.querySelector('.moreb'),po=m2&&_prsPo();
  if(photo&&p2&&photo.innerHTML===p2.innerHTML)p2.replaceWith(photo);                  // the same picture is not loaded again
  if(m2){if(more&&_prsMore===po){m2.replaceWith(more);_porDetailRepaint();}else{_prsMore=po;poMoreAfter(po);}}   // what other modules put there stays, until the PO itself changes
  const n=id&&document.getElementById(id);if(n){n.focus({preventScroll:true});if(at&&n.setSelectionRange)n.setSelectionRange(at[0],at[1]);}
}
// js/pos.js renderDetailPage: the PO screen, where it is already (also inside Production Ops), else in the page. Whoever calls it changed the PO, perhaps in place (a note added), so More is drawn fresh.
function prsShow(fb){prsPick(fb);_prsMore=null;if(_prsRoot())prsDraw();else document.getElementById('main-content').innerHTML=prsHTML();}

/* ── going from screen to screen ── */
const _prsDepth=()=>{const d=v=>v==='floor'?0:1;return _prs.view==='po'?1+d(_prs.from):d(_prs.view);};
function _prsSync(){if(_prs.view==='po')viewingPO=_prs.list[_prs.i];if(_prsInPage())currentPage=_prs.view==='po'?'po-detail':'po-registry';}
const _prsHist=()=>history.state&&history.state.prs||0;
function _prsGo(view,o){
  const S=_prs;if(S.view!=='po')S.tops[S.view]=_porScroller().scrollTop;
  if(view==='po'&&S.view!=='po')S.from=S.view;
  Object.assign(S,_prsNoPick(),o,{view:view});_prsSync();
  const d=_prsDepth();if(_prsHist()<d)history.pushState({prs:d},'');
  prsDraw();_porScroller().scrollTop=0;
}
function _prsUp(back){
  const S=_prs,fb=S.view==='po'?S.list[S.i]:'',out=S.view==='po'&&S.out;
  if(out){prsHome();out();if(!back&&_prsHist())history.back();return;}
  Object.assign(S,_prsNoPick(),{view:S.view==='po'?S.from:'floor'});_prsSync();
  prsDraw();_porScroller().scrollTop=S.tops[S.view]||0;
  const o=fb&&document.getElementById('prs-o-'+fb);if(o)o.focus({preventScroll:true});
  if(!back&&_prsHist()>_prsDepth())history.back();                                    // the Back button of the phone stays in step
}
const _prsOpen=(list,fb)=>_prsGo('po',{list:list,i:Math.max(0,list.indexOf(fb))});
function _prsListOf(key){
  const D=_prsLive(),l=key==='walk'?prsWalk(D.L).l:key==='tab'?_prsTab(_prsAt(D)).on.l:key==='late'||key==='ok'?_prsAt(D).filter(f=>!!f.stuck===(key==='late')):D.L.filter(f=>_prsIsStuck(f)&&f.mile.id===key);
  return l.map(f=>f.fb);
}
// A PO by its number, from the scanner or the box: the list it stands in is this one PO.
function prsGoTo(fb){if(_prsRoot())_prsOpen([fb],fb);else window.openPODetail(fb);}
function _prsRange(o){_prs.range=Object.assign({by:'made',from:_prsToday().slice(0,8)+'01',to:_prsToday()},_prs.range,o);_prs.page=0;}
// A date typed in the open box: everything but the box itself is drawn again, so the cursor stays in the date.
function _prsRangePaint(){
  const D=_prsLive(),put=(id,h)=>{const e=document.getElementById(id);if(e)e.innerHTML=h;};
  put('prs-main',_prsMainHTML(D));put('prs-rl',_prsRangeHTML(D));put('prs-dl',_porEsc(_prsDateLabel()));put('prs-n',_porCount(D.L.length,'PO'));
}
function _prsDay(d){
  const f=_porOf(_prsPo());if(!d||d>_prsToday()||d<potMinDay(f))return;
  _prs.day=d;_prs.err='';
  if(_prgKit){prsDraw();return;}
  _prsRoot().querySelectorAll('[data-do="day"]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.v===d)));
  const i=document.getElementById('prs-day');if(i&&i.value!==d)i.value=d;document.getElementById('prs-save').textContent=_prsSaveText();
}
async function _prsSave(){
  const S=_prs,po=_prsPo();if(_prsBusy||!po||!S.pick)return;
  const f=_porOf(po),lack=S.pick==='done'?_prsLack(f):'';
  if(lack&&!S.ask){S.ask=Date.now();S.err=lack;return prsDraw();}
  if(lack&&Date.now()-S.ask<500)return;                                                // the same double press is no answer
  _prsBusy=true;S.err='';prsDraw();
  let r;try{r=await potTell(po.fbKey,S.pick,S.day,_prsSeen);}catch(e){r={ok:false,error:'Could not save: '+(e&&e.message||e)};}
  _prsBusy=false;
  const here=S.view==='po'&&_prsPo()&&_prsPo().fbKey===po.fbKey;                       // he may have gone on meanwhile
  if(!r.ok){if(here){S.err=r.error+(r.code==='stale'?' Look again, then save if it is still right.':'');S.ask=false;const min=potMinDay(_porOf(_prsPo()));if(min&&S.day<min)S.day=min;prsDraw();}else prsSaid(po.id+': '+r.error);return;}
  prsSaid(r.text,r.kept?{drop:r.kept}:r.at?{id:po.fbKey,at:r.at}:null);
  if(!here)return prsDraw();
  if(S.i<S.list.length-1){Object.assign(S,_prsNoPick(),{i:S.i+1});_prsSync();prsDraw();_porScroller().scrollTop=0;}else _prsUp();
}
// js/po-track.js: something that waited was sent, or could not be.
function prsSent(n){if(n)prsSaid(_porCount(n,'word')+' sent');prsDraw();}

/* ── the message after a save, with Undo ── */
let _prsSaidT=0,_prsBackTo=null;
function prsSaid(text,undo){
  let b=document.getElementById('prs-said');
  if(!b){b=document.createElement('div');b.id='prs-said';b.className='prs';b.setAttribute('role','status');document.body.appendChild(b);b.addEventListener('click',e=>{if(e.target.closest('button'))_prsUndo();});}
  _prsBackTo=undo||null;clearTimeout(_prsSaidT);
  b.innerHTML=`<div><span>${_porEsc(text)}</span>${undo?'<button type="button">Undo</button>':''}</div>`;
  _prsSaidT=setTimeout(()=>{b.innerHTML='';_prsBackTo=null;},undo?8000:5000);
}
async function _prsUndo(u){
  const x=u||_prsBackTo;if(_prsBusy||!x)return;
  if(x.drop){potDrop(x.drop);prsSaid('Taken back. Nothing was sent.');return prsDraw();}
  _prsBusy=true;prsSaid('Taking it back');const r=await potUndo(x.id,x.at);_prsBusy=false;
  prsSaid(r.ok?r.text:x.id+': '+r.error);prsDraw();
}

/* ── every click ── */
const _PRS_DO={
  menu:()=>_prsMenu(true),up:()=>_prsUp(),newpo:()=>window.showPage('po-create'),
  open:(v,b)=>_prsOpen(_prsListOf(b.dataset.list),v),hit:v=>prsGoTo(v),
  walk:()=>{const l=_prsListOf('walk');_prsOpen(l,l[0]);},walkhere:()=>{const l=_prsListOf('late').slice(0,_prsListOf('late').length>PRS_LOTS?10:PRS_LOTS);_prsOpen(l,l[0]);},
  place:v=>_prsGo('place',{place:v,chip:'',page:0}),old:()=>_prsGo('old'),
  chip:v=>{_prs.chip=v;_prs.page=0;prsDraw();},page:v=>{_prs.page+=+v;prsDraw();},
  dates:()=>{_prs.dates=!_prs.dates;_prs.q='';prsDraw();},nodates:()=>{_prs.range=null;_prs.dates=false;_prs.page=0;prsDraw();},by:v=>{_prsRange({by:v});prsDraw();},span:v=>{const d=v.split(' ');_prsRange({from:d[0],to:d[1]});prsDraw();},
  step:v=>{Object.assign(_prs,_prsNoPick(),{i:_prs.i+ +v});_prsSync();prsDraw();_porScroller().scrollTop=0;},
  to:v=>{Object.assign(_prs,{pick:v,day:_prs.day||_prsToday(),ask:false,err:''});prsDraw();},day:v=>_prsDay(v),save:()=>_prsSave(),
  more:()=>{_prs.more=!_prs.more;prsDraw();},entry:v=>window.poeOpen(v),send:()=>potSend().then(r=>{if(r.stop)prsSaid('Still no internet. Nothing is lost.');}),drop:v=>{potDrop(v);prsDraw();},
  view:v=>{_porState.view=v;_porState.shown=POR_PAGE;_porSave();prsDraw();},older:()=>{_porState.shown+=POR_PAGE;prsDraw();},
  refresh:()=>porRefresh(),excel:()=>porExportXlsx()
};
/* ══ the new look (ui-kit, screen 'PORegistry') ══════════════════════════════════════════════════════════════════════════════════════════════
   Off for everyone: kitEnabled('PORegistry'), js/kit-mount.js. Today's state (_prs, _porState) and every action above stay as they are: the new screen only DRAWS what they say.
   The model below (_prgKitVm) hands the screen plain rows and words; the counts, groups and filters are ui-kit/src/logic/po-registry.js (same rules as prsGroups, prsTabs, prsWalk).
   Every press the screen sends goes to _prgKitPress, which calls the same _PRS_DO function the old button called. "More" on a PO is today's own HTML (poMoreHTML: the holds, notes,
   the approve buttons of other modules), put in once and left alone. When the kit does not load, is slow or fails, today's screens are drawn (and stay for the rest of the visit). ── */
let _prgKit=null,_prgKitFell=false;
const _prgKitWant=()=>!_prgKitFell&&typeof kitEnabled==='function'&&kitEnabled('PORegistry');
const _prgKitHere=r=>!!_prgKit&&_prgKit.host.isConnected&&_prgKit.host.parentNode===r;
function _prgKitDrop(){if(_prgKit){const h=_prgKit.host;_prgKit=null;try{kitUnmount(h);}catch(e){}}}
function _prgKitFall(why){
  console.warn('[por-screens] new look: '+why+'; today\'s screens are drawn');
  _prgKitDrop();_prgKitFell=true;
  const r=_prsRoot();if(r){r.classList.add('prs');prsDraw();}
}
function _prgKitPlace(r){
  _prgKitDrop();
  const K=_prgKit={host:document.createElement('div'),subs:new Set(),snap:null,moreSeq:0,moreFor:null,moreHtml:'',pics:new Map()};
  K.draw=()=>{
    if(_prgKit!==K)return;
    if(!K.host.isConnected){_prgKitDrop();return;}
    try{K.snap=_prgKitVm(K);}catch(e){_prgKitFall('model error '+(e&&e.message||e));return;}
    K.subs.forEach(f=>f());
    if(_prs.view==='po'&&_prs.more&&!K.fresh)setTimeout(_porDetailRepaint,0);
    K.fresh=false;
  };
  r.classList.remove('prs');r.innerHTML='';r.appendChild(K.host);
  try{K.snap=_prgKitVm(K);}catch(e){_prgKitFall('model error '+(e&&e.message||e));return;}
  kitMount(K.host,'PORegistry',{store:{get:()=>K.snap,subscribe:f=>{K.subs.add(f);return()=>K.subs.delete(f);}},actions:{press:_prgKitPress,find:_prgKitFind}},()=>{if(_prgKit===K)_prgKitFall('the kit did not load');},'PORegistry');
}
const _prgKitRow=f=>({fb:f.fb,id:f.id,name:f.name||'',mile:f.mile.id,stuck:f.stuck||'',days:f.days,pieces:porPieces(f),priority:f.priority||'',cap:_prsCap(f)});
// The picture of a PO as a list of addresses to try in order (porImageHTML's chain), and what stands in when there is none.
function _prgKitPic(K,f,head){
  const k=f.fb+(head?':h':''),had=K.pics.get(k);if(had&&had.po===f.po)return had.v;
  const P=f.po||{},chain=_porImgChain(P,head?'head':'tile'),code=String(P.code||'').trim(),name=String(P.name||'').trim(),id=String(P.id||P.fbKey||'');
  const v={chain:chain,code:code||id,alt:code&&name?code+', '+name:(code||name||id),none:head?'No photo of '+(code||id)+' yet':'No photo'};
  K.pics.set(k,{po:f.po,v:v});return v;
}
function _prgKitFound(){
  const q=_prs.q.trim();if(!q)return null;
  const r=prsFind(porBuild(),q),live=r.live.slice(0,6),old=r.old.slice(0,Math.max(3,6-live.length));
  return{live:live.map(f=>({fb:f.fb,id:f.id,n:f.name||f.code,w:f.mile.label+', '+_prsDays(f.days).toLowerCase()})),old:old.map(f=>({fb:f.fb,id:f.id,n:f.name||f.code,w:_prsOldWord(f)})),left:r.live.length+r.old.length-live.length-old.length};
}
function _prgKitWaiting(){
  const l=potWaiting(),n=l.filter(x=>!x.bad).length;if(!l.length)return null;
  return{n:n,bad:l.filter(x=>x.bad).map(x=>({id:x.id,n:x.n,id2:_porEsc(x.id),say:x.bad+' You said '+porMileLabel(x.to)+', '+_prsDayOf(x.day)+'.'}))};
}
function _prgKitDates(D){
  const R=_prs.range,t=_prsToday();
  return{open:_prs.dates,label:_prsDateLabel(),on:!!R,bys:_PRS_BY.map(x=>({k:x[0],t:x[1],on:(R?R.by:'made')===x[0]})),spans:prsSpans(t).map(x=>({t:x[0],v:x[1]+' '+x[2],on:!!R&&R.from===x[1]&&R.to===x[2]})),
    from:R?R.from:'',to:R?R.to:'',max:t,maxFrom:R?R.to:t,n:_porCount(D.L.length,'PO')};
}
function _prgKitRange(D){
  const R=_prs.range;if(!R)return null;
  const n=by=>D.all.filter(f=>prsIn(f,R,by)).length;
  return{head:_prsDateLabel()+': '+_porCount(D.L.length,'live PO'),made:n('made'),cut:n('cut'),qc:n('qc'),out:D.all.filter(_prsIsStuck).length-D.L.filter(_prsIsStuck).length};
}
function _prgKitOldRow(K,f){
  const S=f.steps||porSteps(f,Date.now()),said={done:'done',now:'now',missed:'not told',todo:'to come'},r=f.mark.row,mk=r&&r.lastNote;
  return{fb:f.fb,id:f.id,name:f.name||'No name',by:[f.code,f.creator,f.createdDay?'made '+_porDayShort(f.createdDay):''].filter(Boolean).join(' · '),
    badges:_porBadgeList(f).map(x=>({tone:x[0],t:x[1],title:x[2]})),
    last:mk?'Note: '+r.lastNote+' ('+_pomWhen({byName:r.lastNoteBy,at:r.lastNoteAt})+(r.noteCount>1?', '+_porCount(r.noteCount,'note'):'')+')':'',
    place:f.place,steps:S.map(x=>({state:x.state,ask:x.id==='cut'})),stepsSay:S.map(x=>x.label+(x.sure?'':'?')+': '+said[x.state]).join(', '),say:_porSay(f),
    next:f.next?{label:f.next.label+(f.next.sure||!f.next.id?'':'?'),why:f.next.why}:null,
    pcs:[f.cut!==null?_porNum(f.cut)+' cut':_porNum(f.ordered)+' ordered',f.cut!==null&&f.ordered!==null?'of '+_porNum(f.ordered)+' ordered':'',f.qc.rec>0?'QC received '+_porNum(f.qc.rec):''].filter(Boolean),
    days:f.live&&f.days!==null?(f.days?_porCount(f.days,'day'):'Today'):'',here:!!(f.live&&f.days),stuck:f.live&&f.stuck?(f.stuck==='stuck'?'Stuck':'Waiting long'):'',stuckTone:f.stuck==='stuck'?'stuck':'wait',pic:_prgKitPic(K,f)};
}
function _prgKitOld(K,D){
  const S=_porState,rows=porSelect(D.m,S),more=rows.length-S.shown;
  return{count:D.m.old.length,sort:S.sort,sorts:POR_SORTS.map(o=>({id:o.id,t:o.label})),views:POR_VIEWS.map(v=>({id:v.id,t:v.label,n:D.m.counts[v.id],on:S.view===v.id})),
    rows:rows.slice(0,S.shown).map(f=>_prgKitOldRow(K,f)),total:rows.length,more:more>0?{n:Math.min(POR_PAGE,more),left:more}:null};
}
function _prgKitMoves(f){
  const S=_prs,w=potWaitOf(f.fb),t=_prsToday(),y=porDay(Date.now()-86400000),min=potMinDay(f);
  if(w&&!w.bad)return{kind:'wait',say:'You said '+porMileLabel(w.to)+', '+_prsDayOf(w.day)+'. It is on this device and not sent yet.',n:w.n};
  if(typeof poCanCreateNow!=='function'||!poCanCreateNow())return null;
  const no=potWhyNot(f.po);if(no)return{kind:'no',text:no};
  return{kind:'pick',bad:w?w.bad+' You said '+porMileLabel(w.to)+', '+_prsDayOf(w.day)+'. Say it again if it is still right.':'',
    places:POR_MOVE_TO.filter(id=>id!==f.mile.id).map(id=>{const who=f.due.vendor&&f.due.vendor[id]||(PRS_ASK[id]||{}).who||'',nx=f.live&&f.next&&f.next.id===id?f.next.sure?'next':'likely next':'';return{id:id,t:porMileLabel(id),s:[who,nx].filter(Boolean).join(', '),on:S.pick===id};}),
    pick:S.pick,days:S.pick?[['Today',t],['Yesterday',y]].map(x=>({t:x[0],v:x[1],on:S.day===x[1],off:!!min&&x[1]<min})):[],day:S.day,min:min,max:t,save:_prsSaveText(),busy:_prsBusy,err:S.err};
}
function _prgKitPo(K){
  const S=_prs,po=_prsPo(),n=S.list.length,step={i:S.i,n:n};
  if(!po)return{missing:true,step:step};
  const f=_porOf(po),m=f.mile,art=f.article,A=PRS_ASK[m.id],Q=f.qc;
  const tags=[f.priority==='urgent'?'Urgent':f.priority==='high'?'High':'',f.held?'On hold'+(f.mark.hold.reason?': '+f.mark.hold.reason:''):''].filter(Boolean).join(', ');
  const trail=porSteps(f,Date.now()).filter(x=>x.state==='done'&&x.days>0).map(x=>x.label+' '+_porCount(x.days,'day')).join(', ');
  const fl=f.flow&&f.flow.state,enter=(fl==='draft'||fl==='in_progress')&&!(typeof poCanCreateNow==='function'&&poCanCreateNow())&&Array.isArray(session.stages)&&session.stages.indexOf('cutting')>=0&&typeof window.poeOpen==='function';
  _prsSeen=potSeen(po);
  let more=null;
  if(S.more){
    if(K.moreFor!==po||_prsMore!==po){K.moreSeq++;K.moreFor=po;K.moreHtml=_prsMoreHTML(po);_prsMore=po;K.fresh=true;}
    more={seq:K.moreSeq,html:K.moreHtml};
  }
  return{fb:po.fbKey,step:step,id:f.id,code:f.code,tags:tags,name:f.name||'No name',written:art.written||'',notInShopify:!!(f.live&&art.missing),
    age:f.live?_prsDays(f.days):_prsOldWord(f),tone:f.live?f.stuck==='stuck'?'stuck':f.stuck?'wait':'':'',where:_prsWhere(f),vendor:f.vendor?_porVendorText(f):'',
    ask:f.held?'Nobody, it is on hold':f.stuck&&A?A.ask+': '+_prsQ(A,'it'):'Nothing to ask yet',next:_prsNextText(f),
    pieces:f.cut!==null?_porNum(f.cut)+' cut of '+_porNum(f.ordered)+(Q.rec>0?'. '+_porQcOf(f):''):_porNum(f.ordered)+' ordered, no cut entered',
    moves:_prgKitMoves(f),entry:enter?po.fbKey:'',trail:trail?'Before this: '+trail:'',more:S.more,moreBox:more,pic:_prgKitPic(K,f,true),scan:true};
}
function _prgKitVm(K){
  const S=_prs,st=_porPosState(),inPage=_prsInPage(),pic=fb=>{const f=K.facts&&K.facts.get(fb);return f?_prgKitPic(K,f):{chain:[],code:'',alt:'',none:'No photo'};};
  const base={inPage:inPage,view:S.view,q:S.q,wait:_prgKitWaiting(),pic:pic,restricted:porRestricted(),mode:st};
  if(st==='ok'&&S.view==='po'&&!porRestricted())return Object.assign(base,{mode:'ok',found:_prgKitFound(),po:_prgKitPo(K)});
  if(base.restricted||st!=='ok')return Object.assign(base,{mode:base.restricted?'restricted':st});
  const D=_prsLive(),nar=_prsNar(),vm=Object.assign(base,{mode:'ok',found:_prgKitFound(),dates:S.view==='old'?null:_prgKitDates(D),range:S.view==='old'?null:_prgKitRange(D),
    notes:_porNotes().map(n=>({tone:n[0],t:n[1]})),at:_porAtText(),running:!!_porFresh.run,newPo:!!(typeof session!=='undefined'&&session&&session.canPO),total:D.m.total,narrow:nar,ranged:!!S.range});
  if(S.view==='old'){vm.old=_prgKitOld(K,D);vm.excel=vm.old.total;return vm;}
  K.facts=new Map(D.L.map(f=>[f.fb,f]));
  Object.assign(vm,{rows:D.L.map(_prgKitRow),ask:PRS_ASK,labels:Object.keys(PRS_ASK).reduce((o,id)=>{o[id]=porMileLabel(id);return o;},{}),place:S.place,chip:S.chip,page:S.page});
  vm.excel=S.view==='place'?_prsAt(D).length:D.L.length;
  return vm;
}
function _prgKitFind(q){_prs.q=String(q==null?'':q).slice(0,80);prsDraw();}
// One press of the screen = one press of today's button. d: {do, v, list, at}
function _prgKitPress(d){
  const k=d&&d.do,v=d&&d.v;if(!k)return;
  if(_prsBusy&&/^(save|to|day|step|drop)$/.test(k))return;
  if(k==='outside'){if(_prs.dates&&!d.date){_prs.dates=false;return prsDraw();}if(_prs.q&&!d.scan){_prs.q='';prsDraw();}return;}
  if(k==='moreReady'){const po=_prs.view==='po'&&_prs.more&&_prsPo();if(po&&_prgKit&&String(_prgKit.moreSeq)===String(d.v)&&_prsRoot())poMoreAfter(po);return;}
  if(k==='retry'){if(typeof window.porRetry==='function')window.porRetry();return;}
  if(k==='page'){_prs.page=Math.max(0,(d.at||0)+ +v);return prsDraw();}
  if(k==='sort'){_porState.sort=v;_porState.shown=POR_PAGE;_porSave();return prsDraw();}
  if(k==='dfrom'||k==='dto'){                                                      // a date typed in the open box (today's change handler)
    const t=_prsToday(),R=_prs.range;if(!v||v>t||v<'2020-01-01')return;
    _prsRange(k==='dfrom'?{from:v,to:R&&R.to>=v?R.to:t}:{to:v,from:R&&R.from<=v?R.from:v});return prsDraw();
  }
  const fn=_PRS_DO[k];if(typeof fn==='function')fn(v,{dataset:{list:d.list}});
}

if(typeof document!=='undefined'&&document.addEventListener){
  document.addEventListener('click',e=>{
    if(document.body.classList.contains('prs-menu')&&(!_prsRoot()||!e.target.closest('#sidebar,.topbar,#kit-shell')))return _prsMenu(false);
    const r=_prsRoot();if(!r||!r.contains(e.target)||_prgKit)return;                  // the new look closes its own boxes (_prgKitPress "outside")
    const b=e.target.closest('[data-do]');
    if(b&&!b.disabled&&!(_prsBusy&&/^(save|to|day|step|drop)$/.test(b.dataset.do)))return _PRS_DO[b.dataset.do](b.dataset.v,b);
    if(_prs.dates&&!e.target.closest('.prs-date')){_prs.dates=false;return prsDraw();}
    if(_prs.q&&!e.target.closest('.prs-scan')){_prs.q='';prsDraw();}
  });
  document.addEventListener('input',e=>{if(e.target.id==='prs-q'){_prs.q=e.target.value.slice(0,80);const fd=document.getElementById('prs-found');if(fd)fd.innerHTML=_prsFoundHTML();}});
  document.addEventListener('change',e=>{
    const id=e.target.id,v=e.target.value,t=typeof porDay==='function'?_prsToday():'';
    if(id==='prs-day')return _prsDay(v);
    if(id==='prs-sort'){_porState.sort=v;_porState.shown=POR_PAGE;_porSave();return prsDraw();}
    if((id!=='prs-from'&&id!=='prs-to')||!v||v>t||v<'2020-01-01')return;
    const R=_prs.range;
    _prsRange(id==='prs-from'?{from:v,to:R&&R.to>=v?R.to:t}:{to:v,from:R&&R.from<=v?R.from:v});_prsRangePaint();
  });
  document.addEventListener('keydown',e=>{
    if(e.key==='Enter'&&e.target.id==='prs-q'&&!e.isComposing){                          // a whole number, or the only match
      if(porGo(_prs.q,true))return;
      const r=prsFind(porBuild(),_prs.q.trim()||'-'),one=r.live.length===1?r.live[0]:!r.live.length&&r.old.length===1?r.old[0]:null;if(one)prsGoTo(one.fb);return;
    }
    if(e.key!=='Escape'||!_prsRoot()||!(document.body.classList.contains('prs-menu')||_prs.dates||_prs.q))return;
    e.preventDefault();_prsMenu(false);if(_prs.dates||_prs.q){_prs.dates=false;_prs.q='';prsDraw();}
  });
  // Back on the phone: one screen up. An open menu or date box is closed first.
  window.addEventListener('popstate',()=>{
    const r=_prsRoot();if(!r||!r.getClientRects().length)return;
    if(document.body.classList.contains('prs-menu')||_prs.dates){_prsMenu(false);_prs.dates=false;history.pushState({prs:_prsDepth()},'');return prsDraw();}
    const d=_prsHist();while(_prsDepth()>d)_prsUp(true);
  });
}
