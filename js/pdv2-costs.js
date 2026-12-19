/* pdv2-costs (Dec 2026, Project Denim v2 phase 5): COST ITEMS, COST PROPOSALS and Babar's approval. Classic script, one shared scope: EVERY global starts with pdv2cs / _pdv2cs / PDV2CS.
   Built with createElement and textContent only. CSS: the `.pdv2-` rules in the `project-denim` block of css/main.css (tokens only).
   Model (plan-v2 section 3, simplified, say so): the cost items are the eight statement constants (PD_STMT_KEYS in js/project-denim.js). VERSION 1 of each is project_denim_settings/main (or the built-in default
   when that document is missing), seen as-is, never migrated or edited. Every later version IS an approved proposal: there is no separate versions collection to keep in step, so nothing but Babar's own
   decision can create one.
   Collection project_denim_cost_proposals/{ts-rand} (append-only; rules in firestore.rules, mirrored by PDV2CS_FIELDS): key, proposedAmount, fromAmount (what was in force on the effective day when proposed),
   effectiveFrom (PKT day), reason, proposedBy, proposedByName, at, status 'pending'. ONE move afterwards, once: status approved | rejected (decidedBy, decidedAt, decisionComment; the partner only) or withdrawn (the proposer).
   Subcollection events/{ts-rand}: type proposed | approved | rejected | withdrawn | comment, at, by, byName, pid, text (create only).
   State machine: pending -> approved | rejected | withdrawn. A decided proposal is final; a new one is made instead.
   Month closes (plan-v2 recommends snapshots + adjustment lines): NOT built, the simpler variant is used. A proposal's effective day may not be before the first day of the current PKT month, and an approved change applies from
   max(effective day, first day of the month it was DECIDED in). So no past month's statement can ever change; an open month recomputes live. Snapshot docs and adjustment lines stay a later step.
   Statements: pdStmtBuild asks pdv2csStmtSetAt for the values in force on each unit's CPR day (null when no approved proposal exists, i.e. today's numbers exactly). */
const PDV2CS_COLLECTION='project_denim_cost_proposals';
const PDV2CS_FIELDS=['key','proposedAmount','fromAmount','effectiveFrom','reason','proposedBy','proposedByName','at','status'];
const PDV2CS_DECISION_KEYS=['status','decidedBy','decidedAt','decisionComment'];
const PDV2CS_EVENT_FIELDS=['type','at','by','byName','pid','text'];
const PDV2CS_EVENT_TYPES=['proposed','approved','rejected','withdrawn','comment'];
const PDV2CS_STATUS_TEXT={pending:'Pending approval',approved:'Approved',rejected:'Rejected',withdrawn:'Withdrawn'};
function pdv2csCanPropose(u){return pdv2rlCan('costPropose',u);}
function pdv2csCanDecide(u){return pdv2rlCan('costDecide',u);}
function pdv2csMonthStart(day){return/^\d{4}-\d{2}-\d{2}$/.test(String(day||''))?day.slice(0,7)+'-01':'';}
function pdv2csAmountOk(key,n){
  const b=PD_STMT_BOUNDS[key];return!!b&&typeof n==='number'&&isFinite(n)&&n>=b[0]&&n<=b[1]&&Math.round(n*100)===n*100;
}
// The form -> the proposal document. today = PKT day; fromAmount = the value in force on the effective day now. Returns {ok, doc, problems}.
function pdv2csBuild(f,user,userName,now,today,fromAmount){
  const problems=[],key=String(f&&f.key||'');
  if(PD_STMT_KEYS.indexOf(key)<0)problems.push('Item: choose one of the cost items.');
  const n=pdStmtParseAmount(f&&f.amount);
  if(key&&PD_STMT_KEYS.indexOf(key)>-1&&(n===null||!pdv2csAmountOk(key,n))){const b=PD_STMT_BOUNDS[key];problems.push('New amount: a number from '+b[0]+' to '+b[1]+' with at most two decimals.');}
  const eff=String(f&&f.effectiveFrom||'');
  if(!pdv2lgDayOk(eff))problems.push('Effective date: choose a day.');
  else if(eff<pdv2csMonthStart(today))problems.push('Effective date: it cannot be before '+pdv2csMonthStart(today)+' (the start of this month); earlier months are closed and never change.');
  const reason=String(f&&f.reason||'').trim();
  if(reason.length<3||reason.length>500)problems.push('Reason: 3 to 500 characters.');
  if(!pdv2csAmountOk(key,Number(fromAmount)))problems.push('The amount now in force could not be read.');
  if(problems.length)return{ok:false,doc:null,problems};
  return{ok:true,problems,doc:{key,proposedAmount:n,fromAmount:Number(fromAmount),effectiveFrom:eff,reason,proposedBy:String(user||''),proposedByName:String(userName||user||'').slice(0,60),at:now,status:'pending'}};
}
// The decision (partner: approved | rejected, a reject needs a comment) or the withdrawal (the proposer: withdrawn). Returns {ok, patch} or {ok:false, problem}.
function pdv2csDecisionPatch(status,comment,user,now){
  const c=String(comment==null?'':comment).trim();
  if(['approved','rejected','withdrawn'].indexOf(status)<0)return{ok:false,problem:'Unknown decision.'};
  if(c.length>500)return{ok:false,problem:'Comment: at most 500 characters.'};
  if(status==='rejected'&&c.length<3)return{ok:false,problem:'Say why in the comment (at least 3 characters) when rejecting.'};
  return{ok:true,patch:{status,decidedBy:String(user||''),decidedAt:now,decisionComment:c}};
}
// Who may make which move. role: 'owner' | 'partner'; proposer: whether the actor made the proposal.
function pdv2csMove(from,to,role,proposer){
  if(from!=='pending')return{ok:false,why:'A decided proposal is final: make a new proposal instead.'};
  if((to==='approved'||to==='rejected')&&role==='partner')return{ok:true,why:''};
  if(to==='withdrawn'&&role==='owner'&&proposer)return{ok:true,why:''};
  return{ok:false,why:to==='withdrawn'?'Only the owner who proposed it can withdraw it.':'Only Babar can approve or reject.'};
}
// The day an approved proposal starts to apply: its effective day, but never earlier than the month it was decided in (a closed month is never touched).
function pdv2csAppliedFrom(p){
  if(!p||p.status!=='approved')return'';
  const dd=pdPktDayOf(p.decidedAt),ms=pdv2csMonthStart(dd);
  return ms&&ms>p.effectiveFrom?ms:p.effectiveFrom;
}
// Versions per key: [{v, from, amount, proposalId}], version 1 = the settings document as it is (from '' = since forever). Only approved proposals add one.
function pdv2csVersions(baseSet,props){
  const out={};
  PD_STMT_KEYS.forEach(k=>{out[k]=[{v:1,from:'',amount:baseSet[k],proposalId:null}];});
  (props||[]).filter(p=>p&&p.status==='approved'&&out[p.key]&&pdv2csAmountOk(p.key,p.proposedAmount)&&pdv2csAppliedFrom(p))
    .sort((a,b)=>(pdv2csAppliedFrom(a)<pdv2csAppliedFrom(b)?-1:pdv2csAppliedFrom(a)>pdv2csAppliedFrom(b)?1:0)||((Number(a.decidedAt)||0)-(Number(b.decidedAt)||0))||(a._id<b._id?-1:1))
    .forEach(p=>{out[p.key].push({v:out[p.key].length+1,from:pdv2csAppliedFrom(p),amount:p.proposedAmount,proposalId:p._id||null});});
  return out;
}
// The settings values in force on a day (PKT): per key the latest version that has started by then. A version applies ON its first day.
function pdv2csSetAt(day,baseSet,props){
  const vs=pdv2csVersions(baseSet,props),set={};
  PD_STMT_KEYS.forEach(k=>{let a=vs[k][0].amount;vs[k].forEach(v=>{if(v.from&&v.from<=day)a=v.amount;});set[k]=a;});
  return set;
}
let _pdv2cs={props:{state:'idle',rows:[],err:'',denied:false},events:{},open:'',busy:false};
function _pdv2csApproved(){return _pdv2cs.props.state==='ok'?_pdv2cs.props.rows.filter(p=>p.status==='approved'):[];}
// For pdStmtBuild: a function day -> values, or null when nothing is approved (then the statement is the single settings set, exactly as before).
function pdv2csStmtSetAt(baseSet){
  const ap=_pdv2csApproved();
  if(!ap.length)return null;
  return day=>pdv2csSetAt(day,baseSet,ap);
}
function pdv2csSig(){return _pdv2csApproved().map(p=>p._id+':'+p.decidedAt).sort().join(',');}
function pdv2csErrText(e){return e&&e.code==='permission-denied'?PDV2LG_RULES_MSG:pdErrText(PDV2CS_COLLECTION,e);}
async function pdv2csLoad(){
  if(!pdv2rlTabOk('costs'))return;
  _pdv2cs.props.state='loading';
  try{
    const snap=await _pdRace(_pdRetry(()=>getDocs(collection(db,PDV2CS_COLLECTION))),PD_READ_MS*2);
    const rows=[];snap.forEach(d=>{const x=d.data();if(x&&PD_STMT_KEYS.indexOf(x.key)>-1)rows.push(Object.assign({},x,{_id:d.id}));});
    rows.sort((a,b)=>(Number(b.at)||0)-(Number(a.at)||0));
    _pdv2cs.props={state:'ok',rows,err:'',denied:false};
  }catch(e){_pdv2cs.props={state:'error',rows:[],err:pdv2csErrText(e),denied:!!(e&&e.code==='permission-denied')};}
  _pdPaint();
}
function _pdv2csMaybeLoad(){if(pdv2rlTabOk('costs')&&(_pdv2cs.props.state==='idle'||_pdv2cs.props.state==='error'))pdv2csLoad();}
function _pdv2csBase(){return pdStmtSettings(_pdStRaw()).v;}
function pdv2csNow(key,day){return pdv2csSetAt(day||pdPktDay(),_pdv2csBase(),_pdv2csApproved())[key];}
function _pdv2csEv(type,pid,user,name,now,text){return{type,at:now,by:user,byName:String(name||user).slice(0,60),pid,text:String(text||'').slice(0,500)};}
async function pdv2csPropose(form){
  if(!pdv2csCanPropose()||_pdv2cs.busy)return{ok:false,code:'forbidden'};
  const now=Date.now(),user=_pdSessionU(),name=(typeof session!=='undefined'&&session&&session.name)||user,today=pdPktDay();
  const key=String(form&&form.key||'');
  const b=pdv2csBuild(form,user,name,now,today,PD_STMT_KEYS.indexOf(key)>-1?pdv2csNow(key,String(form.effectiveFrom||today)):NaN);
  if(!b.ok)return{ok:false,code:'invalid',problems:b.problems};
  if(_pdOffline())return{ok:false,code:'offline',problems:['No connection. A proposal needs one (nothing was written).']};
  _pdv2cs.busy=true;
  const id=pdv2lgId(now);
  try{
    const wb=writeBatch(db);
    wb.set(doc(db,PDV2CS_COLLECTION,id),b.doc);
    wb.set(doc(db,PDV2CS_COLLECTION,id,'events',pdv2lgId(now+1)),_pdv2csEv('proposed',id,user,name,now,b.doc.reason));
    await wb.commit();
    _pdv2cs.busy=false;
    _pdv2cs.props={state:'ok',rows:[Object.assign({},b.doc,{_id:id})].concat(_pdv2cs.props.rows),err:'',denied:false};
    try{if(typeof logActivity==='function')logActivity('Denim cost change proposed',key+' to '+b.doc.proposedAmount+' from '+b.doc.effectiveFrom);}catch(_){}
    return{ok:true,id,doc:b.doc};
  }catch(e){_pdv2cs.busy=false;return{ok:false,code:e&&e.code==='permission-denied'?'denied':'failed',problems:[pdv2csErrText(e)]};}
}
// status: approved | rejected (partner) or withdrawn (the proposing owner). One batch: the decision fields and the audit event.
async function pdv2csDecide(id,status,comment){
  if(_pdv2cs.busy)return{ok:false,code:'busy'};
  const p=_pdv2cs.props.rows.filter(r=>r._id===id)[0];
  if(!p)return{ok:false,code:'gone',problems:['This proposal was not found.']};
  const user=_pdSessionU(),name=(typeof session!=='undefined'&&session&&session.name)||user;
  const role=pdv2csCanDecide()?'partner':(pdv2csCanPropose()?'owner':'');
  const mv=pdv2csMove(p.status,status,role,p.proposedBy===user);
  if(!mv.ok)return{ok:false,code:'forbidden',problems:[mv.why]};
  const now=Date.now(),d=pdv2csDecisionPatch(status,comment,user,now);
  if(!d.ok)return{ok:false,code:'invalid',problems:[d.problem]};
  if(_pdOffline())return{ok:false,code:'offline',problems:['No connection. Nothing was written.']};
  _pdv2cs.busy=true;
  try{
    const wb=writeBatch(db);
    wb.update(doc(db,PDV2CS_COLLECTION,id),d.patch);
    wb.set(doc(db,PDV2CS_COLLECTION,id,'events',pdv2lgId(now)),_pdv2csEv(status,id,user,name,now,d.patch.decisionComment));
    await wb.commit();
    _pdv2cs.busy=false;Object.assign(p,d.patch);delete _pdv2cs.events[id];
    try{if(typeof logActivity==='function')logActivity('Denim cost proposal '+status,p.key+' '+p.proposedAmount);}catch(_){}
    return{ok:true};
  }catch(e){_pdv2cs.busy=false;return{ok:false,code:e&&e.code==='permission-denied'?'denied':'failed',problems:[pdv2csErrText(e)]};}
}
async function pdv2csLoadEvents(id){
  _pdv2cs.events[id]={state:'loading',rows:[]};_pdPaint();
  try{
    const snap=await _pdRace(_pdRetry(()=>getDocs(collection(db,PDV2CS_COLLECTION,id,'events'))),PD_READ_MS);
    const rows=[];snap.forEach(d=>{const x=d.data();if(x)rows.push(x);});
    rows.sort((a,b)=>(Number(a.at)||0)-(Number(b.at)||0));
    _pdv2cs.events[id]={state:'ok',rows};
  }catch(e){_pdv2cs.events[id]={state:'error',rows:[],err:pdv2csErrText(e)};}
  _pdPaint();
}
/* ── render ───────────────────────────────────────────────────────────────── */
function _pdv2csMeta(k){return PD_STMT_META[k]||{label:k,unit:''};}
function _pdv2csAmt(k,n){const u=_pdv2csMeta(k).unit;return u==='%'?(Math.round(n*100)/100)+'%':'Rs '+(Math.round(n*100)/100).toLocaleString('en-US');}
function _pdv2csDay(d){return typeof pdDayText==='function'?(pdDayText(d)||d):d;}
function _pdv2csChip(st){return _pdv2El('span','pdv2-chip '+(st==='pending'?'warn':st==='approved'?'ok':'bad'),PDV2CS_STATUS_TEXT[st]||st);}
function _pdv2csProposalNode(p){
  const c=_pdv2El('div','pdv2-ov-card pdv2-cs-prop');
  const h=_pdv2El('div','pdv2-cs-h');h.appendChild(_pdv2El('b','',_pdv2csMeta(p.key).label));h.appendChild(_pdv2csChip(p.status));c.appendChild(h);
  c.appendChild(_pdv2El('div','pdv2-cs-num',_pdv2csAmt(p.key,p.fromAmount)+' → '+_pdv2csAmt(p.key,p.proposedAmount)+' · from '+_pdv2csDay(p.effectiveFrom)));
  c.appendChild(_pdv2El('div','pdv2-ov-note',p.reason+' Proposed by '+(p.proposedByName||p.proposedBy)+'.'+(p.decisionComment?' '+(p.status==='withdrawn'?'Withdrawn':'Babar')+': “'+p.decisionComment+'”':'')));
  if(p.status==='approved'&&pdv2csAppliedFrom(p)!==p.effectiveFrom)c.appendChild(_pdv2El('div','pdv2-ov-note','Applies from '+_pdv2csDay(pdv2csAppliedFrom(p))+': it was decided after its effective month began, and a closed month never changes.'));
  if(p.status==='pending'){
    if(pdv2csCanDecide())c.appendChild(_pdBtn('Review and decide','pd-btn-primary',()=>pdv2csDecideSheet(p._id)));
    else{
      c.appendChild(_pdv2El('div','pdv2-ov-note','Waiting for Babar to approve before it applies. Statements do not change until then.'));
      if(pdv2csCanPropose()&&p.proposedBy===_pdSessionU())c.appendChild(_pdBtn('Withdraw','',()=>pdv2csWithdrawSheet(p._id)));
    }
  }
  if(pdv2chCanUse())c.appendChild(pdv2chBtn('prop',p._id,'the '+_pdv2csMeta(p.key).label+' proposal'));
  const ev=_pdv2cs.events[p._id];
  const hb=_pdBtn(ev&&ev.state==='ok'?'Hide history':'History','',()=>{if(ev&&ev.state==='ok'){delete _pdv2cs.events[p._id];_pdPaint();}else pdv2csLoadEvents(p._id);});c.appendChild(hb);
  if(ev&&ev.state==='loading')c.appendChild(pdv2Skel(1));
  if(ev&&ev.state==='error')c.appendChild(_pdEl('div','pd-note warn',ev.err));
  if(ev&&ev.state==='ok'){const ul=_pdv2El('ul','pdv2-lg-list');ev.rows.forEach(r=>ul.appendChild(_pdv2El('li','pdv2-lg-row',_pdv2csDay(pdPktDayOf(r.at))+' · '+r.type+' · '+(r.byName||r.by)+(r.text?': '+r.text:''))));c.appendChild(ul);}
  return c;
}
function pdv2csProposeSheet(){
  if(!pdv2csCanPropose())return;
  const today=pdPktDay(),form=_pdv2El('form','pdv2-form');form.setAttribute('novalidate','');
  const sel=document.createElement('select');sel.className='pd-in';sel.setAttribute('name','key');
  PD_STMT_KEYS.forEach(k=>{const o=document.createElement('option');o.setAttribute('value',k);o.textContent=_pdv2csMeta(k).label;sel.appendChild(o);});
  const amt=_pdv2lgInput('text','amount','',{inputmode:'decimal','aria-label':'New amount',placeholder:'New amount'});
  const eff=_pdv2lgInput('date','effectiveFrom',today,{min:pdv2csMonthStart(today)});
  const why=_pdv2lgInput('text','reason','',{maxlength:'500',placeholder:'Why is it changing?'});
  form.appendChild(_pdv2lgField('Item',sel));form.appendChild(_pdv2lgField('New amount',amt));form.appendChild(_pdv2lgField('Effective from',eff));form.appendChild(_pdv2lgField('Reason',why));
  const live=_pdv2El('p','pdv2-ov-note');live.setAttribute('aria-live','polite');form.appendChild(live);
  const upd=()=>{const k=sel.value,n=pdStmtParseAmount(amt.value);live.textContent='In force now: '+_pdv2csAmt(k,pdv2csNow(k,eff.value||today))+(n===null?'':' → '+_pdv2csAmt(k,n))+'. It stays Pending until Babar approves; statements do not move before that.';};
  [sel,amt,eff].forEach(x=>{x.addEventListener('input',upd);x.addEventListener('change',upd);});upd();
  const err=_pdv2El('p','pd-msg err');err.setAttribute('role','alert');err.setAttribute('hidden','');form.appendChild(err);
  const go=_pdBtn('Send for approval','pd-btn-primary pdv2-block',()=>{});go.setAttribute('type','submit');form.appendChild(go);
  form.addEventListener('submit',async ev=>{
    ev.preventDefault();err.setAttribute('hidden','');go.disabled=true;
    const r=await pdv2csPropose({key:sel.value,amount:amt.value,effectiveFrom:eff.value,reason:why.value});go.disabled=false;
    if(!r.ok){err.textContent=(r.problems||['Not saved.']).join(' ');err.removeAttribute('hidden');return;}
    pdv2SheetClose();pdv2Toast('Sent to Babar for approval');_pdPaint();
  });
  pdv2SheetOpen('Propose cost change',form);amt.focus();
}
function pdv2csWithdrawSheet(id){
  const form=_pdv2El('form','pdv2-form');form.setAttribute('novalidate','');
  form.appendChild(_pdv2El('p','pdv2-ov-note','Withdraw this proposal? It stays in the history as withdrawn and never applies.'));
  const why=_pdv2lgInput('text','comment','',{maxlength:'500',placeholder:'Note (optional)'});form.appendChild(_pdv2lgField('Note',why));
  const err=_pdv2El('p','pd-msg err');err.setAttribute('role','alert');err.setAttribute('hidden','');form.appendChild(err);
  const go=_pdBtn('Withdraw proposal','pd-btn-primary pdv2-block',()=>{});go.setAttribute('type','submit');form.appendChild(go);
  form.addEventListener('submit',async ev=>{
    ev.preventDefault();go.disabled=true;const r=await pdv2csDecide(id,'withdrawn',why.value);go.disabled=false;
    if(!r.ok){err.textContent=(r.problems||['Not saved.']).join(' ');err.removeAttribute('hidden');return;}
    pdv2SheetClose();pdv2Toast('Proposal withdrawn');_pdPaint();
  });
  pdv2SheetOpen('Withdraw proposal',form);
}
// Babar's sheet: reachable only for the role that may decide (pdv2rlCan 'costDecide' = the Babar master login).
function pdv2csDecideSheet(id){
  const p=_pdv2cs.props.rows.filter(r=>r._id===id)[0];if(!p||!pdv2csCanDecide())return;
  const form=_pdv2El('form','pdv2-form');form.setAttribute('novalidate','');
  const c=_pdv2El('div','pdv2-ov-card');c.appendChild(_pdv2El('b','',_pdv2csMeta(p.key).label));
  c.appendChild(_pdv2El('div','pdv2-cs-num',_pdv2csAmt(p.key,p.fromAmount)+' → '+_pdv2csAmt(p.key,p.proposedAmount)+' · from '+_pdv2csDay(p.effectiveFrom)));
  c.appendChild(_pdv2El('div','pdv2-ov-note',p.reason));form.appendChild(c);
  const com=_pdv2lgInput('text','comment','',{maxlength:'500',placeholder:'Comment (needed to reject)'});form.appendChild(_pdv2lgField('Comment',com));
  const err=_pdv2El('p','pd-msg err');err.setAttribute('role','alert');err.setAttribute('hidden','');form.appendChild(err);
  const row=_pdv2El('div','pdv2-cs-btns');
  const act=async st=>{
    err.setAttribute('hidden','');const r=await pdv2csDecide(id,st,com.value);
    if(!r.ok){err.textContent=(r.problems||['Not saved.']).join(' ');err.removeAttribute('hidden');return;}
    pdv2SheetClose();pdv2Toast(st==='approved'?'Approved':'Rejected');_pdPaint();
  };
  const ok=_pdBtn('Approve','pd-btn-primary',()=>act('approved'));const no=_pdBtn('Reject','',()=>act('rejected'));
  row.appendChild(ok);row.appendChild(no);form.appendChild(row);
  pdv2SheetOpen('Review proposal',form);
}
function pdv2csItemSheet(key){
  const vs=pdv2csVersions(_pdv2csBase(),_pdv2csApproved())[key],ul=_pdv2El('ul','pdv2-lg-list');
  vs.slice().reverse().forEach(v=>ul.appendChild(_pdv2El('li','pdv2-lg-row','Version '+v.v+' · '+_pdv2csAmt(key,v.amount)+' · '+(v.from?'from '+_pdv2csDay(v.from):'the starting value (statement settings, as they were)'))));
  pdv2SheetOpen(_pdv2csMeta(key).label,ul);
}
function pdv2csSection(){
  const sec=_pdEl('section','pd-panel pdv2-costs');
  const hd=_pdSecHead(sec,'Costs: items and proposals');
  _pdSecInfo(sec,hd,'costs','The cost items the statement uses. Version 1 of each is what the statement settings held before this tab. A change is proposed by Afnan or Ammar, stays Pending until Babar approves it from his own login, and only then applies, from its effective date and never to a closed month. Rejected or pending changes never alter a statement. Every step is kept in the history.');
  if(_pdv2cs.props.state==='idle')pdv2csLoad(); // an error is retried by the Retry button, never by a repaint (that would loop)
  const P=_pdv2cs.props;
  if(P.state==='error')sec.appendChild(_pdAlert(P.denied?'Cost proposals are not available yet':'Cost proposals could not be read',P.err,pdv2csLoad));
  if(P.state==='idle'||P.state==='loading')sec.appendChild(pdv2Skel(2));
  const today=pdPktDay(),vs=pdv2csVersions(_pdv2csBase(),_pdv2csApproved()),pend=P.state==='ok'?P.rows.filter(p=>p.status==='pending'):[];
  const bar=_pdv2El('div','pdv2-lg-bar');
  if(pdv2csCanPropose())bar.appendChild(_pdBtn('Propose change','pd-btn-primary',pdv2csProposeSheet,P.state!=='ok'));
  else bar.appendChild(_pdv2El('p','pdv2-ov-note','Read-only for you. Cost changes are proposed by Afnan or Ammar.'));
  sec.appendChild(bar);
  if(pend.length)sec.appendChild(_pdv2El('p','pdv2-ov-note',pend.length+' proposal(s) waiting for Babar. The costs below are the approved ones only.'));
  sec.appendChild(_pdv2El('h3','pd-h3','Cost items in force today'));
  const ul=_pdv2El('ul','pdv2-lg-list');
  PD_STMT_KEYS.forEach(k=>{
    const cur=pdv2csNow(k,today),li=_pdv2El('li','pdv2-lg-row'),m=_pdv2El('div','pdv2-lg-m'),n=vs[k].length;
    const b=_pdBtn(_pdv2csMeta(k).label,'pdv2-cs-item',()=>pdv2csItemSheet(k));m.appendChild(b);
    m.appendChild(_pdv2El('span','pdv2-lg-s',(n>1?'effective from '+_pdv2csDay(vs[k][n-1].from):'starting value')+' · '+n+' version'+(n===1?'':'s')));
    li.appendChild(m);const a=_pdv2El('div','pdv2-lg-a');a.appendChild(_pdv2El('span','pdv2-lg-amt',_pdv2csAmt(k,cur)));
    if(pend.some(p=>p.key===k))a.appendChild(_pdv2El('span','pdv2-chip warn','Pending'));
    li.appendChild(a);ul.appendChild(li);
  });
  sec.appendChild(ul);
  if(P.state==='ok'){
    sec.appendChild(_pdv2El('h3','pd-h3','Proposals'));
    if(!P.rows.length)sec.appendChild(_pdEl('div','empty','No cost change has been proposed yet.'));
    P.rows.forEach(p=>sec.appendChild(_pdv2csProposalNode(p)));
  }
  const d=_pdPar&&_pdPar.state==='ok'&&_pdPar.data&&_pdPar.data.parcels;
  if(d){
    const r=pdv2lgRto(d,today),c=_pdv2El('div','pdv2-ov-card');
    c.appendChild(_pdv2El('h3','pdv2-ov-h','Return rate (computed)'));
    c.appendChild(_pdv2El('div','pdv2-cs-num','90 days: '+(r.d90.rate===null?'unavailable':_pdv2lgPct(r.d90.rate))+' · all time: '+(r.all.rate===null?'unavailable':_pdv2lgPct(r.all.rate))));
    c.appendChild(_pdv2El('div','pdv2-ov-note','Returned units / dispatched units. It replaces the term sheet\'s 16% vs 18%. The statement\'s RTO line still uses the cost item above until the exact model term is confirmed with Afnan.'));
    sec.appendChild(c);
  }
  return sec;
}
