/* Groovy Operations — hrm-overtime.js (Shift timings, Phase 3: overtime screens)
   The browser half of overtime. The decisions live in js/hrm-shifts.js (hshiftComputeOt, hshiftOtSummary, the approval document builder); this file
   only draws them and writes the approvals. Plain classic script, NO import/export. Every top-level name is `hovt` / `HOVT_` / `_hovt`.
   Loaded right AFTER js/hrm-shifts.js; js/hrm.js calls hovtSectionHTML() behind `typeof`, so without this file the Policy Engine page is as before.

   Policy Engine page, under the shift timings:
     · "No grade set: cannot earn overtime": active people who are not on piece pay and have no recognised grade (P1 to P9)
     · "Overtime to approve": a month's overtime days per person, each with the minutes the day computed, that nothing counts by itself (16 Dec 2026: ALL
       overtime waits for approval, any day, any amount), and Approve / Reject for Afnan, Ammar and Mustafa. An approver can only REDUCE the
       minutes, never raise them above what the day computed. Each decision is stored in overtime_approvals/{employeeId}_{date} with the old decision
       kept in `edits`, and logged. A payslip pays approved minutes only; anything pending is not paid. */

function hovtCanApprove(){return typeof session!=='undefined'&&!!session&&HSHIFT_OT_USERS.indexOf(session.u)>=0;}
function _hovtEsc(s){return typeof _hrmEsc==='function'?_hrmEsc(s):String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
// A value as a JS string argument in an inline handler: JS-escaped, then HTML-escaped (the attribute is decoded before the script is read).
function _hovtJs(v){return typeof _hrmJsArg==='function'?_hrmJsArg(v):"'"+_hovtEsc(String(v==null?'':v).replace(/\\/g,'\\\\').replace(/'/g,"\\'").replace(/\r?\n/g,'\\n'))+"'";}
const HOVT_KIND_TEXT={weekday:'',sunday:'Sunday work',holiday:'Holiday work'};
const _hovtBusy={};
let _hovtOnlyPending=false;

// What the screen says about overtime being on or off, in plain words.
function hovtStatusText(pol){
  const o=pol.ot;
  if(!o.active)return'Overtime is OFF. Nobody earns it and payslips are exactly as before.';
  if(!o.from)return'Overtime is switched on but has no start date, so none is paid. Set "Overtime Starts On".';
  if(!pol.active)return'Overtime is switched on, but department shift templates are off, so none is paid. Switch "Shift Templates Active" on.';
  return'Overtime is ON for days from '+o.from+'. No overtime is paid until it is approved: every day with overtime waits for approval.';
}

/* The Policy Engine cards. Returns an HTML string (every stored value is escaped). */
function hovtSectionHTML(){
  const pol=hshiftPolicy(typeof _hshiftLoadedPolicies==='function'?_hshiftLoadedPolicies():null);
  const emps=typeof allEmployees!=='undefined'?allEmployees:[];
  const ng=hshiftOtNoGrade(emps);
  const shown=ng.slice(0,60);
  const noGrade=`<div class="card" style="padding:14px;margin-bottom:10px">
    <div style="font-weight:600;font-size:15px">No grade set: cannot earn overtime (${ng.length})</div>
    <div style="font-size:13px;color:var(--muted);margin-top:2px">Active people who are not on piece pay and have no grade. They are paid no overtime until a grade is set on the employee's page. People at ${_hovtEsc(pol.ot.minGrade)} or higher do not earn overtime either.</div>
    ${ng.length?`<div style="margin-top:8px;font-size:14px">${shown.map(u=>`<div style="padding:4px 0;border-bottom:1px solid var(--border)">${_hovtEsc(u.name)} <span style="color:var(--muted);font-size:13px">&middot; ${_hovtEsc(u.department||'No department')}${u.grade?' &middot; grade "'+_hovtEsc(u.grade)+'" is not a grade':''}</span></div>`).join('')}${ng.length>shown.length?`<div style="padding-top:6px;color:var(--muted);font-size:13px">and ${ng.length-shown.length} more</div>`:''}</div>`:'<div style="margin-top:8px;font-size:14px;color:var(--muted)">Everyone who can earn overtime has a grade.</div>'}
  </div>`;
  const approve=`<div class="card" style="padding:14px;margin-bottom:10px">
    <div style="font-weight:600;font-size:15px">Overtime to approve</div>
    <div style="font-size:13px;color:var(--muted);margin-top:2px">${_hovtEsc(hovtStatusText(pol))} Afnan, Ammar or Mustafa can approve a day for the minutes it computed or fewer, or reject it.</div>
    <div style="margin-top:8px"><button class="btn-outline" style="font-size:13px;padding:6px 12px" onclick="window.hovtLoadList()">Show this month</button>
      <label style="margin-left:12px;font-size:13px"><input type="checkbox" id="hovt-only" ${_hovtOnlyPending?'checked':''} onchange="window.hovtTogglePending(this.checked)"> Waiting for approval only</label></div>
    <div id="hovt-list" style="margin-top:8px"></div>
  </div>`;
  return`<div style="margin:18px 0 8px;font-weight:700;font-size:16px">Overtime</div>${noGrade}${approve}`;
}

/* The rows of a month: [{e,x,ap}] for each overtime day of each active tracked person. `summary` = _computeMonthlyAttendance's answer. */
function hovtRows(summary,employees,approvals){
  const rows=[];
  (employees||[]).forEach(e=>{
    const t=summary&&summary.byEmp&&summary.byEmp[e._id];
    if(!t||!Array.isArray(t.otDays))return;
    t.otDays.forEach(x=>rows.push({e,x,ap:approvals&&approvals[e._id+'|'+x.d]||null}));
  });
  rows.sort((a,b)=>b.x.d.localeCompare(a.x.d)||String(a.e.name).localeCompare(String(b.e.name)));
  return rows;
}
// the words for one row's state
function hovtRowState(r){
  const x=r.x,ap=r.ap;
  if(ap&&ap.status==='rejected')return{key:'rejected',text:'Rejected by '+(ap.byName||ap.by||'?')};
  if(ap&&ap.status==='approved')return{key:'approved',text:'Approved '+hshiftOtHM(Math.min(ap.approvedMinutes,x.m))+' by '+(ap.byName||ap.by||'?')};
  return{key:'pending',text:'Waits for approval'};
}
function hovtListHTML(summary,employees,approvals,unread,onlyPending){
  if(unread)return'<div style="font-size:13px;color:var(--accent-warning)">Overtime approvals could not be read, so no overtime is paid until they can be.</div>';
  let rows=hovtRows(summary,employees,approvals);
  if(onlyPending)rows=rows.filter(r=>hovtRowState(r).key==='pending');
  if(!rows.length)return'<div style="font-size:14px;color:var(--muted)">'+(onlyPending?'Nothing is waiting for approval.':'No overtime days this month.')+'</div>';
  const can=hovtCanApprove();
  const shown=rows.slice(0,100);
  return shown.map(r=>{
    const st=hovtRowState(r);
    const id=_hovtEsc(r.e._id);
    const kind=HOVT_KIND_TEXT[r.x.k]||'';
    const left=`<div style="min-width:0"><span style="font-weight:600">${_hovtEsc(r.e.name)}</span> <span style="color:var(--muted);font-size:13px">&middot; ${_hovtEsc(_hshiftDayLabel(r.x.d))}${kind?' &middot; '+kind:''} &middot; out at ${_hovtEsc(hshiftTime12(r.x.last))} &middot; ${_hovtEsc(hshiftOtHM(r.x.m))} computed</span>
      <div style="font-size:13px;color:${st.key==='pending'?'var(--accent-warning)':(st.key==='approved'?'var(--accent-success)':'var(--muted)')}">${_hovtEsc(st.text)}</div></div>`;
    const inputId='hovt-m-'+id+'-'+r.x.d;
    const startVal=r.ap&&r.ap.status==='approved'?Math.min(r.ap.approvedMinutes,r.x.m):r.x.m;
    const right=can?`<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap"><label style="font-size:12px;color:var(--muted)" for="${inputId}">Minutes</label>
      <input type="number" id="${inputId}" value="${startVal}" min="0" max="${r.x.m}" step="1" style="width:76px;padding:5px;text-align:center;border:1px solid var(--border);border-radius:6px;font-weight:600">
      <button class="btn-outline" style="font-size:12px;padding:4px 10px" onclick="window.hovtDecide(${_hovtJs(r.e._id)},'${_hovtEsc(r.x.d)}','approved')">Approve</button>
      <button class="btn-outline" style="font-size:12px;padding:4px 10px" onclick="window.hovtDecide(${_hovtJs(r.e._id)},'${_hovtEsc(r.x.d)}','rejected')">Reject</button></div>`:'';
    return`<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 0;border-bottom:1px solid var(--border)">${left}${right}</div>`;
  }).join('')+(rows.length>shown.length?`<div style="padding-top:6px;color:var(--muted);font-size:13px">and ${rows.length-shown.length} more</div>`:'');
}

let _hovtMonth=null;     // {summary,approvals,unread} of the month on screen
async function hovtLoad(){
  const host=document.getElementById('hovt-list');
  if(!host)return;
  host.innerHTML='<div style="font-size:13px;color:var(--muted)">Loading…</div>';
  try{
    const key=_payTodayPkt().slice(0,7);
    const [y,m]=key.split('-').map(Number);
    const last=String(new Date(Date.UTC(y,m,0)).getUTCDate()).padStart(2,'0');
    const summary=await _computeMonthlyAttendance(key);
    const ap=await hshiftLoadOtApprovals(key+'-01',key+'-'+last);
    _hovtMonth={summary,approvals:ap.map,unread:ap.unread};
    hovtPaint();
  }catch(e){host.innerHTML='<div style="font-size:13px;color:var(--accent-urgent)">Could not load: '+_hovtEsc((e&&e.message)||'try again')+'</div>';}
}
function hovtPaint(){
  const host=document.getElementById('hovt-list');
  if(!host||!_hovtMonth)return;
  host.innerHTML=hovtListHTML(_hovtMonth.summary,allEmployees.filter(e=>e.status!=='inactive'&&String(e.k40UserId||'').trim()),_hovtMonth.approvals,_hovtMonth.unread,_hovtOnlyPending);
}

/* Approve or reject one day. ONE transaction: the stored decision is read inside it, a changed one gets its old state appended to `edits`. */
async function hovtDecideDay(empId,date,status){
  await hrmEnsureServerClock();
  if(!hovtCanApprove())return typeof showToast==='function'?showToast('Only Afnan, Ammar and Mustafa can approve overtime.',true):null;
  const emp=(typeof allEmployees!=='undefined'?allEmployees:[]).find(e=>e&&e._id===empId);
  if(!emp)return showToast('This person was not found. Reload the page.',true);
  if(!_hovtMonth)return showToast('Show the month first.',true);
  const t=_hovtMonth.summary&&_hovtMonth.summary.byEmp&&_hovtMonth.summary.byEmp[empId];
  const x=t&&Array.isArray(t.otDays)?t.otDays.find(d=>d.d===date):null;
  if(!x)return showToast('There is no overtime on that day.',true);
  if(typeof _payTodayPkt==='function'&&date>=_payTodayPkt())return showToast('That day is not over yet.',true);
  const el=typeof document!=='undefined'?document.getElementById('hovt-m-'+empId+'-'+date):null;
  const raw=el&&el.value!=null?String(el.value).trim():'';
  const minutes=raw===''?x.m:Number(raw);
  const id=hshiftOtApprovalId(empId,date);
  if(_hovtBusy[id])return;
  _hovtBusy[id]=true;
  try{
    let row=null;
    await runTransaction(hdb,async tx=>{
      const ref=doc(db,'overtime_approvals',id);
      const sn=await tx.get(ref);
      const prev=sn.exists()?sn.data():null;
      const b=hshiftOtApprovalBuild(emp,date,x.k,x.m,status,minutes,session.u,session.name,hrmServerNow(),prev);
      if(b.error)throw Object.assign(new Error(b.error),{hovt:true});
      tx.set(ref,b.data);
      row=Object.assign({_id:id},b.data);
    });
    _hshiftOtStore[empId+'|'+date]=row;
    _hovtMonth.approvals[empId+'|'+date]=row;
    try{await logActivity(status==='approved'?'Overtime approved':'Overtime rejected',`${emp.name}: ${date}${status==='approved'?' '+hshiftOtHM(row.approvedMinutes)+' of '+hshiftOtHM(row.computedMinutes):''}`);}catch(e){}
    showToast(status==='approved'?'Overtime approved':'Overtime rejected');
    hovtPaint();
  }catch(e){
    showToast(e&&e.hovt?e.message:(/permission|insufficient/i.test(String(e&&e.message))?'Could not save. You do not have permission for this change. Tell Ammar or Afnan.':'Not saved: '+((e&&e.message)||'try again')),true);
  }finally{delete _hovtBusy[id];}
}

if(typeof window!=='undefined'){
  window.hovtLoadList=hovtLoad;
  window.hovtDecide=hovtDecideDay;
  window.hovtTogglePending=function(on){_hovtOnlyPending=!!on;hovtPaint();};
}
if(typeof module!=='undefined'&&module.exports){
  module.exports={hovtCanApprove,hovtStatusText,hovtSectionHTML,hovtRows,hovtRowState,hovtListHTML,hovtDecideDay,hovtLoad};
}
