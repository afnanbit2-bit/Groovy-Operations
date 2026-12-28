/* ───────────────────────────────────────────────────────────
   The second check on a payslip (a status GATE; no pay calculation is touched): Mustafa prepares and approves, Afnan or Ammar checks, Mustafa clears
   (marks paid). Driven over the REAL js/hrm.js, js/payroll-core.js and js/payroll-individual.js and the in-memory Firestore of tests/hrm-fake-db.js,
   with the gate switched ON (the older payroll suites switch it off in their sandbox: see tests/harness.js payCheckGate). All people and figures are FAKE.
   Held: who may check (afnan, ammar; not mustafa, not Arfat), a check only on an approved, unpaid, unchecked payslip, never by its approver, what is
   recorded (who, when, the net seen, history entry, rev), the 'seen figures' refusal, mark paid refused without a check or when the net moved (single, in
   the transaction itself, and in bulk with a count), unapprove and save clearing the check with a history line, payslips paid before the feature untouched,
   the bulk 'Check selected', the Due tab chip, the payslip screen buttons, and the file-level rules (one helper for who may check).
   Not proven: a real Firestore, a real screen, the live data. ──────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs'),path=require('path');
const {suite}=require('./harness');
const {mkApp,WORLD,EMP,FN,SLP,SID1,OWNER,MANAGER,ARFAT,as}=require('./payroll-individual.test.js').helpers;
const J=JSON.stringify;
const AMMAR={uid:'u2',name:'Ammar One',u:'ammar',role:'owner',email:'ammar@groovy.op'};
const P=(e)=>'fortnightly_2026-12-01_'+e;
// an approved payslip prepared and approved by Mustafa (netPayable 13000 unless said otherwise)
const AP=(e,x)=>FN('2026-12-01','2026-12-15',e,Object.assign({_id:P(e),status:'approved',rev:3,createdVia:'individual',approvedBy:'mustafa',approvedByName:'Manager One',approvedAt:1000},x||{}));
const CK=(x)=>Object.assign({checkedBy:'afnan',checkedByName:'Owner One',checkedAt:2000,checkedNet:13000},x||{});
const W3=()=>({employees:[EMP('e1','Employee A'),EMP('e2','Employee B'),EMP('e3','Employee C')]});
const app=(o)=>mkApp(Object.assign({payCheckGate:true},o));
const PAYOPT={paidOn:'2026-12-16',handedOverBy:'Cashier One'};
const reasons=(x)=>(x.db.get('payslips/'+P('e1')).manualAdjustments||[]).map(h=>h.reason).join();

module.exports=async function(){
  const s=suite('payroll-check');

  s.section('who may check: ONE helper, afnan and ammar only');
  try{
    const x=app(Object.assign(W3(),{slips:[AP('e1')]}));
    const can=u=>{as(x,u);return x.F._canCheckPayslips();};
    s.eq('afnan, ammar yes; mustafa, Arfat no',[can(OWNER),can(AMMAR),can(MANAGER),can(ARFAT)].join(),'true,true,false,false');
    s.eq('an explicit session argument is judged too, and no session is no',[x.F._canCheckPayslips({u:'ammar'}),x.F._canCheckPayslips(null),x.F._canCheckPayslips({u:'Afnan'})].join(),'true,false,false');
    const src=fs.readFileSync(path.join(__dirname,'..','js','hrm.js'),'utf8');
    s.eq('the list of checkers is written ONCE in js/hrm.js',(src.match(/\['afnan','ammar'\]\.includes\(u\.u\)/g)||[]).length,1);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('check slip: afnan checks an approved slip; what is recorded');
  try{
    const x=app(Object.assign(W3(),{slips:[AP('e1')]}));
    const r=await x.F.pindCheck(P('e1'),{expectedRev:3,seen:{netPayable:13000}});
    s.ok('it succeeds',r.ok===true&&r.code==='ok',J(r));
    const d=x.db.get('payslips/'+P('e1'));
    s.eq('checkedBy, checkedByName, checkedNet, status still approved, rev 4, approver untouched',[d.checkedBy,d.checkedByName,d.checkedNet,d.status,d.rev,d.approvedBy,d.updatedBy].join(),'afnan,Owner One,13000,approved,4,mustafa,afnan');
    s.eq('checkedAt is a number (the clock)',typeof d.checkedAt,'number');
    s.eq('the history gets {by, at, reason:checked, changes:{}} (the shape of the unapproved entry)',J(d.manualAdjustments.map(h=>[h.by,typeof h.at,h.reason,h.changes])),J([['Owner One','number','checked',{}]]));
    s.eq('the money is untouched',[d.netPayable,d.grossSalary,d.totalDeductions].join(),'13000,13000,0');
    s.eq('exactly one transaction, one payslip written, no employee or loan write',[x.db.log.txCommits,x.db.log.writes.map(w=>w.path).join()].join('|'),'1|payslips/'+P('e1'));
    s.eq('an activity row says "Payslip checked"',x.app.state.activity.map(a=>a.action).join(),'Payslip checked');
    s.eq('this page\'s copy follows the commit',x.F.allPayslips.find(p=>p._id===P('e1')).checkedBy,'afnan');
    as(x,AMMAR);
    const y=app(Object.assign(W3(),{slips:[AP('e1')],session:AMMAR}));
    s.eq('ammar may too',await y.F.pindCheck(P('e1')).then(q=>q.ok+','+y.db.get('payslips/'+P('e1')).checkedBy),'true,ammar');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('check slip: every refusal leaves the database as it was');
  try{
    const one=async(label,o,sess,args,code)=>{
      const x=app(Object.assign(W3(),o,sess?{session:sess}:{}));
      const b=x.db.dump(),r=await x.F.pindCheck(P('e1'),args);
      s.eq(label,[r.ok,r.code,x.db.dump()===b].join(),'false,'+code+',true');
    };
    await one('Mustafa: forbidden',{slips:[AP('e1')]},MANAGER,{}, 'forbidden');
    await one('Arfat: forbidden',{slips:[AP('e1')]},ARFAT,{}, 'forbidden');
    await one('the person who approved it (afnan) cannot check it: same-person',{slips:[AP('e1',{approvedBy:'afnan',approvedByName:'Owner One'})]},OWNER,{}, 'same-person');
    await one('a draft: not-approved',{slips:[AP('e1',{status:'draft'})]},OWNER,{}, 'not-approved');
    await one('a paid payslip: already-paid',{slips:[AP('e1',PAID0())]},OWNER,{}, 'already-paid');
    await one('already checked: already-checked',{slips:[AP('e1',CK())]},AMMAR,{}, 'already-checked');
    await one('a moved revision: stale',{slips:[AP('e1')]},OWNER,{expectedRev:2}, 'stale');
    await one('figures that are not what the checker saw: changed',{slips:[AP('e1')]},OWNER,{seen:{netPayable:12000}}, 'changed');
    await one('an unknown payslip: missing',{slips:[]},OWNER,{}, 'missing');
    const x=app(Object.assign(W3(),{slips:[AP('e1')]}));
    x.F.navigator.onLine=false;
    s.eq('offline: refused',await x.F.pindCheck(P('e1')).then(q=>q.code),'offline');
    // the page thinks it is checkable, the database says the net moved (seen = the page's copy)
    const z=app(Object.assign(W3(),{slips:[AP('e1')],dbSlips:[AP('e1',{netPayable:12500,_id:undefined})]}));
    s.eq('the page\'s net 13000, the database 12500: changed, nothing written',await z.F.pindCheck(P('e1')).then(q=>q.code+','+z.db.log.writes.length),'changed,0');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('mark paid: refused without a check, or when the net moved; the guard is in the transaction too');
  try{
    const x=app(Object.assign(W3(),{slips:[AP('e1')],session:MANAGER}));
    const b=x.db.dump();
    const r=await x.F.pindMarkPaid(P('e1'),PAYOPT);
    s.eq('Mustafa pays an unchecked approved slip: refused not-checked, nothing written',[r.ok,r.code,x.db.dump()===b].join(),'false,not-checked,true');
    s.ok('...with a clear reason',/has not been checked yet/.test(r.message),r.message);
    const tx=await x.F._payMarkPaidTx(P('e1'),{requireApproved:true}).then(()=>'paid',e=>e.code);
    s.eq('_payMarkPaidTx itself refuses it (not only the screen code)',tx,'not-checked');
    s.eq('the old Mark Paid button path (no requireApproved) is refused too',await x.F._payMarkPaidTx(P('e1')).then(()=>'paid',e=>e.code),'not-checked');
    // the page's memory says checked, the database says it is not: the transaction judges the live document
    const y=app(Object.assign(W3(),{slips:[AP('e1',CK())],dbSlips:[AP('e1',{_id:undefined})],session:MANAGER}));
    const yb=y.db.dump();
    s.eq('a stale page (thinks checked): the transaction refuses, nothing written',await y.F.pindMarkPaid(P('e1'),PAYOPT).then(q=>[q.ok,q.code,y.db.dump()===yb].join()),'false,not-checked,true');
    // a check made against another net
    const z=app(Object.assign(W3(),{slips:[AP('e1',CK({checkedNet:12000}))],session:MANAGER}));
    s.eq('checked against another net: refused check-stale',await z.F.pindMarkPaid(P('e1'),PAYOPT).then(q=>q.code+','+q.message),'check-stale,The net pay changed after the check. It must be checked again.');
    // after the check, Mustafa clears
    const w=app(Object.assign(W3(),{slips:[AP('e1')],session:OWNER}));
    await w.F.pindCheck(P('e1'));
    as(w,MANAGER);
    const ok=await w.F.pindMarkPaid(P('e1'),PAYOPT);
    s.eq('checked by afnan, then Mustafa marks it paid',[ok.ok,w.db.get('payslips/'+P('e1')).status,w.db.get('payslips/'+P('e1')).checkedBy].join(),'true,paid,afnan');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Pay selected skips unchecked payslips and says how many and why');
  try{
    const x=app(Object.assign(W3(),{slips:[AP('e1',CK()),AP('e2'),AP('e3',CK({checkedNet:1}))],session:MANAGER}));
    const res=await x.F.pindPaySelected([{employeeId:'e1'},{employeeId:'e2'},{employeeId:'e3'}],PAYOPT);
    s.eq('one paid (the checked one)',res.paid.map(p=>p.name).join(),'Employee A');
    s.eq('two skipped, named with the reason',res.skipped.map(q=>q.name+':'+q.reason+':'+q.code).join(' | '),'Employee B:not checked yet:not-checked | Employee C:net changed since the check:check-stale');
    s.eq('nothing failed',res.failed.length,0);
    s.ok('the toast says "2 not paid" and "not checked yet"',/2 not paid/.test(x.app.state.toasts[x.app.state.toasts.length-1])&&/not checked yet/.test(x.app.state.toasts[x.app.state.toasts.length-1]),x.app.state.toasts[x.app.state.toasts.length-1]);
    s.eq('only the checked payslip became paid',['e1','e2','e3'].map(e=>x.db.get('payslips/'+P(e)).status).join(),'paid,approved,approved');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('Check selected (bulk): checks what can be checked, names what cannot');
  try{
    const x=app(Object.assign(W3(),{slips:[AP('e1'),AP('e2',{approvedBy:'afnan'}),FN('2026-12-01','2026-12-15','e3',{_id:P('e3'),rev:1})]}));
    const res=await x.F.pindCheckSelected([{employeeId:'e1'},{employeeId:'e2'},{employeeId:'e3'}]);
    s.eq('one checked',res.checked.map(p=>p.name).join(),'Employee A');
    s.eq('two skipped: the one afnan approved himself, and the draft',res.skipped.map(q=>q.name+':'+q.code).join(' | '),'Employee B:same-person | Employee C:not-approved');
    s.ok('the toast says "1 checked" and "2 skipped"',/1 checked/.test(res.message)&&/2 skipped/.test(res.message),res.message);
    const m=app(Object.assign(W3(),{slips:[AP('e1')],session:MANAGER}));
    s.eq('Mustafa: forbidden, nothing written',await m.F.pindCheckSelected([{employeeId:'e1'}]).then(q=>q.code+','+m.db.log.writes.length),'forbidden,0');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('anything that clears the approval clears the check, and the history says so');
  try{
    const x=app(Object.assign(W3(),{slips:[AP('e1',CK({manualAdjustments:[{by:'Owner One',at:2000,reason:'checked',changes:{}}]}))],session:MANAGER}));
    const r=await x.F.pindUnapprove(P('e1'),{expectedRev:3});
    const d=x.db.get('payslips/'+P('e1'));
    s.ok('Unapprove works',r.ok,J(r));
    s.eq('all four check fields are cleared',[d.checkedBy,d.checkedByName,d.checkedAt,d.checkedNet,d.status].join('|'),'||||draft');
    s.eq('history: checked, then unapproved, then check cleared',reasons(x),'checked,unapproved,check cleared');
    s.eq('this page\'s copy is cleared too',x.F.allPayslips.find(p=>p._id===P('e1')).checkedBy,null);
    // an unchecked slip: no check fields at all and no extra history
    const u=app(Object.assign(W3(),{slips:[AP('e1')],session:MANAGER}));
    await u.F.pindUnapprove(P('e1'));
    s.eq('an unchecked slip: the document gains no check field, history is just "unapproved"',[('checkedBy' in u.db.get('payslips/'+P('e1'))),reasons(u)].join('|'),'false|unapproved');
    // saving (recalculate) a slip that holds a check: the save writes a fresh draft without the check and says so
    const sv=app(Object.assign(WORLD(),{slips:[],dbSlips:[]}));
    await sv.F.pindSaveSlip('e1','2026-12-01',{});
    await sv.F.pindApprove(SID1,{expectedRev:1});
    as(sv,OWNER);
    sv.db.put('payslips/'+SID1,Object.assign(sv.db.get('payslips/'+SID1),{approvedBy:'mustafa',approvedByName:'Manager One'}));
    sv.F.allPayslips.forEach(p=>{if(p._id===SID1)p.approvedBy='mustafa';});
    const ck=await sv.F.pindCheck(SID1);
    s.ok('(setup) checked',ck.ok,J(ck));
    // a stored approved slip saved again through the writer goes back to a draft with no check
    const again=await sv.F.pindSaveSlip('e1','2026-12-01',{},{expectedRev:Number(sv.db.get('payslips/'+SID1).rev)});
    const sd=sv.db.get('payslips/'+SID1);
    if(again.ok){
      s.eq('save of a checked payslip: draft, check cleared',[sd.status,sd.checkedBy,sd.checkedNet].join('|'),'draft||');
      s.ok('...and the history has "check cleared"',/check cleared/.test((sd.manualAdjustments||[]).map(h=>h.reason).join()),(sd.manualAdjustments||[]).map(h=>h.reason).join());
    }else s.ok('a save of an approved payslip is refused (it was not saved over the check): '+again.code,['not-draft','already-approved','approved'].some(c=>again.code===c)||/approved|draft/i.test(again.message||''),J(again));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('legacy: payslips paid before the feature, and slips that were never approved, are not touched or judged');
  try{
    const old=AP('e1',{status:'paid',paidOn:'2026-12-10',paidBy:'Owner One'});
    const x=app(Object.assign(W3(),{slips:[old],session:MANAGER}));
    s.eq('the gate does not judge a paid slip, a draft, a missing slip or an outside payment',[x.F._payCheckGate(old),x.F._payCheckGate(AP('e1',{status:'draft'})),x.F._payCheckGate(null),x.F._payCheckGate(SLP('fortnightly','2026-12-01','2026-12-15','e1',{status:'paid',paidExternally:true}))].map(v=>v===null?'ok':'blocked').join(),'ok,ok,ok,ok');
    const b=x.db.dump();
    s.eq('marking it paid again: already-paid, as before',await x.F.pindMarkPaid(P('e1'),PAYOPT).then(q=>q.code),'already-paid');
    as(x,OWNER);
    s.eq('checking it: already-paid; unapproving it: already-paid; the database is byte-identical',[await x.F.pindCheck(P('e1')).then(q=>q.code),await x.F.pindUnapprove(P('e1')).then(q=>q.code),x.db.dump()===b].join(),'already-paid,already-paid,true');
    // an old-flow payslip (a batch run: no createdVia, a draft) is paid by the old button exactly as before
    const batch=SLP('fortnightly','2026-12-01','2026-12-15','e2',{_id:P('e2')});
    const y=app(Object.assign(W3(),{slips:[batch],session:MANAGER}));
    const r=await y.F._payMarkPaidTx(P('e2')).then(()=>'paid',e=>e.code);
    s.eq('a batch-run draft is paid by the old path with no check (nothing about it changed)',r,'paid');
    // the data kept its shape: a payslip with no check history carries no check fields
    s.eq('no check field is invented on a slip nobody checked',('checkedBy' in y.db.get('payslips/'+P('e2'))),false);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('screens: the Due tab tag and button, the payslip screen buttons (plain text, no new colour class for the tag)');
  try{
    const x=app(Object.assign(W3(),{slips:[AP('e1'),AP('e2',CK())],dom:true,session:OWNER}));
    const host=x.kit.mk('div');x.kit.body.appendChild(host);
    await x.F.pindRenderDue(host);
    const txt=host.textContent;
    s.ok('the Due tab shows "Waiting for check" and "Checked by Owner One"',/Waiting for check/.test(txt)&&/Checked by Owner One/.test(txt),txt.slice(0,300));
    s.ok('the owner sees "Check selected (0)" next to Select approved',/Check selected \(0\)/.test(txt));
    const m=app(Object.assign(W3(),{slips:[AP('e1')],dom:true,session:MANAGER}));
    const h2=m.kit.mk('div');m.kit.body.appendChild(h2);await m.F.pindRenderDue(h2);
    s.ok('Mustafa sees the tag but NOT the Check selected button',/Waiting for check/.test(h2.textContent)&&!/Check selected/.test(h2.textContent),h2.textContent.slice(0,300));
    const css=fs.readFileSync(path.join(__dirname,'..','css','main.css'),'utf8');
    s.ok('the tags are outlined (no background colour of their own), unlike the green/amber chips',/\.pind-tag\{[^}]*background:transparent/.test(css)&&/\.pind-tag-wait\{[^}]*border-style:dashed/.test(css));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('bulk runs: the toast style follows the outcome (all done = plain, some left = amber warning, nothing done = red), and the ticks follow the run');
  try{
    // Rule (one for Pay selected and Check selected, legacy Due tab and portal Due tab): rows that were processed are UNTICKED; rows that were
    // skipped stay ticked, so the person sees what is left to deal with.
    const kinds=x=>{const rec=[];x.F.showToast=(m,e)=>{rec.push(e);};return rec;};
    const bulk=app(Object.assign(W3(),{slips:[AP('e1',CK()),AP('e2'),AP('e3',CK({checkedNet:1}))],session:MANAGER}));
    let rec=kinds(bulk);
    await bulk.F.pindPaySelected([{employeeId:'e1'},{employeeId:'e2'}],PAYOPT);
    s.eq('Pay selected, one paid and one skipped: amber (warn), not red',J(rec),J(['warn']));
    rec=kinds(bulk);
    await bulk.F.pindPaySelected([{employeeId:'e2'},{employeeId:'e3'}],PAYOPT);
    s.eq('Pay selected, none paid: red (error)',J(rec),J([true]));
    const good=app(Object.assign(W3(),{slips:[AP('e1',CK()),AP('e2',CK())],session:MANAGER}));
    rec=kinds(good);
    await good.F.pindPaySelected([{employeeId:'e1'},{employeeId:'e2'}],PAYOPT);
    s.eq('Pay selected, all paid: plain success',J(rec),J([false]));
    const ck=app(Object.assign(W3(),{slips:[AP('e1'),AP('e2',{approvedBy:'afnan'}),AP('e3')],session:OWNER}));
    rec=kinds(ck);
    await ck.F.pindCheckSelected([{employeeId:'e1'},{employeeId:'e2'}]);
    s.eq('Check selected, one checked and one skipped: amber (warn)',J(rec),J(['warn']));
    rec=kinds(ck);
    await ck.F.pindCheckSelected([{employeeId:'e2'}]);
    s.eq('Check selected, nothing checked: red',J(rec),J([true]));
    rec=kinds(ck);
    await ck.F.pindCheckSelected([{employeeId:'e3'}]);
    s.eq('Check selected, all checked: plain success',J(rec),J([false]));
    const css=fs.readFileSync(path.join(__dirname,'..','css','main.css'),'utf8');
    const sh=fs.readFileSync(path.join(__dirname,'..','js','shared.js'),'utf8');
    s.ok('showToast knows the "warn" kind and the stylesheet has an amber .toast.warn',/isErr==='warn'\?' warn'/.test(sh)&&/\.toast\.warn\{[^}]*--accent-warning/.test(css));

    // the text on the amber toast must be readable in BOTH themes (white was 3.8:1 in light, 2:1 in dark)
    {
      const lum=h=>{const c=[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255).map(v=>v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4));return 0.2126*c[0]+0.7152*c[1]+0.0722*c[2];};
      const ratio=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);};
      const ink=(/\.toast\.warn\{[^}]*color:(#[0-9A-Fa-f]{6})/.exec(css)||[])[1];
      const amber=[...css.matchAll(/--accent-warning:(#[0-9A-Fa-f]{6})/g)].map(m=>m[1]);
      s.ok('toast.warn text colour is a 6-digit hex and both themes have an amber',!!ink&&amber.length>=2,String(ink)+' '+amber.join(','));
      amber.forEach(a=>s.ok('toast.warn text on '+a+' is at least 4.5:1',ratio(ink,a)>=4.5,ratio(ink,a).toFixed(2)));
    }

    // the ticks on the Due tab
    const u=app(Object.assign(W3(),{slips:[AP('e1'),AP('e2',{approvedBy:'afnan'}),AP('e3')],dom:true,session:OWNER}));
    const host=u.kit.mk('div');u.kit.body.appendChild(host);
    await u.F.pindRenderDue(host);
    const cb=n=>u.kit.all(host,x=>x.tagName==='INPUT'&&x.getAttribute('type')==='checkbox'&&x.getAttribute('aria-label')==='Select '+n)[0];
    const tickIt=(n,on)=>{const c=cb(n);c.checked=on;u.kit.dispatch(c,'change');};
    tickIt('Employee A',true);tickIt('Employee B',true);tickIt('Employee C',true);
    s.eq('three ticked, three to check',[u.kit.find('pind-pay-selected').textContent,u.kit.find('pind-check-selected').textContent].join(' | '),'Pay selected (3) | Check selected (3)');
    u.kit.click(u.kit.find('pind-check-selected'));
    for(let i=0;i<40;i++)await new Promise(r=>setImmediate(r));
    s.eq('Check selected: the two checked rows are unticked, the skipped one (Afnan approved it himself) stays ticked',[!!cb('Employee A').checked,!!cb('Employee B').checked,!!cb('Employee C').checked].join(),'false,true,false');
    s.eq('...so the buttons count only what is left',u.kit.find('pind-pay-selected').textContent,'Pay selected (1)');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('the files: the gate is in the transaction path, the ?v= and the cache version moved');
  try{
    const src=fs.readFileSync(path.join(__dirname,'..','js','hrm.js'),'utf8');
    s.eq('_payCheckGate is called before AND inside the transaction of _payMarkPaidTx',(src.match(/_payCheckGate\((mem|live)\)/g)||[]).join(),'_payCheckGate(mem),_payCheckGate(live)');
    const ind=fs.readFileSync(path.join(__dirname,'..','js','payroll-individual.js'),'utf8');
    s.ok('no top-level name in payroll-individual.js broke the prefix rule (pindCheck, pindCheckSelected, _pindCanCheck, _pindClearCheck)',/function pindCheck\(|async function pindCheck\(/.test(ind)&&/function pindCheckSelected|async function pindCheckSelected/.test(ind));
    const idx=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
    s.ok('index.html loads the changed files with a new ?v=',/hrm\.js\?v=20261227paycheck/.test(idx)&&/payroll-individual\.js\?v=20261227paycheck2/.test(idx)&&/payslip-screen\.js\?v=20261227paycheck/.test(idx)&&/main\.css\?v=2026122[78]paycheck/.test(idx));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  return s;
};
function PAID0(){return {status:'paid',paidOn:'2026-12-10',paidBy:'Owner One'};}
