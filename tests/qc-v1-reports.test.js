/* QC flow v1, Reports (js/qc-v1-reports-core.js and js/qc-v1-reports.js). Made-up data; every total below is worked out by hand in the comments.
   Holds: each calculation, the 0 / few / ranked shapes, old rows without a fault type, undone rows, the role gate, and that the page makes no reading of its own. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const harness=require('./harness.js');
const {suite}=harness;
const ROOT=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const J=JSON.stringify;
const {NOW}=require('./qc-dept-fixture.js'),DAY=86400000;   // the same clock the QC page tests use
const iso=ms=>new Date(ms).toISOString();
const ago=d=>iso(NOW-d*DAY);

const LAB={stitching:'Stitching',fabric:'Holes, stain or fabric',shade:'Shade',other:'Other'};
const CAUSE={cutting_miscount:'Cutting miscount',lost_in_line:'Lost in the line'};
const row=(id,disp,kind,qty,ts,o)=>Object.assign({id:id,dispId:disp,size:'M',kind:kind,qty:qty,ts:ts,by:'Checker'},o||{});
const po=(id,code,name,jobs,rows,o)=>Object.assign({id:id,fbKey:id,flow:2,code:code,name:name,qcDispositions:rows},jobs?{jobs:jobs}:{},o||{});
const PA={kind:'printing',vendor:'Print A'},EB={kind:'embroidery',vendor:'Embroid B'};

// PO-1 (Print A), PO-2 (Print A and Embroid B), PO-3 (no vendor), PO-5 (no vendor, rework), PO-9 legacy (no flow: never counted)
function fixture(){
  return[
    po('PO-1','G1','Tee',[PA],[
      row('D1-rafu','D1','rafu',4,ago(1),{fault:'stitching'}),row('D1-bstock','D1','bstock',2,ago(1),{fault:'fabric'}),row('D1-passed','D1','passed',20,ago(1)),
      row('D2-rafu','D2','rafu',3,ago(2),{fault:'other',faultText:'loose button'}),
      row('D3-washing','D3','washing',5,ago(3)),                                                  // an old row: no fault type
      row('D0-rafu','D0','rafu',9,ago(40),{fault:'stitching'}),                                    // 40 days ago: only in the 90 day view
      row('D4-rafu','D4','rafu',2,ago(1),{fault:'stitching'}),row('QCV-D4-rafu','D4','rafu',-2,ago(0.5),{voidOf:'D4'})   // undone: nets to 0
    ]),
    po('PO-2','G2','Hoodie',[PA,EB],[row('E1-rafu','E1','rafu',6,ago(5),{fault:'stitching'}),row('E1-passed','E1','passed',10,ago(5))]),
    po('PO-3','G3','Polo',[],[row('F1-rafu','F1','rafu',1,ago(2),{fault:'shade'})]),
    po('PO-5','G5','Jogger',undefined,[
      row('S1-rafu','S1','rafu',5,ago(10),{fault:'stitching'}),row('S2-washing','S2','washing',3,ago(8),{fault:'fabric'}),
      row('RWR-1','RWR-1','rework_to_barcode',2,ago(7),{src:'S1-rafu',from:'rafu'}),                    // 3 days after S1
      row('RWR-2','RWR-2','rework_to_bstock',1,ago(4),{src:'S1-rafu',from:'rafu'}),                    // 6 days after S1
      row('RWR-3','RWR-3','rework_to_barcode',1,ago(5),{src:'S2-washing',from:'washing'}),row('QCV-RWR-3','RWR-3','rework_to_barcode',-1,ago(5),{voidOf:'RWR-3',src:'S2-washing'})   // undone
    ]),
    Object.assign(po('PO-9','G9','Legacy',[PA],[row('L1-rafu','L1','rafu',100,ago(1),{fault:'stitching'})]),{flow:undefined})
  ];
}
const RECON=()=>[
  {fbKey:'PO-1',poId:'PO-1',status:'closed',closedAt:NOW-2*DAY,closeVerdict:{total:{cut:120,recv:117,diff:-3}},overrides:[{kind:'close_short',at:NOW-2*DAY,cause:'cutting_miscount',reason:'Cut sheet said 120, 117 bundled'}]},
  {fbKey:'PO-2',poId:'PO-2',status:'closed',closedAt:NOW-40*DAY,closeVerdict:{total:{cut:50,recv:48,diff:-2}},overrides:[{kind:'close_short',at:NOW-40*DAY,cause:'lost_in_line',reason:'Not found after a search'}]},
  {fbKey:'PO-3',poId:'PO-3',status:'closed',closedAt:NOW-DAY,closeVerdict:{total:{cut:50,recv:50,diff:0}},overrides:[]},                    // exact: not a short count
  {fbKey:'PO-5',poId:'PO-5',status:'closed',closedAt:NOW-3*DAY,closeVerdict:{total:{cut:60,recv:58,diff:-2}},overrides:[]},                   // short, no override written
  {fbKey:'PO-6',poId:'PO-6',status:'locked'}
];

module.exports=async function(){
  const s=suite('qc-v1-reports'),eq=(n,a,b)=>s.ok(n,J(a)===J(b),J(a)===J(b)?undefined:'got '+J(a)+', expected '+J(b));
  const app=harness.loadApp({files:[],globals:{}});
  const core=read('js/qc-v1-reports-core.js');
  vm.runInContext(core,app.ctx,{filename:'js/qc-v1-reports-core.js'});
  const R=c=>app.run(c);app.ctx.__pos=fixture();app.ctx.__rc=RECON();app.ctx.__lab=LAB;app.ctx.__cause=CAUSE;
  const B=days=>R('qcrpBuild(__pos,__rc,'+NOW+','+days+',{labels:__lab,causes:__cause})');

  s.section('the period');
  eq('7, 30, 90 are allowed; anything else is 30',[7,30,90,'30',5,'x',null].map(d=>R('qcrpPeriod('+J(d)+')')),[7,30,90,30,30,30,30]);
  eq('time reads numbers and ISO text, nothing else',[R('qcrpMs(5)'),R('qcrpMs("2026-12-16T07:00:00.000Z")'),R('qcrpMs("x")'),R('qcrpMs(null)')].map(v=>Number.isNaN(v)?'nan':v),[5,NOW,'nan','nan']);

  s.section('defects by fault type, 30 days');
  // PO-1 in 30 days: stitching 4 (D4 2 and its undo -2 net 0), fabric 2, other 3, none 5 (washing, no fault). PO-2: stitching 6. PO-3: shade 1.
  // PO-5: stitching 5, fabric 3. The 40 day row (9) and the legacy PO (100) are not in. Stitching 15, fabric 5, none 5, other 3, shade 1 = 29.
  const b30=B(30);
  eq('groups, biggest first, ties by name',b30.fault.groups.map(g=>g.label+':'+g.qty),['Stitching:15','Holes, stain or fabric:5','Not recorded:5','Other:3','Shade:1']);
  eq('total',b30.fault.total,29);
  eq('records (sort entries that stand): PO-1 D1 x2 kinds, D2, D3; PO-2 E1; PO-3 F1; PO-5 S1, S2 = 8',b30.fault.records,8);
  eq('other is one group and its words are listed under it',b30.fault.otherTexts,[{label:'loose button',qty:3}]);
  eq('an old row without a fault is "Not recorded", never dropped',b30.fault.groups.filter(g=>g.key==='none').map(g=>g.qty),[5]);
  eq('a fault type with no label falls back to its own name',R('qcrpByFault([{kind:"rafu",qty:2,fault:"zip",faultText:""}],{}).groups[0].label'),'zip');
  s.section('other periods');
  // 7 days: PO-1 stitching 4, fabric 2, other 3, none 5; PO-2 stitching 6; PO-3 shade 1 = 21 (PO-5 is 8 and 10 days old)
  const b7=B(7),b90=B(90);
  eq('7 days: total 21, stitching 10, records 6',[b7.fault.total,b7.fault.groups[0].qty,b7.fault.records],[21,10,6]);
  // 90 days adds the 40 day row: stitching 24, total 38
  eq('90 days: total 38, stitching 24',[b90.fault.total,b90.fault.groups[0].qty],[38,24]);
  eq('a row exactly at the edge of the period is in',R('qcrpInPeriod([{ms:'+(NOW-7*DAY)+'},{ms:'+(NOW-7*DAY-1)+'}],'+NOW+',7).length'),1);

  s.section('undone rows and bad rows');
  eq('an undo row takes the time and fault of the row it undoes, so it nets to zero',R('qcrpByFault(qcrpRows([__pos[0]]).rows.filter(function(r){return r.dispId==="D4";}),{}).total'),0);
  eq('rows with no readable number or time are counted as skipped, not guessed',R('qcrpRows([{id:"PO-7",flow:2,qcDispositions:[{id:"a",kind:"rafu",qty:"x",ts:"2027-01-01T00:00:00Z"},{id:"b",kind:"rafu",qty:2,ts:"soon"},{id:"c",kind:"rafu",qty:1,ts:"2027-01-01T00:00:00Z"}]}]).skipped'),2);
  eq('the legacy PO (no flow) is never read',R('qcrpRows(__pos).rows.filter(function(r){return r.poId==="PO-9";}).length'),0);

  s.section('defects by article and by vendor');
  eq('by article: G1 14 (4+2+3+5), G2 6, G5 8, G3 1',b30.article.map(a=>a.label+':'+a.qty),['G1 Tee:14','G5 Jogger:8','G2 Hoodie:6','G3 Polo:1']);
  eq('article total equals the fault total',b30.article.reduce((a,x)=>a+x.qty,0),29);
  // Print A is on PO-1 (14) and PO-2 (6) = 20; Embroid B only on PO-2 = 6; no vendor: PO-3 1 + PO-5 8 = 9. PO-2 has two vendors.
  eq('by vendor, the PO\'s vendor',b30.vendor.groups.map(g=>g.label+':'+g.qty),['Print A:20','Embroid B:6']);
  eq('pieces on a PO with no vendor are counted apart, and two-vendor POs are named',[b30.vendor.noVendor,b30.vendor.multiPos],[9,1]);
  eq('the vendors of a PO are trimmed and not repeated',R('qcrpVendorsOf({jobs:[{vendor:" X "},{vendor:"x"},{vendor:""},{kind:"p"}]})'),['X']);

  s.section('rework turnaround');
  // results in 30 days: RWR-1 3 days, RWR-2 6 days (RWR-3 was undone, so it is not counted). avg 4.5, slowest 6 on PO-5
  // in rework now = every piece sent to rework (rafu, washing, alteration) and not yet given a result, as the sort screen counts it:
  // PO-1 size M out 4+3+5+9+2-2=21, PO-2 6, PO-3 1, PO-5 out 5+3=8 back 2+1+1-1=3 -> 5. Total 33 pieces on 4 POs.
  eq('average, slowest, count',[b30.rework.n,b30.rework.avg,b30.rework.slowest.days,b30.rework.slowest.poId],[2,4.5,6,'PO-5']);
  eq('in rework now',[b30.rework.inNow,b30.rework.inNowPos],[33,4]);
  eq('per PO',b30.rework.perPo.map(x=>x.poId+':'+x.n+':'+x.avg+':'+x.slowest),['PO-5:2:4.5:6']);
  eq('7 days: both results are inside (one on the edge)',b7.rework.n,2);
  eq('a period with no result has no average (null, not 0) but still shows pieces in rework',R('(function(){const r=qcrpRework(__pos,'+(NOW+200*DAY)+',7);return[r.n,r.avg,r.slowest,r.inNow];})()'),[0,null,null,33]);
  eq('a result whose sort row is missing is left out and counted',R('qcrpRework([{id:"PO-8",flow:2,qcDispositions:[{id:"R",kind:"rework_to_barcode",qty:1,size:"M",ts:"'+ago(1)+'",src:"gone"}]}],'+NOW+',30).unmatched'),1);

  s.section('short counts closed');
  // 30 days: PO-1 (3 short: 120-117, cause and reason written) and PO-5 (2 short, no override). PO-3 closed exact: not a short count. PO-2 is 40 days old.
  eq('30 days, newest first',b30.shorts.map(x=>[x.poId,x.short,x.cause,x.reason]),[['PO-1',3,'Cutting miscount','Cut sheet said 120, 117 bundled'],['PO-5',2,'','']]);
  eq('90 days adds PO-2',b90.shorts.map(x=>x.poId),['PO-1','PO-5','PO-2']);
  eq('a locked record and a non-array list are never a short count',R('qcrpShorts(null,'+NOW+',30,{}).length+qcrpShorts([{status:"locked"}],'+NOW+',30,{}).length'),0);

  s.section('vendor scorecard');
  // Print A: PO-1 sorted 20+4+2+3+5+(2-2)=34, PO-2 6+10=16 -> checked 50, defects 20, rate 0.4, one short count (PO-1). Embroid B: PO-2 only: 16, 6, no rate (under 30), 0 shorts.
  eq('rows',b30.scorecard.map(x=>[x.vendor,x.pos,x.checked,x.defects,x.rate,x.shorts]),[['Print A',2,50,20,0.4,1],['Embroid B',1,16,6,null,0]]);
  eq('no claims column: only the columns with data',Object.keys(b30.scorecard[0]).sort(),['checked','defects','pos','rate','shorts','vendor']);

  s.section('repeats and the weekly summary');
  const rep=[po('PO-7','G7','Rep',[],[row('A-rafu','A','rafu',1,ago(1),{fault:'print'}),row('B-rafu','B','rafu',1,ago(1),{fault:'print'}),row('C-rafu','C','rafu',1,ago(1),{fault:'print'}),row('D-rafu','D','rafu',4,ago(1),{fault:'shade'})])];
  app.ctx.__rep=rep;
  eq('the same fault three times on one PO is a repeat (entries, not pieces)',R('qcrpRepeats(qcrpInPeriod(qcrpRows(__rep).rows,'+NOW+',7))'),[{poId:'PO-7',fault:'print',times:3}]);
  eq('7 day summary is real numbers only',b30.summary,'21 pieces found in 6 sort records in the last 7 days. Top fault: Stitching, 10 pieces. Most pieces on a PO of: Print A, 20 pieces (the vendor of the PO, not of the fault).');
  eq('"Not recorded" is never the top fault',R('qcrpSummary([{id:"PO-4",flow:2,code:"G4",name:"x",qcDispositions:[1,2,3,4,5,6].map(function(n){return{id:"k"+n,dispId:"k"+n,kind:"rafu",size:"M",qty:2,ts:"'+ago(1)+'"};})}],'+NOW+',{})'),'12 pieces found in 6 sort records in the last 7 days.');
  eq('nothing in 7 days: words',R('qcrpSummary([],'+NOW+',{})'),'No defects were recorded in the last 7 days.');
  eq('a few records: counts, no ranking',R('qcrpSummary([{id:"PO-4",flow:2,code:"G4",name:"x",qcDispositions:[{id:"k",dispId:"k",kind:"rafu",size:"M",qty:2,ts:"'+ago(1)+'",fault:"shade"}]}],'+NOW+',{})'),'2 pieces found in 1 sort record in the last 7 days. Too few records to rank faults or vendors.');

  s.section('day one: nothing, a few, ranked');
  eq('shapes',[0,1,5,6,40].map(n=>R('qcrpShape('+n+')')),['empty','few','few','ranked','ranked']);
  const E=R('qcrpBuild([],[],'+NOW+',30,{})');
  eq('no POs: no groups, no total, no average, empty shape',[E.fault.groups.length,E.fault.total,E.rework.avg,E.shape,E.shorts.length,E.scorecard.length],[0,0,null,'empty',0,0]);
  eq('top 8 and the rest together',R('qcrpTop([1,2,3,4,5,6,7,8,9,10].map(function(n){return{label:"L"+n,qty:n};}),8)').rest,{qty:19,count:2});
  eq('8 or fewer has no "other"',R('qcrpTop([{label:"a",qty:1}],8).rest'),null);
  eq('a rate only from 30 checked: 29 has none, 30 has one',R('(function(){const mk=function(n){return qcrpScorecard([{poId:"P",kind:"passed",qty:n-3},{poId:"P",kind:"rafu",qty:3}],[{id:"P",flow:2,jobs:[{vendor:"V"}]}],[])[0].rate;};return[mk(29),mk(30)];})()'),[null,0.1]);

  s.section('who sees it');
  eq('by role word: manager, ops manager, owner',['manager','opsmgr','owner','checker','packer','viewer',null].map(r=>R('qcrpRoleOk('+J(r)+')')),[true,true,true,false,false,false,false]);
  const coreSrc=core,viewSrc=read('js/qc-v1-reports.js');
  s.ok('no person is named in either file',!/'(haris|qcteam|faizan|shahmeer|mustafa|ammar|afnan|claude|saim)'/.test(coreSrc+viewSrc));
  s.ok('no em dash in the copy',!/\u2014/.test(coreSrc+viewSrc+read('css/qc-v1.css')));

  s.section('no new reads, no rules');
  const FS=/\b(getDocs?|onSnapshot|setDoc|updateDoc|addDoc|deleteDoc|runTransaction|writeBatch|collection|query|where|orderBy|limit|fetch|XMLHttpRequest|localStorage|sessionStorage|indexedDB)\s*\(/;
  s.ok('the core names no database or network call',!FS.test(coreSrc.replace(/\/\*[\s\S]*?\*\//g,'')));
  s.ok('the view names no database or network call',!FS.test(viewSrc.replace(/\/\*[\s\S]*?\*\//g,'')));
  s.ok('the core touches no page, no store',!/\b(document|window|qcs[A-Z]\w*|phGet|phLoad\w*|_qcd)\b/.test(coreSrc.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/.*$/gm,'')));
  s.ok('the screen is in the list, for the manager chain only',/\{id:'rep',[^}]*roles:QCS_MANAGERS/.test(read('js/qc-v1-ui.js')));
  s.ok('scripts are in the page and the offline list',/qc-v1-reports-core\.js[^]*qc-v1-reports\.js/.test(read('index.html'))&&/qc-v1-reports-core\.js[^]*qc-v1-reports\.js/.test(read('sw.js')));

  // the page itself, with the QC shell as the other screen tests build it
  const {load}=require('./qc-v1-ui.test.js');
  const open=(user,st)=>{
    const a=load(user,{});
    vm.runInContext(core,a.ctx,{filename:'core'});vm.runInContext(viewSrc,a.ctx,{filename:'view'});
    a.ctx.__st=st||null;
    a.R("_qcsReadState=function(){return __st||{state:'loading',error:''};}");
    a.open();a.R("qcsGo('rep')");
    return a;
  };
  const okState=(pos,rc)=>({state:'ok',error:'',p:{rows:pos,truncated:false},rc:{rows:rc,truncated:false},lt:{rows:[]}});
  const manager=open('shahmeer',okState(fixture(),RECON()));
  s.section('the page');
  {
    const t=manager.text();
    s.ok('manager opens it, with the Urdu title and a period choice',/Reports/.test(t)&&/رپورٹس/.test(t)&&/Last 7 days/.test(t)&&/Last 30 days/.test(t)&&/Last 90 days/.test(t));
    s.ok('the default period is 30 days',/in the last 30 days/.test(t)&&manager.R('_qcrpvDays')===30);
    s.ok('chart cards are there with the fault labels and the numbers worked out above',/Defects by fault type/.test(t)&&/Stitching/.test(t)&&/Not recorded/.test(t));
    const bars=manager.cls('qcs-crow');
    s.ok('bars are drawn (fault 5, article 4, vendor 2; the 2 rework results are a table)',bars.length===11,bars.length);
    s.ok('each bar has a value label that matches its total: first fault bar 15',manager.dom.all(manager.dom.body,n=>/^text$/i.test(n.tagName)).map(n=>n.textContent)[0]==='15');
    s.ok('a table with the same numbers is there for a screen reader',manager.cls('qcs-sr').length===manager.cls('qcs-chart').length&&manager.cls('qcs-chart').length===3);
    s.ok('the vendor note is said plainly',/vendor is the PO's vendor, not the vendor of each fault/.test(t.replace(/\u2019/g,"'")));
    s.ok('short counts closed table',/Cutting miscount/.test(t)&&/Cut sheet said 120, 117 bundled/.test(t));
    s.ok('scorecard without a claims column; says claims are not ready',/Vendor scorecard/.test(t)&&/Claims open: not ready yet/.test(t)&&!/Claims open</.test(t));
    ['Complaints on QC-passed pieces','Claims this month','Hygiene, this week','PIN log'].forEach(x=>s.ok('not ready, no number: '+x,t.indexOf(x)>-1));
    s.ok('four cards say Not ready yet with a reason',(t.match(/Not ready yet: /g)||[]).length===4);
    s.ok('weekly summary is text with no send button',/Weekly defect summary, preview/.test(t)&&/Preview only. Nothing is sent/.test(t)&&manager.btns('Send to production').length===0);
    s.ok('no number for a never-recorded thing: no per 1,000 figure',!/per 1,000\s*\d/i.test(t));
    manager.press('Last 7 days');
    s.ok('a period press redraws in memory: 7 days, total 21',manager.R('_qcrpvDays')===7&&/in the last 7 days/.test(manager.text()));
    manager.press('Last 90 days');
    s.ok('90 days: stitching bar 24',manager.dom.all(manager.dom.body,n=>/^text$/i.test(n.tagName)).map(n=>n.textContent)[0]==='24');
  }
  s.section('tooltip');
  {
    const m=open('shahmeer',okState(fixture(),RECON()));
    const row0=m.cls('qcs-crow')[0];m.dom.dispatch(row0,'pointerenter');
    const tip=m.cls('qcs-ctip')[0];
    s.ok('hover shows title and value',tip.hidden===false&&/Stitching/.test(tip.textContent)&&/15 pieces/.test(tip.textContent));
    m.dom.dispatch(row0,'pointerleave');s.ok('leaving hides it',tip.hidden===true);
    m.dom.dispatch(row0,'click');s.ok('a tap shows it',tip.hidden===false);
    m.dom.dispatch(row0,'click');s.ok('a second tap hides it',tip.hidden===true);
  }
  s.section('the page on day one');
  {
    const e=open('shahmeer',okState([],[])),t=e.text();
    s.ok('0 records: words, no chart, no zeros that look real',/Nothing recorded/.test(t)&&e.cls('qcs-crow').length===0&&/No faults recorded|No faults recorded in the last 30 days/.test(t)&&/No short count was closed/.test(t));
    s.ok('rework: dashes not 0 days, and the pieces waiting are still 0 pieces',/No rework result was recorded/.test(t)&&!/(^|\D)0 days/.test(t));
    const small=open('shahmeer',okState([po('PO-1','G1','Tee',[PA],[row('D1-rafu','D1','rafu',2,ago(1),{fault:'stitching'}),row('D2-rafu','D2','rafu',1,ago(2),{fault:'shade'}),row('D3-rafu','D3','rafu',1,ago(2),{fault:'shade'})])],[]));
    const st=small.text();
    s.ok('3 records: a short list with counts and "too few to rank", no bars, no percent',small.cls('qcs-crow').length===0&&/3 records so far\. Too few to rank/.test(st)&&!/%/.test(st.replace(/too few checked/g,'')));
    s.ok('scorecard: no rate on under 30 checked pieces',/too few checked/.test(st));
  }
  s.section('who gets it, in the page');
  {
    for(const u of ['qcteam','packing']){const a=open(u,okState(fixture(),RECON()));s.ok(u+' (checker or packing): no Reports in the menu and no numbers',a.R("qcsMenu('"+u+"')").indexOf('rep')<0&&!/Defects by fault type/.test(a.text()));}
    for(const u of ['shahmeer','mustafa','ammar','afnan']){const a=open(u,okState(fixture(),RECON()));s.ok(u+': Reports is in the menu and opens',a.R("qcsMenu('"+u+"')").indexOf('rep')>-1&&/Defects by fault type/.test(a.text()));}
    const v=open('claude',okState(fixture(),RECON()));s.ok('the test login opens it, look only',v.R("qcsMenu('claude')").indexOf('rep')>-1&&/Defects by fault type/.test(v.text()));
    const c=load('qcteam',{});vm.runInContext(core,c.ctx);vm.runInContext(viewSrc,c.ctx);c.open();
    s.ok('a checker who reaches the address is told, with no numbers',(c.R("qcsGo('rep')"),/not part of your work|Not for your role/.test(c.text())&&!/Defects by fault type/.test(c.text())));
  }
  s.section('not read is said, not shown as zero');
  {
    const l=open('shahmeer',{state:'loading',error:''});s.ok('loading: reading, no numbers',/Reading/.test(l.text())&&!/Stitching/.test(l.text()));
    const e=open('shahmeer',{state:'error',error:'The POs could not be read: x.'});s.ok('error: says so with a retry',/Not read/.test(e.text())&&e.btns('Try again').length===1&&e.cls('qcs-crow').length===0);
    const cut=open('shahmeer',{state:'ok',error:'',p:{rows:fixture(),truncated:true},rc:{rows:RECON(),truncated:false},lt:{rows:[]}});s.ok('a cut list is said',/Not complete/.test(cut.text()));
  }
  s.section('no reads while drawing');
  {
    const m=open('shahmeer',okState(fixture(),RECON()));
    let calls=0;const wrap=n=>{m.ctx[n]=function(){calls++;throw new Error('a reading was made: '+n);};};
    ['getDocs','getDoc','onSnapshot','setDoc','updateDoc','addDoc','runTransaction','fetch'].forEach(wrap);
    m.R("qcsRepaint(true)");m.press('Last 7 days');
    s.eq('no database or network call while the page draws and the period changes',calls,0);
    s.ok('and it drew',/Defects by fault type/.test(m.text()));
  }
  return s;
};
