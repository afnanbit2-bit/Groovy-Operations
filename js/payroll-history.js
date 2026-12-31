/* ───────────────────────────────────────────────────────────────────────────
   Payroll ▸ History, and "Record an earlier payment" (Dec 2026, Phase A).
   Plain classic script (no import/export), loaded AFTER js/hrm.js. Prefix phist / _phist, plus the two names the design
   gives: payEarlierCheck (the pure check) and payRecordEarlierPayment (the dialog; hrm.js calls it behind typeof).
   It reads hrm.js's globals by bare name (allPayslips, allEmployees, _payPeriodOf, _payDocPeriod, _payOverlapSlipIds …)
   and never copies them. It writes ONLY payslips/{id} (+ one activity row). Everything from data reaches the page through
   textContent / createTextNode — no HTML string is built from a name, a note or an id.

   WHY an earlier payment is its own writer (not _payMarkPaidTx): that function needs an existing DRAFT payslip and always
   moves the employee's advance and loan balances, and it dates the payment today. A payment made OUTSIDE the app, for a
   period already paid by hand, must be dated when it happened and must move nothing. The slip is written under the NORMAL
   deterministic id (<cycle>_<periodStart>_<employeeId>) so a later "Process" of that period finds it, sees it is paid, and
   keeps it (hrm.js _payWriteRun never overwrites a paid slip) — there can never be a second, payable slip for that person
   and period.
   ─────────────────────────────────────────────────────────────────────────── */

// Who may record an earlier payment: the owners, by username. Mirrors the rules (payslips create with paidExternally is
// isOwner() only) and hrm.js's _canProcessPayroll(); tests/payroll-history.test.js holds the two equal.
const _PHIST_OWNERS=['afnan','ammar'];
function _phistUser(){return typeof session!=='undefined'&&session?session:null;}
function _phistIsOwner(){const u=_phistUser();return !!(u&&(_PHIST_OWNERS.indexOf(u.u)>=0||gvUserHasRole(u.u,'own')));}
// Who may open the History view: the payroll page's own audience (afnan, ammar, mustafa).
function _phistCanSee(){return typeof _canViewPayroll==='function'&&!!_canViewPayroll();}

// ── tiny DOM helpers (textContent only) ─────────────────────────────────────
function _phistEl(tag,props,kids){
  const n=document.createElement(tag);
  if(props){
    Object.keys(props).forEach(k=>{
      const v=props[k];
      if(k==='className')n.className=v;
      else if(k==='text')n.textContent=v;
      else if(k==='attrs')Object.keys(v).forEach(a=>n.setAttribute(a,v[a]));
      else if(k==='on')Object.keys(v).forEach(t=>n.addEventListener(t,v[t]));
      else n[k]=v;
    });
  }
  (kids||[]).forEach(c=>{if(c==null)return;n.appendChild(typeof c==='string'?document.createTextNode(c):c);});
  return n;
}
function _phistClear(n){
  if(!n)return;
  if(typeof n.removeChild==='function'&&n.firstChild){while(n.firstChild)n.removeChild(n.firstChild);}
  else n.textContent='';
}
function _phistOpt(value,label,selected){
  const o=_phistEl('option',{value:value,text:label});
  if(selected)o.selected=true;
  return o;
}
function _phistToast(msg,isErr){if(typeof showToast==='function')showToast(msg,!!isErr);}

// ═════════════════════════════ 1. THE HISTORY VIEW ═════════════════════════════
const _PHIST_PAGE=100;
let _phistHost=null;
const _phistState={person:'',cycle:'',month:'',status:'',nocheck:false,limit:_PHIST_PAGE,retrying:false};
let _phistBody=null;                              // the element the table is painted into (filters repaint only this)
const _phistLocal={error:null,cache:false};       // the result of THIS view's own Retry, used only when hrm.js keeps no flags

// Why the payslips may be incomplete. hrm.js's loadPayrollData sets payslipsLoadError (string|null) and payslipsFromCache
// (bool); until it does (an older build) this view's own Retry result stands in.
function _phistInfo(){
  const hasFlags=typeof payslipsLoadError!=='undefined'||typeof payslipsFromCache!=='undefined';
  let err,cache;
  if(hasFlags){
    err=typeof payslipsLoadError!=='undefined'?payslipsLoadError:null;
    cache=typeof payslipsFromCache!=='undefined'?payslipsFromCache:false;
  }else{err=_phistLocal.error;cache=_phistLocal.cache;}
  const notLoaded=typeof payrollDataLoaded!=='undefined'&&!payrollDataLoaded;
  return{error:err?String(err):null,fromCache:!!cache,notLoaded:notLoaded&&!err};
}
function _phistSetInfo(err,cache){
  if(typeof payslipsLoadError!=='undefined')payslipsLoadError=err;
  if(typeof payslipsFromCache!=='undefined')payslipsFromCache=!!cache;
  _phistLocal.error=err;_phistLocal.cache=!!cache;
}

function _phistMoneyText(n){return typeof n==='number'&&isFinite(n)?_hrmFmtPKR(n):'—';}
function _phistUserName(u){
  if(typeof USER_DEFS!=='undefined'&&Array.isArray(USER_DEFS)){
    const d=USER_DEFS.find(x=>x&&x.u===u);
    if(d&&d.name)return String(d.name);
  }
  return String(u);
}
// "Marked paid by", in the order the design fixes: applied.by (a username → its current display name), else recordedBy
// (an earlier payment; same), else the stored paidBy (a display name, old payslips), else a dash.
function _phistPaidBy(s){
  if(!s||s.status!=='paid')return'—';
  if(s.applied&&typeof s.applied.by==='string'&&s.applied.by)return _phistUserName(s.applied.by);
  if(typeof s.recordedBy==='string'&&s.recordedBy)return _phistUserName(s.recordedBy);
  if(typeof s.paidBy==='string'&&s.paidBy)return s.paidBy;
  return'—';
}
function _phistIsOutside(s){return !!s&&s.status==='paid'&&s.paidExternally===true;}
function _phistStatusText(s){
  if(_phistIsOutside(s))return'Paid outside the app';
  if(s&&s.status==='paid')return'Paid';
  if(!s||!s.status||s.status==='draft')return'Draft';
  return String(s.status);
}
function _phistCycleLabel(c){return HRM_PAY_CYCLES[c]?HRM_PAY_CYCLES[c].label:HRM_PAY_CYCLES.monthly.label;}

// One enriched row per payslip. A slip written before pay cycles has no cycle fields: _payDocPeriod reads it as a whole
// month, i.e. Monthly. One with no readable period at all has period null (label "Unknown period", sorted last).
function _phistRows(){
  const list=(typeof allPayslips!=='undefined'&&Array.isArray(allPayslips))?allPayslips:[];
  const rows=[];
  list.forEach(s=>{
    if(!s||typeof s!=='object')return;
    const period=_payDocPeriod(s);
    let month='';
    if(period)month=period.month;
    else if(/^\d{4}-\d{2}$/.test(String(s.month||'')))month=String(s.month);
    rows.push({s,id:String(s._id||s.id||''),period,cycle:period?period.cycle:_payCycleOf(s.cycle),month,
      personId:String(s.employeeId||''),name:String(s.employeeName||'')});
  });
  return rows;
}
// Newest period first (unknown last), then person name, then id.
function _phistCompare(a,b){
  const pa=a.period?a.period.periodStart:'',pb=b.period?b.period.periodStart:'';
  if(pa!==pb){if(!pa)return 1;if(!pb)return-1;return pa<pb?1:-1;}
  const n=a.name.localeCompare(b.name);
  if(n)return n;
  return a.id<b.id?-1:(a.id>b.id?1:0);
}
// People for the filter: one entry per employeeId found in the slips. The label is the NEWEST name snapshot among that
// person's slips, plus the current username when the employee document still exists.
function _phistPeople(rows){
  const best={};
  rows.slice().sort(_phistCompare).forEach(r=>{if(!(r.personId in best))best[r.personId]=r;});
  const emps=(typeof allEmployees!=='undefined'&&Array.isArray(allEmployees))?allEmployees:[];
  const out=Object.keys(best).map(id=>{
    const e=emps.find(x=>x&&x._id===id);
    const base=best[id].name||(e&&e.name)||'';
    let label=base||'Unknown person';
    if(e&&e.username)label+=' ('+e.username+')';
    return{id,label};
  });
  out.sort((a,b)=>a.label.localeCompare(b.label)||(a.id<b.id?-1:1));
  return out;
}
function _phistMonths(rows){
  const set={};
  rows.forEach(r=>{if(r.month)set[r.month]=1;});
  return Object.keys(set).sort().reverse();
}
// The name search (js/hrm.js paySearch*, the one match rule of every Payroll tab). A slip matches on the name it was made under or the
// person's current name and login. Applied AFTER the filters below, so "N of M match" counts against what the filters left.
function _phistNameMatch(r){
  if(typeof paySearchMatch!=='function'||typeof paySearchActive!=='function'||!paySearchActive())return true;
  const emps=(typeof allEmployees!=='undefined'&&Array.isArray(allEmployees))?allEmployees:[];
  const e=emps.find(x=>x&&x._id===r.personId);
  return paySearchMatch(r.name,e&&e.username)||(!!e&&paySearchMatch(e.name,''));
}
function _phistFiltered(rows){
  const st=_phistState;
  return rows.filter(r=>{
    if(st.person!==''&&r.personId!==st.person)return false;
    if(st.cycle!==''&&r.cycle!==st.cycle)return false;
    if(st.month!==''&&r.month!==st.month)return false;
    if(st.status==='paid'&&r.s.status!=='paid')return false;
    if(st.status==='unpaid'&&r.s.status==='paid')return false;
    if(st.nocheck&&!(r.s.paidWithoutCheck===true&&r.s.status==='paid'))return false;      // the 'Paid without a check' chip
    return true;
  }).sort(_phistCompare);
}

window.phistReprint=function(slipId,employeeId){
  if(typeof window.downloadPayslipPDF!=='function')return _phistToast('Payslip printing is not available on this page.',true);
  return window.downloadPayslipPDF(slipId,employeeId);
};

function _phistCell(text,cls,title){
  const td=_phistEl('td',{className:'phist-td'+(cls?' '+cls:''),text:text});
  if(title)td.setAttribute('title',title);
  return td;
}
function _phistRowEl(r){
  const s=r.s,outside=_phistIsOutside(s);
  const statusKids=[_phistEl('span',{className:'phist-status'+(outside?' phist-out':(s.status==='paid'?' phist-paid':' phist-draft')),text:_phistStatusText(s)})];
  // paid with no valid check: the amber tag, then why, who and when, UNDER THE PERSON (the first column stays on screen on a phone; this view is for owners and Mustafa only)
  const flagged=s.paidWithoutCheck===true&&s.status==='paid';
  const personTd=_phistCell(r.name||'—','phist-person');
  if(flagged){
    personTd.appendChild(_phistEl('div',{className:'phist-nc'},[
      _phistEl('span',{className:'pslip-tag pslip-tag-amber phist-nocheck',text:'Paid without check'}),
      _phistEl('div',{className:'phist-note phist-nocheck-why',text:(s.paidWithoutCheckReason||'')+' · by '+(s.paidWithoutCheckByName||s.paidWithoutCheckBy||'—')+(s.paidWithoutCheckAt?' on '+new Date(s.paidWithoutCheckAt).toLocaleDateString('en-GB'):'')})
    ]));
  }
  if(outside&&typeof s.notes==='string'&&s.notes.trim()!=='')statusKids.push(_phistEl('div',{className:'phist-note',text:s.notes}));
  const statusTd=_phistEl('td',{className:'phist-td'},statusKids);
  if(outside&&s.notes)statusTd.setAttribute('title',String(s.notes));
  const btn=_phistEl('button',{className:'btn-outline btn-sm phist-reprint',text:'Reprint',on:{click:()=>window.phistReprint(r.id,s.employeeId)}});
  btn.setAttribute('type','button');
  return _phistEl('tr',{className:'phist-row'},[
    personTd,
    _phistCell(r.period?r.period.label:'Unknown period','phist-period'),
    _phistCell(_phistCycleLabel(r.cycle)),
    statusTd,
    _phistCell(s.paidOn||'—'),
    _phistCell(_phistPaidBy(s)),
    _phistCell(_phistMoneyText(s.grossSalary),'phist-num'),
    _phistCell(_phistMoneyText(s.totalDeductions),'phist-num'),
    _phistCell(_phistMoneyText(s.netPayable),'phist-num phist-net'),
    _phistEl('td',{className:'phist-td phist-act'},[btn])
  ]);
}
function _phistPaintBody(){
  if(!_phistBody)return;
  _phistClear(_phistBody);
  const all=_phistRows();
  if(!all.length){_phistBody.appendChild(_phistEl('div',{className:'empty phist-empty',text:'No payslips yet.'}));return;}
  const base=_phistFiltered(all);
  if(!base.length){_phistBody.appendChild(_phistEl('div',{className:'empty phist-empty',text:'No payslips match these filters.'}));return;}
  const rows=base.filter(_phistNameMatch);
  const searching=typeof paySearchActive==='function'&&paySearchActive();
  if(searching)_phistBody.appendChild(_phistEl('div',{className:'pind-search-count phist-searchcount',text:paySearchCount(rows.length,base.length)}));
  if(!rows.length){_phistBody.appendChild(_phistEl('div',{className:'pind-nomatch phist-nomatch',text:paySearchNoMatchText()}));return;}
  const shown=rows.slice(0,_phistState.limit);
  const heads=['Person','Period','Cycle','Status','Paid on','Marked paid by','Gross','Deductions','Net',''];
  const thead=_phistEl('thead',null,[_phistEl('tr',null,heads.map((h,i)=>_phistEl('th',{className:'phist-th'+(i>=6&&i<=8?' phist-num':''),text:h})))]);
  const tbody=_phistEl('tbody',null,shown.map(_phistRowEl));
  const table=_phistEl('table',{className:'phist-table'},[thead,tbody]);
  _phistBody.appendChild(_phistEl('div',{className:'card phist-wrap'},[table]));
  const foot=_phistEl('div',{className:'phist-foot'},[
    _phistEl('span',{className:'phist-count',text:`Showing ${shown.length} of ${rows.length} payslip${rows.length===1?'':'s'}`+(rows.length!==all.length?` (filtered from ${all.length})`:'')})
  ]);
  if(rows.length>shown.length){
    const more=_phistEl('button',{className:'btn-outline btn-sm phist-more',text:`Show ${Math.min(_PHIST_PAGE,rows.length-shown.length)} more`,
      on:{click:()=>{_phistState.limit+=_PHIST_PAGE;_phistPaintBody();}}});
    more.setAttribute('type','button');
    foot.appendChild(more);
  }
  _phistBody.appendChild(foot);
}

function _phistSelect(id,label,options,current,onChange){
  const sel=_phistEl('select',{className:'phist-select'});
  sel.setAttribute('id',id);
  options.forEach(o=>sel.appendChild(_phistOpt(o[0],o[1],o[0]===current)));
  sel.value=current;
  sel.addEventListener('change',ev=>{onChange((ev&&ev.target?ev.target:sel).value);});
  const l=_phistEl('label',{className:'phist-flabel',text:label});
  l.setAttribute('for',id);
  return _phistEl('div',{className:'phist-filter'},[l,sel]);
}

window.phistRetry=async function(){
  if(_phistState.retrying)return;
  _phistState.retrying=true;
  if(_phistHost)phistRender(_phistHost);
  try{
    const snap=await getDocs(collection(db,'payslips'));
    if(snap&&snap.metadata&&snap.metadata.fromCache){
      // an offline copy can be missing a payment: it is NOT an answer
      _phistSetInfo('only an offline copy could be read — check the connection and try again',false);
    }else{
      const fresh=snap.docs.map(d=>({...d.data(),_id:d.id}));
      allPayslips=fresh;
      if(typeof payrollDataLoaded!=='undefined')payrollDataLoaded=true;
      _phistSetInfo(null,false);
    }
  }catch(e){
    _phistSetInfo((e&&e.message)||'the read failed',false);
  }
  _phistState.retrying=false;
  if(_phistHost)phistRender(_phistHost);
};

// Paint the History view into `host` (an element). Called by hrm.js's payroll page when the History tab is open.
function phistRender(host){
  if(!host)return;
  _phistHost=host;
  const focusMark=typeof paySearchFocusMark==='function'?paySearchFocusMark():null;
  _phistClear(host);
  const wrap=_phistEl('div',{className:'phist'});
  host.appendChild(wrap);
  if(!_phistCanSee()){
    wrap.appendChild(_phistEl('div',{className:'empty',text:'Payslip history is for Afnan, Ammar and Mustafa.'}));
    return;
  }
  const head=_phistEl('div',{className:'phist-head'},[_phistEl('div',{className:'phist-title',text:'Payslip history'})]);
  // hrm.js's own tab strip shows a "Record earlier payment" button for the owners; this one stands in only when that strip is absent
  if(_phistIsOwner()&&typeof payRecordEarlierPayment==='function'&&!document.getElementById('payroll-earlier-btn')){
    const rec=_phistEl('button',{className:'btn-primary phist-record',text:'Record an earlier payment',on:{click:()=>payRecordEarlierPayment()}});
    rec.setAttribute('type','button');
    head.appendChild(rec);
  }
  wrap.appendChild(head);

  const info=_phistInfo();
  const retryBtn=()=>{
    const b=_phistEl('button',{className:'btn-outline btn-sm phist-retry',text:_phistState.retrying?'Reading…':'Retry',on:{click:()=>window.phistRetry()}});
    b.setAttribute('type','button');
    if(_phistState.retrying)b.disabled=true;
    return b;
  };
  if(info.error){
    // a failed read must never look like "no payslips"
    const box=_phistEl('div',{className:'phist-error',text:`Payslips could not be read: ${info.error}${/[.!?]\s*$/.test(String(info.error))?'':'.'}`},[retryBtn()]);
    box.setAttribute('role','alert');
    wrap.appendChild(box);
    return;
  }
  if(info.notLoaded){
    wrap.appendChild(_phistEl('div',{className:'phist-error',text:'Payslips have not loaded yet.'},[retryBtn()]));
    return;
  }
  if(info.fromCache)wrap.appendChild(_phistEl('div',{className:'phist-warn',text:'Offline copy — may be out of date.'}));

  const rows=_phistRows();
  // a remembered filter whose value is no longer in the data would show nothing and say nothing
  const people=_phistPeople(rows),months=_phistMonths(rows);
  if(_phistState.person!==''&&!people.some(p=>p.id===_phistState.person))_phistState.person='';
  if(_phistState.month!==''&&months.indexOf(_phistState.month)<0)_phistState.month='';
  const repaint=()=>{_phistState.limit=_PHIST_PAGE;_phistPaintBody();};
  if(typeof paySearchBox==='function')wrap.appendChild(paySearchBox(repaint));
  const bar=_phistEl('div',{className:'phist-filters'},[
    _phistSelect('phist-f-person','Person',[['','All people']].concat(people.map(p=>[p.id,p.label])),_phistState.person,v=>{_phistState.person=v;repaint();}),
    _phistSelect('phist-f-cycle','Cycle',[['','All cycles'],['monthly',HRM_PAY_CYCLES.monthly.label],['fortnightly',HRM_PAY_CYCLES.fortnightly.label],['weekly',HRM_PAY_CYCLES.weekly.label]],_phistState.cycle,v=>{_phistState.cycle=v;repaint();}),
    _phistSelect('phist-f-month','Month',[['','All months']].concat(months.map(m=>[m,_payrollMonthLabel(m)])),_phistState.month,v=>{_phistState.month=v;repaint();}),
    _phistSelect('phist-f-status','Status',[['','All'],['paid','Paid'],['unpaid','Not paid']],_phistState.status,v=>{_phistState.status=v;repaint();})
  ]);
  const chip=_phistEl('button',{className:'pind-chip-filter phist-nocheck-chip',text:'Paid without a check ('+rows.filter(r=>r.s.paidWithoutCheck===true&&r.s.status==='paid').length+')'});
  chip.setAttribute('type','button');chip.setAttribute('id','phist-f-nocheck');chip.setAttribute('aria-pressed',_phistState.nocheck?'true':'false');
  chip.addEventListener('click',()=>{_phistState.nocheck=!_phistState.nocheck;chip.setAttribute('aria-pressed',_phistState.nocheck?'true':'false');repaint();});
  bar.appendChild(_phistEl('div',{className:'phist-filter phist-filter-chip'},[chip]));
  wrap.appendChild(bar);
  _phistBody=_phistEl('div',{className:'phist-body'});
  wrap.appendChild(_phistBody);
  _phistPaintBody();
  if(typeof paySearchRefocus==='function')paySearchRefocus(focusMark);
}

// ═════════════════════════ 2. RECORD AN EARLIER PAYMENT ═════════════════════════

// Whole rupees only, never rounded: a whole number ≥ 0, typed as a number or as digits (commas allowed). NaN otherwise.
// A blank field is `blankIs` (0 for the optional ones) or NaN when the field is required.
function _phistMoney(v,blankIs){
  if(v===undefined||v===null||(typeof v==='string'&&v.trim()===''))return blankIs===undefined?NaN:blankIs;
  if(typeof v==='number')return(Number.isSafeInteger(v)&&v>=0)?(v===0?0:v):NaN;
  if(typeof v==='string'){const t=v.trim().replace(/,/g,'');return/^\d{1,15}$/.test(t)?Number(t):NaN;}
  return NaN;
}

// ── inactive copies of a person ────────────────────────────────────────────────────────────────────────────────
// The employee list holds many INACTIVE copies of people who also have an ACTIVE record (same login name, a different document id).
// Payroll's double-pay guards are per employeeId, so a payment recorded on an inactive copy would NOT stop Process from drafting and
// paying the same period on the person's active record: the pay would be in the books twice. An inactive record is therefore
// offered, and accepted, ONLY when no active record shares its login name (a real former employee). "Same login name" = trimmed,
// lower-cased `username`; a record with no username has no twin by this rule. Active = status other than 'inactive' (hrm.js's own test).
function _phistUname(e){return String(e&&e.username!=null?e.username:'').trim().toLowerCase();}
function _phistInactive(e){return!!e&&e.status==='inactive';}
function _phistActiveTwin(emp,list){
  const u=_phistUname(emp);
  if(!u||!emp||!Array.isArray(list))return null;
  for(const e of list){if(e&&e._id!==emp._id&&!_phistInactive(e)&&_phistUname(e)===u)return e;}
  return null;
}
// The dialog's list: ACTIVE records first (name, then id), then the inactive records that have no active twin (real former employees).
// An inactive copy of someone who has an active record is not offered at all.
function _phistEarlierPeople(emps){
  const byName=(a,b)=>String(a.name||'').localeCompare(String(b.name||''))||(a._id<b._id?-1:(a._id>b._id?1:0));
  const list=Array.isArray(emps)?emps.filter(e=>e&&e._id):[];
  const active=list.filter(e=>!_phistInactive(e)).sort(byName);
  const former=list.filter(e=>_phistInactive(e)&&!_phistActiveTwin(e,list)).sort(byName);
  return active.map(e=>({e,former:false})).concat(former.map(e=>({e,former:true})));
}

// The pure check. input: {employeeId, cycle?, day, basic, absent?, other?, net, paidOn, note}; ctx: {emp, employees?, user?, today?, now?}.
// Resolves {ok, code, message, doc, period, cycle}. The refusal ORDER is: owner, employee, an inactive copy (only when ctx.employees,
// the list to look for an active twin in, is given), cycle, period day, the four
// amounts, gross, net, a period in the future, the paid-on date (valid / not before the period / not in the future), the note.
// No money is rounded here: a figure that is not a whole number of rupees is refused, never adjusted.
function payEarlierCheck(input,ctx){
  input=input||{};ctx=ctx||{};
  const bad=(code,message)=>({ok:false,code,message,doc:null,period:null,cycle:null});
  const user=ctx.user||_phistUser();
  if(!user||_PHIST_OWNERS.indexOf(user.u)<0&&!gvUserHasRole(user.u,'own'))return bad('forbidden','Only Afnan or Ammar can record an earlier payment.');
  const emp=ctx.emp;
  if(!emp||!emp._id)return bad('missing','Choose an employee.');
  if(_phistInactive(emp)&&Array.isArray(ctx.employees)&&_phistActiveTwin(emp,ctx.employees))
    return bad('inactive-copy',`This is an inactive copy of ${emp.name||'this person'}'s record (login ${emp.username}). Choose the person's active record instead.`);
  const today=ctx.today||_payTodayPkt();
  const now=typeof ctx.now==='number'?ctx.now:Date.now();
  // the cycle: the person's own unless one is given (a different one is a warning in the form, never a refusal here)
  let cycle;
  if(input.cycle===undefined||input.cycle===null||input.cycle==='')cycle=_payCycleOf(emp);
  else if(Object.prototype.hasOwnProperty.call(HRM_PAY_CYCLES,String(input.cycle)))cycle=String(input.cycle);
  else return bad('bad-cycle','Choose a pay cycle.');
  const period=_payPeriodOf(cycle,input.day);
  if(!period)return bad('bad-day','Choose a day inside the period that was paid.');
  const basic=_phistMoney(input.basic),absent=_phistMoney(input.absent,0),other=_phistMoney(input.other,0),net=_phistMoney(input.net);
  const named=[['Basic',basic],['Absent deduction',absent],['Other deductions',other],['Net paid',net]];
  for(const[n,v]of named){if(isNaN(v))return bad('bad-amount',`${n} must be a whole number of rupees (no decimals, not negative).`);}
  const gross=basic-absent;   // whole rupees in, whole rupees out: nothing is rounded anywhere in this function
  if(gross<0)return bad('bad-gross','The absent deduction is more than the basic.');
  const totalDeductions=other; // an earlier payment carries no advance, loan or purchasing deduction
  const expected=gross-totalDeductions;
  if(net!==expected)return bad('bad-net',expected<0
    ?'The deductions are more than the pay.'
    :`Net paid must equal Basic − Absent deduction − Other deductions (${_hrmFmtPKR(expected)}).`);
  if(period.periodStart>today)return bad('future-period',`${period.label} has not started yet.`);
  const paidOn=typeof input.paidOn==='string'?input.paidOn.trim():'';
  if(_payBadDay(paidOn))return bad('bad-paid-on','Enter the day it was paid.');
  if(paidOn<period.periodStart)return bad('paid-before-period',`It cannot be paid before the period starts (${period.periodStart}).`);
  if(paidOn>today)return bad('paid-in-future','The paid-on day is in the future.');
  const note=typeof input.note==='string'?input.note.trim():'';
  if(!note)return bad('no-note','Write a note: how and by whom it was paid.');
  if(note.length>500)return bad('note-too-long','The note is longer than 500 characters.');
  const runId=_payRunId(period),id=_paySlipId(runId,emp._id);
  const doc={
    id,
    payrollRunId:runId,
    month:period.month,
    cycle:period.cycle,
    periodStart:period.periodStart,
    periodEnd:period.periodEnd,
    periodLabel:period.label,
    employeeId:emp._id,
    employeeName:emp.name||'',
    designation:emp.designation||'',
    department:emp.department||'',
    paygrade:emp.paygrade||'',
    basicSalary:basic,
    monthlyBasic:Number(emp.basicSalary)||0,
    workingDays:null,
    presentDays:null,
    lateDays:null,
    lateAbsentEquivalent:null,
    effectiveAbsentDays:null,
    actualAbsentDays:null,
    dailyRate:null,
    absentDeduction:absent,
    grossSalary:gross,
    advanceDeduction:0,
    loanDeduction:0,
    loanVariable:false,
    purchasingDeduction:0,
    otherDeductions:other,
    totalDeductions,
    netPayable:net,
    status:'paid',
    paidVia:'outside',
    paidOn,
    paidBy:user.name||'',
    paidAt:now,
    notes:note,
    manualAdjustments:[],
    appliedLoans:[],
    appliedAdvances:[],
    applied:{at:now,by:user.u,advance:0,loan:0},
    paidExternally:true,
    recordedBy:user.u,
    recordedAt:now
  };
  return{ok:true,code:'',message:'',doc,period,cycle:period.cycle};
}

function _phistErr(code,message){const e=new Error(message);e.code=code;return e;}
const _PHIST_CODES=['forbidden','missing','inactive-copy','already-paid','draft-exists','overlap','unread','offline','bad-cycle','bad-day','bad-amount','bad-gross','bad-net',
  'future-period','bad-paid-on','paid-before-period','paid-in-future','no-note','note-too-long'];
let _phistWriting=false;

// Write one earlier payment. Resolves {ok:true, slip, message} or {ok:false, code, message}; never rejects.
// ONE transaction: the employee, the target payslip and every payslip that could overlap are READ from the server inside it
// (the page's lists are never trusted), then the payslip is set. Nothing else is written: no employee balance, loan or advance
// request, no payroll run.
async function phistRecordEarlier(input){
  input=input||{};
  const fail=(code,message)=>({ok:false,code,message});
  if(!_phistIsOwner())return fail('forbidden','Only Afnan or Ammar can record an earlier payment.');
  if(typeof navigator!=='undefined'&&navigator&&navigator.onLine===false)return fail('offline','You are offline. This needs a connection — nothing was saved.');
  if(_phistWriting)return fail('busy','Another payment is being recorded — wait a moment.');
  const empId=String(input.employeeId||'');
  const emps=(typeof allEmployees!=='undefined'&&Array.isArray(allEmployees))?allEmployees:[];
  const mem=empId?emps.find(e=>e&&e._id===empId):null;
  const pre=payEarlierCheck(input,{emp:mem,employees:emps});   // the page's copy of the list: the quick refusal
  if(!pre.ok)return pre;
  const period=pre.period,targetId=pre.doc.id;
  _phistWriting=true;
  try{
    // this person's payslips as the server has them now (an offline cached answer is refused: it could miss a payment)
    let snap;
    try{snap=await getDocs(query(collection(db,'payslips'),where('employeeId','==',empId)));}
    catch(e){return fail('unread',`Could not read this person's payslips (${(e&&e.message)||'read failed'}) — nothing was saved.`);}
    if(snap&&snap.metadata&&snap.metadata.fromCache)return fail('unread',"Could not read this person's payslips (offline?) — nothing was saved. Try again once you're connected.");
    // every payslip id to re-read INSIDE the transaction: the deterministic ones for any cycle, plus whatever the server returned
    // for this person that is this period or overlaps it (a slip written before pay cycles has a random id)
    const ids=new Set(_payOverlapSlipIds(empId,period));
    snap.docs.forEach(d=>{
      const dp=_payDocPeriod(d.data());
      if(dp&&(_paySamePeriod(dp,period)||_payOverlap(dp,period)))ids.add(d.id);
    });
    ids.delete(targetId);
    // the employee list as the server has it now (the page's list is never trusted for "is there an active record for this
    // login?"): the chosen record's twins are re-read INSIDE the transaction below. An offline cached answer is refused.
    let eSnapAll;
    try{eSnapAll=await getDocs(collection(db,'employees'));}
    catch(e){return fail('unread',`Could not read the employee list (${(e&&e.message)||'read failed'}) — nothing was saved.`);}
    if(eSnapAll&&eSnapAll.metadata&&eSnapAll.metadata.fromCache)return fail('unread',"Could not read the employee list (offline?) — nothing was saved. Try again once you're connected.");
    const freshList=eSnapAll.docs.map(d=>({...d.data(),_id:d.id}));
    const freshMe=freshList.find(e=>e._id===empId)||mem;
    const twinIds=freshList.filter(e=>e._id!==empId&&_phistUname(freshMe)&&_phistUname(e)===_phistUname(freshMe)).map(e=>e._id);
    const done=await runTransaction(hdb,async tx=>{
      // ── every read first ──
      const eSnap=await tx.get(doc(db,'employees',empId));
      if(!eSnap.exists())throw _phistErr('missing','This employee no longer exists. Reload the page.');
      const twinSnaps=[];   // the other records with this login name, re-read so "is there an ACTIVE one?" is judged on live data
      for(const id of twinIds)twinSnaps.push(await tx.get(doc(db,'employees',id)));
      const tSnap=await tx.get(doc(db,'payslips',targetId));
      const oSnaps=[];
      for(const id of ids)oSnaps.push(await tx.get(doc(db,'payslips',id)));
      // ── decide ──
      // the document is built from the employee as the server has it now; an inactive copy of someone who has an active record
      // is refused here too (the dialog and the page's list are not what stops it)
      const liveEmp={...eSnap.data(),_id:empId};
      const chk=payEarlierCheck(input,{emp:liveEmp,employees:twinSnaps.filter(x=>x.exists()).map(x=>({...x.data(),_id:x.id})).concat([liveEmp])});
      if(!chk.ok)throw _phistErr(chk.code,chk.message);
      const label=period.label;
      const same=d=>d.status==='paid'
        ?_phistErr('already-paid',`${d.employeeName||'This employee'} already has a paid payslip for ${label}.`)
        :_phistErr('draft-exists','This period already has a draft payslip — open it on the Due tab and approve and pay it there (or ask for the draft to be removed first).');
      if(tSnap.exists())throw same(tSnap.data());
      const live=oSnaps.filter(x=>x.exists()).map(x=>({...x.data(),_id:x.id})).filter(d=>d.employeeId===empId);
      for(const d of live){const dp=_payDocPeriod(d);if(dp&&_paySamePeriod(dp,period))throw same(d);}
      for(const d of live){
        const dp=_payDocPeriod(d);
        if(d.status==='paid'&&dp&&_payOverlap(dp,period))
          throw _phistErr('overlap',`${d.employeeName||'This employee'} already has a paid payslip for ${dp.label}, which overlaps ${label}.`);
      }
      tx.set(doc(db,'payslips',targetId),chk.doc);
      return chk;
    });
    const slip={...done.doc,_id:done.doc.id};
    if(typeof allPayslips!=='undefined'&&Array.isArray(allPayslips)){
      const i=allPayslips.findIndex(x=>x&&x._id===slip._id);
      if(i>=0)allPayslips[i]=slip;else allPayslips.push(slip);
    }
    if(typeof logActivity==='function'){
      try{await logActivity('Earlier payment recorded as paid',`${done.period.label}, net ${_hrmFmtPKR(done.doc.netPayable)}`);}catch(_){}
    }
    return{ok:true,slip,message:`Recorded: ${done.period.label} paid outside the app.`};
  }catch(e){
    if(e&&_PHIST_CODES.indexOf(e.code)>=0)return fail(e.code,e.message);
    const m=String((e&&e.message)||'');
    if(/permission/i.test(m))return fail('permission','The database refused the write (permission). Only the owners can record an earlier payment — nothing was saved.');
    return fail('failed',`Could not save (${m||'unknown error'}) — nothing was recorded.`);
  }finally{_phistWriting=false;}
}

// ── the dialog ────────────────────────────────────────────────────────────────
function _phistCloseEarlier(){
  const back=document.getElementById('phist-earlier-back');
  if(back&&typeof back.remove==='function')back.remove();
  else if(back&&back.parentNode)back.parentNode.removeChild(back);
}
function _phistField(label,control,hint){
  const kids=[_phistEl('label',{text:label}),control];
  if(hint)kids.push(_phistEl('div',{className:'phist-hint',text:hint}));
  return _phistEl('div',{className:'field'},kids);
}
function payRecordEarlierPayment(){
  if(!_phistIsOwner())return _phistToast('Only Afnan or Ammar can record an earlier payment.',true);
  const emps=(typeof allEmployees!=='undefined'&&Array.isArray(allEmployees))?allEmployees.slice():[];
  if(!emps.length||(typeof hrmDataLoaded!=='undefined'&&!hrmDataLoaded))return _phistToast('The employee list has not loaded. Reload the page and try again.',true);
  _phistCloseEarlier();
  const f={};
  const empSel=_phistEl('select',{className:'phist-in'});
  empSel.appendChild(_phistOpt('','Choose an employee…',true));
  // active records first; an inactive record only when nobody active shares its login name (see _phistEarlierPeople)
  const offered=_phistEarlierPeople(emps);
  offered.forEach(p=>empSel.appendChild(_phistOpt(p.e._id,`${p.e.name||'(no name)'} (${p.e.username||'—'})${p.former?' — former employee':''}`,false)));
  empSel.value='';
  const cycSel=_phistEl('select',{className:'phist-in'});
  Object.keys(HRM_PAY_CYCLES).forEach(k=>cycSel.appendChild(_phistOpt(k,HRM_PAY_CYCLES[k].label,k==='monthly')));
  cycSel.value='monthly';
  const dayIn=_phistEl('input',{className:'phist-in',type:'date',value:''});
  const basicIn=_phistEl('input',{className:'phist-in',type:'text',value:''});
  const absentIn=_phistEl('input',{className:'phist-in',type:'text',value:'0'});
  const otherIn=_phistEl('input',{className:'phist-in',type:'text',value:'0'});
  const netIn=_phistEl('input',{className:'phist-in',type:'text',value:''});
  const paidIn=_phistEl('input',{className:'phist-in',type:'date',value:''});
  const noteIn=_phistEl('textarea',{className:'phist-in',rows:3,value:''});
  [['emp',empSel],['cycle',cycSel],['day',dayIn],['basic',basicIn],['absent',absentIn],['other',otherIn],['net',netIn],['paidOn',paidIn],['note',noteIn]].forEach(p=>{f[p[0]]=p[1];});
  const periodLine=_phistEl('div',{className:'phist-period-line',text:'Pick a day to see the period.'});
  const cycleWarn=_phistEl('div',{className:'phist-warn',text:''});
  const netHint=_phistEl('div',{className:'phist-hint',text:''});
  const errBox=_phistEl('div',{className:'phist-error',text:''});
  errBox.setAttribute('role','alert');errBox.style.display='none';
  let basicTouched=false,lastEmp='';
  const val=()=>({employeeId:f.emp.value,cycle:f.cycle.value,day:f.day.value,basic:f.basic.value,absent:f.absent.value,other:f.other.value,net:f.net.value,paidOn:f.paidOn.value,note:f.note.value});
  const empOf=()=>{const p=offered.find(q=>q.e._id===f.emp.value);return p?p.e:null;};
  const refresh=()=>{
    const e=empOf();
    if(e&&e._id!==lastEmp){ // a new person: their own cycle, and their period pay as a starting point
      lastEmp=e._id;f.cycle.value=_payCycleOf(e);basicTouched=false;
    }
    const per=_payPeriodOf(f.cycle.value,f.day.value);
    periodLine.textContent=per?`Period: ${per.label} (${per.periodStart} to ${per.periodEnd})`:'Pick a day to see the period.';
    cycleWarn.textContent=(e&&_payCycleOf(e)!==f.cycle.value)?`${e.name||'This person'} is on the ${HRM_PAY_CYCLES[_payCycleOf(e)].label} cycle; you chose ${HRM_PAY_CYCLES[f.cycle.value].label}. Check this is right.`:'';
    if(e&&!basicTouched)f.basic.value=String(_payBase(e.basicSalary||0,f.cycle.value));
    const b=_phistMoney(f.basic.value),a=_phistMoney(f.absent.value,0),o=_phistMoney(f.other.value,0);
    netHint.textContent=(isNaN(b)||isNaN(a)||isNaN(o))?'':`Basic − Absent − Other = ${_hrmFmtPKR(b-a-o)}`;
  };
  const showErr=m=>{errBox.textContent=m||'';errBox.style.display=m?'block':'none';};
  [empSel,cycSel,dayIn,absentIn,otherIn,netIn,paidIn,noteIn].forEach(c=>{c.addEventListener('change',refresh);c.addEventListener('input',refresh);});
  basicIn.addEventListener('input',()=>{basicTouched=true;refresh();});
  basicIn.addEventListener('change',()=>{basicTouched=true;refresh();});
  const save=_phistEl('button',{className:'btn-primary phist-save',text:'Record as paid'});
  save.setAttribute('type','button');
  const cancel=_phistEl('button',{className:'btn-outline',text:'Cancel',on:{click:_phistCloseEarlier}});
  cancel.setAttribute('type','button');
  save.addEventListener('click',async()=>{
    if(save.disabled)return;
    showErr('');
    const input=val();
    const e=empOf();
    const chk=payEarlierCheck(input,{emp:e,employees:emps});
    if(!chk.ok){showErr(chk.message);return;}
    const ask=[`Record ${e.name||'this person'}'s ${chk.period.label} pay as PAID OUTSIDE THE APP?`,'',
      `Net ${_hrmFmtPKR(chk.doc.netPayable)}, paid on ${chk.doc.paidOn}.`,'',
      'This creates a paid payslip. It does not move any advance, loan or other balance, and it cannot be edited afterwards.'];
    if(typeof confirm==='function'&&!confirm(ask.join('\n')))return;
    save.disabled=true;save.textContent='Saving…';
    const res=await phistRecordEarlier(input);
    save.disabled=false;save.textContent='Record as paid';
    if(!res.ok){showErr(res.message);return;}
    _phistCloseEarlier();
    _phistToast(res.message);
    if(typeof _payRerender==='function'&&typeof currentPage!=='undefined'&&currentPage==='hrm-payroll')_payRerender();
    else if(_phistHost)phistRender(_phistHost);
  });
  const grid=_phistEl('div',{className:'hrm-grid-2'},[
    _phistField('Employee *',empSel),
    _phistField('Pay cycle *',cycSel),
    _phistField('A day inside the period *',dayIn),
    _phistField('Basic (that period\'s pay) *',basicIn),
    _phistField('Absent deduction',absentIn),
    _phistField('Other deductions',otherIn),
    _phistField('Net paid *',netIn),
    _phistField('Paid on *',paidIn)
  ]);
  const back=_phistEl('div',{className:'hrm-modal-back phist-modal-back'});
  back.setAttribute('id','phist-earlier-back');
  const modal=_phistEl('div',{className:'hrm-modal phist-modal'},[
    _phistEl('h3',{text:'Record an earlier payment'}),
    _phistEl('div',{className:'sub',text:'For a period that was already paid outside the app. It is saved as a paid payslip dated when it happened. No balance, loan or advance is changed.'}),
    periodLine,cycleWarn,grid,netHint,
    _phistField('Note * (how and by whom it was paid)',noteIn),
    errBox,
    _phistEl('div',{className:'phist-actions'},[cancel,save])
  ]);
  back.appendChild(modal);
  back.addEventListener('click',ev=>{if(ev&&ev.target===back)_phistCloseEarlier();});
  document.body.appendChild(back);
  refresh();
}
