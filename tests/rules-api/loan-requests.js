const fs=require('fs'),os=require('os');
const tok=JSON.parse(fs.readFileSync(os.homedir()+'/.config/configstore/firebase-tools.json')).tokens.access_token;
const DB='/databases/(default)/documents/';
const A=(u,x)=>({uid:'u_'+u,token:{email:u+'@groovy.op',email_verified:true,...(x||{})}});
const lim={employeeId:'e1',grade:'P2',ok:true,maxAmount:60000,maxMonths:9,cap:8000,interestPct:0,basisAmount:40000,basisKind:'basic'};
const mocks=[
 {function:'get',args:[{exactValue:DB+'employees/e1'}],result:{value:{data:{username:'danish',status:'active',loanBalance:0}}}},
 {function:'get',args:[{exactValue:DB+'employees/e2'}],result:{value:{data:{username:'other',status:'active',loanBalance:5000}}}},
 {function:'get',args:[{exactValue:DB+'loan_limits/e1'}],result:{value:{data:lim}}},
 {function:'get',args:[{exactValue:DB+'loan_limits/e2'}],result:{value:{data:{...lim,employeeId:'e2'}}}}];
const base=()=>({id:'l1',requestNote:'',employeeId:'e1',employeeName:'Danish',startMonth:'',endMonth:'',reason:'Medical bills',approvedBy:'',approvedAt:null,status:'pending',paidVia:'',paidOn:'',remainingBalance:48000,paymentHistory:[],notes:'',eligibility:{ok:true,reasons:[]},override:null,requestedBy:'danish',requestedByName:'Danish',requestedAt:Date.now(),createdVia:'policy',calcInstallment:8000,calcMonths:6,gradeAtApproval:'P2',principal:48000,interestAmount:0,totalAmount:48000,monthlyDeduction:8000,totalMonths:6,basisAmount:40000,basisKind:'basic'});
const cases=[],names=[];
function c(name,exp,path,who,d,method='create',old,x){names.push(name);const o={functionMocks:mocks,expectation:exp,request:{method,path:DB+path,auth:A(who,x),time:new Date().toISOString()}};if(d)o.request.resource={data:d};if(old)o.resource={data:old};cases.push(o);}
const R='loan_requests/e1';
c('worker requests within limits','ALLOW',R,'danish',base());
c('worker via empId token','ALLOW',R,'someone',{...base(),requestedBy:'someone'},'create',null,{empId:'e1'});
c('over maxAmount','DENY',R,'danish',{...base(),principal:70000,totalAmount:70000,remainingBalance:70000,calcInstallment:8000,monthlyDeduction:8000});
c('more months than allowed','DENY',R,'danish',{...base(),calcMonths:10,totalMonths:10,calcInstallment:4800,monthlyDeduction:4800});
c('installment over cap','DENY',R,'danish',{...base(),calcInstallment:9000,monthlyDeduction:9000});
c('grade mismatch','DENY',R,'danish',{...base(),gradeAtApproval:'P5'});
c('basis mismatch','DENY',R,'danish',{...base(),basisAmount:90000});
c('interest not matching policy (0%)','DENY',R,'danish',{...base(),interestAmount:5000,totalAmount:53000,remainingBalance:53000});
c('existing loan balance','DENY','loan_requests/e2','other',{...base(),employeeId:'e2',requestedBy:'other'},'create',null,{empId:'e2'});
c('doc id differs from employeeId','DENY','loan_requests/e2','danish',base(),'create',null,{empId:'e1'});
c("another worker's id",'DENY',R,'danish',{...base(),employeeId:'e2'});
c('active status','DENY',R,'danish',{...base(),status:'active',approvedAt:5});
c('approvedAt','DENY',R,'danish',{...base(),approvedAt:5});
c('override','DENY',R,'danish',{...base(),override:{by:'x'}});
c('extra key','DENY',R,'danish',{...base(),approvedByU:'danish'});
c('stale requestedAt','DENY',R,'danish',{...base(),requestedAt:Date.now()-3600000});
c('worker updates request','DENY',R,'danish',{...base(),reason:'changed reason'},'update',base());
c('worker deletes own request','ALLOW',R,'danish',null,'delete',base(),{empId:'e1'});
c("worker deletes another's request",'DENY','loan_requests/e2','danish',null,'delete',base(),{empId:'e1'});
c('mustafa rejects pending','ALLOW',R,'mustafa',{...base(),status:'rejected',rejectedBy:'mustafa',rejectedAt:5,rejectReason:'x'},'update',base());
c('mustafa edits figures','DENY',R,'mustafa',{...base(),principal:1},'update',base());
c('arfat rejects','DENY',R,'arfat',{...base(),status:'rejected',rejectedBy:'arfat',rejectedAt:5},'update',base());
c('ammar reads','ALLOW',R,'ammar',null,'get',base());
c('worker reads own','ALLOW',R,'danish',null,'get',base(),{empId:'e1'});
c('worker reads other','DENY','loan_requests/e2','danish',null,'get',{...base(),employeeId:'e2'},{empId:'e1'});
const L='loan_limits/e1',ld={...lim,updatedAt:Date.now(),updatedBy:'ammar'};
c('ammar writes limits','ALLOW',L,'ammar',ld);
c('mustafa writes limits','ALLOW',L,'mustafa',{...ld,updatedBy:'mustafa'});
c('worker writes own limits','DENY',L,'danish',{...ld,updatedBy:'danish',maxAmount:9999999},'create',null,{empId:'e1'});
c('arfat writes limits','DENY',L,'arfat',{...ld,updatedBy:'arfat'});
c('limits bad grade','DENY',L,'ammar',{...ld,grade:'P9'});
c('limits wrong updatedBy','DENY',L,'ammar',{...ld,updatedBy:'x'});
c('worker reads own limits','ALLOW',L,'danish',null,'get',ld,{empId:'e1'});
c('worker reads others limits','DENY','loan_limits/e2','danish',null,'get',ld,{empId:'e1'});
c('worker creates loans doc directly','DENY','loans/l1','danish',base());
c('ammar creates pending loan (unchanged)','ALLOW','loans/l1','ammar',{...base(),requestedBy:'ammar'});
(async()=>{for(const f of process.argv.slice(2)){
 const r=await(await fetch('https://firebaserules.googleapis.com/v1/projects/groovy-gatepass:test',{method:'POST',headers:{Authorization:'Bearer '+tok,'Content-Type':'application/json'},body:JSON.stringify({source:{files:[{name:'firestore.rules',content:fs.readFileSync(f,'utf8')}]},testSuite:{testCases:cases}})})).json();
 if(r.error){console.log(f,JSON.stringify(r.error).slice(0,400));continue;}
 let bad=0;r.testResults.forEach((x,i)=>{const ok=(cases[i].expectation==='ALLOW')===(x.state==='SUCCESS')||x.state==='SUCCESS';if(x.state!=='SUCCESS'){bad++;console.log('UNEXPECTED',names[i],cases[i].expectation,JSON.stringify(x.debugMessages||x.errorPosition||'').slice(0,200));}});
 console.log(f,cases.length,'cases,',bad,'unexpected');}})();
