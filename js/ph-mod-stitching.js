/* ph-mod-stitching.js: Stitching, the second tab of Production Ops: what came to the machines, what is being sewn, what is stitched, what went to QC. Prefix: phs.
   phsRender(host, only) draws the whole screen (only: nothing but its Accounts, as a page of the menu Accounts, js/accounts.js); it fills the window, the button Menu brings the bar and the tabs of Production Ops back (css/stitching.css). The rules are in js/stitch-core.js, the saves in js/stitch-save.js, the look in css/stitching.css. The lists come from allPOs and allPasses in memory;
   Refresh reads the open POs, their gate passes and the marks again. Who writes: phCanStitch (js/ph-data.js); QC and the test login only look. docs/claude/po-flow.md, "Stitching". */
const _phs={host:null,only:false,q:'',tab:'sew',open:null,lot:'sew',range:{sew:{p:'all'},labels:{p:'all'},qc:{p:'month'},output:{p:'week'},acc_week:{p:'wk'},acc_po:{p:'month'}},week:undefined,busy:false,saving:false,msg:null,ask:null,undo:null,stop:false,day:{},big:'',bundles:{},top:0,asked:false,turn:0,auto:true};
const PHS_TABS=['urgent','sew','labels','repairs','qc','output'],PHS_PERIODS=['today','week','month','all','dates'],PHS_MANY=200;   // PHS_MANY: rows drawn of a list that only grows

/* ── small parts ── */
const _phsD=(key,p)=>phI18nD('stc.'+key,p);
const _phsPos=()=>allPOs.filter(p=>p&&p.flow===2).map(stcView);
const _phsPo=()=>{const p=allPOs.find(x=>x.id===_phs.open);return p?stcView(p):null;};
function _phsBtn(cls,key,fn,p){const b=phEl('button','phs-btn '+cls,_phsD(key,p));b.setAttribute('type','button');b.addEventListener('click',fn);return b;}
const _phsTag=(kind,text)=>phEl('span','phs-tag '+kind,text);                       // kind: ok, warn, bad, or '' ; the stylesheet puts the icon in front
const _phsNote=(kind,text)=>phEl('p','phs-note '+kind,text);
const _phsDay=(ms,time)=>ms?new Date(ms).toLocaleString('en-GB',Object.assign({timeZone:'Asia/Karachi',day:'numeric',month:'short'},time?{hour:'2-digit',minute:'2-digit'}:{})):'';
const _phsJob=k=>phI18nD('poe.job_'+k);
function _phsSince(ms){const n=ms?Math.max(0,porDaysBetween(porDay(ms),porDay(Date.now()))):null;return n===null?'':_phsD(n===0?'today_in':n===1?'day_in':'days_in',{n});}
function _phsImg(src,w){src=_plibImg(src,w);if(!src)return null;const i=document.createElement('img');i.src=src;i.alt='';i.loading='lazy';return i;}
const _phsPic=po=>phEl('span','phs-pic',null,[_phsImg(po.imgFront,160)]);
const _phsDate=day=>_porDayShort(day);
const _phsPace=n=>String(n>=10?Math.round(n):Math.round(n*10)/10);                   // pieces a day
const _phsDays=n=>_phsD(n===1?'one_day':'n_days',{n});
const _phsNum=(key,n,cls)=>phEl('span','phs-num '+(cls||''),null,[phEl('b','',String(n)),phEl('span','',_phsD(key))]);
const _phsStill=lot=>lot==='labels'?'still_here':'sewing';                        // what is received and not stitched: labels are not sewing
function _phsName(po){return phEl('span','phs-name',null,[phEl('b','',po.name||'—'),phEl('span','phs-mute',[po.code,po.colour].filter(Boolean).join(' · '))]);}
const _phsNo=po=>{const b=phEl('button','phs-no',po.id);b.setAttribute('type','button');b.addEventListener('click',()=>phsOpen(po.id));return b;};
/* Where the rest is, in words: at a vendor, not sent yet. */
const _phsWait=w=>_phsD(w.left===null?'at_vendor':w.left?'left_at':w.n?'part_not_sent':'not_sent',{n:w.left||w.n,vendor:w.vendor,job:_phsJob(w.kind)});
function _phsTags(r){
  const t=[],s=r.s;
  if(s.stop)t.push(_phsTag('bad',_phsD('stopped',{why:stcWhyText(s.stop.why)})));
  if(r.hold)t.push(_phsTag('bad',phI18nD('cutting.hold',{why:r.hold.reason||'—'})));
  (r.units||[]).forEach(x=>t.push(_phsTag('bad',phI18nD(x.of>1?'urg.on_any':'urg.on_po',{n:x.n,of:x.of}))));
  if(r.urgent)t.push(_phsTag('bad',phI18nD('poe.p_urgent')));else if(r.high)t.push(_phsTag('warn',phI18nD('poe.p_high')));
  if(s.short)t.push(_phsTag('bad',_phsD('short',{n:s.short})));
  if(s.dam)t.push(_phsTag('warn',_phsD('damaged_n',{n:s.dam})));
  if(s.over)t.push(_phsTag('warn',_phsD('over',{n:s.over})));
  s.come.wait.forEach(w=>t.push(_phsTag('warn',_phsWait(w))));
  return t;
}
const _phsMark=id=>{const r=phMarkOf(id);return r&&r.marks;};

/* ── opening ── */
const _phsScroll=()=>document.getElementById('main-content');
function phsOpen(id,lot){
  if(_phs.only)return phsGo(id);
  const m=_phsScroll(),po=allPOs.find(p=>p.id===id);if(!po)return;
  if(!_phs.open)_phs.top=m?m.scrollTop:0;
  if(!(history.state&&history.state.phs))history.pushState({phs:1},'');               // the browser's Back comes back to the lists, it does not leave the app
  Object.assign(_phs,{open:id,auto:!lot,lot:lot||stcLotNow(stcView(po),allPasses),msg:null,ask:null,undo:null,stop:false,day:{},big:'',q:''});
  phsRender(_phs.host);if(m)m.scrollTop=0;
  _phsFresh(po);_phsBundles(po);
}
/* The open PO and its gate passes as the server has them now. The PO is on the screen already, from memory; no answer: it stays so. */
async function _phsFresh(po){
  const turn=++_phs.turn,id=po.fbKey||po.id,sign=()=>JSON.stringify([_phsPo(),allPasses.filter(g=>g.poId===po.id)]),was=sign();
  try{
    const now=await _ponLive(id),held=allPOs.find(p=>(p.fbKey||p.id)===id);
    if(!now||!held||stcLog(held).every(e=>stcLog(now).some(x=>x.id===e.id)))_ponHold(now,id);        // a save of this page that was quicker than this read stays
    await stcPassesNow(now);
  }catch(e){}
  if(turn!==_phs.turn||_phs.open!==po.id||sign()===was)return;
  const p=_phsPo();if(p&&_phs.auto&&!Object.keys(stcTyped(p.id,_phs.lot)).length)_phs.lot=stcLotNow(p,allPasses);
  _phsPaint();
}
/* The bundles of a PO with their numbers, read once. Not read: the pieces as typed at the cut stay, and nothing waits for it. */
async function _phsBundles(po){
  if(_phs.bundles[po.id])return;
  const r=await poPrintReadBundles(po);if(!r.ok||!r.list.length)return;
  _phs.bundles[po.id]=r.list;if(_phs.open===po.id)_phsPaint();
}
function _phsLists(){Object.assign(_phs,{open:null,msg:null,ask:null,big:''});phsRender(_phs.host);const m=_phsScroll();if(m)m.scrollTop=_phs.top;}
function _phsBack(){_phsLists();if(history.state&&history.state.phs)history.back();}
/* From another page (QC receiving): this PO in Stitching. */
function phsGo(id){Object.assign(_phs,{open:id,lot:'sew',day:{},big:''});window.showPage(PH_PAGE_ID);phGoTab('stitching');const po=allPOs.find(p=>p.id===id);if(po){_phsFresh(po);_phsBundles(po);}}
/* What the scanner or a hand put in the box: a PO number opens that PO, anything else opens the only PO of the list it fits. */
async function phsFind(){
  const q=scbNormalise(_phs.q),id=phPoKey(q),say=(key,p,old)=>{_phs.msg={kind:'warn',text:phI18nD(key,p),old};_phsPaint();};
  if(_phs.tab==='accounts'&&!_phs.open&&!id)return;                                  // there the box is the search
  _phsScan.reset();if(!q)return;
  if(!id){
    const l=stcRows(_phsPos(),_phs.tab==='labels'?'labels':'sew',{q,passes:allPasses,mark:_phsMark}),all=l.here.concat(l.coming);
    return all.length===1?phsOpen(all[0].po.id):say(all.length?'cutting.many':'cutting.none',{n:all.length,q});
  }
  let po=allPOs.find(p=>p.id===id);
  if(!po||po.flow===2&&stcWhyNot(po)){                                                // not here, or not right when this page loaded: the server knows
    const turn=++_phs.turn;let now;
    try{now=await _ponLive(id);}catch(e){if(!po)return say('cutting.offline',{po:id});now=po;}
    if(turn!==_phs.turn)return;                                                       // the next PO was scanned meanwhile
    if(!now)return say('cutting.none',{q:id});
    if(now!==po)_ponHold(po=now);
  }
  const no=stcWhyNot(po);
  if(no)return say(no,{po:id},po.flow!==2?po.fbKey:null);
  phsOpen(id);
}
/* The open new-style POs, their gate passes and the marks again, nothing else. */
async function phsRefresh(){
  if(_phs.busy)return;
  if(_phs.only)return staRead(true);
  _phs.busy=true;_phs.msg=null;_phs.bundles={};_phsPaint();
  if(_phs.tab==='accounts')staRead(true);
  try{
    await _ponPosNow();
    await Promise.all([porPassesAgain(allPOs.filter(p=>!stcWhyNot(p)&&vgpJobs(p).length).map(p=>p.id)),phLoadAll({only:['marks'],force:true}),phuLoad(true)]);
  }catch(e){console.warn('[stitching] refresh failed:',e);_phs.msg={kind:'bad',text:phI18nD('cutting.no_refresh')};}
  _phs.busy=false;_phsPaint();
}

/* ── the lists ── */
const _phsKey=()=>_phs.tab==='accounts'?'acc_'+_sta.tab:_phs.tab,_phsRange=()=>_phs.range[_phsKey()],_phsSpanOf=tab=>stcSpan(_phs.range[tab],Date.now());
function _phsRow(r){
  const po=r.po,s=r.s,first=!s.started&&s.come.n>0&&phCanStitch();
  return phEl('li','phs-row'+(r.urgent||r.units?' urgent':''),null,[_phsPic(po),phEl('span','phs-id',null,[_phsNo(po),phEl('span','phs-tags',null,_phsTags(r))]),_phsName(po),
    phEl('span','phs-nums',null,[_phsNum('came',s.come.n),_phsNum('received',s.rec),_phsNum(_phsStill(s.lot),s.sewing,s.sewing?'on':''),_phsNum('waiting',s.wait,s.wait?'on':''),_phsNum('handed',s.sent)]),
    phEl('span','phs-mute phs-since',_phsSince(s.sinceMs)),_phsBtn(first?'key':'',first?'receive':'open',()=>phsOpen(po.id,s.lot))]);
}
function _phsGroup(title,rows){return phEl('section','phs-group',null,[phEl('h2','',title),phEl('ul','',null,rows)]);}
function _phsList(box,l){
  if(l.hidden)box.appendChild(_phsNote('',_phsD('hidden_n',{n:l.hidden})));
  if(!l.here.length&&!l.coming.length){box.appendChild(_phsNote('',_phs.q?phI18nD('cutting.no_match'):_phsD(_phsRange().p==='all'?'none_'+_phs.tab:'none_dates')));return;}
  if(l.here.length)box.appendChild(_phsGroup(_phsD('here',{n:l.here.length}),l.here.map(_phsRow)));
  if(l.coming.length)box.appendChild(_phsGroup(_phsD('coming',{n:l.coming.length}),l.coming.map(_phsRow)));
}
const _phsLotTag=(po,lot)=>stcLots(po).length>1?_phsTag('',_phsD('lot_'+lot)):null;
function _phsAtQc(box,l){
  if(!l.length){box.appendChild(_phsNote('',_phs.q?phI18nD('cutting.no_match'):_phsD('none_dates')));return;}
  const now=Date.now();
  box.appendChild(_phsGroup(_phsD('at_qc_n',{n:l.length}),l.slice(0,PHS_MANY).map(r=>{
    const s=r.s,x=stcTimes(r.po,s,now,_phs.week);
    return phEl('li','phs-row',null,[_phsPic(r.po),phEl('span','phs-id',null,[_phsNo(r.po),phEl('span','phs-tags',null,[_phsLotTag(r.po,s.lot),s.dam?_phsTag('warn',_phsD('damaged_n',{n:s.dam})):null])]),_phsName(r.po),
      phEl('span','phs-nums',null,[_phsNum('handed',s.sent),_phsNum('start',_phsDate(s.start)),_phsNum('last_drop',_phsDate(s.last)),_phsNum('days',x.days),_phsNum('pace',_phsPace(x.pace),'on')]),phEl('span','phs-since'),_phsBtn('','open',()=>phsOpen(r.po.id,s.lot))]);
  })));
  if(l.length>PHS_MANY)box.appendChild(_phsNote('',_phsD('first_n',{n:PHS_MANY,all:l.length})));
}
function _phsRepairs(box,l){
  box.appendChild(_phsNote('',_phsD(l.length?'repairs_note':'none_repairs')));
  if(!l.length)return;
  box.appendChild(_phsGroup(_phsD('repairs_n',{n:l.reduce((a,r)=>a+r.n,0)}),l.map(r=>phEl('li','phs-row',null,[_phsPic(r.po),
    phEl('span','phs-id',null,[_phsNo(r.po),phEl('span','phs-tags',null,[_phsTag('warn',_phsD('k_'+r.kind))])]),_phsName(r.po),
    phEl('span','phs-nums',null,[_phsNum('pieces',r.n,'on')].concat(Object.keys(r.sizes).map(z=>phEl('span','phs-num',null,[phEl('b','',String(r.sizes[z])),phEl('span','',z)])))),
    phEl('span','phs-mute phs-since',_phsSince(r.ms)),_phsBtn('','open',()=>phsOpen(r.po.id))]))));
}
function _phsToggle(on,text,fn){const b=phEl('button','phs-tog',text);b.setAttribute('type','button');b.setAttribute('aria-pressed',String(on));b.addEventListener('click',fn);return b;}
/* The one control for dates: what it means is different in each tab, and each tab keeps its own choice. */
function _phsWhen(box){
  const r=_phsRange();if(!r||_phs.open)return;
  const pick=phEl('select','phs-in');pick.id='phs-when-pick';pick.title=phI18nAttr(_phs.tab==='accounts'?_staD('when_'+_sta.tab):_phsD('when_'+_phs.tab));pick.setAttribute('aria-label',pick.title);
  (_phsKey()==='acc_week'?['wk',...PHS_PERIODS.slice(2)]:PHS_PERIODS).forEach(p=>{const o=document.createElement('option');o.value=p;o.textContent=phI18nAttr(_phsD('p_'+p));pick.appendChild(o);});
  pick.value=r.p;pick.onchange=()=>{const was=stcSpan(r,Date.now())||stcSpan({p:'month'},Date.now());_phs.range[_phsKey()]=pick.value==='dates'?{p:'dates',from:was[0],to:was[1]}:{p:pick.value};_phsPaint();};
  box.appendChild(pick);
  if(r.p==='dates')['from','to'].forEach(k=>{
    const i=phEl('input','phs-in');i.type='date';i.id='phs-'+k;i.value=r[k];i.setAttribute('aria-label',phI18nAttr(_phsD(k)));i.onchange=()=>{if(i.value){r[k]=i.value;_phsPaint();}};box.appendChild(i);
  });
}
function _phsOutput(box,o){
  const now=Date.now(),both=!!o.sum.labels,lot=x=>both?_phsTag('',_phsD('lot_'+x)):null,tr=(cls,head,x,more)=>phEl('tr',cls,null,[head].concat([x.in,x.made,x.bad,x.out].concat(more||[]).map(n=>phEl('td','n',String(n)))));
  const table=(head,cols,rows)=>phEl('table','phs-table',null,[phEl('thead','',null,[phEl('tr','',null,[phEl('th','',_phsD(head))].concat(['received','stitched','damaged','handed'].concat(cols).map(c=>phEl('th','n',_phsD(c)))))]),phEl('tbody','',null,rows)]);
  const s=stcSpan(_phsRange(),now);
  if(!o.days.length){box.appendChild(_phsNote('',_phs.q?phI18nD('cutting.no_match'):_phsD(s&&s[0]>s[1]?'dates_wrong':'none_output')));return;}
  box.appendChild(phEl('div','phs-out',null,[
    table('day',[],o.days.map(x=>tr('',phEl('td','',null,[phEl('span','',_phsDate(x.day)),lot(x.lot)]),x)).concat(['sew','labels'].filter(k=>o.sum[k]).map(k=>tr('sum',phEl('th','',null,[phEl('span','',_phsD('total')),lot(k)]),o.sum[k])))),
    table('po',['start','last_drop','days','pace'],o.pos.slice(0,PHS_MANY).map(x=>{
      const st=stcState(x.po,x.lot,allPasses),y=stcTimes(x.po,st,now,_phs.week);
      return tr('',phEl('td','',null,[_phsNo(x.po),lot(x.lot),phEl('span','phs-mute',x.po.name||'')]),x,[_phsDate(st.start),_phsDate(st.last),y.days||'',y.pace?_phsPace(y.pace):'']);
    }))]));
  if(o.pos.length>PHS_MANY)box.appendChild(_phsNote('',_phsD('first_n',{n:PHS_MANY,all:o.pos.length})));
}

/* ── one PO ── */
/* One save of the screen. The typed numbers of a refused one come back to the boxes (js/stitch-save.js). */
async function _phsSave(x){
  if(_phs.saving)return;
  const id=_phs.open,po=_phsPo();
  Object.assign(_phs,{saving:true,msg:null,ask:null});_phsPaint();
  const r=await stcTell(po.fbKey||id,x);_phs.saving=false;
  if(_phs.open===id){
    if(r.ok)Object.assign(_phs,{undo:null,stop:false,day:{},msg:r.kept?{kind:'warn',text:phI18nD(r.why)}:{kind:'ok',text:_phsD('saved')}});
    else if(r.code==='ask')_phs.ask={x,text:phI18nD(r.key,r.p)};
    else if(r.code!=='failed')_phs.msg={kind:'bad',text:r.key?phI18nD(r.key,r.p):r.error};
  }
  _phsPaint();
}
/* A row of boxes, one for each size: fill, or what somebody typed there. q gets what they show. Enter goes to the next box of the panel, then to its button. */
function _phsBoxes(row,sizes,q,fill,label,after){
  const typed=Object.assign({},stcTyped(_phs.open,_phs.lot)[row]);Object.assign(q,fill,typed);
  return phEl('div','phs-boxes',null,sizes.map(z=>{
    const i=phEl('input','phs-in n');Object.assign(i,{id:'phs-'+row+'-'+z,type:'text',autocomplete:'off',value:q[z]===undefined?'':String(q[z])});i.disabled=_phs.saving;i.setAttribute('inputmode','numeric');
    i.setAttribute('aria-label',phI18nAttr(phI18nD('stc.box',{what:_phsD(label),size:z})));
    i.oninput=()=>{q[z]=typed[z]=i.value;i.classList.toggle('wrong',!stcRead({v:i.value}));stcType(_phs.open,_phs.lot,row,typed);after();};
    i.onkeydown=ev=>{
      if(ev.key!=='Enter')return;ev.preventDefault();
      const all=[...i.closest('.phs-panel').querySelectorAll('.phs-in.n,.phs-btn.go')],n=all[all.indexOf(i)+1];if(n){n.focus();if(n.select)n.select();}
    };
    return phEl('label','phs-box',null,[phEl('span','',z),i]);
  }));
}
/* One step of a PO: its boxes, the day it is for (today, or a day before for work typed in late) and its button. rows: [[name, sizes, fill, words]], the first holds the good pieces. */
function _phsStep(s,what,head,note,rows){
  const p=phEl('section','phs-panel'),today=porDay(Date.now()),h=phEl('div','phs-ph',null,[phEl('h2','',_phsD(head))]),q=rows.map(()=>({}));
  p.appendChild(h);p.appendChild(phEl('p','phs-mute',note));if(!rows.length)return p;
  const d=phEl('input','phs-in phs-day');d.type='date';d.id='phs-day-'+what;d.value=_phs.day[what]||today;d.max=today;d.min=porDay(Date.now()-STC_BACK*864e5);d.disabled=_phs.saving;d.title=phI18nAttr(_phsD('day_of'));d.setAttribute('aria-label',d.title);
  const late=()=>d.classList.toggle('late',d.value!==today);d.onchange=()=>{if(!d.value)d.value=today;_phs.day[what]=d.value;late();};late();h.appendChild(d);
  const read=()=>{const m=q.map(stcRead);return m.includes(null)?null:m;},go=_phsBtn('go key',what+'_n',()=>{
    const m=read();if(!m){_phs.msg={kind:'bad',text:_phsD('no_number')};_phsPaint();return;}
    _phsSave(Object.assign({what,lot:s.lot,sizes:m[0],day:_phs.day[what]||''},m[1]?{bad:m[1]}:{}));
  }),sum=()=>{const m=read(),n=m&&m.reduce((a,x)=>a+stcSum(x),0);phI18nSet(go,_phsD(what+'_n',{n:m?n:'?'}));go.disabled=_phs.saving||!!m&&!n;};
  go.id='phs-go-'+what;                                                            // a new drawing gives it the focus back
  rows.forEach((r,k)=>{if(k)p.appendChild(phEl('h3','',_phsD(r[3])));const b=_phsBoxes(r[0],r[1],q[k],r[2],r[3],sum);if(k)b.classList.add('again');p.appendChild(b);});
  p.appendChild(go);sum();return p;
}
function _phsSteps(s,sizes){
  const typed=stcTyped(_phs.open,s.lot),has=(z,...rows)=>rows.some(k=>typed[k]&&typed[k][z]),left=Math.max(0,s.come.n-s.rec),fill=stcFillOut(s),still=z=>(s.in[z]||0)>(s.made[z]||0)+(s.bad[z]||0);
  const m=sizes.filter(z=>still(z)||has(z,'made','bad')),o=sizes.filter(z=>fill.sizes[z]||has(z,'out')),b=sizes.filter(z=>fill.bad[z]||has(z,'obad')),labels=s.lot==='labels';
  return phEl('div','phs-steps',null,[
    _phsStep(s,'in','received',!left?_phsD(s.come.n?'all_received':'none_came'):_phsD(s.come.sure?'fill_yes':'fill_no',{n:left}),[['in',sizes,stcFill(s),'received']]),
    _phsStep(s,'made',labels?'labels_on':'stitched',_phsD(s.sewing?'made_note':s.started?'nothing_sewing':'receive_first',{n:s.sewing}),m.length?[['made',m,{},'stitched'],['bad',m,{},'damaged']]:[]),
    _phsStep(s,'out','hand_over',_phsD(s.wait?'out_note':s.sent?'nothing_waiting':'stitch_first',{n:s.wait}),o.length||b.length?[['out',o,fill.sizes,'handed']].concat(b.length?[['obad',b,fill.bad,'damaged']]:[]):[])]);
}
/* Work stopped: one press on a ready reason, or a typed one. */
function _phsStop(s){
  const i=phEl('input','phs-in'),save=why=>_phsSave({what:'stop',lot:s.lot,why});i.id='phs-why';i.maxLength=120;i.placeholder=phI18nAttr(phI18nD('stc.why_ph'));i.setAttribute('aria-label',phI18nAttr(phI18nD('stc.why_ph')));
  const typed=()=>{const v=i.value.trim();if(v)save(v);};i.onkeydown=ev=>{if(ev.key==='Enter'){ev.preventDefault();typed();}};
  return phEl('section','phs-panel phs-stop',null,[phEl('h2','',_phsD('why_stop')),phEl('div','phs-bar',null,STC_WHY.map(w=>_phsBtn('bad '+w,'why_'+w,()=>save(w)))),phEl('div','phs-bar',null,[i,_phsBtn('','save_reason',typed),_phsBtn('quiet','cancel',()=>{_phs.stop=false;_phsPaint();})])]);
}
function _phsLog(po){
  const waits=new Set(stcWaiting().map(x=>x.entry.id)),l=stcLog(po),stands=new Set(stcStands(po).map(e=>e.id)),two=stcLots(po).length>1;
  const rows=l.slice().reverse().map(e=>{
    const x=stcSay(e),gone=e.what!=='undo'&&!stands.has(e.id),can=phCanStitch()&&!gone&&['in','made','out'].includes(e.what),li=phEl('li','phs-log'+(gone?' gone':''));
    li.appendChild(phEl('span','',null,[phEl('b','',phI18nD(x.key,x.p)),phEl('span','phs-mute',[_phsDay(e.at,true),e.byName||e.by].filter(Boolean).join(' · ')),two?_phsTag('',_phsD('lot_'+e.lot)):null,
      e.day&&e.day!==porDay(e.at)?_phsTag('',_phsD('for_day',{day:_phsDate(e.day)})):null,
      gone?_phsTag('warn',_phsD('taken_back')):null,waits.has(e.id)?_phsTag('warn',_phsD('waits')):null]));
    if(can&&_phs.undo!==e.id)li.appendChild(_phsBtn('quiet','take_back',()=>{_phs.undo=e.id;_phsPaint();const f=document.getElementById('phs-undo');if(f)f.focus();}));
    if(can&&_phs.undo===e.id){
      const i=phEl('input','phs-in');i.id='phs-undo';i.maxLength=120;i.placeholder=phI18nAttr(phI18nD('stc.undo_ph'));i.setAttribute('aria-label',phI18nAttr(phI18nD('stc.undo_ph')));
      const go=()=>_phsSave({what:'undo',lot:e.lot,undo:e.id,why:i.value.trim()});i.onkeydown=ev=>{if(ev.key==='Enter'){ev.preventDefault();go();}};
      li.appendChild(phEl('span','phs-bar',null,[i,_phsBtn('bad','take_back',go),_phsBtn('quiet','cancel',()=>{_phs.undo=null;_phsPaint();})]));
    }
    return li;
  });
  return phEl('section','phs-panel phs-logs',null,[phEl('h2','',_phsD('log')),rows.length?phEl('ul','',null,rows):phEl('p','phs-mute',_phsD('log_none'))]);
}
/* The pictures and what is recorded of the PO. What is not recorded is left out. Never a cost. */
function _phsInfo(po,r){
  const s=r.s,Q=porQc(po),cut=stcSum(po.cutQty),day=stcCutDay(po),dl=phEl('dl',''),fact=(key,text)=>{if(text){dl.appendChild(phEl('dt','',_phsD(key)));dl.appendChild(phEl('dd','',text));}},join=(...l)=>l.filter(Boolean).join(', ');
  const pics=['imgFront','imgBack'].map(k=>_phsImg(po[k],400)).filter(Boolean),pic=phEl('button','phs-pics',null,pics);pic.id='phs-pic';pic.setAttribute('type','button');pic.setAttribute('aria-label',phI18nAttr(_phsD('pics_large')));pic.addEventListener('click',()=>_phsLarge('pics'));
  const made=porDay(po.createdAt||po.ts),two=po.fabric2&&po.fabric2.type;
  if(po.finishedColour&&po.finishedColour!==po.colour)fact('k_colour',[po.colour,po.finishedColour].filter(Boolean).join(' → '));
  fact('k_fabric',join(po.fabric,two));
  fact('k_pieces',Number(po.qty)?_phsD('ordered_cut',{a:po.qty,b:cut}):_phsD('cut_n',{b:cut}));
  fact('k_cut',join(_phsDate(day),po.cutMaster||po.cutEntry&&po.cutEntry.master));
  const jobs=vgpJobs(po).map(j=>phEl('span','phs-job',_phsOutside(po,j)));if(jobs.length){dl.appendChild(phEl('dt','',_phsD('k_outside')));dl.appendChild(phEl('dd','',null,jobs));}
  fact('k_made',join(po.createdBy,_phsDate(made)));fact('k_due',_phsDate(po.dueDate));fact('k_notes',po.notes);
  const extra=s.come.also.map(a=>_phsTag('warn',_phsD('also',{job:_phsJob(a.kind),vendor:a.vendor}))).concat(Q.rec>0?_phsTag('',_phsD('qc_counted',{n:Q.rec})):null);
  return phEl('section','phs-info',null,[pics.length?pic:null,phEl('h1','',po.id),_phsName(po),phEl('span','phs-tags',null,_phsTags(r).concat(extra)),dl]);
}
/* One outside job in words: back on a day, there since a day, or still to come. */
function _phsOutside(po,j){
  const b=vgpBefore(po,j.kind,allPasses),l=vgpPassesOf(po,j.kind,allPasses),p={job:_phsJob(j.kind),vendor:j.vendor},out=l.find(g=>g.expectReturn);
  if(b)return _phsD(b.was==='back'?'job_back':'job_out',Object.assign(p,{day:b.p&&b.was==='back'?_phsDay(porMs(b.p.closedAt)):''}));
  if(!l.length)return _phsD('job_next',p);
  return _phsD(out?'job_out':'job_back',Object.assign(p,{vendor:l[l.length-1].dest||j.vendor,day:out?_phsDate(out.date):_phsDay(Math.max(...l.map(g=>porMs(g.closedAt)||0)))}));
}
/* Received, first to QC, all to QC, and how long it takes. */
function _phsTime(po,s){
  const box=phEl('div','phs-time');if(!s.started)return box;
  const x=stcTimes(po,s,Date.now(),_phs.week),say=(key,day)=>{if(day)box.appendChild(_phsTag('ok',_phsD(key,{day:_phsDate(day)})));};
  say('t_start',s.start);if(s.first!==s.last)say('t_first',s.first);say('t_last',s.last);
  box.appendChild(phEl('b','',s.last?_phsDays(x.days):_phsD('day_n',{n:x.days})));
  if(!s.last&&s.fin)box.appendChild(phEl('span','',_phsD('stitched_n',{n:s.fin})));
  if(x.pace)box.appendChild(phEl('b','',_phsD('a_day',{n:_phsPace(x.pace)})));
  if(x.more)box.appendChild(phEl('span','',_phsD(x.more===1?'more_day':'more_days',{n:x.more})));
  return box;
}
/* What covers the page until it is closed: the pictures, or every bundle. */
function _phsLarge(what){
  const was=_phs.big;_phs.big=what;_phsPaint();
  const f=document.getElementById(what?'phs-shut':was==='pics'?'phs-pic':'phs-bun');if(f)f.focus();
}
function _phsBig(po,bundles,sizes){
  const shut=_phsBtn('','close',()=>_phsLarge('')),d=phEl('div','phs-big',null,[phEl('div','phs-sheet',null,[phEl('div','phs-ph',null,[phEl('h2','',_phs.big==='pics'?po.id:_phsD('bundles_of',{po:po.id})),shut]),
    _phs.big==='pics'?phEl('div','phs-large',null,['imgFront','imgBack'].map(k=>_phsImg(po[k],1200))):phEl('div','phs-all',null,sizes.filter(z=>bundles[z]).map(z=>phEl('div','',null,[phEl('h3','',z+': '+bundles[z].length),phEl('p','',bundles[z].map(_phsBundle).join(', '))])))])]);
  shut.id='phs-shut';d.setAttribute('role','dialog');d.setAttribute('aria-modal','true');d.addEventListener('click',ev=>{if(ev.target===d)_phsLarge('');});
  d.addEventListener('keydown',ev=>{if(ev.key==='Tab'){ev.preventDefault();shut.focus();}});   // one button: the focus stays here
  return d;
}
const _phsBundle=b=>(b.no===null?'':'#'+b.no+' ')+b.n;
/* The numbers: a row for each count and a column for each size, with the bundles of each size on top. */
function _phsGrid(s,sizes,bundles){
  const grid=phEl('div','phs-grid'),n=Object.values(bundles).reduce((a,l)=>a+l.length,0),KEEP=3;grid.setAttribute('role','table');grid.setAttribute('style','--n:'+(sizes.length+1));
  const line=(cls,head,cells)=>{const row=phEl('div','phs-line '+cls);row.setAttribute('role','row');[head].concat(cells).forEach((c,i)=>{const e=c&&c.nodeType?c:phEl('span','',c);e.classList.add(i?'n':'h');e.setAttribute('role',i&&cls!=='top'?'cell':i?'columnheader':'rowheader');row.appendChild(e);});grid.appendChild(row);};
  const by=(f,total,known)=>sizes.map(z=>known===false?'?':String(f(z))).concat(String(total)),at=m=>z=>m[z]||0;
  line('top',_phsD('size'),sizes.concat(_phsD('total')));
  if(n){
    const all=_phsBtn('quiet',n===1?'one_bundle':'all_bundles',()=>_phsLarge('bundles'),{n});all.id='phs-bun';
    line('bun',_phsD('bundles'),sizes.map(z=>{const l=bundles[z]||[],more=l.length-KEEP;return phEl('span','',null,(more>1?l.slice(0,KEEP-1):l).map(b=>phEl('span','',_phsBundle(b))).concat(more>1?phEl('span','phs-mute',_phsD('more_n',{n:l.length-KEEP+1})):null));}).concat(phEl('span','',null,[all])));
  }
  line('',_phsD('came'),by(at(s.come.sizes),s.come.n,s.come.sure));line('',_phsD('received'),by(at(s.in),s.rec));
  line('on',_phsD(_phsStill(s.lot)),by(z=>(s.in[z]||0)-(s.made[z]||0)-(s.bad[z]||0),s.sewing));line('on',_phsD('waiting'),by(z=>(s.made[z]||0)+(s.bad[z]||0)-(s.out[z]||0)-(s.outBad[z]||0),s.wait));
  line('',_phsD('handed'),by(z=>(s.out[z]||0)+(s.outBad[z]||0),s.sent));line('',_phsD('damaged'),by(at(s.bad),s.dam));
  return grid;
}
function _phsOne(box,po){
  const s=stcState(po,_phs.lot,allPasses),sizes=stcSizes(po,s),can=phCanStitch()&&!stcWhyNot(po),bundles=stcBundles(po,_phs.bundles[po.id]),left=phEl('div','phs-mid');
  left.appendChild(_phsGrid(s,sizes,bundles));
  if(s.come.lost)left.appendChild(_phsNote('warn',_phsD('bundles_short',{n:s.come.lost})));
  box.appendChild(phEl('div','phs-one',null,[_phsInfo(po,Object.assign({s,units:urgMarks(phuPlan(s.lot))[po.id]},stcMarks(po,_phsMark(po.id)))),_phsTime(po,s),left,_phsLog(po),can?phEl('div','phs-work',null,[_phs.stop?_phsStop(s):null,_phsSteps(s,sizes)]):null]));
  if(_phs.big)box.appendChild(_phsBig(po,bundles,sizes));
}
/* The top line while a PO is open: back, its two lots, and what can be done with the whole PO. */
function _phsActs(box,po){
  const can=phCanStitch()&&!stcWhyNot(po),s=stcState(po,_phs.lot,allPasses),lots=stcLots(po);
  [_phsBtn('','back',_phsBack)].concat(lots.length>1?lots.map(l=>_phsToggle(_phs.lot===l,_phsD('lot_'+l),()=>{Object.assign(_phs,{lot:l,auto:false,ask:null,undo:null,stop:false,day:{},msg:null});_phsPaint();})):[],
    can&&(s.stop||s.list!=='done')?s.stop?_phsBtn('key','go_on',()=>_phsSave({what:'go',lot:s.lot})):_phsBtn('','stop',()=>{_phs.stop=!_phs.stop;_phsPaint();}):[],
    _phsBtn('','print',()=>window.generatePOPdf(po.fbKey||po.id))).forEach(b=>box.appendChild(b));
}

/* ── the page ── */
/* What waits on this device, and what was refused when it was sent. */
function _phsWaits(said){
  const l=stcWaiting(),n=l.filter(x=>!x.bad).length;
  if(n){const p=_phsNote('warn',_phsD('waiting_n',{n}));p.appendChild(_phsBtn('','send_now',stcSend));said.appendChild(p);}
  l.filter(x=>x.bad).forEach(x=>{
    const w=stcSay(x.entry),b=x.bad,p=_phsNote('bad',_phsD('refused',{po:x.id,what:phI18nD(w.key,w.p)}));
    [phEl('span','',b.key?phI18nD(b.key,b.p):b.error),_phsBtn('','again',()=>stcAgain(x.entry.id)),_phsBtn('quiet','forget',()=>stcForget(x.entry.id))].forEach(c=>p.appendChild(c));
    said.appendChild(p);
  });
}
/* Everything under the scan box. The box is never drawn again while somebody types in it; another box keeps its focus and its cursor. */
function _phsPaint(){
  const box=document.getElementById('phs-body');if(!box)return;
  if(_phs.tab==='accounts'&&!stbSees())_phs.tab='sew';                                   // another login on the same page
  const said=phClear(document.getElementById('phs-said')),tabs=phClear(document.getElementById('phs-tabs')),when=phClear(document.getElementById('phs-when')),ref=document.getElementById('phs-refresh'),at=document.activeElement,was=at&&/^phs-/.test(at.id)&&at.closest('.phs-body,#phs-when')?{id:at.id,v:at.value,a:at.selectionStart,b:at.selectionEnd}:null;
  ref.disabled=_phs.busy;phI18nSet(ref,phI18nD(_phs.busy?'shell.refreshing':'cutting.refresh'));
  phClear(box);
  const failed=_posLoadFailed||[];
  if(!_phs.only&&!allPOs.length&&(_posLoadAt===null||failed.includes('pos'))){box.appendChild(_phsNote(_posLoadAt===null?'':'bad',phI18nD(_posLoadAt===null?'cutting.loading':'cutting.no_pos')));return;}
  if(!_phs.only&&failed.includes('gatepasses'))said.appendChild(_phsNote('bad',_phsD('no_passes')));
  if(!_phs.only)_phsWaits(said);
  if(_phs.msg){const p=said.appendChild(_phsNote(_phs.msg.kind,_phs.msg.text));if(_phs.msg.old){const old=_phs.msg.old,b=phEl('button','phs-btn',phI18nD('cutting.open_page'));b.addEventListener('click',()=>window.openPODetail(old));p.appendChild(b);}}
  if(_phs.ask){
    const a=_phs.ask,p=_phsNote('warn',a.text);p.appendChild(_phsBtn('key','yes_save',()=>_phsSave(Object.assign({},a.x,{extra:true}))));p.appendChild(_phsBtn('quiet','no_check',()=>{_phs.ask=null;_phsPaint();}));
    said.appendChild(p);
  }
  const po=_phs.open&&_phsPo();
  if(_posLoadAt===null&&po&&stcBlind(po))said.appendChild(_phsNote('warn',_phsD('passes_wait')));
  if(_phs.only){if(staInAccounts()){_phsWhen(when);staDraw(box);}else box.appendChild(_phsNote('',_staD('only_these')));}
  else if(po){_phsActs(tabs,po);_phsOne(box,po);}
  else{
    const pos=_phsPos(),plan=phuPlan(),o=tab=>({q:_phs.q,passes:allPasses,mark:_phsMark,units:urgMarks(phuPlan(tab)),span:_phs.range[tab]&&_phsSpanOf(tab)}),L={sew:stcRows(pos,'sew',o('sew')),labels:stcRows(pos,'labels',o('labels')),repairs:stcRepairs(pos,_phs.q),qc:stcAtQc(pos,o('qc'))},n={urgent:urgState().lines?plan.length:'?',sew:L.sew.here.length,labels:L.labels.here.length,repairs:L.repairs.length,qc:L.qc.length};
    PHS_TABS.concat(stbSees()?'accounts':[]).forEach(t=>{const b=_phsToggle(_phs.tab===t,_phsD('tab_'+t),()=>{_phs.tab=t;_phs.msg=null;if(t==='urgent')phuLoad();if(t==='accounts')staRead();_phsPaint();});if(n[t]!==undefined)b.appendChild(phEl('b','phs-count',String(n[t])));tabs.appendChild(b);});
    _phsWhen(when);
    if(_phs.tab==='urgent')phuTab(box,plan);else if(_phs.tab==='accounts')staDraw(box);else if(_phs.tab==='repairs')_phsRepairs(box,L.repairs);else if(_phs.tab==='qc')_phsAtQc(box,L.qc);else if(_phs.tab==='output')_phsOutput(box,stcOutput(pos,_phsSpanOf('output'),_phs.q));else _phsList(box,L[_phs.tab]);
  }
  const el=was&&document.getElementById(was.id);
  if(el){if(/^phs-(why|undo)$/.test(el.id))el.value=was.v;el.focus();if(was.a!=null&&el.setSelectionRange)el.setSelectionRange(was.a,was.b);}
}
/* js/stitch-save.js calls this when what waited was sent. */
function phsSent(){_phsPaint();}
const _phsScan=typeof scbBox==='function'?scbBox({id:'phs-scan',get:()=>_phs.q,set:v=>{_phs.q=v;},on:()=>true,go:()=>phsFind()}):null;   // null only where node requires this file
const _phsTyping=()=>/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement||{}).tagName||'');
/* The work days of stitching in the HR settings (the copy every login may read). Not read: every day but Sunday. */
async function _phsWeek(){const r=await gvdRead('hrm_public',{id:'shifts'});if(r.ok&&r.rows[0]){_phs.week=stcWeek(r.rows[0]);_phsPaint();}}
function phsRender(host,only){
  if(only)Object.assign(_phs,{tab:'accounts',open:null});
  Object.assign(_phs,{host,only:!!only});if(_phs.tab==='accounts')staRead();
  if(!only)phuLoad();
  if(!only&&!_phs.asked){_phs.asked=true;phLoadAll({only:['marks']}).then(()=>_phsPaint());_phsWeek();if(stcWaiting().some(x=>!x.bad))stcSend();}
  const inp=phEl('input','phs-in');Object.assign(inp,{id:'phs-scan',type:'text',autocomplete:'off',value:_phs.q,placeholder:phI18nAttr(phI18nD('cutting.scan_ph'))});inp.setAttribute('aria-label',phI18nAttr(phI18nD('cutting.scan_ph')));
  inp.oninput=()=>{_phsScan.input(inp);if(!_phs.open){_phs.msg=null;_phsPaint();}};inp.onkeydown=ev=>_phsScan.key(ev,inp);inp.onblur=()=>_phsScan.cancel();
  const ref=phEl('button','phs-btn');ref.id='phs-refresh';ref.setAttribute('type','button');ref.addEventListener('click',phsRefresh);
  const said=phEl('div','phs-said'),tabs=phEl('div','phs-tabs'),when=phEl('div','phs-when'),body=phEl('div','phs-body'),menu=_phsBtn('','menu',()=>phsMenu(!document.body.classList.contains('phs-menu')));menu.id='phs-menu';when.id='phs-when';said.id='phs-said';said.setAttribute('role','status');tabs.id='phs-tabs';body.id='phs-body';
  phClear(host).appendChild(phEl('div','phs grvy-studio',null,[phEl('div','phs-top',null,[only?null:menu,inp,tabs,when,ref,said]),body]));
  _phsPaint();
  if(poFlowIsPc()&&!_phsTyping())inp.focus();
}
// The bar and the tabs of Production Ops over the page, until the next press anywhere else.
const phsMenu=on=>document.body.classList.toggle('phs-menu',on);
if(typeof phRegisterTab==='function'){
  phRegisterTab('stitching',{render:host=>phsRender(host)});
  window.addEventListener('popstate',()=>{if(_phs.open&&document.getElementById('phs-scan'))_phsLists();});
  phAddEscapeGuard(()=>{
    if(!document.getElementById('phs-scan'))return false;
    if(document.body.classList.contains('phs-menu')){phsMenu(false);return true;}
    if(_phs.big){_phsLarge('');return true;}
    if(staEscape())return true;
    if(!_phs.open)return false;_phsBack();return true;
  });
  document.addEventListener('click',ev=>{if(document.body.classList.contains('phs-menu')&&!ev.target.closest('#phs-menu,#ph-tk-lang,#ph-tk-toggle'))phsMenu(false);});
  /* A scanner types wherever the page is: a key pressed while no field has the focus goes to the box; a PO number scanned into a number box is taken out again and opens that PO. */
  document.addEventListener('keydown',ev=>{
    const box=document.getElementById('phs-scan');
    if(box&&!_phsTyping()&&ev.key&&ev.key.length===1&&ev.key!==' '&&!ev.ctrlKey&&!ev.metaKey&&!ev.altKey)box.focus();
  });
  if(_phsScan)scbCatch({takes:(code,el)=>!!document.getElementById('phs-scan')&&/^PO/i.test(code)&&!!phPoKey(code),go:code=>{_phs.q=code;phsFind();}});
}
