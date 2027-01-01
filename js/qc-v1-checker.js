/* QC flow v1: the QC checker's screens (ck-home, ck-recv, ck-bundle, ck-sort, ck-rework). Names _qcsck. Classic script, loaded after js/qc-v1-ui.js, whose header is the contract.
   Each screen is one qcsRegister({id, render}); nothing here runs while the switch is off.
   Bundles: a bundle is one lot of one bundle (phQcAddLot). The id of the lot is fixed when the form opens (now + rand in the draft), so a retry after a lost answer finds the same lot.
   Sort and rework: qcRecord and qcResolveRework answer with a toast only. _qcsckClassic listens to that answer and, when it is not a plain yes or no, reads the PO from the server. */

/* ── small helpers ───────────────────────────────────────────────────── */
function _qcsckNum(v){const n=Number(v);return isFinite(n)?n:0;}
function _qcsckWhole(s){const t=String(s===undefined||s===null?'':s).trim();return/^\d{1,5}$/.test(t)?Number(t):null;}
function _qcsckInch(s){const t=String(s===undefined||s===null?'':s).trim().replace(',','.');return/^\d{1,3}(\.\d{1,3})?$/.test(t)?Number(t):null;}
function _qcsckPcs(n){return n+(n===1?' piece':' pieces');}
function _qcsckBun(n){return n+(n===1?' bundle':' bundles');}
function _qcsckB(id){return/^\d/.test(String(id))?'B-'+id:String(id);}   // as on the ticket
function _qcsckBKey(s){return String(s).trim().toLowerCase().replace(/^(b-?|#)(?=\d)/,'').replace(/^0+(?=\d)/,'');}
function _qcsckSum(m){return Object.keys(m||{}).reduce(function(a,k){return a+_qcsckNum(m[k]);},0);}
function _qcsckRand(){let s='';while(s.length<4)s+='0123456789abcdefghijklmnopqrstuvwxyz'.charAt(Math.floor(Math.random()*36));return s;}
function _qcsckSay(btn,key,text){_qcsSay(_qcsSlot(btn,key),key,text,'alert');}   // a refusal before the PIN is asked
// after a good save: the typed values go, and so does the focus (some phones leave it in the number box, and a live update waits while a box has it)
function _qcsckDone(key){qcsDraftClear(key);const a=document.activeElement;if(a&&a.blur&&/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName||''))a.blur();}
function _qcsckFault(f,t){const k=f!==null&&typeof f==='object'?f.type:f,x=f!==null&&typeof f==='object'?f.text:t;return k==='other'&&x?'Other: '+x:QCS_FAULT_LABELS[k]||String(k||'');}
function _qcsckSizes(m){return PO_FLOW_SIZES.filter(function(z){return m[z]>0;}).concat(Object.keys(m).filter(function(z){return PO_FLOW_SIZES.indexOf(z)<0&&m[z]>0;}));}
function _qcsckName(r){return r.id+' · '+(r.name||r.code||'');}
function _qcsckTitle(d){const po=d.po;return(po.id||po.fbKey)+' · '+(po.name||'')+(po.code?' ('+po.code+')':'');}

// the tickets of one row of the list -> {state, rows, wait:[...]}; asks for them once, then the screen is drawn again
function _qcsckTickets(r){
  const b=typeof _phqcBundles!=='undefined'?_phqcBundles[r.id]:null;
  if(!b&&typeof phqcLoadBundles==='function')phqcLoadBundles(r.id).then(function(){qcsRepaint();});
  if(!b||b.state!=='ok')return{state:b&&b.state==='error'?'error':'loading',rows:[],wait:[]};
  const rows=qcdBundleTable(b.rows,r.lots).rows;
  return{state:'ok',rows:rows,wait:_qcsckWaiting(rows,r.lots)};
}
// still to be counted: nothing received on the ticket, and its size is not all in by lots without numbers
function _qcsckWaiting(rows,lots){
  const got=_qcsckCounted(lots);
  return rows.filter(function(t){return!got[_qcsckBKey(t.id)]&&!(t.status&&t.status.done);});
}
// bundle key -> {lot, item}: the live lot that counted it
function _qcsckCounted(lots){
  const m=Object.create(null);
  (lots||[]).forEach(function(l){if(l&&l.status==='live')(l.bundles||[]).forEach(function(b){if(b)m[_qcsckBKey(b.id)]={lot:l,item:b};});});
  return m;
}
function _qcsckOpen(r){return r.readable&&!r.closed&&r.group!=='out';}
// what this PO needs from a checker: {count, sort, rework}
function _qcsckNeeds(r){
  const t=_qcsckOpen(r)?_qcsckTickets(r):{state:'ok',rows:[],wait:[]};
  return{t:t,count:_qcsckOpen(r)&&(t.state==='ok'&&t.rows.length?t.wait.length>0:r.left>0),sort:_qcsckSum(qcPendingBySize(r.po)),rework:_qcsckSum(qcInReworkBySize(r.po)),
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
  const st=cnt.map(function(j){return j.n.t.state;}),bare=cnt.filter(function(j){return j.n.t.state==='ok'&&!j.n.t.rows.length;});
  const nb=cnt.reduce(function(a,j){return a+j.n.t.wait.length;},0);
  host.appendChild(qcsTiles([
    {label:'Waiting to be counted',n:st.indexOf('error')>-1?'Not read':st.indexOf('loading')>-1?'Reading…':_qcsckBun(nb)+(bare.length?' + '+bare.length+' PO without tickets':''),go:'ck-recv'},
    {label:'In rework now',n:_qcsckPcs(sum(rw,'rework')),go:'ck-rework'},
    {label:'Counted, waiting to sort',n:_qcsckPcs(sum(sort,'sort')),go:'ck-sort'}]));
  const go=function(id,text,ur,r){return qcsBtn(text,{ur:ur,big:true,label:text+' '+r.id,on:function(){qcsGo(id,r.id);}});};
  const rows=cnt.map(function(j){return{title:_qcsckName(j.r),text:_qcsckCountText(j.r,j.n.t),btn:go('ck-recv','Count bundles','بنڈل گنیں',j.r)};})
    .concat(sort.map(function(j){return{title:_qcsckName(j.r),text:_qcsckPcs(j.n.sort)+' counted, ready to sort. '+qcsDueText(j.r.due),btn:go('ck-sort','Sort','چھانٹی',j.r)};}))
    .concat(rw.map(function(j){return{title:_qcsckName(j.r),text:_qcsckPcs(j.n.rework)+' in rework, waiting for your fixed or failed. '+qcsDueText(j.r.due),btn:go('ck-rework','Rework','دوبارہ کام',j.r)};}))
    .concat(ask.map(function(j){return{title:_qcsckName(j.r),text:'Every bundle is counted: '+j.r.recv+' of '+j.r.cut+'. The QC manager closes it when you ask.',btn:go('ck-recv','Ask to close','مینیجر کو بھیجیں',j.r)};}));
  if(rows.length)host.appendChild(qcsEl('div','qcs-wl',rows.map(qcsWorkRow)));
  else host.appendChild(qcsEmpty('Nothing waits for you','New work shows here by itself when bundles reach QC.'));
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
  if(!arg){
    _qcsckPick(host,all.rows.filter(_qcsckOpen).sort(_qcsckByDue).map(function(r){
      const n=_qcsckNeeds(r);
      return{title:_qcsckName(r),text:_qcsckCountText(r,n.t)+(phQcAsked(r.po)?' The QC manager is asked to close it.':''),btn:qcsBtn(n.count?'Count bundles':'Open',{ur:n.count?'بنڈل گنیں':'کھولیں',big:true,kind:n.count?'':'outline',label:(n.count?'Count bundles ':'Open ')+r.id,on:function(){qcsGo('ck-recv',r.id);}})};
    }),['No PO is at QC now','A PO shows here by itself when its cut is recorded and it comes to QC.']);
    return;
  }
  const d=qcsPo(arg);
  if(!qcsDataGate(host,d))return;
  const row=all.get(arg),closed=row?row.closed:d.rc.phase==='closed',out=!!row&&row.group==='out';
  const cut=row?row.cut:d.rc.cut?d.rc.cut.total:0,recv=row?row.recv:d.rc.recv?d.rc.recv.total:0;
  const started=_qcsckStarted(d),can=started&&!closed&&!out;
  const got=_qcsckCounted(d.live),t=d.tickets,wait=_qcsckWaiting(t.rows,d.live);
  const body=[qcsBar(t.rows.length-wait.length,t.rows.length)];
  if(closed)body.push(qcsAlert('ok','This PO is closed','Nothing more is counted on it.'));
  else if(out)body.push(qcsAlert('warn','The pieces are not here',row.where+'. They are counted when they are back.'));
  else if(!started)body.push(_qcsckStart(arg));
  if(can&&wait.length)body.push(qcsAct(qcsBtn('Count the next bundle: '+_qcsckB(wait[0].id),{big:true,on:function(){qcsGo('ck-bundle',arg+'/'+wait[0].id);}})));   // on top: a phone shows a long list below
  if(t.state!=='ok')body.push(t.state==='error'?qcsAlert('bad','Not read',t.error):qcsEl('p','qcs-ro','Reading the bundle tickets…'));
  if(t.state==='error')body.push(qcsAct(qcsBtn('Try again',{kind:'outline',on:qcsRetry})));
  if(t.state==='ok'){
    const open=function(id,text,ur,kind){return qcsBtn(text,{ur:ur,kind:kind,label:text+' '+_qcsckB(id),on:function(){qcsGo('ck-bundle',arg+'/'+id);}});};
    const rows=t.rows.map(function(x){
      const g=got[_qcsckBKey(x.id)],bad=g&&x.recv!==x.exp;
      return{b:_qcsckB(x.id),z:x.size,e:x.exp,r:qcsEl('b','',String(x.recv)),_bad:bad,
        s:bad?qcsBadge('bad','Stopped: count wrong'):g?qcsBadge('ok','Counted'):x.status&&x.status.done?qcsBadge('ok',x.status.text):qcsBadge('mute','Waiting'),
        o:g?open(x.id,'See','دیکھیں','ghost'):can&&!(x.status&&x.status.done)?open(x.id,'Open','کھولیں','outline'):null};
    });
    Object.keys(got).filter(function(k){return!t.rows.some(function(x){return _qcsckBKey(x.id)===k;});}).forEach(function(k){
      const i=got[k].item;rows.push({b:_qcsckB(i.id),z:i.size,e:'No ticket',r:qcsEl('b','',String(i.qty)),s:qcsBadge('warn','Counted, no ticket'),o:open(i.id,'See','دیکھیں','ghost')});
    });
    body.push(qcsTable([{k:'b',label:'Bundle'},{k:'z',label:'Size'},{k:'e',label:'Expected',num:1},{k:'r',label:'Received',num:1},{k:'s',label:'Status'},{k:'o',label:'',nolab:1}],rows,{empty:'This PO has no bundle tickets. Use "Lot typed by size" below.'}));
    if(t.rows.some(function(x){return got[_qcsckBKey(x.id)]&&x.recv!==x.exp;}))body.push(qcsEl('p','qcs-ro','A wrong count is saved as you counted it. It stays on this list and the QC manager decides. Tell them: this screen rings nobody.'));
  }
  host.appendChild(qcsCard({title:_qcsckTitle(d),desc:['Cut '+cut+'. Counted so far ',qcsEl('b','',String(recv)),'. The bar shows bundles counted. '+qcsDueText(d.due)],body:body}));
  if(can&&t.state==='ok')host.appendChild(_qcsckBySize(arg,d));
  if(d.live.length)host.appendChild(_qcsckLots(d,closed));
  if(!closed&&!out&&recv>0)host.appendChild(_qcsckAsk(arg,d,wait.length));
  const pend=_qcsckSum(qcPendingBySize(d.po)),next=[];
  if(pend)next.push(qcsBtn('Sort '+_qcsckPcs(pend),{ur:'چھانٹی',big:true,kind:can&&wait.length?'outline':'',on:function(){qcsGo('ck-sort',arg);}}));
  next.push(qcsBtn('Back to your work',{big:true,kind:'outline',on:function(){qcsGo('ck-home');}}));
  host.appendChild(qcsAct.apply(null,next));
}
function _qcsckStarted(d){return typeof d.po.qcStartedAt==='number'||d.live.length>0;}
function _qcsckStart(id){
  const key='start:'+id,b=qcsBtn('Start receiving',{ur:'وصولی شروع کریں',big:true,on:function(){
    qcsSave({btn:b,key:key,label:'To start receiving '+id,run:function(pin){return phQcStartReceiving(id,{pin:pin});},toast:function(r){return r.already?id+' was already started.':'Receiving started for '+id+'.';}});
  }});
  return qcsEl('div','',[qcsAlert('','Not started yet','Press Start receiving when the bundles are on your table. Then open each bundle and count it.'),qcsSaveRow(b,key)]);
}
// A lot typed by size. The pieces of each bundle come from its ticket when the typed total is what the tickets say; otherwise the person types them per bundle.
function _qcsckBySizeRead(D,t,lots){
  const out={bundles:[],error:'',lines:[]},tk=Object.create(null),got=_qcsckCounted(lots),seen={};
  t.forEach(function(x){tk[_qcsckBKey(x.id)]=x;});
  const ids=String(D.nos).split(/[\s,;،]+/).filter(Boolean),total=_qcsckWhole(D.n);
  ids.forEach(function(s){
    const k=_qcsckBKey(s),x=tk[k];
    if(!out.error&&seen[k])out.error='Bundle '+_qcsckB(s)+' is typed twice.';
    if(!out.error&&got[k])out.error='Bundle '+_qcsckB(s)+' is counted already. Open it in the list to see it.';
    if(!out.error&&x&&D.size&&x.size!==D.size)out.error='The ticket of '+_qcsckB(x.id)+' says size '+x.size+', not '+D.size+'.';
    seen[k]=1;out.lines.push({k:k,id:x?x.id:s.replace(/^#/,'').slice(0,40),exp:x?x.exp:null});
  });
  const same=out.lines.length>0&&out.lines.every(function(l){return l.exp!==null;})&&total!==null&&out.lines.reduce(function(a,l){return a+l.exp;},0)===total;
  out.ticket=same;
  out.lines.forEach(function(l){l.qty=same?l.exp:out.lines.length===1&&total!==null?total:_qcsckWhole(D.per[l.k]);});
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
  out.total=total;
  out.bundles=out.lines.map(function(l){return{id:String(l.id),size:D.size,qty:l.qty};});
  return out;
}
function _qcsckBySize(id,d){
  const key='size:'+id,D=qcsDraft(key,function(){return{size:'',n:'',nos:'',per:{},now:_qcsNow(),rand:_qcsckRand()};});
  const cut=d.po.cutQty||d.po.sizes||{},sizes=_qcsckSizes(cut),per=qcsEl('div');
  const paint=function(){
    const r=_qcsckBySizeRead(D,d.tickets.rows,d.live);_qcsClear(per);
    if(!r.lines.length||r.ticket){if(r.ticket&&!r.error)per.appendChild(qcsEl('p','qcs-ro','As on the tickets: '+r.lines.map(function(l){return _qcsckB(l.id)+' '+l.exp;}).join(', ')+'.'));return;}
    if(r.lines.length===1)return;
    per.appendChild(qcsEl('p','qcs-ro','The total is not what the tickets say, or a bundle has no ticket. Type the pieces of each bundle.'));
    per.appendChild(qcsEl('div','qcs-pc-row',r.lines.map(function(l){
      const i=qcsInput({value:D.per[l.k],mode:'numeric',max:5,on:function(v){D.per[l.k]=v;}});i.id='qcsck-per-'+l.k.replace(/[^\w-]/g,'_');
      return qcsField('Pieces in '+_qcsckB(l.id),i,l.exp!==null?{hint:'Ticket: '+l.exp}:null);
    })));
  };
  const n=qcsInput({value:D.n,mode:'numeric',max:5,on:function(v){D.n=v;paint();}}),nos=qcsInput({value:D.nos,placeholder:'for example B-14, B-15',on:function(v){D.nos=v;paint();}});
  n.id='qcsck-sz-n';nos.id='qcsck-sz-nos';
  const sel=qcsSelect({options:[{v:'',label:'Choose'}].concat(sizes.map(function(z){return{v:z,label:z};})),value:D.size,on:function(v){D.size=v;paint();}});sel.id='qcsck-sz-size';
  const b=qcsBtn('Save lot by size',{ur:'محفوظ کریں',big:true,kind:'outline',on:function(){
    const r=_qcsckBySizeRead(D,d.tickets.rows,d.live);
    if(r.error){_qcsckSay(b,key,r.error+' Nothing was saved.');return;}
    const z={};z[D.size]=r.total;
    qcsSave({btn:b,key:key,label:'To save '+_qcsckPcs(r.total)+' of size '+D.size+' on '+id,
      run:function(pin){return phQcAddLot(id,{sizes:z,bundles:r.bundles},{expectedRev:d.recon?d.recon.rev:0,now:D.now,rand:D.rand,pin:pin});},
      done:function(){_qcsckDone(key);},toast:function(x){return x.already?'This lot was saved already. Nothing was added twice.':'Lot saved: '+_qcsckPcs(r.total)+' of size '+D.size+'.';}});
  }});
  paint();
  return qcsCard({title:'Lot typed by size: bundle numbers are still needed',body:[
    qcsEl('div','qcs-pc-row',[qcsField('Size',sel),qcsField('Pieces',n),qcsField('Bundle numbers',nos,{req:true})]),per,qcsSaveRow(b,key),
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
      qcsSave({btn:b,key:key,label:'To ask the QC manager to close '+id+' at '+m.recv+' of '+m.total,run:function(pin){return phQcAsk(id,{recv:m.recv,want:m.total},{pin:pin});},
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
    qcsSave({btn:b,key:key,label:'To void the count of '+(names.join(', ')||'this lot'),run:function(pin){return phQcVoidLot(lot,t,{expectedRev:p.recon?p.recon.rev:undefined,pin:pin});},
      done:function(){dlg.close();if(after)after();},toast:'The count is void. Count again from zero.'});
  }});
  const dlg=qcsDialog({title:'Void this count and recount',text:'The count stays on file as void, with who and why. Nothing is topped up.',
    body:[names.length>1?qcsAlert('warn','This lot holds '+_qcsckBun(names.length),'All of them are taken back: '+names.join(', ')+'.'):null,qcsField('Why',why,{req:true}),qcsSaveRow(b,key)],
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
  if(d.tickets.state!=='ok'){qcsDataGate(host,{state:d.tickets.state,error:d.tickets.error});return;}
  const k=_qcsckBKey(m[2]),x=d.tickets.rows.filter(function(y){return _qcsckBKey(y.id)===k;})[0],g=_qcsckCounted(d.live)[k];
  const row=all.get(id);
  if(g){_qcsckBundleDone(host,id,d,x,g,row,back);return;}
  if(!x){host.appendChild(qcsAlert('warn','No ticket for '+_qcsckB(m[2])+' on '+id,'Check the number. A bundle without a ticket is saved with "Lot typed by size".'));host.appendChild(qcsAct(back('')));return;}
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
function _qcsckBundleDone(host,id,d,x,g,row,back){
  const l=g.lot,i=g.item,exp=x?x.exp:null,bad=exp!==null&&i.qty!==exp,dec=i.k!==undefined?qcfBundleCheckDecode(i):null,closed=!!row&&row.closed;
  const failed=dec&&dec.checks?QCF_BUNDLE_CHECKS.filter(function(c){return dec.checks[c.id]&&dec.checks[c.id].ok===false;}):[];
  const body=[qcsAlert(bad?'bad':'ok',bad?'Stopped: count wrong, '+i.qty+' of '+exp:'Counted: '+_qcsckPcs(i.qty),'By '+(l.byName||l.by)+' on '+_qcdStamp(l.at)+'.'+(bad?' It is saved as you counted it. The QC manager decides about the missing pieces. Tell them: this screen rings nobody.':''))];
  if(dec)body.push(failed.length?qcsEl('p','',['Not OK: ',qcsEl('b','',failed.map(function(c){return c.label;}).join('. ')),'.']):qcsEl('p','','All 8 checks are OK.'));
  else body.push(qcsEl('p','qcs-ro','This bundle was typed by size, so it has no checks.'));
  const nx=_qcsckNext(id,d,x?x.id:'');
  nx.push(back(nx.length?'outline':''));
  body.push(qcsAct.apply(null,nx));
  host.appendChild(qcsCard({title:_qcsckB(i.id)+' · Size '+i.size+(exp!==null?' · Expected '+exp:' · No ticket'),body:body}));
  const c=[qcsEl('p','','A part count is voided and the bundle is counted again from zero. It is not topped up.')];
  if(closed)c.push(qcsEl('p','qcs-ro','The PO is closed, so its counts cannot change.'));
  else if(_qcdCanVoid(l,_qcsNow()))c.push(qcsAct(qcsBtn('Void this count and recount',{kind:'outline',big:true,on:function(){_qcsckVoid(d,l);}})));
  else c.push(qcsAlert('warn','You cannot void this one',(l.by===_qcsUser()?'It is more than 24 hours old.':'It was saved on another login ('+(l.byName||l.by)+').')+' Ask the Operations Manager or an owner to void it.','lock'));
  host.appendChild(qcsCard({title:'Counted only part of the bundle?',body:c}));
}
// The answer sheet of a draft. -> {error, n, sheet}: check 1 follows from the count and check 7 from the measurements, the other six are answered by hand
function _qcsckSheet(D,x){
  const n=_qcsckWhole(D.n),checks={},open=[],ms=D.ms.filter(function(r){return String(r.spec).trim()||String(r.act).trim();});
  if(n===null)return{error:'Type how many pieces you counted.'};
  if(n===0)return{error:'An empty bundle cannot be saved as a count. Tell the QC manager that the bundle is missing.'};
  if(n>x.exp)return{error:'You counted '+n+', the ticket says '+x.exp+'. More than the ticket is refused. Count again. If it is right, tell the QC manager.'};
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
  const key='bundle:'+id+'/'+x.id,D=qcsDraft(key,function(){return{n:'',a:{},note:{},ms:[{spec:'',act:''}],fault:null,doubt:false,now:_qcsNow(),rand:_qcsckRand()};});
  const sayN=qcsEl('p','qcs-ro'),fbox=qcsEl('div'),notes={},resC=qcsEl('div'),resM=qcsEl('div');
  let shown='';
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
    sayN.textContent=n===null?'Type what you counted. It is not filled in for you.':n===x.exp?'Same as the ticket.':n>x.exp?'More than the ticket ('+x.exp+'). This cannot be saved. Count again.':n===0?'An empty bundle cannot be saved. Tell the QC manager.':
      (x.exp-n)+' less than the ticket. Counted only part of it? Finish counting first. If '+n+' is all there is, save it: the bundle stops for the QC manager.';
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
    const z={};z[x.size]=r.n;
    qcsSave({btn:b,key:key,label:'To save '+_qcsckB(x.id)+' of '+id+': '+_qcsckPcs(r.n),
      run:function(pin){return phQcAddLot(id,{sizes:z,bundles:[{id:String(x.id),size:x.size,qty:r.n}]},{expectedRev:d.recon?d.recon.rev:0,now:D.now,rand:D.rand,pin:pin,checks:[r.sheet]});},
      done:function(){_qcsckDone(key);},
      toast:function(a){return a.already?_qcsckB(x.id)+' was saved already. Nothing was added twice.':_qcsckB(x.id)+' saved: '+r.n+' of '+x.exp+'.';}});
  }});
  meas();sync();
  return qcsCard({title:_qcsckB(x.id)+' · Size '+x.size+' · Expected '+x.exp,desc:_qcsckTitle(d),body:[
    sayN,step.el,qcsEl('div','qcs-lst',list),
    qcsEl('div','',[qcsEl('div','qcs-card-t','Measure a piece'),mbox]),
    qcsEl('div','qcs-h qcs-act',[qcsEl('span','','Not sure about this bundle?'),doubt]),fbox,
    qcsEl('div','',[qcsEl('div','qcs-card-t',['A piece has a fault ',qcsUr('خرابی')]),qcsEl('p','qcs-ro','Put that piece aside. After this save press Sort: there the piece goes to rework, or to B-stock if it cannot be fixed. The rest of the bundle carries on.')]),
    qcsSaveRow(b,key),qcsAct(back()),
    qcsEl('p','qcs-ro','Saving opens the PIN box. Your name is recorded on the count.')]});
}
qcsRegister({id:'ck-bundle',render:_qcsckBundle,draft:true});

/* ── the classic writers of js/production.js ─────────────────────────── */
/* qcRecord and qcResolveRework say what happened in a toast and return nothing. call() runs one of them; its toasts are kept and still shown. An error that is not the writer's own refusal
   (a lost answer) may have been saved: then landed(rows) looks for it in the PO read from the server. -> {ok:true, already?} | {ok:false, error, code} */
async function _qcsckClassic(po,call,landed){
  const say=showToast,heard=[];
  showToast=function(m,e){const good=e!==true&&/^(Already saved|Disposition recorded|\d+ \S+ resolved )/.test(String(m));heard.push({m:String(m),e:e===true,good:good});if(!good)return say.apply(this,arguments);};   // the good news is told once, by qcsSave
  try{await call();}finally{showToast=say;}
  const bad=heard.filter(function(h){return h.e;})[0],good=heard.filter(function(h){return h.good;})[0];
  if(good)return{ok:true,already:/^Already saved/.test(good.m),text:good.m};
  if(bad&&!/^Error: /.test(bad.m))return{ok:false,code:/^Not allowed/.test(bad.m)?'permission':'refused',error:bad.m};
  try{
    const s=await getDoc(doc(db,'pos',po));
    if(s&&s.exists()&&!(s.metadata&&s.metadata.fromCache)){
      if(landed((s.data()||{}).qcDispositions||[]))return{ok:true,already:true,text:''};
      return{ok:false,code:'failed',error:(bad?bad.m.replace(/^Error: /,''):'The save gave no answer.')+' Nothing was saved.'};
    }
  }catch(e){}
  return{ok:false,code:'unclear',error:'The network dropped and it is not known if this was saved. Nothing is added twice by waiting: when the network is back, look at the numbers of '+po+' first.'};
}
// One size of a sort. qcRecord reads the size and five number boxes of the classic form from the page: the same five are put in the page, out of sight, for the time of the call.
async function _qcsckRecordSort(po,size,buckets,fault,pin){
  if(document.getElementById('qc-in-passed'))return{ok:false,code:'busy',error:'The old sort form is open on this page. Close it first. Nothing was saved.'};
  const box=qcsEl('div','',QC_BUCKETS.map(function(b){const i=document.createElement('input');i.id='qc-in-'+b.key;i.value=String(buckets[b.key]||0);return i;}));
  box.hidden=true;box.setAttribute('aria-hidden','true');
  const was=_qcSize,from=_qcsNow()-1000;
  document.body.appendChild(box);_qcSize=size;
  try{
    return await _qcsckClassic(po,function(){return window.qcRecord(po,{pin:pin,fault:fault});},function(rows){   // ours: this person, this size, made since the press, the same pieces in every bucket
      const by={};
      rows.forEach(function(r){const m=/^QCD-(\d{13})-/.exec(String(r&&r.dispId));if(m&&Number(m[1])>=from&&r.size===size&&(!pin||r.emp===pin.employeeId)&&!r.voidOf)(by[r.dispId]=by[r.dispId]||{})[r.kind]=r.qty;});
      return Object.keys(by).some(function(k){return QC_BUCKETS.every(function(b){return(by[k][b.key]||0)===(buckets[b.key]||0);});});
    });
  }finally{_qcSize=was;if(box.parentNode)box.parentNode.removeChild(box);}
}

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
  const key='sort:'+id+':'+z,D=qcsDraft(key,function(){return{g:[{n:'',to:'',kind:'',fault:null}]};});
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
    qcsSave({btn:b,key:key,label:'To sort '+_qcsckPcs(r.total)+' of size '+z+' on '+id,run:function(pin){return _qcsckRecordSort(id,z,r.buckets,r.fault,pin);},
      done:function(){_qcsckDone(key);},toast:function(){return'Size '+z+' sorted: '+_qcsckPcs(r.total)+'.';}});
  }});
  return qcsEl('div','qcs-card',[box,pend>1?qcsAct(qcsBtn('Some pieces go another way',{kind:'outline',icon:'plus',label:'Some pieces of size '+z+' go another way',on:function(){D.g.push({n:'',to:'',kind:'',fault:null});paint();}})):null,sum,qcsSaveRow(b,key)]);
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
function _qcsckRwRow(id,it){
  const base='rw:'+id+':'+it.size+':'+it.from,D=qcsDraft(base,function(){return{n:it.open===1?'1':'',op:'RWR-'+_qcsNow()+'-'+_qcsckRand()};});
  const q=qcsInput({value:D.n,mode:'numeric',max:5,on:function(v){D.n=v;}});q.id='qcsck-rw-'+it.size+'-'+it.from;
  const key=base;
  const count=function(b){
    const n=_qcsckWhole(D.n);
    if(!n||n>it.open){_qcsckSay(b,key,(!n?'Type how many pieces.':'Only '+_qcsckPcs(it.open)+' of this kind '+(it.open===1?'is':'are')+' in rework.')+' Nothing was saved.');if(q.focus)q.focus();return 0;}
    return n;
  };
  const save=function(btn,k,n,o,done){
    const opts=Object.assign({size:it.size,from:it.from,fixed:0,failed:0,opId:D.op},o);
    return qcsSave({btn:btn,key:k,label:'To save '+n+' '+(opts.fixed?'fixed':'failed')+' of size '+it.size+' on '+id,
      run:function(pin){return _qcsckClassic(id,function(){return window.qcResolveRework(id,null,Object.assign({pin:pin},opts));},function(rows){return rows.some(function(r){return r&&r.dispId===opts.opId;});});},
      done:function(){_qcsckDone(base);if(done)done();},
      toast:function(r){return r.already?'That result was saved already. Nothing was added twice.':n+' of size '+it.size+(opts.fixed?' fixed.':' failed, now B-stock.');}});
  };
  const ok=qcsBtn('Fixed',{ur:'ٹھیک ہو گیا',big:true,label:'Fixed, size '+it.size+' '+it.kind,on:function(){const n=count(ok);if(n)save(ok,key,n,{fixed:n});}});
  const no=qcsBtn('Failed',{ur:'ناکام',big:true,kind:'destructive',label:'Failed, size '+it.size+' '+it.kind,on:function(){
    const n=count(ok);if(!n)return;
    _qcsckSay(ok,key,'');
    const p=qcsFaultPicker({}),k2=key+':failed';
    const b=qcsBtn('Save '+n+' as failed',{kind:'destructive',big:true,on:function(){if(!p.check()){p.focus();return;}save(b,k2,n,{failed:n,fault:p.value()},function(){dlg.close();});}});
    const dlg=qcsDialog({title:_qcsckPcs(n)+' failed rework',ur:'ناکام',text:id+' · size '+it.size+' · '+it.kind+'. A piece that fails rework becomes B-stock.',body:[p.el,qcsSaveRow(b,k2)],actions:[qcsBtn('Cancel',{kind:'outline',on:function(){dlg.close();}})]});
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
  const w=qcwVoidWho(x,_qcsUser(),now);
  return w?'Ask the Operations Manager or an owner to undo it':'';
}
function _qcsckUndo(id,x,t){
  const key='undo:'+x.id,why=qcsInput({max:200,placeholder:'for example: wrong size saved'});
  const b=qcsBtn('Undo this result',{kind:'destructive',big:true,on:function(){
    const r=why.value.trim();
    if(r.length<QCF_REASON_MIN){_qcsckSay(b,key,'Write why, at least '+QCF_REASON_MIN+' characters. Nothing was changed.');why.focus();return;}
    qcsSave({btn:b,key:key,label:'To undo a rework result on '+id,run:function(pin){return window.qcUndoRework(x.id,r,{pin:pin});},done:function(){dlg.close();},toast:'Undone. The pieces are back in rework.'});
  }});
  const dlg=qcsDialog({title:'Undo this result',text:t+'. '+(x.outcome==='fixed'?'Fixed':'Failed')+' by '+(x.byName||x.by)+'. The pieces go back to rework. The log keeps both lines.',body:[qcsField('Why',why,{req:true}),qcsSaveRow(b,key)],actions:[qcsBtn('Keep the result',{kind:'outline',on:function(){dlg.close();}})]});
}
qcsRegister({id:'ck-rework',render:_qcsckRework,draft:true});
