/* Groovy Operations — payroll-policy.js (Phase C, C1)
   The policy decisions of payroll as PURE functions: the grade bands, which grade a person is in, the regrade plan, the
   loan limits and installment, who is eligible for a loan, the suggested installment for a legacy loan, the order in which a
   short pay is shared out (and what carries to the next payslip) and the staff discount ladder.
   Plain classic script, NO import/export, no DOM, no database, no session and no clock: every input is an argument (the
   callers pass `today`, a 'YYYY-MM-DD' Pakistan day). Everything is prefixed `ppol` (top-level names are shared by every
   classic script). A guarded `module.exports` at the foot lets plain node tests require it; in the browser it does nothing.

   Loaded right AFTER js/payroll-core.js. At CALL time (never while loading) it uses these helpers when they exist and has a
   private fallback that gives the same answer when they do not (so the file also runs on its own):
   _payProrate, _payCycleOf (hrm.js), pcoreLoanIsLegacy / PCORE_LOAN_CALC_FIELDS (payroll-core.js).

   Money is whole rupees; every function says where it rounds (always once, per line). Days are 'YYYY-MM-DD' strings.

   "basis" is always the KIND string 'salary' | 'reference' | 'stored' (the value an employee's `paygradeBasis` holds);
   ppolGradeBasis is the one function that returns {kind,amount}.

   Public API (the names and argument orders are fixed; other files code against them):
     PPOL_DEFAULTS                                   the decided policy (deep frozen)
     ppolPolicy(policies)                            normalise hrm_policies/main (or an already normalised policy) ->
                                                     {normalised,bands,bandsInvalid,loanTable,loanRules,deductionOrder,
                                                      discountLadder,deductionCapOn,deductionCapPct,invalidKeys,raw}
     ppolValidate(key,value)                         {ok,value,error} for the save path (refuses instead of falling back)
     ppolBandsHash(bands)                            stable text of the band maxes
     ppolBandsFromMaxes(maxes,oldPaygrades)          {ok,paygrades,error}: new `paygrades` from the four editable maxes
     ppolGradeBasis(emp)                             {kind,amount}
     ppolSimplePieceBasis(paidSlips)                 {amount|null,slips,slipIds}: monthly average of the last 3 to 6 paid simple-piece slips
     ppolWithSimplePiece(emp,slips)                  a copy of a simple-piece person with that figure attached (others returned as is)
     ppolGradeFor(amount,pol)                        'P1'..'P5' or ''
     ppolTargetGrade(emp,pol[,slips])                {grade,basis,changes}   slips: optional, only for a simple-piece person
     ppolGradeEffects(emp,from,to,polOld,polNew,loans)  what a grade move does to the loan limit, cap and discount
     ppolRegradePlan(emps,pol,opts)                  {rows,unchanged,skipped,signature}   opts: {loans,polOld}
     ppolLoanLimits(emp,pol)                         {grade,basis,basisAmount,maxAmount,maxMonths,cap,minServiceMonths,ok,why,...}
     ppolLoanPlan(emp,amount,months,pol,ctx)         the loan screen's figures, problems and eligibility reasons
     ppolLoanSuggestLegacy(loan,emp,pol)             {installment,months,cap,overCap,why}
     ppolIsLegacy(loan)                              = pcoreLoanIsLegacy
     ppolAllocate(available,items,order)             {advance,loan,purchases,left} each {due,taken,short}
     ppolCapLimit(gross,pol)                         {on,pct,limit}: the most advance+loan+purchases may take (floor(gross x pct / 100))
     ppolCarryIn(paidSlips,period)                   {loan,purchases,fromSlipId}
     ppolDiscountFor(grade,pol)                      whole percent or null
     ppolDiscountPrice(listPrice,pct)                {discount,final} or null
     ppolServiceMonths(join,today)                   whole calendar months of service, or null
     ppolAddMonths(day,n)                            the day n calendar months later (clamped to the month's last day)
*/

// ── the decided policy ──────────────────────────────────────────────────────────────────────────────────────────────────
function _ppolDeepFreeze(o){
  if(o&&typeof o==='object'&&!Object.isFrozen(o)){Object.freeze(o);Object.keys(o).forEach(k=>_ppolDeepFreeze(o[k]));}
  return o;
}
const _PPOL_GRADES=['P1','P2','P3','P4','P5'];
const _PPOL_ORDER_KEYS=['advance','loan','purchases'];
/* The defaults: the grade bands of hrm.js's default policy (P1 up to 35,000 ... P4 up to 100,000, P5 above), the loan table
   P1 1.0x/6/20%/6m · P2 1.5x/9/20%/6m · P3 2.0x/12/20%/6m · P4 3.0x/12/25%/12m · P5 3.0x/12/25%/none, one active loan, a
   30-day wait, zero interest, the order advance -> loan -> purchases, and the discount ladder 10/15/20/25/25. */
const PPOL_DEFAULTS=_ppolDeepFreeze({
  paygrades:{
    P1:{label:'P1',salaryMin:0,salaryMax:35000,incrementPercent:8,active:false},
    P2:{label:'P2',salaryMin:35001,salaryMax:50000,incrementPercent:10,active:false},
    P3:{label:'P3',salaryMin:50001,salaryMax:70000,incrementPercent:12,active:false},
    P4:{label:'P4',salaryMin:70001,salaryMax:100000,incrementPercent:15,active:false},
    P5:{label:'P5',salaryMin:100001,salaryMax:999999,incrementPercent:20,active:false}
  },
  loanTable:{
    P1:{maxMultiple:1.0,maxMonths:6,maxInstallmentPct:20,minServiceMonths:6},
    P2:{maxMultiple:1.5,maxMonths:9,maxInstallmentPct:20,minServiceMonths:6},
    P3:{maxMultiple:2.0,maxMonths:12,maxInstallmentPct:20,minServiceMonths:6},
    P4:{maxMultiple:3.0,maxMonths:12,maxInstallmentPct:25,minServiceMonths:12},
    P5:{maxMultiple:3.0,maxMonths:12,maxInstallmentPct:25,minServiceMonths:0}
  },
  loanRules:{oneActive:true,coolOffDays:30,interestPct:0},
  deductionOrder:['advance','loan','purchases'],
  discountLadder:{P1:10,P2:15,P3:20,P4:25,P5:25},
  deductionCapOn:true,
  deductionCapPct:50
});
function _ppolClone(o){return JSON.parse(JSON.stringify(o));}
const _PPOL_BAND_MAX_SANE=1000000000;   // a band edge above this is a typo, not a salary

// ── small number helpers ────────────────────────────────────────────────────────────────────────────────────────────────
// A whole number in [min,max] from a number or a digits-only string; anything else (text, a fraction, NaN, out of range) = null.
function _ppolInt(v,min,max){
  let n=v;
  if(typeof v==='string'&&/^\s*\d+\s*$/.test(v))n=Number(v);
  if(typeof n!=='number'||!isFinite(n)||Math.floor(n)!==n||n<min||n>max)return null;
  return n;
}
// A number in [min,max] in steps of 0.1 (number, or a string like '1.5'); returned as a number with at most one decimal.
function _ppolStep1(v,min,max){
  let n=v;
  if(typeof v==='string'&&/^\s*\d+(\.\d+)?\s*$/.test(v))n=Number(v);
  if(typeof n!=='number'||!isFinite(n)||n<min||n>max)return null;
  const t=Math.round(n*10);
  if(Math.abs(n*10-t)>1e-9)return null;
  return t/10;
}
function _ppolCeilDiv(a,b){ // ceil(a/b) for whole a>=0, b>=1 without trusting one float division
  let q=Math.floor(a/b);
  if(q*b<a)q++;
  return q;
}
function _ppolFmt(n){return String(Math.round(Number(n)||0)).replace(/\B(?=(\d{3})+(?!\d))/g,',');}
function _ppolWholeMoney(v){const n=Math.round(Number(v));return isFinite(n)?n:0;}

// ── cycle and prorate: hrm.js's own helpers when they are there, the same arithmetic when they are not ─────────────────────
const _PPOL_CYCLES={monthly:{num:1,den:1},fortnightly:{num:1,den:2},weekly:{num:12,den:52}};
function _ppolCycleOf(x){
  if(typeof _payCycleOf==='function')return _payCycleOf(x);
  const raw=(x&&typeof x==='object')?x.payCycle:x;
  const k=String(raw==null?'':raw).trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(_PPOL_CYCLES,k)?k:'monthly';
}
function _ppolProrate(amount,cycle){
  if(typeof _payProrate==='function')return _payProrate(amount,cycle);
  const c=_PPOL_CYCLES[_ppolCycleOf(cycle)];
  return Math.round((Number(amount)||0)*c.num/c.den);
}

// ── days (own, pure) ────────────────────────────────────────────────────────────────────────────────────────────────────
const _PPOL_DAY_RE=/^\d{4}-\d{2}-\d{2}$/;
function _ppolDayNum(k){ // days since 1970-01-01, NaN for anything that is not a real calendar day
  if(typeof k!=='string'||!_PPOL_DAY_RE.test(k))return NaN;
  const y=Number(k.slice(0,4)),m=Number(k.slice(5,7)),d=Number(k.slice(8,10));
  const t=Date.UTC(y,m-1,d),c=new Date(t);
  if(c.getUTCFullYear()!==y||c.getUTCMonth()!==m-1||c.getUTCDate()!==d)return NaN;
  return Math.round(t/86400000);
}
function _ppolDayKey(n){return new Date(n*86400000).toISOString().slice(0,10);}
function _ppolAddDays(k,n){const v=_ppolDayNum(k);return isNaN(v)?'':_ppolDayKey(v+n);}
function _ppolMonthLast(y,m){return new Date(Date.UTC(y,m,0)).getUTCDate();} // m is 1-12
function _ppolPad(n){return(n<10?'0':'')+n;}
/* The day n calendar months after `day`; the day of the month is kept, or the new month's last day when it has none
   (31 Jan + 1 month = 28 Feb, or 29 in a leap year). '' for a day that is not real. */
function ppolAddMonths(day,n){
  if(isNaN(_ppolDayNum(day))||typeof n!=='number'||!isFinite(n)||Math.floor(n)!==n)return'';
  const y=Number(day.slice(0,4)),m=Number(day.slice(5,7)),d=Number(day.slice(8,10));
  const total=y*12+(m-1)+n,ny=Math.floor(total/12),nm=total-ny*12+1;
  const nd=Math.min(d,_ppolMonthLast(ny,nm));
  return String(ny).padStart(4,'0')+'-'+_ppolPad(nm)+'-'+_ppolPad(nd);
}
/* Whole calendar months of service from `join` to `today`: the nth month is complete on the same day of the month, or on
   the month's last day when that month is shorter. null when either day is not real; 0 when the join date is in the future. */
function ppolServiceMonths(join,today){
  if(isNaN(_ppolDayNum(join))||isNaN(_ppolDayNum(today)))return null;
  let n=(Number(today.slice(0,4))-Number(join.slice(0,4)))*12+(Number(today.slice(5,7))-Number(join.slice(5,7)));
  if(ppolAddMonths(join,n)>today)n--;
  return Math.max(0,n);
}
// A stored time (ms number, an ISO text, {seconds}, an object with toMillis) -> the Pakistan (UTC+5) day it falls on, or ''.
function _ppolMsToDay(v){
  let ms=null;
  if(typeof v==='number'&&isFinite(v))ms=v;
  else if(typeof v==='string'&&v.trim()!==''){
    if(_PPOL_DAY_RE.test(v.trim()))return isNaN(_ppolDayNum(v.trim()))?'':v.trim();
    const t=Date.parse(v);if(isFinite(t))ms=t;
  }else if(v&&typeof v==='object'){
    if(typeof v.toMillis==='function'){try{const t=v.toMillis();if(typeof t==='number'&&isFinite(t))ms=t;}catch(e){/* unreadable */}}
    else if(typeof v.seconds==='number'&&isFinite(v.seconds))ms=v.seconds*1000;
  }
  if(ms===null||ms<=0)return'';
  return _ppolDayKey(Math.floor((ms+5*3600000)/86400000));
}

// ── per-key validators: ONE definition of every range, used by the save path and by the read-side fallback ─────────────────
const _PPOL_LOAN_FIELDS=[
  {k:'maxMultiple',label:'maximum multiple of basic',parse:v=>_ppolStep1(v,0,10),hint:'a number from 0 to 10 in steps of 0.1'},
  {k:'maxMonths',label:'maximum months',parse:v=>_ppolInt(v,1,60),hint:'a whole number from 1 to 60'},
  {k:'maxInstallmentPct',label:'installment cap (% of basic)',parse:v=>_ppolInt(v,1,100),hint:'a whole number from 1 to 100'},
  {k:'minServiceMonths',label:'minimum months of service',parse:v=>_ppolInt(v,0,120),hint:'a whole number from 0 to 120'}
];
function _ppolVLoanTable(v){
  if(!v||typeof v!=='object'||Array.isArray(v))return{ok:false,error:'The loan table must have a row for each of P1 to P5.'};
  const out={};
  for(let i=0;i<_PPOL_GRADES.length;i++){
    const g=_PPOL_GRADES[i],row=v[g];
    if(!row||typeof row!=='object'||Array.isArray(row))return{ok:false,error:g+' has no loan row.'};
    const r={};
    for(let j=0;j<_PPOL_LOAN_FIELDS.length;j++){
      const f=_PPOL_LOAN_FIELDS[j],x=f.parse(row[f.k]);
      if(x===null)return{ok:false,error:g+' '+f.label+' must be '+f.hint+'.'};
      r[f.k]=x;
    }
    out[g]=r;
  }
  return{ok:true,value:out};
}
function _ppolVLoanRules(v){
  if(!v||typeof v!=='object'||Array.isArray(v))return{ok:false,error:'The loan rules are missing.'};
  if(typeof v.oneActive!=='boolean')return{ok:false,error:'"One active loan" must be on or off.'};
  const cool=_ppolInt(v.coolOffDays,0,365);
  if(cool===null)return{ok:false,error:'The wait after a loan finishes must be a whole number of days from 0 to 365.'};
  const ir=_ppolStep1(v.interestPct,0,100);
  if(ir===null)return{ok:false,error:'Interest must be a number from 0 to 100 in steps of 0.1.'};
  return{ok:true,value:{oneActive:v.oneActive,coolOffDays:cool,interestPct:ir}};
}
function _ppolVOrder(v){
  if(!Array.isArray(v)||v.length!==_PPOL_ORDER_KEYS.length)return{ok:false,error:'The deduction order must list advance, loan and purchases once each.'};
  const seen={};
  for(let i=0;i<v.length;i++){
    if(_PPOL_ORDER_KEYS.indexOf(v[i])<0||seen[v[i]])return{ok:false,error:'The deduction order must list advance, loan and purchases once each.'};
    seen[v[i]]=true;
  }
  return{ok:true,value:v.slice()};
}
function _ppolVLadder(v){
  if(!v||typeof v!=='object'||Array.isArray(v))return{ok:false,error:'The discount ladder must have a percentage for each of P1 to P5.'};
  const out={};
  for(let i=0;i<_PPOL_GRADES.length;i++){
    const g=_PPOL_GRADES[i],x=_ppolInt(v[g],0,100);
    if(x===null)return{ok:false,error:g+' discount must be a whole percent from 0 to 100.'};
    out[g]=x;
  }
  return{ok:true,value:out};
}
/* paygrades: P1-P4 each need a `salaryMax` that is a whole number >= 1, strictly increasing from P1 to P4. Every `salaryMin` is
   re-derived (P1 = 0, then the previous max + 1) so a stored min can never disagree; P5's salaryMax is kept as stored (a whole
   number) but IGNORED for grading, P5 being open at the top. label / incrementPercent / active are kept as given, else default. */
function _ppolVPaygrades(v,old){
  if(!v||typeof v!=='object'||Array.isArray(v))return{ok:false,error:'The grade bands are missing.'};
  const base=(old&&typeof old==='object')?old:PPOL_DEFAULTS.paygrades;
  const out={};
  let prev=0;
  for(let i=0;i<_PPOL_GRADES.length;i++){
    const g=_PPOL_GRADES[i],src=(v[g]&&typeof v[g]==='object')?v[g]:null,dflt=PPOL_DEFAULTS.paygrades[g];
    const had=(base[g]&&typeof base[g]==='object')?base[g]:dflt;
    let max;
    if(g!=='P5'){
      if(!src)return{ok:false,error:g+' has no band.'};
      max=_ppolInt(src.salaryMax,1,_PPOL_BAND_MAX_SANE);
      if(max===null)return{ok:false,error:g+' "up to" must be a whole number of rupees, 1 or more.'};
      if(max<=prev)return{ok:false,error:g+' "up to" ('+_ppolFmt(max)+') must be more than '+(i===0?'0':_PPOL_GRADES[i-1]+'\'s ('+_ppolFmt(prev)+')')+'.'};
    }else{
      const m5=src?_ppolInt(src.salaryMax,1,_PPOL_BAND_MAX_SANE*10):null;
      max=m5!==null?m5:(_ppolInt(had.salaryMax,1,_PPOL_BAND_MAX_SANE*10)||dflt.salaryMax);
    }
    const pick=(k,ok2)=>src&&ok2(src[k])?src[k]:(ok2(had[k])?had[k]:dflt[k]);
    out[g]={
      label:pick('label',x=>typeof x==='string'&&x.trim()!==''),
      salaryMin:i===0?0:prev+1,
      salaryMax:max,
      incrementPercent:pick('incrementPercent',x=>typeof x==='number'&&isFinite(x)&&x>=0),
      active:pick('active',x=>typeof x==='boolean')
    };
    if(g!=='P5')prev=max;
  }
  return{ok:true,value:out};
}
// The deduction cap: on/off, and the percent of a payslip's gross that advance + loan + purchases together may take (a whole number 1-100).
function _ppolVCapOn(v){return typeof v==='boolean'?{ok:true,value:v}:{ok:false,error:'The cap must be on or off.'};}
function _ppolVCapPct(v){const n=_ppolInt(v,1,100);return n===null?{ok:false,error:'The cap must be a whole percent from 1 to 100.'}:{ok:true,value:n};}
const _PPOL_VALIDATORS={
  loanTable:_ppolVLoanTable,loanRules:_ppolVLoanRules,deductionOrder:_ppolVOrder,discountLadder:_ppolVLadder,
  deductionCapOn:_ppolVCapOn,deductionCapPct:_ppolVCapPct,
  paygrades:_ppolVPaygrades
};

/* {ok,value,error} for one policy key on the SAVE path: the cleaned value (whole numbers where a whole number is required,
   mins re-derived for paygrades) or the reason in plain words. Never throws. Unknown key -> not ok. */
function ppolValidate(key,value){
  const f=Object.prototype.hasOwnProperty.call(_PPOL_VALIDATORS,key)?_PPOL_VALIDATORS[key]:null;
  if(!f)return{ok:false,value:null,error:'"'+String(key)+'" is not a policy this screen edits.'};
  if(value===undefined||value===null)return{ok:false,value:null,error:'A value is required.'};
  let r;
  try{r=f(value);}catch(e){r={ok:false,error:'The value could not be read.'};}
  return r.ok?{ok:true,value:r.value,error:''}:{ok:false,value:null,error:r.error};
}

// ── policy ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
function _ppolBandsFrom(paygrades){
  const out=[];
  _PPOL_GRADES.forEach((g,i)=>out.push({grade:g,min:i===0?0:paygrades[_PPOL_GRADES[i-1]].salaryMax+1,max:i===_PPOL_GRADES.length-1?Infinity:paygrades[g].salaryMax}));
  return out;
}
/* The policy as payroll reads it. Each key is checked on its own: a missing key is the decided default; a key that is there
   but out of range falls back to the default and is named in `invalidKeys` (the screen shows it). If the stored band maxes
   are not whole numbers or not strictly increasing, the WHOLE band set falls back to the defaults and `bandsInvalid` is true.
   Idempotent: ppolPolicy(ppolPolicy(x)) is the same object, so any function may normalise what it is handed. A bare
   `paygrades` object (P1..P5 at the top, no `paygrades` key) is also accepted and read as {paygrades:thatObject}.
   `raw` is the object that was handed in (never mutated), for callers that need another key. */
function ppolPolicy(policies){
  if(policies&&typeof policies==='object'&&policies.normalised===true&&Array.isArray(policies.bands))return policies;
  let p=(policies&&typeof policies==='object'&&!Array.isArray(policies))?policies:{};
  const raw=p;
  if(p.paygrades===undefined&&p.P1&&typeof p.P1==='object'&&p.P1.salaryMax!==undefined)p={paygrades:p};
  const invalid=[];
  const present=k=>p[k]!==undefined&&p[k]!==null;
  const take=(k,dflt)=>{
    if(!present(k))return _ppolClone(dflt);
    const r=_PPOL_VALIDATORS[k](p[k]);
    if(r.ok)return r.value;
    invalid.push(k);return _ppolClone(dflt);
  };
  let bandsInvalid=false,paygrades;
  if(present('paygrades')){
    const r=_ppolVPaygrades(p.paygrades,PPOL_DEFAULTS.paygrades);
    if(r.ok)paygrades=r.value;else{bandsInvalid=true;invalid.push('paygrades');paygrades=_ppolClone(PPOL_DEFAULTS.paygrades);}
  }else paygrades=_ppolClone(PPOL_DEFAULTS.paygrades);
  return{
    normalised:true,
    bands:_ppolBandsFrom(paygrades),
    bandsInvalid,
    loanTable:take('loanTable',PPOL_DEFAULTS.loanTable),
    loanRules:take('loanRules',PPOL_DEFAULTS.loanRules),
    deductionOrder:take('deductionOrder',PPOL_DEFAULTS.deductionOrder),
    discountLadder:take('discountLadder',PPOL_DEFAULTS.discountLadder),
    deductionCapOn:take('deductionCapOn',PPOL_DEFAULTS.deductionCapOn),
    deductionCapPct:take('deductionCapPct',PPOL_DEFAULTS.deductionCapPct),
    invalidKeys:invalid,
    raw
  };
}

/* A stable text of the band maxes: 'P1:35000|P2:50000|P3:70000|P4:100000|P5:inf'. Accepts the bands array or a policy. */
function ppolBandsHash(bands){
  let b=bands;
  if(b&&!Array.isArray(b))b=ppolPolicy(b).bands;
  if(!Array.isArray(b))return'';
  return b.map(x=>x.grade+':'+(x.max===Infinity?'inf':x.max)).join('|');
}

/* New `paygrades` from the four editable "up to" values {P1:max,P2:max,P3:max,P4:max} and the stored paygrades (label,
   incrementPercent, active and P5's own salaryMax are kept; every salaryMin is derived). Returns {ok,paygrades,error}: the
   maxes must be whole numbers >= 1 and strictly increasing. (The plan left the return shape open; this one cannot be written
   to Firestore by mistake, and matches ppolValidate.) */
function ppolBandsFromMaxes(maxes,oldPaygrades){
  const m=(maxes&&typeof maxes==='object')?maxes:{};
  const base=(oldPaygrades&&typeof oldPaygrades==='object')?oldPaygrades:PPOL_DEFAULTS.paygrades;
  const merged={};
  _PPOL_GRADES.forEach(g=>{
    const had=(base[g]&&typeof base[g]==='object')?base[g]:PPOL_DEFAULTS.paygrades[g];
    merged[g]=Object.assign({},had,g==='P5'?{}:{salaryMax:m[g]});
  });
  const r=_ppolVPaygrades(merged,base);
  return r.ok?{ok:true,paygrades:r.value,error:''}:{ok:false,paygrades:null,error:r.error};
}

// ── grade ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
/* What a person's grade is judged on: {kind,amount}. A piece-rate person (payType 'piece') is judged on their reference
   monthly income (`referenceIncome`, a field Phase E will write; absent today) when it is above 0, else kind 'stored'.
   A simple-piece person (payType 'piecesimple') is judged ('average') on `_simplePieceMonthly`, a figure the caller attaches with
   ppolWithSimplePiece (never stored); absent or 0 -> 'stored'.
   A fixed-pay person with a basic salary above 0 is judged on it ('salary'). Anyone else — the owners with no basic — is
   'stored': they keep whatever grade they have. The amount is rounded to a whole rupee once. */
function ppolGradeBasis(emp){
  const e=(emp&&typeof emp==='object')?emp:{};
  if(e.payType==='piece'){
    const r=_ppolWholeMoney(e.referenceIncome);
    return r>0?{kind:'reference',amount:r}:{kind:'stored',amount:0};
  }
  if(e.payType==='piecesimple'){   // judged on the average of their paid slips (see ppolSimplePieceBasis), only when the caller worked it out and attached it; else the stored grade is kept
    const r=_ppolWholeMoney(e._simplePieceMonthly);
    return r>0?{kind:'average',amount:r}:{kind:'stored',amount:0};
  }
  const b=_ppolWholeMoney(e.basicSalary);
  return b>0?{kind:'salary',amount:b}:{kind:'stored',amount:0};
}

/* Simple piece pay (payType 'piecesimple'): the monthly figure the grade and the loan limits are judged on. Pure.
   paidSlips = any payslips (a wider list is fine, e.g. all of one person's): only status 'paid' and payType 'piecesimple' with a
   whole, non-negative grossSalary count; the same slip id counts once. They are ordered newest first (periodEnd, then periodStart,
   then id) and the newest PPOL_SIMPLE_MAX_SLIPS (6) are used. Fewer than PPOL_SIMPLE_MIN_SLIPS (3) -> amount null (the stored
   grade is kept, no policy loan). Each slip's gross is turned into a MONTHLY figure by the pay-cycle convention of _payProrate:
   monthly x1, fifteen-day (fortnightly, two periods a month) x2, weekly x52/12. The cycle is the slip's stored `cycle`
   (the payslip save writes it); when that is missing it is worked out from the slip's own period length (6-8 days weekly, 13-16
   fortnightly, 27-31 monthly); when that cannot be told the slip is LEFT OUT (never assumed monthly). The amount is the average of those, rounded ONCE
   at the end, half up, on exact whole-number working (thirds of a rupee). Returns {amount,slips,slipIds,min,max}. */
const PPOL_SIMPLE_MIN_SLIPS=3,PPOL_SIMPLE_MAX_SLIPS=6;
function _ppolCycleMonthlyThirds(cycle){return cycle==='weekly'?13:cycle==='fortnightly'?6:3;}   // x52/12 = x13/3 ; x2 = x6/3 ; x1 = x3/3
function _ppolSlipCycle(s){   // the slip's own stored cycle if valid; else worked out from its period dates; else '' (cannot tell). Never a default.
  if(s.cycle==='weekly'||s.cycle==='fortnightly'||s.cycle==='monthly')return s.cycle;
  const re=/^\d{4}-\d{2}-\d{2}$/,a=s.periodStart,b=s.periodEnd;
  if(typeof a!=='string'||typeof b!=='string'||!re.test(a)||!re.test(b))return '';
  const t=k=>Date.UTC(+k.slice(0,4),+k.slice(5,7)-1,+k.slice(8,10));
  const days=Math.round((t(b)-t(a))/86400000)+1;
  return days>=6&&days<=8?'weekly':days>=13&&days<=16?'fortnightly':days>=27&&days<=31?'monthly':'';
}
function ppolSimplePieceBasis(paidSlips){
  const seen=new Set(),list=[];
  (Array.isArray(paidSlips)?paidSlips:[]).forEach(s=>{
    if(!s||typeof s!=='object'||s.status!=='paid'||s.payType!=='piecesimple')return;
    if(typeof s.grossSalary!=='number'||!Number.isSafeInteger(s.grossSalary)||s.grossSalary<0)return;
    const id=typeof s.id==='string'?s.id:(typeof s._id==='string'?s._id:'');
    if(id){if(seen.has(id))return;seen.add(id);}
    const cy=_ppolSlipCycle(s);if(!cy)return;   // cycle unreadable (none stored, dates odd): the slip is left out, it does not count toward the minimum
    list.push({id,end:typeof s.periodEnd==='string'?s.periodEnd:'',start:typeof s.periodStart==='string'?s.periodStart:'',gross:s.grossSalary,cy});
  });
  const cmp=(a,b)=>a<b?-1:a>b?1:0;
  list.sort((a,b)=>cmp(b.end,a.end)||cmp(b.start,a.start)||cmp(b.id,a.id));
  const used=list.slice(0,PPOL_SIMPLE_MAX_SLIPS),n=used.length,slipIds=used.map(x=>x.id);
  if(n<PPOL_SIMPLE_MIN_SLIPS)return{amount:null,slips:n,slipIds};
  let thirds=0;used.forEach(x=>{thirds+=x.gross*_ppolCycleMonthlyThirds(x.cy);});
  if(!Number.isSafeInteger(2*thirds+3*n))return{amount:null,slips:n,slipIds};
  const num=2*thirds+3*n,den=6*n;   // round(thirds / (3n)) half up, exactly
  return{amount:(num-num%den)/den,slips:n,slipIds};
}
/* The employee with the simple-piece monthly figure attached for the grade and loan functions (a COPY; never written to the
   database). Anyone who is not 'piecesimple' comes back as the very same object, so nobody else can change. `slips` = that
   person's payslips (any status); the slips of other people in the list are ignored when the person has an id. */
function ppolWithSimplePiece(emp,slips){
  if(!emp||typeof emp!=='object'||emp.payType!=='piecesimple'||!Array.isArray(slips))return emp;   // no list given: nothing is attached (the person is judged as stored)
  const id=emp._id||emp.id||'';
  const mine=slips.filter(s=>s&&typeof s==='object'&&(!id||s.employeeId===undefined||s.employeeId===null||s.employeeId===id));
  const r=ppolSimplePieceBasis(mine);
  return Object.assign({},emp,{_simplePieceMonthly:r.amount===null?0:r.amount});
}

/* The grade whose band holds the amount (rounded to a whole rupee once); '' for 0, a negative or a non-number. The top is
   open: anything above P4's "up to" is P5. `pol` may be a raw hrm_policies document, a normalised policy or a paygrades map. */
function ppolGradeFor(amount,pol){
  const a=Math.round(Number(amount));
  if(!isFinite(a)||a<=0)return'';
  const bands=ppolPolicy(pol).bands;
  for(let i=0;i<bands.length;i++){if(a>=bands[i].min&&a<=bands[i].max)return bands[i].grade;}
  return'';
}

/* {grade,basis,changes}: the grade the bands give this person, the basis kind, and whether that differs from the stored grade.
   Basis 'stored': grade = the stored one, changes false, always. */
function ppolTargetGrade(emp,pol,slips){
  const e=ppolWithSimplePiece((emp&&typeof emp==='object')?emp:{},slips);   // `slips` (optional): payslips, used only for a 'piecesimple' person
  const b=ppolGradeBasis(e),stored=typeof e.paygrade==='string'?e.paygrade:'';
  if(b.kind==='stored')return{grade:stored,basis:'stored',changes:false};
  const grade=ppolGradeFor(b.amount,pol);
  return{grade,basis:b.kind,changes:grade!==stored};
}

// ── loan limits ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// floor(maxMultiple x basis), the multiple taken x10 as a whole number so 1.1 x 30,000 cannot lose a rupee to float noise.
function _ppolLimitAmount(row,basis){return Math.floor(Math.round(row.maxMultiple*10)*basis/10);}
// floor(pct x basis / 100) on whole numbers.
function _ppolCapAmount(row,basis){return Math.floor(row.maxInstallmentPct*basis/100);}
function _ppolEmpId(e){return e&&(e._id||e.id)||'';}

/* The loan limits for one person under the policy: the grade is the COMPUTED one (the band of their basic or reference
   income), not the stored one (`storedGradeDiffers` says when they differ). maxAmount = floor(multiple x basis);
   cap = floor(installment % x basis / 100); both from the MONTHLY basic. Basis 'stored' (no basic and no reference income,
   e.g. the owners) -> ok:false, why:'no-basis' and zero limits: no policy loan without a figure to take a multiple of. */
function ppolLoanLimits(emp,pol){
  const P=ppolPolicy(pol),e=(emp&&typeof emp==='object')?emp:{};
  const b=ppolGradeBasis(e),stored=typeof e.paygrade==='string'?e.paygrade:'';
  if(b.kind==='stored')return{grade:stored,basis:'stored',basisAmount:0,maxAmount:0,maxMonths:0,cap:0,minServiceMonths:0,ok:false,why:'no-basis',storedGradeDiffers:false};
  const grade=ppolGradeFor(b.amount,P),row=P.loanTable[grade];
  if(!row)return{grade,basis:b.kind,basisAmount:b.amount,maxAmount:0,maxMonths:0,cap:0,minServiceMonths:0,ok:false,why:'no-basis',storedGradeDiffers:false};
  return{
    grade,basis:b.kind,basisAmount:b.amount,
    maxAmount:_ppolLimitAmount(row,b.amount),maxMonths:row.maxMonths,cap:_ppolCapAmount(row,b.amount),
    minServiceMonths:row.minServiceMonths,ok:true,why:'',
    storedGradeDiffers:stored!==''&&stored!==grade
  };
}

const _PPOL_OPEN_LOAN=['active','paused','pending'];
/* Everything the New Loan screen shows, for `amount` over `months` (months null = the suggested number).
   ctx = {today, loans (this person's records), joinDateProvisional}.
   money: principal = the amount (a whole number >= 1 — a fraction is refused, never rounded); interestAmount =
   round(principal x interestPct / 100), the one rounding, half up, flat, once; total = principal + interest;
   installment = ceil(total / months) so the loan clears inside the chosen months (the last period pays less on its own);
   minMonths = ceil(total / cap); cycleInstallment = the installment prorated to the person's pay cycle (_payProrate, the one
   rounding); takeHome.periodBase = the basic prorated the same way; afterInstallment = periodBase - cycleInstallment.
   problems (hard, never overridable): no-basis, amount-invalid, over-limit, months-invalid, over-max-months, over-cap.
   reasons (eligibility, an owner may override with a written reason): service, service-unknown, existing-loan, cool-off,
   finish-unknown. eligible = no reasons; approvable = no problems. A figure that cannot be worked out is null, never 0. */
function ppolLoanPlan(emp,amount,months,pol,ctx){
  const P=ppolPolicy(pol),e=(emp&&typeof emp==='object')?emp:{},c=(ctx&&typeof ctx==='object')?ctx:{};
  const L=ppolLoanLimits(e,P),R=P.loanRules;
  const cycle=_ppolCycleOf(e);
  const problems=[],reasons=[];
  const prob=(code,text)=>problems.push({code,text}),why=(code,text)=>reasons.push({code,text});

  // amount
  const principal=_ppolInt(amount,1,_PPOL_BAND_MAX_SANE);
  const nounOf=L.basis==='average'?'average monthly pay':'basic';
  if(!L.ok)prob('no-basis',e.payType==='piecesimple'
    ?'A loan for a simple piece-rate person needs at least '+PPOL_SIMPLE_MIN_SLIPS+' paid piece-rate payslips to take an average of. This person does not have that many yet.'
    :'This person has no basic salary or reference income to base a loan on.');
  if(principal===null)prob('amount-invalid','The amount must be a whole number of rupees, 1 or more.');
  else if(L.ok&&principal>L.maxAmount)prob('over-limit','The most this person can borrow is PKR '+_ppolFmt(L.maxAmount)+' ('+L.grade+': '+P.loanTable[L.grade].maxMultiple+' x '+nounOf+').');

  const interestAmount=principal===null?0:Math.round(principal*Math.round(R.interestPct*10)/1000);
  const total=principal===null?0:principal+interestAmount;

  // months and installment
  const cap=L.ok?L.cap:0,maxMonths=L.ok?L.maxMonths:0;
  let minMonths=null,suggestedMonths=null;
  if(principal!==null&&cap>=1){
    minMonths=Math.max(1,_ppolCeilDiv(total,cap));
    suggestedMonths=(L.ok&&minMonths<=maxMonths)?minMonths:null;
  }
  let useMonths=null;
  if(months===null||months===undefined||months===''){
    useMonths=suggestedMonths!==null?suggestedMonths:(L.ok?maxMonths:null);
  }else{
    useMonths=_ppolInt(months,1,_PPOL_BAND_MAX_SANE);
    if(useMonths===null)prob('months-invalid','The number of months must be a whole number, 1 or more.');
    else if(L.ok&&useMonths>maxMonths)prob('over-max-months','The longest this grade can take is '+maxMonths+' months ('+L.grade+').');
  }
  let installment=null;
  if(principal!==null&&useMonths!==null)installment=_ppolCeilDiv(total,useMonths);
  if(installment!==null&&L.ok&&installment>cap){
    prob('over-cap','The installment ('+_ppolFmt(installment)+' a month) is more than the '+P.loanTable[L.grade].maxInstallmentPct+'% of '+nounOf+' this grade allows (PKR '+_ppolFmt(cap)+')'
      +(minMonths!==null&&minMonths<=maxMonths?'. It needs at least '+minMonths+' months.':minMonths!==null?'. Even over the longest term ('+maxMonths+' months) it does not fit; lower the amount.':'.'));
  }

  // eligibility
  const today=_ppolDayNum(c.today)>=0?c.today:'';
  if(L.ok&&L.minServiceMonths>0){
    const join=typeof e.joinDate==='string'?e.joinDate:'';
    if(c.joinDateProvisional===true||e.provisional===true||isNaN(_ppolDayNum(join))||today==='')why('service-unknown','The join date is not confirmed, so the '+L.minServiceMonths+'-month service rule cannot be checked.');
    else{
      const sm=ppolServiceMonths(join,today);
      if(sm<L.minServiceMonths)why('service','Needs '+L.minServiceMonths+' months of service ('+L.grade+'); joined '+join+', so eligible from '+ppolAddMonths(join,L.minServiceMonths)+'.');
    }
  }
  const myId=_ppolEmpId(e);
  const loans=(Array.isArray(c.loans)?c.loans:[]).filter(l=>l&&typeof l==='object'&&(!myId||!l.employeeId||l.employeeId===myId));
  if(R.oneActive){
    const open=loans.filter(l=>_PPOL_OPEN_LOAN.indexOf(l.status)>=0);
    if(open.length>0)why('existing-loan','This person already has a loan that is '+open[0].status+' — only one loan at a time.');
    else if(_ppolWholeMoney(e.loanBalance)>0)why('existing-loan','This person still owes PKR '+_ppolFmt(_ppolWholeMoney(e.loanBalance))+' on a loan with no record — only one loan at a time.');
  }
  if(R.coolOffDays>0){
    const done=loans.filter(l=>l.status==='completed');
    if(done.length){
      let latest='',unknown=false;
      done.forEach(l=>{const d=_ppolMsToDay(l.completedAt);if(d==='')unknown=true;else if(d>latest)latest=d;});
      if(unknown||today==='')why('finish-unknown','A finished loan has no finish date, so the '+R.coolOffDays+'-day wait cannot be checked.');
      if(latest!==''&&today!==''&&_ppolDayNum(today)-_ppolDayNum(latest)<R.coolOffDays)why('cool-off','The last loan finished on '+latest+'; the '+R.coolOffDays+'-day wait ends on '+_ppolAddDays(latest,R.coolOffDays)+'.');
    }
  }

  // per period and take-home
  let perPeriod=null,cycleInstallment=null,takeHome=null;
  const periodBase=_ppolProrate(L.basisAmount,cycle);
  if(installment!==null){
    perPeriod={monthly:installment,fortnightly:_ppolProrate(installment,'fortnightly'),weekly:_ppolProrate(installment,'weekly')};
    cycleInstallment=_ppolProrate(installment,cycle);
    takeHome={periodBase,afterInstallment:periodBase-cycleInstallment,advanceFirst:Math.max(0,_ppolWholeMoney(e.advanceBalance))};
  }
  return{
    ok:problems.length===0&&reasons.length===0,
    principal:principal===null?0:principal,interestAmount,total,
    months:useMonths,installment,minMonths,suggestedMonths,
    perPeriod,cycle,cycleInstallment,takeHome,
    grade:L.grade,basisKind:L.basis,basisAmount:L.basisAmount,limits:L,
    problems,reasons,
    eligible:reasons.length===0,approvable:problems.length===0
  };
}

/* What the policy would set the installment to for a LEGACY loan: installment = min(cap, ceil(remaining / maxMonths)),
   at least 1; months = ceil(remaining / installment). overCap is true when even the longest term would break the cap (then the
   loan takes more than the grade's max months, and the screen says so). Basis 'stored' -> installment null, why 'no-basis';
   a cap under 1 rupee -> null, why 'cap-zero'; nothing left to pay -> 0, why 'nothing-left'. This never changes the loan: the
   owner types the installment. */
function ppolLoanSuggestLegacy(loan,emp,pol){
  const l=(loan&&typeof loan==='object')?loan:{};
  const L=ppolLoanLimits(emp,pol);
  if(!L.ok)return{installment:null,months:null,cap:null,overCap:false,why:'no-basis'};
  const remaining=Math.max(0,_ppolWholeMoney(l.remainingBalance));
  if(remaining<=0)return{installment:0,months:0,cap:L.cap,overCap:false,why:'nothing-left'};
  if(L.cap<1)return{installment:null,months:null,cap:L.cap,overCap:false,why:'cap-zero'};
  const need=_ppolCeilDiv(remaining,L.maxMonths);
  const installment=Math.max(1,Math.min(L.cap,need));
  return{installment,months:_ppolCeilDiv(remaining,installment),cap:L.cap,overCap:need>L.cap,why:''};
}

// ── legacy ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
/* One definition: a loan is legacy when none of its calculated-installment fields holds a value (payroll-core.js). The three
   fields are written on every Phase C loan from the moment it is requested, so "created before Phase C" and "no calculated
   fields" are the same loans. If payroll-core.js is not loaded the same field test is applied here. */
function ppolIsLegacy(loan){
  if(typeof pcoreLoanIsLegacy==='function')return pcoreLoanIsLegacy(loan);
  if(!loan||typeof loan!=='object')return true;
  const fields=(typeof PCORE_LOAN_CALC_FIELDS!=='undefined'&&Array.isArray(PCORE_LOAN_CALC_FIELDS))?PCORE_LOAN_CALC_FIELDS:['calcInstallment','calcMonths','gradeAtApproval'];
  return!fields.some(f=>loan[f]!==undefined&&loan[f]!==null&&loan[f]!=='');
}

// ── deduction order and carry-over ──────────────────────────────────────────────────────────────────────────────────────
function _ppolOrderOf(order){
  let o=order;
  if(o&&!Array.isArray(o)&&typeof o==='object'&&o.deductionOrder)o=o.deductionOrder;
  const r=_ppolVOrder(o);
  return r.ok?r.value:PPOL_DEFAULTS.deductionOrder.slice();
}
// A due or available figure: a whole number >= 0. A fraction is cut down (never up: nothing is ever taken that is not there).
function _ppolDue(v){const n=Number(v);return isFinite(n)&&n>0?Math.floor(n):0;}
/* Share out `available` pay: walk the order (a permutation of advance / loan / purchases, anything else = the default); each
   takes min(its due, what is left). Returns {advance,loan,purchases:{due,taken,short},left,order}. Whole rupees in, whole
   rupees out, no rounding inside. */
function ppolAllocate(available,items,order){
  const it=(items&&typeof items==='object')?items:{};
  const ord=_ppolOrderOf(order);
  let left=_ppolDue(available);
  const out={order:ord};
  ord.forEach(k=>{
    const due=_ppolDue(it[k]&&typeof it[k]==='object'?it[k].due:0);
    const taken=Math.min(due,left);
    left-=taken;
    out[k]={due,taken,short:due-taken};
  });
  out.left=left;
  return out;
}
/* The most advance + loan + purchases may take together from one payslip: floor(gross x pct / 100) (whole rupees, never rounded up:
   nothing is taken that the cap does not allow). Reads the cap off the policy (absent = the default, on at 50). {on,pct,limit}.
   `limit` is the cap amount even when the cap is off (then nothing uses it). */
function ppolCapLimit(gross,policies){
  const p=ppolPolicy(policies),g=_ppolDue(gross);
  const on=typeof p.deductionCapOn==='boolean'?p.deductionCapOn:PPOL_DEFAULTS.deductionCapOn;
  const pct=_ppolInt(p.deductionCapPct,1,100)||PPOL_DEFAULTS.deductionCapPct;
  return{on,pct,limit:Math.floor(g*pct/100)};
}
/* The shortfalls an earlier payslip carries into `period`: the person's PAID payslip with the latest periodEnd that ends
   BEFORE period.periodStart (strict: a slip ending on the 15th is before a period starting on the 16th), read for
   deductionDetail.loan.short and deductionDetail.purchases.short (a slip from before Phase C has neither: 0). One step back is
   enough because each slip's `short` already includes what it carried in. A slip with no periodEnd (written before pay cycles)
   is placed by its month when payroll-core's helpers are loaded, else ignored. Only status 'paid' counts. */
function ppolCarryIn(paidSlips,period){
  const none={loan:0,purchases:0,fromSlipId:''};
  const start=period&&typeof period.periodStart==='string'?period.periodStart:'';
  if(isNaN(_ppolDayNum(start))||!Array.isArray(paidSlips))return none;
  const eid=period.employeeId||'';
  let best=null,bestEnd='',bestStart='';
  paidSlips.forEach(s=>{
    if(!s||typeof s!=='object'||s.status!=='paid')return;
    if(eid&&s.employeeId&&s.employeeId!==eid)return;
    let end=typeof s.periodEnd==='string'?s.periodEnd:'',st=typeof s.periodStart==='string'?s.periodStart:'';
    if(isNaN(_ppolDayNum(end))){
      const dp=typeof _payDocPeriod==='function'?_payDocPeriod(s):null;
      end=dp?dp.periodEnd:'';st=dp?dp.periodStart:'';
    }
    if(isNaN(_ppolDayNum(end))||end>=start)return;
    const later=best===null||end>bestEnd||(end===bestEnd&&(st>bestStart||(st===bestStart&&String(s._id||s.id||'')>String(best._id||best.id||''))));
    if(later){best=s;bestEnd=end;bestStart=st;}
  });
  if(!best)return none;
  const dd=(best.deductionDetail&&typeof best.deductionDetail==='object')?best.deductionDetail:{};
  const short=k=>{const v=dd[k]&&typeof dd[k]==='object'?Number(dd[k].short):0;return isFinite(v)&&v>0?Math.round(v):0;};
  return{loan:short('loan'),purchases:short('purchases'),fromSlipId:best._id||best.id||''};
}

// ── discount ────────────────────────────────────────────────────────────────────────────────────────────────────────────
/* The staff discount percent for a grade (the ladder), a whole percent, or null for a grade that is not P1..P5. */
function ppolDiscountFor(grade,pol){
  const g=typeof grade==='string'?grade:'';
  if(_PPOL_GRADES.indexOf(g)<0)return null;
  return ppolPolicy(pol).discountLadder[g];
}
/* {discount,final} for a selling price: discount = round(listPrice x pct / 100) (the one rounding, half up), final = listPrice
   - discount. null when the price is not a number >= 0 or the percent is not a whole number 0-100. */
function ppolDiscountPrice(listPrice,pct){
  const p=Number(listPrice);
  if(typeof listPrice==='boolean'||listPrice===null||listPrice===''||!isFinite(p)||p<0)return null;
  if(typeof pct!=='number'||!isFinite(pct)||Math.floor(pct)!==pct||pct<0||pct>100)return null;
  const discount=Math.round(p*pct/100);
  return{discount,final:p-discount};
}

// ── effects of a grade move (the preview) ───────────────────────────────────────────────────────────────────────────────
/* What moving this person from `fromGrade` to `toGrade` does, on the SAME basis: the loan limit and installment cap before
   (fromGrade's row of polOld) and after (toGrade's row of polNew), the staff discount before and after, whether one of their
   ACTIVE calculated loans has an installment above the new cap (existing loans are never changed by a regrade), and whether
   a loan of theirs is pending. A figure that cannot be worked out (no grade, no basis) is null. */
function ppolGradeEffects(emp,fromGrade,toGrade,polOld,polNew,loans){
  const Po=ppolPolicy(polOld),Pn=ppolPolicy(polNew===undefined||polNew===null?polOld:polNew);
  const b=ppolGradeBasis(emp),amt=b.kind==='stored'?null:b.amount;
  const rowO=Po.loanTable[fromGrade],rowN=Pn.loanTable[toGrade];
  const myId=_ppolEmpId(emp);
  const mine=(Array.isArray(loans)?loans:[]).filter(l=>l&&typeof l==='object'&&(!myId||!l.employeeId||l.employeeId===myId));
  const capAfter=(rowN&&amt!==null)?_ppolCapAmount(rowN,amt):null;
  return{
    loanLimitBefore:(rowO&&amt!==null)?_ppolLimitAmount(rowO,amt):null,
    loanLimitAfter:(rowN&&amt!==null)?_ppolLimitAmount(rowN,amt):null,
    capBefore:(rowO&&amt!==null)?_ppolCapAmount(rowO,amt):null,
    capAfter,
    discountBefore:ppolDiscountFor(fromGrade,Po),
    discountAfter:ppolDiscountFor(toGrade,Pn),
    activeLoanOverCap:capAfter!==null&&mine.some(l=>l.status==='active'&&typeof l.calcInstallment==='number'&&l.calcInstallment>capAfter),
    pendingLoan:mine.some(l=>l.status==='pending')
  };
}

// ── the regrade plan ────────────────────────────────────────────────────────────────────────────────────────────────────
function _ppolHash(str){ // a 53-bit text hash (cyrb53); equality only, not security
  let h1=0xdeadbeef,h2=0x41c6ce57;
  for(let i=0;i<str.length;i++){const ch=str.charCodeAt(i);h1=Math.imul(h1^ch,2654435761);h2=Math.imul(h2^ch,1597334677);}
  h1=Math.imul(h1^(h1>>>16),2246822507)^Math.imul(h2^(h2>>>13),3266489909);
  h2=Math.imul(h2^(h2>>>16),2246822507)^Math.imul(h1^(h1>>>13),3266489909);
  return(4294967296*(2097151&h2)+(h1>>>0)).toString(16);
}
/* Who would change grade under `pol` (the bands as proposed). Scope: ACTIVE employees only (status 'inactive' is skipped).
   A person whose basis is 'stored' (owners with no basic, piece-rate staff with no reference income) keeps their grade and is
   listed in `skipped` with why 'stored-basis'. rows = only the people who MOVE: {employeeId,name,from,to,basis,amount,effects}
   (effects per ppolGradeEffects: `opts.polOld` is the policy before the change, default `pol`; `opts.loans` all loan records;
   `opts.slips` payslips, used only for 'piecesimple' people, see ppolWithSimplePiece);
   `unchanged` counts the active people already in the right grade; `signature` is a hash of the bands and of every moving row,
   so an apply can refuse a plan that is no longer what the live data says. Rows are ordered by name. */
function ppolRegradePlan(emps,pol,opts){
  const P=ppolPolicy(pol),o=(opts&&typeof opts==='object')?opts:{};
  const Po=ppolPolicy(o.polOld===undefined||o.polOld===null?P:o.polOld);
  const rows=[],skipped=[];
  let unchanged=0;
  (Array.isArray(emps)?emps:[]).forEach(e=>{
    if(!e||typeof e!=='object')return;
    const id=_ppolEmpId(e),name=typeof e.name==='string'?e.name:'';
    if(!id){skipped.push({id:'',name,why:'no-id'});return;}
    if(e.status==='inactive'){skipped.push({id,name,why:'inactive'});return;}
    e=ppolWithSimplePiece(e,o.slips);   // a simple-piece person is judged on the average of their paid slips (opts.slips, any people's slips)
    const t=ppolTargetGrade(e,P);
    if(t.basis==='stored'){skipped.push({id,name,why:'stored-basis'});return;}
    if(!t.changes){unchanged++;return;}
    const from=typeof e.paygrade==='string'?e.paygrade:'';
    rows.push({employeeId:id,name,from,to:t.grade,basis:t.basis,amount:ppolGradeBasis(e).amount,
      effects:ppolGradeEffects(e,from,t.grade,Po,P,o.loans)});
  });
  rows.sort((a,b)=>{const x=a.name.toLowerCase(),y=b.name.toLowerCase();return x<y?-1:x>y?1:(a.employeeId<b.employeeId?-1:a.employeeId>b.employeeId?1:0);});
  const sig=rows.slice().sort((a,b)=>a.employeeId<b.employeeId?-1:a.employeeId>b.employeeId?1:0)
    .map(r=>r.employeeId+':'+r.from+'>'+r.to+':'+r.basis+':'+r.amount).join(';');
  return{rows,unchanged,skipped,signature:'rg1:'+_ppolHash(ppolBandsHash(P.bands)+'#'+sig)};
}

if(typeof module!=='undefined'&&module.exports){
  module.exports={PPOL_DEFAULTS,ppolPolicy,ppolValidate,ppolBandsHash,ppolBandsFromMaxes,ppolGradeBasis,ppolSimplePieceBasis,ppolWithSimplePiece,PPOL_SIMPLE_MIN_SLIPS,PPOL_SIMPLE_MAX_SLIPS,ppolGradeFor,ppolTargetGrade,
    ppolGradeEffects,ppolRegradePlan,ppolLoanLimits,ppolLoanPlan,ppolLoanSuggestLegacy,ppolIsLegacy,ppolAllocate,ppolCapLimit,ppolCarryIn,
    ppolDiscountFor,ppolDiscountPrice,ppolServiceMonths,ppolAddMonths};
}
