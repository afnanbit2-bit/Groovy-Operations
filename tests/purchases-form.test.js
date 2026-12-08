/* ───────────────────────────────────────────────────────────
   The Employee Purchases RECORD form, the employee picker and the Price step (Dec 2026, fix round after the owner's report: "for Umair it
   only shows 2 employees, whatever I type shows incorrectly, and the price tab only says Choose the employee").
   Drives the REAL js/purchases-core.js + js/purchases.js over the in-memory Firestore of tests/hrm-fake-db.js. Every person, id and price is FAKE.

   What the report turned out to be (read from the code, not guessed): the picker reads staff_directory, which is written ONLY when an employee
   is saved (hrm.js, piece-rates.js, policy-engine-c.js) or when an owner runs Employees > Rebuild staff directory, so on a project where only
   a couple of people were saved since Phase A the directory holds a couple of people; and the picker said nothing about it. Fixed here:
     · every ACTIVE entry listed, any part of the name / department / designation in any case, with an "N of M staff" line
     · every exclusion said out loud (no grade, former staff, a small directory, an offline copy, a failed read)
     · people without a valid grade shown DISABLED with the reason, never hidden and never pickable
     · the list is derived at every paint (typing before the directory finished loading used to freeze "Nobody matches")
     · the Price step and the Record button say WHY in each state
   Guards were reverted one at a time in a scratch copy (PBUY_SRC) and a named assertion watched failing (see the report). ─────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const {loadApp,suite}=require('./harness');
const {makeDb,fixedDate}=require('./hrm-fake-db');
const J=JSON.stringify;
const SRC=process.env.PBUY_SRC||path.join(__dirname,'..','js','purchases.js');
const NOW=Date.UTC(2026,11,10,8,0,0);
const tick=()=>new Promise(r=>setImmediate(r));
const settle=async n=>{for(let i=0;i<(n||20);i++)await tick();};
const UMAIR={uid:'u-umair',u:'umair',name:'Umair',role:'fulfillment',email:'umair@groovy.op'};
const AFNAN={uid:'u-afnan',u:'afnan',name:'Afnan',role:'owner',email:'afnan@groovy.op'};
const D=(id,name,department,designation,grade,x)=>Object.assign({employeeId:id,name,department,designation,grade,active:true,updatedAt:1,updatedBy:'afnan'},x||{});
const STAFF=()=>[
  D('e1','Alamgir Hussain','Cutting','Master Cutting','P2'),
  D('e2','Muhammad Kashif','Operations','Cutting Incharge','P3'),
  D('e3','Abdul Hameed','Stitching','Operator','P1'),
  D('e4','Ghulam Mustafa Khan','Packing','Packer','P4'),
  D('e5','Ayan Farhan','Store','Helper',''),                    // no grade
  D('e6','Zainab Noor','Admin','Clerk','Grade 3'),              // an old, unknown grade value
  D('e7','Former Person','Ops','Packer','P3',{active:false}),   // left
  D('e8','Daniyal Tufail','Marketing','Lead','P5')
];
const FILL=n=>{const o=[];for(let i=0;i<n;i++)o.push(D('f'+i,'Filler '+String.fromCharCode(65+i),'Ops','Packer','P3'));return o;};
function mk(o){
  o=o||{};
  const seed={};
  (o.staff||STAFF()).forEach(r=>{const c=Object.assign({},r);seed['staff_directory/'+r.employeeId]=c;});
  seed['hrm_discounts/current']={ladder:{P1:5,P2:10,P3:15,P4:20,P5:25},updatedAt:1,updatedBy:'afnan'};
  seed['shopify_products/1001']={sku:'GST001-M',product_id:9001,product_title:'Effortless Tee',color:'Black',size:'M',price:2990,inventory_item_id:5001,status:'active'};
  const db=makeDb(seed,{});
  const globals=Object.assign({},db.api,{Date:fixedDate(NOW),console:{log(){},warn(){},error(){},info(){}},auth:{currentUser:null},_icon:()=>'',USER_DEFS:[]},o.globals||{});
  const app=loadApp({files:['js/purchases-core.js'],session:o.session||UMAIR,currentPage:'fulfillment',globals});
  vm.runInContext(fs.readFileSync(SRC,'utf8'),app.ctx,{filename:'purchases.js'});
  return{app,db,run:c=>app.run(c)};
}
const open=async x=>{await x.run('pbuyLoadProducts(true)');await x.run('pbuyLoadDirectory(true)');await x.run('pbuyLoadLadder(true)');await settle();};
const btns=h=>(h.match(/<button[^>]*class="pbuy-hit[^"]*"[^>]*>[\s\S]*?<\/button>/g)||[]);
const names=h=>btns(h).map(b=>(/<b>([^<]*)<\/b>/.exec(b)||[])[1]);
const typed=(x,q)=>{x.run('window.pbuyEmpInput('+J(q)+')');return x.run('_pbuyEmpHitsHTML()');};

module.exports=async function(){
  const s=suite('purchases-form');

  s.section('the picker lists EVERYONE active, with a count line');
  {
    const x=mk();await open(x);
    s.eq('the directory read gives all 8 entries',x.run('_pbuy.dir.rows.length'),8);
    const h=x.run('_pbuyEmpHitsHTML()');
    s.eq('an empty box lists all 7 active people (the former one is not listed)',names(h).join('|'),'Abdul Hameed|Alamgir Hussain|Ayan Farhan|Daniyal Tufail|Ghulam Mustafa Khan|Muhammad Kashif|Zainab Noor');
    s.ok('the count line says 7 of 7 staff',/>7 of 7 staff</.test(h),h.slice(0,200));
    s.ok('no list is capped at 8 (the old silent slice)',names(x.run("(_pbuy.dir.rows=_pbuy.dir.rows.concat("+J(FILL(14))+"),_pbuyEmpHitsHTML())")).length===7+14);
  }

  s.section('search: any case, any part of the name, department and designation, several words');
  {
    const x=mk();await open(x);
    const t=(q,exp,label)=>s.eq(label+' ('+J(q)+')',names(typed(x,q)).join('|'),exp);
    t('h','Abdul Hameed|Alamgir Hussain|Ayan Farhan|Ghulam Mustafa Khan|Muhammad Kashif','a single letter: every name, department or designation containing it');
    t('H','Abdul Hameed|Alamgir Hussain|Ayan Farhan|Ghulam Mustafa Khan|Muhammad Kashif','the same in capitals');
    t('ham','Abdul Hameed|Muhammad Kashif','the middle of a word');
    t('KHAN','Ghulam Mustafa Khan','upper case');
    t('  alam  ','Alamgir Hussain','spaces around it are ignored');
    t('cutting','Alamgir Hussain|Muhammad Kashif','the department and the designation');
    t('abdul ham','Abdul Hameed','every word must be found');
    t('hameed abdul','Abdul Hameed','in any order');
    t('ham operator','Abdul Hameed','the second word narrows the first (not only the first word counts)');
    t('mustafa','Ghulam Mustafa Khan','a middle name');
    const nm=typed(x,'zzzz');
    s.ok('nothing matches: says so and names the text',/Nobody matches “zzzz”/.test(nm)&&/>0 of 7 staff match “zzzz”</.test(nm),nm);
    s.ok('the count line follows the filter',/>5 of 7 staff match “h”</.test(typed(x,'h')));
    s.ok('a hostile query is escaped, never markup',!/<img/.test(typed(x,'<img src=x onerror=1>'))&&/&lt;img/.test(typed(x,'<img src=x onerror=1>')));
    // a name hit sorts first
    const y=mk({staff:[D('a','Zed Cutting','Ops','Packer','P1'),D('b','Bob','Cutting','Packer','P1'),D('c','Cutting Carl','Ops','Packer','P1')]});await open(y);
    s.eq('names containing the text come first, then the others',names(typed(y,'cutting')).join('|'),'Cutting Carl|Zed Cutting|Bob');
  }

  s.section('nobody is dropped silently: every exclusion is said, with how many');
  {
    const x=mk();await open(x);
    const h=x.run('_pbuyEmpHitsHTML()');
    s.ok('2 staff with no valid grade (empty and an unknown value): a count and where to fix it',/2 staff have no grade, so no staff price: set a grade in Employees &gt; Pay structure\./.test(h),h);
    s.ok('1 former employee not listed',/1 former employee is not listed/.test(h));
    s.ok('a small directory says so and says who can rebuild it',/The staff directory has only 7 people\. If others are missing, owners rebuild it in Employees &gt; Rebuild staff directory\./.test(h));
    s.ok('Umair gets no rebuild button (he cannot run it)',!/sdRebuildOpen/.test(h)&&/pbuyReload/.test(h));
    const o=mk({session:AFNAN,globals:{}});await open(o);o.run("window.sdRebuildOpen=function(){}");o.run("function sdCanRebuild(){return true;}");
    s.ok('an owner also gets a Rebuild now button',/sdRebuildOpen/.test(o.run('_pbuyEmpHitsHTML()')));
    const big=mk({staff:STAFF().concat(FILL(6))});await open(big);
    const bh=big.run('_pbuyEmpHitsHTML()');
    s.ok('13 active people: no "only N people" line',!/has only/.test(bh)&&/>13 of 13 staff</.test(bh),bh.slice(0,160));
    const one=mk({staff:[STAFF()[0]]});await open(one);
    s.ok('one person: "only 1 person"',/has only 1 person\./.test(one.run('_pbuyEmpHitsHTML()')));
    const none=mk({staff:[]});await open(none);
    const nh=none.run('_pbuyEmpHitsHTML()');
    s.ok('an EMPTY directory: says nobody is listed, 0 of 0, and the rebuild hint',/Nobody is listed in the staff directory/.test(nh)&&/>0 of 0 staff</.test(nh)&&/has only 0 people/.test(nh),nh);
    const gok=mk({staff:FILL(12)});await open(gok);
    const gh=gok.run('_pbuyEmpHitsHTML()');
    s.ok('with everyone graded and nobody former, no exclusion line is drawn',!/no grade|former/.test(gh));
  }

  s.section('people without a valid grade are SHOWN but disabled, with the reason');
  {
    const x=mk();await open(x);
    const bs=btns(x.run('_pbuyEmpHitsHTML()'));
    const off=bs.filter(b=>/\bdisabled\b/.test(b)),on=bs.filter(b=>!/\bdisabled\b/.test(b));
    const hz=mk({staff:[D('h1','<img src=x onerror=alert(1)> "Q"','<script>x</script>','Packer','P2'),D('h2','Bad \' Name','D','T','')]});await open(hz);
    const hh=hz.run('_pbuyEmpHitsHTML()');
    s.ok('a hostile name, department and a quote in a name are escaped (enabled and disabled rows)',!/<img|<script/.test(hh)&&/&lt;img/.test(hh)&&/&lt;script&gt;/.test(hh)&&!/onclick="window.pbuyEmpPick\('h2'\)/.test(hh),hh.slice(0,400));
    s.eq('two disabled rows (Ayan: empty grade, Zainab: "Grade 3")',off.map(b=>(/<b>([^<]*)<\/b>/.exec(b)||[])[1]).join('|'),'Ayan Farhan|Zainab Noor');
    s.ok('each says why, in the row',off.every(b=>/No grade set, so no staff price\. Set a grade in Employees &gt; Pay structure\./.test(b)));
    s.ok('each carries the reason as a tooltip and aria-disabled',off.every(b=>/title="No grade set/.test(b)&&/aria-disabled="true"/.test(b)));
    s.ok('a disabled row has no click handler',off.every(b=>!/onclick/.test(b)));
    s.eq('five rows can be picked',on.length,5);
    s.ok('the grade value itself (P1..P5, "Grade 3") is never printed',!/\bP[1-5]\b|Grade 3/.test(x.run('_pbuyInnerHTML()')));
    x.run("window.pbuyEmpPick('e5')");
    s.eq('picking a no-grade person (a direct call) is refused: nobody chosen',x.run('_pbuyForm().empId'),'');
    s.ok('and the refusal names the person and the way out',/Ayan Farhan: No grade set/.test(String((x.run('_pbuy.msg')||{}).text)));
    x.run("window.pbuyEmpPick('e7')");
    s.eq('an inactive person cannot be picked either',x.run('_pbuyForm().empId'),'');
    x.run("window.pbuyEmpPick('../x')");
    s.eq('a malformed id is refused',x.run('_pbuyForm().empId'),'');
    x.run("window.pbuyEmpPick('e1')");
    s.eq('a graded person is picked',x.run('_pbuyForm().empId'),'e1');
  }

  s.section('keyboard: Enter picks only when exactly one person matches');
  {
    const x=mk();await open(x);
    x.run("window.pbuyEmpInput('khan')");x.run('window.pbuyEmpEnter()');
    s.eq('one match (Khan): Enter picks him',x.run('_pbuyForm().empId'),'e4');
    x.run("window.pbuyEmpPick('')");
    x.run("window.pbuyEmpInput('h')");x.run('window.pbuyEmpEnter()');
    s.eq('five matches: Enter picks nobody',x.run('_pbuyForm().empId'),'');
    x.run("window.pbuyEmpInput('')");x.run('window.pbuyEmpEnter()');
    s.eq('an empty box: Enter picks nobody',x.run('_pbuyForm().empId'),'');
    x.run("window.pbuyEmpInput('ayan')");x.run('window.pbuyEmpEnter()');
    s.ok('the only match has no grade: Enter does not pick, the reason is shown',x.run('_pbuyForm().empId')===''&&/No grade set/.test(String((x.run('_pbuy.msg')||{}).text)));
    s.ok('the box wires Enter',/pbuyEmpEnter/.test(x.run('_pbuyInnerHTML()')));
  }

  s.section('the list is derived at every paint: typing before the directory loaded, reloads, clearing');
  {
    const x=mk();
    x.run("_pbuy.dir={state:'loading',rows:null,err:''}");
    x.run("window.pbuyEmpInput('h')");
    s.ok('while the directory loads: "Loading", never "Nobody matches"',/Loading the staff directory/.test(x.run('_pbuyEmpHitsHTML()'))&&!/Nobody matches/.test(x.run('_pbuyEmpHitsHTML()')));
    await open(x);
    const h=x.run('_pbuyEmpHitsHTML()');
    s.ok('the text typed meanwhile is applied the moment it has loaded (5 people)',names(h).length===5&&/>5 of 7 staff match “h”</.test(h),h.slice(0,200));
    x.run("window.pbuyEmpInput('')");
    s.eq('clearing the box shows everyone again',names(x.run('_pbuyEmpHitsHTML()')).length,7);
    x.run("window.pbuyEmpInput('kashif')");x.run("window.pbuyEmpPick('e2')");
    s.eq('picked: the box is cleared and the list closes',[x.run('_pbuyForm().empQ'),x.run('_pbuyEmpHitsHTML()')].join('|'),'|');
    x.run("window.pbuyEmpPick('')");
    s.ok('Change: the person is cleared and the list is back',x.run('_pbuyForm().empId')===''&&names(x.run('_pbuyEmpHitsHTML()')).length===7);
    // a directory that grows after a reload is reflected (nothing was cached)
    x.db.put('staff_directory/e9',D('e9','Late Joiner','Ops','Packer','P2'));
    await x.run('pbuyLoadDirectory(true)');await settle();
    s.ok('a person added in the directory appears after the reload',names(x.run('_pbuyEmpHitsHTML()')).indexOf('Late Joiner')>=0);
  }

  s.section('a failed or partial directory read is NAMED, never an empty or partial list shown as complete');
  {
    const x=mk();x.db.fail.getDocs=p=>p==='staff_directory'?Object.assign(new Error('Missing or insufficient permissions.'),{code:'permission-denied'}):null;
    await open(x);
    s.eq('state is error and there are no rows',[x.run('_pbuy.dir.state'),x.run('_pbuy.dir.rows')].join('|'),'error|');
    const h=x.run('_pbuyEmpHitsHTML()');
    s.ok('the picker says it could not be read, no count and no list',/could not be read/.test(h)&&!/ of \d+ staff/.test(h)&&names(h).length===0,h);
    s.ok('the notes name the staff directory and offer Retry',/staff directory could not be read/i.test(x.run('_pbuyNotesHTML()'))&&/pbuyReload/.test(x.run('_pbuyNotesHTML()')));
    const c=mk();c.db.fail.fromCache=true;await open(c);
    const ch=c.run('_pbuyEmpHitsHTML()');
    s.ok('an offline-copy answer is flagged as possibly incomplete (and still listed)',/saved copy on this device and may be missing people/.test(ch)&&names(ch).length===7,ch.slice(0,300));
  }

  s.section('the Price step: a clear message in every state');
  {
    const x=mk();await open(x);
    const why=()=>x.run('_pbuyQuote().why');
    s.ok('nothing chosen: asks for both',/Choose an article \(step 1\) and an employee \(step 3\) to see the staff price\./.test(why()));
    x.run("window.pbuyPick('1001')");
    s.eq('article only: "Pick an employee"',why(),'Pick an employee (step 3) to see the staff price.');
    s.ok('and the box says it, not the old "Choose the employee."',/Pick an employee \(step 3\)/.test(x.run('_pbuySumHTML()'))&&!/Choose the employee/.test(x.run('_pbuyInnerHTML()')));
    x.run("window.pbuyPick('')");x.run("window.pbuyEmpPick('e1')");
    s.eq('employee only: "Choose an article"',why(),'Choose an article (step 1) to see the staff price.');
    x.run("window.pbuyPick('1001')");
    const sum=x.run('_pbuySumHTML()');
    s.ok('both chosen: list, discount PERCENT, and what the person pays (P2 = 10 %)',/Rs 2,990/.test(sum)&&/Staff discount 10 %/.test(sum)&&/Rs 299/.test(sum)&&/Rs 2,691/.test(sum),sum);
    s.ok('and the Record button is live and says nothing',!/id="pbuy-go"[^>]*disabled/.test(x.run('_pbuyInnerHTML()'))&&x.run('_pbuyGoWhyHTML()')==='');
    // no grade (set directly: the picker would refuse it, a reload can still change a grade under an open form)
    x.run("_pbuyForm().empId='e5'");
    s.eq('no grade: names the person and the way out',why(),'Ayan Farhan has no grade set, so no staff price: set it in Employees > Pay structure.');
    x.run("_pbuyForm().empId='e6'");
    s.ok('an unknown old grade value is the same message (not "could not be worked out")',/Zainab Noor has no grade set, so no staff price/.test(why()));
    x.run("_pbuyForm().empId='e7'");
    s.ok('a person who left: says so',/no longer active/.test(why()));
    x.run("_pbuyForm().empId='e1'");
    // quantity
    x.run("window.pbuyQty('0')");
    s.ok('quantity 0: the reason, and the button is off with the same reason under it',/Quantity must be a whole number from 1 to 50/.test(why())&&/id="pbuy-go"[^>]*disabled/.test(x.run('_pbuyInnerHTML()'))&&/Record purchase is off: Quantity must be/.test(x.run('_pbuyGoWhyHTML()')));
    x.run("window.pbuyQty('1.5')");s.ok('quantity 1.5 is refused',/Quantity must be a whole number/.test(why()));
    x.run("window.pbuyQty('51')");s.ok('quantity 51 is refused',/Quantity must be a whole number/.test(why()));
    x.run("window.pbuyQty('')");s.ok('an empty quantity is refused',/Quantity must be a whole number/.test(why()));
    x.run("window.pbuyQty('3')");
    s.ok('quantity 3: 8,970 less 10 % = 8,073',/Rs 8,970/.test(x.run('_pbuySumHTML()'))&&/Rs 8,073/.test(x.run('_pbuySumHTML()')));
    // changing the employee changes the price (no stale figure)
    x.run("window.pbuyEmpPick('')");x.run("window.pbuyEmpPick('e3')");
    s.ok('another person (P1 = 5 %) changes the discount line at once',/Staff discount 5 %/.test(x.run('_pbuySumHTML()')),x.run('_pbuySumHTML()'));
    // the ladder
    x.run("_pbuy.ladder={state:'none',ladder:null,err:'The staff discount ladder has not been published yet — an owner publishes it from Policy.'}");
    s.ok('no ladder: says that',/ladder has not been published/.test(why()));
    x.run("_pbuy.ladder={state:'ok',ladder:{P1:5,P2:10,P3:15,P4:20,P5:25},err:''}");
    // a hostile name in the message is escaped
    x.run("_pbuy.dir.rows.push({employeeId:'z9',name:'<b>x</b>',department:'',designation:'',grade:'',active:true});_pbuyForm().empId='z9'");
    s.ok('a hostile name is escaped in the price box and under the button',!/<b>x<\/b>/.test(x.run('_pbuySumHTML()'))&&!/<b>x<\/b>/.test(x.run('_pbuyGoWhyHTML()')));
  }

  s.section('the price moved since the article was chosen');
  {
    const x=mk();await open(x);
    x.run("window.pbuyPick('1001')");x.run("window.pbuyEmpPick('e1')");
    s.eq('the form remembers the price it showed when the article was chosen',x.run('_pbuyForm().pickPrice'),2990);
    s.ok('unchanged: no note',!/changed from/.test(x.run('_pbuySumHTML()')));
    x.run("_pbuy.prod.rows.find(r=>r.id==='1001').price=3490");
    const h=x.run('_pbuySumHTML()');
    s.ok('after a reload with a new price: the note says old and new, and the figures use the NEW price',/changed from Rs 2,990 to Rs 3,490/.test(h)&&/Rs 3,490/.test(h)&&/Rs 3,141/.test(h),h);
    x.run("window.pbuyPick('')");
    s.eq('un-choosing clears it',x.run('_pbuyForm().pickPrice'),null);
  }

  s.section('the form as a whole: the reason under the Record button, double press, phone markup');
  {
    const x=mk();await open(x);
    const h=x.run('_pbuyInnerHTML()');
    s.ok('nothing chosen: the button is disabled and the reason is written under it',/id="pbuy-go"[^>]*disabled/.test(h)&&/id="pbuy-why"[^>]*>Record purchase is off: Choose an article/.test(h));
    s.ok('the picker is in the form with its list container and count',/id="pbuy-ehits"/.test(h)&&/class="pbuy-count"/.test(h)&&/class="pbuy-emplist"/.test(h));
    x.run("window.pbuyPick('1001')");x.run("window.pbuyEmpPick('e1')");
    s.ok('everything chosen: no reason line text',/id="pbuy-why"[^>]*><\/div>/.test(x.run('_pbuyInnerHTML()')));
    const r1=x.run('window.pbuySubmit()'),r2=x.run('window.pbuySubmit()');
    const a=await r1,b=await r2;
    s.ok('a double press writes ONE purchase',x.db.ids('employee_purchases').length===1,J({a:a&&a.ok,b:b})+' '+x.db.ids('employee_purchases').length);
    s.ok('the form is fresh afterwards: nobody chosen, the full list is back',x.run('_pbuyForm().empId')===''&&names(x.run('_pbuyEmpHitsHTML()')).length===7);
  }

  s.section('static: the new CSS is .pbuy- only and uses tokens');
  {
    const css=fs.readFileSync(path.join(__dirname,'..','css','main.css'),'utf8').replace(/\r/g,'');
    const blk=(/\/\* payroll-phase-d START \*\/([\s\S]*?)\/\* payroll-phase-d END \*\//.exec(css)||[])[1]||'';
    s.ok('the picker rules exist in the Phase D block',/\.pbuy-count\{/.test(blk)&&/\.pbuy-emplist\{/.test(blk)&&/\.pbuy-hit-off/.test(blk)&&/\.pbuy-why\{/.test(blk));
    s.ok('the list scrolls (max-height + overflow-y) so 33 people never push the price off the screen',/\.pbuy-emplist\{[^}]*max-height:[^;}]*;[^}]*overflow-y:auto/.test(blk));
    const src=fs.readFileSync(SRC,'utf8');
    s.ok('no cached employee hits are read any more',!/_pbuy\.ehits\s*=\s*\(/.test(src)&&!/_pbuy\.ehits\.length/.test(src.replace(/\/\/[^\n]*/g,'')));
  }
  return s;
};
