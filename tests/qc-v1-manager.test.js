/* QC flow v1, the manager screens (js/qc-v1-manager.js): what each save sends, what each refusal says, cancel, double click, offline, and nothing with the switch off.
   The writers are fakes here (their own suites hold them); the real ones run in tests/e2e-qc/screens-walk-manager.js. Made-up data. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness.js'),domkit=require('./ph-dom.js');
const {makeStore,NOW,DAY,mkPo,recon,lot}=require('./qc-dept-fixture.js');
const {suite}=harness,J=JSON.stringify,ROOT=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const tick=n=>new Promise(r=>setTimeout(r,n||0)),until=async(f,what)=>{for(let i=0;i<300;i++){if(f())return true;await tick(2);}throw new Error('waited too long for '+what);};
class FixedDate extends Date{constructor(...a){if(a.length)super(...a);else super(NOW);}static now(){return NOW;}}
const mem=()=>{const m={};return{getItem:k=>k in m?m[k]:null,setItem(k,v){m[k]=String(v);},removeItem(k){delete m[k];}};};
const CUT={S:10,M:20,L:20};
function data(){
  const po=(id,recv,o)=>mkPo(id,Object.assign({qty:50,cutQty:CUT,sizes:CUT,name:'Article '+id.slice(3),packingReceipts:recv?[{qty:recv}]:[]},o));
  const ask=(recv,o)=>({qcAsk:Object.assign({at:NOW-3600000,by:'qcteam',byName:'Checker A (QC Team)',recv,want:50,readBy:[]},o)});
  const zero=(id,o)=>recon(id,Object.assign({tolPct:0,rev:7},o)),L=(id,sizes,bundles,o)=>lot(id,sizes,Object.assign({fbKey:id+'-'+(NOW-DAY)+'-aaaa',bundles,by:'qcteam',byName:'Checker A (QC Team)'},o));
  return{
    pos:[po('PO-510',5),po('PO-501',45,ask(45)),po('PO-502',50,ask(50,{at:NOW-7200000,readBy:['mustafa']})),po('PO-503',52,ask(52)),po('PO-504',50),po('PO-505',20),po('PO-506',0),po('PO-507',49,ask(49)),po('PO-508',50,{currentStage:'completed'}),po('PO-509',40,ask(40))],
    recon:[zero('PO-510'),zero('PO-501'),zero('PO-502'),zero('PO-503'),zero('PO-504'),zero('PO-505'),recon('PO-507',{rev:3}),zero('PO-508',{status:'closed',closedAt:NOW-DAY,closedBy:'mustafa',closedByName:'Manager B',...(data.shut&&data.shut.recon)}),recon('PO-509',{rev:4})],
    lots:[...(data.bad?[L('PO-510',{M:'x'})]:[L('PO-510',{M:5},[{id:'31',size:'M',qty:5}])]),L('PO-501',{S:10,M:18,L:17},[{id:'1',size:'S',qty:10},{id:'2',size:'M',qty:18},{id:'3',size:'L',qty:17}]),L('PO-502',CUT),L('PO-503',{S:10,M:22,L:20}),L('PO-504',CUT),L('PO-505',{M:20},[{id:'21',size:'M',qty:20}]),
      L('PO-507',{S:10,M:20,L:19}),L('PO-508',data.shut?data.shut.sizes:CUT),L('PO-509',{S:10,M:20,L:10})]
  };
}
const B=(n,size,units)=>({bundleNumber:n,size,units}),TICKETS={'PO-501':[B(1,'S',10),B(2,'M',20),B(3,'L',17),B(4,'L',3)],'PO-505':[B(20,'S',10),B(21,'M',20),B(22,'L',20)]};

// o: {on, res:{writer: answer | function}, hist:{po:[rows]}, srv(action) -> body | status number, arg}
function load(user,o){
  o=Object.assign({on:true,res:{},hist:{}},o);
  const st=makeStore(data()),toasts=[],calls=[],posts=[];
  const app=harness.loadApp({files:['js/ph-core.js','js/ph-data.js','js/ph-write.js','js/ph-i18n.js'],session:{uid:'u-'+user,u:user,name:'Login '+user,role:'worker',email:user+'@groovy.op'},globals:Object.assign({},st.api,{
    Date:FixedDate,currentPage:'qc-dept',allPOs:[],allPasses:[],localStorage:mem(),sessionStorage:mem(),location:{hash:''},history:{replaceState(){}},setInterval,clearInterval,setTimeout,clearTimeout,
    navigator:{onLine:true},auth:{currentUser:{getIdToken:async()=>'tok'}},USER_DEFS:[],showToast:m=>{toasts.push(String(m));}})});
  const ctx=app.ctx,dom=domkit.install(ctx),mk=ctx.document.createElement;
  ctx.document.createElement=t=>{const n=mk(t);n.contains=x=>{for(let p=x;p;p=p.parentNode)if(p===n)return true;return false;};n.insertBefore=(x,r)=>{n.appendChild(x);n.children.splice(n.children.indexOf(x),1);n.children.splice(n.children.indexOf(r),0,x);return x;};Object.defineProperty(n,'isConnected',{get(){for(let p=n;p;p=p.parentNode)if(p===dom.body)return true;return false;}});return n;};
  const ls={};ctx.document.addEventListener=(t,f)=>{(ls[t]=ls[t]||[]).push(f);};ctx.document.removeEventListener=(t,f)=>{ls[t]=(ls[t]||[]).filter(x=>x!==f);};
  const logs=[];ctx.console={warn(...a){logs.push(a.join(' '));},log(...a){logs.push(a.join(' '));},error(...a){logs.push(a.join(' '));}};
  ctx.fetch=async(u,q)=>{const b=JSON.parse(q.body);posts.push(b);const a=o.srv?o.srv(b.action,b,posts):null;
    if(typeof a==='number')return{ok:false,status:a,json:async()=>({code:'failed',error:'The PIN server is resting.'})};
    const P=ctx.__people;return{ok:true,status:200,json:async()=>a||(b.action==='people'?{ok:true,people:P.map(p=>({employeeId:p.employeeId,displayName:p.name,role:p.role,station:'x'}))}
      :b.action==='status'?{ok:true,people:P.map((p,i)=>({employeeId:p.employeeId,name:p.name,role:p.role,hasPin:i!==1,locked:i===0}))}:{ok:true})};};
  const run=f=>{let s=read(f);if(f==='js/qc-v1-write.js'&&o.on){if(!s.includes('const QCV1_ALL=false;'))throw new Error('the switch moved');s=s.replace('const QCV1_ALL=false;','const QCV1_ALL=true;');}vm.runInContext(s,ctx,{filename:f});};
  ['js/qc-shared.js','js/qc-confirms.js','js/vendor-pass.js','js/gp-poplan.js','js/ph-qc-write.js','js/qc-write.js','js/qc-flow.js','js/qc-v1-write.js','js/qc-v1-pin.js','js/qc-datacheck.js'].filter(f=>fs.existsSync(path.join(ROOT,f))).forEach(run);
  ctx.window.showPage=id=>{ctx.currentPage=id;if(id==='qc-dept')ctx.qcdRenderPage(dom.main);};
  ['js/receive-core.js','js/qc-flow-recv.js','js/qc-recv-write.js','js/qc-dept.js','js/qc-v1-ui.js','js/qc-v1-manager.js','js/qc-v1-po.js','js/receive-stock.js','js/qc-v1-receive.js'].forEach(run);
  const R=c=>app.run(c);
  ctx.__arr=()=>{ctx.__arrN=(ctx.__arrN||0)+1;return Promise.resolve(o.arr?o.arr(ctx.__arrN):{ok:true,rows:[],full:false});};R('qcsrRead=function(){return __arr();}');   // the real reading: tests/qc-v1-real-saves.test.js
  // the writers: what they were called with, and the answer of the test
  ctx.__call=(name,args)=>{calls.push({name,args:JSON.parse(J(args))});const a=o.res[name];return Promise.resolve(typeof a==='function'?a(...args):a||{ok:true,told:['mustafa','ammar']});};
  R("phQcClose=function(){return __call('close',[].slice.call(arguments));};phQcVoidLot=function(){return __call('voidLot',[].slice.call(arguments));};qcwVoidEntry=function(){return __call('voidEntry',[].slice.call(arguments));};phQcReopen=function(){return __call('reopen',[].slice.call(arguments));};phQcLockCut=function(){return __call('lock',[].slice.call(arguments));};window.qcUndoRework=function(){return __call('undo',[].slice.call(arguments));};window.qcRecordBundleDecision=function(po,m,d,n,s,x){return __call('decide',[po.id,m,d,n,s,x]);};"
    +"var qcPendingBySize=function(){return __pend;},qcInReworkBySize=function(){return __rew;},_mapTotal=function(m){return Object.values(m||{}).reduce(function(a,n){return a+n;},0);};");
  ctx.__pend=o.pend||{};ctx.__rew=o.rework||{};
  ctx.__people=R('qcfEmployeeIds().map(qcfPerson)');ctx.__hist=[];
  ctx.__h=(id,x)=>{ctx.__hist.push(id);const h=o.hist[id];return Promise.resolve(h==='down'?{ok:false,text:'pos history: read failed.'}:{ok:true,rows:h||[],truncated:false});};
  R('phHistoryOf=function(id,x){return __h(id,x);};phqcLoadBundles=function(id){__b.push(id);_phqcBundles[id]=__t[id]==="down"?{state:"error",err:{message:"no network"}}:{state:"ok",rows:__t[id]||[]};return Promise.resolve();};');
  ctx.__t=Object.assign({},TICKETS,o.tickets);ctx.__b=[];
  ctx.__ent=o.entries||[];R('qclWantEntries=function(){return Promise.resolve();};qclEntriesOf=function(){return __ent;};');
  const btns=t=>dom.all(dom.body,n=>n.tagName==='BUTTON'&&(n.textContent===t||n.getAttribute('aria-label')===t));
  const a={ctx,dom,R,toasts,calls,posts,logs,st,btns,hist:ctx.__hist,text:()=>dom.body.textContent,
    press:(t,i)=>{const b=btns(t)[i||0];if(!b)throw new Error('no button "'+t+'" in: '+dom.body.textContent.slice(0,600));if(!b.disabled)dom.click(b);return b;},
    type:(tag,v,i)=>{const n=dom.all(dom.body,x=>x.tagName===tag&&!/^qcspo/.test(x.id||'')).slice(i||0)[0];n.value=v;dom.dispatch(n,tag==='SELECT'?'change':'input');return n;},
    key:k=>(ls.keydown||[]).slice().forEach(f=>f({key:k,preventDefault(){},stopPropagation(){}})),dlg:()=>dom.byClass(dom.body,'qcs-dlg')[0]||null,
    async go(id,arg){dom.main.textContent='';ctx.qcdRenderPage(dom.main);await until(()=>!o.on||R('qcsData().state')!=='loading','the reads');R('qcsGo('+J(id)+','+J(arg||'')+')');await tick(5);R('qcsRepaint(true)');await tick(5);R('qcsRepaint(true)');}};
  a.twice=t=>{const b=a.press(t);dom.click(b);dom.click(b);return b;};   // the second and third press reach the handler even though the button is off
  return a;
}
module.exports=async function(){
  const s=suite('qc-v1-manager'),eq0=s.eq.bind(s);s.eq=(n,a,b)=>eq0(n,a===undefined?a:J(a),b===undefined?b:J(b));
  const src=read('js/qc-v1-manager.js');

  s.section('the list');
  {
    const a=load('shahmeer');await a.go('mg-short');
    s.eq('asked first (oldest question first), then counts that are all in; a PO still receiving is not listed',a.R("qcsmaCounts(qcsData()).map(function(r){return r.id;})"),['PO-502','PO-501','PO-503','PO-507','PO-509','PO-504']);
    const t=a.text();
    s.ok('short, exact and over, who asked, and nobody',/5 short/.test(t)&&/exact/.test(t)&&/2 over/.test(t)&&/Checker A \(QC Team\)/.test(t)&&/Nobody yet/.test(t));
    s.eq('the bell column is read from the code that rings',a.R("['PO-501','PO-502','PO-504'].map(function(i){return _qcsmaBellWith(qcsData().get(i).po);})"),['QC manager, Operations Manager and owners','QC manager and owners','Nobody asked yet']);
    s.ok('the QC manager is no longer told that (the question now rings on the QC manager login)',!/rings no bell on your login/.test(t));
    const m=load('mustafa');await m.go('mg-short');s.ok('a login it does ring is not told that',!/rings no bell on your login/.test(m.text()));
    const c=load('haris');await c.go('mg-short');s.ok('a checker cannot open it',/not part of your work/.test(c.text())&&!c.btns('Close short').length);
    await a.go('mg-short','PO-505');s.ok('a PO opened on purpose stands first, asked or not',a.R("document.getElementById('qcs-host').textContent.indexOf('PO-505')")<a.text().indexOf('PO-502')&&a.btns('Close short PO-505').length===1);
    await a.go('mg-short','PO-506');s.ok('nothing counted: no button, and why',/Nothing has been counted on this PO yet/.test(a.text())&&!a.btns('Close short PO-506').length);
    await a.go('mg-short','PO-508');s.ok('already closed: said, no button',/PO-508 is closed/.test(a.text())&&!a.btns('Close as Ready PO-508').length);
  }

  s.section('closing');
  {
    const a=load('shahmeer');await a.go('mg-short');
    a.press('Close short PO-501');a.press('Confirm close');s.ok('a reason first',/Write a reason of 5 or more characters\./.test(a.text())&&!a.calls.length);
    a.type('TEXTAREA','lost at stitching');a.press('Confirm close');s.ok('then a cause',/Choose a cause\./.test(a.text())&&!a.calls.length);
    a.key('Escape');s.ok('Escape: closed, nothing sent',!a.dlg()&&!a.calls.length);
    a.press('Close short PO-501');a.press('Cancel');s.ok('Cancel: closed, nothing sent',!a.dlg()&&!a.calls.length);
    a.press('Close short PO-501');a.type('SELECT','lost_in_line');a.twice('Confirm close');await until(()=>a.toasts.length,'the save');
    s.eq('short: one call, with the revision on screen, reason (kept over Cancel) and cause',a.calls,[{name:'close',args:['PO-501',{expectedRev:7,reason:'lost at stitching',cause:'lost_in_line'}]}]);
    s.eq('the toast names whom the writer rang',a.toasts,['PO-501 closed short. Bell sent to the Operations Manager and owners.']);
    await until(()=>!a.dlg(),'the dialog to close');
    a.press('Close as Ready PO-502');s.ok('exact: no reason box',!a.dom.all(a.dlg(),n=>n.tagName==='TEXTAREA').length);a.press('Confirm close');await until(()=>a.calls.length===2&&!a.dlg(),'the exact close');
    s.eq('exact: the revision only',a.calls[1].args,['PO-502',{expectedRev:7}]);
    a.press('Close over PO-503');a.type('TEXTAREA','two extra found');a.type('SELECT','cutting_miscount');a.press('Confirm close');await until(()=>a.calls.length===3,'the over close');s.eq('over: reason and cause too',a.calls[2].args[1],{expectedRev:7,reason:'two extra found',cause:'cutting_miscount'});
  }
  {
    const refusals={refused:'Two pieces are still in rework.',stale:'The QC reconciliation of PO-502 was changed by someone else (revision 8). Reload it.',permission:'Refused by the database rules.'};
    for(const code of Object.keys(refusals)){
      const a=load('shahmeer',{res:{close:{ok:false,code,error:refusals[code]}}});await a.go('mg-short');a.press('Close as Ready PO-502');a.press('Confirm close');await until(()=>a.text().includes(refusals[code]),code);
      s.ok(code+': the writer\'s own words, in the open dialog, no toast',!!a.dlg()&&!a.toasts.length);
      if(code==='stale'){await tick(5);s.ok('stale: the old button is off and the new numbers are one tap away',a.btns('Confirm close')[0].disabled&&a.btns('Look at the new numbers').length===1);a.press('Look at the new numbers');s.ok('and it opens again on them',!!a.dlg()&&!a.btns('Confirm close')[0].disabled);}
    }
    const a=load('shahmeer');await a.go('mg-short');a.ctx.navigator.onLine=false;a.press('Close as Ready PO-502');a.press('Confirm close');await tick(5);s.ok('offline: refused, nothing sent',/No connection\. Nothing was saved/.test(a.text())&&!a.calls.length);
    const v=load('claude');await v.go('mg-short');v.press('Close as Ready PO-502');v.press('Confirm close');await tick(5);s.ok('the test login saves nothing',/looks only/.test(v.text())&&!v.calls.length);
  }
  {
    const a=load('shahmeer');await a.go('mg-short');
    s.ok('a count of the older rule, outside 2 percent: the QC manager cannot close it, and who can is said',/only the Operations Manager or an owner can close it/.test(a.text())&&!a.btns('Close short PO-509').length);
    a.press('Close as Ready PO-507');s.ok('inside 2 percent: closes as Ready, and the box says why and that no bell goes out',/2 percent allowance \(1 piece\)\. It is inside that allowance, so it closes as Ready and no bell goes out/.test(a.dlg().textContent));
    a.press('Confirm close');await until(()=>a.calls.length,'the old close');s.eq('and sends no reason',a.calls[0].args,['PO-507',{expectedRev:3}]);
    const m=load('mustafa');await m.go('mg-short');m.press('Close short PO-509');m.type('TEXTAREA','never came back');m.type('SELECT','other');m.press('Confirm close');await until(()=>m.calls.length,'the old short close');s.eq('the Operations Manager closes it with a reason and a cause',m.calls[0].args,['PO-509',{expectedRev:4,reason:'never came back',cause:'other'}]);
  }

  s.section('arrivals to close');
  {
    const note=(n,st,lines,o)=>Object.assign({id:'STN-'+n,poId:'PO-1'+n,i:{state:st,count:{id:'QCR-STN-'+n+'-1-aaaa',lines,reason:'two not there [emp 7]',at:NOW-3600000,countedBy:'Umair',byName:'Umair'},records:[],counts:1}},o);
    const rows=[note(1,'received_short',[{z:'M',booked:6,counted:4},{z:'L',booked:4,counted:4}]),note(2,'received_over',[{z:'M',booked:6,counted:7}]),note(3,'received',[{z:'M',booked:6,counted:6}])];
    const ok=()=>({ok:true,full:false,rows}),set=(a,n,ans)=>{a.ctx.__ans=ans;a.R(n+'=function(){return __call("'+n+'",[].slice.call(arguments));}');};
    for(const u of['shahmeer','mustafa','afnan']){
      const a=load(u,{arr:ok});await a.go('mg-home');s.ok(u+': the tile counts the short and the over one',/Arrivals to close2/.test(a.text()),a.text().slice(0,500));
      await a.go('mg-short');const t=a.text();s.ok(u+': listed, with who counted and why, without the tag',/STN-1 · PO-11/.test(t)&&/2 short/.test(t)&&/1 over/.test(t)&&!/STN-3/.test(t)&&/two not there/.test(t)&&!/\[emp/.test(t));
      for(let i=0;i<4;i++)a.R('qcsRepaint(true)');s.eq(u+': read once, not at every repaint',a.ctx.__arrN,1);
    }
    const a=load('shahmeer',{arr:ok,res:{qcrwClose:{ok:true,of:'x',state:'closed'},qcrwVoid:{ok:true}}});set(a,'qcrwClose');set(a,'qcrwVoid');await a.go('mg-short');
    a.press('Close short STN-1');a.press('Confirm close');s.ok('a reason first',/Write a reason of 5 or more characters/.test(a.text()));a.type('TEXTAREA','searched twice');a.press('Confirm close');s.ok('then a cause',/Choose a cause/.test(a.text())&&!a.calls.length);
    a.type('SELECT','lost_in_line');a.twice('Confirm close');await until(()=>a.toasts.length,'the close');s.eq('one call: note, count, reason, cause',a.calls,[{name:'qcrwClose',args:['STN-1','QCR-STN-1-1-aaaa','searched twice','lost_in_line',{}]}]);
    s.eq('told, and read again',[a.toasts,a.ctx.__arrN],[['STN-1 closed short.'],2]);await until(()=>!a.dlg(),'the dialog to close');
    a.press('Count STN-2 again');a.type('TEXTAREA','wrong carton');a.press('Take the count back');await until(()=>a.calls.length===2&&!a.dlg(),'the void');s.eq('count again: the count is taken back',a.calls[1],{name:'qcrwVoid',args:['STN-2','QCR-STN-2-1-aaaa','wrong carton',{}]});
    const r=load('shahmeer',{arr:ok,res:{qcrwClose:{ok:false,code:'permission',error:'This login cannot read the receiving counts.'}}});set(r,'qcrwClose');await r.go('mg-short');r.press('Close over STN-2');r.type('TEXTAREA','one too many');r.type('SELECT','other');r.press('Confirm close');await until(()=>/cannot read the receiving counts/.test(r.text()),'the refusal');s.ok('a refusal stands in the open dialog',!!r.dlg()&&!r.toasts.length);
    const d=load('shahmeer',{arr:()=>({ok:false,denied:true,error:'no'})});await d.go('mg-short');s.ok('a login that may not read the counts: said, never an empty list',/may not read what Fulfilment counted/.test(d.text())&&!/No arrival to close/.test(d.text()));
    await d.go('mg-home');s.ok('and on Needs you: Not read, not 0',/Arrivals to closeNot read/.test(d.text())&&/may not read what Fulfilment counted/.test(d.text()));
    const e=load('shahmeer',{arr:n=>n===1?{ok:false,error:'The counts of the arrivals could not be read.'}:{ok:true,rows:[]}});await e.go('mg-short');s.ok('a failed read has a way on',/could not be read/.test(e.text())&&!/No arrival to close/.test(e.text()));e.press('Try again');await tick(5);s.ok('and then the truth',/No arrival to close/.test(e.text()));
    const v=load('claude',{arr:ok});await v.go('mg-short');s.ok('the test login looks only',v.btns('Close short STN-1')[0].disabled&&v.btns('Count STN-2 again')[0].disabled);
  }

  s.section('bundles');
  const dec=(b,d,at,note)=>({type:'qc_bundle_decision',at:at||NOW,byName:'Manager A',data:{decision:d,bundles:[b],note:note||'because'}});
  {
    const a=load('shahmeer');await a.go('mg-bundles');const t=a.text();
    s.eq('a bundle on its way is not missing: only POs with a question count',a.R("qcsmaBundles(qcsData(),'').rows.map(function(x){return x.po.id+' '+x.b.id+' '+x.kind;})"),['PO-501 2 short','PO-501 4 missing']);
    s.ok('counted short: the ticket, who counted, and the two ways it ends',/Ticket says 20\. Checker A \(QC Team\) counted 18\./.test(t)&&!/Not ready yet/.test(t)&&a.btns('Void bundle 2 of PO-501 and count it again').length===1&&a.btns('Close the count short').length===1);
    a.press('Void bundle 2 of PO-501 and count it again');s.ok('the other bundles of that lot are named before',/2 more bundles were counted in the same lot/.test(a.dlg().textContent)&&/Count them again too: B-1, B-3\./.test(a.dlg().textContent),a.dlg().textContent);a.press('Cancel');
    a.press('Save decision فیصلہ محفوظ کریں');s.ok('choose first',/Choose Found, Remake or Close without it/.test(a.text()));
    a.press('Found');a.press('Save decision فیصلہ محفوظ کریں');s.ok('then a reason',/Write a reason of 5 or more characters/.test(a.text())&&!a.calls.length);
    a.type('INPUT','in the wrong trolley');a.twice('Save decision فیصلہ محفوظ کریں');await until(()=>a.toasts.length,'the decision');
    {const x=a.calls[0].args[5];s.ok('the decision has its own id',typeof x.now==='number'&&/^[a-z0-9]{4}$/.test(x.rand));delete x.now;delete x.rand;}
    s.eq('found: once, with its size and a list the writer can check',a.calls,[{name:'decide',args:['PO-501',['4'],'found','in the wrong trolley',null,{tickets:['4'],received:['1','2','3'],found:[{id:'4',size:'L'}]}]}]);
    for(const [b,d] of [['Ask production to look','ask_production'],['Hold the bundle','hold']]){const x=load('mustafa');await x.go('mg-bundles');x.press(b);s.ok(b+': a reason first',!x.calls.length);x.type('INPUT','look in cutting');x.press(b);await until(()=>x.calls.length,d);s.eq(b,x.calls[0].args.slice(0,4),['PO-501',['4'],d,'look in cutting']);}
    for(const [b,d] of [['Remake','remake'],['Close without it','close_short']]){const x=load('afnan');await x.go('mg-bundles');x.press(b);x.type('INPUT','gone for good');x.press('Save decision فیصلہ محفوظ کریں');await until(()=>x.calls.length,d);s.eq(b,[x.calls[0].args[2],x.calls[0].args[5].found===undefined],[d,true]);}
    const r=load('shahmeer',{res:{decide:{ok:false,code:'stale',error:'The missing bundles changed. Look at the list again.'}}});await r.go('mg-bundles');r.type('INPUT','look in cutting');r.press('Hold the bundle');await until(()=>/The missing bundles changed/.test(r.text()),'the refusal');s.ok('a refusal is shown and the reason stays',!r.toasts.length&&r.dom.all(r.dom.body,n=>n.tagName==='INPUT')[0].value==='look in cutting');
    const off=load('shahmeer');await off.go('mg-bundles');off.type('INPUT','look in cutting');off.ctx.navigator.onLine=false;off.press('Hold the bundle');await tick(5);s.ok('offline: nothing sent',/No connection/.test(off.text())&&!off.calls.length);
  }
  {
    const st=async h=>{const a=load('shahmeer',{hist:{'PO-501':h}});await a.go('mg-bundles');return a;};
    let a=await st([dec('4','hold')]);s.ok('on hold still waits',/On hold/.test(a.text())&&a.btns('Hold the bundle').length===1);
    a=await st([dec('4','remake',NOW,'make it again'),dec('4','hold',NOW-DAY)]);s.ok('a decision already made (newest first) is shown and not asked again',/Remake, waits for the new bundle/.test(a.text())&&/make it again/.test(a.text())&&!a.btns('Hold the bundle').length);
    const n=a.hist.length;a.R('qcsRepaint(true);qcsRepaint(true)');s.eq('a repaint does not read the history again',a.hist.length,n);
    a=await st([dec('3','remake')]);s.ok('a decision on another bundle is not this one\'s',a.btns('Hold the bundle').length===1);
    a=await st('down');s.ok('history not read: said, and no decision offered',/Not read/.test(a.text())&&!a.btns('Hold the bundle').length);
    a=load('shahmeer',{tickets:{'PO-501':'down'}});await a.go('mg-bundles');s.ok('tickets not read: said',/Not read/.test(a.text())&&!/No missing or short bundles/.test(a.text()));
    a=load('shahmeer');await a.go('mg-bundles','PO-505');s.eq('a PO opened on purpose offers every bundle nobody counted',a.R("qcsmaBundles(qcsData(),'PO-505').rows.map(function(x){return x.b.id;})"),['20','22']);
  }

  s.section('PINs');
  {
    const a=load('shahmeer');await a.go('mg-pins');await until(()=>/Locked/.test(a.text()),'the list');a.R('qcsRepaint(true)');
    const P=a.ctx.__people,me=P.find(p=>p.role==='qc_manager'),x=P.find((p,i)=>i===0),n=a.posts.length;
    s.ok('works, locked, none yet',/Locked: too many wrong tries/.test(a.text())&&/6 wrong tries in 15 minutes lock a PIN for 15 minutes/.test(a.text())&&/25 wrong tries in 24 hours/.test(a.text())&&/No PIN yet/.test(a.text())&&/Works/.test(a.text()));
    s.ok('the QC manager cannot touch their own, and is told who can',!a.btns('Reset PIN of '+me.name).length&&!a.btns('Set a new PIN for '+me.name).length&&/The Operations Manager or an owner resets this PIN/.test(a.text()));
    for(let i=0;i<5;i++)a.R('qcsRepaint(true)');await a.go('mg-home');s.eq('repaints and the home tile do not ask the server again',a.posts.length,n);
    s.ok('home: locked and missing PINs are counted',/PIN reset or locked2/.test(a.text()));
    await a.go('mg-pins');a.press('Reset PIN of '+x.name);a.press('Cancel');s.eq('cancel: nothing sent',a.posts.length,n);
    a.press('Reset PIN of '+x.name);a.dom.click(a.dom.all(a.dlg(),q=>q.tagName==='BUTTON'&&q.textContent==='Reset PIN')[0]);await until(()=>/New PIN: /.test(a.text()),'the new PIN box');s.eq('reset: this person, once',a.posts.filter(p=>p.action==='reset').map(p=>p.employeeId),[x.employeeId]);
    a.type('INPUT','12');a.press('Save new PIN');s.ok('too short',/A PIN is 4 to 6 digits/.test(a.text()));
    s.ok('the rule stands by the boxes',/Not one digit repeated, not a run like 1234 or 4321, not a repeated pair/.test(a.text()));
    for(const p of['1111','4321','7890','1212']){a.type('INPUT',p);a.type('INPUT',p,1);a.press('Save new PIN');s.ok('too easy to guess: '+p,/too easy to guess/.test(a.text())&&!a.posts.some(q=>q.action==='set'));}
    a.type('INPUT','8642');a.type('INPUT','8643',1);a.press('Save new PIN');s.ok('not the same twice',/not the same/.test(a.text())&&!a.posts.some(p=>p.action==='set'));
    a.type('INPUT','8642',1);const boxes=a.dom.all(a.dlg(),q=>q.tagName==='INPUT');s.ok('password boxes',boxes.every(b=>b.type==='password'));a.twice('Save new PIN');await until(()=>a.posts.some(p=>p.action==='set')&&!a.dlg(),'the new PIN');
    const set=a.posts.filter(p=>p.action==='set');s.eq('set: this person, this PIN, once',set.map(p=>[p.employeeId,p.pin]),[[x.employeeId,'8642']]);
    s.ok('the boxes are empty, and the PIN is in no draft, text, toast or log',boxes.every(b=>b.value==='')&&!(a.text()+J(a.toasts)+J(a.logs)+a.R('JSON.stringify(_qcs.drafts)')).includes('8642'));
    await until(()=>a.posts.filter(p=>p.action==='status').length>=3,'the fresh list');s.ok('the list is read again after the save',true);
    const o=load('mustafa');await o.go('mg-pins');await until(()=>/Locked/.test(o.text()),'the list');o.R('qcsRepaint(true)');s.ok('the Operations Manager can reset the QC manager\'s',o.btns('Reset PIN of '+me.name).length===1);
    const d=load('shahmeer',{srv:()=>500});await d.go('mg-home');await until(()=>/Not read/.test(d.text()),'the error');s.ok('server down: Not read, never 0',!/PIN reset or locked0/.test(d.text()));
    const v=load('claude');await v.go('mg-pins');s.ok('the test login: said, and the server is not asked',/Only a manager sees the PIN list/.test(v.text())&&!v.posts.length);
  }

  s.section('a lost answer');
  {
    const lost={ok:false,code:'failed',error:'Could not save (net).'},srv=(a,f)=>{a.asked=[];a.ctx.getDoc=async r=>{a.asked.push(r.path);const x=f(r.path);if(x==='down')throw new Error('net');return{exists:()=>!!x,data:()=>x,metadata:{fromCache:false}};};};
    let a=load('shahmeer',{res:{close:lost}});await a.go('mg-short');srv(a,()=>({status:'closed',closedBy:'shahmeer'}));a.press('Close as Ready PO-502');a.press('Confirm close');await until(()=>a.toasts.length,'the close');await until(()=>!a.dlg(),'the box');
    s.eq('close: found on the server: told once, box closed',[a.toasts,a.asked,a.calls.length],[['PO-502 closed as Ready.'],['po_qc_recon/PO-502'],1]);
    a=load('shahmeer',{res:{close:lost}});await a.go('mg-short');srv(a,()=>({status:'open'}));a.press('Close as Ready PO-502');a.press('Confirm close');await until(()=>/it is not there/.test(a.text()),'the answer');s.ok('close: not there: Not saved, box open',!!a.dlg()&&!a.toasts.length);
    a=load('shahmeer',{res:{close:lost}});await a.go('mg-short');srv(a,()=>'down');a.press('Close as Ready PO-502');a.press('Confirm close');await until(()=>/It is not known/.test(a.text()),'not known');s.ok('close: not known',!/Not saved/.test(a.text()));await until(()=>!a.R('_qcs.saving'),'the end');a.press('Confirm close');await tick(5);s.eq('and locked',a.calls.length,1);
    a=load('shahmeer',{res:{decide:lost}});await a.go('mg-bundles');const ids=()=>a.calls.map(c=>c.args[5].now+'-'+c.args[5].rand);srv(a,()=>null);a.type('INPUT','look in cutting');a.press('Hold the bundle');await until(()=>/it is not there/.test(a.text()),'the answer');await until(()=>!a.R('_qcs.saving'),'the end');
    a.press('Hold the bundle');await until(()=>a.calls.length===2&&!a.R('_qcs.saving'),'again');a.type('INPUT','look in washing');a.press('Hold the bundle');await until(()=>a.calls.length===3&&!a.R('_qcs.saving'),'another');
    s.ok('decision: looked up by its own id, kept for the same words, new for others',a.asked[0]==='pos/PO-501/history/'+ids()[0]&&ids()[0]===ids()[1]&&ids()[1]!==ids()[2],J([a.asked,ids()]));
  }

  s.section('a PO that cannot be read');
  {
    data.bad=true;
    try{
      const a=load('shahmeer');await a.go('mg-home');s.ok('home lists it',/Not read: PO-510/.test(a.text()),a.text().slice(0,400));
      await a.go('mg-short');s.ok('so does the list of counts',/Not read: PO-510/.test(a.text()));await a.go('mg-bundles');s.ok('and the bundles',/Not read: PO-510/.test(a.text()));
      a.R('qcsmaCounts=function(){return[];};');await a.go('mg-home');s.ok('a zero is not shown while one is not read',/Short counts to closeNot read/.test(a.text()),a.text().slice(0,400));
      const c=load('mustafa');await c.go('po','PO-510');s.ok('the PO itself: no next step is invented',/The count could not be read/.test(c.text())&&!/not in yet/.test(c.text()));
    }finally{data.bad=false;}
  }
  {
    const a=load('shahmeer',{hist:{'PO-501':[dec('B04','remake',NOW,'make it again')]}});await a.go('mg-bundles');s.ok('a decision on B04 is the one of bundle 4',/make it again/.test(a.text())&&!a.btns('Hold the bundle').length);
  }

  s.section('home, and the switch');
  {
    const a=load('shahmeer');await a.go('mg-home');const t=a.text();
    s.ok('counts and bundles',/Short counts to close6/.test(t)&&/Missing or short bundles2/.test(t),t.slice(0,600));
    s.ok('nothing that has no screen yet',!/Unboxed|Stuck|STN|complaint|Claims|Hygiene|After 3 Jan/.test(t));
    const e=load('shahmeer',{tickets:{'PO-501':'down'}});await e.go('mg-home');s.ok('bundles not read: said, never 0',/Missing or short bundlesNot read/.test(e.text()));
    const off=load('shahmeer',{on:false});off.dom.main.textContent='';off.ctx.qcdRenderPage(off.dom.main);await tick(20);
    s.ok('switch off: nothing drawn, no PIN call, no history or bundle read',!off.dom.byClass(off.dom.body,'qcs').length&&!off.posts.length&&!off.hist.length&&!off.calls.length);
    s.ok('no em dash, and no login or person named',!/\u2014/.test(src)&&!/'(haris|qcteam|faizan|shahmeer|mustafa|ammar|afnan|claude)'/.test(src));
  }
  return s;
};
module.exports.load=load;
module.exports.data=data;
module.exports.T={until,tick,NOW,DAY};
