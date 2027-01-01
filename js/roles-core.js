/* Groovy Operations — roles-core.js (Roles, not names: step 2)
   The one table of roles and the small pure questions asked of it. Access belongs to a ROLE a person holds, never to a
   username. Plain classic script: NO import/export, no DOM, no database, no session, no clock. Everything is prefixed
   `rol` / `ROL` (top-level names are shared by every classic script). A guarded `module.exports` at the foot lets node
   and the Netlify functions require it; in the browser it does nothing. Loaded before js/auth.js.

   A person's roles travel in the ID token as claim `r`, an array of the short codes below, beside the older claims.
   Two copies are GENERATED from this file, never edited: run the generator after any change here. Which and how:
   docs/claude/roles.md. No person is named here, and none may be.

   Public API (fixed; the app, the functions and the portal code against it):
     ROL_TABLE                                  [{id,code,label,kind,group,hint,one,grantedBy:[codes],grantable}] (deep frozen)
     ROL_CONFLICTS                              [[code,code]] pairs one person may never hold together (deep frozen)
     rolByCode(code) / rolById(id)              the table row, or null
     rolIsLabel(code)                           a role that opens nothing: never in a token, never in an access check
     rolCodes(claims)                           the known codes in claims.r, once each, in table order, no labels; [] for anything else
     rolHas(codes, ...wanted)                   does `codes` hold at least one of `wanted`? Nothing wanted, or a label = false
     rolCanGrant(granterCodes, targetCode, {self})  may a holder of granterCodes give targetCode?
     rolConflict(codes)                         the first forbidden pair inside codes, or null

   kind: 'seat' a duty in the company, 'flag' one extra power, 'partner' an outside login, 'label' opens nothing and needs no login.
   group and hint: where and with which words a screen shows it. one: a seat with one holder at a time (a cover stands beside the holder).
   The rules for giving one are in js/roles-give.js.
   grantable:false = still fenced by address in firestore.rules, so the code alone would not carry that fence. */

function _rolDeepFreeze(o){
  if(o&&typeof o==='object'&&!Object.isFrozen(o)){Object.freeze(o);Object.keys(o).forEach(k=>_rolDeepFreeze(o[k]));}
  return o;
}
const ROL_TABLE=_rolDeepFreeze([
  {id:'owner',code:'own',label:'Owner',kind:'seat',group:'Management',hint:'Everything, including giving roles',one:false,grantedBy:['own'],grantable:true},
  {id:'operations_manager',code:'opm',label:'Operations Manager',kind:'seat',group:'Management',hint:'Factory departments, PO close, sign-up approval',one:true,grantedBy:['own'],grantable:true},
  {id:'manager_legacy',code:'mgr',label:'Manager (legacy)',kind:'seat',group:'Management',hint:'The older manager pages',one:false,grantedBy:['own'],grantable:true},
  {id:'accounts_lead',code:'acl',label:'Accounts Lead',kind:'seat',group:'Management',hint:'Company accounts and ledgers',one:false,grantedBy:['own'],grantable:true},
  {id:'accountant',code:'acc',label:'Accountant',kind:'seat',group:'Management',hint:'Day to day accounts entries',one:false,grantedBy:['own'],grantable:true},
  {id:'hr_approver',code:'hra',label:'HR Approver',kind:'seat',group:'Management',hint:'Leave, attendance corrections, overtime, exits',one:false,grantedBy:['own','opm'],grantable:true},
  {id:'payroll_preparer',code:'ppr',label:'Payroll Preparer',kind:'seat',group:'Management',hint:'Builds the pay run',one:false,grantedBy:['own'],grantable:true},
  {id:'payroll_checker',code:'pck',label:'Payroll Checker',kind:'seat',group:'Management',hint:'Checks the pay run',one:false,grantedBy:['own'],grantable:true},
  {id:'payroll_clearer',code:'pcl',label:'Payroll Clearer',kind:'seat',group:'Management',hint:'Approves and pays the pay run',one:false,grantedBy:['own'],grantable:true},
  {id:'qc_manager',code:'qcm',label:'QC Manager',kind:'seat',group:'Factory floor',hint:'QC pages, rework sign-off, carton sign-off',one:true,grantedBy:['own','opm'],grantable:true},
  {id:'qc_checker',code:'qcc',label:'QC Checker',kind:'seat',group:'Factory floor',hint:'Counts lots, sorts pieces, takes photos',one:false,grantedBy:['own','opm','qcm'],grantable:true},
  {id:'packing',code:'pkg',label:'Packing Team',kind:'seat',group:'Factory floor',hint:'Makes the box, records rework outcomes',one:false,grantedBy:['own','opm','qcm'],grantable:true},
  {id:'stock_receiver',code:'stk',label:'Stock Receiver',kind:'seat',group:'Factory floor',hint:'Receives an STN into fresh stock',one:false,grantedBy:['own','opm'],grantable:true},
  {id:'bundling_worker',code:'bnd',label:'Bundling Worker',kind:'label',group:'Factory floor',hint:'A label only: no app pages',one:false,grantedBy:['own','opm'],grantable:true},
  {id:'cutting_lead',code:'ctl',label:'Cutting Lead',kind:'seat',group:'Factory floor',hint:'Cutting floor, PO data entry',one:true,grantedBy:['own','opm'],grantable:true},
  {id:'stitching_lead',code:'stl',label:'Stitching Lead',kind:'seat',group:'Factory floor',hint:'Stitching floor, embellishment jobs',one:false,grantedBy:['own','opm'],grantable:true},
  {id:'store_manager',code:'str',label:'Store Manager',kind:'seat',group:'Office',hint:'Store, petty cash, stock in and out',one:true,grantedBy:['own','opm'],grantable:true},
  {id:'fulfilment_lead',code:'ffl',label:'Fulfilment Lead',kind:'seat',group:'Office',hint:'Fulfilment pages, courier bookings',one:false,grantedBy:['own','opm'],grantable:true},
  {id:'fulfilment_operator',code:'ffo',label:'Fulfilment Operator',kind:'seat',group:'Office',hint:'Packs and sends orders',one:false,grantedBy:['own','opm'],grantable:true},
  {id:'support_lead',code:'csl',label:'Customer Support Lead',kind:'seat',group:'Office',hint:'Support team, order lookup, courier bookings',one:false,grantedBy:['own','opm'],grantable:true},
  {id:'support_agent',code:'csa',label:'Customer Support Agent',kind:'seat',group:'Office',hint:'Order lookup, complaints to QC',one:false,grantedBy:['own','opm'],grantable:true},
  {id:'facilities_staff',code:'fac',label:'Facilities Staff',kind:'label',group:'Office',hint:'A label only: no app pages',one:false,grantedBy:['own','opm'],grantable:true},
  {id:'content_ops_lead',code:'col',label:'Content Ops Lead',kind:'seat',group:'Office',hint:'Marketing and content pages',one:false,grantedBy:['own'],grantable:true},
  {id:'designer',code:'dsg',label:'Designer',kind:'seat',group:'Office',hint:'Design work and boards',one:false,grantedBy:['own'],grantable:true},
  {id:'printing_vendor',code:'ppv',label:'Primary Printing Vendor',kind:'partner',group:'Partner',hint:'Own print jobs only, no staff pages',one:true,grantedBy:['own'],grantable:true},
  {id:'denim_partner',code:'dnm',label:'Denim partner: main',kind:'partner',group:'Partner',hint:'Denim partner pages',one:false,grantedBy:['own'],grantable:false},
  {id:'denim_partner_accounts',code:'dna',label:'Denim partner: accounts',kind:'partner',group:'Partner',hint:'Denim partner accounts',one:false,grantedBy:['own'],grantable:false},
  {id:'denim_partner_restock',code:'dnr',label:'Denim partner: restock',kind:'partner',group:'Partner',hint:'Denim partner restock',one:false,grantedBy:['own'],grantable:false},
  {id:'qa_test',code:'qat',label:'QA Test',kind:'seat',group:'Office',hint:'Looks at pages for testing, saves nothing',one:false,grantedBy:['own'],grantable:false},
  {id:'paid_pr_approver',code:'xpr',label:'Paid PR approver',kind:'flag',group:'Management',hint:'Approves a paid PR request',one:false,grantedBy:['own'],grantable:true},
  {id:'scoring_admin',code:'xsc',label:'Scoring admin',kind:'flag',group:'Management',hint:'Changes the scoring settings',one:false,grantedBy:['own'],grantable:true}
]);
// Preparing a payroll and checking it must be two people. No override.
const ROL_CONFLICTS=_rolDeepFreeze([['ppr','pck']]);

function rolByCode(code){return ROL_TABLE.find(x=>x.code===code)||null;}
function rolById(id){return ROL_TABLE.find(x=>x.id===id)||null;}
function rolIsLabel(code){const x=rolByCode(code);return !!x&&x.kind==='label';}
// A missing, damaged or unknown value never grants anything and never throws. A label in a token is dropped.
function rolCodes(claims){
  const r=claims&&typeof claims==='object'?claims.r:null;
  return Array.isArray(r)?ROL_TABLE.filter(x=>x.kind!=='label'&&r.includes(x.code)).map(x=>x.code):[];
}
function rolHas(codes,...wanted){return Array.isArray(codes)&&wanted.some(w=>codes.includes(w)&&!rolIsLabel(w));}
// Nobody gives a role to themselves except an Owner. `self` is decided by the caller (the server: login AND employee id).
function rolCanGrant(granterCodes,targetCode,opts){
  const row=rolByCode(targetCode);
  if(!row||!row.grantable)return false;
  if(opts&&opts.self&&!rolHas(granterCodes,'own'))return false;
  return rolHas(granterCodes,...row.grantedBy);
}
function rolConflict(codes){return ROL_CONFLICTS.find(p=>p.every(c=>rolHas(codes,c)))||null;}

if(typeof module!=='undefined'&&module.exports){
  module.exports={ROL_TABLE,ROL_CONFLICTS,rolByCode,rolById,rolIsLabel,rolCodes,rolHas,rolCanGrant,rolConflict};
}
