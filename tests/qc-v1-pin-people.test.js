/* QC flow v1: qcv1PinPeople + qcv1PinAdmin.people (js/qc-v1-pin.js), the by-name picker list for the PINs setup screen. The list comes from the server's
   `people` action (roster people only); the screen never reads the private `employees` collection. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness');
const {suite}=harness;
module.exports=async function(){
  const s=suite('qc-v1-pin-people');
  const a=harness.loadApp({files:[]});
  for(const f of ['js/ph-core.js','js/qc-flow.js','js/qc-v1-pin.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'..',f),'utf8'),a.ctx,{filename:f});
  const run=(rows)=>JSON.parse(a.run('JSON.stringify(qcv1PinPeople('+JSON.stringify(rows)+'))'));
  const J=x=>JSON.stringify(x);
  const row=(id,name,role,station,x)=>Object.assign({employeeId:id,displayName:name,role:role||'qc_checker',station:station||'qcteam'},x||{});
  s.section('shape and sorting');
  const r=run([row('EMP-usman','Usman'),row('EMP-haris','haris '),row('EMP-basit','Basit','packing','packing')]);
  s.eq('sorted by name, case-insensitive, name trimmed',J(r.map(x=>x.name)),J(['Basit','haris','Usman']));
  s.eq('carries name, role, station, employeeId only',J(Object.keys(r[0]).sort()),J(['employeeId','name','role','station']));
  s.eq('extra fields on a row are not copied (no pay, phone, CNIC)',J(run([row('EMP-x1','A','qc_checker','qcteam',{basicSalary:50000,cnic:'42101',phone:'0300'})])[0]),J({name:'A',role:'qc_checker',station:'qcteam',employeeId:'EMP-x1'}));
  s.section('filters');
  s.eq('duplicate id listed once',run([row('abc123','A'),row('abc123','A')]).length,1);
  s.eq('no name -> left out',run([row('abc123','  ')]).length,0);
  s.eq('id that cannot be a PIN id -> left out',run([row('a b','X'),row('ab','Y'),row('','Z')]).length,0);
  s.eq('junk input -> []',J([run(null),run('x'),run([null,5,'s',{}])].map(x=>x.length)),J([0,0,0]));
  s.eq('same name twice (two people) both kept, told apart by id',J(run([row('id-bbb','Ali'),row('id-aaa','Ali','packing','packing')]).map(x=>x.employeeId)),J(['id-aaa','id-bbb']));
  s.section('qcv1PinAdmin.people');
  const load=u=>{const m=harness.loadApp({files:[],session:{u:u,name:u,uid:'u9'}});for(const f of ['js/ph-core.js','js/qc-flow.js','js/qc-v1-pin.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'..',f),'utf8'),m.ctx,{filename:f});return m;};
  const calls=[];
  const body={ok:true,people:[row('EMP-b2','Zed'),row('EMP-a1','Amy','packing','packing')]};
  const mk=b=>async(url,init)=>{calls.push(JSON.parse(init.body));return{ok:true,status:200,json:async()=>b};};
  const m=load('shahmeer');m.ctx.__f=mk(body);
  let x=await m.run('qcv1PinAdmin.people({fetch:__f,idToken:"t"})');
  s.ok('the QC manager gets the list, sorted by name, through the people action',x.ok&&J(x.people.map(p=>p.name))===J(['Amy','Zed'])&&calls.length===1&&calls[0].action==='people');
  const q=load('qcteam');q.ctx.__f=mk(body);
  x=await q.run('qcv1PinAdmin.people({fetch:__f,idToken:"t"})');
  s.ok('the QC Team login is refused before any call',!x.ok&&x.code==='forbidden'&&calls.length===1);
  return s;
};
