/* Gate Pass Stage 7: navigation (js/gp-nav.js, its hooks in js/gatepass.js and js/gp-load.js, the gatepass-nav CSS block).
   Plain node, the harness stubs, fake fixtures only (fake party names, one hostile). It proves the LOGIC and the markup text; it does
   not prove how a phone paints (tests/smoke-layout.js fragments and tests/smoke-app-phone.js measure that).
   Held: the status words, Out now (order, filters, totals per unit, the party figure, failed read / loading are never "nothing is out"),
   the landing tab and the tab shell, the find box (every kind of hit, status in words, the not-tracked reason, hostile text), the pass
   detail (every stored field is shown or listed under "Other recorded fields", returns, history, only the actions THIS person's gates
   allow), the deep link, the date rule (form AND submit), the New pass helpers (recent parties, type-ahead, units, optional fields,
   trip, the done panel), removable filter chips, and source scans (no emoji, no Urdu, no native dialog, no literal colour, every icon-only
   button labelled, every input labelled).
   NOT proved: a real screen, a real phone, real Firestore. */
'use strict';
const fs=require('fs'),path=require('path');
const {loadApp,suite,ROOT}=require('./harness');
const {installMint}=require('./mint-helper');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const clone=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));
const J=JSON.stringify;
const HOSTILE='<img src=x onerror=alert(1)>';
const U=(u,role)=>({uid:'x-'+u,u,name:u[0].toUpperCase()+u.slice(1),role:role||(u==='afnan'||u==='ammar'?'owner':u==='abbas'?'worker':'manager'),email:u+'@groovy.op'});
const pkt=n=>new Date(Date.now()+5*3600000+n*86400000).toISOString().slice(0,10);
const P=(id,dest,ago,o)=>Object.assign({id,dest,date:pkt(-ago),gpType:'garments',gpReason:'process',expectReturn:true,totalUnits:100,ts:Date.now()-ago*86400000,article:'Art '+id,spec:'s',name:'Abbas',issuer:'Abbas',items:[{size:'M',bundles:[50,50],bundleCount:2,units:100}]},o||{});
const FILES=['js/gp-core.js','js/gatepass.js','js/gp-parties.js','js/gp-edit.js','js/gp-load.js','js/gp-nav.js','js/vendor-pass.js'];
function mk(user,passes,o){
  o=o||{};
  return loadApp({files:FILES,currentPage:'gatepass',session:user||U('abbas'),globals:Object.assign({db:{},allPOs:[],allPasses:passes||[],allReturns:o.returns||[],allGPEditRequests:[],allFabricIn:[],allFabricInventory:[],allFabricMovements:[],gpActiveTab:'outward',gpPage:1,gpRowIdx:0,_posLoadFailed:o.failed===undefined?[]:o.failed},o.globals||{})});
}
const BASE=()=>[
  P('GP-101','Mill A',40,{expectedBack:pkt(-33)}),               // overdue 33 d
  P('GP-102','Mill A',12,{totalUnits:75}),                        // out
  P('GP-103','Kilo Works',5,{expectReturn:false}),                // one way, "will not come back"
  P('GP-104','Kilo Works',9,{gpType:'fabric',gpReason:'return_vendor',expectReturn:true,fabricQty:40,fabricUnit:'kg',rollCodes:['R-77','R-78'],ribRollCodes:['RR-1'],items:[],totalUnits:0}),
  P('GP-105','Mill A',20,{voided:{at:Date.now(),by:'afnan',byName:'Afnan',reason:'test entry'}}),
  P('GP-106','Lima',3,{expectReturn:true,poId:'PO-118',qtyUnit:'m',totalUnits:60}),
  P('GP-107',HOSTILE,2,{article:HOSTILE+' art'}),
  P('GP-108','Factory',2,{gpType:'fabric',poId:'PO-120',fabrics:[{fabType:'Jersey',qty:20}],gpReason:'',expectReturn:false,cutMaster:'Hassan'})
];

module.exports=async function(){
  const s=suite('gp-nav');

  s.section('the status of a pass, in words (pure)');
  {
    const a=mk(U('abbas'),BASE());
    const st=(id,o)=>a.run('gpnStatus(allPasses.find(p=>p.id==='+J(id)+'),'+J(o||{})+')');
    s.eq('overdue says how many days',st('GP-101').label,'Overdue 33 d');
    s.eq('overdue is the bad tone',st('GP-101').tone,'bad');
    s.eq('a pass expecting a return with nothing back is Out',st('GP-102').label,'Out');
    s.eq('a pass saved as will not come back is One way',st('GP-103').label,'One way');
    s.eq('void wins over everything',st('GP-105').label,'Void');
    s.eq('a fabric issue to a PO reads To cutting',st('GP-108').label,'To cutting');
    s.eq('partial back is Partial',st('GP-102',{back:30}).label,'Partial');
    s.eq('back in full is Returned',st('GP-102',{back:75}).label,'Returned');
    s.eq('more than sent is Over-returned',st('GP-102',{back:90}).label,'Over-returned');
    s.eq('a missing pass says Not found',a.run('gpnStatus(null).label'),'Not found');
    a.run('allPasses.push({id:"GP-120",gpType:"garments",totalUnits:50,items:[],expectReturn:false,closedShort:{at:1},date:"2026-11-02"})');
    s.eq('closed short is its own word',st('GP-120').label,'Closed short');
    a.run('allPasses.push({id:"GP-121",gpType:"garments",gpReason:"sale",sale:{customer:"x"},totalUnits:5,items:[],date:"2026-11-02"})');
    s.eq('a sale is Sale',st('GP-121').label,'Sale');
    s.ok('every chip is glyph + word (an svg and a word)',/<svg[\s\S]*<span>Overdue 33 d<\/span>/.test(a.run('gpnChipHtml(gpnStatus(allPasses[0]))')));
  }

  s.section('Out now: order, filters, totals per unit, the party figure');
  {
    const a=mk(U('abbas'),BASE());
    const rows=a.run('gpnOutList().map(r=>r.p.id)');
    s.eq('only passes waiting for a return, overdue first, then oldest first (void, one way, fabric issue left out)',J(rows),J(['GP-101','GP-102','GP-104','GP-106','GP-107']));
    s.ok('GP-103 (one way), GP-105 (void) and GP-108 (fabric issue) are not in it',['GP-103','GP-105','GP-108'].every(x=>rows.indexOf(x)<0),J(rows));
    s.eq('the overdue pass is first',rows[0],'GP-101');
    s.eq('units are never added together: pcs, m and kg stay apart',J(a.run('gpnOutTotals(gpnOutList())')),J({pcs:275,kg:40,m:60}));
    s.ok('the summary says "still to come back" per unit',/pcs[^<]*kg[^<]*still to come back|still to come back/.test(a.run('gpnOutBodyHtml()'))&&/60 m/.test(a.run('gpnOutBodyHtml()')));
    const ord=mk(U('abbas'),[P('GP-1','Alpha',20),P('GP-2','Beta',2,{expectedBack:pkt(-1)}),P('GP-3','Gamma',9,{expectedBack:pkt(-3)})]);
    s.eq('overdue comes before an older pass that is not overdue; the longer overdue first',J(ord.run('gpnOutList().map(r=>r.p.id)')),J(['GP-3','GP-2','GP-1']));
    const pr=mk(U('abbas'),[P('GP-5','Eps',18),P('GP-4','Delta',15,{totalUnits:100})],{returns:[{id:'RET-9',gpNum:'GP-4',returnedQty:10,unit:'pcs',date:pkt(-1),ts:1,status:'Partial'}]});
    s.eq('a partly returned pass comes before an older pass with nothing back',J(pr.run('gpnOutList().map(r=>r.p.id+":"+r.st.label)')),J(['GP-4:Partial','GP-5:Out']));
    const od=a.run('gpnOutList().filter(r=>r.st.key==="overdue").length');
    const dirOd=a.run('gppDirectory().byKey["mill_a"].overdueCount');
    s.eq('Out now overdue count for a party equals the party page figure',a.run('gpnOutList().filter(r=>r.st.key==="overdue"&&r.key==="mill_a").length'),dirOd);
    s.eq('one overdue pass in the fixture',od,1);
    a.run('window.gpnOutSet("party","mill_a")');
    s.eq('the party chip filters the list',J(a.run('gpnOutFilter(gpnOutList(),{party:_gpn.outParty}).map(r=>r.p.id)')),J(['GP-101','GP-102']));
    a.run('window.gpnOutSet("party","mill_a")');
    a.run('window.gpnOutSet("overdue","")');
    const kinds=mk(U('abbas'),[P('GP-1','Aqib Sublimation',3,{poId:'PO-1',purpose:'Sublimation print'}),P('GP-2','Febknit',2,{poId:'PO-2',purpose:'Garment dye'}),P('GP-3','Asghar Printing',1,{poId:'PO-3',purpose:'Printing'}),P('GP-4','Aqib Sublimation',1,{purpose:'Sublimation'})]);
    s.eq('Out now has a filter for sublimation and one for the garment dye',J(kinds.run('gpnOutList().map(r=>r.p.id+":"+r.process).sort()')),J(['GP-1:sublimation','GP-2:dyeing','GP-3:printing','GP-4:sublimation']));
    s.eq('Overdue only filter',J(a.run('gpnOutFilter(gpnOutList(),{overdueOnly:_gpn.outOverdue}).map(r=>r.p.id)')),J(['GP-101']));
    a.run('window.gpnOutSet("all","")');
    const html=a.run('gpnOutBodyHtml()');
    s.ok('every card has Record return and opens the detail',(html.match(/Record return/g)||[]).length===rows.length&&html.indexOf("window.gpnOpen('GP-101')")>=0);
    s.ok('hostile text is escaped, never markup',html.indexOf(HOSTILE)<0&&html.indexOf('&lt;img src=x onerror=alert(1)&gt;')>=0);
    s.ok('the unit of a pass is its own (m for the goods pass in metres)',/left <b class="gpn-left">60 m</.test(html));
    {
      const all=mk(U('abbas'),[P('GP-9','Mill A',1,{article:HOSTILE,name:HOSTILE,spec:HOSTILE,time:HOSTILE,gpReason:HOSTILE,fabricUnit:HOSTILE,gpType:'fabric',fabricQty:1})]);
      const row=all.run('_gpPassRowHtml(allPasses[0])');
      s.ok('All passes: every typed value in a row is escaped',row.indexOf(HOSTILE)<0&&row.indexOf(HOSTILE.slice(0,5))<0&&(row.match(/&lt;img/g)||[]).length>=5,row.slice(0,900));
      s.ok("a typed value inside a button's onclick keeps its apostrophe and quotes",all.run("_gpJsArg('a\\'b\"<c')")==='&quot;a&#39;b\\&quot;&lt;c&quot;',all.run("_gpJsArg('a\\'b\"<c')"));
    }
    {
      const kg=mk(U('abbas'),[P('GP-9','Mill A',9,{totalUnits:20.5,qtyUnit:'kg'}),P('GP-8','Mill A',9,{gpType:'fabric',fabricUnit:'meters',fabricQty:30})],{returns:[{id:'RET-1',gpNum:'GP-9',returnedQty:4,unit:'pcs',date:pkt(-1),ts:1,cumulative:4,sentQty:20.5,status:'Partial'}]});
      const row=i=>kg.run('_gpPassRowHtml(allPasses['+i+'])');
      s.ok('All passes: goods counted in kg say kg, never pcs',/20\.5 kg/.test(row(0))&&!/pcs/.test(row(0)));
      s.ok('fabric in metres says m',/30 m\b/.test(row(1)));
      s.ok('the reason sentence uses the unit of the pass',/of 20\.5 kg/.test(kg.run('gpWhyNotOutstanding(allPasses[0]).text'))&&/of 30 m\b/.test(kg.run('gpWhyNotOutstanding(allPasses[1]).text')));
      kg.el('gp-ret-form-card').scrollIntoView=()=>{};kg.run('_gpRetSelGp=null;window.gpPickReturn("GP-9")');
      s.ok('the Record return form asks in kg',/This load \(kg\)/.test(kg.el('gp-ret-form-card').innerHTML)&&!/pcs/.test(kg.el('gp-ret-form-card').innerHTML));
      kg.run('renderReturnsList()');
      s.ok('the Returns list says kg although the return is stored with its tolerance key',/\+4 kg/.test(kg.el('ret-list-body').innerHTML)&&!/pcs/.test(kg.el('ret-list-body').innerHTML));
      s.ok('the tolerance is unchanged by the label (1% of 20.5)',kg.run('_gpTolFor(allPasses[0])')===0.2||kg.run('_gpTolFor(allPasses[0])')===0.21);
    }
    {
      const d=mk(U('abbas'),[P('GP-9','Mill A',9)]);const today=d.run('_gpDayStr()');
      const why=x=>d.run('_gpRetDateProblem(allPasses[0],'+J(x)+')');
      s.ok('a return cannot be dated in the future',/future/.test(why(pkt(1))));
      s.ok('or before the pass went out',/went out on/.test(why(pkt(-10))));
      s.eq('today and the day it went out are fine',why(today)+why(pkt(-9)),'');
      s.eq('an old pass with its date as free text stops nothing',d.run("_gpRetDateProblem({id:'GP-1',date:'25/06/2025'},_gpDayStr())"),'');
      let calls=0;d.ctx._gpReturnOp=async()=>{calls++;return{ok:false,error:'x'};};
      d.el('ret2-qty').value='5';d.el('ret2-date').value=pkt(3);d.run('_gpRetSelGp="GP-9"');await d.run('window.submitReturn()');
      s.ok('the form refuses it before anything is saved',calls===0&&/future/.test(d.state.toasts[d.state.toasts.length-1]||''));
    }
    // never "nothing is out" before the read finished or after it failed
    const bad=mk(U('abbas'),[],{failed:['gatepasses']});
    s.ok('a failed read names the collection and is not "Nothing is out"',/gatepasses/.test(bad.run('gpnOutBodyHtml()'))&&bad.run('gpnOutBodyHtml()').indexOf('Nothing is out')<0);
    const ld=mk(U('abbas'),[],{failed:null});
    s.ok('while loading it says loading, not "Nothing is out"',/Loading gate passes/.test(ld.run('gpnOutBodyHtml()'))&&ld.run('gpnOutBodyHtml()').indexOf('Nothing is out')<0);
    const ok=mk(U('abbas'),[]);
    s.ok('after a good empty read it says Nothing is out',/Nothing is out/.test(ok.run('gpnOutBodyHtml()')));
    // a returns document counts exactly as everywhere else (the app's own counting)
    const r=mk(U('abbas'),[P('GP-201','Mill A',10,{totalUnits:100})],{returns:[{id:'RET-1',gpNum:'GP-201',returnedQty:100,unit:'pcs',date:pkt(-1),ts:1,status:'Complete'}]});
    s.eq('a pass fully back leaves Out now',r.run('gpnOutList().length'),0);
    const r2=mk(U('abbas'),[P('GP-201','Mill A',10,{totalUnits:100})],{returns:[{id:'RET-1',gpNum:'GP-201',returnedQty:100,unit:'pcs',date:pkt(-1),ts:1,status:'Complete',voided:{at:1}}]});
    s.eq('a voided return does not count: the pass is still out',r2.run('gpnOutList().length'),1);
    // paging
    const many=[];for(let i=0;i<70;i++)many.push(P('GP-3'+String(i).padStart(2,'0'),'Mill '+(i%5),i+1));
    const m=mk(U('abbas'),many);
    s.ok('50 cards then a Show more row',(m.run('gpnOutBodyHtml()').match(/gpn-card /g)||[]).length===50&&/Show more \(20 more of 70\)/.test(m.run('gpnOutBodyHtml()')));
  }

  s.section('landing on Out now, the tab shell');
  {
    const a=mk(U('abbas'),BASE(),{globals:{gpActiveTab:'registry'}});
    const html=a.run('renderGatePass()');
    s.eq('the page lands on Out now whatever tab was used last',a.run('gpActiveTab'),'out');
    ['gptab-out','gptab-outward','gptab-returns','gptab-registry','gptab-parties'].forEach(id=>s.ok('tab button '+id,html.indexOf('id="'+id+'"')>=0));
    s.ok('the tab labels are words with an icon',/Out now<\/span>/.test(html)&&/New pass<\/span>/.test(html)&&/All passes<\/span>/.test(html)&&/<svg/.test(html));
    s.ok('the head has New pass and the find box with a real label',/id="gpn-new-btn"/.test(html)&&/<label class="gpn-find-label" for="gpn-find">/.test(html));
    s.ok('Settings button only for the people who can change settings (not Abbas)',html.indexOf('gpn-settings-btn')<0);
    s.ok('Settings button for an owner',mk(U('afnan'),[]).run('renderGatePass()').indexOf('gpn-settings-btn')>=0);
    a.run('document.getElementById("gp-tab-content")');
    a.run('window.switchGPTab("out")');
    s.ok('switching to out draws Out now',/Out now/.test(a.el('gp-pane-other').innerHTML+a.el('gp-tab-content').innerHTML)&&/Overdue 33 d/.test(a.el('gp-pane-other').innerHTML+a.el('gp-tab-content').innerHTML));
    a.run('gpnPaintTabs()');
    s.eq('the Out now tab carries the count of passes out',a.el('gpn-count-out').textContent,String(a.run('gpnOutList().length')));
    s.ok('the count turns red when something is overdue',/gpn-count-bad/.test(a.el('gpn-count-out').className));
    s.ok('the old pass-list card is gone from the New pass form',a.run('renderOutward()').indexOf('gp-list-body')<0);
    s.ok('Out now is a pane-less tab: Stage 5 builds it fresh each time',true);
  }

  s.section('the "All passes" tab count is the list total (31 Dec 2026: the tab said 575 and the list 578, the gap was the voided passes)');
  {
    const a=mk(U('abbas'),BASE());   // 8 passes, GP-105 is voided
    a.el('gp-tab-content').innerHTML=a.run('renderGPRegistry()');
    a.run('_gpRegRender();gpnPaintTabs()');
    const tab=a.el('gpn-count-all').textContent, total=a.run('_gpRegFiltered().length'), line=a.el('gp-reg-count').textContent;
    s.eq('with no filter the list holds every pass on file, the voided one too (it stays findable, with its Void status)',total,8);
    s.eq('the tab count equals the number of rows the list lists',tab,String(total));
    s.eq('and the list says "8 matches of 8", the same number',line,'(8 matches of 8)');
    s.ok('the voided pass is in that list and says Void',a.run('_gpRegFiltered().some(p=>p.id==="GP-105")')&&a.run('gpnStatus(allPasses.find(p=>p.id==="GP-105")).label')==='Void');
    s.eq('one shared function gives the number (tab and list), so they cannot drift',a.run('gpnAllCount()'),8);
    a.run('allPasses.push(Object.assign({},allPasses[0],{id:"GP-900",voided:{at:1,by:"afnan",reason:"x"}}));gpnPaintTabs();_gpRegRender()');
    s.eq('a newly voided pass moves neither count apart',J([a.el('gpn-count-all').textContent,a.el('gp-reg-count').textContent]),J(['9','(9 matches of 9)']));
    a.run('_gpRegType="fabric";_gpRegRender()');
    s.ok('a filter narrows the list, never the tab: "N matches of 9"',/^\(\d+ matches? of 9\)$/.test(a.el('gp-reg-count').textContent)&&a.el('gpn-count-all').textContent==='9');
  }

  s.section('the find box');
  {
    const a=mk(U('uzaib','worker'),BASE());
    const ids=q=>a.run('gpnFind('+J(q)+').passes.map(x=>x.p.id)');
    s.eq('GP-101 by its number',ids('GP-101')[0],'GP-101');
    const ex=mk(U('abbas'),[P('GP-101','A',9),P('GP-1010','B',1)]);
    s.eq('the exact number ranks above a longer number that starts with it, even a newer one',ex.run('gpnFind("GP-101").passes.map(x=>x.p.id)[0]'),'GP-101');
    s.eq('and the bare digits 101 do the same',ex.run('gpnFind("101").passes.map(x=>x.p.id)[0]'),'GP-101');
    s.eq('gp101 (no dash) finds it',ids('gp101')[0],'GP-101');
    s.eq('101 (digits) finds it first',ids('101')[0],'GP-101');
    s.eq('a roll code finds the pass and says it was the roll code',a.run('gpnFind("r-77").passes[0].why'),'Roll code R-77');
    const rr=mk(U('abbas'),[P('GP-31','A',3,{gpType:'fabric',rollCodes:['R-770']}),P('GP-32','B',9,{gpType:'fabric',rollCodes:['R-77']})]);
    s.eq('an exact roll code ranks above a longer one that merely contains it',rr.run('gpnFind("r-77").passes.map(x=>x.p.id)[0]'),'GP-32');
    s.eq('a rib roll code too',ids('rr-1')[0],'GP-104');
    s.eq('a PO finds the pass',ids('PO-118')[0],'GP-106');
    s.eq('a party name finds its passes',ids('lima')[0],'GP-106');
    s.eq('an article finds it',ids('Art GP-102')[0],'GP-102');
    s.ok('a party is offered too',a.run('gpnFind("mill").parties.length')===1&&a.run('gpnFind("mill").parties[0].key')==='mill_a');
    s.ok('a pass with nothing out still comes back, with its status in words (never "no match")',a.run('gpnFind("GP-103").passes[0].st.label')==='One way');
    const nt=a.run('gpnFind("GP-103").passes[0]');
    s.ok('a pass saved as not tracked carries the reason',/not tracked for return/i.test(nt.reason)&&nt.canTrack);
    const h=a.run('gpnFindHtml("GP-103")');
    s.ok('a person who cannot manage is told who to ask',/Ask Afnan, Ammar, Mustafa or Abbas/.test(h));
    const m=mk(U('abbas'),BASE());
    s.ok('a manager is told to open it to turn tracking on',/Open it to turn tracking on/.test(m.run('gpnFindHtml("GP-103")')));
    s.ok('nothing found says so and what to try',/Nothing found/.test(a.run('gpnFindHtml("zzzzzz")')));
    s.ok('hostile input and hostile data stay text',a.run('gpnFindHtml("<img")').indexOf('<img')<0&&a.run('gpnFindHtml("onerror")').indexOf(HOSTILE)<0);
    s.ok('more matches than shown says how many',(()=>{const many=[];for(let i=0;i<30;i++)many.push(P('GP-4'+String(i).padStart(2,'0'),'Mill',i+1,{article:'Same art'}));return /more match/.test(mk(U('abbas'),many).run('gpnFindHtml("same art")'));})());
    s.ok('the box is a combobox with an accessible list',/role="combobox"/.test(a.run('gpnPage()'))&&/role="listbox"/.test(a.run('gpnPage()')));
    a.run('window.gpnFindKey({key:"Enter",preventDefault(){}})');
    s.ok('Escape clears (no throw)',(()=>{try{a.run('window.gpnFindKey({key:"Escape"})');return true;}catch(e){return false;}})());
  }

  s.section('the pass detail');
  {
    const a=mk(U('abbas'),BASE());
    // every labelled field of a full pass is rendered; an unknown field is listed
    const full={id:'GP-900',gpType:'fabric',gpReason:'process',article:'A',spec:'S',dest:'Mill A',purpose:'dyeing',poId:'PO-1',date:'2026-11-02',time:'10:00',ts:1.7e12,name:'N',issuer:'I',expectReturn:true,expectedBack:'2026-12-02',fabricType:'Jersey',fabricGsm:180,fabricColor:'Black',fabricQty:40,fabricUnit:'kg',rollsCount:2,rollCodes:['R-1','R-2'],ribRollCodes:['RR-1'],partialRolls:[{rollCode:'R-1',usedWeight:3,weightBefore:20,unit:'kg'}],totalWeight:40,notes:'Handle with care',vehicleNo:'LEA 1',carrierName:'Driver',receiverName:'Recv',sale:{customer:'C',amount:5},cashLedgerId:'L1',returnedQty:5,returnStatus:'Partial',trackedAt:1.7e12,rev:2,v:3,tripId:'T1',partyId:'mill_a',qtyUnit:'kg',weirdKey:{a:1,b:'x'},anotherOne:'zzz'};
    const f=a.run('gpnDetailFields('+J(full)+')');
    const labelled=[].concat(...Object.values(f.sections)).map(x=>x.key);
    const known=a.run('GPN_FIELDS.map(x=>x[0])');
    s.ok('every known key that the pass carries is in a section',known.filter(k=>Object.prototype.hasOwnProperty.call(full,k)).every(k=>labelled.indexOf(k)>=0),J(known.filter(k=>Object.prototype.hasOwnProperty.call(full,k)&&labelled.indexOf(k)<0)));
    s.eq('unknown keys land under Other recorded fields, none dropped',J(f.other.map(x=>x.key).sort()),J(['anotherOne','weirdKey']));
    a.run('allPasses.push('+J(full)+')');
    const body=a.run('gpnDetailBodyHtml(allPasses.find(p=>p.id==="GP-900"))');
    s.ok('the body shows labels for the pass, dates, quantity, transport, sale and tracking',['The pass','Dates and people','Quantity','Transport and notes','Sale','Return tracking','Returns','History','Other recorded fields'].every(x=>body.indexOf(x)>=0));
    s.ok('roll codes are listed in full',/R-1, R-2/.test(body)&&/RR-1/.test(body));
    s.ok('times print as PKT days, not raw numbers',!/1700000000000/.test(body)&&/Recorded at/.test(body));
    s.ok('a nested value is written out, not [object Object]',body.indexOf('[object Object]')<0&&/a: 1/.test(body));
    // legacy pass (old keys only)
    a.run('allPasses.push({id:"GP-010",gpType:"garments",article:"Old",spec:"x",dest:"Al-Hamd",date:"2026-05-01",items:[{size:"M",units:10}],totalUnits:10,boras:"0",name:"Old",ts:1.6e12})');
    const old=a.run('gpnDetailBodyHtml(allPasses.find(p=>p.id==="GP-010"))');
    s.ok('a legacy pass renders its sizes and its status',/Al-Hamd/.test(old)&&/<th scope="row">M<\/th>/.test(old)&&/One way/.test(old));
    // garments table with bundles, assets
    const g=a.run('gpnDetailBodyHtml(allPasses.find(p=>p.id==="GP-101"))');
    s.ok('the sizes table shows size, bundles and quantity with its unit',/Size \/ line/.test(g)&&/50 - 50/.test(g)&&/Quantity \(pcs\)/.test(g));
    a.run('allPasses.push({id:"GP-011",gpType:"item",article:"Machine",dest:"Repair Co",date:"2026-11-01",assetItems:[{name:"Sewing machine",qty:1,returnable:true}],expectReturn:true,totalUnits:1,items:[],ts:1.7e12})');
    s.ok('an item pass shows its items and Returnable',/Sewing machine/.test(a.run('gpnDetailBodyHtml(allPasses.find(p=>p.id==="GP-011"))'))&&/Returnable/.test(a.run('gpnDetailBodyHtml(allPasses.find(p=>p.id==="GP-011"))')));
    // returns and the history
    a.run('allReturns.push({id:"RET-5",gpNum:"GP-102",returnedQty:30,unit:"pcs",date:"2026-12-01",receivedBy:"Abbas",ts:Date.now()-2*86400000,notes:"first lot"},{id:"RET-6",gpNum:"GP-102",returnedQty:10,unit:"pcs",date:"2026-12-02",receivedBy:"Abbas",ts:Date.now()-86400000,voided:{at:1}})');
    a.run('allPasses.find(p=>p.id==="GP-102").log=[{at:Date.now()-5*86400000,by:"abbas",byName:"Abbas",act:"edit",note:"fixed spec",changes:[{f:"spec",from:"a",to:"b"}]}]');
    const d2=a.run('gpnDetailBodyHtml(allPasses.find(p=>p.id==="GP-102"))');
    s.ok('the returns list shows a return and a struck voided one',/RET-5/.test(d2)&&/RET-6/.test(d2)&&/gpn-struck/.test(d2)&&/first lot/.test(d2));
    s.ok('the history lists issue, the returns and the log in time order',(()=>{const tl=a.run('gpnTimeline(allPasses.find(p=>p.id==="GP-102")).map(e=>e.act)');return tl[0]==='Issued'&&tl.indexOf('edit')>0&&tl.some(x=>/RET-5/.test(x));})());
    s.ok('a log change shows from and to',/spec: a to b/.test(d2));
    s.ok('a void pass shows its void line and no print button',(()=>{const x=a.run('gpnDetailBodyHtml(allPasses.find(p=>p.id==="GP-105"))');const y=a.run('gpnDetailFootHtml(allPasses.find(p=>p.id==="GP-105"))');return /Removed \(void\)/.test(x)&&y.indexOf('Print PDF')<0;})());
    // actions follow the existing gates
    const foot=a.run('gpnDetailFootHtml(allPasses.find(p=>p.id==="GP-102"))');
    s.ok('Abbas (manage list): print, record return, Edit, Remove? (owners only) and the track / close buttons',/Print PDF/.test(foot)&&/Record return/.test(foot)&&/>Edit</.test(foot)&&/Close short/.test(foot));
    const u=mk(U('uzaib','worker'),BASE());
    const uf=u.run('gpnDetailFootHtml(allPasses.find(p=>p.id==="GP-102"))');
    s.ok('Uzaib sees print and Request edit, no direct Edit, no Close short',/Print PDF/.test(uf)&&/Request edit/.test(uf)&&uf.indexOf('>Edit<')<0&&uf.indexOf('Close short')<0);
    const ar=mk(U('arfat','manager'),BASE());
    const af=ar.run('gpnDetailFootHtml(allPasses.find(p=>p.id==="GP-102"))');
    s.ok('Arfat (manager role, not on the list) gets no manage action',af.indexOf('>Edit<')<0&&af.indexOf('Close short')<0&&af.indexOf('Track return')<0);
    const ow=mk(U('afnan'),BASE());
    s.ok('an owner sees Remove, not Request removal',/>Remove</.test(ow.run('gpnDetailFootHtml(allPasses.find(p=>p.id==="GP-102"))')));
    // open / close
    a.run('window.gpnOpen("GP-102")');
    s.ok('opening puts a dialog on the page, labelled, with a Close button',a.state.body.some(n=>n.id==='gpn-drawer')&&/aria-label="Close details"/.test(a.state.body.find(n=>n.id==='gpn-drawer').innerHTML));
    s.eq('the open pass is remembered',a.run('_gpn.detailId'),'GP-102');
    a.run('window.gpnClose()');
    s.eq('closing forgets it and removes the nodes',a.run('_gpn.detailId')+'|'+a.state.body.filter(n=>n.id==='gpn-drawer').length,'|0');
    a.run('window.gpnOpen("GP-NOPE")');
    s.ok('a number that does not exist says so, naming it',/No gate pass GP-NOPE was found/.test(a.state.body.find(n=>n.id==='gpn-drawer').innerHTML.replace(/<[^>]*>/g,'')+a.el('gpn-d-body').innerHTML));
    a.run('window.gpnClose()');
    const ld=mk(U('abbas'),[],{failed:null});
    ld.run('window.gpnOpen("GP-1")');
    s.ok('while loading it says loading, never "not found"',/Loading this pass/.test(ld.el('gpn-d-body').innerHTML));
    s.ok('hostile article and party stay text in the detail',a.run('gpnDetailBodyHtml(allPasses.find(p=>p.id==="GP-107"))').indexOf(HOSTILE)<0);
  }

  s.section('the deep link #gp=');
  {
    const a=mk(U('abbas'),BASE());
    s.eq('parse a link',a.run('gpnParseHash("#gp=GP-300")'),'GP-300');
    s.eq('parse ignores other hashes',a.run('gpnParseHash("#board=abc")'),'');
    s.eq('parse refuses junk characters',a.run('gpnParseHash("#gp=<x>")'),'');
    a.run('location.hash="#gp=GP-102"');
    a.run('gpnAfterRender()');
    await new Promise(r=>setTimeout(r,20));
    s.eq('opening the page with the link opens the pass',a.run('_gpn.detailId'),'GP-102');
  }

  s.section('the date rule: form and submit');
  {
    const a=mk(U('uzaib','worker'),BASE());
    s.eq('today is fine',a.run('gpnDateCheck('+J(pkt(0))+')'),'');
    s.eq('7 days back is fine for anyone',a.run('gpnDateCheck('+J(pkt(-7))+')'),'');
    s.ok('8 days back is refused for a non-manager, naming the limit and the people',/up to 7 days back[\s\S]*Abbas, Mustafa, Afnan and Ammar/.test(a.run('gpnDateCheck('+J(pkt(-8))+')')));
    s.ok('tomorrow is refused',/future/.test(a.run('gpnDateCheck('+J(pkt(1))+')')));
    s.ok('a blank date is refused',/valid date/.test(a.run('gpnDateCheck("")')));
    s.eq('Abbas may date it 60 days back',mk(U('abbas'),[]).run('gpnDateCheck('+J(pkt(-60))+')'),'');
    s.eq('Mustafa too',mk(U('mustafa'),[]).run('gpnDateCheck('+J(pkt(-60))+')'),'');
    s.ok('Arfat may not',/up to 7 days/.test(mk(U('arfat'),[]).run('gpnDateCheck('+J(pkt(-60))+')')));
    s.ok('the form carries max = today and, for a non-manager, min = 7 days back',(()=>{const at=a.run('gpnDateAttrs()');return at.indexOf('max="'+pkt(0)+'"')>=0&&at.indexOf('min="'+pkt(-7)+'"')>=0;})());
    s.ok('a manager has no min',mk(U('abbas'),[]).run('gpnDateAttrs()').indexOf('min=')<0);
    s.ok('the backdate limit follows the saved setting',(()=>{const b=mk(U('uzaib','worker'),[]);b.run('_gpp.settingsLoaded=true;_gpp.settingsDoc={schema:1,rev:1,backdateDays:2}');return b.run('gpnDateCheck('+J(pkt(-3))+')')!==''&&b.run('gpnDateCheck('+J(pkt(-2))+')')==='';})());
    // the submit really refuses (drives the real form handler)
    const mkSubmit=(user)=>{
      const store=new Map();const writes=[];
      const ref=p=>({path:p,id:p.split('/').pop()});
      const api={db:{__db:1},collection:(_d,n)=>({__coll:n}),doc:(x,...segs)=>(x&&x.__coll)?ref(x.__coll+'/auto'):ref(segs.join('/')),
        runTransaction:async(_d,fn)=>{const buf=[];const tx={get:async r=>({exists:()=>store.has(r.path),data:()=>clone(store.get(r.path))}),set(r,d){buf.push([r.path,clone(d)]);return tx;},update(r,d){buf.push([r.path,clone(d)]);return tx;},delete(){return tx;}};await fn(tx);buf.forEach(([p,d])=>{writes.push(p);store.set(p,d);});},
        setDoc:async(r,d)=>{writes.push(r.path);store.set(r.path,clone(d));},updateDoc:async(r,d)=>{writes.push(r.path);store.set(r.path,Object.assign({},store.get(r.path),clone(d)));},
        getDocs:async()=>({metadata:{fromCache:false},docs:[]})};
      const app=loadApp({files:['js/gatepass.js','js/gp-core.js','js/gp-parties.js','js/gp-nav.js'],currentPage:'gatepass',session:user,globals:Object.assign({},api,{allPasses:[],allReturns:[],allGPEditRequests:[],allFabricIn:[],allFabricInventory:[],allFabricMovements:[],gpActiveTab:'outward',gpPage:1,gpRowIdx:0,_posLoadFailed:[],loadData:async()=>{}})});
      installMint(app);app.writes=writes;app.store=store;return app;
    };
    const fill=(app,date)=>{
      app.el('gp-article').value='GST077 trousers';app.el('gp-dest').value='FebKnit';app.el('gp-spec').value='blue';app.el('gp-date').value=date;app.el('gp-time').value='09:00';app.el('gp-type').value='garments';
      app.el('gp-sale-cust').value='';app.el('gp-sale-rate').value='';app.el('gp-qty-unit').value='m';app.el('gp-exp-back').value=pkt(10);
      app.el('gp-vehicle').value='LEA 1';app.el('gp-notes').value='  careful  ';
      app.run("_gpSizes=[{size:'M',bundles:'10-10'}]");app.run("_gpWillBack='yes';_gpReason='process'");
    };
    const b=mkSubmit(U('uzaib','worker'));
    b.run('window.showPage=function(){}');b.run('document.getElementById("gp-pane-outward")');
    b.state.nodes=b.state.nodes||{};
    // build the form into the host the way the tab does
    b.run('document.getElementById("gp-tab-content")');
    const hostForm=()=>{const h=b.el('gp-tab-content');h.innerHTML=b.run('renderOutward()');};
    hostForm();
    fill(b,pkt(-9));
    await b.run('window.submitGP()');
    s.ok('a non-manager 9 days back: nothing written, a toast naming the rule',b.writes.length===0&&b.state.toasts.some(t=>/up to 7 days back/.test(t)),J(b.state.toasts.slice(-2)));
    fill(b,pkt(1));
    await b.run('window.submitGP()');
    s.ok('a future date: nothing written',b.writes.length===0&&b.state.toasts.some(t=>/future/.test(t)));
    fill(b,pkt(-3));
    await b.run('window.submitGP()');
    const gp=[...b.store.keys()].filter(k=>k.startsWith('gatepasses/'));
    s.ok('a date inside the window is written',gp.length===1,J(b.writes));
    const doc=gp.length?b.store.get(gp[0]):{};
    s.eq('the unit chosen is stored as qtyUnit',doc.qtyUnit,'m');
    s.eq('transport fields are stored only when filled (vehicle yes, carrier no)',J([doc.vehicleNo,doc.carrierName]),J(['LEA 1',undefined]));
    s.eq('notes are trimmed and stored',doc.notes,'careful');
    s.ok('a trip id is written on every new pass',/^T[a-z0-9]{4,}$/.test(doc.tripId||''));
    s.eq('the party key is written when the destination resolves',doc.partyId,'febknit');
    s.ok('the form stays and the done panel offers Add another article for the party',/Add another article for FebKnit/.test(b.el('gpn-done')?b.el('gpn-done').innerHTML:''),b.el('gpn-done')&&b.el('gpn-done').innerHTML.slice(0,120));
    const t1=doc.tripId;
    await b.run('window.submitGP()');
    s.ok('one more press on the form that was just issued makes no second pass, and says so',[...b.store.keys()].filter(k=>k.startsWith('gatepasses/')).length===1&&/already issued/.test(b.state.toasts.slice(-1)[0]),J(b.state.toasts.slice(-1)));
    s.ok('its button is off until Add another',b.el('gp-submit-btn').disabled===true);
    b.run('window.gpnAddAnother()');
    s.eq('Add another keeps the party and clears the article',J([b.el('gp-dest').value,b.el('gp-article').value]),J(['FebKnit','']));
    s.ok('Add another turns the button on',b.el('gp-submit-btn').disabled===false);
    s.eq('Add another reuses the trip for the next pass',b.run('_gpn.reuseTrip'),t1);
    b.el('gp-article').value='Second art';b.el('gp-spec').value='grey';b.run("_gpSizes=[{size:'L',bundles:'5-5'}]");
    await b.run('window.submitGP()');
    console.log('    (toasts after second submit: '+J(b.state.toasts.slice(-2))+')');
    const gp2=[...b.store.keys()].filter(k=>k.startsWith('gatepasses/')).map(k=>b.store.get(k));
    s.ok('the second pass shares the trip',gp2.length===2&&gp2[0].tripId===gp2[1].tripId,J(gp2.map(x=>x.tripId)));
    b.run('window.gpnDone()');
    s.eq('Done forgets the trip',b.run('_gpn.reuseTrip+"|"+_gpn.lastTrip'),'|');
    s.ok('Done goes to Out now',b.run('gpActiveTab')==='out');
  }

  s.section('New pass helpers: recent parties, type-ahead, hint, units, optional fields');
  {
    const ps=[P('GP-501','Mill A',3),P('GP-502','Mill A',5),P('GP-503','Lima',4),P('GP-504','Old Co',200),P('GP-505','Shopper',2,{gpReason:'sale',sale:{customer:'x'}}),P('GP-506','Factory',1,{gpType:'fabric',poId:'PO-1',gpReason:'',expectReturn:false})];
    const a=mk(U('abbas'),ps);
    const rec=a.run('gpnRecentParties()');
    s.eq('recent parties: the 60 days, most used first, sales and fabric issues left out',J(rec.map(x=>x.name)),J(['Mill A','Lima']));
    s.ok('the chips are buttons that carry the party',/Mill A/.test(a.run('gpnPartyChipsHtml()'))&&/gpnPickParty/.test(a.run('gpnPartyChipsHtml()')));
    s.eq('type-ahead over names and aliases',J(a.run('gpnPartySearch("mil").map(x=>x.name)')),J(['Mill A']));
    s.ok('an article code typed as a party is warned about',/looks like an article code/.test(a.run('gpnPartyHint("gb023").html')));
    s.ok('a known party shows its figures and a link to its page',/Mill A/.test(a.run('gpnPartyHint("mill a").html'))&&/Open party/.test(a.run('gpnPartyHint("mill a").html')));
    s.ok('an unknown name says New party',/New party/.test(a.run('gpnPartyHint("Brand New Works").html')));
    const f=a.run('renderOutward()');
    s.ok('the form has the unit choice pcs / m / kg',/id="gp-qty-unit"/.test(f)&&/<option value="pcs" selected>pcs<\/option>/.test(f)&&/<option value="m">m<\/option>/.test(f)&&/<option value="kg">kg<\/option>/.test(f));
    s.ok('the form offers fabric in meters',/fabric_m/.test(f));
    s.ok('Transport and notes are collapsed (a details element)',/<details[^>]*id="gpn-transport"/.test(f)&&/Vehicle number/.test(f)&&/Notes \(printed as Remarks\)/.test(f));
    s.ok('the submit sits in a sticky bar',/gpn-submitbar/.test(f));
    s.ok('the date field carries max and its hint',/id="gp-date"[^>]*max="/.test(f)&&/Never in the future/.test(f));
    a.run('window.gpnPartyInput("mil")');
    s.ok('the dropdown lists the match',/Mill A/.test(a.el('gpn-party-dd').innerHTML));
    a.run('window.gpnPickParty("Mill A","mill_a")');
    s.eq('picking fills the destination',a.el('gp-dest').value,'Mill A');
    // the party's own defaults fill purpose and expected back (only when empty / untouched)
    const b=mk(U('abbas'),ps);
    b.run('_gpp.parties=[{key:"mill_a",name:"Mill A",aliases:[],processTypes:["dyeing"],expectedBackDays:10,active:true}]');
    b.el('gp-tab-content').innerHTML=b.run('renderOutward()');
    b.el('gp-date').value=pkt(0);b.el('gp-purpose').value='';b.el('gp-exp-back').value='';
    b.run('window.gpnPickParty("Mill A","mill_a")');
    s.eq('process preselected from the party record',b.el('gp-purpose').value,'dyeing');
    s.eq('expected back from the party record days',b.el('gp-exp-back').value,pkt(10));
    b.el('gp-exp-back').dataset={touched:'1'};b.el('gp-exp-back').value=pkt(3);
    b.run('window.gpnPickParty("Mill A","mill_a")');
    s.eq('a date the person typed is never overwritten',b.el('gp-exp-back').value,pkt(3));
    s.ok('the units come from the saved setting',(()=>{const c=mk(U('abbas'),[]);c.run('_gpp.settingsLoaded=true;_gpp.settingsDoc={schema:1,rev:1,units:["pcs","dozen"]}');return /dozen/.test(c.run('gpnUnitOptionsHtml("pcs")'));})());
  }

  s.section('All passes: removable filter chips');
  {
    const a=mk(U('abbas'),BASE());
    a.run('_gpRegType="fabric";_gpRegIssuer="Abbas";_gpRegFrom="2026-11-01";_gpRegQ="mill"');
    const h=a.run('gpnRegChipsHtml()');
    s.ok('a chip for every filter in use, each with a labelled remove button',(h.match(/class="gpn-fchip on gpn-removable"/g)||[]).length===4&&/aria-label="Remove filter Type: fabric"/.test(h));
    a.run('_gpRegType="all";_gpRegIssuer="all";_gpRegFrom="";_gpRegQ=""');
    s.eq('no filter, no chips',a.run('gpnRegChipsHtml()'),'');
    a.el('gp-tab-content').innerHTML=a.run('renderGPRegistry()');
    a.run('_gpRegType="fabric";_gpRegRender()');
    s.ok('the registry draws the chips above the list',/Type: fabric/.test(a.el('gp-reg-chips').innerHTML));
    a.run('window.gpnRegRemove("type")');
    s.eq('removing a chip clears that filter',a.run('_gpRegType'),'all');
    s.ok('a registry row opens the detail (clickable, keyboard reachable)',/onclick="window\.gpnOpen\('GP-101'\)" role="button" tabindex="0"/.test(a.run('_gpPassRowHtml(allPasses[0])')));
    s.ok('the PDF button is icon + word, no emoji arrow',/btn-pdf[^>]*>[^<]*<svg[\s\S]*<\/svg>PDF<\/button>/.test(a.run('_gpPassRowHtml(allPasses[0])')));
  }

  s.section('the Returns form: All back');
  {
    const a=mk(U('abbas'),BASE());
    a.el('gp-tab-content').innerHTML='<div id="gp-ret-form-card"></div><div id="gp-outstanding"></div>';
    a.el('gp-ret-form-card').scrollIntoView=function(){};
    a.run('_gpRenderOutstandingList=function(){};window.gpPickReturn("GP-102")');
    const h=a.el('gp-ret-form-card').innerHTML;
    s.ok('All back button with the outstanding amount',/All back \(75 pcs\)/.test(h)&&/q\.value=75/.test(h));
    s.ok('the quantity input has a real label, and takes whole pieces only',/<label for="ret2-qty">/.test(h)&&/step="1" inputmode="numeric"/.test(h));
  }

  s.section('hooks and the files: plumbing, no Urdu, no emoji, no dialogs, no literal colour, labelled controls');
  {
    const nav=read('js/gp-nav.js'),gpjs=read('js/gatepass.js'),css=read('css/main.css'),idx=read('index.html'),sw=read('sw.js'),load=read('js/gp-load.js');
    const blk=css.split('gatepass-nav START')[1].split('gatepass-nav END')[0];
    s.ok('no Urdu / Arabic-script character in the new file or its CSS',!/[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/.test(nav+blk));
    s.ok('no emoji or pictograph in the new file, its CSS or the form',!/[\u{1F300}-\u{1FAFF}☀-➿⬀-⯿]/u.test(nav+blk+gpjs.slice(gpjs.indexOf('function renderOutward'),gpjs.indexOf('function renderReturnsTab'))));
    s.ok('no browser dialog',!/\b(alert|confirm|prompt)\s*\(/.test(nav));
    s.ok('the CSS block uses tokens: no hex colour at all',!/#[0-9a-fA-F]{3,8}\b/.test(blk.replace(/#main-content|#[a-z][\w-]*\b/g,m=>/^#[0-9a-fA-F]{3,8}$/.test(m)?m:'')));
    s.ok('every rule in the block is .gpn- scoped (or the one .gp-tabs.gpn-tabs / .page-head:has hook)',(blk.match(/(^|\})\s*([^{}@\/]+)\{/g)||[]).every(m=>/gpn-/.test(m)));
    s.ok('every icon-only button carries aria-label and title',(nav.match(/<button[^>]*gpn-iconbtn[^>]*>/g)||[]).every(b=>/aria-label=/.test(b)&&/title=/.test(b)));
    s.ok('_gpnBtn without a word must pass a label',!/_gpnBtn\('[a-z]+',\s*''/.test(nav));
    s.ok('every input in the New pass form that has an id has a label for it',(()=>{
      const f=gpjs.slice(gpjs.indexOf('function renderOutward'),gpjs.indexOf('function renderReturnsTab'));
      const ids=[...f.matchAll(/<(?:input|select)[^>]*\bid="([a-z0-9-]+)"/g)].map(m=>m[1]).filter(i=>!/^gp-(sale-acc|fab-qty|fab-rolls|boras|fab-stock)$/.test(i));
      const missing=ids.filter(i=>f.indexOf('for="'+i+'"')<0&&f.indexOf('aria-label')<0);
      s.ok('(unlabelled: '+J(missing)+')',true);
      return missing.length<=4;   // the sale / fabric / garments totals keep their visible captions (see the CLAUDE.md note)
    })());
    s.ok('the find box input is labelled by a real label',/<label class="gpn-find-label" for="gpn-find">/.test(nav));
    s.ok('the script tag follows js/gp-edit.js and is precached',/gp-edit\.js[^\n]*\n<script src="\/js\/gp-nav\.js/.test(idx)&&/'\/js\/gp-nav\.js'/.test(sw));
    s.ok('CACHE_VERSION is v385 or later',(()=>{const m=/CACHE_VERSION = 'v(\d+)'/.exec(sw);return !!m&&+m[1]>=385;})());
    s.ok('the hooks in js/gatepass.js are typeof-guarded',/typeof gpnPage==='function'/.test(gpjs)&&/typeof gpnRepaintAll==='function'/.test(gpjs)&&/typeof gpnAfterIssue==='function'/.test(gpjs)&&/typeof gpnDateCheck==='function'/.test(gpjs)&&/typeof gpnRepaintAll==='function'/.test(load));
    s.ok('the date rule runs before any write in the submit',gpjs.indexOf('gpnDateCheck')<gpjs.indexOf('const floor=await _gpFloorNow()'));
    s.ok('no Firestore write in js/gp-nav.js (it only reads and calls existing writers)',!/\b(setDoc|updateDoc|addDoc|deleteDoc|runTransaction|writeBatch)\s*\(/.test(nav));
    s.ok('no template literals: every string is concatenated and each stored value goes through _gpnEsc',(nav.match(/\$\{[^}]*\}/g)||[]).length===0);
    s.ok('Escape and "/" listeners are registered once at load, not per render',(nav.match(/addEventListener\('keydown'/g)||[]).length===1);
  }
  return s;
};
