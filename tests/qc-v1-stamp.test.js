/* QC flow v1, 1 Jan 2027 decisions (pure logic, js/qc-flow.js): the roster keyed by EMPLOYEE, the PIN stamp check (missing / expired / wrong login / wrong person),
   who may set a PIN (the QC manager's own: ops manager or owner only), the bundle rule for a new lot, the bell recipients by role, the due date counted from the
   first lot. Each rule has a source break that must fail its named check. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const {suite}=harness;
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
module.exports=async function(){
  const s=suite('qc-v1-stamp');
  const load=mut=>{const a=harness.loadApp({files:[]});
    for(const f of ['js/ph-core.js','js/qc-flow.js']){let src=read(f);if(mut&&mut[f])src=mut[f](src);vm.runInContext(src,a.ctx,{filename:f});}
    return a;};
  const a=load();
  const J=x=>JSON.parse(a.run('JSON.stringify('+x+')'));
  const NOW=1800000000000;
  const pay=(id,station,over)=>Object.assign({employeeId:id,name:id.replace('EMP-PLACEHOLDER-','').replace(/^./,c=>c.toUpperCase()),role:id.endsWith('faizan')||id.endsWith('basit')||id.endsWith('fawad')?'packing':(id.endsWith('shahmeer')?'qc_manager':'qc_checker'),station:station,iat:NOW-1000,exp:NOW+299000},over||{});
  const chk=(p,station,req)=>J('qcfStampCheck('+JSON.stringify(p)+',{station:'+JSON.stringify(station)+',now:'+NOW+',required:'+(req===false?'false':'true')+'})');

  s.section('roster (employee ids, placeholders)');
  const ids=J('qcfEmployeeIds()');
  s.eq('seven people: Haris, Rida, Usman, Shahmeer, Faizan, Basit, Fawad',ids.join(','),'EMP-PLACEHOLDER-haris,EMP-PLACEHOLDER-rida,EMP-PLACEHOLDER-usman,EMP-PLACEHOLDER-shahmeer,EMP-PLACEHOLDER-faizan,EMP-PLACEHOLDER-basit,EMP-PLACEHOLDER-fawad');
  s.ok('every id is labelled a placeholder (no real id is invented)',ids.every(i=>/^EMP-PLACEHOLDER-[a-z]+$/.test(i)));
  s.ok('roles are qc_checker / packing / qc_manager only',J('qcfEmployeeIds().map(function(i){return qcfPerson(i).role;})').every(r=>['qc_checker','packing','qc_manager'].indexOf(r)>-1));
  s.ok('lookups are own-property only: constructor / __proto__ / unknown are nobody',a.run('qcfPerson("constructor")===null&&qcfPerson("__proto__")===null&&qcfPerson("EMP-017")===null&&qcfPerson(null)===null'));
  s.ok('a person is a copy: changing it does not change the roster',a.run('(function(){const p=qcfPerson("EMP-PLACEHOLDER-haris");p.name="X";p.stations.push("packing");return qcfPerson("EMP-PLACEHOLDER-haris").name==="Haris"&&qcfPerson("EMP-PLACEHOLDER-haris").stations.length===1;})()'));
  s.ok('the roster is frozen',a.run('Object.isFrozen(QCF_ROSTER)&&Object.isFrozen(QCF_ROSTER["EMP-PLACEHOLDER-haris"])'));
  s.ok('checkers work under QC Team, packers under Packing Team, the QC manager under QC Team and own login',a.run('qcfMayActUnder("EMP-PLACEHOLDER-haris","qcteam")&&!qcfMayActUnder("EMP-PLACEHOLDER-haris","packing")&&qcfMayActUnder("EMP-PLACEHOLDER-basit","packing@groovy.op")&&!qcfMayActUnder("EMP-PLACEHOLDER-basit","qcteam")&&qcfMayActUnder("EMP-PLACEHOLDER-shahmeer","shahmeer")&&qcfMayActUnder("EMP-PLACEHOLDER-shahmeer","qcteam")'));
  s.ok('the two station logins exist: may record, may not close, stamp required',a.run('["qcteam","packing"].every(function(u){return qcfCanRecord(u)&&!qcfCanCloseFull(u)&&qcfStampRequired(u)&&qcfIsQcFloor(u);})'));
  s.ok('a checker login needs a stamp; a manager login and owners do not',a.run('qcfStampRequired("haris")&&!qcfStampRequired("shahmeer")&&!qcfStampRequired("mustafa")&&!qcfStampRequired("afnan")&&!qcfStampRequired("claude")'));

  s.section('the stamp check on every save');
  let r=chk(null,'qcteam');
  s.ok('missing stamp is refused where one is required',r.ok===false&&/PIN/.test(r.error),r.error);
  r=J('qcfStampCheck(undefined,{station:"shahmeer",now:'+NOW+',required:false})');
  s.ok('missing stamp is fine for a manager\'s own login',r.ok&&r.none===true&&r.person===null);
  r=chk(pay('EMP-PLACEHOLDER-haris','qcteam'),'qcteam');
  s.ok('a good stamp: person, "Haris (QC Team)", tag',r.ok&&r.person.employeeId==='EMP-PLACEHOLDER-haris'&&r.byName==='Haris (QC Team)'&&r.tag==='[emp EMP-PLACEHOLDER-haris]',JSON.stringify(r));
  r=chk(pay('EMP-PLACEHOLDER-basit','packing'),'packing');
  s.eq('a packer on the Packing Team',r.byName,'Basit (Packing Team)');
  r=chk(pay('EMP-PLACEHOLDER-shahmeer','shahmeer'),'shahmeer');
  s.eq('the QC manager on their own login has no suffix',r.byName,'Shahmeer');
  r=chk(pay('EMP-PLACEHOLDER-haris','qcteam',{exp:NOW}),'qcteam');
  s.ok('an expired stamp is refused (exp must be after now)',!r.ok&&/run out|PIN/.test(r.error),r.error);
  r=chk(pay('EMP-PLACEHOLDER-haris','qcteam',{iat:NOW+120000}),'qcteam');
  s.ok('a stamp from the future is refused',!r.ok);
  r=chk(pay('EMP-PLACEHOLDER-haris','packing'),'packing');
  s.ok('a person under the wrong login (Haris on Packing Team) is refused',!r.ok&&/does not work under/.test(r.error),r.error);
  r=chk(pay('EMP-PLACEHOLDER-haris','qcteam'),'packing');
  s.ok('a stamp made on QC Team used on Packing Team is refused ("another login")',!r.ok&&/another login/.test(r.error),r.error);
  r=chk(pay('EMP-PLACEHOLDER-haris','qcteam',{name:'Someone'}),'qcteam');
  s.ok('a stamp whose name does not match the roster is refused',!r.ok);
  r=chk(pay('EMP-PLACEHOLDER-haris','qcteam',{role:'qc_manager'}),'qcteam');
  s.ok('a stamp whose role does not match the roster is refused',!r.ok);
  r=chk({employeeId:'EMP-999',name:'X',role:'qc_checker',station:'qcteam',iat:NOW-1,exp:NOW+5},'qcteam');
  s.ok('a person who is not on the roster is refused',!r.ok);
  s.ok('junk payloads are refused, never thrown',['"x"','42','[]','{}','{"employeeId":7}'].every(p=>J('qcfStampCheck('+p+',{station:"qcteam",now:'+NOW+',required:true})').ok===false));
  s.ok('the QC manager\'s tag fits the 200-character note with a long note',a.run('(function(){const t=qcfStampTag("EMP-PLACEHOLDER-shahmeer");return t.length<40;})()'));
  const b1=load({'js/qc-flow.js':x=>x.replace("qcfUserKey(payload.station)!==qcfUserKey(a.station)","false").replace("if(!qcfMayActUnder(p.employeeId,a.station))","if(false)")});
  s.ok('break: ignoring the login on the stamp is caught',b1.run('qcfStampCheck('+JSON.stringify(pay('EMP-PLACEHOLDER-haris','qcteam'))+',{station:"packing",now:'+NOW+',required:true}).ok')===true&&J('qcfStampCheck('+JSON.stringify(pay('EMP-PLACEHOLDER-haris','qcteam'))+',{station:"packing",now:'+NOW+',required:true})').ok===false);
  const b2=load({'js/qc-flow.js':x=>x.replace("!(payload.exp>a.now)","false")});
  s.ok('break: ignoring expiry is caught',b2.run('qcfStampCheck('+JSON.stringify(pay('EMP-PLACEHOLDER-haris','qcteam',{exp:NOW}))+',{station:"qcteam",now:'+NOW+',required:true}).ok')===true);

  s.section('who may set or reset a PIN (by employee)');
  const cm=(by,id)=>a.run('qcfCanManagePin("'+by+'","'+id+'")');
  s.ok('the QC manager may for a checker and for a packer',cm('shahmeer','EMP-PLACEHOLDER-haris')&&cm('shahmeer','EMP-PLACEHOLDER-faizan'));
  s.ok('the QC manager may NOT for the QC manager (their own PIN)',!cm('shahmeer','EMP-PLACEHOLDER-shahmeer'));
  s.ok('the ops manager and both owners may for the QC manager',cm('mustafa','EMP-PLACEHOLDER-shahmeer')&&cm('afnan','EMP-PLACEHOLDER-shahmeer')&&cm('ammar','EMP-PLACEHOLDER-shahmeer'));
  s.ok('a checker, a station and the QA account may for nobody',['haris','faizan','qcteam','packing','claude','arfat'].every(u=>!cm(u,'EMP-PLACEHOLDER-haris')));
  s.ok('nobody may for a person who is not on the roster',!cm('afnan','EMP-017'));
  s.ok('qcfPinReset follows it: the QC manager cannot reset the QC manager record',a.run('!qcfPinReset({employeeId:"EMP-PLACEHOLDER-shahmeer",hash:"x"},"shahmeer",1).ok&&qcfPinReset({employeeId:"EMP-PLACEHOLDER-shahmeer",hash:"x"},"mustafa",1).ok&&qcfPinReset({employeeId:"EMP-PLACEHOLDER-shahmeer",hash:"x"},"afnan",1).ok'));
  const b3=load({'js/qc-flow.js':x=>x.replace("if(p.role!=='qc_manager')return true;","return true;")});
  s.ok('break: the QC manager resetting their own PIN is caught',b3.run('qcfCanManagePin("shahmeer","EMP-PLACEHOLDER-shahmeer")')===true);

  s.section('bundle number on every new lot (flow 2)');
  const bo=(flow,bundles,sizes)=>J('qcfLotBundlesOk('+flow+','+JSON.stringify(bundles)+','+JSON.stringify(sizes)+')');
  const good=[{id:'B1',size:'S',qty:10},{id:'B2',size:'M',qty:12}];
  s.ok('a flow 2 lot with bundles passes',bo(2,good,{S:10,M:12}).ok===true);
  s.ok('no bundles / empty list / not a list is refused for flow 2',[undefined,null,[],'B1',{}].every(b=>{const x=bo(2,b===undefined?null:b,{S:1});return x.ok===false&&/bundle numbers/.test(x.error);}));
  s.ok('a repeated bundle number is refused',!bo(2,[{id:'B1',size:'S',qty:1},{id:'B1',size:'S',qty:1}],{S:2}).ok);
  s.ok('a bundle with no id, no size or a bad quantity is refused',[{id:'',size:'S',qty:1},{id:'B',size:'',qty:1},{id:'B',size:'S',qty:0},{id:'B',size:'S',qty:1.5},null].every(b=>!bo(2,[b],{S:1}).ok));
  s.ok('a bundle of a size that is not in the lot is refused',!bo(2,[{id:'B1',size:'XL',qty:1}],{S:1}).ok);
  s.ok('more than 60 bundles are refused (the rules: at most 60)',!bo(2,Array.from({length:61},(_,i)=>({id:'B'+i,size:'S',qty:1})),{S:61}).ok&&bo(2,Array.from({length:60},(_,i)=>({id:'B'+i,size:'S',qty:1})),{S:60}).ok);
  s.ok('legacy (no flow) and flow 1 keep the by-size path: ok, legacy, even with no bundles',[undefined,1,0,'2',null].every(f=>{const x=J('qcfLotBundlesOk('+(f===undefined?'undefined':JSON.stringify(f))+',null,{S:1})');return x.ok===true&&x.legacy===true;}));
  const b4=load({'js/qc-flow.js':x=>x.replace("if(flow!==2)return{ok:true,legacy:true,error:''};","return{ok:true,legacy:true,error:''};")});
  s.ok('break: no bundle rule at all is caught',b4.run('qcfLotBundlesOk(2,null,{}).ok')===true);

  s.section('bells by role');
  s.eq('QC manager, Operations Manager and both owners, in that order',J('qcfBellRecipients()').join(','),'shahmeer,mustafa,afnan,ammar');
  s.eq('the closer is left out',J('qcfBellRecipients("shahmeer")').join(','),'mustafa,afnan,ammar');
  s.ok('stations, checkers and the QA account get none',J('qcfBellRecipients()').every(u=>['qcteam','packing','haris','faizan','claude'].indexOf(u)<0));

  s.section('due date counts from the first lot; no lot = no due date');
  s.eq('first lot Mon 4 Jan +3 working days = Thu 7 Jan',a.run('qcfDueDate("2027-01-04")'),'2027-01-07');
  s.eq('no lot yet: no due date (no fallback)',a.run('String(qcfDueDate(null))+"|"+String(qcfDueDate(undefined))'),'null|null');
  s.eq('an empty or junk first-lot day: no due date',a.run('String(qcfDueDate(""))+"|"+String(qcfDueDate("junk"))'),'null|null');
  s.eq('a timestamp works as the first lot',a.run('qcfDueDate(Date.UTC(2027,0,4,3,0))'),'2027-01-07');
  s.eq('the policy delay target still applies',a.run('qcfDueDate("2027-01-04",{delayTargetDays:1})'),'2027-01-05');
  const ns=J('qcfDueStatus(null,"2027-01-20")');
  s.ok('status with no lot: not_started, no due, no days left, never late',ns.status==='not_started'&&ns.due===null&&ns.daysLeft===null&&ns.label==='Starts when the first lot arrives',JSON.stringify(ns));
  const st=J('qcfDueStatus("2027-01-05","2027-01-08")');
  s.ok('status: amber counts from the first lot; due is first lot + 3',st.status==='amber'&&st.due==='2027-01-08',JSON.stringify(st));
  s.eq('status: 7 calendar days after the first lot is red',J('qcfDueStatus("2027-01-04","2027-01-11")').status,'red');
  s.eq('status: red stuck-after days come from the policy, counted from the first lot',J('qcfDueStatus("2027-01-04","2027-01-09",{stuckDays:5})').status,'red');
  const b5=load({'js/qc-flow.js':x=>x.replace("return f?qcfAddWorkdays(f,","return (f||'2027-01-01')?qcfAddWorkdays(f||'2027-01-01',")});
  s.ok('break: a fallback day when there is no lot is caught',b5.run('String(qcfDueDate(null))')!=='null');
  return s;
};
