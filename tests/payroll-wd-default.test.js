/* Working days per month: the FALLBACK is 26 (Dec 2026, approved by Ammar; it was 30). A stored positive number always wins (a stored 30 stays 30).
   Held here: the old app's three readers (pcorePolicy, hshiftPolicy, _computeOneRow's divisor) agree on 26 when the policy has no usable value
   (missing, 0, null, NaN, negative, text) and return the stored value otherwise. The portal's twin is hrm-portal/tests/payroll.wdDefault.test.ts.
   Fake data only. Not proven: the live policy document. */
'use strict';
const fs=require('fs');
const path=require('path');
const {loadApp,suite}=require('./harness');
const SH=require('../js/hrm-shifts.js');

module.exports=async function(){
  const s=suite('payroll-wd-default');
  const app=loadApp({files:['js/hrm.js'],session:{uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'},currentPage:'dashboard',
    globals:{hrmPolicies:{},allEmployees:[],allPayslips:[],allPayrollRuns:[],allLoans:[],allAdvances:[],_icon:()=>''}});
  require('vm').runInContext(fs.readFileSync(path.join(__dirname,'..','js','payroll-core.js'),'utf8'),app.ctx,{filename:'payroll-core.js'});
  const F=app.ctx;
  const BAD=[undefined,0,null,NaN,-4,'x',{},[]];
  const emp={_id:'e1',basicSalary:26000,payType:'fixed',cycle:'monthly'};
  s.section('the fallback is 26 in every old-app reader');
  s.eq('pcorePolicy(undefined / {}) -> 26',[F.pcorePolicy(undefined).workingDaysPerMonth,F.pcorePolicy({}).workingDaysPerMonth].join(),'26,26');
  s.eq('hshiftPolicy(undefined / {}) -> 26',[SH.hshiftPolicy(undefined).workingDays,SH.hshiftPolicy({}).workingDays].join(),'26,26');
  s.ok('the shipped HRM_DEFAULT_POLICIES say 26',/HRM_DEFAULT_POLICIES=\{\s*workingDaysPerMonth:26,/.test(fs.readFileSync(path.join(__dirname,'..','js','hrm.js'),'utf8')),'');
  BAD.forEach((v,i)=>{
    s.eq('bad value #'+i+' -> pcorePolicy 26',F.pcorePolicy({workingDaysPerMonth:v}).workingDaysPerMonth,26);
    s.eq('bad value #'+i+' -> hshiftPolicy 26',SH.hshiftPolicy({workingDaysPerMonth:v}).workingDays,26);
  });
  s.section('a stored value wins');
  s.eq('stored 26 -> 26',[F.pcorePolicy({workingDaysPerMonth:26}).workingDaysPerMonth,SH.hshiftPolicy({workingDaysPerMonth:26}).workingDays].join(),'26,26');
  s.eq('stored 30 -> 30',[F.pcorePolicy({workingDaysPerMonth:30}).workingDaysPerMonth,SH.hshiftPolicy({workingDaysPerMonth:30}).workingDays].join(),'30,30');
  s.eq('pcorePolicy stays idempotent on 26',F.pcorePolicy(F.pcorePolicy({})).workingDaysPerMonth,26);
  s.section('the pay divisor: a policy with no value divides by 26, a stored 30 by 30');
  const per=F._payPeriodOf('monthly','2026-11-15');
  const rate=p=>F._computeOneRow(emp,{present:26,late:0,absent:0},p,per).dailyRate;
  s.eq('no working days stored -> basic / 26',rate({}),1000);
  s.eq('0 stored -> basic / 26',rate({workingDaysPerMonth:0}),1000);
  s.eq('26 stored -> basic / 26',rate({workingDaysPerMonth:26}),1000);
  s.eq('30 stored -> basic / 30 (rounded as the engine rounds it)',rate({workingDaysPerMonth:30})===Math.round(26000/30)||rate({workingDaysPerMonth:30})===26000/30,true);
  return s;
};
