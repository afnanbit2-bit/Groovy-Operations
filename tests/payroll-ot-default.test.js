/* Overtime "count from": the CODE DEFAULT is 'afterThreshold' (minute 31 onward), 19 Dec 2026. A missing, empty, null or invalid otCountFrom gives afterThreshold in
   the old engine, the Policy Engine card default equals it, 'shiftEnd' stays selectable and wins when stored, and a 7:45 pm exit on a 7:00 pm shift counts 15 minutes.
   The portal's twin is hrm-portal/tests/payroll.otDefault.test.ts (old == portal). Fake data only. Not proven: the live policy document (it stores afterThreshold). */
'use strict';
const fs=require('fs');
const path=require('path');
const SH=require('../js/hrm-shifts.js');
const {suite}=require('./harness');

module.exports=async function(){
  const s=suite('payroll-ot-default');
  const BASE={workingDaysPerMonth:26,defaultShiftStart:'09:00',defaultShiftEnd:'17:00',shiftTemplatesActive:true,overtimeActive:true,overtimeFrom:'2026-12-01',otDailyCapMinutes:720};
  const cf=v=>SH.hshiftPolicy(Object.assign({},BASE,v===undefined?{}:{otCountFrom:v})).ot.countFrom;
  s.section('missing / invalid -> afterThreshold');
  [undefined,'',null,'never',5,{},[],NaN].forEach((v,i)=>s.eq('otCountFrom bad value #'+i+' -> afterThreshold',cf(v),'afterThreshold'));
  s.eq('hshiftPolicy(undefined / {}) -> afterThreshold',[SH.hshiftPolicy(undefined).ot.countFrom,SH.hshiftPolicy({}).ot.countFrom].join(),'afterThreshold,afterThreshold');
  s.eq('HSHIFT_OT_DEFAULTS says afterThreshold',/HSHIFT_OT_DEFAULTS=\{[^}]*countFrom:'afterThreshold'/.test(fs.readFileSync(path.join(__dirname,'..','js','hrm-shifts.js'),'utf8')),true);
  s.section('stored values win; shiftEnd stays selectable');
  s.eq('stored afterThreshold',cf('afterThreshold'),'afterThreshold');
  s.eq('stored shiftEnd',cf('shiftEnd'),'shiftEnd');
  s.section('the Policy Engine card default equals the engine default');
  const src=fs.readFileSync(path.join(__dirname,'..','js','hrm.js'),'utf8');
  const card=(src.match(/\{key:'otCountFrom'[^\n]*\},?\n/)||[''])[0];
  s.ok('card def is afterThreshold and both options are offered',/def:'afterThreshold'\}/.test(card)&&/options:\['shiftEnd','afterThreshold'\]/.test(card),card.slice(0,80));
  s.ok('the card desc does not call shiftEnd the default',!/shiftEnd[^.]*default/i.test(card.replace(/afterThreshold \(the default\)/,'')),'');
  s.section('the day: a 7:45 pm exit on a 7:00 pm shift');
  const emp={_id:'c',id:'c',name:'Cutting A',department:'Cutting',paygrade:'P1',basicSalary:26000,status:'active',designation:'Tester'};
  const P=out=>[['09:00','in'],[out,'out']].map(x=>({time:x[0],type:x[1]}));
  const day=(v,out)=>SH.hshiftComputeOt(emp,'2026-12-07',P(out),SH.hshiftPolicy(Object.assign({},BASE,v===undefined?{}:{otCountFrom:v})),true).minutes;
  s.eq('absent otCountFrom: 7:45 pm counts 15',day(undefined,'19:45'),15);
  s.eq('absent otCountFrom: 7:30 pm and 7:31 pm are nothing',day(undefined,'19:30')+day(undefined,'19:31'),0);
  s.eq('invalid otCountFrom behaves as absent: 7:45 pm counts 15',day('never','19:45'),15);
  s.eq('stored shiftEnd: 7:45 pm counts 45',day('shiftEnd','19:45'),45);
  s.eq('stored afterThreshold: 7:45 pm counts 15',day('afterThreshold','19:45'),15);
  return s;
};
