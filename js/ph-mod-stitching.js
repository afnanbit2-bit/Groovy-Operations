/* ph-mod-stitching.js: Stitching, the second tab of Production Ops: what came to the machines, what is being sewn, what went to QC. Prefix: phs.
   phsRender(host) draws the whole screen. The rules are in js/stitch-core.js, the saves in js/stitch-save.js, the look in css/stitching.css. The lists come from allPOs and allPasses in memory;
   Refresh reads the open POs, their gate passes and the marks again. Who writes: phCanStitch (js/ph-data.js); QC and the test login only look. docs/claude/po-flow.md, "Stitching". */
const _phs={host:null,q:'',tab:'sew',open:null,lot:'sew',period:'today',from:'',to:'',busy:false,saving:false,msg:null,ask:null,undo:null,stop:false,top:0,asked:false,turn:0,auto:true,trims:new Set()};
const PHS_TABS=['sew','labels','repairs','output'],PHS_PERIODS=['today','week','month','dates'];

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
function _phsPic(po){const pic=phEl('span','phs-pic'),src=_plibImg(po.imgFront,160);if(src){const i=document.createElement('img');i.src=src;i.alt='';i.loading='lazy';pic.appendChild(i);}return pic;}
const _phsNum=(key,n,cls)=>phEl('span','phs-num '+(cls||''),null,[phEl('b','',String(n)),phEl('span','',_phsD(key))]);
const _phsStill=lot=>lot==='labels'?'still_here':'sewing';                        // what is received and not finished: labels are not sewing
function _phsName(po){return phEl('span','phs-name',null,[phEl('b','',po.name||'—'),phEl('span','phs-mute',[po.code,po.colour].filter(Boolean).join(' · '))]);}
const _phsNo=po=>{const b=phEl('button','phs-no',po.id);b.setAttribute('type','button');b.addEventListener('click',()=>phsOpen(po.id));return b;};
/* Where the rest is, in words: at a vendor, not sent yet. */
const _phsWait=w=>_phsD(w.left===null?'at_vendor':w.left?'left_at':w.n?'part_not_sent':'not_sent',{n:w.left||w.n,vendor:w.vendor,job:_phsJob(w.kind)});
function _phsTags(r){
  const t=[],s=r.s;
  if(s.stop)t.push(_phsTag('bad',_phsD('stopped',{why:stcWhyText(s.stop.why)})));
  if(r.hold)t.push(_phsTag('bad',phI18nD('cutting.hold',{why:r.hold.reason||'—'})));
  if(r.urgent)t.push(_phsTag('bad',phI18nD('poe.p_urgent')));else if(r.high)t.push(_phsTag('warn',phI18nD('poe.p_high')));
  if(s.short)t.push(_phsTag('bad',_phsD('short',{n:s.short})));
  if(s.dam)t.push(_phsTag('warn',_phsD('damaged_n',{n:s.dam})));
  if(s.over)t.push(_phsTag('warn',_phsD('over',{n:s.over})));
  if(r.trims)t.push(_phsTag(r.trims==='not'?'warn':'ok',_phsD('trims_'+r.trims)));
  s.come.wait.forEach(w=>t.push(_phsTag('warn',_phsWait(w))));
  return t;
}
/* The trims of this lot (js/po-trims-core.js): '' until they were read, or when the lot is done. The requests of the open POs are read once, and again with Refresh. */
const _phsTrims=(po,s)=>typeof trpWord!=='function'||s.list==='done'||!trpKnown(po.id)?'':trpWord(po,trpReq(po.id),s.lot);
function _phsTrimsAsk(){
  if(typeof trpNeed!=='function')return;
  const l=allPOs.filter(p=>!stcWhyNot(p)&&!_phs.trims.has(p.id)).map(p=>p.id);l.forEach(i=>_phs.trims.add(i));
  if(l.length)trpNeed(l,true).then(y=>{if(y)_phsPaint();});
}
const _phsMark=id=>{const r=phMarkOf(id);return r&&r.marks;};

/* ── opening ── */
const _phsScroll=()=>document.getElementById('main-content');
function phsOpen(id,lot){
  const m=_phsScroll(),po=allPOs.find(p=>p.id===id);if(!po)return;
  if(!_phs.open)_phs.top=m?m.scrollTop:0;
  if(!(history.state&&history.state.phs))history.pushState({phs:1},'');               // the browser's Back comes back to the lists, it does not leave the app
  Object.assign(_phs,{open:id,auto:!lot,lot:lot||stcLotNow(stcView(po),allPasses),msg:null,ask:null,undo:null,stop:false,q:''});
  phsRender(_phs.host);if(m)m.scrollTop=0;
  _phsFresh(po);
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
function _phsLists(){Object.assign(_phs,{open:null,msg:null,ask:null});phsRender(_phs.host);const m=_phsScroll();if(m)m.scrollTop=_phs.top;}
function _phsBack(){_phsLists();if(history.state&&history.state.phs)history.back();}
/* From another page (QC receiving): this PO in Stitching. */
function phsGo(id){_phs.open=id;_phs.lot='sew';window.showPage(PH_PAGE_ID);phGoTab('stitching');const po=allPOs.find(p=>p.id===id);if(po)_phsFresh(po);}
/* What the scanner or a hand put in the box: a PO number opens that PO, anything else opens the only PO of the list it fits. */
async function phsFind(){
  const q=scbNormalise(_phs.q),id=phPoKey(q),say=(key,p,old)=>{_phs.msg={kind:'warn',text:phI18nD(key,p),old};_phsPaint();};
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
  _phs.busy=true;_phs.msg=null;_phs.trims.clear();_phsPaint();
  try{
    await _ponPosNow();
    await Promise.all([porPassesAgain(allPOs.filter(p=>!stcWhyNot(p)&&vgpJobs(p).length).map(p=>p.id)),phLoadAll({only:['marks'],force:true})]);
  }catch(e){console.warn('[stitching] refresh failed:',e);_phs.msg={kind:'bad',text:phI18nD('cutting.no_refresh')};}
  _phs.busy=false;_phsPaint();
}

/* ── the lists ── */
function _phsRow(r){
  r.trims=_phsTrims(r.po,r.s);const po=r.po,s=r.s,first=!s.started&&s.come.n>0&&phCanStitch();
  return phEl('li','phs-row'+(r.urgent?' urgent':''),null,[_phsPic(po),phEl('span','phs-id',null,[_phsNo(po),phEl('span','phs-tags',null,_phsTags(r))]),_phsName(po),
    phEl('span','phs-nums',null,[_phsNum('came',s.come.n),_phsNum('received',s.rec),_phsNum('finished',s.fin),_phsNum(_phsStill(s.lot),s.sewing,s.sewing?'on':'')]),
    phEl('span','phs-mute phs-since',_phsSince(s.sinceMs)),_phsBtn(first?'key':'',first?'receive':'open',()=>phsOpen(po.id,s.lot))]);
}
function _phsGroup(title,rows){return phEl('section','phs-group',null,[phEl('h2','',title),phEl('ul','',null,rows)]);}
function _phsList(box,l){
  if(!l.here.length&&!l.coming.length){box.appendChild(_phsNote('',_phs.q?phI18nD('cutting.no_match'):_phsD('none_'+_phs.tab)));return;}
  if(l.here.length)box.appendChild(_phsGroup(_phsD('here',{n:l.here.length}),l.here.map(_phsRow)));
  if(l.coming.length)box.appendChild(_phsGroup(_phsD('coming',{n:l.coming.length}),l.coming.map(_phsRow)));
}
function _phsRepairs(box,l){
  box.appendChild(_phsNote('',_phsD(l.length?'repairs_note':'none_repairs')));
  if(!l.length)return;
  box.appendChild(_phsGroup(_phsD('repairs_n',{n:l.reduce((a,r)=>a+r.n,0)}),l.map(r=>phEl('li','phs-row',null,[_phsPic(r.po),
    phEl('span','phs-id',null,[_phsNo(r.po),phEl('span','phs-tags',null,[_phsTag('warn',_phsD('k_'+r.kind))])]),_phsName(r.po),
    phEl('span','phs-nums',null,[_phsNum('pieces',r.n,'on')].concat(Object.keys(r.sizes).map(z=>phEl('span','phs-num',null,[phEl('b','',String(r.sizes[z])),phEl('span','',z)])))),
    phEl('span','phs-mute phs-since',_phsSince(r.ms)),_phsBtn('','open',()=>phsOpen(r.po.id))]))));
}
function _phsSpan(){
  const now=Date.now(),d=porDay(now);
  return _phs.period==='week'?[porDay(now-6*864e5),d]:_phs.period==='month'?[d.slice(0,8)+'01',d]:_phs.period==='dates'?[_phs.from||d,_phs.to||d]:[d,d];
}
function _phsToggle(on,text,fn){const b=phEl('button','phs-tog',text);b.setAttribute('type','button');b.setAttribute('aria-pressed',String(on));b.addEventListener('click',fn);return b;}
function _phsOutput(box){
  const bar=phEl('div','phs-bar',null,PHS_PERIODS.map(p=>_phsToggle(_phs.period===p,_phsD('p_'+p),()=>{const s=_phsSpan();Object.assign(_phs,{period:p,from:s[0],to:s[1]});_phsPaint();})));
  if(_phs.period==='dates')['from','to'].forEach(k=>{
    const i=phEl('input','phs-in');i.type='date';i.id='phs-'+k;i.value=_phs[k];i.onchange=()=>{if(i.value){_phs[k]=i.value;_phsPaint();}};
    bar.appendChild(phEl('label','phs-date',null,[phEl('span','',_phsD(k)),i]));
  });
  const[from,to]=_phsSpan(),o=stcOutput(_phsPos(),from,to,_phs.q),cols=['received','finished','damaged'];
  const both=!!o.sum.labels,lot=x=>both?_phsTag('',_phsD('lot_'+x)):null,td=(tag,x)=>[x.in,x.out,x.bad].map(n=>phEl(tag,'n',String(n)));
  const table=(head,rows,foot)=>phEl('table','phs-table',null,[phEl('thead','',null,[phEl('tr','',null,[phEl('th','',_phsD(head))].concat(cols.map(c=>phEl('th','n',_phsD(c)))))]),phEl('tbody','',null,rows.concat(foot||[]))]);
  box.appendChild(bar);
  if(!o.days.length){box.appendChild(_phsNote('',_phsD(from>to?'dates_wrong':'none_output')));return;}
  const total=['sew','labels'].filter(k=>o.sum[k]).map(k=>phEl('tr','sum',null,[phEl('th','',null,[phEl('span','',_phsD('total')),lot(k)])].concat(td('td',o.sum[k]))));
  box.appendChild(phEl('div','phs-out',null,[
    table('day',o.days.map(x=>phEl('tr','',null,[phEl('td','',null,[phEl('span','',_phsDay(Date.parse(x.day+'T07:00:00Z'))),lot(x.lot)])].concat(td('td',x)))),total),
    table('po',o.pos.map(x=>phEl('tr','',null,[phEl('td','',null,[_phsNo(x.po),lot(x.lot),phEl('span','phs-mute',x.po.name||'')])].concat(td('td',x)))))]));
}

/* ── one PO ── */
/* One save of the screen. The typed numbers of a refused one come back to the boxes (js/stitch-save.js). */
async function _phsSave(x){
  if(_phs.saving)return;
  const id=_phs.open,po=_phsPo();
  Object.assign(_phs,{saving:true,msg:null,ask:null});_phsPaint();
  const r=await stcTell(po.fbKey||id,x);_phs.saving=false;
  if(_phs.open===id){
    if(r.ok)Object.assign(_phs,{undo:null,stop:false,msg:r.kept?{kind:'warn',text:phI18nD(r.why)}:{kind:'ok',text:_phsD('saved')}});
    else if(r.code==='ask')_phs.ask={x,text:phI18nD(r.key,r.p)};
    else if(r.code!=='failed')_phs.msg={kind:'bad',text:r.key?phI18nD(r.key,r.p):r.error};
  }
  _phsPaint();
}
/* A row of boxes, one for each size. q: what they show. Enter goes to the next box of the panel, then to its button. */
function _phsBoxes(row,sizes,q,label,after){
  return phEl('div','phs-boxes',null,sizes.map(z=>{
    const i=phEl('input','phs-in n');Object.assign(i,{id:'phs-'+row+'-'+z,type:'text',autocomplete:'off',value:q[z]===undefined?'':String(q[z])});i.disabled=_phs.saving;i.setAttribute('inputmode','numeric');
    i.setAttribute('aria-label',phI18nAttr(phI18nD('stc.box',{what:_phsD(label),size:z})));
    i.oninput=()=>{q[z]=i.value;i.classList.toggle('wrong',!stcRead({v:i.value}));stcType(_phs.open,_phs.lot,row,q);after();};
    i.onkeydown=ev=>{
      if(ev.key!=='Enter')return;ev.preventDefault();
      const all=[...i.closest('.phs-panel').querySelectorAll('input,.phs-btn.go')],n=all[all.indexOf(i)+1];if(n){n.focus();if(n.select)n.select();}
    };
    return phEl('label','phs-box',null,[phEl('span','',z),i]);
  }));
}
function _phsReceive(po,s,sizes){
  const typed=stcTyped(po.id,s.lot).in,fill=stcFill(s),q=Object.assign({},typed||fill),left=Math.max(0,s.come.n-s.rec);
  const go=_phsBtn('go'+(s.started?'':' key'),'receive_n',()=>{
    const m=stcRead(q);if(!m){_phs.msg={kind:'bad',text:_phsD('no_number')};_phsPaint();return;}
    _phsSave({what:'in',lot:s.lot,sizes:m});
  }),sum=()=>{const m=stcRead(q);phI18nSet(go,_phsD('receive_n',{n:m?stcSum(m):'?'}));go.disabled=_phs.saving||!!m&&!stcSum(m);};
  go.id='phs-go-in';                                                              // a new drawing gives it the focus back
  const p=phEl('section','phs-panel',null,[phEl('h2','',_phsD('received')),
    phEl('p','phs-mute',!left?_phsD(s.come.n?'all_received':'none_came'):_phsD(s.come.sure?'fill_yes':'fill_no',{n:left})),_phsBoxes('in',sizes,q,'received',sum),go]);
  sum();return p;
}
function _phsFinish(po,s,sizes){
  const p=phEl('section','phs-panel',null,[phEl('h2','',_phsD('finish'))]);
  if(!s.sewing){p.appendChild(phEl('p','phs-mute',_phsD(s.started?'nothing_sewing':'receive_first')));return p;}
  const typed=stcTyped(po.id,s.lot),q=Object.assign({},typed.out),b=Object.assign({},typed.bad),on=sizes.filter(z=>(s.in[z]||0)>(s.out[z]||0)+(s.bad[z]||0)||q[z]||b[z]);
  const go=_phsBtn('go key','finish_n',()=>{
    const m=stcRead(q),d=stcRead(b);if(!m||!d){_phs.msg={kind:'bad',text:_phsD('no_number')};_phsPaint();return;}
    _phsSave({what:'out',lot:s.lot,sizes:m,bad:d});
  }),sum=()=>{const m=stcRead(q),d=stcRead(b);phI18nSet(go,_phsD('finish_n',{n:m&&d?stcSum(m)+stcSum(d):'?'}));go.disabled=_phs.saving||!!m&&!!d&&!(stcSum(m)+stcSum(d));};
  go.id='phs-go-out';
  [phEl('p','phs-mute',_phsD('finish_note',{n:s.sewing})),phEl('h3','',_phsD('good')),_phsBoxes('out',on,q,'finished',sum),phEl('h3','',_phsD('bad_row')),_phsBoxes('bad',on,b,'damaged',sum),go].forEach(n=>p.appendChild(n));
  sum();return p;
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
    const x=stcSay(e),gone=e.what!=='undo'&&!stands.has(e.id),can=phCanStitch()&&!gone&&(e.what==='in'||e.what==='out'),li=phEl('li','phs-log'+(gone?' gone':''));
    li.appendChild(phEl('span','',null,[phEl('b','',phI18nD(x.key,x.p)),phEl('span','phs-mute',[_phsDay(e.at,true),e.byName||e.by].filter(Boolean).join(' · ')),two?_phsTag('',_phsD('lot_'+e.lot)):null,
      gone?_phsTag('warn',_phsD('taken_back')):null,waits.has(e.id)?_phsTag('warn',_phsD('waits')):null]));
    if(can&&_phs.undo!==e.id)li.appendChild(_phsBtn('quiet','take_back',()=>{_phs.undo=e.id;_phsPaint();const f=document.getElementById('phs-undo');if(f)f.focus();}));
    if(can&&_phs.undo===e.id){
      const i=phEl('input','phs-in');i.id='phs-undo';i.maxLength=120;i.placeholder=phI18nAttr(phI18nD('stc.undo_ph'));i.setAttribute('aria-label',phI18nAttr(phI18nD('stc.undo_ph')));
      const go=()=>_phsSave({what:'undo',lot:e.lot,undo:e.id,why:i.value.trim()});i.onkeydown=ev=>{if(ev.key==='Enter'){ev.preventDefault();go();}};
      li.appendChild(phEl('span','phs-bar',null,[i,_phsBtn('bad','take_back',go),_phsBtn('quiet','cancel',()=>{_phs.undo=null;_phsPaint();})]));
    }
    return li;
  });
  return phEl('section','phs-panel',null,[phEl('h2','',_phsD('log')),rows.length?phEl('ul','',null,rows):phEl('p','phs-mute',_phsD('log_none'))]);
}
function _phsOne(box,po){
  const s=stcState(po,_phs.lot,allPasses),m=_phsMark(po.id)||{},sizes=stcSizes(po,s),can=phCanStitch()&&!stcWhyNot(po),Q=porQc(po),dye=stcLots(po).length>1;
  const r={s,trims:_phsTrims(po,s),urgent:po.priority==='urgent'||m.priority==='urgent',high:po.priority==='high'||m.priority==='high',hold:m.hold};
  const extra=[s.come.lost?_phsTag('bad',_phsD('lost',{n:s.come.lost})):null].concat(s.come.also.map(a=>_phsTag('warn',_phsD('also',{job:_phsJob(a.kind),vendor:a.vendor}))),Q.rec>0?_phsTag('',_phsD('qc_counted',{n:Q.rec})):null);
  box.appendChild(phEl('div','phs-head',null,[_phsPic(po),phEl('div','',null,[phEl('h1','',po.id),_phsName(po),phEl('span','phs-tags',null,_phsTags(r).concat(extra)),s.list==='done'?null:phEl('span','phs-mute',_phsSince(s.sinceMs))]),
    phEl('div','phs-acts',null,[_phsBtn('','back',_phsBack),_phsBtn('','print',()=>window.generatePOPdf(po.fbKey||po.id)),
      can&&(s.stop||s.list!=='done')?s.stop?_phsBtn('key','go_on',()=>_phsSave({what:'go',lot:s.lot})):_phsBtn('','stop',()=>{_phs.stop=!_phs.stop;_phsPaint();}):null])]));
  if(dye)box.appendChild(phEl('div','phs-bar phs-lots',null,stcLots(po).map(l=>_phsToggle(_phs.lot===l,_phsD('lot_'+l),()=>{Object.assign(_phs,{lot:l,auto:false,ask:null,undo:null,stop:false,msg:null});_phsPaint();}))));
  if(_phs.stop&&can)box.appendChild(_phsStop(s));
  // the numbers: a row for each count and a column for each size; on a phone it stands the other way round (css/stitching.css)
  const grid=phEl('div','phs-grid');grid.setAttribute('role','table');grid.setAttribute('style','--n:'+(sizes.length+1)+';--r:'+(sizes.length+2));
  const line=(cls,head,cells)=>{const row=phEl('div','phs-line '+cls);row.setAttribute('role','row');[head].concat(cells).forEach((c,i)=>{const n=phEl('span',i?'n':'h',c);n.setAttribute('role',i&&cls!=='top'?'cell':i?'columnheader':'rowheader');row.appendChild(n);});grid.appendChild(row);};
  const by=(m2,total,known)=>sizes.map(z=>known===false?'?':String(m2[z]||0)).concat(String(total)),still={};sizes.forEach(z=>{still[z]=(s.in[z]||0)-(s.out[z]||0)-(s.bad[z]||0);});
  line('top',_phsD('size'),sizes.concat(_phsD('total')));
  line('',_phsD('came'),by(s.come.sizes,s.come.n,s.come.sure));line('',_phsD('received'),by(s.in,s.rec));line('',_phsD('finished'),by(s.out,s.fin));line('',_phsD('damaged'),by(s.bad,s.dam));line('on',_phsD(_phsStill(s.lot)),by(still,s.sewing));
  box.appendChild(grid);
  if(can)box.appendChild(phEl('div','phs-two',null,[_phsReceive(po,s,sizes),_phsFinish(po,s,sizes)]));
  box.appendChild(_phsLog(po));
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
  const said=phClear(document.getElementById('phs-said')),tabs=phClear(document.getElementById('phs-tabs')),ref=document.getElementById('phs-refresh'),at=document.activeElement,was=at&&/^phs-/.test(at.id)&&at.closest('.phs-body')?{id:at.id,v:at.value,a:at.selectionStart,b:at.selectionEnd}:null;
  ref.disabled=_phs.busy;phI18nSet(ref,phI18nD(_phs.busy?'shell.refreshing':'cutting.refresh'));
  phClear(box);
  const failed=_posLoadFailed||[];
  if(!allPOs.length&&(_posLoadAt===null||failed.includes('pos'))){box.appendChild(_phsNote(_posLoadAt===null?'':'bad',phI18nD(_posLoadAt===null?'cutting.loading':'cutting.no_pos')));return;}
  if(failed.includes('gatepasses'))said.appendChild(_phsNote('bad',_phsD('no_passes')));
  _phsWaits(said);
  if(_phs.msg){const p=said.appendChild(_phsNote(_phs.msg.kind,_phs.msg.text));if(_phs.msg.old){const old=_phs.msg.old,b=phEl('button','phs-btn',phI18nD('cutting.open_page'));b.addEventListener('click',()=>window.openPODetail(old));p.appendChild(b);}}
  if(_phs.ask){
    const a=_phs.ask,p=_phsNote('warn',a.text);p.appendChild(_phsBtn('key','yes_save',()=>_phsSave(Object.assign({},a.x,{extra:true}))));p.appendChild(_phsBtn('quiet','no_check',()=>{_phs.ask=null;_phsPaint();}));
    said.appendChild(p);
  }
  _phsTrimsAsk();
  const po=_phs.open&&_phsPo();
  if(_posLoadAt===null&&po&&stcBlind(po))said.appendChild(_phsNote('warn',_phsD('passes_wait')));
  if(po)_phsOne(box,po);
  else{
    const pos=_phsPos(),o={q:_phs.q,passes:allPasses,mark:_phsMark},L={sew:stcRows(pos,'sew',o),labels:stcRows(pos,'labels',o),repairs:stcRepairs(pos,_phs.q)},n={sew:L.sew.here.length,labels:L.labels.here.length,repairs:L.repairs.length};
    PHS_TABS.forEach(t=>{const b=_phsToggle(_phs.tab===t,_phsD('tab_'+t),()=>{_phs.tab=t;_phs.msg=null;_phsPaint();});if(n[t]!==undefined)b.appendChild(phEl('b','phs-count',String(n[t])));tabs.appendChild(b);});
    if(_phs.tab==='repairs')_phsRepairs(box,L.repairs);else if(_phs.tab==='output')_phsOutput(box);else _phsList(box,L[_phs.tab]);
  }
  const el=was&&document.getElementById(was.id);
  if(el){if(!/^phs-(in|out|bad)-/.test(el.id))el.value=was.v;el.focus();if(was.a!==null&&el.setSelectionRange)el.setSelectionRange(was.a,was.b);}
}
/* js/stitch-save.js calls this when what waited was sent. */
function phsSent(){_phsPaint();}
const _phsScan=typeof scbBox==='function'?scbBox({id:'phs-scan',get:()=>_phs.q,set:v=>{_phs.q=v;},on:()=>true,go:()=>phsFind()}):null;   // null only where node requires this file
const _phsTyping=()=>/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement||{}).tagName||'');
function phsRender(host){
  _phs.host=host;
  if(!_phs.asked){_phs.asked=true;phLoadAll({only:['marks']}).then(()=>_phsPaint());if(stcWaiting().some(x=>!x.bad))stcSend();}
  const inp=phEl('input','phs-in');Object.assign(inp,{id:'phs-scan',type:'text',autocomplete:'off',value:_phs.q,placeholder:phI18nAttr(phI18nD('cutting.scan_ph'))});inp.setAttribute('aria-label',phI18nAttr(phI18nD('cutting.scan_ph')));
  inp.oninput=()=>{_phsScan.input(inp);if(!_phs.open){_phs.msg=null;_phsPaint();}};inp.onkeydown=ev=>_phsScan.key(ev,inp);inp.onblur=()=>_phsScan.cancel();
  const ref=phEl('button','phs-btn');ref.id='phs-refresh';ref.setAttribute('type','button');ref.addEventListener('click',phsRefresh);
  const said=phEl('div','phs-said'),tabs=phEl('div','phs-tabs'),body=phEl('div','phs-body');said.id='phs-said';said.setAttribute('role','status');tabs.id='phs-tabs';body.id='phs-body';
  phClear(host).appendChild(phEl('div','phs grvy-studio',null,[phEl('div','phs-top',null,[inp,ref,said]),tabs,body]));
  _phsPaint();
  if(poFlowIsPc()&&!_phsTyping())inp.focus();
}
if(typeof phRegisterTab==='function'){
  phRegisterTab('stitching',{render:phsRender});
  window.addEventListener('popstate',()=>{if(_phs.open&&document.getElementById('phs-scan'))_phsLists();});
  phAddEscapeGuard(()=>{if(!_phs.open||!document.getElementById('phs-scan'))return false;_phsBack();return true;});
  /* A scanner types wherever the page is: a key pressed while no field has the focus goes to the box; a PO number scanned into a number box is taken out again and opens that PO. */
  document.addEventListener('keydown',ev=>{
    const box=document.getElementById('phs-scan');
    if(box&&!_phsTyping()&&ev.key&&ev.key.length===1&&ev.key!==' '&&!ev.ctrlKey&&!ev.metaKey&&!ev.altKey)box.focus();
  });
  if(_phsScan)scbCatch({takes:(code,el)=>!!document.getElementById('phs-scan')&&/^PO/i.test(code)&&!!phPoKey(code),go:code=>{_phs.q=code;phsFind();}});
}
