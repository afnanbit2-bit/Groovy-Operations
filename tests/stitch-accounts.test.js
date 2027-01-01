/* tests/stitch-accounts.test.js: the screen of Stitching > Accounts (js/stitch-accounts.js) over tests/ph-dom.js and the in-memory Firestore: nothing is read before it is opened, who sees a rate or an
   amount anywhere (the page, the product page, paper, Excel, the activity log), a refused read, the forms keep what was typed, text is never HTML. The rules: tests/stitch-money.test.js, the saves:
   tests/stitch-book.test.js. Not proven here: the look and the paper itself (the test copy was walked in Chromium for those). */
'use strict';
const {suite}=require('./harness');
const {kit,live,ev,both,OTHERS,OWNER,QA,NOW,J}=require('./stitch-kit');
const {toHtml}=require('./ph-dom');
const tick=()=>new Promise(r=>setTimeout(r,20));

const W={uid:'u12',u:'waqas',name:'Waqas',role:'worker',email:'waqas@groovy.op',stages:['stitching']},M={uid:'u1',u:'mustafa',name:'Mustafa',role:'manager',email:'mustafa@groovy.op',stages:null};
// made-up rates: 11.11 + 5 = Rs 16.11 a piece; a payment of Rs 777.77
const OPS={overlock:1111,singer:500,kansai:0,flatlock:0,labels:250},LOCK={ops:OPS,codes:['GP001'],at:1,by:'afnan',byName:'Afnan'};
const BOOK=()=>({codes:{t:'codes',of:{GP001:[{g:'g-1',at:1}],GP003:[{g:'g-2',at:1}]},open:'',rev:2},'g-1':{t:'group',name:'Tees <b>x</b>',draft:null,locked:[LOCK],rev:2,byName:'Afnan'},
  'g-2':{t:'group',name:'Hoodies',draft:{ops:Object.assign({},OPS,{overlock:2000}),by:'waqas',byName:'Waqas',at:2},locked:[],rev:1,byName:'Waqas'},
  'pay-1':{t:'pay',day:'2026-12-10',paisa:77777,how:'cash',note:'<img src=x onerror=1>',by:'mustafa',byName:'Mustafa',at:NOW-5e8}});
const POS=()=>[live('PO-130',{code:'GP001',name:'Black Tee',stitch:[ev('in','sew',{S:60},{day:'2026-12-05',at:NOW-9*864e5}),...both('sew',{S:10},{S:2},{day:'2026-12-08'}),...both('sew',{S:20},{},{day:'2026-12-14'})]}),
  live('PO-131',{code:'GP002',name:'<i>Odd</i>',stitch:[ev('in','sew',{S:60},{day:'2026-12-14'}),...both('sew',{S:7},{},{day:'2026-12-14'})]})];
const ARTS=[{code:'GP001',name:'Black Tee',group:'Tops',kind:'T-shirts',active:true,images:[]},{code:'GP002',name:'<i>Odd</i>',group:'Tops',kind:'T-shirts',active:true,images:[]},{code:'GP003',name:'Warm Hoodie',group:'Winter tops',kind:'Hoodies',active:true,images:[]},{code:'GP004',name:'Blue Tee',group:'Tops',kind:'T-shirts',active:true,images:[]},{code:'GP005',name:'Gone',group:'Tops',kind:'T-shirts',active:false,images:[]}];
// every rate and amount of the book, in any way it could be written
const MONEY=/Rs\s?\d|11\.11|1,?111\b|16\.11|777|322\.20|193\.32/;

module.exports=async function(){
  const s=suite('stitch-accounts');
  async function screen(who,o){
    const d=await kit(POS(),{who:'waqas'}),a=d.a;a.ctx.session=who;a.ctx.__arts=ARTS;
    Object.entries((o&&o.book)||BOOK()).forEach(([k,v])=>d.f.put('stitch_book/'+k,v));
    a.run("plibArticles=()=>({list:__arts,state:'ready'});plibArticlesLoad=async()=>{};var __said=[];const __was=window.printDocument;window.printDocument=x=>__said.push(x);_fabXlsx=(...x)=>__said.push(x);if(typeof _plibEsc==='undefined')var _plibEsc=t=>String(t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/\"/g,'&quot;');if(typeof _plibPaint==='undefined')var _plibPaint=()=>{};");
    if(o&&o.before)o.before(d);
    if(o&&o.refuse)d.a.run("__g=getDocs;getDocs=async c=>{if(c.__coll!=='stitch_book')return __g(c);const e=new Error('no');e.code='permission-denied';throw e;};console.warn=()=>{}");
    a.run("phsRender(document.getElementById('main-content'))");await tick();
    d.txt=()=>d.dom.find('phs-body').textContent;
    d.btn=t=>d.dom.all(d.host(),n=>n.tagName==='BUTTON'&&(t instanceof RegExp?t.test(n.textContent):n.textContent===t));
    d.press=async(t,n)=>{const b=d.btn(t)[n||0];if(!b)throw new Error('no button '+t+' in '+d.txt());d.dom.click(b);await tick();};
    d.type=(id,v)=>{const b=d.dom.find(id);b.value=v;b.oninput();};
    d.book=()=>d.f.st.reads.filter(k=>/stitch_book/.test(k)).length;
    d.draw=async()=>{a.run('_phsPaint()');await tick();};
    d.get=id=>d.f.store.get('stitch_book/'+id);d.acc=async t=>{await d.press('Accounts');if(t)await d.press(t);};
    return d;
  }

  s.section('the week');
  {
    const d=await screen(M);
    s.eq('nothing is read before Accounts is opened',d.book(),0);
    await d.acc();s.eq('opened: one read',d.book(),1);
    s.ok('and when it was read',/Read at 14 Dec, \d\d:\d\d/.test(d.txt()),d.txt());
    s.ok('the sums: opening, earned, paid, still to pay',/-Rs 584\.45Opening balanceRs 322\.20EarnedRs 0PaidRs 0CorrectionsRs 262\.25Paid ahead/.test(d.txt()),d.txt());
    s.ok('a line: PO, pieces at the rate, its amount',/PO-130Black Tee · GP00120 pcs at Rs 16\.11Rs 322\.20/.test(d.txt()),d.txt());
    s.ok('what came in late for the week before, with its week',/PO-130: 12 pieces, belong to the week of 7 Dec\+ Rs 193\.32/.test(d.txt()));
    s.ok('a PO without a rate is a line without an amount, and counted apart',/7 pieces have no rate yet/.test(d.txt())&&/PO-131/.test(d.txt()),d.txt());
    s.ok('a text of the data is text, never HTML',!/<i>Odd|<img|<b>x/.test(toHtml(d.host())));
    d.f.put('stitch_book/adj-7',{t:'adj',day:'2026-12-14',paisa:-700,note:'x',by:'afnan',byName:'Afnan',at:NOW});await d.press(/^Refresh/);
    s.ok('a correction has its own column, in its line and in the last line: each column adds up to its figure above',/Correctionx · by Afnan-Rs 7-Rs 269\.25/.test(d.txt())&&/Rs 322\.20Rs 0-Rs 7-Rs 269\.25/.test(d.txt()),d.txt());d.f.store.delete('stitch_book/adj-7');
    await d.press('By PO');s.ok('by PO: the cost of each operation and for a piece, the damaged ones counted in',/Overlock/.test(d.txt())&&/Rs 355\.52/.test(d.txt())&&/Rs 160/.test(d.txt())&&/Rs 515\.52Rs 16\.11/.test(d.txt()),d.txt());
    await d.press(/^Refresh/);await tick();s.eq('Refresh reads the book again',d.book(),3);
    await d.press(/^To sew/);await d.press('Accounts');s.eq('going away and back does not',d.book(),3);
    d.a.run('_stb.at-=130000');await d.press(/^To sew/);await d.press('Accounts');s.eq('after two minutes it does',d.book(),4);
  }

  s.section('a payment');
  {
    const d=await screen(M);await d.acc();await d.press('Record a payment');
    s.ok('Mustafa pays but does not correct',!d.btn('Correct the balance').length);
    await d.press('Bank');d.type('phs-a-rs','1,000.50');d.type('phs-a-note','half');
    d.a.run('navigator.onLine=false');await d.press('Save');
    s.ok('no internet: it says it is not saved, and what was typed stays',/No internet\. It is not saved/.test(d.txt())&&d.dom.find('phs-a-rs').value==='1,000.50'&&d.dom.find('phs-a-note').value==='half',d.txt());
    d.a.run('navigator.onLine=true;_sta.form="";_phsPaint()');await d.press('Record a payment');s.eq('also after it was closed and opened',d.dom.find('phs-a-rs').value,'1,000.50');
    d.a.run('_sta.ids.pay="pay-X"');await d.press('Save');const ids=d.f.keys('stitch_book/pay-').filter(k=>!/pay-1$/.test(k));
    s.eq('saved once, in paisa, with who',J([ids.length,(x=>[x.paisa,x.how,x.note,x.by,x.day])(d.f.store.get(ids[0]))]),J([1,[100050,'bank','half','mustafa','2026-12-14']]));
    s.ok('the form is gone, the payment is in the list',!d.dom.find('phs-a-rs')&&/Paid by bankhalf · by MustafaTake back/.test(d.txt()),d.txt());
    await d.press('Take back',d.btn('Take back').length-1);d.dom.find('phs-undo').value='typed twice';await d.press('Take back',d.btn('Take back').length-1);
    s.ok('taken back with its reason: still there to read, not counted',d.f.store.get(ids[0]).back.why==='typed twice'&&/taken back by Mustafa: typed twice/.test(d.txt()),d.txt());
  }
  {
    const d=await screen(OWNER);await d.acc();await d.press('Correct the balance');await d.press('Opening balance');d.type('phs-a-rs','50');
    const day=d.dom.find('phs-a-day');day.value='2026-12-14';day.oninput();await d.press('Save');
    s.ok('an owner sets the opening balance: what is before it no longer counts',/Rs 50Opening balance/.test(d.txt())&&/20 pcs at Rs 16\.11/.test(d.txt())&&/Not counted, from before 14 Dec/.test(d.txt())&&/Rs 0Paid/.test(d.txt()),d.txt());
  }

  {
    const lose=d=>d.a.run("(()=>{const t=runTransaction;runTransaction=async(...a)=>{runTransaction=t;await t(...a);throw new Error('network error, no answer');};})()"),pays=d=>d.f.keys('stitch_book/pay-').filter(k=>!/pay-1$/.test(k)).map(k=>d.f.store.get(k).paisa).sort().join();
    const d=await screen(M);await d.acc();await d.press('Record a payment');d.type('phs-a-rs','50');lose(d);await d.press('Save');
    s.ok('the answer is lost: not sure, look first; never "not saved"',/not sure/i.test(d.txt())&&/Refresh/.test(d.txt())&&!/It is not saved/.test(d.txt()),d.txt());
    d.type('phs-a-rs','500');await d.press('Save');s.ok('another amount after that: it says what is saved and does not say "Saved."',/Rs 50 for 14 Dec/.test(d.txt())&&!/Saved\./.test(d.txt())&&pays(d)==='5000',d.txt());
    s.ok('the first one is on the page, the typed one still in its box',/Paid in cashby Mustafa/.test(d.txt())&&d.dom.find('phs-a-rs').value==='500');
    await d.press('Save');s.eq('pressed again it is one more payment',pays(d),'5000,50000');
  }
  {
    const d=await screen(M);await d.acc();await d.press('Record a payment');d.type('phs-a-rs','50');const id=d.a.run('_sta.ids.pay');
    d.a.run('_sta.ids={};_sta.form="";_phsPaint()');await d.press('Record a payment');s.ok('another tab takes up the text with an id of its own',d.dom.find('phs-a-rs').value==='50'&&d.a.run('_sta.ids.pay')!==id);
    d.f.st.offline=true;await d.press('Save');d.f.st.offline=false;const tried=d.a.run('_sta.ids.pay');d.a.run('_sta.ids={};_sta.form="";_phsPaint()');await d.press('Record a payment');s.eq('after a lost answer the same one, also when the page was closed',d.a.run('_sta.ids.pay'),tried);
  }
  {
    const d=await screen(M);await d.acc();d.a.run("localStorage.setItem=()=>{throw new Error('full')}");await d.press('Record a payment');d.type('phs-a-rs','50');await d.draw();
    s.eq('a device that keeps nothing: the form works as long as the page is open',d.dom.find('phs-a-rs').value,'50');await d.press('Save');s.ok('and saves',/Saved\./.test(d.txt()),d.txt());
  }
  {
    const d=await screen(M);await d.acc();await d.press('Record a payment');d.type('phs-a-rs','5');d.f.st.rejectPaths=[d.a.run("'stitch_book/'+_sta.ids.pay")];await d.press('Save');
    s.ok('the database refuses it although it gave the accounts: the clock of the device, or the login',/date and time of this device/.test(d.txt())&&!/does not take/.test(d.txt()),d.txt());
  }

  s.section('no amount that is not proven');
  {
    const d=await screen(M,{before:x=>{x.a.run('allPOs=allPOs.slice(0,1)');}});d.a.run('allPOs=allPOs.slice(0,1)');await d.acc();s.ok('this page holds fewer POs than the server: the server counts',/PO-131/.test(d.txt()),d.txt());
    d.f.st.cacheOnly=true;await d.press(/^Refresh/);
    s.ok('only the copy of the device answers: no amount, a reason, a button',!MONEY.test(d.txt())&&/no amounts are shown/.test(d.txt())&&d.btn('Try again').length===1&&!d.btn('Record a payment').length,d.txt());
    await d.press('By PO');s.ok('the same by PO',!MONEY.test(d.txt())&&/no amounts are shown/.test(d.txt()),d.txt());await d.press(/^Rates/);s.ok('the rates are still there, and called old',/Rs 11\.11/.test(d.txt())&&/may be old/.test(d.txt()),d.txt());
    d.f.st.cacheOnly=false;await d.press('Week');await d.press('Try again');s.ok('read again: the amounts are back',/Rs 322\.20/.test(d.txt()),d.txt());
  }
  {
    const P=POS();P[0].stitch.push(...both('sew',{S:1},{},{day:'2026-12-24'}));const d=await screen(M);d.f.put('pos/PO-130',P[0]);await d.press('Accounts');
    s.ok('an entry dated ahead: this week stays this week',/14 Dec - 20 Dec/.test(d.txt())&&!/21 Dec - 27 DecThis week/.test(d.txt()),d.txt());
  }
  {
    const b=BOOK();b['adj-0']={t:'adj',open:true,day:'2026-12-14',paisa:5000,note:'',by:'afnan',byName:'Afnan',at:NOW};b.codes.open='adj-0';const d=await screen(M,{book:b});await d.acc();
    s.ok('a payment from before the opening balance is named as not counted',/Not counted, from before 14 Dec/.test(d.txt())&&/10 Dec, Rs 777\.77/.test(d.txt()),d.txt());
  }

  s.section('the rates');
  {
    const d=await screen(W);await d.acc(/^Rates/);
    s.ok('all articles that are in use, those without a group by category',/Groups \(2\)/.test(d.txt())&&/Not in a group yet \(2\)/.test(d.txt())&&/Tops, T-shirts2 articles/.test(d.txt())&&!/GP005/.test(d.txt()),d.txt());
    await d.press('Make group');s.ok('a new group, with the name of the category and its articles',d.dom.find('phs-a-name').value==='Tops, T-shirts'&&/Articles in this group \(2\)/.test(d.txt()),d.txt());
    d.type('phs-a-op-overlock','12,5');await d.press('Save');s.ok('a wrong number is named, nothing is saved',/Overlock: write rupees/.test(d.txt())&&d.f.st.commitsFull.length===0,d.txt());
    d.type('phs-a-op-overlock','12.50');await d.press('Back to the list');s.ok('left without saving: the list names it',/New groups, not saved yet/.test(d.txt()),d.txt());
    await d.press('Open');s.eq('and it is as it was typed',d.dom.find('phs-a-op-overlock').value,'12.50');await d.press('Save');
    const id=d.f.keys('stitch_book/g-').find(k=>!/g-[12]$/.test(k));
    s.eq('a missing rate is no reason not to save',J([d.f.store.get(id).draft.ops,d.get('codes').of.GP002[0].g===id.split('/')[1]]),J([{overlock:1250},true]));
    s.ok('Waqas has no Lock and no payment button',!d.btn(/^(Save and l|L)ock$/).length);await d.press('Week');s.ok('he reads the payments',!d.btn('Record a payment').length&&!d.btn('Take back').length&&/7 Dec - 13 DecRs 193\.32Rs 777\.77/.test(d.txt()),d.txt());
  }
  {
    const d=await screen(OWNER);await d.acc(/^Rates/);await d.press('Hoodies');s.ok('never locked: no old rate is named',!/Locked:/.test(d.txt()));await d.press('Lock');
    s.ok('an owner locks',d.get('g-2').locked.length===1&&/Locked/.test(d.txt()),d.txt());
    await d.press('Back to the list');await d.press('Tees <b>x</b>');d.type('phs-a-op-singer','6');
    const x=d.get('g-1');d.f.put('stitch_book/g-1',Object.assign({},x,{rev:3,byName:'Mustafa',draft:{ops:Object.assign({},OPS,{singer:900}),by:'mustafa',byName:'Mustafa',at:3}}));await d.press('Save');
    s.ok('somebody else was quicker: told who, the own number stays, the saved one beside it',/Mustafa changed this group/.test(d.txt())&&d.dom.find('phs-a-op-singer').value==='6'&&/Saved: Rs 9/.test(d.txt())&&d.get('g-1').draft.ops.singer===900,d.txt());
    await d.press('Save');s.eq('the next press is meant',d.get('g-1').draft.ops.singer,600);
    const copy=d.dom.find('phs-a-copy');copy.value='GP003';copy.oninput();await d.press('Copy');s.ok('rates copied from another article',d.dom.find('phs-a-op-overlock').value==='20'&&/Copied from Hoodies/.test(d.txt()),d.txt());
  }

  {
    const d=await screen(OWNER);await d.acc(/^Rates/);await d.press('Hoodies');const op=d.dom.find('phs-a-opname');op.value='Piping';op.oninput();await d.press('Add');await d.press('Save and lock');
    s.ok('an added operation without a rate: nothing is locked, and it is named',/Piping has no rate/.test(d.txt())&&d.get('g-2').locked.length===0,d.txt());
    await d.press('Save');s.ok('saved without a lock its row stays, and the group cannot be locked',!!d.dom.find('phs-a-op-Piping')&&/No rate/.test(d.txt())&&d.btn('Lock')[0].disabled===true,d.txt());
    d.type('phs-a-op-Piping','1');await d.press('Save');await d.press('Lock');s.eq('with a rate it locks',d.get('g-2').locked[0].ops.Piping,100);
  }
  {
    const b=BOOK();b.codes.of.GP002=[{g:'g-1',at:2}];const d=await screen(OWNER,{book:b});await d.acc(/^Rates/);await d.press('Tees <b>x</b>');
    s.ok('an article that joined after the lock is marked, the locked one is not',d.dom.all(d.host(),n=>n.tagName==='LI'&&/Waiting for lock/.test(n.textContent)).map(n=>n.textContent.slice(0,5)).join()==='GP002',d.txt());
  }

  s.section('paper and Excel');
  {
    const d=await screen(W);await d.acc();await d.press('Print');await d.press('Excel');
    const [p,x]=JSON.parse(J(d.a.run('__said'))),L=p.data;
    s.eq('the statement: the same figures as the page',J([p.type,L.opening+L.earned-L.paid+L.corr===L.closing,L.rows[0][1],L.none]),J(['stitch-statement',true,'Opening balance',{n:7,codes:['GP002']}]));
    s.ok('Excel: rupees as numbers, the same lines',x[0][2].join()==='Date,What,Earned (Rs),Paid (Rs),Corrections (Rs),Balance (Rs)'&&x[0].some(r=>r[5]===L.closing/100)&&x[0].filter(r=>/^PO-/.test(r[1])).length===L.rows.filter(r=>/^PO-/.test(r[1])).length,J(x[0]));
  }

  s.section('who sees money');
  for(const u of [W,M,OWNER,QA]){
    const d=await screen(u);await d.acc();const wk=d.txt(),btn=/^(Record a payment|Correct the balance|Take back|Save|Lock|Make group|Copy|Add|Own rate)$/;let b=d.btn(btn).length;
    await d.press(/^Rates/);b+=d.btn(btn).length;await d.press('Hoodies');b+=d.btn(btn).length;
    s.ok(u.u+' sees the account'+(u===QA?', without one button that saves':''),MONEY.test(wk)&&(u!==QA||b===0&&d.dom.find('phs-a-op-overlock').disabled),b);
    d.a.ctx.__c='GP001';await d.a.run('stbLoad()');s.ok(u.u+': the rates on the page of a product',/Overlock Rs 11\.11/.test(d.a.run('staLibHTML(__c)')));
  }
  for(const u of OTHERS){
    const d=await screen(u);let all='';
    for(const t of ['To sew','Labels','Repairs','At QC','Output']){await d.press(new RegExp('^'+t));all+=toHtml(d.host());}
    d.a.run("_phs.tab='accounts';_sta.tab='week'");d.a.run('_phsPaint()');await tick();all+=toHtml(d.host());d.a.run("staRates('GP001')");await tick();all+=toHtml(d.host());
    all+=d.a.run("phsGo('PO-130')||''");await tick();all+=toHtml(d.host())+d.a.run("staLibHTML('GP001')");
    s.ok(u.u+' ('+u.role+'): no tab, no rate, no amount, and nothing was asked of the server',!MONEY.test(all)&&!d.btn('Accounts').length&&d.book()===0,(MONEY.exec(all)||[''])[0]+' '+d.book());
  }
  {
    const d=await screen(OWNER);await d.acc();await d.press('Record a payment');d.type('phs-a-rs','777');await d.press('Save');await d.press(/^Rates/);await d.press('Hoodies');await d.press('Lock');
    s.eq('what was written: the book and nothing else, so no line in the activity log',J([...new Set(d.f.st.commitsFull.flat().map(x=>String(x.path||x.key||x).split('/')[0]))]),'["stitch_book"]');
    s.ok('nothing of it on a PO',!MONEY.test(J(d.f.store.get('pos/PO-130')))&&!/ops|paisa/.test(J(d.f.store.get('pos/PO-130'))));
  }

  s.section('the same page as a part of the menu Accounts');
  for(const u of [M,OWNER,QA]){
    const d=await screen(u),n=d.f.st.reads.length;d.a.run("phsRender(document.getElementById('main-content'),true)");await tick();
    s.ok(u.u+': the accounts and nothing else of Stitching',/Rs 322\.20/.test(d.txt())&&!d.btn(/^(To sew|Menu|Urgent units.*)$/).length&&d.dom.byClass(d.host(),'phs').length===1,d.txt());
    s.eq('only the book and the POs are read for it',J(d.f.st.reads.slice(n)),J(['getDocs stitch_book','getDocs pos where']));
    s.ok('the test login has no button that saves',u!==QA||!d.btn(/^(Record a payment|Correct the balance|Take back)$/).length);
    await d.press(/^Rates/);d.type('phs-scan','hoodie');await tick();s.ok('the box searches, and a group opens in place',/Hoodies/.test(d.txt())&&!/Tees/.test(d.txt()));await d.press('Hoodies');s.ok('still the page of Accounts',!!d.dom.find('phs-a-op-overlock')&&d.a.run('_phs.only')===true);
    d.a.run("__go=[];window.showPage=x=>__go.push(x);phGoTab=x=>__go.push(x);phsOpen('PO-130')");s.eq('a PO opens in Stitching',d.a.run('__go.join()+" "+_phs.open'),d.a.run('PH_PAGE_ID')+',stitching PO-130');
  }
  for(const u of [W,...OTHERS]){const d=await screen(u),b=d.book();d.a.run("phsRender(document.getElementById('main-content'),true)");await tick();s.ok(u.u+': the page refuses'+(u===W?', he has it in Stitching':''),!MONEY.test(d.txt())&&(u===W||d.book()===b),d.txt());}

  s.section('the server refuses the book (its rule is not live yet)');
  {
    const d=await screen(M,{refuse:true});await d.acc();
    s.ok('the tab says so and offers to try again',/could not be read\. Stitching itself works/.test(d.txt())&&d.btn('Try again').length===1,d.txt());
    await d.press(/^To sew/);d.a.run("_phs.open='PO-131';_phsPaint()");await tick();d.type('phs-in-M','5');
    s.ok('and the work goes on as always',/PO-131/.test(d.txt())&&!/could not be read/.test(d.txt()));
    d.a.ctx.__c='GP001';s.ok('the product page says it too',/could not be read/.test(d.a.run('staLibHTML(__c)')));
  }
  return s;
};
