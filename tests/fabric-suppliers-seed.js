/* Accounts > Fabric suppliers and Fabric Inventory > Count with made-up suppliers, rolls and prices and a pretend database, for the fabric-suppliers-*.test.js suites, fabric-count.test.js, the page in smoke-layout.js and the emulator test. Not a *.test.js. */
'use strict';
const harness=require('./harness');
const clone=v=>JSON.parse(JSON.stringify(v));
const DAY=86400000,NOW=Date.now(),day=n=>new Date(NOW-n*DAY+5*3600000).toISOString().slice(0,10),ts=n=>NOW-n*DAY;

const roll=(rollCode,weight,x)=>Object.assign({rollCode,weight,gsm:220,unit:'kg',status:'in_stock',sourceFabId:'',addedAt:1},x);
const stock=(fabType,gsm,color,unit,rolls)=>({_id:`${fabType}__${gsm}gsm__${color}`.toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/_(\d+gsm)_/,'__$1__'),fabType,gsm,color,unit,rolls});
const rec=(id,supplier,n,fabType,gsm,color,unit,totalWeight,rolls)=>({id,supplier,date:day(n),ts:ts(n),fabType,gsm,color,unit,totalWeight,rolls:Array.from({length:rolls},(_,i)=>({rollCode:id+'-R'+i}))});
/* The fabric records: what every login reads. */
function world(){
  return{
    fabricin:[rec('FAB-001','JR Trader',100,'Jersey',220,'Black','kg',100,2),rec('FAB-002','JR Traders',10,'Jersey',220,'Black','kg',50,1),rec('FAB-003','Daniyal Twill',70,'Twill',240,'Khaki','m',300,2),rec('FAB-004','Akhlaq',5,'Fleece',320,'Navy','kg',80,2),rec('FAB-005','jr trader',8,'Rib 1x1',240,'Black','kg',20,1)],
    fabric_inventory:[
      stock('Jersey',220,'Black','kg',[roll('J1',40,{sourceFabId:'FAB-001'}),roll('J2',60,{sourceFabId:'FAB-001',status:'returned_supplier',returnedToSupplierAt:ts(6)}),roll('J3',50,{sourceFabId:'FAB-002'})]),
      stock('Twill',240,'Khaki','m',[roll('T1',150,{sourceFabId:'FAB-003',unit:'m'}),roll('T2',150,{sourceFabId:'FAB-003',unit:'m',status:'reserved',reservedPO:'PO-9'})]),
      stock('Fleece',320,'Navy','kg',[roll('F1',40,{sourceFabId:'FAB-004'}),roll('F2',40,{sourceFabId:'FAB-004',status:'issued',issuedTo:'GP-7',issuedAt:ts(2)})]),
      stock('Drill',260,'Olive','kg',[roll('D1',30,{sourceFabId:'FAB-000',addedAt:0})]),
      stock('Rib 1x1',240,'Black','kg',[roll('B1',20,{sourceFabId:'FAB-005'})])],
    fabric_movements:[{_id:'mv1',type:'out',subtype:'return_out',fabType:'Jersey',gsm:220,color:'Black',unit:'kg',qty:60,rollCodes:['J2'],ts:ts(6),sourceId:'supplier-return'},{_id:'mv0',type:'in',subtype:'receipt',fabType:'Jersey',gsm:220,color:'Black',unit:'kg',qty:50,rollCodes:['J3'],ts:ts(10)}],
    gatepasses:[{id:'GP-7',gpReason:'return_vendor',gpType:'fabric',sourceVendor:'Akhlaq',date:day(2),ts:ts(2),fabricType:'Fleece',fabricGsm:320,fabricColor:'Navy',fabricUnit:'kg',fabricQty:40,rollCodes:['F2']}],
    fabric_book:[]
  };
}
const FILES=['js/store-accounts.js','js/stock-money.js','js/ma-core.js','js/vendor-pass.js','js/vendor-accounts-core.js','js/vendor-invoices.js','js/vendor-accounts-data.js','js/vendor-accounts.js','js/vendor-accounts-views.js','js/gatepass.js','js/fabric.js','js/fabric-suppliers-core.js','js/fabric-suppliers.js','js/fabric-count.js'];
/* The store of one browser tab. */
function tab(){const m={u:'x'};Object.defineProperties(m,{getItem:{value:k=>k in m?m[k]:null},setItem:{value:(k,v)=>{m[k]=String(v);}},removeItem:{value:k=>{delete m[k];}}});return m;}
function mk(u,o){
  o=o||{};
  const W=Object.assign(world(),o.world),db={},reads=[],logs=[],toasts=[],ctl={steps:[{state:null}]},roles={afnan:'owner',ammar:'owner',mustafa:'manager'};
  Object.keys(W).forEach(c=>{db[c]={};W[c].forEach(d=>{db[c][d._id||d.no||d.id]=clone(d);});});
  const snap=(c,id)=>({id,exists:()=>!!(db[c]||{})[id],data:()=>(db[c]||{})[id]&&clone(db[c][id])});
  const read=c=>Object.keys(db[c]).map(id=>Object.assign({_id:id},clone(db[c][id])));
  let n=0;const steps=ctl.steps,history={get state(){return steps[steps.length-1].state;},pushState:x=>{steps.push({state:clone(x)});},replaceState:x=>{steps[steps.length-1]={state:clone(x)};},back:()=>{steps.pop();app.ctx.HS=history.state;app.run('_vnaPop({state:HS})');}};   // steps: the browser's history
  const app=harness.loadApp({files:FILES,session:{u,name:u[0].toUpperCase()+u.slice(1),role:roles[u]||'x'},currentPage:'fabric-suppliers',globals:{history,showPage:()=>{},_posLoadAt:NOW,_posLoadFailed:[],_posOptFailed:[],allFabricIn:read('fabricin'),allFabricInventory:read('fabric_inventory'),allFabricMovements:[],
    _POS_LOADS:[],sessionStorage:o.tab||tab(),qaCanLook:()=>u==='claude',isCsrLead:()=>u==='sami',logActivity:(a,d)=>{logs.push(a+': '+d);},showToast:(t,bad)=>{toasts.push(t);},
    _maFn:async(f,b)=>{ctl.fn=b;return b.action==='url'?{url:'https://res.cloudinary.com/x'}:{publicId:'ma/'+'a'.repeat(64),type:'authenticated',name:'r.jpg',mime:'image/jpeg'};},_maCloudUpload:async(sg,f)=>{ctl.ups=(ctl.ups||0)+1;return{public_id:sg.publicId,type:'authenticated',resource_type:'image',format:'jpg',bytes:f.size,version:1};},
    doc:(d,c,id)=>c?{col:c,id}:{col:d.col,id:'new'+ ++n},collection:(_d,c)=>({col:c}),where:(f,op,v)=>({f,v}),query:(c,w)=>({col:c.col,w}),getDoc:async r=>{reads.push(r.col+'/'+r.id);return snap(r.col,r.id);},
    getDocs:async q=>{const L=Object.keys(db[q.col]||{}).filter(id=>!q.w||db[q.col][id][q.w.f]===q.w.v);reads.push(q.col+(q.w?'?'+q.w.f:'')+' '+L.length);if(ctl.reading)await ctl.reading(q);if(ctl.noRead)throw Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'});return{docs:L.map(id=>snap(q.col,id)),metadata:{fromCache:!!(ctl.cache&&ctl.cache(q))}};},
    runTransaction:async(_d,fn)=>{if(ctl.before)await ctl.before();const ops=[];await fn({get:async r=>snap(r.col,r.id),set:(r,d,x)=>ops.push([r,clone(d),x])});if(!ops.length)return;ops.forEach(([r,d,x])=>{db[r.col]=db[r.col]||{};db[r.col][r.id]=Object.assign({},x&&x.merge?db[r.col][r.id]:{},d);});ctl.saves=(ctl.saves||0)+1;if(ctl.after)await ctl.after();}}});
  app.ctx.JOB=(name,s)=>{app.ctx.STOCK=s.docs.map(d=>Object.assign({_id:d.id},d.data()));app.run(name==='fabricin'?'allFabricIn=STOCK':'allFabricInventory=STOCK');};
  app.run("_POS_LOADS=['pos','fabricin','fabric_inventory','fabric_movements'].map(name=>({name,run:()=>getDocs({col:name}),apply:s=>JOB(name,s)}))");
  const cls=new Set();app.ctx.document.body.classList={contains:c=>cls.has(c),remove:c=>{cls.delete(c);},toggle:(c,on)=>{on?cls.add(c):cls.delete(c);}};
  app.run('_vnaPaint=()=>{};_vnaWire=()=>{};document.querySelector=()=>null;document.querySelectorAll=()=>[];document.getElementById=id=>id==="vna-h"?{focus(){}}:null;window.scrollTo=()=>{};_fabFocusScan=()=>{};setTimeout=()=>0;_vnaPg=_FSP_PG');
  const V=(fn,...a)=>JSON.parse(app.run(`JSON.stringify(${fn}(${a.map(x=>JSON.stringify(x===undefined?null:x)).join(',')}))`));   // through JSON: an object of the harness belongs to another realm
  return{app,db,reads,logs,toasts,ctl,V,run:x=>app.run(x)};
}
module.exports=Object.assign(mk,{world,tab,roll,stock,rec,day,ts,NOW});
