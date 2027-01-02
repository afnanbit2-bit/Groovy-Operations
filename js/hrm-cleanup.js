/* ─────────────────────────────────────────────────────────────────────────
   HRM ▸ Employees ▸ "Clean up duplicate records" (Phase A, Dec 2026) — owner-only.

   Why it exists. Until Dec 2026 an automatic employee seed (removed Dec 2026) copied the built-in staff list into
   Firestore every time the employees read came back empty, with auto-ids, so every repeat ADDED a full set of copies. Those copies
   are inactive duplicates of people who also have a real record. This tool removes ONLY those copies — and it
   is built so that nothing else can ever be removed by it.

   What it does, in order (each step is enabled only after the one before it succeeded in THIS modal):
     1. EXPORT   one server read of the eight collections below; the FULL employees collection is downloaded as
                 a JSON file with a fingerprint. Nothing is changed.
     2. DRY RUN  `hclPlan(snapshot)` over that SAME read: counts per reason code, what WOULD be deleted, what is
                 kept and why. Pure — no I/O.
     3. CONFIRM  the owner types exactly `DELETE <N> RECORDS`.
     4. DELETE   a fresh server read; the employees fingerprint must equal the export's (else nothing is
                 touched); the plan is recomputed from the fresh read and only what is STILL deletable goes;
                 then chunks of 100, each in a transaction that re-reads every record and its kept record(s)
                 and skips anything that changed. Stops at the first chunk that fails. A receipt is downloaded.

   Rules (decisions Q1-Q3 of phaseA-decisions.md; the order of the checks matters, the first one a record
   fails gives its code and the record is then LISTED, never deleted). The exact definitions are in hclPlan.
     READ_FAILED (whole run) · ACTIVE · NO_USERNAME · ONLY_RECORD · KEEPER · NAME_DIFFERS · NOT_SEED_SHAPE ·
     EDITED · PERSONAL_DATA · HAS_NOTES · REF_PAYSLIP / REF_LOAN / REF_ADVANCE / REF_INCREMENT / REF_OTHER ·
     K40_ORPHAN

   Safety properties this file holds (tests/hrm-cleanup.test.js reverts each one):
     · nothing here runs on load, on a timer or on its own — the only way in is window.hclOpen(), and the only
       path to a delete is the typed phrase;
     · a read that failed, timed out or was answered from this device's offline copy is READ_FAILED and the
       whole run deletes nothing (never a fall-back to the page's own lists, which swallow errors);
     · an ACTIVE record, a record any payslip/loan/advance/increment points at, and the last record of a
       username are never in the delete set;
     · the export file is saved before the plan can be shown and before any delete;
     · money is never touched: this file writes nothing but employees deletes. The transactions touch only
       `employees` documents; the directory entry of a deleted record is removed afterwards through sdRemove
       (js/staff-directory.js), once per committed chunk, and that stays so permanently (see hclExecute);
     · rebuilding the staff directory is NOT part of this tool: it is a separate Employees-page button that opens
       the window of js/staff-directory.js (`sdRebuildOpen`).
   Strings from data reach the page through textContent only. No literal colour: styles are the hcl-* classes.
   Everything in tests is fake ('Employee A'); the tool has never been run against live data by its author.
   ───────────────────────────────────────────────────────────────────────── */

const HCL_USERS=['afnan','ammar'];   // by USERNAME, the prod-backup pattern; every entry point re-checks
const HCL_COLLECTIONS=['employees','payslips','loans','advance_requests','increment_logs','payroll_runs','hrm_notifications','policy_change_log'];
const HCL_READ_TIMEOUT_MS=180000;    // the same bound as PB_READ_TIMEOUT_MS (js/prod-backup.js)
const HCL_CHUNK=100;
const HCL_CODES=['READ_FAILED','ACTIVE','NO_USERNAME','ONLY_RECORD','KEEPER','NAME_DIFFERS','NOT_SEED_SHAPE','EDITED','PERSONAL_DATA','HAS_NOTES',
  'REF_PAYSLIP','REF_LOAN','REF_ADVANCE','REF_INCREMENT','REF_OTHER','K40_ORPHAN'];
const HCL_CODE_TEXT={
  READ_FAILED:'A collection could not be read from the server, so nothing can be decided',
  ACTIVE:'Active records (never touched)',
  NO_USERNAME:'Inactive, but no login name — cannot tell whose copy it is',
  ONLY_RECORD:'The only record for that login name (a real former employee)',
  KEEPER:'The record kept for that login name',
  NAME_DIFFERS:'Same login name, different name — a person must look',
  NOT_SEED_SHAPE:'Does not look like an automatic copy (created and joined on different days)',
  EDITED:'Was edited by a person (pay cycle or shift saved) and not deactivated by the duplicate tool',
  PERSONAL_DATA:'Holds a phone, ID number, address or bank account',
  HAS_NOTES:'Holds notes',
  REF_PAYSLIP:'A payslip points at it',
  REF_LOAN:'A loan points at it',
  REF_ADVANCE:'An advance request points at it',
  REF_INCREMENT:'An increment record points at it',
  REF_OTHER:'Its id appears in another record',
  K40_ORPHAN:'Its attendance device number is not held by any record that stays'
};
const HCL_FOOTER='Attendance is stored by device number, not by record. A record is only deleted if its device number is also held by a record that stays, so its attendance stays attached. '
  +'Notifications are addressed by login name, which stays with the kept record. Activity-log rows name people in free text and were not checked.';
const HCL_EXPORT_KIND='groovy-employees-export';
const HCL_REPORT_KIND='groovy-employees-cleanup-report';
const HCL_RECEIPT_KIND='groovy-employees-cleanup-receipt';
const HCL_LIST_CAP=200;              // rows drawn per list on screen (the report file has them all)

let _hclS=null;                      // the open modal's state; null when closed
let _hclRunning=false;               // one delete run at a time

// session is a top-level `let` in js/shared.js — a lexical global reachable by bare name, never a window
// property. Fails CLOSED with no session.
function hclCanUse(){return !!(typeof session!=='undefined'&&session&&(HCL_USERS.indexOf(session.u)>-1||gvHasRole('own')));}

/* ── small helpers ───────────────────────────────────────────────────── */
function _hclHas(o,k){return !!o&&typeof o==='object'&&Object.prototype.hasOwnProperty.call(o,k);}
function _hclNorm(x){return String(x==null?'':x).trim().toLowerCase();}
function _hclEmpty(x){return x==null||String(x).trim()==='';}
function _hclErr(e){return String((e&&e.message)||e||'failed')+(e&&e.code?' ('+e.code+')':'');}
function _hclToast(m,err){try{if(typeof showToast==='function')showToast(m,!!err);}catch(_){}}
function _hclLog(a,d){try{if(typeof logActivity==='function')Promise.resolve(logActivity(a,d)).catch(()=>{});}catch(_){}}   // never awaited, never throws
function _hclGroup(n){return String(n).replace(/\B(?=(\d{3})+(?!\d))/g,',');}
function _hclNum(x){const n=Number(x);return isFinite(n)?n:0;}
// A fingerprint to notice a changed or damaged file (cyrb53). NOT a signature. Same algorithm as pbHash/pbCanon in
// js/prod-backup.js — copied, so this file does not depend on it; tests/hrm-cleanup.test.js holds the two equal.
function _hclHash(str){
  let h1=0xdeadbeef,h2=0x41c6ce57;
  for(let i=0;i<str.length;i++){const ch=str.charCodeAt(i);h1=Math.imul(h1^ch,2654435761);h2=Math.imul(h2^ch,1597334677);}
  h1=Math.imul(h1^(h1>>>16),2246822507)^Math.imul(h2^(h2>>>13),3266489909);
  h2=Math.imul(h2^(h2>>>16),2246822507)^Math.imul(h1^(h1>>>13),3266489909);
  return (4294967296*(2097151&h2)+(h1>>>0)).toString(16);
}
// JSON with object keys sorted, so two reads that list a document's fields in a different order hash the same.
function _hclCanon(v,depth){
  depth=depth||0;
  if(depth>100)throw new Error('a record is nested too deeply to fingerprint');
  if(v===undefined)return 'null';
  if(v===null||typeof v!=='object')return JSON.stringify(v);
  if(Array.isArray(v))return '['+v.map(x=>_hclCanon(x,depth+1)).join(',')+']';
  return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+_hclCanon(v[k],depth+1)).join(',')+'}';
}
function _hclById(a,b){return a.id<b.id?-1:a.id>b.id?1:0;}
// PKT is UTC+5 with no daylight saving; getUTC* on a shifted instant, never toISOString().slice for a local day.
function _hclStamp(ms){
  const d=new Date(ms+5*3600*1000),p=n=>String(n).padStart(2,'0');
  return d.getUTCFullYear()+'-'+p(d.getUTCMonth()+1)+'-'+p(d.getUTCDate())+'-'+p(d.getUTCHours())+p(d.getUTCMinutes())+'-PKT';
}
function hclPhrase(n){return 'DELETE '+n+' RECORDS';}
// Blob + anchor, the js/prod-backup.js way. Returns whether the browser accepted it (a refusal is not a file).
function _hclSaveFile(name,text){
  try{
    const blob=new Blob([text],{type:'application/json'});
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');a.href=url;a.download=name;
    document.body.appendChild(a);a.click();if(a.remove)a.remove();
    const t=setTimeout(()=>{try{URL.revokeObjectURL(url);}catch(_){}},60000);
    if(t&&t.unref)t.unref();
    return true;
  }catch(e){return false;}
}
function _hclProject(){try{return (db&&db.app&&db.app.options&&db.app.options.projectId)||null;}catch(_){return null;}}

/* ── 1. reading: whole collections, from the SERVER, or it is a failure ─────────────────────── */
function _hclReadOne(col){
  return new Promise(resolve=>{
    let done=false;
    const fin=r=>{if(done)return;done=true;try{clearTimeout(t);}catch(_){}resolve(r);};
    const bad=m=>fin({col,ok:false,message:m});
    const t=setTimeout(()=>bad('no answer after '+Math.round(HCL_READ_TIMEOUT_MS/1000)+' seconds'),HCL_READ_TIMEOUT_MS);
    Promise.resolve().then(()=>getDocs(collection(db,col))).then(snap=>{
      if(!snap||!snap.docs)return bad('no answer');
      // Only an answer that SAYS it came from the server counts. An offline copy may be missing a payslip.
      if(!snap.metadata||snap.metadata.fromCache!==false)return bad('answered from this device\'s offline copy, not the server');
      fin({col,ok:true,rows:snap.docs.map(d=>({id:d.id,data:d.data()})).sort(_hclById)});
    },e=>bad(_hclErr(e)));
  });
}
// -> {ok, code?, cols:{<collection>:[{id,data}]}, failed:[{col,message}], readAt}
async function hclReadAll(){
  if(!hclCanUse())return{ok:false,code:'forbidden',cols:{},failed:[],readAt:0};
  const rs=await Promise.all(HCL_COLLECTIONS.map(_hclReadOne));
  const cols={},failed=[];
  rs.forEach(r=>{if(r.ok)cols[r.col]=r.rows;else failed.push({col:r.col,message:r.message});});
  return{ok:failed.length===0,code:failed.length?'read-failed':undefined,cols,failed,readAt:Date.now()};
}

/* ── 2. the plan: PURE ───────────────────────────────────────────────────────────────────── */
// The seed wrote joinDate and createdAt from the same instant, so for an automatic copy joinDate is the UTC day of
// createdAt. A person-made record carries the form's joinDate. UTC on purpose: that is what the seed wrote.
function _hclSeedShape(d){
  const c=d&&d.createdAt;
  if(typeof c!=='number'||!isFinite(c))return false;
  try{return d.joinDate===new Date(c).toISOString().slice(0,10);}catch(_){return false;}
}
// A person saved this record in the form (the seed writes none of these keys) — unless the duplicate tool
// itself deactivated it (it stamps deactivatedReason 'duplicate cleanup' and touches nothing else).
function _hclEdited(d){
  const touched=['payCycle','shiftStart','shiftEnd'].some(k=>_hclHas(d,k));
  return touched&&_hclNorm(d.deactivatedReason)!=='duplicate cleanup';
}
function _hclPersonal(d){return ['phone','cnic','address','bankAccount'].some(k=>!_hclEmpty(d[k]));}
// The joinDate shared by 5+ records is the batch-seed default (js/hrm.js _provisionalJoinDateValue), computed here
// over the records read, never over the page's own list.
function _hclProvisionalDate(rows){
  const counts={};
  rows.forEach(r=>{const j=r.data.joinDate;if(j)counts[j]=(counts[j]||0)+1;});
  let best=null,n=0;
  Object.keys(counts).sort().forEach(d=>{if(counts[d]>n){best=d;n=counts[d];}});
  return n>=5?best:null;
}
// js/hrm.js _hrmRankEmployeeForKeep: has a device number, then a real join date, then most recently updated.
function _hclRank(seedDate){
  const k40=d=>_hclEmpty(d.k40UserId)?0:1;
  const real=d=>(d.joinDate&&d.joinDate!==seedDate)?1:0;
  const upd=d=>_hclNum(d.updatedAt||d.createdAt||0);
  return(a,b)=>{
    if(k40(a)!==k40(b))return k40(b)-k40(a);
    if(real(a)!==real(b))return real(b)-real(a);
    return upd(b)-upd(a);
  };
}
// Which records point at which employee id. Exact matches by employeeId for the four kinds; anything else that
// holds the id as text, anywhere, is REF_OTHER (a legacy field, a pasted note). The big string per collection is
// searched first so ~600 candidates against thousands of payslips stays cheap; only a hit walks the documents.
function _hclRefs(cols,ids){
  const exact={payslips:'payslip',loans:'loan',advance_requests:'advance',increment_logs:'increment'};
  const others=['payslips','loans','advance_requests','increment_logs','payroll_runs','hrm_notifications','policy_change_log','employees'];
  const scan={};
  others.forEach(c=>{
    const docs=(cols[c]||[]).map(r=>{let j=null;try{j=JSON.stringify(r.data);}catch(_){j=null;}return{id:r.id,data:r.data,json:j};});
    scan[c]={docs,joined:docs.map(d=>d.json||'').join('\n'),unscannable:docs.some(d=>d.json===null)};
  });
  const out=Object.create(null);
  ids.forEach(id=>{
    const o={payslip:0,loan:0,advance:0,increment:0,other:0};
    others.forEach(c=>{
      const s=scan[c];
      const kind=exact[c];
      if(s.unscannable){o.other++;return;}                 // a document that cannot be searched may name anyone: refuse
      if(s.joined.indexOf(id)<0)return;
      s.docs.forEach(d=>{
        if(c==='employees'&&d.id===id)return;              // a record naming itself is not a reference
        if(kind&&d.data&&d.data.employeeId===id){o[kind]++;return;}
        if(d.json&&d.json.indexOf(id)>=0)o.other++;
      });
    });
    out[id]=o;
  });
  return out;
}
function _hclRefTotal(o){return o.payslip+o.loan+o.advance+o.increment+o.other;}
function _hclRefDetail(o){
  const parts=[];
  if(o.payslip)parts.push(o.payslip+' payslip'+(o.payslip===1?'':'s'));
  if(o.loan)parts.push(o.loan+' loan'+(o.loan===1?'':'s'));
  if(o.advance)parts.push(o.advance+' advance request'+(o.advance===1?'':'s'));
  if(o.increment)parts.push(o.increment+' increment record'+(o.increment===1?'':'s'));
  if(o.other)parts.push(o.other+' other mention'+(o.other===1?'':'s'));
  return 'pointed at by '+parts.join(', ');
}
function _hclZeroCounts(){const c={};HCL_CODES.forEach(k=>{c[k]=0;});return c;}

/* hclPlan(snapshot) -> {
     readFailed, failed:[{col,message}], message?,
     total, deletable:[ids], refused:[{id,code,detail,name,username}],
     counts:{byCode:{<code>:n}, deletable:n, active:n, total:n, copiedMoney:n},
     groups:[{username, ids, kept:[ids], toDelete:[ids], refused:[{id,code}]}],
     items:{<id>:{id,username,name,k40,updatedAt,holders:[ids],keepers:[{id,active,username,name}]}} }
   snapshot = {cols:{<collection>:[{id,data}]}, failed:[{col,message}]} — what hclReadAll returns. Pure: no I/O,
   no clock, no session. A missing collection counts as a failed one. */
function hclPlan(snapshot){
  const cols=(snapshot&&snapshot.cols)||{};
  const failed=((snapshot&&snapshot.failed)||[]).slice();
  HCL_COLLECTIONS.forEach(c=>{if(!Array.isArray(cols[c])&&!failed.some(f=>f.col===c))failed.push({col:c,message:'not read'});});
  const emps=(Array.isArray(cols.employees)?cols.employees:[]).slice().sort(_hclById);
  const counts=_hclZeroCounts();
  const plan={readFailed:failed.length>0,failed,total:emps.length,deletable:[],refused:[],counts:{byCode:counts,deletable:0,active:0,total:emps.length,copiedMoney:0},groups:[],items:Object.create(null)};
  const isActive=r=>r.data.status!=='inactive';             // exact: anything but 'inactive' is active, the app's own test
  const who=r=>({name:String(r.data.name==null?'':r.data.name),username:String(r.data.username==null?'':r.data.username)});
  const refuse=(r,code,detail)=>{counts[code]++;const w=who(r);plan.refused.push({id:r.id,code,detail:detail||'',name:w.name,username:w.username});return code;};

  // 0. a failed read is a failure of the WHOLE run: every inactive record is listed with READ_FAILED, none is deletable
  if(plan.readFailed){
    plan.message='Cannot decide — '+failed.map(f=>f.col+' could not be read from the server: '+f.message).join('; ')+'. Nothing can be deleted.';
    emps.forEach(r=>{if(isActive(r))counts.ACTIVE++;else refuse(r,'READ_FAILED','');});
    plan.counts.active=counts.ACTIVE;
    return plan;
  }

  // group by login name
  const byUser=Object.create(null);
  emps.forEach(r=>{const u=_hclNorm(r.data.username);if(u)(byUser[u]=byUser[u]||[]).push(r);});
  const inactiveIds=emps.filter(r=>!isActive(r)&&_hclNorm(r.data.username)).map(r=>r.id);
  const refs=_hclRefs(cols,inactiveIds);
  const seedDate=_hclProvisionalDate(emps);
  const rank=_hclRank(seedDate);

  // keepers: every ACTIVE record of a group; else exactly one inactive record, chosen deterministically
  const keepers=Object.create(null);   // id -> true
  Object.keys(byUser).forEach(u=>{
    const list=byUser[u];
    const act=list.filter(isActive);
    if(act.length){act.forEach(r=>{keepers[r.id]=true;});return;}
    const sorted=list.slice().sort((a,b)=>{
      const ra=_hclRefTotal(refs[a.id]),rb=_hclRefTotal(refs[b.id]);
      if(ra!==rb)return rb-ra;                                     // most references
      const fa=_hclSeedShape(a.data)?1:0,fb=_hclSeedShape(b.data)?1:0;
      if(fa!==fb)return fa-fb;                                     // one that fails the seed fingerprint (touched by a person) beats a pristine copy
      const k=rank(a.data,b.data);if(k)return k;
      const ca=typeof a.data.createdAt==='number'?a.data.createdAt:Infinity,cb=typeof b.data.createdAt==='number'?b.data.createdAt:Infinity;
      if(ca!==cb)return ca<cb?-1:1;                                // oldest first
      return _hclById(a,b);
    });
    keepers[sorted[0].id]=true;
  });

  // per-record rules 1-10
  const passed=[];   // records that passed 0-10 (rule 11 is decided against who SURVIVES)
  const verdict=Object.create(null);
  emps.forEach(r=>{
    const d=r.data;
    if(isActive(r)){counts.ACTIVE++;verdict[r.id]='ACTIVE';return;}                                    // 1
    const u=_hclNorm(d.username);
    if(!u){verdict[r.id]=refuse(r,'NO_USERNAME','');return;}                                           // 2
    const g=byUser[u];
    if(g.length<2){verdict[r.id]=refuse(r,'ONLY_RECORD','');return;}                                   // 3
    if(keepers[r.id]){verdict[r.id]=refuse(r,'KEEPER','kept');return;}                                 // 4
    const n=_hclNorm(d.name);                                                                          // 5
    const sameAsOther=n!==''&&g.some(x=>x.id!==r.id&&_hclNorm(x.data.name)===n);
    const sameAsActives=g.filter(isActive).every(x=>_hclNorm(x.data.name)===n);
    if(!sameAsOther||!sameAsActives){verdict[r.id]=refuse(r,'NAME_DIFFERS','');return;}
    if(!_hclSeedShape(d)){verdict[r.id]=refuse(r,'NOT_SEED_SHAPE','');return;}                         // 6
    if(_hclEdited(d)){verdict[r.id]=refuse(r,'EDITED','');return;}                                     // 7
    if(_hclPersonal(d)){verdict[r.id]=refuse(r,'PERSONAL_DATA','');return;}                            // 8
    if(!_hclEmpty(d.notes)){verdict[r.id]=refuse(r,'HAS_NOTES','');return;}                            // 9
    const o=refs[r.id];                                                                                // 10
    if(_hclRefTotal(o)>0){
      const code=o.payslip?'REF_PAYSLIP':o.loan?'REF_LOAN':o.advance?'REF_ADVANCE':o.increment?'REF_INCREMENT':'REF_OTHER';
      verdict[r.id]=refuse(r,code,_hclRefDetail(o));return;
    }
    verdict[r.id]='PASS';passed.push(r);
  });

  // 11. a device number must be held by a record that SURVIVES. Survivors = everything not in `passed`; records that
  // fail this check stay (listed), but do not rescue each other: two copies sharing a number nobody else holds are
  // BOTH refused (the safe direction).
  const passedIds=Object.create(null);passed.forEach(r=>{passedIds[r.id]=true;});
  const heldBy=Object.create(null);                                  // k40 -> [surviving ids]
  emps.forEach(r=>{if(passedIds[r.id])return;const k=String(r.data.k40UserId==null?'':r.data.k40UserId).trim();if(k)(heldBy[k]=heldBy[k]||[]).push(r.id);});
  const byId=Object.create(null);emps.forEach(r=>{byId[r.id]=r;});
  passed.forEach(r=>{
    const k=String(r.data.k40UserId==null?'':r.data.k40UserId).trim();
    if(k&&!(heldBy[k]&&heldBy[k].length)){verdict[r.id]=refuse(r,'K40_ORPHAN','device number '+k+' is held by no record that stays');return;}
    verdict[r.id]='DELETE';
    const u=_hclNorm(r.data.username);
    plan.deletable.push(r.id);
    plan.items[r.id]={id:r.id,username:u,name:_hclNorm(r.data.name),k40:k,updatedAt:r.data.updatedAt===undefined?null:r.data.updatedAt,
      holders:k?heldBy[k].slice():[],
      keepers:byUser[u].filter(x=>keepers[x.id]).map(x=>({id:x.id,active:isActive(x),username:u,name:_hclNorm(x.data.name)}))};
    if(['advanceBalance','loanBalance','basicSalary'].some(f=>_hclNum(r.data[f])!==0))plan.counts.copiedMoney++;
  });
  plan.counts.deletable=plan.deletable.length;
  plan.counts.active=counts.ACTIVE;

  // groups (every login name that has at least one inactive record)
  Object.keys(byUser).sort().forEach(u=>{
    const list=byUser[u];
    if(!list.some(r=>!isActive(r)))return;
    plan.groups.push({username:u,ids:list.map(r=>r.id),
      kept:list.filter(r=>keepers[r.id]).map(r=>r.id),
      toDelete:list.filter(r=>verdict[r.id]==='DELETE').map(r=>r.id),
      refused:list.filter(r=>!isActive(r)&&verdict[r.id]!=='DELETE'&&!keepers[r.id]).map(r=>({id:r.id,code:verdict[r.id]}))});
  });
  return plan;
}

/* ── 3. export, report, receipt ────────────────────────────────────────────────────────── */
function hclDocsHash(rows){return _hclHash(_hclCanon(rows.map(r=>({id:r.id,data:r.data}))));}
// {kind, version, exportedAt, exportedBy, projectId, count, hash, docs:[{id,data}] } — docs sorted by id
function hclBuildExport(snapshot,by,now){
  const rows=((snapshot&&snapshot.cols&&snapshot.cols.employees)||[]).slice().sort(_hclById).map(r=>({id:r.id,data:r.data}));
  const hash=hclDocsHash(rows);
  const doc={kind:HCL_EXPORT_KIND,version:1,exportedAt:now,exportedBy:by||null,projectId:_hclProject(),count:rows.length,hash,docs:rows};
  return{name:'groovy-employees-export-'+_hclStamp(now)+'.json',text:JSON.stringify(doc,null,1),hash,count:rows.length,doc};
}
// What the report FILE says: ids, codes, kept ids — no names, no usernames, no salary fields.
function hclReportJson(plan,exportHash,by,now){
  return{kind:HCL_REPORT_KIND,version:1,at:now,by:by||null,exportHash:exportHash||null,readFailed:!!plan.readFailed,
    failed:plan.failed.map(f=>({col:f.col,message:f.message})),counts:plan.counts,
    deletable:plan.deletable.slice(),
    refused:plan.refused.map(r=>({id:r.id,code:r.code,detail:r.detail})),
    groups:plan.groups.map(g=>({kept:g.kept,toDelete:g.toDelete,refused:g.refused})),
    note:HCL_FOOTER};
}

/* ── 4. delete ─────────────────────────────────────────────────────────────────────────────── */
// The doc-level rules again, on the LIVE record, inside the transaction. Returns '' when nothing changed, else why.
function _hclLiveProblem(it,snaps){
  const s=snaps[it.id];
  if(!s||!s.exists())return 'already gone';
  const d=s.data()||{};
  if(d.status!=='inactive')return 'became active since the dry run';
  if(_hclNorm(d.username)!==it.username)return 'login name changed since the dry run';
  if(_hclNorm(d.name)!==it.name)return 'name changed since the dry run';
  if(d.updatedAt===undefined?it.updatedAt!==null:d.updatedAt!==it.updatedAt)return 'edited since the dry run';
  if(!_hclSeedShape(d)||_hclEdited(d)||_hclPersonal(d)||!_hclEmpty(d.notes))return 'no longer matches the copy pattern';
  const k=String(d.k40UserId==null?'':d.k40UserId).trim();
  if(k!==it.k40)return 'device number changed since the dry run';
  if(k){
    const held=it.holders.some(h=>{const x=snaps[h];return x&&x.exists()&&String((x.data()||{}).k40UserId==null?'':(x.data()||{}).k40UserId).trim()===k;});
    if(!held)return 'device number is no longer held by a record that stays';
  }
  for(const kp of it.keepers){
    const x=snaps[kp.id];
    if(!x||!x.exists())return 'the kept record is gone';
    const kd=x.data()||{};
    if(kp.active&&kd.status==='inactive')return 'the kept record is no longer active';
    if(_hclNorm(kd.username)!==kp.username||_hclNorm(kd.name)!==kp.name)return 'the kept record changed';
  }
  return '';
}
// One chunk = one transaction: every read first, then the deletes. A callback that runs again (contention) starts clean.
async function _hclDeleteChunk(items){
  return runTransaction(hdb,async tx=>{
    const need=Object.create(null);
    items.forEach(it=>{need[it.id]=1;it.holders.forEach(h=>{need[h]=1;});it.keepers.forEach(k=>{need[k.id]=1;});});
    const ids=Object.keys(need);
    const got=await Promise.all(ids.map(id=>tx.get(doc(db,'employees',id))));
    const snaps=Object.create(null);ids.forEach((id,i)=>{snaps[id]=got[i];});
    const deleted=[],skipped=[];
    items.forEach(it=>{
      const why=_hclLiveProblem(it,snaps);
      if(why)skipped.push({id:it.id,reason:why});
      else{tx.delete(doc(db,'employees',it.id));deleted.push(it.id);}
    });
    return{deleted,skipped};
  });
}
function _hclForgetInMemory(ids){
  try{
    if(typeof allEmployees==='undefined'||!Array.isArray(allEmployees))return;
    const set=Object.create(null);ids.forEach(i=>{set[i]=1;});
    for(let i=allEmployees.length-1;i>=0;i--)if(allEmployees[i]&&set[allEmployees[i]._id])allEmployees.splice(i,1);
  }catch(_){}
}
function _hclRepaintEmployees(){
  try{
    if(typeof currentPage!=='undefined'&&currentPage==='hrm-employees'&&typeof renderHRMEmployeesPage==='function'){
      const m=document.getElementById('main-content');if(m)m.innerHTML=renderHRMEmployeesPage();
    }
  }catch(_){}
}
/* hclExecute({plan, exportHash, phrase}) -> {ok, code, message, deleted:[], skipped:[{id,reason}], refused:n, stoppedAt:null|{chunk,message}, receipt, receiptSaved, directoryFailed}
   Refuses (and touches nothing) unless: an owner; an export was saved (exportHash); the plan could decide (no read failed)
   and has something to delete; the typed phrase is exactly `DELETE <N> RECORDS`; a fresh server read of all eight
   collections succeeded; and the employees fingerprint equals the export's. Then it re-plans on that fresh read and
   deletes only what is still deletable (references are not readable inside a transaction, so the fresh read is the
   check for them), in chunks of HCL_CHUNK, stopping at the first chunk that throws. */
async function hclExecute(o){
  o=o||{};
  if(!hclCanUse())return{ok:false,code:'forbidden',message:'Owners only.',deleted:[],skipped:[]};
  if(_hclRunning)return{ok:false,code:'busy',message:'A cleanup is already running.',deleted:[],skipped:[]};
  const plan=o.plan;
  if(!o.exportHash||typeof o.exportHash!=='string')return{ok:false,code:'no-export',message:'Export the records first.',deleted:[],skipped:[]};
  if(!plan||plan.readFailed)return{ok:false,code:'cannot-decide',message:(plan&&plan.message)||'Run the dry run first.',deleted:[],skipped:[]};
  const n=plan.deletable.length;
  if(!n)return{ok:false,code:'nothing',message:'There is nothing to delete.',deleted:[],skipped:[]};
  if(String(o.phrase==null?'':o.phrase).trim()!==hclPhrase(n))return{ok:false,code:'phrase',message:'The confirmation text does not match. Type exactly: '+hclPhrase(n),deleted:[],skipped:[]};
  _hclRunning=true;
  try{
    const fresh=await hclReadAll();
    if(!fresh.ok)return{ok:false,code:'read-failed',message:'Cannot continue — '+fresh.failed.map(f=>f.col+' could not be read from the server: '+f.message).join('; ')+'. Nothing was deleted.',deleted:[],skipped:[]};
    if(hclDocsHash(fresh.cols.employees)!==o.exportHash)return{ok:false,code:'changed',message:'Records changed since your export. Export again. Nothing was deleted.',deleted:[],skipped:[]};
    const re=hclPlan(fresh);
    const still=Object.create(null);re.deletable.forEach(id=>{still[id]=1;});
    const skipped=[],items=[];
    plan.deletable.forEach(id=>{
      if(still[id])items.push(re.items[id]);
      else{const r=re.refused.find(x=>x.id===id);skipped.push({id,reason:'no longer deletable: '+(r?r.code:'not in the new plan')});}
    });
    items.sort(_hclById);
    const deleted=[];let stoppedAt=null,directoryFailed=0,chunks=0;
    for(let i=0;i<items.length;i+=HCL_CHUNK){
      chunks++;
      let res;
      try{res=await _hclDeleteChunk(items.slice(i,i+HCL_CHUNK));}
      catch(e){stoppedAt={chunk:chunks,message:_hclErr(e)};break;}
      res.deleted.forEach(id=>deleted.push(id));
      res.skipped.forEach(s=>skipped.push(s));
      _hclForgetInMemory(res.deleted);
      // The directory entry goes with its employee. Deliberately OUTSIDE the transaction and PERMANENTLY so (also once
      // the rules are published): sdRemove runs after each committed chunk, best effort, because an unpublished or
      // refusing directory rule must never roll back or block an employee delete. A failure is only counted
      // (directoryFailed); any orphan entry is cleared later by the separate Employees-page "Rebuild staff directory"
      // button (js/staff-directory.js), not by this window.
      if(typeof sdRemove==='function'){
        await Promise.all(res.deleted.map(id=>Promise.resolve().then(()=>sdRemove(id)).then(r=>{if(!r||r.ok===false)directoryFailed++;},()=>{directoryFailed++;})));
      }
    }
    const now=Date.now();
    const receipt={kind:HCL_RECEIPT_KIND,version:1,at:now,by:(typeof session!=='undefined'&&session&&session.u)||null,exportHash:o.exportHash,
      deletedIds:deleted.slice(),skipped:skipped.map(s=>({id:s.id,reason:s.reason})),stoppedAt,directoryFailed};
    const receiptSaved=_hclSaveFile('groovy-employees-cleanup-receipt-'+_hclStamp(now)+'.json',JSON.stringify(receipt,null,1));
    _hclLog('Duplicate employee records deleted',deleted.length+' deleted, '+skipped.length+' skipped, '+re.refused.length+' refused; export hash '+o.exportHash+(stoppedAt?'; stopped at chunk '+stoppedAt.chunk:''));
    if(deleted.length)_hclRepaintEmployees();
    const message=stoppedAt
      ?'Deleted '+deleted.length+' of '+n+'. Stopped at chunk '+stoppedAt.chunk+': '+stoppedAt.message+'. Nothing after it was touched. Export again and re-run to continue.'
      :'Deleted '+deleted.length+' of '+n+(skipped.length?' ('+skipped.length+' skipped because they changed since the dry run).':'.');
    return{ok:!stoppedAt,code:stoppedAt?'stopped':'done',message,deleted,skipped,refused:re.refused.length,stoppedAt,receipt,receiptSaved,directoryFailed};
  }catch(e){
    return{ok:false,code:'failed',message:'Failed: '+_hclErr(e),deleted:[],skipped:[]};
  }finally{_hclRunning=false;}
}

/* ── the modal ───────────────────────────────────────────────────────────────────────────────── */
function _hclNewState(){return{busy:false,note:'',snapshot:null,exportInfo:null,plan:null,phrase:'',result:null};}
// What each part of the modal may do right now — pure, so a test can read it. The handlers re-check all of it.
function hclViewModel(st){
  st=st||_hclS||_hclNewState();
  const exported=!!(st.exportInfo&&st.exportInfo.saved);
  const plan=st.plan;
  const decided=!!(plan&&!plan.readFailed);
  const n=decided?plan.deletable.length:0;
  const phraseOk=decided&&n>0&&String(st.phrase||'').trim()===hclPhrase(n);
  return{
    canExport:!st.busy,
    canDryRun:!st.busy&&exported,
    showConfirm:decided&&n>0,
    expectedPhrase:n>0?hclPhrase(n):'',
    canDelete:!st.busy&&exported&&decided&&n>0&&phraseOk&&!st.result,
    cannotDecide:!!(plan&&plan.readFailed),
    n
  };
}
function _hclEl(tag,text,cls){const e=document.createElement(tag);if(text!=null)e.textContent=String(text);if(cls)e.className=cls;return e;}
function _hclBtn(label,enabled,fn,cls){
  const b=_hclEl('button',label,cls||'btn-outline');
  if(!enabled)b.disabled=true;
  b.addEventListener('click',()=>{try{fn();}catch(e){_hclToast('Cleanup error: '+_hclErr(e),true);}});
  return b;
}
function _hclList(title,rows,fmt){
  const det=_hclEl('details',null,'hcl-list');
  det.appendChild(_hclEl('summary',title+' ('+_hclGroup(rows.length)+')'));
  const ul=_hclEl('ul');
  rows.slice(0,HCL_LIST_CAP).forEach(r=>ul.appendChild(_hclEl('li',fmt(r))));
  if(rows.length>HCL_LIST_CAP)ul.appendChild(_hclEl('li','… and '+_hclGroup(rows.length-HCL_LIST_CAP)+' more — all of them are in the report file.'));
  det.appendChild(ul);
  return det;
}
function _hclRender(){
  const st=_hclS;
  const old=document.getElementById('hcl-back');if(old&&old.remove)old.remove();
  if(!st)return;
  const vm=hclViewModel(st);
  const back=_hclEl('div',null,'hrm-modal-back');back.id='hcl-back';
  back.onclick=ev=>{if(ev.target===back)window.hclClose();};
  const card=_hclEl('div',null,'hrm-modal hcl-modal');
  card.onclick=ev=>{if(ev&&ev.stopPropagation)ev.stopPropagation();};
  card.appendChild(_hclEl('h3','Clean up duplicate employee records'));
  card.appendChild(_hclEl('div','Removes only inactive automatic copies of people who also have a real record. Records are read from the server; nothing is deleted until you type the confirmation. Owners only.','sub'));
  if(st.note)card.appendChild(_hclEl('div',st.note,'hcl-note'));

  // 1. export
  const s1=_hclEl('div',null,'hcl-step');
  s1.appendChild(_hclEl('div','1. Export every employee record','hcl-step-h'));
  s1.appendChild(_hclEl('div','Saves a file with every record of the employees collection, read from the server. Nothing is changed.','hcl-step-t'));
  if(st.exportInfo&&st.exportInfo.saved)s1.appendChild(_hclEl('div','Saved '+st.exportInfo.name+' — '+_hclGroup(st.exportInfo.count)+' records, fingerprint '+st.exportInfo.hash+'.','hcl-ok'));
  s1.appendChild(_hclBtn(st.busy?'Working…':'Export records',vm.canExport,()=>window.hclStepExport(),'btn-primary hcl-btn'));
  card.appendChild(s1);

  // 2. dry run
  const s2=_hclEl('div',null,'hcl-step');
  s2.appendChild(_hclEl('div','2. Dry run — what would be deleted','hcl-step-h'));
  s2.appendChild(_hclEl('div','Works on the same read as the export. Nothing is changed.','hcl-step-t'));
  s2.appendChild(_hclBtn('Show what would be deleted',vm.canDryRun,()=>window.hclStepDryRun(),'btn-outline hcl-btn'));
  const plan=st.plan;
  if(plan&&plan.readFailed){
    s2.appendChild(_hclEl('div',plan.message,'hcl-bad'));
  }else if(plan){
    const c=plan.counts;
    s2.appendChild(_hclEl('div','Would delete: '+_hclGroup(c.deletable)+' of '+_hclGroup(c.total)+' records. Active records: '+_hclGroup(c.active)+' (never touched).','hcl-sum'));
    if(c.copiedMoney)s2.appendChild(_hclEl('div',_hclGroup(c.copiedMoney)+' of the records to delete carry copied salary or balance fields. They are copies — the real figures are on the kept record — and every one is in the export file.','hcl-t'));
    const tbl=_hclEl('div',null,'hcl-codes');
    HCL_CODES.forEach(k=>{
      if(!c.byCode[k]||k==='ACTIVE')return;
      const row=_hclEl('div',null,'hcl-code');
      row.appendChild(_hclEl('b',_hclGroup(c.byCode[k])));
      row.appendChild(_hclEl('span',' '+k+' — '+HCL_CODE_TEXT[k]));
      tbl.appendChild(row);
    });
    s2.appendChild(tbl);
    const nameOf=Object.create(null);plan.refused.forEach(r=>{nameOf[r.id]=r;});
    if(plan.deletable.length)s2.appendChild(_hclList('Would be deleted',plan.deletable,id=>id));
    const shown=plan.refused.filter(r=>r.code!=='KEEPER');
    if(shown.length)s2.appendChild(_hclList('Kept, with the reason',shown,r=>r.code+' — '+r.name+' (login '+r.username+', record '+r.id+')'+(r.detail?' — '+r.detail:'')));
    s2.appendChild(_hclBtn('Download report',true,()=>window.hclDownloadReport(),'btn-outline hcl-btn'));
    s2.appendChild(_hclEl('div',HCL_FOOTER,'hcl-foot'));
  }
  card.appendChild(s2);

  // 3. confirm + delete
  if(vm.showConfirm){
    const s3=_hclEl('div',null,'hcl-step');
    s3.appendChild(_hclEl('div','3. Confirm and delete','hcl-step-h'));
    s3.appendChild(_hclEl('div','This cannot be undone from the app (the export file is your copy). Type exactly:','hcl-step-t'));
    s3.appendChild(_hclEl('code',vm.expectedPhrase,'hcl-phrase'));
    const inp=_hclEl('input');inp.id='hcl-phrase';inp.type='text';inp.value=st.phrase||'';inp.autocomplete='off';
    const del=_hclBtn('Delete '+_hclGroup(vm.n)+' records',vm.canDelete,()=>window.hclStepDelete(),'btn-primary hcl-btn hcl-danger');
    inp.addEventListener('input',()=>{st.phrase=inp.value;del.disabled=!hclViewModel(st).canDelete;});
    s3.appendChild(inp);s3.appendChild(del);
    card.appendChild(s3);
  }
  if(st.result){
    const r=st.result;
    card.appendChild(_hclEl('div',r.message,r.ok?'hcl-ok':'hcl-bad'));
    if(r.skipped&&r.skipped.length)card.appendChild(_hclList('Skipped',r.skipped,x=>x.id+' — '+x.reason));
    if(r.directoryFailed)card.appendChild(_hclEl('div',_hclGroup(r.directoryFailed)+' staff-directory entries could not be removed; rebuild the directory to clear them.','hcl-t'));
    if(r.ok===false&&r.receipt)card.appendChild(_hclEl('div','Export again before running this again.','hcl-t'));
  }
  const foot=_hclEl('div',null,'hcl-actions');
  foot.appendChild(_hclBtn('Close',true,()=>window.hclClose(),'btn-outline'));
  card.appendChild(foot);
  back.appendChild(card);
  document.body.appendChild(back);
}

window.hclOpen=function(){
  if(!hclCanUse()){_hclToast('Owners only.',true);return;}
  _hclS=_hclNewState();
  _hclRender();
};
window.hclClose=function(){
  _hclS=null;
  const old=document.getElementById('hcl-back');if(old&&old.remove)old.remove();
};
window.hclStepExport=async function(){
  const st=_hclS;
  if(!hclCanUse()||!st||st.busy)return;
  st.busy=true;st.note='Reading the records from the server…';st.plan=null;st.exportInfo=null;st.result=null;st.phrase='';_hclRender();
  try{
    const snap=await hclReadAll();
    st.snapshot=snap;
    const empFailed=snap.failed.find(f=>f.col==='employees');
    if(empFailed||!snap.cols.employees){st.note='The employee records could not be read from the server ('+(empFailed?empFailed.message:'no answer')+'). Nothing was exported and nothing can be deleted.';return;}
    const ex=hclBuildExport(snap,session.u,Date.now());
    const saved=_hclSaveFile(ex.name,ex.text);
    if(!saved){st.note='The export file could not be saved on this device. Nothing can be deleted without a saved export.';return;}
    st.exportInfo={name:ex.name,hash:ex.hash,count:ex.count,saved:true};
    st.note=snap.failed.length?'Exported — but '+snap.failed.map(f=>f.col).join(', ')+' could not be read, so the next step cannot decide anything.':'Exported. Now run the dry run.';
    _hclLog('Employee records exported',ex.count+' records, hash '+ex.hash);
  }catch(e){st.note='Export failed: '+_hclErr(e);}
  finally{st.busy=false;if(_hclS===st)_hclRender();}
};
window.hclStepDryRun=function(){
  const st=_hclS;
  if(!hclCanUse()||!st||st.busy||!(st.exportInfo&&st.exportInfo.saved)||!st.snapshot)return;
  st.plan=hclPlan(st.snapshot);st.phrase='';st.result=null;
  st.note=st.plan.readFailed?'':'Dry run done. Nothing has been changed.';
  _hclRender();
};
window.hclDownloadReport=function(){
  const st=_hclS;
  if(!hclCanUse()||!st||!st.plan)return;
  const now=Date.now();
  const ok=_hclSaveFile('groovy-employees-cleanup-report-'+_hclStamp(now)+'.json',JSON.stringify(hclReportJson(st.plan,st.exportInfo&&st.exportInfo.hash,session.u,now),null,1));
  _hclToast(ok?'Report saved.':'The report could not be saved on this device.',!ok);
};
window.hclStepDelete=async function(){
  const st=_hclS;
  if(!hclCanUse()||!st||st.busy)return;
  const el=document.getElementById('hcl-phrase');
  if(el&&typeof el.value==='string')st.phrase=el.value;
  const vm=hclViewModel(st);
  if(!vm.canDelete){if(vm.showConfirm&&!st.busy&&!st.result){st.note='The confirmation text does not match. Type exactly: '+vm.expectedPhrase;_hclRender();}return;}
  st.busy=true;st.note='Deleting — do not close this window…';_hclRender();
  try{
    const r=await hclExecute({plan:st.plan,exportHash:st.exportInfo&&st.exportInfo.hash,phrase:st.phrase});
    // A refusal that deleted nothing and changed nothing (a wrong phrase, a read that failed) leaves the steps as they were,
    // so the owner can try again. Anything that touched data — or found it had changed — ends this run: a new run needs a
    // new export, because the old one no longer matches what is stored.
    const ended=!!(r.code==='done'||r.code==='stopped'||r.code==='changed'||(r.deleted&&r.deleted.length));
    if(ended){st.result=r;st.note='';st.exportInfo=null;st.plan=null;st.snapshot=null;st.phrase='';}
    else st.note=r.message;
    _hclToast(r.message,!r.ok);
  }catch(e){st.result={ok:false,code:'failed',message:'Failed: '+_hclErr(e),deleted:[],skipped:[]};}
  finally{st.busy=false;if(_hclS===st)_hclRender();}
};
