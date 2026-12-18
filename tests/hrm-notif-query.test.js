/* hrm_notifications reads are locked by firestore.rules (hnForMe). js/hrm.js _hrmLoadNotifs must ask only constrained queries for non-owners.
   Fake names and rows only. Rule proof for the same query shapes: tests/rules-emulator-hrm-portal.js. */
'use strict';
const {loadApp,suite}=require('./harness');
const {makeDb}=require('./hrm-fake-db');
const QUIET={log(){},warn(){},error(){},info(){}};
const ROWS={
  a:{createdAt:5,forUser:'waqas',title:'a'},b:{createdAt:9,forRole:'all',title:'b'},c:{createdAt:7,forRole:'worker',title:'c'},
  d:{createdAt:3,forRole:'manager',title:'d'},e:{createdAt:8,forUser:'other',title:'e'},f:{createdAt:2,forRole:'owner_manager',title:'f'},g:{createdAt:1,forRole:'store',title:'g'}
};
function rig(sess){
  const db=makeDb(Object.fromEntries(Object.entries(ROWS).map(([k,v])=>['hrm_notifications/'+k,v])));
  const seen=[],orig=db.api.getDocs;
  const globals=Object.assign({},db.api,{console:QUIET,getDocs:q=>{seen.push(JSON.stringify(q.wh||[]));return orig(q);}});
  const app=loadApp({files:['js/hrm.js'],session:sess,currentPage:'hrm-advances',globals});
  return{app,seen};
}
const S=(u,role)=>({uid:'u-'+u,u,name:u,role,title:'t',email:u+'@groovy.op'});
module.exports=async function(){
  const s=suite('hrm-notif-query');
  s.section('plan');
  const plan=async(sess)=>JSON.parse(await rig(sess).app.run('JSON.stringify(_hrmNotifPlan(session))'));
  s.eq('owner reads full',(await plan(S('afnan','owner'))).full,true);
  s.eq('QA reads full',(await plan(S('claude','qa'))).full,true);
  const w=await plan(S('waqas','worker'));
  s.ok('worker: forUser + all + worker only',!w.full&&w.user==='waqas'&&w.roles.join()==='all,worker');
  const m=await plan(S('arfat','manager'));
  s.ok('manager: all, manager, owner_manager',m.roles.join()==='all,manager,owner_manager');
  s.eq('store: all, store',(await plan(S('raees','store'))).roles.join(),'all,store');
  s.eq('other role: all only',(await plan(S('faizan','packing'))).roles.join(),'all');
  s.section('load');
  const r=rig(S('waqas','worker'));
  await r.app.run('loadHRMSession4Data()');
  const ids=await r.app.run("allHRMNotifs.map(n=>n._id).join()");
  s.eq('worker gets own, all, worker rows newest first, merged by id',ids,'b,c,a');
  s.ok('every worker query is constrained (no unfiltered read of the collection)',r.seen.filter(x=>x.includes('forUser')||x.includes('forRole')).length===3);
  const o=rig(S('afnan','owner'));
  await o.app.run('loadHRMSession4Data()');
  s.eq('owner gets every row, newest first',await o.app.run("allHRMNotifs.map(n=>n._id).join()"),'b,e,c,a,d,f,g');
  return s.done?s.done():s;
};
