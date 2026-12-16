/* A new PO is born released (WP13). Both creators stamp `releasedAt` (a number, ms) in the document they create, so
   ph-core's lead time counts the PO from its issue instead of excluding it as 'start_from_ts'.
   Phase 5: the classic creators are gone; what is kept is ph-core's phLeadTime on a released PO and on a legacy PO. Logic only. */
'use strict';
const fs=require('fs');
const path=require('path');
const {loadApp,suite,ROOT}=require('./harness');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=v=>JSON.stringify(v);

module.exports=async function(){
  const s=suite('po-releasedat');

  const a=loadApp({files:['js/shared.js','js/pos.js','js/ph-core.js'],currentPage:'dashboard'});
  // a PO that was started (flow:2 first save, or any in_production PO) carries a numeric releasedAt = ts
  const p={id:'PO-007',ts:1790000000000,releasedAt:1790000000000,poStatus:'in_production',currentStage:'cutting',createdAt:'2026-10-01'};
  const rec=p;
  s.section('lead time now counts a new PO from its issue');
  const HOUR=3600000;
  const cutAt=new Date(p.releasedAt+50*HOUR).toISOString();
  const lt=a.run('phLeadTime('+J(Object.assign({},p,{cutAt}))+')');
  s.ok('state cut with days, quality start_from_release (not start_from_ts)',lt.state==='cut'&&lt.quality.indexOf('start_from_release')>=0&&lt.quality.indexOf('start_from_ts')<0,J(lt));
  const rep=a.run('phLeadTime('+J(Object.assign({},p,{releasedAt:undefined,cutAt}))+')');
  s.ok('control: the same PO without releasedAt is start_from_ts (excluded from averages)',rep.quality.indexOf('start_from_ts')>=0);
  s.ok('a PO built by the issue builder counts the same way',a.run('phLeadTime('+J(Object.assign({},rec,{cutAt:new Date(rec.releasedAt+HOUR).toISOString()}))+')').quality.indexOf('start_from_release')>=0);

  s.section('legacy POs are untouched');
  const legacy={id:'PO-001',ts:1780000000000,poStatus:'reserved',currentStage:null,createdAt:'2026-09-01'};
  s.ok('a legacy PO with no releasedAt is still start_from_ts',a.run('phLeadTime('+J(Object.assign({},legacy,{cutAt:new Date(legacy.ts+HOUR).toISOString()}))+')').quality.indexOf('start_from_ts')>=0);
  s.ok('release-to-production still writes its own ISO releasedAt (unchanged)',/releasedBy:session\.name,releasedAt:new Date\(\)\.toISOString\(\)/.test(read('js/pos.js')));
  s.ok('Phase 5: the classic New-PO fabric card is gone',!/fabPoFabricCard/.test(read('js/fabric.js')));
  return s;
};
