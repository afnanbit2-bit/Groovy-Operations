/* ─────────────────────────────────────────────────────────────────────────
   js/hrm-db.js — the HRM second database (named Firestore database `hrm`, same project).
   Plan: groovy-project-files/hrm/second-db/PLAN.md.

   FLAG, ON BY DEFAULT since cutover (HRMDB_ENABLED=true). localStorage 'gv_hrm_db'='0' forces OFF for one browser (QA / kill switch). With the flag off nothing here touches window.doc / window.collection and
   `hdb` is just `db`: behaviour is byte-identical to before. To try it locally set
   localStorage 'gv_hrm_db' = '1' (needs database `hrm` + its rules to exist). Cutover = flip
   HRMDB_ENABLED below in a deploy.

   Loaded as a classic script BEFORE the Firebase module bootstrap in index.html, which then:
     1. calls hrmDbEnabled() to decide whether to create the second handle (window.hrmdb),
     2. calls hrmDbInstall(window) once window.db / doc / collection exist.
   So this file defines functions only; it never reads window.db at load time.

   Routing: when ON, doc(db, X, ...) / collection(db, X, ...) with X (first path segment) in
   HRMDB_COLLECTIONS return a ref in `hrm`. Every other call is untouched. A ref carries its own
   database, so getDoc / getDocs / onSnapshot / setDoc / query(...) on it need no change.
   A transaction or batch must use ONE database for all its refs: HRM-only ones pass `hdb`
   (= hrmdb when ON, else db); tests/hrm-db.test.js fails if one passes `db` with a moved name.
   hrm_notifications is NOT moved (13 writers, mixed batches with pos/bundles/patterns).
   ───────────────────────────────────────────────────────────────────────── */

const HRMDB_ENABLED=true;
const HRMDB_LS_KEY='gv_hrm_db';
const HRMDB_DATABASE_ID='hrm-db';

// Collections that live in database `hrm` when the flag is on (PLAN.md "What moves" + the new ones).
const HRMDB_COLLECTIONS=[
  'employees','payslips','payroll_runs','hrm_policies','hrm_policy_public','hrm_public','leave_adjustments',
  'hrm_discounts','increment_logs','staff_directory','employee_purchases','pay_rates','piece_paid',
  'advance_requests','loans','policy_change_log','attendance_excuses','overtime_approvals',
  'attendance_corrections','leave_requests','employee_exits','attendance_requests','purchase_prices',
  'announcements','announcement_reads','kiosk_requests','shift_requests','job_openings','job_applicants',
  'interviews','onboarding_tasks','loan_requests','loan_limits'
];
const HRMDB_SET=new Set(HRMDB_COLLECTIONS);

// The database every HRM-only transaction / batch uses. Set by hrmDbInstall(); until then it is unset
// (nothing runs before the bootstrap has called it).
let hdb;

function hrmDbEnabled(){
  try{
    if(typeof localStorage!=='undefined'){
      const v=localStorage.getItem(HRMDB_LS_KEY);
      if(v==='0')return false;   // QA / kill switch for one browser: forces OFF
      if(v==='1')return true;
    }
  }catch(e){}
  return HRMDB_ENABLED;
}

// Is this collection / document path (first segment) one of the moved ones?
function hrmDbIsMoved(path){
  if(typeof path!=='string')return false;
  const i=path.indexOf('/');
  return HRMDB_SET.has(i<0?path:path.slice(0,i));
}

// The pure routing decision: which database does doc/collection(first, path, ...) belong to?
function hrmDbPick(first,path,defaultDb,hrmDb){
  return(first===defaultDb&&hrmDb&&hrmDbIsMoved(path))?hrmDb:first;
}

// Called by the bootstrap once window.db, doc and collection exist. Returns true when routing was installed.
function hrmDbInstall(win){
  const hrm=win.hrmdb;
  if(!hrmDbEnabled()||!hrm){hdb=win.db;return false;}
  hdb=hrm;
  const dflt=win.db;
  ['doc','collection','collectionGroup'].forEach(n=>{
    const orig=win[n];
    if(typeof orig!=='function'||orig.__hrmDbRouted)return;
    const wrapped=function(first,path){
      const args=Array.prototype.slice.call(arguments);
      // collectionGroup(db, id) names a collection id, not a path: same single-segment test.
      args[0]=hrmDbPick(first,path,dflt,hrm);
      return orig.apply(this,args);
    };
    wrapped.__hrmDbRouted=true;
    win[n]=wrapped;
  });
  return true;
}
