/* js/acct-view.js: totals on every list, the month-close list against acctCloseMonth itself, the vendor page's buttons, and nothing at all while it is off. */
'use strict';
const fs=require('fs'),path=require('path');
const harness=require('./harness');
const {suite,ROOT}=harness;
const J=JSON.stringify,FILES=['js/store-stock-core.js','js/store.js','js/gatepass.js','js/gp-core.js','js/gp-parties.js','js/store-accounts.js'];
const p2=n=>String(n).padStart(2,'0'),D=new Date(),LM=new Date(D.getFullYear(),D.getMonth()-1,1),LAST=LM.getFullYear()+'-'+p2(LM.getMonth()+1),NOW=D.getFullYear()+'-'+p2(D.getMonth()+1);
const G={allItems:[],allTransactions:[],allTemplates:[],allRequests:[],allActivePOs:[],allStoreCategories:[],allPoIssueRequests:[],allPoEditRequests:[],allPoShortfalls:[],auth:{currentUser:{getIdToken:async()=>'t'}},
  _ilPage:1,_ilQ:'',_ilPO:'',_ilDir:'',IL_PER:15,IL_MAX_PAGES:1000,_invFilterCat:'all',_invSearchQ:'',_invSort:'category',localStorage:{getItem:()=>null,setItem(){},removeItem(){}}};
const VENDORS=[{_id:'va',name:'Made Up Traders',kind:'supplier',terms:{mode:'credit',creditDays:15},active:true},{_id:'vb',name:'Sample Fabrics',kind:'supplier',terms:{mode:'credit',creditDays:15},active:true}];
let n=0;const E=(type,amount,o)=>Object.assign({_id:'e'+(++n),type,amount,date:LAST+'-10',month:LAST,status:'posted',ts:n,by:'raees',byName:'Raees',vendorId:'',person:'',account:'',source:'',category:''},o||{});
function app(view,o){
  o=o||{};
  const a=harness.loadApp({files:view===null?FILES:['js/acct-view.js'].concat(FILES),session:{uid:'u1',u:'ammar',name:'Ammar',role:o.role||'owner',email:'a@groovy.op'},currentPage:'acct-ledger',globals:G});
  a.seed=(e,x)=>a.run(`acctEntries=${J(e)};acctVendors=${J(VENDORS)};acctCloses=${J((x||{}).closes||[])};acctSettings=null;_acctLoaded=true;_acctLoadErr=null;_acctPeriod={preset:'all',from:'',to:''};_acctFilter={type:'',vendor:'',q:''};_acctView='all';_acctPage=0`);
  if(view)a.run("ACCT_VIEW_USERS.push('ammar')");
  a.page=(id,pre)=>a.run(`${pre||''};(()=>{const m={innerHTML:''};acctRenderPage('${id}',m);return m.innerHTML;})()`);
  return a;
}
const nums=h=>{const m=h.match(/<div class="acct-sum top">([\s\S]*?)<\/dl>/);return m?{n:+m[1].match(/<b>([\d,]+)<\/b>/)[1].replace(/,/g,''),of:+((m[1].match(/of ([\d,]+)/)||[0,'0'])[1].replace(/,/g,'')),v:Object.fromEntries([...m[1].matchAll(/<dt>(.*?)<\/dt><dd>(.*?)<\/dd>/g)].map(x=>[x[1],(x[2][0]==='−'?-1:1)*+x[2].replace(/[^\d]/g,'')]))}:null;};
module.exports=async function(){
  const s=suite('acct-view');
  // 50 entries on two pages: cash in 1000 x 25, credit bills 300 x 15, payments 200 x 8, one void, one pending
  const list=[];for(let i=0;i<25;i++)list.push(E('cash_in',1000,{account:'cash'}));for(let i=0;i<15;i++)list.push(E('purchase',300,{source:'credit',vendorId:i<10?'va':'vb'}));for(let i=0;i<8;i++)list.push(E('payment',200,{account:'cash',vendorId:'va'}));
  list.push(E('cash_in',99999,{account:'cash',status:'void'}),E('cash_in',88888,{account:'cash',status:'pending'}));

  s.section('off: every page is the same as without the file');
  {const a=app(false),b=app(null);[a,b].forEach(x=>x.seed(list));
    for(const [id,pre] of [['acct-ledger',''],['acct-ledger',"_acctView='cash'"],['acct-ledger',"_acctView='payables'"],['acct-vendors',''],['acct-vendor',"_acctVendorId='va';_acctVendorTab='statement'"],['acct-vendor',"_acctVendorId='va';_acctVendorTab='aging'"],['acct-vendor',"_acctVendorId='va';_acctVendorTab='rates'"],['acct-review',''],['acct-category',"_acctCategoryId='Other'"],['acct-runner',"_acctRunnerId='nobody'"]]){
      const x=a.page(id,pre),y=b.page(id,pre);s.ok(id+' '+pre,x===y&&x.length>50&&!/acct-sum|acct-cv|acctView/.test(x));}
    s.eq('nobody is on the list',a.run('ACCT_VIEW_USERS.length'),0);
  }

  s.section('totals add up every matching entry, not the page');
  {const a=app(true);a.seed(list);
    let r=nums(a.page('acct-ledger'));
    s.eq('all: 50 of 50, by hand',J(r),J({n:50,of:50,v:{'Money in':25000,'Money out':1600,'Net':23400,'Bought on credit':4500}}));
    s.eq('page 2 says the same',J(nums(a.page('acct-ledger','_acctPage=1'))),J(r));
    const h=a.page('acct-ledger','_acctPage=0');s.eq('above and below',(h.match(/class="acct-sum /g)||[]).length,2);s.ok('says what is left out and that it covers every page',/Not added: 1 void and 1 pending/.test(h)&&/cover every page/.test(h));
    r=nums(a.page('acct-ledger',"_acctFilter.type='payment'"));s.eq('payments only',J([r.n,r.of,r.v['Money in'],r.v['Money out'],r.v.Net]),J([8,50,0,1600,-1600]));
    r=nums(a.page('acct-ledger',"_acctFilter.type='purchase';_acctFilter.vendor='vb'"));s.eq('one vendor\'s bills',J([r.n,r.v['Money out'],r.v['Bought on credit']]),J([5,0,1500]));
    a.run("_acctFilter={type:'',vendor:'',q:''}");r=nums(a.page('acct-ledger',"_acctView='payables'"));s.eq('payables book',J([r.n,r.v]),J([23,{Bills:4500,Paid:1600,Net:2900}]));
    r=nums(a.page('acct-vendor',"_acctVendorId='va';_acctVendorTab='statement'"));s.eq('a vendor statement ends at what we owe',J([r.n,r.v,a.run("_acctVendorBalance('va')")]),J([18,{Bills:3000,Paid:1600,Net:1400},1400]));
    r=nums(a.page('acct-vendor',"_acctVendorTab='aging'"));s.eq('unpaid bills: the unpaid total is the balance',r.v['Unpaid total'],1400);
    s.eq('nothing was written',a.state.fetches.length,0);
  }
  {const a=app(true),T=(rows,k)=>JSON.parse(a.run(`JSON.stringify(_acctListTotals(${J(rows)}.map(e=>({e,fx:_acctEffect(e)})),ACCT_ACCOUNTS.map(x=>x.key),${J(k||'')}))`));
    const tr=[E('transfer',700,{account:'cash',toAccount:'mcb'})];
    s.eq('a transfer between our accounts is not money in or out',J([T(tr).in,T(tr).out]),'[0,0]');s.eq('but it leaves the cash book',J([T(tr,'cash').out,T(tr,'mcb').in]),'[700,700]');
    const pd=T([E('purchase',500,{source:'cash',account:'cash',vendorId:'va'})]);s.eq('a bill paid when bought is billed and paid',J([pd.out,pd.billed,pd.paid,pd.credit]),'[500,500,500,0]');
    s.eq('a float spend is not money out twice',J([T([E('float_out',900,{account:'cash'}),E('purchase',400,{source:'float'})]).out]),'[900]');
    s.eq('nothing',T([]).net,0);
  }

  s.section('the month-close list agrees with acctCloseMonth');
  {const base=[E('cash_in',5000,{account:'cash'})],pend=E('cash_in',10,{account:'cash',status:'pending'});
    const cases=[['no count',{c:''},'count',/Enter the counted cash/],['count below zero',{c:'-5'},'count',/Enter the counted cash/],['already closed',{c:'5000',closes:[{_id:LAST,month:LAST,cashBook:5000}]},'closed',/Already closed/],
      ['pending cash in',{c:'5000',e:[pend]},'pending',/pending cash-in/],['could not be read',{c:'5000',err:true},'load',/could not be read/],['warehouse payment waiting',{c:'5000',wh:'1 warehouse payment is not yet confirmed'},'warehouse',/not yet confirmed/],
      ['bank not a number',{c:'5000',mcb:'abc'},'bank',/as a number/],['cash differs, no note',{c:'4900'},'note',/needs a note/],['bank differs, no note',{c:'5000',mcb:'12'},'note',/needs a note/]];
    const run=async(o)=>{const a=app(true);a.seed(base.concat(o.e||[]),{closes:o.closes});
      ['counted','note','bank-mcb','bank-groovymcb','bank-ubl'].forEach(k=>{a.el('acct-close-'+k).value='';});a.el('acct-close-counted').value=o.c;a.el('acct-close-bank-mcb').value=o.mcb||'';a.el('acct-close-note').value=o.note||'';
      a.run(`globalThis.__t=[];globalThis.__asked=0;showToast=m=>__t.push(m);confirm=()=>{__asked++;return false;};loadAccountsData=async()=>{_acctLoadErr=${o.err?"{cols:['acct_entries']}":'null'};};_acctWhOn=()=>true;loadWhSales=async()=>{};whsLoadConfirmations=async()=>{};_acctWhBlockText=()=>${J(o.wh||null)};${o.err?"_acctLoadErr={cols:['acct_entries']}":''}`);
      const left=JSON.parse(a.run(`JSON.stringify(_acctCloseBlockers('${LAST}',_acctViewCloseRead('${LAST}')).filter(x=>!x.done).map(x=>[x.key,x.status]))`));
      await a.run(`window.acctCloseMonth('${LAST}')`);return{left,toast:a.run('__t.join("|")'),asked:a.run('__asked'),writes:a.state.fetches.length};};
    for(const [name,o,key,re] of cases){const r=await run(o);s.ok(name+': both say it',r.left.length>0&&r.left[0][0]===key&&re.test(r.toast)&&!r.asked&&!r.writes,J(r));}
    for(const [name,o] of [['count matches',{c:'5000'}],['differs, with a note',{c:'4900',note:'torn note'}],['pending in a later month',{c:'5000',e:[E('cash_in',10,{account:'cash',status:'pending',month:NOW,date:NOW+'-01'})]}]]){const r=await run(o);s.ok(name+': nothing on the list, and the close asks to go on',!r.left.length&&r.asked===1,J(r));}
    const all=await run({c:'',mcb:'abc',e:[pend],wh:'waiting'});s.eq('all of them at once',J(all.left),J([['count','todo'],['pending','todo'],['warehouse','todo'],['bank','fix']]));
    const a=app(true,{});a.seed(base);a.run("session.u='someowner';ACCT_VIEW_USERS.push('someowner')");s.eq('an owner who does not see every bill is told so',a.run(`_acctCloseBlockers('${LAST}',_acctViewCloseRead('${LAST}'))[0].key`),'who');
    const src=fs.readFileSync(path.join(ROOT,'js/store-accounts.js'),'utf8'),f=src.slice(src.indexOf('window.acctCloseMonth='),src.indexOf('window.acctSaveSettings='));
    s.eq('acctCloseMonth has no refusal the list does not know',(f.slice(0,f.indexOf(':confirm(')).match(/[{ ]no\(/g)||[]).length,10);s.eq('and every one of them goes through that one helper',(f.slice(0,f.indexOf(':confirm(')).match(/showToast\(/g)||[]).length,1);
  }

  s.section('pressing Close');
  {const a=app(true);a.seed([E('cash_in',5000,{account:'cash'})]);const h=a.page('acct-review');
    s.ok('the button is never disabled and goes through the list',new RegExp(`onclick="window.acctViewClose\\('${LAST}'\\)">Close`).test(h)&&/id="acct-cv"/.test(h));
    s.ok('every status has a sign and a word',/✓<\/span> Done/.test(h)&&/!<\/span> To do/.test(h));
    a.run(`globalThis.__c=[];window.acctCloseMonth=async m=>{__c.push(m);};_acctRerender=()=>{}`);const box=a.el('acct-cv');box.dataset={month:LAST};box.querySelector=()=>null;a.el('acct-close-counted').value='';
    await a.run(`window.acctViewClose('${LAST}')`);s.eq('it always runs the real close, once',a.run('__c.join()'),LAST);
    s.ok('and says what is left',/1 thing to fix first\. Nothing was closed\./.test(box.innerHTML)&&/class="hit"/.test(box.innerHTML),box.innerHTML.slice(0,200));
  }

  s.section('from the vendor\'s own page');
  {const a=app(true);a.seed(list);const h=a.page('acct-vendor',"_acctVendorId='va';_acctVendorTab='statement'");
    s.ok('Pay is today\'s call, with the balance on it',/onclick="window\.acctForm\('payment',\{vendorId:'va'\}\)">Pay [^<]*1,400</.test(h));s.ok('new entry and statement',/acctViewVendorMenu\('va'\)/.test(h)&&/>Statement<\/button>/.test(h));
    a.run('globalThis.__f=[];window.acctForm=(t,p)=>__f.push([t,p])');a.el('f-vendor').value='va';
    a.run("window.acctViewVendorForm('purchase','va');window.acctViewVendorForm('payment','va')");s.eq('the same form call, with the vendor',a.run('JSON.stringify(__f)'),J([['purchase',{vendorId:'va'}],['payment',{vendorId:'va'}]]));s.ok('the vendor is locked',a.el('f-vendor').disabled===true);
    const m=app(true,{role:'manager'});m.seed(list);s.ok('someone who may not record gets no buttons',!/acctViewVendorMenu|>Pay /.test(m.page('acct-vendor',"_acctVendorId='va'")));
  }
  const src=fs.readFileSync(path.join(ROOT,'js/acct-view.js'),'utf8');
  s.ok('the file writes nothing and has no long dash in its text',!/fsSet|fsAdd|_acctWrite|setDoc|updateDoc|fetch\(|—/.test(src));
  return s;
};
