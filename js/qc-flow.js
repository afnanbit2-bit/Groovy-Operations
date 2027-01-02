/* QC flow v1: the agreed rules (Ammar, 1 Jan 2027) as PURE functions. No DOM, no Firestore, no clock, no network, no screen.
   Nothing else calls this file yet: the screens and writers are rewired in a later slice, so today's behaviour is unchanged.
   Globals are prefixed qcf / QCF_. It READS ph-core.js helpers at call time (phDay, phDayAdd, phWorkdayNext, phWorkdaysBetween,
   phDaysBetween), so ph-core.js is loaded before it; it reads no other file.

   WHAT IT WILL REPLACE LATER (nothing is deleted in this slice; each old home is named so it gets ONE home):
     - js/qc-dept.js        QCD_USERS (line 18)                      -> qcfPeople / qcfCanSee / qcfCanRecord
     - js/ph-data.js        _PH_QC_USERS (~71), _PH_MANAGE_USERS     -> qcfRolesOf (phCanQc, phCanQcOps, phCanManage)
     - js/embellishments.js isQCWorker / canViewQCReport (~26-28)    -> qcfPrintingQcReport (a flag, not a role: see QCF_PEOPLE)
     - js/ph-core.js        PHQC_TOL_PCT 2 (1426) and PHQC_TOTAL_EXACT_BELOW 40 (the 2 % short allowance; flow-2 close only)
                            also read by js/ph-write.js (phQcTolFor, 903), js/ph-qc-write.js (63), js/ph-mod-monitor.js (494),
                            js/ph-mod-classic.js (165), js/qc-dept.js (525)
     - js/ph-core.js        PH_DEFAULT_SETTINGS.stuckDays 7 / delayTargetDays 3 (93-94; ph_settings/main, js/ph-data.js:80,
                            editable in js/ph-mod-admin.js 757)       -> QCF_POLICY_DEFAULTS.stuckDays / delayTargetDays
     - js/ph-write.js       PHQC_CLOSE_CAUSES (825), PHQC_REASON_MIN 5 (831) -> QCF_CLOSE_CAUSES / QCF_REASON_MIN (held equal by a test)
   The close rule here (qcfCloseAuthority) only ever speaks for flow:2 POs; an old PO (no flow) gets {legacy:true} and keeps its own code. */

// ── 1. Roles, in one place ───────────────────────────────────────────────
const QCF_ROLES=Object.freeze(['qc_checker','qc_manager','ops_manager','owner','viewer','qc_station','packing_station']);
// Who may close, in the order they are asked (QC manager first, then the Operations Manager, then the owners).
const QCF_CLOSE_CHAIN=Object.freeze(['qc_manager','ops_manager','owner']);
// username -> {roles, printingQc}. printingQc = on today's printing QC report list (embellishments.js isQCWorker: haris, shahmeer). It is a flag
// because that list is NOT a role set: faizan is a checker and is not on it.
const QCF_PEOPLE=Object.freeze({
  haris:   Object.freeze({roles:Object.freeze(['qc_checker']),  printingQc:true}),
  faizan:  Object.freeze({roles:Object.freeze(['qc_checker']),  printingQc:false}),
  shahmeer:Object.freeze({roles:Object.freeze(['qc_manager']),  printingQc:true}),
  mustafa: Object.freeze({roles:Object.freeze(['ops_manager']), printingQc:false}),
  afnan:   Object.freeze({roles:Object.freeze(['owner']),       printingQc:false}),
  ammar:   Object.freeze({roles:Object.freeze(['owner']),       printingQc:false}),
  claude:  Object.freeze({roles:Object.freeze(['viewer']),      printingQc:false}),
  // The two shared department logins (decision 1 Jan 2027). Inert until an owner creates the Firebase Auth users (docs: qc-rules/GO-LIVE-ACCOUNTS.md).
  // A station is not a person: every save on it carries a per-person PIN stamp (qcfStampRequired).
  qcteam:  Object.freeze({roles:Object.freeze(['qc_station']),      printingQc:true}),   // the QC Team station is on the printing QC report list (js/embellishments.js isQCWorker, switch-gated); packing is not
  packing: Object.freeze({roles:Object.freeze(['packing_station']), printingQc:false})
});
const QCF_STATION_LABELS=Object.freeze({qcteam:'QC Team',packing:'Packing Team'});
// "haris", "Haris", "haris@groovy.op" -> "haris"; anything else -> ''. Own-property lookups only ('constructor' is nobody).
function qcfUserKey(user){
  if(typeof user!=='string')return'';
  const t=user.trim().toLowerCase(),at=t.indexOf('@');
  const k=at<0?t:(t.slice(at+1)==='groovy.op'?t.slice(0,at):'');
  return Object.prototype.hasOwnProperty.call(QCF_PEOPLE,k)?k:'';
}
function qcfRolesOf(user){const k=qcfUserKey(user);return k?QCF_PEOPLE[k].roles.slice():[];}
function qcfHasRole(user,role){return qcfRolesOf(user).indexOf(role)>-1;}
// The strongest role (owner > ops_manager > qc_manager > qc_checker > qc_station > packing_station > viewer), or null for nobody.
function qcfRoleOf(user){
  const r=qcfRolesOf(user),order=['owner','ops_manager','qc_manager','qc_checker','qc_station','packing_station','viewer'];
  for(let i=0;i<order.length;i++)if(r.indexOf(order[i])>-1)return order[i];
  return null;
}
function qcfCanSee(user){return qcfRoleOf(user)!==null;}
// May record a count / receive / disposition: everybody who sees, except the view-only QA account.
function qcfCanRecord(user){const r=qcfRoleOf(user);return r!==null&&r!=='viewer';}
// The checker asks; the close itself is the QC manager's (or the fallback chain's).
function qcfCanAsk(user){return qcfCanRecord(user);}
// Who may record a REWORK outcome (fixed / failed) and take one back (Ammar's ruling, Jan 2027): the QC checker side (checker, QC Team station) and the chain
// QC manager, Operations Manager, owner. Not the Packing Team station. A stamped person whose roster role is 'packing' is refused too (personRole).
const QCF_REWORK_ROLES=Object.freeze(['qc_checker','qc_station','qc_manager','ops_manager','owner']);
function qcfCanReworkOutcome(user,personRole){
  if(personRole==='packing')return false;
  return QCF_REWORK_ROLES.some(function(r){return qcfHasRole(user,r);});
}
function qcfCanCloseFull(user){return QCF_CLOSE_CHAIN.some(function(r){return qcfHasRole(user,r);});}
// PIN reset and the missing-bundle decision follow the same chain.
function qcfCanReset(user){return qcfCanCloseFull(user);}
// The same person as today's _PH_QC_USERS (phCanQc): a checker or the QC manager. phCanQcOps = that + the managers (ops_manager, owner).
function qcfIsQcFloor(user){return qcfHasRole(user,'qc_checker')||qcfHasRole(user,'qc_manager')||qcfHasRole(user,'qc_station')||qcfHasRole(user,'packing_station');}   // = isQcFloor in the v2 rules (the two stations included)
function qcfIsQcOps(user){return qcfIsQcFloor(user)||qcfHasRole(user,'ops_manager')||qcfHasRole(user,'owner');}
function qcfIsManage(user){return qcfHasRole(user,'ops_manager')||qcfHasRole(user,'owner');}
function qcfPrintingQcReport(user){const k=qcfUserKey(user);return k!==''&&QCF_PEOPLE[k].printingQc===true;}
// Who asks next: the first role of the chain that has someone available now. availableRoles: a list of role names.
function qcfNextCloser(availableRoles){
  const have=Array.isArray(availableRoles)?availableRoles:[];
  for(let i=0;i<QCF_CLOSE_CHAIN.length;i++)if(have.indexOf(QCF_CLOSE_CHAIN[i])>-1)return QCF_CLOSE_CHAIN[i];
  return null;
}

// ── 8. Policy defaults (one home) ────────────────────────────────────────
const QCF_BUNDLE_CHECKS=Object.freeze([
  Object.freeze({id:'count',          label:'Piece count matches the bundle ticket'}),
  Object.freeze({id:'size_article',   label:'Size and article match the ticket'}),
  Object.freeze({id:'shade',          label:'Shade: no difference inside the bundle or against the lot'}),
  Object.freeze({id:'stitching',      label:'Stitching: no open seams, skipped stitches or loose threads'}),
  Object.freeze({id:'fabric',         label:'Fabric: no holes, stains, oil marks or runs'}),
  Object.freeze({id:'shape',          label:'Shape: neckline, ribs, cuffs and hems sit straight'}),
  Object.freeze({id:'measured_pieces',label:'A few pieces measured against the size chart'}),
  Object.freeze({id:'print',          label:'Print or embroidery, if any, is in the right place and not cracked'})
]);
const QCF_CHECK_IDS=Object.freeze(QCF_BUNDLE_CHECKS.map(function(c){return c.id;}));
const QCF_CLOSE_CAUSES=Object.freeze(['cutting_miscount','lost_in_line','damaged_before_qc','other']);   // = PHQC_CLOSE_CAUSES (ph-write.js:825)
const QCF_REASON_MIN=5;                                                                                   // = PHQC_REASON_MIN (ph-write.js:831)
const QCF_POLICY_DEFAULTS=Object.freeze({
  tolInch:1,                       // measured pieces: 1 inch over or under passes (Ammar, 1 Jan)
  bundleChecks:QCF_CHECK_IDS,      // the eight checks, in order
  stuckDays:7,                     // = PH_DEFAULT_SETTINGS.stuckDays
  delayTargetDays:3,               // = PH_DEFAULT_SETTINGS.delayTargetDays; also the QC due date in working days
  unboxedFlagDays:3,               // PROPOSAL (a default for Ammar to set)
  photoKeepDays:90,                // PROPOSAL (a default for Ammar to set)
  pinLockAfter:6                   // wrong PINs inside 15 minutes before a 15-minute lock (Ammar said 5 on 1 Jan; 5 locked an honest checker about once in 1000 checker-days at 2% typos, 6 gave none: tests/qc-pin-sim.test.js)
});
function _qcfWhole(v){return typeof v==='number'&&isFinite(v)&&Math.floor(v)===v;}
const _QCF_POLICY_RULES=Object.freeze({
  tolInch:function(v){return typeof v==='number'&&isFinite(v)&&v>=0&&v<=12?null:'tolInch must be a number from 0 to 12 (inches).';},
  bundleChecks:function(v){return Array.isArray(v)&&v.length===QCF_CHECK_IDS.length&&QCF_CHECK_IDS.every(function(id,i){return v[i]===id;})?null:'bundleChecks must be the eight checks in order.';},
  stuckDays:function(v){return _qcfWhole(v)&&v>=1&&v<=3650?null:'stuckDays must be a whole number from 1 to 3650.';},
  delayTargetDays:function(v){return _qcfWhole(v)&&v>=0&&v<=3650?null:'delayTargetDays must be a whole number from 0 to 3650.';},
  unboxedFlagDays:function(v){return _qcfWhole(v)&&v>=1&&v<=365?null:'unboxedFlagDays must be a whole number from 1 to 365.';},
  photoKeepDays:function(v){return _qcfWhole(v)&&v>=1&&v<=3650?null:'photoKeepDays must be a whole number from 1 to 3650.';},
  pinLockAfter:function(v){return _qcfWhole(v)&&v>=1&&v<=20?null:'pinLockAfter must be a whole number from 1 to 20.';}
});
// A policy object (missing fields take the default) -> {ok, errors:[text], value}. The stuck limit must be above the delay target.
function qcfPolicyValidate(p){
  const src=p!==null&&typeof p==='object'&&!Array.isArray(p)?p:{},errors=[],value={};
  Object.keys(QCF_POLICY_DEFAULTS).forEach(function(k){
    const v=Object.prototype.hasOwnProperty.call(src,k)?src[k]:QCF_POLICY_DEFAULTS[k];
    const e=_QCF_POLICY_RULES[k](v);
    if(e)errors.push(e);else value[k]=v;
  });
  Object.keys(src).forEach(function(k){if(!Object.prototype.hasOwnProperty.call(QCF_POLICY_DEFAULTS,k))errors.push('Unknown setting: '+k+'.');});
  if(!errors.length&&value.stuckDays<=value.delayTargetDays)errors.push('stuckDays must be above delayTargetDays.');
  return{ok:errors.length===0,errors:errors,value:errors.length?null:value};
}
// One change -> {ok, entry:{field,old,new,by,at}} or {ok:false, error}. The whole policy after the change must still be valid.
function qcfPolicyChange(policy,field,newValue,by,at){
  if(typeof field!=='string'||!Object.prototype.hasOwnProperty.call(QCF_POLICY_DEFAULTS,field))return{ok:false,error:'Unknown setting: '+String(field)+'.'};
  if(field==='bundleChecks')return{ok:false,error:'The check list is fixed in v1.'};
  const cur=qcfPolicyValidate(policy);
  if(!cur.ok)return{ok:false,error:'The current policy is not valid: '+cur.errors[0]};
  if(typeof by!=='string'||!by.trim())return{ok:false,error:'Who changed it is needed.'};
  if(!(typeof at==='number'&&isFinite(at))&&!(typeof at==='string'&&at.trim()))return{ok:false,error:'When it changed is needed.'};
  if(cur.value[field]===newValue)return{ok:false,error:'Nothing changed.'};
  const next=Object.assign({},cur.value);next[field]=newValue;
  const v=qcfPolicyValidate(next);
  if(!v.ok)return{ok:false,error:v.errors[0]};
  return{ok:true,entry:{field:field,old:cur.value[field],new:newValue,by:by.trim(),at:at},value:v.value};
}

// ── 2. Close authority ───────────────────────────────────────────────────
// in: {flow, user, total, received, reason, cause}. Out: {allowed, action:'close'|'ask'|'refuse', kind:'exact'|'short'|'over'|null,
// legacy, reason:<text>, notify:[roles]}. The 2 % short allowance is gone: only received === total is "exact", every other count is short or over.
// A checker never closes; an exact count is the checker ASKING and the QC manager (or the chain) closing; short and over also need reason + cause.
// notify: the QC manager, with a copy to the owners, for every close; an ask tells the QC manager.
function qcfCloseAuthority(o){
  const a=o!==null&&typeof o==='object'?o:{};
  if(a.flow!==2)return{allowed:false,action:'refuse',kind:null,legacy:true,reason:'Old PO: it keeps its own closing rules.',notify:[]};
  if(!_qcfWhole(a.total)||a.total<1||!_qcfWhole(a.received)||a.received<0)return{allowed:false,action:'refuse',kind:null,legacy:false,reason:'The total and the received count must be whole numbers.',notify:[]};
  const kind=a.received===a.total?'exact':(a.received<a.total?'short':'over');
  if(!qcfCanSee(a.user)||!qcfCanRecord(a.user))return{allowed:false,action:'refuse',kind:kind,legacy:false,reason:'This account cannot record or close QC.',notify:[]};
  if(!qcfCanCloseFull(a.user)){
    return{allowed:false,action:'ask',kind:kind,legacy:false,reason:'Ask the QC manager to close '+(kind==='exact'?'this PO.':'this PO ('+kind+').'),notify:['qc_manager']};
  }
  if(kind!=='exact'){
    const why=typeof a.reason==='string'?a.reason.trim():'';
    if(why.length<QCF_REASON_MIN)return{allowed:false,action:'refuse',kind:kind,legacy:false,reason:'A reason of at least '+QCF_REASON_MIN+' characters is needed to close a PO that is '+kind+'.',notify:[]};
    if(QCF_CLOSE_CAUSES.indexOf(a.cause)<0)return{allowed:false,action:'refuse',kind:kind,legacy:false,reason:'Choose a cause: '+QCF_CLOSE_CAUSES.join(', ')+'.',notify:[]};
  }
  return{allowed:true,action:'close',kind:kind,legacy:false,reason:'',notify:['qc_manager','owner'],fallback:!qcfHasRole(a.user,'qc_manager')};
}

// ── 3. Measurement tolerance ─────────────────────────────────────────────
// 1 inch over or under passes, more than 1 inch fails. Decimals are compared to 6 places so 32.1 - 31.1 is 1, not 1.0000000000000036.
function qcfMeasureCheck(spec,actual,tolInches){
  const tol=tolInches===undefined?QCF_POLICY_DEFAULTS.tolInch:tolInches;
  const good=function(n){return typeof n==='number'&&isFinite(n)&&n>0;};
  if(!good(spec)||!good(actual))return{ok:false,pass:false,diff:null,tol:null,reason:'The chart size and the measured size must be numbers above 0.'};
  if(typeof tol!=='number'||!isFinite(tol)||tol<0)return{ok:false,pass:false,diff:null,tol:null,reason:'The tolerance must be a number of inches, 0 or more.'};
  const diff=Math.round((actual-spec)*1e6)/1e6,pass=Math.abs(diff)<=tol;
  return{ok:true,pass:pass,diff:diff,tol:tol,reason:pass?'':(diff>0?'Over':'Under')+' the chart by '+Math.abs(diff)+' in (limit '+tol+' in).'};
}

// ── 4. Bundle checks ─────────────────────────────────────────────────────
// result: {bundle, checks:{<id>:{ok:true|false, note?, measures?:[{spec,actual}]}}}. All eight must be answered; a failed check needs a note
// of QCF_REASON_MIN+ characters; measured_pieces needs at least one measurement and its answer must agree with qcfMeasureCheck.
// Out: {ok, errors, passed, failed:[ids], missing:[ids]}. ok = the record is complete and consistent; passed = ok and nothing failed.
function qcfBundleValidate(result,tolInches){
  const errors=[],failed=[],missing=[];
  const r=result!==null&&typeof result==='object'&&!Array.isArray(result)?result:{};
  if(typeof r.bundle!=='string'&&!(_qcfWhole(r.bundle)&&r.bundle>=1))errors.push('The bundle number is needed.');
  const cs=r.checks!==null&&typeof r.checks==='object'?r.checks:{};
  QCF_CHECK_IDS.forEach(function(id){
    const c=Object.prototype.hasOwnProperty.call(cs,id)?cs[id]:null;
    if(c===null||typeof c!=='object'||typeof c.ok!=='boolean'){missing.push(id);return;}
    if(c.ok===false){
      failed.push(id);
      if(typeof c.note!=='string'||c.note.trim().length<QCF_REASON_MIN)errors.push(id+': a failed check needs a note of '+QCF_REASON_MIN+' characters or more.');
    }
    if(id==='measured_pieces'){
      const ms=Array.isArray(c.measures)?c.measures:[];
      if(!ms.length){errors.push('measured_pieces: at least one measured piece is needed.');return;}
      const allPass=ms.every(function(m){const x=qcfMeasureCheck(m&&m.spec,m&&m.actual,tolInches);return x.ok&&x.pass;});
      const bad=ms.some(function(m){return!qcfMeasureCheck(m&&m.spec,m&&m.actual,tolInches).ok;});
      if(bad)errors.push('measured_pieces: every measurement needs a chart size and a measured size.');
      else if(allPass!==c.ok)errors.push('measured_pieces: the answer does not match the measurements.');
    }
  });
  if(missing.length)errors.push('Not answered: '+missing.join(', ')+'.');
  return{ok:errors.length===0,errors:errors,passed:errors.length===0&&failed.length===0,failed:failed,missing:missing};
}
// ── 4b. Bundle check results, stored compactly (QC flow v1) ─────────────────────────────────────────────────
// The eight answers of ONE bundle live inside the bundle's own item in the lot's `bundles` list (the lot document and the receive entry both accept a list of at most 60 items
// with any shape inside, so no new rule is needed): k = one character per check in QCF_CHECK_IDS order ('1' passed, '0' failed), m = the measurements [[chart,measured],...],
// n = the notes of the failed checks {<check id>:text}, f = the fault type (a bundle that failed or is in doubt), ft = what the fault was (only when f is 'other'), d = 1 when the checker is in doubt.
// input {bundle, checks (as qcfBundleValidate), fault, doubt}. -> {ok, errors, value:{k,m,n?,f?,d?}, passed} ; value is merged into the bundle's {id,size,qty} item.
const QCF_CHECK_MEASURES_MAX=20;
function qcfBundleCheckEncode(input,tolInches){
  const a=input!==null&&typeof input==='object'&&!Array.isArray(input)?input:{};
  const v=qcfBundleValidate(a,tolInches);
  if(!v.ok)return{ok:false,errors:v.errors,value:null,passed:false};
  const errors=[],cs=a.checks,ms=cs.measured_pieces.measures;
  if(ms.length>QCF_CHECK_MEASURES_MAX)errors.push('At most '+QCF_CHECK_MEASURES_MAX+' measured pieces per bundle.');
  const doubt=a.doubt===true,passed=v.passed&&!doubt;
  const fn=passed?null:qcfFaultNormalize(a.fault);
  if(!passed&&!fn.ok)errors.push('A bundle that failed a check or is in doubt needs a fault type. '+fn.message);
  if(passed&&a.fault!==undefined&&a.fault!==null&&a.fault!=='')errors.push('A bundle that passed has no fault type.');
  if(errors.length)return{ok:false,errors:errors,value:null,passed:false};
  const val={k:QCF_CHECK_IDS.map(function(id){return cs[id].ok===true?'1':'0';}).join(''),m:ms.reduce(function(a,x){a.push(x.spec,x.actual);return a;},[])};   // FLAT [spec1,actual1,spec2,actual2,...]: Firestore refuses arrays inside arrays (found by the emulator run, 1 Jan 2027)
  const n={};
  v.failed.forEach(function(id){n[id]=String(cs[id].note).trim().slice(0,200);});
  if(v.failed.length)val.n=n;
  if(!passed){val.f=fn.type;if(fn.text)val.ft=fn.text;}
  if(doubt)val.d=1;
  return{ok:true,errors:[],value:val,passed:passed};
}
// The other way: a stored bundle item (or just its value) -> {ok, bundle, checks, fault, doubt, passed, errors}. The answer feeds qcfBundleValidate again.
function qcfBundleCheckDecode(item,tolInches){
  const bad=function(e){return{ok:false,errors:[e],bundle:null,checks:null,fault:'',doubt:false,passed:false};};
  const x=item!==null&&typeof item==='object'&&!Array.isArray(item)?item:null;
  if(!x||typeof x.k!=='string'||!/^[01]{8}$/.test(x.k))return bad('No stored checks on this bundle.');
  if(!Array.isArray(x.m)||x.m.length%2!==0||x.m.some(function(v){return typeof v!=='number';}))return bad('The stored measurements are not readable.');
  const n=x.n!==null&&typeof x.n==='object'&&!Array.isArray(x.n)?x.n:{},checks={};
  QCF_CHECK_IDS.forEach(function(id,i){
    const c={ok:x.k.charAt(i)==='1'};
    if(!c.ok&&typeof n[id]==='string')c.note=n[id];
    if(id==='measured_pieces')c.measures=x.m.filter(function(v,j){return j%2===0;}).map(function(v,j){return{spec:v,actual:x.m[2*j+1]};});
    checks[id]=c;
  });
  const doubt=x.d===1;let fault=typeof x.f==='string'?x.f:'';
  if(fault==='other'&&typeof x.ft==='string'&&x.ft)fault={type:'other',text:x.ft};
  const r={bundle:x.id!==undefined?x.id:undefined,checks:checks},v=qcfBundleValidate(Object.assign({},r,{bundle:r.bundle===undefined?'?':r.bundle}),tolInches);
  return{ok:v.ok,errors:v.errors,bundle:r.bundle,checks:checks,fault:fault,doubt:doubt,passed:v.passed&&!doubt};
}
// What the QC manager can decide about a bundle that was ticketed and never received. found = it turned up (the caller passes its number and size; nothing is
// counted here, the count of a found bundle is a lot like any other); remake = production makes the bundle again (recorded as expected later).
const QCF_BUNDLE_DECISIONS=Object.freeze(['hold','ask_production','close_short','found','remake']);
// A bundle that cannot be found: only the QC manager (or the chain after them) decides. `decision` is optional (older callers leave it out); when given it must be one
// of QCF_BUNDLE_DECISIONS. -> {ok, record} or {ok:false, error}.
function qcfMissingBundleDecision(o){
  const a=o!==null&&typeof o==='object'?o:{};
  if(!qcfCanCloseFull(a.by))return{ok:false,error:'Only the QC manager, or the Operations Manager or an owner when there is none, decides on a missing bundle.'};
  if(typeof a.po!=='string'||!a.po.trim())return{ok:false,error:'The PO is needed.'};
  if(typeof a.bundle!=='string'&&!(_qcfWhole(a.bundle)&&a.bundle>=1))return{ok:false,error:'The bundle number is needed.'};
  const why=typeof a.reason==='string'?a.reason.trim():'';
  if(why.length<QCF_REASON_MIN)return{ok:false,error:'A reason of at least '+QCF_REASON_MIN+' characters is needed.'};
  if(!(typeof a.at==='number'&&isFinite(a.at))&&!(typeof a.at==='string'&&a.at.trim()))return{ok:false,error:'When it was decided is needed.'};
  if(a.decision!==undefined&&QCF_BUNDLE_DECISIONS.indexOf(a.decision)<0)return{ok:false,error:'Choose what to do: '+QCF_BUNDLE_DECISIONS.join(', ')+'.'};
  const rec={type:'missing_bundle_decision',po:a.po.trim(),bundle:a.bundle,reason:why,by:qcfUserKey(a.by),byRole:qcfRoleOf(a.by),at:a.at};
  if(a.decision!==undefined)rec.decision=a.decision;
  return{ok:true,record:rec};
}

// ── 5. Rework log and undo ───────────────────────────────────────────────
// Shapes are exactly what the po_qc_entries rules accept (types 'rework' and 'rework_undo'; rules patch qc-v1). A fault is one of the
// eight checks, or 'other' (PROPOSAL: no fault list exists in the app today). A log is the list of entry documents, each with its document id
// added as `id` by the reader; an entry document itself carries no `id` field (the rules' key list does not allow it).
const QCF_FAULT_TYPES=Object.freeze(QCF_CHECK_IDS.concat(['other']));
// A fault is a plain type string, or {type:'other', text:'...'} (Ammar, mock comment: "Other" asks what it actually was). CANONICAL shape: a plain string for the eight checks
// (text given with them is ignored), {type:'other',text} for other. 'other' REQUIRES a text: trimmed, 3 to 60 characters; a longer one is refused, never cut.
// Where it is stored (the v2 rules: `fault` is a string of 1 to 40 characters, `note` a string of at most 200): the TYPE in `fault`, the text in `note` as "other: <text>";
// inside a bundle item (a list of any shape) as f:'other' + ft:<text>; on the rows kept on the PO as fault + faultText.
const QCF_FAULT_TEXT_MIN=3,QCF_FAULT_TEXT_MAX=60;
// -> {ok, type, text ('' unless other), message ('' when ok), value (the canonical shape)}
function qcfFaultNormalize(fault){
  const no=function(m){return{ok:false,type:'',text:'',message:m,value:null};};
  const isObj=fault!==null&&typeof fault==='object'&&!Array.isArray(fault);
  const type=isObj?fault.type:fault;
  if(typeof type!=='string'||QCF_FAULT_TYPES.indexOf(type)<0)return no('Choose a fault type: '+QCF_FAULT_TYPES.join(', ')+'.');
  if(type!=='other')return{ok:true,type:type,text:'',message:'',value:type};
  const t=isObj&&typeof fault.text==='string'?fault.text.trim():'';
  if(t.length<QCF_FAULT_TEXT_MIN)return no('For fault type other, write what the fault was (at least '+QCF_FAULT_TEXT_MIN+' characters).');
  if(t.length>QCF_FAULT_TEXT_MAX)return no('What the fault was is too long ('+t.length+' characters; '+QCF_FAULT_TEXT_MAX+' at most). Shorten it.');
  return{ok:true,type:'other',text:t,message:'',value:{type:'other',text:t}};
}
// A short label for a screen: 'fabric', or 'other: <text>'. '' when the fault is not valid.
function qcfFaultLabel(fault){
  const n=qcfFaultNormalize(fault);
  return n.ok?(n.type==='other'?'other: '+n.text:n.type):'';
}
// The text that goes to the `note` of an entry: 'other: <text>', or '' for any other type.
function qcfFaultNote(fault){const n=qcfFaultNormalize(fault);return n.ok&&n.type==='other'?'other: '+n.text:'';}
// The fault's note in front of the person's own note (the prefix is written once), inside the rules' 200 characters.
function qcfFaultComposeNote(fault,note){
  const f=qcfFaultNote(fault),n=typeof note==='string'?note.trim():'';
  return(f&&n.indexOf(f)!==0?f+(n?' \u00b7 '+n:''):n).slice(0,200);
}
const QCF_REWORK_ID_RE=/^(PO-\d{3,})-W-(\d{13})-([A-Za-z0-9]{4})$/;
const QCF_UNDO_TOTAL_MAX=100000;
function _qcfStamp(v){return typeof v==='number'&&isFinite(v)&&v>0&&Math.floor(v)===v;}
// PO-nnn-W-<13 digit ms>-<4 letters/digits>, or '' when a part is malformed
function qcfReworkId(poId,at,rand){
  return/^PO-\d{3,}$/.test(String(poId))&&/^\d{13}$/.test(String(at))&&/^[A-Za-z0-9]{4}$/.test(String(rand))?poId+'-W-'+at+'-'+rand:'';
}
// the undo's id: the original's id with -W- replaced by -U- (so there can be only one undo per original)
function qcfReworkUndoId(reworkId){return QCF_REWORK_ID_RE.test(String(reworkId))?String(reworkId).replace('-W-','-U-'):'';}
// The stamp fields every po_qc_entries document carries. ctx {by (user), byName, byUid, at, dev, po:{code,name,cutMaster,qcStartedAt}}.
// Needs ph-core.js (phDay). -> {ok, stamp} | {ok:false, error}
function _qcfEntryStamp(a,poId,total,type){
  const bad=function(e){return{ok:false,error:e};};
  if(!qcfCanRecord(a.by))return bad('This account cannot record rework.');
  if(typeof poId!=='string'||!/^PO-\d{3,}$/.test(poId))return bad('The PO is needed (PO-123).');
  if(!_qcfWhole(total)||total<1||total>QCF_UNDO_TOTAL_MAX)return bad('The quantity must be a whole number, 1 or more.');
  if(!_qcfStamp(a.at))return bad('When it was recorded is needed.');
  if(typeof a.byUid!=='string'||!a.byUid.trim())return bad('The signed-in user id is needed to stamp the entry.');
  const day=typeof phDay==='function'?phDay(a.at):null;
  if(!day)return bad('The day of the entry could not be worked out.');
  const st={poId:poId,type:type,status:'live',flow:2,by:qcfUserKey(a.by),byName:String(typeof a.byName==='string'&&a.byName.trim()?a.byName:qcfUserKey(a.by)).trim().slice(0,60),
    byUid:a.byUid.trim(),at:a.at,day:day,month:day.slice(0,7),dev:(typeof a.dev==='string'&&a.dev.trim()?a.dev.trim():'pc').slice(0,60),total:total};
  const po=a.po!==null&&typeof a.po==='object'?a.po:{};
  if(typeof po.code==='string'&&po.code)st.code=po.code.slice(0,60);
  if(typeof po.name==='string'&&po.name)st.article=po.name.slice(0,120);
  if(typeof po.cutMaster==='string'&&po.cutMaster)st.cutMaster=po.cutMaster.slice(0,60);
  if(typeof po.qcStartedAt==='number'&&po.qcStartedAt>=0)st.firstRecvAt=po.qcStartedAt;
  return{ok:true,stamp:st};
}
// in {poId, size, total (pieces), outcome:'fixed'|'failed', fault, note, rand (4 letters/digits), by, byName, byUid, at (ms), dev, po?}.
// failed => B-stock, and the fault is required; fixed => the fault key is absent. -> {ok, id, entry (the document), destination}
function qcfReworkEntry(o){
  const a=o!==null&&typeof o==='object'?o:{};
  const bad=function(e){return{ok:false,error:e};};
  if(!qcfCanRecord(a.by))return bad('This account cannot record rework.');
  if(typeof a.size!=='string'||!a.size.trim()||a.size.trim().length>10)return bad('The size is needed (10 characters at most).');
  if(a.outcome!=='fixed'&&a.outcome!=='failed')return bad('The outcome must be fixed or failed.');
  const sr=_qcfEntryStamp(a,a.poId,a.total,'rework');
  if(!sr.ok)return sr;
  const id=qcfReworkId(a.poId,a.at,a.rand);
  if(!id)return bad('An entry id could not be made (needs the PO, the time and four letters or digits).');
  const e=sr.stamp;e.size=a.size.trim();e.outcome=a.outcome;
  if(a.outcome==='failed'){
    const fn=qcfFaultNormalize(a.fault);
    if(!fn.ok)return bad('A piece that failed rework needs a fault type. '+fn.message);
    e.fault=fn.type;
  }
  const note=qcfFaultComposeNote(a.outcome==='failed'?a.fault:undefined,typeof a.note==='string'?a.note:'');
  if(note)e.note=note;
  return{ok:true,id:id,entry:e,destination:a.outcome==='failed'?'bstock':'barcode'};
}
// An undo points at the original, needs a reason, and is ADDED to the log: the original stays. One undo per original (its id is the original's
// with -U-). An undo cannot be undone. log = the entries so far (each with its id). in {target (original id), reason, by, byName, byUid, at, dev}.
// -> {ok, id, entry, log} (log = the old entries plus the new one)
function qcfReworkUndo(log,o){
  const a=o!==null&&typeof o==='object'?o:{},entries=Array.isArray(log)?log:[];
  const bad=function(e){return{ok:false,error:e};};
  if(!qcfCanRecord(a.by))return bad('This account cannot record rework.');
  const orig=entries.find(function(e){return e&&e.id===a.target;});
  if(orig&&orig.type==='rework_undo')return bad('An undo cannot be undone.');
  if(!orig||orig.type!=='rework')return bad('The entry to undo was not found.');
  if(orig.status!=='live')return bad('That entry is not live any more.');
  const id=qcfReworkUndoId(orig.id);
  if(!id)return bad('The entry to undo has an id that cannot be undone.');
  if(entries.some(function(e){return e&&(e.id===id||(e.type==='rework_undo'&&e.undoes===orig.id));}))return bad('That entry was already undone.');
  const why=typeof a.reason==='string'?a.reason.trim():'';
  if(why.length<QCF_REASON_MIN)return bad('A reason of at least '+QCF_REASON_MIN+' characters is needed to undo.');
  if(why.length>500)return bad('The reason is too long (500 characters at most).');
  const sr=_qcfEntryStamp(a,orig.poId,orig.total,'rework_undo');
  if(!sr.ok)return sr;
  const e=sr.stamp;e.undoes=orig.id;e.reason=why;
  return{ok:true,id:id,entry:e,log:entries.concat([Object.assign({id:id},e)])};
}
// Net pieces by "poId|size": {fixed, failed}, entries that were undone not counted. An undo of an unknown entry is listed in `orphans`; nothing is dropped from the log.
function qcfReworkNet(log){
  const entries=Array.isArray(log)?log:[],net={},orphans=[];
  const ids={},undone={};
  entries.forEach(function(e){if(e&&e.type==='rework'&&typeof e.id==='string')ids[e.id]=true;});
  entries.forEach(function(e){if(e&&e.type==='rework_undo'){if(ids[e.undoes]===true)undone[e.undoes]=true;else orphans.push(e.id);}});
  entries.forEach(function(e){
    if(!e||e.type!=='rework'||undone[e.id]===true||e.status==='void'||!_qcfWhole(e.total)||e.total<1)return;
    if(e.outcome!=='fixed'&&e.outcome!=='failed')return;
    const k=e.poId+'|'+e.size;
    if(!Object.prototype.hasOwnProperty.call(net,k))Object.defineProperty(net,k,{value:{fixed:0,failed:0},enumerable:true,writable:true,configurable:true});
    net[k][e.outcome]+=e.total;
  });
  return{net:net,orphans:orphans};
}
// The bundle numbers that have a ticket but were not received: tickets and received are lists of bundle numbers. -> sorted, no repeats.
function qcfMissingBundles(tickets,received){
  const have={};
  (Array.isArray(received)?received:[]).forEach(function(n){have[String(n)]=true;});
  const seen={},out=[];
  (Array.isArray(tickets)?tickets:[]).forEach(function(n){
    const k=String(n);
    if(have[k]===true||seen[k]===true)return;
    seen[k]=true;out.push(n);
  });
  return out.sort(function(x,y){return x<y?-1:x>y?1:0;});
}

// A NEW lot (flow 2) must name its bundles: one entry per bundle, {id, size, qty}, at most 60 (the v2 rules' lsM(bundles, 60)), no repeated id, every size
// in the lot's sizes. Older POs (no flow, or flow 1) keep the by-size path: {ok:true, legacy:true}. sizes = the lot's {size:qty} map (optional).
// -> {ok, legacy, error}. The by-size lot form (js/qc-dept.js, the "No bundle number (by size)" choice) is NOT changed here.
function qcfLotBundlesOk(flow,bundles,sizes){
  if(flow!==2)return{ok:true,legacy:true,error:''};
  const bad=function(e){return{ok:false,legacy:false,error:e};};
  if(!Array.isArray(bundles)||!bundles.length)return bad('A lot needs its bundle numbers: enter the bundle number of every bundle you count.');
  if(bundles.length>60)return bad('A lot lists at most 60 bundles.');
  const seen={},sz=sizes!==null&&typeof sizes==='object'&&!Array.isArray(sizes)?sizes:null;
  for(let i=0;i<bundles.length;i++){
    const b=bundles[i];
    if(b===null||typeof b!=='object'||Array.isArray(b))return bad('Bundle '+(i+1)+' is not a bundle.');
    const id=typeof b.id==='string'?b.id.trim():(_qcfWhole(b.id)&&b.id>=1?String(b.id):'');
    if(!id)return bad('Bundle '+(i+1)+' needs a bundle number.');
    if(Object.prototype.hasOwnProperty.call(seen,qcfBundleKey(id)))return bad('Bundle number '+id+' is in this lot twice.');
    seen[qcfBundleKey(id)]=true;
    if(typeof b.size!=='string'||!b.size.trim())return bad('Bundle '+id+' needs a size.');
    if(sz&&!Object.prototype.hasOwnProperty.call(sz,b.size))return bad('Bundle '+id+' is size '+b.size+', which is not in this lot.');
    if(!_qcfWhole(b.qty)||b.qty<1)return bad('Bundle '+id+': the quantity must be a whole number of at least 1.');
  }
  // Review lead 2: the bundles' pieces must add up, per size, to the lot's size totals (no size of the lot left without a bundle, no pieces beyond it).
  if(sz){
    const got={};
    bundles.forEach(function(b){got[b.size]=(got[b.size]||0)+b.qty;});
    const names=Object.keys(sz).filter(function(k){return Number(sz[k])>0;});
    for(let i=0;i<names.length;i++){
      const k=names[i],want=Number(sz[k]),have=got[k]||0;
      if(have!==want)return bad('The bundles of size '+k+' add up to '+have+' pcs, but the lot says '+want+' pcs of '+k+'. Make them match.');
    }
  }
  return{ok:true,legacy:false,error:''};
}
// Review lead 1 + review 2 (finding 2): the key a bundle number is compared by. Case, spaces and '#' do not count, a leading 'B' (the ticket's own bundleId, B521) and leading zeros
// do not count: 521, '521', ' 521 ', '#521', '0521', 'B521' and 'b0521' are ONE bundle.
function qcfBundleKey(id){
  let t=(typeof id==='string'?id:typeof id==='number'&&isFinite(id)?String(id):'').replace(/[\s#]+/g,'').toLowerCase();
  t=t.replace(/^b(?=\d)/,'');
  if(/^\d+$/.test(t))t=t.replace(/^0+(?=\d)/,'');
  return t;
}
// The bundle numbers already counted in the LIVE lots of a PO (void lots release theirs: a void + recount is the correction). lots = po_qc_lots rows. -> {key: lotId}
function qcfBundlesCounted(lots){
  const out={};
  (Array.isArray(lots)?lots:[]).forEach(function(l){
    if(!l||typeof l!=='object'||l.status!=='live'||!Array.isArray(l.bundles))return;
    l.bundles.forEach(function(b){const k=b&&typeof b==='object'?qcfBundleKey(b.id):'';if(k&&!Object.prototype.hasOwnProperty.call(out,k))out[k]=String(l.id||l.fbKey||'');});
  });
  return out;
}
// Review 2, finding 3: the live lots of a PO that were counted BY SIZE (no bundle numbers: the old way). lots = po_qc_lots rows. -> [lot ids].
function qcfOldStyleLots(lots){
  const out=[];
  (Array.isArray(lots)?lots:[]).forEach(function(l){
    if(!l||typeof l!=='object'||l.status!=='live')return;
    if(Array.isArray(l.bundles)&&l.bundles.length)return;
    out.push(String(l.id||l.fbKey||''));
  });
  return out;
}
// A NEW lot against what the PO already holds (lots, live only) and, when they were read, its bundle tickets (the `bundles` documents: bundleNumber, size, units).
// A bundle number already counted on a live lot is refused, whatever its spelling (two PCs, or the same PC twice, cannot count one bundle twice). Review 2, finding 2: when the PO HAS
// tickets, a number that is on none of them is refused too; the only way through is a bundle whose ticket was lost, counted with `nt:1` (no ticket) and a reason `nr` of at least
// QCF_REASON_MIN characters, by someone of the QC manager's chain (o.canNoTicket). With a ticket: a bundle typed with more pieces than its ticket, or under another size than its
// ticket, is refused. Over-counting the PO (more than was cut) is NOT refused here: that goes to the QC manager's close. -> '' | the sentence.
function qcfLotBundlesAgainst(bundles,lots,tickets,o){
  const list=Array.isArray(bundles)?bundles:[],have=qcfBundlesCounted(lots),tk={},opt=o!==null&&typeof o==='object'?o:{};
  (Array.isArray(tickets)?tickets:[]).forEach(function(t){
    if(!t||typeof t!=='object')return;
    const n=t.bundleNumber!==undefined&&t.bundleNumber!==null?t.bundleNumber:t.bundleId,k=qcfBundleKey(n);
    if(k&&!Object.prototype.hasOwnProperty.call(tk,k))tk[k]=t;
  });
  const hasTickets=opt.hasTickets===true||Object.keys(tk).length>0;   // item 9: a caller that read only the tickets of the counted numbers says whether the PO has ANY ticket
  for(let i=0;i<list.length;i++){
    const b=list[i],k=b&&typeof b==='object'?qcfBundleKey(b.id):'';
    if(!k)continue;
    const nm=String(b.id).trim(),tick=Object.prototype.hasOwnProperty.call(tk,k);
    if(Object.prototype.hasOwnProperty.call(have,k))return'Bundle '+nm+' was already counted on this PO (lot '+have[k]+'). Count it once; to correct it, void that lot with a reason and count it again.';
    if(b.nt===1){
      if(tick)return'Bundle '+nm+' has a ticket on this PO, so count it the normal way (not as a bundle with no ticket).';
      if(opt.canNoTicket!==true)return'Bundle '+nm+' is not on the bundle tickets of this PO. Only the QC manager can count a bundle whose ticket was lost; ask the QC manager.';
      if(typeof b.nr!=='string'||b.nr.trim().length<QCF_REASON_MIN)return'Bundle '+nm+' has no ticket: give a reason of at least '+QCF_REASON_MIN+' characters (why the ticket is missing).';
      continue;
    }
    if(hasTickets&&!tick)return'Bundle '+nm+' is not on the bundle tickets of this PO. Check the number. If its ticket was really lost, ask the QC manager to count it as a bundle with no ticket, with a reason.';
    if(tick){
      const t=tk[k],units=Number(t.units);
      if(typeof t.size==='string'&&t.size&&t.size!==b.size)return'Bundle '+nm+' is size '+t.size+' on its ticket, not '+b.size+'.';
      if(isFinite(units)&&units>=1&&b.qty>units){
        // Item 4: more pieces than the ticket says are recorded by the QC manager's chain only, with a reason (xs:1 + xr inside the bundle item)
        if(b.xs!==1)return'Bundle '+nm+': '+b.qty+' pcs typed, but its ticket says '+units+' pcs. If the extra pieces are real, ask the QC manager to record them with a reason.';
        if(opt.canNoTicket!==true)return'Bundle '+nm+': '+b.qty+' pcs typed, but its ticket says '+units+' pcs. Only the QC manager can record extra pieces; ask the QC manager.';
        if(typeof b.xr!=='string'||b.xr.trim().length<QCF_REASON_MIN)return'Bundle '+nm+': '+b.qty+' pcs typed, but its ticket says '+units+' pcs. Give a reason of at least '+QCF_REASON_MIN+' characters for the extra pieces.';
      }
    }
  }
  return'';
}
// The people who get the bell when a PO is closed at QC (by ROLE, not by name): the QC manager, the Operations Manager and the owners, in the order of
// QCF_PEOPLE. The v2 rules' qcBellOk allows exactly these four logins and four bells in one batch. `except` (a login) is left out.
function qcfBellRecipients(except){
  const ex=qcfUserKey(except);
  return Object.keys(QCF_PEOPLE).filter(function(k){return k!==ex&&(qcfHasRole(k,'qc_manager')||qcfHasRole(k,'ops_manager')||qcfHasRole(k,'owner'));});
}

// ── 6. QC due date (derived, read-only) ──────────────────────────────────
const QCF_CAL=Object.freeze({offWeekdays:Object.freeze([0])});   // Mon-Sat work; Sunday is off (no public holidays)
// day + n working days (default the delay target, 3). Needs ph-core.js. Out: 'YYYY-MM-DD' or null.
function qcfAddWorkdays(liveDay,n){
  const k=n===undefined?QCF_POLICY_DEFAULTS.delayTargetDays:n;
  let d=phDay(liveDay);
  if(d===null||!_qcfWhole(k)||k<0||k>3650)return null;
  for(let i=0;i<k;i++){d=phWorkdayNext(phDayAdd(d,1),QCF_CAL);if(d===null)return null;}
  return d;
}
// The QC clock starts at the FIRST LOT date (the earliest live po_qc_lots `day`, else its `at`; ph-write.js phQcBuildLot) + the delay target in working days
// (Sundays off). With no lot yet there is NO due date and nothing can be late: there is no cut-lock or cut-date fallback (1 Jan 2027, coordinator's pick).
// qcfDueDate(firstLotDay,policy) -> 'YYYY-MM-DD', or null when there is no first lot (or it is not a day).
const QCF_NOT_STARTED_LABEL='Starts when the first lot arrives';
function qcfDueDate(firstLotDay,policy){const p=qcfPolicyValidate(policy);const f=firstLotDay===undefined||firstLotDay===null||firstLotDay===''?null:phDay(firstLotDay);return f?qcfAddWorkdays(f,p.ok?p.value.delayTargetDays:QCF_POLICY_DEFAULTS.delayTargetDays):null;}
// qcfDueStatus(firstLotDay,today,policy): no first lot -> {due:null,status:'not_started',daysLeft:null,label}. Otherwise 'ok' | 'amber' (working days since the FIRST LOT >= the
// delay target, 3) | 'red' (calendar days since the FIRST LOT >= stuckDays: red counts from the first lot too, not from any live or cut day).
function qcfDueStatus(firstLotDay,today,policy){
  const f=firstLotDay===undefined||firstLotDay===null||firstLotDay===''?null:phDay(firstLotDay);
  if(!f)return{due:null,status:'not_started',daysLeft:null,label:QCF_NOT_STARTED_LABEL};
  const p=qcfPolicyValidate(policy),pol=p.ok?p.value:QCF_POLICY_DEFAULTS;
  const wd=phWorkdaysBetween(f,today,QCF_CAL),cd=phDaysBetween(f,phDay(today));
  if(wd===null||cd===null)return{status:null,workdays:null,days:null,due:null};
  const status=cd>=pol.stuckDays?'red':(wd>=pol.delayTargetDays?'amber':'ok');
  return{status:status,workdays:wd,days:cd,due:qcfAddWorkdays(f,pol.delayTargetDays)};
}

// ── 7. The roster and the PIN (logic only) ────────────────────────────────
// PINs belong to a PERSON (an employee id), not to a login: the two department accounts are shared by several people and each save is
// stamped with the person who did it. A station account (QCF_PEOPLE qcteam / packing) is where a person signs in; the roster says who may act under which.

/* ===== QC ROSTER: PLACEHOLDER DATA (one block; tests/name-guard-allow.json counts its names) ============================================
   employee id -> {name, role:'qc_checker'|'packing'|'qc_manager', stations:[login the person may act under]}.
   THE KEYS BELOW ARE THE REAL employees/{id} document ids (js/hrm.js keeps the id in employees/{id}._id; staff_directory/{id} uses the same id). The roles and
   stations are read from the owner's notes (roles-not-names-plan). The Packing Team is Faizan and Basit only (a third packer is pending Ammar's answer).
   netlify/lib/qc-pin-core.js holds the same block (a drift test compares them). ================================================================ */
/* transition: personal logins (review lead 3, 1 Jan 2027). With the switch on, Haris's and Faizan's OWN logins (haris, faizan) need a PIN stamp like every save, and the
   QC Team / Packing Team logins are usable only once the station logins are wanted (their rows and lists are in the branch, and switch-gated: js/qc-v1-write.js). So, for the transition only, the person whose own login it is may also stamp
   under it: QCF_TRANSITION_PERSONAL = {employee id: that person's own login}. It opens NO new right (both logins already act as QC checkers today; only the person
   who owns the login can stamp there). TO REMOVE once everybody works on the station logins: set it to {} (here AND in netlify/lib/qc-pin-core.js; a test holds them equal). */
const QCF_TRANSITION_PERSONAL=Object.freeze({'zCuTdnXxgp0LfQbWZ2d8':'haris','EgngetnoSn4o5lX0o6sa':'faizan'});
function _qcfTp(id,list){const x=QCF_TRANSITION_PERSONAL[id];return Object.freeze(x?list.concat([x]):list);}
const QCF_ROSTER=Object.freeze({
  'zCuTdnXxgp0LfQbWZ2d8':   Object.freeze({name:'Haris',   role:'qc_checker',stations:_qcfTp('zCuTdnXxgp0LfQbWZ2d8',['qcteam'])}),
  'rYUYvHOW5d99nCQUTFYI':    Object.freeze({name:'Rida',    role:'qc_checker',stations:Object.freeze(['qcteam'])}),
  '1ATslTw0wPhTANjZXrRo':   Object.freeze({name:'Usman',   role:'qc_checker',stations:Object.freeze(['qcteam'])}),
  'qtfh2MUMV0n0L8elTr4f':Object.freeze({name:'Shahmeer',role:'qc_manager',stations:Object.freeze(['qcteam','shahmeer'])}),
  'EgngetnoSn4o5lX0o6sa':  Object.freeze({name:'Faizan',  role:'packing',   stations:_qcfTp('EgngetnoSn4o5lX0o6sa',['packing'])}),
  '23emq8kecqo1G7P7eO68':   Object.freeze({name:'Basit',   role:'packing',   stations:Object.freeze(['packing'])})
});
/* ===== end of the roster ==================================================================================================================== */
const QCF_ROSTER_ROLES=Object.freeze(['qc_checker','packing','qc_manager']);
const QCF_EMP_ID_RE=/^[A-Za-z0-9][A-Za-z0-9_-]{2,39}$/;
function qcfEmployeeOk(id){return typeof id==='string'&&QCF_EMP_ID_RE.test(id)&&Object.prototype.hasOwnProperty.call(QCF_ROSTER,id);}
// -> a copy {employeeId, name, role, stations} or null. Own-property lookups only.
function qcfPerson(id){
  if(!qcfEmployeeOk(id))return null;
  const r=QCF_ROSTER[id];
  return{employeeId:id,name:r.name,role:r.role,stations:r.stations.slice()};
}
function qcfEmployeeIds(){return Object.keys(QCF_ROSTER);}
// May this person act under this login (a station, or their own login for the manager)?
function qcfMayActUnder(id,station){const p=qcfPerson(id),k=qcfUserKey(station);return!!p&&k!==''&&p.stations.indexOf(k)>-1;}
// Who may set or reset the PIN of this person: a manager of the chain (QC manager, Operations Manager, owner) for anybody on the floor; the
// QC manager's OWN PIN only the Operations Manager or an owner (a QC manager cannot reset themself back in). (Coordinator's pick, 1 Jan.)
function qcfCanManagePin(caller,employeeId){
  const p=qcfPerson(employeeId);
  if(!p||!qcfCanReset(caller))return false;
  if(p.role!=='qc_manager')return true;
  return qcfHasRole(caller,'ops_manager')||qcfHasRole(caller,'owner');
}
// Where the PIN is required: on a shared station and for a personal checker login. A manager's own login (QC manager, Operations Manager, owner) names the person
// already; a stamp they do bring is still checked and kept.
function qcfStampRequired(user){const r=qcfRoleOf(user);return r==='qc_station'||r==='packing_station'||r==='qc_checker';}
// "Haris (QC Team)": what goes in every byName (the rules allow 60 characters there).
function qcfStampByName(person,station){
  const k=qcfUserKey(station),lab=Object.prototype.hasOwnProperty.call(QCF_STATION_LABELS,k)?QCF_STATION_LABELS[k]:'';
  const n=person&&typeof person.name==='string'?person.name:'';
  return(lab?n+' ('+lab+')':n).slice(0,60);
}
// "[emp EMP-...]": the person's id at the end of a note (entries keep it there: the rules have no other field for it).
function qcfStampTag(employeeId){return'[emp '+employeeId+']';}
// The payload of a stamp the server signed (netlify/functions/qc-pin.js): {employeeId, name, role, station, iat, exp}. The SIGNATURE cannot be checked in the
// browser, so this checks SHAPE, PERSON, STATION and WINDOW only ("recorded, not proven": the server-verified proof is a later step).
// o = {station (the login that is saving), now (ms), required (true: a missing stamp is refused)}. -> {ok, none, person, byName, tag} | {ok:false, error}
function qcfStampCheck(payload,o){
  const a=o!==null&&typeof o==='object'?o:{};
  const bad=function(e){return{ok:false,error:e};};
  if(payload===undefined||payload===null){
    return a.required===true?bad('Enter your PIN first: every save is recorded under the name of the person who does it.'):{ok:true,none:true,person:null,byName:'',tag:''};
  }
  const again='Your PIN check has run out (it lasts 5 minutes) or does not fit. Enter your PIN again.';
  if(typeof payload!=='object'||Array.isArray(payload))return bad(again);
  const p=qcfPerson(payload.employeeId);
  if(!p||payload.name!==p.name||payload.role!==p.role)return bad('This PIN check does not belong to anyone on the QC list. Enter your PIN again.');
  if(qcfUserKey(payload.station)===''||qcfUserKey(payload.station)!==qcfUserKey(a.station))return bad('This PIN check was made on another login ('+String(payload.station).slice(0,40)+'). Enter your PIN again on this one.');
  if(!qcfMayActUnder(p.employeeId,a.station))return bad(p.name+' does not work under this login.');
  if(!_qcfStamp(payload.iat)||!_qcfStamp(payload.exp)||!_qcfStamp(a.now)||!(payload.exp>a.now)||payload.iat>a.now+60000)return bad(again);
  return{ok:true,none:false,person:p,byName:qcfStampByName(p,a.station),tag:qcfStampTag(p.employeeId)};
}

const QCF_PIN_ITER=100000;
function qcfPinFormatOk(pin){return typeof pin==='string'&&/^\d{4,6}$/.test(pin);}   // 4 to 6 digits (PROPOSAL)
// THE LOCK RULE (mirror of judge() in netlify/lib/qc-pin-core.js; tests/qc-pin-fn.test.js fails on any drift). A WRONG try is remembered for 24 hours as a timestamp
// (`tries`, at most QCF_PIN_DAY_CAP of them). A RIGHT PIN erases nothing. pinLockAfter (6) wrong inside 15 minutes lock the PIN for 15 minutes; QCF_PIN_DAY_CAP (25)
// wrong inside 24 hours lock it until a manager resets it. Why: checkers type the PIN at every save, and the first rule (5 wrong in a rolling day) locked honest ones.
const QCF_PIN_SHORT_MS=15*60*1000,QCF_PIN_LOCK_MS=15*60*1000,QCF_PIN_DAY_MS=24*60*60*1000,QCF_PIN_DAY_CAP=25;
// A PIN anyone would try first (mirror of obviousPin in netlify/lib/qc-pin-core.js): all one digit, a run up or down (may wrap 9 to 0), a pair or triple repeated.
const QCF_PIN_OBVIOUS_MESSAGE='That PIN is too easy to guess (all one digit, a run like 1234 or 4321, or a repeated pair). Choose another.';
function qcfPinObvious(pin){
  if(!qcfPinFormatOk(pin))return false;
  const d=pin.split('').map(Number),n=d.length;
  if(d.every(function(x){return x===d[0];}))return true;
  const st=(d[1]-d[0]+10)%10;
  if((st===1||st===9)&&d.every(function(x,i){return i===0||(x-d[i-1]+10)%10===st;}))return true;
  return[2,3].some(function(p){return n>p&&n%p===0&&d.every(function(x,i){return x===d[i%p];});});
}
// kdf(pin, salt, iterations) -> Promise<hex string>. The screen passes WebCrypto PBKDF2; a test passes node crypto. The salt is per person.
async function qcfPinHash(pin,salt,kdf,iter){
  if(!qcfPinFormatOk(pin))throw new Error('A PIN is 4 to 6 digits.');
  if(typeof salt!=='string'||salt.length<16)throw new Error('The salt must be at least 16 characters.');
  if(typeof kdf!=='function')throw new Error('A key-derivation function is needed.');
  const h=await kdf(pin,salt,iter||QCF_PIN_ITER);
  if(typeof h!=='string'||!h)throw new Error('The key-derivation function must return a hex string.');
  return h;
}
function _qcfSame(a,b){   // compares every character, whatever the first difference
  if(typeof a!=='string'||typeof b!=='string')return false;
  let d=a.length^b.length;
  for(let i=0;i<Math.max(a.length,b.length);i++)d|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);
  return d===0;
}
// A new record: {employeeId, salt, hash, iter, fails:0, lockedAt:null, lockUntil:null, tries:[]}.
async function qcfPinSet(employeeId,pin,salt,kdf){
  if(!qcfEmployeeOk(employeeId))throw new Error('This person is not on the QC list, so cannot hold a QC PIN.');
  return{employeeId:employeeId,salt:salt,hash:await qcfPinHash(pin,salt,kdf),iter:QCF_PIN_ITER,fails:0,lockedAt:null,lockUntil:null,tries:[]};
}
// PIN lock clamp (review 7, C2): the request time is raised to the newest try on record, so a try stamped later than this request (parallel or out-of-order requests) is never dropped.
// Same function as clampAt in netlify/lib/qc-pin-core.js.
function _qcfPinClamp(record,at){
  let m=at;const r=record!==null&&typeof record==='object'?record:{};
  (Array.isArray(r.tries)?r.tries:[]).concat([r.failAt,r.lockedAt]).forEach(function(x){if(_qcfWhole(x)&&x>m)m=x;});
  return m;
}
// The rule, pure. `right`: did the typed PIN match. -> {ok, result:'ok'|'wrong'|'locked', record}. A locked record refuses even the right PIN and counts nothing; a timed
// lock that has run out is cleared first (the tries stay). A record from the first rule (fails + failAt, no tries) is read as `fails` tries at failAt; an old lockedAt
// with no lockUntil stays a lock a manager must reset.
function qcfPinJudge(record,right,at0,pinLockAfter){
  const at=_qcfPinClamp(record,at0);
  const lim=pinLockAfter===undefined?QCF_POLICY_DEFAULTS.pinLockAfter:pinLockAfter;
  let r=record;
  if(r.lockedAt!==null&&r.lockedAt!==undefined){
    if(_qcfWhole(r.lockUntil)&&at>=r.lockUntil)r=Object.assign({},r,{lockedAt:null,lockUntil:null});
    else return{ok:false,result:'locked',record:record};
  }
  if(right)return{ok:true,result:'ok',record:Object.assign({},r)};   // a right PIN erases no wrong tries
  let t=Array.isArray(r.tries)?r.tries.filter(_qcfWhole):(_qcfWhole(r.fails)&&r.fails>0&&_qcfWhole(r.failAt)?new Array(Math.min(r.fails,QCF_PIN_DAY_CAP)).fill(r.failAt):[]);
  t=t.filter(function(x){return at-x<QCF_PIN_DAY_MS&&x<=at;}).concat([at]).slice(-QCF_PIN_DAY_CAP);
  const short=t.filter(function(x){return at-x<QCF_PIN_SHORT_MS;}).length;
  const next=Object.assign({},r,{tries:t,fails:t.length,failAt:at});
  if(t.length>=QCF_PIN_DAY_CAP)return{ok:false,result:'locked',record:Object.assign(next,{lockedAt:at,lockUntil:null})};
  if(short>=lim)return{ok:false,result:'locked',record:Object.assign(next,{lockedAt:at,lockUntil:at+QCF_PIN_LOCK_MS})};
  return{ok:false,result:'wrong',record:next};
}
// -> {ok, result:'ok'|'wrong'|'locked'|'no_pin', record:<new record>, log:{employeeId,at,result,fails}}. The record is never changed in place.
async function qcfPinCheck(record,pin,kdf,at0,pinLockAfter){
  const r=record!==null&&typeof record==='object'?record:null;
  const at=_qcfPinClamp(r,at0);
  const out=function(result,rec,ok){return{ok:ok===true,result:result,record:rec,log:{employeeId:rec?rec.employeeId:'',at:at,result:result,fails:rec?rec.fails:0}};};
  if(!r||typeof r.hash!=='string'||!r.hash)return out('no_pin',r);
  if(r.lockedAt!==null&&r.lockedAt!==undefined&&!(_qcfWhole(r.lockUntil)&&at>=r.lockUntil))return out('locked',r);
  let h='';
  try{h=await qcfPinHash(pin,r.salt,kdf,r.iter);}catch(e){h='';}
  const j=qcfPinJudge(r,!!h&&_qcfSame(h,r.hash),at,pinLockAfter);
  return out(j.result,j.record,j.ok);
}
// Reset: only a manager of the chain, and the QC manager's own PIN only the Operations Manager or an owner. The lock and the count clear and the PIN is
// blanked: the person sets a new one. -> {ok, record, log:{employeeId,at,result:'reset',by}} or {ok:false, error}.
function qcfPinReset(record,by,at){
  const r=record!==null&&typeof record==='object'?record:null;
  if(!r)return{ok:false,error:'There is no PIN record to reset.'};
  if(!qcfCanManagePin(by,r.employeeId))return{ok:false,error:'Only the QC manager, or the Operations Manager or an owner, resets a PIN; the QC manager\'s own PIN only the Operations Manager or an owner.'};
  if(!_qcfStamp(at))return{ok:false,error:'When it was reset is needed.'};
  return{ok:true,record:Object.assign({},r,{hash:'',fails:0,lockedAt:null,lockUntil:null,tries:[]}),log:{employeeId:r.employeeId,at:at,result:'reset',by:qcfUserKey(by)}};
}
