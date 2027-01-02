/* QC supplier claims, the screens (Jan 2027). Names qclaimv / _qclaimv / QCLAIMV_. Classic script, loaded after js/qc-v1-po.js (the QC screens it registers into) and js/qc-claims-data.js (reading and saving,
   whose functions it calls and whose contracts it does not change). Every screen here is dead while the QC switch is off: the three screens are in QCS_SCREENS (js/qc-v1-ui.js), which only qcsOn() reaches,
   and the vendor page section asks qcv1On first.

   THREE SCREENS   mg-claims     Supplier claims (QC manager; the Operations Manager looks). NO MONEY: rows are built from a whitelist (qclaimvPublic), so a price on a claim that an owner loaded cannot leak here.
                   mg-claim-new  New claim (QC manager): picks failed rework rows of one PO, one job and one vendor name, a proof reference, saves a draft or sends it.
                   ow-claims     Claims to decide (owners): price with a rate, the billing adjustment figure with its reason, link the vendor, Approve / Reject, what is owed on the next bill, and the
                                 claims whose rework rows were undone (Reverse claim). Money is shown only when qclaimdIsOwner says so; the test login sees the claims and no money.
   THE VENDOR PAGE qclaimvVendorHTML(vendorNo, helpers) gives a section as text for Accounts > Vendors (one typeof-guarded line in js/vendor-accounts.js); qclaimvPrint(id) draws the sheet ('vendor-claim').
   UNDO            qclaimvReconcile(undoneIds, claims) finds the claims that hold undone rows; qclaimvUndone(entryIds) is the hook the QC undo path calls (typeof-guarded) after a rework entry was undone.
   PURE            qclaimvPublic, qclaimvQcRow, qclaimvOwnerRow, qclaimvGroups, qclaimvOwnerGroups, qclaimvFailed, qclaimvBuildRows, qclaimvReason, qclaimvFaultText: no DOM, no database.
   Urdu on the headings is not checked by a reader of Urdu yet. */
'use strict';
const QCLAIMV_PUB=['id','poId','vendorId','vendorName','job','items','pieces','status','proofRef','openedBy','openedAt','decidedBy','decidedAt','rejectReason','adjustNo','billId','reversals','rev'];
const QCLAIMV_JOB_LABEL=Object.freeze({stitching:'Stitching',washing:'Washing',printing:'Printing',embroidery:'Embroidery',sublimation:'Sublimation',dye:'Garment dye'});
const QCLAIMV_WORD=Object.freeze({draft:['mute','Draft'],waiting:['warn','Waiting for the owner'],rejected:['bad','Rejected by the owner'],approved:['ok','Approved, with Accounts'],deducted:['ok','Deducted on the bill'],
  next_bill:['warn','Owed on next bill'],dispute:['bad','Vendor disputes'],unlinked:['warn','Pending, not linked'],closed:['mute','Closed']});
const QCLAIMV_GROUPS=Object.freeze([{id:'draft',title:'Drafts to send',st:['draft']},{id:'waiting',title:'Waiting for the owner',st:['waiting']},{id:'unlinked',title:'Pending, not linked',st:['unlinked']},
  {id:'rejected',title:'Rejected',st:['rejected']},{id:'done',title:'Approved and deducted',st:['approved','deducted']},{id:'next',title:'Owed on next bill',st:['next_bill']},{id:'other',title:'Disputed or closed',st:['dispute','closed']}]);
const QCLAIMV_OPEN=Object.freeze(['draft','waiting','unlinked']);
const QCLAIMV_STALE_MS=60000;
const QCLAIMV_RETRY_MS=3000;   // a read that failed is tried again when the screen is drawn again after this long (the vendor page has no button of ours)
const QCLAIMV_SCAN_MAX=25;

/* ── pure: what a screen shows ─────────────────────────────────────────── */
function qclaimvPublic(c){
  const o={};
  QCLAIMV_PUB.forEach(function(k){if(c&&k in c)o[k]=c[k];});
  o.items=((c&&c.items)||[]).map(function(i){return{size:i.size,pieces:i.pieces,fault:i.fault,srcEntryId:i.srcEntryId};});
  return o;
}
function qclaimvFaultText(items){
  const by={},order=[];
  (items||[]).forEach(function(i){if(!(i.fault in by)){by[i.fault]=0;order.push(i.fault);}by[i.fault]+=i.pieces;});
  return order.map(function(f){return by[f]+' '+f;}).join(', ');
}
function qclaimvReason(c){
  if(c.status!=='unlinked')return'';
  return!c.vendorId?'No vendor is linked yet. An owner picks the vendor from Accounts.':'Accounts has no open bill for this PO and work yet.';
}
function qclaimvPcs(n){return n+(n===1?' piece':' pieces');}
function qclaimvRs(n){return'Rs '+String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g,',');}
/* One claim for the QC manager: never a money key, whatever was passed. */
function qclaimvQcRow(c){
  const p=qclaimvPublic(c),w=QCLAIMV_WORD[p.status]||['mute',p.status],vendor=p.vendorName||'No vendor yet',job=QCLAIMV_JOB_LABEL[p.job]||p.job,faults=qclaimvFaultText(p.items);
  return{id:p.id,poId:p.poId,vendor:vendor,job:job,pieces:p.pieces,faults:faults,status:p.status,kind:w[0],word:w[1],reason:qclaimvReason(p),proof:p.proofRef||'',rejectReason:p.rejectReason||'',
    canSend:p.status==='draft',title:p.id+' · '+vendor+' · '+p.poId+' · '+job,text:qclaimvPcs(p.pieces)+': '+faults,items:p.items};
}
/* The same claim for an owner: the money, and what may be done to it. o {isOwner, suggest (a whole rate from the bill, or null)}. Anyone else gets money: null and may: all false. */
function qclaimvOwnerRow(c,o){
  const x=o||{},own=x.isOwner===true,r=qclaimvQcRow(c),open=QCLAIMV_OPEN.indexOf(c.status)>-1,priced=Number.isInteger(c.rate)&&c.rate>0;
  r.money=null;r.may={price:false,adjust:false,link:false,recheck:false,approve:false,reject:false};r.result='';
  if(!own)return r;
  const t=priced&&typeof qclaimTotals==='function'?qclaimTotals(c):null,adj=c.adjAmount!==null&&c.adjAmount!==undefined;
  r.money={priced:priced,rate:priced?c.rate:null,amount:t?t.amount:null,ask:t?t.ask:null,adjAmount:adj?c.adjAmount:null,adjReason:adj?c.adjReason||'':'',deducted:c.deducted||0,suggest:Number.isInteger(x.suggest)&&x.suggest>0?x.suggest:null};
  r.may={price:open,adjust:open&&priced,link:open&&!c.vendorId,recheck:open&&!!c.vendorId&&c.status==='unlinked',approve:priced&&(c.status==='waiting'||c.status==='next_bill'||c.status==='approved'),
    reject:c.status==='waiting'||c.status==='unlinked'};
  if(c.status==='deducted')r.result='Taken off the bill: '+qclaimvRs(c.deducted||(t?t.ask:0))+'.';
  else if(c.status==='next_bill')r.result='Owed on the next bill: '+qclaimvRs(t?t.ask:0)+'. Approve it again when that bill is there.';
  return r;
}
/* Rows of the QC screen by group, empty groups left out. */
function qclaimvGroups(claims){
  return QCLAIMV_GROUPS.map(function(g){return{id:g.id,title:g.title,rows:(claims||[]).filter(function(c){return g.st.indexOf(c.status)>-1;}).map(qclaimvQcRow)};}).filter(function(g){return g.rows.length;});
}
function qclaimvOwnerGroups(claims,o){
  const mk=function(id,title,st){return{id:id,title:title,rows:(claims||[]).filter(function(c){return st.indexOf(c.status)>-1;}).map(function(c){return qclaimvOwnerRow(c,{isOwner:o&&o.isOwner,suggest:o&&o.suggest&&o.suggest[c.id]});})};};
  return[mk('decide','To decide',['waiting','unlinked']),mk('next','Owed on next bill',['next_bill']),mk('decided','Decided',['approved','deducted','rejected','dispute','closed'])].filter(function(g){return g.rows.length;});
}
/* The vendor names a PO holds for one kind of work, as the person wrote them on the PO (po.jobs). Not vgpJobs: that fills in a default vendor where the PO names none, and a default is no suggestion. Only a flow 2 PO. */
function qclaimvPoNames(po,job){
  if(!po||po.flow!==2||!Array.isArray(po.jobs))return[];
  return po.jobs.filter(function(j){return j&&j.kind===job&&typeof j.vendor==='string';}).map(function(j){return j.vendor.trim().slice(0,120);});
}
/* The vendor a PO names for one kind of work, found in the vendors of Accounts by name (or a name it is known by). names: what the PO holds for that job. A suggestion only: exactly one name on the PO and exactly one vendor that matches it, else null
   and the owner picks. -> {no,name}|null. Owner side only (the QC side reads no vendor data). */
function qclaimvVendorFor(names,vendors){
  const nm=function(x){return typeof maNorm==='function'?maNorm(x):String(x||'').toLowerCase().replace(/\s+/g,' ').trim();};
  const seen=[];(names||[]).forEach(function(n){const k=nm(n);if(k&&!/^(unknown|not known|none)/.test(k)&&seen.indexOf(k)<0)seen.push(k);});
  if(seen.length!==1)return null;
  const hit=(vendors||[]).filter(function(v){return[v.name].concat(v.names||[]).some(function(n){return nm(n)===seen[0];});});
  return hit.length===1?{no:hit[0].no,name:hit[0].name}:null;
}
/* Failed rework rows of one PO that no claim holds yet. log: the entries of the PO (each with its id). claims: every claim read. -> {rows:[{id,size,total,fault,at,byName}], claimed:n} */
function qclaimvFaultOf(e){
  const f=typeof e.fault==='string'?e.fault:'',n=typeof e.note==='string'?e.note:'';
  if(f==='other'&&/^other: /.test(n))return _qclaimvCut(n.slice(7).split(' \u00b7 ')[0]);
  return _qclaimvCut(f);
}
/* A claim holds at most 60 characters of a fault (the data contract, as on the rework entry). A longer text is shortened at a word with "...", never in the middle of one. */
function _qclaimvCut(t){
  const x=String(t||'').trim();
  if(x.length<=60)return x;
  const w=x.slice(0,57).replace(/\s+\S*$/,'');
  return(w||x.slice(0,57))+'...';
}
function qclaimvFailed(log,claims){
  const entries=Array.isArray(log)?log:[],undone={},taken={};
  entries.forEach(function(e){if(e&&e.type==='rework_undo'&&typeof e.undoes==='string')undone[e.undoes]=true;});
  (claims||[]).forEach(function(c){(c.items||[]).forEach(function(i){taken[i.srcEntryId]=c.id;});});
  const rows=[];let claimed=0;
  entries.forEach(function(e){
    if(!e||e.type!=='rework'||e.outcome!=='failed'||e.status==='void'||undone[e.id]===true||!Number.isInteger(e.total)||e.total<1||typeof e.id!=='string')return;
    if(taken[e.id]){claimed++;return;}
    rows.push({id:e.id,size:String(e.size||''),total:e.total,fault:qclaimvFaultOf(e),at:e.at||0,byName:e.byName||e.by||''});
  });
  return{rows:rows,claimed:claimed};
}
/* The rows qclaimdCreate takes: the picked failed rows of one PO with the vendor and the work the manager names. No rate, no amount. -> {ok, rows}|{ok:false,error} */
function qclaimvBuildRows(failed,picked,ctx){
  const x=ctx||{},ids=picked||{},chosen=(failed||[]).filter(function(r){return ids[r.id]===true;});
  if(!chosen.length)return{ok:false,error:'Pick at least one failed piece.'};
  if(typeof qclaimJobs!=='undefined'&&qclaimJobs.indexOf(x.job)<0)return{ok:false,error:'Choose the work that failed.'};
  const vendor=String(x.vendorName||'').trim().slice(0,80);
  if(!vendor)return{ok:false,error:'Write the name of the vendor.'};
  if(!String(x.proof||'').trim())return{ok:false,error:'Add the proof: a photo reference, or where the pieces are kept.'};
  return{ok:true,rows:chosen.map(function(r){return{id:r.id,poId:x.poId,size:r.size,total:r.total,outcome:'failed',fault:r.fault,vendorId:null,vendorName:vendor,job:x.job};})};
}
/* Claims that hold rows which were undone: [{claimId, poId, ids, pieces, all}]. A closed or rejected claim holds nothing to reverse. */
function qclaimvReconcile(undoneIds,claims){
  const gone={};
  (Array.isArray(undoneIds)?undoneIds:[]).forEach(function(i){gone[i]=true;});
  return(claims||[]).filter(function(c){return c&&c.status!=='closed'&&c.status!=='rejected'&&(c.items||[]).some(function(i){return gone[i.srcEntryId]===true;});}).map(function(c){
    const hit=c.items.filter(function(i){return gone[i.srcEntryId]===true;});
    return{claimId:c.id,poId:c.poId,ids:hit.map(function(i){return i.srcEntryId;}),pieces:hit.reduce(function(a,i){return a+i.pieces;},0),all:hit.length===c.items.length};
  });
}

/* ── who, and the switch ───────────────────────────────────────────────── */
function _qclaimvUser(){return typeof session!=='undefined'&&session&&typeof session.u==='string'?session.u:'';}
function _qclaimvOwner(){return typeof qclaimdIsOwner==='function'&&qclaimdIsOwner(_qclaimvUser())===true;}
function _qclaimvQc(){return typeof qclaimdIsQc==='function'&&qclaimdIsQc(_qclaimvUser())===true;}
function qclaimvOn(){const u=_qclaimvUser();return!!u&&typeof qcv1On==='function'&&qcv1On(u)===true;}
function _qclaimvWhy(e){
  const m=String(e&&e.message||e||'');
  if(e&&(e.code==='unavailable'||m==='offline'))return'No connection. Claims are never shown from the copy kept on this device.';
  if(e&&e.code==='permission-denied')return'This login may not read claims.';
  return m||'The claims could not be read.';
}

/* ── reading: one list for every screen ────────────────────────────────── */
let _qclaimv={state:'idle',rows:[],error:'',seq:0,at:0,paint:null,ex:{state:'idle',seq:0,vendors:[],vendorState:'idle',undone:[],undoneState:'idle',suggest:{},vsuggest:{}}};
function _qclaimvRepaint(){
  if(typeof qcsRepaint==='function')try{qcsRepaint();}catch(e){}
  if(typeof _qclaimv.paint==='function')try{_qclaimv.paint();}catch(e){}
}
function qclaimvList(force){
  const L=_qclaimv,stale=L.state==='ok'&&Date.now()-L.at>QCLAIMV_STALE_MS,retry=L.state==='error'&&Date.now()-L.at>QCLAIMV_RETRY_MS;
  if(!force&&!stale&&!retry&&L.state!=='idle')return L;
  if(L.state==='loading'&&!force)return L;
  if(typeof qclaimdLoad!=='function'){L.state='error';L.error='The claims are not available in this version.';return L;}
  const n=++L.seq;
  if(L.state!=='ok')L.state='loading';
  L.ex.state='idle';L.ex.seq++;   // what the owner side found belongs to the rows it was found for
  qclaimdLoad().then(function(rows){
    if(n!==L.seq)return;
    L.rows=rows;L.state='ok';L.error='';L.at=Date.now();L.ex.state='idle';L.ex.seq++;_qclaimvRepaint();
  },function(e){
    if(n!==L.seq)return;
    L.state='error';L.error=_qclaimvWhy(e);L.rows=[];L.at=Date.now();_qclaimvRepaint();
  });
  return L;
}
function qclaimvForget(){_qclaimv.state='idle';_qclaimv.rows=[];_qclaimv.error='';_qclaimv.seq++;_qclaimv.at=0;_qclaimv.ex={state:'idle',seq:0,vendors:[],vendorState:'idle',undone:[],undoneState:'idle',suggest:{},vsuggest:{}};}
/* What only the owner side needs: the vendors of Accounts, the rework rows that were undone, a rate from the bill. Each part fails alone. */
function qclaimvExtras(force){
  const E=_qclaimv.ex,L=_qclaimv;
  if(!_qclaimvOwner()||L.state!=='ok')return E;
  if(E.state!=='idle'&&!force)return E;
  const n=++E.seq;E.state='loading';
  const open=L.rows.filter(function(c){return['waiting','unlinked','next_bill'].indexOf(c.status)>-1;}),live=L.rows.filter(function(c){return c.status!=='closed'&&c.status!=='rejected'&&c.status!=='draft';});
  (async function(){
    let vendors=[],vs='ok',suggest={},vsuggest={},undone=[],us='ok';
    if(open.length&&typeof vadLoad==='function'){
      try{
        await vadLoad();
        vendors=vacVendors(vadData.book).map(function(v){return{no:v.no,name:v.name,names:v.names||[]};});
        for(const c of open.filter(function(x){return!x.vendorId;})){   // a suggestion from the PO; a PO that cannot be read is no suggestion
          try{
            if(typeof getDoc!=='function')break;
            const ps=await getDoc(doc(db,'pos',c.poId));
            if(!ps.exists())continue;
            const v=qclaimvVendorFor(qclaimvPoNames(ps.data(),c.job),vendors);
            if(v)vsuggest[c.id]=v;
          }catch(e){}
        }
        open.forEach(function(c){
          if(!c.vendorId)return;
          try{const l=qclaimdBill(vadLines(),c).line;if(l&&Number.isInteger(l.rate)&&l.rate>0)suggest[c.id]=l.rate;}catch(e){}
        });
      }catch(e){vs='error';}
    }
    const pos=[];live.forEach(function(c){if(pos.indexOf(c.poId)<0)pos.push(c.poId);});
    if(pos.length&&typeof getDocs==='function'){
      try{
        for(const po of pos.slice(0,QCLAIMV_SCAN_MAX)){
          const s=await getDocs(query(collection(db,'po_qc_entries'),where('poId','==',po)));
          if(s.metadata&&s.metadata.fromCache)throw new Error('offline');
          s.docs.forEach(function(d){const e=d.data();if(e&&e.type==='rework_undo'&&typeof e.undoes==='string')undone.push(e.undoes);});
        }
        if(pos.length>QCLAIMV_SCAN_MAX)us='part';
      }catch(e){us='error';}
    }
    return{vendors:vendors,vs:vs,suggest:suggest,vsuggest:vsuggest,undone:undone,us:us};
  })().then(function(r){
    if(n!==E.seq)return;
    E.vendors=r.vendors;E.vendorState=r.vs;E.suggest=r.suggest;E.vsuggest=r.vsuggest;E.undone=r.undone;E.undoneState=r.us;E.state='ok';_qclaimvRepaint();
  },function(){if(n===E.seq){E.state='ok';E.vendorState='error';E.undoneState='error';_qclaimvRepaint();}});
  return E;
}

/* The hook the QC undo path calls once a rework entry was undone (typeof-guarded there). It never throws. The QC manager cuts a draft; an owner cuts any claim; for anybody else the claim stays
   and the owner screen offers Reverse claim. -> {reversed:[claim ids], left:[claim ids], error}. */
async function qclaimvUndone(entryIds){
  const out={reversed:[],left:[],error:''};
  try{
    const ids=(Array.isArray(entryIds)?entryIds:[entryIds]).filter(function(i){return typeof i==='string'&&i;});
    if(!ids.length||typeof qclaimdLoad!=='function'||typeof qclaimdReverse!=='function')return out;
    const hits=qclaimvReconcile(ids,await qclaimdLoad());
    for(const h of hits){
      try{const r=await qclaimdReverse(h.claimId,h.ids);if(r&&r.ok)out.reversed.push(h.claimId);else out.left.push(h.claimId);}catch(e){out.left.push(h.claimId);}
    }
    qclaimvForget();
  }catch(e){out.error=_qclaimvWhy(e);}
  return out;
}

/* ── the sheet ─────────────────────────────────────────────────────────── */
async function qclaimvPrint(id){
  const c=_qclaimv.rows.filter(function(x){return x.id===id;})[0];
  if(!c||typeof qclaimPdfData!=='function'||typeof window==='undefined'||typeof window.printDocument!=='function'){if(typeof showToast==='function')showToast('The sheet could not be made.','warn');return false;}
  const data=qclaimPdfData(c,{showMoney:_qclaimvOwner(),proofs:c.proofRef?[c.proofRef]:[]});
  return window.printDocument({type:'vendor-claim',data:data,filename:id+'.pdf'});
}

/* ── the vendor page: a section of text for js/vendor-accounts.js. h {esc, btn(action,id,text,cls), paint()} ── */
const _qclaimvEsc=function(s){return String(s===undefined||s===null?'':s).replace(/[&<>"']/g,function(c){return'&#'+c.charCodeAt(0)+';';});};
function qclaimvVendorHTML(vendor,h){
  if(!qclaimvOn())return'';
  const x=h||{},esc=x.esc||_qclaimvEsc,btn=x.btn||function(a,id,t,c){return'<button type="button" class="'+(c||'vna-btn')+'" data-a="'+a+'" data-id="'+esc(id)+'">'+t+'</button>';};
  _qclaimv.paint=typeof x.paint==='function'?x.paint:null;
  const L=qclaimvList(),own=_qclaimvOwner(),wrap=function(inner){return'<div class="vna-card vna-claims" data-k="claims"><div class="vna-top"><h2>Claims</h2></div>'+inner+'</div>';};
  if(L.state==='idle'||L.state==='loading')return wrap('<p class="vna-claims-note vna-claims-mute" role="status">Reading the claims.</p>');
  if(L.state==='error')return wrap('<div class="vna-claims-err" role="alert"><b>Claims not read</b><span>'+esc(L.error)+' Nothing is shown as zero.</span>'+btn('again','','Try again','vna-btn')+'</div>');
  const mine=L.rows.filter(function(c){return c.vendorId===vendor&&c.status!=='draft';});
  if(!mine.length)return wrap('<p class="vna-claims-note vna-claims-mute">No claims for this vendor.</p>');
  const rows=mine.map(function(c){
    const r=qclaimvOwnerRow(c,{isOwner:own}),m=r.money,none=c.status==='rejected'||c.status==='closed';
    return'<tr data-k="'+esc(c.id)+'"><td class="s4" data-l="Claim"><b>'+esc(c.id)+'</b></td><td class="s3" data-l="PO">'+esc(c.poId)+'</td><td class="s3" data-l="Work">'+esc(r.job)+'</td><td class="n s3" data-l="Pieces">'+c.pieces+'</td>'
      +'<td class="s2" data-l="Fault">'+esc(r.faults)+'</td><td class="s3" data-l="Status">'+esc(r.word)+'</td>'
      +(own?'<td class="n s3 left" data-l="To take off">'+(none?'Nothing':m&&m.priced?esc(qclaimvRs(c.status==='deducted'&&m.deducted?m.deducted:m.ask)):'Not priced')+'</td>':'')
      +'<td class="s3 vna-claims-print">'+btn('claimprint',c.id,'Print','vna-btn')+'</td></tr>';
  }).join('');
  return wrap('<table class="vna-t"><thead><tr><th>Claim</th><th>PO</th><th>Work</th><th class="n">Pieces</th><th>Fault</th><th>Status</th>'+(own?'<th class="n">To take off</th>':'')+'<th class="vna-claims-print" aria-label="Print"></th></tr></thead><tbody>'+rows+'</tbody></table>'
    +(own?'':'<p class="vna-claims-note vna-claims-mute">Amounts are for the owners.</p>'));
}

/* ── screens (DOM through the builders of js/qc-v1-ui.js) ──────────────── */
/* Buttons in one system: primary (no kind) = Approve, Send, New claim; secondary = every save of a field; destructive = Reject; outline = Back, Claim sheet, Read again. One size (no big). */
function _qclaimvBack(){return qcsAct(qcsBtn('Back',{kind:'outline',on:function(){qcsBack();}}));}
function _qclaimvTiles(list){const t=qcsTiles(list);t.classList.add('qclaimv-tiles');return t;}
function _qclaimvGate(host,L){
  if(L.state==='ok')return true;
  if(L.state==='error'){host.appendChild(qcsAlert('bad','Claims not read',L.error+' Nothing here is shown as zero.'));host.appendChild(qcsAct(qcsBtn('Try again',{kind:'secondary',on:function(){qclaimvList(true);qcsRepaint(true);}})));return false;}
  qcsDataGate(host,{state:'loading'});
  return false;
}
function _qclaimvRun(fn){
  return Promise.resolve().then(fn).then(function(r){
    return r&&typeof r.ok==='boolean'?r:{ok:false,code:'unclear',error:'The save gave no clear answer.'};
  },function(e){return{ok:false,code:e&&e.stale?'stale':'refused',error:String(e&&e.message||e)};});
}
function _qclaimvSave(btn,key,label,toast,run,after){
  return qcsSave({btn:btn,key:key,label:label,toast:toast,run:function(){return _qclaimvRun(run);},done:function(r){qclaimvList(true);if(after)after(r);},fail:function(r){if(r&&r.code==='stale')qclaimvList(true);}});
}
function _qclaimvSay(btn,key,text){const slot=typeof _qcsSlot==='function'?_qcsSlot(btn,key):null;if(slot)_qcsSay(slot,key,text,'alert');}
function _qclaimvLine(k,v,full){return qcsEl('div',full?'qclaimv-full':'',[qcsEl('div','qcs-k',k),qcsEl('div','qcs-v',v)]);}
function _qclaimvSec(title,nodes){return qcsEl('div','qclaimv-sec',[title?qcsEl('div','qcs-lbl',title):null].concat(nodes));}
function _qclaimvBadge(r){return qcsBadge(r.kind,r.word);}

/* the QC manager */
function _qclaimvQcCard(r){
  const body=[qcsEl('div','qclaimv-kv',[_qclaimvLine('Pieces',r.text,true),_qclaimvLine('Proof',r.proof||'None',true)])];
  if(r.reason)body.push(qcsEl('p','qcs-ro',r.reason));
  if(r.rejectReason)body.push(qcsEl('p','qcs-ro','Owner said: '+r.rejectReason));
  const acts=[];
  if(r.canSend&&qcsCanSave()){
    const go=qcsBtn('Send to the owner'),row=qcsSaveRow(go,'qclaimv-send:'+r.id);
    go.addEventListener('click',function(){_qclaimvSave(go,'qclaimv-send:'+r.id,'To send '+r.id+' to the owner',r.id+' sent to the owner.',function(){return qclaimdSubmit(r.id);});});
    acts.push(row);
  }
  acts.push(qcsAct(qcsBtn('Claim sheet',{kind:'outline',icon:'printer',on:function(){qclaimvPrint(r.id);}})));
  body.push(qcsEl('div','qclaimv-acts',acts));
  return qcsCard({title:r.title,desc:_qclaimvBadge(r),body:body});
}
function _qclaimvQcHome(host){
  host.appendChild(qcsHead('Supplier claims','سپلائر دعوے','Failed pieces that the supplier should pay for. The owner sets the price; you see pieces and faults only.'));
  const L=qclaimvList();
  if(!_qclaimvGate(host,L))return;
  const by={};L.rows.forEach(function(c){by[c.status]=(by[c.status]||0)+1;});
  host.appendChild(_qclaimvTiles([{label:'Drafts to send',n:by.draft||0,kind:by.draft?'warn':''},{label:'Waiting for the owner',n:by.waiting||0},{label:'Pending, not linked',n:by.unlinked||0,kind:by.unlinked?'warn':''},{label:'Rejected',n:by.rejected||0,kind:by.rejected?'bad':''}]));
  if(_qclaimvQc())host.appendChild(qcsAct(qcsBtn('New claim',{icon:'plus',ur:'نیا دعویٰ',on:function(){qcsGo('mg-claim-new');}})));
  const G=qclaimvGroups(L.rows);
  if(!G.length)host.appendChild(qcsEmpty('No claims yet','A failed piece from rework can become a claim here.'));
  G.forEach(function(g){host.appendChild(qcsEl('div','qcs-lbl',g.title));g.rows.forEach(function(r){host.appendChild(_qclaimvQcCard(r));});});
  host.appendChild(qcsAct(qcsBtn('Read again',{kind:'outline',on:function(){qclaimvList(true);qcsRepaint(true);}})));
}

/* a new claim */
function _qclaimvPoVendor(po,job){
  try{const j=typeof vgpJobs==='function'&&po?vgpJobs(po,true).filter(function(x){return x.kind===job;})[0]:null;return j&&j.vendor&&!/^(unknown|not known|none)/i.test(j.vendor)?String(j.vendor):'';}catch(e){return'';}
}
function _qclaimvNew(host){
  host.appendChild(qcsHead('New claim','نیا دعویٰ','Pick the failed pieces of one PO and one kind of work. No price is asked here.'));
  if(!_qclaimvQc()){host.appendChild(qcsAlert('','Only the QC manager opens a claim','You can look at the claims on the last screen.','lock'));host.appendChild(_qclaimvBack());return;}
  const L=qclaimvList(),d=qcsData();
  if(!_qclaimvGate(host,L)||!qcsDataGate(host,d)){host.appendChild(_qclaimvBack());return;}
  const D=qcsDraft('qclaimv-new',{po:'',job:'',vendor:'',touched:false,pick:{},proof:''}),err=qcsEl('div','qcs-err');
  err.setAttribute('role','alert');err.hidden=true;
  const say=function(t){err.textContent=t;err.hidden=!t;};
  host.appendChild(qcsField('PO',qcsSelect({value:D.po,label:'PO',options:[{v:'',label:'Choose a PO'}].concat(d.rows.map(function(r){return{v:r.id,label:r.id+(r.name?' · '+r.name:'')};})),
    on:function(v){D.po=v;D.pick={};D.vendor='';D.touched=false;qcsRepaint(true);}})));
  if(!D.po){host.appendChild(qcsEl('p','qcs-ro','Choose the PO that has the failed pieces.'));host.appendChild(_qclaimvBack());return;}
  const E=qcsEntries(D.po);
  if(E.state!=='ok'){qcsDataGate(host,{state:E.state,error:E.error});host.appendChild(_qclaimvBack());return;}
  const F=qclaimvFailed(E.rows,L.rows);
  host.appendChild(qcsEl('div','qcs-lbl','Failed pieces of '+D.po));
  const total=qcsEl('p','qcs-ro',''),sum=function(){const n=F.rows.filter(function(r){return D.pick[r.id]===true;}).reduce(function(a,r){return a+r.total;},0);total.textContent=n?qclaimvPcs(n)+' picked.':'Nothing picked yet.';};
  if(!F.rows.length)host.appendChild(qcsEmpty('No failed piece is free','Every failed piece of this PO is in a claim already, or none failed in rework.'+(F.claimed?' In a claim: '+F.claimed+'.':'')));
  const picks=qcsEl('div','qclaimv-picks');
  F.rows.forEach(function(r){
    const cb=qcsEl('input');cb.type='checkbox';cb.checked=D.pick[r.id]===true;
    cb.addEventListener('change',function(){if(cb.checked)D.pick[r.id]=true;else delete D.pick[r.id];say('');sum();});
    picks.appendChild(qcsEl('label','qcs-chk',[cb,qcsEl('span','','Size '+r.size+' · '+qclaimvPcs(r.total)+' · '+(r.fault||'no fault written'))]));
  });
  if(F.rows.length)host.appendChild(picks);
  if(F.claimed)host.appendChild(qcsEl('p','qcs-ro',F.claimed+' failed '+(F.claimed===1?'row is':'rows are')+' in a claim already.'));
  host.appendChild(total);sum();
  host.appendChild(qcsField('Work that failed',qcsSelect({value:D.job,label:'Work that failed',options:[{v:'',label:'Choose the work'}].concat(qclaimJobs.map(function(j){return{v:j,label:QCLAIMV_JOB_LABEL[j]||j};})),
    on:function(v){D.job=v;if(!D.touched)D.vendor='';qcsRepaint(true);}})));
  const po=qcsPo(D.po).po||null;
  if(!D.vendor&&!D.touched&&D.job)D.vendor=_qclaimvPoVendor(po,D.job);
  host.appendChild(qcsField('Vendor name',qcsInput({value:D.vendor,max:80,label:'Vendor name',on:function(v){D.vendor=v;D.touched=true;say('');}}),{hint:'As written on the PO. An owner links it to the vendor in Accounts.'}));
  host.appendChild(qcsField('Proof',qcsInput({value:D.proof,max:200,label:'Proof',on:function(v){D.proof=v;say('');}}),{hint:'The reference of the photo, or where the pieces are kept.',req:'(required)'}));
  host.appendChild(err);
  const make=function(send){
    const go=qcsBtn(send?'Save and send to the owner':'Save as a draft',{kind:send?'':'secondary'}),key='qclaimv-new:'+(send?'send':'draft'),row=qcsSaveRow(go,key);
    go.addEventListener('click',function(){
      const b=qclaimvBuildRows(F.rows,D.pick,{poId:D.po,job:D.job,vendorName:D.vendor,proof:D.proof});
      if(!b.ok){say(b.error);return;}
      say('');
      return _qclaimvSave(go,key,'To save a claim for '+D.po,function(r){return'Claim '+r.claim.id+(send?' sent to the owner.':' saved as a draft.');},async function(){
        const r=await qclaimdCreate(b.rows,{proofRef:D.proof.trim()});
        if(!r.ok)return r;
        if(send){const s=await qclaimdSubmit(r.claim.id);if(!s.ok)return{ok:true,claim:r.claim,skipped:r.skipped};return{ok:true,claim:s.claim,skipped:r.skipped};}
        return r;
      },function(){qcsDraftClear('qclaimv-new');qcsGo('mg-claims');});
    });
    return row;
  };
  host.appendChild(qcsEl('div','qclaimv-btns',[make(true),make(false)]));host.appendChild(_qclaimvBack());
}

/* the owner */
function _qclaimvOwnerCard(r,E){
  const D=qcsDraft('qclaimv-own:'+r.id,{rate:r.money&&r.money.rate?String(r.money.rate):r.money&&r.money.suggest?String(r.money.suggest):'',adj:r.money&&r.money.adjAmount?String(r.money.adjAmount):'',reason:r.money?r.money.adjReason:'',vendor:''});
  const kv=[_qclaimvLine('Pieces',r.text,true),_qclaimvLine('Proof',r.proof||'None')],body=[];
  if(r.money&&r.money.priced)kv.push(_qclaimvLine('To take off',qclaimvRs(r.money.ask)));
  if(r.money&&r.money.priced)kv.push(_qclaimvLine('Amount',qclaimvPcs(r.pieces)+' x '+qclaimvRs(r.money.rate)+' = '+qclaimvRs(r.money.amount),true));
  if(r.money&&r.money.adjAmount!==null)kv.push(_qclaimvLine('Billing adjustment',qclaimvRs(r.money.adjAmount)+' off the bill'+(r.money.adjReason?'. '+r.money.adjReason:''),true));
  body.push(qcsEl('div','qclaimv-kv',kv));
  if(r.reason)body.push(qcsEl('p','qcs-ro',r.reason));
  if(r.result)body.push(qcsEl('p','qcs-ro',r.result));
  if(r.rejectReason)body.push(qcsEl('p','qcs-ro','Rejected: '+r.rejectReason));
  const saving=qcsCanSave();
  if(saving&&r.may.link){
    if(E.vendorState==='error'||!E.vendors.length)body.push(qcsEl('p','qcs-ro',E.state==='loading'?'Reading the vendors of Accounts.':'The vendors of Accounts could not be read. Open Accounts, Vendors, then come back.'));
    else{
      const nodes=[],sg=E.vsuggest&&E.vsuggest[r.id];
      if(sg){
        const ok=qcsBtn('Confirm vendor',{kind:'secondary'}),orow=qcsSaveRow(ok,'qclaimv-confirm:'+r.id);
        ok.addEventListener('click',function(){return _qclaimvSave(ok,'qclaimv-confirm:'+r.id,'To link '+r.id,r.id+' linked.',function(){return qclaimdLink(r.id,sg.no);},function(){qclaimvExtras(true);});});
        nodes.push(qcsEl('div','qclaimv-inl',[qcsEl('p','qcs-ro','The PO names '+sg.name+' for this work.'),orow]));
      }
      const sel=qcsSelect({value:D.vendor,label:'Vendor',options:[{v:'',label:'Choose the vendor'}].concat(E.vendors.map(function(v){return{v:v.no,label:v.name};})),on:function(v){D.vendor=v;}}),go=qcsBtn('Link vendor',{kind:'secondary'}),row=qcsSaveRow(go,'qclaimv-link:'+r.id);
      go.addEventListener('click',function(){if(!D.vendor){_qclaimvSay(go,'qclaimv-link:'+r.id,'Choose the vendor first.');return;}return _qclaimvSave(go,'qclaimv-link:'+r.id,'To link '+r.id,r.id+' linked.',function(){return qclaimdLink(r.id,D.vendor);},function(){qclaimvExtras(true);});});
      nodes.push(qcsEl('div','qclaimv-inl',[qcsField('Vendor in Accounts',sel),row]));
      body.push(_qclaimvSec('',nodes));
    }
  }
  if(saving&&r.may.recheck){
    const go=qcsBtn('Check the bill again',{kind:'secondary'}),row=qcsSaveRow(go,'qclaimv-recheck:'+r.id);
    go.addEventListener('click',function(){return _qclaimvSave(go,'qclaimv-recheck:'+r.id,'To check '+r.id,'Checked.',function(){return qclaimdRelink(r.id);});});
    body.push(_qclaimvSec('',[row]));
  }
  if(saving&&r.may.price){
    const go=qcsBtn('Save the rate',{kind:'secondary'}),row=qcsSaveRow(go,'qclaimv-price:'+r.id);
    go.addEventListener('click',function(){
      if(!/^\d{1,9}$/.test(D.rate.trim())||+D.rate<1){_qclaimvSay(go,'qclaimv-price:'+r.id,'Write the rate in whole rupees, 1 or more.');return;}
      return _qclaimvSave(go,'qclaimv-price:'+r.id,'To price '+r.id,'Rate saved.',function(){return qclaimdPrice(r.id,+D.rate.trim());});
    });
    body.push(_qclaimvSec('',[qcsEl('div','qclaimv-inl',[qcsField('Rate per piece (Rs)',qcsInput({value:D.rate,mode:'numeric',max:9,label:'Rate per piece',on:function(v){D.rate=v;}})),row]),
      qcsEl('div','qcs-hint',r.money.suggest?'The bill says '+qclaimvRs(r.money.suggest)+'.':'From the PO or the bill.')]));
  }
  if(saving&&r.may.adjust){
    const go=qcsBtn('Save the billing adjustment',{kind:'secondary'}),row=qcsSaveRow(go,'qclaimv-adj:'+r.id);
    go.addEventListener('click',function(){
      const t=D.adj.trim();
      if(t&&!/^\d{1,9}$/.test(t)){_qclaimvSay(go,'qclaimv-adj:'+r.id,'Write the amount in whole rupees.');return;}
      return _qclaimvSave(go,'qclaimv-adj:'+r.id,'To adjust '+r.id,t?'Adjustment saved.':'Back to pieces x rate.',function(){return qclaimdAdjust(r.id,t?+t:null,D.reason);});
    });
    body.push(_qclaimvSec('Billing adjustment',[qcsField('Rs to take off',qcsInput({value:D.adj,mode:'numeric',max:9,label:'Billing adjustment amount',on:function(v){D.adj=v;}}),{hint:'Leave empty to take off pieces x rate.'}),
      qcsField('Reason',qcsInput({value:D.reason,max:200,label:'Reason for the billing adjustment',on:function(v){D.reason=v;}})),row]));
  }
  const acts=[];
  if(saving&&r.may.approve){
    const go=qcsBtn(r.status==='next_bill'?'Next bill is here: deduct':'Approve'),row=qcsSaveRow(go,'qclaimv-ok:'+r.id);
    go.addEventListener('click',function(){
      return _qclaimvSave(go,'qclaimv-ok:'+r.id,'To approve '+r.id,function(x){return x.owed?r.id+' is owed on the next bill.':r.id+' is taken off the bill.';},function(){return qclaimdApprove(r.id);},function(){qclaimvExtras(true);});
    });
    acts.push(row);
  }
  if(saving&&r.may.reject)acts.push(qcsBtn('Reject',{kind:'destructive',on:function(){
    const dlg=qcsmaAsk({key:'qclaimv-no:'+r.id,title:'Reject '+r.id,text:'Nothing is taken off. The QC manager sees your reason.',min:5,button:'Reject claim',label:'To reject '+r.id,toast:r.id+' rejected.',
      run:function(x){return _qclaimvRun(function(){return qclaimdReject(r.id,x.reason);});},done:function(){qclaimvList(true);}});
    _qclaimvDlg(dlg);
  }}));
  acts.push(qcsBtn('Claim sheet',{kind:'outline',icon:'printer',on:function(){qclaimvPrint(r.id);}}));
  body.push(qcsEl('div','qclaimv-acts',acts));
  return qcsCard({title:r.title,desc:_qclaimvBadge(r),body:body});
}
/* The reject dialog comes from the shared ask box (big buttons, the save in the primary style). Here the same size as the other buttons, and the save is the destructive one. */
function _qclaimvDlg(dlg){
  if(!dlg||!dlg.el)return;
  Array.prototype.forEach.call(dlg.el.querySelectorAll('.qcs-df .qcs-btn,.qcs-act .qcs-btn'),function(b){
    b.classList.remove('qcs-big');b.classList.add('qclaimv-dlgbtn');
    if(/^Reject claim/.test(b.textContent))b.classList.add('qcs-destructive');
  });
}
function _qclaimvReconCard(hit,saving){
  const go=qcsBtn('Reverse claim',{kind:'secondary'}),row=qcsSaveRow(go,'qclaimv-rev:'+hit.claimId);
  go.addEventListener('click',function(){return _qclaimvSave(go,'qclaimv-rev:'+hit.claimId,'To reverse '+hit.claimId,hit.claimId+(hit.all?' reversed and closed.':' cut back.'),function(){return qclaimdReverse(hit.claimId,hit.ids);},function(){qclaimvExtras(true);});});
  return qcsCard({title:hit.claimId+' · '+hit.poId,desc:qcsBadge('warn','Rework undone'),body:[qcsEl('p','qcs-ro',qclaimvPcs(hit.pieces)+' of this claim '+(hit.pieces===1?'is':'are')+' no longer failed, because the rework was undone. '+(hit.all?'Reversing closes the claim.':'Reversing cuts the claim back to the rest.')),saving?row:null]});
}
function _qclaimvOwnerHome(host){
  host.appendChild(qcsHead('Claims to decide','فیصلے کے دعوے','Price a claim, ask for another amount if you want, then approve or reject. Approving takes the amount off the vendor bill.'));
  const L=qclaimvList();
  if(!_qclaimvGate(host,L))return;
  const own=_qclaimvOwner(),E=qclaimvExtras();
  if(!own)host.appendChild(qcsAlert('','Money is for the owners','This login sees the claims and no amounts.','lock'));
  const open=L.rows.filter(function(c){return c.status==='waiting'||c.status==='unlinked';}).length,next=L.rows.filter(function(c){return c.status==='next_bill';}).length,
    checked=own&&(E.undoneState==='ok'||E.undoneState==='part'),hits=checked?qclaimvReconcile(E.undone,L.rows):[];
  const tiles=[{label:'To decide',n:open,kind:open?'warn':''},{label:'Owed on next bill',n:next,kind:next?'warn':''}];
  if(hits.length)tiles.push({label:'Rework undone',n:hits.length,kind:'bad'});   // only when something is undone: a tile that says 0, or "not read", adds nothing
  host.appendChild(_qclaimvTiles(tiles));
  if(own&&E.undoneState==='error')host.appendChild(qcsAlert('warn','Undone rework not checked','The rework rows could not be read, so it is not known whether a claim holds an undone piece.'));
  if(own&&E.undoneState==='part')host.appendChild(qcsAlert('warn','Only the first '+QCLAIMV_SCAN_MAX+' POs were checked for undone rework',''));
  if(hits.length){host.appendChild(qcsEl('div','qcs-lbl','Rework was undone'));hits.forEach(function(h){host.appendChild(_qclaimvReconCard(h,own&&qcsCanSave()));});}
  const G=qclaimvOwnerGroups(L.rows,{isOwner:own,suggest:E.suggest});
  if(!G.length)host.appendChild(qcsEmpty('Nothing to decide','A claim the QC manager sends shows here.'));
  G.forEach(function(g){host.appendChild(qcsEl('div','qcs-lbl',g.title));g.rows.forEach(function(r){host.appendChild(_qclaimvOwnerCard(r,E));});});
  host.appendChild(qcsAct(qcsBtn('Read again',{kind:'outline',on:function(){qclaimvList(true);qcsRepaint(true);}})));
}

/* the tiles on "Needs you" (js/qc-v1-manager.js asks, typeof-guarded) */
function qclaimvNeeds(host,group){
  const role=typeof qcsRole==='function'?qcsRole():null;
  if(['manager','opsmgr','owner','viewer'].indexOf(role)<0)return;
  group('Supplier claims');
  const L=qclaimvList(),ok=L.state==='ok',n=function(st){return ok?L.rows.filter(function(c){return c.status===st;}).length:L.state==='loading'||L.state==='idle'?'…':null;},tiles=[];
  if(role==='owner'||role==='viewer'){const a=ok?L.rows.filter(function(c){return c.status==='waiting'||c.status==='unlinked';}).length:n('');tiles.push({label:'Claims to decide',n:a,kind:a&&a!=='…'?'warn':'',go:'ow-claims'});}
  if(role!=='owner'){
    const d=n('draft'),u=n('unlinked');
    tiles.push({label:'Claims to send',n:d,kind:d&&d!=='…'?'warn':'',go:'mg-claims'},{label:'Pending, not linked',n:u,kind:u&&u!=='…'?'warn':'',go:'mg-claims'});
  }
  host.appendChild(_qclaimvTiles(tiles));
  if(L.state==='error')host.appendChild(qcsEl('p','qcs-ro',L.error));
}

if(typeof qcsRegister==='function'){
  qcsRegister({id:'mg-claims',draft:true,render:_qclaimvQcHome});
  qcsRegister({id:'mg-claim-new',draft:true,render:_qclaimvNew});
  qcsRegister({id:'ow-claims',draft:true,render:_qclaimvOwnerHome});
}
if(typeof module!=='undefined'&&module.exports){
  module.exports={qclaimvPoNames,qclaimvVendorFor,qclaimvPublic,qclaimvQcRow,qclaimvOwnerRow,qclaimvGroups,qclaimvOwnerGroups,qclaimvFailed,qclaimvBuildRows,qclaimvReconcile,qclaimvReason,qclaimvFaultText};
}
