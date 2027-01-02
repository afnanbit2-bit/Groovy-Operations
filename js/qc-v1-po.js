/* QC flow v1: PO in QC (one PO: lots, bundles, entries, history; without a PO: a list to search). Names qcspo / _qcspo. Classic script, loaded after js/qc-v1-ui.js, whose
   header is the contract; the reason dialog is qcsmaAsk (js/qc-v1-manager.js). Nothing here runs while the switch is off.
   Who may void: _qcdCanVoid and _qcdCanVoidEntry (a manager of the older rules any time, the login that saved it for 24 hours), and the QC manager by qcv1VoidAnyOk. Undo: qcwVoidWho. phIsOwner for reopen,
   phqcCutActions for the cut. The cut dialogs are js/qc-confirms.js's own, drawn over this page through phqcSetHost; they save by themselves (one at a time, offline refused). */

const QCSPO_STEP=30;
const QCSPO_STEPS=Object.freeze([{k:'awaiting',label:'Waiting for the first lot'},{k:'receiving',label:'Receiving'},{k:'ready',label:'Ready'},{k:'short',label:'Short or over'},{k:'closed',label:'Closed'}]);
const QCSPO_HISTORY=Object.freeze({qc_receiving_started:'Receiving started',qc_lot_added:'Lot received',qc_lot_voided:'Lot voided',qc_cut_locked:'Cut locked',qc_cut_relocked:'Cut numbers replaced',qc_legacy_adopted:'Old receipts taken over',
  qc_closed:'Closed at QC',qc_closed_short:'Closed short or over',qc_reopened:'Reopened',qc_bundle_decision:'Bundle decision'});
const QCSPO_BUCKETS=Object.freeze({passed:'passed',rafu:'rafu',washing:'washing',alteration:'alteration',bstock:'B-stock',rework_to_barcode:'fixed',rework_to_bstock:'to B-stock'});

function _qcspoManages(){return['manager','opsmgr','owner'].indexOf(qcsRole())>-1;}
function _qcspoAny(po){return po.flow===2&&qcv1VoidAnyOk(_qcsUser(),undefined,_qcsNow());}   // the QC manager, the Operations Manager and the owners: any lot, any sort of a new-style PO
function _qcspoSizes(m){return Object.keys(m||{}).filter(function(k){return Number(m[k])>0;}).map(function(k){return k+' '+m[k];}).join(', ');}

/* ── the list ────────────────────────────────────────────────────────── */
function _qcspoRows(d,q){
  const s=String(q||'').trim(),rank={ready:0,short:1,receiving:2,toReceive:3,out:4,closed:5};
  return d.rows.filter(function(r){return s?qcdMatches(r.find||(r.find=Object.assign({},r,{bundles:_qcspoLotBundles(r)})),s):!r.closed;}).sort(function(a,b){return(rank[a.group]||0)-(rank[b.group]||0)||Number(b.id.slice(3))-Number(a.id.slice(3));});
}
function _qcspoLotBundles(r){
  const out=[];
  r.lots.forEach(function(l){if(l&&l.status==='live')(Array.isArray(l.bundles)?l.bundles:[]).forEach(function(b){if(b&&b.id!==undefined&&b.id!==null)out.push(String(b.id));});});
  return out;
}
function _qcspoChip(r){
  if(!r.readable)return qcsBadge('bad','Not read');
  const m=qcdCloseMath(r.rc),asked=phQcAsked(r.po);
  if(r.closed){const c=qcsClosed(r.rc,r.recon);return qcsBadge(c.off?'warn':'ok',c.word);}
  if(!(r.recv>0))return qcsBadge('mute',r.group==='out'?'At a vendor':'Waiting for the first lot');
  if(m&&m.over>0)return qcsBadge('bad','Over by '+m.over);
  if(m&&m.missing===0)return qcsBadge('ok','Exact count');
  return asked?qcsBadge('bad','Short by '+(m?m.missing:r.left)):qcsBadge('warn','Receiving');
}
function _qcspoList(host){
  host.appendChild(qcsHead('PO in QC','کیو سی میں پی او','One PO, its lots, bundles, entries and history. Find it by PO number, article or bundle number.'));
  const d=qcsData();
  if(!qcsDataGate(host,d))return;
  const f=qcsDraft('po:list',{q:'',n:QCSPO_STEP}),res=qcsEl('div','qcs-polist');
  const inp=qcsInput({value:f.q,label:'Search POs',placeholder:'PO number, article or bundle number',max:60,on:function(v){f.q=v;f.n=QCSPO_STEP;read();paint();}});
  inp.type='search';inp.id='qcspo-q';
  // bundle numbers are read only when a number is searched: one read per open PO, kept by the page
  function read(){
    if(!/^\s*\d+\s*$/.test(f.q)||typeof phqcLoadBundles!=='function')return;
    const todo=d.rows.filter(function(r){return!r.closed&&r.readable&&!_phqcBundles[r.id];});
    if(todo.length)Promise.all(todo.map(function(r){return phqcLoadBundles(r.id);})).then(paint,paint);
  }
  function paint(){
    _qcsClear(res);
    const l=_qcspoRows(d,f.q),s=f.q.trim(),note=_qcdBundleNote(d.rows,f.q);
    if(note)res.appendChild(qcsEl('p','qcs-ro',note.text.replace(/^○\s*/,'')));
    if(!l.length){res.appendChild(s?qcsEmpty('No PO found','Nothing in QC matches "'+s+'".'):qcsEmpty('No PO is in QC','A PO shows here when it reaches QC.'));return;}
    res.appendChild(qcsCard({body:qcsTable([{k:'po',label:'PO'},{k:'art',label:'Article'},{k:'n',label:'Counted of cut',num:1},{k:'st',label:'Status'},{k:'due',label:'Due'},{k:'act',label:''}],l.slice(0,f.n).map(function(r){
      const b=s?qcdBundleMatch(r.find,s):'';
      return{po:qcsEl('span','',[_qcsmaCell(qcsEl('b','',r.id)),b?' · bundle '+b:null]),art:(r.name||'No name')+(r.code?' ('+r.code+')':''),n:r.readable?r.recv+' of '+r.cut:'Not read',st:_qcspoChip(r),due:r.closed?'':r.due&&r.due.due?qcsDueText(r.due).replace(/^Due |\.$/g,''):'After the first lot',
        act:_qcsmaCell(qcsBtn('Open',{kind:'outline',label:'Open '+r.id,on:function(){qcsGo('po',r.id);}}))};
    }))}));
    if(l.length>f.n)res.appendChild(qcsAct(qcsEl('span','qcs-ro',f.n+' of '+l.length+' shown.'),qcsBtn('Show more',{kind:'outline',on:function(){f.n+=QCSPO_STEP;paint();}})));
  }
  host.appendChild(qcsField('Find a PO',inp,{hint:'Closed POs show only when you search.'}));
  host.appendChild(res);
  read();paint();
}

/* ── the saves ───────────────────────────────────────────────────────── */
function _qcspoRev(id){const p=qcsPo(id);return p.state==='ok'&&p.recon?p.recon.rev:null;}
function _qcspoNoName(id){const t=qcsNameNote(qcsPo(id).po,'the void');return t?[t]:[];}
function _qcspoVoidLot(id,l,no){
  const rev=_qcspoRev(id),lid=l.id||l.fbKey;
  return qcsmaAsk({key:'pov:'+lid,title:'Void Lot '+no+' of '+id,text:'The lot stays on file, struck through, with the reason. The history keeps who did it. Its bundles are counted again from zero.',check:{kind:'voidlot',id:lid},
    lines:[_qcsmaPcs(_qcsmaNum(l.total))+', '+(l.byName||l.by||'')+', '+_qcdStamp(l.at)+'.'].concat(_qcspoNoName(id)),min:PHQC_VOID_REASON_MIN,button:'Void lot',label:'To void Lot '+no+' of '+id,toast:'Lot voided.',
    run:function(x,pin){return phQcVoidLot(lid,x.reason,{expectedRev:rev,pin:pin});},again:function(){_qcspoVoidLot(id,l,no);},done:function(){_qcspoHistForget(id);}});
}
function _qcspoVoidEntry(id,e){
  const rev=_qcspoRev(id);
  return qcsmaAsk({key:'pov:'+e.id,title:'Void this entry',text:e.type==='disp'?'The pieces go back to "waiting to be sorted". Refused when they were already sent on, boxed or reworked.':'The lot stays on file, struck through, with the reason. The history keeps who did it. Its bundles are counted again from zero.',check:{kind:'voidentry',id:e.id},
    lines:[qcspoEntryText(e)+', '+(e.byName||e.by||'')+', '+_qcdStamp(e.at)+'.'].concat(_qcspoNoName(id)),min:PHQC_VOID_REASON_MIN,button:'Void entry',label:'To void an entry of '+id,toast:'Entry voided.',
    run:function(x,pin){return qcwVoidEntry(e.id,x.reason,{expectedRev:rev,pin:pin});},again:function(){_qcspoVoidEntry(id,e);},done:function(){_qcspoHistForget(id);}});
}
function _qcspoUndo(id,e){
  return qcsmaAsk({key:'pou:'+e.id,title:'Undo this rework result',text:'The pieces go back to rework. Refused when they were already sent on or boxed.',check:{kind:'undo',id:e.id},
    lines:[qcspoEntryText(e)+', '+(e.byName||e.by||'')+', '+_qcdStamp(e.at)+'.'],min:QCF_REASON_MIN,button:'Undo rework',label:'To undo a rework result of '+id,toast:'Rework result undone.',
    run:function(x,pin){return window.qcUndoRework(e.id,x.reason,{pin:pin});},done:function(){_qcspoHistForget(id);}});
}
function _qcspoReopen(id){
  const rev=_qcspoRev(id);
  return qcsmaAsk({key:'por:'+id,title:'Reopen '+id,text:'Only owners can reopen. The PO returns to QC and can be closed again.',check:{kind:'reopen',po:id},min:QCF_REASON_MIN,button:'Reopen PO',label:'To reopen '+id,toast:id+' reopened.',
    run:function(x,pin){return phQcReopen(id,{expectedRev:rev,reason:x.reason,pin:pin});},again:function(){_qcspoReopen(id);},done:function(){_qcspoHistForget(id);}});
}
// the cut dialogs of js/qc-confirms.js, drawn over this page
let _qcspoOv=null;
const _QCSPO_HOST=Object.freeze({
  paint:function(){
    if(_qcspoOv&&_qcspoOv.parentNode)_qcspoOv.parentNode.removeChild(_qcspoOv);
    _qcspoOv=null;
    const t=_phqcDlg&&qcsHere('po')?_qcdTile(_phqcDlg.poId):null;
    if(t){_qcspoOv=_phqcDlgNode(t,null);document.body.appendChild(_qcspoOv);}
    else{if(typeof phqcPosNow==='function')_qcd.pos=phqcPosNow();qcsRepaint(true);}
    _phqcFocusPending();
  },
  find:function(id){return _qcdTile(id);},
  opened:function(){}
});
function _qcspoCutRow(id){
  const t=_qcdTile(id),a=t?phqcCutActions(t,_qcsUser()):{},out=[];
  const one=function(act,text,ask){
    const st=a[act];if(!st)return;
    const b=qcsBtn(text,{kind:'outline',disabled:!st.on,on:function(){phqcSetHost(_QCSPO_HOST);_phqcFlash=null;ask(id,b.id);}});
    b.id='qcspo-'+act;out.push(b);
    if(!st.on){const w=qcsEl('span','qcs-ro');phI18nSet(w,phI18nD(st.why));out.push(w);}
  };
  one('lock','Lock cut',phqcLockAsk);one('relock','Replace the cut numbers',phqcRelockAsk);one('adopt','Take over old receipts',phqcAdoptAsk);
  return out;
}
// today's read-only check paints into #qcd-host; here that box sits in a dialog
// The check reads first and draws later, into #qcd-host, or over the whole page when that is gone. So when its box is closed during the read, the host stays, hidden, until the check is opened again.
function _qcspoCheck(){
  const old=document.getElementById('qcd-host');if(old)old.parentNode.removeChild(old);
  const h=qcsEl('div','qcs-classic',qcsEl('p','qcs-ro','Reading…'));h.id='qcd-host';
  const dlg=qcsDialog({title:'QC data check',wide:true,body:[h],onClose:function(){if(_qcdc.busy){h.hidden=true;document.body.appendChild(h);}}});
  h.addEventListener('click',function(e){if(e.target&&e.target.closest&&e.target.closest('.qcdc-head button'))dlg.close();});   // its own Close button
  qcdcOpen();   // still reading from before: that read draws here
  return dlg;
}

/* ── one PO ──────────────────────────────────────────────────────────── */
function _qcspoSteps(p){
  const m=qcdCloseMath(p.rc),off=!!m&&m.recv!==m.total,ph=p.rc.phase,asked=!!phQcAsked(p.po);
  const cur=ph==='closed'?'closed':ph==='awaiting_cut'||ph==='awaiting_qc'?'awaiting':m&&m.over>0?'short':ph==='receiving'?(asked?'short':'receiving'):ph;
  const at=QCSPO_STEPS.map(function(s){return s.k;}).indexOf(cur);
  return qcsEl('div','qcs-step',QCSPO_STEPS.map(function(s,i){
    const passed=i<at&&!(s.k==='ready'&&off)&&!(s.k==='short'&&!off);
    const n=qcsEl('span',i===at?(cur==='closed'?'qcs-done':'qcs-cur'):passed?'qcs-done':'',s.label);
    if(i===at)n.setAttribute('aria-current','step');
    return n;
  }));
}
// the one next thing for this person on this PO: {text, btn}
function _qcspoNext(p,id){
  const ph=p.rc.phase,m=qcdCloseMath(p.rc),role=qcsRole(),q=phQcAsked(p.po),po=p.po;
  const sort=_mapTotal(qcPendingBySize(po)),rw=_mapTotal(qcInReworkBySize(po));
  const go=function(t,ur,to){return qcsBtn(t,{big:true,ur:ur,on:function(){qcsGo(to,id);}});};
  const work=role==='checker'||role==='viewer',mgr=_qcspoManages();
  if(!p.rc.ok)return{text:'The count could not be read, so there is no next step here. Tell the Operations Manager.'};
  if(ph==='awaiting_cut')return{text:'The cut of this PO is not recorded yet. It starts when cutting enters its numbers.'};
  if(ph==='awaiting_qc')return work?{text:'Nothing is counted yet.',btn:go('Count bundles','بنڈل گنیں','ck-recv')}:{text:'Nothing is counted yet. A checker counts the first bundles.'};
  if(ph!=='closed'){
    const nothing=!!m&&m.missing===0;
    if(mgr&&(q||nothing))return{text:q?(q.byName||q.by)+' asked you to close it.':'Everything is counted. It can be closed.',btn:go('Close the count','','mg-short')};
    if(mgr)return{text:'A checker is still counting: '+(m?_qcsmaPcs(m.missing)+' not in yet.':'')+' Close it only if the rest never comes.',btn:qcsBtn('Close the count',{big:true,kind:'outline',on:function(){qcsGo('mg-short',id);}})};
    if(q)return{text:'The manager was asked to close it on '+_qcdStamp(q.at)+'.'+(sort?' '+_qcsmaPcs(sort)+' can be sorted meanwhile.':''),btn:sort&&work?go('Sort','چھانٹی','ck-sort'):null};
    if(!nothing)return{text:(m?_qcsmaPcs(m.missing)+' not in yet.':'')+(sort?' '+_qcsmaPcs(sort)+' wait to be sorted.':''),btn:go('Count bundles','بنڈل گنیں','ck-recv')};
    if(sort)return{text:'Everything is counted: ask for the close on Bundles in. '+_qcsmaPcs(sort)+' wait to be sorted.',btn:go('Sort','چھانٹی','ck-sort')};
    return{text:'Everything is counted. Ask the manager to close it, on Bundles in.',btn:go('Ask for the close','','ck-recv')};
  }
  if(sort)return{text:_qcsmaPcs(sort)+' wait to be sorted.'+(work?'':' A checker sorts them.'),btn:work?go('Sort','چھانٹی','ck-sort'):null};
  if(rw)return{text:_qcsmaPcs(rw)+' in rework.'+(work?'':' A checker records the result.'),btn:work?go('Rework','دوبارہ کام','ck-rework'):null};
  return{text:'Sorted and closed. Nothing waits at QC.'};
}
function _qcspoHeader(p,id){
  const po=p.po,c=p.recon&&p.recon.status==='closed'?p.recon:null,ordered=_phOrderedQty(po),m=qcdCloseMath(p.rc),g=p.gate||{};
  const old=p.recon&&!c&&m&&!qcv1CloseOn(po,p.recon,_qcsUser());
  const line=function(x){return x?qcsEl('div','qcs-card-d',x):null;};
  const first=p.live.reduce(function(a,l){return typeof l.at==='number'&&(!a||l.at<a)?l.at:a;},0);
  const due=p.due||{},n=_qcspoNext(p,id),flash=_phqcFlash&&_phqcFlash.poId===id&&_phqcFlash.tone==='warn'?_phqcFlash:null;
  const fx=flash?qcsEl('p','qcs-ro'):null;if(fx){phI18nSet(fx,flash.text);fx.id='phaf-flash';fx.tabIndex=-1;}
  return qcsCard({title:id+' · '+(po.name||'No name')+(po.code?' ('+po.code+')':'')+' · ordered '+(ordered||'not recorded')+', cut '+(p.rc.ok&&p.rc.cut?p.rc.cut.total:'not read'),body:[
    fx,
    c?line(m?m.recv+' of '+m.total+' counted. '+qcsClosed(p.rc,c).word+'.':'The count could not be read.'):line(m?m.recv+' of '+m.total+' counted'+(m.over>0?', '+m.over+' over':m.missing>0?', '+m.missing+' to go':', exact')+'. '+(old?'Opened under the older rule: '+m.pct+' percent allowance ('+_qcsmaPcs(m.allow)+').':'No count allowance: any difference goes to the QC manager.'):p.rc.ok?'Nothing is counted yet. No count allowance: any difference goes to the QC manager.':'The count could not be read: '+(p.rc.why||'unknown reason')+'.'),
    c?line(qcsClosed(p.rc,c).by):line(due.due?[qcsEl('b','',qcsDueText(due).replace(/\.$/,'')),first?', '+QCF_POLICY_DEFAULTS.delayTargetDays+' working days after the first lot was received ('+qcsDayText(phDay(first))+').':'.']:qcsDueText(due)),
    g.away?qcsAlert('warn','Pieces are at a vendor',g.away):null,
    !c&&g.why?qcsAlert('warn','',g.why):null,
    _qcspoSteps(p),
    qcsWorkRow({title:'Next',text:n.text,btn:n.btn||null})]});
}
function _qcspoLots(p,id){
  const closed=p.rc.ok&&p.rc.phase==='closed',now=_qcsNow();let stuck=0;
  const rows=p.lots.slice().sort(function(a,b){return(a.at||0)-(b.at||0);}).map(function(l,i){
    const v=l.status==='void',may=!v&&!closed&&(_qcdCanVoid(l,now)||(l.status==='live'&&_qcspoAny(p.po))),named=Array.isArray(l.bundles)&&l.bundles.length;
    if(!v&&!closed&&!may)stuck++;
    return{lot:v?qcsEl('s','','Lot '+(i+1)):'Lot '+(i+1),n:_qcsmaNum(l.total),b:named?l.bundles.map(function(b){return b.id;}).join(', '):_qcspoSizes(l.sizes)||'None',by:l.byName||l.by||'',at:_qcdStamp(l.at),
      act:v?qcsEl('span','qcs-ro','Void: '+(l.voidReason||'no reason kept')):may?_qcsmaCell(qcsBtn('Void',{kind:'outline',sm:true,label:'Void Lot '+(i+1),on:function(){_qcspoVoidLot(id,l,i+1);}})):null};
  });
  return[qcsTable([{k:'lot',label:'Lot'},{k:'n',label:'Pieces',num:1},{k:'b',label:'Bundles'},{k:'by',label:'By'},{k:'at',label:'When'},{k:'act',label:''}],rows,{empty:'Nothing has been received yet.'}),
    closed&&rows.length?qcsEl('p','qcs-ro','A closed PO keeps its lots as they are. An owner can reopen it first.'):null,
    stuck&&qcsCanSave()?qcsEl('p','qcs-ro','A lot without a Void button was saved on another login, or more than 24 hours ago. The QC manager, the Operations Manager or an owner can void it.'):null];
}
function _qcspoBundles(p,id){
  const t=p.tickets;
  if(t.state!=='ok'){const h=qcsEl('div','qcs-lst');qcsDataGate(h,t);return[h];}
  const never=t.rows.filter(function(b){return b.recv===0&&!b.bySize;}).length;
  return[qcsTable([{k:'id',label:'Bundle'},{k:'z',label:'Size'},{k:'e',label:'Expected',num:1},{k:'r',label:'Received',num:1},{k:'c',label:'Status'}],t.rows.map(function(b){
    const c=b.bySize?qcsBadge('mute',b.status.text):b.recv===0?qcsBadge('mute',p.rc.phase==='closed'?'Never came':'Waiting'):b.gap===0?qcsBadge('ok','OK'):b.gap<0?qcsBadge('bad','Short '+(-b.gap)):qcsBadge('bad','Over '+b.gap);
    return{id:b.id,z:b.size,e:b.exp,r:b.recv,c:c};
  }),{empty:p.po.flow===2?'No bundle ticket was made for this PO.':'This PO is from before bundle tickets in QC.'}),
    never&&_qcspoManages()&&p.recon&&p.rc.phase!=='closed'&&p.po.flow===2?qcsAct(qcsBtn('Decide on a bundle that never came',{kind:'outline',on:function(){qcsGo('mg-bundles',id);}})):null];
}
// what an entry says. A rework result is not a sort, and an undo is not one either.
function qcspoEntryText(e){
  const n=_qcsmaPcs(_qcsmaNum(e.total)),z=e.size?' of '+e.size:'',own=/^other: (.*?)(?: \u00b7 |\s*\[emp |$)/.exec(e.note||'');
  const f=e.fault?', fault: '+(e.fault==='other'&&own&&own[1]?'other, '+own[1]:e.fault==='mixed'?'more than one':QCS_FAULT_LABELS[e.fault]||e.fault):'';
  if(e.type==='receive')return'Received '+n+(_qcspoSizes(e.sizes)?' ('+_qcspoSizes(e.sizes)+')':'');
  if(e.type==='disp')return'Sorted '+n+z+' ('+Object.keys(e.buckets||{}).map(function(k){return e.buckets[k]+' '+(QCSPO_BUCKETS[k]||k);}).join(', ')+')'+f;
  const out=e.outcome==='failed'?'failed, to B-stock':e.outcome==='fixed'?'fixed':e.outcome||'recorded';
  if(e.type==='rework')return'Rework '+out+': '+n+z+(e.from?', from '+(QCSPO_BUCKETS[e.from]||e.from):'')+f;
  if(e.type==='rework_undo')return'Rework result taken back: '+n+z;
  return String(e.type||'Entry').replace(/_/g,' ')+': '+n+z;
}
function _qcspoEntries(p,id){
  const E=qcsEntries(id);
  if(E.state!=='ok'){const h=qcsEl('div','qcs-lst');qcsDataGate(h,E);return[h];}
  const closed=p.rc.ok&&p.rc.phase==='closed',now=_qcsNow(),u=_qcsUser(),undone={};
  E.rows.forEach(function(e){if(e.type==='rework_undo'&&e.undoes)undone[e.undoes]=e;});   // the entry itself stays live: the undo is a row of its own
  const rows=E.rows.slice().sort(function(a,b){return(a.at||0)-(b.at||0);}).map(function(e){
    const back=undone[e.id],v=e.status==='void'||!!back,t=qcspoEntryText(e);let act=null;
    if(back)act=qcsEl('span','qcs-ro','Taken back'+(back.reason?': '+back.reason:''));
    else if(v)act=qcsEl('span','qcs-ro','Void'+(e.voidedBy?' by '+(e.voidedByName||e.voidedBy):'')+(e.voidReason?': '+e.voidReason:''));
    else if((e.type==='receive'||e.type==='disp')&&(_qcdCanVoidEntry(e,closed,now)||(e.status==='live'&&!(e.type==='receive'&&closed)&&_qcspoAny(p.po))))act=_qcsmaCell(qcsBtn('Void',{kind:'outline',sm:true,label:'Void: '+t,on:function(){_qcspoVoidEntry(id,e);}}));
    else if(e.type==='rework'&&_qcspoManages()&&qcwVoidWho(e,u,now,false)==='')act=_qcsmaCell(qcsBtn('Undo',{kind:'outline',sm:true,label:'Undo: '+t,on:function(){_qcspoUndo(id,e);}}));
    return{at:_qcdStamp(e.at),who:e.byName||e.by||'',what:v?qcsEl('s','',t):t,act:act};
  });
  return[qcsTable([{k:'at',label:'Time'},{k:'who',label:'Who'},{k:'what',label:'What'},{k:'act',label:''}],rows,{empty:'No entries yet. What is counted, sorted or reworked shows here.'}),
    qcsRole()==='manager'&&rows.length?qcsEl('p','qcs-ro','You can void any count or sort. A rework result of somebody else is undone by the Operations Manager or an owner.'):null];
}
let _qcspoHist={login:'',id:'',state:'',rows:[],error:'',cut:false};
function _qcspoHistForget(id){if(typeof phHistoryForget==='function')phHistoryForget(id);_qcspoHist.id='';}
function _qcspoHistory(p,id){
  const rev=(p.recon?p.recon.rev:0)+':'+(p.po.qcEntryCount||0),key=id+'@'+rev,u=_qcsUser();   // read again when the PO moved
  if(_qcspoHist.id!==key||_qcspoHist.login!==u){
    const H=_qcspoHist={login:u,id:key,state:'loading',rows:_qcspoHist.login===u&&_qcspoHist.id.split('@')[0]===id?_qcspoHist.rows:[],error:'',cut:false};
    phHistoryOf(id,{force:true}).then(function(r){
      if(H!==_qcspoHist)return;
      H.state=r.ok?'ok':'error';H.rows=r.ok?r.rows:[];H.cut=!!r.truncated;H.error=r.ok?'':(r.text||'The history could not be read.');
      if(qcsHere('po'))qcsRepaint();
    });
  }
  const H=_qcspoHist;
  if(H.state==='error')return[qcsAlert('bad','Not read',H.error),qcsAct(qcsBtn('Try again',{on:function(){_qcspoHistForget(id);qcsRepaint(true);}}))];
  if(H.state==='loading'&&!H.rows.length){const h=qcsEl('div','qcs-lst');qcsDataGate(h,{state:'loading'});return[h];}
  return[qcsTable([{k:'at',label:'When'},{k:'what',label:'What'},{k:'who',label:'Who'}],H.rows.map(function(h){
    const d=h.data||{},w=QCSMA_DECISIONS[d.decision],t=QCSPO_HISTORY[h.type]||String(h.type||'').replace(/_/g,' ').replace(/^./,function(c){return c.toUpperCase();});
    const more=h.type==='qc_bundle_decision'?' ('+(w?w.label:d.decision)+'): bundle '+(d.bundles||[]).join(', '):d.cause?', '+(QCD_CLOSE_CAUSE_LABELS[d.cause]||d.cause):'';
    return{at:_qcdStamp(h.at),what:t+more+(h.reason?'. '+h.reason:''),who:d.person||h.byName||h.by||''};
  }),{empty:'No history is kept for this PO.'}),H.cut?qcsEl('p','qcs-ro','Only the newest '+H.rows.length+' lines are shown.'):null];
}
function _qcspoOne(host,id){
  host.appendChild(qcsHead('PO in QC','کیو سی میں پی او'));
  const back=qcsAct(qcsBtn('All POs in QC',{kind:'outline',on:function(){qcsGo('po');}}));
  const p=qcsPo(id);
  if(!qcsDataGate(host,p)){host.appendChild(back);return;}
  host.appendChild(_qcspoHeader(p,id));
  const d=qcsDraft('po:'+id,{tab:'lots'});
  host.appendChild(qcsTabs({value:d.tab,options:[{v:'lots',label:'Lots'},{v:'bund',label:'Bundles'},{v:'ent',label:'Entries'},{v:'his',label:'History'}],on:function(v){d.tab=v;qcsRepaint(true);}}));
  const pane=qcsEl('div','qcs-lst',(d.tab==='bund'?_qcspoBundles:d.tab==='ent'?_qcspoEntries:d.tab==='his'?_qcspoHistory:_qcspoLots)(p,id));
  pane.setAttribute('role','tabpanel');
  host.appendChild(pane);
  const own=typeof phIsOwner==='function'&&phIsOwner(_qcsUser()),acts=_qcspoManages()?_qcspoCutRow(id):[];
  if(own&&p.rc.phase==='closed')acts.push(qcsBtn('Reopen',{kind:'outline',on:function(){_qcspoReopen(id);}}));
  if(qcdcCan())acts.push(qcsBtn('QC data check',{kind:'outline',on:_qcspoCheck}));
  if(acts.length){host.appendChild(qcsEl('div','qcs-divider'));host.appendChild(qcsEl('div','qcs-act',[qcsEl('span','qcs-ro','Manager and owner only:')].concat(acts)));}
  host.appendChild(back);
}
qcsRegister({id:'po',draft:true,render:function(host,arg){if(arg)_qcspoOne(host,arg);else _qcspoList(host);}});
