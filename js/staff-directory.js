/* ─────────────────────────────────────────────────────────────────────────
   Staff directory (Phase A, Dec 2026). A small, SAFE-TO-SHARE copy of who works here, kept beside the employee
   records so later screens (and Umair, the warehouse manager) can look up a person without reading `employees`,
   which also holds salary, CNIC and bank details.

   One document per employee: `staff_directory/{employeeId}` (the employee's own document id: usernames repeat and
   can be edited, a document id points at exactly one record). EXACTLY these fields and nothing else:
     employeeId · name · department · designation · grade · active · updatedAt · updatedBy
   `grade` is the employee's stored `paygrade`, copied as-is. NEVER salary, CNIC, phone, bank, address, K40 id,
   username or any balance. An inactive employee keeps an entry with `active:false` (reactivating flips it back);
   an entry is deleted only when the employee document is deleted.

   firestore.rules (`staff_directory`, Phase A) makes the directory a MIRROR of the employee record, so even a
   hand-written call can only store a true copy; mirror any change to the field list there (sdMirrors).

   Writes are BEST EFFORT and come AFTER the employee write (a second write, never the same batch): a directory
   that is denied, or not yet published in the Console, must never fail an employee save. Nothing in this file
   throws or rejects: every public async function resolves {ok, code?, error?}.

   Public API (classic script, plain globals; the callers are js/hrm.js and js/hrm-cleanup.js, each behind typeof):
     sdEntryFor(empId, emp, byU, now)   pure builder of the document
     sdMirrorProblem(emp)               '' or the field whose stored value is not a string (the rules would refuse it)
     sdSync(empId, emp)                 set the entry after an employee save / deactivate / reactivate / regrade
     sdRemove(empId)                    delete the entry (only after the employee document is gone)
     sdPlan(employees, entries)         pure rebuild plan
     sdRebuild({apply, expect})         owner-run: dry run by default; apply writes in small batches
     window.sdRebuildOpen()             the owner's modal (check, then apply)
     sdStale (Set) / sdStaleCount()     ids whose directory write failed this session
   Phase C (regrade) must call sdSync after it changes `paygrade`; no other Phase A path changes a directory field
   (increments, mark-paid, advances and loans do not).
   ───────────────────────────────────────────────────────────────────────── */

// The only fields a directory entry may hold, in this order. Held equal to the rules' hasOnly/hasAll lists by a test.
const SD_FIELDS=['employeeId','name','department','designation','grade','active','updatedAt','updatedBy'];
// The fields that must MATCH the employee record (everything but the bookkeeping pair).
const _SD_CONTENT=['employeeId','name','department','designation','grade','active'];
// By USERNAME, never by role (the prod-backup / cleanup-tool shape). Fails closed with no session.
const _SD_OWNERS=['afnan','ammar'];
// The rule's id pattern: a document id outside it can never be written (and never be a path trick).
const _SD_ID_RE=/^[A-Za-z0-9_-]{1,64}$/;
// Writes per batch in a rebuild. Decisions Q4 said 400, but the rules do one get() (of the employee document) per
// directory write and a batch or transaction may make at most 20 document accesses (measured in the local emulator;
// the documented production limit is the same), so a batch of 400 would be refused. 10 writes keep headroom in case
// isOM()/isOwner() ever start reading a document. A rebuild of a few dozen people is a handful of round trips.
const SD_BATCH_MAX=10;
// Employee fields the rules compare with ==, so each must be a string (or missing) for a mirror to be accepted.
const _SD_STRING_SRC=[['name','name'],['department','department'],['designation','designation'],['paygrade','paygrade']];

// Ids whose directory write failed in this page's life. Read by the rebuild modal ("N directory entries could not be
// updated this session").
const sdStale=new Set();
function sdStaleCount(){return sdStale.size;}

function _sdStr(x){return String(x==null?'':x);}
function _sdErr(e){
  const m=String((e&&e.message)||e||'failed');
  return m.length>200?m.slice(0,197)+'…':m;
}
function _sdUser(){return (typeof session!=='undefined'&&session&&session.u)?String(session.u):'';}
function _sdValidId(id){return typeof id==='string'&&_SD_ID_RE.test(id);}
function sdCanRebuild(){return !!(typeof session!=='undefined'&&session&&(_SD_OWNERS.indexOf(session.u)>=0||gvHasRole('own')));}

/* ── the builder ─────────────────────────────────────────────────────── */
// Pure. Copies ONLY the fields above out of an employee record; anything else on `emp` (salary, ids, bank,
// balances, notes ...) is never read. `active` is `status!=='inactive'`, as the rules compute it.
// updatedAt is a whole number of milliseconds (the rules want an int).
function sdEntryFor(empId,emp,byU,now){
  const e=(emp&&typeof emp==='object')?emp:{};
  return{
    employeeId:_sdStr(empId),
    name:_sdStr(e.name),
    department:_sdStr(e.department),
    designation:_sdStr(e.designation),
    grade:_sdStr(e.paygrade),
    active:e.status!=='inactive',
    updatedAt:Math.floor(Number(now==null?Date.now():now)),
    updatedBy:_sdStr(byU==null?_sdUser():byU)
  };
}

// The rules compare name/department/designation/paygrade to the stored value with ==, so a legacy non-string value
// (a number, null) can never be mirrored. Reported by field name; '' when fine. A missing field is fine (reads as '').
function sdMirrorProblem(emp){
  const e=(emp&&typeof emp==='object')?emp:{};
  for(let i=0;i<_SD_STRING_SRC.length;i++){
    const k=_SD_STRING_SRC[i][0];
    if(e[k]!==undefined&&typeof e[k]!=='string')return k;
  }
  return '';
}

/* ── one entry: sync and remove ──────────────────────────────────────── */
// Set the entry for one employee, AFTER the employee write committed. Never throws, never rejects. The caller
// shows the failure toast (js/hrm.js does) from the {ok:false,error} it gets; here the id joins sdStale so the
// rebuild modal can say how many entries are behind. `emp` may be omitted when js/hrm.js has the record in memory.
async function sdSync(empId,emp){
  try{
    if(!_sdValidId(empId))return{ok:false,code:'invalid',error:'not a valid employee id'};
    if(emp===undefined||emp===null){
      emp=(typeof allEmployees!=='undefined'&&Array.isArray(allEmployees))?allEmployees.find(x=>x&&x._id===empId):null;
    }
    if(!emp||typeof emp!=='object')return{ok:false,code:'invalid',error:'employee record not available'};
    if(typeof session==='undefined'||!session||!session.u)return{ok:false,code:'forbidden',error:'not signed in'};
    const bad=sdMirrorProblem(emp);
    if(bad){sdStale.add(empId);return{ok:false,code:'nonstring',error:'the stored '+bad+' is not text, so it cannot be copied'};}
    await setDoc(doc(db,'staff_directory',empId),sdEntryFor(empId,emp,session.u));
    sdStale.delete(empId);
    return{ok:true};
  }catch(e){
    try{if(_sdValidId(empId))sdStale.add(empId);}catch(_){}
    return{ok:false,code:'write-failed',error:_sdErr(e)};
  }
}

// Delete the entry. Only used once the employee document itself is gone (the rules refuse it while the employee
// exists). Deleting an entry that does not exist is fine.
async function sdRemove(empId){
  try{
    if(!_sdValidId(empId))return{ok:false,code:'invalid',error:'not a valid employee id'};
    if(typeof session==='undefined'||!session||!session.u)return{ok:false,code:'forbidden',error:'not signed in'};
    await deleteDoc(doc(db,'staff_directory',empId));
    sdStale.delete(empId);
    return{ok:true};
  }catch(e){
    try{if(_sdValidId(empId))sdStale.add(empId);}catch(_){}
    return{ok:false,code:'delete-failed',error:_sdErr(e)};
  }
}

/* ── the rebuild plan (pure) ─────────────────────────────────────────── */
// employees: [{_id, ...fields}] and entries: [{_id, ...fields}], both from SERVER reads.
//   · an ACTIVE employee with no entry                         -> set (missing)
//   · an employee whose entry differs from a true copy         -> set (drift; for an inactive one this writes active:false)
//   · an INACTIVE employee with NO entry                       -> nothing (the old inactive copies never enter the directory)
//   · an entry whose employee no longer exists                 -> remove (orphan)
//   · an employee that cannot be mirrored (bad id, non-text)   -> skipped, named by id and reason
// "Differs" compares the six content fields and requires the entry to hold exactly the eight fields, so a stray
// extra field makes it drift (a full replace removes it). updatedAt / updatedBy are bookkeeping, never compared.
function sdPlan(employees,entries){
  const emps=Array.isArray(employees)?employees:[];
  const ents=Array.isArray(entries)?entries:[];
  // Maps, not objects: an id like __proto__ must stay an ordinary key.
  const entById=new Map();ents.forEach(x=>{if(x&&typeof x._id==='string')entById.set(x._id,x);});
  const empIds=new Set();emps.forEach(x=>{if(x&&typeof x._id==='string')empIds.add(x._id);});
  const plan={set:[],remove:[],skipped:[],counts:{missing:0,drift:0,deactivate:0,orphans:0,unchanged:0,inactiveNoEntry:0,skipped:0}};
  const c=plan.counts;
  emps.forEach(e=>{
    if(!e||typeof e._id!=='string')return;
    const id=e._id;
    const inactive=e.status==='inactive';
    const have=entById.has(id)?entById.get(id):null;
    if(inactive&&!have){c.inactiveNoEntry++;return;}
    if(!_sdValidId(id)){plan.skipped.push({id,code:'bad-id'});c.skipped++;return;}
    const bad=sdMirrorProblem(e);
    if(bad){plan.skipped.push({id,code:'nonstring',field:bad});c.skipped++;return;}
    const want=sdEntryFor(id,e,'',0);
    if(!have){plan.set.push({id,kind:'missing'});c.missing++;return;}
    if(!_sdEntrySame(have,want)){
      plan.set.push({id,kind:inactive?'deactivate':'drift'});
      if(inactive)c.deactivate++;else c.drift++;
      return;
    }
    c.unchanged++;
  });
  ents.forEach(x=>{
    if(!x||typeof x._id!=='string')return;
    if(!empIds.has(x._id)){plan.remove.push(x._id);c.orphans++;}
  });
  plan.set.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  plan.remove.sort();
  // A short fingerprint of what would be done, so an apply can refuse when the records moved since the check.
  plan.sig=plan.set.map(s=>s.kind+':'+s.id).join('|')+'#'+plan.remove.join('|');
  return plan;
}
function _sdEntrySame(have,want){
  const keys=Object.keys(have).filter(k=>k!=='_id');
  // the stored entry must hold exactly the eight fields (a replace drops any extra one)
  if(keys.length!==SD_FIELDS.length||!SD_FIELDS.every(k=>keys.indexOf(k)>=0))return false;
  return _SD_CONTENT.every(k=>have[k]===want[k]);
}

/* ── the rebuild (owner-run) ─────────────────────────────────────────── */
// Reads BOTH collections from the server. A read that failed, or was answered from the offline cache (or whose
// metadata cannot say), is a refusal: a stale or empty cache would otherwise read as "no employees" and the plan
// would delete every entry.
async function _sdReadAll(){
  const out={};
  for(const col of['employees','staff_directory']){
    let snap;
    try{snap=await getDocs(collection(db,col));}
    catch(e){return{ok:false,code:'read-failed',error:col+': '+_sdErr(e)};}
    if(!snap||!snap.docs)return{ok:false,code:'read-failed',error:col+': no answer'};
    if(!snap.metadata||snap.metadata.fromCache!==false)
      return{ok:false,code:'read-cache',error:col+": the answer did not come from the server (offline?). Try again once you're connected."};
    out[col]=snap.docs.map(d=>Object.assign({_id:d.id},d.data()));
  }
  return{ok:true,employees:out.employees,entries:out.staff_directory};
}

// opts.apply=false (default): dry run, writes nothing, returns {ok,dryRun:true,plan}.
// opts.apply=true: re-reads, re-plans, and (when opts.expect is the sig of the plan the owner checked) refuses with
// code 'changed' if the records moved since. Writes in batches of SD_BATCH_MAX; stops at the first refused batch.
async function sdRebuild(opts){
  opts=opts||{};
  try{
    if(!sdCanRebuild())return{ok:false,code:'forbidden',error:'Owners only.'};
    const rd=await _sdReadAll();
    if(!rd.ok)return rd;
    const plan=sdPlan(rd.employees,rd.entries);
    if(!opts.apply)return{ok:true,dryRun:true,plan};
    if(opts.expect!==undefined&&opts.expect!==plan.sig)
      return{ok:false,code:'changed',error:'Records changed since the check. Check again.',plan};
    const ops=[];
    const byId={};rd.employees.forEach(e=>{byId[e._id]=e;});
    const now=Date.now(),by=_sdUser();
    plan.set.forEach(s=>ops.push({op:'set',id:s.id,entry:sdEntryFor(s.id,byId[s.id],by,now)}));
    plan.remove.forEach(id=>ops.push({op:'delete',id}));
    const res={ok:true,applied:true,plan,written:0,removed:0,chunks:Math.ceil(ops.length/SD_BATCH_MAX)};
    for(let i=0;i<ops.length;i+=SD_BATCH_MAX){
      const part=ops.slice(i,i+SD_BATCH_MAX);
      try{
        const batch=writeBatch(hdb);
        part.forEach(o=>{
          const ref=doc(db,'staff_directory',o.id);
          if(o.op==='set')batch.set(ref,o.entry);else batch.delete(ref);
        });
        await batch.commit();
      }catch(e){
        res.ok=false;res.code='chunk-failed';res.stoppedAt=Math.floor(i/SD_BATCH_MAX)+1;
        res.error='Stopped at batch '+res.stoppedAt+' of '+res.chunks+': '+_sdErr(e)+'. Nothing after it was written.';
        break;
      }
      part.forEach(o=>{if(o.op==='set')res.written++;else res.removed++;sdStale.delete(o.id);});
    }
    if(res.written||res.removed){
      try{
        if(typeof logActivity==='function')
          await logActivity('Staff directory rebuilt',res.written+' written, '+res.removed+' removed'+(res.ok?'':' (stopped early)'));
      }catch(_){}
    }
    return res;
  }catch(e){
    return{ok:false,code:'failed',error:_sdErr(e)};
  }
}

/* ── the owner's modal ───────────────────────────────────────────────── */
// State of the open modal. `checked` is the sig of the plan the owner was shown; Apply refuses without one.
const _sdRb={back:null,status:null,summary:null,btnCheck:null,btnApply:null,checked:null,busy:false};
function _sdRbSay(text,isError){
  if(!_sdRb.status)return;
  _sdRb.status.textContent=text;
  _sdRb.status.style.color=isError?'var(--accent-urgent)':'var(--muted)';
}
function _sdRbCounts(plan){
  const c=plan.counts;
  return[
    c.missing+' to add (active people with no entry)',
    c.drift+' to correct (entry differs from the record)',
    c.deactivate+' to mark inactive',
    c.orphans+' to remove (no employee record)',
    c.unchanged+' already correct',
    c.inactiveNoEntry+' inactive with no entry (left out)',
    c.skipped+' cannot be copied'
  ];
}
function _sdRbPaint(plan){
  const s=_sdRb.summary;if(!s)return;
  s.textContent='';
  _sdRbCounts(plan).forEach(t=>{
    const d=document.createElement('div');d.textContent=t;
    d.style.cssText='font-size:14px;padding:3px 0;color:var(--text)';
    s.appendChild(d);
  });
}
async function _sdRbCheck(){
  if(!sdCanRebuild())return;
  if(_sdRb.busy)return;
  _sdRb.busy=true;_sdRb.checked=null;
  if(_sdRb.btnApply)_sdRb.btnApply.disabled=true;
  _sdRbSay('Reading the employees and the directory…');
  const r=await sdRebuild({apply:false});
  _sdRb.busy=false;
  if(!r.ok){_sdRbSay('Could not check: '+r.error,true);return;}
  _sdRbPaint(r.plan);
  const n=r.plan.set.length+r.plan.remove.length;
  if(n===0){_sdRbSay('The staff directory is up to date. Nothing to change.');return;}
  _sdRb.checked=r.plan.sig;
  if(_sdRb.btnApply){_sdRb.btnApply.disabled=false;_sdRb.btnApply.textContent='Apply '+n+' change'+(n===1?'':'s');}
  _sdRbSay('Checked. Nothing has been written yet.');
}
async function _sdRbApply(){
  if(!sdCanRebuild())return;
  if(_sdRb.busy||!_sdRb.checked)return;
  _sdRb.busy=true;
  if(_sdRb.btnApply)_sdRb.btnApply.disabled=true;
  _sdRbSay('Writing…');
  const r=await sdRebuild({apply:true,expect:_sdRb.checked});
  _sdRb.busy=false;_sdRb.checked=null;
  if(!r.ok){
    _sdRbSay(r.error+(r.written||r.removed?' ('+r.written+' written, '+r.removed+' removed so far.)':''),true);
    return;
  }
  _sdRbSay('Done: '+r.written+' written, '+r.removed+' removed.');
  if(typeof showToast==='function')try{showToast('Staff directory rebuilt ✓');}catch(_){}
  if(_sdRb.btnApply)_sdRb.btnApply.textContent='Apply';
}
function _sdRbClose(){
  if(_sdRb.back)_sdRb.back.remove();
  _sdRb.back=null;_sdRb.checked=null;
}
window.sdRebuildOpen=function(){
  if(!sdCanRebuild()){if(typeof showToast==='function')showToast('Owners only.',true);return;}
  _sdRbClose();
  const mk=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;};
  const back=mk('div','hrm-modal-back');back.id='sd-modal-back';
  const box=mk('div','hrm-modal');
  box.appendChild(mk('h3',null,'Rebuild staff directory'));
  box.appendChild(mk('div','sub','Makes the staff directory match the employee records: name, department, designation and grade only. No salary, ID number or bank detail is ever copied.'));
  const stale=mk('div',null,sdStale.size?(sdStale.size+' directory entr'+(sdStale.size===1?'y':'ies')+' could not be updated this session.'):'');
  stale.style.cssText='font-size:13px;color:var(--muted);margin-bottom:8px';
  box.appendChild(stale);
  const summary=mk('div');summary.style.cssText='margin:8px 0;min-height:20px';
  box.appendChild(summary);
  const status=mk('div',null,'');status.style.cssText='font-size:13px;margin:8px 0;min-height:18px';
  box.appendChild(status);
  const row=mk('div');row.style.cssText='display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:12px';
  const bCheck=mk('button','btn-outline','Check');
  const bApply=mk('button','btn-primary','Apply');bApply.disabled=true;bApply.style.cssText='width:auto;padding:8px 16px;margin-top:0';
  const bClose=mk('button','btn-outline','Close');
  bCheck.onclick=_sdRbCheck;bApply.onclick=_sdRbApply;bClose.onclick=_sdRbClose;
  row.appendChild(bCheck);row.appendChild(bApply);row.appendChild(bClose);
  box.appendChild(row);
  back.appendChild(box);
  Object.assign(_sdRb,{back,status,summary,btnCheck:bCheck,btnApply:bApply,checked:null,busy:false});
  document.body.appendChild(back);
};
