/* Test helper (not a suite): the Stitching files over tests/po-entry-ui-kit.js, and POs that are cut and live. Shared by tests/stitch-core.test.js, stitch-save.test.js, ph-mod-stitching.test.js. */
'use strict';
const {boot,po2,NOW}=require('./po-entry-ui-kit');
const J=JSON.stringify,DAY=864e5,T=NOW-10*DAY;
const FILES=['js/gvd-core.js','js/gvd-io.js','js/production.js','js/por-core.js','js/po-registry.js','js/po-track.js','js/qc-steps.js','js/stitch-core.js','js/stitch-save.js','js/piece-core.js','js/stitch-money.js','js/stitch-book.js','js/urgent-core.js','js/urgent-save.js','js/ph-mod-stitching.js','js/ph-mod-urgent.js','js/stitch-accounts.js'];
// every login that is not one of the four of the accounts, and the test login
const OTHERS=[['uzaib','viewer',['cutting']],['haris','worker',['qc']],['faizan','packing',[]],['shahmeer','worker',[]],['umair','fulfillment',[]],['raees','store',[]],['abbas','worker',['washing']],['asghar','worker',['printing']],['arfat','manager',null],['sami','csr_lead',[]],['newcomer','worker',[]]].map(([u,role,stages])=>({uid:'x-'+u,u,name:u,role,stages,email:u+'@groovy.op'}));
const OWNER={uid:'o1',u:'afnan',name:'Afnan',role:'owner',stages:null,email:'afnan@groovy.op'},QA={uid:'qa',u:'claude',name:'Claude (QA)',role:'qa',qa:true,stages:[],email:'claude@groovy.op'};
// 60 S and 60 M, cut and live ten days ago
const live=(id,x)=>po2(Object.assign({id,ts:T-DAY,qty:120,sizes:{S:60,M:60},poStatus:'in_production',currentStage:'qc',cutAt:new Date(T).toISOString(),liveAt:T,cutQty:{S:60,M:60},cutEntry:{rev:1,committedAt:T,sizes:{S:60,M:60},split:{S:[60],M:[60]}}},x));
const pass=(id,po,purpose,x)=>Object.assign({id,poId:po,ts:T+3600000,date:new Date(T).toISOString().slice(0,10),gpType:'garments',gpReason:'process',purpose,dest:'Asghar Printing',expectReturn:true,totalUnits:120,items:[{size:'S',units:60,bundles:[]},{size:'M',units:60,bundles:[]}]},x);
const back=n=>({expectReturn:false,returnedQty:n===undefined?120:n,returnStatus:'Complete',closedAt:T+2*DAY,closedShort:n!==undefined&&n<120});
let seq=0;
const ev=(what,lot,sizes,x)=>Object.assign({id:'e'+(++seq),what,lot,day:new Date(NOW).toISOString().slice(0,10),at:NOW-1000+seq,by:'waqas',byName:'Waqas'},sizes?{sizes}:{},x);
// stitched and handed over in one go: two entries
const both=(lot,sizes,bad,x)=>['made','out'].map(w=>ev(w,lot,sizes,Object.assign({bad:bad||{}},x)));
async function kit(pos,o){
  const d=await boot(Object.assign({po:null,who:'waqas',extra:FILES},o)),a=d.a;
  (pos||[]).forEach(p=>{d.f.put('pos/'+p.id,p);a.ctx.allPOs.push(Object.assign(JSON.parse(J(p)),{fbKey:p.id}));});
  a.ctx.__p=(o&&o.passes)||[];a.run('_plibM=null;_plibPosOk=()=>true;allPasses=__p;_plibImg=u=>u||"";_posLoadAt=Date.now();_posLoadFailed=[];');
  a.run("if(typeof qaCanLook==='undefined')qaCanLook=()=>!!session&&session.qa===true;");
  // call(name, ...args): one function of the app with plain values
  d.call=(fn,...args)=>{a.ctx.__a=args;const r=a.run(fn+'(...__a)');return r===undefined?undefined:JSON.parse(J(r));};
  d.later=(fn,...args)=>{a.ctx.__a=args;return a.run(fn+'(...__a)');};
  d.st=(po,lot,passes)=>d.call('stcState',po,lot||'sew',passes||[]);
  return d;
}
module.exports={OTHERS,OWNER,QA,kit,live,pass,back,ev,both,T,DAY,NOW,J};
