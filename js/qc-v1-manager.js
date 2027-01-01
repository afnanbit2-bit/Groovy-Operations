/* QC flow v1: the QC manager's screens (mg-home, mg-short, mg-bundles, mg-pins). Names qcsma / _qcsma. Classic script, loaded after js/qc-v1-ui.js, whose header is the contract.
   Nothing here runs while the switch is off. Writers: phQcClose (js/ph-qc-write.js), window.qcRecordBundleDecision (js/qc-v1-write.js), qcv1PinAdmin (js/qc-v1-pin.js).
   What these screens say on purpose, because the code works that way today:
   - the ask bell rings only for the logins of phQcAskBells (PHQC_BELL_MANAGERS): "Bell is with" is read from there, not written down here;
   - a PO whose count was opened under the old rule keeps its 2 percent allowance (qcv1CloseOn false) and closes the old way (qcdClosePlan);
   - a decision can be saved for a bundle that NEVER arrived. For a bundle counted short there is no record to write yet, so that part reads "Not ready yet";
   - a bundle decision rings no bell.
   A PIN lives in its two password boxes only: never in a draft, a message or a log. */

const QCSMA_HIST_MS=60000,QCSMA_PIN_MS=60000;
const QCSMA_ROLE_WORDS=Object.freeze({qc_checker:'Checker',qc_manager:'QC manager',ops_manager:'Operations Manager',owner:'Owner'});
const QCSMA_DECISIONS=Object.freeze({hold:{label:'On hold',open:true,toast:'Put on hold.'},ask_production:{label:'Production is asked to look',open:true,toast:'Saved: production is asked to look.'},
  found:{label:'Found, waits for its count',open:false,toast:'Saved as found. The checker counts it again.'},remake:{label:'Remake, waits for the new bundle',open:false,toast:'Saved as remake.'},
  close_short:{label:'Close without it',open:false,toast:'Saved: close without it.'}});

function _qcsmaPcs(n){return n+(n===1?' piece':' pieces');}
function _qcsmaNum(n){return typeof n==='number'&&isFinite(n)?n:0;}
function _qcsmaBackRow(){return qcsAct(qcsBtn('Back',{kind:'outline',on:qcsBack}));}
function _qcsmaOld(u){return typeof phCanManage==='function'&&phCanManage(u)===true;}   // the managers of the older rules (the Operations Manager and the owners)
// logins -> "Operations Manager and owners": role words, each once
function _qcsmaRoles(users){
  const w=[];
  (users||[]).forEach(function(u){const r=qcfRoleOf(u),t=r==='owner'?'owners':QCSMA_ROLE_WORDS[r]||u;if(w.indexOf(t)<0)w.push(t);});
  return w.length<2?w.join(''):w.slice(0,-1).join(', ')+' and '+w[w.length-1];
}

/* ── one dialog with a reason (also used by js/qc-v1-po.js) ──────────────
   o {key, title, ur, text, lines:[node|text], min (0 = no reason box), reasonLabel, value, causes:bool, button, label, run(draft,pin), check (as in qcsSave), toast, done(res), fail(res), again()}
   What is typed is checked before the save starts (so before a PIN is asked) and kept in a draft until it is saved. `again` opens the same dialog on the newest numbers. */
function qcsmaAsk(o){
  const d=qcsDraft(o.key,{reason:o.value||'',cause:''}),err=qcsEl('div','qcs-err');
  err.setAttribute('role','alert');err.hidden=true;
  const say=function(t){err.textContent=t;err.hidden=!t;};
  const body=(o.lines||[]).map(function(x){return typeof x==='string'?qcsEl('p','qcs-ro',x):x;});
  if(o.min){const i=qcsInput({area:true,value:d.reason,max:500,on:function(v){d.reason=v;say('');}});body.push(qcsField(o.reasonLabel||'Reason',i,{req:'('+o.min+' or more characters)'}));}
  if(o.causes)body.push(qcsField('Cause',qcsSelect({value:d.cause,options:[{v:'',label:'Choose a cause'}].concat(QCF_CLOSE_CAUSES.map(function(c){return{v:c,label:QCD_CLOSE_CAUSE_LABELS[c]||c};})),on:function(v){d.cause=v;say('');}}),{req:'(required)'}));
  const go=qcsBtn(o.button,{big:true}),row=qcsSaveRow(go,o.key);
  const no=qcsBtn('Cancel',{kind:'outline',big:true,on:function(){dlg.close();}});
  row.insertBefore(no,go);
  body.push(err,row);
  const dlg=qcsDialog({title:o.title,ur:o.ur,text:o.text,body:body});
  go.addEventListener('click',function(){
    if(o.min&&d.reason.trim().length<o.min){say('Write a reason of '+o.min+' or more characters.');return;}
    if(o.causes&&!d.cause){say('Choose a cause.');return;}
    say('');
    return qcsSave({btn:go,key:o.key,label:o.label,toast:o.toast,check:o.check,run:function(pin){return o.run({reason:d.reason.trim(),cause:d.cause},pin);},
      done:function(r){qcsDraftClear(o.key);dlg.close();if(o.done)o.done(r);},
      fail:function(r){
        if(o.fail)o.fail(r);
        if(row.scrollIntoView)row.scrollIntoView({block:'end'});   // on a phone the refusal is written below the edge of the box
        // the numbers under the dialog are old: this button may not be pressed again, the dialog is opened again on the new ones
        if(r.code==='stale'&&o.again){go.disabled=true;row.appendChild(qcsBtn('Look at the new numbers',{kind:'secondary',on:function(){dlg.close();o.again();}}));}
      }});
  });
  return dlg;
}

/* ── is it on the server? (the kinds of qcsCheck; 'reopen' and 'voidentry' are used by js/qc-v1-po.js) ── */
qcsCheck('close',async function(d){const r=await qcsFresh('po_qc_recon',d.po);return{saved:!!r&&r.status==='closed'};});
qcsCheck('reopen',async function(d){const r=await qcsFresh('po_qc_recon',d.po);return{saved:!!r&&r.status!=='closed'};});
qcsCheck('voidentry',async function(d){const e=await qcsFresh('po_qc_entries',d.id);return{saved:!!e&&e.status==='void'};});
qcsCheck('decision',async function(d){return{saved:!!await qcsFresh('pos',d.po,'history',d.id)};});

/* ── counts to close ─────────────────────────────────────────────────── */
// A count waits when a checker asked about it, or when everything that was cut is in (exact or over): nothing more comes, so somebody closes it.
function _qcsmaWaits(r){
  if(r.closed||!r.readable||!r.recon||!(r.recv>0)||!r.po||r.po.flow!==2)return false;
  const m=qcdCloseMath(r.rc);
  return!!phQcAsked(r.po)||(!!m&&m.missing===0);
}
function qcsmaCounts(d){return d.rows.filter(_qcsmaWaits).sort(function(a,b){const x=phQcAsked(a.po),y=phQcAsked(b.po);return(x?x.at:Infinity)-(y?y.at:Infinity)||(a.id<b.id?-1:1);});}
/* What closing this PO means for this login: {ok, kind:'exact'|'short'|'over', needs (a reason), cause, button, why, drop, value, old}
   v1 = the new rule (0 percent, qcfCloseAuthority decides); otherwise today's plan, which also decides who. */
function qcsmaClosePlan(r,u){
  const m=qcdCloseMath(r.rc),g=qcdGate(r.po),v1=qcv1CloseOn(r.po,r.recon,u),no=function(why){return{ok:false,why:why,old:!v1};};
  if(r.closed)return no('This PO is closed already.');
  if(!r.recon||!m||!(r.recv>0))return no('Nothing has been counted on this PO yet, so there is nothing to close.');
  const old=qcdClosePlan(r.rc,u,g),names=g.undone&&g.undone.length?vgpNames(g.undone):'';
  if(g.away)return no(g.away);
  if(names&&!_qcsmaOld(u))return no(g.why+' If that work is not needed, the Operations Manager or an owner closes the PO with a reason.');
  const kind=m.recv===r.cut?'exact':m.recv<r.cut?'short':'over',word=kind==='exact'?'Close as Ready':kind==='over'?'Close over':'Close short';
  const out={ok:true,kind:kind,needs:kind!=='exact',cause:kind!=='exact',button:word,why:'',drop:names,old:!v1,value:r.rc.lossClose?g.lost||'':''};
  if(!v1){
    if(old.kind==='blocked'||old.kind==='none')return no('This count was opened under the older rule (a '+m.pct+' percent allowance). Outside that allowance only the Operations Manager or an owner can close it.');
    if(old.kind==='ready'){out.needs=false;out.cause=false;out.button='Close as Ready';}
    if(old.kind==='lost')out.cause=false;
  }
  if(names)out.needs=true;
  return out;
}
function _qcsmaDiff(r){const m=qcdCloseMath(r.rc);return!m?'Not read':m.over>0?m.over+' over':m.missing>0?m.missing+' short':'exact';}
function _qcsmaStatus(r){
  const m=qcdCloseMath(r.rc);
  if(!m)return qcsBadge('bad','Not read');
  return m.over>0?qcsBadge('bad','Over, needs manager'):m.missing>0?qcsBadge('bad','Short: goes to the QC manager'):qcsBadge('ok','Exact count');
}
// who the code really rings for an open question, less those who put it away
function _qcsmaBellWith(po){
  if(!phQcAsked(po))return'Nobody asked yet';
  const all=Object.keys(QCF_PEOPLE),now=all.filter(function(u){return phQcAskBells([po],u).length>0;});
  if(now.length)return _qcsmaRoles(now);
  return'Read by everyone it rang for';
}
function qcsmaCloseOpen(id){
  const d=qcsData(),r=d.get(id),u=_qcsUser();
  if(!r){if(typeof showToast==='function')showToast('The numbers of '+id+' are not read yet.','warn');return null;}
  const p=qcsmaClosePlan(r,u),m=qcdCloseMath(r.rc),key='mgc:'+id,rev=r.recon&&r.recon.rev;
  if(!p.ok)return qcsDialog({title:'Close '+id,text:p.why,body:[qcsAct(qcsBtn('Back',{kind:'outline',big:true,on:function(){if(_qcs.dlg)_qcs.dlg.close();}}))]});
  const kv=function(k,v){return qcsEl('div','',[qcsEl('div','qcs-k',k),qcsEl('div','qcs-v',v)]);};
  const lines=[qcsEl('div','qcs-kv',[kv('Cut',String(r.cut)),kv('Counted',String(r.recv)),kv('Difference',_qcsmaDiff(r))])];
  if(m.total!==r.cut)lines.push(_qcsmaPcs(r.cut-m.total)+' lost at a vendor, so '+m.total+' were expected.');
  if(p.old)lines.push('This count was opened under the older rule with a '+m.pct+' percent allowance ('+_qcsmaPcs(m.allow)+').'+(p.cause?' It is outside that allowance.':' It is inside that allowance, so it closes as Ready and no bell goes out.'));
  if(p.drop)lines.push(qcsAlert('warn',p.drop+' is not done','Close it now only if this work is not needed. Your reason is kept with the close.'));
  const word=p.button.replace('Close ','').toLowerCase();
  return qcsmaAsk({key:key,title:p.button+': '+id,
    text:p.needs?'Every short or over count needs a reason'+(p.cause?' and a cause.':'.'):p.old?'':'Exact count. Nothing else is needed.',
    lines:lines,min:p.needs?QCF_REASON_MIN:0,value:p.value,causes:p.cause,button:'Confirm close',label:'To close '+id,check:{kind:'close',po:id},
    run:function(x,pin){
      const o={expectedRev:rev,pin:pin};
      if(p.needs)o.reason=x.reason;
      if(p.cause)o.cause=x.cause;
      if(p.drop)o.drop=qcdGate(r.po).undone.map(function(j){return j.kind;});
      return phQcClose(id,o);
    },
    toast:function(res){const t=_qcsmaRoles(res.told);return id+' closed '+(word==='as ready'?'as Ready':word)+'.'+(t?' Bell sent to the '+t+'.':'');},
    fail:function(res){if((res.code==='job_undone'||res.code==='at_vendor')&&typeof gplReload==='function')Promise.resolve(gplReload({})).then(function(){qcsRepaint();},function(){});},   // the server knows more than this page does
    again:function(){qcsmaCloseOpen(id);}});
}
function _qcsmaCloseCell(r,u){
  const p=qcsmaClosePlan(r,u);
  if(!p.ok)return qcsEl('span','qcs-ro',p.why);
  return _qcsmaCell(qcsBtn(p.button,{big:true,kind:p.kind==='exact'||!p.cause?'secondary':'',label:p.button+' '+r.id,on:function(){qcsmaCloseOpen(r.id);}}));
}
// the action of a table row: one line, and on the right of the card on a phone
function _qcsmaCell(n){n.style.whiteSpace='nowrap';n.style.marginLeft='auto';n.style.marginTop='0';return n;}
function _qcsmaPoLink(id){const b=qcsBtn(id,{kind:'link',label:'Open '+id,on:function(){qcsGo('po',id);}});b.style.padding='0';return b;}
function _qcsmaShort(host,arg){
  host.appendChild(qcsHead('Short counts to close','کم گنتی','A checker counts and asks. You close it.'));
  const d=qcsData(),u=_qcsUser();
  if(!qcsDataGate(host,d)){host.appendChild(_qcsmaBackRow());return;}
  const list=qcsmaCounts(d),one=arg?d.get(arg):null;
  if(arg&&!one)host.appendChild(qcsAlert('warn','',arg+' is not in QC.'));
  else if(one&&one.closed)host.appendChild(qcsAlert('ok',arg+' is closed',one.recv+' of '+one.cut+' counted. '+qcsClosed(one.rc,one.recon).word+'. '+qcsClosed(one.rc,one.recon).by));
  if(one&&!one.closed){const i=list.indexOf(one);if(i>-1)list.splice(i,1);list.unshift(one);}   // the PO this screen was opened for stands first, asked or not
  const unread=qcsUnread(d);
  if(unread.length)host.appendChild(qcsUnreadAlert(unread));
  if(!list.length&&!unread.length)host.appendChild(qcsEmpty('Nothing to close','Every short, over or exact count is closed. A new count that waits for you shows here.'));
  else if(list.length)host.appendChild(qcsCard({body:qcsTable([{k:'po',label:'PO'},{k:'cut',label:'Cut',num:1},{k:'recv',label:'Counted',num:1},{k:'diff',label:'Difference'},{k:'by',label:'Asked by'},{k:'st',label:'Status'},{k:'bell',label:'Bell is with'},{k:'due',label:'Due'},{k:'act',label:''}],
    list.map(function(r){const q=phQcAsked(r.po);return{po:_qcsmaPoLink(r.id),cut:r.cut,recv:r.recv,diff:_qcsmaDiff(r),by:q?q.byName||q.by:'Nobody yet',st:_qcsmaStatus(r),bell:_qcsmaBellWith(r.po),due:qcsDueText(r.due).replace(/^Due |\.$/g,''),act:_qcsmaCloseCell(r,u)};}))}));
  const mine=phQcAskBells(list.map(function(r){return r.po;}).concat([{id:'PO-000',flow:2,packingReceipts:[],qcAsk:{at:1,recv:0,want:1,readBy:[]}}]),u).length>0;   // would a question ring on this login at all?
  host.appendChild(qcsEl('p','qcs-ro','There is no 2 percent allowance. Every short or over count comes to you, and every one of them needs a reason and a cause. A PO whose count was opened before this rule keeps its old allowance, and its close box says so. The QC manager, the Operations Manager or an owner can close; a checker only asks.'
    +(mine||!qcsCanSave()?'':' A question rings no bell on your login yet: look at this list.')));
  host.appendChild(_qcsmaBackRow());
}

/* ── missing or short bundles ────────────────────────────────────────── */
let _qcsmaHist={login:'',po:{}};   // the decisions already made, from pos/{id}/history: one bounded read per PO, again after a minute
function _qcsmaDecisions(id){
  const u=_qcsUser();
  if(_qcsmaHist.login!==u)_qcsmaHist={login:u,po:{}};
  const box=_qcsmaHist.po,h=box[id],now=Date.now();
  if(!h||(!h.busy&&now-h.at>QCSMA_HIST_MS)){
    const n=box[id]={state:h?h.state:'loading',rows:h?h.rows:[],error:h?h.error:'',at:now,busy:true};
    phHistoryOf(id,{force:true}).then(function(r){
      n.busy=false;n.at=Date.now();
      n.state=r.ok?'ok':'error';n.error=r.ok?'':(r.text||'The history could not be read.');
      if(r.ok)n.rows=r.rows.filter(function(x){return x.type==='qc_bundle_decision'&&x.data&&Array.isArray(x.data.bundles);});
      if(qcsHere('mg-home')||qcsHere('mg-bundles'))qcsRepaint();
    });
  }
  return box[id];
}
function _qcsmaForget(id){if(id)delete _qcsmaHist.po[id];else _qcsmaHist.po={};}
function _qcsmaLast(h,b){return h.rows.filter(function(x){return x.data.bundles.some(function(y){return qcfBundleKey(y)===qcfBundleKey(b);});})[0]||null;}   // newest first
// A bundle nobody counted is only MISSING when nothing more is expected (a checker asked about the count). Before that it is simply on its way.
// only: the one PO the screen was opened for: there every bundle that was never counted can be decided.
// -> {state, error, rows:[{po, b, kind:'missing'|'short', last, open}], wait:n}
function qcsmaBundles(d,only){
  const out={state:'ok',error:'',rows:[]};
  d.rows.forEach(function(r){
    if(out.state==='error'||r.closed||!r.readable||!r.po||r.po.flow!==2||!r.recon||(only?r.id!==only:!(r.recv>0)))return;
    const t=qcsPo(r.id).tickets;
    if(!t||t.state!=='ok'){if(t&&t.state==='error'){out.state='error';out.error=r.id+': '+t.error;}else out.state='loading';return;}
    const late=only===r.id||!!phQcAsked(r.po);
    const l=t.rows.filter(function(b){return!b.bySize&&b.exp>0&&(b.recv===0?late:b.recv<b.exp);});
    if(!l.length)return;
    const h=l.some(function(b){return b.recv===0;})?_qcsmaDecisions(r.id):{state:'ok',rows:[]};
    if(h.state==='error'){out.state='error';out.error=r.id+': '+h.error;return;}
    if(h.state==='loading'){out.state='loading';return;}
    l.forEach(function(b){
      const last=b.recv===0?_qcsmaLast(h,b.id):null,w=last&&QCSMA_DECISIONS[last.data.decision];
      out.rows.push({po:r,b:b,kind:b.recv===0?'missing':'short',last:last,open:!w||w.open});
    });
  });
  return out;
}
function _qcsmaLotOf(r,id){return(r.lots||[]).filter(function(l){return l&&l.status==='live'&&Array.isArray(l.bundles)&&l.bundles.some(function(b){return b&&qcfBundleKey(b.id)===qcfBundleKey(id);});})[0]||null;}
function _qcsmaSaveDecision(x,btn,key,decision,d,say){
  const po=x.po,b=x.b;
  if(!decision){say('Choose Found, Remake or Close without it.');return null;}
  if(d.note.trim().length<QCF_REASON_MIN){say('Write a reason of '+QCF_REASON_MIN+' or more characters.');return null;}
  say('');
  const op=qcsOp(d,[decision,d.note.trim()]);
  return qcsSave({btn:btn,key:key,check:{kind:'decision',po:po.id,id:phHistoryRowId(op.now,op.rand)},label:'To decide on bundle '+b.id+' of '+po.id,toast:QCSMA_DECISIONS[decision].toast,
    run:function(pin){
      const now=qcsPo(po.id);
      if(now.state!=='ok'||now.tickets.state!=='ok')return{ok:false,code:'unread',error:'The bundles of '+po.id+' are not read right now. Nothing was saved.'};
      const got=now.tickets.rows.filter(function(y){return y.recv>0;}).map(function(y){return y.id;});
      const o={tickets:[b.id],received:got,now:op.now,rand:op.rand};
      if(decision==='found')o.found=[{id:b.id,size:b.size}];
      return window.qcRecordBundleDecision(now.po,[b.id],decision,d.note.trim(),pin,o);
    },
    done:function(){qcsDraftClear(key);_qcsmaForget(po.id);}});
}
function _qcsmaBundleCard(x){
  const r=x.po,b=x.b,lot=_qcsmaLotOf(r,b.id),lots=(r.lots||[]).slice().sort(function(a,c){return(a.at||0)-(c.at||0);});
  const title=[_qcsmaPoLink(r.id),' · '+(lot?'Lot '+(lots.indexOf(lot)+1)+' · ':'')+'Bundle '+b.id+' · Size '+b.size];
  if(x.kind==='short'){
    return qcsCard({title:title,body:[
      qcsEl('p','',['Ticket says '+b.exp+'. '+(lot?lot.byName||lot.by||'The checker':'The checker')+' counted '+b.recv+'. ',qcsBadge('bad',(b.exp-b.recv)+' short')]),
      qcsEl('p','qcs-ro','Production looks for the missing '+(b.exp-b.recv===1?'piece':'pieces')+' first. If '+(b.exp-b.recv===1?'it turns':'they turn')+' up, the lot is voided and the bundle is counted again from zero. If not, the PO is closed short with a reason and a cause.'),
      qcsAct(qcsBtn('Open the PO',{big:true,kind:'secondary',on:function(){qcsGo('po',r.id);}}),qcsBtn('Close the count short',{big:true,kind:'outline',on:function(){qcsGo('mg-short',r.id);}})),
      qcsNotReady('A decision for a bundle that was counted short','Hold, ask production, found, remake and close without it can only be saved for a bundle that never arrived. Nothing is saved here for bundle '+b.id+'.')]});
  }
  const key='mgb:'+r.id+'/'+b.id,d=qcsDraft(key,{dec:'',note:''}),err=qcsEl('div','qcs-err');
  err.setAttribute('role','alert');err.hidden=true;
  const say=function(t){err.textContent=t;err.hidden=!t;};
  const w=x.last&&QCSMA_DECISIONS[x.last.data.decision];
  const quick=function(text,dec,kind){const q=qcsBtn(text,{big:true,kind:kind,on:function(){return _qcsmaSaveDecision(x,q,key,dec,d,say);}});return q;};
  const sv=qcsBtn('Save decision',{big:true,ur:'فیصلہ محفوظ کریں',on:function(){return _qcsmaSaveDecision(x,sv,key,d.dec,d,say);}});
  return qcsCard({title:title,body:[
    qcsEl('p','',['Ticket says '+b.exp+'. Nobody counted it. ',w?qcsBadge('warn',w.label):qcsBadge('bad','Waiting for your decision')]),
    x.last?qcsEl('p','qcs-ro',_qcsmaLastText(x.last)):null,
    qcsEl('p','qcs-ro','Production looks for the bundle first. You decide after.'),
    qcsField('Reason (5 or more characters)',qcsInput({value:d.note,max:500,placeholder:'for example found in cutting, in the wrong trolley',on:function(v){d.note=v;say('');}})),
    qcsAct(quick('Ask production to look','ask_production','secondary'),quick('Hold the bundle','hold','outline')),
    qcsEl('div','qcs-divider'),
    qcsEl('div','qcs-lbl','Your decision'),
    qcsSeg({label:'Your decision',value:d.dec,options:[{v:'found',label:'Found',kind:'pass'},{v:'remake',label:'Remake',kind:'rw'},{v:'close_short',label:'Close without it',kind:'bst'}],on:function(v){d.dec=v;say('');}}),
    err,qcsSaveRow(sv,key)]});
}
function _qcsmaLastText(h){return _qcdStamp(h.at)+', '+(h.byName||h.by||'')+': '+(h.data.note||h.reason||'');}
function _qcsmaBundlesScreen(host,arg){
  host.appendChild(qcsHead('Missing or short bundles','کم بنڈل','Found, remake, or close without it. Each needs a reason.'));
  const d=qcsData();
  if(!qcsDataGate(host,d)){host.appendChild(_qcsmaBackRow());return;}
  const l=qcsmaBundles(d,arg||''),unread=qcsUnread(d).filter(function(r){return!arg||r.id===arg;});
  if(unread.length)host.appendChild(qcsUnreadAlert(unread));
  if(arg)host.appendChild(qcsEl('p','qcs-ro',['Only '+arg+', with every bundle that was never counted. ',qcsBtn('Show all POs',{kind:'link',on:function(){qcsGo('mg-bundles');}})]));
  if(!(l.state==='error'?qcsDataGate(host,{state:'error',error:l.error}):qcsDataGate(host,l))){host.appendChild(_qcsmaBackRow());return;}
  const open=l.rows.filter(function(x){return x.open;}),done=l.rows.filter(function(x){return!x.open;});
  if(!open.length&&!unread.length)host.appendChild(qcsEmpty('No missing or short bundles','Every bundle is decided. A new stopped bundle shows here.'));
  open.forEach(function(x){host.appendChild(_qcsmaBundleCard(x));});
  if(done.length)host.appendChild(qcsCard({title:'Decided, not finished yet',body:qcsTable([{k:'b',label:'Bundle'},{k:'d',label:'Decision'},{k:'w',label:'When, who and why'},{k:'n',label:'Next'}],done.map(function(x){
    const dec=x.last.data.decision;
    return{b:qcsEl('span','',[_qcsmaPoLink(x.po.id),' '+x.b.id+' · '+x.b.size+' · '+x.b.exp]),d:qcsBadge(dec==='close_short'?'mute':'warn',QCSMA_DECISIONS[dec].label),w:_qcsmaLastText(x.last),
      n:dec==='close_short'?qcsBtn('Close the count',{sm:true,kind:'outline',label:'Close the count of '+x.po.id,on:function(){qcsGo('mg-short',x.po.id);}}):dec==='found'?'A checker counts it':'A checker counts the new bundle'};
  }))}));
  host.appendChild(qcsEl('p','qcs-ro','Found: the checker counts it again. Remake: production makes a new bundle and the PO stays open until it arrives. Close without it: the missing pieces are written off when you close the count short. No bell goes to production or to the Operations Manager for these decisions yet: tell them yourself.'));
  host.appendChild(_qcsmaBackRow());
}

/* ── PINs ────────────────────────────────────────────────────────────── */
let _qcsmaPin={login:'',state:'',at:0,rows:[],error:'',busy:false};
// The server list, kept for a minute: a repaint never asks the server. force: after a reset or a new PIN.
function qcsmaPins(force){
  const u=_qcsUser();
  if(_qcsmaPin.login!==u)_qcsmaPin={login:u,state:'',at:0,rows:[],error:'',busy:false};
  const P=_qcsmaPin;
  if(!qcfCanReset(u)){P.state='error';P.error='Only a manager sees the PIN list.';return P;}
  if(!force&&(P.busy||(P.state&&Date.now()-P.at<QCSMA_PIN_MS)))return P;
  const turn=P.turn=(P.turn||0)+1;   // a forced read overtakes one that is still on its way: only the newest answer counts
  P.busy=true;if(!P.state||P.state==='error')P.state='loading';
  Promise.all([qcv1PinAdmin.people(),qcv1PinAdmin.status()]).then(function(a){
    if(turn!==P.turn)return;
    const bad=a.filter(function(r){return!r||!r.ok;})[0];
    if(bad!==undefined){P.state='error';P.error=bad&&bad.error||'The PIN list could not be read.';return;}
    const st={};a[1].people.forEach(function(s){if(s&&s.employeeId)st[s.employeeId]=s;});
    P.rows=a[0].people.map(function(p){const s=st[p.employeeId];return{id:p.employeeId,name:p.name,role:p.role,read:!!s,hasPin:!!s&&s.hasPin===true,locked:!!s&&s.locked===true};});
    P.state='ok';P.error='';
  },function(){if(turn===P.turn){P.state='error';P.error='The PIN list could not be read.';}}).then(function(){
    if(turn!==P.turn)return;
    P.busy=false;P.at=Date.now();
    if(P===_qcsmaPin&&(qcsHere('mg-home')||qcsHere('mg-pins')))qcsRepaint();
  });
  return P;
}
function _qcsmaPinWaits(P){return P.rows.filter(function(x){return x.locked||(x.read&&!x.hasPin);}).length;}
function _qcsmaPinSet(x){
  const key='mgp:'+x.id,mk=function(label){const n=qcsInput({mode:'numeric',max:6,label:label});n.type='password';n.setAttribute('autocomplete','new-password');return n;};
  const a=mk('New PIN'),b=mk('New PIN again'),err=qcsEl('div','qcs-err');
  err.setAttribute('role','alert');err.hidden=true;
  const say=function(t){err.textContent=t;err.hidden=!t;},wipe=function(){a.value='';b.value='';};
  [a,b].forEach(function(n){n.addEventListener('input',function(){say('');});});
  const go=qcsBtn('Save new PIN',{big:true}),row=qcsSaveRow(go,key);
  row.insertBefore(qcsBtn('Cancel',{kind:'outline',big:true,on:function(){dlg.close();}}),go);
  const dlg=qcsDialog({title:'New PIN: '+x.name,text:'Let '+x.name+' type it, or tell them the PIN. It is not shown here and cannot be looked up later.',onClose:wipe,
    body:[qcsField('New PIN',a,{hint:'4 to 6 digits. Not one digit repeated, not a run like 1234 or 4321, not a repeated pair.'}),qcsField('New PIN again',b),err,row]});
  go.addEventListener('click',function(){
    if(!/^\d{4,6}$/.test(a.value)){say('A PIN is 4 to 6 digits.');return;}
    if(qcfPinObvious(a.value)){say(QCF_PIN_OBVIOUS_MESSAGE);a.value='';b.value='';a.focus();return;}
    if(a.value!==b.value){say('The two PINs are not the same. Type them again.');b.value='';return;}
    return qcsSave({btn:go,key:key,label:'To set a PIN',toast:'New PIN saved for '+x.name+'.',run:function(){const v=a.value;return qcv1PinAdmin.set(x.id,v).then(function(r){wipe();return r;},function(e){wipe();throw e;});},
      done:function(){dlg.close();qcsmaPins(true);}});
  });
  return dlg;
}
function _qcsmaPinReset(x){
  return qcsmaAsk({key:'mgr:'+x.id,title:'Reset PIN: '+x.name,text:'The old PIN stops working at once. '+x.name+' cannot save anything until a new PIN is set.',
    button:'Reset PIN',label:'To reset a PIN',toast:'PIN of '+x.name+' reset. Set a new one now.',run:function(){return qcv1PinAdmin.reset(x.id);},
    done:function(){qcsmaPins(true);_qcsmaPinSet(x);}});
}
function _qcsmaPins(host){
  host.appendChild(qcsHead('PINs','پن'));
  const u=_qcsUser(),P=qcsmaPins();
  if(P.state==='error'){
    host.appendChild(qcsAlert('bad','Not read',P.error));
    if(qcfCanReset(u))host.appendChild(qcsAct(qcsBtn('Try again',{big:true,on:function(){qcsmaPins(true);qcsRepaint(true);}})));
  }else if(P.state!=='ok')qcsDataGate(host,{state:'loading'});
  else host.appendChild(qcsCard({body:qcsTable([{k:'who',label:'Person (role)'},{k:'pin',label:'PIN'},{k:'act',label:''}],P.rows.map(function(x){
    const may=qcfCanManagePin(u,x.id);
    return{   // the third roster role is the packer's, as qcsRole reads it
      who:x.name+' ('+(QCSMA_ROLE_WORDS[x.role]||(QCF_ROSTER_ROLES.indexOf(x.role)>-1?'Packer':x.role||'no role'))+')',
      pin:!x.read?qcsBadge('warn','Not read'):x.locked?qcsBadge('bad','Locked: 5 wrong tries'):x.hasPin?qcsBadge('ok','Works'):qcsBadge('warn','No PIN yet'),
      act:!may?qcsEl('span','qcs-ro','The Operations Manager or an owner resets this PIN.'):_qcsmaCell(qcsEl('div','qcs-act',[
        x.hasPin||x.locked?qcsBtn('Reset PIN',{big:true,kind:x.locked?'':'secondary',label:'Reset PIN of '+x.name,on:function(){_qcsmaPinReset(x);}}):null,
        qcsBtn(x.hasPin||x.locked?'Set new PIN':'Set PIN',{big:true,kind:x.hasPin||x.locked?'outline':'',label:'Set a new PIN for '+x.name,on:function(){_qcsmaPinSet(x);}})]))};
  }),{empty:'Nobody is on the PIN list.'})}));
  host.appendChild(qcsEl('p','qcs-ro','You reset a forgotten or shared PIN. You reset the PIN only; nothing else changes. Setting a new PIN also opens a locked one. The Operations Manager resets the QC manager\'s PIN and covers when they are away.'));
  host.appendChild(_qcsmaBackRow());
}

/* ── Needs you ───────────────────────────────────────────────────────── */
function _qcsmaHome(host){
  host.appendChild(qcsHead('Needs you','آپ کی ضرورت','Only things that wait for the QC manager. A tile shows a count and opens the screen where you act.'));
  const group=function(t){host.appendChild(qcsEl('div','qcs-lbl',t));};
  const d=qcsData();
  group('Counts and bundles');
  if(qcsDataGate(host,d)){
    const unread=qcsUnread(d).length,none=function(x){return unread&&!x?null:x;},c=qcsmaCounts(d).length,l=qcsmaBundles(d,''),n=l.state==='ok'?l.rows.filter(function(x){return x.open;}).length:null;
    host.appendChild(qcsTiles([{label:'Short counts to close',n:none(c),kind:c?'warn':'',go:'mg-short'},
      {label:'Missing or short bundles',n:l.state==='loading'?'…':none(n),kind:n?'bad':'',go:'mg-bundles'}]));
    if(unread)host.appendChild(qcsUnreadAlert(qcsUnread(d)));
    if(l.state==='error')host.appendChild(qcsAlert('bad','Bundles not read',l.error));
  }
  group('People and place');
  const P=qcsmaPins(),w=P.state==='ok'?_qcsmaPinWaits(P):null;
  host.appendChild(qcsTiles([{label:'PIN reset or locked',n:P.state==='loading'?'…':w,kind:w?'warn':'',go:'mg-pins'}]));
  if(P.state==='error')host.appendChild(qcsEl('p','qcs-ro',P.error));
  host.appendChild(qcsEl('div','qcs-divider'));
  host.appendChild(qcsAlert('','Checkers do not see this page','You close counts, decide on bundles and reset PINs on your own login. '+(qcsRole()==='manager'?'You also hold a PIN, for counting or sorting on the QC Team station.':'This is the QC manager\'s page: you cover it when they are away.'),'lock'));
}

qcsRegister({id:'mg-home',draft:true,render:_qcsmaHome});
qcsRegister({id:'mg-short',draft:true,render:_qcsmaShort});
qcsRegister({id:'mg-bundles',draft:true,render:_qcsmaBundlesScreen});
qcsRegister({id:'mg-pins',draft:true,render:_qcsmaPins});
