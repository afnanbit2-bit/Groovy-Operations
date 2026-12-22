const fs=require('fs'),os=require('os');
const tok=JSON.parse(fs.readFileSync(os.homedir()+'/.config/configstore/firebase-tools.json')).tokens.access_token;
const DB='/databases/(default)/documents/';const A=u=>({uid:'u_'+u,token:{email:u+'@groovy.op',email_verified:true}});
const pol=(extra,drop)=>{const d={leaveActive:true,leaveFrom:'2027-01-01',leaveYearStart:'01-01',leaveDaysAnnual:20,leaveDaysCasual:5,leaveDaysSick:10,leaveHalfDayValue:0.5,leaveHalfDayMonthlyCap:2,leaveAutoDeduct:true,leaveAnnualAfterMonths:12,leaveHolidays:[],updatedAt:Date.now(),...extra};if(drop)delete d[drop];return d;};
const P=(exp,u,d,m='update',id='leave')=>({expectation:exp,request:{method:m,path:DB+'hrm_policy_public/'+id,auth:A(u),time:new Date().toISOString(),resource:{data:d}}});
const adv={employeeId:'e1',employeeName:'D',amount:5000,reason:'x',requestedBy:'mustafa',requestedAt:1,status:'pending',approvedBy:'',approvedAt:0,monthDeductionPlan:1,remainingBalance:5000};
const W=(exp,u,m)=>({expectation:exp,request:{method:m,path:DB+'advance_requests/a1',auth:A(u),time:new Date().toISOString(),resource:{data:{...adv,status:m==='update'?'approved':'pending'}}},...(m==='update'?{resource:{data:adv}}:{})});
const R=(exp,u)=>({expectation:exp,request:{method:'get',path:DB+'advance_requests/a1',auth:A(u),time:new Date().toISOString()},resource:{data:adv}});
const cases=[P('ALLOW','ammar',pol()),P('ALLOW','ammar',pol({},'leaveAnnualAfterMonths')),P('DENY','ammar',pol({leaveAnnualAfterMonths:99})),P('DENY','mustafa',pol()),
 W('ALLOW','ammar','update'),W('ALLOW','mustafa','update'),W('ALLOW','mustafa','create'),W('DENY','arfat','update'),W('DENY','arfat','create'),R('ALLOW','arfat'),R('ALLOW','mustafa')];
const names=['owner saves worker leave copy with new key','... without the key (optional)','... key 99','mustafa cannot save leave copy','ammar approves advance','mustafa approves advance','mustafa creates advance','arfat approves advance','arfat creates advance','arfat still reads advances','mustafa reads advances'];
(async()=>{for(const f of process.argv.slice(2)){const r=await(await fetch('https://firebaserules.googleapis.com/v1/projects/groovy-gatepass:test',{method:'POST',headers:{Authorization:'Bearer '+tok,'Content-Type':'application/json'},body:JSON.stringify({source:{files:[{name:'firestore.rules',content:fs.readFileSync(f,'utf8')}]},testSuite:{testCases:cases}})})).json();
 if(r.error){console.log(JSON.stringify(r.error).slice(0,200));continue;}
 console.log(f);r.testResults.forEach((x,i)=>console.log(' ',x.state==='SUCCESS'?'as expected':'UNEXPECTED',cases[i].expectation,names[i]));}})();
