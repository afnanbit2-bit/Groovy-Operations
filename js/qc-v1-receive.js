/* QC flow v1, Fulfilment: Receive from QC (the booked STNs) and Count the arrival (Jan 2027). Names qcsr / _qcsr. Classic script, loaded after js/receive-stock.js.
   A view of the Receive stock section on the fulfilment page: js/receive-stock.js asks qcsrOn() first (typeof-guarded), and with the switch off nothing here runs or reads.
   The rules are js/qc-flow-recv.js, the database js/qc-recv-write.js: qcrwCount saves a count, qcrwStateOf says what a note is now. Fulfilment counts and never closes: a short or over count
   waits for the QC manager, the Operations Manager or an owner ("Arrivals to close" in js/qc-v1-manager.js, which reads through qcsrRead too). Until it is closed it may be counted again; the
   newest count is the one that stands. Own login, no PIN (qcsSave asks for one only when qcv1PinNeeded says so). One id per contents, so a retry after a lost answer finds the first save.
   Urdu is copied from the approved design and has NOT been checked by a reader of Urdu yet. */
const QCSR_MAX=200,QCSR_RECV_MAX=1000,QCSR_PAGE=15,QCSR_KEY='grvy_qcsr_draft_';
const QCSR_SIZES=Object.freeze(['XS','S','M','L','XL','2XL','3XL']);
let _qcsr={u:'',view:'',stn:'',again:'',rows:null,full:false,err:'',busy:false,q:'',show:QCSR_PAGE,clear:false,seq:0,note:null,older:false,miss:''};

function qcsrOn(){
  const u=_qcsUser();
  return!!u&&typeof _qcrwOn==='function'&&_qcrwOn(u)===true&&(qcfrCanCount(u)||qcfRoleOf(u)==='viewer');   // the writer's own switch: it knows the fulfilment login, which is not on the QC list
}
function _qcsrFresh(){const u=_qcsUser();if(_qcsr.u!==u)_qcsr={u:u,view:'',stn:'',again:'',rows:null,full:false,err:'',busy:false,q:'',show:QCSR_PAGE,clear:false,seq:_qcsr.seq+1,note:null,older:false,miss:''};}

/* ── inside the Receive stock section ── */
// Today's Receive stock stays one tap away for everybody who has it, and stays the first view for the people it is switched on for.
function qcsrSectionHTML(){
  _qcsrFresh();
  const old=_whrLook();
  if(!_qcsr.view)_qcsr.view=whrCanSave()?'old':'qc';
  if(!old)_qcsr.view='qc';
  Promise.resolve().then(_qcsrMount);
  return'<div id="qcsr-tabs" class="qcs"></div>'+(_qcsr.view==='old'?_whrSectionHTML():'<div id="qcsr" class="qcs"></div>');
}
function _qcsrMount(){
  const t=document.getElementById('qcsr-tabs');
  if(!t||!qcsrOn())return;
  _qcsClear(t);
  if(_whrLook())t.appendChild(qcsTabs({value:_qcsr.view,options:[{v:'qc',label:'Receive from QC'},{v:'old',label:'Receive stock'}],on:_qcsrView}));
  const sub=document.querySelector('#main-content .page-sub');   // the page's own line is about scanning
  if(sub){if(_qcsr.sub===undefined)_qcsr.sub=sub.textContent;sub.textContent=_qcsr.view==='qc'?'Count by hand what Packing booked and sent.':_qcsr.sub;}
  if(_qcsr.view!=='qc')return;
  _qcsrDraw();
  if(!_qcsr.busy)_qcsrLoad();
}
function _qcsrView(v){
  if(typeof _whr!=='undefined'&&_whr.busy)return;
  _qcsr.view=v;const b=document.getElementById('fulfill-body');if(b)b.innerHTML=whrSectionHTML();
}

/* ── reading ── */
// The newest booked notes, each with its state (i = qcrwStateOf: {state, count, conflict, counts, records}). Counts are asked for by note number, 30 at a time, so an old count is never left out.
// -> {ok:true, rows, full} | {ok:false, denied, error}   denied: the database does not let this login read the counts
async function qcsrRead(){
  let notes=null;
  const get=async function(q){const s=await _whrWait(getDocs(q),20000);if(s.metadata&&s.metadata.fromCache)throw new Error('no connection');return s.docs.map(function(d){return Object.assign({},d.data(),{id:d.id});});};   // the device's own copy can be a part of them
  try{
    const all=await get(query(collection(db,'stock_transfers'),orderBy('ts','desc'),limit(QCSR_MAX)));
    notes=all.filter(function(x){return x.status==='booked'&&Array.isArray(x.items);});
    // A count older than the newest 200 notes is not left out (review 8, B9): the newest counts are read too, and the notes they name that are not among the 200 are read by number.
    const recent=await get(query(collection(db,'warehouse_receipts'),orderBy('at','desc'),limit(QCSR_RECV_MAX))),have={};
    notes.forEach(function(x){have[x.id]=true;});
    const more=[];recent.forEach(function(r){if(typeof r.poRef==='string'&&/^STN-[0-9]{1,9}$/.test(r.poRef)&&!have[r.poRef]){have[r.poRef]=true;more.push(r.poRef);}});
    const olds=await Promise.all(more.slice(0,80).map(async function(id){const s=await _whrWait(getDoc(doc(db,'stock_transfers',id)),20000);if(s.metadata&&s.metadata.fromCache)throw new Error('no connection');return s.exists()?Object.assign({},s.data(),{id:id}):null;}));
    notes=notes.concat(olds.filter(function(x){return x&&x.status==='booked'&&Array.isArray(x.items);}));
    const parts=[];for(let i=0;i<notes.length;i+=30)parts.push(notes.slice(i,i+30).map(function(x){return x.id;}));
    const recs=[].concat.apply([],await Promise.all(parts.map(function(ids){return get(query(collection(db,'warehouse_receipts'),where('poRef','in',ids)));})));
    return{ok:true,full:all.length>=QCSR_MAX,fullCounts:recent.length>=QCSR_RECV_MAX,rows:notes.map(function(x){return Object.assign({},x,{i:qcrwStateOf(x,recs)});})};
  }catch(e){
    console.warn('[receive from QC] read:',e&&(e.code||e.message));
    return{ok:false,denied:!!notes&&!!e&&e.code==='permission-denied',error:(notes?'The counts of the arrivals':'The stock transfers')+' could not be read.'+(_qcsOffline()?' There is no connection.':'')};
  }
}
// One note by its number, with its counts: for a note older than the newest ones read, or one the list leaves out. -> {ok:true, row} | {ok:true, row:null} (no such booked note) | {ok:false, error}
async function qcsrReadOne(id){
  if(!/^STN-[0-9]{1,9}$/.test(String(id)))return{ok:true,row:null};
  try{
    const s=await _whrWait(getDoc(doc(db,'stock_transfers',id)),20000);
    if(s.metadata&&s.metadata.fromCache)throw new Error('no connection');
    if(!s.exists())return{ok:true,row:null};
    const x=Object.assign({},s.data(),{id:id});
    if(x.status!=='booked'||!Array.isArray(x.items))return{ok:true,row:null};
    const q=await _whrWait(getDocs(query(collection(db,'warehouse_receipts'),where('poRef','==',id),limit(60))),20000);
    if(q.metadata&&q.metadata.fromCache)throw new Error('no connection');
    const recs=q.docs.map(function(d){return Object.assign({},d.data(),{id:d.id});});
    return{ok:true,row:Object.assign({},x,{i:qcrwStateOf(x,recs)})};
  }catch(e){return{ok:false,error:'The note '+id+' could not be read.'+(_qcsOffline()?' There is no connection.':'')};}
}
async function _qcsrLoad(){
  const S=_qcsr,n=++S.seq;S.busy=true;S.err='';_qcsrDraw();
  const r=await qcsrRead(),err=r.ok?'':r.error;
  if(_qcsr!==S||S.seq!==n)return;   // another login, or a newer read
  S.busy=false;S.err=err;
  if(r.ok){S.rows=r.rows;S.full=r.full;S.miss='';r.rows.forEach(_qcsrSettle);}
  const a=document.activeElement,h=document.getElementById('qcsr');
  if(h&&a&&h.contains(a)&&/^(INPUT|SELECT)$/.test(a.tagName)){if(!_qcsrStn(S.stn)||err)_qcsrDraw();}   // a count being typed is not redrawn under the fingers
  else _qcsrDraw();
}
function _qcsrStn(id){return(_qcsr.rows||[]).filter(function(x){return x.id===id;})[0]||null;}
// A count whose answer was lost (also before a reload) and that stands on the server now: what was typed for it is done with.
function _qcsrSettle(x){
  const has=function(id){return x.i.records.some(function(c){return c.id===id;});},d=_qcsrDrafts()[x.id],m=_qcsUnsure('recv:'+x.id);
  if(d&&d.op&&has(_qcsrId(x.id,d.op)))_qcsrKeep(x.id,null);
  if(m&&has(m.id)&&!_qcs.saving)_qcsUnsureSet('recv:'+x.id,null);
}
function _qcsrWhen(ts){
  const d=new Date(ts);if(isNaN(d.getTime()))return'';
  return d.toLocaleString('en-GB',{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Karachi'});
}
function _qcsrPcs(n){return n.toLocaleString('en-US')+(n===1?' piece':' pieces');}
const QCSR_STATE=Object.freeze({
  awaiting:['warn','Waiting'],void:['warn','Taken back: count again'],received:['ok','Received'],
  received_short:['bad','Received short'],received_over:['bad','Received over'],closed:['mute','Closed']
});
function _qcsrDiffText(c){   // "2 short" | "1 over" | "2 short and 1 over"
  let sh=0,ov=0;c.lines.forEach(function(l){const d=l.counted-l.booked;if(d<0)sh-=d;else ov+=d;});
  return[sh?sh+' short':'',ov?ov+' over':''].filter(Boolean).join(' and ');
}
function qcsrReason(c){return String(c.reason||'').replace(/\s*\[emp [^\]]*\]$/,'').replace(/\s*\[after [^\]]*\]$/,'');}   // without the person's tag
function qcsrWho(c){return c.countedBy+(c.byName&&c.byName!==c.countedBy?', saved by '+c.byName:'');}

/* ── drawing ── */
function _qcsrDraw(){
  const h=document.getElementById('qcsr');if(!h||!qcsrOn())return;
  const box=qcsEl('div','qcs-rbox');
  if(_qcsr.stn)_qcsrCount(box,_qcsr.stn);else _qcsrList(box);
  const a=document.activeElement,id=a&&a.id&&h.contains(a)?a.id:'';
  _qcsClear(h);h.appendChild(box);
  if(id){const f=document.getElementById(id);if(f)f.focus({preventScroll:true});}
}
function _qcsrGo(id){
  _qcsr.stn=id;_qcsr.again='';_qcsr.clear=false;if(!_qcsr.note||_qcsr.note.id!==id)_qcsr.note=null;_qcsrDraw();
  const m=document.getElementById('main-content');if(m)m.scrollTop=0;
  const t=document.getElementById('qcsr');if(t&&t.scrollIntoView)t.scrollIntoView({block:'start'});
}
function _qcsrGate(host){   // false = nothing to draw under it
  const S=_qcsr;
  if(S.err){
    host.appendChild(qcsAlert('bad',S.err,S.rows?'These are the notes read before.':'Nothing is shown, because an empty list would be wrong.'));
    host.appendChild(qcsAct(qcsBtn('Try again',{big:true,on:function(){_qcsrLoad();}})));
  }
  if(S.rows)return true;
  if(!S.err)host.appendChild(qcsEl('p','qcs-ro','Reading the stock transfers…'));
  return false;
}
function _qcsrList(host){
  const S=_qcsr;
  host.appendChild(qcsHead('Receive from QC','کیو سی سے وصول کریں','What Packing booked and sent. Count A stock by article and size.'));
  if(!qcsCanSave())host.appendChild(qcsAlert('','Look only','This login sees every note and saves nothing.','lock'));
  if(!_qcsrGate(host))return;
  const find=qcsInput({value:S.q,placeholder:'STN, PO or article',on:function(v){S.q=v;S.show=QCSR_PAGE;rows();}});find.id='qcsr-find';
  const row=qcsEl('div','qcs-pc-row',[qcsField('Find a note',find)]);
  const list=qcsEl('div','');
  host.appendChild(row);host.appendChild(list);
  host.appendChild(qcsAct(qcsBtn(S.busy?'Reading…':'Read again',{kind:'outline',big:true,disabled:S.busy,on:function(){_qcsrLoad();}})));
  if(S.rows.some(function(x){return _qcsrOff(x.i);}))host.appendChild(qcsAct(_qcsrCloseBtn()));
  if(S.full)host.appendChild(qcsEl('p','qcs-ro','Only the newest '+QCSR_MAX+' notes are read. An older note: type its number in the box above and look for it.'));
  host.appendChild(qcsEl('div','qcs-divider'));
  const stray=qcsWorkRow({title:'Stock arrived with no STN',text:whrCanSave()?'Receive stock records it without a booking.':'Ask Packing for the STN number first. Recording it without one is not switched on for this login.',
    btn:whrCanSave()?qcsBtn('Open Receive stock',{kind:'outline',big:true,on:function(){_qcsrView('old');}}):null});
  host.appendChild(stray);
  host.appendChild(qcsEl('div','qcs-rgap',qcsAlert('','B-stock cartons are not received here','The QC manager signs those off.')));
  host.appendChild(qcsEl('p','qcs-ro','A booked STN is a claim by Packing. It becomes a receipt only when you count it. A count that matches is received. A short or over count waits for the QC manager to close it.'));
  function rows(){
    _qcsClear(list);
    const q=S.q.trim().toLowerCase();
    const hit=S.rows.filter(function(x){return!q||[x.id,x.poId,x.poName,x.productCode].join(' ').toLowerCase().indexOf(q)>-1;});
    // a note booked before the go-live day that nobody has counted is not "Waiting" on day one; a search finds it, and so does "Older transfers"
    const fin=function(x){return x.i.state==='received'||x.i.state==='closed';},old=function(x){return x.i.state==='awaiting'&&qcv1BookedBeforeGoLive(x.ts);};
    const open=hit.filter(function(x){return!fin(x)&&(q||!old(x));}),done=hit.filter(fin),older=S.rows.filter(old);
    if(!open.length)list.appendChild(q&&!done.length?qcsEmpty('No note matches','Check the number, or clear the box to see every note.'):q?qcsEl('p','qcs-ro','No open note matches. See the finished ones below.')
      :qcsEmpty('Nothing waiting',S.rows.length?(older.length?'Every booked STN of the new flow is received or closed. Older transfers are below.':'Every booked STN is received or closed.'):'Packing has not booked a stock transfer yet.'));
    list.appendChild(qcsEl('div','qcs-wl',open.slice(0,S.show).map(_qcsrRow)));
    if(q&&/^STN-[0-9]{1,9}$/i.test(q.toUpperCase())&&!hit.some(function(x){return x.id.toUpperCase()===q.toUpperCase();})){   // a note older than the newest ones read
      list.appendChild(qcsEl('p','qcs-ro',S.miss===q.toUpperCase()?q.toUpperCase()+' is not a booked note.':'Not among the notes read.'));
      if(S.miss!==q.toUpperCase())list.appendChild(qcsAct(qcsBtn('Look for '+q.toUpperCase(),{kind:'outline',big:true,on:function(){
        const id=q.toUpperCase();qcsrReadOne(id).then(function(r){if(_qcsr!==S)return;if(r.ok&&r.row){S.rows.push(r.row);_qcsrDraw();}else{S.miss=id;if(!r.ok)S.err=r.error;_qcsrDraw();}});}})));
    }
    if(!q&&older.length){
      list.appendChild(qcsAct(qcsBtn(S.older?'Hide older transfers':'Older transfers ('+older.length+')',{kind:'outline',big:true,on:function(){S.older=!S.older;rows();}})));
      if(S.older)list.appendChild(qcsEl('div','qcs-wl',older.slice(0,S.show).map(_qcsrRow)));
    }
    if(open.length>S.show)list.appendChild(qcsAct(qcsBtn('Show more ('+(open.length-S.show)+' left)',{kind:'outline',big:true,on:function(){S.show+=QCSR_PAGE;rows();}})));
    if(done.length){list.appendChild(qcsEl('h2','qcs-h2','Finished'));list.appendChild(qcsEl('div','qcs-wl',done.slice(0,QCSR_PAGE).map(_qcsrRow)));}
  }
  rows();
}
function _qcsrWaits(i){return i.state==='awaiting'||i.state==='void';}
function _qcsrOff(i){return i.state==='received_short'||i.state==='received_over';}   // counted, different, not closed
function _qcsrRow(x){
  const i=x.i,st=QCSR_STATE[i.state],wait=_qcsrWaits(i);
  const pcs=qcfrCount(x,{}).booked,when=_qcsrWhen(x.ts),none=(x.recvClose||{}).none;
  const more=none?'Closed: nothing arrived. '+(none.reason?'Reason: '+none.reason+'. ':''):wait?'':i.hides?'Newest count matched, an earlier one did not: the QC manager looks at it. ':i.state==='received'?'Counts matched. ':i.state==='closed'?_qcsrDiffText(i.count)+'. ':_qcsrDiffText(i.count)+', waits for the QC manager. ';
  return qcsWorkRow({title:x.id+' · '+(x.poId||'no PO'),
    text:[(x.productCode||x.poName||'')+(x.productCode||x.poName?'. ':'')+_qcsrPcs(pcs)+' booked'+(x.by?' by '+x.by:'')+(when?', '+when:'')+'. '+more,qcsBadge(st[0],st[1])],
    btn:wait?qcsBtn('Receive',{ur:'وصول کریں',big:true,label:'Receive '+x.id,on:function(){_qcsrGo(x.id);}}):qcsBtn('Look',{kind:'outline',big:true,label:'Look at '+x.id,on:function(){_qcsrGo(x.id);}})});
}

/* ── what is typed: kept on this device per login and STN, until it is saved or cleared ── */
function _qcsrDrafts(){try{const j=JSON.parse(localStorage.getItem(QCSR_KEY+_qcsr.u)||'{}');return j&&typeof j==='object'&&!Array.isArray(j)?j:{};}catch(e){return{};}}
function _qcsrDraft(id){
  const d=_qcsrDrafts()[id],ok=d&&typeof d==='object'&&d.n&&typeof d.n==='object';
  return{n:ok?d.n:{},x:ok&&Array.isArray(d.x)?d.x.map(String):[],r:ok&&typeof d.r==='string'?d.r:'',w:ok&&WHR_COUNTERS.indexOf(d.w)>-1?d.w:'',
    op:ok&&d.op&&typeof d.op.sig==='string'&&typeof d.op.now==='number'&&/^[a-z0-9]{4}$/.test(d.op.rand)?d.op:null};
}
function _qcsrId(stn,op){return'QCR-'+stn+'-'+op.now+'-'+op.rand;}   // the id of a count, as the writer makes it
qcsCheck('arrival',async function(d){
  const r=await qcsFresh('warehouse_receipts',d.id),x=r?await qcsFresh('stock_transfers',d.stn):null;
  if(!r)return{saved:false};
  if(x&&x.recvVoid&&x.recvVoid[d.id])return{saved:false,text:'This count was saved before and then taken back. Press save again to count it as new.'};
  if(!_qcsLive['recv:'+d.stn])setTimeout(_qcsrLoad,0);   // asked again after a reload: the save that would draw this page is gone
  return{saved:true};
});
function _qcsrKeep(id,d){
  const all=_qcsrDrafts();
  if(d)all[id]=d;else delete all[id];
  try{localStorage.setItem(QCSR_KEY+_qcsr.u,JSON.stringify(all));return true;}catch(e){return false;}
}
// The typed texts against the note. -> {missing:[size], bad:[size], counts, result (qcfrCount, only when every box is a whole number)}
function qcsrCheck(stn,d){
  const sizes=qcfrCount(stn,{}).lines.map(function(l){return l.size;}).concat(d.x),out={sizes:sizes,missing:[],bad:[],counts:{},result:null};
  sizes.forEach(function(z){
    const t=String(d.n[z]===undefined?'':d.n[z]).trim();
    if(!t)out.missing.push(z);else if(!/^\d{1,4}$/.test(t))out.bad.push(z);else out.counts[z]=Number(t);
  });
  if(!out.missing.length&&!out.bad.length)out.result=qcfrCount(stn,out.counts);
  return out;
}
function _qcsrCount(host,id){
  const back=function(){return qcsBtn('Back to the list',{kind:'outline',big:true,on:function(){_qcsrGo('');}});};
  host.appendChild(qcsHead('Count the arrival','آمد کی گنتی'));
  if(!_qcsrGate(host)){host.appendChild(qcsAct(back()));return;}
  if(_qcsr.note&&_qcsr.note.id===id)host.appendChild(qcsAlert('warn','Not saved',_qcsr.note.text));   // the refusal of the last save: the page was read again and shows what is on file now
  const stn=_qcsrStn(id);
  if(!stn){host.appendChild(qcsAlert('warn',id+' is not among the booked notes','It may have been changed by Packing. Go back and read the list again.'));host.appendChild(qcsAct(back()));return;}
  const again=_qcsrOff(stn.i)&&qcsCanSave();
  if(!_qcsrWaits(stn.i)&&!(again&&_qcsr.again===id)){
    _qcsrDone(host,stn,stn.i);
    host.appendChild(qcsAct(again?qcsBtn('Count again',{ur:'دوبارہ گنیں',kind:'outline',big:true,on:function(){_qcsrGo(id);_qcsr.again=id;_qcsrDraw();}}):null,_qcsrOff(stn.i)?_qcsrCloseBtn():null,back()));
    return;
  }
  if(_qcsr.again===id)host.appendChild(qcsAlert('warn','Counting again: '+_qcsrDiffText(stn.i.count)+' the last time','Count every size from zero. The new count takes the place of the last one, which stays on file.'));
  else if(stn.i.state==='void')host.appendChild(_qcsrTaken(stn));
  const d=_qcsrDraft(id),look=!qcsCanSave(),ask=_qcsUser()!==QCFR_RECEIVER,art=stn.productCode||stn.poName||stn.poId||'',diff={},inputs={};
  const say=qcsEl('div','qcs-rgap');say.setAttribute('role','status');
  const rows=qcfrCount(stn,Object.fromEntries(d.x.map(function(z){return[z,0];}))).lines.map(function(l){
    const i=qcsInput({value:d.n[l.size],mode:'numeric',placeholder:'0',sm:true,max:4,label:'counted '+l.size,on:function(v){d.n[l.size]=v;changed();}});
    i.id='qcsr-n-'+l.size;i.disabled=look;inputs[l.size]=i;
    diff[l.size]=qcsEl('span','');
    return{a:art,z:l.size,b:l.extra?'Not on the note':String(l.booked),n:i,d:diff[l.size]};
  });
  const why=qcsInput({value:d.r,placeholder:'for example 2 pieces not in the carton',max:200,on:function(v){d.r=v;keep();}});why.id='qcsr-why';why.disabled=look;
  const whyBox=qcsField('Reason, because the count differs',why,{req:true,hint:'5 or more characters.'});
  const body=[qcsTable([{k:'a',label:'Article'},{k:'z',label:'Size'},{k:'b',label:'Booked',num:true},{k:'n',label:'You counted'},{k:'d',label:'Difference'}],rows)];
  const left=QCSR_SIZES.filter(function(z){return inputs[z]===undefined;});
  if(left.length&&!look)body.push(qcsEl('div','qcs-rgap qcs-pc-row',[qcsField('A size that is not on the note?',qcsSelect({value:'',options:[{v:'',label:'Add a size'}].concat(left.map(function(z){return{v:z,label:z};})),
    on:function(z){if(!z)return;d.x.push(z);keep();_qcsrDraw();const f=document.getElementById('qcsr-n-'+z);if(f)f.focus();}}))]));
  body.push(whyBox);
  if(ask&&!look)body.push(qcsField('Who counted?',qcsSeg({label:'Who counted?',value:d.w,options:WHR_COUNTERS.map(function(w){return{v:w,label:w};}),on:function(w){d.w=w;keep();}}),{req:true}));
  const when=_qcsrWhen(stn.ts);
  host.appendChild(qcsCard({title:'A stock · '+stn.id+' · '+(stn.poId||''),desc:'Booked'+(stn.by?' by '+stn.by:'')+(when?', '+when:'')+'. Count by hand. Type what you hold. Not filled in for you.',body:body}));
  host.appendChild(say);
  let btn=null;
  if(look)host.appendChild(qcsAlert('warn','Look only','This login saves nothing.','lock'));
  else{btn=qcsBtn('Save count',{ur:'محفوظ کریں',big:true,on:function(){save();}});host.appendChild(qcsSaveRow(btn,'recv:'+id));}
  const act=qcsAct();
  if(!look){
    if(_qcsr.clear){
      act.appendChild(qcsBtn('Clear and count from zero',{kind:'destructive',big:true,on:function(){_qcsrKeep(id,null);_qcsr.clear=false;_qcsrDraw();const f=document.getElementById('qcsr-n-'+rows[0].z);if(f)f.focus();}}));
      act.appendChild(qcsBtn('Keep what I typed',{kind:'outline',big:true,on:function(){_qcsr.clear=false;_qcsrDraw();}}));
    }else if(_qcsr.again===id)act.appendChild(qcsBtn('Keep the last count',{kind:'outline',big:true,on:function(){_qcsrKeep(id,null);_qcsrGo(id);}}));
    else act.appendChild(qcsBtn('Count again',{ur:'دوبارہ گنیں',kind:'outline',big:true,on:function(){if(typed()){_qcsr.clear=true;_qcsrDraw();}else if(inputs[rows[0].z])inputs[rows[0].z].focus();}}));
  }
  act.appendChild(back());host.appendChild(act);
  if(whrCanSave())host.appendChild(qcsAct(qcsBtn('Open Receive stock',{kind:'link',on:function(){_qcsrView('old');}})));
  host.appendChild(qcsEl('p','qcs-ro qcs-rgap','Your own login, no PIN. A count that matches is received. A short or over count, with your reason, waits for the QC manager, the Operations Manager or an owner to close it. Cartons for another PO: do not count them, send them back to Packing.'));
  function typed(){return d.x.length>0||!!d.r||!!d.w||Object.keys(d.n).some(function(z){return String(d.n[z]).trim()!=='';});}
  function keep(){_qcsrKeep(id,typed()?d:null);}
  function changed(){keep();paint();}
  function paint(){
    const c=qcsrCheck(stn,d);
    c.sizes.forEach(function(z){
      _qcsClear(diff[z]);
      const bad=c.bad.indexOf(z)>-1,n=c.counts[z];
      inputs[z].setAttribute('aria-invalid',bad?'true':'false');
      if(bad){diff[z].appendChild(qcsBadge('bad','Whole number only'));return;}
      if(n===undefined){diff[z].appendChild(document.createTextNode('Not counted'));return;}
      const l=qcfrCount(stn,Object.fromEntries([[z,n]])).lines.filter(function(x){return x.size===z;})[0];
      diff[z].appendChild(l.diff===0?qcsBadge('ok','Matches'):qcsBadge('bad',Math.abs(l.diff)+(l.diff<0?' short':' over')));
    });
    whyBox.hidden=!c.result||c.result.exact;
    _qcsClear(say);
    if(!c.result||!typed())return;
    say.appendChild(c.result.exact?qcsAlert('ok','All '+_qcsrPcs(c.result.counted)+' match the note','')
      :qcsAlert('warn','You counted '+c.result.counted+' of '+c.result.booked+' booked','Count once more if you are not sure. Then write the reason.'));
  }
  function refuse(text,el){_qcsClear(say);say.appendChild(qcsAlert('bad','',text));if(el)el.focus();}
  async function save(){
    const c=qcsrCheck(stn,d),z=c.bad[0]||c.missing[0];
    if(z)return refuse(c.bad.length?'Size '+z+': type a whole number.':'Size '+z+' is not counted. Type 0 if none arrived.',inputs[z]);
    const chk=qcfrBuildCount(stn,c.counts,d.r,_qcsUser(),_qcsNow());
    if(!chk.ok)return refuse(chk.error,c.result&&!c.result.exact?why:null);
    if(!c.result.counted)return refuse('Nothing was counted. Type at least 1 piece. If nothing arrived, tell the QC manager.',inputs[rows[0].z]);
    if(ask&&!d.w)return refuse('Say who counted: '+WHR_COUNTERS.join(' or ')+'.');
    const op=qcsOp(d,[c.counts,d.r.trim(),d.w]),cid=_qcsrId(id,op);
    keep();
    await qcsSave({btn:btn,key:'recv:'+id,label:'To save the count of '+id,
      check:{kind:'arrival',stn:id,id:cid},
      run:function(pin){const o={opId:cid,pin:pin,seen:stn.i.records.map(function(r){return r.id;})};if(d.w)o.counter=d.w;return qcsrSure(qcrwCount(id,c.counts,d.r.trim(),o));},
      toast:id+(chk.result.exact?' received.':' counted. It waits for the QC manager.'),
      done:function(){_qcsrKeep(id,null);_qcsr.again='';_qcsr.rows=null;_qcsrLoad();},   // the old state is not shown again

      fail:function(r){if(r.gone){delete d.op;keep();}if(r.code==='refused'){_qcsr.note={id:id,text:String(r.error||'')};_qcsrLoad();}}});
  }
  paint();
}
// an owner also closes: on the QC page, not here
function _qcsrCloseBtn(){return qcsOn()&&qcsRole()==='owner'?qcsBtn('Close a short or over count',{kind:'outline',big:true,on:function(){qcsGo('mg-short');}}):null;}
// The writer calls a connection that broke during the save "Nothing was saved", and that is not known: the count may have arrived. So the server is asked (qcsSave), as for every lost answer.
async function qcsrSure(p){const r=await p;return r&&!r.ok&&r.code==='offline'?{ok:false,code:'unclear',error:'The connection broke during the save.'}:r;}
// Why a count does not stand any more, with who took it back.
function _qcsrTaken(stn){
  const m=stn.recvVoid||{},v=Object.keys(m).map(function(k){return m[k];}).sort(function(a,b){return(b.at||0)-(a.at||0);})[0]||{};
  return qcsAlert('warn','Count again: the last count was taken back',(v.byName?'By '+v.byName+(v.at?', '+_qcsrWhen(v.at):'')+'. ':'')+(v.reason?'Reason: '+v.reason:''));
}
// A counted note, read only.
function _qcsrDone(host,stn,i){
  if(i.none){   // the QC manager closed it: nothing arrived, no count
    const z=(stn.recvClose||{}).none||{};
    host.appendChild(qcsCard({title:[stn.id+' · '+(stn.poId||'')+' ',qcsBadge('mute','Closed')],desc:'Nothing arrived.',body:[qcsEl('p','qcs-rgap','Closed by '+(z.byName||z.by||'the QC manager')+(z.at?', '+_qcsrWhen(z.at):'')+'. Reason: '+(z.reason||'none given')+'.')]}));
    host.appendChild(qcsEl('div','qcs-rgap',qcsAlert('ok','Closed: nothing arrived','It is not counted any more. If the pieces turn up, tell the QC manager.')));
    return;
  }
  const st=QCSR_STATE[i.state],c=i.count,z=(stn.recvClose||{})[c.id],why=qcsrReason(c);
  host.appendChild(qcsCard({title:[stn.id+' · '+(stn.poId||'')+' ',qcsBadge(st[0],st[1])],desc:'Counted by '+qcsrWho(c)+', '+_qcsrWhen(c.at)+'.',
    body:[qcsTable([{k:'a',label:'Article'},{k:'z',label:'Size'},{k:'b',label:'Booked',num:true},{k:'n',label:'Counted',num:true}],c.lines.map(function(l){return{a:l.a||stn.poName||'',z:l.z,b:String(l.booked),n:String(l.counted),_bad:l.booked!==l.counted};})),
      why?qcsEl('p','qcs-rgap','Reason: '+why):null]}));
  const waits=_qcsrOff(i);
  if(i.hides)host.appendChild(qcsEl('div','qcs-rgap',qcsAlert('warn','An earlier count was different','The newest count matches, but an earlier count of this note was short or over and nobody closed it. The QC manager looks at it and may take the newest count back.')));
  else host.appendChild(qcsEl('div','qcs-rgap',waits?qcsAlert('warn',_qcsrDiffText(c)+': waiting for the QC manager','Your part is done. The QC manager, the Operations Manager or an owner closes it. Until then you can count it again.')
    :qcsAlert('ok',i.state==='closed'?'Closed, '+_qcsrDiffText(c):'Received: the counts matched',i.state==='closed'&&z?'By '+(z.byName||z.by)+', '+_qcsrWhen(z.at)+'. Reason: '+z.reason:'Nothing more to do here.')));
  if(i.conflict)host.appendChild(qcsEl('div','qcs-rgap',qcsAlert('warn','Counted '+i.counts+' times, with different numbers','The newest count is shown, and it is the one that stands.')));
}
