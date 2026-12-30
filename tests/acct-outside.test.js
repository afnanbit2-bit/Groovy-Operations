/* Store Accounts: the bills and balances of outside work vendors (printing, embroidery, sublimation, garment dye) are for afnan, ammar and mustafa only.
   Not held here: the database rules, which still let any signed-in login read acct_entries and acct_vendors. */
'use strict';
const harness=require('./harness');
const {suite}=harness;
const FILES=['js/store-stock-core.js','js/store.js','js/gatepass.js','js/gp-core.js','js/gp-parties.js','js/vendor-pass.js','js/store-accounts.js'];
const J=JSON.stringify,pad=n=>String(n).padStart(2,'0'),D=new Date(),DAY=D.getFullYear()+'-'+pad(D.getMonth()+1)+'-'+pad(D.getDate()),MONTH=DAY.slice(0,7);
const WHO={afnan:'owner',ammar:'owner',mustafa:'manager',arfat:'manager',raees:'store',other:'owner'};
const V=(id,name,o)=>Object.assign({_id:id,name,kind:'goods',terms:{mode:'credit',creditDays:30},contact:{person:'Mr '+id,phone:'0300-'+id},supplies:['s-'+id],notes:'rate 77 '+id,active:true,openingBalance:9999},o||{});
let n=0;const E=(type,o)=>Object.assign({_id:'e'+(++n),type,date:DAY,month:MONTH,ts:n,by:'raees',byName:'Raees',vendorId:null,vendorName:'',person:'',account:null,source:null,floatId:null,amount:0,lines:[],category:'',ref:'',note:'',status:'posted',reviewFlags:[]},o||{});
const VENDORS=[V('thread','Karachi Thread House'),V('asg','ASGHAR  Printing'),V('nisa','Al-Nisa Embroidery'),V('feb','Feb Knit'),V('aqib','Aqib Sublimation'),V('star','Star Prints'),V('bila','Bilal Works'),V('moon','Moon Trims',{outside:false}),V('mark','Plain Name',{outside:true}),V('stitch','Zee Stitching')];
const MONEY={thread:101,asg:20011,nisa:20023,feb:20047,aqib:20081,star:20101,bila:20143,moon:307,mark:20161,stitch:503};
const OUT=['asg','nisa','feb','aqib','star','bila','mark'];
const ENTRIES=()=>[E('cash_in',{account:'cash',via:'cash',amount:50000}),E('float_out',{_id:'fl',person:'Noman',account:'cash',amount:1000,category:'Other'}),E('float_out',{_id:'fl2',person:'Noman',account:'cash',amount:900,category:'Other'})]
  .concat(VENDORS.map(v=>E('purchase',{_id:'b-'+v._id,vendorId:v._id,vendorName:v.name,source:'credit',amount:MONEY[v._id],category:'Cat '+v._id,ref:'R-'+v._id,lines:[{desc:'work '+v._id,itemCode:'I-'+v._id,qty:1,rate:MONEY[v._id],total:MONEY[v._id]}]})),
    [E('purchase',{_id:'payee',payee:'Asghar Printing',source:'cash',account:'cash',amount:20201}),E('payment',{_id:'pay',vendorId:'asg',vendorName:'Asghar Printing',account:'cash',amount:333}),E('purchase',{_id:'onfloat',vendorId:'nisa',vendorName:'Al-Nisa',source:'float',floatId:'fl',person:'Noman',amount:20219})]);
const PASS=(dest,purpose,o)=>Object.assign({id:'GP-'+dest,ts:1,gpType:'garments',gpReason:'process',poId:'PO-1',dest,purpose,date:DAY,expectReturn:true,totalUnits:480,items:[{size:'M',units:480}]},o||{});
const PASSES=[PASS('Asghar Printing','Printing'),PASS('STAR PRINT','Printing'),PASS('Bilal Works','Embroidery'),PASS('Moon Trims','Printing'),PASS('Zee Stitching','Stitching'),PASS('Karachi Thread House','Printing',{poId:null})];
const PARTIES=[{key:'star_prints',name:'Star Prints',aliases:['Star Print']}];
async function app(u,o){
  o=o||{};const xlsx=[];
  const a=harness.loadApp({files:FILES,session:{uid:u,u,name:u,role:WHO[u],email:u+'@groovy.op'},currentPage:'acct-ledger',globals:{allItems:[],allTransactions:[],allTemplates:[],allRequests:[],allActivePOs:[],allStoreCategories:[],allPoIssueRequests:[],allPoEditRequests:[],allPoShortfalls:[],
    auth:{currentUser:{getIdToken:async()=>'tok'}},_ilPage:1,_ilQ:'',_ilPO:'',_ilDir:'',IL_PER:15,IL_MAX_PAGES:1000,_invFilterCat:'all',_invSearchQ:'',_invSort:'category',localStorage:{getItem:()=>null,setItem(){},removeItem(){}},
    XLSX:{utils:{aoa_to_sheet:aoa=>({aoa}),book_new:()=>({sheets:[]}),book_append_sheet:(wb,ws,k)=>{wb.sheets.push([k,ws.aoa]);}},writeFile:(wb,f)=>{xlsx.push({f,sheets:wb.sheets});}}}});
  a.xlsx=xlsx;
  a.run(`var T=[],W=[];showToast=(m,e)=>{T.push(String(m));};fsSet=async(c,i,d)=>{W.push([c,i,d]);};fsAdd=async(c,d)=>{W.push([c,'',d]);return 'new'+W.length;};_acctFsMask=async(...x)=>{W.push(x);};
    var DB=${J({acct_vendors:o.vendors||VENDORS,acct_entries:o.entries||ENTRIES(),acct_settings:[],acct_closes:o.closes||[]})};
    fsList=async c=>{if(${J(o.fail||'')}===c)throw new Error('refused');return JSON.parse(JSON.stringify(DB[c]||[]));};_acctQueryRange=c=>fsList(c);_storeLoadAt=Date.now();loadStoreData=async()=>{};
    gppLoad=async()=>{_gpp.parties=${J(PARTIES)};_gpp.settingsLoaded=true;};var _posLoadFailed=null,tried=false,gplEnsureLoaded=()=>{if(tried)return null;tried=true;${o.noPass?'return Promise.reject(new Error("offline"))':`allPasses=${J(PASSES)};_posLoadFailed=[];return Promise.resolve()`}};1`);
  await a.run('loadAccountsData()');
  a.html=(id,set)=>a.run(`(()=>{${set||''};currentPage='${id}';const m={innerHTML:''};_acctPeriod={preset:'all'};acctRenderPage('${id}',m);return m.innerHTML;})()`);
  a.toast=()=>a.run('T.splice(0).join(" | ")');a.writes=()=>a.run('JSON.stringify(W.splice(0))');
  return a;
}
const num=s=>s.replace(/,/g,'');
const leaks=(s,ids)=>(ids||OUT).filter(id=>num(s).includes(String(MONEY[id]))||s.includes('R-'+id)||s.includes('work '+id)||s.includes('rate 77 '+id)).concat(/20201|20219/.test(num(s))?['cash or float bill']:[]);
module.exports=async function(){
  const s=suite('acct-outside');
  for(const u of ['raees','arfat','other']){
    const a=await app(u);
    s.eq(u+': the entries of outside work vendors are out of memory',a.run(`acctEntries.map(e=>e._id).filter(i=>/^(b-(${OUT.join('|')})|payee|pay|onfloat)$/.test(i)).join()`),'');
    s.eq(u+': the shop, trim and stitching vendors stay',a.run('acctVendors.map(v=>v._id).sort().join()'),'moon,stitch,thread');
    s.eq(u+': what is kept of the others is name, contact and active',a.run('[...new Set(_acctOutside.flatMap(v=>Object.keys(v)))].sort().join()+" "+_acctOutside.map(v=>v._id).sort().join()'),'_id,active,contact,name '+OUT.slice().sort().join());
    s.eq(u+': owed to vendors leaves them out',a.run('_acctTotalPayables()'),101+307+503);
    for(const [id,set] of [['acct-ledger',"_acctView='all'"],['acct-ledger',"_acctView='payables'"],['acct-ledger',"_acctView='cash'"],['acct-ledger',"_acctView='all';_acctFilter.q='asghar'"],['acct-ledger',"_acctFilter={type:'',vendor:'asg',q:''}"],['acct-vendors',"_acctFilter={type:'',vendor:'',q:''}"],['acct-category',"_acctCategoryId='Cat asg'"],['acct-runner',"_acctRunnerId='Noman'"],['acct-consumables',''],['acct-review','']].concat(OUT.map(i=>['acct-vendor',`_acctVendorId='${i}'`]))){
      const h=a.html(id,set);s.eq(`${u}: no hidden money on ${id} ${set}`,leaks(h).join(),'');s.ok(`${u}: ${id} says so`,h.includes('Outside work vendors are not included.'));
    }
    const list=a.html('acct-vendors');s.ok(u+': the list still names them, for the gate passes',/ASGHAR {2}Printing<\/b><\/td><td colspan="2">Outside work: gate passes only/.test(list));
    const page=a.html('acct-vendor',"_acctVendorId='asg'");
    s.ok(u+': the page has name, contact and the gate pass with its pieces',/ASGHAR {2}Printing/.test(page)&&/0300-asg/.test(page)&&/Mr asg/.test(page)&&/GP-Asghar Printing/.test(page)&&/480/.test(page));
    s.ok(u+': the page has no statement, terms, pay, edit or Excel',!/Statement|Rate card|Unpaid|Balance owed|Credit ·|acctForm|acctVendorWizard|acctExportVendor/.test(page.slice(page.indexOf('Outside work vendor.')-900)));
    for(const c of ["window.acctExportVendor('asg')","window.acctConsPdf('asg','"+MONTH+"')","window.acctOpenConsumable('asg')"]){await a.run(c);s.ok(`${u}: refused, not only hidden: ${c}`,/outside work vendor/.test(a.toast()));}
    await a.run("window.acctOpenEntry('b-asg')");s.ok(u+': a direct link to a hidden bill finds nothing',/Entry not found/.test(a.toast()));
    await a.run('window.acctExportStatement()');await a.run("window.acctExportVendor('thread')");await a.run('window.acctExportPayables()');
    s.eq(u+': three Excel files, none with hidden money',a.xlsx.length+' '+leaks(J(a.xlsx)).join(),'3 ');
    s.ok(u+': the statement and the payables files say so',[0,2].every(i=>J(a.xlsx[i]).includes('Outside work vendors are not included.')));
    if(u==='other'){a.toast();await a.run(`window.acctCloseMonth('${MONTH}')`);s.ok('an owner who is not one of the three cannot close the month on a part of the books',/Afnan or Ammar closes the month/.test(a.toast()));}
  }
  for(const u of ['afnan','ammar','mustafa']){
    const a=await app(u);
    s.eq(u+': sees every vendor and entry',a.run('acctVendors.length+" "+acctEntries.length+" "+_acctOutside.length'),`10 ${ENTRIES().length} 0`);
    const h=a.html('acct-vendors')+a.html('acct-ledger',"_acctView='all'");s.eq(u+': all the money is on the pages',OUT.filter(i=>!num(h).includes(String(MONEY[i]))).join(),'');s.ok(u+': no line about a part',!/are not included/.test(h));
    const p=a.html('acct-vendor',"_acctVendorId='asg'");s.ok(u+': the vendor page has the statement and says who does not see it',/Statement/.test(p)&&/outside work<\/span>/.test(p)&&num(p).includes('19678'));
    await a.run("window.acctExportVendor('asg')");s.ok(u+': exports it',num(J(a.xlsx)).includes('20011'));
  }
  // Raees writes
  let a=await app('raees');
  for(const c of ["window.acctForm('purchase',{vendorId:'asg'})","window.acctForm('payment',{vendorId:'nisa'})","window.acctVendorWizard('feb')"]){a.run(c);s.ok('Raees is told who does it: '+c,/Only Afnan, Ammar and Mustafa/.test(a.toast()));}
  for(const o of ["{vendorId:'asg',vendorName:'ASGHAR  Printing'}","{payee:'Febknit'}","{vendorName:'Star Print'}"]){s.eq('a write is refused: '+o,await a.run(`_acctWrite(Object.assign(_acctBase('purchase'),{amount:5,source:'cash',account:'cash'},${o}))`),null);s.ok('… and says who records it',/Afnan, Ammar or Mustafa records/.test(a.toast()));}
  s.eq('nothing was written',a.writes(),'[]');
  s.ok('a shop bill is still saved',!!await a.run("_acctWrite(Object.assign(_acctBase('purchase'),{amount:5,source:'credit',vendorId:'thread',vendorName:'Karachi Thread House'}))"));a.writes();
  s.ok('the forms do not list them, and say why',!/ASGHAR/.test(a.run("_acctVendorOptions('')"))&&/Outside work vendors are not listed/.test(a.run('_acctOutFormHint()')));
  await a.run("window.acctVoid('fl')");s.ok('a float that paid a hidden bill cannot be voided by him',/outside work bill was paid from this float/.test(a.toast())&&a.writes()==='[]');
  s.ok('… nor changed',/outside work bill/.test(a.run("_acctEditBlock(_acctById('fl'))")));s.eq('… another float can',a.run("_acctEditBlock(_acctById('fl2'))"),null);
  a.run("prompt=()=>'Test';_acctWizard={step:0,data:{name:'x',terms:{mode:''},meter:{},contact:{}}};document.getElementById=i=>i==='wz-name'?{value:'Asghar Printing'}:null;1");
  await a.run('window.acctWzNav(1)');s.ok('he cannot make a second Asghar Printing',/outside work vendor/.test(a.toast())&&a.run('_acctWizard.step')===0);
  // not judged yet: the usual four are hidden all the same
  a=await app('raees',{noPass:true});s.eq('gate passes could not be read: the usual four and a marked one are hidden',a.run('_acctOutside.map(v=>v._id).sort().join()'),'aqib,asg,feb,mark,nisa');
  a.run(`allPasses=${J(PASSES)};1`);s.eq('passes read later: the next paint hides the rest',leaks(a.html('acct-vendors')).join()+a.run('_acctOutside.length'),''+OUT.length);
  a=await app('raees',{fail:'acct_vendors'});s.eq('vendors could not be read: the bills go by the name on them',a.run(`acctEntries.map(e=>e._id).filter(i=>/^b-/.test(i)).sort().join()`),'b-mark,b-stitch,b-thread');
  a=await app('raees',{closes:[{_id:'2020-01',month:'2020-01',cashBook:5,payables:{asg:7000,thread:40}}]});s.eq('a closed month: only what is owed to the others',a.run('_acctTotalPayables()'),101+307+503+40);s.eq('… and their figure is not in memory',a.run('Object.keys(acctCloses[0].payables).join()'),'thread');
  // balances: the drawer Raees counts, with the payments he does not see listed
  const day=k=>{const d=new Date();d.setDate(d.getDate()-k);return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());},at=(k,t,o)=>E(t,Object.assign({date:day(k),month:day(k).slice(0,7),ts:9000-k*10},o));
  const BOOK=[at(9,'cash_in',{account:'cash',amount:90000}),at(9,'cash_in',{account:'ubl',amount:40000}),at(8,'float_out',{_id:'f1',person:'Noman',account:'cash',amount:5000}),at(7,'payment',{vendorId:'asg',vendorName:'Asghar Printing',account:'cash',amount:20011}),at(6,'purchase',{source:'cash',account:'cash',amount:101,vendorId:'thread',vendorName:'Karachi Thread House'}),at(5,'purchase',{source:'float',floatId:'f1',person:'Noman',vendorId:'nisa',vendorName:'Al-Nisa',amount:2023}),at(4,'purchase',{payee:'Febknit',source:'ubl',account:'ubl',amount:20047}),
    at(4,'payment',{vendorId:'asg',vendorName:'Asghar Printing',account:'cash',amount:777,status:'void'}),at(3,'purchase',{source:'credit',vendorId:'aqib',vendorName:'Aqib Sublimation',amount:20081}),at(2,'purchase',{source:'cash',account:'cash',amount:307,vendorId:'moon',vendorName:'Moon Trims'})];
  const r=await app('raees',{entries:BOOK}),f=await app('afnan',{entries:BOOK});
  for(let k=10;k>=0;k--)s.eq(`the balances ${k} days ago are the ones Afnan sees`,r.run(`JSON.stringify((({cash,mcb,groovymcb,ubl,floats})=>({cash,mcb,groovymcb,ubl,f:Object.values(floats).map(x=>[x.id,x.out,x.used,x.back])}))(_acctBalances('${day(k)}')))`),f.run(`JSON.stringify((({cash,mcb,groovymcb,ubl,floats})=>({cash,mcb,groovymcb,ubl,f:Object.values(floats).map(x=>[x.id,x.out,x.used,x.back])}))(_acctBalances('${day(k)}')))`));
  s.eq('cash in hand is the real figure',r.run('_acctBalances().cash'),90000-5000-20011-101-307);s.eq('the float keeps its real remainder',r.run('_acctOpenFloats()[0].left'),5000-2023);
  for(const v of ['cash','ubl']){const q=`(()=>{_acctPeriod={preset:'custom',from:'${day(8)}',to:'${day(0)}'};_acctView='${v}';const x=_acctRows();return JSON.stringify([x.opening,x.closing,x.rows.filter(y=>['Karachi Thread House','Moon Trims'].includes(y.e.vendorName)).map(y=>y.bal)]);})()`;s.eq(v+' book: opening, closing and the balance beside each listed row',r.run(q),f.run(q));}
  s.eq('… and the hidden rows are not in it',r.run(`_acctView='cash';_acctRows().rows.map(x=>x.e.type).join()`),'float_out,purchase,purchase');
  const hid=t=>/20,?011|20,?047|20,?081|2,?023|Asghar|Nisa|Febknit|Aqib/.test(t),line='The balance also includes payments that are not listed here.';
  let h=r.html('acct-ledger',"_acctView='cash'");s.ok('the cash page: the drawer, one line, no name and no amount',/64,581/.test(h)&&h.split(line).length===2&&!hid(h));
  h=r.html('acct-ledger',"_acctView='cash';_acctFilter.q='asghar'");s.ok('search finds nothing of them',/No entries/.test(h));r.run("_acctFilter.q='';1");
  s.eq('nothing of the vendor is kept with the hidden payments',r.run("[...new Set(_acctOutMoney.flatMap(x=>Object.keys(x)))].some(k=>/vendor|payee|note|ref|lines|_id/.test(k))"),false);
  await r.run(`window.acctExportStatement('${day(8)}','${day(0)}')`);await f.run(`window.acctExportStatement('${day(8)}','${day(0)}')`);
  const X=J(r.xlsx),sh=(a,n)=>a.xlsx[0].sheets.find(x=>x[0]===n)[1],close=(a,n)=>sh(a,n).find(x=>x[2]==='Closing balance')[8],open=(a,n)=>sh(a,n)[1][8];
  s.eq('Excel daybook: opening and closing as Afnan has them',[open(r,'Cash book'),close(r,'Cash book'),close(r,'UBL book')].join(),[open(f,'Cash book'),close(f,'Cash book'),close(f,'UBL book')].join());
  s.ok('… without the payments, with the line only on the books they touch',!hid(X)&&J(sh(r,'Cash book')).includes(line)&&J(sh(r,'UBL book')).includes(line)&&!J(sh(r,'MCB book')).includes(line)&&!J(f.xlsx).includes(line));
  h=r.run("(()=>{let c='';const o=_acctModal;_acctModal=(t,b,x)=>{c=t+b+x;};window.acctOpenEntry('f1');_acctModal=o;return c;})()");s.ok('the float says why the list and the rest differ',h.includes(line)&&/2,977/.test(h)&&!/Nisa|2,023/.test(h));
  const c1=await app('raees',{entries:[E('cash_in',{account:'cash',amount:500}),E('purchase',{source:'credit',vendorId:'asg',vendorName:'Asghar Printing',amount:20011})]});h=c1.html('acct-ledger',"_acctView='cash'");s.ok('only a bill on credit: the balance adds up, so no line about it',!h.includes(line)&&h.includes('Outside work vendors are not included.'));
  // the mark
  a=await app('afnan');a.run(`allPasses=${J(PASSES)};1`);s.eq('"No" opens a vendor the passes name, never one of the usual four',a.run("[{name:'Bilal Works',outside:false},{name:'Asghar Printing',outside:false},{name:'Bilal Works'},{name:'Any',outside:true},{name:'Asghar Stationery'},{name:'Nisar Hardware'}].map(_acctOutVendor).join()"),'false,true,true,true,false,false');
  a.run("allPasses=[];allPOs=[{id:'PO-2',flow:2,code:'X',work:{printing:true},jobs:[{kind:'printing',vendor:'Delta Arts'}]}];_plibD={art:{X:{work:{dye:{vendor:'Rang Mahal'}}}}};1");s.eq('a vendor on a PO, and one on a product',a.run("[_acctOutName('delta arts'),_acctOutName('RANG MAHAL'),_acctOutName('Zee')].join()"),'true,true,false');
  a.run("document.getElementById=()=>null;_acctWizard={id:'moon',editing:true,data:JSON.parse(JSON.stringify(_acctVendor('moon')))};1");a.writes();await a.run('_acctWzSave()');s.eq('saving a profile keeps the mark',JSON.parse(a.writes())[0][2].outside,false);
  s.eq('the three are the managers of the gate pass settings',a.run('ACCT_OUTSIDE_USERS.slice().sort().join()'),a.run('GPC_SETTINGS_USERS.slice().sort().join()'));
  // Mustafa: bills and payments of vendors marked outside work, nothing else (Afnan, 28 Dec 2026)
  const MV=[V('asg','Asghar Printing',{outside:true}),V('nisa','Al-Nisa Embroidery',{outside:true}),V('aqib','Aqib Sublimation'),V('thread','Karachi Thread House')];
  const ME=()=>[E('purchase',{_id:'his',by:'mustafa',byName:'Mustafa',vendorId:'asg',vendorName:'Asghar Printing',source:'credit',amount:700,expense:true,lines:[{desc:'Print',qty:1,rate:700,total:700}]}),E('payment',{_id:'rae',vendorId:'asg',vendorName:'Asghar Printing',account:'cash',amount:50}),E('purchase',{_id:'shop',by:'mustafa',vendorId:'thread',vendorName:'Karachi Thread House',source:'credit',amount:90}),E('float_out',{_id:'fl',person:'Noman',account:'cash',amount:300})];
  const mus=async()=>{const x=await app('mustafa',{vendors:MV,entries:ME()});x.run("var CAP={};_acctModal=(t,b,f,o)=>{CAP={t,b,f};if(!(o&&o.edit))_acctEditId=null;};1");x.cap=c=>{x.run('CAP={};1');x.run(c);return JSON.parse(x.run('JSON.stringify(CAP)'));};x.vals=o=>x.run(`document.getElementById=i=>(${J(o)})[i]===undefined?null:{value:(${J(o)})[i],focus(){},style:{},classList:{toggle(){}}};1`);return x;};
  a=await mus();
  h=a.html('acct-vendor',"_acctVendorId='asg'");s.ok('Mustafa: a marked vendor has Record purchase and Pay, not Edit profile',/Record purchase/.test(h)&&/acctForm\('payment'/.test(h)&&!/Edit profile|Deactivate|Delete vendor/.test(h)&&!/once Afnan or Ammar/.test(h));
  h=a.html('acct-vendor',"_acctVendorId='aqib'");s.ok('… one without the mark says what is needed',!/acctForm/.test(h)&&/once Afnan or Ammar sets "Outside work" to Yes/.test(h));
  h=a.html('acct-vendor',"_acctVendorId='thread'");s.ok('… a shop vendor is view only, as before',!/acctForm|once Afnan/.test(h)&&/Statement/.test(h));
  s.ok('… the vendors page has no New vendor',!/New vendor/.test(a.html('acct-vendors')));
  h=a.cap('window.acctNewMenu()').b;s.eq('New entry offers a purchase and a payment',[...h.matchAll(/acctForm\('(\w+)'\)/g)].map(x=>x[1]).join(),'purchase,payment');
  for(const x of ['cash_in','transfer','float_out','float_in','runner_pay','adjust'])s.eq('no form for '+x,a.cap(`window.acctForm('${x}')`).b,undefined);
  s.eq('no form for a shop vendor or one without the mark',[a.cap("window.acctForm('purchase',{vendorId:'thread'})").b,a.cap("window.acctForm('payment',{vendorId:'aqib'})").b].join(),',');
  for(const x of ['purchase','payment']){h=a.cap(`window.acctForm('${x}')`).b;s.ok(x+' form: the marked vendors only, and why',/Asghar Printing/.test(h)&&/Al-Nisa/.test(h)&&!/Karachi|Aqib|New vendor|New category/.test(h)&&/Only outside work vendors are listed/.test(h));s.ok(x+' form: the accounts to pay from, as for an owner',/data-v="cash"/.test(h)&&/data-v="ubl"/.test(h));}
  s.ok('purchase form: no question about a vendor, none can be left out',/display:none"><label>Does it have a vendor/.test(a.cap("window.acctForm('purchase',{category:'Wages'})").b));
  a.writes();a.toast();a.vals({'f-vendor':'asg','f-amount':'400','f-acc':'cash','f-date':DAY,'f-note':'','f-ref':''});await a.run("window.acctSubmit('payment')");
  let w=JSON.parse(a.writes());s.eq('his payment is saved, in his name',[w.length,w[0]&&w[0][0],w[0]&&w[0][2].by,w[0]&&w[0][2].vendorId,w[0]&&w[0][2].amount].join(),'1,acct_entries,mustafa,asg,400');
  a.vals({'f-vendor':'nisa','f-hasv':'yes','f-kind':'expense','f-exp-desc':'Embroidery PO-1','f-exp-amount':'5000','f-source':'credit','f-date':DAY,'f-cat':'Other'});await a.run('window.acctSubmitPurchase()');
  w=JSON.parse(a.writes());s.eq('his bill is saved',[w.length,w[0]&&w[0][2].type,w[0]&&w[0][2].vendorId,w[0]&&w[0][2].amount,w[0]&&w[0][2].source].join(),'1,purchase,nisa,5000,credit');
  for(const o of ["'payment'),{vendorId:'thread'}","'payment'),{vendorId:'aqib'}","'purchase'),{payee:'Febknit',account:'cash',source:'cash'}","'cash_in'),{account:'cash'}","'payment'),{vendorId:'asg',by:'raees'}"])s.eq('a write is refused: '+o,await a.run(`_acctWrite(Object.assign(_acctBase(${o},{amount:5}))`),null);
  s.eq('… and nothing went out',a.writes(),'[]');
  a.run('document.getElementById=()=>null;1');
  const foot=i=>a.cap(`window.acctOpenEntry('${i}')`).f;
  s.ok('his own bill: Edit and Void',/acctEditEntry/.test(foot('his'))&&/acctVoid/.test(foot('his')));for(const i of ['rae','shop','fl'])s.ok(`${i}: neither`,!/acctEditEntry|acctVoid|acctAdmin/.test(foot(i)));
  s.eq('Edit opens on his own only',[a.run("_acctEditBlock(_acctById('his'))"),a.run("_acctEditBlock(_acctById('rae'))")].join(),',You cannot change entries.');
  a.vals({'f-edit-reason':'typo'});a.toast();s.eq('his bill cannot be moved to a shop vendor',await a.run("_acctSaveEdit(_acctById('his'),Object.assign({},_acctById('his'),{vendorId:'thread'}))"),null);
  s.ok('… a changed amount is saved',!!await a.run("_acctSaveEdit(_acctById('his'),Object.assign({},_acctById('his'),{amount:800}))"));w=JSON.parse(a.writes());s.eq('… with the history, for review',[w.length,w[0][2].amount,w[0][2].edits.length,w[0][2].needsReview].join(),'1,800,1,true');
  a.run("prompt=()=>'twice';1");await a.run("window.acctVoid('rae')");await a.run("window.acctVoid('shop')");s.eq('he voids nobody else\'s, and no shop bill',a.writes(),'[]');await a.run("window.acctVoid('his')");s.eq('he voids his own',JSON.parse(a.writes())[0][2].voidedBy,'mustafa');
  // the database refuses
  a=await mus();a.run("var BTN={value:'',style:{},classList:{toggle(){}}},closed=0,NO=async()=>{throw new Error('Missing or insufficient permissions.');};fsAdd=NO;_acctFsMask=NO;window.acctModalClose=()=>{closed++;};1");
  a.run(`document.getElementById=i=>i==='f-submit'?BTN:({'f-vendor':'asg','f-amount':'400','f-acc':'cash','f-edit-reason':'typo'})[i]?{value:({'f-vendor':'asg','f-amount':'400','f-acc':'cash','f-edit-reason':'typo'})[i],style:{}}:null;1`);
  const N0=a.run('acctEntries.length');await a.run("window.acctSubmit('payment')");s.ok('refused by the database: a plain message',/Not saved: the database does not let your login do this yet\. Ask Afnan or Ammar\. What you typed is still here\./.test(a.toast()));
  s.eq('… the form stays open, ready to press again, and nothing is on the page as saved',a.run("[closed,BTN.disabled,BTN.textContent,acctEntries.length].join()"),'0,false,Record,'+N0);
  await a.run("_acctFinishEdit(_acctById('his'),Object.assign({},_acctById('his'),{amount:800}))");s.ok('… an edit the same, the old amount stays',/Not saved/.test(a.toast())&&a.run("[closed,BTN.textContent,_acctById('his').amount].join()")==='0,Save changes,700');
  a.run("var asked=[];prompt=(q,d)=>{asked.push(d);return 'entered twice';};1");await a.run("window.acctVoid('his')");await a.run("window.acctVoid('his')");s.eq('… a void offers the reason again',a.run('JSON.stringify(asked)'),J(['','entered twice']));s.ok('… and is not shown as void',/Not saved/.test(a.toast())&&a.run("_acctById('his').status")==='posted');
  for(const u of ['raees','afnan']){const x=await app(u);x.toast();x.run("fsAdd=async()=>{throw new Error('Missing or insufficient permissions.');};1");await x.run("_acctWrite(Object.assign(_acctBase('purchase'),{amount:5,source:'credit',vendorId:'thread'}))");s.ok(u+': the message is as before',/^Save failed: Missing/.test(x.toast()));}
  a=await app('arfat');s.ok('Arfat records nothing',!/New entry|acctForm/.test(a.html('acct-vendor',"_acctVendorId='thread'"))&&!await a.run("_acctWrite(Object.assign(_acctBase('payment'),{amount:5,vendorId:'thread'}))")&&!a.run('_acctOutOnly()'));
  a=await app('afnan');s.ok('Afnan still edits the profile and adds a category and vendor',/Edit profile/.test(a.html('acct-vendor',"_acctVendorId='asg'"))&&/New vendor/.test(a.run("_acctVendorOptions('')"))&&/New category/.test(a.run("_acctCatOptions('')")));
  return s;
};
