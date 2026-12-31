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
  for(const o of ["{vendorId:'asg',vendorName:'ASGHAR  Printing'}","{payee:'Febknit'}","{vendorName:'Star Print'}"]){s.eq('a write is refused: '+o,await a.run(`_acctWrite(Object.assign(_acctBase('purchase'),{amount:5,source:'cash',account:'cash'},${o}))`),null);s.ok('… and says who records it',/Afnan or Ammar records/.test(a.toast()));}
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
  // Mustafa looks, and records nothing in the store's book: his vendors are in Accounts > Vendors (Afnan, 30 Dec 2026)
  a=await app('mustafa',{vendors:[V('asg','Asghar Printing',{outside:true})],entries:[E('purchase',{_id:'his',by:'mustafa',vendorId:'asg',vendorName:'Asghar Printing',source:'credit',amount:700})]});
  a.run("var CAP=0;_acctModal=()=>{CAP++;};1");h=a.html('acct-vendor',"_acctVendorId='asg'");s.ok('Mustafa: a marked vendor is view only',/Statement/.test(h)&&!/acctForm|New entry|Edit profile/.test(h));
  a.run("window.acctNewMenu();window.acctForm('purchase');window.acctForm('payment',{vendorId:'asg'})");s.eq('… no form opens',a.run('CAP'),0);
  s.eq('… and no write goes out',[await a.run("_acctWrite(Object.assign(_acctBase('payment'),{amount:5,vendorId:'asg'}))"),a.run("_acctEditBlock(_acctById('his'))"),a.writes()].join('|'),'|You cannot change entries.|[]');
  for(const u of ['raees','afnan']){const x=await app(u);x.toast();x.run("fsAdd=async()=>{throw new Error('Missing or insufficient permissions.');};1");await x.run("_acctWrite(Object.assign(_acctBase('purchase'),{amount:5,source:'credit',vendorId:'thread'}))");s.ok(u+': a refused save says so',/^Save failed: Missing/.test(x.toast()));}
  a=await app('arfat');s.ok('Arfat records nothing',!/New entry|acctForm/.test(a.html('acct-vendor',"_acctVendorId='thread'"))&&!await a.run("_acctWrite(Object.assign(_acctBase('payment'),{amount:5,vendorId:'thread'}))"));
  a=await app('afnan');s.ok('Afnan still edits the profile and adds a category and vendor',/Edit profile/.test(a.html('acct-vendor',"_acctVendorId='asg'"))&&/New vendor/.test(a.run("_acctVendorOptions('')"))&&/New category/.test(a.run("_acctCatOptions('')")));

  // Vendors whose account moved to Accounts > Vendors leave the store for everyone; the money figures do not move
  const PREV=(()=>{const d=new Date(D.getFullYear(),D.getMonth()-1,10);return d.getFullYear()+'-'+pad(d.getMonth()+1);})(),OLD=(()=>{const d=new Date(D.getFullYear(),D.getMonth()-2,10);return d.getFullYear()+'-'+pad(d.getMonth()+1);})();
  const pv=(o,day)=>Object.assign({date:PREV+'-'+(day||'10'),month:PREV},o),MOVED=['asg','nisa','feb','aqib'],mark={day:PREV+'-20',at:5e12,by:'afnan'};
  const MB=()=>[E('cash_in',pv({account:'cash',amount:90000})),E('cash_in',pv({account:'mcb',amount:60000})),E('float_out',pv({_id:'mf',person:'Noman',account:'cash',amount:5000})),E('purchase',pv({_id:'m1',vendorId:'asg',vendorName:'Asghar Printing',source:'credit',amount:30011})),E('payment',pv({_id:'m2',vendorId:'asg',vendorName:'Asghar Printing',account:'cash',amount:20023},'12')),
    E('payment',pv({_id:'m3',vendorId:'feb',vendorName:'Febknit',account:'mcb',amount:1047},'13')),E('purchase',pv({_id:'m4',vendorId:'nisa',vendorName:'Al-Nisa',source:'float',floatId:'mf',person:'Noman',amount:2081},'14')),E('payment',pv({_id:'m5',vendorId:'asg',vendorName:'Asghar Printing',account:'cash',amount:777,status:'void'})),
    E('purchase',pv({vendorId:'thread',vendorName:'Karachi Thread House',source:'credit',amount:4001})),E('purchase',{_id:'m6',vendorId:'aqib',vendorName:'Aqib Sublimation',source:'credit',amount:6143}),E('payment',{_id:'m7',vendorId:'asg',vendorName:'Asghar Printing',account:'cash',amount:509}),E('payment',{vendorId:'thread',vendorName:'Karachi Thread House',account:'cash',amount:1000})];
  const MC=[{_id:OLD,month:OLD,cashBook:1200,mcbBook:300,books:{cash:1200,mcb:300,groovymcb:0,ubl:0},payables:{asg:7003,feb:1500,thread:40}}],mv=on=>VENDORS.filter(v=>MOVED.concat('thread').includes(v._id)).map(v=>Object.assign({},v,on&&v._id!=='thread'?{moved:mark}:{}));
  const pair=async(u,o)=>[await app(u,Object.assign({vendors:mv(false),entries:MB(),closes:MC},o)),await app(u,Object.assign({vendors:mv(true),entries:MB(),closes:MC},o))];
  const money=x=>x.run("JSON.stringify((b=>[ACCT_ACCOUNTS.map(a=>b[a.key]),Object.values(b.floats).map(f=>[f.id,f.out,f.used,f.back]),_acctTotalRunnerOwed()])(_acctBalances()))");
  for(const u of ['afnan','ammar','mustafa','arfat','raees']){
    const [b4,af]=await pair(u);
    s.eq(u+': cash, banks and floats are the same after the move',money(af),money(b4));
    for(const v of ['cash','mcb']){const q=`(()=>{_acctPeriod={preset:'all'};_acctView='${v}';const x=_acctRows();return JSON.stringify([x.opening,x.closing,x.rows.filter(y=>y.e.vendorId==='thread').map(y=>y.bal)]);})()`;s.eq(`${u}: ${v} book opens and closes the same, thread rows too`,af.run(q),b4.run(q));}
    s.eq(u+': owed to vendors is the others only',af.run('_acctTotalPayables()'),40+4001-1000);
    for(const [id,set] of [['acct-ledger',"_acctView='all'"],['acct-ledger',"_acctView='payables'"],['acct-ledger',"_acctView='cash'"],['acct-vendors',''],['acct-category',"_acctCategoryId='Other'"],['acct-runner',"_acctRunnerId='Noman'"],['acct-review','']]){
      const p=af.html(id,set);s.ok(`${u}: ${id} ${set} names none of the four and none of their money`,!/asghar|nisa|febknit|feb knit|aqib/i.test(p)&&!/30011|20023|1047|2081|6143/.test(num(p)),(p.match(/.{60}(asghar|nisa|febknit|feb knit|aqib).{60}/i)||[''])[0]);
      s.ok(`${u}: ${id} says so`,p.includes(['raees','arfat'].includes(u)?'Outside work vendors are not included.':'Vendors kept in Accounts &gt; Vendors are not included.'));
    }
    // the new-look screens (ui-kit) draw what these models hold: the same marking, whoever has the flag
    for(const [name,set] of [['Ledger',"_acctView='all'"],['Ledger',"_acctView='payables'"],['Ledger',"_acctView='cash'"],['Vendors',''],['Category',"_acctCategoryId='Other'"],['Runner',"_acctRunnerId='Noman'"],['Review','']]){
      const m=af.run(`(()=>{document.getElementById=()=>null;${set};_acctPage=0;return JSON.stringify(_acctKit${name}Model());})()`);
      s.ok(`${u}: new look, ${name} ${set} holds none of the four`,m.length>60&&!/asghar|nisa|febknit|feb knit|aqib|"(asg|feb)"/i.test(m)&&!/30011|20023|1047|2081|6143/.test(m),(m.match(/.{60}(asghar|nisa|febknit|feb knit|aqib|30011|20023|1047|2081|6143).{60}/i)||[''])[0]);
    }
    const kit=x=>x.run("(()=>{_acctView='cash';const m=_acctKitLedgerModel();return JSON.stringify([m.tiles.filter(t=>t.key!=='payables').map(t=>[t.key,t.value]),m.opening,m.closing,_acctKitReviewModel().close.cash]);})()");
    s.eq(u+': new look, the money is the same after the move',kit(af),kit(b4));
    s.ok(u+': new look on, the vendor page still says where it is',/kept in Accounts > Vendors now/.test(af.run("(()=>{const k=_acctKitOn;_acctKitOn=()=>true;_acctVendorId='asg';const h=_acctVendorPage();_acctKitOn=k;return h;})()")));
    const p=af.html('acct-vendor',"_acctVendorId='asg'");s.ok(u+': an old link says where it is, no money',/kept in Accounts > Vendors now/.test(p)&&!/Statement|Balance owed|GP-/.test(p));
    s.ok(u+': not in the pickers',!/asghar|nisa|knit|aqib/i.test(af.run("_acctVendorOptions('')")));
    await af.run('window.acctExportStatement()');await af.run('window.acctExportPayables()');s.ok(u+': nor in the Excel files',!/asghar|nisa|febknit|aqib/i.test(J(af.xlsx)));
    af.toast();await af.run("window.acctExportVendor('asg')");s.ok(u+': its file is refused',/kept in Accounts > Vendors/.test(af.toast()));
  }
  a=(await pair('afnan'))[1];a.toast();
  for(const o of ["{vendorId:'asg',vendorName:'x'}","{payee:'aqib  sublimation'}"]){s.eq('Afnan cannot record it in the store any more: '+o,await a.run(`_acctWrite(Object.assign(_acctBase('payment'),{amount:5,account:'cash'},${o}))`),null);s.ok('… and is told where',/Accounts > Vendors now\. Record it there/.test(a.toast()));}
  s.eq('… nothing went out',a.writes(),'[]');
  a.run("_acctWizard={step:0,data:{name:'x',terms:{mode:''},meter:{},contact:{}}};document.getElementById=i=>i==='wz-name'?{value:'FEB knit'}:null;1");await a.run('window.acctWzNav(1)');s.ok('… nor make it a second time',/Accounts > Vendors/.test(a.toast())&&a.run('_acctWizard.step')===0);
  // the month close: the same document, to the last field
  const now=Date.now;   // the app here shares this clock with every later suite: it is put back
  const shut=async x=>{try{x.run(`confirm=t=>{ASK=t;return true;};var ASK='';document.getElementById=i=>({'acct-close-counted':{value:'71000'},'acct-close-note':{value:'counted'},'acct-close-bank-mcb':{value:'59000'}})[i]||null;_acctWhCloseBlock=async()=>null;Date.now=()=>1.8e12;1`);x.writes();await x.run(`window.acctCloseMonth('${PREV}')`);const w=JSON.parse(x.writes());return{ask:x.run('ASK'),w,toast:x.toast()};}finally{Date.now=now;}};
  const canon=v=>J(v,(k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(i=>[i,x[i]])):x);   // a map has no order
  const [b4,af]=await pair('afnan'),q4=await shut(b4),qa=await shut(af),doc4=q4.w.find(x=>x[0]==='acct_closes');
  s.ok('a month can be closed after the move',!!doc4&&qa.w.length===q4.w.length,qa.toast);s.eq('… with the same question',qa.ask,q4.ask);
  s.eq('… and the very same close, what the store owed the four included',canon(qa.w.find(x=>x[0]==='acct_closes')),canon(doc4));s.ok('(it does hold them)',doc4&&doc4[2].payables.asg===7003+30011-20023&&doc4[2].payables.feb===1500-1047,J(doc4));
  s.eq('after the close the balances still agree',money(af),money(b4));s.eq('… and the next month sees what was owed',af.run('af=_acctBalances(null,true).payables,[af.asg,af.aqib].join()'),[7003+30011-20023-509,6143].join());
  af.html('acct-ledger','');s.eq('… also after another paint',af.run('[_acctBalances(null,true).payables.asg,_acctTotalPayables()].join()'),[7003+30011-20023-509,40+4001-1000].join());
  // for the new page
  a=(await pair('ammar'))[0];const list1=JSON.parse(await a.run('acctStoreVendors().then(x=>JSON.stringify(x))'));a=(await pair('ammar'))[1];const list2=JSON.parse(await a.run('acctStoreVendors().then(x=>JSON.stringify(x))'));
  s.eq('the set-up gets the store balance, before',J(list1.find(v=>v.id==='asg')),J({id:'asg',name:'ASGHAR  Printing',active:true,moved:null,balance:7003+30011-20023-509}));
  s.eq('… and after',J(list2.map(v=>[v.id,v.balance,!!v.moved]).sort()),J(list1.map(v=>[v.id,v.balance,v.id!=='thread']).sort()));
  s.ok('… for the two owners only',await (await app('mustafa')).run("acctStoreVendors().then(()=>false,e=>/Only Afnan and Ammar/.test(e.message))"));
  s.ok('… and never from a part of the books',await (await app('afnan',{fail:'acct_closes'})).run("acctStoreVendors().then(()=>false,e=>/could not be read \\(acct_closes\\)/.test(e.message))"));
  const sb=JSON.parse(a.run(`JSON.stringify(acctStoreBook(${J(MB().filter(e=>e.vendorId==='asg').concat(E('payment',{vendorId:'asg',account:'cash',amount:9,ts:6e12})))},5e12))`));
  s.eq('the old rows, read only, oldest first, a void one counts for nothing, one entered later is named',J(sb.rows.map(x=>[x.billed,x.paid,x.balance,x.void,x.late])),J([[30011,0,30011,false,false],[0,0,30011,true,false],[0,20023,9988,false,false],[0,509,9479,false,false],[0,9,9470,false,true]]));
  return s;
};
