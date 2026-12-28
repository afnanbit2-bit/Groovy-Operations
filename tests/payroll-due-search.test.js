/* ───────────────────────────────────────────────────────────
   The Payroll name search (Dec 2026): ONE box (paySearchBox) and ONE match rule (paySearchMatch) in js/hrm.js, drawn by the Due tab, the All
   staff tab, the History tab and the Period sheet. Driven over the REAL js/hrm.js, js/payroll-core.js, js/payroll-individual.js and
   js/payroll-history.js, the in-memory Firestore of tests/hrm-fake-db.js and the small DOM of tests/ph-dom.js. All people and amounts are FAKE.
   Clock: Thursday 2026-12-17, 13:00 in Pakistan (1-15 Dec is the one fortnightly period due).

   Held here:
     · the match rule: partial, upper case, trimmed, inner whitespace collapsed, login name, empty and whitespace-only = everyone
     · the count line ("N of M match", the old wording when no search) and the no-match line, with hostile search text and hostile names as TEXT
     · the box repaints only the list and the count, after a 180 ms pause, on the SAME input node (the caret is never lost); Escape clears;
       a rebuilt box (a payment finishing) is given the focus back
     · the text is shared by the tabs for the session
     · MONEY SAFETY on the Due tab: a ticked row that the search hides is UNTICKED, the open pay form is closed, "Select approved" selects only
       rows on screen, "Pay selected" is handed exactly the ticked (visible) rows
     · All staff, History (applied after its filters) and the Period sheet (rows only: the totals and the exports still cover everyone)
     · nothing is read or written by searching
   To run against a scratch copy with one guard reverted: PDS_HRM / PDS_IND / PDS_HIST = path of that copy.
   Not proven: a real screen or phone, real Firestore. ─────────────────────────────────────────────── */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const {loadApp,suite}=require('./harness');
const {makeDb,makeRtdb,fixedDate,hrmAllow,clone}=require('./hrm-fake-db');
const domkit=require('./ph-dom');
const J=JSON.stringify;
const ROOT=path.join(__dirname,'..');
const SRC={
  hrm:process.env.PDS_HRM||path.join(ROOT,'js','hrm.js'),
  core:path.join(ROOT,'js','payroll-core.js'),
  ind:process.env.PDS_IND||path.join(ROOT,'js','payroll-individual.js'),
  hist:process.env.PDS_HIST||path.join(ROOT,'js','payroll-history.js')
};
const NOW=Date.UTC(2026,11,17,8,0,0);
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const POLICY={workingDaysPerMonth:26,payrollStartDate:'2026-12-01'};
const HOSTILE='<img src=x onerror=alert(1)>';
const EMP=(id,name,username,x)=>Object.assign({_id:id,id,name,username,designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:26000,
  status:'active',k40UserId:'',payCycle:'fortnightly',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0,joinDate:'2025-01-01'},x||{});
const PEOPLE=()=>[EMP('e1','Alpha One','a.one'),EMP('e2','Alpha Two','a.two'),EMP('e3','Bravo Three','b.three'),EMP('e4','Charlie Four','charlie.user'),EMP('e5',HOSTILE,'hx')];
const FN=(e,x)=>Object.assign({_id:'fortnightly_2026-12-01_'+e,id:'fortnightly_2026-12-01_'+e,payrollRunId:'fortnightly_2026-12-01',month:'2026-12',cycle:'fortnightly',
  periodStart:'2026-12-01',periodEnd:'2026-12-15',periodLabel:'1–15 Dec 2026',employeeId:e,employeeName:'x',designation:'Tester',department:'Ops',paygrade:'P1',
  basicSalary:13000,monthlyBasic:26000,workingDays:26,presentDays:0,lateDays:0,lateAbsentEquivalent:0,effectiveAbsentDays:0,actualAbsentDays:0,dailyRate:1000,
  absentDeduction:0,grossSalary:13000,advanceDeduction:0,loanDeduction:0,loanVariable:false,purchasingDeduction:0,otherDeductions:0,totalDeductions:0,
  netPayable:13000,status:'approved',rev:2,paidVia:'',paidOn:'',paidBy:'',notes:'',manualAdjustments:[]},x||{});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const tick=()=>new Promise(r=>setImmediate(r));
const settle=async()=>{for(let i=0;i<8;i++)await tick();};

function mkApp(o){
  o=o||{};
  const strip=x=>{const c=clone(x);delete c._id;return c;};
  const seed={};
  const emps=clone(o.employees||PEOPLE());
  emps.forEach(e=>{seed['employees/'+e._id]=strip(e);});
  (o.slips||[]).forEach(x=>{seed['payslips/'+(x._id||x.id)]=strip(x);});
  const db=makeDb(seed,{allow:hrmAllow(()=>app.ctx.session.u)});
  const rt=makeRtdb({},{});
  const rec={getDocs:0};
  const api=db.api;
  const globals=Object.assign({},api,{getDocs:async q=>{rec.getDocs++;return api.getDocs(q);},rtdb:rt.rtdb,rtdbRef:rt.rtdbRef,rtdbGet:rt.rtdbGet},{
    Date:fixedDate(NOW),console:{log(){},warn(){},error(){},info(){}},hrmPolicies:clone(POLICY),allEmployees:emps,allPayrollRuns:[],
    allPayslips:clone(o.slips||[]).map(x=>Object.assign({_id:x._id||x.id},x)),allLoans:[],allAdvances:[],allIncrementLogs:[],
    USER_DEFS:[{u:'afnan',name:'Owner One',role:'owner'}],monthlyAttendanceCache:{},payrollDataLoaded:true,hrmDataLoaded:true,_payrollComputed:null,
    _payslipViewingId:null,hrmS4DataLoaded:true,_loanFilter:'all',_advTab:'all',_icon:()=>'',auth:{currentUser:null}
  },o.globals||{});
  const app=loadApp({files:[],session:o.session||OWNER,currentPage:'hrm-payroll',globals});
  [SRC.hrm,SRC.core,SRC.ind,SRC.hist].forEach(f=>vm.runInContext(fs.readFileSync(f,'utf8'),app.ctx,{filename:path.basename(f)}));
  const kit=domkit.install(app.ctx);
  return{app,db,rt,rec,F:app.ctx,kit,run:c=>app.run(c)};
}
const rowsOf=(x,host)=>x.kit.byClass(host,'pind-row').filter(r=>r.getAttribute('data-emp')).map(r=>r.getAttribute('data-emp'));
const summaryOf=(x,host)=>x.kit.byClass(host,'pind-summary')[0].textContent;
const box=x=>x.kit.find('payroll-search');
async function typeIn(x,text,wait){const b=box(x);b.value=text;x.kit.dispatch(b,'input');await sleep(wait===undefined?260:wait);}
const cbOf=(x,host,name)=>x.kit.all(host,n=>n.tagName==='INPUT'&&n.getAttribute('type')==='checkbox'&&n.getAttribute('aria-label')==='Select '+name)[0];
function tickBox(x,cb,on){cb.checked=on;x.kit.dispatch(cb,'change');}
async function mkDue(o){
  const x=mkApp(o);
  const host=x.kit.mk('div');x.kit.body.appendChild(host);
  await x.F.pindRenderDue(host);
  return{x,host};
}
// Alpha One, Alpha Two and Bravo Three have APPROVED payslips for 1-15 Dec; Charlie Four and the hostile name have none
const SLIPS=()=>[FN('e1'),FN('e2'),FN('e3')];
// the same slips WITH a valid check (28 Dec 2026): an unchecked ticked slip now makes Pay selected ask its one question first; these tests are about WHICH rows are handed over, not about checks
const SLIPS_CHECKED=()=>SLIPS().map(x=>Object.assign({},x,{checkedBy:'ammar',checkedByName:'Ammar',checkedAt:1,checkedNet:x.netPayable}));

module.exports=async function(){
  const s=suite('payroll-due-search');

  // ═════════════════════════ 1. THE MATCH RULE, THE COUNT AND THE NO-MATCH LINE (Due tab) ═════════════════════════
  s.section('Due: no search shows everyone with the old wording; the box is there');
  try{
    const{x,host}=await mkDue({slips:SLIPS()});
    s.eq('all five people with pay due are listed',rowsOf(x,host).sort().join(),'e1,e2,e3,e4,e5');
    s.eq('the summary keeps its wording',summaryOf(x,host),'5 people have pay due.');
    const b=box(x);
    s.ok('there is a search box with the placeholder "Search by name" and an accessible name',!!b&&b.getAttribute('placeholder')==='Search by name'&&b.getAttribute('aria-label')==='Search by name');
    s.ok('it sits above the table (before the list in the same wrap)',(()=>{let pos=-1,lst=-1,i=0;x.kit.walk(host,n=>{if(n.id==='payroll-search')pos=i;if(n.className==='pind-list')lst=i;i++;});return pos>=0&&lst>pos;})());
    s.ok('it asks for no Firestore read and nothing is written',x.rec.getDocs===0&&x.db.log.writes.length===0&&x.db.log.plain.length===0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Due: partial, upper case, trimmed, whitespace-only, login name');
  try{
    const{x,host}=await mkDue({slips:SLIPS()});
    await typeIn(x,'alp');
    s.eq('"alp" matches Alpha One and Alpha Two',rowsOf(x,host).sort().join(),'e1,e2');
    s.eq('the count line says 2 of 5',summaryOf(x,host),'2 of 5 match');
    await typeIn(x,'  BRAVO  ');
    s.eq('upper case with spaces around it: Bravo Three',rowsOf(x,host).join(),'e3');
    s.eq('...1 of 5 match',summaryOf(x,host),'1 of 5 match');
    await typeIn(x,'alpha   one');
    s.eq('inner whitespace is collapsed: "alpha   one" finds Alpha One',rowsOf(x,host).join(),'e1');
    await typeIn(x,'CHARLIE.user');
    s.eq('the login name matches too',rowsOf(x,host).join(),'e4');
    await typeIn(x,'   ');
    s.eq('whitespace only = everyone',rowsOf(x,host).sort().join(),'e1,e2,e3,e4,e5');
    s.eq('...and the old wording is back',summaryOf(x,host),'5 people have pay due.');
    await typeIn(x,'');
    s.eq('empty = everyone',rowsOf(x,host).length,5);
    await typeIn(x,'img');
    s.eq('a hostile NAME is findable and listed',rowsOf(x,host).join(),'e5');
    s.ok('...and drawn as text, never markup',(()=>{const h=domkit.toHtml(host);return h.indexOf('&lt;img src=x onerror=alert(1)&gt;')>=0&&h.indexOf('<img')<0;})());
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Due: no match says so, with the text escaped; the search text is never markup');
  try{
    const{x,host}=await mkDue({slips:SLIPS()});
    await typeIn(x,'  zzz ');
    const nm=x.kit.byClass(host,'pind-nomatch')[0];
    s.eq('the line reads exactly: No one matches "zzz"',nm&&nm.textContent,'No one matches "zzz"');
    s.eq('...no table and no rows',[x.kit.byClass(host,'pind-list').length,rowsOf(x,host).length].join(),'0,0');
    s.eq('...the count says 0 of 5',summaryOf(x,host),'0 of 5 match');
    s.ok('...the box is still there to correct the text',!!box(x)&&box(x).value==='  zzz ');
    await typeIn(x,'<b onclick=alert(1)>"&');
    const nm2=x.kit.byClass(host,'pind-nomatch')[0];
    const h=domkit.toHtml(host);
    s.ok('a hostile search is shown as text in the line',nm2&&nm2.textContent==='No one matches "<b onclick=alert(1)>"&"');
    s.ok('...and no element was made from it',h.indexOf('<b onclick')<0&&h.indexOf('&lt;b onclick=alert(1)&gt;')>=0);
    s.ok('...the pay buttons are disabled (nothing selected, nothing visible)',x.kit.find('pind-pay-selected').getAttribute('disabled')==='disabled');
    await typeIn(x,'<img src=x onerror=alert(1)>');
    s.eq('searching the hostile name text itself finds that person and is still text',rowsOf(x,host).join()+'|'+(domkit.toHtml(host).indexOf('<img')<0),'e5|true');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 2. THE BOX BEHAVES LIKE THE APP'S OTHER SEARCHES ═════════════════════════
  s.section('the box: debounced, repaints only the list, keeps the SAME input and its focus, Escape clears');
  try{
    const{x,host}=await mkDue({slips:SLIPS()});
    const b=box(x),wrapBefore=host.children[0];
    b.focus();
    b.value='bra';x.kit.dispatch(b,'input');
    await sleep(60);
    s.eq('60 ms after typing nothing has repainted yet (debounced)',rowsOf(x,host).length,5);
    await sleep(240);
    s.eq('after the pause the list is filtered',rowsOf(x,host).join(),'e3');
    s.ok('the SAME input node is still on the page (the page was not rebuilt)',box(x)===b&&host.children[0]===wrapBefore);
    s.ok('...and it still has the focus',x.F.document.activeElement===b);
    s.eq('typing twice quickly repaints once, with the last text',await(async()=>{b.value='a';x.kit.dispatch(b,'input');await sleep(50);b.value='charlie';x.kit.dispatch(b,'input');await sleep(100);const mid=rowsOf(x,host).join();await sleep(220);return mid+'>'+rowsOf(x,host).join();})(),'e3>e4');
    x.kit.dispatch(b,'keydown',{key:'Escape'});
    s.eq('Escape clears the box and shows everyone at once',[b.value,rowsOf(x,host).length].join(),',5');
    // a full re-render (a payment finishing) rebuilds the box: the caret comes back
    b.value='alp';x.kit.dispatch(b,'input');await sleep(260);
    b.focus();
    await x.F.pindRenderDue(host);
    const nb=box(x);
    s.ok('after a full re-render the box is a new node holding the same text',nb!==b&&nb.value==='alp'&&rowsOf(x,host).sort().join()==='e1,e2');
    s.ok('...and it got the focus back',x.F.document.activeElement===nb);
    x.F.document.__active=null;
    await x.F.pindRenderDue(host);
    s.ok('a re-render does NOT steal the focus when the box did not have it',x.F.document.activeElement!==box(x));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('the text is shared by the tabs for the session');
  try{
    const{x,host}=await mkDue({slips:SLIPS()});
    await typeIn(x,'alp');
    const h2=x.kit.mk('div');x.kit.body.removeChild(host);x.kit.body.appendChild(h2);
    await x.F.pindRenderStaff(h2);
    s.eq('All staff opens with the same text in the box',box(x).value,'alp');
    s.eq('...and filtered to the two',rowsOf(x,h2).sort().join(),'e1,e2');
    s.eq('...with its own count line over all active people',summaryOf(x,h2),'2 of 5 match');
    await typeIn(x,'zzz');
    s.eq('All staff no match line',x.kit.byClass(h2,'pind-nomatch')[0].textContent,'No one matches "zzz"');
    await typeIn(x,'');
    s.eq('cleared: the old wording and everyone',summaryOf(x,h2)+'|'+rowsOf(x,h2).length,'5 active people.|5');
    await typeIn(x,'bravo');
    const h3=x.kit.mk('div');x.kit.body.removeChild(h2);x.kit.body.appendChild(h3);
    await x.F.pindRenderDue(h3);
    s.eq('back on Due the text is kept and applied',box(x).value+'|'+rowsOf(x,h3).join()+'|'+summaryOf(x,h3),'bravo|e3|1 of 5 match');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 3. MONEY SAFETY ═════════════════════════
  s.section('MONEY: a ticked row the search hides is unticked; Pay selected is handed only the visible ticked rows');
  try{
    const{x,host}=await mkDue({slips:SLIPS_CHECKED()});
    const paid=[];
    x.F.pindPaySelected=async(rows,opts)=>{paid.push({rows:rows.map(r=>r.employeeId),opts});return{ok:true,paid:[],skipped:[],failed:[],message:'stub'};};
    tickBox(x,cbOf(x,host,'Alpha One'),true);
    tickBox(x,cbOf(x,host,'Alpha Two'),true);
    s.eq('two rows ticked: the button says (2)',x.kit.find('pind-pay-selected').textContent,'Pay selected (2)');
    x.kit.click(x.kit.find('pind-pay-selected'));
    s.ok('the pay form is open for the two',x.kit.find('pind-pay-form').children.length>0&&/Pay 2 selected/.test(x.kit.find('pind-pay-form').textContent));
    await typeIn(x,'alpha one');
    s.eq('the search leaves only Alpha One',rowsOf(x,host).join(),'e1');
    s.eq('Alpha Two (hidden) is no longer selected: the button says (1)',x.kit.find('pind-pay-selected').textContent,'Pay selected (1)');
    s.eq('the pay form that named two people is closed',x.kit.find('pind-pay-form').children.length,0);
    s.ok('Alpha One is still ticked on screen',cbOf(x,host,'Alpha One').checked===true);
    x.kit.click(x.kit.find('pind-pay-selected'));
    s.ok('reopened, the form names ONE person',/Pay 1 selected/.test(x.kit.find('pind-pay-form').textContent));
    x.kit.click(x.kit.find('pind-pay-go'));await settle();
    s.eq('Pay selected pays exactly the visible ticked row',J(paid.map(p=>p.rows)),J([['e1']]));
    // clearing the search does not bring the hidden one back
    await typeIn(x,'');
    s.eq('with the search cleared everyone is back',rowsOf(x,host).length,5);
    s.eq('...Alpha Two is NOT ticked again',!!cbOf(x,host,'Alpha Two').checked,false);
    s.eq('...and the button still says (1)',x.kit.find('pind-pay-selected').textContent,'Pay selected (1)');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('MONEY: Select approved selects only the rows on screen');
  try{
    const{x,host}=await mkDue({slips:SLIPS_CHECKED()});
    const paid=[];
    x.F.pindPaySelected=async rows=>{paid.push(rows.map(r=>r.employeeId));return{ok:true,paid:[],skipped:[],failed:[],message:'stub'};};
    await typeIn(x,'alpha two');
    x.kit.click(x.kit.find('pind-select-approved'));
    s.eq('only Alpha Two (approved and visible) is selected, not the approved Alpha One and Bravo Three',x.kit.find('pind-pay-selected').textContent,'Pay selected (1)');
    await typeIn(x,'');
    s.eq('with the search cleared only Alpha Two is ticked',['e1','e2','e3','e4'].map((e,i)=>cbOf(x,host,['Alpha One','Alpha Two','Bravo Three','Charlie Four'][i]).checked?e:'').join(''),'e2');
    x.kit.click(x.kit.find('pind-pay-selected'));x.kit.click(x.kit.find('pind-pay-go'));await settle();
    s.eq('Pay selected pays Alpha Two alone',J(paid),J([['e2']]));
    // with no search it still selects every approved row (unchanged behaviour)
    x.kit.click(x.kit.find('pind-select-approved'));
    s.eq('no search: all three approved rows are selected, as before',x.kit.find('pind-pay-selected').textContent,'Pay selected (3)');
    // a search that matches only an unapproved person selects nothing
    await typeIn(x,'charlie');
    s.eq('...and the three are unticked by the search (none is visible)',x.kit.find('pind-pay-selected').textContent,'Pay selected');
    x.kit.click(x.kit.find('pind-select-approved'));
    s.eq('Select approved on a view with no approved payslip selects nothing',x.kit.find('pind-pay-selected').textContent,'Pay selected');
    s.ok('...and the button is disabled',x.kit.find('pind-pay-selected').getAttribute('disabled')==='disabled');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('MONEY: a full re-render with a search active keeps the selection a subset of what is on screen');
  try{
    const{x,host}=await mkDue({slips:SLIPS()});
    tickBox(x,cbOf(x,host,'Alpha One'),true);tickBox(x,cbOf(x,host,'Bravo Three'),true);
    // the search text changes while no box is on screen (it is held for the session): the next render prunes
    x.run("_paySearchText='bravo'");
    await x.F.pindRenderDue(host);
    s.eq('only Bravo Three is listed and the selection is just that one',rowsOf(x,host).join()+'|'+x.kit.find('pind-pay-selected').textContent,'e3|Pay selected (1)');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 4. HISTORY ═════════════════════════
  s.section('History: the same box, applied after the filters; "N of M match"; no match; hostile text');
  try{
    const SL=(e,name,x)=>Object.assign({_id:'fortnightly_2026-12-01_'+e,id:'fortnightly_2026-12-01_'+e,payrollRunId:'fortnightly_2026-12-01',employeeId:e,employeeName:name,
      cycle:'fortnightly',periodStart:'2026-12-01',periodEnd:'2026-12-15',periodLabel:'1–15 Dec 2026',month:'2026-12',basicSalary:13000,grossSalary:13000,
      totalDeductions:0,netPayable:13000,status:'draft',paidVia:'',paidOn:'',paidBy:'',notes:''},x||{});
    const slips=[SL('e1','Alpha One'),SL('e2','Alpha Two',{status:'paid',paidOn:'2026-12-10',paidBy:'Owner One'}),SL('e3','Bravo Three'),SL('e4','Charlie Four'),SL('e5',HOSTILE)];
    const x=mkApp({slips});
    const host=x.kit.mk('div');x.kit.body.appendChild(host);
    x.F.phistRender(host);
    const rows=()=>x.kit.byClass(host,'phist-row').map(r=>x.kit.byClass(r,'phist-td')[0].textContent);
    s.eq('no search: five payslips, no match line',rows().length+'|'+x.kit.byClass(host,'phist-searchcount').length,'5|0');
    s.ok('the box is there, above the filters',!!box(x)&&(()=>{let b=-1,f=-1,i=0;x.kit.walk(host,n=>{if(n.id==='payroll-search')b=i;if(n.className==='phist-filters')f=i;i++;});return b>=0&&f>b;})());
    const hb=box(x);
    await typeIn(x,'ALPHA');
    s.eq('"ALPHA" lists the two Alpha payslips',rows().sort().join(),'Alpha One,Alpha Two');
    s.eq('the count line says 2 of 5 match',x.kit.byClass(host,'phist-searchcount')[0].textContent,'2 of 5 match');
    s.ok('the same input node is kept (only the table repainted)',box(x)===hb);
    // against the other filters: Status = Paid leaves ONE payslip (Alpha Two); M counts after the filters
    x.run("_phistState.status='paid'");
    await typeIn(x,'alpha');
    s.eq('with Status = Paid the count is 1 of 1 match',x.kit.byClass(host,'phist-searchcount')[0].textContent,'1 of 1 match');
    await typeIn(x,'bravo');
    s.eq('with Status = Paid, searching a person with no paid slip: no match line',x.kit.byClass(host,'phist-nomatch')[0].textContent,'No one matches "bravo"');
    x.run("_phistState.status=''");
    await typeIn(x,'  zzz ');
    s.eq('no match line',x.kit.byClass(host,'phist-nomatch')[0].textContent,'No one matches "zzz"');
    s.eq('...no table',x.kit.byClass(host,'phist-table').length,0);
    await typeIn(x,'<b onclick=1>');
    s.ok('a hostile search is text',domkit.toHtml(host).indexOf('<b onclick')<0&&x.kit.byClass(host,'phist-nomatch')[0].textContent==='No one matches "<b onclick=1>"');
    await typeIn(x,'a.one');
    s.eq('the login name of the person matches too (Alpha One, from the employee list)',rows().join(),'Alpha One');
    await typeIn(x,'');
    s.eq('cleared: all five and no count line',rows().length+'|'+x.kit.byClass(host,'phist-searchcount').length,'5|0');
    await typeIn(x,'img');
    s.ok('a hostile payslip name is findable and stays text',rows().join()===HOSTILE&&domkit.toHtml(host).indexOf('<img')<0);
    s.ok('searching wrote nothing and read nothing',x.db.log.writes.length===0&&x.rec.getDocs===0);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 5. THE PERIOD SHEET ═════════════════════════
  s.section('Period sheet: rows are filtered, the totals and the exports still cover everyone');
  try{
    const emps=[EMP('e1','Alpha One','a.one',{payCycle:'monthly'}),EMP('e2','Alpha Two','a.two',{payCycle:'monthly'}),EMP('e3','Bravo Three','b.three',{payCycle:'monthly'})];
    const x=mkApp({employees:emps});
    x.run("_payrollView='sheet';_payrollCycle='monthly'");
    const page=x.F.renderPayrollPage();
    s.ok('the page markup has a search host and a count line',/id="payroll-sheet-search"/.test(page)&&/id="payroll-sheet-count"/.test(page));
    // the elements _payrollAfterRender looks for
    const mkId=(tag,id)=>{const n=x.kit.mk(tag);n.id=id;x.kit.body.appendChild(n);return n;};
    mkId('div','payroll-sheet-search');const cnt=mkId('div','payroll-sheet-count');
    const tbody=mkId('tbody','payroll-tbody');mkId('tfoot','payroll-tfoot');mkId('div','payroll-warnings');
    ['pr-sum-count','pr-sum-gross','pr-sum-deduct','pr-sum-net'].forEach(i=>mkId('div',i));
    x.run("currentPage='hrm-payroll'");
    await x.F._payrollAfterRender();await settle();
    const names=()=>(tbody.innerHTML.match(/<div style="font-weight:600">([^<]*)<\/div>/g)||[]).map(m=>m.replace(/^<div[^>]*>/,'').replace(/<\/div>$/,''));
    s.eq('no search: all three people are in the table',names().sort().join(),'Alpha One,Alpha Two,Bravo Three');
    s.eq('...the count line is empty',cnt.textContent,'');
    s.ok('the box is mounted',!!box(x));
    const totalBefore=J(x.run('_payrollComputed.totals')),nBefore=x.run('_payrollComputed.rows.length');
    await typeIn(x,'alpha');
    s.eq('"alpha" leaves the two Alpha rows',names().sort().join(),'Alpha One,Alpha Two');
    s.ok('the count line says 2 of 3 match and that the totals still cover everyone',/^2 of 3 match/.test(cnt.textContent)&&/totals still cover everyone/.test(cnt.textContent),cnt.textContent);
    s.eq('the computed rows and totals (what the exports read) did not change',[x.run('_payrollComputed.rows.length'),J(x.run('_payrollComputed.totals'))].join('|'),nBefore+'|'+totalBefore);
    await typeIn(x,'a.three');
    s.eq('a login name nobody has ("a.three") finds nobody',names().length,0);
    await typeIn(x,'B.THREE');
    s.eq('a login name in upper case',names().join(),'Bravo Three');
    await typeIn(x,'zzz');
    s.ok('no match: a row says so',/No one matches &quot;zzz&quot;/.test(tbody.innerHTML)&&names().length===0,tbody.innerHTML.slice(0,200));
    await typeIn(x,'<img src=x onerror=1>');
    s.ok('a hostile search is escaped in the sheet row',tbody.innerHTML.indexOf('<img')<0&&/&lt;img src=x onerror=1&gt;/.test(tbody.innerHTML));
    await typeIn(x,'');
    s.eq('cleared: all three and an empty count line',names().length+'|'+cnt.textContent,'3|');
    // a repaint before the period has been computed does nothing (stale rows are never drawn)
    x.run('_paySheetReady=false');tbody.innerHTML='LOADING';
    await typeIn(x,'alpha');
    s.eq('typing before the rows of the period exist repaints nothing',tbody.innerHTML,'LOADING');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 6. THE FILES ═════════════════════════
  s.section('one box and one match rule: the tabs share them');
  try{
    const ind=fs.readFileSync(SRC.ind,'utf8'),hist=fs.readFileSync(SRC.hist,'utf8'),hrm=fs.readFileSync(SRC.hrm,'utf8');
    s.ok('hrm.js defines the box once and the match once',(hrm.match(/function paySearchBox\(/g)||[]).length===1&&(hrm.match(/function paySearchMatch\(/g)||[]).length===1);
    s.ok('the Due, All staff and History tabs and the sheet all use paySearchBox',/paySearchBox\(\(\)=>paint\(\)\)/.test(ind)&&(ind.match(/paySearchBox\(/g)||[]).length===2&&/paySearchBox\(repaint\)/.test(hist)&&/paySearchBox\(_paySheetPaint\)/.test(hrm));
    s.ok('and all four filter with paySearchMatch (no second rule)',/paySearchMatch\(emp&&emp\.name/.test(ind)&&/paySearchMatch\(r\.name/.test(hist)&&/paySearchMatch\(r\.employeeName/.test(hrm));
    const lines=(hrm+'\n'+ind+'\n'+hist).split('\n');
    s.ok('no line puts the search text into innerHTML except through _hrmEsc',lines.filter(l=>/innerHTML/.test(l)&&/(_paySearchText|paySearchNoMatchText)/.test(l)).every(l=>/_hrmEsc\(paySearchNoMatchText\(\)\)/.test(l)));
    const blockStart=hrm.indexOf('NAME SEARCH, one box'),blockEnd=hrm.indexOf('const _PAY_TX_MAX');
    const block=hrm.slice(blockStart,blockEnd);
    s.ok('the helper block was found',blockStart>0&&blockEnd>blockStart&&/function paySearchBox/.test(block));
    s.ok('no Firestore call in the search code',!/\b(getDocs|getDoc|setDoc|updateDoc|addDoc|deleteDoc|writeBatch|runTransaction)\b/.test(block));
    const css=fs.readFileSync(path.join(ROOT,'css','main.css'),'utf8');
    const rule=(css.match(/\.pind-search\{[^}]*\}/)||[''])[0];
    s.ok('the input is at least 40px tall and full width, tokens only',/min-height:44px/.test(rule)&&/width:100%/.test(rule)&&!/#[0-9a-fA-F]{3,6}\b/.test(rule)&&!/rgba?\(/.test(rule),rule);
    s.ok('the CSS for the box and the no-match line has no literal colour',!/\.pind-(searchbar|search|search-count|nomatch)[^{]*\{[^}]*(#[0-9a-fA-F]{3,6}\b|rgba?\()/.test(css));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  return s;
};
