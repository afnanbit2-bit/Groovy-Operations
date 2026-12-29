/* Shahmeer (sign-up account: role worker, stages [], no USER_DEFS row) sees what Haris sees in QC, and nothing more.
   Drives the REAL buildNav / More sheet (Recipe Directory link), posMyStages and the legacy PO "Go to stage" button (po-registry timeline),
   and the sign-up title (tests/signup-account.test.js holds the title). */
'use strict';
const harness=require('./harness');
const {suite}=harness;
const J=JSON.stringify;
const LS={getItem:()=>null,setItem(){},removeItem(){}};
const FILES=['js/shared.js','js/auth.js','js/embellishments.js','js/hrm.js','js/store.js','js/store-accounts.js','js/purchases-core.js','js/purchases.js','js/warehouse-returns.js','js/qc-dept.js','js/pos.js','js/po-registry.js'];
const HARIS={u:'haris',name:'Haris',role:'worker',email:'haris@groovy.op',canPO:false,canFabric:false,stages:['qc']};
const SHAH={u:'shahmeer',name:'Shahmeer',role:'worker',email:'shahmeer@groovy.op',canPO:false,canFabric:false,stages:[]};
const ABBAS={u:'abbas',name:'Abbas',role:'worker',email:'abbas@groovy.op',canPO:false,canFabric:false,stages:['washing']};
function boot(u){
  const b=harness.loadApp({files:FILES,currentPage:'dashboard',globals:{localStorage:LS}});
  b.run('session='+J(Object.assign({uid:'u-'+u.u},u)));
  b.run('buildNav()');
  return b;
}
module.exports=async function(){
  const s=suite('qc-shahmeer-parity');
  s.section('Recipe Directory link');
  const B={};for(const u of [HARIS,SHAH,ABBAS])B[u.u]=boot(u);
  const side=u=>/nav-recipe-directory/.test(B[u].el('sidebar').innerHTML||'');
  s.ok('Haris has the sidebar link',side('haris'));
  s.ok('Shahmeer has it too',side('shahmeer'));
  s.ok('Abbas (not QC) does not',!side('abbas'));
  const sheet=u=>{const mob=B[u].el('mob-nav').innerHTML||'';const re=/data-mob-id="more"[^>]*onclick="([^"]+)"/.exec(mob);if(!re)return null;B[u].run(re[1]);return /recipe-directory/.test(B[u].el('mob-sheet-items').innerHTML||'');};
  s.eq('More sheet: Shahmeer matches Haris',sheet('shahmeer'),sheet('haris'));

  s.section('legacy PO at the qc stage: Go to stage');
  const stagesOf=u=>J(B[u].run('posMyStages()'));
  s.eq('Haris works qc',stagesOf('haris'),'["qc"]');
  s.eq('Shahmeer works qc',stagesOf('shahmeer'),'["qc"]');
  s.eq('Abbas keeps only washing',stagesOf('abbas'),'["washing"]');
  const btn=(u,key)=>/Go to stage/.test(B[u].run("_porStageActions({currentStage:'"+key+"',fbKey:'PO-1',id:'PO-1'},'"+key+"')")||'');
  s.ok('Haris has Go to stage at qc',btn('haris','qc'));
  s.ok('Shahmeer has Go to stage at qc',btn('shahmeer','qc'));
  s.ok('Shahmeer has none at stitching (not his stage)',!btn('shahmeer','stitching'));
  s.ok('Abbas has none at qc',!btn('abbas','qc'));
  s.ok('session.stages is not mutated',J(B.shahmeer.run('session.stages'))==='[]');
  return s;
};
