/* ─────────────────────────────────────────────────────────────────────────
   js/bundle-trips.js — printing handoff scans: NOTE which cut bundles went out to an outside vendor and came back.

   Two small steps and nothing else. Cutting (Kashif, login `uzaib`) ticks the bundles that left in a box (scan OUT, js/po-entry.js block 4d);
   QC (Haris / Faizan / owners) records them back as part of the receive (scan IN, js/qc-dept.js). It is a NOTE:
     - no new PO stage, a job or pass still closes by pieces and size, the QC tolerance is untouched, billing is untouched;
     - the gate pass is stored as a NUMBER STRING only, no gatepasses document is ever written.
   Stored on each `bundles` document (only when somebody scans; old bundles are never touched):
     vendorTrips: [{n, process, partner, outAt, outBy, expectedBack, gpNum, jobId, status:'out'|'back', backAt, backBy, damagedQty}]  (append only)
     vendorStatus: 'out' | 'back'
   and a summary on the PO's printing_jobs document: bundleTripsOut (bundle numbers ever sent, sorted), lastOutAt.

   Names: bt* / _bt* / BT_*. Classic script; the pure half has a guarded module.exports so node can test it. Everything that touches
   other files is reached at call time behind typeof. Firestore: `bundles` and `printing_jobs` are `write: if signedIn()` (no allow-list), so
   no rules change is needed.
   ───────────────────────────────────────────────────────────────────────── */

const BT_PROCESSES=[['rubber','Rubber Print'],['plastisol','Screen / Plastisol'],['puff','Puff Print'],['sublimation','Sublimation'],['embroidery','Embroidery'],['dtf','DTF'],['dye','Garment dye'],['washing','Washing']];
const BT_PARTNER_DEFAULT='Asghar Printing';
const BT_MAX_BUNDLES=60;
const BT_DATE_RE=/^\d{4}-\d{2}-\d{2}$/;

function _btObj(x){return x!==null&&typeof x==='object'&&!Array.isArray(x);}
function _btStr(v,n){return String(v==null?'':v).trim().slice(0,n);}
/** The bundle's number as a string (#1..): bundleNumber, else bundleId, else the document key. */
function btBundleNo(b){
  if(!_btObj(b))return'';
  return String(b.bundleNumber!==undefined&&b.bundleNumber!==null?b.bundleNumber:(b.bundleId!==undefined?b.bundleId:b.fbKey||''));
}
/** 'out' | 'back' | '' (never scanned). */
function btStatus(b){return _btObj(b)&&(b.vendorStatus==='out'||b.vendorStatus==='back')?b.vendorStatus:'';}
function btTrips(b){return _btObj(b)&&Array.isArray(b.vendorTrips)?b.vendorTrips.filter(_btObj):[];}
/** The latest trip, or null. */
function btLatestTrip(b){const t=btTrips(b);return t.length?t[t.length-1]:null;}
/** PKT calendar day (YYYY-MM-DD) of a millisecond time. */
function btPktDay(ms){return new Date(ms+5*3600000).toISOString().slice(0,10);}
function btValidDay(s){
  if(typeof s!=='string'||!BT_DATE_RE.test(s))return false;
  const d=new Date(s+'T00:00:00Z');
  return !isNaN(d.getTime())&&d.toISOString().slice(0,10)===s;
}
/** Is this bundle still out AND past its expected-back day? today = 'YYYY-MM-DD' (PKT). A trip with no date is never late. */
function btIsLate(b,today){
  if(btStatus(b)!=='out')return false;
  const t=btLatestTrip(b);
  return !!(t&&btValidDay(t.expectedBack)&&btValidDay(today)&&today>t.expectedBack);
}
/** May this bundle go out now? A bundle already out cannot; one that came back (or never went) can. */
function btCanSend(b){
  if(!_btObj(b))return{ok:false,code:'missing',why:'That bundle could not be found.'};
  if(btStatus(b)==='out')return{ok:false,code:'already-out',why:'Bundle #'+btBundleNo(b)+' is already out at printing.'};
  return{ok:true};
}
/** Does this PO get the scan-out block? flow:2, live, printing/embellishment work ticked. -> {ok,why} (why only when not). */
function btPoEligible(po){
  if(!_btObj(po)||po.flow!==2)return{ok:false,why:'legacy'};
  const live=typeof poeStageOf==='function'?poeStageOf(po)==='live':!!(_btObj(po.cutEntry)&&po.cutEntry.committedAt);
  if(!live)return{ok:false,why:'not-live'};
  if(!(_btObj(po.embellishment)&&po.embellishment.required===true))return{ok:false,why:'no-printing'};
  return{ok:true};
}
/** Clean what was typed at scan-out. v = {partner, process, expectedBack, gpNum}. -> {ok,value} | {ok:false,problems[]} */
function btCleanOut(v,today){
  v=_btObj(v)?v:{};
  const partner=_btStr(v.partner,60),process=_btStr(v.process,30),gpNum=_btStr(v.gpNum,30),eb=_btStr(v.expectedBack,10),problems=[];
  if(!partner)problems.push('partner');
  if(!process)problems.push('process');
  if(eb&&!btValidDay(eb))problems.push('expectedBack');
  else if(eb&&btValidDay(today)&&eb<today)problems.push('expectedBackPast');
  if(gpNum&&!/^[A-Za-z0-9][A-Za-z0-9 \-\/]*$/.test(gpNum))problems.push('gpNum');
  return problems.length?{ok:false,problems:problems}:{ok:true,value:{partner:partner,process:process,expectedBack:eb||'',gpNum:gpNum}};
}
/** The trip appended at scan-out. */
function btNewTrip(b,v,o){
  return{n:btTrips(b).length+1,process:v.process,partner:v.partner,outAt:o.at,outBy:o.by,expectedBack:v.expectedBack||'',gpNum:v.gpNum||'',jobId:o.jobId||'',status:'out'};
}
/** The fields to write on a bundle going OUT: an array that keeps every earlier trip. -> {ok,patch,trip} | {ok:false,code,why} */
function btSendPatch(b,v,o){
  const c=btCanSend(b);if(!c.ok)return c;
  const trip=btNewTrip(b,v,o);
  return{ok:true,trip:trip,patch:{vendorTrips:btTrips(b).concat([trip]),vendorStatus:'out'}};
}
/** The fields to write on a bundle coming BACK: the latest trip gets backAt/backBy (and damagedQty when given), status 'back'. */
function btBackPatch(b,o){
  if(!_btObj(b))return{ok:false,code:'missing',why:'That bundle could not be found.'};
  if(btStatus(b)!=='out')return{ok:false,code:'not-out',why:'Bundle #'+btBundleNo(b)+' is not out at printing.'};
  const trips=btTrips(b);if(!trips.length)return{ok:false,code:'no-trip',why:'Bundle #'+btBundleNo(b)+' has no trip on file.'};
  const last=Object.assign({},trips[trips.length-1],{status:'back',backAt:o.at,backBy:o.by});
  if(o.damagedQty!==undefined&&o.damagedQty!==null&&o.damagedQty!==''){
    const d=Number(o.damagedQty);
    if(!(isFinite(d)&&d>=0&&Math.floor(d)===d&&d<=100000))return{ok:false,code:'damaged',why:'Damaged pieces must be a whole number, 0 or more.'};
    last.damagedQty=d;
  }
  return{ok:true,trip:last,patch:{vendorTrips:trips.slice(0,-1).concat([last]),vendorStatus:'back'}};
}
/** The summary written on the PO's print job: bundle numbers ever sent (sorted, unique) and the time of the last scan-out. */
function btJobPatch(job,numbers,at){
  const have=_btObj(job)&&Array.isArray(job.bundleTripsOut)?job.bundleTripsOut.map(String):[];
  const all=have.concat(numbers.map(String)).filter(function(x,i,a){return a.indexOf(x)===i;}).sort(function(a,b){const x=+a,y=+b;return isFinite(x)&&isFinite(y)&&x!==y?x-y:(a<b?-1:a>b?1:0);});
  return{bundleTripsOut:all,lastOutAt:at};
}
/** Bundles still at the vendor: {bundles, pcs, late}. rows = [{vendorStatus, vendorTrips, units|exp}], today = PKT day. */
function btOutSummary(rows,today){
  let bundles=0,pcs=0,late=0;
  (Array.isArray(rows)?rows:[]).forEach(function(r){
    if(btStatus(r)!=='out')return;
    bundles++;pcs+=Number(r.units!==undefined?r.units:r.exp)||0;if(btIsLate(r,today))late++;
  });
  return{bundles:bundles,pcs:pcs,late:late};
}
/** Passes a person can pick: returnable garment passes still open for this party (name contains the partner, any case). Only {id,dest,date}. */
function btPassChoices(passes,partner){
  const q=_btStr(partner,60).toLowerCase();
  return(Array.isArray(passes)?passes:[]).filter(function(p){
    return _btObj(p)&&p.id&&p.expectReturn===true&&!p.closedAt&&p.gpType==='garments'&&!p.voided&&(!q||String(p.dest||'').toLowerCase().indexOf(q)>-1);
  }).slice(0,40).map(function(p){return{id:String(p.id),dest:String(p.dest||''),date:String(p.date||'')};});
}

/* ═══ Writers (browser) ═══════════════════════════════════════════════════ */
function _btNow(){
  try{if(typeof hrmServerNow==='function'){const n=hrmServerNow();if(typeof n==='number'&&isFinite(n))return n;}}catch(e){}   // the repo's server-synced clock (js/hrm.js)
  return Date.now();
}
function _btSyncClock(){try{if(typeof hrmSyncServerClock==='function')return Promise.resolve(hrmSyncServerClock()).catch(function(){});}catch(e){}return Promise.resolve();}
function _btWho(){try{if(typeof session!=='undefined'&&session&&session.u)return{u:session.u,name:session.name||session.u};}catch(e){}return null;}
function _btFail(code,error,extra){return Object.assign({ok:false,code:code,error:error},extra||{});}
function _btErr(code,msg){const e=new Error(msg);e.bt=code;return e;}
function _btFromError(e){
  if(e&&e.bt)return _btFail(e.bt,e.message);
  const m=String(e&&e.message||e),c=String(e&&e.code||'');
  if(c==='permission-denied'||/permission|insufficient/i.test(m))return _btFail('permission','The server refused this write ('+m+'). Nothing was saved.');
  if(c==='unavailable'||/offline|network|unavailable/i.test(m))return _btFail('offline','No connection. Nothing was saved. Try again when the connection is back.');
  return _btFail('failed',m+' Nothing was saved.');
}
function _btOffline(){try{return typeof navigator!=='undefined'&&navigator&&navigator.onLine===false;}catch(e){return false;}}

/** Read the PO's bundle documents fresh from the server. -> {ok,rows} | {ok:false,...}. Never throws. */
async function btLoadBundles(poId){
  try{
    const snap=await getDocs(query(collection(db,'bundles'),where('poId','==',poId),limit(200)));
    if(snap&&snap.metadata&&snap.metadata.fromCache===true)return _btFail('unread','The bundles could only be read from this device\'s saved copy, not from the server.');
    const rows=((snap&&snap.docs)||[]).map(function(d){return Object.assign({},d.data(),{fbKey:d.id});});
    rows.sort(function(a,b){return(+btBundleNo(a))-(+btBundleNo(b));});
    return{ok:true,rows:rows};
  }catch(e){return _btFromError(e);}
}
/** The PO's print job (by poNumber), or null: {_id, ...}. Reads the list the printing module holds, else asks the server. */
async function btFindJob(poId){
  try{
    if(typeof allPrintingJobs!=='undefined'&&Array.isArray(allPrintingJobs)&&allPrintingJobs.length){
      const j=allPrintingJobs.find(function(x){return x&&x.poNumber===poId&&x._id;});
      if(j)return j;
    }
    const snap=await getDocs(query(collection(db,'printing_jobs'),where('poNumber','==',poId),limit(5)));
    const docs=(snap&&snap.docs)||[];
    const d=docs.find(function(x){return !/^cancel/i.test(String((x.data()||{}).status||''));})||docs[0];
    return d?Object.assign({},d.data(),{_id:d.id}):null;
  }catch(e){return null;}
}

/**
 * SCAN OUT. o = {poId, bundleKeys:[doc keys], partner, process, expectedBack, gpNum, jobId (or ''), po?}. One transaction: every ticked bundle
 * is re-read, must belong to the PO and not be out; each gets a trip appended; the print job (when there is one) gets the summary.
 * Never throws. -> {ok:true, sent:[numbers], jobWritten} | {ok:false, code, error}
 */
async function btScanOut(o){
  try{
    o=o||{};
    const who=_btWho();
    if(!who||who.u!=='uzaib')return _btFail('forbidden','Only cutting (Kashif) sends bundles out. Nothing was saved.');
    if(typeof o.poId!=='string'||!/^PO-[0-9]{3,}$/.test(o.poId))return _btFail('invalid','That is not a PO number.');
    const keys=Array.isArray(o.bundleKeys)?o.bundleKeys.filter(function(k,i,a){return typeof k==='string'&&k&&a.indexOf(k)===i;}):[];
    if(!keys.length)return _btFail('none','Tick at least one bundle. Nothing was saved.');
    if(keys.length>BT_MAX_BUNDLES)return _btFail('invalid','Too many bundles in one go (at most '+BT_MAX_BUNDLES+').');
    if(_btOffline())return _btFail('offline','No connection. Nothing was saved. Try again when the connection is back.');
    if(typeof runTransaction!=='function'||typeof db==='undefined')return _btFail('unavailable','The database code is not loaded. Reload the page. Nothing was saved.');
    await _btSyncClock();
    const at=_btNow(),clean=btCleanOut(o,btPktDay(at));
    if(!clean.ok)return _btFail('invalid','Check the '+clean.problems.join(', ')+'. Nothing was saved.',{problems:clean.problems});
    const jobRef=o.jobId?doc(db,'printing_jobs',o.jobId):null;
    const res=await runTransaction(db,async function(tx){
      const reads=[];
      for(const k of keys){const s=await tx.get(doc(db,'bundles',k));reads.push({k:k,s:s});}
      let job=null;
      if(jobRef){const js=await tx.get(jobRef);job=js&&js.exists()?js.data():null;}
      const plan=[];
      for(const r of reads){
        if(!r.s||!r.s.exists())throw _btErr('missing','Bundle '+r.k+' is not on file any more. Nothing was saved.');
        const b=Object.assign({},r.s.data(),{fbKey:r.k});
        if(b.poId!==o.poId)throw _btErr('mismatch','Bundle '+r.k+' belongs to another PO. Nothing was saved.');
        const p=btSendPatch(b,clean.value,{at:at,by:who.u,jobId:o.jobId||''});
        if(!p.ok)throw _btErr(p.code,p.why+' Nothing was saved.');
        plan.push({k:r.k,no:btBundleNo(b),patch:p.patch});
      }
      plan.forEach(function(p){tx.update(doc(db,'bundles',p.k),p.patch);});
      if(jobRef&&job)tx.update(jobRef,btJobPatch(job,plan.map(function(p){return p.no;}),at));
      return{sent:plan.map(function(p){return p.no;}),jobWritten:!!(jobRef&&job)};
    });
    return Object.assign({ok:true},res);
  }catch(e){return _btFromError(e);}
}

/**
 * SCAN IN: the first half of a QC receive. Marks the bundle's latest trip back (backAt, backBy, optional damagedQty), vendorStatus 'back'.
 * Cannot go back twice (a bundle not out is refused). Never throws. o = {poId, bundleKey, damagedQty}
 */
async function btScanIn(o){
  try{
    o=o||{};
    const who=_btWho();
    if(!who)return _btFail('forbidden','Not signed in. Nothing was saved.');
    if(typeof o.bundleKey!=='string'||!o.bundleKey)return _btFail('invalid','No bundle chosen.');
    if(_btOffline())return _btFail('offline','No connection. Nothing was saved. Try again when the connection is back.');
    if(typeof runTransaction!=='function'||typeof db==='undefined')return _btFail('unavailable','The database code is not loaded. Reload the page. Nothing was saved.');
    await _btSyncClock();
    const at=_btNow();
    const ref=doc(db,'bundles',o.bundleKey);
    const res=await runTransaction(db,async function(tx){
      const s=await tx.get(ref);
      if(!s||!s.exists())throw _btErr('missing','That bundle is not on file any more. Nothing was saved.');
      const b=Object.assign({},s.data(),{fbKey:o.bundleKey});
      if(o.poId&&b.poId!==o.poId)throw _btErr('mismatch','That bundle belongs to another PO. Nothing was saved.');
      const p=btBackPatch(b,{at:at,by:who.u,damagedQty:o.damagedQty});
      if(!p.ok)throw _btErr(p.code,p.why+' Nothing was saved.');
      tx.update(ref,p.patch);
      return{trip:p.trip};
    });
    return Object.assign({ok:true},res);
  }catch(e){return _btFromError(e);}
}

/* ═══ Scan-out block 4d (drawn inside js/po-entry.js, which only hooks it in) ═══════════════ */
const _btUi={poId:'',state:'idle',rows:[],err:'',job:null,sel:Object.create(null),partner:'',process:'',expectedBack:'',gpNum:'',msg:null,busy:false};
function _btE(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined&&text!==null)n.textContent=text;return n;}
function _btD(key,params){return typeof phI18nD==='function'?phI18nD(key,params):String(key);}
function _btT(node,key,params){if(typeof phI18nSet==='function')phI18nSet(node,_btD(key,params));else node.textContent=String(key);return node;}
function _btTE(tag,cls,key,params){return _btT(_btE(tag,cls),key,params);}
function _btToday(){return btPktDay(_btNow());}
function _btHost(){return document.getElementById('poe-vendor');}
function _btJobProcess(job,po){
  const known=BT_PROCESSES.map(function(x){return x[0];});
  const p=job&&job.processType||po&&po.embellishment&&po.embellishment.processType||'';
  return known.indexOf(p)>-1?p:'rubber';
}
/** The 4d block for a PO, or null when this PO does not get one (legacy, not live, no printing work, no bundles once read). Called by po-entry. */
function btScanOutNode(po,canEdit){
  if(!btPoEligible(po).ok)return null;
  if(_btUi.poId!==po.id){
    Object.assign(_btUi,{poId:po.id,state:'idle',rows:[],err:'',job:null,sel:Object.create(null),partner:'',process:'',expectedBack:'',gpNum:'',msg:null,busy:false});
  }
  const host=_btE('div','poe-sec bt-sec');host.id='poe-vendor';
  _btUi.canEdit=!!canEdit;
  if(_btUi.state==='idle')_btLoad(po);
  _btPaint(host,po);
  return host;
}
async function _btLoad(po){
  _btUi.state='loading';
  const id=po.id;
  const r=await btLoadBundles(id),job=await btFindJob(id);
  if(_btUi.poId!==id)return;
  if(!r.ok){_btUi.state='error';_btUi.err=r.error||'';}
  else{
    _btUi.state='ok';_btUi.rows=r.rows;_btUi.job=job;
    if(!_btUi.partner)_btUi.partner=job&&job.vendorName||BT_PARTNER_DEFAULT;
    if(!_btUi.process)_btUi.process=_btJobProcess(job,po);
  }
  const h=_btHost();if(h)_btPaint(h,po);
}
function _btProcLabel(k){return _btD('bt.p_'+k);}
function _btChip(row,today){
  const st=btStatus(row);
  if(st==='out')return btIsLate(row,today)?{cls:'bt-chip bt-late',key:'bt.late'}:{cls:'bt-chip bt-out',key:'bt.at_printing'};
  if(st==='back')return{cls:'bt-chip bt-back',key:'bt.back'};
  return null;
}
function _btPaint(host,po){
  while(host.firstChild)host.removeChild(host.firstChild);
  const t=_btE('div','poe-sec-t');t.appendChild(_btE('span','poe-no','4d'));t.appendChild(_btTE('span','poe-sec-name','bt.title'));host.appendChild(t);
  if(_btUi.state==='loading'||_btUi.state==='idle'){host.appendChild(_btTE('div','poe-note','bt.reading'));return;}
  if(_btUi.state==='error'){host.appendChild(_btTE('div','poe-alert','bt.read_err',{err:_btUi.err}));return;}
  const rows=_btUi.rows;
  if(!rows.length){host.appendChild(_btTE('div','poe-note bt-empty','bt.no_bundles'));return;}
  const today=_btToday(),out=rows.filter(function(r){return btStatus(r)==='out';}).length;
  host.appendChild(_btTE('div','bt-count','bt.count',{n:out,t:rows.length}));
  if(!_btUi.job)host.appendChild(_btTE('div','poe-note bt-nojob','bt.no_job'));
  const edit=_btUi.canEdit;
  if(!edit)host.appendChild(_btTE('div','poe-note bt-ro','bt.ro_pc'));
  if(edit){
    const f=_btE('div','bt-form');
    const field=function(key,node){const w=_btE('label','bt-field');w.appendChild(_btTE('span','bt-k',key));w.appendChild(node);f.appendChild(w);};
    const partner=_btE('input','bt-in');partner.type='text';partner.id='bt-partner';partner.maxLength=60;partner.value=_btUi.partner;
    partner.oninput=function(){_btUi.partner=partner.value;};field('bt.partner',partner);
    const proc=_btE('select','bt-in');proc.id='bt-process';
    BT_PROCESSES.forEach(function(p){const o=_btE('option','',_btProcLabel(p[0]));o.value=p[0];if(p[0]===_btUi.process)o.selected=true;proc.appendChild(o);});
    proc.onchange=function(){_btUi.process=proc.value;};field('bt.process',proc);
    const eb=_btE('input','bt-in');eb.type='date';eb.id='bt-expected';eb.min=today;eb.value=_btUi.expectedBack;eb.onchange=function(){_btUi.expectedBack=eb.value;};field('bt.expected',eb);
    const gp=_btE('input','bt-in');gp.type='text';gp.id='bt-gp';gp.maxLength=30;gp.value=_btUi.gpNum;gp.setAttribute('list','bt-gp-list');
    gp.oninput=function(){_btUi.gpNum=gp.value;};field('bt.gp',gp);
    const dl=_btE('datalist');dl.id='bt-gp-list';
    btPassChoices(typeof allPasses!=='undefined'?allPasses:[],_btUi.partner).forEach(function(p){const o=_btE('option');o.value=p.id;o.label=p.id+' · '+p.dest+(p.date?' · '+p.date:'');dl.appendChild(o);});
    f.appendChild(dl);
    host.appendChild(f);
    host.appendChild(_btTE('div','bt-pick-h','bt.pick'));
  }
  const list=_btE('div','bt-list');
  rows.forEach(function(r){
    const no=btBundleNo(r),isOut=btStatus(r)==='out',row=_btE('label','bt-row'+(isOut?' bt-row-out':''));row.setAttribute('data-bundle',no);
    const cb=_btE('input');cb.type='checkbox';cb.checked=!!_btUi.sel[r.fbKey];cb.disabled=!edit||isOut||_btUi.busy;
    cb.onchange=function(){if(cb.checked)_btUi.sel[r.fbKey]=true;else delete _btUi.sel[r.fbKey];_btPaint(host,po);};
    row.appendChild(cb);
    const n=_btE('span','bt-no');n.appendChild(_btTE('span','bt-lab','bt.bundle'));n.appendChild(document.createTextNode(' #'+no));row.appendChild(n);
    const sz=_btE('span','bt-sz');sz.appendChild(_btTE('span','bt-lab','bt.size'));sz.appendChild(document.createTextNode(' '+(r.size||'—')));row.appendChild(sz);
    const q=_btE('span','bt-q');q.appendChild(_btTE('span','bt-lab','bt.pcs'));q.appendChild(document.createTextNode(' '+(r.units!==undefined?r.units:'—')));row.appendChild(q);
    const c=_btChip(r,today);if(c)row.appendChild(_btTE('span',c.cls,c.key));
    list.appendChild(row);
  });
  host.appendChild(list);
  if(_btUi.msg){const m=_btE('div','bt-msg '+(_btUi.msg.ok?'bt-ok':'bt-bad'));_btT(m,_btUi.msg.key,_btUi.msg.params);m.setAttribute('role','alert');host.appendChild(m);}
  if(edit){
    const n=Object.keys(_btUi.sel).length;
    const b=_btE('button','btn-outline bt-go');b.type='button';b.id='bt-go';
    _btT(b,_btUi.busy?'bt.saving':'bt.confirm',{n:n});
    b.disabled=_btUi.busy||!n;
    b.onclick=function(){_btSubmit(po);};
    host.appendChild(b);
    host.appendChild(_btTE('div','bt-fine','bt.fine'));
  }
}
async function _btSubmit(po){
  if(_btUi.busy)return;
  const keys=Object.keys(_btUi.sel);
  if(!keys.length){_btUi.msg={ok:false,key:'bt.m_none'};_btPaint(_btHost(),po);return;}
  _btUi.busy=true;_btUi.msg=null;_btPaint(_btHost(),po);
  const r=await btScanOut({poId:po.id,bundleKeys:keys,partner:_btUi.partner,process:_btUi.process,expectedBack:_btUi.expectedBack,gpNum:_btUi.gpNum,jobId:_btUi.job&&_btUi.job._id||''});
  _btUi.busy=false;
  if(r.ok){
    _btUi.sel=Object.create(null);_btUi.msg={ok:true,key:'bt.m_saved',params:{n:r.sent.length}};
    if(_btUi.job&&r.jobWritten)_btUi.job=Object.assign({},_btUi.job,btJobPatch(_btUi.job,r.sent,_btNow()));
    const rr=await btLoadBundles(po.id);if(rr.ok)_btUi.rows=rr.rows;
  }else{
    _btUi.msg={ok:false,key:'bt.m_fail',params:{err:r.error||''}};
    if(r.code==='already-out'||r.code==='mismatch'){const rr=await btLoadBundles(po.id);if(rr.ok){_btUi.rows=rr.rows;_btUi.sel=Object.create(null);}}
  }
  const h=_btHost();if(h)_btPaint(h,po);
}

if(typeof module!=='undefined'&&module.exports){
  module.exports={BT_PROCESSES,BT_PARTNER_DEFAULT,btBundleNo,btStatus,btTrips,btLatestTrip,btPktDay,btValidDay,btIsLate,btCanSend,btPoEligible,btCleanOut,btNewTrip,btSendPatch,btBackPatch,btJobPatch,btOutSummary,btPassChoices};
}
