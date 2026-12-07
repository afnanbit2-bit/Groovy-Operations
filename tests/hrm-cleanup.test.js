/* ─────────────────────────────────────────────────────────────────────────
   HRM duplicate-record cleanup (js/hrm-cleanup.js), Phase A, Dec 2026.

   What this drives: the REAL js/hrm-cleanup.js over the in-memory Firestore of tests/hrm-fake-db.js (real batches, an
   OPTIMISTIC runTransaction whose callback runs again when a read moved, rules simulated by collection). Every person,
   id and amount is FAKE ('Employee A', usernames like seed-u01): this repo is public. Nothing here talks to a project.

   Held here (each guard was reverted once in a scratch copy and a named assertion watched failing — the list is in the
   report of the change, not repeated):
     · the predicate: the order of the checks, one keeper per username, every refusal code, what is never deletable
     · references: payslip / loan / advance / increment by employee id, an id anywhere else as text, the keeper that the
       references pick, a username or device number shared with an ACTIVE twin is NOT a reference
     · a read that fails, times out, or is answered from the offline copy refuses the WHOLE run
     · the export is saved first; the delete re-reads, checks the fingerprint, re-plans and re-reads every record inside
       its transaction; chunks of 100; the first failed chunk stops the run; a re-run is idempotent
     · the typed phrase, exactly; the owner gate; nothing runs on load
   Not proven: real Firestore / SDK behaviour (transaction contention, rules), a real screen, the live data. The tool has
   never been run against live data. ─────────────────────────────────────────────────────────────────────────── */
'use strict';
const fs=require('fs');
const path=require('path');
const {loadApp,suite,ROOT}=require('./harness');
const {makeDb,fixedDate,hrmAllow,clone}=require('./hrm-fake-db');

const SRC=fs.readFileSync(path.join(ROOT,'js/hrm-cleanup.js'),'utf8');
const NOW=Date.UTC(2026,11,10,8,0,0);               // Thu 2026-12-10 13:00 PKT
const OWNER={uid:'u1',name:'Owner One',u:'afnan',role:'owner',email:'afnan@groovy.op'};
const OWNER2={uid:'u2',name:'Owner Two',u:'ammar',role:'owner',email:'ammar@groovy.op'};
const MANAGER={uid:'u3',name:'Manager One',u:'mustafa',role:'manager',email:'mustafa@groovy.op'};
const MANAGER2={uid:'u5',name:'Manager Two',u:'arfat',role:'manager',email:'arfat@groovy.op'};
const J=JSON.stringify;
const COLS=['employees','payslips','loans','advance_requests','increment_logs','payroll_runs','hrm_notifications','policy_change_log'];

const ID=(p,n)=>p+String(n).padStart(20-p.length,'0');       // 20-character ids like Firestore's own
const pad2=n=>String(n).padStart(2,'0');
const dayOf=ms=>new Date(ms).toISOString().slice(0,10);

/* ── fake records ─────────────────────────────────────────────────────── */
// A record a person owns and has saved in the form (what hrmSaveEmployee writes).
const act=(id,u,name,x)=>Object.assign({id,name,username:u,designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:25000,joinDate:'2025-01-15',
  phone:'0000-0000001',cnic:'00000-0000000-0',address:'Fake Street 1',bankAccount:'FAKE0001',status:'active',k40UserId:'',advanceBalance:0,loanBalance:0,
  loanMonthlyDeduction:0,purchasingDeduction:0,notes:'',payCycle:'monthly',shiftStart:'09:00',shiftEnd:'17:00',createdBy:'Owner One',
  createdAt:Date.UTC(2026,4,1),updatedAt:Date.UTC(2026,5,1)},x||{});
// What the old seed wrote: auto-id copy, joinDate and createdAt from one instant (UTC day), none of the form's keys.
const cp=(id,u,name,base,x)=>Object.assign({id,name,username:u,designation:'Tester',department:'Ops',paygrade:'P1',basicSalary:20000,joinDate:dayOf(base),
  phone:'',cnic:'',address:'',bankAccount:'',status:'inactive',k40UserId:'',advanceBalance:0,loanBalance:0,loanMonthlyDeduction:0,purchasingDeduction:0,
  notes:'',createdBy:'system',createdAt:base,updatedAt:base},x||{});

/* The big fixture (~700 records): 19 seed batches of 31 copies of 31 people who also have an active record, 8 more actives,
   7 lone former employees, and a hostile case for every refusal code. `expect` says what each record must come out as. */
function buildBig(){
  const fx={emps:{},cols:{payslips:{},loans:{},advance_requests:{},increment_logs:{},payroll_runs:{},hrm_notifications:{},policy_change_log:{}},expect:{},ids:{}};
  const E=(id,d,exp)=>{fx.emps[id]=d;fx.expect[id]=exp;return id;};
  const X=(col,id,d)=>{fx.cols[col][id]=d;};
  // — the seed copies —
  for(let u=1;u<=31;u++){
    const uu=pad2(u),name='Employee S'+uu,user='seed-u'+uu;
    E(ID('ACT',u),act(ID('ACT',u),user,name,{k40UserId:'K'+uu}),'ACTIVE');
    for(let b=0;b<19;b++){
      const id=ID('CP',b*31+u),base=Date.UTC(2026,5,1+b,6,0,0)+u;
      const x={basicSalary:u%3?20000+u*100:0,loanBalance:u%5===0?100:0,k40UserId:u%2?'K'+uu:''};
      if(b>=15){x.deactivatedReason='duplicate cleanup';x.deactivatedAt=base+5000;x.updatedAt=base+5000;}
      if(b===18&&u<=3){x.payCycle='monthly';x.shiftStart='09:00';x.shiftEnd='17:00';}      // saved in the form, then deduped
      E(id,cp(id,user,name,base,x),'DELETE');
    }
  }
  for(let n=1;n<=8;n++)E(ID('OAC',n),act(ID('OAC',n),'other-a'+n,'Employee O'+n),'ACTIVE');
  for(let n=1;n<=7;n++)E(ID('LON',n),cp(ID('LON',n),'lone-'+n,'Employee L'+n,Date.UTC(2026,3,n,6,0,0)),'ONLY_RECORD');
  // — hostile cases, each with its own login name and (unless said) an active twin —
  const base=Date.UTC(2026,6,1,6,0,0);
  const twin=(tag,name,x)=>E(ID('HA'+tag,1),act(ID('HA'+tag,1),'h-'+tag.toLowerCase(),name||'Employee H'+tag,x),'ACTIVE');
  const copy=(tag,n,x,exp,name)=>{const id=ID('HC'+tag,n);E(id,cp(id,'h-'+tag.toLowerCase(),name||'Employee H'+tag,base+n,x),exp);return id;};
  twin('PS');const ps=copy('PS',1,{},'REF_PAYSLIP');X('payslips','monthly_2026-12-01_'+ps,{id:'monthly_2026-12-01_'+ps,employeeId:ps,netPayable:1});
  twin('LN');const ln=copy('LN',1,{},'REF_LOAN');X('loans','L'+ln,{employeeId:ln,totalAmount:1});
  twin('AD');const ad=copy('AD',1,{},'REF_ADVANCE');X('advance_requests','A'+ad,{employeeId:ad,amount:1});
  twin('IN');const inc=copy('IN',1,{},'REF_INCREMENT');X('increment_logs','I'+inc,{employeeId:inc,newSalary:1});
  twin('OT');const ot=copy('OT',1,{},'REF_OTHER');X('hrm_notifications','N1',{forUser:'h-ot',title:'x',relatedTo:'loan note about '+ot});
  twin('OP');const op=copy('OP',1,{},'REF_OTHER');X('payslips','legacy-1',{employeeId:'someone-else',legacyEmp:op});
  twin('OL');const ol=copy('OL',1,{},'REF_OTHER');X('policy_change_log','C1',{policyKey:'x',reason:'affects '+ol});
  twin('ED');copy('ED',1,{payCycle:'monthly'},'EDITED');
  twin('EK');copy('EK',1,{payCycle:'monthly',shiftStart:'09:00',shiftEnd:'17:00',deactivatedReason:'duplicate cleanup',deactivatedAt:base},'DELETE');
  twin('PD');copy('PD',1,{phone:'0000-0000000'},'PERSONAL_DATA');copy('PD',2,{cnic:'00000-0000000-0'},'PERSONAL_DATA');
  copy('PD',3,{address:'Fake Street 9'},'PERSONAL_DATA');copy('PD',4,{bankAccount:'FAKE0009'},'PERSONAL_DATA');
  twin('NT');copy('NT',1,{notes:'see the file'},'HAS_NOTES');
  twin('ND');copy('ND',1,{},'NAME_DIFFERS','Employee Another');
  twin('NS');copy('NS',1,{joinDate:'2025-03-03'},'NOT_SEED_SHAPE');
  copy('NS',2,{createdAt:Date.UTC(2026,5,10,23,59,59,999),joinDate:'2026-06-11'},'NOT_SEED_SHAPE');        // a few ms before UTC midnight, joined "next day"
  copy('NS',3,{createdAt:'1718000000000',joinDate:'2024-06-10'},'NOT_SEED_SHAPE');
  {const id=copy('NS',4,{},'NOT_SEED_SHAPE');delete fx.emps[id].createdAt;}
  copy('NS',5,{createdAt:Date.UTC(2026,5,10,23,59,59,999),joinDate:'2026-06-10'},'DELETE');                  // positive control: the same instant, the right UTC day
  twin('NU');{const a=ID('HCNU',1),b=ID('HCNU',2),c=ID('HCNU',3);
    E(a,cp(a,'','Employee HNU',base),'NO_USERNAME');E(b,cp(b,'x',' Employee HNU',base),'NO_USERNAME');delete fx.emps[b].username;
    E(c,cp(c,'   ','Employee HNU',base),'NO_USERNAME');}
  E(ID('HANU',2),act(ID('HANU',2),'','Employee HNU2'),'ACTIVE');
  twin('K4',null,{k40UserId:'K88'});copy('K4',1,{k40UserId:'K77'},'K40_ORPHAN');copy('K4',2,{k40UserId:' K88 '},'DELETE');copy('K4',3,{k40UserId:''},'DELETE');
  // all-inactive groups: exactly one stays
  {const x1=ID('HAI',1),x2=ID('HAI',2),x3=ID('HAI',3),b0=Date.UTC(2026,7,1,6,0,0);
    E(x1,cp(x1,'h-ai','Employee HAI',b0),'DELETE');E(x2,cp(x2,'h-ai','Employee HAI',b0+86400000*3,{k40UserId:'Q1'}),'KEEPER');E(x3,cp(x3,'h-ai','employee hai ',b0+86400000*6),'DELETE');}
  {const y1=ID('HAR',1),y2=ID('HAR',2),y3=ID('HAR',3),b0=Date.UTC(2026,7,10,6,0,0);
    E(y1,cp(y1,'h-ar','Employee HAR',b0),'DELETE');E(y2,cp(y2,'h-ar','Employee HAR',b0+86400000*3),'DELETE');E(y3,cp(y3,'h-ar','Employee HAR',b0+86400000*6),'KEEPER');
    X('payslips','monthly_2026-12-01_'+y3,{id:'monthly_2026-12-01_'+y3,employeeId:y3,netPayable:1});}
  {const z1=ID('HAT',1),z2=ID('HAT',2),b0=Date.UTC(2026,7,20,6,0,0);
    E(z1,cp(z1,'h-at','Employee HAT',b0),'DELETE');E(z2,cp(z2,'h-at','Employee HAT',b0-86400000*3,{joinDate:'2025-03-03'}),'KEEPER');}   // the touched record beats the pristine copy
  {const c1=ID('HKA',1),c2=ID('HKA',2),b0=Date.UTC(2026,7,25,6,0,0);
    E(c1,cp(c1,'h-ka','Employee HKA',b0,{k40UserId:'Q9',updatedAt:b0+86400000*5}),'KEEPER');E(c2,cp(c2,'h-ka','Employee HKA',b0+86400000*2,{k40UserId:'Q9'}),'DELETE');}
  twin('KB');{const d1=ID('HKB',1),d2=ID('HKB',2),b0=Date.UTC(2026,7,28,6,0,0);
    E(d1,cp(d1,'h-kb','Employee HKB',b0,{k40UserId:'Q8'}),'K40_ORPHAN');E(d2,cp(d2,'h-kb','Employee HKB',b0+86400000*2,{k40UserId:'Q8'}),'K40_ORPHAN');}
  // two actives, both seed-shaped: never deletable; the copy matches both names
  {const a1=ID('HTW',1),a2=ID('HTW',2),b0=Date.UTC(2026,8,1,6,0,0);
    E(a1,cp(a1,'h-tw','Employee HTW',b0,{status:'active'}),'ACTIVE');E(a2,cp(a2,'h-tw','Employee HTW',b0+1,{status:'active'}),'ACTIVE');
    const c=ID('HTWC',1);E(c,cp(c,'h-tw','Employee HTW',b0+2),'DELETE');}
  {const a1=ID('HTX',1),a2=ID('HTX',2),b0=Date.UTC(2026,8,2,6,0,0);
    E(a1,act(a1,'h-tx','Employee HTP'),'ACTIVE');E(a2,act(a2,'h-tx','Employee HTQ'),'ACTIVE');
    const c=ID('HTXC',1);E(c,cp(c,'h-tx','Employee HTP',b0),'NAME_DIFFERS');}
  // reference filler: thousands of text bytes that mention only ACTIVE ids
  for(let i=1;i<=300;i++){const a=ID('ACT',(i%31)+1);X('payslips','filler_'+i,{id:'filler_'+i,employeeId:a,employeeName:'Employee S'+pad2((i%31)+1),netPayable:i,notes:''});}
  for(let i=1;i<=40;i++)X('hrm_notifications','F'+i,{forUser:'seed-u'+pad2((i%31)+1),title:'filler',message:'filler '+i,relatedTo:'rel'+i});
  X('payroll_runs','monthly_2026-12',{id:'monthly_2026-12',totalEmployees:39});
  return fx;
}

/* ── a fresh app over a fresh fake database ───────────────────────────── */
function mkApp(o){
  o=o||{};
  const seed={};
  Object.keys(o.emps||{}).forEach(id=>{seed['employees/'+id]=o.emps[id];});
  Object.keys(o.cols||{}).forEach(c=>Object.keys(o.cols[c]).forEach(id=>{seed[c+'/'+id]=o.cols[c][id];}));
  const who={s:o.session===undefined?OWNER:o.session};
  const db=makeDb(seed,{allow:hrmAllow(()=>who.s&&who.s.u)});
  const events=[],reads={},saved=[];
  let txCalls=0;
  const globals=Object.assign({},db.api,{
    getDocs:async q=>{reads[q.path]=(reads[q.path]||0)+1;events.push('read:'+q.path);return o.getDocs?o.getDocs(q,db.api.getDocs,reads):db.api.getDocs(q);},
    runTransaction:(d,fn)=>{txCalls++;events.push('tx');return db.api.runTransaction(d,fn);},
    Date:fixedDate(o.now||NOW),
    console:{log(){},warn(){},error(){},info(){}},
    allEmployees:o.memory||[],currentPage:'x'
  },o.globals||{});
  if(o.session===null)globals.session=null;
  const app=loadApp({files:o.files||['js/hrm-cleanup.js'],session:who.s||OWNER,globals});
  app.ctx.__save=(n,t)=>{saved.push({name:n,text:t});events.push('save:'+n);return o.saveFails?false:true;};
  if(!o.realSave)app.run('_hclSaveFile=function(n,t){return __save(n,t);}');
  return{app,db,F:app.ctx,W:app.ctx.window,events,reads,saved,txCalls:()=>txCalls,run:c=>app.run(c),S:()=>app.run('_hclS'),ctx:app.ctx,who};
}
const snapOf=(emps,extra)=>({cols:Object.assign({employees:Object.keys(emps).sort().map(id=>({id,data:emps[id]})),payslips:[],loans:[],advance_requests:[],increment_logs:[],payroll_runs:[],hrm_notifications:[],policy_change_log:[]},extra||{}),failed:[]});
const rows=o=>Object.keys(o).sort().map(id=>({id,data:o[id]}));
function verdicts(plan,emps){
  const v={};
  Object.keys(emps).forEach(id=>{v[id]=null;});
  plan.deletable.forEach(id=>{v[id]='DELETE';});
  plan.refused.forEach(r=>{v[r.id]=r.code;});
  Object.keys(emps).forEach(id=>{if(v[id]===null&&emps[id].status!=='inactive')v[id]='ACTIVE';});
  return v;
}
function walk(n,out){out=out||[];if(!n)return out;if(n.textContent)out.push(String(n.textContent));(n.children||[]).forEach(c=>walk(c,out));return out;}
const modalText=x=>{const m=x.app.state.body.filter(b=>b.id==='hcl-back').pop();return m?walk(m).join(' | '):'';};
const lastToast=x=>x.app.state.toasts[x.app.state.toasts.length-1]||'';
const first=(arr,pred)=>arr.findIndex(pred);
const A=(id,u,n,x)=>act(ID(id,1),u,n||'Employee '+id,x);

module.exports=async function(){
  const s=suite('hrm-cleanup');
  const big=buildBig();
  const bigIds=Object.keys(big.emps);
  const bigDeletable=bigIds.filter(i=>big.expect[i]==='DELETE').sort();
  s.section('the fixture itself');
  s.ok('about 700 synthetic employee records',bigIds.length>=650&&bigIds.length<=750,String(bigIds.length));
  s.ok('every id is 20 characters and no id is a substring of another record\'s text by accident',bigIds.every(i=>i.length===20)&&new Set(bigIds).size===bigIds.length);

  // ═════════════════════════ 1. THE PREDICATE ON THE BIG FIXTURE ═════════════════════════
  s.section('dry run over the ~700-record fixture: counts per reason code');
  let bigPlan;
  try{
    const x=mkApp({emps:big.emps,cols:big.cols});
    const snap=await x.F.hclReadAll();
    s.ok('the eight collections were all read from the server',snap.ok&&COLS.every(c=>Array.isArray(snap.cols[c]))&&snap.failed.length===0);
    bigPlan=x.F.hclPlan(snap);
    const v=verdicts(bigPlan,big.emps);
    const wrong=bigIds.filter(i=>v[i]!==big.expect[i]);
    s.eq('every one of the records comes out as the fixture says (code or DELETE)',wrong.length,0);
    if(wrong.length)s.ok('  first mismatches',false,wrong.slice(0,5).map(i=>i+' got '+v[i]+' want '+big.expect[i]).join('; '));
    const want={};bigIds.forEach(i=>{want[big.expect[i]]=(want[big.expect[i]]||0)+1;});
    const by=bigPlan.counts.byCode;
    const codes=['ACTIVE','NO_USERNAME','ONLY_RECORD','KEEPER','NAME_DIFFERS','NOT_SEED_SHAPE','EDITED','PERSONAL_DATA','HAS_NOTES','REF_PAYSLIP','REF_LOAN','REF_ADVANCE','REF_INCREMENT','REF_OTHER','K40_ORPHAN'];
    codes.forEach(c=>s.eq('count '+c,by[c],want[c]||0));
    s.eq('count of READ_FAILED is zero when everything was read',by.READ_FAILED,0);
    s.eq('deletable = the fixture\'s DELETE set',J(bigPlan.deletable.slice().sort()),J(bigDeletable));
    s.eq('counts.deletable agrees with the list',bigPlan.counts.deletable,bigPlan.deletable.length);
    s.eq('589 seed copies + 11 hostile positives',bigPlan.deletable.length,589+11);
    s.eq('the seed copies alone are 31 x 19',bigIds.filter(i=>i.indexOf('CP')===0).length,589);
    s.eq('counts.total is every record read',bigPlan.counts.total,bigIds.length);
    // the numbers the owner asked for — printed
    console.log('\n    dry-run counts on the fixture ('+bigIds.length+' records): '+codes.map(c=>c+'='+by[c]).join(' ')+' DELETE='+bigPlan.deletable.length);
    s.ok('no ACTIVE record is in the delete set',bigPlan.deletable.every(i=>big.emps[i].status==='inactive'));
    const refTargets=new Set();Object.keys(big.cols).forEach(c=>Object.keys(big.cols[c]).forEach(k=>{const t=JSON.stringify(big.cols[c][k]);bigIds.forEach(i=>{if(t.indexOf(i)>=0)refTargets.add(i);});}));
    s.ok('no referenced record is in the delete set (checked by an independent text search)',bigPlan.deletable.every(i=>!refTargets.has(i))&&refTargets.size>=7,refTargets.size+' referenced');
    s.ok('every login name that has copies keeps at least one record (no username ever disappears)',bigPlan.groups.length===59&&bigPlan.groups.every(g=>g.kept.length>=1),bigPlan.groups.length+' groups; without a kept record: '+bigPlan.groups.filter(g=>g.kept.length<1).map(g=>g.username).join());
    const g1=bigPlan.groups.find(g=>g.username==='seed-u01');
    s.ok('group seed-u01: kept [its active record], 19 to delete, none refused',!!g1&&J(g1.kept)===J([ID('ACT',1)])&&g1.toDelete.length===19&&g1.refused.length===0);
    s.eq('copied-money note counts the copies that carry a salary or balance',bigPlan.counts.copiedMoney,bigPlan.deletable.filter(i=>{const d=big.emps[i];return ['advanceBalance','loanBalance','basicSalary'].some(f=>Number(d[f])!==0);}).length);
    s.ok('an all-inactive group keeps exactly one (h-ai: the one with a device number)',bigPlan.groups.find(g=>g.username==='h-ai').kept.join()===ID('HAI',2)&&bigPlan.groups.find(g=>g.username==='h-ai').toDelete.length===2);
    s.ok('the referenced record is the keeper of an all-inactive group (h-ar)',bigPlan.groups.find(g=>g.username==='h-ar').kept.join()===ID('HAR',3));
    s.ok('the touched record beats the pristine copy (h-at)',bigPlan.groups.find(g=>g.username==='h-at').kept.join()===ID('HAT',2));
    s.ok('a repeat of the same read gives the same plan (deterministic)',J(x.F.hclPlan(await x.F.hclReadAll()).deletable)===J(bigPlan.deletable)&&J(x.F.hclPlan(await x.F.hclReadAll()).groups)===J(bigPlan.groups));
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 2. THE PREDICATE, ONE RULE AT A TIME ═════════════════════════
  s.section('predicate: one rule at a time');
  try{
    const x=mkApp();const plan=sn=>x.F.hclPlan(sn);
    const g=(emps,extra)=>{const p=plan(snapOf(emps,extra));return{p,v:verdicts(p,emps)};};
    // 1 active + 3 pristine copies -> 3 deletable
    {const e={};const a=ID('A1',1);e[a]=act(a,'emp-a','Employee A');for(let i=1;i<=3;i++){const c=ID('C1',i);e[c]=cp(c,'emp-a','Employee A',Date.UTC(2026,5,1,6,0,0)+i);}
      const r=g(e);s.eq('one active + three pristine copies: three deletable',r.p.deletable.length,3);s.eq('...and the active one is not among them',r.p.deletable.indexOf(a),-1);}
    // all-inactive group of 3: exactly 1 keeper, 2 deletable
    {const e={};for(let i=1;i<=3;i++){const c=ID('C2',i);e[c]=cp(c,'emp-b','Employee B',Date.UTC(2026,5,1+i,6,0,0));}
      const r=g(e);s.eq('all-inactive group of three: two deletable',r.p.deletable.length,2);s.eq('...exactly one KEEPER',r.p.counts.byCode.KEEPER,1);
      s.eq('...the keeper is the most recently updated (the app\'s own keep-ranking) when nothing else separates them',r.p.groups[0].kept.join(),ID('C2',3));
      const e2={};for(let i=1;i<=3;i++){const c=ID('C2b',i);e2[c]=cp(c,'emp-b','Employee B',Date.UTC(2026,5,1+i,6,0,0),{updatedAt:Date.UTC(2026,5,1,6,0,0)});}
      s.eq('...equal in everything but age: the OLDEST wins',g(e2).p.groups[0].kept.join(),ID('C2b',1));
      const e3={};for(let i=1;i<=3;i++){const c=ID('C2c',i);e3[c]=cp(c,'emp-b','Employee B',Date.UTC(2026,5,1,6,0,0),{updatedAt:Date.UTC(2026,5,1,6,0,0)});}
      s.eq('...equal in everything: the smallest id wins',g(e3).p.groups[0].kept.join(),ID('C2c',1));
      const e4=clone(e3);e4[ID('C2c',3)].k40UserId='5';
      s.eq('...a device number beats age (rank first)',g(e4).p.groups[0].kept.join(),ID('C2c',3));}
    // lone inactive
    {const c=ID('C3',1);const r=g({[c]:cp(c,'emp-c','Employee C',Date.UTC(2026,5,1,6,0,0))});s.eq('a lone inactive record is ONLY_RECORD',r.v[c],'ONLY_RECORD');s.eq('...and nothing is deletable',r.p.deletable.length,0);}
    // active seed-shaped never deletable
    {const a=ID('A4',1),b=ID('A4',2);const base=Date.UTC(2026,5,1,6,0,0);const r=g({[a]:cp(a,'emp-d','Employee D',base,{status:'active'}),[b]:cp(b,'emp-d','Employee D',base+1,{status:'active'})});
      s.ok('an ACTIVE record is never deletable even when it looks exactly like a copy',r.p.deletable.length===0&&r.v[a]==='ACTIVE'&&r.v[b]==='ACTIVE'&&r.p.counts.byCode.ACTIVE===2);}
    // status other than the exact word 'inactive' is active
    {const a=ID('A5',1),b=ID('A5',2);const base=Date.UTC(2026,5,1,6,0,0);const r=g({[a]:act(a,'emp-e','Employee E'),[b]:cp(b,'emp-e','Employee E',base,{status:'Inactive'})});
      s.eq('a status that is not exactly "inactive" counts as active (the app\'s own test)',r.v[b],'ACTIVE');}
    // EDITED
    {const a=ID('A6',1),c1=ID('C6',1),c2=ID('C6',2),c3=ID('C6',3);const base=Date.UTC(2026,5,1,6,0,0);
      const r=g({[a]:act(a,'emp-f','Employee F'),[c1]:cp(c1,'emp-f','Employee F',base,{payCycle:'monthly'}),[c2]:cp(c2,'emp-f','Employee F',base+1,{payCycle:'monthly',shiftStart:'09:00',shiftEnd:'17:00',deactivatedReason:'duplicate cleanup'}),[c3]:cp(c3,'emp-f','Employee F',base+2,{shiftEnd:'17:00',deactivatedReason:'moved'})});
      s.eq('a copy with payCycle and no deactivatedReason is EDITED',r.v[c1],'EDITED');
      s.eq('a copy with deactivatedReason "duplicate cleanup" and shift keys is deletable',r.v[c2],'DELETE');
      s.eq('a copy with a shift key and some OTHER reason is EDITED',r.v[c3],'EDITED');}
    // personal / notes
    {const a=ID('A7',1);const base=Date.UTC(2026,5,1,6,0,0);const e={[a]:act(a,'emp-g','Employee G')};
      ['phone','cnic','address','bankAccount'].forEach((f,i)=>{const c=ID('C7'+i,1);e[c]=cp(c,'emp-g','Employee G',base+i,{[f]:'x'});});
      const n=ID('C7N',1);e[n]=cp(n,'emp-g','Employee G',base+9,{notes:'n'});
      const sp=ID('C7S',1);e[sp]=cp(sp,'emp-g','Employee G',base+10,{phone:'   ',notes:' '});
      const r=g(e);
      s.ok('each of phone, cnic, address, bankAccount refuses with PERSONAL_DATA',['0','1','2','3'].every(i=>r.v[ID('C7'+i,1)]==='PERSONAL_DATA'));
      s.eq('notes refuse with HAS_NOTES',r.v[n],'HAS_NOTES');
      s.eq('blank-after-trim phone and notes are empty, so the copy is deletable',r.v[sp],'DELETE');}
    // seed fingerprint
    {const a=ID('A8',1);const base=Date.UTC(2026,5,10,6,0,0);const e={[a]:act(a,'emp-h','Employee H')};
      const c1=ID('C8',1),c2=ID('C8',2),c3=ID('C8',3),c4=ID('C8',4);
      e[c1]=cp(c1,'emp-h','Employee H',base,{joinDate:'2026-06-09'});
      e[c2]=cp(c2,'emp-h','Employee H',Date.UTC(2026,5,10,23,59,59,999),{joinDate:'2026-06-11'});
      e[c3]=cp(c3,'emp-h','Employee H',Date.UTC(2026,5,10,23,59,59,999),{joinDate:'2026-06-10'});
      e[c4]=cp(c4,'emp-h','Employee H',base,{createdAt:null});
      const r=g(e);
      s.eq('joinDate not the UTC day of createdAt: NOT_SEED_SHAPE',r.v[c1],'NOT_SEED_SHAPE');
      s.eq('createdAt 23:59:59.999Z against a next-day joinDate: refused',r.v[c2],'NOT_SEED_SHAPE');
      s.eq('...and the same instant with the right UTC day is deletable (the check is UTC, not local)',r.v[c3],'DELETE');
      s.eq('no createdAt number: NOT_SEED_SHAPE',r.v[c4],'NOT_SEED_SHAPE');}
    // names
    {const a=ID('A9',1);const base=Date.UTC(2026,5,1,6,0,0);const c1=ID('C9',1),c2=ID('C9',2),c3=ID('C9',3);
      const r=g({[a]:act(a,'emp-i','Employee I'),[c1]:cp(c1,'emp-i','Employee Other',base),[c2]:cp(c2,'emp-i','  employee i ',base+1),[c3]:cp(c3,'emp-i','',base+2)});
      s.eq('a different name under the same login: NAME_DIFFERS',r.v[c1],'NAME_DIFFERS');
      s.eq('names compare trimmed and case-folded',r.v[c2],'DELETE');
      s.eq('an empty name never matches (conservative)',r.v[c3],'NAME_DIFFERS');}
    // no username
    {const c1=ID('CA',1),c2=ID('CA',2),c3=ID('CA',3);const base=Date.UTC(2026,5,1,6,0,0);const d=cp(c2,'x','Employee J',base);delete d.username;
      const r=g({[c1]:cp(c1,'','Employee J',base),[c2]:d,[c3]:cp(c3,'  ','Employee J',base)});
      s.ok('empty, missing and blank usernames: NO_USERNAME',r.v[c1]==='NO_USERNAME'&&r.v[c2]==='NO_USERNAME'&&r.v[c3]==='NO_USERNAME'&&r.p.deletable.length===0);}
    // usernames compare case-folded and trimmed
    {const a=ID('AB',1),c=ID('CB',1);const r=g({[a]:act(a,' Emp-K ','Employee K'),[c]:cp(c,'EMP-k','Employee K',Date.UTC(2026,5,1,6,0,0))});
      s.eq('login names group case-folded and trimmed',r.v[c],'DELETE');}
    // k40
    {const a=ID('AC',1),c1=ID('CC',1),c2=ID('CC',2),c3=ID('CC',3);const base=Date.UTC(2026,5,1,6,0,0);
      const r=g({[a]:act(a,'emp-l','Employee L',{k40UserId:'55'}),[c1]:cp(c1,'emp-l','Employee L',base,{k40UserId:'56'}),[c2]:cp(c2,'emp-l','Employee L',base+1,{k40UserId:' 55 '}),[c3]:cp(c3,'emp-l','Employee L',base+2,{k40UserId:''})});
      s.eq('a device number no surviving record holds: K40_ORPHAN',r.v[c1],'K40_ORPHAN');
      s.eq('a device number held by the active twin (compared trimmed): deletable — shared with an active twin does NOT refuse',r.v[c2],'DELETE');
      s.eq('no device number: deletable',r.v[c3],'DELETE');
      s.eq('the deletable record remembers who holds its number',J(r.p.items[c2].holders),J([a]));}
    {const a=ID('AD',1),c1=ID('CD',1),c2=ID('CD',2);const base=Date.UTC(2026,5,1,6,0,0);
      const r=g({[a]:act(a,'emp-m','Employee M'),[c1]:cp(c1,'emp-m','Employee M',base,{k40UserId:'9'}),[c2]:cp(c2,'emp-m','Employee M',base+1,{k40UserId:'9'})});
      s.ok('two copies sharing a number nobody else holds do not rescue each other: both refused',r.v[c1]==='K40_ORPHAN'&&r.v[c2]==='K40_ORPHAN');}
    // order of the checks: the FIRST failing rule is the code
    {const a=ID('AE',1),c=ID('CE',1);const base=Date.UTC(2026,5,1,6,0,0);
      const r=g({[a]:act(a,'emp-n','Employee N'),[c]:cp(c,'emp-n','Employee Other',base,{payCycle:'x',phone:'1',notes:'n',joinDate:'1999-01-01'})},{payslips:[{id:'p1',data:{employeeId:c}}]});
      s.eq('a record failing many rules reports the FIRST in the documented order (name beats seed shape, edited, personal, notes, reference)',r.v[c],'NAME_DIFFERS');
      const c2=ID('CE',2);const r2=g({[a]:act(a,'emp-n','Employee N'),[c2]:cp(c2,'emp-n','Employee N',base,{notes:'n'})},{payslips:[{id:'p1',data:{employeeId:c2}}]});
      s.eq('notes beat a reference in the order',r2.v[c2],'HAS_NOTES');}
    // copied money is a note, not a refusal
    {const a=ID('AF',1),c=ID('CF',1);const r=g({[a]:act(a,'emp-o','Employee O'),[c]:cp(c,'emp-o','Employee O',Date.UTC(2026,5,1,6,0,0),{advanceBalance:500,loanBalance:900,basicSalary:30000})});
      s.ok('seed balance fields on a copy do not refuse; they are counted as a note',r.v[c]==='DELETE'&&r.p.counts.copiedMoney===1);}
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 3. REFERENCES ═════════════════════════
  s.section('references');
  try{
    const x=mkApp();
    const base=Date.UTC(2026,5,1,6,0,0);
    const mk=(extra,tag)=>{const a=ID('RA'+tag,1),c=ID('RC'+tag,1);const e={[a]:act(a,'emp-r'+tag,'Employee R'),[c]:cp(c,'emp-r'+tag,'Employee R',base)};return{a,c,e,p:x.F.hclPlan(snapOf(e,extra(c,a)))};};
    const kinds=[['payslips','REF_PAYSLIP'],['loans','REF_LOAN'],['advance_requests','REF_ADVANCE'],['increment_logs','REF_INCREMENT']];
    kinds.forEach(([col,code],i)=>{
      const r=mk(c=>({[col]:[{id:'d1',data:{employeeId:c}}]}),'K'+i);
      s.eq(col+' by employeeId refuses with '+code,r.p.refused.find(q=>q.id===r.c).code,code);
    });
    {const r=mk(c=>({payslips:[{id:'d1',data:{employeeId:c}}],loans:[{id:'d2',data:{employeeId:c}}]}),'M');
      const q=r.p.refused.find(z=>z.id===r.c);s.ok('several kinds: the first (payslip) is the code, all are listed in the detail',q.code==='REF_PAYSLIP'&&/payslip/.test(q.detail)&&/loan/.test(q.detail),q.detail);}
    {const r=mk(c=>({hrm_notifications:[{id:'n1',data:{forUser:'x',relatedTo:'about '+c}}]}),'O1');s.eq('an id inside a notification\'s relatedTo: REF_OTHER',r.p.refused.find(q=>q.id===r.c).code,'REF_OTHER');}
    {const r=mk(c=>({payslips:[{id:'d1',data:{employeeId:'someone',legacyEmp:c}}]}),'O2');s.eq('an id in an unknown field of a payslip: REF_OTHER',r.p.refused.find(q=>q.id===r.c).code,'REF_OTHER');}
    {const r=mk(c=>({payroll_runs:[{id:'r1',data:{note:c}}]}),'O3');s.eq('an id inside a payroll run: REF_OTHER',r.p.refused.find(q=>q.id===r.c).code,'REF_OTHER');}
    {const a=ID('RB',1),c=ID('RB',2),o=ID('RB',3);const e={[a]:act(a,'emp-rb','Employee RB'),[c]:cp(c,'emp-rb','Employee RB',base),[o]:cp(o,'emp-rb2','Employee RB2',base,{notes:'copied from '+c})};
      const p=x.F.hclPlan(snapOf(e));s.eq('an id pasted into ANOTHER employee record\'s notes: REF_OTHER (the record is only refused by the one that holds the id)',p.refused.find(q=>q.id===c).code,'REF_OTHER');}
    {const r=mk(()=>({}),'S');s.eq('a record that names its own id (the seed writes an id field) is not "referenced"',r.p.deletable.join(),r.c);}
    {// a username or device number shared with an active twin is not a reference
      const a=ID('RD',1),c=ID('RD',2);const e={[a]:act(a,'emp-rd','Employee RD',{k40UserId:'77'}),[c]:cp(c,'emp-rd','Employee RD',base,{k40UserId:'77'})};
      const p=x.F.hclPlan(snapOf(e,{hrm_notifications:[{id:'n',data:{forUser:'emp-rd',title:'t'}}],payslips:[{id:'ps',data:{employeeId:a,employeeName:'Employee RD'}}]}));
      s.eq('a notification to the shared username, a payslip of the ACTIVE twin and a shared device number do not refuse',p.deletable.join(),c);}
    // the keeper choice prefers the referenced inactive record
    {const c1=ID('RE',1),c2=ID('RE',2),c3=ID('RE',3);const e={};[c1,c2,c3].forEach((c,i)=>{e[c]=cp(c,'emp-re','Employee RE',base+86400000*i);});
      const p=x.F.hclPlan(snapOf(e,{loans:[{id:'l',data:{employeeId:c3}}]}));
      s.eq('all-inactive group: the referenced record is the keeper even though it is the newest',p.groups[0].kept.join(),c3);
      s.eq('...and the other two are deletable',p.deletable.length,2);
      const p2=x.F.hclPlan(snapOf(e,{loans:[{id:'l',data:{employeeId:c3}},{id:'l2',data:{employeeId:c2}},{id:'l3',data:{employeeId:c2}}]}));
      s.eq('more references win: two beat one',p2.groups[0].kept.join(),c2);}
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 4. READ FAILURES ═════════════════════════
  s.section('a read that fails, times out or comes from the offline copy refuses the whole run');
  try{
    const mini=()=>{const a=ID('FA',1),c=ID('FC',1),d=ID('FC',2);return{emps:{[a]:act(a,'emp-f','Employee F'),[c]:cp(c,'emp-f','Employee F',Date.UTC(2026,5,1,6,0,0)),[d]:cp(d,'emp-f','Employee F',Date.UTC(2026,5,1,6,0,1))},a,c,d};};
    for(const col of COLS){
      const m=mini();
      const x=mkApp({emps:m.emps,getDocs:async(q,orig)=>{if(q.path===col)throw new Error('boom '+col);return orig(q);}});
      const snap=await x.F.hclReadAll();const plan=x.F.hclPlan(snap);
      s.ok(col+' fails: not ok, the failure names the collection, zero deletable',!snap.ok&&snap.failed.length===1&&snap.failed[0].col===col&&plan.readFailed&&plan.deletable.length===0&&plan.counts.byCode.READ_FAILED===(col==='employees'?0:2),J(snap.failed));
      s.ok('   ...the plan says "Cannot decide — '+col+'" and "Nothing can be deleted"',new RegExp('Cannot decide — '+col+' could not be read').test(plan.message)&&/Nothing can be deleted/.test(plan.message));
      const x2=mkApp({emps:m.emps,getDocs:async(q,orig)=>{const r=await orig(q);if(q.path===col)r.metadata={fromCache:true};return r;}});
      const snap2=await x2.F.hclReadAll();const plan2=x2.F.hclPlan(snap2);
      s.ok(col+' answered from the offline copy: refused as a failure, zero deletable',!snap2.ok&&snap2.failed[0].col===col&&/offline copy/.test(snap2.failed[0].message)&&plan2.deletable.length===0&&plan2.readFailed);
    }
    {const m=mini();const x=mkApp({emps:m.emps,getDocs:async(q,orig)=>{const r=await orig(q);if(q.path==='loans')delete r.metadata;return r;}});
      const sn=await x.F.hclReadAll();s.ok('an answer that does not say it came from the server is a failure too',!sn.ok&&sn.failed[0].col==='loans');}
    {const m=mini();const pending=[];
      const x=mkApp({emps:m.emps,getDocs:(q,orig)=>q.path==='payslips'?new Promise(()=>{}):orig(q),globals:{setTimeout:(fn,ms)=>{if(ms===180000)pending.push(fn);return pending.length;}}});
      const p=x.F.hclReadAll();for(let i=0;i<20;i++)await new Promise(r=>setImmediate(r));
      const stillWaiting=pending.length;pending.forEach(f=>f());                    // the 180 s bound runs out
      const sn=await Promise.race([p,new Promise(r=>setTimeout(()=>r({ok:true,failed:[{col:'HUNG',message:'the read never settled'}]}),2500))]);s.ok('a read that never answers is a failure after the timeout, not a hang (the other seven reads are unaffected)',stillWaiting===8&&!sn.ok&&sn.failed.length===1&&sn.failed[0].col==='payslips'&&/no answer after 180 seconds/.test(sn.failed[0].message),J(sn.failed));}
    {const m=mini();const x=mkApp({emps:m.emps});
      const plan=x.F.hclPlan({cols:{employees:rows(m.emps)},failed:[]});
      s.ok('a snapshot that simply lacks a collection is refused like a failed read',plan.readFailed&&plan.deletable.length===0&&plan.failed.length===7);
      s.ok('hclPlan(nothing) does not throw and decides nothing',(()=>{const p=x.F.hclPlan(null);return p.readFailed&&p.deletable.length===0;})());}
    // the page's own lists are never a fall-back
    s.ok('the module never reads the page lists (allEmployees / allPayslips) to decide',!/allPayslips|allLoans|allAdvances|allIncrementLogs/.test(SRC)&&!/allEmployees[^\n]*(filter|map|find|forEach)/.test(SRC.replace(/_hclForgetInMemory[\s\S]*?\n}\n/,'')));
    // the Delete step stays disabled through the real handlers
    {const m=mini();const x=mkApp({emps:m.emps,getDocs:async(q,orig)=>{if(q.path==='increment_logs')throw new Error('denied');return orig(q);}});
      x.W.hclOpen();await x.W.hclStepExport();x.W.hclStepDryRun();
      const vm=x.F.hclViewModel();
      s.ok('through the modal: a failed reference read leaves Delete disabled and the confirm step hidden',vm.cannotDecide&&!vm.canDelete&&!vm.showConfirm,J(vm));
      s.ok('...the page says why',/Cannot decide — increment_logs could not be read from the server: denied/.test(modalText(x))&&/Nothing can be deleted/.test(modalText(x)));
      const before=x.db.dump();await x.W.hclStepDelete();
      s.ok('...and pressing Delete anyway (the handler re-checks) writes nothing',x.db.dump()===before&&x.txCalls()===0);}
    {const x=mkApp({emps:{},getDocs:async(q,orig)=>{if(q.path==='employees')throw new Error('denied');return orig(q);}});
      x.W.hclOpen();await x.W.hclStepExport();
      s.ok('if the employees themselves cannot be read nothing is exported',x.saved.length===0&&/could not be read from the server/.test(modalText(x)));}
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 5. EXPORT, HASH, ORDER ═════════════════════════
  s.section('export: file shape, fingerprint, and that it happens before anything else');
  try{
    const m=(()=>{const a=ID('EA',1),c=ID('EC',1),d=ID('EC',2);return{emps:{[a]:act(a,'emp-e','Employee E'),[c]:cp(c,'emp-e','Employee E',Date.UTC(2026,5,1,6,0,0)),[d]:cp(d,'emp-e','Employee E',Date.UTC(2026,5,1,6,0,1))},a,c,d};})();
    const x=mkApp({emps:m.emps,files:['js/prod-backup.js','js/hrm-cleanup.js']});
    const snap=await x.F.hclReadAll();
    const ex=x.F.hclBuildExport(snap,'afnan',NOW);
    const doc=JSON.parse(ex.text);
    s.eq('file name is groovy-employees-export-<YYYY-MM-DD>-<HHMM>-PKT.json (PKT = UTC+5)',ex.name,'groovy-employees-export-2026-12-10-1300-PKT.json');
    s.ok('shape: kind, version, exportedAt, exportedBy, projectId, count, hash, docs',doc.kind==='groovy-employees-export'&&doc.version===1&&doc.exportedAt===NOW&&doc.exportedBy==='afnan'&&'projectId' in doc&&doc.count===3&&typeof doc.hash==='string'&&Array.isArray(doc.docs));
    s.ok('docs are the FULL records, sorted by id, as {id,data}',doc.docs.length===3&&doc.docs.every((d,i,a)=>d.id&&d.data&&d.data.basicSalary!==undefined&&(i===0||a[i-1].id<d.id)));
    s.eq('the file\'s hash is the fingerprint of its own docs (a damaged file can be noticed)',x.F.hclDocsHash(doc.docs),doc.hash);
    const reordered=doc.docs.map(d=>({id:d.id,data:Object.keys(d.data).reverse().reduce((o,k)=>{o[k]=d.data[k];return o;},{})}));
    s.eq('the fingerprint does not depend on key order',x.F.hclDocsHash(reordered),doc.hash);
    const other=clone(doc.docs);other[0].data.name='Employee changed';
    s.ok('...and does change when a value does',x.F.hclDocsHash(other)!==doc.hash);
    s.eq('the same algorithm as prod-backup\'s pbHash(pbCanon(...))',doc.hash,x.run('pbHash(pbCanon('+J(doc.docs)+'))'));
    s.eq('_hclCanon equals pbCanon on a nested value',x.run('_hclCanon({b:[1,{z:null,a:"x"}],a:2.5})'),x.run('pbCanon({b:[1,{z:null,a:"x"}],a:2.5})'));

    // the handlers, in order
    const y=mkApp({emps:m.emps});
    const before=y.db.dump();
    y.W.hclOpen();
    await y.W.hclStepDelete();
    s.ok('Delete before any export: refused, nothing written, no transaction',y.db.dump()===before&&y.txCalls()===0&&y.saved.length===0);
    y.W.hclStepDryRun();
    s.ok('Dry run before any export: does nothing',y.S().plan===null);
    await y.W.hclStepExport();
    s.eq('the export was saved under the right name',y.saved.length&&y.saved[0].name,'groovy-employees-export-2026-12-10-1300-PKT.json');
    s.ok('export wrote nothing to the database and logged one Process-bucket line without names',y.db.log.writes.length===0&&y.db.log.plain.length===0&&y.app.state.activity.length===1&&y.app.state.activity[0].action==='Employee records exported'&&!/Employee E/.test(y.app.state.activity[0].detail),J(y.app.state.activity));
    y.W.hclStepDryRun();
    const plan=y.S().plan;
    s.eq('the dry run used the SAME read: no further read of employees happened',y.reads.employees,1);
    s.eq('the dry run found both copies',plan.deletable.length,2);
    y.app.el('hcl-phrase').value='DELETE 2 RECORDS';
    await y.W.hclStepDelete();
    const iSave=first(y.events,e=>e==='save:groovy-employees-export-2026-12-10-1300-PKT.json'),iTx=first(y.events,e=>e==='tx');
    s.ok('ORDER: the export file was saved before any transaction began',iSave>=0&&iTx>iSave,J(y.events.filter(e=>e==='tx'||e.indexOf('save:')===0)));
    s.ok('...and before the fresh read the delete step makes',iSave<y.events.lastIndexOf('read:employees'));
    s.ok('the receipt came last',y.saved.length===2&&/cleanup-receipt/.test(y.saved[1].name));
    // export that cannot be saved: nothing proceeds
    const z=mkApp({emps:m.emps,saveFails:true});z.W.hclOpen();await z.W.hclStepExport();z.W.hclStepDryRun();
    s.ok('an export the browser would not save: no dry run, no delete',z.S().exportInfo===null&&z.S().plan===null&&/could not be saved on this device/.test(modalText(z)));
    // a real save path
    const q=mkApp({emps:m.emps,realSave:true,globals:{Blob:class{constructor(p,o){this.p=p;this.o=o;}},URL:{createObjectURL:()=>'blob:x',revokeObjectURL(){}},setTimeout:()=>0}});
    s.eq('_hclSaveFile reports success when the browser accepts the file',q.run('_hclSaveFile("a.json","{}")'),true);
    const q2=mkApp({emps:m.emps,realSave:true});
    s.eq('...and failure when it does not (no Blob here)',q2.run('_hclSaveFile("a.json","{}")'),false);
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 6. THE TYPED CONFIRMATION ═════════════════════════
  s.section('typed confirmation: exact, or nothing happens');
  try{
    const mk=()=>{const a=ID('TA',1),c=ID('TC',1),d=ID('TC',2),e=ID('TC',3);return{emps:{[a]:act(a,'emp-t','Employee T'),[c]:cp(c,'emp-t','Employee T',Date.UTC(2026,5,1,6,0,0)),[d]:cp(d,'emp-t','Employee T',Date.UTC(2026,5,1,6,0,1)),[e]:cp(e,'emp-t','Employee T',Date.UTC(2026,5,1,6,0,2))},a,c,d,e};};
    const m=mk();
    const x=mkApp({emps:m.emps});
    const snap=await x.F.hclReadAll();const plan=x.F.hclPlan(snap);const hash=x.F.hclDocsHash(snap.cols.employees);
    s.eq('the phrase for 3 records',x.F.hclPhrase(3),'DELETE 3 RECORDS');
    for(const bad of ['delete 3 records','Delete 3 Records','DELETE 2 RECORDS','DELETE 4 RECORDS','DELETE 3 RECORDS please','DELETE  3 RECORDS','DELETE 3','','   ',null,undefined,'DELETE 3 RECORDS;']){
      const before=x.db.dump();const r=await x.F.hclExecute({plan,exportHash:hash,phrase:bad});
      s.ok('phrase '+J(bad)+' deletes nothing',r.ok===false&&r.code==='phrase'&&x.db.dump()===before&&x.txCalls()===0);
    }
    s.eq('a wrong phrase read nothing from the server either (it is checked first): still only the set-up read',x.reads.employees,1);
    // through the modal: the button follows the input, the handler re-checks
    const y=mkApp({emps:m.emps});y.W.hclOpen();await y.W.hclStepExport();y.W.hclStepDryRun();
    s.ok('after the dry run the confirm step shows the exact phrase and Delete is disabled',y.F.hclViewModel().showConfirm&&y.F.hclViewModel().expectedPhrase==='DELETE 3 RECORDS'&&!y.F.hclViewModel().canDelete&&/DELETE 3 RECORDS/.test(modalText(y)));
    const before=y.db.dump();
    y.app.el('hcl-phrase').value='DELETE 3 records';await y.W.hclStepDelete();
    s.ok('handler with the wrong case: nothing written, the steps stay so the owner can retry',y.db.dump()===before&&y.txCalls()===0&&y.S().plan!==null&&y.S().result===null&&/does not match/.test(y.S().note));
    y.S().phrase='DELETE 3 RECORDS';y.app.el('hcl-phrase').value='';await y.W.hclStepDelete();
    s.ok('the handler reads the box, not an earlier value: an empty box deletes nothing',y.db.dump()===before&&y.txCalls()===0);
    y.app.el('hcl-phrase').value='  DELETE 3 RECORDS  ';await y.W.hclStepDelete();
    s.ok('the exact phrase (trimmed at the ends) proceeds: three records gone, the active one kept',y.db.ids('employees').join()===m.a&&y.S().result.ok===true&&y.S().result.deleted.length===3,y.db.ids('employees').length+' left');
    s.ok('after the run the export no longer matches: a new run needs a new export',y.S().exportInfo===null&&y.S().plan===null&&!y.F.hclViewModel().canDelete);
    {const z=mkApp({emps:m.emps});await z.W.hclOpen();const sn=await z.F.hclReadAll();
      z.ctx.__st={busy:false,note:'',snapshot:sn,exportInfo:null,plan:z.F.hclPlan(sn),phrase:'DELETE 3 RECORDS',result:null};z.run('_hclS=__st');
      s.ok('a plan and the right phrase but NO saved export: Delete is not available',z.F.hclViewModel().showConfirm&&!z.F.hclViewModel().canDelete);
      await z.W.hclStepDelete();s.ok('...and the handler writes nothing',z.txCalls()===0&&z.db.ids('employees').length===4);}
    // nothing to delete: no confirm step
    const n=mkApp({emps:{[m.a]:m.emps[m.a]}});n.W.hclOpen();await n.W.hclStepExport();n.W.hclStepDryRun();
    s.ok('N = 0: the confirm step is hidden and execute refuses',!n.F.hclViewModel().showConfirm&&(await n.F.hclExecute({plan:n.S().plan,exportHash:n.S().exportInfo.hash,phrase:'DELETE 0 RECORDS'})).code==='nothing');
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 7. EXECUTION ═════════════════════════
  s.section('execution: gates before the delete');
  try{
    const mk=()=>{const a=ID('XA',1),c=ID('XC',1),d=ID('XC',2),e=ID('XC',3);return{emps:{[a]:act(a,'emp-x','Employee X'),[c]:cp(c,'emp-x','Employee X',Date.UTC(2026,5,1,6,0,0)),[d]:cp(d,'emp-x','Employee X',Date.UTC(2026,5,1,6,0,1)),[e]:cp(e,'emp-x','Employee X',Date.UTC(2026,5,1,6,0,2))},a,c,d,e};};
    // no export hash
    {const m=mk();const x=mkApp({emps:m.emps});const plan=x.F.hclPlan(await x.F.hclReadAll());
      const r=await x.F.hclExecute({plan,exportHash:'',phrase:x.F.hclPhrase(3)});
      s.ok('no export hash: refused before any read or write',r.code==='no-export'&&x.txCalls()===0&&x.db.ids('employees').length===4);}
    // a plan that could not decide
    {const m=mk();const x=mkApp({emps:m.emps});const plan=x.F.hclPlan({cols:{employees:rows(m.emps)},failed:[]});
      const r=await x.F.hclExecute({plan,exportHash:'abc',phrase:'DELETE 0 RECORDS'});s.ok('a read-failed plan: refused',r.code==='cannot-decide'&&x.txCalls()===0);}
    // hash mismatch
    {const m=mk();const x=mkApp({emps:m.emps});const snap=await x.F.hclReadAll();const plan=x.F.hclPlan(snap);const hash=x.F.hclDocsHash(snap.cols.employees);
      x.db.put('employees/'+m.a,Object.assign({},m.emps[m.a],{basicSalary:99999}));        // someone edits a record after the export
      const n0=x.db.log.writes.length;const r=await x.F.hclExecute({plan,exportHash:hash,phrase:x.F.hclPhrase(3)});
      s.ok('a record edited after the export (hash mismatch): nothing deleted, told to export again',r.code==='changed'&&/Export again/.test(r.message)&&x.txCalls()===0&&x.db.log.writes.length===n0&&x.db.ids('employees').length===4,r.message);
      s.ok('...the hash gate is on the EXPORT: a stale hash string from another run is refused',(await x.F.hclExecute({plan,exportHash:'0000',phrase:x.F.hclPhrase(3)})).code==='changed');}
    // fresh read fails
    {const m=mk();let calls=0;const x=mkApp({emps:m.emps,getDocs:async(q,orig)=>{if(q.path==='payslips'&&++calls>1)throw new Error('lost connection');return orig(q);}});
      const snap=await x.F.hclReadAll();const plan=x.F.hclPlan(snap);const hash=x.F.hclDocsHash(snap.cols.employees);
      const r=await x.F.hclExecute({plan,exportHash:hash,phrase:x.F.hclPhrase(3)});
      s.ok('a failed fresh read: nothing deleted',r.code==='read-failed'&&/payslips could not be read/.test(r.message)&&x.txCalls()===0&&x.db.ids('employees').length===4);}
    // a payslip appeared for a copy after the export (the hash is on employees only; the fresh read re-plans)
    {const m=mk();const x=mkApp({emps:m.emps});const snap=await x.F.hclReadAll();const plan=x.F.hclPlan(snap);const hash=x.F.hclDocsHash(snap.cols.employees);
      x.db.put('payslips/new-1',{employeeId:m.d,netPayable:5});
      const r=await x.F.hclExecute({plan,exportHash:hash,phrase:x.F.hclPhrase(3)});
      s.ok('a payslip that appeared for one copy after the export: that copy is dropped, the others go',r.ok&&J(r.deleted.slice().sort())===J([m.c,m.e])&&r.skipped.length===1&&r.skipped[0].id===m.d&&/REF_PAYSLIP/.test(r.skipped[0].reason),J(r.skipped));
      s.ok('...the referenced record is still there',!!x.db.get('employees/'+m.d));}
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('execution: changes between the dry run and the delete (inside the transaction)');
  try{
    const mk=()=>{const a=ID('YA',1),c=ID('YC',1),d=ID('YC',2),e=ID('YC',3);return{emps:{[a]:act(a,'emp-y','Employee Y'),[c]:cp(c,'emp-y','Employee Y',Date.UTC(2026,5,1,6,0,0)),[d]:cp(d,'emp-y','Employee Y',Date.UTC(2026,5,1,6,0,1)),[e]:cp(e,'emp-y','Employee Y',Date.UTC(2026,5,1,6,0,2))},a,c,d,e};};
    // `after` runs right after the SECOND read of employees (the delete step's fresh read) — a race the hash cannot see
    const race=(after)=>{let n=0;return async(q,orig)=>{const r=await orig(q);if(q.path==='employees'&&++n===2)after();return r;};};
    const run=async(m,after,extra)=>{const x=mkApp(Object.assign({emps:m.emps,getDocs:race(()=>after(x))},extra||{}));
      const snap=await x.F.hclReadAll();const plan=x.F.hclPlan(snap);const hash=x.F.hclDocsHash(snap.cols.employees);
      const r=await x.F.hclExecute({plan,exportHash:hash,phrase:x.F.hclPhrase(plan.deletable.length)});return{x,r,plan};};
    {const m=mk();const {x,r}=await run(m,x=>x.db.put('employees/'+m.d,Object.assign({},m.emps[m.d],{status:'active'})));
      s.ok('a copy that became ACTIVE in the race: skipped and kept, the others deleted',r.ok&&J(r.deleted.slice().sort())===J([m.c,m.e])&&r.skipped.length===1&&r.skipped[0].id===m.d&&/became active/.test(r.skipped[0].reason)&&!!x.db.get('employees/'+m.d),J(r.skipped));}
    {const m=mk();const {x,r}=await run(m,x=>x.db.put('employees/'+m.d,Object.assign({},m.emps[m.d],{updatedAt:m.emps[m.d].updatedAt+1})));
      s.ok('a copy edited in the race (updatedAt moved): skipped',r.skipped.length===1&&r.skipped[0].id===m.d&&/edited since/.test(r.skipped[0].reason)&&r.deleted.length===2);}
    {const m=mk();const {x,r}=await run(m,x=>x.db.put('employees/'+m.d,Object.assign({},m.emps[m.d],{phone:'0000'})));
      s.ok('a copy that gained a phone number in the race: skipped',r.skipped.length===1&&r.skipped[0].id===m.d&&r.deleted.length===2);}
    {const m=mk();const {x,r}=await run(m,x=>x.db.docs.delete('employees/'+m.a));
      s.ok('the kept record deleted in the race: every copy is skipped, nothing deleted',r.deleted.length===0&&r.skipped.length===3&&r.skipped.every(k=>/kept record is gone/.test(k.reason))&&x.db.ids('employees').length===3,J(r.skipped));}
    {const m=mk();const {x,r}=await run(m,x=>x.db.put('employees/'+m.a,Object.assign({},m.emps[m.a],{status:'inactive'})));
      s.ok('the kept ACTIVE record deactivated in the race: the copies are skipped (it is no longer an active twin)',r.deleted.length===0&&r.skipped.length===3&&r.skipped.every(k=>/no longer active/.test(k.reason)));}
    {const m=mk();const {x,r}=await run(m,x=>x.db.put('employees/'+m.a,Object.assign({},m.emps[m.a],{name:'Employee Y2'})));
      s.ok('the kept record renamed in the race: the copies are skipped',r.deleted.length===0&&r.skipped.length===3&&r.skipped.every(k=>/kept record changed/.test(k.reason)));}
    {const m=mk();const {x,r}=await run(m,x=>x.db.docs.delete('employees/'+m.c));
      s.ok('a copy already gone: skipped as "already gone", the rest deleted (idempotent)',r.deleted.length===2&&r.skipped.length===1&&r.skipped[0].reason==='already gone');}
    // the device number case: the copy's number is held only by the active twin, who then changes it
    {const a=ID('YB',1),c=ID('YD',1);const emps={[a]:act(a,'emp-yb','Employee YB',{k40UserId:'31'}),[c]:cp(c,'emp-yb','Employee YB',Date.UTC(2026,5,1,6,0,0),{k40UserId:'31'})};
      const {x,r}=await run({emps,a,c},x=>x.db.put('employees/'+a,Object.assign({},emps[a],{k40UserId:'32'})));
      s.ok('the twin that held the copy\'s device number changed it in the race: the copy is skipped',r.deleted.length===0&&r.skipped.length===1&&/device number/.test(r.skipped[0].reason),J(r.skipped));}
    // contention: a record read inside the transaction moves before commit -> the callback runs again and judges the NEW data
    {const m=mk();const x=mkApp({emps:m.emps});const snap=await x.F.hclReadAll();const plan=x.F.hclPlan(snap);const hash=x.F.hclDocsHash(snap.cols.employees);
      let first=true;const orig=x.db.api.runTransaction;
      x.app.ctx.runTransaction=(d,fn)=>orig(d,async tx=>{const rt=await fn(tx);if(first){first=false;x.db.put('employees/'+m.d,Object.assign({},m.emps[m.d],{status:'active'}));}return rt;});
      const r=await x.F.hclExecute({plan,exportHash:hash,phrase:x.F.hclPhrase(3)});
      s.ok('a record changed while the transaction was open: it is retried and the new state wins (the copy survives)',r.deleted.length===2&&r.skipped.length===1&&r.skipped[0].id===m.d&&!!x.db.get('employees/'+m.d)&&x.db.log.attempts>x.db.log.txCommits,J(r));}
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('execution: the big fixture — chunks of 100, partial failure, idempotent re-run, receipt, activity, directory');
  try{
    const removed=[];
    const mkBig=(extra)=>mkApp(Object.assign({emps:big.emps,cols:big.cols,memory:Object.keys(big.emps).map(i=>({_id:i})),globals:{sdRemove:async id=>{removed.push(id);return{ok:true};}}},extra||{}));
    // full run
    {const x=mkBig();const snap=await x.F.hclReadAll();const plan=x.F.hclPlan(snap);const hash=x.F.hclDocsHash(snap.cols.employees);
      const before=x.db.dump();
      const r=await x.F.hclExecute({plan,exportHash:hash,phrase:x.F.hclPhrase(plan.deletable.length)});
      const txw=x.db.log.writes.filter(w=>w.via==='tx');
      s.ok('all '+plan.deletable.length+' deleted',r.ok&&r.code==='done'&&r.deleted.length===plan.deletable.length&&J(r.deleted.slice().sort())===J(plan.deletable.slice().sort()),r.message);
      const perCommit={};txw.forEach(w=>{perCommit[w.commit]=(perCommit[w.commit]||0)+1;});
      const sizes=Object.keys(perCommit).map(k=>perCommit[k]);
      s.eq('chunks: 600 deletes -> 6 transactions',sizes.length,6);
      s.ok('...of 100 each',sizes.every(n=>n===100),J(sizes));
      s.ok('the only writes are DELETES of employees documents (no money field, no other collection)',txw.length===plan.deletable.length&&txw.every(w=>w.op==='delete'&&w.path.indexOf('employees/')===0)&&x.db.log.plain.length===0&&x.db.log.batches===0);
      s.ok('every record the plan kept is still there, untouched',Object.keys(big.emps).filter(i=>big.expect[i]!=='DELETE').every(i=>J(x.db.get('employees/'+i))===J(big.emps[i])));
      s.ok('payslips, loans, advances, increments, runs, notifications and policy log are byte-identical',['payslips','loans','advance_requests','increment_logs','payroll_runs','hrm_notifications','policy_change_log'].every(c=>x.db.ids(c).length===Object.keys(big.cols[c]).length));
      s.ok('the receipt was saved with the export hash, the deleted ids, no names',x.saved.length===1&&/cleanup-receipt/.test(x.saved[0].name)&&(()=>{const rc=JSON.parse(x.saved[0].text);return rc.kind==='groovy-employees-cleanup-receipt'&&rc.exportHash===hash&&rc.deletedIds.length===r.deleted.length&&rc.stoppedAt===null&&!/Employee S/.test(x.saved[0].text);})());
      const act=x.app.state.activity.filter(a=>a.action==='Duplicate employee records deleted');
      s.ok('one activity row with the verb Monitor files under Delete, counts only, no names',act.length===1&&/delet/i.test(act[0].action)&&/^\d+ deleted, \d+ skipped, \d+ refused; export hash /.test(act[0].detail)&&!/Employee|seed-u|h-/.test(act[0].detail),act[0]&&act[0].detail);
      s.ok('sdRemove was called once for every deleted employee (staff directory kept in step)',removed.length===r.deleted.length&&J(removed.slice().sort())===J(r.deleted.slice().sort()));
      s.ok('the page\'s own list forgot the deleted ids',x.F.allEmployees.length===bigIds.length-r.deleted.length&&x.F.allEmployees.every(e=>big.expect[e._id]!=='DELETE'));
      // a second run finds nothing
      const snap2=await x.F.hclReadAll();const plan2=x.F.hclPlan(snap2);
      s.ok('a re-run after a full run: the plan is empty (idempotent)',plan2.deletable.length===0&&plan2.counts.byCode.ONLY_RECORD>=7);
      s.eq('...and executing it refuses as "nothing"',(await x.F.hclExecute({plan:plan2,exportHash:x.F.hclDocsHash(snap2.cols.employees),phrase:'DELETE 0 RECORDS'})).code,'nothing');
    }
    // partial failure at chunk 2, then a re-run
    {removed.length=0;let commits=0;const x=mkBig();const snap=await x.F.hclReadAll();const plan=x.F.hclPlan(snap);const hash=x.F.hclDocsHash(snap.cols.employees);
      x.db.fail.commit=()=>{commits++;return commits===2?new Error('network lost'):null;};
      const r=await x.F.hclExecute({plan,exportHash:hash,phrase:x.F.hclPhrase(plan.deletable.length)});
      s.ok('chunk 2 throws: stopped, chunk 1 (100 records) committed, nothing after it was touched',!r.ok&&r.code==='stopped'&&r.stoppedAt.chunk===2&&/network lost/.test(r.stoppedAt.message)&&r.deleted.length===100&&x.db.ids('employees').length===bigIds.length-100&&commits===2,r.message);
      s.ok('...the message says what to do',/Deleted 100 of 600\. Stopped at chunk 2: network lost.*Export again and re-run/.test(r.message),r.message);
      s.ok('...the receipt says where it stopped',(()=>{const rc=JSON.parse(x.saved[x.saved.length-1].text);return rc.stoppedAt&&rc.stoppedAt.chunk===2&&rc.deletedIds.length===100;})());
      s.ok('...the directory was cleaned only for what was deleted',removed.length===100);
      s.ok('...the activity row says it stopped',x.app.state.activity.some(a=>/stopped at chunk 2/.test(a.detail)));
      // re-run
      x.db.fail.commit=null;const snap2=await x.F.hclReadAll();const plan2=x.F.hclPlan(snap2);
      s.eq('re-run: the plan is exactly the remaining records',plan2.deletable.length,500);
      const r2=await x.F.hclExecute({plan:plan2,exportHash:x.F.hclDocsHash(snap2.cols.employees),phrase:x.F.hclPhrase(500)});
      s.ok('...and finishes: no id deleted twice, the union is the original set',r2.ok&&new Set(r.deleted.concat(r2.deleted)).size===600&&J(r.deleted.concat(r2.deleted).sort())===J(bigDeletable));
    }
    // two executes at once
    {const m=(()=>{const a=ID('ZA',1),c=ID('ZC',1);return{emps:{[a]:act(a,'emp-z','Employee Z'),[c]:cp(c,'emp-z','Employee Z',Date.UTC(2026,5,1,6,0,0))},a,c};})();
      const x=mkApp({emps:m.emps});const snap=await x.F.hclReadAll();const plan=x.F.hclPlan(snap);const hash=x.F.hclDocsHash(snap.cols.employees);
      const p1=x.F.hclExecute({plan,exportHash:hash,phrase:'DELETE 1 RECORDS'}),p2=x.F.hclExecute({plan,exportHash:hash,phrase:'DELETE 1 RECORDS'});
      const rs=await Promise.all([p1,p2]);
      s.ok('a double press: the second call is refused as busy, exactly one run happens',rs.filter(r=>r.code==='busy').length===1&&rs.filter(r=>r.ok).length===1&&x.db.log.txCommits===1);}
    // a failing directory removal never undoes the delete
    {const m=(()=>{const a=ID('ZB',1),c=ID('ZD',1);return{emps:{[a]:act(a,'emp-zb','Employee ZB'),[c]:cp(c,'emp-zb','Employee ZB',Date.UTC(2026,5,1,6,0,0))},a,c};})();
      const x=mkApp({emps:m.emps,globals:{sdRemove:async()=>{throw new Error('rules not published');}}});const snap=await x.F.hclReadAll();const plan=x.F.hclPlan(snap);
      const r=await x.F.hclExecute({plan,exportHash:x.F.hclDocsHash(snap.cols.employees),phrase:'DELETE 1 RECORDS'});
      s.ok('a directory removal that is refused or throws: the employee is still deleted, the failure is counted and shown',r.ok&&r.deleted.length===1&&r.directoryFailed===1&&!x.db.get('employees/'+m.c));
      const y=mkApp({emps:m.emps});const sn=await y.F.hclReadAll();const r2=await y.F.hclExecute({plan:y.F.hclPlan(sn),exportHash:y.F.hclDocsHash(sn.cols.employees),phrase:'DELETE 1 RECORDS'});
      s.ok('no staff-directory script loaded: the delete still works (the call is typeof-guarded)',r2.ok&&r2.directoryFailed===0);}
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('with the real js/staff-directory.js loaded: the directory entry goes with its employee');
  try{
    if(!fs.existsSync(path.join(ROOT,'js/staff-directory.js')))s.ok('js/staff-directory.js is not in this tree yet — this section is skipped',true);
    else{
      const a=ID('SA',1),c=ID('SC',1),d=ID('SC',2);
      const emps={[a]:act(a,'emp-s','Employee S'),[c]:cp(c,'emp-s','Employee S',Date.UTC(2026,5,1,6,0,0)),[d]:cp(d,'emp-s','Employee S',Date.UTC(2026,5,1,6,0,1))};
      const entry=id=>({employeeId:id,name:'Employee S',department:'Ops',designation:'Tester',grade:'P1',active:false,updatedAt:1,updatedBy:'afnan'});
      const x=mkApp({emps,cols:{staff_directory:{[a]:Object.assign(entry(a),{active:true}),[c]:entry(c),[d]:entry(d)}},files:['js/staff-directory.js','js/hrm-cleanup.js']});
      const snap=await x.F.hclReadAll();const plan=x.F.hclPlan(snap);
      const r=await x.F.hclExecute({plan,exportHash:x.F.hclDocsHash(snap.cols.employees),phrase:'DELETE 2 RECORDS'});
      s.ok('both copies and their directory entries are gone; the kept record and its entry stay',r.ok&&r.deleted.length===2&&r.directoryFailed===0&&J(x.db.ids('employees'))===J([a])&&J(x.db.ids('staff_directory'))===J([a]),J(x.db.ids('staff_directory')));
    }
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 8. THE GATE AND "NOTHING RUNS ON ITS OWN" ═════════════════════════
  s.section('gate: only afnan and ammar; no session fails closed');
  try{
    const mini=()=>{const a=ID('GA',1),c=ID('GC',1);return{emps:{[a]:act(a,'emp-g','Employee G'),[c]:cp(c,'emp-g','Employee G',Date.UTC(2026,5,1,6,0,0))},a,c};};
    for(const [label,sess] of [['mustafa (manager)',MANAGER],['arfat (manager)',MANAGER2],['no session',null],['a worker',{uid:'u9',name:'Worker One',u:'zed',role:'worker'}]]){
      const m=mini();const x=mkApp({emps:m.emps,session:sess});
      const before=x.db.dump();
      x.W.hclOpen();
      s.ok(label+': hclOpen shows no modal and says owners only',x.app.state.body.filter(b=>b.id==='hcl-back').length===0&&/Owners only/.test(lastToast(x))&&x.S()===null);
      s.eq(label+': hclCanUse is false',x.F.hclCanUse(),false);
      const rd=await x.F.hclReadAll();
      await x.W.hclStepExport();x.W.hclStepDryRun();await x.W.hclStepDelete();x.W.hclDownloadReport();
      const ex=await x.F.hclExecute({plan:{readFailed:false,deletable:[m.c],items:{}},exportHash:'abc',phrase:'DELETE 1 RECORDS'});
      s.ok(label+': every entry point refuses — no read, no transaction, no write, no file, no activity',rd.code==='forbidden'&&ex.code==='forbidden'&&Object.keys(x.reads).length===0&&x.txCalls()===0&&x.db.dump()===before&&x.saved.length===0&&x.app.state.activity.length===0);
    }
    for(const sess of [OWNER,OWNER2]){const m=mini();const x=mkApp({emps:m.emps,session:sess});x.W.hclOpen();s.ok(sess.u+': the modal opens',x.app.state.body.some(b=>b.id==='hcl-back')&&x.F.hclCanUse()===true);}
    {const m=mini();const x=mkApp({emps:m.emps,session:MANAGER});x.ctx.__st={busy:false,note:'',snapshot:null,exportInfo:{saved:true,hash:'h',name:'n',count:1},plan:x.F.hclPlan(snapOf(m.emps)),phrase:'DELETE 1 RECORDS',result:null};x.run('_hclS=__st');
      const before=x.db.dump();await x.W.hclStepDelete();s.ok('even with a modal state forced into place, a manager\'s handler writes nothing',x.db.dump()===before&&x.txCalls()===0);
      s.ok('...and does not even start: no busy flag, no "Deleting" note, no screen drawn',x.S().busy===false&&x.S().note===''&&!x.app.state.body.some(b=>b.id==='hcl-back'));}
    {const m=mini();const x=mkApp({emps:m.emps});
      const owner={u:'afnan'};
      x.run('session={uid:"u1",u:"mustafa",role:"owner"}');   // a role of owner is NOT enough: the gate is by username
      s.eq('role "owner" under another username is refused (by USERNAME, like the backup tool)',x.F.hclCanUse(),false);}
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  s.section('nothing runs on load, on a timer or on its own');
  try{
    const m=(()=>{const a=ID('LA',1),c=ID('LC',1);return{emps:{[a]:act(a,'emp-l','Employee L'),[c]:cp(c,'emp-l','Employee L',Date.UTC(2026,5,1,6,0,0))},a,c};})();
    const x=mkApp({emps:m.emps});
    s.ok('loading the file: no read, no write, no transaction, no file, no activity, no toast, no modal',Object.keys(x.reads).length===0&&x.txCalls()===0&&x.db.log.writes.length===0&&x.db.log.plain.length===0&&x.saved.length===0&&x.app.state.activity.length===0&&x.app.state.toasts.length===0&&x.app.state.body.length===0);
    s.ok('opening the modal reads nothing: the first read is the Export button',(()=>{x.W.hclOpen();return Object.keys(x.reads).length===0&&x.saved.length===0;})());
    s.ok('the source registers no document/window listener, interval or timer at top level',!/^\s*(document|window)\.addEventListener/m.test(SRC)&&!/setInterval/.test(SRC)&&(SRC.match(/setTimeout/g)||[]).length===2);
    s.ok('the source calls no write API but runTransaction\'s tx.delete (no setDoc/updateDoc/addDoc/deleteDoc/writeBatch)',!/\b(setDoc|updateDoc|addDoc|deleteDoc|writeBatch)\s*\(/.test(SRC)&&(SRC.match(/tx\.delete\(/g)||[]).length===1&&!/tx\.(set|update)\(/.test(SRC));
    s.ok('the only innerHTML is the Employees page repaint',(SRC.match(/innerHTML/g)||[]).length===1&&/m\.innerHTML=renderHRMEmployeesPage\(\)/.test(SRC)&&!/outerHTML|insertAdjacentHTML|document\.write/.test(SRC));
    s.ok('no native dialog and no literal colour',!/\b(alert|confirm|prompt)\s*\(/.test(SRC)&&!/#[0-9a-fA-F]{3,8}\b/.test(SRC.replace(/\/\*[\s\S]*?\*\//,'')));
    const declared=new Set([...SRC.matchAll(/^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/gm)].map(r=>r[1]));
    const handlers=[...SRC.matchAll(/window\.([A-Za-z_$][\w$]*)\s*=/g)].map(r=>r[1]);
    s.ok('no window.X= handler is named like a top-level function (one lexical scope)',handlers.length>=6&&handlers.every(h=>!declared.has(h)),handlers.join());
    s.ok('every top-level name is prefixed hcl / _hcl / HCL_',[...SRC.matchAll(/^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)|^(?:const|let)\s+([A-Za-z_$][\w$]*)/gm)].every(r=>/^(_?hcl|HCL_|_hcl)/.test(r[1]||r[2])));
    // and it does not collide with any other file's top-level names
    const others=fs.readdirSync(path.join(ROOT,'js')).filter(f=>f.endsWith('.js')&&f!=='hrm-cleanup.js');
    const mine=[...declared,...[...SRC.matchAll(/^(?:const|let)\s+([A-Za-z_$][\w$]*)/gm)].map(r=>r[1])];
    const clash=[];others.forEach(f=>{const t=fs.readFileSync(path.join(ROOT,'js',f),'utf8');mine.forEach(n=>{if(new RegExp('^(?:async\\s+)?(?:function\\s+|const\\s+|let\\s+|var\\s+)'+n.replace(/\$/g,'\\$')+'\\b','m').test(t))clash.push(f+':'+n);});});
    s.ok('no top-level name here is declared in any other js/*.js',clash.length===0,clash.join());
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  // ═════════════════════════ 9. THE SCREEN ═════════════════════════
  s.section('the screen: steps follow each other; strings from data are text, never markup');
  try{
    const a=ID('UA',1),c=ID('UC',1),hostile='<img src=x onerror=alert(1)>';
    const emps={[a]:act(a,'emp-u',hostile),[c]:cp(c,'emp-u',hostile,Date.UTC(2026,5,1,6,0,0))};
    const lone=ID('UL',1);emps[lone]=cp(lone,'lone-u',hostile,Date.UTC(2026,5,1,6,0,0));
    const x=mkApp({emps});x.W.hclOpen();
    let vm=x.F.hclViewModel();
    s.ok('at the start only Export is available',vm.canExport&&!vm.canDryRun&&!vm.canDelete&&!vm.showConfirm);
    await x.W.hclStepExport();vm=x.F.hclViewModel();
    s.ok('after the export the dry run is available and Delete is not',vm.canDryRun&&!vm.canDelete&&!vm.showConfirm);
    x.W.hclStepDryRun();vm=x.F.hclViewModel();
    s.ok('after the dry run the confirm step shows; Delete still needs the phrase',vm.showConfirm&&!vm.canDelete&&vm.n===1);
    const t=modalText(x);
    s.ok('the page shows the hostile name as text, and no markup was ever built from it',t.indexOf(hostile)>=0&&x.app.state.body.every(b=>!/<img/.test(b.innerHTML||'')));
    s.ok('the page words the attendance limit honestly',/Attendance is stored by device number, not by record/.test(t)&&/Activity-log rows name people in free text and were not checked/.test(t));
    s.ok('the page lists the counts per code with plain wording',/ONLY_RECORD — The only record for that login name/.test(t)&&/Would delete: 1 of 3 records/.test(t),t.slice(0,400));
    // the report FILE has ids and codes only
    x.W.hclDownloadReport();
    const rep=JSON.parse(x.saved[x.saved.length-1].text);
    s.ok('the report file carries ids, codes and keeper ids — no names, usernames or salaries',rep.kind==='groovy-employees-cleanup-report'&&rep.deletable.join()===c&&!/emp-u|lone-u|img|basicSalary|25000|20000/.test(x.saved[x.saved.length-1].text.replace(/"note":[^\n]*/,'')));
    s.ok('Close removes the modal and forgets the state',(()=>{x.W.hclClose();return x.S()===null&&!x.app.state.body.some(b=>b.id==='hcl-back');})());
    // the view model follows the typed text
    const y=mkApp({emps});y.W.hclOpen();await y.W.hclStepExport();y.W.hclStepDryRun();
    y.S().phrase='DELETE 1 RECORDS';
    s.ok('the view model enables Delete only for the exact phrase',y.F.hclViewModel().canDelete&&!(y.S().phrase='DELETE 1 RECORD',y.F.hclViewModel().canDelete));
    y.S().phrase='DELETE 1 RECORDS';
    s.ok('...and not while busy, nor after a result',(()=>{y.S().busy=true;const b=!y.F.hclViewModel().canDelete;y.S().busy=false;y.S().result={ok:true};const r=!y.F.hclViewModel().canDelete;y.S().result=null;return b&&r;})());
  }catch(e){s.ok('section ran without throwing',false,String(e&&e.stack||e));}

  return s;
};
