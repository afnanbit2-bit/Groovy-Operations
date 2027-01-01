/* QC flow v1, Fulfilment: Receive from QC (the booked STNs) and Count the arrival (Jan 2027). Names qcsr / _qcsr. Classic script, loaded after js/receive-stock.js.
   A view of the Receive stock section on the fulfilment page: js/receive-stock.js asks qcsrOn() first (typeof-guarded), and with the switch off nothing here runs or reads.
   All counting rules are js/qc-flow-recv.js (qcfrCount, qcfrBuildCount, qcfrStateInfo, qcfrOpen). Fulfilment counts and never closes: a short or over count waits for the QC
   manager, the Operations Manager or an owner. Own login, no PIN (qcsSave asks for one only when qcv1PinNeeded says so).

   THE SEAM: no database writer or reader for these counts exists yet, so the save is replaced by "Not ready yet" and no STN is called waiting or received.
   When js/ gains BOTH functions below, the save button and the real states appear by themselves; nothing else here changes.
     qcv1RecvCount(stn, counts, reason, {opId, pin}) -> Promise {ok:true, state} | {ok:false, code, error}      opId: one per count, the same on a retry (a count is never saved twice)
     qcv1RecvLoad(stnIds) -> Promise {ok:true, counts:[], closes:[], voids:[]} | {ok:false, error}              the records of js/qc-flow-recv.js
   Urdu is copied from the approved design and has NOT been checked by a reader of Urdu yet. */
const QCSR_MAX=200,QCSR_PAGE=15,QCSR_KEY='grvy_qcsr_draft_';
const QCSR_SIZES=Object.freeze(['XS','S','M','L','XL','2XL','3XL']);
let _qcsr={u:'',view:'',stn:'',rows:null,rec:null,full:false,err:'',busy:false,q:'',show:QCSR_PAGE,clear:false,seq:0};

function qcsrOn(){
  const u=_qcsUser();
  return!!u&&typeof qcv1On==='function'&&qcv1On(u)===true&&typeof qcfrCanCount==='function'&&(qcfrCanCount(u)||qcfRoleOf(u)==='viewer');
}
function _qcsrReady(){return typeof qcv1RecvCount==='function'&&typeof qcv1RecvLoad==='function';}
function _qcsrFresh(){const u=_qcsUser();if(_qcsr.u!==u)_qcsr={u:u,view:'',stn:'',rows:null,rec:null,full:false,err:'',busy:false,q:'',show:QCSR_PAGE,clear:false,seq:_qcsr.seq+1};}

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
async function _qcsrLoad(){
  const S=_qcsr,n=++S.seq;S.busy=true;S.err='';_qcsrDraw();
  let rows=null,rec=null,full=false,err='';
  try{
    const s=await _whrWait(getDocs(query(collection(db,'stock_transfers'),orderBy('ts','desc'),limit(QCSR_MAX))),20000);
    if(s.metadata&&s.metadata.fromCache)throw new Error('no connection');   // the device's own copy can be a part of them
    rows=s.docs.map(function(d){return Object.assign({},d.data(),{id:d.id});}).filter(function(x){return x.status==='booked'&&Array.isArray(x.items);});
    full=s.docs.length>=QCSR_MAX;
    if(_qcsrReady()){
      const r=await qcv1RecvLoad(rows.map(function(x){return x.id;}));
      if(!r||r.ok!==true)throw new Error(r&&r.error||'the counts could not be read');
      rec={counts:r.counts||[],closes:r.closes||[],voids:r.voids||[]};
    }
  }catch(e){rows=null;err='The stock transfers could not be read.'+(_qcsOffline()?' There is no connection.':'');console.warn('[receive from QC] read:',e&&(e.code||e.message));}
  if(_qcsr!==S||S.seq!==n)return;   // another login, or a newer read
  S.busy=false;S.err=err;
  if(rows){S.rows=rows;S.rec=rec;S.full=full;}
  const a=document.activeElement,h=document.getElementById('qcsr');
  if(h&&a&&h.contains(a)&&/^(INPUT|SELECT)$/.test(a.tagName)){if(!_qcsrStn(S.stn)||err)_qcsrDraw();}   // a count being typed is not redrawn under the fingers
  else _qcsrDraw();
}
function _qcsrStn(id){return(_qcsr.rows||[]).filter(function(x){return x.id===id;})[0]||null;}
// {state, count, conflict} or null when the counts are not known (never guessed)
function _qcsrInfo(stn){const r=_qcsr.rec;return r?qcfrStateInfo(stn,r.counts,r.closes,r.voids):null;}
function _qcsrWhen(ts){
  const d=new Date(ts);if(isNaN(d.getTime()))return'';
  return d.toLocaleString('en-GB',{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Karachi'});
}
function _qcsrPcs(n){return n.toLocaleString('en-US')+(n===1?' piece':' pieces');}
const QCSR_STATE=Object.freeze({
  awaiting:['warn','Waiting'],void:['warn','Count taken back: count again'],received:['ok','Received'],
  received_short:['bad','Received short'],received_over:['bad','Received over'],closed:['mute','Closed']
});
function _qcsrDiffText(c){   // "2 short" | "1 over" | "2 short and 1 over"
  let sh=0,ov=0;c.lines.forEach(function(l){const d=l.counted-l.booked;if(d<0)sh-=d;else ov+=d;});
  return[sh?sh+' short':'',ov?ov+' over':''].filter(Boolean).join(' and ');
}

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
  _qcsr.stn=id;_qcsr.clear=false;_qcsrDraw();
  const m=document.getElementById('main-content');if(m)m.scrollTop=0;
  const t=document.getElementById('qcsr');if(t&&t.scrollIntoView)t.scrollIntoView({block:'start'});
}
function _qcsrNotReady(){
  return qcsAlert('warn','Not ready yet: counts cannot be saved here',(whrCanSave()?'Record the arrival on Receive stock, as today.':'Record the arrival the way you do today.')+' You can look at every note and try a count, but nothing is saved.');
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
  if(!_qcsrReady())host.appendChild(_qcsrNotReady());
  if(!qcsCanSave())host.appendChild(qcsAlert('','Look only','This login sees every note and saves nothing.','lock'));
  if(!_qcsrGate(host))return;
  const find=qcsInput({value:S.q,placeholder:'STN, PO or article',on:function(v){S.q=v;S.show=QCSR_PAGE;rows();}});find.id='qcsr-find';
  const row=qcsEl('div','qcs-pc-row',[qcsField('Find a note',find)]);
  const list=qcsEl('div','');
  host.appendChild(row);host.appendChild(list);
  host.appendChild(qcsAct(qcsBtn(S.busy?'Reading…':'Read again',{kind:'outline',big:true,disabled:S.busy,on:function(){_qcsrLoad();}})));
  if(S.full)host.appendChild(qcsEl('p','qcs-ro','Only the newest '+QCSR_MAX+' notes are read.'));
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
    const r=S.rec,isOpen={};
    if(r)qcfrOpen(hit,r.counts,r.closes,r.voids).forEach(function(x){isOpen[x.id]=true;});
    const open=r?hit.filter(function(x){return isOpen[x.id];}):hit,done=r?hit.filter(function(x){return!isOpen[x.id];}):[];
    if(!open.length)list.appendChild(q&&!done.length?qcsEmpty('No note matches','Check the number, or clear the box to see every note.'):q?qcsEl('p','qcs-ro','No open note matches. See the finished ones below.')
      :qcsEmpty('Nothing waiting',r&&S.rows.length?'Every booked STN is received or closed.':'Packing has not booked a stock transfer yet.'));
    list.appendChild(qcsEl('div','qcs-wl',open.slice(0,S.show).map(_qcsrRow)));
    if(open.length>S.show)list.appendChild(qcsAct(qcsBtn('Show more ('+(open.length-S.show)+' left)',{kind:'outline',big:true,on:function(){S.show+=QCSR_PAGE;rows();}})));
    if(done.length){list.appendChild(qcsEl('h2','qcs-h2','Finished'));list.appendChild(qcsEl('div','qcs-wl',done.slice(0,QCSR_PAGE).map(_qcsrRow)));}
  }
  rows();
}
function _qcsrRow(x){
  const i=_qcsrInfo(x),st=i?QCSR_STATE[i.state]:['mute','Not counted here'],wait=!i||i.state==='awaiting'||i.state==='void';
  const pcs=qcfrCount(x,{}).booked,when=_qcsrWhen(x.ts);
  const more=!i||wait?'':i.state==='received'?'Counts matched. ':i.state==='closed'?_qcsrDiffText(i.count)+'. ':_qcsrDiffText(i.count)+', waits for the QC manager. ';
  return qcsWorkRow({title:x.id+' · '+(x.poId||'no PO'),
    text:[(x.productCode||x.poName||'')+(x.productCode||x.poName?'. ':'')+_qcsrPcs(pcs)+' booked'+(x.by?' by '+x.by:'')+(when?', '+when:'')+'. '+more,qcsBadge(st[0],st[1])],
    btn:wait?qcsBtn('Receive',{ur:'وصول کریں',big:true,label:'Receive '+x.id,on:function(){_qcsrGo(x.id);}}):qcsBtn('Look',{kind:'outline',big:true,label:'Look at '+x.id,on:function(){_qcsrGo(x.id);}})});
}

/* ── what is typed: kept on this device per login and STN, until it is saved or cleared ── */
function _qcsrDrafts(){try{const j=JSON.parse(localStorage.getItem(QCSR_KEY+_qcsr.u)||'{}');return j&&typeof j==='object'&&!Array.isArray(j)?j:{};}catch(e){return{};}}
function _qcsrDraft(id){
  const d=_qcsrDrafts()[id],ok=d&&typeof d==='object'&&d.n&&typeof d.n==='object';
  return{n:ok?d.n:{},x:ok&&Array.isArray(d.x)?d.x.map(String):[],r:ok&&typeof d.r==='string'?d.r:'',op:ok&&typeof d.op==='string'?d.op:_whrId()};
}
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
    if(!t)out.missing.push(z);else if(!/^\d{1,5}$/.test(t))out.bad.push(z);else out.counts[z]=Number(t);
  });
  if(!out.missing.length&&!out.bad.length)out.result=qcfrCount(stn,out.counts);
  return out;
}
function _qcsrCount(host,id){
  const back=function(){return qcsBtn('Back to the list',{kind:'outline',big:true,on:function(){_qcsrGo('');}});};
  host.appendChild(qcsHead('Count the arrival','آمد کی گنتی'));
  if(!_qcsrGate(host)){host.appendChild(qcsAct(back()));return;}
  const stn=_qcsrStn(id);
  if(!stn){host.appendChild(qcsAlert('warn',id+' is not among the booked notes','It may have been changed by Packing. Go back and read the list again.'));host.appendChild(qcsAct(back()));return;}
  const info=_qcsrInfo(stn);
  if(info&&info.state!=='awaiting'&&info.state!=='void'){_qcsrDone(host,stn,info);host.appendChild(qcsAct(back()));return;}
  if(!_qcsrReady())host.appendChild(_qcsrNotReady());
  const d=_qcsrDraft(id),look=!qcsCanSave(),art=stn.productCode||stn.poName||stn.poId||'',diff={},inputs={};
  const say=qcsEl('div','qcs-rgap');say.setAttribute('role','status');
  const rows=qcfrCount(stn,Object.fromEntries(d.x.map(function(z){return[z,0];}))).lines.map(function(l){
    const i=qcsInput({value:d.n[l.size],mode:'numeric',placeholder:'0',sm:true,max:5,label:'counted '+l.size,on:function(v){d.n[l.size]=v;changed();}});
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
  const when=_qcsrWhen(stn.ts);
  host.appendChild(qcsCard({title:'A stock · '+stn.id+' · '+(stn.poId||''),desc:'Booked'+(stn.by?' by '+stn.by:'')+(when?', '+when:'')+'. Count by hand. Type what you hold. Not filled in for you.',body:body}));
  host.appendChild(say);
  let btn=null;
  if(look)host.appendChild(qcsNotReady('Look only','This login saves nothing.'));
  else if(!_qcsrReady())host.appendChild(qcsNotReady('This count cannot be saved here yet',whrCanSave()?'Record it on Receive stock, as today.':'Record it the way you do today. What you typed stays on this device.'));
  else{btn=qcsBtn('Save count',{ur:'محفوظ کریں',big:true,on:function(){save();}});host.appendChild(qcsSaveRow(btn,'recv:'+id));}
  const act=qcsAct();
  if(!look){
    if(_qcsr.clear){
      act.appendChild(qcsBtn('Clear and count from zero',{kind:'destructive',big:true,on:function(){_qcsrKeep(id,null);_qcsr.clear=false;_qcsrDraw();const f=document.getElementById('qcsr-n-'+rows[0].z);if(f)f.focus();}}));
      act.appendChild(qcsBtn('Keep what I typed',{kind:'outline',big:true,on:function(){_qcsr.clear=false;_qcsrDraw();}}));
    }else act.appendChild(qcsBtn('Count again',{ur:'دوبارہ گنیں',kind:'outline',big:true,on:function(){if(typed()){_qcsr.clear=true;_qcsrDraw();}else if(inputs[rows[0].z])inputs[rows[0].z].focus();}}));
  }
  act.appendChild(back());host.appendChild(act);
  if(whrCanSave())host.appendChild(qcsAct(qcsBtn('Open Receive stock',{kind:'link',on:function(){_qcsrView('old');}})));
  host.appendChild(qcsEl('p','qcs-ro qcs-rgap','Your own login, no PIN. A count that matches is received. A short or over count, with your reason, waits for the QC manager, the Operations Manager or an owner to close it. Cartons for another PO: do not count them, send them back to Packing.'));
  function typed(){return d.x.length>0||!!d.r||Object.keys(d.n).some(function(z){return String(d.n[z]).trim()!=='';});}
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
    keep();
    await qcsSave({btn:btn,key:'recv:'+id,label:'To save the count of '+id,
      run:function(pin){return qcv1RecvCount(stn,c.counts,d.r.trim(),{opId:d.op,pin:pin});},
      toast:id+(chk.result.exact?' received.':' counted. It waits for the QC manager.'),
      done:function(){_qcsrKeep(id,null);_qcsrLoad();},
      fail:function(r){if(r&&(r.code==='stale'||r.code==='refused'))_qcsrLoad();}});
  }
  paint();
}
// A counted note, read only.
function _qcsrDone(host,stn,i){
  const st=QCSR_STATE[i.state],c=i.count;
  host.appendChild(qcsCard({title:[stn.id+' · '+(stn.poId||'')+' ',qcsBadge(st[0],st[1])],desc:'Counted by '+c.by+', '+_qcsrWhen(c.at)+'.',
    body:[qcsTable([{k:'a',label:'Article'},{k:'z',label:'Size'},{k:'b',label:'Booked',num:true},{k:'n',label:'Counted',num:true}],c.lines.map(function(l){return{a:l.a||stn.poName||'',z:l.z,b:String(l.booked),n:String(l.counted),_bad:l.booked!==l.counted};})),
      c.reason?qcsEl('p','qcs-rgap','Reason: '+c.reason):null]}));
  const waits=i.state==='received_short'||i.state==='received_over';
  host.appendChild(qcsEl('div','qcs-rgap',waits?qcsAlert('warn',_qcsrDiffText(c)+': waiting for the QC manager','Your part is done. The QC manager, the Operations Manager or an owner closes it.')
    :qcsAlert('ok',i.state==='closed'?'Closed':'Received: the counts matched','Nothing more to do here.')));
  if(i.conflict)host.appendChild(qcsEl('div','qcs-rgap',qcsAlert('warn','This note was counted twice, with different numbers','The newest count is shown. Tell the QC manager.')));
}
