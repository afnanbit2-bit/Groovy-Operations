/* Groovy Operations — hrm-shifts.js (Shift timings, Phase 1)
   Shift templates by department and THE one place that decides a person's shift on a day.
   Plain classic script, NO import/export. Everything is prefixed `hshift` / `HSHIFT_` (top-level names are shared by every
   classic script), except `resolveShift`, the name the plan fixes. A guarded `module.exports` at the foot lets plain node
   tests require the pure half; in the browser it does nothing.

   Loaded right AFTER js/hrm.js. js/hrm.js calls into this file at CALL time only, behind `typeof`, and keeps a small legacy
   fallback inside `_attLateCutoffFor` so the app behaves exactly as before when this file is missing.

   What it does
     hshiftPolicy(policies)              normalise hrm_policies/main with a per-key fallback to the decided defaults (nothing has
                                         to be written for the defaults to apply)
     hshiftMatchDept(text)               which fixed department a free-text value is (trimmed, case-insensitive), or null
     hshiftResolve(emp,dateStr,policies) {start,end,graceLate,graceEarly,workDay,isHoliday,source,template}
     resolveShift(emp,dateStr)            the same, reading the loaded policies
     hshiftLateCutoff(emp,dateStr,pol)    'HH:MM' (start + late grace) or null when nobody can be late
     hshiftLateCount(policies,dateStr)    how many lates make one absent day
     hshiftUnassigned(employees,pol)      active people who fall back to the company default

   The toggle. `shiftTemplatesActive` (default false) with `shiftTemplatesFrom` (a day, blank = from the start of time). Off,
   or on a day before the from date, a shift is EXACTLY what it was before this file existed: the employee's own shiftStart,
   else defaultShiftStart; grace = lateGraceMinutes; lateCountBeforeAbsent is NOT read (3 lates = 1 day, as always). On, the
   resolution order is the employee's own shift, then the department's template, then the company default.
   Times are 24-hour 'HH:MM' strings in data and 12-hour ("9:00 am") on screen. Days are 'YYYY-MM-DD'. */

const HSHIFT_TIME_RE=/^([01]\d|2[0-3]):[0-5]\d$/;
const HSHIFT_LEGACY_LATES_PER_DAY=3;          // what 3 lates = 1 day has always been
const HSHIFT_COMPANY_START='09:00';           // = HRM_DEFAULT_POLICIES.defaultShiftStart (held equal by a test)
const HSHIFT_COMPANY_END='17:00';             // = HRM_DEFAULT_POLICIES.defaultShiftEnd
const HSHIFT_COMPANY_GRACE=30;                // = HRM_DEFAULT_POLICIES.lateGraceMinutes

// The fixed department list. Customer Support and E-Commerce share the Office template.
const HSHIFT_DEPARTMENTS=[
  {key:'cutting',label:'Cutting',template:'cutting'},
  {key:'stitching',label:'Stitching',template:'stitching'},
  {key:'quality_check',label:'Quality Check',template:'quality_check'},
  {key:'fulfilment',label:'Fulfilment',template:'fulfilment'},
  {key:'store_room',label:'Store Room',template:'store_room'},
  {key:'customer_support',label:'Customer Support',template:'office'},
  {key:'e_commerce',label:'E-Commerce',template:'office'}
];
const HSHIFT_TEMPLATE_ORDER=['cutting','stitching','quality_check','fulfilment','store_room','office'];
const HSHIFT_TEMPLATE_LABELS={cutting:'Cutting',stitching:'Stitching',quality_check:'Quality Check',fulfilment:'Fulfilment',store_room:'Store Room',office:'Office'};

function _hshiftTpl(label,start,end){
  return{label,start,end,lunchStart:'13:00',lunchMinutes:60,
    chai:[{at:'11:00',minutes:20},{at:'15:00',minutes:20}],
    workDays:[1,2,3,4,5,6],graceLate:30,graceEarly:0};
}
// The decided table (Ammar, 16 Dec 2026). Lunch 1:00 pm for an hour, chai 11:00 am and 3:00 pm for 20 minutes, Monday to
// Saturday, 30 minutes of late grace, none for leaving early. Breaks are paid and not tracked.
const HSHIFT_DEFAULT_TEMPLATES={
  cutting:_hshiftTpl('Cutting','09:00','19:00'),
  stitching:_hshiftTpl('Stitching','09:00','19:00'),
  quality_check:_hshiftTpl('Quality Check','10:00','19:00'),
  fulfilment:_hshiftTpl('Fulfilment','10:00','19:00'),
  store_room:_hshiftTpl('Store Room','10:00','19:00'),
  office:_hshiftTpl('Office','09:00','17:00')
};

function _hshiftClone(x){return JSON.parse(JSON.stringify(x));}
function _hshiftIsDay(s){
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
  const d=new Date(s+'T00:00:00Z');
  return !isNaN(d.getTime())&&d.toISOString().slice(0,10)===s;
}
function _hshiftDow(s){return _hshiftIsDay(s)?new Date(s+'T00:00:00Z').getUTCDay():-1;}   // 0=Sunday; -1 = not a day
function _hshiftTimeOk(t){return typeof t==='string'&&HSHIFT_TIME_RE.test(t);}
function _hshiftIntIn(n,lo,hi){return typeof n==='number'&&isFinite(n)&&Math.floor(n)===n&&n>=lo&&n<=hi;}
function _hshiftMin(t){const p=t.split(':');return Number(p[0])*60+Number(p[1]);}

// "13:05" -> "1:05 pm". Anything that is not an HH:MM time comes back unchanged.
function hshiftTime12(t){
  if(!_hshiftTimeOk(t))return t==null?'':String(t);
  const h=Number(t.slice(0,2)),m=t.slice(3);
  const h12=h%12===0?12:h%12;
  return h12+':'+m+' '+(h>=12?'pm':'am');
}

// One template, field by field: a field that is missing or not valid falls back to its decided default.
function _hshiftNormTpl(raw,def,invalid,key){
  const r=raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{};
  const out=_hshiftClone(def);
  const bad=f=>{if(r[f]!==undefined&&invalid)invalid.push(key+'.'+f);};
  ['start','end','lunchStart'].forEach(f=>{if(r[f]!==undefined){if(_hshiftTimeOk(r[f]))out[f]=r[f];else bad(f);}});
  if(r.lunchMinutes!==undefined){if(_hshiftIntIn(r.lunchMinutes,0,240))out.lunchMinutes=r.lunchMinutes;else bad('lunchMinutes');}
  ['graceLate','graceEarly'].forEach(f=>{if(r[f]!==undefined){if(_hshiftIntIn(r[f],0,240))out[f]=r[f];else bad(f);}});
  if(r.workDays!==undefined){
    const w=Array.isArray(r.workDays)?r.workDays:null;
    if(w&&w.length&&w.every(d=>_hshiftIntIn(d,0,6))&&new Set(w).size===w.length)out.workDays=w.slice().sort((a,b)=>a-b);else bad('workDays');
  }
  if(r.chai!==undefined){
    const c=Array.isArray(r.chai)?r.chai:null;
    if(c&&c.length<=2&&c.every(x=>x&&_hshiftTimeOk(x.at)&&_hshiftIntIn(x.minutes,0,120)))out.chai=c.map(x=>({at:x.at,minutes:x.minutes}));else bad('chai');
  }
  // a template whose end is not after its start would be a shift that never ends: back to the decided times
  if(_hshiftMin(out.end)<=_hshiftMin(out.start)){
    if(invalid)invalid.push(key+'.end');
    out.start=def.start;out.end=def.end;
  }
  return out;
}

function hshiftPolicy(policies){
  const p=policies&&typeof policies==='object'?policies:{};
  const invalid=[];
  const rawT=p.shiftTemplates&&typeof p.shiftTemplates==='object'&&!Array.isArray(p.shiftTemplates)?p.shiftTemplates:{};
  const templates={};
  HSHIFT_TEMPLATE_ORDER.forEach(k=>{templates[k]=_hshiftNormTpl(rawT[k],HSHIFT_DEFAULT_TEMPLATES[k],invalid,k);});
  const from=p.shiftTemplatesFrom;
  let lates=Number(p.lateCountBeforeAbsent);
  if(!(isFinite(lates)&&Math.floor(lates)===lates&&lates>=1&&lates<=31)){
    if(p.lateCountBeforeAbsent!==undefined&&p.lateCountBeforeAbsent!=='')invalid.push('lateCountBeforeAbsent');
    lates=HSHIFT_LEGACY_LATES_PER_DAY;
  }
  return{
    active:p.shiftTemplatesActive===true,
    from:_hshiftIsDay(from)?from:'',
    templates,
    lateCountBeforeAbsent:lates,
    invalid,
    // the pre-templates values, read EXACTLY as the old code read them (a bad format means nobody is ever late)
    rawDefaultStart:p.defaultShiftStart||HSHIFT_COMPANY_START,
    rawDefaultEnd:p.defaultShiftEnd||HSHIFT_COMPANY_END,
    graceLate:Math.max(0,Number(p.lateGraceMinutes!=null?p.lateGraceMinutes:HSHIFT_COMPANY_GRACE)||0),
    lateCutoffActive:p.lateCutoffActive!==false
  };
}

// Are templates in force on this day? Off, or a day before the from date, or a from date with no day to compare = no.
function hshiftActiveOn(pol,dateStr){
  if(!pol||!pol.active)return false;
  if(!pol.from)return true;
  return _hshiftIsDay(dateStr)&&dateStr>=pol.from;
}

function _hshiftNormText(s){return String(s==null?'':s).trim().replace(/\s+/g,' ').toLowerCase();}
function hshiftMatchDept(text){
  const t=_hshiftNormText(text);
  if(!t)return null;
  for(let i=0;i<HSHIFT_DEPARTMENTS.length;i++)if(_hshiftNormText(HSHIFT_DEPARTMENTS[i].label)===t)return HSHIFT_DEPARTMENTS[i];
  return null;
}

/* The shift of `emp` on `dateStr`. `policies` may be raw hrm_policies/main or an already normalised policy.
   Returns {start,end,graceLate,graceEarly,workDay,isHoliday,source,template}. start/end are 'HH:MM' (off, the old rule: whatever
   was stored, trimmed, and an invalid format later means no cutoff). source: 'employee' when the person's own start or end is used,
   else 'department' when a template supplied a value, else 'default'. */
function hshiftResolve(emp,dateStr,policies){
  const pol=policies&&policies.templates&&policies.rawDefaultStart!==undefined?policies:hshiftPolicy(policies);
  const e=emp||{};
  const dow=_hshiftDow(dateStr);
  if(!hshiftActiveOn(pol,dateStr)){
    const ownStart=String(e.shiftStart||'').trim(),ownEnd=String(e.shiftEnd||'').trim();
    return{
      start:String(e.shiftStart||pol.rawDefaultStart).trim(),
      end:String(e.shiftEnd||pol.rawDefaultEnd).trim(),
      graceLate:pol.graceLate,graceEarly:0,
      workDay:dow!==0,isHoliday:false,
      source:(ownStart||ownEnd)?'employee':'default',
      template:null
    };
  }
  const dept=hshiftMatchDept(e.department);
  const tpl=dept?pol.templates[dept.template]:null;
  const ownStart=String(e.shiftStart||'').trim(),ownEnd=String(e.shiftEnd||'').trim();
  const useOwnStart=_hshiftTimeOk(ownStart),useOwnEnd=_hshiftTimeOk(ownEnd);
  let start,end,from='default';
  if(useOwnStart){start=ownStart;from='employee';}
  else if(tpl){start=tpl.start;from='department';}
  else start=String(pol.rawDefaultStart).trim();
  let endFrom='default';
  if(useOwnEnd){end=ownEnd;endFrom='employee';}
  else if(tpl){end=tpl.end;endFrom='department';}
  else end=String(pol.rawDefaultEnd).trim();
  const source=(from==='employee'||endFrom==='employee')?'employee':((from==='department'||endFrom==='department')?'department':'default');
  const workDays=tpl?tpl.workDays:[1,2,3,4,5,6];
  return{
    start,end,
    graceLate:tpl?tpl.graceLate:pol.graceLate,
    graceEarly:tpl?tpl.graceEarly:0,
    workDay:dow>=0?workDays.indexOf(dow)>=0:true,
    isHoliday:false,                       // Phase 4 adds the holiday list
    source,
    template:dept?dept.template:null
  };
}

function _hshiftLoadedPolicies(){
  return typeof hrmPolicies!=='undefined'&&hrmPolicies?hrmPolicies:(typeof HRM_DEFAULT_POLICIES!=='undefined'?HRM_DEFAULT_POLICIES:null);
}
function resolveShift(emp,dateStr){return hshiftResolve(emp,dateStr,_hshiftLoadedPolicies());}

/* 'HH:MM' after which a first IN is late, or null when nobody can be late (the lateCutoffActive switch is off, or the start is not
   an HH:MM time). Same arithmetic as the old _attLateCutoffFor, including its wrap past midnight. */
function hshiftLateCutoff(emp,dateStr,policies){
  const pol=policies&&policies.templates&&policies.rawDefaultStart!==undefined?policies:hshiftPolicy(policies);
  if(!pol.lateCutoffActive)return null;
  const sh=hshiftResolve(emp,dateStr,pol);
  const start=sh.start;
  if(!/^\d{2}:\d{2}$/.test(start))return null;
  const grace=sh.graceLate;
  if(!grace)return start;
  const parts=start.split(':').map(Number);
  const total=parts[0]*60+parts[1]+grace;
  return String(Math.floor(total/60)%24).padStart(2,'0')+':'+String(total%60).padStart(2,'0');
}

// How many lates make one absent day. The policy value is read only once templates are in force; before that it is 3, as always.
function hshiftLateCount(policies,dateStr){
  const pol=policies&&policies.templates&&policies.rawDefaultStart!==undefined?policies:hshiftPolicy(policies);
  return hshiftActiveOn(pol,dateStr)?pol.lateCountBeforeAbsent:HSHIFT_LEGACY_LATES_PER_DAY;
}

/* Active people who fall back to the company default: no shift of their own and a department that is empty or not on the list.
   Returns [{id,name,department,reason}] sorted by name. A person with their own shift is assigned. */
function hshiftUnassigned(employees,policies){
  const out=[];
  (employees||[]).forEach(e=>{
    if(!e||e.status==='inactive')return;
    if(String(e.shiftStart||'').trim()||String(e.shiftEnd||'').trim())return;
    if(hshiftMatchDept(e.department))return;
    const dep=String(e.department==null?'':e.department).trim();
    out.push({id:e._id||e.id||'',name:e.name||'',department:dep,reason:dep?'Department "'+dep+'" is not on the list':'No department'});
  });
  out.sort((a,b)=>String(a.name).localeCompare(String(b.name)));
  return out;
}

/* A save is strict where the read is forgiving: every field must be valid or the whole save is refused with the reason.
   `input` is {templateKey:{start,end,lunchStart,lunchMinutes,chai,workDays,graceLate,graceEarly}}. Returns {ok,value,errors}. */
function hshiftValidateTemplates(input){
  const errors=[];
  const out={};
  HSHIFT_TEMPLATE_ORDER.forEach(k=>{
    const r=input&&input[k];
    const L=HSHIFT_TEMPLATE_LABELS[k];
    if(!r||typeof r!=='object'){errors.push(L+': missing.');return;}
    const bad0=errors.length;
    ['start','end','lunchStart'].forEach(f=>{if(!_hshiftTimeOk(r[f]))errors.push(L+': '+({start:'start',end:'end',lunchStart:'lunch start'}[f])+' needs a time.');});
    if(!_hshiftIntIn(r.lunchMinutes,0,240))errors.push(L+': lunch minutes must be a whole number from 0 to 240.');
    if(!_hshiftIntIn(r.graceLate,0,240))errors.push(L+': late grace must be a whole number of minutes from 0 to 240.');
    if(!_hshiftIntIn(r.graceEarly,0,240))errors.push(L+': early-leave grace must be a whole number of minutes from 0 to 240.');
    if(!(Array.isArray(r.workDays)&&r.workDays.length&&r.workDays.every(d=>_hshiftIntIn(d,0,6))&&new Set(r.workDays).size===r.workDays.length))errors.push(L+': tick at least one work day.');
    if(!(Array.isArray(r.chai)&&r.chai.length<=2&&r.chai.every(c=>c&&_hshiftTimeOk(c.at)&&_hshiftIntIn(c.minutes,0,120))))errors.push(L+': each chai break needs a time and minutes from 0 to 120.');
    if(errors.length===bad0&&_hshiftMin(r.end)<=_hshiftMin(r.start))errors.push(L+': the shift must end after it starts.');
    if(errors.length===bad0)out[k]={label:L,start:r.start,end:r.end,lunchStart:r.lunchStart,lunchMinutes:r.lunchMinutes,
      chai:r.chai.map(c=>({at:c.at,minutes:c.minutes})),workDays:r.workDays.slice().sort((a,b)=>a-b),graceLate:r.graceLate,graceEarly:r.graceEarly};
  });
  return errors.length?{ok:false,errors}:{ok:true,value:out,errors:[]};
}

/* ───────────── Policy Engine section (browser only) ───────────── */
function _hshiftEsc(s){return typeof _hrmEsc==='function'?_hrmEsc(s):String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
const HSHIFT_DAY_LABELS=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];

function hshiftSectionHTML(){
  const pol=hshiftPolicy(_hshiftLoadedPolicies());
  const canEdit=typeof _canEditPolicy==='function'?_canEditPolicy():false;
  const dis=canEdit?'':'disabled';
  const inp='style="padding:6px;border:1px solid var(--border);border-radius:6px;font-weight:600"';
  const num='style="width:70px;padding:6px;text-align:center;border:1px solid var(--border);border-radius:6px;font-weight:600"';
  const cards=HSHIFT_TEMPLATE_ORDER.map(k=>{
    const t=pol.templates[k];
    const depts=HSHIFT_DEPARTMENTS.filter(d=>d.template===k).map(d=>d.label).join(', ');
    const id=f=>`hs-${k}-${f}`;
    const cut=hshiftLateCutoff({department:depts.split(', ')[0]},'',Object.assign({},pol,{active:true,from:''}));
    const days=[1,2,3,4,5,6,0].map(d=>`<label style="display:inline-flex;align-items:center;gap:3px;margin-right:8px;font-size:13px"><input type="checkbox" id="${id('d'+d)}" ${t.workDays.indexOf(d)>=0?'checked':''} ${dis}> ${HSHIFT_DAY_LABELS[d]}</label>`).join('');
    const fld=(label,html)=>`<div style="display:flex;flex-direction:column;gap:3px;font-size:13px"><span style="color:var(--muted)">${label}</span>${html}</div>`;
    return`<div class="card" style="padding:14px;margin-bottom:10px">
      <div style="font-weight:600;font-size:15px">${_hshiftEsc(t.label)} <span style="font-weight:400;color:var(--muted);font-size:13px">&middot; ${_hshiftEsc(depts)}</span></div>
      <div style="display:flex;flex-wrap:wrap;gap:12px;margin-top:10px">
        ${fld('Start',`<input type="time" id="${id('start')}" value="${t.start}" ${dis} ${inp}>`)}
        ${fld('End',`<input type="time" id="${id('end')}" value="${t.end}" ${dis} ${inp}>`)}
        ${fld('Lunch at',`<input type="time" id="${id('lunchStart')}" value="${t.lunchStart}" ${dis} ${inp}>`)}
        ${fld('Lunch minutes',`<input type="number" id="${id('lunchMinutes')}" value="${t.lunchMinutes}" min="0" max="240" ${dis} ${num}>`)}
        ${fld('Chai 1 at',`<input type="time" id="${id('chai0at')}" value="${t.chai[0]?t.chai[0].at:''}" ${dis} ${inp}>`)}
        ${fld('Chai 1 minutes',`<input type="number" id="${id('chai0min')}" value="${t.chai[0]?t.chai[0].minutes:0}" min="0" max="120" ${dis} ${num}>`)}
        ${fld('Chai 2 at',`<input type="time" id="${id('chai1at')}" value="${t.chai[1]?t.chai[1].at:''}" ${dis} ${inp}>`)}
        ${fld('Chai 2 minutes',`<input type="number" id="${id('chai1min')}" value="${t.chai[1]?t.chai[1].minutes:0}" min="0" max="120" ${dis} ${num}>`)}
        ${fld('Late grace (min)',`<input type="number" id="${id('graceLate')}" value="${t.graceLate}" min="0" max="240" ${dis} ${num}>`)}
        ${fld('Early-leave grace (min)',`<input type="number" id="${id('graceEarly')}" value="${t.graceEarly}" min="0" max="240" ${dis} ${num}>`)}
      </div>
      <div style="margin-top:10px;font-size:13px"><span style="color:var(--muted)">Work days:</span> ${days}</div>
      <div style="margin-top:6px;font-size:13px;color:var(--muted)">Currently ${hshiftTime12(t.start)} to ${hshiftTime12(t.end)}.${cut?` Late after ${hshiftTime12(cut)}.`:''}</div>
    </div>`;
  }).join('');
  const un=hshiftUnassigned(typeof allEmployees!=='undefined'?allEmployees:[],pol);
  const shown=un.slice(0,60);
  const unCard=`<div class="card" style="padding:14px;margin-bottom:10px">
    <div style="font-weight:600;font-size:15px">No shift assigned (${un.length})</div>
    <div style="font-size:13px;color:var(--muted);margin-top:2px">Active people with no shift of their own and no department from the list. They use the company default of ${_hshiftEsc(hshiftTime12(String(pol.rawDefaultStart).trim()))} to ${_hshiftEsc(hshiftTime12(String(pol.rawDefaultEnd).trim()))}. Pick a department on the employee's page to fix it.</div>
    ${un.length?`<div style="margin-top:8px;font-size:14px">${shown.map(u=>`<div style="padding:4px 0;border-bottom:1px solid var(--border)">${_hshiftEsc(u.name)} <span style="color:var(--muted);font-size:13px">&middot; ${_hshiftEsc(u.reason)}</span></div>`).join('')}${un.length>shown.length?`<div style="padding-top:6px;color:var(--muted);font-size:13px">and ${un.length-shown.length} more</div>`:''}</div>`:'<div style="margin-top:8px;font-size:14px;color:var(--muted)">Everyone has a shift.</div>'}
  </div>`;
  const status=pol.active
    ?`Shift templates are ON${pol.from?` from ${_hshiftEsc(pol.from)}`:''}.`
    :'Shift templates are OFF. Late is judged from the default shift and each person\'s own shift, as before.';
  return`<div style="margin:18px 0 8px;font-weight:700;font-size:16px">Shift timings by department</div>
  <div style="font-size:13px;color:var(--muted);margin-bottom:10px">${status} Switch them on with "Shift Templates Active" above. Breaks are paid and not tracked. Sunday is off.</div>
  ${cards}
  ${canEdit?`<div style="margin-bottom:10px"><button class="btn-outline" style="font-size:13px;padding:6px 12px" onclick="window.hshiftSaveTemplates()">Save shift timings</button></div>`:''}
  ${unCard}`;
}

function _hshiftReadForm(){
  const g=id=>{const el=document.getElementById(id);return el?el.value:'';};
  const out={};
  HSHIFT_TEMPLATE_ORDER.forEach(k=>{
    const id=f=>`hs-${k}-${f}`;
    const n=f=>{const s=String(g(id(f))).trim();return s===''?NaN:Number(s);};
    const days=[];
    for(let d=0;d<=6;d++){const el=document.getElementById(id('d'+d));if(el&&el.checked)days.push(d);}
    const chai=[];
    [0,1].forEach(i=>{const at=g(id('chai'+i+'at'));if(at)chai.push({at,minutes:n('chai'+i+'min')});});
    out[k]={start:g(id('start')),end:g(id('end')),lunchStart:g(id('lunchStart')),lunchMinutes:n('lunchMinutes'),chai,workDays:days,graceLate:n('graceLate'),graceEarly:n('graceEarly')};
  });
  return out;
}

if(typeof window!=='undefined'){
  window.hshiftSaveTemplates=async function(){
    if(typeof _canEditPolicy!=='function'||!_canEditPolicy())return showToast('Owners only.',true);
    const parsed=hshiftValidateTemplates(_hshiftReadForm());
    if(!parsed.ok)return showToast(parsed.errors[0],true);
    const oldV=hshiftPolicy(_hshiftLoadedPolicies()).templates;
    const newV=parsed.value;
    const label=t=>t.label;
    const strip=o=>{const r={};Object.keys(o).forEach(k=>{const t=Object.assign({},o[k]);delete t.label;r[k]=t;});return r;};
    const oldStore=strip(oldV),newStore=strip(newV);
    if(JSON.stringify(oldStore)===JSON.stringify(newStore))return showToast('No change.');
    const changed=HSHIFT_TEMPLATE_ORDER.filter(k=>JSON.stringify(oldStore[k])!==JSON.stringify(newStore[k]));
    const reason=prompt(`Change shift timings for ${changed.map(k=>HSHIFT_TEMPLATE_LABELS[k]).join(', ')}?\n\nThis will notify all employees. Reason:`,'');
    if(!reason||!reason.trim())return;
    try{
      const summary='Shift timings changed: '+changed.map(k=>`${HSHIFT_TEMPLATE_LABELS[k]} ${hshiftTime12(newStore[k].start)} to ${hshiftTime12(newStore[k].end)}`).join('; ');
      await _persistPolicyChange('shiftTemplates',oldStore,newStore,reason.trim(),{summary});
      showToast('Shift timings saved');
      if(typeof currentPage!=='undefined'&&currentPage==='hrm-policy'){const m=document.getElementById('main-content');if(m)m.innerHTML=renderPolicyEnginePage();}
    }catch(e){showToast('Save failed: '+e.message,true);}
  };
}

// The department dropdown on the employee form. The stored value is always offered: a value that is not on the list (or matches only
// by case) never gets blanked by saving the form.
function hshiftDeptSelectHTML(stored,id,esc){
  const e=esc||_hshiftEsc;
  const cur=String(stored==null?'':stored).trim();
  const match=hshiftMatchDept(cur);
  const opts=['<option value="">Not set</option>'];
  HSHIFT_DEPARTMENTS.forEach(d=>opts.push(`<option value="${e(d.label)}" ${match&&match.key===d.key?'selected':''}>${e(d.label)}</option>`));
  if(cur&&!match)opts.push(`<option value="${e(cur)}" selected>${e(cur)} (as typed)</option>`);
  return`<select id="${id}">${opts.join('')}</select>`;
}

if(typeof module!=='undefined'&&module.exports){
  module.exports={HSHIFT_DEPARTMENTS,HSHIFT_TEMPLATE_ORDER,HSHIFT_DEFAULT_TEMPLATES,HSHIFT_COMPANY_START,HSHIFT_COMPANY_END,HSHIFT_COMPANY_GRACE,
    hshiftPolicy,hshiftActiveOn,hshiftMatchDept,hshiftResolve,resolveShift,hshiftLateCutoff,hshiftLateCount,hshiftUnassigned,
    hshiftValidateTemplates,hshiftTime12,hshiftSectionHTML,hshiftDeptSelectHTML};
}
