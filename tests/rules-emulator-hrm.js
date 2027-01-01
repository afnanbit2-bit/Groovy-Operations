/* ─────────────────────────────────────────────────────────────────────────
   tests/rules-emulator-hrm.js — the Phase A (Dec 2026) HRM rules, run in the
   REAL Firestore emulator:

     employees        DELETE narrowed to owners (create / update unchanged)
     payslips         the single write rule split into create / update /
                      delete, so an EXTERNALLY paid slip ("record an earlier
                      payment", paidExternally == true) is owners-only to
                      create, never updatable, owners-only to delete
     staff_directory  new, small, non-sensitive mirror of the employee record
     payslips (B)     Phase B (Dec 2026): a PAID ordinary slip is never updated
                      again (part 3d); draft -> approved -> paid is unchanged
     hrm_policies (C) Phase C (Dec 2026): update and delete are owners' only (managers
                      keep create, for the default seed)                      (part 5a)
     loans (C)        every new loan must carry the calculated shape (an old, cached
                      client's legacy-shaped loan is refused), Mustafa asks (pending),
                      owners approve / reject, Mustafa keeps pause, resume and what
                      marking a payslip paid writes                          (part 5b)
     hrm_discounts    new: the discount ladder mirrored for Phase D; written only by
                      an owner and only as a copy of the policy ladder       (part 5c)
                      Part 5e replays what the app's OWN Phase C writers write (js/loans-policy.js,
                      js/policy-engine-c.js, js/hrm.js pause / resume / mark-paid) through these rules.
                      Part 5d is the differential against the pre-Phase-C rules
                      (PHASEC_OLD_RULES_FILE, else git show d9c9435).
     employee_purchases (D) Phase D (Dec 2026): employees buy at the staff price. Umair, Mustafa and the
                      owners RECORD (one shape, every price / discount / grade judged against the stored
                      product, ladder and directory with get()); five update transitions each limited to
                      its own fields (ERP confirm, void, billing, credit applied, ERP return); billing and
                      credits only in the same commit that turns the person's payslip paid; no delete ever.
                      Also: employees and payslips READ narrowed by one person (Umair), staff_directory READ
                      widened by one (Mustafa).  Part 6 (every test is named "D: ...", so T_ONLY='^D:' runs
                      only it): 6a create, 6b update, 6c billing + credits, 6d delete, 6e reads, 6f the
                      payslip fields, 6g the access budget (the EMULATOR's only: it does not count getAfter()), 6h what the app's OWN Phase D writers
                      write (js/purchases.js, js/payroll-individual.js over js/hrm.js) replayed through the
                      rules as the real people, 6i the differential against the Phase C rules
                      (PHASED_OLD_RULES_FILE, else git show 9bc7e78): only the intended changes differ.

   Not a *.test.js on purpose: it needs firebase-tools, the emulator and Java,
   and CI installs nothing (the zero-new-deps line), so tests/run.js must not
   pick it up. Run it by hand whenever those rules change:

     mkdir -p /tmp/emu && cd /tmp/emu && npm init -y >/dev/null
     npm install firebase-tools@13 @firebase/rules-unit-testing firebase
     cd <repo> && EMU_DEPS=/tmp/emu/node_modules \
       /tmp/emu/node_modules/.bin/firebase emulators:exec --only firestore \
       --project demo-hrm "node tests/rules-emulator-hrm.js"

   Environment:
     RULES_FILE=<path>      test a different ruleset (used for revert checks)
     D_FAILFAST=1           stop at the FIRST failing test (revert checks: one named failure is all that is needed)
     EMU_PROJECT=<id>       the project id to use (default demo-hrm); a revert check running several copies against one emulator gives each its own
     T_ONLY=<regex>         run only the tests whose name matches (revert checks; the
                            differentials run only if the regex matches 'zero unintended')
     PHIST_SRC=<path>       a scratch copy of js/payroll-history.js (revert checks of part 3c)
     OLD_RULES_FILE=<path>  the ruleset the differential compares against;
                            without it, `git show 47d5543:firestore.rules`
                            (main before Phase A). If neither is readable the
                            differential part is SKIPPED and says so.

   The demo- project id keeps the emulator offline: nothing here can reach
   groovy-gatepass. All names are invented ("Employee A", usernames emp-a):
   the repository is public and no real person appears here.

   Directory entries and the earlier-payment payslip are built by the small
   builders below, which follow the decisions document field for field. When
   js/staff-directory.js exists, part 3b ALSO builds an entry with the app's
   own sdEntryFor and requires the rules to accept it (skipped, and said, when
   the file is absent), so the rule and the client that has to satisfy it are
   tested together. Part 3c does the same for the earlier-payment slip: it is
   built by js/payroll-history.js's own payEarlierCheck (over the real
   js/hrm.js), so a field change there fails here, not only in production.

   This checks the rules FILE. What the Firebase Console has published is a
   separate question only the human can answer.
   ───────────────────────────────────────────────────────────────────────── */
const fs=require('fs');
const path=require('path');
const {execSync}=require('child_process');
const REPO=path.join(__dirname,'..');
// The emulator packages live outside the repo (see above); resolve them from
// EMU_DEPS, else from wherever the command is run.
const dep=p=>require(require.resolve(p,{paths:[process.env.EMU_DEPS,process.cwd()].filter(Boolean)}));
const {initializeTestEnvironment,assertSucceeds,assertFails}=dep('@firebase/rules-unit-testing');
const {doc,setDoc,updateDoc,getDoc,deleteDoc,getDocs,collection,writeBatch,runTransaction,query,orderBy}=dep('firebase/firestore');

const P=(uid,u)=>({uid:'u-'+uid,email:u+'@groovy.op',u,name:u.toUpperCase()});
const AFNAN=P('afnan','afnan'),AMMAR=P('ammar','ammar');                  // owners
const MUSTAFA=P('mustafa','mustafa'),ARFAT=P('arfat','arfat');            // managers (Mustafa also pays slips)
const UMAIR=P('umair','umair');                                           // the one non-owner who reads the directory
const UZAIB=P('uzaib','uzaib');                                           // a viewer-role person (cutting floor)
const RAEES=P('raees','raees');                                           // the store role
const WORKER=P('worker','emp-a');                                         // an ordinary worker account
const QA={uid:'8TKOO3GKhBb0NSEEK15LFTIAshI2',email:'claude@groovy.op',u:'claude',name:'Claude'};

// Changes that landed in firestore.rules AFTER the old rulesets the Phase D and Phase E differentials compare against (9bc7e78 / 7957054). Each cell was
// read and is intended (15 Dec 2026): the answers below are EXACT per persona, so any other change in these paths still fails. Cell order: get, list, create
// (a junk payload), update ({zzz:1}), delete.
//   PO flow Phase 4 (pos): create / update / delete were any signed-in user. Now delete is owners + Mustafa; Kashif (uzaib) can no longer create or update with a
//     junk payload (he writes only the entry save, make-live, the classic cut of a legacy PO and a printLog append - tests/rules-emulator-poflow.js).
//   Gate Pass Publish B (gatepasses, returns, gatepass_edit_requests): the open `write: signedIn()` is gone - a junk create or update is refused for everyone, a
//     return can never be deleted, a pass / request only by an owner (afnan, ammar).
//   New collections (nothing there before = default deny): fulfillment_settings, project_denim_returns (+ events), project_denim_settings, gp_parties, gp_settings
//     read by every signed-in account (QA included); courier_returns (+ events) read by afnan, ammar, mustafa, umair and QA. Writes refused for a junk probe.
const _LT_ALLOK='ok,ok,ok,ok,ok',_LT_NONE='no,no,no,no,no',_LT_RD='ok,ok,no,no,no';
function laterExpected(full,w){
  const u=w==='anon'?'anon':w.u;
  const open=['/fulfillment_settings/{doc}','/project_denim_returns/{trackingNumber}','/project_denim_returns/{trackingNumber}/events/{ev}','/project_denim_settings/{sid}','/gp_parties/{key}','/gp_settings/{doc}'];
  if(open.indexOf(full)>-1&&u!=='anon')return{old:_LT_NONE,new:_LT_RD};
  if((full==='/courier_returns/{trackingNumber}'||full==='/courier_returns/{trackingNumber}/events/{ev}')&&['afnan','ammar','mustafa','umair','claude'].indexOf(u)>-1)return{old:_LT_NONE,new:_LT_RD};
  // 16 Dec 2026, Shift timings Phase 2 (attendance_excuses, nothing there before = default deny): read by owners and managers (isOM) and QA; a junk create / update is refused to
  // everyone (update is false, create is the exact shape); delete is the owners'.
  if(full==='/attendance_excuses/{id}'){
    if(['afnan','ammar'].indexOf(u)>-1)return{old:_LT_NONE,new:'ok,ok,no,no,ok'};
    if(['mustafa','arfat','claude'].indexOf(u)>-1)return{old:_LT_NONE,new:_LT_RD};
  }
  // 17 Dec 2026, rules hardening (tests/rules-emulator-store-hardening.js): seven collections that were `write: signedIn()` now answer a junk payload by role. Cell order get, list,
  // create (a junk payload), update ({zzz:1}), delete. Every cell below was read (45 of them, run against the file) and is intended; a persona not named keeps old = new.
  const _HARD={
    '/activity/{doc}':{['afnan,ammar,mustafa,arfat,umair,uzaib,raees,emp-a']:'ok,ok,ok,no,no'},
    '/counters/{doc}':{['afnan,ammar,mustafa,arfat,umair,uzaib,raees,emp-a']:'ok,ok,no,no,no'},
    '/fulfillment_reports/{doc}':{'mustafa,arfat,umair':'ok,ok,ok,ok,no','uzaib,raees,emp-a':'ok,ok,no,no,no'},
    '/store_items/{doc}':{'umair,uzaib,emp-a':'ok,ok,no,no,no'},
    '/store_transactions/{doc}':{'afnan,ammar':'ok,ok,ok,no,ok','mustafa,arfat,raees':'ok,ok,ok,no,no','umair,uzaib,emp-a':'ok,ok,no,no,no'},
    '/qc_reports/{doc}':{'mustafa,arfat':'ok,ok,ok,ok,no','umair,uzaib,raees,emp-a':'ok,ok,no,no,no'},
    '/printing_billing/{doc}':{'mustafa,arfat':'ok,ok,ok,ok,no','umair,uzaib,raees,emp-a':'ok,ok,no,no,no'}
  };
  if(_HARD[full]){for(const k of Object.keys(_HARD[full]))if(k.split(',').indexOf(u)>-1)return{old:_LT_ALLOK,new:_HARD[full][k]};}
  if(full==='/pos/{doc}'){
    if(['arfat','umair','raees','emp-a'].indexOf(u)>-1)return{old:_LT_ALLOK,new:'ok,ok,ok,ok,no'};
    if(u==='uzaib')return{old:_LT_ALLOK,new:'ok,ok,no,no,no'};
  }
  if(full==='/gatepasses/{doc}'||full==='/gatepass_edit_requests/{doc}'){
    if(['afnan','ammar'].indexOf(u)>-1)return{old:_LT_ALLOK,new:'ok,ok,no,no,ok'};
    if(['mustafa','arfat','umair','uzaib','raees','emp-a'].indexOf(u)>-1)return{old:_LT_ALLOK,new:'ok,ok,no,no,no'};
  }
  if(full==='/returns/{doc}'&&['afnan','ammar','mustafa','arfat','umair','uzaib','raees','emp-a'].indexOf(u)>-1)return{old:_LT_ALLOK,new:'ok,ok,no,no,no'};
  // 1 Jan 2027: collections added to firestore.rules after the 7 Dec 2026 baseline (default deny there), each traced to a repo commit. Exact per persona, cell order get, list, create, update, delete;
  // a persona not listed keeps old = new (no diff). Only these 24 paths are covered; a new opening, or any other cell on these paths, still fails the differential.
  const _NEWCOLL={
    '/attendance_corrections/{id}':{'afnan,ammar':'ok,ok,no,no,ok','mustafa,arfat,claude':'ok,ok,no,no,no'},   // attendance corrections
    '/attendance_requests/{id}':{'afnan,ammar,mustafa,arfat,claude':'ok,ok,no,no,no'},   // attendance requests
    '/bridge_parcels/{doc}':{'afnan,ammar,mustafa,umair,claude':'ok,ok,no,no,no'},   // bridge parcels (courier)
    '/employee_exits/{id}':{'afnan,ammar':'ok,ok,no,no,ok','mustafa,arfat,claude':'ok,ok,no,no,no'},   // employee exits
    '/hrm_policy_public/{doc}':{'afnan,ammar,mustafa,arfat,umair,uzaib,raees,emp-a,claude':'ok,ok,no,no,no'},   // worker-readable leave rules copy
    '/hrm_public/{doc}':{'afnan,ammar,mustafa,arfat':'ok,ok,ok,ok,ok','umair,uzaib,raees,emp-a,claude':'ok,ok,no,no,no'},   // public HRM leave data
    '/leave_adjustments/{id}':{'afnan,ammar,mustafa,arfat,claude':'ok,ok,no,no,no'},   // leave adjustments
    '/leave_requests/{id}':{'afnan,ammar':'ok,ok,no,no,ok','mustafa,arfat,claude':'ok,ok,no,no,no'},   // leave requests
    '/ma_std_base/{id}':{'afnan,ammar':'ok,ok,no,no,no'},   // master accounts standard base
    '/ma_std_costs/{id}':{'afnan,ammar':'ok,ok,no,no,no'},   // master accounts standard costs
    '/order_holds/{doc}':{'afnan,ammar,mustafa,umair':'ok,ok,ok,ok,no','arfat,uzaib,raees,emp-a,claude':'ok,ok,no,no,no'},   // support order holds
    '/overtime_approvals/{id}':{'afnan,ammar':'ok,ok,no,no,ok','mustafa,arfat,claude':'ok,ok,no,no,no'},   // overtime approvals
    '/po_qc_entries/{id}':{'afnan,ammar,mustafa,arfat,umair,uzaib,raees,emp-a,claude':'ok,ok,no,no,no'},   // PO QC entries
    '/project_denim_chat/{mid}':{'afnan,ammar,mustafa,claude':'ok,ok,no,no,no'},   // Project Denim chat
    '/project_denim_cost_proposals/{pid}':{'afnan,ammar,mustafa,claude':'ok,ok,no,no,no'},   // Project Denim cost proposals
    '/project_denim_cost_proposals/{pid}/events/{ev}':{'afnan,ammar,mustafa,claude':'ok,ok,no,no,no'},   // Project Denim cost proposal events
    '/project_denim_intake/{iid}':{'afnan,ammar,mustafa,claude':'ok,ok,no,no,no'},   // Project Denim intake
    '/project_denim_ledger/{lid}':{'afnan,ammar,mustafa,claude':'ok,ok,no,no,no'},   // Project Denim ledger
    '/project_denim_payments/{pid}':{'afnan,ammar,mustafa,claude':'ok,ok,no,no,no'},   // Project Denim payments
    '/project_denim_stock/{sid}':{'afnan,ammar,mustafa,claude':'ok,ok,no,no,no'},   // Project Denim stock
    '/project_denim_threads/{tk}':{'afnan,ammar,mustafa,claude':'ok,ok,no,no,no'},   // Project Denim threads
    '/project_denim_threads/{tk}/messages/{mid}':{'afnan,ammar,mustafa,claude':'ok,ok,no,no,no'},   // Project Denim thread messages
    '/user_accounts/{uid}':{'claude':'ok,ok,no,no,no'},   // user accounts (QA look-only read)
    '/warehouse_receipts/{doc}':{'afnan,ammar,umair,claude':'ok,ok,no,no,no'}    // warehouse receipts
  };
  if(_NEWCOLL[full]){for(const k of Object.keys(_NEWCOLL[full]))if(k.split(',').indexOf(u)>-1)return{old:_LT_NONE,new:_NEWCOLL[full][k]};}
  // Collections that exist ONLY in firestore.hrm.rules (the named database `hrm`; none is in firestore.rules), default deny in the old rulesets. Used only when RULES_FILE is that file
  // (tests/rules-emulator-hrm-db.js). Exact per persona, same cell order; a persona not listed keeps old = new.
  if(/firestore\.hrm\.rules$/.test(process.env.RULES_FILE||'')){
    const _HRMONLY={
      '/announcements/{id}':{'afnan,ammar,mustafa,arfat,umair,uzaib,raees,emp-a,claude':'ok,ok,no,no,no'},   // announcements
      '/announcement_reads/{rid}':{'afnan,ammar,mustafa,arfat,claude':'ok,ok,no,no,no'},   // announcement reads
      '/kiosk_requests/{id}':{'afnan,ammar,claude':'ok,ok,no,no,no'},   // kiosk requests
      '/job_openings/{id}':{'afnan,ammar,mustafa,arfat,claude':'ok,ok,no,no,no'},   // job openings
      '/job_applicants/{id}':{'afnan,ammar,mustafa,arfat,claude':'ok,ok,no,no,no'},   // job applicants
      '/interviews/{id}':{'afnan,ammar,mustafa,arfat,claude':'ok,ok,no,no,no'},   // interviews
      '/onboarding_tasks/{id}':{'afnan,ammar,mustafa,arfat,claude':'ok,ok,no,no,no'},   // onboarding tasks
      '/shift_requests/{id}':{'afnan,ammar,mustafa,arfat,claude':'ok,ok,no,no,no'},   // shift requests
      '/purchase_prices/{variantId}':{'afnan,ammar':'ok,ok,ok,ok,ok','mustafa,arfat,umair,uzaib,raees,emp-a,claude':'ok,ok,no,no,no'},   // purchase price mirror
      '/loan_requests/{id}':{'afnan,ammar,mustafa':'ok,ok,no,no,ok','arfat,claude':'ok,ok,no,no,no'},   // loan requests
      '/loan_limits/{id}':{'afnan,ammar':'ok,ok,no,no,ok','mustafa,arfat,claude':'ok,ok,no,no,no'}    // loan limits
    };
    if(_HRMONLY[full]){for(const k of Object.keys(_HRMONLY[full]))if(k.split(',').indexOf(u)>-1)return{old:_LT_NONE,new:_HRMONLY[full][k]};}
  }
  return null;
}
const OWNERS=[AFNAN,AMMAR],MANAGERS=[MUSTAFA,ARFAT];
const OTHERS=[UMAIR,UZAIB,RAEES,WORKER];                                  // signed in, neither owner nor manager

let pass=0,fail=0;
const T_ONLY=process.env.T_ONLY?new RegExp(process.env.T_ONLY,'i'):null;   // revert checks: run only the tests whose name matches (a full run never sets it)
async function t(name,fn){
  if(T_ONLY&&!T_ONLY.test(name))return;
  try{await fn();pass++;console.log('  ok   '+name);}
  catch(e){fail++;console.log('  FAIL '+name+'\n       '+String(e&&e.message||e).split('\n')[0]);if(process.env.D_FAILFAST){console.log('FAILFAST: stopped at the first failure');process.exit(1);}}
}
const hostOpt=()=>({host:process.env.FIRESTORE_EMULATOR_HOST?process.env.FIRESTORE_EMULATOR_HOST.split(':')[0]:'127.0.0.1',port:process.env.FIRESTORE_EMULATOR_HOST?Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1]):8080});

/* ── builders ─────────────────────────────────────────────────────────── */
// An employee record, shaped like the app's (fields the directory mirrors + the sensitive ones it must not).
const EMP=(over)=>Object.assign({name:'Employee A',username:'emp-a',department:'Dept X',designation:'Role Y',paygrade:'G1',
  status:'active',basicSalary:30000,cnic:'00000-0000000-0',phone:'0300-0000000',bankAccount:'ACCT-0000',payCycle:'monthly'},over||{});
// A directory entry exactly as the decisions document builds it (sdEntryFor): all strings via String(x==null?'':x),
// active = status!=='inactive', grade = the employee's stored paygrade as-is.
const SDE=(id,emp,byU,over)=>Object.assign({employeeId:id,name:String(emp.name==null?'':emp.name),department:String(emp.department==null?'':emp.department),
  designation:String(emp.designation==null?'':emp.designation),grade:String(emp.paygrade==null?'':emp.paygrade),active:emp.status!=='inactive',
  updatedAt:1790000000000,updatedBy:byU},over||{});
// An ordinary payslip (the shape processing writes: no paidExternally).
const SLIP=(id,over)=>Object.assign({id,employeeId:'e1',employeeName:'Employee A',status:'draft',cycle:'monthly',periodStart:'2026-11-01',periodEnd:'2026-11-30',
  grossSalary:30000,totalDeductions:0,netPayable:30000,advanceDeduction:0,loanDeduction:0},over||{});
// An earlier-payment (paidExternally) payslip as the decisions document writes it. Whole rupees:
// gross = basic - absent, net = gross - other deductions (checked by the rule).
const EXT=(id,u,over)=>Object.assign({id,payrollRunId:'monthly_2026-10',month:'2026-10',cycle:'monthly',periodStart:'2026-10-01',periodEnd:'2026-10-31',
  periodLabel:'October 2026',employeeId:'e1',employeeName:'Employee A',basicSalary:30000,monthlyBasic:30000,absentDeduction:0,grossSalary:30000,
  advanceDeduction:0,loanDeduction:0,loanVariable:false,purchasingDeduction:0,otherDeductions:2000,totalDeductions:2000,netPayable:28000,
  status:'paid',paidVia:'outside',paidOn:'2026-11-03',paidBy:'Someone',paidAt:1790000000000,notes:'Paid in cash by hand',manualAdjustments:[],
  appliedLoans:[],appliedAdvances:[],applied:{at:1790000000000,by:u,advance:0,loan:0},paidExternally:true,recordedBy:u,recordedAt:1790000000000},over||{});
// Phase B: an INDIVIDUAL payslip, a plain object that mirrors the plan's section 2g schema field for field (the existing
// _paySlipData keys plus rev, createdVia, createdBy/At, updatedBy/At, payDay, payType, approvedBy/ByName/At, handedOverBy,
// otherNote, and the attendance / deductionDetail maps). Hand-built here; the REAL app-built slip (pcoreComputeSlip over js/hrm.js)
// is written through these rules at integration, once js/payroll-core.js exists.
const INDIV=(id,over)=>Object.assign({id,payrollRunId:'fortnightly_2026-12-01',month:'2026-12',cycle:'fortnightly',periodStart:'2026-12-01',periodEnd:'2026-12-15',
  periodLabel:'1\u201315 Dec 2026',employeeId:'e1',employeeName:'Employee A',basicSalary:15000,monthlyBasic:30000,absentDeduction:0,manualDeduction:1000,grossSalary:14000,
  advanceDeduction:2000,loanDeduction:3000,loanVariable:false,purchasingDeduction:500,otherDeductions:250,totalDeductions:5750,netPayable:8250,
  status:'draft',rev:1,createdVia:'individual',createdBy:'afnan',createdAt:1790000000000,updatedBy:'afnan',updatedAt:1790000000000,payDay:'2026-12-15',payType:'fixed',
  approvedBy:null,approvedByName:'',approvedAt:null,handedOverBy:'',otherNote:'Sample note',
  attendance:{treatment:'ignored',countsFrom:'',countedFrom:'',countedTo:'',uncountedFrom:'2026-12-01',uncountedTo:'2026-12-14',tracked:true,manualDays:1,manualNote:'One day unpaid',manualDeduction:1000,failedDays:[]},
  deductionDetail:{advance:{balanceBefore:5000,deducted:2000,balanceAfter:3000,carried:3000},loan:{installment:3000,balanceBefore:9000,balanceAfter:6000,monthsLeft:2,legacy:true,variable:false},
    purchases:{flat:500,items:[]},other:{amount:250,note:'Sample note'}},
  manualAdjustments:[],appliedLoans:[],appliedAdvances:[]},over||{});
const APPROVED=(over)=>Object.assign({status:'approved',rev:2,approvedBy:'afnan',approvedByName:'AFNAN',approvedAt:1790000100000,updatedBy:'afnan',updatedAt:1790000100000},over||{});
const PAID=(over)=>Object.assign({status:'paid',rev:3,paidVia:'cash',paidOn:'2026-12-15',paidBy:'AFNAN',paidAt:1790000200000,handedOverBy:'Employee B',
  applied:{at:1790000200000,by:'afnan',advance:2000,loan:3000},updatedBy:'afnan',updatedAt:1790000200000},over||{});

(async()=>{
  const RULES=fs.readFileSync(process.env.RULES_FILE||path.join(REPO,'firestore.rules'),'utf8');
  const PROJ=process.env.EMU_PROJECT||'demo-hrm';   // a revert check may run several copies against ONE emulator, each in its own project (own data, own rules)
  const env=await initializeTestEnvironment({projectId:PROJ,firestore:Object.assign({rules:RULES},hostOpt())});
  const as=w=>w==='anon'?env.unauthenticatedContext().firestore():env.authenticatedContext(w.uid,{email:w.email}).firestore();
  // tests/rules-emulator-hrm-db.js points this suite at firestore.hrm.rules (the NAMED database `hrm`). That database holds the HRM collections only (js/hrm-db.js HRMDB_COLLECTIONS):
  // `hrm_notifications` stays in the default database, and the product prices the purchase rule reads are its own mirror `purchase_prices` (same fields as `shopify_products`).
  const HRMDB=/firestore\.hrm\.rules$/.test(process.env.RULES_FILE||'');
  const seed=(p,data)=>env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),...p.split('/')),data);
    if(HRMDB&&/^shopify_products\//.test(p))await setDoc(doc(c.firestore(),'purchase_prices',p.split('/')[1]),data);});
  const read=async p=>{let out=null;await env.withSecurityRulesDisabled(async c=>{const s=await getDoc(doc(c.firestore(),...p.split('/')));out=s.exists()?s.data():null;});return out;};
  const reset=()=>env.clearFirestore();
  const ID='e1';
  const seedEmp=(over,id)=>seed('employees/'+(id||ID),EMP(over));

  /* ═══ the second check on payslips (January payroll; drafted rule psChkOk, NOT yet published) ═══
     The app now has Mustafa prepare, Afnan or Ammar CHECK (checkedBy / checkedNet / checkedAt), Mustafa pay. The drafted rule makes that binding: to turn a slip
     paid, checkedBy must be afnan or ammar, not the approvedBy, and checkedNet == netPayable, and a checkedBy is only writable by that owner for himself.
     This suite runs against today's rules AND the patched draft (RULES_FILE=<patched copy>), so EVERY place that marks a slip paid first performs the check
     (chk / ckState below: a real update, as the right owner, through the rules under test) and then pays; no existing assertion is weakened.
     28 Dec 2026: the patched draft ALSO lets an owner or Mustafa pay an unchecked slip by the reason route (paidWithoutCheck + reason + own name): part 8 'reason route'.
     CHECK_RULE=on|off states which ruleset you expect; the suite detects it itself and fails a test if the two disagree. */
  const CHK_WANT=String(process.env.CHECK_RULE||'').toLowerCase();
  let CHK_ENF=false;
  await reset();await seed('payslips/chk-probe',{employeeId:'e1',status:'approved',approvedBy:'mustafa',netPayable:1000,grossSalary:1000,totalDeductions:0});
  try{await assertSucceeds(updateDoc(doc(as(MUSTAFA),'payslips','chk-probe'),{status:'paid'}));CHK_ENF=false;}catch(e){CHK_ENF=true;}
  await reset();
  console.log('second-check rule (psChkOk) detected in the rules under test: '+(CHK_ENF?'ENFORCED (an unchecked slip cannot be paid)':'NOT present (today\'s rules)'));
  const chkOwner=d=>String(d&&d.approvedBy||'').toLowerCase()==='afnan'?AMMAR:AFNAN;   // the checker is never the approver
  const chk=async(p,by)=>{const d=await read(p);if(!d)throw new Error('chk: no slip '+p);const w=by||chkOwner(d);
    await assertSucceeds(updateDoc(doc(as(w),...p.split('/')),{checkedBy:w.u,checkedByName:w.u,checkedAt:Date.now(),checkedNet:d.netPayable===undefined?null:d.netPayable}));};
  // a start state (as a map path -> doc) in which the listed slips have been checked by the right owner through the rules; returns the state as stored
  const ckState=async(pre,keys)=>{await reset();for(const k of Object.keys(pre))await seed(k,pre[k]);for(const k of keys)await chk(k);
    const out={};for(const k of Object.keys(pre))out[k]=await read(k);return out;};

  /* ═══ 1 · staff_directory ═══ */
  console.log('1 · staff_directory — who may read');
  for(const w of [AFNAN,AMMAR,UMAIR,MUSTAFA])   // Phase D (Dec 2026): Mustafa reads the directory too (decision D5)
    await t(w.u+' reads an entry (get) and lists the collection',async()=>{await reset();await seedEmp();await seed('staff_directory/'+ID,SDE(ID,EMP(),'afnan'));
      await assertSucceeds(getDoc(doc(as(w),'staff_directory',ID)));await assertSucceeds(getDocs(collection(as(w),'staff_directory')));});
  await t('QA reads (get + list) — the QA read-everything policy; the entry holds no salary',async()=>{await reset();await seedEmp();await seed('staff_directory/'+ID,SDE(ID,EMP(),'afnan'));
    await assertSucceeds(getDoc(doc(as(QA),'staff_directory',ID)));await assertSucceeds(getDocs(collection(as(QA),'staff_directory')));});
  for(const w of [ARFAT,UZAIB,RAEES,WORKER,'anon'])   // Phase D: Mustafa moved to the readers above; Arfat still cannot
    await t((w.u||'signed-out')+' cannot read an entry or list the collection',async()=>{await reset();await seedEmp();await seed('staff_directory/'+ID,SDE(ID,EMP(),'afnan'));
      await assertFails(getDoc(doc(as(w),'staff_directory',ID)));await assertFails(getDocs(collection(as(w),'staff_directory')));});

  console.log('1 · staff_directory — who may write a TRUE mirror');
  for(const w of [AFNAN,AMMAR,MUSTAFA,ARFAT])
    await t(w.u+' (owner/manager) creates then updates an entry that mirrors the employee',async()=>{await reset();await seedEmp();
      await assertSucceeds(setDoc(doc(as(w),'staff_directory',ID),SDE(ID,EMP(),w.u)));
      await assertSucceeds(setDoc(doc(as(w),'staff_directory',ID),SDE(ID,EMP(),w.u,{updatedAt:1790000009999})));
      const s=await read('staff_directory/'+ID);if(!s||s.updatedBy!==w.u||s.updatedAt!==1790000009999)throw new Error('stored entry wrong');});
  for(const w of [UMAIR,UZAIB,RAEES,WORKER,'anon'])
    await t((w.u||'signed-out')+' cannot write an entry (not owner/manager) — Umair reads only',async()=>{await reset();await seedEmp();
      await assertFails(setDoc(doc(as(w),'staff_directory',ID),SDE(ID,EMP(),w.u||'x')));});
  await t('QA cannot create, update or delete an entry',async()=>{await reset();await seedEmp();await seed('staff_directory/'+ID,SDE(ID,EMP(),'afnan'));
    await assertFails(setDoc(doc(as(QA),'staff_directory','e2'),SDE('e2',EMP(),'claude')));await seedEmp({},'e2');
    await assertFails(setDoc(doc(as(QA),'staff_directory','e2'),SDE('e2',EMP(),'claude')));
    await assertFails(updateDoc(doc(as(QA),'staff_directory',ID),{updatedAt:1790000000001}));await assertFails(deleteDoc(doc(as(QA),'staff_directory',ID)));});
  await t('the entry carries the identity but NOT the salary: the allowed shape has exactly eight keys',async()=>{await reset();await seedEmp();
    const e=SDE(ID,EMP(),'afnan');if(Object.keys(e).length!==8)throw new Error('builder drifted: '+Object.keys(e).join());
    await assertSucceeds(setDoc(doc(as(AFNAN),'staff_directory',ID),e));});

  console.log('1 · staff_directory — tampering with the content (an owner, hand-written calls)');
  const lie=async(w,entry,why,empOver)=>{await reset();await seedEmp(empOver);await assertFails(setDoc(doc(as(w),'staff_directory',ID),entry));};
  for(const w of [AFNAN,MUSTAFA]){
    await t(w.u+': an extra key (basicSalary) is refused',()=>lie(w,SDE(ID,EMP(),w.u,{basicSalary:30000}),'extra'));
    await t(w.u+': an extra key (cnic) is refused',()=>lie(w,SDE(ID,EMP(),w.u,{cnic:'00000-0000000-0'}),'extra'));
    await t(w.u+': a missing key (no grade) is refused',()=>{const e=SDE(ID,EMP(),w.u);delete e.grade;return lie(w,e,'missing');});
    await t(w.u+': a missing key (no updatedAt) is refused',()=>{const e=SDE(ID,EMP(),w.u);delete e.updatedAt;return lie(w,e,'missing');});
    await t(w.u+': a wrong name is refused',()=>lie(w,SDE(ID,EMP(),w.u,{name:'Employee B'}),'name'));
    await t(w.u+': a wrong department is refused',()=>lie(w,SDE(ID,EMP(),w.u,{department:'Dept Z'}),'dept'));
    await t(w.u+': a wrong designation is refused',()=>lie(w,SDE(ID,EMP(),w.u,{designation:'Role Q'}),'desig'));
    await t(w.u+': a wrong grade (not the stored paygrade) is refused',()=>lie(w,SDE(ID,EMP(),w.u,{grade:'G9'}),'grade'));
    await t(w.u+': active:true for an INACTIVE employee is refused',()=>lie(w,SDE(ID,EMP({status:'inactive'}),w.u,{active:true}),'active',{status:'inactive'}));
    await t(w.u+': active:false for an ACTIVE employee is refused',()=>lie(w,SDE(ID,EMP(),w.u,{active:false}),'active'));
    await t(w.u+': updatedBy someone else is refused (the entry must name the caller)',()=>lie(w,SDE(ID,EMP(),w.u===AFNAN.u?'ammar':'afnan'),'by'));
    await t(w.u+': updatedBy the full email instead of the username is refused',()=>lie(w,SDE(ID,EMP(),w.email),'by'));
    await t(w.u+': employeeId that is not the document id is refused',()=>lie(w,SDE('e9',EMP(),w.u),'id'));
    await t(w.u+': updatedAt that is not a whole number (string / fraction) is refused',async()=>{await lie(w,SDE(ID,EMP(),w.u,{updatedAt:'1790000000000'}),'t');await lie(w,SDE(ID,EMP(),w.u,{updatedAt:1790000000000.5}),'t');});
    await t(w.u+': active that is not a boolean is refused',()=>lie(w,SDE(ID,EMP(),w.u,{active:'true'}),'bool'));
  }
  await t('an employee with NO status field mirrors as active:true (and active:false is refused)',async()=>{await reset();const e=EMP();delete e.status;await seed('employees/'+ID,e);
    await assertFails(setDoc(doc(as(AFNAN),'staff_directory',ID),SDE(ID,e,'afnan',{active:false})));await assertSucceeds(setDoc(doc(as(AFNAN),'staff_directory',ID),SDE(ID,e,'afnan')));});
  await t('an employee with NO paygrade mirrors as grade "" (and a made-up grade is refused)',async()=>{await reset();const e=EMP();delete e.paygrade;await seed('employees/'+ID,e);
    await assertFails(setDoc(doc(as(AFNAN),'staff_directory',ID),SDE(ID,e,'afnan',{grade:'G1'})));await assertSucceeds(setDoc(doc(as(AFNAN),'staff_directory',ID),SDE(ID,e,'afnan')));});
  await t('a legacy NON-STRING employee field (number name) cannot be mirrored — that one sync fails, visibly',async()=>{await reset();await seedEmp({name:12345});
    await assertFails(setDoc(doc(as(AFNAN),'staff_directory',ID),SDE(ID,{name:12345,department:'Dept X',designation:'Role Y',paygrade:'G1'},'afnan')));});
  await t('a partial update of one field to a lie is refused; to the truth, allowed',async()=>{await reset();await seedEmp();await seed('staff_directory/'+ID,SDE(ID,EMP(),'afnan'));
    await assertFails(updateDoc(doc(as(AFNAN),'staff_directory',ID),{name:'Employee B'}));await assertFails(updateDoc(doc(as(AFNAN),'staff_directory',ID),{basicSalary:1}));
    await assertSucceeds(updateDoc(doc(as(AFNAN),'staff_directory',ID),{updatedAt:1790000000002,updatedBy:'afnan'}));});
  await t('an entry follows the employee: after the employee is renamed the OLD copy is refused, the new copy allowed',async()=>{await reset();await seedEmp();
    await seed('employees/'+ID,EMP({name:'Employee A2'}));
    await assertFails(setDoc(doc(as(AFNAN),'staff_directory',ID),SDE(ID,EMP(),'afnan')));await assertSucceeds(setDoc(doc(as(AFNAN),'staff_directory',ID),SDE(ID,EMP({name:'Employee A2'}),'afnan')));});

  console.log('1 · staff_directory — the employee must exist; the id pattern');
  await t('no employee record => refused (an entry for a person who does not exist)',async()=>{await reset();await assertFails(setDoc(doc(as(AFNAN),'staff_directory','ghost'),SDE('ghost',EMP(),'afnan')));});
  await t('an id outside [A-Za-z0-9_-]{1,64} is refused even when such an employee doc exists (space, dot, 65 chars)',async()=>{await reset();
    for(const id of ['bad id','a.b','x'.repeat(65)]){await seedEmp({},id);await assertFails(setDoc(doc(as(AFNAN),'staff_directory',id),SDE(id,EMP(),'afnan')));}});
  await t('a 64-character id and an id with _ and - are accepted',async()=>{await reset();
    for(const id of ['x'.repeat(64),'emp_a-1']){await seedEmp({},id);await assertSucceeds(setDoc(doc(as(AFNAN),'staff_directory',id),SDE(id,EMP(),'afnan')));}});

  console.log('1 · staff_directory — delete only once the employee is gone, owners only');
  await t('an owner cannot delete an entry while the employee still exists',async()=>{await reset();await seedEmp();await seed('staff_directory/'+ID,SDE(ID,EMP(),'afnan'));
    await assertFails(deleteDoc(doc(as(AFNAN),'staff_directory',ID)));await assertFails(deleteDoc(doc(as(AMMAR),'staff_directory',ID)));});
  for(const w of OWNERS)
    await t(w.u+' deletes the entry AFTER the employee is gone',async()=>{await reset();await seed('staff_directory/'+ID,SDE(ID,EMP(),'afnan'));
      await assertSucceeds(deleteDoc(doc(as(w),'staff_directory',ID)));if(await read('staff_directory/'+ID))throw new Error('still there');});
  for(const w of [MUSTAFA,ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])
    await t((w.u||'signed-out')+' cannot delete an entry even when the employee is gone',async()=>{await reset();await seed('staff_directory/'+ID,SDE(ID,EMP(),'afnan'));
      await assertFails(deleteDoc(doc(as(w),'staff_directory',ID)));});
  await t('an owner deletes employee AND entry in ONE writeBatch (existsAfter)',async()=>{await reset();await seedEmp();await seed('staff_directory/'+ID,SDE(ID,EMP(),'afnan'));
    const db=as(AFNAN),b=writeBatch(db);b.delete(doc(db,'employees',ID));b.delete(doc(db,'staff_directory',ID));
    await assertSucceeds(b.commit());if(await read('employees/'+ID)||await read('staff_directory/'+ID))throw new Error('not both deleted');});
  await t('an owner deletes employee AND entry in ONE runTransaction (existsAfter)',async()=>{await reset();await seedEmp();await seed('staff_directory/'+ID,SDE(ID,EMP(),'afnan'));
    const db=as(AFNAN);await assertSucceeds(runTransaction(db,async tx=>{await tx.get(doc(db,'employees',ID));tx.delete(doc(db,'employees',ID));tx.delete(doc(db,'staff_directory',ID));}));
    if(await read('employees/'+ID)||await read('staff_directory/'+ID))throw new Error('not both deleted');});
  await t('a batch that deletes ONLY the entry (employee untouched) is refused',async()=>{await reset();await seedEmp();await seed('staff_directory/'+ID,SDE(ID,EMP(),'afnan'));
    const db=as(AFNAN),b=writeBatch(db);b.delete(doc(db,'staff_directory',ID));await assertFails(b.commit());});
  await t('a MANAGER batch (employee + entry delete) is refused as a whole — employees delete is owners only',async()=>{await reset();await seedEmp();await seed('staff_directory/'+ID,SDE(ID,EMP(),'afnan'));
    const db=as(MUSTAFA),b=writeBatch(db);b.delete(doc(db,'employees',ID));b.delete(doc(db,'staff_directory',ID));await assertFails(b.commit());
    if(!await read('employees/'+ID)||!await read('staff_directory/'+ID))throw new Error('something was deleted');});

  console.log('1 · staff_directory — batch size (rules cap document accesses per request)');
  // The rules language caps document accesses (exists/get/getAfter) per batched write or transaction (20 at the
  // time of writing, per the Firestore docs). A directory write costs one get() on the employee; a directory
  // delete costs one existsAfter(). This MEASURES the real ceiling in the emulator, so the app's chunk sizes
  // (rebuild, cleanup) can be held against it: a chunk bigger than the ceiling is refused as a whole.
  const SIZES=[1,5,10,11,15,19,20,21,25,50,100,400];
  async function probe(n,kind,viaTx){await reset();
    await env.withSecurityRulesDisabled(async c=>{const d=c.firestore(),b=writeBatch(d);
      for(let i=0;i<n;i++){if(kind!=='deleteEntry')b.set(doc(d,'employees','p'+i),EMP());if(kind!=='write')b.set(doc(d,'staff_directory','p'+i),SDE('p'+i,EMP(),'afnan'));}
      await b.commit();});
    const db=as(AFNAN);
    const ops=x=>{for(let i=0;i<n;i++){if(kind==='write')x.set(doc(db,'staff_directory','p'+i),SDE('p'+i,EMP(),'afnan'));
      else if(kind==='deleteEntry')x.delete(doc(db,'staff_directory','p'+i));else{x.delete(doc(db,'employees','p'+i));x.delete(doc(db,'staff_directory','p'+i));}}};
    try{if(viaTx)await runTransaction(db,async tx=>{ops(tx);});else{const b=writeBatch(db);ops(b);await b.commit();}return true;}catch(e){return false;}}
  const limits={};
  if(!T_ONLY||T_ONLY.test('CEILING|a batch of 5')){   // a revert run (T_ONLY) of other parts skips these long probes
    for(const [kind,viaTx] of [['write',false],['write',true],['deleteEntry',false],['deletePair',false],['deletePair',true]]){
      let best=0;for(const n of SIZES){if(await probe(n,kind,viaTx))best=n;else break;}limits[kind+(viaTx?'-tx':'')]=best;}
    console.log('       measured largest working size (of '+SIZES.join(',')+'): '+JSON.stringify(limits));}
  await t('a batch of 5 directory writes, 5 entry-only deletes and 5 employee+entry deletes all work',async()=>{
    if(limits.write<5||limits.deleteEntry<5||limits.deletePair<5)throw new Error('limits '+JSON.stringify(limits));});
  await t('CEILING: directory writes work up to 20 per batch and per transaction (one document access each) — the app must chunk at <= 20, NOT 400',async()=>{
    if(limits.write<20||limits['write-tx']<20)throw new Error('ceiling is '+limits.write+' (batch) / '+limits['write-tx']+' (tx), expected >= 20');});
  await t('CEILING: deleting entries of employees that are already gone works up to 20 per batch',async()=>{
    if(limits.deleteEntry<20)throw new Error('ceiling is '+limits.deleteEntry);});
  await t('CEILING: deleting employee + entry together (existsAfter sees the same commit) works for the cleanup tool\'s 100-employee chunk',async()=>{
    if(limits.deletePair<100||limits['deletePair-tx']<100)throw new Error('ceiling is '+limits.deletePair+' (batch) / '+limits['deletePair-tx']+' (tx)');});

  /* ═══ 2 · employees ═══ */
  console.log('2 · employees');
  for(const w of OWNERS)
    await t(w.u+' creates, updates and DELETES an employee',async()=>{await reset();await assertSucceeds(setDoc(doc(as(w),'employees','n1'),EMP()));await assertSucceeds(updateDoc(doc(as(w),'employees','n1'),{phone:'x'}));await assertSucceeds(deleteDoc(doc(as(w),'employees','n1')));});
  for(const w of MANAGERS)
    await t(w.u+' (manager) still creates and updates an employee, but can NOT delete one',async()=>{await reset();await assertSucceeds(setDoc(doc(as(w),'employees','n1'),EMP()));await assertSucceeds(updateDoc(doc(as(w),'employees','n1'),{advanceBalance:5}));
      await assertFails(deleteDoc(doc(as(w),'employees','n1')));if(!await read('employees/n1'))throw new Error('was deleted');});
  for(const w of OTHERS.concat(['anon']))
    await t((w.u||'signed-out')+' cannot create, update or delete an employee',async()=>{await reset();await seedEmp();
      await assertFails(setDoc(doc(as(w),'employees','n2'),EMP()));await assertFails(updateDoc(doc(as(w),'employees',ID),{phone:'x'}));await assertFails(deleteDoc(doc(as(w),'employees',ID)));});
  await t('employees READ: owners, managers and QA read; a worker only his OWN record (get, not list); signed-out does not; QA cannot write',async()=>{await reset();await seedEmp();
    // Phase D (Dec 2026): the fulfilment account (Umair) no longer reads employees (salary, CNIC, bank).
    // 17 Dec 2026: the read is narrowed to owners, managers, QA and the person's own record (tests/rules-emulator-employees.js has every case);
    // WORKER (emp-a) owns the seeded record by username, UZAIB and RAEES do not, and nobody outside owners / managers / QA may list.
    for(const w of [MUSTAFA,ARFAT,AFNAN,QA]){await assertSucceeds(getDoc(doc(as(w),'employees',ID)));await assertSucceeds(getDocs(collection(as(w),'employees')));}
    await assertSucceeds(getDoc(doc(as(WORKER),'employees',ID)));await assertFails(getDocs(collection(as(WORKER),'employees')));
    for(const w of [UZAIB,RAEES]){await assertFails(getDoc(doc(as(w),'employees',ID)));await assertFails(getDocs(collection(as(w),'employees')));}
    await assertFails(getDoc(doc(as(UMAIR),'employees',ID)));await assertFails(getDocs(collection(as(UMAIR),'employees')));
    await assertFails(getDoc(doc(as('anon'),'employees',ID)));
    await assertFails(setDoc(doc(as(QA),'employees','n3'),EMP()));await assertFails(updateDoc(doc(as(QA),'employees',ID),{phone:'x'}));await assertFails(deleteDoc(doc(as(QA),'employees',ID)));});

  /* ═══ 3 · payslips ═══ */
  console.log('3 · payslips — ordinary slips behave exactly as before');
  for(const w of [AFNAN,AMMAR,MUSTAFA])
    await t(w.u+' creates, updates and (while unpaid) deletes an ORDINARY payslip; once paid it can no longer be deleted',async()=>{await reset();await assertSucceeds(setDoc(doc(as(w),'payslips','s1'),SLIP('s1')));await assertSucceeds(updateDoc(doc(as(w),'payslips','s1'),{status:'approved'}));await assertSucceeds(deleteDoc(doc(as(w),'payslips','s1')));
      await assertSucceeds(setDoc(doc(as(w),'payslips','s2'),SLIP('s2')));await chk('payslips/s2');await assertSucceeds(updateDoc(doc(as(w),'payslips','s2'),{status:'paid',paidVia:'cash'}));await assertFails(deleteDoc(doc(as(w),'payslips','s2')));if(!await read('payslips/s2'))throw new Error('paid slip was deleted');});
  for(const w of [ARFAT,UMAIR,UZAIB,RAEES,WORKER,'anon'])
    await t((w.u||'signed-out')+' cannot create, update or delete an ordinary payslip',async()=>{await reset();await seed('payslips/s1',SLIP('s1'));
      await assertFails(setDoc(doc(as(w),'payslips','s2'),SLIP('s2')));await assertFails(updateDoc(doc(as(w),'payslips','s1'),{status:'paid'}));await assertFails(deleteDoc(doc(as(w),'payslips','s1')));});
  await t('payslips READ: owners, managers and QA read; a worker only his OWN slip (get, not list); signed-out does not; QA cannot write',async()=>{await reset();await seed('payslips/s1',SLIP('s1'));await seedEmp();
    // Phase D (Dec 2026): Umair no longer reads payslips. 17 Dec 2026: the read is narrowed to owners, managers, QA and the slip's own person
    // (s1 names employee e1, whose username is WORKER's); UZAIB and RAEES read none, and nobody outside owners / managers / QA may list.
    for(const w of [ARFAT,MUSTAFA,AFNAN,QA]){await assertSucceeds(getDoc(doc(as(w),'payslips','s1')));await assertSucceeds(getDocs(collection(as(w),'payslips')));}
    await assertSucceeds(getDoc(doc(as(WORKER),'payslips','s1')));await assertFails(getDocs(collection(as(WORKER),'payslips')));
    for(const w of [UZAIB,RAEES]){await assertFails(getDoc(doc(as(w),'payslips','s1')));await assertFails(getDocs(collection(as(w),'payslips')));}
    await assertFails(getDoc(doc(as(UMAIR),'payslips','s1')));await assertFails(getDocs(collection(as(UMAIR),'payslips')));
    await assertFails(getDoc(doc(as('anon'),'payslips','s1')));
    await assertFails(setDoc(doc(as(QA),'payslips','s9'),SLIP('s9')));await assertFails(updateDoc(doc(as(QA),'payslips','s1'),{status:'paid'}));await assertFails(deleteDoc(doc(as(QA),'payslips','s1')));});
  await t('paidExternally:false and a non-boolean paidExternally are ORDINARY slips (today\'s behaviour), allowed to Mustafa',async()=>{await reset();
    await assertSucceeds(setDoc(doc(as(MUSTAFA),'payslips','s1'),SLIP('s1',{paidExternally:false})));await assertSucceeds(setDoc(doc(as(MUSTAFA),'payslips','s2'),SLIP('s2',{paidExternally:'true'})));
    await chk('payslips/s1');await assertSucceeds(updateDoc(doc(as(MUSTAFA),'payslips','s1'),{status:'paid'}));});

  console.log('3 · payslips — creating an earlier-payment (paidExternally) slip');
  await t('an owner creates a valid externally paid slip (the full documented shape)',async()=>{await reset();for(const w of OWNERS){await assertSucceeds(setDoc(doc(as(w),'payslips','x_'+w.u),EXT('x_'+w.u,w.u)));}
    const s=await read('payslips/x_afnan');if(!s||s.paidExternally!==true||s.netPayable!==28000)throw new Error('stored wrong');});
  await t('the SAME valid slip is refused to Mustafa and Arfat, and to everyone else',async()=>{await reset();
    for(const w of [MUSTAFA,ARFAT,UMAIR,UZAIB,RAEES,WORKER,'anon'])await assertFails(setDoc(doc(as(w),'payslips','x1'),EXT('x1',w.u||'x')));});
  await t('QA cannot create one',async()=>{await reset();await assertFails(setDoc(doc(as(QA),'payslips','x1'),EXT('x1','claude')));});
  const badExt=(name,over,del)=>t('owner: '+name+' is refused',async()=>{await reset();const d=EXT('x1','afnan',over);(del||[]).forEach(k=>delete d[k]);await assertFails(setDoc(doc(as(AFNAN),'payslips','x1'),d));});
  await badExt('recordedBy spoofed to another username',{recordedBy:'ammar'});
  await badExt('recordedBy missing',{},['recordedBy']);
  await badExt('id that is not the document id',{id:'other'});
  await badExt('id missing',{},['id']);
  await badExt('status draft',{status:'draft'});
  await badExt('status missing',{},['status']);
  await badExt('a non-zero advance deduction',{advanceDeduction:500,totalDeductions:2500,netPayable:27500});
  await badExt('a non-zero loan deduction',{loanDeduction:500,totalDeductions:2500,netPayable:27500});
  await badExt('advanceDeduction missing',{},['advanceDeduction']);
  await badExt('loanDeduction missing',{},['loanDeduction']);
  await badExt('net that is not gross minus deductions',{netPayable:28001});
  await badExt('a negative net',{grossSalary:1000,totalDeductions:2000,netPayable:-1000});
  await badExt('a fractional gross (not whole rupees)',{grossSalary:30000.5,netPayable:28000.5});
  await badExt('a string net',{netPayable:'28000'});
  await badExt('a string totalDeductions',{totalDeductions:'2000'});
  await badExt('grossSalary missing',{},['grossSalary']);
  await badExt('paidOn not YYYY-MM-DD (3 Nov 2026)',{paidOn:'3 Nov 2026'});
  await badExt('paidOn with trailing junk',{paidOn:'2026-11-03T10:00'});
  await badExt('paidOn missing',{},['paidOn']);
  await badExt('paidOn a number',{paidOn:20261103});
  await t('owner: a document id that differs from d.id for a path with a different id is refused',async()=>{await reset();await assertFails(setDoc(doc(as(AFNAN),'payslips','x2'),EXT('x1','afnan')));});
  await t('owner: net 0 (everything deducted outside) is allowed — net >= 0',async()=>{await reset();await assertSucceeds(setDoc(doc(as(AFNAN),'payslips','x1'),EXT('x1','afnan',{totalDeductions:30000,otherDeductions:30000,netPayable:0})));});

  console.log('3 · payslips — an externally paid slip is never rewritten; delete is the owners\' correction');
  const seedExt=()=>seed('payslips/x1',EXT('x1','afnan'));
  for(const w of [AFNAN,AMMAR,MUSTAFA,ARFAT])
    await t(w.u+' cannot UPDATE an externally paid slip (not even the note)',async()=>{await reset();await seedExt();
      await assertFails(updateDoc(doc(as(w),'payslips','x1'),{notes:'edited'}));await assertFails(updateDoc(doc(as(w),'payslips','x1'),{netPayable:1}));
      await assertFails(setDoc(doc(as(w),'payslips','x1'),EXT('x1',w.u,{notes:'overwrite'})));if((await read('payslips/x1')).notes!=='Paid in cash by hand')throw new Error('changed');});
  await t('an owner cannot clear the marker to turn it into an ordinary slip, and Mustafa cannot either',async()=>{await reset();await seedExt();
    for(const w of [AFNAN,MUSTAFA]){await assertFails(updateDoc(doc(as(w),'payslips','x1'),{paidExternally:false}));await assertFails(updateDoc(doc(as(w),'payslips','x1'),{paidExternally:null}));}});
  await t('nobody can turn an ORDINARY slip into an external one by update (owner or Mustafa)',async()=>{await reset();await seed('payslips/s1',SLIP('s1'));
    for(const w of [AFNAN,MUSTAFA])await assertFails(updateDoc(doc(as(w),'payslips','s1'),{paidExternally:true,recordedBy:w.u}));});
  for(const w of OWNERS)
    await t(w.u+' cannot delete an externally paid slip either (it is paid; Dec 2026 rule: a paid slip is never deleted)',async()=>{await reset();await seedExt();await assertFails(deleteDoc(doc(as(w),'payslips','x1')));if(!await read('payslips/x1'))throw new Error('was deleted');});
  for(const w of [MUSTAFA,ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])
    await t((w.u||'signed-out')+' cannot delete an externally paid slip',async()=>{await reset();await seedExt();await assertFails(deleteDoc(doc(as(w),'payslips','x1')));if(!await read('payslips/x1'))throw new Error('was deleted');});
  // Paid slips are never deletable (owner request, 18 Dec 2026): owner, Mustafa, manager, worker, QA and signed-out are all refused,
  // for a draft/approved slip the owner and Mustafa still can.
  for(const st of ['draft','approved'])for(const w of [AFNAN,AMMAR,MUSTAFA])
    await t(w.u+' can delete a '+st+' ordinary slip',async()=>{await reset();await seed('payslips/s1',SLIP('s1',{status:st}));await assertSucceeds(deleteDoc(doc(as(w),'payslips','s1')));if(await read('payslips/s1'))throw new Error('still there');});
  for(const w of [AFNAN,AMMAR,MUSTAFA,ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])
    await t((w.u||'signed-out')+' cannot delete a PAID ordinary slip',async()=>{await reset();await seed('payslips/s1',SLIP('s1',{status:'paid'}));await assertFails(deleteDoc(doc(as(w),'payslips','s1')));if(!await read('payslips/s1'))throw new Error('paid slip was deleted');});
  await t('a PAID ordinary slip cannot be deleted inside a batch or a transaction either (the legacy payroll-run rewrite path)',async()=>{await reset();await seed('payslips/s1',SLIP('s1',{status:'paid'}));
    for(const w of [AFNAN,MUSTAFA]){const db=as(w);const b=writeBatch(db);b.delete(doc(db,'payslips','s1'));await assertFails(b.commit());
      await assertFails(runTransaction(db,async tx=>{await tx.get(doc(db,'payslips','s1'));tx.delete(doc(db,'payslips','s1'));}));}
    if(!await read('payslips/s1'))throw new Error('paid slip was deleted');});
  await t('a recorded earlier-payment slip id cannot be re-created: the paid slip cannot be deleted, so a second create is a refused overwrite',async()=>{await reset();await seedExt();
    await assertFails(setDoc(doc(as(AFNAN),'payslips','x1'),EXT('x1','afnan',{notes:'again'})));await assertFails(deleteDoc(doc(as(AFNAN),'payslips','x1')));
    await assertFails(setDoc(doc(as(AFNAN),'payslips','x1'),EXT('x1','afnan',{notes:'again'})));});

  /* ═══ 3d · Phase B — a PAID ordinary slip is never updated again ═══ */
  console.log('3d · payslips — Phase B: individual slips move draft -> approved -> paid, and a paid ordinary slip is frozen');
  for(const w of [AFNAN,AMMAR,MUSTAFA]){
    await t(w.u+': an individual draft (rev, createdVia, approvedBy.., attendance and deductionDetail maps, handedOverBy) is CREATED',async()=>{await reset();
      await assertSucceeds(setDoc(doc(as(w),'payslips','i1'),INDIV('i1',{createdBy:w.u,updatedBy:w.u})));
      const d=await read('payslips/i1');if(!d||d.createdVia!=='individual'||d.attendance.treatment!=='ignored'||d.deductionDetail.loan.legacy!==true||d.rev!==1)throw new Error('stored wrong');});
    await t(w.u+': draft -> approved (updateDoc) then approved -> paid (updateDoc) are both allowed',async()=>{await reset();await seed('payslips/i1',INDIV('i1'));
      await assertSucceeds(updateDoc(doc(as(w),'payslips','i1'),APPROVED({approvedBy:w.u})));
      if((await read('payslips/i1')).status!=='approved')throw new Error('not approved');
      await chk('payslips/i1');await assertSucceeds(updateDoc(doc(as(w),'payslips','i1'),PAID({paidBy:w.u})));
      const d=await read('payslips/i1');if(d.status!=='paid'||d.handedOverBy!=='Employee B'||d.paidOn!=='2026-12-15')throw new Error('not paid');});
    await t(w.u+': a draft is re-saved as a draft (rev + 1) and an approved slip is un-approved back to draft',async()=>{await reset();await seed('payslips/i1',INDIV('i1'));
      await assertSucceeds(updateDoc(doc(as(w),'payslips','i1'),{rev:2,otherDeductions:300,updatedAt:1790000050000}));
      await assertSucceeds(updateDoc(doc(as(w),'payslips','i1'),APPROVED({approvedBy:w.u})));
      await assertSucceeds(updateDoc(doc(as(w),'payslips','i1'),{status:'draft',rev:3,approvedBy:null,approvedByName:'',approvedAt:null}));
      if((await read('payslips/i1')).status!=='draft')throw new Error('not back to draft');});
    await t(w.u+': a draft goes to paid in ONE update (the existing "mark paid" path) and in one runTransaction (read then set-merge)',async()=>{await reset();
      await seed('payslips/i1',INDIV('i1'));await seed('payslips/i2',INDIV('i2'));
      await chk('payslips/i1');await chk('payslips/i2');await assertSucceeds(updateDoc(doc(as(w),'payslips','i1'),PAID({paidBy:w.u})));
      const db=as(w);await assertSucceeds(runTransaction(db,async tx=>{const ref=doc(db,'payslips','i2');const sn=await tx.get(ref);if(sn.data().status==='paid')throw new Error('already');tx.update(ref,PAID({paidBy:w.u}));}));});
    await t(w.u+': an UPDATE of a PAID ordinary slip is REFUSED (a note, the net, the status, the handed-over name) and nothing changes',async()=>{await reset();
      await seed('payslips/i1',INDIV('i1',Object.assign(APPROVED(),PAID())));const before=JSON.stringify(await read('payslips/i1'));
      for(const upd of [{otherNote:'edited'},{netPayable:1},{status:'draft'},{status:'approved'},{handedOverBy:'Employee C'},{paidOn:'2026-12-16'},{rev:4}])
        await assertFails(updateDoc(doc(as(w),'payslips','i1'),upd));
      if(JSON.stringify(await read('payslips/i1'))!==before)throw new Error('a paid slip changed');});
    await t(w.u+': a set (overwrite) and a set-merge over an existing PAID ordinary slip are REFUSED too (a set on an existing document is an update)',async()=>{await reset();
      await seed('payslips/i1',INDIV('i1',Object.assign(APPROVED(),PAID())));
      await assertFails(setDoc(doc(as(w),'payslips','i1'),INDIV('i1',{otherNote:'overwrite'})));
      await assertFails(setDoc(doc(as(w),'payslips','i1'),{otherNote:'merge'},{merge:true}));
      if((await read('payslips/i1')).otherNote!=='Sample note')throw new Error('changed');});
    await t(w.u+': a transaction and a batch that update a PAID ordinary slip are REFUSED',async()=>{await reset();await seed('payslips/i1',INDIV('i1',Object.assign(APPROVED(),PAID())));
      const db=as(w);await assertFails(runTransaction(db,async tx=>{await tx.get(doc(db,'payslips','i1'));tx.update(doc(db,'payslips','i1'),{otherNote:'tx'});}));
      const b=writeBatch(db);b.update(doc(db,'payslips','i1'),{otherNote:'batch'});await assertFails(b.commit());
      if((await read('payslips/i1')).otherNote!=='Sample note')throw new Error('changed');});
    await t(w.u+': a legacy paid ordinary slip (no createdVia, old shape) is frozen too; create of a NEW slip is unchanged and a paid ordinary slip cannot be deleted',async()=>{await reset();
      await seed('payslips/s1',SLIP('s1',{status:'paid',paidVia:'cash'}));
      await assertFails(updateDoc(doc(as(w),'payslips','s1'),{notes:'x'}));await assertFails(updateDoc(doc(as(w),'payslips','s1'),{status:'paid',paidVia:'bank'}));
      await assertSucceeds(setDoc(doc(as(w),'payslips','s2'),SLIP('s2',{status:'paid'})));          // create of a paid ordinary slip: unchanged
      await assertFails(deleteDoc(doc(as(w),'payslips','s1')));await assertFails(deleteDoc(doc(as(w),'payslips','s2')));if(!await read('payslips/s1')||!await read('payslips/s2'))throw new Error('a paid slip was deleted');});
  }
  await t('an ordinary slip with NO status field is treated as a draft (get default): update allowed; once it is paid it is frozen',async()=>{await reset();
    const d=SLIP('s1');delete d.status;await seed('payslips/s1',d);
    await chk('payslips/s1');await assertSucceeds(updateDoc(doc(as(MUSTAFA),'payslips','s1'),{status:'paid'}));await assertFails(updateDoc(doc(as(MUSTAFA),'payslips','s1'),{notes:'x'}));});
  await t('a status that is not exactly "paid" (e.g. "Paid", "processed", "approved") is NOT frozen — only the literal paid slip is',async()=>{await reset();
    for(const st of ['Paid','processed','approved','draft']){await seed('payslips/s1',SLIP('s1',{status:st}));await assertSucceeds(updateDoc(doc(as(AFNAN),'payslips','s1'),{notes:'n-'+st}));}});
  for(const w of [ARFAT,UMAIR,UZAIB,RAEES,WORKER,'anon'])
    await t((w.u||'signed-out')+' cannot create, approve or mark paid an individual slip (refused as before)',async()=>{await reset();await seed('payslips/i1',INDIV('i1'));
      await assertFails(setDoc(doc(as(w),'payslips','i2'),INDIV('i2')));await assertFails(updateDoc(doc(as(w),'payslips','i1'),APPROVED()));await assertFails(updateDoc(doc(as(w),'payslips','i1'),PAID()));
      await assertFails(deleteDoc(doc(as(w),'payslips','i1')));if((await read('payslips/i1')).status!=='draft')throw new Error('changed');});
  await t('QA is refused every write on an individual slip (create, approve, pay, delete) but reads it',async()=>{await reset();await seed('payslips/i1',INDIV('i1'));
    await assertSucceeds(getDoc(doc(as(QA),'payslips','i1')));await assertFails(setDoc(doc(as(QA),'payslips','i2'),INDIV('i2')));
    await assertFails(updateDoc(doc(as(QA),'payslips','i1'),APPROVED()));await assertFails(updateDoc(doc(as(QA),'payslips','i1'),PAID()));await assertFails(deleteDoc(doc(as(QA),'payslips','i1')));});
  await t('external slips are unchanged by Phase B: an owner still creates one, nobody updates it, nobody deletes it (it is paid), Mustafa cannot create it',async()=>{await reset();
    await assertSucceeds(setDoc(doc(as(AFNAN),'payslips','x1'),EXT('x1','afnan')));await assertFails(setDoc(doc(as(MUSTAFA),'payslips','x2'),EXT('x2','mustafa')));
    for(const w of [AFNAN,AMMAR,MUSTAFA])await assertFails(updateDoc(doc(as(w),'payslips','x1'),{notes:'e'}));
    await assertFails(deleteDoc(doc(as(MUSTAFA),'payslips','x1')));await assertFails(deleteDoc(doc(as(AFNAN),'payslips','x1')));});
  await t('an owner can still turn nothing into an external slip: an individual draft cannot be marked paidExternally by update (owner or Mustafa)',async()=>{await reset();await seed('payslips/i1',INDIV('i1'));
    for(const w of [AFNAN,MUSTAFA])await assertFails(updateDoc(doc(as(w),'payslips','i1'),{paidExternally:true,recordedBy:w.u}));});

  /* ═══ 3b · app-built entry (only when the file exists) ═══ */
  console.log('3b · an entry built by the app\'s own sdEntryFor');
  const SDFILE=path.join(REPO,'js','staff-directory.js');
  if(!fs.existsSync(SDFILE)) console.log('  SKIP js/staff-directory.js does not exist in this checkout — the app-built cross-check did not run');
  else {
    await t('sdEntryFor output (several shapes) is accepted by the rules for an owner and a manager',async()=>{
      const harness=require('./harness.js');
      const app=harness.loadApp({files:['js/shared.js','js/auth.js','js/staff-directory.js'],globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
      for(const [id,emp] of [[ 'e1',EMP()],['e2',EMP({status:'inactive',paygrade:'G3'})],['e3',(()=>{const e=EMP();delete e.paygrade;delete e.designation;return e;})()],['e4',EMP({department:'Dépt'})]]){
        await seed('employees/'+id,emp);
        for(const w of [AFNAN,MUSTAFA]){
          const r=JSON.parse(app.run('JSON.stringify(sdEntryFor('+JSON.stringify(id)+','+JSON.stringify(emp)+','+JSON.stringify(w.u)+'))'));
          r.updatedAt=Date.now();
          await assertSucceeds(setDoc(doc(as(w),'staff_directory',id),r));
        }
      }
    });
  }

  /* ═══ 3c · earlier-payment slip built by the app's own payEarlierCheck (only when the files exist) ═══ */
  console.log('3c · an earlier-payment slip built by the app\'s own payEarlierCheck (js/payroll-history.js over the real js/hrm.js)');
  const PHFILE=path.join(REPO,'js','payroll-history.js');
  if(!fs.existsSync(PHFILE)) console.log('  SKIP js/payroll-history.js does not exist in this checkout — the app-built slip cross-check did not run');
  else {
    // The document the app writes is the one payEarlierCheck(...).doc returns (phistRecordEarlier passes exactly that to tx.set).
    // Nothing here hand-builds it: the app produces it, JSON round-tripped (the emulator client refuses a foreign-realm object),
    // then ONE field is tampered per refusal case. Money is whole rupees; the clock and the "owner" are passed in explicitly.
    const harness=require('./harness.js');
    const app=harness.loadApp({files:['js/hrm.js',path.relative(REPO,process.env.PHIST_SRC||PHFILE)],   // PHIST_SRC: a scratch copy with one guard reverted
      globals:{localStorage:{getItem:()=>null,setItem(){},removeItem(){}}}});
    const NOWMS=1790000000000;
    const appSlip=(empId,emp,input,user)=>{
      const r=JSON.parse(app.run('JSON.stringify(payEarlierCheck('+JSON.stringify(Object.assign({employeeId:empId},input))+',{emp:'+JSON.stringify(Object.assign({_id:empId},emp))+
        ',user:'+JSON.stringify({u:user.u,name:user.name})+',today:"2026-12-10",now:'+NOWMS+'}))'));
      if(!r.ok)throw new Error('the app refused its own input: '+r.code+' '+r.message);
      return r.doc;
    };
    const ECYC=(cycle,over)=>Object.assign({name:'Employee A',designation:'Role Y',department:'Dept X',paygrade:'G1',basicSalary:30000,payCycle:cycle},over||{});
    // [label, employee, input]: monthly with deductions, fortnightly, weekly, absent deduction, net 0, an employee with no optional fields.
    const SHAPES=[
      ['monthly, other deductions',ECYC('monthly'),{cycle:'monthly',day:'2026-10-15',basic:'30000',absent:'0',other:'2000',net:'28000',paidOn:'2026-11-03',note:'Paid by hand'}],
      ['fortnightly',ECYC('fortnightly'),{cycle:'fortnightly',day:'2026-11-05',basic:'15000',absent:'0',other:'0',net:'15000',paidOn:'2026-11-20',note:'Paid by hand'}],
      ['weekly',ECYC('weekly'),{cycle:'weekly',day:'2026-11-04',basic:'6923',absent:'0',other:'0',net:'6923',paidOn:'2026-11-12',note:'Paid by hand'}],
      ['monthly, absent deduction and other deductions',ECYC('monthly'),{cycle:'monthly',day:'2026-09-10',basic:'30000',absent:'1000',other:'500',net:'28500',paidOn:'2026-10-02',note:'n'}],
      ['monthly, net 0',ECYC('monthly'),{cycle:'monthly',day:'2026-09-10',basic:'30000',absent:'0',other:'30000',net:'0',paidOn:'2026-10-02',note:'n'}],
      ['employee with no designation, department or grade',ECYC('monthly',{designation:undefined,department:undefined,paygrade:undefined}),{cycle:'monthly',day:'2026-08-10',basic:'30000',absent:'0',other:'0',net:'30000',paidOn:'2026-09-02',note:'n'}]
    ];
    let appDocs=[];
    for(const [label,emp,input] of SHAPES){
      await t('app-built slip ('+label+'): an owner creates it; Mustafa and Arfat cannot; nobody else can',async()=>{
        await reset();
        const d=appSlip('e1',emp,input,AFNAN);appDocs.push(d);
        if(d.paidExternally!==true||d.id.indexOf('e1')<0)throw new Error('the app produced an unexpected document');
        for(const w of [MUSTAFA,ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])await assertFails(setDoc(doc(as(w),'payslips',d.id),Object.assign({},d,{recordedBy:w.u||'x'})));
        await assertSucceeds(setDoc(doc(as(AFNAN),'payslips',d.id),d));
        const d2=appSlip('e1',emp,input,AMMAR);await reset();
        await assertSucceeds(setDoc(doc(as(AMMAR),'payslips',d2.id),d2));
        const stored=await read('payslips/'+d2.id);if(!stored||stored.paidExternally!==true||stored.recordedBy!=='ammar')throw new Error('stored wrong');
      });
    }
    // The same slip from the app, tampered in ONE field, written by an owner: every one must be refused.
    const base=()=>appSlip('e1',ECYC('monthly'),SHAPES[0][2],AFNAN);
    const tamper=(name,mut,pathOverride)=>t('app-built slip, tampered ('+name+') is refused to an owner',async()=>{await reset();const d=base();const at=pathOverride||d.id;   // the path is taken BEFORE the tamper, so a changed d.id really differs from it
      mut(d);await assertFails(setDoc(doc(as(AFNAN),'payslips',at),d));});
    await tamper('recordedBy spoofed to the other owner',d=>{d.recordedBy='ammar';});
    await tamper('recordedBy removed',d=>{delete d.recordedBy;});
    await tamper('id differs from the document path',d=>{d.id='other';});
    await tamper('written at a path that is not its own id',d=>{},'somewhere_else');
    await tamper('status draft',d=>{d.status='draft';});
    await tamper('status removed',d=>{delete d.status;});
    await tamper('an advance deduction',d=>{d.advanceDeduction=500;d.totalDeductions+=500;d.netPayable-=500;});
    await tamper('a loan deduction',d=>{d.loanDeduction=500;d.totalDeductions+=500;d.netPayable-=500;});
    await tamper('net off by one rupee',d=>{d.netPayable+=1;});
    await tamper('negative net',d=>{d.totalDeductions=d.grossSalary+1000;d.netPayable=-1000;});
    await tamper('fractional gross',d=>{d.grossSalary+=0.5;d.netPayable+=0.5;});
    await tamper('fractional net',d=>{d.netPayable+=0.5;});
    await tamper('string net',d=>{d.netPayable=String(d.netPayable);});
    await tamper('string gross',d=>{d.grossSalary=String(d.grossSalary);});
    await tamper('string totalDeductions',d=>{d.totalDeductions=String(d.totalDeductions);});
    await tamper('netPayable removed',d=>{delete d.netPayable;});
    await tamper('grossSalary removed',d=>{delete d.grossSalary;});
    await tamper('totalDeductions removed',d=>{delete d.totalDeductions;});
    await tamper('advanceDeduction removed',d=>{delete d.advanceDeduction;});
    await tamper('loanDeduction removed',d=>{delete d.loanDeduction;});
    await tamper('paidOn in words',d=>{d.paidOn='3 Nov 2026';});
    await tamper('paidOn with a time',d=>{d.paidOn='2026-11-03T10:00';});
    await tamper('paidOn a number',d=>{d.paidOn=20261103;});
    await tamper('paidOn removed',d=>{delete d.paidOn;});
    // A tamper that makes it an ORDINARY slip is not external any more: the rules treat it as today's ordinary slip. Recorded, not hidden.
    await t('app-built slip with paidExternally removed is an ordinary slip (the rules key on == true): an owner may write it, Mustafa too',async()=>{
      await reset();const d=base();delete d.paidExternally;await assertSucceeds(setDoc(doc(as(AFNAN),'payslips',d.id),d));
      await reset();await assertSucceeds(setDoc(doc(as(MUSTAFA),'payslips',d.id),d));});
    // Update / delete on the app-built document, stored first with the rules disabled (so the case does not depend on the create rule).
    const seedApp=async()=>{await reset();const d=base();await seed('payslips/'+d.id,d);return d;};
    for(const w of [AFNAN,AMMAR,MUSTAFA,ARFAT])
      await t(w.u+' cannot UPDATE the app-built earlier-payment slip (note, net, marker, or a full rewrite)',async()=>{const d=await seedApp();
        await assertFails(updateDoc(doc(as(w),'payslips',d.id),{notes:'edited'}));await assertFails(updateDoc(doc(as(w),'payslips',d.id),{netPayable:1}));
        await assertFails(updateDoc(doc(as(w),'payslips',d.id),{paidExternally:false}));
        await assertFails(setDoc(doc(as(w),'payslips',d.id),Object.assign({},d,{notes:'rewrite',recordedBy:w.u})));
        if((await read('payslips/'+d.id)).notes!==d.notes)throw new Error('changed');});
    for(const w of OWNERS)
      await t(w.u+' cannot delete the app-built earlier-payment slip (it is paid)',async()=>{const d=await seedApp();await assertFails(deleteDoc(doc(as(w),'payslips',d.id)));if(!await read('payslips/'+d.id))throw new Error('was deleted');});
    for(const w of [MUSTAFA,ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])
      await t((w.u||'signed-out')+' cannot delete the app-built earlier-payment slip',async()=>{const d=await seedApp();await assertFails(deleteDoc(doc(as(w),'payslips',d.id)));if(!await read('payslips/'+d.id))throw new Error('was deleted');});
    // 11 Nov payments: one outside payment can cover two consecutive 15-day periods, so the owner records TWO slips for one person.
    // Different ids (<cycle>_<periodStart>_<employeeId>): the rules must accept both. Whether periods overlap is judged by the app's
    // transaction (tests/payroll-history.test.js), never by the rules; the third case records that, it is not a feature of the rules.
    await t('two ADJACENT app-built 15-day slips for one person (1-15 Nov and 16-30 Nov) are both accepted for an owner',async()=>{
      await reset();
      const E=ECYC('fortnightly');
      const h1=appSlip('e1',E,{cycle:'fortnightly',day:'2026-11-05',basic:'15000',absent:'0',other:'0',net:'15000',paidOn:'2026-11-20',note:'Paid by hand'},AFNAN);
      const h2=appSlip('e1',E,{cycle:'fortnightly',day:'2026-11-20',basic:'15000',absent:'0',other:'0',net:'15000',paidOn:'2026-11-30',note:'Paid by hand'},AFNAN);
      if(h1.id===h2.id||h1.periodEnd!=='2026-11-15'||h2.periodStart!=='2026-11-16')throw new Error('unexpected periods '+h1.id+' '+h2.id);
      await assertSucceeds(setDoc(doc(as(AFNAN),'payslips',h1.id),h1));
      await assertSucceeds(setDoc(doc(as(AFNAN),'payslips',h2.id),h2));
      for(const d of [h1,h2]){const st=await read('payslips/'+d.id);if(!st||st.paidExternally!==true)throw new Error('not stored: '+d.id);}
      // Mustafa still cannot record either half
      await reset();
      await assertFails(setDoc(doc(as(MUSTAFA),'payslips',h1.id),Object.assign({},h1,{recordedBy:'mustafa'})));
      await assertFails(setDoc(doc(as(MUSTAFA),'payslips',h2.id),Object.assign({},h2,{recordedBy:'mustafa'})));
    });
    await t('RECORDED, not a rules feature: the rules do not judge overlap (a week inside 1-15 Nov is accepted by them); the app refuses it',async()=>{
      await reset();
      const E=ECYC('fortnightly');
      const h1=appSlip('e1',E,{cycle:'fortnightly',day:'2026-11-05',basic:'15000',absent:'0',other:'0',net:'15000',paidOn:'2026-11-20',note:'Paid by hand'},AFNAN);
      const wk=appSlip('e1',E,{cycle:'weekly',day:'2026-11-12',basic:'6923',absent:'0',other:'0',net:'6923',paidOn:'2026-11-20',note:'Paid by hand'},AFNAN);
      await assertSucceeds(setDoc(doc(as(AFNAN),'payslips',h1.id),h1));
      await assertSucceeds(setDoc(doc(as(AFNAN),'payslips',wk.id),wk));
    });
    await t('the app-built slips of all six shapes were produced (the loop above did run)',async()=>{if(appDocs.length!==SHAPES.length)throw new Error('only '+appDocs.length);});
  }

  /* ═══ 5 · Phase C (Dec 2026) — policy loans, owner-only policy, the discount-ladder mirror ═══ */
  console.log('5a · hrm_policies — owners change it; managers may only CREATE (the seed)');
  const POL=(over)=>Object.assign({paygrades:{P1:{label:'Grade 1',salaryMin:0,salaryMax:35000,incrementPercent:5,active:true}},workingDaysPerMonth:26,lastUpdatedBy:'x',lastUpdatedAt:1790000000000},over||{});
  for(const w of [AFNAN,AMMAR,MUSTAFA,ARFAT,QA])
    await t(w.u+' reads hrm_policies (get + list)',async()=>{await reset();await seed('hrm_policies/main',POL());
      await assertSucceeds(getDoc(doc(as(w),'hrm_policies','main')));await assertSucceeds(getDocs(collection(as(w),'hrm_policies')));});
  for(const w of [UMAIR,UZAIB,RAEES,WORKER,'anon'])
    await t((w.u||'signed-out')+' cannot read hrm_policies',async()=>{await reset();await seed('hrm_policies/main',POL());await assertFails(getDoc(doc(as(w),'hrm_policies','main')));});
  for(const w of [AFNAN,AMMAR,MUSTAFA,ARFAT])
    await t(w.u+' creates hrm_policies/main when it does not exist (the app seeds the defaults)',async()=>{await reset();await assertSucceeds(setDoc(doc(as(w),'hrm_policies','main'),POL()));});
  for(const w of [UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])
    await t((w.u||'signed-out')+' cannot create hrm_policies/main',async()=>{await reset();await assertFails(setDoc(doc(as(w),'hrm_policies','main'),POL()));});
  for(const w of OWNERS)
    await t(w.u+' UPDATES hrm_policies (a band, the loan table, the ladder, a full rewrite) and deletes it',async()=>{await reset();await seed('hrm_policies/main',POL());
      await assertSucceeds(updateDoc(doc(as(w),'hrm_policies','main'),{'paygrades.P1.salaryMax':40000,lastUpdatedBy:w.name,lastUpdatedAt:1790000001000}));
      await assertSucceeds(updateDoc(doc(as(w),'hrm_policies','main'),{loanTable:{P1:{maxMultiple:1,maxMonths:6,maxInstallmentPct:20,minServiceMonths:6}},discountLadder:{P1:10,P2:15,P3:20,P4:25,P5:25}}));
      await assertSucceeds(setDoc(doc(as(w),'hrm_policies','main'),POL({workingDaysPerMonth:30})));
      await assertSucceeds(deleteDoc(doc(as(w),'hrm_policies','main')));});
  for(const w of [MUSTAFA,ARFAT])
    await t(w.u+' (manager) can no longer UPDATE or DELETE hrm_policies — not a band, not the loan table, not a full rewrite',async()=>{await reset();await seed('hrm_policies/main',POL());
      await assertFails(updateDoc(doc(as(w),'hrm_policies','main'),{'paygrades.P1.salaryMax':99999}));
      await assertFails(updateDoc(doc(as(w),'hrm_policies','main'),{loanTable:{P1:{maxMultiple:10,maxMonths:60,maxInstallmentPct:100,minServiceMonths:0}}}));
      await assertFails(updateDoc(doc(as(w),'hrm_policies','main'),{discountLadder:{P1:100,P2:100,P3:100,P4:100,P5:100}}));
      await assertFails(setDoc(doc(as(w),'hrm_policies','main'),POL({workingDaysPerMonth:1})));
      await assertFails(deleteDoc(doc(as(w),'hrm_policies','main')));
      const s=await read('hrm_policies/main');if(!s||s.workingDaysPerMonth!==26||s.paygrades.P1.salaryMax!==35000)throw new Error('changed');});
  for(const w of [UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])
    await t((w.u||'signed-out')+' cannot update or delete hrm_policies',async()=>{await reset();await seed('hrm_policies/main',POL());
      await assertFails(updateDoc(doc(as(w),'hrm_policies','main'),{workingDaysPerMonth:1}));await assertFails(deleteDoc(doc(as(w),'hrm_policies','main')));});

  console.log('5b · loans — creating: only a CALCULATED loan, pending for Mustafa; an old (legacy-shaped) client is refused');
  // A policy loan as the plan's section 2.2 describes it (calc fields, whole-rupee totals, empty history, requestedBy = the caller).
  const LOAN_NEW=(id,u,over)=>Object.assign({id,employeeId:'e1',employeeName:'Employee A',principal:30000,interestAmount:0,totalAmount:30000,
    calcInstallment:5000,calcMonths:6,gradeAtApproval:'P2',monthlyDeduction:5000,startMonth:'2026-12',endMonth:'2027-05',totalMonths:6,reason:'Sample',
    approvedBy:'',approvedAt:null,status:'pending',paidVia:'',paidOn:'',remainingBalance:30000,paymentHistory:[],notes:'',basisAmount:30000,basisKind:'salary',
    requestedBy:u,requestedByName:u.toUpperCase(),requestedAt:1790000000000,createdVia:'policy',override:null,eligibility:{ok:true,reasons:[]}},over||{});
  const APPROVE=(u,over)=>Object.assign({status:'active',approvedBy:u.toUpperCase(),approvedByU:u,approvedAt:1790000100000},over||{});
  // What loanSubmit wrote before Phase C (and every existing loan): no calc fields.
  const LOAN_LEGACY=(id,over)=>Object.assign({id,employeeId:'e1',employeeName:'Employee A',totalAmount:30000,monthlyDeduction:5000,startMonth:'2026-10',endMonth:'2027-03',
    totalMonths:6,reason:'Old',approvedBy:'AFNAN',approvedAt:1780000000000,status:'active',paidVia:'',paidOn:'',remainingBalance:30000,paymentHistory:[],notes:''},over||{});
  const PAYMENT={remainingBalance:25000,paymentHistory:[{month:'2026-12',period:'1–15 Dec 2026',slipId:'s1',amountDeducted:5000,remainingAfter:25000}]};
  const COMPLETE={remainingBalance:0,paymentHistory:[{month:'2026-12',period:'December 2026',slipId:'s1',amountDeducted:30000,remainingAfter:0}],status:'completed',completedAt:1790000300000};
  const ACTIVE=(id,u,over)=>Object.assign(LOAN_NEW(id,u),APPROVE('afnan'),over||{});

  await t('Mustafa creates a pending policy loan (requestedBy = him, approvedAt null)',async()=>{await reset();await assertSucceeds(setDoc(doc(as(MUSTAFA),'loans','l1'),LOAN_NEW('l1','mustafa')));});
  for(const w of OWNERS)
    await t(w.u+' creates a pending policy loan, and also an ALREADY-APPROVED one (active, approvedByU = themselves)',async()=>{await reset();
      await assertSucceeds(setDoc(doc(as(w),'loans','l1'),LOAN_NEW('l1',w.u)));
      await assertSucceeds(setDoc(doc(as(w),'loans','l2'),Object.assign(LOAN_NEW('l2',w.u),APPROVE(w.u))));});
  await t('Mustafa cannot create an ACTIVE loan (approval is an owner\'s)',async()=>{await reset();
    await assertFails(setDoc(doc(as(MUSTAFA),'loans','l1'),Object.assign(LOAN_NEW('l1','mustafa'),APPROVE('mustafa'))));});
  await t('an owner cannot record an active loan approved in someone else\'s name or with no approval time',async()=>{await reset();
    await assertFails(setDoc(doc(as(AFNAN),'loans','l1'),Object.assign(LOAN_NEW('l1','afnan'),APPROVE('ammar'))));
    await assertFails(setDoc(doc(as(AFNAN),'loans','l2'),Object.assign(LOAN_NEW('l2','afnan'),APPROVE('afnan',{approvedAt:null}))));
    {const d=Object.assign(LOAN_NEW('l3','afnan'),APPROVE('afnan'));delete d.approvedByU;await assertFails(setDoc(doc(as(AFNAN),'loans','l3'),d));}});
  for(const w of [ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])
    await t((w.u||'signed-out')+' cannot create a loan, even a perfect pending one',async()=>{await reset();await assertFails(setDoc(doc(as(w),'loans','l1'),LOAN_NEW('l1',w.u||'x')));});
  for(const w of [AFNAN,AMMAR,MUSTAFA])
    await t(w.u+' cannot create a LEGACY-shaped loan (what an old cached client\'s loanSubmit writes) — a visible permission error',async()=>{await reset();
      await assertFails(setDoc(doc(as(w),'loans','l1'),LOAN_LEGACY('l1')));
      await assertFails(setDoc(doc(as(w),'loans','l2'),LOAN_LEGACY('l2',{monthlyDeduction:0,totalMonths:0,startMonth:'',endMonth:''})));});
  const lnTamper=(name,mut,who,seedAs)=>t('tampered new loan ('+name+') is refused to '+(who||MUSTAFA).u,async()=>{await reset();
    const d=LOAN_NEW('l1',(seedAs||who||MUSTAFA).u);mut(d);await assertFails(setDoc(doc(as(who||MUSTAFA),'loans','l1'),d));});
  await lnTamper('calcInstallment removed',d=>{delete d.calcInstallment;});
  await lnTamper('calcInstallment 0',d=>{d.calcInstallment=0;d.monthlyDeduction=0;});
  await lnTamper('calcInstallment a string',d=>{d.calcInstallment='5000';});
  await lnTamper('calcInstallment fractional',d=>{d.calcInstallment=5000.5;d.monthlyDeduction=5000.5;});
  await lnTamper('calcMonths removed',d=>{delete d.calcMonths;});
  await lnTamper('calcMonths 0',d=>{d.calcMonths=0;});
  await lnTamper('calcMonths 61',d=>{d.calcMonths=61;});
  await lnTamper('calcMonths fractional',d=>{d.calcMonths=6.5;});
  await lnTamper('gradeAtApproval removed',d=>{delete d.gradeAtApproval;});
  await lnTamper('gradeAtApproval P6',d=>{d.gradeAtApproval='P6';});
  await lnTamper('gradeAtApproval empty',d=>{d.gradeAtApproval='';});
  await lnTamper('gradeAtApproval lower-case',d=>{d.gradeAtApproval='p2';});
  await lnTamper('totalAmount 0',d=>{d.totalAmount=0;d.principal=0;d.remainingBalance=0;});
  await lnTamper('totalAmount negative',d=>{d.totalAmount=-30000;d.principal=-30000;d.remainingBalance=-30000;});
  await lnTamper('totalAmount fractional',d=>{d.totalAmount=30000.5;d.remainingBalance=30000.5;});
  await lnTamper('totalAmount a string',d=>{d.totalAmount='30000';});
  await lnTamper('principal removed',d=>{delete d.principal;});
  await lnTamper('interestAmount removed',d=>{delete d.interestAmount;});
  await lnTamper('totalAmount != principal + interest',d=>{d.interestAmount=1;});
  await lnTamper('interest negative',d=>{d.interestAmount=-1;d.principal=30001;});
  await lnTamper('monthlyDeduction differs from calcInstallment',d=>{d.monthlyDeduction=4000;});
  await lnTamper('monthlyDeduction removed',d=>{delete d.monthlyDeduction;});
  await lnTamper('remainingBalance differs from totalAmount',d=>{d.remainingBalance=1000;});
  await lnTamper('remainingBalance removed',d=>{delete d.remainingBalance;});
  await lnTamper('paymentHistory not empty',d=>{d.paymentHistory=[{month:'2026-11',amountDeducted:100,remainingAfter:29900}];});
  await lnTamper('paymentHistory removed',d=>{delete d.paymentHistory;});
  await lnTamper('requestedBy is someone else',d=>{d.requestedBy='ammar';});
  await lnTamper('requestedBy removed',d=>{delete d.requestedBy;});
  await lnTamper('pending but approvedAt already set',d=>{d.approvedAt=1790000100000;});
  await lnTamper('status completed',d=>{d.status='completed';});
  await lnTamper('status paused',d=>{d.status='paused';});
  await lnTamper('status removed',d=>{d.status='removed';});
  await lnTamper('status rejected',d=>{d.status='rejected';});
  await lnTamper('status open',d=>{d.status='open';});
  await lnTamper('employeeId empty',d=>{d.employeeId='';});
  await lnTamper('employeeId removed',d=>{delete d.employeeId;});
  await lnTamper('an owner\'s loan with requestedBy = the other owner',d=>{d.requestedBy='ammar';},AFNAN);

  console.log('5b · loans — approving, rejecting, editing a pending loan');
  const seedPending=async(id)=>{await reset();await seed('loans/'+(id||'l1'),LOAN_NEW(id||'l1','mustafa'));};
  for(const w of OWNERS)
    await t(w.u+' APPROVES a pending loan (pending -> active, approvedByU = themselves) and the stored loan is active with the calc fields intact',async()=>{await seedPending();
      await assertSucceeds(updateDoc(doc(as(w),'loans','l1'),APPROVE(w.u,{eligibility:{ok:true,reasons:[]},policySnapshot:{maxMultiple:1.5,maxMonths:9}})));
      const s=await read('loans/l1');if(s.status!=='active'||s.approvedByU!==w.u||s.calcInstallment!==5000||s.gradeAtApproval!=='P2'||s.requestedBy!=='mustafa')throw new Error('stored wrong');});
  for(const w of OWNERS)
    await t(w.u+' REJECTS a pending loan (rejectedBy = themselves, a reason)',async()=>{await seedPending();
      await assertSucceeds(updateDoc(doc(as(w),'loans','l1'),{status:'rejected',rejectedBy:w.u,rejectedAt:1790000100000,rejectReason:'Over the limit'}));
      const s=await read('loans/l1');if(s.status!=='rejected'||s.rejectedBy!==w.u)throw new Error('stored wrong');});
  await t('an owner cannot approve in another name, with no approval time, or with the calc fields broken',async()=>{await seedPending();
    await assertFails(updateDoc(doc(as(AFNAN),'loans','l1'),APPROVE('ammar')));
    await assertFails(updateDoc(doc(as(AFNAN),'loans','l1'),APPROVE('afnan',{approvedAt:null})));
    await assertFails(updateDoc(doc(as(AFNAN),'loans','l1'),APPROVE('afnan',{calcInstallment:1})));            // monthlyDeduction no longer equals it
    await assertFails(updateDoc(doc(as(AFNAN),'loans','l1'),APPROVE('afnan',{gradeAtApproval:'P9'})));
    await assertFails(updateDoc(doc(as(AFNAN),'loans','l1'),APPROVE('afnan',{requestedBy:'arfat'})));          // the requester cannot be rewritten at approval
    await assertFails(updateDoc(doc(as(AFNAN),'loans','l1'),{status:'active',approvedAt:1790000100000}));      // no approvedByU
    await assertFails(updateDoc(doc(as(AFNAN),'loans','l1'),{status:'rejected',rejectedBy:'ammar',rejectedAt:1}));
    await assertFails(updateDoc(doc(as(AFNAN),'loans','l1'),{status:'rejected',rejectedBy:'afnan'}));
    await assertFails(updateDoc(doc(as(AFNAN),'loans','l1'),{status:'paused'}));                                // a pending loan leaves pending only by approval or rejection
    await assertFails(updateDoc(doc(as(AFNAN),'loans','l1'),{status:'completed',remainingBalance:0,completedAt:1}));
    if((await read('loans/l1')).status!=='pending')throw new Error('changed');});
  await t('an owner can edit a pending loan while it stays pending, remove it, and can never put a loan BACK to pending',async()=>{await seedPending();
    await assertSucceeds(updateDoc(doc(as(AFNAN),'loans','l1'),{notes:'checked with Ammar'}));
    await assertSucceeds(updateDoc(doc(as(AFNAN),'loans','l1'),{status:'removed',removedAt:1,removedBy:'afnan',removeReason:'asked in error'}));
    await reset();await seed('loans/l2',ACTIVE('l2','mustafa'));
    await assertFails(updateDoc(doc(as(AFNAN),'loans','l2'),{status:'pending',approvedAt:null}));});
  for(const w of [MUSTAFA,ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])
    await t((w.u||'signed-out')+' cannot approve, reject or edit a pending loan',async()=>{await seedPending();
      await assertFails(updateDoc(doc(as(w),'loans','l1'),APPROVE(w.u||'x')));
      await assertFails(updateDoc(doc(as(w),'loans','l1'),{status:'rejected',rejectedBy:w.u||'x',rejectedAt:1}));
      await assertFails(updateDoc(doc(as(w),'loans','l1'),{notes:'edited'}));
      await assertFails(updateDoc(doc(as(w),'loans','l1'),{remainingBalance:0}));
      if((await read('loans/l1')).status!=='pending')throw new Error('changed');});

  console.log('5b · loans — what Mustafa may still do (pause, resume, what marking a payslip paid writes) and what he may not');
  for(const [label,mk] of [['a calculated loan',id=>ACTIVE(id,'mustafa')],['a legacy loan',id=>LOAN_LEGACY(id)],['a legacy loan with no remainingBalance or history (older import)',id=>{const d=LOAN_LEGACY(id);delete d.remainingBalance;delete d.paymentHistory;return d;}]]){
    await t('Mustafa pauses and resumes '+label+' (status only)',async()=>{await reset();await seed('loans/l1',mk('l1'));
      await assertSucceeds(updateDoc(doc(as(MUSTAFA),'loans','l1'),{status:'paused'}));
      if((await read('loans/l1')).status!=='paused')throw new Error('not paused');
      await assertSucceeds(updateDoc(doc(as(MUSTAFA),'loans','l1'),{status:'active'}));
      if((await read('loans/l1')).status!=='active')throw new Error('not resumed');});
    await t('Mustafa marks a payslip paid against '+label+': a part payment, then the last installment (status completed + completedAt)',async()=>{await reset();await seed('loans/l1',mk('l1'));
      await assertSucceeds(updateDoc(doc(as(MUSTAFA),'loans','l1'),PAYMENT));
      await assertSucceeds(updateDoc(doc(as(MUSTAFA),'loans','l1'),COMPLETE));
      const s=await read('loans/l1');if(s.status!=='completed'||s.remainingBalance!==0||s.completedAt!==1790000300000)throw new Error('stored wrong');});
    await t('Mustafa CANNOT, on '+label+': change an installment or a total, a calc field, remove it, reopen it, set it pending, or add any other field',async()=>{await reset();await seed('loans/l1',mk('l1'));
      for(const bad of [{monthlyDeduction:1},{monthlyDeduction:0},{totalAmount:1},{totalMonths:1},{calcInstallment:1},{calcMonths:1},{gradeAtApproval:'P5'},{principal:1},
        {status:'removed',removedBy:'mustafa'},{status:'pending',approvedAt:null},{status:'rejected',rejectedBy:'mustafa'},{notes:'x'},{approvedBy:'MUSTAFA'},{approvedByU:'mustafa'},
        {status:'paused',monthlyDeduction:0},{status:'paused',remainingBalance:1},{status:'active',notes:'x'},{status:'completed'},{status:'completed',remainingBalance:5,completedAt:1},Object.assign({},COMPLETE,{monthlyDeduction:1}),Object.assign({},COMPLETE,{totalAmount:1}),Object.assign({},COMPLETE,{notes:'x'}),Object.assign({},COMPLETE,{approvedByU:'mustafa'}),
        {status:'completed',remainingBalance:0},{remainingBalance:1,paymentHistory:[],notes:'x'},{remainingBalance:1,monthlyDeduction:1},{installmentSetBy:'mustafa'}])
        await assertFails(updateDoc(doc(as(MUSTAFA),'loans','l1'),bad));
      const s=await read('loans/l1');if(s.status!=='active'||s.monthlyDeduction!==5000)throw new Error('changed');});
  }
  await t('Mustafa cannot mark a PAUSED loan paid or complete it, and cannot resume with a side-write',async()=>{await reset();await seed('loans/l1',ACTIVE('l1','mustafa',{status:'paused'}));
    await assertFails(updateDoc(doc(as(MUSTAFA),'loans','l1'),PAYMENT));await assertFails(updateDoc(doc(as(MUSTAFA),'loans','l1'),COMPLETE));
    await assertFails(updateDoc(doc(as(MUSTAFA),'loans','l1'),{status:'active',monthlyDeduction:1}));
    await assertFails(updateDoc(doc(as(MUSTAFA),'loans','l1'),{status:'completed'}));});
  await t('Mustafa cannot touch a completed, removed or rejected loan',async()=>{
    for(const st of ['completed','removed','rejected']){await reset();await seed('loans/l1',ACTIVE('l1','mustafa',{status:st}));
      await assertFails(updateDoc(doc(as(MUSTAFA),'loans','l1'),{status:'active'}));await assertFails(updateDoc(doc(as(MUSTAFA),'loans','l1'),PAYMENT));}});
  for(const w of [ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])
    await t((w.u||'signed-out')+' cannot pause, resume or mark a loan paid',async()=>{await reset();await seed('loans/l1',ACTIVE('l1','mustafa'));await seed('loans/l2',LOAN_LEGACY('l2'));
      for(const id of ['l1','l2']){await assertFails(updateDoc(doc(as(w),'loans',id),{status:'paused'}));await assertFails(updateDoc(doc(as(w),'loans',id),PAYMENT));await assertFails(updateDoc(doc(as(w),'loans',id),COMPLETE));}});

  console.log('5b · loans — owners keep everything else; delete is the owners\'');
  for(const w of OWNERS){
    await t(w.u+' pauses, resumes, takes a payment, sets a LEGACY installment (and it stays legacy), removes, edits a figure',async()=>{await reset();await seed('loans/l1',LOAN_LEGACY('l1'));
      await assertSucceeds(updateDoc(doc(as(w),'loans','l1'),{status:'paused'}));await assertSucceeds(updateDoc(doc(as(w),'loans','l1'),{status:'active'}));
      await assertSucceeds(updateDoc(doc(as(w),'loans','l1'),PAYMENT));await assertSucceeds(updateDoc(doc(as(w),'loans','l1'),COMPLETE));
      await reset();await seed('loans/l2',LOAN_LEGACY('l2'));
      await assertSucceeds(updateDoc(doc(as(w),'loans','l2'),{monthlyDeduction:4000,installmentSetBy:w.u,installmentSetByName:w.name,installmentSetAt:1790000100000,installmentSuggested:4500}));
      const s=await read('loans/l2');if(s.monthlyDeduction!==4000||s.calcInstallment!==undefined)throw new Error('stored wrong');
      await assertSucceeds(updateDoc(doc(as(w),'loans','l2'),{status:'removed',removedAt:1,removedBy:w.u,removeReason:'x',removedFromStatus:'active'}));
      await reset();await seed('loans/l3',ACTIVE('l3','mustafa'));await assertSucceeds(updateDoc(doc(as(w),'loans','l3'),{totalAmount:31000,remainingBalance:31000}));});
    await t(w.u+' deletes a loan',async()=>{await reset();await seed('loans/l1',LOAN_LEGACY('l1'));await assertSucceeds(deleteDoc(doc(as(w),'loans','l1')));if(await read('loans/l1'))throw new Error('still there');});
  }
  for(const w of [MUSTAFA,ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])
    await t((w.u||'signed-out')+' cannot delete a loan',async()=>{await reset();await seed('loans/l1',LOAN_LEGACY('l1'));await seed('loans/l2',ACTIVE('l2','mustafa'));
      await assertFails(deleteDoc(doc(as(w),'loans','l1')));await assertFails(deleteDoc(doc(as(w),'loans','l2')));if(!await read('loans/l1'))throw new Error('deleted');});
  console.log('5b · loans — reading (unchanged: owners, managers, QA)');
  for(const w of [AFNAN,AMMAR,MUSTAFA,ARFAT,QA])
    await t(w.u+' reads a loan (get + list)',async()=>{await reset();await seed('loans/l1',LOAN_LEGACY('l1'));await assertSucceeds(getDoc(doc(as(w),'loans','l1')));await assertSucceeds(getDocs(collection(as(w),'loans')));});
  for(const w of [UMAIR,UZAIB,RAEES,WORKER,'anon'])
    await t((w.u||'signed-out')+' cannot read a loan',async()=>{await reset();await seed('loans/l1',LOAN_LEGACY('l1'));await assertFails(getDoc(doc(as(w),'loans','l1')));await assertFails(getDocs(collection(as(w),'loans')));});
  // The plan's hypothesis (section 2.2): the loader's orderBy('approvedAt','desc') INCLUDES a pending loan whose approvedAt is null and
  // excludes only a document that LACKS the field. Proven here, in the emulator, with the loader's own query shape.
  await t('the loader\'s orderBy(\'approvedAt\',\'desc\') includes a pending loan with approvedAt: null (and omits a document with no approvedAt at all)',async()=>{await reset();
    await seed('loans/a',LOAN_LEGACY('a'));await seed('loans/b',LOAN_NEW('b','mustafa'));const nf=LOAN_LEGACY('c');delete nf.approvedAt;await seed('loans/c',nf);
    const ids=(await getDocs(query(collection(as(AFNAN),'loans'),orderBy('approvedAt','desc')))).docs.map(d=>d.id).sort().join(',');
    if(ids!=='a,b')throw new Error('got '+ids+' (expected a,b)');});

  console.log('5c · hrm_discounts/current — an owner-written EXACT COPY of the policy ladder; everyone signed in reads it');
  const LAD={P1:10,P2:15,P3:20,P4:25,P5:25};
  const MIR=(u,lad,over)=>Object.assign({ladder:Object.assign({},lad||LAD),updatedAt:1790000000000,updatedBy:u},over||{});
  for(const w of [AFNAN,AMMAR,MUSTAFA,ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA])
    await t(w.u+' reads the ladder mirror (get + list) — it holds no person-level data',async()=>{await reset();await seed('hrm_discounts/current',MIR('afnan'));
      await assertSucceeds(getDoc(doc(as(w),'hrm_discounts','current')));await assertSucceeds(getDocs(collection(as(w),'hrm_discounts')));});
  await t('a signed-out caller cannot read the mirror',async()=>{await reset();await seed('hrm_discounts/current',MIR('afnan'));await assertFails(getDoc(doc(as('anon'),'hrm_discounts','current')));});
  for(const w of OWNERS){
    await t(w.u+' publishes the mirror when the policy has no stored ladder (the decided defaults), then updates it',async()=>{await reset();await seed('hrm_policies/main',POL());
      await assertSucceeds(setDoc(doc(as(w),'hrm_discounts','current'),MIR(w.u)));
      await seed('hrm_policies/main',POL({discountLadder:{P1:5,P2:5,P3:5,P4:5,P5:5}}));
      await assertSucceeds(setDoc(doc(as(w),'hrm_discounts','current'),MIR(w.u,{P1:5,P2:5,P3:5,P4:5,P5:5})));});
    await t(w.u+' saves a new ladder: the policy and the mirror in ONE batch (getAfter sees the policy as it will be)',async()=>{await reset();await seed('hrm_policies/main',POL({discountLadder:LAD}));await seed('hrm_discounts/current',MIR(w.u));
      const NEW={P1:12,P2:15,P3:22,P4:25,P5:30};
      const db=as(w);const b=writeBatch(db);b.update(doc(db,'hrm_policies','main'),{discountLadder:NEW,lastUpdatedBy:w.name,lastUpdatedAt:1790000005000});
      b.set(doc(db,'hrm_discounts','current'),MIR(w.u,NEW,{updatedAt:1790000005000}));await assertSucceeds(b.commit());
      const s=await read('hrm_discounts/current');if(s.ladder.P1!==12||s.ladder.P5!==30)throw new Error('mirror not updated');});
  }
  await t('the mirror alone, with a ladder the policy does not hold, is refused (stale, forged, one grade different)',async()=>{await reset();await seed('hrm_policies/main',POL({discountLadder:LAD}));
    await assertFails(setDoc(doc(as(AFNAN),'hrm_discounts','current'),MIR('afnan',Object.assign({},LAD,{P5:30}))));
    await assertFails(setDoc(doc(as(AFNAN),'hrm_discounts','current'),MIR('afnan',{P1:0,P2:0,P3:0,P4:0,P5:0})));
    await reset();await seed('hrm_policies/main',POL());     // no ladder stored = the defaults
    await assertFails(setDoc(doc(as(AFNAN),'hrm_discounts','current'),MIR('afnan',Object.assign({},LAD,{P3:21}))));});
  await t('a batch whose mirror disagrees with the policy ladder IT writes is refused (the stale ladder is not accepted beside a new one)',async()=>{await reset();
    await seed('hrm_policies/main',POL({discountLadder:LAD}));await seed('hrm_discounts/current',MIR('afnan'));
    const db=as(AFNAN);const b=writeBatch(db);b.update(doc(db,'hrm_policies','main'),{discountLadder:{P1:12,P2:15,P3:20,P4:25,P5:25}});b.set(doc(db,'hrm_discounts','current'),MIR('afnan',LAD,{updatedAt:1790000009000}));
    await assertFails(b.commit());
    if((await read('hrm_policies/main')).discountLadder.P1!==10)throw new Error('the policy half of a refused batch landed');});
  await t('RECORDED: the rules do not force the mirror to move when the policy ladder changes on its own (the app writes both in one batch); an owner\'s next mirror write must then match',async()=>{await reset();
    await seed('hrm_policies/main',POL({discountLadder:LAD}));await seed('hrm_discounts/current',MIR('afnan'));
    await assertSucceeds(updateDoc(doc(as(AFNAN),'hrm_policies','main'),{discountLadder:{P1:12,P2:15,P3:20,P4:25,P5:25}}));
    await assertFails(setDoc(doc(as(AFNAN),'hrm_discounts','current'),MIR('afnan',LAD,{updatedAt:1790000009000})));
    await assertSucceeds(setDoc(doc(as(AFNAN),'hrm_discounts','current'),MIR('afnan',{P1:12,P2:15,P3:20,P4:25,P5:25},{updatedAt:1790000009000})));});
  await t('the mirror is refused when the policy document does not exist',async()=>{await reset();await assertFails(setDoc(doc(as(AFNAN),'hrm_discounts','current'),MIR('afnan')));});
  const dsT=(name,mut,pol)=>t('tampered mirror ('+name+') is refused to an owner',async()=>{await reset();await seed('hrm_policies/main',pol||POL({discountLadder:LAD}));const d=MIR('afnan');mut(d);
    await assertFails(setDoc(doc(as(AFNAN),'hrm_discounts','current'),d));});
  await dsT('a grade missing',d=>{delete d.ladder.P5;});
  await dsT('an extra grade',d=>{d.ladder.P6=10;});
  await dsT('an extra top-level key',d=>{d.note='x';});
  await dsT('ladder removed',d=>{delete d.ladder;});
  await dsT('ladder not a map',d=>{d.ladder=[10,15,20,25,25];});
  await dsT('a value 101',d=>{d.ladder.P4=101;},POL({discountLadder:Object.assign({},LAD,{P4:101})}));
  await dsT('a value -1',d=>{d.ladder.P1=-1;},POL({discountLadder:Object.assign({},LAD,{P1:-1})}));
  await dsT('a fractional value',d=>{d.ladder.P2=12.5;},POL({discountLadder:Object.assign({},LAD,{P2:12.5})}));
  await dsT('a string value',d=>{d.ladder.P2='15';});
  await dsT('updatedBy is the other owner',d=>{d.updatedBy='ammar';});
  await dsT('updatedBy removed',d=>{delete d.updatedBy;});
  await dsT('updatedAt removed',d=>{delete d.updatedAt;});
  await dsT('updatedAt fractional',d=>{d.updatedAt=1790000000000.5;});
  await dsT('updatedAt a string',d=>{d.updatedAt='now';});
  await t('only the document id "current" is writable (another id is refused even for an exact copy)',async()=>{await reset();await seed('hrm_policies/main',POL({discountLadder:LAD}));
    await assertFails(setDoc(doc(as(AFNAN),'hrm_discounts','other'),MIR('afnan')));await assertFails(setDoc(doc(as(AFNAN),'hrm_discounts','current2'),MIR('afnan')));});
  for(const w of [MUSTAFA,ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])
    await t((w.u||'signed-out')+' cannot write the mirror, even an exact copy of the policy ladder',async()=>{await reset();await seed('hrm_policies/main',POL({discountLadder:LAD}));
      await assertFails(setDoc(doc(as(w),'hrm_discounts','current'),MIR(w.u||'x')));
      await seed('hrm_discounts/current',MIR('afnan'));await assertFails(updateDoc(doc(as(w),'hrm_discounts','current'),{updatedAt:1790000009999}));});
  for(const w of [AFNAN,AMMAR,MUSTAFA,ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])
    await t((w.u||'signed-out')+' cannot delete the mirror',async()=>{await reset();await seed('hrm_discounts/current',MIR('afnan'));await assertFails(deleteDoc(doc(as(w),'hrm_discounts','current')));if(!await read('hrm_discounts/current'))throw new Error('deleted');});
  await t('a PARTIAL update by an owner (one grade) is allowed only when the result equals the policy ladder',async()=>{await reset();await seed('hrm_policies/main',POL({discountLadder:LAD}));await seed('hrm_discounts/current',MIR('afnan'));
    await assertSucceeds(updateDoc(doc(as(AFNAN),'hrm_discounts','current'),{updatedAt:1790000009999}));
    await assertFails(updateDoc(doc(as(AFNAN),'hrm_discounts','current'),{'ladder.P1':99}));});

  /* ═══ 4 · differential against the OLD rules ═══ */
  console.log('4 · differential — everything that is not Phase A\'s change is byte-for-byte the same answer');
  let OLD=null;
  try{OLD=process.env.OLD_RULES_FILE?fs.readFileSync(process.env.OLD_RULES_FILE,'utf8'):execSync('git show '+(process.env.BASE_REF||'47d5543')+':firestore.rules',{cwd:REPO,encoding:'utf8',maxBuffer:1<<26,stdio:['ignore','pipe','ignore']});}catch(e){OLD=null;}
  if(T_ONLY&&!T_ONLY.test('zero unintended')) console.log('  SKIP (T_ONLY) differential');
  else if(!OLD) console.log('  SKIP the old ruleset is unavailable (set OLD_RULES_FILE) — the differential did not run');
  else {
    const envO=await initializeTestEnvironment({projectId:PROJ+'-old',firestore:Object.assign({rules:OLD},hostOpt())});
    const asE=(e,w)=>w==='anon'?e.unauthenticatedContext().firestore():e.authenticatedContext(w.uid,{email:w.email}).firestore();
    const seedE=(e,p,data)=>e.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),...p.split('/')),data);});
    const ok=async fn=>{try{await fn();return 'ok';}catch(e){return 'no';}};
    const personas=[AFNAN,AMMAR,MUSTAFA,ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'];
    const label=w=>w.u||'signed-out';
    // Outcomes for get / list / create / update / delete on one path, in one environment.
    async function cells(e,w,coll,id,mk,upd){
      await e.clearFirestore();
      await seedE(e,coll+'/'+id,mk(id));
      const db=()=>asE(e,w);const r=[];
      r.push(await ok(()=>getDoc(doc(db(),coll,id))));
      r.push(await ok(()=>getDocs(collection(db(),coll))));
      r.push(await ok(()=>setDoc(doc(db(),coll,id+'_new'),mk(id+'_new'))));
      r.push(await ok(()=>updateDoc(doc(db(),coll,id),upd)));
      r.push(await ok(()=>deleteDoc(doc(db(),coll,id))));
      return r.join(',');
    }
    const paths=[['employees','e1',()=>EMP(),{phone:'x'}],['payslips','s1',id=>SLIP(id,{checkedBy:'ammar',checkedNet:30000}),{status:'paid'}],
      ['payslips','s2',id=>SLIP(id,{status:'paid',paidVia:'cash',paidExternally:false}),{notes:'n'}]];
    let nCells=0;const diffs=[];
    for(const [coll,id,mk,upd] of paths)for(const w of personas){
      const o=await cells(envO,w,coll,id,mk,upd),n=await cells(env,w,coll,id,mk,upd);nCells+=5;
      const fulfil=w===UMAIR;                                                          // Phase D: Umair's get and list of employees and payslips narrowed (create / update / delete untouched)
      if(fulfil){const a=o.split(','),b=n.split(',');if(a[0]!=='ok'||a[1]!=='ok'||b[0]!=='no'||b[1]!=='no'||a.slice(2).join()!==b.slice(2).join())diffs.push(coll+'/'+id+' umair (Phase D intended read narrowing): old['+o+'] new['+n+']');continue;}
      // 17 Dec 2026: get and list narrowed for the three people who are not an owner, a manager, QA or Umair. WORKER owns the seeded employee e1
      // (username emp-a) so its get stays ok; the payslip cell seeds no employee, so its own-slip proof has nothing to read and it is refused here
      // (the own-slip case itself is asserted above and in tests/rules-emulator-employees.js). Create / update / delete are untouched.
      if(w===WORKER||w===UZAIB||w===RAEES){const a=o.split(','),b=n.split(',');const wantGet=(w===WORKER&&coll==='employees')?a[0]:'no';
        if(b[0]!==wantGet||b[1]!=='no'||a.slice(2).join()!==b.slice(2).join())diffs.push(coll+'/'+id+' '+label(w)+' (17 Dec read narrowing): old['+o+'] new['+n+']');continue;}
      const intended=coll==='employees'&&(w===MUSTAFA||w===ARFAT);                    // delete narrowed to owners
      const frozen=coll==='payslips'&&id==='s2'&&(w===AFNAN||w===AMMAR||w===MUSTAFA);  // Phase B: a PAID ordinary slip is no longer updatable
      if(intended){if(o!=='ok,ok,ok,ok,ok'||n!=='ok,ok,ok,ok,no')diffs.push(coll+' '+label(w)+' (intended change): old['+o+'] new['+n+']');}
      // Dec 2026 (rules comment "a PAID slip is never deleted", asserted by the delete tests in part 3 above): a paid slip cannot be deleted either, so s2's delete cell is 'no' too
      else if(frozen){if(o!=='ok,ok,ok,ok,ok'||n!=='ok,ok,ok,no,no')diffs.push(coll+'/'+id+' '+label(w)+' (Phase B intended change): old['+o+'] new['+n+']');}
      // s1's cells run in order: the update turns the slip paid, so the delete that follows is refused by the new rules (a paid slip is never deleted) and allowed by the old
      else if(coll==='payslips'&&id==='s1'&&(w===AFNAN||w===AMMAR||w===MUSTAFA)){if(o!=='ok,ok,ok,ok,ok'||n!=='ok,ok,ok,ok,no')diffs.push(coll+'/'+id+' '+label(w)+' (update pays it, then a paid slip cannot be deleted): old['+o+'] new['+n+']');}
      else if(o!==n)diffs.push(coll+'/'+id+' as '+label(w)+': old['+o+'] new['+n+']');
    }
    await t('zero unintended differences across '+nCells+' (persona × path × operation) cells for employees and ordinary payslips (the intended changes: employees delete, paid ordinary payslip update, Umair\'s get / list of both - Phase D, and the 17 Dec read narrowing for a worker, Uzaib and Raees)',async()=>{if(diffs.length)throw new Error(diffs.length+' differ: '+diffs.join(' ;; '));});
    await t('the old rules had NO staff_directory block (default deny) — and had NO external-slip rule: Mustafa could create one',async()=>{
      await envO.clearFirestore();
      await assertFails(getDoc(doc(asE(envO,AFNAN),'staff_directory','e1')));
      await assertSucceeds(setDoc(doc(asE(envO,MUSTAFA),'payslips','x1'),EXT('x1','mustafa')));});
    await envO.cleanup();
  }

  /* ═══ 5e · documents written by the APP'S OWN Phase C writers (js/loans-policy.js, js/policy-engine-c.js, js/hrm.js mark-paid / pause / resume) ═══ */
  console.log('5e · what the app\'s own Phase C writers write, replayed through these rules as the real people (only when the files exist)');
  const C_FILES=['js/payroll-policy.js','js/payroll-core.js','js/loans-policy.js','js/policy-engine-c.js'];
  if(!C_FILES.every(f=>fs.existsSync(path.join(REPO,f)))) console.log('  SKIP a Phase C file does not exist in this checkout — the app-built cross-check did not run');
  else {
    // The writer runs over the real js/hrm.js and the in-memory Firestore of tests/hrm-fake-db.js (real transactions and batches); every
    // document it writes is recorded as a before/after difference and then REPLAYED here, in ONE batch, through the real rules, after
    // seeding the emulator with the same "before" state (rules off). So the rule and the client that has to satisfy it are tested together.
    const harness=require('./harness.js');
    const FK=require('./hrm-fake-db.js');
    const CNOW=Date.UTC(2026,11,10,8,0,0);     // Thu 2026-12-10 13:00 in Pakistan
    const SESS=(w,role)=>({uid:w.uid,name:w.name,u:w.u,role,email:w.email});
    const S_AFNAN=SESS(AFNAN,'owner'),S_AMMAR=SESS(AMMAR,'owner'),S_MUSTAFA=SESS(MUSTAFA,'manager');
    const CEMP=(id,name,x)=>Object.assign({name,username:'user-'+id,designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:30000,status:'active',k40UserId:'',
      payCycle:'monthly',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0,joinDate:'2024-01-01'},x||{});
    const CPOL=()=>({workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3});
    const cclone=x=>JSON.parse(JSON.stringify(x));
    const colOf=(seedM,c)=>Object.keys(seedM).filter(k=>k.indexOf(c+'/')===0&&k.split('/').length===2).map(k=>Object.assign({_id:k.split('/')[1]},cclone(seedM[k])));
    function mkC(seedM,session,extraGlobals){
      const db=FK.makeDb(cclone(seedM),{allow:FK.hrmAllow(()=>app.ctx.session.u)});
      const globals=Object.assign({},db.api,{Date:FK.fixedDate(CNOW),console:{log(){},warn(){},error(){},info(){}},
        hrmPolicies:cclone(seedM['hrm_policies/main']||CPOL()),allEmployees:colOf(seedM,'employees'),allPayrollRuns:[],allPayslips:colOf(seedM,'payslips'),
        allLoans:colOf(seedM,'loans'),allAdvances:[],allIncrementLogs:[],allPolicyChanges:[],allHRMNotifs:[],storeNotifications:[],monthlyAttendanceCache:{},
        payrollDataLoaded:true,hrmDataLoaded:true,hrmS4DataLoaded:true,_loanFilter:'all',_advTab:'all',_payrollComputed:null,_payslipViewingId:null,_payrollMonth:'2026-12',
        logActivity:async()=>{},_icon:()=>'',auth:{currentUser:null}},extraGlobals||{});
      const app=harness.loadApp({files:['js/hrm.js'].concat(C_FILES),session,currentPage:'hrm-loans',globals});
      return{app,db,F:app.ctx,w:n=>app.ctx.window[n]};
    }
    const settleC=async()=>{for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r));};
    const stateOf=db=>{const m={};for(const k of db.docs.keys())m[k]=db.get(k);return m;};
    // the difference between two states, as the writes that turn one into the other
    const diffOf=(a,b)=>{const out=[];
      Object.keys(b).forEach(k=>{if(!(k in a))out.push({op:'set',path:k,data:b[k]});
        else if(JSON.stringify(a[k])!==JSON.stringify(b[k])){const ch={};Object.keys(b[k]).forEach(f=>{if(JSON.stringify(a[k][f])!==JSON.stringify(b[k][f]))ch[f]=b[k][f];});out.push({op:'update',path:k,data:ch});}});
      Object.keys(a).forEach(k=>{if(!(k in b))out.push({op:'delete',path:k});});return out;};
    // seed the emulator with `pre` (rules off), then send `changes` as ONE batch as `w` (rules on): the commit's promise
    async function replay(pre,changes,w){
      await reset();for(const k of Object.keys(pre))await seed(k,pre[k]);
      const d=as(w);const b=writeBatch(d);
      // the bell row (hrm_notifications) is written to the default database, never to `hrm`: it is left out when the rules under test are the hrm database's
      changes.filter(c=>!(HRMDB&&/^hrm_notifications\//.test(c.path))).forEach(c=>{const r=doc(d,...c.path.split('/'));if(c.op==='set')b.set(r,c.data);else if(c.op==='update')b.update(r,c.data);else b.delete(r);});
      return b.commit();
    }
    const okAs=(label,pre,changes,allowed,denied)=>t(label,async()=>{
      for(const w of allowed)await assertSucceeds(replay(pre,changes,w));
      for(const w of denied)await assertFails(replay(pre,changes,w));});
    const lab=(label,pr)=>Promise.resolve(pr).then(v=>v,e=>{throw new Error(label+': '+String(e&&e.message||e).split('\n')[0]);});
    const NOT_OWNERS=[MUSTAFA,ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'];
    const NOT_MUSTAFA_OR_OWNERS=[ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'];
    const loansIn=ch=>ch.filter(c=>/^loans\//.test(c.path));
    const seedBase=()=>({'employees/e1':CEMP('e1','Employee A'),'employees/e2':CEMP('e2','Employee B',{paygrade:'P2',basicSalary:45000,payCycle:'fortnightly'}),'hrm_policies/main':CPOL()});

    // 1 · Mustafa REQUESTS (pending) ───────────────────────────────────────────────
    let post1=null,pendingId=null;
    await t('plnRequest by Mustafa writes ONE pending loan document with the calculated fields: only the requester may write it (an owner own request is accepted too), nobody else',async()=>{
      const pre=seedBase();const x=mkC(pre,S_MUSTAFA);
      const r=await x.F.plnRequest({employeeId:'e1',amount:24000,months:null,reason:'school fees'});
      if(!r.ok)throw new Error('the app refused its own request: '+r.code+' '+r.message);
      const ch=diffOf(pre,stateOf(x.db));
      // the loan, and the bell row that tells the owners (hrm_notifications — any signed-in user may write one, so it never decides the batch)
      const lw=ch.filter(c=>/^loans\//.test(c.path)),ow=ch.filter(c=>!/^loans\//.test(c.path));
      if(lw.length!==1||lw[0].op!=='set'||ow.some(c=>!/^hrm_notifications\//.test(c.path)))throw new Error('unexpected writes: '+JSON.stringify(ch.map(c=>c.op+' '+c.path)));
      const d=lw[0].data;if(d.status!=='pending'||d.approvedAt!==null||d.calcInstallment===undefined||d.requestedBy!=='mustafa')throw new Error('unexpected document '+JSON.stringify(d));
      await lab('as mustafa',assertSucceeds(replay(pre,ch,MUSTAFA)));
      // the document names its requester (requestedBy = mustafa), so the SAME document sent by an owner or anyone else is refused: nobody asks in another name
      for(const w of [AFNAN,AMMAR,ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])await lab('denied '+(w.u||'anon'),assertFails(replay(pre,ch,w)));
      // an owner's own request (built by the app as that owner) is accepted
      const xo=mkC(pre,S_AMMAR);const ro=await xo.F.plnRequest({employeeId:'e1',amount:24000,months:null,reason:'x'});if(!ro.ok)throw new Error('owner request: '+ro.code);
      await lab('as ammar (own request)',assertSucceeds(replay(pre,diffOf(pre,stateOf(xo.db)),AMMAR)));
      post1=stateOf(x.db);pendingId=lw[0].path.split('/')[1];
    });
    // 2 · an owner APPROVES it ───────────────────────────────────────────────────────
    await t('plnApprove (afnan, then ammar) writes the approval + the employee balances: owners may, Mustafa and Arfat may not',async()=>{
      if(!post1)throw new Error('no pending loan from step 1');
      for(const S of [S_AFNAN,S_AMMAR]){
        const x=mkC(post1,S);const r=await x.F.plnApprove(pendingId);
        if(!r.ok)throw new Error('the app refused its own approval: '+r.code+' '+r.message);
        const ch=diffOf(post1,stateOf(x.db));
        const lp=ch.find(c=>c.path==='loans/'+pendingId);if(!lp||lp.op!=='update'||lp.data.status!=='active'||lp.data.approvedByU!==S.u)throw new Error('unexpected loan write '+JSON.stringify(lp));
        for(const w of [S===S_AFNAN?AFNAN:AMMAR])await assertSucceeds(replay(post1,ch,w));
        for(const w of [MUSTAFA,ARFAT,UMAIR,RAEES,QA,'anon'])await assertFails(replay(post1,ch,w));
        // the same approval with the loan write tampered one field at a time: each is refused to an owner
        for(const bad of [{approvedByU:S===S_AFNAN?'ammar':'afnan'},{calcInstallment:1},{gradeAtApproval:'P7'},{status:'completed'},{requestedBy:'arfat'},{remainingBalance:1}]){
          const ch2=ch.map(c=>c===lp?Object.assign({},c,{data:Object.assign({},c.data,bad)}):c);
          await assertFails(replay(post1,ch2,S===S_AFNAN?AFNAN:AMMAR));}
      }
    });
    // 3 · an owner REJECTS it ──────────────────────────────────────────────────────
    await t('plnReject writes status rejected + rejectedBy/At/Reason: owners may, Mustafa may not',async()=>{
      if(!post1)throw new Error('no pending loan');
      for(const [S,W] of [[S_AFNAN,AFNAN],[S_AMMAR,AMMAR]]){
        const x=mkC(post1,S);const r=await x.F.plnReject(pendingId,'Over the limit');if(!r.ok)throw new Error(r.code+' '+r.message);
        const ch=diffOf(post1,stateOf(x.db));
        await lab('reject as '+W.u,assertSucceeds(replay(post1,ch,W)));
        for(const w of [MUSTAFA,ARFAT,UMAIR,RAEES,QA,'anon'])await lab('reject denied '+(w.u||'anon'),assertFails(replay(post1,ch,w)));
        // recorded in the other owner's name: refused
        const lp=ch.find(c=>c.path==='loans/'+pendingId);
        await lab('reject, other owner name',assertFails(replay(post1,ch.map(c=>c===lp?Object.assign({},c,{data:Object.assign({},c.data,{rejectedBy:W===AFNAN?'ammar':'afnan'})}):c),W)));}});
    // 4 · an owner records an ALREADY-APPROVED loan ──────────────────────────────────
    await t('plnCreateApproved (the owner\'s direct path) creates an ACTIVE policy loan: owners may, Mustafa may not',async()=>{
      const pre=seedBase();const x=mkC(pre,S_AFNAN);
      const r=await x.F.plnCreateApproved({employeeId:'e1',amount:12000,months:2,reason:'x'});if(!r.ok)throw new Error(r.code+' '+r.message);
      const ch=diffOf(pre,stateOf(x.db));
      const lp=ch.find(c=>/^loans\//.test(c.path));if(!lp||lp.op!=='set'||lp.data.status!=='active'||lp.data.approvedByU!=='afnan')throw new Error('unexpected '+JSON.stringify(lp));
      await assertSucceeds(replay(pre,ch,AFNAN));
      for(const w of [MUSTAFA,ARFAT,UMAIR,RAEES,QA,'anon'])await assertFails(replay(pre,ch,w));
      // an owner cannot record it in the other owner's name
      await assertFails(replay(pre,ch.map(c=>c===lp?Object.assign({},c,{data:Object.assign({},c.data,{approvedByU:'ammar'})}):c),AFNAN));});
    // 5 · an owner sets a LEGACY loan's installment ──────────────────────────────────
    await t('plnSetLegacyInstallment writes only monthlyDeduction + installmentSet*: owners may, Mustafa may not; the loan stays legacy',async()=>{
      const pre=Object.assign(seedBase(),{'loans/L1':{id:'L1',employeeId:'e1',employeeName:'Employee A',totalAmount:6000,monthlyDeduction:0,startMonth:'',endMonth:'',totalMonths:0,status:'active',remainingBalance:6000,paymentHistory:[],approvedAt:100,approvedBy:'Owner',reason:'',notes:''}});
      pre['employees/e1']=CEMP('e1','Employee A',{loanBalance:6000});
      const x=mkC(pre,S_AFNAN);const r=await x.F.plnSetLegacyInstallment('L1',2000);if(!r.ok)throw new Error(r.code+' '+r.message);
      const ch=diffOf(pre,stateOf(x.db));const lp=ch.find(c=>c.path==='loans/L1');
      if(!lp||Object.keys(lp.data).some(k=>!/^(monthlyDeduction|installmentSet.*|installmentSuggested)$/.test(k)))throw new Error('unexpected loan fields '+JSON.stringify(lp&&Object.keys(lp.data)));
      await assertSucceeds(replay(pre,ch,AFNAN));await assertSucceeds(replay(pre,ch,AMMAR));
      for(const w of [MUSTAFA,ARFAT,UMAIR,RAEES,QA,'anon'])await assertFails(replay(pre,ch,w));});
    // 6 · Mustafa PAUSES and RESUMES (legacy loan, and a policy loan) ─────────────────
    for(const [label,loan] of [['a legacy loan',{id:'L1',employeeId:'e1',employeeName:'Employee A',totalAmount:6000,monthlyDeduction:2000,startMonth:'2026-10',endMonth:'2026-12',totalMonths:3,status:'active',remainingBalance:6000,paymentHistory:[],approvedAt:100,approvedBy:'Owner',reason:'',notes:''}],
      ['an approved policy loan',null]])
      await t('loanPause then loanResume by Mustafa on '+label+': the loan write is status-only; Mustafa and the owners may, Arfat and the rest may not',async()=>{
        let pre=Object.assign(seedBase(),{});pre['employees/e1']=CEMP('e1','Employee A',{loanBalance:6000,loanMonthlyDeduction:2000});
        if(loan)pre['loans/L1']=loan;
        else{const xr=mkC(seedBase(),S_AFNAN);const rr=await xr.F.plnCreateApproved({employeeId:'e1',amount:12000,months:3,reason:'x'});if(!rr.ok)throw new Error(rr.code);pre=stateOf(xr.db);}
        const lid=loan?'L1':Object.keys(pre).find(k=>/^loans\//.test(k)).split('/')[1];
        const x=mkC(pre,S_MUSTAFA);
        await x.w('loanPause')(lid);await settleC();
        const ch=diffOf(pre,stateOf(x.db));const lp=ch.find(c=>c.path==='loans/'+lid);
        if(!lp||Object.keys(lp.data).join()!=='status'||lp.data.status!=='paused')throw new Error('the pause is not status-only: '+JSON.stringify(lp));
        for(const w of [MUSTAFA,AFNAN,AMMAR])await assertSucceeds(replay(pre,ch,w));
        for(const w of NOT_MUSTAFA_OR_OWNERS)await assertFails(replay(pre,ch,w));
        const mid=stateOf(x.db);await x.w('loanResume')(lid);await settleC();
        const ch2=diffOf(mid,stateOf(x.db));const lp2=ch2.find(c=>c.path==='loans/'+lid);
        if(!lp2||Object.keys(lp2.data).join()!=='status'||lp2.data.status!=='active')throw new Error('the resume is not status-only: '+JSON.stringify(lp2));
        for(const w of [MUSTAFA,AFNAN,AMMAR])await assertSucceeds(replay(mid,ch2,w));
        for(const w of NOT_MUSTAFA_OR_OWNERS)await assertFails(replay(mid,ch2,w));});
    // 7 · marking a payslip paid moves the loan (Mustafa's single mark-paid) ───────────
    await t('_payMarkPaidTx by Mustafa (a part payment, then the last installment) writes only the loan fields Mustafa is allowed; owners too; Arfat may not',async()=>{
      const SLP=(id,e,start,end,loan)=>({id,payrollRunId:id.replace(/_e1$/,''),month:start.slice(0,7),cycle:'fortnightly',periodStart:start,periodEnd:end,periodLabel:start+' to '+end,employeeId:e,employeeName:'Employee A',
        designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:13000,monthlyBasic:26000,workingDays:26,presentDays:10,lateDays:0,lateAbsentEquivalent:0,effectiveAbsentDays:0,actualAbsentDays:0,
        dailyRate:1000,absentDeduction:0,grossSalary:13000,advanceDeduction:0,loanDeduction:loan,loanVariable:false,purchasingDeduction:0,otherDeductions:0,totalDeductions:loan,netPayable:13000-loan,
        status:'draft',paidVia:'',paidOn:'',paidBy:'',notes:'',manualAdjustments:[]});
      const pre0=Object.assign(seedBase(),{
        'employees/e1':CEMP('e1','Employee A',{payCycle:'fortnightly',basicSalary:26000,loanBalance:6000,loanMonthlyDeduction:3000}),
        'loans/L1':{id:'L1',employeeId:'e1',employeeName:'Employee A',totalAmount:6000,monthlyDeduction:3000,startMonth:'2026-10',endMonth:'2026-11',totalMonths:2,status:'active',remainingBalance:6000,paymentHistory:[],approvedAt:100,approvedBy:'Owner',reason:'',notes:''},
        'payslips/fortnightly_2026-11-16_e1':SLP('fortnightly_2026-11-16_e1','e1','2026-11-16','2026-11-30',3000),
        'payslips/fortnightly_2026-12-01_e1':SLP('fortnightly_2026-12-01_e1','e1','2026-12-01','2026-12-15',3000)});
      const pre=await ckState(pre0,['payslips/fortnightly_2026-11-16_e1','payslips/fortnightly_2026-12-01_e1']);   // both slips checked by an owner before they are paid
      for(const who of [S_MUSTAFA,S_AFNAN]){
        const x=mkC(pre,who);
        await x.F._payMarkPaidTx('fortnightly_2026-11-16_e1');
        const ch1=diffOf(pre,stateOf(x.db));const l1=ch1.find(c=>c.path==='loans/L1');
        if(!l1||l1.data.remainingBalance!==3000||l1.data.status!==undefined)throw new Error('part payment unexpected: '+JSON.stringify(l1));
        const W1=who===S_MUSTAFA?MUSTAFA:AFNAN;
        await assertSucceeds(replay(pre,ch1,W1));await assertFails(replay(pre,ch1,ARFAT));await assertFails(replay(pre,ch1,RAEES));
        const mid=stateOf(x.db);
        await x.F._payMarkPaidTx('fortnightly_2026-12-01_e1');
        const ch2=diffOf(mid,stateOf(x.db));const l2=ch2.find(c=>c.path==='loans/L1');
        if(!l2||l2.data.status!=='completed'||l2.data.remainingBalance!==0||typeof l2.data.completedAt!=='number')throw new Error('completion unexpected: '+JSON.stringify(l2));
        await assertSucceeds(replay(mid,ch2,W1));await assertFails(replay(mid,ch2,ARFAT));
      }});
    // 8 · the policy: owners save keys, the ladder mirror rides in the same transaction ───────────
    await t('ppeSavePolicy(loanTable, discountLadder) and ppePublishDiscounts by an owner: the policy + log + mirror batch is accepted; Mustafa may not write the policy',async()=>{
      const pre=Object.assign(seedBase(),{});
      const LT={P1:{maxMultiple:1,maxMonths:7,maxInstallmentPct:20,minServiceMonths:6},P2:{maxMultiple:1.5,maxMonths:9,maxInstallmentPct:20,minServiceMonths:6},P3:{maxMultiple:2,maxMonths:12,maxInstallmentPct:20,minServiceMonths:6},P4:{maxMultiple:3,maxMonths:12,maxInstallmentPct:25,minServiceMonths:12},P5:{maxMultiple:3,maxMonths:12,maxInstallmentPct:25,minServiceMonths:0}};
      for(const [S,W] of [[S_AFNAN,AFNAN],[S_AMMAR,AMMAR]]){
        const x=mkC(pre,S);
        const r1=await x.F.ppeSavePolicy('loanTable',LT,'try a table');if(!r1.ok)throw new Error('loanTable: '+r1.code+' '+r1.error);
        const ch1=diffOf(pre,stateOf(x.db));
        await lab('loanTable as '+W.u,assertSucceeds(replay(pre,ch1,W)));
        for(const w of [MUSTAFA,ARFAT,UMAIR,RAEES,QA,'anon'])await lab('loanTable denied '+(w.u||'anon'),assertFails(replay(pre,ch1,w)));
        const mid=stateOf(x.db);
        const r2=await x.F.ppeSavePolicy('discountLadder',{P1:12,P2:15,P3:20,P4:25,P5:30},'new ladder');if(!r2.ok)throw new Error('discountLadder: '+r2.code+' '+r2.error);
        const ch2=diffOf(mid,stateOf(x.db));
        if(!ch2.some(c=>c.path==='hrm_discounts/current'))throw new Error('the mirror was not written in the same save');
        await lab('ladder as '+W.u,assertSucceeds(replay(mid,ch2,W)));
        for(const w of [MUSTAFA,ARFAT,UMAIR,RAEES,QA,'anon'])await lab('ladder denied '+(w.u||'anon'),assertFails(replay(mid,ch2,w)));
        // the same save with the mirror one grade off, or in the other owner's name: refused to the owner who made it
        await lab('ladder, mirror off',assertFails(replay(mid,ch2.map(c=>c.path==='hrm_discounts/current'?Object.assign({},c,{data:Object.assign({},c.data,{ladder:Object.assign({},c.data.ladder,{P5:31})})}):c),W)));
        await lab('ladder, other owner\'s name',assertFails(replay(mid,ch2.map(c=>c.path==='hrm_discounts/current'?Object.assign({},c,{data:Object.assign({},c.data,{updatedBy:W===AFNAN?'ammar':'afnan'})}):c),W)));
        // the first publish: the policy holds no stored ladder (= the decided defaults); the mirror alone is a copy of them
        const x3=mkC(pre,S);const r3=await x3.F.ppePublishDiscounts();if(!r3.ok)throw new Error('publish: '+r3.code+' '+r3.error);
        const ch3=diffOf(pre,stateOf(x3.db));
        if(ch3.length!==1||ch3[0].path!=='hrm_discounts/current')throw new Error('publish wrote '+JSON.stringify(ch3.map(c=>c.path)));
        await lab('publish as '+W.u,assertSucceeds(replay(pre,ch3,W)));
        for(const w of [MUSTAFA,ARFAT,UMAIR,RAEES,QA,'anon'])await lab('publish denied '+(w.u||'anon'),assertFails(replay(pre,ch3,w)));
      }});
    // 8b · review note 4: the stored ladder is digit strings / out of range — the mirror is compared with the policy AS STORED, so the SAME cleaned ladder rides in the policy write
    await t('ppePublishDiscounts when the stored ladder is digit strings or out of range: the policy gets the cleaned ladder and the copy equals it, in one batch; the copy ALONE (the old behaviour) is refused',async()=>{
      for(const [label,stored] of [['digit strings',{P1:'10',P2:'15',P3:'20',P4:'25',P5:'25'}],['out of range and partial',{P1:150,P2:'x',P3:20}]]){
        const pre=Object.assign(seedBase(),{'hrm_policies/main':Object.assign(CPOL(),{discountLadder:stored})});
        for(const [S,W] of [[S_AFNAN,AFNAN],[S_AMMAR,AMMAR]]){
          const x=mkC(pre,S);const r=await x.F.ppePublishDiscounts();if(!r.ok)throw new Error('publish ('+label+'): '+r.code+' '+r.error);
          const ch=diffOf(pre,stateOf(x.db));
          const pc=ch.find(c=>c.path==='hrm_policies/main'),mc=ch.find(c=>c.path==='hrm_discounts/current');
          if(!pc||!mc||ch.length!==2)throw new Error('publish ('+label+') wrote '+JSON.stringify(ch.map(c=>c.op+' '+c.path)));
          if(JSON.stringify(pc.data.discountLadder)!==JSON.stringify(mc.data.ladder))throw new Error('the two ladders differ: '+JSON.stringify([pc.data.discountLadder,mc.data.ladder]));
          await lab('publish ('+label+') as '+W.u,assertSucceeds(replay(pre,ch,W)));
          for(const w of [MUSTAFA,ARFAT,UMAIR,RAEES,QA,'anon'])await lab('publish ('+label+') denied '+(w.u||'anon'),assertFails(replay(pre,ch,w)));
          // the old behaviour: the copy alone, against a policy still holding the raw stored ladder: the rule's equality fails
          await lab('copy alone ('+label+') refused for '+W.u,assertFails(replay(pre,ch.filter(c=>c.path==='hrm_discounts/current'),W)));
        }
      }});
    // 9 · the automatic re-grade (employees + policy check time + log) ───────────────────
    await t('ppeRegradeApply (first run) by an owner: the employee grade writes, the policy check time and the log row are accepted; Mustafa may not (the policy write)',async()=>{
      const pre=Object.assign(seedBase(),{'employees/e3':CEMP('e3','Employee C',{paygrade:'P2',basicSalary:60000})});   // 60,000 is P3, stored P2
      const x=mkC(pre,S_AFNAN);const pv=x.F.ppeRegradePreview(null,'first-run');
      if(!pv||!pv.plan||!pv.plan.rows.length)throw new Error('the preview moved nobody: '+JSON.stringify(pv&&pv.plan&&pv.plan.rows));
      const r=await x.F.ppeRegradeApply({plan:pv.plan,polNew:null,reason:'first run',trigger:'first-run'});if(!r.ok)throw new Error('regrade: '+r.code+' '+r.error);
      const ch=diffOf(pre,stateOf(x.db));
      if(!ch.some(c=>c.path==='employees/e3'&&c.data.paygrade==='P3')||!ch.some(c=>c.path==='hrm_policies/main'))throw new Error('unexpected writes '+JSON.stringify(ch.map(c=>c.op+' '+c.path)));
      for(const w of OWNERS)await assertSucceeds(replay(pre,ch,w));
      for(const w of [MUSTAFA,ARFAT,UMAIR,RAEES,QA,'anon'])await assertFails(replay(pre,ch,w));});
  }

  /* ═══ 5d · Phase C differential: the rules before Phase C vs these, every persona, the three paths Phase C touches ═══ */
  console.log('5d · differential — Phase C changes exactly: managers\' hrm_policies update/delete, every loan CREATE (legacy shape), Mustafa\'s loan update/delete; hrm_discounts is new');
  let OLDC=null;
  try{OLDC=process.env.PHASEC_OLD_RULES_FILE?fs.readFileSync(process.env.PHASEC_OLD_RULES_FILE,'utf8'):execSync('git show '+(process.env.PHASEC_BASE_REF||'d9c9435')+':firestore.rules',{cwd:REPO,encoding:'utf8',maxBuffer:1<<26,stdio:['ignore','pipe','ignore']});}catch(e){OLDC=null;}
  if(T_ONLY&&!T_ONLY.test('zero unintended')) console.log('  SKIP (T_ONLY) Phase C differential');
  else if(!OLDC) console.log('  SKIP the pre-Phase-C ruleset is unavailable (set PHASEC_OLD_RULES_FILE) — the Phase C differential did not run');
  else {
    const envC=await initializeTestEnvironment({projectId:PROJ+'-oldc',firestore:Object.assign({rules:OLDC},hostOpt())});
    const asC=(e,w)=>w==='anon'?e.unauthenticatedContext().firestore():e.authenticatedContext(w.uid,{email:w.email}).firestore();
    const okC=async fn=>{try{await fn();return 'ok';}catch(e){return 'no';}};
    const personasC=[AFNAN,AMMAR,MUSTAFA,ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'];
    const labelC=w=>w.u||'signed-out';
    async function cellsC(e,w,coll,id,mk,upd){
      await e.clearFirestore();
      await e.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),coll,id),mk(id));});
      const db=()=>asC(e,w);const r=[];
      r.push(await okC(()=>getDoc(doc(db(),coll,id))));
      r.push(await okC(()=>getDocs(collection(db(),coll))));
      r.push(await okC(()=>setDoc(doc(db(),coll,id+'_new'),mk(id+'_new'))));
      r.push(await okC(()=>updateDoc(doc(db(),coll,id),upd)));
      r.push(await okC(()=>deleteDoc(doc(db(),coll,id))));
      return r.join(',');
    }
    const pathsC=[['hrm_policies','main',()=>POL(),{workingDaysPerMonth:1}],['loans','l1',id=>LOAN_LEGACY(id),{notes:'n'}],['hrm_discounts','current',()=>MIR('afnan'),{updatedAt:1}]];
    const diffsC=[];let nC=0;
    for(const [coll,id,mk,upd] of pathsC)for(const w of personasC){
      const o=await cellsC(envC,w,coll,id,mk,upd),n=await cellsC(env,w,coll,id,mk,upd);nC+=5;
      const wl=labelC(w);
      if(coll==='hrm_policies'&&(w===MUSTAFA||w===ARFAT)){if(o!=='ok,ok,ok,ok,ok'||n!=='ok,ok,ok,no,no')diffsC.push('hrm_policies '+wl+' (managers: update/delete now owners only): old['+o+'] new['+n+']');}
      else if(coll==='loans'&&(w===AFNAN||w===AMMAR)){if(o!=='ok,ok,ok,ok,ok'||n!=='ok,ok,no,ok,ok')diffsC.push('loans '+wl+' (owner: a legacy-shaped CREATE is refused, the rest unchanged): old['+o+'] new['+n+']');}
      else if(coll==='loans'&&w===MUSTAFA){if(o!=='ok,ok,ok,ok,ok'||n!=='ok,ok,no,no,no')diffsC.push('loans mustafa (create refused, an unlisted-field update and delete refused): old['+o+'] new['+n+']');}
      else if(coll==='hrm_discounts'){const want=w==='anon'?'no,no,no,no,no':'ok,ok,no,no,no';if(o!=='no,no,no,no,no'||n!==want)diffsC.push('hrm_discounts '+wl+' (new path): old['+o+'] new['+n+'] want old[no,no,no,no,no] new['+want+']');}
      else if(o!==n)diffsC.push(coll+'/'+id+' as '+wl+': old['+o+'] new['+n+']');
    }
    await t('zero unintended differences across '+nC+' (persona × path × operation) cells for hrm_policies, loans and hrm_discounts (the intended changes are listed in the heading above)',async()=>{if(diffsC.length)throw new Error(diffsC.length+' differ: '+diffsC.join(' ;; '));});
    await t('the pre-Phase-C rules: Mustafa could create a legacy-shaped ACTIVE loan, approve, edit any field, and delete; a manager could rewrite the policy — all now refused above',async()=>{
      await envC.clearFirestore();
      await assertSucceeds(setDoc(doc(asC(envC,MUSTAFA),'loans','x1'),LOAN_LEGACY('x1')));
      await assertSucceeds(updateDoc(doc(asC(envC,MUSTAFA),'loans','x1'),{monthlyDeduction:1,totalAmount:1}));
      await assertSucceeds(deleteDoc(doc(asC(envC,MUSTAFA),'loans','x1')));
      await envC.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'hrm_policies','main'),POL());});
      await assertSucceeds(updateDoc(doc(asC(envC,ARFAT),'hrm_policies','main'),{workingDaysPerMonth:1}));
      await assertFails(getDoc(doc(asC(envC,AFNAN),'hrm_discounts','current')));});
    await envC.cleanup();
  }

  /* ═══ 6 · Phase D (Dec 2026): employee purchases, Umair's narrowed reads, Mustafa's directory read ═══ */
  // Every test in this part is named "D: ..." so that T_ONLY='^D:' runs only these (the revert checks).
  // The server's clock is the emulator's REAL clock (request.time), so every date and timestamp below is built from the real
  // Date.now(); nothing is frozen. The only fixed days are the payroll periods of past months (an ended period never goes stale).
  console.log('6 · Phase D — employee_purchases (create / ERP / void / billing / credit / ERP return / delete), the narrowed employees + payslips reads, Mustafa reads staff_directory');
  const PBC=require('../js/purchases-core.js');
  const pktDay=off=>new Date(Date.now()+5*3600000+off*86400000).toISOString().slice(0,10);
  const D_LAD={P1:10,P2:15,P3:20,P4:25,P5:25};
  const D_PROD=over=>Object.assign({sku:'GD016-30',product_id:9001,product_title:'Denim | Black',color:'Black',size:'30',price:2990,inventory_item_id:'5001',status:'active'},over||{});
  const D_EMP=()=>EMP({paygrade:'P2'});
  const D_ID='EP-20261208-AbCd1234';
  const dWorld=async()=>{await reset();await seed('employees/e1',D_EMP());await seed('staff_directory/e1',SDE('e1',D_EMP(),'afnan'));
    await seed('hrm_discounts/current',MIR('afnan',D_LAD));await seed('shopify_products/1001',D_PROD());};
  // a purchase record exactly as the app's own builder (js/purchases-core.js pbuyBuildRecord) makes it, for the person w (enteredBy = w)
  const dRec=(w,over)=>{const b=(w&&w.u)?w:UMAIR;
    const r=PBC.pbuyBuildRecord({employeeId:'e1',employee:{name:'Employee A',grade:'P2',active:true},ladder:D_LAD,variantId:'1001',product:D_PROD(),qty:1,date:pktDay(0),note:'',
      enteredBy:b.u,enteredByName:b.name,stock:{available:7,warn:'',day:pktDay(0)}},{nowMs:Date.now()});
    if(!r)throw new Error('the app\'s own builder refused the base record');
    return Object.assign(r,over||{});};
  const dMoney=(r,o)=>{const unit=o.unit!==undefined?o.unit:r.unitPrice,qty=o.qty!==undefined?o.qty:r.qty,pct=o.pct!==undefined?o.pct:r.discountPct;
    r.unitPrice=unit;r.qty=qty;r.discountPct=pct;r.listTotal=unit*qty;r.discount=Math.floor((r.listTotal*pct+50)/100);r.finalPrice=r.listTotal-r.discount;return r;};
  const dSeedP=(id,w,over)=>seed('employee_purchases/'+id,dRec(w||UMAIR,over));
  const NOT_RECORDERS=[ARFAT,UZAIB,RAEES,WORKER,QA,'anon'];
  const nm=w=>w.u||'signed-out';
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));

  // warm-up: the very first request after the rules were loaded can race the emulator; its answer is ignored (it only makes the next one reliable)
  try{await dWorld();await setDoc(doc(as(UMAIR),'employee_purchases','EP-20261208-Warm0001'),dRec(UMAIR));}catch(e){}
  /* ── 6a · create: who, and the one shape ── */
  console.log('6a · create — owners, Mustafa and Umair record, each in their own name; nobody else');
  for(const w of [AFNAN,AMMAR,MUSTAFA,UMAIR])
    await t('D: '+w.u+' records a purchase (the app\'s own record, enteredBy = '+w.u+')',async()=>{await dWorld();
      await assertSucceeds(setDoc(doc(as(w),'employee_purchases',D_ID),dRec(w)));
      const s=await read('employee_purchases/'+D_ID);if(!s||s.enteredBy!==w.u||s.finalPrice!==2541)throw new Error('stored record wrong '+JSON.stringify(s));});
  for(const w of NOT_RECORDERS)
    await t('D: '+nm(w)+' cannot record a purchase (even a perfect one in its own name)',async()=>{await dWorld();
      await assertFails(setDoc(doc(as(w),'employee_purchases',D_ID),dRec(w)));});
  await t('D: the half case is right: 2,990 x 15 % = 448.5 -> discount 449, final 2,541 (the app and the rule round half up the same way)',async()=>{await dWorld();
    const r=dRec(UMAIR);if(r.discount!==449||r.finalPrice!==2541)throw new Error('builder drifted '+r.discount);
    await assertSucceeds(setDoc(doc(as(UMAIR),'employee_purchases',D_ID),r));});
  await t('D: the half case with the wrong rounding is refused (discount 448, final 2,542)',async()=>{await dWorld();
    await assertFails(setDoc(doc(as(UMAIR),'employee_purchases',D_ID),dRec(UMAIR,{discount:448,finalPrice:2542})));});
  await t('D: quantity 50 is accepted, 51 / 0 / 1.5 / a string are refused (the money kept consistent so ONLY the quantity is wrong)',async()=>{await dWorld();
    await assertSucceeds(setDoc(doc(as(UMAIR),'employee_purchases',D_ID),dMoney(dRec(UMAIR),{qty:50})));
    for(const q of [51,0,1.5,-1])await assertFails(setDoc(doc(as(UMAIR),'employee_purchases','EP-20261208-Qty'+String(Math.abs(q*10)).padStart(5,'0')),dMoney(dRec(UMAIR),{qty:q})));
    await assertFails(setDoc(doc(as(UMAIR),'employee_purchases','EP-20261208-QtyStr01'),dRec(UMAIR,{qty:'2',listTotal:5980})));});
  await t('D: a free purchase (a 100 % ladder entry, final price 0) is accepted',async()=>{await dWorld();
    await seed('hrm_discounts/current',MIR('afnan',Object.assign({},D_LAD,{P2:100})));
    const r=dMoney(dRec(UMAIR),{pct:100});if(r.finalPrice!==0)throw new Error('final '+r.finalPrice);
    await assertSucceeds(setDoc(doc(as(UMAIR),'employee_purchases',D_ID),r));});

  console.log('6a · create — nothing the client says is taken on trust: price, discount, grade, name, article, money, dates');
  const dLie=(label,mut,opt)=>t('D: create refused: '+label,async()=>{await dWorld();if(opt&&opt.pre)await opt.pre();
    const w=(opt&&opt.who)||UMAIR;const r=dRec(w);mut(r);await assertFails(setDoc(doc(as(w),'employee_purchases',(opt&&opt.id)||D_ID),r));});
  await dLie('a unit price one rupee BELOW the product\'s own price (money consistent with it)',r=>dMoney(r,{unit:2989}));
  await dLie('a unit price one rupee ABOVE the product\'s own price (money consistent with it)',r=>dMoney(r,{unit:2991}));
  await dLie('a unit price of 1',r=>dMoney(r,{unit:1}));
  await dLie('a unit price that is a string "2990"',r=>{r.unitPrice='2990';});
  await dLie('a unit price that is a float 2990.5 (not whole rupees)',r=>dMoney(r,{unit:2990.5}));
  await dLie('a discount % one point LOWER than the ladder gives the grade (money consistent with it)',r=>dMoney(r,{pct:14}));
  await dLie('a discount % one point HIGHER than the ladder gives the grade',r=>dMoney(r,{pct:16}));
  await dLie('a discount % of ANOTHER grade (P3 = 20 %) on a P2 person',r=>dMoney(r,{pct:20}));
  await dLie('a discount % of 100 for a grade whose ladder entry is 15',r=>dMoney(r,{pct:100}));
  await dLie('a discount % that is a string',r=>{r.discountPct='15';});
  await dLie('a grade that is not the directory\'s (P3, with P3\'s 20 % and the money consistent)',r=>{r.grade='P3';dMoney(r,{pct:20});});
  await dLie('a grade outside P1..P5 (G2)',r=>{r.grade='G2';});
  await dLie('listTotal one too high',r=>{r.listTotal+=1;});
  await dLie('discount one too high',r=>{r.discount+=1;});
  await dLie('discount one too low',r=>{r.discount-=1;});
  await dLie('finalPrice one too high',r=>{r.finalPrice+=1;});
  await dLie('finalPrice one too low',r=>{r.finalPrice-=1;});
  await dLie('finalPrice a float',r=>{r.finalPrice=2541.0000001;});
  await dLie('an employee name that is not the directory\'s',r=>{r.employeeName='Employee B';});
  await dLie('a SKU that is not the product\'s',r=>{r.sku='GD999-30';});
  await dLie('a product title that is not the product\'s',r=>{r.productTitle='Something else';});
  await dLie('a colour that is not the product\'s',r=>{r.color='Red';});
  await dLie('a size that is not the product\'s',r=>{r.size='32';});
  await dLie('a variant id that is not digits',r=>{r.variantId='abc';});
  await dLie('a variant id with no product document',r=>{r.variantId='999999';});
  await dLie('an employee with no directory entry',r=>{r.employeeId='ghost';});
  await dLie('an employee id that is not the id pattern (a space)',r=>{r.employeeId='e 1';});
  await dLie('an INACTIVE directory entry',r=>{},{pre:()=>seed('staff_directory/e1',SDE('e1',EMP({paygrade:'P2',status:'inactive'}),'afnan'))});
  await dLie('a directory entry with no grade (grade "" - there is nothing to take a discount from)',r=>{r.grade='';},{pre:()=>seed('staff_directory/e1',SDE('e1',EMP({paygrade:''}),'afnan'))});
  await dLie('a directory grade that the ladder has no entry for (P2 missing from the ladder)',r=>{},{pre:()=>seed('hrm_discounts/current',MIR('afnan',{P1:10,P3:20,P4:25,P5:25}))});
  await dLie('no discount ladder document at all',r=>{},{pre:()=>env.withSecurityRulesDisabled(async c=>{await deleteDoc(doc(c.firestore(),'hrm_discounts','current'));})});
  await dLie('a product that is a DRAFT (not for sale)',r=>{},{pre:()=>seed('shopify_products/1001',D_PROD({status:'draft'}))});
  await dLie('a product that is ARCHIVED',r=>{},{pre:()=>seed('shopify_products/1001',D_PROD({status:'archived'}))});
  await dLie('a product with no price',r=>{},{pre:()=>seed('shopify_products/1001',D_PROD({price:0}))});
  await dLie('a product whose price is a fraction (2990.5): neither 2990 nor 2990.5 is accepted',r=>{},{pre:()=>seed('shopify_products/1001',D_PROD({price:2990.5}))});
  await dLie('a product whose price is a fraction, with the fraction as the unit price',r=>{dMoney(r,{unit:2990.5});},{pre:()=>seed('shopify_products/1001',D_PROD({price:2990.5}))});
  await dLie('a STALE price: the product moved to 3,100 after the form was filled in',r=>{},{pre:()=>seed('shopify_products/1001',D_PROD({price:3100}))});
  await dLie('a STALE name: the person was renamed in the directory after the form was filled in',r=>{},{pre:()=>seed('staff_directory/e1',SDE('e1',EMP({paygrade:'P2',name:'Employee A2'}),'afnan'))});
  await dLie('a STALE grade: the person was regraded to P3 in the directory (the form still says P2 / 15 %)',r=>{},{pre:()=>seed('staff_directory/e1',SDE('e1',EMP({paygrade:'P3'}),'afnan'))});
  // — the guards below are each ISOLATED: every other check is satisfied, so only that one rule can refuse
  await dLie('ISOLATED: a grade outside P1..P5 that the directory AND the ladder both hold (G2 = 15 %, everything else consistent)',r=>{r.grade='G2';},
    {pre:async()=>{await seed('staff_directory/e1',SDE('e1',EMP({paygrade:'G2'}),'afnan'));await seed('hrm_discounts/current',MIR('afnan',Object.assign({},D_LAD,{G2:15})));}});
  await dLie('ISOLATED: a product priced 0 with the unit price 0 (every money line consistent with it: 0 x qty, discount 0, final 0)',r=>{dMoney(r,{unit:0});},{pre:()=>seed('shopify_products/1001',D_PROD({price:0}))});
  await dLie('ISOLATED: a listTotal that is not unit x qty, with the discount and the final price consistent with the false listTotal',r=>{r.listTotal=3090;r.discount=Math.floor((3090*r.discountPct+50)/100);r.finalPrice=r.listTotal-r.discount;});
  await dLie('ISOLATED: an employee id that is not the id pattern although a directory entry with that id exists (a space)',r=>{r.employeeId='bad id';},
    {pre:()=>seed('staff_directory/bad id',SDE('bad id',D_EMP(),'afnan'))});
  await dLie('ISOLATED: a variant id that is not digits although a product with that id exists (abc)',r=>{r.variantId='abc';},{pre:()=>seed('shopify_products/abc',D_PROD())});
  await dLie('ISOLATED: a date with trailing junk (the first three parts are today)',r=>{r.date=pktDay(0)+'-99';});
  await dLie('ISOLATED: a createdAt that is a fraction of a millisecond away from now (not a whole number)',r=>{r.createdAt=Date.now()+0.5;});
  await dLie('the recorder\'s name is somebody else\'s (afnan)',r=>{r.enteredBy='afnan';});
  await dLie('the recorder is the full email instead of the username',r=>{r.enteredBy='umair@groovy.op';});
  await dLie('enteredByName longer than 60',r=>{r.enteredByName='x'.repeat(61);});
  await dLie('a note longer than 200',r=>{r.note='x'.repeat(201);});
  await dLie('an article name of 201 characters',r=>{r.articleName='x'.repeat(201);});
  await dLie('an empty article name',r=>{r.articleName='';});
  await dLie('an extra key (a grade-shaped field the app never writes)',r=>{r.salary=30000;});
  await dLie('an extra key (voidReason)',r=>{r.voidReason='x';});
  await dLie('a missing key (no note)',r=>{delete r.note;});
  await dLie('a missing key (no discountPct)',r=>{delete r.discountPct;});
  await dLie('a missing key (no enteredBy)',r=>{delete r.enteredBy;});
  await dLie('born already billed (status billed)',r=>{r.status='billed';});
  await dLie('born already void',r=>{r.status='void';});
  await dLie('born with a payslip named (billedOnPayslip)',r=>{r.billedOnPayslip='some_slip';});
  await dLie('born with billedAt set',r=>{r.billedAt=Date.now();});
  await dLie('born with the ERP stock already confirmed',r=>{r.erpStockDone=true;});
  await dLie('createdAt 10 minutes in the past',r=>{r.createdAt=Date.now()-600000;});
  await dLie('createdAt 10 minutes in the future',r=>{r.createdAt=Date.now()+600000;});
  await dLie('createdAt a string',r=>{r.createdAt=String(Date.now());});
  await dLie('a date TOMORROW (Pakistan time)',r=>{r.date=pktDay(1);});
  await dLie('a date 8 days back',r=>{r.date=pktDay(-8);});
  await dLie('a date 30 days back',r=>{r.date=pktDay(-30);});
  await dLie('a date that is not a date (not-a-day)',r=>{r.date='not-a-day';});
  await dLie('a date with no leading zeros (2026-1-5)',r=>{r.date='2026-1-5';});
  await dLie('a date that is not a real calendar day (month 13)',r=>{r.date='2026-13-01';});
  await dLie('an empty date',r=>{r.date='';});
  await dLie('a date that is a number',r=>{r.date=20261208;});
  await dLie('a stockWarn outside the list',r=>{r.stockWarn='fine';});
  await dLie('a stockAtEntry that is a string',r=>{r.stockAtEntry='7';});
  await dLie('a stockAtEntry that is a fraction',r=>{r.stockAtEntry=7.5;});
  await dLie('a snapshotDay longer than 10',r=>{r.snapshotDay='2026-12-08T10';});
  for(const bad of ['EP-1','EP-20261208-abc','EP-20261208-AbCd12345','XX-20261208-AbCd1234','EP-2026120-AbCd1234','ep-20261208-AbCd1234','EP-20261208-AbCd123!'])
    await t('D: create refused: a purchase id that is not EP-<8 digits>-<8 letters or digits>: '+bad,async()=>{await dWorld();
      await assertFails(setDoc(doc(as(UMAIR),'employee_purchases',bad),dRec(UMAIR)));});
  await t('D: dates: today, yesterday and exactly 7 days back (Pakistan days) are accepted',async()=>{await dWorld();
    let n=0;for(const off of [0,-1,-7])await assertSucceeds(setDoc(doc(as(UMAIR),'employee_purchases','EP-20261208-Day0000'+(n++)),dRec(UMAIR,{date:pktDay(off)})));});
  // A date string that is NOT a calendar day but that a lenient date function would normalise to TODAY: day 31 + n of the previous month
  // (e.g. 2026-11-38 for 8 Dec 2026). If the rules accepted it the stored date would be nonsense that sorts and compares wrongly.
  await t('D: create refused: a date that is not a calendar day but normalises to today (previous month, day = its length + today\'s day)',async()=>{await dWorld();
    const pk=pktDay(0).split('-').map(Number);const pm=pk[1]===1?12:pk[1]-1,py=pk[1]===1?pk[0]-1:pk[0];
    const dim=new Date(Date.UTC(py,pm,0)).getUTCDate();const fake=py+'-'+String(pm).padStart(2,'0')+'-'+String(dim+pk[2]).padStart(2,'0');
    await assertFails(setDoc(doc(as(UMAIR),'employee_purchases',D_ID),dRec(UMAIR,{date:fake})));
    await assertFails(setDoc(doc(as(UMAIR),'employee_purchases',D_ID),dRec(UMAIR,{date:pk[0]+'-'+String(pk[1]).padStart(2,'0')+'-00'})));});
  await t('D: the same record cannot be created twice (the second is an UPDATE no clause allows): a double press never double-records',async()=>{await dWorld();
    await assertSucceeds(setDoc(doc(as(UMAIR),'employee_purchases',D_ID),dRec(UMAIR)));
    await assertFails(setDoc(doc(as(UMAIR),'employee_purchases',D_ID),dRec(UMAIR)));
    await assertFails(setDoc(doc(as(UMAIR),'employee_purchases',D_ID),dRec(UMAIR,{qty:2,listTotal:5980,discount:897,finalPrice:5083})));});
  await t('D: a whole-number price stored as a DOUBLE (2990.0, written through the REST API) is accepted: an int 2990 equals it',async()=>{await dWorld();
    const hp=hostOpt();
    const body={fields:{sku:{stringValue:'GD016-30'},product_id:{integerValue:'9001'},product_title:{stringValue:'Denim | Black'},color:{stringValue:'Black'},size:{stringValue:'30'},
      price:{doubleValue:2990.0},inventory_item_id:{stringValue:'5001'},status:{stringValue:'active'}}};
    const rr=await fetch('http://'+hp.host+':'+hp.port+'/v1/projects/demo-hrm/databases/(default)/documents/'+(HRMDB?'purchase_prices':'shopify_products')+'/2002',{method:'PATCH',headers:{'content-type':'application/json',authorization:'Bearer owner'},body:JSON.stringify(body)});
    if(!rr.ok)throw new Error('could not seed the double price: '+rr.status);
    const stored=await fetch('http://'+hp.host+':'+hp.port+'/v1/projects/demo-hrm/databases/(default)/documents/'+(HRMDB?'purchase_prices':'shopify_products')+'/2002',{headers:{authorization:'Bearer owner'}}).then(x=>x.json());
    if(stored.fields.price.doubleValue===undefined)throw new Error('the emulator stored it as an integer, the test proves nothing: '+JSON.stringify(stored.fields.price));
    await assertSucceeds(setDoc(doc(as(UMAIR),'employee_purchases',D_ID),dRec(UMAIR,{variantId:'2002'})));});

  /* ── 6b · the update transitions ── */
  console.log('6b · update — ERP confirmation, void, ERP return; each limited to its own fields; nothing else changes');
  const P1='EP-20261201-Upd00001';
  const upd=(w,id,patch)=>updateDoc(doc(as(w),'employee_purchases',id),patch);
  const erpP=(w,over)=>Object.assign({erpStockDone:true,erpDoneAt:Date.now(),erpDoneBy:w.u},over||{});
  for(const w of [UMAIR,AFNAN,AMMAR])
    await t('D: '+w.u+' confirms the stock in the ERP (erpStockDone, erpDoneAt, erpDoneBy = himself)',async()=>{await dWorld();await dSeedP(P1,UMAIR);
      await assertSucceeds(upd(w,P1,erpP(w)));const s=await read('employee_purchases/'+P1);if(s.erpStockDone!==true||s.erpDoneBy!==w.u)throw new Error('not stored');});
  for(const w of [MUSTAFA,ARFAT,UZAIB,RAEES,WORKER,QA,'anon'])
    await t('D: '+nm(w)+' cannot confirm the ERP stock (Mustafa neither: decision D13)',async()=>{await dWorld();await dSeedP(P1,UMAIR);
      await assertFails(upd(w,P1,erpP(w.u?w:UMAIR)));});
  await t('D: ERP confirmation refused: named by someone else, a wrong clock, twice, on a void, to false, with a stray extra key, combined with a quantity change',async()=>{await dWorld();await dSeedP(P1,UMAIR);
    await assertFails(upd(UMAIR,P1,erpP(UMAIR,{erpDoneBy:'afnan'})));
    await assertFails(upd(UMAIR,P1,erpP(UMAIR,{erpDoneAt:Date.now()-600000})));
    await assertFails(upd(UMAIR,P1,erpP(UMAIR,{erpDoneAt:String(Date.now())})));
    await assertFails(upd(UMAIR,P1,Object.assign(erpP(UMAIR),{note:'sneaked'})));
    await assertFails(upd(UMAIR,P1,Object.assign(erpP(UMAIR),{qty:1,finalPrice:1})));
    await assertFails(upd(UMAIR,P1,{erpStockDone:false,erpDoneAt:Date.now(),erpDoneBy:'umair'}));
    await assertFails(upd(UMAIR,P1,{erpStockDone:true}));
    await seed('employee_purchases/'+P1,dRec(UMAIR,{erpStockDone:true,erpDoneAt:Date.now(),erpDoneBy:'umair'}));
    await assertFails(upd(UMAIR,P1,erpP(UMAIR)));
    await seed('employee_purchases/'+P1,dRec(UMAIR,{status:'void',voidedFrom:'recorded',voidReason:'x',voidedBy:'afnan',voidedByName:'A',voidedAt:Date.now(),creditAmount:0,creditOpen:false,creditSlipId:''}));
    await assertFails(upd(UMAIR,P1,erpP(UMAIR)));await assertFails(upd(AFNAN,P1,erpP(AFNAN)));});
  await t('D: append-only: nobody edits qty, price, discount, final price, the employee, the article, the date or the recorder of a recorded purchase (the recorder, Mustafa or an owner)',async()=>{
    for(const w of [UMAIR,MUSTAFA,AFNAN]){await dWorld();await dSeedP(P1,w);
      for(const patch of [{qty:2},{qty:2,listTotal:5980,discount:897,finalPrice:5083},{unitPrice:1},{finalPrice:1},{finalPrice:0,discount:2990},{discountPct:100},{discount:2990,finalPrice:0},{employeeId:'e2'},{employeeName:'x'},
        {sku:'x'},{articleName:'x'},{date:pktDay(-1)},{enteredBy:'mustafa'},{note:'x'},{grade:'P5'},{status:'recorded'},{createdAt:Date.now()},{stockWarn:''},{listTotal:1}])
        await assertFails(upd(w,P1,patch));}});
  const voidP=(w,r,over)=>Object.assign({status:'void',voidReason:'entered twice',voidedBy:w.u,voidedByName:w.name,voidedAt:Date.now(),voidedFrom:r,
    creditAmount:r==='billed'?2541:0,creditOpen:r==='billed',creditSlipId:''},over||{});
  const BILLED=(over)=>Object.assign({status:'billed',billedOnPayslip:'monthly_2026-10-01_e1',billedAt:Date.now()-1000},over||{});
  // a purchase that was billed on a payslip and then voided (a credit of its final price is open)
  const VOIDBILLED=(over)=>Object.assign({},BILLED({billedOnPayslip:'old'}),voidP(AFNAN,'billed'),over||{});
  for(const w of [AFNAN,AMMAR])
    await t('D: '+w.u+' voids a RECORDED purchase (credit 0, not open) and a BILLED one (credit = the final price, open)',async()=>{await dWorld();await dSeedP(P1,UMAIR);
      await assertSucceeds(upd(w,P1,voidP(w,'recorded')));let s=await read('employee_purchases/'+P1);if(s.status!=='void'||s.creditOpen!==false||s.creditAmount!==0)throw new Error('recorded void wrong');
      await dSeedP(P1,UMAIR,BILLED());await assertSucceeds(upd(w,P1,voidP(w,'billed')));s=await read('employee_purchases/'+P1);
      if(s.creditOpen!==true||s.creditAmount!==2541||s.billedOnPayslip!=='monthly_2026-10-01_e1')throw new Error('billed void wrong '+JSON.stringify(s));});
  for(const w of [UMAIR,MUSTAFA,ARFAT,UZAIB,RAEES,WORKER,QA,'anon'])
    await t('D: '+nm(w)+' cannot void a purchase (owners only)',async()=>{await dWorld();await dSeedP(P1,UMAIR);
      await assertFails(upd(w,P1,voidP(w.u?w:AFNAN,'recorded')));});
  await t('D: void refused: no reason, a 301-character reason (300 is accepted), a reason that is not text, the other owner\'s name, a wrong voidedFrom, a wrong clock, a stray key',async()=>{await dWorld();await dSeedP(P1,UMAIR);
    await assertFails(upd(AFNAN,P1,voidP(AFNAN,'recorded',{voidReason:''})));
    await assertFails(upd(AFNAN,P1,voidP(AFNAN,'recorded',{voidReason:'x'.repeat(301)})));
    await assertFails(upd(AFNAN,P1,voidP(AFNAN,'recorded',{voidReason:42})));
    await assertFails(upd(AFNAN,P1,voidP(AFNAN,'recorded',{voidedBy:'ammar'})));
    await assertFails(upd(AFNAN,P1,voidP(AFNAN,'recorded',{voidedFrom:'billed'})));
    await assertFails(upd(AFNAN,P1,voidP(AFNAN,'recorded',{voidedAt:Date.now()-600000})));
    await assertFails(upd(AFNAN,P1,voidP(AFNAN,'recorded',{voidedByName:'x'.repeat(61)})));
    await assertFails(upd(AFNAN,P1,Object.assign(voidP(AFNAN,'recorded'),{qty:0})));
    await assertFails(upd(AFNAN,P1,Object.assign(voidP(AFNAN,'recorded'),{finalPrice:0})));
    await assertSucceeds(upd(AFNAN,P1,voidP(AFNAN,'recorded',{voidReason:'x'.repeat(300)})));});
  await t('D: void credit refused: a credit on a RECORDED void, a wrong amount on a billed void, a billed void with no credit open, a credit slip already named',async()=>{await dWorld();await dSeedP(P1,UMAIR);
    await assertFails(upd(AFNAN,P1,voidP(AFNAN,'recorded',{creditOpen:true})));
    await assertFails(upd(AFNAN,P1,voidP(AFNAN,'recorded',{creditAmount:100})));
    await dSeedP(P1,UMAIR,BILLED());
    await assertFails(upd(AFNAN,P1,voidP(AFNAN,'billed',{creditAmount:2540})));
    await assertFails(upd(AFNAN,P1,voidP(AFNAN,'billed',{creditAmount:5000})));
    await assertFails(upd(AFNAN,P1,voidP(AFNAN,'billed',{creditAmount:0})));
    await assertFails(upd(AFNAN,P1,voidP(AFNAN,'billed',{creditOpen:false})));
    await assertFails(upd(AFNAN,P1,voidP(AFNAN,'billed',{creditSlipId:'monthly_2026-10-01_e1'})));
    await assertFails(upd(AFNAN,P1,voidP(AFNAN,'billed',{creditAmount:'2541'})));
    await assertSucceeds(upd(AFNAN,P1,voidP(AFNAN,'billed')));});
  await t('D: a FREE purchase (final price 0) voided after billing: the app\'s patch (credit 0, open true) is accepted, and so is closing it at once (open false); a credit above 0 is refused',async()=>{await dWorld();
    await dSeedP(P1,UMAIR,BILLED({finalPrice:0,discount:2990,discountPct:100}));
    await assertFails(upd(AFNAN,P1,voidP(AFNAN,'billed',{creditAmount:2990,creditOpen:true})));
    await assertSucceeds(upd(AFNAN,P1,voidP(AFNAN,'billed',{creditAmount:0,creditOpen:true})));
    await dSeedP(P1,UMAIR,BILLED({finalPrice:0,discount:2990,discountPct:100}));
    await assertSucceeds(upd(AFNAN,P1,voidP(AFNAN,'billed',{creditAmount:0,creditOpen:false})));});
  await t('D: a zero credit is inert: it can never be applied onto a payslip (creditAmount must be > 0)',async()=>{await dWorld();
    await seed('payslips/PS-Z',SLIP('PS-Z',{status:'approved',creditIds:[P1],purchaseIds:[],periodEnd:'2026-11-30',checkedBy:'ammar',checkedNet:30000}));
    await dSeedP(P1,UMAIR,Object.assign(voidP(AFNAN,'billed',{creditAmount:0,creditOpen:true}),{finalPrice:0,billedOnPayslip:'x',billedAt:1}));
    const db=as(AFNAN),b=writeBatch(db);b.update(doc(db,'payslips','PS-Z'),{status:'paid'});b.update(doc(db,'employee_purchases',P1),{creditOpen:false,creditSlipId:'PS-Z',creditAppliedAt:Date.now()});
    await assertFails(b.commit());});
  await t('D: a void is final: no un-void (to recorded / billed), no second void, no edit of a void\'s reason or credit, by an owner',async()=>{await dWorld();
    await dSeedP(P1,UMAIR,VOIDBILLED());
    for(const patch of [{status:'recorded'},{status:'billed'},{status:'recorded',creditOpen:false,creditAmount:0},voidP(AFNAN,'billed',{voidReason:'changed my mind'}),voidP(AFNAN,'void'),
      {creditAmount:9999},{creditOpen:true},{voidReason:'rewritten'},{voidedBy:'ammar'},{voidedAt:1},{billedOnPayslip:''},{billedOnPayslip:'other'}])
      for(const w of [AFNAN,AMMAR])await assertFails(upd(w,P1,patch));
    await dSeedP(P1,UMAIR,voidP(AFNAN,'recorded'));
    for(const w of [AFNAN,AMMAR])for(const patch of [{status:'recorded'},{status:'billed'},voidP(w,'recorded')])await assertFails(upd(w,P1,patch));});
  const retP=(w,over)=>Object.assign({erpReturnDone:true,erpReturnAt:Date.now(),erpReturnBy:w.u},over||{});
  const ERPVOID=(over)=>Object.assign(voidP(AFNAN,'recorded'),{erpStockDone:true,erpDoneAt:1,erpDoneBy:'umair'},over||{});
  for(const w of [UMAIR,AFNAN,AMMAR])
    await t('D: '+w.u+' puts the stock back in the ERP for a VOIDED purchase whose stock had been deducted (erpReturnDone)',async()=>{await dWorld();await dSeedP(P1,UMAIR,ERPVOID());
      await assertSucceeds(upd(w,P1,retP(w)));const s=await read('employee_purchases/'+P1);if(s.erpReturnDone!==true||s.erpReturnBy!==w.u)throw new Error('not stored');});
  for(const w of [MUSTAFA,ARFAT,UZAIB,RAEES,WORKER,QA,'anon'])
    await t('D: '+nm(w)+' cannot record an ERP return',async()=>{await dWorld();await dSeedP(P1,UMAIR,ERPVOID());await assertFails(upd(w,P1,retP(w.u?w:UMAIR)));});
  await t('D: ERP return refused: on a purchase that is not void, when the stock was never deducted, twice, another person\'s name, a wrong clock, a stray key',async()=>{await dWorld();
    await dSeedP(P1,UMAIR,{erpStockDone:true,erpDoneAt:1,erpDoneBy:'umair'});await assertFails(upd(UMAIR,P1,retP(UMAIR)));
    await dSeedP(P1,UMAIR,voidP(AFNAN,'recorded'));await assertFails(upd(UMAIR,P1,retP(UMAIR)));
    await dSeedP(P1,UMAIR,ERPVOID({erpReturnDone:true,erpReturnAt:1,erpReturnBy:'umair'}));await assertFails(upd(UMAIR,P1,retP(UMAIR)));
    await dSeedP(P1,UMAIR,ERPVOID());
    await assertFails(upd(UMAIR,P1,retP(UMAIR,{erpReturnBy:'afnan'})));await assertFails(upd(UMAIR,P1,retP(UMAIR,{erpReturnAt:Date.now()-600000})));
    await assertFails(upd(UMAIR,P1,Object.assign(retP(UMAIR),{note:'x'})));await assertFails(upd(UMAIR,P1,{erpReturnDone:false,erpReturnAt:Date.now(),erpReturnBy:'umair'}));
    await assertSucceeds(upd(UMAIR,P1,retP(UMAIR)));});

  /* ── 6c · billing and credits, in the SAME commit as the payslip turning paid ── */
  console.log('6c · billing and credit application — only by marking a payslip paid, only onto that person\'s paid payslip that lists the purchase');
  const PA='EP-20261101-Bill0001',PB2='EP-20261101-Bill0002',PC='EP-20261101-Cred0001';
  const SLIPD=(id,over)=>SLIP(id,Object.assign({periodStart:'2026-11-01',periodEnd:'2026-11-30',purchaseIds:[PA,PB2],creditIds:[],status:'approved',cycle:'monthly'},over||{}));
  const billP=(id,over)=>Object.assign({status:'billed',billedOnPayslip:id,billedAt:Date.now()},over||{});
  const credP=(id,over)=>Object.assign({creditOpen:false,creditSlipId:id,creditAppliedAt:Date.now()},over||{});
  const PAIDP=()=>({status:'paid',paidOn:pktDay(0),paidBy:'x',paidAt:Date.now()});
  async function billWorld(o){o=o||{};await dWorld();await seed('employees/e2',EMP({paygrade:'P2',username:'emp-b'}));
    await dSeedP(PA,UMAIR,{date:'2026-11-10'});await dSeedP(PB2,UMAIR,{date:'2026-11-20'});
    const sl=SLIPD('PS1',o.slip);Object.keys(sl).forEach(k=>{if(sl[k]===undefined)delete sl[k];});
    await seed('payslips/PS1',sl);if(sl.status!=='paid')await chk('payslips/PS1');      // the owner's check, before the payment commits that follow
    await dSeedP(PC,UMAIR,VOIDBILLED());}
  // one commit, as _payMarkPaidTx makes it: the payslip turns paid, and the listed purchases are billed
  async function payCommit(w,ops,viaTx){
    const db=as(w);
    if(viaTx)return runTransaction(db,async tx=>{for(const o of ops)await tx.get(doc(db,...o.path.split('/')));           // every read before every write, as the app's transaction does
      ops.forEach(o=>tx.update(doc(db,...o.path.split('/')),o.data));});
    const b=writeBatch(db);ops.forEach(o=>b.update(doc(db,...o.path.split('/')),o.data));return b.commit();}
  const op=(p,data)=>({path:p,data});
  for(const w of [AFNAN,AMMAR,MUSTAFA])
    await t('D: '+w.u+' marks the payslip paid and the two purchases it lists are billed in the SAME commit (batch and transaction alike)',async()=>{
      for(const viaTx of [false,true]){await billWorld();
        await assertSucceeds(payCommit(w,[op('payslips/PS1',PAIDP()),op('employee_purchases/'+PA,billP('PS1')),op('employee_purchases/'+PB2,billP('PS1'))],viaTx));
        const a=await read('employee_purchases/'+PA);if(a.status!=='billed'||a.billedOnPayslip!=='PS1')throw new Error('not billed ('+(viaTx?'tx':'batch')+')');}});
  for(const w of [UMAIR,ARFAT,UZAIB,RAEES,WORKER,QA,'anon'])
    await t('D: '+nm(w)+' cannot bill a purchase, even onto a payslip that is already paid and lists it',async()=>{await billWorld({slip:{status:'paid'}});
      await assertFails(upd(w,PA,billP('PS1')));});
  await t('D: billing onto an already-PAID payslip that lists the purchase is allowed to owners and Mustafa (RECORDED: they can write payslips too; the limit is stated in the rules comment)',async()=>{
    for(const w of [AFNAN,AMMAR,MUSTAFA]){await billWorld({slip:{status:'paid'}});await assertSucceeds(upd(w,PA,billP('PS1')));}});
  await t('D: billing refused when the payslip is NOT paid after the commit (the purchase alone, onto an approved slip; or a slip written to draft)',async()=>{await billWorld();
    await assertFails(upd(MUSTAFA,PA,billP('PS1')));await assertFails(upd(AFNAN,PA,billP('PS1')));
    await assertFails(payCommit(AFNAN,[op('payslips/PS1',{status:'draft'}),op('employee_purchases/'+PA,billP('PS1'))]));
    await assertFails(payCommit(AFNAN,[op('payslips/PS1',{status:'approved'}),op('employee_purchases/'+PA,billP('PS1'))]));});
  await t('D: billing refused: onto ANOTHER person\'s payslip (e2), onto a payslip that does not list the purchase, onto a payslip that ends BEFORE the purchase date, onto a payslip that does not exist',async()=>{
    await billWorld({slip:{employeeId:'e2'}});await assertFails(payCommit(AFNAN,[op('payslips/PS1',PAIDP()),op('employee_purchases/'+PA,billP('PS1'))]));
    await billWorld({slip:{purchaseIds:[PB2]}});await assertFails(payCommit(AFNAN,[op('payslips/PS1',PAIDP()),op('employee_purchases/'+PA,billP('PS1'))]));
    await assertSucceeds(payCommit(AFNAN,[op('payslips/PS1',PAIDP()),op('employee_purchases/'+PB2,billP('PS1'))]));
    await billWorld({slip:{periodEnd:'2026-11-15'}});await assertFails(payCommit(AFNAN,[op('payslips/PS1',PAIDP()),op('employee_purchases/'+PB2,billP('PS1'))]));   // PB2 dated 20 Nov > 15 Nov
    await assertSucceeds(payCommit(AFNAN,[op('payslips/PS1',PAIDP()),op('employee_purchases/'+PA,billP('PS1'))]));                                               // PA dated 10 Nov <= 15 Nov
    await billWorld();await assertFails(upd(AFNAN,PA,billP('NO_SUCH_SLIP')));
    await billWorld({slip:{purchaseIds:'not a list'}});await assertFails(payCommit(AFNAN,[op('payslips/PS1',PAIDP()),op('employee_purchases/'+PA,billP('PS1'))]));
    await billWorld({slip:{purchaseIds:undefined}});await assertFails(payCommit(AFNAN,[op('payslips/PS1',PAIDP()),op('employee_purchases/'+PA,billP('PS1'))]));});
  await t('D: billing refused: twice (already billed, onto the same or another paid payslip), a purchase that is void, a stray key, a wrong clock, an empty slip id',async()=>{await billWorld();
    await seed('payslips/PS2',SLIPD('PS2',{status:'paid',purchaseIds:[PA]}));
    await dSeedP(PA,UMAIR,Object.assign({date:'2026-11-10'},BILLED({billedOnPayslip:'PS1'})));
    await assertFails(upd(AFNAN,PA,billP('PS2')));await assertFails(upd(AFNAN,PA,billP('PS1')));
    await dSeedP(PA,UMAIR,Object.assign({date:'2026-11-10'},voidP(AFNAN,'recorded')));await assertFails(upd(AFNAN,PA,billP('PS2')));
    await dSeedP(PA,UMAIR,{date:'2026-11-10'});
    await assertFails(upd(AFNAN,PA,Object.assign(billP('PS2'),{finalPrice:0})));await assertFails(upd(AFNAN,PA,billP('PS2',{billedAt:Date.now()-600000})));
    await assertFails(upd(AFNAN,PA,billP('PS2',{billedOnPayslip:''})));await assertFails(upd(AFNAN,PA,billP('PS2',{status:'void'})));
    await assertFails(upd(AFNAN,PA,{status:'billed',billedOnPayslip:'PS2'}));
    await assertSucceeds(upd(AFNAN,PA,billP('PS2')));});
  for(const w of [AFNAN,MUSTAFA])
    await t('D: '+w.u+' applies a CREDIT in the commit that pays the payslip listing it: creditOpen false, creditSlipId, creditAppliedAt',async()=>{
      await billWorld({slip:{purchaseIds:[],creditIds:[PC]}});
      await assertSucceeds(payCommit(w,[op('payslips/PS1',PAIDP()),op('employee_purchases/'+PC,credP('PS1'))]));
      const c=await read('employee_purchases/'+PC);if(c.creditOpen!==false||c.creditSlipId!=='PS1'||c.creditAmount!==2541||c.status!=='void')throw new Error('credit wrong '+JSON.stringify(c));});
  for(const w of [UMAIR,ARFAT,UZAIB,RAEES,WORKER,QA,'anon'])
    await t('D: '+nm(w)+' cannot apply a credit (even onto a paid payslip that lists it)',async()=>{await billWorld({slip:{status:'paid',purchaseIds:[],creditIds:[PC]}});
      await assertFails(upd(w,PC,credP('PS1')));});
  await t('D: credit application refused: twice, an id not in creditIds, another person\'s slip, an unpaid slip, a purchase that is not a void, a closed credit, a stray key, a wrong clock',async()=>{
    await billWorld({slip:{purchaseIds:[],creditIds:[PC]}});
    await assertFails(upd(AFNAN,PC,credP('PS1')));                                           // slip approved, not paid
    await billWorld({slip:{status:'paid',purchaseIds:[],creditIds:[PC]}});
    await assertFails(upd(AFNAN,PC,credP('PS1',{creditAppliedAt:Date.now()-600000})));
    await assertFails(upd(AFNAN,PC,Object.assign(credP('PS1'),{creditAmount:0})));
    await assertFails(upd(AFNAN,PC,credP('PS1',{creditSlipId:''})));
    await assertFails(upd(AFNAN,PC,Object.assign(credP('PS1'),{status:'recorded'})));
    await assertFails(upd(AFNAN,PC,{creditOpen:false,creditSlipId:'PS1'}));
    await billWorld({slip:{status:'paid',purchaseIds:[],creditIds:[]}});await assertFails(upd(AFNAN,PC,credP('PS1')));                       // not listed
    await billWorld({slip:{status:'paid',purchaseIds:[],creditIds:[PC],employeeId:'e2'}});await assertFails(upd(AFNAN,PC,credP('PS1')));  // another person's slip
    await billWorld({slip:{status:'paid',purchaseIds:[],creditIds:[PC]}});
    await dSeedP(PC,UMAIR,BILLED());await assertFails(upd(AFNAN,PC,credP('PS1')));                                                          // not void
    await dSeedP(PC,UMAIR,voidP(AFNAN,'recorded'));await assertFails(upd(AFNAN,PC,credP('PS1')));                                           // void, credit never open
    await dSeedP(PC,UMAIR,VOIDBILLED({creditOpen:false,creditSlipId:'PS0',creditAppliedAt:1}));
    await assertFails(upd(AFNAN,PC,credP('PS1')));                                                                                           // already applied
    await dSeedP(PC,UMAIR,VOIDBILLED());
    await assertSucceeds(upd(AFNAN,PC,credP('PS1')));});
  await t('D: credit application refused, each guard isolated: applied but left OPEN (creditOpen stays true), and a credit on a purchase that is not a void',async()=>{
    await billWorld({slip:{status:'paid',purchaseIds:[],creditIds:[PC]}});
    await assertFails(upd(AFNAN,PC,{creditOpen:true,creditSlipId:'PS1',creditAppliedAt:Date.now()}));
    await dSeedP(PC,UMAIR,{creditOpen:true,creditAmount:500,status:'recorded'});await assertFails(upd(AFNAN,PC,credP('PS1')));
    await dSeedP(PC,UMAIR,{creditOpen:true,creditAmount:500,status:'billed',billedOnPayslip:'old',billedAt:1});await assertFails(upd(AFNAN,PC,credP('PS1')));});
  await t('D: a credit cannot be re-opened and a purchase cannot be un-billed (billed -> recorded, creditOpen false -> true), by anyone',async()=>{await billWorld({slip:{status:'paid'}});
    await dSeedP(PA,UMAIR,Object.assign({date:'2026-11-10'},BILLED({billedOnPayslip:'PS1'})));
    for(const w of [AFNAN,AMMAR,MUSTAFA])for(const patch of [{status:'recorded',billedOnPayslip:'',billedAt:null},{status:'recorded'},{billedOnPayslip:''},{billedAt:null}])await assertFails(upd(w,PA,patch));
    await dSeedP(PC,UMAIR,VOIDBILLED({creditOpen:false,creditSlipId:'PS0',creditAppliedAt:1}));
    for(const w of [AFNAN,AMMAR,MUSTAFA])for(const patch of [{creditOpen:true},{creditOpen:true,creditSlipId:''},{creditSlipId:''}])await assertFails(upd(w,PC,patch));});

  /* ── 6d · delete ── */
  console.log('6d · delete — nobody, ever');
  for(const w of [AFNAN,AMMAR,MUSTAFA,UMAIR,ARFAT,UZAIB,RAEES,WORKER,QA,'anon'])
    await t('D: '+nm(w)+' cannot delete a purchase (recorded, billed or void)',async()=>{await dWorld();
      await dSeedP(PA,UMAIR);await dSeedP(PB2,UMAIR,BILLED());await dSeedP(PC,UMAIR,voidP(AFNAN,'recorded'));
      for(const id of [PA,PB2,PC])await assertFails(deleteDoc(doc(as(w),'employee_purchases',id)));
      for(const id of [PA,PB2,PC])if(!await read('employee_purchases/'+id))throw new Error(id+' was deleted');});

  /* ── 6e · reads ── */
  console.log('6e · reads — purchases for owners, Mustafa and Umair; Umair loses employees and payslips; Mustafa gains the directory; nobody else changes');
  for(const w of [AFNAN,AMMAR,MUSTAFA,UMAIR,QA])
    await t('D: '+w.u+' reads purchases (get and list)',async()=>{await dWorld();await dSeedP(PA,UMAIR);
      await assertSucceeds(getDoc(doc(as(w),'employee_purchases',PA)));await assertSucceeds(getDocs(collection(as(w),'employee_purchases')));
      await assertSucceeds(getDocs(query(collection(as(w),'employee_purchases'),orderBy('createdAt','desc'))));});
  for(const w of [ARFAT,UZAIB,RAEES,WORKER,'anon'])
    await t('D: '+nm(w)+' cannot read purchases (get or list)',async()=>{await dWorld();await dSeedP(PA,UMAIR);
      await assertFails(getDoc(doc(as(w),'employee_purchases',PA)));await assertFails(getDocs(collection(as(w),'employee_purchases')));});
  await t('D: Mustafa reads one person\'s purchases with the payslip\'s own query (where employeeId == e1)',async()=>{await dWorld();await dSeedP(PA,UMAIR);
    const {where}=dep('firebase/firestore');
    await assertSucceeds(getDocs(query(collection(as(MUSTAFA),'employee_purchases'),where('employeeId','==','e1'))));});
  await t('D: Umair reads what the Record form needs: the directory, products, snapshots, the ladder and purchases (and the active-products query)',async()=>{await dWorld();
    await seed('shopify_inventory_snapshots/2026-12-08',{items:{'5001':{available:7}},snapshot_at:Date.now()});await dSeedP(PA,UMAIR);
    const {where}=dep('firebase/firestore');const db=as(UMAIR);
    await assertSucceeds(getDocs(collection(db,'staff_directory')));await assertSucceeds(getDoc(doc(db,'staff_directory','e1')));
    const PC=HRMDB?'purchase_prices':'shopify_products';   // in database `hrm` the prices are read from the mirror; the stock snapshots are not an HRM collection
    await assertSucceeds(getDocs(query(collection(db,PC),where('status','==','active'))));await assertSucceeds(getDoc(doc(db,PC,'1001')));
    if(!HRMDB)await assertSucceeds(getDoc(doc(db,'shopify_inventory_snapshots','2026-12-08')));await assertSucceeds(getDoc(doc(db,'hrm_discounts','current')));
    await assertSucceeds(getDocs(collection(db,'employee_purchases')));});
  await t('D: Umair can NOT read employees or payslips any more (get or list), nor loans, advances, policies, payroll runs or increment logs',async()=>{await dWorld();
    await seed('payslips/PS1',SLIP('PS1'));await seed('loans/l1',{employeeId:'e1'});await seed('advance_requests/a1',{employeeId:'e1'});await seed('hrm_policies/main',{x:1});
    await seed('payroll_runs/r1',{x:1});await seed('increment_logs/i1',{x:1});const db=as(UMAIR);
    for(const [c,i] of [['employees','e1'],['payslips','PS1'],['loans','l1'],['advance_requests','a1'],['hrm_policies','main'],['payroll_runs','r1'],['increment_logs','i1']]){
      await assertFails(getDoc(doc(db,c,i)));await assertFails(getDocs(collection(db,c)));}});
  await t('D: Umair\'s other reads are unchanged: pos, gate passes, fulfilment reports, warehouse sales, notifications, profiles (all still readable)',async()=>{await dWorld();
    for(const [c,i] of [['pos','PO-001'],['gatepasses','g1'],['fulfillment_reports','2026-12-01'],['wh_sales','SO0001'],['hrm_notifications','n1'],['user_profiles','u1'],['store_items','s1']]){
      await seed(c+'/'+i,{x:1,forUser:'umair'});   // database `hrm` holds none of these (default-deny there): the same read is REFUSED, so nothing outside the HRM set leaks through it
      if(HRMDB)await assertFails(getDoc(doc(as(UMAIR),c,i)));else await assertSucceeds(getDoc(doc(as(UMAIR),c,i)));}});
  await t('D: employees and payslips are readable by owners, Mustafa, Arfat and QA (all), a worker (only his own record and slip), and nobody else (17 Dec 2026 narrowing; not a signed-out caller)',async()=>{await dWorld();
    await seed('payslips/PS1',SLIP('PS1'));
    for(const w of [AFNAN,AMMAR,MUSTAFA,ARFAT,QA]){
      await assertSucceeds(getDoc(doc(as(w),'employees','e1')));await assertSucceeds(getDocs(collection(as(w),'employees')));
      await assertSucceeds(getDoc(doc(as(w),'payslips','PS1')));await assertSucceeds(getDocs(collection(as(w),'payslips')));}
    await assertSucceeds(getDoc(doc(as(WORKER),'employees','e1')));await assertSucceeds(getDoc(doc(as(WORKER),'payslips','PS1')));
    await assertFails(getDocs(collection(as(WORKER),'employees')));await assertFails(getDocs(collection(as(WORKER),'payslips')));
    for(const w of [UZAIB,RAEES]){await assertFails(getDoc(doc(as(w),'employees','e1')));await assertFails(getDoc(doc(as(w),'payslips','PS1')));
      await assertFails(getDocs(collection(as(w),'employees')));await assertFails(getDocs(collection(as(w),'payslips')));}
    await assertFails(getDoc(doc(as('anon'),'employees','e1')));await assertFails(getDoc(doc(as('anon'),'payslips','PS1')));});
  await t('D: a sign-in whose token carries NO email claim and no empId claim (a custom-token / passkey sign-in may) no longer reads employees or payslips (17 Dec 2026: before it did; it can prove no "own"), and still reads no purchase or directory entry',async()=>{await dWorld();
    await seed('payslips/PS1',SLIP('PS1'));const noMail=env.authenticatedContext('someone-else-uid',{}).firestore();
    await assertFails(getDoc(doc(noMail,'employees','e1')));await assertFails(getDocs(collection(noMail,'employees')));
    await assertFails(getDoc(doc(noMail,'payslips','PS1')));await assertFails(getDocs(collection(noMail,'payslips')));
    await assertFails(getDoc(doc(noMail,'employee_purchases',PA)));await assertFails(getDoc(doc(noMail,'staff_directory','e1')));});
  await t('D: employees writes are unchanged for Umair: he still cannot create, update or delete an employee, nor write a payslip',async()=>{await dWorld();
    await assertFails(setDoc(doc(as(UMAIR),'employees','x1'),EMP()));await assertFails(updateDoc(doc(as(UMAIR),'employees','e1'),{phone:'x'}));await assertFails(deleteDoc(doc(as(UMAIR),'employees','e1')));
    await assertFails(setDoc(doc(as(UMAIR),'payslips','x1'),SLIP('x1')));});
  for(const w of [AFNAN,AMMAR,MUSTAFA,UMAIR,QA])
    await t('D: '+w.u+' reads the staff directory (Mustafa is new; the rest as before)',async()=>{await dWorld();
      await assertSucceeds(getDoc(doc(as(w),'staff_directory','e1')));await assertSucceeds(getDocs(collection(as(w),'staff_directory')));});
  for(const w of [ARFAT,UZAIB,RAEES,WORKER,'anon'])
    await t('D: '+nm(w)+' still cannot read the staff directory (Arfat is NOT given it)',async()=>{await dWorld();
      await assertFails(getDoc(doc(as(w),'staff_directory','e1')));await assertFails(getDocs(collection(as(w),'staff_directory')));});
  await t('D: Mustafa reading the directory does not let him write it as anything but a true mirror (unchanged: managers mirror the employee, nothing else)',async()=>{await dWorld();
    await assertFails(setDoc(doc(as(MUSTAFA),'staff_directory','e1'),SDE('e1',D_EMP(),'mustafa',{name:'Forged'})));
    await assertSucceeds(setDoc(doc(as(MUSTAFA),'staff_directory','e1'),SDE('e1',D_EMP(),'mustafa')));});

  /* ── 6f · the payslip fields Phase D writes: no rule needed, an ordinary slip behaves exactly as before ── */
  console.log('6f · payslips — the Phase D fields (purchaseIds, creditIds, purchaseRefund, deductionDetail.purchases) ride the existing owner + Mustafa rules; an ordinary slip is unchanged');
  const SLIPD2=(id,over)=>SLIP(id,Object.assign({purchaseIds:[PA],creditIds:[PC],purchaseRefund:500,purchasingDeduction:2541,
    deductionDetail:{purchases:{items:[{id:PA,date:'2026-11-10',articleName:'x',sku:'S',qty:1,unitPrice:2990,listTotal:2990,discountPct:15,discount:449,finalPrice:2541}],itemsTotal:2541,
      credits:[{id:PC,articleName:'y',amount:500}],creditsTotal:500,creditsOffset:0,refund:500,due:2541,short:0,carriedIn:0,flat:0,flatRetired:true}}},over||{}));
  for(const w of [AFNAN,AMMAR,MUSTAFA])
    await t('D: '+w.u+' creates, approves and pays a payslip that carries the Phase D fields; a PAID slip is then frozen (Phase B), exactly as for any slip',async()=>{await dWorld();
      await assertSucceeds(setDoc(doc(as(w),'payslips','PS9'),SLIPD2('PS9')));
      await assertSucceeds(updateDoc(doc(as(w),'payslips','PS9'),{status:'approved',purchaseIds:[PA]}));
      await chk('payslips/PS9');await assertSucceeds(updateDoc(doc(as(w),'payslips','PS9'),{status:'paid',paidOn:pktDay(0)}));
      await assertFails(updateDoc(doc(as(w),'payslips','PS9'),{purchaseIds:[],purchaseRefund:0}));
      await assertFails(updateDoc(doc(as(w),'payslips','PS9'),{purchaseRefund:9}));});
  for(const w of [ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])
    await t('D: '+nm(w)+' cannot write a payslip with the Phase D fields (create or update), as for any payslip',async()=>{await dWorld();
      await assertFails(setDoc(doc(as(w),'payslips','PS9'),SLIPD2('PS9')));await seed('payslips/PS9',SLIPD2('PS9'));
      await assertFails(updateDoc(doc(as(w),'payslips','PS9'),{purchaseIds:[]}));});
  await t('D: an externally-paid payslip (Phase A) still cannot carry a deduction and is never updated: the Phase D fields change nothing there',async()=>{await dWorld();
    await assertSucceeds(setDoc(doc(as(AFNAN),'payslips','x1'),EXT('x1','afnan')));await assertFails(updateDoc(doc(as(AFNAN),'payslips','x1'),{purchaseIds:[PA]}));
    await assertFails(setDoc(doc(as(MUSTAFA),'payslips','x2'),EXT('x2','mustafa')));});

  /* ── 6g · the access budget: how many purchases can ONE payment bill? ── */
  console.log('6g · rules document-access budget — one getAfter() on the payslip per billed purchase (the emulator does NOT count getAfter(): this is not the production ceiling)');
  const BUDGET={};
  async function probeBudget(n,m,viaTx){
    await reset();await seed('employees/e1',D_EMP());
    const ids=[],cids=[];for(let i=0;i<n;i++)ids.push('EP-20261101-B'+String(i).padStart(7,'0'));for(let i=0;i<m;i++)cids.push('EP-20261101-C'+String(i).padStart(7,'0'));
    await env.withSecurityRulesDisabled(async c=>{const d=c.firestore(),b=writeBatch(d);
      b.set(doc(d,'payslips','PSB'),SLIPD('PSB',{purchaseIds:ids,creditIds:cids,checkedBy:'ammar',checkedNet:30000}));   // bulk budget probe: the check is seeded (it measures reads/writes of the pay commit, not the check)
      ids.forEach(id=>b.set(doc(d,'employee_purchases',id),dRec(UMAIR,{date:'2026-11-10'})));
      cids.forEach(id=>b.set(doc(d,'employee_purchases',id),dRec(UMAIR,VOIDBILLED({date:'2026-11-10'}))));
      await b.commit();});
    const ops=[op('payslips/PSB',PAIDP())].concat(ids.map(id=>op('employee_purchases/'+id,billP('PSB')))).concat(cids.map(id=>op('employee_purchases/'+id,credP('PSB'))));
    try{await payCommit(MUSTAFA,ops,viaTx);return true;}catch(e){return false;}}
  const SIZES_B=[1,5,9,10,11,15,19,20,21,25,30,40,60,100,150,200,300,450];
  const ceilOf=async(mk,viaTx)=>{let best=0,fail=null;for(const k of SIZES_B){if(await mk(k,viaTx))best=k;else{fail=k;break;}}return{best,fail};};
  // (the probes below take minutes; a revert check that runs one part only (T_ONLY) leaves them out unless it asks for BUDGET)
  if(!T_ONLY||T_ONLY.test('D: BUDGET')){
    const bp=await ceilOf((n,v)=>probeBudget(n,0,v),false),tp=await ceilOf((n,v)=>probeBudget(n,0,v),true);
    BUDGET['batch purchases']=bp.best;BUDGET['batch first failing']=bp.fail;BUDGET['tx purchases']=tp.best;BUDGET['tx first failing']=tp.fail;
    const cp=await ceilOf((n,v)=>probeBudget(0,n,v),false);BUDGET['batch credits']=cp.best;BUDGET['batch credits first failing']=cp.fail;
    const mp=await ceilOf((n,v)=>probeBudget(n,n,v),false);BUDGET['batch purchases+credits (each)']=mp.best;BUDGET['batch mix first failing (each)']=mp.fail;
  }
  console.log('       measured: '+JSON.stringify(BUDGET));
  const MAXSLIP=(/const PBUY_MAX_ITEMS_PER_SLIP=(\d+)/.exec(fs.readFileSync(path.join(REPO,'js','purchases-core.js'),'utf8'))||[])[1];
  // PBUY_MAX_ITEMS_PER_SLIP is 18 (lowered from 60 by the integrator): a CONSERVATIVE HYPOTHESIS. The documented production limit is 20 access calls per
  // commit and this emulator does not count getAfter() against it, so the true production ceiling is unmeasured; 18 keeps clear of it.
  // NOTE what this does and does not show: the emulator counts get() against the 20-access limit (part 1) but, as measured above, not getAfter();
  // so this proves the rules COMMIT for N items, and that the ceiling is not the emulator's. The production limit for getAfter() is NOT measurable here.
  await t('D: BUDGET: PBUY_MAX_ITEMS_PER_SLIP ('+MAXSLIP+') is within what one payment can bill (purchases, credits and their sum), in a batch and in a transaction',async()=>{
    const lim=Math.min(BUDGET['batch purchases'],BUDGET['tx purchases']);
    if(!(Number(MAXSLIP)<=lim))throw new Error('PBUY_MAX_ITEMS_PER_SLIP '+MAXSLIP+' is above the measured ceiling '+lim+' - '+JSON.stringify(BUDGET));
    // items + credits share ONE slip: purchases AND credits together must also fit
    const both=BUDGET['batch purchases+credits (each)']*2;if(!(Number(MAXSLIP)<=both)&&both>0)throw new Error('items+credits ceiling '+both+' is below '+MAXSLIP);});
  await t('D: BUDGET: a payment that bills 10 purchases (the payslip + 10 purchase updates) commits',async()=>{if(!(await probeBudget(10,0,false)))throw new Error('10 purchases did not commit');});
  // A second probe: the SAME rule read for N DIFFERENT payslips in one commit (a payment never does this: it pays ONE payslip). It is here to show
  // whether the emulator's 20-access limit (which part 1 measured for get()) applies to getAfter() as well.
  async function probeDistinct(n){
    await reset();await seed('employees/e1',D_EMP());
    await env.withSecurityRulesDisabled(async c=>{const d=c.firestore(),b=writeBatch(d);
      for(let i=0;i<n;i++){const pid='EP-20261101-D'+String(i).padStart(7,'0'),sid='PSD'+i;
        b.set(doc(d,'payslips',sid),SLIPD(sid,{purchaseIds:[pid],checkedBy:'ammar',checkedNet:30000}));b.set(doc(d,'employee_purchases',pid),dRec(UMAIR,{date:'2026-11-10'}));}
      await b.commit();});
    const ops=[];for(let i=0;i<n;i++){ops.push(op('payslips/PSD'+i,PAIDP()));ops.push(op('employee_purchases/EP-20261101-D'+String(i).padStart(7,'0'),billP('PSD'+i)));}
    try{await payCommit(AFNAN,ops,false);return true;}catch(e){return false;}}
  if(!T_ONLY||T_ONLY.test('D: BUDGET')){const dp=await ceilOf((n,v)=>probeDistinct(n),false);BUDGET['batch distinct payslips']=dp.best;BUDGET['batch distinct payslips first failing']=dp.fail;
    console.log('       RECORDED: '+(dp.fail?'billing onto '+dp.best+' DIFFERENT payslips in one commit works, '+dp.fail+' does not':'the emulator did not refuse billing onto '+dp.best+' DIFFERENT payslips in one commit: it does NOT count getAfter() against the 20-access limit (part 1 showed it does count get()), so the production ceiling cannot be measured here'));}

  /* ── 6h · the app's OWN writers, replayed through the rules ── */
  console.log('6h · what the app\'s own Phase D writers write (js/purchases.js pbuyRecord / pbuyVoid / pbuyErpConfirm / pbuyErpReturn, js/payroll-individual.js save / approve / pay over js/hrm.js), replayed through these rules as the real people');
  const D_FILES=['js/payroll-core.js','js/payroll-individual.js','js/payroll-policy.js','js/purchases-core.js','js/purchases.js'];
  if(!D_FILES.every(f=>fs.existsSync(path.join(REPO,f)))) console.log('  SKIP a Phase D file does not exist in this checkout - the app-built cross-check did not run');
  else {
    const harness=require('./harness.js');const FK=require('./hrm-fake-db.js');const vmx=require('vm');
    const cl=x=>JSON.parse(JSON.stringify(x));
    const DUSERS=[{u:'afnan',name:'Owner One',role:'owner'},{u:'ammar',name:'Owner Two',role:'owner'},{u:'mustafa',name:'Manager One',role:'manager'},{u:'umair',name:'Umair',role:'fulfillment'}];
    const DSESS=u=>({uid:'u-'+u,name:{afnan:'Owner One',ammar:'Owner Two',mustafa:'Manager One',umair:'Umair'}[u],u,role:{afnan:'owner',ammar:'owner',mustafa:'manager',umair:'fulfillment'}[u],email:u+'@groovy.op'});
    // a fresh app over a fake database holding `spec`; its Date is the REAL one (the emulator's request.time is real)
    function dMk(spec,who){
      const db=FK.makeDb(cl(spec),{allow:()=>true});const rt=FK.makeRtdb({},{});
      const colOf=c=>Object.keys(spec).filter(k=>k.indexOf(c+'/')===0&&k.split('/').length===2).map(k=>Object.assign({_id:k.split('/')[1]},cl(spec[k])));
      const globals=Object.assign({},db.api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{console:{log(){},warn(){},error(){},info(){}},
        hrmPolicies:{workingDaysPerMonth:26,payrollStartDate:'2026-10-01'},allEmployees:colOf('employees'),allPayrollRuns:[],allPayslips:colOf('payslips'),allLoans:[],allAdvances:[],allIncrementLogs:[],
        USER_DEFS:DUSERS,monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,_payrollComputed:null,_payslipViewingId:null,hrmS4DataLoaded:true,_loanFilter:'all',_advTab:'all',
        _icon:()=>'',auth:{currentUser:null},confirm:()=>{throw new Error('no native dialog');},prompt:()=>{throw new Error('no native dialog');}});
      const app=harness.loadApp({files:['js/hrm.js'],session:DSESS(who),currentPage:'fulfillment',globals});
      D_FILES.forEach(f=>vmx.runInContext(fs.readFileSync(path.join(REPO,f),'utf8'),app.ctx,{filename:path.basename(f)}));
      return{app,db,F:app.ctx};
    }
    const stOf=db=>{const m={};for(const k of db.docs.keys())m[k]=db.get(k);return m;};
    const dfOf=(a,b)=>{const out=[];
      Object.keys(b).forEach(k=>{if(!(k in a))out.push({op:'set',path:k,data:b[k]});
        else if(JSON.stringify(a[k])!==JSON.stringify(b[k])){const ch={};Object.keys(b[k]).forEach(f=>{if(JSON.stringify(a[k][f])!==JSON.stringify(b[k][f]))ch[f]=b[k][f];});out.push({op:'update',path:k,data:ch});}});
      Object.keys(a).forEach(k=>{if(!(k in b))out.push({op:'delete',path:k});});return out;};
    async function rp(pre,changes,w){
      await reset();for(const k of Object.keys(pre))await seed(k,pre[k]);
      const d=as(w);const b=writeBatch(d);
      // the bell row (hrm_notifications) is written to the default database, never to `hrm`: it is left out when the rules under test are the hrm database's
      changes.filter(c=>!(HRMDB&&/^hrm_notifications\//.test(c.path))).forEach(c=>{const r=doc(d,...c.path.split('/'));if(c.op==='set')b.set(r,c.data);else if(c.op==='update')b.update(r,c.data);else b.delete(r);});
      return b.commit();}
    const ALL=[AFNAN,AMMAR,MUSTAFA,ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'];
    const only=(allowed)=>ALL.filter(w=>!allowed.includes(w));
    const lbl=(l,pr)=>Promise.resolve(pr).then(v=>v,e=>{throw new Error(l+': '+String(e&&e.message||e).split('\n')[0]);});
    const sameSet=(pre,ch,allowed,tag)=>(async()=>{for(const w of allowed)await lbl(tag+' as '+nm(w),assertSucceeds(rp(pre,ch,w)));for(const w of only(allowed))await lbl(tag+' denied '+nm(w),assertFails(rp(pre,ch,w)));})();
    // the second check, written by the APP (pindCheck, as the owner who did not approve), replayed through the rules as that owner; returns the checked state
    const dCheck=async(spec,id)=>{const ap=spec['payslips/'+id]&&spec['payslips/'+id].approvedBy,w=chkOwner({approvedBy:ap});
      const xc=dMk(spec,w.u);const r=await xc.F.pindCheck(id,{});if(!r.ok)throw new Error('check as '+w.u+': '+r.code+' '+(r.message||''));
      const st=stOf(xc.db),ch=dfOf(spec,st);await lbl('check as '+w.u,assertSucceeds(rp(spec,ch,w)));
      if(CHK_ENF){for(const w2 of [AFNAN,AMMAR,MUSTAFA].filter(x=>x!==w))await lbl('the check written as '+w2.u+' is refused',assertFails(rp(spec,ch,w2)));}
      return st;};
    const PRODD=D_PROD();
    const SPEC0=()=>({'employees/e1':{name:'Employee A',username:'emp-a',designation:'Tester',department:'Ops',paygrade:'P2',basicSalary:26000,status:'active',payCycle:'monthly',joinDate:'2025-01-01',
        advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0,k40UserId:''},
      'staff_directory/e1':SDE('e1',D_EMP(),'afnan'),'hrm_discounts/current':MIR('afnan',D_LAD),'shopify_products/1001':PRODD});
    const IDW='EP-20261208-Wrt00001';

    await t('D: app writer pbuyRecord (as Umair, Mustafa and an owner) writes ONE purchase that the rules accept - for the recorder alone, and for nobody else',async()=>{
      for(const who of ['umair','mustafa','afnan']){
        const pre=SPEC0();const x=dMk(pre,who);
        const r=await x.F.pbuyRecord({id:IDW,employeeId:'e1',variantId:'1001',qty:2,date:pktDay(-1),note:'for a gift',expect:{unitPrice:2990,discountPct:15}});
        if(!r.ok)throw new Error('the app refused its own record as '+who+': '+r.code+' '+r.text);
        const ch=dfOf(pre,stOf(x.db));if(ch.length!==1||ch[0].op!=='set'||ch[0].path!=='employee_purchases/'+IDW)throw new Error('unexpected writes '+JSON.stringify(ch.map(c=>c.op+' '+c.path)));
        if(Object.keys(ch[0].data).sort().join()!==PBC.PBUY_CREATE_FIELDS.slice().sort().join())throw new Error('the record has other fields than PBUY_CREATE_FIELDS');
        const W={umair:UMAIR,mustafa:MUSTAFA,afnan:AFNAN}[who];
        await sameSet(pre,ch,[W],'record by '+who);
        // the SAME document sent under another person's login is refused (enteredBy is bound to the caller)
        await lbl('record by '+who+' replayed by afnan\'s twin',assertFails(rp(pre,ch.map(c=>Object.assign({},c,{data:Object.assign({},c.data,{enteredBy:who==='afnan'?'ammar':'afnan'})})),W)));
      }});
    await t('D: app writer pbuyRecord: a record for a FREE grade (100 %) and the fifty-piece cap are accepted by both the app and the rules',async()=>{
      const pre=Object.assign(SPEC0(),{'hrm_discounts/current':MIR('afnan',Object.assign({},D_LAD,{P2:100}))});const x=dMk(pre,'umair');
      const r=await x.F.pbuyRecord({id:IDW,employeeId:'e1',variantId:'1001',qty:50,date:pktDay(0),note:'',expect:{unitPrice:2990,discountPct:100}});if(!r.ok)throw new Error(r.code+' '+r.text);
      const ch=dfOf(pre,stOf(x.db));if(ch[0].data.finalPrice!==0)throw new Error('final '+ch[0].data.finalPrice);await sameSet(pre,ch,[UMAIR],'free record');});
    let postRec=null;
    await t('D: app writer pbuyErpConfirm (Umair, then an owner): the ERP patch is accepted for the person who made it only',async()=>{
      const pre=SPEC0();const x0=dMk(pre,'umair');await x0.F.pbuyRecord({id:IDW,employeeId:'e1',variantId:'1001',qty:1,date:pktDay(0),note:'',expect:{unitPrice:2990,discountPct:15}});
      postRec=stOf(x0.db);
      for(const [who,W] of [['umair',UMAIR],['afnan',AFNAN],['ammar',AMMAR]]){
        const x=dMk(postRec,who);const r=await x.F.pbuyErpConfirm(IDW);if(!r.ok)throw new Error(who+': '+r.code+' '+r.text);
        const ch=dfOf(postRec,stOf(x.db));if(ch.length!==1||Object.keys(ch[0].data).sort().join()!=='erpDoneAt,erpDoneBy,erpStockDone')throw new Error('unexpected '+JSON.stringify(ch));
        await sameSet(postRec,ch,[W],'erp by '+who);}});
    await t('D: app writers pbuyVoid on a recorded purchase and pbuyErpReturn after an ERP deduction: owners void, Umair or an owner puts the stock back',async()=>{
      for(const [who,W] of [['afnan',AFNAN],['ammar',AMMAR]]){
        const x=dMk(postRec,who);const r=await x.F.pbuyVoid(IDW,'entered twice');if(!r.ok)throw new Error(who+': '+r.code+' '+r.text);
        const ch=dfOf(postRec,stOf(x.db));if(ch.length!==1||ch[0].data.creditOpen!==false||ch[0].data.creditAmount!==0)throw new Error('unexpected '+JSON.stringify(ch));
        await sameSet(postRec,ch,[W],'void by '+who);}
      // an ERP-deducted then voided purchase: the stock goes back
      const x1=dMk(postRec,'umair');await x1.F.pbuyErpConfirm(IDW);const done=stOf(x1.db);
      const x2=dMk(done,'afnan');await x2.F.pbuyVoid(IDW,'customer returned it');const voided=stOf(x2.db);
      for(const [who,W] of [['umair',UMAIR],['afnan',AFNAN]]){
        const x=dMk(voided,who);const r=await x.F.pbuyErpReturn(IDW);if(!r.ok)throw new Error(who+': '+r.code+' '+r.text);
        const ch=dfOf(voided,stOf(x.db));await sameSet(voided,ch,[W],'erp return by '+who);}});

    // the payroll leg: an OCTOBER payslip bills a purchase, the purchase is voided after billing, the NOVEMBER payslip applies the credit
    await t('D: app writers, the whole chain (monthly, Oct then Nov): save + approve + pay a payslip that itemises a purchase; void it after billing; save + approve + pay the next slip that applies the credit - every step accepted for owners and Mustafa and refused to everyone else',async()=>{
      const PX='EP-20261020-Chn00001';
      const mkPur=(w)=>Object.assign(dRec(UMAIR,{date:'2026-10-20'}),{createdAt:Date.now()});
      const pre=Object.assign(SPEC0(),{['employee_purchases/'+PX]:mkPur()});
      const PAYERS=[AFNAN,AMMAR,MUSTAFA];
      // October: save (create), approve (update), pay (update + the purchase billed in the same commit)
      const x=dMk(pre,'afnan');
      const s1=await x.F.pindSaveSlip('e1','2026-10-01',{},{cycle:'monthly'});if(!s1.ok)throw new Error('save: '+s1.code+' '+s1.message);
      const st1=stOf(x.db);const ch1=dfOf(pre,st1);
      const slipCh=ch1.find(c=>c.path==='payslips/monthly_2026-10-01_e1');if(!slipCh||slipCh.op!=='set')throw new Error('the save did not create the payslip: '+JSON.stringify(ch1.map(c=>c.op+' '+c.path)));
      const sd=slipCh.data;if(!Array.isArray(sd.purchaseIds)||sd.purchaseIds[0]!==PX||!sd.deductionDetail.purchases||sd.deductionDetail.purchases.itemsTotal!==2541)throw new Error('the payslip lacks the Phase D fields '+JSON.stringify(sd.purchaseIds));
      await sameSet(pre,ch1,PAYERS,'save');
      const a1=await x.F.pindApprove('monthly_2026-10-01_e1',{expectedRev:sd.rev});if(!a1.ok)throw new Error('approve: '+a1.code+' '+a1.message);
      const st2a=stOf(x.db);const ch2=dfOf(st1,st2a);await sameSet(st1,ch2,PAYERS,'approve');const st2=await dCheck(st2a,'monthly_2026-10-01_e1');   // second check (the other owner) before any payment
      for(const who of ['afnan','mustafa']){
        const xp=dMk(st2,who);const p1=await xp.F.pindMarkPaid('monthly_2026-10-01_e1',{paidOn:pktDay(0),handedOverBy:'Cashier One'});if(!p1.ok)throw new Error('pay as '+who+': '+p1.code+' '+p1.message);
        const ch3=dfOf(st2,stOf(xp.db));const bill=ch3.find(c=>c.path==='employee_purchases/'+PX);
        if(!bill||Object.keys(bill.data).sort().join()!=='billedAt,billedOnPayslip,status'||bill.data.status!=='billed')throw new Error('the payment did not bill the purchase with exactly PBUY_BILL_FIELDS: '+JSON.stringify(bill));
        if(!ch3.some(c=>c.path==='payslips/monthly_2026-10-01_e1'&&c.data.status==='paid'))throw new Error('the slip is not paid in the same commit');
        await sameSet(st2,ch3,PAYERS,'pay as '+who);
        // tampering with what the app wrote, one field at a time: each is refused to an owner
        const mutate=(f)=>ch3.map(c=>c===bill?Object.assign({},c,{data:f(Object.assign({},c.data))}):c);
        for(const [label,f] of [['billed onto another slip',d=>{d.billedOnPayslip='monthly_2026-09-01_e1';return d;}],['a stray field',d=>{d.finalPrice=0;return d;}],['billedAt a day old',d=>{d.billedAt=Date.now()-86400000;return d;}],['not billed',d=>{d.status='recorded';return d;}]])
          await lbl('pay tampered ('+label+')',assertFails(rp(st2,mutate(f),AFNAN)));
        // the payment WITHOUT the purchase update (or the purchase update without the payment) is not what the app does; the second is refused
        await lbl('purchase billed without the payslip turning paid',assertFails(rp(st2,ch3.filter(c=>c.path!=='payslips/monthly_2026-10-01_e1'),AFNAN)));
      }
      // pay as afnan to carry the state forward
      const xa=dMk(st2,'afnan');await xa.F.pindMarkPaid('monthly_2026-10-01_e1',{paidOn:pktDay(0),handedOverBy:'Cashier One'});const st3=stOf(xa.db);
      // the owner voids the BILLED purchase: a credit opens
      const xv=dMk(st3,'afnan');const v=await xv.F.pbuyVoid(PX,'customer returned it');if(!v.ok)throw new Error('void: '+v.code+' '+v.text);
      const st4=stOf(xv.db);const chv=dfOf(st3,st4);
      if(chv.length!==1||chv[0].data.creditOpen!==true||chv[0].data.creditAmount!==2541||chv[0].data.voidedFrom!=='billed')throw new Error('void of a billed purchase wrote '+JSON.stringify(chv));
      await sameSet(st3,chv,[AFNAN],'void billed');
      // November: the slip carries the credit (a refund, as nothing is due), approve, pay: the credit is applied in the same commit
      const xn=dMk(st4,'afnan');const s2=await xn.F.pindSaveSlip('e1','2026-11-01',{},{cycle:'monthly'});if(!s2.ok)throw new Error('save Nov: '+s2.code+' '+s2.message);
      const st5=stOf(xn.db);const chn=dfOf(st4,st5);const nslip=st5['payslips/monthly_2026-11-01_e1'];
      if(!nslip||nslip.creditIds[0]!==PX||nslip.purchaseRefund!==2541)throw new Error('the November slip does not carry the credit: '+JSON.stringify([nslip&&nslip.creditIds,nslip&&nslip.purchaseRefund]));
      await sameSet(st4,chn,PAYERS,'save Nov');
      const a2=await xn.F.pindApprove('monthly_2026-11-01_e1',{expectedRev:nslip.rev});if(!a2.ok)throw new Error('approve Nov: '+a2.code+' '+a2.message);
      const st6a=stOf(xn.db);const st6=await dCheck(st6a,'monthly_2026-11-01_e1');
      for(const who of ['mustafa','afnan']){
        const xp=dMk(st6,who);const p2=await xp.F.pindMarkPaid('monthly_2026-11-01_e1',{paidOn:pktDay(0),handedOverBy:'Cashier One'});if(!p2.ok)throw new Error('pay Nov as '+who+': '+p2.code+' '+p2.message);
        const ch6=dfOf(st6,stOf(xp.db));const cr=ch6.find(c=>c.path==='employee_purchases/'+PX);
        if(!cr||Object.keys(cr.data).sort().join()!=='creditAppliedAt,creditOpen,creditSlipId'||cr.data.creditOpen!==false)throw new Error('the payment did not apply the credit with exactly PBUY_CREDIT_FIELDS: '+JSON.stringify(cr));
        await sameSet(st6,ch6,PAYERS,'pay Nov as '+who);
        await lbl('credit applied without the payslip turning paid',assertFails(rp(st6,ch6.filter(c=>c.path!=='payslips/monthly_2026-11-01_e1'),AFNAN)));
        await lbl('credit applied onto another slip',assertFails(rp(st6,ch6.map(c=>c===cr?Object.assign({},c,{data:Object.assign({},c.data,{creditSlipId:'monthly_2026-10-01_e1'})}):c),AFNAN)));
      }});
    await t('D: app writer, two OPEN periods itemising one purchase: the first payment bills it, the second is refused by the app (nothing written) - and a raw second billing is refused by the rules',async()=>{
      const PX='EP-20261020-Two00001';
      const pre=Object.assign(SPEC0(),{['employee_purchases/'+PX]:dRec(UMAIR,{date:'2026-10-20'})});
      const x=dMk(pre,'afnan');const s1=await x.F.pindSaveSlip('e1','2026-10-01',{},{cycle:'monthly'});if(!s1.ok)throw new Error(s1.code);
      // a second slip (November) is saved BEFORE October is paid: both itemise the purchase (date <= each period end)
      const s2=await x.F.pindSaveSlip('e1','2026-11-01',{},{cycle:'monthly'});if(!s2.ok)throw new Error('save Nov: '+s2.code+' '+s2.message);
      const bothRaw=stOf(x.db);const both=await ckState(bothRaw,['payslips/monthly_2026-11-01_e1','payslips/monthly_2026-10-01_e1']);if(!both['payslips/monthly_2026-11-01_e1'].purchaseIds.includes(PX)||!both['payslips/monthly_2026-10-01_e1'].purchaseIds.includes(PX))throw new Error('the two slips do not both list the purchase');
      // raw: bill the purchase onto October (paid in the same commit) and then onto November in a SECOND commit
      const octPaid=Object.assign({},both['payslips/monthly_2026-10-01_e1'],{status:'paid'});
      const second=[{op:'update',path:'payslips/monthly_2026-11-01_e1',data:{status:'paid'}},{op:'update',path:'employee_purchases/'+PX,data:billP('monthly_2026-11-01_e1')}];
      const afterFirst=Object.assign({},both,{'payslips/monthly_2026-10-01_e1':octPaid,['employee_purchases/'+PX]:Object.assign({},both['employee_purchases/'+PX],billP('monthly_2026-10-01_e1'))});
      await lbl('a second billing of an already billed purchase',assertFails(rp(afterFirst,second,AFNAN)));
      await lbl('control: the same commit when the purchase is still recorded',assertSucceeds(rp(both,second,AFNAN)));
    });
  }

  /* ── 6i · the differential against the Phase C rules ── */
  console.log('6i · differential — Phase C (9bc7e78) vs these rules, every persona, every path: ONLY the intended Phase D changes differ');
  let OLDD=null;
  try{OLDD=process.env.PHASED_OLD_RULES_FILE?fs.readFileSync(process.env.PHASED_OLD_RULES_FILE,'utf8'):execSync('git show '+(process.env.PHASED_BASE_REF||'9bc7e78')+':firestore.rules',{cwd:REPO,encoding:'utf8',maxBuffer:1<<26,stdio:['ignore','pipe','ignore']});}catch(e){OLDD=null;}
  if(T_ONLY&&!T_ONLY.test('zero unintended')) console.log('  SKIP (T_ONLY) Phase D differential');
  else if(!OLDD) console.log('  SKIP the Phase C ruleset is unavailable (set PHASED_OLD_RULES_FILE) — the Phase D differential did not run');
  else {
    const envD=await initializeTestEnvironment({projectId:PROJ+'-oldd',firestore:Object.assign({rules:OLDD},hostOpt())});
    const personasD=[AFNAN,AMMAR,MUSTAFA,ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'];
    const ctxD=new Map();
    const dbD=(e,tag,w)=>{const k=tag+'|'+nm(w);if(!ctxD.has(k))ctxD.set(k,w==='anon'?e.unauthenticatedContext().firestore():e.authenticatedContext(w.uid,{email:w.email}).firestore());return ctxD.get(k);};
    // the path list, parsed from the NEW rules (the same parser as tests/rules-emulator-qa.js)
    const src=RULES.replace(/\/\/[^\n]*/g,'');const leavesD=[];{const stack=[];let depth=0;const re=/match\s+(\/(?:[^\s{}]|\{[^}]*\})+)\s*\{|\{|\}|allow\s+([a-z, ]+?)\s*:/g;let m;
      while((m=re.exec(src))){if(m[1]){depth++;stack.push({p:m[1],depth,allow:[]});}else if(m[2]){if(stack.length)m[2].split(',').forEach(k=>stack[stack.length-1].allow.push(k.trim()));}
        else if(m[0]==='{'){depth++;}else{if(stack.length&&stack[stack.length-1].depth===depth){const b=stack.pop();leavesD.push({segs:stack.map(s=>s.p).concat(b.p),allow:b.allow});}depth--;}}}
    const leafPaths=leavesD.map(o=>({full:o.segs.join('').replace('/databases/{database}/documents',''),allow:o.allow})).filter(o=>o.full&&o.allow.length);
    const docP=(l,leaf)=>{const segs=l.full.split('/').filter(Boolean);return segs.map((s,i)=>/^\{/.test(s)?(s.indexOf('=**')>=0?'d1/d2':(i===segs.length-1?leaf:'d1')):s).join('/');};
    const richD=(uid,u)=>({uid,ownerUid:uid,adminUid:uid,authorUid:uid,byUid:uid,byU:u,createdBy:uid,memberUids:[uid],assigneeUids:[uid],sharedWith:[],visibility:'shared',kind:'shared',status:'open',forUser:u,forRole:'owner',title:'t',name:'n',qa:false,date:'2026-10-01',type:'organic'});
    const outD=async fn=>{try{await fn();return 'ok';}catch(e){return 'no';}};
    const seedPath=async(e,l)=>e.withSecurityRulesDisabled(async c=>{const d=c.firestore();const segs=docP(l,'d1').split('/');
      for(let i=2;i<=segs.length;i+=2){try{await setDoc(doc(d,segs.slice(0,i).join('/')),Object.assign(richD('u-afnan','afnan'),{__seed:1}));}catch(e){}}});
    const diffsD=[];let nD=0;
    for(const l of leafPaths){
      // Phase E (Dec 2026) added pay_rates and piece_paid AFTER Phase C's rules; this differential is Phase D's, so those two paths are held by the
      // Phase E differential (part 7g, 'E: zero unintended differences') and left out here rather than reported as an unintended Phase D change.
      if(l.full==='/pay_rates/{id}'||l.full==='/piece_paid/{gpId}')continue;
      const dp=docP(l,'d1'),np=docP(l,'new1'),cp=dp.split('/').slice(0,-1).join('/');
      if(dp.split('/').length%2!==0)continue;
      await seedPath(envD,l);await seedPath(env,l);
      for(const w of personasD){
        const res={};
        for(const [tag,e] of [['old',envD],['new',env]]){
          const db=()=>dbD(e,tag,w);const u=w==='anon'?'anon':w.u;const pl=richD(w==='anon'?'u-x':w.uid,u);const r=[];
          r.push(await outD(()=>getDoc(doc(db(),dp))));r.push(await outD(()=>getDocs(collection(db(),cp))));
          r.push(await outD(()=>setDoc(doc(db(),np),pl)));await e.withSecurityRulesDisabled(async c=>{await deleteDoc(doc(c.firestore(),np));});
          r.push(await outD(()=>updateDoc(doc(db(),dp),{zzz:1})));r.push(await outD(()=>deleteDoc(doc(db(),dp))));
          await e.withSecurityRulesDisabled(async c=>{try{await setDoc(doc(c.firestore(),dp),Object.assign(richD('u-afnan','afnan'),{__seed:1}));}catch(x){}});
          res[tag]=r.join(',');}
        nD+=5;
        const lab=l.full+' as '+nm(w);
        if(l.full==='/employee_purchases/{id}'){
          const rd=['afnan','ammar','mustafa','umair'].includes(w.u)||w===QA;
          const want=rd?'ok,ok,no,no,no':'no,no,no,no,no';
          if(res.old!=='no,no,no,no,no'||res.new!==want)diffsD.push(lab+' (new collection): old['+res.old+'] new['+res.new+'] want old[no,no,no,no,no] new['+want+']');
        } else if((l.full==='/employees/{doc}'||l.full==='/payslips/{doc}')&&w===UMAIR){
          // the ONE intended narrowing: Umair's get and list; create / update / delete answers are untouched
          const o=res.old.split(','),n=res.new.split(',');
          if(o[0]!=='ok'||o[1]!=='ok'||n[0]!=='no'||n[1]!=='no'||o.slice(2).join()!==n.slice(2).join())diffsD.push(lab+' (read narrowed for Umair): old['+res.old+'] new['+res.new+']');
        } else if((l.full==='/employees/{doc}'||l.full==='/payslips/{doc}')&&w!=='anon'&&![AFNAN,AMMAR,MUSTAFA,ARFAT,QA].includes(w)){
          // 17 Dec 2026: a person who is not an owner, a manager or QA may read only their OWN record / slip: never a list, never a get the old rules refused;
          // create / update / delete answers are untouched
          const o=res.old.split(','),n=res.new.split(',');
          if(n[1]!=='no'||(n[0]==='ok'&&o[0]!=='ok')||o.slice(2).join()!==n.slice(2).join())diffsD.push(lab+' (17 Dec read narrowing): old['+res.old+'] new['+res.new+']');
        } else if(l.full==='/staff_directory/{empId}'&&w===MUSTAFA){
          if(res.old!=='no,no,no,no,no'||res.new!=='ok,ok,no,no,no')diffsD.push(lab+' (Mustafa gains the directory read): old['+res.old+'] new['+res.new+'] want old[no,no,no,no,no] new[ok,ok,no,no,no]');
        } else if(laterExpected(l.full,w)){
          const x=laterExpected(l.full,w);
          if(res.old!==x.old||res.new!==x.new)diffsD.push(lab+' (a later intended change, see laterExpected): old['+res.old+'] new['+res.new+'] want old['+x.old+'] new['+x.new+']');
        } else if(res.old!==res.new)diffsD.push(lab+': old['+res.old+'] new['+res.new+']');
      }}
    await t('D: zero unintended differences across '+nD+' (persona × path × operation) cells over '+leafPaths.length+' rule paths: only employee_purchases (new), Umair\'s employees + payslips reads (narrowed), every non-owner / non-manager / non-QA persona\'s employees + payslips reads (narrowed to own, 17 Dec 2026), Mustafa\'s staff_directory read (widened) and the LATER intended changes listed in laterExpected (pos, Gate Pass Publish B, new collections) differ',async()=>{
      if(!leafPaths.some(l=>l.full==='/employee_purchases/{id}'))throw new Error('the parser did not find employee_purchases');
      if(diffsD.length)throw new Error(diffsD.length+' differ: '+diffsD.slice(0,6).join(' ;; '));});
    await t('D: the Phase C rules had no employee_purchases block (default deny to everyone, owners included) and let Umair read employees and payslips',async()=>{
      await envD.clearFirestore();await envD.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'employees/e1'),EMP());await setDoc(doc(c.firestore(),'payslips/s1'),SLIP('s1'));await setDoc(doc(c.firestore(),'employee_purchases/p1'),{a:1});});
      await assertFails(getDoc(doc(dbD(envD,'old2',AFNAN),'employee_purchases','p1')));
      await assertSucceeds(getDoc(doc(dbD(envD,'old2',UMAIR),'employees','e1')));await assertSucceeds(getDoc(doc(dbD(envD,'old2',UMAIR),'payslips','s1')));});
    await envD.cleanup();
  }

  /* ═══ 7 · Phase E (Dec 2026) — pay_rates, piece_paid, the owner-only employee fields, the owner-only piece adjustment ═══
     Every test is named "E: ..." so T_ONLY='^E:' runs only this part (the differential, named "E: zero unintended ...", included). */
  console.log('7 · Phase E — pay_rates (the rate card), piece_paid (the pass locks), employees owner-only piece fields, payslips owner-only pieceAdjustment');
  const E_ALL=[AFNAN,AMMAR,MUSTAFA,ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'];
  const E_OWN=[AFNAN,AMMAR];
  const E_NONOWN=E_ALL.filter(w=>!E_OWN.includes(w));
  const E_READ=[AFNAN,AMMAR,MUSTAFA,QA];                              // pay_rates / piece_paid READ: owners, Mustafa, QA
  const E_NOREAD=E_ALL.filter(w=>!E_READ.includes(w));
  const enm=w=>w==='anon'?'signed-out':w.u;
  const eu=w=>w==='anon'?'afnan':w.u;                                  // the username a hand-built document claims for that caller
  const RATE=(w,over)=>Object.assign({operation:'cutting',articleCode:'',unit:'piece',ratePaisa:250,effectiveFrom:'2026-12-14',createdAt:Date.now(),createdBy:eu(w),
    createdByName:'Owner One',note:'',status:'active'},over||{});
  const RATE_DOC=(over)=>Object.assign({operation:'cutting',articleCode:'GD016',unit:'piece',ratePaisa:250,effectiveFrom:'2026-11-01',createdAt:1790000000000,createdBy:'afnan',
    createdByName:'Owner One',note:'',status:'active'},over||{});
  const VOIDP=(w,over)=>Object.assign({status:'void',voidReason:'entered twice',voidedBy:eu(w),voidedAt:Date.now()},over||{});
  const LOCK=(gp,w,over)=>Object.assign({gpId:gp,slipId:'weekly_2026-12-07_e1',employeeId:'e1',qty:120,paidAt:Date.now(),by:eu(w)},over||{});
  const okOrWhy=(label,pr,ok)=>Promise.resolve(pr).then(v=>{if(!ok)throw new Error(label+': was ACCEPTED');return v;},e=>{if(ok)throw new Error(label+': '+String(e&&e.message||e).split('\n')[0]);});
  const E_FILES=['js/payroll-policy.js','js/hrm.js','js/policy-engine-c.js','js/piece-core.js','js/piece-rates.js'];
  const E_HAVE=E_FILES.every(f=>fs.existsSync(path.join(REPO,f)));

  /* ── 7a · pay_rates ── */
  console.log('7a · pay_rates — create: owners only, one exact shape');
  for(const w of E_OWN)
    await t('E: '+w.u+' creates a generic per-piece rate, an article per-dozen rate, the 1 paisa minimum and the 10,000,000 paisa maximum',async()=>{await reset();const db=as(w);
      await assertSucceeds(setDoc(doc(db,'pay_rates','r1'),RATE(w)));
      await assertSucceeds(setDoc(doc(db,'pay_rates','r2'),RATE(w,{articleCode:'GD016',unit:'dozen',ratePaisa:3000,effectiveFrom:'2026-12-21',note:'new tariff'})));
      await assertSucceeds(setDoc(doc(db,'pay_rates','r3'),RATE(w,{ratePaisa:1})));await assertSucceeds(setDoc(doc(db,'pay_rates','r4'),RATE(w,{ratePaisa:10000000,articleCode:'A-1'})));
      await assertSucceeds(setDoc(doc(db,'pay_rates','r5'),RATE(w,{articleCode:'G'.repeat(20),effectiveFrom:'2026-02-28'})));});
  for(const w of E_NONOWN)
    await t('E: '+enm(w)+' cannot create a rate (even a perfect one in their own name)',async()=>{await reset();await assertFails(setDoc(doc(as(w),'pay_rates','r1'),RATE(w)));});
  const BAD_RATES=[
    ['a float rate (2.5)',{ratePaisa:2.5}],['a rate of 0',{ratePaisa:0}],['a negative rate',{ratePaisa:-5}],['a rate above 10,000,000 paisa',{ratePaisa:10000001}],
    ['a rate as a string',{ratePaisa:'250'}],['a rate as a rupee float field instead (ratePaisa 250.0 is an int; 250.5 is not)',{ratePaisa:250.5}],
    ['an unknown unit',{unit:'kilo'}],['a unit of null',{unit:null}],['an operation other than cutting',{operation:'stitching'}],['an empty operation',{operation:''}],
    ['a lower-case article code',{articleCode:'gd016'}],['a one-character article code',{articleCode:'A'}],['a 21-character article code',{articleCode:'G'.repeat(21)}],
    ['an article code with a slash',{articleCode:'GD/016'}],['an article code with a space',{articleCode:'GD 016'}],['an article code that is a number',{articleCode:16016}],['an article code of null',{articleCode:null}],
    ['a day with a one-digit month',{effectiveFrom:'2026-1-01'}],['a day as text',{effectiveFrom:'next monday'}],['month 13',{effectiveFrom:'2026-13-01'}],['month 00',{effectiveFrom:'2026-00-10'}],
    ['an effective day of 2026-02-30 (not a real day)',{effectiveFrom:'2026-02-30'}],['an effective day of 2026-04-31',{effectiveFrom:'2026-04-31'}],['a day as a number',{effectiveFrom:20261214}],
    ['createdAt six minutes in the past',{createdAt:Date.now()-360000}],['createdAt six minutes in the future',{createdAt:Date.now()+360000}],['createdAt as a string',{createdAt:'2026-12-10'}],['createdAt of 0',{createdAt:0}],['createdAt as a float',{createdAt:Date.now()+0.5}],
    ['createdBy of the other owner',{createdBy:'ammar'}],['createdBy of Mustafa',{createdBy:'mustafa'}],['createdBy empty',{createdBy:''}],
    ['a created name over 60 characters',{createdByName:'x'.repeat(61)}],['a created name that is a number',{createdByName:7}],['a note over 200 characters',{note:'n'.repeat(201)}],['a note that is null',{note:null}],
    ['status void on create',{status:'void'}],['status missing value',{status:''}],['an extra key (voidReason)',{voidReason:'x'}],['an extra key (anything)',{zzz:1}],['an extra key (id)',{id:'r1'}]];
  await t('E: control: the unmutated document is accepted for an owner (so every refusal below is the ONE bad field)',async()=>{await reset();await assertSucceeds(setDoc(doc(as(AFNAN),'pay_rates','r1'),RATE(AFNAN)));});
  for(const [label,over] of BAD_RATES)
    await t('E: pay_rates create refused: '+label,async()=>{await reset();await assertFails(setDoc(doc(as(AFNAN),'pay_rates','r1'),RATE(AFNAN,over)));});
  for(const k of ['operation','articleCode','unit','ratePaisa','effectiveFrom','createdAt','createdBy','createdByName','note','status'])
    await t('E: pay_rates create refused without the key '+k+' (all ten are required)',async()=>{await reset();const d=RATE(AFNAN);delete d[k];await assertFails(setDoc(doc(as(AFNAN),'pay_rates','r1'),d));});
  await t('E: a rate can be created inside a batch and a transaction too (the app\'s own add is a plain setDoc; both paths must pass)',async()=>{await reset();
    const db=as(AFNAN),b=writeBatch(db);b.set(doc(db,'pay_rates','b1'),RATE(AFNAN));await assertSucceeds(b.commit());
    await assertSucceeds(runTransaction(db,async tx=>{tx.set(doc(db,'pay_rates','t1'),RATE(AFNAN,{articleCode:'GD017'}));}));});

  console.log('7a · pay_rates — update is the VOID transition only; delete never');
  const seedRate=(over)=>seed('pay_rates/r1',RATE_DOC(over));
  for(const w of E_OWN)
    await t('E: '+w.u+' voids an active rate (status, reason, voidedBy = self, voidedAt) with exactly the four fields the app sends',async()=>{await reset();await seedRate();
      await assertSucceeds(updateDoc(doc(as(w),'pay_rates','r1'),VOIDP(w)));
      await reset();await seedRate();const db=as(w);await assertSucceeds(runTransaction(db,async tx=>{const s=await tx.get(doc(db,'pay_rates','r1'));if(s.data().status!=='active')throw new Error('no');tx.update(doc(db,'pay_rates','r1'),VOIDP(w));}));});
  for(const w of E_NONOWN)
    await t('E: '+enm(w)+' cannot void a rate',async()=>{await reset();await seedRate();await assertFails(updateDoc(doc(as(w),'pay_rates','r1'),VOIDP(w)));});
  const BAD_VOIDS=[
    ['no reason',{voidReason:''}],['a reason over 300 characters',{voidReason:'r'.repeat(301)}],['a reason that is a number',{voidReason:5}],['voidedBy another person',{voidedBy:'ammar'}],['voidedBy empty',{voidedBy:''}],
    ['voidedAt a day old',{voidedAt:Date.now()-86400000}],['voidedAt in the future',{voidedAt:Date.now()+86400000}],['voidedAt a string',{voidedAt:'now'}],
    ['status something else (paused)',{status:'paused'}],['status back to active',{status:'active'}],
    ['the rate edited at the same time (ratePaisa)',{ratePaisa:99999}],['the effective day moved',{effectiveFrom:'2026-12-01'}],['createdBy rewritten',{createdBy:'ammar'}],
    ['the article changed',{articleCode:'GD017'}],['the unit changed',{unit:'dozen'}],['the note rewritten',{note:'edited'}],['an extra field',{zzz:1}]];
  await t('E: control: the plain void patch is accepted (so every refusal below is the ONE bad field)',async()=>{await reset();await seedRate();await assertSucceeds(updateDoc(doc(as(AFNAN),'pay_rates','r1'),VOIDP(AFNAN)));});
  for(const [label,over] of BAD_VOIDS)
    await t('E: pay_rates void refused: '+label,async()=>{await reset();await seedRate();await assertFails(updateDoc(doc(as(AFNAN),'pay_rates','r1'),VOIDP(AFNAN,over)));});
  for(const k of ['voidReason','voidedBy','voidedAt'])
    await t('E: pay_rates void refused without '+k+' (all four fields move together)',async()=>{await reset();await seedRate();const p=VOIDP(AFNAN);delete p[k];await assertFails(updateDoc(doc(as(AFNAN),'pay_rates','r1'),p));});
  await t('E: a rate is never edited in place: ratePaisa, unit, article, effective day, note, status text - each refused to an owner when the rate stays active',async()=>{await reset();await seedRate();const db=as(AFNAN);
    for(const p of [{ratePaisa:300},{unit:'dozen'},{articleCode:''},{effectiveFrom:'2026-12-30'},{note:'x'},{createdBy:'ammar'},{createdAt:Date.now()},{status:'active'},{voidReason:'x'}])await assertFails(updateDoc(doc(db,'pay_rates','r1'),p));});
  await t('E: an already void rate cannot be voided again, edited, or un-voided',async()=>{await reset();await seedRate({status:'void',voidReason:'old',voidedBy:'afnan',voidedAt:1790000100000});const db=as(AFNAN);
    await assertFails(updateDoc(doc(db,'pay_rates','r1'),VOIDP(AFNAN)));await assertFails(updateDoc(doc(db,'pay_rates','r1'),{status:'active'}));await assertFails(updateDoc(doc(db,'pay_rates','r1'),{voidReason:'changed'}));});
  for(const w of E_ALL)
    await t('E: '+enm(w)+' cannot delete a rate (nobody can: a wrong rate is voided, never removed)',async()=>{await reset();await seedRate();await assertFails(deleteDoc(doc(as(w),'pay_rates','r1')));});

  console.log('7a · pay_rates — reads');
  for(const w of E_READ)
    await t('E: '+enm(w)+' reads a rate (get) and lists the rate card',async()=>{await reset();await seedRate();await assertSucceeds(getDoc(doc(as(w),'pay_rates','r1')));await assertSucceeds(getDocs(collection(as(w),'pay_rates')));});
  for(const w of E_NOREAD)
    await t('E: '+enm(w)+' cannot read a rate or list the card (Arfat, Umair and the floor are not payroll people)',async()=>{await reset();await seedRate();await assertFails(getDoc(doc(as(w),'pay_rates','r1')));await assertFails(getDocs(collection(as(w),'pay_rates')));});

  /* ── 7b · piece_paid ── */
  console.log('7b · piece_paid — the pass locks: owners and Mustafa create once, in one shape; never changed, never deleted');
  for(const w of [AFNAN,AMMAR,MUSTAFA])
    await t('E: '+w.u+' creates a lock (the six keys, gpId = the document id, in their own name)',async()=>{await reset();await assertSucceeds(setDoc(doc(as(w),'piece_paid','GP-101'),LOCK('GP-101',w)));
      await assertSucceeds(setDoc(doc(as(w),'piece_paid','GP-102'),LOCK('GP-102',w,{qty:0})));});
  for(const w of [ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])
    await t('E: '+enm(w)+' cannot create a lock (even a perfect one)',async()=>{await reset();await assertFails(setDoc(doc(as(w),'piece_paid','GP-101'),LOCK('GP-101',w)));});
  await t('E: control: the unmutated lock is accepted for Mustafa',async()=>{await reset();await assertSucceeds(setDoc(doc(as(MUSTAFA),'piece_paid','GP-101'),LOCK('GP-101',MUSTAFA)));});
  const BAD_LOCKS=[
    ['an extra key',{zzz:1}],['gpId different from the document id',{gpId:'GP-999'}],['gpId a number',{gpId:101}],['a float quantity',{qty:120.5}],['a negative quantity',{qty:-1}],['a quantity as a string',{qty:'120'}],
    ['a quantity of 1,000,001',{qty:1000001}],['paidAt six minutes old',{paidAt:Date.now()-360000}],['paidAt in the future',{paidAt:Date.now()+360000}],['paidAt a string',{paidAt:'today'}],
    ['by = the other owner',{by:'ammar'}],['by empty',{by:''}],['an empty slipId',{slipId:''}],['a slipId that is a number',{slipId:7}],['a slipId over 200 characters',{slipId:'s'.repeat(201)}],
    ['an empty employeeId',{employeeId:''}],['an employeeId that is null',{employeeId:null}]];
  for(const [label,over] of BAD_LOCKS)
    await t('E: piece_paid create refused: '+label,async()=>{await reset();await assertFails(setDoc(doc(as(MUSTAFA),'piece_paid','GP-101'),LOCK('GP-101',MUSTAFA,over)));});
  for(const k of ['gpId','slipId','employeeId','qty','paidAt','by'])
    await t('E: piece_paid create refused without the key '+k+' (all six are required)',async()=>{await reset();const d=LOCK('GP-101',MUSTAFA);delete d[k];await assertFails(setDoc(doc(as(MUSTAFA),'piece_paid','GP-101'),d));});
  const seedLock=(gp,w)=>seed('piece_paid/'+gp,LOCK(gp,w||AFNAN,{paidAt:1790000300000}));
  for(const w of [AFNAN,MUSTAFA])
    await t('E: '+w.u+' cannot create a SECOND lock for the same pass: it is an update of an existing document (plain set, and inside a transaction)',async()=>{await reset();await seedLock('GP-101');const db=as(w);
      await assertFails(setDoc(doc(db,'piece_paid','GP-101'),LOCK('GP-101',w,{slipId:'weekly_2026-12-14_e1'})));
      await assertFails(runTransaction(db,async tx=>{const s=await tx.get(doc(db,'piece_paid','GP-101'));if(s.exists())tx.set(doc(db,'piece_paid','GP-101'),LOCK('GP-101',w));else throw new Error('missing');}));
      const live=await read('piece_paid/GP-101');if(live.slipId!=='weekly_2026-12-07_e1')throw new Error('the lock was changed');});
  for(const w of E_ALL)
    await t('E: '+enm(w)+' cannot update or delete a lock (raw update of qty, slipId, by; raw delete)',async()=>{await reset();await seedLock('GP-101');const db=as(w);
      await assertFails(updateDoc(doc(db,'piece_paid','GP-101'),{qty:1}));await assertFails(updateDoc(doc(db,'piece_paid','GP-101'),{slipId:'x'}));await assertFails(updateDoc(doc(db,'piece_paid','GP-101'),{zzz:1}));
      await assertFails(deleteDoc(doc(db,'piece_paid','GP-101')));});
  for(const w of E_READ)
    await t('E: '+enm(w)+' reads a lock and lists the locks',async()=>{await reset();await seedLock('GP-101');await assertSucceeds(getDoc(doc(as(w),'piece_paid','GP-101')));await assertSucceeds(getDocs(collection(as(w),'piece_paid')));});
  for(const w of E_NOREAD)
    await t('E: '+enm(w)+' cannot read or list the locks',async()=>{await reset();await seedLock('GP-101');await assertFails(getDoc(doc(as(w),'piece_paid','GP-101')));await assertFails(getDocs(collection(as(w),'piece_paid')));});

  /* ── 7c · employees: the owner-only piece fields ── */
  console.log('7c · employees — cutMasterAlias and the reference income fields are an owner\'s; every other employee write is unchanged');
  const E_OKEYS=['cutMasterAlias','referenceIncome','referenceIncomeBasis','referenceIncomeWeeks','referenceIncomeFromSlips','referenceIncomeSetAt','referenceIncomeSetBy','referenceIncomeNote'];
  const E_OVAL={cutMasterAlias:'Master B',referenceIncome:52000,referenceIncomeBasis:'auto8',referenceIncomeWeeks:8,referenceIncomeFromSlips:['s1','s2'],referenceIncomeSetAt:1790000000000,referenceIncomeSetBy:'afnan',referenceIncomeNote:'typed'};
  const PEMP=(over)=>EMP(Object.assign({payType:'piece',payCycle:'weekly'},over||{}));
  for(const w of E_OWN){
    await t('E: '+w.u+' sets the cutting master name and the reference income (update), and creates a piece person with them',async()=>{await reset();await seed('employees/e1',PEMP());const db=as(w);
      await assertSucceeds(updateDoc(doc(db,'employees','e1'),Object.assign({},E_OVAL)));
      await assertSucceeds(setDoc(doc(db,'employees','e2'),PEMP(Object.assign({},E_OVAL))));});
    for(const k of E_OKEYS)
      await t('E: '+w.u+' may change '+k+' alone',async()=>{await reset();await seed('employees/e1',PEMP());await assertSucceeds(updateDoc(doc(as(w),'employees','e1'),{[k]:E_OVAL[k]}));});
  }
  for(const w of MANAGERS){
    for(const k of E_OKEYS)
      await t('E: '+w.u+' cannot ADD '+k+' to an employee (update)',async()=>{await reset();await seed('employees/e1',PEMP());await assertFails(updateDoc(doc(as(w),'employees','e1'),{[k]:E_OVAL[k]}));});
    for(const k of E_OKEYS)
      await t('E: '+w.u+' cannot CHANGE '+k+' on a person who has it',async()=>{await reset();await seed('employees/e1',PEMP(Object.assign({},E_OVAL)));
        await assertFails(updateDoc(doc(as(w),'employees','e1'),{[k]:typeof E_OVAL[k]==='number'?E_OVAL[k]+1:(Array.isArray(E_OVAL[k])?['zz']:E_OVAL[k]+'x')}));});
    await t('E: '+w.u+' cannot REMOVE the name or the reference income (a whole-document rewrite without the keys; deleteField)',async()=>{await reset();await seed('employees/e1',PEMP(Object.assign({},E_OVAL)));const db=as(w);
      await assertFails(setDoc(doc(db,'employees','e1'),PEMP()));
      const {deleteField}=dep('firebase/firestore');await assertFails(updateDoc(doc(db,'employees','e1'),{cutMasterAlias:deleteField()}));await assertFails(updateDoc(doc(db,'employees','e1'),{referenceIncome:deleteField(),referenceIncomeBasis:deleteField()}));});
    await t('E: '+w.u+' still edits any OTHER field of a person who has the name and income (the app\'s own save leaves them out; a write that re-sends them UNCHANGED passes too)',async()=>{await reset();await seed('employees/e1',PEMP(Object.assign({},E_OVAL)));const db=as(w);
      await assertSucceeds(updateDoc(doc(db,'employees','e1'),{designation:'Cutter',basicSalary:0,payCycle:'weekly',advanceBalance:1000,updatedAt:1790000500000}));
      await assertSucceeds(updateDoc(doc(db,'employees','e1'),{designation:'Cutter 2',cutMasterAlias:'Master B',referenceIncome:52000,referenceIncomeFromSlips:['s1','s2']}));
      await assertSucceeds(setDoc(doc(db,'employees','e1'),PEMP(Object.assign({},E_OVAL,{designation:'Cutter 3'}))));});
    await t('E: '+w.u+' still writes the Phase C grade fields (paygrade, paygradeBasis, paygradeFrom/SetAt/SetBy) and deactivates: they are NOT owner-only',async()=>{await reset();await seed('employees/e1',PEMP(Object.assign({},E_OVAL)));
      await assertSucceeds(updateDoc(doc(as(w),'employees','e1'),{paygrade:'P3',paygradeBasis:'reference',paygradeFrom:'P2',paygradeSetAt:1790000500000,paygradeSetBy:w.u,status:'inactive'}));});
    await t('E: '+w.u+' creates an employee WITHOUT the owner-only keys (the app\'s manager save) but not with any of the eight',async()=>{await reset();const db=as(w);
      await assertSucceeds(setDoc(doc(db,'employees','n1'),PEMP({name:'Employee N'})));
      for(const k of E_OKEYS)await assertFails(setDoc(doc(db,'employees','n2'),PEMP({name:'Employee N',[k]:E_OVAL[k]})));
      await assertFails(setDoc(doc(db,'employees','n3'),PEMP({name:'Employee N',cutMasterAlias:''})));});
    await t('E: '+w.u+' cannot clear the name to an empty string either (a changed value is a changed value)',async()=>{await reset();await seed('employees/e1',PEMP({cutMasterAlias:'Master B'}));await assertFails(updateDoc(doc(as(w),'employees','e1'),{cutMasterAlias:''}));});
  }
  await t('E: the other writers of an employee are unchanged for owners and managers (Phase A delete, deactivate, balances at mark paid)',async()=>{await reset();await seed('employees/e1',PEMP(Object.assign({},E_OVAL)));
    await assertSucceeds(updateDoc(doc(as(MUSTAFA),'employees','e1'),{advanceBalance:100,loanBalance:50,updatedAt:1790000600000}));
    await assertFails(deleteDoc(doc(as(MUSTAFA),'employees','e1')));await assertSucceeds(deleteDoc(doc(as(AFNAN),'employees','e1')));});
  for(const w of [UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])
    await t('E: '+enm(w)+' still cannot write an employee at all (no new way in)',async()=>{await reset();await seed('employees/e1',PEMP());await assertFails(updateDoc(doc(as(w),'employees','e1'),{cutMasterAlias:'Master B'}));await assertFails(updateDoc(doc(as(w),'employees','e1'),{designation:'x'}));await assertFails(setDoc(doc(as(w),'employees','n9'),PEMP()));});
  await t('E: employees reads: Umair refused (Phase D), owners / managers / QA read, Uzaib and Raees do not (17 Dec 2026)',async()=>{await reset();await seed('employees/e1',PEMP());
    await assertFails(getDoc(doc(as(UMAIR),'employees','e1')));for(const w of [AFNAN,MUSTAFA,ARFAT,QA])await assertSucceeds(getDoc(doc(as(w),'employees','e1')));
    for(const w of [UZAIB,RAEES])await assertFails(getDoc(doc(as(w),'employees','e1')));});   // 17 Dec 2026: the read is narrowed (own record only); tests/rules-emulator-employees.js

  /* ── 7d · payslips: the owner-only piece adjustment ── */
  console.log('7d · payslips — pieceAdjustment is an owner\'s; Mustafa saves, recalculates and pays a piece slip with the adjustment left as it is');
  const ADJ=(over)=>Object.assign({amount:-1500,reason:'two rejected pieces',by:'afnan',byName:'Owner One',at:1790000400000},over||{});
  const PSLIP=(id,over)=>SLIP(id,Object.assign({cycle:'weekly',periodStart:'2026-12-07',periodEnd:'2026-12-13',payType:'piece',pieceGross:30000,piecePassIds:['GP-101','GP-102'],grossSalary:30000,netPayable:30000},over||{}));
  for(const w of E_OWN)
    await t('E: '+w.u+' creates a piece slip WITH an adjustment, then adds, changes and removes it on a draft',async()=>{await reset();const db=as(w);
      await assertSucceeds(setDoc(doc(db,'payslips','w1'),PSLIP('w1',{pieceAdjustment:ADJ(),grossSalary:28500})));
      await assertSucceeds(updateDoc(doc(db,'payslips','w1'),{pieceAdjustment:ADJ({amount:-2000})}));
      await assertSucceeds(updateDoc(doc(db,'payslips','w1'),{pieceAdjustment:null,grossSalary:30000}));
      await assertSucceeds(updateDoc(doc(db,'payslips','w1'),{pieceAdjustment:ADJ({amount:500,reason:'a bonus'})}));});
  await t('E: Mustafa creates a piece slip WITHOUT an adjustment (and with an explicit null), not with one',async()=>{await reset();const db=as(MUSTAFA);
    await assertSucceeds(setDoc(doc(db,'payslips','w1'),PSLIP('w1')));await assertSucceeds(setDoc(doc(db,'payslips','w2'),PSLIP('w2',{pieceAdjustment:null})));
    await assertFails(setDoc(doc(db,'payslips','w3'),PSLIP('w3',{pieceAdjustment:ADJ()})));await assertFails(setDoc(doc(db,'payslips','w4'),PSLIP('w4',{pieceAdjustment:{amount:0,reason:'',by:'mustafa'}})));});
  await t('E: Mustafa cannot ADD an adjustment to a piece slip that has none, nor CHANGE or REMOVE the owner\'s (every field of it)',async()=>{await reset();await seed('payslips/w1',PSLIP('w1'));await seed('payslips/w2',PSLIP('w2',{pieceAdjustment:ADJ(),grossSalary:28500}));const db=as(MUSTAFA);
    await assertFails(updateDoc(doc(db,'payslips','w1'),{pieceAdjustment:ADJ()}));await assertFails(updateDoc(doc(db,'payslips','w1'),{pieceAdjustment:ADJ({by:'mustafa',byName:'Manager One'})}));
    for(const o of [{amount:-1},{amount:0},{reason:'rewritten'},{by:'mustafa'},{byName:'x'},{at:1}])await assertFails(updateDoc(doc(db,'payslips','w2'),{pieceAdjustment:ADJ(o)}));
    await assertFails(updateDoc(doc(db,'payslips','w2'),{pieceAdjustment:null}));
    const {deleteField}=dep('firebase/firestore');await assertFails(updateDoc(doc(db,'payslips','w2'),{pieceAdjustment:deleteField()}));
    await assertFails(setDoc(doc(db,'payslips','w2'),PSLIP('w2',{grossSalary:28500})));                 // a whole rewrite that drops it
    await assertFails(updateDoc(doc(db,'payslips','w2'),{'pieceAdjustment.amount':99999}));});          // a dotted-path edit of one field
  await t('E: Mustafa saves, recalculates, approves and pays a piece slip whose adjustment is left exactly as it was (draft -> approved -> paid; set whole; transaction)',async()=>{await reset();await seed('payslips/w2',PSLIP('w2',{pieceAdjustment:ADJ(),grossSalary:28500}));const db=as(MUSTAFA);
    await assertSucceeds(updateDoc(doc(db,'payslips','w2'),{pieceGross:31000,grossSalary:29500,piecePassIds:['GP-101','GP-102','GP-103'],rev:2}));
    await assertSucceeds(setDoc(doc(db,'payslips','w2'),PSLIP('w2',{pieceAdjustment:ADJ(),pieceGross:32000,grossSalary:30500,status:'approved'})));          // re-sent equal
    await assertSucceeds(setDoc(doc(db,'payslips','w2'),PSLIP('w2',{pieceAdjustment:{at:1790000400000,byName:'Owner One',by:'afnan',reason:'two rejected pieces',amount:-1500},status:'approved',rev:3})));  // key order is not a change
    await chk('payslips/w2');await assertSucceeds(runTransaction(db,async tx=>{const s=await tx.get(doc(db,'payslips','w2'));if(s.data().status==='paid')throw new Error('no');tx.update(doc(db,'payslips','w2'),PAID({paidBy:'MUSTAFA'}));}));
    const live=await read('payslips/w2');if(live.status!=='paid'||live.pieceAdjustment.amount!==-1500)throw new Error('unexpected '+JSON.stringify(live));});
  await t('E: a non-piece slip is untouched by the rule: Mustafa and owners save, approve and pay exactly as before (no pieceAdjustment key at all)',async()=>{await reset();await seed('payslips/f1',SLIP('f1'));
    await assertSucceeds(updateDoc(doc(as(MUSTAFA),'payslips','f1'),{status:'approved',rev:2}));await chk('payslips/f1');await assertSucceeds(updateDoc(doc(as(AFNAN),'payslips','f1'),PAID()));await assertSucceeds(setDoc(doc(as(MUSTAFA),'payslips','f2'),SLIP('f2')));});
  await t('E: a PAID piece slip is frozen for everyone, the owner\'s adjustment included (Phase B), and an external slip carries no adjustment change',async()=>{await reset();await seed('payslips/w3',PSLIP('w3',{status:'paid',pieceAdjustment:ADJ()}));
    for(const w of [AFNAN,AMMAR,MUSTAFA])await assertFails(updateDoc(doc(as(w),'payslips','w3'),{pieceAdjustment:ADJ({amount:-1})}));
    await assertSucceeds(setDoc(doc(as(AFNAN),'payslips','x1'),EXT('x1','afnan')));});
  for(const w of [ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])
    await t('E: '+enm(w)+' still cannot create or update a payslip, adjustment or not',async()=>{await reset();await seed('payslips/w1',PSLIP('w1'));
      await assertFails(updateDoc(doc(as(w),'payslips','w1'),{pieceAdjustment:ADJ()}));await assertFails(updateDoc(doc(as(w),'payslips','w1'),{note:'x'}));await assertFails(setDoc(doc(as(w),'payslips','w9'),PSLIP('w9')));});
  await t('E: payslips reads: Umair refused, owners / managers / QA read, Uzaib and Raees do not (17 Dec 2026)',async()=>{await reset();await seed('payslips/w1',PSLIP('w1',{pieceAdjustment:ADJ()}));
    await assertFails(getDoc(doc(as(UMAIR),'payslips','w1')));for(const w of [AFNAN,MUSTAFA,ARFAT,QA])await assertSucceeds(getDoc(doc(as(w),'payslips','w1')));
    for(const w of [UZAIB,RAEES])await assertFails(getDoc(doc(as(w),'payslips','w1')));});   // 17 Dec 2026: the read is narrowed (own slip only)

  /* ── 7e · the mark-paid commit of a piece slip (the shape plan section 6.2 gives E3; E3's own writer is replayed below when it exists) ── */
  console.log('7e · the paid commit: the slip turns paid and one lock per pass is created, in ONE commit (assumed E3 shape, plan 6.2)');
  const passIds=n=>Array.from({length:n},(_,i)=>'GP-'+String(200+i).padStart(3,'0'));
  async function paidCommit(w,n,viaTx,o){
    o=o||{};const db=as(w),ids=passIds(n),slip='weekly_2026-12-07_e1';
    const ops=(b)=>{b(doc(db,'payslips',slip),PAID({paidBy:w.name||'x'}),'update');ids.forEach(g=>b(doc(db,'piece_paid',g),LOCK(g,w,{slipId:slip,paidAt:Date.now()}),'set'));};
    if(!viaTx){const b=writeBatch(db);ops((r,d,k)=>k==='update'?b.update(r,d):b.set(r,d));return b.commit();}
    return runTransaction(db,async tx=>{await tx.get(doc(db,'payslips',slip));for(const g of ids)await tx.get(doc(db,'piece_paid',g));ops((r,d,k)=>k==='update'?tx.update(r,d):tx.set(r,d));});
  }
  const seedPaidWorld=async(n,extra)=>{await reset();await seed('employees/e1',PEMP());await seed('payslips/weekly_2026-12-07_e1',PSLIP('weekly_2026-12-07_e1',{id:'weekly_2026-12-07_e1',status:'approved',piecePassIds:passIds(n),rev:2}));
    for(const [p,d] of Object.entries(extra||{}))await seed(p,d);await chk('payslips/weekly_2026-12-07_e1');};
  for(const w of [AFNAN,AMMAR,MUSTAFA])
    for(const viaTx of [false,true])
      await t('E: '+w.u+' pays a piece slip with 12 passes and creates the 12 locks in one '+(viaTx?'transaction':'batch'),async()=>{await seedPaidWorld(12);await assertSucceeds(paidCommit(w,12,viaTx));
        const s=await read('payslips/weekly_2026-12-07_e1');if(s.status!=='paid')throw new Error('the slip is not paid');const l=await read('piece_paid/GP-211');if(!l||l.slipId!=='weekly_2026-12-07_e1')throw new Error('no lock');});
  for(const w of [ARFAT,UMAIR,UZAIB,RAEES,WORKER,QA,'anon'])
    await t('E: '+enm(w)+' cannot make the paid commit',async()=>{await seedPaidWorld(3);await assertFails(paidCommit(w,3,false));});
  for(const viaTx of [false,true])
    await t('E: ATOMIC ('+(viaTx?'transaction':'batch')+'): one pass already locked refuses the WHOLE commit - the slip stays approved and no other lock is written',async()=>{
      await seedPaidWorld(5,{'piece_paid/GP-202':LOCK('GP-202',AFNAN,{slipId:'weekly_2026-11-30_e1',paidAt:1790000300000})});
      await assertFails(paidCommit(MUSTAFA,5,viaTx));
      const s=await read('payslips/weekly_2026-12-07_e1');if(s.status!=='approved')throw new Error('the slip moved to '+s.status);
      for(const g of passIds(5)){const l=await read('piece_paid/'+g);if(g==='GP-202'?l.slipId!=='weekly_2026-11-30_e1':l!==null)throw new Error('lock state changed for '+g);}});
  await t('E: ATOMIC: a lock with the wrong shape in the commit (a foreign "by") refuses the whole commit, the slip stays approved',async()=>{await seedPaidWorld(3);const db=as(MUSTAFA),b=writeBatch(db);
    b.update(doc(db,'payslips','weekly_2026-12-07_e1'),PAID({paidBy:'MUSTAFA'}));passIds(3).forEach((g,i)=>b.set(doc(db,'piece_paid',g),LOCK(g,MUSTAFA,i===1?{by:'afnan',slipId:'weekly_2026-12-07_e1'}:{slipId:'weekly_2026-12-07_e1'})));
    await assertFails(b.commit());const s=await read('payslips/weekly_2026-12-07_e1');if(s.status!=='approved')throw new Error('moved');});
  await t('E: RECORDED LIMIT (not a feature): the rules do NOT tie a lock to the payslip - a lock can be created on its own, with no slip turning paid. The integrity of "paid at most once" is the mark-paid transaction\'s (it reads every lock and refuses), see the rules comment',async()=>{
    await reset();await assertSucceeds(setDoc(doc(as(MUSTAFA),'piece_paid','GP-777'),LOCK('GP-777',MUSTAFA,{slipId:'no-such-slip'})));
    console.log('       recorded: a payroll person can raw-create a lock for a pass that no payslip lists; it is visible ("already paid by <slip>") and only owners and Mustafa can');});
  console.log('7e · access budget — the new rules read NO document (no get(), no getAfter()), so a piece slip with N passes adds nothing to the 20-access budget');
  const EBUD={};
  if(!T_ONLY||T_ONLY.test('E: BUDGET')){
    const SZ=[1,10,19,20,21,30,60,100,200,300,450];
    const probe=async(n,viaTx)=>{try{await seedPaidWorld(n);await paidCommit(MUSTAFA,n,viaTx);return true;}catch(e){return false;}};
    const ceil=async(viaTx)=>{let best=0,fail=null;for(const k of SZ){if(await probe(k,viaTx))best=k;else{fail=k;break;}}return{best,fail};};
    const b=await ceil(false),x=await ceil(true);EBUD['batch: passes per paid commit']=b.best;EBUD['batch first failing']=b.fail;EBUD['tx: passes per paid commit']=x.best;EBUD['tx first failing']=x.fail;
    console.log('       measured (the EMULATOR only; it does not count getAfter(), and these rules use none): '+JSON.stringify(EBUD));
    await t('E: BUDGET: a paid commit of 21 and 60 passes (slip + that many locks) commits in the emulator in a batch and in a transaction - the 20-access limit does not apply because the Phase E rules access no document',async()=>{
      for(const n of [21,60])for(const v of [false,true])if(!(await probe(n,v)))throw new Error(n+' passes did not commit (viaTx='+v+')');});
    await t('E: BUDGET: the ceiling is the WRITE limit, not the access limit: the emulator commits more than 20 locks and its first failing size is above 60 ('+JSON.stringify(EBUD)+')',async()=>{
      if(!(b.best>=60&&x.best>=60))throw new Error('ceiling below 60: '+JSON.stringify(EBUD));});
  }

  /* ── 7f · the app's OWN Phase E writers replayed through these rules as the real people ── */
  console.log('7f · what the app\'s own Phase E writers write (js/piece-rates.js ppieceRateAdd / ppieceRateVoid / ppieceReferenceApply, hrmSaveEmployee with the profile hook), replayed through these rules as the real people');
  if(!E_HAVE) console.log('  SKIP a Phase E file does not exist in this checkout - the app-built cross-check did not run');
  else {
    const harnessE=require('./harness.js');const FKE=require('./hrm-fake-db.js');
    const cle=x=>JSON.parse(JSON.stringify(x));
    const PGRADES={P1:{label:'P1',salaryMin:0,salaryMax:35000,incrementPercent:8,active:false},P2:{label:'P2',salaryMin:35001,salaryMax:50000,incrementPercent:10,active:false},
      P3:{label:'P3',salaryMin:50001,salaryMax:70000,incrementPercent:12,active:false},P4:{label:'P4',salaryMin:70001,salaryMax:100000,incrementPercent:15,active:false},P5:{label:'P5',salaryMin:100001,salaryMax:999999,incrementPercent:20,active:false}};
    const POLE={workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',lateGraceMinutes:30,lateCountBeforeAbsent:3,payrollStartDate:'2026-11-01',attendanceCountsFrom:'',payDayMonthly:5,
      payDayFortnightlyFirst:15,payDayFortnightlySecond:5,payDayWeeklyWeekday:2,autoIncrementActive:false,lateCutoffActive:true,paygrades:PGRADES,lastUpdatedBy:'seed',lastUpdatedAt:1};
    const SESS={afnan:{uid:'u-afnan',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'},ammar:{uid:'u-ammar',name:'Owner Two',u:'ammar',role:'owner',email:'ammar@groovy.op'},
      mustafa:{uid:'u-mustafa',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'},arfat:{uid:'u-arfat',name:'Manager Two',u:'arfat',role:'manager',email:'arfat@groovy.op'}};
    const WH={afnan:AFNAN,ammar:AMMAR,mustafa:MUSTAFA,arfat:ARFAT};
    const mkE=(spec,who)=>{
      const db=FKE.makeDb(cle(spec),{allow:()=>true});
      const colOf=c=>Object.keys(spec).filter(k=>k.indexOf(c+'/')===0&&k.split('/').length===2).map(k=>Object.assign({_id:k.split('/')[1]},cle(spec[k])));
      const globals=Object.assign({},db.api,{console:{log(){},warn(){},error(){},info(){}},hrmPolicies:cle(POLE),allEmployees:colOf('employees'),allPayrollRuns:[],allPayslips:[],allLoans:[],allAdvances:[],allIncrementLogs:[],
        allPolicyChanges:[],allHRMNotifs:[],monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,hrmS4DataLoaded:true,_payrollComputed:null,_payslipViewingId:null,_payrollMonth:'2026-12',_loanFilter:'all',_advTab:'all',
        logActivity:async()=>{},_icon:()=>'',auth:{currentUser:null},confirm:()=>{throw new Error('no native dialog');},prompt:()=>{throw new Error('no native dialog');}});
      const app=harnessE.loadApp({files:E_FILES,session:SESS[who],currentPage:'hrm-policy',globals});
      return{app,db,F:app.ctx,w:n=>app.ctx.window[n]};
    };
    const stE=db=>{const m={};for(const k of db.docs.keys())m[k]=db.get(k);return m;};
    const dfE=(a,b)=>{const out=[];
      Object.keys(b).forEach(k=>{if(!(k in a))out.push({op:'set',path:k,data:b[k]});
        else if(JSON.stringify(a[k])!==JSON.stringify(b[k])){const ch={};Object.keys(b[k]).forEach(f=>{if(JSON.stringify(a[k][f])!==JSON.stringify(b[k][f]))ch[f]=b[k][f];});out.push({op:'update',path:k,data:ch});}});
      Object.keys(a).forEach(k=>{if(!(k in b))out.push({op:'delete',path:k});});return out;};
    async function rpE(pre,changes,w){
      await reset();for(const k of Object.keys(pre))await seed(k,pre[k]);
      const d=as(w);const b=writeBatch(d);
      // the bell row (hrm_notifications) is written to the default database, never to `hrm`: it is left out when the rules under test are the hrm database's
      changes.filter(c=>!(HRMDB&&/^hrm_notifications\//.test(c.path))).forEach(c=>{const r=doc(d,...c.path.split('/'));if(c.op==='set')b.set(r,c.data);else if(c.op==='update')b.update(r,c.data);else b.delete(r);});
      return b.commit();}
    const lblE=(l,pr)=>Promise.resolve(pr).then(v=>v,e=>{throw new Error(l+': '+String(e&&e.message||e).split('\n')[0]);});
    const sameE=(pre,ch,allowed,tag)=>(async()=>{for(const w of allowed)await lblE(tag+' as '+enm(w),assertSucceeds(rpE(pre,ch,w)));for(const w of E_ALL.filter(x=>!allowed.includes(x)))await lblE(tag+' denied '+enm(w),assertFails(rpE(pre,ch,w)));})();
    const eEmp=(over)=>Object.assign({name:'Employee A',username:'emp-a',designation:'Cutter',department:'Cutting',paygrade:'P2',basicSalary:0,status:'active',payCycle:'weekly',payType:'piece',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0,joinDate:'2025-01-01',k40UserId:''},over||{});
    const paidSlips=(emp,n,g)=>{const out={};for(let i=0;i<n;i++){const a=new Date(Date.UTC(2026,9,5)+i*7*86400000),b=new Date(a.getTime()+6*86400000),f=x=>x.toISOString().slice(0,10);
      out['payslips/s'+emp+'-'+f(a)]={id:'s'+emp+'-'+f(a),employeeId:emp,status:'paid',cycle:'weekly',payType:'piece',periodStart:f(a),periodEnd:f(b),grossSalary:g};}return out;};

    await t('E: app writer ppieceRateAdd (a generic and an article rate; as afnan and as ammar) writes ONE pay_rates document the rules accept - for that owner in their own name alone',async()=>{
      for(const who of ['afnan','ammar']){
        for(const inp of [{articleCode:'',unit:'piece',rate:'2.50',effectiveFrom:'2026-12-14',note:''},{articleCode:'gd016',unit:'dozen',rate:'30',effectiveFrom:'2026-12-21',note:'new tariff'},{articleCode:'GD017-A',unit:'piece',rate:'0.01',effectiveFrom:'2026-12-14',note:'x'.repeat(200)}]){
          const pre={'employees/e1':eEmp()};const x=mkE(pre,who);const r=await x.F.ppieceRateAdd(inp);if(!r.ok)throw new Error('the app refused its own rate as '+who+': '+r.code+' '+r.error);
          const ch=dfE(pre,stE(x.db));if(ch.length!==1||ch[0].op!=='set'||ch[0].path.indexOf('pay_rates/')!==0)throw new Error('unexpected writes '+JSON.stringify(ch.map(c=>c.op+' '+c.path)));
          if(Object.keys(ch[0].data).sort().join()!==x.app.run('PRATE_CREATE_KEYS').slice().sort().join())throw new Error('the rate has other fields than PRATE_CREATE_KEYS');
          await sameE(pre,ch,[WH[who]],'rate by '+who);
        }}});
    await t('E: app writer ppieceRateVoid (as afnan and as ammar): the void patch (exactly PRATE_VOID_KEYS) is accepted for the voiding owner alone',async()=>{
      for(const who of ['afnan','ammar']){
        const pre={'employees/e1':eEmp(),'pay_rates/r1':RATE_DOC({createdAt:Date.now()-86400000})};const x=mkE(pre,who);const r=await x.F.ppieceRateVoid('r1','entered twice');if(!r.ok)throw new Error(who+': '+r.code+' '+r.error);
        const ch=dfE(pre,stE(x.db));if(ch.length!==1||ch[0].op!=='update'||Object.keys(ch[0].data).sort().join()!==x.app.run('PRATE_VOID_KEYS').slice().sort().join())throw new Error('unexpected '+JSON.stringify(ch));
        await sameE(pre,ch,[WH[who]],'void by '+who);}});
    await t('E: app writer ppieceReferenceApply (an average of 8 paid weeks, and an owner-typed value under 4): the employee update is accepted for owners ONLY - Mustafa and Arfat are refused the very same write',async()=>{
      for(const who of ['afnan','ammar']){
        const pre=Object.assign({'employees/e1':eEmp(),'hrm_policies/main':cle(POLE)},paidSlips('e1',8,12000));const x=mkE(pre,who);
        const pv=await x.F.ppieceReferencePreview('e1');if(!pv.ok)throw new Error('preview: '+pv.code+' '+pv.error);
        const r=await x.F.ppieceReferenceApply({employeeId:'e1',mode:'auto',expect:pv.signature});if(!r.ok)throw new Error(who+': '+r.code+' '+r.error);
        const ch=dfE(pre,stE(x.db));if(ch.length!==1||ch[0].op!=='update'||ch[0].path!=='employees/e1')throw new Error('unexpected '+JSON.stringify(ch.map(c=>c.op+' '+c.path)));
        const keys=Object.keys(ch[0].data);if(!['referenceIncome','referenceIncomeBasis','referenceIncomeWeeks','referenceIncomeFromSlips','referenceIncomeSetAt','referenceIncomeSetBy','referenceIncomeNote'].every(k=>k in ch[0].data))throw new Error('missing reference keys '+keys.join());
        if(ch[0].data.referenceIncome!==52000)throw new Error('referenceIncome '+ch[0].data.referenceIncome);
        await sameE(pre,ch,[AFNAN,AMMAR],'reference (auto) by '+who);}
      const pre2=Object.assign({'employees/e1':eEmp(),'hrm_policies/main':cle(POLE)},paidSlips('e1',2,12000));const x2=mkE(pre2,'afnan');
      const pv2=await x2.F.ppieceReferencePreview('e1',{mode:'owner',amount:48000});if(!pv2.ok)throw new Error('owner preview '+pv2.code+' '+pv2.error);
      const r2=await x2.F.ppieceReferenceApply({employeeId:'e1',mode:'owner',amount:48000,reason:'typed from the contract',expect:pv2.signature});if(!r2.ok)throw new Error(r2.code+' '+r2.error);
      const ch2=dfE(pre2,stE(x2.db));if(ch2.length!==1||ch2[0].data.referenceIncomeBasis!=='owner'||ch2[0].data.referenceIncomeNote!=='typed from the contract')throw new Error('unexpected '+JSON.stringify(ch2));
      await sameE(pre2,ch2,[AFNAN,AMMAR],'reference (owner) by afnan');});
    await t('E: app writer hrmSaveEmployee with the profile hook: an owner changing the name is an owner-only write; Mustafa\'s and Arfat\'s own save carries NO owner-only key and is accepted; the same document with a name added is refused them',async()=>{
      const fill=(x,v)=>{const d=Object.assign({'ef-name':'Employee A','ef-username':'emp-a','ef-salary':'0','ef-status':'active','ef-paytype':'piece','ef-paycycle':'weekly','ef-cutalias':'Master B'},v||{});Object.keys(d).forEach(k=>{x.app.el(k).value=d[k];});};
      const base={'employees/e1':eEmp({cutMasterAlias:'Master B'}),'hrm_policies/main':cle(POLE)};
      // an owner changes the name
      const xo=mkE(base,'afnan');xo.w('hrmEditEmployee')('e1');fill(xo,{'ef-cutalias':'Master C'});await xo.w('hrmSaveEmployee')('e1');
      const cho=dfE(base,stE(xo.db));if(cho.length!==1||cho[0].data.cutMasterAlias!=='Master C')throw new Error('owner save wrote '+JSON.stringify(cho));
      await sameE(base,cho,[AFNAN,AMMAR],'owner changes the cutting master name');
      // the owner leaves the name alone: no owner key in the update; accepted for managers too
      const xo2=mkE(base,'afnan');xo2.w('hrmEditEmployee')('e1');fill(xo2,{'ef-cutalias':'Master B','ef-salary':'0'});await xo2.w('hrmSaveEmployee')('e1');
      const cho2=dfE(base,stE(xo2.db));if(cho2.some(c=>E_OKEYS.some(k=>k in c.data)))throw new Error('an unchanged owner save carried an owner key: '+JSON.stringify(cho2));
      // a manager's own save (the hook strips the alias); then the SAME write with the alias tampered back in
      for(const who of ['mustafa','arfat']){
        const xm=mkE(base,who);xm.w('hrmEditEmployee')('e1');fill(xm,{'ef-cutalias':'Master Z','ef-salary':'0'});await xm.w('hrmSaveEmployee')('e1');
        const chm=dfE(base,stE(xm.db));if(chm.length!==1||chm[0].path!=='employees/e1'||E_OKEYS.some(k=>k in chm[0].data))throw new Error(who+' save carried an owner key: '+JSON.stringify(chm));
        await lblE(who+' own save accepted',assertSucceeds(rpE(base,chm,WH[who])));
        const tampered=[Object.assign({},chm[0],{data:Object.assign({},chm[0].data,{cutMasterAlias:'Master Z'})})];
        await lblE(who+' tampered (alias added) denied',assertFails(rpE(base,tampered,WH[who])));
        await lblE('owner replays the manager\'s write',assertSucceeds(rpE(base,tampered,AFNAN)));}
      // new people: a manager's piece person has no alias key; an owner's may
      const nm1=mkE({'hrm_policies/main':cle(POLE)},'mustafa');nm1.w('hrmAddEmployee')();fill(nm1,{'ef-name':'Employee N','ef-username':'eN','ef-cutalias':'Master N'});await nm1.w('hrmSaveEmployee')('');
      const chn=dfE({'hrm_policies/main':cle(POLE)},stE(nm1.db)).filter(c=>c.path.indexOf('employees/')===0);if(chn.length!==1||'cutMasterAlias' in chn[0].data)throw new Error('manager create carried the alias: '+JSON.stringify(chn));
      await sameE({'hrm_policies/main':cle(POLE)},chn,[AFNAN,AMMAR,MUSTAFA,ARFAT],'manager creates a piece person');
      const no1=mkE({'hrm_policies/main':cle(POLE)},'afnan');no1.w('hrmAddEmployee')();fill(no1,{'ef-name':'Employee N','ef-username':'eN','ef-cutalias':'Master N'});await no1.w('hrmSaveEmployee')('');
      const chn2=dfE({'hrm_policies/main':cle(POLE)},stE(no1.db)).filter(c=>c.path.indexOf('employees/')===0);if(chn2.length!==1||chn2[0].data.cutMasterAlias!=='Master N')throw new Error('owner create '+JSON.stringify(chn2));
      await sameE({'hrm_policies/main':cle(POLE)},chn2,[AFNAN,AMMAR],'owner creates a piece person with a name');});
    // E3's writers (the piece slip save / approve / mark paid): replayed through the rules when they exist in the tree. E3 was being built in the same
    // worktree while this was written, so these tests run the code AS IT STOOD; they must be re-run after E3's final commit.
    const E3_FILES=['js/payroll-core.js','js/payroll-individual.js','js/purchases-core.js','js/purchases.js'];
    const E3_HAS=E3_FILES.every(f=>fs.existsSync(path.join(REPO,f)))&&/piece_paid/.test(fs.readFileSync(path.join(REPO,'js/payroll-individual.js'),'utf8'));
    if(!E3_HAS) console.log('       E3 (payroll integration): NOT in this checkout - its slip save / approve / mark-paid are not replayed here; 7d and 7e above assert the plan 6.2 shapes (a paid update + one piece_paid create per pass) and must be re-checked against the real writers once E3 lands');
    else {
      const mkF=(spec,who)=>{
        const db=FKE.makeDb(cle(spec),{allow:()=>true});const rt=FKE.makeRtdb({},{});
        const colOf=c=>Object.keys(spec).filter(k=>k.indexOf(c+'/')===0&&k.split('/').length===2).map(k=>Object.assign({_id:k.split('/')[1]},cle(spec[k])));
        const USERS=[{u:'afnan',name:'Owner One',role:'owner'},{u:'ammar',name:'Owner Two',role:'owner'},{u:'mustafa',name:'Manager One',role:'manager'},{u:'arfat',name:'Manager Two',role:'manager'}];
        const globals=Object.assign({},db.api,{rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet,console:{log(){},warn(){},error(){},info(){}},hrmPolicies:cle(POLE),allEmployees:colOf('employees'),allPayrollRuns:[],allPayslips:colOf('payslips'),
          allLoans:[],allAdvances:[],allIncrementLogs:[],USER_DEFS:USERS,monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,_payrollComputed:null,_payslipViewingId:null,hrmS4DataLoaded:true,_loanFilter:'all',_advTab:'all',
          logActivity:async()=>{},_icon:()=>'',auth:{currentUser:null},confirm:()=>{throw new Error('no native dialog');},prompt:()=>{throw new Error('no native dialog');}});
        const app=harnessE.loadApp({files:['js/hrm.js'],session:SESS[who],currentPage:'fulfillment',globals});
        ['js/payroll-core.js','js/payroll-individual.js','js/payroll-policy.js','js/piece-core.js','js/piece-rates.js','js/purchases-core.js','js/purchases.js','js/policy-engine-c.js']
          .forEach(f=>require('vm').runInContext(fs.readFileSync(path.join(REPO,f),'utf8'),app.ctx,{filename:path.basename(f)}));
        require('vm').runInContext('PIND_PIECE_ENGINE_ON=true;',app.ctx);   // js/payroll-individual.js ships the piece engine OFF; these tests exercise it ON (as tests/payroll-phasee.test.js does)
        return{app,db,F:app.ctx};
      };
      // the second check written by the app (pindCheck as the owner who did not approve), replayed through the rules as that owner; returns the checked state
      const eCheck=async(spec,id)=>{const ap=spec['payslips/'+id]&&spec['payslips/'+id].approvedBy,w=chkOwner({approvedBy:ap});
        const xc=mkF(spec,w.u);const r=await xc.F.pindCheck(id,{});if(!r.ok)throw new Error('check as '+w.u+': '+r.code+' '+(r.message||r.error||''));
        const st=stE(xc.db),ch=dfE(spec,st);await lblE('check as '+w.u,assertSucceeds(rpE(spec,ch,w)));
        if(CHK_ENF){for(const w2 of [AFNAN,AMMAR,MUSTAFA].filter(x=>x!==w))await lblE('the check written as '+w2.u+' is refused',assertFails(rpE(spec,ch,w2)));}
        return st;};
      const gp=(id,over)=>Object.assign({gpType:'fabric',cutMaster:'Master B',cutQty:120,plannedQty:120,date:'2026-12-01',articleCode:'GD016',poId:'PO-101',ts:1796000000000},over||{});
      const PSPEC=(extra)=>Object.assign({'employees/e1':eEmp({cutMasterAlias:'Master B',onPayroll:true}),'hrm_policies/main':cle(POLE),'pay_rates/r1':RATE_DOC({articleCode:'',unit:'piece',ratePaisa:250,effectiveFrom:'2026-11-01',createdAt:1790000000000}),
        'gatepasses/GP-301':gp('GP-301'),'gatepasses/GP-302':gp('GP-302',{cutQty:80,plannedQty:80,date:'2026-12-03',poId:'PO-102'}),'gatepasses/GP-303':gp('GP-303',{cutQty:60,plannedQty:60,date:'2026-12-04',cutMaster:'Master Z'})},extra||{});
      const WID='weekly_2026-11-30_e1';
      let afterSave=null,afterApprove=null;
      await t('E: app writer E3 pindSaveSlip (a piece week): the draft the app creates is accepted for owners and Mustafa and nobody else; carrying an adjustment, only for owners',async()=>{
        const pre=PSPEC();
        const x=mkF(pre,'afnan');const r=await x.F.pindSaveSlip('e1','2026-11-30',{},{cycle:'weekly'});if(!r.ok)throw new Error('the app refused its own piece save: '+r.code+' '+(r.message||r.error));
        const st=stE(x.db),ch=dfE(pre,st);const sc=ch.find(c=>c.path==='payslips/'+WID);if(!sc||sc.op!=='set')throw new Error('no payslip create: '+JSON.stringify(ch.map(c=>c.op+' '+c.path)));
        if(sc.data.payType!=='piece'||!Array.isArray(sc.data.piecePassIds)||sc.data.piecePassIds.length!==2||sc.data.pieceGross!==500)throw new Error('the slip is not the expected piece slip: '+JSON.stringify([sc.data.payType,sc.data.piecePassIds,sc.data.pieceGross]));
        if(sc.data.pieceAdjustment!=null)throw new Error('an adjustment appeared on a save with none');
        await sameE(pre,ch,[AFNAN,AMMAR,MUSTAFA],'piece save (no adjustment)');
        afterSave=st;
        // the same save as Mustafa
        const xm=mkF(pre,'mustafa');const rm=await xm.F.pindSaveSlip('e1','2026-11-30',{},{cycle:'weekly'});if(!rm.ok)throw new Error('Mustafa: '+rm.code+' '+(rm.message||rm.error));
        await sameE(pre,dfE(pre,stE(xm.db)),[AFNAN,AMMAR,MUSTAFA],'piece save as Mustafa');
        // an owner's save WITH an adjustment
        const xa=mkF(pre,'afnan');const ra=await xa.F.pindSaveSlip('e1','2026-11-30',{pieceAdjustment:{amount:-100,reason:'two pieces rejected'}},{cycle:'weekly'});if(!ra.ok)throw new Error('adjustment save: '+ra.code+' '+(ra.message||ra.error));
        const cha=dfE(pre,stE(xa.db));const sca=cha.find(c=>c.path==='payslips/'+WID);if(!sca||!sca.data.pieceAdjustment||sca.data.pieceAdjustment.amount!==-100)throw new Error('no adjustment on the slip: '+JSON.stringify(sca&&sca.data.pieceAdjustment));
        await sameE(pre,cha,[AFNAN,AMMAR],'piece save WITH an adjustment (owners only)');});
      await t('E: app writer E3: Mustafa re-saves (recalculates) a piece slip that carries the owner\'s adjustment - the adjustment goes back UNCHANGED and the update is accepted; changing it is refused at the rules',async()=>{
        const pre=PSPEC();const xa=mkF(pre,'afnan');const ra=await xa.F.pindSaveSlip('e1','2026-11-30',{pieceAdjustment:{amount:-100,reason:'two pieces rejected'}},{cycle:'weekly'});if(!ra.ok)throw new Error(ra.code+' '+(ra.message||ra.error));
        const seeded=stE(xa.db);
        const xm=mkF(seeded,'mustafa');const rm=await xm.F.pindSaveSlip('e1','2026-11-30',{},{cycle:'weekly'});if(!rm.ok)throw new Error('Mustafa re-save: '+rm.code+' '+(rm.message||rm.error));
        const ch=dfE(seeded,stE(xm.db));if(ch.some(c=>c.path==='payslips/'+WID&&c.data&&'pieceAdjustment' in c.data&&JSON.stringify(c.data.pieceAdjustment)!==JSON.stringify(seeded['payslips/'+WID].pieceAdjustment)))throw new Error('Mustafa\'s re-save changed the adjustment');
        await lblE('Mustafa re-save accepted',assertSucceeds(rpE(seeded,ch.length?ch:[{op:'update',path:'payslips/'+WID,data:{updatedAt:Date.now()}}],MUSTAFA)));
        // the SAME re-save with the adjustment dropped or altered (what a tampered client would send) is refused
        const base=seeded['payslips/'+WID];
        await lblE('adjustment dropped',assertFails(rpE(seeded,[{op:'set',path:'payslips/'+WID,data:Object.assign({},base,{pieceAdjustment:null,grossSalary:base.grossSalary+100})}],MUSTAFA)));
        await lblE('adjustment altered',assertFails(rpE(seeded,[{op:'update',path:'payslips/'+WID,data:{pieceAdjustment:Object.assign({},base.pieceAdjustment,{amount:0})}}],MUSTAFA)));
        await lblE('the owner may do both',assertSucceeds(rpE(seeded,[{op:'update',path:'payslips/'+WID,data:{pieceAdjustment:Object.assign({},base.pieceAdjustment,{amount:-200})}}],AFNAN)));
        // the app itself refuses Mustafa a changed adjustment (forbidden), and writes nothing
        const xm2=mkF(seeded,'mustafa');const r2=await xm2.F.pindSaveSlip('e1','2026-11-30',{pieceAdjustment:{amount:-5000,reason:'bigger'}},{cycle:'weekly'});
        if(r2.ok||dfE(seeded,stE(xm2.db)).length)throw new Error('the app let Mustafa change the adjustment: '+JSON.stringify(r2));});
      await t('E: app writer E3 pindApprove then pindMarkPaid (as an owner and as Mustafa): the approval and the PAID commit - slip paid + one six-key piece_paid lock per pass - are accepted for owners and Mustafa only',async()=>{
        const pre=PSPEC();const x0=mkF(pre,'afnan');const s0=await x0.F.pindSaveSlip('e1','2026-11-30',{},{cycle:'weekly'});if(!s0.ok)throw new Error('save '+s0.code+' '+(s0.message||s0.error));
        const st1=stE(x0.db);const rev=st1['payslips/'+WID].rev;
        const a=await x0.F.pindApprove(WID,{expectedRev:rev});if(!a.ok)throw new Error('approve '+a.code+' '+(a.message||a.error));
        const st2a=stE(x0.db);await sameE(st1,dfE(st1,st2a),[AFNAN,AMMAR,MUSTAFA],'approve');const st2=await eCheck(st2a,WID);   // second check before any payment
        for(const who of ['afnan','mustafa']){
          const xp=mkF(st2,who);const p=await xp.F.pindMarkPaid(WID,{paidOn:pktDay(0),handedOverBy:'Cashier One'});if(!p.ok)throw new Error('pay as '+who+': '+p.code+' '+(p.message||p.error));
          const ch=dfE(st2,stE(xp.db));const locks=ch.filter(c=>c.path.indexOf('piece_paid/')===0);
          if(locks.length!==2||!locks.every(c=>c.op==='set'&&Object.keys(c.data).sort().join()==='by,employeeId,gpId,paidAt,qty,slipId'))throw new Error('the paid commit wrote unexpected locks: '+JSON.stringify(locks));
          if(!ch.some(c=>c.path==='payslips/'+WID&&c.data.status==='paid'))throw new Error('the slip did not turn paid');
          await sameE(st2,ch,[WH[who]],'paid commit by '+who);                       // `by` on every lock is the caller: the same writes under another login are refused
          for(const w2 of [AFNAN,AMMAR,MUSTAFA])                                     // ... and the SAME commit with `by` = that person is what each of them writes
            await lblE('the paid commit written by '+w2.u,assertSucceeds(rpE(st2,ch.map(c=>c.path.indexOf('piece_paid/')===0?Object.assign({},c,{data:Object.assign({},c.data,{by:w2.u})}):c),w2)));
          // tampering with what the app wrote, one field at a time: each refused to an owner
          const mut=(f)=>ch.map(c=>c.path.indexOf('piece_paid/')===0&&c===locks[0]?Object.assign({},c,{data:f(Object.assign({},c.data))}):c);
          for(const [label,f] of [['another person in "by"',d=>{d.by=who==='afnan'?'ammar':'afnan';return d;}],['a stray field',d=>{d.extra=1;return d;}],['a float quantity',d=>{d.qty=d.qty+0.5;return d;}],['an old paidAt',d=>{d.paidAt=Date.now()-86400000;return d;}]])
            await lblE('paid commit tampered ('+label+')',assertFails(rpE(st2,mut(f),AFNAN)));
          // a SECOND commit of the same locks (the same passes on another slip) is refused by the rules once the first has landed
          const afterPaid=Object.assign({},st2);ch.forEach(c=>{if(c.op==='set')afterPaid[c.path]=c.data;else afterPaid[c.path]=Object.assign({},afterPaid[c.path],c.data);});
          await lblE('the same locks again after payment',assertFails(rpE(afterPaid,locks.map(c=>Object.assign({},c,{data:Object.assign({},c.data,{slipId:'weekly_2026-12-07_e1'})})),AFNAN)));
        }});
      await t('E: app writer E3: a paid piece slip carrying the owner\'s adjustment, paid by Mustafa: the paid commit is accepted (the adjustment is not touched by the payment)',async()=>{
        const pre=PSPEC();const x0=mkF(pre,'afnan');const s0=await x0.F.pindSaveSlip('e1','2026-11-30',{pieceAdjustment:{amount:-100,reason:'two pieces rejected'}},{cycle:'weekly'});if(!s0.ok)throw new Error(s0.code+' '+(s0.message||s0.error));
        const st1=stE(x0.db);const a=await x0.F.pindApprove(WID,{expectedRev:st1['payslips/'+WID].rev});if(!a.ok)throw new Error(a.code+' '+(a.message||a.error));
        const st2a=stE(x0.db);const st2=await eCheck(st2a,WID);const xp=mkF(st2,'mustafa');const p=await xp.F.pindMarkPaid(WID,{paidOn:pktDay(0),handedOverBy:'Cashier One'});if(!p.ok)throw new Error(p.code+' '+(p.message||p.error));
        const ch=dfE(st2,stE(xp.db));await sameE(st2,ch,[MUSTAFA],'paid commit with an owner adjustment on the slip');
        await lblE('the same commit by an owner (by = that owner)',assertSucceeds(rpE(st2,ch.map(c=>c.path.indexOf('piece_paid/')===0?Object.assign({},c,{data:Object.assign({},c.data,{by:'afnan'})}):c),AFNAN)));});
    }
  }

  /* ── 7g · the differential against the pre-E5 rules ── */
  console.log('7g · differential — the Phase D rules (7957054, before Phase E) vs these rules, every persona, every path: ONLY the intended Phase E changes differ');
  let OLDE=null;
  try{OLDE=process.env.PHASEE_OLD_RULES_FILE?fs.readFileSync(process.env.PHASEE_OLD_RULES_FILE,'utf8'):execSync('git show '+(process.env.PHASEE_BASE_REF||'7957054')+':firestore.rules',{cwd:REPO,encoding:'utf8',maxBuffer:1<<26,stdio:['ignore','pipe','ignore']});}catch(e){OLDE=null;}
  if(T_ONLY&&!T_ONLY.test('E: zero unintended')) console.log('  SKIP (T_ONLY) Phase E differential');
  else if(!OLDE) console.log('  SKIP the Phase D ruleset is unavailable (set PHASEE_OLD_RULES_FILE) — the Phase E differential did not run');
  else {
    const envE=await initializeTestEnvironment({projectId:PROJ+'-olde',firestore:Object.assign({rules:OLDE},hostOpt())});
    const ctxE=new Map();
    const dbE=(e,tag,w)=>{const k=tag+'|'+enm(w);if(!ctxE.has(k))ctxE.set(k,w==='anon'?e.unauthenticatedContext().firestore():e.authenticatedContext(w.uid,{email:w.email}).firestore());return ctxE.get(k);};
    const srcE=RULES.replace(/\/\/[^\n]*/g,'');const leavesE=[];{const stack=[];let depth=0;const re=/match\s+(\/(?:[^\s{}]|\{[^}]*\})+)\s*\{|\{|\}|allow\s+([a-z, ]+?)\s*:/g;let m;
      while((m=re.exec(srcE))){if(m[1]){depth++;stack.push({p:m[1],depth,allow:[]});}else if(m[2]){if(stack.length)m[2].split(',').forEach(k=>stack[stack.length-1].allow.push(k.trim()));}
        else if(m[0]==='{'){depth++;}else{if(stack.length&&stack[stack.length-1].depth===depth){const b=stack.pop();leavesE.push({segs:stack.map(s=>s.p).concat(b.p),allow:b.allow});}depth--;}}}
    const lp=leavesE.map(o=>({full:o.segs.join('').replace('/databases/{database}/documents',''),allow:o.allow})).filter(o=>o.full&&o.allow.length);
    const docPE=(l,leaf)=>{const segs=l.full.split('/').filter(Boolean);return segs.map((s,i)=>/^\{/.test(s)?(s.indexOf('=**')>=0?'d1/d2':(i===segs.length-1?leaf:'d1')):s).join('/');};
    const richE=(uid,u)=>({uid,ownerUid:uid,adminUid:uid,authorUid:uid,byUid:uid,byU:u,createdBy:uid,memberUids:[uid],assigneeUids:[uid],sharedWith:[],visibility:'shared',kind:'shared',status:'open',forUser:u,forRole:'owner',title:'t',name:'n',qa:false,date:'2026-10-01',type:'organic'});
    const outE=async fn=>{try{await fn();return 'ok';}catch(e){return 'no';}};
    const seedPE=async(e,l)=>e.withSecurityRulesDisabled(async c=>{const d=c.firestore();const segs=docPE(l,'d1').split('/');
      for(let i=2;i<=segs.length;i+=2){try{await setDoc(doc(d,segs.slice(0,i).join('/')),Object.assign(richE('u-afnan','afnan'),{__seed:1}));}catch(e){}}});
    const diffsE=[];let nE=0;
    for(const l of lp){
      const dp=docPE(l,'d1'),np=docPE(l,'new1'),cp=dp.split('/').slice(0,-1).join('/');
      if(dp.split('/').length%2!==0)continue;
      await seedPE(envE,l);await seedPE(env,l);
      const isEmp=l.full==='/employees/{doc}',isSlip=l.full==='/payslips/{doc}';
      for(const w of E_ALL){
        const res={};
        for(const [tag,e] of [['old',envE],['new',env]]){
          const db=()=>dbE(e,tag,w);const u=w==='anon'?'anon':w.u;const pl=richE(w==='anon'?'u-x':w.uid,u);const r=[];
          r.push(await outE(()=>getDoc(doc(db(),dp))));r.push(await outE(()=>getDocs(collection(db(),cp))));
          r.push(await outE(()=>setDoc(doc(db(),np),pl)));await e.withSecurityRulesDisabled(async c=>{await deleteDoc(doc(c.firestore(),np));});
          r.push(await outE(()=>updateDoc(doc(db(),dp),{zzz:1})));r.push(await outE(()=>deleteDoc(doc(db(),dp))));
          await e.withSecurityRulesDisabled(async c=>{try{await setDoc(doc(c.firestore(),dp),Object.assign(richE('u-afnan','afnan'),{__seed:1}));}catch(x){}});
          if(isEmp||isSlip){          // the two paths Phase E narrows: ALSO a create and an update that carry the owner-only keys
            const k=isEmp?'cutMasterAlias':'pieceAdjustment',v=isEmp?'Master B':{amount:-1,reason:'x',by:'afnan'};
            r.push(await outE(()=>setDoc(doc(db(),np),Object.assign({},pl,{[k]:v}))));await e.withSecurityRulesDisabled(async c=>{await deleteDoc(doc(c.firestore(),np));});
            r.push(await outE(()=>updateDoc(doc(db(),dp),{[k]:v})));
            await e.withSecurityRulesDisabled(async c=>{try{await setDoc(doc(c.firestore(),dp),Object.assign(richE('u-afnan','afnan'),{__seed:1}));}catch(x){}});
          }
          res[tag]=r.join(',');}
        nE+=isEmp||isSlip?7:5;
        const lab=l.full+' as '+enm(w);
        if(l.full==='/pay_rates/{id}'||l.full==='/piece_paid/{gpId}'){
          const rd=E_READ.includes(w);const want=rd?'ok,ok,no,no,no':'no,no,no,no,no';
          if(res.old!=='no,no,no,no,no'||res.new!==want)diffsE.push(lab+' (new collection): old['+res.old+'] new['+res.new+'] want old[no,no,no,no,no] new['+want+']');
        } else if(isEmp||isSlip){
          // the junk-payload cells (first five) must be IDENTICAL; the two owner-key cells narrow ONLY for the managers who could write before
          const o=res.old.split(','),n=res.new.split(',');
          const managerWrote=(w===MUSTAFA)||(w===ARFAT&&isEmp);                 // Mustafa writes payslips and employees; Arfat employees only
          const wantOld=managerWrote?'ok,ok':(E_OWN.includes(w)?'ok,ok':'no,no'),wantNew=managerWrote?'no,no':(E_OWN.includes(w)?'ok,ok':'no,no');
          // 17 Dec 2026: for anyone who is not an owner, a manager or QA the get / list cells narrow to "own record only" (never a list, never a get the old rules refused)
          const readNarrowed=w!=='anon'&&![AFNAN,AMMAR,MUSTAFA,ARFAT,QA].includes(w);
          if(readNarrowed){if(n[1]!=='no'||(n[0]==='ok'&&o[0]!=='ok')||o.slice(2,5).join()!==n.slice(2,5).join())diffsE.push(lab+' (17 Dec read narrowing): old['+o.slice(0,5).join()+'] new['+n.slice(0,5).join()+']');}
          else if(o.slice(0,5).join()!==n.slice(0,5).join())diffsE.push(lab+' (the ordinary cells changed): old['+o.slice(0,5).join()+'] new['+n.slice(0,5).join()+']');
          if(o.slice(5).join()!==wantOld||n.slice(5).join()!==wantNew)diffsE.push(lab+' (owner-key create/update): old['+o.slice(5).join()+'] new['+n.slice(5).join()+'] want old['+wantOld+'] new['+wantNew+']');
        } else if(laterExpected(l.full,w)){
          const x=laterExpected(l.full,w);
          if(res.old!==x.old||res.new!==x.new)diffsE.push(lab+' (a later intended change, see laterExpected): old['+res.old+'] new['+res.new+'] want old['+x.old+'] new['+x.new+']');
        } else if(res.old!==res.new)diffsE.push(lab+': old['+res.old+'] new['+res.new+']');
      }}
    await t('E: zero unintended differences across '+nE+' (persona × path × operation) cells over '+lp.length+' rule paths: only pay_rates and piece_paid (new), the managers\' owner-key writes on employees (Mustafa, Arfat) and payslips (Mustafa) and the LATER intended changes listed in laterExpected differ',async()=>{
      if(!lp.some(l=>l.full==='/pay_rates/{id}')||!lp.some(l=>l.full==='/piece_paid/{gpId}'))throw new Error('the parser did not find the new collections');
      if(diffsE.length)throw new Error(diffsE.length+' differ: '+diffsE.slice(0,6).join(' ;; '));});
    await t('E: the Phase D rules had no pay_rates / piece_paid block (default deny to everyone, owners included) and let Mustafa write the owner-only employee and payslip keys',async()=>{
      await envE.clearFirestore();await envE.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'employees/e1'),EMP());await setDoc(doc(c.firestore(),'payslips/s1'),SLIP('s1'));await setDoc(doc(c.firestore(),'pay_rates/r1'),{a:1});await setDoc(doc(c.firestore(),'piece_paid/g1'),{a:1});});
      await assertFails(getDoc(doc(dbE(envE,'old2',AFNAN),'pay_rates','r1')));await assertFails(getDoc(doc(dbE(envE,'old2',AFNAN),'piece_paid','g1')));
      await assertSucceeds(updateDoc(doc(dbE(envE,'old2',MUSTAFA),'employees','e1'),{cutMasterAlias:'Master B',referenceIncome:1}));
      await assertSucceeds(updateDoc(doc(dbE(envE,'old2',MUSTAFA),'payslips','s1'),{pieceAdjustment:{amount:-1,reason:'x',by:'mustafa'}}));});
    await envE.cleanup();
  }

  /* ═══ 8 · payslips — the second check (drafted rule psChkOk): what must hold on EVERY ruleset, and what only the patched ruleset enforces ═══ */
  console.log('8 · payslips — the second check: '+(CHK_ENF?'rule PRESENT, enforcement proven':'rule NOT present (today\'s rules): only what holds on both rulesets is proven, the open gap is recorded'));
  const S8=(o)=>{const d=Object.assign({employeeId:'e1',status:'approved',approvedBy:'mustafa',netPayable:1000,grossSalary:1000,totalDeductions:0},o||{});Object.keys(d).forEach(k=>{if(d[k]===undefined)delete d[k];});return d;};
  const C8=(o)=>S8(Object.assign({checkedBy:'afnan',checkedNet:1000},o||{}));
  const PAY8={status:'paid',paidOn:'2026-08-05',paidBy:'X'};
  const U8=(w,id,d)=>updateDoc(doc(as(w),'payslips',id),d);
  await t('8: the ruleset under test is the one CHECK_RULE says (on = patched draft, off = today\'s), when it is set',async()=>{
    if(CHK_WANT==='on'&&!CHK_ENF)throw new Error('CHECK_RULE=on but an unchecked slip can be paid: these are not the patched rules');
    if(CHK_WANT==='off'&&CHK_ENF)throw new Error('CHECK_RULE=off but the check rule is present');});
  // ── holds on both rulesets (today's and the patched draft)
  await t('8: afnan and ammar each check a slip Mustafa approved, as themselves, with the net as stored; the app\'s own fields (name, time) go with it',async()=>{
    for(const w of [AFNAN,AMMAR]){await reset();await seed('payslips/s',S8());await assertSucceeds(U8(w,'s',{checkedBy:w.u,checkedByName:w.u,checkedAt:Date.now(),checkedNet:1000,rev:2}));const d=await read('payslips/s');if(d.checkedBy!==w.u)throw new Error('not stored');}});
  await t('8: Mustafa pays a CHECKED slip (checker is not the approver, net unchanged); an owner pays a slip the other owner checked',async()=>{
    await reset();await seed('payslips/s',C8());await assertSucceeds(U8(MUSTAFA,'s',PAY8));
    await reset();await seed('payslips/s',C8({approvedBy:'afnan',checkedBy:'ammar'}));await assertSucceeds(U8(AFNAN,'s',PAY8));});
  await t('8: Unapprove (back to draft, check cleared) works for Mustafa and for owners; a checked slip is still editable in other fields while the check fields are untouched',async()=>{
    for(const w of [MUSTAFA,AFNAN,AMMAR]){await reset();await seed('payslips/s',C8());await assertSucceeds(U8(w,'s',{status:'draft',approvedBy:null,checkedBy:null,checkedNet:null}));}
    await reset();await seed('payslips/s',C8());await assertSucceeds(U8(MUSTAFA,'s',{rev:5,updatedBy:'mustafa'}));});
  await t('8: Arfat, a worker, Umair and a signed-out client cannot write a check or pay a slip (as before)',async()=>{
    for(const w of [ARFAT,UMAIR,WORKER,'anon']){await reset();await seed('payslips/s',S8());await assertFails(U8(w,'s',{checkedBy:'afnan',checkedNet:1000}));await assertFails(U8(w,'s',PAY8));}});
  await t('8: an already PAID slip is never updated, with or without a check (existing rule)',async()=>{
    await reset();await seed('payslips/s',C8({status:'paid'}));for(const w of [AFNAN,AMMAR,MUSTAFA])await assertFails(U8(w,'s',{rev:9}));});
  await t('8: an externally paid (paidExternally) slip: an owner still creates it, nobody updates it (no check involved)',async()=>{
    await reset();const X=EXT('x8','afnan');await assertSucceeds(setDoc(doc(as(AFNAN),'payslips','x8'),X));await assertFails(U8(AFNAN,'x8',{rev:2}));});
  await t('8: ordinary draft and approve saves are not touched by the check (draft -> approved -> edited, by Mustafa)',async()=>{
    await reset();await seed('payslips/s',S8({status:'draft',approvedBy:undefined}));await assertSucceeds(U8(MUSTAFA,'s',{status:'approved',approvedBy:'mustafa'}));await assertSucceeds(U8(MUSTAFA,'s',{netPayable:1100}));});
  if(CHK_ENF){
    // ── only the patched draft enforces these
    await t('8: ENFORCED: Mark paid on an UNCHECKED approved slip is refused for Mustafa and for both owners',async()=>{
      for(const w of [MUSTAFA,AFNAN,AMMAR]){await reset();await seed('payslips/s',S8());await assertFails(U8(w,'s',PAY8));}});
    await t('8: ENFORCED: an unchecked DRAFT cannot go straight to paid either, and a pay batch / transaction with an unchecked slip is refused',async()=>{
      await reset();await seed('payslips/s',S8({status:'draft',approvedBy:undefined}));await assertFails(U8(MUSTAFA,'s',PAY8));
      const db=as(MUSTAFA);await assertFails(runTransaction(db,async tx=>{await tx.get(doc(db,'payslips','s'));tx.update(doc(db,'payslips','s'),PAY8);}));
      const b=writeBatch(db);b.update(doc(db,'payslips','s'),PAY8);await assertFails(b.commit());
      const s=await read('payslips/s');if(s.status!=='draft')throw new Error('moved to '+s.status);});
    await t('8: ENFORCED: Mustafa cannot forge a check (checkedBy afnan or ammar), alone or in the same write as the payment',async()=>{
      for(const by of ['afnan','ammar']){await reset();await seed('payslips/s',S8());await assertFails(U8(MUSTAFA,'s',{checkedBy:by,checkedNet:1000}));await assertFails(U8(MUSTAFA,'s',Object.assign({checkedBy:by,checkedNet:1000},PAY8)));}});
    await t('8: ENFORCED: an owner cannot write the OTHER owner\'s name as the checker (afnan as ammar, ammar as afnan)',async()=>{
      await reset();await seed('payslips/s',S8());await assertFails(U8(AFNAN,'s',{checkedBy:'ammar',checkedNet:1000}));await assertFails(U8(AMMAR,'s',{checkedBy:'afnan',checkedNet:1000}));});
    await t('8: ENFORCED: afnan cannot check a slip he approved (ammar can); nor rewrite approvedBy and check in the same write',async()=>{
      await reset();await seed('payslips/s',S8({approvedBy:'afnan'}));await assertFails(U8(AFNAN,'s',{checkedBy:'afnan',checkedNet:1000}));
      await assertFails(U8(AFNAN,'s',{approvedBy:'mustafa',checkedBy:'afnan',checkedNet:1000}));await assertSucceeds(U8(AMMAR,'s',{checkedBy:'ammar',checkedNet:1000}));});
    await t('8: ENFORCED: a slip whose checkedBy equals its approvedBy, or whose checkedBy is not an owner, cannot be paid (seeded as if written by old code)',async()=>{
      await reset();await seed('payslips/s',C8({approvedBy:'afnan'}));await assertFails(U8(MUSTAFA,'s',PAY8));
      await reset();await seed('payslips/s',C8({checkedBy:'mustafa'}));await assertFails(U8(MUSTAFA,'s',PAY8));await assertFails(U8(MUSTAFA,'s',Object.assign({checkedBy:''},PAY8)));});
    await t('8: ENFORCED: once the net moves after the check (netPayable or checkedNet changed) the slip cannot be paid',async()=>{
      await reset();await seed('payslips/s',C8());await assertFails(U8(MUSTAFA,'s',Object.assign({netPayable:1200},PAY8)));await assertFails(U8(MUSTAFA,'s',Object.assign({checkedNet:1200},PAY8)));});
    await t('8: ENFORCED: a checked slip\'s checkedBy / checkedNet cannot be altered or cleared while it stays approved, by anyone',async()=>{
      await reset();await seed('payslips/s',C8());
      for(const w of [MUSTAFA,AFNAN,AMMAR]){await assertFails(U8(w,'s',{checkedNet:999}));await assertFails(U8(w,'s',{checkedBy:'ammar'}));await assertFails(U8(w,'s',{checkedBy:null,checkedNet:null}));}
      await assertFails(U8(MUSTAFA,'s',Object.assign({checkedBy:null,checkedNet:null},PAY8)));});
    await t('8: ENFORCED: a checkedNet with no checkedBy cannot be written on a draft',async()=>{
      await reset();await seed('payslips/s',S8({status:'draft',approvedBy:undefined}));await assertFails(U8(AFNAN,'s',{checkedNet:1000}));});
    // ── 28 Dec 2026: the reason route. Paying an UNCHECKED slip is allowed ONLY with paidWithoutCheck == true, a non-empty string reason and paidWithoutCheckBy == the writer's own name.
    // (The assertions above stay as they were: they all pay with NO flag, so they are still refused. The enclosing allow update already limits writers to owners and Mustafa.)
    const NC8=w=>Object.assign({paidWithoutCheck:true,paidWithoutCheckReason:'Owners away on pay day',paidWithoutCheckBy:w&&w.u},PAY8);
    await t('8: ENFORCED (reason route): Mustafa, Afnan and Ammar pay an UNCHECKED slip with the flag, a reason and their own name',async()=>{
      for(const w of [MUSTAFA,AFNAN,AMMAR]){await reset();await seed('payslips/s',S8());await assertSucceeds(U8(w,'s',NC8(w)));const d=await read('payslips/s');if(d.status!=='paid'||d.paidWithoutCheckBy!==w.u)throw new Error('not stored');}});
    await t('8: ENFORCED (reason route): the flag with no reason, an empty reason, a non-string reason, a false or non-boolean flag is refused',async()=>{
      await reset();await seed('payslips/s',S8());
      await assertFails(U8(MUSTAFA,'s',Object.assign({paidWithoutCheck:true,paidWithoutCheckBy:'mustafa'},PAY8)));
      for(const bad of ['',12345,null])await assertFails(U8(MUSTAFA,'s',Object.assign({},NC8(MUSTAFA),{paidWithoutCheckReason:bad})));
      for(const bad of [false,'true',1])await assertFails(U8(MUSTAFA,'s',Object.assign({},NC8(MUSTAFA),{paidWithoutCheck:bad})));
      await assertFails(U8(MUSTAFA,'s',Object.assign({paidWithoutCheckReason:'Owners away',paidWithoutCheckBy:'mustafa'},PAY8)));});
    await t('8: ENFORCED (reason route): paidWithoutCheckBy must be the writer (nobody writes another person\'s name), and none at all is refused',async()=>{
      await reset();await seed('payslips/s',S8());
      await assertFails(U8(MUSTAFA,'s',NC8(AFNAN)));await assertFails(U8(AFNAN,'s',NC8(MUSTAFA)));await assertFails(U8(AMMAR,'s',NC8(AFNAN)));
      await assertFails(U8(MUSTAFA,'s',Object.assign({paidWithoutCheck:true,paidWithoutCheckReason:'Owners away'},PAY8)));});
    await t('8: ENFORCED (reason route): Arfat, Umair, a worker and a signed-out client still cannot pay, flag or not',async()=>{
      for(const w of [ARFAT,UMAIR,WORKER,'anon']){await reset();await seed('payslips/s',S8());await assertFails(U8(w,'s',NC8(w==='anon'?{u:'anon'}:w)));}});
    await t('8: ENFORCED (reason route): a check whose net moved pays only through the reason route; a VALID check still pays with no flag',async()=>{
      await reset();await seed('payslips/s',C8());await assertFails(U8(MUSTAFA,'s',Object.assign({netPayable:1200},PAY8)));await assertSucceeds(U8(MUSTAFA,'s',Object.assign({netPayable:1200},NC8(MUSTAFA))));
      await reset();await seed('payslips/s',C8());await assertSucceeds(U8(MUSTAFA,'s',PAY8));});
    await t('8: ENFORCED (reason route): it cannot forge or alter a check (checkedBy of another name, altered or cleared checkedNet)',async()=>{
      await reset();await seed('payslips/s',S8());
      await assertFails(U8(MUSTAFA,'s',Object.assign({checkedBy:'afnan',checkedNet:1000},NC8(MUSTAFA))));await assertFails(U8(AFNAN,'s',Object.assign({checkedBy:'ammar',checkedNet:1000},NC8(AFNAN))));
      await reset();await seed('payslips/s',C8());
      await assertFails(U8(MUSTAFA,'s',Object.assign({checkedNet:999},NC8(MUSTAFA))));await assertFails(U8(MUSTAFA,'s',Object.assign({checkedBy:null,checkedNet:null},NC8(MUSTAFA))));});
    await t('8: ENFORCED (reason route): once paid without a check the slip is closed like any paid slip; the flag on a non-paid write grants nothing',async()=>{
      await reset();await seed('payslips/s',S8());await assertSucceeds(U8(MUSTAFA,'s',NC8(MUSTAFA)));for(const w of [AFNAN,MUSTAFA])await assertFails(U8(w,'s',{rev:9}));
      await reset();await seed('payslips/s',S8());await assertSucceeds(U8(MUSTAFA,'s',{paidWithoutCheck:true,rev:2}));await assertFails(U8(MUSTAFA,'s',PAY8));});
  } else {
    await t('8: RECORDED LIMIT (today\'s rules, rule not yet published): an UNCHECKED approved slip CAN be paid by Mustafa; the check gate is in the app only',async()=>{
      await reset();await seed('payslips/s',S8());await assertSucceeds(U8(MUSTAFA,'s',PAY8));
      console.log('       recorded: until the psChkOk rule is published, a hand-made write can pay an unchecked slip; the app refuses it, the rules do not');});
  }

  await env.cleanup();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail?1:0);
})().catch(e=>{console.error('CRASH',e);process.exit(2);});
