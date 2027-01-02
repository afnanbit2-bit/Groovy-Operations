/* QC flow v1: the QC checker's screens (ck-home, ck-recv, ck-bundle, ck-sort, ck-rework). Names _qcsck. Classic script, loaded after js/qc-v1-ui.js, whose header is the contract.
   Each screen is one qcsRegister({id, render}); nothing here runs while the switch is off.
   Bundles: a bundle is one lot of one bundle (phQcAddLot). The id of a save (qcsOp) is fixed while its contents stay the same, so a retry after a lost answer finds the same lot.
   Sort and rework: qcRecord and qcResolveRework take what they need as arguments and answer a result (qcsMute holds their toast back).
   A PO that has live lots by size, without bundle numbers (qcfOldStyleLots), is finished that way: no bundle is opened on it. */

/* ── small helpers ───────────────────────────────────────────────────── */
function _qcsckNum(v){const n=Number(v);return isFinite(n)?n:0;}
function _qcsckWhole(s){const t=String(s===undefined||s===null?'':s).trim();return/^\d{1,5}$/.test(t)?Number(t):null;}
function _qcsckInch(s){const t=String(s===undefined||s===null?'':s).trim().replace(',','.');return/^\d{1,3}(\.\d{1,3})?$/.test(t)?Number(t):null;}
function _qcsckPcs(n){return n+(n===1?' piece':' pieces');}
function _qcsckBun(n){return n+(n===1?' bundle':' bundles');}
function _qcsckB(id){return/^\d/.test(String(id))?'B-'+id:String(id);}   // as on the ticket
function _qcsckTyped(s){return String(s).trim().replace(/^#/,'').replace(/^b-(?=\d)/i,'');}   // and back: the "B-" these screens print is not part of the number
function _qcsckSum(m){return Object.keys(m||{}).reduce(function(a,k){return a+_qcsckNum(m[k]);},0);}
function _qcsckSay(btn,key,text){_qcsSay(_qcsSlot(btn,key),key,text,'alert');}   // a refusal before the PIN is asked
// after a good save: the typed values go, and so does the focus (some phones leave it in the number box, and a live update waits while a box has it)
function _qcsckDone(key){qcsDraftClear(key);if(typeof qcvtForget==='function')qcvtForget(key);const a=document.activeElement;if(a&&a.blur&&/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName||''))a.blur();}
function _qcsckFault(f,t){const k=f!==null&&typeof f==='object'?f.type:f,x=f!==null&&typeof f==='object'?f.text:t;return k==='other'&&x?'Other: '+x:QCS_FAULT_LABELS[k]||String(k||'');}
function _qcsckSizes(m){return PO_FLOW_SIZES.filter(function(z){return m[z]>0;}).concat(Object.keys(m).filter(function(z){return PO_FLOW_SIZES.indexOf(z)<0&&m[z]>0;}));}
function _qcsckName(r){return r.id+' · '+(r.name||r.code||'');}
function _qcsckTitle(d){const po=d.po;return(po.id||po.fbKey)+' · '+(po.name||'')+(po.code?' ('+po.code+')':'');}

// the tickets of one row of the list -> {state, rows, wait:[...]}; asks for them once, then the screen is drawn again
function _qcsckTickets(r){
  const b=typeof _phqcBundles!=='undefined'?_phqcBundles[r.id]:null;
  if(!b&&typeof phqcLoadBundles==='function')phqcLoadBundles(r.id).then(function(){qcsRepaint();});
  if(!b||b.state!=='ok')return{state:b&&b.state==='error'?'error':'loading',rows:[],wait:[]};
  const rows=qcsTicketRows(b.rows,r.lots),old=qcfOldStyleLots(r.lots).length>0;
  return{state:'ok',rows:rows,old:old,wait:old?[]:_qcsckWaiting(rows,r.lots)};
}
// still to be counted: nothing received on the ticket, and its size is not all in by lots without numbers
function _qcsckWaiting(rows,lots){
  const got=_qcsckCounted(lots);
  return rows.filter(function(t){return!got[qcfBundleKey(t.id)]&&!(t.status&&t.status.done);});
}
// bundle key -> {lot, item}: the live lot that counted it
function _qcsckCounted(lots){
  const m=Object.create(null);
  (lots||[]).forEach(function(l){if(l&&l.status==='live')(l.bundles||[]).forEach(function(b){if(b)m[qcfBundleKey(b.id)]={lot:l,item:b};});});
  return m;
}
function _qcsckOpen(r){return r.readable&&!r.closed&&r.group!=='out';}
// what this PO needs from a checker: {count, sort, rework}
function _qcsckNeeds(r){
  const t=_qcsckOpen(r)?_qcsckTickets(r):{state:'ok',rows:[],wait:[]};
  return{t:t,count:_qcsckOpen(r)&&(t.state==='ok'&&t.rows.length&&!t.old?t.wait.length>0:r.left>0),sort:_qcsckSum(qcPendingBySize(r.po)),rework:_qcsckSum(qcInReworkBySize(r.po)),
    ask:_qcsckOpen(r)&&r.recv>0&&!phQcAsked(r.po)};
}
function _qcsckByDue(a,b){
  const x=a.due&&a.due.due||'9999',y=b.due&&b.due.due||'9999';
  return x<y?-1:x>y?1:a.id<b.id?-1:1;
}
// a list of POs to choose from, for a screen opened without one. Never a dead end: an empty list says so and leads home
function _qcsckPick(host,rows,empty){
  if(rows.length){host.appendChild(qcsEl('div','qcs-wl',rows.map(qcsWorkRow)));return;}
  host.appendChild(qcsEmpty(empty[0],empty[1]));
  host.appendChild(qcsAct(qcsBtn('Back to your work',{big:true,kind:'outline',on:function(){qcsGo('ck-home');}})));
}
function _qcsckCountText(r,t){
  const due=' '+qcsDueText(r.due);
  if(t.state==='loading')return'Cut '+r.cut+', '+r.recv+' counted. Reading the bundle tickets…'+due;
  if(t.state==='error')return'Cut '+r.cut+', '+r.recv+' counted. The bundle tickets could not be read.'+due;
  if(t.old)return'Cut '+r.cut+', '+r.recv+' counted. This PO is counted by size.'+due;
  if(!t.rows.length)return'Cut '+r.cut+', '+r.recv+' counted. No bundle tickets on this PO.'+due;
  return _qcsckBun(t.rows.length)+', '+(t.wait.length?t.wait.length+' not counted yet.':'all counted.')+due;
}

/* ── ck-home ─────────────────────────────────────────────────────────── */
function _qcsckHome(host){
  host.appendChild(qcsHead('Work for you now','آپ کا کام ابھی','Your list, nothing else. One big button for each job.'));
  const d=qcsData();
  if(!qcsDataGate(host,d))return;
  const jobs=d.rows.slice().sort(_qcsckByDue).map(function(r){return{r:r,n:_qcsckNeeds(r)};});
  const cnt=jobs.filter(function(j){return j.n.count;}),sort=jobs.filter(function(j){return j.n.sort>0;}),rw=jobs.filter(function(j){return j.n.rework>0;});
  const ask=jobs.filter(function(j){return!j.n.count&&j.n.ask&&j.n.t.state==='ok';});
  const sum=function(l,k){return l.reduce(function(a,j){return a+j.n[k];},0);};
  const st=cnt.map(function(j){return j.n.t.state;}),bare=cnt.filter(function(j){return j.n.t.state==='ok'&&(j.n.t.old||!j.n.t.rows.length);}),unread=qcsUnread(d);
  const nb=cnt.reduce(function(a,j){return a+j.n.t.wait.length;},0);
  if(unread.length)host.appendChild(qcsUnreadAlert(unread));
  host.appendChild(qcsTiles([
    {label:'Waiting to be counted',n:st.indexOf('error')>-1||(unread.length&&!cnt.length)?'Not read':st.indexOf('loading')>-1?'Reading…':_qcsckBun(nb)+(bare.length?' + '+bare.length+(bare.length===1?' PO':' POs')+' by size':''),go:'ck-recv'},
    {label:'In rework now',n:_qcsckPcs(sum(rw,'rework')),go:'ck-rework'},
    {label:'Counted, waiting to sort',n:_qcsckPcs(sum(sort,'sort')),go:'ck-sort'}]));
  const go=function(id,text,ur,r){return qcsBtn(text,{ur:ur,big:true,label:text+' '+r.id,on:function(){qcsGo(id,r.id);}});};
  const rows=cnt.map(function(j){return{title:_qcsckName(j.r),text:_qcsckCountText(j.r,j.n.t),btn:go('ck-recv','Count bundles','بنڈل گنیں',j.r)};})
    .concat(sort.map(function(j){return{title:_qcsckName(j.r),text:_qcsckPcs(j.n.sort)+' counted, ready to sort. '+qcsDueText(j.r.due),btn:go('ck-sort','Sort','چھانٹی',j.r)};}))
    .concat(rw.map(function(j){return{title:_qcsckName(j.r),text:_qcsckPcs(j.n.rework)+' in rework, waiting for your fixed or failed. '+qcsDueText(j.r.due),btn:go('ck-rework','Rework','دوبارہ کام',j.r)};}))
    .concat(ask.map(function(j){return{title:_qcsckName(j.r),text:'Every bundle is counted: '+j.r.recv+' of '+j.r.cut+'. The QC manager closes it when you ask.',btn:go('ck-recv','Ask to close','مینیجر کو بھیجیں',j.r)};}));
  if(rows.length)host.appendChild(qcsEl('div','qcs-wl',rows.map(qcsWorkRow)));
  else host.appendChild(qcsEmpty('Nothing waits for you','New work shows here by itself when bundles reach QC.'));
  if(typeof qcvsDayControl==='function'){const dc=qcvsDayControl('receiving');if(dc)host.appendChild(dc);}   // the daily receiving report, filled by the app for a chosen day (js/qc-v1-sheets.js)
  const lab=typeof QCF_STATION_LABELS!=='undefined'&&QCF_STATION_LABELS[_qcsUser()];
  if(lab)host.appendChild(qcsAlert('','This is the shared QC PC, signed in as the '+lab+' account','You type your own PIN every time you save, so your name goes on the work. Flags for the manager do not show here.'));
  else if(_qcsPinNeeded())host.appendChild(qcsAlert('','This is your own login','You type your PIN every time you save, here too. Flags for the manager do not show here.'));
}
qcsRegister({id:'ck-home',render:_qcsckHome});

/* ── ck-recv ─────────────────────────────────────────────────────────── */
function _qcsckRecv(host,arg){
  host.appendChild(qcsHead('Bundles in: receive and count','بنڈل وصول اور گنتی','Expected against received for each bundle. Open a bundle to count it.'));
  const all=qcsData();
  if(!qcsDataGate(host,all))return;
  const unread=qcsUnread(all);
  if(unread.length&&!arg)host.appendChild(qcsUnreadAlert(unread));
  if(!arg){
    _qcsckPick(host,all.rows.filter(_qcsckOpen).sort(_qcsckByDue).map(function(r){
      const n=_qcsckNeeds(r);
      return{title:_qcsckName(r),text:_qcsckCountText(r,n.t)+(phQcAsked(r.po)?' The QC manager is asked to close it.':''),btn:qcsBtn(n.count?'Count bundles':'Open',{ur:n.count?'بنڈل گنیں':'کھولیں',big:true,kind:n.count?'':'outline',label:(n.count?'Count bundles ':'Open ')+r.id,on:function(){qcsGo('ck-recv',r.id);}})};
    }),['No PO is at QC now','A PO shows here by itself when its cut is recorded and it comes to QC.']);
    return;
  }
  const d=qcsPo(arg);
  if(!qcsDataGate(host,d))return;
  if(!d.rc.ok){host.appendChild(qcsUnreadAlert([{id:arg}]));host.appendChild(qcsAct(qcsBtn('Try again',{big:true,on:qcsRetry}),qcsBtn('Back to your work',{big:true,kind:'outline',on:function(){qcsGo('ck-home');}})));return;}
  const row=all.get(arg),closed=row?row.closed:d.rc.phase==='closed',out=!!row&&row.group==='out';
  const cut=row?row.cut:d.rc.cut?d.rc.cut.total:0,recv=row?row.recv:d.rc.recv?d.rc.recv.total:0;
  const started=_qcsckStarted(d),can=started&&!closed&&!out;
  const got=_qcsckCounted(d.live),t=d.tickets,old=qcfOldStyleLots(d.live),wait=old.length?[]:_qcsckWaiting(t.rows,d.live);
  const body=[old.length?qcsBar(Math.min(recv,cut),cut):qcsBar(t.rows.length-wait.length,t.rows.length)];
  if(closed)body.push(qcsAlert('ok','This PO is closed',qcsClosed(d.rc,d.recon).word+'. '+qcsClosed(d.rc,d.recon).by+' Nothing more is counted on it.'));
  else if(out)body.push(qcsAlert('warn','The pieces are not here',row.where+'. They are counted when they are back.'));
  else if(!started)body.push(_qcsckStart(arg));
  if(old.length&&!closed)body.push(_qcsckOldWhy(d,old));
  if(can&&wait.length)body.push(qcsAct(qcsBtn('Count the next bundle: '+_qcsckB(wait[0].id),{big:true,on:function(){qcsGo('ck-bundle',arg+'/'+wait[0].id);}})));   // on top: a phone shows a long list below
  if(t.state!=='ok')body.push(t.state==='error'?qcsAlert('bad','Not read',t.error):qcsEl('p','qcs-ro','Reading the bundle tickets…'));
  if(t.state==='error')body.push(qcsAct(qcsBtn('Try again',{kind:'outline',on:qcsRetry})));
  if(t.state==='ok'){
    const open=function(id,text,ur,kind){return qcsBtn(text,{ur:ur,kind:kind,label:text+' '+_qcsckB(id),on:function(){qcsGo('ck-bundle',arg+'/'+id);}});};
    const rows=t.rows.map(function(x){
      const g=got[qcfBundleKey(x.id)],bad=g&&x.recv!==x.exp;
      return{b:_qcsckB(x.id),z:x.size,e:x.exp,r:qcsEl('b','',String(x.recv)),_bad:bad,
        s:bad?qcsBadge('bad','Stopped: count wrong'):g?qcsBadge('ok','Counted'):x.status&&x.status.done?qcsBadge('ok',x.status.text):qcsBadge('mute',closed?'Never came':'Waiting'),
        o:g?open(x.id,'See','دیکھیں','ghost'):can&&!old.length&&!(x.status&&x.status.done)?open(x.id,'Open','کھولیں','outline'):null};
    });
    Object.keys(got).filter(function(k){return!t.rows.some(function(x){return qcfBundleKey(x.id)===k;});}).forEach(function(k){
      const i=got[k].item;rows.push({b:_qcsckB(i.id),z:i.size,e:'No ticket',r:qcsEl('b','',String(i.qty)),s:qcsBadge('warn','Counted, no ticket'),o:open(i.id,'See','دیکھیں','ghost')});
    });
    body.push(qcsTable([{k:'b',label:'Bundle'},{k:'z',label:'Size'},{k:'e',label:'Expected',num:1},{k:'r',label:'Received',num:1},{k:'s',label:'Status'},{k:'o',label:'',nolab:1}],rows,{empty:'This PO has no bundle tickets. Use "Lot typed by size" below.'}));
    if(t.rows.some(function(x){return got[qcfBundleKey(x.id)]&&x.recv!==x.exp;}))body.push(qcsEl('p','qcs-ro','A wrong count is saved as you counted it. It stays on this list and the QC manager decides. This screen rings nobody: ask the QC manager below.'));
  }
  host.appendChild(qcsCard({title:_qcsckTitle(d),desc:['Cut '+cut+(closed?'. Counted ':'. Counted so far '),qcsEl('b','',String(recv)),'. The bar shows '+(old.length?'pieces':'bundles')+' counted.'+(closed?'':' '+qcsDueText(d.due))],body:body}));
  if(can&&t.state==='ok')host.appendChild(_qcsckBySize(arg,d));
  if(d.live.length)host.appendChild(_qcsckLots(d,closed));
  if(!closed&&!out&&recv>0)host.appendChild(_qcsckAsk(arg,d,wait.length));
  const pend=_qcsckSum(qcPendingBySize(d.po)),next=[];
  if(pend)next.push(qcsBtn('Sort '+_qcsckPcs(pend),{ur:'چھانٹی',big:true,kind:can&&wait.length?'outline':'',on:function(){qcsGo('ck-sort',arg);}}));
  if(typeof qcvsClearButton==='function')next.push(qcvsClearButton(d.po,t.state==='ok'?t.rows:[]),qcvsRecordButton(d.po));
  next.push(qcsBtn('Back to your work',{big:true,kind:'outline',on:function(){qcsGo('ck-home');}}));
  host.appendChild(qcsAct.apply(null,next));
}
// why this PO is not counted by bundle
function _qcsckOldWhy(d,old){
  const l=d.live.filter(function(x){return old.indexOf(String(x.id||x.fbKey))>-1;}),n=l.reduce(function(a,x){return a+_qcsckNum(x.total);},0);
  return qcsAlert('warn','Counted by size: finish it by size',_qcsckPcs(n)+' of this PO '+(n===1?'was':'were')+' counted by size, without bundle numbers. A bundle counted now could count the same pieces twice. Type the rest by size below. To count by bundle, a manager voids '+(l.length===1?'that lot':'those '+l.length+' lots')+' first.');
}
function _qcsckStarted(d){return typeof d.po.qcStartedAt==='number'||d.live.length>0;}
function _qcsckStart(id){
  const key='start:'+id,b=qcsBtn('Start receiving',{ur:'وصولی شروع کریں',big:true,on:function(){
    qcsSave({btn:b,key:key,label:'To start receiving '+id,check:{kind:'start',po:id},run:function(pin){return phQcStartReceiving(id,{pin:pin});},toast:function(r){return r.already?id+' was already started.':'Receiving started for '+id+'.';}});
  }});
  return qcsEl('div','',[qcsAlert('','Not started yet','Press Start receiving when the bundles are on your table. Then open each bundle and count it.'),qcsSaveRow(b,key)]);
}
// A lot typed by size. The pieces of each bundle come from its ticket when the typed total is what the tickets say; otherwise the person types them per bundle.
// More pieces than a ticket says: the same, with the reason of the extra pieces.
// A number on no ticket is refused while the PO has tickets, unless its ticket was lost: then the reason goes with it, and the save takes the QC manager's PIN only.
function _qcsckBySizeRead(D,t,lots){
  const out={bundles:[],error:'',lines:[],lost:[],extra:[]},tk=Object.create(null),got=_qcsckCounted(lots),seen={};
  t.forEach(function(x){tk[qcfBundleKey(x.id)]=x;});
  const total=_qcsckWhole(D.n);out.total=total;
  if(qcfOldStyleLots(lots).length){out.error=!D.size?'Choose the size.':!total?'Type how many pieces you counted.':'';out.old=true;return out;}
  const ids=String(D.nos).split(/[\s,;،]+/).filter(Boolean).map(_qcsckTyped);
  ids.forEach(function(s){
    const k=qcfBundleKey(s),x=tk[k];
    if(!out.error&&seen[k])out.error='Bundle '+_qcsckB(s)+' is typed twice.';
    if(!out.error&&got[k])out.error='Bundle '+_qcsckB(s)+' is counted already. Open it in the list to see it.';
    if(!out.error&&x&&D.size&&x.size!==D.size)out.error='The ticket of '+_qcsckB(x.id)+' says size '+x.size+', not '+D.size+'.';
    seen[k]=1;if(!x&&t.length)out.lost.push(s);
    out.lines.push({k:k,id:x?x.id:s.slice(0,40),exp:x?x.exp:null});
  });
  const same=out.lines.length>0&&out.lines.every(function(l){return l.exp!==null;})&&total!==null&&out.lines.reduce(function(a,l){return a+l.exp;},0)===total;
  out.ticket=same;
  out.lines.forEach(function(l){l.qty=same?l.exp:out.lines.length===1&&total!==null?total:_qcsckWhole(D.per[l.k]);});
  out.extra=out.lines.filter(function(l){return l.exp!==null&&l.qty>l.exp;});
  if(out.error)return out;
  if(!D.size)out.error='Choose the size.';
  else if(!total)out.error='Type how many pieces you counted.';
  else if(!ids.length)out.error='Type the bundle numbers. A lot with none is refused.';
  else if(ids.length>60)out.error='A lot holds 60 bundles at most. Save it in two parts.';
  else{
    const miss=out.lines.filter(function(l){return!l.qty;});
    const sum=out.lines.reduce(function(a,l){return a+(l.qty||0);},0);
    if(miss.length)out.error='Type how many pieces are in '+miss.map(function(l){return _qcsckB(l.id);}).join(', ')+'.';
    else if(sum!==total)out.error='The bundles add up to '+sum+', but you typed '+_qcsckPcs(total)+'. Count again.';
  }
  const names=out.lost.map(_qcsckB).join(', '),why=D.why.trim();
  if(!out.error&&out.lost.length&&!D.lost)out.error=names+(out.lost.length===1?' is':' are')+' on no ticket of this PO. Check the number, or choose "Ticket lost".';
  if(!out.error&&out.lost.length&&why.length<QCF_REASON_MIN)out.error='Write why the ticket is missing, at least '+QCF_REASON_MIN+' characters.';
  if(!out.error&&out.extra.length){
    const no=_qcsckBoss()?_qcsckExtraWhy(D):_QCSCK_NO_EXTRA;
    if(no)out.error=out.extra.map(function(l){return _qcsckB(l.id)+': '+l.qty+' counted, the ticket says '+l.exp;}).join(', ')+'. '+no;
  }
  out.bundles=out.lines.map(function(l){return Object.assign({id:String(l.id),size:D.size,qty:l.qty},l.exp===null&&t.length?{noTicket:true,noTicketReason:why}:l.exp!==null&&l.qty>l.exp?{extra:true,extraReason:String(D.why2||'').trim()}:{});});
  return out;
}
// is this lot on the server, live, and what was typed?
function _qcsckLotCheck(po,op,sizes,bundles){return{kind:'lot',id:phQcLotId(po,op.now,op.rand),sizes:sizes,bundles:bundles.map(function(b){return{id:b.id,qty:b.qty};})};}
qcsCheck('lot',async function(d){
  const l=await qcsFresh('po_qc_lots',d.id),bun=function(a){return JSON.stringify((a||[]).map(function(b){return qcfBundleKey(b.id)+':'+b.qty;}).sort());};
  const siz=function(m){return JSON.stringify(Object.keys(m||{}).sort().map(function(k){return[k,m[k]];}));};
  if(!l)return{saved:false};
  if(l.status!=='live')return{saved:false,text:'This count was saved before and then voided. Press save again to count it as new.'};
  return siz(l.sizes)===siz(d.sizes)&&bun(l.bundles)===bun(d.bundles)?{saved:true}:{saved:false,text:'Another count is on file under this number. Look at "Lots saved on this PO", then press save again.'};
});
qcsCheck('start',async function(d){const p=await qcsFresh('pos',d.po);return{saved:!!p&&typeof p.qcStartedAt==='number'};});
qcsCheck('ask',async function(d){const p=await qcsFresh('pos',d.po),q=p&&p.qcAsk;return{saved:!!q&&q.at>=d.since-2000&&q.recv===d.recv&&q.want===d.want};});
function _qcsckBySize(id,d){
  const key='size:'+id,D=qcsDraft(key,function(){return{size:'',n:'',nos:'',per:{},lost:false,why:'',why2:''};}),old=qcfOldStyleLots(d.live).length>0;
  const cut=d.po.cutQty||d.po.sizes||{},sizes=_qcsckSizes(cut),per=qcsEl('div'),lbox=qcsEl('div'),xbox=qcsEl('div','',_qcsckBoss()?_qcsckExtraBox(D,'qcsck-sz-xwhy'):null);let lshown='';
  const lost=function(r){
    const names=r.lost.map(_qcsckB).join(', ');
    if(D.lostFor!==names){D.lostFor=names;D.lost=false;}   // another number: asked again
    const want=names+(names?D.lost:'');
    if(want===lshown)return;lshown=want;_qcsClear(lbox);
    if(!r.lost.length)return;
    lbox.appendChild(qcsAlert('warn',r.lost.map(_qcsckB).join(', ')+': on no ticket of this PO','Check the number first. Was the ticket really lost?'));
    lbox.appendChild(qcsSeg({label:'The ticket',value:D.lost,options:[{v:false,label:'I check the number'},{v:true,label:'Ticket lost',kind:'rw'}],on:function(v){D.lost=v;paint();}}));
    if(!D.lost)return;
    const i=qcsInput({value:D.why,max:120,placeholder:'for example: torn off in washing',on:function(v){D.why=v;}});i.id='qcsck-sz-why';
    lbox.appendChild(qcsField('Why is the ticket missing?',i,{req:true,hint:QCF_REASON_MIN+' or more characters.'}));
    lbox.appendChild(qcsEl('p','qcs-ro','Only the QC manager\'s PIN is accepted for this, on the QC Team station. A checker is refused: ask the QC manager to come and type it.'));
  };
  const paint=function(){
    const r=_qcsckBySizeRead(D,d.tickets.rows,d.live);_qcsClear(per);xbox.hidden=!r.extra.length;
    if(r.old)return;
    lost(r);
    if(!r.lines.length||r.ticket){if(r.ticket&&!r.error)per.appendChild(qcsEl('p','qcs-ro','As on the tickets: '+r.lines.map(function(l){return _qcsckB(l.id)+' '+l.exp;}).join(', ')+'.'));return;}
    if(r.lines.length===1)return;
    per.appendChild(qcsEl('p','qcs-ro','The total is not what the tickets say, or a bundle has no ticket. Type the pieces of each bundle.'));
    per.appendChild(qcsEl('div','qcs-pc-row',r.lines.map(function(l){
      const i=qcsInput({value:D.per[l.k],mode:'numeric',max:5,on:function(v){D.per[l.k]=v;xbox.hidden=!_qcsckBySizeRead(D,d.tickets.rows,d.live).extra.length;}});i.id='qcsck-per-'+l.k.replace(/[^\w-]/g,'_');
      return qcsField('Pieces in '+_qcsckB(l.id),i,l.exp!==null?{hint:'Ticket: '+l.exp}:null);
    })));
  };
  const n=qcsInput({value:D.n,mode:'numeric',max:5,on:function(v){D.n=v;paint();}}),nos=qcsInput({value:D.nos,placeholder:'for example B-14, B-15',on:function(v){D.nos=v;paint();}});
  n.id='qcsck-sz-n';nos.id='qcsck-sz-nos';
  const sel=qcsSelect({options:[{v:'',label:'Choose'}].concat(sizes.map(function(z){return{v:z,label:z};})),value:D.size,on:function(v){D.size=v;paint();}});sel.id='qcsck-sz-size';
  const b=qcsBtn('Save lot by size',{ur:'محفوظ کریں',big:true,kind:'outline',on:function(){
    const r=_qcsckBySizeRead(D,d.tickets.rows,d.live);
    if(r.error){_qcsckSay(b,key,r.error+' Nothing was saved.');return;}
    const z={};z[D.size]=r.total;const op=qcsOp(D,[z,r.bundles]);
    qcsSave({btn:b,key:key,label:'To save '+_qcsckPcs(r.total)+' of size '+D.size+' on '+id,
      check:_qcsckLotCheck(id,op,z,r.bundles),run:function(pin){return phQcAddLot(id,r.old?{sizes:z}:{sizes:z,bundles:r.bundles},{expectedRev:d.recon?d.recon.rev:0,now:op.now,rand:op.rand,pin:pin});},
      fail:function(x){if(x.gone)delete D.op;},done:function(){_qcsckDone(key);},toast:function(x){return x.already?'This lot was saved already. Nothing was added twice.':'Lot saved: '+_qcsckPcs(r.total)+' of size '+D.size+'.';}});
  }});
  paint();
  D.tally=D.tally||{};const pad=typeof qcvtPad==='function'?qcvtPad({sizes:sizes,store:D.tally,select:sel,input:n,key:key}):null;   // the tally pad only fills Size and Pieces
  if(old)return qcsCard({title:'Count the rest by size',body:[pad,
    qcsEl('div','qcs-pc-row',[qcsField('Size',sel),qcsField('Pieces',n)]),qcsSaveRow(b,key),
    qcsEl('p','qcs-ro','This PO was started without bundle numbers, so none are asked. Count only pieces that are not in a lot yet.')]});
  return qcsCard({title:'Lot typed by size: bundle numbers are still needed',body:[pad,
    qcsEl('div','qcs-pc-row',[qcsField('Size',sel),qcsField('Pieces',n),qcsField('Bundle numbers',nos,{req:true})]),lbox,per,xbox,qcsSaveRow(b,key),
    qcsEl('p','qcs-ro','Every lot has bundle numbers, also a lot typed by size. The save refuses a lot with none. The 8 checks are not saved this way: open the bundle for those.')]});
}
function _qcsckLots(d,closed){
  const now=_qcsNow();
  return qcsCard({title:'Lots saved on this PO',body:qcsTable([{k:'z',label:'Size'},{k:'n',label:'Pieces',num:1},{k:'b',label:'Bundle numbers'},{k:'w',label:'Who'},{k:'o',label:'',nolab:1}],d.live.slice().sort(function(a,b){return(b.at||0)-(a.at||0);}).map(function(l){
    return{z:Object.keys(l.sizes||{}).join(', '),n:l.total,b:(l.bundles||[]).map(function(x){return _qcsckB(x.id)+' ('+x.qty+')';}).join(', ')||'None',w:[l.byName||l.by,' ',qcsEl('span','qcs-ro',_qcdStamp(l.at))],
      o:!closed&&_qcdCanVoid(l,now)?qcsBtn('Void',{kind:'ghost',label:'Void the lot with '+(l.bundles||[]).map(function(x){return _qcsckB(x.id);}).join(', '),on:function(){_qcsckVoid(d,l);}}):null};
  }))});
}
function _qcsckAsk(id,d,wait){
  const q=phQcAsked(d.po),m=qcdCloseMath(d.rc),all=m&&m.recv===m.total,key='ask:'+id;
  const text=all?'All '+m.total+' pieces are in. Ask the QC manager, who closes the PO.':'If the lot ends short, you cannot close it. Ask the QC manager, who closes it with a reason and a cause.';
  const body=[qcsEl('p','',text)];
  if(!m)body.push(qcsAlert('warn','','The count could not be worked out, so nobody can be asked now.'));
  else if(q)body.push(qcsAlert('ok','The QC manager is asked','Asked on '+_qcdStamp(q.at)+' by '+(q.byName||q.by)+', at '+q.recv+' of '+q.want+' pieces. You have nothing more to do for the close. If you count more pieces, ask again.'));
  else{
    if(wait)body.push(qcsEl('p','qcs-ro',_qcsckBun(wait)+(wait===1?' is':' are')+' not counted yet. Ask only when no more will come.'));
    const b=qcsBtn('Ask the QC manager to close',{ur:'مینیجر کو بھیجیں',big:true,kind:all?'':'outline',on:function(){
      qcsSave({btn:b,key:key,label:'To ask the QC manager to close '+id+' at '+m.recv+' of '+m.total,check:{kind:'ask',po:id,recv:m.recv,want:m.total},run:function(pin){return phQcAsk(id,{recv:m.recv,want:m.total},{pin:pin});},
        toast:function(r){return r.already?'It was asked already.':'The QC manager is asked to close '+id+'.';}});
    }});
    body.push(qcsSaveRow(b,key));
  }
  return qcsCard({title:all?'Everything is counted':'Whole lot is short?',body:body});
}
// take a count back: the lot stays on file as void, and the bundle is counted again from zero
function _qcsckVoid(d,l,after){
  const id=d.po.id||d.po.fbKey,lot=l.id||l.fbKey,key='void:'+lot,names=(l.bundles||[]).map(function(x){return _qcsckB(x.id);});
  const why=qcsInput({max:200,placeholder:'for example: counted only part'});
  const b=qcsBtn('Void this count',{kind:'destructive',big:true,on:function(){
    const t=why.value.trim();
    if(t.length<PHQC_VOID_REASON_MIN){_qcsckSay(b,key,'Write why, at least '+PHQC_VOID_REASON_MIN+' characters. Nothing was changed.');why.focus();return;}
    const p=qcsPo(id);
    qcsSave({btn:b,key:key,label:'To void the count of '+(names.join(', ')||'this lot'),check:{kind:'voidlot',id:lot},run:function(pin){return phQcVoidLot(lot,t,{expectedRev:p.recon?p.recon.rev:undefined,pin:pin});},
      done:function(){dlg.close();if(after)after();},toast:'The count is void. Count again from zero.'});
  }});
  const note=qcsNameNote(qcsPo(id).po,'the void');
  const dlg=qcsDialog({title:'Void this count and recount',text:'The count stays on file as void, with the reason. The history keeps who did it. Nothing is topped up.',
    body:[names.length>1?qcsAlert('warn','This lot holds '+_qcsckBun(names.length),'All of them are taken back: '+names.join(', ')+'.'):null,qcsField('Why',why,{req:true}),note?qcsEl('p','qcs-ro',note):null,qcsSaveRow(b,key)],
    actions:[qcsBtn('Keep the count',{kind:'outline',on:function(){dlg.close();}})]});
  return dlg;
}
qcsRegister({id:'ck-recv',render:_qcsckRecv,draft:true});

/* ── ck-bundle ───────────────────────────────────────────────────────── */
function _qcsckBundle(host,arg){
  const m=/^(PO-\d{3,})(?:\/(.+))?$/.exec(arg||'');
  host.appendChild(qcsHead('Count a bundle','بنڈل کی گنتی','Count, answer the list, press save.'));
  const all=qcsData();
  if(!qcsDataGate(host,all))return;
  if(!m||!m[2]){
    const rows=[];
    all.rows.filter(_qcsckOpen).filter(function(r){return!m||r.id===m[1];}).sort(_qcsckByDue).forEach(function(r){
      const t=_qcsckTickets(r);if(!t.wait.length)return;
      rows.push({title:_qcsckName(r),text:_qcsckCountText(r,t),btn:qcsBtn('Count '+_qcsckB(t.wait[0].id),{big:true,on:function(){qcsGo('ck-bundle',r.id+'/'+t.wait[0].id);}})});
    });
    _qcsckPick(host,rows,['No bundle waits to be counted','Bundles without a ticket are typed by size on "Bundles in".']);
    return;
  }
  const id=m[1],d=qcsPo(id);
  if(!qcsDataGate(host,d))return;
  const back=function(kind){return qcsBtn('Back to bundles',{big:true,kind:kind||'outline',on:function(){qcsGo('ck-recv',id);}});};
  if(!d.rc.ok){host.appendChild(qcsUnreadAlert([{id:id}]));host.appendChild(qcsAct(back('')));return;}
  if(d.tickets.state!=='ok'){qcsDataGate(host,{state:d.tickets.state,error:d.tickets.error});return;}
  const k=qcfBundleKey(_qcsckTyped(m[2])),x=d.tickets.rows.filter(function(y){return qcfBundleKey(y.id)===k;})[0],g=_qcsckCounted(d.live)[k];
  const row=all.get(id);
  if(g){_qcsckBundleDone(host,id,d,x,g,row,back);return;}
  const old=qcfOldStyleLots(d.live);
  if(old.length){host.appendChild(_qcsckOldWhy(d,old));host.appendChild(qcsAct(back('')));return;}
  if(!x){host.appendChild(qcsAlert('warn','No ticket for '+_qcsckB(_qcsckTyped(m[2]))+' on '+id,'Check the number. If its ticket was lost, use "Lot typed by size" on the bundles page: the QC manager saves it with their PIN.'));host.appendChild(qcsAct(back('')));return;}
  if(!row||!_qcsckOpen(row)){host.appendChild(qcsAlert('warn','This bundle cannot be counted now',row&&row.group==='out'?row.where+'.':'The PO is closed or not at QC.'));host.appendChild(qcsAct(back('')));return;}
  if(!_qcsckStarted(d)){host.appendChild(qcsCard({title:_qcsckTitle(d),body:_qcsckStart(id)}));host.appendChild(qcsAct(back()));return;}
  host.appendChild(_qcsckBundleForm(id,d,x,back));
}
function _qcsckNext(id,d,cur){
  const w=_qcsckWaiting(d.tickets.rows,d.live).filter(function(y){return y.id!==cur;})[0],p=_qcsckSum(qcPendingBySize(d.po)),l=[];
  if(w)l.push(qcsBtn('Next bundle: '+_qcsckB(w.id),{ur:'اگلا بنڈل',big:true,on:function(){qcsGo('ck-bundle',id+'/'+w.id);}}));
  if(p)l.push(qcsBtn('Sort '+_qcsckPcs(p),{ur:'چھانٹی',big:true,kind:w?'outline':'',on:function(){qcsGo('ck-sort',id);}}));
  return l;
}
// can the QC manager type a PIN on this login? (the QC Team station)
function _qcsckBoss(){return qcsPeople().some(function(p){return p.role==='qc_manager';});}
// More pieces than the ticket says: the QC manager's PIN and a reason. id: of the reason box
function _qcsckExtraBox(D,id){
  const i=qcsInput({value:D.why2,max:120,placeholder:'for example: two more pieces were in the bag',on:function(v){D.why2=v;}});i.id=id;
  return[qcsField('Why are there more pieces than on the ticket?',i,{req:true,hint:QCF_REASON_MIN+' or more characters.'}),
    qcsEl('p','qcs-ro','Count once more first. Only the QC manager\'s PIN is accepted for extra pieces, on the QC Team station. A checker is refused: ask the QC manager to come and type it.')];
}
function _qcsckExtraWhy(D){return String(D.why2||'').trim().length<QCF_REASON_MIN?'Write why there are more pieces than on the ticket, at least '+QCF_REASON_MIN+' characters.':'';}
const _QCSCK_NO_EXTRA='More than the ticket is saved on the QC Team station only, with the QC manager\'s PIN. Count again. If it is right, ask the QC manager.';
// the next step of a short or missing bundle: the question to the QC manager is on the bundles page
function _qcsckAskBtn(id){return qcsBtn('Ask the QC manager',{ur:'مینیجر کو بھیجیں',big:true,kind:'secondary',on:function(){qcsGo('ck-recv',id);}});}
function _qcsckBundleDone(host,id,d,x,g,row,back){
  const l=g.lot,i=g.item,exp=x?x.exp:null,bad=exp!==null&&i.qty!==exp,dec=i.k!==undefined?qcfBundleCheckDecode(i):null,closed=!!row&&row.closed;
  const failed=dec&&dec.checks?QCF_BUNDLE_CHECKS.filter(function(c){return dec.checks[c.id]&&dec.checks[c.id].ok===false;}):[];
  const body=[qcsAlert(bad?'bad':'ok',bad?'Stopped: count wrong, '+i.qty+' of '+exp:'Counted: '+_qcsckPcs(i.qty),'By '+(l.byName||l.by)+' on '+_qcdStamp(l.at)+'.'+(bad?' It is saved as you counted it. Nobody is told yet: ask the QC manager, who decides about the missing pieces.':''))];
  if(dec)body.push(failed.length?qcsEl('p','',['Not OK: ',qcsEl('b','',failed.map(function(c){return c.label;}).join('. ')),'.']):qcsEl('p','','All 8 checks are OK.'));
  else body.push(qcsEl('p','qcs-ro','This bundle was typed by size, so it has no checks.'));
  if(i.xs===1)body.push(qcsEl('p','',['More than the ticket, recorded by the QC manager: ',qcsEl('b','',i.xr||''),'.']));
  const nx=_qcsckNext(id,d,x?x.id:'');
  if(bad&&!closed)nx.unshift(_qcsckAskBtn(id));
  nx.push(back(nx.length?'outline':''));
  body.push(qcsAct.apply(null,nx));
  host.appendChild(qcsCard({title:_qcsckB(i.id)+' · Size '+i.size+(exp!==null?' · Expected '+exp:' · No ticket'),body:body}));
  const c=[qcsEl('p','','A part count is voided and the bundle is counted again from zero. It is not topped up.')];
  if(closed)c.push(qcsEl('p','qcs-ro','The PO is closed, so its counts cannot change.'));
  else if(_qcdCanVoid(l,_qcsNow()))c.push(qcsAct(qcsBtn('Void this count and recount',{kind:'outline',big:true,on:function(){_qcsckVoid(d,l);}})));
  else{
    const boss=_qcsckBoss();
    c.push(qcsAlert('warn','Only the QC manager can void this one',(l.by===_qcsUser()?'It is more than 24 hours old.':'It was saved on another login ('+(l.byName||l.by)+').')+(boss?' Ask them to come and type their PIN here.':' Ask them to void it, on their own login or on the QC Team station.'),'lock'));
    if(boss&&qcsCanSave())c.push(qcsAct(qcsBtn('Void with the QC manager\'s PIN',{kind:'outline',big:true,on:function(){qcsmaVoidBundle(id,i.id,l);}})));
  }
  host.appendChild(qcsCard({title:'Counted only part of the bundle?',body:c}));
}
// The answer sheet of a draft. -> {error, n, sheet}: check 1 follows from the count and check 7 from the measurements, the other six are answered by hand
function _qcsckSheet(D,x){
  const n=_qcsckWhole(D.n),checks={},open=[],ms=D.ms.filter(function(r){return String(r.spec).trim()||String(r.act).trim();});
  if(n===null)return{error:'Type how many pieces you counted.'};
  if(n===0)return{error:'An empty bundle cannot be saved as a count. Tell the QC manager that the bundle is missing.'};
  if(n>x.exp){
    const no=_qcsckBoss()?_qcsckExtraWhy(D):_QCSCK_NO_EXTRA;
    if(no)return{error:'You counted '+n+', the ticket says '+x.exp+'. '+no};
  }
  let bad='';
  QCF_BUNDLE_CHECKS.forEach(function(c,i){
    const a=c.id==='count'?n===x.exp:c.id==='measured_pieces'?null:D.a[c.id];
    if(c.id==='measured_pieces'){
      const r=ms.map(function(y){const s=_qcsckInch(y.spec),t=_qcsckInch(y.act);return s&&t?{spec:s,actual:t,pass:qcfMeasureCheck(s,t).pass}:null;});
      if(!r.length){open.push(i+1);return;}
      if(r.indexOf(null)>-1){bad=bad||'Check 7: type both sizes in inches, for example 20.5, or remove the line.';return;}
      checks[c.id]={ok:r.every(function(y){return y.pass;}),measures:r.map(function(y){return{spec:y.spec,actual:y.actual};})};
    }else if(typeof a!=='boolean'){open.push(i+1);return;}
    else checks[c.id]={ok:a};
    if(!checks[c.id].ok){
      const t=String(D.note[c.id]||'').trim()||(c.id==='count'?'counted '+n+', the ticket says '+x.exp:'');
      if(t.length<QCF_REASON_MIN)bad=bad||'Check '+(i+1)+' is not OK: write what is wrong, at least '+QCF_REASON_MIN+' characters.';
      checks[c.id].note=t;
    }
  });
  if(open.length)return{error:'Answer check '+open.join(', ')+' before you save.'};
  if(bad)return{error:bad};
  const failed=QCF_CHECK_IDS.filter(function(c){return!checks[c].ok;}),sheet={bundle:String(x.id),checks:checks};
  if(failed.length||D.doubt){
    const f=qcfFaultNormalize(_qcsckAutoFault(D,failed));
    if(!f.ok)return{error:'Choose the fault type'+(D.fault&&D.fault.type==='other'?' and write what it was.':'.'),fault:true};
    sheet.fault=f.value;
  }
  if(D.doubt)sheet.doubt=true;
  return{error:'',n:n,sheet:sheet,failed:failed};
}
function _qcsckAutoFault(D,failed){return D.fault!==null?D.fault:failed.length===1?failed[0]:'';}   // one failed check names its own fault until the person picks another
function _qcsckFailedNow(D,x){
  const n=_qcsckWhole(D.n),l=[];
  QCF_CHECK_IDS.forEach(function(c){
    if(c==='count'?n!==null&&n!==x.exp:c==='measured_pieces'?D.ms.some(function(r){const s=_qcsckInch(r.spec),t=_qcsckInch(r.act);return s&&t&&!qcfMeasureCheck(s,t).pass;}):D.a[c]===false)l.push(c);
  });
  return l;
}
function _qcsckBundleForm(id,d,x,back){
  const key='bundle:'+id+'/'+x.id,D=qcsDraft(key,function(){return{n:'',a:{},note:{},ms:[{spec:'',act:''}],fault:null,doubt:false,why2:''};});
  const askRow=qcsAct(_qcsckAskBtn(id));
  const sayN=qcsEl('p','qcs-ro'),fbox=qcsEl('div'),notes={},resC=qcsEl('div'),resM=qcsEl('div');
  let shown='';
  const xbox=qcsEl('div','',_qcsckBoss()?_qcsckExtraBox(D,'qcsck-xwhy'):null);
  const faults=function(){
    const f=_qcsckFailedNow(D,x),want=f.length||D.doubt?'y'+(D.fault!==null?'':f.join()):'';
    if(want===shown)return;shown=want;_qcsClear(fbox);
    if(!want)return;
    const auto=_qcsckAutoFault(D,f);
    fbox.appendChild(qcsFaultPicker({value:auto,on:function(raw){D.fault=raw;shown='y';}}).el);
  };
  const sync=function(){
    const n=_qcsckWhole(D.n),f=_qcsckFailedNow(D,x);
    _qcsClear(resC);_qcsClear(resM);
    sayN.textContent=n===null?'Type what you counted. It is not filled in for you.':n===x.exp?'Same as the ticket.':n>x.exp?'More than the ticket ('+x.exp+'). '+(_qcsckBoss()?'Count again. If it is right, the QC manager saves it with a reason.':_QCSCK_NO_EXTRA):n===0?'An empty bundle cannot be saved, and nobody is told. Ask the QC manager.':
      (x.exp-n)+' less than the ticket. Counted only part of it? Finish counting first. If '+n+' is all there is, save it, then ask the QC manager: this screen rings nobody.';
    askRow.hidden=n!==0;xbox.hidden=n===null||n<=x.exp;
    sayN.className=n===null||n===x.exp?'qcs-ro':'qcs-err';
    resC.appendChild(n===null?qcsBadge('mute','Type the count first'):n===x.exp?qcsBadge('ok','OK'):qcsBadge('bad','Not OK'));
    const any=D.ms.some(function(r){return _qcsckInch(r.spec)&&_qcsckInch(r.act);});
    resM.appendChild(!any?qcsBadge('mute','Measure a piece below'):f.indexOf('measured_pieces')>-1?qcsBadge('bad','Not OK'):qcsBadge('ok','OK'));
    Object.keys(notes).forEach(function(c){notes[c].hidden=f.indexOf(c)<0;});
    faults();
  };
  const step=qcsStepper({value:D.n,label:'Counted pieces',on:function(s){D.n=s;sync();}});step.input.id='qcsck-n';step.input.placeholder='';
  const list=QCF_BUNDLE_CHECKS.map(function(c,i){
    const inp=qcsInput({value:D.note[c.id],max:160,placeholder:c.id==='count'?'for example: one piece missing':'What is wrong?',on:function(v){D.note[c.id]=v;}});inp.id='qcsck-note-'+c.id;
    const nb=notes[c.id]=qcsEl('div','',qcsField('What is wrong',inp,c.id==='count'?{hint:'Empty: the two numbers are saved as the note.'}:{req:true}));
    const ctl=c.id==='count'?resC:c.id==='measured_pieces'?resM:qcsSeg({label:'Check '+(i+1),value:D.a[c.id],options:[{v:true,label:'OK',kind:'pass'},{v:false,label:'Not OK',kind:'bst'}],on:function(v){D.a[c.id]=v;sync();}});
    return qcsEl('div','qcs-sortrow',[qcsEl('div','qcs-h',[qcsEl('b','',(i+1)+'. '+(c.id==='measured_pieces'?'Measured pieces against the size chart':c.label)),ctl]),c.id==='measured_pieces'?qcsEl('span','qcs-ro','1 inch allowed, over or under. Measure a few pieces.'):null,nb]);
  });
  const mbox=qcsEl('div','qcs-lst');
  const meas=function(){
    _qcsClear(mbox);
    D.ms.forEach(function(r,i){
      const res=qcsEl('div','qcs-field'),show=function(){
        _qcsClear(res);const s=_qcsckInch(r.spec),t=_qcsckInch(r.act),q=s&&t?qcfMeasureCheck(s,t):null;
        res.appendChild(qcsEl('div','qcs-lbl','Result'));res.appendChild(q?qcsBadge(q.pass?'ok':'bad',q.pass?'Inside 1 inch':q.reason):qcsEl('span','qcs-ro','Type both sizes.'));
      };
      const a=qcsInput({value:r.spec,mode:'decimal',max:6,on:function(v){r.spec=v;show();sync();}}),b=qcsInput({value:r.act,mode:'decimal',max:6,on:function(v){r.act=v;show();sync();}});
      a.id='qcsck-ms-'+i;b.id='qcsck-ma-'+i;show();
      mbox.appendChild(qcsEl('div','qcs-pc-row',[qcsField('Chart size (inches)',a),qcsField('Measured (inches)',b),res,D.ms.length>1?qcsBtn('Remove',{kind:'ghost',label:'Remove measurement '+(i+1),on:function(){D.ms.splice(i,1);meas();sync();}}):null]));
    });
    if(D.ms.length<20)mbox.appendChild(qcsAct(qcsBtn('Measure another',{kind:'outline',icon:'plus',on:function(){D.ms.push({spec:'',act:''});meas();}})));
  };
  const doubt=qcsSeg({label:'In doubt',value:D.doubt,options:[{v:false,label:'No'},{v:true,label:'In doubt',kind:'rw'}],on:function(v){D.doubt=v;sync();}});
  const b=qcsBtn('Save bundle',{ur:'محفوظ کریں',big:true,on:function(){
    const r=_qcsckSheet(D,x);
    if(r.error){_qcsckSay(b,key,r.error+' Nothing was saved.');return;}
    const z={},bs=[Object.assign({id:String(x.id),size:x.size,qty:r.n},r.n>x.exp?{extra:true,extraReason:D.why2.trim()}:{})];z[x.size]=r.n;const op=qcsOp(D,[z,bs,r.sheet]);
    qcsSave({btn:b,key:key,label:'To save '+_qcsckB(x.id)+' of '+id+': '+_qcsckPcs(r.n),
      check:_qcsckLotCheck(id,op,z,bs),run:function(pin){return phQcAddLot(id,{sizes:z,bundles:bs},{expectedRev:d.recon?d.recon.rev:0,now:op.now,rand:op.rand,pin:pin,checks:[r.sheet]});},
      fail:function(a){if(a.gone)delete D.op;},
      done:function(){_qcsckDone(key);},
      toast:function(a){return a.already?_qcsckB(x.id)+' was saved already. Nothing was added twice.':_qcsckB(x.id)+' saved: '+r.n+' of '+x.exp+'.';}});
  }});
  // a short or empty count that was typed and not saved: nobody knows about it
  const leave=function(){
    const n=_qcsckWhole(D.n),go=function(){if(_qcs.dlg)_qcs.dlg.close();qcsGo('ck-recv',id);};
    if(n===null||n>=x.exp){go();return;}
    qcsDialog({title:_qcsckB(x.id)+' is not saved',text:'You typed '+n+' of '+x.exp+'. Nobody is told that it is '+(n?'short':'missing')+'. '+(n?'Save the count, or ask':'Ask')+' the QC manager.',
      actions:[qcsBtn('Stay here',{big:true,on:function(){_qcs.dlg.close();}}),qcsBtn('Ask the QC manager',{big:true,kind:'secondary',on:go}),qcsBtn('Leave',{big:true,kind:'outline',on:go})]});
  };
  meas();sync();
  return qcsCard({title:_qcsckB(x.id)+' · Size '+x.size+' · Expected '+x.exp,desc:_qcsckTitle(d),body:[
    sayN,askRow,step.el,xbox,qcsEl('div','qcs-lst',list),
    qcsEl('div','',[qcsEl('div','qcs-card-t','Measure a piece'),mbox]),
    qcsEl('div','qcs-h qcs-act',[qcsEl('span','','Not sure about this bundle?'),doubt]),fbox,
    qcsEl('div','',[qcsEl('div','qcs-card-t',['A piece has a fault ',qcsUr('خرابی')]),qcsEl('p','qcs-ro','Put that piece aside. After this save press Sort: there the piece goes to rework, or to B-stock if it cannot be fixed. The rest of the bundle carries on.')]),
    qcsSaveRow(b,key),qcsAct(qcsBtn('Back to bundles',{big:true,kind:'outline',on:leave}),typeof qcvsClearButton==='function'?qcvsClearButton(d.po,d.tickets.state==='ok'?d.tickets.rows:[]):null),
    qcsEl('p','qcs-ro','Saving opens the PIN box. Your name is recorded on the count.')]});
}
qcsRegister({id:'ck-bundle',render:_qcsckBundle,draft:true});

// Was THIS press saved? The press id (made and kept in the tab's storage before the write, see _qcsckSortSave) names its rows: QCD-<now>-<rnd>, and the next size of the same press has the
// next rnd (_qcSortRnd in js/production.js). Person + size + pieces + time is NOT used: another tab, or another person on a login without a PIN, could have saved the same numbers, and
// taking that for this press would drop this one. A press with no stored id (a marker made before this rule) is not guessed: the person is shown their own sorts of that size and decides.
qcsCheck('sort',async function(d){
  const po=await qcsFresh('pos',d.po),rows=po&&po.qcDispositions||[],want=d.sizes||(d.size?{[d.size]:{buckets:d.buckets}}:{}),zs=Object.keys(want).sort();
  const liveRow=function(r){return r&&!r.voidOf&&!rows.some(function(v){return v&&v.voidOf===r.dispId;});};
  if(d.op&&/^\d{13}$/.test(String(d.op.now))&&/^[A-Za-z0-9]{4}$/.test(String(d.op.rnd))){
    return{saved:zs.length>0&&zs.every(function(z,i){
      const id='QCD-'+d.op.now+'-'+_qcSortRnd(String(d.op.rnd),i),by={};
      rows.forEach(function(r){if(r&&r.dispId===id&&r.size===z&&liveRow(r))by[r.kind]=r.qty;});
      return Object.keys(by).length>0&&QC_BUCKETS.every(function(b){return(by[b.key]||0)===((want[z].buckets||{})[b.key]||0);});
    })};
  }
  const mine=rows.filter(function(r){return r&&/^QCD-\d{13}-/.test(String(r.dispId))&&zs.indexOf(r.size)>-1&&(r.emp||'')===d.emp&&liveRow(r);}).slice(-6);
  const list=mine.map(function(r){return'size '+r.size+', '+r.qty+' '+r.kind+(r.at||r.ts?' at '+_qcdStamp(r.at||Date.parse(r.ts)):'');}).join('; ');
  return{saved:false,text:'This save has no number, so it cannot be looked up. Your sorts of size '+zs.join(', ')+' on file: '+(list||'none')+'. If your sort is among them, do not save it again. If it is not, press the save button again.'};
});

/* ── ck-sort ─────────────────────────────────────────────────────────── */
const _QCSCK_RW=Object.freeze([{v:'rafu',label:'Rafu'},{v:'washing',label:'Washing'},{v:'alteration',label:'Alteration'}]);
function _qcsckSort(host,arg){
  host.appendChild(qcsHead('Sort','چھانٹی','Passed, rework or B-stock. Every rework and B-stock group carries its fault type.'));
  const all=qcsData();
  if(!qcsDataGate(host,all))return;
  if(!arg){
    _qcsckPick(host,all.rows.slice().sort(_qcsckByDue).map(function(r){return{r:r,n:_qcsckSum(qcPendingBySize(r.po))};}).filter(function(j){return j.n>0;}).map(function(j){
      return{title:_qcsckName(j.r),text:_qcsckPcs(j.n)+' counted, ready to sort. '+qcsDueText(j.r.due),btn:qcsBtn('Sort',{ur:'چھانٹی',big:true,label:'Sort '+j.r.id,on:function(){qcsGo('ck-sort',j.r.id);}})};
    }),['Nothing to sort','Count a bundle first. Its pieces show here after the save.']);
    return;
  }
  const d=qcsPo(arg);
  if(!qcsDataGate(host,d))return;
  const pend=qcPendingBySize(d.po),sizes=_qcsckSizes(pend),n=_qcsckSum(pend),rw=_qcsckSum(qcInReworkBySize(d.po));
  const head=qcsCard({title:_qcsckTitle(d)+' · '+_qcsckPcs(n)+' to sort',desc:'Each group of pieces goes one way. For rework or B-stock, pick the fault type. Choose Other and write what it was. Each size is saved on its own.'});
  host.appendChild(head);
  if(!sizes.length)head.appendChild(qcsEmpty('Every counted piece is sorted','Count more bundles, or go on with the rework.'));
  sizes.forEach(function(z){host.appendChild(_qcsckSortSize(arg,z,pend[z]));});
  if(sizes.length>1)host.appendChild(_qcsckSortAll(arg,sizes,pend));
  const more=all.rows.filter(function(r){return r.id!==arg&&_qcsckSum(qcPendingBySize(r.po))>0;}),l=[];
  if(!sizes.length&&rw)l.push(qcsBtn('Rework: '+_qcsckPcs(rw),{ur:'دوبارہ کام',big:true,on:function(){qcsGo('ck-rework',arg);}}));
  const row=all.get(arg);
  if(row&&_qcsckNeeds(row).count)l.push(qcsBtn('Count more bundles',{ur:'بنڈل گنیں',big:true,kind:sizes.length||l.length?'outline':'',on:function(){qcsGo('ck-recv',arg);}}));
  if(more.length)l.push(qcsBtn('Sort another PO',{big:true,kind:'outline',on:function(){qcsGo('ck-sort');}}));
  l.push(qcsBtn('Back to your work',{big:true,kind:'outline',on:function(){qcsGo('ck-home');}}));
  host.appendChild(qcsAct.apply(null,l));
}
// What the groups of one size say. The first group is the rest: it holds what the others leave. -> {rest, buckets, fault, total, error}
function _qcsckSortRead(D,pend){
  const o={rest:pend,buckets:{},fault:{},total:0,error:''},no=function(m){o.error=o.error||m;};
  D.g.slice(1).forEach(function(g){const q=_qcsckWhole(g.n);if(q)o.rest-=q;else no('Type how many pieces are in every group, or remove the group.');});
  if(o.rest<0)no('The groups hold '+_qcsckPcs(pend-o.rest)+', but '+pend+' wait to be sorted.');
  D.g.forEach(function(g,i){
    const q=i?_qcsckWhole(g.n)||0:o.rest;
    if(q<=0)return;
    if(!g.to){if(i)no('Say where each group goes: Passed, Rework or B-stock.');return;}   // the rest may wait: nothing chosen on it means it stays unsorted
    const k=g.to==='rework'?g.kind:g.to;
    if(!k){no('Choose the rework kind: Rafu, Washing or Alteration.');return;}
    if(k!=='passed'){
      const f=qcfFaultNormalize(g.fault||'');
      if(!f.ok){no(g.fault&&g.fault.type==='other'?'Write what the fault was ('+QCF_FAULT_TEXT_MIN+' to '+QCF_FAULT_TEXT_MAX+' characters).':'Choose the fault type of every rework and B-stock group.');return;}
      if(o.fault[k]&&JSON.stringify(o.fault[k])!==JSON.stringify(f.value)){no('Two groups go the same way with different faults. Save one of them first, then the other.');return;}
      o.fault[k]=f.value;
    }
    o.buckets[k]=(o.buckets[k]||0)+q;o.total+=q;
  });
  if(!o.total)no('Choose Passed, Rework or B-stock first.');
  return o;
}
function _qcsckSortSize(id,z,pend){
  const key='sort:'+id+':'+z,D=qcsDraft(key,function(){return{g:[{n:'',to:'',kind:'',fault:null}],pend:pend};});
  const moved=D.pend!==pend&&D.g.some(function(g){return g.to||g.n;})?D.pend:0;   // more or fewer pieces wait than when these choices were made
  if(D.pend!==pend){D.g=[{n:'',to:'',kind:'',fault:null}];D.pend=pend;if(moved)D.was=moved;}
  const box=qcsEl('div'),sum=qcsEl('div','qcs-step');let rest=null;
  const tell=function(){
    const r=_qcsckSortRead(D,pend),b=r.buckets;
    if(rest)rest.textContent='Size '+z+' · '+(r.rest<0?'too many pieces in the groups':_qcsckPcs(r.rest));
    _qcsClear(sum);
    [['Passed',b.passed],['Rework',(b.rafu||0)+(b.washing||0)+(b.alteration||0)],['B-stock',b.bstock],['Left for later',pend-r.total]].forEach(function(x){sum.appendChild(qcsEl('span','',[x[0]+' ',qcsEl('b','',String(Math.max(0,x[1]||0)))]));});
  };
  const paint=function(){
    _qcsClear(box);
    D.g.forEach(function(g,i){
      const t=qcsEl('b'),more=qcsEl('div','qcs-two2');let head=t;
      if(!i)rest=t;
      else{const q=qcsInput({value:g.n,mode:'numeric',max:5,on:function(v){g.n=v;tell();}});q.id='qcsck-g-'+z+'-'+i;head=qcsField('Size '+z+' · pieces in this group',q);}
      const extra=function(){
        _qcsClear(more);more.hidden=g.to!=='rework'&&g.to!=='bstock';
        if(more.hidden)return;
        more.appendChild(qcsFaultPicker({value:g.fault,on:function(raw){g.fault=raw||null;tell();}}).el);
        if(g.to==='rework')more.appendChild(qcsField('Rework kind',qcsSelect({options:[{v:'',label:'Choose the kind'}].concat(_QCSCK_RW),value:g.kind,on:function(v){g.kind=v;tell();}})));
      };
      const seg=qcsSeg({label:'Where this group of size '+z+' goes',value:g.to,options:[{v:'passed',label:'Passed',kind:'pass'},{v:'rework',label:'Rework',kind:'rw'},{v:'bstock',label:'B-stock',kind:'bst'}],on:function(v){g.to=v;extra();tell();}});
      extra();
      box.appendChild(qcsEl('div','qcs-sortrow',[qcsEl('div','qcs-h',[head,seg]),more,i?qcsAct(qcsBtn('Remove this group',{kind:'ghost',on:function(){D.g.splice(i,1);paint();}})):null]));
    });
    tell();
  };
  paint();
  const b=qcsBtn('Save sort · size '+z,{ur:'محفوظ کریں',big:true,on:function(){
    const r=_qcsckSortRead(D,pend);
    if(r.error){_qcsckSay(b,key,r.error+' Nothing was saved.');return;}
    const op=qcsOp(D,{b:r.buckets,f:r.fault}),press={now:op.now,rnd:op.rand};   // the id of this press, new when the numbers change; it goes into the marker BEFORE the write (check.op)
    qcsSave({btn:b,key:key,label:'To sort '+_qcsckPcs(r.total)+' of size '+z+' on '+id,
      check:{kind:'sort',po:id,size:z,buckets:r.buckets,op:press},
      run:function(pin){return qcsMute(function(){return window.qcRecord(id,{size:z,buckets:r.buckets,fault:r.fault,pin:pin,press:press});});},
      done:function(){_qcsckDone(key);},toast:function(x){return x.already?'Size '+z+' was sorted already: '+_qcsckPcs(r.total)+'. Nothing was added twice.':'Size '+z+' sorted: '+_qcsckPcs(r.total)+'.';}});
  }});
  return qcsEl('div','qcs-card',[D.was?qcsAlert('warn','Choose again: '+pend+' wait now, not '+D.was,'The pieces of this size changed while you were choosing, so the choices are cleared.'):null,box,pend>1?qcsAct(qcsBtn('Some pieces go another way',{kind:'outline',icon:'plus',label:'Some pieces of size '+z+' go another way',on:function(){D.g.push({n:'',to:'',kind:'',fault:null});paint();}})):null,sum,qcsSaveRow(b,key)]);
}
// ALL SIZES AT ONCE: every size that has a choice above is saved by ONE call of qcRecord: one PIN, one press id, one transaction (every size or none). A size with no choice stays for later.
function _qcsckSortAll(id,sizes,pend){
  const key='sortall:'+id,DA=qcsDraft(key,function(){return{};});
  const b=qcsBtn('Save all sizes',{ur:'سب سائز محفوظ کریں',big:true,kind:'secondary',on:function(){
    const pick={},n={};let total=0,err='';
    sizes.forEach(function(z){
      const D=qcsDraft('sort:'+id+':'+z,function(){return{g:[{n:'',to:'',kind:'',fault:null}],pend:pend[z]};});
      if(D.g.length===1&&!D.g[0].to)return;   // no choice on this size: it waits
      const r=_qcsckSortRead(D,pend[z]);
      if(r.error){err=err||'Size '+z+': '+r.error;return;}
      pick[z]={buckets:r.buckets,fault:r.fault};n[z]=r.total;total+=r.total;
    });
    if(err){_qcsckSay(b,key,err+' Nothing was saved.');return;}
    const zs=Object.keys(pick);
    if(!zs.length){_qcsckSay(b,key,'Choose Passed, Rework or B-stock for at least one size first. Nothing was saved.');return;}
    const op=qcsOp(DA,pick),press={now:op.now,rnd:op.rand};   // one id for the whole press, kept in the tab's storage before the write
    qcsSave({btn:b,key:key,label:'To sort '+_qcsckPcs(total)+' of '+zs.length+' size'+(zs.length>1?'s':'')+' on '+id,
      check:{kind:'sort',po:id,sizes:pick,op:press},
      run:function(pin){return qcsMute(function(){return window.qcRecord(id,{sizes:pick,pin:pin,press:press});});},
      done:function(){zs.forEach(function(z){_qcsckDone('sort:'+id+':'+z);});_qcsckDone(key);},
      toast:function(x){const l=zs.slice().sort().join(', ');return x.already?'Sizes '+l+' were sorted already: '+_qcsckPcs(total)+'. Nothing was added twice.':(zs.length>1?'Sizes ':'Size ')+l+' sorted: '+_qcsckPcs(total)+'.';}});
  }});
  return qcsEl('div','qcs-card',[qcsEl('p','qcs-ro','One PIN for every size that has a choice above. If one size is refused, none of them is saved. A size with no choice waits.'),qcsSaveRow(b,key)]);
}
qcsRegister({id:'ck-sort',render:_qcsckSort,draft:true});

/* ── ck-rework ───────────────────────────────────────────────────────── */
// what is in rework on one PO: [{size, from, open, faults:'2 Stitching, 1 Shade'}]
function _qcsckRwItems(po){
  const cap=qcInReworkBySize(po),rows={},out=[];
  (po.qcDispositions||[]).forEach(function(e){if(e&&e.id)rows[e.id]=e;});
  _qcsckSizes(cap).forEach(function(z){
    const gs=_qcReworkGroups(po,z);
    _QCSCK_RW.forEach(function(k){
      const mine=gs.filter(function(g){return g.from===k.v&&g.openTagged>0;}),n=Math.min(cap[z],mine.reduce(function(a,g){return a+g.openTagged;},0));
      if(n>0)out.push({size:z,from:k.v,kind:k.label,open:n,faults:mine.map(function(g){const r=rows[g.id]||{};return g.openTagged+' '+(r.fault?_qcsckFault(r.fault,r.faultText):'no fault written');}).join(', ')});
    });
  });
  return out;
}
function _qcsckRework(host,arg){
  host.appendChild(qcsHead('Rework','دوبارہ کام','The rework worker has no login. You record the result: fixed or failed.'));
  const all=qcsData();
  if(!qcsDataGate(host,all))return;
  const open=all.rows.filter(function(r){return _qcsckSum(qcInReworkBySize(r.po))>0;}).sort(_qcsckByDue);
  const past=all.rows.filter(function(r){return open.indexOf(r)<0&&(r.po.qcDispositions||[]).some(function(e){return e&&/^rework_to_/.test(e.kind);});}).sort(_qcsckByDue);
  const pick=function(r){const n=_qcsckSum(qcInReworkBySize(r.po));return{title:_qcsckName(r),text:n?_qcsckPcs(n)+' in rework, waiting for your fixed or failed. '+qcsDueText(r.due):'Nothing in rework. The log is kept.',
    btn:qcsBtn(n?'Rework':'See the log',{ur:n?'دوبارہ کام':'',big:true,kind:n?'':'outline',label:(n?'Rework ':'See the log of ')+r.id,on:function(){qcsGo('ck-rework',r.id);}})};};
  if(!arg){_qcsckPick(host,open.concat(past).map(pick),['Nothing in rework','Good. New rework shows here after a sort.']);return;}
  const d=qcsPo(arg);
  if(!qcsDataGate(host,d))return;
  const items=_qcsckRwItems(d.po),sum=items.reduce(function(a,i){return a+i.open;},0),cap=_qcsckSum(qcInReworkBySize(d.po));
  host.appendChild(qcsCard({title:_qcsckTitle(d),desc:sum?_qcsckPcs(sum)+' in rework.':null,body:items.length?items.map(function(i){return _qcsckRwRow(arg,i);}):qcsEmpty('Nothing in rework','Good. New rework shows here after a sort.')}));
  if(cap>sum)host.appendChild(qcsAlert('warn',_qcsckPcs(cap-sum)+' cannot be traced to a sort','They were sent to rework in an older way. Ask the QC manager.'));
  host.appendChild(_qcsckRwLog(arg));
  host.appendChild(qcsEl('p','qcs-ro','Fixed and failed are saved one after the other, one button each.'));
  const l=[];
  if(!items.length&&open.length)l.push(qcsBtn('Next: '+open[0].id,{ur:'دوبارہ کام',big:true,on:function(){qcsGo('ck-rework',open[0].id);}}));
  if(open.length+past.length>1)l.push(qcsBtn('All POs with rework',{big:true,kind:'outline',on:function(){qcsGo('ck-rework');}}));
  l.push(qcsBtn('Back to your work',{big:true,kind:'outline',on:function(){qcsGo('ck-home');}}));
  host.appendChild(qcsAct.apply(null,l));
}
qcsCheck('rework',async function(d){
  const po=await qcsFresh('pos',d.po),all=po&&po.qcDispositions||[],rows=all.filter(function(r){return r&&r.dispId===d.op;}),sum=function(k){return rows.filter(function(r){return r.kind===k;}).reduce(function(a,r){return a+_qcsckNum(r.qty);},0);};
  if(!rows.length)return{saved:false};
  if(all.some(function(r){return r&&r.voidOf===d.op;}))return{saved:false,text:'This result was saved before and then undone. Press the button again to save it as new.'};
  return sum('rework_to_barcode')===d.fixed&&sum('rework_to_bstock')===d.failed?{saved:true}:{saved:false,text:'Another result is on file under this number. Look at the log, then press the button again.'};
});
function _qcsckRwRow(id,it){
  const base='rw:'+id+':'+it.size+':'+it.from,D=qcsDraft(base,function(){return{n:it.open===1?'1':''};});
  const q=qcsInput({value:D.n,mode:'numeric',max:5,on:function(v){D.n=v;}});q.id='qcsck-rw-'+it.size+'-'+it.from;
  const key=base;
  const count=function(b){
    const n=_qcsckWhole(D.n);
    if(!n||n>it.open){_qcsckSay(b,key,(!n?'Type how many pieces.':'Only '+_qcsckPcs(it.open)+' of this kind '+(it.open===1?'is':'are')+' in rework.')+' Nothing was saved.');if(q.focus)q.focus();return 0;}
    return n;
  };
  const save=function(btn,k,n,o,done){
    const want=Object.assign({size:it.size,from:it.from,fixed:0,failed:0},o),op=qcsOp(D,want),opts=Object.assign(want,{opId:'RWR-'+op.now+'-'+op.rand});
    return qcsSave({btn:btn,key:k,lock:base,label:'To save '+n+' '+(opts.fixed?'fixed':'failed')+' of size '+it.size+' on '+id,
      check:{kind:'rework',po:id,op:opts.opId,fixed:opts.fixed,failed:opts.failed},
      run:function(pin){return qcsMute(function(){return window.qcResolveRework(id,null,Object.assign({pin:pin},opts));});},
      fail:function(r){if(r.gone)delete D.op;},
      done:function(){_qcsckDone(base);if(done)done();},
      toast:function(r){return r.already?'That result was saved already. Nothing was added twice.':n+' of size '+it.size+(opts.fixed?' fixed.':' failed, now B-stock.');}});
  };
  const ok=qcsBtn('Fixed',{ur:'ٹھیک ہو گیا',big:true,label:'Fixed, size '+it.size+' '+it.kind,on:function(){const n=count(ok);if(n)save(ok,key,n,{fixed:n});}});
  const no=qcsBtn('Failed',{ur:'ناکام',big:true,kind:'destructive',label:'Failed, size '+it.size+' '+it.kind,on:function(){
    const n=count(ok);if(!n)return;
    if(!_qcsUnsure(base))_qcsckSay(ok,key,'');
    const p=qcsFaultPicker({}),k2=key+':failed';
    const b=qcsBtn('Save '+n+' as failed',{kind:'destructive',big:true,on:function(){if(!p.check()){p.focus();return;}save(b,k2,n,{failed:n,fault:p.value()},function(){dlg.close();});}});
    const dlg=qcsDialog({title:_qcsckPcs(n)+' failed rework',ur:'ناکام',text:id+' · size '+it.size+' · '+it.kind+'. A piece that fails rework becomes B-stock.',body:[p.el,qcsSaveRow(b,k2,base)],actions:[qcsBtn('Cancel',{kind:'outline',on:function(){dlg.close();}})]});
  }});
  const two=[ok,no],row=qcsSaveRow(two,key);ok._qcsSlot=two._qcsSlot;   // both buttons share one place for a refusal
  return qcsEl('div','qcs-sortrow',[qcsEl('div','qcs-h',[qcsEl('b','','Size '+it.size+' · '+_qcsckPcs(it.open)+' · '+it.kind),qcsEl('span','qcs-ro',it.faults)]),
    qcsEl('div','qcs-pc-row',[qcsField('How many pieces',q,{hint:'Of '+it.open+' in rework.'}),it.open>1?qcsBtn('All '+it.open,{kind:'outline',label:'All '+it.open+' of size '+it.size+' '+it.kind,on:function(){D.n=String(it.open);q.value=D.n;}}):null]),row]);
}
function _qcsckRwLog(id){
  const e=qcsEntries(id),now=_qcsNow();let body;
  if(e.state==='loading')body=qcsEl('p','qcs-ro','Reading the log…');
  else if(e.state==='error')body=qcsAlert('bad','Not read',e.error);
  else{
    const undo={};e.rows.forEach(function(x){if(x.type==='rework_undo')undo[x.undoes]=x;});
    const rows=e.rows.filter(function(x){return x.type==='rework'||x.type==='rework_undo';}).reverse().map(function(x){
      const u=x.type==='rework_undo',was=undo[x.id],src=u?e.rows.filter(function(y){return y.id===x.undoes;})[0]:x;
      const f=src&&src.fault?(src.fault==='other'&&/other: /.test(src.note||'')?_qcsckFault('other',String(src.note).replace(/^.*?other: /,'').replace(/\s*(\u00b7.*|\[emp .*)$/,'')):_qcsckFault(src.fault)):'';
      const t='Size '+((src&&src.size)||'?')+' · '+_qcsckPcs(x.total)+(f?' · '+f:'');
      const why=u||was||_qcsckUndoWhy(x,now);
      return{w:_qcdStamp(x.at),p:u||was?qcsEl('del','',t):t,r:u?'Undone: '+(x.reason||''):(x.outcome==='fixed'?'Fixed':'Failed, became B-stock')+(was?' (undone)':''),b:x.byName||x.by,
        o:why?typeof why==='string'?qcsEl('span','qcs-ro',why):null:qcsBtn('Undo',{kind:'outline',label:'Undo '+t,on:function(){_qcsckUndo(id,x,t);}})};
    });
    body=qcsTable([{k:'w',label:'When'},{k:'p',label:'Pieces'},{k:'r',label:'Result'},{k:'b',label:'Who'},{k:'o',label:'',nolab:1}],rows,{empty:'No result recorded on this PO yet.'});
  }
  return qcsCard({title:'Rework log',body:[body,qcsEl('p','qcs-ro','A piece that fails rework becomes B-stock. Undo keeps the history and shows who and when.')]});
}
function _qcsckUndoWhy(x,now){
  if(!qcsCanSave())return'Look only';
  const w=qcwVoidWho(x,_qcsUser(),now,false);   // false: an undo is not opened to the QC manager, as qcUndoRework has it
  return w?'Ask the Operations Manager or an owner to undo it':'';
}
function _qcsckUndo(id,x,t){
  const key='undo:'+x.id,why=qcsInput({max:200,placeholder:'for example: wrong size saved'});
  const b=qcsBtn('Undo this result',{kind:'destructive',big:true,on:function(){
    const r=why.value.trim();
    if(r.length<QCF_REASON_MIN){_qcsckSay(b,key,'Write why, at least '+QCF_REASON_MIN+' characters. Nothing was changed.');why.focus();return;}
    qcsSave({btn:b,key:key,label:'To undo a rework result on '+id,check:{kind:'undo',id:x.id},run:function(pin){return window.qcUndoRework(x.id,r,{pin:pin});},done:function(){dlg.close();},toast:'Undone. The pieces are back in rework.'});
  }});
  const dlg=qcsDialog({title:'Undo this result',text:t+'. '+(x.outcome==='fixed'?'Fixed':'Failed')+' by '+(x.byName||x.by)+'. The pieces go back to rework. The log keeps both lines.',body:[qcsField('Why',why,{req:true}),qcsSaveRow(b,key)],actions:[qcsBtn('Keep the result',{kind:'outline',on:function(){dlg.close();}})]});
}
qcsRegister({id:'ck-rework',render:_qcsckRework,draft:true});
