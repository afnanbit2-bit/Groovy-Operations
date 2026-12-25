/* pdv2-ledger (Dec 2026, Project Denim v2 phase 5): the PAYMENTS LEDGER (money paid to Babar), owed-to-Babar, ROI and the computed RTO rate.
   Classic script in the one shared scope: EVERY global here starts with pdv2lg / _pdv2lg / PDV2LG. Built with createElement and textContent only. CSS: the `.pdv2-` rules in the
   `project-denim` block of css/main.css (tokens only).
   Collection project_denim_payments/{ts-rand} (append-only; rules in firestore.rules, mirrored by PDV2LG_FIELDS):
     amount (whole rupees, int 1..100,000,000), paidOn (PKT day), method ('bank'|'cash'|'other'), reference, note, by, byName, at (ms), status 'posted' | 'void';
     a void adds voidedAt / voidedBy / voidedByName / voidReason to the SAME row (status posted -> void, once). Amounts are never edited and no row is ever deleted.
   Collection project_denim_intake (READ only here; the Phase 10 Excel import will append rows {qty, status?, ...}): units supplied. Empty or unreadable = null, shown as "Awaiting units supplied".
   Definitions (plan-v2 section 4): Earned = sum over every sold unit of Babar's recovery + his share (pdStmtBuild totals.receives, cost versions applied by CPR day, js/pdv2-costs.js);
   Owed = Earned - sum of POSTED payments (negative = "overpaid", never hidden); ROI to date = share / (1,500 x units sold); projected ROI = (share + avg share x unsold supplied units) / (1,500 x units supplied);
   RTO rate = returned units / dispatched units, rolling 90 days (PKT, 90 calendar days counting today) and all-time. Dispatch day = the PostEx booking day, else the order day (hypothesis: PostEx gives no dispatch date). */
const PDV2LG_COLLECTION='project_denim_payments';
const PDV2LG_INTAKE='project_denim_intake';
const PDV2LG_FIELDS=['amount','paidOn','method','reference','note','by','byName','at','status'];
const PDV2LG_VOID_KEYS=['status','voidedAt','voidedBy','voidedByName','voidReason'];
const PDV2LG_METHODS=[['bank','Bank transfer'],['cash','Cash'],['other','Other']];
const PDV2LG_MAX=100000000;
const PDV2LG_CAPITAL=1500; // Babar's cost recovery per unit supplied (the investment)
const PDV2LG_RTO_DAYS=90;
const PDV2LG_RULES_MSG='This needs the Firestore rules update (owner publishes from the Console).';
// Who may do what: js/pdv2-roles.js (pdv2rlCan 'paymentAdd' = owners and the accounts login, 'paymentVoid' = owners; mirror: the payments rules in firestore.rules).
function pdv2lgDayOk(d){return typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&!isNaN(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;}
function pdv2lgId(now){return String(now)+'-'+Math.random().toString(36).slice(2,6).padEnd(4,'0');}
// A payment form -> the document. whole rupees; the date may not be in the future (PKT). Returns {ok, doc, problems}.
function pdv2lgBuild(f,user,userName,now,today){
  const problems=[],t=String(f&&f.amount==null?'':f.amount).trim().replace(/,/g,'');
  const amount=/^\d{1,9}$/.test(t)?Number(t):null;
  if(amount===null||amount<1||amount>PDV2LG_MAX)problems.push('Amount: a whole number of rupees from 1 to '+PDV2LG_MAX.toLocaleString('en-US')+'.');
  const paidOn=String(f&&f.paidOn||'');
  if(!pdv2lgDayOk(paidOn))problems.push('Date: choose the day the money was paid.');
  else if(today&&paidOn>today)problems.push('Date: a payment cannot be dated in the future.');
  const method=String(f&&f.method||'bank');
  if(!PDV2LG_METHODS.some(m=>m[0]===method))problems.push('Method: bank, cash or other.');
  const reference=String(f&&f.reference||'').trim(),note=String(f&&f.note||'').trim();
  if(reference.length>60)problems.push('Reference: at most 60 characters.');
  if(note.length>200)problems.push('Note: at most 200 characters.');
  if(problems.length)return{ok:false,doc:null,problems};
  return{ok:true,problems,doc:{amount,paidOn,method,reference,note,by:String(user||''),byName:String(userName||user||'').slice(0,60),at:now,status:'posted'}};
}
function pdv2lgVoidPatch(reason,user,userName,now){
  const r=String(reason==null?'':reason).trim();
  if(r.length<3||r.length>500)return{ok:false,problem:'Give a reason of at least 3 characters (at most 500).'};
  return{ok:true,patch:{status:'void',voidedAt:now,voidedBy:String(user||''),voidedByName:String(userName||user||'').slice(0,60),voidReason:r}};
}
// Rows as read: anything that is not a well-formed row is left out and counted (never guessed into the sum).
function pdv2lgClean(rows){
  const ok=[];let bad=0;
  (rows||[]).forEach(r=>{
    const a=r&&r.amount;
    if(r&&Number.isInteger(a)&&a>=1&&(r.status==='posted'||r.status==='void'))ok.push(r);else bad++;
  });
  ok.sort((a,b)=>(b.paidOn<a.paidOn?-1:b.paidOn>a.paidOn?1:0)||((Number(b.at)||0)-(Number(a.at)||0)));
  return{rows:ok,bad};
}
function pdv2lgPaid(rows){return(rows||[]).reduce((n,r)=>n+(r&&r.status==='posted'&&Number.isInteger(r.amount)&&r.amount>0?r.amount:0),0);}
// Owed = earned - paid. earned null (parcels not loaded) -> owed null. state: 'owed' | 'settled' | 'overpaid'.
function pdv2lgOwed(earned,rows){
  const paid=pdv2lgPaid(rows),posted=(rows||[]).filter(r=>r&&r.status==='posted').length,voided=(rows||[]).filter(r=>r&&r.status==='void').length;
  if(typeof earned!=='number'||!isFinite(earned))return{earned:null,paid,owed:null,state:'unknown',posted,voided};
  const owed=earned-paid;
  return{earned,paid,owed,state:owed>0?'owed':owed<0?'overpaid':'settled',posted,voided};
}
// What Babar has earned on every sold unit so far: each month of the statement, each unit at the cost version of its CPR day. setAt(day) -> settings values (js/pdv2-costs.js) or omitted.
function pdv2lgEarned(parcels,raw,setAt){
  const t={earned:0,units:0,share:0,recovery:0,months:0};
  (typeof pdStmtMonths==='function'?pdStmtMonths(parcels):[]).forEach(m=>{
    const st=pdStmtBuild({parcels,month:m,raw,setAt});
    t.earned+=st.totals.receives;t.units+=st.totals.qty;t.share+=st.totals.babar;t.recovery+=st.totals.recovery;t.months++;
  });
  return t;
}
// Units supplied from the intake rows (void rows and bad quantities ignored). No usable rows = null: never a guess, never 0.
function pdv2lgSupplied(rows){
  let n=0,any=false;
  (rows||[]).forEach(r=>{const q=r&&r.qty;if(r&&r.status!=='void'&&Number.isInteger(q)&&q>0){n+=q;any=true;}});
  return any?n:null;
}
// ROI. share = Babar's profit share on the units sold (his cost recovery is NOT in it), unitsSold, unitsSupplied (null = not imported yet).
function pdv2lgRoi(o){
  const share=Number(o&&o.share),sold=Number(o&&o.unitsSold),sup=o&&o.unitsSupplied==null?null:Number(o.unitsSupplied);
  const out={toDate:null,projected:null,capitalSold:null,capitalSupplied:null,why:{toDate:'',projected:''}};
  if(!(sold>0)||!isFinite(share)){out.why.toDate='No unit is sold and settled yet.';out.why.projected='No unit is sold and settled yet.';return out;}
  out.capitalSold=PDV2LG_CAPITAL*sold;
  out.toDate=share/out.capitalSold;
  if(sup===null||!isFinite(sup)||!(sup>0)){out.why.projected='Awaiting units supplied.';return out;}
  if(sup<sold){out.why.projected='Units supplied ('+sup+') is below units sold ('+sold+'): check the supply import.';return out;}
  out.capitalSupplied=PDV2LG_CAPITAL*sup;
  out.projected=(share+(share/sold)*(sup-sold))/out.capitalSupplied;
  return out;
}
// RTO rate = returned units / dispatched units. Dispatched = every unit PostEx has taken (dispatched, out for delivery, delivered, returned). Windowed by the PostEx booking day, else the order day.
function pdv2lgRto(parcels,today){
  const mk=()=>({dispatched:0,returned:0,inflight:0,rate:null,inflightShare:null});
  const out={d90:mk(),all:mk(),today};
  const ok=pdv2lgDayOk(today),t0=ok?Date.parse(today+'T00:00:00Z'):0;
  (parcels||[]).forEach(p=>{
    const b=p&&p.bucket;if(b!=='dispatched'&&b!=='out'&&b!=='delivered'&&b!=='returned')return;
    const q=Number(p.babarQty);if(!(q>0))return;
    const day=pdv2lgDayOk(p.pxDay)?p.pxDay:(pdv2lgDayOk(p.day)?p.day:'');
    const add=w=>{w.dispatched+=q;if(b==='returned')w.returned+=q;if(b==='dispatched'||b==='out')w.inflight+=q;};
    add(out.all);
    if(day&&ok){const age=Math.round((t0-Date.parse(day+'T00:00:00Z'))/86400000);if(age>=0&&age<PDV2LG_RTO_DAYS)add(out.d90);}
  });
  [out.d90,out.all].forEach(w=>{if(w.dispatched>0){w.rate=w.returned/w.dispatched;w.inflightShare=w.inflight/w.dispatched;}});
  return out;
}
/* ── state, loaders, writes ───────────────────────────────────────────────── */
let _pdv2lg={pay:{state:'idle',rows:[],bad:0,err:'',denied:false},intake:{state:'idle',units:null,err:''},msg:null,busy:false,sheet:null,earnedKey:'',earned:null};
function pdv2lgErrText(e){
  if(e&&e.code==='permission-denied')return PDV2LG_RULES_MSG;
  return pdErrText(PDV2LG_COLLECTION,e);
}
async function pdv2lgLoad(){
  if(!pdv2rlTabOk('ledger'))return;
  _pdv2lg.pay.state='loading';
  try{
    const snap=await _pdRace(_pdRetry(()=>getDocs(collection(db,PDV2LG_COLLECTION))),PD_READ_MS*2);
    const rows=[];snap.forEach(d=>{const x=d.data();if(x)rows.push(Object.assign({},x,{_id:d.id}));});
    const c=pdv2lgClean(rows);
    _pdv2lg.pay={state:'ok',rows:c.rows,bad:c.bad,err:'',denied:false};
  }catch(e){_pdv2lg.pay={state:'error',rows:[],bad:0,err:pdv2lgErrText(e),denied:!!(e&&e.code==='permission-denied')};}
  try{
    const snap=await _pdRace(_pdRetry(()=>getDocs(collection(db,PDV2LG_INTAKE))),PD_READ_MS*2);
    const rows=[];snap.forEach(d=>{const x=d.data();if(x)rows.push(x);});
    _pdv2lg.intake={state:'ok',units:pdv2lgSupplied(rows),err:''};
  }catch(e){_pdv2lg.intake={state:'error',units:null,err:pdErrText(PDV2LG_INTAKE,e)};}
  _pdPaint();
}
function _pdv2lgMaybeLoad(){
  if(!pdv2rlTabOk('ledger'))return;
  if(_pdv2lg.pay.state==='idle'||_pdv2lg.pay.state==='error')pdv2lgLoad();
}
// Earned so far, memoised on what it depends on (parcels, settings, approved cost versions). null while the parcels are not loaded.
function pdv2lgEarnedNow(){
  const d=_pdPar&&_pdPar.state==='ok'&&_pdPar.data&&_pdPar.data.parcels;
  if(!d)return null;
  const key=[_pdPar.gen,_pdPar.at,_pdSt.set.state,typeof pdv2csSig==='function'?pdv2csSig():''].join('|');
  if(_pdv2lg.earnedKey!==key||!_pdv2lg.earned){
    _pdv2lg.earned=pdv2lgEarned(d,_pdStRaw(),typeof pdv2csStmtSetAt==='function'?pdv2csStmtSetAt(pdStmtSettings(_pdStRaw()).v):undefined);
    _pdv2lg.earnedKey=key;
  }
  return _pdv2lg.earned;
}
// Everything the Overview and the Ledger show about the money, from one place.
function pdv2lgMoney(){
  const e=pdv2lgEarnedNow(),pay=_pdv2lg.pay;
  const o=pdv2lgOwed(e?e.earned:null,pay.state==='ok'?pay.rows:[]);
  const sup=_pdv2lg.intake.state==='ok'?_pdv2lg.intake.units:null;
  const roi=pdv2lgRoi({share:e?e.share:NaN,unitsSold:e?e.units:0,unitsSupplied:sup});
  return{earned:e,owed:pay.state==='ok'?o:Object.assign({},o,{owed:null,state:'unknown'}),roi,supplied:sup};
}
async function pdv2lgAdd(form){
  if(!pdv2rlCan('paymentAdd')||_pdv2lg.busy)return{ok:false,code:'forbidden'};
  const now=Date.now(),user=_pdSessionU(),name=(typeof session!=='undefined'&&session&&session.name)||user;
  const b=pdv2lgBuild(form,user,name,now,pdPktDay());
  if(!b.ok)return{ok:false,code:'invalid',problems:b.problems};
  if(_pdOffline())return{ok:false,code:'offline',problems:['No connection. A payment needs one (nothing was written).']};
  _pdv2lg.busy=true;
  const id=pdv2lgId(now);
  try{
    await setDoc(doc(db,PDV2LG_COLLECTION,id),b.doc);
    _pdv2lg.busy=false;
    const c=pdv2lgClean(_pdv2lg.pay.rows.concat([Object.assign({},b.doc,{_id:id})]));
    _pdv2lg.pay={state:'ok',rows:c.rows,bad:c.bad,err:'',denied:false};
    try{if(typeof logActivity==='function')logActivity('Denim payment added','Rs '+b.doc.amount+' to Babar, '+b.doc.paidOn);}catch(_){}
    return{ok:true,id,doc:b.doc};
  }catch(e){
    _pdv2lg.busy=false;
    return{ok:false,code:e&&e.code==='permission-denied'?'denied':'failed',problems:[pdv2lgErrText(e)]};
  }
}
async function pdv2lgVoid(id,reason){
  if(!pdv2rlCan('paymentVoid')||_pdv2lg.busy)return{ok:false,code:'forbidden'};
  const row=_pdv2lg.pay.rows.filter(r=>r._id===id)[0];
  if(!row||row.status!=='posted')return{ok:false,code:'gone',problems:['This payment is not posted (already void or not found).']};
  const user=_pdSessionU(),name=(typeof session!=='undefined'&&session&&session.name)||user;
  const v=pdv2lgVoidPatch(reason,user,name,Date.now());
  if(!v.ok)return{ok:false,code:'invalid',problems:[v.problem]};
  if(_pdOffline())return{ok:false,code:'offline',problems:['No connection. Nothing was written.']};
  _pdv2lg.busy=true;
  try{
    await updateDoc(doc(db,PDV2LG_COLLECTION,id),v.patch);
    _pdv2lg.busy=false;
    Object.assign(row,v.patch);
    try{if(typeof logActivity==='function')logActivity('Denim payment voided','Rs '+row.amount+', '+row.paidOn);}catch(_){}
    return{ok:true};
  }catch(e){
    _pdv2lg.busy=false;
    return{ok:false,code:e&&e.code==='permission-denied'?'denied':'failed',problems:[pdv2lgErrText(e)]};
  }
}
/* ── render ───────────────────────────────────────────────────────────────── */
const _pdv2lgRs=n=>n==null||!isFinite(n)?'unavailable':(n<0?'-':'')+'Rs '+Math.abs(Math.round(n)).toLocaleString('en-US');
const _pdv2lgPct=f=>f==null||!isFinite(f)?'':(Math.round(f*1000)/10).toLocaleString('en-US',{minimumFractionDigits:1,maximumFractionDigits:1})+'%';
function _pdv2lgDayText(d){return typeof pdDayText==='function'?(pdDayText(d)||d):d;}
function _pdv2lgField(label,input){const w=_pdv2El('label','pdv2-fld');w.appendChild(_pdv2El('span','pdv2-fld-l',label));w.appendChild(input);return w;}
function _pdv2lgInput(type,name,value,attrs){
  const i=document.createElement('input');i.setAttribute('type',type);i.setAttribute('name',name);i.className='pd-in';i.value=value==null?'':String(value);i.setAttribute('autocomplete','off');
  Object.keys(attrs||{}).forEach(k=>i.setAttribute(k,attrs[k]));return i;
}
function _pdv2lgOwedHero(m){
  const c=_pdv2El('section','pdv2-ov-card pdv2-hero');
  const o=m.owed;
  c.appendChild(_pdv2El('div','pdv2-hero-l',o.state==='overpaid'?'Overpaid to Babar':'Owed to Babar now'));
  c.appendChild(_pdv2El('div','pdv2-hero-v'+(o.state==='overpaid'?' neg':''),o.owed===null?'unavailable':_pdv2lgRs(Math.abs(o.owed))));
  const s=o.earned===null?'The parcels are not loaded yet, so what Babar has earned cannot be worked out.'
    :'Earned '+_pdv2lgRs(o.earned)+' on '+(m.earned?m.earned.units:0)+' sold unit(s), minus paid '+_pdv2lgRs(o.paid)+' in '+o.posted+' payment'+(o.posted===1?'':'s')+(o.voided?' ('+o.voided+' voided, not counted)':'')+'.';
  c.appendChild(_pdv2El('div','pdv2-ov-note',s));
  if(o.state==='settled')c.appendChild(_pdv2El('div','pdv2-ov-note','Nothing is owed: earned and paid are equal.'));
  return c;
}
function _pdv2lgRow(r,canVoid){
  const li=_pdv2El('li','pdv2-lg-row'+(r.status==='void'?' void':''));
  const m=_pdv2El('div','pdv2-lg-m');
  m.appendChild(_pdv2El('b','',(r.note||r.reference||(PDV2LG_METHODS.filter(x=>x[0]===r.method)[0]||[0,'Payment'])[1])));
  m.appendChild(_pdv2El('span','pdv2-lg-s',_pdv2lgDayText(r.paidOn)+' · '+(PDV2LG_METHODS.filter(x=>x[0]===r.method)[0]||[0,r.method])[1]+(r.reference&&r.note?' · ref '+r.reference:'')+' · by '+(r.byName||r.by)));
  if(r.status==='void')m.appendChild(_pdv2El('span','pdv2-lg-s warn','Void: '+(r.voidReason||'')+' ('+(r.voidedByName||r.voidedBy||'')+')'));
  li.appendChild(m);
  const a=_pdv2El('div','pdv2-lg-a');
  a.appendChild(_pdv2El('span','pdv2-lg-amt',_pdv2lgRs(r.amount)));
  if(r.status==='void')a.appendChild(_pdv2El('span','pdv2-chip warn','Void'));
  else if(canVoid){const b=_pdBtn('Void','pdv2-lg-void',()=>pdv2lgVoidSheet(r._id));b.setAttribute('aria-label','Void the payment of '+_pdv2lgRs(r.amount));a.appendChild(b);}
  li.appendChild(a);
  if(pdv2chCanUse())li.appendChild(pdv2chBtn('pay',r._id,'the payment of '+_pdv2lgRs(r.amount)));
  return li;
}
// Unusual but possible, so it is asked, never refused: more than is owed, or a bank reference already used by a posted payment. '' = nothing to ask.
function pdv2lgAsk(amount,reference,owed,rows){
  const q=[],r=String(reference||'').trim().toLowerCase();
  if(owed!==null&&owed!==undefined&&amount>owed)q.push('Owed now is '+_pdv2lgRs(owed)+', and this payment is '+_pdv2lgRs(amount)+'.');
  const twin=r?(rows||[]).filter(x=>x.status==='posted'&&String(x.reference||'').trim().toLowerCase()===r)[0]:null;
  if(twin)q.push('The reference "'+twin.reference+'" is already on a payment of '+_pdv2lgRs(twin.amount)+' dated '+_pdv2lgDayText(twin.paidOn)+'.');
  return q.length?q.join(' ')+' If this is right, press "Add anyway".':'';
}
function pdv2lgAddSheet(){
  if(!pdv2rlCan('paymentAdd'))return;
  const m=pdv2lgMoney(),form=_pdv2El('form','pdv2-form');form.setAttribute('novalidate','');
  const amt=_pdv2lgInput('text','amount','',{inputmode:'numeric','aria-label':'Amount in rupees',placeholder:'Whole rupees'});
  const day=_pdv2lgInput('date','paidOn',pdPktDay(),{max:pdPktDay()});
  const meth=document.createElement('select');meth.className='pd-in';meth.setAttribute('name','method');
  PDV2LG_METHODS.forEach(x=>{const o=document.createElement('option');o.setAttribute('value',x[0]);o.textContent=x[1];meth.appendChild(o);});
  const ref=_pdv2lgInput('text','reference','',{maxlength:'60',placeholder:'Bank reference (optional)'});
  const note=_pdv2lgInput('text','note','Bank transfer',{maxlength:'200'});
  form.appendChild(_pdv2lgField('Amount (Rs)',amt));form.appendChild(_pdv2lgField('Date',day));form.appendChild(_pdv2lgField('Method',meth));
  form.appendChild(_pdv2lgField('Reference',ref));form.appendChild(_pdv2lgField('Note',note));
  const live=_pdv2El('p','pdv2-ov-note pdv2-lg-live');live.setAttribute('aria-live','polite');form.appendChild(live);
  const upd=()=>{
    const t=String(amt.value).trim().replace(/,/g,''),n=/^\d{1,9}$/.test(t)?Number(t):null;
    if(m.owed.owed===null)live.textContent='Owed now cannot be worked out until the parcels have loaded.';
    else live.textContent='Owed now '+_pdv2lgRs(m.owed.owed)+(n?' · after this payment '+_pdv2lgRs(m.owed.owed-n):'');
  };
  amt.addEventListener('input',upd);upd();
  const err=_pdv2El('p','pd-msg err');err.setAttribute('role','alert');err.setAttribute('hidden','');form.appendChild(err);
  const go=_pdBtn('Add to ledger','pd-btn-primary pdv2-block',()=>{});go.setAttribute('type','submit');form.appendChild(go);
  const say=(t)=>{err.textContent=t;if(t)err.removeAttribute('hidden');else err.setAttribute('hidden','');};
  let asked='';
  form.addEventListener('submit',async ev=>{
    ev.preventDefault();say('');
    const b=pdv2lgBuild({amount:amt.value,paidOn:day.value,method:meth.value,reference:ref.value,note:note.value},'','',0,pdPktDay());
    const ask=b.ok?pdv2lgAsk(b.doc.amount,b.doc.reference,pdv2lgMoney().owed.owed,_pdv2lg.pay.rows):'';
    if(ask&&ask!==asked){asked=ask;go.textContent='Add anyway';say(ask);return;} // the same question is asked once; a changed amount or reference asks again
    if(!ask){asked='';go.textContent='Add to ledger';}
    go.disabled=true;
    const r=await pdv2lgAdd({amount:amt.value,paidOn:day.value,method:meth.value,reference:ref.value,note:note.value});
    go.disabled=false;
    if(!r.ok){say((r.problems||['Not saved.']).join(' '));return;}
    pdv2SheetClose();pdv2Toast('Payment added to the ledger');_pdPaint();
  });
  pdv2SheetOpen('Add payment',form);
  amt.focus();
}
function pdv2lgVoidSheet(id){
  if(!pdv2rlCan('paymentVoid'))return;
  const row=_pdv2lg.pay.rows.filter(r=>r._id===id)[0];if(!row||row.status!=='posted')return;
  const form=_pdv2El('form','pdv2-form');form.setAttribute('novalidate','');
  form.appendChild(_pdv2El('p','pdv2-ov-note','Void the payment of '+_pdv2lgRs(row.amount)+' on '+_pdv2lgDayText(row.paidOn)+'? It stays in the ledger, marked void, and no longer counts as paid.'));
  const why=_pdv2lgInput('text','reason','',{maxlength:'500','aria-label':'Reason',placeholder:'Why is it void?'});
  form.appendChild(_pdv2lgField('Reason',why));
  const err=_pdv2El('p','pd-msg err');err.setAttribute('role','alert');err.setAttribute('hidden','');form.appendChild(err);
  const go=_pdBtn('Void payment','pd-btn-primary pdv2-block',()=>{});go.setAttribute('type','submit');form.appendChild(go);
  form.addEventListener('submit',async ev=>{
    ev.preventDefault();err.setAttribute('hidden','');go.disabled=true;
    const r=await pdv2lgVoid(id,why.value);go.disabled=false;
    if(!r.ok){err.textContent=(r.problems||['Not saved.']).join(' ');err.removeAttribute('hidden');return;}
    pdv2SheetClose();pdv2Toast('Payment voided');_pdPaint();
  });
  pdv2SheetOpen('Void payment',form);why.focus();
}
function pdv2lgSection(){
  const sec=_pdEl('section','pd-panel pdv2-ledger');
  const hd=_pdSecHead(sec,'Ledger: payments to Babar');
  _pdSecInfo(sec,hd,'ledger','Every payment Groovy makes to Babar Enterprise. A payment is added once and never edited or deleted: a wrong one is voided with a reason and stays visible. Owed to Babar = what he has earned on settled sales (recovery plus his share, with approved cost changes applied from their effective date) minus the posted payments. Only Afnan and Ammar add or void payments.');
  if(_pdv2lg.pay.state==='idle')pdv2lgLoad(); // an error is retried by the Retry button, never by a repaint (that would loop)
  const P=_pdv2lg.pay;
  if(P.state==='error')sec.appendChild(_pdAlert(P.denied?'Payments are not available yet':'The payments ledger could not be read',P.err,pdv2lgLoad));
  if(P.state==='idle'||P.state==='loading')sec.appendChild(pdv2Skel(2));
  const m=pdv2lgMoney();
  sec.appendChild(_pdv2lgOwedHero(m));
  const bar=_pdv2El('div','pdv2-lg-bar');
  if(pdv2rlCan('paymentAdd'))bar.appendChild(_pdBtn('Add payment','pd-btn-primary',pdv2lgAddSheet,P.state!=='ok'));
  else bar.appendChild(_pdv2El('p','pdv2-ov-note','Read-only for you. Payments are added by Afnan or Ammar.'));
  sec.appendChild(bar);
  if(P.state==='ok'){
    if(P.bad)sec.appendChild(_pdEl('div','pd-note warn',P.bad+' ledger row(s) could not be understood and are left out of the totals.'));
    if(!P.rows.length)sec.appendChild(_pdEl('div','empty','No payments yet. Add the first one with "Add payment".'));
    const ul=_pdv2El('ul','pdv2-lg-list');P.rows.forEach(r=>ul.appendChild(_pdv2lgRow(r,pdv2rlCan('paymentVoid'))));sec.appendChild(ul);
  }
  return sec;
}
// The Overview card (replaced the later-update placeholder): owed, ROI both ways, RTO both ways. Honest: a figure that cannot be worked out says why.
function pdv2lgOverviewCard(parcels,today){
  const c=_pdv2El('section','pdv2-ov-card pdv2-lgcard');
  c.appendChild(_pdv2El('h3','pdv2-ov-h','Money, return and RTO'));
  const m=pdv2lgMoney(),rto=pdv2lgRto(parcels,today),kv=_pdv2El('dl','pdv2-kv');
  const row=(l,v,n)=>{const dt=_pdv2El('dt','',l),dd=_pdv2El('dd','');dd.appendChild(document.createTextNode(v));if(n){dd.appendChild(_pdv2El('span','pdv2-ov-note',' '+n));}kv.appendChild(dt);kv.appendChild(dd);};
  row('Owed to Babar',m.owed.owed===null?'unavailable':(m.owed.state==='overpaid'?'overpaid by '+_pdv2lgRs(-m.owed.owed):_pdv2lgRs(m.owed.owed)),m.owed.owed===null?(_pdv2lg.pay.state==='error'?_pdv2lg.pay.err:'reading…'):'earned '+_pdv2lgRs(m.owed.earned)+' minus paid '+_pdv2lgRs(m.owed.paid));
  row('ROI to date',m.roi.toDate===null?'unavailable':_pdv2lgPct(m.roi.toDate),m.roi.toDate===null?m.roi.why.toDate:'Babar share / (1,500 x '+m.earned.units+' units sold)');
  row('Projected ROI (estimate)',m.roi.projected===null?(m.supplied===null?'Awaiting units supplied':'unavailable'):_pdv2lgPct(m.roi.projected),m.roi.projected===null?(m.supplied===null?'':m.roi.why.projected):'if all '+m.supplied+' supplied units sell at the average margin so far, as of '+today);
  const r90=rto.d90,ra=rto.all;
  row('RTO rate, last 90 days',r90.rate===null?'unavailable':_pdv2lgPct(r90.rate),r90.rate===null?'no parcel was dispatched in the window':r90.returned+' of '+r90.dispatched+' units; '+_pdv2lgPct(r90.inflightShare)+' still in flight');
  row('RTO rate, all time',ra.rate===null?'unavailable':_pdv2lgPct(ra.rate),ra.rate===null?'':ra.returned+' of '+ra.dispatched+' units');
  c.appendChild(kv);
  c.appendChild(_pdv2El('p','pdv2-ov-note','Returned units are parcels PostEx shows as returned; dispatched units are every parcel PostEx has taken, including in-flight ones, so the recent rate runs low until they land. The statement still uses the flat RTO figure in its cost list until the model term is confirmed.'));
  return c;
}
