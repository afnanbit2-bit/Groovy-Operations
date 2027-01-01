/* Accounts > Vendors with made-up rows and a pretend database, for vendor-accounts-screen.test.js and the page in smoke-layout.js. Not a *.test.js.
   Nothing is painted (there is no real page here): _vnaHTML() and _vnaDlgHTML() are read as text. */
'use strict';
const harness=require('./harness');
const clone=v=>JSON.parse(JSON.stringify(v));

module.exports=function(u,o){
  o=o||{};
  const today=new Date(Date.now()+5*3600000).toISOString().slice(0,10),DAY='2026-01-01',vend=(no,name)=>({kind:'vendor',no,vendor:no,date:DAY,amount:900,note:'',status:'posted',by:'afnan',ts:1,rev:1,edits:[],name,names:[],stores:['s-'+no]});
  const db={vendor_book:o.bare?{}:{'V-asg01':vend('V-asg01','Asghar Printing'),'V-nis01':vend('V-nis01','Nisa Embroidery'),'V-aqi01':vend('V-aqi01','Aqib Sublimation'),'V-feb01':vend('V-feb01','Febknit')},acct_vendors:{s4:{name:'Febknit'}}},reads=[],logs=[],ctl={},steps=[{state:null}],   // steps: the browser's history
    history={get state(){return steps[steps.length-1].state;},pushState:x=>{steps.push({state:clone(x)});},replaceState:x=>{steps[steps.length-1]={state:clone(x)};},back:()=>{steps.pop();app.ctx.HS=history.state;app.run('_vnaPop({state:HS})');}};
  const snap=(c,id)=>({id,exists:()=>!!(db[c]||{})[id],data:()=>clone(db[c][id])});
  const app=harness.loadApp({files:['js/store-accounts.js','js/ma-core.js','js/vendor-pass.js','js/vendor-accounts-core.js','js/vendor-invoices.js','js/vendor-accounts-data.js','js/vendor-accounts.js','js/vendor-accounts-views.js'],session:{u,name:u,role:'x'},currentPage:'vendor-accounts',globals:{history,showPage:()=>{},_posLoadAt:Date.now(),allPasses:[],_posLoadFailed:[],_POS_LOADS:[{name:'pos'}],
    qaCanLook:()=>u==='claude',logActivity:(a,d)=>{logs.push(a+': '+d);},
    _maFn:async()=>({publicId:'ma/'+'a'.repeat(64),type:'authenticated',name:'r.jpg',mime:'image/jpeg'}),_maCloudUpload:async(sg,f)=>{if(ctl.noUp)throw new Error('The file did not go up.');return{public_id:sg.publicId,type:'authenticated',resource_type:'image',format:'jpg',bytes:f.size,version:1};},
    doc:(_d,c,id)=>({col:c,id}),collection:(_d,c)=>({col:c}),where:(f,op,v)=>({f,op,v}),query:(c,w)=>({col:c.col,w}),getDoc:async r=>{reads.push(r.col+'/'+r.id);return Object.assign(snap(r.col,r.id),{metadata:{fromCache:!!ctl.off}});},
    getDocs:async q=>{reads.push(q.col+(q.w?'?'+q.w.f:''));if(ctl.noRead)throw Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'});return{metadata:{fromCache:!!ctl.off},docs:Object.keys(db[q.col]||{}).filter(id=>!q.w||(q.w.op==='>'?db[q.col][id][q.w.f]>q.w.v:q.w.op==='in'?q.w.v.includes(db[q.col][id][q.w.f]):db[q.col][id][q.w.f]===q.w.v)).map(id=>snap(q.col,id))};},
    runTransaction:async(_d,fn)=>{if(ctl.before)await ctl.before();const ops=[];await fn({get:async r=>snap(r.col,r.id),set:(r,d,x)=>ops.push([r,clone(d),x])});ops.forEach(([r,d,x])=>{db[r.col]=db[r.col]||{};db[r.col][r.id]=Object.assign({},x&&x.merge?db[r.col][r.id]:{},d);});ctl.saves=(ctl.saves||0)+1;},
  }});
  Object.assign(app.ctx,{   // in place of the real ones of js/store-accounts.js, which is loaded for its two lists of people
    acctStoreVendors:async()=>[{id:'s4',name:'Febknit',balance:800,moved:null}],fsQueryWhere:async()=>[],acctStoreBook:()=>({rows:[],balance:0})});app.run('_acctLoaded=true');
  const cls=new Set();app.ctx.document.body.classList={contains:c=>cls.has(c),toggle:(c,on)=>{on?cls.add(c):cls.delete(c);}};
  app.ctx.window.scrollTo=()=>{};app.run('_vnaPaint=()=>{};_vnaDlgShut=()=>{_vna.dlg=null;}');
  const po=(n,kind,vendor,x)=>Object.assign({id:'PO-'+n,fbKey:'PO-'+n,flow:2,code:'T'+n%3,name:'Heavy Cotton Overshirt | Washed Black',createdAt:today,qty:120,jobs:[{kind,vendor}]},x);
  app.run('allPOs='+JSON.stringify(o.pos||[po(1404,'printing','Asghar Printing',{name:'Tee <img src=x onerror=1>'}),po(1405,'embroidery','Nisa Embroidery'),po(1406,'printing','Asghar Printing',{cutAt:'x',cutQty:{S:118}}),po(1408,'printing','Asghar Printing')]));
  return{app,db,reads,logs,ctl,today,steps};
};
