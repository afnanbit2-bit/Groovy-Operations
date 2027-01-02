/* QC flow v1 screens: the Packing Team (Packing work, STN draft, B-stock cartons) and Older POs. Contract and builders: js/qc-v1-ui.js. Names qcsPk / _qcsPk.
   THE SAVES ARE TODAY'S WRITERS (js/production.js), called with what they read:
     bookTransfer(fbKey,{pin})      reads #bc-in-<size>                      -> STN + PDF. The stamp is kept for a new-style PO only.
     bstockAssign(fbKey,size,{pin}) reads #bs-qty-<fbKey>-<size>, #bs-carton-<fbKey>-<size>. A new-style PO is refused without the stamp; the line keeps the person.
     bstockTransferCarton(id,{pin,asked}) the screen asks and takes the PIN; the carton keeps the person (transferBy "Basit (Packing Team)", transferEmp, transferLogin) and the writer answers a result.
     packRecord(fbKey,{pin})        reads #pack-in-<size>; older POs only.
   bstockAssign answers a result; the others answer with a toast and qcsEar (js/qc-v1-ui.js) turns it into {ok, ...}. The qcsCheck kinds below ask the server when the answer got lost.
   A booking of a new-style PO has its own id while the page lives (js/production.js _qcIdem), so a second press finds the first; after a reload only the question to the server does. Urdu: from the approved design, NOT checked by a reader of Urdu. */

const QCS_PK_LATELY=8,QCS_PK_OLDER_STEP=10,QCS_PK_CARTON_STEP=12;

/* ── is that save on the server? (the kinds of qcsCheck) ─────────────── */
// pieces per size as one text, whatever the order
function _qcsPkSig(items){return items.map(function(i){return i.size+':'+(Number(i.qty)||0);}).sort().join(',');}
// Was THIS press saved? The press id (made and kept in the tab's storage BEFORE the write, see qcsOp and the saves below) names its rows: the booking time of a STN, BSI-<now>-<rnd> of a box,
// RCV-<now>-<rnd> of an older receipt. Person + size + pieces + time is NOT used: another tab, or another person on a login with no PIN, could have saved the same numbers, and taking that for
// this press would drop a REAL transfer, box or receipt. A press with no stored id (a marker made before this rule) is not guessed: the person is shown their own saves of this PO and decides.
function _qcsPkPress(d){return d.op&&/^\d{13}$/.test(String(d.op.now))&&/^[A-Za-z0-9]{4}$/.test(String(d.op.rnd))?d.op:null;}
// saved by this person since the save began: a new-style PO keeps the employee, an older one the name of the login. Used ONLY to list what is on file for the person to read, never to decide.
function _qcsPkMine(e,d){return Date.parse(e.ts)>=d.since-2000&&(e.emp?e.emp===d.emp:e.by===d.name);}
function _qcsPkAskText(what,list){return'Did this save go through? This save has no number, so it cannot be looked up. Your '+what+' on file: '+(list.length?list.join('; '):'none')+'. If yours is among them, do not save it again. If it is not, press the save button again.';}
async function _qcsPkFind(d,list,key,what){
  const po=await qcsFresh('pos',d.po),rows=po&&Array.isArray(po[list])?po[list]:[],op=_qcsPkPress(d);
  if(op){   // the booking time of the press is the id of a STN (js/production.js bookTransfer); the same pieces per size, whoever saved them
    const g=_qcsPkGroups(rows.filter(function(e){return e&&Date.parse(e.ts)===op.now&&!(e.emp&&d.emp&&e.emp!==d.emp);}),key).filter(function(x){return _qcsPkSig(x.items)===_qcsPkSig(d.items);})[0];
    return g?{saved:true,res:{id:g.id}}:{saved:false};
  }
  const mine=_qcsPkGroups(rows.filter(function(e){return e&&_qcsPkMine(e,d);}),key).map(function(g){return g.id+' '+_qcsPkSizes(g.items)+' at '+_qcsPkWhen(g.ts);});
  return{saved:false,text:_qcsPkAskText(what,mine)};
}
qcsCheck('stn',function(d){return _qcsPkFind(d,'stockTransfers','transferId','notes of this PO');});
qcsCheck('receipt',async function(d){
  const op=_qcsPkPress(d);
  if(!op)return _qcsPkFind(d,'packingReceipts','receiptId','receipts of this PO');
  const po=await qcsFresh('pos',d.po),id='RCV-'+op.now+'-'+op.rnd;   // the writer's own id of this press
  return{saved:!!po&&(po.packingReceipts||[]).some(function(e){return e&&e.receiptId===id;}),res:{id:id}};
});
qcsCheck('box',async function(d){
  const rows=await _bstockFreshItems('poId',d.po),op=_qcsPkPress(d);
  if(!rows)throw new Error('not read from the server');
  if(op){const o=rows.filter(function(x){return x.id==='BSI-'+op.now+'-'+op.rnd;})[0];return o?{saved:true,res:{id:o.cartonId}}:{saved:false};}   // the writer's own id of this press
  const p=d.named?qcfPerson(d.emp):null,who=p?qcfStampByName(p,_qcsUser()):d.name;   // a new-style PO keeps the person of the PIN
  const mine=rows.filter(function(x){return x.assignedBy===who&&x.size===d.size;}).map(function(x){return x.cartonId+' '+x.qty+' pieces at '+(x.assignedAt?_qcsPkWhen(x.assignedAt):'');});
  return{saved:false,text:_qcsPkAskText('boxes of size '+d.size+' of this PO',mine)};
});
qcsCheck('cartonout',async function(d){const c=await qcsFresh('bstock_cartons',d.id);return{saved:!!c&&c.status==='transferred'};});

/* ── the data ────────────────────────────────────────────────────────── */
// allPOs: one full read at sign-in (js/pos.js), then kept live by the page. An unread list is never an empty list.
function _qcsPkPos(){
  if(typeof _posLoadFailed!=='undefined'&&Array.isArray(_posLoadFailed)&&_posLoadFailed.indexOf('pos')>-1)return{state:'error',error:'The POs could not be read.'};
  return typeof _posLoadAt!=='undefined'&&_posLoadAt?{state:'ok',error:''}:{state:'loading',error:''};
}
let _qcsPkSrv={gen:-1,items:false,cartons:false},_qcsPkTimer=0;
function _qcsPkStock(){
  const w=typeof qclWant==='function'?qclWant('bstock'):null;
  if(!w)return{state:'error',error:'B-stock needs live updates, which this device does not have right now.'};
  const a=_qcl.subs.bitems,b=_qcl.subs.bcartons;
  if(_qcsPkSrv.gen!==_qcl.gen)_qcsPkSrv={gen:_qcl.gen,items:false,cartons:false};
  if(a&&a.server)_qcsPkSrv.items=true;
  if(b&&b.server)_qcsPkSrv.cartons=true;
  if(a&&b&&a.extra.got&&b.extra.got&&_qcsPkSrv.items&&_qcsPkSrv.cartons)return{state:'ok',error:''};
  if((a&&a.err)||(b&&b.err))return{state:'error',error:'The B-stock cartons could not be read.'};
  // the live link does not repaint when the server only confirms what the device already held, so look again shortly (one timer, never a loop)
  if(!_qcsPkTimer)_qcsPkTimer=setTimeout(function(){_qcsPkTimer=0;if(qcsHere('pk-home')||qcsHere('pk-bstock'))qcsRepaint();},400);
  return{state:'loading',error:''};
}
function _qcsPkGate(host,d){
  if(d.state!=='error')return qcsDataGate(host,d);
  host.appendChild(qcsAlert('bad','Not read',d.error+' Nothing here is shown as zero.'));
  host.appendChild(qcsAct(qcsBtn('Try again',{big:true,on:function(e,b){b.disabled=true;if(typeof qclStop==='function')qclStop();Promise.resolve(loadData()).then(function(){if(typeof qclStart==='function')qclStart();qcsRepaint(true);});}})));
  return false;
}
function _qcsPkPo(id){return allPOs.find(function(p){return p&&(p.id===id||p.fbKey===id);})||null;}
function _qcsPkPcs(n){return n+(n===1?' piece':' pieces');}
function _qcsPkName(po){return po.id+' · '+(po.name||'No name')+(po.code?' ('+po.code+')':'');}
function _qcsPkWhen(ts){const ms=Date.parse(ts);return isFinite(ms)?new Date(ms).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Karachi'}):'';}
function _qcsPkSizes(items){return items.map(function(i){return i.size+' '+i.qty;}).join(', ');}
// the entries of a PO put back together per save: [{id, ts, by, items, total}] newest first
function _qcsPkGroups(list,key){
  const by={},out=[];
  (Array.isArray(list)?list:[]).forEach(function(e){
    if(!e||!e[key])return;
    let g=by[e[key]];if(!g){g=by[e[key]]={id:e[key],ts:e.ts||'',by:e.by||'',items:[],total:0};out.push(g);}
    g.items.push({size:e.size,qty:Number(e.qty)||0});g.total+=Number(e.qty)||0;
  });
  return out.sort(function(a,b){return a.ts<b.ts?1:a.ts>b.ts?-1:0;});
}
function _qcsPkWhole(v){const s=String(v===undefined||v===null?'':v).trim();return s===''?0:/^\d{1,6}$/.test(s)?Number(s):null;}
// typed {size:text} against limits {size:n} -> {items, error}
function _qcsPkRead(typed,limits,none,over){
  const items=[];
  for(let i=0;i<PO_FLOW_SIZES.length;i++){
    const z=PO_FLOW_SIZES[i],n=_qcsPkWhole(typed[z]);
    if(n===null)return{items:[],error:'Size '+z+': type a whole number.'};
    if(!n)continue;
    if(n>(limits[z]||0))return{items:[],error:over(z,n,limits[z]||0)};
    items.push({size:z,qty:n});
  }
  return items.length?{items:items,error:''}:{items:[],error:none};
}
// a check that fails before the PIN is asked: the sentence goes where a refusal goes
function _qcsPkSay(box,text){box.textContent=text;box.hidden=!text;}
function _qcsPkMsg(){const e=qcsEl('div','qcs-err');e.setAttribute('role','alert');e.hidden=true;return e;}
// a search box that hides rows in place, so the keyboard stays
function _qcsPkSearch(draft,rows,label){
  const none=qcsEl('p','qcs-ro','Nothing matches.');none.hidden=true;
  const run=function(){
    const q=String(draft.q||'').trim().toLowerCase();let n=0;
    rows.forEach(function(r){r.el.hidden=!!q&&r.text.toLowerCase().indexOf(q)<0;if(!r.el.hidden)n++;});
    none.hidden=n>0;
  };
  const f=qcsField(label,qcsInput({value:draft.q||'',placeholder:'PO number or article',on:function(v){draft.q=v;run();}}));
  run();
  return qcsEl('div','',[f,none]);
}

/* ── Packing work ────────────────────────────────────────────────────── */
function _qcsPkHome(host){
  host.appendChild(qcsHead('Packing work','پیکنگ',_qcsPinNeeded()?'Type your own PIN when you save.':'What waits for the Packing Team.'));
  const p=_qcsPkPos();
  if(!_qcsPkGate(host,p))return;
  const s=_qcsPkStock(),ready=_bcOpenPOs(),rp=ready.reduce(function(a,x){return a+_mapTotal(poToBarcodeBySize(x));},0);
  const ok=s.state==='ok',loose=ok?_bstockOpenPOs().reduce(function(a,x){return a+_mapTotal(bstockUnassignedBySize(x));},0):null;
  const open=ok?allBstockCartons.filter(function(c){return c.status!=='transferred';}).length:null;
  host.appendChild(qcsTiles([{label:'POs ready to book',n:ready.length},{label:'B-stock pieces to box',n:loose},{label:'Open B-stock cartons',n:open}]));
  const wl=qcsEl('div','qcs-wl');
  wl.appendChild(qcsWorkRow({title:['STN draft ',qcsUr('اسٹاک ٹرانسفر نوٹ')],text:ready.length?ready.length+(ready.length===1?' PO':' POs')+', '+_qcsPkPcs(rp)+' passed and ready to send.':'Nothing is ready to send. Booked notes can be printed again.',btn:qcsBtn('Open',{big:true,label:'Open STN draft',on:function(){qcsGo('pk-stn');}})}));
  wl.appendChild(qcsWorkRow({title:['B-stock cartons ',qcsUr('بی اسٹاک کارٹن')],text:!ok?(s.state==='error'?s.error:'Reading…'):loose?_qcsPkPcs(loose)+' to put into a carton.':'Nothing to box. '+open+(open===1?' carton is open.':' cartons are open.'),btn:qcsBtn('Open',{big:true,label:'Open B-stock cartons',on:function(){qcsGo('pk-bstock');}})}));
  host.appendChild(wl);
  if(typeof qcvsDayControl==='function'){const dc=qcvsDayControl('packing');if(dc)host.appendChild(dc);}   // the daily packing report, filled by the app for a chosen day (js/qc-v1-sheets.js)
  host.appendChild(qcsEl('p','qcs-ro','Labels: printed from TU as today.'));
  host.appendChild(qcsAlert('','Count out of ironing and box count are not in the app yet','Do them as you do today, then book the stock transfer note here.'));
  host.appendChild(qcsAlert('','Packing Team has no close button and no QC sort','You count, box and book. Check the TU label against the box (article and size); GRVY Ops does not record the scan. Closing a count and sorting stay with QC.'));
}

/* ── STN draft ───────────────────────────────────────────────────────── */
async function _qcsPkPrintStn(po,g,btn){
  btn.disabled=true;
  try{
    if(typeof window.printDocument!=='function')throw new Error('the print engine is not loaded');
    await window.printDocument({type:'stock-transfer',data:{id:g.id,documentNumber:g.id,poId:po.id,poName:po.name||'',productCode:po.code||'',items:g.items,total:g.total,
      fromLabel:'Packing Team',toLabel:'Warehouse',issuedBy:g.by,issuedDate:g.ts?new Date(g.ts).toLocaleDateString('en-GB',{timeZone:'Asia/Karachi'}):undefined},filename:'stock-transfer-'+g.id+'.pdf'});
  }catch(e){showToast('Could not print '+g.id+': '+String(e&&e.message||e),true);}
  btn.disabled=false;
}
function _qcsPkStnRows(list){
  return qcsTable([{k:'stn',label:'STN'},{k:'po',label:'PO'},{k:'what',label:'Pieces'},{k:'by',label:'Booked by'},{k:'st',label:'Status'},{k:'go',label:''}],list.map(function(x){
    return{stn:qcsEl('b','',x.g.id),po:x.po.id+(x.po.code?' · '+x.po.code:''),what:x.g.total+' ('+_qcsPkSizes(x.g.items)+')',by:[x.g.by,', ',_qcsPkWhen(x.g.ts)],st:qcsBadge('warn','Booked'),
      go:qcsBtn('Print again',{kind:'outline',big:true,label:'Print '+x.g.id+' again',on:function(e,b){_qcsPkPrintStn(x.po,x.g,b);}})};
  }));
}
function _qcsPkStn(host,arg){
  host.appendChild(qcsHead('STN draft','اسٹاک ٹرانسفر نوٹ',arg?'Type what goes in this note. It is booked directly: nothing is kept as a draft.':'The stock transfer note per PO. Choose a PO.'));
  if(!_qcsPkGate(host,_qcsPkPos()))return;
  const back=function(t,id){return qcsBtn(t,{kind:'outline',big:true,on:function(){qcsGo(id);}});};
  if(!arg){
    const ready=_bcOpenPOs(),d=qcsDraft('pk-stn-list',{q:''});
    const rows=ready.map(function(po){
      const a=poToBarcodeBySize(po);
      const el=qcsWorkRow({title:_qcsPkName(po),text:_qcsPkPcs(_mapTotal(a))+' ready: '+_qcsPkSizes(PO_FLOW_SIZES.filter(function(z){return a[z];}).map(function(z){return{size:z,qty:a[z]};}))+'.',btn:qcsBtn('Open',{big:true,label:'Open '+po.id,on:function(){qcsGo('pk-stn',po.id);}})});
      return{el:el,text:po.id+' '+(po.name||'')+' '+(po.code||'')};
    });
    if(!rows.length)host.appendChild(qcsEmpty('Nothing ready to book','Pieces show here after QC passes them.'));
    else{if(rows.length>6)host.appendChild(_qcsPkSearch(d,rows,'Find a PO'));host.appendChild(qcsEl('div','qcs-wl',rows.map(function(r){return r.el;})));}
    const done=[];
    allPOs.forEach(function(po){if(po)_qcsPkGroups(po.stockTransfers,'transferId').forEach(function(g){done.push({po:po,g:g});});});
    done.sort(function(a,b){return a.g.ts<b.g.ts?1:a.g.ts>b.g.ts?-1:0;});
    if(done.length)host.appendChild(qcsCard({title:'Booked lately',desc:'A booked note is a claim until Fulfilment counts it.',body:_qcsPkStnRows(done.slice(0,QCS_PK_LATELY))}));
    host.appendChild(qcsAct(back('Back','pk-home')));
    return;
  }
  const po=_qcsPkPo(arg);
  if(!po){host.appendChild(qcsAlert('warn',arg+' was not found','It may have been removed, or the link is wrong.'));host.appendChild(qcsAct(back('Choose a PO','pk-stn')));return;}
  const avail=poToBarcodeBySize(po),ready=qcBarcodeReadyBySize(po),sent=poTransferredBySize(po),groups=_qcsPkGroups(po.stockTransfers,'transferId'),key='pk-stn-'+po.id;
  const d=qcsDraft(key,function(){return{n:{},last:''};});
  const last=groups.find(function(g){return g.id===d.last;});
  if(d.last){
    const pr=last?qcsAct(qcsBtn('Print '+d.last+' again',{kind:'outline',big:true,icon:'printer',on:function(e,b){_qcsPkPrintStn(po,last,b);}})):null;
    const a=qcsAlert('ok',d.last+' is booked'+(last?': '+_qcsPkPcs(last.total):''),'Hand the cartons over at the room door with the note. It is a claim until Fulfilment counts it.');
    host.appendChild(a);if(pr)host.appendChild(pr);
  }
  const sizes=PO_FLOW_SIZES.filter(function(z){return(ready[z]||0)>0||(sent[z]||0)>0;}),left=_mapTotal(avail);
  const sum=qcsEl('p','qcs-ro');
  const tell=function(){let n=0,bad=false;sizes.forEach(function(z){const x=_qcsPkWhole(d.n[z]);if(x===null||x>(avail[z]||0))bad=true;n+=x||0;});sum.textContent='In this note: '+_qcsPkPcs(n)+(bad?'. Check the sizes: one is not a whole number or is more than is ready.':'.');};
  const msg=_qcsPkMsg();
  const rows=sizes.map(function(z){
    const a=avail[z]||0,inp=a?qcsInput({sm:true,mode:'numeric',max:6,value:d.n[z]||'',placeholder:'0',label:'Size '+z+' in this note',on:function(v){d.n[z]=v;_qcsPkSay(msg,'');tell();}}):null;
    if(inp)inp.id='bc-in-'+z;
    return{a:po.code||'',z:z,r:ready[z]||0,t:sent[z]||0,l:a,i:inp||qcsBadge('ok','All sent')};
  });
  const body=rows.length?[qcsTable([{k:'a',label:'Article'},{k:'z',label:'Size'},{k:'r',label:'Passed by QC',num:true},{k:'t',label:'Already sent',num:true},{k:'l',label:'Ready now',num:true},{k:'i',label:'In this STN',num:true}],rows)]:[qcsEmpty('Nothing to send yet','QC has not passed any piece of this PO.')];
  if(left){tell();body.push(sum);body.push(msg);}
  host.appendChild(qcsCard({title:_qcsPkName(po),desc:left?'Count the pieces and type what is in the boxes. Not filled in for you.':rows.length?'Everything QC passed is booked.':null,body:body}));
  if(left){
    const b=qcsBtn('Book stock transfer',{ur:'بک کریں',big:true,disabled:!qcsCanSave()});
    b.addEventListener('click',function(){
      const r=_qcsPkRead(d.n,avail,'Type how many pieces go in this note.',function(z,n,m){return'Size '+z+': '+m+' ready, you typed '+n+'.';});
      _qcsPkSay(msg,r.error);if(r.error)return;
      const total=r.items.reduce(function(a,x){return a+x.qty;},0);
      const op=qcsOp(d,r.items),press={now:op.now,rnd:op.rand};   // the id of this press, new when the numbers change; it goes into the marker BEFORE the write (check.op)
      qcsSave({btn:b,key:key,label:'To book '+_qcsPkPcs(total)+' of '+po.id,
        check:{kind:'stn',po:po.fbKey,items:r.items,op:press,idem:'transfer:'+po.fbKey+':'+JSON.stringify(r.items)},
        run:async function(pin){const x=await qcsEar(function(){return window.bookTransfer(po.fbKey,{pin:pin,press:press});},{ok:/^(STN-\d+) (?:was already )?booked/,already:/already booked/});return x.ok?{ok:true,already:x.already,id:x.m[1]}:x;},
        saved:function(x){d.n={};d.last=x.id;delete d.op;},   // emptied at once: after it the page is read again, and what is typed meanwhile must stay
        toast:function(x){return x.already?x.id+' was already booked. Nothing was booked twice. Print it below.':x.id+' booked. The note is printing.';}
        });
    });
    host.appendChild(qcsSaveRow(b,key));
    const older=qcsNameNote(po,'the note');if(older)host.appendChild(qcsEl('p','qcs-ro',older));
  }
  if(groups.length)host.appendChild(qcsCard({title:'Notes booked for '+po.id,desc:'Booked means a claim until Fulfilment counts it.',body:_qcsPkStnRows(groups.map(function(g){return{po:po,g:g};}))}));
  host.appendChild(qcsAct(back('Choose another PO','pk-stn'),back('Packing work','pk-home')));
}

/* ── B-stock cartons ─────────────────────────────────────────────────── */
function _qcsPkBoxDlg(po,z,n){
  const d={n:'',c:''},key='pk-box-'+po.id+'-'+z,msg=_qcsPkMsg();
  const q=qcsInput({mode:'numeric',max:6,placeholder:'0',label:'Pieces into the carton',on:function(v){d.n=v;_qcsPkSay(msg,'');}});q.id='bs-qty-'+po.fbKey+'-'+z;
  const open=allBstockCartons.filter(function(c){return c.status!=='transferred';}).sort(function(a,b){return(b.no||0)-(a.no||0);});
  const s=qcsSelect({value:'',label:'Carton',options:[{v:'',label:'Choose a carton'}].concat(open.map(function(c){return{v:c._id,label:c.id};}),[{v:'__new__',label:'+ New carton'}]),on:function(v){d.c=v;_qcsPkSay(msg,'');}});s.id='bs-carton-'+po.fbKey+'-'+z;
  const b=qcsBtn('Box',{big:true,disabled:!qcsCanSave()});
  const older=qcsNameNote(po,'the carton line');
  const dlg=qcsDialog({title:'Box B-stock: '+po.id+', size '+z,text:_qcsPkPcs(n)+' waiting for a carton.',body:[qcsField('Pieces into the carton',q),qcsField('Carton',s),msg,qcsSaveRow(b,key),older?qcsEl('p','qcs-ro',older):null]});
  b.addEventListener('click',function(){
    const k=_qcsPkWhole(d.n);
    const e=k===null?'Type a whole number.':!k?'Type how many pieces go in.':k>n?'Only '+n+' waiting, you typed '+k+'.':!d.c?'Choose a carton, or a new one.':'';
    _qcsPkSay(msg,e);if(e)return;
    const op=qcsOp(d,{z:z,k:k,c:d.c}),press={now:op.now,rnd:op.rand};   // the id of this press, kept in the marker BEFORE the write
    qcsSave({btn:b,key:key,label:'To box '+_qcsPkPcs(k)+' of '+po.id+', size '+z,
      check:{kind:'box',po:po.id,size:z,qty:k,carton:d.c,named:po.flow===2,op:press,idem:'box:'+po.fbKey+':'+z+':'+d.c+':'+k},
      run:async function(pin){const x=await qcsMute(function(){return window.bstockAssign(po.fbKey,z,{pin:pin,press:press});});return x&&x.ok?{ok:true,id:x.cartonId}:x;},
      toast:function(x){return(x.already?'It was boxed already, into ':'Boxed into ')+x.id+'.';},done:function(){dlg.close();}});
  });
}
function _qcsPkOutDlg(c,items,tot){
  const key='pk-out-'+c._id,b=qcsBtn('Transfer out',{big:true,disabled:!qcsCanSave()});
  const dlg=qcsDialog({title:'Transfer '+c.id+' out?',text:_qcsPkPcs(tot)+' inside. This closes the carton: nothing more can go in, and it cannot be opened again.',
    body:[qcsTable([{k:'p',label:'PO'},{k:'a',label:'Article'},{k:'z',label:'Size'},{k:'q',label:'Pieces',num:true}],items.map(function(i){return{p:i.poId||'',a:i.productCode||i.article||'',z:i.size||'',q:i.qty||0};})),qcsSaveRow(b,key),]});
  b.addEventListener('click',function(){
    qcsSave({btn:b,key:key,label:'To transfer '+c.id+' out',
      check:{kind:'cartonout',id:c._id},
      run:async function(pin){const x=await qcsMute(function(){return window.bstockTransferCarton(c._id,{pin:pin,asked:true});});return x&&x.ok?{ok:true,already:!!x.already}:x;},
      toast:function(x){return x.already?c.id+' was already transferred out.':c.id+' is transferred out.';},done:function(){dlg.close();}});
  });
}
function _qcsPkBstock(host){
  host.appendChild(qcsHead('B-stock cartons','بی اسٹاک کارٹن','Put B-stock into a carton, print its sheet, then hand it over at the room door.'));
  if(!_qcsPkGate(host,_qcsPkPos())||!_qcsPkGate(host,_qcsPkStock()))return;
  const d=qcsDraft('pk-bstock',{all:false}),un=[];
  _bstockOpenPOs().forEach(function(po){const m=bstockUnassignedBySize(po);PO_FLOW_SIZES.forEach(function(z){if(m[z])un.push({po:po,z:z,n:m[z]});});});
  host.appendChild(qcsCard({title:'Unassigned B-stock',body:un.length?qcsTable([{k:'p',label:'PO'},{k:'z',label:'Size'},{k:'n',label:'Pieces',num:true},{k:'b',label:''}],un.map(function(x){
    return{p:_qcsPkName(x.po),z:x.z,n:x.n,b:qcsBtn('Box',{kind:'secondary',big:true,label:'Box '+x.po.id+' size '+x.z,on:function(){_qcsPkBoxDlg(x.po,x.z,x.n);}})};
  })):qcsEmpty('No B-stock waiting','Pieces that QC marks B-stock show here.')}));
  const cs=allBstockCartons.slice().sort(function(a,b){return((a.status==='transferred')-(b.status==='transferred'))||(b.no||0)-(a.no||0);});
  const shown=d.all?cs:cs.slice(0,QCS_PK_CARTON_STEP);
  const body=[cs.length?qcsTable([{k:'c',label:'Carton'},{k:'w',label:'Inside'},{k:'n',label:'Pieces',num:true},{k:'s',label:'Status'},{k:'b',label:''}],shown.map(function(c){
    const items=allBstockItems.filter(function(i){return i.cartonId===c._id;}),tot=items.reduce(function(a,i){return a+(Number(i.qty)||0);},0),out=c.status==='transferred';
    const what=items.slice(0,4).map(function(i){return(i.productCode||i.article||'')+' '+i.size+' '+i.qty;}).join(', ')+(items.length>4?' and '+(items.length-4)+' more':'');
    return{c:qcsEl('b','',c.id),w:what||'Empty',n:tot,s:out?qcsBadge('mute','Transferred'):qcsBadge('warn','Open'),b:qcsEl('div','qcs-row',[
      qcsBtn('Print PDF',{kind:'outline',big:true,label:'Print the sheet of '+c.id,on:function(e,b){const on=function(){b.disabled=false;};b.disabled=true;Promise.resolve(window.bstockPrintCarton(c._id)).then(on,on);}}),
      !out&&items.length?qcsBtn('Transfer out',{kind:'secondary',big:true,label:'Transfer '+c.id+' out',on:function(){_qcsPkOutDlg(c,items,tot);}}):null])};
  })):qcsEmpty('No cartons yet','Box some B-stock above to start one.')];
  if(cs.length>shown.length)body.push(qcsAct(qcsBtn('Show all '+cs.length+' cartons',{kind:'outline',on:function(){d.all=true;qcsRepaint(true);}})));
  host.appendChild(qcsCard({title:'Cartons',desc:'The QC manager\'s "received" sign-off is not in the app yet.',body:body}));
  host.appendChild(qcsAct(qcsBtn('Back',{kind:'outline',big:true,on:function(){qcsGo('pk-home');}})));
}

/* ── Older POs (made before the new flow; read and received the old way) ───────────────────────────────────────────── */
function _qcsPkOlderCard(po){
  const cut=poCutBySize(po),rec=poReceivedBySize(po),pend={},key='older-'+po.id,d=qcsDraft(key,function(){return{n:{}};}),msg=_qcsPkMsg(),ins=[];
  const sizes=PO_FLOW_SIZES.filter(function(z){return(cut[z]||0)>0||(rec[z]||0)>0;});
  const rows=sizes.map(function(z){
    pend[z]=Math.max(0,(cut[z]||0)-(rec[z]||0));
    let inp=null;
    if(pend[z]){inp=qcsInput({sm:true,mode:'numeric',max:6,value:d.n[z]||'',placeholder:'0',label:'Receive now '+po.id+' '+z,on:function(v){d.n[z]=v;_qcsPkSay(msg,'');}});ins.push({z:z,el:inp});}
    return{z:z,c:cut[z]||0,r:rec[z]||0,p:pend[z],i:inp||qcsBadge('ok','Complete')};
  });
  const b=qcsBtn('Record receipt',{ur:'وصولی درج کریں',big:true,disabled:!qcsCanSave()});
  b.addEventListener('click',function(){
    const r=_qcsPkRead(d.n,pend,'Type how many pieces arrived.',function(z,n,m){return'Size '+z+': '+m+' pending, you typed '+n+'. It cannot be more than Pending.';});
    _qcsPkSay(msg,r.error);if(r.error)return;
    const total=r.items.reduce(function(a,x){return a+x.qty;},0);
    const op=qcsOp(d,r.items),press={now:op.now,rnd:op.rand};   // the id of this press, kept in the marker BEFORE the write
    qcsSave({btn:b,key:key,label:'To record '+_qcsPkPcs(total)+' of '+po.id,
      check:{kind:'receipt',po:po.fbKey,items:r.items,op:press,idem:'older:'+po.fbKey+':'+JSON.stringify(r.items)},
      run:async function(pin){
        let now=null;try{now=await qcsFresh('pos',po.fbKey);}catch(e){}
        if(!now)return{ok:false,code:'unread',error:'The PO could not be read from the server. Nothing was saved. Try again.'};
        const c=poCutBySize(now),g=poReceivedBySize(now),lim={};   // somebody else may have received while the PIN box was open
        sizes.forEach(function(z){lim[z]=Math.max(0,(c[z]||0)-(g[z]||0));});
        const again=_qcsPkRead(d.n,lim,'',function(z,n,m){return'Size '+z+': only '+m+' pending now, you typed '+n+'. Somebody received pieces meanwhile. Nothing was saved.';});
        if(again.error)return{ok:false,code:'stale',error:again.error};
        ins.forEach(function(x){x.el.id='pack-in-'+x.z;});   // the writer reads these ids; only this card has them, and only now
        const x=await qcsEar(function(){return window.packRecord(po.fbKey,{pin:pin,press:press});},{ok:/^(Receipt recorded|Already saved: this receipt)/,already:/^Already saved/,after:function(){ins.forEach(function(x){x.el.removeAttribute('id');});}});
        return x.ok?{ok:true,already:x.already}:x;
      },
      saved:function(){d.n={};delete d.op;},
      toast:function(x){return _qcsPkPcs(total)+' of '+po.id+(x.already?' were recorded already. Nothing was added twice.':' recorded.');}});
  });
  const got=_qcsPkGroups(po.packingReceipts,'receiptId').slice(0,3);
  return qcsCard({title:[_qcsPkName(po),' ',qcsBadge('warn','Receiving')],desc:'Older PO, made before the new flow.',body:[
    qcsTable([{k:'z',label:'Size'},{k:'c',label:'Cut',num:true},{k:'r',label:'Received',num:true},{k:'p',label:'Pending',num:true},{k:'i',label:'Receive now',num:true}],rows),msg,qcsSaveRow(b,key),
    got.length?qcsEl('p','qcs-ro','Last receipts: '+got.map(function(g){return _qcsPkWhen(g.ts)+', '+g.by+': '+_qcsPkSizes(g.items);}).join('. ')+'.'):null]});
}
function _qcsPkOlder(host){
  host.appendChild(qcsHead('Older POs','پرانے پی او','POs made before the new flow.'));
  host.appendChild(qcsAlert('','These POs keep the old way','They are read and received as before. Nothing is moved to the new flow and no old record is changed.'));
  if(!_qcsPkGate(host,_qcsPkPos()))return;
  const all=_packOpenPOs(),d=qcsDraft('older-list',{q:'',n:QCS_PK_OLDER_STEP});
  if(!all.length)host.appendChild(qcsEmpty('No older POs left','Every older PO is fully received.'));
  else{
    const list=qcsEl('div','qcs-wl'),paint=function(){
      const q=d.q.trim().toLowerCase(),hit=q?all.filter(function(p){return[p.id,p.name,p.code].some(function(v){return String(v||'').toLowerCase().indexOf(q)>-1;});}):all;
      list.textContent='';
      hit.slice(0,d.n).forEach(function(p){list.appendChild(_qcsPkOlderCard(p));});
      if(!hit.length)list.appendChild(qcsEl('p','qcs-ro','Nothing matches.'));
      if(hit.length>d.n)list.appendChild(qcsAct(qcsBtn('Show more ('+(hit.length-d.n)+' left)',{kind:'outline',big:true,on:function(){d.n+=QCS_PK_OLDER_STEP;paint();}})));
    };
    if(all.length>3)host.appendChild(qcsField('Find a PO',qcsInput({value:d.q,placeholder:'PO number or article',on:function(v){d.q=v;paint();}})));
    paint();host.appendChild(list);
  }
  host.appendChild(qcsEl('p','qcs-ro','Receive now: type what arrived. It cannot be more than Pending. A PO leaves this list when every size is received.'+(QCS_MANAGERS.indexOf(qcsRole())>-1?' Older POs have no close button in the app today, so there is none here.':'')));
}

qcsRegister({id:'pk-home',render:_qcsPkHome});
qcsRegister({id:'pk-stn',draft:true,render:_qcsPkStn});
qcsRegister({id:'pk-bstock',draft:true,render:_qcsPkBstock});
qcsRegister({id:'older',draft:true,render:_qcsPkOlder});
