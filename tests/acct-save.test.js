/* js/acct-save.js and _acctClearOne: many flagged entries cleared one by one, and the same bill twice. */
'use strict';
const harness=require('./harness');
const {suite}=harness;
const J=JSON.stringify,FILES=['js/store-stock-core.js','js/store.js','js/gatepass.js','js/gp-core.js','js/gp-parties.js','js/store-accounts.js'];
const p2=n=>String(n).padStart(2,'0'),D=new Date(),TODAY=D.getFullYear()+'-'+p2(D.getMonth()+1)+'-'+p2(D.getDate()),MONTH=TODAY.slice(0,7);
const G={allItems:[],allTransactions:[],allTemplates:[],allRequests:[],allActivePOs:[],allStoreCategories:[],allPoIssueRequests:[],allPoEditRequests:[],allPoShortfalls:[],auth:{currentUser:{getIdToken:async()=>'t'}},_invFilterCat:'all',_invSearchQ:'',_invSort:'category',localStorage:{getItem:()=>null,setItem(){},removeItem(){}}};
const VENDORS=[{_id:'va',name:'Made Up Traders',kind:'supplier',terms:{mode:'credit',creditDays:15},active:true},{_id:'vb',name:'Sample Fabrics',kind:'supplier',terms:{mode:'credit',creditDays:15},active:true}];
const E=(id,o)=>Object.assign({_id:id,type:'purchase',amount:100,date:TODAY,month:MONTH,status:'posted',ts:1,by:'raees',byName:'Raees',vendorId:'va',vendorName:'Made Up Traders',person:'',account:null,source:'credit',needsReview:true,reviewFlags:['no receipt']},o||{});
function app(o){
  o=o||{};const db=o.db||{},log=[];
  const a=harness.loadApp({files:o.noFile?FILES:['js/acct-save.js'].concat(FILES),session:{uid:'u1',u:o.u||'ammar',name:o.name||'Ammar',role:o.role||'owner',email:'a@groovy.op'},currentPage:'acct-review',globals:Object.assign({},G,{fetch:async(url,init)=>{
    const m=String(url).match(/\/acct_entries\/([^?]+)/),id=m&&m[1],method=(init&&init.method)||'GET';if(id)log.push([method,id,String(url).split('?')[1]||'',init&&init.body]);
    if(method==='PATCH'&&(o.fail||[]).includes(id))return{ok:false,status:403,json:async()=>({error:{message:'refused'}}),text:async()=>'refused'};
    if(id&&method==='GET'){const d=db[id];return d?{ok:true,status:200,json:async()=>({name:'x/acct_entries/'+id,fields:a.run(`toFsFields(${J(d)})`),updateTime:'t'})}:{ok:false,status:404,json:async()=>({error:{message:'not found'}}),text:async()=>'not found'};}
    return{ok:true,status:200,json:async()=>({name:'x/acct_entries/new1',documents:[],fields:{}}),text:async()=>'{}'};}})});
  a.log=log;a.db=db;
  a.seed=l=>{a.run(`acctEntries=${J(l)};acctVendors=${J(VENDORS)};acctCloses=[];acctSettings=null;_acctLoaded=true;_acctLoadErr=null;_acctRerender=()=>{}`);for(const e of l){const d=Object.assign({},e);delete d._id;db[e._id]=d;}};
  if(o.on!==false&&!o.noFile)a.run(`ACCT_SAVE_USERS.push('${o.u||'ammar'}')`);
  a.page=()=>a.run("(()=>{const m={innerHTML:''};acctRenderPage('acct-review',m);return m.innerHTML;})()");
  a.w=()=>log.filter(x=>x[0]==='PATCH');
  return a;
}
const mask=q=>q.split('&').filter(x=>x.startsWith('updateMask')).map(x=>x.split('=')[1]).sort().join();
module.exports=async function(){
  const s=suite('acct-save');
  s.section('off: the review page and the save are as before');
  {const l=[E('a'),E('b')],x=app({on:false}),y=app({noFile:true});x.seed(l);y.seed(l);const h=x.page();s.ok('same page',h===y.page()&&!/acct-pick/.test(h));
    const r=await x.run(`_acctWrite(Object.assign(_acctBase('purchase'),{vendorId:'va',vendorName:'Made Up Traders',amount:100,source:'credit',photo:'p'}))`);s.ok('the same bill saves with no question',!!r&&!r.reviewFlags.includes('possible duplicate'));s.eq('nobody is on the list',x.run('ACCT_SAVE_USERS.length'),0);}

  s.section('clear many');
  {const a=app();a.seed([E('a'),E('b',{amount:250}),E('c',{amount:50})]);
    const one=app();one.seed([E('a')]);await one.run("window.acctReview('a')");
    a.run("window.acctPick('a',true);window.acctPick('b',true);window.acctPick('c',true)");
    const h=a.page();s.ok('the bar says how many, how much and who',/3 picked, total [^<]*400<\/b>, clearing as Ammar/.test(h)&&/Clear 3 entries/.test(h),h.match(/acct-pick"[\s\S]{0,500}/));
    const r=JSON.parse(await a.run("window.acctPickClear(['a','b','c']).then(x=>JSON.stringify(x))"));
    s.eq('all cleared',J(r),J({ok:3,left:[]}));s.eq('one write for each',a.w().map(x=>x[1]).join(),'a,b,c');
    s.ok('the same fields as the single clear',a.w().every(x=>mask(x[2])==='reviewedAt,reviewedBy'&&mask(x[2])===mask(one.w()[0][2])&&/exists=true/.test(x[2])));
    s.eq('the same name',J(Object.keys(JSON.parse(a.w()[0][3]).fields).sort())+JSON.parse(a.w()[0][3]).fields.reviewedBy.stringValue,J(Object.keys(JSON.parse(one.w()[0][3]).fields).sort())+JSON.parse(one.w()[0][3]).fields.reviewedBy.stringValue);
    s.eq('each is read again just before its own write',a.log.map(x=>x[0]+x[1]).join(),'GETa,PATCHa,GETb,PATCHb,GETc,PATCHc');
    s.eq('amounts are untouched',a.run('acctEntries.map(e=>e.amount).join()'),'100,250,50');}
  for(const [name,ch] of [['amount',{amount:9999}],['edited',{edits:[{at:1}],editedAt:1}],['voided',{status:'void'}],['date',{date:MONTH+'-01x'}],['vendor',{vendorId:'vb'}],['account',{account:'cash'}]]){
    const a=app();a.seed([E('a'),E('b'),E('c')]);Object.assign(a.db.b,ch);
    const r=JSON.parse(await a.run("window.acctPickClear(['a','b','c']).then(x=>JSON.stringify(x))"));
    s.ok(name+' changed meanwhile: skipped, the rest go through',r.ok===2&&r.left.length===1&&r.left[0].why==='Changed, look again'&&a.w().map(x=>x[1]).join()==='a,c'&&!a.run("_acctById('b').reviewedAt"),J(r));
    if(name==='amount')s.ok('it is marked on the page, with its new amount',/Changed, look again/.test(a.page())&&a.run("_acctById('b').amount")===9999);}
  {const a=app({fail:['b']});a.seed([E('a'),E('b'),E('c')]);const r=JSON.parse(await a.run("window.acctPickClear(['a','b','c']).then(x=>JSON.stringify(x))"));
    s.ok('a failure on the second does not stop the third',r.ok===2&&/Not saved \(refused\)/.test(r.left[0].why)&&a.run("!!_acctById('c').reviewedAt&&!_acctById('b').reviewedAt"),J(r));
    delete a.db.b;const q=JSON.parse(await a.run("window.acctPickClear(['b','zz']).then(x=>JSON.stringify(x))"));s.ok('one that cannot be read, and one that is gone',q.ok===0&&/^Could not be read/.test(q.left[0].why)&&/no longer/.test(q.left[1].why),J(q));}
  for(const role of ['store','manager']){const a=app({role,u:'raees',name:'Raees'});a.seed([E('a')]);await a.run("window.acctPickClear(['a'])");await a.run("window.acctReview('a')");await a.run("_acctClearOne('a')");s.ok(role+': cannot clear, by any door',a.log.length===0&&!/acct-pick/.test(a.page()));}

  s.section('_acctFindDuplicate');
  {const a=app(),f=(e,l)=>{const r=a.run(`(_acctFindDuplicate(${J(e)},${J(l)})||{})._id||''`);return r;},n=o=>{const e=E('',o);delete e._id;return e;},old=[E('x')];
    s.eq('same vendor, amount and date',f(n(),old),'x');s.eq('void is ignored',f(n(),[E('x',{status:'void'})]),'');s.eq('another day',f(n({date:'2020-01-01'}),old),'');s.eq('another amount',f(n({amount:101}),old),'');s.eq('another vendor',f(n({vendorId:'vb'}),old),'');
    s.eq('an entry is never its own duplicate',f(E('x'),old),'');s.eq('a runner, however the name is typed',f(n({type:'runner_pay',vendorId:null,person:' runner  A'}),[E('x',{type:'runner_pay',vendorId:null,person:'Runner A'})]),'x');
    s.eq('a bill with no vendor, by who was paid',f(n({vendorId:null,payee:'Painter'}),[E('x',{vendorId:null,payee:'painter'})]),'x');s.eq('nobody named: no guess',f(n({vendorId:null}),[E('x',{vendorId:null})]),'');
    s.eq('paying today\'s credit bill is not a duplicate',f(n({type:'payment',account:'cash',source:null}),old),'');s.eq('a payment beside a bill paid when bought is',f(n({type:'payment',account:'cash',source:null}),[E('x',{source:'cash',account:'cash'})]),'x');
    s.eq('cash in is never checked',f(n({type:'cash_in'}),[E('x',{type:'cash_in'})]),'');}

  s.section('the warning on save');
  {const go=async(act,note,o)=>{const a=app(o);a.seed([E('x',{ref:'B-1',needsReview:false,reviewFlags:[]})]);const before=a.run('JSON.stringify(acctEntries[0])');
      a.run(`globalThis.__saved=[];fsAdd=async(c,d)=>{__saved.push(JSON.parse(JSON.stringify(d)));return 'n1';};globalThis.__asked=0;const _o=_acctDupAsk;_acctDupAsk=(e,h)=>{__asked++;return Promise.resolve(${J({save:act==='save',open:act==='open',note:note||''})});}`);
      const r=await a.run(`_acctWrite(Object.assign(_acctBase('purchase'),{vendorId:'va',vendorName:'Made Up Traders',amount:${(o||{}).amount||100},source:'credit',photo:'p'})${(o||{}).quiet?',true':''})`);
      return{r,saved:JSON.parse(a.run('JSON.stringify(__saved)')),asked:a.run('__asked'),same:a.run("JSON.stringify(_acctById('x'))")===before};};
    let x=await go('back');s.ok('go back: nothing saved',x.r===null&&!x.saved.length&&x.asked===1);x=await go('open');s.ok('open that entry: nothing saved',x.r===null&&!x.saved.length);
    x=await go('save','second van');const plain=(await go('back','',{on:false})).saved[0];
    s.ok('save anyway: flag and reason stored',x.saved.length===1&&x.saved[0].needsReview===true&&x.saved[0].reviewFlags.join()==='possible duplicate'&&x.saved[0].dupNote==='second van'&&x.same,J(x.saved));
    const rest=o=>{const c=Object.assign({},o);['dupNote','needsReview','reviewFlags','ts'].forEach(k=>delete c[k]);return J(c);};s.eq('everything else is what it was',rest(x.saved[0]),rest(plain));
    x=await go('save','');s.ok('no reason: no empty field',x.saved.length===1&&!('dupNote' in x.saved[0]));x=await go('back','',{amount:101});s.ok('a different amount saves straight away',x.saved.length===1&&!x.asked);x=await go('back','',{quiet:true});s.ok('the app\'s own entries are never asked about',x.saved.length===1&&!x.asked);}
  {const a=app({u:'raees',name:'Raees',role:'store'}),old=E('x',{by:'raees',reviewFlags:['possible duplicate']});a.seed([old]);a.el('f-edit-reason').value='typo';
    await a.run("_acctSaveEdit(_acctById('x'),Object.assign({},_acctById('x'),{note:'n'}))");s.eq('an edit does not take it off the owners\' list',a.run("_acctById('x').reviewFlags.join()"),'edited,possible duplicate');}
  return s;
};
