/* The app's access checks that ask "on the old list OR holds a role" (roles, not names, step 3), one row each:
     {check, codes, base}
   check  an expression for a sandbox with the app loaded (openApp below); truthy = the signed-in login may. It may return a promise.
   codes  every role code that opens it, and no other does. [] = the check stands on its old list alone: no role fits, or a label.
   base   the plain role the made-up login needs to get as far as the check (default 'worker').
   No person is named here, and none may be. Used by tests/roles-beside-names.test.js, and by anything that compares two versions of the app
   login by login: load the version with its own harness, set the session, ask the same expressions. */
'use strict';
const fs=require('fs');
const path=require('path');

const nav=id=>`rcNav().includes("showPage('${id}')")`;
const phone=id=>`rcPhone().includes("showPage('${id}')")`;
const more=id=>`rcMore().includes('${id}')`;
const HR=['own','opm','hra'],OM=['own','opm'],QC=['qcm','qcc'],FLOOR=['qcm','qcc','pkg'];
/* The QC Department and the QC data check (js/qc-dept.js, js/qc-datacheck.js) still stand on their name lists alone: the role codes were left out
   when the roles stack was merged onto main, because those files were being worked on. When they ask gvUserHasRole, put the codes back here:
   qcdCan and qcdCanSee OM+FLOOR, qcdcCan OM, the side menu OM+FLOOR, the phone button QC. */
const LIST_ONLY=[];
const rows=[
  // js/auth.js
  ['isBoardUser()',['own','opm','col','dsg']],['isBoardOwner()',['own']],['canApprovePaidPR()',['xpr']],['canEditScoring()',['xsc']],
  // js/embellishments.js
  ['canManageRecipes()',['own','mgr']],['canApproveNewPP()',['own','mgr']],['canApproveRepeatPP()',['own','mgr','opm','qcm','qcc']],
  ['canApproveUrgentBypass()',['own','mgr','opm']],['canApproveBilling()',['own','mgr','opm']],['isPrintWorker()',['ppv']],['isStitchWorker()',['stl']],
  ['isQCWorker()',QC],['canSeePrinting()',['own','ppv','stl','qcm','qcc']],['canViewQCReport()',QC],["_embCanSetRate({rateByHand:true,_id:'x'})",OM],
  ['canLockRecipe()',[]],['isBundleWorker()',[]],
  ["posMyStages().includes('qc')",QC],
  // js/fabric.js, js/fulfillment.js, gate passes
  ['_fabCanDelete()',OM],['_fabCanLabel()',['own','ctl']],['_fulfillCanSettings()',OM],['_gpCanForceDelete()',OM],
  ['gpcCanEditParty(session.u)',OM],['gpcCanEditSettings(session.u)',OM],['gpeIsManager(session.u)',OM],['gpeIsOwner(session.u)',['own']],
  ['gpxCanClearGateOut(session.u)',['own']],['gprCanSee(session.u)',OM],
  // HRM and payroll
  ['hclCanUse()',['own']],['hcorrCanCorrect()',HR],['hexitCanManage()',HR],['hleaveCanManage()',HR],['hleaveApproverListed(null,session.u)',['own']],
  ['hleaveApprover(null,session.u)',['own']],['hshiftCanExcuse()',HR],['hshiftCanUndoExcuse()',['own']],['hovtCanApprove()',HR],
  ['_canViewPayroll()',['own','opm','ppr','pck','pcl']],['_canProcessPayroll()',['own']],['_canManagePayslips()',['own','opm','ppr','pcl']],
  ['_canCheckPayslips()',['own']],['_canViewHRMOps()',OM],['_canApproveHRMOps()',['own']],['_canApproveAdvances()',OM],['_canManageLoans()',OM],
  ['_canEditPolicy()',['own']],['_hrmAToolUser()',['own']],['_phistIsOwner()',['own']],["payEarlierCheck({},{}).code!=='forbidden'",['own']],['sdCanRebuild()',['own']],
  // money
  ['maCanSee()',['own','acl']],['_maCanRun()',['own','acl']],["!maConfirmPatch({status:'pending',confirmPaper:true,confirmBy:'zz'},session.u,{}).error",['own','acl']],
  ["maDisputePatch({dt:'cpr',derived:true},session.u,{},{}).error!=='Only Afnan or Ammar can dispute it.'",['own','acl']],
  ["_maBooksOffDevice().then(r=>r.skipped!=='not an owner')",['own','acl']],['_acctIsSuper()',['own']],['_acctSeesOutside()',OM],
  ['_storeIsSuper()',['own']],['_canApproveEdits()',[]],['_stkmFabMine()',[]],
  // orders and the warehouse
  ['olkAudience()',['own','opm','ffl']],
  ['(()=>{OLK_PILOT_USERS.push(session.u);try{return olkCanHold();}finally{OLK_PILOT_USERS.pop();}})()',['own','opm','ffl']],
  ['brgCanBook()',['own','opm','ffl','csl']],['wrtCanSee()',['own','opm','ffl']],['whsCanView()',['own','ffl']],
  ['pbuyCanSee()',['own','opm','ffl']],['pbuyCanVoid()',['own']],['_pbuyIsOwner()',['own']],['pbuyCanErp()',['own','ffl']],
  // production and QC
  ['phCanSee()',['own','opm','ctl']],['phCanManage()',OM],['phIsOwner()',['own']],['phCanQc()',FLOOR],['phCanQcOps()',OM.concat(FLOOR)],
  ['poeCanEnter(session.u)',['ctl']],['poeIsManager(session.u)',OM],['poCanCreateNow()',OM],['_poCanEdit()',OM],['_poCanDelete()',OM],['_poCanCancel()',OM],
  ['_poCutCanOverride()',OM],["qcdCan('receive')",LIST_ONLY],['qcdCanSee()',LIST_ONLY],['qcdcCan()',LIST_ONLY],
  ["vgpCanMake(null,'x')",OM.concat(FLOOR)],["(()=>{const f=vgpFirst;vgpFirst=()=>({kind:'x'});try{return vgpCanMake({},'x');}finally{vgpFirst=f;}})()",OM.concat(FLOOR,'ctl')],
  // the library, profiles, backup, Project Denim
  ['plibCanEdit()',OM],['plibCanTrim()',OM.concat('str')],['_plibOwner()',['own']],
  ["(()=>{const d=_plibD;_plibD={};return _plibSetting('x','season',{}).then(t=>!t.startsWith('Only')).finally(()=>{_plibD=d;});})()",['own']],
  ['_profIsAdmin()',OM],['_profCanEditUser(_PROFILE_PROTECTED[0])',['own']],['pbCanUse()',['own']],
  ["pdv2rlCan('see')",OM],["pdv2rlCan('paymentVoid')",['own']],
  // Inventory Intel
  ['!_siMoneyHidden()',OM],['_siTkAllowed()',OM],['_siRrIsOwner()',['own']],
  // the menus (js/shared.js)
  ['_canSeeCreativeHub()',['own','opm','col','csl']],
  [nav('shopify-intel'),OM],[nav('recipe-directory'),['own','ppv','qcm','qcc']],[nav('printing-jobs'),['ppv','stl','qcm','qcc']],[nav('color-library'),['own','mgr','qcm','qcc']],
  [nav('qc-dept'),LIST_ONLY],[nav('prod-ops'),['own','opm','ctl']],[phone('qc-dept'),LIST_ONLY],
  [more('shopify-intel'),OM],[more('recipe-directory'),['own','ppv','qcm','qcc']],[more('printing-jobs'),['ppv','stl','qcm','qcc']]
];
const ROLE_CHECKS=rows.map(([check,codes,base])=>({check,codes,base:base||'worker'}));

/* Every file of index.html, in its order, in one sandbox. `loadApp` = the harness of the version to load. */
function openApp(loadApp,root){
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  const files=[...html.matchAll(/<script[^>]*src="\/?(js\/[^"?]+)/g)].map(m=>m[1]);
  const app=loadApp({files,globals:{console:{log(){},warn(){},error(){},info(){},debug(){}}},session:null});
  app.run(`function rcNav(){buildNav();return String(document.getElementById('sidebar').innerHTML);}
    function rcPhone(){buildNav();return String(document.getElementById('mob-nav').innerHTML);}
    function rcMore(){const f=window.openMobSheet;let l=[];window.openMobSheet=(t,i)=>{l=i;};try{window.openMoreSheet();}finally{window.openMobSheet=f;}return l.map(x=>x.pageId||x.label);}`);
  return app;
}
module.exports={ROLE_CHECKS,openApp};
